# PVF 静态对象目录

JS 协议脚本通过全局 `pvf.<目录名>` 访问由 Script.pvf（以及服务端 `data/` 目录）构建的只读静态对象。
目录在 `PvfCatalogs.init()`（PVF 打开后、`/api/admin/pvf/reload` 后）注册，代码位于
`src/main/java/com/dnfcn/server/pvf/catalog/`，类型声明见 `src/main/resources/scripts/_typings/dnf-api.d.ts`
中的 `PvfCatalogMap`。

| 目录 | 类 | 主要来源 |
| --- | --- | --- |
| `pvf.items` | ItemCatalog | equipment/equipment.lst、stackable/stackable.lst、equipment/pricetable.tbl、etc/upgrade.etc、etc/disjoint.etc |
| `pvf.jobs` | JobCatalog | character/character.lst → .chr、character/exptable.tbl、skill/*skill.lst → .skl |
| `pvf.quests` | QuestCatalog | quest/quest.lst → .qst、quest/quest.chn.str、quest/questparameter.etc、quest/questmappingtable.tbl |
| `pvf.dungeons` | DungeonCatalog | dungeon/dungeon.lst → .dgn、map/map.lst → .map、etc/serverparameter.etc |
| `pvf.monsters` | MonsterCatalog | monster/monster.lst → .mob、etc/itemdropinfo_monseter.etc、itemdropinfo_common.etc、worlddrop.etc、itemdropinfo_clearreward.etc |
| `pvf.towns` | TownCatalog | town/town.lst → .twn、town 区域的 .map、etc/serverparameter.etc |
| `pvf.rules` | RulesCatalog | data/*.ini、data/*.etc（dnf.paths.data），etc/experienceparameter.etc、etc/chn_server_limititemusageinfo.etc、etc/chn_schedule.etc |
| `pvf.npcs` | NpcCatalog | npc/npc.lst → .npc、itemshop/itemshop.lst → .shp |
| `pvf.etc` | EtcCatalog | dungeon.lst 中的 Tutorial/Tutorial.dgn、etc/serverparameter.etc |

## 通用约定

- **移植基准**：逻辑优先以已在 DNF_test.exe 上验证的 C# 服务端（`game-server/src/Logic`）为准，逐行/逐 token
  移植其解析方式（包括 C# 的缺省值与 TryParse 失败取 0 等细节）；C# 没有、A12（DNF60A12-Server）有的规则另行补充并在下文注明。
- **数据类**：全部是 `public final` 字段（JS 用 `item.name` 读取），列表为 Java `List`（JS 可用下标与数组方法），
  公开 API 不返回 Map。字符串引用 `<n::key>` 已解析为中文（GBK 字符串表）。
- **加载与性能**：`init()` 只创建目录对象（约 20ms）；重数据在首次访问时解析并缓存，物品与任务在 init 后由后台线程
  `pvf-catalog-warmup` 预热（实测真实 PVF：18600 个物品 + 1626 个任务约 0.8~1.2 秒，并行解析）。全部地图（1360 张）
  在第一次 `buildInstance` 时并行解析（约 0.2~0.3 秒）。
- **线程安全**：目录对象只读，可被多个业务线程并发访问；懒加载用双重检查锁。`DungeonInstance` 是可变对象，只应由创建它的会话线程使用。
- **随机数**：一律 `ThreadLocalRandom`。
- **整数**：Java `long`/`int` 在 JS 中都是 number。

## pvf.items — ItemCatalog / ItemDef

方法：`get(id)`、`exists(id)`（0 = 金币视为存在）、`size()`、`all()`、
`search(query, category, minLevel, maxLevel, rarity, offset, limit)`、`count(query, category, minLevel, maxLevel, rarity)`、
`randomEquipment(minLv, maxLv, rarity)`、`categories()`、`categoryName(key)`、`categoryInfos()`、`sellRatePermille()`、
`upgradeAvailable()`、`upgradeSteps()`、`disjointAvailable()`、`disjointCubeItem()`。

- `search` 规则同 C# `ItemService.SearchCatalog`：只检索有名称且名称不含“不使用”的物品；query 匹配名称（忽略大小写）或编号子串；
  在其基础上增加等级区间（按 `[minimum level]`）与稀有度过滤；参数为 null 或 -1 表示不限；limit 缺省 200、最大 1000。
- `randomEquipment` 同 C# `PickRandomEquipment`：池为 `equipment/character/` 下非时装、`[creation rate]` > 0 的装备，
  按稀有度分桶，从 rarity 向下回退；等级窗口无候选时放宽为 `[minLv-3, maxLv+2]`；按 creation rate 加权。

ItemDef 字段（单位为 PVF 原值）：

| 字段 | 含义 |
| --- | --- |
| id / name / explain / path | 编号、名称、说明（`[explain]`，可堆叠物品取 `[flavor text]`）、脚本路径 |
| kind | `equipment` / `stackable` |
| category | 见下表 |
| equipType / equipTypeCode | `[equipment type]` 原值（去反引号，如 `[coat]`）与其后数字 |
| stackableType / stackableTypeCode | `[stackable type]` 原值与其后数字 |
| wearSlot | 穿戴栏位（tab=3 槽位号），见下文 |
| invTab / slotStart / slotEnd | 背包页签与可放置槽位区间，与 C# `ItemMeta` 一致 |
| space / spaceSlotStart / spaceSlotEnd | A12 的物品空间（0 主背包、1 时装栏、7 宠物栏），仅参考 |
| isQuestItem | `[stackable type]` 含 `[quest]` |
| minLevel / rarity / grade | `[minimum level]`（缺省 1）、`[rarity]`（接受 0..10）、`[grade]` |
| durability | 最大耐久：装备缺省 30（C#），有 `[durability]` 时取之；可堆叠 0 |
| price / value | `[price]` 购买价、`[value]` 回收基础价（金币） |
| creationRate | `[creation rate]`；时装 / 宠物 / 称号恒为 0（C# 规则） |
| stackLimit | 可堆叠取 `[stack limit]`，缺省 1000000（A12）；装备 1 |
| usableJobs / usableJobMask | `[usable job]` 去括号（`all`、`swordman` …）；掩码 bit0 鬼剑士 … bit6 盗贼，all = 0x7F |
| attachType / itemGroup / weight / subType | `[attach type]`、`[item group name]`、`[weight]`（克）、`[sub type]` |
| iconImg / iconFrame | `[icon]` 的 IMG 路径与帧号（NPK 中为 `sprite/<小写路径>`） |
| impossibleDisjoint / otherCurrency | `[impossible contents]` 含 disjoint；`[cash]`/`[medal]`/`[finish point price]` 非 0 |

**槽位（与 C# ItemMeta 完全一致）**：装备 9~40；可堆叠物品按 `[stackable type]`：含 `[material expert job]` → 105~136（副职材料），
含 `[material]`/`[recipe]`/`[avatar jewel]` → 73~104（材料），含 `[quest]` → 137~168（任务），其余 41~72（消耗品）。
`invTab` 固定为 0（C# 把所有物品放主背包）。

**wearSlot**：普通装备按 A12 `ReadEquipmentRule` / C# 强化代码：武器 9、称号 10、上衣 11、头肩 12、下装 13、鞋 14、腰带 15、项链 16、
手镯 17、戒指 18；时装 0..8（帽、头发、脸、上衣、下装、鞋、胸、腰、皮肤，属于时装栏 space=1）；宠物 19、红/蓝/绿宠物装备 20..22；
非装备 -1。

**分类键**：weapon 武器、armor 防具（上衣/头肩/下装/鞋/腰带）、accessory 首饰（项链/手镯/戒指）、title 称号、avatar 时装、
creature 宠物（含宠物食品等宠物栏可堆叠物品）、artifact 宠物装备、equipOther 其它装备、consumable 消耗品、material 材料、
expertMaterial 副职业材料、recipe 设计图、quest 任务物品（含 `[quest receive]`）、legacy 礼盒/抽奖、cash 点券道具、card 附魔卡片、other 其它。

规则方法：

- `sellPrice()` / `sellPrice(curDurability, count)`：C# `ComputeSellValue`。单价 = commerceValue × 比例 / 1000，比例取
  `equipment/pricetable.tbl` `[비율]` 第一个值（本 PVF 为 200 = 20%，缺省 200）；装备再乘 当前耐久 / `[durability]`；上限 int.MaxValue。
  commerceValue = `[value]`，缺失时用 `[price]`。
- `repairCost(missing)` / `repairCostAt(curDurability, upgrade)`：C# `ComputeRepairCost`：
  `floor(repair × (grade+5) / 10) × 0.1 / 最大耐久 × 缺失耐久 × 强化修理倍率`，repair 取 `[repair price]`，缺省依次用 value、price；
  倍率来自 upgrade.etc `[repair cost rate by upgrade level]`。
- `canDestroy()` / `canDisjoint()`：C# `CanDestroyItem` / `CanDisjointItem`。
- `upgradeRule(curLevel)` → UpgradeQuote：C# `UpgradeRulesInfo.Quote`：费用 = round(round(`[cost]`[grade] × `[type]`[wearSlot-9]) × `[cost weights by rarity]`[rarity])；
  失败率（十万分率）、惩罚（1 保持 2 降级 3 破坏）、降级数、材料与数量取 `[table]` 第 6~10 列；`failureResult` 按 `[destroy level by rarity]`
  升级为 3（A12 FailureResult）；`levelAfterFailure` 同 C# 处理。`upgradeDestructionBonus(level)` 为 A12 `DestructionBonus`。
- `rollDisjoint(alwaysJackpot)`：C# `RollDisjoint`，晶块数 = ((value×11/10) × 比例/1000 × 1000 / `[cube creation const]` 除数) × 稀有度系数 / 1000，
  额外产物从 `[additional result]` 稀有度池随机，数量 = grade / (大奖 ? 大奖除数 : 普通除数)，大奖概率 `[additional result const]` 第 3 项 %。
  `alwaysJackpot` 对应 `pvf.rules.disjointAlwaysJackpot`。

## pvf.jobs — JobCatalog

- `get(job)` → JobDef（job、tag、name = 第一个转职名、path、growTypeNames、skillListPath）；`all()`。职业取自 `character/character.lst`
  （本 PVF 0..5，5 = 女神枪手 ATGunner）。
- `stats(job, growType, level)` → JobStats：同 C# `BuildPvfStatBlob`：`[initial value]` 切片（到第一个 `[growtype `）的初值 +
  (level-1) × `[growtype growType+1]` 切片（到下一个 `[growtype `）的成长值；抗性、移速、攻速、施放速度、跳跃力、体重只取初值。
  字段：hpMax、mpMax、strength（`[physical attack]`）、vitality（`[physical defense]`）、intelligence（`[magical attack]`）、
  spirit（`[magical defense]`）、四种属性抗性、inventoryLimit（克）、hpRegen、mpRegen、moveSpeed、attackSpeed、castSpeed、
  hitRecovery、jumpPower、weight（克）、jumpSpeed；`*10` 字段为属性块写入值（PVF × 10，C# float 运算后截断）。
  `statBlob(stamina[, bonusStr, bonusVit, bonusInt, bonusSpr])` 直接生成 87 字节属性块（布局同 C#，偏移见 JobStats 注释）。
- 经验：`expThresholds()`（exptable.tbl 原值，第 i 项 = 升到 i+2 级所需累计经验）、`expTable()`（下标 = 等级，[0]=[1]=0）、
  `expForLevel(level)`、`levelForExp(exp)`（A12 ExperienceLevel，上限 60）、`normalizeLevel(level, exp)`（C# NormalizeLevel）、
  `maxLevel()` = 60、`cappedExpGain(level, cur, req)`（A12）。
- 技能：`skills(job)`、`skillsFor(job, growType)`、`skill(job, id)` → SkillDef；`initialSkills(job)`；
  `defaultSkills(job, growType)`、`growTypeSkills(job, growType)` → SkillLevel{skillId, level, slot}；
  `assignLearnSlot(job, skillId, occupied)`、`assignGrantSlot(job, skillId, occupied)`、`paletteSlot(skillClass, occupied)`。

SkillDef：id、job、name、path、type、isActive、skillClass（0..4）、requiredLevel、levelStep、maxLevel、hasGrowTypeMaxLevel、
growTypeMaxLevels（5 项，缺省 1）、growTypeFitness（5 项）、purchaseCost、consumeSp（C# 回退值，缺省 20）、preRequired、iconImg、iconFrame。
方法与 C# `HandleLearnSkillEnhanced` 一致：

- `maxLevelFor(g)`：有 `[growtype maximum level]`（且在最后一个 `[maximum level]` 之后，C# 逐行覆盖语义）时取第 g 项（缺项 0），否则 `[maximum level]`；
  再与 SkillRules 的转职最大等级（>0 时）取小。0 表示该转职不能学（问题 7 的分支技能限制）。
- `spCost(g)` = purchaseCost × (100 - fitness[g]) / 100，无 purchaseCost 时用 consumeSp。
- `requiredLevelAt(cur)` = requiredLevel + cur × max(1, levelStep)；`canLearn(g, charLv, cur, sp)`；`missingPreRequired(learned)`、`preRequiredMet(ids, levels)`。

默认技能（问题 6）：`[initial value]` 的 `[skill]` 中等级 > 0、非 169、主动、该转职最大等级 > 0、需求等级 ≤ 1 的技能以 1 级加入，
最后保证有后跳 169。slot：列表前 6 个且非 169 时为下标，169 恒为 255（不占快捷栏，见问题 7 修复）。
真实 PVF 结果：鬼剑士 `5, 46, 169`。

槽位分配：`assignLearnSlot` = 学技能（主动、非 169、编号 < 200 → 0..5 空闲槽，再按 `[skill class]` 找调色板 `[6+cls×42, 48+cls×42)`，cls=4 到 204）；
`assignGrantSlot` = 转职任务发技能（0..11 空闲槽）。其它情况 255。

## pvf.quests — QuestCatalog / QuestDef

QuestDef 覆盖 C# `QuestInfo` 全部字段：name、isUnused、exposedByNpc、firstExposedByNpc、isEvent、requiredCreatureKind、requiredPvpRank、
grade、questType、subType、rewardType、difficulty、ignoreQuestLevelForExp、npcIndex、completeNpcIndex（缺省同 npcIndex）、minLevel、maxLevel、
job、growType、targetCharacters、exceptionalGrowTypes、goldMultiple、intData、preRequiredQuests、preRequiredQuestGroups、collisionQuests、
dependGiveItems、rewardItems、rewardRawInts、selectRewardItems、monsterRewardItems（7 元组）、clearRewardItems（6 元组）；
方法 `isRepeatable()`、`isGrowTypeReward()`、`rewardGrowType()`。

- 解析逐行移植 C# `ParseQuest`（块标签、`[name]` / `[type]` 下一行取值、TryParse 失败取 0 等）。名称：C# 只在 quest.chn.str 中按键查找并据此判断废弃
  （含“不使用”/“(后续确认)”）；本实现在找不到时额外用引用的真实字符串表补全显示名，但不改变 isUnused 判断。
- `available(job, growType, level, cleared, active)`：与 C# `GetAvailableQuestIds` 完全一致——排除废弃、`[exposed by npc]`/`[first exposed by npc]` 为 0、
  要求宠物或 PVP 段位、已接/已完成、等级不符、职业不符（`matchesJob`：先排除 `[exceptional grow type]`，有 `[target character]` 时任一条匹配即可，否则比较 `[job]`/`[grow type]`）、
  前置未满足（多个 `[pre required quest]` 块 = 分支，任一组全部完成即可）、`[collision quest]` 已接或已完成；不按 `[event]` 过滤（C# 已移除）。
- `expReward(q, lv)` / `goldReward(q, lv[, explicitGold])`：C# `ComputeQuestExp` / `ComputeQuestGold`（questparameter.etc 难度权重、green/grey 等级惩罚、
  经验/金币表；金币公式对应客户端 sub_55CE90）。
- trigger：`packTrigger`、`unpackTrigger`、`initialTrigger`（C# ComputeInitialTrigger）、`applyProgressFlag`（C# ApplyProgressFlag）、`triggerDone`。
- 完成位图：`mapping(qid)`、`mappingCount()`（本 PVF 2113 条）、`mappedQuests()`、`clearedBuckets(cleared)` → QuestBucket{index, mask(64 字节)}，
  分组基址 {0, 512, 1024, 1536, 2048, 2560, 3072, 20480, 3584, 4096}（C# BuildClearedQuestBuckets）。
- 另有 `search(query, offset, limit)`、`count(query)`、`availableIds(...)`。

## pvf.dungeons — DungeonCatalog

- `get(id)` → DungeonDef（C# ParseDungeon 逐行）：minLevel、basisLevel、expIncreasingPoint、gridWidth/Height、cellGateMasks（`[greed]`，行优先，
  每行字符数 ≥ 2×宽时隔字取值；bit0 右 bit1 上 bit2 左 bit3 下）、startPositions、bossPositions、hasBossRoom（`[boss map]` 有负坐标为 false；
  副本 10000 强制 1×1 无 Boss）；`gateMask(x, y)`。
  补充 A12 `ReadDungeonEntryRequirement` 字段：requiredItem/Count/Consume、eventRequiredItem/Count、necessaryParty、dimensionGroup、dailyEntryLimit、
  dungeonType、isTower、isAltar、isAncient、isEvent、isHell、usesFatigue、usesCof、weaknessExempt。
- `map(id)` → MapDef（C# ParseMap）：dungeonIds、isBossMap、isStartCandidate（文件名 s 开头）、isQuestOrSpecialMap（≥60000、hell_、q数字结尾）、
  capableGateMask、monsters（spawnIndex 为 `[monster]` 行序号，minDifficulty、坐标、role）、npcs，以及补充的 passiveObjects（`[passive object]`）。
- `buildInstance(dungeonId, difficulty)` → DungeonInstance：同 C# BuildDungeonInstance / PickBestMap / CreateRoomInstance。实例字段 dungeonId、difficulty、
  basisLevel、expIncreasingPoint、网格、startX/Y、bossX/Y（无则 255）、hasBossRoom、rooms；可变字段 cleared、startTimeMs、killCount、totalScore、currentX/Y；
  方法 room(x,y)、startRoom()、bossRoom()、currentRoom()、findMonster(objId)、roomKey、clearedRoomCount、elapsedSeconds。
  Room：x、y、mapId、gateMask、isStartRoom、isBossRoom、aliveMonsters（可增删）、killedMonsters、destroyedObjects、visited、cleared；
  monster(objId)、killMonster(objId)（清空时自动 cleared=true）、addMonster(...)、isCleared()、aliveCount()、bossAlive()、destroyObject/isObjectDestroyed（问题 10 可破坏物持久化）、hasGate(dir)。
  Monster：objId（每房间从 100 起）、spawnIndex、monsterId、level（`pvf.monsters.level(id, basis+难度)`，截断 1..99）、role（可改）、x、y。
- 经验：`monsterExp(mobLv, role, diff, expMult, charLv)`、`clearExp(basisLv, diff, expMult, rankGrade)` → {base, rank, total}（C# 公式，
  serverparameter.etc 的 `[monster exp bonusrate]`、`[clear exp bonusrate]`、`[dungeon difficulty exp bonusrate]`、`[clear rank exp bonusrate]`）；
  `difficultyExpRates()`、`rankExpRates()`、`partyExpRates()`。
- DungeonRules：`rankBonusIndexFromGrade`、`unlockedDifficulty`（难度解锁）、`passiveObjectTemplate(reader.raw())`（可破坏物判定，返回模板编号或 -1）。
- 其它：`all()`、`ids()`、`idByPath()`、`allMaps()`、`mapPool(dungeonId)`。

## pvf.monsters — MonsterCatalog

- `get(id)` → MonsterDef：name、path、exists、minLevel/maxLevel（`[level]`）、items（`[item]` 万分率）、championItems（`[common champion drop item]`）、
  categories、isNamed（A12）。不在列表中的怪物返回等级 1 的占位（C# 行为）。
- `level(id, fallback)`：C# GetMonsterLevel。`roleOfKind(kind)`：A12 MonsterRole。
- `rollDrops(monsterId, level, role, difficulty)` → DropRoll[]{itemId(0=金币), count, durability, rarity}：C# RollMonsterDrops（金币、专属掉落 × 难度 × 角色倍率、
  精英掉落、worlddrop 消耗品、随机装备；Boss 金币两堆、金币概率 ≥ 85%、装备概率 ≥ 45%；难度倍率 {1, 1.2, 1.4, 1.6}，角色倍率 {1, 2, 3, 4}）。
- `goldCardCost(dungeonLevel)`、`rollClearCard(dungeonLevel, difficulty, isGold)`：C# GetGoldCardCost / RollClearRewardCardItem。
- `equipLevelWindow(level)`、`rollWorldDrop(level)`。

## pvf.towns — TownCatalog

- `get(village)` → TownDef{village, name, path, gateAreaId, gateX, gateY, dungeonMustBeCleared, areas[], area(id)}；TownArea{areaId, mapPath, areaType,
  gateSpawnX/Y, hasDungeonReturnPos, dungeonReturnX/Y, typeData}（C# ParseTwnFile + ComputeDungeonReturnFromMap）。
- `normalizeVillage(v)`：7/8 → 2，存在则原样，否则 1。`gateArea(v)` → {area, x, y}（缺省 1, 474, 234）。
- `safeReturn(v, area, fallbackX, fallbackY)` → {x, y}；`staminaRecoveryCosts()`、`staminaRecoveryCost(level, stamina)`（table[lv-1] × (100 - 体力) / 90）。

## pvf.rules — RulesCatalog

数据目录取 `dnf.paths.data`（PvfCatalogs 构造参数传入）。字段（`reload()` 后刷新）：disjointAlwaysJackpot（disjoint.ini）、ticketCheckAncient / ticketCheckHell
（dungeon_tickets.ini）、maxFatigue = 156、staminaRecoverIntervalSec = 60、staminaRecoverGain = 10、server.ini 的 clientIp / entrancePort / natPrimaryPort /
natSecondaryPort / relayTcpPort / relayUdpPort、seria_decoration.ini 两个万分率、village_siege.ini 四项。

方法：`spTable()`、`spForLevel(level)`、`skillPointsAtExp(exp)`、`spGainForExpDelta(old, new)`（sp_table.etc 平滑曲线：第 i 段经验均匀分配 sp[i+2]，
同 C# SpAndExpRules / A12 skill_points.h；文件缺失或不足 3 项时用内置曲线）、`expPenalty(charLv, mobLv)`、`cofWirePercent`、`applyCofPenalty`、
`applyMonsterKillExp`、`rankBonusRates()`、`staminaRecover(cur, lastTs, now[, interval, gain])` → {stamina, ts}（C# StaminaAndFatigue）、`quickRecoverCost`、
`unixNow()`、`gameDayAt(ts)` / `currentGameDay()`（06:00 UTC+8 重置）、`dailyItems()`（A12：PVF `[refill item]` + data/daily_items.etc `[refill]` 物品/最低等级/目标数量）、
`openSchedules()`（data/open_schedules.etc `[always open]`，type 0 副本 1 任务）、`isAlwaysOpenDungeon(id)`、`pvpChannels()`（data/pvp_channels.etc）、`dataDir()`、`reload()`。

## pvf.npcs — NpcCatalog

`get(id)` → NpcDef{id, name, fieldName, path, roles, shopId}（`[role]` `` `[item shop]` N ``）；`shop(id)` → ShopDef{id, path, npcId, type, items, groups, message}
（`[sell item]`，-1 为分组分隔）；`all()`、`allShops()`、`shopOfNpc(npcId)`、`npcSells(npcId, itemId)`。

## pvf.etc — EtcCatalog

`tutorialDungeonId()`（dungeon.lst 中 Tutorial/Tutorial.dgn，找不到为 C# 的 10000）、`tutorialRewards()`（`[escalade tutorial reward]`）、
`expParameters()`（A12 ExperienceParameters：clear、monster、party、difficulty、rank、monsterKind、COF 四项）。

## 管理接口（PvfCatalogController，需 GM 权限）

- `GET /api/admin/pvf/items?q=&category=&minLevel=&maxLevel=&rarity=&page=1&size=30` → `{total, page, size, items:[{id,name,category,equipType,minLevel,rarity,wearSlot,durability,stackLimit,iconImg,iconFrame,iconUrl}]}`
- `GET /api/admin/pvf/items/{id}` → 详情（含 explain、usableJobs、槽位、价格、sellPrice 等）
- `GET /api/admin/pvf/item-categories` → `[{key, name, count}]`
- `GET /api/admin/pvf/icon?img=&frame=` → PNG（`Cache-Control: max-age=30 天, private, immutable`），无法解码 404。
  NPK 解码在 `pvf/npk/NpkIconService`：首次请求扫描 ImagePacks2 全部 NPK 建 img 索引（709 个文件 / 24175 个 img，约 0.1~0.2 秒），
  支持 IMG 版本 1（本客户端物品图标所用，帧头与数据交替）、版本 2（集中索引表）与版本 4（调色板），ARGB1555/ARGB4444/ARGB8888、zlib、引用帧；
  结果做 3000 项 LRU 缓存。
- `GET /api/admin/pvf/quests?q=&page=&size=`、`GET /api/admin/pvf/dungeons`、`GET /api/admin/pvf/jobs`（含技能列表与默认技能）。

## 与 C# / A12 的已知差异

1. **upgrade.etc `[table]`**：C# 与 A12 都按每行 15 列解析，但本 PVF 每行 10 列，按 15 列会错位（C# 第二级起数据错误，A12 直接判无效）。
   本实现按行解析，取第 6~10 列；15 列格式同样适用。
2. **wearSlot**：需求描述里写的“0..8”实际是时装栏位；普通装备的穿戴槽位按 C# 强化代码与 A12 为 9..18（与 C# 文档中“14 = 鞋”一致）。
3. **时装/宠物的背包位置**：C# 把所有装备放主背包 9~40（slotStart/slotEnd 保持一致）；A12 的时装栏/宠物栏信息放在 space* 字段，供以后实现时装栏使用。
4. **任务名称**：C# 只查 quest.chn.str，找不到时名称为空；本实现补全显示名（isUnused 判断不变）。
5. **职业**：C# 只支持 0..4 并把未知职业当鬼剑士；本实现读取 character.lst（含 5 女神枪手），skill 列表按职业标签推导。
6. **常开日程**：A12 要求 data/open_schedules.etc 中的编号存在于 PVF etc/chn_schedule.etc，否则整体放弃；本 PVF 没有该文件，
   因此只用 `knownInPvf` 标注而不剔除。
7. **教程**：C# 硬编码副本 10000 / 地图 61000；`buildInstance(10000)` 保持该行为，`pvf.etc.tutorialDungeonId()` 提供 A12 的按路径查找结果。
8. **未移植**：A12 的深渊（hell）入场与掉落、无限祭坛、死亡之塔、副职业、拍卖分类、NPC 好感度、时装合成等系统未做成目录
   （DungeonDef 只提供相关标志位与门票字段）。C# `BuildPvfStatBlob` 中的 GM 附加四维来自数据库，由脚本通过 `statBlob` 参数传入。
