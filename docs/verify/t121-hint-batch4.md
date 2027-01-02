# t121：提示体系第四批（t109 证据）：任务面板 + NPC 任务气泡 + 区域名 PVF 化 + 飘字 kind 解耦 + 系统消息清理 + 通用错误码表 —— 2027-01-02

任务：t121（web-engineer-2，attempt `d27b0066-671f-4448-adf3-0ec349585752`），依据 t109 `docs/audit/prompt-hint-gap-2027-01-02.md`（HINT-QUEST-02 / HINT-QUEST-04 / HINT-TIP-02 / HINT-GAIN-01 / HINT-GAIN-02 / HINT-SYS-01 / HINT-ERR-06 / HINT-ERR-07）、t97 `docs/verify/pc-observed-behavior-2027-01-02.md` §6 实拍（本轮对 `analysis/capture-pc-obs/raw/state-05.png`、`state-29-map-realclick.png` 做裁剪放大逐项核对）与 t110/t112/t116 前三批实现。

**本轮只改 web-client 提示/显示层与其测试**；不改任务状态机/协议层（`a12Client.ts`、`protocol/dispatch.ts`）、`protocol/errorText.ts`（t116 的 18 键保持）、`pvfCatalog.ts`/`pvfWorker.ts`/`resourceManager.ts`、`pvfPanels.ts` 任务判定逻辑、`dungeonEngine.ts` 的怪物朝向（captain 的 t122 `m.facingLeft` 改动保留）、矩阵与 `scripts/acceptance`、Java、`game-files`、PVF；**不重建 tracked dist**（只构建到 `%TEMP%` 后删除）。

---

## 1. t109 条目映射

| t109 条目 | 本轮交付 | 验证 |
|---|---|---|
| **HINT-QUEST-02**（P1）任务面板标题/分区/徽章与 PC 不一致 | 新 `src/hints/questHud.ts`：`questGradeBadge`/`questBadgeFor`（徽章文案按 PC `state-05` 实测**不带方括号**：主线 / 已完成 / 重复 / 普通；可交付 `ready` →「已完成」）/`questPanelWindowTitle`/`questPanelHeaderText`/`questPanelEmptyText`/`questAcceptedSectionText`。`pvfPanels.ts renderQuestPanel` 显示层改：窗口标题「进行中的任务 (Q)」、列表头「进行中的任务 (N)」/「可接受的任务 (N)」、空态「暂无进行中的任务」/「暂无可接受的任务」、条目 = 徽章（带框近似）+ NPC 头像（`NpcDef.bigFace` 18×18）+ 任务名（剩余宽度截断）+ 右端复选框（仅显示）、底部「已接取任务 (N)」区；`formatQuestGradeBadge` 保留导出并委托 `questGradeBadge`。**不改任务逻辑/排序/可交付判定** | `tests/battle/t121HintBatch4.test.ts` 15 项（含 questHud 3 项 + pvfPanels 锚点） |
| **HINT-QUEST-04**（P1）NPC 任务气泡缺失 | `questHud.buildNpcQuestBubble({inProgress, turnIn})`：进行中第一条非空 `conditionMsg` → 其次可交付第一条非空 `conditionMsg` → 否则 `null`（不臆造）；空白折叠单行；`NPC_QUEST_BUBBLE_RANGE = 95`（与既有交互距离一致）；`main.ts renderSingleNpc` 中玩家靠近（≤95）且非对话态时调用 `renderNpcQuestBubble`（深底金边淡金字，≤3 行，位于 NPC 名字/头顶任务图标上方） | 同上（气泡纯逻辑 2 项 + main.ts 锚点） |
| **HINT-TIP-02**（P2）区域名硬编码 | 新 `src/hints/worldAreaNames.ts`：`WORLD_AREA_NAME_TABLE=15`（`WorldMap/WorldMap.chn.str`）、`WORLD_AREA_NAME_KEYS`（worldId→key，真实 wdm `[name] <15::key>` 核对）、`WORLD_AREA_NAMES_FALLBACK`（旧硬编码 11 项原样保留为 fallback）、`resolveWorldAreaName`（PVF → fallback → 占位）、`resolveWorldTooltipAreaLine`（首副本名 → wdm `[name]` → fallback → 占位）。`pvfPanels` 删 `WORLD_AREA_NAMES` 直接索引，新增 `ensureWorldAreaName(worldId)`（t110 `catalog.getPvfStrings(WORLD_AREA_NAME_TABLE, [key])` 异步缓存）+ `peekWorldAreaName`；Town Map 悬停时 `resolveWorldTooltipAreaLine(wm.worldId, dungeonNames, this.peekWorldAreaName(wm.worldId))`，未命中 PVF 回退 fallback 表时 `console.warn` 一次（`worldAreaNameWarned`）。`推荐 Lv.` 格式 t112 已处理（保持） | `tests/data-pvf/t121WorldAreaNames.test.ts` 4 项（真实 `worldmap.chn.str` 13 行夹具、15 个 worldId 键命中、resolution 顺序）+ `t121HintBatch4` 的 `ensureWorldAreaName` 真实方法测试与 pvfPanels 锚点 |
| **HINT-GAIN-01/02**（P1/P2）获得物品/金币借用 crit/isHeal 通道 | `dungeonEngine.ts`：`FloatingDmgKind = 'gold'\|'item'\|'damage'\|'heal'\|'crit'`（导出），`FloatingDmgText.kind?`，纯函数 `floatingDmgStyle(dt)`（gold → 15px 金色（1.0,0.84,0.18）；item → 13px 绿（0.42,1.0,0.62）；heal/crit/damage 同上；**缺省 kind 时与旧 `isElectro → isHeal → crit → 普通` 完全一致** → 伤害/治疗渲染不变）；`onItemPickedUpPacket` 金币推送 `kind:'gold'`、物品 `kind:'item'`（`crit`/`isHeal` 旧字段保留兼容：t103/t62 既有断言不改）；渲染循环改用 `floatingDmgStyle(dt)`。位置/时长不变（金币 `y-24`/950ms、物品 `y-28`/1100ms） | `t121HintBatch4`：`floatingDmgStyle` 全分支 + 真实 `PvfDungeonEngine.onItemPickedUpPacket` 引擎行为（gold/item 文本/kind/位置/时长/兼容字段/治疗旧通道）+ dungeonEngine 源码锚点 |
| **HINT-SYS-01**（P1）系统消息含调试句/自造句 | 新 `src/hints/systemMessages.ts`：`STARTUP_SYSTEM_MESSAGES`（保留「经验值加成」「暂时关闭金币寄售系统。」两条既有启动公告 — 如实标注为 web 自造、PC 未实测）、`unreadMailSystemText`、`goToMapSystemText`、`pvfReadyDiagText`。`main.ts` 启动：删掉 `pushSystemMsg('PVF 引擎就绪：… (OPFS 命中 … 次)')` 调试句 → 仅 `console.info('[t121] ' + pvfReadyDiagText(...))`；启动公告走表循环；未读邮件/已前往走表函数。`onChat`/`onWhisper` 系统栏文本来自服务端报文（未动） | `t121HintBatch4`：systemMessages 纯函数 + main.ts 锚点（无 `pushSystemMsg(…PVF 引擎就绪/OPFS…)`，`console.info` 存在，`经验值加成` 保留在表） |
| **HINT-ERR-06/07**（P1，可选项——本轮已做） main 中其余「（错误码 N）」直出 | 新 `src/hints/genericErrors.ts`：`GENERIC_ERROR_BASE`/`GENERIC_ERROR_CODES`（**码值全部来自服务端脚本只读核对**，见 §2.3）/`genericErrorText(kind, code)`（overrides `kind:code` → `kind` 优先；已知码可读中文无「（错误码 N）」；未知码 `${base}（错误码 N）` 保底；未知 kind → null）/`setGenericErrorOverrides`。`main.ts` 6 类直出改走表：创建角色、学习技能（BUY_SKILL）、任务完成（FINISH_QUEST）、强化、分解、发送邮件；`loadHintTexts` 将同一份合并 overrides 注入（与 `errorText` 相同来源）。t116 `protocol/errorText.ts` 的 18 键不动 | 同上（genericErrors 2 项 + main.ts 锚点） |

