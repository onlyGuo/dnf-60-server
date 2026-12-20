# 副本 / 战斗 / 组队协议脚本

本文说明副本、战斗、组队相关的 JS 脚本：协议格式、流程时序、规则来源、存档约定和尚未确认的字节格式。基础约定（目录结构、公共库加载、存档模型）见 `docs/SCRIPTS.md`，PVF 目录接口见 `docs/PVF_CATALOGS.md`。

字节格式依据：
1. C# 服务端 `game-server/src/Logic/Handlers/ChannelServerHandler.cs`（已在 DNF_test.exe 上逐包验证），**第一依据**；
2. A12 C++ 服务端（DNF60A12-Server），补充 C# 没有的逻辑（准入检查、组队、复活校验、任务击杀计数、死亡之塔/祭坛外壳、P2P 中继）。两者冲突时以 C# 为准，在脚本注释与下文注明。

## 1. 文件

| 文件 | 内容 |
| --- | --- |
| `lib/dungeon.js` | 运行状态 `s.data.dg`、15/16/40/48/45/142/75 流程、回城、权限、通关记录、组队跟随、给物品模块的查询（`runInfo` / `canUseItem`） |
| `lib/combat.js` | 42 击杀 / 可破坏物、经验、清房事件、43 死亡、44 复活币、204 剧情暂停 |
| `lib/drops.js` | 击杀掉落、任务道具直入背包、46 拾取、50 副本内丢弃 |
| `lib/settlement.js` | 49 评分、0:35 结算、72/73/74 翻牌与定时器 |
| `lib/party.js` | 队伍表（`server.sharedGet`）、10/11/12/13/14/131、0:9/0:7/0:8/0:10/0:11 |
| `lib/mentor.js` | 79/80/81 师徒（简化） |
| `lib/tower.js` | 169 死亡之塔阶段 |
| `lib/altar.js` | 274/277 无限祭坛外壳 |
| `lib/relay.js` + `event/udp.packet.js` | UDP NAT 探测与 P2P 中继 |
| `lib/quests.js`（追加） | `huntKill`、`clearDungeon`，`progress` 增加击杀抵消 |
| `channel/1_<id>_<名称>.js` | 15、16、40、42、43、44、45、46、48、49、50、72、73、74、75、142、169、204、274、277、10、11、12、13、14、79、80、81、131、227 |

未新增数据库表：通关记录用 V1 已有的 `character_dungeons`（`max_difficulty` / `clear_count` / `best_rank` / `best_time_ms`），回城点用 `characters.last_dgn_*`，师徒关系用 `ch.kv 'mentor'`。因此没有 `V3__dungeon.sql`。

## 2. 单人副本时序

```
客户端                                   服务端
15 START_GAME                 →  记录回城点 ch.lastDgn*（normalizeVillage + safeReturn）
                              ←  1:15 {0, 0x15}
                              ←  0:9 单人队伍   0:26 {房主 0}   0:27 进入选择界面
16 SELECT_DUNGEON(id,难度,模式) →  准入检查 → pvf.dungeons.buildInstance
                              ←  1:16 {1}
                              ←  0:9   0:26   0:27   0:28 {副本, 难度, 0, BossX, BossY, FF, FF}
                              ←  0:36 首房扣 1 疲劳（教程/不耗疲劳副本不扣）  [0:21]
                              ←  0:29 起点房怪物
                              ←  0:2 属性（健康度临时写 100，隐藏城镇专用的虚弱图标）
40 FINISH_LOADING             ←  1:40 {1}   0:30   [已清理的非 Boss 房 0:225]
42 DIE_MONSTER(objId)         ←  1:42 {1}   0:38 清尸+掉落   [0:14 任务道具]   0:37 经验   0:21
                                  最后一只：普通房 0:225；Boss 房（或无 Boss 房副本全部清空）0:31
46 GET_ITEM(objId)            ←  0:39（尾部 u32 0）  [0:14]   1:46 {1}
48 MOVE_MAP(x,y)              ←  [0:36 首次进入]  0:26  1:48 {1}  0:29  [已破坏的可破坏物 0:38 …]  [0:225]
49 SET_PLAY_RESULT            ←  1:49 {1}   0:37 通关经验   0:35 结算   [0:5 难度解锁]  [1:35 通关任务]  [0:14 通关任务道具]
72 SCORE_SCROLL_STATE         ←  1:72 {1}
73 CARD_SELECT_RIGHT_STATE    ←  1:73 {1, 1, FFFF×3}      → 3950ms 定时：免费卡未翻则随机翻 1:74，然后 60s 自动回城
74 SELECT_CARD(类型,下标)       ←  1:74      （黄金卡扣费后 0:13；两张都翻开 → 60s 自动回城）
75 EPLP_COMMAND(1, 指令)        ←  1:75 {1, 1, 指令}
     指令 0 再次挑战：结束运行，客户端自行重发 16
     指令 1 选择其他地下城：结束运行，750ms 后 ← 1:15  0:9  0:26  0:27（问题 #8）
     指令 2 返回城镇：1 秒后回城（含 0:5）
142 LEAVE_DUNGEON_SELECT      ←  回城
45 GIVEUP_GAME                ←  1:45 {1}  [虚弱 10]  回城
```

