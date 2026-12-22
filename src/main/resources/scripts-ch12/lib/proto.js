// @kind library
// @name proto
// @title 协议常量与工具
// @category 公共库
// @desc 协议号常量（C→S / S→C，名称取 A12 packet_ids.h，DNF_test.exe 特有的号单独标注）、职业名、帧类型、GBK 定长串/时间/组帧等小工具。所有协议脚本与公共库都依赖本库，接口保持稳定。

'use strict';

/**
 * 客户端 → 服务端（频道 cls=1）协议号。名称取 A12 packet_ids.h 的 ClientCommand。
 * 标注「CN」的是 DNF_test.exe（国服 60）与 A12 不同或 A12 没有命名的号。
 */
const C2S = Object.freeze({
  LOGIN: 1,
  SET_IP: 2,
  EXIT: 3,
  SELECT_CHARACTER: 4,
  CREATE_CHARACTER: 5,
  DELETE_CHARACTER: 6,
  RETURN_SELECT_CHARACTER: 7,
  GET_USERINFO: 8,
  RECOVER_STAMINA: 9,
  START_GAME: 15,
  SELECT_DUNGEON: 16,
  CHAT: 17,
  DELETE_ITEM: 18,
  MOVE_ITEMSPACE: 19,
  SORT_ITEM: 20,
  BUY_ITEM: 21,
  SELL_ITEM: 24,
  REPAIR_EQUIP: 25,
  COMPOUND: 27,
  DISJOINT_ITEM: 28,
  LOTTERY: 29,
  CHANGE_SKILLSLOT: 30,
  BUY_SKILL: 31,
  /** A12 名为 INCREASE_STATUS；DNF_test.exe 用 32 号使用 SP/经验/属性书（C# HandleUseEtcItem）。CN */
  USE_ETC_ITEM: 32,
  INCREASE_STATUS: 32,
  ACCEPT_QUEST: 33,
  GIVEUP_QUEST: 34,
  SET_QUEST_TRIGGER: 35,
  FINISH_QUEST: 36,
  SET_USER_POSITION: 37,
  SET_USER_AREA: 38,
  /** CN：客户端周期遥测，C# 静默。 */
  TELEMETRY_39: 39,
  FINISH_LOADING: 40,
  /** CN：客户端周期遥测，C# 静默。 */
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
  SCORE_SCROLL_STATE: 72,
  CARD_SELECT_RIGHT_STATE: 73,
  SELECT_CARD: 74,
  EPLP_COMMAND: 75,
  CALL_MEMBER_LIST: 82,
  UPGRADE_ITEM: 83,
  MAILBOX_OPEN: 99,
  /** A12_COMMAND_127：客户端遥测，静默。 */
  A12_COMMAND_127: 127,
  REQUEST_BLACKLIST: 130,
  /** CN：客户端遥测，C# 静默。 */
  TELEMETRY_133: 133,
  LEAVE_DUNGEON_SELECT: 142,
  CHANGE_TUTORIAL_FLAG: 153,
  SAVE_GAME_OPTION_1: 210,
  /** A12 键位保存号。 */
  SAVE_GAME_OPTION_2: 211,
  /** CN：DNF_test.exe 用 235 号保存键位（92 字节）。 */
  SAVE_GAME_OPTION_2_CN: 235,
  REQUEST_ITEM_LOCK: 286,
  REQUEST_ITEM_UNLOCK: 287,
  REQUEST_ITEM_UNLOCK_CANCEL: 288,
  CHANGE_CHARAC_SLOT: 296,
  /** A12_COMMAND_297：加载确认，回 1:297 {1}。 */
  A12_COMMAND_297: 297,
});

/**
 * 服务端 → 客户端 通知（cls=0）协议号。名称取 A12 ServerNotification，A12 只有编号的用 C# 的语义命名并标注。
 */
