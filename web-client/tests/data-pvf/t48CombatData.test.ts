// t48 战斗体验数据侧单测：attackSpeedScale 消费、reach 候选提取（.ani 0x0F/.atk hit info）、
// hurtbox 尺寸（.mob/.chr width/depth + .ani 0x0E + 回退 + down 高度）、.map [monster] 标记与 Java 同口径索引。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  A12_BASELINE_PROFILE,
  PROVISIONAL_FALLBACKS,
  parseMobScript,
  parseChrScript,
  parseAtkScript,
  resolveMonsterProgression,
  resolveMonsterReach,
  decideMonsterAction,
  atkHitInfoReachCandidate,
  aniAttackReachPx,
  attackReachFromAni,
  attackBoxesFromAni,
  damageBoxHurtDimsFromAni,
  parseAniScript,
  resolveMobHurtDims,
  resolvePlayerHurtDims,
  hurtBoxAt,
  parseMapMonsterDataLine,
  parseMapMonsterSection,
} from '../../src/data-pvf/index.ts'

const FIX_PATH = (name: string): string => fileURLToPath(new URL('./fixtures/' + name, import.meta.url))
const FIX = (name: string): string => fs.readFileSync(FIX_PATH(name), 'utf8')
const FIX_BIN = (name: string): Uint8Array => new Uint8Array(fs.readFileSync(FIX_PATH(name)))
const P = A12_BASELINE_PROFILE
const goblin = parseMobScript(FIX('goblin.mob.txt'), 'monster/goblin/goblin.mob')
const botticelli = parseMobScript(FIX('botticelli.mob.txt'), 'monster/act8/botticelli/botticelli.mob')
const gunnerChr = parseChrScript(FIX('gunner.chr.txt'), 'character/gunner/gunner.chr')
const atfighterChr = parseChrScript(FIX('atfighter.chr.txt'), 'character/fighter/atfighter.chr')

test('t48 attackSpeedScale（t102 更新）：goblin[attack speed]=400 → scale 0.4；默认 divide → 550/1300、冷却 3750；legacy opt-in 才 220/520/1387.5', () => {
  const prog = resolveMonsterProgression(P, goblin)
  assert.equal(prog.attackSpeedScale, 0.4)
  assert.equal(prog.attackSpeedSource, 'mob')
  const attackState = { state: 'attack' as const, stateMs: 0, hitstunMs: 320, aiCooldownMs: 0, x: 550, y: 300, z: 0, facingLeft: true, attackDidHit: false }
  const early = decideMonsterAction({ profile: P, mob: goblin, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 220, rng: () => 0.5 })
  assert.equal(early.attack?.hitPoint, false, 't102 默认 divide：220ms 未到 550ms')
  assert.equal(early.attack?.windupMs, 550)
  assert.equal(early.attack?.totalMs, 1300)
  assert.equal(early.attackSpeedScalePolicy, 'divide')
  assert.equal(early.attackSpeedScaleApplied, true)
  assert.ok(early.warnings.some((w) => w.includes('t102') && w.includes('divide')), 'divide 告警（PVF 语义依据、EXE 消费点待证）')
  assert.ok(early.fallbackUsed.includes('ext:monster.attackSpeed.scalePolicy'), '策略键登记')
  const hit = decideMonsterAction({ profile: P, mob: goblin, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 550, rng: () => 0.5 })
  assert.equal(hit.attack?.hitPoint, true)
  assert.equal(hit.attackSpeedScale, 0.4, 'scale 诊断值保留')
  assert.equal(hit.attackSpeedSource, 'mob')
  const end = decideMonsterAction({ profile: P, mob: goblin, state: { ...attackState, stateMs: 1270, attackDidHit: true }, target: { x: 500, y: 300, z: 0 }, dtMs: 30, rng: () => 0.5 })
  assert.equal(end.nextState, 'stay')
  assert.equal(end.nextAiCooldownMs, 1500 / 0.4, 't102：冷却 = attackDelay/scale = 3750（不乘 jitter）')

  // legacy 显式 opt-in：旧 Web 不缩放基线 → 220/520，冷却 1500×0.925
  const pL = structuredClone(P)
  ;(pL.monster as any).attackSpeed.scalePolicy = 'legacy'
  const lEarly = decideMonsterAction({ profile: pL, mob: goblin, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 220, rng: () => 0.5 })
  assert.equal(lEarly.attack?.hitPoint, true, 'legacy：220ms 已到命中时点')
  assert.equal(lEarly.attackSpeedScalePolicy, 'legacy')
  assert.equal(lEarly.attackSpeedScaleApplied, false)
  const lEnd = decideMonsterAction({ profile: pL, mob: goblin, state: { ...attackState, stateMs: 490, attackDidHit: true }, target: { x: 500, y: 300, z: 0 }, dtMs: 30, rng: () => 0.5 })
  assert.equal(lEnd.nextState, 'stay')
  assert.ok(Math.abs(lEnd.nextAiCooldownMs - 1500 * (0.75 + 0.5 * 0.35)) < 1e-9, 'legacy 冷却 1500×0.925')

  // divide 显式（默认同义）：÷scale → 550/1300
  const pD = structuredClone(P)
  ;(pD.monster as any).attackSpeed.scalePolicy = 'divide'
  const dEarly = decideMonsterAction({ profile: pD, mob: goblin, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 220, rng: () => 0.5 })
  assert.equal(dEarly.attack?.hitPoint, false)
  assert.equal(dEarly.attack?.windupMs, 550)
  assert.equal(dEarly.attack?.totalMs, 1300)
  assert.equal(dEarly.attackSpeedScalePolicy, 'divide')
  assert.equal(dEarly.attackSpeedScaleApplied, true)
  const dHit = decideMonsterAction({ profile: pD, mob: goblin, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 550, rng: () => 0.5 })
  assert.equal(dHit.attack?.hitPoint, true)
  const dEnd = decideMonsterAction({ profile: pD, mob: goblin, state: { ...attackState, stateMs: 1270, attackDidHit: true }, target: { x: 500, y: 300, z: 0 }, dtMs: 30, rng: () => 0.5 })
  assert.equal(dEnd.nextState, 'stay')
  assert.equal(dEnd.nextAiCooldownMs, 1500 / 0.4, 'divide：冷却 3750（不乘 jitter）')
})

