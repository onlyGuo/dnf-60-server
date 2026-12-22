// @kind event
// @name packet.unhandled
// @title 未实现协议 (A12)
// @category 事件

function handle(s, pkt) {
  const P = require('proto');
  let dec = '';
  try {
    const raw = pkt && typeof pkt.bytes === 'function' ? pkt.bytes(pkt.remaining()) : null;
    if (raw && raw.length >= 16 && raw.length % 16 === 0) {
      dec = ' a12=' + util.hex(P.a12DecryptBytes(raw)).slice(0, 120);
    }
  } catch (e) {}
  const id = pkt && typeof pkt.id === 'function' ? pkt.id() : '';
  const cls = pkt && typeof pkt.cls === 'function' ? pkt.cls() : '';
  log.warn('UNHANDLED cls=' + cls + ' id=' + id + dec);
}
