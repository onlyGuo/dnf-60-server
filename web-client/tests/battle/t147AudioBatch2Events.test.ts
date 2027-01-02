// t147（P0 音效第二批）：引擎级事件接线 + GameAudio GROUP 队列。
// 覆盖：job6/7 普攻挥砍回退 `.chr [weapon wav]`（角色 R_*_ATK 优先、空才武器）；命中 `.atk hit wav` 优先、空则 weapon _HIT；
//       `.act [SOUND]` 攻击起手首条（与 [attack sound] 去重）/ 受击 damage / 倒地 down（与 .mob 字段去重）；
//       自机拾取成功 ITEM_PICK / 金币 GOLD_DROP1|2（队友不播、3 参旧调用不播）；GROUP 延迟队列 + setEnabled(false) 清理 timer。
// 说明：事件精确触发帧/`[SOUND]` offset 语义为 [待证]（PC 未动态实测）；本测试只断言「按状态机事件播放了正确标签」。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t147AudioBatch2Events.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PvfDungeonEngine } from '../../src/dungeonEngine.ts'
import { GameAudio } from '../../src/audio.ts'
import { A12_BASELINE_PROFILE } from '../../src/data-pvf/index.ts'
import { parseAudioXml, resolveAudioTagVariant } from '../../src/data-pvf/audioXml.ts'
import { parseChrScript } from '../../src/data-pvf/chrParser.ts'

const P = A12_BASELINE_PROFILE as any
const DT = 1000 / 60
const here = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url))
const subsetXml = fs.readFileSync(here('../data-pvf/fixtures/t137/audio-subset.xml'), 'utf8')
const readChr = (job: string): string[][] =>
  parseChrScript(fs.readFileSync(here(`../data-pvf/fixtures/t147/weaponwav-${job}.chr.txt`), 'utf8'), `character/${job}/${job}.chr`).weaponWav

const weaponWav = {
  swordman: readChr('swordman'),
  fighter: readChr('fighter'),
  mage: readChr('mage'),
  priest: readChr('priest'),
  thief: readChr('thief'),
  gunner: readChr('gunner'),
}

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
  calls: string[]
  bgm: string[]
}

