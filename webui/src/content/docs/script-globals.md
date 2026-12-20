# 全局对象

每条业务线程的 JS 上下文启动时注入以下全局对象：`server`、`db`、`pvf`、`util`、`log` / `console`、`writer()` / `reader()`、`CLS`、`assert`、`require` / `module` / `exports`。不能访问 Java 类，也没有 `window`、`document`、`fetch` 这类浏览器或 Node 的 API。

## server：服务端全局功能

### 时间与状态

| 成员 | 说明 |
|---|---|
| `server.now` | 当前毫秒时间戳 |
| `server.unix` | 当前 unix 秒 |
| `server.generation` | 脚本仓库代次（每次保存脚本 +1） |
| `server.online` | 在线角色数 |
| `server.gameDay(unixSeconds?)` | 游戏日序号（北京时间 06:00 为日界线），用于每日重置 |

### server.config

每次访问都返回最新值（控制台修改服务器设置或频道后立即可见）：

| 字段 | 说明 |
|---|---|
| `serverName` | 服务器名称 |
| `publicHostMode` / `publicHostValue` | `'fixed'` / `'ddns'` 与 IPv4 或域名 |
| `publicIp` | 对外 IPv4（DDNS 时为解析结果，从未解析成功时为空串）；`publicHost` 为兼容旧脚本的别名 |
| `webUrl` | 对外 Web 地址（无尾斜杠） |
| `serverGroup` / `udpPort` / `bridgePorts` | 服务器组号、UDP 端口、网关端口列表 |
| `channels` | 全部频道（含停用 / 未运行），每项 `{ id, port, name, type, maxUsers, users, host, enabled, running }`，`host` 为该频道最终对外 IPv4 |

```js
// 网关频道列表只下发运行中的频道（bridge/0x11_CHANNEL_LIST.js 的做法）
const list = server.config.channels.filter((c) => c.running)
```

### 会话查询与广播

| 方法 | 说明 |
|---|---|
| `server.sessions()` | 已选择角色的在线会话（RemoteSession 数组） |
| `server.session(id)` | 按会话 id 查找 |
| `server.byCharacter(characterId)` | 按角色 id 查找 |
| `server.byName(characterName)` | 按角色名查找 |
| `server.broadcast(cls, id, data, channelId?)` | 广播给在线角色，`channelId` 为 0 或省略时全服，返回发送数 |
| `server.post(sessionId, lib, fn, ...args)` | 在指定会话线程执行 `require(lib)[fn](s, ...args)`，返回是否找到会话 |

### 全局定时器

| 方法 | 说明 |
|---|---|
| `server.setTimeout(fn, ms)` / `server.setInterval(fn, ms)` | 全局定时器，在**创建它的线程**执行，回调里没有会话 |
| `server.clearTimer(id)` | 取消 |

### 共享数据与持久化

| 方法 | 说明 |
|---|---|
| `server.sharedGet(key, def?)` / `server.sharedSet(key, value)` | 跨线程共享的内存数据，值经 JSON 复制；`value` 传 null 删除；服务端重启后清空 |
| `server.sharedCompareAndSet(key, expected, value)` | 原子比较并写入：当前值（按 JSON 比较）等于 `expected` 时写入 `value` 并返回 true；`expected` 为 null 表示「键不存在」 |
| `server.kvGet(key, def?)` / `server.kvSet(key, value)` | 持久化的全局数据（`server_kv` 表） |
| `server.readDataFile(name, charset = 'GBK')` | 读取 `data/` 目录下的文本文件，不存在返回 null |

```js
// 用 CAS 实现「同一时刻只有一个人能领取」
const key = 'event.firstKill.' + bossId
if (server.sharedCompareAndSet(key, null, { cid: s.ch.id, at: server.unix })) {
  // 抢到了
}
```

内置约定的共享键：`town.p.<会话id>`（城镇在场记录）、`gm.token.<令牌>`、`unhandled.stats`（未实现协议计数）、`fatigue.lastDay`、`pvp.room.<id>`、`pstore.<actor>`。

## db：数据库访问

