// 由 docs/verify/protocol/evidence/protocol-independent.json 生成逐项覆盖矩阵（docs/verify/protocol/coverage-matrix.md）。
// 运行（仓库根）：node web-client/scripts/protocol/gen-matrix.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..', '..', '..')
const evPath = path.join(repoRoot, 'docs', 'verify', 'protocol', 'evidence', 'protocol-independent.json')
const outPath = path.join(repoRoot, 'docs', 'verify', 'protocol', 'coverage-matrix.md')
const j = JSON.parse(fs.readFileSync(evPath, 'utf-8'))
const c = j.checks
const L = c.L

const lines = []
lines.push('# t26 独立验证：逐项覆盖矩阵（由脚本生成，勿手改）')
lines.push('')
lines.push(`- 生成时间：${new Date().toISOString()}`)
lines.push(`- 数据来源：\`docs/verify/protocol/evidence/protocol-independent.json\`（\`web-client/scripts/protocol/verify-protocol.mjs\` 生成）`)
lines.push(`- 被测提交：\`${j.repoHead ?? 'unknown'}\`（工作区未提交快照；测试时间 2027-01-01 03:29–03:50 +08:00）`)
lines.push('- 口径：id/名称/组来自 `src/main/resources/scripts-ch12/channel/1_*.js`；优先级来自 `docs/reverse/protocol-boundary.md`（t8）并已与 `src/protocol/ids.ts` 三方对齐；"回包分发"= `dispatchProtocolReply` 以空体调用返回 true；"UI"= t22 `actions.ts` 直接 `p.sendXxx` 调用（actions）或 `state.ts` 回调链（state-auto）。')
lines.push('')
lines.push('## 1. 汇总')
lines.push('')
lines.push('| 检查 | 结果 |')
lines.push('|---|---|')
lines.push(`| 服务端命令脚本 | ${c.A.scriptCount} 个，唯一 id ${c.A.uniqueScriptIds} 个 |`)
lines.push(`| C2S 常量表 | ${c.A.c2sCount} 个，与脚本 id 集合一致=${c.A.idsEqual}，名称不一致=${c.A.nameMismatch.length} |`)
lines.push(`| 既有 45 项 | a12Client sendCmd 提取 ${c.B.existingCount} 个，与 EXISTING_C2S_IDS 一致=${c.B.existingMatchesConst} |`)
lines.push(`| 112 缺口 | 提取 ${c.B.missingCount}，t8 文档 ${c.B.t8MissingCount}，一致=${c.B.missingMatchesT8}；P0 ${c.B.p0.impl}/P1 ${c.B.p1.impl}/P2 ${c.B.p2.impl} 与 t8 一致=${c.B.p0.equal && c.B.p1.equal && c.B.p2.equal}；分组不一致=${c.B.groupMismatch.length} |`)
lines.push(`| 发送门面 | 方法 ${c.C.commandsProtoMethods} 个，覆盖缺口 ${c.C.coverCount}/112，未覆盖 ${c.C.missingNotSent.length}（遥测 39/41/127/133/207 由 sendTelemetry 动态发号=${c.C.telemetryDynamicCovered}） |`)
lines.push(`| 回包分发（1:x） | ${c.D.total} 项登记且空体调用返回 true=${c.D.returnedTrue}，抛异常=${c.D.threw.length}，isProtocolReplyId 全 true=${c.D.isProtocolReplyIdAll} |`)
lines.push(`| 下行通知（0:x） | t8 表 ${c.E.t8NotifyIdsCount} 项（${c.E.t8NotifyRowsCount} 行），实现 MISSING_S2C_IDS ${c.E.implMissingCount} 项，集合一致=${c.E.t8VsImplMissingEqual}；动态全零体返回 true=${c.E.returnedTrue}，抛异常=${c.E.threw.length} |`)
lines.push(`| 表外补充下行 | ${c.E.implExtraS2C.join(', ')} |`)
lines.push(`| 声明回调 | ${c.F.declaredCount} 个；dispatch 触发 ${c.F.triggeredCount} 个；declaredNotTriggered=${c.F.declaredNotTriggered.length}（其中 a12Client 触发 4 个既有修复，仅 ${c.F.declaredNeverTriggeredAnywhere.join('、')} 永不触发） |`)
lines.push(`| t8 建议回调覆盖（动态） | ${c.G.rows} 项中 ${c.G.covered} 项按名称命中；4 项为命名差异（非缺口，见 §4） |`)
lines.push(`| UI P0 覆盖 | ${c.H.p0Covered}/${c.H.p0Total}（actions 直接 ${c.H.p0ViaActionsOnly} + state 自动链 ${c.H.p0ViaStateAuto.join(',')}）；未覆盖：${c.H.p0NotInUi.join(',')} |`)
lines.push(`| UI 全部 | actions 调用 ${c.H.uiCallMethods} 个方法 → ${c.H.uiIds} 个命令 id；state 自动链 ${c.H.stateSendMethods.length} 个（${c.H.stateIds.join(',')}）；合计 ${c.H.uiIds + c.H.stateIds.filter(id => !c.H.uiActionsIds.includes(id)).length} 个缺口 id 有 UI 入口；P1 覆盖 ${c.H.p1Covered}/54、P2 覆盖 ${c.H.p2Covered}/12 |`)
lines.push(`| t22 挂载 | state 包装回调 ${c.H.stateWrappedCallbacks} 个，均有声明=${c.H.wrappedNotDeclared.length === 0}；main.ts 是否引用 protocol-ui=${c.K.mainTsProtocolUiRefs}（尚未接线） |`)
lines.push('')