回城（C# ReturnToSavedDungeonTown）：`0:9` 解散（组队时为模式 2 队伍信息）→ 位置改为 `ch.lastDgn*` 的安全坐标 → `0:24`（town.enterTown）→ `0:2` 外观 → `0:2` 属性 → `0:33` 虚弱 → `0:36` → `0:19` → `0:13` → [`0:5`] → 强制 `0:21` → `0:136`，然后 `town.join` 恢复城镇多人同步。

## 3. 协议格式

### 上行（cls=1）

| 号 | 载荷 | 回包 |
| --- | --- | --- |
| 15 | 空 | `{0, 0x15}`（A12：0x15 为空分支，不弹疲劳提示） |
| 16 | u16 副本 + u8 难度 0..3 + u8 模式（A12，1 深渊） | 成功 `{1}`；条件不符 `{0, 8}`；疲劳不足 `{0, 0x16}` 并补 `1:15 {0, 0x16, 座位}`（A12） |
| 40 | 空 | `{1}` |
| 42 | u16 objId + u16 击杀者 + … + body[20] 贡献行数 n（每行 10 字节）+ body[26+10n] 标志（1 = 可破坏物，objId 为对象模板） | `{1}` |
| 43 | u16 x + u16 y | `{1}` |
| 44 | u16 目标 actor（A12；C# 固定复活自己） | `{1, u16 actor}`；无复活币 `{0, 2}`；不在副本/未死亡 `{0, 19}`（A12） |
| 45 | 空 | `{1}` |
| 46 | u16 objId + 8 字节 + i16 x（偏移 10）+ i16 y（偏移 12） | `{1}`；背包满 `{0, 3}` |
| 48 | u8 x + u8 y | `{1}`；不相邻/不存在 `{0, 19}`（A12） |
| 49 | 偏移 12 u32 队伍分、20 u16 评分码（取低字节）、24 u32 个人分 | `{1}` |
| 50 | i16 x + i16 y + u8 页签 + u16 槽位 + u32 数量 + u8 标志 | `{1, 页签, u16 槽位, u32 数量}`；`{0, 0}` |
| 72 / 73 | 空 | 72 `{1}`；73 `{1, u16 1, u16 FFFF ×3}` |
| 74 | u8 类型（0 免费 1 黄金）+ u8 下标 | `u8 1 + 4×(u8 免费归属 0/FF, u8 黄金归属 0/FF, 黄金卡选中时 u8 2 + [u32 0, u32 金币] + [u32 物品, u32 数量]，否则 u8 0)` |
| 75 | u8 动作（1 确认 2 悬停）+ u8 指令 | `{1, 动作, 指令}` |
| 142 | 空 | 无（直接回城） |
| 169 | u8 阶段 | `{1}` / `{0, 19}` |
| 204 | u8 暂停 + u8 阶段 | 无，发 `0:183 {u16 actor, u8 暂停}` |
| 274 | u8 数量 + N×u16 uid | 无 |
| 277 | 空（全 0） | 无，发 `0:229 {u8 回合, u32 倒计时}` |
| 10 | u16 目标 actor + u8 类型 + u32 参数 | `{1}` / `{0, 错误, 类型}` |
| 11 | u16 邀请方 actor + u8 类型 + 4 字节 + u8 标志（0x83 拒绝） | 接受 `{1, u16 actor, u8 类型}`；拒绝 `{0, 0, 类型}` |
| 12 | u8 标题（0 时后跟 u32 长度 + 队名）+ u8 人数上限 + 2 字节 | `{1}` / `{0, 错误}` |
| 13 | 空 | `{1}` / `{0, 错误}` |
| 14 / 131 | u8 座位 | `{1}` / `{0, 错误}` |
| 79 / 81 | u32 长度 + 角色名 | 79 `{1, 名字}` / `{0, 名字, 错误}`；81 `{结果, 名字}`（未确认） |
| 80 | u8 决定 | `{1, 身份, 等级, 名字}` / `{0}` |
| 227 | u16 类别 + u16 + u16 | 无，只记日志 |

