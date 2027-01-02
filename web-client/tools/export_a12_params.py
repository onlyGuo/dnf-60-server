"""A12（2011 国服）PVF/NPK 全量参数导出器。

产出到 `analysis/pvf/`（默认）：
    manifest.json            来源文件、sha256、条目/字节/帧/盒统计、校验结论、生成参数
    scripts/{chr,atk,mob,skl}.json
                             每类文本脚本的全量无损解析树（保留行号、行内注释、块嵌套）
    params/{chr,atk,mob,skl}.json
                             按已知字段名数值化后的结构化参数（供 web-client / 服务端消费）
    ani.json                 117,679 个 .ani 的二进制/文本解析结果（字段与 pvfFormat.ts 对齐）
    npk-index.json           ImagePacks2/ImagePacks4/SoundPacks 全部 NPK 条目索引

设计原则：
  * 无损优先：scripts/*.json 是原始 KV 的完整复刻，行级可追溯；派生 params 只是视图。
  * 版本/数据驱动：不硬编码任何职业/怪物/技能名，全部从 Script.pvf 解析。
  * 校验和：源 PVF sha256、每类脚本字节数、每个导出文件 sha256 都写入 manifest。
  * 幂等：失败时保留上次成功产物；先写临时文件再原子替换。

复现：
    python web-client/tools/export_a12_params.py \
        --pvf game-files/ch12/Script.pvf --game-root game-files/ch12 --out analysis/pvf
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import pathlib
import re
import sys
import time
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from pvf_reader import PvfReader  # noqa: E402
from pvf_script_parser import (  # noqa: E402
    decode_pvf_text,
    parse_text_script,
    parse_number,
    parse_numbers,
    extract_enums,
    extract_paths,
    extract_refs,
    raw_clean,
    split_comment,
)
from ani_parser_v2 import (  # noqa: E402
    FRAME_PROP_TAGS,
    GLOBAL_TAGS,
    parse_ani_any,
    looks_like_text_ani,
)
from npk_reader import list_npk_entries  # noqa: E402

SCHEMA_VERSION = 1
TEXT_EXTS = (".chr", ".atk", ".mob", ".skl")
NPK_DIRS = ("ImagePacks2", "ImagePacks4", "SoundPacks")


# --------------------------------------------------------------------------- #
# 基础工具
# --------------------------------------------------------------------------- #
def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fp:
        for chunk in iter(lambda: fp.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def write_json_atomic(path: pathlib.Path, obj: Any, indent: Optional[int] = None) -> Tuple[int, str]:
    """先写临时文件再替换，返回 (字节数, sha256)。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    if indent is None:
        text = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    else:
        text = json.dumps(obj, ensure_ascii=False, indent=indent)
    data = text.encode("utf-8")
    with tmp.open("wb") as fp:
        fp.write(data)
    os.replace(tmp, path)
    return len(data), hashlib.sha256(data).hexdigest()


def enum_first(text: str) -> Optional[str]:
    vals = extract_enums(text)
    return vals[0] if vals else None


def num_list(text: str) -> List[Any]:
    return parse_numbers(text)


def scalar_or_list(text: str) -> Any:
    vals = parse_numbers(text)
    if len(vals) == 1:
        return vals[0]
    return vals


def pair_list(text: str) -> List[Any]:
    """把 `a b c d` 切成 [[a,b],[c,d],...]；奇数尾保留为末元素。"""
    vals = parse_numbers(text)
    out: List[Any] = []
    for i in range(0, len(vals) - 1, 2):
        out.append([vals[i], vals[i + 1]])
    if len(vals) % 2:
        out.append(vals[-1])
    return out


# --------------------------------------------------------------------------- #
# 文本脚本：全量无损树
# --------------------------------------------------------------------------- #
def export_scripts(
    pvf: PvfReader, paths: List[str], out_dir: pathlib.Path, ext: str
) -> Dict[str, Any]:
    started = time.time()
    files: Dict[str, Any] = {}
    lossy_total = 0
    bytes_total = 0
    for p in paths:
        raw = pvf.read_bytes(p)
        if raw is None:
            files[p] = {"error": "missing-in-pvf"}
            continue
        text, lossy = decode_pvf_text(raw)
        doc = parse_text_script(text)
        files[p] = {
            "size": len(raw),
            "sha256": sha256_bytes(raw),
            "lossy": lossy,
            "items": doc["items"],
        }
        if doc["loose"]:
            files[p]["loose"] = doc["loose"]
        if doc.get("orphanCloses"):
            files[p]["orphanCloses"] = doc["orphanCloses"]
        lossy_total += lossy
        bytes_total += len(raw)

    payload = {
        "schema": SCHEMA_VERSION,
        "kind": "pvf-text-script-tree",
        "encoding": "cp949",
        "note": "items 为有序节点：kv 节点 [k,v,...] 原始值串；sec 节点带 items/raw；raw 行保留行内注释。",
        "count": len(paths),
        "bytes": bytes_total,
        "lossyChars": lossy_total,
        "files": files,
    }
    size, digest = write_json_atomic(out_dir / "scripts" / f"{ext[1:]}.json", payload)
    return {
        "count": len(paths),
        "bytes": bytes_total,
        "lossyChars": lossy_total,
        "jsonBytes": size,
        "jsonSha256": digest,
        "elapsedSec": round(time.time() - started, 2),
    }


def load_script_doc(pvf: PvfReader, path: str) -> Optional[Dict[str, Any]]:
    raw = pvf.read_bytes(path)
    if raw is None:
        return None
    text, _lossy = decode_pvf_text(raw)
    return parse_text_script(text)


def top_kvs(items: List[Dict[str, Any]]) -> List[Tuple[str, str]]:
    return [(it["k"], it["v"]) for it in items if it.get("t") == "kv"]


