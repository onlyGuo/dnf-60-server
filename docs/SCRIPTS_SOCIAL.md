# 社交 / 交易 / 决斗 / 公会 / 拍卖 / 师徒 / GM 命令脚本说明

本文说明社交类协议脚本：协议格式、规则来源、数据表、跨会话设计和尚未确认的字节格式。通用约定（目录、文件头、存档模型、公共库）见 `docs/SCRIPTS.md`。

字节格式依据：C# 服务端几乎没有社交部分，本组协议主要依据 A12 C++ 服务端（`DNF60A12-Server/source/server/src/`）。DNF_test.exe 与 A12 属于同一客户端家族，但部分字段宽度可能不同；下文标注「未实测」的格式没有在 DNF_test.exe 上验证。

## 1. 文件清单

| 类型 | 文件 | 内容 |
| --- | --- | --- |
| 库 | `lib/social.js` | 协议号常量（proto 未收录的号）、角色/在线会话查询、黑名单判断、可交易判断、系统邮件发放与领取、聊天扩展（私聊、喇叭、公会/师徒/决斗房聊天、`!gm` 文本命令）、表情、进入/离开游戏钩子 |
| 库 | `lib/friends.js` | 好友 63/64、好友列表 0:56、上下线 0:54/0:55、黑名单 128/129 |
| 库 | `lib/trade.js` | 面对面交易：邀请/接受/拒绝（10/11 type 1）、放入取回（19 的 space 4）、26 状态、两阶段提交、托管表、崩溃恢复 |
| 库 | `lib/pvp.js` | 决斗房 53~62、101，结算与胜点/段位持久化 |
| 库 | `lib/guild.js` | 公会 70/71/76/77/136/149/150/151/161~168 |
| 库 | `lib/auction.js` | 拍卖行 192~199，到期结算 |
| 库 | `lib/mentor.js` | 师徒 79/80/81/82（79/80/81 协议脚本由组队模块提供，调用本库） |
| 库 | `lib/gmcmd.js` | DEBUG_COMMAND 65 与 `!gm` 文本命令 |
| 协议 | `channel/1_26_SET_TRADE_STATE.js` | 交易状态 |
| 协议 | `channel/1_53` … `1_62`、`1_101_QUICK_JOIN_ROOM.js` | 决斗场 |
| 协议 | `channel/1_63_ADD_FRIEND.js`、`1_64_REMOVE_FRIEND.js`、`1_128_REGISTER_TO_BLACKLIST.js`、`1_129_DELETE_TO_BLACKLIST.js` | 好友、黑名单 |
| 协议 | `channel/1_65_DEBUG_COMMAND.js` | GM 命令 |
| 协议 | `channel/1_70`、`1_71`、`1_76`、`1_77`、`1_136`、`1_149`、`1_150`、`1_151`、`1_161` … `1_168` | 公会 |
| 协议 | `channel/1_192` … `1_199` | 拍卖行 |
| 协议 | `channel/1_273_CHANGE_EMOTION.js` | 表情 |
| 表 | `db/migration/V4__social.sql` | guilds、guild_members、auctions、mentor_relations、character_pvp、trade_escrow |
| 测试 | `src/test/java/com/dnfcn/server/it/SocialFlowIT.java` | 两个玩家 + 一个 GM 的完整流程 |

## 2. 协议格式

记号：`lenStr` = u32 长度 + GBK 字节（不含 \0）；`{1}` 表示成功回包只有 u8 1；`{0, 码}` 为失败。上行载荷按 16 字节补零，脚本按固定长度读取。

### 2.1 好友 / 黑名单（A12 friends.cpp、friend_store.cpp、blacklist.cpp、blacklist_store.cpp）

