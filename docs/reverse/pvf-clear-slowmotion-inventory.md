# A12 过关判定与慢动作数据盘点（PVF 侧）

> 范围：只读 `game-files/ch12/Script.pvf`（158,170,460 字节，sha256 `eae8983dfce9098dbf131a9dbe2581afc8b59528be5cc253aa263a923b19d652`，205,111 条目）+ `analysis/pvf/scripts/mob.json`（t5 解析产物）+ `web-client/src`、`src/main/**`（只读对照）；**未修改任何产品源码、测试、dist、Java、PVF**。
> 本卡回答 2027-01-02 新增问题「过关判定客户端怎么做、过关击杀慢动作客户端怎么处理」的**数据侧**：PVF 里存在哪些相关字段/文本、覆盖数、样例、语义与确定度。客户端 EXE 执行路径不在本卡范围（见 §7 未决项与 t3）。
> 所有计数来自本卡探针 `docs/verify/t150/probe_t150.py` 的实测输出（JSON 见 §8）；「确定度」为 高 / 中 / 低三档，推断项单独标注。

---

## 0. 结论速览

| 问题 | 结论 | 确定度 |
|---|---|---|
| PVF 有无「慢动作 / slow motion / timescale / bullet time」字段或文本？ | **没有**。全库 205,111 条 PVF 条目原始字节扫描：35 个 ASCII 关键词 **0 命中**（`slow motion`、`timescale`、`time scale`、`time dilation`、`bullet time`、`freeze frame`、`clearphase`、`dungeon ending` 等，清单见 §1.3）；中文「慢动作 / 子弹时间 / 慢放」0 命中；韩文「슬로우모션」仅 2 处，是 `congcong.mob` 的动作注释，非字段；`slowmo` 仅 1 处，是音效标签 `MONAHUN_SLOWMOVE` 的子串。 | 高（全量字节扫描） |
| PVF 里唯一带「时间流速」语义的数据？ | `etc/finishsystem.etc`（53,406B / 504 行）——过关「Finish System」演出时间轴脚本。保留对象含 `e_timer`(effect_timer) / `o_timer`(object_timer)；主时间轴 0ms 用 `Set 0` 把两个演出计时器的「时间流速比」置 0，随后每个演出效果用 `Speedup <持续ms>,100` 把它在 2000/5000/7000/9000ms 内恢复回 100%。手册注释第 52–54 行定义 `Set` / `SpeedUp` / `SlowDown`，但 **A12 配置的代码行 0 次调用 `SlowDown`**（仅第 54 行注释出现 2 次文本）。 | 高（原文+行号） |
| 这是不是「全局世界慢动作」？ | **不是（PVF 证据下）**。参数名 `시간흐름비율`（时间流速比）的作用域是 Finish System 内部的 `effect_timer` / `object_timer` 两个演出计时器（同组保留对象还有 `stage` / `cut_scene` / `fin_con` / `sound` / `ani_ptr` / `player_controller` / `finish_system`）。PVF 里没有任何字段或引用把该比例连到角色/怪物/世界时钟；`SlowDown` 在 A12 配置中根本没被调用。 | 中（作用域判断；客户端实现未见） |
| 击杀瞬间有慢动作配置吗？ | `.mob [die effect]` **不是**慢动作：937 个 `.mob` 有顶层字段（+ 2 个嵌套 = 939 条，与 t5 一致），69 种三元组取值，注释 416 次原文「죽을 때 보여줄 이펙트 지정」（指定死亡时显示的特效）。其它候选（`.act [slow]` 异常状态、Cypher `timestop.act`、`SlowDownPowerUp` 技能、`[kill count const]`）逐一排除（§2.7、§4）。 | 高（416 次注释原文） |
| 过关判定数据在哪？ | ① `.dgn [clear condition]` 仅 **3 文件**：`[clear map] 地图id 数量`（2）+ `[destroy object] 对象id 数量`（1）；Java 与 scripts-ch12 均**未消费**。② `.dgn [boss room entrance condition]` **3 文件**（第一行 `` `[hunt monster]` ``，第二行数量，之后每行 `怪物id 出现数 需击杀数`）；同样未被服务端消费。③ 实际生效的是 t3 已证的链路：`.map [monster]` 行 `` `[boss]` `` → role=3；Boss 房清空（或无 Boss 房时全清）→ 服务端发 `0:31` → 客户端 `1:49` → 服务端 `0:34` + `0:35`。`.dgn [boss map]` 196 块/119 文件（其中 25 文件为 `-1 -1`，即无 Boss 房）；`[boss map specification]` 78 块/23 文件；`[start map]` 196 块/119 文件；`[map specification]` 1105 块/78 文件。 | 高（原文字段 + 服务端代码 grep） |
| Web 现状？ | `dungeonEngine.ts:1172` 用 `clearPhase: 'fighting'\|'boss_dying'\|'summary'\|'cards'` 手写状态机；`:1970 onBossDiedRankReq`（0:31 → `boss_dying`，本地算 rawScore 并调 `sendPlayResult`，`:1984`）；`:1987 onDungeonClearReward`（0:35 → `summary`）；`:1998 / :2116 enterCardFlipPhase`（→ `cards`）；`a12Client.ts` 有 `case 31`（:1468）与 `case 35`（:1482），**无 `case 34`**；全 `web-client/src/**/*.ts` 中 `slowMo\|slowMotion\|timeScale\|timeDilation\|bulletTime` **0 命中**、`\bslow\b` **0 命中**；`die effect` 只在 `mobParser.ts:111` 的白名单里，**无消费**；未解析 `.dgn [clear condition]` / `[boss room entrance condition]` / `[kill count const]` / `etc/finishsystem.etc`；`hitstopTicks`（`:1109`、`:5120`、`:5304`）是命中顿帧，不是慢动作。 | 高（源码只读） |

---

## 1. 扫描范围、方法与关键命中

### 1.1 数据源与复现

| 项 | 值 |
|---|---|
| PVF | `game-files/ch12/Script.pvf`，158,170,460 字节，sha256 `eae8983dfce9098dbf131a9dbe2581afc8b59528be5cc253aa263a923b19d652`，205,111 条 `PvfReader.entries` |
| 全库关键字扫描 | `docs/verify/t150/_kwscan.py` → `_kwscan.json`：对全部 205,111 条 `read_bytes` 原始字节计数，**不分扩展名（含二进制 `.ani` 等）**；ASCII 不区分大小写；中文按 GBK + UTF-8 两种编码；韩文按 CP949。实测读取 **205,111 文件 / 141,532,819 字节 / 211.3 秒** |
| 结构解析与合并 | `docs/verify/t150/probe_t150.py`（`py_compile OK`）读取 `_kwscan.json` 缓存 + 逐文件解析 `.dgn/.map/.act/.skl/.mob/.etc/.ani` + `analysis/pvf/scripts/mob.json`，写出 `docs/verify/t150/clear-slowmotion-inventory.json`（51,172 字节；连续两次重跑 sha256 一致 `00B1ED5AB7F6415EDFB9F56E8F5E5FF6154409930D446E7DE55B4D67C07A6A4B`） |
| 复现 | `C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe -X utf8 docs/verify/t150/probe_t150.py --out docs/verify/t150/clear-slowmotion-inventory.json`（默认用 `_kwscan.json` 缓存；`--rescan` 强制重扫约 211 秒） |

