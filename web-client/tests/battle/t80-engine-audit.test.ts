// t80（全盘审计 self-audit-2 引擎层修复）行为/源码测试：
//  SA2-07：lineA provisional 告警在真实启动路径可见且只一次（构造器 warnLineAProvisional；main 顺序补救；main:516 跳过 [lineA:*]）
//  SA2-05：怪物受击硬直 hitRecovery —— 默认 pc-evidence 不消费并显式告警；异常值 >20000 clamp + 告警；opt-in web-formula 走 resolveMonsterHitstunMs（死代码接入）
//  SA2-06（t83 F1/F5 更正）：默认 reaction 不消费 knockbackX（保持 800/400、199ms）；仅 opt-in lineA.pushAsidePolicy='legacy-go-times-3.6' 才用 |knockbackX|×3.6；负值文案与 0/缺失区分
//  SA2-02：attackSpeed ÷ scale 默认 legacy 不缩放（data-pvf 测试已覆盖，本文件仅源码/诊断断言）
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t80-engine-audit.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  PvfDungeonEngine,
  T80_HIT_RECOVERY_FALLBACKS,
  T80_PUSH_ASIDE_FALLBACKS,
  resolveT80MonsterHitstun,
  resolveT80MonsterKnockbackSpeed,
  sanitizeT80MonsterHitRecovery,
} from '../../src/dungeonEngine.ts'
import { A12_BASELINE_PROFILE } from '../../src/data-pvf/index.ts'
import { DEFAULT_PHYSICS_PROFILE } from '../../src/data/physicsProfile.ts'

const SRC_ENGINE = fs.readFileSync(fileURLToPath(new URL('../../src/dungeonEngine.ts', import.meta.url)), 'utf8')
const SRC_MAIN = fs.readFileSync(fileURLToPath(new URL('../../src/main.ts', import.meta.url)), 'utf8')

function captureWarn<T>(fn: () => T): { result: T; warns: string[] } {
  const warns: string[] = []
  const orig = console.warn
  console.warn = (...a: any[]) => warns.push(a.map((x) => (typeof x === 'string' ? x : String(x))).join(' '))
  try {
    return { result: fn(), warns }
  } finally {
    console.warn = orig
  }
}

function makeEngine(profile: any): { engine: any; warns: string[]; restore: () => void } {
  const warns: string[] = []
  const orig = console.warn
  console.warn = (...a: any[]) => warns.push(a.map((x) => (typeof x === 'string' ? x : String(x))).join(' '))
  const client: any = { sendDieMonster: () => {} }
  const engine = new PvfDungeonEngine({} as any, {} as any, {} as any, {} as any, {} as any, {} as any, client, profile) as any
  engine.setVersionProfile(A12_BASELINE_PROFILE as any)
  return { engine, warns, restore: () => (console.warn = orig) }
}

function fakeMob(hitRecovery: number | undefined, over: any = {}): any {
  return {
    objId: 501,
    hp: 5000,
    hpMax: 5000,
    state: 'stay',
    stateMs: 0,
    x: 320,
    y: 240,
    z: 0,
    vz: 0,
    vx: 0,
    knockbackAccel: 0,
    facingLeft: false,
    invulnMs: 0,
    freezeMs: 0,
    stunMs: 0,
    electroMs: 0,
    electroBonusDmg: 0,
    grabbedByPlayer: false,
    deadSent: false,
    hitstunMs: 0,
    hurtTicks: 0,
    aiCooldownMs: 0,
    downTicksLeft: 0,
    def: { hitRecovery, width: 40, depth: 10, floatingHeight: 0 },
    ...over,
  }
}

/* ============================== SA2-07 ============================== */

