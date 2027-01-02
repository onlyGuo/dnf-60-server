# t112：提示体系第二批（t109 证据）：0:12 聊天分类 + onMegaphone/onWhisper + NPC 菜单 + Town Map 多行 tooltip

- 任务：t112（web-engineer-1；attempt `af79798d-6248-496b-ba30-80d290905eb0`；依赖 t110 已完成）
- 来源：t109 `docs/audit/prompt-hint-gap-2027-01-02.md` 第二批已证实项（HINT-SYS-02/03/04、HINT-NPC-06/07、HINT-TIP-01/02/05）；用户 06:43–07:04「提示缺失」的第二批修复。
- 结论：`0:12` 聊天改按 PVF `etc/chatsystem.etc` 的消息类型枚举分类（不再把 3 区域 / 7 好友当喇叭、6 公会当系统）；`main.ts` 注册并渲染 `onMegaphone`（0:130 → 喇叭栏）与 `onWhisper`（0:65 → 悄悄话/公会/师徒 tab，失败回执进系统栏）；NPC 右键菜单补 `passpad` →「设置二级密码」（占位）+ 标题改用 `def.name`（赛丽亚·克鲁敏）+ 项名「物品店」「商城」+ 按 PC `state-11` 顺序 + 去掉「取消」；Town Map 区域悬停改为多行 tooltip（`Lv1~Lv2` / 区域名 / PVF 副本名列表）。**未改 Java / game-files / PVF；未重建 tracked dist。**
- 快照：2027-01-02 07:07–07:16（t110 已于 07:07 前完成，共享文件 t110 后快照见 §4）。

## 1. t109 条目映射

| t109 条目 | 状态 | 本次改动 |
|---|---|---|
| **HINT-SYS-02** 0:12 type 分类错误 | 已修（P1） | `src/hints/chatHint.ts` `classifyChatMessage(type, actorId)`：按 chatsystem.etc 三页与第三页 tab 列表归类；`main.ts:1780-1793` `onChat` 改用 |
| **HINT-SYS-03** 0:130 喇叭不可见 | 已修（P1） | `main.ts:1794-1799` 注册 `onMegaphone` → 现有 horn 栏（金色 `名字 : 文本`） |
| **HINT-SYS-04** 0:65 私聊/公会/师徒不可见 | 已修（P1） | `main.ts:1800-1809` 注册 `onWhisper` → `describeWhisper` 按 type 进 tab；error 1/77 回执进系统栏 |
| **HINT-NPC-06** NPC 菜单缺「设置二级密码」 | 已修（P1，占位） | `main.ts:6035-6037` `case 'passpad': pushItem('npc_passpad', '设置二级密码')`；`main.ts:3025-3030` `executeButton` 占位提示 |
| **HINT-NPC-07** 菜单标题/文案 | 已对齐（P2） | 标题 `npcMenuTitle(def)`（`def.name`，`main.ts:6096`）；「物品店」「商城」；`orderNpcMenuItems` 按 PC 顺序；去掉「取消」 |
| **HINT-TIP-01** Town Map 悬停 tooltip 单行 | 已修（P1） | `src/hints/worldTooltip.ts` `buildWorldTooltipLines` + `renderWorldTooltip`；`pvfPanels.ts:1151-1158` 发 `kind:'world'`；`main.ts:5958-5961` 渲染 |
| **HINT-TIP-02** 区域名硬编码 | 部分（遗留） | 区域名仍用现有 `WORLD_AREA_NAMES`（未迁 `.str`，t109 仍列遗留）；副本名改走 PVF `worldmap/*.wdm` → `dungeon/*.dgn` |
| **HINT-TIP-05** 缺多行框组件 | 已修（P2） | `PanelTooltipReq`/`ActiveHoverTooltip` 增加 `world` 多行类型；`renderWorldTooltip`（黑底白字近似） |
| HINT-SYS-05 0:12 组字节解析 | 未改 | `a12Client.ts:1293-1308` 启发式未动（t109 已标读码通过/未 PC 实测） |
| HINT-SYS-06/08 聊天栏样式/tab 文案 | 未改（遗留） | t97 未触发聊天，样式未实测；tab 文案仍为现有 5 个 |
| HINT-NPC-06 的二级密码功能 | 占位 | 全 src 无 passpad/二级密码 UI/协议；只做入口 + 占位提示 |

