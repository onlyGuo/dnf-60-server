// t58/t67 门禁回归自检（独立 node:test；不改冻结的 tests/acceptance / physics / baseline 断言）。
// 运行：node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs
// 覆盖：t49 事故夹具被拦截（反例回归）、t55 正确形态通过、当前工作区无 blocker、strict 语义、证据表与报告分节；
//       t67：t56 权威表适配（--demo 读 t56 表仍 R1+R2）、R3 收窄（import type / 字符串 / 对象键不误报、真实读取仍报、.stk 范围限制）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..', '..')
const script = path.join(here, 'scan-unverified-semantics.mjs')
const reportPath = path.join(here, 'reports', 'unverified-semantics-report.json')
const demoPath = path.join(here, 'reports', 'demo-t49.json')

function run(args) {
  return spawnSync(process.execPath, [script, ...args], { cwd: repo, encoding: 'utf8', timeout: 120000 })
}

test('t58 反例回归：t49 旧形态（[fixed] → 原地不追击）被门禁拦截（exit 2，R1+R2 blocker）', () => {
  fs.mkdirSync(path.dirname(demoPath), { recursive: true })
  const res = run(['--demo', 't49', '--out', demoPath, '--quiet'])
  assert.equal(res.status, 2, `demo 退出码应为 2，实际 ${res.status}\n${res.stderr}`)
  const d = JSON.parse(fs.readFileSync(demoPath, 'utf-8'))
  assert.equal(d.t49.verdict, 'BLOCKED')
  assert.equal(d.t49.exitCode, 2)
  const rules = d.t49.blockers.map((b) => b.rule)
  assert.ok(rules.includes('R1-unverified-used-as-behavior'), '应含 R1 blocker')
  assert.ok(rules.includes('R2-high-frequency-marker-restricts-gameplay'), '应含 R2 高频 blocker')
  assert.ok(d.t49.coveragePercent >= 90, '覆盖率应 ≥ 90%')
  assert.ok(Math.abs(d.t49.coveragePercent - 99.98) < 0.01, '覆盖率应为 99.98%（16,219/16,222）')
  assert.ok(d.t49.hits.some((h) => h.semanticId === 'map.monster.fixed' && h.context === 'restrictive'), '应命中 restrictive 上下文')
})

test('t58 反例回归：t55 正确形态（fixed 仅诊断 warnOnce）通过（无 blocker）', () => {
  const d = JSON.parse(fs.readFileSync(demoPath, 'utf-8'))
  assert.equal(d.t55.verdict, 'PASS')
  assert.equal(d.t55.exitCode, 0)
  assert.equal(d.t55.blockers.length, 0)
})

test('t58 当前工作区扫描：无 blocker（exit 0），报告含四个分节', () => {
  fs.mkdirSync(path.dirname(reportPath), { recursive: true })
  const res = run(['--out', reportPath, '--quiet'])
  assert.equal(res.status, 0, `扫描退出码应为 0（当前工作树 t55 修复后），实际 ${res.status}\n${res.stderr}`)
  const r = JSON.parse(fs.readFileSync(reportPath, 'utf-8'))
  assert.equal(r.summary.blockers, 0)
  assert.ok(r.evidenceFile && fs.existsSync(r.evidenceFile), '证据表文件应存在')
  assert.ok(Array.isArray(r.consumedSemantics) && r.consumedSemantics.length > 0, '应有被消费语义清单')
  assert.ok(Array.isArray(r.provisionalFallbacks) && r.provisionalFallbacks.length >= 70, `PROVISIONAL_FALLBACKS 键数应 >= 70（实测 ${r.provisionalFallbacks?.length}）`)
  assert.ok(Array.isArray(r.magicNumbers) && r.magicNumbers.length > 0, '应有 magic 数值命中')
  assert.ok(r.magicNumbers.some((m) => m.where === 'code'), '应有 code 命中')
  assert.ok(r.magicNumbers.some((m) => m.where === 'comment'), '应有 comment 命中（区分代码/注释）')
  // 关键回归：fixed 在当前工作树不得被列为 restrictive blocker；仅诊断/读取
  assert.ok(!r.blockers.some((b) => b.semanticId === 'map.monster.fixed'), '当前工作树不应再出现 map.monster.fixed 的 blocker')
  // 证据表覆盖核心事故标记
  assert.ok(r.consumedSemantics.some((c) => c.semanticId === 'map.monster.fixed'), '应扫描到 map.monster.fixed 消费点')
})

test('t58/t67 --strict 语义：按当前 warning 动态判定（有 warning→2；t66 清零后无 warning→0）', () => {
  // t67 说明：原断言写死 --strict exit 2 是因为 t66 未修 B-01 前仍有 3 条真实 R4 warning；
  // t66 已完成、R3 误报已收窄，当前工作树 warnings=0 → --strict 必须 exit 0。保留「warning 可作门限」语义：
  const out = path.join(os.tmpdir(), `t67-strict-scan-${process.pid}.json`)
  const scan = run(['--out', out, '--quiet'])
  assert.equal(scan.status, 0)
  const r = JSON.parse(fs.readFileSync(out, 'utf-8'))
  fs.rmSync(out, { force: true })
  const res = run(['--strict', '--quiet'])
  if (r.summary.warnings > 0) {
    assert.equal(res.status, 2, `--strict 在存在 warning（${r.summary.warnings} 条）时应返回 2，实际 ${res.status}`)
  } else {
    assert.equal(res.status, 0, `--strict 在无 warning（blockers=${r.summary.blockers}）时应返回 0，实际 ${res.status}`)
  }
})

