// @kind library
// @name settings
// @title 游戏设置与键位
// @category 公共库
// @desc 0:187 游戏设置下发（C# SendGameOptions）、210 设置保存、211/235 键位保存（存 s.account.settings.gameOptions / keyBindings，账号级持久化）。

'use strict';

const P = require('proto');

/** C# DefaultGameSettings84（AccountAndOptionHandlers.cs）。A12 的默认值第 56..71 字节不同，以 C# 为准。 */
const DEFAULT_OPTIONS = [
  0x01, 0, 0, 0, 0, 0, 0, 0, 0x01, 0, 0, 0, 0x03, 0, 0, 0,
  0x64, 0, 0, 0, 0x64, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x01, 0, 0, 0,
  0x01, 0, 0, 0, 0x01, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0,
];

/** 游戏设置固定长度。 */
const OPTIONS_LEN = 84;
/** 键位最大长度（DNF_test.exe 235 号为 92 字节；A12 211 号为 154 字节）。 */
const KEYS_MAX = 512;

/**
 * 发送 0:187 游戏设置（C# SendGameOptions）：u32 84 + 84 字节设置 + u32 键位长度 + 键位。
 * 账号从未保存过设置和键位时不发（C#）。A12 会发默认 132 字节键位表，但那是 A12 的 154 字节格式，与 DNF_test.exe 的 92 字节不兼容，因此不发。
 * @param {Session} s
 * @returns {boolean} 是否发送
 */
function sendGameOptions(s) {
  const st = s.account && s.account.settings;
  if (!st) return false;
  const opt = st.gameOptions;
  const keys = st.keyBindings;
  if (!opt && !keys) return false;
  const w = writer().u32(OPTIONS_LEN).bytes(opt && opt.length === OPTIONS_LEN ? opt : DEFAULT_OPTIONS);
  if (keys && keys.length > 0) w.u32(keys.length).bytes(keys);
  else w.u32(0);
  s.notify(P.S2C.GAME_OPTION, w);
  return true;
}

/**
 * 保存游戏设置（协议 210）：载荷 u32 84 + 84 字节。
 * @param {Session} s
 * @param {PacketReader} pkt
 * @returns {boolean}
 */
function saveOptions(s, pkt) {
  if (!s.account || pkt.length() < 88) return false;
  if (pkt.u32() !== OPTIONS_LEN) return false;
  s.account.settings.gameOptions = pkt.bytes(OPTIONS_LEN);
  return true;
}

/**
 * 保存键位（协议 211 / 235）：载荷 u32 长度 + 键位字节（1..512）。
 * @param {Session} s
 * @param {PacketReader} pkt
 * @returns {boolean}
 */
function saveKeys(s, pkt) {
  if (!s.account || pkt.length() < 4) return false;
  const n = pkt.u32();
  if (n === 0 || n > KEYS_MAX || pkt.remaining() < n) return false;
  s.account.settings.keyBindings = pkt.bytes(n);
  return true;
}

module.exports = { DEFAULT_OPTIONS, OPTIONS_LEN, KEYS_MAX, sendGameOptions, saveOptions, saveKeys };
