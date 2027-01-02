# A12 怪物 / 副本逆向：怪物 AI、移动与攻击判定、房间门、Boss、掉落、翻牌与评分

> 范围：DNF 2011 国服 A12 `DNF.exe`（53,784,576 字节，MD5 `1282906EC35AB73BFAF7BADCB999AFB5`，image base `0x400000`）+ `game-files/ch12/Script.pvf`（version `86826`，205,111 条目，158,170,460 字节）+ 服务端 `src/main/resources/scripts-ch12`（423 个协议/库/事件脚本）+ Web 客户端 `web-client/src`（只读比对，**未修改任何 web-client 源码**）。
> 只读分析；「实证」标注位置/行号/VA，推断项单独标注。配套导出均在 `analysis/ida/`（见 §11）。

---

## 0. 结论速览

| 主题 | 结论（证据见各节） |
|---|---|
| 谁决定怪物 AI | **客户端**（PVF `.ai` 条件树 + `DNF.exe` 的 `CNRDAIThink`/`CNAIMonster`）。服务端不跑 AI、不维护怪物位置/朝向，只维护「房间存活怪列表」并按客户端 42 上报结算。 |
| 怪物 AI 驱动数据 | `.mob [ai pattern]` 按难度（normal/expert/master/king/hero）给 4 个 `.ai`：`Event.ai`、`DestinationSelect.ai`、`Action.ai`、`MoveMethod.ai`。PVF 共 3,740 个 `.ai`，1,134 个 `.mob`。 |
| AI 参数 | `[sight]`/`[vision]` 视野、`[warlike]` 好战度、`[targeting nearest]` 等目标偏好、`[think term]` 思考周期（ms，中位 500）、`[destination change term]` 目的地重选周期（ms，中位 500）、`[keep distance with target]`、`[intelligence]` 三参数、`[attack delay]`（ms）、`[cooltime]`（每段攻击冷却）。 |
| 移动速度 | 玩家侧实证：行走 X 143 / 斜 X 119 / Y 114 / 斜 Y 95 px/s，奔跑 286/238/136/114 px/s，重力 -1500 px/s²，速度率 `moveSpeed/1000`（`KEY_FUNCTIONS.md`、`docs/reverse/motion-physics.md`）。怪物 `.mob` 的 `[move speed]` 注释单位 px/sec（如 800=800、goblin 300），1,135 个值范围 0..2000；与玩家换算式是否同一条 `moveSpeed/1000` 属**不确定项**（§5、§10）。 |
| 攻击判定 | 客户端读取 `.atk`（`[attack type]`、`[damage reaction]`、`[push aside]`、`[lift up]`、`[hit info]`、`[attack direction]`、`[weapon damage apply]` 等），配合 `.act`/`.ani` 攻击帧生效（`CAttackInfo::loadAtk` @ 0xA5CA30）。Web 端目前只用 `PvfAtkDef` 解析了 6 个字段且**未用于怪物**，怪物攻击用硬编码距离 62/160、命中盒 72/180×34。 |
| 房间 / 门 | 客户端清房后本地开门，玩家走到门触发区 → 发 `1:48 MOVE_MAP(x,y)`；服务端 `adjacent()` 仅校验「相邻 + 任一侧有朝向对方的门」（bit0 右/bit1 上/bit2 左/bit3 下），合法回 `1:48 {1}` + `0:29` 房间包，非法回 `1:48 {0,19}`。A12 **不再发 0:225**（0:225 是祭坛 START_MAP）。 |
| Boss | 服务端决定：`.map [monster]` 行带 `` `[boss]` `` → role=3；`.dgn [boss map]` 定 Boss 房；非 Boss 房的 `[boss]` 降为精英 role=1；Boss 房无 boss 标记时 `monsterId` 最大者升为 Boss；空 Boss 房注入怪物 #2。客户端只显示。Boss 房清空（或全清）→ 服务端发 `0:31` 请求评分。 |
| 掉落 | **全部服务端**（`lib/drops.js rollForKill`、`drops.rollRoomObjectDrops`）：金币、`.mob [item]`、精英 `[common champion drop item]`、`[independent drop]`、`worlddrop.etc`、随机装备（1,000,000 稀有度分位）、任务道具直入背包、可破坏物预生成。客户端只渲染 `0:38` 掉落与发 `1:46` 拾取。 |
| 翻牌 | **服务端**在 `0:35` 已 roll 出免费卡/黄金卡物品（`rollClearCardA12`）；免费卡立即入包并发金币 `80+40×基准等级`；黄金卡费用 `[gold card cost table]`、选卡时扣费并发金币 `100+50×基准等级`；客户端只发 `1:73/1:74` 并显示。3950ms 自动翻免费卡、60s 自动回城由服务端定时器驱动。 |
| 评分 | **服务端**发 `0:31` 请求评分 → **客户端**发 `1:49`（A12 取 `body[0]` 作为 0..100 原始分）→ **服务端**用 `etc/ranksysteminfo.etc`（`[rank grade]` 99/97/95/81/76/71/66/61，时间节省加成表全 0）计算 `0:34`（7 字节：rankByte+clearMs+timeBonus+rawScore）与 `0:35` 结算。难度解锁/通关记录由服务端持久化。 |
| ⚠️ Web 端关键不一致 | ① `sendPlayResult` 发 28 字节旧格式且首字节恒为 0 → 服务端 `lastA12Score=0`、评级恒最低，见 §8.5；② 服务端重访房 `0:29` 仅 8 字节，Web `a12Client` 按 12+14N 解析；③ Web 未处理 `0:34`（无 case 34）；④ Web 怪物 AI/HP/伤害/速度全是硬编码，不读 `.ai`/`.atk`/`[ability category]`；⑤ Web 用 `role>=4` 判 Boss，而 0:29 协议 role 是 0..3（3=Boss），APC kind 才是 5..8。 |

---

## 1. 数据来源与复现

| 来源 | 位置 | 说明 |
|---|---|---|
| 客户端 EXE | `analysis/ida/DNF.exe` | 53,784,576 字节；IDA 数据库 `DNF.exe.i64`（683,173,903 字节，未入库） |
| 已有 IDA 导出 | `analysis/ida/dnf_dump.json`、`KEY_FUNCTIONS.md`、`key_pseudocode_summary.json`、`*.c` | 见 `KEY_FUNCTIONS.md` §3 的移动/受击/反弹常量 |
| 本次新增导出 | `analysis/ida/_ai_probe/*.c`、`_ai_probe/ai_probe_summary.json` | `CNAIMonster` 41 个 + `CNRDAIThink` 11 个虚函数 + 3 个 `char_move` 对照，共 57 个 Hex-Rays 伪代码 |
| 本次新增脚本 | `analysis/ida/rtti_probe.py`、`pvf_mob_probe.py`、`pvf_mob_stats.py`、`pvf_dgn_map_probe.py`、`xref_u16_probe.py`、`resolve_ai_strings.py`、`ai_probe_ida.py` | 只读 PE/PVF 探查与无头 IDA 反编译 |
| 本次新增数据 | `analysis/ida/monster_ai_params.json`（27 KB）、`analysis/ida/dungeon_map_params.json`（9.8 KB） | `.mob`/`.ai`/`.atk` 字段统计与 `.dgn`/`.map` 样本 |
| 服务端脚本 | `src/main/resources/scripts-ch12/lib/{dungeon,combat,drops,settlement,tower,altar}.js`、`channel/1_*.js` | 本文引用行号均为 ch12 脚本 |
| 服务端 Java 目录 | `src/main/java/com/dnfcn/server/pvf/catalog/{MonsterCatalog,DungeonCatalog,DungeonInstance,MonsterDef,MapDef,DungeonDef}.java` | 逐行移植 C# / A12 规则的目录类 |
| Web 客户端 | `web-client/src/{dungeonEngine,pvfCatalog,a12Client,main}.ts` | 只读比对，**未修改** |

复现命令（Windows PowerShell，UTF-8 输出）：

```powershell
$env:PYTHONIOENCODING='utf-8'
$py = 'C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe'
& $py analysis\ida\pvf_mob_stats.py        # → analysis/ida/monster_ai_params.json
& $py analysis\ida\pvf_dgn_map_probe.py    # → analysis/ida/dungeon_map_params.json
& $py analysis\ida\rtti_probe.py analysis\ida\DNF.exe CNAIMonster IRDMonster CNRDAIThink iAIThink
# 无头 IDA（临时副本，避免与队友的 analysis/ida/DNF.exe.i64 会话争锁）：
#   Copy-Item analysis\ida\DNF.exe* $env:TEMP\dnf_ai_probe\
#   & 'D:\application\IDA Professional 9.5\ida.exe' -A -L<log> -S<绝对路径>\ai_probe_ida.py <副本>\DNF.exe.i64
```

---

## 2. 权威边界：谁决定什么

| 事项 | 决定方 | 证据 |
|---|---|---|
| 怪物索敌 / 目标选择 / 动作选择 / 移动方式 | **客户端**（PVF `.ai` + `CNRDAIThink` + `CNAIMonster`） | RTTI → vtable（§4.2）；`.ai` 语料；服务端不解析 `.ai`、不存怪物坐标 |
| 怪物移动、攻击动画、命中判定、玩家掉血、玩家死亡上报 `1:43` | **客户端**（`.atk`/`.act`/`.ani`） | 服务端 `combat.dieCharacter` 只处理 43（`combat.js:187-201`）；服务端无怪物攻击模拟 |
| 怪物受击/硬直/击退/浮空/倒地 | **客户端** | `sub_5062F0` 等（`KEY_FUNCTIONS.md`、`t1` 的 `motion-physics.md`） |
| 击杀确认 | 客户端发 `1:42`，服务端 ack `1:42 {1}` 并做掉落/经验/清房判断 | `combat.js:21-117` |
| 掉落内容（金币/物品/装备/任务道具） | **服务端** | `drops.js:929-1016`、`MonsterCatalog.java:253-297` |
| 可破坏物掉落 | **服务端**（首次进房预生成并绑定进 `0:29`） | `drops.js:850-917`、`dungeon.js:1419,1659` |
| 谁是 Boss（role=3）、精英晋升（role=1） | **服务端**（`.map [boss]`、`.dgn [boss map]`、`[champion]`、`applyDungeonChampions`） | `DungeonCatalog.java:343-353,507-536`；`dungeon.js:1041-1065,1160-1196` |
| Boss 清屏（清掉 Boss 房剩余小怪） | **服务端** | `combat.js:108-115` |
| 清房/开门 | 客户端本地（最后一只怪 `0:38` 后本地开门）；服务端不发 `0:225` | `combat.js:150-152`；`dungeon.js:153-154,1666-1670` |
| 换房合法性 | **服务端** `adjacent()`（相邻+门位） | `dungeon.js:1601-1612,1623-1675` |
| 请求评分 `0:31` | **服务端**（Boss 房清空，或没有 Boss 房时全清） | `combat.js:125-153` |
| 评分原始分 | **客户端** `1:49`（A12 取 `body[0]` 0..100） | `settlement.js:151-181` |
| 评级 / 时间加成 / `0:34` / `0:35` / 经验 / 难度解锁 | **服务端**（`etc/ranksysteminfo.etc`、`etc/serverparameter.etc`） | `settlement.js:29-120,191-291`；`dungeon.js:1691-1708` |
| 翻牌物品与金币、自动翻牌、自动回城 | **服务端** | `settlement.js:191-291,334-419`；`drops.js:633-657` |
| 副本网格/地图池/怪物等级/位置 | **服务端**（`.dgn [maze info]`、`.map [monster]`） | `DungeonCatalog.java:112-218,313-400,410-536`；`dungeon.js:923-1158` |

结论：**客户端是怪物行为与判定的唯一模拟者；服务端只做数据驱动的实例生成、结算与持久化**。因此 Web 端要「与 PC 行为一致」，需要复刻的是客户端侧（`.ai`/`.mob`/`.atk` 驱动的怪物行为），而不是服务端逻辑（服务端是同一套脚本，Web 只要协议对齐即可）。

---

## 3. 参数表

### 3.1 `.mob` 怪物脚本（1,134 个文件；`monster/monster.lst` 列表）

字段统计来自 `monster_ai_params.json`（`numeric_fields`：仅取每行第一个数，min/max/top12）。

