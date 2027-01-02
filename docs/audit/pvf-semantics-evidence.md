# PVF 字段/标记实证等级盘点与高风险误用清单（t56）

> 任务：t56（全面排查 A）。起因：t49 把 `.map [monster]` 行尾 `[fixed]` 当作「原地不追击」玩法语义，但全量 16,222 行中 16,219 行带 `[fixed]`（99.98%，常与 `[normal]` 共存），导致几乎全部怪物站桩；t55 已撤销。
> 目的：对 Web 客户端会解析/消费的全部 PVF 字段与标记建立「实证等级」权威清单，防止把未实证标记/字段/常量当作既定玩法行为，或在 provisional 名义下静默使用自造值。
> 范围：只读审计。**未改**产品源码/测试/dist/Java/脚本行为；**未改**已冻结 docs/reverse、docs/compare、docs/design、docs/test。新文件仅在 `docs/audit/`；统计脚本在 `%TEMP%/t56_audit/`（不入库，可复现）。

- 样本：`game-files/ch12/Script.pvf`（158,170,460 字节 / 205,111 条目 / version 86826，sha256 `eae8983d…d652`）+ `web-client/src`（只读）。
- 机读版：`docs/audit/pvf-semantics-evidence.json`（schema `pvf-semantics-evidence/1`，逐条含 PVF 统计/样例、Web 解析与消费点、证据等级、证据来源、风险与建议）。
- 生成时间：2027-01-01 14:46；作者：reverse-ai。
- **更新（t69，2027-01-01 16:38，reverse-ai）**：BF-R4-02 数据侧——新增 `.stk` 域 **9** 条条目（原 131 条**逐字段未改**，`oldEntriesUnchangedFieldByField=true`），同步 `summary`（140 条 / 等级 / 风险 / byDomain / highFrequency=8）、`scope.stkFiles=6710`、`highFrequency.stkFields`、`conclusions` 第 7 条；`.md` 同步更新 §0 计数、§2 域表、§3 新增 `.stk` 表、§4.1/§4.2、§7/§8。统计与生成脚本在 `%TEMP%/t69_audit/`（不入库）。
- **更新（t74，2027-01-01 20:30，reverse-ai）**：BF-R6-01/R6-04 数据侧 + t74 逆向——`provisionalFallbacks.entries` 追加 t73 的 5 个 `ext:monster.moveSpeed.*` 键（legacyPerTickDivisor / legacyPerTickMin / legacyPerTickMax / legacyEnvelope / zeroNoMove；provisional、非 PC 事实、待 t74 校准），76→81 条（verified 7 / provisional 20 / unverified 54；高 30 / 中 34 / 低 17）；`mob.move_speed` 条目同步 t73 后 web.parse/web.consume 行号与 recommendation（等级保持 unverified；t74 逆向反驳「直接 px/s」，真实换算仍待校准）。详见 `docs/reverse/monster-dungeon-ai.md` §5.2 与 `analysis/ida/t74_move_speed/`。
- **更新（t86，2027-01-01 22:35，reverse-ai，round-7 F3 数据侧）**：`provisionalFallbacks.entries` 81→**89**，追加 8 条 t80/t83/t84 的 engine const / policy / runtime 登记（provisional，非 PC 事实；默认不消费、仅显式 opt-in 才用未实证公式；待实证）：`ext:engine.lineA.hitRecoveryOutlierMaxMs`(20000)、`ext:engine.lineA.hitRecoveryDefaultPolicy`(pc-evidence)、`ext:engine.lineA.pushAsideSpeedPerUnit`(3.6)、`ext:engine.lineA.pushAsideDefaultPolicy`(reaction)、`ext:monster.attackSpeed.scalePolicy`(legacy)、`ext:t80.pushAside.reactionDefault` / `legacyGoTimes3_6` / `negativeUnresolved`（runtime fallbackUsed 非数值登记）。这些是 engine const/runtime 登记（非 combat.ts PROVISIONAL_FALLBACKS 键），主门禁 INFO-fallback-key-not-in-evidence 不覆盖；旧 140 条与旧 81 条回退条目逐字段未改，summary 140 不变。记录：`docs/verify/line-b/t86-engine-fallback-evidence.md`。
- **更新（t102，2027-01-02 05:30，web-engineer-1）**：`ext:monster.attackSpeed.scalePolicy` 口径翻转——**value `legacy` → `divide`**（PVF `.mob [attack speed]` 注释「1000=100%，调节该动画整体速度」的语义依据；EXE 消费点未定位 → 仍 provisional，不得写成 EXE 实证）。默认 divide：动作时长/windup ÷ attackSpeedScale（goblin 400 → total 520/0.4=1300ms、windup 240/0.4=600ms）；旧 Web 不缩放基线（legacy 220/520 + attackDelay×jitter）降为显式 opt-in `monster.attackSpeed.scalePolicy='legacy'`。同批：jitter 条目（`ext:monster.attack.delayJitterMin`/`Range`）说明追加「t102 默认 divide 不乘 jitter（默认 1.0）；仅 explicit legacy 才消费」；新增 `[cooltime]` 消费（`[cooltime][attackIndex]` 原值 ms、不乘 jitter、不除 scale）与 `[attack action]` `.act [BASE ANI]` 攻击时序（t101 接口）。summary 140 不变。记录：`docs/verify/t102-attack-speed.md`。

---

## 0. 结论速览（先看这里）

| 项 | 数量/结论 |
|---|---|
| 字段/标记条目 | **140** 条（verified 79 / provisional 30 / unverified 19 / unknown 12；t56 基线 131 条未改 + t69 新增 `.stk` 9 条） |
| 风险分布 | high 10 / medium 34 / low 96 |
| 高频（≥90% 行） | **8** 项（.map 行 5 项 + .stk 文件 3 项）`.map`：[fixed] 99.98%、[normal] 98.63%、列5=0 97.85%、列6=1 99.02%、列7=1 99.89%；`.stk`（分母 6,710 文件）：[usable job] 99.99%、[stackable type] 99.99%、[minimum level] 94.47% → 一律不得作限制性玩法语义（.stk 三项当前仅诊断/显示，不拦截） |
| 回退表 | PROVISIONAL_FALLBACKS 证据表 **89** 条（t56 基线 76 条 + t74 追加 t73 的 5 条 + t86 追加 t80/t83/t84 的 8 条；旧 76 条 0 条死条目）；verified 7 / provisional 28 / unverified 54（高 30、中 39、低 20）；t86 新增为 engine const / runtime 登记（provisional，非 PC 事实；默认不消费、仅 opt-in 才用；待实证） |
| profile | ch12.profile 33 个 leaf：**verified 7 / unverified 26**；ch12.lineA 整体 `status=provisional`（21 项：0 verified / 17 provisional / 4 unverified） |
| 已解析未消费（举例） | `.map [monster]` [fixed]（仅诊断告警）/ [ratio]/[normal]、列5；.map [type]/[greed]/[monster specific AI]；.dgn [start map]/[boss map]/[champion]；.mob [sight]/[vision]/[warlike]/[keep distance*]/[intelligence]/[cooltime]/[ai pattern]/[attack kind]；.atk 大多数辅助字段；.skl [shake screen]/[start cool time]/[maintain mp]/[auto cooltime apply]/[pre required skill] 等 |
| 被消费但未解析/口径缺失（举例） | 0:29 坐标选择不需解析（用 spawnIndex 索引 .map）；`.map [monster]` 列6/7/8 未解析；`.map [type]` 未解析（Boss 房由 0:28 的 bossX/bossY 决定）；`.dgn [greed]` 已解析门位但仅读每格首字母（第 2 字母语义未知）；`.ai` 内容完全未解析 |
| 最重要的结论 | **凡是「未实证/unknown」的标记、字段或数值，一律不得作为 A12 行为语义**；高频（≥90%）标记是模板常量，绝不能当限制性玩法语义（[fixed] 类事故的根因） |

### 0.1 高风险 Top 清单（按优先级）

| # | 级别 | 风险点 | 证据 | 结论/建议 |
|---|---|---|---|---|
| HR-1 | P0（历史事故，已修） | .map [monster] [fixed] 曾被当「原地不追击」玩法语义 | 全量 16,219/16,222 行带 [fixed]（99.98%），与 [normal] 共存 15,997 行；t3 §10 U7 早已标未实证。t49 误用 → t55 撤销；现仅诊断告警（dungeonEngine.ts:4655-4683） | unverified，禁止任何行为/移动限制语义；高频标记（≥90%）不得作为限制性玩法语义。需要门禁防复发。 |
| HR-2 | P1（仍存在） | 高频模板标记/列：[normal] 98.63%、列6(值1) 99.02%、列7(值1) 99.89% | .map [monster] 16,222 行全量统计：[normal] 16,000；列6=1 16,063；列7=1 16,204；列5=0 15,873（97.85%） | [normal] 仅解析不消费；列6/列7 未解析；任何把它们当「普通怪/参数」的行为语义都是 [fixed] 类错误。 |
| HR-3 | P1（仍存在） | Web 自造玩法公式在 provisional 名义下实际参与怪物血量/伤害/硬直/攻击距离 | monsterAi.ts:521-565（HP：hpBase=95+lv²×7.5+lv×38，×难度 1+0.35d × role 3.8/1.85，×HP MAX/100）；575-596（怪物伤害 12+4.5×lv ×难度）；monsterAi.ts:501-507（硬直 clamp(520-0.22×rec,220,560)）；reach 72/180；windup/total 220/520（无 .ani 时） | unverified 自造值，虽然有告警但仍决定可见玩法；不得在文档/测试中称为 PC 行为；PC 端由 .atk/.skl/.ani/0:29 驱动，公式未定位（t3 U4/U5/U6）。 |
| HR-4 | P1（仍存在） | 未实证的数据→行为映射（无 IDA/EXE 证据，仅 PVF 文本/注释推断） | [category] "range combat"→isRanged（mobParser.ts:292，155/1134 个 .mob）→reach 回退 72/180（monsterAi.ts:76,92-93）；[width] 第 2 值→depth→受击盒 halfH（mobParser.ts:181，monsterAi.ts:613/706）；[attack delay]→攻击冷却（monsterAi.ts:191/417）；[think term]/[destination change term]→AI 节拍（battleTiming.ts:473-483）；[hit info] 首值→reach 候选（monsterAi.ts:81-108）；0x0E/0x0F .ani 框→hurtbox/attack reach；[pathgate pos] 顺序；.dgn [greed] 字母→门位 bit | 只能标 provisional 并逐项告警；不得作为 A12 事实写进文档/验收；优先以动态采样校准（t1/t4 建议）。 |
| HR-5 | P1（仍存在） | .ai 状态机未接入：PC 怪物 AI 的核心（Event/DestinationSelect/Action/MoveMethod）完全未执行 | 3740 个 .ai、654 个 .mob 带 [ai pattern]；Web 只有 mobParser 解析 aiPattern 字符串，全仓无 .ai 内容读取/解释；sight/vision/warlike/keepDistance/intelligence/cooltime 仅透传到 MonsterProgression，未在 decideMonsterAction 中消费（monsterAi.ts:128-132,206-210） | 不能声称怪物 AI 与 PC 一致；现有行为是自身硬编码的追/攻节拍（provisional）。 |
| HR-6 | P2（仍存在） | .map/.dgn 服务端权威字段被 Web 忽略/不解析（正确，但必须文档化防误解） | .map [greed]（1966 文件，capableGateMask）、[type]（[boss] 210）、[monster specific AI] 1653、[dungeon start area] 293 均未解析未消费；.dgn [champion] 117、[map specification] 1101、[seal door]/[quest connection]/[special passive object item] 等未消费；.map [monster] 列5 仅解析不消费、列6/7/8 未解析 | 保持服务端权威；不要用这些本地字段重写 Boss/选图/精英判定（0:28/0:29 已下发）。 |
| HR-7 | P2（仍存在） | 回退表 89 条（t74 追加 5 条 t73 `ext:monster.moveSpeed.*` + t86 追加 8 条 t80/t83/t84 `ext:engine.lineA.*`/`ext:monster.attackSpeed.scalePolicy`/`ext:t80.pushAside.*` provisional 登记）：30 条 unverified 高/中风险自造值被显式回退路径消费；26 条 profile unverified + lineA 整体 provisional | PROVISIONAL_FALLBACKS 证据表=89 条（旧 76 条全部有引用；t74/t86 追加 13 条为登记型）；ch12.profile 33 个 leaf 中 26 unverified / 7 verified；ch12.lineA 顶层 status=provisional（hitStopRaw=60 uncertain、downTicks=42 provisional、jumpVzFallback=430 等） | 回退表是「显式占位」而非事实；测试/文档不得当 PC 规格；缺 profile 时按告警用，不得静默。 |
| HR-8 | P2（信息） | 任务清单中的 [half]/[immune-*]/[super champion] 在 A12 .map [monster] 行不存在；[ratio] 仅 3 行；[hit stop] 在 .atk 0 次 | 全量 .map backtick 标记扫描 half=0、immune*=0、[super champion]（[monster] 行）0；[ratio] 3 行；.atk [hit stop]/[hitstop]/[hit delay]/[hit time]/[hit recovery] 全 0（force hit stun time 1）；9 列怪物行 23 行全部是 [champion]（第 9 列=0） | 不得臆造语义/数值；换 PVF 后出现时重新实证。 |
| HR-9 | P1（t69 新增；t68 已加告警） | `.stk` 恢复语义在 provisional 名义下实际参与 HP/MP 恢复数值：`%` 当「上限百分比、立即全额」、忽略第 3 数 aux、target=party 按自身 | `[hp recovery]` 161 行/161 文件、`[mp recovery]` 150 行/150 文件（全量 6,710 个 .stk）；`%` 227/316；aux≠1000 83 行；party 3 行；`consumableEffect.ts:147-148` healHp/healMp = round(flat + max × permille/1000)；`CONSUMABLE_FALLBACK_RATE=0.35`（:72）为自造回退且未入 `PROVISIONAL_FALLBACKS` | provisional，不得写 verified；t68 已告警并登记 `ext:consumable.recovery.pctOfMax`/`auxIgnored`/`partyTargetAsSelf`；服务端 `consumable.js:76-89` 把第 3 数命名 `durationMs` 与「立即全额」冲突 → 需动态校准后再升级；0.35 回退须登记（t67/t68）。 |

### 0.2 高频标记表（≥90% 行出现 → 一律视为模板常量，不得作限制性玩法语义）

| 标记/列 | 行数 | 占比 | 结论 |
|---|---:|---:|---|
| `[fixed]` | 16219 | 99.98% | （**历史误用**，t55 已撤销为仅诊断） |
| `[normal]` | 16000 | 98.63% | （仅解析不消费） |
| `[boss]` | 199 | 1.23% | （服务端同口径 role） |
| `[champion]` | 23 | 0.14% | （服务端同口径 role） |
| `[ratio]` | 3 | 0.02% | （仅解析不消费） |
| `.map [monster]` 列5 = 0 | 15873 | 97.85% | 仅解析不消费（unknown，Web 命名 z 有误导） |
| `.map [monster]` 列6 = 1 | 16063 | 99.02% | 未解析未消费（unknown） |
| `.map [monster]` 列7 = 1 | 16204 | 99.89% | 未解析未消费（unknown） |

规则：≥90% 行出现的值/标记视为模板常量，不得作为限制性玩法语义。数据来源：`%TEMP%/t56_audit/monster_rows.json` 全量统计（16,222 行，2110 个 .map；组合 [fixed]+[normal] 15,997、[boss]+[fixed] 199、[champion]+[fixed] 23、[ratio]+[normal] 3）。

---

## 1. 实证等级定义（本清单统一口径）

| 等级 | 含义 | 判定标准 |
|---|---|---|
| ✅ verified | 已实证 | 有 IDA/反汇编/EXE 常量地址；或与服务端 Java/scripts-ch12 同口径；或 t1–t8 逆向文档明确实证；PVF 全量统计确认存在且语义与代码/服务端一致 |
| 🟡 provisional | 部分实证 | PVF 数据/注释存在，文档或服务端有间接支持，但**消费公式/映射未逐项实证**（典型：`[move speed]` px/s 注释但 EXE 缩放未定位；`[think term]` 数值存在但 .ai 状态机未接） |
| 🔴 unverified | 无 PC 实证 | 仅 Web 现状硬编码/自造公式/占位；或仅凭标签字面推断（典型：[fixed] 当作不移动、[hit info] 首数当攻击距离、HP/伤害公式） |
| ⚫ unknown | 未确认/不存在 | 字段/标记语义未确认，或 A12 PVF 中不存在（如 `[half]`/`[immune-*]`/`[super champion]` 行尾标记、`.atk [hit stop]`） |

消费判定列 `是否被当作玩法行为消费`：`true`=实际参与行为/数值决策；`false`=仅解析/透传/仅显示；`diagnostic-only`=仅诊断告警不参与行为。

---

## 2. 全量统计口径与复现

| 域 | 文件数 | 说明 |
|---|---:|---|
| `.map` | 2,110 | `[monster]` 数据行 **16,222**；列数 8 列 16,199 行 / 9 列 23 行；行尾标记组合见 0.2 |
| `.dgn` | 120 | `[maze info]` 194 次 / 118 文件；多迷宫 2..12 块（9 文件 2 块、4 文件 3 块、3 文件 5 块、1 文件 12 块等） |
| `.mob` | 1,134 | `[ai pattern]` 654、`[width]` 533（均两值，无单值）、无 `[depth]` 标签（0） |
| `.atk` | 3,570（怪物 1,593） | `[hit stop]/[hitstop]/[hit delay]/[hit time]/[hit recovery]` 全 0；`[force hit stun time]` 1 |
| `.skl` | 1,351 | `[shake screen]` 196（2 值：强度/时长 ms）；无 `[shake intensity]`/`[shake time]` |
| `.chr` | 9 | `[width]` 9 文件（两值），`[initial value]` 17 子键 |
| `.ai` | 3,740 | 全部非空；`[think]` 条件 top：void 8661、last result 1645、check use skill 612、target state 598、hp 539、my attack 287、target distance 234；内建函数 top：`is the skill in cooltime()` 3946、`is target in attack area()` 2827、`get random()` 771 |
| `.etc` | 137 | 关键：etcparameter 69 section、serverparameter 80 section、ranksysteminfo 5 section |
| `.ani` | 117,679 | t56 为 **400 个随机抽样**：p_0c(delay) 2360 次/合计 4,088,373ms；box_0f 67、box_0e 371；p_07 169、p_09 242、p_0a 146、p_08 90、p_0b 408、p_0d 66、p_17 29、p_18 6、p_01 1、p_1a 1 |
| `.stk` | 6,710（≤40KB 6,704） | 全部来自 `stackable/stackable.lst` 9,587 条 id→stk；`[hp recovery]` 161 行/161 文件、`[mp recovery]` 150/150、`[cool time]` 1,296/1,290 文件、`[cooltime group]` 508/503、`[usable period]` 154/154、`[usable job]` 6,709/6,709、`[stack limit]` 1,829/1,829、`[minimum level]` 6,339/6,339、`[stackable type]` 6,709/6,709；0 读取失败 / 0 抛错（t69 全量，脚本 `%TEMP%/t69_audit/stk_stats.py`） |

