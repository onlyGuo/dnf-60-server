// `.chr` 角色脚本字段解析（A12 实测 9 个文件；t5 fields-a12 字段表 + t2 sub_ADA240 消费语义）。
// 解析：job / growtype name / initial value 17 子键 / growtype N 与 awakening N 块 / weapon hit info /
// weapon skill info / attack info 路径 / motion 路径 / module damage rate / skill 对。
// 未知子键与非法数值只记录诊断，不抛异常。
import type { PvfDiagnostic } from './types.ts'
import {
  DiagnosticCollector,
  extractBacktickStrings,
  extractEnum,
  extractNumbers,
  firstKv,
  parseFirstNumber,
  parseNumberList,
  parsePvfScript,
  topKvs,
  topSecs,
  unquoteValue,
  type PvfNode,
  type PvfSecNode,
} from './scriptParser.ts'

export interface ChrInitialValues {
  hpMax?: number
  mpMax?: number
  physicalAttack?: number
  physicalDefense?: number
  magicalAttack?: number
  magicalDefense?: number
  inventoryLimit?: number
  mpRegenSpeed?: number
  moveSpeed?: number
  attackSpeed?: number
  castSpeed?: number
  hitRecovery?: number
  jumpPower?: number
  weight?: number
  jumpSpeed?: number
  darkResistance?: number
  lightResistance?: number
  /** 未在已知子键表中的初始值子键（键→数值），便于换 PVF 时诊断。 */
  extras: Record<string, number>
}

/** `[weapon hit info]` 一行：命中类型 + 血效 + 4 数值（t2 §2.4：数值1 硬直基准、数值2 武器伤害倍率）。 */
export interface ChrWeaponHitInfoRow {
  hitKind?: string
  blood?: boolean
  values: number[]
}

/** `[weapon skill info]` 一行：物理 MP、物理冷却、魔法 MP、魔法冷却（t2 §2.4）。 */
export interface ChrWeaponSkillInfoRow {
  physicalMp: number
  physicalCooldown: number
  magicalMp: number
  magicalCooldown: number
}

export interface ChrGrowBlock {
  growType: number
  initialValues?: ChrInitialValues
  awakeningNames?: string[]
  skills?: Array<{ skillId: number; level: number }>
  moduleDamageRate?: number[]
}

export interface ParsedChr {
  job?: string
  width?: number
  depth?: number
  growTypeNames: string[]
  initialValues: ChrInitialValues
  weaponHitInfo: ChrWeaponHitInfoRow[]
  weaponSkillInfo: ChrWeaponSkillInfoRow[]
  /**
   * t147：`.chr [weapon wav]` 块（真实 A12：8 个 `.chr` 共 48 块 = 每文件 6 块；30 非空、90 标签）。
   * 每块一组音效标签，按文件内出现顺序保留（含空块，索引与 `.chr` 的武器顺序对齐；`weaponHitInfo` 行按同序）。
   * 标签含义按块内顺序：4 个 = 挥砍 A、挥砍 B、命中 A_HIT、命中 B_HIT；2 个 = 挥砍、命中（法师/圣职/盗贼）。
   * 块头注释（韩文武器名）已被 `parsePvfScript` 的注释剥离去掉，映射由 `weaponAudioTags.ts` 的显式表完成。
   */
  weaponWav: string[][]
  attackInfo: string[]
  jumpAttackInfo?: string
  dashAttackInfo?: string
  etcAttackInfo: string[]
  motions: Record<string, string[]>
  /**
   * t103（t96 §2.1）：`[getitem motion]` 首个路径原文（相对 `.chr` 目录；如 `Animation/GetItem.ani` / `ATAnimation/GetItem.ani`；
   * A12 无 `pickup` 动作——通用拾取动作即此键 → `GetItem.ani` 150/200ms 非循环）。缺失 undefined。
   */
  getitemMotion?: string
  moduleDamageRate: number[]
  growBlocks: ChrGrowBlock[]
  diagnostics: PvfDiagnostic[]
}

