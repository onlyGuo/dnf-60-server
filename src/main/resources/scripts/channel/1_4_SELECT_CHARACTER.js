// @kind protocol
// @scope channel
// @cls 1
// @id 4
// @name SELECT_CHARACTER
// @title 选择角色进入游戏
// @category 角色
// @desc 请求：u8 列表下标（按 displayOrder 排序）。严格按 C# HandleSelectCharac 顺序下发：1:4 选角结果 → 0:24 进城(count 0) → 0:2 mode0 外观 → 0:2 mode1 属性 → 0:13 背包 → 0:270 物品锁 → 1:21 点券 → 0:19 技能 → 0:5 副本 → 0:36 疲劳 → 0:33 虚弱 → 空 0:21 → 0:21 可接任务 → 0:136 解锁输入 → 0:252 GM 鉴权；之后加入城镇多人同步（A12）。选角前：经验补升级、任务整理、疲劳每日重置、虚弱按时间恢复、出生在当前城镇的赛丽亚房间、领取 GM 邮件。

function handle(s, pkt) {
  const P = require('proto');
  if (!s.account) return;
  const index = pkt.u8();
  const list = require('charlist').ordered(s.accountId);
  if (list.length === 0) {
    s.reply(P.C2S.SELECT_CHARACTER, writer().u8(0).u8(1));
    return;
  }
  const target = index < list.length ? list[index] : list[0];
  if (s.ch && s.ch.id !== target.id) {
    require('town').leave(s);
    s.unselectCharacter();
  }
  const ch = s.selectCharacter(target.id);
  s.data.inDungeon = false;
  s.data.questListKey = null;

  const inv = require('inventory');
  const quests = require('quests');
  const fatigue = require('fatigue');

  // ---- 存档整理（全部落库） ----
  if (require('exp').normalize(ch) > 0) log.info('选角补升级到', ch.level);
  quests.normalize(ch);
  require('skills').normalize(ch);
  inv.ensureCoins(ch);
  fatigue.dailyReset(s, false);
  if (!(ch.fatigueMax > 0)) ch.fatigueMax = pvf.rules.maxFatigue;
  fatigue.recoverByTime(ch);
  const spawn = require('town').loginSpawn(ch);
  ch.village = spawn.village;
  ch.area = spawn.area;
  ch.posX = spawn.x;
  ch.posY = spawn.y;
  require('mail').claimGmMails(s);
  hook('系统邮件', () => require('social').claimSystemMails(s));
  const tutFlags = require('tutorial').flagsForSelect(ch);
  const newbie = !ch.tutorialDone;

  // ---- 1:4 选角结果（C# HandleSelectCharac / A12 select_character.h） ----
  const max = fatigue.maxOf(ch);
  const w = writer().u8(1).u32(ch.id).u32(0).u16(P.actorId(ch.id))
    .u16(Math.min(max, ch.fatigueUsed)).u16(max).u16(ch.fatigueBuff || 0)
    .u8(0) // 增值服务数量
    .u32(Math.max(0, s.account.cera));
  const slots = quests.selectSlots(ch);
  for (let i = 0; i < 10; i++) {
    if (i < slots.length) w.u16(slots[i].questId).u32(slots[i].trigger);
    else w.u16(0xFFFF).u32(0xFFFF);
  }
  const buckets = Array.from(pvf.quests.clearedBuckets(quests.clearedIds(ch)));
  w.u8(buckets.length);
  for (const b of buckets) w.u8(b.index).u32(64).bytes(b.mask);
  w.u8(ch.village).u8(newbie ? 0 : 1).u8(tutFlags.length);
  for (const f of tutFlags) w.u8(f);
  w.u16(0).u16(0).zero(32);
  s.reply(P.C2S.SELECT_CHARACTER, w);

  // ---- 进城与初始化序列 ----
  s.notify(P.S2C.AREA_USERS, writer().u8(ch.village).u8(ch.area).u16(0));
  require('charlist').send(s, 0);
  require('charstats').send(s);
  inv.sendFull(s);
  inv.sendLockList(s);
  require('gm').syncAccount(s);
  require('skills').sendSkillList(s);
  quests.sendDungeonList(s);
  fatigue.sendFatigue(s);
  fatigue.sendStamina(s);
  fatigue.startTownTicker(s);
  quests.sendEmptyList(s);
  quests.sendQuestList(s, true);
  s.notify(P.S2C.UNLOCK_INPUT);
  require('gm').sendAuth(s);
  // 仓库/金库内容放在 C# 已验证的进游戏序列之后下发
  hook('仓库/金库', () => require('cargo').sendAll(s));
  require('town').join(s);
  hook('社交上线', () => require('social').onEnterGame(s));
  log.info('进入游戏', ch.name, 'Lv' + ch.level, '城镇', ch.village, '区域', ch.area);
}

/** 可选模块钩子：单个模块出错只记日志，不影响进入游戏。 */
function hook(name, fn) {
  try { fn(); } catch (e) { log.error('选角钩子出错 [' + name + ']', e); }
}
