# 公共库与事件

公共库是 `kind = LIBRARY` 的脚本，用 `module.exports` 导出函数与常量，其他脚本用 `require('库名')` 引用。协议脚本、事件脚本、控制台 GM 操作、MCP 的 `gm_action` 都调用同一批公共库，业务规则只写一份。

## require 的语义

```js
const inv = require('inventory')         // 返回库的 module.exports
inv.addItem(s, 3037, 10)
```

- CommonJS 语义：库代码被包在 `(function (module, exports) { … })` 中执行一次，结果按库名缓存在**当前线程**的模块表里；支持循环引用（先放入缓存再执行，循环时拿到的是尚未执行完的 `exports`）。
- 任何脚本保存后代次 +1，各线程下次执行前清空模块缓存，下一次 `require` 加载新版本。
- 库不存在或已停用时抛出「找不到公共库: xxx（请在协议管理 → 公共库中创建）」。
- 编辑器中 `require('库名')` 会解析到该库源码，`.` 之后补全出真实的导出与 JSDoc。

> [!IMPORTANT]
> 库之间互相引用时，**在函数体内 `require`**（延迟引用），不要在模块顶层取对方的导出。例如 `quests` 与 `inventory` 互相调用，顶层 `const Q = require('quests')` 在循环加载时可能拿到不完整的对象。只有 `proto` 这类不依赖其他库的基础库可以放在顶层。

## 编写一个公共库

```js
// @kind library
// @name signin
// @title 每日签到
// @category 公共库
// @desc 每个游戏日（06:00 日界线）可签到一次，连续签到天数存 ch.kv 'signin'，奖励按天数递增。

'use strict'

const REWARDS = [{ itemId: 3037, count: 5 }, { itemId: 3037, count: 10 }, { itemId: 3037, count: 20 }]

/**
 * 今天是否已经签到。
 * @param {Character} ch
 * @returns {boolean}
 */
function signedToday(ch) {
  return ch.kv.get('signin', { day: -1 }).day === server.gameDay()
}

/**
 * 签到并发放奖励。
 * @param {Session} s
 * @returns {{ ok: boolean, streak?: number, error?: string }}
 */
function signIn(s) {
  const ch = s.ch
  if (!ch) return { ok: false, error: '未选择角色' }
  const today = server.gameDay()
  const st = ch.kv.get('signin', { day: -1, streak: 0 })
  if (st.day === today) return { ok: false, error: '今天已经签到过了' }
  const streak = st.day === today - 1 ? st.streak + 1 : 1
  const r = REWARDS[Math.min(streak, REWARDS.length) - 1]
  if (!require('inventory').addItem(s, r.itemId, r.count)) return { ok: false, error: '背包已满' }
  ch.kv.set('signin', { day: today, streak })   // 必须 set 回去
  return { ok: true, streak }
}

module.exports = { REWARDS, signedToday, signIn }
```

要点：

1. 第一个参数统一是会话 `s`（或 `null`），这样它既能被协议脚本调用，也能被 `peer.post('signin', 'signIn')`、控制台 GM 操作在玩家线程里调用。
2. 函数写 JSDoc（`@param {Session} s`），其他脚本 `require('signin').` 时能看到参数类型和说明。
3. 返回结构化结果（`{ ok, error }`），由协议脚本决定回什么包。
4. 新增库后在 `docs/SCRIPTS.md` 第 2 节登记，并加入 `dnf-api.d.ts` 的 `DnfLibraryName`（内置库才需要）。

## 内置公共库

### 基础

| 库 | 用途 | 主要导出 |
|---|---|---|
| `proto` | 协议常量与工具，所有脚本都依赖，接口保持稳定 | `C2S` `S2C` `BRIDGE` `FRAME` `JOB_NAMES` `GRADE_SEEDS` `NO_SLOT` `actorId` `unixNow` `gbkFixed` `asciiFixed` `readLenStr` `obfuscate` `zlibFrame` `randomHex` `inDungeon` |
| `pvftext` | 把 `pvf.text()` 切成 token（标签、字符串、`<n::key>`、数字），按路径缓存 | `tokenize` `tokens` `sections` `values` `num` `real` `itemTokens` `list` `clearCache` |
| `gm` | Web 控制台 / MCP 调用的 GM 函数（签名固定）与 0:252 GM 授权 | `giveItem` `removeItem` `completeQuest` `syncCharacter` `syncAccount` `broadcast` `onMail` `sendAuth` `revokeAuth` `verifyToken` |
| `gmcmd` | 游戏内 GM 命令（65 号 DEBUG_COMMAND 与聊天 `!gm` 文本命令），仅 GM 账号可用 | `CMD` `execute` `handle` `handleText` `setLevel` |
| `settings` | 0:187 游戏设置下发、210 设置保存、211 / 235 键位保存（账号级） | `sendGameOptions` `saveOptions` `saveKeys` `DEFAULT_OPTIONS` |
| `tutorial` | 新手引导标志（ch.flags `tutorial`）、153 号标志变更、flag 31 教程结束 | `flagsForSelect` `setFlag` `finish` |