const S2C = Object.freeze({
  CHANNELINFO: 1,
  /** 0:2 角色信息：mode 0 当前角色/同城玩家外观、mode 1 属性、mode 2 选角列表。 */
  USERINFO: 2,
  USER_STATE: 3,
  /** A12_NOTIFICATION_4：城镇虚弱定时恢复（C# SC_STAMINA_RECOVERY_TICK）。 */
  STAMINA_TICK: 4,
  /** A12_NOTIFICATION_5：副本解锁难度列表（C# SC_DUNGEON_CLEAR_LIST）。 */
  DUNGEON_CLEAR_LIST: 5,
  /** 玩家离开（A12 TownPresence::LeaveLocked）。 */
  USER_LEAVE: 6,
  PARTY_IPINFO: 11,
  CHAT: 12,
  ITEM_LIST: 13,
  UPDATE_ITEM_LIST: 14,
  /** A12_NOTIFICATION_19：技能列表。 */
  SKILL_LIST: 19,
  ACCEPTABLE_QUEST_LIST: 21,
  /** 同区域玩家移动（A12 TownPresence::Move）。 */
  USER_MOVE: 22,
  /** 玩家进入/换区域（A12 BuildUserArea）。 */
  USER_AREA: 23,
  AREA_USERS: 24,
  HOST_INFO: 26,
  DUNGEON_INFO: 28,
  START_MAP: 29,
  FINISH_LOADING: 30,
  CHANGE_CHARAC_LIVE: 32,
  /** A12_NOTIFICATION_33：虚弱同步（C# SC_CHANGE_STAMINA）。 */
  STAMINA: 33,
  /** A12_NOTIFICATION_34：离开教程副本。 */
  LEAVE_TUTORIAL: 34,
  FATIGUE: 36,
  /** A12_NOTIFICATION_37：经验/等级/SP（C# SC_EXP_UP）。 */
  EXP_UP: 37,
  CERA: 53,
  MAILBOX_LIST: 97,
  /** A12_NOTIFICATION_136：解锁输入（C# SC_UNLOCK_INPUT）。 */
  UNLOCK_INPUT: 136,
  /** CN：新手漫画开关（C# SC_COMIC_CUT_TOGGLE）。 */
  COMIC_CUT: 176,
  GAME_OPTION: 187,
  /** CN 自定义扩展：GM 鉴权（C# GmService SC_GM_AUTH）。 */
  GM_AUTH: 252,
  /** CN：物品锁列表（C# SendItemLockList）。 */
  ITEM_LOCK_LIST: 270,
});

/** 网关（Bridge）协议号。 */
const BRIDGE = Object.freeze({
  SERVER_TABLE: 1,
  AUTH: 0x05,
  AUTH_ACK: 0x06,
  CHANNEL_SCRIPT: 0x09,
  CHANNEL_SCRIPT_ACK: 0x0A,
  HANDSHAKE: 0x0B,
  HANDSHAKE_ACK: 0x0C,
  CHANNEL_LIST: 0x11,
  CHANNEL_LIST_ACK: 0x12,
});

/** 帧类型。 */
const FRAME = Object.freeze({ NOTIFY: 0, COMMAND: 1 });

/** 职业中文名（下标 = ch.job）。 */
const JOB_NAMES = Object.freeze(['鬼剑士', '格斗家', '神枪手', '魔法师', '圣职者', '女神枪手']);

/** 品级（ItemRow.grade 0..4）对应客户端背包包体 count 字段的种子值（C# GmService gradeSeed，seed%1000 映射五档）。 */
const GRADE_SEEDS = Object.freeze([50, 250, 550, 850, 999]);

/** 没有放进快捷栏/技能栏的槽位值（C# 0xFF）。 */
const NO_SLOT = 255;

/**
 * 角色在网络上的 16 位编号（C# 用 (ushort)characNo 作为 actorId / objId）。
 * @param {number} characterId 角色 id
 * @returns {number} 0..65535
 */
function actorId(characterId) {
  return Number(characterId) & 0xFFFF;
}

/**
 * 当前 unix 秒。
 * @returns {number}
 */
function unixNow() {
  return server.unix;
}

/**
 * 写 GBK 定长字符串（超长截断、保留 \0、不足补 0），等同 writer().fixedStr(s, width)。
 * @param {PacketWriter} w 写入器
 * @param {string} s 字符串
 * @param {number} width 字节宽度
 * @returns {PacketWriter}
 */
function gbkFixed(w, s, width) {
  return w.fixedStr(s || '', width, 'GBK');
}

/**
 * 写 ASCII 定长字符串（网关频道名、IP 等）。
 * @param {PacketWriter} w 写入器
 * @param {string} s 字符串
 * @param {number} width 字节宽度
 * @returns {PacketWriter}
 */
function asciiFixed(w, s, width) {
  return w.fixedStr(s || '', width, 'ASCII');
}

