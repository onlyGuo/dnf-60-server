// @kind protocol
// @scope channel
// @cls 1
// @id 61
// @name RES_PVP_RANK
// @title 决斗成绩上报
// @category 决斗
// @desc 请求（A12 Report，66 字节）：[22..53] 8×u32 得分项（求和为成绩）、[58..61] u32 战斗毫秒，其余字段未解析。收到 0:49 后上报；全员上报（或 5 秒超时）后结算：每人 0:48 战绩 {u32 胜, u32 负, u32 决斗经验, u32 段位下限, u32 上限, u8 段位, u8 0} 与 0:47 结算，胜点/段位/经验写入存档。失败 1:61 {0, 错误}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  if (pkt.length() < 66) { s.reply(61, writer().u8(0).u8(19)); return; }
  const scores = [];
  pkt.seek(22);
  for (let i = 0; i < 8; i++) scores.push(pkt.u32());
  pkt.seek(58);
  const elapsed = pkt.u32();
  const code = require('pvp').request(s, 'report', { scores, elapsed }, 61);
  if (code > 0) s.reply(61, writer().u8(0).u8(code));
}
