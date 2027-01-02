// 从 docs/compare/web-vs-pc.md 提取差异矩阵条目（ID / 子系统 / 优先级 / 验收方法）。
// 输出 JSON：{ items: [{ id, subsystem, priority, acceptance }] }
// 用法：node web-client/scripts/acceptance/extract-matrix.mjs [--json out.json] [--doc path]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

function parseArgs(argv) {
  const out = { doc: path.join(REPO_ROOT, 'docs', 'compare', 'web-vs-pc.md'), json: '' }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--doc') out.doc = argv[++i]
    else if (argv[i] === '--json') out.json = argv[++i]
  }
  return out
}

// 按 | 切分 markdown 表格行（忽略 --- 行与表头）
function splitRow(line) {
  const trimmed = line.trim()
  if (!trimmed.startsWith('|')) return null
  const cells = []
  let cur = ''
  let esc = false
  const body = trimmed.replace(/^\|/, '').replace(/\|$/, '')
  // 注意：文档中单元格可能含 `\|` 转义或代码块内管道；这里按文档约定「表格管道已修正」直接切分
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]
    if (ch === '\\' && body[i + 1] === '|') {
      cur += '|'
      i++
      continue
    }
    if (ch === '|') {
      cells.push(cur.trim())
      cur = ''
    } else {
      cur += ch
    }
  }
  cells.push(cur.trim())
  return cells
}

// 优先级：从单元格中识别 P0/P1/P2（优先级列通常是第 6 列；这里对全行做兜底识别）
function findPriority(cells) {
  // 常见格式：优先级列（第 6 列）为 P0 / P1 / P2 / P0（…）等
  const candidates = [cells[5], cells[4], cells[6], ...cells].filter(Boolean)
  for (const c of candidates) {
    const m = /\bP([012])\b/.exec(c)
    if (m) return `P${m[1]}`
  }
  return ''
}

const ID_RE = /^[A-Z][A-Z0-9]*-\d+$/

function main() {
  const args = parseArgs(process.argv.slice(2))
  const text = fs.readFileSync(args.doc, 'utf8')
  const lines = text.split(/\r?\n/)
  const items = []
  const seen = new Map() // id -> item（首次出现为主；重复出现时保留并记录出现次数）
  let inTable = false
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li]
    if (!line.trim().startsWith('|')) {
      inTable = false
      continue
    }
    const cells = splitRow(line)
    if (!cells || cells.length < 3) continue
    // 跳过表头/分隔行
    if (cells.every((c) => /^:?-{2,}:?$/.test(c) || c === '')) continue
    const id = cells[0]
    if (!ID_RE.test(id)) continue
    // 表格共 8 列（ID/子系统/PC实证/Web现状/偏差/优先级/修复建议/验收方法）；某些汇总表列数不同
    const priority = findPriority(cells)
    const item = {
      id,
      subsystem: cells[1] || '',
      priority,
      acceptance: cells[cells.length - 1] || '',
      line: li + 1,
      columns: cells.length,
    }
    if (seen.has(id)) {
      const prev = seen.get(id)
      prev.occurrences = (prev.occurrences || 1) + 1
      // 合并优先级：若任一出现为 P0 则 P0 优先
      if (prev.priority !== 'P0' && priority === 'P0') prev.priority = 'P0'
      continue
    }
    item.occurrences = 1
    seen.set(id, item)
    items.push(item)
  }
  const counts = { P0: 0, P1: 0, P2: 0, '': 0 }
  for (const it of items) counts[it.priority || ''] = (counts[it.priority || ''] || 0) + 1
  const result = {
    doc: path.relative(REPO_ROOT, args.doc).replace(/\\/g, '/'),
    extractedAt: new Date().toISOString(),
    total: items.length,
    counts,
    items,
  }
  if (args.json) {
    fs.mkdirSync(path.dirname(path.resolve(args.json)), { recursive: true })
    fs.writeFileSync(args.json, JSON.stringify(result, null, 2))
    console.log(`写入 ${args.json}：${items.length} 条（P0 ${counts.P0} / P1 ${counts.P1} / P2 ${counts.P2} / 未识别 ${counts['']}）`)
  } else {
    console.log(JSON.stringify(counts))
    for (const it of items) console.log(`${it.id}\t${it.priority || '-'}\t${it.subsystem.slice(0, 60)}`)
  }
}

main()