复现脚本（`%TEMP%/t56_audit/`，只读）：`pvf_monster_rows.py`（怪物行逐列/标记）、`pvf_tag_stats.py`（各域标签频次）、`extra_stats.py`（关键字段频次 + .ani 抽样）、`extra2.py`（category/9 列行/chr/dgn type）、`fallback_usage.py`+`fallback_refs.py`（76 条回退项引用扫描）、`gen_report.py`（合并生成 JSON）、`gen_md.py`（本 Markdown）；**t69 新增**：`%TEMP%/t69_audit/stk_stats.py`（真实 Script.pvf 全量 `.stk` 统计）→ `add_stk_evidence.py`（追加 9 条并校验旧 131 条不变）→ `update_md_t69.py`（本 Markdown 的锚点式增量更新）。

---

## 3. 逐域清单

### .map [monster] 数据行列 0..列 8（9 条）

| ID | 名称 | PVF 统计/样例 | Web 解析点 | Web 消费点 | 等级 | 行为消费 | 风险 | 建议 | 依据 |
|---|---|---|---|---|---|---|---|---|---|
| map.monster.col0 | 列0 mobId（怪物模板号） | 行=16222/16222；列=16222；top 1×446, 3×357, 51×310, 50×310 | web-client/src/data-pvf/mapParser.ts:48-49 | web-client/src/pvfCatalog.ts:1252-1262<br>web-client/src/dungeonEngine.ts:1044-1052 | verified | True | low | 保留 | Java DungeonCatalog.java:323-356 同列读取；t3 §6.2；docs/reverse/pvf-data-fields.md |
| map.monster.col1 | 列1 relativeLevel 标志（!=0→相对等级） | 行=16222/16222；值 1×14126, 0×2096 | web-client/src/data-pvf/mapParser.ts:50 | web-client/src/pvfCatalog.ts:1256-1258 | verified | True | low | 保留 | Java DungeonCatalog.java:343-345（p[1] relativeLevel）；t3 §6.2；scripts-ch12/lib/dungeon.js:559-620 |
| map.monster.col2 | 列2 levelParam（等级参数） | 行=16222/16222；值 0×13697, 1×375, 6×341, 50×179, 4×162 | web-client/src/data-pvf/mapParser.ts:51 | web-client/src/pvfCatalog.ts:1257-1258 | verified | True | low | 保留 | Java DungeonCatalog.java:343-346；t3 §6.2；scripts-ch12/lib/dungeon.js:559-620 |
| map.monster.col3 | 列3 x 坐标（px） | 行=16222/16222；值 425×42, 479×39, 482×35, 334×34, 675×33 | web-client/src/data-pvf/mapParser.ts:52 | web-client/src/dungeonEngine.ts:1057-1060 | verified | True | low | 保留 | Java DungeonCatalog.java:346（p[3] x）；t3 §6.2/§8.10；0:29 不含像素坐标 → 客户端按 spawnIndex 索引 .map 取 (x,y) |
| map.monster.col4 | 列4 y 坐标（px） | 行=16222/16222；值 300×132, 275×120, 304×119, 261×116, 232×114 | web-client/src/data-pvf/mapParser.ts:53 | web-client/src/dungeonEngine.ts:1057-1060 | verified | True | low | 保留 | Java DungeonCatalog.java:346（p[4] y）；t3 §6.2/§8.10 |
| map.monster.col5 | 列5（Web 命名 z；Java 不读） | 行=16222/16222；值 0×15873, 10000×299, 1000×19, 1×11, 11×8 | web-client/src/data-pvf/mapParser.ts:54<br>web-client/src/pvfCatalog.ts:1259-1260 | — | unknown | False | medium | 仅解析不消费；建议改名 col5 并在注释与类型标注 unknown；禁止赋予行为语义 | t3 §10 U7：第 5..7 列语义未确认；Java DungeonCatalog.java:343-356 只读前 5 列；真实统计：0(15,873)/10000(299)/1000(19)/1(11)/11(8)/22(8)/2(4) |
| map.monster.col6 | 列6（未命名，Web 未解析） | 行=16222/16222；Web 未解析；值 1×16063, 2×77, 10×48, 0×13, 5×10 | — | — | unknown | False | medium | 不解析、不消费；不得赋予行为语义 | t3 §10 U7；真实统计：1(16,063)/2(77)/10(48)/0(13)/5(10)/3(6)… |
| map.monster.col7 | 列7（未命名，Web 未解析） | 行=16222/16222；Web 未解析；值 1×16204, 2×10, 7×2, 8×1, 4×1 | — | — | unknown | False | medium | 不解析、不消费；不得赋予行为语义 | t3 §10 U7；真实统计：1(16,204)/2(10)/7(2)… |
| map.monster.col8 | 列8（仅 23 行，全部为 [champion] 行，值恒 0） | 行=23/16222；Web 未解析 | — | — | unknown | False | low | 不解析、不消费 | t56 实测：9 列行 23 行 = [champion] 行 23 行（nine_col_with_champion=23），第 9 列全为 0 |

### .map [monster] 行尾标记（含 A12 不存在的标记）（8 条）

| ID | 名称 | PVF 统计/样例 | Web 解析点 | Web 消费点 | 等级 | 行为消费 | 风险 | 建议 | 依据 |
|---|---|---|---|---|---|---|---|---|---|
| map.monster.flag.fixed | [fixed] | 行=16219/16222 (99.98%) | web-client/src/data-pvf/mapParser.ts:64<br>web-client/src/pvfCatalog.ts:1264<br>web-client/src/dungeonEngine.ts:1138 | web-client/src/dungeonEngine.ts:4655-4683（t55：仅诊断告警，不限制移动） | unverified | diagnostic-only | high | 保留解析；禁止任何移动/追击限制语义；维持 t55 诊断与单测门禁；若再加消费必须取得 EXE 实证 | t3 §10 U7（语义未实证）；t49 误当「原地不追击」→ t55 撤销（docs/impl/battle-feel.md / t55 任务）；真实统计 16,219/16,222=99.98%；[fixed]+[normal] 15,997；[boss] |
| map.monster.flag.normal | [normal] | 行=16000/16222 (98.63%) | web-client/src/data-pvf/mapParser.ts:66<br>web-client/src/pvfCatalog.ts:1266 | — | unknown | False | medium | 仅解析不消费；禁止作为「普通怪/不主动」等行为语义；建议降级为诊断字段 | t3 §10 U7；真实统计 16,000/16,222=98.63%；与 [fixed] 共存 15,997，与 [ratio] 共存 3 |
| map.monster.flag.boss | [boss] | 行=199/16222 (1.23%) | web-client/src/data-pvf/mapParser.ts:61,67<br>web-client/src/pvfCatalog.ts:1263-1268 | web-client/src/dungeonEngine.ts:1031-1032,1044-1050 | verified | True | low | 保留（role 判定与服务端一致） | Java DungeonCatalog.java:349-353（行内 [boss] → role 3）；t3 §6.4；scripts-ch12 0:29 role（3=Boss） |
| map.monster.flag.champion | [champion] | 行=23/16222 (0.14%) | web-client/src/data-pvf/mapParser.ts:63,67<br>web-client/src/pvfCatalog.ts:1267-1268 | web-client/src/dungeonEngine.ts:1031-1032 | verified | True | low | 保留（role 判定与服务端一致）；注意与 .dgn [champion] 概率晋升（服务端 applyDungeonChampions）区分 | Java DungeonCatalog.java:349-353（[champion] → role 1）；t3 §6.4；真实统计：23 行，全部 9 列、第 9 列=0，全部 [champion]+[fixed] |
| map.monster.flag.ratio | [ratio] | 行=3/16222 (0.02%) | web-client/src/data-pvf/mapParser.ts:65 | — | unknown | False | low | 仅解析不消费；禁止赋予「按比例」等自造语义 | t3 §10 U7；t56 实测仅 3 行：map/amon/h1821.map 与 map/mirkwooddeep/416.map×2，均与 [normal] 共存 |
| map.monster.flag.super_champion | [super champion]（A12 未出现） | 行=0/16222 | web-client/src/data-pvf/mapParser.ts:62,67 | — | unverified | False | low | 保留解析；标记「A12 数据未出现」；不得把 .mob 的 super champion drop 混淆 | t56 实测：A12 .map [monster] 行 0 次；Java DungeonCatalog.java:349-353 有分支但无数据；.mob [super champion drop item] 22 次是另一语义（掉落） |
| map.monster.flag.half | [half]（A12 未出现） | 行=0/16222 | — | — | unknown | False | low | 不存在（A12 PVF）；不解析、不消费 | t56 全量 .map backtick 标记扫描：half=0；Web 未解析 |
| map.monster.flag.immune | [immune-*]（A12 未出现） | 行=0/16222 | — | — | unknown | False | low | 不存在（A12 PVF）；不解析、不消费 | t56 全量 .map backtick 标记扫描：immune*=0；Web 未解析 |

### .map 顶层字段（16 条）

| ID | 名称 | PVF 统计/样例 | Web 解析点 | Web 消费点 | 等级 | 行为消费 | 风险 | 建议 | 依据 |
|---|---|---|---|---|---|---|---|---|---|
| map.type | [type] | n=2110 files=2110 | — | — | unknown | False | low | Web 未解析未消费（dungeon map 的 [type] 不在 buildTownMap 白名单）；Boss 房由服务端 0:28 的 bossX/bossY 决定；不要据此判 Boss | t56 PVF 全量统计（%TEMP%/t56_audit/tag_stats.json）；t3 §6.2/§3.4；Web 解析/消费点见 web.parse/web.consume |
| map.greed | [greed]（地图可承载门集合 capableGateMask） | files=1966 | — | — | unverified | False | low | Web 未解析未消费（服务端 DungeonCatalog.parseMap 作 capableGateMask 选图）；不要与 .dgn [greed] 门位网格混淆 | t56 PVF 全量统计（%TEMP%/t56_audit/tag_stats.json）；t3 §6.2/§3.4；Web 解析/消费点见 web.parse/web.consume |
| map.pathgate_pos | [pathgate pos] | n=2054 files=2054；样例 `` | web-client/src/pvfCatalog.ts:1240-1243 | web-client/src/dungeonEngine.ts:886,4859 | provisional | True | medium | 保留；顺序「左/右/上/下」来自 Web 注释/t3 §6.2，无 IDA 逐项实证 → 注释与单测标 provisional | t56 PVF 全量统计（%TEMP%/t56_audit/tag_stats.json）；t3 §6.2/§3.4；Web 解析/消费点见 web.parse/web.consume |
| map.monster_specific_ai | [monster specific AI] | n=1653 files=1653；样例 `` | — | — | unknown | False | medium | Web 未解析未消费（.ai 状态机未接入）；不得声称已按地图覆盖 AI 难度 | t56 PVF 全量统计（%TEMP%/t56_audit/tag_stats.json）；t3 §6.2/§3.4；Web 解析/消费点见 web.parse/web.consume |
| map.dungeon | [dungeon]（地图归属副本） | n=1896 files=1896；样例 `` | — | — | verified | False | low | Web 未消费（服务端选图用）；worldmap 的 [dungeon] 是另一文件语义 | t56 PVF 全量统计（%TEMP%/t56_audit/tag_stats.json）；t3 §6.2/§3.4；Web 解析/消费点见 web.parse/web.consume |
| map.start_area | [dungeon start area] | n=293 files=293；样例 `201 294 177 91` | — | — | verified | False | low | Web 未解析未消费（服务端选起点图 mapHasStartArea 使用） | t56 PVF 全量统计（%TEMP%/t56_audit/tag_stats.json）；t3 §6.2/§3.4；Web 解析/消费点见 web.parse/web.consume |
| map.special_passive_object | [special passive object] | n=1170 files=1170；样例 `` | web-client/src/pvfCatalog.ts:1232,1403 | web-client/src/dungeonEngine.ts:907 | verified | True | low | 保留（与 scripts-ch12 drops.js mapSpecialObjects / ROOM-02 binding 同口径） | t56 PVF 全量统计（%TEMP%/t56_audit/tag_stats.json）；t3 §6.2/§3.4；Web 解析/消费点见 web.parse/web.consume |
| map.ai_character | [ai character] | n=131 files=131；样例 `` | — | — | verified | False | low | Web 未解析未消费（服务端 0:29 生成 APC）；不得把 APC 当怪物 AI | t56 PVF 全量统计（%TEMP%/t56_audit/tag_stats.json）；t3 §6.2/§3.4；Web 解析/消费点见 web.parse/web.consume |
| map.npc | [NPC] | n=325 files=323；样例 `` | web-client/src/pvfCatalog.ts:1271 | web-client/src/pvfCatalog.ts（town npc 显示） | verified | True | low | 保留（非副本行为） | t56 PVF 全量统计（%TEMP%/t56_audit/tag_stats.json）；t3 §6.2/§3.4；Web 解析/消费点见 web.parse/web.consume |
| map.passive_object | [passive object] | n=1866 files=1866；样例 `` | web-client/src/pvfCatalog.ts:1227 | web-client/src/pvfCatalog.ts | verified | True | low | 保留（场景对象/可破坏物点位） | t56 PVF 全量统计（%TEMP%/t56_audit/tag_stats.json）；t3 §6.2/§3.4；Web 解析/消费点见 web.parse/web.consume |
| map.map_name | [map name] | n=2110 files=2110；样例 `<6::map_name_455>` | web-client/src/pvfCatalog.ts | web-client/src/main.ts:1795 | verified | True | low | 保留（显示） | t56 PVF 全量统计（%TEMP%/t56_audit/tag_stats.json）；t3 §6.2/§3.4；Web 解析/消费点见 web.parse/web.consume |
| map.sound | [sound] | n=2042 files=2042；样例 `` | web-client/src/pvfCatalog.ts:1304 | web-client/src/dungeonEngine（BGM） | verified | True | low | 保留（BGM） | t56 PVF 全量统计（%TEMP%/t56_audit/tag_stats.json）；t3 §6.2/§3.4；Web 解析/消费点见 web.parse/web.consume |
| map.animation | [animation]/[background animation]/[tile]/[extended tile] | n=1891 files=1891；样例 `` | web-client/src/pvfCatalog.ts:1197-1226 | web-client/src/dungeonEngine（渲染） | verified | True | low | 保留（渲染） | t56 PVF 全量统计（%TEMP%/t56_audit/tag_stats.json）；t3 §6.2/§3.4；Web 解析/消费点见 web.parse/web.consume |
| map.event_monster_position | [event monster position] | n=1415 files=1415；样例 `` | — | — | verified | False | low | Web 未消费（事件怪位置） | t56 PVF 全量统计（%TEMP%/t56_audit/tag_stats.json）；t3 §6.2/§3.4；Web 解析/消费点见 web.parse/web.consume |
| map.monster_condition | [monster condition] | n=27 files=27；样例 `` | — | — | unknown | False | low | Web 未解析未消费 | t56 PVF 全量统计（%TEMP%/t56_audit/tag_stats.json）；t3 §6.2/§3.4；Web 解析/消费点见 web.parse/web.consume |
| map.player_number | [player number] | n=2110 files=2110；样例 `2 8` | — | — | verified | False | low | Web 未消费 | t56 PVF 全量统计（%TEMP%/t56_audit/tag_stats.json）；t3 §6.2/§3.4；Web 解析/消费点见 web.parse/web.consume |

### .dgn 字段（16 条）

