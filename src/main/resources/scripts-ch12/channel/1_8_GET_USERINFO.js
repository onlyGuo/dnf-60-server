// @kind protocol
// @scope channel
// @cls 1
// @id 8
// @name GET_USERINFO
// @title 角色信息查询 (A12)
// @category 角色

function handle(s, pkt) {
  const P = require('proto');
  const r = pkt.remaining() >= 16 && pkt.remaining() % 16 === 0 ? P.a12Decrypt(pkt) : pkt;
  const actor = r.u16();
  const mode = r.u8();
  log.info('A12 GET_USERINFO actor=' + actor + ' mode=' + mode);
  if (!s.account) return;
  if (!s.ch || mode === 2) {
    require('charlist').send(s, 2);
    const opt = require('settings').DEFAULT_OPTIONS;
    s.notify(P.S2C.GAME_OPTION, writer().u32(84).bytes(opt).u32(0).u32(0).u32(0));
    log.info('A12 sent 0:2(plain) THEN 0:187(4 blobs)');
    return;
  }
  const self = actor === P.actorId(s.ch.id);
  if (mode === 0 || mode === 1 || mode === 3) {
    if (self) {
      require('charstats').sendInfoTo(s, s.id, mode);
      return;
    }
    for (const peer of server.sessions()) {
      if (peer.characterId && P.actorId(peer.characterId) === actor) {
        peer.post('charstats', 'sendInfoTo', s.id, mode);
        return;
      }
    }
  }
}
