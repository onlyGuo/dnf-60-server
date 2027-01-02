#!/usr/bin/env node
// t58 防复发门禁：未实证语义只读扫描器（零依赖，Node >= 20）。
// 规范：docs/design/unverified-semantics-policy.md ；复审清单：docs/review/checklists/unverified-semantics.md。
// 只读：不改任何源码；输出 JSON 报告/文本报告；退出码 0=通过（可含 warning）、2=有 blocker、1=输入/运行错误。
//
// 用法（在仓库根或 web-client 目录均可）：
//   node web-client/scripts/audit/scan-unverified-semantics.mjs [--root <repo>] [--out <file>]
//        [--evidence <json>] [--json] [--strict] [--demo t49] [--files a,b,c]
//
// 检查项（对应 policy §5 / §7）：
//   A. 被消费的 PVF 标记/字段与消费点（是否 parsing 定义、诊断专用、限制性行为、是否登记证据）
//   B. PROVISIONAL_FALLBACKS 每个键的消费点（是否直接绕过告警通道读取）
//   C. 硬编码 magic 数值清单在 dungeonEngine / battleTiming / combat / monsterAi 的命中（区分 code / comment）
//   D. 与证据表交叉对照：未登记 / unverified|unknown 被当行为 / 高频(>=90%)标记被用于限制性语义 / 禁止模式
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { discoverSrcFiles, coverageOf } from './scan-scope.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..')

const MAGIC_NUMBERS = [
  '220', '520', '72', '180', '0.65', '0.28', '1.5', '1.08', '1.65', '0.13', '700', '25000',
  '2400', '16', '3', '42', '28', '199', '400', '2010', '650',
  '0.92', '100', '10', '0.01', '0.9', '0.8', '1.2', '0.35', '0.85', '0.25', '1.35', '15', '38', '7.5', '95',
  '3.8', '1.85', '12', '4.5', '6', '300', '1500', '500', '560', '620', '320', '1000', '22', '76', '92', '250', '5000',
]

const DEFAULT_SCAN_FILES = [
  'web-client/src/dungeonEngine.ts',
  'web-client/src/data/battleTiming.ts',
  'web-client/src/data-pvf/combat.ts',
  'web-client/src/data-pvf/monsterAi.ts',
  // t67/BF-R4-02：t61/t62 新增的消耗品与 .stk 读取链（0.35 回退等）也纳入 magic 数值扫描
  'web-client/src/data/consumableEffect.ts',
  'web-client/src/data-pvf/stackableParser.ts',
  'web-client/src/data-pvf/stackableLoader.ts',
  // t76：t75/R5-04 指出的扫描盲区文件（旧清单缺失 → 永不扫描）
  'web-client/src/data-pvf/greedGrid.ts',
  'web-client/src/data-pvf/mobDefaults.ts',
  'web-client/src/data/physicsProfile.ts',
  'web-client/src/pvfCatalog.ts',
  'web-client/src/pvfTooltip.ts',
]

const DEFAULT_SRC_FILES = [
  'web-client/src/dungeonEngine.ts',
  'web-client/src/data/battleTiming.ts',
  'web-client/src/data-pvf/combat.ts',
  'web-client/src/data-pvf/monsterAi.ts',
  'web-client/src/data-pvf/mapParser.ts',
  'web-client/src/data-pvf/mobParser.ts',
  // t67/BF-R4-02：t61/t62 新增文件；否则 .stk 字段消费与 ext:consumable.recovery.* 回退键零覆盖
  'web-client/src/data/consumableEffect.ts',
  'web-client/src/data-pvf/stackableParser.ts',
  'web-client/src/data-pvf/stackableLoader.ts',
  // t76：t75/R5-04 指出的扫描盲区文件（旧清单缺失 → 永不扫描）
  'web-client/src/data-pvf/greedGrid.ts',
  'web-client/src/data-pvf/mobDefaults.ts',
  'web-client/src/data/physicsProfile.ts',
  'web-client/src/pvfCatalog.ts',
  'web-client/src/pvfTooltip.ts',
]

const RESTRICT_TOKENS = [
  "state = 'stay'", 'aiChasing = false', 'chase = false', 'decision.dx = 0', 'decision.dy = 0',
  'dx = 0,', 'dy = 0', 'speedPxPerSec: 0', 'return;', 'continue;',
]
const DIAGNOSTIC_TOKENS = ['warnOnce(', 'warnCombatOnce(', 'warnings.push(', 'console.warn(', 'warn(', 'diag.warn(', 'parts.push(']

// 已知标记的标识符映射（证据表缺 identifiers 时用）
const KNOWN_IDENTIFIERS = {
  fixed: ['isFixed', 'fixed'],
  ratio: ['isRatio'],
  normal: ['isNormal'],
  champion: ['isChampion'],
  'super champion': ['isSuperChampion'],
  boss: ['isBoss'],
}

// t67：TS/JS 关键字不是语义标识符（避免 `map.type` 的 name `[type]` 推断出 `type` → 命中 import type）
const TS_KEYWORDS = new Set([
  'type', 'interface', 'class', 'enum', 'namespace', 'module', 'declare', 'import', 'export', 'from', 'as',
  'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'switch', 'case', 'default',
  'break', 'continue', 'new', 'this', 'super', 'extends', 'implements', 'public', 'private', 'protected',
  'readonly', 'static', 'async', 'await', 'yield', 'try', 'catch', 'finally', 'throw', 'typeof', 'keyof',
  'in', 'instanceof', 'void', 'null', 'undefined', 'true', 'false', 'string', 'number', 'boolean', 'any',
  'unknown', 'never', 'object', 'symbol', 'bigint', 'of', 'get', 'set', 'is', 'out', 'do', 'with', 'delete',
])

// t67：t56 权威证据表与 t58 种子表的 id 别名（t56 为 map.monster.flag.*，种子为 map.monster.*）
const ID_ALIAS = {
  'map.monster.flag.fixed': 'map.monster.fixed',
  'map.monster.flag.normal': 'map.monster.normal',
  'map.monster.flag.ratio': 'map.monster.ratio',
  'map.monster.flag.champion': 'map.monster.champion',
  'map.monster.flag.super_champion': 'map.monster.superChampion',
  'map.monster.flag.boss': 'map.monster.boss',
}
const DEFAULT_PROHIBITED = ['restrict-movement', 'restrict-attack', 'gameplay-modifier']

function parseArgs(argv) {
  const out = { root: REPO_ROOT, out: null, evidence: null, json: false, strict: false, demo: null, files: null, quiet: false, strictWarnings: false, allSrc: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--root') out.root = path.resolve(argv[++i])
    else if (a === '--out') out.out = path.resolve(argv[++i])
    else if (a === '--evidence') out.evidence = path.resolve(argv[++i])
    else if (a === '--json') out.json = true
    else if (a === '--strict') out.strict = true
    else if (a === '--demo') out.demo = argv[++i]
    else if (a === '--files') out.files = argv[++i].split(',').map((s) => s.trim()).filter(Boolean)
    else if (a === '--all-src') out.allSrc = true
    else if (a === '--quiet') out.quiet = true
    else if (a === '--help' || a === '-h') { out.help = true }
  }
  return out
}

