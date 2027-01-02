"""从 analysis/pvf/fields-a12.json 生成 docs/reverse/pvf-data-fields.md 的字段表区块。

用法：
    python web-client/tools/gen_pvf_fields_doc.py
    python web-client/tools/gen_pvf_fields_doc.py --fields analysis/pvf/fields-a12.json --doc docs/reverse/pvf-data-fields.md

脚本只替换文档中的两个标记块（`<!--FIELDS:START-->…<!--FIELDS:END-->` 与 `<!--ANI_TAGS:START-->…<!--ANI_TAGS:END-->`，或对应的
`<!--FIELDS-->` / `<!--ANI_TAGS-->` 占位），其余叙述文字保持原样。
"""
from __future__ import annotations

import argparse
import json
import pathlib
import sys
from collections import Counter
from typing import Any, Dict, List

# .ani 标签负载（与 ani_parser_v2.py 的标签表一致；仅供文档表格使用）
FRAME_PAYLOAD = {
    "0x0001": "u8",
    "0x0007": "2 × f32",
    "0x0008": "f32",
    "0x0009": "4 × u8",
    "0x000A": "u8",
    "0x000B": "u16 (+3B 当值=5，+4B 当值=6)",
    "0x000C": "u32",
    "0x000D": "u16",
    "0x000E": "6 × i32 (x,y,z,w,h,d)",
    "0x000F": "6 × i32 (x,y,z,w,h,d)",
    "0x0010": "u32 len + bytes",
    "0x0011": "0 字节",
    "0x0012": "u32",
    "0x0013": "u16",
    "0x0014": "u16",
    "0x0017": "u32",
    "0x0018": "u16",
    "0x0019": "0 字节",
    "0x001A": "u32",
    "0x001B": "4 × i16",
    "0x00FF": "0 字节",
}
FRAME_SEMANTIC = {
    "0x0001": "未知（实测 1 字节；无公开语义）",
    "0x0007": "IMAGE RATE（缩放）",
    "0x0008": "IMAGE ROTATE（旋转，弧度）",
    "0x0009": "RGBA",
    "0x000A": "INTERPOLATION",
    "0x000B": "GRAPHIC EFFECT",
    "0x000C": "DELAY（毫秒）",
    "0x000D": "DAMAGE TYPE",
    "0x000E": "DAMAGE BOX（属性区内联）",
    "0x000F": "ATTACK BOX（属性区内联）",
    "0x0010": "PLAY SOUND（latin1 字符串）",
    "0x0011": "PRELOAD",
    "0x0012": "SET FLAG",
    "0x0013": "FLIP TYPE（1=水平，2=垂直，3=两者）",
    "0x0014": "LOOP START/END",
    "0x0017": "SPECTRUM",
    "0x0018": "未知（实测 2 字节）",
    "0x0019": "未知空标签",
    "0x001A": "未知（实测 4 字节）",
    "0x001B": "CLIP",
    "0x00FF": "SENTINEL",
}
GLOBAL_PAYLOAD = {
    "0x0000": "u8",
    "0x0001": "u8",
    "0x0002": "u16",
    "0x0003": "u16",
    "0x000A": "u8",
    "0x000B": "u16",
    "0x0012": "15 字节",
    "0x0014": "u16",
    "0x0015": "u32",
    "0x001C": "u16（实测=1）",
}
GLOBAL_SEMANTIC = {
    "0x0000": "LOOP",
    "0x0001": "SHADOW",
    "0x0002": "COORD",
    "0x0003": "OPERATION",
    "0x000A": "未知",
    "0x000B": "未知",
    "0x0012": "未知（15 字节；观测结构见 §7.7）",
    "0x0014": "未知",
    "0x0015": "未知",
    "0x001C": "未知（实测恒为 1）",
}


def cell(text: str, maxlen: int = 70) -> str:
    s = (text or "").replace("\r", " ").replace("\n", " ").replace("|", "\\|")
    if len(s) > maxlen:
        s = s[: maxlen - 3] + "..."
    if "`" in s:
        return "`` " + s + " ``"
    return "`" + s + "`"


