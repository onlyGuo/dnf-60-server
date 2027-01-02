// A12 协议命令号表（C2S 157 个，对应 src/main/resources/scripts-ch12/channel/1_*.js）。
// 数字与名称来自脚本文件头 // @id / @name，单测会与 scripts-ch12 的实际目录做一致性断言。
// 本文件只描述命令号与分组/优先级，不包含任何版本密钥（密钥属于 transport profile）。

export const C2S = {
  LOGIN: 1,
  SET_IP: 2,
  EXIT: 3,
  SELECT_CHARACTER: 4,
  CREATE_CHARACTER: 5,
  DELETE_CHARACTER: 6,
  RETURN_SELECT_CHARACTER: 7,
  GET_USERINFO: 8,
  RECOVER_STAMINA: 9,
  REQ_PEER: 10,
  RES_PEER: 11,
  SET_PARTY_INFO: 12,
  LEAVE_PARTY: 13,
  WALKOUT_PARTY: 14,
  START_GAME: 15,
  SELECT_DUNGEON: 16,
  CHAT: 17,
  DELETE_ITEM: 18,
  MOVE_ITEMSPACE: 19,
  SORT_ITEM: 20,
  BUY_ITEM: 21,
  SELL_ITEM: 24,
  REPAIR_EQUIP: 25,
  SET_TRADE_STATE: 26,
  COMPOUND: 27,
  DISJOINT_ITEM: 28,
  LOTTERY: 29,
  CHANGE_SKILLSLOT: 30,
  BUY_SKILL: 31,
  USE_ETC_ITEM: 32,
  ACCEPT_QUEST: 33,
  GIVEUP_QUEST: 34,
  SET_QUEST_TRIGGER: 35,
  FINISH_QUEST: 36,
  SET_USER_POSITION: 37,
  SET_USER_AREA: 38,
  TELEMETRY_39: 39,
  FINISH_LOADING: 40,
  TELEMETRY_41: 41,
  DIE_MONSTER: 42,
  DIE_CHARACTER: 43,
  USE_COIN: 44,
  GIVEUP_GAME: 45,
  GET_ITEM: 46,
  USE_STACKABLE: 47,
  MOVE_MAP: 48,
  SET_PLAY_RESULT: 49,
  DROP_ITEM: 50,
  USE_EQUIP: 51,
  MAKE_PVP_ROOM: 53,
  ENTER_PVP_ROOM: 54,
  SET_PVP_SEAT_STATE: 55,
  SET_PVP_READY_STATE: 56,
  SET_PVP_TEAM_MODE: 57,
  DIE_PVP_CHARACTER: 58,
  PVP_TIME_OUT: 59,
  END_PVP_RESULT: 60,
  RES_PVP_RANK: 61,
  SET_PVP_MAP_INDEX: 62,
  ADD_FRIEND: 63,
  REMOVE_FRIEND: 64,
  DEBUG_COMMAND: 65,
  BUY_CERASHOP_ITEM: 67,
  A12_CASH_BUTTON_PROBE: 68,
  CALL_GUILD_MEMBERS: 70,
  CALL_GUILD_CREATE_RIGHT: 71,
  SCORE_SCROLL_STATE: 72,
  CARD_SELECT_RIGHT_STATE: 73,
  SELECT_CARD: 74,
  EPLP_COMMAND: 75,
  CALL_GUILD_LEVEL_UP: 76,
  GUILD_INFO: 77,
  REQUEST_MEMBER_ENTER: 79,
  REQUEST_MEMBER_ENTER_REPLY: 80,
  MEMBER_SECEDE: 81,
  CALL_MEMBER_LIST: 82,
  UPGRADE_ITEM: 83,
  MOD_ITEM_ATTR: 84,
  BUY_PRIVATE_STORE_ITEM: 85,
  ENTER_PRIVATE_STORE: 86,
  EXIT_PRIVATE_STORE: 87,
  CREATE_PRIVATE_STORE: 88,
  REMOVE_PRIVATE_STORE: 89,
  COMPLETE_PRIVATE_STORE: 90,
  MAILBOX_SEND: 97,
  MAILBOX_EXTRACT_ITEM: 98,
  MAILBOX_OPEN: 99,
  QUICK_JOIN_ROOM: 101,
  COMPOUND_AVATAR: 102,
  A12_COMMAND_127: 127,
  REGISTER_TO_BLACKLIST: 128,
  DELETE_TO_BLACKLIST: 129,
  REQUEST_BLACKLIST: 130,
  CHANGE_HOST: 131,
  TELEMETRY_133: 133,
  SET_SUB_GUILD_MASTER: 136,
  LEAVE_DUNGEON_SELECT: 142,
  CHANGE_LETTER_STAT: 144,
  CALL_GUILD_MEMBERS_NEXT: 149,
  CALL_GUILD_ALL_MEMBERS: 150,
  CALL_GUILD_ALL_MEMBERS_NEXT: 151,
  CHANGE_TUTORIAL_FLAG: 153,
  CALL_GUILD_INVITE: 161,
  REPLY_GUILD_INVITE: 162,
  REQUEST_GUILD_SECEDE: 163,
  NOTIFY_MESSAGE_TO_GUILD: 164,
  GUILD_MASTER_DELEGATE: 165,
  CHECK_GUILD_NAME_DOUBLE: 166,
  CHECK_GUILD_ADDRESS_DOUBLE: 167,
  OPEN_GUILD_CREATE_WINDOW: 168,
  DEATHTOWER_STAGE_COMMAND: 169,
  USE_BOOSTER_ITEM: 170,
  TRY_ENCHANT: 179,
  AUCTION_ASK_AVERAGE_PRICE: 192,
  AUCTION_REGIST_ITEM: 193,
  AUCTION_REGIST_CANCEL: 194,
  AUCTION_BIDDING: 195,
  AUCTION_SEARCH_BY_ITEM_KEY: 196,
  AUCTION_SEARCH_BY_NO_ITEM_KEY: 197,
  AUCTION_MY_REGISTED_ITEM_INFO: 198,
  AUCTION_MY_BIDDING_INFO: 199,
  DUNGEON_EVENT_STORY_PAUSE: 204,
  CLIENT_STATISTICS: 207,
  SAVE_GAME_OPTION_1: 210,
  SAVE_GAME_OPTION_2: 211,
  USE_AVATAR_EMBLEM: 214,
  DISJOINT_AVATAR: 215,
  INVEST_ITEM_AMPLIFY_OPTION: 218,
  ADD_AVATAR_SOCKET: 219,
  GET_FREE_COIN: 220,
  MULTI_BOX_LOTTERY: 221,
  UDP_CHARACTERISTIC: 227,
  USE_VENDING_MACHINE: 234,
  SAVE_GAME_OPTION_2_CN: 235,
  GIVE_GIFT_TO_NPC: 241,
  CREATE_DISJOINT_STORE: 253,
  REQUEST_DISJOINT_ITEM: 254,
  REPAIR_DISJOINT_MACHINE: 255,
  COMPOUND_ITEM_BY_EXPERT_JOB: 257,
  GIVEUP_EXPERT_JOB: 258,
  UPGRADE_DISJOINT_MACHINE: 259,
  ENTER_DISJOINT_STORE: 260,
  CLOSE_DISJOINT_STORE: 261,
  LEARN_EXPERT_RECIPE: 270,
  CHANGE_EMOTION: 273,
  DIE_BLOOD_MONSTER: 274,
  BLOOD_ROUND_UI_PREPARE_FINISH: 277,
  REQUEST_ITEM_LOCK: 286,
  REQUEST_ITEM_UNLOCK: 287,
  REQUEST_ITEM_UNLOCK_CANCEL: 288,
  ENCHANT_BY_BEAD: 290,
  CHANGE_CHARAC_SLOT: 296,
  A12_COMMAND_297: 297,
  MAILBOX_SEND_MULTI: 298,
  QUERY_CHARAC_INFO_MAILBOX: 299,
  SECRET_SHOP_BUY: 305,
  CHANGE_SKILL_COMMAND: 351,
} as const