test('t58 证据表种子：fixed 为 unverified、≥90%、独立来源 ≥2、含禁止模式', () => {
  const ev = JSON.parse(fs.readFileSync(path.join(repo, 'docs', 'design', 'examples', 'pvf-semantics-evidence.json'), 'utf-8'))
  const fixed = ev.entries.find((e) => e.id === 'map.monster.fixed')
  assert.ok(fixed, '证据表应含 map.monster.fixed')
  assert.equal(fixed.evidenceLevel, 'unverified')
  assert.ok(fixed.coverage && fixed.coverage.ratio >= 0.9, 'coverage.ratio 应 >= 0.9')
  assert.ok(fixed.coverage.present === 16219 && fixed.coverage.total === 16222, '计数应为 16,219/16,222（t3 行统计）')
  assert.ok(fixed.independentSources >= 2, '独立来源应 >= 2')
  assert.ok(Array.isArray(fixed.prohibitedPatterns) && fixed.prohibitedPatterns.includes('restrict-movement'))
  const ratio = ev.entries.find((e) => e.id === 'map.monster.ratio')
  assert.ok(ratio, '证据表应含 map.monster.ratio')
  assert.equal(ratio.evidenceLevel, 'unverified')
})

test('t58 门禁不改产品源码：扫描前后源码 mtime/内容保持（只读性抽查）', () => {
  const f = path.join(repo, 'web-client', 'src', 'dungeonEngine.ts')
  const before = fs.statSync(f)
  const beforeHash = fs.readFileSync(f)
  const res = run(['--quiet'])
  assert.equal(res.status, 0)
  const after = fs.statSync(f)
  assert.equal(after.mtimeMs, before.mtimeMs, '扫描不应修改源码 mtime')
  assert.ok(Buffer.compare(beforeHash, fs.readFileSync(f)) === 0, '扫描不应修改源码内容')
})

// ---- t67：R3 误报收窄 + t56 权威证据表适配 ----
const AUTHORITY_EVIDENCE = path.join(repo, 'docs', 'audit', 'pvf-semantics-evidence.json')
const SEED_EVIDENCE = path.join(repo, 'docs', 'design', 'examples', 'pvf-semantics-evidence.json')

function mkTmp(prefix) { return fs.mkdtempSync(path.join(os.tmpdir(), prefix)) }
function writeTmp(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const p = path.join(root, rel)
    fs.mkdirSync(path.dirname(p), { recursive: true })
    fs.writeFileSync(p, content)
  }
}
function runTmp(root, filesRel, evidence) {
  const out = path.join(root, 'report.json')
  const res = run(['--root', root, '--evidence', evidence, '--files', filesRel, '--out', out, '--quiet'])
  const report = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf-8')) : null
  return { res, report, out }
}

test('t67 收窄：import type / 类型位置 / 字符串路径 / 对象属性键不算未实证消费（不误报 R3）', () => {
  const tmp = mkTmp('t67-narrow-')
  try {
    writeTmp(tmp, {
      'web-client/src/probe-types.ts': [
        "import type { fixed } from './types.ts'",
        'export interface Probe {',
        '  fixed: boolean',
        '  size: number',
        '}',
        'type Alias = { fixed: boolean }',
        "const label = 'passiveobject/character/gunner/animation/upbullethandcannon.ani'",
        'const style = { size: 11 }',
        'export const keep = label.length',
        '',
      ].join('\n'),
    })
    const { res, report } = runTmp(tmp, 'web-client/src/probe-types.ts', AUTHORITY_EVIDENCE)
    assert.equal(res.status, 0, `应 exit 0（无 blocker）；stderr=${res.stderr}`)
    assert.ok(report, '应输出报告')
    assert.equal(report.summary.blockers, 0)
    assert.equal(report.summary.warnings, 0, `类型/字符串/对象键位置不得产生 R3 warning；实际=${JSON.stringify(report.warnings.map((w) => w.semanticId))}`)
    const consumedIds = report.consumedSemantics.map((c) => c.semanticId)
    for (const id of ['map.type', 'map.monster.fixed', 'map.passive_object', 'dgn.size']) {
      assert.ok(!consumedIds.includes(id), `${id} 不应被记为消费点`)
    }
    const ignored = report.ignoredHits
    assert.ok(ignored.some((i) => i.semanticId === 'map.type' && /import\/export 语句/.test(i.reason)), 'import type 的 type 关键字应记为 ignored（import/export 语句）')
    assert.ok(ignored.some((i) => i.semanticId === 'map.monster.fixed' && /import\/export 语句/.test(i.reason)), 'import 行内的 fixed 标识符应记为 ignored（import 行）')
    assert.ok(ignored.some((i) => i.semanticId === 'map.passive_object' && /字符串字面量/.test(i.reason)), '字符串路径 passiveobject 应记为 ignored（字符串字面量）')
    assert.ok(ignored.some((i) => i.semanticId === 'dgn.size' && /非读取出现/.test(i.reason)), '对象属性键 size 应记为 ignored（非读取出现）')
    assert.ok(ignored.some((i) => i.semanticId === 'map.monster.fixed' && /非读取出现/.test(i.reason)), '类型位置 fixed 应记为 ignored（非读取出现）')
  } finally { fs.rmSync(tmp, { recursive: true, force: true }) }
})

