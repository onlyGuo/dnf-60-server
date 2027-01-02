// t98（GAP-UI-02 / GAP-PICK-02 / GAP-PORTAL-04）：协议失败回包 → 玩家可见提示文案（纯函数，无 DOM）。
// 现状：a12Client.ts:1044-1051 已解析 1:46 GET_ITEM / 1:48 MOVE_MAP 并回调 onGetItemResult/onMoveMapResult；
//      protocol/dispatch.ts:757-764 解析 1:50 DROP_ITEM 并回调 onDropItemResult；protocol-ui/state.ts 未包装，main.ts 未注册 → 失败静默。
// 本模块只提供「错误码 → 文案」映射与成功/失败分流（成功 → null = 无需提示）；回调注册在 main.ts bindProtocolCallbacks。
//
// 错误码来源（服务端脚本，A12 ch12）；t110 起文案以 **PVF 原文优先**：
//   - 1:46 背包满 → `etc/etc.chn.str` `game_server_msg_133` 清洗句（「物品栏空间不足！」，由 main.ts loadHintTexts 注入
//     `setHintRuntime({pvfBagFull})`）；未注入 PVF 时回退下方默认中文。
//   - 其余错误码 → 说明性可读中文（PVF 无专门错误 key）；t116 起错误码→文案映射经 profile `lineA.hintErrors`
//     （`kind:code` → 文案）注入 `HintRuntime.overrides`，未注入时用本模块内置默认表（同文案）。
//   - t116（t109 HINT-ERR-07）：已知错误码文案不再带「（错误码 N）」直出；仅**未知错误码**保底文案保留错误码。
//  - 1:46 GET_ITEM：成功 {1}；背包满 {0, 4} —— src/main/resources/scripts-ch12/lib/drops.js:1078-1084
//    （`s.reply(P.C2S.GET_ITEM, writer().u8(0).u8(4))`；注释明确 DNF.exe sub_423BC0 仅处理 case 4（背包已满提示），旧 3 无响应；失败保留地面掉落）。
//    PVF 本地文案 `etc/etc.chn.str` game_server_msg_133（清洗句「物品栏空间不足！」；t96 §5.2 / t109 / t110）。
//  - 1:48 MOVE_MAP：成功 {1}；{0, 19} 不相邻/房间不存在（dungeon.js:1626-1641 `s.reply(P.C2S.MOVE_MAP, writer().u8(0).u8(19))`）；
//    {0, 22} 塔内换层被拒（tower.js:351 `s.reply(P.C2S.MOVE_MAP, writer().u8(0).u8(d && d.dead ? 22 : 19))`，即 d.dead → 22，否则 19）。
//    a12Client.ts:1049 注释写「19 不相邻/不存在, 22 禁用」——22 的实际出处是塔内状态判定，本模块文案按「当前状态不可换房」并注明来源。
//  - 1:50 DROP_ITEM：成功 {1, 页签, u16 槽位, u32 数量}；失败 {0, 0}（drops.js:1139 `pkt.length()<11 → {0,0}`、:1150 `!row || slot<3 || row.locked → {0,0}`；
//    1_50_DROP_ITEM.js 注释「载荷不足/不可丢回 {0,0}」）。
//  - 0:40 DROP_ITEM（下行通知，非失败回包）：drops.js:1174-1193 dropItem 成功后广播「副本内丢弃落地」（u16 actor + i16 x + i16 y + u16 obj + 物品…）；
//    见 protocol/notify.ts:825-840 decodeDropNotice；语义是「地面掉落出现」而非错误提示 → main.ts 注册为不提示（地面掉落展示属 GAP-PICK 后续）。

/** 1:46 GET_ITEM 错误码（服务端 drops.js:1080）。 */
export const GET_ITEM_ERR = {
  /** 背包已满（drops.js:1078-1084：`{0,4}`；失败后地面掉落保留可再拾）。 */
  BAG_FULL: 4,
} as const

/** 1:48 MOVE_MAP 错误码（服务端 dungeon.js:1640 / tower.js:351）。 */
export const MOVE_MAP_ERR = {
  /** 目标房间不相邻或不存在（dungeon.js:1626-1641）。 */
  NOT_ADJACENT: 19,
  /** 塔内换层被拒：d.dead → 22（tower.js:351）；a12Client 注释称「禁用」。 */
  TOWER_REJECTED: 22,
} as const

/** 1:50 DROP_ITEM 错误码（服务端 drops.js:1139/1150）。 */
export const DROP_ITEM_ERR = {
  /** 载荷不足 / 物品行不存在 / 槽位 <3 / 已锁定 → {0,0}。 */
  REJECTED: 0,
} as const

