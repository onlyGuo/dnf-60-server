// @kind library
// @name drops
// @title 副本掉落与拾取
// @category 副本
// @desc 击杀掉落（pvf.monsters.rollDrops，任务道具与任务 [monster reward item] 直接进背包）、地面掉落表（s.data.dg.drops，换房清空）、46 拾取（C# HandlePickupItem：0:39 + 尾部补 4 字节 + 0:14 + 1:46）、50 副本内丢弃（C# HandleDropItemInDungeon）。

'use strict';

const P = require('proto');

/** 金币掉落的物品编号（0；C# 兼容 1199）。 */
function isGoldItem(itemId) {
  return itemId === 0 || itemId === 1199;
}

/** 下一个掉落物对象编号（会话级，从 1000 起，C# NextDropObjId）。 */
function nextDropObj(s) {
  let n = s.data.nextDropObj || require('dungeon').DROP_OBJ_START;
  if (n > 0xFFF0) n = require('dungeon').DROP_OBJ_START;
  s.data.nextDropObj = n + 1;
  return n;
}

/**
 * 写一条 0:38 掉落记录：u16 objId + u32 物品（0 金币）+ u32 数量/金额 + u16 耐久 + u8 增幅类型 0 + u16 增幅值 0 + u16 拾取者 0xFFFF（无归属）。
 * @param {PacketWriter} w
 * @param {{obj:number,itemId:number,count:number,durability:number}} g
 */
function writeDrop(w, g) {
  // 2011 CN A12 0:38 (0x00445D61): u16 obj, u32 item, u32 count, u16 dur, u8 ampT, u16 ampV, u32 period(0), u16 owner
  w.u16(g.obj).u32(g.itemId).u32(g.count).u16(g.durability || 0).u8(0).u16(0).u32(0).u16(0xFFFF);
}

/**
 * 某只怪物的掉落（C# HandleDieMonster 第 2 步）：pvf.monsters.rollDrops 结果中任务道具直接放进背包，其余登记为地面掉落；
 * 进行中任务的 [monster reward item]（怪物/副本/难度匹配，未超过最多持有数，按概率）直接放进背包。
 * @param {Session} s
 * @param {DungeonMonster} m
 * @returns {{ground:Array<Object>, direct:Array<ItemRow>}}
 */
function rollForKill(s, m) {
  const dungeon = require('dungeon');
  const d = dungeon.state(s);
  const inv = require('inventory');
  const ground = [], direct = [];
  const rolls = Array.from(pvf.monsters.rollDrops(m.monsterId, Math.max(1, m.level), m.role, d.difficulty));
  for (const r of rolls) {
    const def = r.itemId > 0 ? pvf.items.get(r.itemId) : null;
    if (def && def.isQuestItem) {
      for (const row of inv.addItems(s, r.itemId, Math.max(1, r.count))) direct.push(row);
      continue;
    }
    if (r.itemId > 0 && !def) continue;
    ground.push({ itemId: r.itemId, count: r.count, durability: r.durability, rarity: r.rarity });
  }
  for (const qr of require('quests').activeRows(s.ch)) {
    const q = pvf.quests.get(qr.questId);
    if (!q || !q.monsterRewardItems || q.monsterRewardItems.length === 0) continue;
    for (const rule of Array.from(q.monsterRewardItems)) {
      if (rule.monsterId !== -1 && rule.monsterId !== m.monsterId) continue;
      if (rule.dungeonId !== -1 && rule.dungeonId !== d.dungeonId) continue;
      if (rule.difficulty !== -1 && rule.difficulty !== d.difficulty) continue;
      if (rule.maxCount > 0 && inv.countOf(s, rule.itemId) >= rule.maxCount) continue;
      if (rule.probPercent >= 100 || util.random(0, 99) < rule.probPercent) {
        for (const row of inv.addItems(s, rule.itemId, Math.max(1, rule.count))) direct.push(row);
      }
    }
  }
  const baseX = m.x || 550, baseY = m.y || 260;
  ground.forEach((g, i) => {
    g.obj = nextDropObj(s);
    g.x = baseX + i * 22;
    g.y = baseY;
    d.drops[g.obj] = g;
  });
  return { ground, direct };
}

/**
 * 46 GET_ITEM：请求 u16 掉落 objId + … + i16 x（偏移 10）+ i16 y（偏移 12）。objId 找不到时取 80 像素内最近的掉落（C#）。
 * 金币加到 characters.gold；物品放进背包（满了回 1:46 {0, 3} 且保留地面掉落）。成功发 0:39 并在尾部补 u32 0（C#：防客户端 sub_C306B0 下溢），
 * 物品再发 0:14；最后回 1:46 {1}。
 * @param {Session} s 持有掉落表的会话（单人或队长）
 * @param {PacketReader} pkt
 * @param {number} [memberSid] 队员转发时为队员会话 id
 */
