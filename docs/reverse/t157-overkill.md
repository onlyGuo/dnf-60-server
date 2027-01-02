# Overkill / 额外伤害 / 最后一击 与慢动作·顿帧关联的静态排查（t157）

> 触发：用户 22:26 线索——通关击杀 Boss 瞬间慢动作，早期结算评分有「额外伤害（Overkill）」机制：**最后一击伤害超过怪物总血量 30% 触发**，常伴强打击顿帧与通关慢动作感；另有 Finish Slow-mo / 击杀特写 / 终结演出等叫法。
> 前情：t149（`docs/reverse/dungeon-clear-slowmotion.md`：无全局 timeScale；唯一时间流速 = `etc/finishsystem.etc` Finish 系统，触发绑定静态未定位）、t151（`docs/reverse/t151-finish-trigger.md`：finishsystem 无明文；`.mob [die effect]` 解析/写回已定位、消费未定；1:49/72/73/74 发送函数与清房本体未定）。
> 范围与方法：只读 `analysis/ida/DNF.exe.i64` 的**临时副本**（`docs/reverse/t157_work/DNF.exe.i64`，结束后删除）无头反编译（IDA 9.5，`ida.exe -A -S<script> -L<log>`）+ 只读 `game-files/ch12/Script.pvf`（`web-client/tools/pvf_reader.py`）+ 只读 `web-client/src/**`、`src/main/resources/scripts/**`。**未改**产品源码/测试/dist/Java/PVF。
> 证据等级：`[IDA 高]` = 反编译/常量/字符串直接证实；`[IDA 中]` = 由调用形态/字符串/上下文推断；`[PVF 高]` = 真实 PVF 原文；`[t3/t2/t132/t135/t149/t151]` = 既有文档已证；`[待证]` = 静态不可得，需动态（t152 runtime-capture 已另派）。
> 产物：`docs/reverse/t157_work/`（脚本 + `strings_scan.txt`、`pvf_overkill*.txt`、`equip_overkill_ctx.txt`、`ai_doc_decode.txt`、`probe1..10.txt`）。

---

## 0. 结论（TL;DR）

1. **`[overkill]` 在 A12（国服 2011）客户端里确实存在，但它是“条件/统计标签”，不是“额外伤害（Overkill）评分项”，也没有“最后一击伤害 > 怪物总血量 30%”的阈值判定证据。**
   - EXE 字符串池只有 1 处 `[overkill]`（UTF-16 @ `0x10e1500`，nsn 段，key 槽 `0x10e14fc` 值 `0x159c2ca1` 运行时解密占位），与 `[aerial]/[combo]/[revive]/[target death]/[my death]` 等并列。`[IDA 高]`
   - 未找到 `overkill rate` / `extra damage` / `excess` / `bonus damage` / `추가 데미지` / `오버킬` / `额外伤害` / `超杀`（多编码均无命中）；未找到 `hit stop` / `hitstop` / `slow motion` / `time scale` / `timescale` 等字符串（`strings_scan.txt`）。`[IDA 高]`（否定性）
   - **未找到**「最后一击伤害 > 最大 HP 30%」的任何比较/阈值常量证据：`0.3f` 常量在 19 个函数被引用，抽样反编译的 10 个（`sub_61D500`、`sub_481DA0`、`sub_4F8CF0`、`sub_549A80`、`sub_631200`、`sub_6324F0`、`sub_6620E0`、`sub_6835F0`、`sub_6FB120`、`sub_38DCD41`）均不含 HP/damage/death/time/slow 语义（`probe8.txt`）；受击函数 `sub_5062F0`（503 B）只有受击减速/硬直；`CNAIMonster` 帧更新/死亡表现 `0x4DDE40`（835 B）未见 HP/damage/death/time/slow 命中（`probe6.txt`、`probe8.txt`）。`[IDA 中]/[待证]`
   - 评分数据 `etc/ranksysteminfo.etc` 只有 5 个段落：`[dungeon clear time average]`、`[dungeon clear time reduction bonus]`（当前全 0）、`[rank grade]`、`[combo interval boundaries]`、`[combo practice bonus inerval] 1100`，**无 overkill / 额外伤害 / 最后一击**；服务端脚本 `settlement.js`（只读）评分只看 1:49 的 partyScore/rawGrade/playerScore，**无 overkill**；`web-client` 与 `src/main/java` 同样没有 overkill 概念。`[PVF 高]` + 只读核对
