# 物品 / 商业协议脚本说明

本文是 `docs/SCRIPTS.md` 的物品 / 商业部分：每个协议的请求 / 回包格式、规则来源、存档字段约定和未确认的字节格式。
字节格式以 C#（`game-server/src/Logic/Handlers/ChannelServerHandler.cs`、`InventoryHandlers.cs`、`AccountAndOptionHandlers.cs`，已在 DNF_test.exe 验证）为第一依据；
C# 没有的功能取 A12（`DNF60A12-Server/source/server/src/handlers/*.cpp`、`proto/*.h`）。两者冲突时以 C# 为准，并在脚本 `@desc` 与本文“差异”一节注明。

所有整数小端。`lenStr` = u32 长度 + GBK 字节（不含 \0）。上行载荷按 16 字节补零，脚本按固定偏移读取。
“行”指 21 字节背包记录（见 2.1）。

## 1. 文件清单

### 1.1 公共库（`scripts/lib/`）

| 库 | 内容 |
| --- | --- |
| `pvftext` | PVF 文本分词（A12 ItemScriptTokens / ReadDropSections）：`tokenize`、`tokens(path)`（按线程缓存）、`sections`、`values`、`num`、`real`、`unquote`、`itemTokens(itemId)`、`list(.lst)` |
| `inventory`（追加） | `LIMIT`、`WIRE`、`wireToSpace` / `spaceToWire`、`itemDef`、`stackLimit`、`isExpired` / `purgeExpired` / `liveRow`、`copyFields` / `putValues`、`snapshot`（回滚）、`storeItem` / `storeAll` / `storeTracked` / `canStore`、`takeFrom`、`goldRow`、`sendChanged`、`isLocked` |
| `equip` | 穿戴校验 `wearError`、穿戴后刷新 `refresh`（0:2 mode 0 + 0:2 mode 1 + 0:33）、外观广播 `broadcastLook` |
| `cargo` | MOVE_ITEMSPACE 规则 `move` / `transfer` / `readMove`；个人仓库与账号金库容器、`sendCargo` / `sendVault` / `sendAll`、`sortCargo` |
| `shop` | 买 `buy` / `buyReply`、卖 `sell`、修理 `repair` / `repairCostOf`、神秘商店 `setSecretShop` / `secretBuy` |
| `upgrade` | 强化 `upgrade` / `upgradeReply` / `grantGuarantee`、增幅 `amplify` / `amplifyRules`、封装/万花筒 `modAttr`、宝珠附魔 `beadEnchant`、公告 `notice` |
| `disjoint` | 分解 `disjointRow` / `reply` |
| `consumable` | 消耗品规则 `rule`、效果 `effects`、使用 `use`、耐久 `wear` |
| `lottery` | 奖励发放 `grant`、礼盒 `openLottery`、箱子+钥匙 `openMulti`、增益礼包 `openBooster`、售货机 `vend`、免费复活币 `claimFreeCoin` / `sendFreeCoin` |
| `compound` | 设计图 `recipe`、NPC 制作判定 `npcProduces`、制作 `make` |
| `cashshop` | 商品表 `goods`、时装价格 `avatarPrice`、`readPurchases` / `purchase` / `reply`、点券 `sendCera` / `addCera` |
| `mail`（追加） | `openMailbox`、`buildList`、`notifyNew`、`claim`、`changeState`、`readSend` / `send` / `handleSend`、`findRecipient`、`postage`、`autoClaimEnabled` |
| `itemlock` | 物品锁 `handle(s, pkt, action)` |
| `avatar` | 时装插槽 `sockets` / `writeSockets`、打孔 `addSocket`、徽章 `useEmblem`、分解 `disjointAvatar` |
| `npcgift` | NPC 好感 `rules`、`give`、`sendFavor`、`favorOf` |
| `expert` | 副职业 `sendInfo` / `setJob`、配方 `learn`、制作 `produce`、管理 `manage`、分解店 `openStore` / `closeStore` / `enterStore` / `requestDisjoint` / `creditStore` |
| `privatestore` | 个人商店 `create` / `complete` / `close` / `browse` / `buy`，跨线程 `sellTo` / `deliver` / `refund` |

