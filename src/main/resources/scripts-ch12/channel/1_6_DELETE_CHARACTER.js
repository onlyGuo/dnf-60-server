// @kind protocol
// @scope channel
// @cls 1
// @id 6
// @name DELETE_CHARACTER
// @title 删除角色
// @category 角色
// @desc 请求：u8 列表下标。软删除（db.deleteCharacter，名字加后缀释放占用），回 1:6 {1} 并刷新 0:2 列表；失败 {0, 1}。注意：C# 删除时按 characNo 排序取下标，而列表按 displayOrder 下发，这里统一按列表顺序（与 SELECT 一致）。

function handle(s, pkt) {
  const P = require('proto');
  if (!s.account || s.ch) {
    s.reply(P.C2S.DELETE_CHARACTER, writer().u8(0).u8(1));
    return;
  }
  const r = P.a12Decrypt(pkt);
  const index = r.u8();
  const list = require('charlist').ordered(s.accountId);
  if (index >= list.length) {
    s.reply(P.C2S.DELETE_CHARACTER, writer().u8(0).u8(1));
    return;
  }
  const c = list[index];
  db.deleteCharacter(c.id);
  log.info('删除角色', c.name, 'id=' + c.id);
  s.reply(P.C2S.DELETE_CHARACTER, writer().u8(1));
  require('charlist').send(s, 2);
}
