// t137：`audio.xml` 解析与标签解析（纯函数，无 DOM / Worker 依赖，可单测）。
// 数据依据（game-files/ch12/audio.xml，763,079 B；t132 docs/reverse/audio-system.md、t133 docs/reverse/audio-assets-inventory.md）：
//   - `<EFFECT ID="SM_ATK_01" FILE="sounds\char\swordman\sm_atk_01.wav" VOLUME_ADJUST="0" PRIORITY="0"/>`（6,445，含 1 个空 `<EFFECT/>`）
//   - `<MUSIC ID="M_FOREST_TOWN" FILE="music\forest_town.ogg" LOOP_DELAY="0" VOLUME_ADJUST="0"/>`（170）
//   - `<AMBIENT ID="MOSQUITO_LOOP" FILE="sounds\effect\amb\mosquito.wav" LOOP_DELAY="30.0" LOOP_DELAY_RANGE="10.0" X="0.0" .../>`（571）
//   - `<RANDOM ID="R_SM_ATK"><ITEM TAG="SM_ATK_01" PROB="33"/>...</RANDOM>`（1,298 组 / 3,239 ITEM；PROB 为百分比权重）
//   - `<GROUP ID="G_BACK_SUPLEX_START"><ITEM TAG="FT_BACK_SUPLEX" DELAY="0.5" DELAY_RANGE="0"/></GROUP>`（64 组 / 130 ITEM；成员可引用 RANDOM）
// 旧 pvfWorker.loadAudioXml 用 `ID="..."` 抽 RANDOM 子项（真实字段是 `TAG="..."`）→ 0/1,298 恢复；本模块修正。
// 语义说明：PROB/DELAY/VOLUME_ADJUST/PRIORITY/LOOP_DELAY 等属性按字段名直读（t132 §2.3 属性表 [IDA 中]）；
// 具体混音（音量换算、延迟调度、优先级抢占、GROUP 顺序播放）本轮不实现，属性仅解析留存（报告列为遗留）。

/** RANDOM 组的一个成员（TAG + PROB 权重；PROB 缺失时按 1 处理，保持旧等概率语义）。 */
export interface AudioRandomItem {
  tag: string
  /** 百分比权重（真实文件 1..100；非正值/非法值已按 1 归一并在 warnings 记录）。 */
  prob: number
}

/** GROUP 组的一个成员（TAG + DELAY/DELAY_RANGE 秒）。 */
export interface AudioGroupItem {
  tag: string
  delay: number
  delayRange: number
}

/** EFFECT/MUSIC/AMBIENT/RANDOM/GROUP 顶层数值属性（仅解析留存；本批不消费混音语义）。 */
export interface AudioEntryAttrs {
  volumeAdjust?: number
  priority?: number
  loopDelay?: number
  loopDelayRange?: number
  delay?: number
  delayRange?: number
  loopTimes?: number
  minDist?: number
  maxDist?: number
}

/**
 * audio.xml 标签表（worker 与主线程共用）。
 * 旧字段 music/effects/random 保持原语义不变；新增字段均为可选，旧初始化 `{music:{},effects:{},random:{}}` 仍合法。
 */
export interface AudioTagMap {
  /** ID -> Music/*.ogg 路径（main 线程加载时为 manifest 路径；纯解析为 audio.xml 内 FILE 原文的 '/' 形态）。 */
  music: Record<string, string>
  /** ID -> sounds/.../*.wav 虚拟路径（小写、'/' 分隔；含 AMBIENT 的 wav）。 */
  effects: Record<string, string>
  /** ID -> RANDOM 成员 TAG 列表（旧字段；由 randomItems 派生，不含 PROB）。 */
  random: Record<string, string[]>
  /** ID -> RANDOM 成员（含 PROB 权重）。 */
  randomItems?: Record<string, AudioRandomItem[]>
  /** ID -> GROUP 成员（含 DELAY/DELAY_RANGE）。 */
  groups?: Record<string, AudioGroupItem[]>
  /** AMBIENT ID -> wav 路径（与 effects 同值，单独归类）。 */
  ambient?: Record<string, string>
  /** ID -> 数值属性（仅记录存在数值属性的条目）。 */
  attrs?: Record<string, AudioEntryAttrs>
}