> 口径说明：`_kwscan.py` 的 ASCII 关键词清单比最终 `zeroHitAscii` 多出 7 个（`kill effect`、`slow effect`、`slow_effect`、`slow factor`、`slow rate`、`clearcondition`、`over clear`）；它们同样 0 命中（`_kwscan.json` 的 `hits` 里不存在），已补入探针的零命中补齐清单（共 35 项）。

### 1.2 命中的关键字（24 个键：ASCII 9 + 韩文 11 + 中文 4）

| 关键字（编码） | 文件数 | 次数 | 主要扩展名 | 语境定性 |
|---|---:|---:|---|---|
| `slow`（ASCII，不分大小写） | 917 | 1,282 | .aic 563、.mob 390、.equ 94、.etc 38、.str 30、.atk 28、.act 28、.skl 28、.ani 27、.lst 18、.obj 18、.ai 10、.chr 6、.map 1、.stk 3 | 几乎全是**减速减益/抗性/名称**：`[slow resistance]`（+`// 둔화`/`// 슬로우` 注释）、`[active status] \`[slow]\``、`SlowAuraMaster.ani`、`SlowDownPowerUp` 技能名；top 上下文：`slow], [freeze], [poison]...` 357 次、`slow]\` \`[confuse]\` 0` 203 次、`slow resistance] 20 20` 53 次。详见 §1.4 |
| `slowmo`（ASCII） | 1 | 1 | .act 1 | 唯一命中是 `monster/newmonsters/disguiser/mummy_ghost/action/teleport.act` 的 `[SOUND] \`MONAHUN_SLOWMOVE\` 0`——音效标签子串，非 slow motion |
| `slowdown`（ASCII） | 10 | 12 | .equ 4、.etc 4、.lst 4 | `SlowDownPowerUp` 技能/装备图标名 + `etc/finishsystem.etc` 手册注释（§2.2） |
| `timestop`（ASCII） | 6 | 10 | .act 6、.mob 2、.obj 1、.lst 1 | 怪物 Cypher 专属：`monster/newmonsters/cartel/cypher/cypher/action/timestop.act`、`cypher.mob` 注释 `` `Action/timestop.act` // 느리게 만들기 ``（使其变慢）、`CypherTimeStopEffect.obj`、`passiveobject/passiveobject.lst` 8028；是怪物动作/物件，不是引擎全局时间缩放 |
| `clear condition`（ASCII） | 3 | 6 | .dgn 6 | `.dgn [clear condition]` 块（§4.2） |
| `boss room`（ASCII） | 3 | 3 | .dgn 3 | `.dgn [boss room entrance condition]` 块头（§4.3） |
| `bossroom`（ASCII） | 2 | 4 | .str 4 | `etc/etc.chn.str` / `etc.kor.str` 的 `tutorialinfo_bossroom_42` / `dialog_bossroom_42` 教程文本 |
| `dungeon clear`（ASCII） | 1 | 6 | .etc 6 | `etc/ranksysteminfo.etc` 的 `[dungeon clear time average]` / `[dungeon clear time reduction bonus]` 表（通关时间奖励，非慢动作） |
| `kill_effect`（ASCII） | 13 | 20 | .cre 13、.ui 3、.als 2、.obj 2 | 子串命中（`skill_effect` 类），**不是**击杀特效字段 |
| `슬로우모션`（韩文 CP949） | 2 | 2 | .mob 2 | `monster/act8/congcong/congcong.mob` 与 `congcong_event.mob` 注释 `` `Action/slowaraara.act` //11 슬로우모션 ``；A12 中唯一字面「慢动作」，是动作注释，不是字段（该 `.act` 无 timescale 标签） |
| `슬로우`（韩文 CP949） | 447 | 998 | .aic 741、.skl 101、.str 45、.ai 34、.mob 29、.stk 23、.etc 3 | 绝大多数为 `.aic` 抗性注释「슬로우 내성」/ 技能名 / 文本 |
| `타임`（韩文 CP949） | 1,322 | 14,398 | .str 5418、.stk 4542、.ai 1829、.equ 1193、.skl 855、.mob 217、.act 48、.etc 41 | 通用词「时间」：技能名/冷却/文本噪声，**无时间缩放语义** |
| `느려`（韩文） | 19 | 36 | .str 19、.mob 13、.skl 3、.etc 1 | 台词/速度描述（如 `monster/bantu/labina.mob` 「50%면 느려짐」= 减速）；`etc/finishsystem.etc` 手册注释「目标比例逐渐变慢」（§2.2） |
| `천천히`（韩文） | 4 | 17 | .str 15、.skl 2 | 台词「慢慢」 |
| `클리어`（韩文） | 233 | 1,620 | .str 808、.qst 579、.dgn 145、.etc 43、.wdm 20、.twn 11、.map 10 | 文本/任务/`.dgn` 条目标题（通关）；无时间缩放 |
| `연출`（韩文，「演出」） | 17 | 32 | .lst 16、.map 9、.mob 3、.act 2、.obj 1、.als 1 | 列表注释/地图演出名；**非 slow motion / timescale 字段** |
| `사망`（韩文） | 515 | 1,399 | .mob 898、.str 247、.chr 126、.lst 73、.etc 17 | 死亡相关文本/字段值 |
| `죽음`（韩文） | 33 | 173 | .str 111、.etc 31、.lst 14、.mob 7 | 死亡文本 |
| `처치`（韩文） | 13 | 422 | .str 414、.qst 4、.lst 3、.tbl 1 | 击杀文本（任务/提示） |
| `몬스터`（韩文） | 1,332 | 3,710 | .mob 1609、.str 594、.act 313、.lst 200、.dgn 177、.qst 168、.skl 150、.map 111、.etc 96 | 「怪物」通用词 |
| `通关`（中文 GBK） | 42 | 671 | .str 577、.stk 76、.etc 17、.sd 1 | 文本 |
| `过关`（中文 GBK） | 1 | 2 | .str 2 | 文本（`etc/*.str`） |
| `演出`（中文 GBK） | 1 | 2 | .str 2 | 文本（`quest.chn.str`） |
| `击杀`（中文 GBK） | 1 | 34 | .str 34 | 文本 |

### 1.3 明确 0 命中

