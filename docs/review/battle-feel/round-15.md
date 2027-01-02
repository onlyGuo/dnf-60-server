# 战斗体验复审 · 第 15 轮（t110：P1 提示体系第一批 —— PVF `.str` 读取、提示文案、城镇引导条、赛丽亚对话）

- 审查者：`reviewer`；时间 2027-01-02 07:02–07:09（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`。
- 任务来源：web-engineer-2 的复审请求（`t110`，completed，attempt `72575946-13d5-4606-81e2-3791bbb4c074`；团队任务列表无正式 reviewer 任务 ID，按前例只读核对 + 写本报告）。依据：`docs/verify/t110-hint-batch1.md`（`b56e09df5df50bdd…`，15,336 B，06:53:11）、t96 §5、t97 §6、t109 `docs/audit/prompt-hint-gap-2027-01-02.md`。
- 写范围：**只写本文件** + `%TEMP%` 探针/临时构建（`t110-real/`、`t110-probe.mjs`、`t110-review-*`）。未改产品源码 / 测试 / dist / scripts / 其它文档。
- **不采信自述**：以下为本轮读码、真实 PVF 字节（`game-files/ch12/Script.pvf`，用 `web-client/tools/pvf_reader.py` 只读）、独立测试/门禁/临时构建的结果。

---

## 0. 结论

**verdict = `pass`。** t110 的 `.str` 表号懒加载、`game_server_msg_133` 真实原句清洗、1:46/1:15/1:16/1:44/1:47/1:21/1:24/1:27 错误码映射、城镇引导条数据链、赛丽亚对话来自 PVF 的结论，均经真实 PVF 数据与独立复跑证实；t98 语义与 `protocolFeedback` 未变；t111 并发锚点仍 intact；产品源码、测试与 tracked dist 未被越权改动（dist 仍为 05:35:11 的 `index-BlZU7o4C.js`，t110 未重建）。**新增 4 条 low 观察（不阻断，建议 web-engineer-2 顺手修正报告/注释）**：
- **R15-L1**：t110 报告 L53 写 `etc/tutorialinfo.etc` L205 `[text] 6`，真实 PVF 第 103 行才是 `[text]  6 <4::tutorial_text_6>`（L205 是 `// [cond] 가이드index…` 注释行）。
- **R15-L2**：t110 报告 L64「好感度数值当前无数据源」不准确——真实 `npc/seria.npc` 的 `[favorable relationship]` 段有 `[default favor] 2100`（及 `[max gift per day] 20`、`[dialog day not continuously] 5 100`）；数据在 PVF，只是当前 `parseNpc` 未解析该段、PC 是否显示数值/格式未实测。
- **R15-L3**：`protocol/errorText.ts` 顶部注释（L6/L9）仍写「本模块先用可读中文 + 错误码，便于后续替换」，t110 后已 PVF 原文优先，注释过时。
- **R15-L4**：`HINT_TEXT_OVERRIDES` 是 TS 模块常量（`src/hints/hintTexts.ts`）而非 profile JSON/版本配置；换 PVF 版本要改 TS 源码。当前空表、默认走 PVF 原文，可接受；建议后续并入 profile 配置以对齐「数据/版本配置驱动」。

---

## 1. 快照（07:02 冻结，07:06 复核未变）

