# t158 离线复盘：既有 PC 原版取证中的 Overkill/额外杀伤、通关时序与慢动作线索

> 任务 t158（worker `runtime-capture`，attempt `c70e1e79-c3fc-4132-9de2-6d641e419afd`，2027-01-02 22:26 起）。
> **只读离线复盘**：未启动/操作 DNF、未抢前台、未发键、未动 Chrome/DB/Java/脚本/PVF/dist/game-files；仅新增本报告与 `analysis/capture-pc-finish/offline-analysis/` 下 3 个只读产物。
> 承接：[t152 PC 动态实测](F:/Project/IdeaProject/dnf-60-server/docs/verify/pc-observed-finish-2027-01-02.md)、[t123 PC 实测 part2](F:/Project/IdeaProject/dnf-60-server/docs/verify/pc-observed-behavior-part2-2027-01-02.md)、[t97 PC 实测 part1](F:/Project/IdeaProject/dnf-60-server/docs/verify/pc-observed-behavior-2027-01-02.md)、[t149 静态](F:/Project/IdeaProject/dnf-60-server/docs/reverse/dungeon-clear-slowmotion.md)、[t150 静态](F:/Project/IdeaProject/dnf-60-server/docs/reverse/pvf-clear-slowmotion-inventory.md)、[t151 静态](F:/Project/IdeaProject/dnf-60-server/docs/reverse/t151-finish-trigger.md)。

## 0. 结论（TL;DR）

| 问题 | 结论 | 证据等级 |
|---|---|---|
| 既有 PC 原版取证里有**结算窗口 / 翻牌 / Boss 房**画面吗？ | **没有**。全部 PC 原版动态证据（t97 城镇、t123 洛兰首间房、t152 洛兰首间房）都未到 Boss 房、未通关。全 `analysis/` 只有 2 个视频（run1/run2）。 | 目录清单 + 文件名扫描 + 日志对时 |
| 结算界面是否显示「额外伤害/Overkill」及数值？ | **既有取证未覆盖，无法证实或证伪**。 | — |
| 「Overkill/额外伤害」在数据层存在吗？ | **存在，但国服 A12 的译名是「额外杀伤」**：`tutorialtip_contents_4` 明确给出 30% 阈值定义；`[overkill] 1` 是 3 个装备的 `[if]` 触发条件。 | PVF 原文（高） |
| 结算评分里是否含 overkill 计分项？ | **PVF 评分数据 `ranksysteminfo.etc` 312 行内 0 处 overkill/额外**；服务端 `0:34`/`0:35` 包内**也没有** overkill 字段（评分来自客户端上报的 rawScore）。客户端 C++ 评分公式是否把 overkill 计入 rawScore：**未定位**（t149/t151 同样未定位评分发送函数）。 | PVF 原文 + Java 脚本（高） |
| 既有取证里有**通关击杀慢动作 / 顿帧 / Finish 演出**吗？ | **没有画面证据**（未到 Boss 房/未通关）。t152 Frida 时间源在首间房战斗期间主 tick 稳定 ≈196–245/s，无骤降；唯一失焦降频段不是慢动作。`etc/finishsystem.etc` 的时间流速数据（t149）只是"触发后演出层"，t151 认为 Trigger 绑定仍不可静态定位、更可能是组队 2–4 人终结演出。 | 动态（t152）+ 静态（t149/t150/t151） |
| 服务端日志有无 Boss/通关？ | **有 2 场**：12:10:23–31（会话 #290 C7207）与 22:28:57–22:29:04（会话 #308 C7101）。两场**当时均无录屏/截图**（按文件修改时间与全量视频扫描核对）。22:28 场次来源未确认，不能当 PC 原版画面证据。 | 日志（高） |

**一句话**：离线复盘确认「额外杀伤（overkill）30% 阈值」是真的写在 PVF 里、且被装备条件消费；但**没有任何既有画面**能证明结算界面或战斗飘字显示它，也**没有任何 Boss 房画面**能证明通关慢动作。

---

## 1. 既有 PC 原版取证盘点（逐目录）

