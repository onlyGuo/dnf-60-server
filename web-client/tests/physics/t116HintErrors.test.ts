// t116（t109 HINT-ERR-07 / HINT-ERR-04）：错误码→提示文案表 profile 化。
//  - ch12.lineA.json 顶层新增 hintErrors（18 键，kind:code → 文案）与 hintErrorsSource；src/data/profiles 与 core/sim/profiles 副本字节一致；
//  - src/data/profileData.ts（tools/gen-profile-data.mjs 生成）与 JSON 同源：CH12_LINEA.hintErrors 与 JSON 一致；
//  - parsePhysicsProfile(CH12_PROFILE, CH12_LINEA) 产出 lineA.hintErrors 且无 hintErrors 告警（非法项才告警）；
//  - errorText 的内置默认表与 profile 表一致（profile 注入前/后同一文案）；overrides 注入后优先（setHintRuntime）；
//  - 已知错误码不带「（错误码 N）」后缀、未知码保留（t109 HINT-ERR-01/07）；1:47 按 wire 分类 useStackableTextForWire；1:16 深渊 27。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/t116HintErrors.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_PHYSICS_PROFILE,
  collectLineAProvisionalItems,
  parsePhysicsProfile,
} from '../../src/data/physicsProfile'
import { CH12_PROFILE, CH12_LINEA } from '../../src/data/profileData'
import {
  BUY_ITEM_ERR,
  COMPOUND_ERR,
  DUNGEON_ENTER_ERR,
  DROP_ITEM_ERR,
  GET_ITEM_ERR,
  MOVE_MAP_ERR,
  SELL_ITEM_ERR,
  USE_COIN_ERR,
  buyItemText,
  compoundText,
  dropItemResultText,
  dungeonEnterText,
  getItemResultText,
  moveMapResultText,
  sellItemText,
  setHintRuntime,
  useCoinText,
  useStackableTextForWire,
} from '../../src/protocol/errorText'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const WEB_ROOT = path.resolve(HERE, '..', '..')
const readJson = (p: string): any => JSON.parse(fs.readFileSync(p, 'utf8'))
const LINEA_FILES = ['src/data/profiles/ch12.lineA.json', 'core/sim/profiles/ch12.lineA.json'] as const

const EXPECTED_HINT_ERRORS: Record<string, string> = {
  'get-item:4': '物品栏空间不足！',
  'move-map:19': '无法换房：目标房间不存在或不相邻',
  'move-map:22': '无法换房：当前状态不可换房',
  'drop-item:0': '丢弃失败',
  'dungeon-enter:22': '今日疲劳值已耗尽，无法进入地下城',
  'dungeon-enter:8': '进入地下城条件不符',
  'dungeon-enter:27': '深渊派对入场材料不足，无法进入地下城',
  'use-coin:2': '复活币不足，无法复活',
  'use-coin:19': '当前状态无法使用复活币',
  'use-stackable:19': '该消耗品当前无法使用（仅限特定场景或冷却中）',
  'buy-item:10': '金币不足，无法购买',
  'buy-item:17': '无法购买该物品',
  'buy-item:18': '物品栏空间不足！',
  'sell-item:1': '无法出售该物品',
  'sell-item:23': '任务物品无法出售',
  'compound:4': '物品栏空间不足！',
  'compound:10': '金币、材料或技能不足，无法生产',
  'compound:17': '无法生产该物品',
}

test('t116 ch12.lineA.json（src 与 Go 副本）：顶层 hintErrors 18 键、hintErrorsSource 存在；profileData 同源；DEFAULT_PHYSICS_PROFILE 无告警', () => {
  const a = fs.readFileSync(path.join(WEB_ROOT, 'src/data/profiles/ch12.lineA.json'))
  const b = fs.readFileSync(path.join(WEB_ROOT, 'core/sim/profiles/ch12.lineA.json'))
  assert.ok(a.equals(b), 'src 与 core/sim 副本字节一致（physics.test 约束）')
  for (const f of LINEA_FILES) {
    const raw = readJson(path.join(WEB_ROOT, ...f.split('/')))
    assert.ok(raw.hintErrors && typeof raw.hintErrors === 'object' && !Array.isArray(raw.hintErrors), `${f}: hintErrors 对象存在`)
    assert.deepEqual(raw.hintErrors, EXPECTED_HINT_ERRORS, `${f}: 18 键与文案`)
    assert.equal(Object.keys(raw.hintErrors).length, 18)
    assert.equal(typeof raw.hintErrorsSource, 'string')
    assert.ok(raw.hintErrorsSource.includes('t116') && raw.hintErrorsSource.includes('HintRuntime.overrides'), `${f}: hintErrorsSource 溯源`)
  }
  // profileData.ts 由 JSON 生成：与 JSON 同源
  assert.deepEqual((CH12_LINEA as any).hintErrors, EXPECTED_HINT_ERRORS, 'profileData.CH12_LINEA.hintErrors 与 JSON 一致')
  assert.equal((CH12_LINEA as any).hintErrorsSource, readJson(path.join(WEB_ROOT, 'src/data/profiles/ch12.lineA.json')).hintErrorsSource)
  // DEFAULT_PHYSICS_PROFILE 由 ch12 JSON 解析
  assert.deepEqual(DEFAULT_PHYSICS_PROFILE.lineA.hintErrors, EXPECTED_HINT_ERRORS, 'DEFAULT_PHYSICS_PROFILE.lineA.hintErrors')
  assert.equal(DEFAULT_PHYSICS_PROFILE.warnings.some((w) => w.includes('hintErrors')), false, '合法 hintErrors 不产生告警')
  // hintErrors 不进 provisional 清单（说明性文案表，非物理数值）
  assert.equal(collectLineAProvisionalItems(DEFAULT_PHYSICS_PROFILE).some((i) => i.name.includes('hintErrors')), false)
})