- **ASCII（35 项，全库 0 文件/0 次）**：`slow motion`、`slow_mo`、`slow-motion`、`timescale`、`time scale`、`time_scale`、`time dilation`、`time_dilation`、`bullet time`、`bullettime`、`slow down`、`slow end`、`slow start`、`death slow`、`die slow`、`dieslow`、`time stop`、`freeze frame`、`freeze_frame`、`game clear`、`gameclear`、`clear phase`、`clearphase`、`boss die`、`boss_die`、`dungeon ending`、`clear effect`、`clear motion`、`kill effect`、`slow effect`、`slow_effect`、`slow factor`、`slow rate`、`clearcondition`、`over clear`。
  - 说明：`time stop`（带空格）与 `timestop` 不同——前者 0，后者 6 文件/10 次（§1.2）；`slow` 与 `slowdown` 见 §1.2。
- **中文（GBK + UTF-8 双编码，17 个候选词中 13 个 0 命中）**：`慢动作`、`子弹时间`、`慢放`、`慢速`、`清房`、`清怪`、`击杀特效`、`击杀慢动作`、`通关条件`、`过关条件`、`房间清空`、`死亡特效`、`死亡演出`；命中的 4 个见 §1.2（`过关` 2、`通关` 671、`演出` 2、`击杀` 34）。
- **韩文（CP949，14 个候选词中 3 个 0 命中）**：`저속`、`게임클리어`、`방 클리어`；命中的 11 个见 §1.2。
- 语义限制：以上 0 命中只说明 **PVF 数据/文本**里不存在这些字样；**不等于客户端 EXE 没有全局时间缩放能力**（EXE 不在本卡范围，§7）。

### 1.4 `slow` 语境细分（确认是「减速异常状态/抗性」，不是时间缩放）

- `slowByExt` 全量：`.aic` 563、`.mob` 390、`.equ` 94、`.etc` 38、`.str` 30、`.atk` 28、`.act` 28、`.skl` 28、`.ani` 27、`.lst` 18、`.obj` 18、`.ai` 10、`.chr` 6、`.map` 1、`.stk` 3（合计 1,282）。
- `.act` 28 行：如 `monster/act8/angel3.act`（及同类）`[ACTIVE STATUS] \`[slow]\` 100 70 3000 60 50 // 확률, 레벨, 지속시간, 이속(%), 공속(%)`——参数是 概率 / 等级 / 持续 ms / 移动速度% / 攻击速度%，即**减速减益**；其余是动画名（`slowaraara.act`、`Slower.ani`、`Slower2.ani`、`SacrificeOfKane/Slower.ani`）。
- `.skl` 28 次：`slowheal.skl` / `slowhealex.skl`（技能名 `slow_heal_*`）、`disactivestatus.skl` 与 `cureex.skl` 的 `//ACTIVESTATUS_SLOW` 常量注释。
- `.mob` 390 次：除 `[slow resistance]`/`[slow]` 外多为技能名/文本；与 `slow motion` 无关。

---

## 2. 慢动作候选数据：`etc/finishsystem.etc`（过关「Finish System」时间轴）

### 2.1 文件与节结构

- 路径 `etc/finishsystem.etc`，53,406 字节，504 行（代码 379 / 注释 117 / 空行 8）。
- 节：`[time line]` 7 对（1 个主时间轴 + 6 个效果各 1 个）、`[effect]` 6 个（`[name]` 依次 `00` `01` `02` `03` `04` `fail`）、`[finish system success effects]` 5 块、`[finish system fail effects]` 1 块、`[finish system setup]` 1 块（行 99–106）、`[reserved var]` 1 块（行 108–118）。
- 行 99–106 `[finish system setup]`：`[possible member count]` `2 3 4`、`[finish effect select type]` `` `random` ``（注释 `` `random`, `condition`, `fix` ``）、`[fixing success effect index]` 0、`[fixing fail effect index]` 0。
- 手册通用规则（注释）：所有函数「持续时间」参数单位为毫秒；时间轴首个数值是 Finish System 开启后经过的毫秒（行 8–11 附近）。

### 2.2 「时间流速」函数定义（手册注释，行 52–54 原文）

| 行 | 原文（注释） | 释义 | 样例 |
|---:|---|---|---|
| 52 | `//	처리	Set	시간흐름비율	해당비율로 세팅한다. \`Set\` \`20\`` | 直接把「时间流速比」设为该比例 | `Set 20` |
| 53 | `//	처리	SpeedUp	지속시간,목표시간흐름비율	목표비율로 점점 빨라진다.  \`SpeedUp\` \`2000,100\`` | 在持续时间内逐渐变快，直到目标流速比 | `SpeedUp 2000,100` |
| 54 | `//	처리	SlowDown	지속시간,목표시간흐름비율	목표비율로 점점 느려진다. \`SlowDown\` \`2000,0\`` | 在持续时间内逐渐变慢，直到目标流速比 | `SlowDown 2000,0` |

- 另有手册行 82 `Shake 2000, 10, 50`（抖动时长/强度/间隔）、行 96 `RewardBuff 10000`（状态 buff）。
- **`SlowDown` 在 A12 配置的代码行（去注释后）出现 0 次**；第 54 行注释行 1 行内出现 2 次文本（函数表 + 样例）。探针口径：`slowdown.codeLines=0`、`slowdown.commentLines=1`。

### 2.3 A12 配置中实际调用（去注释代码行）

| 位置 | 行号 | 原文（去尾随空格） | 含义 |
|---|---:|---|---|
| 主时间轴 | 122 | `0 \`e_timer\` \`Set\` \`0\`` | effect_timer 流速比 = 0 |
| 主时间轴 | 123 | `0 \`o_timer\` \`Set\` \`0\`` | object_timer 流速比 = 0 |
| 成功效果 00 | 141 / 142 | `0 \`e_timer\` \`Speedup\` \`2000,100\`` / `1000 \`o_timer\` \`speedup\` \`7000,100\`` | 2s / 7s 内回到 100% |
| 成功效果 01 | 207 / 208 | 同 00 | 2s / 7s |
| 成功效果 02 | 275 / 276 | 同 00 | 2s / 7s |
| 成功效果 03 | 361 / 368 | `0 \`e_timer\` \`Speedup\` \`5000,100\`` / `1000 \`o_timer\` \`speedup\` \`9000,100\`` | 5s / 9s |
| 成功效果 04 | 433 / 435 | 同 00 | 2s / 7s |
| 失败效果 fail | 490 / 493 | 同 00 | 2s / 7s |

- 计数（大小写不敏感）：`Speedup` 12 行 = `2000,100`×5 + `7000,100`×5 + `5000,100`×1 + `9000,100`×1；`Set` 2 行；`SlowDown` 0 行。
- 结论：A12 实际做的是「**把两个演出计时器瞬间冻结到 0，再在 2/5/7/9 秒内把时间流速恢复回 100%**」；`SlowDown` 只有手册来源、A12 未用。**没有配置任何「平时 100 → 瞬间降到 X 再恢复」的慢动作**（如 Build 版 `SlowDown 2000,0` 那种调用，A12 中不存在）。

