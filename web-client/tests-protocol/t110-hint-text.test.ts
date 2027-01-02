// t110（t96 §5 / t97 §6 / t109）：失败/条件不足提示文案升级测试（protocol/errorText.ts）。
// 覆盖：1:46 背包满优先 PVF 原文（注入 game_server_msg_133 清洗句「物品栏空间不足！」）；1:15/1:16 疲劳不足 / 条件不符 / 深渊门票；
//       1:44 复活币、1:47 消耗品、1:21 购买、1:24 出售、1:27 生产的错误码映射；未知错误码保底（保留「（错误码 N）」）；
//       profile/本地文案覆盖（setHintRuntime.overrides）优先于 PVF 原文与默认文案。
// t116 更新：已知错误码文案不再带「（错误码 N）」直出（t109 HINT-ERR-01/07）；疲劳不足统一为「今日疲劳值已耗尽，无法进入地下城」；
//           1:47 新增按回调第三参 wire 分类的 useStackableTextForWire。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  BUY_ITEM_ERR,
  COMPOUND_ERR,
  DUNGEON_ENTER_ERR,
  GET_ITEM_ERR,
  SELL_ITEM_ERR,
  USE_COIN_ERR,
  USE_STACKABLE_ERR,
  buyItemText,
  compoundText,
  dungeonEnterText,
  getItemResultText,
  protocolFeedback,
  sellItemText,
  setHintRuntime,
  useCoinText,
  useStackableText,
  useStackableTextForWire,
} from '../src/protocol/errorText'

test('t110/t116 1:46 背包满：未注入 PVF 原文 → 可读默认（无错误码后缀）；注入「物品栏空间不足！」后优先使用；未知码保留错误码', () => {
  try {
    setHintRuntime(null)
    assert.equal(getItemResultText(false, GET_ITEM_ERR.BAG_FULL), '背包已满，无法拾取', '未读到 PVF 原文 → 默认说明性文案（无后缀）')
    setHintRuntime({ pvfBagFull: '物品栏空间不足！' })
    assert.equal(getItemResultText(false, GET_ITEM_ERR.BAG_FULL), '物品栏空间不足！', 'PVF 原文（t97 截图 / t109）；已知码无「（错误码 N）」')
    assert.equal(protocolFeedback('get-item', false, 4).toast, '物品栏空间不足！')
    assert.equal(protocolFeedback('get-item', false, 4).resetPickup, true, 't98 状态动作不变')
    // 未知错误码保底仍带错误码
    assert.equal(getItemResultText(false, 7), '拾取失败（错误码 7）')
    assert.equal(getItemResultText(true, 4), null)
    // 空白 pvf 注入 → 回退默认
    setHintRuntime({ pvfBagFull: '   ' })
    assert.equal(getItemResultText(false, 4), '背包已满，无法拾取')
  } finally {
    setHintRuntime(null)
  }
})

test('t110/t116 文案覆盖（profile/本地配置）：overrides 优先于 PVF 原文与默认文案（`kind:code` 优先，其次 `kind`）', () => {
  try {
    setHintRuntime({
      pvfBagFull: '物品栏空间不足！',
      overrides: {
        'get-item:4': '背包空间不足，请先整理物品栏！',
        'dungeon-enter:22': '疲劳值已耗尽，今天先休息吧。',
        'use-coin:2': '',
        'compound': '无法进行生产',
      },
    })
    assert.equal(getItemResultText(false, 4), '背包空间不足，请先整理物品栏！', '覆盖优先于 PVF 原文')
    assert.equal(dungeonEnterText(false, 0x16), '疲劳值已耗尽，今天先休息吧。')
    assert.equal(useCoinText(false, 2), '复活币不足，无法复活', '空覆盖不生效 → 走默认')
    assert.equal(sellItemText(false, 1), '无法出售该物品', '未覆盖的 kind 不受影响')
    assert.equal(compoundText(false, 17), '无法进行生产', '`kind` 覆盖全部错误码')
    // 未知码也走 kind 覆盖
    assert.equal(compoundText(false, 99), '无法进行生产')
  } finally {
    setHintRuntime(null)
  }
})

test('t110/t116 1:15/1:16 进入地下城：0x16 疲劳不足（与 dungeonEngine 统一）；0x08 条件不符；27 深渊门票；其它保底含错误码；成功 null', () => {
  setHintRuntime(null)
  assert.equal(DUNGEON_ENTER_ERR.FATIGUE, 0x16)
  assert.equal(DUNGEON_ENTER_ERR.ABYSS_TICKET, 27)
  assert.equal(dungeonEnterText(false, 0x16), '今日疲劳值已耗尽，无法进入地下城', '说明性文案，与 dungeonEngine.requestEnterSelectedDungeon 本地提示同一句')
  assert.equal(dungeonEnterText(false, 0x16), dungeonEnterText(false, DUNGEON_ENTER_ERR.FATIGUE))
  assert.equal(dungeonEnterText(false, 8), '进入地下城条件不符')
  assert.equal(dungeonEnterText(false, 27), '深渊派对入场材料不足，无法进入地下城')
  assert.equal(dungeonEnterText(false, 33), '进入地下城失败（错误码 33）')
  assert.equal(dungeonEnterText(true, 0), null)
  assert.equal(dungeonEnterText(true, 22), null)
  assert.ok((dungeonEnterText(false, Number.NaN) ?? '').includes('错误码 0'))
})

