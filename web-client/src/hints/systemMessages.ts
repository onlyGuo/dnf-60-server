// t121（t109 HINT-SYS-01）：系统栏（pushSystemMsg）文本表 —— 删除调试句，其它自造句集中到本表以便后续 profile 化。
// 事实（t97 `pc-observed-behavior-2027-01-02.md` §6 / t109）：PC 本次会话未触发系统消息/公告（无其它玩家、未进副本），
//   系统栏文案/样式未实测 → 下列「自造」条目均如实标注为待证（来源：web 既有硬编码，非 PVF 原文）。
//  - 调试句（已删除，不再进玩家系统栏）：「PVF 引擎就绪：… 条目 (OPFS 命中 N 次)」→ 改为 console.info 诊断日志（见 main.ts）。
//  - 「经验值加成」「暂时关闭金币寄售系统。」：web 启动时硬编码写入系统栏（旧 main.ts:596-598）；PC 是否有这两条公告未实测。
//    游戏逻辑提示「经验值加成」不得删除（t109 要求保留必要显示）→ 保留文案、迁入本表。
//  - 未读邮件「您有 N 封未读新邮件，可在邮件箱查收」：自造提示（PC 未实测），保留功能、迁入本表。
//  - 「已前往 [mapName]」：web 城镇传送门切换后自造提示（PC 未实测；t97 未听到/见到传送反馈 → 仅为最小保留）。
//  - onChat（type 分类为系统栏）/ onWhisper 失败回执：来自服务端 0:12/0:65 报文文本，属真实数据，不经本表。

/** 启动时写入系统栏的公告（自造，PC 未实测 → 待证；保留「经验值加成」必要显示）。 */
export const STARTUP_SYSTEM_MESSAGES: ReadonlyArray<{ text: string; r: number; g: number; b: number }> = [
  { text: '经验值加成', r: 0.88, g: 0.78, b: 0.56 },
  { text: '暂时关闭金币寄售系统。', r: 0.96, g: 0.32, b: 0.26 },
]

/** 未读邮件提示（自造，PC 未实测）。 */
export function unreadMailSystemText(count: number): string {
  const n = Math.max(0, Math.floor(Number(count)) || 0)
  return `您有 ${n} 封未读新邮件，可在邮件箱查收`
}

/** 城镇传送门/切换地图后的系统栏提示（自造，PC 未实测；保留必要显示）。 */
export function goToMapSystemText(mapName: string): string {
  return `已前往 [${(mapName ?? '').trim()}]`
}

/** 启动诊断（不再进玩家系统栏）：PVF 条目数 / OPFS 命中次数。仅 console.info。 */
export function pvfReadyDiagText(entryCount: number, cacheHits: number): string {
  return `PVF 引擎就绪：${Math.max(0, Math.floor(Number(entryCount) || 0)).toLocaleString()} 条目 (OPFS 命中 ${Math.max(0, Math.floor(Number(cacheHits) || 0))} 次)`
}
