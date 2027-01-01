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

/** 2011 CN A12 掉落表缓存（worlddrop.etc / 稀有度 1,000,000 分位 / 独立掉落 / 死亡之塔掉落）。 */
let _worldCache = null;
let _rarityCache = null;
let _mobIndCache = {};
let _towerDropEnabledCache = {};
let _towerDropCache = {};
let _dropProbCache = null;
let _hellDropCache = null;
let _questEnemyRewardCache = {};
let _objDropEtcCache = null;
let _dgnObjPoolCache = {};
let _mapSpoCache = {};

const GLOBAL_RATE_KEY = 'drop.rates';
const ACCOUNT_RATE_KEY = 'dropRates';
const HELL_SCALE = 1000000;

function clampRate(v, min, max) {
  const n = Number(v);
  if (!isFinite(n)) return null;
  return Math.max(min, Math.min(max, Math.round(n * 1000) / 1000));
}

/** 读取全局掉落倍率（server_kv 'drop.rates'，缺省 { dropRate: 1, rarityRate: 1 }）。 */
function getGlobalRates() {
  const raw = server.kvGet(GLOBAL_RATE_KEY, null) || {};
  const dropRate = clampRate(raw.dropRate, 0, 1000);
  const rarityRate = clampRate(raw.rarityRate, 0.01, 1000);
  return { dropRate: dropRate == null ? 1 : dropRate, rarityRate: rarityRate == null ? 1 : rarityRate };
}

/** 设置全局掉落倍率（持久化到 server_kv，立即生效）。 */
function setGlobalRates(patch) {
  const cur = getGlobalRates();
  const next = {
    dropRate: (patch && patch.dropRate !== undefined && patch.dropRate !== null) ? clampRate(patch.dropRate, 0, 1000) : cur.dropRate,
    rarityRate: (patch && patch.rarityRate !== undefined && patch.rarityRate !== null) ? clampRate(patch.rarityRate, 0.01, 1000) : cur.rarityRate,
  };
  if (next.dropRate == null) next.dropRate = cur.dropRate;
  if (next.rarityRate == null) next.rarityRate = cur.rarityRate;
  server.kvSet(GLOBAL_RATE_KEY, next);
  return next;
}

/** 读取指定账号的覆盖倍率（account_kv 'dropRates'，未设置返回 {}）。 */
function getAccountRates(accountId) {
  const aid = Number(accountId) || 0;
  if (aid <= 0) return {};
  try {
    const row = db.queryOne('SELECT v FROM account_kv WHERE account_id = ? AND k = ?', aid, ACCOUNT_RATE_KEY);
    if (!row || !row.v) return {};
    const parsed = JSON.parse(String(row.v));
    const out = {};
    const d = clampRate(parsed.dropRate, 0, 1000);
    const r = clampRate(parsed.rarityRate, 0.01, 1000);
    if (d != null) out.dropRate = d;
    if (r != null) out.rarityRate = r;
    return out;
  } catch (e) {
    return {};
  }
}

/**
 * 设置指定账号的覆盖倍率（传 null 表示清除该字段并回退到全局倍率；传入在线会话 s 时同步更新内存 kv）。
 */
function setAccountRates(accountId, patch, s) {
  const aid = Number(accountId) || 0;
  if (aid <= 0) throw new Error('无效账号 ID: ' + accountId);
  const cur = getAccountRates(aid);
  if (patch && Object.prototype.hasOwnProperty.call(patch, 'dropRate')) {
    if (patch.dropRate === null || patch.dropRate === '') delete cur.dropRate;
    else {
      const d = clampRate(patch.dropRate, 0, 1000);
      if (d != null) cur.dropRate = d;
    }
  }
  if (patch && Object.prototype.hasOwnProperty.call(patch, 'rarityRate')) {
    if (patch.rarityRate === null || patch.rarityRate === '') delete cur.rarityRate;
    else {
      const r = clampRate(patch.rarityRate, 0.01, 1000);
      if (r != null) cur.rarityRate = r;
    }
  }
  if (Object.keys(cur).length === 0) {
    db.exec('DELETE FROM account_kv WHERE account_id = ? AND k = ?', aid, ACCOUNT_RATE_KEY);
    if (s && s.account && s.account.kv && s.accountId === aid) s.account.kv.remove(ACCOUNT_RATE_KEY);
  } else {
    db.exec(
      'INSERT INTO account_kv (account_id, k, v) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)',
      aid, ACCOUNT_RATE_KEY, JSON.stringify(cur),
    );
    if (s && s.account && s.account.kv && s.accountId === aid) s.account.kv.set(ACCOUNT_RATE_KEY, cur);
  }
  return cur;
}

/** 计算当前会话生效的倍率（账号级覆盖全局；未设置时使用全局；默认均 1）。 */
function effectiveRates(s) {
  const g = getGlobalRates();
  let acc = {};
  if (s && s.account && s.account.kv) {
    const raw = s.account.kv.get(ACCOUNT_RATE_KEY, null);
    if (raw) {
      const d = clampRate(raw.dropRate, 0, 1000);
      const r = clampRate(raw.rarityRate, 0.01, 1000);
      if (d != null) acc.dropRate = d;
      if (r != null) acc.rarityRate = r;
    }
  } else if (s && s.accountId) {
    acc = getAccountRates(s.accountId);
  }
  const hasAccDrop = acc.dropRate !== undefined;
  const hasAccRarity = acc.rarityRate !== undefined;
  return {
    dropRate: hasAccDrop ? acc.dropRate : g.dropRate,
    rarityRate: hasAccRarity ? acc.rarityRate : g.rarityRate,
    source: {
      dropRate: hasAccDrop ? 'account' : 'global',
      rarityRate: hasAccRarity ? 'account' : 'global',
    },
  };
}

/**
 * 将累积稀有度阈值按权重拆解，对 rarity >= boostFrom（默认 2=紫/粉/史诗/勇者）的档位乘 rarityRate 后归一化到 scale。
 * rarityRate=1 时严格等于原表概率。
 */
function scaleRarityThresholds(th, scale, rarityRate, boostFrom) {
  const n = th.length;
  const from = boostFrom == null ? 2 : boostFrom;
  const rate = (isFinite(rarityRate) && rarityRate > 0) ? rarityRate : 1;
  if (rate === 1) return th.map(v => Math.max(0, Math.min(scale, v)));
  const weights = new Array(n);
  let prev = 0;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const cur = Math.max(prev, Math.min(scale, th[i]));
    let w = cur - prev;
    if (i >= from && w > 0) w *= rate;
    weights[i] = w;
    total += w;
    prev = cur;
  }
  if (total <= 0) return th.map(v => Math.max(0, Math.min(scale, v)));
  const out = new Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += weights[i];
    out[i] = i === n - 1 ? scale : Math.min(scale, Math.round(acc * scale / total));
  }
  return out;
}

