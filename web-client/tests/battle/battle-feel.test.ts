// t49 战斗体验（引擎侧）单测：
//   1) 玩家攻速/施放缩放、.ani 动作基时长（排除哨兵帧）、普攻/冲刺/跳跃时序、技能读条（.skl [casting time]）；
//   2) 怪物攻击盒单侧朝向、玩家受击反馈（硬直/击退）；
//   3) 真实 .ani/.chr 夹具驱动的 hurtbox 尺寸、以及 t48 数据链消费；
//   4) 源码锚点（接线未回退：不得再出现旧写死时长/对称攻击盒/固定 hurtbox）。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  ANI_HOLD_FRAME_SENTINEL_MS,
  BASIC_ATTACK_FALLBACK_MS,
  MOTION_ATTACK_FALLBACKS,
  PLAYER_SPEED_PERMILLE_BASE,
  aniActionDurationMs,
  mobAttackBoxAt,
  resolveBasicAttackTiming,
  resolveMotionAttackHit,
  resolvePlayerHurtFeedback,
  resolvePlayerSpeedScale,
  resolveSkillActionTiming,
  scaledDurationMs,
  scaledStepMs,
  skillCastingBaseMs,
} from '../../src/data/battleTiming.ts'
import {
  A12_BASELINE_PROFILE,
  aniAttackReachPx,
  damageBoxHurtDimsFromAni,
  hurtBoxAt,
  parseAniScript,
  parseAtkScript,
  parseChrScript,
  parseMobScript,
  resolveMobHurtDims,
  resolvePlayerHurtDims,
} from '../../src/data-pvf/index.ts'

const FIX_PATH = (name: string): string => fileURLToPath(new URL('../data-pvf/fixtures/' + name, import.meta.url))
const FIX = (name: string): string => fs.readFileSync(FIX_PATH(name), 'utf8')
const FIX_BIN = (name: string): Uint8Array => new Uint8Array(fs.readFileSync(FIX_PATH(name)))
const SRC = (rel: string): string => fs.readFileSync(fileURLToPath(new URL('../../' + rel, import.meta.url)), 'utf8')
const P = A12_BASELINE_PROFILE

const swAttack3Ani = parseAniScript('character/swordman/animation/attack3.ani', FIX_BIN('swordman-attack3.ani.bin')).ani
const gunAttack1Ani = parseAniScript('character/gunner/animation/attack1.ani', FIX_BIN('gunner-attack1.ani.bin')).ani
const botAtkAni = parseAniScript('monster/act8/botticelli/animation/bodyattack.ani', FIX_BIN('botticelli-bodyattack.ani.bin')).ani

test('T49-SPEED：攻速/施放千分比 → scale（950→0.95）；缺失/非法 → 1000（scale=1）并告警且不回退 A12 常数', () => {
  assert.equal(PLAYER_SPEED_PERMILLE_BASE, 1000)
  const a = resolvePlayerSpeedScale(950, 'attack')
  assert.equal(a.permille, 950)
  assert.ok(Math.abs(a.scale - 0.95) < 1e-12)
  assert.equal(a.fellBack, false)
  // t52（BF-R1-06）：有效攻速被消费时也输出规则本身为 provisional 的告警（失效路径之外 → 引擎 warnOnce 每方向一次）。
  assert.equal(a.warnings.length, 1)
  assert.match(a.warnings[0], /provisional/)
  assert.ok(a.warnings[0].includes('attack speed'))
  const c = resolvePlayerSpeedScale(800, 'cast')
  assert.ok(Math.abs(c.scale - 0.8) < 1e-12)
  assert.equal(c.warnings.length, 1)
  assert.ok(c.warnings[0].includes('cast speed'))
  for (const bad of [undefined, null, 0, -1, Number.NaN]) {
    const r = resolvePlayerSpeedScale(bad as number | null | undefined, 'attack')
    assert.equal(r.scale, 1)
    assert.equal(r.fellBack, true)
    assert.equal(r.permille, 1000)
    assert.equal(r.warnings.length, 1)
    assert.match(r.warnings[0], /provisional/)
  }
})

