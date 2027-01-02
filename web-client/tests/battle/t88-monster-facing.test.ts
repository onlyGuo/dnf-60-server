// t88（2027-01-02 用户 02:42「怪物攻击、动作、朝向」）回归/核对测试（**t122 像素级判读更正**，2027-01-02 09:20）：
//  朝向：**`renderMonster` 的 flipX 应为 `m.facingLeft`**。真实 PVF `.ani`→NPK IMG 原图判读（analysis/facing/**、docs/reverse/monster-facing-material-table.md）：
//    素材默认**朝右**（14/15 代表怪种：goblin stay f0 红眼/尖耳/獠牙/木棒在画面右侧；foreman/botticelli/blackscalemoussambani/babydragon 等同朝右；无默认朝左者；
//    全库 flipH 帧 0）。facingLeft = 玩家在左 → true → flipX=true 翻转（素材朝右→朝左=面向玩家）；玩家在右 → false → flipX=false 不翻转（朝右=面向玩家）。
//    旧实现 `!m.facingLeft` 把两侧都画成背对玩家（用户 03:43「怪物朝向不对」的直接根因）；t88/t94 当时把 t82 抓帧看反了，t88 03:07 的 m.facingLeft 方向本来正确、回退是误回退。
//    hit→damage、dead→down 用同一 flip（素材同朝右，t122 样本一致）。
//  攻击/动画时钟：`.mob [attack motion]` 有→anis.attack（goblin Attack1.ani 5 帧 80/80/80/80/200=520ms，帧3 0x0F，windup 240）；
//    无→anis.attack 回退 stay（t55 R3-05 已知数据缺失回退，未修）；stateMs 与 decide elapsed/totalMs 一致（legacy 220/520 或 240/520）、
//    回 stay stateMs=0；attack 状态朝向固定（s.facingLeft 原样）；hit/down 映射 damage/down 动画。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t88-monster-facing.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PvfDungeonEngine } from '../../src/dungeonEngine.ts'
import { A12_BASELINE_PROFILE, decideMonsterAction } from '../../src/data-pvf/index.ts'
import { DEFAULT_PHYSICS_PROFILE } from '../../src/data/physicsProfile.ts'
import { sampleAniFrame } from '../../src/pvfCatalog.ts'
import { monsterAttackAniTiming } from '../../src/data/battleTiming.ts'

const SRC_ENGINE = fs.readFileSync(fileURLToPath(new URL('../../src/dungeonEngine.ts', import.meta.url)), 'utf8')
const P = A12_BASELINE_PROFILE as any
const DT = 1000 / 60

/** 真实 Goblin Attack1.ani（analysis/pvf/ani.json: monster/goblin/animation_goblin2/attack1.ani）：5 帧 80/80/80/80/200=520ms；
 *  帧 3 有 0x0F 框 [23,-10,7,31,20,32]；帧无 flipH；loop=false。 */
const goblinAttackAni: any = {
  path: 'monster/goblin/animation_goblin2/attack1.ani',
  images: [],
  loop: false,
  shadow: true,
  frames: [
    { delayMs: 80, attackBoxes: [], damageBoxes: [] },
    { delayMs: 80, attackBoxes: [], damageBoxes: [] },
    { delayMs: 80, attackBoxes: [], damageBoxes: [] },
    { delayMs: 80, attackBoxes: [{ x: 23, y: -10, z: 7, w: 31, h: 20, d: 32 }], damageBoxes: [] },
    { delayMs: 200, attackBoxes: [], damageBoxes: [] },
  ],
  totalMs: 520,
}
const goblinCaps: any = { moveSpeed: 300, attackDelayMs: 1500, hitRecovery: 500, width: 40, depth: 10, attackSpeed: 400, isRanged: false }

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1')
}

/* ============================== 1) 源码锚点：t122 更正为 m.facingLeft（素材默认朝右） ============================== */