### 2.4 主时间轴（行 120–131）与成功效果 00 前段（行 139–145）

```
120 [time line]
121 0     fin_con   SetVisible   false
122 0     e_timer   Set          0
123 0     o_timer   Set          0
124 400   fin_con   SetGlowTerm  900
125 1000  fin_con   SetPos       310,340
126 1700  fin_con   SetVisible   true
127 2400  fin_con   StartScan    2000
128 2500  cut_scene MoveToInside 100
129 2500  sound     play         lightning_dance_01
130 2650  sound     play         lightning_dance_01
131 [/time line]
139 [time line]                       （成功效果 00）
140 0     finish_system UnlockCommandChecker  (空)
141 0     e_timer   Speedup      2000,100
142 1000  o_timer   speedup      7000,100
143 1500  ani_ptr   paintscreen  0, false, bottom, 1, UI/DungeonFinishSys/chn_Back1.ani, 320, 240, 0
144 1500  ani_ptr   paintscreen  0, false, cover, 1, UI/DungeonFinishSys/Finish_black_bar.ani, 130, 570, 0
145 1500  ani_ptr   paintscreen  0, false, cover, 1, UI/DungeonFinishSys/Finish_Success.ani, 130, 570, 0
```

- 成功/失败效果最后都在 `6000` 附近调用 `player_controller RewardBuff 180000`（5 次，分别属 5 个成功效果）等；失败效果（行 483–502）额外有 `0 cut_scene SetGrayScale true`、`0 cut_scene MoveToInside 0`、`0 ani_ptr paintscreen ... Finish_black_bar.ani ... Finish_Fail.ani`、`1700 player_controller FloatAnimation ...`。
- 完整 316 个时间轴行未逐行抄录；JSON 的 `finishSystem.timelineFunctions` 给出全部 17 个函数的次数与每函数前 3 条样例。

### 2.5 时间轴函数分布（全文件 7 个 `[time line]` 块内，共 316 行）

| 函数（小写） | 次数 | 作用（据名字与样例） |
|---|---:|---|
| paintscreen | 101 | 在指定 UI 坐标画动画（`UI/DungeonFinishSys/Finish_Success.ani` 等） |
| play | 94 | 播音效（`sound play 名称`，如 `lightning_dance_01`） |
| paint | 73 | 画动画（`PassiveObject/Character/*/Animation/*.ani`） |
| speedup | 12 | 演出计时器流速恢复（§2.3） |
| unlockcommandchecker | 6 | `finish_system UnlockCommandChecker`（每个效果 1 次，解除指令锁） |
| shake | 6 | `cut_scene Shake`（`500, 40, 20` 等） |
| movetooutside | 6 | `cut_scene MoveToOutside`（`300` 等） |
| rewardbuff | 5 | `player_controller RewardBuff 180000` |
| setvisible | 2 | `fin_con SetVisible false/true` |
| set | 2 | `e_timer`/`o_timer` `Set 0`（§2.3） |
| movetoinside | 2 | `cut_scene MoveToInside`（`0` / `100`） |
| floatanimation | 2 | `player_controller FloatAnimation`（表情/浮动动画） |
| setglowterm | 1 | `fin_con SetGlowTerm 900` |
| setpos | 1 | `fin_con SetPos 310,340` |
| startscan | 1 | `fin_con StartScan 2000` |
| setgrayscale | 1 | `cut_scene SetGrayScale true`（失败效果） |
| covercolor | 1 | `player_controller CoverColor 3000, 30, 30, 30, 230` |

### 2.6 作用域（保留对象）与引用者

- `[reserved var]`（行 108–118）：`stage`、`e_timer`（effect_timer）、`o_timer`（object_timer）、`cut_scene`、`fin_con`（finish_controller）、`sound`（sound_putter）、`ani_ptr`（animation_painter）、`player_controller`、`finish_system`（行 116 注释「피니시 시스템 오브젝트」）。手册还出现 `finish_controller` 的 `If, IsVisible, StartScan` 注释（行内被注释掉）。
- 作用域判断：`Set`/`SpeedUp`/`SlowDown` 只作用于 `e_timer`/`o_timer` 两个 Finish System 演出计时器；**PVF 中没有字段把「时间流速比」写到角色/怪物/世界时钟**，也没有其它文件引用这两个计时器。
- 引用者（全库扫描 `finishsystem` 字样，排除 `etc/` 两个同名文件）：仅 3 个 UI 动画——`ui/dungeonfinishsys/finish_success.ani`、`ui/dungeonfinishsys/finish_black_bar.ani`、`ui/dungeonfinishsys/finish_fail.ani`。
- 配套 `etc/finishsystemcutscene.etc`：1,934 字节，节为 `[cut scene moving point]`（`[1 players]`..`[4 players]` 各含 `[pos] srcx srcy destx desty`）与 `[cut scene image index]`（职业×成长 → 图索引 0..31 等）。
- 易混淆项：`etc/effectlevel.etc`、`etc/skillpreload.etc` 中的 `finish` 只是技能特效文件名（`.../StrongestLowKick/finish.img`、`.../MachineGunJab/finish-normal.img`、`.../HundredSword/finish_slash_circle.img`、`WaveEye/FinishEye1.ani` 等），与 Finish System 无关。全库文本类扩展名中 `finish` 命中 522 次：`.obj` 12、`.equ` 8、`.chr` 8、`.stk` 13、`.skl` 2、`.dgn` 4、`.mob` 2、`.act` 3、`.lst` 2、`.etc` 3——绝大多数是技能动作/时装/注释（`finish attack` 等）。

### 2.7 其它「慢」类命中的排除（不是慢动作数据）

| 候选 | 事实 | 判定 |
|---|---|---|
| `[ACTIVE STATUS] \`[slow]\``（`.act`） | 参数 `概率 等级 持续ms 移速% 攻速%`（`angel3.act` 等；`combat-skill-damage.md` 已确认 `+476` 索引的异常状态） | 减速减益，**非时间缩放** |
| `[slow resistance]`（`.mob`/`.aic`） | 减速抗性数值，注释「둔화」/「슬로우 내성」 | 抗性，非慢动作 |
| `SlowDownPowerUp.skl` / `SlowDownPowerUp` 图标 | 格斗家 37 号技能「강권」：给目标上减速（`skill/fighter/SlowDownPowerUp.skl`）；装备/图标/`.lst` 引用同名 | 技能名，非时间缩放 |
| `timestop`（Cypher） | 怪物动作 `timestop.act`、`CypherTimeStopEffect.obj`、注释「느리게 만들기」（使其变慢） | 怪物技能/动作，不是全局时间停止 |
| `슬로우모션`（congcong） | `congcong.mob` 注释指向 `Action/slowaraara.act`；`.act` 无 timescale 字段 | 动作注释，非数据字段 |
| `MONAHUN_SLOWMOVE` | `.act` 里的音效标签 | 非 slow motion |
| `[die effect]` | 见 §3 | 死亡特效，非慢动作 |

