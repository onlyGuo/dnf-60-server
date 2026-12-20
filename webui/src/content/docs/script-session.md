# 会话与存档

`handle(s, pkt)` 的第一个参数 `s` 是当前会话：一条 TCP 连接（网关或频道）。登录后 `s.account` 是账号存档，选择角色后 `s.ch` 是角色存档。对它们的任何修改都会在处理结束时**自动写入 MySQL**。

## 会话 s 的属性

| 属性 | 类型 | 说明 |
|---|---|---|
| `id` | number | 会话 id（全局唯一，控制台「在线会话」可见） |
| `scope` | string | `'CHANNEL'` 或 `'BRIDGE'` |
| `port` | number | 本地监听端口 |
| `channelId` | number | 频道号（网关会话为 0） |
| `channelName` | string | 频道名 |
| `remoteIp` | string | 客户端 IP |
| `connectedAt` | number | 连接时间（毫秒） |
| `account` | Account \| null | 已登录账号的存档，未登录为 null |
| `accountId` | number | 账号 id |
| `ch` | Character \| null | 当前角色存档，未选角色为 null |
| `isGm` | boolean | 账号是否为 GM（role ≥ 1） |
| `closed` | boolean | 连接是否已关闭 |
| `data` | any | 会话临时状态，断线即丢弃（可读写） |

## 会话 s 的方法

### 发包与断开

| 方法 | 说明 |
|---|---|
| `send(cls, id, data?)` | 发送一帧 |
| `notify(id, data?)` | 发送通知（cls 0） |
| `reply(id, data?)` | 发送命令应答（cls 1） |
| `raw(data)` | 发送原始字节，不加帧头 |
| `close(reason?)` | 断开连接（之后执行断线事件并落库） |

### 登录与角色

| 方法 | 说明 |
|---|---|
| `verifyLogin(username, secret)` | 校验游戏登录（账号 + 一次性票据或密码），成功返回账号 id，失败抛出错误（原因可直接写进日志） |
| `login(accountId, kickOthers = true)` | 把账号绑定到会话并返回账号存档；默认踢掉该账号在其他频道的连接（对方先落库） |
| `selectCharacter(characterId)` | 载入角色存档：校验归属与删除状态；该角色在别处在线时先保存并断开对方 |
| `unselectCharacter()` | 保存并卸载当前角色（返回选角界面时），同时累计在线时长 |
| `flush()` | 立即保存（通常不需要，处理结束会自动保存） |

### 定时器

| 方法 | 说明 |
|---|---|
| `setTimeout(fn, ms)` | 延时执行，返回定时器编号 |
| `setInterval(fn, ms)` | 周期执行（最小 50ms） |
| `clearTimer(id)` | 取消一个定时器 |
| `clearTimers()` | 取消本会话全部定时器 |

