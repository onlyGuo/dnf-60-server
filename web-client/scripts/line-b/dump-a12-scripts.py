# 独立复核（线 B / t15）：从 game-files/ch12/Script.pvf 直接读取真实脚本文本（CP949 解码），
# 供 replay-a12-scripts.mjs 做真实原文回放。只读 PVF，不依赖 t5 导出树重建。
# 用法：python scripts/line-b/dump-a12-scripts.py [--pvf <path>] [--out <json>]
from __future__ import annotations
import argparse
import json
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
WC = HERE.parent.parent
ROOT = WC.parent
sys.path.insert(0, str(WC / "tools"))

from pvf_reader import PvfReader  # noqa: E402

KINDS = ("atk", "mob", "skl", "chr")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pvf", default=str(ROOT / "game-files" / "ch12" / "Script.pvf"))
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    pvf_path = pathlib.Path(args.pvf)
    if not pvf_path.exists():
        print(f"[error] 找不到 {pvf_path}", file=sys.stderr)
        return 2
    reader = PvfReader(pvf_path)
    out = {"pvf": str(pvf_path), "pvfSize": pvf_path.stat().st_size, "legacyXor": reader.legacy_xor,
           "fileCount": len(reader.entries), "kinds": {}}
    for kind in KINDS:
        suffix = "." + kind
        paths = sorted(p for p in reader.entries if p.endswith(suffix))
        texts = {}
        lossy = 0
        missing = 0
        for p in paths:
            b = reader.read_bytes(p)
            if b is None:
                missing += 1
                continue
            t = b.decode("cp949", "replace")
            if "\ufffd" in t:
                lossy += 1
            texts[p] = t
        out["kinds"][kind] = {"count": len(paths), "read": len(texts), "missing": missing, "lossyFiles": lossy, "texts": texts}
        print(f"[dump] {kind}: {len(paths)} files, read {len(texts)}, missing {missing}, lossy {lossy}")
    reader.close()
    outp = pathlib.Path(args.out)
    outp.parent.mkdir(parents=True, exist_ok=True)
    outp.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    print(f"[written] {outp} ({outp.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
