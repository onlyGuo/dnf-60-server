// @kind protocol
// @scope channel
// @cls 1
// @id 9
// @name RECOVER_STAMINA
// @title 金币解除虚弱
// @category 角色
// @desc 在 NPC 处花金币解除虚弱（C# HandleRecoverStamina）：费用 pvf.towns.staminaRecoveryCost(等级, 虚弱)。成功回 1:9：u8 1 + u32 剩余金币（客户端据此改金币并恢复 HP/MP），再发 0:33；失败 {0, 1} 已满 / {0, 2} 金币不足。

function handle(s, pkt) {
  const P = require('proto');
  if (!s.ch) {
    s.reply(P.C2S.RECOVER_STAMINA, writer().u8(0).u8(1));
    return;
  }
  const r = require('fatigue').recoverWithGold(s);
  if (!r.ok) {
    s.reply(P.C2S.RECOVER_STAMINA, writer().u8(0).u8(r.error));
    return;
  }
  s.reply(P.C2S.RECOVER_STAMINA, writer().u8(1).u32(r.gold));
  require('fatigue').sendStamina(s);
}
