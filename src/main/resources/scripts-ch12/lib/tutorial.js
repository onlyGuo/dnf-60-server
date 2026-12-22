// @kind library
// @name tutorial
// @title 新手引导
// @category 公共库
// @desc 新手引导标志（ch.flags 'tutorial'，C# character_tutorials）、选角包中的标志列表、153 号标志变更与 flag 31 教程结束返回赛丽亚房间（C# HandleChangeTutorialFlag）。

'use strict';

const P = require('proto');

const KIND = 'tutorial';
/** 已完成教程的老角色没有 30 号标志时补齐的默认集合（C# GetCharacTutorialFlags）。 */
const DONE_DEFAULTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 30, 31, 33];
/** 教程结束标志。 */
const FLAG_FINISH = 31;

/**
 * 选角包中的教程标志（升序，最多 200 个）。新手角色（tutorialDone=0）返回空表，客户端会自动进入教程副本。
 * @param {Character} ch
 * @returns {number[]}
 */
function flagsForSelect(ch) {
  if (!ch.tutorialDone) return [];
  if (!ch.flags.has(KIND, 30)) for (const f of DONE_DEFAULTS) ch.flags.set(KIND, f, 1);
  return Array.from(ch.flags.list(KIND)).map(Number).filter(f => f >= 0 && f <= 255).slice(0, 200);
}

/**
 * 设置标志（去重）。flag 31 同时标记教程完成并补 30 号。
 * @param {Character} ch
 * @param {number} flagId 0..250
 * @returns {boolean} 是否新增
 */
function setFlag(ch, flagId) {
  if (flagId < 0 || flagId > 250 || ch.flags.has(KIND, flagId)) return false;
  ch.flags.set(KIND, flagId, 1);
  if (flagId === FLAG_FINISH) {
    ch.tutorialDone = 1;
    ch.flags.set(KIND, 30, 1);
  }
  return true;
}

/**
 * 教程结束（flag 31）：回到赛丽亚房间、1016 任务置为可交付（trigger 0）、关漫画 0:176、离开教程副本 0:34、
 * 0:24 进城、1:35 任务进度、强制 0:21、0:136 解锁输入（C# HandleChangeTutorialFlag）。
 * @param {Session} s
 */
function finish(s) {
  const ch = s.ch;
  const quests = require('quests');
  const dungeon = require('dungeon');
  ch.tutorialDone = 1;
  const wasInDungeon = !!s.data.inDungeon;
  dungeon.endRun(s);
  const q = ch.quests.get(quests.TUTORIAL_QUEST);
  if (!q || q.state !== quests.CLEARED) ch.quests.put([quests.TUTORIAL_QUEST], { state: quests.ACTIVE, progress: 0 });
  if (ch.quests.has(1) && ch.quests.get(1).state === quests.ACTIVE) ch.quests.remove(1);
  s.notify(P.S2C.COMIC_CUT, writer().u8(0));
  // A12: do NOT send empty 0:34 (0:34 reads 7 bytes in DNF_test.exe). Return via 0:9 disband + 0:24 enterTown + 0:3 state=0.
  if (wasInDungeon) dungeon.sendDisbandParty(s);
  const g = pvf.towns.gateArea(1);
  require('town').enterTown(s, 1, g.area, g.x, g.y, 5);
  s.notify(P.S2C.USER_STATE, writer().u8(1).u16(P.actorId(ch.id)).u8(0));
  require('charlist').send(s, 0);
  require('charstats').send(s);
  const row = ch.quests.get(quests.TUTORIAL_QUEST);
  if (row && row.state === quests.ACTIVE) s.reply(P.C2S.SET_QUEST_TRIGGER, writer().u8(1).u16(quests.TUTORIAL_QUEST).u32(0));
  quests.sendQuestList(s, true);
  s.notify(P.S2C.UNLOCK_INPUT);
  require('town').join(s);
  log.info('A12 tutorial.finish returned to Seria room wasInDungeon=' + wasInDungeon);
}

module.exports = { KIND, DONE_DEFAULTS, FLAG_FINISH, flagsForSelect, setFlag, finish };
