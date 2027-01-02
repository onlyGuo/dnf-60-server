# A12 Overkill（「额外杀伤」）与结算评分 / Finish 慢动作的 PVF 数据盘点（t156）

> 触发：用户 2027-01-02 22:26 提供线索——通关击杀 Boss 瞬间的慢动作演出，早期版本结算评分中有「额外伤害（Overkill）」机制（最后一击伤害超过怪物总血量 30% 触发）。t149/t150/t151 已排除 `slow motion`/`timescale` 字段并确认 `etc/finishsystem.etc` 的唯一时间流速机制，但**没有搜过 `overkill`**；本卡补这一关键词面。
> 范围：只读 `game-files/ch12/Script.pvf`（158,170,460 字节，sha256 `eae8983dfce9098dbf131a9dbe2581afc8b59528be5cc253aa263a923b19d652`，205,111 条目）+ ImagePacks2/4 的 NPK 索引（1,057 个 NPK / 47,473 条目）+ `web-client/src`、`src/main/resources/scripts-ch12`、`docs/reverse/**`（只读对照）。**未改产品源码/测试/dist/Java/PVF**。
> 证据等级：**[PVF 高]** = 真实 PVF 原文/行号；**[NPK 高]** = NPK 解包帧逐帧目视核对；**[只读代码]** = 仓库源码现状；**[推断]** = 文本/字段推断；**[未决]** = 数据不可得，需要 DNF.exe 反汇编或动态实测。
> 产物：`docs/verify/t156/overkill-inventory.json`（85,245B，sha256 `3A9E9A8A2DDA2F89DC4F8E9AA626A4F6853428E161BFFDE4A77F51E94798EA0B`）、`probe_t156.py`、`_kwscan_overkill.py/.json`、`_npk_scan_result.py/.json`、`frames_result*/`。

---

## 0. 结论速览