| ID | 名称 | PVF 统计/样例 | Web 解析点 | Web 消费点 | 等级 | 行为消费 | 风险 | 建议 | 依据 |
|---|---|---|---|---|---|---|---|---|---|
| dgn.maze_info | [maze info] | n=194 files=118；样例 `` | — | — | verified | False | low | Web 不按 maze 分块解析（只取全局 [size]/[greed]/[start map]/[boss map]/[pathgate object]）；服务端按 [maze info] 选迷宫 | t56 PVF 全量统计（tag_stats.json）；t3 §6.2/§6.4；Java DungeonCatalog / scripts-ch12 dungeon.js 同源 |
| dgn.size | [size] | n=194 files=118；样例 `1 1` | web-client/src/pvfCatalog.ts:2862-2864 | web-client/src/pvfCatalog.ts:2875-2885（doorGrid） | verified | True | low | 保留 | t56 PVF 全量统计（tag_stats.json）；t3 §6.2/§6.4；Java DungeonCatalog / scripts-ch12 dungeon.js 同源 |
| dgn.greed | [greed]（每格 2 字母门位矩阵） | n=194 files=118 | web-client/src/pvfCatalog.ts:2865-2885 | web-client/src/dungeonEngine.ts:4830-4831,5722,5742 | provisional | True | medium | 保留；门位 bit 序（bit0 右/bit1 上/bit2 左/bit3 下）与服务端 Java/scripts 同口径，但 PC EXE 未逐位实证；每格第 2 个字母语义未确认（Web 只读每格首字母） | t56 PVF 全量统计（tag_stats.json）；t3 §6.2/§6.4；Java DungeonCatalog / scripts-ch12 dungeon.js 同源 |
| dgn.start_map | [start map] | n=194 files=118；样例 `` | web-client/src/pvfCatalog.ts:2852-2856 | — | verified | False | low | 解析但 Web 未消费（startRooms 无消费者；起点由服务端 0:28/0:29 下发）；可保留解析 | t56 PVF 全量统计（tag_stats.json）；t3 §6.2/§6.4；Java DungeonCatalog / scripts-ch12 dungeon.js 同源 |
| dgn.boss_map | [boss map] | n=194 files=118；样例 `` | web-client/src/pvfCatalog.ts:2857-2861 | — | verified | False | low | 解析但 Web 未消费（bossRooms 无消费者；bossX/Y 由服务端 0:28 下发） | t56 PVF 全量统计（tag_stats.json）；t3 §6.2/§6.4；Java DungeonCatalog / scripts-ch12 dungeon.js 同源 |
| dgn.basis_level | [basis level] | n=120 files=120；样例 `60` | web-client/src/pvfCatalog.ts:2814-2815 | web-client/src/dungeonEngine.ts:5095-5096 | verified | True | low | 保留（显示等级范围） | t56 PVF 全量统计（tag_stats.json）；t3 §6.2/§6.4；Java DungeonCatalog / scripts-ch12 dungeon.js 同源 |
| dgn.min_level | [minimum required level] | n=120 files=120；样例 `1` | web-client/src/pvfCatalog.ts:2812-2813 | web-client/src/dungeonEngine.ts:5095-5096<br>web-client/src/main.ts（副本选择界面 minLevel） | verified | True | low | 保留（UI 显示；准入以服务端校验为准） | t56 PVF 全量统计（tag_stats.json）；t3 §6.2/§6.4；Java DungeonCatalog / scripts-ch12 dungeon.js 同源 |
| dgn.exp_point | [experience increasing point] | n=113 files=113 | — | — | verified | False | low | Web 未消费（服务端结算经验时读） | t56 PVF 全量统计（tag_stats.json）；t3 §6.2/§6.4；Java DungeonCatalog / scripts-ch12 dungeon.js 同源 |
| dgn.champion | [champion]（概率晋升配置） | n=117 files=117 | — | — | verified | False | low | Web 未解析未消费（服务端 applyDungeonChampions 使用；客户端只以 0:29 role 为准）；不得与 .map [champion] 行尾标记混淆 | t56 PVF 全量统计（tag_stats.json）；t3 §6.2/§6.4；Java DungeonCatalog / scripts-ch12 dungeon.js 同源 |
| dgn.pathgate_object | [pathgate object] | n=118 files=118；样例 `` | web-client/src/pvfCatalog.ts:2844-2850 | web-client/src/dungeonEngine.ts:4856（门对象渲染） | verified | True | low | 保留（10 项顺序：左普通/左Boss/左墙/右…；来自 t3 §6.2 与 pvfCatalog 注释） | t56 PVF 全量统计（tag_stats.json）；t3 §6.2/§6.4；Java DungeonCatalog / scripts-ch12 dungeon.js 同源 |
| dgn.map_spec | [map specification]/[boss map specification] | n=1101 files=77 | — | — | verified | False | low | Web 未解析未消费（服务端选图用） | t56 PVF 全量统计（tag_stats.json）；t3 §6.2/§6.4；Java DungeonCatalog / scripts-ch12 dungeon.js 同源 |
| dgn.seal_door | [seal door map index]/[seal door pos]/[seal door appear rate] | n=103 files=57 | — | — | verified | False | low | Web 未消费（服务端深渊封印房用） | t56 PVF 全量统计（tag_stats.json）；t3 §6.2/§6.4；Java DungeonCatalog / scripts-ch12 dungeon.js 同源 |
| dgn.quest_connection | [quest connection]/[appear map] | n=73 files=23 | — | — | verified | False | low | Web 未消费（服务端任务迷宫用） | t56 PVF 全量统计（tag_stats.json）；t3 §6.2/§6.4；Java DungeonCatalog / scripts-ch12 dungeon.js 同源 |
| dgn.special_po_item | [special passive object item] | n=69 files=65 | — | — | verified | False | low | Web 未消费（服务端可破坏物掉落池用） | t56 PVF 全量统计（tag_stats.json）；t3 §6.2/§6.4；Java DungeonCatalog / scripts-ch12 dungeon.js 同源 |
| dgn.hell | [hell dungeon]/[escape hell] | n=65 files=58 | — | — | verified | False | low | Web 未消费（服务端深渊模式用） | t56 PVF 全量统计（tag_stats.json）；t3 §6.2/§6.4；Java DungeonCatalog / scripts-ch12 dungeon.js 同源 |
| dgn.dungeon_type | [dungeon type]/[blood dungeon]/[ancient dungeon]/[event dungeon] | n=3 files=3 | — | — | verified | False | low | Web 未消费（服务端塔/祭坛/活动副本分支用） | t56 PVF 全量统计（tag_stats.json）；t3 §6.2/§6.4；Java DungeonCatalog / scripts-ch12 dungeon.js 同源 |

### .mob 字段（29 条）

| ID | 名称 | PVF 统计/样例 | Web 解析点 | Web 消费点 | 等级 | 行为消费 | 风险 | 建议 | 依据 |
|---|---|---|---|---|---|---|---|---|---|
| mob.width | [width] 第 1 值（碰撞宽→halfW） | n=0 files=0 | web-client/src/data-pvf/mobParser.ts:177-182<br>web-client/src/pvfCatalog.ts:2963 | web-client/src/data-pvf/monsterAi.ts:660-690（halfW）<br>web-client/src/dungeonEngine.ts:4224 | provisional | True | medium | 保留；halfW=max(22, round(width/2)) 的下限 22 为 web 现状（已登记 ext:mob.hurt.minHalfWidth），不是 PC 事实 | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.depth | [width] 第 2 值 → depth → 受击盒 halfH | n=0 files=0 | web-client/src/data-pvf/mobParser.ts:181<br>web-client/src/pvfCatalog.ts:2964-2965 | web-client/src/data-pvf/monsterAi.ts:613-624,706-710 | provisional | True | medium | 保留（已登记 ext:mob.hurt.depthAdopted 告警）；PC 是否用 depth 作受击纵深未实证；不得把 PVF 说成有 [depth] 标签 | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.floating_height | [floating height] | n=0 files=0 | web-client/src/data-pvf/mobParser.ts | web-client/src/dungeonEngine.ts:5503（渲染偏移）<br>web-client/src/data-pvf/monsterAi.ts:615（仅回传不参与 hurtbox） | verified | True | low | 保留（渲染偏移；0..180） | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.weight | [weight]（10g 单位） | n=0 files=0 | web-client/src/data-pvf/mobParser.ts | web-client/src/dungeonEngine.ts:1094,4821（仅作为 mobCaps 传递；monsterAi 当前无 weight 公式消费） | verified | False | medium | 目前解析但未参与数值计算（weightScale 已不在当前引擎）；若以后接回击退必须按 PC 实证而非自造公式 | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.hit_recovery | [hit recovery] | n=0 files=0 | web-client/src/data-pvf/mobParser.ts | web-client/src/data-pvf/monsterAi.ts:501-507 | unverified | True | high | 仅可作 provisional 回退；PC 怪物受击硬直/击退公式未定位（t3 U6）；建议不得当作 A12 事实，尽快以动态采样校准 | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.move_speed | [move speed]（注释 px/s） | n=0 files=0 | web-client/src/data-pvf/mobParser.ts:199-203<br>web-client/src/pvfCatalog.ts:3032,3044,3091 | web-client/src/data-pvf/monsterAi.ts:190-257,660<br>web-client/src/dungeonEngine.ts:4941-4946 | unverified | True | high | t73：默认走旧 Web 显式包络 clamp(moveSpeed/260,0.85,2.1) px/tick × tickHz（goblin 300→69.2 px/s；foreman 800→126 px/s 封顶；非 PC 事实）；toPxPerSec 仅 verified/provisional 显式覆盖（A12 仍 unverified → 不覆盖）；moveSpeed<=0→0。t74：sub_AD6650 写 CCharacterData +0x62C/+0x634；CNAIMonster 复用 setMoveSpeed/setMoveDir（attr/1000）→ 反驳直接 px/s；真实换算仍未定位；等级保持 unverified，不把 69.23/126 当 PC 数值 | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；t73 回退（combat.ts:176-180；monsterAi.ts:190-257,660）；t74 IDA（docs/reverse/monster-dungeon-ai.md §5.2；analysis/ida/t74_move_speed/） |
| mob.attack_speed | [attack speed]（1000=100%） | n=0 files=0 | web-client/src/data-pvf/mobParser.ts | web-client/src/data-pvf/monsterAi.ts:134,163-172 | verified | True | low | 保留（permilleBase=1000 verified）；但「时长÷scale」的应用方式为 provisional（profile/告警已注明） | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.cast_speed | [cast speed] | n=0 files=0 | web-client/src/data-pvf/mobParser.ts | — | verified | False | low | 已解析但怪物 AI 未消费（castSpeed 字段仅透传） | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.attack_delay | [attack delay] | n=0 files=0 | web-client/src/data-pvf/mobParser.ts:215-219 | web-client/src/data-pvf/monsterAi.ts:191,415-417 | unverified | True | high | 仅作 provisional 攻击冷却基数（×jitter 0.75+0.35rand 自造）；PC 的 [attack delay] 语义/消费未实证（t3 U2/U4） | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.sight | [sight] | n=0 files=0 | web-client/src/data-pvf/mobParser.ts:220-223 | web-client/src/data-pvf/monsterAi.ts:207（仅透传到 MonsterProgression；decide 未使用） | provisional | False | medium | 仅解析/透传，未用于索敌决策；禁止声称已实现视野/索敌半径 | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.vision | [vision] | n=0 files=0 | web-client/src/data-pvf/mobParser.ts:225-228 | web-client/src/data-pvf/monsterAi.ts:208（仅透传） | provisional | False | medium | 仅解析/透传，未用于索敌决策 | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.warlike | [warlike] | n=0 files=0 | web-client/src/data-pvf/mobParser.ts:230-233 | web-client/src/data-pvf/monsterAi.ts:209（仅透传） | provisional | False | medium | 仅解析/透传；PC 好战度概率公式未定位（t3 U3）→ 禁止赋予自造概率语义 | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.think_term | [think term] | n=0 files=0 | web-client/src/data-pvf/mobParser.ts | web-client/src/data-pvf/monsterAi.ts:192,368<br>web-client/src/data/battleTiming.ts:473-483<br>web-client/src/dungeonEngine.ts:4647 | provisional | True | medium | 作为 AI 节拍仅 provisional（PC 的 .ai 状态机未接）；缺失回退 500 已登记 | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.destination_change_term | [destination change term] | n=0 files=0 | web-client/src/data-pvf/mobParser.ts | web-client/src/data-pvf/monsterAi.ts:193,369<br>web-client/src/data/battleTiming.ts:477-483 | provisional | True | medium | 作为目的地重选节拍仅 provisional；PC 的 DestinationSelect .ai 未接 | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.keep_distance | [keep distance with target] | n=0 files=0 | web-client/src/data-pvf/mobParser.ts | web-client/src/data-pvf/monsterAi.ts:210（仅透传） | provisional | False | medium | 仅解析/透传；未参与决策 | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.keep_range_distance | [keep range distance with target] | n=0 files=0 | web-client/src/data-pvf/mobParser.ts | — | unverified | False | low | 解析但未消费 | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.intelligence | [intelligence] | n=0 files=0 | web-client/src/data-pvf/mobParser.ts | — | provisional | False | medium | 仅解析未消费（PVF 注释：攻击概率/移动概率/计算周期）；PC 概率公式未定位 | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.level | [level] min/max | n=0 files=0 | web-client/src/data-pvf/mobParser.ts | — | verified | False | low | 解析未消费（客户端用 0:29 下发的 level）；服务端用于等级区间判定 | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.cooltime | [cooltime] | n=0 files=0 | web-client/src/data-pvf/mobParser.ts:304 | — | provisional | False | low | 解析但 decideMonsterAction 未消费（cooltimeMs 仅透传进 MonsterProgression）；PC 是否按段冷却未实证 | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.attack_info | [attack info] | n=0 files=0 | web-client/src/data-pvf/mobParser.ts:310<br>web-client/src/pvfCatalog.ts:3032 | web-client/src/dungeonEngine.ts:1018-1022,4801-4803<br>web-client/src/data-pvf/monsterAi.ts:81-108（[hit info] 首数仅作 reach 候选） | verified | True | medium | 保留（.atk 加载入口）；但 [hit info] 数值语义未确认（t3 U5）→ 仅作 provisional reach 候选并告警 | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.attack_motion | [attack motion] | n=0 files=0 | web-client/src/data-pvf/mobParser.ts:310<br>web-client/src/pvfCatalog.ts:2982,3033 | web-client/src/dungeonEngine.ts:4766-4777（monsterAttackAniTiming） | provisional | True | medium | 保留（t55 C 已用 .ani 时序替代固定 220/520）；时序语义为 provisional（0x0F 框为首命中帧为推断） | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.ai_pattern | [ai pattern]（4 个 .ai × 5 难度） | n=0 files=0 | web-client/src/data-pvf/mobParser.ts:104-115,319 | — | unverified | False | high | 仅解析未消费；.ai 状态机未接入 → 不得声称怪物 AI 与 PC 一致；接入前需动态校准 .ai 解释器（t3 U1/U2） | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.ability_category | [ability category]（[HP MAX] * N → hpMaxMultiplier） | n=0 files=0 | web-client/src/data-pvf/mobParser.ts:321-333<br>web-client/src/pvfCatalog.ts:3035 | web-client/src/data-pvf/monsterAi.ts:547-552（相对 100 的百分比缩放） | provisional | True | high | HP MAX 的「相对 100 的百分比」是 web 占位语义（ext:monster.damage.hpMaxMultiplierBase=100）——严禁当作 A12 事实；PC 怪物血量公式未定位 | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.category | [category]（含 range combat） | n=0 files=0 | web-client/src/data-pvf/mobParser.ts:117-126,292 | web-client/src/data-pvf/monsterAi.ts:76,92-93,323 | provisional | True | medium | 保留；用 category 文本 "range combat" 推断 isRanged 进而选 reach 回退是 web 自造语义，无 IDA/EXE 实证 → 应在报告与告警中显式标 provisional | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.face_image | [face image] | n=0 files=0 | web-client/src/data-pvf/mobParser.ts | web-client/src/pvfCatalog.ts:2974-2978 | verified | True | low | 保留（UI） | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.motions | waiting/move/damage/down/overturn motion 路径 | n=0 files=0 | web-client/src/data-pvf/mobParser.ts | web-client/src/pvfCatalog.ts:2980-3006 | verified | True | low | 保留（动画资源） | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.attack_kind | [attack kind] | n=0 files=0 | web-client/src/data-pvf/mobParser.ts（KNOWN_KEYS 列入） | — | unverified | False | low | 未解析输出、未消费（PVF 466 次） | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.targeting | [targeting nearest]/[targeting bonus]/[targeting time term] | n=0 files=0 | — | — | unverified | False | low | Web 未解析未消费（targeting nearest 269、targeting bonus 133、targeting time term 123） | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |
| mob.drops | [item]/[common champion drop item]/[independent drop]/[death tower item] | n=0 files=0 | — | — | verified | False | low | 掉落由服务端 scripts-ch12 drops.js 消费；客户端不消费、不决定掉落 | t56 PVF 全量统计（tag_stats.json）；t3 §3.1/§4；Web 解析/消费点见 web.parse/web.consume |

### .atk 字段（16 条）

| ID | 名称 | PVF 统计/样例 | Web 解析点 | Web 消费点 | 等级 | 行为消费 | 风险 | 建议 | 依据 |
|---|---|---|---|---|---|---|---|---|---|
| atk.damage_reaction | [damage reaction] | n=0 files=0 | web-client/src/data-pvf/atkParser.ts:91-99 | web-client/src/dungeonEngine.ts:2179-2180<br>web-client/src/data/battleTiming.ts:318-347 | verified | True | low | 保留（四值 none/damage/down/damage except human，t2 §2.2） | t56 PVF 全量统计（tag_stats.json）；t2 §2.2/§2.4；Web 解析/消费点见 web.parse/web.consume |
| atk.push_aside | [push aside] | n=0 files=0 | web-client/src/data-pvf/atkParser.ts | web-client/src/dungeonEngine.ts:2145,2170 | provisional | True | medium | 保留为击退力；PC 的击退合成公式未定位（t1 §5）→ 组合语义 provisional | t56 PVF 全量统计（tag_stats.json）；t2 §2.2/§2.4；Web 解析/消费点见 web.parse/web.consume |
| atk.lift_up | [lift up] | n=0 files=0 | web-client/src/data-pvf/atkParser.ts | web-client/src/dungeonEngine.ts:2148,2168<br>web-client/src/data/battleTiming.ts | provisional | True | medium | 保留为浮空初速；×lineA.liftUpVz.scale(=1.0) 的 vz 真实换算未实证（t1/t4） | t56 PVF 全量统计（tag_stats.json）；t2 §2.2/§2.4；Web 解析/消费点见 web.parse/web.consume |
| atk.damage_bonus | [damage bonus] | n=0 files=0 | web-client/src/data-pvf/atkParser.ts:276 | web-client/src/dungeonEngine.ts:1940,2119,2164 | provisional | True | medium | 保留；百分比增量的合成公式未定位（t2 §2.4 确定度中） | t56 PVF 全量统计（tag_stats.json）；t2 §2.2/§2.4；Web 解析/消费点见 web.parse/web.consume |
| atk.hit_info | [hit info]（kind/blood/两数值） | n=0 files=0 | web-client/src/data-pvf/atkParser.ts:136-146 | web-client/src/data-pvf/monsterAi.ts:81-108（首数值仅作为 reach 候选，atk.hitInfo.unconfirmed 告警） | unverified | True | medium | 仅可作 provisional 观测候选并告警；两数值含义未确认（t3 U5）——不得当作攻击距离/倍率事实 | t56 PVF 全量统计（tag_stats.json）；t2 §2.2/§2.4；Web 解析/消费点见 web.parse/web.consume |
| atk.hit_wav | [hit wav] | n=0 files=0 | web-client/src/data-pvf/atkParser.ts | web-client/src/pvfCatalog（PvfAtkDef 携带）<br>web-client/src/dungeonEngine.ts:4096（音效播放） | verified | True | low | 保留（纯表现） | t56 PVF 全量统计（tag_stats.json）；t2 §2.2/§2.4；Web 解析/消费点见 web.parse/web.consume |
| atk.attack_type | [attack type] | n=0 files=0 | web-client/src/data-pvf/atkParser.ts:101-122 | — | verified | False | low | 解析未消费（伤害合成未用 physic/magic/ignore defense） | t56 PVF 全量统计（tag_stats.json）；t2 §2.2/§2.4；Web 解析/消费点见 web.parse/web.consume |
| atk.elemental_property | [elemental property] | n=0 files=0 | web-client/src/data-pvf/atkParser.ts:124-134 | — | verified | False | low | 解析未消费（属性伤害合成未接） | t56 PVF 全量统计（tag_stats.json）；t2 §2.2/§2.4；Web 解析/消费点见 web.parse/web.consume |
| atk.attack_enemy | [attack enemy]/[attack friend]/[attack myself] | n=0 files=0 | web-client/src/data-pvf/atkParser.ts | — | verified | False | low | 解析未消费 | t56 PVF 全量统计（tag_stats.json）；t2 §2.2/§2.4；Web 解析/消费点见 web.parse/web.consume |
| atk.weapon_damage_apply | [weapon damage apply] | n=0 files=0 | web-client/src/data-pvf/atkParser.ts | — | verified | False | low | 解析未消费 | t56 PVF 全量统计（tag_stats.json）；t2 §2.2/§2.4；Web 解析/消费点见 web.parse/web.consume |
| atk.attack_direction | [attack direction]/[hit direction] | n=0 files=0 | web-client/src/data-pvf/atkParser.ts | — | verified | False | low | 解析未消费（击退方向未接） | t56 PVF 全量统计（tag_stats.json）；t2 §2.2/§2.4；Web 解析/消费点见 web.parse/web.consume |
| atk.damage | [damage]/[absolute damage]/[critical hit] | n=0 files=0 | web-client/src/data-pvf/atkParser.ts:277-279 | — | verified | False | low | 解析未消费（技能固定伤害未接入）；数值语义按 t2 | t56 PVF 全量统计（tag_stats.json）；t2 §2.2/§2.4；Web 解析/消费点见 web.parse/web.consume |
| atk.reaction_extras | [knuck back]/[bounce]/[force hit stun time] | n=0 files=0 | web-client/src/data-pvf/atkParser.ts | — | unverified | False | low | 解析未消费；A12 实测 knuck back 516、bounce 125、force hit stun time 仅 1 次 | t56 PVF 全量统计（tag_stats.json）；t2 §2.2/§2.4；Web 解析/消费点见 web.parse/web.consume |
| atk.hit_stop | [hit stop]/[hitstop]/[hit delay]/[hit time]/[hit recovery] | n=0 files=0 | web-client/src/data-pvf/atkParser.ts（兼容读取） | — | unknown | False | low | A12 全量 .atk 0 次出现；profile lineA.hitStopRaw=60 是工具默认（uncertain=true，provisional，且 hitstop.ticks=0 不启用）→ 不得把 60 当实证 | t56 PVF 全量统计（tag_stats.json）；t2 §2.2/§2.4；Web 解析/消费点见 web.parse/web.consume |
| atk.active_status | [active status] | n=0 files=0 | web-client/src/data-pvf/atkParser.ts | — | unverified | False | low | 解析未消费（异常状态表） | t56 PVF 全量统计（tag_stats.json）；t2 §2.2/§2.4；Web 解析/消费点见 web.parse/web.consume |
| atk.pvp | [pvp] 覆盖块 | n=0 files=0 | web-client/src/data-pvf/atkParser.ts:7 | — | unverified | False | low | 解析但 Web 未消费 | t56 PVF 全量统计（tag_stats.json）；t2 §2.2/§2.4；Web 解析/消费点见 web.parse/web.consume |

