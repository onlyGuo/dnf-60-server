# A12 协议边界与缺失协议补齐清单

- 任务：t8 · 协议分析：服务端权威边界 + 缺失协议补齐清单（组队/公会/拍卖/交易/PVP 等）
- 分析对象：`src/main/resources/scripts-ch12`（A12，激活版本 `ch12`）、`src/main/resources/scripts`（A5/`ch5`）、`web-client/src/a12Client.ts`
- 产出人：protocol-analyst（attempt 83e59e46-456b-457a-8e87-e6a2225b2647）
- 约束：本文只做只读分析与规格产出，不改服务端与前端源码

> 说明：文中「服务端」指 Java 服务端 + GraalJS 协议脚本的合成物。数字、错误码、包体均取自 `scripts-ch12` 脚本与库源码（如 `lib/party.js`、`lib/guild.js` 等），括号内为可追溯位置。凡标注「未确认/未实测」的条目，脚本注释里已明确写出，本清单沿用该口径。

---

## 1. 统计口径（所有数字由脚本核对，非人工估计)

| 项 | 数值 | 核对方式 |
|---|---|---|
| `scripts-ch12/channel` 协议脚本 | **157** | 逐个解析 `// @id` 元数据，命令号无重复 |
| 其中被 Web 客户端上行覆盖 | **45** | `a12Client.ts` 中 `sendCmd(<数字>)` 匹配 45 处、45 个唯一号 |
| 缺口 | **112** | 157 − 45 |
| `scripts-ch12` 目录全部 `.js` | **212** | 157 协议 + 44 库 + 6 事件 + 5 网关 |
| `scripts`（A5/`ch5`）目录 `.js` 文件 | **211 个文件 / 有效加载 210** | 155 协议 + 44 库 + 6 事件 + 5 网关 = 210 个有效脚本；`_prelude.js` 被 `_` 前缀过滤，`_typings/dnf-api.d.ts` 不是脚本 |
| 服务端启动日志口径 | `ch5=210 个，ch12=212 个；激活 ch12：协议 162 / 库 44 / 事件 6` | `logs/server.log:20-21`（协议 162 = 频道 157 + 网关 5） |
| Web 客户端已实现上行命令号 | `1,4,5,6,7,8,9,15,16,17,19,20,21,24,25,27,28,30,31,33,34,35,36,37,38,40,42,43,44,45,46,47,48,49,72,73,74,75,83,97,98,99,142,144,153` | 45 个 |
| 缺口分组 | 公会 16、组队 11、决斗 11、副职业 10、物品 10、拍卖 8、社交 8、个人商店 6、系统 6、副本 5、时装 4、商业 4、强化 3、设置 3、邮件 2、GM 1、角色 1、账号 1、技能 1、NPC 1 | 合计 112 |

已实现的 45 个命令覆盖：账号 1、角色 6、城镇 2、副本 15、技能 2、任务 4、商业 4、强化 2、社交 1、物品 3、新手 1、邮件 4。其余全部在缺口内。

### 1.1 客户端上行帧编码（A12）

`a12Client.ts:613-627`：

```
头 13 字节：u8 cls=1 | u16 id(LE) | u32 total(LE) | u32 crc(LE) | u16 seq(LE)
密文：AES-128-ECB(无填充，尾部 0 补到 16 字节对齐)，密钥 = ASCII "7:;:78675;51;385"（A12 密钥）
total = 13 + 密文长度（即 13 + ceil16(明文长度)）
crc = checksum(seq_lo, seq_hi, 明文 body)（8 基表异或 CRC32，见 GameCrypto.checksum；Web 端只取明文、不含 AES 补零，Java 端 verify-checksum 默认 false，若开启会因补零长度不一致而校验失败）
```

关键点：**Web 客户端用 A12 密钥加密上行**。Java 层 `FrameDecoders.Channel` 用配置的 `dnf.channel.aes-key`（默认 A5 密钥 `0214799992158780`，`application.yml:66`）先解一遍，然后 `scripts-ch12` 的 `proto.a12Decrypt()` 再把「按 A5 密钥解出的原始密文」用 A5 密钥重新加密、再按 A12 密钥解密（`lib/proto.js:282-301`）。因此：

- **保留脚本现状时 Web 端必须发 A12 密钥密文**；对服务端而言任何 16 字节对齐的 aes 帧都会被解成噪声，再被 `a12Decrypt` 还原；
- `1_1_LOGIN.js` 有兜底：A12 解不开时按原始十六进制重读（说明服务端曾切换过频道密钥）；
- 42 个协议脚本不调用 `a12Decrypt`（只读固定或无字段的请求），其余 115 个调用。

### 1.2 服务端下行帧编码（A12 频道）

- `GameSession.send`（`GameSession.java:107-128`）：`7 字节头（u8 cls, u16 id, u32 total）+ 混淆体`；`cls=0`（通知）时尾部追加 `notifyPadding` 个 0 字节防客户端下溢；频道 7 字节帧不做 AES。
- Web 端 `drainFrames()` 兼容两种体：以 `78 9C`/`78 DA` 开头时视作 zlib（解压后再反混淆），否则直接反混淆。
- `0:2` 选角列表在 ch12 是**明文混淆帧**（`charlist.js:5` “uncompressed notify frames”），A5 曾经用 `proto.zlibFrame` 压缩下发（`proto.js:228-246`）。Web 端两种都支持，没问题。
- **结论**：下行方向 Web 端已找到正确的解码路径；缺口在下行通知的 id 覆盖上（见第 4 节）。

---

## 2. 服务端权威边界与客户端预测边界

判定原则：**凡影响持久化存档、跨会话可见性、经济守恒的数据，一律由服务端计算并回滚**；客户端只做表现层的预测/动画，收到回包或下行同步后以此覆盖预测值。

### 2.1 权威计算（不可被客户端预测）

| 领域 | 权威点 | 依据 |
|---|---|---|
| 掉落 | 击杀 `1:42` 由服务端判定可破坏物、roll 掉落表、任务道具直入背包、地面掉落表 `s.data.dg.drops`（换房清空）、`1:46` 拾取归属（队长线程判定） | `lib/combat.js:21,162-186`、`lib/drops.js`、`1_46` 注释 |
| 经验/升级 | 击杀经验、任务经验、结算经验全部服务端 `exp.addExp`；SP 曲线服务端算；`0:37` 推送 | `lib/exp.js`、`lib/combat.js:162-186`、`lib/settlement.js` |
| 疲劳/虚弱 | `0:36`、`0:33`、每日 06:00 重置、金币解虚弱 `1:9` 费用服务端判定 | `lib/fatigue.js`、`1_9` 注释 |
| 任务 | 接取/放弃/进度/完成的 trigger 与状态在服务端；击杀计数仅服务端接受 `huntKill`（35 号上报为抵消） | `lib/quests.js` |
| 物品/背包 | 所有空间（0 背包、1 时装、2 仓库、3 穿戴、4 交易、12 金库暂定）增删改由服务端做；`0:13` 全量、`0:14` 增量；金额钳制 `inv.LIMIT` | `lib/inventory.js:132-260`、`lib/cargo.js` |
| 商业 | 购买/出售/修理/分解/强化/合成/分解机的价格、成功判定、随机结果全部服务端；失败回滚 | `lib/shop.js`、`lib/upgrade.js`、`lib/disjoint.js`、`lib/compound.js`、`lib/lottery.js` |
| 邮件/交易/拍卖 | 金币与物品先扣后发、托管表 `trade_escrow` 两阶段提交、拍卖 `revision` 乐观锁、到期邮件结算 | `lib/trade.js:387-545`、`lib/auction.js:67-206` |
| 个人商店 | 买家先扣金币托管，店主线程校验扣物品加钱，失败退款（离线走邮件） | `lib/privatestore.js:84-171` |
| 组队/公会/决斗 | 队伍表、邀请 TTL、公会成员/职位/查重、决斗房单写者（房主线程）、结算期望值公式与段位/胜点 | `lib/party.js`、`lib/guild.js`、`lib/pvp.js:518-657` |
| 选角初始化序列 | `1:4` 之后的下行顺序（`0:13`→`0:270`→`0:2`→属性→`0:19`→`0:5`→`0:36`→`0:33`→`0:21`→`0:136`）由服务端编排 | `1_4_SELECT_CHARACTER.js:66-95` |

### 2.2 客户端预测 / 表现边界

| 领域 | 边界 | 依据 |
|---|---|---|
| 城镇移动/朝向 | 客户端本地预测移动，仅上报 `1:37`（u16 x, u16 y, u8 dir, u16 speed）；服务端只存坐标并向同区域广播 `0:22` | `1_37` 注释、`lib/town.js:150-160` |
| 副本内移动/战斗动作 | **客户端本地模拟**；服务端不校验怪物血量/伤害 | `web-client/src/dungeonEngine.ts` 无对应上行；协议里不存在伤害包（仅有 `1:42` 击杀上报） |
| 伤害数值 | **完全客户端计算**。服务端只收击杀 `1:42`（含 objId、击杀者、贡献行数与标志） | `1_42` 注释、`lib/combat.js:21-124` |
| 消耗品效果 | 服务端只扣数量并校验规则（城镇/副本、冷却）；HP/MP 恢复量由客户端按 PVF 执行 | `1_47` 注释、`lib/consumable.js` |
| 复活币使用 | `1:44` 服务端扣主背包 slot 1 的复活币、判死亡态；`0:14` 同步 | `1_44` 注释、`lib/combat.js:209` |
| 城镇特效/场景 | 表现层 | — |

### 2.3 不宜让客户端「算出来再报」的协议

以下请求**语义上就是客户端上报**，但服务端仍做二次校验或结果覆盖：

- `1:49` 通关评分：**以 `lib/settlement.js:159-181` 的 `playResult(s, pkt)` 实现为准，只采信请求首字节 `body[0]`（0..100 的实时评分）**：`b0 <= 100` → `d.lastA12Score = b0`、`d.lastScore = b0`、`d.lastGrade = 0xFF`；`b0 > 100` → `lastA12Score = null` 并 `log.warn`（`SET_PLAY_RESULT 首字节异常`），此时 `sendClear` 回退用副本累计分（`d.lastScore` / `d.totalScore`）。随后回 `1:49 {1}`；Boss 已死且尚未结算时发 `0:34` + `0:35`。段位/经验由服务端用 `buildA12PlayResult`（读 `etc/ranksysteminfo.etc`，回退路径用 `normalizeRank`）计算，**客户端分数只决定服务端认定的原始分，奖励与段位仍由服务端产出，不能直接当奖励**。
  - ⚠ 与脚本注释的差异：`channel/1_49_SET_PLAY_RESULT.js` 的 `@desc` 仍写着「偏移 12 队伍分、偏移 20 评分码 30..105、偏移 24 个人分」的旧版布局——那是旧 C# 注释，**服务端实现不按偏移 12/20/24 采信**，其余字段（队伍分、评分码、个人分）在本实现下被忽略。Web 端构造 `1:49` 时应把 `body[0]` 设为 0..100 的实时评分（见 §5「1:49」行）。
- `1:42` 击杀：服务端按怪物定义决定经验与掉落；客户端上报的怪物 id 必须与服务端房间一致。
- `1:61` 决斗成绩：66 字节上报，服务端取 `[22..53]` 8×u32 得分项求和，5 秒超时兜底结算。
- `1:74` 翻牌、`1:44`/`1:29` 等随机项：奖励由服务端 roll 后下发（`0:14` 增量），客户端不能预知。
- `1:51` 装备磨损：客户端上报每一下使用，服务端扣耐久。
- `1:35` 任务进度上报、`1:42` 击杀上报：服务端以自己计数为准，上报只作抵消。

---

## 3. 缺失协议补齐清单（112 项，全量）

图例：
- **回包/下行** 中 `1:x {…}` 表示服务端回复（cls=1, id=x）；`0:x` 表示服务端通知（cls=0）。
- **优先级**：P0 = 进入城镇后多人/经济/系统闭环必需，本轮必须补齐；P1 = 进阶功能或非关键玩法，第二轮补齐；P2 = 遥测/无交互，静默兼容即可（不需要完整 UI）。
- 「未确认」= 脚本注释写明未在 DNF_TESCH.exe/A12 客户端实测，格式以脚本为准但可能随版本有出入。

### 3.1 组队（11 项）