---

## 2. 依据（只读核对，未改 Java/game-files/PVF）

### 2.1 t97 `state-05.png` 放大核对（PC 任务面板 / 任务提示）

- 右侧任务窗口标题：**「进行中的任务 (Q)」**——放大图逐像素确认括号内为快捷键提示 **Q**（非数字 0）；t97 §6 文字记录的「进行中的任务 (0)」是 OCR 误读。→ 窗口标题实现为「进行中的任务 (Q)」；t109/任务书要求的「进行中的任务 (N)」计数落在**列表分区头**（`questPanelHeaderText(tab, quests.length)`）。
- 列表条目（4 行实测）：徽章「主线」+ NPC 头像 +「铁匠林纳斯」+ 右侧空复选框；「已完成」+ 头像 +「已完成任务」；「重复」+ 头像 +「铜牌升级」；「重复」+ 头像 +「银牌升级」。徽章**不带方括号**（旧 `[主线]`/`[重复]` 去掉），可交付 `ready` →「已完成」（替代旧 `[完成]` 文本）。条目名实测为红/黄字（按徽章色近似）；右端复选框为空方框（勾选行为未实测 → 仅显示，不新增任务逻辑）。
- 左侧任务详情窗口（放大图）：标题「[普通] 与赛丽亚的初次见面」（grade 徽章 普通 + 任务名）；正文 **「找赛丽亚谈谈。」** = quest.chn.str `conditionMsg`。→ 本轮的 `buildNpcQuestBubble` 取的就是该 `conditionMsg`（PVF 原文）。
- 底部隐约可见「已接取任务」区（被 NPC 对话框遮挡大半，列表内容不可见）→ 实现为底部区名 + 已接取计数（`已接取任务 (N)`），**不新造列表/交互**。
- 窗口底部另有空白行与蓝色高亮区框（PC 任务窗口的其它区块；未完全可见）→ 不实现，列遗留。
- 说明：web 仍保留自己的两个 tab（执行中/任务列表）与左列表+右详情结构（PC 为独立窗口），属既有结构，未重排。

### 2.2 t97 `state-29-map-realclick.png` 放大核对（区域名）

