# t115 矩阵/CE 刷新（append-only）：t110–t114 与验收 17/17 385/385、新 dist index-DGmLzcPJ.js

- 任务：t115（test-engineer；attempt_id `96498178-0263-460a-9cd1-014cdb05a89a`，attempt 1；2027-01-02 07:45–07:52）。
- 写范围：`docs/test/acceptance-matrix.md`、`web-client/scripts/acceptance/render-matrix.mjs`（+ 运行自动 artifact `artifacts/wiring-audit.json` 重写）、本文件。**未改**产品源码 / 测试 / `scripts/audit` / tracked dist / README / 其它文档；**未重跑验收**。
- 输入证据（07:45–07:48 读取，以落盘实测为准）：
  - `analysis/e2e-final8/README.md` 29,941 B / 160 行 / `e37a5559…` / 07:44:56（t113 browser-qa）
  - `docs/review/battle-feel/round-16.md` 30,871 B / 140 非空行（split 182 行）/ `c17e06c2…` / 07:36:17（t114，verdict=pass）
  - `docs/review/battle-feel/round-15.md` 23,698 B / `983790b9…` / 07:07:50（t110 round-15 pass）
  - `docs/verify/t110-hint-batch1.md` 17,998 B / 108 行 / `2b149714…` / 07:09:46；`t111-portal-return.md` 20,398 B / 199 行 / `f3d72464…` / 06:25:45；`t112-hint-batch2.md` 20,597 B / 152 行 / `5682ee92…` / 07:19:33
  - `docs/verify/t113-run-acceptance.log` 1,182 B / 19 行 / `3391af0e…` / 07:24:40
  - tracked dist 07:20:22：`index-DGmLzcPJ.js` 758,533 B `f1708984d8f1ed06…`、`pvfWorker-198r-1f8.js` 88,440 B `3525c8f4ab49662b…`、`index.html` 5,057 B `88b5ca59ecf22c5c…`（引用 `./assets/index-DGmLzcPJ.js`）、CSS 5,040 B `22f00de2…` 未变；旧 `index-BlZU7o4C.js` 已不在 dist（HTTP 404）。

## 1. 改动（render-matrix.mjs）

