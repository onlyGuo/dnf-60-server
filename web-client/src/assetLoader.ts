import type { AssetManifest, ManifestFile } from './types'

export class AssetLoader {
  private worker: Worker
  private nextId = 1
  private pending = new Map<number, { resolve: (r: { buf: ArrayBuffer; fromCache: boolean }) => void; reject: (e: Error) => void }>()
  private baseUrl: string
  private manifest?: AssetManifest
  private active = 0
  private maxConcurrent = 4
  private queue: Array<() => void> = []

  public cacheHits = 0
  public networkFetches = 0
  public loadedBytes = 0

  constructor(baseUrl = './assets') {
    this.baseUrl = new URL(baseUrl, window.location.href).href.replace(/\/$/, '')
    this.worker = new Worker(new URL('./assetWorker.ts', import.meta.url), { type: 'module' })
    this.worker.onmessage = (ev: MessageEvent) => {
      const { id, ok, buf, fromCache, error } = ev.data
      const p = this.pending.get(id)
      if (!p) return
      this.pending.delete(id)
      if (ok) {
        if (fromCache) this.cacheHits++
        else this.networkFetches++
        this.loadedBytes += (buf as ArrayBuffer).byteLength
        p.resolve({ buf, fromCache })
      } else {
        p.reject(new Error(error || 'worker fetch failed'))
      }
    }
  }

  async loadManifest(): Promise<AssetManifest> {
    if (this.manifest) return this.manifest
    const resp = await fetch(`${this.baseUrl}/manifest.json`, { cache: 'no-cache' })
    if (!resp.ok) throw new Error(`Failed to load manifest: HTTP ${resp.status}`)
    this.manifest = (await resp.json()) as AssetManifest
    return this.manifest
  }

  private runLimited<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const exec = () => {
        this.active++
        fn().then(resolve, reject).finally(() => {
          this.active--
          const next = this.queue.shift()
          if (next) next()
        })
      }
      if (this.active < this.maxConcurrent) exec()
      else this.queue.push(exec)
    })
  }

  fetchFile(file: ManifestFile): Promise<ArrayBuffer> {
    const version = this.manifest?.version ?? 'dev'
    const url = `${this.baseUrl}/${file.path}`
    const cacheKey = `${version}_${file.path}`
    return this.runLimited(
      () =>
        new Promise<ArrayBuffer>((resolve, reject) => {
          const id = this.nextId++
          this.pending.set(id, {
            resolve: (r) => resolve(r.buf),
            reject,
          })
          this.worker.postMessage({ id, url, cacheKey, sha256: file.sha256, size: file.size })
        }),
    )
  }

  async loadPack(packId: string, onProgress?: (done: number, total: number, path: string) => void): Promise<Map<string, ArrayBuffer>> {
    const mf = await this.loadManifest()
    const pack = mf.packs.find((p) => p.id === packId)
    if (!pack) throw new Error(`Unknown pack: ${packId}`)
    const out = new Map<string, ArrayBuffer>()
    let done = 0
    await Promise.all(
      pack.files.map(async (f) => {
        const buf = await this.fetchFile(f)
        out.set(f.path, buf)
        done++
        onProgress?.(done, pack.files.length, f.path)
      }),
    )
    return out
  }

  dispose(): void {
    this.worker.terminate()
  }
}