| 协议 | 请求 | 回包 / 通知 |
| --- | --- | --- |
| 63 ADD_FRIEND | lenStr 名字（<30） | 1:63 {1, lenStr 名字, u8 等级, u8 职业, u8 转职(grow\|觉醒<<4), u32 角色 id, u8 频道, u8 频道}；失败码 1 不存在/自己、90 目标 GM、18 已是好友、4 满 32。目标在我黑名单中时删除并回 1:129 {1, 名字}；之后逐条 0:54/0:55 |
| 64 REMOVE_FRIEND | lenStr 名字 | 1:64 {1, 名字}；失败 1、21 |
| 128 REGISTER_TO_BLACKLIST | lenStr 名字 | 1:128 {1, 名字}；同时删好友并回 1:64；失败 76 不存在/自己、90 GM、74 已存在、78 满 10 |
| 129 DELETE_TO_BLACKLIST | lenStr 名字 | 1:129 {1, 名字}；失败 76、75 |
| 0:56 好友列表 | — | u8 数 + N×(u8 频道/255, u8 对方拉黑我, u8 在线, 30 字节名字, u16 等级, u8 职业, u8 转职, u32 角色 id, u8 频道) |
| 0:54 / 0:55 | — | 上线 / 下线：u8 频道(下线 255) + lenStr 名字 + u8 对方拉黑我 |

存储：`character_relations`（V1）kind 1 好友、kind 2 黑名单，按角色。A12 黑名单按账号；这里沿用已有 130 号的按角色存储，130 号脚本不用改。

### 2.2 聊天扩展（A12 social.cpp、megaphone.cpp）

17 号聊天的请求：u8 类型 + u16 + u32 + u32 长度 + 文本；私聊类型（1/7/33）后跟 lenStr 收件人 + u8 服务器组。`social.handleChat(s, pkt)` 处理下列类型，返回 true 时 17 号脚本不再做区域广播：

| 类型 | 处理 |
| --- | --- |
| 1 / 7 / 33 私聊 | 送达：对方收到 0:65 {类型(7→1), 0, lenStr 发送者, lenStr 文本}；失败：自己收到 {类型, 1 不在线 / 77 被拉黑, lenStr 收件人, lenStr 文本}。任一方拉黑另一方即不送达（被拉黑方是 GM 时除外）。回 1:17 {1}（C# 行为） |
| 13 / 14 / 15 喇叭 | u16 字段 = 空间（须为 0），u32 字段 = 槽位（3..231）；消耗物品 36 / 37 / 1120（15 仅 GM），校验等级与 `[waste]`（`[unlimited waste]` 不消耗）；0:130 {u8 类型, u8 频道, u16 actor, lenStr 名字, lenStr 文本}，14 只发本频道；失败 1:17 {0, 8} |
| 6 公会 / 8 师徒 | 成员收到 0:65 {类型, 0, lenStr 名字, lenStr 文本} |
| 5 / 9 决斗房 | 房间成员（9 只发同队）收到 0:12（C# 格式 u8 类型 + u16 actor + u32 长度 + 文本） |
| 文本以 `!gm` / `/gm` 开头 | `gmcmd.handleText` |

0:65 在 A12 中 WireFrame 默认 Type 0，即通知帧 0:65（未实测）。

### 2.3 面对面交易（A12 player_trade.cpp、player_trade_offer.cpp、peer_trade.cpp、party.cpp Handle_PEER）

| 协议 | 请求 | 回包 / 通知 |
| --- | --- | --- |
| 10 REQ_PEER（type 1） | u16 目标 actor + u8 1 + u32 参数 | 目标 0:7 {u16 我的 actor, u8 1, u32 参数, u32 我的角色创建时间}；回 1:10 {1} 或 {0, 码, 1}（3 不在、18 有人在交易） |
| 11 RES_PEER（type 1） | u16 邀请方 actor + u8 1 + u32 参数；[7] = 0x83 为拒绝 | 接受：邀请方 0:8 {u16 我的 actor, u8 1, u32 参数, u8 0, u32 创建时间}，回 {1, u16 actor, u8 1, u8 0}；拒绝：邀请方 1:11 {0, 0x83, 1}，自己 {0, 0, 1} |
| 19 MOVE_ITEMSPACE（来源或目标空间为 4） | u8 来源空间 + u16 来源槽 + u32 物品 + u32 数量 + u8 目标空间 + u16 目标槽 | 对方 0:15 {u16 交易槽(3..26，金币 0), u32 物品/0xFFFFFFFF, u32 数量或品级种子(金币为总额), u8 强化, u16 耐久, u32 0, u8 0, u16 0, u32 拍卖均价}；回 1:19 {1, 来源空间, u16 来源槽, u32 数量, 目标空间, u16 目标槽, [放入时 u32 均价]}；失败 {0, 码, 来源空间, 目标空间}（23 非法、17 状态/金币、4 交易栏满） |
| 26 SET_TRADE_STATE | u8 0/1 准备、2 取消、3 确认、4 重置 | {1} 或 {0, 码}（1 不在交易、7 状态、19 对方离开、4 背包满）；状态 0:17 {u16 actor, u8 状态}（每次两条，双方各收）；关闭 0:16 {0, 0} + 0:13；完成 0:18 {u16 数, N×(u16 交易槽, u16 背包槽)}，对方给了金币时首项为 (0, 0)，随后 0:13 |

