// @kind library
// @name charstats
// @title 角色属性块
// @category 公共库
// @desc 87 字节属性块（C# BuildPvfStatBlob：PVF 基础+等级成长+GM 附加四维+属性石/装备加成预留）与 0:2 mode=1 属性包（C# SendCharacStats）。

'use strict';

const P = require('proto');

/** 属性块各字段偏移与宽度（C# BuildPvfStatBlob 注释，DNF_test.exe sub_90A880 已核对）。 */
const BLOB = Object.freeze({
  hpMax: [0, 4], mpMax: [4, 4], str: [8, 2], vit: [10, 2], int: [12, 2], spr: [14, 2],
  fireRes: [16, 2], waterRes: [18, 2], darkRes: [20, 2], lightRes: [22, 2],
  invLimit: [58, 4], hpRegen: [62, 2], mpRegen: [64, 2], moveSpeed: [66, 4], attackSpeed: [70, 2],
  castSpeed: [72, 2], hitRecovery: [74, 2], jumpPower: [76, 2], weight: [78, 4], stamina: [82, 1],
});

/**
 * 额外加成（×10 定点数，键同 BLOB）。默认包含属性石永久加成（ch.kv 'stoneBonus'）；
 * 装备加成预留：后续装备脚本可在 ch.kv 'equipBonus' 中写入同格式对象，或直接替换本函数。
 * @param {Character} ch 角色存档
 * @returns {Object<string, number>}
 */
function extraBonus(ch) {
  const out = {};
  for (const key of ['stoneBonus', 'equipBonus']) {
    const b = ch.kv.get(key, null);
    if (!b) continue;
    for (const k of Object.keys(b)) if (BLOB[k]) out[k] = (out[k] || 0) + Number(b[k] || 0);
  }
  return out;
}

function readNum(blob, off, width) {
  let v = 0;
  for (let i = width - 1; i >= 0; i--) v = v * 256 + (blob[off + i] & 0xFF);
  return v;
}

function writeNum(blob, off, width, v) {
  let x = Math.max(0, Math.floor(v));
  const max = Math.pow(2, width * 8) - 1;
  if (x > max) x = max;
  for (let i = 0; i < width; i++) {
    const b = x % 256;
    blob[off + i] = b > 127 ? b - 256 : b;
    x = Math.floor(x / 256);
  }
}

/**
 * 生成 87 字节属性块：pvf.jobs.stats(job, growType, level).statBlob(stamina, bonusStr..)，再叠加 extraBonus。
 * @param {Character} ch 角色存档
 * @returns {Bytes} 87 字节（可直接 writer().bytes(blob)）
 */
function statBlob(ch) {
  const st = pvf.jobs.stats(ch.job, ch.growType, ch.level);
  const blob = st.statBlob(ch.stamina, ch.bonusStr || 0, ch.bonusVit || 0, ch.bonusInt || 0, ch.bonusSpr || 0);
  const extra = extraBonus(ch);
  for (const k of Object.keys(extra)) {
    if (!extra[k] || k === 'stamina') continue;
    const [off, width] = BLOB[k];
    writeNum(blob, off, width, readNum(blob, off, width) + extra[k]);
  }
  return blob;
}

/**
 * 读取属性块中的某个字段（测试与 GM 展示用）。
 * @param {Bytes} blob statBlob 结果
 * @param {string} field BLOB 键名
 * @returns {number}
 */
function blobField(blob, field) {
  const [off, width] = BLOB[field];
  return readNum(blob, off, width);
}

/**
 * 一件穿戴装备的 21 字节记录（C# SendCharacStats）：u8 槽位 + u32 物品 + u32 数量(装备为品级种子) + u8 强化 + u16 耐久
 * + u32 0xFFFFFFFF(清除时装) + u32 0 + u8 0 + u16 0。
 */
function writeWorn(w, row) {
  const inv = require('inventory');
  w.u8(row.slot).u32(row.itemId).u32(inv.wireCount(row)).u8(row.upgrade).u16(row.durability)
    .u32(0xFFFFFFFF).u32(row.enchantCard || 0).u8(row.amplifyType || 0).u16(row.amplifyValue || 0);
  if (row.slot < 9) {
    w.u32(30).zero(30); // AvatarSockets
  }
  w.u32(0); // 2011 CN A12 extra u32 per worn item (DNF_test.exe 0x00452894)
}