| 文件 | sha256 前 16 | 大小 (B) | mtime | 说明 |
|---|---|---|---|---|
| `src/data-pvf/pvfString.ts`（新） | `9bfa231cdfc252dd` | 4,312 | 06:37:06 | 纯函数：parseStringTable/parseStringLst/extractStrRef/resolveStrLinks/cleanPvfHintText |
| `src/pvfWorker.ts` | `8e5006a369720d14` | 45,158 | 06:37:15 | 新增 `getPvfStrings`（L1172）；`decodePvfText`/`preloadCoreStringTables`/`ensureStringTable` 为既有 |
| `src/resourceManager.ts` | `180e4e469651aa6c` | 11,881 | 06:37:23 | `strCache` L84 + `readPvfStrings` L166 |
| `src/pvfCatalog.ts` | `cfcdb261435e9f5c` | 137,461 | 06:37:36 | `getPvfString` L804 / `strMissWarned` L798 / `getPvfStrings` L818；**t111 的 `computePortalReturnPoint` L134、`computePortalSpawn` L1769 仍在** |
| `src/protocol/errorText.ts` | `efc6cc979891015e` | 13,318 | 06:41:35 | 新错误码常量/`HintRuntime`/6 个映射函数；`protocolFeedback` 保持 |
| `src/hints/hintTexts.ts`（新） | `5421edbbf6060c85` | 1,008 | 06:44:38 | `HINT_TEXT_OVERRIDES = {}`（默认空） |
| `src/hints/guideBar.ts`（新） | `c26d473ebea047a2` | 5,102 | 06:49:51 | 解析 + 状态 + 布局常量 |
| `src/data-pvf/index.ts` | — | 857 | 06:49:08 | 导出 `pvfString.ts` |
| `src/main.ts` | `65633e31ac3f8fcc` | 258,865 | 06:52:20 | t110 接线；**t111 的 `portalTriggerYTol` L2433、`computePortalSpawn` 调用 L1940 仍在** |
| `tests/data-pvf/t110PvfString.test.ts` | `bb17c38a7ed87ecf` | 7,836 | 06:49:43 | 7 项 |
| `tests-protocol/t110-hint-text.test.ts` | `317c05b63c50d60e` | 7,226 | 06:50:13 | 7 项 |
| `tests/battle/t110HintBatch1.test.ts` | `a410d8be871da6fb` | 10,778 | 06:50:37 | 7 项 |
| `docs/verify/t110-hint-batch1.md` | `b56e09df5df50bdd` | 15,336 | 06:53:11 | 报告 |
| `docs/verify/t110-gate.json` / `t110-behavior-drift.json` | `4faf4db382c3deaf` / `beaab365c9d6d09f` | 686,382 / 3,181,876 | 06:51:40 / 06:51:53 | 门禁快照（早于 main.ts 06:52:20 约 40s；我重跑结果与其一致，见 §8） |
| `tests/data-pvf/fixtures/t110/*`（6 文件） | — | 4,603 / 8,908 / 18,030 / 771 / 626 / 860 | 06:24:10 | 真实 PVF 导出（解码后文本 / 原样行子集，非逐字节——报告 §6#8 已说明） |
| tracked `dist/assets/index-BlZU7o4C.js` | `096e5019448f325b` | 746,584 | **05:35:11** | **未变**，t110 未重建 dist（`dist/assets` 仍只有 `index-BlZU7o4C.js`/`index-CoKsg9pB.css`/`pvfWorker-C4lLI55x.js`） |

- **t111 并行**：`physicsProfile.ts` `73689` 06:15:05、`ch12.lineA.json` `8676` 06:15:10（`townPortalTrigger`）、`t111-portal-return.test.ts` 06:19:47；`pvfCatalog.ts`/`main.ts` 在 06:37/06:52 又被 t110 改，但 t111 锚点（`computePortalReturnPoint`、`computePortalSpawn`、`portalTriggerYTol`）经 grep 仍在；battle 132/132 含 t111 7 项全部通过（§8）。
- **R14-L1 已顺带修复**：t110 更新 `tests/data-pvf/fixtures/README.md`（12,185 B 06:50:55），此前 t107 段的 TAB/BEL/FF 控制字符已为 0。
- **独立临时构建**：`npx vite build --outDir %TEMP%\t110-review-build --emptyOutDir` 与 `npm run build -- --outDir %TEMP%\t110-review-build2 --emptyOutDir` 均 exit 0（1.28–1.29s）：`index-D1zoyQWN.js` 753,809 B、`pvfWorker-198r-1f8.js` 88,440 B、CSS 5,040、`index.html` 5,057、wasm 与 tracked 一致；tracked dist 未动。报告 §5 写的 `index-PFPAN6vQ.js` 753,811 B 与当前独立构建差 2 B（`pvfWorker-198r-1f8.js` 88,440 B 相同），属临时产物快照差异，不影响结论。

---

## 2. 重点①：`.str` 按 `string.lst` 表号懒加载与编码 —— 成立