test('T49-ANI-DURATION：`.ani` 基时长 = 帧 delay 累加，排除 ≥5000ms 哨兵帧；全哨兵/空 → undefined', () => {
  assert.equal(ANI_HOLD_FRAME_SENTINEL_MS, 5000)
  // 剑士 attack3：真实 9 帧 550ms（无哨兵）
  assert.deepEqual(aniActionDurationMs(swAttack3Ani), { durationMs: 550, sentinelMs: 0, rawTotalMs: 550 })
  // 枪手 attack1：真实 3 帧 delay=100,100,10000 → 非哨兵 200，哨兵 10000（旧 totalMs=10200 会得到荒谬时长）
  const g = aniActionDurationMs(gunAttack1Ani)
  assert.equal(g?.durationMs, 200)
  assert.equal(g?.sentinelMs, 10000)
  assert.equal(g?.rawTotalMs, 10200)
  // 手工全哨兵 / 空帧
  const sentinelOnly = { path: 'x.ani', images: [], loop: false, shadow: true, frames: [{ delayMs: 10000, imageIndex: 0, spriteIndex: 0, posX: 0, posY: 0, attackBoxes: [], damageBoxes: [] }], totalMs: 10000 }
  assert.equal(aniActionDurationMs(sentinelOnly as any), undefined)
  assert.equal(aniActionDurationMs(null), undefined)
  assert.equal(aniActionDurationMs({ ...sentinelOnly, frames: [] } as any), undefined)
})

test('T49-TIMING：普攻动作基时长（.ani）÷ 攻速 scale；未就绪回退旧值（240/310/320）并告警', () => {
  // 剑士 attack3：.ani 550ms，攻击速度 950 → 墙钟 round(550/0.95)=579ms；baseMs 仍是 550（phaseMs 缩放时钟累加到 baseMs）
  const t = resolveBasicAttackTiming({ motion: 'attack3', ani: swAttack3Ani, attackSpeed: 950, isGunner: false })
  assert.equal(t.baseMs, 550)
  assert.equal(t.attackScale, 0.95)
  assert.equal(t.durationMs, Math.round(550 / 0.95))
  assert.equal(t.baseSource, 'ani')
  assert.equal(t.fellBack, false)
  assert.equal(t.sentinelMs, 0)
  // 枪手 attack1：.ani 非哨兵 200ms（哨兵 10000 排除）
  const g = resolveBasicAttackTiming({ motion: 'attack1', ani: gunAttack1Ani, attackSpeed: 1000, isGunner: true, weaponKey: 'hcan' })
  assert.equal(g.baseMs, 200)
  assert.equal(g.sentinelMs, 10000)
  assert.equal(g.durationMs, 200)
  // `.ani` 未就绪：回退 web 旧值（剑士 240；枪手手炮 attack1shootdown 310），并告警 provisional
  const f1 = resolveBasicAttackTiming({ motion: 'attack1', ani: null, attackSpeed: 1000, isGunner: false })
  assert.equal(f1.baseMs, 240)
  assert.equal(f1.baseSource, 'fallback')
  assert.equal(f1.fellBack, true)
  assert.ok(f1.warnings.some((w) => /provisional/.test(w)))
  const f2 = resolveBasicAttackTiming({ motion: 'attack1shootdown', ani: undefined, attackSpeed: 1000, isGunner: true, weaponKey: 'hcan' })
  assert.equal(f2.baseMs, BASIC_ATTACK_FALLBACK_MS.gunner_hcan_attack3)
  assert.equal(f2.baseMs, 310)
  const f3 = resolveBasicAttackTiming({ motion: 'dashattack', ani: null, attackSpeed: 1000, isGunner: false })
  assert.equal(f3.baseMs, 320)
  // 攻速缺失：告警且 scale=1（不改变时长）
  const m = resolveBasicAttackTiming({ motion: 'attack1', ani: null, attackSpeed: undefined, isGunner: false })
  assert.equal(m.attackScale, 1)
  assert.ok(m.warnings.some((w) => /attack speed/.test(w)))
})

test('T49-CLOCK：scaledStepMs / scaledDurationMs（phaseMs/pMotionMs 同步缩放的统一口径）', () => {
  // 每 tick 15.83ms × 0.95：20 tick ≈ 300.8 缩放 ms → 墙钟 ≈316.6ms；基时长 300 需 300/0.95≈315.8ms
  assert.ok(Math.abs(scaledStepMs(1000 / 60, 0.95) - (1000 / 60) * 0.95) < 1e-12)
  assert.equal(scaledStepMs(16, 0), 16, '非法 scale 按 1')
  assert.equal(scaledDurationMs(300, 0.95), Math.round(300 / 0.95))
  assert.equal(scaledDurationMs(0, 0.95), 1, '下限 1ms')
  assert.equal(scaledDurationMs(300, Number.NaN), 300)
})