def render_text_section(ext: str, st: Dict[str, Any], intro: str) -> str:
    lines: List[str] = []
    lines.append(f"### 6.{'chr atk mob skl'.split().index(ext[1:]) + 1} `{ext}`（{st['files']:,} 个文件，{st['keyCount']} 个键）")
    lines.append("")
    lines.append(intro.strip())
    lines.append("")
    lines.append("| 键 | 出现次数 | 文件数 | 值类型（次数） | 样例 |")
    lines.append("| --- | ---: | ---: | --- | --- |")
    keys = st["keys"]
    for k in sorted(keys, key=lambda k: (-keys[k]["count"], k)):
        e = keys[k]
        kinds = ", ".join(f"{kk}×{nn}" for kk, nn in sorted(e["kinds"].items(), key=lambda kv: -kv[1]))
        sample = e["samples"][0] if e["samples"] else ""
        lines.append(f"| `{k}` | {e['count']:,} | {e['files']:,} | {kinds} | {cell(sample)} |")
    lines.append("")
    nested = st.get("paths", {})
    pref: Counter = Counter()
    for p in nested:
        if "/" in p:
            pref[p.split("/", 1)[0]] += 1
    if pref:
        top = "、".join(f"`{p}/`×{n}" for p, n in pref.most_common(14))
        lines.append(f"嵌套路径共 {sum(pref.values())} 个（`fields-a12.json` 的 `scriptTypes[\"{ext}\"].paths`），前缀分布：{top}。")
        lines.append("")
    return "\n".join(lines)


def render_ani_tags2(ani: Dict[str, Any]) -> str:
    lines: List[str] = []
    lines.append("### 7.2 帧属性标签表（117,633 个二进制 `.ani` 实测）")
    lines.append("")
    lines.append("| tag | 负载 | 含义 | 出现次数（二进制） | 文件数（估计） | 确定度 |")
    lines.append("| --- | --- | --- | ---: | ---: | --- |")
    for item in ani.get("framePropTags", []):
        tag = item["tag"]
        sem = FRAME_SEMANTIC.get(tag, item.get("meaning", "UNKNOWN"))
        payload = FRAME_PAYLOAD.get(tag, "?")
        conf = "高" if tag in ("0x0007", "0x0008", "0x0009", "0x000B", "0x000C", "0x0010") else (
            "中" if tag not in ("0x0001", "0x0018", "0x0019", "0x001A") else "低（长度确定，语义未知）"
        )
        lines.append(f"| `{tag}` | {payload} | {sem} | {item['count']:,} | — | {conf} |")
    lines.append("")
    lines.append("`文件数（估计）` 一列未在导出中逐标签统计（为 0 标签的标签只在 `pvfFormat.ts` 表中存在、A12 实测 0 次："
                 "`0x000E`、`0x000F`、`0x0012`、`0x0013`、`0x0014`、`0x00FF`）。")
    lines.append("")
    lines.append("### 7.3 全局标签表（文件头图片表之后的 `u16 count` 后的 tag 表）")
    lines.append("")
    lines.append("| tag | 负载 | 含义 | 出现次数 | 确定度 |")
    lines.append("| --- | --- | --- | ---: | --- |")
    for item in ani.get("globalTags", []):
        tag = item["tag"]
        conf = "高" if tag in ("0x0000", "0x0001") else (
            "中" if tag == "0x0003" else "低（长度确定，语义未知）"
        )
        lines.append(f"| `{tag}` | {GLOBAL_PAYLOAD.get(tag, '?')} | {GLOBAL_SEMANTIC.get(tag, item.get('meaning', 'UNKNOWN'))} | {item['count']:,} | {conf} |")
    lines.append("")
    lines.append("### 7.4 `graphicEffect` 取值分布（帧属性 `0x0B` 的值 → 次数）")
    lines.append("")
    lines.append(
        "、".join(f"`{k}`→{v:,}" for k, v in sorted(ani.get("graphicEffects", {}).items(), key=lambda kv: -kv[1])) + "。"
    )
    lines.append("")
    tk = ani.get("textKeys", {})
    if tk:
        lines.append("### 7.5 文本 `.ani` 原键出现次数（22 个文本文件；`frameNNN` 为 `[FRAME000]`…`[FRAME011]` 合并）")
        lines.append("")
        lines.append(
            "、".join(f"`{k}`×{v}" for k, v in sorted(tk.items(), key=lambda kv: -kv[1])) + "。"
        )
        lines.append("")
    return "\n".join(lines)


