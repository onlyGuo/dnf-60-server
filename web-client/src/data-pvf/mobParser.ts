// `.mob` 怪物脚本字段解析（A12 实测 1,135 个；t3 §3.1/§4 字段语义 + t5 fields-a12）。
// 解析：name/width/depth/floating height/weight/hit recovery/move speed/attack speed/cast speed/
//       attack delay/sight/vision/warlike/think term/destination change term/keep distance*/
//       intelligence/level 区间/cooltime 块/attack info/attack motion/ai pattern/ability category/
//       category/face image/各 motion 路径。
// 未知子键汇总进 unknownFields（不抛异常）；数值非法记为诊断。
import type { PvfDiagnostic } from './types.ts'
import {
  DiagnosticCollector,
  extractBacktickStrings,
  extractEnum,
  extractNumbers,
  firstKv,
  firstSec,
  parseNumberList,
  parsePvfScript,
  rawTexts,
  stripEnumBrackets,
  topKvs,
  topSecs,
  unquoteValue,
  type PvfNode,
  type PvfSecNode,
} from './scriptParser.ts'

export interface ParcelMobNumPair {
  min: number
  max: number
}

export interface ParsedMob {
  name?: string
  width?: number
  depth?: number
  floatingHeight?: number
  weight?: number
  hitRecovery?: number
  moveSpeed?: number
  moveSpeedMax?: number
  attackSpeed?: number
  attackSpeedMax?: number
  castSpeed?: number
  attackDelayMs?: number
  sight?: number
  vision?: number
  warlike?: number
  thinkTermMs?: number
  destinationChangeTermMs?: number
  keepDistanceWithTarget?: number
  keepRangeDistanceWithTarget?: number[]
  intelligence?: number[]
  levelMin?: number
  levelMax?: number
  cooltimeMs: number[]
  attackInfoPaths: string[]
  attackMotionPaths: string[]
  aiPattern?: Record<string, string[]>
  abilityCategory: Array<{ ability: string; value: number }>
  hpMaxMultiplier?: number
  category: string[]
  faceImage?: { img: string; frame: number }
  isRanged: boolean
  /** t137：`.mob` 五类音效标签（原样字符串：EFFECT/RANDOM 标签名；t132 §2.3 字段名直读 [推断/中]）。
   *  触发点（受击/死亡/攻击发起/出现/环境）语义精确时机为 [待证]，本轮在引擎中按状态机事件接入并如实标 provisional。 */
  damageSound?: string
  dieSound?: string
  appearSound?: string
  ambientSound?: string
  attackSound?: string
  motions: {
    waiting?: string
    move?: string
    damage1?: string
    damage2?: string
    down?: string
    overturn?: string
    attack: string[]
  }
  /**
   * t101（t94/R1）：`.mob` 的 `* action` 字段（`.act` 动作脚本路径，相对 `.mob` 所在目录）。
   * 旧式 motion-only 怪（goblin 等）只有 `motions`；新式 action-only 怪（587/1134，无有效 `* motion`）只有 `actions`。
   * `[attack action]` 为块列表（多动作，与 `[attack info]`/`[cooltime]` 对齐；botticelli 24 项、chiefmong 3 项、foreman 2 项）。
   */
  actions: {
    waiting?: string
    move?: string
    damage1?: string
    damage2?: string
    down?: string
    overturn?: string
    sit?: string
    proc?: string
    attack: string[]
    etc: string[]
  }
  unknownFields: string[]
  diagnostics: PvfDiagnostic[]
}

const KNOWN_KEYS = new Set<string>([
  'name', 'width', 'floating height', 'weight', 'hit recovery', 'move speed', 'attack speed', 'cast speed',
  'attack delay', 'sight', 'vision', 'warlike', 'think term', 'destination change term',
  'keep distance with target', 'keep range distance with target', 'intelligence', 'level',
  'cooltime', 'attack info', 'attack motion', 'ai pattern', 'ability category', 'category',
  'face image', 'waiting motion', 'move motion', 'damage motion 1', 'damage motion 2', 'down motion',
  'overturn motion', 'attack kind', 'pvp', 'item', 'common champion drop item', 'super champion drop item',
  // t101（t94/R1）：新式 action 动作脚本字段（.act 路径；旧式 motion 怪无这些键）
  'waiting action', 'move action', 'damage action 1', 'damage action 2', 'down action', 'overturn action',
  'sit action', 'proc action', 'attack action', 'etc action',
  'independent drop', 'death tower item', 'speech on situation', 'equipment', 'jump motion', 'jump speed',
  'jump power', 'die effect', 'die sound', 'appear sound', 'ambient sound', 'attack sound', 'damage sound',
  'explain', 'detail', 'title', 'subtitle', 'monster title', 'drop item offset', 'width', 'depth',
])

