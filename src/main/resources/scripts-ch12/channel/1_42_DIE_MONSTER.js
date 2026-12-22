// @kind protocol
// @scope channel
// @cls 1
// @id 42
// @name DIE_MONSTER
// @title 击杀怪物
// @category 副本
// @desc 请求：u16 objId + u16 击杀者 + … + body[20] 贡献行数 n + 标志 body[26+10n]（1 = 可破坏物）。回 1:42 {1}。怪物：0:38 清尸+掉落（任务道具直接入包 0:14）、0:37 经验、[hunt monster] 计数、Boss 清屏、清房 0:225 / Boss 房 0:31。可破坏物：记录到房间（换房回来不复活，问题 #10）并发 0:38。组队队员的上报转给队长线程（C# HandleDieMonster）。

function handle(s, pkt) {
  const r = require('proto').a12Decrypt(pkt);
  const dungeon = require('dungeon');
  if (dungeon.forwardToLeader(s, 42, r)) return;
  require('combat').dieMonster(s, r);
}