test('t116 parsePhysicsProfile 真实路径：lineA.hintErrors 保留；非法项告警并忽略；缺失/非对象不崩', () => {
  const res = parsePhysicsProfile(CH12_PROFILE, CH12_LINEA)
  assert.ok(res.profile, 'parsePhysicsProfile 成功')
  assert.deepEqual(res.profile!.lineA.hintErrors, EXPECTED_HINT_ERRORS, '真实 JSON 经解析后保留 18 键')
  assert.equal(res.warnings.some((w) => w.includes('hintErrors')), false, '合法表无告警')

  // 非法项（空串 / 非字符串 → 告警并忽略），合法项保留
  const bad = JSON.parse(JSON.stringify(CH12_LINEA))
  bad.hintErrors = { 'get-item:4': '  ', 'move-map:19': 123, 'ok:1': ' 合法文案  ' }
  const r2 = parsePhysicsProfile(CH12_PROFILE, bad)
  assert.ok(r2.profile)
  assert.deepEqual(r2.profile!.lineA.hintErrors, { 'ok:1': '合法文案' }, '合法项 trim 保留；非法项忽略')
  assert.ok(r2.warnings.some((w) => w.includes('hintErrors.get-item:4') && w.includes('非法')), '空串项告警')
  assert.ok(r2.warnings.some((w) => w.includes('hintErrors.move-map:19')), '非字符串项告警')

  // 非对象 → 告警并忽略（不崩）
  const bad2 = JSON.parse(JSON.stringify(CH12_LINEA))
  bad2.hintErrors = ['x']
  const r3 = parsePhysicsProfile(CH12_PROFILE, bad2)
  assert.ok(r3.profile)
  assert.deepEqual(r3.profile!.lineA.hintErrors, {}, '非对象 → 空表')
  assert.ok(r3.warnings.some((w) => w.includes('lineA.hintErrors 非法')), '非对象告警')

  // 缺失 → 空表、不告警（兼容旧 profile）
  const noField = JSON.parse(JSON.stringify(CH12_LINEA))
  delete noField.hintErrors
  const r4 = parsePhysicsProfile(CH12_PROFILE, noField)
  assert.deepEqual(r4.profile!.lineA.hintErrors, {})
  assert.equal(r4.warnings.some((w) => w.includes('hintErrors')), false, '缺失不告警')
})

