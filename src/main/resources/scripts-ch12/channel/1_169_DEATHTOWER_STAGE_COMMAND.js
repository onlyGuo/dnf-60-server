// @kind protocol
// @scope channel
// @cls 1
// @id 169
// @name DEATHTOWER_STAGE_COMMAND
// @title 死亡之塔阶段
// @category 副本
// @desc 请求：u8 阶段（1 开始、2 完成，2 要求当前房间已清）。死亡之塔/迷妄之塔副本内按 A12 AdvanceTowerStage 推进，回 {1} 或 {0, 19}；换层见 1:48，APC 决斗胜点与塔结算奖励见 lib/tower。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  require('tower').stageCommand(s, pkt.u8());
}
