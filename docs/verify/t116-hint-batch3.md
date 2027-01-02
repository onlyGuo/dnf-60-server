# t116：提示体系第三批（t109 证据）：toast 队列 + 任务态 NPC 对话/分页 + 错误码表 profile 化 + tutorialtip 25 条图文提示 —— 2027-01-02

任务：t116（web-engineer-2，attempt `b83f1db1-448f-49fd-bcdd-e7f1fa533b10`），依据 t109 `docs/audit/prompt-hint-gap-2027-01-02.md`（HINT-TOAST-01 / HINT-NPC-03 / HINT-NPC-04 / HINT-ERR-04 / HINT-ERR-05 / HINT-ERR-07 / HINT-COND-02 / HINT-GUIDE-02）、t96 `docs/reverse/pickup-portal-hint-assets.md` §5、t97 `docs/verify/pc-observed-behavior-2027-01-02.md` §6 实拍（`state-05.png`）与 t110/t112 前两批实现。

**本轮只改 web-client 提示/数据层与其测试**；不改 Java、`game-files`、PVF、任务系统、协议层（`a12Client.ts`/`protocol/dispatch.ts`）、`pvfWorker.ts`/`resourceManager.ts`/`pvfCatalog.ts`、测试矩阵与 `scripts/acceptance`（t115 并行）；**不重建 tracked dist**（只构建到 `%TEMP%` 后删除）。

---

## 1. t109 条目映射

| t109 条目 | 本轮交付 | 验证 |
|---|---|---|
| **HINT-TOAST-01**（P1）toast 单槽覆盖 | 新 `src/hints/toastQueue.ts`（FIFO 队列、按 `durationTicks` 计时、同文案去重可配、上限可配、`dropped` 计数）；`main.ts` `showToast` 入队、`fixedStep` 每帧 `tickToastQueue`；渲染沿用 `statusToast/statusToastTimer` 镜像（样式不变）。多条提示依次显示，不再后写覆盖前写 | `tests/battle/t116ToastQueue.test.ts` 8 项（三条 toast 逐帧 A→B→C、去重、上限、边界、源码锚点） |
| **HINT-NPC-03**（P1）任务态 NPC 对话 | 新 `src/hints/npcDialog.ts`：`buildNpcDialogScript`（turnIn → 任务名标题 + `solveMsg`；inProgress → 任务名 + `conditionMsg`；无任务 → `dialogs` / `questSpeech` / 空占位）；`main.ts` `openNpcDialog` 调 `buildNpcDialogScriptFor`（`panels.getNpcQuestStatus` 取 turnIn/inProgress → 真实 `PvfQuestDef` 文本）；标题 `NPC 名 / 任务名`；无任务标题时才显示 `好感度：` | `tests/battle/t116NpcDialog.test.ts` 9 项（含真实任务 1016：`solve_message_11105` / `name_1915`） |
| **HINT-NPC-04**（P1）长对话截断/自造文案 | `paginateDialogLines`（按 `wrapLines` 结果每页 5 行分页，不再 `Math.min(5, lines.length)` 硬截断）；`advanceDialogCursor`/`dialogCursorHint`/`dialogCursorCounter`（翻页 → 下一条 → done）；删除旧自造 fallback「您好，我是…愿阿拉德的微风指引您的旅途。」，无任何文本时显示 `（无对话文本）`；`customText` 仍一次关闭 | 同上：12 行 → 3 页（5/5/2）不丢行；多翻页光标推进；main.ts 锚点 |
| **HINT-ERR-01 / HINT-ERR-07**（P1）错误码直出 / 无统一表 | `protocol/errorText.ts`：**已知错误码文案去掉「（错误码 N）」后缀**（未知码保底仍保留）；错误码→文案表移入 profile `lineA.hintErrors`（18 键）；`main.ts loadHintTexts` 以 profile 为主、`hints/hintTexts.ts` TS 表为附加覆盖合并注入 `HintRuntime.overrides`；1:46 背包满优先 PVF `game_server_msg_133` 清洗句「物品栏空间不足！」 | `tests/physics/t116HintErrors.test.ts` 5 项；`tests-protocol/t110-hint-text.test.ts` 7 项 + `t98-feedback-text.test.ts` 4 项（两文件合跑 11 项）、`tests/battle/t98-feedback-wiring.test.ts` 6 项（断言已适配无后缀口径） |
| **HINT-ERR-04**（P1）1:15/1:16 进入副本失败 | `DUNGEON_ENTER_ERR.ABYSS_TICKET = 27`（`dungeon.js:1259-1268` `{0,27,1,u16 slot}`）新增文案「深渊派对入场材料不足，无法进入地下城」；0x16 →「今日疲劳值已耗尽，无法进入地下城」；0x08 →「进入地下城条件不符」；均无错误码后缀 | 同上 `t116HintErrors`（27 键与默认表一致；未知码保底） |
| **HINT-COND-02**（P1）0x16 两处文案不一致 | `dungeonEnterText(false, 0x16)` 与 `dungeonEngine.ts:1125` 本地提示统一为「今日疲劳值已耗尽，无法进入地下城」（同一原因同一句；toast 队列同文案去重） | 同上 + `t110-hint-text` 断言统一句 |
| **HINT-ERR-05**（P1）1:47 消耗品失败未区分 | `useStackableTextForWire(ok, wire)`：按回调第三参 wire 分类（wire=0/19 → 规则失败文案「该消耗品当前无法使用（仅限特定场景或冷却中）」；其它 wire →「使用消耗品失败」）；`main.ts onStackableUsed: (ok, slot, wire) =>` 接入 | `t116HintErrors` + `t110-hint-text`（wire 分类、覆盖、未知 wire） |
| **HINT-GUIDE-02**（P1）tutorialtip 25 条图文提示缺失 | 新 `src/hints/tutorialTips.ts`：`tutorialTipStrKeys`（**纯 key**，50 个）、`buildTutorialTipViews`（`<4::tutorialtip_title_N>`/`<4::tutorialtip_contents_N>` 经表 4 `.str` 解为真实中文；缺键保留原引用；按 no 升序）、`orderTutorialTipViews`（展示顺序：`[priority]` A<B<C<其它 → `[level]` 升序 → `[no]` 升序；t109 建议规则，PC 未实测 → 待证）、状态机 `autoShowTutorialTip`/`nextTutorialTip`/`closeTutorialTip`；`main.ts loadHintTexts` 加载 `etc/tutorialtip.etc` 并 `orderTutorialTipViews(buildTutorialTipViews(...))`；城镇分支首进城自动展示第 1 条 +「下一条」/「关闭」按钮 + 最小弹窗 `renderTutorialTipModal`（标题/内容/图片 `[image] Sprite/Interface/TutorialTip/bNN.img` 等比缩放/页码） | `tests/data-pvf/t116TutorialTips.test.ts` 11 项（真实 25 条 + 全量 50 键 + 纯 key 回归 + 排序 + 状态机 + main.ts 锚点） |

