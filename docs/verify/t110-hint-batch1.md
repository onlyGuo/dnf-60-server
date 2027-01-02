# t110（P1 提示体系第一批）：PVF `.str` 读取 API + 失败/条件提示文案 + 城镇底部引导条 + 赛丽亚 NPC 对话核对 —— 2027-01-02

任务：t110（web-engineer-2，attempt 72575946-13d5-4606-81e2-3791bbb4c074），依据 t96 `docs/reverse/pickup-portal-hint-assets.md` §5、t97 `docs/verify/pc-observed-behavior-2027-01-02.md` §6 实测截图、t92 UI GAP（GAP-UI-01/04/05/07/08）与 t109 `docs/audit/prompt-hint-gap-2027-01-02.md` 审计结论；用户 03:43 反馈「各种提示缺失」。

**改动范围**：
- `web-client/src/data-pvf/pvfString.ts`（新，纯函数）：`parseStringTable` / `parseStringLst` / `extractStrRef` / `resolveStrLinks` / `cleanPvfHintText`；`src/data-pvf/index.ts` 导出。
- `web-client/src/pvfWorker.ts`：新增 `getPvfStrings` 消息（按 string.lst 表号 + key 懒加载 `.str`，未命中 null）。
- `web-client/src/resourceManager.ts`：`strCache` + `readPvfStrings(table, keys)`。
- `web-client/src/pvfCatalog.ts`：`getPvfString(table, key)`（缺失 → null + `warnOnce` 每键一次 console.warn）、`getPvfStrings(table, keys)`。
- `web-client/src/protocol/errorText.ts`：新增错误码常量（`DUNGEON_ENTER_ERR`/`USE_COIN_ERR`/`USE_STACKABLE_ERR`/`BUY_ITEM_ERR`/`SELL_ITEM_ERR`/`COMPOUND_ERR`）、`HintRuntime`+`setHintRuntime`（PVF 原文注入 + 覆盖）、`getItemResultText` 背包满优先 PVF 清洗句、新映射函数 `dungeonEnterText`/`useCoinText`/`useStackableText`/`buyItemText`/`sellItemText`/`compoundText`。
- `web-client/src/hints/guideBar.ts`（新）：`parseTutorialInfoTexts`（`[text] N <4::key>`）、`parseTutorialTips`（`tutorialtip.etc` 25 条）、引导条状态（`createTownGuideBarState`/`setTownGuideText`/`dismissTownGuideBar`/`townGuideBarVisible`）与布局常量（`TOWN_GUIDE_BAR_LAYOUT`、`TOWN_GUIDE_CLOSE_BUTTON_ID='guide_bar_close'`）。
- `web-client/src/hints/hintTexts.ts`（新）：`HINT_TEXT_OVERRIDES`（按 profileId 的文案覆盖表，默认空）+ `hintTextOverridesForProfile`。
- `web-client/src/main.ts`：导入与字段 `guideBar`（L357）；`catalog.init()` 后 `await this.loadHintTexts()`（L605、L650）读 PVF 提示文本并注入；城镇渲染分支 `this.renderTownGuideBar()`（L3693）与 `renderTownGuideBar()`（L6085，底部条+「!」+文本+「✕」按钮）；`executeButton` 处理 `TOWN_GUIDE_CLOSE_BUTTON_ID`（L2840）；NPC 对话框 `if (def.hasFavor)` 显示「好感度：」标签（L6138）；失败回调改用新映射（L1205 消耗品、L1392 购买、L1424 出售、L1510 生产、L1590 进入地下城、L1672 复活币）。
- 测试：新 `web-client/tests/data-pvf/t110PvfString.test.ts`（7 项）、新 `web-client/tests-protocol/t110-hint-text.test.ts`（7 项）、新 `web-client/tests/battle/t110HintBatch1.test.ts`（7 项）。
- 夹具：`web-client/tests/data-pvf/fixtures/t110/`（6 个真实 PVF 导出文件）+ `fixtures/README.md` t110 段。
- 证据：`docs/verify/t110-gate.json`、`docs/verify/t110-behavior-drift.json`。

**未改**：`a12Client.ts`/协议本身、任务系统/世界地图/商城/PVP/定时广播、Java/`game-files`/PVF；未重建 tracked dist（本轮只用 TEMP outDir 构建并删除）；未新增 `PROVISIONAL_FALLBACKS` 键；未动 `pvfCatalog.computePortalSpawn`（t111 并行区段）与 t98 的 `protocolFeedback` 接线。

