# Finish 系统触发绑定、`.mob [die effect]` 与结算协议发送的静态续查（t151）

> 前情：t149（`docs/reverse/dungeon-clear-slowmotion.md`）已确认「慢动作」的真身是 `etc/finishsystem.etc` 的 **Finish 系统**（`effect_timer`/`object_timer` 时间流动比 `Set/Speedup/SlowDown` + 演出时间线），并定位了结算/翻牌 UI 类；触发绑定、协议发送函数、清房本体未定。t151 是对这三项的**静态续查**。
> 范围与方法：只读 `analysis/ida/DNF.exe.i64` 的**临时副本**（`docs/reverse/t151_work/DNF.exe.i64`，结束后删除）无头反编译（IDA 9.5，`ida.exe -A -S<script> -L<log>`）+ 只读 `game-files/ch12/Script.pvf`（`web-client/tools/pvf_reader.py`）+ 只读 `web-client/src/**`。**未改**产品源码/测试/dist/Java/PVF。
> 证据等级：`[IDA 高]`=反编译/常量直接证实；`[IDA 中]`=由调用形态推断；`[PVF 高]`=真实 PVF 原文；`[t3/t132/t135/t149]`=既有文档已证；`[待证]`=静态不可得，需动态（t152 runtime-capture 已另派）。
> 产物：`docs/reverse/t151_work/`（脚本 + `probe1..6.txt` + `pvf_die_effect.txt`）。

---

## 0. 结论（TL;DR）

1. **Finish 系统的触发绑定仍无法静态定位**（无新证据翻转 t149 的结论）。`DNF.exe` 中仍然**没有** `finishsystem`/`finish_controller`/`cut_scene`/`effect_timer`/`SetGrayScale` 等明文（t151 关键字字符串扫描 114 条仅命中通用/技能类名，`probe3.txt`）；`SlowDown`/`SpeedUp` 仍只是 `ATSlowDownPowerUp.eq`/`AttackSpeedUpEffect%d.ani` 的文件名子串，无直接 xref、无 dword 指针引用（t149 `probe5.txt`）。**原因定位**：(a) 脚本 key 走运行时解密指针（字符串池 key 槽静态值全是 `0x159c2ca1` 占位，如 `[die effect]` 槽 `0x12D7848`；由 `sub_4807C0(dword_X)` 解出），Finish 的 key 很可能不在普通明文字符串段；(b) 核心消息/事件分发函数 `sub_B33460` 是 **8 字节 VM thunk**（`JUMPOUT(0x38DCFD7)`，落在 `nsn` 段、`pusha/pushf` 混淆体，`probe6.txt`），静态不可解。
2. **Finish 更可能是「组队 2–4 人终结/成功失败演出」而非单人过关/击杀慢动作**（`[IDA 中]`+`[PVF 高]`）：`[finish system setup]` 的 `[possible member count] 2 3 4`、`finish effect select type random`、`[finish system success effects]/[finish system fail effects]`、`player_controller RewardBuff 180000`。**不能**在拿到动态证据前把「单人过关击杀慢动作」当作 PC 事实（t149 的原始问题是「过关击杀慢动作」，当时结论 «A12 慢动作 = Finish 系统时间流速» 应降级为**候选**，见 §2.4）。
3. **`.mob [die effect]` 定位到完整读写链**：
   - **PVF**：1,135 个 `.mob` 中 1,014 个有 `[die effect]`，三整数，注释「죽을 때 보여줄 이펙트 지정」（指定死亡时显示的特效），如 `0 9 0`、`0 3 1`、`0 10 3`（`pvf_die_effect.txt`）。
   - **解析**：`sub_AD6650`（`CCharacter::loadChr`，`.chr`/`.mob` 共用加载器，t3/t74 已证）L1072–1078：key 槽 `0x12D7848`（xref `0xad7f02`）→ `sub_4807C0` 取 `[die effect]` → `sub_406A60(v4,key)` 比对 → 命中读 3 个 `sub_A50F80(0)` 写入 `a1+2320/+2324/+2328`（**dword 整数**）。`[IDA 高]` + `[PVF 高]`
   - **写回（dump）**：`sub_ADBB30`（11,766 B，`_wfopen`+`fwprintf` 文本 dump 器）L1465–1472 读 `a1+2320/2324/2328`，用 key 槽 `0x12D8A74`（xref `0xaddbe3`）的格式串 `[die effect] %d %d %d\n`（字节确认 `0x12D8A78`）写回；`[IDA 高]`
   - **读取/消费方**：**未定位**。死亡/受击/行走路径 `0x4DDE40`（CNAIMonster vt[8]，835 B）、`0x5062F0`、`0x507FF0` 均未访问 `+2320/+2324/+2328`（`0x4DDE40` 仅见 `+232`=0xE8，不是本字段）。`[待证]`
   - **语义**：三整数是「死亡特效」参数（PVF 注释直说），**不是**慢动作/时间缩放；具体三值含义（疑似 类型/特效号/附加标志）未定。
