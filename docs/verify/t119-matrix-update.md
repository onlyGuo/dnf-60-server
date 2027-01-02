# t119 矩阵/CE 刷新（append-only）：t116/t117/t118 与验收 17/17 401/401、新 dist index-CxSgU7TF.js

- 任务：t119（test-engineer；attempt_id `56fc6282-0b37-4042-99d9-ce4c324bf042`，attempt 1；2027-01-02 08:58–09:03）。
- 写范围：`docs/test/acceptance-matrix.md`、`web-client/scripts/acceptance/render-matrix.mjs`（+ 运行自动 artifact `artifacts/wiring-audit.json` 重写）、本文件。**未改**产品源码 / 测试 / `scripts/audit` / tracked dist / README / 其它文档；**未重跑验收**。
- 输入证据（08:58–09:00 读取，以落盘实测为准）：
  - `docs/verify/t116-hint-batch3.md` 38,119 B / 206 行 / `f1e89ef8…` / 08:37:35
  - `analysis/e2e-final9/README.md` 29,679 B / 169 行 / `f06f4dab…` / 08:56:16（t117 browser-qa，新 dist `index-CxSgU7TF.js` 767,644 B `18e13a2b…`）
  - `docs/review/battle-feel/round-17.md` 38,822 B / 154 非空行（split 197 行）/ `f6817f00…` / 08:57:52（t118 reviewer，verdict=pass，R17-L1..L6 low）
  - `docs/verify/t117-run-acceptance.log` 1,182 B / 19 行 / `491ccf0d…` / 08:42:10
  - tracked dist 08:38:39：`index-CxSgU7TF.js` 767,644 B `18e13a2b8fceecb6…`、`pvfWorker-198r-1f8.js` 88,440 B `3525c8f4…` 未变、`index.html` 5,057 B `51e49c9c…`（引用 `./assets/index-CxSgU7TF.js`）、CSS `22f00de2…`/wasm 未变；旧 `index-DGmLzcPJ.js` 已不在 dist（HTTP 404）。

## 1. 改动（render-matrix.mjs）

