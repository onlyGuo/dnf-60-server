# PC A12 过关判定与过关/击杀慢动作（t149）：DNF.exe 侧证据

> 触发：用户 2027-01-02 17:0x 问「还有过关判定 你看看客户端是怎么做的，并且过关击杀慢动作客户端是怎么处理的」。
> 范围：本文是**证据侧 A（IDA 反编译）**——用 `analysis/ida/DNF.exe.i64` 的临时副本（见 §9）无头反编译 `DNF.exe` + 真实 `Script.pvf` 原文；协议/服务端结论引用 t3（`docs/reverse/monster-dungeon-ai.md`）与 t8（`docs/reverse/protocol-boundary.md`）。只读分析，未改产品源码/测试/dist/Java/game-files/PVF。
> 证据等级：**[IDA] 高** = 反编译伪代码/常量直接证实；**[IDA] 中** = 由调用形态/字符串推断；**[PVF] 高** = 真实 PVF 原文；**[t3/t8]** = 既有文档已证；**[待证]** = 静态不可得，需 t4/t97 动态验证。
> 产出：`docs/reverse/t149_work/`（脚本 + probe1..7.txt + 分析产物）。

---

## 0. 结论（TL;DR）

1. **过关判定（客户端）——客户端只做本地「清房/开门」与 UI；结算/评分/通关权威在服务端。**
   - 既有 t3/t8 结论：普通房 **最后一只怪 `0:38` 后客户端本地开门**（`aliveMonsterCount()==0` → 可发 `1:48 MOVE_MAP`），A12 服务端**不发 `0:225`**（`0:225` 实为祭坛 START_MAP）；**Boss 房清空由服务端判断** → 服务端发 `0:31` 请求评分 → 客户端发 `1:49 SET_PLAY_RESULT` → 服务端回 `0:34 PLAY_RESULT` + `0:35 CLEAR_REWARD` → 客户端 `1:72 SCORE_SCROLL_STATE` → `1:73 CARD_SELECT_RIGHT_STATE` → `1:74 SELECT_CARD` 翻牌。**[t3/t8] 高**
   - 本轮 IDA 侧：`DNF.exe` 中**没有** `PLAY_RESULT`/`SET_PLAY_RESULT`/`CLEAR_GATE`/`SCORE` 等协议名字符串（这些是数字协议号 49/72/73/74 与脚本侧命名）；但能定位到结算/翻牌的 UI 类 RTTI：`CNRDPlayDungeonResultWindow`（vftable `0x12f0194`，37 项）、`CNRDResult`（`0x12eb870`）、`CNRDReward`（`0x12ec7bc`）、`CNCommonResultReward`（`0x12eb6dc`）、`CNRDSelectCardProviderWindow`（`0x12f44ec` 翻牌）。**`CNRDDungeon`**（`0x10d000c`，vt[0]=`0x4c40e0` 2398B）是副本管理对象，其 vtable 方法反编译见 `probe3.txt`（未见直观的「清房判断」字面；判定可能在 `.tvmp` 段或数据层）。**[IDA] 高（类/窗口）/ [IDA] 中（判定本体未静态定位）**
   - 结算窗口方法（`probe3.txt`）：`sub_C48590`/`sub_C48600`（`vtable+84` 关闭窗口；随后若 `(*dword_187F25C)+1712 < 100` 则 `sub_B33460(*(this+4), 74, 0, 0)` — 参数含 74，疑似触发 `1:74`/某 UI 消息，[待证]）；`sub_C486E0` 画结果列表（遍历 56B 条目，`sub_E5C0A0(90)` 颜色、`sub_E83530/sub_E83440` 绘字）；`sub_C48820` 为结果行设置文本（`i` 1/2/3/4 → 颜色 146/147/148）。这些是**客户端 UI 展示**，不是通关判定。
   - `CNRDPlayDungeonResultWindow` 与 `CNRDSelectCardProviderWindow` 的 vtable 方法表见 `rtti1.txt`（各虚函数地址）。**[IDA] 高**

