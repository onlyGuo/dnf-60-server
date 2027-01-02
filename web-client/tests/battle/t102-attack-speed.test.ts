// t102（P0，t95 §2.2/§3.5/§4/§5 A1/A2/A5 + t101 接口）：怪物攻速/频次——
//  1) 默认 scalePolicy='divide'：goblin 400 + .ani 520/240 → 1300/600（PVF 语义依据、EXE 消费点待证）；legacy 显式 opt-in 仍可达 520/240；
//  2) [cooltime] 消费：攻击结束优先 cooltimeMs[attackIndex]（原值 ms、不乘 jitter、不除 scale）；索引来自 `.act [SET ACTION][ATTACK] n`（t101
//     attackActionAttackIndex）或攻击动作序号 0（语义 [待证]）；无 cooltime 的旧式怪回退 [attack delay]：divide → attackDelay/scale、不乘 jitter；
//     legacy opt-in → attackDelay×(0.75+rand×0.35)；
//  3) 初始冷却 650+(i%4)*260 → lineA.monsterCooldown 默认 0；受击后 max(aiCooldownMs, hit.delayMs) → 默认 none（hitCooldownMode）；
//  4) 玩家连段阈值 165ms/250ms → lineA.playerCombo 可覆盖（默认保持现值 [待证]）；battleTiming 导出默认常量；
//  5) 源码锚点：dungeonEngine/monsterAi/pvfCatalog 接线；dist 入口断言不硬编码会过期的旧文件名（t107/R13-F2）。
//  6) t107/R13-F1 防回归：真实 PVF `.ani` 字节（tongbae 408B 1330ms / attack_0 103B 1200ms / foreman attack1 428B 520ms）
//     → parseBinaryAni 成功无诊断 → monsterAttackAniTiming → 真实 loadMonsterDef 缓存 → monsterAttackAniInput → decideMonsterAction ÷scale。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t102-attack-speed.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { A12_BASELINE_PROFILE, decideMonsterAction, parseMobScript } from '../../src/data-pvf/index.ts'
import { parseActScript } from '../../src/data-pvf/actParser.ts'
import { DEFAULT_PHYSICS_PROFILE, parsePhysicsProfile } from '../../src/data/physicsProfile.ts'
import { CH12_PROFILE, CH12_LINEA } from '../../src/data/profileData.ts'
import {
  PLAYER_COMBO_REATTACK_THRESHOLD_MS,
  COMBO_RESET_GRACE_MS,
  resolveComboWindowMs,
  monsterAttackAniTiming,
} from '../../src/data/battleTiming.ts'
import { PvfCatalog } from '../../src/pvfCatalog.ts'
import { parseBinaryAni, normalizePvfPath } from '../../src/pvfFormat.ts'
import { PvfDungeonEngine } from '../../src/dungeonEngine.ts'

const FIX = (name: string): string => fs.readFileSync(fileURLToPath(new URL('../data-pvf/fixtures/' + name, import.meta.url)), 'utf8')
const SRC_AI = fs.readFileSync(fileURLToPath(new URL('../../src/data-pvf/monsterAi.ts', import.meta.url)), 'utf8')
const SRC_ENGINE = fs.readFileSync(fileURLToPath(new URL('../../src/dungeonEngine.ts', import.meta.url)), 'utf8')
const SRC_PVF = fs.readFileSync(fileURLToPath(new URL('../../src/pvfCatalog.ts', import.meta.url)), 'utf8')
const P = A12_BASELINE_PROFILE
const goblin = parseMobScript(FIX('goblin.mob.txt'), 'monster/goblin/goblin.mob')
const botticelli = parseMobScript(FIX('botticelli.mob.txt'), 'monster/act8/botticelli/botticelli.mob')
const chiefmong = parseMobScript(FIX('chiefmong.mob.txt'), 'monster/act8/chiefmong/chiefmong.mob')

/** 真实 Goblin Attack1.ani 帧时序（A12）：5 帧 delay 80,80,80,80,200（total 520ms）；首个 0x0F 帧框在帧 3（起点 240）。 */
const goblinAni = {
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
} as any
const goblinTiming = monsterAttackAniTiming(goblinAni)
const attackState = { state: 'attack' as const, stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 550, y: 300, z: 0, facingLeft: true, attackDidHit: false }
const stayState = { state: 'stay' as const, stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 320, y: 240, z: 0, facingLeft: false }
const target = { x: 500, y: 300, z: 0 }

