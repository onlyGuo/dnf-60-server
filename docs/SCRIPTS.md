# 协议脚本与公共库说明

本文说明 `src/main/resources/scripts/` 下的内置 JS 脚本（GraalJS 执行）：目录结构、公共库接口、协议清单、存档模型约定、与 C# / A12 参考实现的差异，以及新增协议的方法。API 手册见 `scripts/_typings/dnf-api.d.ts`。

字节格式依据：
1. C# 服务端（`D:\DNF\国服\地下城与勇士\game-server\src\Logic\`，已在 DNF_test.exe 上逐包验证），**字节格式与时序的第一依据**；
2. A12 C++ 服务端（DNF60A12-Server），补充 C# 没有的逻辑（城镇多人同步、查看他人、键位等）。两者冲突时以 C# 为准，并在脚本注释中注明。

## 1. 目录结构

| 目录 | 内容 | 文件名约定 |
| --- | --- | --- |
| `scripts/bridge/` | 网关（7000~7004）协议，`@scope bridge`、`@cls 0` | `0x0B_HANDSHAKE.js` |
| `scripts/channel/` | 频道协议，`@scope channel`、`@cls 1` | `1_4_SELECT_CHARACTER.js`（cls_id_名称） |
| `scripts/lib/` | 公共库，`@kind library`，`module.exports = {...}` | `inventory.js`（`require('inventory')`） |
| `scripts/event/` | 事件脚本，`@kind event`，`@name` 为事件名 | `channel.connect.js` |

文件头元数据（必须在前 39 行内，每项一行）：`@kind`、`@scope`、`@cls`、`@id`、`@name`、`@title`（中文名）、`@category`、`@desc`（用途、请求格式、回包、注意事项）。服务端启动时把缺失的内置脚本导入 `scripts` 表；库中内容未被人改过的旧内置版本会自动升级到新内置版本（`ScriptStore.init`）。控制台修改后的脚本不会被覆盖，可用“恢复内置版本”。

## 2. 公共库

库之间可能互相引用，库内部一律在函数体里 `require(...)`（延迟引用），避免循环依赖时拿到不完整的 exports。

### proto — 协议常量与工具
| 导出 | 说明 |
| --- | --- |
| `C2S` | 频道上行协议号（A12 `ClientCommand` 名称；`USE_ETC_ITEM`=32、`SAVE_GAME_OPTION_2_CN`=235、`TELEMETRY_39/41/133` 等为 DNF_test.exe 特有） |
| `S2C` | 下行通知号（A12 `ServerNotification`；A12 只有编号的按 C# 语义命名：`STAMINA_TICK` 4、`DUNGEON_CLEAR_LIST` 5、`STAMINA` 33、`EXP_UP` 37、`UNLOCK_INPUT` 136、`COMIC_CUT` 176、`GM_AUTH` 252、`ITEM_LOCK_LIST` 270 等） |
| `BRIDGE` | 网关协议号（0x0B/0x0C、0x05/0x06、0x09/0x0A、0x11/0x12、1） |
| `FRAME` / `JOB_NAMES` / `GRADE_SEEDS` / `NO_SLOT` | 帧类型、职业中文名、品级种子 [50,250,550,850,999]、空槽 255 |
| `actorId(characterId)` | 网络上的 16 位角色编号（C# `(ushort)characNo`） |
| `unixNow()` / `randomHex(n)` | 时间、随机十六进制 |
| `gbkFixed(w,s,width)` / `asciiFixed(w,s,width)` / `readLenStr(pkt,max)` | 定长 GBK/ASCII 串、读 u32 长度串 |
| `obfuscate(data)` / `zlibFrame(cls,id,plain)` | 下行混淆；组 C# 角色列表用的 zlib 帧（头 78 9C、不补尾 0），用 `s.raw` / `RemoteSession.raw` 发送 |
| `inDungeon(s)` | 是否在副本（`s.data.inDungeon`，由副本脚本维护） |

### charstats — 角色属性块
| 导出 | 说明 |
| --- | --- |
| `statBlob(ch)` | 87 字节属性块：`pvf.jobs.stats(...).statBlob(stamina, bonusStr..)` + `extraBonus` |
| `extraBonus(ch)` | ×10 定点加成：`ch.kv 'stoneBonus'`（属性石）+ `ch.kv 'equipBonus'`（装备加成预留） |
| `BLOB` / `blobField(blob, field)` / `baseFour(ch)` | 偏移表、读字段、基础四维 |
| `buildStats(ch, mode)` / `send(s)` | 0:2 mode 1 属性包（C# SendCharacStats）及发送 |
| `buildInspection(ch)` / `sendInfoTo(s, targetSessionId, mode)` | GET_USERINFO mode 0/1/3 的回包（可经 `post` 在被查询方线程执行） |

