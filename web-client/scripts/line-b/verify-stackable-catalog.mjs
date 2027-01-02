// t61/E-13：真实 PvfCatalog.loadStackable / peekStackable 委托验证（fake ResourceManager + 真实 .stk 夹具）。
// PvfCatalog.ts 用了 TS 参数属性，需转译模式运行：
//   node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs scripts/line-b/verify-stackable-catalog.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PvfCatalog } from '../../src/pvfCatalog.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const FIX = (n) => fs.readFileSync(path.join(here, '../../tests/data-pvf/fixtures', n), 'utf8')

const checks = []
const check = (name, ok, detail = '') => {
  checks.push({ name, ok: !!ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

const texts = new Map([
  ['stackable/bake_grilledoctopus.stk', FIX('stackable-bake_grilledoctopus.stk.txt')],
  ['stackable/apple_gold.stk', FIX('stackable-apple_gold.stk.txt')],
  ['stackable/bad.stk', '[name] `Bad`\n[stackable type] `[waste]` 1\n[hp recovery] `*` 1 2 `myself`\n'],
])
const lst = new Map([
  [1078, 'stackable/bake_grilledoctopus.stk'],
  [1088, 'stackable/apple_gold.stk'],
  [2001, 'stackable/missing.stk'],
  [2002, 'stackable/bad.stk'],
  [2003, 'stackable/throw.stk'],
])
let lstCalls = 0
let lstPath = ''
const res = {
  async readLst(p) {
    lstCalls++
    lstPath = p
    return lst
  },
  async readPvfText(p) {
    if (p === 'stackable/throw.stk') throw new Error('boom')
    return texts.get(p) ?? null
  },
}
const cat = new PvfCatalog(res)

// 1) 读取真实 .stk
const p1 = cat.loadStackable(1078)
check('loadStackable(1078) 返回同一 Promise（缓存）', p1 === cat.loadStackable(1078))
const oct = await p1
check(
  'loadStackable 解析真实 bake_grilledoctopus：waste/950/cool 10000',
  oct && oct.stackableType === 'waste' && oct.stackableTypeCode === 1 && oct.hpRecovery?.op === '+' && oct.hpRecovery?.value === 950 && oct.hpRecovery?.aux === 1000 && oct.hpRecovery?.target === 'myself' && oct.coolTimeMs === 10000 && oct.stackLimit === 1000,
  oct ? `type=${oct.stackableType}/${oct.stackableTypeCode} hp=${oct.hpRecovery?.op}${oct.hpRecovery?.value} cool=${oct.coolTimeMs}` : 'null',
)
check('peekStackable(1078) 就绪返回同一对象', cat.peekStackable(1078) === oct)
check('stackable.lst 只读一次且路径正确', lstCalls === 1 && lstPath === 'stackable/stackable.lst', `calls=${lstCalls} path=${lstPath}`)

// 2) peek 未就绪返回 null 并触发异步加载
check('peekStackable(1088) 未就绪 → null', cat.peekStackable(1088) === null)
const apple = await cat.loadStackable(1088)
check(
  'peek 触发的异步加载完成后可取（apple_gold mp %50）',
  apple && apple.mpRecovery?.op === '%' && apple.mpRecovery?.value === 50 && cat.peekStackable(1088) === apple,
  apple ? `mp=${apple.mpRecovery?.op}${apple.mpRecovery?.value}` : 'null',
)

// 3) notFound / readFailed / 抛错 不 reject
check('loadStackable(999999) → null', (await cat.loadStackable(999999)) === null)
check(
  'dataDiagnostics 含 stackable.notFound（key=999999）',
  cat.dataDiagnostics.some((d) => d.code === 'stackable.notFound' && d.key === '999999'),
)
check('loadStackable(2001) → null（.stk 读取返回 null）', (await cat.loadStackable(2001)) === null)
check(
  'dataDiagnostics 含 stackable.readFailed（missing.stk）',
  cat.dataDiagnostics.some((d) => d.code === 'stackable.readFailed' && String(d.message).includes('stackable/missing.stk')),
)
check('loadStackable(2003) → null（.stk 读取抛错，不 reject）', (await cat.loadStackable(2003)) === null)
check(
  'dataDiagnostics 含 stackable.readFailed（throw.stk）',
  cat.dataDiagnostics.some((d) => d.code === 'stackable.readFailed' && String(d.message).includes('stackable/throw.stk')),
)

// 4) 解析 warn 诊断同步（前缀 stackable:<path>: ）
const bad = await cat.loadStackable(2002)
check('loadStackable(2002) 非法 recovery → hpRecovery undefined', bad !== null && bad.hpRecovery === undefined)
check(
  'dataDiagnostics 含 stackable.badRecovery 且前缀 stackable:stackable/bad.stk: ',
  cat.dataDiagnostics.some((d) => d.code === 'stackable.badRecovery' && String(d.message).startsWith('stackable:stackable/bad.stk: ')),
)

// 5) itemId <= 0 不产生诊断
const before = cat.dataDiagnostics.length
check('loadStackable(0) → null 且不产生诊断', (await cat.loadStackable(0)) === null && cat.dataDiagnostics.length === before)

const failed = checks.filter((c) => !c.ok)
console.log(`\nsummary: ${checks.length - failed.length}/${checks.length} passed; dataDiagnostics=${cat.dataDiagnostics.length}`)
if (failed.length > 0) process.exitCode = 1