2. **慢动作（时间缩放）——DNF A12 客户端没有找到「全局 timeScale/time dilation」；真正存在的是 `etc/finishsystem.etc` 的「Finish 系统」时间流速比（effect_timer/object_timer 的 `Set`/`Speedup`/`SlowDown`）。**
   - 全库字符串/函数名搜索 `slow|slow motion|dilation|timescale|time scale|bullet time|slowmo|time rate|GameSpeed|SpeedScale` 等：只有 `SlowAura` 系技能类、`CNGunnerBullet` 等子弹类、`rng/slow_poll_request` 等无关命中；**没有任何 slow motion/time scale 的字符串/函数名**。**[IDA] 高（搜索无命中）**
   - `etc/finishsystem.etc`（真实 PVF，53,406 B）：**Finish 系统**的时间线脚本。保留变量 `effect_timer`（`e_timer` 效果绘制计时器）、`object_timer`（`o_timer` 对象绘制计时器）、`cut_scene`、`finish_controller`、`sound_putter`、`animation_painter`、`finish_system`、`player_controller`；手册明确定义：
     - `effect_timer`/`object_timer`：`Set 지속시간?` → `Set <시간흐름비율>`（**设置时间流动比**，例 `Set 20`）；`SpeedUp <지속시간>,<목표시간흐름비율>`（例 `SpeedUp 2000,100`，在 2000ms 内逐渐加速到目标比）；`SlowDown <지속시간>,<목표시간흐름비율>`（例 `SlowDown 2000,0`，逐渐减速到目标比）。**[PVF] 高**（原文行 51-54）
     - 全局 `[time line]`（行 120-131）：`0 e_timer Set 0`、`0 o_timer Set 0`（进入 Finish 时**把时间流速置 0**）→ 成功效果时间线（行 139-195）：`0 e_timer Speedup 2000,100`（**2000ms 内 0→100**）、`1000 o_timer speedup 7000,100`（1000ms 后开始，**7000ms 内 0→100**）、`fin_con StartScan 2000`、`cut_scene MoveToInside 100`（2500ms）、`cut_scene Shake 500,40,20`（2810ms）、`cut_scene MoveToOutside 300`（3650ms）等，以及 `ani_ptr paintscreen`（`UI/DungeonFinishSys/Finish_black_bar.ani`/`Finish_Success.ani` 等）与 `sound play`。
     - 失败效果（行 483-502 附近）：`cut_scene SetGrayScale true`、同样 `e_timer Speedup 2000,100`、`o_timer speedup 7000,100`。
   - `SlowDown`/`SpeedUp` 在 `DNF.exe` 里只作为 UTF-16 子串出现在别处（`ATSlowDownPowerUp.eq` 文件名与 `AttackSpeedUpEffect%d.ani`，`0x11d2b98`/`0x11d233a`），**没有直接 xref、没有 dword 指针引用**——脚本解释器按字符串名动态查找（或字符串运行时解密），**Finish 系统的执行器/解析函数本轮未能静态定位**。**[IDA] 中/[待证]**
   - 时间源/主循环侧（排查有无全局倍率）：`timeGetTime` 966 处 xref、`GetTickCount` 205、`QueryPerformanceCounter` 29、`GetSystemTimeAsFileTime` 10（`probe2.txt`）。`sub_46B0A0`（0x46B0A0，815B）是一处帧率/耗时统计主函数：每 ≥100ms 计算 `(flt_181C3E4 * flt_10C99B4) / (timeGetTime()-dword_181C3E0)` 的比率 `flt_181C3EC`，用 `flt_181C3D8`（初始 1.0、上限 `flt_10C8D88=1.0`）做限速；`sub_38DDDA0`（主循环 tick）用 `timeGetTime` 记录当前时间并驱动各种定时器对象（`sub_E78270/E78350/E782D0`，CSafeInt 保护的计时器）——**这些是帧率/计时基础设施，没有看到任何由游戏事件（Boss 死/清房）触发的全局时间倍率变量**。**[IDA] 高（机制）/ [IDA] 中（无慢动作全局倍率）**
   - `CNSpeedControl`/`CNSpeedControlByTime`（RTTI，vftable `0x10dbd3c`/`0x130cecc`）：是**移动速度/攻速类的速度控制**（`sub_64AA10` 直接读写角色速度槽 `+8520/+8528` 并 `vtable+1372` 设轴速，`sub_649B30` 按时间差值 `this[38]*this[35]/100` 调值），**不是时间缩放**。**[IDA] 高**
   - 因此：**A12 客户端里广泛存在的「击杀/终结慢动作」来自 Finish 系统（`etc/finishsystem.etc`）的时间流动比**（effect_timer/object_timer 的 `Set 0` → `Speedup` 回到 100），**不是全局游戏时钟缩放**；其触发条件/是否用于「过关击杀」需动态确认。**[PVF] 高 / [IDA] 待证**

3. **与 web 现状对照**：web 无任何 slowMo/timeScale 代码（grep 全库 0 命中）；`dungeonEngine.ts` 用 `clearPhase: 'fighting'|'boss_dying'|'summary'|'cards'`（L1172）、`onBossDiedRankReq` L1970（本地算 rawScore、发 1:49）、`onDungeonClearReward` L1987（收 0:35→summary，发 1:72，`autoFlipTimerMs=1500`）、`enterCardFlipPhase` L1998（发 1:73）、`aliveMonsterCount()===0`（L2445-2450）本地开门；主循环固定 `STEP_MS=1000/60`、`fixedStep(STEP_MS)`（`main.ts:2152-2165`）。**差距：① 完全没有 Finish/慢动作演出；② 没有任何时间流量比/时间缩放；③ 清房开门是本地 alive count 判定（与 t3 客户端侧一致）但 0:34 未解析（W-DG-03）；④ 结算 UI 以本地 rank 显示（t3 §8.6/8.15）。**

---

## 1. 本轮 IDA 证据清单（`docs/reverse/t149_work/`）

