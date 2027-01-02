// t79（全盘审计 SA2-01 / SA2-14 / SA2-04）：数据层明确缺陷修复测试（纯函数 + 真实夹具）
//  SA2-01（blocker）：mobDefaults 把 .mob [move speed]=0 当缺失回退 300 → t73 的 0 速分支不可达。
//    修复后：moveSpeed 有限数且 <=0 → 保留原值（sources='pvf'，不 default 300、不 min 80、不告警）；undefined/NaN/Infinity 才缺省 300 + 告警 + 登记。
//  SA2-14（medium）：hitRecovery/width/weight/attackDelayMs/sight 的显式 0 仍按旧 Web truthy 当缺失（0 语义未实证，保留旧值），
//    但明确告警「原值显式 0 → 被当缺失 → 缺省」+ 诊断 pvf.mob.zeroAsMissing（不静默，待校准）。
//  SA2-04（high）：resolveCooldown 默认不再用自造 700..25000 钳制 PVF [cool time] 真值；仅 profile verified/provisional 带数值，
//    或显式 useLegacyClampFallback=true（旧回退表 + 告警 + 登记）才钳制。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  A12_BASELINE_PROFILE,
  PROVISIONAL_FALLBACKS,
  MOB_DEFAULT_SPECS,
  resolveMobDefaults,
  parseMobScript,
  parseSklScript,
  resolveMonsterProgression,
  decideMonsterAction,
  resolveCooldown,
} from '../../src/data-pvf/index.ts'

const FIX = (name: string): string => fs.readFileSync(fileURLToPath(new URL('./fixtures/' + name, import.meta.url)), 'utf8')
const P = A12_BASELINE_PROFILE
const DT = 1000 / 60
const chief = parseMobScript(FIX('chiefmong.mob.txt'), 'monster/act8/chiefmong/chiefmong.mob')
const skin = parseMobScript(FIX('skintakeoff.mob.txt'), 'monster/character/thief/skintakeoff.mob')

function fieldsOf(p: ReturnType<typeof parseMobScript>) {
  return { width: p.width, weight: p.weight, hitRecovery: p.hitRecovery, moveSpeed: p.moveSpeed, attackDelayMs: p.attackDelayMs, sight: p.sight }
}

/** 真实 .mob 解析结果 + resolveMobDefaults → 与 dungeonEngine.monsterCapsOf 同形的 MonsterCaps（字段一一对应）。 */
function capsOf(p: ReturnType<typeof parseMobScript>) {
  const md = resolveMobDefaults(fieldsOf(p))
  return {
    md,
    caps: {
      moveSpeed: md.values.moveSpeed,
      attackDelayMs: md.values.attackDelayMs,
      thinkTermMs: p.thinkTermMs,
      destinationChangeTermMs: p.destinationChangeTermMs,
      cooltimeMs: p.cooltimeMs,
      sight: md.values.sight,
      vision: p.vision,
      warlike: p.warlike,
      keepDistanceWithTarget: p.keepDistanceWithTarget,
      hitRecovery: md.values.hitRecovery,
      weight: md.values.weight,
      isRanged: p.isRanged,
      hpMaxMultiplier: p.hpMaxMultiplier,
      width: md.values.width,
      depth: p.depth,
      floatingHeight: p.floatingHeight,
      attackSpeed: p.attackSpeed,
    },
  }
}

/* ============================== SA2-01 moveSpeed=0 ============================== */