只允许主背包（space 0）、槽位 ≥3 的可交易物品：PVF `[attach type]` 为空、`[free]`、`[trade]`，或 `[sealing]`/`[sealing trade]` 且未封印；任务物品、锁定、过期物品不可交易（A12 CanTransferItem 的近似，未逐条核对）。

### 2.4 决斗场（A12 pvp.cpp、pvp_packets.cpp、pvp_registry/battle/settlement.cpp）

服务端模式 1 个人、2 团队、3 接力、4/5 特殊地图、6 练习；线上模式 = 服务端模式 − 1。状态块 = u8 状态(1 等待 / 2 战斗) + u8 房主座位 + u16 地图 + u8 线上模式。A12 只在出错时回 1:号 {0, 码}，成功不回包。

| 协议 | 请求 | 结果 |
| --- | --- | --- |
| 53 MAKE_PVP_ROOM | u8 标题(0 自定义) + [lenStr 房名] + u16 地图 + u8 有密码 + [lenStr 密码≤8] + u8 练习 | 0:41 发本频道；自己 0:23 {u16 actor, u8 城镇, u8 254, u16 x, u16 y, u8 方向, u8 3} |
| 54 ENTER_PVP_ROOM | u16 房间 + u8 有密码 + [lenStr 密码] | 进入者 0:41 + 1:54 {1, 8×u8 准备} + 0:23；本频道 0:43；失败 4 不存在/满、6 密码、19 |
| 55 SET_PVP_SEAT_STATE | u8 座位 + u8 状态(0..4、254 离开/踢出、255 关闭空座) | 0:43；离开者回城 0:24 |
| 56 SET_PVP_READY_STATE | u8 准备 | 非房主 0:44 {座位, 准备}；房主 = 开战：0:44、0:45 {u8 地图, u8 模式}、0:42（失败 22 有人未准备、14 人数/队伍） |
| 57 SET_PVP_TEAM_MODE | u8 线上模式 0..4 | 重新分队 0:43 |
| 58 DIE_PVP_CHARACTER | u16 击杀者 actor | 0:46 {u8 阵亡座位, u8 击杀者座位/255}；只剩一方时 0:49 |
| 59 PVP_TIME_OUT | （A12 不处理） | 本服：按存活判定，多方存活为平局，发 0:49（未实测） |
| 61 RES_PVP_RANK | 66 字节：[22..53] 8×u32 得分项，[58..61] u32 战斗毫秒 | 全员上报或 5 秒后结算：0:48 {u32 胜, u32 负, u32 决斗经验, u32 段位下限, u32 上限, u8 段位, u8 0}；0:47 {u8 胜者座位, u32 胜点, u8 段位, i32 经验变化, u8 数, N×(u16 actor, u32 成绩, u8 段位, u32 经验, u32 下限, u32 上限, u32 击杀, u32 阵亡), u16 第一名 actor, u16 0xFFFF, u32 0, u8 平局} |
| 60 END_PVP_RESULT | 空 | 全员确认后重置：胜者当房主，0:44 取消准备、0:43、0:42 |
| 62 SET_PVP_MAP_INDEX | u16 地图 | 0:42 |
| 101 QUICK_JOIN_ROOM | u8 0 | 先回 1:101 {1}，其余同 54 / 53 |

