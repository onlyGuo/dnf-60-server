// @kind protocol
// @scope channel
// @cls 1
// @id 227
// @name UDP_CHARACTERISTIC
// @title P2P 统计
// @category 组队
// @desc 请求：u16 类别（0 组队结果、1 延迟、2 异常退出）+ u16 + u16。只记日志，不回包（A12 Handle_UDP_CHARACTERISTIC）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const category = pkt.u16();
  const first = pkt.u16();
  const second = pkt.u16();
  if (category > 2) return;
  log.debug('UDP 统计', ['party_result', 'ping', 'abnormal_exit'][category], first, second);
}