function pickup(s, pkt, memberSid) {
  const dungeon = require('dungeon');
  const d = dungeon.state(s);
  const objId = pkt.u16();
  pkt.seek(10);
  const ix = pkt.i16(), iy = pkt.i16();
  let drop = d && d.drops ? d.drops[objId] : null;
  if (!drop && d && d.drops) {
    let best = 6401;
    for (const k of Object.keys(d.drops)) {
      const g = d.drops[k];
      const dx = g.x - ix, dy = g.y - iy, d2 = dx * dx + dy * dy;
      if (d2 < best) { best = d2; drop = g; }
    }
  }
  if (memberSid) {
    if (drop) delete d.drops[drop.obj];
    server.post(memberSid, 'drops', 'grantPickup', drop ? Object.assign({}, drop) : null, s.id);
    return;
  }
  if (!drop || !s.ch) {
    s.reply(P.C2S.GET_ITEM, writer().u8(1));
    return;
  }
  if (!grant(s, drop)) return;
  delete d.drops[drop.obj];
}

/**
 * 发放一个地面掉落给 s（拾取者线程）并下发 0:39 / 0:14 / 1:46。背包满返回 false（已回 1:46 {0,3}）。
 * @param {Session} s
 * @param {Object} drop
 * @param {number} [leaderSid] 组队时队长会话 id（0:39 转给其他成员，失败时归还掉落）
 * @returns {boolean}
 */
function grant(s, drop, leaderSid) {
  const ch = s.ch;
  const inv = require('inventory');
  const dungeon = require('dungeon');
  const actor = P.actorId(ch.id);
  const gold = isGoldItem(drop.itemId);
  let row = null;
  if (gold) {
    inv.addGold(s, Math.max(0, drop.count));
  } else {
    const equip = inv.isEquipment(drop.itemId);
    row = inv.addItem(s, drop.itemId, equip ? 1 : Math.max(1, drop.count), equip && drop.durability > 0 ? { durability: drop.durability } : undefined);
    if (!row) {
      s.reply(P.C2S.GET_ITEM, writer().u8(0).u8(3));
      if (leaderSid) server.post(leaderSid, 'drops', 'restoreDrop', drop);
      log.info('背包已满，拾取失败', drop.itemId);
      return false;
    }
  }
  const w = writer().u16(drop.obj).u16(actor);
  if (gold) {
    for (let i = 0; i < 4; i++) {
      if (i === 0) w.u8(1).u32(drop.count).u8(0);
      else w.u8(0).u32(0);
    }
  } else {
    w.u8(0).u8(0).u8(0).u8(0).u16(actor).u16(row.slot).u8(0);
  }
  w.u32(0); // C#：A12 预留 4 字节，防止客户端读越界
  s.notify(dungeon.N.GET_ITEM, w);
  if (leaderSid) server.post(leaderSid, 'dungeon', 'relayExcept', s.id, dungeon.N.GET_ITEM, dungeon.bytesToArray(w.toBytes()));
  else {
    const d = dungeon.state(s);
    if (d && d.followers && d.followers.length) {
      const bytes = w.toBytes();
      for (const sid of d.followers) { const p = server.session(sid); if (p) p.notify(dungeon.N.GET_ITEM, bytes); }
    }
  }
  if (row) inv.sendDelta(s, [row]);
  s.reply(P.C2S.GET_ITEM, writer().u8(1));
  return true;
}

/** 队员线程：队长判定后的拾取结果。 */
function grantPickup(s, drop, leaderSid) {
  if (!s.ch) return;
  if (!drop) { s.reply(P.C2S.GET_ITEM, writer().u8(1)); return; }
  grant(s, drop, leaderSid);
}

/** 队长线程：队员背包满时把掉落放回地面表。 */
function restoreDrop(s, drop) {
  const d = require('dungeon').state(s);
  if (d && d.drops && drop) d.drops[drop.obj] = drop;
}

/**
 * 50 DROP_ITEM（C# HandleDropItemInDungeon）：请求 i16 x + i16 y + u8 页签 + u16 槽位 + u32 数量（0 视为 1）+ u8 标志。
 * 从背包扣除（数量不足时删除整格），回 1:50 {1, 页签, u16 槽位, u32 数量}；载荷不足回 {0, 0}。金币/复活币槽位与锁定物品不能丢（回 {0, 0}）。
 * @param {Session} s
 * @param {PacketReader} pkt
 */
function dropItem(s, pkt) {
  const ch = s.ch;
  if (!ch || pkt.length() < 11) { s.reply(P.C2S.DROP_ITEM, writer().u8(0).u8(0)); return; }
  pkt.skip(4);
  const tab = pkt.u8();
  const slot = pkt.u16();
  let n = pkt.u32();
  if (n === 0) n = 1;
  const inv = require('inventory');
  const space = tab === 0 ? inv.SPACE.BAG : tab;
  const row = ch.items.get(space, slot);
  if (!row || slot < 3 || row.locked) { s.reply(P.C2S.DROP_ITEM, writer().u8(0).u8(0)); return; }
  if (row.count > n) row.count = row.count - n;
  else inv.removeItem(s, space, slot);
  require('quests').sendQuestList(s);
  s.reply(P.C2S.DROP_ITEM, writer().u8(1).u8(tab).u16(slot).u32(n));
}

module.exports = { isGoldItem, nextDropObj, writeDrop, rollForKill, pickup, grant, grantPickup, restoreDrop, dropItem };
