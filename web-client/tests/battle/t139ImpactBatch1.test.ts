// t139（P0 打击感第一批，依赖 t137/t138，依据 t136 docs/audit/combat-feel-gap-2027-01-02.md 与 t123 PC 实测）：
//   CF-27 命中火花补漏（非剑士普攻 / 剑士冲刺·跳跃普攻 / 通用矩形技能；不重复 t138 剑士普攻 slashsmall1 与枪手原有子弹火花）；
//   CF-07 受击闪白（仅 hit 态 ~200ms，additive 白；不改冰冻蓝/眩晕星/感电条）；
//   CF-24/25 连击 HUD（`N Hit Combo!`；连击杀伤率 0→0%、3→100%；0→F、3→SSS；上限 100）；
//   CF-20/21 暴击「暴击 N」、玩家受击红字（isHurt；文本 `-N` 来源不变）。
// CF-17 震屏 t138 已做（本文件不重复，仅回归锚点）。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t139ImpactBatch1.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  PvfDungeonEngine,
  floatingDmgStyle,
  comboHudText,
  resolveComboKillRatePct,
  resolveLiveRankIdx,
  monsterHitFlashAlpha,
  MONSTER_HIT_FLASH_MS_DEFAULT,
  T139_DEFAULT_HIT_FX_ANI,
} from '../../src/dungeonEngine.ts'
import { DEFAULT_PHYSICS_PROFILE } from '../../src/data/physicsProfile.ts'
import { A12_BASELINE_PROFILE } from '../../src/data-pvf/index.ts'

