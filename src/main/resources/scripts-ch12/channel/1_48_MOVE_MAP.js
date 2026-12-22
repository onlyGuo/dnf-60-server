// @kind protocol
// @scope channel
// @cls 1
// @id 48
// @name MOVE_MAP
// @title 副本换房间
// @category 副本
// @desc 请求：u8 x + u8 y。首次进入扣 1 疲劳（0:36），发 0:26 房主 → 1:48 {1} → 0:29 房间 → 已破坏的可破坏物重放 0:38（问题 #10）→ 已清理非 Boss 房 0:225（C# HandleDungeonMoveRoom）。不相邻/不存在回 {0, 19}（A12）。

function handle(s, pkt) {
  const r = require('proto').a12Decrypt(pkt);
  const dungeon = require('dungeon');
  if (dungeon.forwardToLeader(s, 48, r)) return;
  const x = r.u8();
  const y = r.u8();
  dungeon.moveRoom(s, x, y);
}
