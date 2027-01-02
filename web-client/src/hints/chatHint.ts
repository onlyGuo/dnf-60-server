// t112（t109 HINT-SYS-02/03/04；用户「提示缺失」第二批）：聊天/提示分类与文案的纯逻辑（无 DOM/GL 依赖，便于单测）。
// 依据（只读核对，不改 Java/game-files）：
//  - `etc/chatsystem.etc`（PVF 实读）：消息类型枚举 0 NOTICE、1 PEER、2 PARTY、3 AREA、4 CHANNEL、5 PVP、6 GUILD、7 BUDDY、8 MEMBER、
//    9 CHAOSROOM、10 PVP_TEAM、11 GM、12 MEGAPHONE、13 MEGAPHONE_UPPER、14 MEGAPHONE_CHANNEL、15 GM_MEGAPHONE、16..30 SYSTEM_*、
//    31 ONE_TO_ONE、32 HEART_CHAT、33 PVP_BUDDY、37 SYSTEM_WARAREA、38 HEART_CHAT2；以及三页（`[new page]`）与第三页 tab 列表：
//    第 1 页 = 0 / 16..30 / 37 / 28,29,30（系统类）；第 2 页 = 11..15 / 38（喇叭类）；第 3 页 tab「一般」= 1,2,3,5,6,7,8,10,32、
//    「队伍」= 2,1、「公会」= 6,1、「成员」= 8,1、「悄悄话」= 1。
//  - 服务端 `scripts-ch12/channel/1_17_CHAT.js`：`0:12` 只用于 type 2（队伍）与区域广播；私聊/公会/师徒走 `0:65`（type 1/7/33、6、8），
//    喇叭走 `0:130`（type 13/14/15）；`gm.js`/`dungeon.js` 公告用 type 0 + actorId 0。
//  - 服务端 `lib/social.js` privateChat：送达时对方收到 0:65 `{type(7→1), 0, 发送者名, 文本}`；失败时自己收到 `{type, 1 不在线 | 77 被拉黑, 收件人名, 文本}`。
//  - `a12Client.ts:1293-1308` 的 0:12 解析：`{ type: u8, actorId: u16, text: lenStrGbk }`（带/不带组字节的启发式不变，未改）。
// 未实证项：PC 聊天栏各栏位置/颜色/时间戳（t97 未触发聊天，`HINT-SYS-06` 待证）；此处只做分类与最小文案，样式沿用现有 horn/chat 栏。

export type ChatBox = 'sys' | 'horn' | 'chat'

/** Web 现有 5 个聊天 tab（`main.ts` `renderDockedChatPanel` 的 `tabs` 数组顺序）。 */
export const CHAT_TABS = {
  general: 0, // 普通（显示全部 chat 条目）
  party: 1, // 队伍
  guild: 2, // 公会
  member: 3, // 师徒（PVF `[new tab] 멤버`，即 MEMBER）
  whisper: 4, // 悄悄话
} as const

export interface ChatRoute {
  box: ChatBox
  /** 仅 box==='chat' 时有意义：目标 tab（见 CHAT_TABS）。 */
  tab: number
  /** 分类依据（调试/报告用）。 */
  reason: string
}

/**
 * 按 `etc/chatsystem.etc` 的三页与 tab 列表，把 `0:12` 的 (type, actorId) 归到 Web 的 sys / horn / chat(tab)。
 * 规则：
 *  - actorId === 0（GM 公告/提示，`gm.js noticeBody`）或 type 0（NOTICE）→ 系统栏；
 *  - type 16..30、37（SYSTEM_* / WARAREA）→ 系统栏（chatsystem 第 1 页）；
 *  - type 11..15、38（GM / MEGAPHONE* / HEART_CHAT2）→ 喇叭栏（chatsystem 第 2 页；web 无第 4 页，统一进喇叭栏）；
 *  - type 1（PEER）→ 悄悄话 tab；2 → 队伍；6 → 公会；8（MEMBER）→ 师徒/成员 tab；
 *  - type 3（AREA）/4（CHANNEL）/5（PVP）/7（BUDDY）/10（PVP_TEAM）/32/33 及其它未知 → 普通（区域/通用）tab。
 * 未知 type 保留通用聊天并如实记录（不臆造归属）。
 */