---

## 3. `.mob [die effect]` 取值与语义

- **覆盖**：顶层 **937 个 `.mob`** 文件、937 个字段值；另有 2 个嵌套（depth 1）：`monster/spirit/magedarkspirit.mob`、`monster/spirit/magedarkspiritex.mob`（各 line 32，值 `0 10 3`）→ **合计 939 条**，与 t5 `docs/reverse/pvf-data-fields.md` 的 939 条一致（该文按 939 文件统计口径；此处拆成 937 顶层文件 + 2 嵌套）。
- **形态**：全部 3 个整数（937/937 行 token 数 = 3）；**69 种唯一取值**。
- **语义**：字段注释 416 次原文 `죽을 때 보여줄 이펙트 지정`（指定死亡时显示的特效）；其余 2 次 `고쳐야 함`（要修）、1 次 `바꿔야 함.`、1 次 `바꿔야함`。无任何慢动作/时间缩放相关注释或字段。
- **Top 值（前 20）**：

| 值 | 次数 | 值 | 次数 | 值 | 次数 | 值 | 次数 |
|---|---:|---|---:|---|---:|---|---:|
| `0 9 0` | 66 | `0 1 1` | 66 | `0 3 1` | 61 | `0 6 0` | 61 |
| `0 10 0` | 50 | `0 10 3` | 48 | `0 1 0` | 45 | `0 21 0` | 44 |
| `0 23 0` | 38 | `0 15 0` | 34 | `0 5 0` | 32 | `0 7 0` | 29 |
| `0 4 0` | 26 | `0 3 0` | 24 | `0 14 0` | 23 | `0 2 0` | 18 |
| `0 24 1` | 16 | `0 0 0` | 16 | `1 29 2` | 14 | `0 26 0` | 14 |

- **列分布**（937 行）：col0 = `0`×907 / `1`×22 / `-1`×8；col1 top = `1`×111、`10`×105、`3`×94、`9`×75、`6`×68、`21`×50、`23`×46、`15`×35；col2 = `0`×636 / `1`×192 / `3`×48 / `2`×42 / `4`×19。
- **样例**：
  - `monster/goblin/goblin.mob`：`[die effect]  0 1 0`（任务指定样例，实测原文）。
  - `monster/act8/botticelli/botticelli.mob` line 5：`0 10 0`，注释 `죽을 때 보여줄 이펙트 지정`。
  - `monster/act8/chiefmong/chiefmong.mob` line 5：`0 14 0`，同注释。
  - 嵌套样例：`monster/spirit/magedarkspirit.mob` line 32：`0 10 3`（depth 1）。
- **推断（非实证）**：col1 的 1..29 像特效编号/档位，col0（0/1/-1）与 col2（0..4）为附加参数（开关/变体）；PVF 内没有更细的字段说明，列语义确定度 **低–中**。
- **Web 消费**：`web-client/src/data-pvf/mobParser.ts:111` 仅 `'die effect'` 字段白名单字符串；全 `web-client/src` grep `dieEffect|die_effect|die effect` 只此 1 处，**无消费**（不渲染死亡特效）。

---

## 4. 过关判定相关数据

### 4.1 `.dgn`（121 个文件）字段表（与本卡相关者）

| 字段 | sections（块/行） | files | 语义 / 备注 |
|---|---:|---:|---|
| `[map specification]` | 1,105 | 78 | 地图（房）→ `.map` id 列表；块体 `[x y]` 坐标 + 若干 mapId |
| `[start map]` | 196 | 119 | 起点房坐标（`.dgn` 与嵌套 `[maze info]` 中各一份） |
| `[boss map]` | 196 | 119 | Boss 房坐标；**25 个文件块体为 `-1 -1`（无 Boss 房）**（t3 已述） |
| `[boss map specification]` | 78 | 23 | Boss 房坐标 → 其 mapId 列表（如 `seatrainretaking.dgn`：`[boss map specification] 0 0 / 15051`） |
| `[maze info]` | 196 | 119 | 迷宫：`[size]`、`[greed]`（房型字符网格）、嵌套 `[start map]`/`[boss map]`/`[map specification]` |
| `[champion]` | 118 | 118 | 精英怪等级表（`[champion] 3 6 9 12 14` 等） |
| `[clear condition]` | 3 | 3 | 过关条件（§4.2） |
| `[boss room entrance condition]` | 3 | 3 | Boss 房进入条件（§4.3） |
| `[kill count const]` | 7 | 7 | PvP finishPoint 常数（§4.4） |
| `[clear reward item]` | 4 | 4 | 通关奖励物品（§4.4） |
| `[spawn boss index]` | 4 | 4 | 指定刷出的 Boss 索引 |
| `[boss item drop prob]` | 7 | 7 | Boss 掉落概率 |
| `[boss exp const]` | 7 | 7 | Boss 经验常数 |
| `[boss item drop list]` | 4 | 4 | Boss 掉落表 |
| `[battle spawn time]` | 7 | 7 | 战斗刷新时间（PvP 房用） |
| `[recommended level]` | 7 | 7 | 推荐等级 |
| `[cutscene image]` | 121 | 121 | 每个 `.dgn` 一行进场图索引，**不是**过场动画时间轴数据 |
| `[minimum required level]` | 121 | 121 | 进入最低等级 |
| `[basis level]` | 121 | 121 | 基准等级 |
| `[maze info]` 外其它 | — | — | `[greed]` 196/119、`[size]` 196/119（`maze info` 内）、`[tower dialog]` 140/2、`[minimap image]` 119/119、`[pathgate object]` 119/119、`[name]` 118/118、`[explain]` 118/118、`[entering title]` 116/116、`[experience increasing point]` 114/114、`[seal door map index]` 103/57、`[seal door pos]` 103/57、`[special passive object item]` 69/65、`[hell dungeon]` 64/57、`[escape hell]` 63/21、`[hit count]` 58/57、`[seal door appear rate]` 58/57、`[event monster]` 56/56、`[worldmap info]` 47/47、`[coin limit]` 20/20、`[tower max clear item num]` 2、`[tower high skill initial cool time]` 2、`[tower high skill initial cool time rate]` 2 |

- 全部 121 个 `.dgn` 的标签中**没有** `slow`/`finish`/`end`/`clear phase` 类字段；`boss map` / `cutscene image` / `clear reward item` 等是唯一相关项。

### 4.2 `[clear condition]`（全部 3 文件，唯一明确的过关条件数据块）

