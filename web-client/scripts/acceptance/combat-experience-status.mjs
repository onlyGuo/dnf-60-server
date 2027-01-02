// 战斗体验验收项（用户实机反馈「副本内打怪判定、怪物位置、怪物移动、玩家攻速、攻击范围全都有问题」）状态检测。
// 来源：captain 2027-01-01 t48（数据侧，web-engineer-2）/ t49（引擎侧，web-engineer-1）任务描述与根因清单，
// 以及 t49 最终字节（docs/impl/battle-feel.md §9 provisional / §11 未覆盖项）。
// 这些项不属于 docs/compare/web-vs-pc.md 的 112 个 P0/P1 ID（check-map 不允许额外 ID），因此不入 ACCEPTANCE_MAP，
// 由本脚本输出 artifacts/combat-experience-status.json，并在 docs/test/acceptance-matrix.md §5.3 独立成表。
//
// 口径（与 ROOM-02 一致）：「实测后才 passed」——
//   必须 (a) 源码实际接线（去注释后核对真实调用/字段消费，非注释/声明）
//   + (b) 真实自动化测试输出：tests/battle/battle-feel.test.ts（t49）、tests-integration/dungeon-revisit.test.ts、
//       tests/data-pvf/t48CombatData.test.ts 三套真实运行合并到 artifacts/combat-experience-test-output.json
//       （含每个套件的 tests/pass/fail/skipped、逐用例 ok、文件 sha256、ranAt，并校验 stale）。
//   状态：无 (a) → blocked；有 (a) 但 (b) 缺/过期/未通过 → partial；
//       有 (a)+(b) 且该子项存在明确「遗留未覆盖」→ partial 并列出 residual；
//       全部达成 → passed。不得凭代码注释/文档/计划文字标 passed。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(here, '..', '..', '..')
const WEB = path.join(REPO_ROOT, 'web-client')
const ARTIFACTS = path.join(here, 'artifacts')
const readText = (abs) => (fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null)
const sha = (bufOrStr) => crypto.createHash('sha256').update(bufOrStr).digest('hex')

const BATTLE_DIR = path.join(WEB, 'tests', 'battle')
const OUT_FILE = path.join(ARTIFACTS, 'combat-experience-test-output.json')

