// PVF 文本脚本通用解析器（.chr/.atk/.mob/.skl 等 CP949 文本 KV 脚本）。
// 规则与 t5 的 web-client/tools/pvf_script_parser.py 对齐（A12 全量 6,065 文件 0 异常）：
//   [key] value   行内键值（kv）
//   [key]         块开始；[/key] 闭合；全文件无 [/key] 的块（如 chr [initial value]、skl [icon]）
//                 在遇到下一个纯 [xxx] 块行时自动结束
//   // 注释        行内/整行；不解析 /* */
//   `...` / <n::k> 值原样保留；语义解析由具体字段解析器完成
import type { PvfDiagnostic } from './types.ts'

export interface PvfKvNode {
  t: 'kv'
  k: string
  v: string
  line: number
}

export interface PvfSecNode {
  t: 'sec'
  k: string
  closed: boolean
  line: number
  items: PvfNode[]
  raw: Array<{ line: number; text: string }>
}

export type PvfNode = PvfKvNode | PvfSecNode

export interface PvfScriptDoc {
  items: PvfNode[]
  /** 顶层不属于任何块的纯文本行（正常脚本应为空）。 */
  loose: string[]
  orphanCloses: number[]
  diagnostics: PvfDiagnostic[]
}

const TAG_RE = /^\[([^\]]+)\]\s*(.*)$/
const CLOSE_RE = /^\[\/([^\]]+)\]\s*$/

/** 去掉 `//` 起的行内注释并 trim（与 t5 split_comment 一致，行号保持原始行号）。 */
export function stripPvfComment(raw: string): string {
  const i = raw.indexOf('//')
  return (i >= 0 ? raw.slice(0, i) : raw).trim()
}

export function parsePvfScript(text: string): PvfScriptDoc {
  const scanned: Array<{ line: number; content: string }> = []
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const content = stripPvfComment(lines[i])
    if (content) scanned.push({ line: i + 1, content })
  }

  const hasClose = new Set<string>()
  for (const s of scanned) {
    const m = CLOSE_RE.exec(s.content)
    if (m) hasClose.add(m[1].trim().toLowerCase())
  }

  const root: PvfSecNode = { t: 'sec', k: '', closed: true, line: 0, items: [], raw: [] }
  const stack: PvfSecNode[] = [root]
  const orphanCloses: number[] = []
  const diagnostics: PvfDiagnostic[] = []

  for (const s of scanned) {
    const close = CLOSE_RE.exec(s.content)
    if (close) {
      const name = close[1].trim().toLowerCase()
      let idx = -1
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].k === name) {
          idx = i
          break
        }
      }
      if (idx < 0) {
        orphanCloses.push(s.line)
        diagnostics.push({ code: 'pvf.orphanClose', level: 'warn', message: `孤立的闭合标签 [/${name}]`, key: name, line: s.line })
      } else {
        stack.length = idx
      }
      continue
    }

    const tag = TAG_RE.exec(s.content)
    if (tag) {
      const key = tag[1].trim().toLowerCase()
      const rest = tag[2].trim()
      if (rest) {
        stack[stack.length - 1].items.push({ t: 'kv', k: key, v: rest, line: s.line })
      } else {
        // 纯 [key] 块行：先关闭自动结束（无 [/key]）的栈顶块
        while (stack.length > 1 && !stack[stack.length - 1].closed) stack.pop()
        const sec: PvfSecNode = { t: 'sec', k: key, closed: hasClose.has(key), line: s.line, items: [], raw: [] }
        stack[stack.length - 1].items.push(sec)
        stack.push(sec)
      }
      continue
    }

    if (stack.length > 1) stack[stack.length - 1].raw.push({ line: s.line, text: s.content })
    else root.raw.push({ line: s.line, text: s.content })
  }

  return { items: root.items, loose: root.raw.map((r) => r.text), orphanCloses, diagnostics }
}

export function topKvs(items: PvfNode[], key?: string): PvfKvNode[] {
  const out: PvfKvNode[] = []
  for (const it of items) {
    if (it.t === 'kv' && (key === undefined || it.k === key)) out.push(it)
  }
  return out
}