| 方法 | 说明 |
|---|---|
| `db.characters(accountId)` | 账号下未删除的角色（按 displayOrder、slot、id），选角界面用 |
| `db.items(characterId, space?)` | 某角色某空间的物品（只读快照，用于显示别人的外观） |
| `db.nameExists(name)` | 角色名是否已存在 |
| `db.createCharacter(accountId, values)` | 创建角色，返回角色 id；`values` 为 characters 字段（camelCase） |
| `db.deleteCharacter(characterId)` | 软删除角色 |
| `db.character(characterId)` | 读取角色主表（snake_case 字段） |
| `db.query(sql, ...params)` | 参数化查询，返回行数组（列名同数据库） |
| `db.queryOne(sql, ...params)` | 查询单行，没有返回 null |
| `db.exec(sql, ...params)` | 执行增删改，返回影响行数 |
| `db.insert(sql, ...params)` | 执行 INSERT，返回自增主键 |
| `db.tx(fn)` | 事务：回调内的数据库操作要么全部成功，要么在抛错时全部回滚；返回回调的返回值 |

```js
const rows = db.query('SELECT id, title, gold FROM mails WHERE character_id = ? AND claimed = 0 LIMIT ?', s.ch.id, 20)
// 两封邮件要么都发出，要么都不发（离线角色发奖用邮件，上线后领取）
db.tx(() => {
  for (const cid of [winnerA, winnerB]) {
    db.insert('INSERT INTO mails (character_id, sender_name, title, body, gold) VALUES (?, ?, ?, ?, ?)', cid, '活动', '决赛奖励', '恭喜获胜', 100000)
  }
})
```