test('t48 attackSpeedScale（t102 更新）：botticelli[attack speed]=1000 → scale 1，基础 220/520；改 profile permilleBase=500（scale 2）→ 默认 divide 110/260；legacy opt-in 才 220/520', () => {
  assert.equal(botticelli.attackSpeed, 1000)
  assert.equal(resolveMonsterProgression(P, botticelli).attackSpeedScale, 1)
  const attackState = { state: 'attack' as const, stateMs: 0, hitstunMs: 320, aiCooldownMs: 0, x: 600, y: 300, z: 0, facingLeft: true, attackDidHit: false }
  const base = decideMonsterAction({ profile: P, mob: botticelli, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 220, rng: () => 0.5 })
  assert.equal(base.attack?.windupMs, 220)
  assert.equal(base.attack?.totalMs, 520)
  assert.equal(base.attack?.hitPoint, true)
  const p2 = structuredClone(P)
  ;(p2.monster as any).attackSpeed.permilleBase = { status: 'verified', value: 500, source: 'unit-test' }
  const fast = decideMonsterAction({ profile: p2, mob: botticelli, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 110, rng: () => 0.5 })
  assert.equal(fast.attackSpeedScale, 2, 'scale 诊断值仍 2')
  assert.equal(fast.attack?.windupMs, 110, 't102 默认 divide：220/2=110')
  assert.equal(fast.attack?.totalMs, 260, '260=520/2')
  assert.equal(fast.attack?.hitPoint, true, 'divide：110ms 已到 110ms 命中时点')
  const p3 = structuredClone(p2)
  ;(p3.monster as any).attackSpeed.scalePolicy = 'legacy'
  const fastLeg = decideMonsterAction({ profile: p3, mob: botticelli, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 110, rng: () => 0.5 })
  assert.equal(fastLeg.attack?.windupMs, 220, 'legacy：不缩放')
  assert.equal(fastLeg.attack?.totalMs, 520)
  assert.equal(fastLeg.attack?.hitPoint, false, 'legacy：110ms 未到 220ms')
})