4. **`1:49/1:72/1:73/1:74` 发送函数、客户端 `alive==0 → 门开` 本体**：仍未静态定位。`DNF.exe` 无协议名字符串（t149）；`sub_B33460(...,74,0,0)` 的 `74` 因 VM thunk 无法静态确认是协议号、UI 消息 id 还是枚举（`[待证]`）。本轮新增可用线索：`WS2_32.send` 只有 6 个直接调用者、`sendto` 8 个（§4），可作 t152 hook 点。
5. **其它局部时间/帧步长**：无新增修改点。`sub_4603C0`/`sub_460430`（`timeGetTime()/1000` 计数）是冷却/剩余秒计数，不是时间缩放（§5）。
6. **web 差距**：`web-client` 全库仍无 Finish 解析/时间流速/`cut_scene`；`[die effect]` 只在 `mobParser.ts:111` 的 `KNOWN_KEYS` 白名单里列出（**未解析、未消费**）；`dieSound` 已有并消费（`dungeonEngine.ts:5560`）。结算协议已有 `a12Client.ts:764-778` 的 `sendPlayResult/sendScoreScrollState/sendCardSelectRightState/sendSelectCard`。实现顺序见 §9。

---

## 1. 本轮方法与证据文件

| 文件 | 内容 |
|---|---|
| `t151_work/t151_ida_probe1.py` → `probe1.txt` | `sub_B33460` 反编译（8 B `JUMPOUT(0x38DCFD7)`）+ 80 个 xref；`[die effect]` 字符串 0x12d784e（UTF-16，2 处）；周边 key 槽 dword（0x12d7848 槽值 `0x159c2ca1`、0x12d7824 槽同值） |
| `t151_work/t151_ida_probe2.py` → `probe2.txt` | key 槽 xref：`0x12d7824`→`0xad7f49 sub_AD6650`；`0x12d7848`→`0xad7f02 sub_AD6650`；`0x12d8a74`→`0xaddbe3 sub_ADBB30`；`0x12d8a3c`→`0xaddc31 sub_ADBB30` |
| `t151_work/t151_ida_probe3.py` → `probe3.txt` | 关键字字符串 114 条（finish/timer/cut_scene/paintscreen/reward/scan/gray/die effect/mob…）：无 finishsystem 明文；含 finish 的 RTTI 名只有技能类 `CNSuplexCycloneFinishSub`/`CNExFinishSub`/`CNHellbenterFinish`（非 Finish 系统） |
| `t151_work/t151_ida_probe4.py` → `probe4.txt` | `sub_ADBB30`（`_wfopen`/`fwprintf` dump 器）；`AD6650` 调用者 `sub_ADB900`；`ADBB30` 无直接调用者（vtable/间接）；`0x4DDE40`/`0x507FF0`/`0x5062F0` 均无 `+2320/+2324/+2328` 访问 |
| `t151_work/t151_ida_probe5.py` → `probe5.txt` | `ADBB30` 全文关键行：L1465–1471 读 `a1+2320..2328` 用 `dword_12D8A74` 格式串写出；`sub_ADB900`（554 B，token 流加载器：`sub_2F74F8F` 开文件 → `sub_2F59EB3` 迭代 → `sub_AD6650(a3,&v15)` 解析 → 失败 `sub_AD5670` 子解析）；ADB900 调用者 `sub_5AA260`/`sub_5E8590`/`sub_ADE950`/`sub_DC4C10` |
| `t151_work/t151_ida_probe6.py` → `probe6.txt` | `WS2_32` 导入 xref（`send` 6 处、`sendto` 8 处、`connect` 3、`recv` 3、`select` 1）；RTTI 类名（`CNAIMonster`、`CNPathGate`、`CNUnderFootGate`、`CNPathGateExpansion`、`CNRDPartyManager`、`CNRDMemberManager`、`CNRDInterfaceManager` 等）；`0x38DCFD7` 属 `nsn` 段、`sub_38DCA08`、反汇编为 pusha/pushf 混淆体；格式串 `[die effect] %d %d %d\n` 字节确认 |
| `t151_work/pvf_die_effect.py` → `pvf_die_effect.txt` | PVF `.mob`/`.chr` `[die effect]` 分布统计与样本 |
| 既有（t3/t74/t149） | `analysis/ida/00AD6650_CCharacter_loadChr.c`（L1072–1078，L1080–1086 `[face image]`）、`docs/reverse/monster-dungeon-ai.md` §5.2、`docs/reverse/dungeon-clear-slowmotion.md` |

IDA 运行方式（与 t149 相同）：`ida.exe -A "-S<脚本>" "-L<日志>" <临时 DNF.exe.i64>`；脚本用 `ida_hexrays.decompile` 写 UTF-8 结果文件（IDA 无 stdout）。临时副本与 `ida_p*.log` 均已删，**`analysis/ida/DNF.exe.i64` 原库未触碰**。

---

## 2. Finish 系统：读取方/执行器/触发绑定

