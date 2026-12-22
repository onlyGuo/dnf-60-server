// @kind protocol
// @scope channel
// @cls 1
// @id 253
// @name CREATE_DISJOINT_STORE
// @title 开设分解店
// @category 副职业
// @desc A12 Handle_DISJOINT_STORE（C# 无）：u32 标题长度(≤256) + 标题 + u32 手续费 + u16 x + u16 y。只有分解师（副职 3）可开，登记到 server.sharedSet(dstore.<actor>) 并向同区域发 0:220。成功回 1:253 {1}；失败 {0, 19 / 11 耐久为 0}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const P = require('proto');
  if (!s.ch) return;
  const title = P.readLenStr(pkt, 256);
  const fee = pkt.u32(), x = pkt.u16(), y = pkt.u16();
  const err = title == null ? 19 : require('expert').openStore(s, title, fee, x, y);
  s.reply(253, err ? writer().u8(0).u8(err) : writer().u8(1));
}
