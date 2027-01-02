// `.skl` 技能脚本字段解析（A12 实测 1,351 个；t2 §3 字段语义 + t5 fields-a12）。
// 解析：name/type/skill class/最大等级/需求等级/consume mp/cool time/casting time/start cool time/
//       maintain mp/durability decrease rate/static data（raw 数值）/level info（首值=列数，逐级一行）/
//       level property（表达式原文）/shake screen/command/command key explain/skill command advantage/
//       weapon effect type/auto cooltime apply/growtype maximum level/pre required skill/
//       [dungeon]/[pvp]/[death tower]/[warroom] 模式覆盖块。
// 未知字段汇总 unknownFields；非法数值记诊断，不抛异常。
import type { PvfDiagnostic } from './types.ts'
import {
  DiagnosticCollector,
  extractEnum,
  extractNumbers,
  firstKv,
  firstSec,
  parseNumberList,
  parsePvfScript,
  rawTexts,
  topKvs,
  topSecs,
  type PvfNode,
  type PvfSecNode,
} from './scriptParser.ts'

export interface SklModeData {
  consumeMp?: number[]
  coolTimeMs?: number[]
  castingTimeMs?: number[]
  startCoolTimeMs?: number[]
  staticData?: number[]
  levelInfoCols?: number
  levelInfoRows?: number[][]
  levelProperty?: string[]
  durabilityDecreaseRate?: number[]
  shakeIntensity?: number
  shakeMs?: number
}

export interface ParsedSkl {
  name?: string
  name2?: string
  type?: string
  skillClass?: number
  maxLevel?: number
  requiredLevel?: number
  requiredLevelRange?: number
  growtypeMaxLevel?: number[]
  consumeMp: number[]
  coolTimeMs: number[]
  castingTimeMs: number[]
  startCoolTimeMs: number[]
  maintainMp: number[]
  durabilityDecreaseRate: number[]
  staticData: number[]
  levelInfoCols: number
  levelInfoRows: number[][]
  levelProperty: string[]
  shakeIntensity: number
  shakeMs: number
  command?: string
  commandKeyExplain?: string
  skillCommandAdvantage?: { cooldownRaw: number; mpRaw: number }
  weaponEffectType?: string
  autoCooltimeApply?: number
  purchaseCost?: number[]
  modes: { dungeon?: SklModeData; pvp?: SklModeData; deathTower?: SklModeData; warroom?: SklModeData }
  unknownFields: string[]
  diagnostics: PvfDiagnostic[]
}

const KNOWN_KEYS = new Set<string>([
  'name', 'name2', 'type', 'skill class', 'maximum level', 'required level', 'required level range',
  'growtype maximum level', 'consume mp', 'maintain mp', 'cool time', 'casting time', 'start cool time',
  'durability decrease rate', 'static data', 'level info', 'level property', 'shake screen',
  'command', 'command key explain', 'skill command advantage', 'weapon effect type', 'auto cooltime apply',
  'purchase cost', 'special purchase cost', 'purchase gold', 'purchase gsp', 'pre required skill',
  'skill fitness growtype', 'skill fitness second growtype', 'second growtype maximum level',
  'second growtype fitness', 'growtype fitness', 'consume item', 'icon', 'explain', 'basic explain',
  'explain ex', 'basic explain ex', 'dungeon', 'pvp', 'death tower', 'warroom', 'feature skill index',
  'feature skill type', 'skill preloading image', 'skill under cooltime effect', 'skill under cooltime effect each',
  'special level up', 'command customizing', 'is linked blast', 'linked blast add point', 'linked blast dec point',
  'active seal enable', 'seal enable', 'league ban', 'limit count', 'auto limit count reduce',
  'child skill index', 'steel learning skill', 'assault', 'is linked', 'basic property', 'required guild level',
  'required guild level range', 'skill command', 'skill data up', 'growtype fitness raw',
])

function readNumberArray(items: PvfNode[], key: string): number[] | undefined {
  const kv = firstKv(items, key)
  if (kv) {
    const nums = parseNumberList(kv.v)
    return nums.length ? nums : extractNumbers(kv.v)
  }
  const sec = firstSec(items, key)
  if (sec) {
    const nums: number[] = []
    for (const line of rawTexts(sec)) nums.push(...extractNumbers(line))
    for (const k of topKvs(sec.items)) nums.push(...extractNumbers(k.v))
    return nums
  }
  return undefined
}

