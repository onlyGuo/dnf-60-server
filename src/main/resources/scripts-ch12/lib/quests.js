// @kind library
// @name quests
// @title 任务
// @category 公共库
// @desc 可接任务 0:21（pvf.quests.available，差量/强制）、接受/进度/放弃/完成核心逻辑（C# HandleQuest*，协议脚本与 gm 共用）、奖励发放、隐藏副本解锁持久化（问题 #15）、全部完成（问题 #14）；副本击杀计数 huntKill（A12 权威计数 + 35 号上报抵消）与通关条件 clearDungeon（问题 #12/#16）。

'use strict';

const P = require('proto');

/** character_quests.state：1 进行中、2 已完成。progress 存 trigger（C# Active[questId] 的值）。 */
const ACTIVE = 1;
const CLEARED = 2;
/** 废弃任务 1（C# 选角时移除）。 */
const DEPRECATED_QUEST = 1;
/** 新手任务「与赛丽亚的初次见面」。 */
const TUTORIAL_QUEST = 1016;

/**
 * 进行中的任务行。
 * @param {Character} ch
 * @returns {QuestRow[]}
 */
function activeRows(ch) {
  return ch.quests.list().filter(r => r.state === ACTIVE);
}

/** @returns {number[]} 进行中的任务编号 */
function activeIds(ch) {
  return activeRows(ch).map(r => r.questId);
}

/** @returns {number[]} 已完成的任务编号 */
function clearedIds(ch) {
  return ch.quests.list().filter(r => r.state === CLEARED).map(r => r.questId);
}

/**
 * 当前可接任务编号（规则同 C# GetAvailableQuestIds，含 [event] 任务：问题 #12/#16）。
 * @param {Character} ch
 * @returns {number[]}
 */
function availableIds(ch) {
  return Array.from(pvf.quests.availableIds(ch.job, ch.growType, ch.level, clearedIds(ch), activeIds(ch)));
}

/**
 * 发送可接任务列表（cls=0 id=21）：u8 等级 + u16 数量 + N×u16 任务编号。
 * 与上次下发的集合相同且非 force 时不发（C#：重复发送会清掉客户端白色 N 图标）。
 * 上次下发的集合只是客户端界面状态，存 s.data（断线即失效，不需要持久化）。
 * @param {Session} s
 * @param {boolean} [force=false] 强制下发（选角、完成任务后，问题 #11）
 * @returns {boolean} 是否发送
 */
function sendQuestList(s, force) {
  const ch = s.ch;
  if (!ch) return false;
  const avail = availableIds(ch);
  const key = avail.join(',');
  if (!force && s.data.questListKey === key) return false;
  s.data.questListKey = key;
  const w = writer().u8(ch.level).u16(avail.length);
  for (const id of avail) w.u16(id);
  s.notify(P.S2C.ACCEPTABLE_QUEST_LIST, w);
  return true;
}

/**
 * 发送空的可接任务列表（C# 选角时先发空表清 dword_1063C30+619h，再发真实列表点亮 HUD 图标）。
 * @param {Session} s
 */
function sendEmptyList(s) {
  s.data.questListKey = null;
  s.notify(P.S2C.ACCEPTABLE_QUEST_LIST, writer().u8(s.ch.level).u16(0));
}

/**
 * 任务关联的副本（[int data][0]，任务类型含 clear/dungeon 且副本存在）——C# HandleQuestAccept 的隐藏副本解锁判定。
 * @param {QuestDef} q
 * @returns {number} 副本编号，0 表示无
 */
function linkedDungeon(q) {
  if (!q || !q.intData || q.intData.length < 1) return 0;
  const id = q.intData[0];
  if (!(id > 0 && id < 10000)) return 0;
  const t = String(q.questType || '').toLowerCase();
  if (t.indexOf('clear') < 0 && t.indexOf('dungeon') < 0) return 0;
  return pvf.dungeons.exists(id) ? id : 0;
}