async function makeEngine(
  opts: { mobDef?: any; hitWav?: string; mobX?: number; playerRight?: boolean; selfRig?: any; selfJob?: number } = {},
): Promise<Made> {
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
  const tooltip: any = { peekSkill: () => null, peekItem: () => ({ name: '测试物品' }) }
  const calls: string[] = []
  const bgm: string[] = []
  const audio: any = {
    playBgmTag: (t: string) => {
      bgm.push(t)
    },
    playSfxTag: (t: string) => {
      calls.push(t)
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
    selfJob: opts.selfJob ?? 0,
    selfGrowType: 0,
    selfAwakening: 0,
    selfLevel: 60,
    selfMoveSpeed: 850,
    selfAttackSpeed: 850,
    selfCastSpeed: 700,
    selfHitRecovery: 500,
    selfJumpPower: 430,
    selfRig: opts.selfRig ? { layers: [], loadedMotions: new Set(), readyMotions: new Set(), ...opts.selfRig } : null,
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

test('T147-WEAPON-SWING：职业 R_*_ATK 优先（job0/4），缺标签的 job6/7 用 `.chr [weapon wav]` 挥砍 A/B；gunner 全空不播', async () => {
  const orig = console.warn
  console.warn = () => {}
  try {
    // job0 剑士 club：角色 R_SM_ATK 存在 → 只播角色标签，不叠加武器挥砍（[待证]）
    const sw = await makeEngine({
      selfJob: 0,
      selfRig: { job: 0, weaponKey: 'club', weaponWav: weaponWav.swordman },
    })
    sw.calls.length = 0
    sw.engine.comboStep = 0
    sw.engine.performNormalAttack(sw.pctx)
    assert.ok(sw.calls.includes('R_SM_ATK'), 'job0 挥砍仍播 R_SM_ATK（t137 行为保持）')
    assert.ok(!sw.calls.includes('R_STICKA'), '角色标签存在时不叠加武器挥砍（[待证] 规则）')

    // job6 暗夜使者 dagger：无 R_TF_ATK → 武器挥砍 R_DAGGER
    const th = await makeEngine({
      selfJob: 6,
      selfRig: { job: 6, weaponKey: 'dagger', weaponWav: weaponWav.thief },
    })
    th.calls.length = 0
    th.engine.comboStep = 0
    th.engine.performNormalAttack(th.pctx)
    assert.ok(th.calls.includes('R_DAGGER'), 'job6 无角色攻击标签 → 武器挥砍（R_DAGGER）')
    assert.ok(!th.calls.includes('R_SM_ATK'), '不播剑士标签')

    // job7 男格斗 knuckle：A/B 按段交替（4 标签）
    const mf = await makeEngine({
      selfJob: 7,
      selfRig: { job: 7, weaponKey: 'knuckle', weaponWav: weaponWav.fighter },
    })
    mf.calls.length = 0
    mf.engine.comboStep = 0
    mf.engine.performNormalAttack(mf.pctx)
    assert.ok(mf.calls.includes('R_KNUCKLEA'), 'job7 第 1 段 → knuckle A')
    mf.calls.length = 0
    mf.engine.comboStep = 1
    mf.engine.performNormalAttack(mf.pctx)
    assert.ok(mf.calls.includes('R_KNUCKLEB'), 'job7 第 2 段 → knuckle B')
    assert.ok(!mf.calls.includes('R_KNUCKLEA'), '第 2 段不播 A')

    // job4 圣职者 cross：角色连段标签 R_PR_ATK_01 存在 → 角色音优先
    const pr = await makeEngine({
      selfJob: 4,
      selfRig: { job: 4, weaponKey: 'cross', weaponWav: weaponWav.priest },
    })
    pr.calls.length = 0
    pr.engine.comboStep = 0
    pr.engine.performNormalAttack(pr.pctx)
    assert.ok(pr.calls.includes('R_PR_ATK_01'), 'job4 角色标签仍优先')
    assert.ok(!pr.calls.includes('R_CROSS'), '不叠加武器挥砍')

    // job2 枪手 revolver：gunner.chr 6 块全空 → 无挥砍音（不猜）
    const gn = await makeEngine({
      selfJob: 2,
      selfRig: { job: 2, weaponKey: 'revolver', weaponWav: weaponWav.gunner },
    })
    gn.calls.length = 0
    gn.engine.comboStep = 0
    gn.engine.performNormalAttack(gn.pctx)
    assert.ok(!gn.calls.some((t) => /STICKA|DAGGER|KNUCKLE|CROSS/.test(t)), 'job2 枪手无武器挥砍标签')
  } finally {
    console.warn = orig
  }
})

test('T147-WEAPON-HIT：普攻命中音——`.atk hit wav` 非空优先；为空（剑士普攻）回退 weapon _HIT（A/B 按段）；枪手空块 → ""', async () => {
  const orig = console.warn
  console.warn = () => {}
  try {
    // 剑士 club：.atk hitWav = '' → melee.hitWav 回退 weapon hit
    const sw = await makeEngine({
      selfJob: 0,
      hitWav: '',
      selfRig: { job: 0, weaponKey: 'club', weaponWav: weaponWav.swordman },
    })
    sw.engine.comboStep = 0
    sw.engine.performNormalAttack(sw.pctx)
    assert.equal(sw.engine.activeAction.melee.hitWav, 'R_STICKA_HIT', '第 1 段命中 → R_STICKA_HIT（武器命中回退）')
    sw.engine.comboStep = 1
    sw.engine.performNormalAttack(sw.pctx)
    assert.equal(sw.engine.activeAction.melee.hitWav, 'STICKB_HIT_01', '第 2 段命中 → STICKB_HIT_01')
    // 命中成功时播的就是 melee.hitWav（damageSingleMonster 既有接线 t137）
    sw.calls.length = 0
    sw.mob.hp = 100000
    sw.engine.damageSingleMonster(sw.mob, 100, 0, 0, 'damage', sw.pctx, undefined, sw.engine.activeAction.melee.hitWav)
    assert.ok(sw.calls.includes('STICKB_HIT_01'), '命中播 weapon hit')
    assert.ok(!sw.calls.includes('R_MINERALSWDA_HIT'), '未使用的武器块不播')

    // .atk hit wav 非空（如技能/其他职业）→ 优先它，不叠加 weapon hit
    const sw2 = await makeEngine({
      selfJob: 0,
      hitWav: 'AXE_HIT',
      selfRig: { job: 0, weaponKey: 'club', weaponWav: weaponWav.swordman },
    })
    sw2.engine.comboStep = 0
    sw2.engine.performNormalAttack(sw2.pctx)
    assert.equal(sw2.engine.activeAction.melee.hitWav, 'AXE_HIT', '`.atk hit wav` 非空优先')
    sw2.calls.length = 0
    sw2.mob.hp = 100000
    sw2.engine.damageSingleMonster(sw2.mob, 100, 0, 0, 'damage', sw2.pctx, undefined, sw2.engine.activeAction.melee.hitWav)
    assert.ok(sw2.calls.includes('AXE_HIT'))
    assert.ok(!sw2.calls.some((t) => t.endsWith('_HIT') && /STICK/.test(t)), '不叠加 weapon hit')

    // job6 dagger：2 标签 → hit 固定 R_DAGGER_HIT，段号不改变
    const th = await makeEngine({
      selfJob: 6,
      hitWav: '',
      selfRig: { job: 6, weaponKey: 'dagger', weaponWav: weaponWav.thief },
    })
    th.engine.comboStep = 0
    th.engine.performNormalAttack(th.pctx)
    assert.equal(th.engine.activeAction.melee.hitWav, 'R_DAGGER_HIT')
    th.engine.comboStep = 2
    th.engine.performNormalAttack(th.pctx)
    assert.equal(th.engine.activeAction.melee.hitWav, 'R_DAGGER_HIT', '2 标签武器命中不随段号')

    // gunner：`.atk hit wav` 空 + weaponWav 全空 → ''
    const gn = await makeEngine({
      selfJob: 2,
      hitWav: '',
      selfRig: { job: 2, weaponKey: 'revolver', weaponWav: weaponWav.gunner },
    })
    gn.engine.comboStep = 0
    gn.engine.performNormalAttack(gn.pctx)
    const hitWavs = [gn.engine.activeAction?.melee?.hitWav ?? '']
    assert.ok(hitWavs.every((h) => h === ''), 'gunner 无武器命中标签')
  } finally {
    console.warn = orig
  }
})

test('T147-ACT-ATTACK-SOUND：怪物 attack 起手 → `.act [SOUND]` 首条（按 attackActionIndex）；与 `.mob [attack sound]` 同标签去重', async () => {
  const orig = console.warn
  console.warn = () => {}
  try {
    // 不同标签：两者都播
    const m = await makeEngine({ mobDef: { attackSound: 'GOLEM_ATK', attackActionSounds: ['MOOSAM_SKILL_01'] } })
    m.mob.aiCooldownMs = 0
    m.calls.length = 0
    m.engine.stepDungeon(DT, snap(), m.pctx)
    assert.equal(m.mob.state, 'attack', '怪物发起攻击')
    assert.ok(m.calls.includes('GOLEM_ATK'), 't137 [attack sound] 保持')
    assert.ok(m.calls.includes('MOOSAM_SKILL_01'), '`.act [SOUND]` 首条在 attack 起手播')

    // 同标签：只播一次（去重）
    const m2 = await makeEngine({ mobDef: { attackSound: 'MOOSAM_SKILL_01', attackActionSounds: ['MOOSAM_SKILL_01'] } })
    m2.mob.aiCooldownMs = 0
    m2.calls.length = 0
    m2.engine.stepDungeon(DT, snap(), m2.pctx)
    assert.equal(m2.calls.filter((c) => c === 'MOOSAM_SKILL_01').length, 1, '同标签去重只播一次')

    // 多 attack action：按选中的 actionIndex 取对应首条（索引 1 无则空）
    const m3 = await makeEngine({ mobDef: { attackSound: '', attackActionSounds: ['ACT0_FIRST', 'ACT1_FIRST'] } })
    m3.mob.aiCooldownMs = 0
    m3.calls.length = 0
    m3.engine.stepDungeon(DT, snap(), m3.pctx)
    const played = m3.calls.filter((c) => /^ACT\d_FIRST$/.test(c))
    assert.equal(played.length, 1, '只播当前选中 attack action 的首条')
    assert.ok(played[0] === 'ACT0_FIRST' || played[0] === 'ACT1_FIRST')
    assert.equal(played[0], 'ACT0_FIRST', '首轮选中 action 0')

    // 无 attackActionSounds → 保持原行为（只播 attackSound）
    const m4 = await makeEngine()
    m4.mob.aiCooldownMs = 0
    m4.calls.length = 0
    m4.engine.stepDungeon(DT, snap(), m4.pctx)
    assert.ok(m4.calls.includes('GOLEM_ATK'))
    assert.ok(!m4.calls.some((c) => /MOOSAM/.test(c)), '无 .act SOUND 不播相关标签')
  } finally {
    console.warn = orig
  }
})

test('T147-ACT-DAMAGE-DOWN：受击动作 → actDamageSound；致死 → actDownSound；与 .mob damage/die 同标签去重；非致死 down 动作补 down 首条', async () => {
  const orig = console.warn
  console.warn = () => {}
  try {
    // 非致死受击：.mob damage sound + act damage 首条（不同 → 都播）
    const m = await makeEngine({
      mobDef: { damageSound: 'R_GOBLIN_DMG', dieSound: 'R_GOBLIN_DIE', actDamageSound: 'MOOSAM_DMG_ACT', actDownSound: 'MOOSAM_DOWN_ACT' },
    })
    m.calls.length = 0
    m.mob.hp = 100000
    m.engine.damageSingleMonster(m.mob, 100, 0, 0, 'damage', m.pctx, undefined, '')
    assert.ok(m.calls.includes('R_GOBLIN_DMG'), '.mob [damage sound] 保持')
    assert.ok(m.calls.includes('MOOSAM_DMG_ACT'), '`.act damage [SOUND]` 首条播')
    assert.ok(!m.calls.includes('MOOSAM_DOWN_ACT'), '未倒地不播 down')
    assert.ok(!m.calls.includes('R_GOBLIN_DIE'), '未死不播 die')

    // 致死：die sound + act down 首条；不播 damage 系
    const m2 = await makeEngine({
      mobDef: { damageSound: 'R_GOBLIN_DMG', dieSound: 'R_GOBLIN_DIE', actDamageSound: 'MOOSAM_DMG_ACT', actDownSound: 'MOOSAM_DOWN_ACT' },
    })
    m2.calls.length = 0
    m2.mob.hp = 1
    m2.engine.damageSingleMonster(m2.mob, 9999, 0, 0, 'damage', m2.pctx, undefined, '')
    assert.equal(m2.mob.state, 'dead')
    assert.ok(m2.calls.includes('R_GOBLIN_DIE'), '死亡播 die sound')
    assert.ok(m2.calls.includes('MOOSAM_DOWN_ACT'), '死亡动作 down 的 .act 首条')
    assert.ok(!m2.calls.includes('R_GOBLIN_DMG'), '致死不播 damage sound')
    assert.ok(!m2.calls.includes('MOOSAM_DMG_ACT'), '致死不播 damage act')

    // 同标签去重：actDamageSound === damageSound → 只播一次
    const m3 = await makeEngine({
      mobDef: { damageSound: 'SAME_DMG', dieSound: '', actDamageSound: 'SAME_DMG', actDownSound: 'SAME_DMG' },
    })
    m3.calls.length = 0
    m3.mob.hp = 100000
    m3.engine.damageSingleMonster(m3.mob, 100, 0, 0, 'damage', m3.pctx, undefined, '')
    assert.equal(m3.calls.filter((c) => c === 'SAME_DMG').length, 1, '受击同标签去重')
    // 死亡时 die sound 空、down 同 SAME_DMG → 播 down 首条
    m3.calls.length = 0
    m3.mob.hp = 1
    m3.engine.damageSingleMonster(m3.mob, 9999, 0, 0, 'damage', m3.pctx, undefined, '')
    assert.equal(m3.calls.filter((c) => c === 'SAME_DMG').length, 1, '死亡 down 首条播一次')

    // 非致死 down 反应：状态转 down 时补 down 首条（与 damage 系不同 → 也播）
    const m4 = await makeEngine({
      mobDef: { damageSound: 'R_GOBLIN_DMG', dieSound: 'R_GOBLIN_DIE', actDamageSound: 'MOOSAM_DMG_ACT', actDownSound: 'MOOSAM_DOWN_ACT' },
    })
    m4.calls.length = 0
    m4.mob.hp = 100000
    m4.engine.damageSingleMonster(m4.mob, 100, 0, 0, 'down', m4.pctx, undefined, '')
    assert.equal(m4.mob.state, 'down')
    assert.ok(m4.calls.includes('MOOSAM_DMG_ACT'))
    assert.ok(m4.calls.includes('MOOSAM_DOWN_ACT'))
    assert.equal(m4.calls.filter((c) => c === 'MOOSAM_DOWN_ACT').length, 1, 'down 首条一次')
  } finally {
    console.warn = orig
  }
})

test('T147-PICKUP-SFX：自机 0:39 拾取成功 → 物品 ITEM_PICK / 金币 GOLD_DROP1|2；队友不播；旧 3 参调用不播', async () => {
  const orig = console.warn
  console.warn = () => {}
  try {
    const m = await makeEngine()
    // 物品拾取
    m.calls.length = 0
    m.engine.onItemPickedUpPacket(301, false, 0, 10002, 10002, null)
    assert.ok(m.calls.includes('ITEM_PICK'), '自机物品拾取 → ITEM_PICK')
    assert.ok(!m.calls.includes('GOLD_DROP1') && !m.calls.includes('GOLD_DROP2'), '非金币不播金币音')
    // 金币拾取（isGold=true）→ GOLD_DROP1 或 GOLD_DROP2，恰好一个；不播 ITEM_PICK
    m.calls.length = 0
    m.engine.onItemPickedUpPacket(302, true, 500, 10002, 10002, null)
    const goldCalls = m.calls.filter((c) => c === 'GOLD_DROP1' || c === 'GOLD_DROP2')
    assert.equal(goldCalls.length, 1, '金币拾取播一个 GOLD_DROP 标签')
    assert.ok(!m.calls.includes('ITEM_PICK'), '金币不播 ITEM_PICK（二选一，[待证]）')
    // 金币交替/随机：多次调用两个标签都出现过（随机长尾：24 次里至少各 1 次几乎必然；用 64 次稳妥）
    m.calls.length = 0
    for (let i = 0; i < 64; i++) m.engine.onItemPickedUpPacket(400 + i, true, 100, 10002, 10002, null)
    assert.ok(m.calls.includes('GOLD_DROP1') && m.calls.includes('GOLD_DROP2'), 'GOLD_DROP1/2 都会出现（随机）')
    // 队友拾取（actorId ≠ selfActorId）→ 不播
    m.calls.length = 0
    m.engine.onItemPickedUpPacket(303, false, 0, 20003, 10002, null)
    assert.ok(!m.calls.includes('ITEM_PICK') && !m.calls.includes('GOLD_DROP1') && !m.calls.includes('GOLD_DROP2'), '队友拾取不播')
    // 旧 3 参调用（无 actorId/selfActorId）→ 不播（兼容旧测试/旧调用）
    m.calls.length = 0
    m.engine.onItemPickedUpPacket(304, false, 0)
    assert.ok(!m.calls.includes('ITEM_PICK'), '旧 3 参调用不播拾取音')
  } finally {
    console.warn = orig
  }
})

/* ============================== GameAudio：GROUP 延迟队列 + setEnabled(false) 清理 ============================== */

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

test('T147-AUDIO-GROUP-QUEUE：GROUP 按计划延迟播成员（0ms 立即）；setEnabled(false) 清理未触发的 timer', async () => {
  const orig = (globalThis as any).AudioContext
  const origWarn = console.warn
  console.warn = () => {}
  try {
    ;(globalThis as any).AudioContext = FakeCtx
    const plan = [
      { tag: 'FT_KICK_LOW_01', delayMs: 0 },
      { tag: 'LOWKICK_SWING', delayMs: 40 },
    ]
    const loaded: string[] = []
    const res: any = {
      resolveAudioTagVariant: (t: string) => t,
      resolveGroupPlayback: (t: string) => (t.toUpperCase() === 'G_LOWKICK' ? plan : []),
      loadAudio: async (t: string) => {
        loaded.push(t)
        return { kind: 'sfx', buf: new ArrayBuffer(8), tag: t }
      },
    }
    const g = new GameAudio(res)
    await g.unlock()
    assert.equal(g.enabled, true)
    await g.playSfxTag('G_LOWKICK')
    await new Promise((r) => setTimeout(r, 15))
    assert.deepEqual(loaded, ['FT_KICK_LOW_01'], '0ms 成员立即播；延迟成员未到点')
    await new Promise((r) => setTimeout(r, 60))
    assert.deepEqual(loaded, ['FT_KICK_LOW_01', 'LOWKICK_SWING'], '延迟成员到点播（顺序）')
    assert.ok(!loaded.includes('G_LOWKICK'), '不以 GROUP 组名请求加载')

    // setEnabled(false) 清理 timer：长延迟成员不再播（换新标签，避免已解码缓存导致 loaded 不新增）
    loaded.length = 0
    plan[0].tag = 'GROUP_CANCEL_A'
    plan[1].tag = 'GROUP_CANCEL_B'
    plan[1].delayMs = 150
    void g.playSfxTag('G_LOWKICK')
    await new Promise((r) => setTimeout(r, 20))
    assert.deepEqual(loaded, ['GROUP_CANCEL_A'], '0ms 成员已播')
    const r = await g.setEnabled(false)
    assert.equal(r, false)
    await new Promise((r2) => setTimeout(r2, 180))
    assert.deepEqual(loaded, ['GROUP_CANCEL_A'], '关闭后延迟成员被清理，不再播')

    // 非 GROUP 标签仍走原有单标签路径（res.resolveGroupPlayback 返回 []；用未播过的新标签，避免解码缓存命中）
    await g.setEnabled(true)
    loaded.length = 0
    await g.playSfxTag('SINGLE_TAG_NEW')
    assert.deepEqual(loaded, ['SINGLE_TAG_NEW'])
  } finally {
    ;(globalThis as any).AudioContext = orig
    console.warn = origWarn
  }
})
