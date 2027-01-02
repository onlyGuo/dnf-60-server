# 提示体系专项审计：当前 web 提示/文案/引导/NPC 对话 vs PC A12（t109）

> 任务：t109（web-auditor，attempt `e439e0d5-d986-413e-8db1-a07bd9452809`）。用户 2027-01-02 03:43 反馈「⑥各种提示也缺失」。
> 口径：以 2027-01-02 06:17 前后读到的字节为准；审计期间并行任务仍在改源码（`main.ts` 06:15、`pvfCatalog.ts` 06:14 各改过一次；`main.ts` 6236 行），**行号以本快照为准，复读时漂移则用「函数名/关键字」定位**。
> 范围：只读 `web-client/src`、`docs/reverse/pickup-portal-hint-assets.md`（t96）、`docs/verify/pc-observed-behavior-2027-01-02.md`（t97）、`docs/audit/full-parity-gap-2027-01-02.md`（t92）、`docs/verify/t98-feedback-wiring.md`（t98）、`analysis/capture-pc-obs/raw/*` 截图、`game-files/ch12/Script.pvf`（用 `web-client/tools/pvf_reader.py` 只读）、`src/main/resources/scripts-ch12/**`（只读）。**写范围仅 `docs/audit/**`**；未改产品源码/测试/dist/资源。
> 证据等级：`[PVF]`=直接读到 PVF 原文或数据；`[脚本]`=服务端脚本明文；`[t97 截图]`=原版 PC 客户端实测截图（`analysis/capture-pc-obs/raw/state-*.png`）；`[读码]`=当前 TS 读码；`待证`=无 PC 实测/文案依据（不得写成已证实）。

## 0. 快照与读法

| 文件 | sha256 前16 | 字节 | mtime | 备注 |
|---|---|---|---|---|
| `web-client/src/main.ts` | `7320F062828922BF` | 251,636 | 01-02 06:15 | 6,236 行；审计期间最新 |
| `web-client/src/dungeonEngine.ts` | `E855B2732AFBB4A4` | 305,103 | 01-02 05:14 | 6,669 行 |
| `web-client/src/pvfCatalog.ts` | `8D81E63C6141E612` | 136,390 | 01-02 06:14 | `getNpc` 1057、`parseNpc` 1069、`loadQuest` 2457 |
| `web-client/src/pvfPanels.ts` | `B398519C0CF31B2D` | 101,054 | 01-01 08:22 | 2,533 行 |
| `web-client/src/pvfTooltip.ts` | `4857DBFFEE09C5AF` | 67,735 | 12-30 21:29 | 物品 tooltip 引擎 |
| `web-client/src/pvfWorker.ts` | `7580173C6E29C623` | 44,328 | 01-01 05:03 | `.str` 预载/解析/链接 |
| `web-client/src/resourceManager.ts` | `6E22E811513B89A5` | 10,744 | 01-01 08:21 | worker 调用封装 |
| `web-client/src/protocol/errorText.ts` | `7C8F9963C7F70BE0` | 6,208 | 01-02 04:27 | t98 失败文案 |
| `web-client/src/protocol-ui/state.ts` | `C62FAC5FBFCC6EBD` | 23,662 | 01-01 04:36 | 回调 wrap |
| `web-client/src/protocol/dispatch.ts` | `30215A6E9137CA39` | 32,877 | 01-01 04:18 | 0:65/0:130 分发 |
| `web-client/src/a12Client.ts` | `D42312EF9D10A51F` | 58,241 | 01-01 08:10 | 0:12/1:46/1:48/1:47 解析 |
| `docs/reverse/pickup-portal-hint-assets.md`（t96） | `2E45211165A7F36A` | 42,604 | 01-02 04:13 | §5 提示资源 |
| `docs/verify/pc-observed-behavior-2027-01-02.md`（t97） | `6B505F6845927FEB` | 23,630 | 01-02 04:32 | §6 实测 |

PC 截图（均在 `analysis/capture-pc-obs/raw/`，已逐张打开核对）：`state-04.png`/`state-21.png`（底部引导条）、`state-05.png`（任务态 NPC 对话 + 任务面板）、`state-12-dialog2.png`（默认 NPC 对话 + 好感度）、`state-08-esc.png`（ESC 菜单）、`state-11-dialog.png`（NPC 右键菜单）、`state-15-quest.png`（商店 + 装备栏(I)）、`state-29-map-realclick.png`（Town Map 悬停 tooltip）、`state-23-nkey.png`（世界地图标记）。

---

## 1. 结论摘要（先看）

1. **用户「提示缺失」的三个读码已证实根因**：
   - `showToast` 只有**单槽**（`main.ts:762-765` 一个 `statusToast`/`statusToastTimer`，后到覆盖前到），79 处调用全是自造中文，绘制固定在顶部 `(tx,52..76)`、12px 金色单行（`:3693-3700`）；无队列、无图标、无淡入淡出。
   - `pushSystemMsg` 全码仅 **6 处调用**（`:596,597,598,1500,1711,1898`），其中 3 处是启动硬编码（含调试句「PVF 引擎就绪：…」）与「已前往 [mapName]」；系统栏只显示最近 4 行。
   - **0:12 的 type 分类映射错误**（`main.ts:1703-1717`：type 3/7 → 喇叭、type 6 → 系统），而 `etc/chatsystem.etc` 定义 3=AREA 区域、7=BUDDY 好友、6=GUILD 公会；**真正的喇叭走 0:130 MEGAPHONE**（`social.js:337-338`）→ `onMegaphone` 已分发到 `protocol-ui` 但只存 `megaphoneLines`（`state.ts:473-476`）**从未渲染**、`main.ts` 也没注册；**私聊 0:65 `onWhisper` 同样只存不渲染**（`state.ts:469-471`）。喇叭/私聊/公会/好友消息在 web 实际不可见或进错栏。
2. **PVF 里就有提示文本，web 没读**：`etc/etc.chn.str` 的 `tutorial_text_6` = 「请点击赛丽亚完成任务， 并接受奖励。」——正是 t97 截图的底部引导条文本；`etc/tutorialtip.etc` 有 25 条图文提示（`[no]/[priority A..C]/[level]/[title]<4::…>/[content]/[image]`）。web 全 src 无任何 `tutorial_text`/`tutorialtip`/`guide_text` 读取。
3. **没有按 key 读 `.str` 的主线程 API**：`pvfWorker` 已预载 `etc` 等表并有 `resolveString` op（`:1165-1168`），但 `resourceManager.ts` 没有封装（grep 0），`pvfCatalog` 也没有 `getString`；所以即使数据在内存里，主线程也取不到 `game_server_msg_133` / `tutorial_text_6`。**这是第一批必须先补的基础**。
4. **NPC 对话文本来自 PVF，不是自造**（澄清 t92 UI-05 的模糊处）：`npc/seria.npc` 的 `[name]/[field name]/[quest speech]/[dialog]` 全用 `<8::key>` 引用，`getNpc`（`pvfCatalog.ts:1057`）的 `readPvfText(np, true)` 会把 `<8::key>` 解成 `npc.chn.str` 中文；解析出 5 条 dialog，首条「您好！ 我叫赛丽亚。 我来这里， 是为了帮助那些有困难的冒险家。…」与 PC `state-12-dialog2.png` 一致。真正缺的是：**任务态对话**（PC `state-05.png` 显示 `quest.chn.str solve_message_11105`「要不是你，我早就被哥布林……请你收下。」）、**「好感度：」行**、**任务名标题**、**5 行截断**（`main.ts:6034 Math.min(5,…)`）与自造 `Space继续`/fallback（`:6041/:6031`）。
5. **失败回包 t98 已接（1:46/1:48/1:50）但文案自造+错误码直出**（`errorText.ts:42-64`）；PVF 无统一 ErrorCode→文本表（t96 §5.2）。`game_server_msg_133` 原文实为「**活动相关，后续确认))物品栏空间不足！\n参加准时活动时，请预留足够的空间以避免损失！**」——带前缀与活动说明，**不能整条直显**，要用需清洗或 profile 覆盖，且「它就是 PC 1:46 背包满文案」尚**待证**。
6. **矩阵外新增/已变**：NPC 右键菜单缺「设置二级密码」——PVF `npc/seria.npc` `[role]` 已有 `[passpad] 0`，web `parseNpc` 收进 `roles`，但 `buildNpcMenuItems` 的 switch 没有 `passpad` 分支；Town Map 悬停 tooltip 是单行 pill「洛兰 (推荐 Lv.1~2)」（`pvfPanels.ts:1108-1115`，`WORLD_AREA_NAMES` 硬编码 `:142-154`），而 PC `state-29` 是**黑底白字多行**「Lv1~Lv2 / 洛兰 / 洛兰深处 / 比尔马克帝国试验场 / 黑暗玄廊」。

---

## 2. PVF 提示/文案资源盘点（数据依据，本轮直接读 PVF 复核）

