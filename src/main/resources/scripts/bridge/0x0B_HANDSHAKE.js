// @kind protocol
// @scope bridge
// @cls 0
// @id 11
// @name HANDSHAKE
// @title 网关握手
// @category 网关
// @desc 0x0B → 0x0C：u32 状态 0 + 32 字节 AES 密钥（C# BridgeHandler 用全 0，客户端取前 16 字节）。A12 用 0x10..0x2F 作密钥，但随后的 0x06 仍需与客户端一致，以 C# 实测为准。

function handle(s, pkt) {
  const P = require('proto');
  s.send(0, P.BRIDGE.HANDSHAKE_ACK, writer().u32(0).zero(32));
}
