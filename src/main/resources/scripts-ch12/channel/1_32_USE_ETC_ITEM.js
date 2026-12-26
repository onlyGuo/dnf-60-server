// @kind protocol
// @scope channel
// @cls 1
// @id 32
// @name USE_ETC_ITEM
// @title 使用 SP/经验/属性书
// @category 物品
// @desc 2011 国服 A12 DNF.exe 1:32（sub_42A640，A12 名 INCREASE_STATUS）。请求：u16 主背包槽位（兼容 2 或 16 字节载荷）。支持 SP 书（1031/1038/80003）、全系列经验书（1034~1037/1231/1232）、属性石（1039~1046）、遗忘河洗点水（3/28/109/161/162/916/960/963/2681631/2681916）、公会经验书（1200~1202）、决斗经验书（1121~1123）、TP 书（1204/1205/1206/1253）及复活币补充道具（42/7180/7181）。成功回 1:32（12 字节）：u8 1 + u16 槽位 + u8 效果类型 + u32 实际生效值 + u16 升级奖励 SP + u16 奖励 TP；随后按类型推送 0:37/0:2/0:19/0:21/0:14 同步。

/**
 * itemId → [效果类型, 数值]（对照 DNF.exe sub_42A640 各分支）：
 *  0  = SP 技能书（客户端本地 +amount SP）
 *  1  = 经验书（客户端本地 +amount EXP、+bonusSp SP；随后必须下发 0:37 同步新等级并触发升级表现）
 *  2  = HP 最大值×10，3 = MP 最大值×10
 *  4  = 力量×10，5 = 体力×10，6 = 智力×10，7 = 精神×10
 *  8  = 移动速度×10，9 = 全属性抗性×10
 *  10 = 遗忘河技能初始化（重置已学技能并返还全部已用 SP，随后下发 0:19）
 *  11 = 公会经验书
 *  13/21 = 复活币补充（7180/7181 为 13，42 为 21，随后下发 0:14 槽位 1）
 *  16 = TP 特性技能书（客户端本地 +amount TP）
 *  18 = 决斗经验书（0x12）
 *  19 = TP 初始化书（0x13）
 */
const EFFECTS = {
  // SP 技能书
  1031: [0, 5], 80003: [0, 5], 1038: [0, 20],
  // 经验书（100 ~ 10,000,000）
  1034: [1, 100], 1035: [1, 1000], 1036: [1, 10000], 1037: [1, 100000],
  1231: [1, 1000000], 1232: [1, 10000000],
  // 永久属性石
  1043: [2, 250], 1044: [3, 250],
  1039: [4, 50], 1041: [5, 50], 1040: [6, 50], 1042: [7, 50],
  1045: [8, 10], 1046: [9, 10],
  // 遗忘河技能重置
  3: [10, 0], 28: [10, 0], 109: [10, 0], 161: [10, 0], 162: [10, 0],
  916: [10, 0], 960: [10, 0], 963: [10, 0], 2681631: [10, 0], 2681916: [10, 0],
  // 公会经验书
  1200: [11, 500], 1201: [11, 1000], 1202: [11, 2000],
  // 复活币补充
  42: [21, 1], 7180: [13, 1], 7181: [13, 5],
  // TP 技能书与初始化书
  1204: [16, 1], 1205: [16, 5],
  1206: [19, 0], 1253: [19, 0],
  // 决斗经验书
  1121: [18, 1000], 1122: [18, 10000], 1123: [18, 100000],
};

