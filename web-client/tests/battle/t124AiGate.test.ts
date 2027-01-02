// t124（CE-07 第一阶段最小子集）：
//  1) `.ai` 最小解析/受限求值（is the skill in cooltime() 子集；其余 unknown，不抛不误判）；
//  2) Action.ai 门控（可完整求值时：return -1 → 本轮不攻击，>=0 → 允许；unknown 保持现状）；
//  3) 多动作轮转（按 [attack action] 冷却轮转，替代固定 [0]）与每技能独立冷却；
//  4) 回退（无 cooltime 数组 / 单动作 / 索引全越界 / 未提供 skillCooldownsMs → 沿用 t102）；
//  5) 真实样本：botticelli 24、chiefmong 3、foreman 2 的动作/冷却；真实 .ai 行为（bot/chief/foreman unknown；mj/poisonhand/ozma/metacow 可判定）。
// 数据来源（只读 PVF ch12 Script.pvf，2027-01-02 抽取）：
//  - tests/data-pvf/fixtures/t124/*-action.ai.txt（真实 .ai 文本，CP949→UTF-8，换行归一 LF）
//  - botticelli/chiefmong/foreman_gonlinitem.mob 既有真实夹具
//  - 攻击索引数组 = 逐个 .act 的 [SET ACTION][ATTACK] n（无该行为 = undefined；语义沿用 t102 [待证]）
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t124AiGate.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  A12_BASELINE_PROFILE,
  decideMonsterAction,
  evaluateActionAi,
  parseActionAi,
  parseMobScript,
  pickMonsterActionAiPath,
  selectMonsterAttackAction,
} from '../../src/data-pvf/index.ts'

const FIX = (name: string): string => fs.readFileSync(fileURLToPath(new URL('../data-pvf/fixtures/' + name, import.meta.url)), 'utf8')
const AI = (name: string): string => FIX('t124/' + name)
const SRC_AI = fs.readFileSync(fileURLToPath(new URL('../../src/data-pvf/monsterAi.ts', import.meta.url)), 'utf8')
const SRC_ENGINE = fs.readFileSync(fileURLToPath(new URL('../../src/dungeonEngine.ts', import.meta.url)), 'utf8')
const SRC_INDEX = fs.readFileSync(fileURLToPath(new URL('../../src/data-pvf/index.ts', import.meta.url)), 'utf8')
const P = A12_BASELINE_PROFILE

const botMob: any = parseMobScript(FIX('botticelli.mob.txt'), 'monster/act8/botticelli/botticelli.mob')
const chiefMob: any = parseMobScript(FIX('chiefmong.mob.txt'), 'monster/act8/chiefmong/chiefmong.mob')
const foremanMob: any = parseMobScript(FIX('foreman_gonlinitem.mob.txt'), 'monster/newmonsters/goblin/foreman_gonlin/foreman_gonlinitem.mob')
const actionPaths = (m: any): any[] => (Array.isArray(m?.actions?.attack) ? m.actions.attack : [])
const cool = (m: any): number[] => (Array.isArray(m?.cooltimeMs) ? m.cooltimeMs : [])

/** 真实 PVF（ch12）逐 .act 的 [SET ACTION][ATTACK] n（缺失 = undefined；与 [cooltime]/[attack info] 索引对齐沿用 t102 [待证]）。 */
const BOT_ATK_IDX: Array<number | undefined> = [
  17, undefined, 1, undefined, undefined, undefined, 5, 9, 10, 8, 11, 12, 13, undefined, undefined, 20, 3, undefined, 19, 5, 21, undefined,
  undefined, undefined,
]
const CHIEF_ATK_IDX: Array<number | undefined> = [1, undefined, 0]
const FOREMAN_ATK_IDX: Array<number | undefined> = [undefined, undefined]

const evalCool = (prog: any, cooling: number[]): any =>
  evaluateActionAi(prog, { isSkillInCooltime: (idx) => cooling.includes(idx) })

test('T124-PARSE-UNKNOWN：botticelli/chiefmong/foreman 的真实 Action.ai 含不支持条件 → 整树 unknown，不误判、不抛', () => {
  const bot = parseActionAi(AI('botticelli-action.ai.txt'))
  assert.equal(bot.ready, false, 'botticelli：hp 条件 + import → 不可完整求值')
  assert.ok(bot.unknownCount > 0)
  assert.deepEqual(bot.imports, ['first.ai', 'second.ai'], 'import 目标保留诊断，不跟随')
  assert.deepEqual(bot.returns, [])
  assert.equal(evalCool(bot, []).status, 'unknown', 'hp 条件不猜')

  const chief = parseActionAi(AI('chiefmong-action.ai.txt'))
  assert.equal(chief.ready, false, 'chiefmong：is attack action enable / is target in attack area → unknown')
  assert.deepEqual(chief.skillChecks, [2], '嵌套内 is the skill in cooltime() 2 被识别为诊断（但整树 unknown）')
  assert.deepEqual([...chief.returns].sort((a, b) => a - b), [-1, 2])
  assert.equal(evalCool(chief, []).status, 'unknown')
  assert.equal(evalCool(chief, [2]).status, 'unknown')

  const foreman = parseActionAi(AI('foreman-action.ai.txt'))
  assert.equal(foreman.ready, false, 'foreman：is target in attack area → unknown')
  assert.deepEqual(foreman.skillChecks, [0], '嵌套内 is the skill in cooltime() 0 识别为诊断')
  assert.deepEqual([...foreman.returns].sort((a, b) => a - b), [-1, 0])
  assert.equal(evalCool(foreman, []).status, 'unknown')
  assert.equal(evalCool(foreman, [0]).status, 'unknown')
})