def secs(items: List[Dict[str, Any]], key: Optional[str] = None) -> List[Dict[str, Any]]:
    out = [it for it in items if it.get("t") == "sec"]
    if key is not None:
        out = [s for s in out if s["k"] == key]
    return out


def kv_all(items: List[Dict[str, Any]]) -> Dict[str, List[str]]:
    out: Dict[str, List[str]] = {}
    for k, v in top_kvs(items):
        out.setdefault(k, []).append(v)
    return out


def sec_kv(sec: Dict[str, Any]) -> Dict[str, List[str]]:
    return kv_all(sec.get("items", []))


def sec_values(sec: Dict[str, Any]) -> Dict[str, Any]:
    """sec 内的 kv：单值->标量，多值->列表；原样保留字符串。"""
    out: Dict[str, Any] = {}
    for k, vals in sec_kv(sec).items():
        out[k] = vals[0] if len(vals) == 1 else vals
    return out


def image_ref_list(sec: Dict[str, Any]) -> List[Dict[str, Any]]:
    """解析 `[icon]` 风格：`path` index 成对。"""
    out: List[Dict[str, Any]] = []
    for item in sec.get("items", []):
        if item.get("t") != "kv":
            continue
        v = item["v"]
        for m in re.finditer(r"`([^`]*)`\s*(\d+)", v):
            out.append({"image": m.group(1), "index": int(m.group(2))})
    return out


# --------------------------------------------------------------------------- #
# 派生参数：.chr
# --------------------------------------------------------------------------- #
def derive_chr(pvf: PvfReader, path: str) -> Optional[Dict[str, Any]]:
    doc = load_script_doc(pvf, path)
    if doc is None:
        return None
    items = doc["items"]
    out: Dict[str, Any] = {"path": path}
    kv = kv_all(items)
    if "job" in kv:
        out["job"] = enum_first(kv["job"][0])
    if "width" in kv:
        w = num_list(kv["width"][0])
        if len(w) >= 2:
            out["width"], out["depth"] = w[0], w[1]
    if "growtype name" in kv:
        out["growtypeNames"] = extract_refs(kv["growtype name"][0])

    # 依出现顺序遍历顶层：initial value / growtype N / awakening N / skill 归属
    current_owner = "initial"
    owner_values: Dict[str, Dict[str, Any]] = {}
    owner_skills: Dict[str, List[List[Any]]] = {}
    for it in items:
        if it.get("t") == "kv":
            k = it["k"]
            if k == "module damage rate":
                out.setdefault("moduleDamageRate", []).append(num_list(it["v"]))
            elif k == "awakening name":
                out.setdefault("awakeningNames", []).append(extract_refs(it["v"]))
            continue
        if it.get("t") != "sec":
            continue
        k = it["k"]
        if k in ("initial value",):
            current_owner = "initial"
            vals = sec_values(it)
            owner_values[current_owner] = {
                sk: (num_list(v)[0] if len(num_list(v)) == 1 else num_list(v))
                for sk, v in vals.items()
            }
        elif k.startswith("growtype ") and k[9:].isdigit():
            current_owner = k
            vals = sec_values(it)
            owner_values[current_owner] = {
                sk: (num_list(v)[0] if len(num_list(v)) == 1 else num_list(v))
                for sk, v in vals.items()
            }
        elif k.startswith("awakening ") and k[10:].isdigit():
            current_owner = k
            vals = sec_values(it)
            owner_values[current_owner] = {
                sk: (num_list(v)[0] if len(num_list(v)) == 1 else num_list(v))
                for sk, v in vals.items()
            }
        elif k == "skill":
            rows = []
            for line in raw_clean(it):
                toks = num_list(line)
                if len(toks) >= 2 and all(isinstance(t, (int, float)) for t in toks[:2]):
                    rows.append([int(toks[0]), int(toks[1])])
            owner_skills.setdefault(current_owner, []).extend(rows)

    if "initial" in owner_values:
        out["initialValue"] = owner_values["initial"]
    growtypes = {k: v for k, v in owner_values.items() if k != "initial"}
    if growtypes:
        out["growtypes"] = growtypes
    if owner_skills:
        out["skills"] = {k: v for k, v in owner_skills.items()}

    # motions / attack info：顶层 kv 与 raw 块统一收集
    out["motions"] = {}
    out["attackInfo"] = []
    for k, vals in kv.items():
        if k.endswith(" motion"):
            out["motions"][k[: -len(" motion")]] = [p for v in vals for p in extract_paths(v)] or vals
        elif k.endswith(" info") and any(extract_paths(v) for v in vals):
            out["attackInfo"].extend(p for v in vals for p in extract_paths(v))
    for s in secs(items):
        k = s["k"]
        if k.endswith(" motion") or k.endswith(" info"):
            paths_found = [p for line in raw_clean(s) for p in extract_paths(line)]
            if k.endswith(" motion"):
                out["motions"][k[: -len(" motion")]] = paths_found
            elif k in ("attack info", "etc attack info"):
                out["attackInfo"].extend(paths_found)
            else:
                out.setdefault("combatTables", {})[k] = paths_found or raw_clean(s)

    # 其余未被上面消费的标量 kv 原样给出（resistance / body image path 等）
    scalar: Dict[str, Any] = {}
    for k, vals in kv.items():
        if k in ("job", "width", "growtype name", "module damage rate", "awakening name"):
            continue
        if k.endswith(" motion") or (k.endswith(" info") and any(extract_paths(v) for v in vals)):
            continue
        if len(vals) == 1:
            scalar[k] = vals[0]
        else:
            scalar[k] = vals
    if scalar:
        out["kv"] = scalar
    return out


