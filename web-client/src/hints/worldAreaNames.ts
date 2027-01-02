// t121（t109 HINT-TIP-02）：Town Map 区域名 PVF 化（纯逻辑，无 DOM/GL 依赖）。
// 真实 A12 ch12 PVF 只读核对（game-files/ch12/Script.pvf，2027-01-02）：
//  - `worldmap/worldmap.lst` → `worldmap/*.wdm` 的 `[name] <15::name_*>` → `WorldMap/WorldMap.chn.str`（string.lst 表 **15**）：
//      world 1/2 → name_3805「格兰之森」、3 → name_18155「天空之城」、4 → name_18150「天帷巨兽」、5/12 → name_18160「诺伊佩拉」、
//      6 → name_18165「万年雪山」、7 → name_18170「诺斯玛尔」、8 → name_18180「月光酒馆」、9/10/14 → name_18185「格兰之森山麓」、
//      11 → name_18190「暗黑城」、13 → name_18195「异次元裂缝」、15 → name_18205「海上列车」、100 → name_18175「南部灰地」。
//  - PC t97 `state-29-map-realclick.png` 悬停世界标记 tooltip 实测：`Lv1~Lv2 / 洛兰 / 洛兰深处 / 比尔马克帝国试验场 / 悲鸣洞穴`；
//    第二行「洛兰」= world 1 的**首个副本名**（`Dungeon/Dungeon.chn.str name_120`；`UI/UI.chn.str dungeon_name_zone_00_00`），
//    并非 wdm `[name]`「格兰之森」（地图静态地名）。→ tooltip 地区行取 PVF 首副本名（`loadDungeonDef().name`），
//    无副本名时回退 wdm `[name]`，再回退旧硬编码 fallback 表（PVF 未命中时 warnOnce，由调用方记录），最后 `地下城区域 #id`。
//  - 旧 `pvfPanels.ts` 的 `WORLD_AREA_NAMES`（11 项硬编码）原样保留为 **fallback 表**（仅 PVF 未命中时），不再是主来源。
//  - `UI/UI.chn.str`（表 20）另有 `zone_name_00..11`（格兰之森…诺斯玛尔）与 `dungeon_name_zone_XX_YY`；本模块不猜它们的
//    worldId 对应关系（无 PC 实测），只作已核对事实记录，避免臆造映射。

/** `WorldMap/WorldMap.chn.str`（string.lst 表 15）：worldmap/*.wdm `[name]` 的目标字符串表。 */
export const WORLD_AREA_NAME_TABLE = 15

/** worldId → `WorldMap.chn.str` 键（真实 wdm `[name] <15::key>` 核对，worldmap.lst 1..15 + 100）。 */
export const WORLD_AREA_NAME_KEYS: Readonly<Record<number, string>> = {
  1: 'name_3805',
  2: 'name_3805',
  3: 'name_18155',
  4: 'name_18150',
  5: 'name_18160',
  6: 'name_18165',
  7: 'name_18170',
  8: 'name_18180',
  9: 'name_18185',
  10: 'name_18185',
  11: 'name_18190',
  12: 'name_18160',
  13: 'name_18195',
  14: 'name_18185',
  15: 'name_18205',
  100: 'name_18175',
}

/** 旧 `pvfPanels.ts WORLD_AREA_NAMES` 原样保留为 fallback（仅 PVF 未命中时使用）。 */
export const WORLD_AREA_NAMES_FALLBACK: Readonly<Record<number, string>> = {
  1: '洛兰',
  2: '格兰之森',
  3: '天空之城',
  4: '天帷巨兽',
  5: '诺伊佩拉 / 暗黑城',
  6: '万年雪山',
  7: '诺斯玛尔',
  8: '月光酒馆 / 堕落之殿',
  9: '根特外围 / 安特贝鲁峡谷',
  10: '根特皇宫 / 海上列车',
  100: '亡者峡谷',
}

export type WorldAreaNameSource = 'pvf' | 'fallback' | 'placeholder'

/** PVF 区域名 → {name, source}：PVF 命中优先；未命中回退 fallback 表；再无 → `地下城区域 #id`。 */
export function resolveWorldAreaName(
  worldId: number,
  pvfWorldName?: string | null,
  fallback: Readonly<Record<number, string>> = WORLD_AREA_NAMES_FALLBACK,
): { name: string; source: WorldAreaNameSource } {
  const p = (pvfWorldName ?? '').trim()
  if (p) return { name: p, source: 'pvf' }
  const fb = fallback[worldId]
  if (fb) return { name: fb, source: 'fallback' }
  return { name: `地下城区域 #${worldId}`, source: 'placeholder' }
}

/**
 * Town Map 悬停 tooltip 的「地区行」：
 *  - 首选 PVF 首个副本名（`worldmap/*.wdm [dungeon]` 首个 → `dungeon/*.dgn [name]`；world 1 →「洛兰」= PC t97 state-29 实测）；
 *  - 无副本名 → PVF wdm `[name]`（表 15 解析值，如 world 1「格兰之森」）；
 *  - 再 → fallback 表；最后 `地下城区域 #id`。
 */
export function resolveWorldTooltipAreaLine(
  worldId: number,
  dungeonNames: ReadonlyArray<string>,
  pvfWorldName?: string | null,
  fallback: Readonly<Record<number, string>> = WORLD_AREA_NAMES_FALLBACK,
): { name: string; source: 'pvf-dungeon' | 'pvf-world' | 'fallback' | 'placeholder' } {
  for (const n of dungeonNames) {
    const s = (n ?? '').trim()
    if (s) return { name: s, source: 'pvf-dungeon' }
  }
  const r = resolveWorldAreaName(worldId, pvfWorldName, fallback)
  if (r.source === 'pvf') return { name: r.name, source: 'pvf-world' }
  return { name: r.name, source: r.source }
}