test('t67 收窄：真实读取未实证标识符且无诊断/回退告警仍报 R3 warning（--strict 返回 2）', () => {
  const tmp = mkTmp('t67-read-')
  try {
    writeTmp(tmp, {
      'web-client/src/probe-read.ts': [
        'export function probeRead(src: { isFixed?: boolean }): boolean {',
        '  const flag = src.isFixed === true',
        '  return flag',
        '}',
        '',
      ].join('\n'),
    })
    const { res, report } = runTmp(tmp, 'web-client/src/probe-read.ts', AUTHORITY_EVIDENCE)
    assert.equal(res.status, 0, 'warning 不改变 exit（0）')
    assert.equal(report.summary.blockers, 0)
    const w = report.warnings.filter((x) => x.rule === 'R3-unverified-read-without-fallback-warning' && x.semanticId === 'map.monster.fixed')
    assert.ok(w.length >= 1, `真实读取 src.isFixed 应报 R3；实际 warnings=${JSON.stringify(report.warnings)}`)
    assert.ok(report.consumedSemantics.some((c) => c.semanticId === 'map.monster.fixed' && c.context === 'read' && c.file === 'web-client/src/probe-read.ts'))
    const strict = run(['--root', tmp, '--evidence', AUTHORITY_EVIDENCE, '--files', 'web-client/src/probe-read.ts', '--strict', '--quiet'])
    assert.equal(strict.status, 2, '存在真实 warning 时 --strict 应为 2')
  } finally { fs.rmSync(tmp, { recursive: true, force: true }) }
})

test('t67 收窄：.stk 条目按证据 web.parse/web.consume 文件范围限制，诊断上下文（parts.push）不算行为读取', () => {
  const tmp = mkTmp('t67-stk-')
  try {
    writeTmp(tmp, {
      'web-client/src/data/consumableEffect.ts': [
        'export function describeStackableGates(src: { usablePeriod?: number }): string[] {',
        '  const parts: string[] = []',
        '  if (typeof src.usablePeriod === \"number\" && Number.isFinite(src.usablePeriod)) parts.push(`usablePeriod=${src.usablePeriod}`)',
        '  return parts',
        '}',
        '',
      ].join('\n'),
      'web-client/src/skillCode.ts': [
        'export function skillTimer(coolTimeMs: number): number {',
        '  return coolTimeMs',
        '}',
        'export function gate(src: { usablePeriod?: number }): number {',
        '  return src.usablePeriod ?? 0',
        '}',
        '',
      ].join('\n'),
    })
    const { res, report } = runTmp(tmp, 'web-client/src/data/consumableEffect.ts,web-client/src/skillCode.ts', AUTHORITY_EVIDENCE)
    assert.equal(res.status, 0)
    assert.equal(report.summary.warnings, 0, '.stk 同名标识符（skillCode.ts 的 coolTimeMs/usablePeriod）不得报 warning')
    assert.ok(report.consumedSemantics.some((c) => c.semanticId === 'stk.usable_period' && c.file === 'web-client/src/data/consumableEffect.ts' && c.context === 'diagnostic'),
      '证据 web.consume 文件内的 src.usablePeriod 应命中且为 diagnostic（parts.push 诊断）')
    assert.ok(!report.consumedSemantics.some((c) => c.file === 'web-client/src/skillCode.ts' && String(c.semanticId).startsWith('stk.')),
      '.stk 条目不得命中证据 web.parse/web.consume 范围外的文件（同名 coolTimeMs 不算 stk 消费）')
    assert.ok(report.ignoredHits.some((i) => String(i.semanticId).startsWith('stk.') && /\.stk 条目/.test(i.reason)),
      '.stk 范围外命中应记为 ignored（.stk 条目范围原因）')
  } finally { fs.rmSync(tmp, { recursive: true, force: true }) }
})

test('t67 权威表适配：--demo t49 默认读 t56 权威表，BLOCKED exit 2 且 R1+R2 双报、coverage 99.98；t55 PASS', () => {
  assert.ok(fs.existsSync(AUTHORITY_EVIDENCE), 't56 权威表应存在')
  const out = path.join(os.tmpdir(), `t67-demo-auth-${process.pid}.json`)
  try {
    const res = run(['--demo', 't49', '--out', out, '--quiet'])
    assert.equal(res.status, 2, `读 t56 权威表时 --demo t49 应 exit 2，实际 ${res.status}`)
    const d = JSON.parse(fs.readFileSync(out, 'utf-8'))
    assert.equal(path.resolve(d.evidenceFile), path.resolve(AUTHORITY_EVIDENCE), '演示应实际读取 docs/audit/pvf-semantics-evidence.json')
    assert.equal(d.t49.verdict, 'BLOCKED')
    assert.equal(d.t49.exitCode, 2)
    const rules = d.t49.blockers.map((b) => b.rule)
    assert.ok(rules.includes('R1-unverified-used-as-behavior'), '权威表下应含 R1')
    assert.ok(rules.includes('R2-high-frequency-marker-restricts-gameplay'), '权威表下应含 R2（由 highFrequency.flags 推导 99.98%）')
    assert.ok(Math.abs(d.t49.coveragePercent - 99.98) < 0.01, `coveragePercent 应 99.98，实际 ${d.t49.coveragePercent}`)
    assert.ok(/highFrequency\.flags/.test(d.t49.coverageSource), 'coverageSource 应注明来自 highFrequency.flags')
    assert.ok(d.t49.blockers.some((b) => b.rule === 'R2-high-frequency-marker-restricts-gameplay') && /16219|16,219|99\.98/.test(d.t49.blockers.find((b) => b.rule.startsWith('R2')).message), 'R2 消息应含覆盖率来源/百分比')
    assert.ok(d.t49.hits.some((h) => h.semanticId === 'map.monster.fixed' && h.context === 'restrictive'), 'alias 后 semanticId 应为 canonical map.monster.fixed')
    assert.ok(d.input.evidence.includes('gameplay-modifier'), 'unverified 条目应补默认 prohibitedPatterns（含 gameplay-modifier）')
    assert.equal(d.t55.verdict, 'PASS')
    assert.equal(d.t55.exitCode, 0)
    assert.equal(d.t55.blockers.length, 0)
  } finally { fs.rmSync(out, { force: true }) }
})