### charlist — 角色列表
| 导出 | 说明 |
| --- | --- |
| `ordered(accountId)` | 账号角色（display_order, slot, id），SELECT/DELETE 的下标以此为准 |
| `build(s, mode)` / `frame(s, mode)` / `send(s, mode)` | 0:2 列表：mode 2 选角界面、mode 0 当前角色外观（外观 = space 3 穿戴栏） |
| `writeRecord(w, mode, index, c, worn)` | 单条记录（C# SendCharacList 字段） |

### inventory — 背包与物品
| 导出 | 说明 |
| --- | --- |
| `SPACE` / `SLOTS` / `COIN_ITEM` | 空间与槽位常量（见第 4 节） |
| `toClientRows(s)` | 主背包客户端行（含虚拟 slot 0 金币、slot 1 复活币） |
| `sendFull(s)` | 0:13 全量（静默，金币变化也用它） |
| `sendDelta(s, rows)` | 0:14 增量（弹“获得”提示；`{slot, itemId:0}` 表示清空） |
| `addItem(s, itemId, count, opts)` / `addItems(...)` | 放入物品（C# AddInventoryItem 规则，装备满耐久、`opts.upgrade`、`opts.grade` 缺省 4 最上级）；背包满返回 null / [] |
| `removeItem(s, space, slot)` / `removeCount(s, itemId, n)` / `countOf(s, itemId)` | 删除一格 / 按编号扣数量（返回 consumed、changed）/ 计数 |
| `addGold(s, delta)` / `gold(s)` | 金币增减（只存在 `characters.gold`） |
| `firstEmpty(ch, a, b)` / `rangeOf(itemId)` / `isEquipment` / `wireCount` / `writeRow` | 工具 |
| `ensureCoins(ch)` / `sendLockList(s)` | 复活币行、0:270 物品锁列表 |

### skills — 技能
| 导出 | 说明 |
| --- | --- |
| `sendSkillList(s)` | 0:19：u16 SP + u8 数 + (槽位, 技能, 等级) + u8 0 |
| `grantDefaultSkills(ch)` | 新建角色默认技能（含后跳 169，slot 255；问题 #6） |
| `normalize(ch)` | 选角自愈：补默认技能、169 移出技能栏、重复槽位重新分配 |
| `learn(s, skillId)` | 学技能（转职上限、前置、需求等级、SP；`pvf.jobs.assignLearnSlot` 分配槽位，问题 #7） |
| `swapSlots(ch, a, b)` / `grant(ch, list)` / `list` / `occupied` | 交换技能栏、转职发技能（`assignGrantSlot`） |

### quests — 任务
| 导出 | 说明 |
| --- | --- |
| `sendQuestList(s, force)` / `sendEmptyList(s)` | 0:21（`pvf.quests.availableIds`；集合未变且非 force 不发） |
| `accept` / `progress` / `abandon` | 接受（初始 trigger、[depend give item]、隐藏副本解锁）/ 进度 / 放弃 |
| `completeCore(s, q, sel, rep)` / `complete(...)` / `completeAll(s)` | 完成：奖励、1:36、0:37、升级刷新、强制 0:21（问题 #11/#14） |
| `linkedDungeon(q)` / `unlockDungeon(ch, id)` / `sendDungeonList(s)` | 隐藏副本解锁持久化与 0:5（问题 #15） |
| `normalize(ch)` / `selectSlots(ch)` / `activeIds` / `clearedIds` / `availableIds` | 选角整理、选角包任务槽、查询 |

### exp — 经验
`addExp(s, n, opts)`（升级、SP、0:37，返回升级数；`opts.silent` 只改存档、`opts.noExpPacket` 不发 0:37）、`sendExpUp(s)`、`afterLevelUp(s)`、`normalize(ch)`。

### town — 城镇与多人同步
`enterTown(s, v, a, x, y, dir)`（0:24 + 0:23 广播）、`move(s, x, y, dir, speed)`（0:22）、`join(s)`（选角后与同频道玩家互换 0:2/0:3）、`leave(s)`（0:6）、`sendToArea(s, id, body, includeSelf)`、`loginSpawn(ch)`（赛丽亚房间出生点）、`sendIdentityTo(s, targetId)`、`presenceOf(sessionId)`、`isPrivateArea`、`userArea`、`userState`。