function readIfExists(p) {
  try { return fs.readFileSync(p, 'utf-8') } catch { return null }
}

// ---- 逐行清洗（保留行号；三视图）----
//   codeAll : 去注释，保留字符串原文（用于「日志/告警/回退键」等字符串检测）
//   codeNoStr: 去注释且抹掉字符串内容（用于标识符匹配：路径字面量 'passiveobject/...' 不算读取）
//   codeClean: 去注释、抹掉字符串、且把「没有真实代码的词法行」置空
//              （import/export 语句、其续行、注释块遗留行）——这些行不可能是玩法行为读取
// 字符串状态按行内处理（与 t58 原口径一致）：跨行模板字符串不做跨行状态延续，
// 否则任一未配对反引号会让后续整段代码被误当「字符串内容」或反过来把注释当代码（t76 实测 scriptParser.ts:194 误判 read）。
// 为保持 codeAll/codeNoStr 行号对齐，字符串/注释的判定都只在本行内进行（块注释 inBlock 仍跨行）。
function stripSource(src) {
  const lines = src.split(/\r?\n/)
  const codeAll = []
  const codeNoStr = []
  const codeClean = []
  const inImportArr = []
  let inBlock = false
  let importDepth = 0 // >0 表示处于 import/export-from 语句块（多行花括号）
  for (const raw of lines) {
    let all = ''
    let clean = ''
    let i = 0
    let inStr = null
    while (i < raw.length) {
      const ch = raw[i]
      const nx = raw[i + 1]
      if (inBlock) {
        if (ch === '*' && nx === '/') { inBlock = false; i += 2 } else i++
        continue
      }
      if (inStr) {
        if (ch === '\\') { all += ch + (nx ?? ''); clean += '  '; i += 2; continue }
        all += ch
        if (ch === inStr) { clean += ch; inStr = null } else clean += ' '
        i++
        continue
      }
      if (ch === '/' && nx === '/') break
      if (ch === '/' && nx === '*') { inBlock = true; i += 2; continue }
      if (ch === "'" || ch === '"' || ch === '`') { inStr = ch; all += ch; clean += ch; i++; continue }
      all += ch
      clean += ch
      i++
    }
    // 判定 import/export-from 语句块（基于已抹掉字符串内容的 clean）
    let inImport = false
    const trimmed = clean.trim()
    if (importDepth > 0) {
      inImport = true
      // 多行块结束条件：出现 from 关键字，或语句以分号结束，或到达行尾且括号已闭合
      const opens = (clean.match(/[{(]/g) ?? []).length
      const closes = (clean.match(/[})]/g) ?? []).length
      importDepth += opens - closes
      if (/\bfrom\b/.test(clean) || importDepth <= 0 || /;\s*$/.test(clean)) importDepth = 0
    } else if (trimmed && /^(?:export\s+)?(?:import|export)\b/.test(trimmed) && /^(?:import|export)\b/.test(trimmed)) {
      // 单行或多行 import/export
      const isImport = /^import\b/.test(trimmed) || /^export\s+(?:type\s+)?(?:\{|\*)/.test(trimmed)
      if (isImport) {
        if (/\bfrom\b/.test(trimmed) || /;\s*$/.test(trimmed) || /^import\s+\w+\s*=/.test(trimmed)) {
          inImport = true
        } else {
          // 多行花括号（import type {、export { 等）：开始块计数
          inImport = true
          const opens = (clean.match(/[{(]/g) ?? []).length
          const closes = (clean.match(/[})]/g) ?? []).length
          importDepth = opens - closes
          if (importDepth <= 0) importDepth = 1 // 保守：直到出现 from / ; 才结束
        }
      } else if (/^export\s+(?:type\s+)?\{/.test(trimmed) || /^export\s+\*/.test(trimmed)) {
        inImport = true
      }
    }
    inImportArr.push(inImport)
    codeAll.push(all)
    codeNoStr.push(clean)
    codeClean.push(trimmed && !inImport ? clean : '')
  }
  return { codeAll, codeNoStr, codeClean, inImport: inImportArr }
}

function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }
function hasIdent(codeLine, ident) {
  // ident 可以包含 . 与 ?.；按词边界匹配
  const re = new RegExp('(^|[^\\w$])' + escRe(ident) + '($|[^\\w$])')
  return re.test(codeLine)
}
function normTag(s) { return String(s ?? '').replace(/^\[|\]$/g, '').trim().toLowerCase() }

// t67：逐出现位置判定是否为「值读取」。行必须已去注释、抹字符串、去 import/export。
// 排除：对象字面量/接口的属性键（ident 后紧跟 : 或 ?:）、类型断言/约束（as/extends/implements/keyof/typeof/satisfies）、
//      泛型参数、类型位置的大写类型名、整行 type/interface 声明。`map.passive_object` 的字符串路径在 codeNoStr 已抹空；
//      `dgn.size` 的 `{ size: 11 }` 属性键在此判为非读取。
function isProfileChain(line, start) {
  // t67：版本 profile 配置对象（profile / prof / this.profile / pctx.profile…）上的同名成员不是 PVF 数据消费。
  // 例：`this.profile.lineA.hitstop.ticks` 命中 atk.hit_stop 的 `hitstop`，但读的是 VersionProfile，不是 .atk。
  const before = line.slice(0, start)
  const chain = (before.match(/(?:[A-Za-z_$][\w$]*\??\.)*$/) ?? [''])[0]
  if (!chain) return false
  const segs = chain.replace(/\?\./g, '.').replace(/\.$/, '').split('.')
  return segs.includes('profile') || segs.includes('prof') || segs.includes('pvfProfile') || segs.includes('versionProfile')
}
// t67：JS 内置集合/数组属性（.size/.length）作为成员访问时，只有接收者与语义域（id 各段/name）对应才可能是 PVF 消费；
// 例：`unknownFields.size > 0`（Set.size）命中 `dgn.size`（name 推断词 `size`）→ 不构成 `.dgn [size]` 的消费。
const JS_BUILTIN_MEMBER_PROPS = new Set(['size', 'length'])
function isBuiltinMemberNoise(line, start, ident, entry) {
  if (!JS_BUILTIN_MEMBER_PROPS.has(ident)) return false
  const before = line.slice(0, start).replace(/\s+$/, '')
  if (!/\.$/.test(before)) return false
  const m = before.match(/([A-Za-z_$][\w$]*)(?:\.[A-Za-z_$][\w$]*)*\.$/)
  if (!m) return false
  const recv = m[1].toLowerCase()
  const segs = String(entry.id || '').toLowerCase().split('.').filter(Boolean)
  const nameLc = String(entry.name || '').toLowerCase()
  return !(segs.some((s) => s === recv || recv.includes(s) || s.includes(recv)) || nameLc.includes(recv))
}
function isReadOccurrence(line, start, end, ident, entry) {
  const before = line.slice(0, start)
  const after = line.slice(end)
  const b = before.replace(/\s+$/, '')
  const prev = b.slice(-1)
  // 1) 属性键 / 类型成员：ident 后紧跟 `:` 或 `?:`（其前不是成员访问 `.` 或三元 `?`）
  if (/^\s*\??\s*:/.test(after) && prev !== '.' && prev !== '?') return false
  // 2) 整行类型声明（interface/type/declare/enum）
  if (/^\s*(?:export\s+)?(?:type|interface|declare|enum)\b/.test(line)) return false
  // 3) 类型断言 / 约束 / 继承
  if (/\b(?:as|extends|implements|keyof|typeof|satisfies)\s+$/.test(b)) return false
  // 4) 泛型参数/实参位置（同行为近似：未闭合 `<` 之后、`>` 之前）
  const lt = (before.match(/</g) ?? []).length
  const gt = (before.match(/>/g) ?? []).length
  if (lt > gt && /^[^;{}()]*>/.test(after)) return false
  // 5) 类型注解位置（`:` 之后）的大写类型名（语义标识符均为小写/驼峰小写首字母）
  if (/:\s*$/.test(b) && /^[A-Z]/.test(line.slice(start, end))) return false
  // 6) 版本 profile 配置链上的同名成员 → 非 PVF 数据消费
  if (isProfileChain(line, start)) return false
  // 7) JS 内置成员属性（.size/.length）且接收者与语义域不匹配 → 同名碰撞
  if (entry && isBuiltinMemberNoise(line, start, ident, entry)) return false
  return true
}
function hasReadOccurrence(line, ident, entry) {
  const re = new RegExp('(?<![\\w$])' + escRe(ident) + '(?![\\w$])', 'g')
  let m
  while ((m = re.exec(line)) !== null) {
    if (isReadOccurrence(line, m.index, m.index + ident.length, ident, entry)) return true
  }
  return false
}
function clip(s, n = 150) { return s.length > n ? s.slice(0, n - 1) + '…' : s }

// ---- 证据表规范化（兼容 t56 docs/audit/pvf-semantics-evidence.json 的多种形态）----
function loadEvidence(root, explicit) {
  const candidates = []
  if (explicit) candidates.push(explicit)
  candidates.push(path.join(root, 'docs', 'audit', 'pvf-semantics-evidence.json'))
  candidates.push(path.join(root, 'docs', 'design', 'examples', 'pvf-semantics-evidence.json'))
  let file = null
  let raw = null
  for (const c of candidates) { raw = readIfExists(c); if (raw) { file = c; break } }
  if (!raw) return { file: null, entries: [], threshold: 0.9, error: 'no evidence file found' }
  let data
  try { data = JSON.parse(raw) } catch (e) { return { file, entries: [], threshold: 0.9, error: 'evidence JSON parse error: ' + e.message } }
  const threshold = typeof data.highFrequencyThreshold === 'number' ? data.highFrequencyThreshold : 0.9
  let list = []
  for (const k of ['entries', 'items', 'semantics', 'fields', 'marks', 'tags']) {
    if (Array.isArray(data[k])) { list = data[k]; break }
  }
  if (list.length === 0 && data && typeof data === 'object') {
    // 形态：{ name: {level,...} } 映射
    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v === 'object' && (v.evidenceLevel || v.level || v.status || v.evidence)) list.push({ name: k, ...v })
    }
  }
  // t67（BF-R4-03）：t56 权威表没有 identifiers/coverage/prohibitedPatterns/sources，
  // 高频信息在顶层 highFrequency.flags / stkFields；用 [name]/entryId 对齐覆盖率；id 用别名对齐种子表。
  const hf = (data && typeof data.highFrequency === 'object' && data.highFrequency) || {}
  const hfFlags = new Map()
  for (const f of Array.isArray(hf.flags) ? hf.flags : []) {
    if (f && f.flag) hfFlags.set(normTag(f.flag), f)
  }
  const hfStk = new Map()
  for (const s of Array.isArray(hf.stkFields) ? hf.stkFields : []) {
    if (s && s.entryId) hfStk.set(s.entryId, s)
  }
  // t56 顶层 provisionalFallbacks.entries[].path 就是回退表逐键登记：视作已登记，避免误报「未登记」info
  const provRegistered = new Set()
  const provByPath = new Map()
  if (data.provisionalFallbacks && Array.isArray(data.provisionalFallbacks.entries)) {
    for (const p of data.provisionalFallbacks.entries) {
      const k = p && (typeof p.path === 'string' ? p.path : typeof p.key === 'string' ? p.key : null)
      if (k) { provRegistered.add(k); provByPath.set(k, p) }
    }
  }
  const entries = list.map((e, idx) => {
    // t67 保持 t58 口径：仅剥去首/尾方括号；多标签名（`[damage]/[absolute damage]/...`）与带说明名称
    // 不能被截成 `damage`/`width`/`level` 这类通用词，否则会制造大量同名撞车（实测 900+ 假命中）。
    const name = String(e.name ?? e.tag ?? e.field ?? e.symbol ?? e.id ?? `entry-${idx}`).replace(/^\[|\]$/g, '').trim()
    const levelRaw = String(e.evidenceLevel ?? e.level ?? e.evidence ?? e.status ?? 'unknown').toLowerCase()
    const level = ['verified', 'provisional', 'unverified', 'unknown'].includes(levelRaw) ? levelRaw : 'unknown'
    let ids = Array.isArray(e.identifiers) ? e.identifiers.filter((x) => typeof x === 'string') : null
    if (!ids) ids = KNOWN_IDENTIFIERS[name.toLowerCase()] ?? (name ? [name, name.replace(/\s+/g, '')] : [])
    const rawIdentifiers = Array.from(new Set(ids))
    // t67：TS/JS 关键字与空串不是语义标识符（`map.type` 的 `[type]` 曾因此命中 import type）；
    // rawIdentifiers 保留未过滤列表，供 ignored 命中统计解释「为什么这些行不再算消费点」。
    ids = rawIdentifiers.filter((x) => x.length > 0 && !TS_KEYWORDS.has(x.toLowerCase()))
    let ratio = null
    let present = null, total = null
    let coverageSource = null
    let coverageNote = null
    if (e.coverage && typeof e.coverage === 'object') {
      ratio = e.coverage.ratio ?? e.coverageRatio ?? null
      present = e.coverage.present ?? null
      total = e.coverage.total ?? null
      if (ratio == null && present != null && total) ratio = present / total
      if (ratio != null) { coverageSource = 'coverage'; coverageNote = typeof e.coverage.source === 'string' ? e.coverage.source : null }
    } else if (typeof e.ratio === 'number') { ratio = e.ratio; coverageSource = 'ratio' }
    const rawId = e.id ?? name
    if (ratio == null) {
      const st = hfStk.get(rawId) ?? hfStk.get(ID_ALIAS[rawId])
      const fl = hfFlags.get(name.toLowerCase())
      if (st && typeof st.ratePct === 'number') {
        ratio = st.ratePct / 100; present = st.present ?? null; total = st.total ?? null
        coverageSource = 'highFrequency.stkFields'
        coverageNote = `highFrequency.stkFields：${st.present ?? '?'} / ${st.total ?? '?'} 个 .stk 含 ${st.field ?? name}（${st.ratePct}%）`
      } else if (fl && typeof fl.ratePct === 'number') {
        ratio = fl.ratePct / 100; present = fl.rows ?? null; total = hf.monsterRowTotal ?? null
        coverageSource = 'highFrequency.flags'
        coverageNote = `highFrequency.flags：${fl.rows ?? '?'} / ${hf.monsterRowTotal ?? '?'} 行含 ${fl.flag ?? name}（${fl.ratePct}%）`
      } else if (e.pvf && typeof e.pvf.ratePct === 'number') {
        ratio = e.pvf.ratePct / 100; present = e.pvf.rows ?? null; total = e.pvf.total ?? null
        coverageSource = 'pvf.ratePct'
        coverageNote = `pvf：${e.pvf.rows ?? '?'} / ${e.pvf.total ?? '?'} 行（${e.pvf.ratePct}%）`
      }
    }
    let prohibited = Array.isArray(e.prohibitedPatterns) ? e.prohibitedPatterns.slice() : []
    if (prohibited.length === 0 && (level === 'unverified' || level === 'unknown')) prohibited = DEFAULT_PROHIBITED.slice()
    return {
      id: ID_ALIAS[rawId] ?? rawId,
      rawId,
      kind: e.kind ?? 'pvf-tag',
      name,
      identifiers: ids,
      rawIdentifiers,
      level,
      ratio,
      present,
      total,
      coverageSource,
      coverageNote,
      sources: Array.isArray(e.sources) ? e.sources : Array.isArray(e.evidenceSources) ? e.evidenceSources : [],
      prohibitedPatterns: prohibited,
      note: e.note ?? e.notes ?? '',
      highFrequency: e.highFrequency === true,
      web: e.web ?? null,
      pvfOccurrences: e.pvf && typeof e.pvf.occurrences === 'number' ? e.pvf.occurrences : null,
      pvfRows: e.pvf && typeof e.pvf.rows === 'number' ? e.pvf.rows : null,
      raw: e,
    }
  })
  return { file, entries, threshold, provRegistered, provByPath, rawData: data }
}

