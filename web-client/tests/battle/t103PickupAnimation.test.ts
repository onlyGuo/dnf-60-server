// t103（t96 §2.1）：拾取动作 GetItem.ani —— 真实 PvfCatalog 回填 + PvfDungeonEngine 触发/推进/退化 + 源码接线。
//  - PvfCatalog.buildPaperdollRig：jobs.get(job).getitemAniPath → 预载各层 getitem → pickupAniPath + pickupAnimTotalMs（真实 .ani totalMs 200/150）；
//  - 0:39 onItemPickedUpPacket：仅 actorId===selfActorId 且 selfRig 有动作 → pPickupAnimActive=true（非阻断 overlay）；非 self / 缺动作不播；
//  - tickPickupAnim：150/200ms 按 .ani 时长自动结束并回原状态；中途再拾取从 0 重播；真实 stepDungeon 开头推进；
//  - 绘制点：pickupActive 时 drawPaperdoll 的 motion 用 'getitem' 替换 pMotion；main.ts 透传 actorId/selfActorId/selfRig。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t103PickupAnimation.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PvfDungeonEngine } from '../../src/dungeonEngine.ts'
import { DEFAULT_PHYSICS_PROFILE } from '../../src/data/physicsProfile.ts'
import { PvfCatalog } from '../../src/pvfCatalog.ts'
import { parseBinaryAni, type AniDef } from '../../src/pvfFormat.ts'

const FIX_BIN = (name: string): Uint8Array =>
  new Uint8Array(fs.readFileSync(fileURLToPath(new URL('../data-pvf/fixtures/' + name, import.meta.url))))
const SRC_ENGINE = fs.readFileSync(fileURLToPath(new URL('../../src/dungeonEngine.ts', import.meta.url)), 'utf8')
const SRC_MAIN = fs.readFileSync(fileURLToPath(new URL('../../src/main.ts', import.meta.url)), 'utf8')

const SM_PATH = 'character/swordman/animation/getitem.ani'
const PR_PATH = 'character/priest/animation/getitem.ani'
const MG_PATH = 'character/mage/animation/getitem.ani'
const SM_ANI: AniDef = parseBinaryAni(SM_PATH, FIX_BIN('getitem-swordman.ani.bin'))
const PR_ANI: AniDef = parseBinaryAni(PR_PATH, FIX_BIN('getitem-priest.ani.bin'))
const MG_ANI: AniDef = parseBinaryAni(MG_PATH, FIX_BIN('getitem-mage.ani.bin'))

/* ============================== PvfCatalog 回填（真实 buildPaperdollRig） ============================== */

function makeRigCatalog(job: number, metaExtra: Record<string, any>, anis: Map<string, AniDef>): PvfCatalog {
  const cache = new Map<string, AniDef>()
  const res: any = {
    readLst: async () => new Map(),
    readPvfTexts: async () => new Map(),
    readAnis: async (paths: string[]) => {
      const out = new Map<string, AniDef>()
      for (const p of paths) {
        const a = cache.get(p) ?? anis.get(p)
        if (a) {
          cache.set(p, a)
          out.set(p, a)
        }
      }
      return out
    },
    loadImg: async () => null,
    getCachedAni: (p: string) => cache.get(p),
  }
  const cat = new PvfCatalog(res)
  cat.jobs.set(job, {
    job,
    chrPath: 'character/t103/test.chr',
    tag: 't103',
    baseName: 'T103',
    growTypeNames: [],
    awakeningNames: {},
    bodyImageTemplate: '',
    aniDir: '',
    equipDir: '',
    isAtSubdir: false,
    defaultWeaponPath: '',
    explanation: '',
    ...metaExtra,
  } as any)
  return cat
}

test('t103 PvfCatalog 回填：剑士 getitemAniPath → 预载 getitem，pickupAniPath + pickupAnimTotalMs=200（真实 .ani）', async () => {
  const cat = makeRigCatalog(0, { getitemMotion: 'Animation/GetItem.ani', getitemAniPath: SM_PATH }, new Map([[SM_PATH, SM_ANI]]))
  const rig = await cat.getPaperdollRig(0, [], false)
  assert.equal(rig.pickupAniPath, SM_PATH)
  assert.equal(rig.pickupAnimTotalMs, 200, '剑士 GetItem.ani 1 帧 200ms（来自 .ani totalMs，不是写死）')
  assert.equal(rig.loadedMotions.has('getitem'), true)
  assert.equal(rig.readyMotions.has('getitem'), true)
  const body = rig.layers.find((l) => l.partType === 'body')!
  assert.ok(body, '纸娃娃有 body 层')
  assert.equal(body.anis.getitem, SM_PATH, 'body 层 anis.getitem → character/swordman/animation/getitem.ani')
})

