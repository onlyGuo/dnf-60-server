// @kind library
// @name settings
// @title 游戏设置与键位 (A12)
// @category 公共库

'use strict';

const P = require('proto');

// Act15 / ch12 客户端（0x014515b0）游戏设置结构：48 字节 = 24 × int16 LE
// [0]SHADOW=1 [1]ZOOM=0 [2]LATENCY=1 [3]EFFECT=3 [4]SOUND=100 [5]MUSIC=100
// [6..10]DENY/AUTOCHANGE=0 [11]SHOW_LEVEL=1 [12]DUNGEON_PROC=1 [13]CUTSCENE=1
// [14]EXT_SKILL=0 [15]AMPLIFY=2 [16]RSV=0 [17]SHOW_ALL_QUEST=1 [18..23]=0
const DEFAULT_OPTIONS = [
  0x01,0x00, 0x00,0x00, 0x01,0x00, 0x03,0x00, 0x64,0x00, 0x64,0x00,
  0x00,0x00, 0x00,0x00, 0x00,0x00, 0x00,0x00, 0x00,0x00, 0x01,0x00,
  0x01,0x00, 0x01,0x00, 0x00,0x00, 0x02,0x00, 0x00,0x00, 0x01,0x00,
  0x00,0x00, 0x00,0x00, 0x00,0x00, 0x00,0x00, 0x00,0x00, 0x00,0x00,
];

const DEFAULT_KEYMAP = [
  0x0002,0x0000,0x0003,0x0001,0x004E,0x0039,0x0050,0x000D,
  0x004C,0x0043,0x0041,0x003F,0x0045,0x0047,0x004B,0x004A,
  0x0044,0x004F,0x0048,0x004D,0x0037,0x0049,0x003A,0x003C,
  0x003D,0x003E,0x0051,0x0052,0x0053,0x0054,0x0055,0x0056,
  0x002E,0x002F,0x0030,0x0031,0x0032,0x0033,0x0004,0x001F,
  0x003B,0x0057,0x0086,0x006C,0x0034,0x0035,0x0036,0x002D,
  0x001A,0x0046,0x0068,0x0069,0x0042,0x001B,0x006A,0x0086,
  0x0086,0x0086,0x0038,0x0086,0x0086,0x0016,0x0040,0x0086,
  0x0086,0x0086,
];

const OPTIONS_LEN = 48;
const KEYS_MIN_LEN = 132; // ch12 客户端为 160 字节（80×u16），旧 A5 客户端为 92/100 字节
const KEYS_MAX = 512;

function sendGameOptions(s) {
  const st = (s.account && s.account.settings) || {};
  const opt = st.gameOptions;
  const keys = st.keyBindings;
  const hasCh12Opt = !!(opt && opt.length === OPTIONS_LEN);
  // 键位回放不再依赖游戏选项是否已保存：A12 客户端只上传键位（1:235 SAVE_GAME_OPTION_2_CN）
  // 而不上传 0:210 选项时，之前 hasCh12Opt 为 false 会连带丢弃已保存的键位，导致重登后键位丢失。
  const hasCh12Keys = !!(keys && keys.length >= KEYS_MIN_LEN && keys.length <= KEYS_MAX && keys.length % 2 === 0);
  const w = writer().u32(OPTIONS_LEN).bytes(hasCh12Opt ? opt : DEFAULT_OPTIONS);
  if (hasCh12Keys) {
    w.u32(keys.length).bytes(keys);
  } else {
    w.u32(0);
  }
  w.u32(0).u32(0);
  s.notify(P.S2C.GAME_OPTION, w);
  log.info('A12 GAME_OPTION sent (opt=' + (hasCh12Opt ? 'saved' : 'default') + ', len=' + OPTIONS_LEN + ', keys=' + (hasCh12Keys ? keys.length : 0) + ')');
  return true;
}

/** 注意：调用方（1_210 / 1_211 / 1_235）已完成 a12Decrypt，此处不再重复解密。 */
function saveOptions(s, pkt) {
  if (!s.account || !pkt || pkt.remaining() < 4 + OPTIONS_LEN) return false;
  const len = pkt.u32();
  if (len !== OPTIONS_LEN || pkt.remaining() < len) return false;
  s.account.settings.gameOptions = pkt.bytes(OPTIONS_LEN);
  return true;
}

/** 注意：调用方已完成 a12Decrypt，此处不再重复解密。 */
function saveKeys(s, pkt) {
  if (!s.account || !pkt || pkt.remaining() < 4) return false;
  const n = pkt.u32();
  if (n === 0 || n > KEYS_MAX || pkt.remaining() < n) return false;
  s.account.settings.keyBindings = pkt.bytes(n);
  return true;
}

module.exports = { DEFAULT_OPTIONS, OPTIONS_LEN, KEYS_MAX, sendGameOptions, saveOptions, saveKeys };