// ---- A. 被消费的 PVF 标记/字段 ----
// t67：`.stk` 条目按证据 entries[].web.parse / web.consume 列出的文件范围限制匹配；
// 同一 identifier（如 coolTimeMs）在其他文件出现不算该 .stk 语义的消费（t69 建议）。
function stkScopeFiles(entry) {
  if (!String(entry.id || '').startsWith('stk.')) return null
  const files = new Set()
  const web = entry.web || {}
  for (const k of ['parse', 'consume']) {
    for (const s of Array.isArray(web[k]) ? web[k] : []) {
      const m = String(s).match(/(web-client\/src\/[\w./-]+\.ts)/)
      if (m) files.add(m[1])
    }
  }
  return files.size ? files : null
}
// t76/R5-04 盲区修复：`.stk` 条目在证据 web.parse/web.consume 文件范围外的「真实读取」不能静默 ignored。
// 例：t75/R5-04 的 `const j = pm.usableJobs`（pm 为 stackable 解析对象）不在证据列出的消费文件内。
// 仅当该出现是显式 stackable 对象成员读取（pm./stk./stackable./stack.）时才计为消费（命中标 scopeOutside，
// 报 R5-stk-field-read-outside-evidence-scope warning 提示补证据 web 范围）；其它同名（如 `spec?.coolTimeMs`
// 属于 .skl 域、通用 `src.usablePeriod`）仍按撞车 ignored。
function isStackableReceiverAccess(clean, ident) {
  const base = ident.includes('.') ? ident.split('.').pop() : ident
  const re = new RegExp('(?:^|[^\\w$])(?:pm|stk|stackable|stack)\\s*\\??\\.\\s*' + escRe(base) + '(?![\\w$])')
  return re.test(clean)
}
function windowContext(codeAll, clean, ln, isParser) {
  const win = codeAll.slice(Math.max(0, ln - 2), Math.min(codeAll.length, ln + 7)).join('\n')
  const restrictHit = RESTRICT_TOKENS.find((t) => win.includes(t))
  const diagHit = DIAGNOSTIC_TOKENS.find((t) => win.includes(t))
  const restricted = !!restrictHit && !diagHit
  // 纯类型/字段声明行与对象字面量赋值行不是「行为读取」（原 t58 口径，t67 重写时保留）
  const isDecl = /^\s*(?:export\s+)?(?:interface|type|readonly)\b/.test(clean) || /^\s*(?:readonly\s+)?[A-Za-z_$][\w$]*\??\s*:\s*(?:boolean|number|string)\s*[,;]?\s*$/.test(clean)
  const isAssign = /^\s*[A-Za-z_$][\w$]*\s*:\s*[^;]+[,]?\s*$/.test(clean) && !/\b(?:if|while|for|return|switch)\b/.test(clean)
  return {
    restricted, restrictHit: restricted ? restrictHit : null,
    context: isParser ? 'parse-definition' : restricted ? 'restrictive' : diagHit ? 'diagnostic' : isDecl ? 'declaration' : isAssign ? 'assignment' : 'read',
  }
}
// 对一段源码逐行扫描证据条目：返回真实消费点 hits 与被规则忽略的出现 ignored（用于报告与审计，不参与判定）。
function scanSourceText(label, src, evidence, opts = {}) {
  const views = stripSource(src)
  const rawLines = src.split(/\r?\n/)
  const hits = []
  const ignored = []
  const seen = new Set()
  const isParser = !!opts.isParser
  for (const entry of evidence.entries) {
    if (entry.kind === 'pvf-constant') continue
    if (!Array.isArray(entry.rawIdentifiers) || entry.rawIdentifiers.length === 0) continue
    const identSet = new Set(entry.identifiers)
    const scope = stkScopeFiles(entry)
    for (const ident of entry.rawIdentifiers) {
      const filtered = !identSet.has(ident)
      for (let ln = 0; ln < rawLines.length; ln++) {
        const allLine = views.codeAll[ln] ?? ''
        if (!allLine || !hasIdent(allLine, ident)) continue
        const snippet = clip(rawLines[ln] ?? '', 170)
        const pushIgnored = (reason) => ignored.push({ semanticId: entry.id, semantic: entry.name, identifier: ident, file: label, line: ln + 1, reason, snippet })
        if (filtered) { pushIgnored(views.inImport[ln] ? 'import/export 语句中的 TS 关键字（非语义标识符）' : 'TS 关键字（非语义标识符）'); continue }
        const noStrLine = views.codeNoStr[ln] ?? ''
        if (!hasIdent(noStrLine, ident)) { pushIgnored('字符串字面量命中（已抹空字符串内容）'); continue }
        const clean = views.codeClean[ln] ?? ''
        if (views.inImport[ln] || !clean) { pushIgnored('import/export 语句（非消费点）'); continue }
        if (!hasReadOccurrence(clean, ident, entry)) { pushIgnored('非读取出现（对象属性键/类型位置/类型断言/泛型/profile 配置链/内置成员属性同名）'); continue }
        let scopeOutside = false
        if (scope && !scope.has(label)) {
          if (!isStackableReceiverAccess(clean, ident)) { pushIgnored('.stk 条目：不在证据 web.parse/web.consume 文件范围内（同名撞车）'); continue }
          scopeOutside = true
        }
        const key = label + ':' + (ln + 1) + ':' + ident
        if (seen.has(key)) continue
        seen.add(key)
        const ctx = windowContext(views.codeAll, views.codeNoStr[ln] ?? '', ln, isParser)
        hits.push({
          semanticId: entry.id, semantic: entry.name, level: entry.level, identifier: ident,
          file: label, line: ln + 1, context: ctx.context, restrictToken: ctx.restrictHit,
          coverage: typeof entry.ratio === 'number' ? entry.ratio : null,
          coverageSource: entry.coverageSource ?? null,
          coverageNote: entry.coverageNote ?? null,
          prohibited: entry.prohibitedPatterns, snippet,
          ...(scopeOutside ? { scopeOutside: true } : {}),
        })
      }
    }
  }
  return { hits, ignored }
}
function scanConsumedSemantics(root, srcFiles, evidence) {
  const rows = []
  const ignored = []
  for (const rel of srcFiles) {
    const src = readIfExists(path.join(root, rel))
    if (!src) continue
    const isParser = /data-pvf\/(mapParser|mobParser|stackableParser)\.ts$/.test(rel.replace(/\\/g, '/'))
    const r = scanSourceText(rel, src, evidence, { isParser })
    rows.push(...r.hits)
    ignored.push(...r.ignored)
  }
  return { rows, ignored }
}