2. **`[overkill]` 在 A12 的三条实际用途链（全部定位）**：
   - **① AI `[think]` 条件（CNRDAIThink）**：`sub_588940` 把 `[overkill]` 映射为条件枚举 **33**（`[target death]`→29、`[revive]`→30、`[combo]`→31、`[aerial]`→32、`[overkill]`→33）；条件求值器 `sub_58A590` 的 `case 0x21`（33）把参数写入 `*(*(a1+4)+1032)` 并返回 1；`sub_58D410` 是参数取值 helper。AI 文档 `aicharacter/doc/how to edit ai.rtf` L136–137 定义（解码）：**「상대방이 오버킬로 죽었는지를 체크 / 상대방이 죽을 때」=「检查对方是否因 overkill 而死 / 对方死亡时」**。`[IDA 高]` + `[PVF 高]`
   - **② 装备 `[if]…[then]` 条件**：全 PVF 只有 3 个 `.equ` 用 `[overkill] 1`，都是格斗家武器：
     - `n_tonfa_wyvernchisel.equ` L39：`[if] [cooltime] 100000 [attack success] 1 [overkill] 1 [/if] [then] [target] myself [duration] 100000 [reduce duration at pvp module] 75 [summon monster] 60110 30 1 [/then]`
     - `tonfa_wyvernchisel.equ` L42：同上但 `[summon monster] 60110 50 1`
     - `gunt_angry.equ` L38：`[if] [cooltime] 2000 [attack success] 1 [overkill] 1 [/if] [then] [target] enemy [probability] 10 [passive object] 48094 0 0 0 55 0 [/then]`
     - 属性条件 DSL 解析器 `sub_A99C90`（t2 已定为「装备/状态属性表」）L1380–1389：命中 `[overkill]` 且 `sub_A50F80(0)==1` → `v399 = 26; sub_408FB0(&v399)`（与 `[revive]`=23、`[combo]`=24、`[aerial]`=25 相邻）；`sub_408FB0` 是 80 B 的 token 向量 push。`[IDA 高]` + `[PVF 高]`
   - **③ 战斗统计标签**：`sub_FE59F0`（0xFE59F0，838 B）初始化 55 个字符串全局 `dword_183DFD8..0x183E0B0`，其中 `dword_183E03C = sub_4807C0(dword_10E14FC) = [overkill]`；`dword_183E03C` 的 xref 只有 `sub_FE59F0` 写入（0xfe5b79）。`[IDA 高]`
3. **与慢动作/顿帧/Finish 的关联：没有找到任何绑定证据。**
   - `[overkill]` 不在 `etc/finishsystem.etc` 中（全 PVF 的 `overkill` 命中 10 个文件里没有 finishsystem.etc；`pvf_overkill_all.txt`）；`sub_58A590` 的 case 0x21、`sub_A99C90` 的 26 号条件都未见调用时间流速/帧步长/镜头/FSOUND。
   - t149/t151 结论不变：A12 没有全局 slow-motion / timeScale；唯一时间流速机制是 `finishsystem.etc` 的 `effect_timer`/`object_timer`（`Set/Speedup/SlowDown`，只作用于演出计时），且数据侧只支持**组队 2–4 人终结/成败演出**（`[possible member count] 2 3 4`）；触发绑定因运行时解密 + VM thunk（`sub_B33460` → `nsn` 段 0x38DCFD7）静态不可得。
   - 「顿帧」：EXE 无 hit stop 字符串；`sub_5062F0` 的 `hitDelay = 333 × (hitRecovery × 0.01)` 是受击硬直，不是全屏顿帧；`CNAIMonster` `0x4DDE40` 未含时间缩放逻辑。`[die effect]`（t151）是死亡特效 3 整数（`CCharacter+2320/2324/2328`），消费未定位，无慢动作语义。
   - `etc/ultimateskillcutscene.etc`（941 行 / 47,421 B）是**终极技能过场**：`[SKILL INDEX] 职业 转职 技能索引`、`[ONAIR ONLY]`、`[FLIP TYPE]`、`[START POSITION]`、`[ANI FILE] \`etc/UltimateSkillAni/...\``、`[MOVE DIR]`；`[SKILL INDEX]` 槽 `0x12c7000` 被 `sub_A7D930`（0xA7D930，1,213 B，244 行伪代码）引用。是技能（Γ 极鬼剑术等）的 cutscene，**不是**击杀特写。`[IDA 中]` + `[PVF 高]`
4. **结论（给用户线索的判定）**：A12 客户端数据/EXE 中**没有**「额外伤害（Overkill）结算评分」，也没有「最后一击 > 总血量 30% 触发」；`[overkill]` 只是「对方是否因超杀而死」的 AI 事件条件、装备 `[if]` 触发条件与统计标签。用户线索的 30% 阈值/评分机制**在本版本没有静态证据**，若确实存在只能来自动态行为、其它版本客户端或服务端实现（本地服务端脚本/Java 亦无）。

---

## 1. 本轮方法与证据文件