| 资源 | 位置 / 统计 | 样例 / 用途 |
|---|---|---|
| `etc/etc.chn.str` | 本轮按 `key>value` 去重解析 **1,772 key**（t96 probe 计 1,737 条，口径差异未深究）；2,172 行 | 承载绝大部分客户端本地提示文本 |
| `game_server_msg_*` | 153 条 | 例：`game_server_msg_133`「活动相关，后续确认))物品栏空间不足！\n参加准时活动时，请预留足够的空间以避免损失！」（**带前缀/活动说明**）；`game_server_msg_01`「竞选参与奖」 |
| `chn_game_server_msg_*` | 83 条 | 达标/转职等祝贺广播类（服务端脚本 `rg` 0 命中，客户端本地资源） |
| `event_msg_*` | 64 条 | 活动文案 |
| `guide_text_*` / `guide_title_*` | 103 / 61 条 | 成长/等级引导；`guide_text_0`「1. 按方向键…按〈C〉键…按〈X〉键…\n2. 连续按两次〈←〉键或〈→〉键， 可以使角色前冲(奔跑)。」 |
| `tutorial_text_*` | **15 条**（0..14） | `tutorial_text_6`「请点击赛丽亚完成任务， 并接受奖励。」= PC 底部条；`_0` 清房、`_1` 双击奔跑、`_2` 前冲攻击、`_7`「请与林纳斯对话。」、`_10`「请前去拜访林纳斯， 学习技能。」 |
| `tutorialtip_*` | `contents_*` 50 / `title_*` 25 | 与 `etc/tutorialtip.etc` 25 条 `[no]` 配对（`[title] <4::tutorialtip_title_N>`、`[content] <4::tutorialtip_contents_N>`） |
| `tutorial_say_*` | 52 条 | `tutorial_say_0`「……救……命……」、`_1`「我在这里！ 我被哥布林包围了！」（教程副本对白） |
| `tutorialinfo_*` / `tutorialBook_*` / `tutorial_pvptext_*` | 60 / 46 / 35 条 | 教程提示/帮助书/PVP 教学 |
| `pvp_tip*` | 12 条 | `etc/pvptip.etc` 的 `<4::pvp_tip1..12>` |
| `dialog_Seria*` | 20 条 | 赛丽亚教学对话（`etc.chn.str`，非 npc 表） |
| `etc/tutorialtip.etc` | 4,304 B；25 条 `[no]`、`[priority]` A/B/C、`[level]` 1、`[image]` `Sprite/Interface/TutorialTip/bNN.img` | 图文提示（`tutorialtip_title_N`/`contents_N`） |
| `etc/chatsystem.etc` | `[mode path]` DoubleChat1..3.ui；消息类型 0..13 枚举注释 | 0 NOTICE 公告、1 PEER 悄悄话、2 PARTY 组队、3 AREA 区域、4 CHANNEL 频道、5 PVP、6 GUILD 公会、7 BUDDY 好友、8 MEMBER、9 CHAOSROOM、10 PVP_TEAM、11 GM、12 MEGAPHONE 喇叭、13 MEGAPHONE_UPPER |
| `etc/chn_timesystemmessage.etc` | 23 条 `[system message time]` | 序号 星期(MON..SUN) 时刻(HH:MM) 偏移秒 文案(含 `%d/%s`) 音效；定时系统广播 |
| `etc/chn_eventmessage.etc` | `[event message]`：序号 R G B 起始文案 结束文案 | 活动开始/结束广播（t96 记录 19 条有效） |
| `etc/pvptip.etc` | 12 条 `<4::pvp_tipN>` | PVP 提示 |
| `npc/npc.chn.str` | 2,188 key（本轮）；`name_1915`=赛丽亚·克鲁敏、`field_name_3540`=赛丽亚、`quest_speech_3545`=愿精灵的光芒照耀您……、`dialog_Ser_All_1`=「<npc::2>您好！ 我叫赛丽亚。…」 | NPC 名/对话（`<8::key>`） |
| `quest/quest.chn.str` | `name_1915`=与赛丽亚的初次见面、`condition_message_8180`=「找赛丽亚谈谈。」、`solve_message_11105`=「要不是你， 我早就被哥布林……这是我亲手为你准备的一点小礼物， 请你收下。」 | 任务名/条件/完成对话（`<11::key>`） |
| 协议通道 | `0:12 CHAT`：`gm.js:192-194 noticeBody`（type 0 actor 0 组 1）；`1_17_CHAT.js:23` body；`0:130 MEGAPHONE`（`social.js:337-338`）；`0:65 WHISPER`（`social.js:345`） | 系统公告/区域聊天/喇叭/私聊（详见 §3.5） |

**复现（只读，不改仓库）**：用 `web-client/tools/pvf_reader.py` 的 `PvfReader('game-files/ch12/Script.pvf').read_bytes('etc/etc.chn.str').decode('gbk')` 即可复核上述 key；`npc/seria.npc`、`npc/seria_tutorial.npc` 也是本轮实际读过的原文（`[dialog]` 第 6 行为 `<8::dialog_Ser_All_N>`）。

---

## 3. 逐类对照表

> 列：id / 类别 / PC 证据（t97 截图或 PVF 资源 key） / 当前 web 实现（文件:行） / 缺口 / 优先级 / 修法（数据来源·读取·显示·触发） / 验收

### 3.1 基础设施 / 本地化（API、LOC）

| id | 类别 | PC 证据 / 数据 | 当前 web 实现 | 缺口 | 优先级 | 修法 | 验收 |
|---|---|---|---|---|---|---|---|
| **HINT-API-01** | 本地化 / 文本 API | `[PVF]` `etc.chn.str` 1,772 key（含 `game_server_msg_133`、`tutorial_text_6`、`tutorialtip_title_1`、`guide_text_0` 等）；`string.lst` 表号 4=Etc、8=Npc、11=Quest（t96 §5.1） | `pvfWorker.ts:813-894` 已预载 etc/npc 等表并解析 `key>value`、`resolveStringLinks` 解析 `<n::key>`；`:1165-1168` 有 `resolveString` op；`resourceManager.ts:109-158` 只封装 `readPvfText`（无 `resolveString`，grep 0）；`pvfCatalog` 无 `getString` | 主线程无法按（表号,key）查询任何 `.str` 文本；etc 表虽预载却无人消费 | **P0** | 新增 `ResourceManager.resolvePvfString(text)`（调已有 worker op）或 `PvfCatalog.getString(tableId,key)`（worker 新 op `stringLookup` / 懒加载表 4 等）；缓存；导出 `getString(4,'game_server_msg_133')` | 单测：`getString(4,'tutorial_text_6')` 去空格=「请点击赛丽亚完成任务，并接受奖励。」；`getString(4,'game_server_msg_133')` 含「物品栏空间不足」；不存在 key 返回 null |
| **HINT-LOC-01** | 本地化（硬编码中文） | `[PVF]` town/dungeon/ui .chn.str（区域/副本名）；t97 截图中文 | `pvfPanels.ts:142-154 WORLD_AREA_NAMES` 硬编码区域名；`:957-962` 菜单 labels；`main.ts:4271-4286 getPortalTargetLabel` 硬编码；`:6165` 聊天 tabs；`:1139` 等条件文案；`errorText.ts:42-64` | 大量 UI/提示文本不走 PVF/配置，多语言/换 PVF 不兼容 | P2 | 建本地化表：优先 PVF `.str` key，找不到时 profile 覆盖；先迁移可见高频项（菜单、聊天 tab、区域名、错误码文案） | 抽查 10 个文案来源可追溯；门禁扫硬编码常量（soft） |
| **HINT-TOAST-01** | toast（单槽覆盖 / 自造样式） | t97 §6：**未观测**到 toasts（未触发条件不足/获得/失败）；PC 提示样式/位置/时长无实测 `待证` | `main.ts:762-765 showToast`：只设 `statusToast`+`statusToastTimer`，**后写覆盖前写**（无队列）；`main.ts` 79 处调用 + `dungeonEngine.ts:2723/2754` 经 `onToast` 共用同一槽；渲染 `:3693-3698`：(320-tw/2, 52) 深底+描边、12px 金色单行、无图标/无淡入淡出/无音效 | 并发多条提示互相覆盖；样式/位置为自造（顶部中央），与 PC（很可能不是顶部条）未对照 | P1 | 建 `notify(kind, params)` 调度：队列 + 每类位置/颜色/图标/时长/音效（数据化）；PC 样式待 t97；先去掉单槽覆盖 | 单测连续 3 条提示不互相吞；截图对照 |

### 3.2 引导提示（GUIDE）

| id | 类别 | PC 证据 / 数据 | 当前 web 实现 | 缺口 | 优先级 | 修法 | 验收 |
|---|---|---|---|---|---|---|---|
| **HINT-GUIDE-01** | 引导提示（底部条） | `[t97 截图]` `state-04.png`/`state-21.png`：画面底部（约 y=400 附近）深色条，左端黄底圆「!」图标，右端「X」，文本「请点击赛丽亚完成任务，并接受奖励。」；`[PVF]` `etc.chn.str tutorial_text_6`=「请点击赛丽亚完成任务， 并接受奖励。」（空格差异属排版） | 缺失：全 src 无 `tutorial_text`/`tutorialtip`/`guide_` 读取（grep 0）；无引导条组件；现有提示为顶部 toast（`main.ts:3693-3700`） | **底部引导提示条整体缺失**（用户 #6 直接可见）；文本与 PVF 原文一致 | **P0** | 新 UI 组件 `GuideBar`：底部居中/靠左，`!` 圆图标+深色半透明条+文本+右 `X`（位置/尺寸按 t97 截图；960x480 逻辑坐标换算自 640x480）；文本从 `etc.chn.str tutorial_text_*` 读（API-01）；触发由引导状态机（GUIDE-05）驱动，第一批先支持「可配置/按任务态显示 tutorial_text_6」 | 截图并排对比 t97 `state-04`（图标/文本/位置/X）；单测读 `tutorial_text_6`；E2E：显示→点 X 消失 |
| **HINT-GUIDE-02** | 引导提示（图文 tip） | `[PVF]` `etc/tutorialtip.etc`：25 条 `[no] 1..25`、`[priority] A/B/C`、`[level] 1`、`[title] <4::tutorialtip_title_N>`、`[content] <4::tutorialtip_contents_N>`、`[image] Sprite/Interface/TutorialTip/bNN.img`；`etc.chn.str tutorialtip_title_*` 25 / `contents_*` 50 | 未读 `tutorialtip.etc`（grep 0）；无图文提示组件 | 25 条图文提示全部缺失 | P1 | 新纯数据解析模块（`etc/tutorialtip.etc`，字段 no/priority/level/title/content/image，title/content 经 `<4::key>` 解析）；图片按 `[image]` 加载；显示组件/触发按 t97 后续实测（先用 [priority]/[level]/[no] 选中规则，标待证） | 单测解析 25 条均非空；抽查 title/content 与 PVF 一致 |
| **HINT-GUIDE-03** | 引导提示（成长引导） | `[PVF]` `guide_text_*` 103 / `guide_title_*` 61（`guide_text_0` 移动/跳跃/普攻与双击奔跑；`guide_text_9` 扩展技能栏；`guide_text_21` 职业导师）；t96 §5.1 | 未读（grep 0） | 等级/成长引导全缺 | P1 | 用 API-01 读 `guide_title_*`+`guide_text_*` 成对；触发条件按等级/事件（待证）；显示组件可复用 GuideBar 或独立框 | 单测抽取 3 组 title/text；截图 |
| **HINT-GUIDE-04** | 引导提示（教程话术/书/PVP 教学） | `[PVF]` `tutorial_say_*` 52、`tutorialinfo_*` 60、`tutorialBook_*` 46、`tutorial_pvptext_*` 35 | 未读（grep 0） | 教程副本对白/帮助书/PVP 教学文本缺 | P2 | 数据模块 + 对应界面（`profile` 已有 `tutorialDungeonId=10000`/`tutorialMapId=61000`）；按教程副本流程接 | 抽查 5 条；随教程 E2E |
| **HINT-GUIDE-05** | 引导提示（状态机：何时显示哪条） | t97 只观测到引导态一条（§6/§7）；触发时机/优先级/等级/何时结束**未实测** `待证` | 无引导状态机；`pendingNewbieTutorial`（`main.ts:366,902,1604-1610`）只做自动进 10000 号副本 | 引导的触发/顺序/升级规则未知（PVF 只给 priority A/B/C、level 1、no 1..25） | P2（待证） | 先做数据驱动、可配置的引导队列（kind/条件/顺序/取消），规则待 t97 实测后回填；**不要臆造** PC 的触发 | 单测优先级/去重；录屏对照 |
| **HINT-GUIDE-06** | 引导提示（自造提示） | PC 未见「首次进入阿拉德…」此类 toast（`待证`） | `main.ts:1605-1610`：`pendingNewbieTutorial` 时 showToast「首次进入阿拉德：正在进入新手引导地下城 [营救赛丽亚]…」并自动 `sendSelectDungeon(10000,0,0)` | 自造提示；自动进副本是否 PC 行为待证 | P2 | 文案移入 profile；是否自动进入等 t97；不臆改 | 录屏对照；单测 |