| 号 | 名称 | 脚本 | 请求/字段依据 | 所需 send / 回调 | 优先级 |
|---|---|---|---|---|---|
| 2 | SET_IP | `channel/1_2_SET_IP.js` → `party.registerPeerAddress` | u8 NAT(1..4) + u32 内网IP + u32 外网IP + u16 端口 + u32 MTU(576..65507) + u32 长度 + 字符串；外网 IP 必须等于 TCP 源地址；无回包 | send: 登记 P2P 地址；recv: 无；回调：无（可选 `onPeerAddress`） | P1（无 UDP，P2P 不可用） |
| 10 | REQ_PEER | `channel/1_10_REQ_PEER.js` → `party.invite` / `trade.handlePeer` | u16 目标 actor + u8 类型(0 组队/1 交易/2 决斗) + u32 参数；type=2 统一回 `{0,19,2}`。回 `1:10 {1}`，失败 `{0,err,type}`（3 不在线、4 满员、18 已有队伍、19 无效）。邀请对象收 `0:7`：组队 `{u16 actor,u8 0,u32 参数,u16 疲劳,u16 健康度}`（11 字节）；交易 `{u16 actor,u8 1,u32 参数,u32 createdAt}`（11 字节，`trade.js:60`） | send: inviteParty/inviteTrade；recv: `0:7` → 按 u8 type 分派：type=0 `onPartyInvite`、type=1 `onTradeInvite`；回包 `onPartyInviteResult(ok)` | P0 |
| 11 | RES_PEER | `channel/1_11_RES_PEER.js` → `party.accept/reject`、`trade.accept/reject` | u16 邀请方 actor + u8 类型 + 4 字节 + u8 标志(0x83=拒绝)。接受回 `{1,u16 actor,u8 type}`（交易 `{1,u16,u8, u8 0}`），拒绝回 `{0,0,type}`；邀请方收 `0:8`：组队 `{u16 应答者,u8 0,u32 邀请方 actor}`（7 字节）；交易 `{u16 应答者,u8 1,u32 arg,u8 0,u32 createdAt}`（12 字节，`trade.js beginPeer`）；失败 `{0,err,type}` | send: respondParty(type, accept)；recv `0:8` → 按 u8 type 分派：type=0 `onPartyAccepted`、type=1 `onTradeAccepted` | P0 |
| 12 | SET_PARTY_INFO | `channel/1_12_SET_PARTY_INFO.js` → `party.setInfo` | u8 标题(0..6；0 时再 u32 长度 + 队名≤31 字节 GBK) + u8 人数上限(1..4) + 2 字节。无队伍=创建(0:9 模式 0)，有队伍=队长修改(模式 1)。回 `1:12 {1}` 或 `{0, err}`（4/8/19） | send: setPartyInfo；recv: `0:9` 模式 0/1；回调 `onPartyInfo` | P0 |
| 13 | LEAVE_PARTY | `channel/1_13_LEAVE_PARTY.js` → `party.leave` | 空载荷。副本中回 `{0,19}`；成功 `{1}`；成员收 `0:9` 模式 2（队长顺延），最后一人 `0:9` 模式 3 | send: leaveParty | P0 |
| 14 | WALKOUT_PARTY | `channel/1_14_WALKOUT_PARTY.js` → `party.control` | u8 座位(0..3)。仅队长（否则 8）；全队先 `0:10 {u8 座位, u8 0}` 再 `0:9` 模式 2；回 `{1}` 或 `{0,err}` | send: kickParty(seat) | P0 |
| 131 | CHANGE_HOST | `channel/1_131_CHANGE_HOST.js` → `party.control` | u8 座位。仅队长（8）；全队 `0:26 {u8 座位}` + `0:9` 模式 2；回 `{1}`/`{0,err}` | send: changePartyHost(seat) | P0 |
| 79 | REQUEST_MEMBER_ENTER | `channel/1_79_REQUEST_MEMBER_ENTER.js` → `mentor.requestJoin` | u32 长度 + 角色名（<30 字节）。对方收 `0:73 {u16 等级, 名字}`；回 `1:79 {1,u8 name}` 或 `{0,name,错误}`（41/49 等） | send: requestMentor；recv `0:73` → `onMentorInvite` | P1 |
| 80 | REQUEST_MEMBER_ENTER_REPLY | `channel/1_80_REQUEST_MEMBER_ENTER_REPLY.js` → `mentor.reply` | u8 决定（0/1 接受 2..4 拒绝）。邀请方收 `0:74 {u8 决定, u8 0/1 身份/2 对方是师父?, u8 等级, 名字}`；自己回 `{1,u8 身份,u8 等级,u8 名字}`；无邀请 `{0}` | send: replyMentor；recv `0:74` + `1:82` 列表 | P1 |
| 81 | MEMBER_SECEDE | `channel/1_81_MEMBER_SECEDE.js` → `mentor.remove` | u32 长度 + 角色名。回 `{1, 名字}` 或 `{0, name, 21}`；双方刷新 `1:82` | send: severMentor | P1 |
| 227 | UDP_CHARACTERISTIC | `channel/1_227_UDP_CHARACTERISTIC.js` | u16 类别(0 组队结果/1 延迟/2 异常退出) + u16 + u16；只记日志、不回包 | 无需实现（遥测） | P2 |

### 3.2 公会（16 项）

| 号 | 名称 | 脚本/库 | 请求/字段依据 | 所需 send / recv / 回调 | 优先级 |
|---|---|---|---|---|---|
| 70 | CALL_GUILD_MEMBERS | `1_70` → `guild.sendMembers(false)` | 空请求。回 `1:70 {u8 1, u32 公会id, lenStr 名字, u32 积分, u16 总人数, u8 页数, 成员…}`，每页≤96，续页 `1:149`；成员行 = `lenStr 名字 + lenStr 备注 + u16 等级 + u8 职业 + u8 转职 + u8 频道/255 + u8 0 + u8 0 + u8 职位 + u32 0`；无公会 `{0}` | send: requestGuildOnline（上线自动推送） | P0 |
| 71 | CALL_GUILD_CREATE_RIGHT | `1_71` → `guild.create` | 空请求（先经 166/167）。错误码 109 未查名/113 未查地址/32 已在公会/31 金币不足/33 冲突；成功 `{1}` + `0:71 {u32 公会id, 名字}` + `0:14` 金币 + `0:139`/`0:70`/`1:70` | send: createGuild；回调 `onGuildCreated` | P0 |
| 76 | CALL_GUILD_LEVEL_UP | `1_76` → `guild.levelUp` | 空请求。会长（36）且经验≥下一级（3）；`0:14` 金币；失败 34/36/3/31；成功 `{1}` 后全体 sync | send: upgradeGuild | P0 |
| 77 | GUILD_INFO | `1_77` → `guild.sync` | 空请求；**不回 1:77**，重发 `0:139` 职位 + `0:70` 信息 + `1:70` 在线成员 | send: refreshGuildInfo（或上线自动） | P1 |
| 136 | SET_SUB_GUILD_MASTER | `1_136` → `guild.changeMember('grade')` | u32 长度 + 名字 + u8 职位(0/2/3/4)。成功 `{1, u8 0, 名字, u8 新职位}`；目标收 `0:152 {u8 职位}`；失败 34/36/3/87/85/88/101/102/89 | send: setGuildGrade | P0 |
| 149 | CALL_GUILD_MEMBERS_NEXT | `1_149` → `guild.sendMembers(false)` | 空请求；重发完整在线成员列表（同 70），仅当 1:70 分页后续读时用 | send: guildMembersNext | P1 |
| 150 | CALL_GUILD_ALL_MEMBERS | `1_150` → `guild.sendMembers(true)` | 空请求。回 `1:150 {1, u32, 名字, u32 积分, u16 总人数, u8 页, 成员…}`（含离线，频道 255），续页 `1:151`；无公会 `{0}` | send: requestGuildAllMembers | P0 |
| 151 | CALL_GUILD_ALL_MEMBERS_NEXT | `1_151` → `guild.sendMembers(true)` | 空请求；重发完整列表（同 150） | send: guildAllMembersNext | P1 |
| 161 | CALL_GUILD_INVITE | `1_161` → `guild.invite` | u32 长度 + 名字。成功 `{1}`，目标收 `0:159 {lenStr 公会名, lenStr 邀请人}`；失败 3/35/34/36/38(满300)/39/77 | send: inviteGuild；recv `0:159` → `onGuildInvite` | P0 |
| 162 | REPLY_GUILD_INVITE | `1_162` → `guild.reply` | u8 1 接受/0 拒绝。无邀请/过期 103；邀请人收 `0:160 {u8 结果(错误或决定), [接受时 lenStr 我的名字]}`；接受成功 `{1}`，拒绝不回包 | send: replyGuildInvite | P0 |
| 163 | REQUEST_GUILD_SECEDE | `1_163` → `guild.changeMember('leave'/'expel')` | u32 长度 + 名字（长度 0 = 自己退）。成功 `{1, u8 1 退出/2 开除, lenStr 公会名, lenStr 名字}`；全体 `0:59 {u32 公会, u32 角色, u8 1/2, lenStr 公会名, lenStr 名字}`；失败码同 136 | send: guildLeave/expel | P0 |
| 164 | NOTIFY_MESSAGE_TO_GUILD | `1_164` → `guild.setMessage` | u32 长度 + 公告 ≤100 字节。会长/副会长（36）；成功 `{1}`，全体 `0:153 {lenStr 公告}`；失败 108/34/36 | send: setGuildMessage; recv `0:153` | P1 |
| 165 | GUILD_MASTER_DELEGATE | `1_165` → `guild.changeMember('delegate')` | u32 长度 + 名字（须为副会长，否则 86）。成功 `{1}`；全体 `0:161 {lenStr 新会长名}`，新会长 `0:162`；会长降为职位 3 | send: delegateGuild | P0 |
| 166 | CHECK_GUILD_NAME_DOUBLE | `1_166` → `guild.checkIdentity` | u32 长度 + 公会名（1..22 字节 GBK，无空白控制符）。可用 `{1}` 并记住；否则 `{0,108 非法/107 已存在}` | send: checkGuildName | P0 |
| 167 | CHECK_GUILD_ADDRESS_DOUBLE | `1_167` → `guild.checkIdentity` | u32 长度 + 地址（1..12 字节 [A-Za-z0-9_]，不以 _ 开头）。可用 `{1}`；否 `{0,112/111}` | send: checkGuildAddress | P0 |
| 168 | OPEN_GUILD_CREATE_WINDOW | `1_168` → `guild.openCreateWindow` | 空请求；清除 166/167 的查重结果，**不回包** | send: openGuildCreate | P1 |

> 公会下行补全（Web 端目前都没有 case）：`0:70` 公会信息 `lenStr 名字 + u8 是否会长 + u8 等级 + u8 等级>0 + u16 人数 + u8 2 + u32 积分 + u8 0 + u32 经验 + u16 技能点 + u8 0 + lenStr 公告 + u8 0 + u8 0 + u32 0`；`0:71`；`0:139 {u8 职位}`；`0:152 {u8 职位}`；`0:59`；`0:153 {lenStr}`；`0:159`；`0:160`；`0:161 {lenStr}`；`0:162`（空体）。

### 3.3 拍卖行（8 项）

