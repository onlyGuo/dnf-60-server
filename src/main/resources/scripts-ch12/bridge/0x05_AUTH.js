// @kind protocol
// @scope bridge
// @cls 0
// @id 5
// @name AUTH
// @title 网关认证
// @category 网关
// @desc 0x05 → 0x06：AES-128-ECB（全 0 密钥）加密的 32 字节状态块（u32 状态 0 + 28 字节 0，C# BridgeHandler）。网关不校验账号，账号在频道 LOGIN 时校验。

function handle(s, pkt) {
  const P = require('proto');
  s.send(0, P.BRIDGE.AUTH_ACK, util.aesEncrypt(util.bytes(32)));
}
