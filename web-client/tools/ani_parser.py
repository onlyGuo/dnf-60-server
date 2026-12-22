"""Exact binary parser for DNF A12 compiled .ani files inside Script.pvf."""
from __future__ import annotations
import struct
from dataclasses import dataclass, field, asdict
from typing import Dict, List, Tuple


@dataclass
class Box3D:
    x: int
    y: int
    z: int
    w: int
    h: int
    d: int


@dataclass
class AniFrame:
    image_index: int
    sprite_index: int
    pos_x: int
    pos_y: int
    delay_ms: int
    damage_boxes: List[Box3D] = field(default_factory=list)
    attack_boxes: List[Box3D] = field(default_factory=list)
    scale_x: float = 1.0
    scale_y: float = 1.0
    alpha: int = 255
    rotation: float = 0.0
    additive: bool = False
    flip_h: bool = False
    flip_v: bool = False


@dataclass
class AniData:
    name: str
    images: List[str]
    loop: bool
    shadow: bool
    frames: List[AniFrame]

    def to_dict(self) -> Dict:
        return asdict(self)


def _read_box(data: bytes, pos: int) -> Tuple[int, Box3D, int]:
    # Each box is: u16 tag (0x0E = DAMAGE BOX, 0x0F = ATTACK BOX) + 6 * i32 (x, y, z, w, h, d)
    tag = struct.unpack_from("<H", data, pos)[0]
    pos += 2
    if tag in (0x0E, 0x0F):
        x, y, z, w, h, d = struct.unpack_from("<iiiiii", data, pos)
        pos += 24
        return tag, Box3D(x, y, z, w, h, d), pos
    raise ValueError(f"Unexpected box tag 0x{tag:04X} at {pos-2}")