- 悬停 tooltip 实测：`Lv1~Lv2` / **「洛兰」** /「洛兰深处」/「比尔马克帝国试验场」/「悲鸣洞穴」（共 5 行）。
- 「洛兰」= world 1 的**首个副本名**（`Dungeon/Dungeon.chn.str name_120` = 洛兰；`UI/UI.chn.str dungeon_name_zone_00_00` = 洛兰），不是 wdm `[name]`。
- 真实 PVF `worldmap/*.wdm [name] → WorldMap.chn.str（string.lst 表 15）` 核对（15 个 wdm 全查）：

| worldId | wdm | `[name]` 键 | 表 15 值 |
|---|---|---|---|
| 1 | GranFloris1 | name_3805 | 格兰之森 |
| 2 | GranFloris2 | name_3805 | 格兰之森 |
| 3 | SkyCastle | name_18155 | 天空之城 |
| 4 | Behemoth | name_18150 | 天帷巨兽 |
| 5 | UnderFoot | name_18160 | 诺伊佩拉 |
| 6 | Charnak | name_18165 | 万年雪山 |
| 7 | NorthMyre | name_18170 | 诺斯玛尔 |
| 8 | Aganzo | name_18180 | 月光酒馆 |
| 9 | GblGrim | name_18185 | 格兰之森山麓 |
| 10 | AradCartel | name_18185 | 格兰之森山麓 |
| 11 | UnderFoot2 | name_18190 | 暗黑城 |
| 12 | Antberr | name_18160 | 诺伊佩拉 |
| 13 | OuterWorld1 | name_18195 | 异次元裂缝 |
| 14 | GranFloris3 | name_18185 | 格兰之森山麓 |
| 15 | LuftHafen | name_18205 | 海上列车 |
| 100 | Towers | name_18175 | 南部灰地 |

- 结论：wdm `[name]`（如 world 1「格兰之森」= 地图静态地名）与 PC tooltip 第二行（洛兰）不同。→ `resolveWorldTooltipAreaLine` 优先级：**首副本名（PVF `dungeon/*.dgn [name]`，world 1 → 洛兰，与 PC state-29 实测一致）** → wdm `[name]`（表 15）→ 旧 fallback 表 → `地下城区域 #id`。真实数据下 world 1 tooltip 输出与 PC 截图逐行一致（`Lv1~Lv2 / 洛兰 / 洛兰深处 / 比尔马克帝国试验场 / 悲鸣洞穴`）。
- `WORLD_AREA_NAMES` 旧硬编码 11 项原样迁至 `hints/worldAreaNames.ts` 的 `WORLD_AREA_NAMES_FALLBACK`（仅 PVF 未命中时用；如 world 100 fallback「亡者峡谷」vs PVF「南部灰地」——PVF 优先，差异如实记录）；未命中时 `pvfPanels` 对每个 worldId 只 `console.warn` 一次。
- `UI/UI.chn.str`（表 20）已只读核对：`zone_name_00..11`（格兰之森/天空之城/天帷巨兽/堕落之殿/万年雪山/诺伊佩拉/月光酒馆/陌路者要塞/安特贝鲁峡谷/暗黑城/诺斯玛尔/远古地下城）与 `dungeon_name_zone_XX_YY`（洛兰…）；因 worldId↔zone 索引无 PC 实测依据，**不猜映射**，未使用；记录在此供后续校准。`推荐 Lv.` 自造格式 t112 已改为 `Lv{min}~Lv{max}`（保持）。
- 夹具：`tests/data-pvf/fixtures/t121/worldmap-chn-subset.str.txt`（`worldmap/worldmap.chn.str` 全部 13 行原样，GBK→UTF-8，323 B）。

### 2.3 服务端脚本错误码核对（HINT-ERR-06 可选，只读）

- **1:31 BUY_SKILL**（`channel/1_31_BUY_SKILL.js` @desc；`lib/skills.js learn`）：失败 `{0, error}`；`0x12`(18) 等级/前置/上限不满足、`0x15`(21) 参数/技能无效、`0x16`(22) SP 不足。
- **1:36 FINISH_QUEST**（`lib/quests.js completeCore`/`finish`）：`0x13`(19) 未接取/非进行中/已交付，或 `[seeking]` 所需金币、胜点、背包物品不足（`s.reply(… u8(0).u8(r.error || 0x13))`）。
- **强化**（`lib/upgrade.js upgrade`）：17 状态不对（不在城镇）、19 模式不支持（增幅）、4 装备不符、199 已锁定、22 材料不符/不足、23 不可强化部位、13 已达上限/无规则、10 金币不足、7 破碎产物背包满。
- **分解**（`lib/disjoint.js`）：23 不可分解/非装备、17 无效/锁定/不在城镇、4 背包满。
- **邮件**（`lib/mail.js send`）：19 收件人不存在、7 不能寄给自己、23 物品不可邮寄、10 金币不足/邮费不足、17 无效（含写库失败回滚）。
- 创建角色：main.ts 既有 `code === 18 → '该角色名已存在，请换一个名字'` 保留（不经表）；其它码走 `genericErrorText('char-create', code)`（未知 →「创建失败（错误码 N）」）。
- 以上文案均为**说明性中文**（PVF 无统一错误码表，t96 §5.2；PC 实际文案未实测 → 待证）；`genericErrors.ts` 可用 profile `hintErrors`（`kind:code`/`kind`）覆盖（与 `errorText` 同一份合并 overrides 注入）；`protocol/errorText.ts` 的 t116 18 键表不动。

---

## 3. 实现（最终快照行号）

### 3.1 新纯逻辑模块（`web-client/src/hints/`）