### .skl 字段（17 条）

| ID | 名称 | PVF 统计/样例 | Web 解析点 | Web 消费点 | 等级 | 行为消费 | 风险 | 建议 | 依据 |
|---|---|---|---|---|---|---|---|---|---|
| skl.level_info | [level info] | n=0 files=0 | web-client/src/data-pvf/sklParser.ts | web-client/src/pvfCatalog.ts:3074,3083<br>web-client/src/dungeonEngine.ts:2307 | verified | True | low | 保留（技能倍率数据来源；组合公式 provisional，见 t2） | t56 PVF 全量统计（tag_stats.json）；t2 §3；Web 解析/消费点见 web.parse/web.consume |
| skl.static_data | [static data] | n=0 files=0 | web-client/src/data-pvf/sklParser.ts | web-client/src/pvfCatalog.ts:3072,3081<br>web-client/src/dungeonEngine.ts（技能数值） | verified | True | low | 保留 | t56 PVF 全量统计（tag_stats.json）；t2 §3；Web 解析/消费点见 web.parse/web.consume |
| skl.consume_mp | [consume mp] | n=0 files=0 | web-client/src/data-pvf/sklParser.ts | web-client/src/dungeonEngine.ts:2272,2303 | verified | True | low | 保留；缺省时用自造回退 16+3×level（ext:combat.mpCost.*，provisional） | t56 PVF 全量统计（tag_stats.json）；t2 §3；Web 解析/消费点见 web.parse/web.consume |
| skl.cool_time | [cool time] | n=0 files=0 | web-client/src/data-pvf/sklParser.ts | web-client/src/dungeonEngine.ts:2280 | verified | True | low | 保留；全局 clamp 700/25000 为自造回退（PROVISIONAL_FALLBACKS combat.cooldown.clamp*） | t56 PVF 全量统计（tag_stats.json）；t2 §3；Web 解析/消费点见 web.parse/web.consume |
| skl.casting_time | [casting time] | n=0 files=0 | web-client/src/data-pvf/sklParser.ts | web-client/src/data/battleTiming.ts:191-207<br>web-client/src/dungeonEngine.ts:3030 | verified | True | low | 保留；读条先于动作/缩放口径为 provisional（t49） | t56 PVF 全量统计（tag_stats.json）；t2 §3；Web 解析/消费点见 web.parse/web.consume |
| skl.start_cool_time | [start cool time] | n=0 files=0 | web-client/src/data-pvf/sklParser.ts | — | verified | False | low | 解析未消费（当前未用起始冷却） | t56 PVF 全量统计（tag_stats.json）；t2 §3；Web 解析/消费点见 web.parse/web.consume |
| skl.maintain_mp | [maintain mp] | n=0 files=0 | web-client/src/data-pvf/sklParser.ts | — | verified | False | low | 解析未消费 | t56 PVF 全量统计（tag_stats.json）；t2 §3；Web 解析/消费点见 web.parse/web.consume |
| skl.durability | [durability decrease rate] | n=0 files=0 | web-client/src/data-pvf/sklParser.ts | — | verified | False | low | 解析未消费 | t56 PVF 全量统计（tag_stats.json）；t2 §3；Web 解析/消费点见 web.parse/web.consume |
| skl.level_property | [level property] | n=0 files=0 | web-client/src/data-pvf/sklParser.ts | — | unverified | False | low | 仅解析原文未消费（表达式语义未实现） | t56 PVF 全量统计（tag_stats.json）；t2 §3；Web 解析/消费点见 web.parse/web.consume |
| skl.shake | [shake screen]（2 值：强度/时长 ms） | n=0 files=0 | web-client/src/data-pvf/sklParser.ts:167 | — | unverified | False | low | 解析进 shakeIntensity/shakeMs 但引擎未消费（dungeonEngine 的 shakeMs 是自造动画值）；PVF 无 [shake intensity]/[shake time] 标签（0 次） | t56 PVF 全量统计（tag_stats.json）；t2 §3；Web 解析/消费点见 web.parse/web.consume |
| skl.command | [command]/[command key explain]/[skill command advantage] | n=0 files=0 | web-client/src/data-pvf/sklParser.ts | web-client/src/dungeonEngine.ts:2276-2284（commandAdvantageRaw） | verified | True | low | 保留（命令文本/冷却优势） | t56 PVF 全量统计（tag_stats.json）；t2 §3；Web 解析/消费点见 web.parse/web.consume |
| skl.weapon_effect_type | [weapon effect type] | n=0 files=0 | web-client/src/data-pvf/sklParser.ts | web-client/src/pvfTooltip.ts:1027-1028（显示） | verified | True | low | 保留（显示） | t56 PVF 全量统计（tag_stats.json）；t2 §3；Web 解析/消费点见 web.parse/web.consume |
| skl.auto_cooltime | [auto cooltime apply] | n=0 files=0 | web-client/src/data-pvf/sklParser.ts | — | verified | False | low | 解析未消费 | t56 PVF 全量统计（tag_stats.json）；t2 §3；Web 解析/消费点见 web.parse/web.consume |
| skl.growtype_max | [growtype maximum level] | n=0 files=0 | web-client/src/data-pvf/sklParser.ts | web-client/src/main.ts:5644 | verified | True | low | 保留 | t56 PVF 全量统计（tag_stats.json）；t2 §3；Web 解析/消费点见 web.parse/web.consume |
| skl.required_level | [required level]/[required level range]/[maximum level]/[skill class] | n=0 files=0 | web-client/src/data-pvf/sklParser.ts | web-client/src/main.ts:4564,5609,5623,5645 | verified | True | low | 保留 | t56 PVF 全量统计（tag_stats.json）；t2 §3；Web 解析/消费点见 web.parse/web.consume |
| skl.pre_required | [pre required skill] | n=0 files=0 | web-client/src/data-pvf/sklParser.ts | — | verified | False | low | 解析未消费 | t56 PVF 全量统计（tag_stats.json）；t2 §3；Web 解析/消费点见 web.parse/web.consume |
| skl.mode_blocks | [dungeon]/[pvp]/[death tower]/[warroom] 模式覆盖 | n=0 files=0 | web-client/src/data-pvf/sklParser.ts | web-client/src/pvfCatalog.ts:3072-3095（[dungeon] 段优先） | verified | True | low | 保留 | t56 PVF 全量统计（tag_stats.json）；t2 §3；Web 解析/消费点见 web.parse/web.consume |

### .chr 字段（6 条）

| ID | 名称 | PVF 统计/样例 | Web 解析点 | Web 消费点 | 等级 | 行为消费 | 风险 | 建议 | 依据 |
|---|---|---|---|---|---|---|---|---|---|
| chr.initial_value | [initial value] 17 子键（hp max 等） | n=0 files=0 | web-client/src/data-pvf/chrParser.ts | web-client/src/pvfCatalog.ts:793,808（initialValues 存于角色定义） | verified | False | low | 解析并随角色定义存；玩家运行时属性以 0:2 网络包为准（服务端 JobStats） | t56 PVF 全量统计（tag_stats.json）；t5 fields-a12；Web 解析/消费点见 web.parse/web.consume |
| chr.width | [width]（宽 深 两值） | n=0 files=0 | web-client/src/data-pvf/chrParser.ts | web-client/src/data-pvf/monsterAi.ts:666-690（玩家 hurtbox halfW），depth 第 2 值作 halfH | provisional | True | medium | 保留；第 2 值作 depth→halfH 已登记 ext:player.hurt.depthAdopted provisional | t56 PVF 全量统计（tag_stats.json）；t5 fields-a12；Web 解析/消费点见 web.parse/web.consume |
| chr.module_damage | [module damage rate] | n=0 files=0 | web-client/src/data-pvf/chrParser.ts | — | verified | False | low | 解析未消费 | t56 PVF 全量统计（tag_stats.json）；t5 fields-a12；Web 解析/消费点见 web.parse/web.consume |
| chr.weapon_info | [weapon hit info]/[weapon skill info] | n=0 files=0 | web-client/src/data-pvf/chrParser.ts | — | verified | False | low | 解析未消费（普攻命中仍以 .atk + 自造公式为准） | t56 PVF 全量统计（tag_stats.json）；t5 fields-a12；Web 解析/消费点见 web.parse/web.consume |
| chr.motions | [waiting motion] 等动画路径 | n=0 files=0 | web-client/src/data-pvf/chrParser.ts | web-client/src/pvfCatalog.ts（纸娃娃/动作） | verified | True | low | 保留（渲染） | t56 PVF 全量统计（tag_stats.json）；t5 fields-a12；Web 解析/消费点见 web.parse/web.consume |
| chr.job_growtype | [job]/[growtype name]/[growtype N] | n=0 files=0 | web-client/src/data-pvf/chrParser.ts | web-client/src/pvfCatalog.ts:793-808 | verified | True | low | 保留（显示/纸娃娃） | t56 PVF 全量统计（tag_stats.json）；t5 fields-a12；Web 解析/消费点见 web.parse/web.consume |

### .ani 二进制帧结构（400 抽样）（6 条）

| ID | 名称 | PVF 统计/样例 | Web 解析点 | Web 消费点 | 等级 | 行为消费 | 风险 | 建议 | 依据 |
|---|---|---|---|---|---|---|---|---|---|
| ani.frame_delay | 帧属性 0x0C delay（u32，ms） | — | web-client/src/pvfFormat.ts:302-305,259-261 | web-client/src/data/battleTiming.ts:80-96<br>web-client/src/data-pvf/aniParser.ts<br>web-client/src/data-pvf/monsterAi.ts:220-239（attackAni 时序） | provisional | True | medium | 保留；帧 delay 为数据（t5 §8.1），但「总时长=非哨兵帧 delay 累加/÷攻速」公式 provisional（t49/t55） | t56 400 个 .ani 随机抽样统计（ani_sample_stats.json）；t5 §8.1；Web 解析/消费点见 web.parse/web.consume |
| ani.attack_box | 帧属性 0x0F 攻击框（24 字节 Box3D） | — | web-client/src/pvfFormat.ts:309-325 | web-client/src/data-pvf/aniParser.ts（attackReachFromAni/attackBoxesFromAni）<br>web-client/src/data-pvf/monsterAi.ts（reach/animation）<br>web-client/src/dungeonEngine.ts（帧内命中判定） | provisional | True | medium | 保留；0x0F=攻击框、0x0E=受击框来自 t5 §8.1；框→攻击距离/命中时间的语义 provisional（t1：激活函数未定位） | t56 400 个 .ani 随机抽样统计（ani_sample_stats.json）；t5 §8.1；Web 解析/消费点见 web.parse/web.consume |
| ani.damage_box | 帧属性 0x0E 受击框（24 字节 Box3D） | — | web-client/src/pvfFormat.ts:309-325 | web-client/src/data-pvf/aniParser.ts:63-83<br>web-client/src/dungeonEngine.ts:4283-4291（attackAni 的 damageBoxes） | provisional | True | medium | 保留；0x0E→hurtbox 尺寸语义未逐项实证（ext:mob.hurt.aniDamageBoxes 告警）；有 .mob width 时仍优先 .ani | t56 400 个 .ani 随机抽样统计（ani_sample_stats.json）；t5 §8.1；Web 解析/消费点见 web.parse/web.consume |
| ani.frame_props | 帧属性 0x07 image rate/0x08 rotate/0x09 rgba/0x0A interpolation/0x0B graphic effect/0x0D damage type/0x10 sound/0x11/0x12/0x13 flip/0x14 loop/0x17 spectrum/0x19/0x1B clip/0x01 未知/0x18 未知/0x1A 未知 | — | web-client/src/pvfFormat.ts:272-371 | web-client/src/dungeonEngine.ts（渲染/音效） | verified | True | low | 保留（渲染/音效）；0x01/0x18/0x1A 语义未知但已按长度跳过（t5 §8.1） | t56 400 个 .ani 随机抽样统计（ani_sample_stats.json）；t5 §8.1；Web 解析/消费点见 web.parse/web.consume |
| ani.global | 全局标签 loop(0)/shadow(1)/0x0A/0x0B/0x12/0x14/0x15/0x1C/0x02/0x03 | — | web-client/src/pvfFormat.ts:184-214 | web-client/src/pvfFormat.ts/glRenderer | verified | True | low | 保留（渲染） | t56 400 个 .ani 随机抽样统计（ani_sample_stats.json）；t5 §8.1；Web 解析/消费点见 web.parse/web.consume |
| ani.images | image 路径列表（u32 len + latin1） | — | web-client/src/pvfFormat.ts:175-182 | web-client/src/resourceManager.ts（贴图加载） | verified | True | low | 保留（渲染） | t56 400 个 .ani 随机抽样统计（ani_sample_stats.json）；t5 §8.1；Web 解析/消费点见 web.parse/web.consume |

### .ai 条件词表与 [ai pattern]（2 条）

| ID | 名称 | PVF 统计/样例 | Web 解析点 | Web 消费点 | 等级 | 行为消费 | 风险 | 建议 | 依据 |
|---|---|---|---|---|---|---|---|---|---|
| ai.conditions | [think] 条件关键字（void/last result/check use skill/target state/hp/my attack/target distance/hit/attack success…） | top void×8661, last result×1645, check use skill×612, target state×598；files=3740 | — | — | unverified | False | high | 未接入（仅 mobParser 解析 aiPattern 路径）；不得声称怪物 AI 与 PC 一致；接入前需动态校准关键字→枚举 | t3 §3.2/§4.2：CNRDAIThink（vtable 0x10e1d60）解释 [think] 条件树；关键字→枚举映射静态不可读（t3 U1/U2）；t56 全量统计 3740 个 .ai |
| ai.pattern_block | [ai pattern] → Event/DestinationSelect/Action/MoveMethod 4 个 .ai × 5 难度 | n=654 files=654；样例 `` | web-client/src/data-pvf/mobParser.ts:104-115,319 | — | unverified | False | high | 同 ai.conditions：仅解析未消费 | t3 §4.1/§4.2 |

### .etc 规则文件（6 条）

| ID | 名称 | PVF 统计/样例 | Web 解析点 | Web 消费点 | 等级 | 行为消费 | 风险 | 建议 | 依据 |
|---|---|---|---|---|---|---|---|---|---|
| etc.etcparameter | etc/etcparameter.etc：国家码/脚本版本/硬直上限/延迟上下限/站起无敌等 69 个 section | 存在，section=69 | web-client/src/data/pvfStructureProbe.ts:24（CORE_RULE_FILES）<br>web-client/src/data-pvf/profileResolver.ts:419-421（[script version]） | web-client/src/data-pvf/profiles.ts：profile detect.etcParameterSha256 与 engine.hit.* 来源<br>web-client/src/data/physicsProfile.ts:230-233（hit.recoveryMax/delayMaxMs/delayMinMs/standUpInvincibleMs） | verified | True | low | 保留（版本指纹 + 引擎常量来源）；标签解析由 profile 固化，运行时不再逐项重读该文件 | profiles.ts provenance：engine.hit 常量有 IDA 地址（0x182C0D8/C0E8/C0F8/C108）与 etcparameter 实测值互证 |
| etc.serverparameter | etc/serverparameter.etc：经验/掉落概率参数（clear exp bonusrate 等 80 个 section） | 存在，section=80 | web-client/src/data/pvfStructureProbe.ts:24<br>web-client/src/data-pvf/profileResolver.ts（ruleFiles 指纹） | — | verified | False | low | 服务端 EtcCatalog/脚本消费；Web 仅作版本指纹（pvfStructureProbe），不据此算经验/掉落 | 服务端 EtcCatalog/scripts 消费；Web 仅作版本指纹 |
| etc.ranksysteminfo | etc/ranksysteminfo.etc：[rank grade]/[dungeon clear time average]/[dungeon clear time reduction bonus]/[combo interval boundaries]/[combo practice bonus inerval] | 存在，section=5 | web-client/src/protocol/rankConfig.ts:40-91<br>web-client/src/main.ts:537-546 | web-client/src/protocol/rankConfig.ts:40-91（parseA12RankConfig/buildA12PlayResult）<br>web-client/src/protocol/encode.ts:643 | verified | True | low | 保留；与服务端 settlement.js 同源 | PVF 实测表值 99/97/95/81/76/71/66/61 与服务端 settlement.js DEFAULT_RANK_GRADES 一致；时间加成表全 0 |
| etc.jobexplanation | etc/jobexplanation.etc：职业说明文本 | 存在，section=0 | web-client/src/pvfCatalog.ts:716 | web-client/src/main.ts:3838（显示） | verified | True | low | 保留（UI 文本） | UI 文本 |
| etc.equipmentpartset | etc/equipmentpartset.etc：装备套装 | 存在，section=? | web-client/src/pvfTooltip.ts:422 | web-client/src/pvfTooltip.ts | verified | True | low | 保留（提示/显示） | UI 文本 |
| etc.drop_tables | etc/itemdropinfo_*.etc / etc/worlddrop.etc：掉落表（服务端 scripts-ch12 drops.js 消费） | — | — | — | verified | False | low | 客户端不消费（掉落/翻牌由服务端决定）；Web 仅 ranksysteminfo；不要把这些表复制到客户端 | 服务端权威（drops.js） |

