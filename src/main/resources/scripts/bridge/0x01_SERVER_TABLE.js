// @kind protocol
// @scope bridge
// @cls 0
// @id 1
// @name SERVER_TABLE
// @title 服务器组列表（A12）
// @category 网关
// @desc A12 entrance.cpp 的 1 号：zlib(AES(u32 组数 + N×(char 组名[20] + u32 启用 + char 频道名[20] + u32 负载 + u32 在线 + char IP[16] + u32 端口)))。C# 未处理，DNF_test.exe 是否发送未确认；这里只返回一个组（第一个运行中的频道，IP 用 channels[].host）。回包号沿用请求号 1。

function handle(s, pkt) {
  const P = require('proto');
  const cfg = server.config;
  const running = cfg.channels.filter(c => c.running);
  const first = running.length ? running[0] : null;
  const w = writer().u32(first ? 1 : 0);
  if (first) {
    let online = 0;
    for (const c of running) online += c.users;
    P.asciiFixed(w, 'china_' + cfg.serverGroup, 20);
    w.u32(1);
    P.asciiFixed(w, 'Channel ' + first.id, 20);
    w.u32(0).u32(online);
    P.asciiFixed(w, first.host || cfg.publicIp, 16);
    w.u32(first.port);
  }
  log.info('收到网关 1 号请求（A12 服务器表），载荷', pkt.hex());
  s.send(0, P.BRIDGE.SERVER_TABLE, util.zlib(util.aesEncrypt(w)));
}