| 标签 | 出现次数 | 取值（样本数/范围） | 语义（PVF 注释/证据） |
|---|---:|---|---|
| `[level]` | 1,134 | 1..80；top1=1(182)、30(148)、60(193) | min max 等级区间 |
| `[move speed]` | 1,135 | 0..2000；800(182)、1000(161)、700(156)、600(104)、900(73)、500(71)、0(71)、400(59) | 注释「단위 : px/sec」（单位 px/sec） |
| `[attack speed]` | 1,135 | 1000(254)、500(164)、800(142)、700(122)、600(112)、400(67) | 注释 1000=100%（动画整体速度） |
| `[cast speed]` | 888 | 1000(329)、700(192)、500(112)、910(75)、800(46) | 同上（怪物基本无意义，注释：除 보로딘 外） |
| `[hit recovery]` | 1,132 | 1000(291)、800(212)、500(108)、900(73)、700(70)、1200(64) | 注释「2초에서 해당 수치만큼 빼줌」；受击硬直（§4.5） |
| `[weight]` | 1,134 | 60000(139)、45000(115)、40000(78)、100000(76) | 注释 단위 10g；击退/重量（§4.5） |
| `[sight]` | 539 | -1..10000；500(131)、300(101)、400(86)、350(51)、600(50)、450(27)、1000(25)、2000(12) | 旧式视野半径 |
| `[vision]` | 594 | 10..10000；1000(235)、400(53)、800(48)、500(47)、600(45)、300(19)、2000(19)、10(18) | 新式视野半径（与 `[sight]` 并存的另一代 AI 字段集） |
| `[warlike]` | 893 | -50..1000；80(256)、100(247)、90(104)、50(75)、70(55)、30(49)、60(37)、0(18) | 好战度（主动攻击倾向） |
| `[targeting nearest]` | 269 | 全部 1 | 目标偏好：最近目标 |
| `[attack delay]` | 517 | 300..7000 ms；1500(153)、2000(147)、1000(62)、500(29)、2500(29)、3000(19)、1200(14) | 攻击间隔（旧式） |
| `[think term]` | 648 | 10..3000 ms；500(458)、200(101)、300(30)、1000(18)、800(8)、250(7) | 注释：ms 단위로 타겟설정, 공격방식, 이동방식 을 결정하는 생각을 한다 |
| `[destination change term]` | 647 | 100..10^9 ms；500(394)、1000(112)、300(54)、400(24)、800(18)、200(11) | 注释：ms 단위로 이동할 위치를 결정（短了会抖） |
| `[keep distance with target]` | 602 | 0..1000；300(133)、250(120)、200(82)、100(70)、1000(21)、20(18)、50(16) | 与目标保持距离（px） |
| `[intelligence]` | 289 | 三参数：`80 80 500` | 注释：공격에 관한 확률, 이동에 관련된 확률, 이동에 관한 확률 계산할 시간（攻击概率 / 移动概率 / 计算周期 ms） |
| `[targeting bonus]` | 133 | — | 目标偏好加权（推断） |
| `[targeting time term]` | 123 | — | 目标重评周期（推断） |
| `[targeting high level]` 80 / `[targeting low hp]` 73 / `[targeting low level]` 64 / `[targeting downed]` 7 / `[targeting high hp]` 7 / `[targeting low physical defense]` 7 / `[targeting attacker]` 11 / `[targeting from direction]` 4 | | | 目标偏好（高等级 / 低血量 / 低等级 / 倒地 / 高血量 / 低物防 / 攻击者 / 来源方向） |
| `[no change target]` 6 / `[out of targetting]` 9 / `[change direction by target]` 35 / `[is direction to move]` 34 / `[diving sight]` 3 / `[back vision]` 6 / `[fix direction]` 2 | | | 目标保持、脱离索敌、按目标改朝向等（推断语义） |
| `[keep range distance with target]` | 213 | — | 保持「射程」距离（远程怪） |
| `[attack info]` | 1,117（对 1,117） | 每行 `` `路径.atk` `` 列表 | 对应 `[attack action]`/`[attack motion]` 的攻击段 |
| `[attack kind]` | 466 | 多行数值矩阵（goblin 示例：`15 1 1 1 0 0 0 0 0 0 0 0` / `100 0 0 0 50 0 50 0 50 0 50 0`） | 语义未确认（§10） |
| `[cooltime]` | 664 | 每行一个 ms 值（foreman 示例 3500 / 1000） | 与 `[attack info]` 一一对应的攻击冷却（推断） |
| `[ai pattern]` | 654 | 5 个难度块 × 4 个 `.ai` 路径 | 见 §4.1 |
| `[attack action]` 493 / `[attack motion]` 466 | | `.act` / `.ani` 路径列表 | 攻击动作与动画 |
| `[ability category]` | 1,134 | 例如 `[HP MAX] * 70`、`[EQUIPMENT_PHYSICAL_ATTACK] * 90`（goblin）；foreman `[HP MAX] * 800` 等 | 怪物属性倍率/加成；`[ability table]` 684 个指定能力表索引 |
| `[category]` | 1,176 | `[human]`/`[goblin]`/`[melee combat]`/`[close-passive]` 等 | 种族/护甲/标签 |
| `[stuckbonus on damage]` | 946 | 4 个数（goblin `0 0 0 0`） | 受击打背/追加（语义未确认） |
| `[item]` 690 / `[common champion drop item]` 787 / `[super champion drop item]` 22 | | `itemId prob`（万分数） | 掉落表（§7） |
| `[independent drop]` | 316 | A12 为 14 个数字：`itemId p1..p5 N1..N4 maxSucc listFlag ...`（goblin：`3015 10000×5 1×4 1 1 19 0`） | 独立掉落（§7.3） |
| `[death tower item]` | 38 | `itemId weight` | 死亡之塔掉落 |
| `[width]` 533、`[floating height]` 681（0..180）、`[jump power]` 70、`[jump speed]` 57 | | | 碰撞宽/浮空高度/跳跃 |
| `[stun resistance]` 389 / `[freeze resistance]` 464 / `[hold resistance]` 384 / `[poison resistance]` 382 / `[curse resistance]` 444 / `[blind resistance]` 391 … | | | 异常抗性 |
| `[superarmor on attack]` 19 / `[stuck resistance]` 29 / `[is grabable]` 5 / `[reflection object]` 4 | | | 霸体/抓取/反射等（推断） |
| `[level of difficulty]` 101 / `[pvp]` 8 / `[hell monster]` 8 / `[ex]` 101 | | | 难度/深渊/PVP 变体 |

样本（`monster/goblin/goblin.mob`，旧式 AI 字段）：

```
[level]  1 6
[move speed]  300 300
[attack speed]  400 400
[cast speed]  700 790
[hit recovery]  500 500
[weight]  45000 45000
[sight]  300
[targeting nearest]  1
[warlike]  60
[attack delay]  1500
...
[common champion drop item]
3171 7000
[/common champion drop item]
[independent drop]
3015 10000 10000 10000 10000 10000 1 1 1 1 1 1 19 0
[/independent drop]
```

样本（`monster/newmonsters/goblin/foreman_gonlin/foreman_gonlinitem.mob`，新式 AI 字段）：

```
[keep distance with target] 230
[intelligence] 80 80 500
[think term] 500
[destination change term] 500
[vision] 3000
[warlike]  50
[attack delay] 1000
[cooltime] 3500 1000 [/cooltime]
[ai pattern]
[normal] `ai/Event.ai` `ai/DestinationSelect.ai` `ai/Action.ai` `ai/MoveMethod.ai` [/normal]
[expert] ... [/expert] [master] ... [/master] [king] ... [/king] [hero] ... [/hero]
[/ai pattern]
```

> 说明：`[sight]`（539）与 `[vision]`（594）并存，前者出现在旧式字段集（`[targeting nearest]`/`[attack delay]`）、后者出现在新式字段集（`[think term]`/`[destination change term]`/`[intelligence]`）。两套字段的服务端/客户端解析是否完全等价，属不确定项（§10）。

### 3.2 `.ai` AI 脚本（3,740 个；`monster/**/ai/*.ai` + `aicharacter/**/ai/*.ai`）

格式（PVF 文本），示例（`monster/newmonsters/cartel/westcoast/tree_thrower/ai/action.ai` 同类结构见 `monster/newmonsters/ranjerus/gashengrigun/ai/action.ai`）：

```
[ai pattern]
[think] [void] `is target in attack area()` 100.0 100.0 40.0 40.0
    [true]
        [think] [void] `is the skill in cooltime()` 0
            [true] [return] -1
            [false] [return] 0
        [/think]
    [false] [return] -1
[/think]
[/ai pattern]
```

- `[think] [<条件>] <操作数...>` → `[true] ... [false] ... [/think]`（可嵌套）；叶子 `[return] <int>`、`[return str] ``name``、`[return] -1`。
- 条件关键字统计（`monster_ai_params.json:ai_files.think_conditions`，按出现次数）：

| 条件 | 次数 | 条件 | 次数 |
|---|---:|---|---:|
| `void` | 8,661 | `hit` | 149 |
| `last result` | 1,645 | `attack success` | 149 |
| `check use skill` | 612 | `my level` | 122 |
| `target state` | 598 | `my state` | 86 |
| `hp` | 539 | `mp` | 82 |
| `my attack` | 287 | `check skill on` | 73 |
| `target distance` | 234 | `command` | 70 |
| `set party member` | 67 | `cube item number` | 64 |
| `my hp down` | 59 | `check key cooltime` | 55 |
| `set friend character` | 32 | `second type` | 31 |
| `check item slot cooltime` | 30 | `set target monster` | 27 |
| `party member hp` | 25 | `skill cooltime correction` | 24 |
| `check party buff on` | 24 | `set bound` | 17 |
| `set friend monster` | 14 | `my active status` | 14 |
| `state` | 12 | `party member alive` | 9 |
| `map index` | 6 | `target active status` | 6 |
| `distance` | 4 | `check team` / `set team` | 4 / 4 |
| `set friend object` | 3 | `combo` | 3 |
| `check target direction` | 3 | `stat change` | 3 |
| `my attck` | 2 | `event` / `use skill` | 1 / 1 |

- `[void] \`函数()\`` 内建函数统计（`ai_files.script_commands`）：

| 函数 | 次数 | 函数 | 次数 |
|---|---:|---|---:|
| `is the skill in cooltime()` | 3,946 | `is target in attack area()` | 2,827 |
| `<=` / `>=` | 999 / 811 | `get random()` | 771 |
| `check random()` | 414 | `%>=` / `%<=` | 366 / 230 |
| `number of in attack area()` | 295 | `enemy number of in attack area()` | 179 |
| `==` | 150 | `is attack action enable()` | 128 |
| `is in range()` | 122 | `<` / `>` | 70 / 43 |
| `damage check()` | 56 | `is target in attack area_box()` | 33 |
| `%` | 59 | `%<` | 30 |
| `is target in attack area_surround()` | 5 | `is target object in area()` | 6 |
| `party member number()` | 1 | | |

其余高频 token（`priest` 24、`damage` 7、`damage2` 7、`skull`、`corps`、`summonjoker`…）是 `[return str]` 的技能名。

四个 `.ai` 的职责（来自样例注释与 `CNRDAIThink` 的调用结构，**推断**）：

| 文件 | 职责 | 样例证据 |
|---|---|---|
| `DestinationSelect.ai` | 选择移动目的地/意图；返回值为目的地/意图枚举 | `bantu/isil`：`is target in attack area()` → `[return] 1 //추적`（追击）、`1 // 거리유지`、否则 `10`；foreman 返回 `2`/`0`/`10`/`3` |
| `Action.ai` | 选攻击动作/技能号；`-1` = 不攻击 | `gashengrigun`：`[return] -1` 或 `[return] 0/1/8`；foreman：`[return] 0`（普攻）或 `-1` |
| `MoveMethod.ai` | 移动方式（走/跑/冲刺等枚举） | `sajin`：`[target distance] >= 600.0` → `[return] 0`（走）否则 `1`；foreman：`[return] 0 // 대쉬한다`（冲刺）——注释冲突，语义见 §10 |
| `Event.ai` | 事件响应（受击/攻击成功/受伤累计等） | `direzie`：`[damage check] 240000`、`[hit] 1`、`[attack success] 1` → 返回技能号或 `-1` |

`.map [monster specific AI]`（1,653 个地图）在每个 `[monster]` 行后给出`` `[normal]` ``等标记，用于按放置格覆盖 AI 难度变体（推断，未在伪代码确认）。

### 3.3 `.atk` 攻击数据（怪物 1,593 个；全库 3,570 个）

标签统计（`monster/*.atk`，按行首 `[`）：

| 标签 | 次数 | 含义 |
|---|---:|---|
| `[attack type]` | 1,585 | `` `[physic]` `` / `` `[magic]` `` |
| `[weapon damage apply]` | 1,526 | 0/1，是否计入武器伤害 |
| `[attack enemy]` | 1,525 | 默认 1 |
| `[elemental property]` | 1,578 | `` `[no element]` ``/fire/water/light/dark |
| `[damage reaction]` | 1,601 | `` `[none]` `` / `` `[damage]` `` / `` `[down]` ``（受击反应） |
| `[push aside]` | 1,407 | 水平击退力（goblin `100`） |
| `[lift up]` | 1,396 | 浮空力（goblin `300`） |
| `[knuck back]` | 300 | 击退（另一字段/另一单位，语义未确认） |
| `[bounce]` | 107 | 弹跳（对应 t1 的 ×-0.2 水平反弹，推断） |
| `[hit info]` | 1,558 | `` `[blow]`/`[cut]` `` + `` `[no blood]`/`[blood]` `` + 2 个数（如 `200 1.0`；含义未确认） |
| `[attack direction]` | 1,538 | 如 `` `[hit down]` `` |
| `[hit wav]` | 1,465 | 命中音效 tag |
| `[damage bonus]` | 1,228 | 伤害加成（数值表，语义未确认） |
| `[active status]` | 427 | 命中附加异常状态（数值表） |
| `[damage]` | 92 | 固定伤害（数值） |
| `[absolute damage]` | 62 | 绝对伤害 |
| `[monster damage rate]` 56 / `[human damage rate]` 7 | | 种族伤害倍率 |
| `[attack friend]` 47 / `[attack myself]` 9 / `[attack enemy]` | | 攻击对象选择 |
| `[stuck]` 33 / `[stuck prob increase]` 2 / `[ignore super armor]` 4 / `[ignore weight]` 1 / `[critical hit]` 2 / `[hp drain]` 12 / `[mp drain]` 1 / `[weakness]` 3 / `[is hit number increasing]` 5 | | 硬直/无视霸体/吸血等 |