### .stk 消耗品字段（9 条）

> t69（BF-R4-02 数据侧）补充。全部 **provisional / unverified，无 verified**：`hp recovery`/`mp recovery` 的 `+`/`%`/aux/target 语义为 t61 明确 provisional 假设（`web-client/src/data-pvf/stackableParser.ts:262-279`）；t68 已在 `web-client/src/data/consumableEffect.ts:116-145` 对 `%`/`+`/aux/party 显式告警并登记 `ext:consumable.recovery.pctOfMax`/`auxIgnored`/`partyTargetAsSelf`；服务端 `src/main/resources/scripts-ch12/lib/consumable.js:76-89` 把第 3 数命名 `durationMs`（时长），与「立即全额恢复」相反。

样本：`game-files/ch12/Script.pvf`（6,710 个 `.stk`，`stackable/stackable.lst` 9,587 条 id→stk）；全量统计 `%TEMP%/t69_audit/stk_stats.json`，0 读取失败 / 0 抛错；与 t63 独立探针一致（hp 161 / mp 150；`%` 227/316；aux≠1000 83 行 = 42+41；party 3 行 = 1+2）。

**字段 → 条目 id → 等级 速查**

| PVF 标签（.stk） | 条目 id | 等级 | 独立源 | risk | 行为消费 | 高频 | coverage（present/total） | 服务端消费 | Web 消费 |
|---|---|---|---|---:|---|---|---|---|---|
| `[hp recovery]` | `stk.hp_recovery` | provisional | 1 | high | True | no | 161/6710 (2.40%) | consumable.js:76-89 仅记录 effects()（第 3 数命名 durationMs，与 Web 的「立即全额」假设相反） | t68 按 PVF 数值恢复 + 告警（consumableEffect.ts:147-148,116-145） |
| `[mp recovery]` | `stk.mp_recovery` | provisional | 1 | high | True | no | 150/6710 (2.24%) | consumable.js:76-89（同上） | t68 按 PVF 数值恢复 + 告警；负值按原值扣减 |
| `[cool time]` | `stk.cool_time` | provisional | 2 | medium | False | no | 1290/6710 (19.23%) | consumable.js:59,163,169（coolTime = now + r.coolTime，按 ms） | 仅诊断（describeStackableGates）+ tooltip 显示（pvfTooltip.ts:612,1379） |
| `[cooltime group]` | `stk.cooltime_group` | provisional | 2 | medium | False | no | 503/6710 (7.50%) | consumable.js:60,163（key = hasCoolGroup ? g+group : i+itemId） | 仅诊断（describeStackableGates） |
| `[usable period]` | `stk.usable_period` | unverified | 1 | medium | False | no | 154/6710 (2.30%) | 无消费（grep 无命中；cashshop 的 `[package data include usable period]` 是礼包另一语义） | 仅诊断（describeStackableGates） |
| `[usable job]` | `stk.usable_job` | provisional | 1 | medium | False | yes | 6709/6710 (99.99%) | 无消费（grep 无 `[usable job]`） | tooltip 显示 + 仅诊断 |
| `[stack limit]` | `stk.stack_limit` | provisional | 2 | low | False | no | 1829/6710 (27.26%) | inventory.js:519-523,656（缺省 1000000、夹 LIMIT.COUNT、max/min 1） | tooltip 显示 + 仅诊断（缺省 1000 为显示兜底） |
| `[minimum level]` | `stk.minimum_level` | provisional | 2 | medium | False | yes | 6339/6710 (94.47%) | consumable.js:58,117-118,169；lottery.js:83；1_32_USE_ETC_ITEM.js:122 | 仅诊断（describeStackableGates） |
| `[stackable type]` | `stk.stackable_type` | provisional | 2 | medium | False | yes | 6709/6710 (99.99%) | consumable.js:49-52（`[waste]`/`[throw]` 才能用、`[etc]`+动画/专家城镇药水等 townEffect）；lottery.js:79；compound.js:22；upgrade.js:288 | 仅解析，无消费点（web.consume=[]） |

> `.stk` 高频三项（≥90% 文件）：`[usable job]` 6,709/6,710=99.99%、`[stackable type]` 6,709/6,710=99.99%、`[minimum level]` 6,339/6,710=94.47% → 按 t58 高频规则**不得作为限制性玩法语义**；当前 Web 端只做诊断/显示，不拦截使用（职业/等级/类型可用性以服务端 1:47 为准）。

> 附：`.stk` 另有两个未列入 9 条的标签 `[cooltime maintenance]` 102/102 文件、`[effect maintenance]` 108/108 文件（t61 仅原样解析，未做语义/等级登记）；`[active status recovery]` 同样只解析。`CONSUMABLE_FALLBACK_RATE=0.35`（`consumableEffect.ts:72`，provisional 自造回退）**未登记** `PROVISIONAL_FALLBACKS`，由 t67/t68 处理。


---

## 4. Web 消费现状分类（哪些被当行为、哪些未消费）

### 4.1 被当作玩法/数值行为消费的未实证项（最高风险，必须显式告警且不得称 A12 事实）

| ID | 名称 | 等级 | 消费点 | 说明 |
|---|---|---|---|---|
| map.pathgate_pos | [pathgate pos] | provisional | web-client/src/dungeonEngine.ts:886,4859 | 2054 文件。 |
| dgn.greed | [greed]（每格 2 字母门位矩阵） | provisional | web-client/src/dungeonEngine.ts:4830-4831,5722,5742 | 首字母 A..P→0..15；[greed] 是全库 194 次统计（此前 t56 扫描含 block 内字母共 2686 个）。 |
| mob.width | [width] 第 1 值（碰撞宽→halfW） | provisional | web-client/src/data-pvf/monsterAi.ts:660-690（halfW）<br>web-client/src/dungeonEngine.ts:4224 | 533 文件有两值；40 10(380)、60 20(82)…；第 1 值无争议为碰撞宽。 |
| mob.depth | [width] 第 2 值 → depth → 受击盒 halfH | provisional | web-client/src/data-pvf/monsterAi.ts:613-624,706-710 | A12 .mob 无 [depth] 标签（0 次）；Web 的 depth 来自 [width] 第 2 值（t5/t48 推断）；t56 实测 width 2 值 533 文件、无 1 值。 |
| mob.hit_recovery | [hit recovery] | unverified | web-client/src/data-pvf/monsterAi.ts:501-507 | 1132 文件；1000(291)、800(212)、500(108)…；Web 公式 clamp(520-0.22×rec,220,560) 是自造（与 t1 的 333×(rec×0.01) 不同）。 |
| mob.move_speed | [move speed]（注释 px/s） | unverified | web-client/src/data-pvf/monsterAi.ts:190-257,660（t73：默认 legacy 包络 clamp(moveSpeed/260,0.85,2.1) px/tick × tickHz；toPxPerSec 仅显式覆盖；<=0→0）+ dungeonEngine.ts:4941-4946（decision.dx/dy） | 1135 次/1132 文件；800(182)、1000(161)、700(156)、600(104)、0(71)…；t74：.mob 两值经 sub_AD6650 写 CCharacter +0x62C/+0x634（原值无缩放）；CNAIMonster vtable +0x55C=setMoveSpeed(0x505980)、+0x56C=setMoveDir(0x505580)（attr/1000，flt_10C4BB8=0.001）；玩家 .chr 同字段 780–960 vs 实测走 143 px/s → 「直接 px/s」不成立；t73 的 legacy 包络 69.2/126 仅止血、非 PC 数值（待动态校准） |
| mob.attack_delay | [attack delay] | unverified | web-client/src/data-pvf/monsterAi.ts:191,415-417 | 517 次/516 文件；1500(153)、2000(147)、1000(62)…；仅 517/1134 个 .mob 有值，缺失时回退 1500。 |
| mob.think_term | [think term] | provisional | web-client/src/data-pvf/monsterAi.ts:192,368<br>web-client/src/data/battleTiming.ts:473-483<br>web-client/src/dungeonEngine.ts:4647 | 648 次/648 文件；500(458)、200(101)… |
| mob.destination_change_term | [destination change term] | provisional | web-client/src/data-pvf/monsterAi.ts:193,369<br>web-client/src/data/battleTiming.ts:477-483 | 647 次/647 文件；500(394)、1000(112)… |
| mob.attack_motion | [attack motion] | provisional | web-client/src/dungeonEngine.ts:4766-4777（monsterAttackAniTiming） | 466 次/466 文件。 |
| mob.ability_category | [ability category]（[HP MAX] * N → hpMaxMultiplier） | provisional | web-client/src/data-pvf/monsterAi.ts:547-552（相对 100 的百分比缩放） | 1134 文件都有 ability category；goblin [HP MAX] * 70、foreman * 800；t56 未做全量取值统计（t3 §3.1 有样例）。 |
| mob.category | [category]（含 range combat） | provisional | web-client/src/data-pvf/monsterAi.ts:76,92-93,323 | range combat 155/1134 个 .mob（13.7%）；melee combat 552；无独立 [is ranged] 标签（0 次）。 |
| atk.push_aside | [push aside] | provisional | web-client/src/dungeonEngine.ts:2145,2170 | 2920 次/2916 文件。 |
| atk.lift_up | [lift up] | provisional | web-client/src/dungeonEngine.ts:2148,2168<br>web-client/src/data/battleTiming.ts | 2965 次/2954 文件。 |
| atk.damage_bonus | [damage bonus] | provisional | web-client/src/dungeonEngine.ts:1940,2119,2164 | 1820 次/1805 文件。 |
| atk.hit_info | [hit info]（kind/blood/两数值） | unverified | web-client/src/data-pvf/monsterAi.ts:81-108（首数值仅作为 reach 候选，atk.hitInfo.unconfirmed 告警） | 3315 次/3293 文件；首值 top：50(1159)、200(575)、100(486)、0(201)、10(131)、-1(78)…（-1/0 说明并非距离）。 |
| chr.width | [width]（宽 深 两值） | provisional | web-client/src/data-pvf/monsterAi.ts:666-690（玩家 hurtbox halfW），depth 第 2 值作 halfH | 9 文件，样例 40 10。 |
| ani.frame_delay | 帧属性 0x0C delay（u32，ms） | provisional | web-client/src/data/battleTiming.ts:80-96<br>web-client/src/data-pvf/aniParser.ts<br>web-client/src/data-pvf/monsterAi.ts:220-239（attackAni 时序） | 抽样 400 个 .ani：p_0c 2360 次、delay 合计 4,088,373ms。 |
| ani.attack_box | 帧属性 0x0F 攻击框（24 字节 Box3D） | provisional | web-client/src/data-pvf/aniParser.ts（attackReachFromAni/attackBoxesFromAni）<br>web-client/src/data-pvf/monsterAi.ts（reach/animation）<br>web-client/src/dungeonEngine.ts（帧内命中判定） | 抽样 400 个 .ani：box_0f 67 次（仅部分 .ani 有攻击框）。 |
| ani.damage_box | 帧属性 0x0E 受击框（24 字节 Box3D） | provisional | web-client/src/data-pvf/aniParser.ts:63-83<br>web-client/src/dungeonEngine.ts:4283-4291（attackAni 的 damageBoxes） | 抽样 400：box_0e 371 次。 |
| stk.hp_recovery | [hp recovery]（hpRecovery：op/value/aux/target） | provisional | web-client/src/data/consumableEffect.ts:193-212,147-148,116-145<br>web-client/src/main.ts:1125-1141 | 161/161 文件；`%` 112 / `+` 49；aux≠1000 42；target party 1；值 3..3700 无负值。**provisional 假设**「`%` = 上限百分比、立即全额」被实际用于恢复数值；t68 已对 `%`/`+`/aux/party 告警+登记键；服务端 consumable.js:76-89 第 3 数命名 durationMs 与之冲突；0.35 回退未入回退表（t67/t68）。 |
| stk.mp_recovery | [mp recovery]（mpRecovery：op/value/aux/target） | provisional | web-client/src/data/consumableEffect.ts:193-212,147-148,116-145<br>web-client/src/main.ts:1125-1141 | 150/150 文件；`%` 115 / `+` 35；aux≠1000 41；target party 2；值 -1100..3000（负值 1 行，t68 按原值扣减）。同 hp_recovery：provisional 假设 + 告警 + 登记键。 |

### 4.2 已解析/存在但 Web 未消费（不得据此声称已实现）

