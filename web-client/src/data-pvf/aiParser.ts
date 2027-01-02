// t124（CE-07 第一阶段最小接入；依据 t3 docs/reverse/monster-dungeon-ai.md §3.2/§4.2、t95）：`.ai`（AI 脚本）最小解析与受限求值。
//
// 支持的子集（可证明，其余一律 unknown → 回退现有行为）：
//  - `[ai pattern] ... [/ai pattern]` 内的 `[think] [<cond>] <operands...> [true] ... [false] ... [/think]` 条件树（可嵌套）；
//  - 条件 `[void] \`is the skill in cooltime()\` n`（n=技能/攻击索引；对应 [cooltime]/[attack action] 同索引）；
//  - 叶子 `[return] <int>`（-1=不攻击，>=0=动作/技能号；可单独组成纯 `[return]` 程序，无需 `[think]`）；
//  - `[false]` / `[true]` 任意顺序（真实 `monster/mj/ai/action.ai` 为 [false] 在前）。
// 不支持（保留原文、标记 unknown，不抛错、不误判）：
//  - 其它条件（is target in attack area()、hp、check random()、is attack action enable()、last result、command、my state…）；
//  - `[import ai]`（不递归跟随）、`[return str] \`name\``（字符串返回）、未闭合/未知标签。
// 已知真实样本（只读 PVF 核对）：
//  - botticelli `action.ai`：`[think] [hp] %>=\ 70 → [import ai] first.ai / second.ai` → 本模块判 unknown（hp 不支持）；
//  - chiefmong `action.ai`：`is attack action enable() 0 0` → `is target in attack area()` → `is the skill in cooltime() 2`
//    （true→-1 / false→2）→ 顶层含不支持条件 → unknown；
//  - foreman `action.ai`：`is target in attack area() 100 100 25 25` → `is the skill in cooltime() 0`（true→-1 / false→0）→ unknown；
//  - 29 个「条件全部是 is the skill in cooltime()」的 Action.ai（如 monster/mj/ai/action.ai：skill 8 false→return 8 / true→return -1）可完整求值；
//  - 29 个纯 `[return] int`（无 `[think]`）程序同样可完整求值（26 个 -1、2 个 0、1 个 1；如 shavante/ai/action.ai 的
//    `[return] -1 // 탑승물은 AI 를 사용하지 않습니다!`，shavante 为坐骑/载具）。`ready` 合计 58/470 = 29 cooltime 条件 + 29 纯 return
//    （412 unknown，只读 PVF 独立复算，t129）；`skillChecks=[]` 的纯 return 程序不含冷却判断（**不是**「已检查冷却」）：
//    -1 → 引擎 `actionAiGate='veto'`（不发起攻击），0/1 → allow。
//  - `ready = nodes.length > 0 && unknownCount === 0 && returns.length > 0`（不要求存在 `[think]` 条件；纯 `[return] int` 也 ready）。
// 诚实边界（t3 §4.2）：CNRDAIThink 条件枚举到字符串的映射静态不可确认（比较键为运行时脚本池指针）；本模块只按 PVF 语料
// 释义 `is the skill in cooltime()`（返回值 n 的 skill 冷却中→true），其与 EXE 内枚举的一一对应仍属推断，标 provisional。

/** 一个 `[think]` 条件（第一个 tag 为条件关键字，后跟反引号函数名/操作数）。 */
export interface ActionAiCondition {
  /** 支持的唯一条件：`is the skill in cooltime()`（provisional 语义，见文件头）。 */
  kind: 'skill-in-cooltime' | 'unknown'
  /** 条件关键字（如 void / hp / last result / check random）或函数名（如 is target in attack area）。 */
  name: string
  /** 数字/字符串操作数原文。 */
  args: string[]
  raw: string
}

export type ActionAiNode =
  | { kind: 'think'; cond: ActionAiCondition; then: ActionAiNode[]; else: ActionAiNode[]; raw: string }
  | { kind: 'return'; value: number; raw: string }
  | { kind: 'return-str'; raw: string }
  | { kind: 'import'; file: string; raw: string }
  | { kind: 'unknown'; raw: string }

export interface ActionAiProgram {
  nodes: ActionAiNode[]
  /** true = 整棵树只含受支持节点（所有 think 条件都是 is the skill in cooltime() 且无 unknown/import/return-str）→ 可完整求值。 */
  ready: boolean
  unknownCount: number
  /** 出现过的 `is the skill in cooltime()` 的技能索引（诊断/报告用）。 */
  skillChecks: number[]
  /** 出现过的 `[return] <int>` 值（诊断/报告用）。 */
  returns: number[]
  /** 出现过的 `[import ai]` 目标（诊断/报告用；不跟随）。 */
  imports: string[]
}