| 文件 | 块体（原文） | 说明 |
|---|---|---|
| `dungeon/act8/seatrainretaking.dgn` | `[clear map] 15051 1` | 清掉地图 15051（与同文件 `[boss map specification] 0 0 / 15051`、`[boss map] 0 0` 对应）1 次 |
| `dungeon/village/moonlightpub/aganzo.dgn` | `[clear map] 16030 1` | 清掉地图 16030（同文件 `[boss map specification] 0 0 / 16030`）1 次 |
| `dungeon/village/gbl/gbl_branchofarad.dgn` | `[destroy object] 8500 4` | 破坏对象 8500，数量 4（同文件 `[boss map specification] 0 0 / 13059`） |

- 子标签分布：`clear map` 2、`destroy object` 1。语法 `[子条件] 编号 数量`。
- 覆盖：3/121 个 `.dgn`（2.5%）。**Java 与 `scripts-ch12` 均 0 命中**（`clear condition`/`destroy object` 无消费；`quests.js` 的 `[clear map]` 是任务目标文本，不是 `.dgn` 块），未被服务端消费，无运行时实证 → 语义确定度 中–高（字段字面 + 3 样例 + 与 `[boss map specification]` 的 id 对应）。

### 4.3 `[boss room entrance condition]`（全部 3 文件）

| 文件 | 块体（原文行） | 解析 |
|---|---|---|
| `dungeon/act4/darkelfcemetary.dgn` | `` `[hunt monster]` `` / `4` / `50073 1 1` / `50074 1 1` / `50075 1 1` / `50076 1 1` | 条件类型 `hunt monster`；数量 4；4 种怪（id 50073–50076）各出现 1 只、需击杀 1 只 |
| `dungeon/act4/shadowmaze.dgn` | `` `[hunt monster]` `` / `1` / `50097 1 1` | 1 种怪 50097，出现 1 需杀 1 |
| `sample/dungeonsample.dgn` | `` `[hunt monster]` `` / `2` / `31 1 1` / `22 1 1` | 2 种怪 31、22，各出现 1 需杀 1 |

- 原文注释（`shadowmaze.dgn` / `dungeonsample.dgn`）：块头 `// 보스방 입장 조건`（Boss 房进入条件）；第一行 `` `[hunt monster]` `` 注释 `// 몹을 잡아라!!!! (일단 이것뿐.. 나중에 확장가능)`（抓怪！目前只有这个，日后可扩展）；数量行 `// 몹의 개체수..`（怪数量）；各行 `// 몹인덱스 등장수 잡아야할수`（怪索引 / 出现数 / 需击杀数）。
- 语法：`` `[hunt monster]` `` → 一行数量 → 每行 `怪物id 出现数 需击杀数`。
- **Java 与 scripts-ch12 均 0 命中**（未消费）；`.map` 中 0 命中；web 不解析。确定度 中–高。
- 注：`darkelfcemetary.dgn` 块体后紧接 `[name]`/`[explain]`/`[event monster]`/`[hell dungeon] 1` 等，探针只取前 14 行，块末以空行结束（块内无 `[/boss room entrance condition]` 闭合标签）。

### 4.4 其它 `.dgn` 结算/奖励字段与 `dungeon.lst`

- `[kill count const]`（7 文件）：`dungeon/village/grim_low/grim02.dgn`、`grim03.dgn`、`grim04.dgn` = `0`；`dungeon/warroom/grenselos20-30.dgn`、`grenselos30-40.dgn`、`grenselos40-50.dgn` = `0.0005`；`sample/dungeonsample.dgn` = `500`。注释原文（`grenselos20-30.dgn`）：「플레이어끼리 죽이고 죽였을때 finishPoint 계산상수」（玩家互杀时 finishPoint 计算常数）→ **PvP 评分常量，非慢动作**。
- `[clear reward item]`（4 文件 4 块）：样例 `dungeon/towers/chn_event_01.dgn`：
  ```
  [clear reward item] // 클리어할 때 보상 아이템   （通关时奖励物品）
  // 아이템 인덱스, 개수                          （物品索引, 数量）
  2680440 1
  [/clear reward item]
  ```
- `[boss map]` 中 `-1 -1` 的有 25 文件（无 Boss 房；t3 已述）。
- `dungeon/dungeon.lst`：**106 条**，id 范围 1..20024（含 3503）；首 3 条 `1 Act1/Lorien.dgn`、`2 Act1/LorienInside.dgn`、`3 Act1/MirkWood.dgn`；末 3 条 `20023 VillageAttack/WestCoast_org_Ultimate.dgn`、`20024 VillageAttack/WestCoast_Magic_Ultimate.dgn`、`3503 Act5/Counterattackarea.dgn`。语法 `id `路径`` + 可选 `// 名称` 注释；是副本 id → `.dgn` 注册表。

### 4.5 `.map`（2,111 个）

- `[type]` 值（2,111 个全部有 type）：`` `[normal]` `` 1,894、`` `[boss]` `` 211、`` `[dummy]` `` 3、`` `[closeback]` `` 2、`` `[normal]` or `[boss]` `` 1。
- 源码级 `[boss]` 出现 **438 行**（去注释后）：`[type]` 行 212（211 个 boss + 1 个 or）、`[monster]` 块内 200、`[ai character]` 块内 26。其中 `[monster]` 块内 `[boss]` 在非 `sample/` 地图中为 **199 行**（与 t3 的 199 一致；200 含 `sample` 1 行）。
- `[monster]` 行样例：`map/sunderlandpoison/b801.map | 5004 1 0 775 254 0 1 1 \`[fixed]\` \`[boss]\``——行尾标记 `` `[boss]` `` 表示该怪为 Boss（服务端 `applyDungeonChampions`/role=3 依据）。
- `[dungeon]` 块：1,896 文件有；值 top：`6`×82、`15`×69、`4`×65、`12`×58、`61`×53、`16`×50、`11`×49、`8`×48、`13`×45、`3`×41（地图归属副本 id）。
- `.map` 中 `[boss room entrance condition]` **0 命中**、`[clear condition]` 0、无 slow/timescale 字段。

### 4.6 `.act`（8,933 个）、`.skl`（1,351 个）、`.mob`（1,134 个）与全局 `.etc` 的排除项

- `.act`：**无** `[slow motion]`/`[TIME SCALE]` 标签。时间/速度类标签（全部命中，按行数）：

| 标签 | 行数 | 文件数 | 语义（样例） |
|---|---:|---:|---|
| `[set speed]` / `[/set speed]` | 1,720 / 1,716 | 890 / 888 | 行为内位移速度：`[X AXIS] -600`、`[X AXIS] -150`、`[X AXIS] 0`（`cannonattack.act` 等） |
| `[check time]` | 1,034 | 249 | 每 N ms 检测一次（`proc.act` 4000 `//시간 마다 체크`） |
| `[move speed]` | 82 | 77 | 移动速度 |
| `[change time]` | 78 | 72 | 颜色/尺寸渐变时长（`casting_boom.act` 500，`sizebig.act` 1000） |
| `[life time]` | 76 | 70 | 附着存在时长 |
| `[summon time]` | 65 | 29 | 召唤时长 |
| `[attack speed]` | 39 | 39 | 攻速 |
| `[zspeed]` | 18 | 15 | Z 速度 |
| `[time]` | 13 | 13 | 下落/演出倒计时（如 `[TIME] 4000 //낙하 시간`） |
| `[cast speed]` | 9 | 9 | 施法速度 |
| `[character cooltime reset]` | 2 | 2 | 冷却重置 |
| `[xspeed]` | 2 | 2 | X 速度 |
| `[charged time]` | 2 | 1 | 蓄力时长 |
| 其它 slow 命中 | 28 行 | — | 见 §1.4（`[ACTIVE STATUS] [slow]` 减速减益、动画名） |