| ID | 名称 | 等级 | 现状 |
|---|---|---|---|
| map.monster.col5 | 列5（Web 命名 z；Java 不读） | unknown | 仅解析不消费；建议改名 col5 并在注释与类型标注 unknown；禁止赋予行为语义 |
| map.monster.col6 | 列6（未命名，Web 未解析） | unknown | 不解析、不消费；不得赋予行为语义 |
| map.monster.col7 | 列7（未命名，Web 未解析） | unknown | 不解析、不消费；不得赋予行为语义 |
| map.monster.col8 | 列8（仅 23 行，全部为 [champion] 行，值恒 0） | unknown | 不解析、不消费 |
| map.monster.flag.normal | [normal] | unknown | 仅解析不消费；禁止作为「普通怪/不主动」等行为语义；建议降级为诊断字段 |
| map.monster.flag.ratio | [ratio] | unknown | 仅解析不消费；禁止赋予「按比例」等自造语义 |
| map.monster.flag.super_champion | [super champion]（A12 未出现） | unverified | 保留解析；标记「A12 数据未出现」；不得把 .mob 的 super champion drop 混淆 |
| map.monster.flag.half | [half]（A12 未出现） | unknown | 不存在（A12 PVF）；不解析、不消费 |
| map.monster.flag.immune | [immune-*]（A12 未出现） | unknown | 不存在（A12 PVF）；不解析、不消费 |
| map.type | [type] | unknown | Web 未解析未消费（dungeon map 的 [type] 不在 buildTownMap 白名单）；Boss 房由服务端 0:28 的 bossX/bossY 决定；不要据此判 Boss |
| map.greed | [greed]（地图可承载门集合 capableGateMask） | unverified | Web 未解析未消费（服务端 DungeonCatalog.parseMap 作 capableGateMask 选图）；不要与 .dgn [greed] 门位网格混淆 |
| map.monster_specific_ai | [monster specific AI] | unknown | Web 未解析未消费（.ai 状态机未接入）；不得声称已按地图覆盖 AI 难度 |
| map.dungeon | [dungeon]（地图归属副本） | verified | Web 未消费（服务端选图用）；worldmap 的 [dungeon] 是另一文件语义 |
| map.start_area | [dungeon start area] | verified | Web 未解析未消费（服务端选起点图 mapHasStartArea 使用） |
| map.ai_character | [ai character] | verified | Web 未解析未消费（服务端 0:29 生成 APC）；不得把 APC 当怪物 AI |
| map.event_monster_position | [event monster position] | verified | Web 未消费（事件怪位置） |
| map.monster_condition | [monster condition] | unknown | Web 未解析未消费 |
| map.player_number | [player number] | verified | Web 未消费 |
| dgn.maze_info | [maze info] | verified | Web 不按 maze 分块解析（只取全局 [size]/[greed]/[start map]/[boss map]/[pathgate object]）；服务端按 [maze info] 选迷宫 |
| dgn.start_map | [start map] | verified | 解析但 Web 未消费（startRooms 无消费者；起点由服务端 0:28/0:29 下发）；可保留解析 |
| dgn.boss_map | [boss map] | verified | 解析但 Web 未消费（bossRooms 无消费者；bossX/Y 由服务端 0:28 下发） |
| dgn.exp_point | [experience increasing point] | verified | Web 未消费（服务端结算经验时读） |
| dgn.champion | [champion]（概率晋升配置） | verified | Web 未解析未消费（服务端 applyDungeonChampions 使用；客户端只以 0:29 role 为准）；不得与 .map [champion] 行尾标记混淆 |
| dgn.map_spec | [map specification]/[boss map specification] | verified | Web 未解析未消费（服务端选图用） |
| dgn.seal_door | [seal door map index]/[seal door pos]/[seal door appear rate] | verified | Web 未消费（服务端深渊封印房用） |
| dgn.quest_connection | [quest connection]/[appear map] | verified | Web 未消费（服务端任务迷宫用） |
| dgn.special_po_item | [special passive object item] | verified | Web 未消费（服务端可破坏物掉落池用） |
| dgn.hell | [hell dungeon]/[escape hell] | verified | Web 未消费（服务端深渊模式用） |
| dgn.dungeon_type | [dungeon type]/[blood dungeon]/[ancient dungeon]/[event dungeon] | verified | Web 未消费（服务端塔/祭坛/活动副本分支用） |
| mob.weight | [weight]（10g 单位） | verified | 目前解析但未参与数值计算（weightScale 已不在当前引擎）；若以后接回击退必须按 PC 实证而非自造公式 |
| mob.cast_speed | [cast speed] | verified | 已解析但怪物 AI 未消费（castSpeed 字段仅透传） |
| mob.sight | [sight] | provisional | 仅解析/透传，未用于索敌决策；禁止声称已实现视野/索敌半径 |
| mob.vision | [vision] | provisional | 仅解析/透传，未用于索敌决策 |
| mob.warlike | [warlike] | provisional | 仅解析/透传；PC 好战度概率公式未定位（t3 U3）→ 禁止赋予自造概率语义 |
| mob.keep_distance | [keep distance with target] | provisional | 仅解析/透传；未参与决策 |
| mob.keep_range_distance | [keep range distance with target] | unverified | 解析但未消费 |
| mob.intelligence | [intelligence] | provisional | 仅解析未消费（PVF 注释：攻击概率/移动概率/计算周期）；PC 概率公式未定位 |
| mob.level | [level] min/max | verified | 解析未消费（客户端用 0:29 下发的 level）；服务端用于等级区间判定 |
| mob.cooltime | [cooltime] | provisional | 解析但 decideMonsterAction 未消费（cooltimeMs 仅透传进 MonsterProgression）；PC 是否按段冷却未实证 |
| mob.ai_pattern | [ai pattern]（4 个 .ai × 5 难度） | unverified | 仅解析未消费；.ai 状态机未接入 → 不得声称怪物 AI 与 PC 一致；接入前需动态校准 .ai 解释器（t3 U1/U2） |
| mob.attack_kind | [attack kind] | unverified | 未解析输出、未消费（PVF 466 次） |
| mob.targeting | [targeting nearest]/[targeting bonus]/[targeting time term] | unverified | Web 未解析未消费（targeting nearest 269、targeting bonus 133、targeting time term 123） |
| mob.drops | [item]/[common champion drop item]/[independent drop]/[death tower item] | verified | 掉落由服务端 scripts-ch12 drops.js 消费；客户端不消费、不决定掉落 |
| atk.attack_type | [attack type] | verified | 解析未消费（伤害合成未用 physic/magic/ignore defense） |
| atk.elemental_property | [elemental property] | verified | 解析未消费（属性伤害合成未接） |
| atk.attack_enemy | [attack enemy]/[attack friend]/[attack myself] | verified | 解析未消费 |
| atk.weapon_damage_apply | [weapon damage apply] | verified | 解析未消费 |
| atk.attack_direction | [attack direction]/[hit direction] | verified | 解析未消费（击退方向未接） |
| atk.damage | [damage]/[absolute damage]/[critical hit] | verified | 解析未消费（技能固定伤害未接入）；数值语义按 t2 |
| atk.reaction_extras | [knuck back]/[bounce]/[force hit stun time] | unverified | 解析未消费；A12 实测 knuck back 516、bounce 125、force hit stun time 仅 1 次 |
| atk.hit_stop | [hit stop]/[hitstop]/[hit delay]/[hit time]/[hit recovery] | unknown | A12 全量 .atk 0 次出现；profile lineA.hitStopRaw=60 是工具默认（uncertain=true，provisional，且 hitstop.ticks=0 不启用）→ 不得把 60 当实证 |
| atk.active_status | [active status] | unverified | 解析未消费（异常状态表） |
| atk.pvp | [pvp] 覆盖块 | unverified | 解析但 Web 未消费 |
| skl.start_cool_time | [start cool time] | verified | 解析未消费（当前未用起始冷却） |
| skl.maintain_mp | [maintain mp] | verified | 解析未消费 |
| skl.durability | [durability decrease rate] | verified | 解析未消费 |
| skl.level_property | [level property] | unverified | 仅解析原文未消费（表达式语义未实现） |
| skl.shake | [shake screen]（2 值：强度/时长 ms） | unverified | 解析进 shakeIntensity/shakeMs 但引擎未消费（dungeonEngine 的 shakeMs 是自造动画值）；PVF 无 [shake intensity]/[shake time] 标签（0 次） |
| skl.auto_cooltime | [auto cooltime apply] | verified | 解析未消费 |
| skl.pre_required | [pre required skill] | verified | 解析未消费 |
| chr.initial_value | [initial value] 17 子键（hp max 等） | verified | 解析并随角色定义存；玩家运行时属性以 0:2 网络包为准（服务端 JobStats） |
| chr.module_damage | [module damage rate] | verified | 解析未消费 |
| chr.weapon_info | [weapon hit info]/[weapon skill info] | verified | 解析未消费（普攻命中仍以 .atk + 自造公式为准） |
| ai.conditions | [think] 条件关键字（void/last result/check use skill/target state/hp/my attack/target distance/hit/attack success…） | unverified | 未接入（仅 mobParser 解析 aiPattern 路径）；不得声称怪物 AI 与 PC 一致；接入前需动态校准关键字→枚举 |
| ai.pattern_block | [ai pattern] → Event/DestinationSelect/Action/MoveMethod 4 个 .ai × 5 难度 | unverified | 同 ai.conditions：仅解析未消费 |
| etc.serverparameter | etc/serverparameter.etc：经验/掉落概率参数（clear exp bonusrate 等 80 个 section） | verified | 服务端 EtcCatalog/脚本消费；Web 仅作版本指纹（pvfStructureProbe），不据此算经验/掉落 |
| stk.cool_time | [cool time]（coolTimeMs） | provisional | 仅诊断/显示：consumableEffect.ts:273,290（describeStackableGates 只产出诊断串，不拦截）+ pvfTooltip.ts:612,1379 显示；冷却以服务端 1:47 权威。1,296 行/1,290 文件；值 10000×533、1000×380、1500×99…；服务端 consumable.js:59,163,169 按 ms 判冷却。 |
| stk.cooltime_group | [cooltime group]（coolTimeGroup） | provisional | 仅诊断（consumableEffect.ts:274,291）；服务端 consumable.js:60,163 以 group 为冷却 key。508 行/503 文件。 |
| stk.usable_period | [usable period]（usablePeriod 原值） | unverified | 仅诊断（consumableEffect.ts:278,294）；服务端无消费；不得当「天/小时/毫秒/次数」。154/154 文件，值 3×138、7×6… |
| stk.usable_job | [usable job]（usableJobs） | provisional | **高频 6,709/6,710=99.99%**（`[all]` 6,527 + 7 职业）；仅 UI 显示/诊断：tooltip pvfTooltip.ts:662-668、consumableEffect.ts:277,295；不得作限制性玩法语义。 |
| stk.stack_limit | [stack limit]（stackLimit） | provisional | 仅显示/诊断：pvfTooltip.ts:613,1381-1382 + consumableEffect.ts:276,293；服务端 inventory.js:519-523 权威（缺省 1000000）。1,829/1,829 文件，1000×1399、1×297… |
| stk.minimum_level | [minimum level]（minimumLevel） | provisional | **高频 6,339/6,710=94.47%**（1×4,466、39×201…）；仅诊断（consumableEffect.ts:275,292）；不得本地拦截；服务端 consumable.js:117-118 权威。 |
| stk.stackable_type | [stackable type]（stackableType/stackableTypeCode） | provisional | 仅解析，无 Web 消费点（web.consume=[]）；`[recipe]`×1966 等 16 类；高频 99.99%；可用类型由服务端 consumable.js:49-52 权威判定。 |
| etc.drop_tables | etc/itemdropinfo_*.etc / etc/worlddrop.etc：掉落表（服务端 scripts-ch12 drops.js 消费） | verified | 客户端不消费（掉落/翻牌由服务端决定）；Web 仅 ranksysteminfo；不要把这些表复制到客户端 |

### 4.3 被消费但 Web 未解析/口径缺失（或仅在服务端解析）

| 项 | 现状 | 结论 |
|---|---|---|
| `.map [monster]` 列6/列7/列8 | 未解析（0% 消费） | unknown；不解析不消费；不得赋予行为语义 |
| `.map [type]` / `[greed]` / `[monster specific AI]` / `[dungeon start area]` | 未解析（服务端选图用） | 客户端保持不解析；Boss 房用 0:28 bossX/bossY，不据此判 Boss |
| `.dgn [champion]`（概率晋升）/ `[start map]` / `[boss map]` / `[map specification]` / `[seal door*]` / `[quest connection]` / `[special passive object item]` / `[hell dungeon]` | 未解析或解析未消费（服务端用；`startRooms`/`bossRooms` 仅解析无常量消费者） | 服务端权威；0:29 已下发 role/spawnIndex/对象，客户端不重算 |
| `.dgn [greed]` 每格**第 2 个字母** | Web 只读首字母（`tokens[(ry*mazeW+rx)*2]`） | unknown；不得赋义；第二个字母可能为地形/备用（推断） |
| `.map [pathgate pos]` 顺序 | 解析并按左/右/上/下使用 | provisional（顺序仅来自注释/t3 §6.2，无 IDA 逐项实证） |
| `.ai` 内容（3740 个） | 仅 `.mob [ai pattern]` 路径字符串；无内容读取/解释器 | unverified；PC 怪物 AI 的核心未接，不得声称 AI 一致 |
| `.mob [sight]/[vision]/[warlike]/[keep distance*]/[intelligence]/[cooltime]` | 解析并透传到 MonsterProgression，但 decideMonsterAction 未消费（grep 无读取） | provisional；不得声称已实现视野/索敌/好战度 |
| `.atk [attack type]/[elemental property]/[attack enemy]/[weapon damage apply]/[attack direction]/[knuck back]/[bounce]/[active status]` 等 | 解析进 PvfAtkDef 但未消费 | 解析未消费；不得称已实现属性/异常/击退方向 |
| 服务端 `.etc` 掉落/经验表（itemdropinfo_*、worlddrop、serverparameter） | 客户端不读（服务端 scripts-ch12 消费） | 客户端不得复制/重算；只 ranksysteminfo 由 rankConfig 读取 |

---

## 5. PROVISIONAL_FALLBACKS（附 t74/t86 追加共 89 条）实证等级映射

> `web-client/src/data-pvf/combat.ts:24-105`。全部是显式回退占位（缺 profile 系数时触发），值等于 A12 实证常量的归 verified-fallback，其余为 provisional/unverified；**不得当 A12 事实**。统计：verified 7，provisional 28，unverified 54（t74 追加 t73 的 5 条 ext:monster.moveSpeed.* + t86 追加 t80/t83/t84 的 8 条 ext:engine.lineA.*/ext:monster.attackSpeed.scalePolicy/ext:t80.pushAside.* provisional 登记；t86 新增为 engine const / runtime 登记，非 combat.ts PROVISIONAL_FALLBACKS 键）。

