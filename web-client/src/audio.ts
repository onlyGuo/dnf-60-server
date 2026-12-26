// Web Audio API Manager (zero <audio> tags):
// Streams BGM (.ogg) & SFX/NPC Voices (.wav) on demand from the Launcher Update API + OPFS cache
// via ResourceManager, decodes into resident AudioBuffers, and plays with zero latency.

import type { ResourceManager } from './resourceManager'

export class GameAudio {
  private ctx: AudioContext | null = null
  private sfxGain: GainNode | null = null
  private bgmGain: GainNode | null = null
  private sfxBuffers = new Map<string, AudioBuffer>()
  private bgmBuffers = new Map<string, AudioBuffer>()
  private inflight = new Map<string, Promise<AudioBuffer | null>>()
  private bgmSource: AudioBufferSourceNode | null = null
  private desiredBgmTag = ''
  private playingBgmTag = ''
  public enabled = false

  constructor(private res?: ResourceManager) {}

  attachResources(res: ResourceManager): void {
    this.res = res
  }

  async unlock(): Promise<void> {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' })
      this.sfxGain = this.ctx.createGain()
      this.sfxGain.gain.value = 0.65
      this.sfxGain.connect(this.ctx.destination)
      this.bgmGain = this.ctx.createGain()
      this.bgmGain.gain.value = 0.28
      this.bgmGain.connect(this.ctx.destination)
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume()
    }
    this.enabled = true
    if (this.desiredBgmTag && this.playingBgmTag !== this.desiredBgmTag) {
      void this.playBgmTag(this.desiredBgmTag)
    }
  }

  private async fetchAndDecode(tagOrPath: string, isBgm: boolean): Promise<AudioBuffer | null> {
    const key = tagOrPath.trim().toUpperCase()
    const targetMap = isBgm ? this.bgmBuffers : this.sfxBuffers
    const hit = targetMap.get(key)
    if (hit) return hit
    const inf = this.inflight.get(key)
    if (inf) return inf

    const p = (async () => {
      if (!this.res || !this.ctx) return null
      try {
        const loaded = await this.res.loadAudio(tagOrPath)
        if (!loaded || !this.ctx) return null
        const ab = await this.ctx.decodeAudioData(loaded.buf.slice(0))
        targetMap.set(key, ab)
        return ab
      } catch {
        return null
      } finally {
        this.inflight.delete(key)
      }
    })()
    this.inflight.set(key, p)
    return p
  }

  async playBgmTag(tagOrPath: string): Promise<void> {
    const key = tagOrPath.trim().toUpperCase()
    if (!key) return
    this.desiredBgmTag = key
    if (!this.enabled || !this.ctx || !this.bgmGain) return
    if (this.playingBgmTag === key && this.bgmSource) return

    const ab = await this.fetchAndDecode(tagOrPath, true)
    if (!ab || this.desiredBgmTag !== key || !this.ctx || !this.bgmGain) return
    if (this.playingBgmTag === key && this.bgmSource) return

    try {
      this.bgmSource?.stop()
    } catch {
      // ignore
    }
    const src = this.ctx.createBufferSource()
    src.buffer = ab
    src.loop = true
    src.connect(this.bgmGain)
    src.start(0)
    this.bgmSource = src
    this.playingBgmTag = key
  }

  async playSfxTag(tagOrPath: string, volume = 1.0): Promise<void> {
    if (!this.enabled || !this.ctx || !this.sfxGain) return
    const ab = await this.fetchAndDecode(tagOrPath, false)
    if (!ab || !this.ctx || !this.sfxGain) return
    const src = this.ctx.createBufferSource()
    src.buffer = ab
    if (volume !== 1.0) {
      const g = this.ctx.createGain()
      g.gain.value = volume
      src.connect(g)
      g.connect(this.sfxGain)
    } else {
      src.connect(this.sfxGain)
    }
    src.start(0)
  }
}