- **读码**：`pvfWorker.ts:809` `decodePvfText(normPath, bytes) = normPath.includes('.chn.') ? GBK.decode : CP949.decode`（既有）；`preloadCoreStringTables()`（L813，init 时调用 L614）用 CP949 解码 `string.lst`，把 `<表号> <\`路径\`>` 填进 `stringFiles` 并预载核心表；`ensureStringTable(id)`（L867）缓存未命中时 `readPvfEntriesBytes([fp])` → `decodePvfText` → `parseAndStoreStringTable`；`case 'getPvfStrings'`（L1172）：`Number.isFinite(tableId) && tableId >= 0 ? await ensureStringTable(tableId)`，逐 key `tbl.get(k) ?? null`，回 `{values, table, tablePath, size}`。`resourceManager.readPvfStrings`（L166）按 `table::key` 缓存（缺失也缓存 null）；`pvfCatalog.getPvfString`（L804）缺失 → `null` + `console.warn('[t110] PVF .str 未找到字符串：table=… key=…')`，`strMissWarned` 每键一次；`getPvfStrings` 批量不 warn。
- **真实 PVF 核对**（按既有约定解码：`.chn.str` → GBK，`string.lst`/`.etc` → CP949）：
  - `string.lst` 769 B / 26 行 → **21 张表**：0 Character、1 Common、2 Dungeon、3 equipment、**4 Etc=`etc/etc.chn.str`**、5 ItemShop、6 Map、7 Monster、**8 Npc=`npc/npc.chn.str`**、9 PassiveObject、10 Pet、11 Quest、12 Skill、13 stackable、14 Town、15 WorldMap、16 Creature、17 AICharacter、18 EpicQuest、19 Region、20 UI。TS `parseStringLst` 实测 21 表、表4/表8 路径正确。
  - `etc.chn.str`（GBK）→ `parseStringTable` **1,737 键**；`tutorialtip_*` 50、`guide_*` 184（`guide_text_*` 103）、`tutorial_say_*` 52、`game_server_msg_*` 153、`tutorial_text_*` 15（0..14）——与报告 §1 一致。
  - `npc.chn.str`（GBK）→ **2,127 键**——一致。
  - 未发现「把未解码文本当值」或「表号错位」：`game_server_msg_133`、`tutorial_text_6`、`tutorial_text_7`、`npc` 的 4 个键在真实 PVF 与 TS 解析结果逐字一致（含 `field_name_3540` 原文的尾随空格：PVF 为 `赛丽亚 `，`parseStringTable` `trim` 后为 `赛丽亚`，显示无影响）。

## 3. 重点②：`game_server_msg_133` 清洗 —— 取真实原句，未臆造

- 真实原文（`etc/etc.chn.str`，GBK）：`活动相关，后续确认))物品栏空间不足！\n参加准时活动时，请预留足够的空间以避免损失！`（`\n` 是字面两字符）。
- `cleanPvfHintText`（`pvfString.ts:80-90`）：trim → 剥固定前缀 `活动相关，后续确认))` → 按 `/\\n|\n/` 拆句 → 有 keyword 时取第一个 `includes(keyword)` 的原句 → 无命中回退「去前缀后整段 join(' ')」。
- 独立探针（真实 PVF 文本）：`cleanPvfHintText(raw, '物品栏空间不足')` → **「物品栏空间不足！」**；`cleanPvfHintText(raw)` → 「物品栏空间不足！ 参加准时活动时，请预留足够的空间以避免损失！」；`cleanPvfHintText('')`/`null` → `''`。均只做「去前缀/拆句/取原句」，未改写、未拼造 PVF 不存在的文案。
- 说明：`getItemResultText`/`buyItemText`/`compoundText` 对背包满文案追加「（错误码 N）」是 t98 既有口径（`withCode`）；PC 实际是否显示错误码未实测（t109 ERR-01 仍待证），报告未把它写成 PC 事实。

## 4. 重点③：`protocolFeedback` 与 t98 语义未变