样本 `monster/goblin/attackinfo/attack1.atk`：

```
[attack type] `[physic]`
[weapon damage apply] 1
[attack enemy] 1
[elemental property] `[no element]`
[damage reaction] `[damage]`
[push aside] 100
[lift up] 300
[hit wav] `STAFF_HIT`
[attack direction] `[hit down]`
[hit info] `[blow]` `[no blood]` 200 1.0
```

### 3.4 `.dgn` / `.map` 结构（120 个副本、2,110 个地图）

`.dgn` 标签（前 30）：`[map specification]` 1,101、`[maze info]` 194（副本平均约 2 个迷宫块）、`[size]` 194、`[greed]` 194、`[start map]` 194、`[boss map]` 194、`[tower dialog]` 140、`[cutscene image]` 120、`[minimum required level]` 120、`[basis level]` 120、`[minimap image]` 118、`[pathgate object]` 118、`[champion]` 117、`[name]` 117、`[explain]` 117、`[entering title]` 115、`[experience increasing point]` 113、`[seal door map index]` 103、`[seal door pos]` 103、`[boss map specification]` 77、`[worldmap pattern info]` 74、`[quest connection]` 73、`[special passive object item]` 69、`[hell dungeon]` 65、`[escape hell]` 63、`[hit count]` 58、`[seal door appear rate]` 58、`[event monster]` 56、`[worldmap info]` 46、`[coin limit]` 19、`[required item]` 16、`[ancient dungeon]` 9、`[recommended level]` 7、`[herosmode enable]` 7、`[monster type spawn prob]` 6 等。

`.dgn [maze info]` 样本（`dungeon/villageattack/hendon_auction_normal.dgn`）：

```
[size] 1 1
[greed]
`AA`
[start map] 0 0 [/start map]
[boss map] -1 -1 [/boss map]
```

- `[greed]` 每格 **2 个字母**；首字母 `A`..`P` → 掩码 0..15（`DungeonCatalog.java:199-212` 取 `row.charAt(x*2)`；Web `pvfCatalog.ts:2673-2683` 同样取 `tokens[(ry*mazeW+rx)*2]`，`ch-'A'`）。字母 `A`=0（无门/非房间格）、`B`=1（右门）、`C`=2（上门）、`E`=4（左门）、`I`=8（下门）、`O`=15（四向）等；第二个字母语义未确认（推断为地形/备用）。
- 门掩码位序：**bit0 右、bit1 上、bit2 左、bit3 下**（`DungeonInstance.java:129`、`dungeon.js:1599`、Web `pvfCatalog.ts:317`）。
- `[start map]` / `[boss map]` 成对坐标（多个候选随机配对，同格时另选）；`[boss map] -1 -1` 表示无 Boss 房（`DungeonCatalog.java:151-158`）。
- `[champion]` 5 个数字（normal..hero 的精英数量；样本 `0 0 0 0 0`）；晋升公式见 §6.4。
- `[pathgate object]` 10 个数：LeftNorm, LeftBoss, LeftWall, RightNorm, RightBoss, RightWall, UpNorm, UpBoss, DownNorm, DownBoss（`pvfCatalog.ts:312`、`dungeonEngine.ts:3444-3492`）。
- 其他：`[minimum required level]`、`[basis level]`（基准等级）、`[experience increasing point]`（经验倍率）、`[map specification]`/`[boss map specification]`（按房格指定地图）、`[seal door map index]/[seal door pos]`（深渊封印房）、`[quest connection]`（任务迷宫）、`[special passive object item]`（可破坏物掉落池）等。

`.map` 标签（前 30）：`[player number]` 2,110、`[pvp start area]` 2,110、`[type]` 2,110、`[tile]` 2,110、`[map name]` 2,110、`[pathgate pos]` 2,054、`[sound]` 2,042、`[greed]` 1,966、`[monster]` 1,961、`[dungeon]` 1,896、`[animation]` 1,891、`[passive object]` 1,866、`[background animation]` 1,701、`[far sight scroll]` 1,688、`[near sight scroll]` 1,684、`[monster specific ai]` 1,653、`[middle sight scroll]` 1,570、`[event monster position]` 1,415、`[special passive object]` 1,170、`[extended tile]` 484、`[npc]` 325、`[dungeon start area]` 293、`[ai character]` 131、`[pvp practice start area]` 125、`[town movable area]` 56、`[virtual movable area]` 56、`[heroes mode map index]` 53、`[monster condition]` 27、`[champion]` 9、`[blood monster]` 9、`[monster team]` 8、`[attacked monster info]` 5、`[ultimate monster]` 1。

- `.map [type] `` `[boss]` `` 表示 Boss 地图（`DungeonCatalog.java:377-380`）；文件名 `s*` 为起点候选（`isStart`）。
- `.map [greed]` 是该地图**可承载的门掩码**（capableGateMask，`charAt(0)-'A'`，缺省 0x0F；样本 b801 `FF FF`）。
- `.map [pathgate pos]` 4 对坐标：左、右、上、下（`pvfCatalog.ts:1093-1094`；Web `dungeonEngine.ts:3423-3427` 取左/右/上/下位置）。
- `.map [dungeon]` 该地图所属副本 id 列表。
- `.map [dungeon start area]` 出生区（293 个），选起点图时要求有该区（`dungeon.js:822-835`）。
- `.map [monster]` 行统计：**16,222 行**；第 2 列相对等级（≠0）14,126 行、绝对等级 2,096 行；flags：`` `[fixed]` `` 16,219、`` `[normal]` `` 16,000、`` `[boss]` `` 199、`` `[champion]` `` 23、`` `[ratio]` `` 3。
- `.map [monster]` 样本（`map/sunderlandpoison/b801.map`）：`5004 1 0 775 254 0 1 1 `[fixed]` `[normal]``。列解释（`DungeonCatalog.java:338-356`）：`p[0]` 怪物 id、`p[1]` relativeLevel 标志、`p[2]` levelParameter、`p[3]` x、`p[4]` y；行尾标记含 `[boss]`→role=3、`[super champion]`→2、`[champion]`→1。第 5..7 列（示例 `0 1 1`）与 `[fixed]`/`[ratio]` 语义未确认（§10）。

---

## 4. 怪物 AI 状态机（客户端）

### 4.1 驱动数据流

```
.mob [ai pattern] ──按难度──► { Event.ai, DestinationSelect.ai, Action.ai, MoveMethod.ai }
.map [monster specific AI] ──按放置格──► `[normal]` 等变体（推断）
.mob [think term]/[destination change term]/[intelligence]/[sight]/[vision]/[warlike]/[targeting *]/[cooltime]/[attack delay]/[keep distance with target]
        │
        ▼
CNRDAIThink（解释 .ai 的 think 树；按条件求值 → 返回目的地/动作/移动方式）
        │
        ▼
CNAIMonster（怪物宿主：状态、速度、朝向、受击/死亡、动画与 .atk 判定）
```

- `.mob` 与 `.ai` 是**纯 PVF 数据**，客户端按需解析。A12 同时保留旧式字段（`[sight]`/`[targeting nearest]`/`[attack delay]`/`[warlike]`）与新式字段（`[vision]`/`[think term]`/`[destination change term]`/`[intelligence]`/`[ai pattern]`），旧式怪由引擎默认 AI 驱动，新式怪走 `.ai` 脚本（推断；两代字段并存的兼容逻辑未在伪代码定位）。

### 4.2 `CNRDAIThink`：`.ai` 解释器（IDA 实证）

RTTI：类型描述符 `.?AVCNRDAIThink@@`（VA 0x147100c）→ COL 0x13784f8 → **vtable 0x10e1d60**（11 槽）；接口 `iAIThink` → vtable 0x10e1d30。反编译见 `analysis/ida/_ai_probe/CNRDAIThink_vt_*.c`。

| 槽 | 地址 | 函数（伪代码文件） | 观察到的行为 |
|---:|---|---|---|
| 0 | 0x58D7B0 | `CNRDAIThink_vt_0058D7B0` | 析构（返回对象） |
| 1 | 0x589350 | `..._00589350` | **脚本解析入口**：`String`（宽字符 PVF 文本）→ `sub_2F74F8F` 解析成节点树 → `sub_591A60` 取子节点 → `switch(sub_591BA0())`：case 0 调 `vtable+12`、case 2 `sub_591DD0` 写 `this[2]/this[3]`（结果值）、case 5 `sub_591B50` 追加文本、case 6 `sub_597EC0` 写 `this[17]`；解析失败 `sub_591870` 报错 |
| 2 | 0x588900 | `..._00588900` | 极短取字段 |
| 3 | 0x58B6B0 | `..._0058B6B0`（2,782 字节） | **指令求值/执行**：`sub_591A60` 取节点 → `sub_591BF0` 取 token 类别 → `switch(v3)` 分派（case 11,14,16,17,19,20,23,25,26,28,29,30,33,62,13,18,21 …）；写回 `sub_5918C0(this, key, val)`；`sub_4807C0(dword_10E1EF4)` 取比较键 |
| 4/5 | 0x58D660 / 0x58D670 | `..._0058D660/670` | 空桩（return 0） |
| 6 | 0x58A590 | `..._0058A590`（3,961 字节） | **条件求值器**：`switch(*(this+24))`，`case 0xE`..`case 0x36`（14..54）；0xE/0xF/0x10/0x11 → `sub_5899B0/589B40/589D10/589FC0`；0x12 → `sub_1C2079C` + `(v6+44)(...,17,...)`；0x13 → `vtable+52/+56/+1880`、`sub_5A2FE5`；0x14 → 子 switch(-1/0/1/0x64) 比较 `vtable+512` 的敌人键；0x15..0x36 为其余条件（HP/MP/距离/攻击区/冷却/概率等） |
| 7/8/9 | 0x588880 / 0x588940 / 0x5888A0 | `..._00588940` 2,006 字节 | **另一组关键字 → 枚举**：宽字符串比较（6 个 `sub_406220`）+ 12 个 `sub_406A60`（结构体匹配）；返回 0.. 枚举（动作名/操作符映射） |
| 10 | 0x589120 | `..._00589120` | **条件关键字 → 枚举 14..25**：`a2[5]` 宽字符串匹配 4 个键 → 14/15/16/17，再 9 个 `sub_406A60` 匹配 → 18..25；回退 `sub_5918C0(this, key, str)` 返回 -1 |

关键事实：
- 比较键字符串不是静态明文：`sub_4807C0(dword_10E1BA8)` 等全局指针在 PE 里读出的是无效值（`resolve_ai_strings.py` 全部得到 `0x159C2CA1`）——它们是**运行时脚本池/解密后的 PVF token 指针**（与 `t1` 的 `resolve_pvf_keys.py` 结论一致：静态不可读）。所以 `case 0xE..0x36` ↔ `.ai` 关键字的一一映射**无法静态确认**；候选集合可由 PVF `.ai` 语料统计（§3.2）给出。**带 `[think]` 的条件数 41 个左右与 case 数量吻合，但只是推断**。
- `CNRDAIThink` 持有父对象（`this+4`），父对象 `+852`/`+796` 可取当前目标/自身（伪代码 `sub_58A590` 开头：`v2 = *(a1+4)`；`v4 = *(v2+852)` 否则 `*(v2+796)`）。这两个偏移与 CNAIMonster 的对象布局同属 `CCharacter` 派生类。

### 4.3 `CNAIMonster`：怪物 AI 宿主（IDA 实证）

RTTI：`CNAIMonster`（VA 0x14637fc）→ COL 0x1393120 → **vtable 0x120753c**（槽 0..79+）；`IRDMonster`（VA 0x143f76c）→ vtable 0x1206d44（同布局，方法地址多数相同）。`CNAIMonster` 特异性方法在 0x941120/0x9413A0/0x941B30/0x941EB0/0x945D50。

按 vtable 抽样的语义（伪代码证据，**函数名均为推断**）：

| 槽 | 地址 | 行为（伪代码） | 推断 |
|---:|---|---|---|
| vt[2..4] | 0x40A670/0x40A6C0/0x941120 | thunk/空桩；0x941120 → `sub_54BA50` | RTTI/辅助 |
| vt[5] | 0x4F9120 | `sub_E8B9C0(this+2325)` 读 SafeInt 计时，`sub_E7DBE0(255,0, elapsed,1000)` 渐隐 | 名牌/血条淡出 |
| vt[6] | 0x4F5330 | `sub_E7DBE0(1.5,1.0, elapsed,200)`、`>0xC8` 判断、`sub_4FFAE0`、`sub_D27B70` 绘制 | 受击闪白/染色 |
| vt[7] | 0x4DBC70 | 大量 `sub_D28EB0/D235F0/D2FF90` 绘制（0.4f/0.3f/100） | 绘制 |
| vt[8] | 0x4DDE40 | `sub_56E0A0`、`sub_D24DA0`、`sub_56B650(this,2,0,...)`、`sub_5882B0`、`sub_5866E0` | 帧更新/死亡表现 |
| vt[20] | 0x4DC0D0 | `operator new(0x278)` + `sub_4DE870(this,120,0)`（懒加载） | 创建子对象（AI/动画控制器） |
| vt[21] | 0x4DA2E0 | `operator new(0x1C)` + `sub_5862A0` + `sub_586580(this)`，缓存到 `this+95` | **创建 `CNRDAIThink` 子对象**（0x1C 字节） |
| vt[25] | 0x547940 / vt[52] 0x548260 / vt[53] 0x548290 | 小桩 | 虚函数转发 |
| vt[50] | 0x4DA460 | `switch(a7)`：case 0 在 X 对称扫描 `(±v, ±v)` 按步长 `a8` 扩大到半宽 `a6`，调用 `vtable+196(x,y,0)`，命中即写 `(a2,a3)` 返回 1；case 1 同理沿 Y；case -1 另处理 | **搜索满足 `vtable+196`（可站立/可攻击）的最近坐标**（碰撞/寻位） |
| vt[51] | 0x4DAA30 | — | — |
| vt[57] | 0x4DA3F0 | `atan2(y差, |x差|) * flt_10D2D08` | **朝向目标角度** |
| vt[58] | 0x4DAB80 | — | — |
| vt[65] | 0x4DAD50 / vt[66] 0x4DAEC0 | `0x4DAEC0(this, a2, a3)`：调 `vtable+268(this,a2)`，若 `vtable+272` 非 0 且 `a3 != flt_10C8D88`（=1.0）则 `sub_D28960(a3,0)`、`*(this+122)=a3` | **设置速度倍率**（与 `t1` 的 `flt_10C8D88=1.0` 一致） |
| vt[68] | 0x4DAE50 / vt[69] 0x4F4E00 / vt[70] 0x4DCAA0 | 读 `this+77`/`this+57`/`this+65`/`dword_181A930` | 状态/等级查询 |
| vt[73] | 0x53E6A0 / vt[76] 0x4DA200 | `0x4DA200`：`wcscmp(String1, *(dword_10B2694))` 非 0 且 `this+384!=0 && this+500!=1` → 调 `vtable+72` 并 `sub_3878F13` | 播放动作/字幕 |
| vt[77] | 0x4DA280 | `sub_EA2D90(vtable+72(), a2)` | — |
| 0x9413A0 / 0x941EB0 | | 若 `*(this+14024)!=0` 则 `vtable+628(this) == 5`；否则 `sub_5473F0(a2)` / `sub_54D6A0(a2,a3,a4)` 且检查 `this+141` 数组是否含 `25`、`this+13512`、`vtable+580(this) > 0` | **状态 = 5 的判断**与动作可用性（异常状态/受击） |
| 0x941B30 | | `sub_E8B9C0(this+12812) != 0` | 某 SafeInt 布尔 |
| 0x4D9F40 | | `(a2 & *(this+47)) == a2` | 位掩码判定（属性/状态位） |
| 0x4DA000/0x4D9FA0/0x4D9FE0/0x4D9F60 | | `sub_56D040/sub_56CEE0/sub_21A7C01` 三轴/通道读写 | 运动轴/速度读写 |

> 说明：CNAIMonster 的很多方法是**表现/绘制**（血条、染色、绘制），真正的「思考」由 `CNRDAIThink` 完成、由外层每 tick 驱动；**完整状态枚举（如 Stay/Move/Attack/Damage/Down/Grab）与转移条件未能在静态反编译中还原**（状态字段是 `CCharacter` 里的整数，检查点仅见「状态==5」）。因此下文的状态机以「数据结构 + 服务端/脚本行为 + `.ai` 语义」给出，明确标注推断。

### 4.4 状态转换（A12 侧推断 + 证据；Web 现状见 §9）

```
                ┌─────────────── 每 [think term] ms 重新决策（目标/攻击方式/移动方式） ───────────────┐
                ▼                                                                                    │