---

## 1. PVF `.str` 读取 API（数据来源与实现）

- A12 `string.lst` 共 21 张中文表（实测 `string.lst` 769 B）：`0 Character`、`1 Common`、`2 Dungeon`、`3 equipment`、`4 Etc`、`5 ItemShop`、`6 Map`、`7 Monster`、`8 Npc`、`9 PassiveObject`、`10 Pet`、`11 Quest`、`12 Skill`、`13 stackable`、`14 Town`、`15 WorldMap`、`16 Creature`、`17 AICharacter`、`18 EpicQuest`、`19 Region`、`20 UI`。
- `pvfWorker.ts` 原已有 `stringFiles`/`stringTables`/`ensureStringTable`/`resolveStringLinks`（预载 etc/npc 等表；`resolveString` op 已存在），但主线程无按 key 查询入口。本轮新增：
  - worker `getPvfStrings`（L1172）：`ensureStringTable(tableId)` 懒加载 → 返回 `{values:{key:string|null}, table, tablePath, size}`；
  - `ResourceManager.readPvfStrings(table, keys)`（L166）：按 `table::key` 缓存，缺失缓存为 null；
  - `PvfCatalog.getPvfString(table, key)`（L804）：缺失 → `null` + `console.warn('[t110] PVF .str 未找到字符串：table=… key=…（返回 null）')`，`strMissWarned`（L798）去重；`getPvfStrings`（L818）批量。
- 真实数据（`pvf_reader` 直读 `game-files/ch12/Script.pvf`）：
  - `etc/etc.chn.str`（表 4）1,737 键；`tutorialtip_*` 50、`guide_*` 184（`guide_text_*` 103）、`tutorial_say_*` 52、`game_server_msg_*` 153；
  - `game_server_msg_133` = `活动相关，后续确认))物品栏空间不足！\n参加准时活动时，请预留足够的空间以避免损失！`；
  - `tutorial_text_6` = `请点击赛丽亚完成任务， 并接受奖励。`（t97 截图文本；原文「，」后有空格）；`tutorial_text_*` 共 15 条（0..14）；
  - `npc/npc.chn.str`（表 8）2,127 键：`name_1915`=`赛丽亚·克鲁敏`、`field_name_3540`=`赛丽亚`、`dialog_Ser_All_1`=`<npc::2>您好！ 我叫赛丽亚。 我来这里， 是为了帮助那些有困难的冒险家。…`、`quest_speech_3545`=`愿精灵的光芒照耀您……`。

## 2. 失败/条件提示文案（`protocol/errorText.ts`）

| 回包 | 错误码与来源 | 文案（PVF 原文优先 → 覆盖 → 默认） |
| --- | --- | --- |
| 1:46 GET_ITEM | 4 背包满（`drops.js:1078-1084`） | **PVF 清洗句「物品栏空间不足！」+（错误码 4）**（`game_server_msg_133` 去活动前缀/长句，`cleanPvfHintText(raw,'物品栏空间不足')`）；未注入 PVF（单测/旧断言）→「背包已满，无法拾取（错误码 4）」；其它码「拾取失败（错误码 N）」 |
| 1:15 START_GAME / 1:16 SELECT_DUNGEON | 0x16 疲劳不足；0x08 条件不符（`1_16_SELECT_DUNGEON.js`、`lib/dungeon.js:1223`） | 「疲劳值不足，无法进入地下城（错误码 22）」「进入地下城条件不符（错误码 8）」——**说明性中文**（PVF etc/dungeon `.str` 无「疲劳值不足」专门错误 key；etc 仅有 `dialog_Seria_25` NPC 对话与 `tutorialinfo_title_25` 标题，未硬套） |
| 1:44 USE_COIN | 2 无复活币；19 不在副本或未死亡（`1_44_USE_COIN.js @desc`） | 「复活币不足，无法复活（错误码 2）」「当前状态无法使用复活币（错误码 19）」 |
| 1:47 USE_STACKABLE | 19 规则失败（`1_47_USE_STACKABLE.js:25`；a12Client 不传错误码，main 传常量 19） | 「该消耗品当前无法使用（仅限特定场景或冷却中）（错误码 19）」 |
| 1:21 BUY_ITEM | 10 金币不足；17 无法购买；18 背包满（`shop.js:64-97`） | 「金币不足，无法购买」「无法购买该物品」；18 复用 PVF 清洗句「物品栏空间不足！」 |
| 1:24 SELL_ITEM | 1 无效/锁定；23 任务物品不可出售（`shop.js:130-152`） | 「无法出售该物品」「任务物品无法出售」 |
| 1:27 COMPOUND | 4 背包满；10 金币/材料/技能不足；17 无效（`compound.js:70-104`） | 4 复用 PVF 清洗句 / 默认「背包空间不足，无法生产」；10「金币、材料或技能不足，无法生产」；17「无法生产该物品」 |
| 未知错误码 | — | 一律保底「<动作>失败（错误码 N）」，不覆盖旧保底 |