### fatigue — 疲劳与虚弱
`sendFatigue(s)`（0:36）、`dailyReset(s, push)`、`consume(s, n)`、`sendStamina(s, force)`（0:33，副本中不发，问题 #1）、`recoverByTime(ch)`、`setStamina(s, v)`、`startTownTicker(s)` / `stopTownTicker(s)`（30 秒 +10%，0:4）、`recoverWithGold(s)`、`maxOf(ch)`。

### gm — GM 操作（Web 控制台调用，签名固定）
`giveItem(s, characterId, {itemId,count,upgrade,grade})`、`removeItem(s, characterId, {space,slot})`、`completeQuest(s, characterId, {questId})`、`syncCharacter(s, changedFields)`、`syncAccount(s)`、`broadcast(null, message)`、`onMail(s)`；另有 `sendAuth(s)`（0:252）、`revokeAuth(s)`、`verifyToken(null, token)`、`noticeBody(msg)`。

### settings — 游戏设置与键位
`sendGameOptions(s)`（0:187）、`saveOptions(s, pkt)`（210）、`saveKeys(s, pkt)`（211/235）、`DEFAULT_OPTIONS`。

### tutorial — 新手引导
`flagsForSelect(ch)`、`setFlag(ch, id)`、`finish(s)`（flag 31 教程结束流程）。

### mail — GM 邮件
`sendGmMail(characterId, m)`（离线发放）、`claimGmMails(s)`（选角/onMail 自动领取，先落库背包再标记 claimed）。

## 3. 协议清单

状态：已实现 / 静默（只收不回）/ 未实现（由 `packet.unhandled` 计数记录）。

### 网关（BRIDGE，cls 0）
| 号 | 名称 | 中文名 | 状态 |
| --- | --- | --- | --- |
| 0x0B | HANDSHAKE | 握手 → 0x0C | 已实现 |
| 0x05 | AUTH | 认证 → 0x06 | 已实现 |
| 0x09 | CHANNEL_SCRIPT | 频道映射脚本 → 0x0A | 已实现 |
| 0x11 | CHANNEL_LIST | 实时频道列表 → 0x12 | 已实现 |
| 1 | SERVER_TABLE | A12 服务器组表 | 已实现（DNF_test.exe 是否发送未确认） |

### 频道（CHANNEL，cls 1）
| 号 | 名称 | 中文名 | 状态 |
| --- | --- | --- | --- |
| 1 | LOGIN | 登录 | 已实现 |
| 3 | EXIT | 退出游戏 | 已实现 |
| 4 | SELECT_CHARACTER | 选择角色 | 已实现 |
| 5 | CREATE_CHARACTER | 创建角色 | 已实现 |
| 6 | DELETE_CHARACTER | 删除角色 | 已实现 |
| 7 | RETURN_SELECT_CHARACTER | 返回选角 | 已实现 |
| 8 | GET_USERINFO | 角色信息（mode 0/1/2/3） | 已实现 |
| 9 | RECOVER_STAMINA | 金币解除虚弱 | 已实现 |
| 17 | CHAT | 聊天 | 已实现 |
| 30 | CHANGE_SKILLSLOT | 交换技能栏 | 已实现 |
| 31 | BUY_SKILL | 学技能 | 已实现 |
| 32 | USE_ETC_ITEM | SP/经验/属性书 | 已实现 |
| 33 | ACCEPT_QUEST | 接任务 | 已实现 |
| 34 | GIVEUP_QUEST | 放弃任务 | 已实现 |
| 35 | SET_QUEST_TRIGGER | 任务进度 | 已实现 |
| 36 | FINISH_QUEST | 完成任务 | 已实现 |
| 37 | SET_USER_POSITION | 城镇移动 | 已实现 |
| 38 | SET_USER_AREA | 切换区域 | 已实现 |
| 39 / 41 / 127 / 133 | TELEMETRY_* | 心跳/遥测 | 静默 |
| 82 | CALL_MEMBER_LIST | 成员列表 | 已实现（空表） |
| 99 | MAILBOX_OPEN | 打开邮箱 | 已实现（空表，顺便领取 GM 邮件） |
| 130 | REQUEST_BLACKLIST | 黑名单 / 城镇加载完成 | 已实现 |
| 153 | CHANGE_TUTORIAL_FLAG | 新手标志 | 已实现 |
| 210 | SAVE_GAME_OPTION_1 | 保存设置 | 已实现（不回包） |
| 211 | SAVE_GAME_OPTION_2 | 保存键位（A12） | 已实现（不回包） |
| 235 | SAVE_GAME_OPTION_2_CN | 保存键位（国服） | 已实现（不回包） |
| 296 | CHANGE_CHARAC_SLOT | 角色排序 | 已实现（不回包） |
| 297 | A12_COMMAND_297 | 加载确认 | 已实现 |
| 15、16、18~29、40、42~51、72~75、83、142、286~288 等 | 副本/物品/商店/强化/锁 | — | 未实现（后续物品、副本、社交脚本） |

