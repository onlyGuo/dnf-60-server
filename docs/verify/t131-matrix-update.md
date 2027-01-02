# t131 最终验收 + 矩阵/CE 刷新（append-only）：t129 R18 修复、t130 round-19 pass、全量 17/17 405/405

- 任务：t131（test-engineer；attempt_id `abe1a398-ffce-40f7-8031-acc5ebe3355e`，attempt 1；2027-01-02 11:52–11:59）。
- 写范围：`docs/test/acceptance-matrix.md`、`web-client/scripts/acceptance/render-matrix.mjs`（+自动 artifacts）、本文件。未改产品源码/测试/dist/audit 脚本。

## 1. 输入（落盘实测）

- `docs/review/battle-feel/round-19.md` 25,488 B / 137 非空行（split 173 行）/ sha256 `7c448060b51db504…` / 11:50:39：**verdict=pass**，t129 的 R18-F1/F2/F3 全部关闭，无新阻断；4 条 low（R19-L1 t124 报告 §2 保留 10:12 历史快照行、以 t129 修订块为准；R19-L2 更正段引号引用旧口径「仅 29」属更正语境；R19-L3 11:29:16 的 405/405 不含 t129 新测试，待 t131 重跑；R19-L4 13 个带攻击动作的纯 -1 mob 中 kungfulizard 等 PC 行为未实证）。
- t129 报告（`docs/verify/t129-r18-fix.md` 22,448 B / 210 行 / `5881a82e…`）、`docs/verify/t124-ai-gate.md` 48,468 B / 260 行 / `ad50d769…`、t124AiGate.test.ts 32,634 B `c3e845b6…`（13 项）、t129PureReturnGate.test.ts 10,902 B `6dc87df2…`（3 项）、aiParser.ts 16,718 B `14b3258a…`（仅头注释改 58 口径）。
- 独立复算（t130-recount.mjs）：470 Action.ai → ready 58（29 cooltime + 29 纯 return：26 -1/2 0/1 1）/unknown 412；1135 .mob → 546 pick（473 unknown/41 纯 return（38 -1/2 0/1 1）/32 cooltime）；纯 -1 带攻击动作 13、无攻击 25；纯 0 带攻击 bomb_thrower（atk 4）/wedding_goblin（0）；纯 1 带攻击 guardianspearman（2）；monster 多动作 387、attackMotionPaths 非空 460、交集 0；sample/sample2 各 3 动作/attackMotionPaths=[]/cooltime=[0,0,0,0]。
- 产品未变：monsterAi 0135c3a7… 66,558、dungeonEngine efd2dee2… 315,614、main 3c64d0aa… 279,058、pvfPanels 654a6701… 108,009；dist index-B5s1MVga.js 783,105 B `9decf873…` 10:48:48 未动；独立构建 6/6 IDENTICAL。

## 2. t131 重跑全量验收（11:52:44–11:55:54）

- `node web-client/scripts/acceptance/run-acceptance.mjs`：**ACCEPTANCE PASSED: suites 17/17, tests 405/405, failed=0, skipped=0**（RUN_EXIT=0）。
- 阶段（tests/pass）：acceptance 41/41、physics 52/52、data-pvf 183/183、protocol 72/72、protocol-ui 32/32、integration 11/11、baseline 14/14（合计 405）；tsc exit 0、wasm、d1、room02、CE、check-map、wiring-audit、unverified-semantics-gate 122808ms、behavior-drift-gate 40191ms、vite build 2077ms 全部 passed。
- **新 acceptance-report.json**：generatedAt `2027-01-02T03:55:54.701Z`、mtime `2027-01-02T03:55:54.704Z`（本地 11:55:54）、25,393 B、sha256 `f6e3b7872faa…`、17/17、405/405、failed=0、skipped=0。
- **CE tests 统计口径说明**：run-acceptance 的 405 tests 为 acceptance 41 + physics 52 + data-pvf 183 + protocol 72 + protocol-ui 32 + integration 11 + baseline 14，**不含 tests/battle**（battle 由「战斗体验状态」阶段执行并计入 CE artifact）。t129 新增 6 项 battle 测试（t124AiGate +3、t129PureReturnGate +3）已计入 CE：**CE tests 226→232/232**（battle 196/196、integration 11/11、data 25/25）；因此 run-acceptance 的 405 与 t128 相同而非 408，captain 消息中的「预期 408」未出现属正常统计口径（battle 不在 run-acceptance 总数内）。captain 知悉。
- **新 combat-experience-status.json**：checkedAt `2027-01-02T03:53:09.063Z`、mtime `03:53:09.072Z`、53,208 B、sha256 `be3b8600cac6a45e…`、**partial 10/17**（passed 10 + partial 7 + blocked 0）、tests **232/232**、stale=false、shaMatch=true；items：CE-01/02/06/08/09/10/11/12/13/14 passed；CE-03/04/05/07/15/16/17 partial；blocked 0；CE-07 partial/landed=true。
- 其它 artifacts：behavior-drift-gate-status 15,567 B 11:55:52 passed 3/3（A exit 0 {0,0,0,models 4}）；unverified-semantics-gate-status 3,236 B 11:55:12 passed 3/3（infos 50、consumed 107、fallbacks 132、fallbackConsumed 40、codeMagic 921、commentMagic 449；自检 21/21）；d1 11:53:01 passed stale=false；room02 11:53:02 passed 7/7 stale=false；wiring-audit 11:31:30（t128 render 时写；此后 render-matrix 重写）wired 57/57、legacy 13/13、pending 9/9；combat-experience-test-output 11:53:09 62,510 B。

## 3. 矩阵改动