# --------------------------------------------------------------------------- #
# 派生参数：.atk
# --------------------------------------------------------------------------- #
def parse_atk_fields(items: List[Dict[str, Any]]) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    kv = kv_all(items)
    if "damage bonus" in kv:
        out["damageBonus"] = num_list(kv["damage bonus"][0])[0]
    if "attack type" in kv:
        out["attackType"] = enum_first(kv["attack type"][0])
    for key, target in (
        ("weapon damage apply", "weaponDamageApply"),
        ("attack enemy", "attackEnemy"),
        ("attack friend", "attackFriend"),
        ("attack myself", "attackMyself"),
    ):
        if key in kv:
            out[target] = num_list(kv[key][0])[0]
    if "elemental property" in kv:
        out["elementalProperty"] = enum_first(kv["elemental property"][0])
    if "damage reaction" in kv:
        out["damageReaction"] = enum_first(kv["damage reaction"][0])
    for key, target in (
        ("push aside", "pushAside"),
        ("lift up", "liftUp"),
        ("knuck back", "knuckBack"),
        ("damage", "damage"),
        ("absolute damage", "absoluteDamage"),
        ("stuck", "stuck"),
        ("bounce", "bounce"),
    ):
        if key in kv:
            out[target] = scalar_or_list(kv[key][0])
    if "attack direction" in kv:
        out["attackDirection"] = enum_first(kv["attack direction"][0])
    if "hit wav" in kv:
        out["hitWav"] = enum_first(kv["hit wav"][0]) or kv["hit wav"][0]
    if "hit info" in kv:
        v = kv["hit info"][0]
        out["hitInfo"] = {
            "tags": extract_enums(v),
            "numbers": parse_numbers(v.split("`")[-1] if "`" in v else v),
        }
    if "active status" in kv:
        v = kv["active status"][0]
        tail = v.split("`")[-1] if "`" in v else v
        out["activeStatus"] = {
            "status": enum_first(v),
            "params": parse_numbers(tail),
            "raw": v,
        }
    # pvp 覆盖块
    pvp_secs = secs(items, "pvp")
    if pvp_secs:
        merged: Dict[str, Any] = {}
        for s in pvp_secs:
            merged.update(parse_atk_fields(s.get("items", [])))
        if merged:
            out["pvp"] = merged
    # 其余 kv 原样保留
    rest: Dict[str, Any] = {}
    known = {
        "damage bonus", "attack type", "weapon damage apply", "attack enemy", "attack friend",
        "attack myself", "elemental property", "damage reaction", "push aside", "lift up",
        "knuck back", "damage", "absolute damage", "stuck", "bounce", "attack direction",
        "hit wav", "hit info", "active status",
    }
    for k, vals in kv.items():
        if k in known:
            continue
        if k.endswith(" motion"):
            out.setdefault("motions", {})[k] = [p for v in vals for p in extract_paths(v)] or vals
            continue
        rest[k] = vals[0] if len(vals) == 1 else vals
    if rest:
        out["other"] = rest
    return out


def derive_atk(pvf: PvfReader, path: str) -> Optional[Dict[str, Any]]:
    doc = load_script_doc(pvf, path)
    if doc is None:
        return None
    out = parse_atk_fields(doc["items"])
    out["path"] = path
    # 任意加密块（rare）：原样保留
    other_secs = [s for s in secs(doc["items"]) if s["k"] != "pvp"]
    if other_secs:
        out["sections"] = {s["k"]: raw_clean(s) for s in other_secs}
    return out


# --------------------------------------------------------------------------- #
# 派生参数：.mob
# --------------------------------------------------------------------------- #
def derive_mob(pvf: PvfReader, path: str) -> Optional[Dict[str, Any]]:
    doc = load_script_doc(pvf, path)
    if doc is None:
        return None
    items = doc["items"]
    kv = kv_all(items)
    out: Dict[str, Any] = {"path": path}
    if "name" in kv:
        out["name"] = extract_refs(kv["name"][0]) or kv["name"][0]
    if "width" in kv:
        w = num_list(kv["width"][0])
        if len(w) >= 2:
            out["width"], out["depth"] = w[0], w[1]
    for key, target in (
        ("level", "level"),
        ("move speed", "moveSpeed"),
        ("attack speed", "attackSpeed"),
        ("cast speed", "castSpeed"),
        ("hit recovery", "hitRecovery"),
        ("weight", "weight"),
    ):
        if key in kv:
            vals = num_list(kv[key][0])
            out[target] = [vals[0], vals[1]] if len(vals) >= 2 else vals[0]
    for key, target in (
        ("sight", "sight"),
        ("targeting nearest", "targetingNearest"),
        ("warlike", "warlike"),
        ("attack delay", "attackDelay"),
        ("thinking term", "thinkingTerm"),
        ("destination change term", "destinationChangeTerm"),
    ):
        if key in kv:
            out[target] = scalar_or_list(kv[key][0])
    if "category" in kv:
        pass
    for s in secs(items):
        k = s["k"]
        if k == "category":
            out["category"] = [e for line in raw_clean(s) for e in extract_enums(line)]
        elif k == "ability category":
            rows = []
            for line in raw_clean(s):
                enums = extract_enums(line)
                nums = parse_numbers(line.split("`")[-1])
                if enums and nums:
                    rows.append({"stat": enums[0], "multiplier": nums[0]})
            out["abilityCategory"] = rows
        elif k == "attack info":
            out.setdefault("attackInfo", []).extend(p for line in raw_clean(s) for p in extract_paths(line))
        elif k in ("waiting motion", "move motion", "damage motion 1", "damage motion 2", "down motion", "overturn motion", "sit motion", "attack motion", "etc motion"):
            out.setdefault("motions", {})[k] = [p for line in raw_clean(s) for p in extract_paths(line)]
        elif k == "attack kind":
            rows = []
            for line in raw_clean(s):
                rows.append(num_list(line))
            out["attackKind"] = rows
        elif k == "item":
            rows = []
            for line in raw_clean(s):
                toks = num_list(line)
                if len(toks) >= 2:
                    rows.append(toks)
            out["item"] = rows
        elif k == "common champion drop item":
            rows = []
            for line in raw_clean(s):
                toks = num_list(line)
                if toks:
                    rows.append(toks)
            out["commonChampionDropItem"] = rows
        elif k == "independent drop":
            rows = []
            for line in raw_clean(s):
                toks = num_list(line)
                if toks:
                    rows.append(toks)
            out["independentDrop"] = rows
        elif k == "face image":
            pass
        elif k in ("normal", "expert", "master", "king", "hero"):
            out.setdefault("difficultyAi", {})[k] = [p for line in raw_clean(s) for p in extract_paths(line)]
        elif k == "die effect":
            pass
    if "face image" in kv:
        v = kv["face image"][0]
        em = re.search(r"`([^`]*)`\s*(\d+)?", v)
        if em:
            out["faceImage"] = {"image": em.group(1), "index": int(em.group(2)) if em.group(2) else 0}
    if "die effect" in kv:
        out["dieEffect"] = num_list(kv["die effect"][0])
    res: Dict[str, Any] = {}
    for k, vals in kv.items():
        if k.endswith(" resistance"):
            res[k] = num_list(vals[0])[0] if len(num_list(vals[0])) == 1 else num_list(vals[0])
    if res:
        out["resistances"] = res
    # 其余 kv 原样
    known = {
        "name", "width", "level", "move speed", "attack speed", "cast speed", "hit recovery",
        "weight", "sight", "targeting nearest", "warlike", "attack delay", "thinking term",
        "destination change term", "face image", "die effect",
    }
    rest: Dict[str, Any] = {}
    for k, vals in kv.items():
        if k in known or k.endswith(" resistance"):
            continue
        rest[k] = vals[0] if len(vals) == 1 else vals
    if rest:
        out["other"] = rest
    return out