test('t48 attackSpeedScale：缺/非法 .mob [attack speed] → 回退 ext:monster.attackSpeed.missingPermille=1000（scale 1）、provisional 告警、不静默', () => {
  for (const bad of [undefined, 0, -100, Number.NaN]) {
    const mob = { ...goblin, attackSpeed: bad as number | undefined }
    const prog = resolveMonsterProgression(P, mob)
    assert.equal(prog.attackSpeedScale, 1)
    assert.equal(prog.attackSpeedSource, 'fallback')
    assert.ok(prog.fallbackUsed.includes('ext:monster.attackSpeed.missingPermille'))
    assert.ok(prog.warnings.some((w) => w.includes('attack speed') && w.includes('回退')))
    assert.equal(prog.provisional, true)
    const fb = PROVISIONAL_FALLBACKS['ext:monster.attackSpeed.missingPermille']
    assert.equal(fb.value, 1000)
    assert.ok(fb.source.length > 0 && fb.note.length > 0)
  }
})

test('t48 reach 提取：真实 .ani 0x0F 帧框 → aniAttackReachPx（剑士 attack3=152（帧2 147 / 帧3 152 取最大）、枪手 attack1=52、botticelli bodyattack=120）；无帧框 undefined', () => {
  const sw3 = parseAniScript('character/swordman/animation/attack3.ani', FIX_BIN('swordman-attack3.ani.bin'))
  assert.equal(sw3.ani.frames.length, 9)
  assert.equal(sw3.ani.totalMs, 550)
  // 真实 attack3.ani 帧2 x=-32,w=179 → max(32,147)=147；帧3 x=15,w=137 → max(15,152)=152；跨帧取最大 → 152
  assert.equal(aniAttackReachPx(sw3.ani), 152)
  assert.equal(attackReachFromAni(sw3.ani), 152)
  assert.equal(sw3.summary.maxAttackReachPx, 152)
  assert.equal(attackBoxesFromAni(sw3.ani).length, 2)
  assert.equal(attackBoxesFromAni(sw3.ani)[0].x, -32)
  assert.equal(attackBoxesFromAni(sw3.ani)[1].x, 15)

  const gu1 = parseAniScript('character/gunner/animation/attack1.ani', FIX_BIN('gunner-attack1.ani.bin'))
  assert.equal(aniAttackReachPx(gu1.ani), 52, '帧1 x=-5,w=57 → max(5,52)=52；帧2 x=-7,w=50 → 43')
  const botAtk = parseAniScript('monster/act8/botticelli/animation/bodyattack.ani', FIX_BIN('botticelli-bodyattack.ani.bin'))
  assert.equal(aniAttackReachPx(botAtk.ani), 120, '帧2 x=-15,w=135 → max(15,120)=120')

  assert.equal(aniAttackReachPx(null), undefined)
  assert.equal(aniAttackReachPx(undefined), undefined)
  assert.equal(aniAttackReachPx({ path: 'x', images: [], loop: false, shadow: false, frames: [], totalMs: 0 }), undefined)
})