| 目录 / 文件 | 取证时间 | 内容 | Boss 房 | 结算窗口/翻牌 | 来源 |
|---|---|---|---|---|---|
| `analysis/capture-pc-obs/`（probe-01..20、state-01..32、shots） | 目录 mtime 01-01 00:22 ~ 01-02 09:11（t97） | 选频道/选角/艾尔文防线/Town Map/NPC 对话/商店/引导提示——纯城镇 | 无 | 无 | [pc-observed-behavior-2027-01-02.md](F:/Project/IdeaProject/dnf-60-server/docs/verify/pc-observed-behavior-2027-01-02.md) |
| `analysis/capture-pc-obs2/`（s08..s34、shots/face-*、exp-*） | 01-02 上午（t123） | 城镇→选择界面（s15-right3）→洛兰首间房战斗（s16 进本、s19 击杀"92 Exp"、s21 幽灵/复活币、s22 复活） | 无 | 无 | [pc-observed-behavior-part2-2027-01-02.md](F:/Project/IdeaProject/dnf-60-server/docs/verify/pc-observed-behavior-part2-2027-01-02.md) |
| `analysis/capture-pc-finish/`（frames/run1.mp4 126MB 600s 25193 帧、run2.mp4 87MB 600s 21711 帧、raw/s01..s34*、raw/timehook*.jsonl、shots/run1-t*、run2-t*、minimap-s33/s34） | 01-02 18:33–18:55（t152） | 城镇→选择界面→18:37:53 进洛兰→首间房与哥布林战斗 81% A→95% S→探索找出口 | 无 | 无 | [pc-observed-finish-2027-01-02.md](F:/Project/IdeaProject/dnf-60-server/docs/verify/pc-observed-finish-2027-01-02.md) |
| `analysis/capture/`（probe-01..17、jump-test-01..03、frida-* 日志） | t4 | Frida 未生效时代的城镇画面 | 无 | 无 | t4 |
| `analysis/e2e-final*`、`e2e-run2`（step-*-room*-cleared.png 等） | 01-01 ~ 01-02 | **Web 端** headless Chrome 实测截图；`cleared` 是 Web 房间清空画面 | — | — | 非 PC，不可作证 |
| 全量视频扫描（mp4/avi/mkv/mov/webm/gif） | — | 仅 `analysis/capture-pc-finish/frames/run1.mp4` 与 `run2.mp4` 两个 | — | — | 本次扫描 |
| 文件名扫描 `result\|clear\|card\|finish\|victory\|结算\|翻牌\|boss\|overkill\|rank\|score\|reward` | — | 仅命中 e2e-* 的 Web 截图、ZxcvbnData 字典、`analysis/ida/*tvmp_clearAxis.c`；**无 PC 结算/翻牌/Boss 房** | — | — | 本次扫描 |

> 说明：`analysis/e2e-final*` 是 web 客户端测试（如 [e2e-final12/README.md](F:/Project/IdeaProject/dnf-60-server/analysis/e2e-final12/README.md)），此前已确认不是 PC 原版，不能与 PC 取证混用。

---

## 2. 服务端日志中的通关/Boss 会话（2 场）

完整摘录见 [t158_clear_events.txt](F:/Project/IdeaProject/dnf-60-server/analysis/capture-pc-finish/offline-analysis/t158_clear_events.txt)（由 `t158_pvf_overkill_review.py` 从 [logs/server.log](F:/Project/IdeaProject/dnf-60-server/logs/server.log) 只读提取）。

### 场次 A — 12:08–12:10，会话 `#290 C7207 admin/DragnSoul`

| 时刻 | 事件 |
|---|---|
| 12:08:23.779 | LOGIN 成功 admin id=1 relay=127.0.0.1:7207 |
| 12:08:25.722 | 进入游戏 DragnSoul Lv3 城镇 1 区域 |
| 12:08:48.587 | `1:15 START_GAME tutorialDone=1` |
| 12:08:50.122 / .138 | `1:16 SELECT_DUNGEON id=1 diff=0 mode=0` → `进入副本 1 难度 0 房间数 6 Boss 0 2` |
| 12:09:04.889 | `1:48 MOVE_MAP -> 1 0 mapId 12 revisit false` |
| 12:09:36.204 → 12:09:38.775 → 12:09:54.325 | `-> 0 0 mapId 3`（revisit true）→ `-> 0 1 mapId 8` → `-> 0 2 mapId 14`（Boss 房 `0 2`） |
| 12:10:23.844 | `1:42_DIE_MONSTER.js` **Boss 房清空，发 0:31 请求评分** |
| 12:10:24.046 | `1:49_SET_PLAY_RESULT.js` **通关结算 副本 1 难度 0 评分 105 分数 99 a12(99+0) len=16** → 0:31→1:49 约 **202 ms** |
| 12:10:31.242 / .246 | `1:75_EPLP_COMMAND` A12 USERINFO → **回城（after-clear） 1 2 568 249**（结算后约 **7.2 s**） |