结算规则（A12 pvp_settlement.cpp）：期望值公式算决斗经验变化（负值在 9 段及以下为 0、以上 ×0.9；10..15 段不掉出本段）；段位按 `etc/pvp_ref.etc [pvp experience]` 阈值；胜点：个人赛胜者 人数+2、败者 (人数+1)>>名次；团队赛胜者 人数/2 + (队内第一 3，否则 1)、败者 1。A12 按频道类型决定是否发胜点、是否「自由频道」，本服频道没有类型信息，按普通决斗频道（发胜点、计经验）处理。

持久化：`characters.pvp_point`（决斗经验）、`pvp_grade`、`win_point`，胜负平写 `character_pvp`。

### 2.5 公会（A12 guild_registration/invitation/management/members.cpp、guild_store.cpp、guild_membership.cpp）

职位：1 会长、2 副会长（最多 5）、3/4 干部、0 会员，无公会 5。

| 协议 | 请求 | 回包 / 通知 |
| --- | --- | --- |
| 166 CHECK_GUILD_NAME_DOUBLE | lenStr 名称（1..22 字节，无空白/控制符） | {1}；{0, 108 非法 / 107 已存在} |
| 167 CHECK_GUILD_ADDRESS_DOUBLE | lenStr 地址（1..12，[A-Za-z0-9_]，不以 _ 开头） | {1}；{0, 112 / 111} |
| 168 OPEN_GUILD_CREATE_WINDOW | 空 | 清除查重结果，不回包 |
| 71 CALL_GUILD_CREATE_RIGHT | 空 | {1} + 0:71 {u32 公会, lenStr 名字} + 0:14 金币 + 同步；失败 109/113 未查重、32 已在公会、31 金币不足（`etc/guild.etc [guild create cost]` 300000）、33 冲突 |
| 70 / 150 成员 | 空 | 1:70 / 1:150 {1, u32 公会, lenStr 名字, u32 积分, u16 总数, u8 本页数, 成员…}，每页 96 人，续页 1:149 / 1:151 {1, u32 公会, u8 数, 成员…}；成员 = lenStr 名字 + lenStr 备注 + u16 等级 + u8 职业 + u8 转职 + u8 频道/255 + u8 0 + u8 0 + u8 职位 + u32 0；70 只列在线；无公会 {0} |
| 149 / 151 | 空 | A12 只把它们当续页回包号；本服收到时重发完整列表（未实测） |
| 77 GUILD_INFO | 空 | A12 不分发；本服重发同步（0:139 + 0:70 + 1:70），不回 1:77（未实测） |
| 76 CALL_GUILD_LEVEL_UP | 空 | 会长；公会经验 ≥ `[guild levelup cost]` 下一级经验，会长付金币；{1} + 0:14；失败 34/36/3/31（A12 UpgradeGuild 源码未提供，规则为本服简化） |
| 161 CALL_GUILD_INVITE | lenStr 名字 | {1}；目标 0:159 {lenStr 公会名, lenStr 邀请人}；失败 3/35/34/36/38 满 300/39/77。邀请 60 秒有效 |
| 162 REPLY_GUILD_INVITE | u8 1 接受 / 0 拒绝 | 邀请人 0:160 {u8 结果, [lenStr 名字]}；加入回 {1}，拒绝不回包；失败 103 |
| 136 SET_SUB_GUILD_MASTER | lenStr 名字 + u8 职位 | {1, 0, lenStr 名字, u8 职位}；目标 0:152 {职位} |
| 163 REQUEST_GUILD_SECEDE | lenStr 名字（空 = 自己退出） | {1, 1 退出/2 开除, lenStr 公会名, lenStr 名字}；全体 0:59 {u32 公会, u32 角色, u8 1/2, lenStr 公会名, lenStr 名字} |
| 165 GUILD_MASTER_DELEGATE | lenStr 名字（须为副会长） | {1}；全体 0:161 {lenStr 名字}；新会长 0:162 |
| 164 NOTIFY_MESSAGE_TO_GUILD | lenStr 公告 ≤100 | {1}；全体 0:153 {lenStr 公告} |
| 同步 | — | 0:139 {u8 职位/5}；0:70 {lenStr 名字, u8 是会长, u8 等级, u8 等级>0, u16 人数, u8 2, u32 积分, u8 排名, u32 经验, u16 技能点, u8 技能数 0, lenStr 公告, u8 0, u8 0, u32 0}；随后 1:70 |