# --------------------------------------------------------------------------- #
# 派生参数：.skl
# --------------------------------------------------------------------------- #
def _matrix_from_raw(sec: Dict[str, Any]) -> Any:
    rows = []
    for line in raw_clean(sec):
        toks = num_list(line)
        if toks:
            rows.append(toks)
    return rows


def derive_skl(pvf: PvfReader, path: str) -> Optional[Dict[str, Any]]:
    doc = load_script_doc(pvf, path)
    if doc is None:
        return None
    items = doc["items"]
    kv = kv_all(items)
    out: Dict[str, Any] = {"path": path}
    for key, target in (
        ("name", "name"), ("name2", "name2"),
        ("basic explain", "basicExplain"), ("explain", "explain"),
        ("explain ex", "explainEx"), ("basic explain ex", "basicExplainEx"),
    ):
        if key in kv:
            out[target] = extract_refs(kv[key][0]) or kv[key][0]
    if "type" in kv:
        out["type"] = enum_first(kv["type"][0])
    for key, target in (
        ("skill class", "skillClass"),
        ("maximum level", "maximumLevel"),
        ("required level", "requiredLevel"),
        ("required level range", "requiredLevelRange"),
        ("durability decrease rate", "durabilityDecreaseRate"),
        ("feature skill type", "featureSkillType"),
        ("feature skill index", "featureSkillIndex"),
    ):
        if key in kv:
            out[target] = num_list(kv[key][0])[0]
    if "growtype maximum level" in kv:
        out["growtypeMaximumLevel"] = num_list(kv["growtype maximum level"][0])
    if "weapon effect type" in kv:
        out["weaponEffectType"] = enum_first(kv["weapon effect type"][0])

    for s in secs(items):
        k = s["k"]
        if k == "pre required skill":
            rows = []
            for line in raw_clean(s):
                toks = num_list(line)
                if len(toks) >= 2:
                    rows.append([int(toks[0]), int(toks[1])])
            out["preRequiredSkill"] = rows
        elif k == "skill fitness growtype":
            out["skillFitnessGrowtype"] = [int(x) for line in raw_clean(s) for x in num_list(line) if isinstance(x, (int, float))]
        elif k == "static data":
            out["staticData"] = [num_list(line)[0] for line in raw_clean(s) if num_list(line)]
        elif k == "icon":
            out["icons"] = image_ref_list(s)
        elif k == "command":
            out["command"] = raw_clean(s)
        elif k in ("dungeon", "pvp", "death tower", "warroom"):
            sub = sec_kv(s)
            block: Dict[str, Any] = {}
            for kk, vals in sub.items():
                if kk in ("level info", "level property"):
                    continue
                block[kk] = num_list(vals[0]) if len(vals) == 1 else [num_list(v) for v in vals]
            # level property / level info 以子块形式出现时单独抓取
            for sub2 in secs(s.get("items", [])):
                if sub2["k"] == "level info":
                    block["levelInfo"] = _matrix_from_raw(sub2)
                elif sub2["k"] == "level property":
                    block["levelProperty"] = _matrix_from_raw(sub2)
                elif sub2["k"] == "static data":
                    block["staticData"] = [num_list(line)[0] for line in raw_clean(sub2) if num_list(line)]
            out.setdefault("modes", {})[k] = block
        elif k == "static data":
            out["staticData"] = [num_list(line)[0] for line in raw_clean(s) if num_list(line)]
        elif k == "level info":
            out["levelInfo"] = _matrix_from_raw(s)
        elif k == "level property":
            out["levelProperty"] = _matrix_from_raw(s)
        elif k not in ("level info",):
            out.setdefault("sections", {})[k] = raw_clean(s)

    if "purchase cost" in kv:
        out["purchaseCost"] = num_list(kv["purchase cost"][0])
    if "special purchase cost" in kv:
        out["specialPurchaseCost"] = kv["special purchase cost"][0]
    known = {
        "name", "name2", "basic explain", "explain", "explain ex", "basic explain ex",
        "type", "skill class", "maximum level", "required level", "required level range",
        "durability decrease rate", "feature skill type", "feature skill index",
        "growtype maximum level", "weapon effect type", "purchase cost", "special purchase cost",
        "command key explain", "skill command advantage", "start cool time",
    }
    rest: Dict[str, Any] = {}
    for k, vals in kv.items():
        if k in known:
            continue
        rest[k] = vals[0] if len(vals) == 1 else vals
    if rest:
        out["other"] = rest
    return out