建议把这些库名加入 `_typings/dnf-api.d.ts` 的 `DnfLibraryName`（本次没有改该文件）。

### 1.2 协议脚本（`scripts/channel/`）

18 DELETE_ITEM、19 MOVE_ITEMSPACE、20 SORT_ITEM、21 BUY_ITEM、24 SELL_ITEM、25 REPAIR_EQUIP、27 COMPOUND、28 DISJOINT_ITEM、29 LOTTERY、47 USE_STACKABLE、51 USE_EQUIP、
67 BUY_CERASHOP_ITEM、68 A12_CASH_BUTTON_PROBE、83 UPGRADE_ITEM、84 MOD_ITEM_ATTR、85~90 个人商店、97/298 MAILBOX_SEND(_MULTI)、98 MAILBOX_EXTRACT_ITEM、99 MAILBOX_OPEN（替换原空邮箱版本）、
102 COMPOUND_AVATAR、144 CHANGE_LETTER_STAT、170 USE_BOOSTER_ITEM、179 TRY_ENCHANT、214/215/219 时装、218 INVEST_ITEM_AMPLIFY_OPTION、220 GET_FREE_COIN、221 MULTI_BOX_LOTTERY、
234 USE_VENDING_MACHINE、241 GIVE_GIFT_TO_NPC、253~261 副职业 / 分解店、270 LEARN_EXPERT_RECIPE、286/287/288 物品锁、290 ENCHANT_BY_BEAD、299 QUERY_CHARAC_INFO_MAILBOX、305 SECRET_SHOP_BUY。

### 1.3 数据库

`db/migration/V2__items.sql`：`character_items.enchant_card`；`mails` 追加 `sender_id`、`item_durability`、`item_grade`、`item_amplify_type`、`item_amplify_value`、`item_seal`、`item_expire_at`、`item_enchant_card`、`kept`、`deleted`（都有默认值，旧 INSERT 不受影响）。

## 2. 存档约定

### 2.1 背包记录（0:13 / 0:14 每行 21 字节）

`u16 槽位 + u32 物品 + u32 数量 + u8 强化 + u16 耐久 + u8 封装 + u32 附魔卡片 + u8 增幅类型 + u16 增幅数值`（A12 BuildInventorySync 顺序）。
装备的“数量”写品级种子 50/250/550/850/999（问题 #4，grade 0..4，缺省 4）。slot 0 是金币虚拟行，数量 = `characters.gold`（本次修正：原 `writeRow` 对 itemId 0 写 0，导致 0:13 的金币恒为 0）。

### 2.2 空间映射

| 网络空间号 | 含义 | 存储 |
| --- | --- | --- |
| 0 | 主背包 | `character_items` space 0（槽位见 SCRIPTS.md 第 4 节） |
| 1 | 时装栏（A12 itemspace 1） | `character_items` space 4，槽位 0..104，只放时装（`pvf.items` 的 `space === 1`，wearSlot 0..8）。发放、商城购买、掉落、邮件、交易收货都会按物品类型放进时装栏；穿戴/卸下在时装栏 ↔ 穿戴栏之间进行；不能与背包/仓库互拖 |
| 2 | 个人仓库（A12 cargo） | `character_items` space 1，槽位 0..格数-1；格数 `ch.kv 'cargoCapacity'`，缺省 120（A12 缺省 8，取值 8/24/…/120） |
| 3 | 穿戴栏 | `character_items` space 3 |
| 4 | 交易栏 | 社交脚本 `trade` 库处理（19 号脚本开头转交） |
| 12 | 账号金库（**空间号未确认**） | `s.account.kv 'vault'` = `{capacity:120, items:[{slot, itemId, count, upgrade, durability, grade, amplifyType, amplifyValue, seal, locked, expireAt, enchantCard, extra}]}`，同账号所有角色共享 |