const INITIAL_KEY_MAP: Record<string, keyof ChrInitialValues> = {
  'hp max': 'hpMax',
  'mp max': 'mpMax',
  'physical attack': 'physicalAttack',
  'physical defense': 'physicalDefense',
  'magical attack': 'magicalAttack',
  'magical defense': 'magicalDefense',
  'inventory limit': 'inventoryLimit',
  'mp regen speed': 'mpRegenSpeed',
  'move speed': 'moveSpeed',
  'attack speed': 'attackSpeed',
  'cast speed': 'castSpeed',
  'hit recovery': 'hitRecovery',
  'jump power': 'jumpPower',
  weight: 'weight',
  'jump speed': 'jumpSpeed',
  'dark resistance': 'darkResistance',
  'light resistance': 'lightResistance',
}

function emptyInitialValues(): ChrInitialValues {
  return { extras: {} }
}

function parseInitialBlock(sec: PvfSecNode, diag: DiagnosticCollector, prefix: string): ChrInitialValues {
  const out = emptyInitialValues()
  for (const kv of topKvs(sec.items)) {
    const n = parseFirstNumber(kv.v)
    if (n === undefined) {
      diag.warn('chr.badNumber', `[${prefix}] [${kv.k}] 值不是数字: ${kv.v}`, kv.k, kv.line)
      continue
    }
    const mapped = INITIAL_KEY_MAP[kv.k]
    if (mapped) {
      ;(out as unknown as Record<string, number>)[mapped] = n
    } else {
      out.extras[kv.k] = n
      diag.info('chr.initialUnknownKey', `[${prefix}] 未知 initial value 子键 [${kv.k}]`, kv.k, kv.line)
    }
  }
  return out
}

function parseWeaponHitInfo(sec: PvfSecNode, diag: DiagnosticCollector): ChrWeaponHitInfoRow[] {
  const rows: ChrWeaponHitInfoRow[] = []
  for (const r of sec.raw) {
    const enums = Array.from(r.text.matchAll(/`([^`]*)`/g)).map((m) => m[1].trim().toLowerCase())
    const numbers = extractNumbers(r.text.replace(/`[^`]*`/g, ' '))
    const row: ChrWeaponHitInfoRow = { values: numbers }
    for (const e of enums) {
      if (e === 'blood') row.blood = true
      else if (e === 'no blood') row.blood = false
      else if (!row.hitKind) row.hitKind = e
    }
    if (numbers.length < 4) diag.warn('chr.weaponHitInfoShort', `[weapon hit info] 行数值不足: ${r.text}`, 'weapon hit info', r.line)
    rows.push(row)
  }
  return rows
}

function parseWeaponSkillInfo(sec: PvfSecNode, diag: DiagnosticCollector): ChrWeaponSkillInfoRow[] {
  const rows: ChrWeaponSkillInfoRow[] = []
  for (const r of sec.raw) {
    const nums = parseNumberList(r.text)
    if (nums.length < 4) {
      diag.warn('chr.weaponSkillInfoShort', `[weapon skill info] 行数值不足: ${r.text}`, 'weapon skill info', r.line)
      continue
    }
    rows.push({ physicalMp: nums[0], physicalCooldown: nums[1], magicalMp: nums[2], magicalCooldown: nums[3] })
  }
  return rows
}

function parseSkillPairs(sec: PvfSecNode): Array<{ skillId: number; level: number }> {
  const out: Array<{ skillId: number; level: number }> = []
  for (const r of sec.raw) {
    const nums = extractNumbers(r.text)
    for (let i = 0; i + 1 < nums.length; i += 2) {
      if (nums[i] > 0) out.push({ skillId: nums[i], level: nums[i + 1] })
    }
  }
  for (const kv of topKvs(sec.items)) {
    const nums = extractNumbers(kv.v)
    for (let i = 0; i + 1 < nums.length; i += 2) {
      if (nums[i] > 0) out.push({ skillId: nums[i], level: nums[i + 1] })
    }
  }
  return out
}