test('T80-SA2-07：构造器路径输出 lineA provisional 告警（真实启动可见）；再次 setPhysicsProfile 同 profile 不重复输出（warnOnce 去重）', () => {
  const prof = structuredClone(DEFAULT_PHYSICS_PROFILE)
  const expectedItems = (prof as any).lineAProvisional?.length ?? 0
  assert.ok(expectedItems > 0, 'DEFAULT profile 应有 lineAProvisional 项（parse 填充）')
  const h = makeEngine(prof)
  try {
    const first = h.warns.filter((w) => w.includes('[lineA:'))
    assert.equal(first.length, expectedItems, `构造器应输出全部 ${expectedItems} 条 [lineA:*] 告警（实测 ${first.length}）`)
    assert.ok(first.every((w) => w.includes('[lineA:') && w.includes('t65/B-02-B-03')), '每条告警带登记键与 provisional/uncertain 标记')
    const nAfterCtor = h.warns.length
    // 构造后再 setPhysicsProfile(同 profile)：warnOnce 去重 → 不再新增 lineA 告警
    h.engine.setPhysicsProfile(prof)
    assert.equal(h.warns.length, nAfterCtor, 'warnOnce 去重：构造后再次 setPhysicsProfile 不重复输出')
    const again = captureWarn(() => new PvfDungeonEngine({} as any, {} as any, {} as any, {} as any, {} as any, {} as any, { sendDieMonster: () => {} } as any, prof) as any)
    assert.equal(again.warns.filter((w) => w.includes('[lineA:')).length, expectedItems, '每次新建引擎实例仍输出（实例级 warnedCombat，非全局静默）')
  } finally {
    h.restore()
  }
})

