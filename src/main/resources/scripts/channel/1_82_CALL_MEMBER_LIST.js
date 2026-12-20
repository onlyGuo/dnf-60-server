// @kind protocol
// @scope channel
// @cls 1
// @id 82
// @name CALL_MEMBER_LIST
// @title 成员列表
// @category 社交
// @desc 成员列表（C# HandleCallMemberList / A12 mentor）：由 mentor.sendList 下发师徒成员。

function handle(s, pkt) {
  require('mentor').sendList(s);
}
