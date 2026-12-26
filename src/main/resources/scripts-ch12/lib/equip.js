// @kind library
// @name equip
// @title 穿戴与外观刷新
// @category 公共库
// @desc 穿戴规则（A12 ReadEquipmentRule + ReadEquipmentMove：栏位、职业、等级）与穿戴变化后的刷新（C# HandleMoveItem：0:2 mode 0 外观 + 0:2 mode 1 属性 + 城镇 0:33），并把新外观推给同频道城镇玩家（A12 refreshTownPresence）。

'use strict';

const P = require('proto');

/** 霸王之契约的会员类型（etc/premiumlist.etc `[type] 22`）。 */
const MONARCH_PREMIUM_KIND = 22;
/** 霸王之契约允许的额外穿戴等级（`[over equipinfo]` 对五个装备分组均为 5）。 */
const MONARCH_EQUIP_LEVEL_ALLOWANCE = 5;

/**
 * 账号当前有效的霸王之契约等级宽限（0 表示无有效契约）。
 * 契约状态存于 account_kv 'premiums'（{ "<kind>": 到期 Unix 秒 }），与商城契约购买共用同一份数据。
 * @param {Object} account 会话账号（s.account）
 * @returns {number}
 */
function monarchLevelAllowance(account) {
  if (!account || !account.kv) return 0;
  const all = account.kv.get('premiums', null) || {};
  const expires = Number(all[String(MONARCH_PREMIUM_KIND)] || 0) || 0;
  return expires > server.unix ? MONARCH_EQUIP_LEVEL_ALLOWANCE : 0;
}

/**
 * 装备能否穿到 equipSlot（A12 MOVE_ITEMSPACE 校验）：是装备、wearSlot 等于目标栏位、职业可用、等级满足 [minimum level]。
 * 时装（wearSlot 0..8）按 C# 放在主背包，也允许从主背包穿戴（A12 时装来自 space 1）。
 * 霸王之契约有效期内，可穿戴比自身等级高 [over equipinfo] 指定级数（默认 5）的装备与装扮。
 * @param {Character} ch
 * @param {number} itemId
 * @param {number} equipSlot 穿戴栏位 0..22
 * @param {number} [allowance=0] 契约提供的额外可穿戴等级
 * @returns {number} 0 可以；否则失败原因（1 非装备/栏位不符、2 职业、3 等级）
 */
function wearError(ch, itemId, equipSlot, allowance) {
  const d = pvf.items.get(itemId);
  if (!d || !d.isEquipment() || d.wearSlot !== equipSlot) return 1;
  if (!d.usableBy(ch.job)) return 2;
  if (Number(ch.level) + Number(allowance || 0) < Number(d.minLevel || 1)) return 3;
  return 0;
}

/**
 * 把本角色外观（0:2 mode 0 zlib 帧）推给同频道、在城镇中的其他玩家（A12 refreshTownPresence(true)；
 * 城镇存在表由 town 库维护，town.join 时已与全频道玩家互换外观，因此这里也发给全频道）。
 * @param {Session} s
 * @returns {number} 推送人数
 */
function broadcastLook(s) {
  const town = require('town');
  if (!s.ch || !town.presenceOf(s.id)) return 0;
  const frame = require('charlist').frame(s, 0);
  let n = 0;
  for (const peer of server.sessions()) {
    if (peer.id === s.id || peer.closed) continue;
    const p = town.presenceOf(peer.id);
    if (p && p.c === s.channelId) { peer.raw(frame); n++; }
  }
  return n;
}

/**
 * 穿戴变化后的刷新（C# HandleMoveItem 尾部：SendCharacList mode 0 → SendCharacStats → 城镇中 SendStaminaSync），再广播外观。
 * @param {Session} s
 */
function refresh(s) {
  if (!s.ch) return;
  require('charlist').send(s, 0);
  require('charstats').send(s);
  if (!P.inDungeon(s)) require('fatigue').sendStamina(s);
  broadcastLook(s);
}

module.exports = { wearError, monarchLevelAllowance, broadcastLook, refresh };
