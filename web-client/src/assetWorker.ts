// Web Worker: streaming fetch + retry + OPFS persistent caching + SHA-256 verification.
// Keeps network I/O, hashing, and disk writes completely off the main thread.

interface FetchReq {
  id: number
  url: string
  cacheKey: string
  sha256: string
  size: number
}

async function getOpfsRoot(): Promise<FileSystemDirectoryHandle | null> {
  try {
    if (!self.navigator?.storage?.getDirectory) return null
    const root = await self.navigator.storage.getDirectory()
    return await root.getDirectoryHandle('dnf-a12-assets', { create: true })
  } catch {
    return null
  }
}

function safeName(key: string): string {
  return key.replace(/[^a-zA-Z0-9._-]/g, '_')
}

async function sha256Hex(buf: ArrayBuffer): Promise<string | null> {
  // Web Crypto (crypto.subtle) is only exposed in Secure Contexts (https:// or localhost).
  if (!self.crypto?.subtle) return null
  const hash = await crypto.subtle.digest('SHA-256', buf)
  const bytes = new Uint8Array(hash)
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0')
  return s
}

async function readFromOpfs(dir: FileSystemDirectoryHandle, name: string): Promise<ArrayBuffer | null> {
  try {
    const fh = await dir.getFileHandle(name, { create: false })
    const file = await fh.getFile()
    return await file.arrayBuffer()
  } catch {
    return null
  }
}

async function writeToOpfs(dir: FileSystemDirectoryHandle, name: string, buf: ArrayBuffer): Promise<void> {
  try {
    const fh = await dir.getFileHandle(name, { create: true })
    const wr = await fh.createWritable()
    await wr.write(buf)
    await wr.close()
  } catch {
    // OPFS write unavailable (private mode / quota); keep running in memory
  }
}

async function fetchWithRetry(url: string, retries = 3): Promise<ArrayBuffer> {
  let lastErr: unknown
  for (let i = 0; i < retries; i++) {
    try {
      const resp = await fetch(url)
      if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`)
      return await resp.arrayBuffer()
    } catch (e) {
      lastErr = e
      await new Promise((r) => setTimeout(r, 200 * (i + 1)))
    }
  }
  throw lastErr
}

const opfsPromise = getOpfsRoot()

self.onmessage = async (ev: MessageEvent<FetchReq>) => {
  const { id, url, cacheKey, sha256 } = ev.data
  try {
    const dir = await opfsPromise
    const fname = safeName(cacheKey)
    let fromCache = false
    let buf: ArrayBuffer | null = null

    if (dir) {
      const cached = await readFromOpfs(dir, fname)
      if (cached) {
        const digest = sha256 ? await sha256Hex(cached) : null
        if (!sha256 || digest === null || digest === sha256) {
          buf = cached
          fromCache = true
        }
      }
    }

    if (!buf) {
      buf = await fetchWithRetry(url, 3)
      if (sha256) {
        const got = await sha256Hex(buf)
        if (got !== null && got !== sha256) throw new Error(`SHA-256 mismatch for ${url}: want ${sha256}, got ${got}`)
      }
      if (dir) {
        // Persist asynchronously without delaying main thread
        void writeToOpfs(dir, fname, buf.slice(0))
      }
    }

    ;(self as unknown as Worker).postMessage({ id, ok: true, fromCache, buf }, [buf])
  } catch (e) {
    ;(self as unknown as Worker).postMessage({ id, ok: false, error: e instanceof Error ? e.message : String(e) })
  }
}