[Idle/Stay] ──索敌（[vision]/[sight]；[warlike]；[targeting *]）──► [Chase/Move] ──到达攻击条件──► [Attack]
    ▲                 │  .ai DestinationSelect/Action/MoveMethod 返回枚举                               │
    │                 ▼                                                                               │
    │           [Move by DestinationSelect]（[destination change term] 重选目的地；[keep distance with target]）
    │                                                                                                 │
    └──────── 硬直结束（[hit recovery] 相关，§4.5）◄── [Damage] ◄── 被命中（.atk [damage reaction]）─┤
                                                       │                                              │
                                                       ▼ 强击飞/倒下                                     ▼
                                                 [Down/Overturn] ──起身──► [Stay]                 [Attack 收招]
                                                                                                       │
[Dead] ◄── HP≤0（客户端本地判定）──► 发 1:42 DIE_MONSTER ──► 服务端 0:38 清尸/掉落                      │
   ▲                                                                                                   │
   └────────────────────────── 服务端 0:31 请求评分（Boss 房清空/无 Boss 房全清）──────────────────────┘
```

| 状态 | 进入条件（证据） | 行为 | 离开条件 |
|---|---|---|---|
| Stay/Idle | 默认；`.ai` 返回 `10`/`-1` 等 | 动画 `[waiting action]`/`[waiting motion]`；每 `[think term]` 思考一次 | 索敌成功 → Move；进入攻击区 → Attack |
| Chase/Move | `DestinationSelect.ai` 返回「追击」；`MoveMethod.ai` 选走/跑 | 速度由 `[move speed]`（§5）；`[destination change term]` 重选目的地；`keep distance` 保持距离 | 到达攻击区 → Attack；目标丢失 → Stay |
| Attack | `Action.ai` 返回动作号（0=普攻）且 `is target in attack area()` | 播放 `[attack action]`/`[attack motion]`；攻击段由 `[attack info]`→`.atk` 的 `[hit info]`/判定帧驱动；`[cooltime]` 冷却 | 动作结束 → Stay/Chase；`[cooltime]` 内不重复 |
| Damage | 被命中且 `.atk [damage reaction]` 非 none | 受击动画 `[damage motion 1/2]`；硬直/击退参数由 `hit recovery`/`weight`/`.atk [push aside]/[lift up]` 决定（§4.5） | 硬直时间到 → Stay |
| Down/Overturn | `[damage reaction] [down]` 或强浮空 | `[down motion]`/`[overturn motion]`；落地 `[lie frame]` | 起身 → Stay |
| Dead | HP≤0（客户端本地判断，`dungeonEngine.ts:3291-3297` 的对应行为） | 客户端发 `1:42`；服务端回 `0:38`（清尸 + 掉落）；Boss 死 → 服务端清屏 + 0:31 | 服务端 0:38 到达后消失 |
| Grab/Stun/Freeze/Electro | 玩家技能命中（`.atk [active status]` 等，§3.3） | Web 端有 `grabbedByPlayer/stunMs/freezeMs/electroMs`（`dungeonEngine.ts:3314-3318`） | 计时结束/投技结束 |

> **不确定**：PC 的「索敌触发阈值」到底用 `[vision]` 还是 `[sight]`、`[warlike]` 如何参与概率、以及 `DestinationSelect` 返回值枚举的完整语义——见 §10。上表的状态名采用 Web/通用命名，PC 的整数枚举未能静态解出。

### 4.5 受击/硬直/击退参数（复用 t1 的实证）

来自 `analysis/ida/KEY_FUNCTIONS.md` §3 与 `docs/reverse/motion-physics.md`（伪代码 `005062F0_hit_recovery_fn.c`、`00507FF0_walk_dash_speed_big.c` 等）：

| 项 | 公式/值 | 证据 |
|---|---|---|
| 受击初速 | `react==1` → 800 px/s；`==2` → 400；其它 → 400；`-1` → 0（delay 30） | `sub_5062F0` |
| 受击硬直时长 | `hitDelay = 333.0 × (hitRecovery × 0.01)` ms（默认路径）；另有线性插值分支 | `sub_5062F0`，`flt_10D6444=333.0`、`flt_10C26DC=0.01` |
| 击退减速 | `accel = -1000 × speed / delayMs`（线性减到 0） | `0x5064B1` |
| 水平反弹 | `vx = trunc(vx × -0.2)`，随后 `setVelocity(axis=0)` | `0x5075B8` |
| 重力 | 标准 -1500 px/s² | `0x6ED352`/`0x6EE2C3`/`0x6FA932` |
| 速度率缩放 | `vx = baseSpeed × (moveSpeed/1000)`；行走 143/119/114/95、奔跑 286/238/136/114 px/s | `setMoveDir`、`flt_10C4BB8=0.001` |
| 怪物 `.mob` 对应字段 | `[hit recovery]`（注释：2 秒减去该值）、`[weight]`（10g）、`[stuckbonus on damage]` | PVF 注释 |

> 该公式是**玩家/通用角色**上验证的；怪物是否完全同一条（`[weight]` 如何转化为击退距离）属 §10 的不确定项。Web 目前用 `hitstunMs = clamp(520 - hitRecovery×0.22, 220, 560)` 与 `weightScale = clamp(45000/weight, 0.45, 1.25)`，与 PC 的 `333×(hitRecovery×0.01)` 不同（例：hitRecovery=500 → PC 1665ms vs Web 410ms）。

---

## 5. 移动速度

### 5.1 PC 实证（玩家侧，`KEY_FUNCTIONS.md` §3 / `motion-physics.md`）

| 基线 | X | 斜向 X | Y | 斜向 Y | 证据 |
|---|---:|---:|---:|---:|---|
| 行走 | 143 | 119 | 114 | 95 | 数据 `0x10D65C0/C4/B8/BC`；`0x509337=0x8F(143)`、`0x50934B=0x77(119)` |
| 奔跑 | 286 | 238 | 136 | 114 | `0x7D0423=0x11E(286)`、`0x7D0439=0xEE(238)`、`0x7D044F=0x88(136)` |
| 冲刺跳 | 286 | — | 0 | — | `0x509497` 两次 `push 0x11E` |
| 空中（普通跳） | 143/119 | — | 57 / 47（`sar eax,1`） | — | `0x509644`/`0x509663` |
| 速度率 | `attr/1000`（`flt_10C4BB8=0.001`）；`getMoveSpeedRate` 上限 1.0（`flt_10C8D88=1.0`） | | | | `setMoveDir`、`0x51B3E0` |
| 重力 | -1500 px/s² | | | | `0x6ED352` 等 |

### 5.2 怪物 `.mob [move speed]`

- 注释「단위 : px/sec」：`[move speed] 300 300`（goblin）→ 300 px/s；`800`（foreman 等 182 个）→ 800 px/s；范围 0..2000；0 值 71 个（不可移动/固定炮台类）。
- 同一 `.mob` 中 `[attack speed]`/`[cast speed]` 注释为「1000=100%」，`[move speed]` 注释为 px/sec —— 两者单位不同，**不能**把 `[move speed]` 当千分比。
- **t74 逆向（2027-01-01 20:0x，IDA 静态；证据在 `analysis/ida/t74_move_speed/`）—— t3 U4 仍是「部分定位」：**
  - **写入点（高置信）**：`.mob [move speed]` 的**第一值→对象 `+0x62C`、第二值→`+0x634`**（都是 CSafeInt，写的是**原值、无缩放**）。证据：`sub_AD6650`（`CCharacter::loadChr`，0xAD6650，也就是 `.chr` 与 `.mob`/creature 脚本的共用加载器）分支 `0xAD6D60`：`push offset dword_12C5698`（字符串对象 `[move speed]` @0x12C5698）→ `sub_4807C0` 取文本 → `sub_406A60` 比对 key → 命中后 `call sub_A50F80`（token 取整数）→ `sub_4066A0(&v, [esi+0x62C])`、`sub_4066A0(&v, [esi+0x634])`。同组：`[attack speed]` → `+0x63C/+0x644`，`[cast speed]` → `+0x64C/+0x654`（`0xAD6DB6-0xAD6E5D`）。`sub_4066A0` 是 CSafeInt setter（写 `dword_1A73A08+17/+18` 两数组），`sub_E8B9C0` 是 CSafeInt getter。
  - **玩家同一字段**：8 个 `.chr` 都有 `[move speed] 780~960`（gunner 820、fighter 910、priest 780、thief 960、swordman 850），与 `[attack speed] 850~1000` **同一字段组**；而 `motion-physics.md` 实证玩家行走 143/119/114/95 px/s（基准常量 `0x10D65C0/C4/B8/BC`），`getMoveSpeedRate` 走 `attr/1000`（`flt_10C4BB8=0.001`）。**若 `.mob [move speed]` 是 px/s 直读，玩家 850 px/s 与实测 143 px/s 就直接冲突** → 「直接 px/s」不成立/至少不自洽（t3 U4 的 `moveSpeed/1000` 假设方向对）。
  - **移动通道**：`CNAIMonster` vtable `0x120753C` 的 `+0x55C = 0x505980`（`setMoveSpeed`）、`+0x56C = 0x505580`（`setMoveDir`）、`+0x4E4 = 0x93A630`（`getMoveSpeedRate(axis)` 基类桩，恒 `1.0`；玩家子类 `0x51B3E0` 的 25 槽叠加**怪物不走**）。即**怪物复用 CCharacter 的移动系统**。
  - `setMoveSpeed(0x505980)`：把入参 a3/a4 写 `this+2*axis+0x2180` 一带的 CSafeInt（`+2144` 字节偏移）并记方向/标志，末尾 `call [vtable+0x56C]`（`setMoveDir`）。`setMoveDir(0x505580)`：`v19 = CSafeInt(this+2*axis+2134|2130)`（速度值）、`v18 = CSafeInt(this+2*axis+2138)`；方向符号 `v20=±1.0`；若 `CSafeInt(this+2151) != 1000` 则 `v20 *= CSafeInt(this+2151) * 0.001`（即 `attr/1000`）；然后 `v19*v20` 写物理轴（`sub_5951B5`/`+12` vfunc）。→ **缩放只来自 `attr/1000`（this+2151，默认 1000 → 1.0）、方向符号；无额外难度/等级乘数在此处**。
  - `0x4DAEC0(this,a2,a3)`（CNAIMonster vt[66]）**不是 `.mob [move speed]` 的乘数**：它只做 `*(this+122)=a3`（float 偏移 0x1E8），且要求 `vtable+272(this) != 0` 且 `a3 != 1.0`；唯一实质调用者 `0x733BE0` 传 `a3 = (*(this+629) + 100.0) * 0.01`（`flt_10C99A4=100.0`、`flt_10C26DC=0.01`），即 **0~1 的速度倍率/缓动式参数**（字段来源未定位）；另一调用者 `0x51A720` 只是 4 字节 thunk。**没有**看到 `[move speed]` 进 `0x4DAEC0` 的路径。
  - **缺口（未定位）**：怪物「基准速度」（v19 的初值）从哪来；即从 `.mob [move speed]`（对象 `+0x62C`）→ `setMoveSpeed` 的搬运点；也未见 CNAIMonster 有 143/119/114/95 的基准表。用 `+0x62C`/`+0x634` 立即数命中反查：94/50 处命中里，读取 `+0x62C` 的 getter（`sub_E8B9C0`）调用方是 `0x58xxxx`（协议/提示）等，与 `setMoveSpeed` 调用者（`0x507FF0` 等 7 个）**无交集**。
  - **对 Web 的含义**：t73 的回退（默认旧包络 `clamp(moveSpeed/260,0.85,2.1) px/tick × tickHz`；`toPxPerSec` 仅显式覆盖；`<=0→0`）**是止血，不是 PC 事实**。t74 给出「非直接 px/s」的反证（玩家同字段 780~960 vs 实测 143 px/s），**但不给出怪物最终 px/s**：goblin 69.2 px/s、foreman 126 px/s 仍无 PC 出处；若怪物基准与玩家同表（143/119/114/95），`[move speed] 300 → 143×0.3 = 42.9 px/s`（X 直行）仅作候选、非结论。

### 5.3 结论（给实现）

- **不要**把 `[move speed]` 直接当 px/s（t74：与玩家同字段、同加载器、同 `attr/1000` 通道；t3 U4 的 px/s 直读已被反驳）。实现只能是「显式回退 + 告警 + 登记」（t73 现状：`ext:monster.moveSpeed.legacyEnvelope/legacyPerTickDivisor(260)/legacyPerTickMin(0.85)/legacyPerTickMax(2.1)/zeroNoMove`，`profile.monster.moveSpeed.toPxPerSec` 仅显式覆盖、A12 仍 unverified → 不覆盖）。
- **t74 给的下一次校准**（待批准后）：① 在 `0x507FF0` 的 `setMoveSpeed` 调用点（怪物状态机）与 `0x505580 setMoveDir`、`0x4DAEC0` 下断点，看 `v19`（`this+2*axis+2134|2130`）与 `this+2151` 的运行值；② 对 `CNAIMonster` 实例 dump `+0x62C/+0x634`（应=300/800）与 `+2151`、`+2144/2148`；③ 录屏测 goblin/foreman 的位移/秒（差值 42.9 / 69.2 / 126 / 300 四个候选），反推「基准速度表」；④ 找到表后把 `profile.monster.moveSpeed.toPxPerSec` 升 verified（或新增 `baseSpeed` 常量/profile）并替换 legacy 键。
- Web 现状（t73 后，`web-client/src/data-pvf/monsterAi.ts:190-257,660`）：默认 `clamp(moveSpeed/260, 0.85, 2.1) px/tick × tickHz(60)`；goblin 300 → 1.15 px/tick = 69.2 px/s；foreman 800 与 2000 都封顶 2.1 px/tick = 126 px/s；`<=0` → 0（t73 修旧下限抬起）。**旧 Web 现状，非 PC 实证**（t56 `mob.move_speed`=unverified）。

---

## 6. 攻击判定、房间与门

### 6.1 攻击判定链（客户端）

1. `.mob [attack info]` 列出 N 个 `.atk`（与 `[attack action]`/`[attack motion]`/`[cooltime]` 按行对齐）；`[attack kind]` 给攻击类型矩阵。
2. `.atk` 定义攻击框与反应：`[hit info]`（每段命中框/倍率，如 `[blow] [no blood] 200 1.0`）、`[push aside]`（水平击退力）、`[lift up]`（浮空力）、`[knock back]`/`[bounce]`、`[damage reaction]`（none/damage/down）、`[attack direction]`（如 hit down）、`[attack type]`/`[elemental property]`、`[weapon damage apply]`、`[damage bonus]`、`[active status]`（异常状态）等。
3. 客户端 `CAttackInfo::loadAtk`（`0xA5CA30`，5,750 字节；`00A5CA30_CAttackInfo_loadAtk.c`）解析 `.atk`：`a1+24` = attack type（0/1/2 对应 physic/magic/…）、`a1+28/36/44/52` = `[attack enemy]`/`[weapon damage apply]`/`[attack friend]` 等布尔（SafeInt 写入）、`a1+156` 起为 `[damage]` 类浮点/整数表、`a1+476` 引用的 `dword_189DEC0` 14 项表等。完整字段映射未全部命名（§10）。
4. 命中判定在攻击动作 `.act`/`.ani` 的「判定帧」发生，攻击者位置+朝向+`.atk` 框与目标包围体求交（`t1` 的 `motion-physics.md` §0 已记录「数据层确认按 `.ani` 帧携带 box、按帧 `delay_ms` 生效；EXE 内激活/去激活函数未定位」）。
5. 命中后：按 `[damage reaction]` 进入受击/倒地；`[push aside]`/`[lift up]` 进入击退/浮空；伤害由攻击者属性与 `.atk` 数值计算（客户端本地）。

**Web 现状**（只读比对）：
- 怪物攻击完全不读 `.atk`：`stepMonsters` 用硬编码 `atkRange = isRanged ? 160 : 62`、`|dy| <= 28`（`dungeonEngine.ts:3382-3384`）；命中时 `reach = isRanged ? 180 : 72`、`|dy| <= 34`（`3355-3356`）；受击反应只有 `damage`/`damage2`/`down`，无 none、无 `[attack kind]`、无 `.atk` 的击退/浮空值（固定 `knockbackX`/`launchVz` 由玩家技能给）。
- `pvfCatalog.loadPvfAtk`（`pvfCatalog.ts:2946-2991`）只解析 `attackType/element/damageReaction/pushAside/liftUp/hitWav`，**未解析 `[hit info]` 框**，且未被怪物使用（`dungeonEngine` 无 `loadPvfAtk` 引用，grep 为空）。
- 玩家攻击端（`damageSingleMonster`/`applyHitboxDamage`）已在 t2 范围；本文只记录怪物侧缺口。

### 6.2 房间/门：数据与规则

**`.dgn` 迷宫网格**：
- `[maze info]` 数量 194（120 个副本），默认取第一个块（`DungeonCatalog.java:127-133`：`mazeCount > 1` 直接 break，避免任务分支迷宫污染）；`dungeon.js:838-858 splitDungeonMazes` 可切任务迷宫（`[quest connection] 0 <questId> <minDiff>`）与深渊（`[seal door map index]/[seal door pos]`）。
- `[size] w h`、`[greed]` 每格 2 字母（首字母→门掩码 0..15）、`[start map]`/`[boss map]` 坐标；`[map specification]`/`[boss map specification]` 按格指定地图；`[champion]` 精英配置。
- 门位掩码：**bit0 右（+x）、bit1 上（-y）、bit2 左（-x）、bit3 下（+y）**（`DungeonInstance.java:129`、`dungeon.js:1599`）。

**`.map` 地图**：
- `[greed]` 该地图可承载的门集合（capableGateMask）；`[type] [boss]` 表示 Boss 图；`s*` 文件名起点候选；`[pathgate pos]` 左/右/上/下 4 组坐标；`[pathgate object]` 由 `.dgn` 给出 10 个对象（左普通/左 Boss/左墙/右普通/右 Boss/右墙/上普通/上 Boss/下普通/下 Boss）。
- `.map [monster]` 行：怪物 id、相对等级标志、等级参数、x、y、flags（`[fixed]`/`[normal]`/`[boss]`/`[champion]`/`[ratio]`）。

**选图/建房（服务端权威，`DungeonCatalog.buildInstance` 与 `scripts-ch12 dungeon.js buildQuestMazeInstance` 两条路径，后者为当前 A12 版本在用）**：
- 起点：`[start map]` 候选随机；Boss：`[boss map]` 候选按下标配对，若与起点同格且多候选则换一个（`DungeonCatalog.java:424-435`、`dungeon.js:950-959`）。
- 选图池：`.map [dungeon]` 含该副本，或 `[dungeon]` 为空且所在目录名 == 副本目录名；**排除**特殊图（id ≥ 60000、`hell_` 前缀、`q\d+` 后缀、任务图）（`DungeonCatalog.java:28,317,436-442`）。
- Boss 房优先从 Boss 图池选（`[type] [boss]`），否则普通池；`pickMap` 5 档回退（未用+精确+可起点 → 未用+超集+可起点 → 未用+精确 → 超集 → 任意），`dungeon.js:990-1009` / `DungeonCatalog.java:483-504`。
- 起始房要求 `[dungeon start area]`（`dungeon.js:822-835`；`DungeonCatalog.java` 没有该检查）。
- 房间格：`gate == 0` 且非起点/Boss 的格被跳过（无门死格）；走廊房也可有怪/图。
- 怪物等级：`.map [monster]` 第 2 列 relativeLevel≠0 → `basis + levelParameter`，否则 `levelParameter` 为绝对等级；结果落在 1..255 采用，否则回落 `.mob [level]` 区间（`dungeon.js:1042-1048,559-620`；`DungeonCatalog.java:513-522`）。
- 怪物 objId：**每房间独立从 100 起**（`nextObjId = 100`，`dungeon.js:1039`、`DungeonCatalog.java:510`）。

### 6.3 换房条件与包（服务端 `dungeon.js:1601-1675`）

1. **客户端侧**：`aliveMonsterCount() === 0`（清房）后本地开门（`combat.js:150-152`：A12 客户端在最后一只怪 `0:38` 后自行开门）；玩家走到门区域 → 发 `1:48 MOVE_MAP(x, y)`（Web 触发条件 `dungeonEngine.ts:1208-1217`）。
2. **服务端校验 `adjacent(from, to)`**（`dungeon.js:1601-1612`）：目标房存在；`from === to` 或同坐标视为通过（原样）；`dx=+1 → dir=右(0)/back=左(2)`、`dx=-1 → 左/右`、`dy=-1 → 上/下`、`dy=+1 → 下/上`；要求 `from.hasGate(dir) || to.hasGate(back)`。不同时相邻或门不匹配 → `1:48 {0, 19}`（`1640`）。
3. **合法换房**（`1623-1675`）：
   - 清空 `d.drops`；
   - `revisit = room.visited`；更新 `inst.currentX/Y`；
   - 非祭坛且首次进房 → `consumeRoomFatigue`（扣 1 疲劳，发 `0:36` 与 `0:21`；教程/不耗疲劳副本不扣）；
   - 发 `0:26 {房主}` → `1:48 {1}`；
   - 祭坛走 `altar.loadRoom`/`0:224`；
   - 否则 `0:29`：
     - **首次进入（revisit=false）**：`u8 x + u8 y + u32 种子 12345 + u8 hellDiff + u8 mode(1 未清/2 已清) + u16 mapId + u8 怪物数 + N×14 字节 + u8 对象数 + M×16 字节对象掉落 + u8 hellEnabled`（`dungeon.js:227-255`）；
     - **重访（revisit=true）**：`u8 x + u8 y + u32 种子 12345 + u8 hellDiff + u8 0` = **8 字节**（`dungeon.js:229-231`），客户端保留已死怪与已破坏物状态；
   - `revisit=false` 时把 `room.destroyedObjects` 逐个发 `0:38` 无掉落（`deathNoDropBody`）；**不再发 `0:225`**（A12 的 `0:225` 是 Altar START_MAP）。
4. **进房路径（`16 SELECT_DUNGEON` → `dungeon.enter`，`dungeon.js:1198-1439`）**：`1:16 {1}` → `0:3 USER_STATE` → `0:9` → `0:26` → `0:27` → `0:28` → 首房扣疲劳（`0:36` + `0:21`）→ `0:29`（首访全量，含可破坏物掉落）→ `0:2` 属性（健康度 100 隐藏虚弱图标）。
5. **40 FINISH_LOADING**（`dungeon.js:1585-1595`）：`1:40 {1}` + `0:30 {u32 0}`；若当前房已清且非 Boss 房，仅置 `room.cleared=true`，**不发 0:225**。
6. **Web 端**（`dungeonEngine.ts:3496-3507`）：`checkOpenDoorPortal` 只在 `clearPhase==='fighting' && roomDoorCooldownTicks<=0 && aliveMonsterCount()===0 && pz===0 && !activeAction` 时检测；左右门 `|px-g.x|<=46 && |py-g.y|<=46`，上下门 `|px-g.x|<=52 && |py-g.y|<=28`；命中设 `roomDoorCooldownTicks=60` 并发 `sendMoveMap(nx, ny)`。
   - **重访 0:29 解析缺陷**：`a12Client.ts:1497-1517` 固定按 `u8 x, u8 y, u32 seed, u8, u8 cleared, u16 mapId, u8 mobCnt, N×14` 解析；对服务端重访的 8 字节包会：`cleared = 0` 不为 2 → false；`mapId` 读到 0；`mobCnt` 读到 0 → `onDungeonRoom` 以 `cleared=false, mapId=0` 处理，`loadDungeonRoomMap(0)` 失败/回退，且会**清空本地怪物与掉落**（`dungeonEngine.ts:657-670` 无条件重置 `monsters/drops/breakables`）。需要在客户端保存已访问房间状态（与 PC 一致：重访只更新房间坐标、保留本地状态）。
   - Web 的 `onDungeonRoom` 每次重置 `monsters=[]/drops=[]`，重访丢状态；PC 的 0:29 revisit 语义是「保留」。

### 6.4 Boss 与精英晋升（服务端）

| 规则 | 实现/证据 |
|---|---|
| 地图 Boss 图 | `.map [type] `` `[boss]` ``（`DungeonCatalog.java:377-380`）；`DungeonCatalog.java:436-454` 优先 Boss 图池 |
| Boss 房 | `.dgn [boss map]` 坐标；无 Boss 候选（`-1 -1` 或无）→ `hasBossRoom=false`、`bossX/Y=0xFF`（`DungeonCatalog.java:426-435,443`） |
| 怪物 role | `.map [monster]` 行尾 `[boss]`→role 3、`[super champion]`→2、`[champion]`→1（`DungeonCatalog.java:343-353`） |
| 非 Boss 房的 `[boss]` | 降为精英 role=1（`DungeonCatalog.java:519`、`dungeon.js:1050`） |
| Boss 房保证有 Boss | 已有 `[boss]` 怪 → 保留；否则把 `monsterId` 最大的怪升为 role=3；空 Boss 房注入怪物 **#2**、等级 `basis+difficulty`、坐标 (900,260)、role=3（`DungeonCatalog.java:525-533`、`dungeon.js:1061-1065`） |
| 精英晋升（A12 `[champion]`） | `applyDungeonChampions`：`cfg = [champion][diff]`；`scale=[100,150,250,500][diff]`；`weighted = floor(cfg*scale/100)`；`threshold = floor(weighted*100/(w*h))`（%）；对每个非 Boss、非起点房：`random(0,99) < threshold` 时随机把一个 role=0 怪升为 role=1。`dungeon.js:1160-1196` |
| 0:29 role/kind | 普通怪行 `u8 kindOrRole = m.role`（0..3）；APC 行 `kind` 5..8（5=APC、6=champion、7=super、8=boss）、`camp` 0/100/200（`dungeon.js:239-244,1082-1095`） |