本服扩展：会长退出且公会只剩自己时解散公会（A12 返回 87）。公会技能、公会积分、头顶公会名（0:2 外观）未实现。

### 2.6 拍卖行（A12 auction.cpp、proto/auction*.h、auction_rules.h、auction_store/settlement.cpp）

| 协议 | 请求 | 回包 |
| --- | --- | --- |
| 192 均价 | u32 物品 + u8 强化 | {1, u32 近 30 天成交单价均值} |
| 193 上架 | u8 空间 + u8 槽 + u32 物品 + u32 数量 + u32 起拍价 + u32 一口价 | {1} + 0:14；失败 150 价格（0、≥3 亿、起拍 > 一口价）、146 物品不符、144 数量、149 不可交易/上架满 10、145 押金不足 |
| 194 取消 | u64 拍卖 id | {1}；失败 151 |
| 195 出价 | u32 出价 + u64 拍卖 id | {1} + 0:14；失败 145、154 已结束/被抢先、153 自己的、155 出价不合规 |
| 196 按物品搜索 | u32 偏移 + u8 最低强化 + u8 最高强化 + u8 数(1..20) + u16 分类 + N×u32 物品 | 1:196 {1, u32 总数, u16 本页数, 行…}，每页 60 |
| 197 按条件搜索 | u32 偏移 + u16 分类 + u8 稀有度(6 不限) + u8 最低强化 + u8 最高强化 + u8 最低等级 + u8 最高等级 | 回包号 1:196，格式同上 |
| 198 我的上架 | 空 | {1, u8 数, 行…} |
| 199 我的竞拍 | 空 | {1, u16 数, 行…} |
| 0:197 | — | 拍卖行开放 {1}（进入游戏时发） |

行格式：搜索 = u64 id + u32 当前价 + u32 一口价 + u32 0xFFFFFFFF + 21 字节卖家名 + u8 剩余小时 + 物品块 + u32 0；我的上架 = u64 + u32 + u32 + 13 字节名 + u8 小时 + 物品块；我的竞拍 = u64 + u32 + u32 + 13 字节名 + u32 最高价 + u32 0 + u8 小时 + 物品块。物品块 = u8 封印 + u32 物品 + u8 强化 + u32 数量/品级种子 + u16 耐久 + u32 0 + u8 0 + u16 0 + 4×u32 0。卖家名按 GBK 定长写入（A12 写客户端编码后的字节）。

规则：押金 10000、期限 72 小时（259200 秒）、每人最多 10 件在售、手续费 5%；出价须 ≥ 起拍价、≤ 一口价、高于当前价且（非一口价时）≥ 当前价 ×1.05；出价等于一口价立即成交。结算（`auction.settle`）：成交 → 买家收物品、卖家收 成交价 − 5% + 押金；流拍 → 卖家收物品 + 押金；取消 → 卖家收物品（押金不退），最高出价退给出价者。全部走 `mails` 表（sender_name `拍卖行`），在线时立即投递到对方线程领取（`social.claimMailsNow`），离线则在下次打开 198/199 或进入游戏（需合并钩子）时领取。分类过滤需要 A12 的拍卖分类表（13 列 token 文件），本服未实现，按不限处理。

### 2.7 师徒（A12 mentor.cpp、mentor_registry.cpp、mentor_store.cpp、mentor_rules.cpp）