### 2.1 数据侧（t149 已落盘，`[PVF 高]`，此处只列与触发相关的部分）

`etc/finishsystem.etc`（53,406 B / 504 行，PVF 中唯一命中 `slow/finish` 关键词的文件）：
- `[finish system setup]`：`[possible member count] 2 3 4`、`[finish effect select type] random`、`[fixing success effect index] 0`、`[fixing fail effect index] 0`
- `[reserved var]`：`effect_timer`=`e_timer`、`object_timer`=`o_timer`、`cut_scene`、`finish_controller`=`fin_con`、`sound_putter`=`sound`、`animation_painter`=`ani_ptr`、`stage`、`finish_system`、`player_controller`
- 全局 `[time line]`：`0 e_timer Set 0`、`0 o_timer Set 0`（流速置 0 冻结起点）；`fin_con StartScan 2000`（2400 ms）；`cut_scene MoveToInside 100`（2500 ms）；`sound play lightning_dance_01`
- 成功效果：`0 e_timer Speedup 2000,100`、`1000 o_timer speedup 7000,100`、`1500 ani_ptr paintscreen UI/DungeonFinishSys/Finish_black_bar.ani`/`Finish_Success.ani`、`2810 cut_scene Shake 500,40,20`、`3650 MoveToOutside 300`、`6000 player_controller RewardBuff 180000`；失败效果含 `cut_scene SetGrayScale true`
- 手册里 `SlowDown <持续ms>,<目标比>` 存在，但 A12 实际时间线只用到 `Speedup`（t149）。
- 语义注释（原文）：`effect_timer` 「효과 드로잉 타이머」（效果绘制计时器）、`object_timer` 「오브젝트 드로잉 타이머」（对象绘制计时器）。→ 时间流速作用于**演出/效果计时**，不是物理时钟（t149）。

### 2.2 本轮为定位读取方/执行器所做的尝试（均未命中）

| 尝试 | 结果 |
|---|---|
| `DNF.exe` 全部 IDA 字符串按 `finish/timer/cut_scene/paintscreen/reward/scan/gray/die effect/mob…` 扫描（114 条，`probe3.txt`） | 只有 `CNTimer@nengine`、`CNCommandChecker`、技能类 `CNSuplexCycloneFinishSub`/`CNExFinishSub`/`CNHellbenterFinish`、`CNMindControlAppendage::onTimerEvent`、`CNMucuLimitControl::onTimerEvent` 等通用/无关项；**无 finishsystem / finish_controller / cut_scene / effect_timer / object_timer / paintscreen / SetGrayScale / StartScan / RewardBuff** |
| 关键词 xref（t149 `probe5`）：`SlowDown`@0x11d2b98、`SpeedUp`@0x11d233a、`speedup`@0x10eb30c | 只作为 `ATSlowDownPowerUp.eq`/`Custom/SlowDownPowerUp.eq`/`AttackSpeedUpEffect%d.ani`/`//speedup` 文件名或注释子串出现；**0 直接 xref、0 dword 指针引用** |
| 反编译 `sub_B33460`（t149 中 `CNRDPlayDungeonResultWindow` 的 `sub_C48590`/`sub_C48600` 调 `sub_B33460(...,74,0,0)`） | 8 字节 `JUMPOUT(0x38DCFD7)`；`0x38DCFD7` 在 `nsn` 段、IDA 归属 `sub_38DCA08`（0x38dca08..0x38dca12，边界明显不可信）、反汇编为 `pusha/pushf/mov` 混淆序列；被 80+ 处 UI 函数调用（`sub_411C00`…）。→ **VM/保护代码，静态不可读** |
| RTTI 类名（`probe6`）：`CNAIMonster`、`CNPathGate`、`CNUnderFootGate`、`CNPathGateExpansion`、`CNRDPartyManager`、`CNRDMemberManager`、`CNRDInterfaceManager`、`CNWarRoomManager`、`CNRDVirtualMonster`、`CNMonsterCard`、`CNRDNextMonsterChioce` | 只是类名线索，未发现 Finish 专属类；t149 已定位的 6 个结算/翻牌类仍是唯一直接可用的 UI 类 |

### 2.3 为什么静态不可得

1. **字符串池 key 运行时解密**：`sub_4807C0(dword_X)` 返回脚本 key 文本（C 伪代码里 `v100 = sub_4807C0(dword_12D7848); sub_406A60(v4, v100)`），字符串池里的 key 槽静态值全是 `0x159c2ca1` 占位——静态看 `[die effect]`/`[face image]` 的 key 槽没有明文指针，xref 只在槽地址上（0x12D7848/0x12D7824）。Finish 的 key 若同样走这个池，就不在 `idaapi.Strings()` 的明文扫描里；本轮扫描只覆盖了池中的**明文字符串**（`[die effect]` 是池里边既有明文、又另有 key 槽的一例）。因此「全库字符串无 finish 明文」**不能**证明没有 Finish 读取方。
2. **核心事件分发在 VM 段**：`sub_B33460`（UI 消息/事件派发, 调用于 `sub_C48590`/`sub_C48600`/`sub_4607F0` 等）是 VM thunk；`sendto` 的 8 个调用者里有 4 个落在 0x31C7xxx–0x3839xxx 的 VM/混淆区（`probe6`）。
3. **`finishsystem.etc` 可能是独立脚本解释器加载**（类似 `.mob`/`.chr` 的 `sub_ADB900 → sub_AD6650` token 流），其关键字匹配函数不在 `DNF.exe` 明文段或被虚拟化。A12 客户端有大量 `.tvmp`/VM 保护函数（t1/t74 已证同类），Finish 解释器极可能在其中。