| 文件 | 内容 |
|---|---|
| `t149_ida_probe1.py` → `probe1.txt` | 慢动作关键字字符串（21 条，全是 SlowAura/Bullet 等无关 RTTI）；过关/结算/翻牌/评分 59 条字符串（结算窗口 RTTI 类名）；函数名关键字仅 `clear@ios_base`/`islower` |
| `t149_ida_probe2.py` → `probe2.txt` | 时间导入 xref（timeGetTime 966、GetTickCount 205、QueryPerformanceCounter 29、GetMessageTime 等）；RTTI 类 `CNRDPlayDungeonResultWindow`/`CNRDResult`/`CNRDDeathTowerResult`/`CNRDPVPResult`/`CNRDBloodWarResult`/`CNRDWarRoomResult`/`CNRDReward`/`CNCommonResultReward`/`CNRDSelectCardProviderWindow` 的 type descriptor |
| `t149_rtti.py` → `rtti1.txt`、`rtti2.txt`、`rtti_names.txt` | 静态 PE RTTI 解析：各结算/翻牌/副本类的 vftable 与虚函数表（`CNRDPlayDungeonResultWindow` vftable `0x12f0194`、`CNRDSelectCardProviderWindow` `0x12f44ec`、`CNRDResult` `0x12eb870`、`CNRDReward` `0x12ec7bc`、`CNCommonResultReward` `0x12eb6dc`、`CNRDDungeon` `0x10d000c`、`CNSpeedControl` `0x10dbd3c`、`CNSpeedControlByTime` `0x130cecc`）；RTTI 类名含 Dungeon/Result/Slow/Time/Speed/Clear/Card/Reward 的清单 |
| `t149_ida_probe3.py` → `probe3.txt` | 反编译 `CNRDDungeon` vt0 `sub_4C40E0`（0x4C40E0，2398B）与 vt2 `0x49D760`；结算窗口 `sub_C486E0`/`sub_C48590`/`sub_C48600`/`sub_C48820`；时间源 `sub_401940`、`StartAddress 0x401FC0`、`sub_43E730`、`sub_4603C0`、`sub_460430` |
| `t149_ida_probe4.py` → `probe4.txt` | 帧间隔/时间对象：`sub_401280`（0x401280，925B）、`sub_E78270`（取当前时间，CSafeInt 位标志）、`sub_E78350`、`sub_E782D0`、`sub_E7CDE0`、`sub_E78240/E78260`、`sub_38DDDA0`（tick）、`sub_4607F0`（状态机）；`flt_10B27F8=0.2` |
| `t149_ida_probe5.py` → `probe5.txt` | `SlowDown`/`SpeedUp`/`speedup` 的 xref 结果（均 0）——证明不是直接引用 |
| `t149_ida_probe6.py` → `probe6.txt` | `CNSpeedControl`（vt 0x64AA10、0x5660C0、0x560750、0x5D7590 等）与 `CNSpeedControlByTime`（0x649B30/0x649BC0/0x649BF0/0x64ED70）反编译——是移动/速度控制，不是时间缩放 |
| `t149_ida_probe7.py` → `probe7.txt` | 帧时间常量（`dbl_10B26D0`=1.192e-7、`dbl_10B26D8`=-1.0、`flt_10C3094`=4294967296.0）；`sub_4603C0`/`sub_460430`/`sub_46B0A0`/`sub_D61E80`/`sub_D899F0` 与 xref |
| `finishsystem_scan.txt`、`finishsystem_99_200.txt` | `etc/finishsystem.etc` 结构（504 行 / 38 个 bracket 段）、`Set`/`Speedup`/`SlowDown` 全量行、setup/time line/效果段原文 |

未改动 `analysis/ida/` 原库与既有文档；`docs/reverse/t149_work/DNF.exe.i64`（683 MB 临时副本）与日志用完已删。

---

## 2. 过关判定（客户端侧）细节

### 2.1 协议/服务端侧（t3/t8 已证，作交叉）

| 环节 | 归属 | 证据 |
|---|---|---|
| 普通房清空 → 本地开门 | **客户端本地**（`aliveMonsterCount()==0`） | t3 §8.11；`dungeonEngine.ts:2445-2450`；服务端 `combat.js:150-152` 不发 0:225（A12 0:225 仅祭坛） |
| 玩家走进门 → `1:48 MOVE_MAP` | 客户端发；服务端 `adjacent()` 校验 → `1:48 {1}` + `0:29` | t3 §2/§7 |
| Boss 房清空 → `0:31` 请求评分 | **服务端**（Boss 房清空 / 无 Boss 房全清；Boss 死服务端清屏） | t3 §8.5/§8.6；`combat.js:125-153` |
| 评分上报 `1:49 SET_PLAY_RESULT` | **客户端**（收到 0:31 后）回传实时评分 `body[0]` 0..100 | t3 §8.5；t8 §2.3/§5；`settlement.js:151-181` |
| `0:34 PLAY_RESULT` + `0:35 CLEAR_REWARD` | **服务端**（评级/用时/时间奖励/分数 + 免费/黄金卡） | t3 §7.4；`settlement.js:213-242` |
| `1:72 SCORE_SCROLL_STATE`、`1:73 CARD_SELECT_RIGHT_STATE`、`1:74 SELECT_CARD` | 客户端 UI 握手（summary 显示分数→翻牌） | t3 §7.3；`settlement.js:320-419` |
| 翻牌结果（free/gold 0..3）与 60s 自动回城 | 服务端 roll（`settlement.js`） | t3 §7.3 |

