// @kind protocol
// @scope channel
// @cls 1
// @id 1
// @name LOGIN
// @title 频道登录 (A12)
// @category 账号
// @desc A12 BuildLoginOk: u8 1,0,4,channelType,1,0 + u32 accountId + lenStr(relayHost) + u32 relayTcpPort + u32 relayUdpPort + zero(8)

function handle(s, pkt) {
  const P = require('proto');
  if (s.account) {
    log.warn('重复 LOGIN，忽略');
    return;
  }
  const rawHex = pkt.hex();
  const r = P.a12Decrypt(pkt);
  const plainHex = r.hex();
  let user = P.readLenStr(r, 64);
  let secret = user === null ? null : P.readLenStr(r, 128);
  // Fallback if server channel key is already switched to A12 key
  if (!user || secret === null) {
    const r0 = reader(util.fromHex(rawHex.replace(/\s+/g, '')));
    user = P.readLenStr(r0, 64);
    secret = user === null ? null : P.readLenStr(r0, 128);
  }
  if (!user || secret === null) {
    log.warn('LOGIN 载荷无法解析 len=' + pkt.length(), 'raw=' + rawHex, 'a12=' + plainHex);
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
  const cfg = server.config || {};
  const host = String(cfg.publicHost || '127.0.0.1');
  const chType = 0;
  const relayTcpPort = Number(cfg.relayTcpPort || s.port || 7101);
  const relayUdpPort = Number(cfg.udpPort || 5063);
  const hostBytes = util.utf8(host);
  const w = writer()
    .u8(1).u8(0).u8(4).u8(chType).u8(1).u8(0)
    .u32(accountId)
    .u32(hostBytes.length).bytes(hostBytes)
    .u32(relayTcpPort)
    .u32(relayUdpPort)
    .zero(17);
  s.reply(P.C2S.LOGIN, w);
  log.info('A12 LOGIN 成功 账号=' + user + ' id=' + accountId + ' relay=' + host + ':' + relayTcpPort + '/' + relayUdpPort);
}