function numPair(v: string): { a?: number; b?: number } {
  const nums = parseNumberList(v)
  return { a: nums[0], b: nums[1] }
}

function oneNumber(items: PvfNode[], key: string, diag: DiagnosticCollector): number | undefined {
  const kv = firstKv(items, key)
  if (!kv) return undefined
  const nums = parseNumberList(kv.v)
  if (nums.length === 0) {
    diag.warn('mob.badNumber', `[${key}] 值不是数字: ${kv.v}`, key, kv.line)
    return undefined
  }
  return nums[0]
}

function parseAiPattern(sec: PvfSecNode): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const sub of topSecs(sec.items)) {
    const paths = extractBacktickStrings(rawTexts(sub).join(' ') + ' ' + topKvs(sub.items).map((k) => k.v).join(' '), /\.ai$/i)
    if (paths.length) out[sub.k] = paths
  }
  for (const kv of topKvs(sec.items)) {
    const paths = extractBacktickStrings(kv.v, /\.ai$/i)
    if (paths.length) out[kv.k] = paths
  }
  return out
}

function parseCategory(sec: PvfSecNode): string[] {
  const out: string[] = []
  for (const line of rawTexts(sec)) {
    for (const m of line.matchAll(/`([^`]*)`/g)) out.push(stripEnumBrackets(m[1]))
  }
  for (const kv of topKvs(sec.items)) {
    const e = extractEnum(kv.v)
    if (e) out.push(e)
  }
  return out
}

/** 解析 `.mob` 脚本文本。 */
export function parseMobScript(text: string, path = 'script.mob'): ParsedMob {
  const diag = new DiagnosticCollector()
  const doc = parsePvfScript(text)
  for (const d of doc.diagnostics) diag.add(d)

  let name: string | undefined
  let width: number | undefined
  let depth: number | undefined
  let floatingHeight: number | undefined
  let weight: number | undefined
  let hitRecovery: number | undefined
  let moveSpeed: number | undefined
  let moveSpeedMax: number | undefined
  let attackSpeed: number | undefined
  let attackSpeedMax: number | undefined
  let castSpeed: number | undefined
  let attackDelayMs: number | undefined
  let sight: number | undefined
  let vision: number | undefined
  let warlike: number | undefined
  let thinkTermMs: number | undefined
  let destinationChangeTermMs: number | undefined
  let keepDistanceWithTarget: number | undefined
  let keepRangeDistanceWithTarget: number[] | undefined
  let intelligence: number[] | undefined
  let levelMin: number | undefined
  let levelMax: number | undefined
  const cooltimeMs: number[] = []
  const attackInfoPaths: string[] = []
  const attackMotionPaths: string[] = []
  let aiPattern: Record<string, string[]> | undefined
  const abilityCategory: Array<{ ability: string; value: number }> = []
  let hpMaxMultiplier: number | undefined
  const category: string[] = []
  let faceImage: { img: string; frame: number } | undefined
  let isRanged = false
  let damageSound: string | undefined
  let dieSound: string | undefined
  let appearSound: string | undefined
  let ambientSound: string | undefined
  let attackSound: string | undefined
  const motions: ParsedMob['motions'] = { attack: [] }
  const actions: ParsedMob['actions'] = { attack: [], etc: [] }
  const unknownFields = new Set<string>()

  for (const kv of topKvs(doc.items)) {
    if (!KNOWN_KEYS.has(kv.k)) unknownFields.add(kv.k)
    switch (kv.k) {
      case 'name': {
        const raw = kv.v.trim()
        // 字符串链接 <n::key> 保留原文；上层经 readPvfText(resolveLinks) 已解析
        name = unquoteValue(raw)
        break
      }
      case 'width': {
        const p = numPair(kv.v)
        width = p.a
        if (p.b !== undefined) depth = p.b
        break
      }
      case 'floating height': {
        const n = parseNumberList(kv.v)[0]
        if (n !== undefined) floatingHeight = n
        break
      }
      case 'weight': {
        const n = parseNumberList(kv.v)[0]
        if (n !== undefined) weight = n
        break
      }
      case 'hit recovery': {
        const n = parseNumberList(kv.v)[0]
        if (n !== undefined) hitRecovery = n
        break
      }
      case 'move speed': {
        const p = numPair(kv.v)
        moveSpeed = p.a
        moveSpeedMax = p.b
        break
      }
      case 'attack speed': {
        const p = numPair(kv.v)
        attackSpeed = p.a
        attackSpeedMax = p.b
        break
      }
      case 'cast speed': {
        castSpeed = parseNumberList(kv.v)[0]
        break
      }
      case 'attack delay': {
        const n = parseNumberList(kv.v)[0]
        if (n !== undefined) attackDelayMs = n
        break
      }
      case 'sight': {
        const n = parseNumberList(kv.v)[0]
        if (n !== undefined) sight = n
        break
      }
      case 'vision': {
        const n = parseNumberList(kv.v)[0]
        if (n !== undefined) vision = n
        break
      }
      case 'warlike': {
        const n = parseNumberList(kv.v)[0]
        if (n !== undefined) warlike = n
        break
      }
      case 'think term': {
        const n = parseNumberList(kv.v)[0]
        if (n !== undefined) thinkTermMs = n
        break
      }
      case 'destination change term': {
        const n = parseNumberList(kv.v)[0]
        if (n !== undefined) destinationChangeTermMs = n
        break
      }
      case 'keep distance with target': {
        const n = parseNumberList(kv.v)[0]
        if (n !== undefined) keepDistanceWithTarget = n
        break
      }
      case 'keep range distance with target': {
        const nums = parseNumberList(kv.v)
        if (nums.length) keepRangeDistanceWithTarget = nums
        break
      }
      case 'intelligence': {
        const nums = parseNumberList(kv.v)
        if (nums.length) intelligence = nums
        break
      }
      case 'level': {
        const nums = parseNumberList(kv.v)
        if (nums.length) {
          levelMin = nums[0]
          levelMax = nums[nums.length - 1]
        }
        break
      }
      case 'face image': {
        const m = /`([^`]+)`\s*(\d+)/.exec(kv.v)
        if (m) faceImage = { img: m[1].trim(), frame: parseInt(m[2], 10) }
        break
      }
      case 'waiting motion':
        motions.waiting = unquoteValue(kv.v)
        break
      case 'move motion':
        motions.move = unquoteValue(kv.v)
        break
      case 'damage motion 1':
        motions.damage1 = unquoteValue(kv.v)
        break
      case 'damage motion 2':
        motions.damage2 = unquoteValue(kv.v)
        break
      case 'down motion':
        motions.down = unquoteValue(kv.v)
        break
      case 'overturn motion':
        motions.overturn = unquoteValue(kv.v)
        break
      // t101（t94/R1）：`* action` 行键值（.act 相对路径；值用反引号包裹，空反引号 → 空串）
      case 'waiting action':
        actions.waiting = unquoteValue(kv.v)
        break
      case 'move action':
        actions.move = unquoteValue(kv.v)
        break
      case 'damage action 1':
        actions.damage1 = unquoteValue(kv.v)
        break
      case 'damage action 2':
        actions.damage2 = unquoteValue(kv.v)
        break
      case 'down action':
        actions.down = unquoteValue(kv.v)
        break
      case 'overturn action':
        actions.overturn = unquoteValue(kv.v)
        break
      case 'sit action':
        actions.sit = unquoteValue(kv.v)
        break
      case 'proc action':
        actions.proc = unquoteValue(kv.v)
        break
      case 'attack kind':
        if (kv.v.toLowerCase().includes('range combat')) isRanged = true
        break
      // t137：五类音效（真实 `.mob` 写法 `[damage sound] \`R_GOBLIN_DMG\``；注释掉的键不进入 topKvs）
      case 'damage sound':
        damageSound = unquoteValue(kv.v) || undefined
        break
      case 'die sound':
        dieSound = unquoteValue(kv.v) || undefined
        break
      case 'appear sound':
        appearSound = unquoteValue(kv.v) || undefined
        break
      case 'ambient sound':
        ambientSound = unquoteValue(kv.v) || undefined
        break
      case 'attack sound':
        attackSound = unquoteValue(kv.v) || undefined
        break
      default:
        break
    }
  }

  for (const sec of topSecs(doc.items)) {
    if (!KNOWN_KEYS.has(sec.k)) unknownFields.add(sec.k)
    switch (sec.k) {
      case 'cooltime': {
        for (const line of rawTexts(sec)) {
          for (const n of extractNumbers(line)) cooltimeMs.push(n)
        }
        break
      }
      case 'attack info': {
        const paths = extractBacktickStrings(rawTexts(sec).join(' ') + ' ' + topKvs(sec.items).map((k) => k.v).join(' '), /\.atk$/i)
        for (const p of paths) attackInfoPaths.push(p)
        break
      }
      case 'attack motion': {
        const paths = extractBacktickStrings(rawTexts(sec).join(' ') + ' ' + topKvs(sec.items).map((k) => k.v).join(' '), /\.ani$/i)
        for (const p of paths) attackMotionPaths.push(p)
        break
      }
      // t101（t94/R1）：[attack action] 块（多行 `.act` 列表，按顺序保留供 attack 回填与 t102 冷却索引）；
      // [etc action] 块（chiefmong 等：额外动作列表，原样保留不参与 anis 回填）。
      case 'attack action': {
        const paths = extractBacktickStrings(rawTexts(sec).join(' ') + ' ' + topKvs(sec.items).map((k) => k.v).join(' '), /\.act$/i)
        for (const p of paths) actions.attack.push(p)
        break
      }
      case 'etc action': {
        const paths = extractBacktickStrings(rawTexts(sec).join(' ') + ' ' + topKvs(sec.items).map((k) => k.v).join(' '), /\.act$/i)
        for (const p of paths) actions.etc.push(p)
        break
      }
      case 'ai pattern':
        aiPattern = parseAiPattern(sec)
        break
      case 'ability category': {
        for (const line of rawTexts(sec)) {
          // 形如 `[HP MAX]` `*` 80
          const m = /`\[([^\]]+)\]`\s*`\*`\s*([+-]?\d+(?:\.\d+)?)/i.exec(line)
          if (m) {
            const ability = m[1].trim().toLowerCase()
            const value = Number(m[2])
            abilityCategory.push({ ability, value })
            if (ability === 'hp max') hpMaxMultiplier = value
          } else if (/hp max/i.test(line)) {
            const n = extractNumbers(line)[0]
            if (n !== undefined) hpMaxMultiplier = n
          }
        }
        break
      }
      case 'category':
        category.push(...parseCategory(sec))
        break
      default:
        break
    }
  }

  // 兼容旧 pvfCatalog 的 `low.includes('range combat')` 判定（整文件扫描）
  if (!isRanged && /range combat/i.test(text)) isRanged = true

  if (unknownFields.size > 0) {
    diag.info('mob.unknownFields', `[${path}] 未消费字段: ${Array.from(unknownFields).sort().join(', ')}`, 'unknown')
  }

  return {
    name,
    width,
    depth,
    floatingHeight,
    weight,
    hitRecovery,
    moveSpeed,
    moveSpeedMax,
    attackSpeed,
    attackSpeedMax,
    castSpeed,
    attackDelayMs,
    sight,
    vision,
    warlike,
    thinkTermMs,
    destinationChangeTermMs,
    keepDistanceWithTarget,
    keepRangeDistanceWithTarget,
    intelligence,
    levelMin,
    levelMax,
    cooltimeMs,
    attackInfoPaths,
    attackMotionPaths,
    aiPattern,
    abilityCategory,
    hpMaxMultiplier,
    category,
    faceImage,
    isRanged,
    damageSound,
    dieSound,
    appearSound,
    ambientSound,
    attackSound,
    motions,
    actions,
    unknownFields: Array.from(unknownFields).sort(),
    diagnostics: diag.items,
  }
}