→ **「过关判定」的权威在服务端**（Boss 房清空后用 `0:31` 询问、`0:34`/`0:35` 下发）；**客户端只负责本地「清房→门可走」与 UI**。**最后一击/Boss 死亡**：`0:38` 到达后客户端移除怪物；Boss 死亡后**服务端**清屏并发 `0:31`。**[t3/t8] 高**

### 2.2 本轮 IDA 侧：结算/翻牌窗口类（[IDA] 高，UI 层）

RTTI（`rtti1.txt`）：
- `CNRDPlayDungeonResultWindow`：vftable `0x12f0194`，37 项虚函数（`0xc486e0`、`0xc48590`、`0xc48600`、`0xc48820` 等）。
- `CNRDSelectCardProviderWindow`（翻牌）：vftable `0x12f44ec`，多项虚函数（含 `0xc62710`、`0xc62790`、`0xc61be0`、`0xc62870`、`0xc661e0`、`0xc661c0`、`0xc66330` 等）。
- `CNRDResult`（`0x12eb870`）、`CNRDReward`（`0x12ec7bc`）、`CNCommonResultReward`（`0x12eb6dc`）、`CNRDDeathTowerResult`、`CNRDPVPResult`、`CNRDBloodWarResult`、`CNRDWarRoomResult`、`CNRDSelectCardProviderWindow` 的 vtable 地址见 `rtti1.txt`。

反编译片段（`probe3.txt`）：
```c
// CNRDPlayDungeonResultWindow::vt[1]  (0xc48590)
sub_B8A010();
result = *(this + 55);
if ( *(_BYTE *)(result + 17) != 0 && dword_180329C == *(_DWORD *)(result + 12) ) {
    (*(...)(*this + 84))(this);
    if ( (*(int (__thiscall **)(_DWORD))(**(_DWORD **)dword_187F25C + 1712))(*(_DWORD *)dword_187F25C) < 100 )
        sub_B33460(*(this + 4), 74, 0, 0);   // 参数含 74（疑似 1:74/某 UI 通知）[待证]
    v3 = sub_4807C0(dword_10E8EA4);
    return sub_1D11796(v3, -1, 0, 0);
}
// vt[5] (0xc48600) 同样：vtable+84 关闭窗口 → 若玩家 vtable+1712()<100 → sub_B33460(*(this+4), 74, 0, 0)
// vt[0] (0xc486e0)：遍历结果条目画字（sub_E5C0A0(90) 颜色；sub_E83530/sub_E83440 绘字；dword_193E938 vtable+76/92/80）
// vt[34] (0xc48820)：结果行文本格式化（case 1→146、2→147、3/4→148 颜色；sub_E5C0A0；sub_432850 取文本）
```
→ 这些是**客户端结算 UI 的显示/关闭与翻牌窗口**，不是过关判定本身。`sub_B33460(...74...)` 的 74 参数未确认是协议号 `1:74` 还是 UI 消息 id，标 **[待证]**。

`CNRDDungeon`（vftable `0x10d000c`）vt[0]=`sub_4C40E0`（0x4C40E0，2398B）：反编译是副本/房间/怪物的通用处理（内部有 `v84[5] >= 5 && < 9` 等分支、`sub_4807C0(dword_10CFFA0/10CFF18)` 字符串（运行时解密）、`sub_2B2C0C5` 等），**未出现可直接识别为「alive count == 0 → gate open」的代码**（判定在 `.tvmp` 段/数据层，或由房间对象分散实现）。**[IDA] 中 / [待证]**

### 2.3 未静态定位（客户端清房判定本体）

- `DNF.exe` 中无 `ROOM_CLEAR`/`CLEAR_GATE`/`PLAY_RESULT`/`SET_PLAY_RESULT`/`SCORE`/`RANK` 等协议名/状态名字符串；协议号是数字（49/72/73/74），本轮未定位「发 1:49/1:72/1:73/1:74 的客户端函数」（`1:49` 发送可能由 `CNRDPlayDungeonResultWindow` 或全局网络发送封装完成，未定位到确定调用点）。
- 端点：「Boss 房清空」的客户端判定/`0:31` 处理入口未定位（服务端脚本已有）。
- 最后一击/清房最后一怪/ Boss 死亡的客户端特殊处理（镜头/慢动作/UI/音效）：**未找到专门代码**；慢动作线索见 §3。

---

## 3. 慢动作（核心）

### 3.1 搜索过的模式与结果（[IDA] 高，均为无命中或无关）