// ---- B. PROVISIONAL_FALLBACKS 键与消费点 ----
function scanProvisionalFallbacks(root, evidence) {
  const combatRel = 'web-client/src/data-pvf/combat.ts'
  const combatSrc = readIfExists(path.join(root, combatRel)) ?? ''
  const combatLines = combatSrc.split(/\r?\n/)
  const defs = new Map()
  const defRe = /'((?:ext:)?[a-zA-Z0-9_.]+)'\s*:\s*\{\s*(?:value:\s*([0-9.]+)|min:\s*([0-9.]+),\s*max:\s*([0-9.]+))/g
  let m
  while ((m = defRe.exec(combatSrc)) !== null) {
    const start = combatSrc.slice(0, m.index).split(/\r?\n/).length
    defs.set(m[1], { value: m[2] ? Number(m[2]) : m[3] ? `${m[3]}..${m[4]}` : '?', defLine: start })
  }
  // t76/R5-04：回退键消费点扫描也走全量源文件（默认不再手写清单）；空目录（临时 root 测试）回退核心集合
  const discovered = discoverSrcFiles(root)
  const srcFiles = discovered.length ? discovered : Array.from(new Set([
    'web-client/src/dungeonEngine.ts', combatRel,
    'web-client/src/data/battleTiming.ts', 'web-client/src/data-pvf/monsterAi.ts',
    'web-client/src/data/consumableEffect.ts',
    'web-client/src/data-pvf/stackableParser.ts',
    'web-client/src/data-pvf/stackableLoader.ts',
  ]))
  const files = srcFiles.map((rel) => ({ rel, raw: readIfExists(path.join(root, rel)) ?? '' }))
  const rows = []
  for (const [key, def] of defs.entries()) {
    const consumers = []
    for (const f of files) {
      const lines = f.raw.split(/\r?\n/)
      // 回退键可能出现在字符串字面量里（告警文案/登记说明），保留字符串原文；注释已剔除
      const code = stripSource(f.raw).codeAll
      for (let ln = 0; ln < lines.length; ln++) {
        const raw = lines[ln]
        const cl = code[ln] ?? ''
        let kind = null
        if (cl.includes(key)) {
          if (cl.includes(`'${key}'`) && /PROVISIONAL_FALLBACKS\s*\[/.test(cl)) kind = 'direct-read'
          else if (cl.includes(`'${key}'`) && /resolveCoef|resolveCoefRange|describeFallback/.test(cl)) kind = 'resolver'
          else if (cl.includes(`'${key}'`) && /need\(/.test(cl)) kind = 'resolver(need)'
          else if (ln + 1 === def.defLine && f.rel === combatRel) continue // 定义行
          else kind = 'reference'
        }
        if (!kind) continue
        const win = code.slice(Math.max(0, ln - 1), Math.min(code.length, ln + 4)).join('\n')
        const hasWarn = /warnings?\.push|describeFallback|fallbackUsed|warnOnce|warnCombatOnce|console\.warn/.test(win)
        // 直接读取且同窗口没有告警/描述 → 未走告警通道
        if (kind === 'direct-read' && !hasWarn && f.rel !== combatRel) kind = 'direct-read-no-warning'
        consumers.push({ file: f.rel, line: ln + 1, kind, hasWarn: hasWarn || kind === 'resolver' || kind === 'resolver(need)', snippet: clip(raw.trim(), 150) })
      }
    }
    // 该键在证据表是否登记：entries 的 id/name 命中，或 t56 顶层 provisionalFallbacks.entries[].path 逐键登记
    const reg = evidence.entries.find((e) => e.id === key || e.name === key)
    const prov = evidence.provByPath && evidence.provByPath.get(key)
    const registered = !!reg || !!prov
    const evidenceLevel = reg ? reg.level : prov ? String(prov.evidenceLevel ?? prov.level ?? 'unknown').toLowerCase() : null
    rows.push({ key, value: def.value, defLine: def.defLine, registered, evidenceLevel, registeredBy: reg ? 'entries' : prov ? 'provisionalFallbacks.entries' : null, consumers })
  }
  return rows
}

// ---- C. magic 数值命中 ----
function scanMagicNumbers(root, files) {
  const rows = []
  for (const rel of files) {
    const src = readIfExists(path.join(root, rel))
    if (!src) continue
    const rawLines = src.split(/\r?\n/)
    // 沿用 t58 口径（去注释、保留字符串）以保持 code/comment 分类可比；仅把视图接口换成对象
    const code = stripSource(src).codeAll
    for (const num of MAGIC_NUMBERS) {
      const re = new RegExp('(?<![\\w.])' + escRe(num) + '(?![\\w.])')
      for (let ln = 0; ln < rawLines.length; ln++) {
        const raw = rawLines[ln]
        if (!re.test(raw)) continue
        const inCode = re.test(code[ln])
        rows.push({ file: rel, line: ln + 1, value: num, where: inCode ? 'code' : 'comment', snippet: clip(raw.trim(), 160) })
      }
    }
  }
  return rows
}

// ---- D. 交叉对照与判定 ----
function analyze({ consumed, fallbacks, magic, evidence, threshold }) {
  const blockers = []
  const warnings = []
  const infos = []
  const add = (arr, o) => arr.push(o)

  // A：PVF 标记/字段消费
  for (const r of consumed) {
    if (r.context === 'parse-definition') { continue }
    const highFreq = typeof r.coverage === 'number' && r.coverage >= threshold
    const fmt = `${r.semanticId}（[${r.semantic}]）@ ${r.file}:${r.line}（${r.identifier}，${r.context}）`
    if (r.scopeOutside) {
      // t76/R5-04：`.stk` 条目在证据 web.parse/web.consume 文件范围外的真实对象成员读取（如 pm.usableJobs）
      add(warnings, {
        rule: 'R5-stk-field-read-outside-evidence-scope',
        severity: 'warning',
        message: `.stk 字段在证据 web 范围外被读取（可能是未登记的消费点/证据 web 范围过时）：${fmt}；请补证据 web 范围或确认同名撞车`,
        file: r.file, line: r.line, semanticId: r.semanticId,
      })
    }
    if (r.context === 'restrictive') {
      if (r.level === 'unverified' || r.level === 'unknown') {
        add(blockers, {
          rule: 'R1-unverified-used-as-behavior',
          severity: 'blocker', message: `未实证标记被用于限制性玩法行为：${fmt}；证据等级=${r.level}，限制 token=「${r.restrictToken}」`,
          file: r.file, line: r.line, semanticId: r.semanticId,
        })
      }
      if (highFreq && (r.prohibited.length === 0 || r.prohibited.some((p) => p.startsWith('restrict')))) {
        add(blockers, {
          rule: 'R2-high-frequency-marker-restricts-gameplay',
          severity: 'blocker',
          message: `高频标记（覆盖率 ${(r.coverage * 100).toFixed(2)}% ≥ ${(threshold * 100).toFixed(0)}%）被用于限制性玩法语义：${fmt}；除非有反证/伪代码实证，否则禁止`,
          file: r.file, line: r.line, semanticId: r.semanticId,
        })
      }
    } else if (r.context === 'read') {
      if (r.level === 'unverified' || r.level === 'unknown') {
        add(warnings, {
          rule: 'R3-unverified-read-without-fallback-warning',
          severity: 'warning',
          message: `未实证标记在非诊断上下文中被读取：${fmt}；需确认是显式回退 + 告警通道，或仅作解析保留`,
          file: r.file, line: r.line, semanticId: r.semanticId,
        })
      }
    }
  }

  // B：PROVISIONAL_FALLBACKS 直接读取绕过告警
  let fallbackConsumed = 0
  let fallbackNoConsumer = []
  for (const f of fallbacks) {
    if (f.consumers.length === 0) fallbackNoConsumer.push(f.key)
    for (const c of f.consumers) {
      if (c.kind === 'direct-read-no-warning') {
        add(warnings, {
          rule: 'R4-fallback-direct-read-without-warning',
          severity: 'warning',
          message: `PROVISIONAL_FALLBACKS 键 ${f.key} 在 ${c.file}:${c.line} 被直接读取且未见警告/回退登记（应经 resolveCoef 走 warnings/fallbackUsed 或补 warnOnce）`,
          file: c.file, line: c.line, semanticId: f.key,
        })
      } else if (c.kind !== 'reference' && c.file !== 'web-client/src/data-pvf/combat.ts') {
        fallbackConsumed++
      }
    }
    if (!f.registered && f.consumers.length > 0) {
      // PROVISIONAL_FALLBACKS 本身即「显式回退登记表」；证据表未逐键登记只作 info，供 t57 审计补充逐项实证等级
      add(infos, {
        rule: 'INFO-fallback-key-not-in-evidence',
        severity: 'info',
        message: `PROVISIONAL_FALLBACKS 键 ${f.key}（值 ${f.value}）未在 pvf-semantics-evidence.json 逐键登记（已有回退表来源：combat.ts 定义；t57 审计可补充等级/独立证据）`,
        file: 'web-client/src/data-pvf/combat.ts', line: f.defLine, semanticId: f.key,
      })
    }
  }
  if (fallbackNoConsumer.length) {
    add(infos, { rule: 'INFO-fallback-keys-with-no-static-consumer', severity: 'info', message: `PROVISIONAL_FALLBACKS 中 ${fallbackNoConsumer.length} 个键在扫描文件内无静态消费点（可能为纯登记/动态 key）：${fallbackNoConsumer.slice(0, 12).join(', ')}${fallbackNoConsumer.length > 12 ? ' …' : ''}` })
  }

  // C：magic 数值
  const codeMagic = magic.filter((m) => m.where === 'code')
  const commentMagic = magic.filter((m) => m.where === 'comment')
  const byFile = {}
  for (const m of codeMagic) byFile[m.file] = (byFile[m.file] ?? 0) + 1
  // 高频数值（出现 > 3 次且没有登记）→ 仅 info；不在本轮阻断（按 t58 验收：门禁输出清单）
  const magicValues = {}
  for (const m of codeMagic) magicValues[m.value] = (magicValues[m.value] ?? 0) + 1
  add(infos, {
    rule: 'INFO-magic-numbers-summary', severity: 'info',
    message: `硬编码 magic 数值：代码命中 ${codeMagic.length} 处（注释 ${commentMagic.length} 处）；按文件 ${JSON.stringify(byFile)}；按数值 ${JSON.stringify(magicValues)}`,
  })

  // D：未登记证据的语义（来自证据表之外的已知语义 ID 不做猜测；仅对扫描到的语义提示）
  const consumedIds = new Set(consumed.map((r) => r.semanticId))
  const evidenceMissing = evidence.entries.length === 0
  if (evidenceMissing) add(warnings, { rule: 'R6-evidence-missing', severity: 'warning', message: '证据表为空/不可读：门禁退化为仅清单模式，无法判定实证等级' })

  return { blockers, warnings, infos, stats: { consumedSemantics: consumed.length, fallbacks: fallbacks.length, fallbackConsumed, codeMagic: codeMagic.length, commentMagic: commentMagic.length } }
}

// ---- 演示：t49 事故夹具（等价片段，重建自 t55 撤销说明；原 t49 代码已不在工作树）----
const DEMO_T49_SOURCE = `// t58 演示夹具：t49 旧行为「.map [fixed] → 原地不追击」（等价片段；原 t49 代码已被 t55 撤销，此处按 t55 注释与 t49 复审记录重建，仅用于门禁演示）
export function t49LegacyChase(live: { fixed: boolean }, m: { state: string; aiChasing: boolean }, decision: { dx: number; dy: number }) {
  if (live.fixed) {
    m.state = 'stay'
    m.aiChasing = false
    decision.dx = 0
    decision.dy = 0
    return
  }
  m.state = 'move'
  m.aiChasing = true
}
`
const DEMO_T55_SOURCE = `// t58 演示夹具：t55 修复后的正确形态（fixed 仅诊断，不限制移动）
export function t55FixedDiagnostic(live: { fixed: boolean; monsterId: number }, m: { state: string }, warn: (k: string, msg: string) => void) {
  m.state = 'move'
  if (live.fixed === true) {
    warn('t55:fixed-not-immobile:' + live.monsterId, '[t55] 怪物带 .map [fixed]：语义未实证，按普通怪物移动（诊断）')
  }
}
`

function runDemo(evidence, threshold) {
  // 与主扫描共用 scanSourceText（同一套视图/过滤/上下文判定），避免演示与生产扫描口径漂移
  const fakeName = (label, src) => ({ label, src, ...scanSourceText(label, src, evidence) })
  const t49 = fakeName('fixtures/t49-fixed-misuse.ts', DEMO_T49_SOURCE)
  const t55 = fakeName('fixtures/t55-fixed-diagnostic.ts', DEMO_T55_SOURCE)
  // 分析 t49（复用 analyze 的核心，用合成 consumed）
  const consumed = t49.hits.map((h) => ({ ...h, file: t49.label, context: h.context }))
  const a49 = analyze({ consumed, fallbacks: [], magic: [], evidence, threshold })
  const blockers49 = a49.blockers
  const t49FixedHit = t49.hits.find((h) => h.semanticId === 'map.monster.fixed' && h.context === 'restrictive')
  const t49Verdict = blockers49.length > 0 ? 'BLOCKED' : 'NOT_BLOCKED'
  const t55Consumed = t55.hits.map((h) => ({ ...h, file: t55.label }))
  const a55 = analyze({ consumed: t55Consumed, fallbacks: [], magic: [], evidence, threshold })
  const t55Verdict = a55.blockers.length > 0 ? 'BLOCKED' : 'PASS'
  const fixedEntry = evidence.entries.find((e) => e.id === 'map.monster.fixed')
  const coverage = t49FixedHit ? t49FixedHit.coverage : (fixedEntry?.ratio ?? null)
  const coverageSource = t49FixedHit
    ? (t49FixedHit.coverageNote ?? fixedEntry?.coverageNote ?? t49FixedHit.coverageSource ?? '')
    : (fixedEntry?.coverageNote ?? fixedEntry?.coverageSource ?? '')
  const coverageRef = fixedEntry?.coverageSource ?? t49FixedHit?.coverageSource ?? '?'
  return {
    schemaVersion: '1.0', generatedAt: new Date().toISOString(),
    demo: 't49-fixed-misuse',
    description: '若按本门禁，t49 把 .map [fixed] 当「原地不追击」的旧代码是否被拦截',
    evidenceFile: evidence.file,
    input: {
      fixtureT49: 'web-client/scripts/audit/fixtures/t49-fixed-misuse.ts（重建等价片段）',
      fixtureT55: 'web-client/scripts/audit/fixtures/t55-fixed-diagnostic.ts',
      evidenceFile: evidence.file,
      evidence: `map.monster.fixed（原表 id ${fixedEntry?.rawId ?? '?'}）: level=${fixedEntry?.level ?? '?'}, coverage=${coverage != null ? +(coverage * 100).toFixed(2) + '%' : '?'}（来源 ${coverageRef}：${coverageSource || '?'}）, prohibitedPatterns=[${(fixedEntry?.prohibitedPatterns ?? []).join(', ')}]`,
    },
    t49: { verdict: t49Verdict, exitCode: blockers49.length ? 2 : 0, coveragePercent: coverage != null ? +(coverage * 100).toFixed(2) : null, coverageRaw: coverage, coverageSource: coverageSource || '?', hits: t49.hits, ignored: t49.ignored, blockers: blockers49, warnings: a49.warnings },
    t55: { verdict: t55Verdict, exitCode: a55.blockers.length ? 2 : 0, hits: t55.hits, blockers: a55.blockers, warnings: a55.warnings },
  }
}

// ---- 主流程 ----
function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    console.log('用法: node web-client/scripts/audit/scan-unverified-semantics.mjs [--root <repo>] [--out <file>] [--evidence <json>] [--json] [--strict] [--demo t49] [--files a,b,c]')
    console.log('退出码: 0=无 blocker（可有 warning） 2=存在 blocker（或 --strict 且有 warning） 1=输入/运行错误')
    process.exit(0)
  }
  const root = args.root
  const evidence = loadEvidence(root, args.evidence)
  if (evidence.error) {
    console.error('[scan-unverified-semantics] ' + evidence.error)
    process.exit(1)
  }
  const threshold = evidence.threshold
  if (args.demo === 't49') {
    const demo = runDemo(evidence, threshold)
    const out = args.out
    if (out) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(demo, null, 2) + '\n') }
    if (args.json) console.log(JSON.stringify(demo, null, 2))
    else printDemo(demo)
    process.exit(demo.t49.exitCode)
  }
  // t76：默认不再依赖手写清单（R5-04 盲区）——全量发现 web-client/src 下所有 .ts；
  // `--files` 仍可覆盖（测试/单文件回归）。DEFAULT_* 常量保留供文档/兼容引用。
  // t76：默认 = 扩展后的 DEFAULT 清单（含 t75/R5-04 指出的 5 个盲区文件），并把「未在扫描清单内的源文件」作为 coverage finding；
  // `--all-src` 走全量发现（彻底全量覆盖，耗时较长）；`--files` 仍可覆盖（测试/单文件回归）。
  const discoveredAll = discoverSrcFiles(root)
  const files = args.files ?? (args.allSrc ? discoveredAll : DEFAULT_SCAN_FILES)
  const srcFiles = args.files ?? (args.allSrc ? discoveredAll : DEFAULT_SRC_FILES)
  const coverage = coverageOf(root, srcFiles)
  const consumedRes = scanConsumedSemantics(root, srcFiles, evidence)
  const consumed = consumedRes.rows
  const ignoredHits = consumedRes.ignored
  const fallbacks = scanProvisionalFallbacks(root, evidence)
  const magic = scanMagicNumbers(root, files)
  const result = analyze({ consumed, fallbacks, magic, evidence, threshold })
  if (coverage.missing.length > 0) {
    // 未在扫描清单内的源文件本身是 finding（R5-04 类盲区；info：默认全量覆盖/扩展清单时不触发）。
    result.infos.push({
      rule: 'INFO-source-files-not-in-scan-list', severity: 'info',
      message: `未纳入本次扫描清单的源文件 ${coverage.missing.length} 个（R5-04 盲区清单，可用 --all-src 全量覆盖）：${coverage.missing.slice(0, 12).join(', ')}${coverage.missing.length > 12 ? ' …' : ''}`,
    })
  }
  const ignoredSummary = {}
  for (const ig of ignoredHits) {
    const k = `${ig.semanticId}｜${ig.reason}`
    ignoredSummary[k] = (ignoredSummary[k] ?? 0) + 1
  }
  const evidenceHighFrequency = evidence.rawData && evidence.rawData.highFrequency
    ? { monsterRowTotal: evidence.rawData.highFrequency.monsterRowTotal ?? null, flags: evidence.rawData.highFrequency.flags ?? null, stkFields: evidence.rawData.highFrequency.stkFields ?? null }
    : null
  const ignoredSummary2 = ignoredSummary
  const report = {
    schemaVersion: '1.0',
    generatedAt: new Date().toISOString(),
    tool: 'web-client/scripts/audit/scan-unverified-semantics.mjs',
    root,
    evidenceFile: evidence.file,
    evidenceProfile: { entries: evidence.entries.length, highFrequency: evidenceHighFrequency, provFallbackRegistered: evidence.provRegistered ? evidence.provRegistered.size : 0 },
    coverage: { discovered: coverage.discovered, scanned: coverage.scanned, missing: coverage.missing, extra: coverage.extra },
    thresholds: { highFrequency: threshold, rules: ['R1-unverified-used-as-behavior', 'R2-high-frequency-marker-restricts-gameplay', 'R3-unverified-read-without-fallback-warning', 'R4-fallback-direct-read-without-warning', 'R5-fallback-key-unregistered-in-evidence', 'R6-evidence-missing'] },
    summary: { blockers: result.blockers.length, warnings: result.warnings.length, infos: result.infos.length, ...result.stats, ignoredHits: ignoredHits.length },
    blockers: result.blockers, warnings: result.warnings, infos: result.infos,
    ignoredSummary: ignoredSummary2, ignoredHits,
    consumedSemantics: consumed, provisionalFallbacks: fallbacks, magicNumbers: magic,
  }
  if (args.out) { fs.mkdirSync(path.dirname(args.out), { recursive: true }); fs.writeFileSync(args.out, JSON.stringify(report, null, 2) + '\n') }
  if (args.json) console.log(JSON.stringify(report, null, 2))
  else if (!args.quiet) printReport(report)
  const fail = result.blockers.length > 0 || (args.strict && result.warnings.length > 0)
  process.exit(fail ? 2 : 0)
}