export interface ParsedAudioXml {
  /** ID -> FILE 原文（反斜杠→'/'，保留大小写；由调用方按 manifest 映射）。 */
  music: Record<string, string>
  effects: Record<string, string>
  ambient: Record<string, string>
  random: Record<string, string[]>
  randomItems: Record<string, AudioRandomItem[]>
  groups: Record<string, AudioGroupItem[]>
  attrs: Record<string, AudioEntryAttrs>
  stats: {
    effects: number
    music: number
    ambient: number
    randomGroups: number
    randomItems: number
    groups: number
    groupItems: number
    /** 缺 ID/FILE 的标签（如空的 `<EFFECT/>`）数量。 */
    skipped: number
  }
  warnings: string[]
}

/** 从属性文本中抽取 `KEY="value"`（忽略无引号/自闭合斜杠）。 */
function attrsOf(s: string): Record<string, string> {
  const out: Record<string, string> = {}
  const re = /([A-Za-z_][A-Za-z0-9_]*)\s*=\s*"([^"]*)"/g
  let m: RegExpExecArray | null
  while ((m = re.exec(s)) !== null) out[m[1].toUpperCase()] = m[2]
  return out
}

function numAttr(a: Record<string, string>, key: string): number | undefined {
  const raw = a[key]
  if (raw === undefined) return undefined
  const n = Number(raw)
  return Number.isFinite(n) ? n : undefined
}

const ATTR_FIELDS: Array<[keyof AudioEntryAttrs, string]> = [
  ['volumeAdjust', 'VOLUME_ADJUST'],
  ['priority', 'PRIORITY'],
  ['loopDelay', 'LOOP_DELAY'],
  ['loopDelayRange', 'LOOP_DELAY_RANGE'],
  ['delay', 'DELAY'],
  ['delayRange', 'DELAY_RANGE'],
  ['loopTimes', 'LOOP_TIMES'],
  ['minDist', 'MINDIST'],
  ['maxDist', 'MAXDIST'],
]

function entryAttrs(a: Record<string, string>): AudioEntryAttrs | null {
  const out: AudioEntryAttrs = {}
  let any = false
  for (const [field, key] of ATTR_FIELDS) {
    const n = numAttr(a, key)
    if (n !== undefined) {
      out[field] = n
      any = true
    }
  }
  return any ? out : null
}

function parseItems(body: string): Array<{ tag: string; attrs: Record<string, string> }> {
  const out: Array<{ tag: string; attrs: Record<string, string> }> = []
  const re = /<ITEM\b([^>]*?)\/?>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(body)) !== null) {
    const a = attrsOf(m[1])
    const tag = (a.TAG ?? '').trim().toUpperCase()
    if (tag) out.push({ tag, attrs: a })
  }
  return out
}

/**
 * 解析 audio.xml 全文（单次正则扫描；对 763KB 真实文件为毫秒级）。
 * 处理顺序：EFFECT/MUSIC/AMBIENT（含属性）→ RANDOM（TAG/PROB）→ GROUP（TAG/DELAY/DELAY_RANGE）。
 * 重复 ID 以后定义覆盖先定义（与旧 pvfWorker 行为一致）。
 */