- **`questHud.ts`**（6,906 B，LF）：`QuestHudQuest`/`QuestBadge`；`questGradeBadge(grade, rewardType, name)`（L33，无方括号：主线/重复/普通/转职/觉醒/紧急/成就/修炼）；`questBadgeFor(q, ready)`（L50，ready →「已完成」）；`QUEST_PANEL_TEXTS`（L56：windowTitleActive='进行中的任务 (Q)'、windowTitleFilteredPrefix='任务 · '、inProgressHeader='进行中的任务'、acceptableHeader='可接受的任务'、emptyInProgress='暂无进行中的任务'、emptyAcceptable='暂无可接受的任务'、acceptedSection='已接取任务'）；`questPanelWindowTitle`（L69）、`questPanelHeaderText(tab,count)`（L75，`进行中的任务 (N)`/`可接受的任务 (N)`，负数/NaN→0）、`questPanelEmptyText`（L81）、`questAcceptedSectionText`（L86）；`NPC_QUEST_BUBBLE_RANGE=95`（L94）；`QuestBubbleInfo`；`buildNpcQuestBubble`（L117：inProgress 第一条非空 `conditionMsg` → turnIn 第一条 → null；空白折叠单行；不改入参）。
- **`worldAreaNames.ts`**（4,573 B，LF）：`WORLD_AREA_NAME_TABLE=15`（L16）；`WORLD_AREA_NAME_KEYS`（L19，worldId→name_* 见 §2.2 表）；`WORLD_AREA_NAMES_FALLBACK`（L39，旧 11 项原样）；`resolveWorldAreaName(worldId, pvfWorldName?, fallback?)`（L56：trim 非空 PVF 名 → pvf；否则 fallback；否则 `地下城区域 #id`）；`resolveWorldTooltipAreaLine(worldId, dungeonNames, pvfWorldName?, fallback?)`（L74：首非空副本名 → pvf-dungeon；否则 pvf-world/fallback/placeholder）。
- **`systemMessages.ts`**（2,561 B，LF）：`STARTUP_SYSTEM_MESSAGES`（L12：经验值加成 / 暂时关闭金币寄售系统。含色值，注释如实标注 web 自造、PC 未实测）；`unreadMailSystemText(count)`（L18）；`goToMapSystemText(mapName)`（L24）；`pvfReadyDiagText(entryCount, cacheHits)`（L29，仅 console.info）。
- **`genericErrors.ts`**（5,214 B，LF）：`GENERIC_ERROR_BASE`（L16：char-create/learn-skill/quest-finish/upgrade/disjoint/mail-send）；`GENERIC_ERROR_CODES`（L26：learn-skill 18/21/22、quest-finish 19、upgrade 17/19/4/199/22/23/13/10/7、disjoint 23/17/4、mail-send 19/7/23/10/17）；`setGenericErrorOverrides`（L58）；`genericErrorText(kind, code)`（L77：overrides → 已知码 → `${base}（错误码 N）` → 未知 kind null）。

### 3.2 `web-client/src/pvfPanels.ts`

- 导入：questHud（L38-45）、worldAreaNames（L47-52）；删除旧 `WORLD_AREA_NAMES` 模块级硬编码（改为 `WORLD_AREA_NAMES_FALLBACK` 仅在 hints 模块）；`formatQuestGradeBadge`（L226）委托 `questGradeBadge`（L229）。
- 区域名缓存字段：`worldAreaNames`/`worldAreaNamesLoading`/`worldAreaNameWarned`（L300-302）；`ensureWorldAreaName(worldId)`（L462；未知 worldId 缓存 null 不发请求；`this.catalog.getPvfStrings(WORLD_AREA_NAME_TABLE, [key])`（L472），命中 trim 缓存，未命中/异常缓存 null）；`peekWorldAreaName(worldId)`（L484）。
- Town Map 悬停（`renderTownMap`）：`this.ensureWorldAreaName(wm.worldId)`（L1183）；`const area = resolveWorldTooltipAreaLine(wm.worldId, dungeonNames, this.peekWorldAreaName(wm.worldId))`（L1186）；`const wName = area.name`；`fallback`/`placeholder` 且 PVF 与 dungeon 名均已加载完成时 `console.warn` 一次并 `worldAreaNameWarned.add(wm.worldId)`（L1194）；仍调用 `buildWorldTooltipLines(wm.minLv, wm.maxLv, wName, dungeonNames)`（t112 测试锚点保留）。
- `renderQuestPanel`（L1485）显示层：标题 `questPanelWindowTitle(npcFilterDef ? npcFilterDef.fieldName : null)`（L1490，未过滤 →「进行中的任务 (Q)」，NPC 过滤保留「任务 · NPC」）；列表头 `questPanelHeaderText(this.questTab, quests.length)`（L1558）；空态 `questPanelEmptyText(this.questTab)`（L1572）；条目徽章 `questBadgeFor(q, !!prog?.ready)`（L1591）+ 带框徽章绘制（tagW L1592）+ NPC 头像（`if (npcDef?.bigFace)` L1606；`drawFrame(npcDef.bigFace.img, npcDef.bigFace.frame, nameX, ry + 2, false, 18, 18)` L1607，无头像则不留空位）+ 任务名按剩余宽度截断（L1616）+ 右端复选框 `drawRect/drawOutline(lx + 190, ry + 5, 13, 13, …)`（L1619，仅显示）；底部「已接取任务 (N)」`questAcceptedSectionText(ctx.activeQuestSlots.size)`（L1628）。原 `>>` bullet 与 `[完成]` 文本已移除；任务排序/可交付/筛选/按钮（接受/放弃/完成/quest:pick）逻辑未改。
- 未动：`getNpcQuestStatus`（含 R17-L6 的 `peekQuest` 行为）、`evaluateQuestProgress`、其它面板。