### 2.4 触发条件判断（证据止步处，诚实结论）

- **没有静态证据**表明 Finish 由哪一事件触发：Boss 死 / 最后一只怪 / 通关结算 / 0:31→1:49→0:34/0:35 时序 / 组队终结技（「finish 攻击」）都**不能**断言。
- 数据侧只支持「**组队（2–4 人）的终结/成功失败演出**」这一判断（`possible member count`、`success/fail effects`、`finish_controller StartScan`、`RewardBuff 180000`、`sound play`）——`[IDA 中]`/`[PVF 高]`。
- 因此 t149 的「A12 过关/击杀慢动作 = Finish 系统时间流速」**降级为候选**：t149 实际只证明了「A12 数据里唯一的时间流速机制在 `finishsystem.etc`」，没有证据把它绑定到单人过关/Boss 死。若 t152 动态显示单人过关没有 Finish 演出，则 web 端**不应**为单人过关添加慢动作/时间流速；若动态显示组队通关或 2–4 人 Boss 终结触发 `StartScan`，才实现对应演出与流速。
- 需要 t152 动态确认（见 §6）：`0:31`（服务端请求评分）到达客户端后，是否出现 `e_timer`/`o_timer` 从 0→100 的时间流速变化 + `Finish_Success.ani` 绘制；`StartScan` 是技能「终结」还是「通关扫描」；`RewardBuff 180000` 是否对应组队通关奖励。

---

## 3. `.mob [die effect]`：数据、解析、写回、消费

### 3.1 PVF 数据（`pvf_die_effect.txt`，`[PVF 高]`）

- `.mob` 总数 **1,135**，含 `[die effect]` **1,014**（89.3%）；`.chr` 无该字段（8 个 `.chr` 未命中）。
- 值是**三个整数**，注释原文「죽을 때 보여줄 이펙트 지정」=「指定死亡时显示的特效」。高频值（剔除注释后）：

| 值 | 计数 |
|---|---|
| `0 9 0` | 64 |
| `0 3 1` | 61 |
| `0 10 3` | 50 |
| `0 6 0` | 49 |
| `0 1 1` | 46 |
| `0 10 0` | 36 |
| `0 15 0` | 31 |
| `0 21 0` | 29 |
| `0 1 0` | 27 |
| `0 23 0` | 24 |
| `0 7 0` / `0 5 0` | 22 / 21 |
| `0 0 0` | 17 |
| `1 29 2` | 12 |

朴素观察（`[IDA 中]`）：首值绝大多数为 0（少数 1）；第二值分布 0..29 像枚举/特效号；第三值 0..4 像子类型/标志。**具体含义未定**（见 §3.4）。
- `monster/goblin/goblin.mob` 第 60 行实测 `[die effect]  0 1 0`（t151 单独复核，2,330 B）。
- 对照：`.mob` 另有 `[die sound]`（本轮未统计；web 端已解析并消费）。

### 3.2 解析链（`[IDA 高]`）

```
sub_ADB900(a1,a2,a3,a4,a5,a6)            ; 0xADB900, 554 B, 文本 token 流加载器
  sub_2F74F8F(...)                        ; 打开/检查脚本流
  sub_2F59EB3(&v15, 1) 循环               ; 逐 token
    sub_AFBF80(&v22,&v24)                 ; 取 token
    sub_AD6650(a3, &v15)                  ; 解析一个 key/value（= CCharacter::loadChr）
      ...
      v100 = sub_4807C0(dword_12D7848);   ; "[die effect]" key (运行时解密)
      if (sub_406A60(v4, v100)) {         ; key 匹配
        *(a1+2320) = sub_A50F80(0);       ; token 1（整数）
        *(a1+2324) = sub_A50F80(0);       ; token 2
        *(a1+2328) = sub_A50F80(0);       ; token 3
      }
      v101 = sub_4807C0(dword_12D7824);   ; "[face image]"（紧邻 next 分支）
      ...
    sub_AD5670(a3, &v15)                  ; 失败时子解析
```