test('t103 PvfCatalog 回填：牧师 150ms、法师 200ms（2 帧 50+150）；缺 getitemAniPath → 不设 pickup 字段', async () => {
  const pr = await makeRigCatalog(
    4,
    { getitemMotion: 'Animation/GetItem.ani', getitemAniPath: PR_PATH },
    new Map([[PR_PATH, PR_ANI]]),
  ).getPaperdollRig(4, [], false)
  assert.equal(pr.pickupAniPath, PR_PATH)
  assert.equal(pr.pickupAnimTotalMs, 150, '牧师 150ms')

  const mg = await makeRigCatalog(
    3,
    { getitemMotion: 'Animation/GetItem.ani', getitemAniPath: MG_PATH },
    new Map([[MG_PATH, MG_ANI]]),
  ).getPaperdollRig(3, [], false)
  assert.equal(mg.pickupAniPath, MG_PATH)
  assert.equal(mg.pickupAnimTotalMs, 200, '法师 2 帧 50+150=200ms')

  const none = await makeRigCatalog(0, {}, new Map()).getPaperdollRig(0, [], false)
  assert.equal(none.pickupAniPath, undefined, '缺 .chr [getitem motion] → 无 pickupAniPath')
  assert.equal(none.pickupAnimTotalMs, undefined)
  assert.equal(none.readyMotions.has('getitem'), false, '不预载 getitem')
})

/* ============================== 引擎触发 / 推进 / 退化 ============================== */

function makeEngine(): { engine: any; warns: string[]; restore: () => void } {
  const origWarn = console.warn
  const warns: string[] = []
  console.warn = (...a: any[]) => warns.push(a.map((x) => (typeof x === 'string' ? x : String(x))).join(' '))
  const client: any = {}
  const tooltip: any = { peekItem: () => ({ name: '测试物品' }) }
  const engine = new PvfDungeonEngine(
    {} as any, {} as any, {} as any, {} as any, tooltip, {} as any, client, DEFAULT_PHYSICS_PROFILE,
  ) as any
  return { engine, warns, restore: () => (console.warn = origWarn) }
}

function pickupRig(total: number | undefined, path = SM_PATH): any {
  return {
    job: 0,
    pickupAniPath: path,
    ...(total !== undefined ? { pickupAnimTotalMs: total } : {}),
    readyMotions: new Set(['getitem']),
    loadedMotions: new Set(['getitem']),
  }
}

function drop(objId: number, itemId = 1001): any {
  return { objId, itemId, count: 1, x: 100, y: 120, z: 0, vz: 0, pickedSent: true }
}

test('t103 引擎 0:39 self：actorId===selfActorId 且 selfRig 有 GetItem.ani → 启动一次性 overlay；掉落移除/飘字照常；pMotion 不被改写', () => {
  const h = makeEngine()
  try {
    h.engine.drops = [drop(301)]
    h.engine.pMotion = 'move'
    h.engine.pMotionMs = 123
    h.engine.onItemPickedUpPacket(301, false, 0, 10002, 10002, pickupRig(200))
    assert.equal(h.engine.pPickupAnimActive, true)
    assert.equal(h.engine.pPickupAnimMs, 0)
    assert.equal(h.engine.pPickupAnimTotalMs, 200)
    assert.deepEqual(h.engine.drops, [], '0:39 成功 → 地面掉落移除（t98 语义不变）')
    assert.equal(h.engine.dmgTexts.length, 1)
    assert.match(h.engine.dmgTexts[0].text, /测试物品/)
    assert.equal(h.engine.pMotion, 'move', '表现层 overlay 不改 pMotion')
    assert.equal(h.engine.pMotionMs, 123, '不改 pMotionMs')
    assert.equal(h.warns.filter((w) => w.includes('[t103]')).length, 0, '有动作时不告警（[t103] 相关）')
  } finally {
    h.restore()
  }
})