| 协议 | 请求 | 回包 / 通知 |
| --- | --- | --- |
| 79 REQUEST_MEMBER_ENTER | lenStr 名字 | 对方 0:73 {u16 我的等级, lenStr 我的名字}；回 1:79 {1, lenStr 名字} 或 {0, lenStr 名字, 码}（49 目标、90 GM、44 同级、46 师父 <18 级、43/53 已有师父、52/42 满员、50 成环、41 已有申请） |
| 80 REQUEST_MEMBER_ENTER_REPLY | u8 决定（0/1 接受，2..4 拒绝） | 接受：申请方 0:74 {1, u8 我是师父 1/徒弟 2, u8 我的等级, lenStr 名字}，我 1:80 {1, u8 对方身份, u8 对方等级, lenStr 名字}，双方 1:82；拒绝：申请方 0:74 {决定, 0, 等级, 名字}；无申请 1:80 {0} |
| 81 MEMBER_SECEDE | lenStr 名字 | 本服：1:81 {1, lenStr 名字} 或 {0, lenStr 名字, 21}，双方刷新 1:82（A12 Remove 源码未提供，未实测） |
| 82 CALL_MEMBER_LIST | 空 | 1:82 {1, 师父条目, u8 徒弟数, 徒弟条目…}；条目 = u8 频道/255 + u8 等级 + lenStr 名字 + u8 0 + u8 经验等级 + u32 本级经验 + u32 本级跨度；无师父条目 {255, 0, "", 0, 0, 0, 0} |

规则数值来自 `data/script/member_cnt_config.tbl`（等级段可收徒弟数 0/5/8/10）与 `member_exp.tbl`，脚本无法读文件，已内置于 `lib/mentor.js`。A12 的「解除后 2 天内不能再拜师」（mentor_activity）与师徒奖励结算（mentor_reward_store）未实现；`mentor.addExperience(studentId, n)` 供副本结算调用。

### 2.8 GM 命令 DEBUG_COMMAND 65（A12 gm.cpp、gm_actions.cpp、player_interaction.cpp、gm_command.h）

请求：u8 子命令 + 参数。只有 `s.isGm` 的账号执行，其余回 1:65 {0, 子命令}。每条命令先发 0:12 系统提示（`gm.noticeBody`），再回 1:65 {成功, 子命令}。

| 子命令 | 参数 | 作用 |
| --- | --- | --- |
| 0 | — | 激活（只回成功） |
| 1 / 2 | — | 升 / 降一级 |
| 7 | u8 等级 | 设定等级（经验设为该级起点，升级补 SP，exp.afterLevelUp） |
| 3 | u8 1 + u8 转职 | 转职并发放转职技能 |
| 5 | u8 技能 + u8 等级 | 设定技能等级（0 删除） |
| 6 | u32 物品 + u32 数量 | 物品 0 金币、1 复活币、2 胜点，其他为物品（inventory.addItems + 0:14） |
| 12 | lenStr 名字 | 踢出玩家 |
| 23 | lenStr 名字 | 查账号：0:138 {u32 账号 id / 0xFFFFFFFF, [lenStr 名字]} |
| 100（本服扩展） | u32 经验 | 加经验（exp.addExp） |
| 101（本服扩展） | u8 城镇 + u8 区域 + u16 x + u16 y | 传送（town.enterTown） |
| 4 | — | 重置技能：未实现，回失败 |

聊天文本命令（经 `social.handleChat`）：`!gm up | down | level N | exp N | gold N | coin N | pvp N | item ID 数量 | job N | skill ID 等级 | move 城镇 区域 X Y | kick 名字 | who 名字`。100/101 号客户端不会发送，供文本命令与测试复用。A12 进城时给 GM 推 1:65 {1, 0} 激活 GM 模式，本服用 C# 的 0:252 GM_AUTH，未加该推送。

### 2.9 表情 CHANGE_EMOTION 273（A12 social.cpp、emotion.h）

请求 u16 表情编号，合法编号取 `etc/emotionexpressiondata.etc [EMOTION INFO]` 中 type ≠ 2 的行。成功存 `ch.kv 'emotion'`，回 1:273 {1, u16 表情}，并把 0:2 mode 0 外观发给自己与同频道玩家；非法回 {0, 1}。C# 外观包没有表情字段，客户端是否显示表情未实测。

## 3. 数据表（V4__social.sql）

