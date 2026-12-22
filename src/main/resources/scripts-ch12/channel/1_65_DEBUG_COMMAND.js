// @kind protocol
// @scope channel
// @cls 1
// @id 65
// @name DEBUG_COMMAND
// @title 游戏内 GM 命令
// @category GM
// @desc 请求（A12 Handle_DEBUG_COMMAND）：u8 子命令 + 参数（0/1/2/4 无参数；3 u8 1 + u8 转职；5 u8 技能 + u8 等级；6 u32 物品(0 金币/1 复活币/2 胜点) + u32 数量；7 u8 等级；12/23 u32 长度 + 名字；本服扩展 100 u32 经验、101 u8 城镇 + u8 区域 + u16 x + u16 y）。仅 GM 账号（s.isGm）；回 0:12 系统提示 + 1:65 {成功, 子命令}。见 lib/gmcmd。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  require('gmcmd').handle(s, pkt);
}
