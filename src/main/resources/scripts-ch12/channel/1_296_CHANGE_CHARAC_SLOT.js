// @kind protocol
// @scope channel
// @cls 1
// @id 296
// @name CHANGE_CHARAC_SLOT
// @title 角色排序
// @category 角色
// @desc 请求：u32 原下标 + u32 新下标。把角色移动到新位置并重写全部 display_order（C# HandleChangeCharacSlot），不回包。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.account || pkt.length() < 8) return;
  const from = pkt.u32(), to = pkt.u32();
  const list = Array.from(require('charlist').ordered(s.accountId));
  if (from >= list.length || to >= list.length || from === to) return;
  const moving = list.splice(from, 1)[0];
  list.splice(to, 0, moving);
  list.forEach((c, i) => db.exec('UPDATE characters SET display_order = ? WHERE id = ? AND account_id = ?', i, c.id, s.accountId));
  log.info('角色排序', from, '→', to);
}