/**
 * 解锁副本（持久化：character_dungeons 行 + flags 'dungeon_open'），问题 #15。
 * @param {Character} ch
 * @param {number} dungeonId
 * @returns {boolean} 是否新解锁
 */
function unlockDungeon(ch, dungeonId) {
  let changed = false;
  if (!ch.dungeons.has(dungeonId)) {
    ch.dungeons.put([dungeonId], { maxDifficulty: 0 });
    changed = true;
  }
  if (!ch.flags.has('dungeon_open', dungeonId)) {
    ch.flags.set('dungeon_open', dungeonId, 1);
    changed = true;
  }
  return changed;
}

/**
 * 发送副本难度列表（cls=0 id=5，C# SendDungeonClearList）：u16 数量 + N×(u16 副本, u8 最高难度)。
 * 包含 character_dungeons 全部行与 flags 'dungeon_open'（隐藏副本）。
 * @param {Session} s
 */
function sendDungeonList(s) {
  const ch = s.ch;
  const map = new Map();
  for (const r of ch.dungeons.list()) if (r.dungeonId > 0) map.set(r.dungeonId, r.maxDifficulty);
  for (const id of ch.flags.list('dungeon_open')) if (!map.has(Number(id))) map.set(Number(id), 0);
  const ids = Array.from(map.keys()).sort((a, b) => a - b);
  const w = writer().u16(ids.length);
  for (const id of ids) w.u16(id).u8(map.get(id));
  s.notify(P.S2C.DUNGEON_CLEAR_LIST, w);
}

/**
 * 选角时的任务存档整理（C# HandleSelectCharac）：移除废弃任务 1、移除不匹配职业或废弃的进行中任务、
 * 新手角色补 1016、按进行中任务补解锁隐藏副本。不发包。
 * @param {Character} ch
 */
function normalize(ch) {
  if (ch.quests.has(DEPRECATED_QUEST) && ch.quests.get(DEPRECATED_QUEST).state === ACTIVE) ch.quests.remove(DEPRECATED_QUEST);
  for (const r of activeRows(ch)) {
    const q = pvf.quests.get(r.questId);
    if (q && (q.isUnused || !pvf.quests.matchesJob(q, ch.job, ch.growType))) ch.quests.remove(r.questId);
    else if (q) {
      const d = linkedDungeon(q);
      if (d) unlockDungeon(ch, d);
    }
  }
  // A12: do NOT pre-grant post-tutorial quest 1016 while tutorialDone=0 (1016 is granted on tutorial finish / in Seria room)
}

/**
 * 选角包里的进行中任务（最多 10 个：u16 任务 + u32 trigger，空位 0xFFFF/0xFFFF）。
 * @param {Character} ch
 * @returns {Array<{questId:number, trigger:number}>}
 */
function selectSlots(ch) {
  return activeRows(ch).slice(0, 10).map(r => ({ questId: r.questId, trigger: Number(r.progress) >>> 0 }));
}

/**
 * 接受任务（C# HandleQuestAccept）。写入初始 trigger、解锁关联隐藏副本、发放 [depend give item]。
 * @param {Session} s
 * @param {number} questId
 * @returns {{ok:boolean, trigger?:number, given?:Array<{slot:number,itemId:number,count:number}>, dungeonUnlocked?:boolean}}
 *   ok=false 表示已完成的非重复任务（C# 不回包，只刷新列表）
 */
function accept(s, questId) {
  const ch = s.ch;
  const q = pvf.quests.get(questId);
  const repeat = !!(q && q.isRepeatable());
  const row = ch.quests.get(questId);
  if (row && row.state === CLEARED && !repeat) return { ok: false };
  const trigger = q ? Number(pvf.quests.initialTrigger(q)) : 1;
  ch.quests.put([questId], { state: ACTIVE, progress: trigger });
  let dungeonUnlocked = false;
  const d = linkedDungeon(q);
  if (d) dungeonUnlocked = unlockDungeon(ch, d);
  const given = [];
  if (q) {
    const inv = require('inventory');
    for (const gi of q.dependGiveItems) {
      const row2 = inv.addItem(s, gi.itemId, gi.count);
      if (row2) given.push({ slot: row2.slot, itemId: gi.itemId, count: gi.count });
    }
  }
  return { ok: true, trigger, given, dungeonUnlocked };
}