| 文件 | 内容 |
|---|---|
| `t157_work/scan_strings.py` → `strings_scan.txt` | `DNF.exe` 多编码扫描：英文 ASCII/UTF-16（overkill、extra damage、excess、bonus damage、last hit、final hit、slow motion、slowmo、time scale、timescale、hit stop、hitstop、stop/freeze frame 等，police）、韩文 CP949/UTF-16（오버킬、초과、추가 데미지、마무리）、中文 GBK/UTF-16（额外伤害、超杀 等）；PVF 文本全扫（39 文件命中，多为 `slow`/`combo` 等无关词）；`etc/ranksysteminfo.etc` 全文 |
| `t157_work/pvf_overkill.py` → `pvf_overkill.txt`、`ranksystem_tail.txt` | PVF `overkill`（前缀扩展名集）4 文件；`ranksysteminfo.etc` 关键行；`ultimateskillcutscene.etc` 头部 220 行 |
| `t157_work/pvf_overkill_all.py` → `pvf_overkill_all.txt` | **全 PVF 205,111 条目**（39.7 s）`overkill`/`[aerial]`/`[revive]`/`[combo]` 分布：overkill 10 文件、aerial 1（AI 文档）、revive 2、combo 6 |
| `t157_work/equip_overkill_ctx.txt` | 3 件 `[overkill] 1` 武器的 `[if]…[then]` 完整上下文 + 名称/稀有度；AI 文档 RTF L120–141 原文 |
| `t157_work/decode_ai_doc.py` → `ai_doc_decode.txt` | RTF `\'hh` → CP949 解码：L136「상대방이 오버킬로 죽었는지를 체크 / 상대방이 죽을 때」 |
| `t157_work/t157_ida_probe1.py` → `probe1.txt` | IDA `Strings()` 扫描（`[overkill]` 不在 IDA 自动字符串表，需二进制定位）；关键词字符串 31 条（无 overkill/finish 明文） |
| `t157_work/t157_ida_probe2.py` → `probe2.txt` | 二进制定位 `[overkill]` = UTF-16 @`0x10e1500`，key 槽 `0x10e14fc` = `0x159c2ca1`；池上下文 `[set target monster]/[set friend character]/[overkill]/[aerial]/[combo]/[revive]/[target death]/[my death]/[coo…`；槽 xref 3 个：`sub_588940`（0x588cf3）、`sub_A99C90`（0xa9c18d）、`sub_FE59F0`（0xfe5b65） |
| `t157_work/t157_ida_probe3.py` → `probe3.txt` | `sub_588940`（2006 B，235 行）：字符串→枚举（`[overkill]`→33）；`sub_A99C90`（21,982 B，3239 行）；`sub_FE59F0`（838 B，55 项全局字符串表）；`[rank grade]` 槽 `0x12c6178`→`sub_30A8B58`（.tvmp）、`[dungeon clear time reduction bonus]`→`sub_31017BB`（.tvmp，decompile None）、`[combo interval boundaries]`→`sub_30A8B58`、`[combo practice bonus inerval]`→`sub_308F391`（.tvmp） |
| `t157_work/t157_ida_probe4.py` → `probe4.txt` | `dword_183E03C` 的 xref 仅 `sub_FE59F0`（0xfe5b79）；统计表 0x183e028..0x183e0b0 均只有 `sub_FE59F0` 写入；`sub_588940` 的数据引用 = 0x10e1d80（函数指针表，位于 `CNRDAIThink` vtable 0x10e1d60 旁）；`sub_A99C90` 全函数 grep |
| `t157_work/t157_ida_probe5.py` → `probe5.txt` | `sub_588940` 映射开头；`sub_A99C90` L1378–1389 `[overkill]` 分支；`.tvmp` 段 `sub_30A8B58`/`sub_31017BB`/`sub_308F391` 反编译（.tvmp 伪代码不可靠/None） |
| `t157_work/t157_ida_probe6.py` → `probe6.txt` | `etc/ultimateskillcutscene.etc` 关键字 `[SKILL INDEX]` 槽 `0x12c7000`→`sub_A7D930`（0xa7da06）；`sub_408FB0`（80 B token push）；`sub_5062F0` 全文（受击硬直公式）；`0x4DDE40` 无 HP/damage/time/slow 命中；`cutscene`/`UltimateSkill` 字符串无直接 xref/槽 xref（0） |
| `t157_work/t157_ida_probe7.py` → `probe7.txt` | `last damage explosioin size`（宽串 @`0x11fe030`，slot `0x11fe02c`=0，无 xref）；`sub_A7D930`（[SKILL INDEX] 引用者，1213 B）反编译；`0.3f`/`30.0f`/`0.7f`/`70.0f` 常量引用统计 |
| `t157_work/t157_ida_probe8.py` → `probe8.txt` | `0.3f` 引用的 10 个函数快查（均不含 HP/damage/death/time/slow 关键词）；0x10e1d78 周边函数指针表（0x58a590/0x588880/0x588940/0x5888a0/0x589120） |
| `t157_work/t157_ida_probe9.py` → `probe9.txt` | `sub_58A590`（0x58A590，3,961 B，705 行）条件求值器 switch；`case 0x21`（33 = overkill）→ `*(*(a1+4)+1032) = sub_58D410(...)`；return 1；`sub_58A590` xref 只在 `0x10e1d78` 表 |
| `t157_work/t157_ida_probe10.py` → `probe10.txt` | `sub_58D410`（121 B）参数取值 helper；`case 0x1C..0x22`：`0x1E`=[revive]、`0x1F`=[?] 写 `+1024`、`0x20`=[?] 调 `sub_594F80`、`0x21`=[overkill] 写 `+1032`、`0x22` 调 `sub_594FA0` |