/** 去掉行注释（避免注释里提到旧常量/新字段名造成误判）。 */
function codeOnly(src) {
  return (src || '')
    .split(/\r?\n/)
    .map((line) => {
      const idx = line.search(/(^|[^:'"`\\])\/\//)
      if (idx < 0) return line
      const m = line.slice(idx).match(/(^|[^:'"`\\])\/\//)
      return line.slice(0, idx + (m ? m[1].length : 0))
    })
    .join('\n')
}

/** 三个真实测试来源（t49 引擎侧、t20 集成回归、t48 数据侧）。 */
function buildSuites() {
  const list = (dir, re) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => re.test(f)).sort().map((f) => path.join(dir, f)) : [])
  const pickHook = (cands) => cands.find((h) => fs.existsSync(path.join(WEB, h))) || null
  const suites = [
    {
      key: 'battle',
      name: 'tests/battle（t49 战斗体验 + 引擎接线断言）',
      files: list(BATTLE_DIR, /\.test\.ts$/),
      hook: pickHook(['tests/battle/ts-resolve-hook.mjs', 'tests/physics/ts-resolve-hook.mjs', 'tests/acceptance/ts-resolve-hook.mjs']),
    },
    {
      key: 'integration',
      name: 'tests-integration（t20 ROOM-02 集成回归）',
      files: list(path.join(WEB, 'tests-integration'), /\.test\.ts$/),
      hook: pickHook(['tests-integration/ts-resolve-hook.mjs']),
    },
    {
      key: 'data',
      name: 'tests/data-pvf/{t48CombatData,t61P0Data}.test.ts（t48/t61 数据侧）',
      files: list(path.join(WEB, 'tests', 'data-pvf'), /^t(48CombatData|61P0Data)\.test\.ts$/),
      hook: null,
    },
  ]
  return suites.filter((s) => s.files.length > 0)
}

/** 真实运行三套测试（CLI 调用），合并 cases 并写 artifact。 */
export function runBattleRegression() {
  const suitesDef = buildSuites()
  const started = Date.now()
  const suites = []
  const cases = []
  const files = []
  const outputs = []
  for (const def of suitesDef) {
    const rels = def.files.map((f) => path.relative(WEB, f).replace(/\\/g, '/'))
    const args = ['--experimental-transform-types']
    if (def.hook) args.push('--import', `./${def.hook}`)
    args.push('--test', '--test-reporter=tap', ...rels)
    const s0 = Date.now()
    const res = spawnSync(process.execPath, args, { cwd: WEB, encoding: 'utf8', timeout: 300000, env: { ...process.env, NO_COLOR: '1' } })
    const out = `${res.stdout || ''}\n${res.stderr || ''}`
    const scases = []
    for (const ln of out.split(/\r?\n/)) {
      const m = ln.match(/^(ok|not ok)\s+(\d+)\s+-\s+(.*)$/)
      if (m) scases.push({ index: Number(m[2]), name: m[3].trim(), ok: m[1] === 'ok', suite: def.key })
    }
    const num = (re) => {
      const m = out.match(re)
      return m ? Number(m[1]) : null
    }
    const tests = num(/^# tests (\d+)/m)
    const pass = num(/^# pass (\d+)/m)
    const fail = num(/^# fail (\d+)/m)
    const skipped = num(/^# skipped (\d+)/m)
    const ok = res.status === 0 && tests != null && tests > 0 && fail === 0 && skipped === 0 && pass === tests && scases.length === tests
    suites.push({
      key: def.key,
      name: def.name,
      files: rels,
      hook: def.hook,
      command: `node ${args.join(' ')}`,
      exitCode: res.status,
      durationMs: Date.now() - s0,
      tests,
      pass,
      fail,
      skipped,
      ok,
      outputSha256: sha(out),
      outputTail: out.trim().split(/\r?\n/).slice(-8),
    })
    cases.push(...scases)
    outputs.push(out)
    for (const rel of rels) files.push({ rel, sha256: sha(readText(path.join(WEB, rel)) ?? '') })
    if (def.hook) files.push({ rel: def.hook, sha256: sha(readText(path.join(WEB, def.hook)) ?? '') })
  }
  const tests = suites.reduce((n, s) => n + (s.tests || 0), 0)
  const pass = suites.reduce((n, s) => n + (s.pass || 0), 0)
  const fail = suites.reduce((n, s) => n + (s.fail || 0), 0)
  const skipped = suites.reduce((n, s) => n + (s.skipped || 0), 0)
  const ok = suites.length > 0 && suites.every((s) => s.ok === true) && tests > 0 && fail === 0 && skipped === 0 && pass === tests
  return {
    ranAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    tests,
    pass,
    fail,
    skipped,
    ok,
    suites,
    cases,
    files,
    outputSha256: sha(outputs.join('\n=====\n')),
    note: suites.length ? '' : 'tests/battle、tests-integration、tests/data-pvf/t48CombatData.test.ts 均不存在',
  }
}

function readBattleEvidence() {
  const ev = { available: false, ok: false, stale: null, shaMatch: null, reason: '', cases: [], suites: [], path: 'web-client/scripts/acceptance/artifacts/combat-experience-test-output.json' }
  if (!fs.existsSync(OUT_FILE)) {
    ev.reason = '尚无战斗体验测试输出（运行 combat-experience-status.mjs 生成）'
    return ev
  }
  try {
    const rec = JSON.parse(fs.readFileSync(OUT_FILE, 'utf8'))
    if (!rec.files || !rec.files.length || !rec.cases) {
      ev.reason = rec.note || '无测试套件输出'
      return ev
    }
    const shaMatch = rec.files.every((f) => {
      const p = path.join(WEB, f.rel)
      return fs.existsSync(p) && sha(readText(p) ?? '') === f.sha256
    })
    const srcFiles = ['src/dungeonEngine.ts', 'src/main.ts', 'src/a12Client.ts', 'src/data-pvf/monsterAi.ts', 'src/pvfCatalog.ts', 'src/data/battleTiming.ts']
    const testFiles = rec.files.map((f) => f.rel)
    const maxMtime = Math.max(
      ...srcFiles.map((f) => {
        const p = path.join(WEB, f)
        return fs.existsSync(p) ? fs.statSync(p).mtimeMs : 0
      }),
      ...testFiles.map((f) => {
        const p = path.join(WEB, f)
        return fs.existsSync(p) ? fs.statSync(p).mtimeMs : 0
      }),
    )
    const ranMs = Date.parse(rec.ranAt || '')
    const stale = !Number.isFinite(ranMs) || ranMs < maxMtime
    const ok = rec.ok === true && !stale && shaMatch
    Object.assign(ev, {
      available: true,
      ranAt: rec.ranAt,
      durationMs: rec.durationMs,
      tests: rec.tests,
      pass: rec.pass,
      fail: rec.fail,
      skipped: rec.skipped,
      outputSha256: rec.outputSha256,
      cases: rec.cases || [],
      suites: rec.suites || [],
      stale,
      shaMatch,
      ok,
    })
    if (!ok) ev.reason = stale ? '测试输出早于源码最后修改（需重跑）' : !shaMatch ? '测试/源码文件已变更（需重跑）' : '测试未全部通过（fail/skipped 非 0 或套件缺失）'
  } catch (err) {
    ev.reason = `读取战斗体验测试输出失败：${err instanceof Error ? err.message : String(err)}`
  }
  return ev
}

/** R2-A10（t46 已在 docs/impl/line-a-physics.md §9#18 登记）：要求新增「golden 浮空怪场景」(.mob width>44 / floatingHeight / .ani 0x0E 帧框 hurtbox)，不是纯函数单测。 */
function detectR2A10(ev) {
  const goldenHits = []
  const walk = (dir, depth) => {
    if (depth > 5) return
    let ents
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of ents) {
      const full = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (e.name === 'node_modules' || e.name === 'legacy') continue
        walk(full, depth + 1)
      } else if (/\.(ts|mjs|js|json|jsonl)$/i.test(e.name)) {
        try {
          if (fs.statSync(full).size > 3 * 1024 * 1024) continue
          const txt = fs.readFileSync(full, 'utf8')
          if (/floatingHeight|damageBoxes|0x0[eE]\b|floating/i.test(txt)) goldenHits.push(path.relative(WEB, full).replace(/\\/g, '/'))
        } catch {
          /* ignore */
        }
      }
    }
  }
  walk(path.join(WEB, 'tests', 'golden'), 0)
  const dataUnitHits = []
  try {
    for (const f of fs.readdirSync(path.join(WEB, 'tests', 'data-pvf'))) {
      if (!/\.test\.ts$/.test(f)) continue
      const txt = readText(path.join(WEB, 'tests', 'data-pvf', f)) || ''
      if (/floatingHeight|damageBoxes|0x0[eE]\b/.test(txt)) dataUnitHits.push(`tests/data-pvf/${f}`)
    }
  } catch {
    /* ignore */
  }
  const goldenScenario = goldenHits.length > 0
  const runtimeOk = ev.available && ev.ok && ev.cases.some((c) => /hurtbox|浮空|0x0E|floating/i.test(c.name) && c.ok)
  let status
  let gaps
  if (goldenScenario && runtimeOk) {
    status = 'passed'
    gaps = []
  } else if (goldenScenario) {
    status = 'partial'
    gaps = ['tests/golden 下检出浮空怪相关场景，但尚无 tests/battle 真实输出证明运行时 hurtbox 消费（BOX-03 仍不视为完整覆盖）']
  } else {
    status = 'blocked'
    gaps = [
      `web-client/tests/golden 下未检出浮空怪 golden 场景（floatingHeight / .ani 0x0E / width>44）：R2-A10 未闭环（只有 t48 数据侧纯函数单测 ${dataUnitHits.join('、') || '无'}，不是 golden 场景）→ BOX-03 不视为已覆盖（§3 BOX-03 = partial）`,
    ]
  }
  return {
    id: 'R2-A10',
    label: 'golden 浮空怪场景（.mob width>44 / floatingHeight、.ani 0x0E 帧框 hurtbox）与 BOX-03 未覆盖',
    status,
    landed: goldenScenario,
    goldenHits,
    dataUnitHits,
    runtimeOk,
    gaps,
    note: 't46 已在 docs/impl/line-a-physics.md §9#18 登记为待办验收项；t43 在 docs/test/acceptance-matrix.md §5.2 登记并如实标 blocked/partial；实测覆盖前不得写「已覆盖 BOX-03」。',
  }
}

export function detectCombatExperience() {
  const eng = codeOnly(readText(path.join(WEB, 'src/dungeonEngine.ts')) || '')
  const main = codeOnly(readText(path.join(WEB, 'src/main.ts')) || '')
  const cata = codeOnly(readText(path.join(WEB, 'src/pvfCatalog.ts')) || '')
  const ai = codeOnly(readText(path.join(WEB, 'src/data-pvf/monsterAi.ts')) || '')
  const cbt = codeOnly(readText(path.join(WEB, 'src/data-pvf/combat.ts')) || '')
  const consum = codeOnly(readText(path.join(WEB, 'src/data/consumableEffect.ts')) || '')
  const ev = readBattleEvidence()

  const items = []
  const add = (id, label, signals, landed, cases, landGap, verifyGap, extra = {}) => {
    const { residual = null, ...extraFields } = extra
    const mapped = ev.cases ? ev.cases.filter((c) => (cases || []).some((p) => p.test(c.name))) : []
    const mappedOk = mapped.length > 0 && mapped.every((c) => c.ok)
    let status
    const gaps = []
    if (!landed) {
      status = 'blocked'
      gaps.push(landGap)
    } else if (!(ev.ok && mappedOk)) {
      status = 'partial'
      if (!ev.available) gaps.push(`已落地但缺真实测试输出：${ev.reason || '（需运行 combat-experience-status.mjs 生成）'}`)
      else if (!ev.ok) gaps.push(`测试输出无效/过期：${ev.reason || '需重跑'}`)
      else if (mapped.length === 0) gaps.push((verifyGap || '缺少对应验收用例') + '（三套测试中未找到对应用例）')
      else gaps.push(`对应用例未通过：${mapped.filter((c) => !c.ok).map((c) => c.name).join('；')}`)
    } else if (residual) {
      status = 'partial'
      gaps.push(residual)
    } else {
      status = 'passed'
    }
    items.push({ id, label, status, landed, signals, gaps, ...(residual ? { residual } : {}), ...extraFields })
  }

  // CE-01 玩家攻速/施放速度（t49：main → selfAttackSpeed/selfCastSpeed → battleTiming → 技能/普攻时长）
  {
    const sig = []
    if (/selfAttackSpeed/.test(eng)) sig.push('dungeonEngine 读取 pctx.selfAttackSpeed')
    if (/selfCastSpeed/.test(eng)) sig.push('dungeonEngine 读取 pctx.selfCastSpeed')
    if (/selfAttackSpeed/.test(main)) sig.push('main.ts 传递 selfAttackSpeed')
    if (/selfCastSpeed/.test(main)) sig.push('main.ts 传递 selfCastSpeed')
    if (/resolveComboWindowMs\(/.test(eng) && /scaledStepMs\(dtMs, this\.jumpAttack\.actionScale\)/.test(eng)) sig.push('t52：连段窗口/跳跃普攻时长按缩放后墙钟时长（resolveComboWindowMs / scaledStepMs）')
    if (/t52:skill-spec-missing/.test(eng)) sig.push('t52：读条技能首击等 .skl 就绪（60 tick 超时按无读条告警）')
    add(
      'CE-01',
      '玩家攻速/施放速度：attackSpeed/castSpeed 经 main → DungeonPlayerContext → battleTiming；普攻/技能动作时长与读条随攻速/施放缩放（t52 行为：T52-X-HIT / T52-X-YTOL / T52-JUMP-TIMING / T52-COMBO-WINDOW / T52-CAST-FIRST）',
      sig,
      /selfAttackSpeed/.test(eng) && /selfCastSpeed/.test(eng) && /selfAttackSpeed/.test(main) && /selfCastSpeed/.test(main),
      [/T49-SPEED/, /T49-SRC-ENGINE/, /T49-SRC-MAIN/, /T52-X-HIT/, /T52-X-YTOL/, /T52-JUMP-TIMING/, /T52-COMBO-WINDOW/, /T52-CAST-FIRST/],
      '玩家 attackSpeed/castSpeed 未进入 DungeonPlayerContext 或未被 dungeonEngine 消费',
    )
  }
  // CE-02 普攻动作时长 = .ani 总时长并按攻速缩放（t49：resolveBasicAttackTiming；技能动作 .ani 未逐个接为遗留）
  {
    const leftover = (eng.match(/maxHoldMs:\s*\d+/g) || []).length
    const sig = []
    if (/resolveBasicAttackTiming\(/.test(eng)) sig.push('普攻/冲刺/跳跃时长经 resolveBasicAttackTiming（.ani 基时长 ÷ attackSpeed scale）')
    if (/maxHoldMs:\s*comboTiming\.baseMs/.test(eng) || /maxHoldMs:\s*dashTiming\.baseMs/.test(eng)) sig.push('普攻 activeAction.maxHoldMs 由 .ani 时长驱动（comboTiming/dashTiming.baseMs）')
    sig.push(`仍有 ${leftover} 处 maxHoldMs 字面量（技能 phase 基值；t49 遗留，非普攻）`)
    if (/resolveComboWindowMs\(/.test(eng)) sig.push('t52：comboResetMs=resolveComboWindowMs(duration)+250 宽限（攻击墙钟按缩放时长）')
    if (/scaledStepMs\(dtMs, this\.jumpAttack\.actionScale\)/.test(eng)) sig.push('t52：jumpAttack.remainMs 用 scaledStepMs 缩放时钟（高攻速不拖长）')
    add(
      'CE-02',
      '普攻动作时长与 .ani 总时长一致（剑士 attack1/2/3 600/650/550ms；枪手排除 10000ms 哨兵帧；dashattack/jumpattack 按 .ani）并按攻速缩放',
      sig,
      /resolveBasicAttackTiming\(/.test(eng) && (/maxHoldMs:\s*comboTiming\.baseMs/.test(eng) || /maxHoldMs:\s*dashTiming\.baseMs/.test(eng)),
      [/T49-TIMING/, /T49-CLOCK/, /T49-ANI-DURATION/, /T49-SRC-ENGINE/, /T52-X-HIT/, /T52-JUMP-TIMING/, /T52-COMBO-WINDOW/],
      '普攻 maxHoldMs 仍为硬编码字面量（240/310/320…），与 .ani 总时长 600/650/550ms 不一致',
      null,
      { boundary: 't52 行为覆盖：T52-X-HIT（X 普攻完整命中链路）/T52-X-YTOL（近战 Y 容差 |dy|≤42 与 hurtbox 同源，旧 18–21px 死区消除）/T52-JUMP-TIMING/T52-COMBO-WINDOW/T52-CAST-FIRST；t55 部分：枪手 #4/#7/#3 与通用职业技能 attack2 的时长改 .ani 数据化（T55-SKILL-FRAME），其余技能动作 .ani 总时长未逐个接（phase 阈值仍为旧常量基值）—— t49/t52/t55 遗留，矩阵 §5.3 遗留项如实登记' },
    )
  }
  // CE-03 判定帧数据化（普攻含冲刺/跳跃已帧级；技能仍矩形 → partial）
  {
    const calls = (eng.match(/this\.applyHitboxDamage\(/g) || []).length
    const sig = []
    if (/stepMeleeFrameHitFor\(/.test(eng) && /sampleFrameBoxes\(/.test(eng)) sig.push('普攻/冲刺/跳跃帧级判定（stepMeleeFrameHitFor + sampleFrameBoxes）')
    if (/resolveMotionAttackHit\(/.test(eng)) sig.push('冲刺/跳跃 .atk 命中参数经 resolveMotionAttackHit（.atk 数据化）')
    if (/meleeAttackYHalfDepth\(/.test(eng)) sig.push('t52：近战 Y 容差 meleeAttackYHalfDepth（boxHalfH 与目标 hurtbox halfH 取大，|dy|≤42 同源扩展；X/Z 仍 .ani 帧框）')
    if (/t55:skill-frame/.test(eng)) sig.push('t55：枪手 #4/#7/#3（fastknee 等）改 .ani 0x0F 帧级（t55:skill-frame；T55-SKILL-FRAME 通过）；通用职业技能 attack2 时长经 aniActionDurationMs 数据化')
    if (/t55:skill-rect-fallback/.test(eng)) sig.push('t55：无 0x0F 帧框技能仍回落旧矩形（t55:skill-rect-fallback）')
    sig.push(`技能命中仍有 ${calls} 处 applyHitboxDamage 硬编码矩形（t49/t55 遗留）`)
    sig.push('attack1/2 无 0x0F 帧框 → profile fallback（provisional 告警）')
    add(
      'CE-03',
      '判定帧数据化：普攻（含冲刺/跳跃）与技能按 .ani 0x0F 帧框激活判定；attack1/2 无帧框用 profile fallback 并显式 provisional 告警',
      sig,
      /stepMeleeFrameHitFor\(/.test(eng) && /resolveMotionAttackHit\(/.test(eng) && /sampleFrameBoxes\(/.test(eng),
      [/T49-ANI-FRAMES/, /T49-MOTION-HIT/, /T49-SRC-ENGINE/, /T52-X-YTOL/, /T52-X-HIT/, /T55-SKILL-FRAME/],
      '普攻帧级判定未接线',
      null,
      { residual: `技能命中仍多为硬编码矩形（${calls} 处 applyHitboxDamage，含投射物/爆炸/无 0x0F 技能/通用职业技能；t55 仅将枪手 #4/#7/#3 改 .ani 0x0F 帧级；t66/B-07 为 15 处逐处加 warnOnce 登记告警 t66:skill-rect:<tag>，**数值仍为硬编码矩形、未数据化**）；attack1/2 无 0x0F 帧框仍走 profile fallback（provisional；t65/B-10 帧窗改 isPlayerAttackFallbackFrame（profile 可覆盖 [2,5]）+ 逐项 provisional 告警）；枪手蓄力/连射 maxHoldMs 字面量（t66/B-08 15 处逐处 warnOnce t66:skill-hold:<tag> 登记告警，**数值未改**）；t65/A-05 修 attack 分支 hitPoint 条件（删 stateMs<windupMs → 跨过 windup 恰一次）；t66/B-10 三个 fallback 分支带动作名 t66:b10-fallback:<stem>:<localbox|profile|frame2to5>` },
    )
  }
  // CE-04 怪物攻击判定（单侧朝向 + reach 数据链已过；windup/total base 仍 220/520 回退，t102 起再 ÷attackSpeedScale → partial）
  {
    const sig = []
    if (/mobAttackBoxAt\(/.test(eng)) sig.push('mobAttackBoxAt 单侧朝向（面左 x-reach / 面右 x 起；旧对称攻击盒已移除）')
    if (/monsterReachInput\(/.test(eng) && /aniAttackReachPx/.test(eng)) sig.push('decideMonsterAction 传 aniAttackReachPx（reach 链：.ani 0x0F → profile.reachPx → 回退 72/180）')
    if (/diagnostic-only/.test(ai)) sig.push('t61（A-04）：.atk [hit info] 仅诊断告警（source atk.hitInfo.diagnostic-only），不再作 reach 候选、不再 push atk.hitInfo.unconfirmed（T61 P0 数据测试通过）')
    if (/decision\.attack\?\.hitPoint/.test(eng)) sig.push('命中时点消费 decision.attack.hitPoint（t48 攻速缩放后）')
    if (/monsterAttackBoxHalfDepth\(/.test(eng)) sig.push('t52：怪物攻击盒 Y 半深与发起容差同源 monsterAttackBoxHalfDepth（goblin 25；旧 10–28 死区消除），单侧朝向/reach 不变')
    if (/monsterAttackAniInput\(/.test(eng) && /monsterAttackAniTiming\(/.test(eng)) sig.push('t55：怪物攻击时序数据化——有 .mob [attack motion] 的 .ani 时 attackAni 输入（baseTotal=非哨兵帧 delay 累加、baseWindup=首个 0x0F 帧起点；再 ÷attackSpeedScale；T55-ATTACK-ANI/T55-ATTACK-ANI-ENGINE 通过）；无 attackAni 仍回退 base 220/520（t102 默认 divide 再 ÷scale，如 goblin 400 → 550/1300）')
    if (/decision\.attackVerticalTolerancePx/.test(eng)) sig.push('t55：攻击命中块 attackYTol = decision.attackVerticalTolerancePx ?? 28（与 decide 同源，不再自读回退表）')
    add(
      'CE-04',
      '怪物攻击判定：mobAtkBox 按朝向单侧；reach 来自 .ani/.atk 数据（t61 A-04：.atk [hit info] 仅诊断不作候选，72/180 仅最后兜底并告警）；windup/total 用攻速缩放值',
      sig,
      /mobAttackBoxAt\(/.test(eng) && /monsterReachInput\(/.test(eng) && /decision\.attack\?\.hitPoint/.test(eng),
      [/T49-MOB-ATTACK-BOX/, /T49-SRC-ENGINE/, /T52-MOB-TOLERANCE/, /T52-MOB-HIT/, /T52-X-HIT/, /T55-ATTACK-ANI/, /T61\/A-04|a-04/i],
      '怪物攻击单侧朝向/reach 数据链未接线',
      null,
      { residual: '有 .mob [attack motion] .ani 的怪已用 .ani 帧时序（T55-ATTACK-ANI/ENGINE 通过）；无 attackAni 的怪仍回退 base 220/520（provisional 告警；t102 起默认 divide 再 ÷attackSpeedScale → goblin 400 为 550/1300）；.atk [hit info] 仅诊断告警、不作 reach 候选（t61 A-04）；t65/A-05 hitPoint 条件修正（跨过 windup 恰一次，含大步长）；t65/A-06 .ani 0x0F 远端候选 provisional 告警 + 登记 ext:monster.attack.aniReachCandidate（aniScale 缺省 1）；t66/B-01 attackVerticalTolerancePx 缺失时显式回退 28 + warnOnce t66:b01-attack-y-tol-fallback（不再自读回退表）；t66/B-09 近战 Y 容差经 resolveMeleeYTolerance（profile 可覆盖，缺省 42 告警）；.ai 攻击帧时序未接' },
    )
  }
  // CE-05 怪物攻速（t102 默认 divide；PVF 注释 1000=100% 调速语义依据，EXE 消费点未定位 → provisional/待证）：
  // legacy（t80/SA2-02 旧 Web 不缩放基线）降为显式 opt-in；PC 真实消费点未实证 → partial
  {
    const sig = []
    const policyFields = /attackSpeedScalePolicy/.test(ai) && /attackSpeedScaleApplied/.test(ai)
    if (policyFields) sig.push("t102（SA2-02 语义反转）：monsterAi 默认 divide——scaleMs(base)=max(1, round(base / attackSpeedScaleUsed))（windup/total ÷ attackSpeedScale；PVF 注释 1000=100% 调动画整体速度的语义依据，EXE 消费点未定位 → provisional/待证）；attackSpeedScalePolicy/attackSpeedScaleApplied 诊断输出（默认 divide/true）；仅 profile.monster.attackSpeed.scalePolicy='legacy' 显式 opt-in 才回旧 Web 不缩放基线 220/520（告警+登记 ext:monster.attackSpeed.scalePolicy）")
    else sig.push('monsterAi 未检测到 t102 attackSpeedScalePolicy/attackSpeedScaleApplied（divide 默认口径）')
    const divideDefault = /scalePolicyRaw === 'legacy' \? 'legacy' : 'divide'/.test(ai) && /base \/ attackSpeedScaleUsed/.test(ai)
    if (divideDefault) sig.push('t102 默认 divide 锚点：scalePolicyRaw === legacy ? legacy : divide（缺省/其他值按 divide）；scaleMs 按 attackSpeedScalePolicy===divide 时 base/attackSpeedScaleUsed 取整（最小 1）')
    else sig.push('未检测到 t102 divide 默认锚点（scalePolicyRaw===legacy?:divide / base/attackSpeedScaleUsed）')
    const cooltimeUsed = /prog\.cooltimeMs\[attackIndexUsed\]/.test(ai) && /attackDelayMs \/ attackSpeedScaleUsed/.test(ai)
    if (cooltimeUsed) sig.push('t102 冷却：攻击结束优先 [cooltime] 原值 ms（prog.cooltimeMs[attackIndexUsed]，attackIndexUsed 来自 .act [SET ACTION][ATTACK] n 或 0；不乘 jitter、不除 scale）；无 cooltime 时 divide 用 attackDelay / attackSpeedScale（不乘 jitter、默认 1.0）；仅 legacy opt-in 才 attackDelay×(jMin+draw×jRange)')
    else sig.push('未检测到 t102 cooltime/冷却 divide 分支（cooltimeMs[attackIndexUsed] / attackDelayMs / attackSpeedScaleUsed）')
    const engHitPoint = /decision\.attack\?\.hitPoint/.test(eng)
    if (engHitPoint) sig.push('dungeonEngine 消费 decision.attack.hitPoint（按 t102 divide 默认 / legacy opt-in 时序后的命中时点）')
    else sig.push('dungeonEngine 未消费 decision.attack 命中时点')
    add(
      'CE-05',
      '怪物攻速语义（t102 默认 divide；PVF 注释 1000=100% 调速语义依据；EXE 消费点未定位 → provisional/待证）：动作时长/windup ÷attackSpeedScale（.ani 时序同除；无 attackAni 回退 220/520 再除）；[cooltime] 原值冷却、旧式 attackDelay÷scale 不乘 jitter；legacy 仅显式 opt-in（旧基线 220/520/1500×jitter）；PC 真实语义未实证 → partial',
      sig,
      policyFields && divideDefault && cooltimeUsed && engHitPoint,
      [/t48 attackSpeedScale/, /T49-SRC-ENGINE/, /T102-DIVIDE/, /T102-COOLTIME/, /T102-COOL-INDEX/, /T102-PROFILE/, /T102-ANCHOR/, /T102（改自 T80-SA2-02）/],
      'monsterAi 未按 t102 默认 divide/冷却/cooltime 消费，或 dungeonEngine 未消费 attack.hitPoint',
      null,
      {
        residual: 'PC 真实 [attack speed] 语义/÷scale 消费点未实证（t3 §3.1 只证 1000=100%；t48 自认 PC EXE 公式未定位；t95 §2.2/§6#1）→ t102 默认 divide：动作时长/windup ÷attackSpeedScale（goblin 400 → .ani 600/1300、无 attackAni 回退 550/1300；PVF 注释 1000=100% 语义依据、EXE 消费点未定位 → provisional/待证），attackSpeedScalePolicy=divide/attackSpeedScaleApplied=true；[cooltime] 按 attackIndexUsed 取原值 ms（[SET ACTION][ATTACK] n 索引为 t95 推断待证）、无 cooltime 的 divide 冷却 attackDelay÷scale 不乘 jitter；初始冷却默认 0、受击不额外抬冷却、连段阈值 165/250（旧 Web 自造去除，PC 未定位，经 lineA.monsterCooldown/lineA.playerCombo 可覆盖）；legacy（旧 Web 不缩放 220/520、attackDelay×jitter 0.75+rand×0.35）仅 profile.monster.attackSpeed.scalePolicy=legacy 显式 opt-in → 不得写「攻速缩放已证正确」，CE-05 保持 partial',
        boundary: 't80/SA2-02 曾在公式未实证时回退 legacy（goblin 400 → 220/520/1500×jitter）；t102 按 PVF 注释语义（1000=100%）翻回默认 divide（goblin 400：.ani 240/520 ÷0.4 → 600/1300；无 attackAni 回退 220/520 ÷0.4 → 550/1300；旧式冷却 1500/0.4=3750 不乘 jitter；attackSpeed 2000 → 110/260；botticelli/chiefmong [cooltime] 原值 4000/500；初始冷却默认 0、受击 none、连段 165/250）；legacy 显式 opt-in 回归旧 220/520/1387.5（T102-DIVIDE/T102-COOLTIME/T102-COOL-INDEX/T102-PROFILE/T102-ANCHOR 与更新后的 T80-SA2-02/t48 attackSpeedScale 通过）；装备/称号 [attack speed] 加成不在 0:2 包内（服务端只发 .chr 初值），未达成未伪造',
      },
    )
  }
  // CE-06 怪物位置（出生点不 clamp + spawnOf；[fixed]→不追击是 t49 错误推断，待 t55 撤销）
  {
    const sig = []
    const wrongFixedChase = /if \(m\.fixed\)\s*\{[\s\S]{0,300}?m\.state = 'stay'/.test(eng) || /if \(m\.fixed\)/.test(eng)
    if (/x:\s*mx,/.test(eng)) sig.push('出生点用 .map 原坐标（不静默 clamp，越界仅告警 t49mobout）')
    if (/spawnOf\(p, idx\) === si/.test(eng) && /usedSpot\.add\(spawnOf\(/.test(eng)) sig.push('spawnIndex 按 .map 原始行号匹配（spawnOf；不再当数组下标）')
    if (wrongFixedChase) sig.push('[fixed] 丢弃追逐分支仍在（t49 错误 provisional：实测 .map [monster] 16,219/16,222 ≈99.4% 带 [fixed]，lorien 107/108/109 全部 [fixed] [normal]；t3 U7 语义未确认）→ 待 t55 撤销（CE-11）')
    else sig.push('dungeonEngine 不再因 [fixed] 丢弃追逐（t55 已撤销错误推断；[fixed] 语义未实证、不参与移动判定）')
    add(
      'CE-06',
      '怪物位置：出生点用 .map 原坐标（仅安全告警不静默 clamp）；spawnIndex 按行号匹配；[fixed] 不得解释为永久不移动（t55 已撤销 t49 错误 provisional）',
      sig,
      /x:\s*mx,/.test(eng) && /spawnOf\(p, idx\) === si/.test(eng),
      [/T49-SRC-ENGINE/, /T55-FIXED-MOVES/],
      '出生点被 clamp 到 walkRect 或 spawnOf 未接',
      null,
      {
        residual: wrongFixedChase
          ? '[fixed]→原地不追击为 t49 错误 provisional（实测 .map [monster] 16,222 行中 16,219 行带 [fixed]≈99.4%，lorien 107/108/109 全部 [fixed] [normal]；t3 U7 语义未确认）→ 约 99.4% 怪物站桩，待 t55 撤销；出生点不 clamp / spawnOf 通过'
          : null,
        boundary: wrongFixedChase
          ? '出生点不 clamp 通过；[fixed]→不追击为错误 provisional（待 t55 修复）'
          : '[fixed] 标记仅解析保留、语义未实证：不再被解释为永久不移动（t55 撤销 t49 误判）；出生点越界仅告警不 clamp',
      },
    )
  }
  // CE-07 怪物移动行为（t124 起 .ai 最小子集落地：aiParser 只认 [think]…[void] is the skill in cooltime() n + [return] int；
  // monsterAi selectMonsterAttackAction 冷却轮转 + dungeonEngine Action.ai 懒加载/门控；全量 .ai/CNRDAIThink 状态机与
  // thinkTerm/destination 数据化仍未接 → partial（非 blocked）；t123/t125 证据）
  {
    const sig = []
    const aiThink = /aiInterpreter|aiTree|AiThink|loadAiScript|aiPattern/.test(eng)
    const aiMinimal = /aiParser/.test(eng) && /selectMonsterAttackAction/.test(eng) && /skillCooldownsMs/.test(eng) && /actionAiGate/.test(eng) && /attackActionIndexUsed/.test(eng)
    const aiParserSrc = readText(path.join(WEB, 'src/data-pvf/aiParser.ts')) || ''
    const aiParserSubset = /parseActionAi/.test(aiParserSrc) && /evaluateActionAi/.test(aiParserSrc) && /is the skill in cooltime/.test(aiParserSrc) && /unknown/.test(aiParserSrc)
    const timersStillCalled = /advanceMonsterIntentTimers\(/.test(eng) && /monsterChaseStep\(/.test(eng)
    const perTickDecision = /decision\.action === 'move'/.test(eng) && /decision\.dx/.test(eng) && /aiChasing = decision\.action === 'move'/.test(eng)
    const a14Revoked = !timersStillCalled && perTickDecision && /t55:think-intent/.test(eng)
    if (a14Revoked) sig.push('t66（A-14）：撤销 t55 的 thinkTerm/destinationChangeTerm「追/停节拍 + 目的地快照」占位实现（无 PC 证据；PC 由 .ai/CNRDAIThink 驱动、未接）→ 每 tick 按 decision.action 行动（move 直接消费 decide 同源 decision.dx/dy）；aiChasing/aiDestX/aiDestY/aiThinkMs/aiDestMs 仅诊断快照每 tick 同步；告警 t55:think-intent 保留改说明；T66-A14/T55-THINK-DEST（t66 改写）通过')
    else if (timersStillCalled) sig.push('t55：thinkTerm/destinationChangeTerm 节拍仍在消费（advanceMonsterIntentTimers + monsterChaseStep；自造 provisional 简化）')
    if (!perTickDecision) sig.push('未检测到「每 tick 按 decision.action 行动」的 move 分支（decision.dx/dy）')
    if (aiThink) sig.push('dungeonEngine 消费 .ai think 解释器')
    else sig.push('dungeonEngine 无 .ai/CNRDAIThink 全量状态机（无 DestinationSelect/Action/MoveMethod/keep distance/intelligence/sight/warlike/cooltime 分段）')
    if (aiMinimal) sig.push('t124（CE-07 第一阶段最小子集）：data-pvf/aiParser.ts（parseActionAi/evaluateActionAi/pickMonsterActionAiPath：仅 [think]…[void] is the skill in cooltime() n + [return] int 的整树可求值，其余条件/import/return str/未知节点一律 unknown 不抛不误判）；monsterAi 新增 skillCooldownsMs/attackUnavailable/actionAiGate/attackActionIndex 与 selectMonsterAttackAction（按冷却+上次动作序号轮转）、attackActionIndexUsed；dungeonEngine 接线 [ai pattern] 路径 + Action.ai 懒加载 + 每 tick 独立冷却递减 + 攻击结束写回 skillCooldownsMs[attackIndex] + 选中动作 [attack action] 序号/动画。真实 PVF（round-18 更正口径）：470 个 Action.ai 中 ready=true 共 58 个（29 个带 is the skill in cooltime() 条件 + 29 个纯 [return] int：26 个 -1、2 个 0、1 个 1；t124 报告当时写「严格可求值 29 个」）；1135 个 .mob 中 pick 非空 546 个（473 unknown、41 映射纯 return 程序、32 映射 cooltime 程序）；botticelli（hero 用 Action1.ai→pick=null）/chiefmong/foreman 的 Action.ai 均 unknown，仅多动作冷却轮转（botticelli 24 / chiefmong 3 / foreman 2）；纯 [return] -1 程序加载后 veto 的行为披露与测试由 t129（round-18 R18-F1）处理中；条件枚举/n 索引语义 provisional')
    else sig.push('未检测到 t124 .ai 最小子集接线（aiParser / selectMonsterAttackAction / skillCooldownsMs / actionAiGate / attackActionIndexUsed）')
    if (aiParserSubset) sig.push('aiParser.ts 源码核对：parseActionAi/evaluateActionAi/仅 is the skill in cooltime() 子集/unknown 回退')
    else sig.push('未检测到 aiParser.ts 或子集实现（parseActionAi/evaluateActionAi/is the skill in cooltime/unknown）')
    add(
      'CE-07',
      '怪物移动：.ai/CNRDAIThink 状态机与 thinkTerm/destination 行为数据化（t124 第一阶段最小子集：aiParser 仅认 [think]…[void] is the skill in cooltime() n + [return] int；selectMonsterAttackAction 冷却轮转 + dungeonEngine Action.ai 懒加载/门控；470 Action.ai 中 29 可求值；全量 CNRDAIThink 状态机/DestinationSelect/MoveMethod/Event/thinkTerm/destination 数据化仍未接 → 保持 partial）',
      sig,
      aiThink && aiMinimal && aiParserSubset,
      [/T66-A14/, /T55-THINK-DEST/, /T73-MOVE-SPEED/, /T124-GATE/, /T124-ANCHOR/, /T124-ENGINE-ROTATION/, /T124-PARSE-COOLTIME/, /T124-PARSE-UNKNOWN/],
      'CE-07 .ai 最小子集未接线（aiParser/selectMonsterAttackAction/skillCooldownsMs/actionAiGate/attackActionIndexUsed 或 aiParser 子集源码缺失）',
      null,
      { residual: 'CE-07 保持 partial（非 blocked）：t124 已落地 .ai 最小子集（aiParser 仅支持 [think]…[void] is the skill in cooltime() n 与 [return] int 的整树；monsterAi selectMonsterAttackAction 冷却+上次序号轮转与 skillCooldownsMs/attackUnavailable/actionAiGate/attackActionIndex；dungeonEngine [ai pattern] 路径 + Action.ai 懒加载 + 每 tick 独立冷却递减 + 攻击结束写回 + 选中动作 [attack action] 序号/动画）。真实 PVF（round-18 R18-F1 更正口径）：470 个 Action.ai 中 ready=true 58 个（29 cooltime + 29 纯 return：26 -1/2 0/1 1）；1135 个 .mob 中 546 pick 非空（473 unknown、41 纯 return、32 cooltime）；38 个纯 -1 mob（13 带攻击动作）在 Action.ai 加载后 veto（报告披露/补测试由 t129 处理中，R18-F2/F3 数字同由 t129 更正）；botticelli/chiefmong/foreman 的 Action.ai 均 unknown，仅多动作冷却轮转（botticelli 24 / chiefmong 3 / foreman 2）。仍遗留：全量 CNRDAIThink 状态机（DestinationSelect/Action/MoveMethod/keep distance/intelligence/sight/warlike/cooltime 分段/Event）未接；.mob [think term]/[destination change term] 仍仅解析诊断、不参与行为；轮转为冷却近似非 PC 选招；[attack info]/.atk 命中数据未随动作切换；带 [attack motion] 多动作怪不启用轮转；CNRDAIThink 条件枚举映射与 n 的索引语义为 provisional；冷却写回时机/语义待证。' },
    )
  }
  // CE-08 受击反馈（t49：硬直 199ms / 击退 400 px/s / accel 2010 / damage1 动画，provisional）
  {
    const sig = []
    if (/resolvePlayerHurtFeedback\(/.test(eng)) sig.push('怪物命中玩家 → resolvePlayerHurtFeedback（硬直 199ms / 初速 400 px/s / accel 2010）')
    if (/pHurtFeedback/.test(eng)) sig.push('pHurtFeedback 记录受击反馈状态')
    if (/pHitstunMs/.test(eng) || /pHurtVx/.test(eng)) sig.push('受击硬直计时 pHitstunMs / 击退速度 pHurtVx 生效（硬直期间跳过输入）')
    if (/resolvePlayerHurtMotion\(/.test(eng) && /PLAYER_HURT_MOTION_DEFAULT/.test(eng)) sig.push('t66（A-11）：玩家受击动作按 .atk [damage reaction] 映射（resolvePlayerHurtMotion：down→down；damage/缺失→damage1；damage2 未实证不采用；profile.lineA.hurtMotionByReaction 可覆盖；逐条 warnOnce t66:hurt-anim:）')
    else if (/this\.pMotion = 'damage1'/.test(eng)) sig.push('受击动作固定 damage1（.chr motion 未按受击类型区分）')
    if (/t66:hurt-anim/.test(eng)) sig.push('t66（A-11）：受击动作逐条 warnOnce 告警（t66:hurt-anim:）')
    if (/t66:b09-melee-tol|b09-melee-tol/.test(eng)) sig.push('t66（B-09）：近战 Y 容差经 resolveMeleeYTolerance（profile 可覆盖，缺省 42 告警）')
    if (/t66:b01-attack-y-tol-fallback/.test(eng)) sig.push('t66（B-01）：attackVerticalTolerancePx 缺失显式回退 28 + warnOnce 告警（不再直读回退表）')
    add(
      'CE-08',
      '受击反馈：怪物命中玩家产生硬直/动画/击退（不再仅扣血 + 650ms 无敌）',
      sig,
      /resolvePlayerHurtFeedback\(/.test(eng) && (/pHurtFeedback/.test(eng) || /pHitstunMs/.test(eng)),
      [/T49-HURT-FEEDBACK/, /T49-SRC-ENGINE/, /T52-MOB-HIT/],
      '怪物命中玩家无硬直/动画/击退（仅扣血 + invulnMs=650ms）',
      null,
      { boundary: 'provisional：硬直 199ms（hitStopRaw 公式）、初速 400 px/s / accel 2010、沿用 profile 无敌窗；t66/A-11 受击动作改为按 .atk [damage reaction] 映射（down→down；damage/缺失→damage1；damage2 未实证不采用；profile.lineA.hurtMotionByReaction 可覆盖；逐条 warnOnce t66:hurt-anim:），不再是「固定 damage1」；t66/A-12 hitStopRaw 变体 → delay/accel 变化（t65 逐项 warnings 经 resolvePlayerHurtFeedback 输出并在引擎 warnOnce 可见）；t65/A-12 明确 hitStopRaw=60 uncertain 与 accel=2010。判定依据为 tests/battle 行为测试（T52-MOB-HIT 通过：怪物命中 → 扣血/硬直/击退/受击动作；T66-A11/T66-A12 通过）。**浏览器侧部分确认（t54，analysis/e2e-final2；t64，analysis/e2e-final4 旧 dist index-_b_dgPY4.js）**：出现 -17 受击数字、HP 实降（t64 26735→21448/28350）、但未捕获硬直/击退/damage1 连续帧、650ms 无敌未见 → 浏览器侧受击反馈仅部分确认（不据此改判定）；新 dist index-BNxuSLRY.js 复测由 t71 browser-qa 进行中，尚无结果' },
    )
  }
  // CE-09 判定大小（t49：resolveMobHurtDims/resolvePlayerHurtDims/damageBoxHurtDimsFromAni 接入）
  {
    const sig = []
    if (/resolveMobHurtDims\(/.test(eng)) sig.push('mobHurtBox 经 resolveMobHurtDims（.mob width/depth + .ani 0x0E + 回退）')
    if (/resolvePlayerHurtDims\(/.test(eng)) sig.push('playerHurtBox 经 resolvePlayerHurtDims（.chr width/depth）')
    if (/damageBoxHurtDimsFromAni\(/.test(eng)) sig.push('dungeonEngine 消费 .ani 0x0E 帧框（damageBoxHurtDimsFromAni）')
    if (/depth:\s*def\.depth/.test(eng) && /floatingHeight:\s*def\.floatingHeight/.test(eng)) sig.push('monsterCapsOf 传 depth/floatingHeight（floatingHeight 仅回传渲染偏移，不参与尺寸）')
    add(
      'CE-09',
      '判定大小：mobHurtBox 用 .mob width/depth/floatingHeight + .ani 0x0E；playerHurtBox 用 .chr 尺寸（不再是固定 halfH16/height76/28 与 22/16/92）',
      sig,
      /resolveMobHurtDims\(/.test(eng) && /resolvePlayerHurtDims\(/.test(eng) && /damageBoxHurtDimsFromAni\(/.test(eng),
      [/T49-HURT-DIMS/, /T49-SRC-ENGINE/],
      'mobHurtBox/playerHurtBox 未接数据化尺寸',
      null,
      { boundary: 'depth→halfH、.ani 0x0E 采用均 provisional 告警；floatingHeight 仅回传（渲染偏移），不参与受击盒尺寸' },
    )
  }
  // CE-10 .map [monster] 索引一致性（t48 全量核对 2110/2111 图一致 + 例外 sample/mapsample 按 spawnIndex 匹配）
  {
    const sig = []
    const align = /spawnIndex:\s*row\.spawnIndex/.test(cata) || /每行都占 spawnIndex/.test(cata)
    if (align) sig.push('pvfCatalog [monster] 每行占 spawnIndex（含无效行；与 Java monsterLine 对齐）')
    else sig.push('pvfCatalog 仍仅 push mobId>0 的行（索引可能与 Java monsterLine 错位）')
    sig.push('t48 全量核对（真实 Script.pvf）：2111 张 .map，2110/2111 图 spawnIndex==有效行下标；唯一例外 sample/mapsample.map（spawnIndex=[0,1,2,3,5,6]）；数据行 16256、有效 16228（无效 28 全在 mapsample）')
    if (/spawnOf\(p, idx\) === si/.test(eng)) sig.push('t49：onDungeonRoom 按 spawnOf 行号匹配（不再 pvfSpots[spawnIndex] 数组下标）')
    add(
      'CE-10',
      '.map [monster] 索引一致性：客户端每行 [monster] 占 spawnIndex（与 Java monsterLine 对齐）；数据行以 spawnOf 行号匹配',
      sig,
      align && /spawnOf\(p, idx\) === si/.test(eng),
      [/T49-SRC-ENGINE/, /spawnIndex 直接索引/, /t48 \.map \[monster\]/],
      'pvfCatalog 仅 push mobId>0 的行，与 Java 对每行 monsterLine++ 可能错位',
      null,
      { boundary: '全量核对数字来自 t48 报告（真实 PVF 扫描；未单独落 artifact 哈希）；自动化：t48CombatData 的 .map 用例（b801 行号 / mapsample 无效行占位 / 解析边界）+ tests-integration spawnIndex 用例 + T49-SRC-ENGINE spawnOf 断言' },
    )
  }
  // CE-11 怪物移动默认追击（t55 纠正 t49 [fixed] 误判：默认所有怪物可移动/追击；无任何标记可被解释为永久不移动，除非有实证）
  // t73：dungeonEngine 移动段改用 clampMonsterMoveToWalkRect（出生越界不拉回）；[move speed]<=0 → 0 不移动（显式数值、非 .map 标记）
  {
    const sig = []
    const wrongFixedChase = /if \(m\.fixed\)\s*\{[\s\S]{0,300}?m\.state = 'stay'/.test(eng) || /if \(m\.fixed\)/.test(eng)
    const t73Clamp = /clampMonsterMoveToWalkRect\(/.test(eng) && /m\.x = mv\.x/.test(eng)
    const moveBranch = /decision\.action === 'move'/.test(eng) && (/m\.x = wr \?/.test(eng) || t73Clamp)
    if (wrongFixedChase) sig.push('dungeonEngine 仍有 if (m.fixed) 丢弃 chase dx/dy（t49 错误 provisional）——约 99.4% 怪物带 [fixed]，等于站桩')
    else sig.push('dungeonEngine 不再因 m.fixed 丢弃 decision.dx/dy：move 分支对所有怪默认消费（无标记被当作永久不移动）')
    if (t73Clamp) sig.push('t73：move 分支经 clampMonsterMoveToWalkRect 应用 decision.dx/dy（出生越界不拉回边界；界内照旧钳制 x±18/y±8）；[move speed]<=0 → 速度 0 不移动（显式数值，非 .map 标记；见 CE-16）')
    else sig.push('dungeonEngine 移动段为旧 `m.x = wr ?` 钳制（未检测到 t73 clampMonsterMoveToWalkRect）')
    if (!moveBranch) sig.push('未找到 move 分支应用 decision.dx/dy')
    add(
      'CE-11',
      '怪物移动默认追击（t55 纠正 [fixed] 误判；t73 移动速度回退旧 Web 显式包络）：默认所有怪物可移动/追击；无任何标记可被解释为永久不移动，除非有实证',
      sig,
      !wrongFixedChase && moveBranch,
      [/T55-FIXED-MOVES/, /T73-MOVE-SPEED/],
      't49 将 [fixed] 解释为原地不追击（错误 provisional；16,219/16,222≈99.4% 带 [fixed]，lorien 107/108/109 全部 [fixed] [normal]）→ 待 t55 撤销；修复前怪物默认不移动/不追击',
      null,
      { boundary: 't55 已撤销 t49 的 [fixed]→不追击错误推断：LiveMonster.fixed 仅诊断字段（语义未实证，t3 U7），带 [fixed] 的普通怪在超出攻击距离时按 decision 位移接近玩家并一次性告警 t55:fixed-not-immobile；.map [fixed] 与 [normal] 常共存，不得解释为永久不移动。t73：移动速度默认回退旧 Web 显式 provisional 包络 clamp(moveSpeed/260,0.85,2.1)px/tick × 60Hz（goblin 300→69.230769 px/s、800/2000→126、≤0→0 不移动；PC 真实换算未实证，见 CE-16）。行为测试：T55-FIXED-MOVES（带 [fixed] 的普通怪会位移接近）/T73-MOVE-SPEED（位移速率走旧 Web 包络；原 T55-MOVE-SPEED 更新）' },
    )
  }
  // CE-12（t62 A-01）Boss 判定与 HP 同源：isBoss 仅 role===3（删除 Boss 房末位兜底）；HP 传 isBoss?3:sp.role
  {
    const sig = []
    const roleOnly = /const isBoss = sp\.role === 3/.test(eng)
    if (roleOnly) sig.push('t62（A-01）：isBoss = sp.role === 3（不再有「Boss 房末位即 Boss」兜底）')
    else sig.push('isBoss 仍含 Boss 房末位兜底或未按 role===3 判定')
    const hpSame = /isBoss \? 3 : sp\.role/.test(eng) && /role: isBoss \? 4 : sp\.role/.test(eng)
    if (hpSame) sig.push('HP 传 isBoss ? 3 : sp.role（computeMonsterMaxHp 仅 role===3 给 bossMul）；live.role=isBoss?4:sp.role（显示/目标/血条与 HP 同一判定）')
    else sig.push('HP 与 live.role 未与 isBoss 同源')
    add(
      'CE-12',
      'Boss 判定与 HP 同源（t62 A-01）：isBoss 仅 role===3（删除「Boss 房末位即 Boss」自造兜底）；HP 与 live.role 使用同一判定',
      sig,
      roleOnly && hpSame,
      [/T62-A01-BOSS-ROOM-LAST-NORMAL/, /T62-A01-ROLE3-BOSS/, /T62-A01-SOURCE/],
      'Boss 判定与 HP 不同源（t62 A-01 修复未接线）',
    )
  }
  // CE-13（t61 A-02）背击暴击率：不得替换为回退 0；显式值优先，仅 profile verified 才采用，否则保持主暴击率并告警
  {
    const sig = []
    const explicit = /backAttackCritRate/.test(cbt) && /explicit-backAttack/.test(cbt)
    const verified = /profile-verified-backAttack/.test(cbt)
    const keepMain = /keepMainRate/.test(cbt)
    if (explicit) sig.push('t61（A-02）：显式 backAttackCritRate 优先（critRateSource explicit-backAttack）')
    if (verified) sig.push('profile.combat.crit.backAttackRate 仅 verified 才采用（profile-verified-backAttack）')
    if (keepMain) sig.push('未 verified 时保持主暴击率并告警 + 登记 ext:combat.crit.backAttackRate.keepMainRate（不再替换为回退 0）')
    add(
      'CE-13',
      '背击暴击率（t61 A-02）：不再把未 verified 的 back attack crit rate 替换为 0；显式值优先，仅 profile verified 才采用，否则保持主暴击率并告警',
      sig,
      explicit && verified && keepMain,
      [/t61\/A-02/],
      '背击暴击率仍被替换为回退 0（t61 A-02 修复未接线）',
      null,
      { boundary: 'A-02：默认 A12 profile 的 back attack critical rate 仍为 unverified → 保持主暴击率（不采用 0），告警 + 登记 keepMainRate；显式 backAttackCritRate 或 profile verified 才会改变背击暴击率。数值语义仍未取得 PC 实证（provisional）' },
    )
  }
  // CE-14（t61 A-03）HP MAX 缩放：goblin 70 / foreman 800 默认 ignore（不缩放、告警+登记）；仅显式 percent-of-base 才 ÷100
  {
    const sig = []
    const policy = /hpMaxPolicy/.test(ai) && /percent-of-base/.test(ai)
    const ignored = /hpMaxMultiplierIgnored/.test(ai) || /hpMaxMultiplierIgnored/.test(cbt)
    if (policy) sig.push('t61（A-03）：computeMonsterMaxHp 增 hpMaxPolicy（默认 ignore；仅显式 percent-of-base 才 ÷100 缩放）')
    if (ignored) sig.push('默认 ignore 时告警并登记 ext:monster.damage.hpMaxMultiplierIgnored（goblin 70 / foreman 800 不改变 HP）')
    add(
      'CE-14',
      'HP MAX 缩放（t61 A-03）：.mob [HP MAX] 绝对值（goblin 70 / foreman 800）默认不缩放并告警；仅显式 hpMaxPolicy=percent-of-base 才启用旧 ÷100 占位语义',
      sig,
      policy && ignored,
      [/t61\/A-03/],
      'HP MAX 绝对值仍默认参与缩放（t61 A-03 修复未接线）',
      null,
      { boundary: 'A-03：默认 hpMaxPolicy=ignore（goblin 70/foreman 800 不缩放，level10 diff2 role0 恒 2083）；仅显式 percent-of-base 才缩放（80→1666/1→60/10→208/800→16664）；HP 公式本身仍为 web 回退占位（provisional）' },
    )
  }
  // CE-15（t62 B-06 + t61 E-13）消耗品：1:47 成功 ack 后才应用 PVF 数值；失败不改 HP/MP；未就绪显式回退 35% + 告警
  // t63 复审（round-4）BF-R4-01：E-13 引擎侧把 `%`/aux/target 当确定语义且 warnings=[] → 未补 provisional 告警/登记前不得 passed；t68 修复后按实测复评
  {
    const sig = []
    const noPreheal = /pushHealFloatText\(/.test(eng) && !/round\(pctx\.hpMax \* 0\.35\)|pctx\.hpMax \* 0\.35/.test(eng)
    if (noPreheal) sig.push('t62（B-06）：Digit 键只发送 1:47 请求（删除本地 round(pctx.hpMax*0.35) 预加/预飘字）；恢复仅在 main.onStackableUsed 成功后经 pushHealFloatText 飘字（t63 复审通过）')
    else sig.push('dungeonEngine 仍本地预加 35% HP/MP 或未接 pushHealFloatText')
    const ack = /resolveStackableAck/.test(main) && /onStackableUsed/.test(main)
    if (ack) sig.push('main.onStackableUsed(ok, slot)：成功 → resolveStackableAck（PVF 数值恢复并扣 1 个）；失败 → 只 toast、不改 HP/MP/不扣数量；未就绪 → 显式回退 35% + 告警（CONSUMABLE_FALLBACK_RATE）——t63 复审 B-06 通过')
    else sig.push('main 未接 onStackableUsed/resolveStackableAck')
    const pvf = /consumableValuesFromPvf/.test(main) && /peekStackable\(/.test(cata) && /loadStackable\(/.test(cata)
    if (pvf) sig.push('t61（E-13）：consumableValuesFromPvf ← catalog.peekStackable（stackableParser/stackableLoader）；+ 固定值 / % 千分比（×10）；就绪但无恢复字段按 0 恢复不回退 35%；冷却/限制仅诊断不拦截（服务端 1:47 权威）；数据侧解析/加载/诊断 t63 复审通过')
    // t68（BF-R4-01/04/05/06）已落盘：% / aux 忽略 / target=party 的 provisional 告警+登记、写回门控、A-04 残留、文档 15 处。
    // 但 E-13 的 %/aux/target 语义仍是 **provisional 假设**（t58 U5：有告警+登记 ≠ 语义正确）→ CE-15 仍 partial，不写「E-13 语义正确」；t70 round-5 复审 pass（completed）。
    const fbKeys =
      /ext:consumable\.recovery\.pctOfMax/.test(cbt) &&
      /ext:consumable\.recovery\.auxIgnored/.test(cbt) &&
      /ext:consumable\.recovery\.partyTargetAsSelf/.test(cbt) &&
      /ext:consumable\.recovery\.fallbackRate35/.test(cbt)
    const warnInCode = /t68\/BF-R4-01/.test(consum) && /provisional/i.test(consum) && /aux/i.test(consum) && /warnings\.push\(/.test(consum)
    const wbFix = /resolveStackableWriteback/.test(consum) && /resolveStackableWriteback/.test(main) && !/res\.healHp > 0 \|\| res\.healMp > 0/.test(main)
    const r4Fixed = fbKeys && warnInCode
    if (r4Fixed) {
      sig.push('t68（BF-R4-01）：consumableEffect 对 `%`（上限百分比/立即全额假设）、`+` 固定值、aux 忽略、target=party 按 self 产出 provisional 告警（含 t68/BF-R4-01 与登记键名，Set 去重）经 resolveConsumableRecover().warnings 返回并由 main.stackableWarned 去重输出；PROVISIONAL_FALLBACKS 登记 ext:consumable.recovery.{pctOfMax,auxIgnored,partyTargetAsSelf,fallbackRate35}（4 键；行为数值不变）—— t63 findings BF-R4-01 已由 t68 关闭（t70 round-5 复审 pass（completed））')
    } else {
      sig.push('t63 BF-R4-01（未修）：resolveConsumableRecover 在 source=\'pvf\' 时把 `%` 当「上限百分比、立即全额」的确定语义、warnings=[]；静默忽略 aux（真实 83 行≠1000）与 target=party（3 行）；CONSUMABLE_FALLBACK_RATE=0.35 未入 PROVISIONAL_FALLBACKS（BF-R4-02）')
    }
    if (wbFix) sig.push('t68（BF-R4-04）：成功 ack 后经 resolveStackableWriteback 写回（applied 即写回、clamp；飘字仅正向且实际变化）——旧 `res.healHp > 0 || res.healMp > 0` 门控已删，纯负值/零恢复不再丢弃写回')
    else sig.push('BF-R4-04 写回门控未修（main.ts 旧 healHp>0||healMp>0 仍在）')
    if (/仅诊断兼容/.test(readText(path.join(WEB, 'src/data/consumableEffect.ts')) || '') || /仅诊断兼容/.test(readText(path.join(WEB, 'src/data-pvf/combat.ts')) || '')) sig.push('t68（BF-R4-05）：A-04 残留清理——monsterAi source 联合移除 atk.hitInfo.diagnostic-only 死成员（无返回路径）；atkHitInfoReachCandidate 保留 @deprecated 仅诊断兼容、atk.hitInfo.unconfirmed 占位键 note 注明仅诊断兼容（A-04 语义不变）')
    add(
      'CE-15',
      '消耗品（t62 B-06 + t61 E-13；t63 复审：B-06 与 E-13 数据侧通过，E-13 引擎侧 `%`/aux/target 为 provisional 假设需告警+登记）：1:47 成功 ack 后才应用 PVF stackable 数值恢复 HP/MP；失败不改状态不扣数量；数值未就绪显式回退 35% 并告警；冷却/限制仅诊断不拦截',
      sig,
      noPreheal && ack && pvf && /consumableValuesFromPvf/.test(consum),
      [/T62-B06-NO-PREHEAL/, /T62-B06-ACK-FAIL/, /T62-B06-ACK-SUCCESS-PVF/, /T62-B06-ACK-FALLBACK/, /T62-E13-PVF-VALUES/, /T62-E13-GATES/, /T62-B06-E13-SOURCE/, /t61\/E-13/],
      '消耗品未等 1:47 ack 即本地预加/或未消费 PVF stackable 数据',
      null,
      {
        residual: 'E-13 的 `%`（上限百分比、立即全额恢复）/aux 第 3 数忽略/target=party 按 self 仍为 **provisional 假设**（t61 stackableParser 标注；服务端 consumable.js 把第 3 数命名 durationMs 与之冲突）：t63 findings 已由 t68 关闭（BF-R4-01 补 provisional 告警 + 登记 ext:consumable.recovery.{pctOfMax,auxIgnored,partyTargetAsSelf,fallbackRate35}；BF-R4-04 写回门控、BF-R4-05 残留清理、BF-R4-06 文档 15 处）；t69 证据表补 .stk 9 条（140 条；verified 79/provisional 30/unverified 19/unknown 12）；t67 门禁收窄 + 纳新文件（blockers 0/warnings 0/infos 18/ignoredHits 341、自检 11/11、--demo t49 R1+R2、t55 PASS）。B-06 ack 时序与 E-13 数据侧通过（t63）；**provisional 通过 ≠ 语义正确（t58 U5）→ 不得写「E-13 语义正确」，CE-15 保持 partial**（t70 round-5 复审 pass（completed））；另 buff/状态类效果仅按 0 恢复未应用、城镇成功 ack 无引擎飘字/动画',
        boundary: 'B-06/E-13：stackable.lst 9,587 条、.stk 6,703–6,710 个（t61 扫描；t63 复核 6,703 个真实 .stk 解析 0 threw）；恢复值 op + 固定 / % 上限百分比（×10 千分比）；`%`/aux/target 为 **provisional 假设**（t61 stackableParser 标注，服务端 consumable.js 命名 durationMs 相冲突）；35% 回退为显式 provisional（CONSUMABLE_FALLBACK_RATE=0.35）；A12 stackable 无地图/城镇限制字段（t63 复核：仅 consumption_1254/1255/1256 的 [skill] 块内 [dungeon type] 为技能条件）→ 城镇/副本限制由服务端规则；冷却/限制仅诊断不拦截；城镇成功 ack 后应用 HP/MP 但无引擎飘字/动画',
      },
    )
  }
  // CE-16（t73）怪物移动速度/步进：默认回退旧 Web 显式包络（clamp(moveSpeed/260,0.85,2.1)px/tick×60Hz）；<=0→0 不移动；
  // 步进按剩余距离截断（不越过玩家）；出生越界不瞬移。PC 真实速度换算仍待实证（t74 逆向专项进行中）→ partial，不写「速度已证正确」。
  {
    const sig = []
    const legacyEnv = /legacy-envelope-fallback/.test(ai) && /legacyPerTickDivisor/.test(cbt) && /clampMonsterChaseStep\(/.test(ai)
    if (legacyEnv) sig.push('t73（数据层）：resolveMonsterProgression 默认 → 旧 Web 显式 provisional 包络 clamp(moveSpeed/260, 0.85, 2.1) px/tick × tickHz（缺省 60）→ px/s（goblin 300→69.230769、botticelli 900→126 封顶、1→51、缺省 300→69.23）；moveSpeed<=0 → 0 不移动（moveSpeedMode=non-positive-zero；旧下限 0.85 抬起 bug 已修）；profile verified/provisional 可覆盖（provisional 告警+fallbackUsed.push(monster.moveSpeed.toPxPerSec)）')
    else sig.push('未找到 t73 旧 Web 包络回退实现（legacy-envelope-fallback / legacyPerTickDivisor / clampMonsterChaseStep）')
    const stepClamp = /clampMonsterChaseStep\(/.test(ai)
    if (stepClamp) sig.push('t73（数据层）：clampMonsterChaseStep(toTarget, stepPx, stopPx) 按 sign×min(stepPx, max(0,|toTarget|-stop)) 截断步进——不越过玩家/不两侧翻转（停步阈值 12/6 由 decide resolveCoef 同源，t65 B-01）')
    else sig.push('未找到 t73 步进限幅（clampMonsterChaseStep）')
    const spawnGuard = /clampMonsterMoveToWalkRect\(/.test(ai) && /clampMonsterMoveToWalkRect\(/.test(eng)
    if (spawnGuard) sig.push('t73（引擎层）：移动段改用 clampMonsterMoveToWalkRect——在 walkRect 内/边界照旧轴钳制（x±18 / y±8）；出生在界外时不拉回（仅允许朝界内移动、朝界外不动）→ 不瞬移；t49 原坐标/t49mobout 告警保留；A-14/B-01 语义不变')
    else sig.push('未找到 t73 出生越界防瞬移接线（clampMonsterMoveToWalkRect）')
    const fbKeys73 = ['ext:monster.moveSpeed.legacyPerTickDivisor', 'ext:monster.moveSpeed.legacyPerTickMin', 'ext:monster.moveSpeed.legacyPerTickMax', 'ext:monster.moveSpeed.legacyEnvelope', 'ext:monster.moveSpeed.zeroNoMove', 'ext:monster.moveSpeed.missingDefault'].every((k) => cbt.includes(k))
    if (fbKeys73) sig.push('回退登记：combat.ts PROVISIONAL_FALLBACKS 追加 ext:monster.moveSpeed.{legacyPerTickDivisor=260, legacyPerTickMin=0.85, legacyPerTickMax=2.1, legacyEnvelope, zeroNoMove, missingDefault}（source/note 标旧 Web 现状、非 PC 实证）；告警明示 t73 回退路径')
    else sig.push('t73 新回退键未全部登记（combat.ts PROVISIONAL_FALLBACKS）')
    add(
      'CE-16',
      '怪物移动速度/步进（t73 回退旧 Web 显式 provisional 包络）：默认 clamp(moveSpeed/260,0.85,2.1)px/tick × 60Hz（goblin 300→69.230769 px/s、800/2000→126、≤0→0 不移动）；步进按剩余距离截断（不越过）；出生越界不瞬移；**t74 已完成：`.mob [move speed]` 直读 px/s 被反证（玩家 .chr 780~960 vs 实测 143 px/s；怪物基准未定位，真实换算仍 unresolved；69.2/126 仅旧 Web 历史包络、非 PC 事实）→ partial**',
      sig,
      legacyEnv && stepClamp && spawnGuard && fbKeys73,
      [/T73-MOVE-SPEED/, /T73-SPAWN-OUTSIDE/, /T73-/, /t65\/BATTLE-B01/],
      '未找到 t73 移动速度回退旧 Web 包络 / 步进限幅 / 出生越界防瞬移接线',
      null,
      {
        residual: 't73 只是回退到旧 Web 显式 provisional 包络（clamp(moveSpeed/260,0.85,2.1) px/tick × 60Hz），**PC 真实速度换算仍待实证**（t3 §5.2 U4；t56 mob.move_speed=unverified；**t74 已完成：`.mob [move speed]` 直接 px/s 被反证——玩家 .chr 同字段 780~960 vs 实测行走 143 px/s（移动 attr/1000）；怪物基准速度/+0x62C→setMoveSpeed 搬运点未定位（still-unresolved）；69.2/126 仅旧 Web 历史包络、不是 PC 事实**）→ 不得写「速度已证正确」；本项保持 partial。另：profile verified/provisional 可用 monster.moveSpeed.toPxPerSec 显式覆盖（provisional 告警+登记，非 PC 实证）；**t73 新键已随 t74/t86 证据表补登记**（docs/audit/pvf-semantics-evidence.json entries 140、provisionalFallbacks.entries 89；t73 当时 5 条新 INFO 已不再计入）；当前主门禁 infos=50 为 47 条 t65/t66 新增 ext:* 回退键未逐键登记 +1 无消费者键 +1 magic +1 源文件覆盖清单（与 t73 无关）；其余见 CE-03/CE-04/CE-07 遗留',
        boundary: 't74 结论：`.mob [move speed]` 直接 px/s 被反证（玩家 .chr 780~960 vs 实测行走 143 px/s；怪物基准未定位）；t73 包络仅为旧 Web 历史回退、非 PC 事实；t74 后证据表补 5 键（门禁 infos 23→18）；t76 扫描面扩大后主门禁 infos=50（47 条 t65/t66 ext:* 未登记回退键 +1 无消费者键 +1 magic +1 源文件覆盖 INFO）；t86 后证据表 entries 140 / provisionalFallbacks.entries 89。t73 反例回归：goblin 300→69.23076923076923 px/s（perTick 1.153846 px/tick）；botticelli 900→126（封顶 2.1 px/tick）；800/2000→126；1→51（下限 0.85）；0/−50→0 不移动；缺省 300→69.23；decide dt=100ms → dx=-6.923076923076923、dy=4.5（stepPx×0.65）；大步长（dt=20000ms、距离 200px）→ dx=-188（停在停步阈值 12px、不越过玩家）；0 速度决定 dx=dy=0。旧断言同步来源 docs/verify/line-b/t73-move-speed-rollback.md §3 旧断言更新清单（tests/acceptance 的 AI-01/AI-02/PVF-08、AI-06 已同步为 t73 新包络，并保留不越过玩家/0 速度不动/攻击时序 220-520-冷却 1500×0.925 断言）',
      },
    )
  }
  // CE-17（t80 + t83/t84 round-7 修复）引擎层审计修复与显式 opt-in 策略：
  //  SA2-05 怪物受击硬直（默认 pc-evidence 199ms 不消费 hitRecovery；仅 opt-in web-formula 走旧公式）、
  //  SA2-06 受击初速（默认 reaction 800/400，不消费 knockbackX；仅 opt-in legacy-go-times-3.6 才 |kb|×3.6）、
  //  SA2-07 lineA 告警启动可达、SA2-02 攻速 scalePolicy（t102 起默认 divide、legacy 仅显式 opt-in，已在 CE-05 记录）。
  //  三策略经 profile.lineA.hitRecoveryPolicy / pushAsidePolicy、profile.monster.attackSpeed.scalePolicy 落地（t84 F2）；
  //  默认均为已实证/旧基线；opt-in 是旧占位、待 PC 实证 → partial。
  {
    const sig = []
    const hitstun = /resolveT80MonsterHitstun\(/.test(eng) && /T80_HIT_RECOVERY_FALLBACKS/.test(eng)
    if (hitstun) sig.push('t80（SA2-05）：怪物受击硬直走 resolveT80MonsterHitstun（默认 pc-evidence：damage/down 199ms=trunc(hitStopRaw×0.01×333)，hitRecovery 不参与、显式告警；hitRecovery>20000 clamp 20000+告警；仅 profile.lineA.hitRecoveryPolicy="web-formula" 显式 opt-in 才走旧 web 自造公式 clamp(520−0.22×rec,220,560) 并调 resolveMonsterHitstunMs）')
    else sig.push('未找到 t80 怪物受击硬直接入（resolveT80MonsterHitstun / T80_HIT_RECOVERY_FALLBACKS）')
    const knock = /resolveT80MonsterKnockbackSpeed\(/.test(eng) && /T80_PUSH_ASIDE_FALLBACKS/.test(eng)
    const knockDefaultReaction = /pushAsidePolicy/.test(eng) && /legacy-go-times-3\.6/.test(eng) && /optInPolicy/.test(eng)
    if (knock && knockDefaultReaction) sig.push('t83（F1，round-7 阻断修复）：受击初速默认恢复已实证 reaction 800/400、不消费 knockbackX（push aside 仅诊断告警「未消费」；0/负值回退 reaction 原速）；仅 profile.lineA.pushAsidePolicy="legacy-go-times-3.6"（opt-in，亦接受别名 web-go-times-3.6）且 kb>0 才 |knockbackX|×3.6 + 告警 + 登记（T80_PUSH_ASIDE_FALLBACKS.speedPerUnit=3.6，provisional）；accel 按最终 speed/delay 同式重算')
    else if (knock) sig.push('t80（SA2-06）：.atk [push aside]/技能 knockbackX → 受击初速 |knockbackX|×3.6（旧 Go 换算 provisional、登记 T80_PUSH_ASIDE_FALLBACKS；0 不改变；accel 按最终 speed/delay 同式重算）')
    else sig.push('未找到 t80 knockbackX/pushAside 接入（resolveT80MonsterKnockbackSpeed / T80_PUSH_ASIDE_FALLBACKS）')
    const lineA = /this\.warnLineAProvisional\(this\.profile\)/.test(eng)
    if (lineA) sig.push('t80（SA2-07）：lineA provisional 逐项告警在构造器真实启动路径可达（this.warnLineAProvisional(this.profile)，warnOnce 去重）+ main 启动顺序补救')
    else sig.push('未找到 t80 lineA 告警启动可达接线（构造器 this.warnLineAProvisional(this.profile)）')
    const ppSrc = readText(path.join(WEB, 'src/data/physicsProfile.ts')) || ''
    const policyFields = /hitRecoveryPolicy/.test(ppSrc) && /pushAsidePolicy/.test(ppSrc) && /scalePolicy/.test(readText(path.join(WEB, 'src/data-pvf/types.ts')) || '')
    if (policyFields) sig.push('t84（F2/F7）：三策略字段真实 profile 路径可达——physicsProfile.LineAExtras/parsePhysicsProfile 解析 lineA.hitRecoveryPolicy（pc-evidence|web-formula）与 lineA.pushAsidePolicy（reaction|legacy-go-times-3.6），types.MonsterAttackSpeedCoefs 声明 scalePolicy（legacy|divide），A12 基线/profiles JSON 显式默认（hitRecoveryPolicy=pc-evidence、pushAsidePolicy=reaction；scalePolicy 自 t102 起显式 divide（默认）、legacy 仅 opt-in）')
    else sig.push('未检测到 t84 profile 策略字段（physicsProfile hitRecoveryPolicy/pushAsidePolicy、types scalePolicy）')
    add(
      'CE-17',
      't80 引擎层审计修复与策略 opt-in（SA2-05 受击硬直默认 pc-evidence 199ms；SA2-06 受击初速默认 reaction 800/400、×3.6 仅 opt-in legacy-go-times-3.6；SA2-07 lineA 告警启动可达；SA2-02 攻速 scalePolicy 自 t102 起默认 divide（legacy 仅显式 opt-in）见 CE-05）：旧行为回退 + 待 PC 实证 → partial',
      sig,
      hitstun && knock && knockDefaultReaction && lineA && policyFields,
      [/T80-SA2-05/, /T80-SA2-06/, /T80-SA2-07/],
      '未找到 t80 SA2-05/06/07 接线或 t83/t84 策略字段（resolveT80MonsterHitstun / resolveT80MonsterKnockbackSpeed、pushAsidePolicy opt-in、physicsProfile/types 策略字段）',
      null,
      {
        residual: '旧行为回退 + 待 PC 实证，不写「硬直/击退公式已证正确」，CE-17 保持 partial：SA2-05 默认 pc-evidence 199ms（hitStopRaw=60 仍是工具默认 provisional；hitRecovery 不参与、仅显式 opt-in web-formula 才走旧 web 自造公式；t3 U6 怪物是否沿用玩家公式未实证）；SA2-06 默认**恢复已实证 reaction 初速 800/400、不消费 knockbackX/push aside**（t83/F1 修：t80 曾默认把 800/400 改成未实证 |kb|×3.6——真实剑士 attack1 push aside=30 → vx 108 vs 800 慢 7.4×、max 7100→25560、2537/2915 正值样本受影响；现仅 profile.lineA.pushAsidePolicy="legacy-go-times-3.6" opt-in 才 ×3.6，旧 Go 近似 provisional；.atk [push aside] PC 消费点未定位 t1 §11#9；负值 48 个回退 reaction 原速、语义未评估待校准）；SA2-07 为告警可达性修复（不涉语义）；三策略均经 profile JSON 可切换（t84/F2 落地，A12 基线显式默认；scalePolicy 默认值自 t102 起为 divide、legacy 仅显式 opt-in）；证据表登记由 t86/F3 负责',
        boundary: 'hitRecovery 真实数据 n=1052、中位 900、p90 1300、max 9,600,000（nugol）→ >20000 clamp 20000 + 告警（数据 sanity 阈值非 PC 规则）；SA2-06 knockbackX 非零样本 2537 个（中位 100、p90 450、max 7100，kbZero 330、kbNeg 48）；before/after（t83 前后）：push aside=30 → 默认 800 px/s（旧 t80 错 108）、7100 → 默认 800（旧 t80 错 25560）；t83/t84 测试通过（T80-SA2-05/06/07、t83/t84 新测）；resolveMonsterHitstunMs 仅 web-formula opt-in 调用；t76/t85 行为门禁四模型 stats 实测默认 hitReaction currentSpeed 400..800 median 800、pushAppliedSamples 0、policiesSeen ["reaction"]，hitstun 199ms/pc-evidence。',
      },
    )
  }

  const passed = items.filter((i) => i.status === 'passed').length
  const verdict = passed === items.length ? 'passed' : 'partial'
  const gaps = items.filter((i) => i.status !== 'passed').map((i) => `${i.id}: ${i.gaps.join(' ')}`)
  return {
    checkedAt: new Date().toISOString(),
    scope: '战斗体验验收项（用户实机反馈：打怪判定/怪物位置/怪物移动/玩家攻速/攻击范围；2027-01-01 14:15「怪物不会动」纠正）— t48 数据侧 + t49 引擎侧 + t52 修复 + t55 [fixed] 误判纠正；实测后才 passed',
    sources: ['captain 2027-01-01 t48/t49 任务描述与要点', 'docs/impl/battle-feel.md §9/§11（t49 provisional 与未覆盖项）', 'docs/impl/line-b-data-ai.md §11（t48 接口/全量核对）', 'captain 2027-01-01 14:15「怪物不会动」纠正：.map [monster] 16,219/16,222≈99.4% 带 [fixed]、lorien 107/108/109 全部 [fixed] [normal]、t3 U7 语义未确认、t49 误判 → t55 撤销；CE-11'],
    testEvidence: {
      available: ev.available,
      ok: ev.ok,
      stale: ev.stale,
      shaMatch: ev.shaMatch ?? null,
      reason: ev.reason,
      ranAt: ev.ranAt,
      tests: ev.tests,
      pass: ev.pass,
      fail: ev.fail,
      skipped: ev.skipped,
      outputSha256: ev.outputSha256,
      suites: (ev.suites || []).map((s) => ({ key: s.key, files: s.files, hook: s.hook, exitCode: s.exitCode, tests: s.tests, pass: s.pass, fail: s.fail, skipped: s.skipped, ok: s.ok })),
      artifact: 'web-client/scripts/acceptance/artifacts/combat-experience-test-output.json',
      dir: 'web-client/tests/battle/',
    },
    items,
    passedCount: passed,
    totalCount: items.length,
    verdict,
    r2a10: detectR2A10(ev),
    gaps,
    reason:
      verdict === 'passed'
        ? `全部 ${items.length} 项战斗体验验收项通过（源码接线 + 真实测试输出）`
        : `战斗体验验收项 ${passed}/${items.length} 通过；未通过/partial：${items.filter((i) => i.status !== 'passed').map((i) => `${i.id}(${i.status})`).join('、')}（见 artifacts/combat-experience-status.json）`,
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rec = runBattleRegression()
  fs.mkdirSync(ARTIFACTS, { recursive: true })
  fs.writeFileSync(OUT_FILE, JSON.stringify(rec, null, 2))
  const result = detectCombatExperience()
  const args = process.argv.slice(2)
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--json') {
      const out = path.resolve(args[++i])
      fs.mkdirSync(path.dirname(out), { recursive: true })
      fs.writeFileSync(out, JSON.stringify(result, null, 2))
    }
  }
  console.log(`COMBAT_EXPERIENCE_STATUS verdict=${result.verdict} (${result.passedCount}/${result.totalCount} 项通过)`)
  for (const it of result.items) console.log(`  [${it.status}] ${it.id} — ${it.label.slice(0, 80)}`)
  console.log(`  tests: available=${result.testEvidence.available} ok=${result.testEvidence.ok} tests=${result.testEvidence.pass ?? '—'}/${result.testEvidence.tests ?? '—'} stale=${result.testEvidence.stale}`)
  console.log(`  reason: ${result.reason}`)
  process.exit(0)
}