/**
 * 上报进度（C# HandleQuestProgress）：pvf.quests.applyProgressFlag。已完成的非重复任务忽略。
 * @param {Session} s
 * @param {number} questId
 * @param {number} flag 客户端进度标志
 * @returns {number} 新 trigger（任务已完成返回 -1）
 */
function progress(s, questId, flag) {
  const ch = s.ch;
  const q = pvf.quests.get(questId);
  const row = ch.quests.get(questId);
  if (row && row.state === CLEARED && !(q && q.isRepeatable())) return -1;
  const cur = row && row.state === ACTIVE ? Number(row.progress) : (q ? Number(pvf.quests.initialTrigger(q)) : 0);
  // 副本击杀已由服务端计数（huntKill，A12 权威计数）：客户端随后为同一击杀上报的递减标志在这里抵消，避免重复扣减
  if (row && row.state === ACTIVE && consumeKillCredit(s, questId, flag, cur)) return cur;
  const next = Number(pvf.quests.applyProgressFlag(cur, flag));
  ch.quests.put([questId], { state: ACTIVE, progress: next });
  return next;
}

// ============================================================================
// 副本任务计数（问题 #12/#16，A12 AdvanceQuestObjective；副本开发者追加）
// ============================================================================

/** 递减标志对应的计数行（C# ApplyProgressFlag：0/16 → c0、32 → c1、64 → c2，其它按 c0→c1→c2 第一个非 0）。 */
function flagRow(flag, cur) {
  if (flag === 0 || flag === 16) return 0;
  if (flag === 32) return 1;
  if (flag === 64) return 2;
  const c = [cur & 0x1FF, (cur >> 9) & 0x1FF, (cur >> 18) & 0x1FF];
  for (let i = 0; i < 3; i++) if (c[i] > 0) return i;
  return 0;
}

/** 抵消一次服务端已计数的击杀（s.data.questKillCredit[任务][行]），成功返回 true。flag 1（条件失效）不抵消。 */
function consumeKillCredit(s, questId, flag, cur) {
  if (flag === 1) return false;
  const credits = s.data && s.data.questKillCredit;
  const c = credits && credits[questId];
  if (!c) return false;
  const rowIdx = flagRow(flag, cur);
  if (c[rowIdx] > 0) { c[rowIdx]--; return true; }
  return false;
}

/**
 * 副本内击杀怪物推进 [hunt monster] 任务（A12 AdvanceQuestObjective：[int data] 每 4 个一组 [副本(-1 任意), 最低难度(-1 任意),
 * 怪物, 数量]，trigger 为每组 9 位的剩余数量）。写入 character_quests.progress（持久化），并记一次抵消额度，
 * 客户端随后上报的 35 号同一递减不再重复扣。
 * @param {Session} s
 * @param {number} monsterId
 * @param {number} dungeonId
 * @param {number} difficulty
 * @param {number} [enemyType=1] 1 = 普通怪物（A12：[hunt monster] 只统计 enemyType 1）
 * @returns {Array<{questId:number, trigger:number}>} 变化的任务
 */