test('t79/SA2-01 resolveMobDefaults：moveSpeed 显式 0 保留 0（source=pvf；不走 default 300 / min 80；无 missingDefault 登记、无告警）', () => {
  const r = resolveMobDefaults({ moveSpeed: 0 })
  assert.equal(r.values.moveSpeed, 0)
  assert.equal(r.sources.moveSpeed, 'pvf', '显式 0 为合法原值（source=pvf，不是 default/clamped）')
  assert.equal(r.fallbackUsed.includes('ext:monster.moveSpeed.missingDefault'), false, '0 不应走缺省 300')
  assert.equal(r.fallbackUsed.includes('ext:mob.moveSpeed.min'), false, '0 不应被夹到下限 80')
  assert.equal(r.warnings.some((w) => w.includes('[move speed]')), false, '合法 0 不告警（zeroNoMove 由 resolveMonsterProgression 输出）')
  const diag = r.diagnostics.find((d) => d.code === 'pvf.mob.zeroMoveSpeedKept')
  assert.ok(diag && diag.level === 'info' && diag.key === 'moveSpeed', '应输出 info 诊断 pvf.mob.zeroMoveSpeedKept')
  // 负值（<=0）同样保留原值 → 由 resolveMonsterProgression 归 0
  const neg = resolveMobDefaults({ moveSpeed: -50 })
  assert.equal(neg.values.moveSpeed, -50)
  assert.equal(neg.sources.moveSpeed, 'pvf')
  assert.equal(neg.fallbackUsed.includes('ext:monster.moveSpeed.missingDefault'), false)
})