/** t110（t96 §5 / t97 §6）：1:15 START_GAME 结果码（a12Client.ts:881-893；1:16 SELECT_DUNGEON 失败错误码）。 */
export const DUNGEON_ENTER_ERR = {
  /** 1:16 条件不符（t96 §5.2：`{0, 0x08}`）。 */
  CONDITION: 8,
  /** 疲劳不足：1:15 回包第二字节 0x16，a12Client 以 onDungeonEntered(false, 0x16) 回调。 */
  FATIGUE: 0x16,
  /** 深渊派对门票不足：1:16 `{0, 27, u8 1, u16 slot}`（dungeon.js:1259-1268；随后服务端另发 0:12 缺票系统消息）。 */
  ABYSS_TICKET: 27,
} as const

/** 1:44 USE_COIN 错误码（1_44_USE_COIN.js @desc：没有复活币 {0,2}；不在副本或未死亡 {0,19}）。 */
export const USE_COIN_ERR = {
  NO_COIN: 2,
  NOT_ALLOWED: 19,
} as const

/** 1:47 USE_STACKABLE 失败错误码（1_47_USE_STACKABLE.js:25 `{0,19,wire}`；规则 consumable.use）。 */
export const USE_STACKABLE_ERR = {
  RULE: 19,
} as const

/** 1:21 BUY_ITEM 错误码（shop.js:64-97：17 无效/不可购买、10 金币不足、18 背包满）。 */
export const BUY_ITEM_ERR = {
  GOLD: 10,
  INVALID: 17,
  BAG_FULL: 18,
} as const

/** 1:24 SELL_ITEM 错误码（shop.js:130-152：1 槽位/物品无效或锁定、23 任务物品不可出售）。 */
export const SELL_ITEM_ERR = {
  INVALID: 1,
  QUEST_ITEM: 23,
} as const

/** 1:27 COMPOUND 错误码（compound.js:70-104：17 无效、10 金币/材料/技能不足、4 背包满）。 */
export const COMPOUND_ERR = {
  BAG_FULL: 4,
  GOLD_OR_MATERIAL: 10,
  INVALID: 17,
} as const

/**
 * t110：提示文案的运行时注入（PVF 原文）与覆盖（profile/本地配置）。
 *  - `pvfBagFull`：`etc/etc.chn.str` `game_server_msg_133` 经 `cleanPvfHintText(raw,'物品栏空间不足')`
 *    清洗后的真实原句（「物品栏空间不足！」）；未注入 → 用默认说明性文案。
 *  - `overrides`：`kind:code` 或 `kind` → 自定义文案；优先于 PVF 原文与默认文案（数据驱动可覆盖）。
 */
export interface HintRuntime {
  pvfBagFull?: string | null
  overrides?: Record<string, string> | null
}

let hintRuntime: HintRuntime = {}

/** t110：注入 PVF 原文 / profile 覆盖（main.ts 启动读取 `.str` 后调用；传 null 重置）。 */
export function setHintRuntime(rt: HintRuntime | null): void {
  hintRuntime = rt ?? {}
}