| # | path | 值 | 等级 | 风险 | profile 状态 | 消费点（首个） | 说明 |
|---:|---|---|---|---|---|---|---|
| 1 | `combat.crit.rate` | 0.28 | unverified | high | unverified | data-pvf/combat.ts:208 | PC 暴击率合成公式未定位（t2 §5.3），不得当 A12 事实 |
| 2 | `combat.crit.damageMultiplier` | 1.5 | unverified | high | unverified | data-pvf/combat.ts:252 | 暴击倍率未定位 |
| 3 | `combat.crit.backAttackRate` | 0 | unverified | high | unverified | data-pvf/combat.ts:286 | 背击独立暴击率未定位 |
| 4 | `combat.crit.backAttackMultiplier` | 1.08 | unverified | high | unverified | data-pvf/combat.ts:258 | 背击倍率未定位 |
| 5 | `combat.variance.damageRoll` | 0.92..1.08 | unverified | high | absent | data-pvf/combat.ts:283 | 伤害浮动未定位；不同于已实证的击退/浮空浮动 0.9~1.1/0.8~1.2 |
| 6 | `combat.multiplier.skillLevelBase` | 1.65 | unverified | high | unverified | data-pvf/combat.ts:267 | web 自造技能倍率基数；PC 技能倍率来自 .skl [level info] |
| 7 | `combat.multiplier.skillLevelStep` | 0.13 | unverified | high | unverified | data-pvf/combat.ts:268 | web 自造；同上 |
| 8 | `combat.cooldown.clampMinMs` | 700 | unverified | high | unverified | data-pvf/combat.ts:412 | PC 是否有全局冷却钳制未定位 |
| 9 | `combat.cooldown.clampMaxMs` | 25000 | unverified | high | unverified | data-pvf/combat.ts:413 | 同上 |
| 10 | `ext:combat.cooldown.defaultMs` | 2400 | unverified | medium | absent | data-pvf/combat.ts:398 | 无 [cool time] 时的 web 缺省冷却 |
| 11 | `ext:combat.mpCost.defaultBase` | 16 | unverified | medium | absent | data-pvf/combat.ts:519 | 无 [consume mp] 时的 web 回退公式 16+level*3 |
| 12 | `ext:combat.mpCost.defaultPerLevel` | 3 | unverified | medium | absent | data-pvf/combat.ts:520 | 同上 |
| 13 | `ext:combat.damageBonus` | 0 | provisional | low | absent | data-pvf/combat.ts:274 | .atk 缺省视为 +0% |
| 14 | `ext:combat.absoluteDamage` | 0 | provisional | low | absent | data-pvf/combat.ts:275 | 缺省 0 |
| 15 | `ext:combat.damagePercent` | 100 | provisional | low | absent | data-pvf/combat.ts:273 | 缺省 100% |
| 16 | `ext:combat.skillMultiplier` | 1 | provisional | low | absent | data-pvf/combat.ts:330 | 无 [level info] 行时的倍率回退 1、固定加值 0（非 PC 实证） |
| 17 | `combat.multiplier.damageBonusPercent` | 100 | provisional | low | unverified | data-pvf/combat.ts:278 | 作为 damageBonus/percent 的倍率基准；PC 合成公式未定位 |
| 18 | `combat.scales.percent` | 100 | verified | low | verified | data-pvf/combat.ts:276 | verified 100；用于 damagePercent / percent |
| 19 | `combat.scales.attributeRead` | 10 | verified | low | verified | data-pvf/combat.ts:453 | verified 10.0（A12 profile）；缺失时回退 10.0 |
| 20 | `combat.scales.statusRate` | 0.01 | verified | low | verified | data-pvf/combat.ts:464 | verified 0.01（千分比→倍率）；缺失时回退 0.01 |
| 21 | `combat.scales.skillFlat` | 0.9 | verified | low | verified | data-pvf/combat.ts:475 | verified 0.9（.skl 属性压平缩放）；缺失时回退 0.9 |
| 22 | `combat.variance.horizontal` | 0.9..1.1 | verified | low | verified | data-pvf/combat.ts:282 | 击退/浮空水平随机浮动；缺失时回退 0.9~1.1 |
| 23 | `combat.variance.vertical` | 0.8..1.2 | verified | low | verified | data-pvf/combat.ts:504 | 浮空竖直速度随机浮动；缺失时回退 0.8~1.2 |
| 24 | `monster.moveSpeed.toPxPerSec` | 1 | unverified | high | unverified | data-pvf/monsterAi.ts:214-219 | t73 后仅作显式覆盖（未 verified/provisional 时默认走 legacy 包络）；EXE 是否再缩放未定位（U4）；t74 静态反驳「直接 px/s」，真实换算仍待校准 |
| 25 | `monster.attackSpeed.permilleBase` | 1000 | verified | low | verified | data-pvf/monsterAi.ts:134 | verified 1000（A12 profile）；缺失时回退 1000 |
| 26 | `ext:monster.moveSpeed.missingDefault` | 300 | unverified | medium | absent | data-pvf/monsterAi.ts:158 | .mob 缺 [move speed] 时的 web 缺省 300 px/s（非 PC 实证） |
| 27 | `ext:monster.moveSpeed.yScale` | 0.65 | unverified | medium | absent | dungeonEngine.ts:4715 | web 现状 Y 轴移动 ×0.65（UI 坐标 y 非纵深） |
| 28 | `monster.rhythm.attackDelayFallbackMs` | 1500 | provisional | medium | unverified | data-pvf/monsterAi.ts:191 | .mob [attack delay] 缺失时的 web 缺省（非 PC 实证） |
| 29 | `monster.rhythm.thinkTermFallbackMs` | 500 | provisional | medium | unverified | data-pvf/monsterAi.ts:192 | [think term] 缺失时的缺省 |
| 30 | `monster.rhythm.destinationChangeTermFallbackMs` | 500 | provisional | medium | unverified | data-pvf/monsterAi.ts:193 | [destination change term] 缺失时的缺省 |
| 31 | `ext:monster.attack.windupMs` | 220 | unverified | high | absent | data-pvf/monsterAi.ts:349 | web 固定命中点 220ms（与 .ani 帧无关） |
| 32 | `ext:monster.attack.totalMs` | 520 | unverified | high | absent | data-pvf/monsterAi.ts:340 | web 固定攻击总时长 520ms |
| 33 | `ext:monster.attack.delayJitterMin` | 0.75 | unverified | medium | absent | data-pvf/monsterAi.ts:415 | 攻击间隔随机因子下限（t102：默认 divide 不乘 jitter（默认 1.0）；仅 profile 显式 opt-in legacy 的旧冷却 attackDelay×jitter 0.75+rand×0.35 才消费） |
| 34 | `ext:monster.attack.delayJitterRange` | 0.35 | unverified | medium | absent | data-pvf/monsterAi.ts:416 | 攻击间隔随机因子幅度（t102：默认 divide 不乘 jitter（默认 1.0）；仅 profile 显式 opt-in legacy 才消费） |
| 35 | `ext:monster.attack.verticalTolerancePx` | 28 | unverified | high | absent | dungeonEngine.ts:4577 | 发起攻击的 \|dy\| 容差 |
| 36 | `ext:monster.attack.moveStopDxPx` | 12 | unverified | medium | absent | dungeonEngine.ts:4716 | \|dx\|>12 才向 X 移动 |
| 37 | `ext:monster.attack.moveStopDyPx` | 6 | unverified | medium | absent | dungeonEngine.ts:4717 | \|dy\|>6 才向 Y 移动 |
| 38 | `ext:monster.attack.chaseFactor` | 0.85 | unverified | medium | absent | data-pvf/monsterAi.ts:459 | \|dx\| > reach×0.85 视为未进入攻击区而追逐 |
| 39 | `ext:monster.attack.chaseDyLimitPx` | 20 | unverified | medium | absent | data-pvf/monsterAi.ts:459 | \|dy\| > 20 视为未进入攻击区而追逐 |
| 40 | `monster.reachPx.melee` | 72 | unverified | high | unverified | data-pvf/monsterAi.ts:92 | PC 由 .atk/.ani 攻击框驱动；72 为 web 自造 |
| 41 | `monster.reachPx.ranged` | 180 | unverified | high | unverified | data-pvf/monsterAi.ts:92 | 同上；180 为 web 自造 |
| 42 | `atk.hitInfo.unconfirmed` | 0 | provisional | low | absent | data-pvf/monsterAi.ts:67 | 仅把 .atk [hit info] 首个正数作为攻击距离候选的观测标签（不进数值计算） |
| 43 | `ext:monster.damage.hpMaxMultiplierBase` | 100 | provisional | medium | absent | data-pvf/monsterAi.ts:550 | 将 hpMaxMultiplier 视为相对 100 的百分比缩放的基准；PC 血量公式未定位 → provisional 占位语义 |
| 44 | `monster.damage.hpBase` | 95 | unverified | high | unverified | data-pvf/monsterAi.ts:532 | web 自造血量公式（audit W-MOB-01） |
| 45 | `monster.damage.hpPerLevel` | 38 | unverified | high | unverified | data-pvf/combat.ts:71 | 同上 |
| 46 | `monster.damage.hpPerLevelSquared` | 7.5 | unverified | high | unverified | data-pvf/monsterAi.ts:534 | 同上 |
| 47 | `ext:monster.damage.hpMin` | 60 | unverified | high | absent | data-pvf/monsterAi.ts:559 | web 最低血量 |
| 48 | `ext:monster.damage.levelScale` | 1.35 | unverified | high | absent | data-pvf/combat.ts:74 | playerLevel>lv+15 时的血量系数 |
| 49 | `ext:monster.damage.levelScaleThreshold` | 15 | unverified | high | absent | data-pvf/monsterAi.ts:556 | 血量系数触发等级差 |
| 50 | `monster.damage.difficultyMul` | 0.35 | unverified | high | unverified | data-pvf/monsterAi.ts:535 | web 难度系数（1+diff*0.35） |
| 51 | `monster.damage.bossMul` | 3.8 | unverified | high | unverified | data-pvf/monsterAi.ts:536 | web 自造 Boss 血量倍率 |
| 52 | `monster.damage.championMul` | 1.85 | unverified | high | unverified | data-pvf/monsterAi.ts:537 | web 自造精英血量倍率 |
| 53 | `monster.damage.attackBase` | 12 | unverified | high | unverified | data-pvf/monsterAi.ts:585 | web 自造怪物伤害基数 |
| 54 | `monster.damage.attackPerLevel` | 4.5 | unverified | high | unverified | data-pvf/monsterAi.ts:586 | web 自造每级伤害 |
| 55 | `ext:monster.damage.attackDifficultyMul` | 0.25 | unverified | high | absent | data-pvf/monsterAi.ts:587 | web 难度伤害系数 |
| 56 | `ext:monster.damage.minAttack` | 6 | unverified | high | absent | data-pvf/monsterAi.ts:588 | web 最低怪物伤害 |
| 57 | `ext:monster.damage.difficultyMax` | 4 | provisional | medium | absent | data-pvf/monsterAi.ts:539 | clamp(difficulty,0,4) 的上限（非 PC 实证） |
| 58 | `monster.hitRecovery.formulaOffsetMs` | 520 | unverified | high | unverified | data-pvf/monsterAi.ts:501 | web 自造硬直公式 520 - rec*0.22 |
| 59 | `monster.hitRecovery.formulaScale` | 0.22 | unverified | high | unverified | data-pvf/monsterAi.ts:502 | 同上；怪物是否沿用玩家公式未证实（t3 U6） |
| 60 | `ext:monster.hitRecovery.minMs` | 220 | unverified | medium | absent | data-pvf/monsterAi.ts:503 | web 硬直下限 |
| 61 | `ext:monster.hitRecovery.maxMs` | 560 | unverified | medium | absent | data-pvf/monsterAi.ts:504 | web 硬直上限 |
| 62 | `ext:monster.hitRecovery.downMs` | 620 | unverified | medium | absent | data-pvf/monsterAi.ts:390 | web 倒地最短等待 |
| 63 | `ext:monster.hitRecovery.hitstunFallbackMs` | 320 | unverified | medium | absent | data-pvf/monsterAi.ts:391 | hitstunMs 缺省 320 |
| 64 | `ext:monster.hitRecovery.defaultHitRecovery` | 500 | unverified | medium | absent | data-pvf/monsterAi.ts:507 | .mob [hit recovery] 缺失时回退 500 |
| 65 | `ext:monster.attackSpeed.missingPermille` | 1000 | provisional | medium | absent | data-pvf/monsterAi.ts:135 | .mob 缺 [attack speed] 时按 100% 处理（缺失占比 t3: 0 千分位缺失，回退仅防御） |
| 66 | `ext:mob.hurt.halfWidthDefault` | 22 | unverified | medium | absent | data-pvf/monsterAi.ts:666 | 怪物 hurtbox 半宽缺省（.mob [width] 缺失或 ≤0 时） |
| 67 | `ext:mob.hurt.halfDepthDefault` | 16 | unverified | medium | absent | data-pvf/monsterAi.ts:668 | 怪物 hurtbox 半深（Y 向）缺省（.mob [depth] 缺失时） |
| 68 | `ext:mob.hurt.heightDefault` | 76 | unverified | medium | absent | data-pvf/monsterAi.ts:614 | 怪物站立 hurtbox 高度缺省（web 自造，非 PC 实证） |
| 69 | `ext:mob.hurt.heightDown` | 28 | unverified | medium | absent | data-pvf/monsterAi.ts:614 | 怪物倒地 hurtbox 高度缺省（web 自造，非 PC 实证） |
| 70 | `ext:mob.hurt.minHalfWidth` | 22 | unverified | medium | absent | data-pvf/monsterAi.ts:667 | halfW = max(22, round(.mob width/2)) 的下限（web 现状，非 PC 实证） |
| 71 | `ext:player.hurt.halfWidthDefault` | 22 | unverified | medium | absent | data-pvf/monsterAi.ts:666 | 玩家 hurtbox 半宽缺省（.chr [width] 缺失时） |
| 72 | `ext:player.hurt.halfDepthDefault` | 16 | unverified | medium | absent | data-pvf/monsterAi.ts:668 | 玩家 hurtbox 半深（Y 向）缺省（.chr [width] 第二值 depth 缺失时） |
| 73 | `ext:player.hurt.heightDefault` | 92 | unverified | medium | absent | data-pvf/monsterAi.ts:669 | 玩家 hurtbox 高度缺省（web 自造，非 PC 实证） |
| 74 | `ext:mob.hurt.depthAdopted` | 0 | provisional | low | absent | data-pvf/monsterAi.ts:706 | 非数值回退登记：采用 depth→halfH 的语义未实证（provisional） |
| 75 | `ext:player.hurt.depthAdopted` | 0 | provisional | low | absent | data-pvf/monsterAi.ts:706 | 非数值回退登记：采用 depth→halfH 的语义未实证（provisional） |
| 76 | `ext:mob.hurt.aniDamageBoxes` | 0 | provisional | low | absent | data-pvf/monsterAi.ts:676 | 非数值回退登记：采用 .ani 0x0E 帧框→受击盒语义未实证（provisional） |
| 77 | `ext:monster.moveSpeed.legacyPerTickDivisor` | 260 | provisional | medium | absent | data-pvf/combat.ts:176 | t73 旧 Web 包络除数（非 PC 事实，待 t74 校准；.mob [move speed] 写 CCharacterData +0x62C/+0x634，CNAIMonster 复用 setMoveSpeed/setMoveDir） |
| 78 | `ext:monster.moveSpeed.legacyPerTickMin` | 0.85 | provisional | medium | absent | data-pvf/combat.ts:177 | t73 旧 Web 包络下限（非 PC 事实，待 t74 校准） |
| 79 | `ext:monster.moveSpeed.legacyPerTickMax` | 2.1 | provisional | medium | absent | data-pvf/combat.ts:178 | t73 旧 Web 包络上限（2.1 px/tick × 60Hz = 126 px/s；非 PC 事实，待 t74 校准；封顶会截断 800+ 的怪） |
| 80 | `ext:monster.moveSpeed.legacyEnvelope` | 0 | provisional | medium | absent | data-pvf/combat.ts:179 | t73 模式开关：默认走旧 Web 包络（非 PC 事实，待 t74 校准；校准后改 profile toPxPerSec verified 或替 legacy 键） |
| 81 | `ext:monster.moveSpeed.zeroNoMove` | 0 | provisional | low | absent | data-pvf/combat.ts:180 | t73 规则：moveSpeed<=0→0 不移动（修旧 0.85 下限抬起；非 PC 实证，待 t74 校准） |
| 82 | `ext:engine.lineA.hitRecoveryOutlierMaxMs` | 20000 | provisional | medium | absent | dungeonEngine.ts:394 | t80/t83：`.mob [hit recovery]` 数据异常安全上限（>20000 clamp + 告警；非 PC 事实；engine const / pending calibration 登记，非 combat.ts 键；待实证） |
| 83 | `ext:engine.lineA.hitRecoveryDefaultPolicy` | pc-evidence | provisional | medium | absent | dungeonEngine.ts:396 | t80/t83：默认不消费 hitRecovery（damage/down 199ms，hitStopRaw=60 工具默认 provisional）；仅 opt-in `lineA.hitRecoveryPolicy='web-formula'` 才用旧 Web 公式；非 PC 事实；待实证 |
| 84 | `ext:engine.lineA.pushAsideSpeedPerUnit` | 3.6 | provisional | medium | absent | dungeonEngine.ts:487 | t80/t83：仅显式 opt-in `lineA.pushAsidePolicy='legacy-go-times-3.6'` 才用 \|knockbackX\|×3.6（旧 Go 近似）；默认 reaction 不消费；非 PC 事实；待实证（t1 §11#9） |
| 85 | `ext:engine.lineA.pushAsideDefaultPolicy` | reaction | provisional | medium | absent | dungeonEngine.ts:489 | t83：默认 reaction 不消费 knockbackX（保持已实证 800/400）；opt-in ×3.6 才启用；非 PC 事实；待实证 |
| 86 | `ext:monster.attackSpeed.scalePolicy` | divide | provisional | medium | absent | data-pvf/monsterAi.ts:532 | t102：默认 divide（动作时长/windup ÷ attackSpeedScale，PVF 注释 1000=100% 调动画整体速度的语义依据；EXE 消费点未定位 → provisional，不得写成 EXE 实证）；旧 Web 不缩放基线（legacy 220/520 + jitter）仅 profile 显式 opt-in `monster.attackSpeed.scalePolicy='legacy'`；profile 字段 `monster.attackSpeed.scalePolicy`（ch12.profile.json L111 `divide`）与 runtime 登记键 `ext:monster.attackSpeed.scalePolicy` |
| 87 | `ext:t80.pushAside.reactionDefault` | 0 | provisional | low | absent | dungeonEngine.ts:543 | t83：非数值 runtime fallbackUsed 登记（默认 reaction、kb>0 告警时）；非 PC 事实；待实证 |
| 88 | `ext:t80.pushAside.legacyGoTimes3_6` | 0 | provisional | low | absent | dungeonEngine.ts:553 | t83：非数值 runtime 登记（仅 opt-in ×3.6 生效时）；非 PC 事实；待实证 |
| 89 | `ext:t80.pushAside.negativeUnresolved` | 0 | provisional | low | absent | dungeonEngine.ts:538 | t83（t81 F5）：非数值 runtime 登记（knockbackX<0 语义未评估 → 回退 reaction 并告警待校准）；非 PC 事实；待实证 |

按等级分组的「哪些数值不能当事实」：

- **verified（7 条）**：`combat.scales.percent`、`combat.scales.attributeRead`、`combat.scales.statusRate`、`combat.scales.skillFlat`、`combat.variance.horizontal`、`combat.variance.vertical`、`monster.attackSpeed.permilleBase`
- **provisional（28 条）**：`ext:combat.damageBonus`、`ext:combat.absoluteDamage`、`ext:combat.damagePercent`、`ext:combat.skillMultiplier`、`combat.multiplier.damageBonusPercent`、`monster.rhythm.attackDelayFallbackMs`、`monster.rhythm.thinkTermFallbackMs`、`monster.rhythm.destinationChangeTermFallbackMs`、`atk.hitInfo.unconfirmed`、`ext:monster.damage.hpMaxMultiplierBase`、`ext:monster.damage.difficultyMax`、`ext:monster.attackSpeed.missingPermille`、`ext:mob.hurt.depthAdopted`、`ext:player.hurt.depthAdopted`、`ext:mob.hurt.aniDamageBoxes`、`ext:monster.moveSpeed.legacyPerTickDivisor`、`ext:monster.moveSpeed.legacyPerTickMin`、`ext:monster.moveSpeed.legacyPerTickMax`、`ext:monster.moveSpeed.legacyEnvelope`、`ext:monster.moveSpeed.zeroNoMove`、`ext:engine.lineA.hitRecoveryOutlierMaxMs`、`ext:engine.lineA.hitRecoveryDefaultPolicy`、`ext:engine.lineA.pushAsideSpeedPerUnit`、`ext:engine.lineA.pushAsideDefaultPolicy`、`ext:monster.attackSpeed.scalePolicy`、`ext:t80.pushAside.reactionDefault`、`ext:t80.pushAside.legacyGoTimes3_6`、`ext:t80.pushAside.negativeUnresolved`
- **unverified（54 条）**：`combat.crit.rate`、`combat.crit.damageMultiplier`、`combat.crit.backAttackRate`、`combat.crit.backAttackMultiplier`、`combat.variance.damageRoll`、`combat.multiplier.skillLevelBase`、`combat.multiplier.skillLevelStep`、`combat.cooldown.clampMinMs`、`combat.cooldown.clampMaxMs`、`ext:combat.cooldown.defaultMs`、`ext:combat.mpCost.defaultBase`、`ext:combat.mpCost.defaultPerLevel`、`monster.moveSpeed.toPxPerSec`、`ext:monster.moveSpeed.missingDefault`、`ext:monster.moveSpeed.yScale`、`ext:monster.attack.windupMs`、`ext:monster.attack.totalMs`、`ext:monster.attack.delayJitterMin`、`ext:monster.attack.delayJitterRange`、`ext:monster.attack.verticalTolerancePx`、`ext:monster.attack.moveStopDxPx`、`ext:monster.attack.moveStopDyPx`、`ext:monster.attack.chaseFactor`、`ext:monster.attack.chaseDyLimitPx`、`monster.reachPx.melee`、`monster.reachPx.ranged`、`monster.damage.hpBase`、`monster.damage.hpPerLevel`、`monster.damage.hpPerLevelSquared`、`ext:monster.damage.hpMin`、`ext:monster.damage.levelScale`、`ext:monster.damage.levelScaleThreshold`、`monster.damage.difficultyMul`、`monster.damage.bossMul`、`monster.damage.championMul`、`monster.damage.attackBase`、`monster.damage.attackPerLevel`、`ext:monster.damage.attackDifficultyMul`、`ext:monster.damage.minAttack`、`monster.hitRecovery.formulaOffsetMs`、`monster.hitRecovery.formulaScale`、`ext:monster.hitRecovery.minMs`、`ext:monster.hitRecovery.maxMs`、`ext:monster.hitRecovery.downMs`、`ext:monster.hitRecovery.hitstunFallbackMs`、`ext:monster.hitRecovery.defaultHitRecovery`、`ext:mob.hurt.halfWidthDefault`、`ext:mob.hurt.halfDepthDefault`、`ext:mob.hurt.heightDefault`、`ext:mob.hurt.heightDown`、`ext:mob.hurt.minHalfWidth`、`ext:player.hurt.halfWidthDefault`、`ext:player.hurt.halfDepthDefault`、`ext:player.hurt.heightDefault`

---

## 6. Profile 值实证等级映射

### 6.1 ch12.profile（33 个 leaf：verified 7 / unverified 26）