- 覆盖机制：`setHintRuntime({ pvfBagFull, overrides })`（`HintRuntime` L83）；`overrides` 支持 `kind:code`（优先）与 `kind`；main 在 `loadHintTexts()` 注入 `hintTextOverridesForProfile(this.res.profileId)`，当前 `HINT_TEXT_OVERRIDES` 为空表（默认全走 PVF 原文/默认文案；后续可按 profileId 覆盖，无需改代码）。未改 `a12Client`/协议解析。
- 兼容：`protocolFeedback` 签名与 t98 语义不变；未注入 PVF 原文时 1:46 默认文案与 t98 旧断言一致（tests-protocol 65→72 全通过）。

## 3. 城镇底部引导提示条（`hints/guideBar.ts` + `main.ts`）

- **文本 key 的正确链**（t109 审计 + 本轮实测）：`etc/tutorialinfo.etc` **L103** `[text] 6 <4::tutorial_text_6>` → `etc/etc.chn.str`（表 4）`tutorial_text_6` =「请点击赛丽亚完成任务， 并接受奖励。」（L103 为 PVF 原条目行号；夹具解码文本另见行号，非 PVF 原行号）。**不是** `etc/tutorialtip.etc` 的 `tutorialtip_title_*/contents_*`（那是 25 条图文提示弹窗）。
- `loadHintTexts()`（L650）：`readPvfText('etc/tutorialinfo.etc', false)` → `parseTutorialInfoTexts` 找 index 6 → `getPvfString(4,'tutorial_text_6')`（失败兜底直接查该 key）→ `setTownGuideText`。未读到文本 → 不显示 + console.warn（不捏造）。
- 显示条件：`townGuideBarVisible(state, screen)` = `screen==='town'` 且 `!dismissed` 且 `text` 非空；关闭按钮 `guide_bar_close` → `dismissTownGuideBar`（本会话不再显示，换房/回城也不恢复；刷新页面重新读取 PVF 文本后恢复）。
- 画面（`renderTownGuideBar` L6085）：在 `renderTownHud()` 后绘制于 640×480 游戏视口底部 HUD 上方——深色半透明条（`TOWN_GUIDE_BAR_LAYOUT` 78,398,470,28）+ 细描边 + 左侧黄色「!」块 + PVF 原文文本 + 右侧「✕」（hover 高亮）。**最小近似版**：PC 圆形「!」图标、条体像素位置/字体为按 t97 `raw/state-04.png`/`state-21.png` 观感取近似常量，**未逐像素复刻**；未做多行/换行/滚动与 `tutorialtip.etc` 图文提示弹窗。
- t97 截图对照：`analysis/capture-pc-obs/raw/state-04.png`、`state-21.png`（底部条文本与 key 一致；本轮未在浏览器截图——见 §6 遗留）。

## 4. 赛丽亚 NPC 对话文本（核对结论：现有实现已来自 PVF，无需重造）

- 现有代码：`PvfCatalog.getNpc` → `res.readPvfText(np, true)`（worker `resolveStringLinks` 解析 `<8::key>` → `npc/npc.chn.str`）→ `parseNpc` 读 `[name]`/`[field name]`/`[dialog]` 第 6 行/`[quest speech]`/`[role]`/`[favorable relationship]`。`main.ts renderNpcDialogWindow` 显示 `def.name`、`def.dialogs[dialogIdx].text`（wrapLines 按 `\n` 分段）、`customText`、`questSpeech`。
- 本轮真实夹具核对（`seria.npc.raw.txt` + `npc-chn-subset.str.txt`，经 `resolveStrLinks` 表 8 解析后走 `PvfCatalog.getNpc(2)`）：
  - `name`=`赛丽亚·克鲁敏`、`fieldName`=`赛丽亚`、`hasFavor=true`、`dialogs[0].text` 以「您好！ 我叫赛丽亚。」开头（`dialog_Ser_All_1`，`<npc::2>` 说话人标签已剥离）、`questSpeech`=「愿精灵的光芒照耀您……」；即对话/名字/问候均来自 PVF，**未自造**。