/**
 * 有符号字节转无符号（Java byte[] 在 JS 中为 -128..127）。
 * @param {number} b
 * @returns {number} 0..255
 */
function u8(b) {
  return b & 0xFF;
}

/**
 * 频道下行混淆 rotl8(b ^ 0xB5, 2)，返回新的 JS 数字数组。
 * @param {BytesLike} data 明文
 * @returns {number[]}
 */
function obfuscate(data) {
  const src = data && typeof data.toBytes === 'function' ? data.toBytes() : data;
  const out = new Array(src.length);
  for (let i = 0; i < src.length; i++) {
    const x = (src[i] ^ 0xB5) & 0xFF;
    out[i] = ((x << 2) | (x >>> 6)) & 0xFF;
  }
  return out;
}

/**
 * 组一个「zlib 压缩体」的频道下行帧（C# SendCharacList 格式）：7 字节头 + zlib(混淆(明文))，zlib 头固定 78 9C，
 * 尾部不补 0。用于 0:2 选角列表 / 当前角色外观；用 s.raw(frame) 或 RemoteSession.raw(frame) 发送。
 * @param {number} cls 帧类型（一般 0）
 * @param {number} id 协议号
 * @param {BytesLike} plain 明文载荷
 * @returns {Bytes} 完整帧
 */
function zlibFrame(cls, id, plain) {
  const z = util.zlib(obfuscate(plain));
  // Java Deflater(9) 产生 78 DA；C# 固定 78 9C（两者都是合法 zlib 头），与 C# 保持一致
  if (z.length >= 2) z[1] = -100; // 0x9C
  const total = 7 + z.length;
  return writer().u8(cls).u16(id).u32(total).bytes(z).toBytes();
}

/**
 * 读 u32 长度 + GBK 字符串（客户端名字等），长度超过 max 时返回 null。
 * @param {PacketReader} pkt 读取器
 * @param {number} max 最大字节数
 * @returns {string|null}
 */
function readLenStr(pkt, max) {
  const n = pkt.u32();
  if (n > max || n > pkt.remaining()) return null;
  const b = pkt.bytes(n);
  let len = b.length;
  while (len > 0 && b[len - 1] === 0) len--;
  const arr = [];
  for (let i = 0; i < len; i++) arr.push(b[i]);
  return util.fromGbk(arr);
}

/**
 * 生成 n 字节随机十六进制串（GM 令牌等）。
 * @param {number} nBytes 字节数
 * @returns {string} 长度 2n 的小写十六进制
 */
function randomHex(nBytes) {
  let s = '';
  for (let i = 0; i < nBytes; i++) s += (util.random(0, 255) | 0).toString(16).padStart(2, '0');
  return s;
}

/**
 * 会话是否处于副本中（由副本协议脚本设置 s.data.inDungeon = true，回城时清除）。
 * 虚弱同步 0:33 / 0:4 只在城镇下发（问题 #1）。
 * @param {Session} s
 * @returns {boolean}
 */
function inDungeon(s) {
  return !!(s && s.data && s.data.inDungeon);
}


const _A5_KEY = util.utf8('0214799992158780');
const _A12_KEY = util.utf8('7:;:78675;51;385');
const _A12_KEY7 = util.utf8('7:;:78675;51;385');

/**
 * Re-encrypt bytes that FrameDecoders$Channel decrypted with the A5 key (0214799992158780)
 * and decrypt with the A12 client key (7:;:78675;51;385).
 * Returns a fresh reader over the plaintext bytes.
 */
function a12DecryptBytes(pkt, key) {
  const raw = (pkt && typeof pkt.bytes === 'function')
    ? pkt.bytes(pkt.remaining())
    : pkt;
  if (!raw || raw.length === 0) return [];
  if (raw.length % 16 !== 0) return raw;
  const wire = util.aesEncrypt(raw, _A5_KEY);
  return util.aesDecrypt(wire, key || _A12_KEY);
}
function a12Decrypt(pkt, key) {
  return reader(a12DecryptBytes(pkt, key));
}

module.exports = {
  C2S, S2C, BRIDGE, FRAME, JOB_NAMES, GRADE_SEEDS, NO_SLOT,
  actorId, unixNow, gbkFixed, asciiFixed, u8, obfuscate, zlibFrame, readLenStr, randomHex, inDungeon, a12DecryptBytes, a12Decrypt, _A5_KEY, _A12_KEY, _A12_KEY7,
};