test('T124-PARSE-COOLTIME：纯 is the skill in cooltime() 的真实 Action.ai 可完整求值（mj/poisonhand/ozma/metacow；含块注释旧树）', () => {
  // mj：skill 8；[false] 在前 → return 8；[true] → return -1；块注释里的旧树（skill 7/0、impot ai）必须被剥掉
  const mj = parseActionAi(AI('mj-action.ai.txt'))
  assert.equal(mj.ready, true)
  assert.deepEqual(mj.skillChecks, [8], '块注释内 skill 7/0 不计入')
  assert.deepEqual(mj.imports, [], '块注释内 [impot ai] 不计入')
  assert.deepEqual([...mj.returns].sort((a, b) => a - b), [-1, 8])
  assert.deepEqual(evalCool(mj, []), { status: 'value', value: 8 }, 'skill 8 不在冷却 → 允许（返回 8）')
  assert.deepEqual(evalCool(mj, [8]), { status: 'value', value: -1 }, 'skill 8 冷却中 → 不攻击（返回 -1）')

  const ph = parseActionAi(AI('poisonhand-action.ai.txt'))
  assert.equal(ph.ready, true)
  assert.deepEqual(ph.skillChecks, [0])
  assert.deepEqual(evalCool(ph, []), { status: 'value', value: 0 })
  assert.deepEqual(evalCool(ph, [0]), { status: 'value', value: -1 })

  const mc = parseActionAi(AI('metacow-action.ai.txt'))
  assert.equal(mc.ready, true)
  assert.deepEqual(mc.skillChecks, [3])
  assert.deepEqual(evalCool(mc, []), { status: 'value', value: 3 })
  assert.deepEqual(evalCool(mc, [3]), { status: 'value', value: -1 })

  // ozma：嵌套（skill 6 → true 时再看 7）
  const oz = parseActionAi(AI('ozma-action.ai.txt'))
  assert.equal(oz.ready, true)
  assert.deepEqual(oz.skillChecks, [6, 7])
  assert.deepEqual(evalCool(oz, []), { status: 'value', value: 6 }, '6 不在冷却 → 6')
  assert.deepEqual(evalCool(oz, [6]), { status: 'value', value: 7 }, '6 冷却、7 不在冷却 → 7')
  assert.deepEqual(evalCool(oz, [6, 7]), { status: 'value', value: -1 }, '6/7 均冷却 → -1')
})

test('T124-PARSE-ROBUST：空/乱文本、缺失分支、import/return str → 不抛且 unknown（不误标 ready）', () => {
  const empty = parseActionAi('')
  assert.equal(empty.ready, false)
  assert.equal(evalCool(empty, []).status, 'unknown')
  assert.doesNotThrow(() => parseActionAi('not [an ai [[[ `unbalanced'))
  assert.equal(parseActionAi('not [an ai [[[ `unbalanced').ready, false)
  // 无 `[ai pattern]` 块 → 空程序（不猜全文）
  const noBlock = parseActionAi('[think] [void] `is the skill in cooltime()` 0 [true] [return] -1 [false] [return] 0 [/think]')
  assert.equal(noBlock.ready, false, '缺 [ai pattern] 块 → 不解析（保守）')
  assert.equal(noBlock.nodes.length, 0)
  assert.equal(evalCool(noBlock, []).status, 'unknown')

  const noElse = parseActionAi('[ai pattern][think] [void] `is the skill in cooltime()` 0 [true] [return] -1 [/think][/ai pattern]')
  assert.equal(noElse.ready, false, '缺 false 分支 → 不标 ready（走到缺分支无法判定）')
  assert.equal(evalCool(noElse, []).status, 'unknown')

  const imp = parseActionAi('[ai pattern][think] [void] `is the skill in cooltime()` 0 [true] [import ai] `x.ai` [false] [return] 0 [/think][/ai pattern]')
  assert.equal(imp.ready, false, 'import 不跟随 → unknown')
  assert.equal(evalCool(imp, []).status, 'unknown')

  const rstr = parseActionAi('[ai pattern][think] [void] `is the skill in cooltime()` 0 [true] [return str] `Attack` [false] [return] 0 [/think][/ai pattern]')
  assert.equal(rstr.ready, false, 'return str 不支持 → unknown')
  assert.equal(evalCool(rstr, []).status, 'unknown')
})