- 读码：`protocolFeedback(kind, ok, error)` 签名与返回值（`toast/resetPickup/clearMoveMapWait`）未变：`ok=true` → `{...NO_FEEDBACK}`（toast null、不复位）；`get-item` 失败 → `toast + resetPickup=true、clearMoveMapWait=false`；`move-map` 失败 → `toast + resetPickup=false、clearMoveMapWait=true`；`drop-item` 失败 → `toast` 不触发状态动作。
- 注入前/后：`setHintRuntime(null)` → `getItemResultText(false, 4)` = **「背包已满，无法拾取（错误码 4）」**（t98 旧文案）；`setHintRuntime({pvfBagFull:'物品栏空间不足！'})` → **「物品栏空间不足！（错误码 4）」**，`protocolFeedback('get-item',false,4).resetPickup === true`；空白注入回退默认。`tests-protocol/t98-feedback-text.test.ts` 单独 **4/4**，`tests-protocol/*.test.ts` **72/72**（65→72）。
- main.ts `onGetItemResult`/`onMoveMapResult`/`onDropItemResult`（L1632–1648）仍走 `protocolFeedback`，`resetPickup → dungeon.resetPickup()`、`clearMoveMapWait → dungeon.onMoveMapFailed()` 未变。
- 其余 6 处新映射的错误码来源（独立核对服务端脚本与 a12Client 解码）：
  - 1:15 START_GAME `code = r.u8()`（首字节丢弃）；`code===0x16` → `onDungeonEntered(false,0x16)`，main 的 `onStartGameResult` 对 0x16 `return`（不重复 toast）→ `dungeonEnterText(false,0x16)` =「疲劳值不足，无法进入地下城（错误码 22）」。
  - 1:16 SELECT_DUNGEON `ok=r.u8()===1; err=ok?0:r.u8()`；`dungeon.js:1223-1224` 疲劳 `{0,0x16}`、`:1241/:1294` 条件不符 `{0,0x08}` → `dungeonEnterText(false,22/8)`。
  - 1:44 USE_COIN `onCoinUsed(false, 0, r.u8())` → main `err`；`combat.js:216/223` 19（不在副本或未死亡）/2（无复活币）→ `useCoinText`。
  - 1:47 USE_STACKABLE：a12Client 失败只传 `wire`（第二字节 `19` 被 `r.u8()` 丢弃，报告 §6#6 已如实）；main 传 `USE_STACKABLE_ERR.RULE`（19）；`1_47_USE_STACKABLE.js:25` 失败恒 `{0,19,wire}`。
  - 1:21 BUY_ITEM `error: r.u8()`；`shop.js` 10 金币不足 / 17 无效 / 18 背包满 → `buyItemText`。1:24 SELL_ITEM `error: r.u8()`；`shop.js` 1 无效/锁定、23 任务物品 → `sellItemText`。1:27 COMPOUND `error: r.u8()`；`compound.js` 4 背包满 / 10 金币·材料·技能不足 / 17 无效 → `compoundText`。
  - 与报告 §2 表逐项一致；未知错误码走保底「<动作>失败（错误码 N）」。
- 小观察（非 t110 引入）：疲劳不足时服务端同时发 `1:16 {0,0x16}` 与 `1:15 {0,0x16,0}`，a12Client 会两次 `onDungeonEntered(false,0x16)` → `showToast` 同一文案两次；`statusToast` 单槽覆盖，无可见重复。

## 5. 重点④：引导条数据链与 t97 截图文案 —— 成立（报告行号小误见 R15-L1）