export function classifyChatMessage(type: number, actorId: number): ChatRoute {
  if (actorId === 0) return { box: 'sys', tab: 0, reason: 'actorId===0：系统/公告（GM noticeBody）' }
  if (type === 0) return { box: 'sys', tab: 0, reason: 'type 0 NOTICE → 系统栏' }
  if (type >= 16 && type <= 30) return { box: 'sys', tab: 0, reason: `type ${type} SYSTEM_* → 系统栏（chatsystem 第 1 页）` }
  if (type === 37) return { box: 'sys', tab: 0, reason: 'type 37 SYSTEM_WARAREA → 系统栏（chatsystem 第 1 页）' }
  if (type === 11 || (type >= 12 && type <= 15) || type === 38) {
    return { box: 'horn', tab: 0, reason: `type ${type} 喇叭类 → 喇叭栏（chatsystem 第 2 页；11=GM）` }
  }
  if (type === 1) return { box: 'chat', tab: CHAT_TABS.whisper, reason: 'type 1 PEER（悄悄话）→ 悄悄话 tab' }
  if (type === 2) return { box: 'chat', tab: CHAT_TABS.party, reason: 'type 2 PARTY → 队伍 tab' }
  if (type === 6) return { box: 'chat', tab: CHAT_TABS.guild, reason: 'type 6 GUILD → 公会 tab' }
  if (type === 8) return { box: 'chat', tab: CHAT_TABS.member, reason: 'type 8 MEMBER → 师徒/成员 tab' }
  if (type === 3) return { box: 'chat', tab: CHAT_TABS.general, reason: 'type 3 AREA → 普通 tab' }
  if (type === 4) return { box: 'chat', tab: CHAT_TABS.general, reason: 'type 4 CHANNEL → 普通 tab' }
  if (type === 5) return { box: 'chat', tab: CHAT_TABS.general, reason: 'type 5 PVP → 普通 tab（web 无 PVP 栏）' }
  if (type === 7) return { box: 'chat', tab: CHAT_TABS.general, reason: 'type 7 BUDDY → 普通 tab（chatsystem 第 3 页「一般」含 7）' }
  if (type === 10 || type === 32 || type === 33) {
    return { box: 'chat', tab: CHAT_TABS.general, reason: `type ${type} → 普通 tab（chatsystem 第 3 页）` }
  }
  return { box: 'chat', tab: CHAT_TABS.general, reason: `未知 type ${type}：保留通用聊天（未臆造归属）` }
}

/** 0:12/0:65/0:130 的发送者显示名：自己用 selfName，他人取 peers 名，未知用 actorId 占位。 */
export function resolveChatSender(
  actorId: number,
  selfActorId: number,
  selfName: string,
  peerName: string | undefined,
): string {
  if (actorId === selfActorId) return selfName
  if (peerName) return peerName
  return actorId > 0 ? `玩家#${actorId}` : '系统'
}

/** 一条聊天/喇叭的显示文本：`发送者 : 文本`（沿用现有格式）。 */
export function formatChatLine(sender: string, text: string): string {
  return `${sender} : ${text}`
}

/** 0:130 喇叭的显示文本（`u8 type + u8 channel + u16 actor + name + text`；格式沿用现有 horn 栏 `名字 : 文本`，PC 样式未实测）。 */
export function formatMegaphoneLine(name: string, text: string): string {
  return formatChatLine(name, text)
}

/**
 * 0:65 私聊/公会/师徒的结果：`{type, error, name, text}`。
 *  - error === 0：送达 → box 'chat'，tab 按 type（1→悄悄话、6→公会、8→师徒、33→悄悄话）；
 *  - error === 1（对方不在线）/ 77（被拉黑）：自己收到的失败回执 → 系统栏提示（文案为说明性，PC 未实测）；
 *  - 其它 error：系统栏提示通用失败。
 */
export interface WhisperDisplay {
  box: ChatBox
  tab: number
  text: string
  reason: string
}

export function describeWhisper(msg: { type: number; error: number; name: string; text: string }): WhisperDisplay {
  if (msg.error !== 0) {
    const who = msg.name || '对方'
    if (msg.error === 1) return { box: 'sys', tab: 0, text: `[悄悄话] ${who} 不在线`, reason: '0:65 error=1 对方不在线（social.js privateChat）' }
    if (msg.error === 77) return { box: 'sys', tab: 0, text: `[悄悄话] 无法向 ${who} 发送：已被屏蔽`, reason: '0:65 error=77 被拉黑（social.js privateChat）' }
    return { box: 'sys', tab: 0, text: `[悄悄话] 向 ${who} 发送失败（错误码 ${msg.error}）`, reason: '0:65 失败回执' }
  }
  let tab: number = CHAT_TABS.general
  if (msg.type === 1 || msg.type === 33) tab = CHAT_TABS.whisper
  else if (msg.type === 6) tab = CHAT_TABS.guild
  else if (msg.type === 8) tab = CHAT_TABS.member
  const label = msg.type === 1 || msg.type === 33 ? '悄悄话' : msg.type === 6 ? '公会' : msg.type === 8 ? '师徒' : '聊天'
  return { box: 'chat', tab, text: formatChatLine(msg.name, msg.text), reason: `0:65 送达 type=${msg.type}（${label}）` }
}