test('T124-AI-PATH：[ai pattern] 各难度 Action.ai 一致才取（chiefmong/foreman → ai/Action.ai；botticelli hero=Action1.ai → null 不猜）', () => {
  assert.equal(pickMonsterActionAiPath(botMob.aiPattern), null, 'botticelli 各难度不一致（hero 用 Action1.ai）→ 不猜难度映射')
  assert.equal(pickMonsterActionAiPath(chiefMob.aiPattern), 'ai/Action.ai')
  assert.equal(pickMonsterActionAiPath(foremanMob.aiPattern), 'ai/Action.ai')
  assert.equal(pickMonsterActionAiPath(undefined), null)
  assert.equal(pickMonsterActionAiPath({}), null)
  assert.equal(pickMonsterActionAiPath({ normal: ['ai/Action.ai'], expert: ['ai/Action2.ai'] }), null, '难度间不一致 → null')
  assert.equal(pickMonsterActionAiPath({ normal: ['ai/Event.ai'], expert: ['ai/Event.ai'] }), null, '缺 Action.ai → null')
  assert.equal(pickMonsterActionAiPath({ normal: ['ai/Action.ai'], expert: ['ai/Action.ai'] }), 'ai/Action.ai')
})

test('T124-SELECT-BOT：botticelli 24 动作 → 按真实 [SET ACTION] 索引/冷却轮转（不再固定 [0]）；全冷却则不可用', () => {
  const count = actionPaths(botMob).length
  const ct = cool(botMob)
  assert.equal(count, 24, 'botticelli [attack action] 24')
  assert.equal(ct.length, 24)
  assert.equal(ct[17], 4000)
  const zeros = (): number[] => new Array(ct.length).fill(0)

  // 首轮：last=-1 → 从动作 0 起 → attackIndex = SET ACTION 17
  const s0 = selectMonsterAttackAction({ attackActionCount: count, attackActionAttackIndex: BOT_ATK_IDX, cooltimeMs: ct, skillCooldownsMs: zeros(), lastActionIndex: -1 })
  assert.deepEqual(s0, { enabled: true, actionIndex: 0, attackIndex: 17, available: true })

  // 动作 0（索引 17）冷却中 → 下一轮从动作 1 起：动作 1 无 SET ACTION → 回退动作序号 1（t102 口径）
  const c1 = zeros()
  c1[17] = 4000
  const s1 = selectMonsterAttackAction({ attackActionCount: count, attackActionAttackIndex: BOT_ATK_IDX, cooltimeMs: ct, skillCooldownsMs: c1, lastActionIndex: 0 })
  assert.deepEqual(s1, { enabled: true, actionIndex: 1, attackIndex: 1, available: true })

  // 动作 2 的 SET ACTION=1（与动作 1 共享索引 1）：索引 1 冷却中 → 跳过动作 2，选动作 3（索引 3）
  const c2 = zeros()
  c2[17] = 4000
  c2[1] = 3000
  const s2 = selectMonsterAttackAction({ attackActionCount: count, attackActionAttackIndex: BOT_ATK_IDX, cooltimeMs: ct, skillCooldownsMs: c2, lastActionIndex: 1 })
  assert.deepEqual(s2, { enabled: true, actionIndex: 3, attackIndex: 3, available: true }, '动作 2 的索引 1 冷却中 → 跳过')

  // 轮转推进（按每次选中动作的索引写入其 [cooltime] 冷却）：[0,1,3,4]
  const cds = zeros()
  const picked: number[] = []
  const pickedIdx: number[] = []
  let last = -1
  for (let n = 0; n < 4; n++) {
    const s = selectMonsterAttackAction({ attackActionCount: count, attackActionAttackIndex: BOT_ATK_IDX, cooltimeMs: ct, skillCooldownsMs: cds, lastActionIndex: last })
    assert.equal(s.enabled, true)
    assert.equal(s.available, true, `第 ${n + 1} 轮应有可用动作`)
    picked.push(s.actionIndex)
    pickedIdx.push(s.attackIndex)
    cds[s.attackIndex] = ct[s.attackIndex]
    last = s.actionIndex
  }
  assert.deepEqual(picked, [0, 1, 3, 4], '真实冷却下轮转：动作 0→1→3（跳过共享索引 1 的动作 2）→4')
  assert.deepEqual(pickedIdx, [17, 1, 3, 4])

  // 全部技能都在冷却 → available false（不可发起），候选为首个有效动作（不跳过）
  const allCool = ct.map(() => 1)
  const sAll = selectMonsterAttackAction({ attackActionCount: count, attackActionAttackIndex: BOT_ATK_IDX, cooltimeMs: ct, skillCooldownsMs: allCool, lastActionIndex: -1 })
  assert.equal(sAll.enabled, true)
  assert.equal(sAll.available, false)
  assert.equal(sAll.actionIndex, 0)
  assert.equal(sAll.attackIndex, 17)
})

