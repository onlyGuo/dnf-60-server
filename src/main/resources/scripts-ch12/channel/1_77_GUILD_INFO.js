// @kind protocol
// @scope channel
// @cls 1
// @id 77
// @name GUILD_INFO
// @title 公会信息
// @category 公会
// @desc A12 packet_ids 有 GUILD_INFO 77 但不分发。本服收到时重发 0:139 职位、0:70 公会信息与 1:70 在线成员（同上线同步），不回 1:77。未在 DNF_test.exe 实测。

function handle(s, pkt) {
  if (!s.ch) return;
  require('guild').sync(s);
}