test('t67 种子表演示不退化：--evidence docs/design/examples/… --demo t49 仍 BLOCKED exit 2（R1+R2、99.98%）、t55 PASS', () => {
  const out = path.join(os.tmpdir(), `t67-demo-seed-${process.pid}.json`)
  try {
    const res = run(['--evidence', SEED_EVIDENCE, '--demo', 't49', '--out', out, '--quiet'])
    assert.equal(res.status, 2, `种子表 --demo t49 应 exit 2，实际 ${res.status}`)
    const d = JSON.parse(fs.readFileSync(out, 'utf-8'))
    assert.equal(path.resolve(d.evidenceFile), path.resolve(SEED_EVIDENCE))
    assert.equal(d.t49.verdict, 'BLOCKED')
    const rules = d.t49.blockers.map((b) => b.rule)
    assert.ok(rules.includes('R1-unverified-used-as-behavior'))
    assert.ok(rules.includes('R2-high-frequency-marker-restricts-gameplay'))
    assert.ok(Math.abs(d.t49.coveragePercent - 99.98) < 0.01)
    assert.ok(d.t49.hits.some((h) => h.semanticId === 'map.monster.fixed' && h.context === 'restrictive'))
    assert.equal(d.t55.verdict, 'PASS')
  } finally { fs.rmSync(out, { force: true }) }
})

// ---- t76：行为漂移 / 量级巡检 / 扫描盲区 ----
const behaviorScript = path.join(here, 'scan-behavior-drift.mjs')
function runBehavior(args) {
  return spawnSync(process.execPath, [behaviorScript, ...args], { cwd: repo, encoding: 'utf8', timeout: 300000 })
}

test('t76 反例回归：t48 旧形态（toPx 回退 1.0 仅告警、旧 clamp 被移除、moveSpeed 直消费 px/s）→ R9 行为漂移 blocker（exit 2）', () => {
  const out = path.join(os.tmpdir(), `t76-demo-t48-${process.pid}.json`)
  try {
    const res = runBehavior(['--demo', 't48', '--out', out, '--quiet'])
    assert.equal(res.status, 2, `t48 旧形态应 exit 2，实际 ${res.status}\n${res.stderr}`)
    const d = JSON.parse(fs.readFileSync(out, 'utf-8'))
    assert.equal(d.demo, 't48-move-speed-direct')
    const rules = d.blockers.map((b) => b.rule)
    assert.ok(rules.includes('R9-behavior-drift'), `应含 R9 行为漂移 blocker；实际=${JSON.stringify(rules)}`)
    const st = d.models['monster.moveSpeed'].stats
    assert.ok(st.driftSamples >= 900, `t48 旧形态应有大量漂移样本（实测 ${st.driftSamples}/${st.total}）`)
    assert.ok(st.driftFraction >= 0.9, `漂移样本占比应 >= 90%（实测 ${st.driftFraction}）`)
    assert.ok(st.ratioRange.max > 10, `峰值倍数应 > 10×（实测 ${st.ratioRange.max}）`)
    // 关键语义：即便有 warnings/fallbackUsed（t48 仅告警）也必须拦截，不被「已告警」豁免
    assert.ok(d.models['monster.moveSpeed'].samples.some((s) => s.warnings > 0 && s.fallbackUsed.length > 0), '夹具样本应带告警/登记，但仍判 blocker')
    assert.ok(d.warnings.some((w) => w.rule === 'R9-speed-vs-player-dash'), 't48 旧形态超玩家 dash×1.5 也应报 warning（warning 级，不改变 blocker 判定）')
  } finally { fs.rmSync(out, { force: true }) }
})

