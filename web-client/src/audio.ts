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
  /** t137：unlock 失败次数/最近错误（失败可重试；不静默吞异常——console.warn + 计数）。 */
  public unlockFailures = 0
  public unlockLastError = ''
  /** t137：加载/解码失败去重告警计数（缺失标签如 A_EYE_FRASH 等只 warn 一次）。 */
  private warnedAudioKeys = new Set<string>()
  public decodeFailures = 0
  /** t147：GROUP 延迟播放的 timer 集合（setEnabled(false) 时清理）。 */
  private sfxGroupTimers = new Set<ReturnType<typeof setTimeout>>()

  constructor(private res?: ResourceManager) {}

  attachResources(res: ResourceManager): void {
    this.res = res
  }

  /**
   * t137：解锁音频。必须在用户手势内调用；失败不抛错（不中断登录流程）、不置 enabled、记录计数并在下次手势重试。
   * 旧实现直接 `new AudioContext` 且不捕获：无 AudioContext 的环境会让 main.doLogin 的 `await unlockSound()` 抛错中断登录。
   */
  async unlock(): Promise<void> {
    try {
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
      this.unlockLastError = ''
      if (this.desiredBgmTag && this.playingBgmTag !== this.desiredBgmTag) {
        void this.playBgmTag(this.desiredBgmTag)
      }
    } catch (e) {
      this.unlockFailures++
      this.unlockLastError = e instanceof Error ? e.message : String(e)
      console.warn(`[audio] unlock 失败（第 ${this.unlockFailures} 次，可重试）：${this.unlockLastError}`)
      // 半初始化清理：ctx 建好但 gain 未建 → 下次重新创建
      if (!this.sfxGain || !this.bgmGain) {
        try {
          void this.ctx?.close()
        } catch {
          // ignore
        }
        this.ctx = null
        this.sfxGain = null
        this.bgmGain = null
      }
    }
  }

  /**
   * t137：设置面板「音效」开关（main.settings:toggle_audio）。
   * 开启：走 unlock（须在用户手势内；失败保持静音并读 enabled 回显）；关闭：停 BGM、enabled=false（保留 desiredBgmTag，恢复时重播）。
   */
  async setEnabled(on: boolean): Promise<boolean> {
    if (on) {
      await this.unlock()
      return this.enabled
    }
    this.enabled = false
    // t147：清理 GROUP 延迟播放队列（关闭音效后不再触发后续成员）
    for (const t of this.sfxGroupTimers) clearTimeout(t)
    this.sfxGroupTimers.clear()
    try {
      this.bgmSource?.stop()
    } catch {
      // ignore
    }
    this.bgmSource = null
    this.playingBgmTag = ''
    return false
  }

  /**
   * t137：RANDOM 必须先选变体再缓存/加载（旧实现以 RANDOM 组名为缓存键 → 永远只播一个变体）。
   * 主线程按 audioTags（PROB 加权，支持嵌套）解析；未接入 worker 标签表（旧 worker/测试 stub）时原样返回。
   */
  private resolvePlayableTag(tagOrPath: string): string {
    const raw = tagOrPath.trim()
    if (!raw) return ''
    const r = this.res as unknown as { resolveAudioTagVariant?: (t: string) => string } | undefined
    if (r && typeof r.resolveAudioTagVariant === 'function') {
      try {
        return r.resolveAudioTagVariant(raw).trim()
      } catch {
        return raw
      }
    }
    return raw
  }

  private async fetchAndDecode(tagOrPath: string, isBgm: boolean): Promise<AudioBuffer | null> {
    const resolved = this.resolvePlayableTag(tagOrPath)
    if (!resolved) return null
    const key = resolved.toUpperCase()
    const targetMap = isBgm ? this.bgmBuffers : this.sfxBuffers
    const hit = targetMap.get(key)
    if (hit) return hit
    // t137（AUD-BASE-04）：inflight 去重按 kind 分键——同一标签同时被 BGM 与 SFX 请求时不串用同一个解码任务。
    const inflightKey = `${isBgm ? 'bgm' : 'sfx'}:${key}`
    const inf = this.inflight.get(inflightKey)
    if (inf) return inf

    const p = (async () => {
      if (!this.res || !this.ctx) return null
      try {
        const loaded = await this.res.loadAudio(resolved)
        if (!loaded || !this.ctx) {
          // t137（AUD-BASE-05）：标签缺失/资源找不到不再全静默——计数 + 每个标签一次告警（如不在 audio.xml 的 5 个帧标签）。
          if (loaded === null) {
            this.decodeFailures++
            if (!this.warnedAudioKeys.has(key)) {
              this.warnedAudioKeys.add(key)
              console.warn(`[audio] 找不到音频（${tagOrPath} → ${resolved}）：标签不在 audio.xml 或文件未找到`)
            }
          }
          return null
        }
        const ab = await this.ctx.decodeAudioData(loaded.buf.slice(0))
        // t137：以实际变体标签缓存（worker 回传 tag）；主线程已解析时二者一致。
        const cacheKey = (loaded.tag || resolved).trim().toUpperCase()
        targetMap.set(cacheKey, ab)
        return ab
      } catch (e) {
        this.decodeFailures++
        if (!this.warnedAudioKeys.has(key)) {
          this.warnedAudioKeys.add(key)
          console.warn(`[audio] 加载/解码失败（${tagOrPath} → ${resolved}）：${e instanceof Error ? e.message : String(e)}`)
        }
        return null
      } finally {
        this.inflight.delete(inflightKey)
      }
    })()
    this.inflight.set(inflightKey, p)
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

  /**
   * t147：GROUP 顺序播放计划（组长 + DELAY/DELAY_RANGE 秒 → ms；成员 RANDOM 已解析；无计划返回 []）。
   * 依赖 ResourceManager.resolveGroupPlayback（旧 stub/未接标签表时返回 [] → 走原有单标签路径）。
   */
  private resolveGroupPlan(tagOrPath: string): Array<{ tag: string; delayMs: number }> {
    const r = this.res as unknown as {
      resolveGroupPlayback?: (t: string) => Array<{ tag: string; delayMs: number }>
    } | undefined
    if (!r || typeof r.resolveGroupPlayback !== 'function') return []
    try {
      return r.resolveGroupPlayback(tagOrPath) ?? []
    } catch {
      return []
    }
  }

  /** t147：播单个 SFX 标签（原 playSfxTag 主体；GROUP 计划的成员也走这里）。 */
  private async playSingleSfx(tagOrPath: string, volume: number): Promise<void> {
    if (!this.enabled || !this.ctx || !this.sfxGain) return
    if (!tagOrPath || !tagOrPath.trim()) return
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

  /**
   * t147：播 SFX。若标签是 audio.xml 的 GROUP，则按 DELAY/DELAY_RANGE 顺序播放各成员
   * （[推断/中]：DELAY 按「相对整组起点的偏移」；真实 64 组 44 个多成员组，如 `G_LOWKICK` 两成员 DELAY=0 → 同刻起播）。
   * 延迟成员由 setTimeout 调度并记录 timer；关闭音效时全部清理（避免关闭后仍响）。
   */
  async playSfxTag(tagOrPath: string, volume = 1.0): Promise<void> {
    if (!this.enabled || !this.ctx || !this.sfxGain) return
    if (!tagOrPath || !tagOrPath.trim()) return
    const plan = this.resolveGroupPlan(tagOrPath)
    if (plan.length > 0) {
      for (const step of plan) {
        if (step.delayMs <= 0) {
          void this.playSingleSfx(step.tag, volume)
        } else {
          const t = setTimeout(() => {
            this.sfxGroupTimers.delete(t)
            void this.playSingleSfx(step.tag, volume)
          }, step.delayMs)
          this.sfxGroupTimers.add(t)
        }
      }
      return
    }
    await this.playSingleSfx(tagOrPath, volume)
  }
}
