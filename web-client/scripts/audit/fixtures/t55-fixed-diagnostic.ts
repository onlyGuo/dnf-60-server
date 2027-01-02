// t58 演示夹具：t55 修复后的正确形态（fixed 仅诊断，不限制移动）
export function t55FixedDiagnostic(live: { fixed: boolean; monsterId: number }, m: { state: string }, warn: (k: string, msg: string) => void) {
  m.state = 'move'
  if (live.fixed === true) {
    warn('t55:fixed-not-immobile:' + live.monsterId, '[t55] 怪物带 .map [fixed]：语义未实证，按普通怪物移动（诊断）')
  }
}