test('t76 t73 修复后的实际代码：行为门禁 PASS（exit 0、无 blocker；默认走真实管线 resolveMobDefaults→resolveMonsterProgression）', () => {
  const out = path.join(os.tmpdir(), `t76-behavior-now-${process.pid}.json`)
  try {
    const res = runBehavior(['--out', out, '--quiet'])
    assert.equal(res.status, 0, `当前（t73 修复后）行为门禁应 exit 0，实际 ${res.status}\n${res.stderr}`)
    const d = JSON.parse(fs.readFileSync(out, 'utf-8'))
    assert.equal(d.blockers.length, 0, `不应有 blocker：${JSON.stringify(d.blockers.map((b) => b.rule))}`)
    const m = d.models['monster.moveSpeed']
    assert.equal(m.stats.driftSamples, 0, '与旧 Web 参考行为一致（包络回退）→ 无漂移样本')
    assert.equal(m.stats.zeroLiftSamples, 0, 'moveSpeed<=0 的 59 只怪应保持 0（真实管线已修）')
    assert.equal(m.stats.pipelineApplied, true, '必须走真实管线探针（resolveMobDefaults→resolveMonsterProgression）')
    assert.ok(m.stats.maxStepPerTickPx <= m.stats.stopDxPx, `每 tick 步长（${m.stats.maxStepPerTickPx}）应 <= 停步阈值 ${m.stats.stopDxPx}`)
    assert.equal(m.stats.clampPresent, true, '步进应经 clampMonsterChaseStep 截断')
    assert.ok(m.stats.tickHz === 60 && m.stats.dashPxPerSec === 286 && m.stats.walkPxPerSec === 143, '玩家基准 walk 143/dash 286 应来自 profile')
    assert.ok(m.stats.currentPxPerSec.max <= m.stats.dashPxPerSec * 1.5, '怪物速度不应超玩家 dash×1.5')
    // 真实数据量级巡检：8 项 probe 都有样本
    for (const k of ['monsterMaxHp', 'monsterAttackDamage', 'attackDelayMs', 'monsterReachPx', 'monsterHitstunMs', 'skillMultiplier', 'skillCooldownMs', 'skillMpCost']) {
      assert.ok(d.sanity[k] && d.sanity[k].samples > 0, `量级巡检 ${k} 应有真实样本`)
    }
    const strict = runBehavior(['--strict', '--quiet'])
    assert.equal(strict.status, d.warnings.length ? 2 : 0, '--strict 按当前 warning 动态判定（无 warning→0）')
  } finally { fs.rmSync(out, { force: true }) }
})

test('t76 扫描范围：默认清单含 5 个盲区文件（greedGrid/mobDefaults/physicsProfile/pvfCatalog/pvfTooltip）；覆盖缺口为 info 清单；--all-src 全量无缺口', () => {
  const out = path.join(os.tmpdir(), `t76-gate-coverage-${process.pid}.json`)
  try {
    const res = run(['--out', out, '--quiet'])
    assert.equal(res.status, 0)
    const r = JSON.parse(fs.readFileSync(out, 'utf-8'))
    assert.ok(r.coverage, '报告应含 coverage 分节')
    assert.ok(r.coverage.discovered >= 59, `应发现 web-client/src 全部 .ts（实测 ${r.coverage.discovered}）`)
    assert.ok(r.coverage.scanned >= 14, `默认扫描应含扩展清单（实测 ${r.coverage.scanned}）`)
    // 5 个盲区文件应已被默认清单覆盖（不再出现在 missing 里）
    for (const f of ['web-client/src/data-pvf/greedGrid.ts', 'web-client/src/data-pvf/mobDefaults.ts', 'web-client/src/data/physicsProfile.ts', 'web-client/src/pvfCatalog.ts', 'web-client/src/pvfTooltip.ts']) {
      assert.ok(!r.coverage.missing.includes(f), `${f} 应已纳入默认扫描（t75/R5-04 盲区关闭）`)
    }
    assert.ok(r.infos.some((i) => i.rule === 'INFO-source-files-not-in-scan-list'), '未在清单内的源文件本身应作为 finding 列出（INFO）')
    assert.equal(r.blockers.length, 0)
    // 全量开关
    const out2 = path.join(os.tmpdir(), `t76-gate-allsrc-${process.pid}.json`)
    try {
      const res2 = run(['--all-src', '--out', out2, '--quiet'])
      assert.equal(res2.status, 0)
      const r2 = JSON.parse(fs.readFileSync(out2, 'utf-8'))
      assert.equal(r2.coverage.missing.length, 0, '--all-src 应覆盖全部源文件（missing=0）')
      assert.equal(r2.blockers.length, 0, '全量扫描不应出现 blocker')
    } finally { fs.rmSync(out2, { force: true }) }
  } finally { fs.rmSync(out, { force: true }) }
})

test('t76 .stk 作用域盲区修复：证据 web 范围外的显式 stackable 对象读取（pm.usableJobs）报 R5 warning，不再静默 ignored', () => {
  const tmp = mkTmp('t76-stkscope-')
  try {
    writeTmp(tmp, {
      'web-client/src/probe.ts': [
        'export function probe(pm: { usableJobs?: string[] }) {',
        '  const j = pm.usableJobs',
        '  return j ?? []',
        '}',
        '',
      ].join('\n'),
    })
    const { res, report } = runTmp(tmp, 'web-client/src/probe.ts', AUTHORITY_EVIDENCE)
    assert.equal(res.status, 0, 'warning 不改变 exit（0）')
    assert.equal(report.summary.blockers, 0)
    const w = report.warnings.filter((x) => x.rule === 'R5-stk-field-read-outside-evidence-scope' && x.semanticId === 'stk.usable_job')
    assert.ok(w.length >= 1, `pm.usableJobs 应报 R5 作用域 warning；实际 warnings=${JSON.stringify(report.warnings)}`)
    assert.ok(report.consumedSemantics.some((c) => c.semanticId === 'stk.usable_job' && c.scopeOutside === true && c.file === 'web-client/src/probe.ts'), '命中应标 scopeOutside=true 并计入消费点（不再静默 ignored）')
    // 同名撞车（其它域 spec?.usablePeriod）仍应被忽略，不误报
    const tmp2 = mkTmp('t76-stkscope2-')
    try {
      writeTmp(tmp2, {
        'web-client/src/skill.ts': [
          'export function timer(spec: { usablePeriod?: number }) {',
          '  return spec?.usablePeriod ?? 0',
          '}',
          '',
        ].join('\n'),
      })
      const r2 = runTmp(tmp2, 'web-client/src/skill.ts', AUTHORITY_EVIDENCE)
      assert.equal(r2.report.warnings.filter((x) => x.rule === 'R5-stk-field-read-outside-evidence-scope').length, 0, '非 stackable 对象同名（spec?.usablePeriod）不应误报作用域 warning')
      assert.ok(r2.report.ignoredHits.some((i) => i.semanticId.startsWith('stk.')), '同名撞车仍记 ignored（保持收窄）')
    } finally { fs.rmSync(tmp2, { recursive: true, force: true }) }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }) }
})

