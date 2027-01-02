// t121（t109 HINT-TIP-02）：区域名 PVF 化（真实 worldmap.chn.str 夹具 + worldId→键映射 + resolution）。
//  - 夹具 tests/data-pvf/fixtures/t121/worldmap-chn-subset.str.txt = WorldMap/WorldMap.chn.str（string.lst 表 15）全部 13 行（GBK→UTF-8）。
//  - 真实 A12 PVF 核对（2027-01-02）：worldmap/worldmap.lst → worldmap/*.wdm 的 `[name] <15::name_*>`：
//      1/2→name_3805 格兰之森、3→name_18155 天空之城、4→name_18150 天帷巨兽、5/12→name_18160 诺伊佩拉、6→name_18165 万年雪山、
//      7→name_18170 诺斯玛尔、8→name_18180 月光酒馆、9/10/14→name_18185 格兰之森山麓、11→name_18190 暗黑城、13→name_18195 异次元裂缝、
//      15→name_18205 海上列车、100→name_18175 南部灰地。
//  - PC t97 state-29 实测悬停 tooltip 第二行「洛兰」= world 1 的首个副本名（dungeon.chn.str name_120 / ui.chn.str dungeon_name_zone_00_00）；
//    wdm [name]「格兰之森」是地图静态地名，仅在无副本名时作第二选择；再 fallback 旧硬编码表；最后占位。
// 运行：cd web-client; node --test tests/data-pvf/t121WorldAreaNames.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseStringTable } from '../../src/data-pvf/pvfString.ts'
import {
  WORLD_AREA_NAME_KEYS,
  WORLD_AREA_NAME_TABLE,
  WORLD_AREA_NAMES_FALLBACK,
  resolveWorldAreaName,
  resolveWorldTooltipAreaLine,
} from '../../src/hints/worldAreaNames.ts'

const TABLE = parseStringTable(
  fs.readFileSync(fileURLToPath(new URL('./fixtures/t121/worldmap-chn-subset.str.txt', import.meta.url)), 'utf8'),
)

test('t121 真实 worldmap.chn.str 夹具：表 15、13 个键；WORLD_AREA_NAME_KEYS 的每个键都命中真实 PVF 名', () => {
  assert.equal(WORLD_AREA_NAME_TABLE, 15, 'WorldMap/WorldMap.chn.str = string.lst 表 15')
  assert.equal(TABLE.size, 13, 'worldmap.chn.str 共 13 个键（name_18150…name_18205）')
  assert.equal(WORLD_AREA_NAMES_FALLBACK[1], '洛兰', '旧硬编码表保留为 fallback（不改既有语义）')
  for (const [wid, key] of Object.entries(WORLD_AREA_NAME_KEYS)) {
    const v = TABLE.get(key)
    assert.ok(v && v.length > 0, `world ${wid} → ${key} 必须命中真实 PVF 名`)
  }
  // 真实值抽查（wdm [name] 解析结果）
  const name = (wid: number): string => TABLE.get(WORLD_AREA_NAME_KEYS[wid]) ?? ''
  assert.equal(name(1), '格兰之森', 'world 1 GranFloris1.wdm [name] <15::name_3805>')
  assert.equal(name(2), '格兰之森', 'world 2 同 name_3805')
  assert.equal(name(3), '天空之城')
  assert.equal(name(4), '天帷巨兽')
  assert.equal(name(5), '诺伊佩拉')
  assert.equal(name(6), '万年雪山')
  assert.equal(name(7), '诺斯玛尔')
  assert.equal(name(8), '月光酒馆')
  assert.equal(name(9), '格兰之森山麓')
  assert.equal(name(10), '格兰之森山麓')
  assert.equal(name(11), '暗黑城')
  assert.equal(name(12), '诺伊佩拉')
  assert.equal(name(13), '异次元裂缝')
  assert.equal(name(14), '格兰之森山麓')
  assert.equal(name(15), '海上列车')
  assert.equal(name(100), '南部灰地', 'Towers.wdm [name] <15::name_18175>')
  // 旧 fallback 表的 100 = 亡者峡谷（旧自造）与 PVF 南部灰地不同 → PVF 优先
  assert.notEqual(WORLD_AREA_NAMES_FALLBACK[100], name(100))
})

test('t121 resolveWorldAreaName：PVF 优先 → fallback 表 → 占位「地下城区域 #id」；空白 PVF 名视为未命中', () => {
  assert.deepEqual(resolveWorldAreaName(1, TABLE.get('name_3805')), { name: '格兰之森', source: 'pvf' })
  assert.deepEqual(resolveWorldAreaName(100, ' 南部灰地 '), { name: '南部灰地', source: 'pvf' })
  assert.deepEqual(resolveWorldAreaName(1, null), { name: '洛兰', source: 'fallback' })
  assert.deepEqual(resolveWorldAreaName(1, '   '), { name: '洛兰', source: 'fallback' }, '空白 PVF 名 → fallback')
  assert.deepEqual(resolveWorldAreaName(3, undefined), { name: '天空之城', source: 'fallback' })
  assert.deepEqual(resolveWorldAreaName(999, null), { name: '地下城区域 #999', source: 'placeholder' })
  assert.deepEqual(resolveWorldAreaName(999, '自定义名'), { name: '自定义名', source: 'pvf' })
})

test('t121 resolveWorldTooltipAreaLine：首副本名（PC state-29 实测 world 1「洛兰」）→ wdm [name] 格兰之森 → fallback → 占位', () => {
  const w1FirstDungeon = '洛兰'
  assert.deepEqual(resolveWorldTooltipAreaLine(1, [w1FirstDungeon, '洛兰深处', '比尔马克帝国试验场', '悲鸣洞穴'], TABLE.get('name_3805')), {
    name: '洛兰',
    source: 'pvf-dungeon',
  }, 'PC t97 state-29 实测第二行 = 洛兰（首个副本名），不是 wdm [name] 格兰之森')
  // 无副本名（worldmap 未加载/缺数据）→ PVF wdm [name]
  assert.deepEqual(resolveWorldTooltipAreaLine(1, [], TABLE.get('name_3805')), { name: '格兰之森', source: 'pvf-world' })
  // 副本名空白项被跳过
  assert.deepEqual(resolveWorldTooltipAreaLine(3, ['', '  ', '龙人之塔'], TABLE.get('name_18155')), { name: '龙人之塔', source: 'pvf-dungeon' })
  // 无副本名且 PVF 未命中 → fallback 表
  assert.deepEqual(resolveWorldTooltipAreaLine(5, [], null), { name: '诺伊佩拉 / 暗黑城', source: 'fallback' })
  // 都无 → 占位
  assert.deepEqual(resolveWorldTooltipAreaLine(999, [], null), { name: '地下城区域 #999', source: 'placeholder' })
})

test('t121 与 t112 行构造兼容：buildWorldTooltipLines 对 PVF 解析出的地区名去重保序', async () => {
  const { buildWorldTooltipLines } = await import('../../src/hints/worldTooltip.ts')
  const area = resolveWorldTooltipAreaLine(1, ['洛兰', '洛兰深处', '比尔马克帝国试验场', '悲鸣洞穴'], TABLE.get('name_3805')).name
  assert.deepEqual(buildWorldTooltipLines(1, 2, area, ['洛兰', '洛兰深处', '比尔马克帝国试验场', '悲鸣洞穴']), ['Lv1~Lv2', '洛兰', '洛兰深处', '比尔马克帝国试验场', '悲鸣洞穴'])
  assert.equal(area, '洛兰', '真实 world 1 数据下区域行 = PC 截图「洛兰」')
})