- 最小补充（t97 §6 实测「赛丽亚·克鲁敏 / 好感度：」）：`renderNpcDialogWindow` 在 `def.hasFavor` 时在标题右侧显示**「好感度：」标签**（PC 实测 UI 文本）。**好感度数值**：PVF `npc/Seria.npc` 的 `[favorable relationship]` 段存在默认值等数据（`[default favor] 2100`、`[max gift per day] 20`、`[dialog day not continuously] 5 100` 等），但当前 `parseNpc` 未解析该段、PC 对数值的显示格式/取值未实测 → 本轮只显示「好感度：」标签，不显示数值、不臆造。未改任务系统、未改对话翻页逻辑；`dialogNpc` 无 `customText` 时的兜底自造句仍只在 PVF 无对话时使用。

## 5. 测试与验证（cwd=`web-client`）

| 验证 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | exit 0 |
| `npx tsc -p tests/data-pvf/tsconfig.json --noEmit` | exit 0 |
| `node --test tests/data-pvf/t110PvfString.test.ts` | **7/7** |
| `node … --test tests-protocol/t110-hint-text.test.ts` | **7/7** |
| `node … --test tests/battle/t110HintBatch1.test.ts` | **7/7** |
| `node --test tests/data-pvf/*.test.ts` | **168/168**（t103 后 161 + 7） |
| `node … --test tests-protocol/*.test.ts` | **72/72**（65 + 7） |
| `node … --test tests/battle/*.test.ts` | **132/132**（112 + 7 + 其他并行新增） |
| `node … --test tests/physics/*.test.ts` | **47/47** |
| `node … --test tests/acceptance/*.test.ts` | **41/41** |
| 临时构建 `npm run build -- --outDir %TEMP%\t110-dist-out --emptyOutDir` | exit 0（`index-PFPAN6vQ.js` 753,811B、`pvfWorker-198r-1f8.js` 88,440B、css 5040B、index.html 5057B；临时目录已删除） |
| 主门禁 `scan-unverified-semantics.mjs`（默认） | exit 0，summary `{blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:919,commentMagic:445,ignoredHits:463}`，coverage `64/14/50`（新增 3 个提示模块进入 `coverage.missing`：47→50；blockers/warnings/infos 不变） |
| 主门禁 `--strict` | exit 0 |
| 行为漂移 `scan-behavior-drift.mjs`（默认 / `--strict` / `--demo t48`） | exit 0 / exit 0 / exit 2（预期），summary `{blockers:0,warnings:0,infos:0,models:4}` |

测试覆盖：`t110PvfString`（真实 `.str` 行解析、`string.lst` 21 表、`<4::tutorial_text_6>`→原文、缺键原样保留、`cleanPvfHintText` 取「物品栏空间不足！」、`tutorialinfo [text] 6` 链、`tutorialtip.etc` 25 条、引导条状态显示/关闭/仅城镇）；`t110-hint-text`（1:46 未注入→t98 兼容 / 注入→PVF 原文；覆盖 `kind:code` 优先与空覆盖；1:15/1:16 疲劳不足；1:44/1:47/1:21/1:24/1:27 各错误码、未知码保底、成功 null）；`t110HintBatch1`（真实 `PvfCatalog.getPvfString` 命中/缺键 null+warnOnce 去重/批量；`getNpc(2)` 真实夹具核对赛丽亚对话来自 PVF；worker/resourceManager/pvfCatalog/main 源码接线锚点）。

## 6. 未达成 / 遗留（不臆造）