test('t76 行为门禁 --strict 语义：存在 warning 时返回 2（量级越界不因「已告警」豁免）', () => {
  const out = path.join(os.tmpdir(), `t76-strict-${process.pid}.json`)
  try {
    const strict = runBehavior(['--strict', '--quiet'])
    const res = runBehavior(['--out', out, '--quiet'])
    assert.equal(res.status, 0)
    const r = JSON.parse(fs.readFileSync(out, 'utf-8'))
    if (r.warnings.length > 0) assert.equal(strict.status, 2, `存在 warning（${r.warnings.length}）时 --strict 应返回 2`)
    else assert.equal(strict.status, 0, '无 warning 时 --strict 应返回 0')
  } finally { fs.rmSync(out, { force: true }) }
})

// ---- t85：round-7 F4 —— attackSpeed / hitReaction / hitstun 行为模型 + R9 opt-in 子规则 + R10 hitstun 默认路径 ----

test('t85/t102 当前默认路径四模型 PASS：attackSpeed/hitReaction/hitstun 无 drift；策略为期望默认（divide/reaction/pc-evidence）', () => {
  const out = path.join(os.tmpdir(), `t85-default-${process.pid}.json`)
  try {
    const res = runBehavior(['--out', out, '--quiet'])
    assert.equal(res.status, 0, `当前默认路径应 exit 0，实际 ${res.status}\n${res.stderr}`)
    const d = JSON.parse(fs.readFileSync(out, 'utf-8'))
    assert.equal(d.summary.models, 4, '应评估 4 个模型（moveSpeed/attackSpeed/hitReaction/hitstun）')
    for (const id of ['monster.moveSpeed', 'monster.attackSpeed', 'monster.hitReaction', 'monster.hitstun']) {
      assert.ok(d.models[id], `应含模型 ${id}`)
    }
    assert.equal(d.blockers.length, 0, `默认路径不应有 blocker：${JSON.stringify(d.blockers.map((b) => b.rule))}`)
    assert.equal(d.warnings.length, 0, `默认路径不应有 warning：${JSON.stringify(d.warnings.map((w) => w.rule))}`)
    // moveSpeed 保持 t76/t79 结果
    const mv = d.models['monster.moveSpeed'].stats
    assert.equal(mv.total, 1052)
    assert.equal(mv.driftSamples, 0)
    assert.equal(mv.pipelineApplied, true)
    // attackSpeed：t102 默认 divide（t95 PVF 语义依据；EXE 消费点待证）
    const as = d.models['monster.attackSpeed'].stats
    assert.equal(as.kind, 'attack-speed')
    assert.equal(as.total, 1052, '真实 .mob attackSpeed 样本应 1052')
    assert.equal(as.driftSamples, 0, '默认 divide 与参考基准（divide）一致 → 无漂移样本')
    assert.equal(as.invalidSamples, 0)
    assert.equal(as.explicitOptIn, false)
    assert.equal(as.expectedDefaultPolicy, 'divide')
    assert.equal(as.referenceMode, 'divide')
    assert.ok(as.policiesSeen.includes('divide'), `默认策略应为 divide；实际=${JSON.stringify(as.policiesSeen)}`)
    assert.equal(as.defaultPolicyReplacementSamples, 0)
    // hitReaction：默认 reaction 800/400，不消费 push aside
    const hr = d.models['monster.hitReaction'].stats
    assert.equal(hr.kind, 'hit-reaction')
    assert.equal(hr.total, 2537, '.atk [push aside] 正值样本应 2537')
    assert.equal(hr.driftSamples, 0)
    assert.equal(hr.pushAppliedSamples, 0, '默认不应有 push aside 覆盖（pushApplied=0）')
    assert.ok(hr.policiesSeen.includes('reaction'), `默认策略应为 reaction；实际=${JSON.stringify(hr.policiesSeen)}`)
    assert.equal(hr.explicitOptIn, false)
    // hitstun：默认 pc-evidence 199ms（不是旧 web 公式）
    const hs = d.models['monster.hitstun'].stats
    assert.equal(hs.kind, 'hitstun')
    assert.equal(hs.total, 292, 'hitstun 样本应 292（291 真实 + 缺省）')
    assert.equal(hs.driftSamples, 0)
    assert.equal(hs.legacyDelayMs, 199)
    assert.deepEqual(hs.currentDelayMs, { min: 199, max: 199, median: 199 }, '默认硬直应全为 199ms（pc-evidence）')
    assert.ok(hs.policiesSeen.includes('pc-evidence'))
    assert.equal(hs.explicitOptIn, false)
  } finally { fs.rmSync(out, { force: true }) }
})