DERIVERS: Dict[str, Callable[[PvfReader, str], Optional[Dict[str, Any]]]] = {
    ".chr": derive_chr,
    ".atk": derive_atk,
    ".mob": derive_mob,
    ".skl": derive_skl,
}


def export_params(
    pvf: PvfReader, ext: str, paths: List[str], out_dir: pathlib.Path
) -> Dict[str, Any]:
    started = time.time()
    derive = DERIVERS[ext]
    result: Dict[str, Any] = {}
    errors: List[Dict[str, str]] = []
    for p in paths:
        try:
            d = derive(pvf, p)
        except Exception as ex:  # 单个文件异常不拖垮全量
            errors.append({"path": p, "error": f"{type(ex).__name__}: {ex}"})
            continue
        if d is not None:
            result[p] = d
    payload = {
        "schema": SCHEMA_VERSION,
        "kind": f"derived-{ext[1:]}-params",
        "count": len(result),
        "errors": errors,
        "files": result,
    }
    size, digest = write_json_atomic(out_dir / "params" / f"{ext[1:]}.json", payload)
    return {
        "count": len(result),
        "errors": len(errors),
        "jsonBytes": size,
        "jsonSha256": digest,
        "elapsedSec": round(time.time() - started, 2),
    }


# --------------------------------------------------------------------------- #
# .ani 全量
# --------------------------------------------------------------------------- #
def export_ani(pvf: PvfReader, paths: List[str], out_dir: pathlib.Path) -> Dict[str, Any]:
    started = time.time()
    stats: Dict[str, Any] = {
        "binary": 0, "text": 0, "empty": 0,
        "frames": 0, "images": 0, "damageBoxes": 0, "attackBoxes": 0,
        "globalTags": {}, "propTags": {}, "graphicEffects": {}, "frameCountDist": {},
    }
    errors: List[Dict[str, str]] = []
    bytes_total = 0
    out_path = out_dir / "ani.json"
    tmp = out_path.with_suffix(".json.tmp")
    out_dir.mkdir(parents=True, exist_ok=True)
    h = hashlib.sha256()
    size = 0

    note = (
        "frames 字段与 web-client/src/pvfFormat.ts 的 AniFrameDef 对齐；"
        "默认值已省略（scaleX/scaleY=1、rotation=0、r/g/b/a=255、graphicEffect=0、flipH/flipV=false）。"
        "extras/globalExtras 为语义未定的标签原值。"
    )
    written = 0
    with tmp.open("wb") as fp:
        def w(s: str) -> None:
            nonlocal size
            b = s.encode("utf-8")
            fp.write(b)
            h.update(b)
            size += len(b)

        w('{"schema":%d,"kind":"ani-parsed","note":%s,"files":{'
          % (SCHEMA_VERSION, json.dumps(note, ensure_ascii=False)))
        for p in paths:
            raw = pvf.read_bytes(p)
            if raw is None:
                errors.append({"path": p, "error": "missing-in-pvf"})
                continue
            bytes_total += len(raw)
            try:
                parsed = parse_ani_any(raw, stats)
            except Exception as ex:
                errors.append({"path": p, "error": f"{type(ex).__name__}: {ex}"})
                continue
            parsed["size"] = len(raw)
            if written:
                w(",")
            w(json.dumps(p, ensure_ascii=False))
            w(":")
            w(json.dumps(parsed, ensure_ascii=False, separators=(",", ":")))
            written += 1
        w('},"count":%d,"bytes":%d,"stats":%s,"errors":%s}'
          % (written, bytes_total,
             json.dumps(stats, ensure_ascii=False, separators=(",", ":")),
             json.dumps(errors, ensure_ascii=False, separators=(",", ":"))))
    os.replace(tmp, out_path)
    digest = h.hexdigest()
    return {
        "count": written,
        "errors": len(errors),
        "formats": {"binary": stats["binary"], "text": stats["text"], "empty": stats["empty"]},
        "frames": stats["frames"],
        "damageBoxes": stats["damageBoxes"],
        "attackBoxes": stats["attackBoxes"],
        "propTags": stats["propTags"],
        "globalTags": stats["globalTags"],
        "graphicEffects": stats["graphicEffects"],
        "frameCountDist": stats["frameCountDist"],
        "textKeys": stats.get("textKeys", {}),
        "jsonBytes": size,
        "jsonSha256": digest,
        "elapsedSec": round(time.time() - started, 2),
    }