`inventory.WIRE.VAULT` 为 12；抓包确认 DNF_test.exe 的账号金库空间号后只需改这个常量。

### 2.3 物品行字段

| 字段 | 约定 |
| --- | --- |
| `locked` | 物品锁（C#）：1 锁定。锁定物品不能出售、丢弃、分解、强化、增幅、邮寄、摆摊、送礼；可以移动、穿戴，锁随物品走 |
| `expireAt` | 时限物品到期 unix 秒（点券时装 `[avatar type select]` 天数）。到期物品在 `inventory.sendFull`、整理背包、`liveRow` 取物品时删除；进金库/仓库后在下发时过滤 |
| `seal` | 封装：0 未封装，1 已封装（84 金蜡烛写入）；封装物品不能邮寄 / 摆摊 |
| `enchantCard` | 附魔卡片物品编号（290 宝珠附魔） |
| `amplifyType` / `amplifyValue` | 增幅属性（218）：类型 1 HP 2 MP 3 物攻 4 魔攻（etc/amplifyitem.etc 映射） |
| `grade` | 品级 0..4；84 万花筒（cash/box_kaleido.stk）随机重置 |
| `extra` | 时装插槽：每槽 6 字节（u16 类型 + u32 徽章），最多 5 槽（A12 AvatarSockets 30 字节） |

### 2.4 kv 键

| 位置 | 键 | 值 |
| --- | --- | --- |
| `ch.kv` | `cargoCapacity` | 个人仓库格数 |
| `ch.kv` | `freeCoinDay` | 上次领取免费复活币的游戏日 |
| `ch.kv` | `npcFavor` | `{npcId: {favor, day, gifts}}` NPC 好感度 |
| `ch.kv` | `expert` | `{recipes:[配方编号], machineLevel, endurance, giveups}` 副职业 |
| `s.account.kv` | `vault` | 账号金库（见 2.2） |
| `s.account.kv` | `cashLimit` | `{限购组: 购买时间}` 点券商城限购 |
| `s.account.kv` | `upgradeGuarantee` | GM 强化必成剩余次数（A12 GmEffectPending） |
| `server.kvGet` | `mail.autoClaimGm` | `false` = 不在选角 / onMail 时自动领取 GM 邮件，留在游戏内邮箱手动领取；缺省 true（保持旧行为） |
| `server.sharedSet` | `pstore.<actor>` / `dstore.<actor>` | 个人商店 / 分解店登记（内存） |
| `s.data` | `itemCool`、`lastConsumable`、`mailLoaded`、`secretShop`、`pstore*`、`disjointStore` | 会话临时状态 |

### 2.5 上下限

金币、点券、单格数量上限 2147483647（`inventory.LIMIT`，C# 用 int）。`addGold` 加到上限截断，扣到负数返回 false 不修改；点券扣除前校验余额；数量读取统一 `Math.floor`、拒绝 0 和负数。
多步操作（买、强化破碎、分解、抽奖、邮件、制作…）都先 `inventory.snapshot(s)`，放不下（背包满）或校验失败时 `restore()` 整体回滚，不会丢物品。

## 3. 协议格式

失败回包统一为 `{u8 0, u8 错误码}`，下表只列特殊的失败格式。

### 3.1 背包