## 2. 依据（只读核对，未改 Java/game-files/PVF）

- `etc/chatsystem.etc`（PVF 实读，3,159 B，GBK）：消息类型枚举 0 NOTICE、1 PEER、2 PARTY、3 AREA、4 CHANNEL、5 PVP、6 GUILD、7 BUDDY、8 MEMBER、9 CHAOSROOM、10 PVP_TEAM、11 GM、12 MEGAPHONE、13 MEGAPHONE_UPPER、14 MEGAPHONE_CHANNEL、15 GM_MEGAPHONE、16..30 SYSTEM_*、37 SYSTEM_WARAREA、38 HEART_CHAT2；
  分页：`[new page]` 1 = `0 16 17 18 … 30 37 28 29 30`；2 = `11 12 13 14 15 38`；3 = tab「一般」`1 2 3 5 6 7 8 10 32`、tab「파티」`2 1`、tab「길드」`6 1`、tab「멤버」`8 1`、tab「귓말」`1`。
- 服务端脚本（只读）：`scripts-ch12/channel/1_17_CHAT.js`（`0:12` 由 1:17 聊天触发：type 2 → 队伍成员；其它 → `town.sendToArea`；body `u8 type + u16 actor + u8 1 + u32 len + GBK`）；
  `lib/social.js`（handleChat：type 1/7/33 + 有收件人 → privateChat；13..15 → megaphone；6/8 → groupChat；5/9 → pvp.chat；其余 `sendToArea`；privateChat：送达 `0:65 {wireType(7→1), 0, 发送者名, 文本}`，失败 `0:65 {type, 1 不在线 | 77 被拉黑, 收件人名, 文本}`；megaphone：`0:130 {type, channel, u16 actor, 名字, 文本}`；groupChat：`0:65 {type(6/8), 0, 名字, 文本}`）。
- `a12Client.ts:1293-1308`：`0:12` 解析 `u8 type + u16 actorId + lenStr`（带/不带组字节启发式未改）；`dispatch.ts:141-142`：`case 65 → onWhisper`、`case 130 → onMegaphone`；`callbacks.ts:257-258` 已有；`protocol-ui/state.ts:469-476` 只存 `whisperLines`/`megaphoneLines`（未改，仍供 protocol-ui 用；`attachCallbacks` 的 `wrap` 先调用本包装再调用 `prev`，因此 `main.ts` 注册的 `onWhisper`/`onMegaphone` 会被同时调用）。
- `npc/seria.npc`（PVF 实读）：`[name] <8::name_1915>` = 「赛丽亚·克鲁敏」、`[field name] <8::field_name_3540>` = 「赛丽亚」；`[role]` 有 `[item shop] 15`、`[sera shop] 0`、`[passpad] 0`（`parseNpc` 已收进 `roles`）。
- t97 `state-11-dialog.png`：菜单标题「赛丽亚·克鲁敏」，6 项「对话 / 物品店 / 学习技能 / 任务 / 商城 / 设置二级密码」（无「取消」）。
- `worldmap/worldmap.lst` → `worldmap/*.wdm`：`world 1` = `GranFloris1.wdm`，`[name] <15::name_3805>` = 「格兰之森」（`worldmap.chn.str`），`[dungeon]` = 1, 2, 1500, 1501；各副本 `dungeon/*.dgn` `[name]`：`dungeon 1` = 洛兰、2 = 洛兰深处、1500 = 比尔马克帝国试验场、1501 = 悲鸣洞穴（`dungeon.chn.str` `name_120/130/370/440`）。
- `region/minimap/arad.mm` 的 `[world]` 标记（1: 519,259 Lv1~2；…）提供 minLv/maxLv 与世界映射；区域名沿用 `pvfPanels.ts` 既有 `WORLD_AREA_NAMES`（1='洛兰'）。

### 2.1 已知数据差异（如实记录）

