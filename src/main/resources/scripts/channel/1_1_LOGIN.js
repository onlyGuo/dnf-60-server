// @kind protocol
// @scope channel
// @cls 1
// @id 1
// @name LOGIN
// @title 频道登录
// @category 账号
// @desc 请求（A12 Handle_LOGIN）：u32 长度 + 账号 + u32 长度 + 票据或密码。用 s.verifyLogin 校验后 s.login 绑定账号（踢掉同账号旧连接）。成功回 1:1（C# SendScLogin）：u8 1, u8 0, u8 4, u8 0, u32 账号 id, u32 0, u32 1, u32 0, 6×u8 0, 16 字节 0。解析或校验失败：载荷十六进制写 log.warn，回 1:1 {0} 并断开。

function handle(s, pkt) {
  const P = require('proto');
  if (s.account) {
    log.warn('重复 LOGIN，忽略');
    return;
  }
  const raw = pkt.hex();
  const user = P.readLenStr(pkt, 64);
  const secret = user === null ? null : P.readLenStr(pkt, 128);
  if (!user || secret === null) {
    log.warn('LOGIN 载荷无法解析（期望 u32 len + 账号 + u32 len + 密码），len=' + pkt.length(), raw);
    s.reply(P.C2S.LOGIN, writer().u8(0));
    s.close('登录包格式错误');
    return;
  }
  let accountId;
  try {
    accountId = s.verifyLogin(user, secret);
  } catch (e) {
    log.warn('LOGIN 校验失败 账号=' + user + '：' + (e && e.message ? e.message : e));
    s.reply(P.C2S.LOGIN, writer().u8(0));
    s.close('登录失败');
    return;
  }
  s.login(accountId);
  s.reply(P.C2S.LOGIN, writer().u8(1).u8(0).u8(4).u8(0).u32(accountId).u32(0).u32(1).u32(0)
    .u8(0).u8(0).u8(0).u8(0).u8(0).u8(0).zero(16));
  log.info('LOGIN 成功 账号=' + user + ' id=' + accountId);
}