function readNumberArrayFromSec(sec: PvfSecNode): number[] {
  const nums: number[] = []
  for (const line of rawTexts(sec)) nums.push(...extractNumbers(line))
  for (const k of topKvs(sec.items)) nums.push(...extractNumbers(k.v))
  return nums
}

/** [level info] 首行整数为列数；A12 实测最大 37 列（skill/mage/summonsandorex.skl，3 行 ×37）。 */
export const LEVEL_INFO_MAX_COLS = 64

function readLevelInfo(sec: PvfSecNode | undefined): { cols: number; rows: number[][] } {
  if (!sec) return { cols: 0, rows: [] }
  const nums = readNumberArrayFromSec(sec)
  if (nums.length < 1) return { cols: 0, rows: [] }
  const cols = nums[0]
  // 数据驱动校验：列数需为整数且 1..64，且至少能切出 1 行完整数据（cols <= nums.length-1）
  if (!Number.isInteger(cols) || cols < 1 || cols > LEVEL_INFO_MAX_COLS || cols > nums.length - 1) return { cols: 0, rows: [] }
  const rows: number[][] = []
  for (let i = 1; i + cols <= nums.length; i += cols) rows.push(nums.slice(i, i + cols))
  return { cols, rows }
}

function readRawLines(sec: PvfSecNode | undefined): string[] {
  if (!sec) return []
  const out: string[] = []
  for (const line of rawTexts(sec)) out.push(line)
  return out
}

function readStaticData(items: PvfNode[]): number[] | undefined {
  if (!firstKv(items, 'static data') && !firstSec(items, 'static data')) return undefined
  const nums: number[] = []
  const kv = firstKv(items, 'static data')
  if (kv) nums.push(...extractNumbers(kv.v))
  const sec = firstSec(items, 'static data')
  if (sec) nums.push(...readNumberArrayFromSec(sec))
  return nums
}

function parseModeData(items: PvfNode[], diag: DiagnosticCollector, scope: string): SklModeData {
  const out: SklModeData = {}
  const mp = readNumberArray(items, 'consume mp')
  if (mp) out.consumeMp = mp
  const cd = readNumberArray(items, 'cool time')
  if (cd) out.coolTimeMs = cd
  const cast = readNumberArray(items, 'casting time')
  if (cast) out.castingTimeMs = cast
  const scd = readNumberArray(items, 'start cool time')
  if (scd) out.startCoolTimeMs = scd
  const sd = readStaticData(items)
  if (sd) out.staticData = sd
  const liSec = firstSec(items, 'level info')
  if (liSec) {
    const li = readLevelInfo(liSec)
    if (li.cols > 0) {
      out.levelInfoCols = li.cols
      out.levelInfoRows = li.rows
    } else {
      diag.warn('skl.badLevelInfo', `[${scope}] [level info] 首值不在 1..64 或为空（或列数大于可用数值数）`, 'level info', liSec.line)
    }
  }
  const lpSec = firstSec(items, 'level property')
  if (lpSec) out.levelProperty = readRawLines(lpSec)
  const ddr = readNumberArray(items, 'durability decrease rate')
  if (ddr) out.durabilityDecreaseRate = ddr
  const shake = readNumberArray(items, 'shake screen')
  if (shake && shake.length >= 2) {
    out.shakeIntensity = shake[0]
    out.shakeMs = shake[1]
  }
  return out
}