### 3.3 `web-client/src/dungeonEngine.ts`（飘字 kind 小改 + 保留 captain t122 facing）

- `export type FloatingDmgKind = 'gold' | 'item' | 'damage' | 'heal' | 'crit'`（L804）；`FloatingDmgText.kind?: FloatingDmgKind`（L814）；`export function floatingDmgStyle(dt)`（L823）：kind 分支（gold 15px 1.0/0.84/0.18；item 13px 0.42/1.0/0.62；heal 同 item 色 13px；crit 15px 金；damage 13px 0.98/0.95/0.78），缺省 kind 回退旧规则 `isElectro → isHeal → crit → 普通`（与旧渲染逐值一致）。
- `onItemPickedUpPacket`（L1658）：金币推送 `crit: true` 并 `kind: 'gold'`（L1680），文本 `+N 金币`、lifeMs 950、位置 `d.y-24` 不变；物品推送 `crit:false, isHeal:true, kind:'item'`（L1692），文本 `获得 [name]`、lifeMs 1100、位置 `d.y-28` 不变（旧 `crit`/`isHeal` 字段保留仅为兼容旧测试/读码，样式由 kind 决定）。
- 渲染循环（L6125）：`const st = floatingDmgStyle(dt)` → `size: st.size, r: st.r, g: st.g, b: st.b`；旧内联三色仅保留在 `floatingDmgStyle` 缺省分支 1 处。
- **captain 的 t122 改动保留**：`renderMonster` 的 `drawAniAt(r, aniPath, sx, drawY, animClock, m.facingLeft, 0, 0, alpha)`（L6226）未动；t88/t101 通过。
- 未动其它 `dmgTexts.push`（暴击/感电/受击/治疗 `pushHealFloatText` 等，均不带 kind → 旧规则）。

### 3.4 `web-client/src/main.ts`

- 导入：questHud（L137）、systemMessages（L139）、genericErrors（L141）。
- 启动块：`for (const m of STARTUP_SYSTEM_MESSAGES) this.pushSystemMsg(m.text, m.r, m.g, m.b)`（L692）；`console.info(\`[t121] ${pvfReadyDiagText(this.res.pvfEntryCount, this.res.stats.cacheHits)}\`)`（L693）——原 `pushSystemMsg('经验值加成')`/`pushSystemMsg('暂时关闭金币寄售系统。', …)`/`pushSystemMsg('PVF 引擎就绪：…(OPFS 命中 … 次)')` 三行已删除（前两条改由表输出，第三条仅诊断日志）。
- `loadHintTexts`：`setGenericErrorOverrides(overrides)`（L721，与 `setHintRuntime` 同一份合并 overrides）。
- 未读邮件：`this.pushSystemMsg(unreadMailSystemText(cnt), 0.55, 0.92, 1.0)`（L1676）；城镇传送：`this.pushSystemMsg(goToMapSystemText(dstMap.mapName))`（L2091）。`onChat` 系统栏/`onWhisper` 回执文本来自服务端报文（未改）。
- 剩余直出改表：创建角色 `genericErrorText('char-create', code)`（L1033，18 专门提示保留）；学习技能（L1386）；任务完成（L1455）；强化（L1567）；分解（L1590）；发送邮件（L1666）。均 `?? \`…（错误码 …）\`` 保底。
- NPC 任务气泡：`renderSingleNpc` 末尾 `if (!this.dialogNpc && Math.hypot(npc.x - this.selfX, npc.y - this.selfY) <= NPC_QUEST_BUBBLE_RANGE) {`（L4535）→ `const bubble = buildNpcQuestBubble({ inProgress: qStatus.inProgress, turnIn: qStatus.turnIn })`（L4536）→ `if (bubble) this.renderNpcQuestBubble(sx, labelY, bubble.text)`（L4537）；`renderNpcQuestBubble(sx, labelY, text)`（L4545）：`wrapLines(text, 180, 11, false).slice(0, 3)`、深底 + 金边 + 淡金字、位置 `labelY - 46 - bh - 6`（头顶任务图标上方）、x 夹在 [4, 640-bw-4]。`qStatus` 为 renderSingleNpc 内既有 `getNpcQuestStatus` 结果（不新增任务逻辑）。

### 3.5 测试与夹具