test('T49-SKILL：.skl [casting time] 取值语义同 resolveSkillSeriesValue；读条按 castSpeed ÷ scale，动作按 attackSpeed', () => {
  assert.equal(skillCastingBaseMs([600], 1, 20), 600)
  assert.equal(skillCastingBaseMs([600, 1000], 1, 5), 600)
  assert.equal(skillCastingBaseMs([600, 1000], 5, 5), 1000)
  assert.equal(skillCastingBaseMs([600, 1000], 3, 5), 800, '2 值按 (level-1)/(maxLevel-1) 线性插值')
  assert.equal(skillCastingBaseMs([100, 200, 300], 2, 3), 200, '每级数组直接下标')
  assert.equal(skillCastingBaseMs(undefined, 1), undefined)
  assert.equal(skillCastingBaseMs([], 1), undefined)
  // 有读条：600ms ÷ cast 0.8 = 750ms；actionScale 用 castScale
  const r = resolveSkillActionTiming({ castingTimeMs: [600], level: 1, maxLevel: 20, attackSpeed: 950, castSpeed: 800 })
  assert.equal(r.castSource, 'skl')
  assert.equal(r.castMs, 750)
  assert.ok(Math.abs(r.castScale - 0.8) < 1e-12)
  assert.ok(Math.abs(r.actionScale - 0.8) < 1e-12)
  // 无读条：动作时钟用 attackSpeed（0.95）
  const n = resolveSkillActionTiming({ castingTimeMs: undefined, level: 1, attackSpeed: 950, castSpeed: 800 })
  assert.equal(n.castSource, 'none')
  assert.equal(n.castMs, 0)
  assert.ok(Math.abs(n.actionScale - 0.95) < 1e-12)
  // t52（BF-R1-06）：有效 attackSpeed + castSpeed 各输出 1 条规则告警（provisional）
  assert.equal(n.warnings.length, 2)
  assert.ok(n.warnings.some((w) => /attack speed/.test(w)))
  assert.ok(n.warnings.some((w) => /cast speed/.test(w)))
})

test('T49-MOTION-HIT：冲刺/跳跃普攻 `.atk` 命中参数（真实 fixture + 显式回退表）', () => {
  // 真实剑士 attack1.atk（fixture）验证 PVF 字段解析形态（dashattack/jumpattack 走同一 parseAtkScript 数据路径）
  const a1 = parseAtkScript(FIX('swordman-attack1.atk.txt'), 'character/swordman/attackinfo/attack1.atk')
  assert.equal(a1.damageReaction, 'damage')
  assert.equal(typeof a1.liftUp, 'number')
  assert.equal(typeof a1.pushAside, 'number')
  // 回退表与 profile lineA.attackFallbacks 的剑士 attack1 一致（同一实测来源）
  assert.equal(resolveMotionAttackHit({ motion: 'dashattack', isGunner: false, atkPath: '', atk: a1 }).source, 'atk')
  // 回退表：剑士/枪手 dashattack、jumpattack 实测值
  const fb = (motion: 'dashattack' | 'jumpattack', isGunner: boolean) =>
    resolveMotionAttackHit({ motion, isGunner, atkPath: '', atk: null })
  const sd = fb('dashattack', false)
  assert.equal(sd.source, 'fallback')
  assert.deepEqual({ r: sd.reaction, l: sd.liftUpPxPerSec, b: sd.damageBonus, p: sd.pushAside }, { r: 'damage', l: 30, b: 40, p: 30 })
  const gd = fb('dashattack', true)
  assert.deepEqual({ r: gd.reaction, l: gd.liftUpPxPerSec, b: gd.damageBonus, p: gd.pushAside }, { r: 'down', l: 150, b: 0, p: 100 })
  const sj = fb('jumpattack', false)
  assert.deepEqual({ r: sj.reaction, l: sj.liftUpPxPerSec, b: sj.damageBonus, p: sj.pushAside }, { r: 'down', l: 180, b: 10, p: 270 })
  const gj = fb('jumpattack', true)
  assert.deepEqual({ r: gj.reaction, l: gj.liftUpPxPerSec, b: gj.damageBonus, p: gj.pushAside }, { r: 'down', l: 0, b: 10, p: 100 })
  assert.equal(MOTION_ATTACK_FALLBACKS.dashattack.swordman.damageBonus, 40)
  assert.ok(sd.warnings.some((w) => /provisional/.test(w)))
  // `.atk` 就绪：以 PVF 为准（反应归一 + liftUp/bonus/push）
  const atk = resolveMotionAttackHit({
    motion: 'dashattack',
    isGunner: false,
    atkPath: 'character/swordman/attackinfo/dashattack.atk',
    atk: { damageReaction: 'damage', liftUp: 30, damageBonus: 40, pushAside: 30 },
  })
  assert.equal(atk.source, 'atk')
  assert.equal(atk.reaction, 'damage')
  assert.equal(atk.liftUpPxPerSec, 30)
  assert.equal(atk.warnings.length, 0)
  // 缺失 damageBonus → 0
  const noBonus = resolveMotionAttackHit({
    motion: 'dashattack',
    isGunner: true,
    atkPath: 'character/gunner/attackinfo/dashattack.atk',
    atk: { damageReaction: 'down', liftUp: 150, pushAside: 100 },
  })
  assert.equal(noBonus.damageBonus, 0)
  assert.equal(noBonus.reaction, 'down')
})

