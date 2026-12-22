// @kind library
// @name tower
// @title 死亡之塔
// @category 副本
// @desc 死亡之塔（A12 handlers/tower.cpp）：169 DEATHTOWER_STAGE_COMMAND 楼层阶段状态机（AdvanceTowerStage：只能前进到 1 或 2，2 需要当前房间已清），[death tower map indexes] 读取。换层（A12 0:155 + BuildTutorialStartMap）、塔排行 0:156 / 奖励 0:157 尚未移植，死亡之塔副本按普通副本房间流程运行。

'use strict';

const P = require('proto');

/**
 * 读取 .dgn 的 [death tower map indexes]（A12 ReadTowerMaps）：首个数为层数 n，后跟 n 对 (层号 1..n, 地图编号)。
 * @param {number} dungeonId
 * @returns {number[]} 按层排列的地图编号，不是死亡之塔返回空数组
 */
function towerMaps(dungeonId) {
  const def = pvf.dungeons.get(dungeonId);
  if (!def || !def.isTower) return [];
  try {
    const sc = pvf.script(def.path.indexOf('/') >= 0 ? def.path : 'dungeon/' + def.path);
    const node = sc && sc.get('[death tower map indexes]');
    if (!node) return [];
    const v = Array.from(node.nums());
    const count = v[0] | 0;
    if (count <= 0 || v.length !== 1 + count * 2) return [];
    const maps = new Array(count).fill(0);
    for (let i = 1; i < v.length; i += 2) if (v[i] >= 1 && v[i] <= count) maps[v[i] - 1] = v[i + 1];
    return maps.every(m => m > 0) ? maps : [];
  } catch (e) {
    return [];
  }
}

/**
 * 楼层阶段推进（A12 AdvanceTowerStage）：当前 ≤2，请求只能为 1 或 2，请求 2 时当前房间必须已清理；阶段只增不减。
 * @param {number} current
 * @param {number} request
 * @param {boolean} cleared
 * @returns {number} 新阶段，-1 表示拒绝
 */
function advanceStage(current, request, cleared) {
  if (current > 2 || (request !== 1 && request !== 2) || (request === 2 && !cleared)) return -1;
  return Math.max(current, request);
}

/**
 * 169 DEATHTOWER_STAGE_COMMAND：请求 u8 阶段。死亡之塔副本内、角色未死亡时按 advanceStage 推进，成功回 {1}，否则 {0, 19}（A12）。
 * @param {Session} s
 * @param {number} stage
 */
function stageCommand(s, stage) {
  const dungeon = require('dungeon');
  const d = dungeon.state(s);
  let ok = false;
  if (dungeon.active(s) && d.tower && !d.dead) {
    const room = dungeon.currentRoom(s);
    const next = advanceStage(d.towerStage || 0, stage, room ? room.isCleared() : false);
    if (next >= 0) { d.towerStage = next; ok = true; }
  }
  s.reply(P.C2S.DEATHTOWER_STAGE_COMMAND || 169, ok ? writer().u8(1) : writer().u8(0).u8(19));
  log.info('死亡之塔阶段', stage, ok ? '接受' : '拒绝');
}

module.exports = { towerMaps, advanceStage, stageCommand };