test('T80-SA2-07：main 启动顺序补救（new 之后有 dungeon.setPhysicsProfile）且 main 启动 warnings 循环排除 [lineA:*]（避免重复轰炸）', () => {
  const iSetBefore = SRC_MAIN.indexOf('this.setPhysicsProfile(loadRes.profile)')
  const iNew = SRC_MAIN.indexOf('new PvfDungeonEngine(')
  assert.ok(iSetBefore > 0 && iNew > 0, 'main 含 setPhysicsProfile 与 new PvfDungeonEngine')
  assert.ok(iSetBefore < iNew, 'main.setPhysicsProfile 仍早于 new（历史顺序保留）')
  const iSetAfter = SRC_MAIN.indexOf('this.dungeon.setPhysicsProfile(this.physicsProfile)', iNew)
  assert.ok(iSetAfter > iNew, 'new PvfDungeonEngine 之后有 this.dungeon.setPhysicsProfile(this.physicsProfile)（审计 autoRule：main.setPhysicsProfile 行 < new 行 且之后无 dungeon.setPhysicsProfile → fail）')
  assert.ok(SRC_MAIN.includes("if (w.includes('[lineA:')) continue"), 'main 启动 warnings 循环跳过 [lineA:*] 项（由引擎 warnLineAProvisional 统一输出，只一次）')
  // 引擎侧：构造器直接调用 warnLineAProvisional
  assert.ok(/this\.profile = profile \?\? DEFAULT_PHYSICS_PROFILE\s*\n\s*\/\/[^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*this\.warnLineAProvisional\(this\.profile\)/.test(SRC_ENGINE), '构造器调用 this.warnLineAProvisional(this.profile)')
})

/* ============================== SA2-05 ============================== */

test('T80-SA2-05：hitRecovery 变体（0/500/1400/20000）→ damage/down 硬直均为 199ms（pc-evidence：hitRecovery 不参与）+ 显式告警（不得静默）', () => {
  // 纯函数（与引擎同源）：computeHitReaction 的 baseDelayMs=199（hitStopRaw=60）
  for (const rec of [0, 500, 1400, 20000]) {
    const r1 = resolveT80MonsterHitstun({ profile: DEFAULT_PHYSICS_PROFILE, versionProfile: null as any, reactionClass: 1, baseDelayMs: 199, hitRecovery: rec })
    assert.equal(r1.delayMs, 199, `damage reaction：hitRecovery=${rec} 仍 199ms（sub_5062F0 class 1 不看 hitRecovery）`)
    assert.equal(r1.policy, 'pc-evidence')
    assert.ok(r1.warnings.some((w) => w.includes('hitRecovery not consumed for damage/down') && w.includes('class 1')), '显式告警 hitRecovery not consumed for damage/down')
    const r2 = resolveT80MonsterHitstun({ profile: DEFAULT_PHYSICS_PROFILE, versionProfile: null as any, reactionClass: 2, baseDelayMs: 199, hitRecovery: rec })
    assert.equal(r2.delayMs, 199, `down reaction：hitRecovery=${rec} 仍 199ms`)
    assert.ok(r2.warnings.some((w) => w.includes('hitRecovery not consumed for damage/down') && w.includes('class 2')))
  }
  // 引擎行为：真实走 damageSingleMonster（vx/hitstunMs），hitRecovery 0 vs 1400 硬直一致 199
  const h = makeEngine(structuredClone(DEFAULT_PHYSICS_PROFILE))
  try {
    const out: number[] = []
    for (const rec of [0, 500, 1400]) {
      const mob = fakeMob(rec)
      h.engine.damageSingleMonster(mob, 300, 0, 0, 'damage', { selfActorId: 10002 })
      out.push(mob.hitstunMs)
    }
    assert.deepEqual(out, [199, 199, 199], 'damage reaction：hitRecovery 0/500/1400 → 硬直均 199ms')
    assert.ok(h.warns.some((w) => w.includes('t80/SA2-05') && w.includes('hitRecovery not consumed for damage/down')), '引擎路径显式告警')
    const downMob = fakeMob(1400)
    h.engine.damageSingleMonster(downMob, 300, 0, 0, 'down', { selfActorId: 10002 })
    assert.equal(downMob.hitstunMs, 199, 'down reaction 硬直 199ms（不消费 hitRecovery）')
    assert.equal(downMob.state, 'down')
  } finally {
    h.restore()
  }
})

test('T80-SA2-05：hitRecovery 数据异常 >20000（含真实 max 9,600,000）→ clamp 到 20000 + 告警；0/缺失/负数处理', () => {
  const r = sanitizeT80MonsterHitRecovery(9600000, 500)
  assert.equal(r.hitRecovery, 20000, '9600000 → clamp 20000')
  assert.equal(r.clamped, true)
  assert.ok(r.warnings.some((w) => w.includes('9600000') && w.includes('20000') && w.includes('clamp')), '异常值告警含原值/上限/clamp')
  assert.equal(T80_HIT_RECOVERY_FALLBACKS.outlierMaxMs, 20000)
  assert.equal(sanitizeT80MonsterHitRecovery(20000, 500).clamped, false)
  assert.equal(sanitizeT80MonsterHitRecovery(20001, 500).hitRecovery, 20000)
  const missing = sanitizeT80MonsterHitRecovery(undefined, 500)
  assert.equal(missing.hitRecovery, 500, '缺失 → profile 兜底 500')
  assert.equal(missing.warnings.length, 0)
  const neg = sanitizeT80MonsterHitRecovery(-5, 500)
  assert.equal(neg.hitRecovery, 0)
  assert.ok(neg.warnings.some((w) => w.includes('< 0')))
  // 引擎路径：9,600,000 的怪 → clamp 告警可见
  const h = makeEngine(structuredClone(DEFAULT_PHYSICS_PROFILE))
  try {
    const mob = fakeMob(9600000)
    h.engine.damageSingleMonster(mob, 300, 0, 0, 'damage', { selfActorId: 10002 })
    assert.equal(mob.hitstunMs, 199)
    assert.ok(h.warns.some((w) => w.includes('t80/SA2-05') && w.includes('9600000')), '引擎路径异常值告警')
  } finally {
    h.restore()
  }
})

test('T80-SA2-05：profile 显式 opt-in web-formula → 旧 web 自造公式 clamp(520−0.22×rec,220,560) 生效（provisional 告警）；resolveMonsterHitstunMs 死代码已接入', () => {
  const prof = structuredClone(DEFAULT_PHYSICS_PROFILE) as any
  prof.lineA.hitRecoveryPolicy = 'web-formula'
  // 纯函数
  const a = resolveT80MonsterHitstun({ profile: prof, versionProfile: A12_BASELINE_PROFILE as any, reactionClass: 1, baseDelayMs: 199, hitRecovery: 900 })
  assert.equal(a.policy, 'web-formula')
  assert.equal(a.delayMs, Math.round(520 - 900 * 0.22), 'clamp(520−0.22×900)=322')
  assert.ok(a.warnings.some((w) => w.includes("hitRecoveryPolicy='web-formula'") && w.includes('provisional') && w.includes('322')), 'web-formula 显式告警')
  assert.ok(a.fallbackUsed.length > 0, 'web-formula 登记回退键（resolveMonsterHitstunMs 走回退表）')
  const b = resolveT80MonsterHitstun({ profile: prof, versionProfile: A12_BASELINE_PROFILE as any, reactionClass: 2, baseDelayMs: 199, hitRecovery: 500 })
  assert.equal(b.delayMs, 410, '520−0.22×500=410')
  const c = resolveT80MonsterHitstun({ profile: prof, versionProfile: A12_BASELINE_PROFILE as any, reactionClass: 2, baseDelayMs: 199, hitRecovery: 2000 })
  assert.equal(c.delayMs, 220, 'clamp 下限 220')
  // 引擎行为：hitRecovery 500 vs 1400 → 硬直 410 vs 220（1400 时 520−0.22×1400=212 → clamp 下限 220）
  const h = makeEngine(prof)
  try {
    const m1 = fakeMob(500)
    h.engine.damageSingleMonster(m1, 300, 0, 0, 'damage', { selfActorId: 10002 })
    const m2 = fakeMob(1400)
    h.engine.damageSingleMonster(m2, 300, 0, 0, 'damage', { selfActorId: 10002 })
    assert.equal(m1.hitstunMs, 410)
    assert.equal(m2.hitstunMs, 220)
    assert.notEqual(m1.hitstunMs, m2.hitstunMs, 'opt-in web-formula：hitRecovery 500 vs 1400 硬直不同')
  } finally {
    h.restore()
  }
  // 死代码接入：引擎导入并消费 resolveMonsterHitstunMs
  assert.ok(SRC_ENGINE.includes('resolveMonsterHitstunMs'), 'engine 引用 resolveMonsterHitstunMs')
  assert.ok(SRC_ENGINE.includes('resolveMonsterHitstunMs(input.versionProfile, input.hitRecovery'), 'resolveT80MonsterHitstun 内调用 resolveMonsterHitstunMs（死代码接入）')
})

/* ============================== SA2-06 ============================== */

test('T80-SA2-06（t83/round-7 F1）：默认 reaction 不消费 knockbackX（damage 800 / down 400 不变、199ms）；仅 opt-in lineA.pushAsidePolicy=legacy-go-times-3.6 才 |knockbackX|×3.6', () => {
  assert.equal(T80_PUSH_ASIDE_FALLBACKS.speedPerUnit, 3.6)
  assert.equal(T80_PUSH_ASIDE_FALLBACKS.defaultPolicy, 'reaction')
  assert.equal(T80_PUSH_ASIDE_FALLBACKS.optInPolicy, 'legacy-go-times-3.6')
  // ---- 纯函数：默认（未设 policy / 'reaction'）不消费 knockbackX ----
  for (const kb of [0, 30, 100, 450, 7100]) {
    const r = resolveT80MonsterKnockbackSpeed({ reactionSpeed: 800, decayEnabled: true, knockbackX: kb, profile: DEFAULT_PHYSICS_PROFILE })
    assert.equal(r.speed, 800, `默认 reaction：knockbackX=${kb} → 仍 reaction 原速 800（不消费）`)
    assert.equal(r.pushApplied, false)
    assert.equal(r.policy, 'reaction')
    if (kb === 0) {
      assert.ok(r.warnings.some((w) => w.includes('knockbackX=0/缺失')), 'kb=0 文案：0/缺失')
    } else {
      assert.ok(r.warnings.some((w) => w.includes('未消费') && w.includes('默认 reaction') && w.includes('legacy-go-times-3.6')), `kb=${kb}>0 文案：未消费（默认 reaction；opt-in 才用 legacy-go ×3.6）`)
      assert.ok(r.fallbackUsed.includes('ext:t80.pushAside.reactionDefault'), '默认回退登记（未消费 → reaction）')
    }
  }
  const kDef = resolveT80MonsterKnockbackSpeed({ reactionSpeed: 800, decayEnabled: true, knockbackX: undefined, profile: DEFAULT_PHYSICS_PROFILE })
  assert.equal(kDef.speed, 800)
  assert.equal(kDef.pushApplied, false)
  assert.ok(kDef.warnings.some((w) => w.includes('knockbackX=0/缺失')), '缺失文案：0/缺失')
  const kDownDefault = resolveT80MonsterKnockbackSpeed({ reactionSpeed: 400, decayEnabled: true, knockbackX: 30, profile: DEFAULT_PHYSICS_PROFILE })
  assert.equal(kDownDefault.speed, 400, 'down reaction 默认仍 400（不消费）')
  const profReaction = structuredClone(DEFAULT_PHYSICS_PROFILE) as any
  profReaction.lineA.pushAsidePolicy = 'reaction'
  const kRej = resolveT80MonsterKnockbackSpeed({ reactionSpeed: 800, decayEnabled: true, knockbackX: 100, profile: profReaction })
  assert.equal(kRej.speed, 800)
  assert.equal(kRej.pushApplied, false)
  // ---- F5：负值（真实 48 个，min −850）文案与 0/缺失区分 ----
  const kNeg = resolveT80MonsterKnockbackSpeed({ reactionSpeed: 800, decayEnabled: true, knockbackX: -850, profile: DEFAULT_PHYSICS_PROFILE })
  assert.equal(kNeg.speed, 800, '负值 → 回退 reaction 原速 800')
  assert.equal(kNeg.pushApplied, false)
  assert.ok(kNeg.warnings.some((w) => w.includes('knockbackX=-850') && w.includes('负值（语义未评估）') && w.includes('回退 reaction 原速') && w.includes('登记待校准')), '负值文案：负值（语义未评估）→ 回退 reaction 原速，登记待校准')
  assert.ok(!kNeg.warnings.some((w) => w.includes('0/缺失')), '负值文案不再写「0/缺失」（F5）')
  assert.ok(kNeg.fallbackUsed.includes('ext:t80.pushAside.negativeUnresolved'), '负值登记待校准键')
  // ---- 纯函数：显式 opt-in 'legacy-go-times-3.6' → |knockbackX|×3.6（provisional，仅 opt-in） ----
  const profOptIn = structuredClone(DEFAULT_PHYSICS_PROFILE) as any
  profOptIn.lineA.pushAsidePolicy = 'legacy-go-times-3.6'
  const o30 = resolveT80MonsterKnockbackSpeed({ reactionSpeed: 800, decayEnabled: true, knockbackX: 30, profile: profOptIn })
  assert.equal(o30.speed, 108, 'opt-in：30×3.6=108')
  assert.equal(o30.pushApplied, true)
  assert.equal(o30.policy, 'legacy-go-times-3.6')
  assert.ok(o30.warnings.some((w) => w.includes('108') && w.includes('legacy-go-times-3.6') && w.includes('provisional')), 'opt-in 告警含显式策略名/provisional')
  assert.ok(o30.fallbackUsed.includes('ext:t80.pushAside.legacyGoTimes3_6'), 'opt-in fallbackUsed 登记')
  assert.equal(resolveT80MonsterKnockbackSpeed({ reactionSpeed: 800, decayEnabled: true, knockbackX: 100, profile: profOptIn }).speed, 360)
  assert.equal(resolveT80MonsterKnockbackSpeed({ reactionSpeed: 800, decayEnabled: true, knockbackX: 450, profile: profOptIn }).speed, 1620)
  assert.equal(resolveT80MonsterKnockbackSpeed({ reactionSpeed: 800, decayEnabled: true, knockbackX: 7100, profile: profOptIn }).speed, 7100 * 3.6, 'opt-in：7100×3.6=25560')
  assert.equal(resolveT80MonsterKnockbackSpeed({ reactionSpeed: 800, decayEnabled: true, knockbackX: 0, profile: profOptIn }).speed, 800, 'opt-in 下 kb=0 仍 800')
  const oNeg = resolveT80MonsterKnockbackSpeed({ reactionSpeed: 800, decayEnabled: true, knockbackX: -850, profile: profOptIn })
  assert.equal(oNeg.speed, 800, 'opt-in 下负值仍回退 reaction 原速（语义未评估）')
  assert.ok(oNeg.warnings.some((w) => w.includes('负值（语义未评估）')))
  // 同义别名 'web-go-times-3.6' 也启用 opt-in
  const profAlias = structuredClone(DEFAULT_PHYSICS_PROFILE) as any
  profAlias.lineA.pushAsidePolicy = 'web-go-times-3.6'
  assert.equal(resolveT80MonsterKnockbackSpeed({ reactionSpeed: 800, decayEnabled: true, knockbackX: 100, profile: profAlias }).speed, 360)

  // ---- 引擎行为：默认（reaction）不消费——kb=30/100/450/7100/0/缺失 均 vx=800（damage）、400（down），accel/delay 与旧一致 ----
  const h = makeEngine(structuredClone(DEFAULT_PHYSICS_PROFILE))
  try {
    const m0 = fakeMob(500)
    h.engine.damageSingleMonster(m0, 300, 0, 0, 'damage', { selfActorId: 10002 })
    assert.equal(m0.vx, 800, '默认 kb=0 → dir(+1)×800')
    assert.equal(m0.knockbackAccel, -4020, 'accel=-trunc(1000×800/199)=-4020')
    assert.equal(m0.hitstunMs, 199)
    for (const kb of [30, 100, 450, 7100]) {
      const m = fakeMob(500)
      h.engine.damageSingleMonster(m, 300, kb, 0, 'damage', { selfActorId: 10002 })
      assert.equal(m.vx, 800, `默认 reaction：knockbackX=${kb} → vx 仍 800（不得 ×3.6 覆盖已实证初速）`)
      assert.equal(m.knockbackAccel, -4020, `默认 reaction：kb=${kb} → accel 仍 -4020（与旧一致）`)
      assert.equal(m.hitstunMs, 199, '硬直仍 199ms')
    }
    // 首 tick 位移与旧一致：vx=800 px/s × (1000/60)ms = 13.333 px（kb=30 也应为 13.333，而不是 1.8）
    assert.ok(Math.abs(m0.vx * (1000 / 60) / 1000 - 13.333333333333334) < 1e-9, 'kb=0 首 tick 位移 13.333 px')
    const m30 = fakeMob(500)
    h.engine.damageSingleMonster(m30, 300, 30, 0, 'damage', { selfActorId: 10002 })
    assert.ok(Math.abs(m30.vx * (1000 / 60) / 1000 - 13.333333333333334) < 1e-9, '默认 kb=30 首 tick 位移 13.333 px（旧 t80 为 1.8 px；F1 修复）')
    // down reaction（class 2 基速 400）默认不消费：kb=0/30/100 → 均 400
    for (const kb of [0, 30, 100]) {
      const d = fakeMob(500)
      h.engine.damageSingleMonster(d, 300, kb, 0, 'down', { selfActorId: 10002 })
      assert.equal(d.vx, 400, `down 默认 kb=${kb} → 400`)
      assert.equal(d.knockbackAccel, -2010)
      assert.equal(d.state, 'down')
      assert.equal(d.hitstunMs, 199)
    }
    // 负值引擎路径：kb=-850 → vx 800；文案「负值（语义未评估）」可见，且不含「0/缺失」
    const mNeg = fakeMob(500)
    h.engine.damageSingleMonster(mNeg, 300, -850, 0, 'damage', { selfActorId: 10002 })
    assert.equal(mNeg.vx, 800)
    assert.equal(mNeg.knockbackAccel, -4020)
    const negWarns = h.warns.filter((w) => w.includes('t80/SA2-06') && w.includes('-850'))
    assert.ok(negWarns.length > 0 && negWarns.every((w) => w.includes('负值（语义未评估）') && !w.includes('0/缺失')), '负值文案区分（F5）')
    assert.ok(h.warns.some((w) => w.includes('t80/SA2-06') && w.includes('未消费（默认 reaction；opt-in') && w.includes('legacy-go ×3.6')), '默认 kb>0 诊断告警：未消费（默认 reaction；opt-in 才用 legacy-go ×3.6）')
    assert.ok(h.warns.some((w) => w.includes('t80/SA2-06') && w.includes('knockbackX=30') && w.includes('未消费')), '引擎路径 kb=30 未消费告警可见')
    assert.ok(h.warns.some((w) => w.includes('ext:t80.pushAside.reactionDefault')), '默认回退登记键在告警/登记中可见')
  } finally {
    h.restore()
  }
  // ---- 引擎行为：opt-in legacy-go-times-3.6 → |knockbackX|×3.6（仍记录但必须显式 opt-in + 告警 + 登记） ----
  const profOptInClone = structuredClone(DEFAULT_PHYSICS_PROFILE) as any
  profOptInClone.lineA.pushAsidePolicy = 'legacy-go-times-3.6'
  const hOpt = makeEngine(profOptInClone)
  try {
    for (const [kb, vx, accel] of [
      [30, 108, -Math.trunc((1000 * 108) / 199)],
      [100, 360, -Math.trunc((1000 * 360) / 199)],
      [450, 1620, -Math.trunc((1000 * 1620) / 199)],
      [7100, 25560, -Math.trunc((1000 * 25560) / 199)],
    ] as Array<[number, number, number]>) {
      const m = fakeMob(500)
      hOpt.engine.damageSingleMonster(m, 300, kb, 0, 'damage', { selfActorId: 10002 })
      assert.equal(m.vx, vx, `opt-in：kb=${kb} → vx ${vx}`)
      assert.equal(m.knockbackAccel, accel, `opt-in：accel 按 ${vx}/199 重算`)
      assert.equal(m.hitstunMs, 199)
    }
    // down opt-in：kb=30 → 108（覆盖 reaction 400）
    const d30 = fakeMob(500)
    hOpt.engine.damageSingleMonster(d30, 300, 30, 0, 'down', { selfActorId: 10002 })
    assert.equal(d30.vx, 108, 'opt-in down kb=30 → 108')
    // kb=0 opt-in → 仍 reaction 原速
    const o0 = fakeMob(500)
    hOpt.engine.damageSingleMonster(o0, 300, 0, 0, 'damage', { selfActorId: 10002 })
    assert.equal(o0.vx, 800)
    assert.ok(hOpt.warns.some((w) => w.includes('t80/SA2-06') && w.includes('legacy-go-times-3.6') && w.includes('显式 opt-in')), 'opt-in 告警可见')
    assert.ok(hOpt.warns.some((w) => w.includes('ext:t80.pushAside.legacyGoTimes3_6')), 'opt-in fallbackUsed 登记可见')
  } finally {
    hOpt.restore()
  }
  // 源码断言：damageSingleMonster 函数体消费 knockbackX → resolveT80MonsterKnockbackSpeed（审计 autoRule：body references knockbackX）
  const bodyStart = SRC_ENGINE.indexOf('private damageSingleMonster(')
  const bodyEnd = SRC_ENGINE.indexOf('private stepMonsters(', bodyStart)
  const body = SRC_ENGINE.slice(bodyStart, bodyEnd)
  assert.ok(body.includes('resolveT80MonsterKnockbackSpeed('), 'damageSingleMonster 函数体引用 knockbackX 计算（resolveT80MonsterKnockbackSpeed）')
  assert.ok(/resolveT80MonsterKnockbackSpeed\(\{[\s\S]*?knockbackX,/.test(body), 'resolveT80MonsterKnockbackSpeed 调用传入 knockbackX')
  assert.ok(body.includes('mob.vx = dir * hitSpeedUsed') && body.includes('mob.knockbackAccel = dir * hitAccelUsed'), 'mob.vx/accel 用最终 speed（默认 = reaction 初速）')
  // 源码断言：默认分支不消费 → 返回 reaction 原速；仅 optIn 才用 ×3.6
  assert.ok(SRC_ENGINE.includes('return { speed: input.reactionSpeed, pushApplied: false, policy, warnings, fallbackUsed }'), '默认分支返回 reaction 原速（pushApplied=false）')
  assert.ok(SRC_ENGINE.includes("const optIn = policyRaw === 'legacy-go-times-3.6' || policyRaw === 'web-go-times-3.6'"), 'policy 解析：仅 legacy-go-times-3.6（及别名）为 opt-in')
  assert.ok(SRC_ENGINE.includes('if (!optIn) {'), '默认（!optIn）分支独立处理（不消费）')
  assert.ok(SRC_ENGINE.includes('knockbackX=${kb} 未消费（默认 reaction；opt-in profile.lineA.pushAsidePolicy='), '默认 kb>0 告警含「未消费（默认 reaction；opt-in …）」')
  assert.ok(SRC_ENGINE.includes('为负值（语义未评估）'), '负值文案含「负值（语义未评估）」')
  // 一致性：:2421-2423 处注释（子弹击退）与当前默认实现一致（默认不参与 sub_5062F0 初速；opt-in 才 ×3.6）
  assert.ok(SRC_ENGINE.includes('默认不参与 sub_5062F0 初速') && SRC_ENGINE.includes("lineA.pushAsidePolicy='legacy-go-times-3.6' 才用旧 Go 近似 |pushAside|×3.6"), '子弹注释与当前实现一致（默认不参与；opt-in 才 ×3.6）')
})
/* ============================== SA2-02（源码/诊断断言；行为在 data-pvf 测试） ============================== */

test('T102（改自 T80-SA2-02）：monsterAi 默认 divide（t95 语义依据；EXE 消费点待证）+ scaleMs/冷却分支 + 告警与登记 + 诊断字段', () => {
  const ai = fs.readFileSync(fileURLToPath(new URL('../../src/data-pvf/monsterAi.ts', import.meta.url)), 'utf8')
  assert.ok(ai.includes("attackSpeedScalePolicy?: 'legacy' | 'divide'"), '诊断字段 attackSpeedScalePolicy 存在')
  assert.ok(ai.includes('attackSpeedScaleApplied?: boolean'), '诊断字段 attackSpeedScaleApplied 存在')
  assert.ok(ai.includes("scalePolicyRaw === 'legacy' ? 'legacy' : 'divide'"), 't102：默认 divide；仅 profile 显式 legacy 才回旧不缩放基线')
  assert.ok(ai.includes("attackSpeedScalePolicy === 'divide' ? Math.max(1, Math.round(base / attackSpeedScaleUsed)) : Math.max(1, Math.round(base))"), 'scaleMs：legacy 不除 scale')
  assert.ok(ai.includes('const ct = prog.cooltimeMs[attackIndexUsed]'), 't102：冷却优先消费 .mob [cooltime][attackIndex]')
  assert.ok(ai.includes('nextAiCooldownMs = ct') && ai.includes("cooldownSource = 'cooltime'"), 't102：cooltime 原值（ms，不乘 jitter、不除 scale）')
  assert.ok(ai.includes('nextAiCooldownMs = prog.attackDelayMs / attackSpeedScaleUsed'), 't102：无 cooltime 时默认 divide → attackDelay ÷ scale 且不乘 jitter')
  assert.ok(ai.includes('nextAiCooldownMs = prog.attackDelayMs * (jMin + draw() * jRange)'), 't102：仅 legacy opt-in 才乘旧 jitter')
  assert.ok(ai.includes('t102') && ai.includes('ext:monster.attackSpeed.scalePolicy'), 'legacy/divide 逐决策告警 + fallbackUsed 登记')
  assert.ok(ai.includes("(input.profile?.monster as { attackSpeed?: { scalePolicy?: unknown } }"), 'profile.monster.attackSpeed.scalePolicy 开关读取')
})