| 表 | 用途 | 要点 |
| --- | --- | --- |
| `guilds` | 公会 | name / address 唯一；level、experience、message；master_id 为会长角色 |
| `guild_members` | 成员 | 主键 character_id（一个角色只能在一个公会），grade；角色/公会删除级联 |
| `auctions` | 拍卖 | token 唯一（脚本没有 LAST_INSERT_ID，用随机令牌回查）；state 0 拍卖中 / 1 成交 / 2 流拍 / 3 取消；revision 乐观锁；deposit、fee_percent、deadline（unix 秒） |
| `mentor_relations` | 师徒 | 主键 student_id；mentor_id；experience |
| `character_pvp` | 胜负平 | 胜点/段位/经验在 characters 表 |
| `trade_escrow` | 交易托管 | 每件交出的物品/金币一行；state 0 已扣除待交付 / 1 已交付 / 2 已退回 |

好友/黑名单用 V1 的 `character_relations`，系统邮件用 V1 的 `mails`（sender_name `拍卖行`、`交易`，物品品级写在正文 `[grade=N]`，与 lib/mail 相同）。mails 表没有耐久、增幅、封印等列，经邮件交付的物品按 PVF 满耐久重建。

## 4. 跨会话设计

规则：每个会话的处理固定在自己的业务线程，`s.ch` 只能由本会话线程修改；跨会话只发包（RemoteSession.send/notify/reply/raw）或用 `server.post` / `RemoteSession.post` 把库函数投递到对方线程执行。

| 模块 | 设计 |
| --- | --- |
| 好友 / 黑名单 / 公会 / 师徒 | 真相在数据库，单条 SQL 条件更新（INSERT IGNORE、`WHERE grade = ?`、唯一键）保证并发安全；只有金币在操作者自己线程扣除。需要刷新的在线成员通过 `post('guild', 'sync')` / `post('mentor', 'sendList')` 在各自线程重发 |
| 邀请（交易/公会/师徒） | `server.sharedSet('trade.inv.<目标会话>' / 'guild.inv.<目标角色>' / 'mentor.inv.<目标角色>')`，带过期时间（30 / 60 / 60 秒） |
| 面对面交易 | 每方一条 `trade.s.<会话>` 共享记录，只由本方线程写（物品清单、金币、状态、版本号 ver、确认时看到的对方版本 peerVer）。sid 小的一方是协调者。① 协调者：双方都确认且版本一致 → 检查背包空间 → 从自己存档扣除物品/金币 → 写 `trade_escrow`（state 0）→ `s.flush()` → `post(对方, 'trade', 'commitPeer', 物品快照, 金币, 期望版本)`。② 对方线程：校验版本、物品、空间 → 在同一处理函数内扣除自己的物品并放入协调者的物品 → 托管行标记 1、写反向托管 → flush → 0:18、0:13 → `post(协调者, 'commitFinish')`。③ 协调者线程：放入对方物品，托管行标记 1，0:18、0:13、延迟的 1:26 {1}。任何校验失败 → `post(协调者, 'rollback')` 退回托管物品（放不下或已离线走系统邮件，托管行标记 2）。对方已离线时 `server.post` 返回 false，物品直接写系统邮件。双方几乎同时确认时，非协调者用 `post(协调者, 'tryCommit')` 触发，保证只有协调者提交一次 |
| 交易崩溃恢复 | `trade.recoverEscrow(null)`：超过 5 分钟仍为 0 的托管行，若同一交易有反向托管（对方已完成第二阶段）交给买方，否则退回卖方，均走系统邮件。崩溃发生在「托管行已写、扣除尚未落库」的毫秒级窗口内会导致复制（宁可复制不丢失） |
| 决斗房 | 房间存 `pvp.room.<id>`，成员归属 `pvp.m.<会话>`。每个房间只由 `room.owner`（房主所在会话）线程修改；其他会话的请求 `server.post(owner, 'pvp', 'apply', ...)` 投递过去，出错时由所有者线程给请求方回 1:号 {0, 码}。所有者变化时继续转发（最多 3 跳），所有者已离线时由当前线程接管。房主离开时所有权交给新房主；所有者线程每次操作前清理已断线成员。战斗计时用 `server.setTimeout`，到点把 deadline 投递给当前所有者。结算在所有者线程计算并发包，存档改动 `post(成员, 'pvp', 'applyResult', ...)` 在各自线程写入（离线直接 UPDATE） |
| 拍卖 | 上架：先 INSERT 拍卖行，再在卖家线程扣物品与押金并立即 flush。出价：先在出价者存档扣金币，再按 revision 条件 UPDATE，失败退回金币。结算：`UPDATE ... WHERE state = 0` 抢占，保证每条只结算一次；退款/交付写系统邮件并 `post(对方, 'social', 'claimMailsNow')` |
| 系统邮件领取 | `social.claimSystemMails`：先放入背包并 `s.flush()`，再逐封 `UPDATE claimed = 1 WHERE claimed = 0`；背包放不下的保留 |

