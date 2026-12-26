// @kind protocol
// @scope channel
// @cls 1
// @id 32
// @name USE_ETC_ITEM
// @title 使用 SP/经验/属性书
// @category 物品
// @desc DNF_test.exe 的 32 号（A12 名 INCREASE_STATUS）。请求：u16 主背包槽位。按 C# HandleUseEtcItem 物品表生效并扣 1 个：SP 书加 SP、经验书加经验（升级补 SP）、属性石永久加成（四维写入 bonus*，HP/MP/移速/抗性写入 ch.kv 'stoneBonus'，属性块 charstats 自动叠加）。回 1:32：u8 1 + u16 槽位 + u8 效果类型 + u32 数值 + u16 升级奖励 SP；不支持的物品 {0, 1}。

/** itemId → [效果类型, 数值]（C#：0 SP、1 经验、2 HP×10、3 MP×10、4 力量×10、5 体力×10、6 智力×10、7 精神×10、8 移速×10、9 全属性抗性×10、11 公会经验）。 */
const EFFECTS = {
  1031: [0, 5], 80003: [0, 5], 1038: [0, 20],
  1034: [1, 100], 1035: [1, 1000], 1036: [1, 10000], 1037: [1, 100000],
  1043: [2, 250], 1044: [3, 250], 1039: [4, 50], 1041: [5, 50], 1040: [6, 50], 1042: [7, 50],
  1045: [8, 10], 1046: [9, 10], 1200: [11, 500],
};

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const P = require('proto');
  const inv = require('inventory');
  if (!s.ch || pkt.length() < 2) return;
  const slot = pkt.u16();
  const row = s.ch.items.get(inv.SPACE.BAG, slot);
  const eff = row && row.count > 0 ? EFFECTS[row.itemId] : null;
  if (!eff) {
    s.reply(P.C2S.USE_ETC_ITEM, writer().u8(0).u8(1));
    return;
  }
  const [type, amount] = eff;
  if (row.count > 1) row.count = row.count - 1;
  else s.ch.items.remove(inv.SPACE.BAG, slot);
  const ch = s.ch;
  let bonusSp = 0, ups = 0;
  if (type === 0) {
    ch.sp = ch.sp + amount;
  } else if (type === 1) {
    const before = ch.sp;
    ups = require('exp').addExp(s, amount, { silent: true });
    bonusSp = Math.max(0, Math.min(65535, ch.sp - before));
  } else if (type >= 4 && type <= 7) {
    const field = ['bonusStr', 'bonusVit', 'bonusInt', 'bonusSpr'][type - 4];
    ch[field] = Number(ch[field] || 0) + amount / 10;
  } else if (type === 2 || type === 3 || type === 8 || type === 9) {
    const b = ch.kv.get('stoneBonus', {}) || {};
    if (type === 2) b.hpMax = (b.hpMax || 0) + amount;
    if (type === 3) b.mpMax = (b.mpMax || 0) + amount;
    if (type === 8) b.moveSpeed = (b.moveSpeed || 0) + amount;
    if (type === 9) for (const k of ['fireRes', 'waterRes', 'darkRes', 'lightRes']) b[k] = (b[k] || 0) + amount;
    ch.kv.set('stoneBonus', b);
  } else if (type === 11) {
    ch.kv.set('guildExp', Number(ch.kv.get('guildExp', 0)) + amount);
  }
  s.reply(P.C2S.USE_ETC_ITEM, writer().u8(1).u16(slot).u8(type).u32(amount).u16(bonusSp).u16(0));
  if (ups > 0) require('quests').sendQuestList(s);
}