- 12:05–12:15 文件修改时间扫描：**无任何**截图/录屏/抓帧文件；全量视频也只有 t152 的 run1/run2（18:33 之后）。

### 场次 B — 22:27–22:29，会话 `#308 C7101 admin/DragnSoul`

| 时刻 | 事件 |
|---|---|
| 22:27:22.683 | LOGIN 成功 账号=admin id=1 relay=127.0.0.1:7101 |
| 22:27:24.587 | 进入游戏 DragnSoul Lv3 城镇 1 区域 |
| 22:27:49.530 | `1:15 START_GAME tutorialDone=1` |
| 22:27:51.080 / .099 | `1:16 SELECT_DUNGEON id=1 diff=0 mode=0` → `进入副本 1 难度 0 房间数 6 Boss 0 2` |
| 22:28:13.484 → 22:28:31.750 | `1:48 MOVE_MAP -> 0 1 mapId 8` → `-> 0 2 mapId 14`（Boss 房 `0 2`） |
| 22:28:57.101 | `1:42_DIE_MONSTER.js` **Boss 房清空，发 0:31 请求评分** |
| 22:28:57.212 | `1:49_SET_PLAY_RESULT.js` **通关结算 副本 1 难度 0 评分 105 分数 99 a12(99+0) len=16** → 0:31→1:49 约 **111 ms** |
| 22:29:04.305 / .312 | `1:75_EPLP_COMMAND` → **回城（after-clear） 1 2 568 249**（结算后约 **7.1 s**） |
| 22:29:28.363 | 连接断开 |

- **来源未确认**：22:27–22:29 的这次会话发生在本任务认领（≈22:27–22:28）前后；当时我在做只读梳理、未启动/操作任何程序。22:25–22:36 的文件扫描中没有对应截图/录屏。**不能当作 PC 原版画面证据**；它也不改变"两场通关都没有画面"的结论。
- 场次 A/B 的 `MOVE_MAP` 路径不同（A 先到 (1,0) 再到 (0,0)→(0,1)→(0,2)；B 直接 (0,1)→(0,2)），两场都在同一服务端实例（java 6176）上，日志时间戳可继续与后续录屏对齐。

### 日志字段解读（[settlement.js](F:/Project/IdeaProject/dnf-60-server/src/main/resources/scripts-ch12/lib/settlement.js#L240-L275)）