1. **未做浏览器实机截图**：本轮以单测/真实夹具 + 临时构建验证；tracked `dist` 未由本轮重建（本轮构建输出到 TEMP 并删除；`dist/index.html` 现为 01-02 05:35，系他人/合并重建，非本轮产物）。引导条最终观感（圆形「!」图标、条体位置/字号）与 NPC 对话框「好感度：」标签位置待重建 dist 后浏览器验收；当前样式为按 t97 截图的**最小近似**。
2. **`tutorialtip.etc` 图文提示未渲染**：已解析 25 条（`parseTutorialTips`）但未做图文提示弹窗/轮播（属后续，t110 只做底部引导条）。
3. **引导条仅为静态 `tutorial_text_6`**：未接任务进度状态机（何时显示/隐藏/切换下一条 `tutorial_text_*` 未接入；关闭仅本会话记忆，不落库/不跨刷新）。PC 引导流程的触发/推进条件未实测。
4. **疲劳不足文案为说明性中文**：PVF 无「疲劳值不足」错误 key（仅有赛丽亚对话 `dialog_Seria_25` 与标题），未硬套；如需改口用 `HINT_TEXT_OVERRIDES` 覆盖。
5. **未覆盖 t109 列出的后续项**（另行建任务）：`0:12` type 分类映射（`chatsystem.etc` 3=AREA/6=GUILD/7=BUDDY）、NPC 右键菜单「设置二级密码」、Town Map 多行 tooltip、`showToast` 单槽/无队列/样式；本任务未改这些。
6. **`onStackableUsed` 无法按真实错误码分支**：`a12Client` 回调只带 wire（未传错误码，协议解析未改），main 以服务端规则失败常量 19 映射。
7. **新模块不在主门禁 14 文件扫描清单**：`pvfString.ts`/`guideBar.ts`/`hintTexts.ts` 加入 `coverage.missing`（本轮 t103 基线 47→50；后续并行新增文件后复审/复跑时 `discovered/missing` 为 67/53，summary 不变），未改 `scripts/audit`；`main.ts` 本身不在扫描清单（既有盲区）。
8. **夹具差异**：`.str` 子集为原样行子集（7/5 行），`seria.npc.raw.txt`/`tutorialinfo.etc.txt`/`tutorialtip.etc.txt` 为解码后文本（GBK/CP949→UTF-8，换行保留原样），与 PVF 原条目非逐字节；`string.lst.txt` 为解码文本。

## 7. 复审记录（reviewer round-15：t110 verdict = pass）

- 复审报告 `docs/review/battle-feel/round-15.md`：六项重点（`.str` 表号/懒加载/编码；`game_server_msg_133` 清洗；t98 语义未变；引导条数据链 `tutorialinfo.etc [text] 6 → <4::tutorial_text_6>`；赛丽亚对话来自 PVF；与 t111 并发无冲突）全部成立；独立复跑 tsc 0、三套 t110 测试 7/7×3、data-pvf 168/168、protocol 72/72、battle 132/132、physics 47/47、acceptance 41/41，两道门禁 default/strict 0，临时构建 exit 0，tracked dist 未动。
- 4 条 low 观察的处理（收尾时已改，仅文档/注释，不改行为）：
  - **R15-L1**：报告 §3 行号由 `tutorialinfo.etc` L205 改为 **L103**（PVF 原条目行号；L205 是注释行）。
  - **R15-L2**：修正「好感度数值无数据源」表述——PVF `seria.npc` `[favorable relationship]` 段有 `[default favor] 2100`、`[max gift per day] 20`、`[dialog day not continuously] 5 100` 等数据，但当前 `parseNpc` 未解析该段、PC 数值显示格式未实测 → 只显示「好感度：」标签，不显示数值（报告 §4 与 `main.ts` L6136-6137 注释已改）。
  - **R15-L3**：`protocol/errorText.ts` 顶部注释更新为「t110 起文案以 PVF 原文优先（1:46 背包满 → `game_server_msg_133` 清洗句，注入 `pvfBagFull`）；其余说明性中文 + 错误码；可用 `HintRuntime.overrides` 覆盖」。
  - **R15-L4**：`HINT_TEXT_OVERRIDES` 目前是 TS 模块常量（非 profile JSON/版本配置），换 PVF 需改 TS 源码；当前空表默认走 PVF 原文可接受，后续建议迁入 profile 配置（已记入 §6 遗留）。
- 收尾复跑：改动后 `npx tsc --noEmit` exit 0；`t110PvfString` 7/7、`t110-hint-text` + `t98-feedback-text` 11/11、`t110HintBatch1` 7/7；主门禁 default/strict exit 0（summary 不变 `{0,0,50,107,132,40,919,445,463}`）。
- 提醒（复审）：tracked `dist`（`index-BlZU7o4C.js` 746,584B 05:35）未含 t111/t110 源码改动；引导条/好感度标签/新提示文案需 captain 合并后重建 dist 并在浏览器复测（本轮未做浏览器实机）。