test('T49-ANI-FRAMES：真实 .ani 0x0F 帧框驱动帧级判定（剑士 attack3 帧 2/3、botticelli bodyattack 帧 2）', () => {
  assert.equal(aniAttackReachPx(swAttack3Ani), 152)
  const sw = swAttack3Ani.frames
  assert.ok(sw[2].attackBoxes.length > 0, '帧2 有框')
  assert.ok(sw[3].attackBoxes.length > 0, '帧3 有框')
  assert.equal(sw[0].attackBoxes.length, 0, '帧0 无框 → 不命中')
  // 累计 delay 帧窗：帧2 = 前 2 帧 50+50=100ms 起
  const t2 = sw[0].delayMs + sw[1].delayMs
  assert.equal(t2, 100)
  // botticelli bodyattack 帧2 框 → 120
  assert.equal(aniAttackReachPx(botAtkAni), 120)
})

test('T49-MOB-ATTACK-BOX：mobAttackBoxAt 单侧朝向（面左 x-reach / 面右 x 起，w=reach；不再左右对称）', () => {
  const right = mobAttackBoxAt({ x: 100, y: 200, z: 0, facingLeft: false, reach: 60, halfDepth: 16, height: 76 })
  assert.deepEqual(right, { x: 100, y: 184, z: 0, w: 60, h: 32, d: 76 })
  const left = mobAttackBoxAt({ x: 100, y: 200, z: 5, facingLeft: true, reach: 60, halfDepth: 16, height: 76 })
  assert.deepEqual(left, { x: 40, y: 184, z: 5, w: 60, h: 32, d: 76 })
  // 非整数四舍五入 + 最小 1
  const r = mobAttackBoxAt({ x: 100.4, y: 199.6, z: 0, facingLeft: true, reach: 0.4, halfDepth: 0.3, height: 0 })
  assert.deepEqual(r, { x: 99, y: 199, z: 0, w: 1, h: 2, d: 1 })
  // 单侧：背对玩家时攻击盒不覆盖身后（旧对称实现会覆盖）
  const behind = { x: 170, y: 180, z: 0, w: 20, h: 20, d: 92 }
  assert.equal(boxesIntersect(left, behind), false)
  const ahead = { x: 50, y: 180, z: 0, w: 20, h: 20, d: 92 }
  assert.equal(boxesIntersect(left, ahead), true)
})

function boxesIntersect(a: { x: number; y: number; z: number; w: number; h: number; d: number }, b: { x: number; y: number; z: number; w: number; h: number; d: number }): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y && a.z < b.z + b.d && a.z + a.d > b.z
}