> [!WARNING]
> 永远用 `?` 占位参数，不要把玩家输入拼进 SQL。数据库调用是同步阻塞的，会占用业务线程，避免在高频协议里做大查询。在线角色的存档表不要用 `db` 改（见[会话与存档](/docs/script-session#什么放进-s-data)）。

## pvf：Script.pvf 与静态目录

### 原始访问

| 方法 | 说明 |
|---|---|
| `pvf.loaded` | 是否已加载 |
| `pvf.catalogNames` | 已注册的静态目录名称 |
| `pvf.exists(path)` | 文件是否存在（路径小写、正斜杠） |
| `pvf.text(path)` | 原始文本 |
| `pvf.script(path)` | 解析后的脚本（带缓存），返回 `PvfScript` |
| `pvf.lst(path)` | `.lst` 列表：`{ 编号: 完整路径 }` |
| `pvf.string(table, key)` | 字符串表取值：`pvf.string(3, 'name_45438')` |
| `pvf.resolve(link)` | 解析 `'<3::name_45438>'` 为中文 |

`PvfScript` 的方法：`has(tag)`、`get(tag)`（第一个同名顶层标签，`'[minimum level]'` 或 `'minimum level'` 都可以）、`all(tag)`、`num(tag, def?)`、`dbl(tag, def?)`、`str(tag, def?)`、`values(tag)`，以及 `sections`。标签节点 `PvfNode` 有 `name`、`values`、`children`、`num(i)`、`str(i)`、`nums()`、`strs()`、`child(name)`、`childrenOf(name)`。

```js
const sc = pvf.script('character/swordman/swordman.chr')
const hp = sc.num('[hp max]', 0)
```

### 静态目录

启动时（以及 PVF 重新加载、一键应用后）从 PVF 构建的索引对象，比每次解析文件快得多。详细字段见 `docs/PVF_CATALOGS.md`。

| 目录 | 主要方法 |
|---|---|
| `pvf.items` 物品 | `get(id)` → ItemDef、`exists(id)`、`search(q, category, minLv, maxLv, rarity, offset, limit)`、`count(...)`、`randomEquipment(minLv, maxLv, rarity)`、`categories()`、`sellRatePermille()`、`disjointCubeItem()` |
| `pvf.jobs` 职业与技能 | `get(job)`、`stats(job, growType, level)` → JobStats（含 `statBlob()` 87 字节属性块）、`expTable()`、`expForLevel(lv)`、`levelForExp(exp)`、`normalizeLevel(lv, exp)`、`maxLevel()`、`skills(job)`、`skillsFor(job, grow)`、`skill(job, id)` → SkillDef、`defaultSkills(job, grow)`、`growTypeSkills(job, grow)`、`assignLearnSlot(...)`、`assignGrantSlot(...)` |
| `pvf.quests` 任务 | `get(id)` → QuestDef、`search(q, offset, limit)`、`available(job, grow, lv, cleared, active)`、`availableIds(...)`、`expReward(q, lv)`、`goldReward(q, lv)`、`initialTrigger(q)`、`packTrigger` / `unpackTrigger`、`triggerDone(t)`、`clearedBuckets(cleared)` |
| `pvf.dungeons` 副本 | `get(id)` → DungeonDef、`ids()`、`map(id)` → MapDef、`mapPool(id)`、`buildInstance(id, difficulty)` → DungeonInstance、`monsterExp(...)`、`clearExp(...)`、`unlockedDifficulty(...)`、`passiveObjectTemplate(body)` |
| `pvf.monsters` 怪物 | `get(id)` → MonsterDef、`level(id, fallback)`、`rollDrops(monsterId, level, role, difficulty)` → DropRoll[]、`goldCardCost(lv)`、`rollClearCard(lv, diff, isGold)`、`rollWorldDrop(lv)` |
| `pvf.towns` 城镇 | `get(village)` → TownDef、`normalizeVillage(v)`、`gateArea(v)`（赛丽亚房间区域与出生点）、`safeReturn(...)`、`staminaRecoveryCost(lv, stamina)` |
| `pvf.rules` 规则 | `spForLevel(lv)`、`spGainForExpDelta(old, new)`、`expPenalty(...)`、`staminaRecover(...)`、`currentGameDay()`、`dailyItems()`、`openSchedules()`、`pvpChannels()`，以及 `maxFatigue`、`disjointAlwaysJackpot`、`villageSiegeEnabled` 等字段（来自 `data/` 配置） |
| `pvf.npcs` NPC | `get(id)`、`shop(shopId)` → ShopDef、`shopOfNpc(npcId)`、`npcSells(npcId, itemId)` |
| `pvf.etc` 杂项 | `tutorialDungeonId()`、`tutorialRewards()`、`expParameters()` |

`ItemDef` 的常用字段：`id`、`name`、`kind`（`'equipment'` / `'stackable'`）、`category`、`wearSlot`、`slotStart` / `slotEnd`、`minLevel`、`rarity`、`durability`、`price`、`value`、`stackLimit`、`usableJobs`；方法 `isEquipment()`、`usableBy(job)`、`sellPrice(dur, count)`、`repairCostAt(dur, upgrade)`、`canDisjoint()`、`upgradeRule(level)`、`rollDisjoint(always)`。

```js
const it = pvf.items.get(27000)
if (it && it.isEquipment() && it.usableBy(s.ch.job)) {
  log.info(it.name, '需求等级', it.minLevel, '穿戴栏位', it.wearSlot)
}
```

> [!NOTE]
> 目录对象只持有 PVF 服务，不缓存归档；PVF 一键应用后脚本代次 +1，各线程的公共库模块缓存被清空，`const items = pvf.items` 这类缓存会自然换成新的。

## util：工具函数

| 函数 | 说明 |
|---|---|
| `util.random(min, max)` | [min, max] 闭区间随机整数 |
| `util.randomFloat()` | [0, 1) 随机小数 |
| `util.chance(permille)` | 千分比概率：`chance(300)` 有 30% 返回 true |
| `util.clamp(v, min, max)` | 限制范围 |
| `util.unixNow()` / `util.now()` | unix 秒 / 毫秒 |
| `util.gbk` `fromGbk` `utf8` `hex` `fromHex` `bytes` `concat` `zlib` `unzlib` `aesEncrypt` `aesDecrypt` | 字节与编码，见[数据包读写](/docs/script-packets#字节与编码工具) |

## log / console

```js
log.debug('详细信息', obj)      // 对象自动 JSON 序列化，Error 输出调用栈
log.info('玩家', s.ch.name, '领取了奖励')
log.warn('格式不符 len=' + pkt.length(), pkt.hex())
log.error('结算出错', e)
console.log('等同 log.info')
```

输出到控制台「实时日志」（分类 `script`），自动带上当前会话标签与脚本名 `[channel/1_17_CHAT.js]`。

## 其他

| 名称 | 说明 |
|---|---|
| `writer()` | 新建下行包构造器 |
| `reader(bytes)` | 用字节创建读取器 |
| `CLS` | `{ NOTIFY: 0, COMMAND: 1 }` |
| `assert(cond, msg?)` | 条件不成立时抛错，中止本次处理 |
| `require(name)` | 加载公共库，见[公共库与事件](/docs/script-libs) |
| `module` / `exports` | 公共库导出对象 |