- L520 的「t129（web-engineer-1，R18 修复，进行中）」占位整行替换为 **t129（web-engineer-1，completed）段 + t130（reviewer，completed；round-19）verdict=pass 段**：
  - t129：R18-F1 保留纯 [return] -1→veto；报告/aiParser 头注释 ready 58/470（29 cooltime + 29 纯 return：26 -1/2 0/1 1；412 unknown）；1135 .mob → 546 pick → 473 unknown/41 纯 return（38 -1、13 带攻击动作）/32 cooltime；13 怪名单与判断（3 riding 坐骑/2 rx78/3 goblin_serve/3 glig/timerunner）；kungfulizard 等 PC 行为未实证列遗留；R18-F2（sample/sample2 各 3 动作、attackMotionPaths=[]、hasAttackMotion=false 不禁用轮转）、R18-F3（1134→1135）；t124AiGate 13/13（+T129-PURE-RETURN-PARSE/GATE/UNKNOWN-THREE-ROTATE）、t129PureReturnGate 3/3（真实 stepDungeon 240 tick：纯 -1 launches=0、已发起动作播完、cds[0]=3500；纯 0/1 allow 轮转 0→1；foreman unknown 对照仍轮转）；battle 196/196；产品逻辑与 dist 未变；时点说明（t129 测试晚于 t128 405/405）。
  - t130：round-19 137 非空行/25,488 B/7c448060…/11:50:39；R18-F1/F2/F3 全部关闭；独立复算逐项一致（58/470、412、1135、546、473/41/32、13 带攻击/25 无攻击、387/460/0、sample 3 动作等）；新增测试真实性（13/13、3/3）与独立复跑（tsc 0、battle 196/196、data-pvf 183、physics 52、acceptance 41、integration 11、protocol 72、protocol-ui 32、wasm 1140/0、baseline 14/14、门禁 default/strict exit 0、demo t48 exit 2、自检 21/21）；产品/ dist 未变；4 条 low R19-L1..L4 与结论（captain 可按 t129 收尾，待 t131 新 artifacts）。
- 交付行：done-list 加 t129，并改「t127 round-18 复审=needs_revision（failed）→ t129（修复）→ t130 round-19 复审 verdict=pass（R18-F1..F3 关闭）」；状态串加 t130（reviewer round-19，verdict=pass；4 条 low）、t131（最终验收 + 矩阵/CE 刷新）（动态 teamTaskStatus）。
- §2 标题：改为「artifacts 来自 t131 重跑全量验收（tracked dist index-B5s1MVga.js 783,105 B 9decf873… 10:48:48 重建；ACCEPTANCE PASSED 17/17、405/405、failed=0、skipped=0；acceptance-report 2027-01-02T03:55:54.701Z、25393 B、sha f6e3b7872faa…；405 为 acceptance 41+physics 52+data-pvf 183+protocol 72+protocol-ui 32+integration 11+baseline 14，tests/battle 196/196 由 CE 阶段执行并计入 CE tests 232/232）；t131 补记 t129/t130 文案并重渲染」。§6 标题 `…t98..t131 遗留`。wiring 说明改为 t131 按 t124/t125/t129 最终字节重核。
- §5.3 CE 现状整行替换为 t131 版：CE 保持 **partial 10/17**（tests 232/232、stale=false、shaMatch=true、checkedAt 2027-01-02T03:53:09.063Z；53,208 B；sha be3b8600cac6a45e）——passed CE-01/02/06/08/09/10/11/12/13/14；partial CE-03/04/05/07/15/16/17；blocked 0；CE-07 仍 partial（landed=true；t124 最小子集 + t129 更正 ready 58/470 口径；保留纯 [return] -1 veto，13 个带攻击动作 mob 的 PC 行为未实证；全量 CNRDAIThink 状态机未接）；攻速 t102 默认 divide（EXE 消费点未定位 → CE-05 仍 partial/待证）；t121–t126/t127/t129/t130 不改变 partial 口径；t129 只改注释/报告/测试、产品源码与 tracked dist 未变。

## 4. 渲染与核对

- 首次渲染前：`node web-client/scripts/acceptance/render-matrix.mjs` exit 0（11:56:57–11:57:00）；脚本内部打印「(442 lines)」，以文件实测为准。
- **矩阵 docs/test/acceptance-matrix.md（t131 标 completed 前）：mtime 2027-01-02T03:57:00.917Z（本地 11:57:00）、293,578 B（较 t128 的 279,843 B +13,735）、467 行（+1）、生成时间 03:56:58.410Z、无 NaN**；标 completed 后重渲染一次，最终数值见 append-only 证据。
- 渲染后核对 true：t129（web-engineer-1，completed）段、t130（reviewer，completed；round-19）verdict=pass 段；CE 现状（t131 核对，artifacts 来自本轮重跑全量验收）、partial 10/17、tests 232/232、CE-07 仍 partial（landed=true）、blocked 0、405/405、17/17、f6e3b7872faa、25393 B、battle 196/196、R18-F1/F2/F3、R19-L1..L4、ready 58/470、1135、13 个带攻击动作、sample.mob/sample2.mob；t129=completed、t130=completed（reviewer）、t131=in_progress（标完成后重渲染为 completed）。

## 5. 备注

- round-19.md 实测 25,488 B / 137 非空行 / split 173 行 / sha `7c448060b51db504…` / mtime 2027-01-02T03:50:39.431Z（本地 11:50:39）。
- 本轮只改 render-matrix.mjs（215,583→约 229 KB）与 docs/test/acceptance-matrix.md（+自动 artifacts 重写），新建 docs/verify/t131-matrix-update.md；未改 combat-experience-status.mjs/产品/测试/dist/audit；%TEMP%\t131-* 已清理。