- `.skl`（1,351 个）：`slow` 字样 28 次（技能名 `slowheal/slowhealex`、`disactivestatus.skl`/`cureex.skl` 的 `//ACTIVESTATUS_SLOW`、`SlowDownPowerUp.skl`）；`finish` 2 文件（`suplex.skl`/`suplexex.skl` 注释 `finish attack 시 맞는 offsetX`）；候选键仅 `[casting time]`（363 行 / 288 文件）。**无时间缩放/演出字段**。
- `.mob`（1,134 个）：无 `[boss]`/`[named]` 键；`[king]` 725、`[hero]` 695（AI 难度段，t96）、`[common champion drop item]` 788、`[super champion drop item]` 22、`[common champion elemental property]` 280。Boss 身份由 `.dgn [boss map]` + `.map` 行 `[boss]` 决定（t3）。
- 全局 `.etc`：
  - `etc/etcparameter.etc`（54,067B）：`slow` 0、`finish` 0、`clear` 0。
  - `etc/serverparameter.etc`：`slow` 0、`finish` 0、`clear` 4 行——`[clear exp bonusrate] 1.0`、`[clear rank exp bonusrate] 0.05 0.1 0.15 0.2 0.3 // B -> SSS`、`[clear count for revenge ticket]` 块。
  - `etc/ranksysteminfo.etc`：`slow` 0、`finish` 0、`clear` 4 行——`[dungeon clear time average]`、`[dungeon clear time reduction bonus]` 块（t3 已引用的评分表）。
  - → 全局 `.etc` 无慢动作/时间缩放参数；`clear` 是通关经验/时间奖励。

### 4.7 服务端消费现状（与 t3 一致，只读 grep）

- Java `com.dnfcn.server.pvf.catalog.DungeonCatalog.java` 解析 `.dgn` 的 `[start map]` / `[boss map]` / `[boss map specification]` / `[map specification]` / `[champion]`（行 143–144、185–186 等；`DungeonDef.java:34–38`）。
- `[clear condition]` / `[clear map]`（`.dgn` 块）/ `[destroy object]` / `[boss room entrance condition]` / `[kill count const]` / `[clear reward item]`：Java 与 `src/main/resources/scripts-ch12` 均 **0 命中**（未消费）。
- `scripts-ch12/lib/dungeon.js`：`BOSS_DIE_RANK_REQ: 31`（行 23）、`CLEAR_REWARD: 35`（行 25）；状态 `bossKilled` / `clearSent`；`0:31` 由 Boss 房清空（或无 Boss 房时全清）触发（`combat.js:125-153`、`settlement.js`，t3 §6/§8.13）。`0:34`/`0:35` 由服务端据 `etc/ranksysteminfo.etc` 结算（t3）。
- web 端见 §6。

---

## 5. 与既有文档的交叉核对

| 既有文档 | 已有结论 | 本卡补充 / 差异 |
|---|---|---|
| `docs/reverse/monster-dungeon-ai.md`（t3） | Boss 判定：`.map [monster]` 行 `` `[boss]` `` → role=3，`.dgn [boss map]` 定 Boss 房，Boss 房清空/无 Boss 全清 → 服务端 `0:31`；`0:34`/`0:35` 结算；Web 差距（sendPlayResult 旧格式、无 case 34、role>=4 判 Boss）；`[boss map]` 有 `-1 -1` 无 Boss 房 | 本卡补充 t3 **未覆盖**的 `[clear condition]`（3）、`[boss room entrance condition]`（3）、`etc/finishsystem.etc`（53,406B / 316 时间轴行）；t3 的 199 个非 sample `[boss]` 行、`-1 -1` 25 文件与本卡一致；`[clear condition]` 在 t3 未出现（`crossRefs` false） |
| `docs/reverse/pvf-data-fields.md`（t5） | `die effect` 939 条（939 文件口径） | 一致：本卡拆为 937 顶层文件/937 值 + 2 嵌套值 = 939；补充 69 种取值、Top 值、列分布、416 次注释原文 |
| `docs/reverse/combat-skill-damage.md` | `[active status]` + `[slow]` 等为异常状态（`+476` 索引、`+180`/`+156` 表）；hitStop 默认 60 不是 PVF 数据 | 一致：`.act [ACTIVE STATUS] [slow]` 参数为 概率/等级/持续/移速%/攻速%；web `hitstopTicks` 是命中顿帧（§6） |
| `docs/reverse/audio-assets-inventory.md`（t133） | 音效/监听盘点，未涉及 finish system | `crossRefs.audio-assets-inventory.md.finish_system` = false；无冲突。finishsystem 的 `sound play`（94 行）使用 `lightning_dance_01` 等标签，属 t133 的 audio.xml 体系，本卡未展开 |
| `docs/verify/t135/*`（`.skl` 表现字段） | `.skl` 无慢动作/演出字段 | 本卡复核 `.skl` 1,351 文件：slow 28 次皆技能名/状态名，候选键仅 `[casting time]`（363 行/288 文件），无冲突 |

---

## 6. 与 Web 的差距（只读对照，未改任何 web 源码）

