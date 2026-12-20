// @kind library
// @name charlist
// @title 角色列表
// @category 公共库
// @desc 0:2 角色列表（C# SendCharacList）：mode 2 选角界面列表、mode 0 当前角色外观（也用于同城玩家）。载荷 zlib(混淆) 组帧，外观取穿戴栏（space 3）装备。

'use strict';

const P = require('proto');

/**
 * 账号下的角色（按 displayOrder、slot、id 排序，与 SELECT/DELETE 的下标一致）。
 * @param {number} accountId
 * @returns {CharacterRow[]}
 */
function ordered(accountId) {
  return db.characters(accountId);
}

function wornOf(characterId, current) {
  const rows = current ? current.items.where(3) : db.items(characterId, 3);
  return rows.filter(r => r.slot < 23 && r.itemId > 0);
}

/**
 * 写一条角色记录（C# SendCharacList 循环体，地址见 C# 注释 0x427A7F..0x428288）。
 * @param {PacketWriter} w
 * @param {number} mode 0 / 2
 * @param {number} index 列表下标（mode 2 写下标，mode 0 写 actorId）
 * @param {Row} c 角色主表行（db.characters 行或 s.ch）
 * @param {Array<ItemRow>} worn 穿戴栏物品
 */
function writeRecord(w, mode, index, c, worn) {
  w.u16(mode === 0 ? P.actorId(c.id) : index);
  w.lenStr(c.name || ('Char' + c.id));
  if (mode === 2) w.u8(0); // 改名标志（不是槽位号）
  w.u8(c.job).u8(((c.growType || 0) | ((c.awakening || 0) << 4)) & 0xFF).u8(c.level).u8(c.pvpGrade || 0);
  if (mode === 0) w.u8(0);
  w.u8(0);
  const n = Math.min(23, worn.length);
  w.u8(n);
  for (let i = 0; i < n; i++) {
    const e = worn[i];
    w.u8(e.slot).u32(e.itemId).u8(((e.upgrade || 0) & 0x7F) << 1).u32(0).u32(0);
  }
  w.u8(0).u32(c.id).u8(c.expertJob || 0);
  if (mode !== 2) w.u32(0).u8(0);
  w.u8(0).u32(0).u8(0); // 公会标志、公会 id、PVP 标志
  if (mode === 0) {
    w.u32(0).u8(0).u32(0).u8(0).u8(0).u8(0).u8(0).u32(0).u8(0).u16(0).u8(1)
      .u32(0).u32(0).u32(0).u8(0).u16(0).u8(0).u16(0).u8(0).u16(0);
  } else if (mode === 2) {
    w.u8(0).u32(0);
  }
}

/**
 * 构造角色列表明文载荷：u8 mode + u16 数量 + 记录。
 * @param {Session} s
 * @param {number} mode 2 = 选角列表；0 = 只含当前角色（外观）
 * @returns {PacketWriter}
 */
function build(s, mode) {
  const w = writer().u8(mode);
  if (mode === 0) {
    w.u16(1);
    writeRecord(w, 0, 0, s.ch, wornOf(s.ch.id, s.ch));
    return w;
  }
  const list = ordered(s.accountId);
  w.u16(list.length);
  list.forEach((c, i) => writeRecord(w, 2, i, c, wornOf(c.id, null)));
  return w;
}

/**
 * 组好的 0:2 zlib 帧（可通过 RemoteSession.raw 推给同城玩家）。
 * @param {Session} s
 * @param {number} mode
 * @returns {Bytes}
 */
function frame(s, mode) {
  return P.zlibFrame(0, P.S2C.USERINFO, build(s, mode));
}

/**
 * 发送角色列表（cls=0 id=2，zlib）。
 * @param {Session} s
 * @param {number} [mode=2] 2 = 选角界面全部角色；0 = 当前角色外观（选角进城、转职、换装后）
 */
function send(s, mode) {
  const m = mode === undefined ? 2 : mode;
  if (m === 0 && !s.ch) return;
  s.raw(frame(s, m));
}

module.exports = { ordered, writeRecord, build, frame, send };