- **PC 截图第 4 个副本名是「黑暗玄廊」，PVF world 1 的第 4 个 dungeon 是 1501「悲鸣洞穴」**：`黑暗玄廊` 的 `dungeon.chn.str name_490` 归属 `dungeon 14 Act2/DarkEntrance.dgn`（不在 `GranFloris1.wdm` 的 `[dungeon]` 列表内）。本实现按 PVF worldmap 列表输出（4 个副本：洛兰/洛兰深处/比尔马克帝国试验场/悲鸣洞穴），**不按截图硬编码**；差异来源待后续查证（可能是 PC tooltip 的数据源不是 wdm 列表，或该 PVF 与 PC 版本数据不同）。
- **区域名硬编码**：现有 `WORLD_AREA_NAMES[1] = '洛兰'`（与 PC 截图一致），而 `worldmap/worldmap.chn.str name_3805` = 「格兰之森」（wdm 的 `[name]` 解析结果）。HINT-TIP-02（区域名迁 `.str`）本次未做，保持现状并记录。
- 区域名与首个副本名相同（都是「洛兰」）时只输出一次（PC 截图「洛兰」只出现一次）。

## 3. 实现

### 3.1 `web-client/src/hints/chatHint.ts`（新，LF）
- `classifyChatMessage(type, actorId)`：`actorId===0` 或 `type 0` → `sys`；`16..30/37` → `sys`；`11..15/38` → `horn`；`1` → `chat tab 4`（悄悄话）；`2` → tab 1（队伍）；`6` → tab 2（公会）；`8` → tab 3（师徒/成员）；`3/4/5/7/10/32/33` 与未知 → tab 0（普通）；未知 type 的 `reason` 标「未知 type：保留通用聊天（未臆造归属）」。
  - 设计说明：chatsystem 第 2 页含 `11`（GM）— 按 PVF 页码归入喇叭栏；`11` 的实际表现未 PC 实测，如实标注。
- `resolveChatSender(actorId, selfActorId, selfName, peerName)`：沿用旧规则（自己用 `selfName`，他人 peers 名，未知 `玩家#id`，0 → 「系统」）。
- `formatChatLine(sender, text)` = `名字 : 文本`；`formatMegaphoneLine(name, text)` 同格式（0:130 的 type/channel 未显示，PC 样式未实测）。
- `describeWhisper(msg)`：`error===0` → `chat` tab 按 type（1/33 悄悄话、6 公会、8 师徒），文本 `name : text`；`error===1` → `sys`「[悄悄话] 名字 不在线」；`error===77` → `sys`「[悄悄话] 无法向 名字 发送：已被屏蔽」；其它 → `sys`「[悄悄话] 向 名字 发送失败（错误码 N）」。失败回执文案为**说明性自造**（PVF 无对应 key，PC 未实测）。

### 3.2 `web-client/src/hints/npcMenu.ts`（新，LF）
- `NPC_MENU_LABELS`：`talk:'对话'`、`itemShop:'物品店'`、`cashShop:'商城'`、`learnSkill:'学习技能'`、`quest:'任务'`、`passpad:'设置二级密码'`、`close:'取消'`（保留常量但默认不加）。
- `NPC_PASSPAD_UNOPENED_TOAST = '「设置二级密码」功能尚未开放（占位）'`（占位文案，自造）。
- `npcMenuTitle(def)`：`def.name` 优先（裁剪后非空），否则 `def.fieldName`。
- `npcMenuItemRank(id)`：对话 10 → 物品店 20 → 学习技能 30 → 任务 40 → 其它 role 项 45 → 商城 50 → 设置二级密码 60 → 取消 100；`orderNpcMenuItems` 稳定排序（不修改入参）。「其它 role 项排在任务之后、商城之前」是本实现的决定（PC 截图只有赛丽亚 6 项，其它 NPC 的顺序 PC 未实测，如实记录）。

### 3.3 `web-client/src/hints/worldTooltip.ts`（新，LF）
- `formatWorldLevelLine(min, max)` = `Lv1~Lv2` / `Lv5`（PC 截图格式）。
- `buildWorldTooltipLines(minLv, maxLv, areaName, dungeonNames)` → `[等级行, 区域名(若>, 副本名(去重)]`；区域名与副本名同名去重；缺数据只输出已知行。
- `renderWorldTooltip(r, text, anchorX, anchorY, lines)`：黑底白字（`drawRect` 0.02,0.02,0.02,0.88 + `drawOutline` + 每行 12px 白字，行高 15，框在锚点上方居中、限制在 640 宽内）。样式为**近似**（PC `state-29` 未逐像素复刻）。