test('t102 反例：t80-attack-speed 夹具强制默认 legacy 不缩放（未 opt-in）→ R9-opt-in-required + R9-behavior-drift（exit 2）', () => {
  const out = path.join(os.tmpdir(), `t85-demo-attack-speed-${process.pid}.json`)
  try {
    const res = runBehavior(['--demo', 't80-attack-speed', '--out', out, '--quiet'])
    assert.equal(res.status, 2, `默认 legacy 不缩放（未 opt-in）应 exit 2，实际 ${res.status}\n${res.stderr}`)
    const d = JSON.parse(fs.readFileSync(out, 'utf-8'))
    const rules = d.blockers.map((b) => b.rule)
    assert.ok(rules.includes('R9-behavior-drift'), `应含 R9-behavior-drift；实际=${JSON.stringify(rules)}`)
    assert.ok(rules.includes('R9-opt-in-required'), `默认路径未 opt-in 就 legacy 不缩放 → 应含 R9-opt-in-required；实际=${JSON.stringify(rules)}`)
    const st = d.models['monster.attackSpeed'].stats
    assert.equal(st.referenceMode, 'divide')
    assert.ok(st.driftSamples >= 300, `legacy 形态相对 divide 参考漂移样本应 >= 300（实测 ${st.driftSamples}/${st.total}）`)
    assert.ok(st.driftFraction >= 0.3, `漂移占比应 >= 30%（实测 ${st.driftFraction}）`)
    assert.ok(st.ratioRange.min <= 0.2, `attackSpeed 2000 样本应出现 0.2×？实际 min ${st.ratioRange.min}`)
    assert.equal(st.explicitOptIn, false)
    assert.equal(st.defaultPolicyReplacementSamples, st.total, '夹具全部样本默认策略为 legacy（未 opt-in）')
    const s400 = d.models['monster.attackSpeed'].samples.find((s) => s.raw === 400)
    assert.ok(s400, '应有 goblin attackSpeed=400 样本')
    assert.equal(s400.currentWindupMs, 220)
    assert.equal(s400.currentTotalMs, 520)
    assert.equal(s400.legacyWindupMs, 220)
    assert.equal(s400.legacyTotalMs, 520)
    assert.equal(s400.referenceWindupMs, 550, 'divide 参考：220/0.4=550')
    assert.equal(s400.referenceTotalMs, 1300, 'divide 参考：520/0.4=1300')
    assert.equal(s400.policy, 'legacy')
    assert.equal(s400.currentCooldownMs, s400.legacyCooldownMs, 'legacy 形态冷却乘 jitter')
    assert.ok(s400.currentCooldownMs < s400.referenceCooldownMs * 0.5, 'legacy 不除 scale → 冷却明显小于 divide 参考')
    // 其它模型不受该 demo 影响（只覆盖 attack-speed）
    assert.equal(d.models['monster.moveSpeed'].stats.driftSamples, 0)
    assert.equal(d.models['monster.hitReaction'].stats.driftSamples, 0)
  } finally { fs.rmSync(out, { force: true }) }
})

test('t85 反例：t80-pushaside 旧形态（默认 [push aside]×3.6 覆盖 reaction 800/400）→ R9-opt-in-required + R9-behavior-drift（exit 2）', () => {
  const out = path.join(os.tmpdir(), `t85-demo-pushaside-${process.pid}.json`)
  try {
    const res = runBehavior(['--demo', 't80-pushaside', '--out', out, '--quiet'])
    assert.equal(res.status, 2, `t80 受击初速旧形态应 exit 2，实际 ${res.status}\n${res.stderr}`)
    const d = JSON.parse(fs.readFileSync(out, 'utf-8'))
    const rules = d.blockers.map((b) => b.rule)
    assert.ok(rules.includes('R9-behavior-drift'), `应含 R9-behavior-drift；实际=${JSON.stringify(rules)}`)
    assert.ok(rules.includes('R9-opt-in-required'), `默认路径未 opt-in 就 ×3.6 → 应含 R9-opt-in-required；实际=${JSON.stringify(rules)}`)
    const st = d.models['monster.hitReaction'].stats
    assert.ok(st.driftSamples >= 1800, `旧 ×3.6 形态漂移样本应 >= 1800（实测 ${st.driftSamples}/${st.total}）`)
    assert.ok(st.driftFraction >= 0.7, `漂移占比应 >= 70%（实测 ${st.driftFraction}）`)
    assert.equal(st.pushAppliedSamples, st.total, '旧形态全部正值样本 pushApplied')
    assert.equal(st.explicitOptIn, false)
    assert.equal(st.defaultPolicyReplacementSamples, st.total)
    const s30 = d.models['monster.hitReaction'].samples.find((s) => s.kb === 30 && s.reactionClass === 1)
    assert.ok(s30, '应有 push aside=30（class 1 damage）样本')
    assert.equal(s30.legacySpeed, 800)
    assert.equal(s30.defaultSpeed, 108, '旧 Go ×3.6：30×3.6=108（7.4× 于 800）')
    assert.equal(s30.policy, 'legacy-go-times-3.6')
    assert.equal(s30.pushApplied, true)
  } finally { fs.rmSync(out, { force: true }) }
})

