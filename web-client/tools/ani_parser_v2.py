"""DNF A12 Script.pvf 内 .ani 解析器 v2（二进制 + 文本）。

与 `web-client/src/pvfFormat.ts` 的 parseBinaryAni / parseTextAniFallback 字段对齐，
并修正两处已知偏差（经 117,679 个 .ani 全量字节对账验证）：

1. 帧属性 0x07 是 [IMAGE RATE]（2 × f32），不是 RGBA；0x08 是 [IMAGE ROTATE] f32；
   0x09 才是 [RGBA] 4 × u8（`web-client/tools/ani_parser.py` 旧表把 0x07 当 RGBA，覆盖仅 ~59%）。
2. 帧属性 0x0b [GRAPHIC EFFECT] 的附加负载：值=5 时 3 字节、值=6 时 4 字节。
   pvfFormat.ts 写成 6 字节 -> 6 个 veiledcut 系列 .ani 错位；实测 4 字节可 100% 对齐。
3. 另补齐旧表未含标签：帧属性 0x01(u8)、0x18(u16)、0x1a(u32)；
   全局标签 0x12(15 字节)、0x1c(2 字节)。语义未知，按原始值存入 extras。
4. 文本 .ani 判定不再只看首字节 0x23/0x5b：首字节为 0x23/0x5b 的二进制 .ani
   （帧数恰为 35/91）会被误判；这里要求同时不含 NUL 才视为文本。

全量校验（game-files/ch12/Script.pvf, 2027-01-01）：
  117,679 个 .ani = 117,634 二进制恰好对齐 + 21 文本 + 24 空(0 字节)。
"""
from __future__ import annotations

import re
import struct
from typing import Any, Dict, List, Optional

# 帧属性标签（tag -> 说明 / 负载类型），来源：pvfFormat.ts + 全量字节对账。
FRAME_PROP_TAGS: Dict[int, str] = {
    0x01: "UNKNOWN_0x01(u8)",
    0x07: "IMAGE_RATE(2*f32)",
    0x08: "IMAGE_ROTATE(f32)",
    0x09: "RGBA(4*u8)",
    0x0A: "INTERPOLATION(u8)",
    0x0B: "GRAPHIC_EFFECT(u16+extra)",
    0x0C: "DELAY(u32)",
    0x0D: "DAMAGE_TYPE(u16)",
    0x0E: "DAMAGE_BOX(Box3D)",
    0x0F: "ATTACK_BOX(Box3D)",
    0x10: "PLAY_SOUND(u32len+str)",
    0x11: "PRELOAD(0)",
    0x12: "SET_FLAG(u32)",
    0x13: "FLIP_TYPE(u16)",
    0x14: "LOOP_START_END(u16)",
    0x17: "SPECTRUM(u32)",
    0x18: "UNKNOWN_0x18(u16)",
    0x19: "NOOP_0x19(0)",
    0x1A: "UNKNOWN_0x1A(u32)",
    0x1B: "CLIP(4*i16)",
    0x00FF: "SENTINEL_0x00FF(0)",
}

# 全局标签（文件头字符串之后）：tag -> (payload bytes, 说明)
GLOBAL_TAGS: Dict[int, str] = {
    0x00: "LOOP(u8)",
    0x01: "SHADOW(u8)",
    0x02: "COORD(u16)",
    0x03: "OPERATION(u16)",
    0x0A: "UNKNOWN_G0x0A(u8)",
    0x0B: "UNKNOWN_G0x0B(u16)",
    0x12: "UNKNOWN_G0x12(15 bytes)",
    0x14: "UNKNOWN_G0x14(u16)",
    0x15: "UNKNOWN_G0x15(u32)",
    0x1C: "UNKNOWN_G0x1C(u16=1)",
}

_BOX_TAGS = (0x0E, 0x0F)
_EMPTY_DEFAULT_RGBA = (255, 255, 255, 255)


class AniFormatError(ValueError):
    """数据不符合已知 .ani 结构（调用方应回退到文本解析或记为损坏）。"""