- `1:49_SET_PLAY_RESULT`：`playResult(s, pkt)` 先回 `1:49 {1}`；Boss 已死且未结算时调 `sendClear(s)`。
- `sendClear` 发 **0:34 PLAY_RESULT**：7 字节 `u8 rankByte + u32 clearMs + u8 timeBonus + u8 rawScore`（由 `etc/ranksysteminfo.etc` 的 `BuildPlayResult` 换算），日志 `a12(99+0)` = `rankByte=99, timeBonus=0`；`评分 105` = `rankCode`（105↔99=SSS 档），`分数 99` = 客户端上报的 rawScore（0..100）。**这三个数都与 overkill 无关**。
- **0:35 CLEAR_REWARD**：baseExp/rankExp/partyExp=0/avatarExp=0、eventType=0、9×u32=0、免费卡/黄金卡条目、金币、clearMs——**无 overkill/额外杀伤字段**。
- 服务端**没有**逐条记录 0:34/0:35/1:72/1:73/1:74 的日志行；日志里的「通关结算」行就是 `sendClear` 下发的时刻，等价于 0:34+0:35 已发出（[settlement.js](F:/Project/IdeaProject/dnf-60-server/src/main/resources/scripts-ch12/lib/settlement.js#L191-L275)）。`1:72 SCORE_SCROLL_STATE`、`1:73 CARD_SELECT_RIGHT_STATE`（回 `{1,u16 1,u16 0xFFFF×3}` 后启动 **3950 ms** 定时器翻免费卡并发 1:74，再启动 **60 s** 自动回城）是客户端后续上报/翻牌阶段（[settlement.js](F:/Project/IdeaProject/dnf-60-server/src/main/resources/scripts-ch12/lib/settlement.js#L319-L339)），本次两场日志均未记录到这些行。
- 说明：`1:49_SET_PLAY_RESULT.js` 文件头注释写「请求（≥22 字节）：偏移 12 u32 队伍分、偏移 20 u16 评分码、偏移 24 u32 个人分」，与 `playResult` 实码读 `raw[0]`（0..100 实时评分）、日志 `len=16` 并不完全一致（新旧协议兼容差异），本轮未展开——不影响"包内无 overkill 字段"的结论。

---

## 3. 静态数据：Overkill/额外杀伤在 PVF 里的真实语义

原文摘录见 [t158_overkill_pvf.txt](F:/Project/IdeaProject/dnf-60-server/analysis/capture-pc-finish/offline-analysis/t158_overkill_pvf.txt)（182 行，可复现脚本 [t158_pvf_overkill_review.py](F:/Project/IdeaProject/dnf-60-server/analysis/capture-pc-finish/offline-analysis/t158_pvf_overkill_review.py)）。

### 3.1 定义原文（载入提示）

`etc/etc.kor.str` 第 264 行（cp949）：
```
tutorialtip_contents_4>- 백어택 : 적을 뒤에서 공격시\n- 오버킬 : 전체 HP의 30% 이상 데미지로 적을 죽일시\n- 카운터 : ...
```
`etc/etc.chn.str` 第 264 行（gb18030）：
```
tutorialtip_contents_4>- 背击 : 从敌人背后进行攻击\n- 额外杀伤 : 一招致命并消耗敌方30%以上的HP\n- 破招 : ...
```

- **韩文**：`오버킬 : 전체 HP의 30% 이상 데미지로 적을 죽일시` →「以全体 HP 30% 以上的伤害击杀敌人时」。
- **中文（国服 A12）**：**「额外杀伤 : 一招致命并消耗敌方30%以上的HP」**——与"额外伤害/Overkill/最后一击伤害超过怪物总血量 30%"的玩家说法一致，但官方译名是「额外杀伤」。
- 注意：提示键在 `.kor.str` 与 `.chn.str` 都是 `tutorialtip_contents_4`（不是 t156 摘要里写的 `altip_contents_4`；以原文行首为准）。这是**载入提示文案**，不是结算字段。
- 玩家线索里的"额外伤害（Overkill）"在数据里对应 `오버킬`/`额外杀伤`；`추가 데미지`/`追加伤害` 是另一类技能/装备属性（t156 统计 23 文件 108 处），与此无关。

### 3.2 `[overkill] 1` 作为装备触发条件（`.equ` 原文）

| 文件 | 装备 | `[if]` 条件 | `[then]` |
|---|---|---|---|
| `gunt_angry.equ`（[Script.pvf](F:/Project/IdeaProject/dnf-60-server/game-files/ch12/Script.pvf) 内条目 `equipment/character/fighter/weapon/gauntlet/gunt_angry.equ`） | 离火之愤怒臂铠（`name_29385>`，`Angry guntlet`） | `[cooltime] 2000` `[attack success] 1` `[overkill] 1` | `[target] enemy` `[probability] 10` `[passive object] 48094` |
| `n_tonfa_wyvernchisel.equ`（PVF `equipment/character/fighter/weapon/tonfa/n_tonfa_wyvernchisel.equ`） | 飞龙幻影棍（`name_30009>`） | `[cooltime] 100000` `[attack success] 1` `[overkill] 1` | `[target] myself` `[duration] 100000`（召唤 Lv50 翼龙 100 s） |
| `tonfa_wyvernchisel.equ`（PVF `equipment/character/fighter/weapon/tonfa/tonfa_wyvernchisel.equ`） | (旧)飞龙幻影棍（`name_29993>`） | `[cooltime] 100000` `[attack success] 1` `[overkill] 1` | `[target] myself` `[duration] 100000`（召唤 Lv30 翼龙 100 s） |

对应国服字符串（`equipment/equipment.chn.str`，gb18030）：
- 第 41499 行：`basic_explain_29385>以额外杀伤攻击敌人时， 有10%%的几率出现火焰爆炸。`
- 第 42617 / 42689 行：`basic_explain_29993/30009>以额外杀伤杀死敌人时， 可以召唤出1只翼龙。`（30009 另有 `\n攻击速度 +2%%`）
- 第 42618 / 42690 行：`detail_explain_29993/30009>` Lv30（100 s）/ Lv50（100 s）翼龙协助攻击，同时只能存在 1 只，受伤会提前消失。

→ **结论**：`[overkill]` 是装备脚本的**条件谓词**（"这一击成功且把敌人 overkill 击杀"），被 3 个装备消费；这是"客户端/服务端战斗里存在 overkill 判定"的硬证据（至少是脚本数据层）。但它**只说能触发装备效果**，没有说明结算界面显示什么。

### 3.3 AI 条件与同名不同物

- `aicharacter/doc/how to edit ai.rtf` 的 `3.34. [overkill] = ...` 也把 overkill 列为 AI 条件（t156：`bracket [overkill]` 共 4 处）。
- t156 统计 `a:overkill` = **10 文件 / 12 处**：`.equ 3`、`.rtf 2`、`.act 2`、`.mob 2`、`.str 2`、`.lst 1`。其中 `.act`/`.mob`/`.lst`/`.obj` 属于蜥蜴人 tispone：`monster/newmonsters/lizardman/avengers/tispone/action/castoverkill.act`、`.../overkill.act`（`[BASE ANI] ../Animation/Overkill.ani`，`[SOUND] SHAKE_WAVE 0`、`[MOTION]`）、`passiveobject/actionobject/spc/_avengers/overkill2/body.obj`（`// 익스트림 오버킬` = "Extreme Overkill"，是技能/称号名）。**它们是敌方技能/被动对象，与结算 overkill 同名不同物**（t157 `pvf_overkill.txt` 的 4 个文件名命中同样只指这些）。
- `.str` 的 2 处英文 `overkill` 来自 `hellbenter_name2>Extreame Overkill` 等技能名。

### 3.4 评分数据里没有 overkill 计分项

`etc/ranksysteminfo.etc`（312 行）全文 **0 处** `overkill`/`오버킬`/`额外`。结构：
- `[dungeon clear time average]`（L1–227）：副本 × 职业 × 难度的通关时间均值表（ms）。
- `[dungeon clear time reduction bonus]`（L242–248）：`0/10000/20000/30000 → 0`（当前全 0 分；注释说提前 10/20/30 秒加分）。
- `[rank grade]`（L250–259）：`99`SSS(96+) / `97`SS(91~95) / `95`S(86~90) / `81`A(81~85) / `76`B(76~80) / `71`C(71~75) / `66`D(66~70) / `61`E(61~65) / `≤60`F。
- `[combo interval boundaries]`（L261–310）：8 类职业 × 5 转职的连击有效时间间隔。
- `[combo practice bonus inerval] 1100`（L312，ms）。
- → **PVF 评分表本身没有 overkill 项**。客户端 rawScore 是否在别处（C++）加 overkill 分：未定位（t149/t151 也未定位）。

### 3.5 相关文档交叉引用

- [t149 dungeon-clear-slowmotion.md](F:/Project/IdeaProject/dnf-60-server/docs/reverse/dungeon-clear-slowmotion.md)：`etc/finishsystem.etc` 的 `effect_timer`/`object_timer` 时间流动比 `Set/Speedup/SlowDown` + `Finish_black_bar`/`Finish_Success`/`cut_scene`（MoveToInside/Shake/SetGrayScale）/`RewardBuff` 等演出；**触发绑定未定**。
- [t150 pvf-clear-slowmotion-inventory.md](F:/Project/IdeaProject/dnf-60-server/docs/reverse/pvf-clear-slowmotion-inventory.md)：PVF 无 slow/time-scale 字段（35 个 ASCII 关键词 0 命中）；`[die effect]` 非慢动作；`[clear condition]` 等过关判定数据未被 Java/scripts 消费；`.dgn [boss room entrance condition]` 未消费。
- [t151 t151-finish-trigger.md](F:/Project/IdeaProject/dnf-60-server/docs/reverse/t151-finish-trigger.md)：Finish 触发绑定无法静态定位（`DNF.exe` 无明文字符串、脚本 key 运行时解密、`sub_B33460` 是 VM thunk）；**Finish 更可能是组队 2–4 人终结/成功失败演出**（`possible member count 2 3 4`、`finish effect select type random`），`t149` 的"A12 过关慢动作=Finish 时间流速"应降级为候选；`1:49/1:72/1:73/1:74` 发送函数未定位；WS2_32.send 有 6 个调用者。
- [t152 pc-observed-finish-2027-01-02.md](F:/Project/IdeaProject/dnf-60-server/docs/verify/pc-observed-finish-2027-01-02.md)：首间房战斗段无变慢/冻结/黑边/扫描/灰度/推拉/震动；Frida `timeGetTime`/`sub_46B0A0`/`sub_38DDDA0` hook，run1 主 tick 每秒 median 196（进副本与首间房击杀期间**无骤降再恢复**），run2 median 207、18:50:40–18:55:09 因 DNF 失焦降为 0–51/s（焦点效应，**不是慢动作**）；未 hook 到 effect/object 计时器。
- [t97](F:/Project/IdeaProject/dnf-60-server/docs/verify/pc-observed-behavior-2027-01-02.md) / [t123](F:/Project/IdeaProject/dnf-60-server/docs/verify/pc-observed-behavior-part2-2027-01-02.md)：只有城镇与首间房行为观测（移动 220px/s、双击/Shift 不加速、哥布林朝向、92 Exp 击杀、复活币），无 overkill/慢动作表述。
- 全 `docs/**/*.md` 检索 `Overkill|overkill|额外伤害|额外杀伤|超杀|오버킬`：除本次与 t156/t157 产物外**无命中**（`audio-system.md` 的 `SM_OVERHIT` 是玩家受击音效、`combat-skill-damage.md:276` 的 `over` 是无关子串）。
- 只读参考 t156 产物 `docs/verify/t156/_kwscan_overkill.json`（205,111 文件、141.5 MB、43.9 s）：`오버킬` 17 文件 46 处（`.str` 27 处）、`[overkill]` 4 处、`추가 데미지` 23 文件 108 处（技能/装备追加伤害，另一类）、`a:finish` 210 文件 823 处、`a:damage bonus` 1842 文件 1857 处（`.atk` 字段，与 overkill 无关）。t157 产物 `docs/reverse/t157_work/`（pvf_overkill.txt、strings_scan.txt 等，另有 684 MB 的 `DNF.exe.i64` 临时副本）仅只读引用；IDA 字符串扫描 `overkill` 0 命中。

---

## 4. 战斗内 Overkill 表现（飘字/顿帧/特效/音效）的取证覆盖

| 期望表现 | 既有 PC 原版取证 | 结论 |
|---|---|---|
| 最后一击 overkill 时的伤害飘字/字样 | s27–s29 战斗截图、run1 抽帧（t520/t560 等） | 未见任何 "overkill/额外杀伤" 字样；但这些都是 640×480 全屏截图、字极小，且**未确认哪一击是 overkill**；也未到 Boss 房。→ **未覆盖** |
| 强打击顿帧 / 终结特写 | 同上 | 未见可辨识的顿帧/特写（对照 t152 的 timehook：首间房战斗段 tick 稳定）。→ **未覆盖** |
| 音效 | 无音频证据（无录音；`SM_OVERHIT` 是受击音效，不等同 overkill） | 未覆盖 |
| 结算窗口的「额外杀伤」评分行/数值 | 无结算窗口画面 | **未覆盖** |

---

## 5. 缺什么证据 / 待补采清单（最小采集方案；本任务不执行）

**前置**：任何一次进 Boss 房的补采都需要用户空闲窗口并授权前台输入（或由已有会话的其他人代跑）；本任务按约束不做，也未启动任何进程。

1. **Boss 房最后一击前后各 3–5 秒、≥30fps 的录屏**（理想 60fps）：用现有的 ffmpeg gdigrab + Frida `timehook` 同时采；起录前先记录录屏起始的墙钟时间（`Get-Date -Format o`），以便与服务端 `logs/server.log` 的 `Boss 房清空` / `通关结算` / `回城（after-clear）` 对齐。
2. **触发 overkill 的战斗画面**：确认最后一击是否满足 30% 阈值（可在同一只怪上用不同伤害的最后一击做对照：>30% vs <30%）；记录飘字、顿帧（tick 是否骤降）、特效、音效、持续帧数。数值依据：`[overkill] 1` 装备（离火之愤怒臂铠/飞龙幻影棍）是否触发（火焰爆炸 / 翼龙召唤）是最直接的"客户端确实识别 overkill"的行为判据。
3. **0:31 → 1:49 → 0:34/0:35 → 1:72 → 1:73 → 1:74 → 1:75 回城的全程**：以服务端日志时刻为锚（`Boss 房清空，发 0:31`、`通关结算`、`回城（after-clear）`），在录屏上标注每段的墙钟/视频时间；理想再在 Frida 里 hook WS2_32 send/recv（或记录收包时间戳）以拿到精确的 0:34/0:35 到达时刻（t151 有 send 调用者线索）。
4. **结算窗口截图**：整窗 1 张 + 评分行/数值区域 1–2 倍放大裁剪（Lanczos）各 1 张；逐项记录：连击杀伤率、评分(SSS/SS/S/A/B/C/D/E/F)、分数、通关时间、是否有"额外杀伤/额外伤害/Overkill"字样及其数值（有→记录原文与数值；没有→明确记录"该栏不存在"）。OCR 不确定的标待人工确认，不臆断。
5. **翻牌阶段（1:73/1:74）**：记录 3950 ms 自动翻免费卡与 60 s 自动回城的画面时序，确认结算窗口是否有"额外杀伤"相关动画/提示。
6. **对照口径**：韩服原文（`etc/etc.kor.str`）写"全体 HP 30% 以上伤害击杀"；国服提示写"一招致命并消耗敌方30%以上的HP"。补采时若拿不到内部伤害数值，只有行为（装备是否触发）可测；如需测阈值本身，需要读客户端本地算分/伤害显示（或装 `[overkill]` 装备做 >30%/<30% 对照）。
7. **最小工具/环境**：ffmpeg（已装）、Frida 17.32.3（已装）、`analysis/capture-pc-finish/tools/frida_timehook.py`、`analyze_timehook.py`；需用户空闲窗口授权。可参考 t152 的坑：选择界面只有约 30 秒（超时会被服务端 `1:142_LEAVE_DUNGEON_SELECT` 回城），须在同一次驱动序列内"触门→等选择界面→Space"；启动票据约 5 分钟有效。

---

## 6. 本次只读操作清单（可复现）

脚本 [t158_pvf_overkill_review.py](F:/Project/IdeaProject/dnf-60-server/analysis/capture-pc-finish/offline-analysis/t158_pvf_overkill_review.py)（只读 [Script.pvf](F:/Project/IdeaProject/dnf-60-server/game-files/ch12/Script.pvf) 与 [logs/server.log](F:/Project/IdeaProject/dnf-60-server/logs/server.log)）：
- 生成 [t158_overkill_pvf.txt](F:/Project/IdeaProject/dnf-60-server/analysis/capture-pc-finish/offline-analysis/t158_overkill_pvf.txt)（182 行）
- 生成 [t158_clear_events.txt](F:/Project/IdeaProject/dnf-60-server/analysis/capture-pc-finish/offline-analysis/t158_clear_events.txt)（31 行）

其它只读检查：`docs/**/*.md` 关键词检索（overkill/额外伤害/额外杀伤/超杀/오버킬）、`analysis/**` 全量视频扫描与文件名扫描、`logs/server.log` 通关相关检索、`src/main/resources/scripts-ch12/lib/settlement.js` 与 `1_49_SET_PLAY_RESULT.js` 阅读、t156/t157 产物只读引用。

**未改动**：DNF 未启动/未操作（本任务全程未启动任何进程）、Chrome 未动、DB/Java/scripts-ch12/PVF/game-files/dist 未动、既有取证目录未覆盖（仅新增 `offline-analysis/`）。

---

## 7. 回填 t158 的答复要点

- **是否找到额外伤害/Overkill 证据**：既有 PC 原版**画面证据 = 无**（无结算窗口/无飘字核对）；**PVF 数据证据 = 有**（`tutorialtip_contents_4` 的「额外杀伤」30% 定义 + `[overkill] 1` 装备条件 ×3）；**结算评分数据 = 无 overkill 项**（`ranksysteminfo.etc` 0 命中、服务端 0:34/0:35 无字段）。
- **是否找到通关慢动作画面**：无（未到 Boss 房；t152 首间房 tick 稳定，t151 认为 Finish 更可能是组队演出）。
- **缺什么证据**：Boss 房最后一击（overkill 前后）录屏、结算窗口/翻牌截图放大、0:31→1:49→0:34/0:35→1:72/1:73/1:74→回城全程时序；最小采集方案见 §5。
