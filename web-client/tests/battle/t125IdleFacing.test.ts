// t125（t123 PC 实测待机朝向；依赖 t124）：stay 不更新怪物朝向（保持 s.facingLeft）、move/attack 发起面向目标；保留渲染 m.facingLeft。
// PC 依据（docs/verify/pc-observed-behavior-part2-2027-01-02.md §3、analysis/capture-pc-obs2/shots/）：
//   ① 待机（玩家在右侧远处、怪在左）→ 哥布林朝左（背对玩家，不转向）；② 玩家靠近攻击 → 三只哥布林朝右（面向玩家）；
//   ③ 玩家在左侧贴近 → 右侧哥布林朝左（面向玩家）。素材原图默认朝右（t122）；renderMonster flipX = m.facingLeft（true→翻→朝左；false→朝右）。
//  - t124 已在 monsterAi.ts stay 分支落地 `facingLeft: s.facingLeft`；t125 核对并补全两向/多状态测试（未重复改该分支）。
//  - t125 更正出生朝向：旧 `mx >= this.px` 在「玩家在右、怪在左」时给 false（朝右=面向玩家），与 PC 样本①相反 →
//    改用 `resolveMonsterSpawnFacingLeft(mx, this.px)`（怪在玩家左侧→朝左/背对；右侧→朝右/背对）。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t125IdleFacing.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PvfDungeonEngine } from '../../src/dungeonEngine.ts'
import { A12_BASELINE_PROFILE, decideMonsterAction, resolveMonsterSpawnFacingLeft } from '../../src/data-pvf/index.ts'