function huntKill(s, monsterId, dungeonId, difficulty, enemyType) {
  const ch = s.ch;
  const out = [];
  const et = enemyType == null ? 1 : (enemyType | 0);
  if (!ch || (et !== 1 && et !== 2)) return out;
  for (const r of activeRows(ch)) {
    const q = pvf.quests.get(r.questId);
    if (!q) continue;
    const t = String(q.questType || '').toLowerCase();
    const isHuntMonster = t.indexOf('hunt monster') >= 0;
    const isHuntEnemy = t.indexOf('hunt enemy') >= 0;
    if (!isHuntMonster && !isHuntEnemy) continue;
    if (isHuntMonster && et !== 1) continue;
    const width = isHuntEnemy ? 5 : 4;
    const data = Array.from(q.intData);
    let progressNow = Number(r.progress) >>> 0;
    if (!progressNow) continue;
    let changed = false;
    for (let i = 0; i + width - 1 < data.length && i / width < 3; i += width) {
      if (data[i] !== -1 && data[i] !== dungeonId) continue;
      if (data[i + 1] !== -1 && difficulty < data[i + 1]) continue;
      if (data[i + 2] !== monsterId) continue;
      if (isHuntEnemy && data[i + 3] !== et) continue;
      const shift = 9 * (i / width);
      if (((progressNow >>> shift) & 0x1FF) > 0) {
        progressNow -= (1 << shift);
        changed = true;
        if (!s.data.questKillCredit) s.data.questKillCredit = {};
        const c = s.data.questKillCredit[r.questId] || (s.data.questKillCredit[r.questId] = [0, 0, 0]);
        c[i / width]++;
      }
    }
    if (changed) {
      r.progress = progressNow;
      out.push({ questId: r.questId, trigger: progressNow });
    }
  }
  return out;
}

/**
 * 通关时完成 [clear map] / [condition under clear] 任务（C# SendClearDungeon：[int data][0] 为该副本且 trigger 非 0 时置 0）。
 * 不发包，调用方按 C# 回 1:35 {1, 任务, u32 0}。
 * @param {Session} s
 * @param {number} dungeonId
 * @param {number} difficulty
 * @returns {number[]} 完成条件的任务编号
 */
function clearDungeon(s, dungeonId, difficulty, inst) {
  const ch = s.ch;
  const out = [];
  for (const r of activeRows(ch)) {
    if (!Number(r.progress)) continue;
    const q = pvf.quests.get(r.questId);
    if (!q || q.intData.length < 1) continue;
    const t = String(q.questType || '').toLowerCase();
    const isCondClear = t.indexOf('condition under clear') >= 0;
    const isClearMap = t.indexOf('clear map') >= 0;
    if (!isCondClear && !isClearMap) continue;
    let matched = q.intData[0] === dungeonId;
    // A12 [clear map]（如 4307 G.S.D亲自出马）：intData[0] 可能是目标地图编号（如 1619），而非副本编号（11）
    if (!matched && isClearMap && inst && inst.rooms) {
      const targetMap = Number(q.intData[0]);
      const hasMap = Array.from(inst.rooms).some(rm => rm && Number(rm.mapId) === targetMap);
      if (hasMap) {
        let diffOk = true;
        if (q.path) {
          const raw = String(pvf.text(q.path) || '').replace(/\/\/[^\r\n]*/g, '');
          const di = raw.match(/\[dungeon info\]\s+(\d+)\s+(-?\d+)/i);
          if (di) {
            const reqDg = parseInt(di[1], 10);
            const reqDiff = parseInt(di[2], 10);
            diffOk = reqDg === dungeonId && (reqDiff < 0 || difficulty >= reqDiff);
          }
        }
        matched = diffOk;
      }
    }
    if (!matched) continue;
    r.progress = 0;
    out.push(r.questId);
  }
  return out;
}

/**
 * 放弃任务（C# HandleQuestAbandon）。
 * @param {Session} s
 * @param {number} questId
 * @returns {boolean} 是否存在进行中的该任务
 */
function abandon(s, questId) {
  const row = s.ch.quests.get(questId);
  if (!row || row.state !== ACTIVE) return false;
  s.ch.quests.remove(questId);
  return true;
}