| 号 | 请求 | 成功回包 | 规则来源 |
| --- | --- | --- | --- |
| 18 DELETE_ITEM | u8 空间(0) + u8 N + N×(u16 原因 + u16 槽 + u32 物品 + u32 数量) | 1:18 {1, 空间, N, N×(u16 槽, u32 数量)}；失败 {0, 23, 空间} | C# HandleDeleteItemA12 / A12；原因 1 丢弃（ItemDef.canDestroy），2 副本内丢弃可堆叠物品 |
| 19 时装 | 时装放在时装栏（网络 tab 1，库 space 4），穿戴时从 tab 1 拖到穿戴栏 0..8；卸下一律回时装栏。旧存档里放在主背包 9..40 的时装，在选角/整理时由 `inventory.normalizeAvatars` 迁到时装栏 |
| 20 SORT_ITEM | u8 空间 | 1:20 {1, 空间} + 0:13 + 0:270 | 空间 0：C# HandleSortItem（各区间按物品编号排序压缩，快捷栏不动）；空间 2：A12 CompactMainBag |
| 47 USE_STACKABLE | u16 槽 + u8 空间 | 1:47 {1, u16 槽, 空间}；失败 {0, 19, 空间} | C# HandleUseItem 格式；A12 ReadConsumableRule（[waste]/[throw]、[minimum level]、城镇特效道具只能城镇用、其余只能副本用、[cool time]/[cooltime group]）。效果由客户端执行，`consumable.effects` 解析 [hp recovery]/[mp recovery]/[stat change] 记到 `s.data.lastConsumable` |
| 51 USE_EQUIP | u8 穿戴栏位 | 1:51 {1, 栏位}；{0,19} 不在副本 / {0,11} 无耐久 | C# HandleUseEquipWear |
| 286/287/288 物品锁 | u8 空间 + u16 槽 | {1, 空间, u16 槽}（287 再加 u32 剩余秒数 0）+ 0:270；失败 {0, 19/21}（287 加 u32 0） | C# HandleItemLockCommand（解锁立即生效） |

0:270 物品锁列表：u16 N + N×(u8 网络空间, u16 槽, u8 状态 1, u32 0)（C# 格式；本次把仓库行的空间号从库内 1 改为网络 2）。

### 3.2 商店

| 号 | 请求 | 成功回包 | 规则来源 |
| --- | --- | --- | --- |
| 21 BUY_ITEM | u32 物品 + u32 数量 + u32 商店 | 1:21 {1, u32 金币, u32 决斗胜点, u32 0, u32 点券, u16 槽, u32 物品, u32 该格数量, u8 增幅类型, u16 增幅数值, u32 -1, u32 0}；{0,1} 无效 / {0,2} 金币不足 / {0,3} 背包满 | C# HandleBuyItem（价格 [price]，最多 1000）+ A12 ShopContainsItem（物品必须在该商店 [sell item]，点券/勋章计价物品不能买）。决斗胜点写 `ch.winPoint`（A12：0 不是“不变”，写 0 会清零） |
| 24 SELL_ITEM | u8 空间 + u16 槽 + u16 数量 + u32 校验(空间+槽+数量) | 1:24 {1, u32 金币, 空间, u16 槽, u16 数量}；{0,1} / {0,23} 任务物品 | C# ComputeSellValue（ItemDef.sellPrice，为 0 时 C# 回退 value/5 或 price×16%）；数量按 A12 读 u16，校验不符时按 C# 读 u32 |
| 25 REPAIR_EQUIP | u8 空间(0/3) + u16 槽(0xFFFF 全部) + u16 商店 | 1:25 {1, u32 金币, 空间, u16 槽}；{0,1} 无需修理 / {0,2} 金币不足 | C# 格式；费用 ItemDef.repairCostAt（C# ItemRules.ComputeRepairCost = A12 公式），为 0 时用 C# HandleRepairEquip 内联公式 |
| 305 SECRET_SHOP_BUY | u32 物品 + u32 数量 | {1, u32 金币, u16 槽, u32 物品, u32 数量, u8, u16, u32 材料(-1), u32 材料剩余, u32 剩余限购} + 0:14 | A12。商品由副本脚本 `shop.setSecretShop(s, sales)` 设置并下发 0:283（u32 N + N×(u32 物品, u8 类型, u32 价格, u32 限购, u32 材料, u32 材料数, u8 0)） |