| 问题 | 结论 | 确定度 |
|---|---|---|
| PVF 里有没有 Overkill / 额外伤害？ | **有**，但 A12 中文的专名叫「**额外杀伤**」，不叫「额外伤害」；「额外伤害」「超杀」「处决」在全库均 **0 命中**。韩文用「오버킬（overkill）」，17 文件/46 次。`overkill`（ASCII）10 文件/12 次。 | 高（全库字节扫描） |
| 30% 阈值来自哪里？ | **唯一 PVF 出处是教程提示文本**：`etc/etc.kor.str:264` `tutorialtip_contents_4`（同一行内另有 `altip_contents_4`）：`- 오버킬 : 전체 HP의 30% 이상 데미지로 적을 죽일시`；中文 `etc/etc.chn.str:264`（**GBK** 解码）：`- 额外杀伤 : 一招致命并消耗敌方30%以上的HP`。**PVF 里没有任何可执行的阈值字段**（`etcparameter.etc`、`serverparameter.etc`、`ranksysteminfo.etc`、`finishsystem.etc` 的 overkill/technique/style/score 计数均为 0）；DNF.exe 里是否硬编码 30% 未在本卡验证。 | 高（文本原文）/ 中（实现位置） |
| Overkill 在评分/结算里是什么角色？ | 它是**「技巧分（테크닉 점수 / 技巧分数）」三要素之一**：`etc/etc.kor.str:263-264, 290-291`（中文同）：操作分（스타일 점수 / 操作分数）= 连续技（5 连击以上）+ 双重伤害（2 人以上同时攻击同一敌人）+ 凌空追击；技巧分 = **背击 + 额外杀伤（Overkill）+ 破招**。任务文本亦写「(背击、破招或额外杀伤成功时，可以提升技巧)」。**PVF 没有 rawScore 公式/权重表**（`ranksysteminfo.etc` 无 overkill 节）；`0:34` 的 rawScore 是客户端 1:49 `body[0]`（0..100，`settlement.js:153,167-172`），服务端只用 `rawScore + timeBonus` 对照 `[rank grade]`（99/97/95/81/76/71/66/61）算评级。 | 高（三要素/评分表原文）；权重公式：中–低（PVF 无，客户端 EXE 内） |
| `[overkill]` 标签是什么？ | 是 PVF 的**触发条件 DSL**：3 件装备 `.equ` 的 `[if] … [attack success] 1 [overkill] 1 [/if]`（离火之愤怒臂铠 29385 `gunt_angry.equ:38`；旧飞龙幻影棍 29993 `n_tonfa_wyvernchisel.equ:39`；飞龙幻影棍 30009 `tonfa_wyvernchisel.equ:42`）。全库 `[overkill]` 仅 4 个文件（3 `.equ` + 1 AI 文档 `aicharacter/doc/how to edit ai.rtf` 3.34，解码原文：「`[overkill]` = 상대방이 오버킬로 죽었는지를 체크(상대방이 죽을때)`」= 检查对方是否被 overkill 致死，对方死亡时使用；`[think] [overkill] 1`）。`.skl`/`.atk`/`.dgn`/`.map`/`.ai`/`.aic` 的 `[overkill]` 实际用例 **0**。t2 `combat-skill-damage.md:276` 已列 `[overkill]` 为 `sub_A99C90` 的 201 个标签之一。 | 高（原文 + 3 装备 + AI 文档） |
| 与 Finish / 慢动作有没有绑定？ | **没有数据绑定**。`etc/finishsystem.etc` 全文 overkill/score/rank 0 命中；`etc/finishsystemcutscene.etc` 0；全库 10 个含 overkill 文件不含 finishsystem 文件。`[possible member count] 2 3 4` 行 101 注释原文「피니시 시스템의 가동을 원하는 파티원 수」（**希望启动 Finish 系统的队员数**）→ 不含 1 人（单人）；`[finish effect select type] random`（行 103，可选 `condition`/`fix`）、`[fixing success/fail effect index] 0`（行 104–105）。触发条件仍未被静态定位（t151 结论）。 | 高（0 命中 + 注释原文）；运行时条件：未决 |
| 结算界面有没有「额外杀伤 / Overkill」字样？ | **没有文字帧**。`sprite_interface_newresult.NPK` 的 `result.img`（200 帧，140 个文字/数字帧全部解码）与 `result2.img`（32 帧全部解码）经人工目视核对：有「评分」「操作」「技巧」「被击数」「最新纪录!!」「成绩」「组队点数」「连击杀伤率」「最高连击数」「通关时间」「经验值」「活动」「SSS..F」「幽灵状态」等；**无 Overkill / 额外杀伤 / 额外伤害**。NPK 名字含 overkill/technique/score 的条目 **0**。`result.img` 有「操作」「技巧」两个评分项标签（f014/f015）——overkill 经「技巧」间接体现，不是独立结算行。 | 高（NPK 逐帧目视） |
| Web / 服务端现状？ | `web-client/src` 与 `scripts-ch12`/Java 中 `overkill|额外杀伤|额外伤害|超杀|오버킬|extra damage` **0 命中**。web `dungeonEngine.ts:2041 getTechHitRatePct()` 用旧公式（`resolveComboKillRatePct` :941）`bonusTechHits/totalHitsDealt`；`bonusTechHits++` 条件 = `isAerialHit || isBackHit || this.comboCount >= 2`（:5477-5478）——**缺「额外杀伤」与「破招」，且把连击≥2 算入技巧命中**，与 PVF 技巧分定义不一致。`rawScore` 是本地公式（:1982-1984）`killCount*420 + maxCombo*185 + techRate*42 - hitTakenCount*140 + 3200`（下限 2600），无 overkill 项。 | 高（只读代码） |

**一句话**：A12 PVF 里 **Overkill =「额外杀伤」= 技巧分三要素之一**，30% 规则只在 `etc/etc.chn.str` / `etc/etc.kor.str` 的教程提示文本里出现；它是可以触发装备特效的**条件标签**（3 件装备）；**不在 `ranksysteminfo.etc` 的评分表里，也不与 `finishsystem.etc`（Finish 慢动作）有任何数据绑定**。PC 端 rawScore 公式/权重与「30% 是最大 HP 还是当前 HP」的实现在 DNF.exe，PVF 数据侧不可得（未决）。

---

## 1. 扫描范围、方法与命中数

### 1.1 数据源与复现

| 项 | 值 |
|---|---|
| PVF | 158,170,460B，sha256 `eae8983dfce9098dbf131a9dbe2581afc8b59528be5cc253aa263a923b19d652`，205,111 条目（探针 `source.scriptPvf` 复算一致） |
| 关键字扫描 | `docs/verify/t156/_kwscan_overkill.py` → `_kwscan_overkill.json`：205,111 条 `read_bytes` 原始字节，**不分扩展名（含二进制）**；ASCII 不区分大小写；中文 GBK + UTF-8；韩文 CP949。实测 **205,111 文件 / 141,532,819 字节 / 43.9 秒**，21 个命中键 |
| 补充词扫描（首轮词表未含） | `probe_t156.py` 的 `extraScan`：`额外杀伤`（GBK）3 文件/24 次、`额外`（GBK）41/117、`杀伤` 3/52、`一招致命` 1/1、`30%` 239/1,020、`오버킬`（CP949）17/46 |
| NPK 扫描 | `docs/verify/t156/_npk_scan_result.py` → `_npk_result_scan.json`：1,057 个 NPK / 47,473 条目 / 2.0 秒；`result`/`rank`/`overkill`/`technique`/`score`/`finish_system`/`dungeonfinishsys` 命中 34 条 |
| 图像帧审阅 | `sprite_interface_newresult.NPK` 的 `result2.img`（32 帧）与 `result.img`（200 帧中 140 个文字/数字帧）逐帧解码为 PNG（`frames_result2/`、`frames_result/`），用图像查看人工核对（非自动 OCR） |
| 复现 | `python -X utf8 docs/verify/t156/_kwscan_overkill.py`（约 44 秒）；`python -X utf8 docs/verify/t156/_npk_scan_result.py`（约 2 秒）；`python -X utf8 docs/verify/t156/probe_t156.py --out docs/verify/t156/overkill-inventory.json`（连续两次输出 sha256 一致 `3A9E9A8A…EA0B`） |

### 1.2 命中的关键词（21 键）

| 关键字（编码） | 文件数 | 次数 | 主要扩展名 | 语境定性 |
|---|---:|---:|---|---|
| `overkill`（ASCII） | 10 | 12 | .equ 3、.rtf 2、.act 2、.mob 2、.str 2、.lst 1 | 3 件装备的 `[overkill] 1` 条件、AI 文档 3.34、Tispone 怪物 Overkill 动作/物件、技能名 Extreame Overkill |
| `额外杀伤`（GBK，补充扫描） | 3 | 24 | quest.chn.str 18、equipment.chn.str 5、etc.chn.str 1 | **A12 中文的 Overkill 译名**：教程提示 30% 定义、3 件装备说明、技巧任务条件 |
| `额外`（GBK） | 41 | 117 | stackable.chn.str 40、quest 21、equipment 8、etc 8 … | 「额外增加经验」等无关文本；含 `额外杀伤` 24 次 |
| `杀伤`（GBK） | 3 | 52 | quest.chn.str 46、equipment 5、etc 1 | 同 3 文件（`额外杀伤` 24 + `杀伤力` 等 28） |
| `一招致命`（GBK） | 1 | 1 | etc.chn.str 1 | 中文「额外杀伤」的定义措辞（「一招致命并消耗敌方30%以上的HP」） |
| `30%`（ASCII） | 239 | 1,020 | equipment.kor.str 287、equipment.chn.str 267、partset .equ、stackable … | 大多数是装备/AI 数值；与 overkill 绑定的是 `etc.chn.str:264`（及 kor 同 key）一处 |
| `오버킬`（한글 CP949，补充扫描） | 17 | 46 | quest.kor.str 18、hellbenter.skl 5、equipment.kor.str 4、skill.kor.str 3、quest/value/*.qst 6、title .equ 1 … | 韩文 Overkill：教程 30% 定义、装备说明、技巧任务、剑圣技能名「익스트림 오버킬」 |
| `finish`（ASCII） | 210 | 823 | .etc 360、.ani 119、.als 104、.chr 65 … | 绝大多数为技能/动画名（`finish attack`、`FinishEye1.ani`、`DesperadoFinish.ani` 等），非 Finish System（t150 已述） |
| `damage bonus`（ASCII） | 1,842 | 1,857 | 全部 `.atk` | `.atk [damage bonus]` 字段（技能固有攻击力，注释「기술 고유의 공격력」），与 overkill 无关（§4.3） |
| `추가 데미지`（韩，带空格） | 23 | 108 | .str 73、.skl 28、.lst 4、.equ 3 | 技能「追加伤害」（如 `flamebulletex.skl` 对植物/昆虫/建筑护甲类型的追加伤害），与 overkill 无关 |
| `추가데미지`（韩，无空格） | 9 | 465 | .str 452、.skl 8、.equ 3、.atk 1 | 同上，技能文本 |
| `추가타`（韩） | 22 | 134 | .skl 47、.str 37、.stk 33、.equ 15 | 「追加攻击」，技能 |
| `피니시` / `피니쉬`（韩） | 33 / 27 | 296 / 127 | .stk/.skl/.str/.equ | finish 的韩文音译（技能名/说明），非 Finish System |
| `막타`（韩） | 44 | 163 | .skl 81、.stk 33、.equ 18、.chr 10 | 口语「最后一击（补刀）」，技能文本/数据 |
| `마지막 타격`（韩） | 25 | 63 | .skl 38、.str 17、.equ 3、.chr 2 | 「最后的打击」技能说明 |
| `마무리`（韩） | 7 | 23 | .str 16、.chr 3、.lay 3、.skl 1 | 「收尾/收招」，技能 |
| `처치`（韩） | 13 | 422 | .str 414、.qst 4、.lst 3、.tbl 1 | 「击杀」文本/任务 |
| `초과`（韩） | 76 | 186 | .npc 86、.ui 67、.skl 22、.str 7 … | 「超过」（泛指） |
| `오버`（韩） | 324 | 1,107 | .cre 558、.str 122、.mob 120、.lst 70 … | 通用词「over/欧巴」噪声；含 `오버킬` 的部分已单列 |
| `여분`（韩） | 1 | 1 | .sd 1 | 「余量」，无关 |
| 中文 `终结`（GBK） | 10 | 144 | .str 141、.dat 3 | 技能/台词/任务文本（非评分） |
| 中文 `必杀`（GBK） | 5 | 16 | .str 16 | 台词/技能说明（`ai_shonan_speech_2`「必杀连续技」等） |
| 中文 `追加伤害`（GBK） | 2 | 13 | .str 13 | 技能说明（如 `skill.chn.str` 双枪、`equipment.chn.str` 铁山靠贴近敌人追加伤害 +30%） |
| 中文 `最后一击`（GBK） | 3 | 78 | .str 78 | 任务名（`name_29620 最后一击`）/技能说明（普攻最后一击），非评分 |
| 中文 `溢出`（GBK） | 2 | 2 | .str 2 | 故事情节文本，非伤害溢出 |

### 1.3 明确 0 命中

- **ASCII（20 个）**：`over kill`、`over_kill`、`overkill%`、`overkill rate`、`overkill damage`、`extra damage`、`excess damage`、`damage over`、`overdamage`、`over damage`、`over-damage`、`kill bonus`、`last hit`、`final blow`、`finishing`、`finisher`、`final hit`、`kill shot`、`death blow`、`overkill bonus`。
- **中文（GBK/UTF-8，9 个）**：`额外伤害`、`超杀`、`处决`、`击杀奖励`、`多余伤害`、`伤害溢出`、`超杀伤害`、`额外伤害量`、`追加伤害量`。
- **韩文（CP949，7 个）**：`초과 데미지`、`초과피해`、`오버데미지`、`데미지 초과`、`마무리 일격`、`결정타`、`추가 피해`。
- 语义限制：0 命中说明 **PVF 数据/文本**没有这些词；不等于 DNF.exe 没有「overkill 判定」或 rawScore 公式（EXE 不在本卡范围，§9 未决）。

---

## 2. 定义文本：`etc/etc.kor.str` 与 `etc/etc.chn.str`

> 键名与行号（两文件行号一致，均按 `splitlines()` 1-based）；`altip_contents_4` 与 `tutorialtip_contents_4` 在同一行内出现（`str_key_line` 仅匹配行首，故探针里 `altip_contents_4` 为 None，按行内文本核对）。

### 2.1 `tutorialtip_contents_4` / 第 264 行（Overkill 的 30% 定义）

| 语言 | 文件:行 | 原文 |
|---|---|---|
| 韩文（CP949） | `etc/etc.kor.str:264` | `tutorialtip_contents_4>- 백어택 : 적을 뒤에서 공격시\n- 오버킬 : 전체 HP의 30% 이상 데미지로 적을 죽일시\n- 카운터 : 적이 공격이나 스킬 사용중 타격시` |
| 中文（**GBK**） | `etc/etc.chn.str:264` | `tutorialtip_contents_4>- 背击 : 从敌人背后进行攻击\n- 额外杀伤 : 一招致命并消耗敌方30%以上的HP\n- 破招 : 在敌人发动攻击或技能施放时， 率先给予打击` |

- 中文 NOT UTF-8：`etc/etc.chn.str` 必须按 **GBK** 解码（UTF-8 在第 175 字节即非法；前两份 t150 对 `.chn.str` 用 cp949 显示乱码的原因）。用 GBK 才能看到「额外杀伤」。
- 含义：**额外杀伤（Overkill）** = 击杀时「一招致命并消耗敌方 30% 以上的 HP」（韩文原文直译：「以全部 HP 的 30% 以上伤害击杀敌人时」）。这是 **全库唯一带 30% 的 overkill 定义文本**，是游戏内教程提示（`tutorialtip_*`）与 ALT 提示（`altip_*`）。
- 注意措辞差异：韩文 `전체 HP`（全部 HP，更接近最大 HP 语义）vs 中文「消耗敌方 30% 以上的 HP」（当前 HP 语义略糊）。**30% 是对最大 HP 还是当前 HP、是否含溢出伤害**，PVF 数据无法判定（[未决]）。

### 2.2 `tutorialtip_contents_3` / `tutorialtip_title_3` / `tutorialtip_title_4`（评分体系）

| 键 / 行 | 韩文（`etc.kor.str`） | 中文（`etc.chn.str`，GBK） |
|---|---|---|
| `tutorialtip_title_3` : 290 | `스타일 점수는 다음 세 가지 요소에 의해 결정됩니다.` | `※操作分数由下列三要素决定` |
| `tutorialtip_title_4` : 291 | `테크닉 점수는 다음 세가지 요소에 의해 결정됩니다.` | `※技巧分数由下列三要素决定` |
| `tutorialtip_contents_3` : 263 | `- 콤보 : 5회 이상 연속적인 공격시\n- 더블 : 2인 이상이 한적을 동시에 타격시\n- 에어리얼 : 띄운 적을 타격시` | `- 连续技 : 5连击以上的连续性攻击\n- 双重伤害 : 2人或2人以上同时攻击同一个敌人\n- 凌空追击 : 攻击浮空的敌人` |
| `tutorialtip_contents_4` : 264 | `- 백어택 … - 오버킬 … - 카운터 …` | `- 背击 … - 额外杀伤 … - 破招 …` |

- **操作分（스타일 점수 / 风格分数 / 操作分数）** 三要素：连续技（5 连击以上）、双重伤害（2 人以上同时攻击同一敌人）、凌空追击（攻击浮空敌人）。
- **技巧分（테크닉 점수 / 技巧分数）** 三要素：背击（从背后攻击）、**额外杀伤（Overkill，30% 以上 HP 伤害击杀）**、破招（在敌人攻击或技能施放时率先打击）。
- → Overkill 在评分体系里是**技巧分的一个组成事件**，不是独立的结算行/字段。结算界面的 `result.img` 只出现「操作」「技巧」「评分」标签（§5）。

### 2.3 任务文本：额外杀伤提升「技巧」

- `quest/quest.kor.str`：`condition_message_9200` 等（约 18 处）`… 테크닉 70% 이상을 기록하고 클리어하기 (테크닉은 백어택,카운터,오버킬 성공시 올릴 수 있습니다)`。
- `quest/quest.chn.str`（GBK，18 次「额外杀伤」）：`condition_message_9200> 通关格兰之森的『幽暗密林』， 要求技巧达到70%以上。 (背击、 破招或额外杀伤成功时， 可以提升技巧)`。
- 同类还有「操作」任务：`… 要求操作达到65%以上。 (凌空追击、 连击或双重攻击成功时， 可以提升操作)`（`condition_message_10210`）。
- 结论：PVF 文本明确「**额外杀伤成功 → 提升技巧**」；但「技巧% → rawScore 0..100」的换算公式不在 PVF。

### 2.4 装备说明：3 件与 Overkill 相关的装备（GBK 中文 / CP949 韩文）

| itemId | 名称（中文） | 中文说明（`equipment/equipment.chn.str`） | `.equ`、`[overkill]` 行 |
|---|---|---|---|
| 29385 | 离火之愤怒臂铠（name2: Angry guntlet） | `basic_explain_29385>以额外杀伤攻击敌人时， 有10%%的几率出现火焰爆炸。` / `detail_explain_29385> 敌人HP降到30%%以下时， 有10%%几率出现火焰爆炸。` | `equipment/character/fighter/weapon/gauntlet/gunt_angry.equ`，:38 |
| 29993 | (旧) 飞龙幻影棍（Chisel of Wyvern） | `basic_explain_29993>以额外杀伤杀死敌人时， 可以召唤出1只翼龙。` / `detail_explain_29993> …Lv30 的翼龙…存在100秒…` | `equipment/character/fighter/weapon/tonfa/n_tonfa_wyvernchisel.equ`，:39 |
| 30009 | 飞龙幻影棍（Chisel of Wyvern） | `basic_explain_30009>以额外杀伤杀死敌人时， 可以召唤出1只翼龙。\n攻击速度 +2%%` / `detail_explain_30009> …Lv50 的翼龙…` | `equipment/character/fighter/weapon/tonfa/tonfa_wyvernchisel.equ`，:42 |

- `equipment/equipment.lst` 映射：`29385 → character/fighter/weapon/gauntlet/gunt_angry.equ`、`29993 → …/tonfa/n_tonfa_wyvernchisel.equ`、`30009 → …/tonfa/tonfa_wyvernchisel.equ`。
- 韩文说明（`equipment/equipment.kor.str`）：`basic_explain_29993>적을 오버킬로 죽이면 세리말리온 1마리 소환`、`…30009>공격속도 +2%%\n적을 오버킬로 죽이면 세리말리온 1마리 소환`、`29385` 对应 10% 火焰爆炸。
- 这 3 条正是 §3 的 `[overkill] 1` 条件（装备特效触发条件 = 「以额外杀伤攻击/杀死敌人时」）。

---

## 3. `[overkill]` = PVF 触发条件 DSL（3 件装备 + AI 文档）

### 3.1 `[overkill] 1` 的装备块（原文）

```
# equipment/character/fighter/weapon/gauntlet/gunt_angry.equ  (行 38)
[if]
[cooltime] 2000
[attack success] 1
[overkill] 1
[/if]
[then]
[target] `enemy`
[probability] 10
[passive object]
48094 0 0 0 55 0 ``
[/passive object]
[/then]