IDA 运行方式（同 t149/t151）：`ida.exe -A "-S<脚本>" "-L<日志>" <临时 DNF.exe.i64>`；脚本用 `ida_hexrays.decompile` 写 UTF-8 结果文件（IDA 无 stdout）。`0x10e1500` 等 `nsn` 段宽字符串不在 `idautils.Strings()` 里（`probe1.txt` 未见），用原始 PE 字节定位后转 VA 再查 xref。

---

## 2. 多编码字符串结论（`strings_scan.txt`）

- **命中**：
  - `overkill` UTF-16LE 1 处 @`0x10e1500` ∈ nsn，完整 `[overkill]`（key 槽 = `0x10e14fc`，值 `0x159c2ca1`）；ASCII `overkill`、韩文 `오버킬`、中文 `超杀/额外伤害` 均 0。
  - `last damage` 1 处：`ps last damage explosioin size`（@`0x11fe030`，slot `0x11fe02c`=0，0 xref，拼写 `explosioin`；同区还有 `ps last explosioin size`）。**未定位引用**；从命名看像某技能/攻击的「最后一击爆炸尺寸」参数，**不能**当作 overkill 机制。
  - 韩文 `초과`（超过）6 处：金币/购买数量/限时等无关上下文；`추가` 9 处：经验/物品/技能等无关；`데미지` 3 处：调试/报错等无关。
  - PVF 文本：`overkill` 命中 10 个文件（§3），`slow`/`combo`/`finish` 等 39 个文件多为技能 `slow`/`combo` 等无关词。
- **无命中**：`overkill rate`、`over damage`、`overdamage`、`extra damage`、`excess`（damage）、`bonus damage`、`last hit`、`final hit`、`final blow`、`killing blow`、`kill shot`、`slow motion`/`slowmo`/`slow-mo`、`time scale`/`timescale`、`time dilation`、`hit stop`/`hitstop`/`hit-stop`、`stop frame`、`freeze frame`、`dead time`、`death slow`、`overkill bonus`、`additional damage`、`추가 데미지`、`오버킬`、`额外伤害`、`超杀`、`마무리`（EXE）/`[overkill]` 条件等。

---

## 3. `[overkill]` 的三条实际用途链

### 3.1 AI `[think]` 条件（CNRDAIThink 枚举 33）

- 字符串池上下文（`probe2.txt`，`[overkill]` 前后）：`[set target monster]`、`[set friend character]`、`[overkill]`、`[aerial]`、`[combo]`、`[revive]`、`[target death]`、`[my death]`、`[coo…`。每个标签前 4 字节是 key 槽（`0x159c2ca1` 占位），槽地址被 `sub_4807C0(dword_X)` 运行时取文本。
- `sub_588940`（0x588940–0x589116，2006 B，CNRDAIThink vtable `0x10e1d60` 一族）把标签串映射为编号（反编译 L140–190）：
  `[target death]`(槽 `0x10E156C`)→29、`[revive]`(`0x10E1550`)→30、`[combo]`(`0x10E1538`)→31、`[aerial]`(`0x10E151C`)→32、**`[overkill]`(`0x10E14FC`)→33**（再往下 34–44 是 `[set friend character]`/`[set target monster]` 等）。`[IDA 高]`
- 条件求值器 `sub_58A590`（0x58A590–0x58B509，3,961 B，705 行）`switch(*(a1+24))`，`case 0x21`（=33）：
  ```c
  case 0x21:
    if ( v2 != 0 ) {
      v94 = 0;
      *(_DWORD *)(*(_DWORD *)(a1 + 4) + 1032) = (unsigned __int64)*(float *)sub_58D410(&v94);
    }
    return 1;
  ```
  `sub_58D410`（0x58D410，121 B）是从 `this` 的有序表按整数 token 取 `float` 参数的 helper（返回 float 指针）。相邻：`case 0x1E`（`[revive]`）做条件比较（`sub_592060`/`sub_1DD4F1C`）；`case 0x1F` 写 `+1024`；`case 0x20` 调 `sub_594F80`；`case 0x22` 调 `sub_594FA0`。`[IDA 高]`
- **AI 文档原文**（`aicharacter/doc/how to edit ai.rtf` L136–137，RTF `\'hh` CP949 解码，`ai_doc_decode.txt`）：
  `상대방이 오버킬로 죽었는지를 체크 / 상대방이 죽을 때 / 사용방법` → **「检查对方是否因 overkill 而死 / 对方死亡时（使用）」**；同组 L121–134：`[my death]`「我死时」、`[target death]`「对方死时」、`[revive]`「我复活时」、`[combo]`「连击数值比较（攻击时）」、`[aerial]`「空中连击数值比较（攻击时）」。`[PVF 高]`
- 触发时机由 AI 的 `[think] [overkill] 1` 事件条件调用（`t3 §3.2` 的 AI 词表 `[think] [<条件>] <操作数>`）；`[overkill] 1` 中的 1 是传给条件的操作数（`sub_58D410` 取参）。**该条件的具体比较（是否用伤害 vs HP）不在本 case；它只把参数写进 AI 对象 `+1032`**。谁读 `+1032`、怎样判定 overkill 未定位 → `[待证]`。

