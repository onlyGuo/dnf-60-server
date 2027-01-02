// t112（t109 HINT-TIP-01/02；用户「提示缺失」第二批）：Town Map 区域悬停多行 tooltip 的行构造（纯逻辑，无 DOM/GL 依赖）。
// 依据：
//  - PC t97 `state-29-map-realclick.png`：黑底白字多行，`Lv1~Lv2` / `洛兰` / `洛兰深处` / `比尔马克帝国试验场` / `黑暗玄廊`
//    （推荐等级一行 + 区域名一行 + 副本名列表）。t97 未触发聊天/系统消息，此处仅复刻 tooltip 行结构；黑底样式为近似。
//  - 数据来源（不新造文本）：地区名沿用 `pvfPanels.ts` 既有 `WORLD_AREA_NAMES`（t109 HINT-TIP-02 的硬编码，尚未迁 `.str`）；
//    副本名来自 PVF `worldmap/worldmap.lst` → `worldmap/*.wdm` 的 `[dungeon]` 列表 → `dungeon/*.dgn` 的 `[name]`
//    （`pvfCatalog.loadWorldMap` / `loadDungeonDef` 已有解析，名字由 worker 解析 `<2::name_*>`）。
//  - 已核对真实 PVF：world 1（`granfloris1.wdm`）[dungeon] = 1, 2, 1500, 1501 → `dungeon.chn.str` 名：
//    洛兰 / 洛兰深处 / 比尔马克帝国试验场 / 悲鸣洞穴。PC 截图第 4 项是「黑暗玄廊」（`dungeon.chn.str name_490` 属于 dungeon 14
//    `Act2/DarkEntrance.dgn`，不在 world 1 列表内）——差异如实记录，不按截图硬编码。
//  - 推荐等级行按 PC 截图文案 `Lv{min}~Lv{max}`（旧 web 为「推荐 Lv.1~2」自造）。

import type { GL2SpriteRenderer } from '../glRenderer'
import type { WebGLTextAtlas } from '../textAtlas'

/** PC 样式等级行：`Lv1~Lv2`；min==max 时 `Lv1`。 */
export function formatWorldLevelLine(minLv: number, maxLv: number): string {
  const lo = Number.isFinite(minLv) ? minLv : 1
  const hi = Number.isFinite(maxLv) ? maxLv : lo
  return lo === hi ? `Lv${lo}` : `Lv${lo}~Lv${hi}`
}

/**
 * 世界标记悬停多行 tooltip 的行列表：`[等级行, 区域名, ...副本名]`。
 * 缺区域名/副本名时不补假数据（只输出已知行）；副本名去空、去重保序。
 */
export function buildWorldTooltipLines(
  minLv: number,
  maxLv: number,
  areaName: string,
  dungeonNames: ReadonlyArray<string>,
): string[] {
  const lines: string[] = [formatWorldLevelLine(minLv, maxLv)]
  const area = (areaName ?? '').trim()
  const seen = new Set<string>()
  if (area) {
    lines.push(area)
    // 区域名与首个副本名相同（world 1：区域「洛兰」= dungeon 1「洛兰」）→ 不重复输出（PC 截图只出现一次）
    seen.add(area)
  }
  for (const n of dungeonNames) {
    const name = (n ?? '').trim()
    if (!name || seen.has(name)) continue
    seen.add(name)
    lines.push(name)
  }
  return lines
}

/**
 * 绘制 Town Map 区域悬停多行 tooltip（PC t97 `state-29`：黑底白字多行；最小近似版——黑底/白字/行式，未逐像素复刻）。
 * 锚点 (anchorX, anchorY) 为图标中心；框在锚点上方居中（与 renderPillTooltip 同约定）。
 */
export function renderWorldTooltip(
  r: GL2SpriteRenderer,
  text: WebGLTextAtlas,
  anchorX: number,
  anchorY: number,
  lines: ReadonlyArray<string>,
): void {
  if (!lines || lines.length === 0) return
  const padX = 8
  const padY = 5
  const lineH = 15
  let maxW = 0
  for (const l of lines) maxW = Math.max(maxW, text.measureWidth(l, 12, false))
  const w = Math.max(40, Math.ceil(maxW) + padX * 2)
  const h = padY * 2 + lines.length * lineH
  const x = Math.max(2, Math.min(638 - w, Math.round(anchorX - w * 0.5)))
  const y = Math.max(2, Math.round(anchorY - h - 6))
  // 黑底（PC t97 state-29：黑底白字）近似
  r.drawRect(x, y, w, h, 0.02, 0.02, 0.02, 0.88)
  r.drawOutline(x, y, w, h, 0.42, 0.42, 0.42, 0.9, 1)
  for (let i = 0; i < lines.length; i++) {
    text.drawText(lines[i], x + padX, y + padY + i * lineH, { size: 12, r: 0.98, g: 0.98, b: 0.98 })
  }
}
