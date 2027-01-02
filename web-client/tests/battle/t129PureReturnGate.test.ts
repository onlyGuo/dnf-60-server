// t129（round-18 R18-F1 补测）：真实 PvfDungeonEngine.stepDungeon tick 驱动两动作 action-only 怪
// （foreman 型：[attack action] 2、[cooltime] [3500,1000]、无 SET ACTION），把 Action.ai 文本换成纯 `[return] int`：
//  - 纯 `[return] -1`（skillChecks=[]）→ 首 tick（Action.ai 异步加载前）发起动作 0；加载完成（ready=true）后不再发起新攻击
//    （240 tick 内 launches=0；已进行的动作 0 仍播完、冷却照旧写回，仅 veto 阻止再次发起）；
//  - 纯 `[return] 0` / `[return] 1` → allow：加载后仍按 [cooltime] 轮转继续发起（动作 0 → 动作 1）；
//  - 对照：foreman 真实 Action.ai（unknown）仍轮转（见 t124EngineRotation.test.ts）。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t129PureReturnGate.test.ts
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
  name: 'foreman_t129',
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

interface Harness {
  engine: any
  mob: any
  pctx: any
  reads: string[]
  restore: () => void
}

async function boot(aiText: string): Promise<Harness> {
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
      if (p === 'monster/t124/ai/action.ai') return aiText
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
  const origWarn = console.warn
  console.warn = () => {}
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
    return { engine, mob, pctx, reads, restore: () => (console.warn = origWarn) }
  } catch (e) {
    console.warn = origWarn
    throw e
  }
}

test('T129-ENGINE-PURE-RETURN-VETO：纯 [return] -1（skillChecks=[]）加载后 240 tick 内不再发起新攻击（仍播完已发起的动作 0）', async () => {
  const h = await boot('[ai pattern]\n[return] -1\n[/ai pattern]\n')
  try {
    const { engine, mob, pctx } = h
    const place = (): void => {
      engine.px = mob.x + 10
      engine.py = mob.y
      engine.pz = 0
    }
    place()
    engine.stepDungeon(DT, snap(), pctx)
    assert.equal(mob.state, 'attack', '首 tick（Action.ai 尚未异步加载）发起动作 0')
    assert.equal(mob.attackActionIndex, 0)
    await new Promise((r) => setTimeout(r, 0))
    assert.ok(h.reads.includes('monster/t124/ai/action.ai'), 'readPvfText 按完整路径懒加载 Action.ai')
    assert.ok(mob.actionAiProgram, 'Action.ai 已解析并回填')
    assert.equal(mob.actionAiProgram.ready, true, '纯 [return] -1 → ready=true')
    assert.deepEqual(mob.actionAiProgram.skillChecks, [], 'skillChecks=[]（纯常量程序，不是「已检查冷却」）')

    let prev = mob.state
    let launches = 0
    let attackFrames = 0
    let sawPositiveCd0 = false
    for (let i = 0; i < 240; i++) {
      place()
      engine.stepDungeon(DT, snap(), pctx)
      if (mob.state === 'attack') {
        attackFrames++
        if (prev !== 'attack') launches++
      }
      if (mob.skillCooldownsMs[0] > 0) sawPositiveCd0 = true
      prev = mob.state
    }
    assert.equal(launches, 0, '纯 [return] -1：加载后 240 tick 内不得发起新攻击（launches=0）')
    assert.ok(attackFrames > 0, '已在进行的动作 0 仍会播完（不被立即打断）')
    assert.notEqual(mob.state, 'attack', '240 tick 结束时不在 attack（veto 回退 stay/move）')
    assert.ok(sawPositiveCd0, '动作 0 结束仍写回 [cooltime][0]=3500（冷却照旧计时，仅 veto 阻止再次发起）')
  } finally {
    h.restore()
  }
})

test('T129-ENGINE-PURE-RETURN-ALLOW：纯 [return] 0 / 1（skillChecks=[]）→ allow，加载后仍按冷却轮转发起（动作 0 → 动作 1）', async () => {
  for (const v of [0, 1]) {
    const h = await boot(`[ai pattern]\n[return] ${v}\n[/ai pattern]\n`)
    try {
      const { engine, mob, pctx } = h
      const place = (): void => {
        engine.px = mob.x + 10
        engine.py = mob.y
        engine.pz = 0
      }
      place()
      engine.stepDungeon(DT, snap(), pctx)
      assert.equal(mob.state, 'attack', `纯 [return] ${v}：首 tick 发起动作 0`)
      await new Promise((r) => setTimeout(r, 0))
      assert.equal(mob.actionAiProgram.ready, true, `纯 [return] ${v} → ready=true`)
      assert.deepEqual(mob.actionAiProgram.skillChecks, [])
      let prev = mob.state
      let launches = 0
      let seenAction1 = false
      for (let i = 0; i < 240; i++) {
        place()
        engine.stepDungeon(DT, snap(), pctx)
        if (mob.state === 'attack' && prev !== 'attack') launches++
        if (mob.state === 'attack' && mob.attackActionIndex === 1) seenAction1 = true
        prev = mob.state
      }
      assert.ok(launches > 0, `纯 [return] ${v} allow → 加载后仍会发起新攻击（实际 launches=${launches}）`)
      assert.equal(seenAction1, true, `纯 [return] ${v} allow → 动作 0 结束后轮转到动作 1`)
    } finally {
      h.restore()
    }
  }
})

test('T129-ENGINE-CONTROL-UNKNOWN：foreman 真实 Action.ai（unknown）仍轮转（对照，确保 above 不是 harness 失效）', async () => {
  const h = await boot(FOREMAN_AI)
  try {
    const { engine, mob, pctx } = h
    const place = (): void => {
      engine.px = mob.x + 10
      engine.py = mob.y
      engine.pz = 0
    }
    place()
    engine.stepDungeon(DT, snap(), pctx)
    assert.equal(mob.state, 'attack')
    await new Promise((r) => setTimeout(r, 0))
    assert.equal(mob.actionAiProgram.ready, false, 'foreman Action.ai unknown（不门控）')
    let prev = mob.state
    let launches = 0
    let seenAction1 = false
    for (let i = 0; i < 60; i++) {
      place()
      engine.stepDungeon(DT, snap(), pctx)
      if (mob.state === 'attack' && prev !== 'attack') launches++
      if (mob.state === 'attack' && mob.attackActionIndex === 1) seenAction1 = true
      prev = mob.state
    }
    assert.ok(launches > 0, `foreman unknown → 仍发起新攻击（实际 launches=${launches}）`)
    assert.equal(seenAction1, true, 'foreman unknown → 轮转到动作 1')
  } finally {
    h.restore()
  }
})