test('T124-SELECT-CHIEF/FOREMAN：chiefmong 3 动作（[1,?,0]）与 foreman 2 动作（无 SET ACTION → 动作序号）轮转/冷却', () => {
  // chiefmong：真实 [attack action] 3、[cooltime] [500,500,500]、SET 索引 [1, undefined, 0]
  const cc = actionPaths(chiefMob).length
  assert.equal(cc, 3)
  assert.deepEqual(cool(chiefMob), [500, 500, 500])
  const c0 = [0, 0, 0]
  const ch0 = selectMonsterAttackAction({ attackActionCount: cc, attackActionAttackIndex: CHIEF_ATK_IDX, cooltimeMs: cool(chiefMob), skillCooldownsMs: c0, lastActionIndex: -1 })
  assert.deepEqual(ch0, { enabled: true, actionIndex: 0, attackIndex: 1, available: true }, '动作 0 = Attack_0.act SET ACTION 1')
  const c1 = [0, 500, 0]
  const ch1 = selectMonsterAttackAction({ attackActionCount: cc, attackActionAttackIndex: CHIEF_ATK_IDX, cooltimeMs: cool(chiefMob), skillCooldownsMs: c1, lastActionIndex: 0 })
  assert.deepEqual(ch1, { enabled: true, actionIndex: 2, attackIndex: 0, available: true }, '动作 1/索引 1 冷却中 → 跳过到动作 2（SET ACTION 0）')
  const chAll = selectMonsterAttackAction({ attackActionCount: cc, attackActionAttackIndex: CHIEF_ATK_IDX, cooltimeMs: cool(chiefMob), skillCooldownsMs: [500, 500, 500], lastActionIndex: 2 })
  assert.equal(chAll.enabled, true)
  assert.equal(chAll.available, false, '三个动作的索引 0/1 均冷却 → 不可发起')
  assert.equal(chAll.actionIndex, 0)
  assert.equal(chAll.attackIndex, 1)

  // foreman：2 动作、[cooltime] [3500,1000]、无 SET ACTION → 索引 = 动作序号 0/1
  const fc = actionPaths(foremanMob).length
  assert.equal(fc, 2)
  assert.deepEqual(cool(foremanMob), [3500, 1000])
  const f0 = selectMonsterAttackAction({ attackActionCount: fc, attackActionAttackIndex: FOREMAN_ATK_IDX, cooltimeMs: cool(foremanMob), skillCooldownsMs: [0, 0], lastActionIndex: -1 })
  assert.deepEqual(f0, { enabled: true, actionIndex: 0, attackIndex: 0, available: true })
  const f1 = selectMonsterAttackAction({ attackActionCount: fc, attackActionAttackIndex: FOREMAN_ATK_IDX, cooltimeMs: cool(foremanMob), skillCooldownsMs: [3500, 0], lastActionIndex: 0 })
  assert.deepEqual(f1, { enabled: true, actionIndex: 1, attackIndex: 1, available: true }, '动作 0 冷却中 → 动作 1')
  const fAll = selectMonsterAttackAction({ attackActionCount: fc, attackActionAttackIndex: FOREMAN_ATK_IDX, cooltimeMs: cool(foremanMob), skillCooldownsMs: [3500, 1000], lastActionIndex: 1 })
  assert.equal(fAll.enabled, true)
  assert.equal(fAll.available, false)
})

test('T124-SELECT-FALLBACK：单动作/无 cooltime 数组/无冷却数组/索引全越界 → enabled:false（回退现状固定 [0]）', () => {
  const none = { enabled: false, actionIndex: 0, attackIndex: 0, available: true }
  assert.deepEqual(selectMonsterAttackAction({ attackActionCount: 1, attackActionAttackIndex: [1], cooltimeMs: [500], skillCooldownsMs: [0], lastActionIndex: -1 }), none, '单动作')
  assert.deepEqual(selectMonsterAttackAction({ attackActionCount: 2, attackActionAttackIndex: [1, 2], cooltimeMs: [], skillCooldownsMs: [0], lastActionIndex: -1 }), none, '无 cooltime 数组')
  assert.deepEqual(selectMonsterAttackAction({ attackActionCount: 2, attackActionAttackIndex: [1, 2], cooltimeMs: [500, 500], skillCooldownsMs: [], lastActionIndex: -1 }), none, '无每技能冷却数组')
  assert.deepEqual(selectMonsterAttackAction({ attackActionCount: 0, cooltimeMs: [500], skillCooldownsMs: [0], lastActionIndex: -1 }), none, '无动作')
  // 所有动作的索引 ≥ cooltime.length → 无法判定冷却 → 回退（不得永久禁攻）
  assert.deepEqual(
    selectMonsterAttackAction({ attackActionCount: 2, attackActionAttackIndex: [5, 9], cooltimeMs: [1000], skillCooldownsMs: [0], lastActionIndex: -1 }),
    none,
    '索引全越界 → 回退现状',
  )
  // 冷却数值缺失/非有限（空格子）→ 不得当作「冷却已好」；只有合法数值 0 才算可用
  assert.deepEqual(
    selectMonsterAttackAction({ attackActionCount: 2, attackActionAttackIndex: [0, 1], cooltimeMs: [100, 200], skillCooldownsMs: [undefined as any, 50], lastActionIndex: -1 }),
    { enabled: true, actionIndex: 1, attackIndex: 1, available: false },
    '动作 0 的冷却数值缺失 → 跳过；动作 1 冷却 50 → 全部不可用（不误攻）',
  )
  assert.deepEqual(
    selectMonsterAttackAction({ attackActionCount: 2, attackActionAttackIndex: [0, 1], cooltimeMs: [100, 200], skillCooldownsMs: [0, undefined as any], lastActionIndex: -1 }),
    { enabled: true, actionIndex: 0, attackIndex: 0, available: true },
    '动作 0 冷却 0 → 可用；动作 1 缺数值 → 跳过',
  )
  // lastActionIndex 越界/非法 → 取模后从合法位置开始，不抛
  const s = selectMonsterAttackAction({ attackActionCount: 2, attackActionAttackIndex: [0, 1], cooltimeMs: [100, 200], skillCooldownsMs: [0, 0], lastActionIndex: 25 })
  assert.equal(s.enabled, true)
  assert.equal(s.available, true)
})