export function parseAudioXml(xml: string): ParsedAudioXml {
  const music: Record<string, string> = {}
  const effects: Record<string, string> = {}
  const ambient: Record<string, string> = {}
  const random: Record<string, string[]> = {}
  const randomItems: Record<string, AudioRandomItem[]> = {}
  const groups: Record<string, AudioGroupItem[]> = {}
  const attrs: Record<string, AudioEntryAttrs> = {}
  const warnings: string[] = []
  const stats: ParsedAudioXml['stats'] = {
    effects: 0,
    music: 0,
    ambient: 0,
    randomGroups: 0,
    randomItems: 0,
    groups: 0,
    groupItems: 0,
    skipped: 0,
  }

  // 1) 单标签：EFFECT / MUSIC / AMBIENT（真实文件均为自闭合；兼容非自闭合写法）
  const tagRe = /<(EFFECT|MUSIC|AMBIENT)\b([^>]*?)\/?>/gi
  let m: RegExpExecArray | null
  while ((m = tagRe.exec(xml)) !== null) {
    const kind = m[1].toUpperCase()
    const at = attrsOf(m[2])
    const id = (at.ID ?? '').trim().toUpperCase()
    const rawFile = at.FILE
    if (!id || !rawFile) {
      stats.skipped++
      continue
    }
    const normalized = rawFile.replace(/\\/g, '/')
    const lower = normalized.toLowerCase()
    if (kind === 'MUSIC' || lower.endsWith('.ogg')) {
      music[id] = normalized
      stats.music++
    } else {
      effects[id] = lower
      stats.effects++
      if (kind === 'AMBIENT') {
        ambient[id] = lower
        stats.ambient++
      }
    }
    const a = entryAttrs(at)
    if (a) attrs[id] = a
  }

  // 2) RANDOM（块）：成员 <ITEM TAG="..." PROB="..."/>
  const randRe = /<RANDOM\b([^>]*)>([\s\S]*?)<\/RANDOM>/gi
  while ((m = randRe.exec(xml)) !== null) {
    const top = attrsOf(m[1])
    const id = (top.ID ?? '').trim().toUpperCase()
    if (!id) continue
    const items: AudioRandomItem[] = []
    for (const it of parseItems(m[2])) {
      const rawProb = it.attrs.PROB
      let prob = rawProb === undefined ? 1 : Number(rawProb)
      if (!Number.isFinite(prob) || prob <= 0) {
        warnings.push(`RANDOM ${id} 成员 ${it.tag} 的 PROB="${rawProb ?? ''}" 非法 → 按 1 处理`)
        prob = 1
      }
      items.push({ tag: it.tag, prob })
    }
    if (items.length === 0) continue
    randomItems[id] = items
    random[id] = items.map((i) => i.tag)
    stats.randomGroups++
    stats.randomItems += items.length
    const a = entryAttrs(top)
    if (a) attrs[id] = a
  }

  // 3) GROUP（块）：成员 <ITEM TAG="..." DELAY="..." DELAY_RANGE="..."/>；成员可引用 RANDOM
  const groupRe = /<GROUP\b([^>]*)>([\s\S]*?)<\/GROUP>/gi
  while ((m = groupRe.exec(xml)) !== null) {
    const top = attrsOf(m[1])
    const id = (top.ID ?? '').trim().toUpperCase()
    if (!id) continue
    const items: AudioGroupItem[] = []
    for (const it of parseItems(m[2])) {
      const delayRaw = it.attrs.DELAY
      const rangeRaw = it.attrs.DELAY_RANGE
      const delay = delayRaw === undefined ? 0 : Number(delayRaw)
      const delayRange = rangeRaw === undefined ? 0 : Number(rangeRaw)
      if ((delayRaw !== undefined && !Number.isFinite(delay)) || (rangeRaw !== undefined && !Number.isFinite(delayRange))) {
        warnings.push(`GROUP ${id} 成员 ${it.tag} 的 DELAY/DELAY_RANGE 非法 → 按 0 处理`)
      }
      items.push({ tag: it.tag, delay: Number.isFinite(delay) ? delay : 0, delayRange: Number.isFinite(delayRange) ? delayRange : 0 })
    }
    if (items.length === 0) continue
    groups[id] = items
    stats.groups++
    stats.groupItems += items.length
    const a = entryAttrs(top)
    if (a) attrs[id] = a
  }

  return { music, effects, ambient, random, randomItems, groups, attrs, stats, warnings }
}

function randomItemsOf(tags: AudioTagMap | null | undefined, key: string): AudioRandomItem[] | null {
  if (!tags) return null
  const items = tags.randomItems?.[key]
  if (items && items.length > 0) return items
  // 兼容旧结构（只有 random: Record<string,string[]>）：等概率
  const legacy = tags.random?.[key]
  if (legacy && legacy.length > 0) return legacy.map((tag) => ({ tag, prob: 1 }))
  return null
}

/** 该标签是否为 RANDOM 组（含成员）。 */
export function isRandomAudioTag(tags: AudioTagMap | null | undefined, tagOrPath: string): boolean {
  return randomItemsOf(tags, tagOrPath.trim().toUpperCase()) !== null
}

/**
 * 按 PROB 权重从 RANDOM 成员中选一个 TAG（纯函数；rng 注入便于测试）。
 * 权重和 ≤ 0 时回退首个成员（防御；解析阶段已把非法 PROB 归一为 1）。
 */