export type C2SName = keyof typeof C2S

/** 现有 A12Client 已覆盖的 45 个上行命令号（与 a12Client.ts 的 sendCmd 调用保持一致）。 */
export const EXISTING_C2S_IDS: readonly number[] = [
  1, 4, 5, 6, 7, 8, 9, 15, 16, 17, 19, 20, 21, 24, 25, 27, 28, 30, 31, 33, 34, 35, 36, 37, 38, 40, 42, 43, 44, 45,
  46, 47, 48, 49, 72, 73, 74, 75, 83, 97, 98, 99, 142, 144, 153,
]

/** t8 最终版优先级（按协议号）：P0 46 个 / P1 54 个 / P2（含边界）12 个。 */
export const PRIORITY_P0: readonly number[] = [
  3, 10, 11, 12, 13, 14, 18, 26, 53, 54, 55, 56, 57, 58, 60, 61, 63, 64, 70, 71, 76, 85, 86, 90, 101, 128, 129,
  130, 131, 136, 150, 161, 162, 163, 165, 166, 167, 192, 193, 194, 195, 196, 198, 199, 286, 287,
]
export const PRIORITY_P1: readonly number[] = [
  2, 29, 32, 50, 51, 62, 67, 77, 79, 80, 81, 82, 84, 87, 88, 89, 102, 149, 151, 164, 168, 169, 170, 197, 204, 210,
  214, 215, 218, 219, 220, 221, 234, 235, 253, 254, 255, 257, 258, 259, 260, 261, 270, 273, 274, 277, 288, 290,
  296, 297, 298, 299, 305, 351,
]
export const PRIORITY_P2: readonly number[] = [39, 41, 59, 65, 68, 127, 133, 179, 207, 211, 227, 241]