export function topSecs(items: PvfNode[], key?: string): PvfSecNode[] {
  const out: PvfSecNode[] = []
  for (const it of items) {
    if (it.t === 'sec' && (key === undefined || it.k === key)) out.push(it)
  }
  return out
}

export function firstKv(items: PvfNode[], key: string): PvfKvNode | undefined {
  for (const it of items) {
    if (it.t === 'kv' && it.k === key) return it
  }
  return undefined
}

export function firstSec(items: PvfNode[], key: string): PvfSecNode | undefined {
  for (const it of items) {
    if (it.t === 'sec' && it.k === key) return it
  }
  return undefined
}

export function rawTexts(sec: PvfSecNode | undefined): string[] {
  if (!sec) return []
  return sec.raw.map((r) => r.text)
}

/** 取第一个反引号包裹内容；去掉外层 `[` `]`（枚举值）。未找到返回 undefined。 */
export function extractEnum(value: string): string | undefined {
  const m = /`([^`]*)`/.exec(value)
  if (!m) return undefined
  return stripEnumBrackets(m[1])
}

export function extractEnums(value: string): string[] {
  const out: string[] = []
  const re = /`([^`]*)`/g
  let m: RegExpExecArray | null
  while ((m = re.exec(value)) !== null) out.push(stripEnumBrackets(m[1]))
  return out
}

export function stripEnumBrackets(raw: string): string {
  let v = raw.trim()
  if (v.startsWith('[') && v.endsWith(']')) v = v.slice(1, -1).trim()
  return v.toLowerCase()
}

/** 取反引号内的字符串路径（可过滤扩展名）。 */
export function extractBacktickStrings(value: string, extFilter?: RegExp): string[] {
  const out: string[] = []
  const re = /`([^`]*)`/g
  let m: RegExpExecArray | null
  while ((m = re.exec(value)) !== null) {
    const s = m[1].trim()
    if (!s) continue
    if (extFilter && !extFilter.test(s)) continue
    out.push(s)
  }
  return out
}

export function unquoteValue(value: string): string {
  let s = value.trim()
  if (s.length >= 2 && s.startsWith('`') && s.endsWith('`')) s = s.slice(1, -1)
  else if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) s = s.slice(1, -1)
  return s.trim()
}

const NUM_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/

/** 严格数字 token 解析（NaN/空串返回 undefined）。 */
export function parseNumberToken(token: string): number | undefined {
  const t = token.trim()
  if (!t || !NUM_RE.test(t)) return undefined
  const n = Number(t)
  return Number.isFinite(n) ? n : undefined
}

/** 取字符串中第一个数字（不要求整串都是数字；用于 `[push aside]` 等数值标签）。 */
export function parseFirstNumber(value: string): number | undefined {
  const m = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(value)
  if (!m) return undefined
  const n = Number(m[0])
  return Number.isFinite(n) ? n : undefined
}

/** 取字符串中全部数字（按出现顺序）。 */
export function extractNumbers(value: string): number[] {
  const out: number[] = []
  const re = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/g
  let m: RegExpExecArray | null
  while ((m = re.exec(value)) !== null) {
    const n = Number(m[0])
    if (Number.isFinite(n)) out.push(n)
  }
  return out
}

/** 按空白切分并解析全部数字（非数字 token 忽略）。 */
export function parseNumberList(value: string): number[] {
  const out: number[] = []
  for (const tok of value.split(/\s+/)) {
    const n = parseNumberToken(tok)
    if (n !== undefined) out.push(n)
  }
  return out
}

/** 一组有序诊断去重（同一 code+key 只保留第一条），避免全量 PVF 下重复告警淹没。 */
export class DiagnosticCollector {
  readonly items: PvfDiagnostic[] = []
  private seen = new Set<string>()
  private limit = 200

  add(d: PvfDiagnostic): void {
    const sig = `${d.code}|${d.key ?? ''}|${d.line ?? ''}`
    if (this.seen.has(sig)) return
    this.seen.add(sig)
    if (this.items.length < this.limit) this.items.push(d)
  }

  warn(code: string, message: string, key?: string, line?: number): void {
    this.add({ code, level: 'warn', message, key, line })
  }

  info(code: string, message: string, key?: string, line?: number): void {
    this.add({ code, level: 'info', message, key, line })
  }
}