test('T124-GATE：Action.ai 门控与 attackUnavailable；skillCooldownsMs 每技能独立冷却（索引 17 冷却中但索引 1 可用 → 仍可攻击）；无数组回退 t102', () => {
  const state = { state: 'stay' as const, stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 310, y: 300, z: 0, facingLeft: false }
  const target = { x: 320, y: 300, z: 0 }
  const base = { profile: P as any, mob: botMob as any, state, target, dtMs: 40 }
  const zeros = (): number[] => new Array(24).fill(0)

  const free = decideMonsterAction({ ...base, attackIndex: 17 })
  assert.equal(free.action, 'attack', '距离内且无冷却 → 现状发起攻击')

  assert.notEqual(decideMonsterAction({ ...base, attackIndex: 17, actionAiGate: 'veto' as const }).action, 'attack', 'Action.ai 返回 -1 → 本轮不攻击')
  assert.notEqual(decideMonsterAction({ ...base, attackIndex: 17, attackUnavailable: true }).action, 'attack', '轮转无可用动作 → 不攻击')
  assert.equal(decideMonsterAction({ ...base, attackIndex: 17, actionAiGate: 'allow' as const }).action, 'attack', 'Action.ai 允许 → 保持可攻击')

  // 有每技能冷却数组时：只看所选索引的独立冷却，不再被 t102 整体 aiCooldownMs 阻挡
  assert.equal(decideMonsterAction({ ...base, state: { ...state, aiCooldownMs: 0 }, attackIndex: 17, skillCooldownsMs: zeros() }).action, 'attack')
  assert.equal(
    decideMonsterAction({ ...base, state: { ...state, aiCooldownMs: 999999 }, attackIndex: 17, skillCooldownsMs: zeros() }).action,
    'attack',
    'skillCooldownsMs 接管门控：索引 17 冷却 0 → 可攻击（不冲突于整体 aiCooldownMs）',
  )
  const c17 = zeros()
  c17[17] = 4000
  assert.notEqual(
    decideMonsterAction({ ...base, attackIndex: 17, skillCooldownsMs: c17 }).action,
    'attack',
    '所选索引 17 冷却中 → 不攻击',
  )
  assert.equal(
    decideMonsterAction({ ...base, attackIndex: 1, skillCooldownsMs: c17 }).action,
    'attack',
    '每技能独立冷却：索引 17 冷却中，但索引 1 为 0 → 另一技能可攻击',
  )

  // 回退：未提供 skillCooldownsMs → 仍用 t102 整体 aiCooldownMs
  assert.notEqual(
    decideMonsterAction({ ...base, state: { ...state, aiCooldownMs: 999999 }, attackIndex: 17 }).action,
    'attack',
    '无独立冷却数组 → 回退整体 aiCooldownMs',
  )
  // 所选索引越界（skillCooldownsMs[99] 不存在）→ 回退整体冷却
  assert.notEqual(
    decideMonsterAction({ ...base, state: { ...state, aiCooldownMs: 999999 }, attackIndex: 99, skillCooldownsMs: zeros() }).action,
    'attack',
    '索引越界 → 回退整体 aiCooldownMs',
  )
  // attackActionIndex 透传（本次选中的 [attack action] 序号）
  const chosen = decideMonsterAction({ ...base, attackIndex: 17, attackActionIndex: 5, attackUnavailable: false, skillCooldownsMs: zeros() })
  assert.equal(chosen.action, 'attack')
  assert.equal(chosen.attackActionIndexUsed, 5)
  assert.equal(free.attackActionIndexUsed, undefined, '未指定动作序号 → 不输出（保持现状）')
})

