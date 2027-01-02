# 独立复核（线 B / t15）：从 Script.pvf 导出全部 .ani 原始字节为二进制流，供 replay-ani.mjs 回放。
# 记录格式（小端）：重复 { uint32 pathLen, path utf8, uint32 dataLen, data }，读到 EOF 结束。
# 用法：python scripts/line-b/dump-a12-anis.py [--pvf <path>] [--out <bin>] [--limit N]
from __future__ import annotations
import argparse
import pathlib
import struct
import sys

HERE = pathlib.Path(__file__).resolve().parent
WC = HERE.parent.parent
ROOT = WC.parent
sys.path.insert(0, str(WC / "tools"))
from pvf_reader import PvfReader  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pvf", default=str(ROOT / "game-files" / "ch12" / "Script.pvf"))
    ap.add_argument("--out", required=True)
    ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args()
    pvf_path = pathlib.Path(args.pvf)
    reader = PvfReader(pvf_path)
    paths = sorted(p for p in reader.entries if p.endswith(".ani"))
    if args.limit > 0:
        paths = paths[: args.limit]
    outp = pathlib.Path(args.out)
    outp.parent.mkdir(parents=True, exist_ok=True)
    total = 0
    written = 0
    missing = 0
    with outp.open("wb") as f:
        for i, p in enumerate(paths):
            b = reader.read_bytes(p)
            if b is None:
                missing += 1
                continue
            pb = p.encode("utf-8")
            f.write(struct.pack("<I", len(pb)))
            f.write(pb)
            f.write(struct.pack("<I", len(b)))
            f.write(b)
            total += len(b)
            written += 1
            if (i + 1) % 20000 == 0:
                print(f"[dump] {i+1}/{len(paths)} files, {total} bytes", flush=True)
    reader.close()
    print(f"[written] {outp} files={written} missing={missing} dataBytes={total} fileBytes={outp.stat().st_size}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
