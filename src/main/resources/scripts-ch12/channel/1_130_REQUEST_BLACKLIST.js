// @kind protocol
// @scope channel
// @cls 1
// @id 130
// @name REQUEST_BLACKLIST
// @title 黑名单/城镇加载完成
// @category 社交
// @desc 130 号在 C# 有两种用途：文档写作“城镇加载完成(HandleTownLoaded)”，实际分发到 HandleRequestBlacklist；HandleTownLoaded 刻意不重发 0:21（重复的任务列表会清掉客户端白色 N 图标）。按 C# 实现：只回黑名单 1:130：u8 1 + u8 数量 + N×(u32 长度 + GBK 名字 + u8 年-1900 + u8 月-1 + u8 日)，数据取 character_relations kind=2。A12 BuildTownInit130Empty 为 {1, 0}，与空表一致。

function handle(s, pkt) {
  const P = require('proto');
  const rows = s.ch ? db.query("SELECT target_name, UNIX_TIMESTAMP(created_at) AS ts FROM character_relations WHERE character_id = ? AND kind = 2 ORDER BY created_at LIMIT 255", s.ch.id) : [];
  const w = writer().u8(1).u8(rows.length);
  for (const r of rows) {
    const d = new Date(Number(r.ts || 0) * 1000 + 8 * 3600 * 1000); // 北京时间
    w.lenStr(String(r.target_name || '')).u8(d.getUTCFullYear() - 1900).u8(d.getUTCMonth()).u8(d.getUTCDate());
  }
  s.reply(P.C2S.REQUEST_BLACKLIST, w);
}