test('T123-STAY-FACING 与 T124：stay 保持朝向（不转向），move/attack 发起时按目标重算', () => {
  const state = { state: 'stay' as const, stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 310, y: 300, z: 0, facingLeft: false }
  const base = { profile: P as any, mob: botMob as any, dtMs: 40, attackIndex: 17 }
  // 玩家在左近处、但本轮被门控阻止攻击 → 留在 stay：应保持 facingLeft=false（不因 stay 转向）
  const stay = decideMonsterAction({ ...base, state, target: { x: 300, y: 300, z: 0 }, attackUnavailable: true })
  assert.equal(stay.action, 'stay')
  assert.equal(stay.facingLeft, false, 'stay 不转向')
  // 玩家在左远处 → move → 朝向按目标重算为左
  const move = decideMonsterAction({ ...base, state, target: { x: 10, y: 300, z: 0 } })
  assert.equal(move.action, 'move')
  assert.equal(move.facingLeft, true, 'move 时面向左')
  // 玩家在左近处且可攻击 → attack → 面向左
  const atk = decideMonsterAction({ ...base, state, target: { x: 300, y: 300, z: 0 } })
  assert.equal(atk.action, 'attack')
  assert.equal(atk.facingLeft, true, 'attack 发起时面向左')
})

test('T124-ANCHOR：monsterAi/aiParser/dungeonEngine 接线锚点（轮转选择、独立冷却写回/递减、Action.ai 懒加载/门控、[ai pattern] 路径）', () => {
  assert.ok(SRC_INDEX.includes("export * from './aiParser.ts'"), 'data-pvf/index 导出 aiParser')
  assert.ok(SRC_AI.includes('export function selectMonsterAttackAction'), 'monsterAi.selectMonsterAttackAction')
  assert.ok(SRC_AI.includes('lastActionIndex?: number'), '轮转起点参数')
  assert.ok(SRC_AI.includes('attackUnavailable === true || input.actionAiGate'), '发起门控：轮转无可用/Action.ai veto')
  assert.ok(
    SRC_AI.includes("typeof skillRem === 'number' && Number.isFinite(skillRem) ? skillRem <= 0 : nextAiCooldownMs <= 0"),
    '每技能冷却优先；索引缺失/越界回退 t102 整体冷却',
  )
  assert.ok(SRC_AI.includes('attackActionIndexUsed:'), 'decide 输出选中的 [attack action] 序号')

  assert.ok(SRC_ENGINE.includes("from './data-pvf/aiParser.ts'"), '引擎导入 aiParser')
  assert.ok(SRC_ENGINE.includes('pickMonsterActionAiPath(def?.aiPattern)'), '引擎按 [ai pattern] 选 Action.ai')
  assert.ok(SRC_ENGINE.includes("actionAiPath: mobAiPaths[i] ?? ''"), 'LiveMonster 记录 Action.ai 路径')
  assert.ok(SRC_ENGINE.includes('skillCooldownsMs: new Array(def?.cooltimeMs?.length ?? 0).fill('), 'LiveMonster 初始化每技能冷却数组')
  assert.ok(SRC_ENGINE.includes('selectMonsterAttackAction({'), '引擎调用轮转选择')
  assert.ok(SRC_ENGINE.includes('attackActionIndex: sel.actionIndex'), '轮转选中动作序号传 decide')
  assert.ok(SRC_ENGINE.includes('attackUnavailable: !sel.available'), '无可用动作传 attackUnavailable')
  assert.ok(SRC_ENGINE.includes('skillCooldownsMs: m.skillCooldownsMs'), '每技能冷却数组传 decide')
  assert.ok(SRC_ENGINE.includes('this.monsterAttackAniInput(m, plannedActionIndex)'), '按选中动作取攻击动画时序')
  assert.ok(SRC_ENGINE.includes('this.ensureMonsterActionAi(m)'), 'stay/move 决策前懒加载 Action.ai')
  assert.ok(SRC_ENGINE.includes('evaluateActionAi(m.actionAiProgram'), 'Action.ai 求值接入门控')
  assert.ok(SRC_ENGINE.includes('actionAiGate'), 'actionAiGate 传 decide')
  assert.ok(SRC_ENGINE.includes('m.skillCooldownsMs[m.attackIndex] = decision.nextAiCooldownMs'), '攻击结束写回所选索引的独立冷却')
  assert.ok(SRC_ENGINE.includes('for (let k = 0; k < m.skillCooldownsMs.length; k++)'), '每 tick 递减每技能冷却')
  assert.ok(SRC_ENGINE.includes('m.attackActionIndex ='), '发起后记录本次 [attack action] 序号')
  assert.ok(SRC_ENGINE.includes('m.lastAttackActionIndex = m.attackActionIndex'), '记录轮转起点')
  assert.ok(SRC_ENGINE.includes("typeof decision.attackActionIndexUsed === 'number'"), '优先用 decide 输出的动作序号')
  assert.ok(SRC_ENGINE.includes('m.facingLeft = decision.facingLeft'), '朝向仍由 decide 输出驱动（t123 stay 保持）')
  // t102 既有锚点保持（不因 t124 改写）
  assert.ok(SRC_ENGINE.includes("aniPath = m.def?.attackActionAnis?.[0] ?? ''"), 't102 锚点：action-only 首动作 BASE ANI')
  assert.ok(SRC_ENGINE.includes('attackIndex: this.monsterAttackIndexInput(m)'), 't102 锚点：发起攻击传 attackIndex')
  assert.ok(SRC_ENGINE.includes('m.attackIndex = decision.attackIndexUsed'), 't102 锚点：发起后记录攻击索引')
  assert.ok(SRC_ENGINE.includes('const fromAct = m.def?.attackActionAttackIndex?.[0]'), 't102 锚点：SET ACTION n → 攻击索引')
})