- §5.4 删除「后续进行中（t109–t111…不写结论）」占位行，替换为 **t110、t111、t112、t113、t114 五段**（7,274 字符）：
  - **t110**（web-engineer-2，completed）：PVF `.str` API（hints/pvfString.ts、pvfWorker `getPvfStrings`、resourceManager.readPvfStrings、pvfCatalog.getPvfString）；errorText 扩展错误码 + HintRuntime/setHintRuntime，1:46 背包满清洗 `game_server_msg_133` →「物品栏空间不足！」；hints/guideBar.ts + hintTexts.ts：`tutorialinfo.etc [text] 6 → <4::tutorial_text_6>`，城镇最小近似引导条 + ✕ 关闭本会话；NPC 对话复核来自 PVF，仅补「好感度：」标签（无数值）；测试 data-pvf 168/168、protocol 72/72、battle 132→137；遗留如实（引导状态机/逐像素样式、tutorialtip 未渲染、HINT_TEXT_OVERRIDES 为 TS 常量、1:47 错误码不可得等）。
  - **t111**（web-engineer-1，completed）：`computePortalReturnPoint`（pvfCatalog L134-161）镜像 Java `TownCatalog.computeReturn` L130-182（walk 并集包围盒、midX=trunc((minX+maxX)/2)、portalMid=portal.x+trunc(w/2)、rx=portalMid>=midX?x−75:x+w+75、ry=y+trunc(h/2)、夹取、无 walk→null）；`computePortalSpawn` 回指门分支改用之、±26/±38 与 hitsPortal 移除；`lineA.townPortalTrigger.yTolerancePx` 默认 6/provisional/非法回 6（ch12.lineA.json 5beac6f7… 8,676 B）；main.ts 只改 Y 容差，isMoving/冷却/(−1,−1)/(−2,−2) 未改；t111 测试 7/7；遗留（dir 3/5 provisional、−1,−1 最后一条、safeReturn、walkRects 来源、样品无门、PC 未实证）。
  - **t112**（web-engineer-1，completed）：chatHint.ts classifyChatMessage 按 `etc/chatsystem.etc` 枚举分类；onMegaphone（0:130→horn 栏）/onWhisper（0:65 进 tab、error 1/77 系统栏）；npcMenu.ts（标题 def.name、物品店/商城、PC 顺序、去取消、passpad 占位 toast）；worldTooltip.ts + pvfPanels 多行 tooltip；t112 测试 5/5；遗留（PC 样式未实测、二级密码仅占位、区域名 WORLD_AREA_NAMES、与 PC「黑暗玄廊」差异→PVF「悲鸣洞穴」未硬编码、T112-TOOLTIP 副本名测试内常量）。
  - **t113**（browser-qa，completed）：analysis/e2e-final8/** README 29,941 B/160 行；dist index-DGmLzcPJ.js 758,533 B f1708984…；CDP 5 + HTTP 5 与 dist 一致、旧 index-BlZU7o4C.js HTTP 404、OPFS 全新零命中；monitor 07:22:22→07:41:42 final=true events 253 全 0 错误、wsSent 101/3069B、wsRecv 41/2832B、warn 88 全既有 provisional、无 [t110]/[t112] 新告警、0:12/0:130/0:65/0:32=0；① 引导条部分通过（黄 ! 块 RGB 250,204,56 + 深色条 + 白字 + ✕，X=逻辑 533,412 点后消失本会话不再现；文本中段被「疲劳值:158/158」遮挡，全文未直接读到）；② NPC 菜单/对话通过（左键打开——右键无反应；标题「赛丽亚·克鲁敏」、6 项 对话/物品店/学习技能/任务/商城/设置二级密码、无取消；设置二级密码 toast「…功能尚未开放（占位）」约 0.35s；对话「好感度：」无数字 + PVF 正文 + (1/5) Space继续）；③ Town Map 多行 tooltip 通过（悬停洛兰 逻辑 529,300 → Lv1~Lv2 / 洛兰 / 洛兰深处 / 比尔马克帝国试验场 / 悲鸣洞穴；与 PC t97 第 4 个「黑暗玄廊」差异如实、按 PVF wdm 未硬编码）；④ 传送门部分通过（赛丽亚房间 (474,234) ArrowDown 2500ms → 艾尔文防线 (655,335)；ws 1:48×1、0:24×3；ArrowUp 被挡 y=196 未反向；未与 Java computeReturn 逐位对照、yTolerance 6 未做不同容差对照、t82 副本 1:48 门问题未复测）；⑤ 0:12/0:130/0:65 未验证（单人无喇叭/私聊）；⑥ 失败提示未验证（未制造背包满/换房失败）；⑦ 回归：城镇双击/Shift 不加速通过（单按右 +124 px/1010ms、单按左 −124、双击+按住 +136 px、Shift+右 +108 px，均 walk 121.55 量级远低 dash 243）；X 第 1 次打空、右移后第 2 次命中 226x 叠字 + 4 Combo 50%、ws.sent 1:42 0→4、(0,0) 4 只全清；Z 本轮未测、副本内 dash 未验证；未涉及 `.act` 怪/多怪种/0 速怪。未达成/未验证如实列举。
  - **t114**（reviewer，completed）：round-16 `docs/review/battle-feel/round-16.md` 140 非空行 / 30,871 B / c17e06c2… / 07:36:17，**verdict=pass**；独立构建与 tracked dist 6/6 逐字节一致（index-DGmLzcPJ.js f1708984d8f1ed06、pvfWorker-198r-1f8.js 3525c8f4ab49662b、CSS 22f00de2、index.html 88b5ca59、wasm 未变；旧 index-BlZU7o4C.js 不存在）；t111/t112/t110 全部通过（逐行等价、锚点、未硬编码、如实记录差异）；独立复跑 tsc 0、t99 4/4、t111 7/7、t112 5/5、t110 7/7×3、data-pvf 168/168、protocol 72/72、protocol-ui 32/32、battle 137/137、physics 47/47、acceptance 41/41、integration 11/11、wasm 5/1140/0、门禁 default/strict exit 0、demo exit 2、自检 21/21；4 条 low 不阻断：R16-L1 t112 报告 §6 coverage 50→53/64→67 未记、R16-L2 行号漂移、R16-L3 报告 dist 快照以最终为准、R16-L4 T112-TOOLTIP 副本名测试内常量（真实 PVF 已核对一致）。
- 交付行：完成列表加 t104/t107… 已有；补 t110–t114/t115 状态（t109=completed、t110/t111/t112 completed、t113 completed、t114 completed + verdict=pass、t115 标完成后重渲染为 completed）。
- §2 标题：改为「artifacts 来自 captain 07:24:40 全量验收（t110/t111/t112 合并后 tracked dist index-DGmLzcPJ.js 758,533 B f1708984… 07:20:22 重建；ACCEPTANCE PASSED 17/17、385/385、failed=0、skipped=0；docs/verify/t113-run-acceptance.log）；t115 仅补记 t110–t114 文案并重渲染，未重跑验收」。
- §6 标题：`…+t88+t98..t115 遗留`。
- §5.3「CE 现状」注记更新为（t115 核对，artifacts 来自 07:24:40 全量验收）：CE 保持 **partial 10/17**（tests 173/173、stale=false、shaMatch=true、checkedAt 2027-01-01T23:20:58Z）；passed CE-01/02/06/08/09/10/11/12/13/14；partial CE-03/04/05/15/16/17；blocked CE-07；攻速 t102 默认 divide（t104 console.warn 证实、CE-05 landed=true）但 EXE 消费点未定位 → CE-05 仍 partial/待证；t110–t112 的提示/传送门改进与 t113/t114 不改变 CE partial 口径；t114 只改文档/测试记录，产品源码与 tracked dist 未变。
- §6 wiring 说明行改为「t115 按 t110-t112 合并后最终字节重核；t43 原为 round-7 修复后 t80+t83+t84+t85+t86」。

## 2. 渲染过程与核对（本地 07:48:30–07:48:32）

- 首次渲染 exit 1：`TypeError: "- **t113…`.act is not a function` —— t113 段末尾 `` `.act` `` 反引号未转义导致模板字符串截断；定位后改为 `` \`.act\` ``（仅此一处），`node --check` exit 0，重渲染 exit 0。
- 脚本内部打印 `wrote … (430 lines)`，以文件实测为准。
- **矩阵 `docs/test/acceptance-matrix.md`（t115 标 completed 前）：mtime 2027-01-01T23:48:32.604Z（本地 07:48:32）、242,091 B、455 行（t108 时 226,782 B / 451 行 → +15,309 B、+4 行）、生成时间 23:48:30.842Z、无 NaN**；标完成后重渲染一次，最终数值见 append-only 证据。
- 渲染后实测 true：t110/t111/t112/t113/t114 五段均存在；旧「后续进行中（t109–t111」占位 idx = −1（已清除）；t113 段 `index-DGmLzcPJ.js 758,533 B f1708984`、`index-BlZU7o4C.js HTTP 404`、`final=true、events 253`、`无 [t110]/[t112] 新告警`、`RGB 250,204,56`、`疲劳值:158/158`、`功能尚未开放（占位）`、`好感度：`、`Lv1~Lv2`、`比尔马克帝国试验场`、`悲鸣洞穴`、`黑暗玄廊`、`(655,335)`、`1:48×1`、`0:24×3`、`+124 px`、`+136 px`、`+108 px`、`226x`、`4 Combo`、`verdict=pass`、`R16-L1`、`R16-L4`、`385/385`、`partial 10/17`、`tests 173/173`、`CE-03/04/05/15/16/17 partial`、`CE-07 blocked`、`CE 现状（t115 核对，artifacts 来自 07:24:40 全量验收）`、`artifacts 来自 captain 07:24:40 全量验收`、`t113（新 dist 浏览器实测）=completed`、`t112（提示体系第二批…）=completed`、`t114（reviewer 独立复审 round-16，verdict=pass；4 条 low）=completed`、`t115（最终矩阵/CE 刷新）=in_progress`（标完成后重渲染为 completed）。

## 3. artifacts（未重算；07:48 核对）

| artifact | 时间 | 读数 |
|---|---|---|
| `acceptance-report.json` | 07:24:40，25,185 B，sha `db47fe1b6509e25e…` | generatedAt `2027-01-01T23:24:40.667Z`；**17/17 套件、385/385 用例、failed=0、skipped=0**；全 17 阶段 passed（tsc、acceptance 41/41、physics 47/47、data-pvf 168/168、protocol 72/72、protocol-ui 32/32、integration 11/11、baseline 14/14、wasm、d1、room02、CE、check-map、wiring、gate16、gate17、vite build） |
| `combat-experience-status.json` | 07:20:58，48,560 B | **partial 10/17**、tests **173/173**、stale=false、shaMatch=true、checkedAt `2027-01-01T23:20:58.293Z`；passed CE-01/02/06/08/09/10/11/12/13/14；partial CE-03/04/05/15/16/17；blocked CE-07；R2-A10 blocked |
| `combat-experience-test-output.json` | 07:20:58，47,660 B | 三套真实测试输出（battle/integration/data，合计 173） |
| `behavior-drift-gate-status.json` | 07:24:35，15,567 B | passed 3/3；A exit 0 {blockers 0,warnings 0,infos 0,models 4}、modelsOk=true、sanityOk=true |
| `unverified-semantics-gate-status.json` | 07:23:20，3,235 B | passed 3/3（G1 strict 0/0/infos 50、consumed 107、fallbacks 132、fallbackConsumed 40、codeMagic 919、commentMagic 445；自检 21/21） |
| `d1-status.json` / `room02-status.json` | 07:20:53 / 07:20:54 | passed 无 stale；room02 passed 7/7 |
| `wiring-audit.json` | 07:48:32（render-matrix 既有行为重写，21,386 B 同大小） | wired 57/57、legacy 13/13、pending 9/9、pendingUnexpectedlyFixed [] |

- tracked dist 未动：index-DGmLzcPJ.js 758,533 B 07:20:22、pvfWorker-198r-1f8.js 88,440 B、index.html 5,057 B；旧 index-BlZU7o4C.js 不存在（False）。
- 说明：t114 round-16 的 4 条 low 为文档/快照/测试深度观察（R16-L1..L4），未改产品源码与 dist；t113 README 未改任何产品文件。artifacts 保持 captain 07:24:40 运行结果未重算。

## 4. 备注

- round-16.md 实测 30,871 B / 140 非空行 / split 182 行 / sha `c17e06c208356922…`（captain 消息记 140 行；t114 输出记 30,871 B/c17e06c2，与实测一致；矩阵按实测写「140 非空行 / 182 行」）。
- t114 的 attempt 取自 team.json 任务描述（`503cdb09-2873-4640-b80f-91c2a09e4fee`），非本轮执行 attempt。
- 本轮仅改 render-matrix.mjs（164,198→175,349 B）与 docs/test/acceptance-matrix.md，新增 docs/verify/t115-matrix-update.md（12,387 B 07:49:07）；%TEMP%\t115-* 已清理；未改产品源码/测试/dist/audit 脚本/README。

## 5. 最终渲染（t115 标 completed 后重渲染，本地 2027-01-02 07:49:30–07:49:32）

- 矩阵 `docs/test/acceptance-matrix.md`：**mtime 2027-01-01T23:49:32.498Z（本地 07:49:32）、242,089 B、455 行、生成时间 23:49:30.724Z、无 NaN**（较前一次 23:48:32.604Z / 242,091 B / 455 行，状态由 in_progress → completed 使字节 −2）。
- 渲染后实测 true：`t115（最终矩阵/CE 刷新）=completed（test-engineer）`；`t114（reviewer 独立复审 round-16，verdict=pass；4 条 low）=completed（reviewer）`；`t113（新 dist 浏览器实测）=completed（browser-qa）`；`t112（提示体系第二批…）=completed（web-engineer-1）`；`t111（城镇传送门落点/触发对齐，completed）=completed（web-engineer-1）`；`t110（P1 修复第一批：提示体系，completed）=completed（web-engineer-2）`；`t109（提示体系审计）=completed（web-auditor）`；五段（t110–t114）均存在；`CE 现状（t115 核对，artifacts 来自 07:24:40 全量验收）`、`partial 10/17`、`tests 173/173`、`R16-L1` 均 true。
- artifacts 未变：acceptance-report 07:24:40 25,185 B sha `db47fe1b6509e25e`（17/17、385/385、failed=0、skipped=0）；CE 07:20:58 partial 10/17、tests 173/173、stale=false、shaMatch=true；gate16 07:23:20、gate17 07:24:35、d1/room02 维持；仅 wiring-audit.json 07:49:32 由 render-matrix 既有行为重写（21,386 B 同大小）。dist 未动（index-DGmLzcPJ.js 758,533 B 07:20:22；旧 index-BlZU7o4C.js 不存在）。