### 3.3 NPC 对话 / 菜单（NPC）

| id | 类别 | PC 证据 / 数据 | 当前 web 实现 | 缺口 | 优先级 | 修法 | 验收 |
|---|---|---|---|---|---|---|---|
| **HINT-NPC-01** | NPC 对话（数据来源：已核实） | `[PVF]` `npc/seria.npc`：`[name] <8::name_1915>`、`[field name] <8::field_name_3540>`、`[quest speech] <8::quest_speech_3545>`、`[dialog]` 的 `<8::dialog_Ser_All_1..5>`；`npc.chn.str` 对应值见 §2；`[t97 截图]` `state-12-dialog2.png` 显示「您好！我叫赛丽亚。我来这里，是为了帮助那些有困难的冒险…」 | `pvfCatalog.ts:1057 getNpc` 用 `readPvfText(np, true)`（解析 `<8::key>`）；`:1069 parseNpc`：`[quest speech]` `:1148`、`[dialog]` `:1152-1170`、`:1162` 去 `<npc::N>`；`main.ts:2412 openNpcDialog`、`:6002 renderNpcDialogWindow`、`:6019` 画 `def.name`、`:6027-6031` 取 `dialogs[dialogIdx]`/`questSpeech`；本轮 python 模拟解析得 5 条 dialog，首条与 PC 一致 | **无缺口：NPC 对话文本来自 PVF，不是自造**（澄清 t92 UI-05）；`def.name`（赛丽亚·克鲁敏）也与 PC 一致 | **C（已核实）** | 保持文本解析；不重写文本层；只补 NPC-02/03 等缺失元素 | 单测：`getNpc(1)` 的 `dialogs[0].text` = `npc.chn.str dialog_Ser_All_1` 去标签 |
| **HINT-NPC-02** | NPC 对话（好感度行 / 标题） | `[t97 截图]` `state-12-dialog2.png`：名「赛丽亚·克鲁敏」右侧「好感度：」；`state-05.png`：标题行「赛丽亚·克鲁敏 / 与赛丽亚的初次见面」 | `main.ts:6019-6025` 只画 `def.name` 单行金色；`:6029-6030` 文本；`pvfCatalog.ts:74` `hasFavor` 仅布尔；`main.ts:3067-3068` `gmenu:favor` 仅设置 communityTitle | 缺「好感度：」标签/数值；对话框标题不显示任务名（vs PC 任务态） | P2 | 标题行加「好感度：」（位置/字号按 t97 截图）；数值来源待查（`onNpcFavor` 已有回调、`protocol-ui/state.ts:460` wrap；`onNpcGiftResult` `:461-463`），显示格式待证；任务名标题见 NPC-03 | 截图对照；单测有 favor 数据时的行显示 |
| **HINT-NPC-03** | NPC 对话（任务对话） | `[t97 截图]` `state-05.png`：对话框文本「要不是你，我早就被哥布林……这是我亲手为你准备的一点小礼物，请你收下。」= `[PVF]` `quest.chn.str solve_message_11105`；标题「与赛丽亚的初次见面」= `quest.chn.str name_1915`；右侧「进行中的任务 (0)」 | `main.ts:6027-6031` 只取 `def.dialogs[dialogIdx]`/`def.questSpeech`/自造 fallback；`PvfQuestDef.solveMsg/conditionMsg/dependMsg` 已解析（`pvfCatalog.ts:2553-2555`）但仅任务面板用（`pvfPanels.ts:1545-1548,1582`）；`openNpcDialog` 不带任务状态 | PC 的 NPC 对话会按任务状态显示 accept/solve 文本；web 永远只显示 NPC 默认 dialog（如「您好！我叫赛丽亚…」）或 questSpeech，看不到「要不是你…」这类任务对话 | P1 | 打开/推进 NPC 对话时按任务状态选 `PvfQuestDef` 文本（solveMsg/conditionMsg/dependMsg，来自 `quest.chn.str`）并显示任务名；数据已有，只需接进 `openNpcDialog`/render | 单测：任务 11105 可交时打开赛丽亚显示 `solve_message_11105`；截图对照 `state-05` |
| **HINT-NPC-04** | NPC 对话（截断 / 自造文案） | t97 截图无「(i/N) Space继续」；fallback 无 PC 依据 | `main.ts:6034` 只画 5 行（`Math.min(5, lines.length)`）；`:6041` 「(i/N) Space继续」；`:6031` 自造 fallback「您好，我是…愿阿拉德的微风指引您的旅途。」；`:2530` 抽奖机 customText 自造 | 长对话被截断（赛丽亚第 2/4 条 dialog 明显超 5 行）；自造文案/占位无 PC 依据 | P1（截断） | 文本分页/滚动按 PC（t97 后续确认）；fallback 与 Space 提示移入 profile/待证；不臆造 | 单测长文本不被截；截图 |
| **HINT-NPC-05** | NPC 对话（样式/位置） | `[t97 截图]` `state-12-dialog2.png`：立绘在左下方，对话框（名字+好感度+文本+红「退出」）贴近底部；`state-05.png` 同 | `main.ts:6008` bigFace 画在 (18,92)；`:6011-6014` 窗口 (11,222,618,165)；`:6050-6051` `npc_close` 帧（退出/X）；`:6034-6035` 文本 5 行 | 位置/尺寸/层级未逐帧对照；立绘与对话框相对位置可能不一致 | P2（待证） | 按 t97 截图量取坐标（640x480 → 960x480 缩放）再改；对照后再动 | 截图并排 |
| **HINT-NPC-06** | NPC 菜单（设置二级密码） | `[t97 截图]` `state-11-dialog.png`：菜单 6 项「对话 / 物品店 / 学习技能 / 任务 / 商城 / 设置二级密码」；`[PVF]` `npc/seria.npc` `[role]` 有 `[passpad] 0` | `main.ts:5894-5966 buildNpcMenuItems` 的 role `switch` 无 `passpad` 分支；全 src grep `二级密码|passpad|security card` 0 命中；`parseNpc` 已把 `[passpad] 0` 收进 `roles`（`pvfCatalog` roles 解析） | **「设置二级密码」菜单项与功能缺失**（PVF role 已解析但无消费；用户 #6 可见） | P1 | 在 `buildNpcMenuItems` 为 `passpad` 加菜单项（label「设置二级密码」）；二级密码窗口/协议待查（先做入口+占位，流程待证） | 单测 `buildNpcMenuItems(seria)` 含「设置二级密码」；截图对照 `state-11` |
| **HINT-NPC-07** | NPC 菜单（文案 / 标题） | `[t97 截图]` `state-11`：菜单标题「赛丽亚·克鲁敏」，项「对话/物品店/学习技能/任务/商城/设置二级密码」 | `main.ts:5981` 标题 `def.fieldName`（赛丽亚）；`:5909-5964` labels：'商店'（item shop）、'装扮 / 商城'（sera shop）、'装备强化'、'分解装备'、'生产'、'副职业 ...'、'公会管理'、'恢复虚弱'、'区域移动 → X'、'学习技能'、'取消'；`:5905-5907` 对话项仅当 `dialogs` 或 `questSpeech` | 标题用 fieldName（赛丽亚）而非 `name`（赛丽亚·克鲁敏）；「商店」vs「物品店」、「装扮 / 商城」vs「商城」；多「取消」等 PC 未见项 | P2 | 标题用 `def.name`；菜单 labels 走数据/PVF；按 NPC 实际 roles 裁剪；「取消」保留待证 | 单测 label 表；截图对照 |
| **HINT-NPC-08** | NPC 对话（questSpeech 显示时机） | `[PVF]` `quest_speech_3545`=愿精灵的光芒照耀您…… | `main.ts:6030` 仅 `dialogs` 为空时才用 `def.questSpeech`；赛丽亚 `dialogs` 非空故不显示 | PC 何时显示 questSpeech 未实测 `待证` | P2 | 保留现状，等 t97 | 录屏 |

