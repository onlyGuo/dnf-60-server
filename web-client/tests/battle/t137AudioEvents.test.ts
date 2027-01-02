// t137（P0 音效第一批）：引擎级事件接线 + GameAudio 行为。
// 覆盖：怪物出现/攻击发起/受击/死亡音效；玩家受击/死亡/跳跃/挥砍标签；`.atk hit wav` 命中；
//       `.ani` VFX 帧 sound 只播一次（同帧不重复）；GameAudio RANDOM 先选变体再缓存、unlock 失败可重试。
// 说明：事件精确触发帧/音量/延迟等为 [待证]（PC 未动态实测）；本测试只断言「按状态机事件播放了正确标签」。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t137AudioEvents.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PvfDungeonEngine } from '../../src/dungeonEngine.ts'
import { GameAudio } from '../../src/audio.ts'
import { A12_BASELINE_PROFILE } from '../../src/data-pvf/index.ts'
import { parseAudioXml, resolveAudioTagVariant } from '../../src/data-pvf/audioXml.ts'

const P = A12_BASELINE_PROFILE as any
const DT = 1000 / 60
const here = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url))
const subsetXml = fs.readFileSync(here('../data-pvf/fixtures/t137/audio-subset.xml'), 'utf8')

const anis = new Map<string, any>()
const mkAni = (path: string, totalMs: number, frames?: any[]): void => {
  anis.set(path, {
    path,
    images: [],
    loop: false,
    shadow: true,
    frames: frames ?? [{ imageIndex: 0, spriteIndex: 0, posX: 0, posY: 0, delayMs: totalMs, attackBoxes: [], damageBoxes: [] }],
    totalMs,
  })
}
mkAni('monster/t137/animation/stay.ani', 200)
mkAni('monster/t137/animation/attack1.ani', 600)

const baseMobDef: any = {
  monsterId: 10103,
  name: 'foreman_t137',
  width: 40,
  depth: 10,
  floatingHeight: 0,
  isRanged: false,
  weight: 45000,
  hitRecovery: 500,
  moveSpeed: 300,
  attackDelayMs: 1500,
  sight: 300,
  faceIcon: null,
  anis: {
    stay: 'monster/t137/animation/stay.ani',
    move: 'monster/t137/animation/stay.ani',
    attack: 'monster/t137/animation/attack1.ani',
    damage: '',
    damage2: '',
    down: '',
    overturn: '',
  },
  parsed: { width: 40, depth: 10 },
  attackInfoPaths: [],
  attackActionPaths: ['Action/Attack1.act'],
  attackActionAnis: ['monster/t137/animation/attack1.ani'],
  attackActionAttackIndex: [undefined],
  attackSpeed: 1000,
  appearSound: 'R_BASHI_MEET',
  attackSound: 'GOLEM_ATK',
  damageSound: 'R_GOBLIN_DMG',
  dieSound: 'R_GOBLIN_DIE',
}

function snap(extra: { justPressed?: string[] } = {}): any {
  return {
    mask: 0,
    justPressedCodes: new Set(extra.justPressed ?? []),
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
  }
}

interface Made {
  engine: any
  mob: any
  pctx: any
  calls: Array<{ fn: string; args: any[] }>
  bgm: string[]
}