def replace_block(doc: str, name: str, content: str) -> str:
    start = f"<!--{name}:START-->"
    end = f"<!--{name}:END-->"
    block = start + "\n" + content.rstrip() + "\n" + end
    if start in doc and end in doc:
        a = doc.index(start)
        b = doc.index(end) + len(end)
        return doc[:a] + block + doc[b:]
    marker = f"<!--{name}-->"
    if marker in doc:
        return doc.replace(marker, block, 1)
    # 没有占位符：追加到末尾
    return doc.rstrip() + "\n\n" + block + "\n"


INTROS = {
    ".chr": """结构：顶层标量 + 自动闭合段 `[initial value]`、`[growtype N]`、`[awakening N]`（块内为同名数值；无 `[/…]`）+
带闭合的 `[skill]`、`[attack motion]`、`[etc motion]`、`[ghost motion]`、`[weapon wav]`、`[weapon hit info]`、`[weapon skill info]` 等。
关键语义（按 t6 与实测）：`job`=职业枚举标签（如 `[at fighter]`、`[swordman]`）；`width`=`宽度 深度`；`growtype name`/`awakening name`=<0::…> 本地化名；
`initial value`/`growtype N`/`awakening N` 内为各属性初值/成长（`hp max`、`mp max`、`physical attack`、`physical defense`、`magical attack`、`magical defense`、
`inventory limit`、`mp regen speed`、`move speed`、`attack speed`、`cast speed`、`hit recovery`、`jump power`、`weight`、`jump speed` 等），`[skill]` 块内为 `技能号 等级` 对；
`* motion`/`* info` 为动画/攻击信息路径；`module damage rate` 为 4 个场景倍率；`* resistance` 为抗性；`body image path` 为外观图模板。""",
    ".atk": """结构：顶层 KV 为主；`[pvp]` 块内为 PVP 覆盖字段，可含同名键（如 `pvp/damage reaction`）；少数文件有 `[active status]` 等其它块。
关键语义：`attack type`（`[physic]`/`[magic]`）、`elemental property`（no element/fire/water/dark/light）、`damage reaction`（none/damage/down）、
`attack direction`、`hit wav`（音效 tag 字符串）、`damage bonus`、`weapon damage apply`、`attack enemy`/`attack friend`/`attack myself`、`push aside`、`lift up`、`knuck back`、
`bounce`、`stuck`、`damage`、`absolute damage`、`hit info`（**行内 kv**：标签 + 数值，如 `` `[blow]` `[no blood]` -1 -1 ``，不是块）、`active status`（状态枚举 + 5 个数值）。
注意：`.atk` 文件路径首段有 `character/<职业>/attackinfo/`，也有 `character/<职业>/atattackinfo/`（A12 实测目录名如此），路径大小写不敏感。""",
    ".mob": """结构：顶层大量标量 KV + 块（`[ability category]`、`[category]`、`[attack info]`、`[attack kind]`、`[item]`、`[common champion drop item]`、`[independent drop]`、
`[normal]/[expert]/[master]/[king]/[hero]`、`[attack action]`、`[ai pattern]`、`[speech on situation]`、`[int data]` 等）。部分块名与标量名同名（如 `normal`/`king`）
——统计中 `kinds` 同时含 `block` 与 `number[]`；读取时按上下文（块或行内）区分。
关键语义：`name`=<7::…> 本地化名；`level`=`最小 最大`；`move speed`/`attack speed`/`cast speed`/`hit recovery`/`weight`/`* resistance` 多为 `[min,max]` 区间；
`sight`、`attack delay`（ms）、`warlike`、`targeting nearest`、`width`（`宽 深`）；`ability category` 块行形如 `` `[HP MAX]` `*` 70 ``（属性 × 倍率）；
`category` 块为阵营/体型/战斗风格枚举；`attack info` 块为 `.atk` 路径；`attack kind` 块为多行数值；`item`/`* drop item` 块为 `物品号 概率…`；
`* motion`/`* action` 为 `.ani`/`.act` 路径；`face image`=`图片路径 帧号`；`die effect` 为 3 数值。""",
    ".skl": """结构：顶层 KV + 块（`[icon]`、`[command]`、`[pre required skill]`、`[static data]`、`[skill fitness growtype]`、`[purchase cost]`、`[consume item]`、`[special level up]` 等）+
`[dungeon]`、`[pvp]`、`[death tower]`、`[warroom]` 四种模式块（内部可再嵌 `[static data]`、`[level info]`、`[level property]` 与 `consume mp`/`cool time` 等 KV）。
关键语义：`name`/`name2`/`basic explain`/`explain`… 为 `<12::…>` 本地化引用；`type`（`[active]`/`[passive]` 等）、`skill class`、`maximum level`、`required level`、
`required level range`、`growtype maximum level`（数组）、`pre required skill` 块（`技能号 等级` 对）、`static data`（数值行）、`level info`（**首行整数为列数**，其后每行为对应等级的数据）、
`level property`（<12::…> 或三元组行）、`icon`（`` `路径.img` 索引`` 成对）、`command`（指令串）、`cool time`/`consume mp`/`casting time`/`start cool time`/`durability decrease rate`/`weapon effect type` 等。
`sample/skillscriptmoduleseparationsample.skl` 是语法样例文件（含 `[dungeon] , [/dungeon] = 던전, 마을` 这类非标准写法），解析器按 kv 原样保留。""",
}