export type ProtocolPriority = 'P0' | 'P1' | 'P2'

/** 112 个缺口（157 − 45），按优先级查表。 */
export function priorityOf(id: number): ProtocolPriority | null {
  if (PRIORITY_P0.includes(id)) return 'P0'
  if (PRIORITY_P1.includes(id)) return 'P1'
  if (PRIORITY_P2.includes(id)) return 'P2'
  return null
}

export interface C2SCommandMeta {
  id: number
  name: C2SName
  group: string
  priority: ProtocolPriority
}

// 分组名严格取自 scripts-ch12/channel/1_*.js 的 // @category（单测逐项核对）。
const GROUP_OF: Record<number, string> = {
  2: '组队', 10: '组队', 11: '组队', 12: '组队', 13: '组队', 14: '组队', 79: '组队', 80: '组队', 81: '组队',
  131: '组队', 227: '组队',
  26: '社交',
  53: '决斗', 54: '决斗', 55: '决斗', 56: '决斗', 57: '决斗', 58: '决斗', 59: '决斗', 60: '决斗', 61: '决斗',
  62: '决斗', 101: '决斗',
  63: '社交', 64: '社交', 82: '社交', 128: '社交', 129: '社交', 130: '社交', 273: '社交',
  70: '公会', 71: '公会', 76: '公会', 77: '公会', 136: '公会', 149: '公会', 150: '公会', 151: '公会', 161: '公会',
  162: '公会', 163: '公会', 164: '公会', 165: '公会', 166: '公会', 167: '公会', 168: '公会',
  192: '拍卖', 193: '拍卖', 194: '拍卖', 195: '拍卖', 196: '拍卖', 197: '拍卖', 198: '拍卖', 199: '拍卖',
  85: '个人商店', 86: '个人商店', 87: '个人商店', 88: '个人商店', 89: '个人商店', 90: '个人商店',
  18: '物品', 29: '物品', 32: '物品', 51: '物品', 170: '物品', 220: '物品', 221: '物品', 286: '物品', 287: '物品',
  288: '物品',
  84: '强化', 218: '强化', 290: '强化',
  102: '时装', 214: '时装', 215: '时装', 219: '时装',
  67: '商业', 68: '商业', 234: '商业', 305: '商业',
  179: '副职业', 253: '副职业', 254: '副职业', 255: '副职业', 257: '副职业', 258: '副职业', 259: '副职业',
  260: '副职业', 261: '副职业', 270: '副职业',
  241: 'NPC',
  50: '副本', 169: '副本', 204: '副本', 274: '副本', 277: '副本',
  39: '系统', 41: '系统', 127: '系统', 133: '系统', 207: '系统', 297: '系统',
  210: '设置', 211: '设置', 235: '设置',
  65: 'GM', 298: '邮件', 299: '邮件', 3: '账号', 296: '角色', 351: '技能',
}

export const GROUP_ORDER: readonly string[] = [
  '组队', '决斗', '社交', '公会', '拍卖', '个人商店', '物品', '强化', '时装', '商业', '副职业', 'NPC',
  '副本', '系统', '设置', 'GM', '邮件', '账号', '角色', '技能',
]

/** 112 个缺口按组（与 t8 §3 的分组口径一致；师徒 79/80/81 归在组队、82 归在社交）。 */
export function missingByGroup(): Record<string, number[]> {
  const out: Record<string, number[]> = {}
  for (const id of [...PRIORITY_P0, ...PRIORITY_P1, ...PRIORITY_P2]) {
    const g = GROUP_OF[id] || '其他'
    ;(out[g] = out[g] || []).push(id)
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => a - b)
  return out
}

export function groupOf(id: number): string {
  return GROUP_OF[id] || '其他'
}

/** 112 个缺口的元数据表（id → name/group/priority）。 */
export function commandMeta(id: number): C2SCommandMeta | null {
  const pr = priorityOf(id)
  const name = (Object.keys(C2S) as C2SName[]).find(n => C2S[n] === id)
  if (!pr || !name) return null
  return { id, name, group: GROUP_OF[id] || '其他', priority: pr }
}