| 号 | 名称 | 脚本/库 | 请求/字段依据 | 所需 send / recv / 回调 | 优先级 |
|---|---|---|---|---|---|
| 192 | AUCTION_ASK_AVERAGE_PRICE | `1_192` → `auction.askAverage` | u32 物品 + u8 强化（5 字节）。成功回 `1:192 {u8 1, u32 近30天成交均价}`（无失败分支；`auction.askAverage` 始终返回均值，无成交时为 0） | send: askAuctionAverage；回调 `onAuctionAverage(ok, price)` | P0 |
| 193 | AUCTION_REGIST_ITEM | `1_193` → `auction.register` | u8 空间(0) + u8 槽 + u32 物品 + u32 数量 + u32 起拍价 + u32 一口价（18 字节）。押金 10000、72h、上限 10 件、一口价必须 >0 且 bid≤buyout；错误 150/146/144/149/145；成功 `{1}` + `0:14`（物品格+金币） | send: registAuction；回调：无直接成功字段，需 0:14 刷新 | P0 |
| 194 | AUCTION_REGIST_CANCEL | `1_194` → `auction.cancel` | u64 拍卖 id（脚本读低 32 位）。成功 `{1}`（物品经系统邮件退回，押金不退）；失败 `{0,151}` | send: cancelAuction | P0 |
| 195 | AUCTION_BIDDING | `1_195` → `auction.bid` | u32 出价 + u64 拍卖 id（12 字节，偏移顺序：先 u32 出价再 u64 id）。错误 145/154/153/155/150；成功 `{1}` + `0:14` 金币；一口价立即成交 | send: bidAuction | P0 |
| 196 | AUCTION_SEARCH_BY_ITEM_KEY | `1_196` → `auction.search` | u32 偏移 + u8 最低强化 + u8 最高强化 + u8 物品数(1..20) + u16 分类 + N×u32 物品。回 `1:196 {u8 1, u32 总数, u16 本页数, 行…}`，每页 60；行 = `u64 id + u32 当前价 + u32 一口价 + u32 0xFFFFFFFF + 21 字节卖家 + u8 剩余小时 + 物品块 + u32 0`；物品块 = `u8 封装 + u32 物品 + u8 强化 + u32 数量/品级种子 + u16 耐久 + u32 0 + u8 0 + u16 0 + 4×u32 0` | send: searchAuctionByItem；回调 `onAuctionRows` | P0 |
| 197 | AUCTION_SEARCH_BY_NO_ITEM_KEY | `1_197` → `auction.search` | u32 偏移 + u16 分类 + u8 稀有度(6 不限) + u8 最低强化 + u8 最高强化 + u8 最低等级 + u8 最高等级（11 字节）。**回包号是 1:196** | send: searchAuctionByCondition | P1 |
| 198 | AUCTION_MY_REGISTED_ITEM_INFO | `1_198` → `auction.mine` | 空请求。先领取拍卖行系统邮件，再回 `1:198 {1, u8 数, 行…}`；行 = `u64 id + u32 当前价 + u32 一口价 + 13 字节卖家 + u8 剩余小时 + 物品块` | send: myAuctions | P0 |
| 199 | AUCTION_MY_BIDDING_INFO | `1_199` → `auction.myBids` | 空请求。先领取拍卖行系统邮件，再回 `1:199 {1, u16 数, 行…}`；行 = `u64 id + u32 当前价 + u32 一口价 + 13 字节卖家 + u32 最高价 + u32 0 + u8 剩余小时 + 物品块`（仅我是最高出价者且未结束） | send: myBids | P0 |

> 说明：`1:198/199` 会**先隐式领取系统邮件**（拍卖结算/退回），Web 端必须处理随之而来的 `0:14` 与可能变化的金币/物品，否则会与本轮已实现的邮件/金币 UI 漂移。`0:197` 拍卖行服务状态（`social.js:420` 发送 `{u8 1}`）也是新下行，需加 case。

### 3.4 决斗（PVP，11 项）

| 号 | 名称 | 脚本/库 | 请求/字段依据 | 所需 send / recv / 回调 | 优先级 |
|---|---|---|---|---|---|
| 53 | MAKE_PVP_ROOM | `1_53` → `pvp.create` | u8 标题号(0=自定义) + [标题 0：u32 长 + 房名≤29] + u16 地图序号 + u8 有密码 + [u32 长 + 密码≤8] + u8 练习。**成功不回包**，房间列表 `0:41` 发本频道，自己收 `0:23`（区域 254）；失败 `{0,err}`（19/4） | send: createPvpRoom；recv `0:41`/`0:23`；`onPvpRooms` | P0 |
| 54 | ENTER_PVP_ROOM | `1_54` → `pvp.join` | u16 房间号 + u8 有密码 + [u32 长 + 密码]。成功：`0:41` 该房间、`0:43` 座位（本频道）、`1:54 {1, 8×u8 准备}`、`0:23`；失败 `1:54 {0, err}`（4/6/19） | send: joinPvpRoom；`onPvpSeats` | P0 |
| 55 | SET_PVP_SEAT_STATE | `1_55` → `pvp.request('seat')` | u8 座位 + u8 状态（0..2 队伍、3/4、254 离开/踢出、255 关闭空座）。成功不回包，`0:43` 发本频道；离开者收 `0:24`；失败 `{0, 8/19}` | send: setPvpSeat | P0 |
| 56 | SET_PVP_READY_STATE | `1_56` → `pvp.request('ready')` | u8 准备(0/1)。非房主→`0:44 {u8 座位, u8 1/0}` 发成员；房主准备=开战：未全部就绪 22、<2 人或双方无人 14、团队人数不等 14；开战发 `0:44`、`0:45 {u8 地图, u8 模式}`、`0:42`；失败 `{0,err}` | send: setPvpReady | P0 |
| 57 | SET_PVP_TEAM_MODE | `1_57` → `pvp.request('mode')` | u8 模式（线上 0..4 = 服务端 1..5）。仅房主（8）；重新分队并 `0:43`；失败 `{0,err}` | send: setPvpMode | P0 |
| 58 | DIE_PVP_CHARACTER | `1_58` → `pvp.request('die')` | u16 击杀者 actor（0xFFFF 无）。成员收 `0:46 {u8 阵亡座位, u8 击杀者座位/255}`；只剩一方时发 `0:49` 请求成绩；失败 `{0,err}` | send: pvpDied；`onPvpDeath` | P0 |
| 59 | PVP_TIME_OUT | `1_59` → `pvp.request('timeout')` | 载荷不读取（A12 不处理 59，本服扩展）。触发 0:49；不回包 | 可不实现（服务端有计时兜底）；如实现：无参请求 | P2 |
| 60 | END_PVP_RESULT | `1_60` → `pvp.request('end')` | 空请求。结算(`0:47`)后各成员确认，全员确认后回等待：胜者当房主、`0:44` 取消准备、`0:43`、`0:42`；失败 `{0,19}` | send: confirmPvpResult | P0 |
| 61 | RES_PVP_RANK | `1_61` → `pvp.request('report')` | 66 字节 + `[22..53]` 8×u32 得分项、`[58..61]` u32 战斗毫秒；其余未解析。收到 `0:49` 后上报；全员/5 秒超时结算 → `0:48 {u32 胜, u32 负, u32 决斗经验, u32 段位下限, u32 上限, u8 段位, u8 0}` + `0:47`；失败 `{0,err}` | send: reportPvpRank（构造 66 字节）；`onPvpRecord`、`onPvpResult` | P0 |
| 62 | SET_PVP_MAP_INDEX | `1_62` → `pvp.request('map')` | u16 地图序号（etc/pvpmapbasicdata.etc [pvp map order] 下标，0 随机）。房主（8）；`0:42` 发本频道；失败 `{0,err}` | send: setPvpMap | P1 |
| 101 | QUICK_JOIN_ROOM | `1_101` → `pvp.quickJoin` | u8 0。进本频道有空位/无密码/等待中的房间，无则新建；成功先回 `{1}` 再同 53/54（`0:41`、`0:43`、`1:54`、`0:23`）；失败 `{0,err}` | send: quickJoinPvp | P0 |

> 决斗下行补全（Web 端均无 case）：`0:41 房间列表` = `u16 数 + N×(u16 id, u8 标题, [标题 0：lenStr 名], u8 状态, u8 房主座位, u16 地图, u8 模式, 8×(u8 队伍, u16 actor), u8 有密码, u32 扩展)`；`0:42` = `u16 id + u8 状态 + u8 房主座位 + u16 地图 + u8 模式 + u32 扩展`；`0:43` = `u16 id + u8 模式 + u8 8 + 8×(u8 座位, u8 队伍, u16 actor)`；`0:44` = `u8 座位 + u8 就绪`；`0:45` = `u8 地图 + u8 模式`；`0:46` = `u8 阵亡座位 + u8 击杀者座位`；`0:47` = `u8 胜者座位 + u32 胜点 + u8 段位 + i32 经验增减 + u8 排名数 + N×(u16 actor, u32 得分, u8 段位, u32 经验, u32 下限, u32 上限, u32 击杀, u32 死亡) + u16 第一名 actor + u16 0xFFFF + u32 0 + u8 平局标志`；`0:48` = 见 61；`0:49` 空体。决斗聊天走 `0:12`（type 5 全房 / 9 同队，C# 格式 `u8 type + u16 actor + u8 1 + u32 len + bytes`）。

> PVP 关键规则（服务端权威，Web 端只表现）：模式 `线上 0..4 → 服务端 1..5`，练习房模式 6；进入房间区域 `0:23` 带额外 `u8 3`（A12 EnterRoomArea）；结算公式见 `lib/pvp.js:518-633`（期望值、段位下限保护 10..15 段不掉、胜点奖项）。**Web 端不要把胜点/段位/经验当成可预测值**。

### 3.5 交易（社交组，1 项）

| 号 | 名称 | 脚本/库 | 请求/字段依据 | 所需 send / recv / 回调 | 优先级 |
|---|---|---|---|---|---|
| 26 | SET_TRADE_STATE | `1_26` → `trade.setState` | u8 状态（0/1 准备、2 取消、3 确认、4 重置）。错误 1 不在交易 / 7 状态不允许 / 19 对方离开 / 4 背包满。双方确认进入两阶段提交；**最后确认方回包延迟到提交完成后**。状态变化 `0:17 {u16 actor, u8 state}` ×2（双方），关闭 `0:16 {u8 0, u8 0}`，完成 `0:18 {u16 数量, N×(u16 交易槽, u16 背包槽)}` | send: setTradeState；recv `0:7/0:8/0:15/0:16/0:17/0:18`；回调 `onTrade*` | P0 |

> 交易相关的完整闭环还需要：`1:10/1:11` type 1（见组队表）、`1:19`（Web 已实现，但**必须支持 space 4 交易栏**，见第 5 节）、以及 `0:15` 交易栏更新。`1:26` 的确认方回包异步，Web 端不要用「发完等回包」的同步 spinner 当唯一状态源，应以 `0:17`/`0:18` 为准。

### 3.6 好友 / 黑名单 / 师徒（社交组 8 项）

| 号 | 名称 | 脚本/库 | 请求/字段依据 | 所需 send / recv / 回调 | 优先级 |
|---|---|---|---|---|---|
| 63 | ADD_FRIEND | `1_63` → `friends.addFriend` | u32 长度 + 角色名（<30 字节）。成功 `{1, lenStr 名字, u8 等级, u8 职业, u8 转职, u32 角色id, u8 频道, u8 频道}`；目标在我黑名单时同时回 `1:129 {1, 名字}`；随后 `syncStatus` 逐条 `0:54/0:55`；失败 1/90/18/4 | send: addFriend；`onFriends` | P0 |
| 64 | REMOVE_FRIEND | `1_64` → `friends.removeFriend` | u32 长度 + 角色名。成功 `{1, 名字}`；失败 1/21 | send: removeFriend | P0 |
| 128 | REGISTER_TO_BLACKLIST | `1_128` → `friends.addBlack` | u32 长度 + 角色名。成功 `{1, 名字}`；如删了好友则回 `1:64 {1, 名字}`；失败 76/90/74/78 | send: addBlacklist | P0 |
| 129 | DELETE_TO_BLACKLIST | `1_129` → `friends.removeBlack` | u32 长度 + 角色名。成功 `{1, 名字}`；失败 76/75 | send: removeBlacklist | P0 |
| 130 | REQUEST_BLACKLIST | `1_130` | 空请求。回 `1:130 {u8 1, u8 数, N×(u32 长度 + GBK 名字 + u8 年-1900 + u8 月-1 + u8 日)}` | send: requestBlacklist | P0 |
| 82 | CALL_MEMBER_LIST | `1_82` → `mentor.sendList` | 空请求。回 `1:82 {u8 1, 师父条目, u8 徒弟数, 徒弟条目…}`；条目 = `u8 频道/255 + u8 等级 + lenStr 名字 + u8 0 + u8 经验等级 + u32 本级经验 + u32 本级跨度`；无师父为 `{255,0,"",0,0,0,0}` | send: requestMentorList | P1 |
| 273 | CHANGE_EMOTION | `1_273` | u16 表情编号（etc/emotionexpressiondata.etc type≠2）。成功 `{1, u16 表情}` 并推外观 `0:2`；失败 `{0,1}`；存 `ch.kv 'emotion'` | send: changeEmotion | P1 |