---

## 7. 掉落、翻牌、评分：由谁决定（服务端公式）

### 7.1 击杀掉落 `drops.rollForKill`（`drops.js:929-1016`；Java 侧 `MonsterCatalog.rollDrops`）

顺序（每条独立掷骰）：

| 项 | 公式（万分数/概率） | 证据 |
|---|---|---|
| 金币 | `goldProb = round(row.gold × roleMult)`；Boss 至少 8500 且掷 2 堆；`roleMult = [1,2,3,4][role]`；金额 `base ± base×pct%`（`[gold drop ref table]`，`rollGold` 缺省 18+lv×12）；非普通怪再乘 `min(2.5, 0.75+0.35×roleMult)` | `MonsterCatalog.java:263-271,358-367` |
| `.mob [item]` | `prob × diffMult × roleMult × dropRate`（`diffMult = [1,1.2,1.4,1.6]`）；`util.random(0,9999) < prob` | `drops.js:956-971` |
| 精英 `[common champion drop item]` | `prob × dropRate`（仅 role 1/2；不乘难度/角色） | `drops.js:964-969` |
| `[independent drop]` | A12 14 字段：`itemId p1..p5(百万分率) N1..N4(1..4 人掷骰次数) maxSucc listFlag ...`；`trials = row[5+members]`、`maxSucc = row[10]`；每次 `random(0,999999) < p[diff]`；可带 `[list]` 权重表；支持 `itemId=0` 金币 | `drops.js:404-484` |
| `worlddrop.etc` | 每只怪独立掷：`trigger = min(100000, round(total × dropRate))`；`random(0,100000) > trigger` 则无；按权重取 | `drops.js:275-325` |
| 随机装备 | `eqProb = round(dropProbRow.equip × diffMult × roleMult)`，Boss 至少 4500；稀有度 `[basis of rarity dicision]` 第 2 行（1,000,000 分位，默认 600000/987600/999900/1000000）；等级窗 `[item drop ref table]` ±（缺省 ±3） | `drops.js:979-988,393-402`、`MonsterCatalog.java:288-295` |
| 任务物品 | `[monster reward item]`/`[enemy reward item]` 概率 probPercent% 直入背包（`inv.addItems`） | `drops.js:557-590,1006-1007` |
| 深渊波次 | 波次最后一只怪/APC → `rollHellDrops`（`itemdropinfo_monster_hell.etc`，1,000,000 刻度，`hellDiff` 1..3） | `drops.js:238-269,943-948` |
| 死亡之塔 | `[death tower item]` 权重表；APC 每项独立、怪物单掷 | `drops.js:592-630` |
| 分流 | 任务道具 → `direct`（直入背包 + `0:14`）；其余 → `ground`（最多 32 条写进 `0:38`）；`ground` 位置 `x = m.x + i*22, y = m.y`（服务端记录在 `d.drops[obj]`） | `combat.js:69-89`、`drops.js:1008-1014` |