test('t79/SA2-01 resolveMobDefaults：moveSpeed 缺失 / NaN / Infinity 才缺省 300 + 告警 + 登记', () => {
  for (const raw of [undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
    const r = resolveMobDefaults({ moveSpeed: raw as number | undefined })
    assert.equal(r.values.moveSpeed, 300, `raw=${String(raw)} → 缺省 300`)
    assert.equal(r.sources.moveSpeed, 'default')
    assert.ok(r.fallbackUsed.includes('ext:monster.moveSpeed.missingDefault'))
    assert.ok(
      r.warnings.some((w) => w.startsWith('[mob.defaults]') && w.includes('[move speed]') && w.includes('缺失/非法') && w.includes('300')),
      `raw=${String(raw)} 应有缺失/非法告警`,
    )
  }
})

test('t79/SA2-01 resolveMobDefaults：正但 < 80 仍按旧下限 clamp（10→80，旧行为保留待校准）；80 = 下限原值', () => {
  const lo = resolveMobDefaults({ moveSpeed: 10 })
  assert.equal(lo.values.moveSpeed, 80)
  assert.equal(lo.sources.moveSpeed, 'clamped')
  assert.equal(lo.fallbackUsed.includes('ext:mob.moveSpeed.min'), true)
  assert.equal(lo.fallbackUsed.includes('ext:monster.moveSpeed.missingDefault'), false)
  const at = resolveMobDefaults({ moveSpeed: 80 })
  assert.equal(at.values.moveSpeed, 80)
  assert.equal(at.sources.moveSpeed, 'pvf')
})

test('t79/SA2-01 真实夹具 chiefmong / skintakeoff：.mob [move speed] 0 → 解析 → resolveMobDefaults 保留 0（旧实现会回退 300）', () => {
  assert.equal(chief.moveSpeed, 0, 'mobParser 解析 [move speed] 0 为 0')
  assert.equal(skin.moveSpeed, 0)
  assert.equal(chief.attackSpeed, 850)
  assert.equal(skin.attackSpeed, 0, 'skintakeoff [attack speed] 0 也解析为 0（不经 mobDefaults，由 resolveMonsterProgression 处理）')
  for (const [name, parsed] of [['chiefmong', chief], ['skintakeoff', skin]] as const) {
    const r = resolveMobDefaults(fieldsOf(parsed))
    assert.equal(r.values.moveSpeed, 0, `${name}: moveSpeed 应保留 0（不是 300）`)
    assert.equal(r.sources.moveSpeed, 'pvf', `${name}: source=pvf（显式零速原值）`)
    assert.equal(r.fallbackUsed.includes('ext:monster.moveSpeed.missingDefault'), false, `${name}: 不应登记 missingDefault`)
    assert.equal(r.warnings.some((w) => w.includes('[move speed]')), false, `${name}: 不应有 [move speed] 缺省告警`)
    // 其余字段的旧行为仍照旧（两怪都缺 [attack delay] → 缺省 1500 + 登记；与 moveSpeed 无关）
    assert.ok(r.fallbackUsed.includes('ext:mob.attackDelayMs.default'), `${name}: 其他缺字段的缺省行为不变`)
    assert.equal(r.values.attackDelayMs, 1500)
  }
  // 旧实现（truthy raw!==0）会得到 300；此处显式对比，防止回归
  assert.notEqual(resolveMobDefaults({ moveSpeed: 0 }).values.moveSpeed, 300)
})

test('t79/SA2-01 端到端（解析→默认→progression）：真实 0 速怪 resolveMonsterProgression → 0、non-positive-zero、zeroNoMove', () => {
  for (const [name, parsed] of [['chiefmong', chief], ['skintakeoff', skin]] as const) {
    const { caps } = capsOf(parsed)
    assert.equal(caps.moveSpeed, 0)
    const prog = resolveMonsterProgression(P, caps)
    assert.equal(prog.moveSpeedPxPerSec, 0, `${name}: 0 速怪不应移动（旧 bug 69.23 px/s）`)
    assert.equal(prog.moveSpeedPxPerMs, 0)
    assert.equal(prog.moveSpeedMode, 'non-positive-zero', `${name}: t73 的 zeroNoMove 分支现在可达`)
    assert.equal(prog.moveSpeedPerTickPx, 0)
    assert.ok(prog.fallbackUsed.includes('ext:monster.moveSpeed.zeroNoMove'))
    assert.ok(prog.warnings.some((w) => w.includes('t73') && w.includes('<= 0')), `${name}: 应有 zeroNoMove 告警`)
    assert.equal(prog.fallbackUsed.includes('ext:monster.moveSpeed.legacyEnvelope'), false, '0 速不应走 legacy 包络登记')
  }
})

test('t79/SA2-01 decide 30 tick：真实 0 速怪（chiefmong/skintakeoff 解析路径）追玩家不产生任何位移', () => {
  for (const [name, parsed] of [['chiefmong', chief], ['skintakeoff', skin]] as const) {
    const { caps } = capsOf(parsed)
    let x = 600
    let y = 300
    let moved = 0
    let warnedZero = false
    for (let i = 0; i < 30; i++) {
      const state: any = { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 999999, x, y, z: 0, facingLeft: false, attackDidHit: false }
      // 玩家在左下方 120px 外（远超攻击距离）→ 有移动意图时必须追；0 速则不动
      const r = decideMonsterAction({ profile: P, mob: caps, state, target: { x: 480, y: 400, z: 0 }, dtMs: DT, rng: () => 0.5 })
      assert.equal(r.speedPxPerSec, 0, `${name} tick ${i}: speedPxPerSec 应为 0`)
      assert.equal(r.dx, 0, `${name} tick ${i}: dx 应为 0`)
      assert.equal(r.dy, 0, `${name} tick ${i}: dy 应为 0`)
      if (r.dx !== 0 || r.dy !== 0) moved++
      if (r.warnings.some((w) => w.includes('<= 0'))) warnedZero = true
      x += r.dx
      y += r.dy
      state.x = x
      state.y = y
    }
    assert.equal(moved, 0, `${name}: 30 tick 不应有任何移动`)
    assert.equal(x, 600)
    assert.equal(y, 300)
    assert.equal(warnedZero, true, `${name}: decide warnings 应含 zeroNoMove 告警（t73 分支可达）`)
  }
})

/* ============================== SA2-14 显式 0 被当缺失 ============================== */

test('t79/SA2-14 hitRecovery=0：保留旧行为（缺省 500）但明确告警「原值显式 0 → 被当缺失」+ 诊断 pvf.mob.zeroAsMissing', () => {
  const r = resolveMobDefaults({ hitRecovery: 0 })
  assert.equal(r.values.hitRecovery, 500, 'SA2-14 证据不足 → 保留旧值缺省 500')
  assert.equal(r.sources.hitRecovery, 'default')
  assert.ok(r.fallbackUsed.includes('ext:monster.hitRecovery.defaultHitRecovery'))
  const w = r.warnings.find((x) => x.startsWith('[mob.defaults]') && x.includes('[hit recovery]'))
  assert.ok(w, '应有 [hit recovery] 字段告警')
  assert.ok(w!.includes('原值显式 0'), '告警应明确原值显式 0（不再笼统写成缺失/非法）')
  assert.ok(w!.includes('当作缺失') && w!.includes('缺省 500'), '告警应写明被当缺失 → 缺省 500')
  assert.ok(w!.includes('t79/SA2-14') && w!.includes('待校准'), '告警应标注 SA2-14 待校准')
  assert.ok(w!.includes('ext:monster.hitRecovery.defaultHitRecovery'), '告警应含登记键')
  const diag = r.diagnostics.find((d) => d.code === 'pvf.mob.zeroAsMissing')
  assert.ok(diag && diag.level === 'warn' && diag.key === 'hitRecovery', '应有 warn 诊断 pvf.mob.zeroAsMissing（key=hitRecovery）')
  assert.ok(r.diagnostics.some((d) => d.code === 'pvf.mob.default' && d.key === 'hitRecovery'), '原 pvf.mob.default 诊断保留')
})

test('t79/SA2-14 其余 truthy 字段显式 0 同样「保留旧缺省值 + 明确告警 + zeroAsMissing」，且非静默', () => {
  const cases: Array<[keyof ReturnType<typeof fieldsOf>, number, string]> = [
    ['width', 36, '[width]'],
    ['weight', 45000, '[weight]'],
    ['attackDelayMs', 1500, '[attack delay]'],
    ['sight', 300, '[sight]'],
  ]
  for (const [field, expected, tag] of cases) {
    const r = resolveMobDefaults({ [field]: 0 } as any)
    assert.equal(r.values[field], expected, `${field}=0 保留旧缺省 ${expected}`)
    assert.equal(r.sources[field], 'default')
    const w = r.warnings.find((x) => x.startsWith('[mob.defaults]') && x.includes(tag))
    assert.ok(w && w.includes('原值显式 0') && w.includes('t79/SA2-14') && w.includes(String(expected)), `${field}=0 应有显式 0 告警`)
    assert.ok(r.diagnostics.some((d) => d.code === 'pvf.mob.zeroAsMissing' && d.key === field), `${field}=0 应有 zeroAsMissing 诊断`)
  }
})

test('t79/SA2-14 对照：非 0 越界（19→100）走 clamp 分支，不产生 zeroAsMissing；缺失（undefined）不算显式 0', () => {
  const clamped = resolveMobDefaults({ hitRecovery: 19 })
  assert.equal(clamped.values.hitRecovery, 100)
  assert.equal(clamped.diagnostics.some((d) => d.code === 'pvf.mob.zeroAsMissing'), false, '越界 clamp 不应误报 zeroAsMissing')
  assert.equal(clamped.warnings.some((w) => w.includes('原值显式 0')), false)
  const missing = resolveMobDefaults({ hitRecovery: undefined })
  assert.equal(missing.values.hitRecovery, 500)
  assert.equal(missing.diagnostics.some((d) => d.code === 'pvf.mob.zeroAsMissing'), false, '缺失不算显式 0')
  assert.ok(missing.warnings.some((w) => w.includes('缺失/非法')))
})

test('t79/SA2-14 真实夹具：skintakeoff [hit recovery] 500 1500 首值 500 正常保留（非 0 不被误告警）', () => {
  const r = resolveMobDefaults(fieldsOf(skin))
  assert.equal(skin.hitRecovery, 500)
  assert.equal(r.values.hitRecovery, 500)
  assert.equal(r.sources.hitRecovery, 'pvf')
  assert.equal(r.diagnostics.some((d) => d.code === 'pvf.mob.zeroAsMissing'), false)
})

/* ============================== SA2-04 冷却 clamp ============================== */

test('t79/SA2-04 默认不钳制 PVF [cool time] 真值：短冷却不抬高、长冷却不截断（119/300 技能 >25000ms）', () => {
  // 旧 Web 自造 clamp 700..25000：<700 被抬、>25000 被截；t79 默认不再消费回退表
  for (const v of [0, 1, 100, 699, 700, 2000, 24999, 25000, 25001, 40000, 45000, 60000, 105000, 200000]) {
    const r = resolveCooldown({ profile: P, baseCooldownMs: v })
    assert.equal(r.cooldownMs, v, `base=${v} 应原样保留（不钳制）`)
    assert.equal(r.clampApplied, 'none')
    assert.equal(r.clampSource, 'none')
    assert.equal(r.fallbackUsed.includes('combat.cooldown.clampMinMs'), false)
    assert.equal(r.fallbackUsed.includes('combat.cooldown.clampMaxMs'), false)
    assert.equal(r.warnings.some((w) => w.includes('[combat.cooldown.clamp')), false)
  }
  // 负值仅做 ≥0 防御（非钳制语义）
  assert.equal(resolveCooldown({ profile: P, baseCooldownMs: -10 }).cooldownMs, 0)
  // profile 的 clamp 键在 A12 为 unverified/null → usableClamp=false → 无钳制
  assert.equal(P.combat?.cooldown?.clampMinMs?.status, 'unverified')
  assert.equal(P.combat?.cooldown?.clampMinMs?.value, null)
  assert.equal(P.combat?.cooldown?.clampMaxMs?.status, 'unverified')
  // 回退表键数值保留（registry 校验兼容），但默认不消费
  assert.equal(PROVISIONAL_FALLBACKS['combat.cooldown.clampMinMs']?.value, 700)
  assert.equal(PROVISIONAL_FALLBACKS['combat.cooldown.clampMaxMs']?.value, 25000)
  assert.ok(/t79\/SA2-04/.test(PROVISIONAL_FALLBACKS['combat.cooldown.clampMinMs'].note))
  assert.ok(/t79\/SA2-04/.test(PROVISIONAL_FALLBACKS['combat.cooldown.clampMaxMs'].note))
})

test('t79/SA2-04 缺 [cool time] 仍回退 2400 + 告警 + 登记（不因不再钳制而改变）', () => {
  const r = resolveCooldown({ profile: P })
  assert.equal(r.baseMs, 2400)
  assert.equal(r.cooldownMs, 2400)
  assert.ok(r.fallbackUsed.includes('ext:combat.cooldown.defaultMs'))
  assert.equal(r.provisional, true)
  assert.ok(r.warnings.some((w) => w.includes('ext:combat.cooldown.defaultMs')))
  assert.equal(r.clampApplied, 'none')
})

test('t79/SA2-04 显式 useLegacyClampFallback=true：走旧回退表 700..25000（告警 + 登记）', () => {
  const lo = resolveCooldown({ profile: P, coolTimeValues: [100, 100], level: 1, maxLevel: 1, useLegacyClampFallback: true })
  assert.equal(lo.cooldownMs, 700, '显式回退：100 → 夹到下限 700')
  assert.equal(lo.clampApplied, 'min')
  assert.equal(lo.clampSource, 'legacy-fallback')
  assert.ok(lo.fallbackUsed.includes('combat.cooldown.clampMinMs'))
  assert.ok(lo.fallbackUsed.includes('combat.cooldown.clampMaxMs'))
  assert.ok(lo.warnings.some((w) => w.includes('[combat.cooldown.clamp]') && w.includes('旧 Web 显式回退') && w.includes('下限 700ms') && w.includes('夹为 700ms')))
  assert.ok(lo.warnings.some((w) => w.includes('combat.cooldown.clampMinMs') && w.includes('700')))
  assert.equal(lo.provisional, true)

  const hi = resolveCooldown({ profile: P, coolTimeValues: [40000, 40000], level: 1, maxLevel: 1, useLegacyClampFallback: true })
  assert.equal(hi.cooldownMs, 25000, '显式回退：40000 → 截断为 25000')
  assert.equal(hi.clampApplied, 'max')
  assert.equal(hi.clampSource, 'legacy-fallback')
  assert.ok(hi.fallbackUsed.includes('combat.cooldown.clampMaxMs'))
  assert.ok(hi.warnings.some((w) => w.includes('[combat.cooldown.clamp]') && w.includes('旧 Web 显式回退') && w.includes('上限 25000ms') && w.includes('夹为 25000ms')))

  // 在 700..25000 内：不产生 [combat.cooldown.clamp] 告警（仍登记键，因消费了回退表）
  // t84/F6：未实际夹紧 → clampSource='none'（clampSource 仅表示实际钳制来源）；fallbackUsed 两键仅表示消费了旧回退表上下界（provisional）。
  const mid = resolveCooldown({ profile: P, coolTimeValues: [2000, 4000], level: 1, maxLevel: 5, useLegacyClampFallback: true })
  assert.equal(mid.cooldownMs, 2000)
  assert.equal(mid.clampApplied, 'none')
  assert.equal(mid.clampSource, 'none')
  assert.ok(mid.fallbackUsed.includes('combat.cooldown.clampMinMs'))
  assert.ok(mid.fallbackUsed.includes('combat.cooldown.clampMaxMs'))
  assert.equal(mid.warnings.some((w) => w.includes('[combat.cooldown.clamp]')), false)
})

test('t79/SA2-04 profile verified 数值：按 profile 值钳制（不登记回退键、不告警）；未夹紧时无 clamp 告警', () => {
  const pv: any = structuredClone(P)
  pv.combat.cooldown.clampMinMs = { status: 'verified', value: 1000, source: 'unit-test' }
  pv.combat.cooldown.clampMaxMs = { status: 'verified', value: 50000, source: 'unit-test' }

  const lo = resolveCooldown({ profile: pv, baseCooldownMs: 500 })
  assert.equal(lo.cooldownMs, 1000)
  assert.equal(lo.clampApplied, 'min')
  assert.equal(lo.clampSource, 'profile')
  assert.equal(lo.fallbackUsed.includes('combat.cooldown.clampMinMs'), false, 'verified 不登记回退键')
  assert.ok(lo.warnings.some((w) => w.includes('[combat.cooldown.clamp]') && w.includes('profile verified/provisional') && w.includes('下限 1000ms') && w.includes('夹为 1000ms') && w.includes('登记键 combat.cooldown.clampMinMs')))

  const hi = resolveCooldown({ profile: pv, baseCooldownMs: 60000 })
  assert.equal(hi.cooldownMs, 50000)
  assert.equal(hi.clampApplied, 'max')
  assert.equal(hi.clampSource, 'profile')
  assert.equal(hi.fallbackUsed.includes('combat.cooldown.clampMaxMs'), false)
  assert.ok(hi.warnings.some((w) => w.includes('[combat.cooldown.clamp]') && w.includes('上限 50000ms') && w.includes('夹为 50000ms')))

  const none = resolveCooldown({ profile: pv, baseCooldownMs: 40000 })
  assert.equal(none.cooldownMs, 40000)
  assert.equal(none.clampApplied, 'none')
  // t84/F6：profile 上下界已启用但未实际夹紧 → clampSource='none'（clampSource 仅表示实际钳制来源；clampApplied 表示未钳制）
  assert.equal(none.clampSource, 'none')
  assert.equal(none.warnings.some((w) => w.includes('[combat.cooldown.clamp]')), false, '未夹紧时不应有 clamp 告警')
  assert.equal(none.fallbackUsed.length, 0)
})

test('t79/SA2-04 profile 单侧可用（仅下限）也生效；provisional 数值告警 + 登记（非 PC 实证）；unverified/null 忽略', () => {
  const pmin: any = structuredClone(P)
  pmin.combat.cooldown.clampMinMs = { status: 'provisional', value: 900, source: 'unit-test' }
  pmin.combat.cooldown.clampMaxMs = { status: 'unverified', value: null, source: 'unit-test' }
  const a = resolveCooldown({ profile: pmin, baseCooldownMs: 100 })
  assert.equal(a.cooldownMs, 900, '仅下限可用：100 → 900；上限 unverified/null 不限制')
  assert.equal(a.clampApplied, 'min')
  assert.equal(a.clampSource, 'profile')
  assert.ok(a.fallbackUsed.includes('combat.cooldown.clampMinMs'), 'provisional 钳制应登记')
  assert.equal(a.fallbackUsed.includes('combat.cooldown.clampMaxMs'), false)
  assert.ok(a.warnings.some((w) => w.includes('[combat.cooldown.clampMinMs]') && w.includes('provisional') && w.includes('900ms')))
  assert.ok(a.warnings.some((w) => w.includes('[combat.cooldown.clamp]') && w.includes('夹为 900ms')))
  assert.equal(a.provisional, true)
  const b = resolveCooldown({ profile: pmin, baseCooldownMs: 200000 })
  assert.equal(b.cooldownMs, 200000, '上限 unverified/null → 不截断长冷却')
  assert.equal(b.clampApplied, 'none')
  assert.equal(b.clampSource, 'none', 't84/F6：未实际夹紧 → clampSource=none（即使 provisional 键已消费）')
  assert.ok(b.fallbackUsed.includes('combat.cooldown.clampMinMs'), '仍消费了 provisional 键 → 登记')

  // 仅上限可用
  const pmax: any = structuredClone(P)
  pmax.combat.cooldown.clampMaxMs = { status: 'provisional', value: 33000, source: 'unit-test' }
  const c = resolveCooldown({ profile: pmax, baseCooldownMs: 60000 })
  assert.equal(c.cooldownMs, 33000)
  assert.equal(c.clampApplied, 'max')
  assert.ok(c.fallbackUsed.includes('combat.cooldown.clampMaxMs'))
  assert.ok(c.warnings.some((w) => w.includes('[combat.cooldown.clampMaxMs]') && w.includes('33000ms')))

  // unverified 即使带数值也不采用
  const pu: any = structuredClone(P)
  pu.combat.cooldown.clampMinMs = { status: 'unverified', value: 1000, source: 'unit-test' }
  pu.combat.cooldown.clampMaxMs = { status: 'unverified', value: 50000, source: 'unit-test' }
  const d = resolveCooldown({ profile: pu, baseCooldownMs: 100 })
  assert.equal(d.cooldownMs, 100, 'unverified 数值不采用 → 不钳制')
  assert.equal(d.clampApplied, 'none')
  assert.equal(d.clampSource, 'none')
  assert.equal(d.fallbackUsed.length, 0)
  assert.equal(d.warnings.length, 0)
})

test('t79/SA2-04 真实 .skl 夹具：jumppowerup [cool time] 25000 105000（maxLevel 20）不再被截断 25000；summonsandorex 50000 保留', () => {
  const jump = parseSklScript(FIX('jumppowerup.skl.txt'), 'skill/swordman/jumppowerup.skl')
  assert.deepEqual(jump.coolTimeMs, [25000, 105000])
  const j1 = resolveCooldown({ profile: P, coolTimeValues: jump.coolTimeMs, level: 1, maxLevel: 20 })
  assert.equal(j1.cooldownMs, 25000, '1 级 25000（两值线性插值 t=0）')
  assert.equal(j1.clampApplied, 'none')
  const j20 = resolveCooldown({ profile: P, coolTimeValues: jump.coolTimeMs, level: 20, maxLevel: 20 })
  assert.equal(j20.cooldownMs, 105000, '20 级满级 105000（旧 Web 截断为 25000）')
  assert.equal(j20.clampApplied, 'none')
  assert.equal(j20.fallbackUsed.includes('combat.cooldown.clampMaxMs'), false)
  assert.ok(j20.fallbackUsed.includes('ext:combat.skillSeries.twoValueInterpolation'), 'A-09 两值插值语义保持')
  const j10 = resolveCooldown({ profile: P, coolTimeValues: jump.coolTimeMs, level: 10, maxLevel: 20 })
  assert.equal(j10.cooldownMs, Math.round(25000 + (105000 - 25000) * (9 / 19)), '10 级插值 = 62894.736… → 四舍五入 62895（clamp 未截断）')
  assert.equal(j10.cooldownMs, 62895)
  assert.equal(j10.clampApplied, 'none')

  const summon = parseSklScript(FIX('summonsandorex.skl.txt'), 'skill/summonsandorex.skl')
  assert.deepEqual(summon.coolTimeMs, [50000, 50000])
  const s = resolveCooldown({ profile: P, coolTimeValues: summon.coolTimeMs, level: 1, maxLevel: Math.max(2, summon.maxLevel ?? 1) })
  assert.equal(s.cooldownMs, 50000, '50000 原样保留（旧 Web 截断为 25000）')
  assert.equal(s.clampApplied, 'none')

  // moonlightslash 的 [cool time] 在 [dungeon] 模式块内（顶层 coolTimeMs 为空）；真实客户端读该模式值 4000 4000
  const moon = parseSklScript(FIX('moonlightslash.skl.txt'), 'skill/swordman/moonlightslash.skl')
  const moonCool = moon.modes.dungeon?.coolTimeMs ?? moon.coolTimeMs
  assert.deepEqual(moonCool, [4000, 4000])
  const m = resolveCooldown({ profile: P, coolTimeValues: moonCool, level: 1, maxLevel: Math.max(2, moon.maxLevel ?? 1) })
  assert.equal(m.cooldownMs, 4000)
  // upperslash 同为 [dungeon] 模式块内 [cool time] 2000 2000
  const u = parseSklScript(FIX('upperslash.skl.txt'), 'skill/swordman/upperslash.skl')
  const uCool = u.modes.dungeon?.coolTimeMs ?? u.coolTimeMs
  assert.deepEqual(uCool, [2000, 2000])
  const u2 = resolveCooldown({ profile: P, coolTimeValues: uCool, level: 1, maxLevel: Math.max(2, u.maxLevel ?? 1) })
  assert.equal(u2.cooldownMs, 2000)
})

test('t79/SA2-04 组合语义保持：两值插值 6000、武器冷却倍率 × 指令优势 4356 与 clamp 无关', () => {
  const mid = resolveCooldown({ profile: P, coolTimeValues: [2000, 10000], level: 3, maxLevel: 5 })
  assert.equal(mid.cooldownMs, 6000)
  assert.ok(mid.fallbackUsed.includes('ext:combat.skillSeries.twoValueInterpolation'))
  const adv = resolveCooldown({ profile: P, baseCooldownMs: 4000, weaponCooldownMul: 1.1, commandAdvantageRaw: 10 })
  assert.equal(adv.cooldownMs, 4356)
  assert.equal(adv.clampApplied, 'none')
})

test('t79 结构检查：MOB_DEFAULT_SPECS 仅 moveSpeed 标 zeroIsValue；模组不新增回退键（warn/diag 不进 fallbackUsed）', () => {
  const z = MOB_DEFAULT_SPECS.filter((s) => s.zeroIsValue).map((s) => s.field)
  assert.deepEqual(z, ['moveSpeed'])
  // 新增的只是 warnings / diagnostics 级别说明，不新增 PROVISIONAL_FALLBACKS 键
  assert.equal(PROVISIONAL_FALLBACKS['ext:mob.moveSpeed.zeroKept'], undefined)
  assert.equal(PROVISIONAL_FALLBACKS['ext:mob.zeroAsMissing'], undefined)
})