async function makeEngine(opts: { mobDef?: any; hitWav?: string; mobX?: number; playerRight?: boolean } = {}): Promise<Made> {
  const mobDef = { ...baseMobDef, ...(opts.mobDef ?? {}) }
  const mobX = opts.mobX ?? 60
  const map = {
    width: 896,
    minY: 0,
    maxY: 480,
    walkRects: [{ x: 16, y: 156, w: 864, h: 184 }],
    pathgatePos: [[16, 234], [880, 234], [448, 156], [448, 340]],
    pvfMonsters: [{ mobId: 10103, champType: 0, x: mobX, y: 240, z: 0, isBoss: false, spawnIndex: 0, tags: ['normal'] }],
    breakables: [],
    sounds: [],
  }
  const tags = parseAudioXml(subsetXml)
  const res: any = {
    getCachedAni: (p: string) => anis.get(p),
    readAnis: async () => new Map(),
    loadImg: async () => null,
    readPvfText: async () => null,
    pickBgmTagFromMapSounds: () => null,
    resolveAudioTagVariant: (t: string) => resolveAudioTagVariant(tags as any, t),
  }
  const catalog: any = {
    jobs: new Map(),
    loadDungeonRoomMap: async () => map,
    loadMonsterDef: async () => mobDef,
    ensureMonsterIndex: async () => new Map([[10103, 'monster/t137/test.mob']]),
    loadPvfAtk: async () => null,
    peekPvfAtk: (path: string) => (path ? { hitWav: opts.hitWav ?? '', damageReaction: 'damage', liftUp: 0, damageBonus: 0, pushAside: 0 } : null),
    loadDungeonDef: async () => null,
    preloadEffectAnis: async () => undefined,
    ensurePaperdollMotion: async () => undefined,
    peekSkillCombatSpec: () => null,
    loadSkillCombatSpec: async () => null,
    getItemIcon: async () => null,
  }
  const tooltip: any = { peekSkill: () => null }
  const calls: Array<{ fn: string; args: any[] }> = []
  const bgm: string[] = []
  const audio: any = {
    playBgmTag: (t: string) => {
      bgm.push(t)
    },
    playSfxTag: (t: string, v?: number) => {
      calls.push({ fn: 'playSfxTag', args: [t, v] })
    },
  }
  const baseClient: any = {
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
  const client: any = new Proxy(baseClient, { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => {}) })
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
    selfRig: null,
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
    onModifyHpMp: (hp: number) => {
      pctx.hpCur = hp
    },
    onToast: () => {},
  }
  const engine = new PvfDungeonEngine({} as any, {} as any, res, catalog, tooltip, audio, client)
  engine.setVersionProfile(P as any)
  engine.onDungeonInfo({ dungeonId: 1, difficulty: 0, bossX: 1, bossY: 2 })
  await new Promise((r) => setTimeout(r, 0))
  await engine.onDungeonRoom({
    x: 1,
    y: 0,
    cleared: false,
    mapId: 4,
    monsters: [{ spawnIndex: 0, objId: 501, monsterId: 10103, level: 1, role: 0 }],
    objects: [],
    hellEnabled: false,
  } as any)
  const mob = engine.monsters[0]
  if (opts.playerRight !== false) {
    engine.px = mob.x + 10
    engine.py = mob.y
    engine.pz = 0
  }
  return { engine, mob, pctx, calls, bgm }
}

function sfxCalls(made: Made): string[] {
  return made.calls.filter((c) => c.fn === 'playSfxTag').map((c) => c.args[0])
}

test('T137-SPAWN-APPEAR：怪物出生 → [appear sound]', async () => {
  const orig = console.warn
  console.warn = () => {}
  try {
    const m = await makeEngine()
    assert.ok(sfxCalls(m).includes('R_BASHI_MEET'), 'appearSound 在出生时播放')
  } finally {
    console.warn = orig
  }
})

test('T137-HIT-WAV + MOB-DAMAGE：玩家命中成功 → 所用 .atk hitWav + 怪物 [damage sound]；不致死不播 dieSound', async () => {
  const orig = console.warn
  console.warn = () => {}
  try {
    const m = await makeEngine({ hitWav: 'AXE_HIT' })
    m.calls.length = 0
    m.mob.hp = 100000
    m.engine.damageSingleMonster(m.mob, 100, 0, 0, 'damage', m.pctx, undefined, 'AXE_HIT')
    const calls = sfxCalls(m)
    assert.ok(calls.includes('AXE_HIT'), '命中播 .atk hitWav')
    assert.ok(calls.includes('R_GOBLIN_DMG'), '怪物受击播 [damage sound]')
    assert.ok(!calls.includes('R_GOBLIN_DIE'), '未死亡不播 dieSound')
  } finally {
    console.warn = orig
  }
})

