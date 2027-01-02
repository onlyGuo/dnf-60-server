// t76 反例夹具：t48 旧形态（等价片段；仅用于行为漂移门禁演示）。
// 复现 t48 把怪物速度从旧 Web clamp(moveSpeed/260, 0.85, 2.1) px/tick 改为 `moveSpeed px/s` 直消费：
//   - toPxPerSec 回退 1.0 且仅 warnings.push/fallbackUsed（有告警、有登记，但行为已被未实证值直接决定）
//   - 旧 clamp 包络被移除（不再出现 clampMonsterChaseStep/legacy per-tick 换算）
// 接口与 monsterAi.resolveMonsterProgression 同形：resolveMonsterProgression(profile, mob) → { moveSpeedPxPerSec, ... }
export function resolveMonsterProgression(profile: { monster?: { moveSpeed?: { toPxPerSec?: { status?: string; value?: number | null; source?: string } } } } | null, mob: { moveSpeed?: number } | null) {
  const warnings: string[] = []
  const fallbackUsed: string[] = []
  const coef = profile?.monster?.moveSpeed?.toPxPerSec
  const toPx =
    coef && (coef.status === 'verified' || coef.status === 'provisional') && typeof coef.value === 'number'
      ? coef.value
      : 1.0
  if (!coef || (coef.status !== 'verified' && coef.status !== 'provisional')) {
    // 仅告警 + 登记（t65 补的 provisional 告警）：回退 1.0，但速度直接按 px/s 消费
    warnings.push('[monster.moveSpeed.toPxPerSec] 使用显式回退占位 1.0（非 PC 实证；t48：px/s 直消费未实证）')
    fallbackUsed.push('monster.moveSpeed.toPxPerSec')
  }
  const speedRaw = typeof mob?.moveSpeed === 'number' ? mob.moveSpeed : 300
  // t48 旧形态：旧 Web clamp(moveSpeed/260, 0.85, 2.1) px/tick 换算被移除，直接 moveSpeed × toPx px/s
  const moveSpeedPxPerSec = speedRaw * toPx
  return {
    moveSpeedPxPerSec,
    moveSpeedSource: typeof mob?.moveSpeed === 'number' ? 'mob' : 'fallback',
    moveSpeedPxPerMs: moveSpeedPxPerSec / 1000,
    warnings,
    fallbackUsed,
    provisional: fallbackUsed.length > 0,
  }
}