### 3.4 任务提示（QUEST）

| id | 类别 | PC 证据 / 数据 | 当前 web 实现 | 缺口 | 优先级 | 修法 | 验收 |
|---|---|---|---|---|---|---|---|
| **HINT-QUEST-01** | 任务提示（toast 文案） | t97 §6/§7 未触发任务接取/完成 `待证`；`[PVF]` quest.chn.str 有任务名/描述 | `main.ts:1265` 「已接受任务：name」、`:1273` 「已放弃该任务」、`:1285` 「任务尚未满足完成条件 (错误码 N)」、`:1321` 「已完成任务：name！」 | 自造中文+错误码；PC 对应提示文案/样式未证 | P1（待证） | 文案进 profile 数据表；能映射 PVF 的用 PVF；等 t97 实测 | 录屏对照；单测文案表 |
| **HINT-QUEST-02** | 任务提示（任务面板 UI） | `[t97 截图]` `state-05.png`：左上气泡「找赛丽亚谈谈。」（=`quest.chn.str condition_message_8180`）；右侧标题「进行中的任务 (0)」+ 条目（徽章「主线/已完成/重复」、NPC 头像、右端复选框）；底部有「已接取任务」区 | `pvfPanels.ts:1400` 标题「任务 (Q)」/「任务 · ${fieldName}」；`:1467` 「执行中的任务目录」/「可接受的任务目录」；`:1481` 「暂无执行中的任务」/「暂无可接受的新任务」；`:222-225` 标签 `[主线]`/`[重复]`（自造）；`:148?` 列表 | 任务面板标题/分区文案/标签与 PC 不一致；缺 NPC 头像与徽章样式；缺 NPC 任务气泡 | P1 | 标题改「进行中的任务 (N)」；分区/标签按 t97 + PVF；条目加 NPC 头像与徽章；气泡用 conditionMsg/任务名（见 QUEST-04） | 截图对照 `state-05`；单测面板文案 |
| **HINT-QUEST-03** | 任务提示（数据来源：已核实） | `[PVF]` `quest.chn.str`：`name_1915`=与赛丽亚的初次见面、`condition_message_8180`=找赛丽亚谈谈。、`solve_message_11105`=要不是你… | `pvfCatalog.ts:2457 loadQuest`、`:2490 readMsg`、`:2514` name、`:2553-2555` dependMsg/conditionMsg/solveMsg；`readPvfText(qp,true)` 解析 `<11::key>` | 任务名/条件/完成文本**来自 PVF**（非自造），但只用在任务面板 | **C（已核实）** | 保持；把 solveMsg/conditionMsg 接入 NPC 对话框（NPC-03）与任务气泡（QUEST-04） | 单测 8180/11105/name_1915 文本 |
| **HINT-QUEST-04** | 任务提示（NPC 任务气泡/任务对话） | `[t97 截图]` `state-05.png` 左上气泡「找赛丽亚谈谈。」+ 任务名标题「与赛丽亚的初次见面」+ solve 对话 | web 无 NPC 任务气泡；`openNpcDialog` 无任务上下文（只有默认 dialog/customText） | 任务条件气泡、任务名标题、任务对话全缺（与 NPC-03 同源） | P1 | 靠近/对话 NPC 时按 `quest.conditionMsg` 显示气泡；标题按任务名；对话按 solveMsg（数据已解析） | 截图对照；单测 |
| **HINT-QUEST-05** | 任务提示（NPC 头顶任务图标） | `[t97 截图]` `state-08`/`state-11`：赛丽亚头顶黄色「!」；`state-23` 世界地图有「!」「?」与头像小图标 | `main.ts:4230-4269 renderSingleNpc`，`:4258-4268` 用 `UI_IMGS.questNpcIcon` 帧 22/23（滚动）当 `qStatus.hasAny`；`pvfPanels.ts:1163-1170` 地图 `!`/`?` 文本 | 已有任务图标；帧/颜色/样式与 PC 待逐帧对照 | **C（已实现，样式待证）** | 保持；按 t97 截图对照调整 | 截图 |

### 3.5 系统消息 / 公告 / 聊天（SYS）

| id | 类别 | PC 证据 / 数据 | 当前 web 实现 | 缺口 | 优先级 | 修法 | 验收 |
|---|---|---|---|---|---|---|---|
| **HINT-SYS-01** | 系统消息 / 公告（来源与自造） | `[脚本]` `gm.js:192-194` `noticeBody`（u8 0 + u16 0 + u8 1 + lenStr）；`:202-205` 全服广播；`gmcmd.js:14` 文本命令回执；`lib/dungeon.js:1263-1265` 深渊门票不足；`1_17_CHAT.js:10-37` 玩家聊天 | `main.ts:767-770 pushSystemMsg` 只 push `chatLogs`；调用共 6 处：`:596-602` 三条启动硬编码（「经验值加成」「暂时关闭金币寄售系统。」「PVF 引擎就绪：…(OPFS 命中 … 次)」）、`:1500` 未读邮件、`:1711` onChat、`:1898`「已前往 [mapName]」；系统栏只显示最近 4 行（`:6154`） | 系统消息几乎全是 web 自造/调试信息（**「PVF 引擎就绪…」是给玩家的调试句，PC 不存在**）；PVF 系统消息资源未消费；PC 未实测（t97 未触发）`待证` | P1 | 调试句改 console/删；自造句迁 profile 或被 PC 实测替换；0:12 系统消息（type 0/actorId 0）已能进 sys 栏；再接 `SYS-02` 的 PVF 文本 | 单测启动后系统栏无「PVF 引擎就绪」；截图 |
| **HINT-SYS-02** | 系统消息 / 聊天（0:12 type 分类错误） | `[PVF]` `etc/chatsystem.etc` 类型枚举：0 NOTICE、1 PEER、2 PARTY、3 AREA 区域、4 CHANNEL 频道、5 PVP、6 GUILD 公会、7 BUDDY 好友、8 MEMBER、9 CHAOSROOM、10 PVP_TEAM、11 GM、12 MEGAPHONE、13 MEGAPHONE_UPPER；`[脚本]` `1_17_CHAT.js:23-37`：type 2 → 队伍成员，其它 → `town.sendToArea` | `main.ts:1703-1717 onChat`：`type===3 or 7` → horn（喇叭，金色 `sender : text`）；`type===6 or actorId===0` → `pushSystemMsg`；else → `chat`，`tab = type===2 ? 1 : 0` | **分类映射与 PVF 定义相反**：3（区域聊天）和 7（好友）被当喇叭；6（公会）被当系统；4（频道）/5（PVP）进普通聊天；真正的喇叭不在这里（见 SYS-03） | P1 | 按 `chatsystem.etc` 重新映射：0 → 系统/公告、2 → 队伍 tab、3/4 → 区域/普通、5 → PVP 栏、6 → 公会 tab、7 → 好友/悄悄话、12 → 喇叭；频道色/标签按 PVF 与 t97 实测 | 单测 type 0..12 归栏；WS 抓 0:12 各 type；截图 |
| **HINT-SYS-03** | 系统消息 / 聊天（0:130 喇叭） | `[脚本]` `lib/social.js:310-341`：喇叭走 `0:130 MEGAPHONE`（`S2C.MEGAPHONE:130`，`:337-338` 广播 body `u8 type + u8 channel + u16 actor + lenStr name + lenStr text`；`:323` 失败回 `1:17 {0, 8}`）；`[读码]` `dispatch.ts:142 case 130 → cb.onMegaphone`；`protocol-ui/state.ts:473-476` wrap 存 `megaphoneLines`（上限 60，`:51`） | `main.ts` 无 `onMegaphone` 注册（grep 0）；全 src 无渲染读 `megaphoneLines`（仅 state.ts 161-162/473-475 存）；`main.ts:1708-1709` 错把 0:12 的 type 3/7 当喇叭 | 喇叭广播（0:130）**完全不可见**；网关/协议层已 decode，UI 层缺失 | P1 | main.ts 注册 `onMegaphone` → 进 horn 栏（发送者名/文本/频道，样式按 t97 未来实测）；`protocol-ui` 不承担渲染；补单测 dispatch 0:130 | 单测 onMegaphone→horn；WS 抓 0:130；截图 |
| **HINT-SYS-04** | 系统消息 / 聊天（0:65 私聊/公会/师徒） | `[脚本]` `lib/social.js:343-352`：私聊/公会/师徒（type 1/7/33、6、8）→ `0:65 {类型, 0, 名字, 文本}`；`dispatch.ts:141 case 65 → onWhisper`；`protocol-ui/state.ts:469-471` 存 `whisperLines`（上限 60） | `main.ts` 无 `onWhisper` 注册（grep 0）；全 src 无渲染读 `whisperLines` | 私聊/公会/师徒消息**完全不可见**；现有 5 个聊天 tab（普通/队伍/公会/师徒/悄悄话）只有 0/1 可能有数据 | P1 | main.ts 注册 `onWhisper` → 按类型进对应 tab（公会/师徒/悄悄话），显示格式 `名字 : 文本`；发送/失败回执（`1:17 {0,8}` 或 0:65 失败）提示 | 单测 0:65 进栏；WS 抓 0:65；截图 |
| **HINT-SYS-05** | 系统消息 / 聊天（0:12 组字节解析） | `[脚本]` `gm.js:193`：`u8 type + u16 actor + u8 组(1) + u32 len + text`；`1_17_CHAT.js:23` 同；C# 无组字节（t96 §5.2 标「低/未知，需实测」） | `a12Client.ts:1293-1309`：读 type/actorId 后，`savePos=r.pos`；`maybeLenDirect` 读当前位置 4 字节（`getUint32`）：若 `0 < maybeLenDirect <= remaining-4` 直接 `lenStrGbk()`，否则 `r.pos = savePos + 1`（跳过组字节）再 `lenStrGbk()` | 启发式可同时吃两种布局：带组字节时 4 字节值=1 + (len<<8)（len≥1）必大于 remaining-4 → 走 else 正确；无组字节时 maybeLenDirect=len 正确。但**未 PC 实测**（t97 未触发聊天/系统消息） | P2（待证；读码通过） | 保持；补单测「带组字节/无组字节」两种布局；WS 抓 0:12 实测 | 单测两布局解析出正确文本；WS 抓包 |
| **HINT-SYS-06** | 聊天栏 / 系统栏渲染 | t97 §6：聊天栏/系统消息**未触发**（无其他玩家、无公告）`待证`；`[PVF]` `etc/chatsystem.etc` `[mode path]` DoubleChat1..3.ui | `main.ts:6143-6178 renderDockedChatPanel`：右侧 640..960 三块；系统 `.slice(-4)`（`:6154`）、喇叭 `.slice(-4)`（`:6162`）、聊天 `.slice(-13)`（`:6172-6174`）；`chatLogs` 上限 150（`:1716`）；固定行高 16/17px；无滚动/历史/时间/频道色 | 只显示最近 4/4/13 行、无滚动查看历史、无时间戳/频道色/等级；PC 聊天栏样式未对照 | P2（待证） | 按 t97 后续录屏对齐（布局/位置/颜色/字号）；加滚动/历史（已有 `chatVer4` 滚动条帧）；系统/喇叭/普通三栏是否 PC 同款待证 | 截图对照；单测超 4 行可滚动 |
| **HINT-SYS-07** | 公告 / 系统消息（PVF 资源未消费） | `[PVF]` `etc.chn.str`：`game_server_msg_*` 153、`chn_game_server_msg_*` 83（达标/转职祝贺广播）、`event_msg_*` 64；`etc/chn_timesystemmessage.etc` 23 条定时系统广播（星期/时刻/偏移秒/文案/音效）；`etc/chn_eventmessage.etc` 活动开始/结束文案（RGB + Start + End） | 未读（grep 0）；无定时/活动调度器；`pushSystemMsg` 仅自造 6 处 | PVF 的公告/祝贺/定时/活动文本全部未用；定时广播/活动广播无实现 | P2 | 用 API-01 读；定时广播按星期/时刻本地调度（t96 §5.3 P2），活动广播按起止；`game_server_msg_*`/`chn_game_server_msg_*` 按触发（升级/转职/活动）接；文案/音效取 PVF | 单测读 key 与时间表解析；模拟时刻触发；录屏 |
| **HINT-SYS-08** | 聊天 tab 文案 / 结构 | `[PVF]` `chatsystem.etc` 三种 `[mode path]`（DoubleChat1..3.ui）；t97 未测 `待证` | `main.ts:6169` tabs 硬编码 `['普通','队伍','公会','师徒','悄悄话']`；`:6170` 传 `this.chatTab`；`onChat` 只给 tab 0/1（`:1713`） | 5 个 tab 中 2/3/4（公会/师徒/悄悄话）永无数据；标签自造中文；无 PVP/频道栏 | P2 | tab 列表/顺序按 PVF 与 t97；onChat/onWhisper 按类型进 tab；PVF 文案 | 单测各 tab 有数据；截图 |
| **HINT-SYS-09** | 公告 / 系统消息（深渊门票不足等 0:12 文本） | `[脚本]` `lib/dungeon.js:1263-1265` `gm.noticeBody('玩家[名]缺少[物品]N个，无法进入深渊派对。')` 发给玩家/队友 + `1:15 {0,27,1,u16 slot}`；`gm.js:204` broadcast | 0:12 type 0 actor 0 → `main.ts:1710-1711 pushSystemMsg`（若 0:12 解析正确，SYS-05）；无其他处理 | 依赖 0:12 解析（读码通过待实测）；`1:15` 27 的提示为「进入地下城失败 (错误码 N)」（见 ERR-04）；服务端已有文本，web 能显示系统栏 | P2 | 实测确认 0:12 文本可见；1:15 失败提示与 0:12 去重/文案统一 | WS 抓包；单测 0:12 type0 actor0 → sys 栏 |