### 角色与成长

| 库 | 用途 | 主要导出 |
|---|---|---|
| `charlist` | 0:2 角色列表：mode 2 选角界面、mode 0 当前角色外观（zlib 组帧） | `ordered` `build` `frame` `send` `writeRecord` |
| `charstats` | 87 字节属性块（PVF 基础 + 等级成长 + 附加四维 + 属性石 / 装备加成）与 0:2 mode 1 属性包 | `statBlob` `extraBonus` `buildStats` `send` `buildInspection` `sendInfoTo` `BLOB` `baseFour` |
| `exp` | 经验增加、连续升级、SP 增长、0:37 经验包与升级后刷新 | `addExp` `sendExpUp` `afterLevelUp` `normalize` |
| `skills` | 0:19 技能列表、新角色初始技能、技能格子分配、学技能、技能栏交换、存档自愈 | `sendSkillList` `grantDefaultSkills` `normalize` `learn` `swapSlots` `grant` `list` `occupied` |
| `quests` | 0:21 可接任务、接受 / 进度 / 放弃 / 完成、奖励、隐藏副本解锁、击杀计数与通关条件 | `sendQuestList` `accept` `progress` `abandon` `complete` `completeAll` `unlockDungeon` `sendDungeonList` `huntKill` `clearDungeon` |
| `fatigue` | 疲劳 0:36、每日 06:00 重置、虚弱 0:33（只在城镇下发）、城镇定时恢复、金币解除虚弱 | `sendFatigue` `dailyReset` `consume` `sendStamina` `recoverByTime` `setStamina` `startTownTicker` `stopTownTicker` `recoverWithGold` |
| `town` | 进入城镇 0:24 与多人同步：同频道互发外观 0:2 + 状态 0:3，同区域 0:23、移动 0:22、离开 0:6 | `enterTown` `move` `join` `leave` `sendToArea` `loginSpawn` `sendIdentityTo` `presenceOf` |
| `equip` | 穿戴规则（栏位、职业、等级）与穿戴后的外观 / 属性刷新、同城广播 | `wearError` `refresh` `broadcastLook` |

### 物品与经济

| 库 | 用途 | 主要导出 |
|---|---|---|
| `inventory` | 存档模型约定、背包全量 0:13 / 增量 0:14、放入 / 移除 / 计数 / 金币 | `SPACE` `SLOTS` `addItem` `addItems` `removeItem` `removeCount` `countOf` `addGold` `gold` `sendFull` `sendDelta` `firstEmpty` `itemDef` `stackLimit` `purgeExpiredAndSync` |
| `cargo` | 19 号 MOVE_ITEMSPACE 的全部移动规则：背包内交换 / 拆分 / 合并、穿戴、个人仓库、账号金库 | `move` `readMove` `transfer` `sendCargo` `sendVault` `sendAll` `sortCargo` `vaultData` |
| `shop` | NPC 商店购买、出售、修理、神秘商店 | `buy` `sell` `repair` `repairCostOf` `setSecretShop` `secretBuy` |
| `cashshop` | 点券商城（`etc/newcashshop.etc`），点券属于账号，限购记录在账号 kv | `goods` `purchase` `sendCera` `addCera` |
| `consumable` | 47 使用消耗品（冷却、使用场景）与 51 装备耐久 | `rule` `effects` `use` `wear` |
| `upgrade` | 83 强化、218 增幅、84 重新封装 / 重置品级、290 宝珠附魔 | `upgrade` `amplify` `modAttr` `beadEnchant` `notice` |
| `disjoint` | 28 分解（产物交易式入包，背包满不丢装备） | `disjointRow` `reply` |
| `compound` | 27 设计图合成（背包设计图或 NPC 制作） | `recipe` `npcProduces` `make` |
| `expert` | 副职业：分解机、制作、配方 | `state` `setJob` `learn` `produce` `openStore` `requestDisjoint` |
| `lottery` | 礼盒 / 抽奖 / 多箱抽奖 / 增幅器礼包 / 自动售货机 / 免费复活币 | `openLottery` `openMulti` `openBooster` `vend` `claimFreeCoin` |
| `avatar` | 时装徽章、分解、打孔、合成 | `useEmblem` `disjointAvatar` `addSocket` `sockets` |
| `itemlock` | 286 / 287 / 288 物品上锁与解锁 | `handle` |
| `mail` | GM 邮件离线发放与自动领取、游戏内邮箱（列表、领取、发送、邮费） | `sendGmMail` `claimGmMails` `openMailbox` `claim` `send` `notifyNew` |
| `npcgift` | 241 给 NPC 送礼与好感度（ch.kv `npcFavor`） | `give` `favorOf` `levelOf` `sendFavor` |

### 副本与战斗

