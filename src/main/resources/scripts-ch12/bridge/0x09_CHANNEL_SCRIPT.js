// @kind protocol
// @scope bridge
// @cls 0
// @id 9
// @name CHANNEL_SCRIPT
// @title 频道映射脚本
// @category 网关
// @desc 只下发运行中的频道，区域标签与 ch12 的 channel_info.etc 保持一致。

function channelText(cfg, source) {
  const rows = [];
  const tags = new Set();
  const aliases = new Map();
  const clean = source.replace(/\/\/[^\r\n]*/g, '');
  const blocks = /\[dungeon\]([\s\S]*?)\[\/dungeon\]/g;
  let m;
  while ((m = blocks.exec(clean))) {
    const fields = m[1].trim().split(/\s+/);
    if (fields.length < 3 || !/^`\[[a-zA-Z0-9_]+\]`$/.test(fields[0]) ||
        !/^<4::channel_info_dname_\d+>$/.test(fields[1]) ||
        !fields.slice(2).every(x => /^\d+$/.test(x)) || tags.has(fields[0])) continue;
    tags.add(fields[0]);
    rows.push('[dungeon]', ...fields, '[/dungeon]');
  }
  if (!tags.size) {
    tags.add('`[granfloris]`');
    rows.push('[dungeon]', '`[granfloris]`', '<4::channel_info_dname_1>', '3', '[/dungeon]');
  }
  // Configured ids select cname keys. PVF row ordinals differ from those keys.
  const groups = /\[server\]([\s\S]*?)\[\/server\]/g;
  while ((m = groups.exec(clean))) {
    const lines = m[1].trim().split(/\r?\n/);
    if (Number(lines.shift()) !== Number(cfg.serverGroup)) continue;
    for (const line of lines) {
      const match = /^\s*\d+\s+<4::channel_info_cname_(\d+)>\s+\d+\s+(`\[[a-zA-Z0-9_]+\]`)/.exec(line);
      if (match && tags.has(match[2])) aliases.set(Number(match[1]), match[2]);
    }
    break;
  }
  const fallback = tags.has('`[granfloris]`') ? '`[granfloris]`' : tags.values().next().value;
  rows.push('[server]', String(cfg.serverGroup));
  for (const ch of cfg.channels) {
    if (!ch.running) continue;
    const area = aliases.get(Number(ch.id)) || fallback;
    rows.push(ch.id + ' <4::channel_info_cname_' + ch.id + '> 0 ' + area + ' 0 0 0 0 0 0 0 0 0 0 0');
  }
  rows.push('[/server]', '');
  return rows.join('\r\n');
}

function handle(s, pkt) {
  const P = require('proto');
  const text = channelText(server.config, pvf.text('etc/channel_info.etc') || '');
  const raw = util.concat(util.gbk(text), [0]);
  s.send(0, P.BRIDGE.CHANNEL_SCRIPT_ACK, util.zlib(util.aesEncrypt(raw)));
}