/**
 * 完成任务的存档与奖励部分（C# HandleQuestComplete，不发包）：标记完成、[seeking] 扣道具、经验/金币/物品/选择奖励、转职。
 * @param {Session} s
 * @param {number} questId
 * @param {number} [selectIdx=-1] 选择奖励下标（-1 取第一个）
 * @param {number} [repeatCount=1] 重复次数（仅可重复任务，1..100）
 * @returns {Object} {questId, exp, gold, consumed:[{slot,count}], rewards:[row], changed:[row], growTypeChanged, levels}
 */
/**
 * A12 已完成任务位图分组基址（DNF.exe dword_147631C，14 组 × 512 位；A5 仅 10 组且缺少 idx=1 的 22016）。
 */
const A12_BUCKET_BASES = [0, 22016, 512, 1024, 1536, 2048, 2560, 3072, 20480, 3584, 20992, 4096, 21504, 22528];

/**
 * 按 A12 客户端 dword_147631C 构造已完成任务位图分组。
 * @param {number[]} cleared 已完成任务编号数组
 * @returns {Array<{index:number, mask:number[]}>}
 */
function clearedBucketsA12(cleared) {
  if (!cleared || cleared.length === 0) return [];
  const buckets = new Map();
  for (const id of cleared) {
    if (id == null) continue;
    const bit = pvf.quests.mapping(Number(id));
    if (bit < 0) continue;
    for (let b = 0; b < A12_BUCKET_BASES.length; b++) {
      const rel = bit - A12_BUCKET_BASES[b];
      if (rel >= 0 && rel < 512) {
        let mask = buckets.get(b);
        if (!mask) { mask = new Array(64).fill(0); buckets.set(b, mask); }
        mask[rel >> 3] |= (1 << (rel & 7));
        break;
      }
    }
  }
  const indices = Array.from(buckets.keys()).sort((a, b) => a - b);
  return indices.map(index => ({ index, mask: buckets.get(index) }));
}

const CHR_PATHS = {
  0: 'character/swordman/swordman.chr',
  1: 'character/fighter/fighter.chr',
  2: 'character/gunner/gunner.chr',
  3: 'character/mage/mage.chr',
  4: 'character/priest/priest.chr',
  5: 'character/gunner/atgunner.chr',
  6: 'character/thief/thief.chr',
};
const _awkSkillCache = new Map();

/** 解析 .chr 中 [growtype (growType+1)] → [awakening targetAwk] → [awakening skill] 的觉醒赠送技能。 */
function awakeningSkillGrants(job, growType, targetAwk) {
  const key = job + ':' + growType + ':' + targetAwk;
  if (_awkSkillCache.has(key)) return _awkSkillCache.get(key);
  const grants = [];
  const path = CHR_PATHS[job];
  if (path && growType >= 1 && growType <= 4 && targetAwk >= 1 && typeof pvf.text === 'function') {
    const raw = String(pvf.text(path) || '').replace(/\/\/[^\r\n]*/g, '');
    const gTag = '[growtype ' + (growType + 1) + ']';
    const nextGTag = '[growtype ' + (growType + 2) + ']';
    const gs = raw.indexOf(gTag);
    if (gs >= 0) {
      const ge = raw.indexOf(nextGTag, gs + 1);
      const sec = ge >= 0 ? raw.slice(gs, ge) : raw.slice(gs);
      const aTag = '[awakening ' + targetAwk + ']';
      const nextATag = '[awakening ' + (targetAwk + 1) + ']';
      const as = sec.indexOf(aTag);
      if (as >= 0) {
        const ae = sec.indexOf(nextATag, as + 1);
        const blk = ae >= 0 ? sec.slice(as, ae) : sec.slice(as);
        const m = blk.match(/\[awakening skill\]([\s\S]*?)\[\/awakening skill\]/i);
        if (m) {
          const nums = (m[1].match(/\d+/g) || []).map(Number);
          for (let i = 0; i + 1 < nums.length; i += 2) {
            if (nums[i] > 0 && nums[i] < 256 && nums[i + 1] > 0) {
              grants.push({ skillId: nums[i], level: Math.min(255, nums[i + 1]) });
            }
          }
        }
      }
    }
  }
  _awkSkillCache.set(key, grants);
  return grants;
}