组队错误码（A12）：3 对方不在线、4 满员、8 不是队长、18 已有队伍/已有邀请、19 无效（含副本中操作）。

### 下行（cls=0）

| 号 | 格式 | 来源 |
| --- | --- | --- |
| 0:9 | u16 1 + u16 队伍号 + u8 模式 + [模式 0/1：u8 标题 + u8 人数上限] + [模式 0/2：4×(u16 actor/FFFF, u8 0) + u8 队长座位]；模式 3 解散 | C# SendPvePartyInfo / SendDisbandPveParty；分模式省略字段按 A12 |
| 0:26 | u8 房主座位 | C# |
| 0:27 | u32 0 + u8 1 + u8 0 + u8 人数 + N×u16 actor + u8 0 + u32 0 | C# SendEnterDungeon（多人部分为推断） |
| 0:28 | u16 副本 + u8 难度 + u8 迷宫 0 + u8 BossX + u8 BossY + u8 FF + u8 FF | C# |
| 0:29 | u8 x + u8 y + u32 12345 + u8 0 + u8 模式（1 首访/未清 2 已清）+ u16 地图 + u8 数量 + N×12 字节（u16 0, u8 精英, u8 刷怪序号, u16 objId, u16 怪物, u8 等级, u8 角色 0..3, u8 0, u8 0）+ u8 0 + u8 0 | C# SendEnterRoom |
| 0:30 | 空（Java 自动补 4 字节 0，与 A12 的 4 字节体一致） | C# / A12 |
| 0:31 | 空 | C#：Boss 死亡请求评分，绝不能在进房时发 |
| 0:32 | u16 actor + u8 0（死亡） | C# |
| 0:35 | 见 `lib/settlement.js sendClear` 注释（每张卡 2 条记录） | C# SendClearDungeon |
| 0:38 | u16 objId + u8 掉落数 + N×(u16 掉落 objId, u32 物品 0=金币, u32 数量, u16 耐久, u8 0, u16 0, u16 FFFF) + u8 0 + u8 FF + u8 0 | C# |
| 0:39 | u16 掉落 objId + u16 actor + 金币：4×(u8 标志, u32 金额 [, 第一条后 u8 0])；物品：u8×4 0 + u16 actor + u16 槽位 + u8 0；最后 u32 0 | C#（尾部 4 字节防 sub_C306B0 下溢；Java 的 notify-padding 另补 4 字节，共 8 字节 0） |
| 0:225 | u8 x + u8 y + 4×u8 0 | C# |
| 0:7 | u16 邀请方 actor + u8 0 + u32 参数 + u16 疲劳 + u16 健康度 | A12 PartyRegistry::Invite |
| 0:8 | u16 应答者 actor + u8 0 + u32 邀请方 actor | A12 |
| 0:10 | u8 座位 + u8 0 | A12 |
| 0:11 | u8 数量 + N×(u16 actor, u32 内网 IP, u32 外网 IP, u16 端口, u32 账号, u8 NAT, u32 MTU, u8 健康度) | A12 BuildPeerAddresses |
| 0:3 | u8 人数 + N×(u16 actor, u8 1) | A12 BeginSelection |
| 0:183 | u16 actor + u8 暂停 | A12 |
| 0:229 | u8 回合 + u32 倒计时 | A12 |

## 4. 规则来源

