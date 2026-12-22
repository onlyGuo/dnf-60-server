// @kind protocol
// @scope channel
// @cls 1
// @id 2
// @name SET_IP
// @title 上报 P2P 地址
// @category 组队
// @desc 客户端上报自己的 P2P 地址（A12 Handle_SET_IP / ReadPeerAddress）：u8 NAT 类型(1..4) + u32 内网 IP + u32 外网 IP + u16 端口 + u32 MTU + u32 长度 + 字符串。由 party.registerPeerAddress 校验（外网 IP 必须等于 TCP 来源地址）并保存，已在队伍中时向队友推送 0:11。无回包（A12 同样不回）。未在 DNF_test.exe 实测。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const ok = require('party').registerPeerAddress(s, pkt);
  if (!ok) log.debug('SET_IP 载荷无效或外网地址不符', pkt.hex());
}