- key 槽引用（`probe2.txt`）：`0x12D7848 → 0xad7f02 sub_AD6650`（`[die effect]`）；`0x12D7824 → 0xad7f49 sub_AD6650`（`[face image]`）。
- `sub_AD6650` = `CCharacter::loadChr`（`.chr` 与 `.mob`/creature 共用加载器，t3 §5.2/t74 已证），所以 `.mob` 的 `[die effect]` 与 `.chr` 走同一分支；本轮未见 `.chr` 有该字段。
- 调用链上层：`sub_ADB900` ← `sub_5AA260`、`sub_5E8590`、`sub_ADE950`、`sub_DC4C10`（`probe5.txt`）。
- 写入字段是 `DWORD`（`*(_DWORD *)(a1+2320)` 等），`sub_A50F80` 取的是脚本整数 token；**不是 float**。

### 3.3 写回（dump，`[IDA 高]`）

`sub_ADBB30`（0xADBB30–0xADE926，11,766 B）是 `_wfopen` + `fwprintf` 的**文本 dump 器**（把 CCharacter 数据按 `.chr`/`.mob` 同格式写回）：
- L1465：`if (*(a1+2320) != v443 || *(a1+2324) != v444)`（默认值时不写）
- L1467–1471：读 `2328`/`2324`/`2320` → `sub_4807C0(dword_12D8A74)` → `fwprintf(v3, fmt, v327, v348, v385)`
- `dword_12D8A74` 的 xref 是 `0xaddbe3 sub_ADBB30`（`probe2.txt`）；格式串字节确认（`probe6.txt`）：`[die effect] %d %d %d\n`（@0x12D8A78）。
- `sub_ADB900`/`sub_ADBB30` 成对 → 这套是角色脚本的「读 → 写」；不是消费。

### 3.4 消费方（未定位，`[待证]`）

- 已查：`0x4DDE40`（CNAIMonster vt[8] 帧更新/死亡表现，835 B）、`0x5062F0`（受击，503 B）、`0x507FF0`（行走/冲刺，8,561 B）全部**无** `+2320/+2324/+2328` 访问（`probe4.txt`）；`0x4DDE40` 仅见 `+232`（0xE8）偏移。
- 已有 `.c` 伪代码中 `2320/2324/2328` 只出现在 `00AD6650_CCharacter_loadChr.c`（解析写）与 `t2_ad6650_sub_AD6650.c`（同函数另一次反编译），以及 `t2_aaa0c0_sub_AAA0C0.c` 的 **CSafeInt 校验模式**（`(v56 ^ *(a1+2316)) - (a1+2316) != *(a1+2320)`）——那是另一个类的 CSafeInt 数组布局（偏移巧合），**不能**当作 `[die effect]` 的消费者。
- 结论：**解析/写回已定位，读取/消费方未定位**。语义按 PVF 注释定为「死亡时显示的特效」三整数；三值具体含义（特效 ID/类型/延迟或标志）与是否触发慢动作均**无证据**，需 t152 动态（死亡瞬间在 `*(CCharacter+2320..2328)` 上下 watchpoint，或 hook 0x4DDE40 观察基于这些字段的绘制调用）。
- 与「击杀慢动作」关系：`.act`/`.ani` 的帧时间/延迟修改函数本轮未发现新证据；`[die effect]` 是**数据字段**，无时间缩放代码证据；`.mob` 里另有 `[die sound]`（t132 的 audio.xml 标签路径，web 已用）。

### 3.5 web 现状与差距（只读核对）

- `web-client/src/data-pvf/mobParser.ts:111`：`'die effect'` 仅在 `KNOWN_KEYS` 白名单中（避免 unknown 诊断），**未存入任何字段**（`PvfMonsterDef`/`PvfMonsterDef` 返回对象无 `dieEffect`）。
- `dieSound` 已解析（`mobParser.ts:357/471`）并在 `dungeonEngine.ts:5560` 播放（`audio.playSfxTag`）——`[die effect]` 可参照 `dieSound` 的接入方式补字段，但**消费语义待动态确认**。

---

## 4. 协议发送函数、客户端清房本体、`sub_B33460(...,74,0,0)` 的 74

### 4.1 网络层导入 xref（`probe6.txt`，`[IDA 高]`）

`WS2_32` 导入被直接调用的函数：
- `send` @0x10a56d4：`sub_D70C30`、`sub_D71960`、`sub_D71B50`、`sub_D71F30`、`sub_E2E390`、`sub_F02DD0`（6 处）
- `sendto` @0x10a5714：`sub_E174E0`、`sub_E9B610`、`sub_31C7396`、`sub_320CCF0`、`sub_3200B5C`、`sub_3171F97`、`sub_37F2B12`、`sub_3839CBF`（8 处；后 4 个落在 0x31C7xxx–0x3839xxx 的 VM/混淆区）
- `connect`：`sub_D722D0`、`sub_E2E910`、`sub_F02920`；`recv`：`sub_D70C80`、`sub_E2E520`、`sub_F02AE0`；`select`：`sub_E9CD20`

用途是给 t152 动态 hook 定位「哪个 send 调用者发出 1:49/1:72/1:73/1:74 帧」——但本轮**没有**反编译这些函数建立与协议号的对应；`1:49/1:72/1:73/1:74` 的发送函数仍未静态定位。