> 好友下行：`0:56` = `u8 数 + N×(u8 频道/255, u8 对方拉黑我, u8 在线, 30 字节名字, u16 等级, u8 职业, u8 转职, u32 角色id, u8 频道)`；`0:54/0:55` = `u8 频道 + lenStr 名字 + u8 拉黑标记`。社交私聊/喇叭：`0:65` = `u8 type + u8 err + lenStr name + u8 1 + lenStr 文本`；喇叭 `0:130`（不同体，见 social.js 广播）。`1:17` 聊天类型扩展（私聊 1/7/33、喇叭 13/14/15、组队 2、决斗 5/9、公会 6、师徒 8）Web 端目前只发 type=0 的区域聊天，需要扩展接口。

### 3.7 个人商店（6 项）

| 号 | 名称 | 脚本/库 | 请求/字段依据 | 所需 send / recv / 回调 | 优先级 |
|---|---|---|---|---|---|
| 85 | BUY_PRIVATE_STORE_ITEM | `1_85` → `privatestore.buy` | u16 摊位格 + u32 数量（店主为最近 86 浏览的摊位）。买家先扣金币托管，异步完成；成功 `{1, u32 金币, u32 胜点, u32 点券, u16 槽位, u32 物品, u32 数量/种子, u8 强化, u16 耐久, u32 附魔, u8 增幅类型, u16 增幅数值}` + `0:14`；失败 `{0, 57/10/4}` 并自动退款；**调查异步，先回可能迟**；回调 `onPrivateStoreBought` | send: buyPrivateStore | P0 |
| 86 | ENTER_PRIVATE_STORE | `1_86` → `privatestore.browse` | u16 店主 actor。回 `{1, u16 店主, u8 件数, N×(u16 格, u32 单价, u32 物品, u32 数量, u8 强化, u16 耐久, u32 附魔, u8 增幅类型, u16 增幅数值)}`；不存在 `{0,3}`；回调 `onStoreBrowse` | send: enterPrivateStore | P0 |
| 87 | EXIT_PRIVATE_STORE | `1_87` | 空请求。回 `{1}` | send: exitPrivateStore | P1 |
| 88 | CREATE_PRIVATE_STORE | `1_88` → `privatestore.create` | 载荷不解析；需城镇、非副本。回 `{1}` 或 `{0,3}` | send: createPrivateStore | P1 |
| 89 | REMOVE_PRIVATE_STORE | `1_89` → `privatestore.close` | 空请求。回 `{1}` 或 `{0,3}`；注销并向同区域 `0:81 {u16 actor, u32 0}`（空标题） | send: removePrivateStore | P1 |
| 90 | COMPLETE_PRIVATE_STORE | `1_90` → `privatestore.complete` | u32 标题长度(1..40) + 标题 + u8 件数(1..14) + N×(u16 摊位格<14, u32 单价, u8 空间(0), u16 背包槽, u32 数量)。回 `{1}`/`{0,3}`；同区域 `0:81 {u16 actor, lenStr 标题}`；回调 `onStoreTitle` | send: completePrivateStore | P0 |

> 下行：`0:81` 摊位标题（`u16 actor + lenStr 标题`，空标题=收摊）；`0:82` 售出通知（店主）：`u8 1 + u32 金币 + u32 物品 + u16 摊位格 + u32 数量 + lenStr 买家名 + u32 金额 + u32 0`；`0:83` 摊位库存更新：`u16 摊位格 + u32 剩余`。服务端说明：物品摆摊期间**仍留在店主背包**（A12 移出），店主下线/移动后商品自动失效 → Web 端应把「摊位失效」当成常态处理（购买返回 57）。

### 3.8 物品 / 强化 / 时装 / 商业 / 副职业 / NPC / 副本 / 系统 / 设置 / GM / 邮件（其余项）

