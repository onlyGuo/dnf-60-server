# 战斗体验复审 · 第 17 轮（t116 提示体系第三批：toast 队列 / 任务态 NPC 对话与分页 / 错误码 profile 化 / tutorialtip 图文提示；最终 tracked dist `index-CxSgU7TF.js`）

- 审查者：`reviewer`；任务 `t118`（attempt `c1835a68-db27-4588-ac5b-74923a3d082d`，Kind=work，需回填 verdict）；时间 2027-01-02 08:40–09:02（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`。
- 被审：`t116`（web-engineer-2，attempt `b83f1db1-448f-49fd-bcdd-e7f1fa533b10`，提示体系第三批），以及 **captain 08:38:39 重建的最终 tracked dist**（t110+t111+t112+t116 合并）。
- 依据：`docs/verify/t116-hint-batch3.md`（`f1e89ef86d8a49e5…`，38,119 B，08:37:35）、t109 `docs/audit/prompt-hint-gap-2027-01-02.md`（HINT-TOAST-01 / HINT-NPC-03/04 / HINT-ERR-01/04/05/07 / HINT-COND-02 / HINT-GUIDE-02）、t96 §5、t97 §6、t110–t112 报告与 round-15/16 复审。
- 写范围：**只写本文件** + `%TEMP%` 探针/临时构建（`t118-build-<id>/`、`t118-gate*.json`、`t118-behavior*.json`、`t118-demo-*.json`、`t118-probe*.mjs`）。未改产品源码 / 测试 / audit 脚本 / dist / 其它文档；captain 的 `run-acceptance` 自动产物（`scripts/acceptance/artifacts/*`、`docs/verify/t117-run-acceptance.log`）由该进程重写，未手工触碰。
- **不采信自述**：以下为本轮读码、真实 PVF 字节（`game-files/ch12/Script.pvf`，`web-client/tools/pvf_reader.py` 只读）、独立探针、独立测试/门禁/临时构建的结果。

---

## 0. 结论

**verdict = `pass`。** 最终 tracked dist 与当前源码的独立构建 **6/6 逐字节一致**（`index-CxSgU7TF.js` `18e13a2b8fceecb6…` 767,644 B；`pvfWorker-198r-1f8.js` `3525c8f4…` 88,440；CSS `22f00de2…` 5,040；`index.html` `51e49c9c57e546fa…` 5,057，引用 `./assets/index-CxSgU7TF.js`；wasm `59b75e7271e1…` / `4703f2fbe910…` 未变；旧 `index-DGmLzcPJ.js` 已不在）。

- **HINT-TOAST-01**：`hints/toastQueue.ts` FIFO/时长/去重/上限可配，`main.ts` `showToast` 入队 + `fixedStep` 每帧 tick 后镜像 `statusToast/statusToastTimer`（渲染条件不变），旧「后写覆盖前写」已消除；独立探针与单测一致。
- **HINT-NPC-03/04**：`hints/npcDialog.ts` turnIn→任务名+solveMsg、inProgress→任务名+conditionMsg、dialogs/questSpeech/「（无对话文本）」、`paginateDialogLines` 每页 5 行不丢行、`advanceDialogCursor` 翻页/下一条/done；`main.ts` 经 `getNpcQuestStatus` 接入、标题「NPC 名 / 任务名」、删旧自造 fallback 与 `Math.min(5, lines.length)`；真实任务 1016（`quest/seria/sq.qst` + `Quest.chn.str` 表 11）独立读 PVF 验证。
- **错误码 profile 化**：已知码去「（错误码 N）」、未知码保留；`ABYSS_TICKET=27`（服务端 `dungeon.js:1259-1268` 实读 `{0,27,1,u16 slot}`）；0x16 统一「今日疲劳值已耗尽，无法进入地下城」（与 `dungeonEngine.ts:1125` 同句）；`useStackableTextForWire(ok,wire)` + main 第三参（wire 0/19 → 规则句、其它 → 通用句；1:47 实际错误码不可得已如实）；`ch12.lineA.json hintErrors` 18 键（src 与 core 字节一致 `fd5dbaac…`）、`profileData.ts` 重生成且 `CH12_LINEA.hintErrors` 与 JSON 无差异、`physicsProfile` 解析（非法项告警忽略、缺失不告警、不进 provisional 清单）、`loadHintTexts` 合并 profile+TS 注入、内置默认表 18 键与 profile 逐键一致。
- **HINT-GUIDE-02**：`hints/tutorialTips.ts` 50 纯 key、`buildTutorialTipViews` 25 条全部解析为真实中文（无 `<4::`）、`orderTutorialTipViews` priority→level→no、autoShow/next/close；真实 `.str` 夹具 50 键与 `etc.chn.str` 逐条一致；main 城镇首进城展示第 1 条 +「下一条」/「关闭」+ 最小弹窗（bNN.img 等比/失败仅文本）。
- 回归（t110–t112、t98–t107）与全部测试/门禁独立复跑通过；captain 的 run-acceptance **17/17、401/401、fail 0**（08:42:10）。未发现阻断/中风险代码缺陷。
- **low 观察（不阻断）**：t116 报告中有 3 处数字笔误（`profileData.ts` 应为 43,883 B 而非 37,671 B；`t110-hint-text` 实测 7 项而非 11 项；真实 priority 分布 A 12/B 12/C 1 而非 A 13）；`useStackableText` 的 JSDoc 仍写旧文案/「附错误码」；`nextTutorialTip` 注释「按 no 顺序」与展示顺序（priority→level→no）措辞不一；`getNpcQuestStatus` 对未预载任务（`peekQuest` 未命中）会先跳过、首次打开可能退回普通 dialogs（常态已由 `onAcceptableQuests`/`onQuestAccepted`/`onActiveQuests` 预载）。

---

## 1. 快照与字节绑定（08:40 冻结；复核时无漂移）

| 文件 | sha256 前 16 | 大小 (B) | mtime | 说明 |
|---|---|---|---|---|
| `dist/assets/index-CxSgU7TF.js` | `18e13a2b8fceecb6` | 767,644 | 08:38:39 | 最终入口；全哈希 `18e13a2b8fceecb6409ed5d0c0d2a790a309a9ec7569abdf205f238e84b7ce49` |
| `dist/assets/pvfWorker-198r-1f8.js` | `3525c8f4ab49662b` | 88,440 | 08:38:39 | 未变（与 t114 一致） |
| `dist/assets/index-CoKsg9pB.css` | `22f00de222a73bdf` | 5,040 | 08:38:39 | 未变 |
| `dist/index.html` | `51e49c9c57e546fa` | 5,057 | 08:38:39 | 引用 `./assets/index-CxSgU7TF.js`；旧 `index-DGmLzcPJ.js` 不存在（`Test-Path` false） |
| `dist/wasm/core.wasm` / `wasm_exec.js` | `59b75e7271e1ef37` / `4703f2fbe910e05f` | 5,133,579 / 17,567 | 07:52:14 / 21:29:03 | 未变 |
| `src/main.ts` | `0613b6c770aa08e7` | 274,902 | 08:35:04 | t116 接线（t110–t112 保留） |
| `src/protocol/errorText.ts` | `21deaf7a48e5c605` | 15,661 | 08:12:10 | 去后缀/27/0x16/wire 分类 |
| `src/hints/toastQueue.ts`（新） | `c4b5f5a964fd4b3c` | 4,003 | 07:57:53 | 纯逻辑 |
| `src/hints/npcDialog.ts`（新） | `3ff9ec7603b677ae` | 7,028 | 08:05:29 | 纯逻辑 |
| `src/hints/tutorialTips.ts`（新） | `fd5ea009d3613e98` | 4,893 | 08:34:57 | 纯逻辑 |
| `src/data/physicsProfile.ts` | `4b405b2599d593d5` | 75,098 | 08:15:57 | `hintErrors` 解析 |
| `src/data/profiles/ch12.lineA.json` = `core/sim/profiles/ch12.lineA.json` | `fd5dbaac68f44dad` | 10,537 | 08:15:09 | 两副本字节一致；顶层 `hintErrors` 18 键 + `hintErrorsSource` |
| `src/data/profileData.ts` | `9e9eace7dcecdd67` | 43,883 | 08:15:14 | `gen-profile-data.mjs` 重生成；`CH12_LINEA.hintErrors` 与 JSON 无差异 |
| `src/hints/guideBar.ts` / `chatHint.ts` / `npcMenu.ts` / `worldTooltip.ts` / `hintTexts.ts` | `c26d473e…` / `74456c0f…` / `3891a999…` / `85c22e34…` / `5421edbb…` | 5,102 / 7,476 / 3,164 / 3,803 / 1,008 | 06:44–07:10 | 未变（t110/t112） |
| `src/pvfCatalog.ts` / `pvfWorker.ts` / `resourceManager.ts` / `pvfPanels.ts` / `dungeonEngine.ts` | `cfcdb261…` / `8e5006a3…` / `180e4e46…` / `163d5205…` / `e855b273…` | 137,461 / 45,158 / 11,881 / 103,596 / 305,103 | 06:37–07:13 / 05:14 | 未变 |
| `src/a12Client.ts` / `protocol/dispatch.ts` / `callbacks.ts` / `protocol-ui/state.ts` | `d42312ef…` / `30215a6e…` / `3ee3a53d…` / `c62fac5f…` | 58,241 / 32,877 / 11,394 / 23,662 | 旧 | **未改**（t116 声明核对成立） |
| `tests/battle/t116ToastQueue.test.ts` / `t116NpcDialog.test.ts` / `tests/data-pvf/t116TutorialTips.test.ts` / `tests/physics/t116HintErrors.test.ts` | `359d85cb…` / `2e33faeb…` / `08b56958…` / `a19608af…` | 9,189 / 18,876 / 18,882 / 15,199 | 08:24–08:35 | 新测试 8 / 9 / 11 / 5 项 |
| 适配的既有测试：`tests-protocol/t110-hint-text.test.ts` / `t98-feedback-text.test.ts` / `tests/battle/t98-feedback-wiring.test.ts` / `t110HintBatch1.test.ts` | — | 9,049 / 4,786 / 12,628 / 11,007 | 08:19–08:20 | 无后缀口径适配 |

- **独立构建一致性**：`npx vite build --outDir %TEMP%\t118-build-<id> --emptyOutDir`（exit 0，1.69s）与 tracked dist 归一化后 **6/6 IDENTICAL**（index-CxSgU7TF.js 767,644 `18e13a2b…`、pvfWorker-198r-1f8.js 88,440 `3525c8f4…`、CSS 5,040 `22f00de2…`、index.html 5,057 `51e49c9c…`、core.wasm 5,133,579 `59b75e7271e1…`、wasm_exec 17,567 `4703f2fbe910…`）；`extra in tracked: []`。临时构建目录为 `%TEMP%\t118-build-*/`（路径存 `t118-build-dir.txt`）。
- **改动范围**：07:36 之后的产品/测试文件只有 t116 的 3 个新 hints 模块、`main.ts`、`errorText.ts`、`physicsProfile.ts`、`ch12.lineA.json`（src+core）、`profileData.ts`、4 个新测试 + 4 个适配测试 + 夹具 `fixtures/t116/*`（+README）；另 `errorText.ts` 的 `hintErrorsSource` 文本、`t116-gate.json`/`t116-behavior-drift.json`/t116 报告；captain 08:38:39 重建 dist。08:38:39 之后除 dist 与 `t117-run-acceptance.log`（08:42:10）外无文件变更。t116 报告写时 tracked dist 仍旧（07:20:22），captain 之后才重建——报告 §7#8 的「未重建」为当时快照，已由 captain 完成。

---

## 2. t116 逐项复核 —— 通过

### 2.1 HINT-TOAST-01（toastQueue + main）—— 通过

- `toastQueue.ts` 读码：`enqueueToast` 空文案忽略；无 current → 直接显示；否则排队；`dedupe`（默认 true）同当前文案 → 刷新当前剩余时长、同排队文案 → 忽略；`maxQueue`（默认 8，不含 current）超限丢最旧排队项并 `dropped++`；`normalizeTicks`（0/负/NaN/∞ → 180、小数向下取整）；`tickToastQueue` current 剩余 -1、归零弹队列首项（满时长）、无 current 时弹队列首项、空队列原样；`toastCurrentText/toastCurrentTicks` 供镜像；均不改入参。
- **独立探针**（`%TEMP%\t118-probe2.mjs`）：A(3)/B(2)/C(1) → `A:3 | A:2 | A:1 | B:2 | B:1 | C:1 | :0`；同文案入队（当前 A remaining 3 → 再入 A,5）→ `current:{A,5}, queue:[]`；连入 11 条（current A + 10 排队）→ queue 8、dropped 2；时长 0→180、NaN→180、2.9→2。
- `main.ts`：字段 `toastQueue`（L400）；`showToast`（L922-925）先 `enqueueToast(this.toastQueue, msg, durationTicks)` 再镜像 `statusToast/statusToastTimer`；`fixedStep`（L2143-2146）`tickToastQueue` 后镜像，位于 `logicFrame++`/`elapsedMs +=` 之后、`input.sampleFrame()` 之前；渲染条件 `if (this.statusToastTimer > 0 && this.statusToast)`（L3945）不变（顶部中央、12px 金色）；`statusToast =` 全文件仅初始化（L397）与两处镜像（L924/2145），无旧自减残留；`onToast`（L3777）走 `showToast` 入队；其余 79 处调用签名不变。`t116ToastQueue.test.ts` **8/8 pass**（含纯函数断言与源码锚点）。

### 2.2 HINT-NPC-03/04（npcDialog.ts + main + 真实任务 1016）—— 通过

- `npcDialog.ts` 读码与探针（`t118-probe2.mjs`）：`buildNpcDialogScript` — turnIn（q.solveMsg || questSpeech || dialogs[0] || 占位）→ `{title:'与赛丽亚的初次见面', entries:['solve'], source:'quest-solve', questId:1016}`；inProgress → `{title:'n', entries:['c'], source:'quest-progress'}`；dialogs → `['d1','d2']`（source dialogs）；空 dialogs/questSpeech → `entries:['（无对话文本）']`（source none）；customText → 单条 trim（title null、source custom）。`paginateDialogLines` 12 行 → `[5,5,2]`、空 → `[[]]`（至少 1 页；拼接不丢行）。`advanceDialogCursor`（pageCounts [3,2]）探针：`0/0 hint=Space 下一页 → 0/1 → 0/2 hint=Space 继续 → 1/0 → 1/1 hint=null done=true`；`dialogCursorCounter({0,1},[3,2])='(2/3)'`。
- `main.ts`：`openNpcDialog`（L2598）→ `buildNpcDialogScriptFor(def, customText)`（L2611）：`getNpcQuestStatus(def.id, activeQuestSlots, acceptableQuests, bagItems)` → `turnIn/inProgress` 映射 `NpcDialogQuestInfo`（id/name/solveMsg/conditionMsg/dependMsg）→ `buildNpcDialogScript`；异常静默回退纯 NPC 对话；`npcDialogPageCounts`（L2632）按 `wrapLines(entry, 562, 12)` → `paginateDialogLines(...,5).length`；`advanceNpcDialog`（L2639）：无 script 或 customText → 一次关闭（既有），否则 advance → done 时播 `farewellWav` 并置 null、否则更新 cursor 与 `dialogIdx`；`renderNpcDialogWindow`（L6353）：`script = dialogNpc.script ?? buildNpcDialogScript(def, { customText })`、`header = script.title ? \`${npcName} / ${script.title}\` : npcName`（L6376）、`if (!script.title && def.hasFavor)` 才显示「好感度：」（L6387）、`paginateDialogLines(lines, 5)` + `pageLines` 只画当前页（L6399）、`hint && !customText` 才显示 `npc_talk` 按钮与 `${dialogCursorCounter(cur, pageCounts)} ${hint}`（L6408-6411）；旧自造 fallback「愿阿拉德的微风」`rg` 无命中；旧 `Math.min(5, lines.length)` 代码无（仅注释 L6392 提及）。
- **真实 PVF 核对**（`pvf_reader` 只读）：`quest/quest.lst` 1016 → `` `Seria/sq.qst` ``；`quest/seria/sq.qst` 解码后 595 字符：`[npc index] 2`、`[complete npc index] 2`、`[type] [meet npc]`、`[name] <11::name_1915>`、`[depend message] <11::depend_message_11095>`、`[condition message] <11::condition_message_11100>`、`[solve message] <11::solve_message_11105>`；`string.lst` 表 11 = `Quest/Quest.chn.str`；`Quest.chn.str`：`name_1915`=「与赛丽亚的初次见面」、`condition_message_11100`=「    找赛丽亚谈谈。」（原值 4 个前导空格）、`solve_message_11105`=「要不是你， 我早就被哥布林……这是我亲手为你准备的一点小礼物， 请你收下。」、`depend_message_11095`=「((不使用」——与 t116 报告 §2.1 及夹具 `sq.qst.txt`/`quest-chn-subset.str.txt` 一致（子集 4 键与真实逐条一致，`mismatches=[]`）。`t116NpcDialog.test.ts` 用真实夹具 + `PvfCatalog.loadQuest(1016)` 断言 name/solveMsg/conditionMsg → **9/9 pass**。
- `getNpcQuestStatus`（`pvfPanels.ts:591` 附近）：`turnIn = prog.ready && completeNpc===npcId`、`inProgress = completeNpc===npcId || startNpc===npcId`（else if）；`peekQuest` 未命中时 `void loadQuest(qid); continue`（见 R17-L4 观察）。

### 2.3 错误码表 profile 化（errorText.ts + physicsProfile + loadHintTexts + Go 副本）—— 通过

- `errorText.ts` 读码：`DUNGEON_ENTER_ERR.ABYSS_TICKET = 27`（L50；服务端 `dungeon.js` 实读 refusal `writer().u8(0).u8(27).u8(1).u16(slot)`，与报告 `{0,27,1,u16 slot}` 一致）；`getItemResultText`（L119）4 → override → `pvfBagFull` → 「背包已满，无法拾取」（无后缀）、其它码保留「（错误码 N）」；`moveMapResultText`（L135）19/22 无后缀；`dropItemResultText`（L147）0 → 「丢弃失败」；`dungeonEnterText`（L166）0x16 →「今日疲劳值已耗尽，无法进入地下城」（与 `dungeonEngine.ts:1125` 的 `pctx.onToast('今日疲劳值已耗尽，无法进入地下城', 150)` 同句）、8 →「进入地下城条件不符」、27 →「深渊派对入场材料不足，无法进入地下城」、未知 → `withCode('进入地下城失败', code)`；`useCoinText`（L180）2/19 无后缀；`useStackableText`（L194）19 →「该消耗品当前无法使用（仅限特定场景或冷却中）」；`useStackableTextForWire`（L211）：ok→null、wire 0/19 → `useStackableText(false, 19)`、其它 →「使用消耗品失败」；`buyItemText`（L219）10/17/18（18 复用 pvfBagFull）；`sellItemText`（L234）1/23；`compoundText`（L245）4/10/17（4 复用 pvfBagFull）；`protocolFeedback`（L277）结构未变。
- **独立探针**：内置默认（`setHintRuntime({pvfBagFull:'物品栏空间不足！'})`）对 18 键逐项与 `profileData.CH12_LINEA.hintErrors` 比较 **无 MISMATCH**（含 move-map 19/22、drop-item 0；此前 15 键 + 补 3 键 = 18）；`useStackableTextForWire(false,0)`=规则句、`(false,3)`=「使用消耗品失败」、`(true,0)`=null；未知码 `getItem 7`=「拾取失败（错误码 7）」、`dungeon 33`=「进入地下城失败（错误码 33）」、`move-map 5`=「换房失败（错误码 5）」；已知码（例如 move-map 19）无「错误码」。
- `a12Client.ts` 实读（1:47）：失败分支 `r.u8()`（丢弃 19）→ `const wire = r.u8()` → `cb.onStackableUsed?.(false, 0, wire)`——与 `useStackableTextForWire` 的注释/报告一致；`main.ts` `onStackableUsed: (ok, slot, wire)`（L1295）失败 `useStackableTextForWire(false, wire)`（L1302）；main 已无 `USE_STACKABLE_ERR`/`useStackableText` 导入（rg 无命中）。
- `ch12.lineA.json`：顶层 `hintErrors` **18 键**（get-item:4、move-map:19/22、drop-item:0、dungeon-enter:22/8/27、use-coin:2/19、use-stackable:19、buy-item:10/17/18、sell-item:1/23、compound:4/10/17）+ `hintErrorsSource`；与报告 §2.3 表逐键一致；src 与 core 字节一致 `fd5dbaac68f44dad…` 10,537 B；`profileData.ts` 43,883 B `9e9eace7…`，`CH12_LINEA.hintErrors` 18 键与 JSON `diffs=[]`，`hintErrorsSource` 为 string。
- `physicsProfile.ts`：`LineAExtras.hintErrors?`（L184）；解析（L327-337）：非对象/数组 → 告警「lineA.hintErrors 非法（应为对象）：已忽略（t116）」，非法项（非字符串/空串）→ 告警「lineA.hintErrors.<k> 非法（应为非空字符串）：已忽略（t116）」并忽略、合法项 `trim()` 保留；缺失/空 → 空表、不告警；`extras` 含 `hintErrors`（L646）；不在 `collectLineAProvisionalItems`（rg 仅上述位置）。独立探针：`{ 'get-item:4':'  x  ', 'bad:1':'' }` → `{get-item:4:'x'}` + 告警含 `bad:1`；`delete hintErrors` → 0 键、0 告警。
- `main.ts loadHintTexts`（L714-717）：`profileHints = this.physicsProfile.lineA.hintErrors ?? null`、`tsHints = hintTextOverridesForProfile(this.res.profileId)`、`overrides = profileHints || tsHints ? {...profileHints, ...tsHints} : null` → `setHintRuntime({ pvfBagFull, overrides })`（TS 覆盖 profile，符合 t110 设计）；`this.physicsProfile` 在构造器/启动早于 L663 调用（赋值 L352）。
- Go 副本 JSON 一致性：`tests/physics/physics.test.ts` 的字节一致断言通过（physics 52/52），Go 源码 `core/sim/profile.go` 未在本轮改动（报告 §7#7 说仅同步嵌入 JSON 副本；`rawLineAJSON` `json.Unmarshal` 忽略未知字段）。`tests/physics/t116HintErrors.test.ts` **5/5 pass**。

### 2.4 HINT-GUIDE-02（tutorialTips.ts + main + 真实 50 键）—— 通过

- `tutorialTips.ts` 读码：`tutorialTipStrKeys` 只收 `<4::key>`（正则 `/<4::([^>`]+)`?>/g`，每个 field 重置 `lastIndex`；去重、按出现顺序、纯 key）；`buildTutorialTipViews` 用 `resolveStrLinks`（缺键保留原引用）→ `.trim()`，按 `no` 升序；`orderTutorialTipViews` 稳定排序 `priority A<B<C<其它 → level 升序 → no 升序`（返回新数组）；状态机 `createTutorialTipState`（index -1）→ `autoShowTutorialTip`（closed/autoShown/count≤0 不生效，否则 index 0、autoShown true）→ `nextTutorialTip`（最后一条 → index -1、closed true）→ `closeTutorialTip`（index -1、closed true）；布局 `TUTORIAL_TIP_LAYOUT {120,72,400,300,…}`。
- **真实 PVF**：`etc/tutorialtip.etc` 264 行，`[no]` 有效 25 条（1..25；`//[no] 26` 注释条目、无 `title_26/contents_26` 文本）；有效 `<4::tutorialtip_(title|contents)_N>` 引用 50 个（25×2）；`etc.chn.str` 中 `tutorialtip_*` 键恰 **50** 个（title 25 + contents 25），全部存在；夹具 `tutorialtip-chn-subset.str.txt` 50 键与真实 `etc.chn.str` 逐条一致（`mismatches=[]`）；priority 分布 **A 12、B 12、C 1**；`contents_1` 含字面 `\n`（`wrapLines` 已把 `/\\n/g` 转真换行，`textAtlas.ts:47`，内容可正常分行）。
- **独立探针**（`t118-probe2.mjs`，真实 tutorialtip 文本 + 真实 etc.chn.str 文本）：`tips=25`、`keys=50` 且纯 key（不含 `:`/`<`）；views 全部解析无 `<4::`，按 no 升序；order 后 priorities = `A×12 B×12 C×1`（首条 A/level1/no1「※当角色达到Lv18时， 可以通过任务完成转职」、末条 priority C）；autoShow 首次 → `{index:0,closed:false,autoShown:true}`、再调用不变；next 25 次 → `{index:-1,closed:true,autoShown:true}`；close 后 autoShow 无效。
- `main.ts`：`loadHintTexts`（L708）中 tutorialtip 段（L741-769）：`readPvfText('etc/tutorialtip.etc', false)` → `parseTutorialTips` → `tutorialTipStrKeys` → `catalog.getPvfStrings(4, keys)` → `buildTutorialTipViews(rawTips, ref => table.get(ref.key))` → `orderTutorialTipViews` → `this.tutorialTips`；首条 `image` 经 `res.loadImg` 预热（失败忽略）；缺失/异常仅 `console.warn`（不抛错、不影响其它提示）。城镇分支 L3865 `autoShowTutorialTip(state, tips.length)`（autoShown 保护仅一次）、L3889 `renderTutorialTipModal()`（在面板/tooltip/拖拽之后，按钮 push 到最后 → 命中循环从末尾反向遍历 `for (let i = this.buttons.length - 1; i >= 0; i--)`，弹窗按钮优先）；`executeButton` L2999-3007：`TUTORIAL_TIP_NEXT_BUTTON_ID` → `nextTutorialTip`、`TUTORIAL_TIP_CLOSE_BUTTON_ID` → `closeTutorialTip`；`renderTutorialTipModal`（L6307-6351）：`st.index` 越界不画、`drawDnfWindowBox(L.x,L.y,L.w,L.h, tip.title)`、`getFrame(tip.image, 0)`（内部 `res.ensureImg` 按需加载，未就绪返回 null → 仅文本）等比缩放 `drawImgFrame`、`wrapLines(tip.content, …)` 按 `maxLines` 画（不做滚动）、按钮「关闭」/「下一条」（最后一条不显示「下一条」）、右上 `${index+1}/${tips.length}`。`t116TutorialTips.test.ts` **11/11 pass**（含真实 25 条、50 键全量、`4:key` 不命中的回归、排序、状态机、源码锚点）。

### 2.5 不夸大 / 遗留

- t116 报告 §7 已如实列出：toast 样式/位置/时长/队列上限 8/去重 true 为自定（PC 未观测到 toasts）；NPC 任务对话状态机（turnIn 需 ready 才显 solveMsg、多任务取第一条、dependMsg 未显示）PC 未实测；分页「Space 下一页/继续」「(x/y)」「（无对话文本）」为最小自造占位（PC `state-05` 截图未见）；tutorialtip 弹窗样式/触发时机/priority→level→no 排序 PC 未实测；1:47 实际错误码不可得（a12Client 丢弃 19、只按 wire 分类；wire 0/19 规则句、其它通用句——wire 是空间号并非常态错误码，报告已如实）；错误码文案除 PVF 清洗句与 0x16 句外为说明性中文；Go 未改源码；tracked dist 由 captain 后重建；`HINT_TEXT_OVERRIDES` 仍为空 TS 表（附加覆盖）。
- 新模块 `toastQueue.ts`/`npcDialog.ts`/`tutorialTips.ts` 进入主门禁 `coverage.missing`（70/14/56，discovered 64→70、missing 50→56 含并行新增与前两批）：报告 §6 如实记录，未通过改扫描清单「消 missing」。`main.ts`/`errorText.ts` 本就不在 14 文件扫描清单。

---

## 3. 回归（t110–t112、t98–t107 锚点在新字节成立）

- t110：`.str` API（`pvfCatalog.getPvfString` L804 / `pvfWorker` `getPvfStrings` / `resourceManager.readPvfStrings` 未变，`cfcdb261…`/`8e5006a3…`/`180e4e46…`）；`cleanPvfHintText` 探针（真实 PVF 文本）→「物品栏空间不足！」（t110 回归在 `t110-hint-text` 断言中）；`protocolFeedback` 签名/`resetPickup`/`clearMoveMapWait` 未变（t98 语义保持，仅文案按 t116 去后缀口径）；引导条 `tutorial_text_6`「请点击赛丽亚完成任务， 并接受奖励。」（`t110PvfString` 7/7）；NPC 对话 PVF 原文（`getNpc(2)` 夹具断言在 t110HintBatch1）与「好感度：」标签（t116 起 `!script.title && def.hasFavor`，无任务标题才显示；`t110HintBatch1` 7/7 通过，锚点已适配）；`t110-hint-text.test.ts` **7/7**、`t98-feedback-text.test.ts` **4/4**、`t98-feedback-wiring.test.ts` **6/6**。t110 报告已更新到 17,998 B（R15-L1..L4 关闭记录）。
- t111：`t111-portal-return.test.ts` **7/7**；`computePortalReturnPoint` 未变（`pvfCatalog.ts` `cfcdb261…` 与 round-16 同哈希）；`main.ts:2548 portalTriggerYTol`、`main.ts:2052 computePortalSpawn` 调用仍在；t111 报告是并行快照（行号/大小以当前为准，非缺陷）。
- t112：`t112HintBatch2.test.ts` **5/5**；`main.ts:1871 onChat`（`classifyChatMessage` L1875）、`L1887 onMegaphone`、`L1892 onWhisper`；`L6105 tip.kind==='world'`；`L6182 case 'passpad'`、`L6243 npcMenuTitle`；`L3863 renderTownGuideBar()`、`L6274 renderTownGuideBar` 定义；均仍在。
- t98–t107：`tests/battle/*` **154/154**（含 t98-feedback-wiring 6、t99 4、t100 6、t102 6 含 T102-REAL-ANI-R13、t103、t107、t110/t111/t112/t116）；`tests-protocol/*` **72/72**（含 t98 4）；`tests/data-pvf/*` **179/179**（含 t101、t110、t103、t102、t116TutorialTips）；`tests/physics/*` **52/52**；`tests-protocol-ui/*` **32/32**；`tests/acceptance/*` **41/41**；`tests-integration/*` **11/11**；`npm run test:wasm` **5 files / 1140 frames / 100% bit-exact**（exit 0）。
- `npx tsc --noEmit` exit 0；`npx tsc -p tests/data-pvf/tsconfig.json --noEmit` exit 0。

---

## 4. 门禁与验收（独立复跑）

| 验证 | 结果 |
|---|---|
| 主门禁 `scan-unverified-semantics.mjs --out %TEMP%\t118-gate.json --quiet` | **exit 0**；`summary {blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:919,commentMagic:446,ignoredHits:463}`；coverage `discovered=70, scanned=14, missing=56`——与 `docs/verify/t116-gate.json` 快照**逐项一致** |
| 主门禁 `--strict` | **exit 0** |
| `--demo t49 --out %TEMP%\t118-demo-t49.json` | **exit 2**（预期：blockers 2 = `R1-unverified-used-as-behavior` + `R2-high-frequency-marker-restricts-gameplay`、coverage 99.98、t55 PASS） |
| 行为门禁默认 | **exit 0**；`{blockers:0,warnings:0,infos:0,models:4}`；moveSpeed 1052/0、attackSpeed 1052/0（`divide`、ratioRange 1..1）、hitReaction 2537/0、hitstun 292/0；ratioRange 1..1——与 `docs/verify/t116-behavior-drift.json` 快照一致 |
| 行为门禁 `--strict` | **exit 0** |
| `--demo t48 / t80-attack-speed / t80-pushaside / t80-hitstun` | **均 exit 2**（t48：1 blocker `R9-behavior-drift`；其余 2 blockers `R9-behavior-drift,R9-opt-in-required`），预期 |
| 自检 `node --test scripts/audit/scan-unverified-semantics.test.mjs` | **21/21 pass** |
| captain `run-acceptance`（job `pwsh-b8f6e14f620c4eba`，日志 `docs/verify/t117-run-acceptance.log` 1,182 B 08:42:10 `491ccf0d…`） | **ACCEPTANCE PASSED：suites 17/17、tests 401/401、failed=0、skipped=0**；`acceptance-report.json` 25,349 B 08:42:10 `2a3c99439a25b8e8`（17 阶段全 passed：tsc 3,128ms；acceptance 41/41；physics 52/52；data-pvf 179/179；protocol 72/72；protocol-ui 32/32；integration 11/11；baseline 14/14；wasm；d1；room02；combat-experience；check-map；wiring-audit；unverified-semantics-gate 127,633ms；behavior-drift-gate 41,941ms；vite build 4,238ms）；`unverified-semantics-gate-status.json` 3,236 B 08:41:23 `1745c9a8…` verdict=passed 3/3；`behavior-drift-gate-status.json` 15,567 B 08:42:05 `12257788…` verdict=passed 3/3、modelsOk=true、sanityOk=true、helperOk=true |

- 最终字节复核：`dist/assets/index-CxSgU7TF.js` `18e13a2b8fceecb6` 767,644 B 08:38:39 未变；旧 `index-DGmLzcPJ.js` 不存在；本轮未重建/覆盖 tracked dist（独立构建只写 `%TEMP%`）。
- 注：t116 报告的 `t116-gate.json` 快照（08:36:05，686,916 B）与本轮独立重跑 summary 一致；t116 报告 §6 的「coverage discovered 70」与本次一致。

---

## 5. Findings（low 观察，均不阻断 pass）

| ID | 严重度 | 位置 | 问题 | requiredFix / 建议 |
|---|---|---|---|---|
| **R17-L1** | low（文档数字） | `docs/verify/t116-hint-batch3.md` L45、L124 | 写 `src/data/profileData.ts` 为 **37,671 B**；实际当前文件 43,883 B（`9e9eace7dcecdd67`，08:15:14），且 `CH12_LINEA.hintErrors` 18 键与 `ch12.lineA.json` 一致（探针 `diffs=[]`）。37,671 与实测不符。 | 更正数字为 43,883 B（并核对生成命令实际产出）。 |
| **R17-L2** | low（文档数字） | `docs/verify/t116-hint-batch3.md` L128、L147 | 写 `tests-protocol/t110-hint-text.test.ts` 为「11 项」「11/11」；实际该文件 7 个 `test(`（`rg -c "^test\\(" = 7`），`node --test` 输出 `tests 7 / pass 7`。`tests-protocol` 总数 72/72 正确（含该 7 项）。 | 更正为「7 项」「7/7」。 |
| **R17-L3** | low（文档数字） | `docs/verify/t116-hint-batch3.md` L194 | 写「真实 25 条中 priority A 13 条、B 12 条、C 1 条」（合计 26 > 25）；实测真实 `tutorialtip.etc` 有效 25 条：**A 12、B 12、C 1**（我的独立解析与 TS 探针 `orderTutorialTipViews` 结果一致：`A×12 B×12 C×1`）。 | 更正为 A 12 条。 |
| **R17-L4** | low（注释过时） | `web-client/src/protocol/errorText.ts` L191–193（`useStackableText` JSDoc） | 注释仍写「语义句沿用 main.ts 既有『该消耗品只能在地下城中使用或处于冷却中』并附服务端错误码」；t116 后该函数返回「该消耗品当前无法使用（仅限特定场景或冷却中）」，且已知码无「（错误码 N）」后缀（顶部 L6–11 注释已更新，此函数注释未同步）。 | 更新 JSDoc 为新文案/无后缀口径（不影响行为）。 |
| **R17-L5** | low（注释措辞） | `web-client/src/hints/tutorialTips.ts` L89（`nextTutorialTip` JSDoc） / 文件头 L5 | 写「下一条（按 no 顺序）」/「按 no 顺序」；main 的展示顺序是 `orderTutorialTipViews` 后的 priority→level→no，next 按展示顺序推进（非纯 no 顺序）。 | 注释改为「按展示顺序（priority→level→no）」。 |
| **R17-L6** | low（潜在竞态，未实测） | `web-client/src/pvfPanels.ts` `getNpcQuestStatus`（L591 附近）→ `main.ts:2615` | 用 `peekQuest`：任务尚未加载（`peekQuest` 未命中）时 `void loadQuest(qid); continue`，该任务不计入 `turnIn/inProgress` → 首次打开 NPC 对话可能退回普通 `dialogs`，待异步加载完成后再次打开才显示任务对话。main 在 `onAcceptableQuests`（L1403）/`onQuestAccepted`（L1409）/`onActiveQuests`（L1070）均预载，常态应已就绪；边缘竞态未浏览器实测。 | 可选：`buildNpcDialogScriptFor` 前 `await` 任务加载或在未命中时保留「任务加载中」重试；或确认预载路径覆盖首次对话；记录为低风险即可。 |

**其他观察（不列 finding）**：t116 报告 §8「复审记录」仍为占位（待 web-engineer-2 追加，按本次复审改由本报告回应）；t116 报告 §7#8「tracked dist 未重建」为报告落盘时的快照（captain 08:38:39 已重建 `index-CxSgU7TF.js`）；`main.ts` 其它非 t116 范围的提示仍带自造「（错误码 N）」（如学习技能 L1380、任务完成 L1448、强化 L1559、分解 L1581 等），t109 条目只覆盖本轮 18 键，不属 t116 缺陷；`errorText.ts` L116/L134/L146 的 JSDoc 仍写「失败 → 中文提示 + 错误码」（已知码已去后缀，未知码保留），同属注释措辞过时，可与 R17-L4 一并整理。

---

## 6. 遗留 / 待证（引用时不得写成 PC 事实；与 t116 报告 §7 一致）

- toast：样式/位置/时长沿用既有自造（顶部中央、深底描边、12px 金色单行、无图标/淡入淡出/音效）；队列上限 8、同文案去重 true、时长 180 ticks 为本轮自定、可配（`ToastQueueOptions`）；PC 是否有队列/上限/去重未实测。`dungeonEngine` 的 `onToast` 也经 `showToast` 入队。
- NPC 任务对话：turnIn（可交付，`evaluateQuestProgress.ready`）→ solveMsg；inProgress → conditionMsg；多任务只取第一条（`turnIn[0]`/`inProgress[0]`）；`dependMsg` 未显示；任务 1016 `[type] [meet npc]`，PC 是否在未 ready 时也显示 solve 文本未实测；`readMsg`→`unquote` 去前导空白（condition_message_11100 的 4 空格 →「找赛丽亚谈谈。」）。
- NPC 分页/占位 UI 文案（`（无对话文本）`、`Space 下一页`、`Space 继续`、`(x/y)`）为最小自造占位；每页 5 行沿用现有版式、换行宽度 562 沿用 `bw-56`；PC 是否滚动/分页、提示位置未实测；旧自造 fallback「您好，我是…」已删。
- tutorialtip：弹窗样式/坐标/字体/按钮为最小占位（`TUTORIAL_TIP_LAYOUT` 可配）；首进城自动展示第 1 条（仅一次）、关闭后本会话不再自动显示；展示顺序 priority→level→no 为 t109 建议规则、PC 未实测；图片 `Sprite/Interface/TutorialTip/bNN.img` 经 `getFrame`→`ensureImg` 按需加载、失败缓存空 sheet → 仅文本；`loadHintTexts` 预热首条；`maxLines` 截断未做滚动/分页；`trim()` 去前导空白。
- 1:47：`a12Client.ts:1055-1060` 失败分支丢弃错误码 19、把第三字节 `wire`（空间号，常态 0）作第三参；`useStackableTextForWire` 按 wire 分类（0/19 → 规则句，其它 →「使用消耗品失败」），无法区分 `consumable.use` 的各类原因；若后续 a12Client 保留错误码并传入，需同步调整。
- 错误码文案：除 `game_server_msg_133` 清洗句与 0x16 句外均为说明性中文（PC 实际提示文案未实测）；`hintErrors` 集中在 `ch12.lineA.json`（换 profile 需提供同结构 JSON + 重生成 `profileData.ts` + 同步 core 副本）；`HINT_TEXT_OVERRIDES` 仍空表（附加覆盖）。
- Go 未改源码（仅同步嵌入的 `core/sim/profiles/ch12.lineA.json` 副本；`physics.test.ts` 字节一致断言通过）。
- 浏览器观感（toast 队列显示、任务态对话/分页、tutorialtip 弹窗/图片、引导条、NPC 好感度标签、失败提示无后缀）未在本轮做浏览器像素级复测；`/webplay/` 当前 dist 已含 t110–t116（`index-CxSgU7TF.js`）。
- 新模块主门禁 `coverage.missing`（70/14/56）已如实记录（未改 14 文件扫描清单）。

---

## 7. 复审边界与复现（cwd=`web-client`，除注明外）

```powershell
npx tsc --noEmit
npx tsc -p tests/data-pvf/tsconfig.json --noEmit
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t116ToastQueue.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t116NpcDialog.test.ts
node --experimental-transform-types --test tests/data-pvf/t116TutorialTips.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/t116HintErrors.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t98-feedback-wiring.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t110HintBatch1.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t111-portal-return.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t112HintBatch2.test.ts
node --experimental-transform-types --test tests/data-pvf/t110PvfString.test.ts
node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/t110-hint-text.test.ts
node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/t98-feedback-text.test.ts
node --experimental-transform-types --test tests/data-pvf/*.test.ts
node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/*.test.ts
node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test tests-protocol-ui/*.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts
node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts
node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts
npm run test:wasm
node scripts/audit/scan-unverified-semantics.mjs --out "$env:TEMP\t118-gate.json" --quiet
node scripts/audit/scan-unverified-semantics.mjs --strict --out "$env:TEMP\t118-gate-strict.json" --quiet
node scripts/audit/scan-unverified-semantics.mjs --demo t49 --out "$env:TEMP\t118-demo-t49.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --out "$env:TEMP\t118-behavior.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --strict --out "$env:TEMP\t118-behavior-strict.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --demo t48 --out "$env:TEMP\t118-demo-t48.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --demo t80-attack-speed --out "$env:TEMP\t118-demo-t80-attack-speed.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --demo t80-pushaside --out "$env:TEMP\t118-demo-t80-pushaside.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --demo t80-hitstun --out "$env:TEMP\t118-demo-t80-hitstun.json" --quiet
node --test scripts/audit/scan-unverified-semantics.test.mjs
npx vite build --outDir "$env:TEMP\t118-build-<id>" --emptyOutDir
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs "$env:TEMP\t118-probe1.mjs"
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs "$env:TEMP\t118-probe2.mjs"
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs "$env:TEMP\t118-probe3.mjs"
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs "$env:TEMP\t118-probe4.mjs"
```

`%TEMP%` 产物：`t118-build-dir.txt`、`t118-build-*/`、`t118-gate.json`、`t118-gate-strict.json`、`t118-behavior.json`、`t118-behavior-strict.json`、`t118-demo-{t49,t48,t80-attack-speed,t80-pushaside,t80-hitstun}.json`、`t118-probe{1,2,3,4}.mjs`、`t118-quest.chn.str.txt`（真实 Quest.chn.str 导出）、`t110-real/`（t114 复用的真实 etc 文本）。

---

## 8. 结论与建议

- **verdict = `pass`**：t116 四项功能（toast 队列、任务态 NPC 对话与分页、错误码 profile 化 + wire 分类、tutorialtip 图文提示）的实现、真实 PVF 数据核对、测试/门禁/临时构建与 captain 的 run-acceptance（17/17、401/401）均成立；t110–t112、t98–t107 锚点在新字节成立；未发现阻断/中风险代码缺陷。R17-L1..L6 为 low（报告数字笔误、注释过时、潜在竞态），不阻断。
- 建议：web-engineer-2 更正 t116 报告三处数字（R17-L1/L2/L3）与两处注释（R17-L4/L5），并考虑 `getNpcQuestStatus` 的未预载边界（R17-L6）；captain 可在合并交付说明中采用当前 `index-CxSgU7TF.js`（`18e13a2b8fceecb6…` 767,644 B），随后做浏览器实机复测（toast 队列、任务对话/分页、tutorialtip 弹窗/图片、失败提示无后缀）。