test('T49-HURT-FEEDBACK：玩家受击硬直 + 击退（初速 400 px/s、accel=trunc(1000×400/199)=2010）', () => {
  const fb = resolvePlayerHurtFeedback({ damage: 30, hitstunMs: 199, knockbackPxPerSec: 400 }, { knockbackDecelPerMs: 1000 })
  assert.equal(fb.hitstunMs, 199)
  assert.equal(fb.knockbackMs, 199)
  assert.equal(fb.knockbackAccel, 2010)
  assert.equal(fb.provisional, true)
  assert.ok(fb.warnings.some((w) => /provisional/.test(w)))
  // clamp / 边界
  assert.equal(resolvePlayerHurtFeedback({ damage: 1, hitstunMs: -5, knockbackPxPerSec: 400 }).hitstunMs, 0)
  assert.equal(resolvePlayerHurtFeedback({ damage: 1, hitstunMs: 5000, knockbackPxPerSec: 400 }).hitstunMs, 2000)
  assert.equal(resolvePlayerHurtFeedback({ damage: 1, hitstunMs: 100, knockbackPxPerSec: 0 }).knockbackAccel, 0)
  assert.equal(resolvePlayerHurtFeedback({ damage: 1, hitstunMs: 100, knockbackPxPerSec: 0 }).knockbackMs, 0)
})

test('T49-HURT-DIMS：真实 .mob/.chr 尺寸与 `.ani` 0x0E → hurtbox（goblin 22/5/76；枪手 20/5/92；down 28）', () => {
  const goblin = parseMobScript(FIX('goblin.mob.txt'), 'monster/goblin/goblin.mob')
  const gd = resolveMobHurtDims(P, { width: goblin.width, depth: goblin.depth, floatingHeight: goblin.floatingHeight }, { down: false })
  assert.equal(gd.halfW, 22)
  assert.equal(gd.halfH, 5, 'depth 10 → halfH 5（provisional）')
  assert.equal(gd.height, 76)
  assert.equal(gd.fallbackUsed.includes('ext:mob.hurt.depthAdopted'), true)
  const gbox = hurtBoxAt(100, 200, 0, gd)
  assert.deepEqual(gbox, { x: 78, y: 195, z: 0, w: 44, h: 10, d: 76 })
  // 倒地高度
  const gdown = resolveMobHurtDims(P, { width: goblin.width, depth: goblin.depth }, { down: true })
  assert.equal(gdown.height, 28)
  // botticelli：.mob width 缺失 → 回退 22/16；带 .ani 0x0E 帧框时 halfW=35 / halfH=10 / height=73
  const bot = parseMobScript(FIX('botticelli.mob.txt'), 'monster/act8/botticelli/botticelli.mob')
  const bd = resolveMobHurtDims(P, { width: bot.width, depth: bot.depth }, { down: false })
  assert.equal(bd.halfW, 22)
  assert.equal(bd.halfH, 16)
  const botAniDims = resolveMobHurtDims(P, { width: bot.width, depth: bot.depth }, { down: false, aniDamageBoxes: { halfW: 35, halfH: 10, height: 73 } })
  assert.equal(botAniDims.halfW, 35)
  assert.equal(botAniDims.halfH, 10)
  assert.equal(botAniDims.height, 73)
  assert.equal(botAniDims.fallbackUsed.includes('ext:mob.hurt.aniDamageBoxes'), true)
  // 玩家 .chr：gunner 40/10 → halfW 20 / halfH 5 / height 92
  const gunner = parseChrScript(FIX('gunner.chr.txt'), 'character/gunner/gunner.chr')
  const pd = resolvePlayerHurtDims(P, { width: gunner.width, depth: gunner.depth }, { down: false })
  assert.equal(pd.halfW, 20)
  assert.equal(pd.halfH, 5)
  assert.equal(pd.height, 92)
  const pbox = hurtBoxAt(300, 250, 0, pd)
  assert.deepEqual(pbox, { x: 280, y: 245, z: 0, w: 40, h: 10, d: 92 })
  // 缺失 .chr 尺寸回退 22/16/92
  const pf = resolvePlayerHurtDims(P, null, { down: false })
  assert.equal(pf.halfW, 22)
  assert.equal(pf.halfH, 16)
  assert.equal(pf.height, 92)
})

