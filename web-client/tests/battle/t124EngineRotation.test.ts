// t124 引擎级行为测试：真实 PvfDungeonEngine.stepDungeon tick 驱动两动作怪（action-only + [attack action] 2 + [cooltime] [3500,1000]）：
//  - 首 tick 发起动作 0（[attack action][0]）；
//  - 动作 0 结束后写回 skillCooldownsMs[0]=3500，下一轮从 lastActionIndex=0 → +1 选动作 1（不再固定 [0]）；
//  - Action.ai 懒加载：`[ai pattern]` 各难度一致 → 相对 .mob 解析路径；foreman 真实 action.ai 含 is target in attack area → unknown 不门控；
//  - 验证实际 tick 下每 tick 递减每技能冷却、状态切换（attack→stay→attack）。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t124EngineRotation.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PvfDungeonEngine } from '../../src/dungeonEngine.ts'
import { A12_BASELINE_PROFILE } from '../../src/data-pvf/index.ts'

const FIX = (name: string): string => fs.readFileSync(fileURLToPath(new URL('../data-pvf/fixtures/' + name, import.meta.url)), 'utf8')
const P = A12_BASELINE_PROFILE
const DT = 1000 / 60
const FOREMAN_AI = FIX('t124/foreman-action.ai.txt')

const anis = new Map<string, any>()
const mkAni = (path: string, totalMs: number): void => {
  anis.set(path, {
    path,
    images: [],
    loop: false,
    shadow: true,
    frames: [{ imageIndex: 0, spriteIndex: 0, posX: 0, posY: 0, delayMs: totalMs, attackBoxes: [], damageBoxes: [] }],
    totalMs,
  })
}
mkAni('monster/t124/animation/stay.ani', 200)
mkAni('monster/t124/animation/attack1.ani', 600)
mkAni('monster/t124/animation/combo_attack.ani', 300)

const mobDef: any = {
  monsterId: 10103,
  name: 'foreman_t124',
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
    stay: 'monster/t124/animation/stay.ani',
    move: 'monster/t124/animation/stay.ani',
    attack: 'monster/t124/animation/attack1.ani',
    damage: '',
    damage2: '',
    down: '',
    overturn: '',
  },
  parsed: { width: 40, depth: 10 },
  attackInfoPaths: [],
  attackActionPaths: ['Action/Attack1.act', 'Action/Combo_Attack.act'],
  attackActionAnis: ['monster/t124/animation/attack1.ani', 'monster/t124/animation/combo_attack.ani'],
  attackActionAttackIndex: [undefined, undefined],
  cooltimeMs: [3500, 1000],
  attackSpeed: 1000,
  aiPattern: { normal: ['ai/Event.ai', 'ai/Action.ai'], expert: ['ai/Event.ai', 'ai/Action.ai'] },
}

function snap(): any {
  return {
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
  }
}

test('T124-ENGINE-ROTATION：真实 tick 下 foreman 两动作轮转（动作 0 冷却后 → 动作 1）+ 每次冷却写回对应索引 + Action.ai 懒加载', async () => {
  const map = {
    width: 896,
    minY: 0,
    maxY: 480,
    walkRects: [{ x: 16, y: 156, w: 864, h: 184 }],
    pathgatePos: [[16, 234], [880, 234], [448, 156], [448, 340]],
    pvfMonsters: [{ mobId: 10103, champType: 0, x: 320, y: 240, z: 0, isBoss: false, spawnIndex: 0, tags: ['normal'] }],
    breakables: [],
    sounds: [],
  }
  const reads: string[] = []
  const res: any = {
    getCachedAni: (p: string) => anis.get(p),
    readAnis: async () => new Map(),
    loadImg: async () => null,
    readPvfText: async (p: string) => {
      reads.push(p)
      if (p === 'monster/t124/ai/action.ai') return FOREMAN_AI
      return null
    },
  }
  const catalog: any = {
    jobs: new Map(),
    loadDungeonRoomMap: async () => map,
    loadMonsterDef: async () => mobDef,
    ensureMonsterIndex: async () => new Map([[10103, 'monster/t124/test.mob']]),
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
  const client: any = new Proxy(baseClient, {
    get: (t, k) => (k in t ? t[k as keyof typeof t] : () => {}),
  })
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
    onModifyHpMp: () => {},
    onToast: () => {},
  }
  const warns: string[] = []
  const origWarn = console.warn
  console.warn = (...a: any[]) => warns.push(a.map((x) => (typeof x === 'string' ? x : String(x))).join(' '))
  try {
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
    const mob: any = engine.monsters[0]
    assert.ok(mob, '怪物生成')
    assert.equal(mob.actionAiPath, 'monster/t124/ai/action.ai', '[ai pattern] 一致 → 相对 .mob 解析 Action.ai 完整路径')
    assert.equal(mob.skillCooldownsMs.length, 2, '每技能冷却槽位 = [cooltime] 长度')

    // 玩家贴近（在 reach 内）：首 tick 发起动作 0
    const place = (): void => {
      engine.px = mob.x + 10
      engine.py = mob.y
      engine.pz = 0
    }
    place()
    engine.stepDungeon(DT, snap(), pctx)
    assert.equal(mob.state, 'attack', '首 tick 进入 attack')
    assert.equal(mob.attackActionIndex, 0, '动作 [0]')
    assert.equal(mob.attackIndex, 0, 'foreman 无 SET ACTION → 索引=动作序号 0')
    assert.equal(mob.lastAttackActionIndex, 0)

    // Action.ai 懒加载（Promise 微任务）：真实 foreman action.ai 含 is target in attack area → unknown（不求值/不门控）
    await new Promise((r) => setTimeout(r, 0))
    assert.ok(reads.includes('monster/t124/ai/action.ai'), 'readPvfText 按完整路径懒加载 Action.ai')
    assert.ok(mob.actionAiProgram, 'Action.ai 已解析并回填')
    assert.equal(mob.actionAiProgram.ready, false, 'foreman Action.ai 含不支持条件 → unknown（不门控）')

    // 动作 0（600ms）结束：写回 skillCooldownsMs[0]=3500；下一轮从 last=0 → +1 起选动作 1（冷却 0）
    let action1Tick = -1
    for (let i = 0; i < 60; i++) {
      place()
      engine.stepDungeon(DT, snap(), pctx)
      if (action1Tick < 0 && mob.state === 'attack' && mob.attackActionIndex === 1) action1Tick = i
    }
    assert.ok(action1Tick >= 0, '动作 0 冷却后轮转到动作 1（不再固定 [0]）')
    assert.equal(mob.attackIndex, 1, '动作 1 无 SET ACTION → 索引=动作序号 1')
    assert.equal(mob.lastAttackActionIndex, 1)
    assert.ok(
      (mob as any).skillCooldownsMs[0] > 0,
      `动作 0 的独立冷却（[cooltime][0]=3500）已写回并在递减；实际 ${mob.skillCooldownsMs[0]}`,
    )
  } finally {
    console.warn = origWarn
  }
})