# equipment/character/fighter/weapon/tonfa/n_tonfa_wyvernchisel.equ  (行 39)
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

# equipment/character/fighter/weapon/tonfa/tonfa_wyvernchisel.equ  (行 42)
[if]
[cooltime] 100000
[attack success] 1
[overkill] 1
[/if]
[then]
[target] `myself`
[duration] 100000
[reduce duration at pvp module] 75
[summon monster] 60110 50 1
[/then]
```

- `[if]` 条件 = `[attack success] 1`（攻击成功）+ `[overkill] 1`（**本次击杀为 Overkill**）→ `[then]` 触发 10% 火焰爆炸（passive object 48094）/ 召唤 60110（Lv30 与 Lv50 差异由 `30` / `50` 参数与说明一致）。
- 全库精确 `[overkill]`（带括号）仅 **4 文件**：上述 3 个 `.equ` + `aicharacter/doc/how to edit ai.rtf`。`.atk`/`.skl`/`.dgn`/`.map`/`.ai`/`.aic` 中 `[overkill]` 0 次。`overkill`（无括号，任意大小写）10 文件/12 次已全部归类（§1.2、§6.1）。
- t2 `docs/reverse/combat-skill-damage.md:276` 已把 `[overkill]` 列为 `sub_A99C90`（0xA99C90）201 个装备/状态标签之一（条件/事件 DSL）。本卡确认其在真实数据中的用法。

### 3.2 AI 文档 3.34（RTF 解码）

- 文件 `aicharacter/doc/how to edit ai.rtf`（26,561B，RTF，韩文 CP949 的 `\'xx` 十六进制转义）。
- 3.34 段原文（RTF 转义）：``3.34. `[overkill]` = \'bb\'f3\'b4\'eb\'b9\'e6\'c0\'cc \'bf\'c0\'b9\'f6\'c5\'b3\'b7\'ce \'c1\'d7\'be\'fa\'b4\'c2\'c1\'f6\'b8\'a6 \'c3\'cb\'c5\'a9(\'bb\'f3\'b4\'eb\'b9\'e6\'c0\'cc \'c1\'d7\'c0\'bb\'b6\'a7 - Event.ai)\par \'bb\'e7\'bf\'eb\'b9\'e6\'b9\'fd) [think] [overkill] 1``
- 解码（CP949）：`상대방이 오버킬로 죽었는지를 체크 (상대방이 죽을때 - Event.ai)` / `사용방법) [think] [overkill] 1`。
- 含义：`[overkill]` 是 AI 的 `[think]` 条件——**检查对方是否被 overkill 致死（对方死亡时使用，Event.ai）**；用法 `[think] [overkill] 1`。
- 但全库 `.ai`/`.aic` 实际使用 `[overkill]` 的为 **0**（仅此文档）——是文档记载的能力，未在真实 AI 中启用。

