// @kind protocol
// @scope channel
// @cls 1
// @id 73
// @name CARD_SELECT_RIGHT_STATE
// @title 进入翻牌阶段
// @category 副本
// @desc 请求：空。回 1:73 {1, u16 1, u16 0xFFFF ×3}，启动 3950ms 自动翻牌（免费卡未翻时随机翻开，发 1:74）与随后 60s 自动回城（C# HandleCardSelectRightState）。

function handle(s, pkt) {
  require('settlement').cardRightState(s);
}
