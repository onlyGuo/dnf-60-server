// @kind protocol
// @scope channel
// @cls 1
// @id 142
// @name LEAVE_DUNGEON_SELECT
// @title 离开地下城选择
// @category 副本
// @desc 请求：空。在地下城选择界面点“返回城镇”：回到进图前记录的城镇区域与安全坐标（C# HandleLeaveDungeonSelect → ReturnToSavedDungeonTown）。副本进行中忽略（A12）。

function handle(s, pkt) {
  require('dungeon').leaveSelect(s);
}
