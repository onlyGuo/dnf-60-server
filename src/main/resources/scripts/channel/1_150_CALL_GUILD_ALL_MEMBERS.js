// @kind protocol
// @scope channel
// @cls 1
// @id 150
// @name CALL_GUILD_ALL_MEMBERS
// @title 公会全部成员
// @category 公会
// @desc 请求：空。同 70，但列出全部成员（离线频道 255），续页 1:151（A12 syncGuildMembers all）。

function handle(s, pkt) {
  if (!s.ch) return;
  require('guild').sendMembers(s, true);
}