- 字符串/符号搜索（`probe1.txt`，不区分大小写）：`slow|Slow|SLOW|dilation|timescale|time scale|TimeScale|timeScale|bullet|Bullet|BULLET|motion blur|hit freeze|hitfreeze|freeze|Freeze|speed scale|SpeedScale|time rate|TimeRate|GameSpeed|game speed|SloMo|slo_mo|SLO_MO` → 仅 21 条：`rng/slow_poll_request`（Botan 随机）、`CNSlowFromSlowAura`/`CNAuraMasterSlow`/`CNDamageDealFromSlowAura`/`CNSlowAndLowJump`/`CNSacrificeOfDrakeSlower`（技能/减速光环类）、`CNGunnerBullet*`/`CNExsViperBullet`/`CNTempesterGunBullet`/`CNBlackRoseBullet*`/`CNG1Bullet`/`CNSparrowBullet`/`CNTwinGunbladeBullet`/`CNBronzeGolemBullets`/`CNZepplinBullet`/`CNBubbleBullet`（子弹类）、`CNEquipmentTheSoulOfFreeze`、`CNBulletBuff` 等 —— **无任何 slow-motion / time-scale 系统**。
- 函数名搜索：`slow|time_?scale|timescale|time_?rate|speed_?scale|dilation|clear|Clear|result|Result|card|Card|score|Score|rank|Rank|settle|Settle|giveup|GiveUp|playresult|PlayResult` → 仅 `?clear@ios_base@std@@`、`_islower`（2 条），无游戏侧命名函数。
- 时间导入：`timeGetTime` 966 xref、`GetTickCount` 205、`QueryPerformanceCounter` 29、`GetSystemTimeAsFileTime` 10、`GetLocalTime` 22、`GetMessageTime`（`probe2.txt`）→ 均为常规计时/帧率，未发现统一「时间倍率」变量被这些函数使用。
- `SlowDown`/`SpeedUp`（UTF-16）：在 `DNF.exe` 仅出现在 `ATSlowDownPowerUp.eq`（0x11d2b98）与 `AttackSpeedUpEffect%d.ani`（0x11d233a）等文件名/格式串里，**无直接 xref、无 dword 指针引用**（`probe5.txt`）。→ `finishsystem.etc` 的 `Speedup/SlowDown` 关键字是**脚本解释器按字符串名运行时查找**（或相关字符串运行时解密），静态无法定位执行器。

### 3.2 找到的「慢动作」真身：`etc/finishsystem.etc` 的 Finish 系统时间流动比 [PVF] 高

`etc/finishsystem.etc`（53,406 B，504 行）手册（韩文，行 46-96）明确列出对象函数：
- `effect_timer`/`object_timer`：
  - `Set <시간흐름비율>`（**设置时间流动比**；例 `Set 20`）
  - `SpeedUp <지속시간>, <목표 시간흐름비율>`（`SpeedUp 2000,100`：2000ms 内逐渐加快到 100%）
  - `SlowDown <지속시간>, <목표 시간흐름비율>`（`SlowDown 2000,0`：2000ms 内逐渐减到 0%）
  - （`처리` = 处理函数；`시간흐름비율` 字面=「时间流动比率」，即时间缩放百分比）
- `finish_controller`：`IsVisible`/`IsScanning`/`SetVisible`/`SetPos`/`SetGlowTerm`/`StartScan`（扫描/终结控制器）
- `cut_scene`：`MoveToInside`/`MoveToOutside`/`Shake`/`SetGrayScale`（镜头与灰度叠加）
- `sound_putter`：`play`（音效，见 t132）
- `animation_painter`：`paintscreen`/`paint`（屏幕/世界绘制 .ani）
- `player_controller`：`RewardBuff` 等
- `finish_system`：`UnlockCommandChecker` 等

`[reserved var]`（行 108-118）：`stage`、`effect_timer`=`e_timer`、`object_timer`=`o_timer`、`cut_scene`、`finish_controller`=`fin_con`、`sound_putter`=`sound`、`animation_painter`=`ani_ptr`、`finish_system`、`player_controller`。

**时间线（`[time line]` 行 120-131）**：
```
0    fin_con   SetVisible   false
0    e_timer   Set          0        <-- 效果时间流速=0（冻结）
0    o_timer   Set          0        <-- 对象时间流速=0
400  fin_con   SetGlowTerm  900
1000 fin_con   SetPos       310,340
1700 fin_con   SetVisible   true
2400 fin_con   StartScan    2000
2500 cut_scene MoveToInside 100
2500 sound     play         lightning_dance_01
2650 sound     play         lightning_dance_01
```
**成功效果（第一个 `[effect]` 行 133-196）**：
```
0    finish_system UnlockCommandChecker  ``
0    e_timer       Speedup              2000,100    <-- 2000ms 内 0→100（慢动作逐渐恢复）
1000 o_timer       speedup              7000,100    <-- 1000ms 起，7000ms 内 0→100
1500 ani_ptr paintscreen ... UI/DungeonFinishSys/chn_Back1.ani / Finish_black_bar.ani / Finish_Success.ani ...
...
2810 cut_scene Shake 500,40,20
3650 cut_scene MoveToOutside 300
6000 player_controller RewardBuff 180000
```
**失败效果（行 483-502 附近）**：`0 cut_scene SetGrayScale true`、`0 e_timer Speedup 2000,100`、`1000 o_timer speedup 7000,100`。