test('t103 tickPickupAnim：200ms（剑士）按 dt 累加，到达 totalMs 自动结束并清理（非循环、回原状态）', () => {
  const h = makeEngine()
  try {
    h.engine.pPickupAnimActive = true
    h.engine.pPickupAnimMs = 0
    h.engine.pPickupAnimTotalMs = 200
    h.engine.tickPickupAnim(100)
    assert.equal(h.engine.pPickupAnimMs, 100)
    assert.equal(h.engine.pPickupAnimActive, true)
    h.engine.tickPickupAnim(99.9)
    assert.equal(h.engine.pPickupAnimActive, true, '未到 200ms 仍播放')
    h.engine.tickPickupAnim(0.1)
    assert.equal(h.engine.pPickupAnimActive, false, '到达 totalMs 结束')
    assert.equal(h.engine.pPickupAnimMs, 0)
    assert.equal(h.engine.pPickupAnimTotalMs, 0)
    // 结束后再 tick 无副作用
    h.engine.tickPickupAnim(16.67)
    assert.equal(h.engine.pPickupAnimActive, false)
  } finally {
    h.restore()
  }
})

test('t103 tickPickupAnim：150ms（牧师）在 60+60=120 仍播放、+30=150 结束', () => {
  const h = makeEngine()
  try {
    h.engine.drops = [drop(311)]
    h.engine.onItemPickedUpPacket(311, false, 0, 10002, 10002, pickupRig(150, PR_PATH))
    assert.equal(h.engine.pPickupAnimTotalMs, 150)
    h.engine.tickPickupAnim(60)
    h.engine.tickPickupAnim(60)
    assert.equal(h.engine.pPickupAnimActive, true, '120ms < 150ms')
    h.engine.tickPickupAnim(30)
    assert.equal(h.engine.pPickupAnimActive, false, '150ms → 结束')
    assert.equal(h.engine.pPickupAnimMs, 0)
  } finally {
    h.restore()
  }
})

test('t103 中途再次拾取：从 0 重新播放一次（重置计时）；金币 0:39 飘字 +N 金币', () => {
  const h = makeEngine()
  try {
    h.engine.drops = [drop(321), drop(322, 0)]
    h.engine.onItemPickedUpPacket(321, false, 0, 10002, 10002, pickupRig(200))
    h.engine.tickPickupAnim(120)
    assert.equal(h.engine.pPickupAnimMs, 120)
    h.engine.onItemPickedUpPacket(322, true, 500, 10002, 10002, pickupRig(200))
    assert.equal(h.engine.pPickupAnimActive, true)
    assert.equal(h.engine.pPickupAnimMs, 0, '再次拾取从第 1 帧重播')
    assert.equal(h.engine.pPickupAnimTotalMs, 200)
    assert.deepEqual(h.engine.drops, [])
    assert.ok(h.engine.dmgTexts.some((t: any) => /500/.test(t.text) && /金币/.test(t.text)), '金币飘字保留')
  } finally {
    h.restore()
  }
})

test('t103 非 self（队友拾取广播 0:39）：不播放拾取动作；掉落移除/飘字仍执行', () => {
  const h = makeEngine()
  try {
    h.engine.drops = [drop(331)]
    h.engine.onItemPickedUpPacket(331, false, 0, 20003, 10002, pickupRig(200))
    assert.equal(h.engine.pPickupAnimActive, false, 'actorId!==selfActorId → 不播')
    assert.equal(h.engine.pPickupAnimTotalMs, 0)
    assert.deepEqual(h.engine.drops, [], '广播对象仍从本地掉落移除')
    assert.equal(h.engine.dmgTexts.length, 1)
    assert.equal(h.warns.filter((w) => w.includes('[t103]')).length, 0, '非 self 不产生 [t103] 告警')
  } finally {
    h.restore()
  }
})