test('T102-DIVIDE：goblin 400 默认 divide → 1300/600（.ani 520/240 ÷0.4）；divide 显式同义；legacy 显式 opt-in 仍可达 520/240', () => {
  assert.equal(goblinTiming?.totalDurationMs, 520)
  assert.equal(goblinTiming?.hitFrameStartMs, 240)
  // 默认（A12 profile 显式 scalePolicy='divide'）
  assert.equal((P.monster as any).attackSpeed.scalePolicy, 'divide')
  const hit = decideMonsterAction({ profile: P as any, mob: goblin as any, state: { ...attackState, stateMs: 560 }, target, dtMs: 40, attackAni: goblinTiming, rng: () => 0.5 })
  assert.equal(hit.attackSpeedScalePolicy, 'divide')
  assert.equal(hit.attackSpeedScaleApplied, true)
  assert.equal(hit.attackSpeedScale, 0.4)
  assert.equal(hit.attack?.baseTotalMs, 520)
  assert.equal(hit.attack?.baseWindupMs, 240)
  assert.equal(hit.attack?.totalMs, 1300, '520/0.4=1300（PVF 语义依据；EXE 消费点待证）')
  assert.equal(hit.attack?.windupMs, 600, '240/0.4=600')
  assert.equal(hit.attack?.timingSource, 'ani')
  assert.equal(hit.attack?.hitPoint, true, 'stateMs 560+40=600 → 首次命中')
  const early = decideMonsterAction({ profile: P as any, mob: goblin as any, state: { ...attackState, stateMs: 550 }, target, dtMs: 40, attackAni: goblinTiming, rng: () => 0.5 })
  assert.equal(early.attack?.hitPoint, false, '590ms < 600ms 未命中')
  // divide 显式 opt-in 仍可达（与默认同义）
  const pDiv = structuredClone(P as any)
  ;(pDiv.monster as any).attackSpeed.scalePolicy = 'divide'
  const div = decideMonsterAction({ profile: pDiv, mob: goblin as any, state: attackState, target, dtMs: 220, attackAni: goblinTiming, rng: () => 0.5 })
  assert.equal(div.attack?.totalMs, 1300)
  assert.equal(div.attack?.windupMs, 600)
  // legacy 显式 opt-in：旧 Web 不缩放 → 520/240（命中 240）
  const pLeg = structuredClone(P as any)
  ;(pLeg.monster as any).attackSpeed.scalePolicy = 'legacy'
  const leg = decideMonsterAction({ profile: pLeg, mob: goblin as any, state: attackState, target, dtMs: 220, attackAni: goblinTiming, rng: () => 0.5 })
  assert.equal(leg.attackSpeedScalePolicy, 'legacy')
  assert.equal(leg.attackSpeedScaleApplied, false)
  assert.equal(leg.attack?.totalMs, 520)
  assert.equal(leg.attack?.windupMs, 240)
  assert.ok(leg.warnings.some((w) => w.includes('t102') && w.includes('legacy')), 'legacy opt-in 告警可见')
  // 无 attackAni 的旧式回退：默认 divide → 220/0.4=550、520/0.4=1300
  const fb = decideMonsterAction({ profile: P as any, mob: goblin as any, state: attackState, target, dtMs: 220, rng: () => 0.5 })
  assert.equal(fb.attack?.timingSource, 'fallback')
  assert.equal(fb.attack?.windupMs, 550)
  assert.equal(fb.attack?.totalMs, 1300)
})

