// @kind protocol
// @scope channel
// @cls 1
// @id 75
// @name EPLP_COMMAND
// @title 通关后指令
// @category 副本
// @desc 请求：u8 动作（1 确认、2 悬停）+ u8 指令（0 再次挑战、1 选择其他地下城、2 返回城镇）。回 1:75 {1, 动作, 指令}；确认后 0/1 结束本次运行，1 在 750ms 后打开当前区域的地下城选择（问题 #8），2 在 1 秒后回城并发 0:5（C# HandleDungeonAfterClearCmd）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const action = pkt.u8();
  const cmd = pkt.u8();
  require('dungeon').afterClear(s, action, cmd);
}
