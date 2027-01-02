// t112（t109 HINT-NPC-06/07）：NPC 右键菜单的标题与文案/排序（纯逻辑，无 DOM/GL 依赖，便于单测）。
// 依据：
//  - t97 `state-11-dialog.png`：标题「赛丽亚·克鲁敏」，项「对话 / 物品店 / 学习技能 / 任务 / 商城 / 设置二级密码」（无「取消」）。
//  - PVF `npc/seria.npc`：`[name] <8::name_1915>` = 「赛丽亚·克鲁敏」（`npc/npc.chn.str` 实读）；`[field name] <8::field_name_3540>` = 「赛丽亚」；
//    `[role]` 含 `[item shop] 15`、`[sera shop] 0`、`[passpad] 0`（`parseNpc` 已收进 `roles`，此前无消费）。
//  - 现有 web：标题用 `fieldName`、项名「商店」「装扮 / 商城」、末尾多一项「取消」→ 按 PC 对齐：标题用 `name`，项名改「物品店」「商城」，
//    去掉「取消」项（菜单可点空白处/ESC 关闭；PC 截图无「取消」，但「取消是否存在」仍属 [待证]，见报告遗留）。
//  - 「设置二级密码」只有入口（无二级密码 UI/协议：全 src 无 passpad/二级密码 命中）；处理为占位提示，不伪造协议。
//  - 字体/图标样式未做（沿用现有菜单窗口渲染，如实记）。

/** 菜单文案（PC t97 state-11 对齐；item shop = 物品店、sera shop = 商城、passpad = 设置二级密码）。 */
export const NPC_MENU_LABELS = {
  talk: '对话',
  itemShop: '物品店',
  cashShop: '商城',
  learnSkill: '学习技能',
  quest: '任务',
  passpad: '设置二级密码',
  /** 旧版菜单末尾的「取消」项（PC 截图无；仅保留给需要显式取消的场景，默认不加入）。 */
  close: '取消',
} as const

/** 占位提示文案（二级密码功能未开放；PC 实际界面未实证）。 */
export const NPC_PASSPAD_UNOPENED_TOAST = '「设置二级密码」功能尚未开放（占位）'

/** 菜单标题：优先 `def.name`（PC：赛丽亚·克鲁敏），缺省回退 `fieldName`。 */
export function npcMenuTitle(def: { name?: string; fieldName?: string }): string {
  const n = (def.name ?? '').trim()
  if (n) return n
  return (def.fieldName ?? '').trim()
}

/**
 * 菜单项顺序权重（按 PC 截图顺序：对话 → 物品店 → 学习技能 → 任务 → 商城 → 设置二级密码）。
 * 其它 role 项（强化/分解/生产/副职业/公会/恢复虚弱/区域移动）排在「任务」之后、「商城」之前，保持原有相对顺序。
 */
export function npcMenuItemRank(id: string): number {
  if (id === 'npc_talk') return 10
  if (id === 'npc_shop:' || id.startsWith('npc_shop:')) return 20
  if (id === 'npc_learn_skill') return 30
  if (id === 'npc_quest') return 40
  if (id === 'gmenu:cashshop') return 50
  if (id === 'npc_passpad') return 60
  if (id === 'npc_close') return 100
  return 45
}

/** 稳定排序（同权重保持原相对顺序；不修改入参）。 */
export function orderNpcMenuItems<T extends { id: string }>(items: ReadonlyArray<T>): T[] {
  return items
    .map((it, idx) => ({ it, idx, rank: npcMenuItemRank(it.id) }))
    .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.idx - b.idx))
    .map((x) => x.it)
}