**语义（[PVF] 高；执行器语义 [推断] 中）**：
- Finish 系统开始（[time line]）把 `e_timer`/`o_timer` 的时间流速设为 **0**（等价于「停下/子弹时间」的起点）。
- 成功效果把 `e_timer` 在 **2000ms 内从 0 加速到 100%**；`o_timer` 在 **1000ms 后开始、7000ms 内从 0 加速到 100%**；`finish_controller` 在 2400ms 开始 `StartScan 2000`；`cut_scene` 在 2500ms `MoveToInside 100`、2810ms `Shake 500,40,20`、3650ms `MoveToOutside 300`；`ani_ptr paintscreen` 在 1500ms 画 `UI/DungeonFinishSys/*` 演出图；`sound` 在 2500/2650ms 播 `lightning_dance_01`。
- 即：**这是「Finish（终结/击杀演出）」的时间流速系统，不是全局游戏时钟**；作用范围是 `effect_timer`（效果绘制计时）与 `object_timer`（对象绘制计时），**不是玩家/怪物的移动物理 dt**；音效不走此计时（`sound_putter` 独立）。
- `[finish system setup]`：`[possible member count] 2 3 4`（限定队伍人数）、`[finish effect select type] random`（`random`/`condition`/`fix`）、`fixing success/fail effect index 0`。→ Finish 系统是**组队触发的演出系统**。**[PVF] 高**
- **它是否就是用户说的「过关击杀慢动作」**：finishsystem.etc 名为「Finish 系统」（DNF 的终结技/终结演出；按 `possible member count` 2/3/4 与成功/失败效果分派）；**未找到它与「过关（0:31/0:34/0:35）」协议或 Boss 死亡的直接代码绑定**——触发时机（最后一击？怪物 HP 阈值？组队 finish？）**[待证]**，需动态验证（§6）。

### 3.3 其它时间相关但非慢动作（[IDA] 高）

| 函数/变量 | 说明 |
|---|---|
| `sub_46B0A0`（0x46B0A0，815B） | 帧率统计：`timeGetTime` 每 ≥100ms 计算一次 `v6 = (flt_181C3E4 * 1000.0)/Δt`；`byte_181C3DC` 为帧率档位（0..2）；`flt_181C3D8` 初始 1.0、上限 `flt_10C8D88=1.0` 的限速变量；`flt_181C3EC = flt_181C3F0 * 1000.0 / (Time-dword_181C3E8)`，并 `sub_477C20(&flt_181C3EC)` 记录耗时、`sub_E19590(Time, flt_181C3EC)`；`flt_181C3F4 = flt_181C3FC/flt_181C408 * 100.0`（百分比统计）——**是帧率/性能统计，不是时间缩放**。 |
| `sub_401940`（0x401940） | 初始化/帧 tick：`dword_181A860=timeGetTime()`；每 >100ms 调 `vtable+28/108`、`sub_401280`、`vtable+112`；`sub_401280` 里 `dbl_10B26D0=1.19e-7`、`dbl_10B26D8=-1.0`（浮点平滑/阈值），`dword_181884C` 存上一帧值。 |
| `sub_38DDDA0`（0x38DDDA0） | 主循环 tick：`timeGetTime()` → `sub_D61E80(Time)`（时间事件派发）、`sub_E61940/E60DC0/E60FE0(dword_193FAE8)`、`sub_4607F0(a2)`、定时器对象 `sub_E78240/sub_E78270/sub_3820C1E`（timer 到点清理）；未见全局倍率。 |
| `sub_E78270/E78350/E782D0` | CSafeInt 保护的「时间/计时器对象」读取：`sub_E78270` 按 `CSafeInt(this+16)` 位（&1 启用、&2、&4）返回 `CSafeInt(this+32)` 或 `sub_E88430(CSafeInt(this+8)) + CSafeInt(this+24)`；用于「持续时长/计时器」判定（t1 中受击/无敌等也用）。 |
| `CNSpeedControl`（vt 0x64AA10 等） | 移动速度槽控制（角色 `+8520/+8528`），不是时间。 |
| `CNSpeedControlByTime`（0x649B30 等） | 按时间变化的速度控制（`this[38]=Δtime; vfunc+1164(v8 - this[38]*this[35]/100)`），是角色/技能速度，不是全局时间缩放。 |
| `flt_10B27F8=0.2` | 仅用于 `sub_401280` 的平滑/阈值判定。 |

---

## 4. 触发链（PC A12，综合 t3/t8 + 本轮）