- 新 `tests/battle/t121HintBatch4.test.ts`（15 项）：questHud（徽章无方括号 + ready→已完成；窗口标题/计数/空态/已接取区；pvfPanels 源码锚点）；buildNpcQuestBubble（真实 1016 conditionMsg「找赛丽亚谈谈。」、inProgress 优先、空跳过、turnIn 回退、null、空白折叠为单行、不改入参）；main.ts 气泡锚点；systemMessages 表（无 PVF 引擎就绪/OPFS 命中、经验值加成保留、unreadMail/goToMap/pvfReadyDiag 格式）与 main 锚点（`console.info`、无 `pushSystemMsg(…PVF 引擎就绪)`、表循环、未读/前往走表）；floatingDmgStyle 全分支 + 缺省与旧一致；真实 `PvfDungeonEngine.onItemPickedUpPacket`（金币 gold/+500 金币/950ms/y-24，物品 item/获得 [测试物品]/1100ms/y-28，兼容字段 crit/isHeal 保留，pushHealFloatText 仍走旧通道）；dungeonEngine 锚点（旧内联三色只在 floatingDmgStyle 内 1 处）；genericErrors（已知码无后缀、未知码保底带错误码、未知 kind null、overrides kind:code 优先/kind 回退/空串不生效/可重置）；main.ts genericErrorText 6 类锚点；`PvfPanelsManager.ensureWorldAreaName` 真实方法（`Object.create(prototype)` + fake catalog：表 15 `getPvfStrings` 一次、命中 trim 缓存、未命中/未知 worldId 缓存 null 不请求、进行中不重复）。
- 新 `tests/data-pvf/t121WorldAreaNames.test.ts`（4 项）：真实 `worldmap-chn-subset.str.txt`（13 行；15 个键命中并逐值断言 world 1..15/100 的 PVF 名）；`resolveWorldAreaName` 优先级；`resolveWorldTooltipAreaLine` 优先级（首副本名「洛兰」→ 格兰之森 → fallback → 占位）；与 t112 `buildWorldTooltipLines` 真实数据兼容（`Lv1~Lv2 / 洛兰 / …`）。
- 夹具：`tests/data-pvf/fixtures/t121/worldmap-chn-subset.str.txt`（323 B）；`tests/data-pvf/fixtures/README.md` 追加 t121 段。
- 既有测试未改：t88/t101（captain facing）、t103（拾取动作/金币飘字只断言文本）、t62（`filter(t => t.isHeal)` 的 isHeal 字段保留）、t112HintBatch2（`buildWorldTooltipLines(wm.minLv, wm.maxLv, wName, dungeonNames)` 调用文本保留；`推荐 Lv.` 不存在）、t110HintBatch1 / t116NpcDialog / t98-feedback-wiring 等均通过。

---

## 4. 改动文件（最终快照）

**源码（web-client）**
- 新：`src/hints/questHud.ts`、`src/hints/worldAreaNames.ts`、`src/hints/systemMessages.ts`、`src/hints/genericErrors.ts`
- 改：`src/pvfPanels.ts`、`src/main.ts`、`src/dungeonEngine.ts`（飘字 kind 小改；保留 captain t122 facing L6226）

**测试（web-client）**
- 新：`tests/battle/t121HintBatch4.test.ts`（15 项）、`tests/data-pvf/t121WorldAreaNames.test.ts`（4 项）
- 夹具：`tests/data-pvf/fixtures/t121/worldmap-chn-subset.str.txt`；`tests/data-pvf/fixtures/README.md`（追加 t121 段）

**证据（docs/verify）**
- `docs/verify/t121-gate.json`、`docs/verify/t121-behavior-drift.json`、本报告 `docs/verify/t121-hint-batch4.md`

**未改**：`a12Client.ts`、协议层、`protocol/errorText.ts`、`protocol-ui/*`、`pvfCatalog.ts`/`pvfWorker.ts`/`resourceManager.ts`、`dungeonEngine.ts` 的 `renderMonster`（t122 facing 保留）、`tests/acceptance/*`、`tests-protocol*`、`tests/physics/*`、`docs/test/acceptance-matrix.md`、`scripts/acceptance/*`、Java、`game-files`、PVF、tracked `dist/`、`tests/baseline/*`。`main.ts` 中 t111/t112/t116 及 captain 的并行改动保留。`main.ts` 另有 `showToast('暂时关闭金币寄售系统。', 130)`（L3353 附近，金币寄售 UI 点击提示，不在 `pushSystemMsg` 范围）未动 —— 同属自造、待证。

---

## 5. 测试

