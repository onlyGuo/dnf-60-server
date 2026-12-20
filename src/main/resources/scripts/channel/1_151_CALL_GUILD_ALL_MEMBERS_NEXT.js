// @kind protocol
// @scope channel
// @cls 1
// @id 151
// @name CALL_GUILD_ALL_MEMBERS_NEXT
// @title 公会全部成员（续页）
// @category 公会
// @desc A12 只把 151 用作 150 的续页回包号，不处理该上行。本服收到时重发完整成员列表（同 150）。未在 DNF_test.exe 实测。

function handle(s, pkt) {
  if (!s.ch) return;
  require('guild').sendMembers(s, true);
}
