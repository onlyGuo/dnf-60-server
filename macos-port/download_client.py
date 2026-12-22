#!/usr/bin/env python3
"""Download and SHA-256 verify the full DNF 60 client from the deployed server."""
import concurrent.futures
import hashlib
import json
import os
import sys
import threading
import time
import urllib.parse
import urllib.request

BASE_URL = os.environ.get("DNF_SERVER_URL", "http://dns.icoding.ink:8002").rstrip("/")
OUT_DIR = os.path.abspath(os.environ.get("DNF_OUT_DIR", "macos-port/game-client"))
WORKERS = int(os.environ.get("DNF_WORKERS", "8"))

lock = threading.Lock()
done_bytes = 0
done_files = 0
skipped_files = 0
failed = []


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def download_one(entry):
    global done_bytes, done_files, skipped_files
    rel = entry["path"]
    expected_size = int(entry["size"])
    expected_sha = entry["sha256"].lower()
    dest = os.path.join(OUT_DIR, rel)
    os.makedirs(os.path.dirname(dest), exist_ok=True)

    if os.path.isfile(dest) and os.path.getsize(dest) == expected_size:
        if sha256_file(dest) == expected_sha:
            with lock:
                done_files += 1
                skipped_files += 1
                done_bytes += expected_size
            return

    part = dest + ".part"
    url = f"{BASE_URL}/api/update/file?path={urllib.parse.quote(rel, safe='')}"

    for attempt in range(1, 5):
        try:
            existing = os.path.getsize(part) if os.path.isfile(part) else 0
            headers = {}
            mode = "wb"
            if 0 < existing < expected_size:
                headers["Range"] = f"bytes={existing}-"
                mode = "ab"
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=60) as resp:
                status = getattr(resp, "status", 200)
                if status != 206:
                    mode = "wb"
                    existing = 0
                with open(part, mode) as out:
                    while True:
                        chunk = resp.read(256 * 1024)
                        if not chunk:
                            break
                        out.write(chunk)
            if os.path.getsize(part) == expected_size and sha256_file(part) == expected_sha:
                os.replace(part, dest)
                with lock:
                    done_files += 1
                    done_bytes += expected_size
                return
            else:
                if os.path.isfile(part):
                    os.remove(part)
        except Exception as e:
            if attempt == 4:
                with lock:
                    failed.append((rel, str(e)))
                return
            time.sleep(min(2 * attempt, 6))

    with lock:
        failed.append((rel, "size/sha256 mismatch after retries"))


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    print(f"Fetching manifest from {BASE_URL}/api/update/manifest ...")
    with urllib.request.urlopen(f"{BASE_URL}/api/update/manifest", timeout=30) as resp:
        manifest = json.loads(resp.read().decode("utf-8"))

    manifest_path = os.path.join(OUT_DIR, ".manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False)

    files = manifest["files"]
    # Download largest files first so workers stay balanced
    files_sorted = sorted(files, key=lambda x: -int(x["size"]))
    total_files = len(files_sorted)
    total_bytes = sum(int(x["size"]) for x in files_sorted)
    print(f"Manifest v{manifest.get('version')}: {total_files} files, {total_bytes / (1024**3):.2f} GB -> {OUT_DIR}")

    t0 = time.time()
    stop_event = threading.Event()

    def reporter():
        while not stop_event.wait(5):
            with lock:
                db, df, sf, nf = done_bytes, done_files, skipped_files, len(failed)
            elapsed = max(time.time() - t0, 0.001)
            mb_s = (db / (1024 * 1024)) / elapsed
            pct = 100.0 * db / max(total_bytes, 1)
            print(f"[{pct:5.1f}%] {df}/{total_files} files (skipped {sf}, failed {nf}) - {db/(1024**3):.2f}/{total_bytes/(1024**3):.2f} GB @ {mb_s:.1f} MB/s", flush=True)

    rep = threading.Thread(target=reporter, daemon=True)
    rep.start()

    with concurrent.futures.ThreadPoolExecutor(max_workers=WORKERS) as ex:
        list(ex.map(download_one, files_sorted))

    stop_event.set()
    rep.join(timeout=1)

    elapsed = time.time() - t0
    print(f"Finished in {elapsed:.1f}s: {done_files}/{total_files} ok (skipped {skipped_files}), failed {len(failed)}")
    if failed:
        for rel, err in failed[:30]:
            print(f"  FAILED: {rel}: {err}")
        sys.exit(1)


if __name__ == "__main__":
    main()
