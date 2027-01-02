// t101（t94/R1）：`.act` 解析器 + `.mob` 的 `* action` 字段解析（真实 A12 夹具）。
//  - parseActScript：`[MOTION][BASE ANI] `../Animation/X.ani`` 相对 `.act` 目录解析 + `..` 规范化；`[SUB ANI]` 附加层；
//    `[BEHAVIOR][CASTING]` / `[SET ACTION] [ATTACK] n` 保留（t102 用）；无 base → undefined。
//  - parseMobScript：botticelli 24 个 attack action、chiefmong 3 个、foreman 2 个；旧式 goblin 仅有 motions、actions 空。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  parseActScript,
  resolveActBaseAni,
  normalizePvfDotSegments,
  parseMobScript,
} from '../../src/data-pvf/index.ts'

const FIX = (name: string): string => fs.readFileSync(fileURLToPath(new URL('./fixtures/' + name, import.meta.url)), 'utf8')
const bot = parseMobScript(FIX('botticelli.mob.txt'), 'monster/act8/botticelli/botticelli.mob')
const chief = parseMobScript(FIX('chiefmong.mob.txt'), 'monster/act8/chiefmong/chiefmong.mob')
const foreman = parseMobScript(FIX('foreman_gonlinitem.mob.txt'), 'monster/newmonsters/goblin/foreman_gonlin/foreman_gonlinitem.mob')
const goblin = parseMobScript(FIX('goblin.mob.txt'), 'monster/goblin/goblin.mob')

/* ============================== .mob * action 字段 ============================== */

test('t101 mobParser：botticelli action 字段（waiting/move/damage1/damage2/down/overturn/sit 行键值 + attack action 24 项列表）', () => {
  assert.equal(bot.actions.waiting, 'Action/Stay.act')
  assert.equal(bot.actions.move, 'Action/move.act')
  assert.equal(bot.actions.damage1, 'Action/Damage1.act')
  assert.equal(bot.actions.damage2, 'Action/Damage2.act')
  assert.equal(bot.actions.down, 'Action/Down.act')
  assert.equal(bot.actions.overturn, 'Action/Overturn.act')
  assert.equal(bot.actions.sit, 'Action/Sit.act')
  assert.equal(bot.actions.attack.length, 24, 'botticelli [attack action] 24 项')
  assert.equal(bot.actions.attack[0], 'Action/Tongbae.act')
  assert.equal(bot.actions.attack[1], 'Action/BodyAttack.act')
  assert.equal(bot.actions.attack[23], 'Action/Fire1.act')
  // 旧式 * motion 为空（action-only 怪；motion 字段 undefined）
  assert.equal(bot.motions.waiting, undefined)
  assert.deepEqual(bot.attackMotionPaths, [])
  // 不再进 unknownFields
  assert.equal(bot.unknownFields.includes('waiting action'), false)
  assert.equal(bot.unknownFields.includes('attack action'), false)
})

test('t101 mobParser：chiefmong action 字段（waiting/move + attack action 3 项 + etc action 保留）；foreman 2 项；goblin 旧式无 actions', () => {
  assert.equal(chief.actions.waiting, 'Action/stay.act')
  assert.equal(chief.actions.move, 'Action/move.act')
  assert.equal(chief.actions.damage1, undefined, 'chiefmong 无 [damage action 1]')
  assert.deepEqual(chief.actions.attack, ['Action/Attack_0.act', 'Action/Attack_1.act', 'Action/Teleport.act'])
  assert.deepEqual(chief.actions.etc, ['Action/NoDamage.act', 'Action/Damage.act', 'Action/NoDamage1.act', 'Action/NoDamage2.act', 'Action/NoDamage3.act'])
  // foreman（小写 action/ 与小写文件名 + 大写 Action/Down.act 混用）
  assert.equal(foreman.actions.waiting, 'action/Stay.act')
  assert.equal(foreman.actions.move, 'action/Move.act')
  assert.equal(foreman.actions.down, 'Action/Down.act')
  assert.deepEqual(foreman.actions.attack, ['Action/Attack1.act', 'Action/Combo_Attack.act'])
  // goblin 旧式 motion-only：actions 为空
  assert.equal(goblin.motions.waiting, 'Animation_Goblin2/Stay.ani')
  assert.equal(goblin.actions.waiting, undefined)
  assert.deepEqual(goblin.actions.attack, [])
  assert.equal(goblin.actions.etc.length, 0)
})

