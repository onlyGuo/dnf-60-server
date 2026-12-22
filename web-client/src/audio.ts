// Web Audio API manager:
// Pre-decodes combat/UI WAVs into resident AudioBuffers for zero-latency concurrent playback.
// Zero <audio> tags used for combat/hit SFX!

export class GameAudio {
  private ctx: AudioContext | null = null
  private sfxGain: GainNode | null = null
  private bgmGain: GainNode | null = null
  private buffers = new Map<string, AudioBuffer>()
  private bgmBuffers = new Map<string, AudioBuffer>()
  private bgmSource: AudioBufferSourceNode | null = null
  private currentBgmKey = ''
  public enabled = false

  async unlock(): Promise<void> {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' })
      this.sfxGain = this.ctx.createGain()
      this.sfxGain.gain.value = 0.65
      this.sfxGain.connect(this.ctx.destination)
      this.bgmGain = this.ctx.createGain()
      this.bgmGain.gain.value = 0.24
      this.bgmGain.connect(this.ctx.destination)
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume()
    }
    this.enabled = true
    if (this.currentBgmKey && !this.bgmSource) {
      this.playBgmKey(this.currentBgmKey)
    }
  }

  async decodeSfx(name: string, buf: ArrayBuffer): Promise<void> {
    if (!this.ctx) return
    try {
      const ab = await this.ctx.decodeAudioData(buf.slice(0))
      this.buffers.set(name.toLowerCase(), ab)
    } catch {
      // Ignore individual decode failure
    }
  }

  async setBgm(key: string, buf?: ArrayBuffer): Promise<void> {
    if (this.currentBgmKey === key && this.bgmSource) return
    this.currentBgmKey = key
    if (buf && this.ctx && !this.bgmBuffers.has(key)) {
      try {
        const ab = await this.ctx.decodeAudioData(buf.slice(0))
        this.bgmBuffers.set(key, ab)
      } catch {
        return
      }
    }
    if (this.enabled) this.playBgmKey(key)
  }

  async decodeBgm(buf: ArrayBuffer): Promise<void> {
    await this.setBgm('default', buf)
  }

  private playBgmKey(key: string): void {
    const ab = this.bgmBuffers.get(key)
    if (!this.ctx || !this.bgmGain || !ab) return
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
  }

  playSfx(name: string, volume = 1.0): void {
    if (!this.enabled || !this.ctx || !this.sfxGain) return
    const buf = this.buffers.get(name.toLowerCase())
    if (!buf) return
    const src = this.ctx.createBufferSource()
    src.buffer = buf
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

  hasBuffer(name: string): boolean {
    return this.buffers.has(name.toLowerCase())
  }
}