/** 下行通知号（cls=0）常量：含既有已处理 28 个与本次补齐的 66+ 个。 */
export const S2C = {
  CHANNEL_KEY: 1,
  ROSTER: 2,
  STAMINA_TICK: 4,
  DUNGEON_CLEAR_LIST: 5,
  USER_LEAVE: 6,
  PARTY_INVITE: 7,
  PARTY_ACCEPTED: 8,
  PARTY_INFO: 9,
  PARTY_KICK: 10,
  PARTY_IPINFO: 11,
  CHAT: 12,
  ITEM_LIST: 13,
  UPDATE_ITEM_LIST: 14,
  TRADE_OFFER: 15,
  TRADE_CLOSE: 16,
  TRADE_STATE: 17,
  TRADE_DONE: 18,
  SKILLS: 19,
  UNKNOWN_21: 21,
  USER_MOVE: 22,
  USER_AREA: 23,
  AREA_USERS: 24,
  HOST_INFO: 26,
  DUNGEON_SELECT_ENTERED: 27,
  DUNGEON_INFO: 28,
  DUNGEON_ROOM: 29,
  DUNGEON_PLAY_START: 30,
  BOSS_DIED_RANK_REQ: 31,
  CHARACTER_LIVE_STATE: 32,
  STAMINA: 33,
  PLAY_RESULT: 34,
  CLEAR_REWARD: 35,
  FATIGUE: 36,
  EXP_UP: 37,
  MONSTER_DIED: 38,
  ITEM_PICKED_UP: 39,
  PVP_ROOMS: 41,
  PVP_ROOM_STATE: 42,
  PVP_SEATS: 43,
  PVP_READY: 44,
  PVP_START: 45,
  PVP_DEATH: 46,
  PVP_RESULT: 47,
  PVP_RECORD: 48,
  PVP_REQUEST_RESULT: 49,
  FRIEND_ONLINE: 54,
  FRIEND_OFFLINE: 55,
  FRIEND_LIST: 56,
  GUILD_MEMBER_LEFT: 59,
  WHISPER: 65,
  CASH_SHOP_STATUS: 66,
  GUILD_INFO: 70,
  GUILD_CREATED: 71,
  MENTOR_INVITE: 73,
  MENTOR_RESULT: 74,
  STORE_TITLE: 81,
  STORE_SOLD: 82,
  STORE_STOCK: 83,
  UNLOCK_INPUT: 136,
  GM_QUERY_ACCOUNT: 138,
  GUILD_MEMBER_GRADE: 139,
  GUILD_GRADE_CHANGED: 152,
  GUILD_MESSAGE: 153,
  TOWER_INFO: 154,
  TOWER_FLOOR: 155,
  TOWER_RANKING: 156,
  TOWER_REWARD: 157,
  TOWER_EPLP: 158,
  GUILD_INVITATION: 159,
  GUILD_INVITATION_RESULT: 160,
  GUILD_DELEGATED: 161,
  GUILD_YOU_ARE_MASTER: 162,
  COMIC_CUT: 176,
  STORY_PAUSE: 183,
  GAME_OPTION: 187,
  FREE_COIN_ELIGIBILITY: 191,
  AUCTION_SERVICE_STATE: 197,
  NPC_FAVOR: 208,
  NPC_MOOD: 209,
  EXPERT_INFO: 219,
  DISJOINT_STORE_INFO: 220,
  ALTAR_RESULT: 222,
  ALTAR_ITEMS: 223,
  ALTAR_SPAWN: 224,
  ALTAR_START_MAP: 225,
  ALTAR_DUNGEON_INFO: 226,
  ALTAR_CRAZY: 227,
  ALTAR_COUNTDOWN: 229,
  DISJOINT_STORE_CLOSED: 231,
  SHARED_EFFECT: 233,
  GM_AUTH: 252,
  ITEM_LOCK_LIST: 270,
  SECRET_SHOP: 283,
  MEGAPHONE: 130,
} as const

/**
 * t8 §4 列出的 66 个「先前未处理」下行通知号（按组）。
 * 另外 0:81 / 0:220 / 0:231 / 0:233 是脚本里走 town.sendToArea 的发包（t8 §3.7 注有 0:81），
 * 也在协议层解码，便于 UI 完整显示。
 */
export const MISSING_S2C_IDS: readonly number[] = [
  3, 7, 8, 9, 10, 11, 26,
  15, 16, 17, 18,
  41, 42, 43, 44, 45, 46, 47, 48, 49,
  54, 55, 56,
  65, 130,
  59, 70, 71, 139, 152, 153, 159, 160, 161, 162,
  73, 74,
  4, 270,
  34, 40, 183, 225,
  176, 187, 252, 138, 191,
  197,
  82, 83,
  66, 219, 283, 208, 209,
  154, 155, 156, 157, 158,
  222, 223, 224, 227, 229,
]

/** 66 表之外的补充解码：81/220/231/233 走 town.sendToArea；226 是祭坛副本信息（dungeon.js isAltar 时发 0:226，t8 表未单独列）。 */
export const EXTRA_S2C_IDS: readonly number[] = [81, 220, 226, 231, 233]
