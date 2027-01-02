// t62（P0，t57 审计 A-01 / B-06 / E-13 引擎侧）行为级测试：
//  A-01：Boss 判定只认协议 role===3（撤销「Boss 房最后一只怪 = Boss」自造兜底）；
//        HP（computeMonsterMaxHp 仅 role===3 应用 bossMul）与显示/目标/评分（live.role）同源。
//  B-06：消耗品 1:47 成功 ack 后才应用；失败不预加/不回滚；成功按 PVF 数值恢复并扣 1 个；
//        PVF 数值未就绪/缺失 → 显式回退 35% + 告警。
//  E-13：PVF stackable 数值接口（t61 数据侧）在 main.ts 的 resolveConsumableValues 预留接入点；
//        数值语义（hpFlat/hpRatePermille/mpFlat/mpRatePermille）已由纯函数消费与校验。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t62-p0.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PvfDungeonEngine } from '../../src/dungeonEngine.ts'
import {
  A12_BASELINE_PROFILE,
  PROVISIONAL_FALLBACKS,
  computeMonsterMaxHp,
  resolveMonsterReach,
} from '../../src/data-pvf/index.ts'
import {
  CONSUMABLE_FALLBACK_RATE,
  consumableValuesFromPvf,
  describeStackableGates,
  resolveConsumableRecover,
  resolveStackableAck,
  resolveStackableWriteback,
} from '../../src/data/consumableEffect.ts'

const P = A12_BASELINE_PROFILE
const DT = 1000 / 60
const SRC_MAIN = fs.readFileSync(fileURLToPath(new URL('../../src/main.ts', import.meta.url)), 'utf8')
const SRC_ENGINE = fs.readFileSync(fileURLToPath(new URL('../../src/dungeonEngine.ts', import.meta.url)), 'utf8')

const mobDef: any = {
  monsterId: 100,
  name: 'goblin',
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
  anis: { stay: '', move: '', attack: '', damage: '', damage2: '', down: '', overturn: '' },
  parsed: { width: 40, depth: 10 },
  attackInfoPaths: [],
  attackSpeed: 400,
  hpMaxMultiplier: 70,
}

const map = {
  width: 896,
  minY: 0,
  maxY: 480,
  walkRects: [{ x: 16, y: 156, w: 864, h: 184 }],
  pathgatePos: [[16, 234], [880, 234], [448, 156], [448, 340]],
  pvfMonsters: [{ mobId: 100, champType: 0, x: 320, y: 240, z: 0, isBoss: false, spawnIndex: 0, tags: ['normal'] }],
  breakables: [],
  sounds: [],
}

interface Harness {
  engine: PvfDungeonEngine
  pctx: any
  warns: string[]
  useStackableCalls: Array<{ slot: number; wire: number }>
  hpEvents: number[]
  restore: () => void
}

function makeHarness(): Harness {
  const res: any = {
    getCachedAni: () => undefined,
    readAnis: async () => new Map(),
    loadImg: async () => null,
    readPvfText: async () => '',
  }
  const catalog: any = {
    jobs: new Map([[0, { width: 40, depth: 10 }], [2, { width: 40, depth: 10 }], [5, { width: 40, depth: 10 }]]),
    loadDungeonRoomMap: async () => map,
    loadMonsterDef: async () => mobDef,
    ensureMonsterIndex: async () => new Map([[100, 'monster/goblin/goblin.mob']]),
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
  const useStackableCalls: Array<{ slot: number; wire: number }> = []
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
    sendUseStackable: (slot: number, wire: number) => useStackableCalls.push({ slot, wire }),
    sendSelectCard: () => {},
    sendTutorialFlag: () => {},
  }
  const rig = {
    key: 'k',
    job: 0,
    titleName: '',
    weaponKey: '',
    layers: [],
    loadedMotions: new Set<string>(),
    readyMotions: new Set<string>(),
  }
  const hpEvents: number[] = []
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
    hpCur: 3000,
    hpMax: 5000,
    mpCur: 1000,
    mpMax: 2000,
    gold: 0,
    coins: 10,
    fatigueUsed: 0,
    fatigueMax: 0,
    bagItems: new Map(),
    quickSkills: new Map(),
    activeQuests: new Set(),
    onModifyHpMp: (hp: number, mp: number) => {
      pctx.hpCur = hp
      pctx.mpCur = mp
      hpEvents.push(hp)
    },
    onToast: () => {},
  }
  const warns: string[] = []
  const origWarn = console.warn
  console.warn = (...a: any[]) => warns.push(a.map((x) => (typeof x === 'string' ? x : String(x))).join(' '))
  const engine = new PvfDungeonEngine({} as any, {} as any, res, catalog, tooltip, audio, client)
  engine.setVersionProfile(P as any)
  return { engine, pctx, warns, useStackableCalls, hpEvents, restore: () => { console.warn = origWarn } }
}