```
[客户端本地] 房间内怪物 alive==0（最后一只怪 0:38 后移除）
      ├─ 普通房：本地可走门（不发 0:225）→ 玩家进入门触发区 → 1:48 MOVE_MAP
      └─ Boss 房：...
[服务端] Boss 房清空 / 无 Boss 房全清 → 0:31 请求评分
[客户端] 收到 0:31 → 计算实时评分 → 1:49 SET_PLAY_RESULT（body[0] 0..100）
[服务端] 0:34 PLAY_RESULT（rankByte+clearMs+timeBonus+rawScore）+ 0:35 CLEAR_REWARD（经验/评分/免费卡/黄金卡）
[客户端] 收到 0:35 → clearPhase='summary'（web）→ 1:72 SCORE_SCROLL_STATE
[客户端] 1:73 CARD_SELECT_RIGHT_STATE → 翻牌窗口（CNRDSelectCardProviderWindow）→ 1:74 SELECT_CARD
[服务端] roll 免费/黄金卡 → 1:74 回包；3950ms 自动翻牌；60s 自动回城
```
- 客户端 UI 类：`CNRDPlayDungeonResultWindow`（结果/结算窗口）、`CNRDSelectCardProviderWindow`（翻牌）、`CNRDResult`/`CNRDReward`/`CNCommonResultReward` 等。
- 慢动作/演出：`etc/finishsystem.etc` 的 Finish 系统（`effect_timer`/`object_timer` 时间流速 0→100 的 `Speedup` + `cut_scene` + `ani_ptr` 演出图 + `sound`）。与上述 0:31/0:34/0:35 协议的**绑定关系未静态定位**（[待证]）。

---

## 5. 与 web 现状对照（只读）

| 项 | PC A12 | web 现状（读码） | 差距 |
|---|---|---|---|
| 过关判定（清房/开门） | 客户端本地 `alive==0` → 门可走；服务端权（0:31/0:34/0:35） | `dungeonEngine.ts:2445-2450`：`clearPhase==='fighting' && aliveMonsterCount()===0 && pz===0 && !activeAction` → `checkOpenDoorPortal()`；`L1839` `aliveMonsterCount()===0`；`L2020 aliveMonsterCount()` | 本地清房判定一致；0:34 未解析（t3 W-DG-03） |
| 评分/评级 | 服务端 `0:34` 权威；客户端 1:49 上报 0..100 实时分 | `onBossDiedRankReq` L1970 本地算 `rawScore`/`rankCode` 并发 1:49（28B 旧布局，t3 RANK-01）；`onDungeonClearReward` L1987 收 0:35；`enterCardFlipPhase` L1998 发 1:73 | 按 t3 §8.5/§8.6/§8.15 修（首字节 0..100、解析 0:34、用服务端 rank） |
| 慢动作 | `etc/finishsystem.etc` Finish 系统：effect/object 计时器时间流速 `Set 0` → `Speedup 2000,100` / `1000 o_timer speedup 7000,100`；`cut_scene`（MoveToInside/Shake/MoveToOutside/SetGrayScale）、`ani_ptr paintscreen`、`sound` | **全库无 slowMo/timeScale 代码**（grep 0）；主循环 `STEP_MS=1000/60` 固定步长 `fixedStep(STEP_MS)`（`main.ts:2152-2165`）；只有 hitstop/hitStopRaw（受击硬直，非时间缩放） | **完全缺失**：没有慢动作/时间流速机制、没有 Finish 演出、没有 cut_scene/shake/灰度演出（web 有 `shakeMs/shakeAmp` 基础抖动，见 `dungeonEngine.ts:6406`） |
| 结算/翻牌 UI | `CNRDPlayDungeonResultWindow` / `CNRDSelectCardProviderWindow` 类 | `clearPhase: 'fighting'|'boss_dying'|'summary'|'cards'`（L1172）；1:72/1:73 已发、1:73 回包未解析（t3 §8.13） | 1:73 回包、0:34 显示 |
| 帧时钟 | `timeGetTime`（ms）、`sub_46B0A0` 帧率统计 | `performance.now`/rAF + 累加器；无全局时间倍率 | — |

---

## 6. 修法建议（给实现方，数据驱动）

1. **过关/结算流程（沿用 t3 的协议修法）**：`1:49` 首字节 0..100；解析 `0:34`（rankByte/clearMs/timeBonus/rawScore）并在 summary 用服务端 rank；补 `1:73` 回包解析；`enterCardFlipPhase` 时序保持。清房/开门本地 `alive==0` 判定保留。
2. **慢动作/Finish 演出（web 缺失）**：
   - 数据驱动：解析 `etc/finishsystem.etc`（`[finish system setup]`、`[reserved var]`、`[time line]`、`[finish system success effects]`/`[fail effects]` 的 `[effect]` 各 `[time line]`）作为「演出时间线」表（换 PVF 自动生效）。
   - 引擎：在 `dungeonEngine.ts` 增加两套「时间流速比」（effect / object），初始 100；`Set x` 直接设置、`Speedup(duration,target)` 线性插值、`SlowDown(duration,target)` 线性插值（每 tick 推进）；**仅作用于效果动画/演出对象的计时**（等价 `effect_timer`/`object_timer`），不要改 `fixedStep(STEP_MS)` 的物理逻辑时钟（PC 的 `timeGetTime` 主循环不受影响）。
   - 触发：Finish 系统的触发条件本轮 **[待证]**；按 `[finish system setup]` 的 `possible member count 2 3 4` 与 `finish effect select type random` 实现可能需要组队上下文；**先做「数据表 + 计时器 + 演出时间线播放」能力**，触发时机等动态确认（t97 录屏）再接线（例如是否 Boss 死/最后一击/Finish 终结技）。
   - `cut_scene`：`MoveToInside/Outside`（镜头推拉）、`Shake`（可复用 web `shakeMs/shakeAmp`）、`SetGrayScale`（灰度叠加）；`ani_ptr paintscreen`（`UI/DungeonFinishSys/*.ani`）；`sound play` 接 `audio.playSfxTag`（t132）。