### 3.4 `web-client/src/pvfPanels.ts`（改）
- `PanelTooltipReq` 增加 `| { kind: 'world'; x: number; y: number; lines: string[] }`（L55-61）。
- 类字段：`worldTooltipDungeonNames` / `worldTooltipLoading`（L295+）。
- `ensureWorldTooltipDungeonNames(worldId)`（L428-448）：`catalog.loadWorldMap(worldId)` → `wm.dungeonIds` → 逐个 `catalog.loadDungeonDef(did)` 取 `name`，去重保序缓存；`peekWorldTooltipDungeonNames(worldId)`（L451-453）。
- 世界标记悬停（L1151-1158）：`ensureWorldTooltipDungeonNames(wm.worldId)` → `peek...` → `buildWorldTooltipLines(wm.minLv, wm.maxLv, wName, dungeonNames)` → `onHoverTooltip({ kind:'world', x:sx, y:sy-14, lines })`（旧单行 pill「推荐 Lv.」已移除）。
- 首次悬停时若副本名尚未加载完，只显示「等级行 + 地区名」，加载完成后（下一次悬停/下一帧）显示完整列表。

### 3.5 `web-client/src/main.ts`（改）
- 导入（L96-98）：`chatHint` / `npcMenu` / `worldTooltip`。
- `ActiveHoverTooltip` 增加 `world` 类型（L146-147）。
- `onChat`（L1780-1793）：改用 `resolveChatSender` + `classifyChatMessage` → `pushSystemMsg` / `box:'horn'` / `box:'chat' tab:route.tab`；未知 type 走通用聊天。
- `onMegaphone`（L1794-1799）：push `{box:'horn', tab:0, text: formatMegaphoneLine(m.name, m.text), r:1.0,g:0.86,b:0.32}`；上限 150。
- `onWhisper`（L1800-1809）：`describeWhisper(m)` → `sys` 走 `pushSystemMsg`；否则 `chat` tab `w.tab`；上限 150。
- `executeButton`（L3025-3030）：`npc_passpad` → 关闭菜单 + `showToast(NPC_PASSPAD_UNOPENED_TOAST, 160)`（占位，无协议）。
- `renderActiveTooltip`（L5953-5962）：`tip.kind === 'world'` → `renderWorldTooltip(this.renderer, this.text, tip.x, tip.y, tip.lines)`。
- `buildNpcMenuItems`（L6004-6087）：`passpad` 分支（`pushItem('npc_passpad', NPC_MENU_LABELS.passpad)`）；item shop → `NPC_MENU_LABELS.itemShop`；sera shop → `NPC_MENU_LABELS.cashShop`；去掉 `pushItem('npc_close', '取消')`；`return orderNpcMenuItems(items)`。
- `renderNpcPopupMenu`（L6090-6106+）：标题 `const title = npcMenuTitle(def)`（`drawDnfWindowBox(x, y, w, h, title)`）。
- 「取消」项去掉后菜单仍可关闭：点击 NPC 菜单外空白 → `this.popupNpc = null`（`main.ts:2828-2830` 既有逻辑）。
- 未改：`loadHintTexts`、`renderTownGuideBar`、`guide_bar_close`（t110 区段）、`pvfWorker`/`resourceManager`/`errorText`（t110/依赖）、`a12Client` 0:12 解析、`dispatch`/`callbacks`/`protocol-ui/state`。

## 4. 改动文件与最终快照（2027-01-02 07:07–07:16，最终采集 07:16）

