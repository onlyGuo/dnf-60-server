// @kind protocol
// @scope channel
// @cls 1
// @id 149
// @name CALL_GUILD_MEMBERS_NEXT
// @title 公会在线成员（续页）
// @category 公会
// @desc A12 只把 149 用作 70 的续页回包号，不处理该上行。本服收到时重发完整在线成员列表（同 70）。未在 DNF_test.exe 实测。

function handle(s, pkt) {
  if (!s.ch) return;
  require('guild').sendMembers(s, false);
}