test('t85 反例：t80-hitstun 旧形态（默认旧 web 公式 clamp(520−0.22×rec,220,560)）→ R9-opt-in-required + R9-behavior-drift（exit 2）', () => {
  const out = path.join(os.tmpdir(), `t85-demo-hitstun-${process.pid}.json`)
  try {
    const res = runBehavior(['--demo', 't80-hitstun', '--out', out, '--quiet'])
    assert.equal(res.status, 2, `t80 硬直旧形态应 exit 2，实际 ${res.status}\n${res.stderr}`)
    const d = JSON.parse(fs.readFileSync(out, 'utf-8'))
    const rules = d.blockers.map((b) => b.rule)
    assert.ok(rules.includes('R9-behavior-drift'), `应含 R9-behavior-drift；实际=${JSON.stringify(rules)}`)
    assert.ok(rules.includes('R9-opt-in-required'), `默认路径未 opt-in 就走旧公式 → 应含 R9-opt-in-required；实际=${JSON.stringify(rules)}`)
    const st = d.models['monster.hitstun'].stats
    assert.ok(st.driftSamples >= 200, `旧 web 公式对 199ms 的漂移样本应 >= 200（实测 ${st.driftSamples}/${st.total}）`)
    assert.ok(st.driftFraction >= 0.7, `漂移占比应 >= 70%（实测 ${st.driftFraction}）`)
    assert.equal(st.explicitOptIn, false)
    assert.ok(st.policiesSeen.includes('web-formula'))
    assert.equal(st.defaultPolicyReplacementSamples, st.total)
    const s1400 = d.models['monster.hitstun'].samples.find((s) => s.hitRecovery === 1400)
    assert.ok(s1400, '应有 hitRecovery=1400 样本')
    assert.equal(s1400.defaultDelayMs, 220, '旧公式：clamp(520−0.22×1400,220,560)=220')
    assert.equal(s1400.legacyDelayMs, 199)
  } finally { fs.rmSync(out, { force: true }) }
})

test('t85/t102 R9 opt-in 子规则：profile 显式 opt-in（legacy / legacy-go-times-3.6 / web-formula）允许替换、仅 INFO 不阻断', () => {
  const tmp = mkTmp('t85-optin-')
  try {
    const profUrl = pathToFileURL(path.join(repo, 'web-client', 'src', 'data-pvf', 'profiles.ts')).href
    const profMod = path.join(tmp, 'optin-profile.mjs')
    fs.writeFileSync(profMod, [
      `import { A12_BASELINE_PROFILE } from ${JSON.stringify(profUrl)}`,
      'const cloned = JSON.parse(JSON.stringify(A12_BASELINE_PROFILE))',
      "if (!cloned.monster) cloned.monster = {}",
      "if (!cloned.monster.attackSpeed) cloned.monster.attackSpeed = {}",
      "cloned.monster.attackSpeed.scalePolicy = 'legacy'",
      'export const OPTIN_PROFILE = cloned',
      '',
    ].join('\n'), 'utf-8')
    const baseCfg = JSON.parse(fs.readFileSync(path.join(here, 'behavior-models.json'), 'utf-8'))
    baseCfg.profile = { module: profMod.replace(/\\/g, '/'), export: 'OPTIN_PROFILE' }
    baseCfg.physicsProfile = { ...baseCfg.physicsProfile, policyOverrides: { 'lineA.pushAsidePolicy': 'legacy-go-times-3.6', 'lineA.hitRecoveryPolicy': 'web-formula' } }
    const cfgPath = path.join(tmp, 'optin-config.json')
    fs.writeFileSync(cfgPath, JSON.stringify(baseCfg, null, 2), 'utf-8')
    const out = path.join(tmp, 'optin-report.json')
    const res = runBehavior(['--config', cfgPath, '--out', out, '--quiet'])
    assert.equal(res.status, 0, `显式 opt-in 不应阻断（exit 0），实际 ${res.status}\n${res.stderr}`)
    const d = JSON.parse(fs.readFileSync(out, 'utf-8'))
    assert.equal(d.blockers.length, 0, `显式 opt-in 应无 blocker：${JSON.stringify(d.blockers.map((b) => b.rule))}`)
    assert.equal(d.warnings.length, 0)
    for (const id of ['monster.attackSpeed', 'monster.hitReaction', 'monster.hitstun']) {
      const st = d.models[id].stats
      assert.equal(st.explicitOptIn, true, `${id} 应识别为显式 opt-in`)
      assert.ok(d.infos.some((i) => i.rule === 'INFO-explicit-opt-in' && i.model === id), `${id} 应记 INFO-explicit-opt-in（opt-in 不是 blocker 依据）`)
    }
    assert.equal(d.models['monster.attackSpeed'].stats.profilePolicy, 'legacy')
    assert.equal(d.models['monster.attackSpeed'].stats.driftSamples, 500, 'opt-in 下旧不缩放形态相对 divide 参考可观察（记录但不阻断）')
    assert.equal(d.models['monster.hitReaction'].stats.profilePolicy, 'legacy-go-times-3.6')
    assert.equal(d.models['monster.hitReaction'].stats.pushAppliedSamples, 2537)
    assert.equal(d.models['monster.hitstun'].stats.profilePolicy, 'web-formula')
    assert.equal(d.models['monster.hitstun'].stats.driftSamples, 241)
  } finally { fs.rmSync(tmp, { recursive: true, force: true }) }
})