const SRC_AI = fs.readFileSync(fileURLToPath(new URL('../../src/data-pvf/monsterAi.ts', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
const SRC_ENGINE = fs.readFileSync(fileURLToPath(new URL('../../src/dungeonEngine.ts', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
const P = A12_BASELINE_PROFILE as any
const DT = 1000 / 60
const goblinCaps: any = { moveSpeed: 300, attackDelayMs: 1500, hitRecovery: 500, width: 40, depth: 10, attackSpeed: 400, isRanged: false }

type FState = 'stay' | 'move' | 'attack' | 'damage' | 'damage2' | 'down' | 'dead'
function dec(stateOver: Record<string, any>, targetX: number, extra: Record<string, any> = {}): any {
  return decideMonsterAction({
    profile: P,
    mob: goblinCaps,
    state: { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 600, y: 300, z: 0, facingLeft: false, ...stateOver } as any,
    target: { x: targetX, y: 300, z: 0 },
    dtMs: 16,
    rng: () => 0.5,
    ...extra,
  } as any)
}

/* ============================== 1) 纯逻辑：stay / move / attack / hit / down / dead / frozen 朝向 ============================== */

test('T125-STAY-HOLD：stay 传入与目标相反的 facingLeft → 输出保持（两向；冷却未好/门控时均不转向）', () => {
  // 玩家在右近处（目标方向=朝右→facingLeft=false），怪输入朝向=true（朝左、背对玩家）→ stay 应保持 true
  const right = dec({ x: 600, facingLeft: true, aiCooldownMs: 99999 }, 610)
  assert.equal(right.action, 'stay')
  assert.equal(right.facingLeft, true, 'stay：玩家在右、怪朝左（背对玩家）→ 保持朝左不转向')
  // 玩家在左近处（目标方向=朝左→true），怪输入朝向=false（朝右、背对玩家）→ stay 应保持 false
  const left = dec({ x: 600, facingLeft: false, aiCooldownMs: 99999 }, 590)
  assert.equal(left.action, 'stay')
  assert.equal(left.facingLeft, false, 'stay：玩家在左、怪朝右（背对玩家）→ 保持朝右不转向')
  // 门控阻断攻击（技能冷却 / Action.ai veto / 无可用动作）→ 仍 stay 且保持朝向
  for (const extra of [{ skillCooldownsMs: [500], attackIndex: 0 }, { actionAiGate: 'veto' }, { attackUnavailable: true }]) {
    const s = dec({ x: 600, facingLeft: true, aiCooldownMs: 0 }, 610, extra)
    assert.equal(s.action, 'stay', `门控 ${JSON.stringify(extra)} → stay`)
    assert.equal(s.facingLeft, true, `门控 ${JSON.stringify(extra)} → 保持朝向`)
  }
  // 同 X（dx=0）→ stay 保持输入朝向（PC 未实测 → 不重算为固定朝右）
  assert.equal(dec({ x: 600, facingLeft: true, aiCooldownMs: 99999 }, 600).facingLeft, true)
  assert.equal(dec({ x: 600, facingLeft: false, aiCooldownMs: 99999 }, 600).facingLeft, false)
})

test('T125-MOVE-TARGET：move 追逐时按目标重算朝向（玩家在右→false 朝右；玩家在左→true 朝左；与输入朝向相反也翻转）', () => {
  const toRight = dec({ state: 'stay', x: 600, facingLeft: true }, 1000)
  assert.equal(toRight.action, 'move')
  assert.equal(toRight.facingLeft, false, '玩家在右 → move 面向右（朝玩家）')
  const toLeft = dec({ state: 'stay', x: 600, facingLeft: false }, 200)
  assert.equal(toLeft.action, 'move')
  assert.equal(toLeft.facingLeft, true, '玩家在左 → move 面向左（朝玩家）')
  const fromMove = dec({ state: 'move', x: 600, facingLeft: false }, 200)
  assert.equal(fromMove.action, 'move')
  assert.equal(fromMove.facingLeft, true, 'state=move 输入 + 玩家在左 → 面向左')
  const fromMove2 = dec({ state: 'move', x: 600, facingLeft: true }, 1000)
  assert.equal(fromMove2.facingLeft, false)
})

test('T125-ATTACK-FACES-TARGET：靠近后转 attack 发起时面向玩家（两向；stay→attack 与 move→attack；attack.facingLeft 同步）', () => {
  const right = dec({ state: 'stay', x: 600, facingLeft: true }, 610)
  assert.equal(right.action, 'attack', 'stay 输入（冷却就绪）→ 发起 attack')
  assert.equal(right.nextState, 'attack')
  assert.equal(right.facingLeft, false, '玩家在右 → 发起攻击面向右（朝玩家）')
  assert.equal(right.attack.facingLeft, false, 'attack.facingLeft 同步')
  const left = dec({ state: 'stay', x: 600, facingLeft: false }, 590)
  assert.equal(left.action, 'attack')
  assert.equal(left.facingLeft, true, '玩家在左 → 发起攻击面向左（朝玩家）')
  assert.equal(left.attack.facingLeft, true)
  const fromMove = dec({ state: 'move', x: 600, facingLeft: true }, 610)
  assert.equal(fromMove.action, 'attack')
  assert.equal(fromMove.facingLeft, false)
  const fromMove2 = dec({ state: 'move', x: 600, facingLeft: false }, 590)
  assert.equal(fromMove2.action, 'attack')
  assert.equal(fromMove2.facingLeft, true)
})

test('T125-ATTACK-IN-PROGRESS：攻击进行中保持 s.facingLeft（玩家绕到背后也不转身；两向）', () => {
  const a = dec({ state: 'attack', stateMs: 0, facingLeft: false, attackDidHit: false }, 200)
  assert.equal(a.action, 'attack')
  assert.equal(a.facingLeft, false, '攻击中输入 facingLeft=false → 保持（玩家在左也不转）')
  assert.equal(a.attack.facingLeft, false)
  const b = dec({ state: 'attack', stateMs: 0, facingLeft: true, attackDidHit: false }, 1000)
  assert.equal(b.action, 'attack')
  assert.equal(b.facingLeft, true, '攻击中输入 facingLeft=true → 保持')
  assert.equal(b.attack.facingLeft, true)
})

test('T125-HIT-DOWN-DEAD-FROZEN-HOLD：受击/倒地/死亡/冻结保持 s.facingLeft（两向；t94 现状未改）', () => {
  for (const st of ['damage', 'damage2', 'down'] as FState[]) {
    const r1 = dec({ state: st, stateMs: 0, facingLeft: false }, 200)
    assert.equal(r1.action, 'hit')
    assert.equal(r1.facingLeft, false, `${st}(facingLeft=false) 保持`)
    const r2 = dec({ state: st, stateMs: 0, facingLeft: true }, 1000)
    assert.equal(r2.action, 'hit')
    assert.equal(r2.facingLeft, true, `${st}(facingLeft=true) 保持`)
  }
  const deadR = dec({ state: 'dead', facingLeft: false }, 200)
  assert.equal(deadR.action, 'dead')
  assert.equal(deadR.facingLeft, false)
  const deadL = dec({ state: 'dead', facingLeft: true }, 1000)
  assert.equal(deadL.facingLeft, true)
  // 冻结（suspended）→ frozen，保持朝向
  const frozR = dec({ state: 'stay', facingLeft: false }, 200, { suspended: true })
  assert.equal(frozR.action, 'frozen')
  assert.equal(frozR.facingLeft, false)
  const frozL = dec({ state: 'stay', facingLeft: true }, 1000, { suspended: true })
  assert.equal(frozL.action, 'frozen')
  assert.equal(frozL.facingLeft, true)
})

/* ============================== 2) 出生朝向（t125 更正）：背离玩家 ============================== */

test('T125-SPAWN-FACING：出生朝向=背离玩家（玩家在右、怪在左→朝左背对；玩家在左、怪在右→朝右背对）；同 X 保留旧值 true', () => {
  // PC 样本①：玩家在右侧远处（x≈530）、左侧哥布林（x≈70）待机 → 面向左（背对玩家）
  assert.equal(resolveMonsterSpawnFacingLeft(70, 530), true, '怪在玩家左侧 → facingLeft=true → 朝左（背对右侧玩家）')
  // 对称：玩家在左、怪在右 → facingLeft=false → 朝右（背对左侧玩家）
  assert.equal(resolveMonsterSpawnFacingLeft(530, 70), false, '怪在玩家右侧 → facingLeft=false → 朝右（背对左侧玩家）')
  // 同 X：PC 未实测 → 沿用旧式等号侧（mx===px 时旧式 mx>=px 给 true）；新式 <= 同为 true
  assert.equal(resolveMonsterSpawnFacingLeft(300, 300), true, '同 X → true（PC 未实测，保留旧值 true）')
  // 旧式对照（仅作对照，不再用于出生）：旧 `mx >= px` 对样本①为 false（朝右=面向玩家）——与 PC 相反
  const legacy = 70 >= 530
  assert.equal(legacy, false, '旧式 mx>=px 在样本①给 false（朝右面向玩家）→ 与 PC 待机样本①相反（t125 更正依据）')
  assert.equal(resolveMonsterSpawnFacingLeft(70, 530), !legacy, '新式与旧式在样本①相反')
})

test('T125-AI-SOURCE：monsterAi.ts stay 保持 s.facingLeft；move/attack 发起用按目标的 facingLeft；attack 进行中/受击等保持 s.facingLeft', () => {
  // 取 stay 分支的返回对象片段（action: 'stay' 之后到函数结尾）
  const stayIdx = SRC_AI.lastIndexOf("action: 'stay',\n    state: s.state,")
  assert.ok(stayIdx > 0, '定位 stay 返回对象')
  const stayBlock = SRC_AI.slice(stayIdx, stayIdx + 700)
  assert.ok(stayBlock.includes('facingLeft: s.facingLeft'), 'stay 分支 facingLeft: s.facingLeft（不重算）')
  assert.ok(!/facingLeft:\s*facingLeft\b/.test(stayBlock), 'stay 分支不得输出按目标计算的 facingLeft')
  // move / 发起 attack 使用按目标计算的 facingLeft（变量）
  const attackIdx = SRC_AI.indexOf("if (absDx <= reachRes.reachPx && absDy <= attackVerticalTolerancePx && attackReady && !attackBlocked) {")
  const attackBlock = SRC_AI.slice(attackIdx, attackIdx + 900)
  assert.ok(attackBlock.includes('facingLeft,\n'), 'attack 发起分支用 facingLeft（按 dxToTarget<0）')
  assert.ok(attackBlock.includes('attack: { hitPoint: false') && attackBlock.includes('facingLeft, velocityX: 0'), 'attack 发起分支 attack.facingLeft 同步')
  const moveIdx = SRC_AI.indexOf("action: 'move',\n      state: s.state,")
  const moveBlock = SRC_AI.slice(moveIdx, moveIdx + 400)
  assert.ok(moveBlock.includes('facingLeft,\n'), 'move 分支用 facingLeft（按目标）')
  // attack 进行中（s.state === 'attack' 分支）保持 s.facingLeft
  const inAtkIdx = SRC_AI.indexOf("if (s.state === 'attack') {")
  const inAtkBlock = SRC_AI.slice(inAtkIdx, inAtkIdx + 2600)
  assert.ok(inAtkBlock.includes('facingLeft: s.facingLeft,') && inAtkBlock.includes('timingSource, facingLeft: s.facingLeft'), 'attack 进行中保持 s.facingLeft')
})

/* ============================== 3) 引擎级：出生朝向 / stay 保持 / 靠近攻击面向玩家（真实 stepDungeon） ============================== */

const anis = new Map<string, any>()
const mkAni = (path: string, totalMs: number): void => {
  anis.set(path, {
    path, images: [], loop: false, shadow: true,
    frames: [{ imageIndex: 0, spriteIndex: 0, posX: 0, posY: 0, delayMs: totalMs, attackBoxes: [], damageBoxes: [] }],
    totalMs,
  })
}
mkAni('monster/t125/animation/stay.ani', 200)
mkAni('monster/t125/animation/attack1.ani', 600)

const mobDef: any = {
  monsterId: 10103,
  name: 'foreman_t125',
  width: 40, depth: 10, floatingHeight: 0, isRanged: false, weight: 45000, hitRecovery: 500,
  moveSpeed: 300, attackDelayMs: 1500, sight: 300, faceIcon: null,
  anis: {
    stay: 'monster/t125/animation/stay.ani',
    move: 'monster/t125/animation/stay.ani',
    attack: 'monster/t125/animation/attack1.ani',
    damage: '', damage2: '', down: '', overturn: '',
  },
  parsed: { width: 40, depth: 10 },
  attackInfoPaths: [],
  attackActionPaths: ['Action/Attack1.act'],
  attackActionAnis: ['monster/t125/animation/attack1.ani'],
  attackActionAttackIndex: [undefined],
  attackSpeed: 1000,
  // 无 cooltimeMs（skillCooldowns 数组空 → attackReady 走整体 aiCooldownMs；t124 轮转条件不启用）
}

function snap(): any {
  return {
    mask: 0, justPressedCodes: new Set(), heldCodes: new Set(), mouseX: 0, mouseY: 0, mouseDownX: 0, mouseDownY: 0,
    mouseDown: false, mousePressed: false, mouseClicked: false, mouseJustReleased: false, mouseDoubleClicked: false,
    mouseRightClicked: false, wheelDelta: 0,
  }
}

async function makeEngine(mobX: number): Promise<{ engine: any; mob: any; pctx: any }> {
  const map = {
    width: 896, minY: 0, maxY: 480,
    walkRects: [{ x: 16, y: 156, w: 864, h: 184 }],
    pathgatePos: [[16, 234], [880, 234], [448, 156], [448, 340]],
    pvfMonsters: [{ mobId: 10103, champType: 0, x: mobX, y: 240, z: 0, isBoss: false, spawnIndex: 0, tags: ['normal'] }],
    breakables: [], sounds: [],
  }
  const res: any = {
    getCachedAni: (p: string) => anis.get(p),
    readAnis: async () => new Map(),
    loadImg: async () => null,
    readPvfText: async () => null,
  }
  const catalog: any = {
    jobs: new Map(),
    loadDungeonRoomMap: async () => map,
    loadMonsterDef: async () => mobDef,
    ensureMonsterIndex: async () => new Map([[10103, 'monster/t125/test.mob']]),
    loadPvfAtk: async () => null,
    peekPvfAtk: () => null,
    loadDungeonDef: async () => null,
    preloadEffectAnis: async () => undefined,
    ensurePaperdollMotion: async () => undefined,
    peekSkillCombatSpec: () => null,
    loadSkillCombatSpec: async () => null,
    getItemIcon: async () => null,
  }
  const tooltip: any = { peekSkill: () => null }
  const audio: any = { playBgmTag: () => {}, playSfxTag: () => {} }
  const baseClient: any = {
    sendFinishLoading: () => {}, sendDieMonster: () => {}, sendDieCharacter: () => {}, sendMoveMap: () => {},
    sendPlayResult: () => {}, sendScoreScrollState: () => {}, sendCardSelectRightState: () => {}, sendGetItem: () => {},
    sendUseCoin: () => {}, sendUseStackable: () => {}, sendSelectCard: () => {}, sendTutorialFlag: () => {},
  }
  const client: any = new Proxy(baseClient, { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => {}) })
  const pctx: any = {
    selfActorId: 10002, selfName: 'P', selfJob: 0, selfGrowType: 0, selfAwakening: 0, selfLevel: 60,
    selfMoveSpeed: 850, selfAttackSpeed: 850, selfCastSpeed: 700, selfHitRecovery: 500, selfJumpPower: 430, selfRig: null,
    physAtk: 3000, magAtk: 3000, hpCur: 5000, hpMax: 5000, mpCur: 2000, mpMax: 2000, gold: 0, coins: 10,
    fatigueUsed: 0, fatigueMax: 0, bagItems: new Map(), quickSkills: new Map(), activeQuests: new Set(),
    onModifyHpMp: () => {}, onToast: () => {},
  }
  const engine = new PvfDungeonEngine({} as any, {} as any, res, catalog, tooltip, audio, client)
  engine.setVersionProfile(P as any)
  engine.onDungeonInfo({ dungeonId: 1, difficulty: 0, bossX: 1, bossY: 2 })
  await new Promise((r) => setTimeout(r, 0))
  await engine.onDungeonRoom({
    x: 1, y: 0, cleared: false, mapId: 4,
    monsters: [{ spawnIndex: 0, objId: 501, monsterId: 10103, level: 1, role: 0 }],
    objects: [], hellEnabled: false,
  } as any)
  return { engine, mob: engine.monsters[0], pctx }
}

test('T125-ENGINE-SPAWN：onDungeonRoom 出生朝向=背离玩家（玩家在左→怪朝右；玩家在右→怪朝左），即 facingLeft=resolveMonsterSpawnFacingLeft(mob.x, engine.px)', async () => {
  const orig = console.warn
  console.warn = () => {}
  try {
    // 玩家入口在左（placePlayerAtRoomEntry dx=0 → px=minX+92=136）；怪在右（x=320）→ 出生朝右（背对左侧玩家）
    const h1 = await makeEngine(320)
    assert.ok(h1.mob)
    const px1 = h1.engine.px
    assert.ok(px1 < 320, `玩家入口在怪左侧（px=${px1}）`)
    assert.equal(h1.mob.facingLeft, false, '怪在玩家右侧 → facingLeft=false → 朝右（背对玩家）')
    assert.equal(h1.mob.facingLeft, resolveMonsterSpawnFacingLeft(h1.mob.x, px1))
    // 怪在左（x=60）→ 出生朝左（背对右侧玩家）——与 PC 样本①同构
    const h2 = await makeEngine(60)
    const px2 = h2.engine.px
    assert.ok(60 < px2)
    assert.equal(h2.mob.facingLeft, true, '怪在玩家左侧 → facingLeft=true → 朝左（背对右侧玩家，PC 样本①）')
  } finally {
    console.warn = orig
  }
})

test('T125-ENGINE-IDLE：真实 stepDungeon 下待机（stay）不转向玩家；冷却结束后发起 attack 面向玩家（两向）', async () => {
  const orig = console.warn
  console.warn = () => {}
  try {
    // ---- 向 A：玩家在右、怪在左，怪出生朝左（背对玩家）→ 冷却中 stay 保持朝左；冷却结束 → attack 面向右（朝玩家）----
    const h = await makeEngine(60)
    const mob = h.mob
    assert.equal(mob.facingLeft, true, '出生：怪在左朝左（背对右侧玩家）')
    h.engine.px = mob.x + 10
    h.engine.py = mob.y
    h.engine.pz = 0
    mob.aiCooldownMs = 99999 // 攻击冷却中（不发起攻击；距离在 reach 内 → stay）
    h.engine.stepDungeon(DT, snap(), h.pctx)
    assert.equal(mob.state, 'stay', '冷却中 → stay')
    assert.equal(mob.facingLeft, true, 'stay 不重算朝向：玩家在右（反侧）时仍保持朝左')
    h.engine.stepDungeon(DT, snap(), h.pctx)
    assert.equal(mob.facingLeft, true, '多帧 stay 仍保持朝向')
    mob.aiCooldownMs = 0 // 冷却结束 → 发起攻击
    h.engine.stepDungeon(DT, snap(), h.pctx)
    assert.equal(mob.state, 'attack', '靠近且冷却就绪 → attack 发起')
    assert.equal(mob.facingLeft, false, 'attack 发起面向目标（玩家在右 → 朝右）')
    // 攻击进行中把玩家移到背后（左侧）→ 不转身
    h.engine.px = mob.x - 20
    h.engine.stepDungeon(DT, snap(), h.pctx)
    assert.equal(mob.state, 'attack', '仍在攻击中')
    assert.equal(mob.facingLeft, false, '攻击进行中保持朝向（玩家绕后不转）')

    // ---- 向 B：玩家在左、怪在右，怪出生朝右（背对玩家）→ 冷却中 stay 保持朝右；冷却结束 → attack 面向左（朝玩家）----
    const hb = await makeEngine(320)
    const mb = hb.mob
    assert.equal(mb.facingLeft, false, '出生：怪在右朝右（背对左侧玩家）')
    hb.engine.px = mb.x - 10
    hb.engine.py = mb.y
    hb.engine.pz = 0
    mb.aiCooldownMs = 99999
    hb.engine.stepDungeon(DT, snap(), hb.pctx)
    assert.equal(mb.state, 'stay', '冷却中 → stay')
    assert.equal(mb.facingLeft, false, 'stay 不重算朝向：玩家在左（反侧）时仍保持朝右')
    mb.aiCooldownMs = 0
    hb.engine.stepDungeon(DT, snap(), hb.pctx)
    assert.equal(mb.state, 'attack', '靠近且冷却就绪 → attack 发起')
    assert.equal(mb.facingLeft, true, 'attack 发起面向目标（玩家在左 → 朝左）')
  } finally {
    console.warn = orig
  }
})

test('T125-ENGINE-SOURCE：引擎出生朝向走 resolveMonsterSpawnFacingLeft；m.facingLeft 仅由决策写回；renderMonster 保留 m.facingLeft（t122）', () => {
  assert.ok(SRC_ENGINE.includes('facingLeft: resolveMonsterSpawnFacingLeft(mx, this.px),'), '出生朝向=背离玩家（t125）')
  assert.ok(!SRC_ENGINE.includes('facingLeft: mx >= this.px,'), '旧出生公式（面向玩家）已移除')
  assert.ok(SRC_ENGINE.includes('m.facingLeft = decision.facingLeft'), '决策写回 m.facingLeft')
  // m.facingLeft 的赋值只此一处（其它出现是读/构造输入）
  const assigns = SRC_ENGINE.match(/m\.facingLeft\s*=[^=]/g) ?? []
  assert.equal(assigns.length, 1, `m.facingLeft 仅一处写回（实际 ${assigns.length}）`)
  // 保留 captain t122 渲染修正（flipX = m.facingLeft；无 !m.facingLeft）
  assert.ok(SRC_ENGINE.includes('drawAniAt(r, aniPath, sx, drawY, animClock, m.facingLeft, 0, 0, alpha)'), 'renderMonster 仍用 m.facingLeft 作 flipX')
  // 去注释后再检查（t88 同法；注释里保留 t122 历史说明「旧实现 !m.facingLeft」）
  const ENGINE_CODE = SRC_ENGINE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1')
  assert.ok(!ENGINE_CODE.includes('!m.facingLeft'), '不得回退 !m.facingLeft')
  // stay 分支（monsterAi.ts）保持朝向已在源码锚点 T125-AI-SOURCE 校验；T88-AI 现有 stay 用例通过（回归）
})