### 3.3 强化 / 分解

| 号 | 请求 | 成功回包 | 规则来源 |
| --- | --- | --- | --- |
| 83 UPGRADE_ITEM | u8 模式 + u16 装备槽 + u32 装备 + u16 材料槽 | 1:83 {1, 模式, u16 材料槽, u32 材料剩余, 0, 强化前, 结果, 强化后, u16 装备槽, [结果 3：u8 N + N×(u16 槽, u32 物品, u32 数量)]}，再发 0:14 金币行。错误：17 状态、19 模式≠0、4 装备不符、199 锁定、22 材料、23 部位、13 上限、10 金币、7 破碎产物放不下 | C# HandleUpgradeItem；规则 pvf.items.upgradeRule（etc/upgrade.etc，失败率十万分率，惩罚 1 保持 / 2 降 N 级 / 3 破碎，稀有度破碎等级必碎，稀有度最大等级）；A12：GM 必成、0:86 强化公告 {1, 成功, u16 actor, u32 物品, u8 等级} |
| 218 INVEST_ITEM_AMPLIFY_OPTION | u8 模式 + u16 装备槽 + u32 装备 + u16 材料槽 + u32 材料 | {1, 模式, u16 材料槽, u32 材料剩余, u16 装备槽, u8 类型, u16 数值} | A12 + etc/amplifyitem.etc |
| 84 MOD_ITEM_ATTR | u16 装备槽 + u32 装备 + u16 道具槽 | {1, u16 道具槽, u32 道具剩余, u16 操作 1 封装 / 2 万花筒} + 0:14 | A12 Handle_MOD_ITEM_ATTR + etc/reseal.etc |
| 290 ENCHANT_BY_BEAD | u8 0 + u16 宝珠槽 + u8 0 + u16 装备槽 | 0:14 后 1:290 {1} | A12（宝珠 `[enchant waste]` 的 [monster card id]，卡片 [string data] 含装备类型） |
| 28 DISJOINT_ITEM | u16 槽 + u8 空间 | {1, u16 槽, 空间, u8 N, N×(u16 槽, u32 物品, u32 本次数量)}；{0,17}/{0,23}/{0,4} | C# HandleDisjointItem + ItemDef.rollDisjoint(pvf.rules.disjointAlwaysJackpot)；背包满按 A12 整体回滚 |

### 3.4 抽奖 / 礼包 / 制作

| 号 | 请求 | 成功回包 | 规则来源 |
| --- | --- | --- | --- |
| 29 LOTTERY | u16 槽 | {1, u16 礼盒槽, u16 结果槽, u32 物品, u32 数量, u16 耐久, u8 强化, u8 增幅类型, u16 增幅数值} + 0:14 | A12 ReadLotteryRule（[legacy] / [stackable legacy] / [upgradable legacy]，[int data] 十万分率；可强化礼盒按 serverparameter.etc [upgrade with legacy] 随机强化） |
| 221 MULTI_BOX_LOTTERY | u8 种类 + u16 箱子槽 + u16 钥匙槽 | {1, 种类, u16, u16, u16 N, N×(u16 槽, u32 物品, u32 数量, u16 耐久, u8 公告)} + 0:14 | A12 ReadMultiLotteryRule（[RANDOMBOX] 等，分母 1000000） |
| 170 USE_BOOSTER_ITEM | u16 槽 | {1, u16 槽, u32 剩余, u16 N, N×(u32 物品, u32 数量)} + 0:14 | A12 ReadBoosterGroups；本 PVF 的点券礼包用 [avatar] / [special avatar] 段（每行 5 列），A12 没有，已兼容 |
| 234 USE_VENDING_MACHINE | u32 售货机 + u32 分组 + u16 材料槽 | {1, u16 槽, u32 剩余, u32 奖励, u32 数量, u32 -1, u32 0, u16 N, N×(u8 空间 + 21 字节行)} | A12 + etc/vendingmachine.lst |
| 220 GET_FREE_COIN | 空 | 1:220 {1, 是否发放} + 0:14 + 0:191 {0 可领 / 1 不可领} | A12：复活币为 0 且本游戏日未领 |
| 27 COMPOUND | u32 来源 + u8 模式 + u16 次数 | {1, u8 消耗条数, [金币 (0, u16 0, u32 金币)], N×(u8 空间, u16 槽, u32 数量), u8 产物条数, N×(u16 槽, u32 物品, u32 数量, u8, u16, u8 0, u16 0)} + 0:14 | A12 item_compound.h |