test('t103 自机缺动作退化：selfRig 无 pickupAniPath/pickupAnimTotalMs → 不播、不抛错、warnOnce 一次 [t103]', () => {
  const h = makeEngine()
  try {
    h.engine.drops = [drop(341), drop(342)]
    h.engine.onItemPickedUpPacket(341, false, 0, 10002, 10002, { job: 0, readyMotions: new Set(), loadedMotions: new Set() })
    assert.equal(h.engine.pPickupAnimActive, false, '缺 GetItem.ani → 不播放')
    assert.equal(h.engine.pPickupAnimTotalMs, 0)
    assert.deepEqual(h.engine.drops.map((d: any) => d.objId), [342], '掉落移除照常')
    assert.equal(h.warns.filter((w) => w.includes('[t103]')).length, 1, '首次缺动作 warnOnce')
    assert.match(h.warns.find((w) => w.includes('[t103]'))!, /\[getitem motion\]/)
    h.engine.onItemPickedUpPacket(342, false, 0, 10002, 10002, { job: 0, readyMotions: new Set(), loadedMotions: new Set() })
    assert.equal(h.warns.filter((w) => w.includes('[t103]')).length, 1, '同 key 只警告一次')
    // selfRig 为 null（极端）也不抛错
    h.engine.drops = [drop(343)]
    h.engine.onItemPickedUpPacket(343, false, 0, 10002, 10002, null)
    assert.equal(h.engine.pPickupAnimActive, false)
  } finally {
    h.restore()
  }
})

test('t103 旧 3 参调用兼容：onItemPickedUpPacket(objId,isGold,goldAmount) 仍移除掉落/飘字，不启动拾取动作', () => {
  const h = makeEngine()
  try {
    h.engine.drops = [drop(351)]
    h.engine.onItemPickedUpPacket(351, false, 0)
    assert.deepEqual(h.engine.drops, [])
    assert.equal(h.engine.dmgTexts.length, 1)
    assert.equal(h.engine.pPickupAnimActive, false)
    assert.equal(h.warns.filter((w) => w.includes('[t103]')).length, 0)
  } finally {
    h.restore()
  }
})

/* ============================== 真实 stepDungeon 推进 ============================== */

function makeStepHarness(): { engine: any; pctx: any; snap: () => any; restore: () => void } {
  const origWarn = console.warn
  console.warn = () => {}
  const map = {
    width: 896,
    minY: 0,
    maxY: 480,
    walkRects: [{ x: 16, y: 156, w: 864, h: 184 }],
    pathgatePos: [[16, 234], [880, 234], [448, 156], [448, 340]],
    pvfMonsters: [],
    breakables: [],
    sounds: [],
  }
  const res: any = { getCachedAni: () => undefined, readAnis: async () => new Map(), loadImg: async () => null, readPvfText: async () => '' }
  const catalog: any = {
    jobs: new Map([[0, { width: 40, depth: 10 }]]),
    loadDungeonRoomMap: async () => map,
    loadMonsterDef: async () => null,
    ensureMonsterIndex: async () => new Map(),
    loadPvfAtk: async () => null,
    peekPvfAtk: () => null,
    loadDungeonDef: async () => null,
    preloadEffectAnis: async () => undefined,
    ensurePaperdollMotion: async () => undefined,
    peekSkillCombatSpec: () => null,
    loadSkillCombatSpec: async () => null,
    getItemIcon: async () => null,
  }
  const tooltip: any = { peekSkill: () => null, peekItem: () => null }
  const audio: any = { playBgmTag: () => {}, playSfxTag: () => {} }
  const client: any = {
    sendFinishLoading: () => {},
    sendDieMonster: () => {},
    sendDieCharacter: () => {},
    sendMoveMap: () => {},
    sendPlayResult: () => {},
    sendScoreScrollState: () => {},
    sendCardSelectRightState: () => {},
    sendGetItem: () => {},
    sendUseCoin: () => {},
    sendUseStackable: () => {},
    sendSelectCard: () => {},
    sendTutorialFlag: () => {},
  }
  const rig: any = {
    key: 'k',
    job: 0,
    titleName: '',
    weaponKey: '',
    layers: [
      {
        order: 1050,
        partType: 'body',
        layerDir: 'character/swordman/animation',
        anis: { stay: 'character/swordman/animation/stay.ani', getitem: SM_PATH },
        varCode: 0,
        varA: 0,
        varB: 0,
      },
    ],
    loadedMotions: new Set(['getitem']),
    readyMotions: new Set(['getitem']),
    pickupAniPath: SM_PATH,
    pickupAnimTotalMs: 200,
  }
  const pctx: any = {
    selfActorId: 10002,
    selfName: 'P',
    selfJob: 0,
    selfGrowType: 0,
    selfAwakening: 0,
    selfLevel: 60,
    selfMoveSpeed: 850,
    selfAttackSpeed: 850,
    selfCastSpeed: 700,
    selfHitRecovery: 500,
    selfJumpPower: 430,
    selfRig: rig,
    physAtk: 3000,
    magAtk: 3000,
    hpCur: 5000,
    hpMax: 5000,
    mpCur: 2000,
    mpMax: 2000,
    gold: 0,
    coins: 10,
    fatigueUsed: 0,
    fatigueMax: 0,
    bagItems: new Map(),
    quickSkills: new Map(),
    activeQuests: new Set(),
    onModifyHpMp: () => {},
    onToast: () => {},
  }
  const engine = new PvfDungeonEngine({} as any, {} as any, res, catalog, tooltip, audio, client, DEFAULT_PHYSICS_PROFILE) as any
  const snap = (): any => ({
    mask: 0,
    justPressedCodes: new Set(),
    heldCodes: new Set(),
    mouseX: 0,
    mouseY: 0,
    mouseDownX: 0,
    mouseDownY: 0,
    mouseDown: false,
    mousePressed: false,
    mouseClicked: false,
    mouseJustReleased: false,
    mouseDoubleClicked: false,
    mouseRightClicked: false,
    wheelDelta: 0,
  })
  return { engine, pctx, snap, restore: () => (console.warn = origWarn) }
}