test('t61/A-04 reach 提取：.atk hitInfo.values 由 atkHitInfoReachCandidate 仅作诊断提取；resolveMonsterReach 链按 ani → profile → 72/180（hit info 不改变 reach）', () => {
  const atk = parseAtkScript(FIX('thief-cutandgrabbackhit.atk.txt'), 'character/thief/attackinfo/cutandgrabbackhit.atk')
  assert.deepEqual(atk.hitInfo?.values, [50, 1])
  // 诊断提取函数仍可用（仅观测，不决定攻击距离；t61/A-04 起 @deprecated）
  assert.equal(atkHitInfoReachCandidate(atk.hitInfo?.values), 50)
  assert.equal(atkHitInfoReachCandidate([-1, 2.5]), 2.5)
  assert.equal(atkHitInfoReachCandidate([-1, -1]), undefined)
  assert.equal(atkHitInfoReachCandidate(undefined), undefined)
  // swordman attack1 无 [hit info]
  const a1 = parseAtkScript(FIX('swordman-attack1.atk.txt'), 'character/swordman/attackinfo/attack1.atk')
  assert.equal(atkHitInfoReachCandidate(a1.hitInfo?.values), undefined)

  const byAni = resolveMonsterReach(P, goblin, { isRanged: false, aniAttackReachPx: 147, atkHitInfoValues: [50, 1] })
  assert.equal(byAni.reachPx, 147)
  assert.equal(byAni.source, 'ani.attackBoxes')
  // 无 .ani 框：t61/A-04 起 hit info 不再作为 reach 候选 → profile 缺 → 回退 melee 72；并给 hit info 仅诊断告警
  const byAtk = resolveMonsterReach(P, goblin, { isRanged: false, atkHitInfoValues: atk.hitInfo?.values })
  assert.equal(byAtk.reachPx, 72)
  assert.equal(byAtk.source, 'fallback')
  assert.notEqual(byAtk.source, 'atk.hitInfo.unconfirmed')
  assert.ok(byAtk.fallbackUsed.includes('monster.reachPx.melee'))
  assert.ok(byAtk.warnings.some((w) => w.includes('忽略') && w.includes('hit info') && w.includes('A-04')))
  assert.equal(byAtk.fallbackUsed.includes('atk.hitInfo.unconfirmed'), false)
  const fb = resolveMonsterReach(P, goblin, { isRanged: false })
  assert.equal(fb.reachPx, 72)
  assert.equal(fb.source, 'fallback')
  // hitInfo [a,b] 不改变 reachPx：与不传 hit info 一致
  assert.equal(byAtk.reachPx, fb.reachPx)
  assert.equal(byAtk.source, fb.source)
  // 远程同样回退 180，不受 hit info 影响
  const rangedHit = resolveMonsterReach(P, { ...goblin, isRanged: true }, { atkHitInfoValues: [500, 999] })
  assert.equal(rangedHit.reachPx, 180)
  assert.equal(rangedHit.source, 'fallback')
})

test('t48 hurtbox：goblin .mob width=40/depth=10 → halfW=22（max 22 下限）、halfH=5（depth/2，provisional）、height=76；down → 28', () => {
  const dims = resolveMobHurtDims(P, goblin)
  assert.equal(dims.halfW, 22)
  assert.equal(dims.halfH, 5)
  assert.equal(dims.height, 76)
  assert.equal(dims.halfWSource, 'mob.width')
  assert.equal(dims.halfHSource, 'mob.depth')
  assert.equal(dims.heightSource, 'fallback')
  assert.equal(dims.provisional, true)
  assert.ok(dims.fallbackUsed.includes('ext:mob.hurt.depthAdopted'))
  assert.ok(dims.fallbackUsed.includes('ext:mob.hurt.heightDefault'))
  assert.ok(dims.warnings.some((w) => w.includes('depth') && w.includes('provisional')))
  const down = resolveMobHurtDims(P, goblin, { down: true })
  assert.equal(down.height, 28)
  assert.ok(down.fallbackUsed.includes('ext:mob.hurt.heightDown'))
  // useDepth=false 时不采用 depth，halfH 回退 16
  const noDepth = resolveMobHurtDims(P, goblin, { useDepth: false })
  assert.equal(noDepth.halfH, 16)
  assert.equal(noDepth.halfHSource, 'fallback')
  assert.ok(noDepth.fallbackUsed.includes('ext:mob.hurt.halfDepthDefault'))
})

test('t48 hurtbox：缺 .mob width/depth（botticelli）→ halfW=22、halfH=16、height=76 全回退并告警；floatingHeight 仅回传不参与尺寸', () => {
  const dims = resolveMobHurtDims(P, botticelli)
  assert.equal(dims.halfW, 22)
  assert.equal(dims.halfWSource, 'fallback')
  assert.equal(dims.halfH, 16)
  assert.equal(dims.halfHSource, 'fallback')
  assert.equal(dims.height, 76)
  for (const k of ['ext:mob.hurt.halfWidthDefault', 'ext:mob.hurt.halfDepthDefault', 'ext:mob.hurt.heightDefault']) {
    assert.ok(dims.fallbackUsed.includes(k), `回退应登记 ${k}`)
  }
  const withFloat = resolveMobHurtDims(P, { width: 40, depth: 10, floatingHeight: 80 })
  assert.equal(withFloat.floatingHeight, 80)
  assert.equal(withFloat.halfW, 22, 'floatingHeight 不改变受击盒尺寸')
  assert.equal(withFloat.halfH, 5)
  assert.equal(withFloat.height, 76)
})