奖励物品编号 0 = 金币，1 = 复活币（加到主背包 slot 1）。

### 3.5 点券商城

| 号 | 请求 | 成功回包 |
| --- | --- | --- |
| 67 BUY_CERASHOP_ITEM | u8 0 + u8 N + N×(u8 付款方式 + u8 选项 + u8 期限 + u32 商品 + u8 选项数 + 选项×5 + u8 选择数 + 选择×8) | 每件 1:67 {成功, [错误码], u8 0, u32 分类, u32 商品, u32 序号, u32 总数, u32 -1, [成功：u16 0]}；成功后 0:14 与 0:53 {1, u32 点券余额} |
| 68 A12_CASH_BUTTON_PROBE | 空 | 1:68 {1, u32 0, u32 0} + 0:53 |

商品表 PVF etc/newcashshop.etc（本 PVF 解析出 11234 个：时装 11187、复活币 4、道具 31、宠物 5、会员 7，首次解析约 1.6 秒，按业务线程缓存）。
支持：时装（[avatar type select] 第 期限 行的价格与天数 → expireAt）、复活币、道具 / 宠物、仓库扩充（50 / 57~62）；礼包、会员、代金券付款、勋章计价回 {0,1}。错误：21 无商品、11 点券不足、10 金币不足、4 背包满。
点券在 `s.account.cera`（问题 #3）；GM / 控制台可调用 `cashshop.addCera(s, delta)`（带上下限并推送 0:53）。

### 3.6 邮件

| 号 | 请求 | 回包 |
| --- | --- | --- |
| 99 MAILBOX_OPEN | 空 | 0:97 列表（A12 BuildMailList，见 `mail.buildList`）+ 1:99 {1, u16 剩余} |
| 98 MAILBOX_EXTRACT_ITEM | u32 邮件 | 0:14 后 1:98 {1, u32 邮件}；{0,17} / {0,4} 背包满（邮件保留） |
| 144 CHANGE_LETTER_STAT | u32 邮件 + u16 操作（0 删除 / 2 已读 / 3 保存） | {1, u32, u16} |
| 97 MAILBOX_SEND | lenStr 收件人 + u32 金币 + (u8 空间, u16 槽, u32 物品, u32 数量) + lenStr 正文 + u32 0 | {1} + 0:14；错误 17 / 19 收件人不存在 / 7 自己 / 23 不可邮寄 / 10 金币 |
| 298 MAILBOX_SEND_MULTI | 同 97，金币后 u8 件数(2..10) | 同 97 |
| 299 QUERY_CHARAC_INFO_MAILBOX | lenStr 名字 | {1, lenStr 名字, u16 等级, u8 职业, u8 转职, u8 1}；{0,2}/{0,21}/{0,7} |

