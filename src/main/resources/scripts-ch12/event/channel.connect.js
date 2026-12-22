// @kind event
// @name channel.connect
// @title 频道连接建立 (A12)
// @category 系统
// @desc A12 BuildChannelInit (0:1): u32 0 + lenStr(channelName) + u32 1 + u32 1 + u8 serverGroup + u8 channelId + u32 now + u32 1 + lenStr(publicHost) + u32 udpPort + u32 udpPort

function handle(s) {
  const P = require('proto');
  const cfg = server.config;
  const chNo = s.channelId;
  const host = String(cfg.publicHost || '127.0.0.1');
  const hostBytes = util.utf8(host);
  const w = writer()
    .u32(0)
    .lenStr(s.channelName || ('Channel ' + chNo))
    .u32(1).u32(1)
    .u8(cfg.serverGroup).u8(chNo)
    .u32(server.unix)
    .u32(1)
    .u32(hostBytes.length).bytes(hostBytes)
    .u32(cfg.udpPort).u32(cfg.udpPort);
  s.notify(P.S2C.CHANNELINFO, w);
}
