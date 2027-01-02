#!/usr/bin/env node
// t75 行为层全盘自检（只读；不修改产品源码/测试/dist）。
// 用法（在 web-client 目录）：node --experimental-strip-types scripts/audit-selfcheck/scan-behavior-audit.mjs
// 产出：scripts/audit-selfcheck/out/scan-result.json + out/scan-summary.md
// 输入：仓库 analysis/pvf/params/{mob,skl,atk}.json（真实 PVF 解析结果）、scripts/skl.json（原始 kv），
//       web-client/src 源码（正则消费点扫描），web-client/src/data-pvf/*.ts 纯函数（Node 24 直接 import TS）。
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'
import { register } from 'node:module'

register(new URL('./ts-resolve-hook.mjs', import.meta.url))

const __dirname = path.dirname(url.fileURLToPath(import.meta.url))
const WEB = path.resolve(__dirname, '../..')
const ROOT = path.resolve(WEB, '..')
const PVF = path.join(ROOT, 'analysis/pvf')
// 命令行：--out <dir>（默认 scripts/audit-selfcheck/out）；--json-only 不打印 markdown。
// 退出码：0=扫描完成；1=运行错误（未捕获异常）。本脚本只读；不改变门禁/测试。
const argOutIdx = process.argv.indexOf('--out')
const OUT = argOutIdx > 0 && process.argv[argOutIdx + 1] ? path.resolve(process.argv[argOutIdx + 1]) : path.join(__dirname, 'out')
fs.mkdirSync(OUT, { recursive: true })

const { PROVISIONAL_FALLBACKS, resolveCooldown, resolveMpCost, computeDamage } = await import('../../src/data-pvf/combat.ts')
const { resolveMonsterProgression, decideMonsterAction, computeMonsterMaxHp, computeMonsterAttackDamage, resolveMonsterReach, clampMonsterChaseStep, clampMonsterMoveToWalkRect, resolveMonsterHitstunMs } = await import('../../src/data-pvf/monsterAi.ts')
const { resolveMobDefaults } = await import('../../src/data-pvf/mobDefaults.ts')
const { resolveBasicAttackTiming, resolveSkillActionTiming, resolvePlayerHurtFeedback, monsterAttackAniTiming, PLAYER_MELEE_VERTICAL_TOLERANCE_PX } = await import('../../src/data/battleTiming.ts')
const { DEFAULT_PHYSICS_PROFILE, computeHitReaction, reactionClass, stepMonsterHurtTick } = await import('../../src/data/physicsProfile.ts')
const { resolveSkillMultiplierFromLevelInfo, resolveSkillSeriesValue } = await import('../../src/data-pvf/combat.ts')

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))
const mobs = readJson(path.join(PVF, 'params/mob.json')).files
const skls = readJson(path.join(PVF, 'params/skl.json')).files
const atks = readJson(path.join(PVF, 'params/atk.json')).files
const mobScripts = readJson(path.join(PVF, 'scripts/mob.json')).files

function dist(arr) {
  const s = arr.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b)
  if (!s.length) return { n: 0 }
  const q = (p) => s[Math.min(s.length - 1, Math.max(0, Math.floor((s.length - 1) * p)))]
  const mean = Math.round((s.reduce((a, b) => a + b, 0) / s.length) * 100) / 100
  return { n: s.length, min: s[0], p10: q(0.1), p25: q(0.25), med: q(0.5), p75: q(0.75), p90: q(0.9), max: s[s.length - 1], mean }
}
const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d

// ---------------------------------------------------------------------------
// 1) 真实 PVF 参数遍历 + 量级（A: 移动/攻击节奏/B: HP/伤害/C: 技能）
// ---------------------------------------------------------------------------
const findings = []
const addFinding = (f) => findings.push({ automated: true, ...f })