### 3.3 `[overkill]` 的触发源（文本→字段的推断链）

`etc.kor.str` 「오버킬 = 전체 HP의 30% 이상 데미지로 적을 죽일시」 → 客户端在「击杀瞬间」判定最后一击伤害是否 ≥ 目标 HP×30% → 置 overkill 标志 → ① 装备 `.equ [if] [overkill] 1` 触发（有 3 件真实装备）② AI `[think] [overkill] 1`（文档）③ 技巧分累计（说明文本：额外杀伤成功时提升技巧）。

- ①②③ 的 PVF 数据证据（原文/字段/装备）齐全；**判定算式与事件标志在 DNF.exe 内**（PVF 无实现），本卡不反汇编 → 该链「客户端如何算 30%」「overkill 是否进 rawScore 的哪一项」确定度 **中–低**，需 EXE 证据（§9）。
- 术语辨析：`overkill`（额外杀伤）≠ `.atk [damage bonus]`（技能固有攻击力，§4.3）≠ `extra damage/追加伤害`（技能说明的额外伤害值，如 `flamebulletex.skl` 的 `추가 데미지%`、`skill/atk` 等，0 个与 overkill 相关字段）≠ PvP `[kill count const]`（t150：finishPoint 常量）。

---

## 4. 评分/结算：PVF 有什么、没什么

### 4.1 `etc/ranksysteminfo.etc`（11,679B / 312 行）全文结构

| 节 | 行范围 | 内容 | 与 Overkill 关系 |
|---|---|---|---|
| `[dungeon clear time average]` | 1–227 | 副本×人数（1–4）×难度（normal/expert/master/kings/heroes）的平均通关时间（ms）表 | 无 |
| `[dungeon clear time reduction bonus]` | 242–248（有效 4 行） | `0 0`、`10000 0`、`20000 0`、`30000 0`——**全 0**（旧表 229–239 被 `//` 注释：-180000→60、-150000→70、…、30000→98，即当年的时间奖励 S/SS/SSS 表） | 无（时间奖励与 overkill 无关） |
| `[rank grade]` | 250–259 | 值 99/97/95/81/76/71/66/61；行 251–258 注释：96 分以上 SSS（99）、91–95 SS（97）、86–90 S（95）、81–85 A（81）、76–80 B（76）、71–75 C（71）、66–70 D（66）、61–65 E（61）、60 以下 F | 无 |
| `[combo interval boundaries]` | 261–310 | 职业×成长 → 连击成立的攻击间隔（ms），如 `0 0 1220 99000 //귀검사`、`0 1 852 99000 //웨폰마스터` …（40 行左右，8 个基础职业 + 转职各 5 行） | 连击属于**操作分**的「连续技」（5 连击以上）；该表是连击判定窗口，**不含额外杀伤/overkill** |
| `[combo practice bonus inerval]` | 312 | `1100` ms（连击练习加成间隔） | 无 |