0:97：`u8 附件数 + u8 追加(1) + 附件×(u32 id, u32 0, lenStr 发件人, u32 金币, u32 物品, u8 封装, u32 数量/品级种子, u16 耐久, u8 强化, u32 附魔, u8 增幅类型, u16 增幅数值, u32 0, u32 id) + u16 剩余 + u16 信件数 + 信件×(u32 id, u32 0, lenStr 发件人, lenStr 标题\n正文, u32 0, u16 状态 1/2/3)`。
0:99 新邮件提示：u16 未下发数（发件后 post 给在线收件人；`mail.notifyNew` 也可由 gm.onMail 改用）。
邮费 A12 PlayerMailPostage：100 + 附件数×1000 + min(10000, 金币×5%)。多附件邮件每件一行 mails（第一行带金币与正文）。
GM 邮件：`mail.sendGmMail` 照旧写库。`mail.autoClaimGm` 为 false 时 GM 邮件不再在选角时自动领取，会出现在 0:97 中，用 98 领取（ItemFlowIT 覆盖）。领取时先 `UPDATE … claimed = 1 WHERE claimed = 0` 抢占，放不下再撤销，防止重复领取。

### 3.7 时装 / NPC / 副职业 / 个人商店

| 号 | 请求 | 成功回包 | 状态 |
| --- | --- | --- | --- |
| 219 ADD_AVATAR_SOCKET | u16 时装槽 + u32 时装 + u16 道具槽 | {1, u16, u16} + 0:14 | 部分：插槽类型统一 0xFFFF |
| 214 USE_AVATAR_EMBLEM | u16 槽 + u32 时装 + u8 0 + u8 N + N×(u16 徽章槽, u32 徽章, u8 插槽) | {1, u8 N, N×(u16 槽, u32 剩余)} + 0:14 | 部分：徽章类型不校验 |
| 215 DISJOINT_AVATAR | u16 槽 + u32 时装 | {1, u16 槽, u16 N, N×(u8 槽, u32 物品, u32 数量)} + 0:14 | 部分：产物用普通分解规则 |
| 102 COMPOUND_AVATAR | — | {0,17} | 未实现 |
| 241 GIVE_GIFT_TO_NPC | u16 NPC + u8 空间 + u16 槽 + u32 物品 + u32 数量 | {1, 0, u16 NPC, 0, 心情, 空间, u16 槽, u32 物品, u32 剩余, 0, 等级变化, 好感变化, 限制, u16 好感, u32 0, u32 0} + 0:14 + 0:208/0:209 | 部分：NPC 名单与等级阈值来自 npc/common.dat；好感增量与每日 10 次为简化规则，A12 心情周期与奖励表未移植 |
| 270 LEARN_EXPERT_RECIPE | u32 配方 + u16 槽 | {1, u16 槽} + 0:14 + 0:219 | 部分（含 A12 城镇共享特效 0:233） |
| 257 COMPOUND_ITEM_BY_EXPERT_JOB | u32 配方 + u8 次数 | {1, u8 N, N×(u32, u32), u32 成功, u32 失败, u8 M, M×(u8, u16, u32), u8 0} | 部分：必定成功 |
| 255 / 258 / 259 | 空 | {1, u32 金币, u32 耐久 / u8 放弃次数 / u32 等级} | 部分：费用为简化规则 |
| 253 / 260 / 261 / 254 分解店 | 见脚本 `@desc` | 见脚本 | 部分：跨会话登记在 sharedSet，手续费 post 给店主 |
| 179 TRY_ENCHANT | — | {0,17} | 未实现 |
| 85~90 个人商店 | 见脚本 `@desc` | 见脚本 | 部分：物品留在店主背包，售出时校验；会员开店许可与手续费未实现 |

0:219 副职业：u8 放弃次数 + u8 副职业 + u32 分解机等级 + u32 耐久 + u8 N + N×u32 配方。0:208：u16 N + N×(u16 NPC, u16 好感)；0:209：u16 N + N×(u16 NPC, u8 心情)。

## 4. 与 C# / A12 的差异与未确认格式