/** 解析 `.chr` 脚本文本。 */
export function parseChrScript(text: string, path = 'script.chr'): ParsedChr {
  const diag = new DiagnosticCollector()
  const doc = parsePvfScript(text)
  for (const d of doc.diagnostics) diag.add(d)

  let job: string | undefined
  let width: number | undefined
  let depth: number | undefined
  const growTypeNames: string[] = []
  let initialValues = emptyInitialValues()
  const weaponHitInfo: ChrWeaponHitInfoRow[] = []
  const weaponSkillInfo: ChrWeaponSkillInfoRow[] = []
  const weaponWav: string[][] = []
  const attackInfo: string[] = []
  let jumpAttackInfo: string | undefined
  let dashAttackInfo: string | undefined
  const etcAttackInfo: string[] = []
  const motions: Record<string, string[]> = {}
  let moduleDamageRate: number[] = []
  const growBlocks: ChrGrowBlock[] = []

  const en = (v: string): string | undefined => extractEnum(v)

  for (const kv of topKvs(doc.items)) {
    switch (kv.k) {
      case 'job': {
        job = en(kv.v)
        break
      }
      case 'growtype name': {
        // 两种形态：<0::key> 引用列表 或 反引号直写名；统一保留原文 token（引用保留 <n::k> 以便上层做字符串表解析）
        for (const tok of kv.v.split(/\s+/)) {
          const t = tok.trim()
          if (t) growTypeNames.push(t)
        }
        break
      }
      case 'width': {
        const nums = parseNumberList(kv.v)
        if (nums.length >= 1) width = nums[0]
        if (nums.length >= 2) depth = nums[1]
        break
      }
      case 'module damage rate': {
        moduleDamageRate = extractNumbers(kv.v)
        break
      }
      case 'attack info': {
        attackInfo.push(...extractBacktickStrings(kv.v, /\.atk$/i))
        break
      }
      case 'jumpattack info': {
        jumpAttackInfo = extractBacktickStrings(kv.v, /\.atk$/i)[0] ?? unquoteValue(kv.v)
        break
      }
      case 'dashattack info': {
        dashAttackInfo = extractBacktickStrings(kv.v, /\.atk$/i)[0] ?? unquoteValue(kv.v)
        break
      }
      default: {
        if (kv.k.endsWith(' motion') || kv.k.endsWith(' action')) {
          const ps = extractBacktickStrings(kv.v, /\.(ani|atk)$/i)
          if (ps.length) {
            if (!motions[kv.k]) motions[kv.k] = []
            for (const p of ps) if (!motions[kv.k].includes(p)) motions[kv.k].push(p)
          }
        }
        break
      }
    }
  }

  for (const sec of topSecs(doc.items)) {
    switch (sec.k) {
      case 'initial value': {
        initialValues = parseInitialBlock(sec, diag, path)
        break
      }
      case 'weapon hit info':
        weaponHitInfo.push(...parseWeaponHitInfo(sec, diag))
        break
      case 'weapon skill info':
        weaponSkillInfo.push(...parseWeaponSkillInfo(sec, diag))
        break
      case 'weapon wav': {
        // t147：每个 [weapon wav] 块是一组反引号标签（一行一个）；空块也占位，保持块序与武器顺序对齐。
        const tags: string[] = []
        for (const r of sec.raw) {
          for (const t of extractBacktickStrings(r.text)) {
            if (!tags.includes(t)) tags.push(t)
          }
        }
        weaponWav.push(tags)
        break
      }
      case 'attack info':
        attackInfo.push(...extractBacktickStrings(sec.raw.map((r) => r.text).join(' '), /\.atk$/i))
        break
      case 'etc attack info':
        etcAttackInfo.push(...extractBacktickStrings(sec.raw.map((r) => r.text).join(' '), /\.atk$/i))
        break
      case 'jumpattack info': {
        const p = extractBacktickStrings(sec.raw.map((r) => r.text).join(' '), /\.atk$/i)[0]
        if (p) jumpAttackInfo = p
        break
      }
      case 'dashattack info': {
        const p = extractBacktickStrings(sec.raw.map((r) => r.text).join(' '), /\.atk$/i)[0]
        if (p) dashAttackInfo = p
        break
      }
      case 'attack motion':
      case 'etc motion':
      case 'ghost motion':
      case 'awakening skill': {
        const paths = extractBacktickStrings(sec.raw.map((r) => r.text).join(' '), /\.(ani|atk)$/i)
        if (paths.length) motions[sec.k] = paths
        break
      }
      default: {
        const gm = /^growtype (\d+)$/.exec(sec.k)
        if (gm) {
          const gt = parseInt(gm[1], 10)
          const block: ChrGrowBlock = { growType: gt }
          const iv = topSecs(sec.items, 'initial value')[0]
          if (iv) block.initialValues = parseInitialBlock(iv, diag, `${path}#growtype ${gt}`)
          for (const a of topSecs(sec.items, 'awakening name')) {
            const toks = a.items.filter((x): x is { t: 'kv'; k: string; v: string; line: number } => x.t === 'kv')
            if (toks.length) block.awakeningNames = toks.map((x) => x.v.trim())
          }
          for (const aw of topSecs(sec.items, 'awakening name')) void aw
          const sk = topSecs(sec.items, 'skill')[0]
          if (sk) block.skills = parseSkillPairs(sk)
          const mdr = topKvs(sec.items, 'module damage rate')[0]
          if (mdr) block.moduleDamageRate = extractNumbers(mdr.v)
          growBlocks.push(block)
          break
        }
        const am = /^awakening (\d+)$/.exec(sec.k)
        if (am) {
          const gt = parseInt(am[1], 10)
          let block = growBlocks.find((b) => b.growType === gt)
          if (!block) {
            block = { growType: gt }
            growBlocks.push(block)
          }
          for (const an of topSecs(sec.items, 'awakening name')) {
            const vs = an.items.filter((x): x is { t: 'kv'; k: string; v: string; line: number } => x.t === 'kv').map((x) => x.v.trim())
            if (vs.length) block.awakeningNames = vs
          }
          break
        }
        // 其余 motion 路径标签（waiting/move/dash/damage/down/overturn/jump 等）
        if (sec.k.endsWith(' motion') || sec.k.endsWith(' action') || sec.k.endsWith(' info')) {
          const paths = extractBacktickStrings(
            sec.raw.map((r) => r.text).join(' ') + ' ' + topKvs(sec.items).map((x) => x.v).join(' '),
            /\.(ani|atk)$/i,
          )
          if (paths.length) motions[sec.k] = paths
          break
        }
      }
    }
  }

  // 顶层 awakening name 块（旧结构）也要能取到
  for (const an of topSecs(doc.items, 'awakening name')) {
    const vs = an.items.filter((x): x is { t: 'kv'; k: string; v: string; line: number } => x.t === 'kv').map((x) => x.v.trim())
    if (vs.length && !growBlocks.some((b) => b.awakeningNames?.length && b.awakeningNames.join(' ') === vs.join(' '))) {
      growBlocks.push({ growType: 0, awakeningNames: vs })
    }
  }
  const topSkill = topSecs(doc.items, 'skill')[0]
  if (topSkill) {
    const pairs = parseSkillPairs(topSkill)
    if (pairs.length) {
      const first = growBlocks.find((b) => b.growType === 0)
      if (first) first.skills = pairs
      else growBlocks.unshift({ growType: 0, skills: pairs })
    }
  }
  const topMdr = firstKv(doc.items, 'module damage rate')
  if (topMdr) moduleDamageRate = extractNumbers(topMdr.v)

  if (!job) diag.info('chr.noJob', `[${path}] 缺少 [job]`, 'job')
  if (!initialValues.moveSpeed) diag.info('chr.noInitialValue', `[${path}] [initial value] 缺失或解析为空`, 'initial value')

  return {
    job,
    width,
    depth,
    growTypeNames,
    initialValues,
    weaponHitInfo,
    weaponSkillInfo,
    weaponWav,
    attackInfo,
    jumpAttackInfo,
    dashAttackInfo,
    etcAttackInfo,
    motions,
    getitemMotion: motions['getitem motion']?.[0],
    moduleDamageRate,
    growBlocks,
    diagnostics: diag.items,
  }
}