const P: any = A12_BASELINE_PROFILE
const DT = 1000 / 60
const SRC_ENGINE = fs.readFileSync(fileURLToPath(new URL('../../src/dungeonEngine.ts', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
const SLASH1 = 'common/hiteffect/animation/slashsmall1.ani'

/* ============================== 纯函数 ============================== */

test('T139-COMBO-HUD-PURE：文案 N Hit Combo!；PC 实测样本 0→0%/F、3→100%/SSS；上限 100（旧 99 已去）', () => {
  assert.equal(comboHudText(3), '3 Hit Combo!', 'PC 实测原文（含空格与感叹号）')
  assert.equal(comboHudText(0), '0 Hit Combo!')
  assert.equal(comboHudText(12), '12 Hit Combo!')
  // 0 击 → 0%
  const r0 = resolveComboKillRatePct({ comboCount: 0, totalHitsDealt: 0, bonusTechHits: 0 })
  assert.equal(r0.pct, 0)
  assert.equal(r0.source, 'pc-sample')
  // 3 击正面 → 100%
  const r3 = resolveComboKillRatePct({ comboCount: 3, totalHitsDealt: 3, bonusTechHits: 1 })
  assert.equal(r3.pct, 100, 'PC 实测 3 击 → 100%')
  assert.equal(r3.source, 'pc-sample')
  // 旧公式回退分支：上限 100（旧 min(99) 永不可达 100）
  const r5 = resolveComboKillRatePct({ comboCount: 5, totalHitsDealt: 3, bonusTechHits: 3 })
  assert.equal(r5.pct, 100, '回退公式也允许 100%（不再 99 截断）')
  assert.equal(r5.source, 'legacy-fallback')
  assert.ok(r5.pct <= 100)
  // 0 击 → F（idx 8）
  const rank0 = resolveLiveRankIdx({ comboCount: 0, totalHitsDealt: 0, bonusTechHits: 0, killCount: 0, maxCombo: 0, hitTakenCount: 0 })
  assert.equal(rank0.idx, 8, '初始 0 击 → F')
  assert.equal(rank0.source, 'pc-sample')
  // 3 击 → SSS（idx 0）
  const rank3 = resolveLiveRankIdx({ comboCount: 3, totalHitsDealt: 3, bonusTechHits: 1, killCount: 0, maxCombo: 3, hitTakenCount: 0 })
  assert.equal(rank3.idx, 0, '3 击 → SSS')
  assert.equal(rank3.pct, 100)
  // 源码锚点
  assert.ok(SRC_ENGINE.includes('comboHudText(this.comboCount)'), 'HUD 渲染用 comboHudText')
  // 注释里保留了「旧实现 Math.min(99)」说明；去注释后不得再出现 99 截断
  const engineCode = SRC_ENGINE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1')
  assert.ok(!engineCode.includes('Math.min(99'), '旧 99 上限已移除（代码中）')
  assert.ok(SRC_ENGINE.includes('resolveComboKillRatePct({'), 'getTechHitRatePct 走数据化规则')
  assert.ok(SRC_ENGINE.includes('resolveLiveRankIdx({'), 'getLiveRankIdx 走数据化规则')
})

test('T139-FLASH-PURE：受击闪白仅 hit 态、200ms 窗口内渐隐（1→0）、其余状态 0', () => {
  assert.equal(MONSTER_HIT_FLASH_MS_DEFAULT, 200)
  const a0 = monsterHitFlashAlpha('hit', 0)
  const a100 = monsterHitFlashAlpha('hit', 100)
  assert.ok(a0 > 0.59 && a0 <= 0.61, `hit@0 → 峰值 ${a0}`)
  assert.ok(a100 > 0.29 && a100 < 0.31, `hit@100 → 半衰 ${a100}`)
  assert.equal(monsterHitFlashAlpha('hit', 199) > 0, true, '窗口内最后一 ms 仍 >0')
  assert.equal(monsterHitFlashAlpha('hit', 200), 0, '200ms 后无闪白')
  assert.equal(monsterHitFlashAlpha('hit', 250), 0)
  for (const st of ['stay', 'move', 'attack', 'down', 'dead']) assert.equal(monsterHitFlashAlpha(st, 0), 0, `${st} 态不闪白`)
  assert.equal(monsterHitFlashAlpha('hit', 0, 0), 0, 'flashMs<=0 关闭')
  assert.ok(monsterHitFlashAlpha('hit', 100, 300) > 0.39 && monsterHitFlashAlpha('hit', 100, 300) < 0.41, 'flashMs 可配（配置驱动）')
  assert.equal(monsterHitFlashAlpha('hit', 300, 300), 0, '配置的 flashMs 到期归 0')
  // 源码锚点：renderMonster 受击闪白 additive；旧冰冻蓝/眩晕/感电保留
  assert.ok(SRC_ENGINE.includes('monsterHitFlashAlpha(m.state, m.stateMs, this.monsterHitFlashMs())'), 'renderMonster 用闪白纯函数')
  assert.ok(SRC_ENGINE.includes("if (m.freezeMs > 0) {\n        r.drawRect(sx - 18, topY, 36, Math.max(24, drawY - topY), 0.35, 0.82, 1.0, 0.32, BlendMode.Additive)"), '冰冻蓝保留（未被闪白替换）')
  assert.ok(SRC_ENGINE.includes("this.text.drawText('★ 眩晕 ★'"), '眩晕星保留')
  assert.ok(SRC_ENGINE.includes('0.55, 0.92, 1.0, 0.7, BlendMode.Additive'), '感电条保留')
  // t143（R20-F4）：闪白 sprite 叠绘在第 16 参补传 f.flipV，与本体 drawAniAt / 旋转分支一致
  assert.ok(SRC_ENGINE.includes('r.drawSprite(spr.gpu, spr.sx, spr.sy, spr.w, spr.h, dx, dy, spr.w, spr.h, effFlipX, 1, 1, 1, fa, BlendMode.Additive, f.flipV)'), '受击闪白 additive 白 sprite 叠绘并传 flipV')
})

test('T139-DMGSTYLE-PURE：玩家受击 isHurt → 红字（r 高 g/b 低）；旧 gold/item/heal/crit/damage 样式不变', () => {
  const hurt = floatingDmgStyle({ isHurt: true })
  assert.deepEqual(hurt, { size: 13, r: 1.0, g: 0.25, b: 0.22 })
  assert.ok(hurt.r > 0.9 && hurt.g < 0.4 && hurt.b < 0.4, '红色（红为主）')
  // 既有样式保持不变
  assert.deepEqual(floatingDmgStyle({ kind: 'gold' }), { size: 15, r: 1.0, g: 0.84, b: 0.18 })
  assert.deepEqual(floatingDmgStyle({ crit: true }), { size: 15, r: 1.0, g: 0.84, b: 0.18 })
  assert.deepEqual(floatingDmgStyle({}), { size: 13, r: 0.98, g: 0.95, b: 0.78 })
  // 源码锚点：暴击文本「暴击 N」；玩家受击文本仍 -N（来源/文本不变）+ isHurt
  assert.ok(SRC_ENGINE.includes('text: crit ? `暴击 ${dmg}` : String(dmg)'), '暴击前缀（已改）')
  assert.ok(SRC_ENGINE.includes('text: `-${rawMobDmg}`, crit: false, isHurt: true, lifeMs: 780'), '玩家受击：文本/来源不变 + isHurt 红色')
})

/* ============================== 引擎级 harness ============================== */

const anis = new Map<string, any>()
const swordAttack1 = {
  path: 'character/swordman/animation/attack1.ani',
  images: [],
  loop: false,
  shadow: true,
  frames: Array.from({ length: 10 }, (_, i) => ({ imageIndex: 0, spriteIndex: i, posX: 0, posY: 0, delayMs: i === 9 ? 150 : 50, attackBoxes: [], damageBoxes: [] })),
  totalMs: 600,
}
const swordAttack2 = {
  path: 'character/swordman/animation/attack2.ani',
  images: [],
  loop: false,
  shadow: true,
  frames: Array.from({ length: 11 }, (_, i) => ({ imageIndex: 0, spriteIndex: i, posX: 0, posY: 0, delayMs: i === 10 ? 150 : 50, attackBoxes: [], damageBoxes: [] })),
  totalMs: 650,
}
const mobAttackAni = {
  path: 'monster/t139/animation/attack1.ani',
  images: [],
  loop: false,
  shadow: true,
  frames: [{ imageIndex: 0, spriteIndex: 0, posX: 0, posY: 0, delayMs: 600, attackBoxes: [], damageBoxes: [] }],
  totalMs: 600,
}
for (const a of [swordAttack1, swordAttack2, mobAttackAni]) anis.set(a.path, a)

interface Harness {
  engine: any
  mob: any
  pctx: any
  restore: () => void
}

function makeHarness(opts: { selfJob?: number; withRig?: boolean } = {}): Harness {
  const selfJob = opts.selfJob ?? 4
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
  const mobDef: any = {
    monsterId: 10103,
    name: 'goblin_t139',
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
    anis: { stay: '', move: '', attack: mobAttackAni.path, damage: '', damage2: '', down: '', overturn: '' },
    parsed: { width: 40, depth: 10 },
    attackInfoPaths: [],
    attackActionPaths: ['Action/Attack1.act'],
    attackActionAnis: [mobAttackAni.path],
    attackActionAttackIndex: [undefined],
    attackSpeed: 1000,
  }
  const res: any = {
    getCachedAni: (p: string) => anis.get(p),
    readAnis: async () => new Map(),
    loadImg: async () => null,
    readPvfText: async () => '',
  }
  const skSpec = (job: number, skillId: number): any => ({
    job, skillId, staticData: [], levelInfoCols: 4, levelInfoRows: [[100, 0, 0, 0]], shakeIntensity: 0, shakeMs: 0,
    maxLevel: 60, consumeMp: [], coolTimeMs: [0], castingTimeMs: [],
  })
  const catalog: any = {
    jobs: new Map([[0, { width: 40, depth: 10 }], [4, { width: 40, depth: 10 }]]),
    loadDungeonRoomMap: async () => map,
    loadMonsterDef: async () => mobDef,
    ensureMonsterIndex: async () => new Map([[10103, 'monster/t139/test.mob']]),
    loadPvfAtk: async () => null,
    peekPvfAtk: () => null,
    loadDungeonDef: async () => null,
    preloadEffectAnis: async () => undefined,
    ensurePaperdollMotion: async () => undefined,
    peekSkillCombatSpec: (job: number, id: number) => skSpec(job, id),
    loadSkillCombatSpec: async (job: number, id: number) => skSpec(job, id),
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
  const rig = opts.withRig
    ? {
        key: 'k',
        job: selfJob,
        titleName: '',
        weaponKey: '',
        layers: [
          {
            order: 1050,
            partType: 'body',
            layerDir: 'character/swordman/animation',
            anis: { attack1: swordAttack1.path, attack2: swordAttack2.path },
            varCode: 0,
            varA: 0,
            varB: 0,
          },
        ],
        loadedMotions: new Set<string>(),
        readyMotions: new Set<string>(),
      }
    : null
  const pctx: any = {
    selfActorId: 10002,
    selfName: 'P',
    selfJob,
    selfGrowType: 0,
    selfAwakening: 0,
    selfLevel: 60,
    selfMoveSpeed: 850,
    selfAttackSpeed: 1000,
    selfCastSpeed: 1000,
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
    allSkillSlots: new Map(),
    activeQuests: new Set(),
    onModifyHpMp: (hp: number) => {
      pctx.hpCur = hp
    },
    onToast: () => {},
  }
  const origWarn = console.warn
  console.warn = () => {}
  const engine = new PvfDungeonEngine({} as any, {} as any, res, catalog, tooltip, audio, client)
  engine.setVersionProfile(P as any)
  return { engine, mob: null, pctx, restore: () => (console.warn = origWarn) }
}

async function bootRoom(h: Harness): Promise<any> {
  h.engine.onDungeonInfo({ dungeonId: 1, difficulty: 0, bossX: 1, bossY: 2 })
  await new Promise((r) => setTimeout(r, 0))
  await h.engine.onDungeonRoom(
    {
      x: 1,
      y: 0,
      cleared: false,
      mapId: 4,
      monsters: [{ spawnIndex: 0, objId: 501, monsterId: 10103, level: 1, role: 0 }],
      objects: [],
      hellEnabled: false,
    } as any,
    60,
  )
  h.mob = h.engine.monsters[0]
  return h.mob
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

function freezeAttack(mob: any): void {
  mob.aiCooldownMs = 999999
  mob.attackDidHit = true
  mob.attackAtkPath = ''
}

function placeInFront(h: Harness): void {
  const mob = h.mob
  h.engine.px = mob.x - 100
  h.engine.py = mob.y
  h.engine.pz = 0
  h.engine.pFacingLeft = false
  mob.hp = 100000
}

function vfxList(engine: any): string[] {
  const out: string[] = []
  for (const v of engine.aniVfxs as any[]) for (const a of v.anis as string[]) out.push(a)
  return out
}
function countVfx(engine: any, ani: string): number {
  return vfxList(engine).filter((x) => x === ani).length
}

/* ============================== CF-27 命中火花 ============================== */

test('T139-HITSPARK-OTHER-JOB：非剑士近战普攻（job4 圣职者）命中 → 默认命中火花 updefault.ani（不再无火花；不误用剑士 slashsmall1）', async () => {
  const h = makeHarness({ selfJob: 4, withRig: true })
  try {
    const mob = await bootRoom(h)
    freezeAttack(mob)
    placeInFront(h)
    ;(h.engine as any).performNormalAttack(h.pctx)
    let hitTick = -1
    let sawDefault = false
    let sawSlash1 = false
    for (let i = 0; i < 80; i++) {
      h.engine.stepDungeon(DT, snap(), h.pctx)
      if (mob.hp < 100000 && hitTick < 0) {
        hitTick = i
        sawDefault = vfxList(h.engine).includes(T139_DEFAULT_HIT_FX_ANI)
        sawSlash1 = vfxList(h.engine).includes(SLASH1)
        break
      }
    }
    assert.ok(hitTick >= 0, 'job4 普攻应命中（mob.hp 下降）')
    assert.ok(sawDefault, `命中当 tick 推默认命中火花 ${T139_DEFAULT_HIT_FX_ANI}`)
    assert.equal(sawSlash1, false, '非剑士普攻不得误用剑士 slashsmall1')
  } finally {
    h.restore()
  }
})

test('T139-HITSPARK-SWORD-NODUP：剑士普攻仍只推 t138 的 slashsmall1，不叠加默认 updefault（无双火花）', async () => {
  const h = makeHarness({ selfJob: 0, withRig: true })
  try {
    const mob = await bootRoom(h)
    freezeAttack(mob)
    placeInFront(h)
    ;(h.engine as any).performNormalAttack(h.pctx)
    let hitTick = -1
    let sawSlash1 = false
    let sawDefault = false
    for (let i = 0; i < 80; i++) {
      h.engine.stepDungeon(DT, snap(), h.pctx)
      if (mob.hp < 100000 && hitTick < 0) {
        hitTick = i
        sawSlash1 = vfxList(h.engine).includes(SLASH1)
        sawDefault = vfxList(h.engine).includes(T139_DEFAULT_HIT_FX_ANI)
        break
      }
    }
    assert.ok(hitTick >= 0, 'job0 普攻应命中')
    assert.ok(sawSlash1, '保留 t138：剑士普攻命中 slashsmall1')
    assert.equal(sawDefault, false, '剑士普攻不再叠默认 updefault')
  } finally {
    h.restore()
  }
})

test('T139-HITSPARK-RECT：通用矩形技能命中（applyHitboxDamage 无 hitAni）→ 默认火花；显式 hitAni → 用该特效；null → 不追加；每怪每 tick 去重', async () => {
  const h = makeHarness({ selfJob: 4 })
  try {
    const mob = await bootRoom(h)
    freezeAttack(mob)
    placeInFront(h)
    const eng = h.engine as any
    const box = (): void => {
      eng.applyHitboxDamage(mob.x - 30, mob.x + 30, mob.y - 40, mob.y + 40, 100, 0, 0, 'damage', h.pctx)
    }
    box()
    assert.equal(countVfx(eng, T139_DEFAULT_HIT_FX_ANI), 1, '通用矩形命中 → 1 个默认命中火花')
    assert.ok(mob.hp < 100000, '命中/伤害逻辑不变（仍扣血）')
    // 同 tick 再次命中同一怪 → 去重（不再新增）
    box()
    assert.equal(countVfx(eng, T139_DEFAULT_HIT_FX_ANI), 1, '同一 tick 同怪只推 1 个默认火花（去重/限流）')
    // 模拟下一 tick（清空限流集合）：可再次推
    eng.hitFxTickMobs.clear()
    box()
    assert.equal(countVfx(eng, T139_DEFAULT_HIT_FX_ANI), 2, '下一 tick 可再次推（每 tick 限 1）')
    // 显式 hitAni（t138 专属技能语义）：用该特效，不叠默认
    eng.hitFxTickMobs.clear()
    const before = countVfx(eng, T139_DEFAULT_HIT_FX_ANI)
    eng.applyHitboxDamage(mob.x - 30, mob.x + 30, mob.y - 40, mob.y + 40, 100, 0, 0, 'damage', h.pctx, undefined, 'common/hiteffect/animation/slashsmall2.ani')
    assert.equal(countVfx(eng, 'common/hiteffect/animation/slashsmall2.ani'), 1, '显式 hitAni 仍生效（t138）')
    assert.equal(countVfx(eng, T139_DEFAULT_HIT_FX_ANI), before, '有显式 hitAni 时不叠默认火花')
    // 显式 null：不追加任何命中特效
    eng.hitFxTickMobs.clear()
    const beforeNull = vfxList(eng).length
    eng.applyHitboxDamage(mob.x - 30, mob.x + 30, mob.y - 40, mob.y + 40, 100, 0, 0, 'damage', h.pctx, undefined, null)
    assert.equal(vfxList(eng).length, beforeNull, 'hitAni=null → 不追加命中火花')
  } finally {
    h.restore()
  }
})

/* ============================== CF-07 受击闪白（渲染状态可达） ============================== */

function makeFlashProbe(): { engine: any; rects: any[][]; restore: () => void } {
  const rects: any[][] = []
  const renderer: any = {
    drawShadow: () => {},
    drawRect: (...a: any[]) => rects.push(a),
    drawSprite: () => {},
    drawSpriteRotated: () => {},
  }
  const textStub: any = { drawText: () => {} }
  const catalog: any = {
    drawAniAt: () => ({ topY: 100, drawn: true }),
  }
  const origWarn = console.warn
  console.warn = () => {}
  try {
    // res 为 {}：没有 getCachedAni → 受击闪白走矩形 additive 回退（t88 harness 同样场景）
    const engine: any = new PvfDungeonEngine(renderer, textStub, {} as any, catalog, {} as any, {} as any, {} as any, DEFAULT_PHYSICS_PROFILE)
    return { engine, rects, restore: () => (console.warn = origWarn) }
  } finally {
    console.warn = origWarn
  }
}

function fakeMonster(over: any = {}): any {
  return {
    objId: 501,
    monsterId: 10103,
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
const isWhiteAdditive = (a: any[]): boolean => a[4] === 1 && a[5] === 1 && a[6] === 1 && (a[8] === undefined || a[8] === 1)

test('T139-HITFLASH-RENDER：受击态 hit → additive 白叠加（stateMs<200ms 渐隐）；非 hit/过期不叠加；冰冻蓝保留', () => {
  const p = makeFlashProbe()
  try {
    p.engine.renderMonster(fakeMonster({ state: 'hit', stateMs: 0 }), 0, 0, 0)
    const white0 = p.rects.filter(isWhiteAdditive)
    assert.equal(white0.length, 1, 'hit@0：叠加 1 次 additive 白')
    assert.ok(Math.abs(white0[0][7] - 0.6) < 0.01, `hit@0 alpha≈0.6（实际 ${white0[0][7]}）`)
    p.rects.length = 0
    p.engine.renderMonster(fakeMonster({ state: 'hit', stateMs: 100 }), 0, 0, 0)
    const white100 = p.rects.filter(isWhiteAdditive)
    assert.equal(white100.length, 1)
    assert.ok(white100[0][7] > 0.25 && white100[0][7] < 0.35, `hit@100ms 半衰（${white100[0][7]}）`)
    p.rects.length = 0
    p.engine.renderMonster(fakeMonster({ state: 'hit', stateMs: 200 }), 0, 0, 0)
    assert.equal(p.rects.filter(isWhiteAdditive).length, 0, 'hit@200ms 不闪')
    for (const st of ['stay', 'move', 'attack', 'down', 'dead']) {
      p.rects.length = 0
      p.engine.renderMonster(fakeMonster({ state: st, stateMs: 0 }), 0, 0, 0)
      assert.equal(p.rects.filter(isWhiteAdditive).length, 0, `${st} 态不闪白`)
    }
    // 冰冻蓝 (0.35,0.82,1.0,0.32) 仍绘制（且不是白色叠加）
    p.rects.length = 0
    p.engine.renderMonster(fakeMonster({ state: 'hit', stateMs: 0, freezeMs: 100 }), 0, 0, 0)
    assert.equal(p.rects.filter((a) => a[4] === 0.35 && a[5] === 0.82 && a[6] === 1.0).length, 1, 'hit 态 + 冻结：冰冻蓝仍绘制（未被闪白替换）')
    assert.equal(p.rects.filter(isWhiteAdditive).length, 1, 'hit 态 + 冻结：闪白仍叠')
  } finally {
    p.restore()
  }
})

/**
 * t143（R20-F4）：生产 sprite 路径的闪白叠加（非矩形回退）——res 提供 getCachedAni/ensureImg，帧带 flipV。
 * 记录 renderer.drawSprite 参数：drawSprite(gpu,sx,sy,sw,sh,dx,dy,dw,dh,flipX,r,g,b,a,blend,flipY)（第 16 参=帧 flipV）。
 */
function makeSpriteFlashProbe(flipV: boolean): { engine: any; sprites: any[][]; restore: () => void } {
  const sprites: any[][] = []
  const frame = {
    imageIndex: 0,
    spriteIndex: 0,
    posX: 0,
    posY: 0,
    delayMs: 500,
    flipH: false,
    flipV,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    attackBoxes: [],
    damageBoxes: [],
  }
  const ani = { path: 'monster/t143/damage.ani', images: ['Common/Test/Anim.img'], loop: false, shadow: false, frames: [frame], totalMs: 500 }
  const aspect = { gpu: { tex: 'g' }, sx: 0, sy: 0, w: 40, h: 64, keyX: 0, keyY: 0 }
  const res: any = {
    getCachedAni: (p: string) => (p === ani.path ? ani : undefined),
    ensureImg: () => ({ frames: [aspect] }),
  }
  const renderer: any = {
    drawShadow: () => {},
    drawRect: () => {},
    drawSprite: (...a: any[]) => sprites.push(a),
    drawSpriteRotated: () => {
      throw new Error('非旋转帧不应走 drawSpriteRotated')
    },
  }
  const catalog: any = { drawAniAt: () => ({ topY: 100, drawn: true }) }
  const origWarn = console.warn
  console.warn = () => {}
  try {
    const engine: any = new PvfDungeonEngine(renderer, { drawText: () => {} } as any, res, catalog, {} as any, {} as any, {} as any, DEFAULT_PHYSICS_PROFILE)
    return { engine, sprites, restore: () => (console.warn = origWarn) }
  } finally {
    console.warn = origWarn
  }
}

test('T139-HITFLASH-SPRITE-FLIPV（t143）：受击闪白 sprite 路径 additive 白 + 第 16 参传帧 flipV（true/false 两向）', () => {
  for (const flipV of [true, false]) {
    const p = makeSpriteFlashProbe(flipV)
    try {
      const m = fakeMonster({
        state: 'hit',
        stateMs: 0,
        facingLeft: false,
        def: {
          floatingHeight: 0,
          anis: { stay: '', move: '', attack: '', damage: 'monster/t143/damage.ani', damage2: '', down: '', overturn: '' },
        },
      })
      p.engine.renderMonster(m, 0, 0, 0)
      assert.equal(p.sprites.length, 1, `hit 态应走 sprite 闪白叠加 1 次（非矩形回退）；flipV=${flipV}`)
      const a = p.sprites[0]
      assert.equal(a[9], false, 'effFlipX = facingLeft(false) !== flipH(false) → false')
      assert.equal(a[10], 1)
      assert.equal(a[11], 1)
      assert.equal(a[12], 1)
      assert.ok(Math.abs(a[13] - 0.6) < 0.01, `hit@0 alpha≈0.6（实际 ${a[13]}）`)
      assert.equal(a[14], 1, '第 15 参 = BlendMode.Additive（枚举值 1，白色加色叠加）')
      assert.equal(a[15], flipV, `第 16 参（flipY）必须等于帧 flipV=${flipV}（t143/R20-F4 修复；与本体 drawAniAt 传参一致）`)
    } finally {
      p.restore()
    }
  }
})

/* ============================== CF-20/21 伤害数字 ============================== */

test('T139-CRIT-TEXT：暴击时伤害数字文本为「暴击 N」，普通伤害纯数字', async () => {
  const h = makeHarness({ selfJob: 0 })
  try {
    const mob = await bootRoom(h)
    freezeAttack(mob)
    placeInFront(h)
    const origRand = Math.random
    try {
      Math.random = () => 0
      ;(h.engine as any).damageSingleMonster(mob, 100, 0, 0, 'damage', h.pctx)
      const critText = h.engine.dmgTexts[h.engine.dmgTexts.length - 1]
      assert.equal(critText.crit, true, 'Math.random=0 → 暴击')
      assert.match(critText.text, /^暴击 \d+$/, `暴击文本「暴击 N」（实际 ${critText.text}）`)
      Math.random = () => 0.999
      mob.hp = 100000
      ;(h.engine as any).damageSingleMonster(mob, 100, 0, 0, 'damage', h.pctx)
      const plainText = h.engine.dmgTexts[h.engine.dmgTexts.length - 1]
      assert.equal(plainText.crit, false, 'Math.random=0.999 → 不暴击')
      assert.match(plainText.text, /^\d+$/, `普通伤害纯数字（实际 ${plainText.text}）`)
    } finally {
      Math.random = origRand
    }
  } finally {
    h.restore()
  }
})

test('T139-HURT-RED：怪物攻击命中玩家 → 伤害数字 isHurt（红字样式），文本仍 -N、来源不变', async () => {
  const h = makeHarness({ selfJob: 0 })
  try {
    const mob = await bootRoom(h)
    h.engine.px = mob.x + 10
    h.engine.py = mob.y
    h.engine.pz = 0
    h.engine.invulnMs = 0
    mob.aiCooldownMs = 0
    const hp0 = h.pctx.hpCur
    for (let i = 0; i < 120 && h.pctx.hpCur === hp0; i++) h.engine.stepDungeon(DT, snap(), h.pctx)
    assert.ok(h.pctx.hpCur < hp0, '玩家应受到怪物攻击伤害')
    const hurt = (h.engine.dmgTexts as any[]).find((t) => t.isHurt === true)
    assert.ok(hurt, '玩家受击数字带 isHurt')
    assert.match(hurt.text, /^-\d+$/, '文本仍 -N（来源/字面逻辑不变）')
    assert.deepEqual(floatingDmgStyle(hurt), { size: 13, r: 1.0, g: 0.25, b: 0.22 }, '受击数字走红字样式')
  } finally {
    h.restore()
  }
})

/* ============================== 引擎级连击口径 ============================== */

test('T139-COMBO-ENGINE：真实命中 3 次 → comboCount=3、连击杀伤率 100%、SSS；初始 0 击 → 0%/F；上限 100', async () => {
  const h = makeHarness({ selfJob: 0 })
  try {
    const mob = await bootRoom(h)
    freezeAttack(mob)
    placeInFront(h)
    const eng = h.engine as any
    assert.equal(eng.getTechHitRatePct(), 0, '初始 0 击 → 0%')
    assert.equal(eng.getLiveRankIdx(), 8, '初始 → F(8)')
    for (let i = 0; i < 3; i++) {
      mob.hp = 100000
      eng.damageSingleMonster(mob, 100, 0, 0, 'damage', h.pctx)
    }
    assert.equal(eng.comboCount, 3, '3 击连击数')
    assert.equal(eng.totalHitsDealt, 3)
    assert.equal(eng.getTechHitRatePct(), 100, 'PC 实测口径：3 击 → 100% 连击杀伤率')
    assert.equal(eng.getLiveRankIdx(), 0, 'PC 实测口径：3 击 → SSS(0)')
    assert.ok(eng.getTechHitRatePct() <= 100, '上限 100')
    // 源码锚点：顿帧保持禁用（PC 无证据，不恢复）
    assert.equal((DEFAULT_PHYSICS_PROFILE as any).lineA.hitstop.ticks, 0, 'hitstop.ticks 仍 0（不臆造顿帧）')
  } finally {
    h.restore()
  }
})

/* ============================== t138 回归锚点（CF-17 已做，不重复） ============================== */

test('T139-T138-ANCHORS：震屏仍由 t138 applySkillShake 消费 .skl [shake screen]；普攻命中 slashsmall1 锚点保留', () => {
  assert.ok(SRC_ENGINE.includes('private applySkillShake('), 'applySkillShake 保留')
  assert.ok(SRC_ENGINE.includes('const spec = this.catalog.peekSkillCombatSpec(pctx.selfJob, skillId)'), '震屏消费 .skl 数据')
  assert.ok(SRC_ENGINE.includes('this.applySkillShake(71, 480, 3.5, pctx'), '枪手震屏调用点保留')
  for (const sid of [71, 45, 40, 75]) {
    assert.ok(new RegExp(`this\\.applySkillShake\\(${sid},`).test(SRC_ENGINE), `技能 #${sid} 震屏调用保留`)
  }
  assert.ok(SRC_ENGINE.includes('this.applySkillShake(act.skillId, isFullCharge ? 460 : 240'), '#12/#41 激光震屏仍按 act.skillId 走 .skl 数据/回退')
  assert.ok(SRC_ENGINE.includes('const t138Covered ='), 't138 剑士普攻命中特效条件保留')
  assert.ok(SRC_ENGINE.includes('NORMAL_ATTACK_HIT_FX[0]'), 't138 普攻命中特效常量保留')
})