- 在 §6 标题前插入 **t116、t117、t118 三段**（共 7,236 字符）：
  - **t116**（web-engineer-2，completed）：toast 队列（`hints/toastQueue.ts` FIFO/时长/dedupe 默认 true/maxQueue 默认 8/dropped；main.ts showToast 入队 + fixedStep tick 镜像、渲染沿用 statusToast、旧后写覆盖消除；onToast 也经 showToast）；任务态 NPC 对话（`hints/npcDialog.ts` turnIn→任务名+solveMsg、inProgress→任务名+conditionMsg、dialogs/questSpeech/「（无对话文本）」、paginateDialogLines 每页 5 行不丢行、advanceDialogCursor；main.ts 经 getNpcQuestStatus、标题「NPC 名 / 任务名」、无任务标题且 hasFavor 才显示「好感度：」、删旧自造 fallback 与 Math.min(5)；真实任务 1016 PVF 文本）；错误码 profile 化（errorText.ts 已知码去「（错误码 N）」未知码保留、ABYSS_TICKET=27、0x16 统一「今日疲劳值已耗尽，无法进入地下城」、useStackableTextForWire + main 第三参、ch12.lineA.json hintErrors 18 键 `fd5dbaac…` 10,537 B、profileData 43,883 B、physicsProfile `4b405b25…` 75,098 B、loadHintTexts 合并 profile+TS）；tutorialtip（`hints/tutorialTips.ts` 50 纯 key、25 条真实中文、order priority→level→no 实测 A 12/B 12/C 1、autoShow/next/close、main 城镇首进城第 1 条 +「下一条」/「关闭」+ 最小弹窗 bNN.img）；测试新增 4 文件 33 项（t116ToastQueue 8、t116NpcDialog 9、t116TutorialTips 11、t116HintErrors 5），data-pvf 179/179、battle 154/154、physics 52/52、acceptance 41/41、protocol 72/72；门禁 exit 0、coverage 70/14/56；遗留如实（toast 样式/上限/去重待证、任务状态机/触发 PC 未实测、分页 UI 最小自造、1:47 仅 wire 分类、错误码说明性中文、报告数字笔误由 round-17 R17-L1/L2/L3 指出）。
  - **t117**（browser-qa，completed）：analysis/e2e-final9/** README 29,679 B/169 行；入口 CDP 5/5 + HTTP 5/5 = dist、旧 index-DGmLzcPJ.js HTTP 404、OPFS 全新零命中；monitor 08:40:57→08:53:17 final=true events 97 全 0 错误、requests 11、wsSent 40/1179B、wsRecv 13/1851B、console.warn 21 全 [lineA:*] provisional、无新告警、0:29=0（未进副本）；① **toast 队列通过**（t117-toast1 184 帧：A 设置二级密码占位 771ms 出现→~3300ms，B 点券商城 1324ms 触发未覆盖 A、~3424ms→~5446ms；两条 FIFO 依次、文本完整；只测 2 条、去重/上限 8/dropped 未测）；② **任务态 NPC 对话部分通过**（任务 1016 inProgress：标题「赛丽亚 · 克鲁敏 / 与赛丽亚的初次见面」，正文「找赛丽亚谈谈。」conditionMsg 1 行 1 页；有任务标题时无「好感度：」；Space 一次即关、再 Space 菜单重现、再点对话同一条；>5 行多页/Space 下一页/继续/turnIn solveMsg 长文本/customText/空占位未实机出现）；③ **tutorialtip 通过**（首进城 1/25「※当角色达到Lv18时， 可以通过任务完成转职」+ 5 条职业列表 + Class Change 图 + 下一条/关闭；下一条→2/25 聊天命令方法 + 聊天窗口图；关闭后未再现；与底部引导条同时存在互不覆盖；「疲劳值:154/156」气泡短暂遮挡引导条中段约 1.5s 后消失，tip-02/03 引导条全文「请点击赛丽亚完成任务， 并接受奖励。」可读；第 25 条/重弹/完整排序/图片精确尺寸未验证）；④ **错误码部分通过**（实时 toast 无「（错误码 N）」；带码失败路径未触发未测：1:46 背包满/1:15/1:16 疲劳/1:48 19/22/1:47 失败，未改 DB/背包、未进副本）；⑤ 引导条回归通过（全文可见、X 可关）；⑥ 回归：城镇双击/Shift 不加速通过（单按右 +97 px/1013ms、单按左 −118、双击+按住 +120 px（heldMs 1215）、单按左 −124、Shift+右 +122 px（heldMs 1022），均 walk 121.55 量级远低 dash 243）；Town Map 悬停洛兰 5 行 tooltip 仍正常（悲鸣洞穴 vs PC 黑暗玄廊已知差异不变）；X/Z 本轮未进副本未测；未达成如实列举。
  - **t118**（reviewer，completed）：round-17 154 非空行（split 197 行）/ 38,822 B / `f6817f00…` / 08:57:52，**verdict=pass**；独立临时构建与 tracked dist 6/6 逐字节一致（index-CxSgU7TF.js 767,644 B `18e13a2b…`、pvfWorker-198r-1f8.js 88,440 B `3525c8f4…`、CSS 5,040 B `22f00de2…`、index.html 5,057 B `51e49c9c…`、core.wasm/wasm_exec 未变；旧 index-DGmLzcPJ.js 不在）；独立复跑 tsc 0、t116ToastQueue 8/8、t116NpcDialog 9/9、t116TutorialTips 11/11、t116HintErrors 5/5、t110PvfString 7/7、t110-hint-text 7/7（报告写 11 项为笔误）、t98-feedback-text 4/4、t98-feedback-wiring 6/6、battle 154/154、data-pvf 179/179、protocol 72/72、protocol-ui 32/32、physics 52/52、acceptance 41/41、integration 11/11、wasm 5/1140/0；主门禁默认/strict exit 0（infos 50、coverage 70/14/56、demo t49 exit 2 R1+R2）；行为门禁默认/strict exit 0（四模型 drift 0、attackSpeed divide、demo 四反例 exit 2）；自检 21/21；captain run-acceptance 17/17、401/401、failed=0；**无阻断/中风险；6 条 low（不阻断）**：R17-L1 t116 报告 profileData.ts 写 37,671 B（实测 43,883 B 9e9eace7…）；R17-L2 报告 t110-hint-text 写「11 项」（实测 7 项 7/7、protocol 合计 72/72）；R17-L3 报告 priority 写「A 13」而合计 26>25（实测 A 12/B 12/C 1）；R17-L4 errorText.ts L191-193 JSDoc 旧文案/附错误码；R17-L5 tutorialTips.ts nextTutorialTip 注释「按 no 顺序」与展示顺序 priority→level→no 不一致；R17-L6 pvfPanels getNpcQuestStatus 对未预载任务（peekQuest 未命中）会先跳过、首次打开可能退回普通 dialogs（常态已由预载覆盖、边缘竞态未浏览器实测）。
  - t120（web-engineer-2，R17 low 文档收尾）当前 in_progress——按 team.json 状态列入交付行，不写结论。
- 交付行：完成列表加 `t104/t107/t116/t117/t118 均已交付/复审`；状态串加 t116/t117/t118（verdict=pass、6 条 low）/t119/t120（动态状态）；补「t119 仅补记 t116–t118 文案并重渲染，未重跑验收（artifacts 来自 captain 08:42:10 全量验收：acceptance-report 2a3c99439a25… 25,349 B、17/17、401/401、failed=0、skipped=0）」。
- §2 标题：改为「artifacts 来自 captain 08:42:10 全量验收（t110/t111/t112/t116 合并后 tracked dist index-CxSgU7TF.js 767,644 B 18e13a2b… 08:38:39 重建；ACCEPTANCE PASSED 17/17、401/401、failed=0、skipped=0；docs/verify/t117-run-acceptance.log）；t119 仅补记 t116–t118 文案并重渲染，未重跑验收」。
- §6 标题：`…+t88+t98..t120 遗留`；wiring 说明改为「t119 按 t110-t112+t116 合并后最终字节重核」。
- §5.3「CE 现状」注记更新为（t119 核对，artifacts 来自 08:42:10 全量验收）：CE 保持 **partial 10/17**（tests 190/190、stale=false、shaMatch=true、checkedAt 2027-01-02T00:39:15.764Z；48,657 B）——passed CE-01/02/06/08/09/10/11/12/13/14；partial CE-03/04/05/15/16/17；blocked CE-07；攻速 t102 默认 divide 已落地（t104 console.warn 证实、CE-05 landed=true）但 EXE 消费点未定位 → CE-05 仍 partial/待证；t110–t112 与 t116 的改进、t113/t117 浏览器实测、t114/t118 复审均不改变 CE partial 口径；t114/t118 未改产品源码与 tracked dist。

## 2. 矩阵渲染与核对（本地 09:00:14–09:00:17）

- `node web-client/scripts/acceptance/render-matrix.mjs` → exit 0；脚本内部打印 `wrote … (433 lines)`，以文件实测为准。
- **矩阵 `docs/test/acceptance-matrix.md`（t119 标 completed 前）：mtime 2027-01-02T01:00:17.356Z（本地 2027-01-02 09:00:17）、254,609 B（较 t115 的 242,089 B +12,520）、458 行（+3）、生成时间 01:00:15.446Z、无 NaN**；标完成后重渲染一次，最终数值见 append-only 证据。
- 渲染后实测 true：t116/t117/t118 三段存在；`t116（web-engineer-2，completed）提示体系第三批`、`t117（browser-qa，completed；attempt 1）新 dist 浏览器实测`、`t118（reviewer，completed；attempt c1835a68…）`；`index-CxSgU7TF.js 767,644 B 18e13a2b`、`index-DGmLzcPJ.js HTTP 404`、`final=true、events 97`、`t117-toast1`、`「当前账号点券余额：0 点券」`、`与赛丽亚的初次见面`、`找赛丽亚谈谈。`、`tutorialtip`、`Lv1~Lv2`、`悲鸣洞穴`、`黑暗玄廊`、`+97 px`、`+120 px`、`+122 px`、`verdict=pass`、`R17-L1`、`R17-L6`、`154 非空行`、`38,822 B`、`29,679 B`、`38,119 B`、`401/401`、`17/17`、`partial 10/17`、`tests 190/190`、`CE-03/04/05/15/16/17 partial`、`CE-07 blocked`、`CE 现状（t119 核对，artifacts 来自 08:42:10 全量验收）`、`artifacts 来自 captain 08:42:10 全量验收`、`t119 仅补记 t116–t118 文案并重渲染`、`t119（最终矩阵/CE 刷新）=in_progress`（标完成后重渲染为 completed）、`t120（R17 low 文档收尾）=in_progress`；`※当角色达到Lv18时， 可以通过任务完成转职` 为 true（首轮核对串手误写「转译」故显示 false，非渲染问题）。

## 3. artifacts（未重算；09:00 核对）

| artifact | 时间 | 读数 |
|---|---|---|
| `acceptance-report.json` | 08:42:10，25,349 B，sha `2a3c99439a25b8e8…` | generatedAt `2027-01-02T00:42:10.018Z`；**17/17 套件、401/401 用例、failed=0、skipped=0**；全 17 阶段 passed |
| `combat-experience-status.json` | 08:39:15，48,657 B，sha `e050093e12d0c62d…` | **partial 10/17**、tests **190/190**、stale=false、shaMatch=true、checkedAt `2027-01-02T00:39:15.764Z`；passed CE-01/02/06/08/09/10/11/12/13/14；partial CE-03/04/05/15/16/17；blocked CE-07；R2-A10 blocked |
| `combat-experience-test-output.json` | 08:39:15，51,782 B | 三套真实测试输出（合计 190） |
| `behavior-drift-gate-status.json` | 08:42:05，15,567 B | passed 3/3；A exit 0 {blockers 0,warnings 0,infos 0,models 4}、modelsOk=true、sanityOk=true |
| `unverified-semantics-gate-status.json` | 08:41:23，3,236 B | passed 3/3（G1 strict 0/0/infos 50、consumed 107、fallbacks 132、fallbackConsumed 40、codeMagic 919、commentMagic 446；自检 21/21） |
| `d1-status.json` / `room02-status.json` | 08:39:10 / 08:39:11 | passed 无 stale；room02 passed 7/7 |
| `wiring-audit.json` | 09:00:17（render-matrix 既有行为重写，21,386 B 同大小） | wired 57/57、legacy 13/13、pending 9/9、pendingUnexpectedlyFixed [] |

- tracked dist 未动：index-CxSgU7TF.js 767,644 B 08:38:39、index.html 5,057 B（引用 assets/index-CxSgU7TF.js）；旧 index-DGmLzcPJ.js 不存在（False）。

## 4. 备注

- round-17.md 实测 38,822 B / 154 非空行 / split 197 行 / sha `f6817f0000faf217…` / 08:57:52（captain 消息称 154 行；t118 输出称 154 行；与实测一致）。
- t118 的 attempt 取自 team.json 任务描述（`c1835a68-db27-4588-ac5b-74923a3d082d`），非本轮执行 attempt。
- 本轮仅改 render-matrix.mjs（175,349→187,724 B）与 docs/test/acceptance-matrix.md，新增 docs/verify/t119-matrix-update.md；%TEMP%\t119-* 已清理；未改产品源码/测试/dist/audit 脚本/README。

## 5. 最终渲染（t119 标 completed 后重渲染，本地 2027-01-02 09:01:26–09:01:29）

- 矩阵 `docs/test/acceptance-matrix.md`：**mtime 2027-01-02T01:01:29.298Z（本地 09:01:29）、254,605 B、458 行、生成时间 01:01:27.364Z、无 NaN**（较前一次 01:00:17.356Z / 254,609 B / 458 行，状态变化使字节 −4）。
- 渲染后实测 true：`t119（最终矩阵/CE 刷新）=completed（test-engineer）`；`t120（R17 low 文档收尾）=completed（web-engineer-2）`（撰写时 team.json 为 in_progress，最终渲染前已 completed）；`t118（reviewer 独立复审 round-17，verdict=pass；6 条 low）=completed（reviewer）`；`t117（新 dist 浏览器实测）=completed（browser-qa）`；`t116（提示体系第三批…）=completed（web-engineer-2）`；三段（t116–t118）存在；`CE 现状（t119 核对，artifacts 来自 08:42:10 全量验收）`、`partial 10/17`、`tests 190/190`、`verdict=pass`、`154 非空行`、`38,822 B` 均 true。
- artifacts 未变：acceptance-report 08:42:10 25,349 B sha `2a3c99439a25b8e8…`（17/17、401/401、failed=0、skipped=0）；CE 08:39:15 48,657 B sha `e050093e12d0c62d…`（partial 10/17、tests 190/190、stale=false、shaMatch=true）；gate16 08:41:23、gate17 08:42:05、d1/room02 维持；仅 wiring-audit.json 09:01:29 由 render-matrix 既有行为重写（21,386 B 同大小）。dist 未动（index-CxSgU7TF.js 767,644 B 08:38:39；旧 index-DGmLzcPJ.js 不存在）。