test('t103 真实 stepDungeon：0:39 self 后每 tick 推进 pPickupAnimMs，200ms 结束回原状态（不改 pMotion/移动）', async () => {
  const h = makeStepHarness()
  try {
    h.engine.onDungeonInfo({ dungeonId: 1, difficulty: 0, bossX: 1, bossY: 2 })
    await new Promise((r) => setTimeout(r, 0))
    await h.engine.onDungeonRoom({ x: 1, y: 0, mapId: 4, monsters: [], cleared: false, objects: [], hellEnabled: false }, 60)
    h.engine.drops = [drop(401)]
    h.engine.pMotion = 'stay'
    h.engine.onItemPickedUpPacket(401, false, 0, 10002, 10002, h.pctx.selfRig)
    assert.equal(h.engine.pPickupAnimActive, true)
    h.engine.stepDungeon(100, h.snap(), h.pctx)
    assert.equal(h.engine.pPickupAnimMs, 100, 'stepDungeon 推进 overlay 100ms')
    assert.equal(h.engine.pPickupAnimActive, true)
    assert.equal(h.engine.pMotion, 'stay', 'overlay 不改 pMotion')
    h.engine.stepDungeon(100, h.snap(), h.pctx)
    assert.equal(h.engine.pPickupAnimActive, false, '200ms → 结束')
    assert.equal(h.engine.pPickupAnimMs, 0)
    assert.equal(h.engine.pPickupAnimTotalMs, 0)
    assert.deepEqual(h.engine.drops, [])
  } finally {
    h.restore()
  }
})

/* ============================== 源码接线锚点 ============================== */

test('t103 源码接线：stepDungeon 调 tickPickupAnim；绘制点 pickupActive 时 motion 用 getitem 替换 pMotion；main 透传 actorId/selfActorId/selfRig', () => {
  assert.match(SRC_ENGINE, /this\.tickPickupAnim\(dtMs\)/, 'stepDungeon 开头推进拾取动作')
  assert.match(SRC_ENGINE, /const pickupActive = this\.pPickupAnimActive && pctx\.selfRig\.readyMotions\.has\('getitem'\)/, '仅 getitem 预载完成后替换绘制')
  assert.match(SRC_ENGINE, /pickupActive \? 'getitem' : this\.pMotion/, 'getitem 动作替换 pMotion（不改状态）')
  assert.match(SRC_ENGINE, /this\.pPickupAnimActive = true/, '0:39 self 触发')
  assert.match(SRC_MAIN, /onItemPickedUp: \(objId, actorId, isGold, goldAmount\) => \{/, 'main 不再丢弃 actorId')
  assert.match(SRC_MAIN, /onItemPickedUpPacket\(objId, isGold, goldAmount, actorId, this\.selfActorId, this\.selfRig\)/, '透传 actorId/selfActorId/selfRig')
})