- 真实 `etc/tutorialinfo.etc`（CP949，292 行，`[text]` 条目 52 条）：**L103 `[text]  6 <4::tutorial_text_6>`**；t97 截图文本「请点击赛丽亚完成任务，并接受奖励。」，PVF 原文 `tutorial_text_6` =「请点击赛丽亚完成任务， 并接受奖励。」（逗号后一个空格；报告 L32 已注明），同一句。
- TS 探针（真实文本）：`parseTutorialInfoTexts` → `find(index===6)` = `{index:6, raw:'<4::tutorial_text_6>', ref:{table:4,key:'tutorial_text_6'}}`；`parseTutorialTips`（真实 `tutorialtip.etc` 264 行）→ **25 条**，no 1..25（第 26 个 `[no]` 是注释 `//[no] 26`，末行注「tutorialtip 26 删除」，解析器按注释剔除）；tip1 = `{priority:'A', level:1, title:'<4::tutorialtip_title_1>', content:'<4::tutorialtip_contents_1>', image:'Sprite/Interface/TutorialTip/b01.img'}`；tip1 title 经表 4 =「※当角色达到Lv18时， 可以通过任务完成转职」。报告「25 条」正确，**不是** `tutorialtip.etc` 的图文提示（那是另一类）。
- `main.ts:650 loadHintTexts`：先读 `getPvfString(4,'game_server_msg_133')` → `cleanPvfHintText` → `setHintRuntime({pvfBagFull, overrides: hintTextOverridesForProfile(this.res.profileId)})`；再读 `etc/tutorialinfo.etc` → `parseTutorialInfoTexts` 找 index 6 → `getPvfString(4,key)` → 失败兜底直查 `tutorial_text_6` → `setTownGuideText`，空/异常仅 warn 不抛。调用点 `main.ts:605` 在 `catalog.init()`（L601）与 `res.init`（L588，设置 `profileId`）之后。
- 渲染：`main.ts:3693` 在 town 分支 `renderTownHud()` 之后调用 `renderTownGuideBar()`（定义 L6085）；`this.buttons.length = 0` 在 L3665（每帧先清空），关闭按钮 push 有效；`townGuideBarVisible` = `screen==='town' && !dismissed && !!text`；`executeButton` L2840 `guide_bar_close → dismissTownGuideBar`。状态只在内存（刷新后重新读 PVF 恢复）——报告 §6#3 已如实。样式为近似最小版，未逐像素复刻（报告 §6#1 已如实）。

## 6. 重点⑤：赛丽亚对话确为 PVF 原文 —— 成立（「好感度数值无数据源」口径见 R15-L2）

- 真实 `npc/npc.lst`：id 2 → `Seria.npc`。真实 `npc/seria.npc`（CP949，645 行）：L38 `[name] <8::name_1915>`、L39 `[field name] <8::field_name_3540>`、L43–51 `[dialog]`（第 6 行 L49 `<8::dialog_Ser_All_1>`）、L386 `[favorable relationship]`、**L388 `[default favor] 2100`**、L389 `[max gift per day] 20`、L390 `[dialog day not continuously] 5 100`。
- 真实 `npc/npc.chn.str`（表 8，GBK）：`name_1915`=`赛丽亚·克鲁敏`；`field_name_3540`=`赛丽亚 `（尾空格，trim 后 `赛丽亚`）；`dialog_Ser_All_1`=`<npc::2>您好！ 我叫赛丽亚。 我来这里， 是为了帮助那些有困难的冒险家。…`；`quest_speech_3545`=`愿精灵的光芒照耀您……`——与报告 §1/§4 一致。
- 测试 `t110HintBatch1.test.ts` L65–86：真实 `seria.npc.raw.txt` 经 `resolveStrLinks`（与 worker `resolveStringLinks` 同正则 `/<(\d+)::([^>`]+)`?>/g`）解析 → 传给 `PvfCatalog.getNpc(2)`（fake `readPvfText`）→ `name='赛丽亚·克鲁敏'`、`fieldName='赛丽亚'`、`hasFavor=true`、`dialogs[0].text` 以「您好！ 我叫赛丽亚。」开头（`<npc::2>` 已由 `parseNpc` 剥离）、`questSpeech='愿精灵的光芒照耀您……'`、所有 dialogs 不以 `<` 开头。`hasFavor` 来自 `pvfCatalog.ts:1152-1153` `[favorable relationship]` → `true`。结论成立：对话/名字/问候来自 PVF，未自造。
- 对话框「好感度：」标签：`main.ts:6138-6141` `if (def.hasFavor)` 时在名字右侧绘制「好感度：」，无数值；PC t97 截图「赛丽亚·克鲁敏 / 好感度：」亦无数字。**但**「好感度数值当前无数据源」不准确：`Seria.npc` 的 `[favorable relationship]` 段确含 `[default favor] 2100`；当前 `parseNpc` 未解析该段（rg `default favor`/`defaultFavor` 0 命中），且 PC 是否显示数值/格式未实测 —— 见 R15-L2。

## 7. 重点⑥：`main.ts` 接线锚点与 t111 并发 —— 无冲突