/** t110：文案覆盖查找（`kind:code` 优先，其次 `kind`）。 */
function overrideText(kind: string, code: number): string | null {
  const ov = hintRuntime.overrides
  if (!ov) return null
  const v = ov[`${kind}:${code}`] ?? ov[kind]
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

/** t110：带错误码后缀（t98 既有口径：文案 + （错误码 N））。 */
function withCode(text: string, code: number): string {
  return `${text}（错误码 ${code}）`
}

/**
 * 1:46 拾取回包文案：成功 → null（无需提示；0:39 已有浮字）；失败 → 中文提示 + 错误码。
 * `error` 非有限数时按 0 处理（仍产出带码文案）。
 */
export function getItemResultText(ok: boolean, error: number): string | null {
  if (ok) return null
  const code = Number.isFinite(error) ? error : 0
  if (code === GET_ITEM_ERR.BAG_FULL) {
    const o = overrideText('get-item', code)
    if (o) return o
    // t110：优先 PVF 原文（etc/etc.chn.str game_server_msg_133 清洗后的「物品栏空间不足！」）；
    // 未注入（未读到 PVF）时回退 t98 自述文案。
    const pvf = hintRuntime.pvfBagFull
    // t116：已知错误码不再带「（错误码 N）」后缀（t109 HINT-ERR-01/07）
    return pvf && pvf.trim() ? pvf.trim() : '背包已满，无法拾取'
  }
  return `拾取失败（错误码 ${code}）`
}

/** 1:48 换房回包文案：成功 → null；失败 → 中文提示 + 错误码。 */
export function moveMapResultText(ok: boolean, error: number): string | null {
  if (ok) return null
  const code = Number.isFinite(error) ? error : 0
  const o = overrideText('move-map', code)
  if (o) return o
  // t116：已知错误码不带后缀；未知码保留「（错误码 N）」保底
  if (code === MOVE_MAP_ERR.NOT_ADJACENT) return '无法换房：目标房间不存在或不相邻'
  if (code === MOVE_MAP_ERR.TOWER_REJECTED) return '无法换房：当前状态不可换房'
  return `换房失败（错误码 ${code}）`
}

/** 1:50 丢物回包文案：成功 → null；失败 → 中文提示 + 错误码。 */
export function dropItemResultText(ok: boolean, error: number): string | null {
  if (ok) return null
  const code = Number.isFinite(error) ? error : 0
  const o = overrideText('drop-item', code)
  if (o) return o
  if (code === DROP_ITEM_ERR.REJECTED) return '丢弃失败'
  return `丢弃失败（错误码 ${code}）`
}

/** 失败回包浮层提示时长（ticks @60Hz：160 ≈ 2.7s；沿用 main.ts showToast 既有量级）。 */
export const PROTOCOL_FAIL_TOAST_TICKS = 160

/* ============================== t110：条件不足 / 失败文案（可覆盖） ============================== */

/**
 * t110（t96 §5.2/§5.3）：1:15 START_GAME / 1:16 SELECT_DUNGEON 失败文案。
 *  - 0x16 疲劳不足：PVF 无「疲劳值不足」专门错误 key（etc 只有 dialog_Seria_25 等 NPC 对话）→ 说明性中文（非 PVF 原文）。
 *  - 0x08 条件不符：说明性中文。
 */
export function dungeonEnterText(ok: boolean, error: number): string | null {
  if (ok) return null
  const code = Number.isFinite(error) ? error : 0
  const o = overrideText('dungeon-enter', code)
  if (o) return o
  // t116：0x16 与 dungeonEngine.requestEnterSelectedDungeon 的本地提示统一为同一句（同因同文，toast 队列同文案去重）；
  // 27 深渊派对入场材料不足（dungeon.js:1259-1268 `{0,27,1,u16 slot}`，服务端另发 0:12 缺票系统消息）。
  if (code === DUNGEON_ENTER_ERR.FATIGUE) return '今日疲劳值已耗尽，无法进入地下城'
  if (code === DUNGEON_ENTER_ERR.CONDITION) return '进入地下城条件不符'
  if (code === DUNGEON_ENTER_ERR.ABYSS_TICKET) return '深渊派对入场材料不足，无法进入地下城'
  return withCode('进入地下城失败', code)
}

/** t110：1:44 USE_COIN 失败文案（2 无复活币 / 19 不在副本或未死亡；1_44_USE_COIN.js @desc）。 */
export function useCoinText(ok: boolean, error: number): string | null {
  if (ok) return null
  const code = Number.isFinite(error) ? error : 0
  const o = overrideText('use-coin', code)
  if (o) return o
  if (code === USE_COIN_ERR.NO_COIN) return '复活币不足，无法复活'
  if (code === USE_COIN_ERR.NOT_ALLOWED) return '当前状态无法使用复活币'
  return withCode('复活失败', code)
}

/**
 * t110：1:47 USE_STACKABLE 失败文案（规则失败一律 19；consumable.use 判定城镇/副本/冷却/等级等）。
 * 语义句沿用 main.ts 既有「该消耗品只能在地下城中使用或处于冷却中」并附服务端错误码。
 */
export function useStackableText(ok: boolean, error: number): string | null {
  if (ok) return null
  const code = Number.isFinite(error) ? error : 0
  const o = overrideText('use-stackable', code)
  if (o) return o
  if (code === USE_STACKABLE_ERR.RULE) return '该消耗品当前无法使用（仅限特定场景或冷却中）'
  return withCode('使用消耗品失败', code)
}

/**
 * t116（t109 HINT-ERR-05）：1:47 USE_STACKABLE 失败文案（按回调第三参分类）。
 * 协议事实：服务端 `1_47_USE_STACKABLE.js:25` 失败**恒**回 `{0, 19, wire}`（第 2 字节=错误码 19，第 3 字节=请求空间号 wire）；
 * `a12Client.ts:1055-1060` 失败分支先 `r.u8()`（**丢弃错误码 19**）再 `const wire = r.u8()`，把第三字节 **wire（空间号，常态 0=主背包）**
 * 作为回调第三参传出（`onStackableUsed(false, 0, wire)`）——main 收到的是 wire 值而不是错误码（1:47 实际错误码不可得）。
 * 分类：wire===0（主背包，真实常态；服务端失败恒 19）或 wire===19（若调用方/未来改传错误码 19）→ 规则失败文案；
 * 其它 wire → 通用「使用消耗品失败」（避免所有失败同一句）。19 的语义来自服务端脚本（场景/冷却/等级/栏位等规则失败）。
 */
export function useStackableTextForWire(ok: boolean, wire: number): string | null {
  if (ok) return null
  const w = Number.isFinite(wire) ? wire : 0
  if (w === 0 || w === USE_STACKABLE_ERR.RULE) return useStackableText(false, USE_STACKABLE_ERR.RULE)
  return '使用消耗品失败'
}

/** t110：1:21 BUY_ITEM 失败文案（10 金币不足 / 17 无法购买 / 18 背包满；shop.js:64-97）。 */
export function buyItemText(ok: boolean, error: number): string | null {
  if (ok) return null
  const code = Number.isFinite(error) ? error : 0
  const o = overrideText('buy-item', code)
  if (o) return o
  if (code === BUY_ITEM_ERR.GOLD) return '金币不足，无法购买'
  if (code === BUY_ITEM_ERR.BAG_FULL) {
    const pvf = hintRuntime.pvfBagFull
    return pvf && pvf.trim() ? pvf.trim() : '背包空间不足，无法购买'
  }
  if (code === BUY_ITEM_ERR.INVALID) return '无法购买该物品'
  return withCode('购买失败', code)
}

/** t110：1:24 SELL_ITEM 失败文案（1 槽位/物品无效或锁定 / 23 任务物品不可出售；shop.js:130-152）。 */
export function sellItemText(ok: boolean, error: number): string | null {
  if (ok) return null
  const code = Number.isFinite(error) ? error : 0
  const o = overrideText('sell-item', code)
  if (o) return o
  if (code === SELL_ITEM_ERR.INVALID) return '无法出售该物品'
  if (code === SELL_ITEM_ERR.QUEST_ITEM) return '任务物品无法出售'
  return withCode('出售失败', code)
}

/** t110：1:27 COMPOUND 失败文案（4 背包满 / 10 金币、材料或技能不足 / 17 无效；compound.js:70-104）。 */
export function compoundText(ok: boolean, error: number): string | null {
  if (ok) return null
  const code = Number.isFinite(error) ? error : 0
  const o = overrideText('compound', code)
  if (o) return o
  if (code === COMPOUND_ERR.BAG_FULL) {
    const pvf = hintRuntime.pvfBagFull
    return pvf && pvf.trim() ? pvf.trim() : '背包空间不足，无法生产'
  }
  if (code === COMPOUND_ERR.GOLD_OR_MATERIAL) return '金币、材料或技能不足，无法生产'
  if (code === COMPOUND_ERR.INVALID) return '无法生产该物品'
  return withCode('生产失败', code)
}

/** t98：回包 → 提示文案 + 状态动作（纯函数，便于单测；main.ts 的回调按此执行 toast 与引擎复位）。 */
export interface ProtocolFeedback {
  /** 需要显示的 toast 文案（null = 不提示；成功路径一律 null）。 */
  toast: string | null
  /** 1:46 失败：复位最近在途拾取请求对应的 drop.pickedSent（允许再拾）。 */
  resetPickup: boolean
  /** 1:48 失败：清理换房等待状态（门冷却 + 失败后需离开门区才重试的守卫）。 */
  clearMoveMapWait: boolean
}

const NO_FEEDBACK: ProtocolFeedback = { toast: null, resetPickup: false, clearMoveMapWait: false }

/**
 * 协议回包反馈决策（t98/GAP-UI-02）：
 *  - `'get-item'`（1:46）：成功 → 静默；失败 → 文案 + 复位在途拾取（背包满 {0,4} 等）。
 *  - `'move-map'`（1:48）：成功 → 静默；失败 → 文案 + 清换房等待/门冷却守卫。
 *  - `'drop-item'`（1:50）：成功 → 静默；失败 → 文案。
 */
export function protocolFeedback(kind: 'get-item' | 'move-map' | 'drop-item', ok: boolean, error: number): ProtocolFeedback {
  if (ok) return { ...NO_FEEDBACK }
  if (kind === 'get-item') {
    const toast = getItemResultText(false, error)
    return { toast, resetPickup: true, clearMoveMapWait: false }
  }
  if (kind === 'move-map') {
    const toast = moveMapResultText(false, error)
    return { toast, resetPickup: false, clearMoveMapWait: true }
  }
  const toast = dropItemResultText(false, error)
  return { toast, resetPickup: false, clearMoveMapWait: false }
}