| 号 | 分类 | 名称 | 脚本/库 | 请求/字段依据 | 所需 send / recv / 回调 | 优先级 |
|---|---|---|---|---|---|---|---|
| 18 | 物品 | DELETE_ITEM | `1_18` → `inventory.deleteItems` | u8 空间(0 背包/1 时装) + u8 条数(1..100) + N×(u16 原因(1 城镇/2 副本材料), u16 槽, u32 物品, u32 数量)。成功 `{1, u8 空间, u8 条数, N×(u16 槽, u32 数量)}`；失败 `{0, 23, 空间}`；全部校验通过才删 | send: deleteItems | P0 |
| 29 | 物品 | LOTTERY | `1_29` → `lottery.openLottery` | u16 主背包槽。成功 `{1, u16 礼盒槽, u16 结果槽, u32 物品, u32 数量/品级种子, u16 耐久, u8 强化, u8 增幅类型, u16 增幅数值}` + `0:14`；失败 `{0, 14/17/4}`；非礼盒可丢弃时按 C# 删除回 `{1, u16 槽}` | send: openLottery | P1 |
| 32 | 物品 | USE_ETC_ITEM (A12 INCREASE_STATUS) | `1_32` → 消耗品逻辑 | u16 主背包槽位（脚本兼容 2 或 16 字节载荷）。成功回 12 字节 `{1, u16 槽, u8 效果类型, u32 实际值, u16 升级奖励 SP, u16 奖励 TP}`；随后按类型推 `0:37/0:2/0:19/0:21/0:14` | send: useEtcItem | P1 |
| 51 | 物品 | USE_EQUIP | `1_51` → `consumable.wear` | u8 穿戴栏位 0..22。成功 `{1, u8 栏位}`；不在副本/无装备 `{0,19}`；耐久 0 `{0,11}` | send: reportEquipWear | P1 |
| 170 | 物品 | USE_BOOSTER_ITEM | `1_170` → `lottery.openBooster` | u16 主背包槽。成功 `{1, u16 槽, u32 剩余, u16 奖励数, N×(u32 物品, u32 数量)}` + `0:14`；失败 `{0,17/4}` | send: useBooster | P1 |
| 220 | 物品 | GET_FREE_COIN | `1_220` → `lottery.freeCoinEligible` | 空请求。回 `{1, u8 是否发放}` + `0:14` + `0:191 {u8 0 可领/1 不可领}` | send: getFreeCoin；recv `0:191` | P1 |
| 221 | 物品 | MULTI_BOX_LOTTERY | `1_221` → `lottery.openMulti` | u8 种类(0/3 普通,1,2) + u16 箱子槽 + u16 钥匙槽。成功 `{1, u8 种类, u16 箱槽, u16 钥匙槽, u16 数量, N×(u16 槽, u32 物品, u32 数量, u16 耐久, u8 公告)}` + `0:14`；失败 `{0,17/4}` | send: openMultiBox | P1 |
| 286 | 物品 | REQUEST_ITEM_LOCK | `1_286` → `itemlock.change` | u8 空间 + u16 槽。成功 `{1, u8 空间, u16 槽}` + `0:270`；失败 `{0,19}`/`{0,21}` | send: lockItem；recv `0:270` | P0 |
| 287 | 物品 | REQUEST_ITEM_UNLOCK | `1_287` | u8 空间 + u16 槽。成功 `{1, u8 空间, u16 槽, u32 0}` + `0:270`；失败 `{0,19/21}` | send: unlockItem | P0 |
| 288 | 物品 | REQUEST_ITEM_UNLOCK_CANCEL | `1_288` | u8 空间 + u16 槽。成功 `{1, u8 空间, u16 槽}` + `0:270`；失败 `{0,19/21}` | send: cancelUnlock | P1 |
| 84 | 强化 | MOD_ITEM_ATTR | `1_84` → `upgrade.modAttr` | u16 装备槽 + u32 装备编号 + u16 道具槽。成功 `{1, u16 道具槽, u32 剩余, u16 操作(1 封装/2 万花筒)}` + `0:14`；失败 `{0,19/199}` | send: modItemAttr | P1 |
| 218 | 强化 | INVEST_ITEM_AMPLIFY_OPTION | `1_218` → `upgrade.amplify` | u8 模式(0 增幅/1 重新) + u16 装备槽 + u32 装备编号 + u16 材料槽 + u32 材料编号。成功 `{1, u8 模式, u16 材料槽, u32 剩余, u16 装备槽, u8 增幅类型, u16 增幅数值}`；失败码多（17/19/199/8/22/20/21/18/23） | send: amplifyItem | P1 |
| 290 | 强化 | ENCHANT_BY_BEAD | `1_290` → `upgrade.beadEnchant` | u8 0 + u16 宝珠槽 + u8 0 + u16 装备槽。成功先 `0:14` 再 `{1}`；失败 `{0,17/23/199}` | send: enchantByBead | P1 |
| 102 | 时装 | COMPOUND_AVATAR | `1_102` → `avatar.compoundAvatar` | 22/32 字节：u16 工具槽 + u16 时装1槽 + u32 时装1 + u16 时装2槽 + u32 时装2 + u32 指定产物 + u16 属性选项 + u8 是否随机 + u8 模式(0 普通/1 黄金)。成功 `{1, u8 消耗数, N×(u8 空间, u16 槽, u32 数量), u16 结果槽, u32 物品, u32 剩余秒数, u16 durability（属性选项，非固定 30）, u32 30, 30 字节插槽}`；失败 `{0, 22/17/23}` | send: compoundAvatar | P1 |
| 214 | 时装 | USE_AVATAR_EMBLEM | `1_214` → `avatar.useEmblem` | u16 时装槽 + u32 时装编号 + u8 0 + u8 N + N×(u16 徽章槽, u32 徽章编号, u8 插槽序号)。成功 `{1, u8 N, N×(u16 徽章槽, u32 剩余)}` + `0:14`；失败 `{0,17}` | send: useAvatarEmblem | P1 |
| 215 | 时装 | DISJOINT_AVATAR | `1_215` → `avatar.disjointAvatar` | u16 时装槽 + u32 时装编号。成功 `{1, u16 槽, u16 产物数, N×(u8 槽, u32 物品, u32 数量)}` + `0:14`；失败 `{0,17/23/4}` | send: disjointAvatar | P1 |
| 219 | 时装 | ADD_AVATAR_SOCKET | `1_219` → `avatar.addSocket` | u16 时装槽 + u32 时装编号 + u16 道具槽。成功 `{1, u16 时装槽, u16 道具槽}` + `0:14`；失败 `{0,17/23}` | send: addAvatarSocket | P1 |
| 67 | 商业 | BUY_CERASHOP_ITEM | `1_67` → `cashshop.readPurchases/purchase` | u8 0 + u8 件数 + N×(u8 付款方式, u8 选项[A12 才有], u8 期限, u32 商品, u8 选项数, N×(u32, u8), u8 礼包选择数, N×(u32,u16,u16))；脚本兼容 60 版（无「选项」字节）。每件回 `1:67 {u8 ok, [u8 err], u8 0, u32 分类, u32 商品, u32 序号, u32 总数, u32 0xFFFFFFFF, [u16 奖励数, N×(u32 物品, u32 数量)]}`；成功推 `0:53` 点券，契约推 `0:66 {u16 2, u8 kind, u32 剩余}`、仓库扩容 `0:66 {u16 7, u16 新容量}`；失败码 21/1/11/10/4 | send: buyCashShopItem；recv `0:53`/`0:66` | P1 |
| 68 | 商业 | A12_CASH_BUTTON_PROBE | `1_68` | 空请求。回 `{1, u32 0, u32 0}` + `0:53` | send: cashButtonProbe | P2 |
| 234 | 商业 | USE_VENDING_MACHINE | `1_234` → `lottery.useVending` | u32 售货机编号 + u32 分组 + u16 材料槽。成功 `{1, u16 槽, u32 材料剩余, u32 奖励物品, u32 奖励数量, u32 0xFFFFFFFF, u32 0, u16 变化数, N×(u8 空间 0 + 25 字节 inventory.writeRow = 26 字节/项)}`；writeRow = `u16 slot + u32 itemId + u32 dataVal + u8 upgrade + u16 durability + u8 seal + u32 enchantCard + u8 amplifyType + u16 amplifyValue + u32 0`；失败 `{0,17/22/4}` | send: useVendingMachine | P1 |
| 305 | 商业 | SECRET_SHOP_BUY | `1_305` → `shop.secretBuy` | u32 物品 + u32 数量。成功 `{1, u32 金币, u16 槽, u32 物品, u32 数量, u8 增幅类型, u16 增幅数值, u32 材料编号(无 0xFFFFFFFF), u32 材料剩余, u32 剩余限购}` + `0:14`；失败 `{0,17/95/10/4}`；商店由副本脚本 `0:283` 推送（`u32 数 + N×(u32 物品,u8 类型,u32 价格,u32 限购,u32 材料,u32 材料数,u8 0)`） | send: secretShopBuy；recv `0:283` | P1 |
| 179 | 副职业 | TRY_ENCHANT | `1_179` | A12 附魔师附魔；**服务端未实现**，统一回 `{0,17}`；请求 `u8 模式(0..2) + [模式 0/1：u32 配方 + u8 条数 + N×(u8 空间, u16 槽)]` | 标注为「服务端未实现边界」，Web 端可发送但只会收到 17 | P2（边界） |
| 253 | 副职业 | CREATE_DISJOINT_STORE | `1_253` → `expert.createStore` | u32 标题长度(≤256) + 标题 + u32 手续费 + u16 x + u16 y。成功 `{1}` + 同区域 `0:220 {u16 actor, lenStr 标题, u32 费用, u16 x, u16 y}`；失败 `{0,19/11}` | send: createDisjointStore；`0:220` | P1 |
| 254 | 副职业 | REQUEST_DISJOINT_ITEM | `1_254` → `expert.requestDisjoint` | u16 店主 actor + u16 槽 + u8 空间。成功 `{1, u16 槽, u8 空间, u8 产物数, N×(u16 槽, u32 物品, u32 数量), u32 金币, u32 分解机耐久}`；失败 `{0,17/23/4/11/10}` | send: requestDisjoint | P1 |
| 255 | 副职业 | REPAIR_DISJOINT_MACHINE | `1_255` | 空请求。成功 `{1, u32 金币, u32 耐久}`；失败 `{0,19/10}` | send: repairDisjointMachine | P1 |
| 257 | 副职业 | COMPOUND_ITEM_BY_EXPERT_JOB | `1_257` → `expert.compound` | u32 配方编号 + u8 次数。成功 `{1, u8 产物数, N×(u32 物品, u32 数量), u32 成功次数, u32 失败次数, u8 消耗数, N×(u8 空间, u16 槽, u32 数量), u8 0}` + `0:14`；失败 `{0,21/10/4}` | send: expertCompound | P1 |
| 258 | 副职业 | GIVEUP_EXPERT_JOB | `1_258` | 空请求。成功 `{1, u32 金币, u8 放弃次数}` + `0:219`；失败 `{0,19}` | send: giveupExpertJob | P1 |
| 259 | 副职业 | UPGRADE_DISJOINT_MACHINE | `1_259` | 空请求。成功 `{1, u32 金币, u32 等级}`；失败 `{0,19/13/10}` | send: upgradeDisjointMachine | P1 |
| 260 | 副职业 | ENTER_DISJOINT_STORE | `1_260` | u16 店主 actor。成功 `{1, u8 分解机等级, u32 手续费, u32 耐久}`；不存在 `{0,19}` | send: enterDisjointStore | P1 |
| 261 | 副职业 | CLOSE_DISJOINT_STORE | `1_261` | 空请求。回 `{1}` 并同区域 `0:231 {u16 actor}`；无店 `{0,19}` | send: closeDisjointStore | P1 |
| 270 | 副职业 | LEARN_EXPERT_RECIPE | `1_270` → `expert.learnRecipe` | u32 配方编号 + u16 槽。成功 `{1, u16 槽}` + `0:14` + `0:219`；同区域 `0:233 {u16 actor, u32 物品}`；失败 `{0,1}` | send: learnExpertRecipe | P1 |
| 241 | NPC | GIVE_GIFT_TO_NPC | `1_241` → `npcgift.give` | u16 NPC + u8 空间(0) + u16 槽 + u32 物品 + u32 数量。成功 `{1, u8 0, u16 NPC, u8 0, u8 心情, u8 空间, u16 槽, u32 物品, u32 剩余, u8 心情礼物, u8 等级变化, u8 好感变化, u8 限制, u16 新好感, u32 奖励物品, u32 奖励数量}` + `0:14` + `0:208 {u16 数, N×(u16 NPC, u16 好感)}` + `0:209 {u16 数, N×(u16 NPC, u8 0)}`；失败 `{0,17/19}` | send: giveGift；recv `0:208 → onNpcFavor`、`0:209 → onNpcMood` | P2（规则简化） |
| 50 | 副本 | DROP_ITEM | `1_50` → `drops.dropItem` | i16 x + i16 y + u8 页签 + u16 槽 + u32 数量(0 视为 1) + u8 标志。成功 `{1, 页签, u16 槽, u32 数量}`；失败 `{0,0}` | send: dropItemInDungeon | P1 |
| 169 | 副本 | DEATHTOWER_STAGE_COMMAND | `1_169` → `tower.stageCommand` | u8 阶段(1 开始/2 完成，2 需房间已清)。回 `{1}` 或 `{0,19}`；换层走 `1:48`，塔奖励 `0:156/0:157/0:158`（157 → `onTowerReward`、158 → `onTowerEplp`），塔下行 `0:154 {7 字节}`、`0:155 {12 字节行}` | send: towerStage；recv `0:154 → onTowerInfo`、`0:155 → onTowerFloor`、`0:156 → onTowerRanking`、`0:157 → onTowerReward`、`0:158 → onTowerEplp` | P1 |
| 204 | 副本 | DUNGEON_EVENT_STORY_PAUSE | `1_204` → `combat.storyPause` | u8 暂停(0/1) + u8 阶段(0/1)。副本中向本次运行全部成员发 `0:183 {u16 actor, u8 暂停}`；不回包 | send: storyPause；recv `0:183` | P1 |
| 274 | 副本 | DIE_BLOOD_MONSTER | `1_274` → `altar` | u8 数量 + N×u16 uid。仅无限祭坛副本计数，不回包 | send: altarDieMonsters | P1 |
| 277 | 副本 | BLOOD_ROUND_UI_PREPARE_FINISH | `1_277` | 空请求（全 0）。无限祭坛中队长发起，发 `0:229 {u8 回合, u32 倒计时 ms}`（固定 5000，未确认）；不回包 | send: altarPrepareFinish；recv `0:229` | P1 |
| 3 | 账号 | EXIT | `1_3` | u8 原因（可省略）。保存并回 `{1}`，客户端随后自行断连 | send: exitGame | P0 |
| 296 | 角色 | CHANGE_CHARAC_SLOT | `1_296` | u32 原下标 + u32 新下标。移动角色并重写全部 `display_order`；**不回包** | send: reorderCharacters | P1 |
| 351 | 技能 | CHANGE_SKILL_COMMAND | `1_351` | 请求体不解析；回 `{1}`（释放客户端挂起标志） | send: changeSkillCommand | P1 |
| 210 | 设置 | SAVE_GAME_OPTION_1 | `1_210` → `settings.saveOptions` | u32 48 + 48 字节（24×int16 LE，A12 结构，见 `settings.js:10-17` 注释）；存 `s.account.settings.gameOptions`；**不回包** | send: saveGameOptions | P1 |
| 211 | 设置 | SAVE_GAME_OPTION_2（A12 遥测） | `1_211` | A12 客户端上报的是混淆的源码路径，服务端**直接忽略**（不回包） | 无需实现 | P2 |
| 235 | 设置 | SAVE_KEY_BINDINGS_CN | `1_235` → `settings.saveKeys` | u32 长度 + 键位字节（A12 客户端 160 字节；服务端校验 132..512 且偶数长度、u16 LE 键码）；存 `keyBindings`；**不回包** | send: saveKeyBindings | P1 |
| 65 | GM | DEBUG_COMMAND | `1_65` → `gmcmd.handle` | u8 子命令 + 参数（0/1/2/4 无参；3：u8 1 + u8 转职；5：u8 技能+u8 等级；6：u32 物品(0 金币/1 复活币/2 胜点)+u32 数量；7：u8 等级；12/23：u32 长+名字；本服扩展 100 u32 经验、101 u8 镇+u8 区+u16 x+u16 y）。仅 GM（`s.isGm`）；回 `0:12` 系统提示 + `1:65 {成功, u8 子命令}` | send: gmCommand（仅 GM 可见入口） | P2 |
| 298 | 邮件 | MAILBOX_SEND_MULTI | `1_298` → `mail.handleSend(multi)` | 同 97，金币后多 `u8 件数(2..10)`，N×(u8 空间, u16 槽, u32 物品, u32 数量) + lenStr 正文(<512) + u32 0。每件附件一封邮件（第一封带金币与正文）；成功 `{1}` + `0:14`；失败 `{0,17/19/7/23/10}` | send: sendMailMulti | P1 |
| 299 | 邮件 | QUERY_CHARAC_INFO_MAILBOX | `1_299` | u32 长 + 角色名(<30)。成功 `{1, lenStr 名字, u16 等级, u8 职业, u8 转职, u8 1}`；无效 `{0,2}`、不存在 `{0,21}`、自己 `{0,7}` | send: queryMailRecipient | P1 |
| 39/41/127/133/207 | 系统 | TELEMETRY_39/41/127/133 + CLIENT_STATISTICS | 对应脚本 | 客户端遥测/性能上报，服务端静默接收；207 无回包处理器 | 无需实现（保持静默） | P2 |
| 297 | 系统 | A12_COMMAND_297（加载确认） | `1_297` | 空请求；回 `{1}` | send: loadingAck | P1 |

**合计 112 项**：按协议号计 **P0 = 46 项、P1 = 54 项、P2（含边界）= 12 项**。明细：
- P0（46）：`3,10,11,12,13,14,18,26,53,54,55,56,57,58,60,61,63,64,70,71,76,85,86,90,101,128,129,130,131,136,150,161,162,163,165,166,167,192,193,194,195,196,198,199,286,287`
- P1（54）：`2,29,32,50,51,62,67,77,79,80,81,82,84,87,88,89,102,149,151,164,168,169,170,197,204,210,214,215,218,219,220,221,234,235,253,254,255,257,258,259,260,261,270,273,274,277,288,290,296,297,298,299,305,351`
- P2（12，含边界）：`39,41,59,65,68,127,133,179,207,211,227,241`

说明：本章表格 108 行覆盖 112 个号（`39/41/127/133/207` 五项合并一行）。P0 为本轮第一批，P1/P2 仍需补齐、只是排序靠后；`1:179` 等服务端未实现项见第 7 节。

> 注：`1:102`、`1:179`、`1:241` 等高阶条目在服务端存在「简化实现」或「未实现」说明，见第 7 节边界表。

---

## 4. 下行通知（S2C）缺口与回调映射

统计口径：扫描 `scripts-ch12` 全部脚本（`lib/*.js`、`channel/*.js`、`event/*.js`）中的 `.notify(<数字>)`、`.notify(S2C.X / N().X / P.S2C.X)`、`sendMembers/sendChannel/sendToRun/relayExcept/broadcast(<常量>)`，并补录脚本内局部常量（`N_TOWER_*`、`N_ALTAR_*`、`N_PLAY_RESULT=34`、`N_STORY_PAUSE=183`、`N_ROOM_CLEAR_GATE=225`）与 `N().X` 形式（公会/好友条件分支）。去重后**服务端会主动下发的 cls=0 通知号共 94 个**（含条件分支，个别仅在特定场景发送）。

`web-client/src/a12Client.ts` 的 `dispatch` 目前处理的 cls=0 号共 **28 个**（服务端发送集合内）：
`1, 2, 5, 6, 12, 13, 14, 19, 21, 22, 23, 24, 27, 28, 29, 30, 31, 32, 33, 35, 36, 37, 38, 39, 53, 97, 99, 136`。

**未处理的下行号共 66 个**（94 − 28），按组列出如下，本表即「协议补齐」里 recv 侧的完整清单（表内 66 个号与规则自洽）：