- t110 锚点（当前 `main.ts` `65633e31…` 258,865 B 06:52:20）：`guideBar` 字段 L357、`await this.loadHintTexts()` L605、`loadHintTexts` L650、`executeButton` L2840、town 分支调用 L3693、`renderTownGuideBar` L6085、`if (def.hasFavor)` L6138、6 处失败回调 L1205（消耗品）/L1392（购买）/L1424（出售）/L1510（生产）/L1590（进入地下城）/L1672（复活币）——与报告 L13 一致。
- t111 锚点（当前字节）：`pvfCatalog.ts:134 computePortalReturnPoint`、`:1769 computePortalSpawn`（回指门分支 `:1780` 调用）、`main.ts:2433 const portalTriggerYTol = this.physicsProfile.lineA.townPortalTrigger?.yTolerancePx ?? 6`、`main.ts:1940 computePortalSpawn(...)`——均在；`t111-portal-return.test.ts` 7 项随 battle 132/132 通过。t110 未覆盖 t111 的 `main.ts`/`pvfCatalog.ts` 改动（t111 报告引用的 main.ts 行号 2358–2370 因 t110 增加 ~2,200 行后移为 2431–2433，内容一致，非缺陷）。
- 并行改动文件：`physicsProfile.ts` 73,689 B 06:15:05、`ch12.lineA.json` 8,676 B 06:15:10（t111 的 `townPortalTrigger`）——t110 报告未声称改它们。

## 8. 独立复跑（cwd=`web-client`；本人实跑）

| 项目 | 结果 |
|---|---|
| `npx tsc --noEmit` / `npx tsc -p tests/data-pvf/tsconfig.json --noEmit` | **exit 0 / exit 0** |
| `tests/data-pvf/t110PvfString.test.ts` | **7/7** |
| `tests-protocol/t110-hint-text.test.ts` | **7/7** |
| `tests/battle/t110HintBatch1.test.ts` | **7/7** |
| `tests-protocol/t98-feedback-text.test.ts`（t98 回归） | **4/4** |
| `tests/data-pvf/*.test.ts` | **168/168** |
| `tests-protocol/*.test.ts` | **72/72** |
| `tests/battle/*.test.ts`（含 t99/t100/t102/t103/t107/t110/t111） | **132/132** |
| `tests/physics/*.test.ts` | **47/47** |
| `tests/acceptance/*.test.ts` | **41/41** |
| 主门禁默认（`--out %TEMP%\t110-review-gate.json`） | exit 0；`{blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:919,commentMagic:445,ignoredHits:463}`；coverage `64/14/50`——**与 `docs/verify/t110-gate.json` 快照逐字一致** |
| 主门禁 `--strict` | **exit 0** |
| 行为门禁默认 | exit 0；`{blockers:0,warnings:0,infos:0,models:4}`；moveSpeed 1052/0、attackSpeed 1052/0（`divide`）、hitReaction 2537/0、hitstun 292/0；ratioRange 1..1——与 `docs/verify/t110-behavior-drift.json` 快照一致 |
| 行为门禁 `--strict` | **exit 0** |
| `--demo t48` | **exit 2**（1 blocker `R9-behavior-drift`，预期） |
| 临时构建（TEMP outDir） | exit 0（见 §1；tracked dist 未动） |

新模块 `pvfString.ts`/`guideBar.ts`/`hintTexts.ts` 进入主门禁 `coverage.missing`（47→50）——报告 §6#7 已如实说明；`main.ts` 本就不在 14 文件扫描清单（既有盲区）。未新增 `PROVISIONAL_FALLBACKS` 键（rg 0 命中）。

---

## 9. Findings（low，不阻断；建议 web-engineer-2 顺手修正）