def parse_ani(name: str, data: bytes) -> AniData:
    pos = 0
    frame_count, image_count = struct.unpack_from("<HH", data, pos)
    pos += 4
    images: List[str] = []
    for _ in range(image_count):
        slen = struct.unpack_from("<I", data, pos)[0]
        pos += 4
        s = data[pos : pos + slen].decode("latin1", "replace")
        pos += slen
        images.append(s)

    loop = False
    shadow = False
    # Global tags: u16 count; each tag: u16 id + payload (tag 0 = LOOP: u8 bool; tag 1 = SHADOW: u8 bool)
    if pos + 2 <= len(data):
        gtag_cnt = struct.unpack_from("<H", data, pos)[0]
        pos += 2
        for _ in range(gtag_cnt):
            if pos + 2 > len(data):
                break
            tag = struct.unpack_from("<H", data, pos)[0]
            pos += 2
            if tag == 0:  # LOOP (u8)
                loop = bool(data[pos])
                pos += 1
            elif tag == 1:  # SHADOW (u8)
                shadow = bool(data[pos])
                pos += 1
            elif tag == 2:  # COORD (u16)
                pos += 2
            elif tag == 3:  # OPERATION (u16)
                pos += 2
            else:
                # Unknown global tag: consume nothing extra (let caller diagnose if misaligned)
                break

    frames: List[AniFrame] = []
    for fi in range(frame_count):
        if pos + 2 > len(data):
            break
        # Optional wait: check exact header of frame
        # Pattern observed in stay.ani, move.ani, attack1.ani:
        #   u16 damage_box_count, damage_box_count * (u16 0x0E + 6*i32)
        #   u16 img_idx, u16 sprite_idx, i32 pos_x, i32 pos_y
        #   u16 prop_count, prop_count * (u16 tag + payload)
        dmg_cnt = struct.unpack_from("<H", data, pos)[0]
        pos += 2
        damage_boxes: List[Box3D] = []
        attack_boxes: List[Box3D] = []
        if dmg_cnt > 32:
            raise ValueError(f"{name}: bad damage_box_count {dmg_cnt} at frame {fi} off {pos-2}")
        for _ in range(dmg_cnt):
            btag, b, pos = _read_box(data, pos)
            if btag == 0x0F:
                attack_boxes.append(b)
            else:
                damage_boxes.append(b)

        img_idx = struct.unpack_from("<H", data, pos)[0]
        sprite_idx = struct.unpack_from("<H", data, pos + 2)[0]
        pos_x, pos_y = struct.unpack_from("<ii", data, pos + 4)
        pos += 12

        prop_cnt = struct.unpack_from("<H", data, pos)[0]
        pos += 2
        delay_ms = 100
        scale_x, scale_y = 1.0, 1.0
        alpha = 255
        rotation = 0.0
        additive = False
        flip_h = False
        flip_v = False

        for _ in range(prop_cnt):
            if pos + 2 > len(data):
                break
            tag = struct.unpack_from("<H", data, pos)[0]
            pos += 2
            if tag == 0x0C:  # DELAY (u32 ms)
                delay_ms = struct.unpack_from("<I", data, pos)[0]
                pos += 4
            elif tag == 0x0F:  # ATTACK BOX? or 6*i32
                x, y, z, w, h, d = struct.unpack_from("<iiiiii", data, pos)
                pos += 24
                attack_boxes.append(Box3D(x, y, z, w, h, d))
            elif tag == 0x0D:  # ATTACK_BOX / DAMAGE_BOX (u32? check below)
                val = struct.unpack_from("<I", data, pos)[0]
                pos += 4
            elif tag == 0x07:  # RGBA (4 bytes)
                r, g, b_, a = data[pos : pos + 4]
                alpha = a
                pos += 4
            elif tag == 0x08:  # GRAPHIC_EFFECT (u16)
                eff = struct.unpack_from("<H", data, pos)[0]
                if eff == 1:
                    additive = True
                pos += 2
            elif tag == 0x09:  # FLIP_TYPE (u16)
                fl = struct.unpack_from("<H", data, pos)[0]
                flip_h = bool(fl & 1)
                flip_v = bool(fl & 2)
                pos += 2
            elif tag == 0x0A:  # IMAGE_POS (2*i32)
                pos += 8
            elif tag == 0x0B:  # IMAGE_RATE (2*f32)
                scale_x, scale_y = struct.unpack_from("<ff", data, pos)
                pos += 8
            elif tag == 0x10:  # IMAGE_ROTATE (f32)
                rotation = struct.unpack_from("<f", data, pos)[0]
                pos += 4
            elif tag == 0x11:  # INTERPOLATION (u8?)
                pos += 1
            elif tag == 0x12:  # PRELOAD / u16
                pos += 2
            elif tag == 0x13:  # DAMAGE_TYPE (u16)
                pos += 2
            elif tag == 0x14:  # f32?
                pos += 4
            elif tag == 0x15:  # u32?
                pos += 4
            elif tag == 0x00FF:  # sentinel / 0-byte marker in map light .ani
                continue
            elif tag == 0x0E:  # inline Box3D
                x, y, z, w, h, d = struct.unpack_from("<iiiiii", data, pos)
                pos += 24
                attack_boxes.append(Box3D(x, y, z, w, h, d))
            else:
                # Unknown tag: stop frame cleanly and report
                raise ValueError(f"{name}: unknown prop tag 0x{tag:04X} at frame {fi} off {pos-2}, ctx={data[pos-2:pos+24].hex(' ')}")

        frames.append(AniFrame(
            image_index=img_idx,
            sprite_index=sprite_idx,
            pos_x=pos_x,
            pos_y=pos_y,
            delay_ms=delay_ms,
            damage_boxes=damage_boxes,
            attack_boxes=attack_boxes,
            scale_x=scale_x,
            scale_y=scale_y,
            alpha=alpha,
            rotation=rotation,
            additive=additive,
            flip_h=flip_h,
            flip_v=flip_v,
        ))
    return AniData(name=name, images=images, loop=loop, shadow=shadow, frames=frames)