| 组 | 号 | 名称 | 包体依据（脚本） | 建议回调 |
|---|---|---|---|---|
| 组队 | 3 | USER_STATE（选择界面成员状态） | `dungeon.js:187` 附近、`party.beginSelection`：`u8 人数 + N×(u16 actor, u8 1)` | `onPartySelectionState` |
| 组队 | 7 | PARTY_INVITE | `party.js:278`：`u16 邀请者 actor + u8 0 + u32 参数 + u16 已用疲劳 + u16 健康度` | `onPartyInvite` |
| 组队 | 8 | PARTY_ACCEPTED | `party.js:327`：`u16 应答者 actor + u8 0 + u32 邀请方 actor` | `onPartyAccepted` |
| 组队 | 9 | PARTY_INFO | `party.js:127-143`：模式 0 全量 / 1 仅标题与上限 / 2 成员与队长 / 3 解散。布局：`u16 1 + u16 队伍号 + u8 模式 + [模式≤1：u8 标题 + (标题 0 时 u32 0) + u8 人数上限 + u8 0 + u16 0xFFFF + u8 0] + [模式 0/2：4×(u16 actor/0xFFFF, u8 0/0xFF) + u8 队长 + u8 0]` | `onPartyInfo` |
| 组队 | 10 | PARTY_KICK | `party.js:401`：`u8 座位 + u8 0` | `onPartyKick` |
| 组队 | 11 | PARTY_IPINFO | `party.js:177-183`：`u8 数 + N×(u16 actor, u32 内网IP, u32 外网IP, u16 端口, u32 账号, u8 NAT, u32 MTU, u8 健康度)` | 可忽略（无 P2P） |
| 组队 | 26 | HOST_INFO（房主槽位） | `party.js:427`、`dungeon.js:445`：`u8 座位` | `onPartyHost` |
| 交易 | 15 | TRADE_OFFER | `trade.js:227`：`u16 交易槽 + u32 物品/0xFFFFFFFF 取回 + u32 数量或品级种子 + u8 强化 + u16 耐久 + u32 0 + u8 0 + u16 0 + u32 拍卖均价` | `onTradeOffer` |
| 交易 | 16 | TRADE_CLOSE | `trade.js:509,557`：`u8 0 + u8 0` | `onTradeClose` |
| 交易 | 17 | TRADE_STATE | `trade.js:256-257`：`u16 actor + u8 状态`（双方各一条） | `onTradeState` |
| 交易 | 18 | TRADE_DONE | `trade.js:402-406`：`u16 数量 + N×(u16 交易槽, u16 背包槽)` | `onTradeDone` |
| 决斗 | 41 | PVP_ROOMS | `pvp.js:81-91`：`u16 数 + N×(u16 id, u8 标题, [标题 0：lenStr 名], u8 状态, u8 房主座位, u16 地图, u8 模式, 8×(u8 队伍, u16 actor), u8 有密码, u32 扩展)` | `onPvpRooms` |
| 决斗 | 42 | PVP_ROOM_STATE | `pvp.js:93`：`u16 id + u8 状态 + u8 房主座位 + u16 地图 + u8 模式 + u32 扩展` | `onPvpRoomState` |
| 决斗 | 43 | PVP_SEATS | `pvp.js:95-99`：`u16 id + u8 模式 + u8 8 + 8×(u8 座位, u8 队伍, u16 actor)` | `onPvpSeats` |
| 决斗 | 44 | PVP_READY | `pvp.js:101`：`u8 座位 + u8 就绪` | `onPvpReady` |
| 决斗 | 45 | PVP_START | `pvp.js:377`：`u8 地图 + u8 模式` | `onPvpStart` |
| 决斗 | 46 | PVP_DEATH | `pvp.js:427`：`u8 阵亡座位 + u8 击杀者座位(255 无)` | `onPvpDeath` |
| 决斗 | 47 | PVP_RESULT | `pvp.js:623-629`：`u8 胜者座位 + u32 胜点 + u8 段位 + i32 经验增减 + u8 排名数 + N×(u16 actor, u32 得分, u8 段位, u32 经验, u32 段位下限, u32 上限, u32 击杀, u32 死亡) + u16 第一名 actor + u16 0xFFFF + u32 0 + u8 平局` | `onPvpResult` |
| 决斗 | 48 | PVP_RECORD | `pvp.js:622`：`u32 胜 + u32 负 + u32 决斗经验 + u32 下限 + u32 上限 + u8 段位 + u8 0` | `onPvpRecord` |
| 决斗 | 49 | PVP_REQUEST_RESULT | `pvp.js:452`：空体 | `onPvpReportRequest`（收到后发 1:61） |
| 社交/好友 | 54 | FRIEND_ONLINE | `friends.js:52,64`：`u8 频道 + lenStr 名字 + u8 对方拉黑我` | `onFriendStatus` |
| 社交/好友 | 55 | FRIEND_OFFLINE | 同上（频道 255） | 同上 |
| 社交/好友 | 56 | FRIEND_LIST | `friends.js:34-43`：`u8 数 + N×(u8 频道/255, u8 对方拉黑我, u8 在线, 30 字节名字, u16 等级, u8 职业, u8 转职, u32 角色id, u8 频道)` | `onFriendList` |
| 社交 | 65 | WHISPER | `social.js:231-233`：`u8 type + u8 err + lenStr 名字 + u8 1 + lenStr 文本` | `onWhisper` |
| 社交 | 130 | MEGAPHONE | `social.js:338` 广播（`server.broadcast(0, 130, body, …)`） | `onMegaphone` |
| 公会 | 59 | GUILD_MEMBER_LEFT | `guild.js:331`：`u32 公会 + u32 目标 + u8 1 退出/2 开除 + lenStr 公会名 + lenStr 名字` | `onGuildMemberLeft` |
| 公会 | 70 | GUILD_INFO | `guild.js:81-82`（布局见 3.2 注） | `onGuildInfo` |
| 公会 | 71 | GUILD_CREATED | `guild.js:185`：`u32 公会id + lenStr 名字` | `onGuildCreated` |
| 公会 | 139 | GUILD_MEMBER_GRADE | `guild.js:79`：`u8 职位`（无公会 5） | `onGuildGrade` |
| 公会 | 152 | GUILD_GRADE_CHANGED | `guild.js:326`：`u8 新职位` | `onGuildGradeChanged` |
| 公会 | 153 | GUILD_MESSAGE | `guild.js:353`：`lenStr 公告` | `onGuildMessage` |
| 公会 | 159 | GUILD_INVITATION | `guild.js:222`：`lenStr 公会名 + lenStr 邀请人` | `onGuildInvite` |
| 公会 | 160 | GUILD_INVITATION_RESULT | `guild.js:250-251`：`u8 结果/决定 + [接受时 lenStr 名字]` | `onGuildInviteResult` |
| 公会 | 161 | GUILD_DELEGATED | `guild.js:328`：`lenStr 新会长名` | `onGuildDelegated` |
| 公会 | 162 | GUILD_YOU_ARE_MASTER | `guild.js:329`：空体 | `onYouAreGuildMaster` |
| 师徒 | 73 | MENTOR_INVITE | `mentor.js:81`：`u16 等级 + lenStr 名字` | `onMentorInvite` |
| 师徒 | 74 | MENTOR_RESULT | `mentor.js:105,115`：`u8 决定 + u8 0/1/2 + u8 等级 + lenStr 名字` | `onMentorResult` |
| 物品/状态 | 4 | STAMINA_TICK（城镇定时恢复虚弱） | `fatigue.js:116`：`u8 新虚弱` | `onStamina`（可复用现有 onStamina） |
| 物品/状态 | 270 | ITEM_LOCK_LIST | `inventory.js:467-471`：`u16 数 + N×(u8 空间, u16 槽, u8 1, u32 0)` | `onItemLockList` |
| 副本 | 34 | PLAY_RESULT | `settlement.js:15,242`：`u8 rankByte + u32 clearMs + u8 timeBonus + u8 rawScore` | `onPlayResult` |
| 副本 | 40 | DROP_ITEM | `drops.js:1192,1206`（副本内丢弃广播） | `onDropItem` |
| 副本 | 183 | STORY_PAUSE | `combat.js:256`：`u16 actor + u8 暂停` | `onStoryPause` |
| 副本 | 225 | ROOM_CLEAR_GATE（仅 C# 命名；A12 实际是祭坛 START_MAP） | `altar.js` 祭坛开始地图：`u8 x + u8 y + u32 seed + u8 hellDiff + u8 mode + u16 mapId + u8 0 + u8 0 + u8 0` | `onAltarStartMap` |
| 系统 | 176 | COMIC_CUT | `tutorial.js:59`：`u8 0` | `onComicCut` |
| 系统 | 187 | GAME_OPTION | `settings.js:52`：`u32 48 + 48 字节设置 + u32 键位长 + 键位（可空）+ u32 0 + u32 0` | `onGameOptions` |
| 系统 | 252 | GM_AUTH | `gm.js:239`（GM 鉴权） | `onGmAuth` |
| 系统 | 138 | GM_QUERY_ACCOUNT | `gmcmd.js:114`（配合 1:65 子命令 23 的查账号结果） | `onGmQueryAccount` |
| 系统 | 191 | 免费复活币资格 | `lottery.js:377`：`u8 0 可领/1 不可领` | `onFreeCoinEligibility` |
| 拍卖 | 197 | AUCTION_SERVICE_STATE | `social.js:420`：`u8 1` | `onAuctionServiceState` |
| 个人商店 | 82 | 售出通知（店主） | `privatestore.js:129`：`u8 1 + u32 金币 + u32 物品 + u16 摊位格 + u32 数量 + lenStr 买家名 + u32 金额 + u32 0` | `onStoreSold` |
| 个人商店 | 83 | 摊位库存更新 | `privatestore.js:128`：`u16 摊位格 + u32 剩余` | `onStoreStock` |
| 商城/物品 | 66 | 会员/仓库扩容状态 | `cashshop.js:278`：`u16 2 + u8 kind + u32 剩余秒` 或 `u16 7 + u16 新容量` | `onCashShopStatus` |
| 商城/物品 | 219 | 副职业信息 | `expert.js:41` | `onExpertInfo` |
| 商城/物品 | 283 | 神秘商店商品表 | `shop.js:225`：`u32 数 + N×(u32 物品, u8 类型, u32 价格, u32 限购, u32 材料, u32 材料数, u8 0)` | `onSecretShop` |
| 商城/物品 | 208/209 | 好感度/心情 | `npcgift.js:49-50`：`u16 数 + N×(u16 NPC, u16 好感)` / `u16 数 + N×(u16 NPC, u8 0)` | `onNpcFavor` / `onNpcMood` |
| 塔 | 154 | TOWER_INFO | `tower.js:11`：`u32 副本 + u16 总层数 + u8 0` | `onTowerInfo` |
| 塔 | 155 | TOWER_FLOOR | `tower.js:12`：`u16 层 + u32 seed + u16 地图 + u8 数量 + N×12 + u8 掉落标志` | `onTowerFloor` |
| 塔 | 156/157/158 | 塔排行/奖励/可再入场 | `tower.js:13-15` | `onTowerRanking` / `onTowerReward` / `onTowerEplp` |
| 祭坛 | 222/223/224/227/229 | 祭坛结算/奖励展示/刷怪/疯狂属性/倒计时 | `altar.js:16-22`：222=`6×u32`；224=`u16 数 + N×15 + u16 interval`；229=`u8 回合 + u32 倒计时` | `onAltar*` |

> 优先级：`0:9`（组队信息）、`0:7/0:8`、`0:15/0:16/0:17/0:18`（交易）、`0:41–0:49`（决斗）、`0:56/0:54/0:55`（好友）、`0:70/0:139`（公会）、`0:53` 修正（见第 5 节）、`0:270`、`0:34` 为 P0；其余 P1。`0:3/0:10/0:11/0:26` 跟组队一起做。

---

## 5. 已覆盖 45 项中的字段漂移与风险（本轮必须一起改）

对 Web 端现有 `dispatch` 与 `scripts-ch12` 的包体逐项对照后，发现以下**已实现但字节不一致**的项，它们与缺失协议同等重要：

