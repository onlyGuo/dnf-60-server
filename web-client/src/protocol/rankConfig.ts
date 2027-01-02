// 1:49 SET_PLAY_RESULT 评分映射的版本配置层（t35 RV-05）。
//
// 数据来源（与服务端同源）：PVF `etc/ranksysteminfo.etc` 的 `[rank grade]` 段。
// 服务端 scripts-ch12/lib/settlement.js：
//   - RANK_CODES = [105, 95, 85, 70, 55, 45, 40, 35]（内部评分码）
//   - DEFAULT_RANK_GRADES = [99, 97, 95, 81, 76, 71, 66, 61]（A12 默认段位阈值，从高到低）
//   - loadRankConfig(): grades 不足 5 个时整表回退 DEFAULT_RANK_GRADES
//   - buildA12PlayResult(): total = clamp(rawScore,0,100) + timeBonus，从前往后取第一个 grades[i] <= total，
//     rankByte = grades[i]、rankCode = RANK_CODES[i]
//
// 这里把「表」与「映射」从 encode.ts 中分离出来，使其可由版本 profile / PVF 注入覆盖：
// 集成层（t20）启动或切换 PVF 后调用 setPlayResultRankConfig(parseA12RankConfig(text)) 即可；
// 表缺失、解析为空或不足 5 档时自动回退 A12 默认表（与服务端一致）。

/** 内部评分码（与服务端 RANK_CODES 一致，从高到低）。 */
export const A12_RANK_CODES: readonly number[] = [105, 95, 85, 70, 55, 45, 40, 35]

/** A12 默认 `[rank grade]` 段位分数阈值（从高到低）；仅作缺失表时的回退。 */
export const A12_DEFAULT_RANK_GRADES: readonly number[] = [99, 97, 95, 81, 76, 71, 66, 61]

/** 内部评分码 → A12 段位字节（0:34 rankByte）；30（F）→ 0。与服务端 CODE_TO_A12_GRADE 一致。 */
export const A12_CODE_TO_GRADE: Readonly<Record<number, number>> = {
  105: 99, 95: 97, 85: 95, 70: 81, 55: 76, 45: 71, 40: 66, 35: 61, 30: 0,
}

/** 解析后的 `etc/ranksysteminfo.etc` 配置（与服务端 loadRankConfig 返回形状一致）。 */
export interface A12RankConfig {
  /** `[rank grade]`：段位分数阈值（高→低，0..255）。 */
  grades: number[]
  /** `[dungeon clear time average]`：副本号 → [难度 0..4 的均值耗时 ms]（party===1 的行）。 */
  averages: Record<number, number[]>
  /** `[dungeon clear time reduction bonus]`：{ threshold(节省 ms), bonus(分) }。 */
  bonuses: Array<{ threshold: number; bonus: number }>
}

/** 有效（注入并校验后）的表；null 表示用 A12 默认表。 */
let overrideConfig: A12RankConfig | null = null

/**
 * 解析 `etc/ranksysteminfo.etc` 文本（与 settlement.loadRankConfig 同法：去 `//` 注释、按段解析）。
 * 不修改当前生效配置；由调用方决定是否 setPlayResultRankConfig。返回的 grades 可能不足 5 个（由 set 时回退）。
 */
export function parseA12RankConfig(text: string): A12RankConfig {
  const grades: number[] = []
  const averages: Record<number, number[]> = {}
  const bonuses: Array<{ threshold: number; bonus: number }> = []
  let section = ''
  for (const orig of String(text ?? '').split(/\r?\n/)) {
    const idx = orig.indexOf('//')
    const line = (idx >= 0 ? orig.slice(0, idx) : orig).trim()
    if (!line) continue
    if (line.charAt(0) === '[') {
      section = line.toLowerCase()
      continue
    }
    const parts = line.split(/\s+/)
    if (section === '[rank grade]') {
      for (const p of parts) {
        const g = parseInt(p, 10)
        if (Number.isFinite(g) && g >= 0 && g <= 255) grades.push(g)
      }
    } else if (section === '[dungeon clear time average]') {
      if (parts.length >= 7) {
        const id = parseInt(parts[0], 10)
        const party = parseInt(parts[1], 10)
        if (party === 1 && Number.isFinite(id)) {
          averages[id] = [
            parseInt(parts[2], 10) || 0,
            parseInt(parts[3], 10) || 0,
            parseInt(parts[4], 10) || 0,
            parseInt(parts[5], 10) || 0,
            parseInt(parts[6], 10) || 0,
          ]
        }
      }
    } else if (section === '[dungeon clear time reduction bonus]') {
      if (parts.length >= 2) {
        const threshold = parseInt(parts[0], 10)
        const bonus = parseInt(parts[1], 10)
        if (Number.isFinite(threshold) && Number.isFinite(bonus) && bonus >= 0 && bonus <= 255) {
          bonuses.push({ threshold, bonus })
        }
      }
    }
  }
  return { grades, averages, bonuses }
}

