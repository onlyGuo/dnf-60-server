// t85 反例夹具：复现 t80/SA2-06 旧形态 —— 默认把 .atk [push aside] × 3.6 当作怪物受击初速（覆盖 reaction 800/400）。
// 当前真实实现（t83）默认 'reaction' 不消费 knockbackX；仅 profile.lineA.pushAsidePolicy='legacy-go-times-3.6' 显式 opt-in 才 ×3.6。
// 本夹具无视 profile 的 opt-in 与否、默认就 ×3.6（旧 t80 形态），用于验证行为门禁 BLOCK（R9-opt-in-required + R9-behavior-drift）。
// 接口与 dungeonEngine.resolveT80MonsterKnockbackSpeed 同形。
export function resolveT80MonsterKnockbackSpeed(input: {
  reactionSpeed: number
  decayEnabled: boolean
  knockbackX?: number | null
  profile?: unknown
}) {
  const warnings: string[] = []
  const fallbackUsed: string[] = []
  const raw = input.knockbackX
  const kb = typeof raw === 'number' && Number.isFinite(raw) ? raw : 0
  const scale = 3.6 // T80_PUSH_ASIDE_FALLBACKS.speedPerUnit（旧 Go 近似，未实证）
  let speed = input.reactionSpeed
  let pushApplied = false
  if (input.decayEnabled && kb > 0) {
    speed = kb * scale
    pushApplied = true
    warnings.push(`[t80/SA2-06 旧形态] 默认消费 .atk [push aside]=${kb} × ${scale}（未实证）覆盖 reaction 初速 ${input.reactionSpeed}`)
    fallbackUsed.push('ext:t80.pushAside.speedPerUnit')
  }
  // 旧形态没有 opt-in 门槛：无论 profile 是否显式 opt-in，默认都按 ×3.6 返回；policy 标记为已使用未实证公式
  return { speed, pushApplied, policy: 'legacy-go-times-3.6' as const, warnings, fallbackUsed }
}