/** 解析 etc/itemdropinfo_monster_hell.etc（1,000,000 稀有度刻度）。 */
function hellDropTable() {
  if (_hellDropCache) return _hellDropCache;
  const bands = [];
  const rarity = {};
  const ranges = {};
  try {
    const raw = stripComments(pvf.text('etc/itemdropinfo_monster_hell.etc'));
    const pm = raw.match(/\[dungeon difficulty drop prob\]([\s\S]*?)(?:\r?\n\[|$)/i);
    if (pm) {
      for (const ln of pm[1].split(/\r?\n/)) {
        const s = ln.trim();
        if (!s || s[0] === '[') continue;
        const p = s.split(/\s+/).map(Number);
        if (p.length >= 6 && p.every(n => isFinite(n))) {
          bands.push({ first: p[0], last: p[1], chance: p.slice(2, 7) });
        }
      }
    }
    const rm = raw.match(/\[basis of rarity dicision\][\s\S]*?(?:\r?\n\[|$)/i);
    if (rm) {
      let grade = 1;
      for (const ln of rm[0].split(/\r?\n/).slice(1)) {
        const s = ln.trim();
        if (!s || s[0] === '[') continue;
        const p = s.split(/\s+/).map(Number);
        if (p.length >= 5 && p.every(n => isFinite(n))) {
          rarity[grade++] = p.slice(0, 6);
        }
      }
    }
    const lm = raw.match(/\[item drop ref table\]([\s\S]*?)(?:\r?\n\[|$)/i);
    if (lm) {
      for (const ln of lm[1].split(/\r?\n/)) {
        const s = ln.trim();
        if (!s || s[0] === '[') continue;
        const p = s.split(/\s+/).map(Number);
        if (p.length >= 3 && p.every(n => isFinite(n))) {
          ranges[p[0]] = { minus: p[1], plus: p[2] };
        }
      }
    }
  } catch (e) {
    log.warn('解析 etc/itemdropinfo_monster_hell.etc 失败:', String(e));
  }
  _hellDropCache = { bands, rarity, ranges, scale: HELL_SCALE };
  return _hellDropCache;
}

/** 按 A12 HellDropTable::Roll 执行深渊波次装备掉落（使用 1,000,000 刻度与全局/账号级倍率）。 */
function rollHellDrops(s, d, room, m, eff, ground) {
  const tbl = hellDropTable();
  const grade = Math.max(1, Math.min(3, (m.hellDifficulty || (room && room.hellDifficulty) || d.hellDifficulty || 2) | 0));
  const row = tbl.rarity[grade];
  const basisLv = Math.max(1, Math.min(99, (d.basisLevel || (d.inst && d.inst.basisLevel) || m.level || 1) | 0));
  const range = tbl.ranges[basisLv] || tbl.ranges[Math.min(70, basisLv)] || { minus: 6, plus: 3 };
  const diff = Math.max(0, Math.min(4, d.difficulty | 0));
  const band = tbl.bands.find(b => basisLv >= b.first && basisLv <= b.last);
  if (!row || !band) return 0;
  const baseChance = band.chance[diff] || 0;
  const chance = Math.min(1000, Math.round(baseChance * eff.dropRate));
  const trials = Math.max(1, Math.min(16, (m.hellDrops || (grade === 1 ? 8 : (grade === 2 ? 6 : 4))) | 0));
  if (chance <= 0) return 0;
  const scaled = scaleRarityThresholds(row, tbl.scale, eff.rarityRate, 2);
  const minLv = Math.max(1, basisLv - range.minus);
  const maxLv = Math.max(minLv, basisLv + range.plus - 1);
  let dropped = 0;
  const summary = [];
  for (let i = 0; i < trials; i++) {
    if (util.random(1, 1000) > chance) continue;
    const rarity = rollRarityFrom(scaled, tbl.scale);
    const eq = pvf.items.randomEquipment(minLv, maxLv, rarity);
    if (!eq) continue;
    ground.push({ itemId: eq.id, count: 1, durability: eq.durability, rarity: eq.rarity });
    dropped++;
    summary.push(eq.id + '(r' + eq.rarity + ')');
  }
  log.info('A12 深渊波次掉落 dg=' + d.dungeonId + ' lv=' + basisLv + ' diff=' + diff + ' grade=' + grade
    + ' trials=' + trials + ' chance=' + chance + '/1000 rate=' + eff.dropRate + '/' + eff.rarityRate
    + ' drops=' + dropped + ' [' + summary.join(',') + ']');
  return dropped;
}

function stripComments(text) {
  return String(text || '').replace(/\/\/[^\r\n]*/g, '');
}

/** 解析 etc/worlddrop.etc：每行 level, ignored, itemId, weight, ..., -1。A12 每次击杀独立掷骰 (total / 100000)。 */
function worldTable() {
  if (_worldCache) return _worldCache;
  const table = {};
  try {
    const raw = stripComments(pvf.text('etc/worlddrop.etc'));
    for (const line of raw.split(/\r?\n/)) {
      const s = line.trim();
      if (!s || s[0] === '[') continue;
      const p = s.split(/\s+/);
      const lv = parseInt(p[0], 10);
      if (!(lv >= 1 && lv <= 99) || p.length < 4) continue;
      const choices = [];
      let total = 0;
      for (let k = 2; k + 1 < p.length; k += 2) {
        if (p[k] === '-1') break;
        const id = parseInt(p[k], 10);
        const wt = parseInt(p[k + 1], 10);
        if (id > 0 && wt > 0 && pvf.items.exists(id)) {
          choices.push({ id, wt });
          total += wt;
        }
      }
      if (total > 0) table[lv] = { total, choices };
    }
  } catch (e) {
    log.warn('解析 worlddrop.etc 失败:', String(e));
  }
  _worldCache = table;
  return table;
}

function rollWorldDropA12(level, dropRate) {
  const table = worldTable();
  const lv = Math.max(1, Math.min(85, level | 0));
  let row = null;
  for (let probe = lv; probe >= 1; probe--) {
    if (table[probe]) { row = table[probe]; break; }
  }
  if (!row || row.total <= 0) return 0;
  const rate = (isFinite(dropRate) && dropRate >= 0) ? dropRate : 1;
  const trigger = Math.min(100000, Math.round(row.total * rate));
  // A12 DropRules::WorldDrop: roll(0, 100000) <= total
  if (trigger <= 0 || util.random(0, 100000) > trigger) return 0;
  let r = util.random(0, row.total - 1);
  for (const c of row.choices) {
    if (r < c.wt) return c.id;
    r -= c.wt;
  }
  return 0;
}

/** 解析 A12 [basis of rarity dicision]（1,000,000 分位）与 [drop prob]。 */
function rarityTables() {
  if (_rarityCache) return _rarityCache;
  const out = {
    equip: [600000, 987600, 999900, 1000000],
    equipScale: 1000000,
    clear: [800000, 989900, 999900, 1000000],
    clearScale: 1000000,
  };
  try {
    const mon = stripComments(pvf.text('etc/itemdropinfo_monseter.etc'));
    const eqM = mon.match(/\[basis of rarity dicision\][\s\S]*?$/im);
    if (eqM) {
      const lines = eqM[0].split(/\r?\n/).slice(1).map(l => l.trim()).filter(l => l && l[0] !== '[');
      if (lines.length >= 2) {
        const nums = lines[1].split(/\s+/).map(Number).filter(n => isFinite(n) && n > 0);
        if (nums.length >= 4) {
          out.equip = nums.slice(0, 4);
          out.equipScale = Math.max(10000, nums[3] > 10000 ? 1000000 : 10000);
        }
      }
    }
    const clr = stripComments(pvf.text('etc/itemdropinfo_clearreward.etc'));
    const clM = clr.match(/\[basis of rarity dicision\][\s\S]*?$/im);
    if (clM) {
      const lines = clM[0].split(/\r?\n/).slice(1).map(l => l.trim()).filter(l => l && l[0] !== '[');
      if (lines.length >= 1) {
        const nums = lines[0].split(/\s+/).map(Number).filter(n => isFinite(n) && n > 0);
        if (nums.length >= 4) {
          out.clear = nums.slice(0, 4);
          out.clearScale = Math.max(10000, nums[3] > 10000 ? 1000000 : 10000);
        }
      }
    }
  } catch (e) {
    log.warn('解析 A12 稀有度表失败:', String(e));
  }
  _rarityCache = out;
  return out;
}

function rollRarityFrom(th, scale) {
  const r = util.random(0, scale - 1);
  for (let i = 0; i < th.length; i++) if (r < th[i]) return i;
  return 0;
}

function dropProbTable() {
  if (_dropProbCache) return _dropProbCache;
  const rows = [];
  try {
    const mon = stripComments(pvf.text('etc/itemdropinfo_monseter.etc'));
    const m = mon.match(/\[drop prob\]([\s\S]*?)(?:\r?\n\[|$)/i);
    if (m) {
      for (const line of m[1].split(/\r?\n/)) {
        const s = line.trim();
        if (!s || s[0] === '[') continue;
        const p = s.split(/\s+/).map(Number);
        if (p.length >= 7 && p.every(n => isFinite(n))) rows.push(p);
      }
    }
  } catch (e) { /* ignore */ }
  _dropProbCache = rows;
  return rows;
}

function equipProbFor(lv, role, diff) {
  const rows = dropProbTable();
  let base = 110;
  for (const r of rows) if (lv >= r[0] && lv <= r[1]) { base = r[4]; break; }
  const diffMult = [1.0, 1.2, 1.4, 1.6][Math.max(0, Math.min(3, diff | 0))];
  const roleMult = [1.0, 2.0, 3.0, 4.0][Math.max(0, Math.min(3, role | 0))];
  let prob = Math.round(base * diffMult * roleMult);
  if (role === 3) prob = Math.max(prob, 4500);
  return prob;
}

/** 解析怪物 [independent drop]（如怪物卡片等）。
 *  2011 CN A12 格式为 14 个数字（比 2010 版多 Hero 难度与 2 个尾字段）：
 *   [0] itemId, [1..5] 5 难度概率(百万分率), [6..9] 1..4 人掷骰次数, [10] 最大成功数, [11] 是否含 [list], [12..13] 保留。
 *  兼容旧 11 字段格式（4 难度）。 */
function mobIndependentDrops(monsterId) {
  if (Object.prototype.hasOwnProperty.call(_mobIndCache, monsterId)) return _mobIndCache[monsterId];
  const rules = [];
  try {
    const md = pvf.monsters.get(monsterId);
    const txt = md && md.path ? stripComments(pvf.text(md.path)) : '';
    const m = txt.match(/\[independent drop\]([\s\S]*?)\[\/independent drop\]/i);
    if (m) {
      const tokens = m[1].trim().split(/\s+/).filter(Boolean);
      let pos = 0;
      while (pos + 11 <= tokens.length) {
        // 探测本行数字个数（到 [list] 或结束）
        const numStart = pos;
        while (pos < tokens.length && isFinite(Number(tokens[pos])) && tokens[pos] !== '`[list]`' && tokens[pos] !== '[list]') pos++;
        const rowLen = pos - numStart;
        if (rowLen !== 14 && rowLen !== 11 && rowLen < 14) break;
        const stride = rowLen >= 14 ? 14 : 11;
        const row = [];
        for (let i = 0; i < stride; i++) row.push(Number(tokens[numStart + i]));
        pos = numStart + stride;
        const choices = [];
        let total = 0;
        const listFlag = stride === 14 ? row[11] : row[10];
        if (listFlag) {
          if (tokens[pos] === '`[list]`' || tokens[pos] === '[list]') pos++;
          while (pos < tokens.length && tokens[pos] !== '`[/list]`' && tokens[pos] !== '[/list]') {
            const id = Number(tokens[pos++]);
            const wt = Number(tokens[pos++]);
            if (id > 0 && wt > 0) { choices.push({ id, wt }); total += wt; }
          }
          if (pos < tokens.length) pos++;
        }
        rules.push({ row, stride, choices, total });
        if (rowLen > stride) pos = numStart + stride; // 多行无分隔时继续
      }
    }
  } catch (e) { /* ignore */ }
  _mobIndCache[monsterId] = rules;
  return rules;
}

function rollIndependent(monsterId, diff, members, out) {
  const rules = mobIndependentDrops(monsterId);
  if (!rules.length) return;
  const d = Math.max(0, Math.min(3, diff | 0));
  const mem = Math.max(1, Math.min(4, members | 0));
  for (const r of rules) {
    const row = r.row;
    const trialsIdx = r.stride === 14 ? (5 + mem) : (4 + mem);
    const maxSuccIdx = r.stride === 14 ? 10 : 9;
    if (row[0] === 0 && r.total === 0) {
      if (row[trialsIdx] > 0) out.push({ itemId: 0, count: row[trialsIdx], durability: 0, rarity: 0 });
      continue;
    }
    const prob = row[1 + d];
    const trials = Math.min(10, Math.max(0, row[trialsIdx] | 0));
    const maxSucc = Math.min(10, Math.max(0, row[maxSuccIdx] | 0));
    let succ = 0;
    for (let t = 0; t < trials && succ < maxSucc; t++) {
      if (util.random(0, 999999) < prob) succ++;
    }
    for (let i = 0; i < succ; i++) {
      let id = row[0];
      if (r.total > 0) {
        let pick = util.random(0, r.total - 1);
        for (const c of r.choices) {
          if (pick < c.wt) { id = c.id; break; }
          pick -= c.wt;
        }
      }
      if (id > 0) {
        const def = pvf.items.get(id);
        if (def) out.push({ itemId: id, count: 1, durability: def.isEquipment() ? def.durability : 0, rarity: def.rarity });
      }
    }
  }
}

/** 死亡之塔 [death tower item] 掉落（A12 GameServices::GenerateTowerDrops）。 */
function towerDropEnabled(dungeonId) {
  if (Object.prototype.hasOwnProperty.call(_towerDropEnabledCache, dungeonId)) return _towerDropEnabledCache[dungeonId];
  let enabled = true;
  try {
    const def = pvf.dungeons.get(dungeonId);
    const txt = def && def.path ? stripComments(pvf.text(def.path)) : '';
    const m = txt.match(/\[tower item drop\]\s*(\d+)/i);
    if (m) enabled = Number(m[1]) === 1;
  } catch (e) { /* ignore */ }
  _towerDropEnabledCache[dungeonId] = enabled;
  return enabled;
}

function towerDropChoices(tplId, isApc) {
  const key = (isApc ? 'a:' : 'm:') + tplId;
  if (Object.prototype.hasOwnProperty.call(_towerDropCache, key)) return _towerDropCache[key];
  const choices = [];
  try {
    let path = '';
    if (isApc) {
      const lst = pvf.lst('aicharacter/aicharacter.lst') || {};
      path = lst[tplId] || lst[String(tplId)] || '';
      if (path && path.indexOf('/') < 0) path = 'aicharacter/' + path;
    } else {
      const md = pvf.monsters.get(tplId);
      path = md && md.path ? md.path : '';
    }
    if (path) {
      const txt = stripComments(pvf.text(path));
      const m = txt.match(/\[death tower item\]([\s\S]*?)\[\/death tower item\]/i);
      if (m) {
        const nums = m[1].trim().split(/\s+/).map(Number).filter(n => isFinite(n));
        for (let i = 0; i + 1 < nums.length; i += 2) {
          if (nums[i] > 0 && nums[i + 1] > 0) choices.push({ id: nums[i], wt: nums[i + 1] });
        }
      }
    }
  } catch (e) { /* ignore */ }
  _towerDropCache[key] = choices;
  return choices;
}

function questEnemyRewardItems(questId, q) {
  if (Object.prototype.hasOwnProperty.call(_questEnemyRewardCache, questId)) return _questEnemyRewardCache[questId];
  const rules = [];
  try {
    const path = q && q.path ? q.path : '';
    const txt = path ? stripComments(pvf.text(path)) : '';
    const m = txt.match(/\[enemy reward item\]([\s\S]*?)\[\/enemy reward item\]/i);
    if (m) {
      const nums = m[1].trim().split(/\s+/).filter(Boolean).map(Number);
      for (let i = 0; i + 7 < nums.length; i += 8) {
        const enemyId = nums[i] | 0;
        const enemyType = nums[i + 1] | 0;
        const dungeonId = nums[i + 2] | 0;
        const difficulty = nums[i + 3] | 0;
        const itemId = nums[i + 4] | 0;
        const count = nums[i + 5] | 0;
        const probPercent = nums[i + 6] | 0;
        const maxCount = nums[i + 7] | 0;
        if ((enemyType === 1 || enemyType === 2) && enemyId > 0 && itemId > 0 && count > 0) {
          rules.push({ enemyId, enemyType, dungeonId, difficulty, itemId, count, probPercent, maxCount });
        }
      }
    }
  } catch (e) { /* ignore */ }
  _questEnemyRewardCache[questId] = rules;
  return rules;
}

// Only the party-specific rule path uses an exact remaining quantity.
// Keep the deployed solo/tower behavior, and all public drop tables, untouched.
function grantRule(s, direct, q, rule, personal) {
  const inv = require('inventory');
  if (!personal) {
    for (const row of inv.addItems(s, rule.itemId, Math.max(1, rule.count))) direct.push(row);
    return;
  }
  const id = Number(rule.itemId), amount = Number(rule.count);
  if (!(id > 0) || id === inv.WIN_POINT_ITEM || isGoldItem(id) || !Number.isSafeInteger(amount) || amount <= 0) return;
  let limit = Number(rule.maxCount || 0);
  // Same [seeking] id/quantity pairs as quests.completeCore.
  if (String(q.questType || '').toLowerCase().includes('seeking')) {
    const a = q.intData || [];
    let need = 0;
    for (let i = 0; i + 1 < a.length; i += 2) {
      if (Number(a[i]) === id && Number(a[i + 1]) > 0) need = Math.max(need, Number(a[i + 1]));
    }
    if (need > 0) limit = limit > 0 ? Math.min(limit, need) : need;
  }
  const count = limit > 0 ? Math.min(amount, limit - inv.countOf(s, id)) : amount;
  if (count <= 0) return;
  const rows = inv.storeAll(s, [{ itemId: id, count }]);
  if (rows) for (const row of rows) direct.push(row);
}

// Only personal PVF monster/enemy reward rules. Never repeat rollForKill.
function partyQuestKill(s, m, d) {
  const direct = [];
  grantQuestKillItems(s, m, d, direct, true);
  if (direct.length) require('inventory').sendChanged(s, direct, false);
}

/** 发放进行中任务的击杀奖励道具（[monster reward item] + A12 [enemy reward item]，普通副本与死亡之塔共用）。 */
function grantQuestKillItems(s, m, d, direct, personal) {
  if (!s.ch) return;
  const inv = require('inventory');
  const enemyType = require('dungeon').monsterKindOf(d && d.inst ? d.inst.currentRoom() : null, m) >= 5 ? 2 : 1; // 1 = 普通怪物, 2 = APC
  for (const qr of require('quests').activeRows(s.ch)) {
    const q = pvf.quests.get(qr.questId);
    if (!q) continue;
    // [monster reward item]（仅普通怪物）
    if (enemyType === 1 && q.monsterRewardItems && q.monsterRewardItems.length > 0) {
      for (const rule of Array.from(q.monsterRewardItems)) {
        if (rule.monsterId !== -1 && rule.monsterId !== m.monsterId) continue;
        if (rule.dungeonId !== -1 && rule.dungeonId !== d.dungeonId) continue;
        if (rule.difficulty !== -1 && rule.difficulty !== d.difficulty) continue;
        if (rule.maxCount > 0 && inv.countOf(s, rule.itemId) >= rule.maxCount) continue;
        if (rule.probPercent >= 100 || util.random(0, 99) < rule.probPercent) {
          grantRule(s, direct, q, rule, personal);
        }
      }
    }
    // [enemy reward item]（119 个 A12 任务，含死亡之塔 APC 如 3508 堕落的剑士 2/3 -> 605 冥骨头盔 #4223）
    const er = questEnemyRewardItems(qr.questId, q);
    for (const rule of er) {
      if (rule.enemyType !== enemyType) continue;
      if (rule.enemyId !== m.monsterId) continue;
      if (rule.dungeonId !== -1 && rule.dungeonId !== d.dungeonId) continue;
      if (rule.difficulty !== -1 && rule.difficulty !== d.difficulty) continue;
      if (rule.maxCount > 0 && inv.countOf(s, rule.itemId) >= rule.maxCount) continue;
      if (rule.probPercent >= 100 || util.random(0, 99) < rule.probPercent) {
        grantRule(s, direct, q, rule, personal);
      }
    }
  }
}

// Only stamp freshly generated equipment. Player discards, retries and
// transfers already carry the state of the original item.
function sealFreshDrop(drop) {
  if (isGoldItem(drop.itemId)) return;
  const inv = require('inventory');
  if (inv.isEquipment(drop.itemId)) drop.seal = inv.initialSeal(drop.itemId);
}

function rollTowerDrop(s, m, dungeonId) {
  const ground = [], direct = [];
  const d = require('dungeon').state(s);
  if (towerDropEnabled(dungeonId)) {
    const isApc = (m.kind | 0) >= 5;
    const choices = towerDropChoices(m.monsterId, isApc);
    if (choices.length) {
      if (isApc) {
        for (const c of choices) {
          if (util.random(0, 9999) < c.wt && pvf.items.exists(c.id)) {
            const def = pvf.items.get(c.id);
            ground.push({ itemId: c.id, count: 1, durability: def.isEquipment() ? def.durability : 0, rarity: def.rarity });
          }
        }
      } else {
        let roll = util.random(0, 9999);
        for (const c of choices) {
          if (roll < c.wt) {
            if (pvf.items.exists(c.id)) {
              const def = pvf.items.get(c.id);
              ground.push({ itemId: c.id, count: 1, durability: def.isEquipment() ? def.durability : 0, rarity: def.rarity });
            }
            break;
          }
          roll -= c.wt;
        }
      }
    }
  }
  grantQuestKillItems(s, m, d, direct);
  const baseX = m.x || 400, baseY = m.y || 250;
  ground.forEach((g, i) => {
    g.obj = nextDropObj(s);
    g.x = baseX + i * 22;
    g.y = baseY;
    d.drops[g.obj] = g;
  });
  return { ground, direct };
}

/** A12 通关翻牌（修正 etc/itemdropinfo_clearreward.etc 的 1,000,000 稀有度表，支持全局/账号级稀有度倍率）。 */
function rollClearCardA12(dungeonLevel, difficulty, isGold, s) {
  const lv = Math.max(1, (dungeonLevel | 0) + (difficulty | 0));
  const eff = s ? effectiveRates(s) : getGlobalRates();
  const baseChance = isGold ? 10000 : (9000 + Math.min(900, (difficulty | 0) * 300));
  const itemChance = Math.min(10000, Math.round(baseChance * eff.dropRate));
  if (util.random(0, 9999) < itemChance) {
    const win = Array.from(pvf.monsters.equipLevelWindow(lv));
    const rt = rarityTables();
    const scaled = scaleRarityThresholds(rt.clear, rt.clearScale, eff.rarityRate, 2);
    let rarity = rollRarityFrom(scaled, rt.clearScale);
    if (isGold && rarity === 0 && util.random(0, 99) < 45) rarity = 1;
    if (isGold || util.random(0, 9999) < 9000) {
      const eq = pvf.items.randomEquipment(win[0], win[1], rarity);
      if (eq) return { itemId: eq.id, count: 1, durability: eq.durability, rarity: eq.rarity };
    }
    const wId = Number(pvf.monsters.rollWorldDrop(lv));
    if (wId > 0) {
      const wm = pvf.items.get(wId);
      return { itemId: wId, count: 2, durability: 0, rarity: wm ? wm.rarity : 0 };
    }
  }
  const fb = pvf.items.exists(1000) ? 1000 : 3037;
  const def = pvf.items.get(fb);
  return { itemId: fb, count: 2, durability: 0, rarity: def ? def.rarity : 0 };
}

/** 2011 CN A12 可破坏物掉落（etc/itemdropinfo_object.etc + etc/itemdropinfo_common.etc + .dgn [special passive object item] + .map [special passive object]）。 */
function objectDropTable() {
  if (_objDropEtcCache) return _objDropEtcCache;
  const bands = [];
  const gold = {};
  const ranges = {};
  let equipRarity = [700000, 944900, 999900, 1000000];
  let equipScale = 1000000;
  try {
    const raw = stripComments(pvf.text('etc/itemdropinfo_object.etc'));
    const pm = raw.match(/\[drop prob\]([\s\S]*?)(?:\r?\n\[|$)/i);
    if (pm) {
      for (const ln of pm[1].split(/\r?\n/)) {
        const s = ln.trim();
        if (!s || s[0] === '[') continue;
        const p = s.split(/\s+/).map(Number);
        if (p.length >= 7 && p.every(n => isFinite(n))) {
          bands.push({ min: p[0], max: p[1], gold: p[2], cons: p[3], equip: p[4] });
        }
      }
    }
    const rm = raw.match(/\[basis of rarity dicision\]([\s\S]*?)(?:\r?\n\[|$)/i);
    if (rm) {
      const lines = rm[1].split(/\r?\n/).map(l => l.trim()).filter(l => l && l[0] !== '[');
      if (lines.length >= 2) {
        const nums = lines[1].split(/\s+/).map(Number).filter(n => isFinite(n) && n > 0);
        if (nums.length >= 4) {
          equipRarity = nums.slice(0, 4);
          equipScale = nums[3] > 10000 ? 1000000 : 10000;
        }
      }
    }
    const lm = raw.match(/\[item drop ref table\]([\s\S]*?)(?:\r?\n\[|$)/i);
    if (lm) {
      for (const ln of lm[1].split(/\r?\n/)) {
        const s = ln.trim();
        if (!s || s[0] === '[') continue;
        const p = s.split(/\s+/).map(Number);
        if (p.length >= 3 && p.every(n => isFinite(n))) {
          ranges[p[0]] = { minus: p[1], plus: p[2] };
        }
      }
    }
  } catch (e) {
    log.warn('解析 etc/itemdropinfo_object.etc 失败:', String(e));
  }
  try {
    const craw = stripComments(pvf.text('etc/itemdropinfo_common.etc'));
    const gm = craw.match(/\[gold drop ref table\]([\s\S]*?)(?:\r?\n\[|$)/i);
    if (gm) {
      for (const ln of gm[1].split(/\r?\n/)) {
        const s = ln.trim();
        if (!s || s[0] === '[') continue;
        const p = s.split(/\s+/).map(Number);
        if (p.length >= 3 && p.every(n => isFinite(n))) {
          gold[p[0]] = { base: p[1], spread: p[2] };
        }
      }
    }
  } catch (e) {
    log.warn('解析 etc/itemdropinfo_common.etc 失败:', String(e));
  }
  _objDropEtcCache = { bands, gold, ranges, equipRarity, equipScale };
  return _objDropEtcCache;
}

function dungeonObjectPools(dungeonId) {
  if (Object.prototype.hasOwnProperty.call(_dgnObjPoolCache, dungeonId)) return _dgnObjPoolCache[dungeonId];
  const pools = [];
  const dungeonObjChoices = [];
  try {
    const def = pvf.dungeons.get(dungeonId);
    const txt = def && def.path ? stripComments(pvf.text(def.path)) : '';
    const sm = txt.match(/\[special passive object item\]([\s\S]*?)\[\/special passive object item\]/i);
    if (sm) {
      const nums = sm[1].trim().split(/\s+/).filter(Boolean).map(Number);
      for (let i = 0; i < nums.length;) {
        if (nums.length - i < 3 || !isFinite(nums[i]) || !isFinite(nums[i + 1]) || !isFinite(nums[i + 2])) break;
        const level = nums[i + 1] | 0;
        const count = nums[i + 2] | 0;
        i += 3;
        if (count < 0 || i + count * 2 > nums.length) break;
        const choices = [];
        for (let j = 0; j < count; j++, i += 2) {
          const itemId = nums[i] | 0;
          const wt = nums[i + 1] | 0;
          if (itemId > 0 && wt > 0) choices.push({ id: itemId, wt });
        }
        pools.push({ level, choices });
      }
    }
    const dm = txt.match(/\[dungeon object drop\]([\s\S]*?)\[\/dungeon object drop\]/i);
    if (dm) {
      const nums = dm[1].trim().split(/\s+/).filter(Boolean).map(Number);
      for (let i = 0; i + 1 < nums.length; i += 2) {
        const itemId = nums[i] | 0;
        const wt = nums[i + 1] | 0;
        if (itemId > 0 && wt > 0) dungeonObjChoices.push({ id: itemId, wt });
      }
    }
  } catch (e) {
    log.warn('解析副本可破坏物掉落池失败 dungeon=' + dungeonId + ':', String(e));
  }
  const res = { pools, dungeonObjChoices };
  _dgnObjPoolCache[dungeonId] = res;
  return res;
}

function mapSpecialObjects(mapId) {
  if (Object.prototype.hasOwnProperty.call(_mapSpoCache, mapId)) return _mapSpoCache[mapId];
  const entries = [];
  try {
    const md = pvf.dungeons.map(mapId);
    const txt = md && md.path ? stripComments(pvf.text(md.path)) : '';
    const sm = txt.match(/\[special passive object\]([\s\S]*?)\[\/special passive object\]/i);
    if (sm) {
      const tokens = sm[1].trim().split(/\s+/).filter(Boolean);
      let pos = 0;
      let binding = 0;
      while (pos + 5 <= tokens.length) {
        const objTpl = parseInt(tokens[pos], 10);
        const x = parseInt(tokens[pos + 1], 10);
        const y = parseInt(tokens[pos + 2], 10);
        const z = parseInt(tokens[pos + 3], 10);
        const actions = parseInt(tokens[pos + 4], 10);
        if (!isFinite(objTpl) || !isFinite(x) || !isFinite(y) || !isFinite(z) || !isFinite(actions) || actions < 0) break;
        pos += 5;
        const itemActions = [];
        for (let a = 0; a < actions && pos < tokens.length; a++) {
          const type = tokens[pos++];
          if (type === '`[hellparty]`' || type === '[hellparty]') {
            while (pos < tokens.length && tokens[pos] !== '`[/hellparty]`' && tokens[pos] !== '[/hellparty]') pos++;
            if (pos < tokens.length) pos++;
            continue;
          }
          if (pos + 5 > tokens.length) { pos = tokens.length; break; }
          const a0 = parseInt(tokens[pos], 10) | 0;
          const a1 = parseInt(tokens[pos + 1], 10) | 0;
          const a2 = parseInt(tokens[pos + 2], 10) | 0;
          pos += 5;
          if (type === '`[item]`' || type === '[item]') {
            itemActions.push({ poolIdx: a0, specificTrials: a1, commonTrials: a2 });
          }
        }
        if (itemActions.length > 0) {
          entries.push({ binding, x, y, itemActions });
          binding++;
        }
      }
    }
  } catch (e) {
    log.warn('解析地图可破坏物失败 map=' + mapId + ':', String(e));
  }
  _mapSpoCache[mapId] = entries;
  return entries;
}

function pickWeightedObjectDrop(choices, dropRate) {
  if (!choices || !choices.length || !(dropRate > 0)) return 0;
  let total = 0;
  for (const c of choices) total += c.wt;
  if (total <= 0) return 0;
  if (dropRate === 1) {
    const roll = util.random(0, 10000);
    let acc = 0;
    for (const c of choices) {
      acc += c.wt;
      if (roll <= acc) return c.id;
    }
    return 0;
  }
  const scaledTotal = total * dropRate;
  const maxRoll = scaledTotal > 10000 ? scaledTotal : 10000;
  const roll = util.random(0, Math.max(0, Math.floor(maxRoll)));
  let acc = 0;
  for (const c of choices) {
    acc += c.wt * dropRate;
    if (roll <= acc) return c.id;
  }
  return 0;
}

/**
 * 为首次进入的房间预生成并绑定可破坏物掉落（对齐 A12 DropRules::Buildings + 0:29 16 字节条目）。
 * 掉落同步登记进 d.drops，使客户端敲碎建筑后拾取（1:46 GET_ITEM）正常入包。
 * 如尖晶石(3123)、萤石(3124)、锆石(3125)、龙人之眼(3128)等天空之城材料均来自此处。
 * @param {Session} s
 * @param {Object} d
 * @param {Room} room
 * @returns {Array<{binding:number,obj:number,itemId:number,count:number,durability:number,rarity:number}>}
 */
function rollRoomObjectDrops(s, d, room) {
  if (!d || !room || d.tutorial || d.tower || d.altar) return [];
  const entries = mapSpecialObjects(room.mapId);
  if (!entries.length) return [];
  const dgn = dungeonObjectPools(d.dungeonId);
  if (!dgn.pools.length && !dgn.dungeonObjChoices.length) return [];
  const tbl = objectDropTable();
  const eff = effectiveRates(s);
  const basisLv = Math.max(1, Math.min(99, (d.basisLevel || (d.inst && d.inst.basisLevel) || 1) | 0));
  const out = [];
  if (!d.drops) d.drops = {};
  const pushDrop = (entry, itemId, count, durability, rarity) => {
    if (out.length >= 250) return;
    const obj = nextDropObj(s);
    const rec = { obj, itemId, count, durability: durability || 0, rarity: rarity || 0, x: entry.x, y: entry.y };
    sealFreshDrop(rec);
    d.drops[obj] = rec;
    out.push({ binding: entry.binding, obj, itemId, count, durability: rec.durability, rarity: rec.rarity });
  };
  for (const entry of entries) {
    if (out.length >= 250) break;
    if (entry.binding > 255) break;
    for (const act of entry.itemActions) {
      if (out.length >= 250) break;
      const pool = dgn.pools[act.poolIdx];
      if (!pool) continue;
      const itemLv = pool.level === -1 ? basisLv : Math.max(1, Math.min(99, pool.level));
      if (act.commonTrials > 0 && eff.dropRate > 0) {
        const band = tbl.bands.find(b => itemLv >= b.min && itemLv <= b.max);
        const gRef = tbl.gold[itemLv];
        const lRange = tbl.ranges[itemLv] || { minus: 6, plus: 2 };
        const goldChance = band ? Math.min(10000, Math.round(band.gold * eff.dropRate)) : 0;
        const eqChance = band ? Math.min(10000, Math.round(band.equip * eff.dropRate)) : 0;
        const scaledRarity = eqChance > 0 ? scaleRarityThresholds(tbl.equipRarity, tbl.equipScale, eff.rarityRate, 2) : null;
        for (let t = 0; t < act.commonTrials && out.length < 250; t++) {
          if (gRef && goldChance > 0 && util.random(0, 10000) < goldChance) {
            const pct = util.random(-gRef.spread, gRef.spread);
            const amt = Math.max(1, Math.floor(gRef.base + gRef.base * pct / 100));
            pushDrop(entry, 0, amt, 0, 0);
          }
          if (eqChance > 0 && scaledRarity && util.random(0, 10000) <= eqChance) {
            const rarity = rollRarityFrom(scaledRarity, tbl.equipScale);
            const minLv = Math.max(1, itemLv - lRange.minus);
            const maxLv = Math.max(minLv, itemLv + lRange.plus - 1);
            const eq = pvf.items.randomEquipment(minLv, maxLv, rarity);
            if (eq) pushDrop(entry, eq.id, 1, eq.durability, eq.rarity);
          }
        }
      }
      if (act.specificTrials > 0) {
        for (let t = 0; t < act.specificTrials && out.length < 250; t++) {
          const itemId = pickWeightedObjectDrop(pool.choices, eff.dropRate);
          if (itemId > 0) {
            const def = pvf.items.get(itemId);
            if (def) pushDrop(entry, itemId, 1, def.isEquipment() ? def.durability : 0, def.rarity);
          }
        }
      }
      if (dgn.dungeonObjChoices.length > 0 && out.length < 250) {
        const dItem = pickWeightedObjectDrop(dgn.dungeonObjChoices, eff.dropRate);
        if (dItem > 0) {
          const def = pvf.items.get(dItem);
          if (def) pushDrop(entry, dItem, 1, def.isEquipment() ? def.durability : 0, def.rarity);
        }
      }
    }
  }
  return out;
}

/**
 * 某只怪物的掉落（A12 完整规则）：
 *  - 死亡之塔：按 [death tower item] 掉落；
 *  - 普通副本：金币（pvf.monsters.rollDrops 仅取金币）+ 怪物 [item] / [common champion drop item]（炉岩炭 #3171 70%）
 *    + [independent drop]（卡片等）+ 独立 worlddrop.etc（碎布片 #3030 / 破旧的皮革 #3028 / 生锈的铁片 #3027 等，~9.8%–14.0%/怪）
 *    + 随机装备（修正 1,000,000 稀有度分位，蓝/紫/粉正常掉落）+ 进行中任务 [monster reward item]。
 * @param {Session} s
 * @param {DungeonMonster} m
 * @returns {{ground:Array<Object>, direct:Array<ItemRow>}}
 */
function rollForKill(s, m, personal) {
  const dungeon = require('dungeon');
  const d = dungeon.state(s);
  if (d.tower) return rollTowerDrop(s, m, d.dungeonId);
  const inv = require('inventory');
  const eff = effectiveRates(s);
  const ground = [], direct = [];
  const lv = Math.max(1, Math.min(85, m.level | 0));
  const role = Math.max(0, Math.min(3, m.role | 0));
  const diff = Math.max(0, Math.min(3, d.difficulty | 0));
  const diffMult = [1.0, 1.2, 1.4, 1.6][diff];
  const roleMult = [1.0, 2.0, 3.0, 4.0][role];
  const members = 1 + ((d.followers && d.followers.length) || 0);

  // 0. 深渊波次最后一只怪/APC 击杀：按 etc/itemdropinfo_monster_hell.etc 掉落史诗/粉/紫/蓝装备
  if ((m.hellWave || 0) > 0) {
    const room = dungeon.currentRoom(s);
    const waveAlive = room && room.aliveMonsters ? room.aliveMonsters.some(x => (x.hellWave || 0) === m.hellWave) : false;
    if (!waveAlive) rollHellDrops(s, d, room, m, eff, ground);
  }

  // 1. 金币沿用 Java goldRef 计算（跳过 Java 的旧 cons/equip，避免双重世界掉落和白装 Bug）
  const javaRolls = Array.from(pvf.monsters.rollDrops(m.monsterId, lv, role, diff));
  for (const r of javaRolls) {
    if (r.itemId === 0) ground.push({ itemId: 0, count: r.count, durability: 0, rarity: 0 });
  }

  // 2. 怪物 [item] 与精英 [common champion drop item]（炉岩炭 #3171 = 70%！）
  const mob = pvf.monsters.get(m.monsterId);
  const candidateItems = [];
  if (mob) {
    for (const e of Array.from(mob.items || [])) {
      const prob = Math.min(10000, Math.round(e.prob * diffMult * roleMult * eff.dropRate));
      if (prob > 0 && util.random(0, 9999) < prob) candidateItems.push({ itemId: e.itemId, count: 1 });
    }
    if (role === 1 || role === 2) {
      for (const e of Array.from(mob.championItems || [])) {
        const prob = Math.min(10000, Math.round(e.prob * eff.dropRate));
        if (prob > 0 && util.random(0, 9999) < prob) candidateItems.push({ itemId: e.itemId, count: 1 });
      }
    }
  }

  // 3. 怪物 [independent drop]（卡片等）
  rollIndependent(m.monsterId, diff, members, candidateItems);

  // 4. 独立 worlddrop.etc（A12 每只怪独立掷 total/100000，含碎布片/破旧皮革/生锈铁片/硬化剂/碎骨等）
  const wId = rollWorldDropA12(lv, eff.dropRate);
  if (wId > 0) candidateItems.push({ itemId: wId, count: 1 });

  // 5. 随机装备（使用 A12 1,000,000 稀有度表，正常掉蓝/紫/粉）
  const eqProb = Math.min(10000, Math.round(equipProbFor(lv, role, diff) * eff.dropRate));
  if (util.random(0, 9999) < eqProb) {
    const win = Array.from(pvf.monsters.equipLevelWindow(lv));
    const rt = rarityTables();
    const scaled = scaleRarityThresholds(rt.equip, rt.equipScale, eff.rarityRate, 2);
    const rarity = rollRarityFrom(scaled, rt.equipScale);
    const eq = pvf.items.randomEquipment(win[0], win[1], rarity);
    if (eq) ground.push({ itemId: eq.id, count: 1, durability: eq.durability, rarity: eq.rarity });
  }

  // 分流任务物品（直入背包）与普通掉落（地面）
  for (const r of candidateItems) {
    const def = r.itemId > 0 ? pvf.items.get(r.itemId) : null;
    if (!def) continue;
    if (def.isQuestItem) {
      for (const row of inv.addItems(s, r.itemId, Math.max(1, r.count))) direct.push(row);
      continue;
    }
    ground.push({
      itemId: r.itemId,
      count: Math.max(1, r.count),
      durability: def.isEquipment() ? def.durability : 0,
      rarity: def.rarity,
    });
  }

  // 6. 进行中任务的 [monster reward item] + [enemy reward item]
  grantQuestKillItems(s, m, d, direct, personal);
  const baseX = m.x || 550, baseY = m.y || 260;
  ground.forEach((g, i) => {
    if (!d.altar && !d.tutorial) sealFreshDrop(g);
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
    const opts = equip ? {
      durability: drop.durability > 0 ? drop.durability : undefined,
      upgrade: drop.upgrade || 0,
      grade: drop.grade != null ? drop.grade : undefined,
      seal: drop.seal || 0,
    } : undefined;
    row = inv.addItem(s, drop.itemId, equip ? 1 : Math.max(1, drop.count), opts);
    if (!row) {
      // DNF.exe sub_423BC0 仅处理 case 4（背包已满提示 Args: 25），原代码发 3 无响应。
      s.reply(P.C2S.GET_ITEM, writer().u8(0).u8(4));
      if (leaderSid) server.post(leaderSid, 'drops', 'restoreDrop', drop);
      log.info('背包已满，拾取失败', drop.itemId);
      return false;
    }
    if (equip) {
      if (drop.amplifyType) row.amplifyType = drop.amplifyType;
      if (drop.amplifyValue) row.amplifyValue = drop.amplifyValue;
      if (drop.enchantCard) row.enchantCard = drop.enchantCard;
      if (drop.expireAt) row.expireAt = drop.expireAt;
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
 * 50 DROP_ITEM（A12 Handle_DROP_ITEM / DNF.exe sub_455B30）：请求 i16 x + i16 y + u8 页签 + u16 槽位 + u32 数量（0 视为 1）+ u8 标志。
 * 从背包扣除并放回地面掉落表，下发 0:40 DROP_ITEM 通知（防止负重满时客户端自动丢回地面的装备直接消失），
 * 再回 1:50 {1, 页签, u16 槽位, u32 数量}；载荷不足/不可丢回 {0, 0}。
 * @param {Session} s
 * @param {PacketReader} pkt
 */
function dropItem(s, pkt) {
  const ch = s.ch;
  if (!ch || pkt.length() < 11) { s.reply(P.C2S.DROP_ITEM, writer().u8(0).u8(0)); return; }
  const x = pkt.i16();
  const y = pkt.i16();
  const tab = pkt.u8();
  const slot = pkt.u16();
  let n = pkt.u32();
  if (n === 0) n = 1;
  const inv = require('inventory');
  const dungeon = require('dungeon');
  const space = tab === 0 ? inv.SPACE.BAG : tab;
  const row = ch.items.get(space, slot);
  if (!row || slot < 3 || row.locked) { s.reply(P.C2S.DROP_ITEM, writer().u8(0).u8(0)); return; }
  const equip = inv.isEquipment(row.itemId);
  const dropCount = equip ? 1 : Math.min(n, Math.max(1, Number(row.count) || 1));
  const dropSnap = {
    itemId: row.itemId,
    count: dropCount,
    upgrade: row.upgrade || 0,
    durability: row.durability || 0,
    grade: row.grade == null ? 4 : row.grade,
    amplifyType: row.amplifyType || 0,
    amplifyValue: row.amplifyValue || 0,
    enchantCard: row.enchantCard || 0,
    seal: row.seal || 0,
    expireAt: row.expireAt || 0,
    wireCount: inv.wireCount(Object.assign({}, row, { count: dropCount })),
    x,
    y,
  };
  if (row.count > dropCount) row.count = row.count - dropCount;
  else inv.removeItem(s, space, slot);
  const d = dungeon.state(s);
  if (d && dungeon.active(s)) {
    const obj = nextDropObj(s);
    dropSnap.obj = obj;
    const notice = writer()
      .u16(P.actorId(ch.id))
      .i16(x).i16(y)
      .u16(obj)
      .u32(dropSnap.itemId)
      .u8(dropSnap.upgrade)
      .u32(dropSnap.wireCount)
      .u16(dropSnap.durability)
      .u32(dropSnap.enchantCard)
      .u8(dropSnap.amplifyType)
      .u16(dropSnap.amplifyValue)
      .u32(0);
    if (d.leaderSid) {
      server.post(d.leaderSid, 'drops', 'registerDrop', dropSnap, s.id, dungeon.bytesToArray(notice.toBytes()));
      s.notify(dungeon.N.DROP_ITEM, notice);
    } else {
      if (!d.drops) d.drops = {};
      d.drops[obj] = dropSnap;
      dungeon.sendToRun(s, dungeon.N.DROP_ITEM, notice);
    }
  }
  require('quests').sendQuestList(s);
  s.reply(P.C2S.DROP_ITEM, writer().u8(1).u8(tab).u16(slot).u32(dropCount));
}

/** 队长线程：登记队员丢回地面的掉落并转发 0:40 给其他成员。 */
function registerDrop(s, drop, exceptSid, noticeBytes) {
  const dungeon = require('dungeon');
  const d = dungeon.state(s);
  if (!d || !drop) return;
  if (!d.drops) d.drops = {};
  d.drops[drop.obj] = drop;
  dungeon.relayExcept(s, exceptSid, dungeon.N.DROP_ITEM, noticeBytes);
}

module.exports = {
  isGoldItem, nextDropObj, writeDrop, rollForKill, rollClearCardA12, rollWorldDropA12,
  getGlobalRates, setGlobalRates, getAccountRates, setAccountRates, effectiveRates,
  scaleRarityThresholds, hellDropTable, rollHellDrops,
  objectDropTable, dungeonObjectPools, mapSpecialObjects, rollRoomObjectDrops,
  partyQuestKill, questEnemyRewardItems, grantQuestKillItems, pickup, grant, grantPickup, restoreDrop, registerDrop, dropItem,
};