/** 有效段位表（至少 5 档，否则回退 A12 默认表）；返回副本，调用方不能改内部状态。 */
export function getPlayResultRankGrades(): number[] {
  const g = overrideConfig?.grades
  return (g && g.length >= 5 ? g : A12_DEFAULT_RANK_GRADES).slice()
}

/**
 * 注入版本配置（如从 PVF `etc/ranksysteminfo.etc` 解析所得）。传 null / undefined 或不足 5 档 → 回退 A12 默认表。
 * 仅影响 1:49 编码映射与 buildA12PlayResult 预览；服务端仍以自身 PVF 表为准。
 */
export function setPlayResultRankConfig(cfg: A12RankConfig | null | undefined): void {
  if (!cfg || !Array.isArray(cfg.grades) || cfg.grades.length < 5) {
    overrideConfig = null
    return
  }
  overrideConfig = {
    grades: cfg.grades.slice(),
    averages: { ...(cfg.averages || {}) },
    bonuses: (cfg.bonuses || []).map(b => ({ ...b })),
  }
}

/** 恢复 A12 默认表。 */
export function resetPlayResultRankConfig(): void {
  overrideConfig = null
}

/** 当前生效的完整配置（含 averages/bonuses；未注入时为空表）。 */
export function getPlayResultRankConfig(): A12RankConfig {
  if (overrideConfig) {
    return { grades: overrideConfig.grades.slice(), averages: { ...overrideConfig.averages }, bonuses: overrideConfig.bonuses.map(b => ({ ...b })) }
  }
  return { grades: A12_DEFAULT_RANK_GRADES.slice(), averages: {}, bonuses: [] }
}

/**
 * 与服务端 settlement.buildA12PlayResult 同构的计算：把 0..100 实时评分 + 耗时换算为 0:34 载荷字段与内部评分码。
 * 用于客户端预览 / 单测对拍（服务端仍为权威实现）。
 */
export function buildA12PlayResult(
  dungeonId: number,
  difficulty: number,
  rawScore: number,
  elapsedMs: number,
  cfg: A12RankConfig = getPlayResultRankConfig(),
): { rawScore: number; timeBonus: number; rankByte: number; rankCode: number; rankBonusIndex: number } {
  const effective = cfg.grades.length >= 5 ? cfg : { ...cfg, grades: A12_DEFAULT_RANK_GRADES.slice() }
  const s = Math.max(0, Math.min(100, rawScore | 0))
  const diff = Math.max(0, Math.min(4, difficulty | 0))
  const avgRow = effective.averages[dungeonId]
  const avg = avgRow ? (avgRow[diff] || 0) : 0
  let timeBonus = 0
  if (avg > 0 && elapsedMs > 0) {
    const saved = avg - elapsedMs
    for (const b of effective.bonuses) {
      if (b.threshold <= saved) timeBonus = b.bonus
    }
  }
  const total = s + timeBonus
  let rankByte = 0
  let rankCode = 30
  let rankBonusIndex = -1
  for (let i = 0; i < effective.grades.length; i++) {
    if (effective.grades[i] <= total) {
      rankByte = effective.grades[i]
      rankCode = i < A12_RANK_CODES.length ? A12_RANK_CODES[i] : 30
      if (i < 5) rankBonusIndex = 4 - i
      break
    }
  }
  return { rawScore: s, timeBonus, rankByte, rankCode, rankBonusIndex }
}