function printReport(r) {
  const L = []
  L.push('=== t58 未实证语义只读门禁报告 ===')
  L.push(`证据表: ${r.evidenceFile}（高频阈值 ${r.thresholds.highFrequency}）`)
  L.push(`汇总: blockers=${r.summary.blockers} warnings=${r.summary.warnings} infos=${r.summary.infos} | 消费语义点=${r.summary.consumedSemantics} 回退键=${r.summary.fallbacks} magic代码命中=${r.summary.codeMagic}（注释 ${r.summary.commentMagic}）| 收窄忽略=${r.summary.ignoredHits ?? 0}`)
  L.push('')
  L.push('--- BLOCKERS（必须修复；未实证/高频标记被当限制性行为）---')
  if (!r.blockers.length) L.push('（无）')
  for (const b of r.blockers) L.push(`[BLOCKER ${b.rule}] ${b.message}`)
  L.push('')
  L.push('--- WARNINGS（需复审确认/登记）---')
  if (!r.warnings.length) L.push('（无）')
  for (const w of r.warnings) L.push(`[WARN ${w.rule}] ${w.message}`)
  L.push('')
  L.push('--- 被消费的 PVF 标记/字段（非 parse 定义）---')
  for (const c of r.consumedSemantics.filter((x) => x.context !== 'parse-definition')) {
    L.push(`- ${c.semantic} [${c.level}] ${c.context} @ ${c.file}:${c.line} | ${c.snippet}`)
  }
  L.push('')
  L.push('--- PROVISIONAL_FALLBACKS 消费点（仅列有消费者/未登记）---')
  for (const f of r.provisionalFallbacks) {
    if (f.consumers.length === 0 && f.registered) continue
    L.push(`- ${f.key} = ${f.value} (registered=${f.registered}${f.evidenceLevel ? '/' + f.evidenceLevel : ''}) 消费: ${f.consumers.map((c) => `${c.file}:${c.line}(${c.kind})`).join(' ; ') || '（无静态消费点）'}`)
  }
  L.push('')
  L.push('--- 硬编码 magic 数值清单（代码命中，前 40 条）---')
  for (const m of r.magicNumbers.filter((x) => x.where === 'code').slice(0, 40)) L.push(`- ${m.value} @ ${m.file}:${m.line} | ${m.snippet}`)
  L.push('')
  L.push('--- t67 收窄忽略命中汇总（不算消费、不计 warning；全量见 JSON ignoredHits）---')
  for (const [k, v] of Object.entries(r.ignoredSummary || {})) L.push(`- ${k}: ${v}`)
  L.push('')
  console.log(L.join('\n'))
}