/** 副职业 1..4 对应的初始技能（character/expertjob.lst：1 附魔 191、2 炼金 193、3 分解 194、4 控偶 192）。 */
const EXPERT_SKILLS = { 1: 191, 2: 193, 3: 194, 4: 192 };

function completeCore(s, questId, selectIdx, repeatCount, opts) {
  const ch = s.ch;
  const inv = require('inventory');
  const gmForce = !!(opts && opts.gmForce);
  const q = pvf.quests.get(questId);
  const repeatable = !!(q && q.isRepeatable());
  const row = ch.quests.get(questId);
  // 防止重复交付/交付未接取任务：非重复任务已完成，或当前不在进行中，一律拒绝（返回错误码 0x13）
  if ((!repeatable && row && row.state === CLEARED) || !row || row.state !== ACTIVE) {
    return { ok: false, questId, error: 0x13, exp: 0, gold: 0, consumed: [], changed: [], rewards: [], growTypeChanged: false, awakeningChanged: false, expertChanged: false, levels: 0 };
  }
  let rep = Math.max(1, Math.min(100, Math.floor(repeatCount || 1)));
  if (!repeatable) rep = 1;
  const sel = selectIdx == null ? -1 : selectIdx;

  // Check the actual chosen rewards before marking complete or consuming materials.
  const grants = q ? Array.from(q.rewardItems).map(r => ({ itemId: r.itemId, count: r.count })) : [];
  if (q && q.selectRewardItems.length) {
    const a = q.selectRewardItems;
    const g = a[sel >= 0 && sel < a.length ? sel : 0];
    grants.push({ itemId: g.itemId, count: g.count });
  }
  let needed = 0;
  for (const g of grants) if (inv.isArtifact(g.itemId)) needed += Math.max(1,g.count)*rep;
  if (needed && !inv.artifactRoom(ch,needed)) {
    return { ok:false, questId, error:4, exp:0, gold:0, consumed:[], changed:[], rewards:[], levels:0 };
  }

  // 先校验 [seeking] 所需金币（itemId=0）、决斗胜点（itemId=2）或背包物品是否足够（GM 强制完成时跳过材料校验与扣除）
  const isSeeking = !gmForce && !!(q && String(q.questType || '').toLowerCase().indexOf('seeking') >= 0);
  if (isSeeking) {
    const data = q.intData;
    for (let i = 0; i + 1 < data.length; i += 2) {
      const id = Number(data[i]);
      const need = Number(data[i + 1]) * rep;
      if (!(need > 0)) continue;
      if (id === 0) {
        if (inv.gold(s) < need) return { ok: false, questId, error: 0x13, exp: 0, gold: 0, consumed: [], changed: [], rewards: [], growTypeChanged: false, awakeningChanged: false, expertChanged: false, levels: 0 };
      } else if (id === inv.WIN_POINT_ITEM) {
        if (Math.max(0, Number(ch.winPoint || 0)) < need) return { ok: false, questId, error: 0x13, exp: 0, gold: 0, consumed: [], changed: [], rewards: [], growTypeChanged: false, awakeningChanged: false, expertChanged: false, levels: 0 };
      } else if (id > 0) {
        if (inv.countOf(s, id) < need) return { ok: false, questId, error: 0x13, exp: 0, gold: 0, consumed: [], changed: [], rewards: [], growTypeChanged: false, awakeningChanged: false, expertChanged: false, levels: 0 };
      }
    }
  }

  if (!repeatable) ch.quests.put([questId], { state: CLEARED, progress: 0 });
  else ch.quests.remove(questId);

  const consumed = [], changed = [], rewards = [];
  let goldChanged = false, winPointChanged = false;
  if (isSeeking) {
    const data = q.intData;
    for (let i = 0; i + 1 < data.length; i += 2) {
      const id = Number(data[i]);
      const need = Number(data[i + 1]) * rep;
      if (!(need > 0)) continue;
      if (id === 0) {
        inv.addGold(s, -need);
        consumed.push({ slot: 0, count: need });
        goldChanged = true;
      } else if (id === inv.WIN_POINT_ITEM) {
        ch.winPoint = Math.max(0, Number(ch.winPoint || 0) - need);
        consumed.push({ slot: inv.SLOTS.WIN_POINT, count: need });
        winPointChanged = true;
      } else if (id > 0) {
        const r = inv.removeCount(s, id, need);
        for (const c of r.consumed) consumed.push(c);
        for (const c of r.changed) changed.push(c);
      }
    }
  }
  const expReward = q ? Number(pvf.quests.expReward(q, ch.level)) * rep : 0;
  let gold = 0;
  let growTypeChanged = false;
  let awakeningChanged = false;
  let expertChanged = false;
  let wireRewardType = 0;
  let wireRewardVal = 0;
  const grantedSkills = [];
  if (q) {
    const rtype = String(q.rewardType || '[item]').toLowerCase();
    if (rtype.indexOf('awakening') >= 0 && q.rewardRawInts.length > 0 && q.rewardRawInts[0] > 0) {
      const targetAwk = q.rewardRawInts[0];
      ch.awakening = targetAwk;
      awakeningChanged = true;
      wireRewardType = 2;
      wireRewardVal = targetAwk;
      const skills = require('skills');
      const grants = awakeningSkillGrants(ch.job, ch.growType, targetAwk);
      skills.grant(ch, grants);
      for (const g of grants) {
        const sr = ch.skills.get(skills.TREE, g.skillId);
        if (sr) grantedSkills.push({ slot: Number(sr.slot) & 0xFF, skillId: g.skillId, level: sr.level });
      }
    } else if (rtype.indexOf('expert job') >= 0 && q.rewardRawInts.length > 0 && q.rewardRawInts[0] >= 1 && q.rewardRawInts[0] <= 4) {
      const targetExp = q.rewardRawInts[0];
      ch.expertJob = targetExp;
      ch.expertLevel = 1;
      ch.expertExp = 0;
      expertChanged = true;
      wireRewardType = 20;
      wireRewardVal = targetExp;
      const skId = EXPERT_SKILLS[targetExp];
      if (skId) {
        const skills = require('skills');
        skills.grant(ch, [{ skillId: skId, level: 1 }]);
        const sr = ch.skills.get(skills.TREE, skId);
        if (sr) grantedSkills.push({ slot: Number(sr.slot) & 0xFF, skillId: skId, level: sr.level });
      }
    } else if (rtype.indexOf('hell challenge') >= 0) {
      ch.flags.set('hell_open', 1, 1);
      ch.kv.set('hellEnabled', 1);
      wireRewardType = 3;
    } else if (rtype.indexOf('grow type') >= 0 && q.rewardRawInts.length > 0 && q.rewardRawInts[0] >= 0) {
      ch.growType = q.rewardRawInts[0];
      growTypeChanged = true;
      require('skills').grant(ch, Array.from(pvf.jobs.growTypeSkills(ch.job, ch.growType)));
    } else {
      for (const g of grants) {
        if (g.itemId === 0) {
          gold += Number(pvf.quests.goldReward(q, ch.level, g.count)) * rep;
        } else {
          const equip = inv.isEquipment(g.itemId);
          const n = Math.max(1, g.count) * rep;
          const rows = inv.addItems(s, g.itemId, n);
          for (const r of rows) rewards.push({ row: r, count: equip ? 1 : n });
        }
      }
    }
  }
  if (gold > 0) inv.addGold(s, gold);
  const levels = require('exp').addExp(s, expReward, { silent: true });
  return {
    ok: true, questId, exp: expReward, gold, goldChanged, winPointChanged,
    consumed, changed, rewards, growTypeChanged, awakeningChanged, expertChanged,
    wireRewardType, wireRewardVal, grantedSkills, levels,
  };
}