test('t48 hurtbox：.ani 0x0E 帧框（damageBoxes）→ 候选尺寸；提供 aniDamageBoxes 时三轴优先（provisional）', () => {
  const botAtk = parseAniScript('x.ani', FIX_BIN('botticelli-bodyattack.ani.bin'))
  const aniDims = damageBoxHurtDimsFromAni(botAtk.ani)
  assert.ok(aniDims)
  assert.equal(aniDims!.halfW, 35, 'damageBox x=-22,w=57 → max(22,35)=35')
  assert.equal(aniDims!.halfH, 10, 'h=20 → halfH=10')
  assert.equal(aniDims!.height, 73, 'd=73 → height')
  const dims = resolveMobHurtDims(P, goblin, { aniDamageBoxes: aniDims })
  assert.equal(dims.halfWSource, 'ani.damageBoxes')
  assert.equal(dims.halfHSource, 'ani.damageBoxes')
  assert.equal(dims.heightSource, 'ani.damageBoxes')
  assert.equal(dims.halfW, 35)
  assert.equal(dims.halfH, 10)
  assert.equal(dims.height, 73)
  assert.ok(dims.fallbackUsed.includes('ext:mob.hurt.aniDamageBoxes'))
  assert.ok(dims.warnings.some((w) => w.includes('0x0E')))
  assert.equal(damageBoxHurtDimsFromAni(null), undefined)
})

test('t48 hurtbox：.chr width/depth 40/10 → 玩家 halfW=20、halfH=5、height=92；缺 chr 回退 22/16/92；hurtBoxAt 与 makeHurtBox 同式', () => {
  assert.equal(gunnerChr.width, 40)
  assert.equal(gunnerChr.depth, 10)
  assert.equal(atfighterChr.width, 40)
  assert.equal(atfighterChr.depth, 10)
  const dims = resolvePlayerHurtDims(P, gunnerChr)
  assert.equal(dims.halfW, 20)
  assert.equal(dims.halfWSource, 'chr.width')
  assert.equal(dims.halfH, 5)
  assert.equal(dims.halfHSource, 'chr.depth')
  assert.equal(dims.height, 92)
  assert.equal(dims.heightSource, 'fallback')
  assert.ok(dims.fallbackUsed.includes('ext:player.hurt.depthAdopted'))
  assert.ok(dims.fallbackUsed.includes('ext:player.hurt.heightDefault'))
  const noChr = resolvePlayerHurtDims(P, null)
  assert.equal(noChr.halfW, 22)
  assert.equal(noChr.halfH, 16)
  assert.equal(noChr.height, 92)
  assert.ok(noChr.fallbackUsed.includes('ext:player.hurt.halfWidthDefault'))
  assert.ok(noChr.fallbackUsed.includes('ext:player.hurt.halfDepthDefault'))
  // 更宽 .chr：width=100 → halfW 50；depth=40 → halfH 20
  const wide = resolvePlayerHurtDims(P, { width: 100, depth: 40 })
  assert.equal(wide.halfW, 50)
  assert.equal(wide.halfH, 20)
  // hurtBoxAt 与 physicsProfile.makeHurtBox 同式
  const box = hurtBoxAt(520, 410, 0, { halfW: 22, halfH: 16, height: 76 })
  assert.deepEqual(box, { x: 498, y: 394, z: 0, w: 44, h: 32, d: 76 })
})

