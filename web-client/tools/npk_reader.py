"""Minimal, fast read-only reader for DNF NPK archives (ImagePacks2/4 & SoundPacks).
Supports Neople Img File v2 (ARGB1555, ARGB4444, ARGB8888, ref frames 0x11, zlib) and embedded WAV.
"""
from __future__ import annotations
import struct
import zlib
import pathlib
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple
from PIL import Image


def _build_name_key() -> bytes:
    base = b"puchikon@neople dungeon and fighter " + b"DNF" * 80
    return base[:255] + b"\x00"


_NAME_KEY = _build_name_key()


@dataclass(slots=True)
class NpkEntry:
    file: pathlib.Path
    offset: int
    size: int
    name: str


@dataclass(slots=True)
class ImgFrameMeta:
    index: int
    is_ref: bool
    ref_index: int
    pixel_format: int
    compressed: bool
    width: int
    height: int
    key_x: int
    key_y: int
    canvas_w: int
    canvas_h: int
    data_offset: int
    data_size: int


def list_npk_entries(npk_path: pathlib.Path) -> List[NpkEntry]:
    out: List[NpkEntry] = []
    with npk_path.open("rb") as fp:
        hdr = fp.read(20)
        if len(hdr) < 20 or hdr[:16] != b"NeoplePack_Bill\x00":
            return out
        count = struct.unpack_from("<I", hdr, 16)[0]
        raw_tbl = fp.read(count * 264)
        for i in range(count):
            base = i * 264
            if base + 264 > len(raw_tbl):
                break
            off, sz = struct.unpack_from("<II", raw_tbl, base)
            nb = bytes(raw_tbl[base + 8 + j] ^ _NAME_KEY[j] for j in range(256))
            name = nb.split(b"\x00", 1)[0].decode("latin1", "replace").replace("\\", "/").lower()
            out.append(NpkEntry(npk_path, off, sz, name))
    return out


def read_npk_entry(entry: NpkEntry) -> bytes:
    with entry.file.open("rb") as fp:
        fp.seek(entry.offset)
        return fp.read(entry.size)


def parse_img_v2(blob: bytes) -> Tuple[int, List[ImgFrameMeta], int]:
    """Returns (version, frames, data_base_offset)."""
    if len(blob) < 32 or blob[:16] != b"Neople Img File\x00":
        return (0, [], 0)
    index_len, _reserved, version, frame_count = struct.unpack_from("<IIII", blob, 16)
    pos = 32
    frames: List[ImgFrameMeta] = []
    # Skip v4 palette table if present
    if version == 4 and pos + 4 <= len(blob):
        color_cnt = struct.unpack_from("<I", blob, pos)[0]
        pos += 4 + color_cnt * 4
    data_base = 32 + index_len
    if version == 4:
        data_base = pos + index_len
    # Reset cursor for index table
    cur = 32
    if version == 4:
        color_cnt = struct.unpack_from("<I", blob, 32)[0]
        cur = 36 + color_cnt * 4
        data_base = cur + index_len
    rel_data = 0
    for i in range(frame_count):
        if cur + 4 > len(blob):
            break
        ftype = struct.unpack_from("<I", blob, cur)[0]
        cur += 4
        if ftype == 0x11:
            if cur + 4 > len(blob):
                break
            ref_idx = struct.unpack_from("<I", blob, cur)[0]
            cur += 4
            frames.append(ImgFrameMeta(i, True, ref_idx, 0, False, 0, 0, 0, 0, 0, 0, 0, 0))
        else:
            if cur + 32 > len(blob):
                break
            comp, w, h, dsz, kx, ky, cw, ch = struct.unpack_from("<IIIIIIII", blob, cur)
            cur += 32
            frames.append(ImgFrameMeta(i, False, -1, ftype, comp == 6, w, h, kx, ky, cw, ch, data_base + rel_data, dsz))
            rel_data += dsz
    return (version, frames, data_base)


def decode_img_frame(blob: bytes, frames: List[ImgFrameMeta], index: int) -> Optional[Tuple[Image.Image, ImgFrameMeta]]:
    if index < 0 or index >= len(frames):
        return None
    f = frames[index]
    depth = 0
    while f.is_ref and depth < 8:
        if f.ref_index < 0 or f.ref_index >= len(frames):
            return None
        f = frames[f.ref_index]
        depth += 1
    if f.is_ref or f.width <= 0 or f.height <= 0:
        return None
    raw = blob[f.data_offset : f.data_offset + f.data_size]
    if f.compressed:
        try:
            raw = zlib.decompress(raw)
        except zlib.error:
            return None
    w, h = f.width, f.height
    rgba = bytearray(w * h * 4)
    if f.pixel_format == 0x10:  # ARGB8888 (BGRA bytes)
        need = w * h * 4
        if len(raw) < need:
            return None
        for p in range(0, need, 4):
            rgba[p] = raw[p + 2]
            rgba[p + 1] = raw[p + 1]
            rgba[p + 2] = raw[p]
            rgba[p + 3] = raw[p + 3]
    elif f.pixel_format == 0x0F:  # ARGB4444
        need = w * h * 2
        if len(raw) < need:
            return None
        out_i = 0
        for p in range(0, need, 2):
            v = raw[p] | (raw[p + 1] << 8)
            rgba[out_i] = ((v >> 8) & 0xF) * 17
            rgba[out_i + 1] = ((v >> 4) & 0xF) * 17
            rgba[out_i + 2] = (v & 0xF) * 17
            rgba[out_i + 3] = ((v >> 12) & 0xF) * 17
            out_i += 4
    elif f.pixel_format == 0x0E:  # ARGB1555
        need = w * h * 2
        if len(raw) < need:
            return None
        out_i = 0
        for p in range(0, need, 2):
            v = raw[p] | (raw[p + 1] << 8)
            a = 255 if (v & 0x8000) else 0
            r = ((v >> 10) & 0x1F) * 255 // 31
            g = ((v >> 5) & 0x1F) * 255 // 31
            b = (v & 0x1F) * 255 // 31
            rgba[out_i] = r
            rgba[out_i + 1] = g
            rgba[out_i + 2] = b
            rgba[out_i + 3] = a
            out_i += 4
    else:
        return None
    img = Image.frombytes("RGBA", (w, h), bytes(rgba))
    return (img, f)