### 4.2 `sub_B33460` 与 74（`[IDA 高]` 定位 + `[待证]` 语义）

- `sub_B33460` @0xB33460–0xB33468（8 B）：`JUMPOUT(0x38DCFD7)`；目标在 `nsn` 段，`pusha/pushf/...` 混淆序列（`probe6.txt`）。大量 xref（UI 函数 `sub_411C00` 等，`probe1.txt` 只列前 80 个）。
- t149 已见调用形态：`sub_C48590`/`sub_C48600`（`CNRDPlayDungeonResultWindow` 关窗）里 `sub_B33460(*(this+4), 74, 0, 0)`（若玩家 `vtable+1712() < 100`）；`sub_4607F0` 里有 `sub_B33460(dword_181C378, 52, v6, 0)`。
- 形态 `(对象, id, 参数, 0)` 更像 UI 事件/窗口消息派发，**不能**确认 74 是协议号 74（SELECT_CARD）；即使数值巧合，也需确认第 2 参是枚举/消息 id 还是协议号。→ `[待证]`，t152 断点 `sub_B33460`/`0x38DCFD7` 看 `74` 处的实际行为（是否触发 `WS2_32.send` 且帧头为 1:74）。

### 4.3 结算/翻牌协议 web 现状（只读，供对照；t3 结论未变）

- `web-client/src/a12Client.ts:764-767`：`sendPlayResult(score, rankCode)` → `sendCmd(49, encodePlayResult(score, rankCode))`（t8 修法：`body[0]` 0..100 实时分）。
- `:769-771`：`sendScoreScrollState()` → `sendCmd(72)`；`:772-774`：`sendCardSelectRightState()` → `sendCmd(73)`；`:775-778`：`sendSelectCard(type, idx)` → `markRpcPending(74)` + `sendCmd(74, u8(type)+u8(idx&3))`。
- 调用点：`dungeonEngine.ts:1993`（`onBossDiedRankReq` 本地算 rawScore/rankCode 后发 1:49）、`:2004`（收 0:35 后发 1:72）、`:2010`（`enterCardFlipPhase` 发 1:73）、`:2130/:2137`（翻牌发 1:74）。
- t149 已记：web 无 `0:34` 解析（t3 W-DG-03）、无 Finish 解析/时间流速/`cut_scene`；`clearPhase`、`aliveMonsterCount()`、本地开门条件见 t149 §3。
- **差异/待办**：是否按 PC 把 `1:49` 的评分计算从本地改为服务端 `0:31` 触发（t3 结论：服务端发起、客户端回应），与 `0:34` 的 rank 使用，沿用 t3 W-DG 清单；本轮未改。

### 4.4 客户端 `alive==0 → 门开` 本体（未定位，`[待证]`）

- t3 已由行为证明：普通房最后一只怪 `0:38` 后客户端本地开门（`aliveMonsterCount()==0`），A12 不发 `0:225`。
- 本轮：`CNRDDungeon` vt0 `sub_4C40E0` 已反编译（t149 `probe3.txt`，2398 B，未见字面「清房/门」）；死亡路径 `0x4DDE40` 未见 `+2320..2328`；未系统反编译房间/门管理类（`CNPathGate`/`CNUnderFootGate`/`CNPathGateExpansion` 仅有 RTTI 名，`probe6.txt`）。**未找到**明确的 `alive==0` 判定/门开启函数。
- 若要继续静态：可从 `CNPathGate`/`CNUnderFootGate` RTTI 定位 vtable，找门状态切换（`SetOpen`/`On`）与 `CNRDInterfaceManager` 的怪物数查询；本轮时间未做，记入 §8 未定位清单。

---

## 5. 其它「局部时间/帧步长修改」线索

- `sub_4603C0`（0x4603C0–0x46042C，108 B）：`if (a2 < 58) { v6 = timeGetTime() - *(this + a2 + 114); return sub_E8B9C0(this + 2*a2 + 288) - v6/1000; }`；`sub_460430` 是它的 setter（写 `a3` 并记录 `timeGetTime()`）。是**按槽位的冷却/剩余秒计数**（1000 ms = 1 s），不是全局时间缩放。
- 帧循环/时间源（t149 已排除）：`sub_46B0A0` 帧率统计（`flt_181C3EC`、`flt_181C3D8` 限速）、`sub_38DDDA0` 主 tick 时间事件派发、`sub_401280` 帧间隔平滑、`CNSpeedControl`/`CNSpeedControlByTime` 移动/技能速度控制。
- 本轮未见 `.act`/`.ani` 帧延迟的局部时间修改证据；`[die effect]` 为数据字段、无时间语义证据。
- `web-client` 现状（只读）：`main.ts:2152-2165` 固定 `STEP_MS=1000/60` + `fixedStep(STEP_MS)`；全库无 `slowMo/timeScale`（t149 记录）。→ **结论：A12 没有找到「过关/击杀局部帧步长修改」的代码证据；候选只有 `finishsystem.etc` 的演出计时流速（组队演出，待动态）。**

