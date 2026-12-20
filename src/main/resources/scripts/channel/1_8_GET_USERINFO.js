// @kind protocol
// @scope channel
// @cls 1
// @id 8
// @name GET_USERINFO
// @title 角色信息查询
// @category 角色
// @desc 请求（A12）：u16 actor + u8 mode。未进游戏或 mode 2：0:2 选角列表（C# SendCharacList mode 2，zlib）+ 0:187 游戏设置（C# SendGameOptions）。已进游戏时 mode 0：目标外观 0:2 mode 0；mode 1：目标属性 0:2 mode 1（C# SendCharacStats 格式）；mode 3：查看他人详情（A12 BuildCharacterInspection，字段宽度以 C# 属性块为准，未实测）。

function handle(s, pkt) {
  const actor = pkt.u16();
  const mode = pkt.u8();
  if (!s.account) return;
  if (!s.ch || mode === 2) {
    require('charlist').send(s, 2);
    require('settings').sendGameOptions(s);
    return;
  }
  const P = require('proto');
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