test('t116 errorText 内置默认表与 profile hintErrors 一致（未注入 overrides 时逐键一致，含未知码保底）', () => {
  try {
    // 1) 未注入任何 override：内置默认
    setHintRuntime({ pvfBagFull: '物品栏空间不足！' })
    assert.equal(getItemResultText(false, GET_ITEM_ERR.BAG_FULL), EXPECTED_HINT_ERRORS['get-item:4'], '1:46 背包满（PVF 清洗句，无后缀）')
    assert.equal(moveMapResultText(false, MOVE_MAP_ERR.NOT_ADJACENT), EXPECTED_HINT_ERRORS['move-map:19'])
    assert.equal(moveMapResultText(false, MOVE_MAP_ERR.TOWER_REJECTED), EXPECTED_HINT_ERRORS['move-map:22'])
    assert.equal(dropItemResultText(false, DROP_ITEM_ERR.REJECTED), EXPECTED_HINT_ERRORS['drop-item:0'])
    assert.equal(dungeonEnterText(false, DUNGEON_ENTER_ERR.FATIGUE), EXPECTED_HINT_ERRORS['dungeon-enter:22'])
    assert.equal(dungeonEnterText(false, DUNGEON_ENTER_ERR.CONDITION), EXPECTED_HINT_ERRORS['dungeon-enter:8'])
    assert.equal(dungeonEnterText(false, DUNGEON_ENTER_ERR.ABYSS_TICKET), EXPECTED_HINT_ERRORS['dungeon-enter:27'])
    assert.equal(useCoinText(false, USE_COIN_ERR.NO_COIN), EXPECTED_HINT_ERRORS['use-coin:2'])
    assert.equal(useCoinText(false, USE_COIN_ERR.NOT_ALLOWED), EXPECTED_HINT_ERRORS['use-coin:19'])
    assert.equal(useStackableTextForWire(false, 0), EXPECTED_HINT_ERRORS['use-stackable:19'], 'wire=0 → 规则失败文案')
    assert.equal(buyItemText(false, BUY_ITEM_ERR.GOLD), EXPECTED_HINT_ERRORS['buy-item:10'])
    assert.equal(buyItemText(false, BUY_ITEM_ERR.INVALID), EXPECTED_HINT_ERRORS['buy-item:17'])
    assert.equal(buyItemText(false, BUY_ITEM_ERR.BAG_FULL), EXPECTED_HINT_ERRORS['buy-item:18'])
    assert.equal(sellItemText(false, SELL_ITEM_ERR.INVALID), EXPECTED_HINT_ERRORS['sell-item:1'])
    assert.equal(sellItemText(false, SELL_ITEM_ERR.QUEST_ITEM), EXPECTED_HINT_ERRORS['sell-item:23'])
    assert.equal(compoundText(false, COMPOUND_ERR.BAG_FULL), EXPECTED_HINT_ERRORS['compound:4'])
    assert.equal(compoundText(false, COMPOUND_ERR.GOLD_OR_MATERIAL), EXPECTED_HINT_ERRORS['compound:10'])
    assert.equal(compoundText(false, COMPOUND_ERR.INVALID), EXPECTED_HINT_ERRORS['compound:17'])
    // 2) 已知码无「（错误码 N）」后缀；未知码保底保留
    const allKnown = [
      getItemResultText(false, 4), moveMapResultText(false, 19), moveMapResultText(false, 22), dropItemResultText(false, 0),
      dungeonEnterText(false, 22), dungeonEnterText(false, 8), dungeonEnterText(false, 27),
      useCoinText(false, 2), useCoinText(false, 19), useStackableTextForWire(false, 0),
      buyItemText(false, 10), buyItemText(false, 17), buyItemText(false, 18),
      sellItemText(false, 1), sellItemText(false, 23), compoundText(false, 4), compoundText(false, 10), compoundText(false, 17),
    ]
    for (const t of allKnown) assert.ok(t && !t.includes('（错误码'), `已知码不直出错误码：${t}`)
    assert.equal(moveMapResultText(false, 99), '换房失败（错误码 99）')
    assert.equal(dungeonEnterText(false, 99), '进入地下城失败（错误码 99）')
    assert.equal(useCoinText(false, 99), '复活失败（错误码 99）')
    assert.equal(buyItemText(false, 99), '购买失败（错误码 99）')
    assert.equal(sellItemText(false, 99), '出售失败（错误码 99）')
    assert.equal(compoundText(false, 99), '生产失败（错误码 99）')
    assert.equal(dropItemResultText(false, 99), '丢弃失败（错误码 99）')
    assert.equal(useStackableTextForWire(false, 3), '使用消耗品失败', 'wire≠0/19 → 通用失败（无错误码）')
    assert.equal(useStackableTextForWire(false, 19), EXPECTED_HINT_ERRORS['use-stackable:19'], 'wire=19 → 规则失败文案')
  } finally {
    setHintRuntime(null)
  }
})