const first = (v) => (Array.isArray(v) ? v[0] : v)
const mobEntries = Object.entries(mobs)
const move = []
const atkSpd = []
const atkDelay = []
const thinkTerms = []
const destTerms = []
const hitRec = []
const levels = []
const widths = []
const depths = []
const sightArr = []
const zeroMove = []
const below80 = []
const hpMax = []
// v2：经 resolveMobDefaults 后 0 值被「当缺失回退」吞掉的统计（真实管线 pvfCatalog.loadMonsterDef → resolveMobDefaults）
const zeroSwallowed = { moveSpeed: [], attackSpeed0: [], hitRecovery0: [] }
for (const [p, o] of mobEntries) {
  const mv = Array.isArray(o.moveSpeed) ? o.moveSpeed[0] : o.moveSpeed
  if (typeof mv === 'number') { move.push(mv); if (mv <= 0) zeroMove.push(p); if (mv > 0 && mv < 80) below80.push([p, mv]) }
  if (mv === 0) {
    const md = resolveMobDefaults({ width: first(o.width), weight: first(o.weight), hitRecovery: first(o.hitRecovery), moveSpeed: 0, attackDelayMs: first(o.attackDelay), sight: first(o.sight) })
    zeroSwallowed.moveSpeed.push({ path: p, raw: 0, afterDefaults: md.values.moveSpeed, defaultSource: md.sources.moveSpeed })
  }
  if (Array.isArray(o.attackSpeed) && o.attackSpeed[0] === 0) zeroSwallowed.attackSpeed0.push(p)
  if (Array.isArray(o.hitRecovery) && o.hitRecovery[0] === 0) zeroSwallowed.hitRecovery0.push(p)
  const as = Array.isArray(o.attackSpeed) ? o.attackSpeed[0] : o.attackSpeed
  if (typeof as === 'number') atkSpd.push(as)
  const ad = Array.isArray(o.attackDelay) ? o.attackDelay[0] : o.attackDelay
  if (typeof ad === 'number') atkDelay.push(ad)
  const tt = typeof o.destinationChangeTerm === 'number' ? o.destinationChangeTerm : undefined
  if (typeof o.thinkTerm === 'number') thinkTerms.push(o.thinkTerm)
  if (typeof tt === 'number') destTerms.push(tt)
  const hr = Array.isArray(o.hitRecovery) ? o.hitRecovery[0] : o.hitRecovery
  if (typeof hr === 'number') hitRec.push(hr)
  if (Array.isArray(o.level)) levels.push(o.level[0]); else if (typeof o.level === 'number') levels.push(o.level)
  if (Array.isArray(o.width) && o.width.length) widths.push(o.width[0])
  if (Array.isArray(o.width) && o.width.length > 1) depths.push(o.width[1])
  if (typeof o.sight === 'number') sightArr.push(o.sight)
  for (const ac of o.abilityCategory || []) if (ac.stat === 'HP MAX' && typeof ac.multiplier === 'number') hpMax.push(ac.multiplier)
}
// v2 修正：params/mob.json 不含 thinkTerm；`.mob [think term]` 是原始 scripts/mob.json 的顶层 kv。
for (const o of Object.values(mobScripts)) {
  for (const it of o.items || []) {
    if (it.t === 'kv' && String(it.k || '').toLowerCase() === 'think term') {
      const mm = String(it.v).match(/-?\d+(\.\d+)?/)
      if (mm) thinkTerms.push(Number(mm[0]))
    }
  }
}
const legacyEnvelope = (raw, tickHz = 60) => raw <= 0 ? 0 : Math.max(0.85, Math.min(2.1, raw / 260)) * tickHz
const legacyPxPerSec = (raw) => legacyEnvelope(raw)
const moveEff = move.map((m) => legacyPxPerSec(m))
const movePerTick = move.filter((m) => m > 0).map((m) => Math.max(0.85, Math.min(2.1, m / 260)))
const saturating = move.filter((m) => m > 0 && m / 260 > 2.1).length
const floored = move.filter((m) => m > 0 && m / 260 < 0.85).length

const probe = (mobObj) => {
  const caps = {
    moveSpeed: mobObj.moveSpeed, attackSpeed: mobObj.attackSpeed, attackDelayMs: mobObj.attackDelayMs,
    thinkTermMs: mobObj.thinkTermMs, destinationChangeTermMs: mobObj.destinationChangeTermMs,
    hitRecovery: mobObj.hitRecovery, weight: mobObj.weight, isRanged: mobObj.isRanged,
    hpMaxMultiplier: mobObj.hpMaxMultiplier, width: mobObj.width, depth: mobObj.depth, floatingHeight: 0, attackSpeed: mobObj.attackSpeed,
  }
  return caps
}
// 真实 mob → MonsterCaps。v2 修正：params/mob.json 的 moveSpeed/attackSpeed/attackDelay/width/hitRecovery 是数组
// （[min,max] 或 [w,d]），必须按 mobParser 的 p.a 口径取首值；HP MAX 在 abilityCategory[]（stat='HP MAX'）。
const hpMaxOf = (o) => (o.abilityCategory || []).find((a) => a.stat === 'HP MAX' && typeof a.multiplier === 'number')?.multiplier
const capsOf = (o) => {
  const md = resolveMobDefaults({ width: first(o.width), weight: first(o.weight), hitRecovery: first(o.hitRecovery), moveSpeed: first(o.moveSpeed), attackDelayMs: first(o.attackDelay), sight: first(o.sight) })
  return {
    moveSpeed: md.values.moveSpeed, attackSpeed: first(o.attackSpeed), attackDelayMs: md.values.attackDelayMs,
    thinkTermMs: first(o.thinkTerm), destinationChangeTermMs: first(o.destinationChangeTerm), hitRecovery: md.values.hitRecovery,
    weight: md.values.weight, isRanged: undefined, hpMaxMultiplier: hpMaxOf(o), width: md.values.width,
    depth: Array.isArray(o.width) ? o.width[1] : undefined, floatingHeight: 0, attackSpeed: first(o.attackSpeed),
  }
}

