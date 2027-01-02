// t58 演示夹具：t49 旧行为「.map [fixed] → 原地不追击」（等价片段；原 t49 代码已被 t55 撤销，此处按 t55 注释与 t49 复审记录重建，仅用于门禁演示）
export function t49LegacyChase(live: { fixed: boolean }, m: { state: string; aiChasing: boolean }, decision: { dx: number; dy: number }) {
  if (live.fixed) {
    m.state = 'stay'
    m.aiChasing = false
    decision.dx = 0
    decision.dy = 0
    return
  }
  m.state = 'move'
  m.aiChasing = true
}