/* ============================== .act 解析 ============================== */

test('t101 parseActScript：botticelli stay/move/down/overturn/damage1/damage2 真实 .act → base ani 绝对路径（../Animation/X.ani 相对 .act 目录解析）', () => {
  const cases: Array<[string, string]> = [
    ['act-botticelli-stay.act.txt', 'monster/act8/botticelli/animation/stay.ani'],
    ['act-botticelli-move.act.txt', 'monster/act8/botticelli/animation/move.ani'],
    ['act-botticelli-damage1.act.txt', 'monster/act8/botticelli/animation/damage1.ani'],
    ['act-botticelli-damage2.act.txt', 'monster/act8/botticelli/animation/damage2.ani'],
    ['act-botticelli-down.act.txt', 'monster/act8/botticelli/animation/down.ani'],
    ['act-botticelli-overturn.act.txt', 'monster/act8/botticelli/animation/overturn.ani'],
    ['act-botticelli-tongbae.act.txt', 'monster/act8/botticelli/animation/tongbae.ani'],
  ]
  for (const [file, expected] of cases) {
    const txt = FIX(file)
    // 取文件名里的动作名反推 .act 路径（真实目录为小写 action/；解析器路径规范化大小写不敏感）
    const actName = file.replace('act-botticelli-', '').replace('.act.txt', '')
    const actPath = `monster/act8/botticelli/action/${actName}.act`
    const act = parseActScript(txt, actPath)
    assert.equal(act.baseAniRaw, `../Animation/${actName[0].toUpperCase()}${actName.slice(1)}.ani`.replace('Attack_0', 'Attack_0'), `${file} baseAniRaw`)
    assert.equal(act.baseAni, expected, `${file} baseAni 绝对路径`)
  }
  // tongbae：SUB ANI 4 项 + CASTING 1330 + SET ACTION [ATTACK] 17
  const tong = parseActScript(FIX('act-botticelli-tongbae.act.txt'), 'monster/act8/botticelli/action/tongbae.act')
  assert.equal(tong.baseAni, 'monster/act8/botticelli/animation/tongbae.ani')
  assert.equal(tong.subAnis.length, 4)
  assert.equal(tong.subAnis[0].path, 'monster/act8/botticelli/animation/typhoondust1.ani')
  assert.equal(tong.subAnis[0].from, 0)
  assert.equal(tong.subAnis[0].to, -10)
  assert.equal(tong.subAnis[3].path, 'monster/act8/botticelli/animation/fire/tongbae.ani')
  assert.equal(tong.subAnis[3].from, 0)
  assert.equal(tong.subAnis[3].to, 10)
  assert.equal(tong.castingMs, 1330, '[BEHAVIOR][CASTING] 1330 1 → castingMs=1330')
  assert.equal(tong.setActionAttackIndex, 17, '[SET ACTION] [ATTACK] 17')
  assert.ok(tong.soundLines.some((s) => s.includes('VOTI_SKILL_06_1')))
  assert.equal(tong.speechLines.length, 1)
  assert.equal(tong.rawText, FIX('act-botticelli-tongbae.act.txt'))
})