### 事件
| 事件 | 作用 |
| --- | --- |
| `channel.connect` | 下发 0:1 |
| `channel.disconnect` | 离开城镇广播 0:6、吊销 GM 令牌（定时器与存档由服务端自动处理） |
| `packet.unhandled` | 未实现协议按 `来源:cls:id` 去重计数（`server.sharedGet('unhandled.stats')`），首次与每 100 次打印十六进制 |
| `server.minute` | 游戏日变化时向在线角色投递 `fatigue.dailyReset` |
| `server.start` | 原有自检脚本（未改动） |

### 选角进游戏下发顺序（SELECT_CHARACTER，按 C#）
1:4 → 0:24(count 0) → 0:2 mode 0(zlib) → 0:2 mode 1 → 0:13 → 0:270 → 1:21(点券) → 0:19 → 0:5 → 0:36 → 0:33 → 0:21(空) → 0:21 → 0:136 → 0:252，之后 `town.join` 与同频道玩家互换外观。

## 4. 存档模型约定

所有进展只通过 `s.ch` / `s.account` 的字段、行集合、flags、kv 修改，处理函数或定时器结束后自动落库。`s.data` 只放断线即可丢弃的界面状态（如上次下发的任务列表、副本实例、定时器编号）。

### 物品 `character_items`（键 [space, slot]）
| space | 客户端页签 | 槽位 |
| --- | --- | --- |
| 0 主背包 | tab 0 | 0 金币（虚拟行，值取 `characters.gold`，不存库）、1 复活币（itemId 1，默认 10）、2 保留、3..8 快捷栏、9..40 装备、41..72 消耗品、73..104 材料、105..136 副职材料、137..168 任务物品 |
| 1 个人仓库 | — | 预留 |
| 2 账号金库 | — | 预留 |
| 3 穿戴栏 | tab 3 | 0..8 时装、9 武器、10 称号、11 上衣、12 头肩、13 下装、14 鞋、15 腰带、16 项链、17 手镯、18 戒指、19 宠物、20..22 宠物装备 |

- C# 数据库主背包 tab=1、穿戴 tab=3，网络主背包 tab=0；这里直接用客户端页签号作 space（space 0 ⇔ tab 0）。
- 装备：`count` 恒 1，`grade` 0..4（缺省 4 最上级）；下发时 count 字段写品级种子 50/250/550/850/999（C# GmService，问题 #4）。可堆叠物品 count 为数量。
- `upgrade` 强化等级（0..31），`durability` 写满 PVF `[durability]`。

### 技能 `character_skills`（键 [tree, skillId]）
tree 固定 0；`slot` 为技能栏槽位，255 表示不在栏（库表默认 -1 也按 255 处理）；后跳 169 恒为 255。

### 任务 `character_quests`（键 [questId]）
`state` 1 进行中 / 2 已完成；`progress` 为 trigger（C# Active[questId]）。可重复任务完成后删除行。

### 副本 `character_dungeons`（键 [dungeonId]）
`maxDifficulty` 已解锁最高难度；0:5 下发全部行。

### flags 的 kind 约定
| kind | 含义 |
| --- | --- |
| `tutorial` | 新手引导标志（153 号，C# character_tutorials） |
| `dungeon_open` | 任务解锁的隐藏副本（同时写 character_dungeons） |

### kv 键约定
| 位置 | 键 | 值 |
| --- | --- | --- |
| `ch.kv` | `stoneBonus` | 属性石永久加成（×10 定点，键同 `charstats.BLOB`：hpMax、mpMax、moveSpeed、fireRes…） |
| `ch.kv` | `equipBonus` | 装备加成预留（同上格式，charstats 自动叠加） |
| `ch.kv` | `guildExp` | 公会经验书累计 |
| `s.account.settings` | `gameOptions` / `keyBindings` | 210 / 211、235 保存的原始字节 |

### 其他持久化字段
等级/经验/SP/金币/坐标/城镇/方向直接在 `characters`；疲劳 `fatigueUsed/fatigueMax/fatigueBuff/fatigueResetDay`；虚弱 `stamina/staminaUpdatedAt`；GM 四维 `bonusStr..bonusSpr`（属性石四维也加在这里）；`tutorialDone`。点券 `accounts.cera` 属于账号（问题 #3）。

