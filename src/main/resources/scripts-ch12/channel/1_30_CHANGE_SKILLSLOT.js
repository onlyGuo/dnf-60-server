// @kind protocol
// @scope channel
// @cls 1
// @id 30
// @name CHANGE_SKILLSLOT
// @title 交换技能栏位
// @category 技能
// @desc 请求（DNF.exe sub_5C3420）：u8 技能树 + u8 槽位 A + u8 槽位 B。交换两个槽位上的技能并持久化，回 1:30（sub_4144F0）：u8 1 + u8 技能树 + u8 槽位 A + u8 槽位 B。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const P = require('proto');
  if (!s.ch || pkt.remaining() < 3) return;
  const tree = pkt.u8(), a = pkt.u8(), b = pkt.u8();
  require('skills').swapSlots(s.ch, a, b);
  s.reply(P.C2S.CHANGE_SKILLSLOT, writer().u8(1).u8(tree).u8(a).u8(b));
}
