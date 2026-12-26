// @kind protocol
// @scope channel
// @cls 1
// @id 31
// @name BUY_SKILL
// @title 学习技能
// @category 技能
// @desc 2011 国服 A12 请求（DNF.exe 0x005B7B70）：u8 tree + u8 skillId + u8 count（学习级数，缺省/0 按 1 处理）。成功回 1:31（DNF.exe 0x0042A100，共 10 字节）：u8 1 + u8 tree + u16 剩余 SP + u16 剩余 SFP(0) + u8 槽位（普通技能始终回实际槽位 0..203/216..221，公会技能 200..211 回 0xFF）+ u8 skillId + u8 新等级 + u8 0（无自定义指令列表）；失败回 {0, error}（0x12 等级/前置/上限不满足，0x15 参数/技能无效，0x16 SP 不足）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const P = require('proto');
  if (!s.ch || pkt.remaining() < 2) return;
  const tree = pkt.u8();
  const skillId = pkt.u8();
  const rawCount = pkt.remaining() >= 1 ? pkt.u8() : 1;
  const count = rawCount > 0 ? rawCount : 1;
  const r = require('skills').learn(s, skillId, count, tree);
  if (!r.ok) {
    log.info('A12 BUY_SKILL fail', 'tree', tree, 'skill', skillId, 'count', count, 'err', r.error);
    s.reply(P.C2S.BUY_SKILL, writer().u8(0).u8(r.error));
    return;
  }
  log.info('A12 BUY_SKILL ok', 'tree', r.tree, 'skill', skillId, 'count', count, 'lv', r.level, 'slot', r.slot, 'cost', r.cost, 'sp', r.sp);
  s.reply(
    P.C2S.BUY_SKILL,
    writer()
      .u8(1)
      .u8(r.tree)
      .u16(Math.max(0, Math.min(65535, r.sp)))
      .u16(0)
      .u8(r.slot)
      .u8(skillId)
      .u8(r.level)
      .u8(0)
  );
}
