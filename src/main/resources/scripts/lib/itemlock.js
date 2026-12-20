// @kind library
// @name itemlock
// @title 物品锁
// @category 公共库
// @desc 286/287/288 物品上锁/解锁/取消解锁（C# HandleItemLockCommand）：锁定状态存 character_items.locked（随物品移动），锁定物品不能出售、丢弃、分解、强化、邮寄、摆摊。C# 解锁立即生效（A12 有 72 小时等待期，未采用）。

'use strict';

const P = require('proto');

/**
 * 处理锁命令。
 * @param {Session} s
 * @param {PacketReader} pkt u8 空间 + u16 槽位
 * @param {number} action 0 上锁 / 1 解锁 / 2 取消解锁
 */
function handle(s, pkt, action) {
  const inv = require('inventory');
  const id = 286 + action;
  const fail = (err) => {
    const w = writer().u8(0).u8(err);
    if (action === 1) w.u32(0);
    s.reply(id, w);
  };
  if (!s.ch || P.inDungeon(s)) return fail(19);
  const wire = pkt.u8();
  const slot = pkt.u16();
  const space = inv.wireToSpace(wire);
  if (space < 0) return fail(19);
  const row = inv.liveRow(s, space, slot);
  if (!row) return fail(21);
  row.locked = action === 1 ? 0 : 1;
  const w = writer().u8(1).u8(wire).u16(slot);
  if (action === 1) w.u32(0);
  s.reply(id, w);
  inv.sendLockList(s);
  log.info('物品锁', ['上锁', '解锁', '取消解锁'][action], wire + ':' + slot, row.itemId);
}

module.exports = { handle };