---

## 6. 给 t152（runtime-capture）的动态验证要点

优先级从高到低；均在 A12 `DNF.exe` + `game-files/ch12` 上做，记录实际参数/返回/时序：

1. **Finish 触发**：hook `sub_4807C0`（0x4807C0，key 解密；打印返回值可看到运行时解密出的 key 文本，如 `[die effect]`），过滤出含 `finish`/`cut_scene`/`effect_timer`/`object_timer`/`StartScan` 的 key；在其返回后看调用者栈。确认 `etc/finishsystem.etc` 何时被加载、由谁读取。
2. **时间流速**：hook `sub_46B0A0`/`timeGetTime`/`QueryPerformanceCounter`，同时在 `CNRDPlayDungeonResultWindow`（vftable `0x12f0194`）构造/关闭、`CNRDSelectCardProviderWindow`（`0x12f44ec`）时打点，抓 `0:31 → 1:49 → 0:34/0:35` 的 WS 帧时刻与演出事件（`Finish_Success.ani`/`StartScan`）。判定 Finish 是**组队专用**还是也会在单人过关触发。
3. **`[die effect]` 消费**：在 `sub_AD6650` 命中 `[die effect]` 后取 `a1`（CCharacter 指针），对 `a1+2320/2324/2328` 下内存 watchpoint（读）或 hook 死亡瞬间（`0x4DDE40` 前后），看哪个函数读这 3 个值、是否调 `.ani`/特效绘制；也可直接观测死亡时是否播放与 `[die effect]` 对应的特效。记录 3 值的实际含义。
4. **协议发送**：hook `WS2_32.send`（0x10a56d4）与 6 个调用者（`sub_D70C30`/`sub_D71960`/`sub_D71B50`/`sub_D71F30`/`sub_E2E390`/`sub_F02DD0`）抓帧头 `cls u16id`，确认 1:49/1:72/1:73/1:74 各自由哪个函数发送、payload 字节；同时 hook `sub_B33460`（0xB33460）与 `0x38DCFD7`（VM 入口）看 `(obj, 74, 0, 0)` 是否触发 send。
5. **清房/开门**：hook 门相关类（`CNPathGate`/`CNUnderFootGate`/`CNPathGateExpansion` RTTI）方法或 `1:48` 发送点，验证最后一个怪 `0:38` 后门状态变化、是否纯客户端判定。
6. **hook 注意**：`sub_B33460` 目标在 `nsn` 段、VM 混淆体，务必硬件断点/函数入口断在 `0xB33460`（不是 0x38DCFD7）；`send` 有 8+ 个调用者，先按帧头过滤。

---

## 7. 交叉核对

| 来源 | 结论 | 与 t151 是否一致 |
|---|---|---|
| t3 `monster-dungeon-ai.md` §8 | 清房/开门客户端本地（最后一只怪 `0:38` 后）；Boss 房清空服务端；`0:31`→`1:49`→`0:34`/`0:35`→`1:72`→`1:73`→`1:74` | 一致；t151 未找到客户端判定函数本体，行为结论沿用 t3 |
| t3 §5.2 / t74 | `sub_AD6650` 是 `.chr` 与 `.mob`/creature 共用加载器 | 一致；本轮确认 `[die effect]` 走同一分支 |
| t132 `audio-system.md` | `sound play <tag>` 是 audio.xml 标签（audio.playSfxTag） | 一致；Finish 的 `sound play` 应走同路径；`.mob [die sound]` 已由 web 消费（`dungeonEngine.ts:5560`） |
| t135 `docs/audit/skill-presentation-gap-2027-01-02.md` | 技能呈现差距（无双 Finisher 类） | 无冲突；`CNSuplexCycloneFinishSub`/`CNHellbenterFinish` 是技能类，**不是** Finish 系统（`probe3.txt`） |
| t149 `dungeon-clear-slowmotion.md` | `etc/finishsystem.etc` 是唯一时间流速机制；结算/翻牌 UI 类 vtable；`sub_B33460(...,74,0,0)` 语义待证 | 一致；t151 补充 `sub_B33460`=VM thunk 的证据、`[die effect]` 全链、网络导入点，并把 Finish 触发结论收紧为「静态不可得、候选为组队演出」 |
| t8 `protocol-boundary.md` | 1:49 只采信 body[0]；`sendCmd` 布局 | 未复核全文；沿用 t149 引用 |

---

## 8. 未定位清单（交动态 / 后续）