test('t110/t116 1:44 复活币：2 无复活币 / 19 不在副本或未死亡；其它保底', () => {
  setHintRuntime(null)
  assert.equal(USE_COIN_ERR.NO_COIN, 2)
  assert.equal(useCoinText(false, 2), '复活币不足，无法复活')
  assert.equal(useCoinText(false, 19), '当前状态无法使用复活币')
  assert.equal(useCoinText(false, 77), '复活失败（错误码 77）')
  assert.equal(useCoinText(true, 0), null)
})

test('t110/t116 1:47 消耗品：规则失败 19 → 可读文案；其它错误码/成功保底；useStackableTextForWire 按回调第三参 wire 分类', () => {
  const origWarn = console.warn
  console.warn = () => {}
  try {
    setHintRuntime(null)
    assert.equal(USE_STACKABLE_ERR.RULE, 19)
    assert.equal(useStackableText(false, 19), '该消耗品当前无法使用（仅限特定场景或冷却中）')
    assert.equal(useStackableText(false, 5), '使用消耗品失败（错误码 5）')
    assert.equal(useStackableText(true, 0), null)
    // t116：a12Client 失败分支把第三字节 wire（空间号，常态 0）当第三参传出（错误码 19 被丢弃）。
    assert.equal(useStackableTextForWire(false, 0), '该消耗品当前无法使用（仅限特定场景或冷却中）', 'wire=0（主背包常态）→ 规则失败文案')
    assert.equal(useStackableTextForWire(false, 19), '该消耗品当前无法使用（仅限特定场景或冷却中）', 'wire=19（若调用方传错误码 19）→ 规则失败文案')
    assert.equal(useStackableTextForWire(false, 2), '使用消耗品失败', '其它 wire → 通用失败（避免所有失败同一句）')
    assert.equal(useStackableTextForWire(false, 7), '使用消耗品失败')
    assert.equal(useStackableTextForWire(false, Number.NaN), '该消耗品当前无法使用（仅限特定场景或冷却中）', '非有限数归 0 → 规则失败文案')
    assert.equal(useStackableTextForWire(true, 0), null)
    // 覆盖仍生效（按错误码 19 注入）
    setHintRuntime({ overrides: { 'use-stackable:19': '冷却中，请稍后再试' } })
    assert.equal(useStackableTextForWire(false, 0), '冷却中，请稍后再试')
    assert.equal(useStackableTextForWire(false, 2), '使用消耗品失败', '未覆盖的其它 wire 仍走通用句')
  } finally {
    console.warn = origWarn
    setHintRuntime(null)
  }
})

test('t110/t116 1:21 购买：10 金币不足 / 17 无法购买 / 18 背包满（背包满优先 PVF 清洗句）；其它保底', () => {
  try {
    setHintRuntime(null)
    assert.equal(BUY_ITEM_ERR.GOLD, 10)
    assert.equal(BUY_ITEM_ERR.INVALID, 17)
    assert.equal(BUY_ITEM_ERR.BAG_FULL, 18)
    assert.equal(buyItemText(false, 10), '金币不足，无法购买')
    assert.equal(buyItemText(false, 17), '无法购买该物品')
    assert.equal(buyItemText(false, 18), '背包空间不足，无法购买', '未注入 PVF → 默认说明性文案')
    setHintRuntime({ pvfBagFull: '物品栏空间不足！' })
    assert.equal(buyItemText(false, 18), '物品栏空间不足！', '背包满语义复用 PVF 清洗句')
    assert.equal(buyItemText(false, 99), '购买失败（错误码 99）')
    assert.equal(buyItemText(true, 0), null)
  } finally {
    setHintRuntime(null)
  }
})

test('t110/t116 1:24 出售 / 1:27 生产：错误码映射（shop.js / compound.js）与保底', () => {
  try {
    setHintRuntime(null)
    assert.equal(SELL_ITEM_ERR.INVALID, 1)
    assert.equal(SELL_ITEM_ERR.QUEST_ITEM, 23)
    assert.equal(sellItemText(false, 1), '无法出售该物品')
    assert.equal(sellItemText(false, 23), '任务物品无法出售')
    assert.equal(sellItemText(false, 9), '出售失败（错误码 9）')
    assert.equal(sellItemText(true, 0), null)
    assert.equal(COMPOUND_ERR.BAG_FULL, 4)
    assert.equal(COMPOUND_ERR.GOLD_OR_MATERIAL, 10)
    assert.equal(COMPOUND_ERR.INVALID, 17)
    assert.equal(compoundText(false, 4), '背包空间不足，无法生产')
    setHintRuntime({ pvfBagFull: '物品栏空间不足！' })
    assert.equal(compoundText(false, 4), '物品栏空间不足！')
    setHintRuntime(null)
    assert.equal(compoundText(false, 10), '金币、材料或技能不足，无法生产')
    assert.equal(compoundText(false, 17), '无法生产该物品')
    assert.equal(compoundText(false, 0), '生产失败（错误码 0）')
    assert.equal(compoundText(true, 0), null)
  } finally {
    setHintRuntime(null)
  }
})