function snap(keys: string[] = []): any {
  return {
    mask: 0,
    justPressedCodes: new Set(keys),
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

async function bootRoom(h: Harness, room: { x: number; y: number; role: number }[]): Promise<void> {
  h.engine.onDungeonInfo({ dungeonId: 1, difficulty: 0, bossX: 1, bossY: 2 })
  await new Promise((r) => setTimeout(r, 0))
  await h.engine.onDungeonRoom(
    {
      x: 1,
      y: 2,
      cleared: false,
      mapId: 4,
      monsters: room.map((r, i) => ({ spawnIndex: i, objId: 501 + i, monsterId: 100, level: 1, role: r.role })),
      objects: [],
      hellEnabled: false,
    },
    60,
  )
  for (const m of h.engine.monsters) {
    m.aiCooldownMs = 999999
    m.attackDidHit = true
  }
}

test('T62-A01-BOSS-ROOM-LAST-NORMAL：Boss 房最后一只普通怪（role 0/1/2）不再被标成 Boss，HP 无 bossMul（与普通怪一致）', async () => {
  for (const role of [0, 1, 2]) {
    const h = makeHarness()
    try {
      await bootRoom(h, [{ role: 0 }, { role }])
      const last = h.engine.monsters[h.engine.monsters.length - 1]
      assert.notEqual(last.role, 4, `role=${role} 的 Boss 房最后一只怪不得被标内部 Boss(4)`)
      assert.notEqual(last.role, 3, `role=${role} 的 Boss 房最后一只怪不得被标 role 3`)
      assert.equal(last.role, role, 'live.role 保持协议 role 原值（显示/目标/评分不按 Boss）')
      const caps = (h.engine as any).monsterCapsOf(last.def)
      const expected = computeMonsterMaxHp(P as any, 1, 0, role, 60, caps).maxHp
      assert.equal(last.hpMax, expected, `HP 与协议 role=${role} 的 computeMonsterMaxHp 同源（无 bossMul）`)
      if (role === 0) {
        const normal = computeMonsterMaxHp(P as any, 1, 0, 0, 60, caps).maxHp
        assert.equal(last.hpMax, normal, 'role 0 的 HP 等于普通怪（无 bossMul）')
      }
    } finally {
      h.restore()
    }
  }
})

test('T62-A01-ROLE3-BOSS：协议 role===3 的怪标为 Boss（live.role=4）且 HP 应用 bossMul；与普通怪 HP 差异 = 3.8 倍量级', async () => {
  const h = makeHarness()
  try {
    await bootRoom(h, [{ role: 0 }])
    const normal = h.engine.monsters[0]
    const caps = (h.engine as any).monsterCapsOf(normal.def)
    const normalHp = computeMonsterMaxHp(P as any, 1, 0, 0, 60, caps).maxHp
    assert.equal(normal.role, 0)
    assert.equal(normal.hpMax, normalHp, 'role 0 无 bossMul')

    const h2 = makeHarness()
    try {
      await bootRoom(h2, [{ role: 3 }])
      const boss = h2.engine.monsters[0]
      assert.equal(boss.role, 4, 'role===3 → 内部 Boss(4)（isBossRole(4)=true，显示/目标/血条按 Boss）')
      const bossCaps = (h2.engine as any).monsterCapsOf(boss.def)
      const bossHp = computeMonsterMaxHp(P as any, 1, 0, 3, 60, bossCaps).maxHp
      assert.equal(boss.hpMax, bossHp, 'role 3 的 HP 与 computeMonsterMaxHp(...,3,...) 同源（含 bossMul）')
      assert.ok(bossHp > normalHp, `Boss HP 应大于普通怪：${bossHp} vs ${normalHp}`)
    } finally {
      h2.restore()
    }
  } finally {
    h.restore()
  }
})

test('T62-A01-SOURCE：源码不再有「Boss 房末位即 Boss」兜底；isBoss 只取 role===3；HP 传入同一判定', () => {
  assert.ok(!SRC_ENGINE.includes('room.monsters.length - 1'), '自造兜底 i === room.monsters.length - 1 已删除')
  assert.ok(!/isBoss\s*=\s*sp\.role === 3 \|\|/.test(SRC_ENGINE), 'isBoss 不得再有 || 兜底')
  assert.ok(SRC_ENGINE.includes('const isBoss = sp.role === 3'), 'isBoss 只由协议 role===3 决定')
  assert.ok(
    SRC_ENGINE.includes('computeMonsterMaxHp(this.versionProfile, lv, this.activeDifficulty, isBoss ? 3 : sp.role, playerLevel, mobCaps)'),
    'HP 计算与 isBoss 同源（isBoss ? 3 : sp.role）',
  )
  assert.ok(SRC_ENGINE.includes('role: isBoss ? 4 : sp.role'), 'live.role 与 isBoss 同源')
})

test('T62-B06-NO-PREHEAL（引擎行为）：按下 Digit1 只发送 1:47 请求，不预加 HP/MP、不预飘字、不回调 onModifyHpMp', async () => {
  const h = makeHarness()
  try {
    await bootRoom(h, [{ role: 0 }])
    h.pctx.bagItems.set(3, { slot: 3, itemId: 1234, count: 2, icon: null })
    h.engine.px = 700
    h.engine.py = 240
    const beforeHp = h.pctx.hpCur
    const beforeMp = h.pctx.mpCur
    h.engine.stepDungeon(DT, snap(['Digit1']), h.pctx)
    assert.equal(h.useStackableCalls.length, 1, '按下 Digit1 发送一次 1:47')
    assert.deepEqual(h.useStackableCalls[0], { slot: 3, wire: 0 }, '1:47 参数：背包槽 3、wire 0')
    assert.equal(h.pctx.hpCur, beforeHp, '发送当 tick 不本地预加 HP（失败时不会白回血）')
    assert.equal(h.pctx.mpCur, beforeMp, '发送当 tick 不本地预加 MP')
    assert.equal(h.hpEvents.length, 0, '未调用 onModifyHpMp（无预加/无回滚需求）')
    const healTexts = ((h.engine as any).dmgTexts as any[]).filter((t) => t.isHeal)
    assert.equal(healTexts.length, 0, '发送当 tick 不预飘 +HP 文本（旧路径在发送时预飘字）')
    // 再 step 一 tick（无按键）确认仍无变化
    h.engine.stepDungeon(DT, snap(), h.pctx)
    assert.equal(h.pctx.hpCur, beforeHp)
    assert.equal(h.useStackableCalls.length, 1)
  } finally {
    h.restore()
  }
})

test('T62-B06-ACK-FAIL：1:47 失败 ack 不应用恢复（HP/MP 不变、背包数量不变、无回滚、无回退告警）', () => {
  const r = resolveStackableAck({ ok: false, count: 2, hpCur: 3000, hpMax: 5000, mpCur: 1000, mpMax: 2000, values: null })
  assert.equal(r.applied, false)
  assert.equal(r.hpCur, 3000)
  assert.equal(r.mpCur, 1000)
  assert.equal(r.countAfter, 2, '失败不扣数量')
  assert.equal(r.healHp, 0)
  assert.equal(r.healMp, 0)
  assert.equal(r.source, 'none')
  assert.deepEqual(r.warnings, [], '失败路径无回退告警（未应用任何数值）')
})

test('T62-B06-ACK-SUCCESS-PVF：成功 ack 按 PVF 数值（固定值+千分比）恢复并扣 1 个；与数值一致', () => {
  // hpFlat 300 + hpRatePermille 100 → 300 + round(5000×0.1)=500 → 800；mpFlat 50 + mpRate 250 → 50+500=550
  const r = resolveStackableAck({
    ok: true,
    count: 3,
    hpCur: 3000,
    hpMax: 5000,
    mpCur: 1000,
    mpMax: 2000,
    values: { hpFlat: 300, hpRatePermille: 100, mpFlat: 50, mpRatePermille: 250 },
  })
  assert.equal(r.applied, true)
  assert.equal(r.source, 'pvf', '按 PVF 数值 → source=pvf（不回退）')
  assert.equal(r.healHp, 800, 'healHp = hpFlat + round(hpMax×hpRatePermille/1000)')
  assert.equal(r.healMp, 550, 'healMp = mpFlat + round(mpMax×mpRatePermille/1000)')
  assert.equal(r.hpCur, 3800)
  assert.equal(r.mpCur, 1550)
  assert.equal(r.countAfter, 2, '成功 ack 扣 1 个（3→2）')
  // t68/BF-R4-01：PVF 语义（`%` 数字段/`+` 固定值）为 provisional 假设 → 必须显式告警（不得再 warnings=[] 静默）
  assert.equal(r.warnings.length, 2, '`%` + `+` 各一条 provisional 告警（t68：不再静默）')
  assert.ok(r.warnings.some((w) => w.includes('provisional') && w.includes('t68/BF-R4-01') && w.includes('pctOfMax')), '% 告警含 provisional/t68/登记键')
  assert.ok(r.warnings.some((w) => w.includes('aux 语义未实证')), '告警说明 aux 语义未实证')
  assert.ok(r.warnings.some((w) => w.includes('`+`') && w.includes('provisional') && w.includes('auxIgnored')), '+ 固定值告警')
  // 数量 1 → 0（用尽）
  const one = resolveStackableAck({ ok: true, count: 1, hpCur: 3000, hpMax: 5000, mpCur: 1000, mpMax: 2000, values: { hpFlat: 100 } })
  assert.equal(one.countAfter, 0)
  // clamp 到上限
  const clamped = resolveStackableAck({ ok: true, count: 2, hpCur: 4900, hpMax: 5000, mpCur: 1000, mpMax: 2000, values: { hpFlat: 500 } })
  assert.equal(clamped.hpCur, 5000, '恢复不超过上限')
  assert.equal(clamped.mpCur, 1000, '未给 MP 数值 → MP 不变')
})

test('T62-B06-ACK-FALLBACK：PVF 数值未就绪/缺失（null/undefined）→ 显式回退固定 35% 并告警；不再静默 35%', () => {
  for (const values of [undefined, null]) {
    const r = resolveStackableAck({ ok: true, count: 2, hpCur: 3000, hpMax: 5000, mpCur: 1000, mpMax: 2000, values: values as any })
    assert.equal(r.applied, true)
    assert.equal(r.source, 'fallback', '数值未就绪 → source=fallback')
    assert.equal(r.healHp, Math.round(5000 * CONSUMABLE_FALLBACK_RATE), '回退为 hpMax×0.35=1750')
    assert.equal(r.healMp, Math.round(2000 * CONSUMABLE_FALLBACK_RATE), '回退为 mpMax×0.35=700')
    assert.equal(r.hpCur, 4750)
    assert.equal(r.mpCur, 1700)
    assert.equal(r.countAfter, 1)
    assert.ok(r.warnings.length >= 1, '回退必须带告警（不静默）')
    assert.ok(r.warnings.some((w) => w.includes('回退固定 35%') && w.includes('provisional')), '告警说明回退 35% provisional')
    assert.ok(r.warnings.some((w) => w.includes('t62')), '告警带 t62 标记')
  }
  // 纯函数直测：缺口已满时 healHp 仍为理论量，但 hpAfter clamp 到上限
  const full = resolveConsumableRecover({ values: null, hpCur: 5000, hpMax: 5000, mpCur: 2000, mpMax: 2000 })
  assert.equal(full.hpAfter, 5000)
  assert.equal(full.mpAfter, 2000)
})

test('T62-E13-PVF-VALUES：t61 stackable 数值映射——op + 固定值 / op % 百分比（×10 千分比）；就绪但无恢复字段（buff 类）按 0 恢复、不回退 35%', () => {
  // op '+'：hpFlat 300 / mpFlat 50
  const plus = consumableValuesFromPvf({ hpRecovery: { op: '+', value: 300 }, mpRecovery: { op: '+', value: 50 } })
  assert.deepEqual(plus, { hpFlat: 300, mpFlat: 50, plusFlat: true }, '+ 置 plusFlat 诊断位（t68/BF-R4-01）')
  const rPlus = resolveStackableAck({ ok: true, count: 2, hpCur: 3000, hpMax: 5000, mpCur: 1000, mpMax: 2000, values: plus })
  assert.equal(rPlus.source, 'pvf')
  assert.equal(rPlus.healHp, 300)
  assert.equal(rPlus.healMp, 50)
  assert.equal(rPlus.hpCur, 3300)
  assert.equal(rPlus.mpCur, 1050)
  // op '%'：hp 30% → hpRatePermille 300 → round(5000×300/1000)=1500；mp 25% → 500（与 t61 computeStackableRecoveryDelta 的 round(max×value/100) 等价）
  const pct = consumableValuesFromPvf({ hpRecovery: { op: '%', value: 30 }, mpRecovery: { op: '%', value: 25 } })
  assert.deepEqual(pct, { hpRatePermille: 300, mpRatePermille: 250, pctOfMax: true }, '% 置 pctOfMax 诊断位（t68/BF-R4-01）')
  const rPct = resolveStackableAck({ ok: true, count: 1, hpCur: 3000, hpMax: 5000, mpCur: 1000, mpMax: 2000, values: pct })
  assert.equal(rPct.healHp, 1500)
  assert.equal(rPct.healMp, 500)
  assert.equal(rPct.hpCur, 4500)
  assert.equal(rPct.mpCur, 1500)
  assert.equal(rPct.countAfter, 0)
  assert.equal(rPct.source, 'pvf')
  // 就绪但无恢复字段（buff/功能类 item）：{} → 0 恢复，不回退 35%，不告警
  assert.deepEqual(consumableValuesFromPvf({}), {})
  const buff = resolveStackableAck({ ok: true, count: 2, hpCur: 3000, hpMax: 5000, mpCur: 1000, mpMax: 2000, values: {} })
  assert.equal(buff.applied, true)
  assert.equal(buff.source, 'pvf', '数据就绪但无恢复字段 → 按 PVF（0 恢复），不是未就绪回退')
  assert.equal(buff.healHp, 0)
  assert.equal(buff.healMp, 0)
  assert.equal(buff.hpCur, 3000)
  assert.equal(buff.mpCur, 1000)
  assert.equal(buff.countAfter, 1, '成功使用仍扣 1 个')
  assert.deepEqual(buff.warnings, [])
  // 未就绪/无该 itemId → null（调用方走回退 35% + 告警）
  assert.equal(consumableValuesFromPvf(null), null)
  assert.equal(consumableValuesFromPvf(undefined), null)
  // 负值（t61：MP '+ -1100' 样本）：保留原值并 clamp 到 [0,max]
  const neg = consumableValuesFromPvf({ mpRecovery: { op: '+', value: -1100 } })
  assert.deepEqual(neg, { mpFlat: -1100, plusFlat: true })
  const rNeg = resolveStackableAck({ ok: true, count: 2, hpCur: 3000, hpMax: 5000, mpCur: 1000, mpMax: 2000, values: neg })
  assert.equal(rNeg.healMp, -1100)
  assert.equal(rNeg.mpCur, 0, '负恢复不把 MP 拉到负数（clamp [0,max]）')
})

test('T62-E13-GATES：PVF 冷却/限制字段「诊断消费、不拦截」（语义未实证；A12 stackable 无地图限制字段）', () => {
  const g = describeStackableGates({ coolTimeMs: 3000, coolTimeGroup: 1, minimumLevel: 5, stackLimit: 10, usableJobs: ['all'], usablePeriod: 7 })
  assert.equal(g.length, 1)
  assert.ok(g[0].includes('coolTimeMs=3000') && g[0].includes('coolTimeGroup=1'), '消费冷却字段（诊断）')
  assert.ok(g[0].includes('minimumLevel=5') && g[0].includes('stackLimit=10') && g[0].includes('usableJobs=[all]') && g[0].includes('usablePeriod=7'), '消费限制字段（诊断）')
  assert.ok(g[0].includes('不拦截') && g[0].includes('1:47 权威'), '声明不拦截（未实证语义不限制玩法）')
  assert.ok(g[0].includes('A12 stackable 无地图限制字段'), '如实说明地图限制字段不存在')
  assert.deepEqual(describeStackableGates(null), [])
  assert.deepEqual(describeStackableGates({}), [])
})

test('T62-B06-E13-SOURCE：引擎不再本地预加 35%（旧 round(pctx.hpMax*0.35) 已删）；main 在 onStackableUsed 成功分支消费 resolveStackableAck + 预留 PVF 数值入口', () => {
  assert.ok(!SRC_ENGINE.includes('pctx.hpMax * 0.35'), 'dungeonEngine 不再固定 35% 预加 HP')
  assert.ok(!SRC_ENGINE.includes('pctx.mpMax * 0.35'), 'dungeonEngine 不再固定 35% 预加 MP')
  assert.ok(SRC_ENGINE.includes('sendUseStackable(bSlot, 0)'), '引擎仍发送 1:47（只发请求）')
  assert.ok(SRC_ENGINE.includes('pushHealFloatText('), '恢复飘字仅在 ack 成功后由 main 调用（引擎提供 API）')
  assert.ok(SRC_MAIN.includes('resolveStackableAck('), 'main 在 onStackableUsed 成功分支消费 resolveStackableAck')
  assert.ok(SRC_MAIN.includes('resolveConsumableValues('), 'E-13：PVF 数值入口（t61 接口）已预留')
  assert.ok(SRC_MAIN.includes('onStackableUsed:'), 'onStackableUsed 回调存在')
  // onStackableUsed 的失败分支只 toast 并 return，不触碰 hp/mp
  const block = SRC_MAIN.slice(SRC_MAIN.indexOf('onStackableUsed:'), SRC_MAIN.indexOf('onSkills:', SRC_MAIN.indexOf('onStackableUsed:')))
  const failBranch = block.slice(0, block.indexOf('const cur = this.bagItems.get(slot)'))
  assert.ok(failBranch.includes('if (!ok)') && failBranch.includes('this.showToast('), '失败分支只 toast')
  assert.ok(!failBranch.includes('this.hpCur =') && !failBranch.includes('this.mpCur ='), '失败分支不修改 HP/MP（无预加/无回滚）')
  assert.ok(block.includes('const res = resolveStackableAck('), '成功分支按 ack 结果应用')
  // t68/BF-R4-04：写回改走 resolveStackableWriteback（applied 即写回，不再被 healHp>0||healMp>0 门控丢弃）
  assert.ok(block.includes('resolveStackableWriteback('), '成功分支用纯函数写回计划（t68/BF-R4-04）')
  assert.ok(block.includes('this.hpCur = wb.hpCur') && block.includes('this.mpCur = wb.mpCur'), '成功分支才写 HP/MP（wb 结果）')
  assert.ok(!block.includes('if (res.healHp > 0 || res.healMp > 0)'), '旧门控已删（纯负值/零恢复写回不再被丢）')
  assert.ok(block.includes('if (wb.floatHp > 0 || wb.floatMp > 0) this.dungeon.pushHealFloatText(wb.floatHp, wb.floatMp)'), '飘字仅在正向且实际变化时')
})

/* ============================== t68（BF-R4-01/04/05 修复回归） ============================== */

test('T68-BF-R4-01-AUX-PARTY：aux≠1000 与 target=party 产出 dedupe provisional 告警；aux=1000 不告警；myself 不告警', () => {
  const both = consumableValuesFromPvf({
    hpRecovery: { op: '%', value: 50, aux: 2000, target: 'myself' },
    mpRecovery: { op: '+', value: 300, aux: 1000, target: 'party' },
  })
  assert.deepEqual(both, { hpRatePermille: 500, mpFlat: 300, pctOfMax: true, plusFlat: true, auxIgnored: [2000], partyTargetAsSelf: true })
  const r = resolveStackableAck({ ok: true, count: 2, hpCur: 3000, hpMax: 5000, mpCur: 1000, mpMax: 2000, values: both })
  assert.equal(r.source, 'pvf')
  assert.equal(r.healHp, 2500, '数值行为不变：% 50 → 2500')
  assert.equal(r.healMp, 300, '数值行为不变：+ 300')
  assert.equal(r.hpCur, 5000)
  assert.equal(r.mpCur, 1300)
  assert.equal(r.countAfter, 1)
  assert.equal(r.warnings.length, 4, '% / + / aux / party 各一条（内容去重）')
  assert.equal(new Set(r.warnings).size, r.warnings.length, 'dedupe：无重复告警')
  assert.ok(r.warnings.some((w) => w.includes('pctOfMax') && w.includes('provisional')), '% 告警（provisional + 登记键）')
  assert.ok(r.warnings.some((w) => w.includes('aux（2000）') && w.includes('provisional') && w.includes('auxIgnored')), 'aux≠1000 告警')
  assert.ok(r.warnings.some((w) => w.includes('target=party') && w.includes('provisional') && w.includes('partyTargetAsSelf')), 'party 告警')
  assert.ok(r.warnings.some((w) => w.includes('`+`') && w.includes('provisional')), '+ 固定值 provisional 告警')
  // aux=1000 不触发 aux 告警（默认"无额外数"）
  const aux1000 = consumableValuesFromPvf({ hpRecovery: { op: '+', value: 100, aux: 1000, target: 'myself' } })
  assert.equal(aux1000.auxIgnored, undefined, 'aux=1000 不记 auxIgnored')
  assert.equal(aux1000.partyTargetAsSelf, undefined, 'myself 不置 partyTargetAsSelf')
  const r2 = resolveStackableAck({ ok: true, count: 2, hpCur: 3000, hpMax: 5000, mpCur: 1000, mpMax: 2000, values: aux1000 })
  assert.equal(r2.warnings.length, 1, '仅 `+` provisional 告警（无 aux/party）')
  assert.ok(r2.warnings[0].includes('`+`') && !r2.warnings[0].includes('aux（'), '+ 告警不含被忽略的 aux 数值告警（aux=1000 默认）')
  // 仅 `%`（无 aux/target 字段）→ 仅 pct 告警
  const pctOnly = consumableValuesFromPvf({ hpRecovery: { op: '%', value: 10 } })
  const r3 = resolveStackableAck({ ok: true, count: 2, hpCur: 3000, hpMax: 5000, mpCur: 1000, mpMax: 2000, values: pctOnly })
  assert.equal(r3.warnings.length, 1)
  assert.ok(r3.warnings[0].includes('%') && r3.warnings[0].includes('pctOfMax'))
  // 回退路径仍告警（null → 35% + 登记键 fallbackRate35）
  const fb = resolveStackableAck({ ok: true, count: 2, hpCur: 3000, hpMax: 5000, mpCur: 1000, mpMax: 2000, values: null })
  assert.equal(fb.source, 'fallback')
  assert.ok(fb.warnings.some((w) => w.includes('ext:consumable.recovery.fallbackRate35')), '回退告警注明登记键')
})

test('T68-BF-R4-01-REGISTRY：PROVISIONAL_FALLBACKS 追加 4 键（source/note 非空；fallbackRate35=0.35=CONSUMABLE_FALLBACK_RATE）', () => {
  for (const k of [
    'ext:consumable.recovery.pctOfMax',
    'ext:consumable.recovery.auxIgnored',
    'ext:consumable.recovery.partyTargetAsSelf',
    'ext:consumable.recovery.fallbackRate35',
  ]) {
    const fb = PROVISIONAL_FALLBACKS[k]
    assert.ok(fb, `缺回退表项 ${k}`)
    assert.ok(fb.source.length > 0 && fb.note.length > 0, `${k} 缺 source/note`)
    assert.ok(fb.note.includes('provisional') || fb.note.includes('未实证'), `${k} note 应说明 provisional/未实证`)
  }
  assert.equal(PROVISIONAL_FALLBACKS['ext:consumable.recovery.fallbackRate35'].value, CONSUMABLE_FALLBACK_RATE)
  assert.equal(PROVISIONAL_FALLBACKS['ext:consumable.recovery.fallbackRate35'].value, 0.35)
})

test('T68-BF-R4-04-WRITEBACK：applied 即写回（仅 mpFlat=-1100 的消耗品 → MP 被扣并向 UI 写回），飘字仅正向且实际变化', () => {
  // 仅 mpFlat=-1100（consumption_1233 型）
  const neg = consumableValuesFromPvf({ mpRecovery: { op: '+', value: -1100 } })
  assert.deepEqual(neg, { mpFlat: -1100, plusFlat: true })
  const ack = resolveStackableAck({ ok: true, count: 2, hpCur: 3000, hpMax: 5000, mpCur: 1000, mpMax: 2000, values: neg })
  assert.equal(ack.applied, true)
  assert.equal(ack.healMp, -1100)
  assert.equal(ack.hpCur, 3000)
  assert.equal(ack.mpCur, 0)
  const wb = resolveStackableWriteback({ applied: ack.applied, hpCur: 3000, mpCur: 1000, hpMax: 5000, mpMax: 2000, resHpCur: ack.hpCur, resMpCur: ack.mpCur })
  assert.equal(wb.hpCur, 3000)
  assert.equal(wb.mpCur, 0, 'MP 扣减被写回（旧门控 healHp>0||healMp>0 会丢弃）')
  assert.equal(wb.changed, true)
  assert.equal(wb.floatHp, 0)
  assert.equal(wb.floatMp, 0, '负向变化不飘字')
  // 失败/未应用 → 不写回
  const no = resolveStackableWriteback({ applied: false, hpCur: 3000, mpCur: 1000, hpMax: 5000, mpMax: 2000, resHpCur: 0, resMpCur: 0 })
  assert.equal(no.changed, false)
  assert.equal(no.hpCur, 3000)
  assert.equal(no.mpCur, 1000)
  // 正向恢复 → 飘字实际变化量（clamp 后）
  const pos = resolveStackableWriteback({ applied: true, hpCur: 4900, mpCur: 2000, hpMax: 5000, mpMax: 2000, resHpCur: 5000, resMpCur: 2000 })
  assert.equal(pos.changed, true)
  assert.equal(pos.floatHp, 100, '满血前只恢复 100 → 飘字 100（非理论 800）')
  assert.equal(pos.floatMp, 0, 'MP 无变化 → 不飘')
  // 零恢复（buff 类 {}）→ changed=false、无飘字
  const zero = resolveStackableWriteback({ applied: true, hpCur: 3000, mpCur: 1000, hpMax: 5000, mpMax: 2000, resHpCur: 3000, resMpCur: 1000 })
  assert.equal(zero.changed, false)
  assert.equal(zero.floatHp, 0)
  assert.equal(zero.floatMp, 0)
})

test('T68-BF-R4-05-CLEANUP：A-04 死物清理（死联合成员/旧占位键 only-diagnostic 标注/死导出仅诊断兼容）；A-04 语义不变（hit info 仅诊断、reach 72/180）', () => {
  const aiSrc = fs.readFileSync(fileURLToPath(new URL('../../src/data-pvf/monsterAi.ts', import.meta.url)), 'utf8')
  assert.equal(aiSrc.includes("'atk.hitInfo.diagnostic-only'"), false, '死联合成员已移除（无返回路径）')
  assert.ok(!/source: 'ani\.attackBoxes' \| 'atk\.hitInfo\.diagnostic-only'/.test(aiSrc), 'source 联合不含 diagnostic-only')
  assert.ok(aiSrc.includes('仅诊断兼容'), 'atkHitInfoReachCandidate 标注「仅诊断兼容」（保留因 t48/t61 测试引用）')
  assert.ok(aiSrc.includes('@deprecated 仅诊断兼容'), '死导出 @deprecated 说明')
  const combatSrc = fs.readFileSync(fileURLToPath(new URL('../../src/data-pvf/combat.ts', import.meta.url)), 'utf8')
  assert.ok(combatSrc.includes("'atk.hitInfo.unconfirmed'"), '占位键保留（RB-06 断言锚点）')
  assert.ok(combatSrc.includes('仅诊断兼容占位'), '旧占位键 note 明确「仅诊断兼容」（t68/BF-R4-05）')
  // A-04 语义不变：hit info 仅诊断，reach 仍回退 72（不因清理改变行为）
  for (const hitInfo of [[90, 30], [200, 1.0], [-1, -1]]) {
    const r = resolveMonsterReach(P as any, null, { isRanged: false, atkHitInfoValues: hitInfo as number[] })
    assert.equal(r.reachPx, 72, `hitInfo ${JSON.stringify(hitInfo)} 不改变 reach（仍回退 72）`)
    assert.equal(r.source, 'fallback')
    assert.ok(!r.fallbackUsed.includes('atk.hitInfo.unconfirmed'))
    assert.ok(r.warnings.some((w) => w.includes('忽略') && w.includes('hit info')))
  }
})