附带（同属去错误码后缀口径）：1:44 `useCoinText`(2/19)、1:21 `buyItemText`(10/17/18)、1:24 `sellItemText`(1/23)、1:27 `compoundText`(4/10/17)、1:48 `moveMapResultText`(19/22)、1:50 `dropItemResultText`(0) 均已去掉已知码的后缀并接入 `overrideText`。

---

## 2. 数据依据（只读核对，未改 Java/game-files/PVF）

### 2.1 任务 1016 的真实 id 与文本（真实 PVF 夹具 `tests/data-pvf/fixtures/t116/`）

- t109 写「任务 11105」是笔误：`quest/seria/sq.qst` 的任务 id 是 **1016**（`quest/quest.lst` → 1016），`11105` 是 solve 文本 key 的后缀（`solve_message_11105`）。
- 从 `game-files/ch12/Script.pvf`（PvfReader，CP949/GBK 解码）导出：
  - `sq.qst.txt` ← `quest/seria/sq.qst`（633 B 原始 → 解码 595 字符；`[npc index] 2`、`[complete npc index] 2`、`[type] [meet npc]`、`[name] <11::name_1915>`、`[condition message] <11::condition_message_11100>`、`[solve message] <11::solve_message_11105>`，奖励 1055×3 / 1004×3 / 18113×1）；
  - `quest-chn-subset.str.txt` ← `Quest/Quest.chn.str`（表 11，GBK 解码）4 行：`name_1915`=「与赛丽亚的初次见面」、`condition_message_11100`=「    找赛丽亚谈谈。」（原文前 4 空格）、`depend_message_11095`=「((不使用」、`solve_message_11105`=「要不是你， 我早就被哥布林……这是我亲手为你准备的一点小礼物， 请你收下。」（= t97 `state-05.png` 观测文本）。
- 用 `new PvfCatalog(fakeRes).loadQuest(1016)` 实测：`name='与赛丽亚的初次见面'`、`solveMsg='要不是你， 我早就被哥布林……这是我亲手为你准备的一点小礼物， 请你收下。'`、`conditionMsg='找赛丽亚谈谈。'`（`readMsg`→`unquote` 去前导空白）、`startNpc=2`、`completeNpc=2`、`questType='[meet npc]'`。
- `PvfQuestDef` 的 `solveMsg/conditionMsg/dependMsg` 已由 `pvfCatalog.ts:2578-2580` 解析（t110 前既有），本轮只把任务数据接进 NPC 对话（`buildNpcDialogScriptFor` ← `pvfPanels.getNpcQuestStatus`（`pvfPanels.ts:591`；turnIn = `prog.ready && q.completeNpc===npcId`，inProgress = `completeNpc===npcId || startNpc===npcId`；`evaluateQuestProgress` 为既有任务逻辑）。

### 2.2 tutorialtip.etc（25 条）与 `etc.chn.str`（50 键）

- `etc/tutorialtip.etc`（t110 已核实 25 条 `[no] 1..25`、`[priority] A/B/C`、`[level] 1`、`[title] <4::tutorialtip_title_N>`、`[content] <4::tutorialtip_contents_N>`、`[image] Sprite/Interface/TutorialTip/bNN.img`）。
- 本轮补充导出 `etc/etc.chn.str`（表 4）**全部 50 个 `tutorialtip_*` 键**到 `tutorialtip-chn-subset.str.txt`（title 25 + contents 25，无 contents_26；5750 B）。实测 25 条 title/content 全部解析为真实中文、无残留 `<4::`；如 `title_1`=「※当角色达到Lv18时， 可以通过任务完成转职」、`title_25`=「※如何立即解除虚弱状态？」、`contents_1` 含字面 `\n` 换行。
- 键格式回归（本轮修复的自身 bug）：`tutorialTipStrKeys` 最初返回 `4:key` 形式，而 `PvfCatalog.getPvfStrings(4, keys)` 的 Map 以**纯 key** 为键 → 查不到、标题保留 `<4::…>`。已改为返回纯 key（`tutorialTipStrKeys` 只收表 4 引用、去重），`loadHintTexts` 的 lookup 用 `table.get(ref.key)`；测试含「旧 `4:key` 无法命中」的回归保护。

### 2.3 错误码表 `ch12.lineA.json` → `hintErrors`（18 键）

- `web-client/src/data/profiles/ch12.lineA.json` 顶层新增 `hintErrors`（18 键）与 `hintErrorsSource`（10,537 B）；同步 Go 副本 `web-client/core/sim/profiles/ch12.lineA.json`（字节一致）；重跑 `node tools/gen-profile-data.mjs` 生成 `src/data/profileData.ts`（实际 **43,883 B**，sha256 `9e9eace7dcecdd67…`，08:15:14；`CH12_LINEA.hintErrors` 与 JSON 无差异；初稿写的 37,671 B 为笔误，R17-L1 已更正）。
- 键表（`kind:code` → 文案）：
  - `get-item:4` →「物品栏空间不足！」（PVF `game_server_msg_133` 清洗句）
  - `move-map:19` →「无法换房：目标房间不存在或不相邻」；`move-map:22` →「无法换房：当前状态不可换房」；`drop-item:0` →「丢弃失败」
  - `dungeon-enter:22` →「今日疲劳值已耗尽，无法进入地下城」（= `dungeonEngine.ts:1125` 本地提示）；`dungeon-enter:8` →「进入地下城条件不符」；`dungeon-enter:27` →「深渊派对入场材料不足，无法进入地下城」
  - `use-coin:2` →「复活币不足，无法复活」；`use-coin:19` →「当前状态无法使用复活币」；`use-stackable:19` →「该消耗品当前无法使用（仅限特定场景或冷却中）」
  - `buy-item:10` →「金币不足，无法购买」；`buy-item:17` →「无法购买该物品」；`buy-item:18` →「物品栏空间不足！」
  - `sell-item:1` →「无法出售该物品」；`sell-item:23` →「任务物品无法出售」
  - `compound:4` →「物品栏空间不足！」；`compound:10` →「金币、材料或技能不足，无法生产」；`compound:17` →「无法生产该物品」
- 依据：PVF **没有统一的 ErrorCode→提示文本表**（t96 §5.2 / t109 HINT-ERR-07）；能从 PVF 找到的只有 `game_server_msg_133` 清洗句（复用于 1:46 背包满、1:21:18、1:27:4）；`dungeon-enter:22` 与服务端 `dungeon.js:397/1222-1223` 的 0x16 及本地 `dungeonEngine` 提示统一；其余为**说明性中文**（PC 未实测措辞，见 §7）。
- `errorText.ts` 的内置默认表与 profile 表逐键一致（未注入 overrides 时同一文案；`tests/physics/t116HintErrors.test.ts` 逐键断言），profile 值可覆盖（`setHintRuntime.overrides`，`kind:code` 优先于 `kind`）。
- Go 侧 `core/sim/profile.go` `rawLineAJSON` 用 `json.Unmarshal`（不拒绝未知字段）→ 新字段被忽略；Go 源码未改，只同步嵌入 JSON 副本（`physics.test.ts` 字节一致约束）。
- `hints/hintTexts.ts` 的 `HINT_TEXT_OVERRIDES` 仍为空表（保留为附加覆盖）；**主表在 profile** → 后续换 PVF/版本只改 `ch12.lineA.json`（并重生成 `profileData.ts` + 同步 core 副本），不必改 TS。

---

## 3. 实现

### 3.1 `web-client/src/hints/toastQueue.ts`（新，纯逻辑，LF）

- `ToastItem{ text, remaining }`、`ToastQueueOptions{ maxQueue?, dedupe? }`、`ToastQueueState{ current, queue, dropped }`；常量 `DEFAULT_TOAST_TICKS=180`、`DEFAULT_TOAST_MAX_QUEUE=8`。
- `createToastQueue()`；`enqueueToast(state, msg, durationTicks=180, opts={})`：空文案忽略；无 current → 直接显示；否则排队；`dedupe`（默认 true）：与 current 同文案 → 刷新时长、与排队项同文案 → 忽略；`maxQueue`（默认 8，不含 current）：超限丢最旧的排队项并 `dropped++`；非法时长（0/负/NaN/∞/undefined）归一 180、小数向下取整；不修改入参。
- `tickToastQueue(state)`：current 剩余 -1；归零弹出队列首项（满时长显示）；无 current 且队列非空直接弹出；空队列原样返回。
- `toastCurrentText(state)` / `toastCurrentTicks(state)`：供 `main.ts` 镜像到 `statusToast`/`statusToastTimer`。
- `main.ts` 接线：字段 `private toastQueue = createToastQueue()`（L400）；`showToast`（L921-926）改为 `enqueueToast(this.toastQueue, msg, durationTicks)` 后镜像；`fixedStep`（L2144-2146）`this.toastQueue = tickToastQueue(this.toastQueue)` 后镜像（在 `this.logicFrame++`/`elapsedMs` 之后、`input.sampleFrame()` 之前，与旧倒计时位置一致）；渲染判定 `if (this.statusToastTimer > 0 && this.statusToast)` 不变（顶部中央、12px 金色、无图标/淡入淡出——PC 样式未实测）。

### 3.2 `web-client/src/hints/npcDialog.ts`（新，纯逻辑，LF）+ `main.ts`

- 类型：`NpcDialogQuestInfo{ id, name, solveMsg, conditionMsg, dependMsg? }`、`NpcDialogDefLike{ dialogs, questSpeech, name?, fieldName? }`、`NpcDialogScript{ title: string|null, entries: string[], source, questId: number|null }`。
- 常量：`NPC_DIALOG_LINES_PER_PAGE=5`、`NPC_DIALOG_TEXT_WIDTH=562`、`NPC_DIALOG_EMPTY_TEXT='（无对话文本）'`、`NPC_DIALOG_MORE_HINT='Space 下一页'`、`NPC_DIALOG_NEXT_HINT='Space 继续'`。
- `buildNpcDialogScript(def, opts)`：`customText`（trim 非空）→ 单条、无任务标题、source `custom`；`turnIn[0]` → title=任务名（空则 null），文本 `solveMsg || questSpeech || dialogs[0] || 空占位`，source `quest-solve`，questId；`inProgress[0]` → title=任务名，文本 `conditionMsg || questSpeech || dialogs[0] || 空占位`，source `quest-progress`；否则 `dialogs`（空文本项过滤，全部条目）→ source `dialogs`；否则 `questSpeech` → `quest-speech`；全空 → `[空占位]`、source `none`。
- `paginateDialogLines(lines, linesPerPage=5)`：至少 1 页（`[]` → `[[]]`）；每页 ≤ per；拼接等于原数组（不丢行/不截断）；非法 per（0/负）归 1。
- `DialogCursor{ entryIdx, pageIdx }`、`initialDialogCursor()`、`advanceDialogCursor(cursor, pageCounts)`（当前条目还有下一页 → 翻页；否则下一条第 1 页；否则 `done=true`）、`dialogCursorHint(cursor, pageCounts)`（下一页提示 / 继续提示 / 末页 null）、`dialogCursorCounter`（`(page+1/total)`）。
- `main.ts`：
  - `dialogNpc` 类型（L518）新增 `script?: NpcDialogScript; cursor?: DialogCursor`；
  - `openNpcDialog`（L2598）→ `const script = this.buildNpcDialogScriptFor(def, customText)`，`this.dialogNpc = { def, dialogIdx: 0, customText, script, cursor: initialDialogCursor() }`；
  - `buildNpcDialogScriptFor`（L2611）：`this.panels.getNpcQuestStatus(def.id, this.activeQuestSlots, this.acceptableQuests, this.bagItems)` → `turnIn/inProgress` 映射为 `NpcDialogQuestInfo` → `buildNpcDialogScript(def, { turnIn, inProgress, customText })`；异常时回退（空 turnIn/inProgress → 纯 NPC 对话，不阻断打开）；
  - `npcDialogPageCounts(script)`（L2632）：每条 `this.text.wrapLines(entry, NPC_DIALOG_TEXT_WIDTH, 12, false)` → `paginateDialogLines(lines, NPC_DIALOG_LINES_PER_PAGE).length`；
  - `advanceNpcDialog`（L2639）：无 script 或 `customText` → 一次关闭（既有行为）；否则 `advanceDialogCursor(cur, pageCounts)`；`done` → 播 `farewellWav` 并置 null；否则更新 `cursor` 与 `dialogIdx = cursor.entryIdx`；
  - `renderNpcDialogWindow`（L6353 起）：`script = dialogNpc.script ?? buildNpcDialogScript(def, { customText })`；标题 `script.title ? \`${npcName} / ${script.title}\` : npcName`（L6376）；`if (!script.title && def.hasFavor)` 才显示「好感度：」标签（L6387）；`const pages = paginateDialogLines(lines, 5)`、`pageLines = pages[pageIdx] ?? []`、`for (let i = 0; i < pageLines.length; i++)` 只画当前页（≤5 行）；`hint = dialogCursorHint(cur, pageCounts)`，`if (hint && !customText)` 时显示 `页码 + 提示` 与 `npc_talk` 按钮；退出/X 按钮保留；
  - Space/Enter/点击对话区的既有调用点不变（都走 `advanceNpcDialog`）。

### 3.3 `web-client/src/protocol/errorText.ts`（改）

- 新增 `DUNGEON_ENTER_ERR.ABYSS_TICKET = 27`（L50）；`withCode`（L110-113）只用于**未知错误码**保底；已知码文案全部无「（错误码 N）」后缀。
- `getItemResultText`（L119）：BAG_FULL → `overrideText('get-item',4)` 优先 → PVF 清洗句（`hintRuntime.pvfBagFull`）→ 默认「背包已满，无法拾取」；无后缀；其它码 →「拾取失败（错误码 N）」。
- `moveMapResultText`（L135）/`dropItemResultText`（L147）：`overrideText` 优先；19 →「无法换房：目标房间不存在或不相邻」，22 →「无法换房：当前状态不可换房」，0 →「丢弃失败」；未知码保留后缀。
- `dungeonEnterText`（L166）：`overrideText` 优先；0x16（22）→「今日疲劳值已耗尽，无法进入地下城」；8 →「进入地下城条件不符」；27 →「深渊派对入场材料不足，无法进入地下城」；未知码 →「进入地下城失败（错误码 N）」。
- `useCoinText`（L180）、`useStackableText`（L194）、`buyItemText`（L219）、`sellItemText`（L234）、`compoundText`（L245）：已知码无后缀；`buy-item:18`/`compound:4` 复用 `pvfBagFull`；未知码保底带后缀。
- 新 `useStackableTextForWire(ok, wire)`（L211）：`ok` → null；`wire=0` 或 `19` → `useStackableText(false, 19)`（规则失败文案，overrides 生效）；其它 wire →「使用消耗品失败」；`wire` 非有限数按 0。注释记录协议事实：`1_47_USE_STACKABLE.js:25` 失败恒 `{0,19,wire}`；`a12Client.ts:1055-1060` 失败分支先 `r.u8()` 丢弃错误码 19、再把第三字节 wire（空间号，常态 0）作第三参 → 1:47 实际错误码不可得。
- 顶部注释（L6-11）更新为「已知错误码不再带后缀直出；仅未知错误码保底保留；错误码表经 profile `lineA.hintErrors` 注入 `HintRuntime.overrides`」。
- `main.ts onStackableUsed: (ok, slot, wire) =>`（L1295）；失败分支 `this.showToast(useStackableTextForWire(false, wire) ?? '该消耗品当前无法使用（仅限特定场景或冷却中）', 130)`（L1302）；导入删除 `USE_STACKABLE_ERR`/`useStackableText`，加入 `useStackableTextForWire`。

### 3.4 `web-client/src/data/physicsProfile.ts`（改）+ `main.ts loadHintTexts`

- `LineAExtras` 末尾新增 `hintErrors?: Record<string, string>`（L184，含来源注释）。
- `parsePhysicsProfile`（L326-337）：`la.hintErrors` 存在且为对象 → 逐项校验（非空字符串 → `trim()` 后保留；非法项告警 `lineA.hintErrors.<k> 非法（应为非空字符串）：已忽略（t116）` 并忽略）；非对象/数组 → 告警「lineA.hintErrors 非法（应为对象）：已忽略（t116）」；缺失 → 空表、不告警（兼容旧 profile）。`extras` 加入 `hintErrors`（L646）。`hintErrors` 不进 `collectLineAProvisionalItems`（说明性文案表，非物理数值）。
- `main.ts loadHintTexts`（L714-717）：`const profileHints = this.physicsProfile.lineA.hintErrors ?? null`；`const tsHints = hintTextOverridesForProfile(this.res.profileId)`；`const overrides = profileHints || tsHints ? { ...(profileHints ?? {}), ...(tsHints ?? {}) } : null`；`setHintRuntime({ pvfBagFull: bagFull || null, overrides })`。

### 3.5 `web-client/src/hints/tutorialTips.ts`（新，纯逻辑，LF）+ `main.ts`

- 类型 `TutorialTipView{ no, priority, level, title, content, image }`；`tutorialTipStrKeys(raw)` 返回**纯 key**（只收 `<4::key>`，去重、按出现顺序；title/content 共 50 个）；`buildTutorialTipViews(raw, lookup)`：`resolveStrLinks` 解 `<4::key>`，lookup 返回 undefined → 保留原引用（不臆造），结果 `trim()`，按 `no` 升序。
- 展示排序 `orderTutorialTipViews(views)`（L68 起）：`[priority]` A<B<C<其它 → `[level]` 升序 → `[no]` 升序；返回新数组、不改入参。t109 HINT-GUIDE-02 建议的选中规则（PC 未实测 → 待证）；`buildTutorialTipViews` 数据视图仍按 no 升序，main 展示前再排序。
- 状态：`TutorialTipState{ index, closed, autoShown }`、`createTutorialTipState()`（index -1）、`autoShowTutorialTip(state, count)`（未关闭/未展示且 count>0 → index 0、autoShown true）、`nextTutorialTip(state, count)`（下一条；最后一条 → `index=-1, closed=true`）、`closeTutorialTip(state)`（index -1、closed true）；均返回新状态、不修改入参。
- 常量：`TUTORIAL_TIP_CLOSE_BUTTON_ID='tutorialtip_close'`、`TUTORIAL_TIP_NEXT_BUTTON_ID='tutorialtip_next'`、`TUTORIAL_TIP_LAYOUT = { x:120, y:72, w:400, h:300, padX:16, textY:106, imageMaxW:140, imageMaxH:90 }`（640×480 游戏视口内）。
- `main.ts`：
  - 字段 `private tutorialTips: TutorialTipView[] = []`、`private tutorialTipState: TutorialTipState = createTutorialTipState()`（L404-405）；
  - `loadHintTexts`（L741-769）：`readPvfText('etc/tutorialtip.etc', false)` → `parseTutorialTips` → `tutorialTipStrKeys` → `catalog.getPvfStrings(4, keys)` → `buildTutorialTipViews(rawTips, (ref) => { const v = table.get(ref.key); ... })` → `orderTutorialTipViews(...)`（L748）→ 赋 `this.tutorialTips`；首条 image 预热 `void this.res.loadImg(img).catch(() => undefined)`；缺失/异常仅 `console.warn`（不抛错、不影响其它提示）；
  - 城镇渲染分支（L3864-3865、L3889）：`this.tutorialTipState = autoShowTutorialTip(this.tutorialTipState, this.tutorialTips.length)`（仅首次生效）；在分支末尾（面板/tooltip/拖拽之后）`this.renderTutorialTipModal()`（弹窗置顶，按钮命中优先）；
  - `executeButton`（L2999-3007）：`TUTORIAL_TIP_NEXT_BUTTON_ID` → `nextTutorialTip(this.tutorialTipState, this.tutorialTips.length)`；`TUTORIAL_TIP_CLOSE_BUTTON_ID` → `closeTutorialTip(this.tutorialTipState)`；
  - `renderTutorialTipModal()`（L6307-6351）：`st.index` 越界/未展示 → 不画；`drawDnfWindowBox(L.x,L.y,L.w,L.h, tip.title)`（标题 = PVF title 中文）；`getFrame(tip.image, 0)` 已有缓存帧 → 等比缩放 `drawImgFrame`（`ensureImg` 内部按需触发加载，失败缓存空 sheet → 仅文本）；`wrapLines(tip.content, contentW, 12, false)` 按 `maxLines` 画；右下自绘按钮「关闭」/「下一条」（最后一条不显示「下一条」）push `{ id, x, y, w, h }`；右上 `${index+1}/${tips.length}`。

---

## 4. 改动文件（最终快照）

**源码（web-client）**
- 新：`src/hints/toastQueue.ts`、`src/hints/npcDialog.ts`、`src/hints/tutorialTips.ts`
- 改：`src/main.ts`、`src/protocol/errorText.ts`、`src/data/physicsProfile.ts`
- 数据：`src/data/profiles/ch12.lineA.json`（+`hintErrors`/`hintErrorsSource`，10,537 B）、`core/sim/profiles/ch12.lineA.json`（字节同步）、`src/data/profileData.ts`（`tools/gen-profile-data.mjs` 重生成，实际 **43,883 B**，sha256 `9e9eace7dcecdd67…`，08:15:14；R17-L1 已更正初稿的 37,671 B 笔误）

**测试（web-client）**
- 新：`tests/battle/t116ToastQueue.test.ts`（8 项）、`tests/battle/t116NpcDialog.test.ts`（9 项）、`tests/data-pvf/t116TutorialTips.test.ts`（11 项）、`tests/physics/t116HintErrors.test.ts`（5 项）
- 改：`tests-protocol/t110-hint-text.test.ts`（重写适配 t116：无后缀、统一疲劳句、27 深渊、`useStackableTextForWire` 分类 + 覆盖；**7 项**）、`tests-protocol/t98-feedback-text.test.ts`（无后缀断言；**4 项**；与 t110-hint-text 合跑 11 项）、`tests/battle/t98-feedback-wiring.test.ts`（无后缀断言；6 项）、`tests/battle/t110HintBatch1.test.ts`（NPC 对话锚点改为 `script.entries`/`paginateDialogLines`/`hasFavor`；1:47 锚点改为 `useStackableTextForWire(false, wire)`；7 项）
- 夹具：`tests/data-pvf/fixtures/t116/sq.qst.txt`（任务 1016 原样，CP949→UTF-8）、`quest-chn-subset.str.txt`（表 11 四行，GBK→UTF-8）、`tutorialtip-chn-subset.str.txt`（表 4 全部 50 键，GBK→UTF-8）；`tests/data-pvf/fixtures/README.md` 追加 t116 段

**证据（docs/verify）**
- `docs/verify/t116-gate.json`、`docs/verify/t116-behavior-drift.json`、本报告 `docs/verify/t116-hint-batch3.md`

**未改**：`a12Client.ts`、`protocol/dispatch.ts`、`callbacks.ts`、`protocol-ui/*`、`pvfWorker.ts`、`resourceManager.ts`、`pvfCatalog.ts`、`pvfPanels.ts`、`dungeonEngine.ts`、`tests/acceptance/*`、`docs/test/acceptance-matrix.md`、`scripts/acceptance/*`、Java、`game-files`、PVF、tracked `dist/`（本轮只 `--outDir %TEMP%\t116-dist-out` 构建后删除）。`main.ts` 中 t111/t112 的并行改动保留。

---

## 5. 测试

新增 4 个测试文件（共 33 项）：
1. **t116ToastQueue（8 项）**：默认值/空队列；FIFO 不覆盖（A→B 逐帧，A 归零弹 B）；三条 A→B→C 逐帧；dedupe 默认（当前项刷新时长、排队重复忽略）；dedupe=false；maxQueue=2 丢最旧 + dropped 累计 + 默认 8；边界（空文案忽略、非法时长归 180、小数取整、不改入参）；`main.ts` 锚点（`private toastQueue = createToastQueue()`、`enqueueToast(this.toastQueue, msg, durationTicks)`、`tickToastQueue(this.toastQueue)` 在 `input.sampleFrame()` 之前、`statusToast/statusToastTimer` 镜像、旧自减行已移除）。
2. **t116NpcDialog（9 项）**：真实任务 1016（夹具 + `PvfCatalog.loadQuest`：name/solveMsg/conditionMsg/startNpc/completeNpc/questType）；turnIn（标题任务名 + solveMsg、source/questId、优先于 inProgress）；inProgress（标题 + conditionMsg）；缺文本回退链（solveMsg/conditionMsg → questSpeech → dialogs[0] → 空占位；任务名为空 → title null）；无任务 dialogs/questSpeech/空占位/过滤空项；customText 原样单条（trim）；`paginateDialogLines`（12 行→3 页 [5,5,2]、拼接不丢行、空数组→[[]]、每页行数边界）；`advanceDialogCursor`（3 页+2 页全路径：翻页→下一条→done；单条单页；多条各 1 页；缺失页数）；`main.ts` 锚点（`buildNpcDialogScriptFor`/`getNpcQuestStatus`/`openNpcDialog`/`npcDialogPageCounts`/`advanceNpcDialog`/`renderNpcDialogWindow`：`script.title ? \`${npcName} / ${script.title}\``、`!script.title && def.hasFavor`、`paginateDialogLines`、`pageLines`、`dialogCursorHint`、`dialogCursorCounter`；不含旧 `Math.min(5, lines.length)` 代码/旧 fallback）。
3. **t116TutorialTips（11 项）**：真实夹具 25 条（no 1..25、priority/level、title/content 引用、image b01/b25）；`tutorialTipStrKeys` 纯 key（50 个、不含冒号/尖括号、去重、非表 4 不收录）；t110 子集解析（title_1/contents_1 中文；48 键保留原引用；乱序输入按 no 升序；空输入）；lookup 用 `ref.key` 命中自定义文本 + 旧 `4:key` 不能命中（回归）；**全量 50 键**（25 条 title/content 全部等于 `etc.chn.str` 原文、无 `<4::`、title_25/contents_25 等）；**`orderTutorialTipViews` 排序**（priority A<B<C<其它 → level → no；不改入参；真实 25 条 A 全在 B/C 前、首条 A/level1/no1、末条 C）；状态机 autoShow（首进城一次、count=0 不展示、已展示不重置）；next（25 条逐条 → 最后一条再 next 关闭；index=-1 无操作；不改入参）；close（立即关闭、关闭后 autoShow 无效）；布局常量在 640×480 内；`main.ts` 锚点（读 `etc/tutorialtip.etc` → `parseTutorialTips` → `tutorialTipStrKeys` → `getPvfStrings(4, keys)` → `orderTutorialTipViews(buildTutorialTipViews(...))` + `table.get(ref.key)`；字段；城镇分支 `autoShowTutorialTip` + 末尾 `renderTutorialTipModal`；`executeButton` next/close；`renderTutorialTipModal` 标题/图片/换行/按钮/页码）。
4. **t116HintErrors（5 项）**：两份 `ch12.lineA.json` 字节一致、18 键与期望表一致、`hintErrorsSource`；`CH12_LINEA`/`DEFAULT_PHYSICS_PROFILE` 同源、无告警、不进 provisional 清单；`parsePhysicsProfile(CH12_PROFILE, CH12_LINEA)` 保留 18 键且无告警；非法项（空串/非字符串）告警并忽略、合法项 trim 保留；非对象告警→空表；缺失→空表不告警；`errorText` 内置默认与 profile 表**逐键一致**（含 1:46 背包满 PVF 清洗句、27 深渊、0x16 统一句）；已知码无「（错误码 N）」、未知码保留；`wire` 分类（0/19 规则句、3 通用句）；profile `overrides` 注入（与 main.ts 同路径合并）：同文案、自定义值生效、空串不生效、`kind` 回退（先删 `kind:code`）；1:46 PVF 优先/overrides 优先；`main.ts` 合并锚点（`profileHints`/`tsHints`/`overrides`/`setHintRuntime`、`onStackableUsed: (ok, slot, wire)`、`useStackableTextForWire(false, wire)`、`dungeonEnterText`）。

既有测试适配（因 t116 行为变更）：
- `tests-protocol/t110-hint-text.test.ts`：已知码去后缀、0x16 统一句、27 深渊、`useStackableTextForWire` 分类与 overrides 优先、`kind:code`/`kind` 回退；**7/7**（本文件 7 个 `test(`；与 `tests-protocol/t98-feedback-text.test.ts` 4 项合跑为 11/11——初稿把两文件合跑数记为本文件 11/11，R17-L2 已更正）。
- `tests-protocol/t98-feedback-text.test.ts`：1:46/1:48/1:50 已知码无后缀、未知码保留；通过。
- `tests/battle/t98-feedback-wiring.test.ts`：`'背包已满，无法拾取'`、换房文案「不相邻」/「当前状态不可换房」且不含「错误码」、drop `'丢弃失败'`；6/6。
- `tests/battle/t110HintBatch1.test.ts`：NPC 对话锚点改为 `def.hasFavor`+`'好感度：'`+`script.entries`+`paginateDialogLines`；1:47 锚点 `useStackableTextForWire(false, wire)`；7/7。

**测试命令与结果（cwd=`web-client`，2027-01-02 08:1x–08:3x）**

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | **exit 0** |
| `npx tsc -p tests/data-pvf/tsconfig.json --noEmit` | **exit 0** |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t116ToastQueue.test.ts` | **8/8 pass** |
| `… --test tests/battle/t116NpcDialog.test.ts` | **9/9 pass** |
| `node --test tests/data-pvf/t116TutorialTips.test.ts` | **11/11 pass** |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/t116HintErrors.test.ts` | **5/5 pass** |
| `node --test tests/data-pvf/*.test.ts` | **179/179 pass** |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/*.test.ts` | **72/72 pass** |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | **154/154 pass**（含 t116 新增 17、t112 的 5 等） |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts` | **52/52 pass**（含 t116 新增 5） |
| `node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts` | **41/41 pass** |
| `npm run build -- --outDir %TEMP%\t116-dist-out --emptyOutDir` | **exit 0**（`✓ built in 1.44s`；产出 `index-CxSgU7TF.js` 767,644 B、`pvfWorker-198r-1f8.js` 88,440 B、`index-CoKsg9pB.css` 5,040 B；临时目录已删除；`dist/index.html` 保持 07:20:22 / 5,057 B） |

基线（t112 报告）：data-pvf 168、battle 137、physics 47、acceptance 41、protocol 72 → 本轮分别 +11（tutorialtips）、+17（toast 8 + npc 9）、+5（hintErrors）、+0、+0；均全绿。

---

## 6. 门禁（2027-01-02 08:36 重跑，cwd=仓库根）

| 门禁 | 结果 |
|---|---|
| `node web-client/scripts/audit/scan-unverified-semantics.mjs --out %TEMP%\t116-gate.json --quiet` | **exit 0**；`summary {blockers:0, warnings:0, infos:50, consumedSemantics:107, fallbacks:132, fallbackConsumed:40, codeMagic:919, commentMagic:446, ignoredHits:463}` |
| 同上 `--strict --out %TEMP%\t116-gate-strict.json --quiet` | **exit 0** |
| `node web-client/scripts/audit/scan-behavior-drift.mjs --out %TEMP%\t116-drift.json --quiet` | **exit 0**；`{blockers:0, warnings:0, infos:0, models:4}` |
| 同上 `--strict --quiet` | **exit 0** |
| `scan-behavior-drift.mjs --demo t48 --quiet` | **exit 2**（期望反例） |

- 无新增 blocker / warning；`infos=50` 与 t110/t112 基线一致；`commentMagic` 445→446（本轮新增注释 1 处命中，如实记录）；`codeMagic 919` 不变。
- `coverage {discovered:70, scanned:14, missing:56}`（t110 时 64/14/50 → 并行与 t116 新增模块使 discovered 增至 70）；本轮新增的 3 个纯提示模块 `src/hints/toastQueue.ts`、`src/hints/npcDialog.ts`、`src/hints/tutorialTips.ts` 进入 `missing`（`main.ts`/`errorText.ts`/`hints/*` 不在 14 个扫描文件清单，t110 以来即如此），由本轮 33 项测试与源码锚点覆盖——不通过改扫描清单来「消 missing」。
- 归档证据：`docs/verify/t116-gate.json`（686,916 B）、`docs/verify/t116-behavior-drift.json`（3,181,876 B）。

---

## 7. 遗留 / 待证

1. **toast 样式/位置/时长仍为既有自造**：PC 未观测到 toasts（t109 HINT-TOAST-01：`待证`）。本轮只解决「后写覆盖前写」；渲染仍为顶部中央、深底描边、12px 金色单行、无图标/淡入淡出/音效；默认时长沿用 180 ticks @60Hz；**队列上限 8、同文案去重 true 为本轮自定**（`ToastQueueOptions` 可配：`maxQueue`/`dedupe`），PC 是否有队列/上限/去重未实测。`dungeonEngine` 的 `onToast` 也走 `showToast` → 统一入队。
2. **NPC 任务对话状态机 PC 未实测**：顺序按「turnIn（可交付，`evaluateQuestProgress.ready`）→ inProgress → dialogs → questSpeech → 空占位」；多任务时只取第一条（`turnIn[0]`/`inProgress[0]`）；`dependMsg` 未接入显示（仅随 `NpcDialogQuestInfo` 传递）。任务 1016 的 `[type] [meet npc]`：t97 `state-05` 观测到 solve 文本，本实现要求可交付（`ready`）才显示 `solveMsg`；若 PC 在未 ready 的进行中也显示 solve 文本，则与实现不同（待 PC 实测校准）。`dependMsg/solveMsg/conditionMsg` 的 `readMsg`→`unquote` 会去掉原文前导空白（如 `condition_message_11100` 的 4 空格 →「找赛丽亚谈谈。」）。
3. **NPC 对话分页 UI 文案为最小自造占位**：`（无对话文本）`、`Space 下一页`、`Space 继续`、`(x/y)` 均非 PVF 原文（PC `state-05` 截图未见 `(i/N) Space继续`）；分页每页 5 行沿用现有版式（文本区 5 行），换行宽度 562 沿用 `bw-56`；PC 是否滚动/分页、提示文案/位置未实测（t109 标 `待证`）。旧自造 fallback「您好，我是…愿阿拉德的微风指引您的旅途。」已删除。
4. **tutorialtip 弹窗样式/触发时机 PC 未实测**：t97 未见图文提示弹窗；本轮最小闭环为「首进城自动展示第 1 条（仅一次）→ 下一条按展示顺序逐条 → 最后一条再下一条/关闭 → 关闭后本会话不再自动显示」；展示顺序用 `orderTutorialTipViews`：`[priority]` A<B<C<其它 → `[level]` 升序 → `[no]` 升序（t109 HINT-GUIDE-02 建议规则；真实有效 25 条中 priority **A 12 条、B 12 条、C 1 条**（合计 25；`//[priority]` 注释行不计；初稿的 A 13 条为笔误，R17-L3 已更正），A 全部在前、首条为 no=1、末条为 C 那条）。**该选中/排序规则为待证**（PC 实际是否按 priority/level 过滤或排序未实测）；坐标/尺寸/字体/颜色/按钮为最小占位（`TUTORIAL_TIP_LAYOUT` 可配）。图片：`[image] Sprite/Interface/TutorialTip/bNN.img` 经 `getFrame`→`ensureImg` 按需加载，加载失败缓存空 sheet → 仅文本；`loadHintTexts` 预热首条。`buildTutorialTipViews` 对解析结果 `trim()`（去前导空白/缩进）；内容超过弹窗 `maxLines` 时截断显示（最小占位，未做滚动/分页）。`tutorialtip_title_*`/`contents_*` 50 键已用真实 `etc.chn.str` 全量验证。
5. **1:47 实际错误码不可得**：`a12Client.ts:1055-1060` 失败分支先 `r.u8()` 丢弃错误码 19、再把第三字节 `wire`（空间号，常态 0）当第三参传给 `onStackableUsed(false, 0, wire)`；本轮未改 `a12Client.ts`（不在范围），`useStackableTextForWire` 按 `wire` 分类（`wire=0/19` → 规则失败文案；其它 →「使用消耗品失败」），无法区分 `consumable.use` 的 `badSlot/emptySlot/isEquip/zeroCount/invalidType/minLevel/badPremium/fatigueThreshold/fatigueFull/townOnlyInDungeon/dungeonOnlyInTown/towerOnly/cooldown` 等原因。若后续在 `a12Client` 保留错误码并传入，需同步调整分类（`useStackableText(ok, error)` 仍在）。
6. **错误码文案为说明性中文**：PVF 无统一错误码表（t96 §5.2）；除 `game_server_msg_133` 清洗句与 0x16 统一句外，表内文案均为可读中文（PC 实际提示文案未实测）；`hintErrors` 已全部集中在 `ch12.lineA.json`（改文案/新增码无需改 TS；换 profile 只需提供同结构 JSON 并重生成 `profileData.ts` + 同步 core 副本）。`HINT_TEXT_OVERRIDES`（`hints/hintTexts.ts`）保留为附加覆盖（当前空表）。
7. **Go 未改源码**：仅同步 `web-client/core/sim/profiles/ch12.lineA.json` 副本；Go `rawLineAJSON` 的 `json.Unmarshal` 忽略新增字段，`physics.test.ts` 字节一致断言通过。
8. **tracked dist 未重建**：本轮只在 `%TEMP%\t116-dist-out` 构建验证（exit 0）后删除；`web-client/dist/index.html` 07:20:22 / 5,057 B 未变（并行 t113 的 `index-DGmLzcPJ.js` 等保持原样）。待 captain 统一重建 tracked dist 时再纳入 t116 改动。
9. **未改**：`a12Client.ts`/协议层（0:12 等）、任务系统逻辑、`pvfWorker`/`resourceManager`/`pvfCatalog`、`pvfPanels`、`dungeonEngine.ts`（其本地疲劳提示已与 `dungeonEnterText` 同句，未改其代码）、t113/t115 的 `tests/acceptance`、`docs/test/acceptance-matrix.md`、`scripts/acceptance`、Java、`game-files`、PVF。

---

## 8. 复审记录

### round-17（t118 复审；reviewer；2027-01-02 08:40–09:02；`docs/review/battle-feel/round-17.md`）

- **verdict = `pass`**：t116 四项功能（toast 队列、任务态 NPC 对话与分页、错误码 profile 化 + wire 分类、tutorialtip 图文提示）的实现、真实 PVF 数据核对、测试/门禁/临时构建与 captain 的 run-acceptance 均成立；独立构建与 tracked dist **6/6 逐字节一致**（`index-CxSgU7TF.js` `18e13a2b8fceecb6…` 767,644 B；`pvfWorker-198r-1f8.js` `3525c8f4…` 88,440 B；CSS `22f00de2…` 5,040 B；`index.html` `51e49c9c57e546fa…` 5,057 B；wasm 两项未变；旧 `index-DGmLzcPJ.js` 已不在）；captain `run-acceptance` **17/17、401/401、fail 0**（08:42:10）。
- **文档数字更正（R17-L1/L2/L3，已在本次 t120 更正本报告）**：
  - R17-L1：`src/data/profileData.ts` 实际 **43,883 B**（`9e9eace7dcecdd67…`，08:15:14；`CH12_LINEA.hintErrors` 18 键与 JSON 无差异），非初稿的 37,671 B（§2.3、§4 已改）。
  - R17-L2：`tests-protocol/t110-hint-text.test.ts` 实际 **7 项**（7 个 `test(`；`node --test` 输出 tests 7 / pass 7）、`t98-feedback-text.test.ts` 4 项——两文件合跑才是 **11 项**；初稿把合跑数记成了单文件 11 项（§1、§4、§5 已改并注明口径；protocol 全量 72/72 不变）。
  - R17-L3：真实 `tutorialtip.etc` 有效 25 条 priority 分布为 **A 12 / B 12 / C 1**（`//[priority]` 注释行不计），非初稿的 A 13（§7#4 已改）。
- **R17-L4/L5/L6 遗留（low，只记录，t120 未改源码注释/产品/测试/dist）**：
  - **R17-L4**（注释过时，行为正确）：`web-client/src/protocol/errorText.ts` L191–193 `useStackableText` 的 JSDoc 仍写「语义句沿用 main.ts 既有『该消耗品只能在地下城中使用或处于冷却中』并附服务端错误码」；t116 后该函数返回「该消耗品当前无法使用（仅限特定场景或冷却中）」，且已知码无「（错误码 N）」后缀（顶部 L6–11 注释已更新，此函数注释未同步）。另 L116/L134/L146 的 JSDoc「失败 → 中文提示 + 错误码」措辞同样过时（已知码已去后缀、未知码保留），可与 R17-L4 一并整理。
  - **R17-L5**（注释措辞，行为正确）：`web-client/src/hints/tutorialTips.ts` L89 `nextTutorialTip` 的 JSDoc 写「下一条（按 no 顺序）」（文件头 L5 同）；main 实际展示顺序是 `orderTutorialTipViews` 后的 priority→level→no，`nextTutorialTip` 按展示顺序推进（非纯 no 顺序）。
  - **R17-L6**（潜在竞态，未实测）：`web-client/src/pvfPanels.ts` `getNpcQuestStatus`（L591 附近）用 `peekQuest`——任务尚未加载时 `void this.catalog.loadQuest(qid); continue`，该任务本轮不计入 `turnIn/inProgress` → 首次打开 NPC 对话可能退回普通 `dialogs`，待异步加载完成后再次打开才显示任务对话；main 在 `onAcceptableQuests`（L1403）/`onQuestAccepted`（L1409）/`onActiveQuests`（L1070）均预载，常态应已就绪；边缘竞态未浏览器实测。**本次不改产品**，如实列遗留（可选修法：`buildNpcDialogScriptFor` 前 `await` 任务加载，或在未命中时保留「任务加载中」重试，或确认预载路径覆盖首次对话）。
- **其他观察（记录）**：§7#8「tracked dist 未重建」是 t116 报告落盘时（08:37）的快照；captain 已于 08:38:39 重建 tracked dist（`index-CxSgU7TF.js` `18e13a2b8fceecb6…` 767,644 B，与独立构建 6/6 一致）。`main.ts` 其它非 t116 范围的提示仍带自造「（错误码 N）」（学习技能/任务完成/强化/分解等），t109 条目只覆盖本轮 18 键，不属 t116 缺陷。复审建议：合并交付说明采用当前 `index-CxSgU7TF.js`（`18e13a2b8fceecb6…` 767,644 B），随后做浏览器实机复测（toast 队列、任务对话/分页、tutorialtip 弹窗/图片、失败提示无后缀）。