test('T137-MOB-DIE：致死 → 播 [die sound]（不播 damageSound）；无 hitWav 时不播命中音', async () => {
  const orig = console.warn
  console.warn = () => {}
  try {
    const m = await makeEngine()
    m.calls.length = 0
    m.mob.hp = 1
    m.engine.damageSingleMonster(m.mob, 9999, 0, 0, 'damage', m.pctx, undefined, '')
    const calls = sfxCalls(m)
    assert.equal(m.mob.state, 'dead')
    assert.ok(calls.includes('R_GOBLIN_DIE'), '致死播 [die sound]')
    assert.ok(!calls.includes('R_GOBLIN_DMG'), '致死不播 damageSound')
    assert.ok(!calls.includes('AXE_HIT'), 'hitWav 空不播')
    assert.ok(!calls.includes('R_GOBLIN_DIE') || calls.filter((c) => c === 'R_GOBLIN_DIE').length === 1, '死亡音一次')
  } finally {
    console.warn = orig
  }
})

test('T137-PLAYER-JUMP：C 键起跳 → SM_JUMP（job0）', async () => {
  const orig = console.warn
  console.warn = () => {}
  try {
    const m = await makeEngine()
    m.calls.length = 0
    m.engine.stepDungeon(DT, snap({ justPressed: ['KeyC'] }), m.pctx)
    assert.ok(sfxCalls(m).includes('SM_JUMP'), '起跳播 SM_JUMP')
    // t142（R20-F2）：暗夜使者（job6）TF_JUMP 真实存在（audio.xml L1547）→ 起跳播 TF_JUMP（旧断言「无标签不播」为误判，已更正）
    m.calls.length = 0
    m.pctx.selfJob = 6
    m.engine.pz = 0
    m.engine.pvz = 0
    m.engine.activeAction = null
    m.engine.stepDungeon(DT, snap({ justPressed: ['KeyC'] }), m.pctx)
    assert.ok(sfxCalls(m).includes('TF_JUMP'), 'job6 起跳播 TF_JUMP（R20-F2 修复）')
  } finally {
    console.warn = orig
  }
})

test('T137-PLAYER-SWING：普攻挥砍起手 → R_SM_ATK（圣职者按连段 R_PR_ATK_0x）', async () => {
  const orig = console.warn
  console.warn = () => {}
  try {
    const m = await makeEngine()
    m.calls.length = 0
    m.engine.performNormalAttack(m.pctx)
    assert.ok(sfxCalls(m).includes('R_SM_ATK'), 'job0 挥砍起手 R_SM_ATK')
    m.calls.length = 0
    m.pctx.selfJob = 4
    m.engine.comboStep = 0
    m.engine.performNormalAttack(m.pctx)
    assert.ok(sfxCalls(m).includes('R_PR_ATK_01'), '圣职者第一段 R_PR_ATK_01')
    m.calls.length = 0
    m.engine.comboStep = 1
    m.engine.performNormalAttack(m.pctx)
    assert.ok(sfxCalls(m).includes('R_PR_ATK_02'), '圣职者第二段 R_PR_ATK_02')
  } finally {
    console.warn = orig
  }
})

test('T137-MONSTER-ATTACK-SOUND：怪物发起攻击 → [attack sound]', async () => {
  const orig = console.warn
  console.warn = () => {}
  try {
    const m = await makeEngine()
    m.mob.aiCooldownMs = 0
    m.calls.length = 0
    m.engine.stepDungeon(DT, snap(), m.pctx)
    assert.equal(m.mob.state, 'attack', '怪物发起攻击')
    assert.ok(sfxCalls(m).includes('GOLEM_ATK'), '攻击发起播 [attack sound]')
  } finally {
    console.warn = orig
  }
})