| 项 | 处理 |
| --- | --- |
| 29 LOTTERY | C# 把 29 当删除（HandleDeleteItem，回 {1, u16 槽}）。这里礼盒按 A12 抽奖；不是礼盒、未锁定且可丢弃时才按 C# 删除 |
| 24 数量字段 | C# 读 u32（会把校验值算进数量，然后截断为整格，相当于整格出售），A12 读 u16 + u32 校验。校验吻合按 A12，否则按 C# |
| 83 模式 1（增幅强化，etc/amplifyupgrade.etc） | C# 拒绝 {0,19}，按 C#；A12 支持，未实现 |
| 28 背包满 | C# 丢弃放不下的产物，按 A12 回滚 {0,4} |
| 25 修理费用 | 用 PVF repairCostAt（C# ItemRules / A12 公式），C# HandleRepairEquip 的内联公式只作回退 |
| 287 解锁 | C# 立即解锁；A12 72 小时等待（状态 2 + 剩余秒数），未采用 |
| 0:270 | C# 每条都写 u32 剩余秒数；A12 只有状态 2 才写。按 C# |
| 47 使用范围 | C# 不校验；按 A12：普通药水只能副本用，城镇特效道具只能城镇用 |
| 19 时装 | 时装放在时装栏（网络 tab 1，库 space 4），穿戴时从 tab 1 拖到穿戴栏 0..8；卸下一律回时装栏。旧存档里放在主背包 9..40 的时装，在选角/整理时由 `inventory.normalizeAvatars` 迁到时装栏 |
| 21 商店校验 | C# 不校验商店，按 A12 要求物品在该商店中 |
| 99 / 0:97 | C# 只有空邮箱桩（0:97 {1, u16 0}、1:99 {1}）；有内容的格式用 A12，**未在 DNF_test.exe 实测** |
| 账号金库空间号 12 | **未确认**（A12 没有账号金库）；0:13 同步格式按仓库（u8 空间 + u16 格数 + u16 数量 + 行），未实测 |
| 仓库 0:13（space 2） | A12 选角时发送；本服 SELECT_CHARACTER 不是本人维护，尚未在选角时调用 `cargo.sendAll(s)`（见报告） |
| 67 / 68 / 84 / 85~90 / 97~299 / 170 / 214~221 / 234 / 241 / 253~270 / 290 / 305 | 只有 A12 格式，**均未在 DNF_test.exe 实测** |
| 0:86 公告、0:81 摊位、0:82/0:83、0:220/0:231、0:233、0:191、0:208/0:209、0:219、0:283 | A12 通知，未实测 |

## 5. 测试

`src/test/java/com/dnfcn/server/it/ItemFlowIT.java`（端口 27001/27101、数据库 dnf_test_items）：
登录 → 建两个角色 → 甲进游戏：GM 发金币（0:13 金币行）、买上衣 / 药剂 / 3 级武器、非本店物品 {0,1}、卖药剂、穿戴 / 卸下（1:19 + 0:2 mode 0 + 0:2 mode 1 穿戴列表变化）、等级不足穿戴失败、
背包内移动 + 整理、丢弃（含超量失败）、强化 +0 必成、GM 必成、多次尝试统计（+5 失败降级、+9 失败破碎给晶块）、修理（耐久 3→28）、分解、仓库存入、账号金库存入、点券购买（0:14 + 1:67 + 0:53，点券不足 {0,11}）、
万花筒、GM 邮件出现在邮箱并领取（重复领取失败）、甲→乙寄金币、物品锁（出售 / 强化被拒、解锁、再锁）→ 断线校验数据库 → 重新登录校验 0:13 / 0:270 / 0:2 →
乙进游戏：从账号金库取出甲存的晶块、收甲的邮件、背包满购买 {0,3}、背包满领取邮件 {0,4} 且邮件保留、过期时限物品整理时删除、金币上限截断 → 断线校验 → 删除测试账号。

运行：`cmd /c D:\projects\dnf-cn-server\mvn.cmd -o -q -B test -Ddnf.buildDir=D:\projects\dnf-cn-server\target-items -Dtest=ItemFlowIT`。
