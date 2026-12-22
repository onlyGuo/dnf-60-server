// @kind protocol
// @scope bridge
// @cls 0
// @id 17
// @name CHANNEL_LIST
// @title 实时频道列表
// @category 网关
// @desc 0x11 → 0x12：zlib(AES(u32 数量 + N×48 字节))，每条：char 名称[20]（必须为 "Channel 11" 形式，客户端 sub_B13030 取数字匹配 0x0A 映射）+ u32 最大人数 + u32 当前人数 + char IP[16]（频道最终对外 IP server.config.channels[].host：频道覆盖优先，否则继承服务器，域名已解析为 IPv4）+ u32 端口。只列出运行中（running）的频道。

function handle(s, pkt) {
  const P = require('proto');
  const cfg = server.config;
  const list = cfg.channels.filter(c => c.running);
  const w = writer().u16(0).u32(list.length);
  for (const c of list) {
    P.asciiFixed(w, 'Channel ' + c.id, 20);
    w.u32(c.maxUsers).u32(c.users);
    P.asciiFixed(w, c.host || cfg.publicIp, 16);
    w.u32(c.port);
  }
  s.send(0, P.BRIDGE.CHANNEL_LIST_ACK, util.zlib(util.aesEncrypt(w)));
}
