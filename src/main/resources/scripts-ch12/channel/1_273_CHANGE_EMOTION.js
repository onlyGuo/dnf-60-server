// @kind protocol
// @scope channel
// @cls 1
// @id 273
// @name CHANGE_EMOTION
// @title 表情
// @category 社交
// @desc 请求（A12 Handle_CHANGE_EMOTION）：u16 表情编号（etc/emotionexpressiondata.etc 中 type ≠ 2）。成功存 ch.kv 'emotion'，回 1:273 {1, u16 表情} 并推外观 0:2；失败 {0, 1}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  require('social').changeEmotion(s, pkt.u16());
}