# --------------------------------------------------------------------------- #
# NPK 索引
# --------------------------------------------------------------------------- #
def export_npk(game_root: pathlib.Path, out_dir: pathlib.Path) -> Dict[str, Any]:
    started = time.time()
    packs: List[Dict[str, Any]] = []
    by_dir: Dict[str, Any] = {}
    entry_total = 0
    bytes_total = 0
    for d in NPK_DIRS:
        dir_path = game_root / d
        if not dir_path.is_dir():
            continue
        dstat: Dict[str, Any] = {"packs": 0, "entries": 0, "bytes": 0}
        for f in sorted(dir_path.iterdir()):
            if not f.is_file() or f.suffix.lower() != ".npk":
                continue
            es = list_npk_entries(f)
            size = f.stat().st_size
            rec: Dict[str, Any] = {
                "dir": d,
                "name": f.name,
                "size": size,
                "entries": [],
            }
            for e in es:
                rec["entries"].append([e.name, e.offset, e.size])
            packs.append(rec)
            entry_total += len(es)
            bytes_total += size
            dstat["packs"] += 1
            dstat["entries"] += len(es)
            dstat["bytes"] += size
        by_dir[d] = dstat

    payload = {
        "schema": SCHEMA_VERSION,
        "kind": "npk-index",
        "note": "entries 为 [name, offset, size]；name 为 NPK 表内 XOR 解码后的 latin1 小写路径。",
        "source": str(game_root.name),
        "packs": len(packs),
        "entries": entry_total,
        "bytes": bytes_total,
        "byDir": by_dir,
        "index": packs,
    }
    size, digest = write_json_atomic(out_dir / "npk-index.json", payload)
    return {
        "packs": len(packs),
        "entries": entry_total,
        "bytes": bytes_total,
        "byDir": by_dir,
        "jsonBytes": size,
        "jsonSha256": digest,
        "elapsedSec": round(time.time() - started, 2),
    }


def export_pvf_index(pvf: PvfReader, out_dir: pathlib.Path) -> Dict[str, Any]:
    """全量 PVF 条目索引（number/path/length/key/offset），按 number 排序。"""
    started = time.time()
    out_path = out_dir / "pvf-index.json"
    tmp = out_path.with_suffix(".json.tmp")
    out_dir.mkdir(parents=True, exist_ok=True)
    entries = sorted(pvf.entries.values(), key=lambda e: e.number)
    h = hashlib.sha256()
    size = 0
    with tmp.open("wb") as fp:
        def w(s: str) -> None:
            nonlocal size
            b = s.encode("utf-8")
            fp.write(b)
            h.update(b)
            size += len(b)

        w('{"schema":%d,"kind":"pvf-entry-index","count":%d,"entries":['
          % (SCHEMA_VERSION, len(entries)))
        for i, e in enumerate(entries):
            if i:
                w(",")
            w(json.dumps([e.number, e.path, e.length, e.key, e.offset], ensure_ascii=False,
                         separators=(",", ":")))
        w("]}")
    os.replace(tmp, out_path)
    return {
        "count": len(entries),
        "jsonBytes": size,
        "jsonSha256": h.hexdigest(),
        "elapsedSec": round(time.time() - started, 2),
    }


def _value_kind(v: Optional[str]) -> str:
    if v is None:
        return "block"
    if "<" in v and "::" in v:
        return "string-link"
    if re.search(r"`\[[^\]]*\]`", v):
        return "enum"
    if "`" in v:
        return "quoted"
    toks = v.split()
    nums = [parse_number(t) for t in toks]
    if toks and all(isinstance(x, (int, float)) for x in nums):
        return "number" if len(toks) == 1 else "number[]"
    return "string"


