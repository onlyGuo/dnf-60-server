// @kind protocol
// @scope channel
// @cls 1
// @id 49
// @name SET_PLAY_RESULT
// @title 上报通关评分
// @category 副本
// @desc 请求（≥22 字节）：偏移 12 u32 队伍分、偏移 20 u16 评分码（30 F … 105 SSS）、偏移 24 u32 个人分。回 1:49 {1}；Boss 已死时发 0:35 通关结算（经验、免费卡入包、黄金卡费用），持久化通关次数/最佳评分/最短时间/难度解锁（0:5），完成通关类任务（1:35）（C# HandleClearRankReport + SendClearDungeon）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  require('settlement').playResult(s, pkt);
}