| 文件 | 改动 | 大小 / mtime / SHA-256（前 16） |
|---|---|---|
| `web-client/src/hints/chatHint.ts`（新） | 聊天分类/显示名/whisper 描述 | 7,476 B / 07:07:51 / `74456c0fa9a55f39…` |
| `web-client/src/hints/npcMenu.ts`（新） | 菜单文案/标题/顺序 | 3,164 B / 07:07:51 / `3891a999b9502b62…` |
| `web-client/src/hints/worldTooltip.ts`（新） | 多行 tooltip 行构造 + 渲染 | 3,803 B / 07:10:02 / `85c22e3486c016a5…` |
| `web-client/src/pvfPanels.ts` | world tooltip 请求、副本名异步加载、类型扩展 | 103,596 B / 07:13:49 / `163d52053862784f…` |
| `web-client/src/main.ts` | onChat 分类、onMegaphone/onWhisper、NPC 菜单与标题、tooltip world 渲染 | 262,699 B / 07:13:58 / `e7e1ef49face6262…` |
| `web-client/tests/battle/t112HintBatch2.test.ts`（新） | 5 个 node:test（见 §5） | 15,033 B / 07:13:48 / `aff9891310cd6ee3…` |
| `docs/verify/t112-hint-batch2.md`（新） | 本报告 | — |
| `web-client/src/pvfCatalog.ts` | 未改（t110 后 137,461 B / 06:37:36 / `cfcdb261435e9f5c…`） | — |
| `web-client/src/protocol-ui/state.ts` | 未改（23,662 B / 04:36:38 / `c62fac5fbfcc6ebd…`） | — |
| `web-client/src/protocol/dispatch.ts` | 未改（32,877 B / 04:18:46 / `30215a6e9137ca39…`） | — |
| `web-client/src/protocol/callbacks.ts` | 未改（11,394 B / 04:18:19 / `3ee3a53da31d517e…`） | — |
| `web-client/dist/assets/index-BlZU7o4C.js` | **未重建/未覆盖** | 746,584 B / 05:35:11 / `096e5019448f325b…` |

## 5. 测试

新增 `web-client/tests/battle/t112HintBatch2.test.ts`（**5 个 node:test**）：

1. **T112-CHAT-ROUTE**：`0:12` 分类按 chatsystem.etc：actorId 0 / type 0 / 16..30 / 37 → 系统；11..15/38 → 喇叭；1 → 悄悄话；2 → 队伍；6 → 公会；8 → 师徒；3/4/5/7/10/32/33 → 普通；未知 type → 普通并标「未知」；旧错误映射（3/7 当喇叭、6 当系统）不再成立。
2. **T112-CHAT-CALLBACKS**：main.ts 使用 `classifyChatMessage`；注册 `onMegaphone`/`onWhisper`；喇叭写 `box:'horn'` 金色；whisper 走 `describeWhisper` 并按 tab 写 `chat`/失败回执进系统；dispatch 0:65/0:130 既有解码与 callbacks 字段仍在。
3. **T112-WHISPER**：`0:65 {type,error,name,text}` 送达按类型进 tab（1/33 悄悄话、6 公会、8 师徒）；error 1 不在线 / 77 被拉黑 / 其它错误码 → 系统栏；`名字 : 文本` 格式；`resolveChatSender` 自己/他人/未知/系统。
4. **T112-NPC-MENU**：标题 `npcMenuTitle` 优先 `name`；文案常量（物品店/商城/设置二级密码等）；PC `state-11` 顺序（对话/物品店/学习技能/任务/商城/设置二级密码）；同权重保序且不修改入参；源码锚点（`case 'passpad'`、`pushItem('npc_passpad', ...)`、`const title = npcMenuTitle(def)`、`orderNpcMenuItems`、`npc_passpad` 占位提示）；旧「装扮 / 商城」「商店」「取消」已移除。
5. **T112-TOOLTIP**：`formatWorldLevelLine`（`Lv1~Lv2` / `Lv5`）；`buildWorldTooltipLines` 真实 PVF 数据（world 1 → 洛兰/洛兰深处/比尔马克帝国试验场/悲鸣洞穴）并去重；缺数据只留等级行+地区名；pvfPanels 发 `kind:'world'`、加载走 `loadWorldMap`/`loadDungeonDef`；main 支持 world 类型并调 `renderWorldTooltip`；假 renderer/text 验证多行绘制（5 行 + 空行不绘制）。

测试命令与结果（cwd=`web-client`，执行 07:13–07:16）：