- **全文件 `overkill` / `technique` / `style` / `score` 出现 0 次**（`rank` 2 次即 `[rank grade]` 开闭标签；`점수` 1 次是行 258 注释「60 이하 점수는 F」）。探针 `etcKeywordCounts` 可复算。
- 其它全局 `.etc`：`etc/etcparameter.etc`（overkill/technique/style/score/rank 全 0）；`etc/serverparameter.etc`（overkill/technique/style/score 0，`rank` 1 来自 `[clear rank exp bonusrate]`，t150 已述）；`etc/finishsystem.etc` 全 0（§6）。

### 4.2 服务端评分链（只读 `src/main/resources/scripts-ch12`）

- `settlement.js:152-154` 注释：`49 SET_PLAY_RESULT`（A12 `DNF.exe sub_444E20`）的 **`body[0]` 为客户端 0..100 实时评分（u8）**，其余字段为连击/伤害等统计；`playResult`（:159）读 `raw[0]`（:167-172）→ `d.lastA12Score = b0`（仅当 b0 ≤ 100；>100 回退累计分并 warn :173-176）。
- `buildA12PlayResult`（:94-119）：`s = clamp(rawScore,0,100)`；`timeBonus` 由 `[dungeon clear time reduction bonus]` 按 `saved = avg - elapsedMs` 查（:98-106；当前表全 0 → timeBonus 恒 0）；`total = s + timeBonus`（:107）；`rankByte` 由 `[rank grade]` 首个 `grades[i] <= total`（:111-117）；`0:34` 载荷 `u8 rankByte + u32 elapsedMs + u8 timeBonus + u8 rawScore`（:242）；`0:35 CLEAR_REWARD`（:250 起）。
- `combat.js:148` `dungeon.sendToRun(s, N.BOSS_DIE_RANK_REQ)`（0:31）由 Boss 房清空（或无 Boss 房全清）触发（t3 §6/§8.13；`BOSS_DIE_RANK_REQ = 31` 见 `dungeon.js:23`）。
- 服务端**不消费** overkill/technique/style（`overkillGrep` 对 settlement/combat/dungeon 0 命中）→ 服务端只拿客户端给的 rawScore 查表，**rawScore 怎样由技巧（含额外杀伤）算出，服务端不知情也不校验**。
- 补：客户端 `web-client/src/a12Client.ts:764-767 sendPlayResult(score, rankCode)` 发 `encodePlayResult(score, rankCode)`（:11 定义），即 body[0]=rawScore；`dungeonEngine.ts:1979 onBossDiedRankReq()` 在 0:31 时本地算（:1982-1984）并发 1:49。

### 4.3 排除：`.atk [damage bonus]` 不是「额外伤害」

- `.atk` 中 `[damage bonus]` 正则统计 **1,820 行 / 1,805 文件**（关键字扫描原串 `damage bonus` 1,857 次 / 1,842 文件，含非行首/其它写法），唯一值 92；top：`0`×575、`10`×232、`20`×191、`100`×130、`-30`×66、`-10`×59、`-20`×53、`30`×46、`50`×45、`-50`×42。
- 样例：`monster/dendroid/attackinfo/rodattack1.atk` `[damage bonus] 20 // 기술 고유의 공격력`（技能固有攻击力）；`monster/new_golem/attackinfo/stattack.atk` 20；`…/masaccio/attackinfo/attack2.atk` -95；`…/ranjerus/minesoldier/attackinfo/attack.atk` 0。
- 结论：`[damage bonus]` 是**每个 `.atk` 的攻击力修正值**（可正可负的百分比或点数，PVF 注释「기술 고유의 공격력」），与「击杀时按 30% HP 判定 overkill」无关；PVF 中不存在名为 `overkill` 的 `.atk` 字段（0 命中）。

### 4.4 其它同名干扰项

- `skill/skill.chn.str` / `skill/skill.kor.str`：`hellbenter_name>魔狱血刹`、`hellbenter_name2>Extreame Overkill`、`hellbenter_basic_explain>…익스트림 오버킬…`——是**剑圣 85 号技能**「极·鬼剑术（Extreame Overkill）」技能名/说明（`skill/swordman/hellbenter.skl` 5 次「익스트림 오버킬」；`npc/gsd.npc` 85 注释；`equipment title` 等）。拼写 `Extreame` 为原文。
- `etc/ultimateskillcutscene.etc`（38,426B）：`//귀검사 익스트림 오버킬` + `[SKILL INDEX] 0 3 85` 是**觉醒/终极技能的 cutscene 配置**（`UltimateSkillAni/Ghost_Berserker.Ani`），不是通关慢动作。
- `monster/newmonsters/lizardman/avengers/tispone/` 的 `CastOverkill.act`、`Overkill.act`、`body.mob`（`[attack action]` 列表），`passiveobject/passiveobject.lst` 8079 行 `ActionObject/SPC/_Avengers/Overkill2/Body.obj`（注释「복수의 기사들 : 티스포네의 오버킬」），`passiveobject/actionobject/spc/_avengers/overkill2/…`——**怪物 Tispone 的「Overkill」技能**，与玩家评分机制无关。
- `passiveobject/passiveobject.kor.str` 的 `weresist_8` 名称等 1–2 处技能名。
- 以上 10 个含 overkill 文件已全归类：`gunt_angry.equ`、`n_tonfa_wyvernchisel.equ`、`tonfa_wyvernchisel.equ`（3）；`how to edit ai.rtf`（1）；`castoverkill.act`、`overkill.act`、`tispone/body.mob`、`passiveobject.lst`（4）；`skill.chn.str`、`skill.kor.str`（2）。

---

## 5. 结算界面图像（NPK）文字帧核对

### 5.1 方法与资源清单

- `docs/verify/t156/_npk_scan_result.py` 扫描 `ImagePacks2`/`ImagePacks4` 的 1,057 个 NPK、47,473 条目（2.0 秒），用 `web-client/tools/npk_reader.py` 的 `list_npk_entries`/`parse_img_v2`；命中 34 条 `result`/`rank` 等命名资源。
- 关键资源（`sprite_interface_newresult.NPK`）：
  - `sprite/interface/newresult/result.img`：1,272,126B，**200 帧**（v2，0x10/0x0F/0x0E，zlib）
  - `sprite/interface/newresult/result2.img`：325,807B，**32 帧**
  - `result2_rank_letter.img` 150,492B（9 帧，SSS..F 字母）、`result2_rank_effect.img` 74,394B（9 帧）、`result2_numset_big/small.img`、`result2_mainhud.img`、`reward.img`（930,942B / 142 帧）等
  - `sprite_interface_newstyle_windows_result_ver2.0.NPK`：`result_ver2.0.img` 168,945B / 29 帧、`rank_letter.img` 118,635B / 9 帧等
- `data/ui/newresult.sd`（425B）：只有结果窗口坐标（`rankx 305 ranky 283`、`partyx/partyy`、`memx/memy`、`avax/avay`、`crex/crey`、`evtx/evty`、`pcrx/pcry`、`matx/maty`、`totbgx/totbgy`、`expstrx/expstry`、`expnumx/expnumy`、`itemframew`、`snow event x/y`），**无文本**。
- `ui/blooddungeon/result.ui`（6,512B）：血战/死亡之塔结算控件布局（引用 `interface/BloodWar/BloodReward.img`、`interface/DeathTower_Reward.img`），**不是普通地下城结算**。