`0:38` 掉落记录 21 字节：`u16 objId + u32 itemId + u32 count + u16 durability + u8 ampType + u16 ampVal + u32 period(0) + u16 owner(0xFFFF)`（`drops.js:29-32 writeDrop`；Web `a12Client.ts:1591-1605` 对应解析）。

拾取 `1:46`：`u16 objId + 8 字节 + i16 x + i16 y`；找不到 objId 时取 80px 内最近掉落（`drops.js:1026-1052`）；成功 `0:39` + `0:14` + `1:46 {1}`；背包满 `1:46 {0, 4}` 并保留地面掉落（`drops.js:1079-1084`）。

### 7.2 可破坏物掉落 `drops.rollRoomObjectDrops`（`drops.js:850-917`）

- 首次进房（`0:29` 之前）触发：解析 `.map [special passive object]`（每条 `objTpl x y z actions` + `[item] poolIdx specificTrials commonTrials`）→ 池来自 `.dgn [special passive object item]`（`level count itemId wt ...`）和 `[dungeon object drop]`。
- `commonTrials`：金币（`itemdropinfo_object.etc [drop prob]` 的 gold 列 × dropRate；金额 `[gold drop ref table] base ± spread%`）+ 随机装备（equip 列 × dropRate，稀有度表同装备，等级窗 `[item drop ref table]`）。
- `specificTrials`：按池权重抽（`pickWeightedObjectDrop`，`dropRate=1` 时 `random(0,10000)`，否则按 `weight×rate`）。
- 每条生成 `obj`（从 1000 起）、记录进 `d.drops`，并以 16 字节条目写入 `0:29`（`dungeon.js:245-252`）；客户端敲碎后发 `1:42`（body 标志位 1 = 可破坏物），服务端记录 `room.destroyedObjects` 并回 `0:38` 无掉落（`combat.js:30-36`）。

### 7.3 翻牌（`settlement.js` + `drops.rollClearCardA12`）

| 步骤 | 行为 | 证据 |
|---|---|---|
| `0:35 CLEAR_REWARD` 生成 | `free = rollClearCardA12(basisLv, diff, false)`、`gold = rollClearCardA12(..., true)`；`cost = pvf.monsters.goldCardCost(basisLv)`；`d.cards = {free, gold, cost, ...}` | `settlement.js:213-220` |
| 免费卡入包 | 立即 `inv.addItem(free)`（或金币），加入金币 `80 + 40×basisLv`；物品/金币记录写入 `0:35` 的 4 组 `freeCard` 槽 | `settlement.js:224-266` |
| `0:35` 载荷 | `u32 baseExp + u32 rankExp + u32 0 + u32 0 + u8 0 + 9×u32 0 + u8 itemCount + items + 4×freeCard + u32 goldCardCost + 4×goldCard + 4×pcroomCard + u32 clearMs + u8 0` | `settlement.js:244-271` |
| 物品概率 | `itemChance = free ? 9000+min(900, 300×diff) : 10000`（× `dropRate`）；稀有度 `clear` 表 1,000,000 分位（默认 800000/989900/999900/1000000）；黄金卡 rarity=0 时 45% 升为 1；`random(0,9999)<9000` 或黄金卡 → 随机装备；否则 worlddrop ×2；都失败 → `1000`（不存在则 `3037`）×2 | `drops.js:633-657,328-366` |
| 黄金卡费用 | `goldCardCost(dungeonLevel)`：`[gold card cost table]`，等级截断 1..70，缺省 `100×lv` | `MonsterCatalog.java:330-334` |
| 72 | 客户端 `1:72` → 服务端回 `1:72 {1}` | `settlement.js:320-322` |
| 73 | 客户端 `1:73` → 服务端回 `1:73 {u8 1, u16 1, u16 0xFFFF×3}`；停旧定时器；**3950ms** 后免费卡未翻 → 随机 `freeIdx=0..3` 并发 `1:74`；随后启动 **60s** 自动回城 | `settlement.js:334-360` |
| 74 | 客户端 `1:74 {type, idx}`：type 0 免费（记录 `freeIdx`）；type 1 黄金（`!goldBought && 金币≥cost` → 扣 `cost`、加 `100+50×basisLv`、物品入包、`sendFull`）；回 `1:74`：`u8 1 + 4×(u8 freeOwner 0/0xFF + u8 goldOwner 0/0xFF + [黄金已选 u8 2+u32 0+u32 bonus+u32 item+u32 count | u8 1+u32 0+u32 bonus | u8 0] + u8 0)`；两张都翻开 → 停自动翻牌并启动 60s 自动回城 | `settlement.js:362-419` |
| 75 | `u8 动作(1 确认/2 悬停) + u8 指令(0 再战/1 选择其他地下城/2 返回城镇)`；回 `1:75 {1, 动作, 指令}`；指令 0/1 结束运行（1 在 750ms 后打开选择界面），指令 2 在 1s 后回城并发 `0:5` | `dungeon.js:1820-1843` |

### 7.4 评分（`settlement.js`）

