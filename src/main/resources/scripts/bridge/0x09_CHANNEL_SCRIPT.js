// @kind protocol
// @scope bridge
// @cls 0
// @id 9
// @name CHANNEL_SCRIPT
// @title 频道映射脚本
// @category 网关
// @desc 0x09 → 0x0A：zlib(AES(GBK 文本 + \0))。[server] 段第一行为服务器组号（server.config.serverGroup），每个频道一行 "id <4::channel_info_cname_id> 0 `elven` 0 ..."，名称必须是 <表::键> 格式否则被客户端 sub_B14030 丢弃。频道来自 server.config.channels，只列出运行中（running）的频道。

function handle(s, pkt) {
  const P = require('proto');
  const cfg = server.config;
  // 与 C# 一致：AppendLine 行用 \r\n，频道行用 \n
  let text = '[dungeon]\r\n`elven`\r\n<4::channel_info_dname_1>\r\n1\r\n[/dungeon]\r\n[server]\r\n' + cfg.serverGroup + '\r\n';
  for (const c of cfg.channels) {
    if (!c.running) continue;
    text += c.id + ' <4::channel_info_cname_' + c.id + '> 0 `elven` 0 0 0 0 0 0 0 0 0 0 0\n';
  }
  text += '[/server]\r\n';
  const raw = util.concat(util.gbk(text), [0]);
  s.send(0, P.BRIDGE.CHANNEL_SCRIPT_ACK, util.zlib(util.aesEncrypt(raw)));
}