def looks_like_text_ani(data: bytes) -> bool:
    """判断是否为源码式文本 .ani（`[FRAME000]` 等）。

    不能只看首字节：二进制帧数恰为 0x23(35)/0x5b(91) 时首字节同为 '#'/'['。
    文本 .ani 前 64 字节应为可打印 ASCII（换行/制表符允许），不含 NUL。
    """
    head = data[:64]
    if not head or head[0] not in (0x23, 0x5B):
        return False
    if b"\x00" in head:
        return False
    for b in head:
        if b in (0x0D, 0x0A, 0x09):
            continue
        if b < 0x20 or b > 0x7E:
            return False
    return True


def _bump(counter: Optional[Dict[str, int]], key: str, n: int = 1) -> None:
    if counter is None:
        return
    counter[key] = counter.get(key, 0) + n


def _read_global_tags(
    data: bytes, pos: int, n: int, stats: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    """读取全局标签区，返回解析结果与结束位置。"""
    gcnt = struct.unpack_from("<H", data, pos)[0]
    pos += 2
    loop = False
    shadow = True  # 与 pvfFormat.ts 对齐：未声明 SHADOW 时默认 true
    shadow_explicit = False
    extras: List[Dict[str, Any]] = []
    gtags = stats.setdefault("globalTags", {}) if stats is not None else None
    for _ in range(gcnt):
        if pos + 2 > n:
            raise AniFormatError("global tag header truncated")
        tag = struct.unpack_from("<H", data, pos)[0]
        pos += 2
        _bump(gtags, f"0x{tag:04X}")
        if tag == 0x00:
            if pos + 1 > n:
                raise AniFormatError("LOOP truncated")
            loop = data[pos] != 0
            pos += 1
        elif tag == 0x01:
            if pos + 1 > n:
                raise AniFormatError("SHADOW truncated")
            shadow = data[pos] != 0
            shadow_explicit = True
            pos += 1
        elif tag == 0x02 or tag == 0x03 or tag == 0x0B or tag == 0x14:
            if pos + 2 > n:
                raise AniFormatError("global u16 truncated")
            v = struct.unpack_from("<H", data, pos)[0]
            extras.append({"tag": tag, "u16": v})
            pos += 2
        elif tag == 0x15:
            if pos + 4 > n:
                raise AniFormatError("global u32 truncated")
            v = struct.unpack_from("<I", data, pos)[0]
            extras.append({"tag": tag, "u32": v})
            pos += 4
        elif tag == 0x0A:
            if pos + 1 > n:
                raise AniFormatError("global u8 truncated")
            extras.append({"tag": tag, "u8": data[pos]})
            pos += 1
        elif tag == 0x12:
            if pos + 15 > n:
                raise AniFormatError("global 0x12 truncated")
            raw = data[pos : pos + 15]
            # 观测结构（低确定度）：u8 + u32 + u32 + 3*u8 + u16 + u8
            extras.append(
                {
                    "tag": tag,
                    "raw": raw.hex(),
                    "u8": raw[0],
                    "u32a": struct.unpack_from("<I", raw, 1)[0],
                    "u32b": struct.unpack_from("<I", raw, 5)[0],
                    "rgb": [raw[9], raw[10], raw[11]],
                    "u16": struct.unpack_from("<H", raw, 12)[0],
                    "u8b": raw[14],
                }
            )
            pos += 15
        elif tag == 0x1C:
            if pos + 2 > n:
                raise AniFormatError("global 0x1c truncated")
            v = struct.unpack_from("<H", data, pos)[0]
            extras.append({"tag": tag, "u16": v})
            pos += 2
        else:
            raise AniFormatError(f"unknown global tag 0x{tag:04X} at {pos - 2}")
    return {
        "loop": loop,
        "shadow": shadow,
        "shadowExplicit": shadow_explicit,
        "globalExtras": extras,
        "pos": pos,
    }


def _read_box(data: bytes, pos: int, n: int) -> List[int]:
    if pos + 24 > n:
        raise AniFormatError("box truncated")
    vals = list(struct.unpack_from("<6i", data, pos))
    return vals


def parse_binary_ani(
    data: bytes, stats: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    """解析二进制 .ani。返回的帧字段与 pvfFormat.ts AniFrameDef 对齐（可省略默认值）。"""
    n = len(data)
    if n < 4:
        raise AniFormatError("file too short")
    pos = 0
    frame_count, image_count = struct.unpack_from("<HH", data, pos)
    pos += 4
    if stats is not None:
        stats["frames"] = stats.get("frames", 0) + frame_count
        stats["images"] = stats.get("images", 0) + image_count
        stats["frameCountDist"] = stats.get("frameCountDist", {})
        stats["frameCountDist"][str(frame_count)] = stats["frameCountDist"].get(str(frame_count), 0) + 1
    if frame_count > 4096 or image_count > 4096:
        raise AniFormatError("unreasonable frame/image count")

    images: List[str] = []
    for _ in range(image_count):
        if pos + 4 > n:
            raise AniFormatError("image string length truncated")
        slen = struct.unpack_from("<I", data, pos)[0]
        pos += 4
        if slen > 4096 or pos + slen > n:
            raise AniFormatError("image string truncated")
        images.append(data[pos : pos + slen].decode("latin1", "replace"))
        pos += slen

    g = _read_global_tags(data, pos, n, stats)
    pos = g["pos"]

    frames: List[Dict[str, Any]] = []
    ptags = stats.setdefault("propTags", {}) if stats is not None else None
    gev = stats.setdefault("graphicEffects", {}) if stats is not None else None
    for fi in range(frame_count):
        if pos + 2 > n:
            raise AniFormatError(f"frame {fi} header truncated")
        box_cnt = struct.unpack_from("<H", data, pos)[0]
        pos += 2
        if box_cnt > 128:
            raise AniFormatError(f"frame {fi} box count {box_cnt} unreasonable")
        damage_boxes: List[List[int]] = []
        attack_boxes: List[List[int]] = []
        for _ in range(box_cnt):
            if pos + 2 > n:
                raise AniFormatError(f"frame {fi} box tag truncated")
            btag = struct.unpack_from("<H", data, pos)[0]
            pos += 2
            if btag not in _BOX_TAGS:
                raise AniFormatError(f"frame {fi} bad box tag 0x{btag:04X}")
            box = _read_box(data, pos, n)
            pos += 24
            if stats is not None:
                stats["damageBoxes"] = stats.get("damageBoxes", 0) + (1 if btag == 0x0E else 0)
                stats["attackBoxes"] = stats.get("attackBoxes", 0) + (1 if btag == 0x0F else 0)
            (damage_boxes if btag == 0x0E else attack_boxes).append(box)

        if pos + 2 > n:
            raise AniFormatError(f"frame {fi} image index truncated")
        image_index = struct.unpack_from("<h", data, pos)[0]
        pos += 2
        sprite_index = 0
        if image_index >= 0:
            if pos + 2 > n:
                raise AniFormatError(f"frame {fi} sprite index truncated")
            sprite_index = struct.unpack_from("<H", data, pos)[0]
            pos += 2
        if pos + 10 > n:
            raise AniFormatError(f"frame {fi} pos/prop count truncated")
        pos_x, pos_y = struct.unpack_from("<ii", data, pos)
        prop_count = struct.unpack_from("<H", data, pos + 8)[0]
        pos += 10

        frame: Dict[str, Any] = {
            "imageIndex": image_index,
            "spriteIndex": sprite_index,
            "posX": pos_x,
            "posY": pos_y,
        }
        delay_ms: Optional[int] = None
        scale_x = 1.0
        scale_y = 1.0
        rotation = 0.0
        r, gg, b, a = _EMPTY_DEFAULT_RGBA
        graphic_effect = 0
        graphic_effect_params: Optional[List[int]] = None
        flip_h = False
        flip_v = False
        sound: Optional[str] = None
        extras: List[Dict[str, Any]] = []

        for pi in range(prop_count):
            if pos + 2 > n:
                raise AniFormatError(f"frame {fi} prop {pi} tag truncated")
            tag = struct.unpack_from("<H", data, pos)[0]
            pos += 2
            _bump(ptags, f"0x{tag:04X}")
            if tag == 0x01:
                if pos + 1 > n:
                    raise AniFormatError("prop 0x01 truncated")
                extras.append({"tag": "__u8", "u8": data[pos]})
                pos += 1
            elif tag == 0x07:
                if pos + 8 > n:
                    raise AniFormatError("IMAGE_RATE truncated")
                scale_x, scale_y = struct.unpack_from("<ff", data, pos)
                pos += 8
            elif tag == 0x08:
                if pos + 4 > n:
                    raise AniFormatError("IMAGE_ROTATE truncated")
                rotation = struct.unpack_from("<f", data, pos)[0]
                pos += 4
            elif tag == 0x09:
                if pos + 4 > n:
                    raise AniFormatError("RGBA truncated")
                r, gg, b, a = data[pos], data[pos + 1], data[pos + 2], data[pos + 3]
                pos += 4
            elif tag == 0x0A:
                if pos + 1 > n:
                    raise AniFormatError("INTERPOLATION truncated")
                interp = data[pos]
                if interp:
                    extras.append({"tag": 0x0A, "u8": interp})
                pos += 1
            elif tag == 0x0B:
                if pos + 2 > n:
                    raise AniFormatError("GRAPHIC_EFFECT truncated")
                graphic_effect = struct.unpack_from("<H", data, pos)[0]
                pos += 2
                _bump(gev, str(graphic_effect))
                if graphic_effect == 5:
                    if pos + 3 > n:
                        raise AniFormatError("GRAPHIC_EFFECT(5) params truncated")
                    graphic_effect_params = list(data[pos : pos + 3])
                    pos += 3
                elif graphic_effect == 6:
                    if pos + 4 > n:
                        raise AniFormatError("GRAPHIC_EFFECT(6) params truncated")
                    graphic_effect_params = list(data[pos : pos + 4])
                    pos += 4
            elif tag == 0x0C:
                if pos + 4 > n:
                    raise AniFormatError("DELAY truncated")
                delay_ms = struct.unpack_from("<I", data, pos)[0]
                pos += 4
            elif tag == 0x0D:
                if pos + 2 > n:
                    raise AniFormatError("DAMAGE_TYPE truncated")
                v = struct.unpack_from("<H", data, pos)[0]
                extras.append({"tag": 0x0D, "u16": v})
                pos += 2
            elif tag in _BOX_TAGS:
                box = _read_box(data, pos, n)
                pos += 24
                if stats is not None:
                    stats["damageBoxes"] = stats.get("damageBoxes", 0) + (1 if tag == 0x0E else 0)
                    stats["attackBoxes"] = stats.get("attackBoxes", 0) + (1 if tag == 0x0F else 0)
                (damage_boxes if tag == 0x0E else attack_boxes).append(box)
            elif tag == 0x10:
                if pos + 4 > n:
                    raise AniFormatError("PLAY_SOUND length truncated")
                slen = struct.unpack_from("<I", data, pos)[0]
                pos += 4
                if slen > 1024 or pos + slen > n:
                    raise AniFormatError("PLAY_SOUND string truncated")
                sound = data[pos : pos + slen].decode("latin1", "replace")
                pos += slen
            elif tag == 0x11:
                pass
            elif tag == 0x12:
                if pos + 4 > n:
                    raise AniFormatError("SET_FLAG truncated")
                v = struct.unpack_from("<I", data, pos)[0]
                extras.append({"tag": 0x12, "u32": v})
                pos += 4
            elif tag == 0x13:
                if pos + 2 > n:
                    raise AniFormatError("FLIP_TYPE truncated")
                fl = struct.unpack_from("<H", data, pos)[0]
                flip_h = (fl & 1) != 0
                flip_v = (fl & 2) != 0
                pos += 2
            elif tag == 0x14:
                if pos + 2 > n:
                    raise AniFormatError("LOOP_START_END truncated")
                v = struct.unpack_from("<H", data, pos)[0]
                extras.append({"tag": 0x14, "u16": v})
                pos += 2
            elif tag == 0x17:
                if pos + 4 > n:
                    raise AniFormatError("SPECTRUM truncated")
                v = struct.unpack_from("<I", data, pos)[0]
                extras.append({"tag": 0x17, "u32": v})
                pos += 4
            elif tag == 0x18:
                if pos + 2 > n:
                    raise AniFormatError("prop 0x18 truncated")
                v = struct.unpack_from("<H", data, pos)[0]
                extras.append({"tag": 0x18, "u16": v})
                pos += 2
            elif tag == 0x19:
                pass
            elif tag == 0x1A:
                if pos + 4 > n:
                    raise AniFormatError("prop 0x1A truncated")
                v = struct.unpack_from("<I", data, pos)[0]
                extras.append({"tag": 0x1A, "u32": v})
                pos += 4
            elif tag == 0x1B:
                if pos + 8 > n:
                    raise AniFormatError("CLIP truncated")
                clip = list(struct.unpack_from("<4h", data, pos))
                extras.append({"tag": 0x1B, "clip": clip})
                pos += 8
            elif tag == 0x00FF:
                pass
            else:
                raise AniFormatError(f"frame {fi} unknown prop tag 0x{tag:04X} at {pos - 2}")

        raw_delay = delay_ms if delay_ms is not None else 100
        frame["delayMs"] = raw_delay
        if scale_x != 1.0 or scale_y != 1.0:
            frame["scaleX"] = scale_x
            frame["scaleY"] = scale_y
        if rotation != 0.0:
            frame["rotation"] = rotation
        if (r, gg, b, a) != _EMPTY_DEFAULT_RGBA:
            frame["r"], frame["g"], frame["b"], frame["a"] = r, gg, b, a
        if graphic_effect:
            frame["graphicEffect"] = graphic_effect
            if graphic_effect_params is not None:
                frame["graphicEffectParams"] = graphic_effect_params
        if flip_h:
            frame["flipH"] = True
        if flip_v:
            frame["flipV"] = True
        if sound is not None:
            frame["sound"] = sound
        if damage_boxes:
            frame["damageBoxes"] = damage_boxes
        if attack_boxes:
            frame["attackBoxes"] = attack_boxes
        if extras:
            frame["extras"] = extras
        frames.append(frame)

    if pos != n:
        raise AniFormatError(f"byte drift: consumed {pos} of {n}")

    total_ms = sum(max(16, f["delayMs"]) for f in frames)
    result: Dict[str, Any] = {
        "format": "binary",
        "loop": g["loop"],
        "shadow": g["shadow"],
        "shadowExplicit": g["shadowExplicit"],
        "images": images,
        "frames": frames,
        "totalMs": max(16, total_ms),
    }
    if g["globalExtras"]:
        result["globalExtras"] = g["globalExtras"]
    return result


_FRAME_RE = re.compile(r"^FRAME\s*\d+$", re.I)
_TEXT_NUM = re.compile(r"^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$")


def _to_num(tok: str) -> Any:
    if _TEXT_NUM.match(tok):
        if any(c in tok for c in ".eE"):
            return float(tok)
        return int(tok)
    return tok


def parse_text_ani(text: str, stats: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """解析源码式文本 .ani（[FRAME000] / [IMAGE] / [DELAY] 等）。

    frames 字段与二进制解析结果同构，便于下游统一处理。
    """
    loop = False
    shadow = True
    images: List[str] = []
    frames: List[Dict[str, Any]] = []
    cur: Optional[Dict[str, Any]] = None
    cur_img_path: Optional[str] = None
    text_keys = stats.setdefault("textKeys", {}) if stats is not None else None

    def flush() -> None:
        nonlocal cur, cur_img_path
        if cur is None:
            return
        if cur_img_path is not None:
            if cur_img_path not in images:
                images.append(cur_img_path)
            idx = images.index(cur_img_path)
        else:
            idx = -1
        frame = {"imageIndex": idx, "spriteIndex": cur.get("spriteIndex", 0)}
        cur["imageIndex"] = idx
        cur.pop("spriteIndex", None)
        cur.pop("imagePath", None)
        frame.update({k: v for k, v in cur.items() if v not in (None, [])})
        frame.setdefault("delayMs", 100)
        frames.append(frame)
        cur = None
        cur_img_path = None

    for raw in text.splitlines():
        line = raw.split("//", 1)[0].strip()
        if not line:
            continue
        m = re.match(r"^\[([^\]]+)\]\s*(.*)$", line)
        if not m:
            continue
        key = m.group(1).strip().lower()
        val = m.group(2).strip()
        if text_keys is not None:
            nk = "frameNNN" if _FRAME_RE.match(key) else key
            text_keys[nk] = text_keys.get(nk, 0) + 1
        if key == "loop":
            loop = val.split()[0] not in ("0", "")
        elif key == "shadow":
            shadow = val.split()[0] not in ("0", "")
        elif key == "frame max":
            continue
        elif _FRAME_RE.match(key):
            flush()
            cur = {"damageBoxes": [], "attackBoxes": [], "extras": []}
        elif key == "image":
            em = re.search(r"`([^`]*)`\s*(\d+)?", val)
            if em:
                cur_img_path = em.group(1)
                if em.group(2):
                    assert cur is not None
                    cur["spriteIndex"] = int(em.group(2))
        elif cur is None:
            continue
        elif key == "image pos":
            toks = val.split()
            if len(toks) >= 2:
                cur["posX"] = _to_num(toks[0])
                cur["posY"] = _to_num(toks[1])
        elif key == "delay":
            toks = val.split()
            if toks:
                cur["delayMs"] = int(float(toks[0]))
        elif key in ("damage box", "attack box"):
            toks = [_to_num(t) for t in val.split()]
            if len(toks) >= 6:
                box = toks[:6]
                (cur["damageBoxes"] if key == "damage box" else cur["attackBoxes"]).append(box)
        elif key == "image rotate":
            toks = val.split()
            if toks:
                cur["rotation"] = float(toks[0])
        elif key == "image rate":
            toks = [_to_num(t) for t in val.split()]
            if len(toks) >= 2:
                cur["scaleX"] = toks[0]
                cur["scaleY"] = toks[1]
        elif key == "interpolation":
            toks = val.split()
            if toks and toks[0] != "0":
                cur["extras"].append({"tag": 0x0A, "u8": int(toks[0])})
        elif key == "rgba":
            toks = [_to_num(t) for t in val.split()]
            if len(toks) >= 4:
                cur["r"], cur["g"], cur["b"], cur["a"] = toks[:4]
        elif key == "flip type":
            toks = val.split()
            if toks:
                fl = int(toks[0])
                if fl & 1:
                    cur["flipH"] = True
                if fl & 2:
                    cur["flipV"] = True
        elif key == "graphic effect":
            toks = [_to_num(t) for t in val.split()]
            if toks:
                cur["graphicEffect"] = toks[0]
        elif key == "play sound":
            em = re.search(r"`([^`]*)`", val)
            if em:
                cur["sound"] = em.group(1)
    flush()

    if stats is not None:
        stats["frames"] = stats.get("frames", 0) + len(frames)
        stats["images"] = stats.get("images", 0) + len(images)
        stats["damageBoxes"] = stats.get("damageBoxes", 0) + sum(len(f.get("damageBoxes", [])) for f in frames)
        stats["attackBoxes"] = stats.get("attackBoxes", 0) + sum(len(f.get("attackBoxes", [])) for f in frames)

    total_ms = sum(max(16, f["delayMs"]) for f in frames)
    for f in frames:
        if not f.get("damageBoxes"):
            f.pop("damageBoxes", None)
        if not f.get("attackBoxes"):
            f.pop("attackBoxes", None)
        if not f.get("extras"):
            f.pop("extras", None)
    return {
        "format": "text",
        "loop": loop,
        "shadow": shadow,
        "shadowExplicit": False,
        "images": images,
        "frames": frames,
        "totalMs": max(16, total_ms),
    }


def parse_ani_any(data: bytes, stats: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """自动识别：空 -> 文本 -> 二进制。返回 format = empty/text/binary。"""
    if len(data) == 0:
        if stats is not None:
            stats["empty"] = stats.get("empty", 0) + 1
        return {
            "format": "empty",
            "loop": False,
            "shadow": True,
            "shadowExplicit": False,
            "images": [],
            "frames": [],
            "totalMs": 16,
            "note": "A12 中存在 0 字节的 .ani 占位（24 个）",
        }
    if looks_like_text_ani(data):
        if stats is not None:
            stats["text"] = stats.get("text", 0) + 1
        return parse_text_ani(data.decode("cp949", "replace"), stats)
    if stats is not None:
        stats["binary"] = stats.get("binary", 0) + 1
    return parse_binary_ani(data, stats)