### 3.2 装备 `[if]…[then]` 条件与属性 DSL 条件 26

- 全 PVF 只有 3 个 `.equ` 含 `[overkill] 1`（`pvf_overkill_all.txt`）：
  - `equipment/character/fighter/weapon/tonfa/n_tonfa_wyvernchisel.equ` L36–46：
    ```
    [if]
    [cooltime] 100000
    [attack success] 1
    [overkill] 1
    [/if]
    [then]
    [target] `myself`
    [duration] 100000
    [reduce duration at pvp module] 75
    [summon monster] 60110 30 1
    [/then]
    ```
  - `equipment/character/fighter/weapon/tonfa/tonfa_wyvernchisel.equ` L39–49：同形，`[summon monster] 60110 50 1`
  - `equipment/character/fighter/weapon/gauntlet/gunt_angry.equ` L35–46：`[cooltime] 2000 [attack success] 1 [overkill] 1` → `[target] enemy [probability] 10 [passive object] 48094 0 0 0 55 0`
  - 语义（`[IDA 中]` + `[PVF 高]`）：**攻击成功且该击为 overkill 时**触发 `[then]`（召唤怪物 60110 或概率 10% 放被动对象 48094）——是装备触发条件，不是评分项，也不改变时间流速。`[overkill] 1` 的 `1` 是条件参数（开关/值）。
- 属性条件 DSL 解析器 `sub_A99C90`（0xA99C90–0xA9F26E，21,982 B，3239 行，t2 已定为「装备/状态属性表」）L1380–1389：
  ```c
  v68 = (wchar_t *)sub_4807C0(dword_10E14FC);        // "[overkill]"
  if ( sub_406A60((int)&v388, v68) != 0 ) {
    if ( sub_A50F80(0) == 1 ) { v399 = 26; sub_408FB0(&v399); }
    goto LABEL_369;
  }
  ```
  其中 L1354 `[revive]`→`v399=23`、L1364 `[combo]`→`24`、L1370 `[aerial]`→`25`、L1380 `[overkill]`→`26`、L1390 下一个→`27`；`sub_408FB0`（0x408FB0–0x409000，80 B）是动态 token 向量 push（把 int 追加到 `this` 的 `[+4]` 起数组、`+8` 游标、`+12` 容量）。`[IDA 高]`
- **该条件（26）在装备 `[if]` 求值时的实现（比较伤害与 HP 或取 overkill 状态）未定位**：`sub_A99C90` 只把条件编号推入列表，求值器不在本轮范围内（`[待证]`）；`[攻击成功]`、`[cooltime]` 等同组条件同样未定位求值代码。

### 3.3 统计标签（55 项全局字符串表）

- `sub_FE59F0`（0xFE59F0–0xFE5D36，838 B）：顺序 `sub_4807C0(dword_10Exxxx)` 写入 `dword_183DFD8..dword_183E0B0` 共 55 个全局字符串；`dword_183E03C = sub_4807C0(dword_10E14FC)` 即 `[overkill]`（`probe3.txt` L466–530）。其标签顺序与 `sub_588940` 的 55 项关键字一致（`[target death]/[my death]/[revive]/[combo]/[aerial]/[overkill]…`）。
- `dword_183E03C` 的 xref 仅 `sub_FE59F0` 写点（0xfe5b79），全表 0x183e028..0x183e0b0 的 xref 也只有 `sub_FE59F0`；**没有直接读取点**（可能通过基址+索引间接寻址）→ 统计项消费方未定位。`[IDA 高]`/`[待证]`
- `sub_588940`、`sub_58A590` 都在 `CNRDAIThink` vtable（`0x10e1d60`）一族：`0x10e1d60: 0x58d7b0, 0x10e1d64: 0x589350, 0x10e1d68: 0x588900, 0x10e1d6c: 0x58b6b0, 0x10e1d70: 0x58d660, 0x10e1d74: 0x58d670, 0x10e1d78: 0x58a590, 0x10e1d7c: 0x588880, 0x10e1d80: 0x588940, 0x10e1d84: 0x5888a0, 0x10e1d88: 0x589120, 0x0`（`probe8.txt`）。`[t3 §337–342]` 已记 0x589120=条件关键字映射、0x58A590=条件求值 switch 0xE..0x36。

### 3.4 PVF 中其它 `overkill` 命中（均非机制）

| 文件 | 行 | 内容 | 判定 |
|---|---|---|---|
| `monster/newmonsters/lizardman/avengers/tispone/action/overkill.act` | 2 | `[BASE ANI] \`../Animation/Overkill.ani\`` | 怪物动作名 |
| `.../tispone/action/castoverkill.act` | 2 | `[BASE ANI] \`../Animation/CastOverkill.ani\``、`[SOUND] \`SHAKE_WAVE\` 0` | 怪物施法动作名 |
| `.../tispone/body.mob` | 118/121 | `[attack action]` 列表含 `Action/CastOverkill.act`、`Action/Overkill.act` | 怪物攻击动作 |
| `passiveobject/passiveobject.lst` | 3410 | `8079 \`ActionObject/SPC/_Avengers/Overkill2/Body.obj\` // 복수의 기사들 : 티스포네의 오버킬` | 怪物被动对象名（「复数的骑士：Tispone 的 Overkill」） |
| `skill/skill.kor.str`、`skill/skill.chn.str` | 1487 | `hellbenter_name2>Extreame Overkill` | 技能名文本（Hellbenter 技能） |
| `aicharacter/doc/how to edit ai.rtf` | 136–137 | `[overkill]` AI 条件文档（§3.1） | 文档 |