会话定时器的回调在**本会话的业务线程**执行，结束后自动落库；会话关闭后自动取消。详见[运行机制](/docs/script-runtime#定时器)。

```js
// 登录流程（摘自 1_1_LOGIN.js 的思路）
function handle(s, pkt) {
  const P = require('proto')
  const user = P.readLenStr(pkt, 64)
  const secret = P.readLenStr(pkt, 128)
  let accountId
  try {
    accountId = s.verifyLogin(user, secret)
  } catch (e) {
    log.warn('LOGIN 校验失败 账号=' + user + '：' + e.message)
    s.reply(P.C2S.LOGIN, writer().u8(0))
    s.close('登录失败')
    return
  }
  const acc = s.login(accountId)        // 账号存档，s.account === acc
  // … 回 1:1 成功包（字段见内置脚本）
}
```

## 其他玩家：RemoteSession

`server.sessions()`、`server.session(id)`、`server.byCharacter(id)`、`server.byName(name)` 返回其他会话的**受限视图**：

| 成员 | 说明 |
|---|---|
| `id` `scope` `channelId` `accountId` `username` | 基础信息 |
| `characterId` `characterName` `level` `job` `village` `area` `posX` `posY` | 角色概要（未选角色时为 0 / null） |
| `closed` | 是否已断开 |
| `send` `notify` `reply` `raw` | 给对方发包（可在任意线程调用） |
| `post(lib, fn, ...args)` | 在**对方的线程**执行 `require(lib)[fn](对方的 s, ...args)`，不等待结果 |
| `kick(reason?)` | 断开对方 |

RemoteSession 不能直接读写对方的 `ch`。改对方存档必须用 `post` 投递到对方线程，见[运行机制 → 跨会话](/docs/script-runtime#跨会话-post)。

## 角色存档 s.ch

`s.ch` 直接对应 `characters` 表的一行，字段名为 camelCase；子表通过集合访问。

### 主表字段

| 分组 | 字段 |
|---|---|
| 身份 | `id`（只读）、`accountId`（只读）、`slot`、`displayOrder`、`name` |
| 职业 | `job`（0 鬼剑士 1 格斗家 2 神枪手 3 魔法师 4 圣职者 5 女枪手）、`growType`（转职）、`awakening`、`skillTree` |
| 成长 | `level`、`exp`、`sp`、`tp`、`gold` |
| 位置 | `village`、`area`、`posX`、`posY`、`direction`；副本返回点 `lastDgnVillage`、`lastDgnArea`、`lastDgnX`、`lastDgnY` |
| 疲劳与虚弱 | `fatigueUsed`、`fatigueMax`、`fatigueBuff`、`fatigueResetDay`（上次重置的游戏日）、`stamina`（0..100，100 无虚弱）、`staminaUpdatedAt` |
| 决斗 | `winPoint`、`pvpGrade`、`pvpPoint` |
| GM 附加四维 | `bonusStr`、`bonusVit`、`bonusInt`、`bonusSpr`（属性石四维也加在这里） |
| 副职业 | `expertJob`、`expertLevel`、`expertExp` |
| 其他 | `tutorialDone`、`playSeconds` |

```js
s.ch.gold += 1000          // 标记 gold 为脏，处理结束写库
s.ch.level = Math.min(60, s.ch.level + 1)
```

> [!NOTE]
> 金币只存在 `characters.gold`。背包主空间 slot 0 的「金币行」是下发给客户端时虚拟出来的（`inventory.toClientRows`），不存库。点券 `cera` 属于账号，在 `s.account.cera`。

### 子表集合 RowSet

| 集合 | 表 | 键 | 行类型 |
|---|---|---|---|
| `s.ch.items` | `character_items` | `[space, slot]` | ItemRow |
| `s.ch.skills` | `character_skills` | `[tree, skillId]` | SkillRow |
| `s.ch.quests` | `character_quests` | `[questId]` | QuestRow |
| `s.ch.dungeons` | `character_dungeons` | `[dungeonId]` | DungeonRow |

集合按主键升序，方法：

| 方法 | 说明 |
|---|---|
| `get(...keys)` | 取一行，不存在返回 null：`items.get(0, 9)` |
| `has(...keys)` | 是否存在 |
| `put(keys, values)` | 新增或修改一行并返回：`items.put([0, 9], { itemId: 27000, count: 1 })`；已存在时只改给出的字段 |
| `remove(...keys)` | 删除一行，返回是否存在 |
| `move(from, to)` | 移动到新键，目标有行时互换：`items.move([0, 9], [0, 10])` |
| `list()` | 全部行 |
| `where(first)` | 第一个键等于 first 的行：`items.where(0)` 是主背包全部物品 |
| `size()` | 行数 |
| `clear()` | 删除全部行 |

行对象的字段可以直接赋值（`row.count -= 1`），同样会被跟踪。

| 行类型 | 字段 |
|---|---|
| ItemRow | `space`、`slot`、`itemId`、`count`、`upgrade`（强化 0..31）、`durability`、`grade`（品级 0 最下级 … 4 最上级）、`amplifyType`、`amplifyValue`、`seal`、`locked`、`expireAt`（unix 秒，0 永久）、`extra`（字节，例如时装插槽） |
| SkillRow | `tree`（固定 0）、`skillId`、`level`、`slot`（技能栏槽位，255 不在栏） |
| QuestRow | `questId`、`state`（1 进行中 / 2 已完成）、`progress`（trigger）、`slot` |
| DungeonRow | `dungeonId`、`maxDifficulty`、`clearCount`、`bestRank`、`bestTimeMs` |

### 物品空间与槽位约定

| space | 客户端页签 | 槽位 |
|---|---|---|
| 0 主背包 | tab 0 | 0 金币（虚拟行）、1 复活币（itemId 1）、2 保留、3..8 快捷栏、9..40 装备、41..72 消耗品、73..104 材料、105..136 副职材料、137..168 任务物品 |
| 1 个人仓库 | 网络空间 2 | 仓库格子（`cargo` 库） |
| 2 账号金库 | — | 预留；账号金库实际存在 `s.account.kv` 的 `vault` 中（跨角色共享） |
| 3 穿戴栏 | tab 3 | 0..8 时装、9 武器、10 称号、11 上衣、12 头肩、13 下装、14 鞋、15 腰带、16 项链、17 手镯、18 戒指、19 宠物、20..22 宠物装备 |

- 装备 `count` 恒为 1，下发时 count 字段写品级种子 50 / 250 / 550 / 850 / 999（`proto.GRADE_SEEDS`）；可堆叠物品 `count` 为数量。
- 放入物品请用 `require('inventory').addItem(s, itemId, count, opts)`：它按物品类型选择空位、处理堆叠上限、装备满耐久、发增量包；背包满返回 null。
- 物品定义（类型、堆叠上限、穿戴栏位、价格…）在 `pvf.items.get(itemId)`。

### 标志位 flags

`s.ch.flags` 保存按分类（kind）组织的整数标志：

| 方法 | 说明 |
|---|---|
| `has(kind, id)` / `get(kind, id)` | 是否设置 / 取值（未设置为 0） |
| `set(kind, id, value = 1)` / `remove(kind, id)` | 设置 / 清除 |
| `list(kind)` / `kinds()` | 某分类下全部编号 / 全部分类 |

内置约定：`tutorial`（新手引导标志，153 号协议）、`dungeon_open`（任务解锁的隐藏副本）。

### 扩展存储 kv

`s.ch.kv` 与 `s.account.kv` 是 JSON KV 存储（键长度 1~64），任何可 JSON 序列化的值都能保存，新功能需要持久化的进度不用改表：

```js
const st = s.ch.kv.get('npcFavor', {})      // 不存在时返回默认值
st[npcId] = { favor: 10, day: server.gameDay() }
s.ch.kv.set('npcFavor', st)                 // 必须 set 回去才会标脏
```

| 位置 | 键 | 用途 |
|---|---|---|
| `ch.kv` | `stoneBonus` / `equipBonus` | 属性石与装备加成（×10 定点，键同 `charstats.BLOB`） |
| `ch.kv` | `guildExp`、`npcFavor`、`expert` | 公会经验书累计、NPC 好感度、副职业状态 |
| `account.kv` | `vault`、`cashLimit` | 账号金库、商城限购 |
| `account.settings` | `gameOptions` / `keyBindings` | 210 / 211、235 保存的原始字节 |

> [!WARNING]
> `kv.get` 返回的是 JSON 复制出来的对象，直接修改它**不会**被跟踪。改完一定要 `kv.set(key, value)`。

## 账号存档 s.account

| 字段 | 说明 |
|---|---|
| `id`、`username`、`role`（0 玩家 / 1 GM / 2 超级管理员）、`status` | 只读 |
| `cera` / `ceraPoint` | 点券 / 代币券（属于账号，所有角色共享） |
| `maxSlots` | 角色栏位上限 |
| `isGm` / `isAdmin` | 身份判断 |
| `settings` | 客户端设置（`gameOptions`、`keyBindings` 字节） |
| `kv` | 账号级 JSON 扩展存储 |

## 自动落库时机

服务端在以下时刻把 `s.account`、`s.ch` 的脏数据写回 MySQL：

1. 每个协议处理函数结束后；
2. 每个会话定时器回调结束后；
3. `post` / 控制台 GM 操作在该会话线程执行的库函数结束后；
4. `s.flush()`、`s.unselectCharacter()`、选择其他角色之前；
5. 断线时：执行 `channel.disconnect` 事件脚本 → 清理定时器 → 保存并卸载角色 → 注销会话。

写库失败时保留脏标记，下一次落库重试，并在实时日志中报错「存档写入失败」。

## 什么放进 s.data

`s.data` 是普通的 JS 对象，**断线即丢弃**，只放不需要持久化的界面状态：

- 副本实例 `s.data.dg`（房间、怪物、地面掉落）、是否在副本 `s.data.inDungeon`；
- 上次下发的任务列表（用于判断是否需要重发）、翻牌状态、命名定时器编号。

需要跨下线保留的东西写进 `s.ch` 的字段、行、flags 或 kv。

> [!IMPORTANT]
> 不要用 `db.exec` 修改**当前在线角色**的 `characters`、`character_items` 等表：内存中的存档会在下一次落库时覆盖你的修改。改自己用 `s.ch`，改别人用 `peer.post(...)`，改离线角色才用 `db`。