| 协议 | Web 端现状 | 服务端实际（ch12） | 影响 / 修复 |
|---|---|---|---|
| 1:30 CHANGE_SKILLSLOT | 发 2 字节 `u8 slotA + u8 slotB`；收 `u8 ok + u8 A + u8 B` | 请求 `u8 tree + u8 A + u8 B`；不足 3 字节 return（不回包）；回包 `u8 1 + u8 tree + u8 A + u8 B` | **静默交换错槽位**：2 字节经 AES 补零到 16 字节，`pkt.remaining()`=16 ≥3，服务端读到 `tree=slotA, a=slotB, b=0` → 实际执行 `swapSlots(slotB, 0)`，回包 `{1, slotA, slotB, 0}` 又恰好让前端以为成功。需改为发 3 字节（`u8 tree(0) + u8 slotA + u8 slotB`）并解析 `ok, tree, A, B` |
| 0:53 CERA | `if (r.remaining() >= 4) cb.onCera?.(r.u32())` | `u8 1 + u32 余额`（5 字节） | 读到 `1 | (余额 & 0xFFFFFF) << 8`（最低字节 0x01，最高字节丢失），点券显示错误。改为先 `r.u8()`（校验=1）再 `r.u32()`；或按 `remaining()>=5` 判断 |
| 1:49 SET_PLAY_RESULT | 发 44 字节：`zero(12) + u32 队伍分 + zero(4) + u16 评分码 + u16 0 + u32 个人分`；`body[0] = 0` | **实现为准**（`settlement.js:159-181`）：只读 `raw[0]`。`b0 <= 100` → 采信为首字节实时评分（`lastA12Score=b0`、`lastGrade=0xFF`）；`b0 > 100` → 不采信并 `log.warn`，回退副本累计分；回 `1:49 {1}`，Boss 已死未结算时发 `0:34`+`0:35`。`1_49_SET_PLAY_RESULT.js` 的 `@desc`（偏移 12/20/24 的旧注释）与实现冲突，**不采信偏移 12/20/24** | Web 的 `body[0] = 0` → 服务端按 0 分算（`buildA12PlayResult(…,0,…)` → 最低段位/经验），其余字段被忽略 → 通关奖励偏低、段位永远最低。修法：把 `body[0]` 设为 0..100 的实时评分；或填 >100（如 0xFF）触发服务端回退用副本累计分 |
| 1:15 START_GAME | 只在 `code === 0x16` 时回调 `onDungeonEntered(false, 0x16)` | 回 `{0, 0x15}`（安全空分支，非疲劳提示） | Web 不识别 0x15 → 未触发任何回调；实现 0x15 时应作为「无疲劳提示」处理，0x16 才是疲劳不足 |
| 1:21 BUY_ITEM | 单条回包解析；`r.remaining() === 4` 当作 Cera 同步 | 每行物品各回一条 `1:21`（`for (const row of r.rows)`），37+ 字节/条 | 多行购买时 Web 只/覆盖最后一条 → 可改为逐条 `onShopBought` 或累积；`remaining()===4` 分支不适用于 ch12 |
| 1:48 MOVE_MAP | 发送前 `markRpcPending(48,160)`，但 `dispatch` **没有** `id===48` 分支 | 服务端回 `1:48 {1}`（成功）/ `{0,19}`（不相邻/不存在） | 每次换房 spinner 只能靠 4.5s 超时消除（观感像卡住）；补 `id===48` 回包分支，失败时提示错误 |
| 1:46 GET_ITEM | `sendGetItem` 无 `markRpcPending`，`dispatch` 也无 `id===46` 分支 | 服务端回 `1:46 {1}`，背包满回 `{0,3}`（`drops.js` 拾取逻辑） | 不卡 spinner，但拾取失败（背包满）无提示；补 `id===46` 解析用于展示错误 |
| 1:19 MOVE_ITEMSPACE | 22 字节布局正确 | 空间 4（交易栏）由 `trade.handleMove` 截获；空间 2 仓库、12 金库走 `cargo` | Web 需在 UI 允许 targetWire=4（交易栏）与 wire=2（仓库）；否则交易/仓库功能虽在但入口缺失 |
| 1:74 SELECT_CARD | 解析 `u8 ok + 4×(u8 free, u8 gold, u8 recCnt, …)` | 与服务端 `sendCardState` 的 `u8 1 + 4×(u8 freeOwner, u8 goldOwner, [rec 2: u32 0,u32 bonus,u32 item,u32 count / rec 1: u32 0,u32 bonus / rec 0]) + u8 0` **一致** | 无需改；但注意 `i` 顺序与 `goldIdx` 只出现一次 |
| 0:35 CLEAR_REWARD | 解析 `baseExp, rankExp, skip(8), u8, skip(36), itemCnt, N×15, 4×rec, goldCardCost, skip(8), clearMs` | `baseExp u32 + rankExp u32 + u32 0 + u32 0 + u8 0 + 9×u32 + u8 itemCnt + N×15 + 4×freeCard + u32 成本 + 4×u8 + 4×u8 + u32 clearMs + u8 0` | 与 Web 解析一致；注意 `0:34` 是独立的 7 字节通知（见第 4 节） |
| 0:2 mode 1 属性 | 按 87 字节属性块 + 穿戴 21 字节/件 + 技能对解析 | `charstats.buildStats`：`u8 mode + u16 1 + u16 actor + u32 exp + u32 blobLen(≤83) + 83 字节 + u8 0 + u8 n + 穿戴(writeWorn：21 字节/件，slot<9 再加 34 字节，再 u32 0) + u8 skillStyle + u8 n + N×(u8,u8) + u8 0 + u8 0 + [mode 1 时 u8 0 ×3]` | Web 当前对 slot<9 用 `sockLen u32 + skip` 与 u32 extra 的读法与 `writeWorn` 对齐；但 `blobLen` 固定 83、`stamina` 取 `blob[82]` 与 `BLOB.stamina=[82,1]` 一致。**保留即可**，勿把 `blobLen` 假设成 87 |
| 0:2 mode 2 选角 | 逐字段解析 `u16 index, lenStr 名, u8 rename, u8 job, u8 grow, u8 level, u8 pvpGrade, u8 0, u8 n, n×worn, skip 18` | `charlist.writeRecord` 完全一致（18 字节尾：`u8 0,u32 0,u8 0,u8 0,u32 0,u8 0,u8 1,u32 0,u8 0`） | 无 |
| 1:4 SELECT_CHARACTER | 解析 10 个任务槽 + `u8 bc + N×(u8 idx, u32 64, 64 字节)` | 服务端 10 槽后为 `u8 bucketCount + N×(u8 index, u32 64, 64 字节 mask)`，A12 共 14 组基址 | 无（Web 按 bc 动态读） |
| 1:1 LOGIN | `skip(5)` 后读 u32 accountId | A12 `u8 1,0,4,chType,1,0 + u32 accountId + lenStr relayHost + u32 relayTcpPort + u32 relayUdpPort + zero(17)` | Web 与 A12 对齐；**切到 ch5 会错位**（见第 6 节） |
| 1:25 REPAIR_EQUIP | 失败码按 `{0,err}` 通用处理 | ch12 失败码为 `{0,17}` 无效/无需修理、`{0,10}` 金币不足；`slot=0xFFFF` 表示全部修理 | Web 若有按 `{1}/{2}` 判断的分支需改为 17/10 |
| 1:9 / 1:24 / 1:83 / 1:28 / 1:47 / 1:44 / 1:97/98/99/144 | 已逐字节核对 | 一致 | 无 |
| 1:17 CHAT | 只发 type=0 区域聊天 | 服务端 `social.handleChat` 处理私聊(1/7/33)、喇叭(13/14/15)、组队(2)、决斗(5/9)、公会(6)、师徒(8)、`!gm`；区域为其余 type | 扩展聊天 UI 时支持这些 type 及 `0:65`/`0:130` 下行 |

> 结论：45 项里有 **3 个必修功能缺陷（1:30、0:53、1:49）**、**5 个交互缺口（1:15、1:21、1:46、1:48、1:19 入口）**；其余解析正确。修复时以「service 包体」为唯一依据，不沿用 A5/C# 的旧布局。

---

## 6. A12 与 A5/ch5 的协议与数据差异及版本化配置影响

### 6.1 文件与协议集合差异

| 项 | A12（`scripts-ch12`） | A5（`scripts`，代号 `ch5`） | 依据 |
|---|---|---|---|
| 目录 `.js` / 有效加载 | 212 / 212（频道 157 + 网关 5 + 事件 6 + 库 44） | 211 / 210（155 + 5 + 6 + 44；`_prelude.js` 被 `_` 前缀过滤）+ `_typings/dnf-api.d.ts` | 启动日志 `ch5=210 个，ch12=212 个`；`ScriptStore.loadBuiltins` |
| 独有协议脚本 | `1_207_CLIENT_STATISTICS`、`1_351_CHANGE_SKILL_COMMAND` | 无（另有 `_prelude.js`、`_typings/dnf-api.d.ts`，`_` 前缀被 `ScriptStore.loadBuiltinsFrom` 跳过） | 目录 diff |
| 同名不同内容 | 150 个文件（60 个完全相同） | 同 | SHA256 对比 |
| 请求线上加密 | 脚本层 `proto.a12Decrypt` 再解密（115 个协议脚本调用）；线上密钥 `7:;:78675;51;385` | 无 `a12Decrypt`（0 个）；Java 层用 `dnf.channel.aes-key`（默认 `0214799992158780`）直接解出明文 | `lib/proto.js:282-301`、`application.yml:66`、`FrameDecoders.Channel` |
| 下行 0:2 | 明文混淆帧（`charlist.js:5`） | `proto.zlibFrame` 压缩帧（`proto.js:228-246`） | 注释与 `zlibFrame` |
| 关键包体 | 见 6.2 | 见 6.2 | — |

### 6.2 影响 Web 端/版本化配置的实质差异

| 协议/数据 | A12（ch12） | A5（ch5） | 对 Web 端影响 |
|---|---|---|---|
| 1:1 LOGIN 回包 | `u8 1,0,4,chType,1,0 + u32 accountId + lenStr relayHost + u32 tcp + u32 udp + zero(17)` | `u8 1,0,4,0 + u32 账号 + u32 0 + u32 1 + u32 0 + 6×u8 + 16 字节 0` | 当前 `skip(5)` 只对 A12 成立；切 A5 必须切换解析布局 |
| 1:30 技能栏交换 | 请求 `u8 tree + u8 A + u8 B`；回 `u8 1 + u8 tree + u8 A + u8 B` | 请求 `u8 A + u8 B`；回 `u8 1 + u8 A + u8 B` | 请求长度差 1 字节（本项目已实现缺陷，见第 5 节） |
| 1:31 学技能 | 请求 `u8 tree + u8 skillId + u8 count`；回 10 字节（含 tree、SFP、0 尾） | 请求仅 1 字节 `u8 skillId`；回 `u8 1 + u16 SP + u8 槽 + u8 技能 + u8 等级` | Web 当前为 A12 布局；A5 下多发的字节会被误读 |
| 1:33/34/35/36 任务 | 请求前带 `u16 cmd(33..36)` 回显；1:36 成功含消耗/奖励/类型分支 | 请求无 `u16 cmd`（`u16 任务 + …`）；1:36 结构相同但无 cmd | Web 已按 A12 发送 cmd 前缀；切换 A5 需去掉 |
| 1:21 商店购买 | 支持金币、胜点 [medal]、材料 [need material]；回包含 4 个 u32（金币/胜点/0/点券） | 仅金币；回包 C# 布局 | Web 的 1:21 解析按 A12；商品货币由 PVF 决定 |
| 1:25 修理 | `slot=0xFFFF` 修全部（穿戴 0..22 + 快捷栏 3..8）；失败码 17/10 | `slot=0xFFFF` 只修该空间全部；失败码 1/2 | 错误码与语义不同 |
| 1:210 游戏设置 | 48 字节（24×int16，`settings.js:10-17` 的 A12 结构） | 84 字节（C# `DefaultGameSettings84`） | `0:187` 的 48 vs 84 必须按版本选；否则设置界面保存失败/读错 |
| 1:211 / 1:235 键位 | 1:211 是源码路径遥测（忽略）；键位由 1:235 保存，160 字节（校验 132..512、偶数、u16 键码） | 1:211 保存 154 字节键位；1:235 为 CN 号 92 字节 | Web 的键位保存号与长度判断要按版本 |
| 1:102 时装合成 | 已实现（请求 22/32 字节、回包含 30 字节插槽） | 未实现，统一回 `{0,17}` | Web 在 A5 下不应展示入口 |
| 1:169 塔 / 祭坛 | 完整（`tower.js` 471 行、`altar.js` 460 行） | 塔/祭坛不完整（A5 `tower.js` 仅 64 行） | 版本化功能开关 |
| 1:130 黑名单 | 回 `{1, 数, N×(lenStr 名 + 年-1900 + 月-1 + 日)}` | 同号但 C# 注释为「城镇加载完成」语义 | 需按版本选语义（Web 按 A12 解析） |
| 1:8 GET_USERINFO | ch12 按 16 字节对齐判定 `a12Decrypt` 再读；A5 直接读 | 明文 `u16 actor + u8 mode` | 同上（A12 加密路径） |
| 数据规模/规则 | `dungeon.js` 1854 行、`drops.js` 1215、`settlement.js` 425、`avatar.js` 359、`cashshop.js` 408、`skills.js` 296、`exp.js` 151 | 分别 928、201、263、117、242、198、97 | A12 补齐了大量 C# 没有的玩法；版本切换时 Web 能力矩阵要跟着变 |
| 服务端启动自检 | `PVF 自检：鬼剑士移动速度 850`（`logs/server.log:48`） | — | 版本/PVF 不同，数值不同，Web 不得硬编码移速等 |

