// @kind library
// @name charlist
// @title 角色列表 (A12)
// @category 公共库
// @desc A12 BuildCharacterRoster (mode 2) & BuildCurrentCharacterInfo (mode 0), uncompressed notify frames.

'use strict';

const P = require('proto');

function ordered(accountId) {
  return db.characters(accountId);
}

function wornOf(characterId, current) {
  const rows = current ? current.items.where(3) : db.items(characterId, 3);
  return rows.filter(r => r.slot < 23 && r.itemId > 0);
}

function writeRecord(w, mode, index, c, worn) {
  if (mode === 2) {
    // A12 BuildCharacterRoster
    w.u16(index);
    w.lenStr(c.name || ('Char' + c.id));
    w.u8(0); // rename flag
    w.u8(c.job).u8(((c.growType || 0) | ((c.awakening || 0) << 4)) & 0xFF).u8(c.level).u8(c.pvpGrade || 0);
    w.u8(0);
    const n = Math.min(23, worn.length);
    w.u8(n);
    for (let i = 0; i < n; i++) {
      const e = worn[i];
      w.u8(e.slot).u32(e.itemId).u8((((e.upgrade || 0) & 31) << 1) | 0).u32(0).u32(0);
    }
    w.u8(0).u32(0).u8(0).u8(0).u32(0).u8(0).u8(1).u32(0).u8(0);
    return;
  }
  // A12 BuildCurrentCharacterInfo (mode 0)
  const sg = (server.config && server.config.serverGroup) || 1;
  w.u16(P.actorId(c.id));
  w.lenStr(c.name || ('Char' + c.id));
  w.u8(c.job).u8(((c.growType || 0) | ((c.awakening || 0) << 4)) & 0xFF).u8(c.level).u8(c.pvpGrade || 0);
  w.u8(0).u8(0); // extra, ghost
  const n = Math.min(23, worn.length);
  w.u8(n);
  for (let i = 0; i < n; i++) {
    const e = worn[i];
    w.u8(e.slot).u32(e.itemId).u8((((e.upgrade || 0) & 31) << 1) | 0).u32(0).u32(0);
  }
  // mode 0 is rebuilt on login, equipment changes and for town peers.
  // One snapshot for id, level and name. Level 0 is a valid newly created guild.
  let guild = null;
  try {
    guild = db.queryOne('SELECT g.id, g.name, g.level FROM guild_members m '
      + 'JOIN guilds g ON g.id = m.guild_id WHERE m.character_id = ?', c.id);
  } catch (e) {
    // An unavailable social table must not abort character selection.
    log.error('公会外观查询失败，继续发送基础角色信息', e);
  }
  w.u8(0).u32(guild ? Number(guild.id) : 0).u8(0); // reserved, guild id, private store
  w.u32(0).u32(0).u8(0); // pet item, pet name len 0, pet alive
  w.u8(0).u32(0).u8(0).u32(0); // blackDiamond, blacklistPoints
  w.u8(guild ? Number(guild.level) : 0).lenStr(guild ? String(guild.name) : '');
  w.u32(0).u8(0).u8(0).u8(0);
  w.u8(c.expertJob || 0).u32(c.expertExp || 0);
  w.u8(0).u16(0).u8(1).u32(0).u32(0).u32(0); // cof
  w.u8(c.stamina !== undefined ? c.stamina : 100);
  w.u16(0).u8(sg).u16(0).u8(0).u16(0).u8(0).u8(0);
}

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

function frame(s, mode) {
  // Raw notify frame with 4-byte slack
  const plain = build(s, mode).zero(4).toBytes();
  const enc = P.obfuscate(plain);
  return writer().u8(0).u16(P.S2C.USERINFO).u32(7 + enc.length).bytes(enc).toBytes();
}

function send(s, mode) {
  const m = mode === undefined ? 2 : mode;
  if (m === 0 && !s.ch) return;
  s.notify(P.S2C.USERINFO, build(s, m));
  log.info('A12 USERINFO sent mode=' + m);
}

module.exports = { ordered, writeRecord, build, frame, send };