test('T52-HURT-0x0E（BF-R1-07）：真实 goblin Animation_Goblin2/Attack1.ani 的 0x0E → 运行时 hurtbox 42/5/66', () => {
  // 帧数据取自 A12 分析导出 analysis/pvf/ani.json → monster/goblin/animation_goblin2/attack1.ani
  // 5 帧 delay 80,80,80,80,200（totalMs 520）；0x0E damageBoxes：帧0-4 各 1-2 个（[x,y,z,w,h,d] 六元组）。
  const raw: Array<{ delayMs: number; damageBoxes: number[][] }> = [
    { delayMs: 80, damageBoxes: [[-9, -5, -1, 31, 10, 59]] },
    { delayMs: 80, damageBoxes: [[-9, -5, -1, 31, 10, 59], [20, -2, 24, 19, 6, 19]] },
    { delayMs: 80, damageBoxes: [[-9, -5, -1, 31, 10, 66], [-21, -2, 53, 15, 5, 29]] },
    { delayMs: 80, damageBoxes: [[-9, -5, -1, 31, 10, 59], [22, -4, 8, 20, 6, 34]] },
    { delayMs: 200, damageBoxes: [[-9, -5, -1, 39, 10, 59]] },
  ]
  const goblinAni = {
    path: 'monster/goblin/animation_goblin2/attack1.ani',
    images: [],
    loop: false,
    shadow: true,
    frames: raw.map((f, i) => ({
      imageIndex: 0,
      spriteIndex: i,
      posX: 0,
      posY: 0,
      delayMs: f.delayMs,
      attackBoxes: [] as any[],
      damageBoxes: f.damageBoxes.map(([x, y, z, w, h, d]) => ({ x, y, z, w, h, d })),
    })),
    totalMs: 520,
  } as any
  // damageBoxHurtDimsFromAni 跨帧取极值：halfW=max(|x|,|x+w|)=max(9,30,20,39,21,68,22,42,30)=42；halfH=max(h/2)=5；height=max(d)=66
  assert.deepEqual(damageBoxHurtDimsFromAni(goblinAni), { halfW:42, halfH:5, height:66 })
  const goblin = parseMobScript(FIX('goblin.mob.txt'), 'monster/goblin/goblin.mob')
  const withDmg = resolveMobHurtDims(P, { width: goblin.width, depth: goblin.depth, floatingHeight: goblin.floatingHeight }, { down: false, aniDamageBoxes: damageBoxHurtDimsFromAni(goblinAni) })
  assert.equal(withDmg.halfW, 42, '0x0E 帧框优先 → halfW 42（无 0x0E 时为 22）')
  assert.equal(withDmg.halfH, 5)
  assert.equal(withDmg.height, 66, '0x0E 帧框 height 66（无 0x0E 时为 76）')
  assert.equal(withDmg.fallbackUsed.includes('ext:mob.hurt.aniDamageBoxes'), true)
  assert.equal(withDmg.halfWSource, 'ani.damageBoxes')
  assert.equal(withDmg.heightSource, 'ani.damageBoxes')
  // 运行时路径：mobHurtBox 对已缓存 anis.attack 传 aniDamageBoxes（见 dungeonEngine.mobHurtDimsOf）；倒地不传（高度 28）
  const downNoAni = resolveMobHurtDims(P, { width: goblin.width, depth: goblin.depth }, { down: true })
  assert.equal(downNoAni.height, 28)
})