| 命令 | 结果 |
|---|---|
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t112HintBatch2.test.ts` | **5/5 pass** |
| `… --test tests/battle/*.test.ts` | **137/137 pass** |
| `… --test tests/physics/*.test.ts` | **47/47 pass** |
| `node --experimental-transform-types --test tests/data-pvf/*.test.ts` | **168/168 pass** |
| `… --test tests/acceptance/*.test.ts` | **41/41 pass** |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/*.test.ts` | **72/72 pass** |
| `node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test tests-protocol-ui/*.test.ts` | **32/32 pass** |
| `node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts` | **11/11 pass** |
| `npm run test:wasm` | ALL WASM GOLDEN PASSED：5 files / 1140 frames / 100% bit-exact |
| `npx tsc --noEmit` | **exit 0** |
| `npm run build -- --outDir "$env:TEMP\t112-dist-check" --emptyOutDir` | **exit 0**（`✓ built in 1.38s`）；tracked dist 未动 |
| `node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs`（cwd=仓库根） | **21/21 pass** |

说明：battle 137 = t110/t111 之后 132 + t112 新增 5；data-pvf 168、protocol 72 含 t110 新增（t111 时 161/65），本任务未动。均全绿。

## 6. 门禁（07:14，cwd=仓库根）

| 门禁 | 结果 |
|---|---|
| `node web-client/scripts/audit/scan-unverified-semantics.mjs --out …/unverified-semantics-report.json --quiet` | **exit 0**；`summary {blockers:0, warnings:0, infos:50, consumedSemantics:107, fallbacks:132, fallbackConsumed:40, codeMagic:919, commentMagic:445, ignoredHits:463}`（与 t111 基线一致） |
| 同上 `--strict --out …/unverified-semantics-strict-report.json --quiet` | **exit 0** |
| `node web-client/scripts/audit/scan-behavior-drift.mjs --out …/behavior-drift-report.json --quiet` | **exit 0**；`{blockers:0, warnings:0, infos:0, models:4}` |
| 同上 `--strict --quiet` | **exit 0** |
| `… scan-unverified-semantics.mjs --demo t49 --quiet` | **exit 2**（期望反例） |
| `… scan-behavior-drift.mjs --demo t48 --quiet` | **exit 2** |
| `… scan-behavior-drift.mjs --demo t80-attack-speed --quiet` | **exit 2** |

无新增 blocker / warning；summary 与 t111 基线逐项一致。

## 7. 遗留 / 待证

1. **0:12 各 type 的 PC 实测未做**（t97 未触发聊天/系统消息）：分类依据是 PVF `etc/chatsystem.etc` 与服务端脚本（只读）；`chatsystem` 第 2 页含 `11`（GM）故归喇叭栏，实际 PC 行为未实测。
2. **聊天栏样式未实测**：喇叭沿用现有 horn 栏金色 `名字 : 文本`；0:130 的 type/channel 未显示（PC 频道标注未证）；whisper 失败回执文案为说明性自造（PVF 无 key）；5 个 tab 文案仍为现有自造中文（t109 HINT-SYS-06/08 未做）。
3. **`设置二级密码` 为入口占位**：全 src 无 passpad/二级密码 UI 或协议 → 点击提示「「设置二级密码」功能尚未开放（占位）」，不伪造协议；PC 实际流程待查。
4. **NPC 菜单「取消」项被去掉**（PC `state-11` 无）：菜单位于点空白处关闭（`main.ts:2828-2830` 既有）；其它 NPC 菜单是否含「取消」属 [待证]；其它 role 项（强化/分解/生产/副职业/公会/恢复虚弱/区域移动）在「任务」之后、「商城」之前，PC 未实测；字体/图标样式未做（沿用现有菜单窗口）。
5. **Town Map tooltip 的数据差异**：PC 截图第 4 项「黑暗玄廊」vs PVF world 1 第 4 个 dungeon 1501「悲鸣洞穴」（`name_490` 属 dungeon 14）；本实现按 PVF worldmap 列表输出，未按截图硬编码。**区域名仍硬编码** `WORLD_AREA_NAMES`（HINT-TIP-02 未做；`WORLD_AREA_NAMES[1]='洛兰'` 与 wdm `[name]`「格兰之森」不同，但与 PC 截图一致）。
6. **tooltip 样式为近似**（黑底白字、行高 15px、无逐像素复刻）；首次悬停时副本名可能尚未异步加载完，只显示前两行，加载后完整显示（缓存后即时）。
7. **未改** t110 区段（`loadHintTexts`、引导条、`.str` API、errorText）、`pvfWorker`/`resourceManager`、`a12Client` 0:12 解析、dispatch/callbacks/protocol-ui state；`state.ts` 的 `whisperLines`/`megaphoneLines` 仍只存不渲染（main 已在 `attachCallbacks` 的 `prev` 中收到回调并渲染）。
8. **未重建 tracked dist**：仍 `dist/assets/index-BlZU7o4C.js`（746,584 B，05:35:11，`096e5019448f325b…`）；临时构建在 `%TEMP%\t112-dist-check`。