function printDemo(d) {
  const hit0 = d.t49.hits.find((h) => h.semanticId === 'map.monster.fixed') || d.t49.hits[0] || {}
  console.log('=== t58/t67 门禁演示：t49 事故（[fixed] 当「原地不追击」）是否会被拦截 ===')
  console.log(`证据表（--demo 实际读取）：${d.evidenceFile}`)
  console.log(`map.monster.fixed：level=${hit0.level ?? '?'}；覆盖率 ${d.t49.coveragePercent}%（${d.t49.coverageSource}）≥ 90% 阈值；prohibitedPatterns=[${(hit0.prohibited || []).join(', ')}]`)
  console.log('')
  console.log(`t49 旧代码夹具判定：${d.t49.verdict}（exitCode=${d.t49.exitCode}）`)
  for (const b of d.t49.blockers) console.log(`  [BLOCKER ${b.rule}] ${b.message}`)
  console.log('')
  console.log(`t55 修复后夹具（fixed 仅诊断）判定：${d.t55.verdict}（exitCode=${d.t55.exitCode}）`)
  if (!d.t55.blockers.length) console.log('  （无 blocker：诊断专用 warnOnce 上下文不被判为限制行为）')
  for (const b of d.t55.blockers) console.log(`  [BLOCKER ${b.rule}] ${b.message}`)
}

main()