test('t116 profile hintErrors 注入（main.ts loadHintTexts 同路径）：overrides 优先于内置默认；空/非字符串不生效', () => {
  try {
    const profileHints = (DEFAULT_PHYSICS_PROFILE.lineA.hintErrors ?? null) as Record<string, string>
    // 与 main.ts loadHintTexts 相同的合并逻辑（profile 为主，TS 二次覆盖；此处 TS 表为空 → overrides = profile 表）
    setHintRuntime({ pvfBagFull: '物品栏空间不足！', overrides: { ...profileHints } })
    assert.equal(moveMapResultText(false, MOVE_MAP_ERR.NOT_ADJACENT), EXPECTED_HINT_ERRORS['move-map:19'], '注入后同一文案')
    assert.equal(dungeonEnterText(false, DUNGEON_ENTER_ERR.ABYSS_TICKET), EXPECTED_HINT_ERRORS['dungeon-enter:27'])
    // 覆盖：改了 profile 表文案即生效（数据驱动）
    setHintRuntime({
      pvfBagFull: '物品栏空间不足！',
      overrides: { ...profileHints, 'move-map:19': '（自定义）房间不相邻', 'buy-item:10': '（自定义）金币不够' },
    })
    assert.equal(moveMapResultText(false, MOVE_MAP_ERR.NOT_ADJACENT), '（自定义）房间不相邻', 'profile 自定义值覆盖默认')
    assert.equal(buyItemText(false, BUY_ITEM_ERR.GOLD), '（自定义）金币不够')
    assert.equal(compoundText(false, COMPOUND_ERR.INVALID), EXPECTED_HINT_ERRORS['compound:17'], '未覆盖键仍走默认')
    // 空字符串 override 不生效（回退默认）
    setHintRuntime({ pvfBagFull: '物品栏空间不足！', overrides: { ...profileHints, 'sell-item:23': '   ' } })
    assert.equal(sellItemText(false, SELL_ITEM_ERR.QUEST_ITEM), EXPECTED_HINT_ERRORS['sell-item:23'])
    // kind 级回退（无 kind:code 时用 kind；kind:code 优先的规则见 t110 测试）
    const kindOnly = { ...profileHints } as Record<string, string>
    delete kindOnly['drop-item:0']
    kindOnly['drop-item'] = '（自定义）无法丢弃'
    setHintRuntime({ pvfBagFull: '物品栏空间不足！', overrides: kindOnly })
    assert.equal(dropItemResultText(false, DROP_ITEM_ERR.REJECTED), '（自定义）无法丢弃')
  } finally {
    setHintRuntime(null)
  }
})

test('t116 1:46 背包满：PVF 清洗句优先于内置默认（get-item:4 的 overrides 亦可覆盖）；main.ts 合并 profile 与 TS 表并注入', () => {
  try {
    setHintRuntime({ pvfBagFull: null })
    assert.equal(getItemResultText(false, GET_ITEM_ERR.BAG_FULL), '背包已满，无法拾取', '未读到 PVF → 默认（无后缀）')
    setHintRuntime({ pvfBagFull: '物品栏空间不足！' })
    assert.equal(getItemResultText(false, GET_ITEM_ERR.BAG_FULL), '物品栏空间不足！', 'PVF game_server_msg_133 清洗句')
    setHintRuntime({ pvfBagFull: '物品栏空间不足！', overrides: { 'get-item:4': '（自定义）背包满了' } })
    assert.equal(getItemResultText(false, GET_ITEM_ERR.BAG_FULL), '（自定义）背包满了', 'overrides 优先于 PVF 原文（t110 既有口径）')
    // buy-item:18 / compound:4 同样复用 pvfBagFull
    setHintRuntime({ pvfBagFull: '物品栏空间不足！' })
    assert.equal(buyItemText(false, BUY_ITEM_ERR.BAG_FULL), '物品栏空间不足！')
    assert.equal(compoundText(false, COMPOUND_ERR.BAG_FULL), '物品栏空间不足！')
  } finally {
    setHintRuntime(null)
  }
  // main.ts 源码：loadHintTexts 合并 profile lineA.hintErrors（主）与 hintTextOverridesForProfile（附加覆盖）→ setHintRuntime
  const SRC_MAIN = fs.readFileSync(fileURLToPath(new URL('../../src/main.ts', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
  const idx = SRC_MAIN.indexOf('private async loadHintTexts(): Promise<void> {')
  const body = SRC_MAIN.slice(idx, idx + 1400)
  assert.ok(body.includes('const profileHints = this.physicsProfile.lineA.hintErrors ?? null'), '读 profile lineA.hintErrors')
  assert.ok(body.includes('const tsHints = hintTextOverridesForProfile(this.res.profileId)'), 'TS 覆盖表作为附加覆盖')
  assert.ok(body.includes('const overrides = profileHints || tsHints ? { ...(profileHints ?? {}), ...(tsHints ?? {}) } : null'), '合并顺序：profile 为主、TS 覆盖')
  assert.ok(body.includes('setHintRuntime({ pvfBagFull: bagFull || null, overrides })'), '注入 HintRuntime.overrides')
  // 1:47 回调按第三参 wire 分类
  assert.ok(SRC_MAIN.includes('onStackableUsed: (ok, slot, wire) => {'), '回调声明第三参 wire')
  assert.ok(SRC_MAIN.includes('useStackableTextForWire(false, wire)'), '失败提示按 wire 分类')
  // 1:16 深渊 27 文案已接入回调（dungeonEnterText 统一处理）
  assert.ok(SRC_MAIN.includes('dungeonEnterText(false, err)') || SRC_MAIN.includes('dungeonEnterText(false, error)'), '进入地下城失败走 dungeonEnterText')
})