### 6.3 版本化配置建议（支持后续更换 PVF）

1. **协议布局数据化**：把 112 项补齐后的请求/回包字段表写成声明式数据（`{id, name, req:[{t:'u8'|'u16'|'u32'|'i16'|'lenStrGbk'|'fixed', n}], res:{cls,id,fields}, prio, deps}`），由一张表驱动 `sendCmd` 与 `dispatch`；`a12Client.ts` 不再手写 switch。字段表按 `clientVersion`（`ch12`/`ch5`/未来 PVF 版本）分组，缺省回退。
2. **密钥/加密路径配置化**：把「频道线上 AES 密钥」（Java `dnf.channel.aes-key`）与「Web 客户端加密密钥」（当前硬编码 `A12_KEY = '7:;:78675;51;385'`）分开；前端从 `/api/portal/status`（或新增 `/api/client/version`）读取激活 `clientVersion` 与密钥/协议 profile，不写死。A5 客户端应发 A5 密钥，A12 客户端发 A12 密钥（服务端脚本层的 `a12Decrypt` 只对 A12 生效）。
3. **数值规则全部下放 PVF**：`etc/*.etc`（`guild.etc` 创建费/升级表、`amplifyitem.etc`、`disjoint.ini`、`pvp_ref.etc`、`pvpmapbasicdata.etc`、`newcashshop.etc`、`vendingmachine.lst`、`emotionexpressiondata.etc`、`ranksysteminfo.etc`、`pvf.items` 的 `[price]/[sell price]/[repair cost]` 等）驱动服务端；Web 端只渲染服务端下发的值（拍卖押金 10000、手续费 5%、期限 72h、竞价加价 5%、公会人数上限 300、副会长 5 人、好友 32、黑名单 10、师徒 18 级等常量在 `lib/*.js` 顶部，也建议逐步改读 `etc`）。
4. **新 PVF 兼容流程**：新增 `scripts-<ver>` 目录（或复用 ch12 并覆写差异脚本）→ `client_versions` 增加行 → 激活 → 脚本按 `@kind/@scope/@cls/@id` 自动注册（`ScriptStore.parseBuiltin`）；协议差异用 `@desc` 与版本 profile 标注，前端按 profile 选布局。当前 `ScriptStore` 已按 `client_version` 隔离 `scripts` 表并只使用 `activeVersion()`；`ClientVersionService` 管理 `client_versions` 与激活版本（日志 `客户端版本 2 个，激活版本：第十二章：天界玫瑰（ch12）`）。
5. **Web 侧能力矩阵**：`main.ts` 里按 `clientVersion` 决定展示哪些玩法（塔/祭坛/时装合成/金币寄售等），服务端版本切换时无需改 UI 代码。

---

## 7. 服务端未实现 / 简化 / 与 A12 不同的边界项

以下条目即使 Web 端补齐请求，也**拿不到 A12 原版行为**，属于服务端边界（来源于脚本 `@desc` 与库注释，已标注位置）：

| 协议 | 边界 | 依据 |
|---|---|---|
| 1:179 TRY_ENCHANT | **未实现**：A12 附魔配方与成功率未移植，统一回 `{0,17}` | `channel/1_179_TRY_ENCHANT.js`、`lib/expert.js` 描述 |
| 1:102 时装合成 | 已实现但规则简化（插槽类型规则为简化实现）；A5 未实现 | `lib/avatar.js` 描述 |
| 1:241 送礼 | 规则简化：好感 = max(1,⌊value/100⌋)×数量（单次≤100）、每 NPC 每游戏日 10 次；NPC 心情周期与奖励表未移植 | `lib/npcgift.js` |
| 1:85–90 个人商店 | 物品摆摊期间**仍留在店主背包**（A12 移出）；会员开店许可（PrivateStoreEnabled）与手续费未实现；店主下线/移动后商品自动失效（购买回 57） | `lib/privatestore.js` 描述 |
| 1:196/197 拍卖搜索 | 分类过滤未实现（视为不限）；197 回包号为 1:196；押金 10000、期限 72h、上限 10 件为脚本常量 | `lib/auction.js:209-238` |
| 1:59 PVP 超时 | A12 不处理 59；本服扩展触发结算，不回包；未在 DNF_test.exe 实测 | `channel/1_59` 注释 |
| 1:77 / 149 / 151 公会 | A12 不分发这些上行；本服收到时重发列表/信息；未在 DNF_test.exe 实测 | `channel/1_77`、`1_149`、`1_151` 注释 |
| 1:2 SET_IP / P2P | 外网 IP 必须等于 TCP 来源地址；本机 Web 经 127.0.0.1 WebSocket 桥 → 无法登记外网地址；服务端只有 UDP 5063（NAT 探测/中继，`lib/relay.js`），Web 端无 UDP | `lib/party.js:193-203`、`lib/relay.js` |
| 1:227 UDP_CHARACTERISTIC | 只记日志，无回包 | `channel/1_227` |
| 1:211 | A12 实测上报源码路径字节，**服务端直接忽略**（不入键位） | `channel/1_211` |
| 1:68 / 1:207 | 1:68 客户端是否发送未确认；1:207 客户端无回包处理器（静默） | `channel/1_68`、`1_207` |
| 1:67 点券商城 | 礼包、会员、代金券付款、勋章计价未实现（回 `{0,1}`）；商品表 `etc/newcashshop.etc`；60 版与 A12 两种布局兼容解析 | `lib/cashshop.js`、`1_67` 注释 |
| 1:305 神秘商店 | 本 PVF 无 `etc/secretshop.etc`，商品由副本脚本 `shop.setSecretShop` 下发 0:283 | `lib/shop.js:210-232` |
| 1:130 黑名单 | 存 `character_relations`（按角色，kind 2）；A12 黑名单按账号 | `lib/friends.js` 描述 |
| 82 师徒 | 师徒经验奖励结算（A12 mentor_reward_store）**未实现**；`member_cnt_config.tbl` / `member_exp.tbl` 数值内置于 `lib/mentor.js`（脚本无法读文件） | `lib/mentor.js:5-12` |
| 1:65 GM | 仅 `s.isGm` 可用；扩展子命令 100/101 客户端不会发送 | `lib/gmcmd.js` |
| 1:26 交易 | 提交中（state=5）不回包；失败回滚走 `0:16` + `0:13`；离线/背包满转系统邮件 | `lib/trade.js:408-514` |
| 1:3 EXIT | 回 `{1}` 后客户端自行断连；服务端不主动关 | `channel/1_3` |
| 1:296 角色排序 | 不回包，只更新 `display_order` | `channel/1_296` |
| 1:351 | 不解析请求体，仅回 `{1}` 释放挂起 | `channel/1_351` |
| 1:169 塔 | 完整流程；APC 决斗胜点与塔结算奖励在 `lib/tower.js`；换层走 1:48，结算 0:156/0:157/0:158 | `lib/tower.js` |
| 1:204 剧情暂停 | 仅副本内向本次运行全部成员发 0:183；不回包 | `lib/combat.js:246-260` |
| 1:2/1:10/1:11 type 2 | 决斗邀请（type 2）暂回 `{0,19,2}`，**不通过 REQ_PEER 建房**；决斗走 53/54/101 | `channel/1_10`、`1_11` 注释 |

> 以上边界不影响「补齐清单」的完整性：Web 端仍应能发送这些协议并按服务端回包/错误码展示，只是行为按本表降级。

---

## 8. 给下游的落地顺序与验收建议

1. **第一批（P0 46 项）**：先修 §5 的已实现缺陷（**1:30 加 tree 字节、0:53 先读 u8 再 u32、1:49 把 `body[0]` 设为 0..100 实时评分（实现为准，忽略旧 `@desc` 偏移 12/20/24）**，以及 1:15/1:46/1:48 回包与 1:19 空间入口）→ 组队 `10,11,12,13,14,131`（+ 0:9/0:7/0:8/0:10/0:26/0:3/0:11 全量）→ 交易 `26`（+ 0:15/16/17/18 + 1:19 space 4 + 1:10/1:11 type 1）→ 好友/黑名单 `63,64,128,129,130`（+ 0:56/54/55）→ 拍卖 `192,193,194,195,196,198,199`（+ 0:197）→ 决斗 `53,54,55,56,57,58,60,61,101`（+ 0:41–0:49 全量）→ 公会 `70,71,76,136,150,161,162,163,165,166,167`（+ 0:70/71/139/152/153/159/160/161/162/59）→ 个人商店 `85,86,90` → 物品 `18,286,287` → 账号 `3`。
2. **第二批（P1 54 项）**：组队 2（Web 无 UDP/P2P 场景可只做 ack）、师徒 79,80,81,82、公会 77,149,151,164,168、拍卖 197、决斗 62、社交 82,273、个人商店 87,88,89、物品 29,32,51,170,220,221,288、强化 84,218,290、时装 102,214,215,219、商业 67,234,305、副职业 253,254,255,257,258,259,260,261,270、副本 50,169,204,274,277、设置 210,235、角色 296、技能 351、邮件 298,299、系统 297。
3. **P2/边界 12 项**：遥测 39,41,127,133,207（静默）、忽略 211、probing 68、227、59、179（附魔未实现，回 `{0,17}`）、241、65（GM）。
4. **验收**：每个新协议至少验证「发送 → 回包/错误码 → 相关 0:x 通知 → 存档落库/下一轮 `0:13/0:14` 一致」；对异步协议（1:26、1:85、1:12）以通知为准而不是回包时序；对列表类（1:70/1:150/1:196/1:198/1:199）验证分页与「先领系统邮件」副作用。
5. **回归清单**：修复第 5 节 3 个必修项 + 5 个交互缺口后，重跑已有功能（选角 1:4、背包 1:19/0:13、商店 1:21/1:24、任务 1:33–36、副本 1:42–1:49/0:35/1:74、邮件 1:97–1:144）；新增一轮联调至少双客户端验证组队/交易/决斗/公会/好友的跨会话通知。
6. **数据驱动落点**：见 6.3；协议字段表与版本 profile 是后续「更换 PVF 兼容」的前置条件。

---

### 附：核对方式

- 协议清单：解析 `scripts-ch12/channel/*.js` 头部 `// @id/@name/@title/@category/@desc` 生成 157 条记录（唯一 id 校验通过），再与 `web-client/src/a12Client.ts` 的 `sendCmd(<数字>)` 45 个唯一号求差 → 112 条缺口（与队长口径一致：45 + 112 = 157）。
- 下行通知：扫描 `.notify(`/`sendToRun`/`sendChannel`/`sendMembers` 等调用与常量表（`proto.S2C`、`social.S2C`、`dungeon.N`、`N_TOWER_*`、`N_ALTAR_*`、`N_PLAY_RESULT`）得 **94** 个下行通知号（含条件分支），与 Web `dispatch` 的 28 个 `case` 求差 → **66 个未处理**（第 4 节按组列出 66 个号：补录 `0:138`；`32/35/39` 在服务端发送集合内且 Web 已处理）。
- 包体字段：逐库阅读 `lib/{party,trade,guild,auction,pvp,privatestore,friends,mentor,mail,settings,skills,charstats,inventory,settlement,cashshop,expert,lottery,npcgift}.js` 与其 `channel/1_*.js` 脚本；行号仅供定位。
- A5/A12 差异：`scripts` 与 `scripts-ch12` 全部 `.js` 文件 SHA256 比对（60 同 / 150 异 / A12 独有 2 个协议脚本 / A5 独有 2 个非加载文件 `_prelude.js`、`_typings/dnf-api.d.ts`），并逐项读 `@desc` 与关键库实现差异。
- 日志：`logs/server.log`（2027-01-01 00:18:30 启动，激活 ch12，脚本 422、协议 162/库 44/事件 6、频道 7101/7207/10001/10002、UDP 5063）。