// 分组统计
const groups = new Map()
for (const it of L) {
  if (!groups.has(it.group)) groups.set(it.group, { P0: 0, P1: 0, P2: 0, total: 0, methods: 0, replies: 0, ui: 0 })
  const g = groups.get(it.group)
  g[it.priority]++
  g.total++
  if (it.method) g.methods++
  if (it.replyHandled) g.replies++
  if (it.ui) g.ui++
}
lines.push('## 2. 按组统计（112 项）')
lines.push('')
lines.push('| 组 | P0 | P1 | P2 | 合计 | 有发送方法 | 有回包分发 | 有 UI（actions/state） |')
lines.push('|---|---|---|---|---|---|---|---|')
for (const [name, g] of groups) lines.push(`| ${name} | ${g.P0} | ${g.P1} | ${g.P2} | ${g.total} | ${g.methods} | ${g.replies} | ${g.ui} |`)
lines.push('')

lines.push('## 3. 112 项补齐命令逐项覆盖')
lines.push('')
lines.push('| 号 | 名称 | 组 | 优先级 | 脚本 | 发送门面 | 编码器 | 回包分发 | UI |')
lines.push('|---|---|---|---|---|---|---|---|---|')
for (const it of L) {
  lines.push(`| ${it.id} | ${it.name} | ${it.group} | ${it.priority} | \`${it.script}\` | ${it.method ?? '—'} | ${it.encoder ?? '—'} | ${it.replyHandled ? '✓' : '✗'} | ${it.ui === 'actions' ? 'actions' : it.ui === 'state-auto' ? 'state-auto（71 查重通过后自动）' : '—'} |`)
}
lines.push('')
lines.push('> 说明：P2 遥测 39/41/127/133/207 的发送由 `sendTelemetry(id, payload)` 完成（1 个方法覆盖 5 个号），`sendTelemetry211` 覆盖 211；其余缺口一方法一号。P2 中 59/68/227/211/39/41/127/133/207 无回包或静默，`dispatchProtocolReply` 仍登记为 true 以消费帧。')
lines.push('')

lines.push('## 4. 66 项下行通知逐项对照（t8 §4）')
lines.push('')
lines.push('| 0:x | 名称（t8） | 实际触发回调（动态全零体 256B） | t8 建议 | 覆盖判定 |')
lines.push('|---|---|---|---|---|')
for (const r of c.G.list) {
  lines.push(`| ${r.id} | ${r.name} | ${r.actual.join(', ') || '—'} | ${r.suggested.join(', ')} | ${r.covered ? '✓' : '△ 命名差异'} |`)
}
lines.push('')
lines.push('> 4 项 △ 均为 t8 表使用旧名/简写，不是缺口：225 A12 实际为祭坛 START_MAP（服务端 `altar.js:19`、`dungeon.js:1417`），实现用 `onAltarStartMap`；209 实现用更精确的 `onNpcMood`；157/158 实现用 `onTowerReward`、`onTowerEplp`（t8 行内简写 `onTowerRanking/Reward/Eplp`，156 实际命中 `onTowerRanking`）。0:16/0:4 动态命中 `onTradeClose`、`onStamina`（G 的静态检查曾误报，已改动态）。')
lines.push('')
lines.push('## 5. P0（46 项）UI 覆盖')
lines.push('')
lines.push('| 号 | 名称 | 发送门面 | UI 入口 |')
lines.push('|---|---|---|---|')
for (const it of L.filter(x => x.priority === 'P0')) {
  lines.push(`| ${it.id} | ${it.name} | ${it.method ?? '—'} | ${it.ui === 'actions' ? '面板动作（actions.ts）' : it.ui === 'state-auto' ? 'state-auto（166+167 查重通过后自动发 71）' : '未覆盖（t22 自述边界）'} |`)
}
lines.push('')
lines.push('> 未覆盖：3 EXIT（t22 未做独立按钮；main.ts 已有返回选角 1:7 流程）、18 DELETE_ITEM（无面板按钮；`ProtocolCommands.sendDeleteItems` 已就绪）。71 不是 actions 直接按钮，但 `state.ts` 的 `onGuildCheckResult` 在名称/地址查重都通过后自动 `sendCreateGuild`（168→166→167→71 链），合计 44/46，与 t22 自述一致。1:179 为 P2，UI 有按钮并提示服务端未实现边界（恒回 {0,17}）。')
lines.push('')
lines.push('## 6. 独立脚本发现（事实项）')
lines.push('')
lines.push('| ID | 级别 | 事实 |')
lines.push('|---|---|---|')
for (const f of j.findings) lines.push(`| ${f.id} | ${f.severity} | ${f.fact} |`)
lines.push('')
lines.push('## 7. 0:7 / 0:8 交易邀请、1:234、1:49 动态证据（t35 修复后）')
lines.push('')
lines.push('```json')
lines.push(JSON.stringify({ I: c.I, M: c.M, J2: c.J2, J3: c.J3 }, null, 2))
lines.push('```')
lines.push('')
lines.push('## 8. 关键编码器独立字节对拍')
lines.push('')
lines.push('| 用例 | 结果 |')
lines.push('|---|---|')
for (const k of c.J.cases) lines.push(`| ${k.name} | ${k.pass ? 'pass' : 'FAIL'} |`)
lines.push('')

fs.writeFileSync(outPath, lines.join('\n'), 'utf-8')
console.log('written: ' + outPath + ' (' + lines.length + ' lines)')