| # | 项 | 状态 |
|---|---|---|
| U1 | `etc/finishsystem.etc` 的读取/解析函数 | `[待证]`：字符串池 key 运行时解密 + VM 段，静态不可得 |
| U2 | Finish 的执行器（时间流速计时器本体）与触发绑定（Boss 死/最后一击/清房/组队终结技/0:31 时序） | `[待证]`：无静态证据；数据侧只支持组队 2–4 人 |
| U3 | `sub_B33460(...,74,0,0)` 的 74 语义 | `[待证]`：函数是 8 B VM thunk |
| U4 | `1:49/1:72/1:73/1:74` 发送函数与消息 dispatch | `[待证]`：无协议名字符串；已给 6 个 `send` 调用者候选 |
| U5 | 客户端 `alive==0 → 门开` 判定本体 | `[待证]`：未系统反编译门/房间类（RTTI 名已列） |
| U6 | `[die effect]` 三整数（2320/2324/2328）的读取/消费方与各值含义 | `[待证]`：解析+写回已定，消费未定 |
| U7 | 是否存在 `.act`/`.ani` 局部帧时间修改（击杀时） | 无正面证据；t149 已排除全局时间缩放类 |

---

## 9. 给 web 实现的建议顺序（数据/配置驱动，支持换 PVF；先能力、后触发）

> 本轮只读分析，未改 `web-client`。目标是「行为与 PC 一致」且换 PVF 后自动生效，因此除现有 `pvfCatalog` 外不要硬编码具体索引；触发与消费语义等 t152 确认前只做**能力与数据落盘**，不接最终触发。

1. **P0 数据表：`etc/finishsystem.etc` 解析**（新 `data-pvf/finishSystemParser.ts` + `PvfCatalog` 字段）
   - 解析 `[finish system setup]`（member count、select type、fixing indices）、`[reserved var]`（名字映射）、各 `[finish system success/fail effects]/[effect]/[time line]`（`startMs`、对象名、命令、参数数组）。保留 `Set/Speedup/SlowDown/finish_controller/animation_painter/cut_scene/sound_putter/player_controller/RewardBuff` 等通用命令字串，**不枚举成硬编码**，未知命令进诊断。
   - 换 PVF 后跟随 `etc/finishsystem.etc` 自动变化；缺文件时安全降级（无演出、无诊断噪声）。
2. **P1 引擎：Finish 演出调度与时间流速计时器**（`dungeonEngine.ts` 或新 `finishSystem.ts`）
   - `effect_timer`/`object_timer` 各持有「当前流速 0..100」+ 线性插值（`Speedup/SlowDown 持续ms,目标比`），由**独立于 `fixedStep(STEP_MS)` 的演出时钟**推进（不要改物理步长，避免破坏移动/技能判定）。
   - 按时间线触发 `cut_scene`（`MoveToInside`/`MoveToOutside`/`Shake`/`SetGrayScale`）、`ani_ptr paintscreen`（`Finish_Success/Fail` 资源路径）、`sound play`→`audio.playSfxTag`（t132）、`finish_controller StartScan/SetGlowTerm/SetVisible/SetPos`、`player_controller RewardBuff`（若语义确认为 buff 表现则只做表现层，状态由服务端权威）。
   - 演出资源路径从脚本读，缺失时 warnOnce、不阻塞战斗。
3. **P1 结算协议**（按 t3 W-DG 清单，独立于 Finish）：`1:49` 首字节 0..100；解析 `0:34 PLAY_RESULT`（rankByte+clearMs+timeBonus+rawScore）并展示服务端 rank；`1:73` 回包；`1:72/1:74` 流程保持；`aliveMonsterCount()==0` 本地开门保留。
4. **P2 `[die effect]`/`[die sound]`**：`mobParser.ts` 增 `dieEffect?: [number, number, number]`（当前只在 `KNOWN_KEYS`），`pvfCatalog` 透传；`dieSound` 已有。**消费**（死亡时特效/演出）等 t152 明确 3 值含义后再实现，避免把未知字段当慢动作。
5. **P2 触发绑定**：等 t152 确认 Finish 是组队 2–4 人终结演出还是单人通关也触发；按配置驱动开关（PVF 数据 + 开关项），不要写死「Boss 死即触发」。
6. **测试**：解析器用真实 `etc/finishsystem.etc` 夹具（成功/失败效果、时间线、未知命令）；引擎用假时钟验证 `Speedup/SlowDown` 线性插值与不改变 `fixedStep` 物理 dt；协议用帧序列测试 0:31→1:49→0:34/0:35→1:72→1:73→1:74。

---

## 10. 产物清单

`docs/reverse/t151_work/`：
- `t151_ida_probe1..6.py` + `probe1..6.txt`
- `pvf_die_effect.py` + `pvf_die_effect.txt`
- （临时）`DNF.exe.i64` 副本与 `ida_p1..6.log` —— 已删，原库 `analysis/ida/DNF.exe.i64` 未触碰。

只读核对文件：`web-client/src/a12Client.ts`（L764–778）、`web-client/src/data-pvf/mobParser.ts`（L66/111/194/357/471）、`web-client/src/pvfCatalog.ts`（L512/3327）、`web-client/src/dungeonEngine.ts`（L5560、L1993/2004/2010/2130/2137）、`web-client/src/main.ts`（L2152–2165，t149 已记）。
