// @kind library
// @name relay
// @title P2P 中继与 NAT 探测
// @category 组队
// @desc UDP（udp.packet 事件）上的 NAT 探测（A12 net/nat_probe.cpp：1 字节 1/5 → 7 字节 [2, IP×4, 端口×2]）与 P2P 中继（A12 net/peer_relay.cpp 的帧格式：u16 类型 + u16 长度 + u32 源账号 + u32 目标账号；类型 0 登记、1 转发，转发时前两字节改为 3,0）。A12 的中继是 TCP，本服务端只有 UDP 端口，按同样帧格式走 UDP。

'use strict';

const KEY = 'relay.a.';
const RATE_KEY = 'relay.rate';
/** 登记过期（A12 TCPUser 登记后 30 秒无数据断开）。 */
const IDLE_MS = 30000;
/** 每秒每 IP 最多 32 个探测，全部 256 个（A12 NatProbeServer）。 */
const PROBE_PER_IP = 32;
const PROBE_TOTAL = 256;
/** 帧最大长度（A12 BufferCapacity 51199）。 */
const MAX_FRAME = 51199;

function u8(b) { return b & 0xFF; }
function rd16(d, o) { return u8(d[o]) | (u8(d[o + 1]) << 8); }
function rd32(d, o) { return (u8(d[o]) | (u8(d[o + 1]) << 8) | (u8(d[o + 2]) << 16) | (u8(d[o + 3]) << 24)) >>> 0; }

/** 账号是否有在线的已选角会话（A12 Authenticated：中继只给在线账号）。 */
function accountOnline(account) {
  for (const s of server.sessions()) if (!s.closed && s.accountId === account) return true;
  return false;
}

/** 探测限流（1 秒窗口，跨线程共享）。 */
function allowProbe(ip) {
  const now = server.now;
  let r = server.sharedGet(RATE_KEY, null);
  if (!r || now - r.t >= 1000) r = { t: now, total: 0, ips: {} };
  if (r.total >= PROBE_TOTAL || (r.ips[ip] || 0) >= PROBE_PER_IP) return false;
  r.total++;
  r.ips[ip] = (r.ips[ip] || 0) + 1;
  server.sharedSet(RATE_KEY, r);
  return true;
}

/**
 * NAT 探测应答：[2, IP 主机序低字节在前 ×4, 端口低字节在前 ×2]（A12：address = ntohl(sin_addr)，依次写 address、>>8、>>16、>>24）。
 * 请求 5 时 A12 从另一个端口回复以判断 NAT 类型；本服务端只有一个 UDP 端口，从同一端口回复（对称 NAT 判断会偏乐观）。
 * @param {UdpPeer} peer
 */
function probeReply(peer) {
  const ip = peer.ip().split('.').map(Number);
  const port = peer.port();
  peer.send(writer().u8(2).u8(ip[3]).u8(ip[2]).u8(ip[1]).u8(ip[0]).u16(port).toBytes());
}

/**
 * 处理一个 UDP 数据报。
 * @param {UdpPeer} peer
 * @param {Bytes} data
 * @returns {string} 处理结果（日志用）
 */
function handle(peer, data) {
  if (!data || data.length === 0) return 'empty';
  if (data.length === 1 && (data[0] === 1 || data[0] === 5)) {
    if (!allowProbe(peer.ip())) return 'probe-limited';
    probeReply(peer);
    return 'probe';
  }
  if (data.length < 12) return 'short';
  const type = rd16(data, 0), length = rd16(data, 2);
  if (length < 12 || length > MAX_FRAME || type > 1 || length > data.length) return 'invalid';
  const source = rd32(data, 4), target = rd32(data, 8);
  if (type === 0) {
    if (!source || !accountOnline(source)) return 'offline';
    server.sharedSet(KEY + source, { ip: peer.ip(), port: peer.port(), t: server.now });
    return 'register';
  }
  const me = server.sharedGet(KEY + source, null);
  if (!me || me.ip !== peer.ip() || me.port !== peer.port()) return 'not-registered';
  me.t = server.now;
  server.sharedSet(KEY + source, me);
  const dst = server.sharedGet(KEY + target, null);
  if (!dst || server.now - dst.t > IDLE_MS || !accountOnline(target)) return 'target-unavailable';
  const out = new Array(length);
  for (let i = 0; i < length; i++) out[i] = u8(data[i]);
  out[0] = 3; out[1] = 0;
  peer.sendTo(dst.ip, dst.port, writer().bytes(out).toBytes());
  return 'forward';
}

module.exports = { IDLE_MS, MAX_FRAME, accountOnline, probeReply, handle };