### 5.2 `result2.img`（32 帧）目视核对

- 全部 32 帧解码为 PNG（`docs/verify/t156/frames_result2/f00..f31.png`，附拼图 `_sheet_small.png`）。
- 文字内容（人工目视）：
  - `f01 评分`、`f05 评分`（黑）、`f06 成绩`、`f09 评分`、`f10 组队/师徒/装扮/宠物/黑钻/对应频道`、`f11 活动`、`f12 组队`、`f13 师徒`、`f14 装扮`、`f15 宠物`、`f16 黑钻`、`f17 对应频道`
  - `f18 SSS`、`f19 SS`、`f20 S`、`f21 A`、`f22 B`、`f23 C`、`f24 D`、`f25 E`、`f26 F`（等级字母，浅色）
  - `f02 连击杀伤率 / 最高连击数`（实际文字：**连击杀伤率**；见 `f02.png`）、`f03 通关时间`、`f07 经验值`、`f27 成绩 / 组队点数`、`f28 幽灵状态`、`f29 连击`、`f30 分`、`f31 秒`
  - `f00`（372×480 背景）、`f04`（227×227）、`f08`（420×420）等为图标/背景/装饰位图
- **无「额外杀伤」「Overkill」「额外伤害」文字帧**。

### 5.3 `result.img`（200 帧，140 个文字/数字小帧）目视核对

- 200 帧中高度 ≤40、宽度 ≥16 的文字/数字类小帧 140 个；解码成功 140/140（见 §5.4 偏移说明），拼图 `docs/verify/t156/frames_result/_sheet_text_0.png`（f013…f104 段）与 `_sheet_text_1.png`（f105…f199 段）。
- 文字内容（人工目视，摘录）：
  - 评分项标签：`f013 评分`、`f014 操作`、`f015 技巧`、`f016 被击数`、`f017 最新纪录!!`
  - 奖励/统计：`f087 经验值`、`f088 公会奖励`、`f089 组队奖励`、`f090 装扮奖励`、`f091 总计`、`f123 旋风时间x2`、`f141-f150 评分/装扮/组队/师徒/黑钻`、`f173-f176 经验值/活动/对应频道/活动`、`f181-f196 评分/评分/组队/组队/师徒/师徒/装扮/装扮/宠物/宠物/活动/活动/黑钻/黑钻/对应频道/对应频道`、`f197 远古精灵的秘药`、`f198 网吧伙伴`、`f199 成长之幸运光环`
  - 大量数字 0–9（白/绿/红/黄多套）、`+`、`/`、若干框线/条纹
- **无「额外杀伤」「Overkill」「额外伤害」文字帧**；有「**操作**」「**技巧**」两个评分标签（f014/f015）——正是 §2.2 的「操作分数 / 技巧分数」结算 UI；额外杀伤只能作为「技巧」的构成要素间接体现，不单独显示。
- 注意：`result.img` 与 `result2.img` 是两套结算窗口的位图；普通地下城当前用哪套取决于 EXE（未在本卡验证），两套都无 Overkill 文字。

### 5.4 工具小坑与产物

- `npk_reader.parse_img_v2` 对 `result.img` 后段 135 个文字帧的 `data_offset` 偏 6 字节（zlib 魔数 `78 9c` 位于 `data_offset-6`）；`decode_img_frame` 对前 5 帧（f013–f017）正常、对其余 135 帧报 `incorrect header check`。本卡在本地脚本里用 `data_offset-6` 校正（只读解包，不改共享工具），140/140 解码成功。fix 共享 `npk_reader` 不属于本卡范围，留待后续。
- 拼图/帧 PNG 在 `docs/verify/t156/frames_result2/`（32 帧 + `_sheet_small.png`）、`docs/verify/t156/frames_result/`（`_sheet_text_0.png`、`_sheet_text_1.png` 等）。审阅方式为人工目视（read_image），非自动 OCR；若需自动复核对拼图做 OCR 即可。
- NPK 索引中名字含 `overkill`/`technique`/`score` 的条目 0 个；`result` 22 条、`rank` 16 条、`finish` 65 条（多数是技能特效，已按 `finish` 仅保留界面类筛选）。

---

## 6. 与 Finish（`etc/finishsystem.etc`）及慢动作的关系

### 6.1 数据层：0 绑定

- `etc/finishsystem.etc`（53,406B / 504 行，t149/t150 已有完整结构）全文 `overkill`/`score`/`rank`/`technique`/`technic`/`점수`/`오버킬`/`테크닉` 出现 **0 次**；`overkill` 10 个命中文件里无任何 finishsystem 文件。
- 全库 `[overkill]` 4 文件（3 `.equ` + 1 `.rtf`）；`finishsystem.etc` 不在其中。
- 因此：**PVF 数据中不存在「overkill → 触发 Finish 系统 / 慢动作」的字段或引用**。

### 6.2 `finishsystem.etc` 的 setup 原文与解读（行 99–106）

```
 99 [finish system setup]
100     [possible member count]
101     2 3 4             // 피니시 시스템의 가동을 원하는 파티원 수
102     [/possible member count]
103     [finish effect select type]    `random`        // `random`, `condition`, `fix`
104     [fixing success effect index]  0       // `fix`로 고정시 실행해야 하는 성공 이펙트 인덱스
105     [fixing fail effect index]     0       // `fix`로 고정시 실행해야 하는 실패 이펙트 인덱스
106 [/finish system setup]
```

- 行 101 注释原文「**피니시 시스템의 가동을 원하는 파티원 수**」=「希望启动 Finish 系统的**队员（队伍成员）数**」；可取 2、3、4 → **单人（1 人）不在其中**。这与 t151 的「Finish 更可能是组队 2–4 人终结/演出」判断一致，本卡拿到注释原文的直接支持（但仍无运行证据证明 1 人绝不触发，属 [推断]/[未决]）。
- 行 103 `[finish effect select type] random`（注释可选 `` `random`, `condition`, `fix` ``）：随机选择演出效果；行 104/105 `fixing success/fail effect index 0`：`fix` 模式下固定选索引 0（成功效果 `00` / 失败效果 `fail`）。5 个成功效果（`[name] 00`、`01`、`02`、`03`、`04`）与 1 个失败效果（`fail`）；`condition` 可条件选择（条件块注释在效果 03 附近 `//[condition] … [dungeon] 100 …`，未启用）。
- 与 overkill 无连接字段（无 overkill 条件、无 overkill 选择、无 `[overkill]` 引用）。
- 结论：**`[finish system setup]` 的 random / 2–4 人配置说明 Finish 系统是组队（2/3/4 人）演出**，不是「单人击杀 Boss 慢动作」；触发时机/条件与 overkill 无关（触发入口仍未被静态定位，t151 结论）。

### 6.3 t149/t151 交叉