| 库 | 用途 | 主要导出 |
|---|---|---|
| `dungeon` | 副本实例（`s.data.dg`）与流程：选择、进入（权限 / 疲劳 / 门票 / 难度）、加载、换房、放弃、回城 | `openSelect` `enter` `finishLoading` `moveRoom` `giveUp` `returnToTown` `runInfo` `canUseItem` `entryCheck` |
| `combat` | 42 击杀怪物（掉落、经验、任务计数、清房 / Boss）、43 角色死亡、44 复活币 | `dieMonster` `dieCharacter` `useCoin` `grantKill` |
| `drops` | 击杀掉落、地面掉落表、46 拾取、50 副本内丢弃 | `rollForKill` `pickup` `grant` `dropItem` |
| `settlement` | 49 评分上报 → 0:35 通关结算、通关进度持久化、72 / 73 / 74 翻牌 | `sendClear` `normalizeRank` `selectCard` `startEplpWait` |
| `tower` | 死亡之塔楼层阶段 | `towerMaps` `advanceStage` `stageCommand` |
| `altar` | 无限祭坛协议外壳（回合准备、血怪计数） | `prepareFinish` `bloodKills` |
| `relay` | UDP 上的 NAT 探测与 P2P 中继 | `handle` `probeReply` |

### 社交

| 库 | 用途 | 主要导出 |
|---|---|---|
| `social` | 社交公共设施：按名字 / id 查角色与在线会话、黑名单、可交易判断、系统邮件；聊天扩展（私聊、喇叭、公会 / 师徒 / 决斗房聊天、`!gm` 命令）；进入 / 离开游戏钩子 | `handleChat` `privateChat` `megaphone` `onlineByName` `deliverMail` `onEnterGame` `onLeaveGame` |
| `party` | 组队（队伍表在 `server.shared`，不持久化） | `setInfo` `invite` `accept` `leave` `control` `of` `isLeader` |
| `trade` | 面对面交易：两个会话各自线程只改自己的存档，两阶段提交 + 托管表，失败回滚 | `invite` `accept` `offer` `setState` `tryCommit` `rollback` `cancel` |
| `friends` | 好友与黑名单、上下线提醒 | `addFriend` `removeFriend` `addBlack` `removeBlack` `sendList` |
| `guild` | 公会：创建、成员、职位、邀请、公告、升级 | `create` `invite` `reply` `changeMember` `setMessage` `levelUp` `sendMembers` |
| `mentor` | 师徒：申请、答复、解除、列表 | `requestJoin` `reply` `remove` `sendList` `addExperience` |
| `auction` | 拍卖行：上架、竞拍、一口价、搜索、到期结算（经 mails 表） | `register` `cancel` `bid` `search` `settle` `ensureTimer` |
| `privatestore` | 个人商店（摆摊），跨会话购买先扣款再投递，失败退款 | `create` `browse` `buy` `close` |
| `pvp` | 决斗场：建房、进房、准备、开战、结算（房间只由房主线程修改） | `create` `join` `quickJoin` `applyResult` `listRooms` |

完整导出以库源码为准：在控制台打开库，或在 JS 控制台执行 `Object.keys(require('inventory'))`。

## 内置事件

事件脚本是 `kind = EVENT` 的脚本，名称即事件名，每个事件一个脚本。事件处理函数的第一个参数是会话 `s`（没有会话的事件为 `null`）。

| 事件 | 参数 | 触发时机 | 内置实现 |
|---|---|---|---|
| `channel.connect` | `(s)` | 频道 TCP 建立 | 下发 0:1 频道信息，客户端随后发 1:1 LOGIN |
| `channel.disconnect` | `(s)` | 频道断开 | 交易 / 决斗 / 好友下线、离开队伍、关闭商店、通知同频道玩家离开、吊销 GM 令牌。之后服务端自动清理定时器、保存并卸载角色 |
| `bridge.connect` / `bridge.disconnect` | `(s)` | 网关连接建立 / 断开 | 无内置脚本，需要时自行创建 |
| `packet.unhandled` | `(s, pkt)` | 收到没有对应协议脚本（或脚本已停用）的包 | 按 `来源:cls:id` 计数到 `server.sharedGet('unhandled.stats')`，首次与每 100 次打印十六进制 |
| `udp.packet` | `(null, peer, data)` | UDP 端口收到数据 | 交给 `relay` 库：NAT 探测与 P2P 中继。`peer` 有 `ip()`、`port()`、`send(data)`、`sendTo(ip, port, data)` |
| `server.start` | `(null)` | 服务端启动完成 | 输出环境信息、脚本 API 自检 |
| `server.minute` | `(null)` | 每分钟一次 | 拍卖行到期结算；向在线角色投递时限物品清理；游戏日变化时投递每日疲劳重置 |

没有会话的事件（`server.*`、`udp.packet`）在 0 号业务线程执行。每个事件只有一个脚本，想在 `server.minute` 里增加逻辑，就在这个脚本里调用你的公共库（见[完整示例](/docs/script-examples#示例四-每分钟事件)）。