| 规则 | 实现 | 来源 |
| --- | --- | --- |
| 难度超过已解锁 | 降到已解锁的最高难度 | C#（A12 直接拒绝，以 C# 为准） |
| 准入 | 等级 ≥ `[minimum level]`、worldmap `[dungeon]` 前置任务已接或已完成（-1 无条件）、任务解锁的隐藏副本 `flags 'dungeon_open'` 直接放行（问题 #15）、疲劳、门票（古代副本受 `dungeon_tickets.ini Ancient` 控制，`requiredItemConsume` 时扣除）；GM 不检查 | A12 Handle_SELECT_DUNGEON / dungeonQuestAccess / DungeonTicketPolicy |
| 首次进入房间扣 1 疲劳 | `room.visited`；教程与 `usesFatigue=false` 不扣 | C# ConsumeRoomFatigueIfNeeded + A12 dungeonUsesFatigue |
| 换房相邻 | 任一侧有朝向对方的门 | A12（C# 不检查） |
| 可破坏物 | `pvf.dungeons.passiveObjectTemplate(body)`；不是存活怪物的 objId 也当作可破坏物；记录到 `Room.destroyedObjects`，回到房间重放 0:38（问题 #10） | C# |
| 重复上报已死怪物 | 只回 ack，不当作可破坏物 | 本实现（避免 C# 把重复上报误记为建筑） |
| 掉落 | `pvf.monsters.rollDrops`；任务道具与任务 `[monster reward item]` 直入背包并发 0:14；教程不掉落 | C# |
| 击杀经验 | 教程 15；否则 `pvf.dungeons.monsterExp`，`ch.kv 'cofPoints'` 时 `applyCofPenalty` | C# |
| 评分加分 | 普通 +320、Boss +1500（`inst.totalScore`，客户端没报分时使用） | C# |
| Boss 清屏 | 击杀 Boss 时清掉 Boss 房剩余小怪（各发 0:38） | C# |
| 任务击杀计数（问题 #12/#16） | `quests.huntKill`：`[int data]` 每 4 个一组 [副本, 最低难度, 怪物, 数量]，服务端扣减 9 位剩余数并写库；客户端随后对同一击杀上报的 35 号递减用 `s.data.questKillCredit` 抵消，不重复扣 | A12 AdvanceQuestObjective（C# 只靠客户端 35 号） |
| 评分码 | `NormalizeClearRankCode` | C# |
| 通关经验 | `pvf.dungeons.clearExp(基准等级, 难度, 经验倍率, 评分码)` | C# |
| 难度解锁 | 普通 → 冒险；冒险 B（55）以上 → 勇士；勇士 S（85）以上 → 王者 | C# SendClearDungeon（未用 DungeonRules.UnlockedDifficulty） |
| 翻牌 | 免费卡在 0:35 时预先入包，奖励金币 80+40×基准等级；黄金卡费用 `goldCardCost`，附带金币 100+50×基准等级；3950ms 自动翻牌，60s 自动回城 | C# |
| 通关任务 | `[clear map]` / `[condition under clear]` 且 `[int data][0]` 为本副本 → trigger 置 0 并回 1:35；`[clear reward item]` 每次运行每任务一次 | C#（每任务一次取自 A12） |
| 放弃虚弱 | 6 级以上、非教程、Boss 未死、当前房间有怪物、副本非 `[weakness exempt]` → 健康度 10，重启城镇恢复定时器 | C# + A12 weaknessExempt |
| 复活币 | 只有死亡后能用，扣槽位 1，数量为 0 时保留行（避免 ensureCoins 重新补 10），补发 0:14 | A12（C# 不检查死亡） |
| 进副本隐藏虚弱图标 | 进入时 `s.data.inDungeon = true`（lib/fatigue 不发 0:33/0:4），属性包临时用健康度 100；回城时置 false 并强制 0:33（问题 #1） | C# |
| 选择其他地下城 | 75 指令 1 后 750ms 打开选择界面；客户端自己补发的 15 被忽略一次；回城时复位该标志（C# 只在 16 复位，会导致之后城镇里的 15 一直被忽略） | C#（复位为本实现修正） |
| 教程副本 | `pvf.etc.tutorialDungeonId()`（10000）：不检查准入、不扣疲劳、不掉落、经验 15、清空不发 0:31，等待客户端 153 flag 31，由 `lib/tutorial.finish` 回赛丽亚房间 | C# |

## 5. 存档约定

| 数据 | 位置 | 说明 |
| --- | --- | --- |
| 副本运行（实例、掉落、翻牌、死亡、队伍跟随） | `s.data.dg` | 会话临时，断线丢弃 |
| 是否在副本 | `s.data.inDungeon` | lib/proto `inDungeon(s)`、lib/fatigue 依据它抑制虚弱包 |
| 是否在选择界面 | `s.data.inSelect` | 组队操作据此拒绝 |
| 副本定时器 | `s.data.dgTimers`（card / eplpWait / eplpReturn / afterClear） | |
| 掉落物编号 | `s.data.nextDropObj` | 从 1000 起（C#） |
| 击杀抵消额度 | `s.data.questKillCredit[任务][行]` | |
| 经验、等级、SP、金币、物品 | `characters` / `character_items` | lib/exp、lib/inventory |
| 疲劳 | `characters.fatigue_used` | lib/fatigue.consume |
| 虚弱 | `characters.stamina / stamina_updated_at` | |
| 回城点 | `characters.last_dgn_village / area / x / y` | 15 时记录 |
| 通关进度 | `character_dungeons`：`max_difficulty` 已解锁最高难度、`clear_count` 通关次数、`best_rank` 最高评分码（30..105）、`best_time_ms` 最短通关毫秒 | 首次进入普通副本时写 `max_difficulty=0` |
| 任务击杀计数 | `character_quests.progress` | |
| 师徒 | `ch.kv 'mentor'` = `{upper:{cid,name,level}|null, lowers:[…]}` | |
| 队伍、邀请、P2P 地址、中继登记 | `server.sharedGet('party.p.<id>' / 'party.of.<角色>' / 'party.inv.<角色>' / 'net.addr.<会话>' / 'relay.a.<账号>')` | 内存，不持久化 |