1. **原始分**：客户端 `1:49`，A12 取 `body[0]`（0..100 实时评分）；`b0 > 100` 时回退（不采信）到 `d.lastScore` 或 `inst.totalScore`（`settlement.js:159-181`）。服务端 `inst.totalScore` 由击杀累加：普通 +320、Boss +1500（`combat.js:94`）。
2. **评级**（`buildA12PlayResult`，`settlement.js:94-120`，读 `etc/ranksysteminfo.etc`）：
   - `s = clamp(rawScore, 0, 100)`；`diff = clamp(difficulty, 0, 4)`；
   - `avg = [dungeon clear time average]` 中 `id=dungeonId, party=1` 行的第 `diff` 列（毫秒）；
   - `saved = avg - clearMs`；遍历 `[dungeon clear time reduction bonus]` 取 `threshold <= saved` 的最后一个 `bonus`；本次 A12 PVF 该表**完整内容只有 4 行**：`0 0`、`10000 0`、`20000 0`、`30000 0`（bonus 全为 0，即当前 PVF 实际不会给时间加成，但表结构仍在）；
   - `total = s + timeBonus`；从 `[rank grade]`（A12 PVF 实际值 `99 97 95 81 76 71 66 61`）中找到第一个 `<= total` 的 grade → `rankByte`，并映射内部 `rankCode`（`RANK_CODES = [105,95,85,70,55,45,40,35]`）与 `rankBonusIndex`（前 5 档 4-i）。
   - `ranksysteminfo.etc` 的 `[dungeon clear time reduction bonus]` 实际表（本次 PVF，全文只有 4 行）：`0→0, 10000→0, 20000→0, 30000→0`（全部 bonus=0）。
3. **`0:34 PLAY_RESULT`（7 字节）**：`u8 rankByte + u32 clearMs + u8 timeBonus + u8 rawScore`（`settlement.js:240-242`；`clearMs = max(5000, now - startMs)`）。
4. **通关经验**（`pvf.dungeons.clearExp`，`DungeonCatalog.java:610-625`）：`base = max(50, round((100 + lv×95 + lv²×3.5) × diffRate × clearRate × expMult))`；`rank = round(base × rankRate)`；`diffRate = [1.0,1.4,1.8,2.2,2.4]`、`clearRate=1.0`（`etc/serverparameter.etc`）、`rankRate = [0.05,0.10,0.15,0.20,0.30]` 对应 `rankCode ≥55/≥70/≥85/≥95/≥105`。
5. **击杀经验**（`DungeonCatalog.java:593-603`）：`raw = (18 + lv×14 + lv²×0.45) × roleMult(1/1.5/2/3) × diffRate × monsterRate × expMult × 等级差惩罚(角色高≥12→0.25，≥7→0.65)`，`round` 至少 1；教程固定 15；`cofPoints>0` 时 `applyCofPenalty`。
6. **难度解锁**（`dungeon.js:1691-1708`）：普通通关→冒险；冒险 `rank≥55`（B 及以上）→勇士；勇士 `rank≥85`（S 及以上）→王者；写 `character_dungeons`（`clear_count/best_rank/best_time_ms/max_difficulty`）。

---

## 8. 与 Web 客户端逐项比对（只读审计；本次未改代码）

| # | 项 | PC A12 规格（本文证据） | Web 现状（`web-client/src`） | 结论/建议 |
|---|---|---|---|---|
| 8.1 | 怪物 AI 数据源 | `.mob [ai pattern]`→4 个 `.ai`；`[think term]/[destination change term]/[intelligence]/[sight]/[vision]/[warlike]/[targeting *]/[cooltime]/[attack delay]/[keep distance with target]` | `pvfCatalog.loadMonsterDef`（`pvfCatalog.ts:2746-2843`）只读 `width/floatingHeight/weight/hitRecovery/moveSpeed/attackDelayMs/sight` 与动画路径；`sight` 被解析但未使用；`.ai` 完全未读 | 只读解析缺口：需新增 `.ai` 解析 + think 解释器（数据驱动） |
| 8.2 | AI 行为 | 目标选择/动作/移动方式由 `.ai` 脚本决定 | `stepMonsters`（`dungeonEngine.ts:3311-3398`）：无视 `[sight]`/`[warlike]`/`[targeting *]`，恒定追踪最近玩家；`atkRange = isRanged ? 160 : 62`、`|dy|<=28`；`aiCooldownMs = attackDelayMs × (0.75+rand×0.35)`；攻击状态固定 520ms、220ms 判命中 | 行为硬编码；需数据驱动 |
| 8.3 | 移动速度 | `[move speed]` px/s（300=300 px/s）；`moveSpeed/1000` 千分比是玩家属性语义 | `spd = clamp(moveSpeed/260, 0.85, 2.1)` px/tick（60Hz），角色≥4 ×1.2（`dungeonEngine.ts:3389-3391`） | 系数错误 + clamp 截断（800 与 2000 等效） |
| 8.4 | 怪物 HP | `.mob [ability category]`（如 goblin `[HP MAX] * 70`、foreman `* 800`）+ 等级/难度/能力表计算（公式未完全定位） | 硬编码 `round((95 + lv²×7.5 + lv×38) × (1+diff×0.35) × roleMul)`，`roleMul = isBoss?3.8:isChamp?1.85:1.0`（`dungeonEngine.ts:751-756`） | 硬编码，未读 `.mob` 能力 |
| 8.5 | 评分上报格式 | `1:49` 的 A12 `body[0]` = 0..100 实时评分（`settlement.js:151-181`）；服务端 `lastA12Score = raw[0]` | `sendPlayResult(score, rankCode)` 发送 `.zero(12).u32(score).zero(4).u16(rankCode).u16(0).u32(score)`（`a12Client.ts:849-863`，28 字节旧 C# 布局），**首字节恒为 0**；`onBossDiedRankReq`（`dungeonEngine.ts:865-880`）现算 `rawScore = max(2600, killCount×420 + maxCombo×185 + techRate×42 - hitTakenCount×140 + 3200)` 并自定 8000/6000/4500/3000 分档 | **严重不一致**：服务端 `b0=0 → lastA12Score=0 → buildA12PlayResult(0,…) → rankCode=30(F)`，即 Web 端打出的通关评级/经验加成/难度解锁全错；且服务端不读偏移 12 的分数。需按 `settlement.playResult` 改 `sendPlayResult`（首字节 0..100 + 统计字段） |
| 8.6 | 0:34 解析 | 服务端发 7 字节 `rankByte+clearMs+timeBonus+rawScore` | `a12Client.ts` 的 cls=0 switch（`1230-1606`）**无 case 34**；`onDungeonClearReward` 只来自 0:35；结算界面 rank 用本地 `computedRankIdx`（`dungeonEngine.ts:4394`） | 需补 0:34 解析并显示服务端 rankByte/timeBonus/rawScore；删除本地评级公式（或仅作 fallback） |
| 8.7 | 怪物/Boss 角色 | 0:29 卡 `kindOrRole`：普通怪为 `role` 0..3（**3=Boss**）；APC 为 `kind` 5..8 | `a12Client.ts:1513` 把该字节读成 `role`；`dungeonEngine.ts:727-728` `isBoss = sp.role >= 4 || (isBossRoom && i===last)`、`isChamp = !isBoss && sp.role >= 1` | `role=3` 的 Boss 被当精英；APC 的 kind 5..8 会被当 Boss；改为 `role===3` 判 Boss（并区分 APC kind） |
| 8.8 | 攻击判定 | `.atk [hit info]`/`[push aside]`/`[lift up]`/`[damage reaction]` + `.act/.ani` 帧 | 距离硬编码；`loadPvfAtk` 只读 6 字段且未被怪物使用；玩家技能伤害有 t2 范围实现 | 怪物侧需接入 `.atk` 框与反应 |
| 8.9 | 受击/硬直 | `hitDelay = 333×(hitRecovery×0.01)` ms；受击初速 800/400；减速 `-1000×speed/delay`；`[weight]` 10g | `hitstunMs = clamp(520 - hitRecovery×0.22, 220, 560)`（`3306`）；`weightScale = clamp(45000/max(20000,weight), 0.45, 1.25)`（`3279`）；重力 `vz -= 0.42`/tick（≈-1512 px/s²，与 -1500 基本一致） | 硬直/击退系数需对齐 t1 实证 |
| 8.10 | 怪物生成坐标 | 0:29 的怪物行**不含像素坐标**（只有 `placementIdx`=spawnIndex 等 14 字节）；客户端按 `spawnIndex` 索引 `.map [monster]` 行取 (x,y) | `onDungeonRoom` 用 `pvfMonsters` 先按 boss/mobId 匹配，再按空位、再浮动偏移（`dungeonEngine.ts:717-790`）；未用 `spawnIndex` 精确对应 | 需按 `spawnIndex` 索引 `.map [monster]` 行取 (x,y)，不再自选 |
| 8.11 | 清房/开门 | 客户端本地；0:225 不发（仅祭坛）；`0:29` 重访 8 字节且保留本地状态 | `checkOpenDoorPortal`（`3496-3507`）在 `aliveMonsterCount()===0` 后触发 48；但 `onDungeonRoom` 每次清空本地 `monsters/drops/breakables`（`657-670`）；0:29 解析未按 revisit 分支（`a12Client.ts:1497-1517`） | 需按 revisit 保留本地状态（当前会丢怪/丢掉落） |
| 8.12 | 可破坏物 | 服务端首次进房预生成掉落、绑定进 `0:29` 的 16 字节条目；敲碎 `1:42`（body 标志）→ 0:38 无掉落 | Web 有 `breakables`（PVF `[passive object]`）；`sendDieMonster(...isObject)` 写标志偏移 26（`a12Client.ts:808-822`）符合服务端 `passiveObjectTemplate`（`DungeonCatalog.java:665-671`）；但 Web 的 0:29 解析未读取对象条目（只读怪物），需要解析 | 需补 0:29 对象条目解析并绑定掉落 |
| 8.13 | 翻牌/结算流程 | 0:34+0:35 → `1:72` → `1:73`（3950ms 自动翻/60s 回城）→ `1:74` | `onDungeonClearReward` 收到 0:35 后 `clearPhase='summary'`，并立即 `sendScoreScrollState()` 发 1:72（`dungeonEngine.ts:890`），`autoFlipTimerMs=1500` 后自动 `enterCardFlipPhase()` → `sendCardSelectRightState()` 发 1:73（`993-998`；按钮 `dg:to_cards` 亦同，`main.ts:3108-3109`）；**无 0:34 处理**；`1:72`/`1:73` 回包无解析；`id===74` 解析是 1:74 回复（`a12Client.ts:1153-1180`）；`case 74`/`case 73` 下行不存在 | 72 已发；需补 0:34 与 1:73 回包解析；`clearMs`/`rankExp` 已从 0:35 读到但 rank 显示用本地值 |
| 8.14 | 掉落显示坐标 | 服务端记录 `x=m.x+i*22,y=m.y`；0:38 不含坐标（客户端从 0:29/本地推断） | `onMonsterDiedPacket` 以怪物位置 `bx + ((i%5)-2)*28 + ((i*7)%13)` 等散布（`dungeonEngine.ts:808-826`）；拾取 46 用自算坐标 | 视觉可接受；拾取坐标服务端兜底 80px 最近匹配，但需注意服务端 d.drops 是权威 |
| 8.15 | 评分类常量 | `ranksysteminfo.etc` 实际 `[rank grade]` 99/97/95/81/76/71/66/61；`RANK_CODES` 内部 105/95/85/70/55/45/40/35 | 本地 `getLiveRankIdx` 阈值 6200/4600/3400/2400/1600/1000/550/220（`dungeonEngine.ts:929-941`）；`onBossDiedRankReq` 阈值 8000/6000/4500/3000（`865-880`） | 本地实时评分可保留作 HUD 近似，但**结算评级必须以服务端 0:34 为准** |

---

## 9. 可执行规格（给后续改造线，均数据驱动）

1. **`.ai` 引擎（客户端侧）**：
   - 加载 `.mob [ai pattern]` → 按难度取 `{Event, DestinationSelect, Action, MoveMethod}` 4 个 `.ai`；`.map [monster specific AI]` 可按行覆盖（先支持 `[normal]`）。
   - 实现 `[think]` 树求值：条件节点（§3.2 词表）+ `[void]` 内建函数（`is target in attack area()` 4 参数半宽、`is the skill in cooltime()`、`get random()`、`check random()`、`number of in attack area()`、`enemy number of in attack area()`、`is in range()`、`attack success`、`hit`、`hp`、`my hp down`、`target distance` 比较、`last result` 比较等）。
   - 调度：每 `[think term]` ms 思考一次；`DestinationSelect`/`Action`/`MoveMethod`/`Event` 按 `[destination change term]`、攻击冷却 `[cooltime]`、`[attack delay]` 运行。
   - 目标偏好：`[sight]`/`[vision]` 作为索敌半径；`[targeting nearest]` 等加权；`[warlike]` 决定主动攻击概率（阈值语义待校准）。