test('T102-COOLTIME：botticelli/chiefmong 样本 [cooltime] 按 .act [SET ACTION][ATTACK] n 索引消费（原值 ms、不乘 jitter、不除 scale；randomDraws 不消耗）', () => {
  // `.act` 的 [SET ACTION] [ATTACK] n（t101 parseActScript 已解析；语义 [待证]）
  const tongbae = parseActScript(FIX('act-botticelli-tongbae.act.txt'), 'monster/act8/botticelli/action/tongbae.act')
  assert.equal(tongbae.baseAni, 'monster/act8/botticelli/animation/tongbae.ani')
  assert.equal(tongbae.setActionAttackIndex, 17)
  const chiefAct0 = parseActScript(FIX('act-chiefmong-attack_0.act.txt'), 'monster/act8/chiefmong/action/attack_0.act')
  assert.equal(chiefAct0.setActionAttackIndex, 1)
  // botticelli: [cooltime] 24 项（索引 17=4000）；attackSpeed 1000 → 冷却 4000（不是 1500×jitter）
  assert.ok(Array.isArray(botticelli.cooltimeMs) && botticelli.cooltimeMs.length >= 18)
  assert.equal(botticelli.cooltimeMs[17], 4000)
  const botEnd = decideMonsterAction({
    profile: P as any, mob: botticelli as any, attackIndex: 17,
    state: { ...attackState, stateMs: 1000000, x: 600 }, target, dtMs: 30000, rng: () => 0.5,
  })
  assert.equal(botEnd.nextState, 'stay')
  assert.equal(botEnd.nextAiCooldownMs, 4000, 'botticelli [cooltime][17]=4000 原值')
  assert.equal(botEnd.cooldownSource, 'cooltime')
  assert.equal(botEnd.attackIndexUsed, 17)
  assert.equal(botEnd.randomDraws.length, 0, 'cooltime 不乘 jitter → 不抽随机数')
  // 不除 scale：同一攻击 attackSpeed=850 → 冷却仍 4000（4000/0.85 不成立）
  const botEnd850 = decideMonsterAction({
    profile: P as any, mob: { ...botticelli, attackSpeed: 850 } as any, attackIndex: 17,
    state: { ...attackState, stateMs: 1000000, x: 600 }, target, dtMs: 30000, rng: () => 0.5,
  })
  assert.equal(botEnd850.attackSpeedScale, 0.85)
  assert.equal(botEnd850.nextAiCooldownMs, 4000, 'cooltime 原值不除 scale')
  // chiefmong: [cooltime] 3×500；.act attack_0 → n=1 → 500
  assert.deepEqual(chiefmong.cooltimeMs, [500, 500, 500])
  const chiefEnd = decideMonsterAction({
    profile: P as any, mob: chiefmong as any, attackIndex: 1,
    state: { ...attackState, stateMs: 1000000, x: 600, attackDidHit: true }, target, dtMs: 30000, rng: () => 0.5,
  })
  assert.equal(chiefEnd.nextAiCooldownMs, 500, 'chiefmong [cooltime][1]=500 原值')
  assert.equal(chiefEnd.cooldownSource, 'cooltime')
  // 索引越界/无 cooltime → 回退 [attack delay]（divide → attackDelay/scale）
  const botOutOfRange = decideMonsterAction({
    profile: P as any, mob: { ...chiefmong, attackDelayMs: 1500, cooltimeMs: [500] } as any, attackIndex: 1,
    state: { ...attackState, stateMs: 1000000, x: 600, attackDidHit: true }, target, dtMs: 30000, rng: () => 0.5,
  })
  assert.equal(botOutOfRange.cooldownSource, 'attackDelay')
  assert.equal(botOutOfRange.nextAiCooldownMs, 1500 / 0.85, 'divide：1500/0.85=1764.7（chiefmong attackSpeed 850，不乘 jitter）')
  // 旧式怪（goblin 无 cooltime）：divide 1500/0.4=3750；legacy 1500×0.925=1387.5（抽 1 个随机数）
  const gEnd = decideMonsterAction({ profile: P as any, mob: goblin as any, state: { ...attackState, stateMs: 1000000, attackDidHit: true }, target, dtMs: 3000, rng: () => 0.5 })
  assert.equal(gEnd.cooldownSource, 'attackDelay')
  assert.equal(gEnd.nextAiCooldownMs, 1500 / 0.4, 'goblin 400：divide 冷却 3750（不乘 jitter）')
  assert.equal(gEnd.randomDraws.length, 0)
  const pLeg = structuredClone(P as any)
  ;(pLeg.monster as any).attackSpeed.scalePolicy = 'legacy'
  const gLeg = decideMonsterAction({ profile: pLeg, mob: goblin as any, state: { ...attackState, stateMs: 1000000, attackDidHit: true }, target, dtMs: 3000, rng: () => 0.5 })
  assert.equal(gLeg.cooldownSource, 'attackDelay')
  assert.ok(Math.abs(gLeg.nextAiCooldownMs - 1500 * (0.75 + 0.5 * 0.35)) < 1e-9, 'legacy：1500×0.925=1387.5')
  assert.equal(gLeg.randomDraws.length, 1, 'legacy：jitter 抽 1 个随机数')
})