test('t48 .map [monster]：真实 b801.map → 行字段（mobId/relativeLevel/levelParam/x,y,z/tags/isFixed/role）与 spawnIndex=0..N-1', () => {
  const sec = parseMapMonsterSection(FIX('map-b801.map.txt'))
  assert.ok(sec.rows.length >= 5)
  assert.equal(sec.invalidLines.length, 0)
  assert.equal(sec.dataLineCount, sec.rows.length)
  sec.rows.forEach((r, i) => assert.equal(r.spawnIndex, i))
  const boss = sec.rows.find((r) => r.isBoss)
  assert.ok(boss, 'b801 应有 [boss] 行')
  assert.equal(boss!.role, 3)
  assert.equal(boss!.mobId, 5004)
  assert.equal(boss!.x, 775)
  assert.equal(boss!.y, 254)
  assert.equal(boss!.relativeLevel, true)
  assert.equal(boss!.levelParam, 0)
  assert.ok(boss!.isFixed)
  assert.ok(boss!.tags.includes('fixed') && boss!.tags.includes('boss'))
  const normal = sec.rows.find((r) => !r.isBoss && r.isNormal)
  assert.ok(normal)
  assert.equal(normal!.role, 0)
  assert.ok(normal!.isFixed && normal!.isNormal && !normal!.isRatio)
})

test('t48 .map [monster]：真实 sample/mapsample.map（含说明/标记无效行）→ Java 同口径：数据行 34、有效 6、无效 28 仍占 spawnIndex', () => {
  const sec = parseMapMonsterSection(FIX('map-mapsample.map.txt'))
  assert.equal(sec.dataLineCount, 34, 'Java monsterLine 到 34（含 28 个无效行占号）')
  assert.equal(sec.rows.length, 6)
  assert.equal(sec.invalidLines.length, 28)
  // 有效行分散在无效行之间 → spawnIndex 不连续
  assert.deepEqual(sec.rows.map((r) => r.spawnIndex), [0, 1, 2, 3, 5, 6])
  // 无效行仍占号：第一个无效行 spawnIndex=4
  assert.equal(sec.invalidLines[0].spawnIndex, 4)
  assert.ok(sec.rows.every((r) => r.mobId > 0))
  const anyChampion = sec.rows.find((r) => r.isChampion)
  assert.ok(anyChampion, 'mapsample 含 [champion] 行')
  assert.equal(anyChampion!.role, 1)
  const anyBoss = sec.rows.find((r) => r.isBoss)
  assert.ok(anyBoss, 'mapsample 含 [boss] 行')
  assert.equal(anyBoss!.role, 3)
})

test('t48 .map [monster]：解析边界与 Java 对齐（mobId=0 有效；<0/>65535/非整数/少于 5 列无效；[super champion] 优先于 [champion]）', () => {
  const ok0 = parseMapMonsterDataLine('0 1 0 775 254 0 1 1 `[fixed]` `[normal]`', 7)
  assert.ok(ok0)
  assert.equal(ok0!.mobId, 0)
  assert.equal(ok0!.spawnIndex, 7)
  assert.equal(parseMapMonsterDataLine('-1 1 0 775 254 0 1 1 `[fixed]`', 0), null)
  assert.equal(parseMapMonsterDataLine('65536 1 0 775 254 0 1 1', 0), null)
  assert.equal(parseMapMonsterDataLine('5000 1 0 775 254', 0)!.mobId, 5000, '恰好 5 列有效（Java p.length>=5）')
  assert.equal(parseMapMonsterDataLine('5000 1 0 775', 0), null)
  assert.equal(parseMapMonsterDataLine('abc 1 0 775 254', 0), null)
  const sup = parseMapMonsterDataLine('5000 1 0 100 200 0 1 1 `[super champion]` `[fixed]`', 0)
  assert.ok(sup)
  assert.equal(sup!.role, 2)
  assert.equal(sup!.isSuperChampion, true)
  assert.equal(sup!.isBoss, false)
  const both = parseMapMonsterDataLine('5000 1 0 100 200 0 1 1 `[champion]` `[boss]`', 0)
  assert.equal(both!.role, 3, 'boss 优先')
  const ratioChamp = parseMapMonsterDataLine('5000 0 15 100 200 0 1 1 `[ratio]` `[champion]`', 0)
  assert.equal(ratioChamp!.role, 1)
  assert.equal(ratioChamp!.isRatio, true)
  assert.equal(ratioChamp!.relativeLevel, false)
  assert.equal(ratioChamp!.levelParam, 15)
})