def main(argv: List[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--fields", default="analysis/pvf/fields-a12.json")
    ap.add_argument("--doc", default="docs/reverse/pvf-data-fields.md")
    args = ap.parse_args(argv)

    fields = json.loads(pathlib.Path(args.fields).read_text(encoding="utf-8"))
    doc = pathlib.Path(args.doc).read_text(encoding="utf-8")

    st = fields["scriptTypes"]
    sec: List[str] = []
    sec.append("## 6. 文本脚本字段表（A12 全量实测）")
    sec.append("")
    sec.append("> 列说明：**出现次数**=该键在全量文件中的所有出现次数（含 `[initial value]`、`growtype N` 等重复段内的出现）；**文件数**=包含该键的文件数；")
    sec.append("> **值类型**=`number`（单个数值）、`number[]`（多数值）、`enum`（反引号枚举）、`quoted`（反引号字符串/路径）、`string-link`（`<n::key>`）、`string`（其它）、`block`（块，无值）。")
    sec.append("> 样例只取第一个出现值（截断 70 字符），完整值与注释请查 `analysis/pvf/scripts/<ext>.json`。字段语义由字段名、文件注释与 t6/消费端代码归纳；确定度见 §9。")
    sec.append("")
    for ext in (".chr", ".atk", ".mob", ".skl"):
        sec.append(render_text_section(ext, st[ext], INTROS[ext]))
        sec.append("")
    fields_content = "\n".join(sec)
    doc = replace_block(doc, "FIELDS", fields_content)

    ani_content = render_ani_tags2(st[".ani"])
    doc = replace_block(doc, "ANI_TAGS", ani_content)
    pathlib.Path(args.doc).write_text(doc, encoding="utf-8")
    print(f"[ok] {args.doc}: FIELDS 区块 {len(fields_content)} 字符；ANI_TAGS {len(ani_content)} 字符")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
