// @kind event
// @name channel.connect
// @title 频道连接建立
// @category 系统
// @desc 频道 TCP 建立后立即下发 0:1 SC_CHANNEL_SERVER_INFO（C# SendChannelServerInfo）：u32 频道号 + u32 长度 + GBK 频道名 + u32 1 + u32 0 + u8 服务器组 + u8 频道号 + u32 服务器时间 + u32 中继 IP 数 0 + u32 UDP 端口 ×2。客户端收到后发 1:1 LOGIN。A12 在中继 IP 处写 1 + 主机字符串，以 C# 为准。

function handle(s) {
  const P = require('proto');
  const cfg = server.config;
  const chNo = s.channelId;
  const w = writer().u32(chNo).lenStr(s.channelName || ('Channel ' + chNo)).u32(1).u32(0)
    .u8(cfg.serverGroup).u8(chNo).u32(server.unix).u32(0).u32(cfg.udpPort).u32(cfg.udpPort);
  s.notify(P.S2C.CHANNELINFO, w);
}