| path | status | 值 | 依据（截断） | 结论 |
|---|---|---|---|---|
| `combat.cooldown.clampMaxMs` | unverified | None, None | 同上：web 现状 Math.min(25000, …) 是回退，见 examples/fallback-policy.json provisionalFallbacks | 未实证；不得当事实（运行时回退/告警） |
| `combat.cooldown.clampMinMs` | unverified | None, None | docs/reverse/combat-skill-damage.md §3.3：.skl [cool time] 是 PVF 毫秒值；PC 是否有全局钳制未定位。web 现状 Math.max(700, …) 是回退， | 未实证；不得当事实（运行时回退/告警） |
| `combat.crit.backAttackMultiplier` | unverified | None, None | docs/reverse/combat-skill-damage.md §5.3：背击倍率未定位；web 现状 ×1.08 无来源 | 未实证；不得当事实（运行时回退/告警） |
| `combat.crit.backAttackRate` | unverified | None, None | docs/reverse/combat-skill-damage.md §5.3：背击独立暴击率的数据入口已确认，合成公式未定位 | 未实证；不得当事实（运行时回退/告警） |
| `combat.crit.damageMultiplier` | unverified | None, None | docs/reverse/combat-skill-damage.md §5.3：暴击伤害合成未定位；web 现状 ×1.5 无来源 | 未实证；不得当事实（运行时回退/告警） |
| `combat.crit.rate` | unverified | None, None | docs/reverse/combat-skill-damage.md §5.3：暴击率合成公式未在 DNF.exe 定位；web 现状 28% 是硬编码，不得写成 verified | 未实证；不得当事实（运行时回退/告警） |
| `combat.multiplier.damageBonusPercent` | unverified | None, None | docs/reverse/combat-skill-damage.md §2.4：[damage bonus] 是 .atk 的百分比增量（数据高），其合成公式未定位；字段值由 .atk 直接读取，不由 profile  | 未实证；不得当事实（运行时回退/告警） |
| `combat.multiplier.skillLevelBase` | unverified | None, None | docs/reverse/combat-skill-damage.md §5.3：技能倍率来自 .skl [level info] 第 0/3 列（数据高、组合低）；web 现状 1.65+level*0.13 是自造， | 未实证；不得当事实（运行时回退/告警） |
| `combat.multiplier.skillLevelStep` | unverified | None, None | 同上：等级项系数未定位 | 未实证；不得当事实（运行时回退/告警） |
| `combat.scales.attributeRead` | verified | 10.0 | docs/reverse/combat-skill-damage.md §5.2：flt_10DC9CC=10.0，t2_weaponinfo_ADA240.c 中 [physical attack] 等属性读入 ×10 | 保留（已实证常量） |
| `combat.scales.percent` | verified | 100.0 | docs/reverse/combat-skill-damage.md §5.2：flt_10C99A4=100.0（进度/百分比基准，KEY_FUNCTIONS） | 保留（已实证常量） |
| `combat.scales.skillFlat` | verified | 0.9 | docs/reverse/combat-skill-damage.md §5.2：flt_10DC1C0=0.9（sub_AFC3C0 L876 分支 sub_A51010 * flt_10DC1C0）；数值有地址实证， | 保留（已实证常量） |
| `combat.scales.statusRate` | verified | 0.01 | docs/reverse/combat-skill-damage.md §5.2：flt_10C26DC=0.01（[human active status rate] 千分比→倍率；同时用于受击恢复千分比→秒） | 保留（已实证常量） |
| `combat.variance.horizontal` | verified | 0.9..1.1 | docs/reverse/motion-physics.md §1.1：dbl_10D6538=0.9(0x10D6538) / dbl_10D6540=1.1(0x10D6540)，00507FF0:823-824；击 | 保留（已实证常量） |
| `combat.variance.vertical` | verified | 0.8..1.2 | docs/reverse/motion-physics.md §1.1：dbl_10D6548=0.8(0x10D6548) / dbl_10D6550=1.2(0x10D6550)，00507FF0:805/809；浮 | 保留（已实证常量） |
| `monster.attackSpeed.permilleBase` | verified | 1000 | docs/reverse/monster-dungeon-ai.md §3.1：[attack speed] 注释 1000=100%（动画整体速度），1,135 个 .mob 中 1000 出现 254 次 | 保留（已实证常量） |
| `monster.damage.attackBase` | unverified | None, None | docs/reverse/monster-dungeon-ai.md §2：怪物攻击伤害由 .atk/.skl 驱动并客户端本地计算；web 现状 12+lv×4.5 是自造 | 未实证；不得当事实（运行时回退/告警） |
| `monster.damage.attackPerLevel` | unverified | None, None | 同上 | 未实证；不得当事实（运行时回退/告警） |
| `monster.damage.bossMul` | unverified | None, None | docs/reverse/monster-dungeon-ai.md §6.4：Boss/精英晋升由服务端；web 现状 ×3.8/×1.85 无来源 | 未实证；不得当事实（运行时回退/告警） |
| `monster.damage.championMul` | unverified | None, None | 同上 | 未实证；不得当事实（运行时回退/告警） |
| `monster.damage.difficultyMul` | unverified | None, None | 同上：难度倍率由服务端/难度数据决定，客户端公式未定位 | 未实证；不得当事实（运行时回退/告警） |
| `monster.damage.hpBase` | unverified | None, None | docs/reverse/monster-dungeon-ai.md §2/§3：客户端怪物 HP 由服务端 0:29 下发、`.mob [ability category][HP MAX]` 是倍率；web 现状 (9 | 未实证；不得当事实（运行时回退/告警） |
| `monster.damage.hpPerLevel` | unverified | None, None | 同上：公式未在 EXE 定位 | 未实证；不得当事实（运行时回退/告警） |
| `monster.damage.hpPerLevelSquared` | unverified | None, None | 同上 | 未实证；不得当事实（运行时回退/告警） |
| `monster.hitRecovery.formulaOffsetMs` | unverified | None, None | 同上 | 未实证；不得当事实（运行时回退/告警） |
| `monster.hitRecovery.formulaScale` | unverified | None, None | docs/reverse/monster-dungeon-ai.md §10 U6：怪物是否沿用玩家受击公式（sub_5062F0）未证实；web 现状 520-hitRecovery×0.22 是自造 | 未实证；不得当事实（运行时回退/告警） |
| `monster.moveSpeed.toPxPerSec` | unverified | None, None | docs/reverse/monster-dungeon-ai.md §5.2/§10 U4：PVF 注释单位 px/sec，但 EXE 是否再缩放未定位；t74：.mob 原值写 CCharacterData +0x62C/+0x634（无缩放）、CNAIMonster 复用 setMoveSpeed/setMoveDir（attr/1000）→ 反驳直接 px/s；t73 后该 profile 仅作显式覆盖（A12 unverified → 不覆盖，默认 legacy 包络） | 未实证；不得当事实（运行时回退/告警） |
| `monster.reachPx.melee` | unverified | None, None | docs/reverse/monster-dungeon-ai.md §6.1：攻击判定由 .atk/.ani 攻击框驱动；web 现状 72px 是自造 | 未实证；不得当事实（运行时回退/告警） |
| `monster.reachPx.ranged` | unverified | None, None | 同上：web 现状 180px 是自造 | 未实证；不得当事实（运行时回退/告警） |
| `monster.rhythm.attackDelayFallbackMs` | unverified | None, None | docs/reverse/monster-dungeon-ai.md §3.1：[attack delay] 517 个 .mob 实测 300..7000ms（1500/2000 最常见）；PC 标签缺失时缺省未定位。 | 未实证；不得当事实（运行时回退/告警） |
| `monster.rhythm.cooltimeFallbackMs` | unverified | None, None | docs/reverse/monster-dungeon-ai.md §3.1：[cooltime] 664 个 .mob，每行 ms（与 [attack info] 一一对应，推断）；缺失缺省未定位 | 未实证；不得当事实（运行时回退/告警） |
| `monster.rhythm.destinationChangeTermFallbackMs` | unverified | None, None | docs/reverse/monster-dungeon-ai.md §3.1：[destination change term] 647 个 .mob，100..1e9ms（500/1000 最常见）；PC 缺省未定位 | 未实证；不得当事实（运行时回退/告警） |
| `monster.rhythm.thinkTermFallbackMs` | unverified | None, None | docs/reverse/monster-dungeon-ai.md §3.1：[think term] 648 个 .mob，10..3000ms（中位 500）；PC 缺省未定位 | 未实证；不得当事实（运行时回退/告警） |

### 6.2 ch12.lineA（整体 status=provisional；0 verified / 17 provisional / 4 unverified）

| key | 值 | 等级 | 标记 | 依据（截断） |
|---|---|---|---|---|
| `hitStopRaw` | 60 | unverified | uncertain=true | provisional/工具默认：extract_pack.py:84 的默认字典；A12 全量 .atk（atk.json 3570 文件）中 hit stop/hitstop/hit delay/hit time/h |
| `hitstop` | ticks=0；uncertain=True | unverified | uncertain=true | provisional/未定位：t1 §8.1 未能定位独立顿帧函数；旧 Go 4/4/7 tick 与 TS 2 tick 均无 EXE 出处，不保留。0=不启用独立顿帧；取得 t4 实测后只改 profile 此值（ |
| `decaySwitch` | True | provisional | — | CSafeInt(this+0x2494)!=0 时才启用击退位移与线性减速（t1 §5.2）；字段语义未确认（t1 §11#7），PvE 正常受击默认 true。 |
| `floatRandom` | vertical=0.8..1.2；horizontal=0.9..1.1；enabled=True | provisional | — | 仅配置记录、运行时未消费（待 t20/t4）：t1 §6.2 静态实证区间 dbl_10D6548/550 (0.8~1.2，竖直初速 vz) 与 dbl_10D6538/540 (0.9~1.1，高度参数 v262)； |
| `liftUpVz` | scale=1.0；provisional=True | provisional | provisional=true | provisional/待 t4：浮空初速 vz = .atk [lift up] × scale；真实 vz 来自 .tvmp sub_1FB4D77（静态不可读）。旧 Go 的 1.58 经验系数无 EXE 证据，已 |
| `groundBounce` | enabled=False；factor=0.32；threshold=-180 | unverified | — | Z 轴落地弹跳无 PC 静态证据（t1 §7：0x5075B8 是 X 轴水平 -0.2）；旧 Go 0.32 与 TS 0.28 均作废，默认禁用。 |
| `horizontalBounce` | enabledOnLand=True；provisional=True | provisional | provisional=true | 公式实证：X 轴 vx = trunc(vx × -0.2)（0x5075B8，t1 §7），系数取 engine.hit.bounceFactor。触发条件（phys+0xDC==4、this+0x22F0 标记）静态 |
| `downTicks` | 42 | provisional | provisional=true | provisional/旧值：倒地持续 tick（旧 Go 42/弹跳后 48，无出处）；Go/TS 统一为一个可配置值，待 t4 校准。 |
| `specialReaction3` | enabled=False | provisional | — | reaction=3 ([damage except human]) → sub_56CE30 未反编译（t1 §11#8）；缺省不启用，按 else 分支计算并告警（Go/TS 均不崩）。 |
| `jumpVzFallbackPxPerSec` | 430 | provisional | provisional=true | provisional：[jump power] 取不到时的缺省（.chr 剑士 430；sim.go 旧 fallback 值）；.tvmp sub_1FB4D77 静态不可读，待 t4 动态校准。 |
| `input` | dashTapWindowFrames=16；keys=left=ArrowLeft；right=ArrowRight； | provisional | — | 旧 TS input.ts 键位与双击窗口（MOVE-07 P1：PC 键位由 1:235 配置、t4 未实测；外置以便各版本覆盖，不是 A12 实证） |
| `downFriction` | 0.82 | provisional | — |  |
| `hitGroundedFriction` | 0.92 | provisional | — |  |
| `actionWalkSpeedFactor` | 0.78 | provisional | — |  |
| `droppedItemGravityPxPerSecSq` | 1980 | provisional | provisional=true | provisional：旧 TS 掉落物重力 0.55 px/tick²（×60²=1980 px/s²）换算为统一单位；无 PC 证据（线 B/t20 数据化掉落物物理）。 |
| `projectileGravityPxPerSecSq` | stinger=900；grenade=1512；provisional=True | provisional | provisional=true | provisional：旧 TS 投掷物重力 stinger 0.25 px/tick²(×60²=900)、grenade 0.42 px/tick²(×60²=1512)；投掷物其余水平/垂直单位仍为 px/tick |
| `invuln` | onCharacterLiveMs=2000；grabMs=1500；grabLoopMs=1300；monsterHi | provisional | provisional=true | provisional：旧 TS 硬编码无敌毫秒值（线上复活 2000 / 抓取 1500 / 抓取循环 1300 / 怪物命中玩家 650）；无 PC 证据，外置以便按版本覆盖。 |
| `fallbacks` | hitRecoveryMs=500；hitstunAfterHitMs=320 | provisional | — | 旧 TS 兜底值：.mob [hit recovery] 缺失时 500；受击硬直兜底 320ms（无 PC 证据，登记待 t4/t20 校准；Go 内核用 core.json goblin.hitRecovery 数值 |
| `attackFallbacks` | attack1=reaction=damage；damageBonus=-15；pushAside=30；liftUp= | provisional | — | 线 A 显式回退表：顶层 attack1..3 为剑士，与 core.json swordman.attacks 同值（A12 PVF character/swordman/attackinfo/attack1..3.a |
| `backstep` | recoilVxPerTick=4.4；vzPerTick=4.2；note=provisional：后跳（技能 #16 | unverified | — |  |
| `hitboxes` | playerAttackDepth=92；playerAttackZMin=0；mobHurtHeightDefault | provisional | — | playerAttack1/2Fallback 来自旧 Go sim.go:327-330（attack1/2 .ani 无 0x0F 攻击框，t2 §4 指出可能为武器判定/引擎默认盒，未定位 → provisiona |

---

## 7. 结论：哪些证据不足、不得作为行为语义

1. 高频标记（≥90% 数据行出现）不得作为限制性玩法语义：[fixed] 99.98%、[normal] 98.63%、列6 的 1 占 99.02%、列7 的 1 占 99.89%；列5 的 0 占 97.85%。
2. 证据不足、不得作为 A12 行为语义的条目：.map [monster] 行尾 [fixed]/[normal]/[ratio]（及不存在的 [half]/[immune-*]/[super champion]）、列5/列6/列7/列8、.map [greed]/[type]/[monster specific AI]、.dgn [champion]/[map specification]；.mob [sight]/[vision]/[warlike]/[keep distance with target]/[keep range distance with target]/[intelligence]/[cooltime]/[ai pattern]/[attack kind]；.ai 全部；.atk 大多数辅助字段；.skl [level property]/[shake screen]/[start cool time]/[maintain mp]/[auto cooltime apply]/[pre required skill] 等。
3. 只能以 provisional 方式消费、不得写 verified 的条目：moveSpeed px/s 缩放（toPxPerSec=1.0）、attack delay/think term/destination change term 节拍、attackSpeed ÷scale、hitRecovery 公式、HP/伤害公式（hpBase..attackPerLevel）、reach 72/180、windup/total 220/520、[width] 第2值 depth→halfH、[category] range combat→isRanged、[hit info] 候选、.ani 0x0E/0x0F 框语义、[pathgate pos] 顺序、.dgn [greed] 门位 bit 序（服务端同口径）。
4. 已实证（verified，可作为实现依据）：.map [monster] 列0..列4 与 spawnIndex 行号口径；[boss]→role3/[champion]→role1（Java 服务端同判定）；.map [pathgate pos] 的解析存在性（顺序仅 provisional）；.map [special passive object] 绑定；.dgn [size]/[greed] 门位数据的解析口径（bit 序仅 provisional）；.mob width 第1值/attack speed 1000=100%；.atk [damage reaction] 四值/[push aside]/[lift up]/[damage bonus]/[hit wav] 的字段存在与语义；.skl [level info]/[static data]/[consume mp]/[cool time]/[casting time] 等；etc/ranksysteminfo.etc 的 [rank grade] 99/97/95/81/76/71/66/61 与全 0 时间加成；profile 的 7 个 verified 常量（variance.horizontal/vertical、scales.percent/attributeRead/statusRate/skillFlat、attackSpeed.permilleBase）。
5. PROVISIONAL_FALLBACKS 证据表 89 条全部是回退/登记占位（7 条数值等于实证常量属 verified-fallback；28 条 provisional；54 条 unverified web 自造）；t74 追加 t73 的 5 条 `ext:monster.moveSpeed.*`（provisional、非 PC 事实、待校准：默认 legacy 包络 clamp(moveSpeed/260,0.85,2.1) px/tick × tickHz；toPxPerSec 仅显式覆盖；<=0→0）；t86 追加 t80/t83/t84 的 8 条 `ext:engine.lineA.*`/`ext:monster.attackSpeed.scalePolicy`/`ext:t80.pushAside.*`（provisional、engine const/runtime 登记，非 combat.ts 键；默认不消费、仅显式 opt-in 才用未实证公式；待实证）。缺 profile 系数时才会触发；不得当 A12 事实。
6. .stk（t69 补充 9 条）：全部只能 provisional 或 unverified，无 verified——hp recovery / mp recovery 的 `+`/`%`/aux/target 语义为 t61 明确 provisional 假设（% 当上限百分比、立即全额；t68 已在 consumableEffect.ts:116-145 对 %/+/aux/party 显式告警并登记 ext:consumable.recovery.pctOfMax/auxIgnored/partyTargetAsSelf）；服务端 scripts-ch12/lib/consumable.js:76-89 把第 3 数命名 durationMs（时长），与『立即全额』冲突。cool time / cooltime group 为 provisional（服务端 consumable.js 同名字段消费）；usable job / stackable type / minimum level 为 ≥90% 文件出现的高频字段（provisional，不得作限制性玩法语义；服务端 1:47 权威）；stack limit 仅显示/诊断（服务端 inventory.js 权威）；usable period 为 unverified（服务端无消费、语义未实证）。CONSUMABLE_FALLBACK_RATE=0.35 为 provisional 自造回退值（consumableEffect.ts:72,158-169，未入 PROVISIONAL_FALLBACKS——由 t67/t68 处理）；消费方必须告警。
7. 本审计只读：不改产品源码/测试/dist/Java/脚本行为，不改已冻结 docs；只新增 docs/audit/pvf-semantics-evidence.{md,json}，统计脚本在 %TEMP%/t56_audit（不入库）。t69 仅修改 docs/audit/**（JSON 增量 9 条 + 计数同步、MD 增量更新）并新增 docs/verify/line-b/t69-stk-evidence.md。

### 7.1 防复发规则（建议 t58 规范/门禁采用）

1. **高频规则**：任何标记/列值在同类行中 ≥90% 出现（如 [fixed] 99.98%、[normal] 98.63%、列6/7=1）一律视为模板/格式常量，**禁止**作为限制性玩法语义（移动/追击/攻击/开启/禁用）。
2. **证据等级门禁**：`unverified`/`unknown` 的字段若被 `consumedAsBehavior` 消费 → 必须带告警且以 `provisional` 登记；写进文档/验收时不得称为 A12 事实或 verified。
3. **未实证即禁止自造语义**：像 `[fixed]`→不追击、`[hit info]` 首值→攻击距离、`[category] range combat`→isRanged、`HP MAX/100`→血量缩放、`[width]` 第 2 值→受击纵深，都必须在代码注释、类型与文档中标注「未实证」，并进入回归测试。
4. **服务端权威字段不在客户端重算**：Boss/精英 role（0:29）、Boss 房坐标（0:28）、房间/门（服务端 0:29/48 校验）不以 `.map [type]`/`[greed]`/`.dgn [champion]` 本地重判。
5. **换 PVF 兼容**：统计脚本以 PVF 为输入，换 PVF 后重新跑一遍，标记出现/消失（如本 PVF 无 [half]/[immune-*]/[super champion]/[hit stop]）不得硬编码为存在。
6. **先动态校准再升级等级**：`[move speed]` 缩放、`[attack delay]`、`[think term]`、`.ani` 0x0E/0x0F 框、`.ai` 条件枚举等只能通过 Frida/录屏/调试器校准后再从 provisional 升 verified（t3 §10、t1/t4 建议）。

---

## 8. 方法与限制

- PVF 统计为全量（.map/.dgn/.mob/.atk/.skl/.chr/.ai/.etc），`.ani` 为 400 个随机抽样（种子 20270101）；统计脚本只读、写 `%TEMP%/t56_audit/`。
- Web 消费点来自 grep `web-client/src` 全量 + 逐文件阅读（`mapParser.ts`、`pvfCatalog.ts`、`mobParser.ts`、`atkParser.ts`、`sklParser.ts`、`chrParser.ts`、`aniParser.ts`、`pvfFormat.ts`、`monsterAi.ts`、`battleTiming.ts`、`dungeonEngine.ts`、`combat.ts`、`protocol/rankConfig.ts` 等）；行号为当前工作区快照（2027-01-01 14:xx）。
- 本审计未改产品源码/测试/Java/脚本，不改冻结文档；如后续改造修改了消费点，需重跑 `fallback_refs.py` 并更新行号。
- t69 增量（2027-01-01 16:38）：原 131 条逐字段未改（`%TEMP%/t69_audit/verify_diff.json`：`oldEntriesUnchangedFieldByField=true`、`changedTopLevelKeys=[conclusions, entries, extensions, highFrequency, method, scope, summary, updatedAt, updatedBy]`）；新增 `.stk` 域 9 条，统计全量 6,710 个 `.stk`（≤40KB 6,704）。行号为 t68 并行快照（consumableEffect.ts 16:28 版），后续若再改代码需复核行号。
- 已知限制：`[HP MAX]` 等 `[ability category]` 取值未做全量分布统计（t3 §3.1 有样例）；`.ai` 条件→CNRDAIThink 枚举映射静态不可读（t3 U1/U2）；`.ani` 0x0E/0x0F 框语义与激活函数未逐项实证（t1/t3）；`[hit info]` 两数值含义未确认（t3 U5）。

---

*本文件由 t56 自动生成（`%TEMP%/t56_audit/gen_md.py` 读取 `docs/audit/pvf-semantics-evidence.json`）；只读审计产出，未修改产品源码。*