## 5. 需要合并到已有脚本的改动（社交模块不改已有文件）

| 文件 | 改动 | 原因 |
| --- | --- | --- |
| `channel/1_17_CHAT.js` | `handle` 开头加 `if (require('social').handleChat(s, pkt)) return;` | 私聊、喇叭、公会/师徒/决斗房聊天、`!gm` 命令 |
| `channel/1_4_SELECT_CHARACTER.js` | 末尾 `require('town').join(s)` 之后加 `require('social').onEnterGame(s);` | 0:56 好友列表与好友上线提醒、公会同步、0:197 拍卖行开放、领取系统邮件、启动拍卖结算定时器 |
| `event/channel.disconnect.js`、`channel/1_7_RETURN_SELECT_CHARACTER.js` | 在 `town.leave(s)` 之前加 `require('social').onLeaveGame(s);` | 取消交易、离开决斗房、好友下线提醒 |
| `channel/1_19_MOVE_ITEMSPACE.js` | `handle` 开头加 `if (require('trade').handleMove(s, pkt)) return;` | 交易栏（space 4）放入/取回 |
| `channel/1_82_CALL_MEMBER_LIST.js` | 改为 `require('mentor').sendList(s);` | 师徒列表（现为 C# 空表 {1, 0}） |
| `channel/1_99_MAILBOX_OPEN.js` 或 `lib/mail.js` | 领取 GM 邮件后再调用 `require('social').claimSystemMails(s)`（或让 claimGmMails 同时领取 sender `拍卖行`/`交易`） | 离线期间的拍卖/交易邮件 |
| `event/server.minute.js` | 加 `require('auction').settle(null);`（可选，onEnterGame 已启动每分钟定时器） | 拍卖到期结算 |
| `event/server.start.js` | 加 `require('trade').recoverEscrow(null);`（可选） | 交易托管崩溃恢复 |
| `lib/proto.js` | 可把 `social.C2S` / `social.S2C` 中的号并入 proto | 常量集中 |
| `_typings/dnf-api.d.ts` | `DnfLibraryName` 增加 `'social' \| 'friends' \| 'trade' \| 'pvp' \| 'guild' \| 'auction' \| 'mentor' \| 'gmcmd'` | 编辑器提示 |
| `docs/SCRIPTS.md` | 第 2 节登记新库、第 3 节协议清单 | 文档 |

10/11 号（组队模块）已经在 type 1 时调用 `trade.handlePeer`；type 2（决斗邀请）目前回 {0, 19, 2}，`lib/pvp` 未实现决斗邀请。

## 6. 未确认 / 未实现

- 未在 DNF_test.exe 实测：本文所有 A12 来源的格式；特别是 0:65 帧类型、59 号、77/149/151 号、81 号回包、0:47 字段宽度、拍卖行卖家名编码、表情外观刷新、100/101 GM 扩展。
- 决斗：P2P 地址交换（A12 BuildPeerAddresses → 0:11）属组队/副本中继范畴，未实现；接力模式（mode 3）的轮换（RelayActive）未实现；进房时 A12 互发的 0:2 角色详情未发送；频道类型限制（A12 只允许决斗频道）未做。
- 公会：技能、积分、排名、资金、公会经验来源（只提供 `guild.addExperience`）。
- 拍卖：分类过滤、高级会员 30 件/3% 手续费。
- 师徒：解除冷却、经验奖励与疲劳奖励。
- GM：子命令 4 重置技能。
