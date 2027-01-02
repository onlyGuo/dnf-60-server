// ROOM-02（t10 的 P0 整项：进房 0:29 首访/重访）全项状态检测 —— 只读 src/artifacts，不改产品源码。
// 裁决（captain 2027-01-01）：ROOM-02 整项 = D1 子项通过 AND 其余子项均已落地并验证 才 passed；
// 其余项未修/未证时 ROOM-02 为 partial 并逐条列缺口；不得仅凭 D1（重访 8 字节）通过就标 ROOM-02 passed。
// 子项（据 docs/compare/web-vs-pc.md ROOM-02 行 + t11 §4.3 + docs/integration/plan.md §3.C）：
//   1) D1 重访 8 字节（0:29 mode=0/8B → onDungeonRoomRevisit；保留本地状态）      ← 由 d1-status.mjs 判（协议+引擎 + 真实测试输出 + analysis/e2e-run2 产物）
//   2) 首访对象条目 N×(u8 binding,u16 uid,u32 itemId,u32 addInfo,u16 dur,u8 upg,u16 upgVal) 解析并绑定掉落
//   3) 首访 hellEnabled 解析（回调传 room.hellEnabled；dungeonEngine 仅透传，未消费语义——边界如实标注）
//   4) cleared(mode=2) 首访支持（已清房首次进入仍按 mapId 加载地图/破坏物，不生成怪）
//   5) spawnIndex 索引 .map [monster]（取代按 mobId/boss 匹配）
//   6) role===3=Boss（取代 role>=4）
//   7) 可破坏物 1:42 isObject=true（sendDieMonster(..., true)）+ 绑定对象掉落
// 验证证据（t43）：除 D1 外，其余 6 项必须同时满足
//   a) 源码信号 landed（a12Client/dungeonEngine 实际接线字节）；
//   b) tests-integration/dungeon-revisit.test.ts 的真实运行输出（artifacts/room02-integration-output.json，
//      含每条用例名与 ok/not ok、tests/pass/fail/skipped、testFileSha256/outputSha256/ranAt，并校验 stale）。
//   仅源码信号命中而无测试输出 → partial（已落地但缺自动化验收/证据过期）；无源码信号 → blocked。
// CLI（node web-client/scripts/acceptance/room02-status.mjs --json out.json）会先真实运行集成回归测试并写 artifact 再判定；
// 作为模块被 acceptance-map/render-matrix 导入时只读 artifact，不递归执行测试。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { detectD1 } from './d1-status.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(here, '..', '..', '..')
const WEB = path.join(REPO_ROOT, 'web-client')
const ARTIFACTS = path.join(here, 'artifacts')
const readText = (abs) => (fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null)
const sha = (bufOrStr) => crypto.createHash('sha256').update(bufOrStr).digest('hex')
const sha16 = (s) => (s == null ? null : sha(s).slice(0, 16))

const INT_TEST_REL = 'tests-integration/dungeon-revisit.test.ts'
const INT_HOOK_REL = 'tests-integration/ts-resolve-hook.mjs'
const INT_OUT = path.join(ARTIFACTS, 'room02-integration-output.json')

function case29Block(src) {
  if (!src) return ''
  const i = src.indexOf('case 29:')
  if (i < 0) return ''
  const j = src.indexOf('case 30:', i)
  return src.slice(i, j > i ? j : i + 4000)
}
function onDungeonRoomBlock(src) {
  if (!src) return ''
  const i = src.indexOf('async onDungeonRoom(')
  if (i < 0) return ''
  return src.slice(i, i + 9000)
}

// ---------------- 真实测试输出：tests-integration 集成回归 ----------------