/** 解析 `.skl` 脚本文本。 */
export function parseSklScript(text: string, path = 'script.skl'): ParsedSkl {
  const diag = new DiagnosticCollector()
  const doc = parsePvfScript(text)
  for (const d of doc.diagnostics) diag.add(d)
  const items = doc.items
  const unknownFields = new Set<string>()

  for (const it of items) {
    if (!KNOWN_KEYS.has(it.k)) unknownFields.add(it.k)
  }

  const name = firstKv(items, 'name')?.v
  const name2 = firstKv(items, 'name2')?.v
  const typeRaw = firstKv(items, 'type')?.v
  const type = typeRaw ? (extractEnum(typeRaw) ?? typeRaw.toLowerCase()) : undefined
  const skillClass = firstKv(items, 'skill class') ? parseNumberList(firstKv(items, 'skill class')!.v)[0] : undefined
  const maxLevel = firstKv(items, 'maximum level') ? parseNumberList(firstKv(items, 'maximum level')!.v)[0] : undefined
  const requiredLevel = firstKv(items, 'required level') ? parseNumberList(firstKv(items, 'required level')!.v)[0] : undefined
  const requiredLevelRange = firstKv(items, 'required level range') ? parseNumberList(firstKv(items, 'required level range')!.v)[0] : undefined
  const growtypeMaxLevel = readNumberArray(items, 'growtype maximum level')
  const consumeMp = readNumberArray(items, 'consume mp') ?? []
  const coolTimeMs = readNumberArray(items, 'cool time') ?? []
  const castingTimeMs = readNumberArray(items, 'casting time') ?? []
  const startCoolTimeMs = readNumberArray(items, 'start cool time') ?? []
  const maintainMp = readNumberArray(items, 'maintain mp') ?? []
  const durabilityDecreaseRate = readNumberArray(items, 'durability decrease rate') ?? []
  const staticData = readStaticData(items) ?? []

  const liSec = firstSec(items, 'level info')
  const li = readLevelInfo(liSec)
  if (liSec && li.cols === 0) diag.warn('skl.badLevelInfo', `[${path}] [level info] 首值不在 1..64 或为空（或列数大于可用数值数）`, 'level info', liSec.line)
  const levelProperty = readRawLines(firstSec(items, 'level property'))
  const shake = readNumberArray(items, 'shake screen')
  const shakeIntensity = shake && shake.length >= 1 ? shake[0] : 0
  const shakeMs = shake && shake.length >= 2 ? shake[1] : 0

  let command: string | undefined
  const cmdSec = firstSec(items, 'command')
  if (cmdSec) command = rawTexts(cmdSec).join(' ').trim() || undefined
  const cmdKv = firstKv(items, 'command key explain')
  const commandKeyExplain = cmdKv ? cmdKv.v.trim() : undefined

  let skillCommandAdvantage: ParsedSkl['skillCommandAdvantage']
  const adv = readNumberArray(items, 'skill command advantage')
  if (adv && adv.length >= 2) skillCommandAdvantage = { cooldownRaw: adv[0], mpRaw: adv[1] }

  const weRaw = firstKv(items, 'weapon effect type')?.v
  const weaponEffectType = weRaw ? (extractEnum(weRaw) ?? weRaw.toLowerCase()) : undefined
  const autoNums = readNumberArray(items, 'auto cooltime apply')
  const autoCooltimeApply = autoNums && autoNums.length ? autoNums[0] : undefined
  const purchaseCost = readNumberArray(items, 'purchase cost')
  const specialPurchase = readNumberArray(items, 'special purchase cost')

  const modes: ParsedSkl['modes'] = {}
  const dungeonSec = firstSec(items, 'dungeon')
  if (dungeonSec) modes.dungeon = parseModeData(dungeonSec.items, diag, `${path}#dungeon`)
  const pvpSec = firstSec(items, 'pvp')
  if (pvpSec) modes.pvp = parseModeData(pvpSec.items, diag, `${path}#pvp`)
  const dtSec = firstSec(items, 'death tower')
  if (dtSec) modes.deathTower = parseModeData(dtSec.items, diag, `${path}#death tower`)
  const wrSec = firstSec(items, 'warroom')
  if (wrSec) modes.warroom = parseModeData(wrSec.items, diag, `${path}#warroom`)

  if (unknownFields.size > 0) {
    diag.info('skl.unknownFields', `[${path}] 未消费字段: ${Array.from(unknownFields).sort().join(', ')}`, 'unknown')
  }

  return {
    name,
    name2,
    type,
    skillClass,
    maxLevel,
    requiredLevel,
    requiredLevelRange,
    growtypeMaxLevel,
    consumeMp,
    coolTimeMs,
    castingTimeMs,
    startCoolTimeMs,
    maintainMp,
    durabilityDecreaseRate,
    staticData,
    levelInfoCols: li.cols,
    levelInfoRows: li.rows,
    levelProperty,
    shakeIntensity,
    shakeMs,
    command,
    commandKeyExplain,
    skillCommandAdvantage,
    weaponEffectType,
    autoCooltimeApply,
    purchaseCost: purchaseCost ?? specialPurchase,
    modes,
    unknownFields: Array.from(unknownFields).sort(),
    diagnostics: diag.items,
  }
}