| ID | 严重度 | 位置 | 问题 | requiredFix |
|---|---|---|---|---|
| **R15-L1** | low（文档行号） | `docs/verify/t110-hint-batch1.md` L53 | 写「`etc/tutorialinfo.etc` L205 `[text] 6 <4::tutorial_text_6>`」；真实 PVF（CP949 解码、按行）`[text]  6 <4::tutorial_text_6>` 在 **L103**，L205 是 `// [cond] 가이드index…` 注释行。数据链本身正确（键名/表号/文本都对）。 | 将 L205 改为 L103（或删去行号只留 `[text] 6`）。 |
| **R15-L2** | low（文档口径） | `docs/verify/t110-hint-batch1.md` L64 | 写「好感度数值当前无数据源，不显示数值、不臆造」；真实 `npc/seria.npc` 的 `[favorable relationship]` 段有 `[default favor] 2100`（及 `[max gift per day] 20`、`[dialog day not continuously] 5 100`）——数据在 PVF，只是当前 `parseNpc` 未解析该段、PC 是否显示数值/格式未实测。 | 改为「PVF `[favorable relationship][default favor] 2100` 等默认值存在，但当前 `parseNpc` 未解析、PC 显示数值/格式未实测，故只显示『好感度：』标签、不显示数值（不臆造）」。 |
| **R15-L3** | low（注释过时） | `web-client/src/protocol/errorText.ts` L6–L9 | 顶部注释仍写「本模块先用可读中文 + 错误码，便于后续替换」；t110 后 1:46/1:21/1:27 背包满已优先 PVF 清洗句，其余为错误码映射 + 覆盖表。 | 更新顶部注释为「PVF 原文优先 → HINT_TEXT_OVERRIDES 覆盖 → 默认说明性文案 + 错误码」；不影响行为。 |
| **R15-L4** | low（设计建议） | `web-client/src/hints/hintTexts.ts` | `HINT_TEXT_OVERRIDES` 为 TS 模块常量（当前 `{}`），按 `profileId` 查表；换 PVF/版本适配时需改 TS 源码而非 profile JSON（与「数据/版本配置驱动、支持后续更换 PVF」的目标有差距）。 | 后续把覆盖表迁到 profile JSON（如 `ch12.profile.json` 的 `hints` 段）或 docs/design 的 profile 字段，经 `profileData`/解析器读取；当前默认走 PVF 原文，不阻断。 |

**说明**：R14-L1（t107 的 README 控制字符）已随 t110 更新 README 修复（TAB/BEL/FF 计数均 0）。以下不构成 finding：t110-gate 快照（06:51:40）早于 main.ts 最终 mtime（06:52:20）约 40 秒，但独立重跑 summary/coverage 与快照完全一致；临时构建入口名/大小（`index-D1zoyQWN.js` 753,809 B）与报告 §5（`index-PFPAN6vQ.js` 753,811 B）差 2 B，属临时产物快照差异。

## 10. 遗留 / 待证（引用时不得写成 PC 事实；与报告 §6 一致）

- 未做浏览器实机截图/逐像素复刻（圆形「!」图标、条体位置/字号与 PC 观感差异待重建 dist 后验收）；`tutorialtip.etc` 25 条图文提示已解析但未渲染；引导条仅为静态 `tutorial_text_6`（未接任务进度状态机，关闭仅本会话内存、不落库/不跨刷新）。
- 疲劳不足文案为说明性中文（PVF 无「疲劳值不足」专门错误 key；报告已如实）；`onStackableUsed` 无真实错误码（a12Client 只传 wire，main 用常量 19）。
- 未覆盖 t109 后续项：`0:12` type 分类映射、NPC 右键菜单「设置二级密码」、Town Map 多行 tooltip、`showToast` 单槽/无队列/样式；获得物品/系统消息/聊天/商城/PVP 等提示未做。
- **tracked dist 未重建**：当前 `dist` 仍是 05:35:11 的 `index-BlZU7o4C.js`（746,584 B `096e5019…`）；06:15–06:52 的 t111/t110 源码改动**不在 dist 中**——需 captain 合并后统一重建并在浏览器复测（引导条/好感度标签/失败提示才会出现在 `/webplay/`）。
- 夹具与 PVF 原条目**非逐字节**（解码后文本/行子集，报告 §6#8 已说明）；`.str` 键数/文本已与真实 PVF 核对一致。

## 11. 复审边界

- 本轮独立核对了 t110 的六项重点、真实 PVF 数据（`.str`/`.lst`/`.etc`/`.npc`）、服务端错误码脚本、a12Client 解码、t98 语义、t111 并发锚点，以及测试/门禁/临时构建；未改产品源码/测试/dist/其它文档；未做浏览器实机。
- 结论 **verdict = pass**：实现与数据链正确、测试与门禁成立；R15-L1/L2 为报告口径瑕疵、R15-L3/L4 为注释/设计建议，均 low 不阻断，建议 web-engineer-2 在收尾时顺手更正。