### 跨线程共享（内存，不持久化）
`server.sharedGet/sharedSet`：`town.p.<会话id>` 城镇存在记录；`gm.token.<令牌>` GM 令牌；`unhandled.stats` 未实现协议计数；`fatigue.lastDay` 上次检查的游戏日。

## 5. 与 C# / A12 的差异

| 项 | 处理 |
| --- | --- |
| 下行 cls=0 尾部 | Java 自动补 4 字节 0（`notify-padding`），C# 不补；角色列表 zlib 帧由脚本自行组帧，不补 |
| LOGIN 载荷 | 按 A12（u32 长度 + 账号 + u32 长度 + 密码/票据）；回包按 C# SendScLogin，账号 id 用真实 id |
| 0:1 频道信息 | C#：中继 IP 数 0；A12 写 1 + 主机名。以 C# 为准 |
| 0:2 外观/列表 | C# 布局（含 zlib）；A12 BuildCurrentCharacterInfo 字段不同，不用 |
| 属性块 | C# 87 字节（末尾 f32）；A12 详情属性 83 字节，不用 |
| 技能列表 | C# 单树；A12 两棵树 |
| 0:12 聊天 | C#：类型 + actor + 长度 + 文本；A12 多一个服务器组字节。以 C# 为准；同区域广播取自 A12 |
| 0:24 进区域 | C# 每人末字节 1，A12 为 3，以 C# 为准；人数包含同区域玩家（A12） |
| 1:38 | C# 不回 1:38，只发 0:24；A12 回 {0,0}。以 C# 为准（未知城镇回 {0,1}） |
| 1:7 | C# {1}；A12 {1,0}。以 C# 为准 |
| 1:5 失败码 | C# 只有成功；失败码 18/2 取自 A12 |
| 删除角色下标 | C# 按 characNo 排序（与列表顺序不一致），这里按列表顺序 |
| 0:187 | C# 没有保存过设置/键位时不发；A12 默认键位表为 154 字节格式，与 DNF_test.exe 的 92 字节不兼容，不下发 |
| 130 | C# 实际回黑名单，城镇加载完成不重发 0:21；按 C# |
| 选角出生点 | 按 C#：保留城镇，进入该城镇赛丽亚房间（坐标已持久化，但选角时重置到房间出生点） |
| 多人同步 | C# 没有；按 A12 town_presence 移植：0:2/0:3 外观状态、0:23 进区域、0:22 移动、0:6 离开，赛丽亚房间私有 |
| GET_USERINFO mode 0/1/3 | A12 逻辑，回包字段用 C# 格式；mode 3 尾部用 A12，未实测 |
| 属性石 | C# 只回包不持久化；这里写入 bonus* 与 ch.kv 'stoneBonus' 并叠加到属性块 |
| 隐藏副本 | C# 只在接任务时写难度 0；这里同时写 flags 'dungeon_open'，选角时按进行中任务补解锁 |

## 6. 新增协议的方法

1. 在对应目录新建文件，例如 `scripts/channel/1_18_DELETE_ITEM.js`，写文件头（`@kind protocol`、`@scope channel`、`@cls 1`、`@id 18`、`@name DELETE_ITEM`、`@title`、`@category`、`@desc`）。
2. 定义 `function handle(s, pkt) { ... }`：用 `pkt.u8()/u16()/u32()` 读请求（注意上行载荷按 16 字节补零，`remaining()` 不能用来判断字段是否存在，按协议固定长度读）。
3. 业务逻辑放进公共库（例如物品逻辑加到 `inventory` 或新建 `lib/items.js`），协议脚本只做解析与回包；改存档用 `s.ch` / `s.account`，不要用 `db.exec` 改当前角色的表（会与内存存档冲突）。
4. 回包：命令应答 `s.reply(id, writer()...)`，通知 `s.notify(id, ...)`；协议号用 `require('proto').C2S/S2C`，新号先加到 `proto.js`。
5. 跨玩家：读对方状态用 `server.sessions()` 的 RemoteSession；改对方存档用 `peer.post('库', '函数', ...参数)`，函数第一个参数是对方的 `s`。
6. 新增库要在本文第 2 节登记，并加入 `_typings/dnf-api.d.ts` 的 `DnfLibraryName`。
7. 测试：`src/test/java/com/dnfcn/server/it/FakeClient.java` 可构造上行帧并解析下行帧，参考 `ProtocolFlowIT` / `TownMultiplayerIT`。运行：`cmd /c mvn.cmd -o -q -B test -Dtest=ProtocolFlowIT`。
8. 已运行的服务端不会自动读取 classpath 中的新内置脚本（启动时导入）；开发中可在控制台直接保存脚本热更新。
