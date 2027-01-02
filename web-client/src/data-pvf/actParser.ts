// t101（t94/R1）：`.act` 动作脚本解析（A12 `* action` 字段指向的 `.act`，如 `Action/Stay.act`）。
// 结构（真实 PVF 原文，docs/reverse/monster-facing-motion.md §3.2/§3.4）：
//   [MOTION]
//     [BASE ANI] `../Animation/Stay.ani`        ← 主 .ani（相对 .act 所在目录；`..` 需规范化）
//     [SUB ANI]
//       `../Animation/Fire/Stay.ani` 0 10      ← 附加层 .ani + 首/尾帧号（仅保留，不参与主动画回填）
//     [/SUB ANI]
//   [/MOTION]
//   [TRIGGER]...[BEHAVIOR][CASTING] 1330 1[/BEHAVIOR][BEHAVIOR][SET ACTION] [ATTACK] 17 [NOW][/BEHAVIOR]
// 备注：`.act` 的 `[BEHAVIOR][CASTING]`/`[SET ACTION][ATTACK] n`/`[TRIGGER][FRAME]` 属动作时序/命中索引（t95/t102），
// 本模块只解析出 base ani 与保留原始块文本（rawSections），供后续 t102 使用，不臆断时序。
import { extractBacktickStrings, firstKv, firstSec, parsePvfScript, rawTexts, topKvs, topSecs, type PvfNode, type PvfSecNode } from './scriptParser.ts'
import { normalizePvfPath, resolveRelativePvfPath } from '../pvfFormat.ts'

export interface ActSubAni {
  /** 相对 `.act` 目录的原始路径（未规范化）。 */
  rawPath: string
  /** 解析后的 PVF 绝对路径（相对 `.act` 路径；`..` 已规范化）。 */
  path: string
  /** `[SUB ANI]` 行尾的两个数字（首/尾帧号，t94 记为 `0 10` 等；缺失为 undefined）。 */
  from?: number
  to?: number
}

/**
 * t147：`.act [MOTION][SOUND]` 的一行（真实样本 `` `MOOSAM_SKILL_01` 0 `` → tag=`MOOSAM_SKILL_01`、offset=0）。
 * `offset` 是标签后的首个数字，**语义未证**（帧号/毫秒/延迟未知，t132/t135 未定位消费逻辑）——只原样保留，**不消费**；
 * 引擎按「动作起手播首条标签」处理（[待证]）。
 */
export interface ActSoundCue {
  tag: string
  offset?: number
}