/**
 * 完成任务并下发全部回包（协议 36 与 gm.completeQuest 共用）：1:36 结果 → 0:37 经验 →（转职/觉醒/副职/升级）外观/属性/虚弱/技能 →
 * （金币/胜点变化）0:13 / 0:14 → 强制 0:21（问题 #11：完成后列表立即刷新）。
 */
function complete(s, questId, selectIdx, repeatCount, opts) {
  const r = completeCore(s, questId, selectIdx, repeatCount, opts);
  if (!r.ok) {
    s.reply(P.C2S.FINISH_QUEST, writer().u8(0).u8(r.error || 0x13));
    sendQuestList(s, true);
    return r;
  }
  const inv = require('inventory');
  const w = writer().u8(1).u16(questId).u8(0).u32(r.exp);
  const consumed = r.consumed.slice(0, 250);
  w.u8(consumed.length);
  for (const c of consumed) w.u8(0).u16(c.slot).u32(c.count);
  if (r.wireRewardType === 2 || r.wireRewardType === 20) {
    w.u8(r.wireRewardType).u8(r.wireRewardVal).u8(r.grantedSkills.length);
    for (const sk of r.grantedSkills) w.u8(sk.slot).u8(sk.skillId).u8(sk.level);
    w.u8(0); // tree 1 count = 0
  } else if (r.wireRewardType === 3) {
    w.u8(3);
  } else {
    w.u8(0);
    // 1:36 has no tab field. Slot 140 on tab 0 belongs to quest items.
    // Deliver pet gear via the ordinary tab-aware inventory notification.
    const rewards = r.rewards.filter(x => x.row.space !== inv.SPACE.CREATURE).slice(0, 250);
    w.u8(rewards.length);
    for (const x of rewards) {
      w.u16(x.row.slot).u32(x.row.itemId).u32(inv.isEquipment(x.row.itemId) ? inv.wireCount(x.row) : x.count)
        .u8(x.row.upgrade || 0).u16(x.row.durability || 0);
    }
  }
  s.reply(P.C2S.FINISH_QUEST, w);
  const gear = r.rewards.filter(x => x.row.space === inv.SPACE.CREATURE).map(x => x.row);
  if (gear.length) inv.sendChanged(s,gear,false);
  const exp = require('exp');
  exp.sendExpUp(s);
  if (r.winPointChanged) inv.sendDelta(s, [inv.winPointRow(s)]);
  if (r.expertChanged) require('expert').sendInfo(s);
  if (r.growTypeChanged || r.awakeningChanged || r.expertChanged || r.levels > 0) {
    if (r.growTypeChanged || r.awakeningChanged || r.expertChanged) require('charlist').send(s, 0);
    require('charstats').send(s);
    if (!P.inDungeon(s)) require('fatigue').sendStamina(s);
    require('skills').sendSkillList(s);
  }
  if (r.gold > 0 || r.goldChanged) inv.sendFull(s);
  sendQuestList(s, true);
  return r;
}

/**
 * 完成全部进行中的任务（GM 问题 #14），奖励照常发放（跳过材料不足阻断）。
 * @param {Session} s
 * @returns {number[]} 完成的任务编号
 */
function completeAll(s) {
  const ids = activeIds(s.ch);
  for (const id of ids) complete(s, id, -1, 1, { gmForce: true });
  return ids;
}

module.exports = {
  ACTIVE, CLEARED, TUTORIAL_QUEST, activeRows, activeIds, clearedIds, clearedBucketsA12, availableIds, sendQuestList, sendEmptyList,
  linkedDungeon, unlockDungeon, sendDungeonList, normalize, selectSlots, accept, progress, abandon, completeCore,
  complete, completeAll, huntKill, clearDungeon,
};
