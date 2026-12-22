// @kind protocol
// @scope channel
// @cls 1
// @id 3
// @name EXIT
// @title 退出游戏
// @category 账号
// @desc 请求：u8 原因（可省略）。保存存档并回 1:3 {1}，客户端随后自行关闭连接（C# HandleExitGame；A12 回包后关闭发送方向）。

function handle(s, pkt) {
  const P = require('proto');
  s.flush();
  s.reply(P.C2S.EXIT, writer().u8(1));
}