// ---- t129（round-18 R18-F1 修复）：纯 `[return] int` 的 Action.ai 也 ready 并进入门控（-1 → veto 不攻击；0/1 → allow） ----
// 真实 PVF 复算（2027-01-02 只读 Script.pvf，t129）：monster/ 下 470 个 Action.ai → ready 58 = 29 cooltime 条件 + 29 纯 return
// （26 个 -1、2 个 0、1 个 1；412 unknown）；monster/ 下 1134 个 .mob → 546 个 aiPattern pick 非空 → 473 unknown + 41 纯 return
// （38 个 -1 → veto，其中 13 个带攻击动作）+ 32 cooltime 程序。纯 `[return] -1` 是数据明示「永不攻击」的合法程序（如 riding/shavante
// 的 `[return] -1 // 탑승물은 AI 를 사용하지 않습니다!` 坐骑；treasurebox/present_box 事件物；goblin_serve* 事件怪），
// 日报口径必须写 ready 58/470（t124 原报告只写「29 个可求值」有误，t129 已更正 docs/verify/t124-ai-gate.md）。

test('T129-PURE-RETURN-PARSE：纯 [return] int（无 [think]）也 ready —— -1 不攻击 / 0,1 允许；skillChecks=[] 表示无冷却检查（不是「已检查冷却」）', () => {
  for (const v of [-1, 0, 1]) {
    const prog = parseActionAi(`[ai pattern]\n[return] ${v}\n[/ai pattern]`)
    assert.equal(prog.ready, true, `纯 [return] ${v} 可完整求值（ready）`)
    assert.deepEqual(prog.skillChecks, [], '纯 return 不含 is the skill in cooltime() 检查')
    assert.deepEqual(prog.returns, [v])
    assert.equal(prog.unknownCount, 0)
    // env 不被调用（程序无冷却判断）→ 返回常量 v；不得把 skillChecks=[] 误读为「已检查过冷却」
    let envCalls = 0
    const ev = evaluateActionAi(prog, {
      isSkillInCooltime: () => {
        envCalls++
        return true
      },
    })
    assert.deepEqual(ev, { status: 'value', value: v })
    assert.equal(envCalls, 0, `纯 [return] ${v} 不查询技能冷却`)
  }
  // 真实形态：块注释掉的 think + 纯 [return] -1（如 ranjerus/rx78/ai/action.ai）→ 仍 ready、不查冷却
  const rx78 = parseActionAi(
    '[ai pattern]\n[return] -1\n/*\n[think] [void] `is the skill in cooltime()` 0\n[true] [return] -1\n[false] [return] 0\n[/think]\n*/\n[/ai pattern]',
  )
  assert.equal(rx78.ready, true)
  assert.deepEqual(rx78.skillChecks, [], '块注释内 think 不计入')
  assert.deepEqual(evalCool(rx78, [0]), { status: 'value', value: -1 })
  // 引擎门控锚点：门控条件是 `ready && … skillChecks.every(...)`（空数组恒真）→ 纯 return 也会进入求值；
  // 这里刻意不断言 skillChecks.length > 0（保留 PVF 语义：纯 -1 = 不攻击，t129 意图确认）
  assert.ok(SRC_ENGINE.includes('m.actionAiProgram.skillChecks.every((idx) => idx >= 0 && Number.isFinite(idx) && idx < m.skillCooldownsMs.length)'), '引擎门控对纯 return（skillChecks=[]）也求值（.every 空数组恒真）')
  assert.ok(!SRC_ENGINE.includes('m.actionAiProgram.skillChecks.length > 0'), 't129 保留纯 return 门控，不额外限制 skillChecks.length > 0')
})

