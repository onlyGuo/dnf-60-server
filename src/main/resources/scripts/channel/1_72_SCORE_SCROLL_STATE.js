// @kind protocol
// @scope channel
// @cls 1
// @id 72
// @name SCORE_SCROLL_STATE
// @title 评分滚动结束
// @category 副本
// @desc 请求：空。回 1:72 {1}（C#）。

function handle(s, pkt) {
  require('settlement').scoreScroll(s);
}