- t149（`docs/reverse/dungeon-clear-slowmotion.md`）：DNF.exe 无全局 timeScale；`etc/finishsystem.etc` 的 `effect_timer`/`object_timer` 时间流速（`Set 0` → `Speedup`）是唯一候选；`SlowDown` 无调用。本卡不重复，只补充：overkill 与该机制无数据绑定。
- t151（`docs/reverse/t151-finish-trigger.md`）：Finish 触发绑定无法静态定位；可能为组队 2–4 人演出；`DNF.exe` 无明文 `finishsystem`；`[die effect]` 是死亡特效（t150 已给 939/69 值）。本卡补充：`possible member count` 行 101 注释原文；overkill 与 finishsystem 0 绑定；`result.img` 结算窗口标签。
- **对用户线索的回应**：用户描述「通关击杀 Boss 瞬间慢动作 + 结算评分有额外伤害（Overkill），最后一击伤害超过总血量 30% 触发，常伴随强打击顿帧与通关慢动作感」。PVF 数据能证实的是：①「额外杀伤」= Overkill 且 30% 文本存在；② 它是技巧分三要素之一（影响评分）；③ 装备/AI 把它当触发条件。PVF 数据**不能证实**「通关击杀瞬间的慢动作由 Finish 系统/overkill 触发」——finishsystem 无 overkill 绑定且只对 2–4 人；全局慢动作在 DNF.exe 也无证据（t149/t151）；「强打击顿帧」在 DNF 有 hitstop 机制（t2/t139；web `hitstopTicks`），但与 overkill 的因果关系需 EXE/动态实证。

---

## 7. Web / 服务端对照（只读；`web-client/src` 行号为 2027-01-02 22:48 当时，队友并行改动中可能漂移）

| Web 位置 | 现状 | 与 PVF 的差距 |
|---|---|---|
| 全 `web-client/src/**/*.ts` | `overkill\|额外杀伤\|额外伤害\|超杀\|오버킬\|extra damage\|last hit\|final blow` **0 命中** | PVF 有「额外杀伤」文本、`[overkill]` 装备条件、技巧分三要素；web 完全无 overkill 概念 |
| `dungeonEngine.ts:941 resolveComboKillRatePct`、`:2041 getTechHitRatePct` | 连击杀伤率：PC 样本 `comboCount 0→0%、3→100%`；其余回退 `legacy = clamp(bonusTechHits*100/totalHitsDealt)`（注释自认 provisional） | PVF 技巧分三要素（背击/额外杀伤/破招）≠ 连击杀伤率旧公式；web 名称 `tech` 与 UI 标签「连击杀伤率」（`result2.img f02`）混用 |
| `dungeonEngine.ts:5476-5478 bonusTechHits++` | 条件 `isAerialHit \|\| isBackHit \|\| this.comboCount >= 2`（`isAerialHit = mob.z > 12` :5412；`isBackHit = (dir>0 && !mob.facingLeft) \|\| (dir<0 && mob.facingLeft)` :5413） | 含背击、凌空、连击≥2；**无额外杀伤、无破招**；且把连击计入技巧命中（PVF 中连击属于操作分且为 5 连击以上） |
| `dungeonEngine.ts:1979 onBossDiedRankReq`、`:1982-1984 rawScore`、`:1993 sendPlayResult` | 0:31 → `clearPhase='boss_dying'`，本地 `rawScore = max(2600, killCount*420 + maxCombo*185 + techRate*42 - hitTakenCount*140 + 3200)`，按 8000/6000/4500/3000 门槛给 rankCode 105/95/85/70/55，发 1:49 | PVF/服务端无此公式（`settlement.js` 只采信 body[0] 0..100）；公式内无 overkill 项、无「额外杀伤」判定；阈值 8000 等是 web 自定义（服务端门槛是 `[rank grade]` 99/97/…/61） |
| `dungeonEngine.ts:1174 clearPhase`、`:1111 hitstopTicks` | 手写状态机；`hitstopTicks` 命中顿帧（:2201/2202/5172/5357） | 非慢动作（t150）；overkill 的「强打击顿帧」若有也是 hitstop，不是时间缩放 |
| `a12Client.ts:764-767 sendPlayResult`、`:11 encodePlayResult`、`:1468 case 31`、`:1482 case 35` | 发 49 `body[0]=rawScore`（0..100）；0:31 → 调 `onBossDiedRankReq`；0:35 → 调 `onDungeonClearReward`；无 `case 34`（t3） | 服务端只采信 body[0]；无 overkill/额外伤害字段被发送（1:49 其余统计字节由 `encodePlayResult` 构造，本卡未逐字节核） |
| `src/main/resources/scripts-ch12/lib/settlement.js` | `buildA12PlayResult`（:94-119）`rawScore + timeBonus` → `[rank grade]`；`playResult`（:159）采信 `body[0]`（:167-172）；`0:34`（:242）/`0:35`（:250）；`overkill`/`technique`/`style` grep 0 | 服务端不知道 overkill；没有「额外伤害」评分字段；timeBonus 表当前全 0（§4.1） |
| `src/main/resources/scripts-ch12/lib/combat.js:148` | Boss 房清空（或无 Boss 全清）→ `BOSS_DIE_RANK_REQ` 0:31 | 触发源是清房，不是 overkill 判定（t3） |

**改造建议（仅建议，未实施）**：
1. Web 若要对齐 PC 的「额外杀伤」：先补 `额外杀伤` 判定（击杀时最后一击伤害 ≥ 目标 HP 30%；**是最大 HP 还是当前 HP 待 EXE 证据**）与「技巧」三要素（背击 / 额外杀伤 / 破招）的累计；现有 `bonusTechHits` 把连击≥2 计入、无破招/额外杀伤，需校正（与 t139 的 PC 样本 0/3 击兼容）。
2. 接入 `[overkill]` 装备条件 DSL 时，3 件装备（29385、29993、30009）可先用真实数据驱动：`[attack success] 1 [overkill] 1` → `[then]`（48094 火焰爆炸 10%；60110 翼龙召唤 Lv30/Lv50，100s，PvP 时长 75% 缩减）。
3. rawScore 公式/技巧率权重在 DNF.exe（t149/t151 未定位）；建议 t152 动态抓 `0:31`→`1:49` 的 body 字节与战斗事件（背击/破招/额外杀伤/连击）对照，确定公式后再替换 web 的本地硬编码（"`killCount*420 + …`"）。
4. 结算 UI 若要复刻，可用 `result.img`/`result2.img` 的现成文字帧（「评分」「操作」「技巧」「连击杀伤率」「最高连击数」「通关时间」「经验值」「成绩」「组队点数」等）；两套图都没有「额外杀伤」单独标签。

---

## 8. 与既有文档交叉核对

| 文档 | 是否含 overkill/额外杀伤/30%/技巧 | 结论 |
|---|---|---|
| `docs/reverse/dungeon-clear-slowmotion.md`（t149） | `overkill`、`额外杀伤`、`30%`、`테크닉`、`技巧` 均 **false** | 无冲突；t149 的慢动作候选结论在本卡得到「与 overkill 无绑定」的补充 |
| `docs/reverse/pvf-clear-slowmotion-inventory.md`（t150） | 同上均 **false** | t150 的关键字表未含 overkill/오버킬/额外杀伤；本卡补齐该关键词面 |
| `docs/reverse/t151-finish-trigger.md` | `overkill`/`额外杀伤`/`30%`/`테크닉`/`技巧` false；`possible member count` **true** | 无冲突；本卡补行 101 注释原文（「希望启动的队员数」）支持 t151 的组队 2–4 人判断 |
| `docs/reverse/audio-assets-inventory.md`（t133） | `overkill`/`额外杀伤` false | 无冲突；overkill 无音效相关（装备触发里的被动对象可能有音效，本卡未展开） |
| `docs/reverse/combat-skill-damage.md`（t2） | `[overkill]` **true**（:276 的 201 标签之一） | 本卡确认真实数据用法（3 `.equ` `[if]…[overkill] 1`）与 AI 文档说明；t2 未给覆盖数 |
| `docs/verify/t135/*` | 各文件 `overkill` 均 false | 无冲突 |

