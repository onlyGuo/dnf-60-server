"""Minimal, fast read-only reader for DNF Script.pvf archives (matches PvfArchive.java)."""
from __future__ import annotations
import struct
import pathlib
from dataclasses import dataclass
from typing import Dict, List, Optional


def _rotr32(v: int, n: int) -> int:
    v &= 0xFFFFFFFF
    return ((v >> n) | (v << (32 - n))) & 0xFFFFFFFF


def _decrypt_inplace(buf: bytearray, key: int) -> None:
    key &= 0xFFFFFFFF
    n = len(buf) & ~3
    for off in range(0, n, 4):
        v = struct.unpack_from("<I", buf, off)[0]
        v = _rotr32(v ^ key, 6)
        struct.pack_into("<I", buf, off, v)


def _decrypt_legacy(buf: bytearray, key: int) -> None:
    key &= 0xFFFFFFFF
    n = len(buf) & ~3
    for off in range(0, n, 4):
        v = struct.unpack_from("<I", buf, off)[0]
        v = _rotr32(v ^ 0x81A79011 ^ key, 6)
        struct.pack_into("<I", buf, off, v)


def _make_crc_table() -> List[int]:
    tbl = []
    for i in range(256):
        c = i
        for _ in range(8):
            c = (0xEDB88320 ^ (c >> 1)) if (c & 1) else (c >> 1)
        tbl.append(c & 0xFFFFFFFF)
    return tbl


_CRC_TABLE = _make_crc_table()


def _pvf_crc32(data: bytes, seed: int) -> int:
    crc = (~seed) & 0xFFFFFFFF
    for b in data:
        crc = _CRC_TABLE[(crc ^ b) & 0xFF] ^ (crc >> 8)
    return (~crc) & 0xFFFFFFFF


@dataclass(slots=True)
class PvfEntry:
    number: int
    path: str
    length: int
    key: int
    offset: int


class PvfReader:
    def __init__(self, path: str | pathlib.Path):
        self.path = pathlib.Path(path)
        self._fp = self.path.open("rb")
        self.version = 0
        self.file_count = 0
        self.legacy_xor = False
        self.body_base = 0
        self.entries: Dict[str, PvfEntry] = {}
        self.string_table: List[str] = []
        self._load_tree()

    def close(self) -> None:
        self._fp.close()

    def __enter__(self) -> "PvfReader":
        return self

    def __exit__(self, *args) -> None:
        self.close()

    def _load_tree(self) -> None:
        self._fp.seek(0)
        guid_len = struct.unpack("<I", self._fp.read(4))[0]
        self._fp.seek(4 + guid_len)
        self.version, tree_len, tree_key, self.file_count = struct.unpack("<IIII", self._fp.read(16))
        tree_raw = self._fp.read(tree_len)
        self.body_base = 4 + guid_len + 16 + tree_len

        plain = bytearray(tree_raw)
        _decrypt_inplace(plain, tree_key)
        if _pvf_crc32(plain, self.file_count) == tree_key:
            self.legacy_xor = False
        else:
            self.legacy_xor = True
            plain = bytearray(tree_raw)
            _decrypt_legacy(plain, tree_key)

        tc = 0
        buf = bytes(plain)
        for _ in range(self.file_count):
            if tc + 8 > len(buf):
                break
            num, plen = struct.unpack_from("<II", buf, tc)
            tc += 8
            raw_path = buf[tc : tc + plen].rstrip(b"\x00")
            tc += plen
            length, key, offset = struct.unpack_from("<III", buf, tc)
            tc += 12
            p = raw_path.decode("cp949", "replace").replace("\\", "/").lower()
            self.entries[p] = PvfEntry(num, p, length, key, offset)

    def read_bytes(self, path: str) -> Optional[bytes]:
        key = path.replace("\\", "/").lower().lstrip("/")
        e = self.entries.get(key)
        if not e:
            return None
        padded = (e.length + 3) & ~3
        self._fp.seek(self.body_base + e.offset)
        buf = bytearray(self._fp.read(padded))
        if self.legacy_xor:
            _decrypt_legacy(buf, e.key)
        else:
            _decrypt_inplace(buf, e.key)
        return bytes(buf[: e.length])

    def list_dir(self, prefix: str) -> List[str]:
        p = prefix.replace("\\", "/").lower().strip("/")
        if p:
            p += "/"
        return sorted(k for k in self.entries if k.startswith(p))