test('T137-PLAYER-HURT：怪物攻击命中玩家 → 怪物 .atk hitWav + 玩家受击 R_SM_DMG', async () => {
  const orig = console.warn
  console.warn = () => {}
  try {
    const m = await makeEngine({ hitWav: 'AXE_HIT' })
    // 夹具 [attack info] 为空 → 怪物攻击 `.atk` 路径为空；这里显式给一条路径（peekPvfAtk 返回 hitWav=AXE_HIT）
    m.mob.attackAtkPath = 'monster/t137/attack.atk'
    // 让攻击立刻发生并命中：怪物贴近玩家、冷却就绪
    m.mob.aiCooldownMs = 0
    m.engine.px = m.mob.x + 10
    m.engine.py = m.mob.y
    m.engine.invulnMs = 0
    const hp0 = m.pctx.hpCur
    m.calls.length = 0
    for (let i = 0; i < 90 && m.pctx.hpCur === hp0; i++) m.engine.stepDungeon(DT, snap(), m.pctx)
    assert.ok(m.pctx.hpCur < hp0, '玩家受到怪物攻击伤害')
    const calls = sfxCalls(m)
    assert.ok(calls.includes('R_SM_DMG'), '玩家受击播 R_SM_DMG')
    assert.ok(calls.includes('AXE_HIT'), '怪物攻击命中播 .atk hitWav')
  } finally {
    console.warn = orig
  }
})

test('T137-ANI-FRAME-SOUND：.ani VFX 帧 sound 进入带声帧播一次（同帧多 tick 不重复）；换帧再播', async () => {
  const orig = console.warn
  console.warn = () => {}
  try {
    const path = 'fx/t137/sound.ani'
    mkAni(path, 300, [
      { imageIndex: 0, spriteIndex: 0, posX: 0, posY: 0, delayMs: 100, sound: 'FX_A', attackBoxes: [], damageBoxes: [] },
      { imageIndex: 0, spriteIndex: 0, posX: 0, posY: 0, delayMs: 100, sound: '', attackBoxes: [], damageBoxes: [] },
      { imageIndex: 0, spriteIndex: 0, posX: 0, posY: 0, delayMs: 100, sound: 'FX_B', attackBoxes: [], damageBoxes: [] },
    ])
    const m = await makeEngine()
    m.calls.length = 0
    m.engine.aniVfxs.push({ anis: [path], x: 0, y: 0, z: 0, flipX: false, elapsedMs: 0, maxLifeMs: 300 })
    // 帧 0（0..100ms）带 FX_A：多次 tick 只播一次
    for (let i = 0; i < 4; i++) m.engine.stepDungeon(DT, snap(), m.pctx)
    assert.equal(sfxCalls(m).filter((c) => c === 'FX_A').length, 1, '同帧多次 tick 只播一次 FX_A')
    // 推进到帧 1（无声）→ 不播；帧 2（200..300ms）→ FX_B
    for (let i = 0; i < 8; i++) m.engine.stepDungeon(DT, snap(), m.pctx)
    assert.equal(sfxCalls(m).filter((c) => c === 'FX_A').length, 1, 'FX_A 仍未重复')
    assert.equal(sfxCalls(m).filter((c) => c === 'FX_B').length, 1, '帧 2 带声帧播一次 FX_B')
  } finally {
    console.warn = orig
  }
})

/* ============================== GameAudio：RANDOM 先选变体再缓存 / unlock 重试 ============================== */

class FakeGain {
  gain = { value: 0 }
  connect(): void {}
}
class FakeSource {
  buffer: any = null
  loop = false
  connect(): void {}
  start(): void {}
  stop(): void {}
}
class FakeCtx {
  destination = {}
  state = 'suspended'
  createGain(): FakeGain {
    return new FakeGain()
  }
  createBufferSource(): FakeSource {
    return new FakeSource()
  }
  resume(): Promise<void> {
    this.state = 'running'
    return Promise.resolve()
  }
  decodeAudioData(_b: ArrayBuffer): Promise<any> {
    return Promise.resolve({ fake: true })
  }
  close(): Promise<void> {
    return Promise.resolve()
  }
}