---

## 9. 确定度与未决事项

| 结论 | 确定度 | 依据 |
|---|---|---|
| A12 中文把 Overkill 译作「额外杀伤」；「额外伤害」「超杀」0 命中 | **高** | 全库 205,111 条目扫描 + `etc/etc.chn.str:264`（GBK）原文 |
| 30% 阈值文本出处 = `etc.kor.str`/`etc.chn.str` 第 264 行 `tutorialtip_contents_4`（及同行 `altip_contents_4`） | **高** | 原文逐字 + 行号 |
| Overkill 属「技巧分」三要素（背击/额外杀伤/破招）；操作分三要素为连续技/双重伤害/凌空追击 | **高** | `etc.kor.str`/`chn.str` 263–264、290–291 行原文 |
| 任务文本「额外杀伤成功时提升技巧」 | **高** | `quest/quest.chn.str`（18 次）/`quest.kor.str` 的 `condition_message_*` 原文 |
| `[overkill]` 是条件 DSL 标签，3 件装备 `.equ` 使用；AI 文档 3.34 说明它是「对方是否被 overkill 致死」的 `[think]` 条件 | **高** | 3 个 `.equ` 原文（行 38/39/42）+ RTF 解码原文；全库仅 4 文件 |
| 3 件装备与说明的对应（29385/29993/30009） | **高** | `equipment/equipment.lst` 映射 + `equipment.chn.str` name/basic/detail + `.equ` 的 `[if]/[then]` |
| `ranksysteminfo.etc`（含 rank grade、clear time average/reduction bonus、combo interval boundaries）无 overkill/technique/style | **高** | 312 行全文 + 关键字计数 0 |
| 服务端 rawScore = 客户端 1:49 `body[0]`（0..100）；`buildA12PlayResult` 只做 `rawScore + timeBonus` → `[rank grade]`；不消费 overkill | **高** | `settlement.js:94-119, 152-172, 242, 250` |
| 结算界面 `result.img`/`result2.img` 无 Overkill/额外杀伤文字帧；有「操作」「技巧」「连击杀伤率」「最高连击数」「评分」等标签 | **高** | 32 帧 + 140 文字帧逐帧解码目视（PNG 在 `docs/verify/t156/frames_result*/`）；人工核对非 OCR |
| Finish System 与 overkill 无数据绑定；`possible member count` 仅 2/3/4（注释「希望启动的队员数」） | **高（0 命中）** / 中（运行时条件） | `finishsystem.etc` 行 99–106 注释 + 关键字计数 0；t151 静态未定位触发 |
| **Overkill 是否、如何计入 rawScore**（公式/权重/是否仅经技巧分间接口径） | **中–低（PVF 无）** | PVF 无 rawScore 公式、无权重表；唯一链接是「技巧分三要素含额外杀伤」的提示文本；实际实现假设在 DNF.exe（未反汇编） |
| **30% 判定用最大 HP 还是当前 HP、是否含溢出伤害** | **未决** | 韩文「전체 HP」/ 中文「消耗敌方30%以上的HP」措辞不同；PVF 无算式 |
| Finish 触发时机 / 是否存在单人击杀慢动作 | **未决** | t151 静态不可得；本卡无新证据；PVF 只有组队 2–4 人 setup；需动态（t152）或 EXE 证据 |
| Web 缺 overkill、无破招、连击≥2 计入 bonusTechHits、rawScore 本地公式无 overkill 项 | **高** | 只读 `web-client/src` 行号（§7） |

**未决事项（需后续任务）**：
1. 反汇编 DNF.exe 中 overkill 判定 / rawScore 计算 / 技巧分换算（t149/t151 的 IDA 资产可复用）；确认 30% 是最大 HP 还是当前 HP、溢出伤害是否计入、与 hitstop 的关系。
2. t152 动态抓包：0:31→1:49 的 body 字节，与背击/破招/额外杀伤/连击事件对照；观察结算窗口是否有 2 套布局切换。
3. `npk_reader.parse_img_v2` 对 `result.img` 后段帧的 6 字节偏移问题（工具修复，非本卡范围）。
4. `altip_contents_4`（ALT 提示）在 UI 的显示时机 / 与 `tutorialtip_contents_4` 的关系。

---

## 10. 产物与复现

| 文件 | 说明 |
|---|---|
| `docs/reverse/overkill-finish-slowmo-pvf.md` | 本报告 |
| `docs/verify/t156/probe_t156.py` | 主探针（`py_compile OK`）：合并 `_kwscan_overkill.json` + `_npk_result_scan.json`，解析 `etc.kor/chn.str`、3 `.equ`、AI RTF、`ranksysteminfo.etc`、`finishsystem.etc` setup、`.atk [damage bonus]`、web/服务端行号、交叉核对；输出 JSON 85,245B（sha256 `3A9E9A8A2DDA2F89DC4F8E9AA626A4F6853428E161BFFDE4A77F51E94798EA0B`，连续两次一致） |
| `docs/verify/t156/_kwscan_overkill.py` / `_kwscan_overkill.json` | 全库关键字扫描（205,111 文件 / 141,532,819 字节 / 43.9 秒）：21 命中键、`overkillContexts`、`overkillByExt`、`bracketOverkill`（4 文件） |
| `docs/verify/t156/_npk_scan_result.py` / `_npk_result_scan.json` | NPK 索引扫描（1,057 个 / 47,473 条目 / 2.0 秒）：34 条 result/rank 资源及帧数/尺寸/像素格式 |
| `docs/verify/t156/frames_result2/` | `result2.img` 32 帧 PNG + `_sheet_small.png`（f02/f03/f27/f28/… 标签） |
| `docs/verify/t156/frames_result/` | `result.img` 文字小帧拼图 `_sheet_text_0.png`、`_sheet_text_1.png` |

复核命令（在仓库根）：
```powershell
$py = 'C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe'
& $py -m py_compile docs/verify/t156/probe_t156.py
& $py -X utf8 docs/verify/t156/_kwscan_overkill.py      # 205111 files / 141532819 bytes / 43.9s / 21 hitKeys
& $py -X utf8 docs/verify/t156/_npk_scan_result.py      # 1057 npk / 47473 entries / 34 hits
& $py -X utf8 docs/verify/t156/probe_t156.py --out docs/verify/t156/overkill-inventory.json
# 关键计数：extraScan 额外杀伤 3 文件 24 次；overkill 10 文件 12 次；[overkill] 4 文件（3 .equ + 1 rtf）；
# ranksysteminfo [rank grade]=[99,97,95,81,76,71,66,61] bonusActive=[(0,0),(10000,0),(20000,0),(30000,0)];
# finishsystem.etc overkillHits=0；web overkill grep 0；server overkill grep 0
```