### 3.6 失败回包 / 错误码文案（ERR）

| id | 类别 | PC 证据 / 数据 | 当前 web 实现 | 缺口 | 优先级 | 修法 | 验收 |
|---|---|---|---|---|---|---|---|
| **HINT-ERR-01** | 失败回包（1:46 背包满） | `[脚本]` `drops.js:1078-1084` 回 `1:46 {0,4}`（t98 已纠正 t92 旧记的 3）；`[PVF]` `etc.chn.str game_server_msg_133`=「**活动相关，后续确认))物品栏空间不足！\n参加准时活动时，请预留足够的空间以避免损失！**」（含前缀与换行，**不是干净提示**）；t97 未触发 `待证` | `protocol/errorText.ts:42-47 getItemResultText`：code 4 →「背包已满，无法拾取（错误码 4）」；`:45`；`main.ts:1560-1565 onGetItemResult` 已注册（t98）；`:1563` toast 160 ticks | 文案自造+错误码直出；PVF 候选文本带前缀/活动说明不可整条直显；PC 1:46 失败的实际文案/样式未实测 | P1（t98 已止血） | 第一批：API-01 后取 `game_server_msg_133` 并清洗（取「物品栏空间不足！」或 profile 覆盖整句，保留来源注释/待证）；去掉「（错误码 N）」；其它码走 profile 表；t97 实测后定稿 | 单测 code 4 输出不含「错误码」且含「物品栏空间不足」；单测清洗规则；截图 |
| **HINT-ERR-02** | 失败回包（1:48 换房失败） | `[脚本]` `lib/dungeon.js:1626-1641` `{0,19}`；`lib/tower.js:351` `{0,22}`；t97 未触发 `待证` | `protocol/errorText.ts:50-56 moveMapResultText`：19 →「无法换房：目标房间不存在或不相邻（错误码 19）」；22 →「无法换房：当前状态不可换房（错误码 22）」；`main.ts:1568-1573 onMoveMapResult` 已注册 | 自造中文+错误码；PVF 无对应 key（t96 §5.2 无统一 ErrorCode 表） | P1 | 错误码→文案进 profile（数据驱动）；去掉错误码直显；等 PC 实测文案后再校准 | 单测 19/22 输出；截图 |
| **HINT-ERR-03** | 失败回包（1:50 丢物失败） | `[脚本]` `lib/drops.js:1139/1150` `{0,0}` | `protocol/errorText.ts:59-64 dropItemResultText` →「丢弃失败（错误码 0）」；`main.ts:1575-1578 onDropItemResult` 已注册 | 自造+错误码 | P2 | 同 ERR-02 | 单测 |
| **HINT-ERR-04** | 失败回包（1:15/1:16 进入副本） | `[脚本]` `1_16_SELECT_DUNGEON.js`、`lib/dungeon.js:397,481,1222-1223`：`{0,0x16}` 疲劳不足（并补发 `1:15 {0,0x16,座位}`）、`{0,0x08}` 条件不符、深渊 `{0,27,...}` + 0:12 | `main.ts:1518-1521 onDungeonEntered` →「进入地下城失败 (错误码 22)」；`:1514-1516 onStartGameResult`：0x16 直接 return（依赖前者提示），非 0x15 →「进入副本请求失败（结果码 0x..）」 | 错误码直出（22=0x16）；无 PVF 文案；0x08/27 也走同一句 | P1 | 建码表（profile；t96 建议 `dungeon.chn.str`/etc 或 profile 文案）：0x16 疲劳不足、0x08 条件不符、27 深渊门票；0x16 与 `dungeonEngine.ts:1125` 的本地文案统一 | 单测 0x16→疲劳文案；截图 |
| **HINT-ERR-05** | 失败回包（1:47 消耗品） | `[脚本]` `1_47_USE_STACKABLE.js` / `consumable.use`：失败 `{0, 19, space}`（t96 §5.2） | `a12Client.ts:1055-1060`：失败 `onStackableUsed?.(false, 0, wire)`（第三参 wire 是第二字节）；`main.ts:1134-1140 onStackableUsed(ok, slot)`：`if (!ok) showToast('该消耗品只能在地下城中使用或处于冷却中', 130)` —— **忽略第三参 wire/错误码**，所有失败同一句 | 错误码 19 等未区分；固定文案；签名只接两参 | P1 | `onStackableUsed` 接第三参 error/wire；按码映射文案（profile）；PVF 无对应 | 单测不同 wire 给出不同文案；E2E |
| **HINT-ERR-06** | 失败回包 / 错误码文案（其它协议） | t96 §5.2：1:44/1:21/1:24/1:27/1:50 等失败回 `{0, err}`；`1:17` 聊天失败 `{0,8}` 静默 | `main.ts` 自造中文+错误码：`:1217` 学习技能、`:1325` 购买（+「请检查金币或背包空间」）、`:1356` 出售、`:1285` 任务、`:1409` 强化、`:1416` 分解、`:1441` 生产、`:1601` 复活币、`:4606`/`:4944` 等级不足…；`protocol-ui/module.ts:22 errorText(code)` 另有一套，`state.ts:182` `[context] 失败：text（错误码 N）` | 无统一的错误码→文本表；两套（main 内联 / protocol-ui errorText）并存；错误码直出 | P1 | 建 `protocol/errorText` 统一码表（数据/配置驱动，含上下文/协议号/错误码），main 与 protocol-ui 复用；PVF 无统一表，保留本地文案但集中管理；错误码仅进日志/调试 | 单测码表覆盖；门禁扫描「（错误码」UI 文案 0 命中（除日志） |
| **HINT-ERR-07** | 错误码文案（PVF 无统一表） | `[PVF]` t96 §5.2 结论：**PVF 没有统一 ErrorCode→提示文本表**；错误提示来自服务端 `0:12` 文本或客户端自定；`[脚本]` 服务端只回数字码 | `errorText.ts` 只有 1:46/1:48/1:50 三个函数；`protocol-ui/module.ts:22 errorText` 覆盖一部分；无 profile 码表 | 错误码无法全部由 PVF 直接补齐（必须本地建表 + 服务端 0:12 文本） | P1 | 本地错误码表（profile 数据，支持后续 PVF 覆盖）；能从 PVF 找到的文本（如 `game_server_msg_133`）映射；其余标待证 | 表格评审；单测 |

