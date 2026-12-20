// @kind protocol
// @scope channel
// @cls 1
// @id 16
// @name SELECT_DUNGEON
// @title 进入副本
// @category 副本
// @desc 请求：u16 副本 + u8 难度（0..3）+ u8 模式（A12，1 深渊）。C# StartDungeonInternal：1:16 {1} → 0:9 → 0:26 → 0:27 → 0:28 {副本, 难度, 0, BossX, BossY, 0xFF, 0xFF} → 首房扣疲劳 0:36 → 0:29 房间怪物（12 字节行）→ 0:2 属性（健康度 100，隐藏虚弱图标，问题 #1）。难度超过已解锁时降级（C#）；等级/任务前置/隐藏副本（问题 #15）/门票不符回 {0, 8}，疲劳不足回 {0, 0x16} + 1:15 {0, 0x16, 0}（A12）。

function handle(s, pkt) {
  if (!s.ch) return;
  const dungeonId = pkt.u16();
  const difficulty = pkt.u8();
  const mode = pkt.u8();
  require('dungeon').enter(s, dungeonId, difficulty, mode);
}
