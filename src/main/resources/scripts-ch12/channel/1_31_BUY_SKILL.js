// @kind protocol
// @scope channel
// @cls 1
// @id 31
// @name BUY_SKILL
// @title 学习技能
// @category 技能
// @desc DNF_test.exe 请求体只有 1 字节 u8 skillId（其余为 AES 补零）。校验与槽位分配见 skills.learn（C# HandleLearnSkillEnhanced，问题 #7）。成功回 1:31：u8 1 + u16 剩余 SP + u8 槽位（新学=分配槽位，升级=0xFF 原地改等级）+ u8 技能 + u8 新等级；失败 {0, 2}，缺前置技能 {0, 0x12}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const P = require('proto');
  if (!s.ch || pkt.length() < 1) return;
  const skillId = pkt.u8();
  const r = require('skills').learn(s, skillId);
  if (!r.ok) {
    s.reply(P.C2S.BUY_SKILL, writer().u8(0).u8(r.error));
    return;
  }
  s.reply(P.C2S.BUY_SKILL, writer().u8(1).u16(Math.max(0, Math.min(65535, r.sp))).u8(r.slot).u8(skillId).u8(r.level));
}