test('T137-AUDIO-RANDOM-CACHE：RANDOM 标签先按 PROB 选变体再请求/缓存——两个不同变体各自加载，且从不以 R_ SM_ATK 组名请求', async () => {
  const tags = parseAudioXml(subsetXml) as any
  const seq = [0.0, 0.5] // 0.0→SM_ATK_01；0.5→SM_ATK_02
  const loaded: string[] = []
  const res: any = {
    resolveAudioTagVariant: (t: string) => resolveAudioTagVariant(tags, t, () => seq.shift() ?? 0),
    loadAudio: async (t: string) => {
      loaded.push(t)
      return { kind: 'sfx', buf: new ArrayBuffer(8), tag: t }
    },
  }
  const orig = (globalThis as any).AudioContext
  ;(globalThis as any).AudioContext = FakeCtx
  try {
    const g = new GameAudio(res)
    await g.unlock()
    assert.equal(g.enabled, true)
    await g.playSfxTag('R_SM_ATK')
    await g.playSfxTag('R_SM_ATK')
    assert.deepEqual(loaded, ['SM_ATK_01', 'SM_ATK_02'], '两次 RANDOM 选到不同变体 → 各请求一次具体标签')
    assert.ok(!loaded.includes('R_SM_ATK'), '不得以 RANDOM 组名请求/缓存（旧实现永远同一变体）')
    // 同变体缓存命中：再播 SM_ATK_01 不再请求
    await g.playSfxTag('SM_ATK_01')
    assert.equal(loaded.length, 2, '已解码的同变体直接命中缓存')
  } finally {
    ;(globalThis as any).AudioContext = orig
  }
})

test('T137-AUDIO-UNLOCK-RETRY：无 AudioContext 时 unlock 不抛错、保持 disabled、计数并在下次成功解锁', async () => {
  const orig = (globalThis as any).AudioContext
  const origWarn = console.warn
  console.warn = () => {}
  try {
    delete (globalThis as any).AudioContext
    const g = new GameAudio({ loadAudio: async () => null, resolveAudioTagVariant: (t: string) => t } as any)
    await assert.doesNotReject(async () => {
      await g.unlock()
    })
    assert.equal(g.enabled, false, '失败不置 enabled')
    assert.equal(g.unlockFailures, 1)
    assert.ok(g.unlockLastError.length > 0, '记录错误')
    ;(globalThis as any).AudioContext = FakeCtx
    await g.unlock()
    assert.equal(g.enabled, true, '下次手势重试成功')
    assert.equal(g.unlockFailures, 1, '成功后计数保持不变')
  } finally {
    ;(globalThis as any).AudioContext = orig
    console.warn = origWarn
  }
})

test('T137-AUDIO-SETENABLED：关闭设置 → enabled=false；开启走 unlock', async () => {
  const orig = (globalThis as any).AudioContext
  const origWarn = console.warn
  console.warn = () => {}
  try {
    ;(globalThis as any).AudioContext = FakeCtx
    const g = new GameAudio({ loadAudio: async () => null, resolveAudioTagVariant: (t: string) => t } as any)
    await g.unlock()
    assert.equal(g.enabled, true)
    const r = await g.setEnabled(false)
    assert.equal(r, false)
    assert.equal(g.enabled, false)
    await g.setEnabled(true)
    assert.equal(g.enabled, true)
  } finally {
    ;(globalThis as any).AudioContext = orig
    console.warn = origWarn
  }
})

test('T137-AUDIO-INFLIGHT-KIND：同一标签同时被 BGM 与 SFX 请求 → 各自独立加载（inflight 按 kind 分键，旧实现串用）', async () => {
  const orig = (globalThis as any).AudioContext
  const origWarn = console.warn
  console.warn = () => {}
  try {
    ;(globalThis as any).AudioContext = FakeCtx
    const resolutions: Array<() => void> = []
    const requested: string[] = []
    const res: any = {
      resolveAudioTagVariant: (t: string) => t,
      loadAudio: (t: string) => {
        requested.push(t)
        return new Promise((resolve) => {
          resolutions.push(() => resolve({ kind: 'sfx', buf: new ArrayBuffer(8), tag: t }))
        })
      },
    }
    const g = new GameAudio(res)
    await g.unlock()
    const pBgm = g.playBgmTag('SHARED_TAG')
    const pSfx = g.playSfxTag('SHARED_TAG')
    await new Promise((r) => setTimeout(r, 0))
    assert.equal(requested.length, 2, 'BGM 与 SFX 各发起一次加载（旧实现共享 inflight → 1 次且类型串用）')
    for (const r of resolutions) r()
    await Promise.all([pBgm, pSfx])
  } finally {
    ;(globalThis as any).AudioContext = orig
    console.warn = origWarn
  }
})
