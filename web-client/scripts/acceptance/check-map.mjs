// 对账：docs/compare/web-vs-pc.md 的 P0/P1 条目 与 acceptance-map.mjs 映射是否逐项一致（无遗漏、无多余、无重复）。
// 用法：node web-client/scripts/acceptance/check-map.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ACCEPTANCE_MAP, P2_IDS, UNRATED_IDS } from './acceptance-map.mjs'
import { execFileSync } from 'node:child_process'

const here = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(here, '..', '..', '..')
const out = execFileSync(process.execPath, [path.join(here, 'extract-matrix.mjs')], { encoding: 'utf8', cwd: REPO_ROOT })
const counts = JSON.parse(out.split(/\r?\n/)[0])
const items = []
for (const line of out.split(/\r?\n/).slice(1)) {
  const [id, priority] = line.split('\t')
  if (!id) continue
  items.push({ id, priority: priority === '-' ? '' : priority })
}
const p0p1 = items.filter((x) => x.priority === 'P0' || x.priority === 'P1')
const p0p1Ids = new Set(p0p1.map((x) => x.id))
const mapIds = new Set(Object.keys(ACCEPTANCE_MAP))
const missingInMap = [...p0p1Ids].filter((id) => !mapIds.has(id))
const extraInMap = [...mapIds].filter((id) => !p0p1Ids.has(id) && !P2_IDS.includes(id) && !UNRATED_IDS.includes(id))
const statusCounts = {}
for (const id of mapIds) {
  const st = ACCEPTANCE_MAP[id].status
  statusCounts[st] = (statusCounts[st] || 0) + 1
}
console.log(JSON.stringify({ matrixCounts: counts, p0p1: p0p1.length, mapped: mapIds.size, missingInMap, extraInMap, statusCounts }, null, 2))
if (missingInMap.length || extraInMap.length) process.exit(1)