/** 直接运行 tests-integration 集成回归（仅 CLI 直接运行本脚本时调用，避免被模块导入时递归）。 */
export function runIntegrationRegression() {
  const started = Date.now()
  const res = spawnSync(
    process.execPath,
    ['--experimental-transform-types', '--import', `./${INT_HOOK_REL}`, '--test', '--test-reporter=tap', INT_TEST_REL],
    { cwd: WEB, encoding: 'utf8', timeout: 180000, env: { ...process.env, NO_COLOR: '1' } },
  )
  const out = `${res.stdout || ''}\n${res.stderr || ''}`
  // TAP 用例行：`ok 1 - <名称>` / `not ok 1 - <名称>`
  const cases = []
  for (const ln of out.split(/\r?\n/)) {
    const m = ln.match(/^(ok|not ok)\s+(\d+)\s+-\s+(.*)$/)
    if (m) cases.push({ index: Number(m[2]), name: m[3].trim(), ok: m[1] === 'ok' })
  }
  const num = (re) => {
    const m = out.match(re)
    return m ? Number(m[1]) : null
  }
  const tests = num(/^# tests (\d+)/m)
  const pass = num(/^# pass (\d+)/m)
  const fail = num(/^# fail (\d+)/m)
  const skipped = num(/^# skipped (\d+)/m)
  const ok =
    res.status === 0 && tests != null && tests >= 11 && fail === 0 && skipped === 0 && pass === tests && cases.length === tests
  return {
    ranAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    exitCode: res.status,
    command: `node --experimental-transform-types --import ./${INT_HOOK_REL} --test --test-reporter=tap ${INT_TEST_REL}`,
    tests,
    pass,
    fail,
    skipped,
    ok,
    cases,
    testFileSha256: sha(readText(path.join(WEB, INT_TEST_REL)) ?? ''),
    hookSha256: sha(readText(path.join(WEB, INT_HOOK_REL)) ?? ''),
    outputSha256: sha(out),
    outputTail: out.trim().split(/\r?\n/).slice(-14),
  }
}

/** 读最近一次集成回归测试输出并校验新鲜度/哈希（源码或测试变更后视为 stale）。 */
function readIntegrationEvidence() {
  const ev = {
    available: false,
    ok: false,
    stale: null,
    testShaMatch: null,
    hookShaMatch: null,
    reason: '',
    path: 'web-client/scripts/acceptance/artifacts/room02-integration-output.json',
    cases: [],
  }
  if (!fs.existsSync(INT_OUT)) {
    ev.reason = '尚无 tests-integration 输出（运行 node web-client/scripts/acceptance/room02-status.mjs 生成）'
    return ev
  }
  try {
    const rec = JSON.parse(fs.readFileSync(INT_OUT, 'utf8'))
    const testNow = sha(readText(path.join(WEB, INT_TEST_REL)) ?? '')
    const hookNow = sha(readText(path.join(WEB, INT_HOOK_REL)) ?? '')
    const srcFiles = ['src/a12Client.ts', 'src/dungeonEngine.ts', 'src/main.ts', 'src/pvfCatalog.ts']
    const maxMtime = Math.max(
      ...srcFiles.map((f) => {
        const p = path.join(WEB, f)
        return fs.existsSync(p) ? fs.statSync(p).mtimeMs : 0
      }),
      fs.existsSync(path.join(WEB, INT_TEST_REL)) ? fs.statSync(path.join(WEB, INT_TEST_REL)).mtimeMs : 0,
    )
    const ranMs = Date.parse(rec.ranAt || '')
    const stale = !Number.isFinite(ranMs) || ranMs < maxMtime
    const testShaMatch = rec.testFileSha256 === testNow
    const hookShaMatch = rec.hookSha256 === hookNow
    const ok = rec.ok === true && !stale && testShaMatch && hookShaMatch
    Object.assign(ev, {
      available: true,
      ranAt: rec.ranAt,
      durationMs: rec.durationMs,
      exitCode: rec.exitCode,
      tests: rec.tests,
      pass: rec.pass,
      fail: rec.fail,
      skipped: rec.skipped,
      outputSha256: rec.outputSha256,
      cases: Array.isArray(rec.cases) ? rec.cases : [],
      stale,
      testShaMatch,
      hookShaMatch,
      ok,
    })
    if (!ev.ok) {
      ev.reason = stale
        ? '集成回归测试输出早于源码/测试的最后修改（需重跑）'
        : !testShaMatch || !hookShaMatch
          ? 'tests-integration 测试文件或 hook 已变更（需重跑）'
          : '集成回归测试未全部执行通过（tests>=11 且 pass===tests、fail=0、skipped=0）'
    }
  } catch (err) {
    ev.reason = `读取 tests-integration 输出失败：${err instanceof Error ? err.message : String(err)}`
  }
  return ev
}

// ---------------- 各子项 → 集成回归用例映射 ----------------

/** 每个子项需要的用例（用用例名称片段匹配，避免依赖序号）。 */
export const ROOM02_CASE_MAP = {
  'ROOM-02-FIRSTVISIT-OBJECTS': [/首访对象条目与 hellEnabled 被解析/, /跨房间重访/],
  'ROOM-02-FIRSTVISIT-HELLENABLED': [/首访对象条目与 hellEnabled 被解析/],
  'ROOM-02-FIRSTVISIT-CLEARED': [/cleared=true\(mode=2\) 首访仍加载地图与破坏物/],
  'ROOM-02-SPAWNINDEX': [/spawnIndex 直接索引/],
  'ROOM-02-ROLE3-BOSS': [/role===3 判 Boss/],
  'ROOM-02-ISOBJECT-142': [/可破坏物破坏发 1:42 isObject=true/],
}

function casesFor(id, cases) {
  const pats = ROOM02_CASE_MAP[id] || []
  return cases.filter((c) => pats.some((p) => p.test(c.name)))
}

export function detectRoom02() {
  const d1 = detectD1()
  const a12 = readText(path.join(WEB, 'src/a12Client.ts')) || ''
  const eng = readText(path.join(WEB, 'src/dungeonEngine.ts')) || ''
  const main = readText(path.join(WEB, 'src/main.ts')) || ''
  const block29 = case29Block(a12)
  const roomBlock = onDungeonRoomBlock(eng)
  const intEv = readIntegrationEvidence()

  const subs = []
  const add = (s) => subs.push(s)

  // 1) D1（子项）—— d1-status.mjs 判：协议层 + 引擎层 + 真实 D1 测试输出 + analysis/e2e-run2 真实产物
  add({
    id: 'D1',
    label: '0:29 重访 8 字节（mode=0/8B → onDungeonRoomRevisit；本地状态保留）',
    status: d1.verdict === 'passed' ? 'passed' : d1.verdict === 'partial' ? 'partial' : 'blocked',
    evidence: {
      signals: [...d1.protocol.signals, ...d1.engine.signals],
      reason: d1.reason,
      testOutput: d1.testEvidence.ok,
      e2eArtifacts: d1.e2eArtifacts.passed,
      e2eSnapshot: d1.e2eArtifacts.snapshot ? { listingSha256: d1.e2eArtifacts.snapshot.listingSha256, scannedAt: d1.e2eArtifacts.snapshot.scannedAt } : null,
    },
    gaps: d1.verdict === 'passed' ? [] : [d1.reason],
  })

  // 通用：其余 6 个子项的判定 = 源码信号 landed + 映射的集成回归用例全部 ok（且整体测试输出有效）
  const subDefs = [
    {
      id: 'ROOM-02-FIRSTVISIT-OBJECTS',
      label: '首访对象条目 N×(binding,uid,itemId,addInfo,dur,upg,upgVal) 解析并回调（绑定掉落）',
      landed: () => {
        const signals = []
        if (/binding/i.test(block29)) signals.push('case29 读取 binding')
        if (/(itemId|item_id)/.test(block29) && /(upgVal|upg_val|addInfo|add_info|durability|dur)/.test(block29)) signals.push('case29 读取 itemId/addInfo/dur/upg/upgVal 对象条目')
        if (/objCount|objectCount|objCnt|objectList|objects\b/i.test(block29) && /r\.u8\(\)/.test(block29)) signals.push('case29 读取对象计数')
        if (/\bobjects\b/.test(roomBlock) || /bindRoomObjectDrops/.test(eng)) signals.push('dungeonEngine 消费 room.objects / bindRoomObjectDrops')
        return { signals, landed: signals.length >= 3 }
      },
      where: 'src/a12Client.ts case 29 + src/dungeonEngine.ts bindRoomObjectDrops',
      landGap: 'a12Client.ts case 29 未解析对象条目或 dungeonEngine 未绑定对象掉落',
      verifyGap: '首访对象条目/对象绑定掉落缺通过的集成回归用例（tests-integration）',
    },
    {
      id: 'ROOM-02-FIRSTVISIT-HELLENABLED',
      label: '首访 hellEnabled 字段解析（回调传 room.hellEnabled）',
      landed: () => {
        const signals = []
        if (/hellEnabled|hellFlag|hell_enabled/i.test(block29)) signals.push('case29 读取 hellEnabled')
        if (/hellEnabled/i.test(roomBlock)) signals.push('dungeonEngine onDungeonRoom 收到 hellEnabled')
        return { signals, landed: signals.length >= 1 }
      },
      where: 'src/a12Client.ts case 29 + src/dungeonEngine.ts onDungeonRoom',
      landGap: 'a12Client.ts case 29 未读取 hellEnabled（首访包尾部 u8）',
      verifyGap: 'hellEnabled 解析缺通过的集成回归断言（首访包 true/false）',
    },
    {
      id: 'ROOM-02-FIRSTVISIT-CLEARED',
      label: 'cleared(mode=2) 首访：仍按 mapId 加载地图/破坏物，不生成怪',
      landed: () => {
        const signals = []
        if (/cleared\s*=\s*[^;\n]*(===\s*2|==\s*2)/.test(block29)) signals.push('case29 mode/state===2 → cleared=true')
        if (/room\.cleared/.test(roomBlock)) signals.push('onDungeonRoom 使用 room.cleared')
        if (/!room\.cleared/.test(roomBlock)) signals.push('cleared=true 首访不生成怪（!room.cleared 分支）')
        return { signals, landed: signals.length >= 2 }
      },
      where: 'src/a12Client.ts case 29 + src/dungeonEngine.ts onDungeonRoom',
      landGap: 'cleared=true 首访路径缺信号',
      verifyGap: 'cleared=true 首访缺通过的集成回归断言（加载地图/破坏物、不生成怪）',
    },
    {
      id: 'ROOM-02-SPAWNINDEX',
      label: 'spawnIndex（placementIdx）索引 .map [monster] 取 (x,y,z)（越界/不匹配回退）',
      landed: () => {
        const signals = []
        if (/\.spawnIndex\b/.test(roomBlock)) signals.push('onDungeonRoom 使用 sp.spawnIndex')
        if (/spawnIndex/.test(roomBlock) && /pvfMonsters\s*\[/.test(roomBlock)) signals.push('pvfMonsters[spawnIndex] 索引')
        return { signals, landed: signals.length >= 1 }
      },
      where: 'src/dungeonEngine.ts onDungeonRoom',
      landGap: 'onDungeonRoom 未使用 sp.spawnIndex 索引 pvfMonsters',
      verifyGap: 'spawnIndex 索引缺通过的集成回归断言（spawnIndex=1 取槽 1 坐标）',
    },
    {
      id: 'ROOM-02-ROLE3-BOSS',
      label: 'role===3 判 Boss（取代 sp.role>=4；渲染/速度/血条统一 helper）',
      landed: () => {
        const signals = []
        if (/role\s*===\s*3/.test(roomBlock) || /sp\.role\s*===\s*3/.test(eng)) signals.push('role===3 判 Boss')
        if (/isBossRole\s*\(/.test(eng)) signals.push('isBossRole helper（role 3 或 4）')
        if (/sp\.role\s*>=\s*4/.test(eng)) signals.push('⚠ 仍存在 sp.role>=4 旧判定')
        return { signals, landed: signals.length >= 1 && !signals.some((s) => s.startsWith('⚠')) }
      },
      where: 'src/dungeonEngine.ts onDungeonRoom + isBossRole',
      landGap: 'dungeonEngine 仍以 sp.role >= 4 判 Boss 或缺少 role===3 判定',
      verifyGap: 'role===3/role 5(APC) 判定缺通过的集成回归断言',
    },
    {
      id: 'ROOM-02-ISOBJECT-142',
      label: '可破坏物破坏发 1:42 sendDieMonster(objId, actorId, isObject=true) 并绑定对象掉落',
      landed: () => {
        const signals = []
        if (/sendDieMonster\([^\n]*,\s*true\s*\)/.test(eng)) signals.push('sendDieMonster(..., true) 调用')
        if (/onBreakableDestroyed\s*\(/.test(eng)) signals.push('onBreakableDestroyed 处理可破坏物销毁')
        if (/isObject\s*=\s*true|isObject:\s*true/.test(eng)) signals.push('isObject:true 标记')
        return { signals, landed: signals.length >= 1 }
      },
      where: 'src/dungeonEngine.ts onBreakableDestroyed/damageBreakablesInBox',
      landGap: '可破坏物破坏未发 1:42 isObject=true',
      verifyGap: '1:42 isObject=true/对象掉落缺通过的集成回归断言',
    },
  ]

  for (const def of subDefs) {
    const { signals, landed } = def.landed()
    const mapped = casesFor(def.id, intEv.cases)
    const mappedOk = mapped.length > 0 && mapped.every((c) => c.ok)
    const verified = landed && intEv.ok && mappedOk
    let status
    const gaps = []
    if (!landed) {
      status = 'blocked'
      gaps.push(def.landGap)
    } else if (!verified) {
      status = 'partial'
      if (!intEv.available) gaps.push(`已落地但缺集成回归测试输出：${intEv.reason || '（需运行 room02-status.mjs 生成）'}`)
      else if (!intEv.ok) gaps.push(`集成回归测试输出无效/过期：${intEv.reason || '需重跑 tests-integration'}`)
      else if (mapped.length === 0) gaps.push(def.verifyGap + '（tests-integration 中未找到对应用例）')
      else if (!mappedOk) gaps.push(`对应集成回归用例未通过：${mapped.filter((c) => !c.ok).map((c) => c.name).join('；')}`)
    } else {
      status = 'passed'
    }
    add({
      id: def.id,
      label: def.label,
      status,
      evidence: {
        signals,
        where: def.where,
        integration: intEv.available
          ? {
              ok: intEv.ok,
              stale: intEv.stale,
              ranAt: intEv.ranAt,
              outputSha256: intEv.outputSha256,
              cases: mapped.map((c) => ({ name: c.name, ok: c.ok })),
            }
          : null,
        ...(def.id === 'ROOM-02-FIRSTVISIT-HELLENABLED'
          ? { boundary: 'a12Client 解析 hellEnabled 并回调 room.hellEnabled；dungeonEngine 仅接收透传，未消费地狱模式语义（如实标注）' }
          : {}),
      },
      gaps,
    })
  }

  const failed = subs.filter((s) => s.status !== 'passed')
  const verdict = failed.length === 0 ? 'passed' : 'partial'
  const gaps = failed.map((s) => `${s.id}: ${(s.gaps || []).join(' ')}`)

  return {
    checkedAt: new Date().toISOString(),
    scope: 'ROOM-02 整项（t10 P0）：仅全部子项落地并验证才 passed；否则 partial 并列缺口',
    files: {
      'src/a12Client.ts': sha16(a12),
      'src/dungeonEngine.ts': sha16(eng),
      'src/main.ts': sha16(main),
    },
    d1Verdict: d1.verdict,
    d1Reason: d1.reason,
    integrationTest: {
      path: `web-client/${INT_TEST_REL}`,
      available: intEv.available,
      ok: intEv.ok,
      stale: intEv.stale,
      testShaMatch: intEv.testShaMatch,
      hookShaMatch: intEv.hookShaMatch,
      reason: intEv.reason,
      ranAt: intEv.ranAt,
      tests: intEv.tests,
      pass: intEv.pass,
      fail: intEv.fail,
      skipped: intEv.skipped,
      outputSha256: intEv.outputSha256,
      artifact: 'web-client/scripts/acceptance/artifacts/room02-integration-output.json',
    },
    subItems: subs,
    passedCount: subs.filter((s) => s.status === 'passed').length,
    totalCount: subs.length,
    verdict,
    statusForMatrix: verdict,
    gaps,
    reason:
      verdict === 'passed'
        ? 'ROOM-02 全子项通过（D1 + 首访对象条目 + hellEnabled + cleared mode=2 + spawnIndex + role===3 Boss + 1:42 isObject=true）；D1 子项以协议层+引擎层+D1 测试3/3+analysis/e2e-run2 真实产物判定，其余子项以源码落地 + tests-integration 11/11 真实输出判定'
        : `ROOM-02 整项 partial：${failed.length}/${subs.length} 子项未通过（${failed.map((s) => s.id).join('、')}）；D1 子项=${d1.verdict}。缺口：${gaps.join('；')}`,
  }
}

// CLI：node web-client/scripts/acceptance/room02-status.mjs [--json out.json]
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // 先真实运行 tests-integration 并写测试输出 artifact，再判定（保证证据新鲜）
  const rec = runIntegrationRegression()
  fs.mkdirSync(ARTIFACTS, { recursive: true })
  fs.writeFileSync(INT_OUT, JSON.stringify(rec, null, 2))
  const result = detectRoom02()
  const args = process.argv.slice(2)
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--json') {
      const out = path.resolve(args[++i])
      fs.mkdirSync(path.dirname(out), { recursive: true })
      fs.writeFileSync(out, JSON.stringify(result, null, 2))
    }
  }
  console.log(`ROOM02_STATUS verdict=${result.verdict} (${result.passedCount}/${result.totalCount} 子项通过)`)
  console.log(`  integration: available=${result.integrationTest.available} ok=${result.integrationTest.ok} tests=${result.integrationTest.tests ?? '—'} pass=${result.integrationTest.pass ?? '—'} fail=${result.integrationTest.fail ?? '—'} skipped=${result.integrationTest.skipped ?? '—'} stale=${result.integrationTest.stale}`)
  for (const s of result.subItems) console.log(`  [${s.status}] ${s.id} — ${s.label}`)
  console.log(`  reason: ${result.reason}`)
  process.exit(0)
}