test('T102-COOL-INDEX：PvfCatalog.loadMonsterDef 回填 attackActionAttackIndex（botticelli attack[0]=tongbae.act → 17；chiefmong attack[0]=attack_0.act → 1）', async () => {
  const BOT = 'monster/act8/botticelli/botticelli.mob'
  const CHIEF = 'monster/act8/chiefmong/chiefmong.mob'
  const texts = new Map<string, string>()
  texts.set(BOT, FIX('botticelli.mob.txt'))
  texts.set(CHIEF, FIX('chiefmong.mob.txt'))
  for (const k of ['stay', 'move', 'damage1', 'damage2', 'down', 'overturn', 'tongbae']) {
    texts.set(`monster/act8/botticelli/action/${k}.act`, FIX(`act-botticelli-${k}.act.txt`))
  }
  for (const k of ['stay', 'move', 'attack_0']) texts.set(`monster/act8/chiefmong/action/${k}.act`, FIX(`act-chiefmong-${k}.act.txt`))
  const genericAct = (p: string): string => {
    const name = (p.split('/').pop() ?? 'x.act').replace(/\.act$/, '.ani')
    return `[MOTION]\n\t[BASE ANI] \`../Animation/${name}\`\n[/MOTION]\n`
  }
  const res: any = {
    readLst: async (p: string) =>
      p !== 'monster/monster.lst'
        ? new Map()
        : new Map<number, string>([
            [10101, BOT],
            [10102, CHIEF],
          ]),
    readPvfText: async (p: string) => {
      const hit = texts.get(p)
      if (hit !== undefined) return hit
      if (p.endsWith('.act')) return genericAct(p)
      return null
    },
    readAnis: async () => new Map(),
    loadImg: async () => null,
  }
  const cat: any = new PvfCatalog(res)
  const botDef = await cat.loadMonsterDef(10101)
  assert.ok(botDef, 'botticelli def')
  assert.deepEqual(botDef.attackActionAnis?.slice(0, 1), ['monster/act8/botticelli/animation/tongbae.ani'])
  assert.equal(botDef.attackActionAttackIndex?.[0], 17, 'attack[0]=Tongbae.act 的 [SET ACTION][ATTACK] 17')
  assert.ok(Array.isArray(botDef.cooltimeMs) && botDef.cooltimeMs[17] === 4000)
  const chiefDef = await cat.loadMonsterDef(10102)
  assert.ok(chiefDef, 'chiefmong def')
  assert.equal(chiefDef.attackActionAttackIndex?.[0], 1, 'attack[0]=Attack_0.act 的 [SET ACTION][ATTACK] 1')
  assert.deepEqual(chiefDef.cooltimeMs, [500, 500, 500])
})

test('T102-PROFILE：lineA.playerCombo 与 lineA.monsterCooldown 默认（165/250、0/0/none）及 JSON 可覆盖；battleTiming 默认常量保持现值', () => {
  // 默认（ch12.lineA.json → CH12_LINEA → parsePhysicsProfile → DEFAULT_PHYSICS_PROFILE）
  assert.equal(DEFAULT_PHYSICS_PROFILE.lineA.playerCombo?.reattackThresholdMs, 165, '玩家可再攻击阈值默认 165（[待证]）')
  assert.equal(DEFAULT_PHYSICS_PROFILE.lineA.playerCombo?.resetGraceMs, 250, '连段窗口容差默认 250（[待证]）')
  assert.equal(DEFAULT_PHYSICS_PROFILE.lineA.monsterCooldown?.initialCooldownMs, 0, '初始冷却自造 650 去除 → 默认 0')
  assert.equal(DEFAULT_PHYSICS_PROFILE.lineA.monsterCooldown?.initialCooldownStaggerMs, 0)
  assert.equal(DEFAULT_PHYSICS_PROFILE.lineA.monsterCooldown?.hitCooldownMode, 'none', '受击后 max(aiCooldownMs,hit.delayMs) 默认不消费')
  // battleTiming 导出默认常量（保持现值）
  assert.equal(PLAYER_COMBO_REATTACK_THRESHOLD_MS, 165)
  assert.equal(COMBO_RESET_GRACE_MS, 250)
  assert.equal(resolveComboWindowMs(706, 250), 956)
  // profile JSON 可覆盖（经 parsePhysicsProfile；非法回落默认并告警）
  const la: any = JSON.parse(JSON.stringify(CH12_LINEA))
  la.playerCombo.reattackThresholdMs = 200
  la.playerCombo.resetGraceMs = 320
  la.monsterCooldown.initialCooldownMs = 650
  la.monsterCooldown.initialCooldownStaggerMs = 260
  la.monsterCooldown.hitCooldownMode = 'hit-delay'
  const parsed = parsePhysicsProfile(CH12_PROFILE, la)
  assert.ok(parsed.profile, 'parse ok')
  assert.equal(parsed.profile!.lineA.playerCombo?.reattackThresholdMs, 200, 'profile 可覆盖玩家阈值')
  assert.equal(parsed.profile!.lineA.playerCombo?.resetGraceMs, 320, 'profile 可覆盖连段容差')
  assert.equal(parsed.profile!.lineA.monsterCooldown?.initialCooldownMs, 650, 'profile 可恢复旧初始冷却 650')
  assert.equal(parsed.profile!.lineA.monsterCooldown?.initialCooldownStaggerMs, 260)
  assert.equal(parsed.profile!.lineA.monsterCooldown?.hitCooldownMode, 'hit-delay')
})