export function pickWeightedRandom(items: AudioRandomItem[], rng: () => number = Math.random): string {
  if (!items || items.length === 0) return ''
  let total = 0
  for (const it of items) {
    const w = Number.isFinite(it.prob) && it.prob > 0 ? it.prob : 0
    total += w
  }
  if (total <= 0) return items[0].tag
  let r = rng() * total
  if (!Number.isFinite(r) || r < 0) r = 0
  for (const it of items) {
    const w = Number.isFinite(it.prob) && it.prob > 0 ? it.prob : 0
    r -= w
    if (r < 0) return it.tag
  }
  return items[items.length - 1].tag
}

/** t142（R20-F1）：标签是否有同名具体标签（EFFECT/MUSIC）。真实 audio.xml 仅 `DREAMMAN_DMG_01` 同时是 EFFECT 与 RANDOM 组名。 */
function hasConcreteSameName(tags: AudioTagMap, key: string): boolean {
  return !!(tags.effects?.[key] || tags.music?.[key])
}

/**
 * 解析标签：若是 RANDOM 组则按 PROB 加权选成员（嵌套递归，最多 8 层，防环）。
 * 非 RANDOM / 未知标签 / 直接路径（.wav/.ogg）原样返回（trim）。
 *
 * t142（R20-F1 修复）：**顶层标签**（depth 0）若命中 RANDOM 组则照常按 PROB 展开；
 * 但**选出的成员**（depth ≥ 1）若命中同名具体标签（`effects`/`music` 的键）→ 视为终态直接返回，不再把它当 RANDOM 继续展开。
 * 背景：真实 `audio.xml` L11391 `EFFECT DREAMMAN_DMG_01`（wav）+ L11518-11520 `RANDOM DREAMMAN_DMG_01` 成员 `{DREAMMAN_DMG_01:50, DREAMMAN_DMG_02:50}`
 * → 旧实现把选回自身的成员反复重掷直到 8 层，4,000 次抽样 3,987 次落 02 / 13 次落 01（≈99.7%:0.3%，成员表本应 50/50）。
 * 修后：成员 01 终态返回 → 50/50。真嵌套（成员是纯 RANDOM 组名，如 `R_TEST_NESTED → R_SM_ATK`）仍照常展开；层数上限 8 保留（防环）。
 */
export function resolveAudioTagVariant(
  tags: AudioTagMap | null | undefined,
  tagOrPath: string,
  rng: () => number = Math.random,
): string {
  let cur = tagOrPath.trim()
  if (!tags) return cur
  for (let depth = 0; depth < 8; depth++) {
    const key = cur.toUpperCase()
    // t142：成员（非顶层）命中同名具体标签 → 终态（不把同名 EFFECT 当 RANDOM 继续展开）。
    if (depth > 0 && hasConcreteSameName(tags, key)) return cur
    const items = randomItemsOf(tags, key)
    if (!items) return cur
    const next = pickWeightedRandom(items, rng)
    if (!next) return cur
    cur = next
  }
  return cur
}

/** 标签类别（用于 BGM 选择/诊断；未知名返回 'unknown'）。 */
export function audioTagKind(tags: AudioTagMap | null | undefined, tagOrPath: string): 'music' | 'effect' | 'random' | 'group' | 'ambient' | 'unknown' {
  if (!tags) return 'unknown'
  const key = tagOrPath.trim().toUpperCase()
  if (tags.music?.[key]) return 'music'
  if (tags.randomItems?.[key]?.length || tags.random?.[key]?.length) return 'random'
  if (tags.groups?.[key]?.length) return 'group'
  if (tags.ambient?.[key]) return 'ambient'
  if (tags.effects?.[key]) return 'effect'
  return 'unknown'
}

/**
 * 从地图 `[sound]` 标签列表里选出 BGM：取首个属于 MUSIC（audioTags.music 键）的标签。
 * 旧实现无条件 `playBgmTag(map.sounds[0])`：2,039 张有 [sound] 的图里只有 1,526 张首标签是 MUSIC
 * （其余 EFFECT 223 / GROUP 150 / RANDOM 135 / AMBIENT 2 / MISSING 3），≈25% 播不出或放成音效。
 * 无 MUSIC 标签（或标签表未加载）→ 返回 null（调用方跳过并告警一次）。
 */