---

## 4. 「最后一击伤害 > 怪物总血量 30%」阈值/判定排查

| 检查 | 结果 | 等级 |
|---|---|---|
| `DNF.exe` 多编码 `30%` 语义字符串（overkill rate/extra damage/excess/超杀 等） | 全部 0 命中（`strings_scan.txt`） | `[IDA 高]` 否定 |
| `etc/ranksysteminfo.etc` | 5 段：`[dungeon clear time average]`（副本×队伍数基准时间）、`[dungeon clear time reduction bonus]`（0/10000/20000/30000→全 0）、`[rank grade]`（99/97/95/81/76/71/66/61；注释：96+ SSS、91–95 SS、86–90 S、81–85 A、76–80 B、71–75 C、66–70 D、61–65 E、≤60 F）、`[combo interval boundaries]`（各职业/转职连击间隔 ms，如剑士 1220/852/920/866/920）、`[combo practice bonus inerval] 1100`。**无 overkill、无「额外伤害」、无「最后一击」** | `[PVF 高]` |
| `ranksysteminfo` 读取方 | 槽 xref：`[rank grade]`/`[combo interval boundaries]`→`sub_30A8B58`（`.tvmp` 段，614 B，反编译为 VM 伪代码不可靠）；`[dungeon clear time reduction bonus]`→`sub_31017BB`（`.tvmp`，decompile None）；`[combo practice bonus inerval]`→`sub_308F391`（`.tvmp`，1,291 B）。解析在 `.tvmp` 保护段，静态不可靠 | `[IDA 中]`/`[待证]` |
| 服务端 `settlement.js:playResult`（只读） | 读 1:49：偏移 12 u32 队伍分、偏移 20 u16 评分码、偏移 24 u32 个人分；`d.lastScore = playerScore > 0 ? playerScore : partyScore`；`normalizeRank` 仅按 rank/score 阈值（35 E…105 SSS）；`sendClear` 计算经验/卡/耗时；**无 overkill** | 只读核对 |
| `src/main/java`、`web-client/src` 搜 `overkill` | 0 命中 | 只读核对 |
| 伤害受击函数 `sub_5062F0`（0x5062F0–0x5064E7，503 B，129 行） | 受击减速/硬直公式：`accel = speed*(-1000)/hitDelayMs`；`hitDelay = 333.0 × (hitRecovery × 0.01)`（t1/t3）；无 HP/overkill/时间缩放 | `[t2/t3]` + `probe6` |
| `CNAIMonster` 帧更新/死亡表现 `0x4DDE40`（835 B，156 行） | grep `HP/damage/die/death/time/speed/slow/overkill/2320..2328` 0 命中 | `[IDA 中]` |
| 阈值常量 `0.3f`（`0x3E99999A`） | 89 个数据候选、21 个 xref、19 个函数；抽样 10 个函数（`probe8.txt`）均无 HP/damage/death/time/slow 关键词；`30.0f` 仅 5 个函数（`sub_6620E0`、`sub_6765D0`、`sub_775E60`、`sub_EA2550`、`sub_EA2930`——后两者为音频，t132） | `[IDA 中]` 无相关证据 |
| `ps last damage explosioin size`（@0x11fe030） | slot `0x11fe02c`=0、无 xref；可能是「最后一击爆炸尺寸」的遗留/间接引用参数，不能证明机制 | `[待证]` |

**判定**：没有找到 `final damage > maxHp * 0.3`（或 `> hp * 0.3`、`>= 30%`）一类的比较路径、常量、flag 或评分字段。若用户的线索来自「早期版本」或「其它服务端」，本仓库 A12 的客户端与当前服务端脚本都不支持它。

---

## 5. 慢动作 / 顿帧 / 击杀特写 / Finish（交叉 t149/t151）