test('T102-ANCHOR：dungeonEngine 消费 [cooltime] 索引/.act 攻击动画/连段阈值 profile；monsterAi 默认 divide + cooltime + 无 jitter；pvfCatalog 保存 attackActionAttackIndex', () => {
  assert.ok(SRC_AI.includes("scalePolicyRaw === 'legacy' ? 'legacy' : 'divide'"), 'monsterAi：默认 divide，legacy 显式 opt-in')
  assert.ok(SRC_AI.includes('const ct = prog.cooltimeMs[attackIndexUsed]'), 'monsterAi：优先 [cooltime][attackIndex]')
  assert.ok(SRC_AI.includes("nextAiCooldownMs = ct") && SRC_AI.includes('cooldownSource = \'cooltime\''), 'cooltime 原值 ms（不乘 jitter、不除 scale）')
  assert.ok(SRC_AI.includes('nextAiCooldownMs = prog.attackDelayMs / attackSpeedScaleUsed'), '无 cooltime：divide → attackDelay/scale')
  assert.ok(SRC_AI.includes('nextAiCooldownMs = prog.attackDelayMs * (jMin + draw() * jRange)'), 'legacy opt-in 才乘旧 jitter')
  // dungeonEngine：.act 攻击动画时序 / 攻击索引 / 初始冷却 / 受击冷却 / 连段阈值
  assert.ok(SRC_ENGINE.includes("aniPath = m.def?.attackActionAnis?.[0] ?? ''"), 'action-only 怪用 .act BASE ANI 作攻击时序')
  assert.ok(SRC_ENGINE.includes('attackIndex: this.monsterAttackIndexInput(m)'), '发起攻击传 attackIndex（[cooltime] 索引 n / 动作序号 0）')
  assert.ok(SRC_ENGINE.includes('m.attackIndex = decision.attackIndexUsed'), '发起后记录本次攻击索引')
  assert.ok(SRC_ENGINE.includes('const fromAct = m.def?.attackActionAttackIndex?.[0]'), '.act [SET ACTION][ATTACK] n → 攻击索引')
  assert.ok(SRC_ENGINE.includes('this.profile.lineA.monsterCooldown?.initialCooldownMs ?? 0'), '初始冷却 profile 化（默认 0）')
  assert.ok(SRC_ENGINE.includes("this.profile.lineA.monsterCooldown?.hitCooldownMode === 'hit-delay'"), '受击冷却默认 none（仅 hit-delay opt-in 抬 aiCooldownMs）')
  assert.ok(SRC_ENGINE.includes('this.profile.lineA.playerCombo?.reattackThresholdMs ?? PLAYER_COMBO_REATTACK_THRESHOLD_MS'), '玩家可再攻击阈值 profile 化')
  assert.ok(SRC_ENGINE.includes('this.profile.lineA.playerCombo?.resetGraceMs ?? COMBO_RESET_GRACE_MS'), '连段窗口容差 profile 化')
  // pvfCatalog：.act SET ACTION index 保存
  assert.ok(SRC_PVF.includes('attackActionAttackIndex?: Array<number | undefined>'), 'PvfMonsterDef.attackActionAttackIndex')
  assert.ok(SRC_PVF.includes('const actionAttackIdx = new Map<string, number | undefined>()'), 'loadMonsterDef 收集 .act SET ACTION 索引')
  // t107/R13-F2：不再硬编码会过期的旧 dist 文件名（旧 index-CceF_ZJN.js 已随重建删除）；改从 dist/index.html 读当前入口。
  // 若 dist 存在（tracked dist 或临时构建）则断言入口文件存在、非空且 assets 下只有一个当前 index-*.js。
  const distDir = fileURLToPath(new URL('../../dist/', import.meta.url))
  const indexPath = distDir + 'index.html'
  if (fs.existsSync(indexPath)) {
    const html = fs.readFileSync(indexPath, 'utf8')
    const m = /src=["']\.\/assets\/(index-[A-Za-z0-9_-]+\.js)["']/.exec(html)
    assert.ok(m, 'dist/index.html 应引用当前 ./assets/index-*.js 入口')
    const entryPath = distDir + 'assets/' + m[1]
    assert.ok(fs.existsSync(entryPath) && fs.statSync(entryPath).size > 0, `dist 入口 ${m[1]} 应存在且非空`)
    const entries = fs.readdirSync(distDir + 'assets').filter((f) => /^index-.*\.js$/.test(f))
    assert.deepEqual(entries, [m[1]], 'dist/assets 应只存在 index.html 引用的当前 index-*.js 入口')
  }
})

test('T102-REAL-ANI-R13：真实 .ani 字节（tongbae 1330 / attack_0 1200 / foreman attack1 520）→ parseBinaryAni 成功无诊断 → monsterAttackAniTiming → 真实 loadMonsterDef 缓存 → monsterAttackAniInput → decideMonsterAction ÷scale', async () => {
  const BIN = (name: string): Uint8Array => new Uint8Array(fs.readFileSync(fileURLToPath(new URL('../data-pvf/fixtures/' + name, import.meta.url))))
  // ① TS parseBinaryAni 对真实 PVF 字节成功解析（t95 python ani_parser 的 unknown prop tag 报错不代表 TS 失败 —— R13-F1）
  const diagT: string[] = []
  const tong = parseBinaryAni('monster/act8/botticelli/animation/tongbae.ani', BIN('tongbae.ani.bin'), diagT)
  assert.equal(diagT.length, 0, `tongbae.ani TS 解析应无诊断（实际 ${JSON.stringify(diagT)}）`)
  assert.equal(tong.frames.length, 7, 'tongbae.ani 7 帧')
  assert.equal(tong.totalMs, 1330, 'tongbae.ani 总时长 1330ms')
  assert.equal(tong.loop, false)
  const tongTiming = monsterAttackAniTiming(tong)
  assert.deepEqual(tongTiming, { totalDurationMs: 1330, source: 'ani' }, '无 0x0F 帧框 → 仅 total 1330')

  const diagC: string[] = []
  const chief0 = parseBinaryAni('monster/act8/chiefmong/animation/attack_0.ani', BIN('chief_attack_0.ani.bin'), diagC)
  assert.equal(diagC.length, 0, `attack_0.ani TS 解析应无诊断（实际 ${JSON.stringify(diagC)}）`)
  assert.equal(chief0.frames.length, 2, 'attack_0.ani 2 帧')
  assert.equal(chief0.totalMs, 1200, 'attack_0.ani 总时长 1200ms')
  assert.deepEqual(monsterAttackAniTiming(chief0), { totalDurationMs: 1200, source: 'ani' })

  const diagF: string[] = []
  const fore = parseBinaryAni('monster/newmonsters/goblin/foreman_gonlin/animation/attack1.ani', BIN('foreman_attack1.ani.bin'), diagF)
  assert.equal(diagF.length, 0, `foreman attack1.ani TS 解析应无诊断（实际 ${JSON.stringify(diagF)}）`)
  assert.equal(fore.frames.length, 5, 'foreman attack1.ani 5 帧')
  assert.equal(fore.totalMs, 520)
  assert.deepEqual(monsterAttackAniTiming(fore), { totalDurationMs: 520, hitFrameStartMs: 240, hitFrameEndMs: 320, source: 'ani' })

  // ② 真实 PvfCatalog.loadMonsterDef（真实 .mob/.act 文本 + 真实 .ani 字节）：attackActionAnis[0] 指向真实 .ani，且 readAnis 预载缓存命中
  const BOT = 'monster/act8/botticelli/botticelli.mob'
  const CHIEF = 'monster/act8/chiefmong/chiefmong.mob'
  const FOREMAN = 'monster/newmonsters/goblin/foreman_gonlin/foreman_gonlinitem.mob'
  const texts = new Map<string, string>()
  texts.set(BOT, FIX('botticelli.mob.txt'))
  texts.set(CHIEF, FIX('chiefmong.mob.txt'))
  texts.set(FOREMAN, FIX('foreman_gonlinitem.mob.txt'))
  for (const k of ['stay', 'move', 'damage1', 'damage2', 'down', 'overturn', 'tongbae']) {
    texts.set(`monster/act8/botticelli/action/${k}.act`, FIX(`act-botticelli-${k}.act.txt`))
  }
  for (const k of ['stay', 'move', 'attack_0']) texts.set(`monster/act8/chiefmong/action/${k}.act`, FIX(`act-chiefmong-${k}.act.txt`))
  for (const k of ['stay', 'move', 'damage1', 'damage2', 'down', 'overturn', 'attack1']) {
    texts.set(`monster/newmonsters/goblin/foreman_gonlin/action/${k}.act`, FIX(`act-foreman-${k}.act.txt`))
  }
  const genericAct = (p: string): string => {
    const name = (p.split('/').pop() ?? 'x.act').replace(/\.act$/, '.ani')
    return `[MOTION]\n\t[BASE ANI] \`../Animation/${name}\`\n[/MOTION]\n`
  }
  const realBytes = new Map<string, Uint8Array>([
    ['monster/act8/botticelli/animation/tongbae.ani', BIN('tongbae.ani.bin')],
    ['monster/act8/chiefmong/animation/attack_0.ani', BIN('chief_attack_0.ani.bin')],
    ['monster/newmonsters/goblin/foreman_gonlin/animation/attack1.ani', BIN('foreman_attack1.ani.bin')],
  ])
  const aniCache = new Map<string, any>()
  const res: any = {
    readLst: async (p: string) =>
      p !== 'monster/monster.lst'
        ? new Map()
        : new Map<number, string>([
            [10101, BOT],
            [10102, CHIEF],
            [10103, FOREMAN],
          ]),
    readPvfText: async (p: string) => {
      const hit = texts.get(p)
      if (hit !== undefined) return hit
      if (p.endsWith('.act')) return genericAct(p)
      return null
    },
    readAnis: async (paths: string[]) => {
      const out = new Map<string, any>()
      for (const p of paths) {
        const norm = normalizePvfPath(p)
        const bytes = realBytes.get(norm)
        if (bytes) {
          const diag: string[] = []
          const ani = parseBinaryAni(norm, bytes, diag)
          assert.equal(diag.length, 0, `${norm} 预载解析无诊断`)
          aniCache.set(norm, ani)
          out.set(norm, ani)
        }
      }
      return out
    },
    loadImg: async () => null,
    getCachedAni: (p: string) => aniCache.get(normalizePvfPath(p)),
  }
  const cat: any = new PvfCatalog(res)
  const defs: Record<string, any> = {}
  for (const [id, name] of [[10101, 'botticelli'], [10102, 'chiefmong'], [10103, 'foreman']] as Array<[number, string]>) {
    const def = await cat.loadMonsterDef(id)
    assert.ok(def, `${name} def`)
    defs[name] = def
    const expAni =
      name === 'botticelli'
        ? 'monster/act8/botticelli/animation/tongbae.ani'
        : name === 'chiefmong'
          ? 'monster/act8/chiefmong/animation/attack_0.ani'
          : 'monster/newmonsters/goblin/foreman_gonlin/animation/attack1.ani'
    assert.equal(def.attackActionAnis?.[0], expAni, `${name} attackActionAnis[0] 指向真实 .ani`)
    assert.ok(aniCache.has(normalizePvfPath(expAni)), `${name} 的 .ani 已经 loadMonsterDef 的 readAnis 预载入缓存`)
  }
  assert.equal(defs.botticelli.attackActionAttackIndex?.[0], 17)
  assert.equal(defs.chiefmong.attackActionAttackIndex?.[0], 1)

  // ③ 真实 PvfDungeonEngine.monsterAttackAniInput（经缓存）返回真实时序
  const proto = PvfDungeonEngine.prototype as any
  const dummy = { res }
  const timings: Record<string, any> = {}
  for (const name of ['botticelli', 'chiefmong', 'foreman']) {
    timings[name] = proto.monsterAttackAniInput.call(dummy, { def: defs[name] })
  }
  assert.deepEqual(timings.botticelli, { totalDurationMs: 1330, source: 'ani' }, 'botticelli monsterAttackAniInput → 1330')
  assert.deepEqual(timings.chiefmong, { totalDurationMs: 1200, source: 'ani' }, 'chiefmong monsterAttackAniInput → 1200')
  assert.deepEqual(timings.foreman, { totalDurationMs: 520, hitFrameStartMs: 240, hitFrameEndMs: 320, source: 'ani' })

  // ④ decideMonsterAction 按 timingSource='ani' 的真实帧时长 ÷ scale（不再走 220/520 回退）
  const st = { ...attackState, x: 600 }
  const botD = decideMonsterAction({ profile: P as any, mob: defs.botticelli as any, state: st, target, dtMs: 1, rng: () => 0.5, attackAni: timings.botticelli, attackIndex: 17 })
  assert.equal(botD.attack?.timingSource, 'ani', 'botticelli timingSource=ani（非 fallback）')
  assert.equal(botD.attack?.baseWindupMs, 665, '无 0x0F → baseWindup=total/2=665')
  assert.equal(botD.attack?.baseTotalMs, 1330)
  assert.equal(botD.attack?.windupMs, 665, 'attackSpeed 1000 → scale 1：665')
  assert.equal(botD.attack?.totalMs, 1330, 'attackSpeed 1000 → scale 1：1330')
  assert.equal(botD.attackSpeedScale, 1)
  assert.equal(botD.attackSpeedScalePolicy, 'divide')
  assert.ok(botD.warnings.some((w) => w.includes('total/2') && w.includes('665')), '无 0x0F 帧框告警：命中时点回退 total/2=665ms（t65/A-05 provisional）')
  assert.ok(!botD.warnings.some((w) => w.includes('220') && w.includes('ext:monster.attack.windupMs')), '不得再走 220/520 回退')

  const chiefD = decideMonsterAction({ profile: P as any, mob: defs.chiefmong as any, state: st, target, dtMs: 1, rng: () => 0.5, attackAni: timings.chiefmong, attackIndex: 1 })
  assert.equal(chiefD.attack?.timingSource, 'ani', 'chiefmong timingSource=ani')
  assert.equal(chiefD.attack?.baseWindupMs, 600, '无 0x0F → baseWindup=total/2=600')
  assert.equal(chiefD.attack?.baseTotalMs, 1200)
  assert.equal(chiefD.attack?.windupMs, Math.round(600 / 0.85), 'attackSpeed 850 → 600/0.85≈706')
  assert.equal(chiefD.attack?.totalMs, Math.round(1200 / 0.85), '1200/0.85≈1412')
  assert.equal(chiefD.attackSpeedScale, 0.85)
  assert.equal(chiefD.attackSpeedScalePolicy, 'divide')

  const foreD = decideMonsterAction({ profile: P as any, mob: defs.foreman as any, state: st, target, dtMs: 1, rng: () => 0.5, attackAni: timings.foreman, attackIndex: defs.foreman.attackActionAttackIndex?.[0] ?? 0 })
  assert.equal(foreD.attack?.timingSource, 'ani')
  assert.equal(foreD.attack?.baseWindupMs, 240)
  assert.equal(foreD.attack?.baseTotalMs, 520)
  assert.equal(foreD.attack?.windupMs, Math.round(240 / 0.8), 'foreman attackSpeed 800 → 240/0.8=300')
  assert.equal(foreD.attack?.totalMs, Math.round(520 / 0.8), '520/0.8=650')
  assert.equal(foreD.attackSpeedScale, 0.8)
  // 只有 TS 解析失败/未缓存才回退 220/520（÷scale：botticelli scale 1 → 220/520；goblin 400 → 550/1300）
  const noCacheRes: any = { getCachedAni: () => undefined }
  assert.equal(proto.monsterAttackAniInput.call({ res: noCacheRes }, { def: defs.botticelli }), undefined, '未缓存 .ani → undefined → decide 回退 220/520')
  const fbD = decideMonsterAction({ profile: P as any, mob: defs.botticelli as any, state: st, target, dtMs: 1, rng: () => 0.5 })
  assert.equal(fbD.attack?.timingSource, 'fallback', '无 attackAni → fallback')
  assert.equal(fbD.attack?.windupMs, 220, 'botticelli scale 1：回退 220/1.0=220')
  assert.equal(fbD.attack?.totalMs, 520, '回退 520/1.0=520')
  const fbGob = decideMonsterAction({ profile: P as any, mob: goblin as any, state: st, target, dtMs: 1, rng: () => 0.5 })
  assert.equal(fbGob.attack?.windupMs, 550, 'goblin 400：回退 220/0.4=550')
  assert.equal(fbGob.attack?.totalMs, 1300, '回退 520/0.4=1300')
})
