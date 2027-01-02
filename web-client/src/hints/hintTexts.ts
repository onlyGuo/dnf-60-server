// t110（t96 §5 / t109）：版本化提示文案覆盖数据表（profileId → `kind[:code]` → 文案）。
// 默认空：全部走 PVF 原文（如 `etc/etc.chn.str` `game_server_msg_133` 清洗句）与 errorText 的说明性默认文案。
// 如需为某版本覆盖（例如目标 PVF 无对应 key、或想改口），在此加条目：
//   ch12: { 'get-item:4': '物品栏空间不足！', 'dungeon-enter:22': '疲劳值不足，无法进入地下城' }
// key 规则见 protocol/errorText.ts（`<kind>:<code>` 优先，其次 `<kind>`）。数据驱动、支持后续更换 PVF 版本。
export const HINT_TEXT_OVERRIDES: Record<string, Record<string, string>> = {}

/** 取某 profileId 的文案覆盖表（无/空 → null）。 */
export function hintTextOverridesForProfile(profileId: string | null | undefined): Record<string, string> | null {
  if (!profileId) return null
  const t = HINT_TEXT_OVERRIDES[profileId]
  if (!t) return null
  return Object.keys(t).length > 0 ? t : null
}