/** t147：把 `.act [SOUND]` 行解析为 `{tag, offset?}`（纯函数；无标签行跳过；缺失数字时 offset undefined）。 */
export function parseActSoundLines(lines: string[]): ActSoundCue[] {
  const out: ActSoundCue[] = []
  for (const raw of lines ?? []) {
    const line = String(raw ?? '').trim()
    if (!line) continue
    const tag = extractBacktickStrings(line)[0]
    if (!tag) continue
    const rest = line.replace(/`[^`]*`/g, ' ')
    const m = rest.match(/-?\d+(?:\.\d+)?/)
    const cue: ActSoundCue = { tag }
    if (m) {
      const n = Number(m[0])
      if (Number.isFinite(n)) cue.offset = n
    }
    out.push(cue)
  }
  return out
}

export interface ParsedAct {
  /** `[BASE ANI]` 原始路径（相对 `.act` 目录；未规范化；缺失 undefined）。 */
  baseAniRaw?: string
  /** 主 `.ani` 的 PVF 绝对路径（相对 `actPath` 解析 + 规范化；缺失 undefined）。 */
  baseAni?: string
  /** `[SUB ANI]` 附加层列表（仅保留，不参与 anis 回填）。 */
  subAnis: ActSubAni[]
  /** 动作总时长（`[BEHAVIOR][CASTING] ms` 的首值；t95/t102 用；缺失 undefined）。 */
  castingMs?: number
  /** `[SET ACTION] [ATTACK] n` 中的 n（缺失 undefined）。 */
  setActionAttackIndex?: number
  /** 原样保留的 `[MOTION]` 内 `[SOUND]`/`[SPEECH]` 文本（供后续 t102）。 */
  soundLines: string[]
  /** t147：`soundLines` 的结构化结果（tag + offset 原值；offset 语义未证不消费）。 */
  actSounds: ActSoundCue[]
  speechLines: string[]
  /** 原始 `.act` 文本（供 t102 时序解析；体积小，按需缓存在 loadMonsterDef 内不落盘）。 */
  rawText: string
  unknownTopBlocks: string[]
}

/** 规范化 PVF 路径中的 `.`/`..` 段（`a/b/../c` → `a/c`；不越出根）。 */
export function normalizePvfDotSegments(p: string): string {
  const norm = normalizePvfPath(p)
  const parts = norm.split('/')
  const out: string[] = []
  for (const seg of parts) {
    if (seg === '' || seg === '.') continue
    if (seg === '..') {
      if (out.length > 0) out.pop()
      continue
    }
    out.push(seg)
  }
  return out.join('/')
}

/** 解析 `.act` 脚本文本。`actPath` 为 `.act` 的 PVF 路径（用于把 `[BASE ANI]` 相对路径解析为绝对路径）。 */
export function parseActScript(text: string, actPath = 'script.act'): ParsedAct {
  const doc = parsePvfScript(text)
  const motion = firstSec(doc.items, 'motion')
  const baseKv = motion ? firstKv(motion.items, 'base ani') : undefined
  const baseAniRaw = baseKv ? extractBacktickStrings(baseKv.v, /\.ani$/i)[0] ?? unquoteRaw(baseKv.v) : undefined
  const baseAni = baseAniRaw ? normalizePvfDotSegments(resolveRelativePvfPath(actPath, baseAniRaw)) : undefined
  const subAnis: ActSubAni[] = []
  const subSec = motion ? firstSec(motion.items, 'sub ani') : undefined
  if (subSec) {
    for (const line of rawTexts(subSec)) {
      const p = extractBacktickStrings(line, /\.ani$/i)[0]
      if (!p) continue
      const nums = line.match(/`[^`]*`\s+(-?\d+)\s+(-?\d+)/)
      subAnis.push({
        rawPath: p,
        path: normalizePvfDotSegments(resolveRelativePvfPath(actPath, p)),
        from: nums ? parseInt(nums[1], 10) : undefined,
        to: nums ? parseInt(nums[2], 10) : undefined,
      })
    }
  }
  let castingMs: number | undefined
  let setActionAttackIndex: number | undefined
  for (const sec of topSecs(doc.items)) {
    if (sec.k !== 'behavior') continue
    for (const kv of topKvs(sec.items)) {
      if (kv.k === 'casting') {
        const n = parseInt((kv.v.match(/-?\d+/) ?? [''])[0], 10)
        if (Number.isFinite(n)) castingMs = n
      } else if (kv.k === 'set action') {
        const m = /\[ATTACK\]\s*(\d+)/i.exec(kv.v)
        if (m) setActionAttackIndex = parseInt(m[1], 10)
      }
    }
  }
  const soundLines = motion && firstSec(motion.items, 'sound') ? rawTexts(firstSec(motion.items, 'sound') as PvfSecNode).map((s) => s.trim()) : []
  const actSounds = parseActSoundLines(soundLines)
  const speechLines = motion && firstSec(motion.items, 'speech') ? rawTexts(firstSec(motion.items, 'speech') as PvfSecNode).map((s) => s.trim()) : []
  const knownTop = new Set(['motion', 'trigger', 'behavior'])
  const unknownTopBlocks = Array.from(new Set([...topSecs(doc.items).map((s) => s.k), ...topKvs(doc.items).map((k) => k.k)].filter((k) => !knownTop.has(k))))
  return { baseAniRaw, baseAni, subAnis, castingMs, setActionAttackIndex, soundLines, actSounds, speechLines, rawText: text, unknownTopBlocks }
}

function unquoteRaw(v: string): string {
  const t = v.trim().replace(/^`|`$/g, '').replace(/^"|"$/g, '').trim()
  return t
}

/** 便捷：只取 `[BASE ANI]` 的 PVF 绝对路径（无则 undefined）。供 loadMonsterDef 回填 anis。 */
export function resolveActBaseAni(actPath: string, actText: string): string | undefined {
  return parseActScript(actText, actPath).baseAni
}

/** 注意：`PvfNode` 类型在此仅用于类型引用（保持导出稳定）。 */
export type ActNode = PvfNode