function stepSpCost(ch, def, lv) {
  if (!def) return 0;
  if (typeof def.purchaseCosts !== 'undefined') return def.spCostAt(ch.growType, lv);
  if (typeof pvf.text === 'function' && def.path) {
    const raw = String(pvf.text(def.path) || '').replace(/\/\/[^\r\n]*/g, '');
    const mc = raw.match(/\[purchase cost\]([^\[]*)/i);
    if (mc) {
      const nums = (mc[1].match(/-?\d+/g) || []).map(Number).filter(n => n >= 0);
      if (nums.length > 1) {
        const base = nums[Math.min(lv, nums.length - 1)];
        const fit = ch.growType >= 0 && ch.growType < def.growTypeFitness.length ? def.growTypeFitness[ch.growType] : 0;
        const g = fit >= 0 && fit < 100 ? fit : 0;
        return base > 0 ? Math.max(0, Math.floor(base * (100 - g) / 100)) : def.consumeSp;
      }
    }
  }
  return def.spCost(ch.growType);
}

function resetAllSkills(ch) {
  const skills = require('skills');
  const free = new Map();
  for (const d of pvf.jobs.initialSkills(ch.job)) {
    if (d.level > 0 && d.skillId >= 0 && d.skillId <= 255) {
      free.set(d.skillId, Math.max(free.get(d.skillId) || 0, Math.min(255, d.level)));
    }
  }
  free.set(skills.BACKSTEP, Math.max(free.get(skills.BACKSTEP) || 0, 1));
  if (ch.growType > 0) {
    for (const g of Array.from(pvf.jobs.growTypeSkills(ch.job, ch.growType))) {
      if (g.level > 0 && g.skillId >= 0 && g.skillId <= 255) {
        free.set(g.skillId, Math.max(free.get(g.skillId) || 0, Math.min(255, g.level)));
      }
    }
  }
  let refund = 0;
  const current = Array.from(ch.skills.where(skills.TREE));
  for (const r of current) {
    const baseLv = free.get(r.skillId) || 0;
    const def = pvf.jobs.skill(ch.job, r.skillId);
    for (let lv = baseLv; lv < r.level; lv++) refund += stepSpCost(ch, def, lv);
    ch.skills.remove(skills.TREE, r.skillId);
  }
  skills.grantDefaultSkills(ch);
  if (ch.growType > 0) {
    skills.grant(ch, Array.from(pvf.jobs.growTypeSkills(ch.job, ch.growType)));
  }
  const earnedSp = require('exp').spAtExp(Math.max(0, Number(ch.exp) || 0))
    + Number(ch.kv.get('spBookBonus', 0));
  ch.sp = Math.max(0, Math.min(65535, Math.max(Number(ch.sp || 0) + refund, earnedSp)));
}

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const P = require('proto');
  const inv = require('inventory');
  if (!s.ch || pkt.length() < 2) return;
  const slot = pkt.u16();
  if (!((slot >= 3 && slot <= 8) || (slot >= 41 && slot <= 168))) {
    s.reply(P.C2S.USE_ETC_ITEM, writer().u8(0).u8(19));
    return;
  }
  const row = inv.liveRow(s, inv.SPACE.BAG, slot);
  const eff = row && row.count > 0 ? EFFECTS[row.itemId] : null;
  if (!eff) {
    s.reply(P.C2S.USE_ETC_ITEM, writer().u8(0).u8(19));
    return;
  }
  const ch = s.ch;
  const def = inv.itemDef(row.itemId);
  const minLv = def && Number(def.minLevel) > 1 ? Number(def.minLevel) : 1;
  if (Number(ch.level || 1) < minLv) {
    s.reply(P.C2S.USE_ETC_ITEM, writer().u8(0).u8(0x40));
    return;
  }
  const [type, amount] = eff;
  const unlimited = !!(def && def.stackableType === '[unlimited etc]');
  if (!unlimited) {
    if (row.count > 1) row.count = row.count - 1;
    else ch.items.remove(inv.SPACE.BAG, slot);
  }

  let wireAmount = amount;
  let bonusSp = 0;
  let ups = 0;
  let coinRow = null;

  if (type === 0) {
    ch.sp = Math.min(65535, Number(ch.sp || 0) + amount);
    ch.kv.set('spBookBonus', Number(ch.kv.get('spBookBonus', 0)) + amount);
  } else if (type === 1) {
    const maxLv = pvf.jobs.maxLevel();
    const curLv = Math.max(1, Math.min(maxLv, Number(ch.level) || 1));
    const beforeExp = Math.max(Number(pvf.jobs.expForLevel(curLv)), Number(ch.exp) || 0);
    const beforeSp = Number(ch.sp || 0);
    ups = require('exp').addExp(s, amount, { silent: true });
    wireAmount = Math.max(0, Number(ch.exp || 0) - beforeExp);
    bonusSp = Math.max(0, Math.min(65535, Number(ch.sp || 0) - beforeSp));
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
  } else if (type === 10) {
    resetAllSkills(ch);
  } else if (type === 11) {
    ch.kv.set('guildExp', Number(ch.kv.get('guildExp', 0)) + amount);
  } else if (type === 13 || type === 21) {
    inv.ensureCoins(ch);
    const cr = ch.items.get(inv.SPACE.BAG, inv.SLOTS.COIN);
    if (cr && cr.itemId === inv.COIN_ITEM) {
      cr.count = Math.min(inv.LIMIT.COUNT, Number(cr.count || 0) + amount);
      coinRow = cr;
    }
  } else if (type === 16) {
    ch.kv.set('tp', Number(ch.kv.get('tp', 0)) + amount);
  } else if (type === 18) {
    ch.kv.set('pvpExp', Number(ch.kv.get('pvpExp', 0)) + amount);
  }

  // 必须先回 1:32（客户端 sub_42A640 会在本地经验/SP 上累加 wireAmount 与 bonusSp），再发 0:37 权威同步等级与升级动画
  s.reply(P.C2S.USE_ETC_ITEM, writer().u8(1).u16(slot).u8(type).u32(wireAmount).u16(bonusSp).u16(0));

  if (type === 1) {
    const exp = require('exp');
    exp.sendExpUp(s);
    if (ups > 0) {
      exp.afterLevelUp(s);
      require('charlist').send(s, 0);
    } else if (bonusSp > 0) {
      require('skills').sendSkillList(s);
    }
  } else if (type >= 2 && type <= 9) {
    require('charstats').send(s);
  } else if (type === 10) {
    require('skills').sendSkillList(s);
  } else if (coinRow) {
    inv.sendDelta(s, [coinRow]);
  }
}