## 6. 组队

队伍表放在 `server.sharedGet`（JSON 复制，跨业务线程）。读取时自动清掉已断线或换角色的成员并顺延队长。

- 组队进副本：队长 16 时生成唯一的副本实例；向每个队员 `server.post(队员, 'dungeon', 'followEnter', …)`，队员线程收到与队长相同的 1:16/0:9/0:26/0:27/0:28/0:29，并按自己的存档扣疲劳。
- 队员的 42 / 46 / 48 通过 `dungeon.forwardToLeader` 转到队长线程（`memberPacket`，只接受本次副本的队员）；0:38/0:225/0:31/0:39 由队长线程发给全体；击杀经验与任务计数 `post` 回各成员线程（`combat.grantKill`）；拾取由队长判定归属，物品在拾取者线程入包（`drops.grantPickup`，背包满时归还掉落）。
- 49 结算在各自线程按自己的状态计算（基准等级、经验倍率由队长传过来）。
- 队长放弃 / 回城时队员一起回城（A12 partyReturnTogether 的简化）。

## 7. UDP（udp.packet）

- NAT 探测：1 字节 `1` 或 `5` → 7 字节 `[2, IP×4（主机序低字节在前）, 端口×2]`。A12 对 `5` 从第二个端口回复以判断 NAT 类型；本服务端只有一个 UDP 端口，从同一端口回复。限流每秒每 IP 32 个、总计 256 个。
- 中继：帧头 `u16 类型 + u16 长度 + u32 源账号 + u32 目标账号`。类型 0 登记（源账号必须在线）；类型 1 转发给目标账号最后登记的地址，前两字节改为 `3, 0`。A12 的中继是 TCP 长连接，这里沿用同一帧格式走 UDP。

## 8. 未确认 / 未完成

| 项 | 状态 |
| --- | --- |
| 0:27 多人格式 | 按 C# 单人格式推断人数与 actor 列表，未实机 |
| 0:9 分模式字段 | 字段宽度按 C#，模式 1/2/3 省略字段按 A12；A12 标题 0 时的队名字符串没有下发 |
| 组队 P2P 地址 | 0:11 需要 2 号 SET_IP 登记地址（`party.registerPeerAddress(s, pkt)`），2 号协议不在本模块范围，目前不会发 0:11 |
| 组队加载同步 | A12 等全员 40 后统一发 0:30；这里每人收到自己的 0:30 |
| 组队准入 | 只检查队长的等级/任务/疲劳，A12 检查全员 |
| 组队经验加成 | A12 `[party user number exp bonusrate]` 未用，0:37 的队伍加成字段为 0 |
| 10/11 类型 2（决斗邀请） | 回 `{0, 19, 2}`；类型 1 交给 `lib/trade.handlePeer` |
| 44 复活 | 只按 C# 回 1:44；A12 另发 `0:32 {actor, 1}` 复活通知，未发送（避免与客户端 0x417F16 的复活重复） |
| 角色死亡超时 | A12 死亡 10 秒（塔 5 秒）未复活自动回城，未实现（客户端倒计时结束会发 45） |
| 深渊模式（16 模式 1） | 按普通副本处理，没有深渊入场/掉落 |
| 死亡之塔 | 只有 169 阶段状态机；换层 0:155、排行 0:156、奖励 0:157 未移植 |
| 无限祭坛 | 只有 277 倒计时与 274 计数；波次 0:224、结算 0:222/0:223 未移植，倒计时固定 5000ms |
| 0:35 黄金卡入包 | C# 黄金卡物品在 74 时入包并发 0:13；免费卡在 0:35 时入包但不发 0:14（客户端从 0:35 的预发放字段更新），保持 C# |
| 81 回包 | 格式按 79 推断 |
| 师徒规则 | 等级高者为上级；A12 MentorDefinitions（等级差、经验表）未移植；对方离线时只删除自己一侧 |
