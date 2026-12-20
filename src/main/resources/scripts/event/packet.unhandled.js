// @kind event
// @name packet.unhandled
// @title 未实现协议记录
// @category 系统
// @desc 没有对应协议脚本的包：按 来源:cls:id 去重计数（server.sharedGet('unhandled.stats')），首次出现与每 100 次打印一条带十六进制载荷的警告，便于对照抓包补协议。

function handle(s, pkt) {
  const key = pkt.scope() + ':' + pkt.cls() + ':' + pkt.id();
  const stats = server.sharedGet('unhandled.stats', {});
  const n = (stats[key] || 0) + 1;
  stats[key] = n;
  server.sharedSet('unhandled.stats', stats);
  if (n === 1 || n % 100 === 0) {
    log.warn('未实现协议', key, '第', n, '次 len=' + pkt.length(), pkt.hex());
  }
}