| Web 位置 | 现状 | 对照 PVF / PC 数据 |
|---|---|---|
| `web-client/src/dungeonEngine.ts:1172` | `public clearPhase: 'fighting' \| 'boss_dying' \| 'summary' \| 'cards' = 'fighting'` 手写状态机；`:1375` 重置为 `'fighting'` | PVF 无 `clearPhase`（全库 0 命中）；PVF 有 `etc/finishsystem.etc` 演出时间轴与 `.dgn [clear condition]/[boss room entrance condition]`，web 均未消费 |
| `dungeonEngine.ts:1970-1985 onBossDiedRankReq` | 0:31 → `clearPhase='boss_dying'`；本地按 `killCount*420 + maxCombo*185 + techRate*42 - hitTakenCount*140 + 3200`（下限 2600）算 rawScore/rankCode（8000/6000/4500/3000 门槛 → 105/95/85/70/55），发 `sendPlayResult` | t3 已证服务端要求 1:49 的 A12 格式（`body[0]` 0..100）；本卡无新增（`hitstop` 无关） |
| `dungeonEngine.ts:1987-1996 onDungeonClearReward` | 0:35 → `clearPhase='summary'`，`autoFlipTimerMs` 等 | t3 已证 `1:73` 回包/3950ms 自动翻牌/60s 回城由服务端驱动 |
| `dungeonEngine.ts:1998-2000`、`:2116 enterCardFlipPhase` | → `clearPhase='cards'` | 同上 |
| `dungeonEngine.ts:2020 aliveMonsterCount` | `state !== 'dead' && hp > 0` 计数（清房判定用） | PVF 无此函数；`[kill count const]` 是 PvP 常量，非清房条件 |
| `web-client/src/a12Client.ts:1468-1470 case 31` | `cb.onBossDiedRankReq?.()` | 与 `dungeonEngine.ts:1970` 对应 |
| `web-client/src/a12Client.ts:1482-1516 case 35` | 解析 `baseExp, rankExp, ... freeItemId/freeCount/freeBonusGold, goldCardCost, clearMs` 并回调 `onDungeonClearReward` | t3 已述；`clearMs` 已读，但 rank 显示用本地值（t3） |
| `a12Client.ts` | **无 `case 34`**（t3 已列） | 0:34 未处理 |
| 全 `web-client/src/**/*.ts` | `slowMo\|slowMotion\|timeScale\|timeDilation\|bulletTime` **0 命中**；`\bslow\b` **0 命中** | PVF 同样无这些文本（§1.3）；web **无任何慢动作/时间缩放消费** |
| `web-client/src/data-pvf/mobParser.ts:111` | `'die effect'` 在字段白名单；全 `src` grep `dieEffect\|die_effect\|die effect` 只此 1 处 | 未消费 `.mob [die effect]`（死亡特效） |
| `dungeonEngine.ts:1109 hitstopTicks`、`:5120` / `:5304` `hitstopTicks = Math.max(...)` | 命中顿帧（hitstop） | 与慢动作无关；`combat-skill-damage.md` 已证 hitStop 默认 60 非 PVF；PVF 无 slow motion/timescale |
| `.dgn` 解析 | web 未解析 `[clear condition]` / `[boss room entrance condition]` / `[kill count const]` | 本卡 §4.2–4.4 |
| `etc/finishsystem.etc` | web 无 finish system 实现 | 本卡 §2 |

---

## 7. 确定度与未决事项

| 结论 | 确定度 | 依据 |
|---|---|---|
| 全库无 `slow motion`/`timescale`/`time dilation`/`bullet time`/`freeze frame`/`clearphase` 等文本 | **高** | 205,111 条全字节扫描（§1.3，35 项 0 命中） |
| `slowmo` 仅 `MONAHUN_SLOWMOVE`；`슬로우모션` 仅 congcong 动作注释 | **高** | 命中上下文唯一（§1.2、§2.7） |
| `etc/finishsystem.etc` 定义 `Set`/`SpeedUp`/`SlowDown` 时间流速函数 | **高** | 行 52–54 原文（§2.2） |
| A12 配置 `SlowDown` 0 次调用；实际为 `Set 0` + `Speedup 2000/5000/7000/9000,100` | **高** | 316 时间轴行统计（§2.3、§2.5） |
| 该时间流速仅作用于 Finish System 演出计时器（非世界/角色/怪物） | **中** | PVF 中无其它引用与字段；作用域判断基于保留对象与引用者（§2.6） |
| `finish_system` 的触发时机（0:31 / 0:34 / 0:35 哪一步、客户端本地还是服务端驱动） | **未定** | PVF 数据中不可见；需 EXE 反汇编（本卡范围外） |
| `.mob [die effect]` 是死亡特效、非慢动作 | **高** | 416 次注释原文「죽을 때 보여줄 이펙트 지정」+ 无时间语义字段（§3） |
| `die effect` 三列各列语义（col0 0/1/-1、col1 1..29、col2 0..4） | **低–中（推断）** | 只有 3 个整数的统计与注释，PVF 无列说明（§3） |
| `[clear condition]` 语义（clear map id 数量 / destroy object id 数量），未消费 | **中–高** | 原文字段 + 3 样例 + id 与 `[boss map specification]` 对应；无运行时实证（§4.2） |
| `[boss room entrance condition]` 语义（`[hunt monster]` + 数量 + id/出现数/需杀数），未消费 | **中–高** | 原文注释 + 3 样例；无运行时实证（§4.3） |
| 服务端 Boss 判定 / `0:31` / `0:34` / `0:35` 链路 | **高** | 引用 t3 §6/§8.13 + 本卡 grep（§4.7） |
| Web 无慢动作实现、无 `case 34`、未消费 die effect / clear condition | **高** | 源码只读 grep + 行号（§6） |

**未决项（需后续任务）**：
1. 客户端 `DNF.exe` 是否在 Boss 死亡瞬间 / `0:31` 收到后 / 结算时执行全局慢动作（时间缩放）？PVF 数据侧**无证据**（35 个关键字 0 命中、`SlowDown` 无调用）；结论只能到「PVF 数据无此配置」，不能到「PC 客户端无此行为」——需 EXE 反汇编（t3 的 IDA 资产可复用）。
2. `finish_system` 的启动点与 `0:35` 的先后关系；`etc/finishsystem.etc` 是否由客户端本地在收到结算时执行。
3. `[clear condition]`/`[boss room entrance condition]` 在原版服务端是否被消费（本仓库 Java/JS 0 命中，疑为旧版/预留字段）。

---

## 8. 产物与复核

| 文件 | 说明 |
|---|---|
| `docs/reverse/pvf-clear-slowmotion-inventory.md` | 本报告 |
| `docs/verify/t150/probe_t150.py` | 结构解析 + web 对照 + 交叉核对探针（`py_compile OK`） |
| `docs/verify/t150/_kwscan.py` | 全库关键字扫描脚本（205,111 条目 / 141.5MB / 211.3s） |
| `docs/verify/t150/_kwscan.json` | 关键字扫描原始命中 + `slow` 上下文/扩展名分布 |
| `docs/verify/t150/clear-slowmotion-inventory.json` | 结构化结果（51,172 字节；sha256 `00B1ED5AB7F6415EDFB9F56E8F5E5FF6154409930D446E7DE55B4D67C07A6A4B`，连续两次一致） |

复核命令：
```powershell
$py = 'C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe'
& $py -m py_compile docs/verify/t150/probe_t150.py
& $py -X utf8 docs/verify/t150/probe_t150.py --out docs/verify/t150/clear-slowmotion-inventory.json
# 关键计数：keywordScan 205111/141532819/211.3；finishSystem timelineRows 316、slowdown code 0/comment 1；
# dieEffect 937 顶层 + 2 嵌套 = 939、69 唯一；dgn 121、clearCondition 3、bossRoomEntrance 3、bossMapMinusOne 25；
# map type boss 211、[boss] 行 438（type 212 + monster 200 + ai character 26）；web timeScale 0、slow 0
```