| 命令（cwd=`web-client`） | 结果 |
|---|---|
| `npx tsc --noEmit` | **exit 0** |
| `npx tsc -p tests/data-pvf/tsconfig.json --noEmit` | **exit 0** |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t121HintBatch4.test.ts` | **15/15 pass** |
| `node --test tests/data-pvf/t121WorldAreaNames.test.ts` | **4/4 pass** |
| `node --test tests/data-pvf/*.test.ts` | **183/183 pass**（+4） |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/*.test.ts` | **72/72 pass** |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | **169/169 pass**（+15） |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts` | **52/52 pass** |
| `node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts` | **41/41 pass** |
| `node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test tests-protocol-ui/*.test.ts` | **32/32 pass** |
| `node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts` | **11/11 pass** |
| `node --test tests/baseline/*.test.mjs` | **13/14 pass**；1 fail = `dist 与当前 src 重建产物等价`（**预期**：本轮按任务要求不重建 tracked dist；临时构建入口为 `index-DVfWDr5X.js` 773,746 B，tracked dist 仍 `index-CxSgU7TF.js` 767,644 B / 08:38:39。captain 统一重建 dist 后该项应恢复通过） |
| 相关 battle 回归（t88/t101/t103/t112HintBatch2/t62-p0/t110HintBatch1/t116NpcDialog/t98-feedback-wiring） | **64/64 pass**（含 captain t122 facing 改动） |
| `npm run build -- --outDir %TEMP%\t121-dist-out --emptyOutDir` | **exit 0**（`✓ built in 1.34s`；`index-DVfWDr5X.js` 773,746 B、`index-CoKsg9pB.css` 5,040 B、`pvfWorker-198r-1f8.js` 88,440 B；临时目录已删除；`dist/index.html` 保持 08:38:39 未变） |

基线（t116 完成时）：data-pvf 179、battle 154、physics 52、protocol 72、acceptance 41、protocol-ui 32、integration 11 → 本轮 data-pvf +4、battle +15，其余不变；除 baseline dist-consistency（预期，未重建 dist）外全绿。

---

## 6. 门禁（2027-01-02 09:35 重跑，cwd=仓库根）

| 门禁 | 结果 |
|---|---|
| `node web-client/scripts/audit/scan-unverified-semantics.mjs --out %TEMP%\t121-gate.json --quiet` | **exit 0**；`summary {blockers:0, warnings:0, infos:50, consumedSemantics:107, fallbacks:132, fallbackConsumed:40, codeMagic:921, commentMagic:447, ignoredHits:471}` |
| 同上 `--strict --out %TEMP%\t121-gate-strict.json --quiet` | **exit 0** |
| `node web-client/scripts/audit/scan-behavior-drift.mjs --out %TEMP%\t121-drift.json --quiet` | **exit 0**；`{blockers:0, warnings:0, infos:0, models:4}` |
| 同上 `--strict --quiet` | **exit 0** |
| `scan-behavior-drift.mjs --demo t48 --quiet` | **exit 2**（期望反例） |

- 无新增 blocker / warning；`infos=50` 同前；`codeMagic 919→921`、`commentMagic 446→447`、`ignoredHits 463→471`（本轮新增表/注释命中，如实记录）；`fallbacks` 等其余同前。
- `coverage {discovered:74, scanned:14, missing:60}`（t116 时 70/14/56 → 本轮新增 4 个 hints 纯模块 `questHud.ts`/`worldAreaNames.ts`/`systemMessages.ts`/`genericErrors.ts` 进入 `missing`，如实记；由本轮 19 项新测试 + 源码锚点覆盖；未改扫描清单）。
- 归档证据：`docs/verify/t121-gate.json`（690,688 B）、`docs/verify/t121-behavior-drift.json`（3,181,876 B）。

---

## 7. 遗留 / 待证

1. **任务面板（HINT-QUEST-02）**：① PC `state-05` 的窗口标题放大确认是「进行中的任务 (Q)」（Q=快捷键），非计数；t109/任务书的「进行中的任务 (N)」计数落在 web 列表分区头（`进行中的任务 (N)`）；未在窗口标题重复计数。② 「已完成」徽章判据 = 可交付 `ready`（`evaluateQuestProgress`）；PC 截图第 2 行条目名恰为「已完成任务」，该徽章是否也含其它语义（如已交付）未实测。③ 徽章底图（PC 金框/斜结图标）未复刻，用深底细框 + 文字近似；NPC 头像用 `NpcDef.bigFace` 整图缩放到 18×18（PC 为 NPC 圆形小头像，可能另有专门小头像资源），缺 `bigFace` 则不留空位。④ 右端复选框仅绘制空方框（PC 勾选行为/用途未实测），点击仍走整行 `quest:pick`。⑤ 「已接取任务 (N)」只显示区名 + 已接取计数；PC 截图底部该区被 NPC 对话框遮挡，完整内容/交互未实测，未新造列表。⑥ 空态文案「暂无进行中的任务」/「暂无可接受的任务」与可接受分区「可接受的任务 (N)」为最小自定（PC 未实测）；NPC 过滤时窗口标题保留「任务 · NPC」。⑦ web 仍保留两个 tab（执行中/任务列表）与左右分栏结构，未重排成 PC 的任务追踪窗 + 任务详情窗。
2. **NPC 任务气泡（HINT-QUEST-04）**：PC `state-05` 实测的「找赛丽亚谈谈。」其实出现在**左侧任务详情窗**（标题「[普通] 与赛丽亚的初次见面」+ 正文），不是 NPC 头顶气泡；本实现按任务要求做**靠近 NPC（≤95，交互距离）时 NPC 头顶气泡**（`renderNpcQuestBubble`，深底金边、≤3 行），位置/样式/触发时机均为最小近似、**PC 未实测**（待证）。气泡文本：进行中任务第一条非空 `conditionMsg` 优先 → 可交付 `turnIn` 第一条非空 `conditionMsg` → null；多任务不拼接；`dialogNpc` 打开时不画气泡（对话框本身已显示任务对话，t116）；无任务/`conditionMsg` 为空不显示（不臆造）。t109 记 `condition_message_8180` =「找赛丽亚谈谈。」（t97 截图），t116 已核实任务 1016 的 `condition_message_11100` 同为「找赛丽亚谈谈。」——两者均为 PVF 原文，本实现用任务的 `PvfQuestDef.conditionMsg`。
3. **区域名（HINT-TIP-02）**：① PVF 主来源 = `worldmap/*.wdm [name]` → `WorldMap.chn.str` 表 15（worldId→key 表见 §2.2），另用「首副本名」（`dungeon/*.dgn [name]`）满足 PC `state-29` 实测 tooltip 第二行「洛兰」；`wdm [name]` world 1 =「格兰之森」= PC 地图静态地名（两者不同，均已核对）。② PVF 值与旧 fallback 表的差异：world 100 PVF「南部灰地」vs 旧「亡者峡谷」；world 9/10/14 PVF「格兰之森山麓」vs 旧「根特外围 / 安特贝鲁峡谷」「根特皇宫 / 海上列车」「月光酒馆 / 堕落之殿」；world 12 PVF「诺伊佩拉」等 —— 除 world 1 外 PC tooltip 未实测，按 PVF 数据输出并标注待证；fallback 表仅在 PVF 未命中时使用（warnOnce）。③ `UI.chn.str` 表 20 的 `zone_name_00..11` / `dungeon_name_zone_XX_YY` 已核对但未使用（worldId↔zone 无 PC 实测依据，不猜）。④ `Lv1~Lv2` 等级行 t112 已处理；`推荐 Lv.` 已无。⑤ `pvfPanels` 的 `resolveWorldTooltipAreaLine` 使用 `ensureWorldTooltipDungeonNames` 异步结果（首次悬停可能尚未加载完 → 先显示 wdm `[name]` 或 fallback，加载完成后显示首副本名；`console.warn` 仅在加载完成后仍 fallback 时触发一次）。
4. **飘字 kind（HINT-GAIN-01/02）**：① `gold`/`item` 颜色沿用旧 crit 金 / isHeal 绿与旧字号（15px/13px），仅语义解耦；未新增图标/位置/时长（PC 未触发掉落，t97 未实测 → 待证）；文本仍为 `+N 金币`、`获得 [name]`（自造/PVF 无表，t96 §5.1）。② 旧字段 `crit`/`isHeal` 在金币/物品推送中保留（值不变，t62/t103 等既有测试/读码兼容），渲染以 `kind` 为准；其它 `dmgTexts.push`（暴击伤害、感电、受击、治疗 `pushHealFloatText`）不设 kind → 旧规则（渲染逐值不变）。③ 金币 `toLocaleString()` 结果依运行环境 locale（Node 测试未断言千分位文本，引擎行为用 500 验证）。
5. **系统消息（HINT-SYS-01）**：① 调试句已从玩家系统栏删除（改 `console.info('[t121] …')`）；② 「经验值加成」「暂时关闭金币寄售系统。」迁入 `hints/systemMessages.ts` 的 `STARTUP_SYSTEM_MESSAGES` 表（**未迁 JSON profile**——TS 常量表，如实标注为 web 自造、PC 未实测；后续可再迁 `lineA`/profile）；③ 「您有 N 封未读新邮件」「已前往 [map]」走表函数（自造、待证，保留必要显示）；④ `onChat` 分类为系统栏 / `onWhisper` 失败回执文本来自服务端报文（非自造，未动）；⑤ `main.ts` 另有 `showToast('暂时关闭金币寄售系统。', 130)`（金币寄售点击提示，不在 pushSystemMsg 范围）未动；⑥ t109 的 SYS-02（PVF 系统消息文本）/SYS-06/07/08/09/10 未在本轮范围。
6. **通用错误码表（HINT-ERR-06/07 可选，已做）**：① 6 类 kind 的已知码映射均来自服务端脚本只读核对（§2.3），文案为说明性中文（PC 未实测）；仍保留 `?? \`…（错误码 N）\`` 不可达/未知码保底；② 未迁移 `protocol/errorText.ts`（t116 18 键默认表/overrides 原样），新建 `hints/genericErrors.ts` 用同一份 profile 合并 overrides（`setGenericErrorOverrides`），但未把新 kind 键写入 `ch12.lineA.json`（当前仅 `kind` 级外的键不存在 → 走内置表/未知码保底；后续可把 `upgrade:10` 等键补入 profile `hintErrors` 覆盖）；③ `main.ts` 中 `购买失败/出售失败/生产失败/进入地下城失败` 的 `errorText` 函数本身已处理已知码，fallback 分支未改；`protocol-ui` 的 `errorText(code)` 另一套未统一（t109 HINT-ERR-06 的完整目标未全做，剩余列遗留）；④ 创建角色 18 的专门提示保留在 main；⑤ 未收录于 `GENERIC_ERROR_BASE` 的未知 kind 返回 null（调用方保留旧行为）。
7. **与 captain t122 同步**：`dungeonEngine.ts` 的 `renderMonster`（L6226）保持 captain 的 `m.facingLeft` 修正；本轮改动仅飘字相关（L804-855 区域、L1680/L1692、L6125）；t88/t101 回归 12/12（含在 64/64 相关回归内）通过。
8. **dist / 矩阵 / 其它**：① **tracked dist 未重建**：仍为 captain 08:38:39 重建的 `index-CxSgU7TF.js` 767,644 B（`dist/index.html` 08:38:39 未变）；本轮临时构建产物为 `%TEMP%\t121-dist-out\assets\index-DVfWDr5X.js` 773,746 B（已删），故 `tests/baseline` 的「dist 与当前 src 重建产物等价」1 项失败为预期，待 captain 统一重建 tracked dist 后恢复（并需重跑 baseline）。② 未改矩阵/`scripts/acceptance`/`tests/acceptance`/Java/`game-files`/PVF。③ 新 4 个 hints 模块进入门禁 `coverage.missing`（如实记）。

---

## 8. 复审记录

（待 reviewer 复审后追加。）