2. **怪物运动**：`moveSpeedPxPerSec = [move speed]`；每 tick `dx = speed × (dt/1000)`；结合 `[keep distance with target]` 与 `MoveMethod` 返回枚举；Y 轴缩放以 PC 录像校准（暂按 0.65）。
3. **攻击判定**：读取 `.mob [attack info]`（N 个 `.atk`）与 `[attack action]`/`[attack motion]`；`loadPvfAtk` 补 `[hit info]`、`[attack direction]`、`[knock back]`、`[bounce]`、`[damage bonus]`、`[active status]`、`[stuck]`；命中帧与框来自 `.ani`（t1 规格）；`[damage reaction]` 驱动受击状态。
4. **受击/硬直**：按 t1 公式实现（`hitDelay=333×(hitRecovery×0.01)` ms 等），`[weight]` 参与击退距离需校准（暂按 `weightScale` 但基准改为 PC 语义）。
5. **Boss/精英**：`role` 严格取 0:29 的 `kindOrRole`（0..3，3=Boss）；APC 的 kind 5..8 单独识别；不再用 `role>=4`。
6. **房间/门**：解析 `.dgn [greed]` 每格 2 字母（首字母 - 'A'）与 `.map [greed]`（capableGateMask）；0:29 按首访/重访分派：首访建怪/对象；重访只更新房间坐标并保留本地状态（勿清空 monsters/drops/breakables）。
7. **协议补齐**：`a12Client` 增加 `0:34` 解析（7 字节）；`sendPlayResult` 改为 A12 格式（首字节 0..100 实时分 + 其余统计字节按服务端注释）；补 `1:73` 回包解析；`1:72` 已在 0:35 收到后立即发送（`dungeonEngine.ts:890`，无需改动）。
8. **数据/版本化**：`.ai`/`.mob`/`.atk`/`.dgn`/`.map`/`ranksysteminfo.etc`/掉落 etc 均从 PVF 读取（ch5/ch12 不同版本的差异以 `clientVersion`/PVF 路径探测，禁止硬编码）；PVF 缺失时降级到当前硬编码并标记。

---

## 10. 不确定项

| # | 不确定项 | 现状/原因 | 后续验证 |
|---|---|---|---|
| U1 | `.ai` 条件关键字 ↔ `CNRDAIThink` 枚举（case 0xE..0x36，约 41 个）的一一映射 | `sub_4807C0(dword_X)` 是运行时脚本池指针，PE 静态读出无效（`resolve_ai_strings.py` 得 `0x159C2CA1`） | 动态（Frida/调试器）在 `sub_589120`/`sub_588940` 断点 dump 字符串，或用客户端录制 `.ai` 行为反推 |
| U2 | `DestinationSelect` 返回值枚举（0/1/2/3/10…）、`MoveMethod` 0/1 语义、`Action` 返回号 | 样例注释互相矛盾（`MoveMethod` 0 一处写「走」一处写「冲刺」）；无统一表 | 同 U1 + 录屏观察各值对应行为 |
| U3 | `[sight]` 与 `[vision]` 两代字段的引擎消费差异、`[warlike]`/`[intelligence]` 的概率公式 | 字段并存（539 vs 594 个 `.mob`）；伪代码未定位 | 动态插桩或对照 1xxx 个 mob 的 AI 字段组合 |
| U4 | 怪物 `[move speed]` 是否直接 px/s（是否再乘玩家式 `moveSpeed/1000` 或难度系数） | **t74 部分定位（still-unresolved，但「直接 px/s」被反驳）**：`.mob [move speed]` 两值经 `sub_AD6650`（0xAD6D60-0xAD6DB1）原值写入 `CCharacterData` 的 CSafeInt `+0x62C/+0x634`（与玩家 `.chr` 同字段：8 个 `.chr` 780~960 vs 实测玩家行走 143 px/s）；`CNAIMonster` vtable `+0x55C=0x505980 setMoveSpeed`、`+0x56C=0x505580 setMoveDir`（`attr/1000`，`flt_10C4BB8=0.001`；怪物 `getMoveSpeedRate` 走基类 `0x93A630` 恒 1.0，不吃玩家 25 槽）；`0x4DAEC0` 只写 `*(this+122)=a3`（倍率，调用者 `0x733BE0` 传 `(*(this+629)+100.0)*0.01`），**不是 [move speed] 乘数**。**未定位**：怪物基准速度表 / `+0x62C`→`setMoveSpeed` 的搬运点（`+0x62C/+0x634` 立即数 94/50 处命中里读取方与 `setMoveSpeed` 调用者无交集） | 运行原版客户端（需 captain 批准）：在 `0x507FF0` 的 `setMoveSpeed` 调用点、`0x505580 setMoveDir`、`0x4DAEC0` 下断点，dump `CNAIMonster` 的 `+0x62C/+0x634`、`this+2151`、`this+2*axis+2134/2130`；录屏对拍 goblin/foreman 位移（候选 42.9 / 69.2 / 126 / 300 px/s）。详见 §5.2/§5.3 与 `analysis/ida/t74_move_speed/` |
| U5 | `.atk [hit info]` 两个数值（如 `200 1.0`）含义、`.act/.ani` 判定帧激活位置 | `CAttackInfo::loadAtk` 已反编译但字段名未全定位；t1 记录「激活/去激活函数未定位」 | 与 t1/t2 联合动态采样；优先把 `.atk [hit info]` 框参数解析接进 `PvfAtkDef` |
| U6 | 怪物 `hit recovery`/`weight` 与玩家受击公式是否完全一致（怪物是否另有受击倍率） | 实证公式来自玩家/通用 `CCharacter` | 录屏对拍击退距离/硬直时长 |
| U7 | `.mob [attack kind]` 数值矩阵语义、`[stuckbonus on damage]` 4 参数、`.map [monster]` 第 5..7 列与 `[fixed]`/`[ratio]` 标记 | 仅有样本数值，无伪代码证据 | 后续静态/动态定位 |
| U8 | 无敌/抓取/异常状态（`[stun resistance]` 等）在 A12 的实际结算点 | 抗性字段大量存在，但本次只完成 AI/副本主线 | 留待 t2 或后续 |
| U9 | 服务端 `ranksysteminfo.etc` 的完整 `[dungeon clear time reduction bonus]` 表（本次只读到前 4 行 `0 0`） | 输出截断 | 直接读 `etc/ranksysteminfo.etc` 全文（`settlement.loadRankConfig` 解析格式） |
| U10 | Web 端实际运行表现（本文 Web 结论均为静态代码阅读） | 未在浏览器实跑 | 由 t9/t18 做浏览器端到端验证；本文优先修 8.5/8.6/8.7/8.11 |

---

## 11. 证据索引

### 11.1 本次新增导出（均在 `analysis/ida/`，写范围内）

| 文件 | 说明 |
|---|---|
| `analysis/ida/_ai_probe/CNAIMonster_vt_*.c`（41 个） | `CNAIMonster` vtable(0x120753c) 虚函数 Hex-Rays 伪代码（0x941120/0x9413A0/0x941B30/0x941EB0/0x945D50/0x4D9F40…0x6CEE60） |
| `analysis/ida/_ai_probe/CNRDAIThink_vt_*.c`（11 个） | `CNRDAIThink` vtable(0x10e1d60) 11 槽反编译（0x589120 条件关键字映射、0x58A590 条件求值 switch 0xE..0x36、0x58B6B0 指令分派、0x589350 脚本解析等） |
| `analysis/ida/_ai_probe/char_move_*.c`（3 个） | 对照：0x505580/0x505980/0x51B3E0（与 `KEY_FUNCTIONS.md` 一致） |
| `analysis/ida/_ai_probe/ai_probe_summary.json` | 导出清单/大小/耗时（4.3 s） |
| `analysis/ida/rtti_probe.py` | RTTI→TD→COL→vftable→虚函数地址（`CNAIMonster`→0x120753c，`IRDMonster`→0x1206d44，`CNRDAIThink`→0x10e1d60，`iAIThink`→0x10e1d30） |
| `analysis/ida/pvf_mob_probe.py`、`pvf_mob_stats.py` | PVF `.mob`/`.ai`/`.atk` 统计与样本导出 |
| `analysis/ida/pvf_dgn_map_probe.py` | `.dgn`/`.map` 结构统计与样本导出 |
| `analysis/ida/xref_u16_probe.py` | UTF-16LE PVF 标签在 PE 中的位置（`[sight]`/`[vision]`/`[think term]`/`[ai pattern]` 等，均存在于 `0x12d6xxx..0x12d9xxx` 与 `0x10e1xxx` 区）——但无直接代码 imm 引用（脚本标签经 `sub_4807C0` 运行时池访问） |
| `analysis/ida/resolve_ai_strings.py` | 尝试解析 `dword_10E1BA8` 等 AI 关键字全局；静态读出 `0x159C2CA1`（无效）→ 证明为运行时池 |
| `analysis/ida/ai_probe_ida.py` | 无头 IDA 批处理反编译脚本（用于复现 `_ai_probe`） |
| `analysis/ida/monster_ai_params.json` | `.mob` 标签/数值统计、`.ai` 条件与函数词表、`.atk` 标签、goblin/foreman 样本与 4 个 foreman `.ai` |
| `analysis/ida/dungeon_map_params.json` | `.dgn`/`.map` 标签统计、样本 dgn / boss map / `[monster]` 行统计与 flags |
| `analysis/ida/t74_move_speed/raw_*.py`、`idac.py`、`q*.py`、`decode_tags.py` | **t74** 复算脚本（2027-01-01）：原始字节/IDA MCP 查询（`[move speed]` 字符串对象 0x12C5698 的 9 处引用、`+0x62C/+0x634` 立即数命中、vtable 枚举）；脚本只读，不写 `analysis/ida/DNF.exe.i64`（用 `%TEMP%/t74/db/` 临时副本） |
| `analysis/ida/t74_move_speed/pseudo_*.c` | **t74** 关键伪代码：`00AD6650`（loadChr；`[move speed]` @0xAD6D60 → `+0x62C/+0x634`）、`00A757D0`、`00AD4E30`（.ai parser）、`004DAEC0/004DAE50/01EDD6A9`（倍率 vt[66/67/68]）、`00ADBB30`、`005823A0`、`007D7A50` |
| `analysis/ida/t74_move_speed/README.md` | **t74** 结论摘要、命令、门禁结果（回退表 76→81、infos 23→18）与未定位项 |

### 11.2 关键代码位置（只读引用）

| 证据 | 位置 |
|---|---|
| 怪物 AI 字段与 ai pattern | `game-files/ch12/Script.pvf`：`monster/goblin/goblin.mob`、`monster/newmonsters/goblin/foreman_gonlin/foreman_gonlinitem.mob`、`monster/newmonsters/**/ai/{event,destinationselect,action,movemethod}.ai`（统计见 `monster_ai_params.json`） |
| 攻击数据 | `monster/goblin/attackinfo/attack1.atk`（样本）、`monster/**/attackinfo/*.atk` 1,593 个（统计见 `monster_ai_params.json:atk_tags`） |
| 副本/地图数据 | `dungeon/*.dgn` 120 个、`map/**/*.map` 2,110 个（统计与样本见 `dungeon_map_params.json`） |
| 评分/掉落参数 | `etc/ranksysteminfo.etc`、`etc/serverparameter.etc`、`etc/itemdropinfo_monseter.etc`、`etc/itemdropinfo_clearreward.etc`、`etc/itemdropinfo_object.etc`、`etc/itemdropinfo_monster_hell.etc`、`etc/worlddrop.etc` |
| 服务端击杀/清房 | `scripts-ch12/lib/combat.js:21-153`（`dieMonster`/`checkRoomCleared`/`markBossKilled`）、`combat.js:167-181`（`grantKill`） |
| 服务端换房/进房/清房 | `lib/dungeon.js:159-260`（0:29/0:38/0:225 载荷）、`1198-1439`（`enter`）、`1468-1478`（疲劳）、`1585-1595`（40）、`1601-1675`（`adjacent`/`moveRoom`）、`1691-1708`（`recordClear`）、`1820-1843`（75） |
| 服务端选图/精英/Boss | `lib/dungeon.js:923-1158`（`buildQuestMazeInstance`）、`1160-1196`（`applyDungeonChampions`）、`DungeonCatalog.java:112-218,313-400,410-536`、`DungeonInstance.java:120-251` |
| 服务端掉落 | `lib/drops.js:238-269,275-325,328-402,404-484,592-657,850-1016,1026-1128`、`MonsterCatalog.java:253-297,304-334,358-400` |
| 服务端结算/翻牌/评分 | `lib/settlement.js:29-120,137-181,191-291,320-419` |
| IDA 伪代码（既有） | `analysis/ida/005062F0_hit_recovery_fn.c`、`00507FF0_walk_dash_speed_big.c`、`006ED340_gravity_simple.c`、`006EE080_gravity_bb.c`、`00A5CA30_CAttackInfo_loadAtk.c`、`00AD6650_CCharacter_loadChr.c`、`analysis/ida/KEY_FUNCTIONS.md` |
| Web 审计点 | `web-client/src/dungeonEngine.ts:717-795`（生成）、`797-921`（死亡/评分/奖励/翻牌入口）、`1140-1217`（每帧/开门条件）、`3311-3398`（`stepMonsters`）、`3400-3507`（门与触发）；`pvfCatalog.ts:2746-2843`（`loadMonsterDef`）、`2938-2991`（`loadPvfAtk`）、`2580-2719`（`.dgn` 解析）；`a12Client.ts:808-863`（42/49 发送）、`1229-1606`（cls=0 通知；无 case 34）、`1497-1517`（0:29 解析）、`1153-1180`（1:74 解析） |

---

*本文档为只读逆向产出；未修改 `web-client/src`、`web-client/core`、`src/main/java`。*
