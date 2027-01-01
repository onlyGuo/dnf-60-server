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
  const r = P.a12Decrypt(pkt);
  const index = r.u8();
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
  inv.normalizeArtifacts(s);
  inv.clearTowerItems(s, false);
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
  // A12: 使用 DNF.exe dword_147631C 的 14 组基址（A5 只有 10 组且缺少 idx=1 的 22016）
  const buckets = quests.clearedBucketsA12(quests.clearedIds(ch));
  w.u8(buckets.length);
  for (const b of buckets) w.u8(b.index).u32(64).bytes(b.mask);
  w.u8(ch.village).u8(newbie ? 0 : 1).u8(tutFlags.length);
  for (const f of tutFlags) w.u8(f);
  w.u16(0).u16(0).zero(32);
  s.reply(P.C2S.SELECT_CHARACTER, w);

  // ---- 进城与初始化序列（A12 顺序：先角色/背包/技能/任务，再 0:24 进城 + 0:136 解锁/触发新手引导） ----
  inv.sendFull(s);
  inv.sendLockList(s);
  require('charlist').send(s, 0);
  require('charstats').send(s);
  require('skills').sendSkillList(s);
  quests.sendDungeonList(s);
  fatigue.sendFatigue(s);
  if (ch.stamina < 100) fatigue.sendStamina(s); // A12: 0:33 at stamina=100 flips tutorial stage 0->31!
  fatigue.startTownTicker(s);
  quests.sendEmptyList(s);
  quests.sendQuestList(s, true);
  // A12: 0:24 must include self (UserNumber >= 1), otherwise CNRDStage::setScrollBasisObject is NOT EXIST
  // and neither the character sprite nor arrow-key movement works in Seria's room.
  require('town').enterTown(s, ch.village, ch.area, ch.posX, ch.posY, ch.direction == null ? 5 : ch.direction);
  s.notify(P.S2C.USER_STATE, writer().u8(1).u16(P.actorId(ch.id)).u8(0));
  s.notify(P.S2C.UNLOCK_INPUT);
  // A12: 仅同步个人仓库（space 2），跳过未确认的账号金库 space 12
  hook('个人仓库', () => require('cargo').sendCargo(s));
  if (Number(ch.expertJob) === 1) hook('附魔师配方', () => require('expert').sendInfo(s));
  require('town').join(s);
  // 同步账号当前有效的契约（霸王/达人等），使重登后契约图标与效果保持。
  try { require('cashshop').sendPremiums(s); } catch (e) { log.error('契约同步出错', e); }
  fatigue.apEvent(s,'login');
  hook('社交上线', () => require('social').onEnterGame(s));
  log.info('进入游戏', ch.name, 'Lv' + ch.level, '城镇', ch.village, '区域', ch.area);
}

/** 可选模块钩子：单个模块出错只记日志，不影响进入游戏。 */
function hook(name, fn) {
  try { fn(); } catch (e) { log.error('选角钩子出错 [' + name + ']', e); }
}