### 3.7 条件不足类提示（COND）

| id | 类别 | PC 证据 / 数据 | 当前 web 实现 | 缺口 | 优先级 | 修法 | 验收 |
|---|---|---|---|---|---|---|---|
| **HINT-COND-01** | 条件不足（技能冷却 / MP 不足） | t97 未触发 `待证`；t96 §5.2：PVF `skill.chn.str` 无冷却/MP 提示文本，属客户端 UI 文案 | `dungeonEngine.ts:2723 pctx.onToast('技能冷却中 (x.xs)', 65)`；`:2754 pctx.onToast('MP 不足，无法施放技能', 85)`；经 `main.ts:762-765 showToast` 显示（顶部单行） | 自造中文；显示为顶部 toast（PC 的提示位置/样式未实测） | P2 | 保留本地文案但进 profile（可配置）；接统一 notify（见 TOAST-01）；等 t97 定位样式 | 单测文案可配；截图 |
| **HINT-COND-02** | 条件不足（疲劳不足——两处不一致） | `[脚本]` `dungeon.js:397/481/1222-1223` `0x16`；t97 未触发 `待证` | `dungeonEngine.ts:1125 pctx.onToast('今日疲劳值已耗尽，无法进入地下城', 150)`；`main.ts:1520`「进入地下城失败 (错误码 22)」（同一 0x16 的另一句） | 同一原因两条文案（本地选副本 / 回包失败），一自造一错误码直出 | P1 | 合并为一条 PVF/profile 文案；0x16 →「疲劳值不足」类文案（待 PC 实测措辞） | 单测 0x16 只出一条统一文案；E2E |
| **HINT-COND-03** | 条件不足（背包满 / 等级 / 消耗品 / 复活币等） | t97 未触发 `待证` | `main.ts` 分散自写：`:1139` 消耗品、`:1601` 复活币、`:3240` 金库空间已满、`:3263` 对应背包分类栏已满、`:4630` 对应背包栏已满、`:4606`/`:4944` 等级不足、`:1129` 物品无法移动到目标栏位、`:1210` 技能栏位移动失败、`:4720/:4837/:4863` 快捷栏已满 等 | 覆盖与文案未与 PC 对照；分散硬编码、无统一 notify(kind) | P2 | 统一 `notify(kind, params)` + profile 文案表；按 PC 实测补文案（背包满候选 `game_server_msg_133` 但带活动前缀需清洗）；不臆造 | 抽查各路径有提示且文案可配；截图 |

### 3.8 获得物品提示（GAIN）

| id | 类别 | PC 证据 / 数据 | 当前 web 实现 | 缺口 | 优先级 | 修法 | 验收 |
|---|---|---|---|---|---|---|---|
| **HINT-GAIN-01** | 获得物品 / 金币提示 | t97 §6：**未触发**（无掉落）`待证`；t96 §5.1：PVF 无「获得物品」专用提示文本表 | `dungeonEngine.ts:1619 onItemPickedUpPacket`：`:1635` 金币 → `dmgTexts.push({text: '+N 金币', crit:true, lifeMs:950})`（`:1640` 附近）；`:1644-1648` 物品 →「获得 [name]」（isHeal:true, lifeMs:1100）；位置为掉落点 `d.x,d.y-24/-28` 上浮 | 只有掉落点漂浮字，不是 PC 的「获得物品」提示；样式/位置/时长未实测 | P1（待证） | 待 t97 实测形式；先数据化文案/时长（profile）；若 PC 有系统栏/窗口提示则按 PC 新组件 | 录屏；单测文案 |
| **HINT-GAIN-02** | 获得物品（借用 crit 通道） | —（读码） | `dungeonEngine.ts:1635-1641` 金币浮字用 `crit:true` 充当颜色通道；物品用 `isHeal:true` | 语义耦合：金币/获得文字借暴击/治疗样式，调色/图标受限 | P2 | 给 FloatingDmgText 增加 kind（gold/item/damage/heal），按 kind 样式 | 单测 kind→颜色 |
| **HINT-GAIN-03** | 获得物品（拾取动作已有） | `[PVF]` t96 §2.1 `[getitem motion]` → `GetItem.ani`（150–200ms） | `main.ts:1553-1556` 注释：t103 按 0:39 `actorId===selfActorId` 播放 GetItem.ani（150/200ms）；`dungeonEngine.ts:1619` | 动作已实现（t103）；获得提示本身待证 | **C（已实现，提示待证）** | 保持 | 录屏 |

### 3.9 悬停 tooltip / 地图标记（TIP）

| id | 类别 | PC 证据 / 数据 | 当前 web 实现 | 缺口 | 优先级 | 修法 | 验收 |
|---|---|---|---|---|---|---|---|
| **HINT-TIP-01** | 悬停 tooltip（Town Map 区域） | `[t97 截图]` `state-29-map-realclick.png`：黑底白字多行：`Lv1~Lv2` / `洛兰` / `洛兰深处` / `比尔马克帝国试验场` / `黑暗玄廊`（推荐等级 + 该区域副本名列表，白字多行） | `pvfPanels.ts:1103-1116`：世界标记悬停 → `onHoverTooltip({kind:'pill', x:sx, y:sy-14, text:'${wName} (推荐 Lv.${minLv}~${maxLv})'})`；`:1109` `WORLD_AREA_NAMES[wm.worldId]` | web 是**单行 pill**「洛兰 (推荐 Lv.1~2)」；PC 是多行黑底框（Lv 区间一行 + 区域名 + 副本列表）；内容/结构/样式/位置都不同 | P1 | 新增多行 tooltip kind（黑底白字，行式；锚点/边距按 t97）；数据：世界区域→副本名列表（PVF `dungeon`/`worldmap` 名表，需定位 key）；`Lv` 区间格式按 PC；`renderActiveTooltip`（`main.ts:5844`）支持 | 截图并排 `state-29`；单测 tooltip 行；单测 洛兰→副本列表 |
| **HINT-TIP-02** | 悬停 tooltip（区域名硬编码） | `[PVF]` 区域/副本名在 `.str`（`ui.chn.str` 区域名、`dungeon.chn.str`/`worldmap` 等）；t97 截图中文 | `pvfPanels.ts:142-154 WORLD_AREA_NAMES` 硬编码 11 项中文（1 洛兰、2 格兰之森 … 100 亡者峡谷）；`:1114` 「推荐 Lv.」自造；`:1182` NPC 标签 `${fieldName} (${townName})` | 区域名/等级格式不走 PVF，硬编码 | P2 | 用 API-01 读 PVF 文本；删 `WORLD_AREA_NAMES` 硬编码（找不到 key 再 profile 兜底） | 单测 3 个区域名与 PVF 一致 |
| **HINT-TIP-03** | 悬停 tooltip（NPC 图标） | t97 未测 NPC 悬停 `待证` | `pvfPanels.ts:1172-1190` 悬停 NPC → `onHoverTooltip({kind:'pill', text:'${npcLabel}${qSuffix} · 点击前往'})`；`qSuffix` 为 `[可交付任务]`/`[可接任务]` 自造 | 自造后缀/格式；PC 未对照 | P2（待证） | 待 t97；保留现状；不臆造 | 录屏对照 |
| **HINT-TIP-04** | 地图标记（! / ? / 头像） | `[t97 截图]` `state-23`：世界地图上「!」「?」与 NPC 头像小图标；`state-08/11`：NPC 头顶黄色「!」 | `pvfPanels.ts:1158-1170` 画 NPC 头像 `minimapNpc` 帧 + `!`/`?` 文本（`!` 颜色 0.45,0.95,1.0 青色自造；`?` 金色/灰）；`main.ts:4258-4268` NPC 头顶 `questNpcIcon` 滚动帧 | 已有任务标记；但地图 `!`/`?` 为文本自绘（PC 是图标）、颜色/字号/位置待对照；NPC 头顶图标素材是否同款待证 | P2（待证） | 按 t97 逐帧对照，改用图集帧或对齐颜色/位置 | 截图并排 |
| **HINT-TIP-05** | 悬停 tooltip（缺少多行框组件） | `[t97 截图]` 黑底多行框 | `main.ts:119` `ActiveHoverTooltip` 类型；`:5844 renderActiveTooltip`；`pvfPanels.ts:1110/1189` 只传 `kind:'pill'` | 只有 pill 单行样式，无黑底多行框 | P2 | 新增 tooltip kind（多行/黑底/白字/内边距）；复用 `onHoverTooltip` 通道 | 截图对照；单测行数 |

### 3.10 商店（SHOP）