/**
 * 构造 0:2 mode=1 属性包载荷（C# SendCharacStats）。
 * @param {Character} ch 角色存档
 * @param {number} [mode=1] 首字节 mode（GET_USERINFO mode 1 同格式）
 * @returns {PacketWriter}
 */
function buildStats(ch, mode) {
  const m = mode === undefined ? 1 : mode;
  const blob = statBlob(ch);
  const blobLen = Math.min(83, blob.length);
  const worn = ch.items.where(require('inventory').SPACE.WORN).filter(r => r.slot <= 22 && r.itemId > 0);
  const w = writer().u8(m).u16(1).u16(P.actorId(ch.id)).u32(ch.exp).u32(blobLen);
  for (let i = 0; i < blobLen; i++) w.u8(blob[i] & 0xFF);
  w.u8(0); // userState (DNF_test.exe 0x00452733)
  const n = Math.min(23, worn.length);
  w.u8(n);
  for (let i = 0; i < n; i++) writeWorn(w, worn[i]);
  // 2011 CN A12: skillStyle (u8) + 2 skill trees + u8(0) (DNF_test.exe 0x00452BC7..0x00452D41)
  const sk = require('skills').list(ch).filter(r => r.skillId < 256);
  w.u8(0); // skillStyle
  w.u8(Math.min(255, sk.length));
  for (const r of sk.slice(0, 255)) w.u8(r.skillId).u8(r.level);
  w.u8(0); // tree 1 count = 0
  w.u8(0); // 0x00452D41
  if (m === 1) {
    // 0x00452DD4: u8 dimCount (0) + u8 (0) + u8 (0)
    w.u8(0).u8(0).u8(0);
  }
  return w;
}

/**
 * 发送 0:2 mode=1 角色属性（cls=0 id=2）。
 * @param {Session} s 已选角色的会话
 */
function send(s) {
  if (!s.ch) return;
  s.notify(P.S2C.USERINFO, buildStats(s.ch, 1));
}

/**
 * 基础四维（含 GM 附加），整数点。
 * @param {Character} ch
 * @returns {{str:number, vit:number, int:number, spr:number}}
 */
function baseFour(ch) {
  const b = statBlob(ch);
  return { str: Math.floor(blobField(b, 'str') / 10), vit: Math.floor(blobField(b, 'vit') / 10),
    int: Math.floor(blobField(b, 'int') / 10), spr: Math.floor(blobField(b, 'spr') / 10) };
}

/**
 * 构造查看他人详情载荷（GET_USERINFO mode 3，A12 BuildCharacterInspection）：mode 1 属性包首字节改 3，
 * 尾部换成 A12 的技能与 PVP 字段：u8 技能风格 0 + u8 技能数 + N×(u8 技能, u8 等级) + u8 0（第二棵树）+ u8 0
 * + u32 胜 + u32 负 + u32 段位 + 4×u8 0 + u32 COF + u16 0 + u32 0 + u32 0 + 3×u8 0。未在 DNF_test.exe 实测。
 * @param {Character} ch
 * @returns {PacketWriter}
 */
function buildInspection(ch) {
  const head = buildStats(ch, 3);
  head.u32(0).u32(0).u32(ch.pvpGrade || 0).u8(0).u8(0).u8(0).u8(0).u32(0).u16(0).u32(0).u32(0).u8(0).u8(0).u8(0);
  return head;
}

/**
 * 在本角色线程把信息发给 targetSessionId（GET_USERINFO 查询他人时经 RemoteSession.post 调用）。
 * @param {Session} s 被查询的角色会话
 * @param {number} targetSessionId 查询方会话 id
 * @param {number} mode 0 外观 / 1 属性 / 3 详情
 */
function sendInfoTo(s, targetSessionId, mode) {
  if (!s.ch) return;
  const target = targetSessionId === s.id ? null : server.session(targetSessionId);
  if (targetSessionId !== s.id && (!target || target.closed)) return;
  if (mode === 0) {
    const f = require('charlist').frame(s, 0);
    if (target) target.raw(f); else s.raw(f);
    return;
  }
  const body = mode === 3 ? buildInspection(s.ch) : buildStats(s.ch, 1);
  if (target) target.notify(P.S2C.USERINFO, body); else s.notify(P.S2C.USERINFO, body);
}

module.exports = { BLOB, extraBonus, statBlob, blobField, buildStats, buildInspection, sendInfoTo, send, baseFour, writeWorn };