test('T88-FACING（t122 更正）：renderMonster 使用 `m.facingLeft`（素材默认朝右；facingLeft=true 面向左→翻转；false→不翻转朝右），无旧 !m.facingLeft 公式、无 monsterFlipX helper', () => {
  const code = stripComments(SRC_ENGINE)
  assert.ok(code.includes('drawAniAt(r, aniPath, sx, drawY, animClock, m.facingLeft, 0, 0, alpha)'), 'renderMonster 以 m.facingLeft 作 flipX（t122 素材默认朝右证据）')
  assert.equal(code.includes('!m.facingLeft'), false, '不得残留旧 !m.facingLeft 公式（会把怪画成背对玩家）')
  assert.equal(code.includes('monsterFlipX'), false, '不引入 monsterFlipX helper（直接 m.facingLeft）')
  assert.ok(code.includes('flipX: this.pFacingLeft') || /drawPaperdoll\([\s\S]{0,400}this\.pFacingLeft/.test(code), '玩家渲染用 this.pFacingLeft（既有约定，未改）')
  // drawAniAt 的 effFlipX = flipX !== f.flipH 未改（在 pvfCatalog.ts；Goblin Attack1.ani 帧无 flipH → effFlipX = flipX）
  const srcCatalog = fs.readFileSync(fileURLToPath(new URL('../../src/pvfCatalog.ts', import.meta.url)), 'utf8')
  assert.ok(srcCatalog.includes('const effFlipX = flipX !== f.flipH'), 'drawAniAt effFlipX 语义未改（pvfCatalog.ts）')
})

/* ============================== 2) 引擎 renderMonster 实际翻转参数（旧行为正确） ============================== */

function makeRenderEngine(): { engine: any; flipCalls: Array<{ aniPath: string; flipX: number; animClock: number }>; restore: () => void } {
  const flipCalls: Array<{ aniPath: string; flipX: number; animClock: number }> = []
  const renderer: any = { drawShadow: () => {}, drawRect: () => {} }
  const catalog: any = {
    drawAniAt: (_r: any, aniPath: string, _x: number, _y: number, animClock: number, flipX: boolean) => {
      flipCalls.push({ aniPath, flipX: flipX ? 1 : 0, animClock })
      return { topY: 0, drawn: true }
    },
  }
  const orig = console.warn
  console.warn = () => {}
  try {
    const engine: any = new PvfDungeonEngine(renderer, {} as any, {} as any, catalog, {} as any, {} as any, {} as any, DEFAULT_PHYSICS_PROFILE)
    return { engine, flipCalls, restore: () => { console.warn = orig } }
  } finally {
    console.warn = orig
  }
}

function fakeMonster(over: any = {}): any {
  return {
    objId: 501,
    monsterId: 100,
    x: 320,
    y: 240,
    z: 0,
    vx: 0,
    vz: 0,
    state: 'stay',
    stateMs: 0,
    freezeMs: 0,
    stunMs: 0,
    electroMs: 0,
    role: 0,
    fadeMs: 0,
    facingLeft: false,
    def: { floatingHeight: 0, anis: { stay: 'stay.ani', move: '', attack: 'attack1.ani', damage: 'damage.ani', damage2: '', down: 'down.ani', overturn: '' } },
    ...over,
  }
}

test('T88-RENDER（t122 更正）：renderMonster 传给 drawAniAt 的 flipX（玩家在右 facingLeft=false → 不翻转 0 → 素材朝右面向玩家；玩家在左 facingLeft=true → 翻转 1 → 朝左面向玩家）', () => {
  const h = makeRenderEngine()
  try {
    // 玩家在右：facingLeft=false → flipX=false 不翻转（素材默认朝右=面向玩家）
    h.engine.renderMonster(fakeMonster({ facingLeft: false }), 0, 0, 0)
    assert.equal(h.flipCalls.length, 1)
    assert.equal(h.flipCalls[0].flipX, 0, 'facingLeft=false（玩家在右）→ flipX=false（不翻转→素材朝右，面向玩家）')
    assert.equal(h.flipCalls[0].aniPath, 'stay.ani')
    // 玩家在左：facingLeft=true → flipX=true 翻转（素材默认朝右→朝左=面向玩家）
    h.flipCalls.length = 0
    h.engine.renderMonster(fakeMonster({ facingLeft: true }), 0, 0, 0)
    assert.equal(h.flipCalls[0].flipX, 1, 'facingLeft=true（玩家在左）→ flipX=true（翻转→朝左，面向玩家）')

    // 攻击中：aniKey=state=attack → anis.attack；翻转仍按 facingLeft（玩家在左→翻转）
    h.flipCalls.length = 0
    h.engine.renderMonster(fakeMonster({ state: 'attack', facingLeft: true }), 0, 0, 0)
    assert.equal(h.flipCalls[0].aniPath, 'attack1.ani', 'attack 状态播放 anis.attack（有 attack motion 的怪）')
    assert.equal(h.flipCalls[0].flipX, 1, '攻击中朝向固定（facingLeft=true 不变→flipX=true）')
    // hit → damage 动画；dead → down 动画；翻转同路径（同一 flipX 修正即可）
    h.flipCalls.length = 0
    h.engine.renderMonster(fakeMonster({ state: 'hit', facingLeft: false }), 0, 0, 0)
    assert.equal(h.flipCalls[0].aniPath, 'damage.ani', 'hit 状态映射 damage 动画（R1-A3）')
    assert.equal(h.flipCalls[0].flipX, 0)
    h.flipCalls.length = 0
    h.engine.renderMonster(fakeMonster({ state: 'dead', fadeMs: 500, facingLeft: true }), 0, 0, 0)
    assert.equal(h.flipCalls[0].aniPath, 'down.ani', 'dead 状态播放 down 动画')
    assert.equal(h.flipCalls[0].flipX, 1)
    // 动画时钟：animClock = m.stateMs（攻击中）；freezeMs>0 → 0（既有行为）
    h.flipCalls.length = 0
    h.engine.renderMonster(fakeMonster({ state: 'attack', stateMs: 240, facingLeft: false }), 0, 0, 0)
    assert.equal(h.flipCalls[0].animClock, 240, 'animClock = m.stateMs（攻击中）')
    h.flipCalls.length = 0
    h.engine.renderMonster(fakeMonster({ state: 'attack', stateMs: 240, freezeMs: 100 }), 0, 0, 0)
    assert.equal(h.flipCalls[0].animClock, 0, 'freezeMs>0 → animClock=0（既有行为）')
    // 回 stay：stateMs=0 → animClock=0 → stay.ani 第 0 帧
    h.flipCalls.length = 0
    h.engine.renderMonster(fakeMonster({ state: 'stay', stateMs: 0 }), 0, 0, 0)
    assert.equal(h.flipCalls[0].aniPath, 'stay.ani')
    assert.equal(h.flipCalls[0].animClock, 0)
  } finally {
    h.restore()
  }
})

/* ============================== 3) 逻辑朝向对照 + 攻击中不转向 ============================== */

test('T88-AI（t122 更正）：逻辑朝向与 flip 对照（玩家在右 → facingLeft=false → flipX=false → 素材朝右面向玩家；玩家在左 → facingLeft=true → flipX=true → 翻转朝左面向玩家）；attack 状态不转向', () => {
  const aRight = decideMonsterAction({ profile: P, mob: goblinCaps, state: { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 600, y: 300, z: 0, facingLeft: false }, target: { x: 700, y: 300, z: 0 }, dtMs: 16, rng: () => 0.5 })
  assert.equal(aRight.facingLeft, false, '玩家在右（target.x > x）→ facingLeft=false（面向右）')
  assert.equal(aRight.facingLeft, false, '→ 渲染 flipX=false（不翻转，素材朝右，面向玩家）')
  const aLeft = decideMonsterAction({ profile: P, mob: goblinCaps, state: { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 600, y: 300, z: 0, facingLeft: true }, target: { x: 500, y: 300, z: 0 }, dtMs: 16, rng: () => 0.5 })
  assert.equal(aLeft.facingLeft, true, '玩家在左（target.x < x）→ facingLeft=true（面向左）')
  assert.equal(aLeft.facingLeft, true, '→ 渲染 flipX=true（翻转素材朝右→朝左，面向玩家）')
  // attack 状态：朝向取 s.facingLeft 原样（不转向）；玩家绕后不转身——PC 面向切换规则未定位，未实证，本轮不改
  const atk = decideMonsterAction({ profile: P, mob: goblinCaps, state: { state: 'attack', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 600, y: 300, z: 0, facingLeft: false, attackDidHit: false }, target: { x: 500, y: 300, z: 0 }, dtMs: 16, rng: () => 0.5 })
  assert.equal(atk.action, 'attack')
  assert.equal(atk.facingLeft, false, 'attack 状态返回 s.facingLeft（朝向固定；玩家绕后不转身——未实证，如实记录）')
})

/* ============================== 4) 攻击时钟 ↔ decide elapsed/totalMs ============================== */

test('T88-CLOCK：攻击状态 stateMs 与 decide elapsed 一致：t102 默认 divide → .ani 240/520 ÷0.4 = 600/1300；命中 600ms 首次；1300ms 后回 stay stateMs=0', () => {
  const timing = monsterAttackAniTiming(goblinAttackAni)!
  assert.deepEqual(timing, { totalDurationMs: 520, hitFrameStartMs: 240, hitFrameEndMs: 320, source: 'ani' })
  // 模拟 engine stepMonsters：顶部 m.stateMs += dtMs；decide 输入 stateMs: m.stateMs - dtMs（= 上一 tick 值）；返回 nextStateMs 写回。
  let stateMs = 0
  let attackDidHit = false
  let state: 'attack' | 'stay' = 'attack'
  let endTick = -1
  const timeline: Array<{ tick: number; stateMs: number; totalMs: number; windupMs: number; hitPoint: boolean }> = []
  for (let i = 0; i < 140 && state === 'attack'; i++) {
    stateMs += DT
    const d = decideMonsterAction({ profile: P, mob: goblinCaps, state: { state: 'attack', stateMs: stateMs - DT, hitstunMs: 0, aiCooldownMs: 0, x: 600, y: 300, z: 0, facingLeft: false, attackDidHit }, target: { x: 500, y: 300, z: 0 }, dtMs: DT, rng: () => 0.5, attackAni: timing })
    const hp = d.attack!.hitPoint
    timeline.push({ tick: i, stateMs, totalMs: d.attack!.totalMs, windupMs: d.attack!.windupMs, hitPoint: hp })
    if (hp && !attackDidHit) attackDidHit = true
    if (d.nextState === 'stay') { state = 'stay'; stateMs = 0; endTick = i } else stateMs = d.nextStateMs
  }
  assert.equal(state, 'stay', '1300ms 后回 stay')
  assert.equal(stateMs, 0, '回 stay 时 stateMs 归零（动画回 stay）')
  assert.ok(timeline.every((t) => t.windupMs === 600 && t.totalMs === 1300), 't102 默认 divide：windup 240/0.4=600（首个 0x0F 帧起点）/ total 520/0.4=1300（.ani 总时长）')
  const firstHit = timeline.find((t) => t.hitPoint)!
  assert.ok(firstHit.stateMs >= 600 && firstHit.stateMs < 600 + DT + 1e-6, `命中首次触发 stateMs=${firstHit.stateMs.toFixed(2)}（≈600ms，DT=16.7ms 粒度）`)
  for (let i = 1; i < timeline.length; i++) assert.ok(timeline[i].stateMs > timeline[i - 1].stateMs, 'stateMs 单调推进（不提前归零/不卡帧）')
  assert.ok(timeline[timeline.length - 1].stateMs >= 1300, '最后 tick stateMs ≥ 1300 才结束')
  assert.ok(endTick >= 77 && endTick <= 81, `结束 tick≈78（1300ms ≈ 1300ms + 1 tick 粒度；实际 ${endTick}）`)
  // 引擎源码：attack 分支用 stateMs - dtMs 送入 decide、nextStateMs 回写；回 stay 时 stateMs=0
  assert.ok(SRC_ENGINE.includes('stateMs: m.stateMs - dtMs'), 'decide 输入 = m.stateMs - dtMs（elapsed = stateMs 一致）')
  assert.ok(SRC_ENGINE.includes('m.stateMs = decision.nextStateMs'), 'nextStateMs 回写 m.stateMs')
  assert.ok(/if \(decision\.nextState === 'stay'\) \{\s*\n\s*m\.state = 'stay'\s*\n\s*m\.stateMs = 0/.test(SRC_ENGINE), '回 stay 时 stateMs=0（动画回 stay）')
  assert.ok(SRC_ENGINE.includes('m.attackDidHit = true'), '命中后 attackDidHit=true（不重复命中）')
  assert.ok(SRC_ENGINE.includes('m.attackDidHit = false'), '进入 attack/回 stay 时 attackDidHit 复位')
})

test('T88-CLOCK：fallback（无 attack motion）→ 无 attackAni 时 t102 默认 divide 550/1300（220/520 ÷0.4）；stateMs 与 elapsed 一致', () => {
  let stateMs = 0
  let attackDidHit = false
  let state: 'attack' | 'stay' = 'attack'
  const rows: Array<{ elapsed: number; hit: boolean; totalMs: number; windupMs: number }> = []
  for (let i = 0; i < 140 && state === 'attack'; i++) {
    stateMs += DT
    const d = decideMonsterAction({ profile: P, mob: goblinCaps, state: { state: 'attack', stateMs: stateMs - DT, hitstunMs: 0, aiCooldownMs: 0, x: 600, y: 300, z: 0, facingLeft: false, attackDidHit }, target: { x: 500, y: 300, z: 0 }, dtMs: DT, rng: () => 0.5 })
    rows.push({ elapsed: stateMs, hit: d.attack!.hitPoint, totalMs: d.attack!.totalMs, windupMs: d.attack!.windupMs })
    if (d.attack!.hitPoint && !attackDidHit) attackDidHit = true
    if (d.nextState === 'stay') { state = 'stay'; stateMs = 0 } else stateMs = d.nextStateMs
  }
  assert.equal(state, 'stay')
  assert.equal(stateMs, 0)
  assert.ok(rows.every((r) => r.windupMs === 550 && r.totalMs === 1300), '无 attack motion → 回退基础 220/520，t102 默认 divide → 550/1300')
  assert.ok(rows[0].hit === false, '首 tick（16.7ms）不命中')
  const firstHit = rows.find((r) => r.hit)!
  assert.ok(firstHit.elapsed >= 550 && firstHit.elapsed < 550 + DT + 1e-6, `命中首次 ≈550ms（实际 ${firstHit.elapsed.toFixed(1)}）`)
})

/* ============================== 5) 动画帧推进（真实 Attack1.ani 5 帧） ============================== */

test('T88-ANIM：真实 Goblin Attack1.ani 5 帧 80/80/80/80/200：stateMs 0→240→520 覆盖帧 0..4（帧3 起命中框）；520ms 回 stay（不等取模回绕）', () => {
  const samples = [0, 50, 100, 239, 240, 319, 320, 400, 519, 520].map((t) => ({ t, f: sampleAniFrame(goblinAttackAni, t)!.frameIdx }))
  assert.deepEqual(samples, [
    { t: 0, f: 0 },
    { t: 50, f: 0 },
    { t: 100, f: 1 },
    { t: 239, f: 2 },
    { t: 240, f: 3 },
    { t: 319, f: 3 },
    { t: 320, f: 4 },
    { t: 400, f: 4 },
    { t: 519, f: 4 },
    { t: 520, f: 0 }, // sampleAniFrame 对 totalMs>0 恒取模 → 520ms 回绕到帧0；引擎在 ≥520ms 即转 stay（stateMs=0 → stay.ani），实际不出现回绕帧
  ])
  // 引擎在 elapsed≥520 的同一 tick 转 stay 并 stateMs=0 → 渲染时钟回到 stay.ani（loop true 80ms），不会以 attack1 回绕帧渲染。
  assert.ok(SRC_ENGINE.includes('const animClock = m.freezeMs > 0 ? 0 : m.stateMs'), 'animClock = stateMs（冻结时 0）')
})