| id | 类别 | PC 证据 / 数据 | 当前 web 实现 | 缺口 | 优先级 | 修法 | 验收 |
|---|---|---|---|---|---|---|---|
| **HINT-SHOP-01** | 商店窗口（标题 / 结构） | `[t97 截图]` `state-15-quest.png`：左窗口「赛丽亚克鲁敏 / 商店」（标题带 NPC 名+「商店」）；右侧并列「装备栏(I)」窗口（物品栏/装扮/宠物；装备/消耗品/材料/副职业/任务；重量/整理/金币 9 个/代币券 0） | `pvfPanels.ts:1975 renderShopPanel`：`:1978` `npcName = this.panelNpc?.fieldName ?? '商店'`、`:1984/:1986` 标题 `${npcName} · 商店`（「赛丽亚 · 商店」）；`:2071` 右面板标题「物品栏 (点击出售)」；`:2076` tab 标签 `tabLabels` | 商店标题文案/取字段与 PC 不同（fieldName vs name、` · ` vs 两行）；右侧面板名与 PC「装备栏(I)」不同；PC 装备栏含装扮/宠物 tab 未见 web 有 | P2 | 标题改为 `def.name`/「商店」按 PC 两行；右侧面板标题/结构按 t97 截图；装扮/宠物 tab 待证 | 截图并排 `state-15`；单测标题 |
| **HINT-SHOP-02** | 商店打开时是否同时开装备栏 | `[t97 截图]` `state-15`：商店与「装备栏(I)」同时出现（t97 §6 记「点物品店后弹出『赛丽亚克鲁敏 商店』与『装备栏(I)』」） | `main.ts:2888-2892 npc_shop` → `pvfPanels.openNpcShop`（`pvfPanels.ts:445-463`）只设 `activePanel='shop'`；未设 `inventoryOpen`；`main.ts:2145/2154/2944/2954/3060` 多处才开 inventory | 开商店时装备栏/背包窗口是否同步打开未核对；PC 同开 → 可能不一致 | P2（待证） | 对照 PC：开商店时同时开装备栏/背包（或右侧面板就是装备栏，已重绘）；逐帧核对 | E2E：点「物品店」截图对照 |
| **HINT-SHOP-03** | 商店 / 装备栏文案本地化 | `[PVF]` item/stackable/equipment `.str` 名称已有（`pvfTooltip`）；UI 文案（重量/整理/金币/代币券） | `pvfPanels.ts:2062-2066` 按钮「购买 1 个 / 购买 10 个 / 修理装备」；`:2076` `tabLabels`；`:2107-2110` 自绘图标；`:1986` 标题 | 商店 UI 文案硬编码中文（PC 截图用词可能不同，如「购买」）；单位/布局待对照 | P2 | 文案走 profile/PVF；按 t97 截图校准 | 截图对照 |

### 3.11 系统菜单（ESC）/ 对话与商店相关菜单（MENU）

| id | 类别 | PC 证据 / 数据 | 当前 web 实现 | 缺口 | 优先级 | 修法 | 验收 |
|---|---|---|---|---|---|---|---|
| **HINT-MENU-01** | 系统菜单（ESC 六项） | `[t97 截图]` `state-08-esc.png`：纵向 6 项：游戏设置 / 键盘设置 / 选择角色 / 选择频道 / 返回城镇 / 结束游戏（城镇中按 ESC 弹出） | `main.ts:2192-2237`：城镇 ESC 优先关面板，最后 `:2235 activeHudMenu = 4`；副本 ESC `:2121-2128` 同样 `activeHudMenu = 4`；`pvfPanels.ts:955-963 getHudMenuItems(4)` 六项（返回城镇 `disabled: !inDungeon`）；`:977 renderHudPopupMenu` | 菜单已实现、六项与 PC 一致（**C 已核实**）；样式/位置/尺寸/图标/「返回城镇」在城镇是否可点待逐帧对照；labels 硬编码中文 | **C（已实现；样式待证）** | 保持；按 t97 截图对照位置/尺寸；labels 迁 PVF/配置 | 截图并排 `state-08`；单测 6 项 |

### 3.12 其它（自造系统句 / 连接失败公告）

| id | 类别 | PC 证据 / 数据 | 当前 web 实现 | 缺口 | 优先级 | 修法 | 验收 |
|---|---|---|---|---|---|---|---|
| **HINT-SYS-10** | 系统消息（连接失败公告） | t4 旧截 `analysis/capture/raw/probe-15.png`：票据过期进频道时「连接失败！请稍候几分钟再登陆 不便之处，敬请谅解」；`[PVF]` 本轮搜 `etc.chn.str`/`ui.chn.str`/`common.chn.str` 的「连接失败/请稍候」0 命中 → 来源未定位（可能客户端内嵌或其它资源） | `main.ts:811`「频道列表获取失败」、`:812`/`:823`「连接频道失败」/「频道登录票据已过期，请重新登录账号」、`:867` 创建角色失败、`:895`「进入游戏失败」等自造 | 连接失败/票据过期文案与 PC 不同；PVF 未找到原文 | P2（待证） | 先 profile 覆盖为 PC 实测文案（注明来源 t4 截图），来源待查；不臆造 PVF key | 文案对照；截图 |

> 关于版本驱动：所有上述文本最终应走「PVF `.str`/`.etc` → profile（版本覆盖）→ 本地兜底」三层；本报告的修法列均按此口径写。

---

## 4. 来源分类：哪些可 PVF 直接补、哪些需新组件/服务端/待证

| 层级 | 条目 | 说明 |
|---|---|---|
| **A. 可由 PVF `.str/.etc` 直接补齐（数据已在 PVF）** | GUIDE-01（`tutorial_text_6` 原文与 PC 截图一致）、GUIDE-02（`tutorialtip.etc` 25 条 + `tutorialtip_*` 文本）、GUIDE-03（`guide_text_*`/`guide_title_*`）、GUIDE-04（`tutorial_say_*`/`tutorialinfo_*`/`tutorialBook_*`/`tutorial_pvptext_*`）、NPC-01/03（`npc/*.npc` + `npc.chn.str`、任务对话 `quest.chn.str`，**文本已在用/已解析**）、QUEST-03/04（`quest.chn.str` name/condition/solve）、ERR-01（`game_server_msg_133` 候选，**原文带前缀需清洗**）、SYS-07（`game_server_msg_*`/`chn_game_server_msg_*`/`event_msg_*`、`chn_timesystemmessage.etc`、`chn_eventmessage.etc`）、SYS-08（candidates）、TIP-02（区域/副本名） | 先补 `HINT-API-01` 的读取 API；`.str` 表已预载（`pvfWorker.ts:830-843` 含 `etc`/`npc`/`ui`/`map`/`town`/`worldmap`/`equipment`/`stackable` 等），缺的是主线程入口 |
| **B. 需要新 UI 组件（PVF 有数据但无现成渲染）** | GUIDE-01 底部引导条（`!` 图标+深色条+文本+X）、GUIDE-02 `tutorialtip.etc` 图文提示框、TIP-01/TIP-05 黑底多行 tooltip、SYS-01/SYS-06 系统消息/聊天栏样式与队列（4/4/13 行限制、无滚动/时间/频道色）、GAIN-01 获得物品提示（形式待证）、SHOP-01/02 装备栏/商店结构、NPC-02 好感度行、NPC-04 分页/滚动 | 数据/证据到位后再做样式；PC 样式来自 t97 截图（如引导条、多行 tooltip）或后续实测 |
| **C. 需要服务端通知（或已发但 web 未渲染）** | SYS-02/03/04：0:12 分类 + 0:130 喇叭 + 0:65 私聊（**服务端已发，web 协议层已 decode，只差 main.ts 注册与渲染**，`protocol-ui` 存而不显）；SYS-09 深渊门票不足 0:12 文本与 1:15；ERR-04 1:15/1:16（服务端已有回包码）；ERR-01..07 失败回包（已接，缺文案/码表）；SYS-07 定时/活动广播**不是服务端发**（客户端本地调度，t96 §5.3 P2） | 0:12 通用文本通道无需新协议；缺的是**渲染与分类**，不是服务端 |
| **D. 无 PC 实测 / 无文案依据（如实标待证）** | GUIDE-05 引导触发状态机；ERR-01 的 `game_server_msg_133` 是否就是 PC 1:46 文案；ERR-02/03/04/06 具体 PC 文案；NPC-02 好感度数值来源/显示；NPC-05 对话窗口位置；COND-01/02/03 条件不足文案；GAIN-01 获得物品提示形式；SYS-06 聊天栏样式；SYS-10 连接失败来源；TIP-03 NPC 悬停；SHOP-02 是否同开装备栏；MENU-01 样式 | t97 未触发：聊天/系统消息/获得物品/条件不足；未进副本无掉落；引导仅观测一条 `tutorial_text_6` 常驻。**不得把读码推断写成 PC 事实** |

---

## 5. 分批实施建议

### 第一批（可独立落地，不依赖新的 PC 实测；建议 1 个批次/任务）

| 序 | 内容 | 覆盖 | 数据/文件 | 验收 |
|---|---|---|---|---|
| 1 | **PVF 字符串读取 API** | HINT-API-01 | `resourceManager.ts` 封装 worker `resolveString`（`pvfWorker.ts:1165-1168` 已有 op）；或 `pvfCatalog.getString(tableId,key)`（新 op `stringLookup`，复用已预载的 `stringTables`）；加 `STRING_TABLE = {Etc:4,Npc:8,Quest:11,...}` | 单测：`tutorial_text_6` →「请点击赛丽亚完成任务， 并接受奖励。」；`game_server_msg_133` 含「物品栏空间不足」；不存在的 key → null |
| 2 | **错误码/失败提示文案**：去掉「（错误码 N）」直出，1:46 背包满优先用 PVF 候选并清洗；1:48/1:50 进 profile 码表；`onStackableUsed` 接第三参；1:15/1:16 码表 | HINT-ERR-01/02/03/05/07、ERR-04（部分） | `protocol/errorText.ts`；`main.ts:1560-1580`、`:1134-1140`、`:1514-1521`；新增 profile 文案段 | 单测：4→含「物品栏空间不足」（或 profile 句）；19/22/0/0x16 文案可配；含「错误码」的 UI 文案 0 命中 |
| 3 | **底部引导提示条**（新组件） | HINT-GUIDE-01 | 新 UI（底部条：黄 `!` 圆图标+深色条+文本+右 `X`，按 t97 `state-04` 布局）；文本 `tutorial_text_*`（`_6` 即 PC 句）；触发先支持「配置/任务态」显示（状态机 GUIDE-05 待证） | 截图并排 `state-04`；单测读 `_6`；E2E 显示/关闭 |
| 4 | **赛丽亚 NPC 对话文本的核对与补全**（文本已来自 PVF，无需重写） | HINT-NPC-01（C）、NPC-03（任务对话）、NPC-04（截断/自造 Space）、NPC-02（好感度行，若数据可拿） | 核对 `getNpc(1)` 显示首条 = `npc.chn.str dialog_Ser_All_1`；把 `solveMsg`/`conditionMsg` 接进 `openNpcDialog`/`renderNpcDialogWindow`（数据 `pvfCatalog.ts:2490-2555` 已有）；标题加任务名；去自造 fallback/Space（按 t97 证据）；长文本不截断 | 单测：普通对话首条=PVF；任务态显示 `solve_message_11105`；截图对照 `state-05`、`state-12` |
| 5 | **（可并入或独立小批）0:12 分类修正 + 0:130 喇叭 + 0:65 私聊渲染** | HINT-SYS-02/03/04 | `main.ts:1703-1717` 按 `chatsystem.etc` 映射；注册 `onMegaphone`/`onWhisper`；喇叭进 horn 栏、私聊/公会/师徒进对应 tab；不依赖 t97 | 单测 type 0..12 归栏；单测 0:130→horn、0:65→对应 tab；WS 抓包 |