3. **动态验证建议（给 runtime-capture t97）**：
   - 原版客户端用 Frida 断 `sub_46B0A0`（0x46B0A0）/ `timeGetTime` 调用，观察击杀 Boss/最后一只怪/Finish 触发前后 `effect_timer`/`object_timer` 的时间流速是否变 0 再 2000/7000ms 回升；或直接 hook `timeGetTime` 看单位真实时间内游戏动画推进帧数。
   - 在 `DNF.exe` 里找 `finishsystem.etc` 的读取方：断 `sub_4807C0`（PVF 字符串 key 解密，运行时解密）观察加载 `etc/finishsystem.etc` 的函数；或断 `CNRDPlayDungeonResultWindow` 的构造/vtable 观察结算窗口与 finish 的时序。
   - 抓 `0:31`（S2C 请求评分）→ `1:49` → `0:34`/`0:35` 的 WS 帧，确认「过关慢动作」是在 0:31 前、0:34 后还是独立事件（Finish 终结技）。

---

## 7. 与旧结论的交叉核对

- **t3 `monster-dungeon-ai.md`**（§8.11/§8.5/§8.6/§8.13/§8.15）：清房/开门客户端本地、服务端 0:31→客户端 1:49→服务端 0:34/0:35、1:72/1:73/1:74、0:225 仅祭坛——**与本文一致**。t3 §10 U10 提到「`0:31` 由服务端在 Boss 房清空后发」，本文引用。
- **t8 `protocol-boundary.md`**：`1:49` 以 `raw[0]` 0..100 为准、`0:34` 7 字节、`0:35` 结构——**一致**。
- **t132 `audio-system.md`**：`sound play` 标签来自 audio.xml（`etc/finishsystem.etc` 里 `sound play` 即 `lightning_dance_01` 等）——与 t132 的 FSOUND 播放链一致。
- **t95/t4 文档**：无「慢动作/过关判定」专门线索（本次 grep `docs/reverse` 未见 slow motion/timeScale 相关章节）；本文为首次系统给出 Finish 系统时间流速比的证据。
- **t1 `motion-physics.md`**：`sub_4DE450` 的语义修正（本地玩家判定，见 t93）与本文无关；t1 说「tick 步长 60Hz 假设」——本文 §3.3 显示 PC 用 `timeGetTime`（ms）计时，与 web 60Hz 固定步长不同（[IDA] 中）。

---

## 8. 不确定性 / [待证] 清单

1. **Finish 系统的触发条件**：`etc/finishsystem.etc` 是 Finish（终结）演出脚本；它是否在「击杀 Boss/最后一击/过关」时触发、是否需组队（`possible member count 2 3 4`）、是否只对某种 Finish 攻击触发——静态未定位执行器/触发点，需动态验证（§6.3）。
2. **完结演出与 0:31/0:34 的时序关系**：未找到代码绑定。
3. **客户端清房判定本体**：`alive count == 0` → 门开/可发 1:48 的客户端函数未定位（`CNRDDungeon` vt0 反编译未见明确字面；可能 `.tvmp` 段/数据层）；t3 的脚本侧结论（客户端本地开门）仍成立。
4. **`1:49`/`1:72`/`1:73`/`1:74` 的客户端发送函数**：本轮未定位（无协议名字符串；数字协议号未追）；t3 已从服务端脚本侧确认语义。
5. **`sub_B33460(..., 74, 0, 0)`**：74 是协议号 `1:74` 还是 UI 消息 id 未确认。
6. **`finishsystem.etc` 的 `SlowDown` 实际使用**：A12 该文件时间线只见 `Speedup`，`SlowDown` 仅在手册；其它 `.etc` 文件未见 SlowDown 实例（PVF 扫描仅 hit `finishsystem.etc` 一个文件）。
7. **时间流速比的执行单位**：`Set/Speedup/SlowDown` 的「시간흐름비율」单位/曲线（线性 or 其他）由执行器决定；`Speedup 2000,100` 应为 0→100 线性插值（[推断]）。

---

## 9. 复现与产物（`docs/reverse/t149_work/`，只读）

- 脚本：`t149_ida_probe1.py` … `t149_ida_probe7.py`（IDA 9.5 无头，`ida.exe -A -S脚本 -L日志 DNF.exe.i64` 副本，每轮 15–30s），`t149_rtti.py`（静态 PE RTTI 解析）。输出：`probe1.txt`…`probe7.txt`、`rtti1.txt`、`rtti2.txt`、`rtti_names.txt`、`finishsystem_scan.txt`、`finishsystem_99_200.txt`、`pvf_slow_scan.txt`。
- 临时 `docs/reverse/t149_work/DNF.exe.i64`（683 MB 副本）与日志**已删**；原库 `analysis/ida/DNF.exe.i64` 未触碰。
- 只读 PVF（`web-client/tools/pvf_reader.py`）用于 `etc/finishsystem.etc` 原文；未改任何 PVF/产品代码/测试/dist。