test('T129-PURE-RETURN-GATE：纯 [return] -1 → veto 不发起攻击；纯 0/1 → allow 可发起；unknown 仍保持现状', () => {
  const state = { state: 'stay' as const, stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 310, y: 300, z: 0, facingLeft: false }
  const target = { x: 320, y: 300, z: 0 }
  const base = { profile: P as any, mob: botMob as any, state, target, dtMs: 40, attackIndex: 17 }
  // 复刻引擎对 Action.ai 的受限求值：ready 才求值；value < 0 → veto、>= 0 → allow；unknown → 不传门控
  const gateOf = (prog: ReturnType<typeof parseActionAi>): 'veto' | 'allow' | undefined => {
    if (!prog.ready) return undefined
    const ev = evaluateActionAi(prog, { isSkillInCooltime: () => false })
    return ev.status === 'value' ? (ev.value < 0 ? 'veto' : 'allow') : undefined
  }
  assert.equal(gateOf(parseActionAi('[ai pattern]\n[return] -1\n[/ai pattern]')), 'veto')
  assert.equal(gateOf(parseActionAi('[ai pattern]\n[return] 0\n[/ai pattern]')), 'allow')
  assert.equal(gateOf(parseActionAi('[ai pattern]\n[return] 1\n[/ai pattern]')), 'allow')
  assert.equal(gateOf(parseActionAi(AI('foreman-action.ai.txt'))), undefined, 'unknown 不传门控')

  // 纯 -1 → veto → 距离内也不发起攻击（回退 stay/move）
  const veto = decideMonsterAction({ ...base, actionAiGate: 'veto' })
  assert.notEqual(veto.action, 'attack', '纯 [return] -1 → veto → 不发起攻击')
  assert.equal(veto.action, 'stay', '近距且被 veto → 留在 stay（不攻击）')
  // 纯 0/1 → allow → 可发起攻击
  for (const v of [0, 1]) {
    const allow = decideMonsterAction({ ...base, actionAiGate: 'allow', attackActionIndex: 0 })
    assert.equal(allow.action, 'attack', `纯 [return] ${v} → allow → 可发起攻击`)
    assert.equal(allow.attackActionIndexUsed, 0)
  }
  // skillChecks=[] 不得当作「已检查冷却」：纯 0/1 程序在冷却环境里也返回常量（不看冷却），veto/allow 只由返回值决定
  const pureZero = parseActionAi('[ai pattern]\n[return] 0\n[/ai pattern]')
  assert.deepEqual(evaluateActionAi(pureZero, { isSkillInCooltime: () => true }), { status: 'value', value: 0 }, '纯 0 与冷却状态无关（常量）')
  const pureOne = parseActionAi('[ai pattern]\n[return] 1\n[/ai pattern]')
  assert.deepEqual(evaluateActionAi(pureOne, { isSkillInCooltime: () => true }), { status: 'value', value: 1 }, '纯 1 与冷却状态无关（常量）')
})

test('T129-UNKNOWN-THREE-ROTATE：三指定怪 Action.ai 均 unknown（不求值/不 veto）→ 仍走多动作冷却轮转（ab/chief/foreman）', () => {
  for (const f of ['botticelli-action.ai.txt', 'chiefmong-action.ai.txt', 'foreman-action.ai.txt']) {
    const prog = parseActionAi(AI(f))
    assert.equal(prog.ready, false, `${f} unknown`)
    assert.equal(evaluateActionAi(prog, { isSkillInCooltime: () => true }).status, 'unknown')
  }
  // foreman（2 动作、无 SET ACTION、cooltime [3500,1000]）：unknown → 引擎不传 actionAiGate → 距离内可发起
  const state = { state: 'stay' as const, stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 310, y: 300, z: 0, facingLeft: false }
  const atk = decideMonsterAction({
    profile: P as any,
    mob: foremanMob as any,
    state,
    target: { x: 320, y: 300, z: 0 },
    dtMs: 40,
    attackIndex: 0,
    attackActionIndex: 0,
    attackUnavailable: false,
    skillCooldownsMs: [0, 0],
  })
  assert.equal(atk.action, 'attack', 'foreman unknown → 不被门控 → 可发起')
  assert.equal(atk.attackActionIndexUsed, 0)
  // 三怪轮转仍启用：全冷却 0 时首个可用动作选中
  const botSel = selectMonsterAttackAction({
    attackActionCount: actionPaths(botMob).length,
    attackActionAttackIndex: BOT_ATK_IDX,
    cooltimeMs: cool(botMob),
    skillCooldownsMs: new Array(cool(botMob).length).fill(0),
    lastActionIndex: -1,
  })
  assert.deepEqual(botSel, { enabled: true, actionIndex: 0, attackIndex: 17, available: true }, 'botticelli 24 动作轮转启用（首动作索引 17）')
  const chiefSel = selectMonsterAttackAction({
    attackActionCount: actionPaths(chiefMob).length,
    attackActionAttackIndex: CHIEF_ATK_IDX,
    cooltimeMs: cool(chiefMob),
    skillCooldownsMs: [0, 0, 0],
    lastActionIndex: -1,
  })
  assert.deepEqual(chiefSel, { enabled: true, actionIndex: 0, attackIndex: 1, available: true }, 'chiefmong 3 动作轮转启用（首动作索引 1）')
  const foremanSel = selectMonsterAttackAction({
    attackActionCount: actionPaths(foremanMob).length,
    attackActionAttackIndex: FOREMAN_ATK_IDX,
    cooltimeMs: cool(foremanMob),
    skillCooldownsMs: [0, 0],
    lastActionIndex: -1,
  })
  assert.deepEqual(foremanSel, { enabled: true, actionIndex: 0, attackIndex: 0, available: true }, 'foreman 2 动作轮转启用')
})
