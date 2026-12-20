// @kind event
// @name udp.packet
// @title UDP 数据报
// @category 组队
// @desc UDP 端口（dnf.udp.port，默认 5063）收到的数据：NAT 探测（1 字节 1/5 → 7 字节地址应答）与 P2P 中继帧（u16 类型 + u16 长度 + u32 源账号 + u32 目标账号；0 登记、1 转发），见 lib/relay（A12 nat_probe.cpp / peer_relay.cpp）。在 0 号业务线程执行，s 为 null。

function handle(s, peer, data) {
  const r = require('relay').handle(peer, data);
  if (r !== 'probe' && r !== 'forward' && r !== 'register') log.debug('UDP', peer.ip() + ':' + peer.port(), r, data ? data.length : 0);
}