def collect_text_fields(
    pvf: PvfReader, paths: List[str]
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """统计某类文本脚本所有键（含块内键）的出现次数、值类型与样例。"""
    by_key: Dict[str, Dict[str, Any]] = {}
    by_path: Dict[str, Dict[str, Any]] = {}

    def add(table: Dict[str, Dict[str, Any]], key: str, value: Optional[str], fpath: str, kind: str) -> None:
        e = table.get(key)
        if e is None:
            e = {"count": 0, "files": set(), "kinds": {}, "samples": []}
            table[key] = e
        e["count"] += 1
        e["files"].add(fpath)
        e["kinds"][kind] = e["kinds"].get(kind, 0) + 1
        if value is not None and len(e["samples"]) < 3 and value not in e["samples"] and len(value) <= 200:
            e["samples"].append(value)

    def walk(items: List[Dict[str, Any]], prefix: str, fpath: str) -> None:
        for it in items:
            if it.get("t") == "kv":
                k = it["k"]
                v = it["v"]
                kind = _value_kind(v)
                add(by_key, k, v, fpath, kind)
                add(by_path, prefix + k, v, fpath, kind)
            elif it.get("t") == "sec":
                k = it["k"]
                add(by_key, k, None, fpath, "block")
                add(by_path, prefix + k, None, fpath, "block")
                walk(it.get("items", []), prefix + k + "/", fpath)

    errors: List[Dict[str, str]] = []
    for p in paths:
        try:
            doc = load_script_doc(pvf, p)
        except Exception as ex:
            errors.append({"path": p, "error": f"{type(ex).__name__}: {ex}"})
            continue
        if doc is None:
            continue
        walk(doc["items"], "", p)

    def finalize(table: Dict[str, Dict[str, Any]]) -> Dict[str, Any]:
        out: Dict[str, Any] = {}
        for k in sorted(table):
            e = table[k]
            out[k] = {
                "count": e["count"],
                "files": len(e["files"]),
                "kinds": e["kinds"],
                "samples": e["samples"],
            }
        return out

    return finalize(by_key), finalize(by_path)


def export_field_tables(
    pvf: PvfReader,
    out_dir: pathlib.Path,
    ani_info: Dict[str, Any],
    design_path: pathlib.Path,
) -> Dict[str, Any]:
    """生成 fields-a12.json：按 t6 `pvf-fields-a12.json` 的原始键名汇总字段表并核对。"""
    started = time.time()
    design: Optional[Dict[str, Any]] = None
    if design_path.exists():
        design = json.loads(design_path.read_text(encoding="utf-8"))

    script_types: Dict[str, Any] = {}
    try:
        design_rel = str(design_path.resolve().relative_to(pathlib.Path.cwd().resolve())).replace("\\", "/")
    except ValueError:
        design_rel = str(design_path)
    alignment: Dict[str, Any] = {
        "designFile": design_rel,
        "checkedExtensions": [],
        "matched": [],
        "missingInPvf": [],
        "notes": [],
    }
    for ext in TEXT_EXTS:
        paths = sorted(k for k in pvf.entries if k.endswith(ext))
        by_key, by_path = collect_text_fields(pvf, paths)
        script_types[ext] = {
            "format": "text-kv",
            "encoding": "cp949",
            "files": len(paths),
            "keyCount": len(by_key),
            "keys": by_key,
            "paths": by_path,
        }
        if design is not None:
            dfields = design.get("scriptTypes", {}).get(ext, {}).get("fields", {})
            if dfields:
                alignment["checkedExtensions"].append(ext)
                for k in dfields:
                    ref = f"{ext}:{k}"
                    if k in by_key:
                        alignment["matched"].append(ref)
                    # t6 用 N 表示按数字展开的占位键
                    elif k.endswith(" N") or k.endswith(" N+1"):
                        prefix = k[: -len(" N")] if k.endswith(" N") else k[: -len(" N+1")]
                        if any(kk.startswith(prefix) for kk in by_key):
                            alignment["matched"].append(ref + "(placeholder)")
                        else:
                            alignment["missingInPvf"].append(ref)
                    else:
                        alignment["missingInPvf"].append(ref)

    # .ani 的字段表（tag 表 + 频次），语义未定的 tag 标注 UNKNOWN
    frame_tags = []
    for tkey, count in sorted(ani_info.get("propTags", {}).items(), key=lambda kv: -kv[1]):
        tag = int(tkey, 16)
        frame_tags.append({
            "tag": tkey,
            "count": count,
            "meaning": FRAME_PROP_TAGS.get(tag, "UNKNOWN"),
        })
    global_tags = []
    for tkey, count in sorted(ani_info.get("globalTags", {}).items(), key=lambda kv: -kv[1]):
        tag = int(tkey, 16)
        global_tags.append({
            "tag": tkey,
            "count": count,
            "meaning": GLOBAL_TAGS.get(tag, "UNKNOWN"),
        })
    script_types[".ani"] = {
        "format": "binary(+text fallback)",
        "encoding": "latin1/ascii 字符串；文本回退 cp949",
        "files": ani_info.get("count", 0),
        "formats": ani_info.get("formats", {}),
        "frames": ani_info.get("frames", 0),
        "damageBoxes": ani_info.get("damageBoxes", 0),
        "attackBoxes": ani_info.get("attackBoxes", 0),
        "framePropTags": frame_tags,
        "globalTags": global_tags,
        "graphicEffects": ani_info.get("graphicEffects", {}),
        "frameCountDist": ani_info.get("frameCountDist", {}),
        "textKeys": ani_info.get("textKeys", {}),
    }
    alignment["notes"] = [
        "t6 中 .atk 的 [hit info] 标为 block，但 A12 实测为行内 kv（`[blow]` `[no blood]` 200 1.5），字段统计按 kv 归类。",
        "t6 的 .skl level info 首行整数为列数；本导出原样保留矩阵行，未做列宽推断。",
        "t6 中 .ani 的 0x0b GRAPHIC EFFECT 附带负载 6→+6B 与 A12 实测不符：实测值=6 时为 4 字节（修正后 117,634 个二进制 .ani 全部恰好对齐）。",
        "t6 中 .ani 未列 帧属性 0x01(u8)/0x18(u16)/0x1a(u32)、全局 0x12(15B)/0x1c(2B)；本导出按实测长度解析并标注 UNKNOWN 语义。",
    ]
    payload = {
        "schemaVersion": 1,
        "appliesTo": "ch12",
        "alignedWith": "docs/design/examples/pvf-fields-a12.json",
        "description": "阶段 A 字段表：按 t6 原始键名汇总 A12 实测字段、类型与样例；完整原始结构见 scripts/*.json。",
        "scriptTypes": script_types,
        "alignment": alignment,
    }
    size, digest = write_json_atomic(out_dir / "fields-a12.json", payload)
    return {
        "jsonBytes": size,
        "jsonSha256": digest,
        "elapsedSec": round(time.time() - started, 2),
        "alignment": {
            "checkedExtensions": alignment["checkedExtensions"],
            "matched": len(alignment["matched"]),
            "missingInPvf": alignment["missingInPvf"],
        },
    }


# --------------------------------------------------------------------------- #
# 主流程
# --------------------------------------------------------------------------- #
def main(argv: Optional[List[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="导出 A12 PVF/NPK 全量参数 JSON")
    ap.add_argument("--pvf", default="game-files/ch12/Script.pvf", help="Script.pvf 路径")
    ap.add_argument("--game-root", default="game-files/ch12", help="ch12 根目录（含 ImagePacks2 等）")
    ap.add_argument("--out", default="analysis/pvf", help="输出目录")
    ap.add_argument("--types", default="chr,atk,mob,skl,ani,npk,fields", help="要导出的类别（逗号分隔）")
    ap.add_argument("--manifest-only", action="store_true", help="只重新生成 manifest 并校验")
    args = ap.parse_args(argv)

    root = pathlib.Path.cwd()
    pvf_path = (root / args.pvf).resolve()
    game_root = (root / args.game_root).resolve()
    out_dir = (root / args.out).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    types = [t.strip().lower() for t in args.types.split(",") if t.strip()]

    if not pvf_path.exists():
        print(f"[error] Script.pvf 不存在: {pvf_path}", file=sys.stderr)
        return 2

    manifest_path = out_dir / "manifest.json"
    previous: Dict[str, Any] = {}
    if manifest_path.exists():
        try:
            previous = json.loads(manifest_path.read_text(encoding="utf-8"))
        except Exception:
            previous = {}

    manifest: Dict[str, Any] = {}
    if args.manifest_only and previous:
        manifest = previous
    else:
        manifest = {
            "schema": SCHEMA_VERSION,
            "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
            "tools": {
                "pvf": str(pvf_path.relative_to(root)).replace("\\", "/"),
                "gameRoot": str(game_root.relative_to(root)).replace("\\", "/"),
                "python": sys.version.split()[0],
            },
            "source": {},
            "exports": {},
            "verify": {},
        }

    t0 = time.time()
    if not args.manifest_only:
        manifest["source"]["scriptPvf"] = {
            "path": str(pvf_path.relative_to(root)).replace("\\", "/"),
            "size": pvf_path.stat().st_size,
            "sha256": sha256_file(pvf_path),
        }

        pvf = PvfReader(pvf_path)
        manifest["source"]["pvfHeader"] = {
            "version": f"0x{pvf.version:x}",
            "fileCount": pvf.file_count,
            "entriesParsed": len(pvf.entries),
            "legacyXor": pvf.legacy_xor,
            "bodyBase": pvf.body_base,
        }
        ext_stats: Dict[str, Dict[str, int]] = {}
        for e in pvf.entries.values():
            ext = e.path.rsplit(".", 1)[-1] if "." in e.path.rsplit("/", 1)[-1] else ""
            rec = ext_stats.setdefault(ext, {"count": 0, "bytes": 0})
            rec["count"] += 1
            rec["bytes"] += e.length
        manifest["source"]["extStats"] = dict(
            sorted(ext_stats.items(), key=lambda kv: -kv[1]["count"])
        )
        manifest["exports"]["pvf-index"] = export_pvf_index(pvf, out_dir)

        for ext in TEXT_EXTS:
            key = ext[1:]
            if key not in types:
                continue
            paths = sorted(k for k in pvf.entries if k.endswith(ext))
            print(f"[{key}] {len(paths)} 个文件 -> scripts/{key}.json")
            sres = export_scripts(pvf, paths, out_dir, ext)
            print(f"[{key}] 派生参数 -> params/{key}.json")
            pres = export_params(pvf, ext, paths, out_dir)
            manifest["exports"][key] = {
                "files": len(paths),
                "bytes": sres["bytes"],
                "lossyChars": sres["lossyChars"],
                "scripts": {"bytes": sres["jsonBytes"], "sha256": sres["jsonSha256"], "elapsedSec": sres["elapsedSec"]},
                "params": pres,
            }

        ares: Optional[Dict[str, Any]] = None
        if "ani" in types:
            paths = sorted(k for k in pvf.entries if k.endswith(".ani"))
            print(f"[ani] {len(paths)} 个文件 -> ani.json")
            ares = export_ani(pvf, paths, out_dir)
            manifest["exports"]["ani"] = ares
            print(f"[ani] binary={ares['formats']['binary']} text={ares['formats']['text']} empty={ares['formats']['empty']} errors={ares['errors']} frames={ares['frames']}")

        if "fields" in types and ares is not None:
            print("[fields] 生成 fields-a12.json（对齐 t6 pvf-fields-a12.json）")
            fres = export_field_tables(
                pvf, out_dir, ares, root / "docs/design/examples/pvf-fields-a12.json"
            )
            manifest["exports"]["fields"] = fres
            print(f"[fields] matched={fres['alignment']['matched']} missingInPvf={fres['alignment']['missingInPvf']}")

        pvf.close()

        if "npk" in types and (game_root / "ImagePacks2").is_dir():
            print("[npk] 扫描 NPK 索引 ...")
            nres = export_npk(game_root, out_dir)
            manifest["exports"]["npk"] = nres
            print(f"[npk] packs={nres['packs']} entries={nres['entries']}")

    # 校验：重新计算每个导出文件的 sha256，与 manifest 记录比对
    verify: Dict[str, Any] = {}
    for key, rec in manifest.get("exports", {}).items():
        if key in ("npk", "pvf-index"):
            fp = out_dir / ("npk-index.json" if key == "npk" else "pvf-index.json")
            if fp.exists():
                digest = sha256_file(fp)
                verify[fp.name] = {
                    "size": fp.stat().st_size,
                    "sha256": digest,
                    "matches": digest == rec.get("jsonSha256"),
                }
        elif key == "ani":
            fp = out_dir / "ani.json"
            if fp.exists():
                verify["ani.json"] = {
                    "size": fp.stat().st_size,
                    "sha256": sha256_file(fp),
                    "matches": sha256_file(fp) == rec.get("jsonSha256"),
                }
        elif key == "fields":
            fp = out_dir / "fields-a12.json"
            if fp.exists():
                digest = sha256_file(fp)
                verify["fields-a12.json"] = {
                    "size": fp.stat().st_size,
                    "sha256": digest,
                    "matches": digest == rec.get("jsonSha256"),
                }
        else:
            for sub, fname in (("scripts", f"scripts/{key}.json"), ("params", f"params/{key}.json")):
                fp = out_dir / fname
                if fp.exists():
                    digest = sha256_file(fp)
                    rec_digest = rec.get(sub, {}).get("sha256") or rec.get(sub, {}).get("jsonSha256")
                    verify[fname] = {"size": fp.stat().st_size, "sha256": digest, "matches": digest == rec_digest}
    manifest["verify"] = verify
    manifest["verifiedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    if not args.manifest_only:
        manifest["totalElapsedSec"] = round(time.time() - t0, 2)

    ms, mdigest = write_json_atomic(manifest_path, manifest, indent=2)
    print(f"[done] manifest {ms} bytes sha256={mdigest} elapsed={manifest.get('totalElapsedSec')}s")
    bad = [k for k, v in verify.items() if not v.get("matches")]
    if bad:
        print(f"[warn] 校验不匹配: {bad}", file=sys.stderr)
        return 1
    print(f"[verify] {len(verify)} 个导出文件 sha256 与 manifest 一致")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