test('T49-SRC-ENGINE：dungeonEngine 接入（时长/时钟/读条/帧级判定/单侧攻击盒/受击反馈/fixed/spawnIndex/数据 hurtbox）', () => {
  const de = SRC('src/dungeonEngine.ts')
  // 攻速/施放接线
  assert.ok(de.includes('selfAttackSpeed'))
  assert.ok(de.includes('selfCastSpeed'))
  assert.ok(de.includes('resolveBasicAttackTiming('))
  assert.ok(de.includes('resolveSkillActionTiming('))
  assert.ok(de.includes('scaledStepMs('))
  assert.ok(de.includes('castingTimeMs: spec?.castingTimeMs'))
  assert.ok(de.includes('castRemainMs'))
  assert.ok(de.includes('actionScale'))
  // 帧级判定（地面/冲刺/跳跃共用，保留原锚点 stepMeleeFrameHit( 与 sampleFrameBoxes(）
  assert.ok(de.includes('stepMeleeFrameHit('))
  assert.ok(de.includes('stepMeleeFrameHitFor('))
  assert.ok(de.includes('sampleFrameBoxes('))
  assert.ok(de.includes('playerMotionAni('))
  assert.ok(de.includes('resolveMotionAttackHit('))
  // 普攻动作时长不再写死 240/310/320
  assert.ok(!de.includes('maxHoldMs: isGunner && (pctx.selfRig?.weaponKey || \'\').includes(\'hcan\') ? 310 : 240'))
  // 技能动作阈值（如 320）保留为基值（动作时钟按攻速缩放），不要求全部改为 .ani 时长（未逐个接入，docs 登记 provisional）
  // 怪物攻击：reach 数据链（.ani 0x0F / .atk hit info）+ 单侧攻击盒
  assert.ok(de.includes('monsterReachInput('))
  assert.ok(de.includes('aniAttackReachPx('))
  assert.ok(de.includes('atkHitInfoValues'))
  assert.ok(de.includes('mobAttackBoxAt('))
  assert.ok(de.includes('boxesOverlap(mobAtkBox, this.playerHurtBox())'), '接受验收锚点：攻击盒与玩家 hurtbox 相交')
  assert.ok(!de.includes('x: m.x - reach,'), '旧对称攻击盒（x=m.x-reach, w=reach*2）已移除')
  // 玩家受击反馈
  assert.ok(de.includes('resolvePlayerHurtFeedback('))
  assert.ok(de.includes('pHitstunMs'))
  assert.ok(de.includes('pHurtVx'))
  // t66/A-11：受击动作不再无条件固定 damage1，改按 .atk [damage reaction] 映射（resolvePlayerHurtMotion → pMotion = hurtAnim.motion）；damage1 仍为 damage 类默认。
  assert.ok(de.includes('resolvePlayerHurtMotion('), 't66/A-11：受击动作映射纯函数已接入')
  assert.ok(de.includes('this.pMotion = hurtAnim.motion'), 't66/A-11：pMotion 由 reaction 映射结果写入（不再固定 damage1）')
  assert.ok(de.includes("damage: 'damage1'") && de.includes("down: 'down'"), 't66/A-11：默认映射 damage→damage1 / down→down')
  assert.ok(de.includes('this.invulnMs = this.profile.lineA.invuln.monsterHitMs'))
  // 出生点 / fixed / spawnIndex 匹配（不再当数组下标）
  assert.ok(de.includes('spawnOf(p, idx) === si'))
  assert.ok(de.includes('usedSpot.add(spawnOf('))
  assert.ok(!de.includes('if (si < pvfSpots.length && !usedSpot.has(si))'))
  assert.ok(de.includes('x: mx,'))
  assert.ok(de.includes('fixed: spotDef?.isFixed'))
  // t55（A，P0）：撤销 t49「.map [fixed] → 原地不追击」的错误推断（约 99.4% .map 行带 [fixed] 且常与 [normal] 共存）；
  // 不再有 if (m.fixed) 丢弃 chase dx/dy；fixed 仅作诊断字段。
  assert.ok(!de.includes('if (m.fixed)'), 't55：不得再因 m.fixed 丢弃追击/移动')
  assert.ok(de.includes('t55:fixed-not-immobile:'), 't55：[fixed] 语义未实证的说明性告警保留')
  assert.ok(de.includes("decision.action === 'move'"), 't55：move 分支仍按 decision 移动（所有怪）')
  assert.ok(de.includes('t49mobout:'))
  // 数据 hurtbox
  assert.ok(de.includes('resolveMobHurtDims('))
  assert.ok(de.includes('resolvePlayerHurtDims('))
  assert.ok(de.includes('hurtBoxAt('))
  assert.ok(de.includes('damageBoxHurtDimsFromAni('))
  assert.ok(de.includes('this.catalog.jobs.get(pctx.selfJob)'))
  // t48 caps
  assert.ok(de.includes('depth: def.depth'))
  assert.ok(de.includes('floatingHeight: def.floatingHeight'))
  // 受击硬直期间跳过输入（提前 return 于 stepDungeon 受击分支）
  assert.ok(de.includes('if (this.pHitstunMs > 0) {'))
})

test('T49-SRC-MAIN：main.ts 存/传 selfAttackSpeed 与 selfCastSpeed（SelfCharStats → DungeonPlayerContext）', () => {
  const main = SRC('src/main.ts')
  assert.ok(main.includes('private selfAttackSpeed = 0'))
  assert.ok(main.includes('private selfCastSpeed = 0'))
  assert.ok(main.includes('this.selfAttackSpeed = st.attackSpeed'))
  assert.ok(main.includes('this.selfCastSpeed = st.castSpeed'))
  assert.ok(main.includes('selfAttackSpeed: this.selfAttackSpeed'))
  assert.ok(main.includes('selfCastSpeed: this.selfCastSpeed'))
  // 既有回归锚点仍在
  assert.ok(main.includes('computeMoveVelocity('))
  assert.ok(!/selfMoveSpeed\s*\/\s*85/.test(main))
})
