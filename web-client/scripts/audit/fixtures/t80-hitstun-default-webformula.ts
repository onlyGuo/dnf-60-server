// t85 反例夹具：复现 t80/SA2-05 旧形态 —— 默认伤害/击倒硬直走旧 Web 自造公式 clamp(520−0.22×rec, 220, 560)（不看 profile 策略）。
// 当前真实实现默认 'pc-evidence'（sub_5062F0 class 1/2：delay=trunc(hitStopRaw×0.01×333)=199ms，hitRecovery 不参与）；
// 仅 profile.lineA.hitRecoveryPolicy='web-formula' 显式 opt-in 才走旧公式。旧形态把未实证公式当默认 → 门禁应 BLOCK。
// 接口与 dungeonEngine.resolveT80MonsterHitstun 同形；公式直接复用真实旧实现 resolveMonsterHitstunMs（保证等价）。
import { resolveMonsterHitstunMs } from '../../../src/data-pvf/monsterAi.ts'

export function resolveT80MonsterHitstun(input: {
  profile?: unknown
  versionProfile?: unknown
  reactionClass: number
  baseDelayMs: number
  hitRecovery: number
}) {
  const warnings: string[] = []
  const fallbackUsed: string[] = []
  if (input.reactionClass === 1 || input.reactionClass === 2) {
    // 旧形态：无视 profile.lineA.hitRecoveryPolicy 是否 opt-in，damage/down 一律旧 Web 公式
    const webMs = resolveMonsterHitstunMs(input.versionProfile as never, input.hitRecovery, warnings, fallbackUsed)
    warnings.push(`[t80/SA2-05 旧形态] 默认走旧 Web 公式 clamp(520−0.22×rec,220,560)=${webMs}ms（未实证；hitRecovery=${input.hitRecovery}）`)
    fallbackUsed.push('ext:monster.hitRecovery.formulaOffsetMs', 'ext:monster.hitRecovery.formulaScale')
    return { delayMs: webMs, policy: 'web-formula' as const, warnings, fallbackUsed }
  }
  return { delayMs: input.baseDelayMs, policy: 'pc-evidence' as const, warnings, fallbackUsed }
}