- **全局时间缩放**：t149 已全库排除（无 slow motion/timeScale/GameSpeed/SpeedScale 游戏系统；`sub_46B0A0` 帧率统计、`sub_38DDDA0` 主 tick、`sub_401280` 帧间隔平滑、`CNSpeedControl*` 皆非）。t157 多编码补搜 `hit stop`/`time scale`/`timescale`/`slow motion`/`slowmo`/`freeze frame` 仍 0 命中（`strings_scan.txt`）。
- **唯一时间流速机制 = `etc/finishsystem.etc`**（t149）：`effect_timer`/`object_timer` 的 `Set/Speedup/SlowDown`（时间流动比 0..100），`Set 0` → `Speedup 2000,100` 等，只作用于**效果/对象绘制计时**；`cut_scene MoveToInside/Shake/SetGrayScale`、`ani_ptr paintscreen`、`sound play`（t132 audio.xml 标签→`playSfxTag`）、`finish_controller StartScan`、`player_controller RewardBuff 180000`。数据侧 `[possible member count] 2 3 4` → **组队 2–4 人终结/成败演出**。触发绑定仍静态不可得（字符串池 key 运行时解密 + `sub_B33460` 8 B VM thunk → `0x38DCFD7` nsn 混淆段），需 t152。`[t149/t151]`
- **本轮新增对照**：`overkill` 与 finishsystem 无交集：`pvf_overkill_all.txt` 的 10 个命中文件没有 `etc/finishsystem.etc`；`sub_58A590` case 0x21 与 `sub_A99C90` 26 号条件都不调用时间/渲染/音效模块；`etc/ultimateskillcutscene.etc` 也未见 `overkill`。
- **「击杀特写」候选**：`etc/ultimateskillcutscene.etc`（941 行）是**终极技能过场**（技能施放时切镜头/移动/ANI，`[SKILL INDEX]` 按职业-转职-技能索引 → `[ANI FILE] etc/UltimateSkillAni/*.Ani`、`[MOVE DIR]`、`[MOVE DIR OBSERVER]`）；`[SKILL INDEX]` 槽 `0x12c7000` → `sub_A7D930`（0xA7D930–0xA7DED，1,213 B，244 行）解析器。不是击杀 Boss 特写。`[IDA 中]` + `[PVF 高]`
- **顿帧**：EXE 无 hit stop 字符串；`sub_5062F0` 是受击硬直（`hitDelay`）不是全场停顿；`[die effect]`（t151）是死亡特效 3 整数（`CCharacter+2320/2324/2328`，PVF 注释「죽을 때 보여줄 이펙트 지정」），消费未定位，无时间语义。
- 结论：**没有 overkill → 慢动作/顿帧/Finish 的绑定证据**；t149 对「A12 过关/击杀慢动作 = Finish」的候选结论**继续降级**（数据侧只支持组队演出）。

---

## 6. 交叉核对

| 来源 | 结论 | 与 t157 是否一致 |
|---|---|---|
| t2 `combat-skill-damage.md` | `sub_A99C90`=装备/状态属性表（201 标签：暴击/背击/命中率/元素/抗性/减伤条件 DSL）；`sub_5062F0`=受击减速；`sub_EA2930`=音频播放核心（不是伤害）；最终伤害合成消费方未定位 | 一致；t157 补：`[overkill]` 是 `sub_A99C90` 条件 DSL 的枚举 26，且 3 件武器在 `[if]` 中使用它 |
| t3 `monster-dungeon-ai.md` | KNMDAIThink vtable `0x10e1d60`、vtable 槽 `0x58A590`/`0x588940` 映射与求值 switch 0xE..0x36（条件关键字↔枚举映射未定位为动态） | 一致；t157 补：`[overkill]`→33 与 `case 0x21` 求值体；`[target death]`→29 等 |
| t132 `audio-system.md` | `sub_EA2930` 是音频播放核心 | 一致；`30.0f` 的两个音频函数引用不构成 overkill 证据 |
| t135 | 技能呈现差距（技能类） | 无冲突 |
| t149 `dungeon-clear-slowmotion.md` | 无全局 timeScale；唯一时间流速=`finishsystem.etc`（time line 0 冻结→Speedup 2000,100）；触发绑定未定位 | 一致；t157 进一步确认 `overkill` 不在 finishsystem 数据/代码中 |
| t151 `t151-finish-trigger.md` | finishsystem 无明文；`sub_B33460`=VM thunk；`[die effect]` 解析/写回已定位、消费未定；1:49/72/73/74 发送/清房未定 | 一致；本轮未翻转 |
| t8 `protocol-boundary.md` | 1:49 取 body[0] 0..100、0:34/0:35 等 | 未复核全文；沿用 t149 引用 |

---

## 7. 未定位清单（交动态 / 后续）

| # | 项 | 状态 |
|---|---|---|
| U1 | `[overkill]` 条件「对方是否因 overkill 而死」的实际判定（伤害 vs HP 比较、overkill flag 设置点） | `[待证]`：`sub_58A590` case 0x21 只写 AI 对象 `+1032` 并 return 1；该字段/flag 的读取点与比较未定位。可用 t152 动态在 `0x4DDE40` 死亡路径设断 / 读 `+1032`；或在 `sub_58A590` case 0x21 命中时回溯调用栈 |
| U2 | 装备 `[if]` 条件 DSL 求值器（条件 26 = overkill 的求值实现） | `[待证]`：`sub_A99C90` 只把编号 26 推入 token 列表；求值函数未定位（`[attack success]`/`[cooltime]` 同组） |
| U3 | `[overkill]` 统计标签（`dword_183E03C`）的消费方/用途 | `[待证]`：无直接 xref，可能经数组基址间接访问 |
| U4 | 「最后一击伤害 > 怪物总血量 30%」阈值 / 「额外伤害（Overkill）」结算评分 | **无静态证据**（EXE 字符串、常量抽样、ranksysteminfo、服务端 settlement、web/java 均无）；需动态或其它版本/其它服务端证据 |
| U5 | `etc/finishsystem.etc` 读取/执行器/触发绑定 | `[待证]`（t149/t151；VM/运行时解密） |
| U6 | `.mob [die effect]` 消费与 3 整数含义 | `[待证]`（t151） |
| U7 | `1:49/1:72/1:73/1:74` 发送函数、客户端 `alive==0` 开门本体、`sub_B33460(...,74,0,0)` 的 74 语义 | `[待证]`（t151） |
| U8 | `ps last damage explosioin size` 的引用方/语义 | `[待证]`（slot=0 无 xref；可能由数据池偏移间接使用） |

