// @kind library
// @name altar
// @title 无限祭坛
// @category 副本
// @desc 无限祭坛（A12 handlers/altar.cpp 的协议外壳）：277 BLOOD_ROUND_UI_PREPARE_FINISH 回合准备完成 → 0:229 {u8 回合, u32 倒计时}；274 DIE_BLOOD_MONSTER 批量上报普通血怪死亡（u8 数量 + N×u16 uid）只做计数。A12 的刷怪波次（0:224，etc/bloodclearreward.etc）与结算（0:222/0:223）尚未移植。

'use strict';

/** 回合开始倒计时（毫秒）。A12 AltarWaveState::Countdown 由波次表决定，这里取固定值（未确认）。 */
const ROUND_COUNTDOWN_MS = 5000;

/**
 * 277：A12 要求载荷全 0，组队时只有队长有效。发 0:229 {u8 回合号（房间 y×5+1，A12）, u32 倒计时}。
 * @param {Session} s
 * @param {PacketReader} pkt
 */
function prepareFinish(s, pkt) {
  const dungeon = require('dungeon');
  const d = dungeon.state(s);
  if (!dungeon.active(s) || !d.altar || d.leaderSid) return;
  const raw = pkt.raw();
  for (let i = 0; i < raw.length; i++) if (raw[i] !== 0) return;
  d.altarRound = (d.altarRound || 0) + 1;
  const y = d.inst ? d.inst.currentY : 0;
  dungeon.sendToRun(s, dungeon.N.ALTAR_COUNTDOWN, writer().u8((y & 0xFF) * 5 + 1).u32(ROUND_COUNTDOWN_MS));
}

/**
 * 274：u8 数量 n + n×u16 uid（A12 Handle_ALTAR 的批量死亡分支，载荷必须恰好 1+2n 字节加 AES 补零）。只累计击杀数，不回包。
 * @param {Session} s
 * @param {PacketReader} pkt
 */
function bloodKills(s, pkt) {
  const dungeon = require('dungeon');
  const d = dungeon.state(s);
  if (!dungeon.active(s) || !d.altar) return;
  const count = pkt.u8();
  if (1 + count * 2 > pkt.length()) return;
  for (let i = 0; i < count; i++) pkt.u16();
  d.altarKills = (d.altarKills || 0) + count;
  log.info('祭坛血怪死亡', count, '累计', d.altarKills);
}

module.exports = { ROUND_COUNTDOWN_MS, prepareFinish, bloodKills };