export function pickBgmTagFromMapSounds(sounds: string[] | null | undefined, tags: AudioTagMap | null | undefined): string | null {
  if (!sounds || !tags) return null
  for (const raw of sounds) {
    const key = String(raw ?? '').trim().toUpperCase()
    if (!key) continue
    if (tags.music?.[key]) return key
    // t147：若首标签是 GROUP，展开其成员找首个 MUSIC（真实 audio.xml：64 组 0 个 MUSIC 成员 → 仍 null；
    // 规则为通用数据驱动，换 PVF 若 GROUP 含 MUSIC 即可取到。递归深度上限 8 防环；成员可先经 RANDOM 再找 MUSIC）。
    const fromGroup = pickMusicInGroup(tags, key, 0)
    if (fromGroup) return fromGroup
  }
  return null
}

/** t147：GROUP 类标签内找首个 MUSIC 标签（成员先按 RANDOM 展开为具体标签；深度上限 8 防环）。 */
function pickMusicInGroup(tags: AudioTagMap, key: string, depth: number): string | null {
  if (depth > 8) return null
  const items = tags.groups?.[key]
  if (!items || items.length === 0) return null
  for (const it of items) {
    const m = resolveAudioTagVariant(tags, it.tag)
    const mk = m.trim().toUpperCase()
    if (!mk) continue
    if (tags.music?.[mk]) return mk
    if (tags.groups?.[mk]?.length) {
      const nested = pickMusicInGroup(tags, mk, depth + 1)
      if (nested) return nested
    }
  }
  return null
}

/**
 * t147：GROUP 顺序播放计划（纯函数；rng 注入便于测试）。
 *
 * 真实 audio.xml 64 组 / 130 成员 / 44 组多成员：DELAY 单位为**秒**（0/0.1/0.2/0.3/0.5/0.65/0.7/1/2/3/4/5/6/7/9/10），
 * DELAY_RANGE 为随机抖动范围（秒）——每成员实际延迟 = max(0, DELAY + rng()×DELAY_RANGE) × 1000ms。
 * 语义 [推断/中]：DELAY 是「该成员相对整组起点的延迟」还是「相对上一成员的间隔」未证实（PC 消费点未静态定位，t132 §7）；
 * 本实现按**相对整组起点**（绝对偏移）计算（0 → 连续起播；G_LOWKICK 两成员 0/0 → 同时播）。
 * 成员若命中 RANDOM 组则先按 PROB 解析为具体标签（depth 0）；GROUP 成员自身递归展开为多成员（深度上限 8 防环，防止 GROUP 互引）。
 * 返回按延迟升序的 `{tag, delayMs}` 列表；未知组/空组返回 []。
 */
export function resolveGroupPlayback(
  tags: AudioTagMap | null | undefined,
  groupTag: string,
  rng: () => number = Math.random,
): Array<{ tag: string; delayMs: number }> {
  const out: Array<{ tag: string; delayMs: number }> = []
  if (!tags) return out
  const rootKey = groupTag.trim().toUpperCase()
  if (!rootKey || !tags.groups?.[rootKey]?.length) return out
  const walk = (key: string, baseMs: number, depth: number): void => {
    if (depth > 8) return
    const items = tags.groups?.[key]
    if (!items) return
    for (const it of items) {
      const d = Number.isFinite(it.delay) ? it.delay : 0
      const dr = Number.isFinite(it.delayRange) ? it.delayRange : 0
      const jitter = dr > 0 ? rng() * dr : 0
      const delayMs = Math.max(0, Math.round((baseMs / 1000 + d + jitter) * 1000))
      const raw = it.tag.trim()
      if (!raw) continue
      const k = raw.toUpperCase()
      if (tags.groups?.[k]?.length) {
        walk(k, delayMs, depth + 1)
        continue
      }
      const resolved = resolveAudioTagVariant(tags, raw, rng)
      if (!resolved) continue
      out.push({ tag: resolved, delayMs })
    }
  }
  walk(rootKey, 0, 0)
  out.sort((a, b) => a.delayMs - b.delayMs)
  return out
}