---

## 8. 给 web 对齐的建议（需要什么数据 + 触发条件）

1. **不要实现**「最后一击伤害 > 30% 最大 HP → 额外伤害评分/慢动作」：A12 客户端 EXE、`etc/ranksysteminfo.etc`、服务端 settlement 脚本、当前 web 源码均无该机制证据。在拿到动态/版本证据前，加这套逻辑会与 PC 不一致（属于伪造行为）。
2. **结算/评分保持 t3 结论**：1:49 只给 body[0]（0..100），0:34 的 `rankByte+clearMs+timeBonus+rawScore` 以服务端为准，1:72→1:73→1:74 翻牌；`ranksysteminfo.etc` 只有时间/连击/rank 数据，`[combo practice bonus inerval] 1100 ms` 可作为连击宽限数据（若客户端评分用到）。不要新增 overkill 项。
3. **`[overkill]` 若要支持（装备/触发）**：应作为 **数据驱动的装备条件**实现——解析 `.equ` 的 `[if]…[then]`（`[cooltime]`/`[attack success]`/`[overkill]` 及 `[then]` 的 `[summon monster]`/`[passive object]`/`[probability]`/`[target]`/`[duration]`），条件 26 与 `[revive]/[combo]/[aerial]` 同组；触发时机为「攻击命中且该击为 overkill（对方死亡时）」——**具体是否/怎样判定 overkill（伤害与 HP 关系）需先由 t152 动态确认 U1/U2**，不要自行设定 30% 阈值。若装备 `[if]` 条件 DSL 在服务端权威（物品属性/触发属服务端），web 端只需展示结果（怪物/被动对象出现）。
4. **慢动作/顿帧**：维持 `fixedStep(STEP_MS)` 物理时钟（t149：不要改逻辑步长）；`finishsystem.etc` 解析为数据表 + 独立的演出时钟（`effect_timer/object_timer` 流速 `Set/Speedup/SlowDown`）按 t149/t151 建议；触发绑定等 t152。顿帧（若存在）应为 `hitDelay` 受击硬直（`sub_5062F0` 公式 t1/t3 已有）而非全局时间缩放，web 现有 `hitStop/hitstopScaleMs`（battleTiming.ts，provisional t65）已近似，不应与 overkill 绑定。
5. **数据字段**：`etc/ultimateskillcutscene.etc`（终极技能过场）如需支持技能 cutscene，可按 `[SKILL INDEX]`→`[ANI FILE]`/`[MOVE DIR]`/`[FLIP TYPE]` 数据驱动（本任务未要求，仅线索）。
6. **动态验证要点（t152）**：hook `sub_588940`/`sub_58A590` case 0x21 看 `+1032` 与调用栈；断 `sub_A99C90` L1380 看 3 件武器 `[if]` 的求值；在怪物死亡（`0x4DDE40` 前后 / `sub_5062F0` 上层）检查是否有「伤害 vs 剩余 HP/maxHP」比较或 `[overkill]` 条件置位；hook `WS2_32.send` 抓 1:49 是否有额外字段（t3 已证只 body[0]）；同屏观察 30% 是否出现。

---

## 9. 产物清单

`docs/reverse/t157_work/`：
- `scan_strings.py`、`strings_scan.txt`
- `pvf_overkill.py`、`pvf_overkill.txt`、`ranksystem_tail.txt`
- `pvf_overkill_all.py`、`pvf_overkill_all.txt`
- `equip_overkill_ctx.txt`、`decode_ai_doc.py`、`ai_doc_decode.txt`
- `t157_ida_probe1..10.py`、`probe1..10.txt`
- 临时 `DNF.exe.i64` 副本与 `ida_p1..10.log` —— 已删；原库 `analysis/ida/DNF.exe.i64` 未触碰。

只读核对文件：`src/main/resources/scripts/lib/settlement.js`（`playResult`）、`web-client/src/data-pvf/mobParser.ts`、`web-client/src/a12Client.ts`、`web-client/src/dungeonEngine.ts`、`docs/reverse/combat-skill-damage.md`、`docs/reverse/monster-dungeon-ai.md`、`docs/reverse/audio-system.md`、`docs/reverse/dungeon-clear-slowmotion.md`、`docs/reverse/t151-finish-trigger.md`。
