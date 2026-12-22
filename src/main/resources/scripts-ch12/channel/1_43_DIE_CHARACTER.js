// @kind protocol
// @scope channel
// @cls 1
// @id 43
// @name DIE_CHARACTER
// @title 角色死亡
// @category 副本
// @desc 请求：u16 x + u16 y。回 1:43 {1}，发 0:32 {u16 actor, u8 0}（复活倒计时，C# HandleDieUser），记录死亡状态供 44 复活币判断。

function handle(s, pkt) {
  require('combat').dieCharacter(s);
}