> 第一批交付顺序建议：`1（API）→ 2（错误码文案）→ 3（引导条）→ 4（NPC 对话核对/任务对话）`；第 5 项与 1–4 独立，可并行或作为第二个小批（改动在 `onChat`/回调注册，回归 WS/聊天栏）。

### 第二批（后续）

- **系统消息样式/来源审计**：HINT-SYS-01（删调试句、自造句迁 profile）、SYS-06（聊天栏滚动/样式，待 t97）、SYS-07（定时/活动广播解析+本地调度）、SYS-08（tab 文案/数据）、SYS-09（深渊 0:12）、SYS-10（连接失败文案 profile）、SYS-05（0:12 解析单测/实测）；**HINT-TOAST-01**（把单槽 `showToast` 换成 `notify(kind)` 队列组件，先解决覆盖，再按 t97 对样式）。
- **任务提示**：HINT-QUEST-01/02/04/05（toast 文案、任务面板标题/文案/标签/头像/气泡、任务图标样式对照）；NPC-06/07（面板入口/菜单）。
- **引导数据扩展**：HINT-GUIDE-02/03/04（tutorialtip 25 条图文、guide 103/61、tutorial_say 等）+ 状态机 GUIDE-05（等 t97）。
- **Tooltip / 商店 / 菜单对齐**：HINT-TIP-01..05（多行 tooltip、地图区域表 PVF、标记）、HINT-SHOP-01..03、HINT-MENU-01 样式。
- **本地化**：HINT-LOC-01 全量硬编码中文迁 PVF/profile；错误码/文案统一。
- **获得物品/条件不足**：HINT-GAIN-01、COND-01..03（待 t97 实测后校准）。
- **PVP 提示**：`etc/pvptip.etc` 12 条（本轮未单列 GAP；归入 GUIDE-04 的“后续”或另开条目——当前 `protocol-ui` 有 PVP 面板，无 pvptip 消费）。

---

## 6. 现有机制检查结果（任务第 4 点）

1. **`showToast` 单条覆盖**：`main.ts:762-765` 仅一个 `statusToast` 与 `statusToastTimer`，后写覆盖前写；`statusToastTimer` 每逻辑帧递减 1（`:1960` 处）；显示 `:3693-3698`（tx=320-tw/2, y=52, 宽=measureWidth(text,12)+24, 高=24 深底 + 描边，12px 金色文字居中，单行）。全 `main.ts` 共 **79 处调用**（不含定义），另有 `dungeonEngine.ts:2723/2754` 经 `onToast` 进入同一槽；**无队列/无图标/无淡入淡出/无音效**。→ HINT-TOAST。
2. **`pushSystemMsg` 仅少数硬编码**：全 src 共 **6 处调用**（`:596,597,598,1500,1711,1898`）：
   - `:596` "经验值加成"、`:597` "暂时关闭金币寄售系统。"、`:598-602` "PVF 引擎就绪：…(OPFS 命中 … 次)"（**调试信息显示在玩家系统栏，异常**）；
   - `:1500` 未读邮件（`您有 N 封未读新邮件…`）、`:1711` onChat（系统/公告）、`:1898` "已前往 [mapName]"；
   - 聊天框渲染 `:6143-6178`：sys 最近 4 行、horn 最近 4 行、chat 最近 13 行；`chatLogs` 上限 150。
   - PVF `game_server_msg_*`/`chn_game_server_msg_*`/`event_msg_*` 无任何读取。
3. **NPC 对话文本是否来自 PVF**：**是**。`npc/seria.npc`：`[name] <8::name_1915>`→「赛丽亚·克鲁敏」、`[field name] <8::field_name_3540>`→「赛丽亚」、`[quest speech] <8::quest_speech_3545>`→「愿精灵的光芒照耀您……」、`[dialog]` 5 条 → `<8::dialog_Ser_All_1..5>`→中文（首条「您好！ 我叫赛丽亚。 我来这里， 是为了帮助那些有困难的冒险家。…」）。`pvfCatalog.ts:1057 getNpc` 的 `readPvfText(np, true)` 解析链接；`parseNpc :1152-1170` 取 `[dialog]` 第 6 行并去 `<npc::N>`；本轮 python 模拟该逻辑得 5 条且首条与 PC `state-12` 截图一致。**不是占位/自造**；自造的只有：无 dialog 时的 fallback（`main.ts:6031`）与售货机 `customText`（`:2530`）。真正的缺口是任务态对话/好感度行/任务名标题/5 行截断（NPC-02/03/04）与菜单项（NPC-06/07）。
4. **PVF 文本 API/预载现状**：`pvfWorker.ts:813-853 preloadCoreStringTables` 预载 `town/map/npc/etc/ui/char/region/worldmap/equipment/stackable` 相关表（含 `etc/etc.chn.str`）；`:855-865` 解析 `key>value`；`:867-876` 懒加载其它表；`:878-894` 只做 `<n::key>` 文本替换；`:1165-1168` `resolveString` op。**`resourceManager.ts` 未封装 `resolveString`（grep 0）**，`pvfCatalog` 也没有 `getString`；`main.ts:3945-…` 读 `etc/jobexplanation.etc` 的用法是 `readPvfText(...,true)` 整篇读取。
5. **`onChat`（0:12）现状**：`main.ts:1703-1717`，分类如 §3.5 SYS-02；发送端 `1_17_CHAT.js:23` 透传 type；`gm.noticeBody` type=0 actor=0 → 系统栏（正确）。`0:130`/`0:65` 到 `dispatch.ts` 已解码但 main 未注册（SYS-03/04）。
6. **未读资源**：`etc/tutorialtip.etc`（25 条）、`etc/chatsystem.etc`、`etc/chn_timesystemmessage.etc`（23 条）、`etc/chn_eventmessage.etc`、`etc/pvptip.etc`（12 条）、`etc.chn.str` 的 `tutorial_text_*`/`tutorialtip_*`/`tutorialinfo_*`/`guide_*`/`tutorial_say_*`/`tutorialBook_*`/`game_server_msg_*`/`chn_game_server_msg_*`/`event_msg_*`/`pvp_tip*` 全部未读（grep 0 命中，除 `profileData.ts` 的 `tutorialDungeonId` 字段名）。

---

## 7. 统计与限制

- **条目总数 54 条**（脚本从 md 表首列实测）：**P0 2 条**（`HINT-API-01`、`HINT-GUIDE-01`）、**P1 22 条**、**P2 25 条**、**C 已核实/已实现 5 条**（`HINT-NPC-01`、`HINT-QUEST-03`、`HINT-QUEST-05`、`HINT-GAIN-03`、`HINT-MENU-01`）。按类别（§3 分节）：基础设施/本地化 3（含 TOAST）、引导 6、NPC 8、任务 5、系统消息/聊天 10、失败回包 7、条件不足 3、获得物品 3、悬停 tooltip/地图 5、商店 3、菜单 1。
- **证据来源**：t97 十张实测截图（已逐张打开：state-04/05/08/11/12/15/29/21/23）；t96 §5 + `docs/verify/t96/probe-result.json`；`game-files/ch12/Script.pvf`（`pvf_reader.py` 只读，本轮实际读取 `etc/etc.chn.str`、`npc/npc.chn.str`、`npc/seria.npc`、`npc/seria_tutorial.npc`、`etc/tutorialtip.etc`、`etc/chatsystem.etc`、`etc/chn_timesystemmessage.etc`、`etc/chn_eventmessage.etc`、`etc/pvptip.etc`、`quest/quest.chn.str`、`string.lst`）；服务端 `scripts-ch12/{lib/gm.js,gmcmd.js,lib/social.js,lib/dungeon.js,lib/tower.js,lib/drops.js,channel/1_17_CHAT.js}`（只读）；当前 TS（§0 哈希）。
- **容差/口径**：`etc.chn.str` t96 probe 计 1,737 条，本轮按 `key>value` 去重得 1,772 key（未深究差异）；`npc.chn.str` 本轮去重 2,188 key（t96 2,127）；`tutorialtip.etc` 25 条 `[no]`（t96 记「100+ 条」为本轮不采用的口径，以实测 25 为准）；`chn_timesystemmessage.etc` 23 条；`chn_eventmessage.etc` t96 记 19 条有效，本轮行正则命中 40（未逐行核，正文用「19 条有效」的 t96 口径）。
- **限制**：未运行动态测试/浏览器；t97 未触发聊天/系统消息/获得物品/条件不足/副本内提示（无掉落、无进副本）→ 这些项均为**待证**；t97 只观测到引导条 `tutorial_text_6` 常驻，引导触发状态机未证；PC 样式/位置/时长（toast、对话窗、tooltip、商店、聊天栏）仅凭截图量测，未逐像素核对；`quest` 对话/好感度数值来源未定位；`main.ts`/`pvfCatalog.ts` 在审计期间被并行任务改动（06:14–06:15），行号以 §0 快照为准。
- **产物**：`docs/audit/prompt-hint-gap-2027-01-02.md`（本文件）、`docs/audit/prompt-hint-gap-2027-01-02.json`（54 条机器可读，schema `t109-prompt-hint-gap/1`）。
