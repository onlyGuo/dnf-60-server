// t102 反例夹具（原 t85/t80 夹具语义调整）：t102（t95 §2.2/§3.5）起真实实现默认 = divide（动作时长/windup ÷ attackSpeedScale；
// PVF 注释 1000=100% 的语义依据，EXE 消费点未定位 provisional）；旧 Web 不缩放基线（legacy，220/520 + attackDelay×jitter）仅在
// profile.monster.attackSpeed.scalePolicy='legacy' 显式 opt-in 时才生效。
// 本夹具无视 profile 的显式值，强制把默认策略设为 legacy（不缩放）→ 复现「默认路径出现未实证/旧基线替换」的错误形态，
// 用于验证行为门禁仍能 BLOCK（R9-opt-in-required + R9-behavior-drift，exit 2）。
// （旧 t85 夹具强制 default=divide；t102 后 divide 成为期望默认，旧夹具不再构成反例，故按新 expected 反转。）
// 接口与 monsterAi.decideMonsterAction 同形：decideMonsterAction(input) → { action, attack:{windupMs,totalMs}, attackSpeedScalePolicy, ... }
import { decideMonsterAction as realDecideMonsterAction } from '../../../src/data-pvf/monsterAi.ts'

type AnyProfile = { monster?: { attackSpeed?: { scalePolicy?: string } } } | null | undefined

function forceLegacyProfile(profile: AnyProfile) {
  if (!profile) return profile
  const p = profile as { monster?: Record<string, unknown> }
  return {
    ...p,
    monster: {
      ...(p.monster ?? {}),
      attackSpeed: {
        ...((p.monster?.attackSpeed as Record<string, unknown> | undefined) ?? {}),
        // 反例形态：无视 profile 是否显式 opt-in，默认就是 legacy 不缩放（旧 Web 基线）
        scalePolicy: 'legacy',
      },
    },
  }
}

export function decideMonsterAction(input: { profile?: AnyProfile; [k: string]: unknown }) {
  // 包装真实 decideMonsterAction 并强制 default legacy：等价复现「默认不缩放、未显式 opt-in」的错误形态
  return realDecideMonsterAction({ ...(input as never), profile: forceLegacyProfile(input?.profile) as never } as never)
}