// 关键样本：goblin / foreman / 0 速度 / 高速 2000 / 低攻速 400
const findMob = (re) => mobEntries.find(([p]) => re.test(p))
const sampleNames = ['goblin/goblin.mob', 'goblin/flaghillgab.mob', 'goblin/foreman.mob', 'dollmaster/golemmaster2.mob']
const realSamples = []
for (const nm of sampleNames) {
  const e = findMob(new RegExp(nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  if (e) realSamples.push({ path: e[0], raw: { moveSpeed: e[1].moveSpeed, attackSpeed: e[1].attackSpeed, attackDelay: e[1].attackDelay, hitRecovery: e[1].hitRecovery, level: e[1].level, hpMax: (e[1].abilityCategory || []).find((a) => a.stat === 'HP MAX')?.multiplier, width: e[1].width } })
}
// 0 速度样本
for (const p of zeroMove.slice(0, 2)) realSamples.push({ path: p, raw: { moveSpeed: mobs[p].moveSpeed, attackSpeed: mobs[p].attackSpeed, attackDelay: mobs[p].attackDelay, level: mobs[p].level } })

const samplesProbe = []
for (const s of realSamples) {
  const o = mobs[s.path]
  const caps = capsOf(o)
  const prog = resolveMonsterProgression(null, caps)
  const lv = Math.max(1, (Array.isArray(o.level) ? o.level[0] : o.level) || 1)
  const hpIgnore = computeMonsterMaxHp(null, lv, 0, 0, 1, caps)
  const hpPercent = computeMonsterMaxHp(null, lv, 0, 0, 1, caps, { hpMaxPolicy: 'percent-of-base' })
  const dmg = computeMonsterAttackDamage(null, lv, 0)
  const md = resolveMobDefaults({ width: o.width, weight: o.weight, hitRecovery: o.hitRecovery, moveSpeed: o.moveSpeed, attackDelayMs: o.attackDelayMs, sight: o.sight })
  samplesProbe.push({
    path: s.path, rawMoveSpeed: o.moveSpeed?.[0] ?? o.moveSpeed, rawAttackSpeed: o.attackSpeed?.[0] ?? o.attackSpeed, rawAttackDelay: o.attackDelay?.[0] ?? o.attackDelay,
    defaulted: md.sources, effectiveMovePxPerSec: round(prog.moveSpeedPxPerSec), effectivePerTick: round(prog.moveSpeedPxPerSec / 60, 3), moveSpeedMode: prog.moveSpeedMode,
    attackSpeedScale: prog.attackSpeedScale, effectiveWindupMs: round(220 / prog.attackSpeedScale), effectiveTotalMs: round(520 / prog.attackSpeedScale),
    effectiveAttackDelayMsRange: [round(prog.attackDelayMs * 0.75 / prog.attackSpeedScale), round(prog.attackDelayMs * 1.1 / prog.attackSpeedScale)],
    thinkTermMs: prog.thinkTermMs, destTermMs: prog.destinationChangeTermMs, level: lv, hpMax: o.abilityCategory?.find((a) => a.stat === 'HP MAX')?.multiplier,
    hpCurrent: hpIgnore.maxHp, hpPercentPolicy: hpPercent.maxHp, monsterDamage: dmg.damage,
  })
}

// 速度量级异常（全部 1,052 只 moveSpeed 怪）
const moveFindings = {
  sampleN: move.length,
  rawMoveSpeed: dist(move),
  effectivePxPerSecEnvelope: dist(moveEff),
  effectivePerTickEnvelope: dist(movePerTick),
  saturationCount: saturating, saturationRatio: round(saturating / move.length, 3),
  floorCount: floored,
  zeroCount: zeroMove.length, zeroSample: zeroMove.slice(0, 3),
  below80Count: below80.length, below80Sample: below80.slice(0, 3),
  playerWalkPxPerSec: 143, playerDashPxPerSec: 286,
  oldRawPxPerSec: { goblin: 300, medianMob: 700, max: 2000 },
  speedRatioRawToEnvelope: round(700 / legacyPxPerSec(700), 2),
}

// 攻击节奏/攻速
const attackSpeedStat = dist(atkSpd)
const asScale = atkSpd.map((a) => a / 1000)
const windupEff = asScale.map((s) => 220 / s)
const totalEff = asScale.map((s) => 520 / s)
const delayEff = atkDelay.map((d, i) => d / (asScale[i] ?? 1))
const rhythmFindings = {
  attackSpeedRaw: attackSpeedStat, attackSpeedScale: dist(asScale), countBelow1: atkSpd.filter((a) => a < 1000).length, countAbove1: atkSpd.filter((a) => a > 1000).length,
  effectiveWindupMs: dist(windupEff), effectiveTotalMs: dist(totalEff),
  attackDelayRaw: dist(atkDelay), countAttackDelayMissing: mobEntries.length - atkDelay.length,
  effectiveAttackDelayMs: dist(delayEff),
  attackDelayJitterRange: [0.75, 1.1],
  thinkTermRaw: dist(thinkTerms), destTermRaw: dist(destTerms), hitRecoveryRaw: dist(hitRec),
  implNote: 't66 后 thinkTerm/destTerm 不再驱动行为（仅告警）；hitRecovery 经 computeHitReaction 的 else 分支插值影响硬直',
}

// 2) HP / 伤害量级
const hpFunc = (lv, diff, role) => {
  const roleMul = role === 3 ? 3.8 : role === 1 || role === 2 ? 1.85 : 1
  const base = Math.round((95 + lv * lv * 7.5 + lv * 38) * (1 + diff * 0.35) * roleMul)
  return Math.max(60, base)
}
const hpScaleFindings = {
  formula: 'max(60, round((95 + L^2*7.5 + L*38) * (1+diff*0.35) * roleMul))',
  byLevel: [1, 10, 20, 30, 40, 50, 60, 70].map((l) => ({ lv: l, normal: hpFunc(l, 0, 0), champion: hpFunc(l, 0, 1), boss: hpFunc(l, 0, 3), diff3: hpFunc(l, 3, 0) })),
  hpMaxMultiplierData: dist(hpMax),
  realMobLevels: dist(levels),
  monsterDamageByLevel: [1, 5, 10, 20, 30, 40, 50, 60, 70].map((l) => ({ lv: l, diff0: Math.max(6, Math.round(12 + l * 4.5)), diff3: Math.max(6, Math.round((12 + l * 4.5) * 1 + 0.75)) })),
  note: 'HP 公式 tier（t61/A-03）：HP MAX 默认 ignore（不参与 HP）；样本 level=1/diff=0/role=0（normal）时 goblin（HP MAX=70）→ 141；若显式 percent-of-base 则 141×0.7=99；真实数据 goblin level 区间 [1,6]（level 6 → 593）。',
}

// 3) 技能冷却/MP/读条（真实 scripts/skl.json 顶层 kv；v2 修正：params/skl.json 只含派生字段，无顶层 [cool time]/[consume mp]/[casting time]）
const sklScripts = readJson(path.join(PVF, 'scripts/skl.json')).files
const coolVals = [], mpVals = [], castVals = []
let sklWithCool = 0, sklWithMp = 0, sklWithCast = 0
const coolOver25k = [], coolUnder700 = [], mpOver9000 = []
for (const [p, o] of Object.entries(sklScripts)) {
  let c, m, ca
  for (const it of o.items || []) {
    if (it.t !== 'kv') continue
    const k = String(it.k || '').toLowerCase()
    const nums = (String(it.v).match(/-?\d+(\.\d+)?/g) || []).map(Number)
    if (k === 'cool time' && nums.length) { c = nums; sklWithCool++; coolVals.push(...nums) }
    if (k === 'consume mp' && nums.length) { m = nums; sklWithMp++; mpVals.push(...nums) }
    if (k === 'casting time' && nums.length) { ca = nums; sklWithCast++; castVals.push(...nums) }
  }
  if (c && Math.max(...c) > 25000) coolOver25k.push([p, c])
  if (c && Math.min(...c) < 700 && Math.max(...c) > 0) coolUnder700.push([p, c])
}
const clampEffect = { coolData: dist(coolVals), mpData: dist(mpVals), castData: dist(castVals), filesWithCool: sklWithCool, filesWithMp: sklWithMp, filesWithCast: sklWithCast,
  skillsOverClampMax25000: coolOver25k.length, skillsOverClampMaxSample: coolOver25k.slice(0, 5), skillsBelowClampMin700: coolUnder700.length }
// 实测 resolveCooldown / resolveMpCost 对真实值的钳制样本
const cdSamples = coolOver25k.slice(0, 3).map(([p, c]) => ({ path: p, raw: c, applied: resolveCooldown({ profile: null, coolTimeValues: c, level: 1, maxLevel: 10 }).cooldownMs }))
const mpSamples = mpVals.slice(0, 0)
clampEffect.cooldownSampleAfterClamp = cdSamples
const castSample = resolveSkillActionTiming({ castingTimeMs: [1000, 1000], level: 1, maxLevel: 10, attackSpeed: 1000, castSpeed: 1000 })
clampEffect.castTimingSample = castSample

// 技能倍率（.skl levelInfo 首行）与 2 值插值
const lvInfo = []
for (const [p, o] of Object.entries(skls)) if (Array.isArray(o.levelInfo) && o.levelInfo.length) lvInfo.push([p, o.levelInfo[0]])
const lvMulSample = lvInfo.slice(0, 3).map(([p, r]) => ({ path: p, row: r, resolved: resolveSkillMultiplierFromLevelInfo(r) }))
const series2 = resolveSkillSeriesValue([17, 130], 5, 10)
const series2fallback = resolveSkillSeriesValue([17, 130], 5, undefined)
const skillFindings = { ...clampEffect, skillLevelInfoSample: lvMulSample, series2AtLv5: series2, series2NoMaxLevel: series2fallback,
  mpFallback: resolveMpCost({ profile: null, level: 5 }).mpCost, mpFallbackFormula: '16+3*L', cdFallback: resolveCooldown({ profile: null }).cooldownMs }

// 4) 玩家/受击/无敌/击退（profile lineA 值）
const la = DEFAULT_PHYSICS_PROFILE.lineA
const hitReactionSample = (rec, reaction) => computeHitReaction(DEFAULT_PHYSICS_PROFILE, { reactionClass: reactionClass(reaction), hitStopRaw: la.hitStopRaw.value, hitRecovery: rec, mode: 'pve' })
const hurtFindings = {
  hitStopRaw: la.hitStopRaw.value, reactionDamage: hitReactionSample(500, 'damage'), reactionDown: hitReactionSample(500, 'down'),
  invuln: la.invuln, hitstopTicks: la.hitstop.ticks, downTicks: la.downTicks.value, liftUpVzScale: la.liftUpVz.scale,
  droppedGravity: la.droppedItemGravityPxPerSecSq.value, projGravity: la.projectileGravityPxPerSecSq, jumpVzFallback: la.jumpVzFallbackPxPerSec.value,
  playerHurtFeedback: resolvePlayerHurtFeedback({ damage: 50, hitstunMs: hitReactionSample(500, 'damage').delayMs, knockbackPxPerSec: DEFAULT_PHYSICS_PROFILE.hit.knockbackDefault }, { knockbackDecelPerMs: DEFAULT_PHYSICS_PROFILE.hit.knockbackDecelPerMs }),
  playerWalk: DEFAULT_PHYSICS_PROFILE.movement.walk, playerDash: DEFAULT_PHYSICS_PROFILE.movement.dash, gravity: DEFAULT_PHYSICS_PROFILE.physics.gravity,
  meleeYTolerance: PLAYER_MELEE_VERTICAL_TOLERANCE_PX,
}

// 5) 行为探针：模拟 60Hz 追逐（真实怪 caps + 典型场景）；验证不越过停步阈值/不翻转/不瞬移
function simulate(caps, profile, opts = {}) {
  const dt = opts.dtMs ?? (1000 / 60)
  const seconds = opts.seconds ?? 8
  const tickHz = 60
  const player = { x: opts.targetX ?? 600, y: opts.targetY ?? 0, z: 0 }
  const rect = opts.rect ?? { x: 0, y: -100, w: 900, h: 200 }
  let m = { x: opts.startX ?? 100, y: opts.startY ?? 0, z: 0, state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, facingLeft: false, attackDidHit: false }
  let flips = 0, prevFacing = m.facingLeft, attacks = 0, hits = 0, maxStepX = 0, maxStepY = 0, minGap = Infinity, overshoot = 0, moved = 0
  const trace = []
  for (let i = 0; i < Math.round(seconds * 1000 / dt); i++) {
    // 与引擎 stepMonsters 同序：每 tick 先 m.stateMs += dtMs，再把 m.stateMs - dtMs 作为 stateMs 传入 decide（elapsed = s.stateMs + dtMs = 当前 stateMs）。
    m.stateMs += dt
    const before = { x: m.x, y: m.y }
    const d = decideMonsterAction({ profile, mob: caps, state: { state: m.state === 'move' ? 'move' : m.state === 'attack' ? 'attack' : 'stay', stateMs: m.stateMs - dt, hitstunMs: 0, aiCooldownMs: m.aiCooldownMs, x: m.x, y: m.y, z: 0, facingLeft: m.facingLeft, attackDidHit: m.attackDidHit }, target: { x: player.x, y: player.y, z: 0 }, dtMs: dt, reach: { isRanged: false } })
    m.facingLeft = d.facingLeft
    m.aiCooldownMs = d.nextAiCooldownMs
    if (d.action === 'attack') {
      if (m.state !== 'attack') { attacks++; m.state = 'attack'; m.stateMs = 0; m.attackDidHit = false }
      if (d.attack?.hitPoint && !m.attackDidHit) { hits++; m.attackDidHit = true }
      if (d.nextState === 'stay') { m.state = 'stay'; m.stateMs = 0; m.aiCooldownMs = d.nextAiCooldownMs }
      else if (m.state === 'attack') m.stateMs = d.nextStateMs
    } else if (d.action === 'move') {
      m.state = 'move'
      const mv = clampMonsterMoveToWalkRect({ x: m.x, y: m.y }, { dx: d.dx, dy: d.dy }, rect, 18, 8)
      m.x = mv.x; m.y = mv.y
    } else { m.state = 'stay' }
    // 统计
    if (m.facingLeft !== prevFacing) { flips++; prevFacing = m.facingLeft }
    const sx = Math.abs(m.x - before.x), sy = Math.abs(m.y - before.y)
    if (sx > 0 || sy > 0) moved++
    maxStepX = Math.max(maxStepX, sx); maxStepY = Math.max(maxStepY, sy)
    // 是否越过玩家同侧（facing 翻转 or x 越过 player.x - 停步）——用「相对玩家的符号翻转」判 overshoot
    const gap = Math.abs(player.x - m.x)
    minGap = Math.min(minGap, gap)
    if (opts.overshootCheck !== false && Math.sign(player.x - m.x) !== Math.sign(player.x - 100) && gap > 20) overshoot++
    if (i % Math.round(1000 / dt) === 0) trace.push({ t: i * dt / 1000, x: round(m.x, 1), y: round(m.y, 1), state: m.state })
  }
  return { finalX: round(m.x, 1), finalY: round(m.y, 1), flips, attacks, hits, movedTicks: moved, maxStepX: round(maxStepX, 3), maxStepY: round(maxStepY, 3), minGap: round(minGap, 2), overshoot, trace }
}
// goblin caps from real data via raw values
const probeCaps = (raw, patch = {}) => ({
  moveSpeed: raw.moveSpeed ?? 300, attackSpeed: raw.attackSpeed ?? 1000, attackDelayMs: raw.attackDelay ?? 1500,
  thinkTermMs: raw.thinkTerm ?? 500, destinationChangeTermMs: raw.dest ?? 500, hitRecovery: raw.hitRecovery ?? 500,
  weight: 45000, isRanged: false, hpMaxMultiplier: raw.hpMax ?? 70, width: raw.width ?? 36, depth: 10, floatingHeight: 0, ...patch,
})
const goblinCaps = probeCaps({ moveSpeed: 300, attackSpeed: 400, attackDelay: 1500, hitRecovery: 500, hpMax: 70, width: [36, 10] })
const behaviour = {
  goblin_from600: simulate(goblinCaps, null, { targetX: 600 }),
  goblin_far: simulate(goblinCaps, null, { targetX: 1500, rect: { x: 0, y: -100, w: 2000, h: 200 }, seconds: 20 }),
  slowAttack_ms2000: simulate(probeCaps({ moveSpeed: 2000, attackSpeed: 1000, attackDelay: 1000 }), null, { targetX: 600 }),
  zeroSpeed: simulate(probeCaps({ moveSpeed: 0 }), null, { targetX: 600 }),
  zeroSpeedAfterDefaults: (() => {
    const md = resolveMobDefaults({ moveSpeed: 0, width: 36, weight: 45000, hitRecovery: 500, attackDelayMs: 1500, sight: 300 })
    const caps = probeCaps({ moveSpeed: md.values.moveSpeed, attackSpeed: 1000 })
    return { defaultsValue: md.values.moveSpeed, defaultSource: md.sources.moveSpeed, capsMoveSpeed: caps.moveSpeed, sim: simulate(caps, null, { targetX: 600 }) }
  })(),
  clampedBelow80: (() => {
    const md = resolveMobDefaults({ moveSpeed: 40, width: 36, weight: 45000, hitRecovery: 500, attackDelayMs: 1500, sight: 300 })
    return { raw: 40, value: md.values.moveSpeed, source: md.sources.moveSpeed }
  })(),
  spawnOutsideWalkRect: (() => { // 出生点 x=-50（rect.x=0 → 界外低侧 18），目标在界内右方
    const s = simulate(goblinCaps, null, { startX: -50, targetX: 600, seconds: 3 })
    return { startX: -50, firstTicks: s.trace.slice(0, 6), finalX: s.finalX }
  })(),
  spawnOutsideHigh: (() => { // 出生点 x=1200（rect w=900 → 界外高侧）
    const s = simulate(goblinCaps, null, { startX: 1200, targetX: 600, seconds: 3 })
    return { startX: 1200, firstTicks: s.trace.slice(0, 6), finalX: s.finalX }
  })(),
  chaseStepBoundary: (() => {
    const cases = [[1000, 1.1538, 12], [300, 69.23 * 0.0166667, 12], [14, 1.15, 12], [0, 1.15, 12], [5, 1.15, 6], [-3, 1.15, 12]]
    return cases.map(([to, s, stop]) => ({ toTarget: to, stepPx: round(s, 4), stopPx: stop, dx: round(clampMonsterChaseStep(to, s, stop), 4) }))
  })(),
  yScaleVsX: (() => {
    const prog = resolveMonsterProgression(null, probeCaps({ moveSpeed: 300, attackSpeed: 1000 }))
    return { movePxPerSec: round(prog.moveSpeedPxPerSec), xStepPerTick: round(prog.moveSpeedPxPerSec / 60, 4), yStepPerTickWith065: round(prog.moveSpeedPxPerSec / 60 * 0.65, 4) }
  })(),
}
// 击退/硬直/死亡期间是否移动（stepMonsterHurtTick）
const hurtTick = (() => {
  const s0 = { state: 'hit', x: 100, z: 0, vx: 400, vz: 0, accel: -2010, grounded: true, hitstunTicks: 12, downTicks: 0 }
  const r = stepMonsterHurtTick(DEFAULT_PHYSICS_PROFILE, s0)
  // down 状态：vx 只乘 downFriction
  const r2 = stepMonsterHurtTick(DEFAULT_PHYSICS_PROFILE, { state: 'down', x: 100, z: 0, vx: 400, vz: 0, accel: 0, grounded: true, hitstunTicks: 0, downTicks: 42 })
  return { hitStep: { x: r.x, vx: round(r.vx, 2), state: r.state }, downStep: { x: r2.x, vx: round(r2.vx, 2), state: r2.state }, downTicksTotalWrap: 'down 状态 42 tick 后起身' }
})()
behaviour.hurtTick = hurtTick

// 6) 源码消费点扫描
const src = (rel) => fs.readFileSync(path.join(WEB, rel), 'utf8')
const files = ['src/dungeonEngine.ts', 'src/main.ts', 'src/pvfCatalog.ts', 'src/data-pvf/monsterAi.ts', 'src/data-pvf/combat.ts', 'src/data/battleTiming.ts', 'src/data/physicsProfile.ts', 'src/data-pvf/mobDefaults.ts', 'src/data-pvf/mapParser.ts']
const lineCounts = Object.fromEntries(files.map((f) => [f, src(f).split('\n').length]))
const hits = []
const grepLines = (rel, re) => src(rel).split('\n').map((l, i) => ({ line: i + 1, text: l.trim() })).filter((x) => re.test(x.text))
// v2 修正：调用判定要排除注释行（行首 //、块注释 * 或 /*），避免把注释/字符串里的名字当调用。
const isComment = (t) => t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')
const grepCode = (rel, re) => grepLines(rel, re).filter((x) => !isComment(x.text))
const fallbackKeys = Object.keys(PROVISIONAL_FALLBACKS)
const directReads = []
for (const f of files) {
  for (const h of grepCode(f, /PROVISIONAL_FALLBACKS\[/)) if (f !== 'src/data-pvf/combat.ts') directReads.push({ file: f, ...h })
}
const lineADirect = grepCode('src/dungeonEngine.ts', /this\.profile\.lineA\.|prof\.lineA\.|\.lineA\.[a-zA-Z]/)
const lineADirectFiltered = lineADirect.filter((h) => /lineA\.(invuln|backstep|jumpVzFallback|droppedItemGravity|projectileGravity|downTicks|liftUpVz|hitStopRaw|fallbacks|hitboxes|input|attackFallbacks)/.test(h.text))
const hardcodedRect = grepLines('src/dungeonEngine.ts', /this\.applyHitboxDamage\(/)
const maxHoldLiterals = grepLines('src/dungeonEngine.ts', /maxHoldMs:\s*\d/).concat(grepLines('src/dungeonEngine.ts', /maxHoldMs:\s*isBoost/))
const skillMulLiterals = grepLines('src/dungeonEngine.ts', /(baseSkillDmg|act\.baseDamage|p\.damage)\s*\*\s*[0-9.]+/)
const pierceLiterals = grepLines('src/dungeonEngine.ts', /pierceLeft:\s*(99|999)/)
const bulletAssets = grepLines('src/dungeonEngine.ts', /speed:\s*1[0-9]\.[0-9]|rangePx:\s*\d+|pierce:\s*\d+/)
const computeDamageCall = (() => { const ls = src('src/dungeonEngine.ts').split('\n'); const i = ls.findIndex((l) => l.includes('const combatHit = computeDamage({')); return ls.slice(i, i + 8).map((l, k) => ({ line: i + 1 + k, text: l.trim() })) })()
const varianceCall = grepLines('src/data-pvf/combat.ts', /resolveCoefRange\('combat\.variance\.damageRoll'/)
const consumeMpCall = grepLines('src/dungeonEngine.ts', /weaponCooldownMul|weaponMpMul/)
const t57Checks = {
  isBossFallbackRemoved: /const isBoss = sp\.role === 3\s*$/m.test(src('src/dungeonEngine.ts')),
  isBossLine: grepLines('src/dungeonEngine.ts', /const isBoss = sp\.role/)[0]?.line,
  hpUsesIsBoss: /computeMonsterMaxHp\([^\n]*isBoss \? 3 : sp\.role/.test(src('src/dungeonEngine.ts')),
  backAttackKeepMainRate: /ext:combat\.crit\.backAttackRate\.keepMainRate|keepMainRate/.test(src('src/data-pvf/combat.ts')),
  hpMaxIgnorePolicy: /hpMaxPolicy \?\? 'ignore'/.test(src('src/data-pvf/monsterAi.ts')),
  hitInfoNotReach: /不作为攻击距离候选|t61\/A-04 起不作为攻击距离候选|不再作为攻击距离/.test(src('src/data-pvf/monsterAi.ts')),
  hitPointFixed: /const hitPoint = !s\.attackDidHit && elapsed >= windupMs\b/.test(src('src/data-pvf/monsterAi.ts')),
  // v2 修正：t66 已撤销 think/dest 节拍消费。按「代码行（排除注释）里是否出现调用 advanceMonsterIntentTimers( /
  // monsterChaseStep( / advanceMonsterIntentTimers 作为调用」判定：残留只有 import 与注释 → true。
  intentTimersRemoved: grepCode('src/dungeonEngine.ts', /advanceMonsterIntentTimers\s*\(|monsterChaseStep\s*\(/).length === 0,
  intentResidualRefs: grepLines('src/dungeonEngine.ts', /advanceMonsterIntentTimers|monsterChaseStep/).map((h) => ({ line: h.line, text: h.text.slice(0, 90) })),
  intentImplementation: grepLines('src/dungeonEngine.ts', /t66（A-14|每 tick 按 `decision\.action` 行动|decision\.action === 'move'/).map((h) => ({ line: h.line, text: h.text.slice(0, 120) })),
  directFallbackReadsOutsideCombat: directReads.length,
  t66StatusFallbackTable: /T66_STATUS_FALLBACKS/.test(src('src/dungeonEngine.ts')),
  t66RectWarns: grepLines('src/dungeonEngine.ts', /t66:skill-rect/).length,
  t66HoldWarns: grepLines('src/dungeonEngine.ts', /t66:skill-hold/).length,
  consumableAckOnly: /applyStackableAck/.test(src('src/main.ts')) || /applyStackableAck/.test(src('src/dungeonEngine.ts')),
}
const sourceScan = {
  lineCounts, directReadsOutsideCombat: directReads,
  lineADirectCount: lineADirectFiltered.length, lineADirect: lineADirectFiltered.map((h) => ({ line: h.line, text: h.text.slice(0, 110) })),
  hardcodedRectCalls: hardcodedRect.map((h) => h.line), hardcodedRectCount: hardcodedRect.length,
  maxHoldLiteralCount: maxHoldLiterals.length, maxHoldLiterals: maxHoldLiterals.map((h) => ({ line: h.line, text: h.text.slice(0, 80) })),
  skillMulLiteralCount: skillMulLiterals.length, skillMulLiteralSample: skillMulLiterals.slice(0, 6).map((h) => h.line),
  pierce99Count: pierceLiterals.length, bulletAssetLines: bulletAssets.map((h) => ({ line: h.line, text: h.text.slice(0, 70) })),
  computeDamageCall, varianceCall: varianceCall.map((h) => ({ line: h.line, text: h.text.slice(0, 100) })), weaponMulUsage: consumeMpCall.length,
  t57Checks,
}
// 未实证键登记统计
const categories = { verified_profile: [], provisional_profile: [], unverified_fallback: [], registered_nonNumeric: [] }
const profile = JSON.parse(fs.readFileSync(path.join(WEB, 'src/data/profiles/ch12.profile.json'), 'utf8'))
const profCoef = (dottedPath) => {
  // combat.crit.rate -> profile.combat.crit.rate ; monster.damage.x -> profile.monster.damage.x
  if (dottedPath.startsWith('ext:') || dottedPath.startsWith('atk.')) return undefined
  const parts = dottedPath.split('.')
  let cur = profile
  for (const p of parts) { if (cur == null) return undefined; cur = cur[p] }
  return cur
}
const keyInfo = fallbackKeys.map((k) => {
  const fb = PROVISIONAL_FALLBACKS[k]
  const pc = profCoef(k)
  const status = pc ? pc.status : 'no-profile-key'
  return { key: k, fallbackValue: fb.value ?? [fb.min, fb.max], profileStatus: status, note: (fb.note || '').slice(0, 90) }
})
const nonNumericKeys = keyInfo.filter((k) => (k.fallbackValue === 0 || k.fallbackValue === undefined) && /非数值登记|登记|仅诊断|不参与/.test(k.note)).map((k) => k.key)
const numericUsedKeys = keyInfo.filter((k) => !nonNumericKeys.includes(k.key))

const result = {
  generatedAt: new Date().toISOString(),
  scanner: 'web-client/scripts/audit-selfcheck/scan-behavior-audit.mjs',
  data: { mobFiles: Object.keys(mobs).length, sklFiles: Object.keys(skls).length, atkFiles: Object.keys(atks).length, profileKeys: fallbackKeys.length, profileSource: 'analysis/pvf/params/*.json' },
  movement: moveFindings,
  zeroSwallowedSummary: { moveSpeed: zeroSwallowed.moveSpeed.length, moveSpeedAfterDefaults: zeroSwallowed.moveSpeed[0]?.afterDefaults ?? null, attackSpeed0: zeroSwallowed.attackSpeed0.length, hitRecovery0: zeroSwallowed.hitRecovery0.length, moveSpeedSample: zeroSwallowed.moveSpeed.slice(0, 3) },
  rhythm: rhythmFindings,
  hp: hpScaleFindings,
  skill: skillFindings,
  hurt: hurtFindings,
  samples: samplesProbe,
  behaviour,
  sourceScan,
  fallbackKeys: keyInfo,
  fallbackSummary: { total: keyInfo.length, nonNumeric: nonNumericKeys.length, numeric: numericUsedKeys.length },
}
fs.writeFileSync(path.join(OUT, 'scan-result.json'), JSON.stringify(result, null, 2))

// 7) Markdown 摘要（可直接复制进报告/审阅）
const md = []
md.push('# t75 自动扫描摘要（scan-behavior-audit.mjs）')
md.push('')
md.push(`生成：${result.generatedAt}；数据：mob ${result.data.mobFiles} / skl ${result.data.sklFiles} / atk ${result.data.atkFiles}；回退表键 ${result.data.profileKeys}`)
md.push('')
md.push('## 1. 怪物移动量级（真实 .mob moveSpeed → 当前 t73 生效速度）')
md.push(`- moveSpeed 数据：${JSON.stringify(moveFindings.rawMoveSpeed)}`)
md.push(`- 生效 px/s（legacy 包络）：${JSON.stringify(moveFindings.effectivePxPerSecEnvelope)}`)
md.push(`- 生效 px/tick：${JSON.stringify(moveFindings.effectivePerTickEnvelope)}；封顶 2.1px/tick（126px/s）的怪：${moveFindings.saturationCount}/${moveFindings.sampleN}（${moveFindings.saturationRatio}）；触底 0.85：${moveFindings.floorCount}`)
md.push(`- 玩家 walk 143 px/s / dash 286 px/s；raw 700 px/s 在包络下 = ${round(legacyPxPerSec(700), 2)} px/s（${moveFindings.speedRatioRawToEnvelope} 倍差）`)
md.push(`- moveSpeed<=0 的真实怪：${moveFindings.zeroCount}（${moveFindings.zeroSample.join(', ')}）；0<moveSpeed<80：${moveFindings.below80Count}`)
md.push('')
md.push('## 2. 攻击节奏 / 攻速（真实 .mob）')
md.push(`- attackSpeed：${JSON.stringify(attackSpeedStat)}；<1000 的怪 ${rhythmFindings.countBelow1} / >1000 ${rhythmFindings.countAbove1}`)
md.push(`- 生效 windup（220/scale）：${JSON.stringify(dist(windupEff))}`)
md.push(`- 生效 total（520/scale）：${JSON.stringify(dist(totalEff))}`)
md.push(`- attackDelay：${JSON.stringify(dist(atkDelay))}（缺失 ${rhythmFindings.countAttackDelayMissing}）；生效（÷scale）：${JSON.stringify(dist(delayEff))}`)
md.push(`- thinkTerm：${JSON.stringify(dist(thinkTerms))}；destTerm：${JSON.stringify(dist(destTerms))}；hitRecovery：${JSON.stringify(dist(hitRec))}`)
md.push('')
md.push('## 3. HP / 伤害量级')
md.push(`- HP 公式分档：${JSON.stringify(hpScaleFindings.byLevel)}`)
md.push(`- 真实 HP MAX 倍率：${JSON.stringify(hpScaleFindings.hpMaxMultiplierData)}；真实 level：${JSON.stringify(hpScaleFindings.realMobLevels)}`)
md.push(`- 怪物攻击伤害：${JSON.stringify(hpScaleFindings.monsterDamageByLevel)}`)
md.push('')
md.push('## 4. 技能数据量级（.skl 顶层 kv）')
md.push(`- cool time：${JSON.stringify(skillFindings.coolData)}；>25000 被 clampMax 截断的 skill：${skillFindings.skillsOverClampMax25000}/${skillFindings.filesWithCool}`)
md.push(`- consume mp：${JSON.stringify(skillFindings.mpData)}；casting time：${JSON.stringify(skillFindings.castData)}`)
md.push(`- cooldown 实测钳制样本：${JSON.stringify(skillFindings.cooldownSampleAfterClamp)}`)
md.push(`- 2 值插值 lv5 maxLevel10 = ${series2}；无 maxLevel = ${series2fallback}`)
md.push('')
md.push('## 5. 样本怪（真实数据 + 当前公式输出）')
for (const s of samplesProbe) md.push(`- ${s.path}: rawMove=${s.rawMoveSpeed} attackSpeed=${s.rawAttackSpeed} attackDelay=${s.rawAttackDelay} → 生效速度 ${s.effectiveMovePxPerSec}px/s (${s.effectivePerTick}px/tick, mode=${s.moveSpeedMode}) | windup ${s.effectiveWindupMs}ms total ${s.effectiveTotalMs}ms delay ${JSON.stringify(s.effectiveAttackDelayMsRange)} | HP ${s.hpCurrent}（HP MAX=${s.hpMax}，percent 策略 ${s.hpPercentPolicy}）| 怪伤害 ${s.monsterDamage}`)
md.push('')
md.push('## 6. 行为探针（60Hz 模拟）')
for (const [k, v] of Object.entries(behaviour)) md.push(`- ${k}: ${JSON.stringify(v).slice(0, 420)}`)
md.push('')
md.push('## 7. 源码消费点扫描')
md.push(`- 行数：${JSON.stringify(lineCounts)}`)
md.push(`- 回退表直读（combat.ts 之外）：${directReads.length}`)
md.push(`- lineA 直读：${lineADirectFiltered.length} 处`)
md.push(`- applyHitboxDamage 调用：${hardcodedRect.length} 处；maxHoldMs 字面量：${maxHoldLiterals.length} 处；技能倍率字面量：${skillMulLiterals.length} 处；pierce 99/999：${pierceLiterals.length} 处`)
md.push(`- computeDamage 调用：${JSON.stringify(computeDamageCall.map((x) => x.text).slice(0, 6))}`)
md.push(`- variance.damageRoll 调用：${JSON.stringify(varianceCall.map((x) => x.text))}`)
md.push(`- t57 检查：${JSON.stringify(t57Checks)}`)
fs.writeFileSync(path.join(OUT, 'scan-summary.md'), md.join('\n') + '\n')
fs.writeFileSync(path.join(OUT, 'scan-summary-v2.md'), md.join('\n') + '\n')
if (!process.argv.includes('--json-only')) console.log(md.join('\n'))
console.log(`[t75] wrote ${path.join(OUT, 'scan-result.json')} and ${path.join(OUT, 'scan-summary.md')} (v2; v1 buggy kept as *-v1-buggy.*)`)