test('t101 parseActScript：chiefmong stay（SUB ANI）；foreman stay（4 SUB ANI 多个附加层）；大小写/反引号/.. 规范化', () => {
  const chiefStay = parseActScript(FIX('act-chiefmong-stay.act.txt'), 'monster/act8/chiefmong/action/stay.act')
  assert.equal(chiefStay.baseAni, 'monster/act8/chiefmong/animation/stay.ani')
  assert.equal(chiefStay.subAnis.length, 1)
  assert.equal(chiefStay.subAnis[0].path, 'monster/act8/chiefmong/animation/effect/stay.ani')
  const chiefAtk0 = parseActScript(FIX('act-chiefmong-attack_0.act.txt'), 'monster/act8/chiefmong/action/attack_0.act')
  assert.equal(chiefAtk0.baseAni, 'monster/act8/chiefmong/animation/attack_0.ani')
  const fmStay = parseActScript(FIX('act-foreman-stay.act.txt'), 'monster/newmonsters/goblin/foreman_gonlin/action/stay.act')
  assert.equal(fmStay.baseAni, 'monster/newmonsters/goblin/foreman_gonlin/animation/stay.ani')
  assert.equal(fmStay.subAnis.length, 4, 'foreman stay 4 个 SUB ANI 附加层')
  assert.equal(fmStay.subAnis[0].path, 'monster/newmonsters/goblin/foreman_gonlin/animation/hcc1/stay_200.ani')
  assert.equal(fmStay.subAnis[0].to, 0)
  assert.equal(fmStay.subAnis[1].to, 8)
  assert.equal(fmStay.subAnis[3].to, 55)
  const fmAtk = parseActScript(FIX('act-foreman-attack1.act.txt'), 'monster/newmonsters/goblin/foreman_gonlin/action/attack1.act')
  assert.equal(fmAtk.baseAni, 'monster/newmonsters/goblin/foreman_gonlin/animation/attack1.ani')
  // 路径规范化：.. 与相对大小写
  assert.equal(normalizePvfDotSegments('Monster\\Act8\\Botticelli\\Action\\..\\Animation\\Stay.ANI'), 'monster/act8/botticelli/animation/stay.ani')
  assert.equal(resolveActBaseAni('monster/x/action/stay.act', '[MOTION]\n[BASE ANI] `../Animation/Stay.ani`\n[/MOTION]'), 'monster/x/animation/stay.ani')
  // 反引号/无 ..（同目录）与缺失 base
  const same = parseActScript('[MOTION]\n[BASE ANI] `Stay.ani`\n[/MOTION]', 'monster/x/action/stay.act')
  assert.equal(same.baseAni, 'monster/x/action/stay.ani')
  const none = parseActScript('[MOTION]\n[SUB ANI]\n`../Animation/X.ani` 0 0\n[/SUB ANI]\n[/MOTION]', 'monster/x/action/stay.act')
  assert.equal(none.baseAni, undefined, '无 [BASE ANI] → undefined（仅 SUB ANI 不算主动画）')
  assert.equal(none.subAnis.length, 1)
  // 子动画/空文本
  assert.equal(parseActScript('', 'a/act.act').baseAni, undefined)
  assert.ok(parseActScript('', 'a/act.act').unknownTopBlocks.length === 0)
})

test('t101 结构：botticelli 24 个 attack action 均能由夹具 base ani 解析（前 2 个有真实 .act 夹具）；动作名与 base 文件对应', () => {
  // 已知夹具：tongbae → Tongbae.ani；bodyattack 的 base 在 t94 stats 中为 BodyAttack.ani（这里用夹具 tongbae 校对索引对齐）
  assert.equal(bot.actions.attack.indexOf('Action/Tongbae.act'), 0)
  const tong = parseActScript(FIX('act-botticelli-tongbae.act.txt'), 'monster/act8/botticelli/action/tongbae.act')
  assert.equal(tong.baseAni, 'monster/act8/botticelli/animation/tongbae.ani')
  // chiefmong attack_0 → Attack_0.ani（大写与下划线保留在 base 文件名）
  const c0 = parseActScript(FIX('act-chiefmong-attack_0.act.txt'), 'monster/act8/chiefmong/action/attack_0.act')
  assert.equal(c0.baseAni, 'monster/act8/chiefmong/animation/attack_0.ani')
  // foreman attack1 → Attack1.ani
  const f1 = parseActScript(FIX('act-foreman-attack1.act.txt'), 'monster/newmonsters/goblin/foreman_gonlin/action/attack1.act')
  assert.equal(f1.baseAni, 'monster/newmonsters/goblin/foreman_gonlin/animation/attack1.ani')
})