export interface AiEvalEnv {
  /** `is the skill in cooltime() n` → 该技能当前是否在冷却中。 */
  isSkillInCooltime: (skillIndex: number) => boolean
}

export type ActionAiEvalResult =
  | { status: 'value'; value: number }
  | { status: 'unknown'; reason: string }

interface AiToken {
  t: 'tag' | 'bt' | 'num' | 'word'
  v: string
}

/** 去注释：`/* ... *\/` 块注释与 `//` 行注释（真实样本含块注释掉的旧 think 树，必须剥掉以免误判）。 */
function stripAiComments(text: string): string {
  let out = text.replace(/\/\*[\s\S]*?\*\//g, ' ')
  // 行注释：只剥反引号之外的 `//`（反引号里是函数名，不含 //；保守按行处理）
  out = out
    .split(/\r?\n/)
    .map((line) => {
      let inBt = false
      for (let i = 0; i < line.length; i++) {
        const c = line[i]
        if (c === '`') inBt = !inBt
        else if (!inBt && c === '/' && line[i + 1] === '/') return line.slice(0, i)
      }
      return line
    })
    .join('\n')
  return out
}

function tokenize(text: string): AiToken[] {
  const toks: AiToken[] = []
  let i = 0
  const n = text.length
  while (i < n) {
    const c = text[i]
    if (c === '[') {
      const j = text.indexOf(']', i + 1)
      if (j < 0) break
      toks.push({ t: 'tag', v: text.slice(i + 1, j).trim() })
      i = j + 1
      continue
    }
    if (c === '`') {
      const j = text.indexOf('`', i + 1)
      if (j < 0) break
      toks.push({ t: 'bt', v: text.slice(i + 1, j) })
      i = j + 1
      continue
    }
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i++
      continue
    }
    const m = /^-?\d+(?:\.\d+)?/.exec(text.slice(i))
    if (m && m[0].length > 0) {
      toks.push({ t: 'num', v: m[0] })
      i += m[0].length
      continue
    }
    // 其它裸词：读到空白或 [ 或 `
    let j = i
    while (j < n && !/[\s\[`]/.test(text[j])) j++
    if (j === i) {
      i++
      continue
    }
    toks.push({ t: 'word', v: text.slice(i, j) })
    i = j
  }
  return toks
}

const BRANCH_STOP = new Set(['true', 'false', '/think', '/ai pattern', 'ai pattern'])

function rawOf(t: AiToken): string {
  if (t.t === 'tag') return `[${t.v}]`
  if (t.t === 'bt') return '`' + t.v + '`'
  return t.v
}

/**
 * 解析 `.ai` 文本为最小 AST（不抛错；无法识别的结构折叠成 unknown 节点并保留原文）。
 * 只解析第一个 `[ai pattern]` 块（没有则把全文当块内容）。
 */
export function parseActionAi(text: string): ActionAiProgram {
  const cleaned = stripAiComments(text)
  const tokens = tokenize(cleaned)
  let pos = 0
  const skillChecks: number[] = []
  const returns: number[] = []
  const imports: string[] = []

  const peek = (): AiToken | undefined => tokens[pos]
  const isTag = (t: AiToken | undefined, name: string): boolean => !!t && t.t === 'tag' && t.v.toLowerCase() === name

  function parseCondition(): ActionAiCondition {
    // 条件 token 从当前位置开始，直到遇到分支/结束标签
    const start = pos
    const condToks: AiToken[] = []
    while (pos < tokens.length) {
      const t = tokens[pos]
      if (t.t === 'tag' && BRANCH_STOP.has(t.v.toLowerCase())) break
      if (t.t === 'tag' && (t.v.toLowerCase() === 'think' || t.v.toLowerCase() === 'return')) break
      condToks.push(t)
      pos++
    }
    const raw = condToks.map(rawOf).join(' ')
    let head = ''
    let funcName = ''
    const args: string[] = []
    let seenHead = false
    for (const t of condToks) {
      if (t.t === 'tag' && !seenHead) {
        head = t.v.toLowerCase()
        seenHead = true
        continue
      }
      if (t.t === 'bt' && !funcName) {
        funcName = t.v.trim()
        continue
      }
      if (t.t === 'num' || t.t === 'bt' || t.t === 'word') args.push(t.v)
    }
    if (head === 'void' && /^is the skill in cooltime\s*\(\s*\)$/i.test(funcName) && args.length >= 1 && /^-?\d+$/.test(args[0])) {
      const idx = parseInt(args[0], 10)
      if (!skillChecks.includes(idx)) skillChecks.push(idx)
      return { kind: 'skill-in-cooltime', name: funcName, args, raw }
    }
    const name = funcName || head || 'unknown'
    return { kind: 'unknown', name, args, raw }
  }

  function parseBranch(stop: Set<string>): ActionAiNode[] {
    const nodes: ActionAiNode[] = []
    while (pos < tokens.length) {
      const t = tokens[pos]
      if (t.t === 'tag' && stop.has(t.v.toLowerCase())) break
      if (t.t === 'tag' && t.v.toLowerCase() === 'think') {
        nodes.push(parseThink())
        continue
      }
      if (t.t === 'tag' && t.v.toLowerCase() === 'return') {
        const startRaw = rawOf(t)
        pos++
        const nx = peek()
        if (nx && nx.t === 'num' && /^-?\d+$/.test(nx.v)) {
          const value = parseInt(nx.v, 10)
          pos++
          if (!returns.includes(value)) returns.push(value)
          nodes.push({ kind: 'return', value, raw: `${startRaw} ${nx.v}` })
        } else if (nx && (nx.t === 'tag' && nx.v.toLowerCase() === 'str')) {
          pos++
          const sv = peek()
          const rawParts = [startRaw, '[str]']
          if (sv && (sv.t === 'bt' || sv.t === 'word')) {
            rawParts.push(rawOf(sv))
            pos++
          }
          nodes.push({ kind: 'return-str', raw: rawParts.join(' ') })
        } else {
          nodes.push({ kind: 'unknown', raw: startRaw })
        }
        continue
      }
      if (t.t === 'tag' && /^(import|impot)\s+ai$/i.test(t.v)) {
        const rawTag = rawOf(t)
        pos++
        const nx = peek()
        if (nx && (nx.t === 'bt' || nx.t === 'word')) {
          imports.push(nx.v)
          pos++
          nodes.push({ kind: 'import', file: nx.v, raw: `${rawTag} ${rawOf(nx)}` })
        } else {
          nodes.push({ kind: 'unknown', raw: rawTag })
        }
        continue
      }
      if (t.t === 'tag' && (t.v.toLowerCase() === 'true' || t.v.toLowerCase() === 'false' || t.v.toLowerCase() === '/think')) {
        // 不属于本分支的边界标签（由上层处理）
        break
      }
      // 其它未知：吸收到下一个 tag 为止作为 raw
      let raw = rawOf(t)
      pos++
      while (pos < tokens.length && tokens[pos].t !== 'tag') {
        raw += ' ' + rawOf(tokens[pos])
        pos++
      }
      nodes.push({ kind: 'unknown', raw })
    }
    return nodes
  }

  function parseThink(): ActionAiNode {
    const startTok = tokens[pos]
    pos++ // consume [think]
    const cond = parseCondition()
    let thenBranch: ActionAiNode[] = []
    let elseBranch: ActionAiNode[] = []
    let sawTrue = false
    let sawFalse = false
    // 分支标签可能任意顺序：逐个处理 [true]/[false] 段，直到 [/think]
    while (pos < tokens.length) {
      const t = tokens[pos]
      if (isTag(t, '/think')) {
        pos++
        break
      }
      if (isTag(t, 'true')) {
        pos++
        sawTrue = true
        thenBranch = thenBranch.concat(parseBranch(new Set(['true', 'false', '/think'])))
        continue
      }
      if (isTag(t, 'false')) {
        pos++
        sawFalse = true
        elseBranch = elseBranch.concat(parseBranch(new Set(['true', 'false', '/think'])))
        continue
      }
      // 条件后直接就是语句（不符合标准形态）→ 归 unknown 落到 else 或终止
      break
    }
    const raw = `${rawOf(startTok)} ${cond.raw}`
    // 缺 true/false 分支的真实样本（如 chiefmong 的 [false] 被注释掉）：缺的分支为空数组；
    // 求值时若走到空分支即 unknown（不猜测）。
    void sawTrue
    void sawFalse
    return { kind: 'think', cond, then: thenBranch, else: elseBranch, raw }
  }

  // 只解析第一个 `[ai pattern]` 块；无该块 → 空程序（ready=false，不猜全文）；块外内容忽略，块内无法识别的 tag 一律计 unknown。
  const nodes: ActionAiNode[] = []
  while (pos < tokens.length && !isTag(tokens[pos], 'ai pattern')) pos++
  if (pos >= tokens.length) {
    // 无 `[ai pattern]` 块 → 空程序（不猜全文；调用方以 ready=false 保持现状）
    return { nodes, ready: false, unknownCount: 0, skillChecks, returns, imports }
  }
  pos++ // 跳过 `[ai pattern]`
  while (pos < tokens.length) {
    const t = tokens[pos]
    if (isTag(t, '/ai pattern')) {
      pos++
      break
    }
    if (isTag(t, 'think')) {
      nodes.push(parseThink())
      continue
    }
    if (isTag(t, 'return')) {
      // 顶层 return
      const sub = parseBranch(new Set(['/ai pattern']))
      nodes.push(...sub)
      if (sub.length === 0) pos++
      continue
    }
    if (t.t === 'tag' && /^(import|impot)\s+ai$/i.test(t.v)) {
      const rawTag = rawOf(t)
      pos++
      const nx = peek()
      if (nx && (nx.t === 'bt' || nx.t === 'word')) {
        imports.push(nx.v)
        pos++
        nodes.push({ kind: 'import', file: nx.v, raw: `${rawTag} ${rawOf(nx)}` })
      } else {
        nodes.push({ kind: 'unknown', raw: rawTag })
      }
      continue
    }
    // 其它（顶层 [true]/[false]、未知 tag、裸词、非 str 的 return 尾巴）→ unknown（吸收到下一个 tag 为止）
    let raw = rawOf(t)
    pos++
    while (pos < tokens.length && tokens[pos].t !== 'tag') {
      raw += ' ' + rawOf(tokens[pos])
      pos++
    }
    nodes.push({ kind: 'unknown', raw })
  }

  const countUnknown = (ns: ActionAiNode[]): number => {
    let c = 0
    for (const nd of ns) {
      if (nd.kind === 'unknown' || nd.kind === 'import' || nd.kind === 'return-str') c++
      else if (nd.kind === 'think') {
        if (nd.cond.kind === 'unknown') c++
        // 缺失 true/false 分支（被注释或未写）→ 走到该分支时无法判定，整树不得标 ready（保守，不误判）
        if (nd.then.length === 0 || nd.else.length === 0) c++
        c += countUnknown(nd.then) + countUnknown(nd.else)
      }
    }
    return c
  }
  const unknownCount = countUnknown(nodes)
  const ready = nodes.length > 0 && unknownCount === 0 && returns.length > 0

  return { nodes, ready, unknownCount, skillChecks, returns, imports }
}

function evalNodes(nodes: ActionAiNode[], env: AiEvalEnv): ActionAiEvalResult {
  for (const nd of nodes) {
    if (nd.kind === 'return') return { status: 'value', value: nd.value }
    if (nd.kind === 'think') {
      if (nd.cond.kind !== 'skill-in-cooltime') {
        return { status: 'unknown', reason: `unsupported condition: ${nd.cond.raw}` }
      }
      const idx = parseInt(nd.cond.args[0], 10)
      const inCool = env.isSkillInCooltime(idx)
      const branch = inCool ? nd.then : nd.else
      if (branch.length === 0) {
        return { status: 'unknown', reason: `empty ${inCool ? 'true' : 'false'} branch for is the skill in cooltime() ${idx}` }
      }
      return evalNodes(branch, env)
    }
    if (nd.kind === 'import') return { status: 'unknown', reason: `import ai not followed: ${nd.file}` }
    if (nd.kind === 'return-str') return { status: 'unknown', reason: `return str not supported: ${nd.raw}` }
    return { status: 'unknown', reason: `unknown node: ${nd.raw}` }
  }
  return { status: 'unknown', reason: 'no return reached' }
}

/**
 * 求值 Action.ai（受限子集）：只对受支持节点返回确定值；任一 unsupported 条件/缺失分支/import → unknown。
 * `ready=false` 时直接 unknown（不回退猜测）。
 */
export function evaluateActionAi(prog: ActionAiProgram, env: AiEvalEnv): ActionAiEvalResult {
  if (!prog.ready) return { status: 'unknown', reason: `program not fully evaluable (unknownCount=${prog.unknownCount})` }
  return evalNodes(prog.nodes, env)
}

/**
 * 从 `.mob [ai pattern]`（难度名 → 路径列表）选 Action.ai 的相对路径。
 * 仅当各难度键的 Action.ai 路径完全一致时才返回（552/654 个 mob 满足）；不一致/缺失 → null（回退现有行为，不猜难度映射）。
 */
export function pickMonsterActionAiPath(aiPattern: Record<string, string[]> | undefined | null): string | null {
  if (!aiPattern) return null
  const keys = Object.keys(aiPattern)
  if (keys.length === 0) return null
  let picked: string | null = null
  for (const k of keys) {
    const list = aiPattern[k]
    if (!Array.isArray(list)) return null
    const hit = list.find((p) => /(^|[\\/])action\.ai$/i.test(p))
    if (!hit) return null
    const norm = hit.replace(/\\/g, '/').toLowerCase()
    if (picked === null) picked = hit
    else if (picked.replace(/\\/g, '/').toLowerCase() !== norm) return null
  }
  return picked
}
