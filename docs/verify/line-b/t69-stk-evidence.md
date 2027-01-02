# t69 验证记录：证据表补 `.stk` 域 9 条条目（BF-R4-02 数据侧）

> 任务：t69 · 执行者：reverse-ai · 日期：2027-01-01 16:45（Asia/Shanghai）
> 触发：t63 复审 `docs/review/battle-feel/round-4.md` **BF-R4-02（medium）** — 权威证据表 `docs/audit/pvf-semantics-evidence.json`（131 条）没有 `.stk` 域，t61/t62 新增的消耗品解析/消费字段无实证等级登记，门禁对 E-13 语义零覆盖。
> 本任务只做**证据表数据侧**：产品/告警修复由 t68（web-engineer-1）、门禁规则与源文件清单由 t67（architect）、CE 标注由 test-engineer 负责。**未改**产品源码 / 测试 / 门禁脚本 / dist / Java 脚本。

---

## 1. 写范围与交付物

| 文件 | 变更 | 大小 / sha256 |
|---|---|---|
| `docs/audit/pvf-semantics-evidence.json` | 增量：追加 9 条 `.stk` 条目 + 计数同步（原 131 条逐字段未改） | 248,760 B；`28cbf0e3bd005ebb…c7ef` |
| `docs/audit/pvf-semantics-evidence.md` | 锚点式增量：§0 计数、§0.1 追加 HR-9、§2 域表、§3 新增 `.stk` 表、§4.1/§4.2 追加行、§7 第 6 条、§8，头部 t69 说明 | 120,418 B / 620 行；`d5ca42905e3aa77e…0a20` |
| `docs/verify/line-b/t69-stk-evidence.md` | 本记录（新增） | — |
| `docs/verify/line-b/evidence/t69-final-verify.json` | 终检脚本输出（新增，1,510 B） | 校验断言与哈希 |
| `docs/verify/line-b/evidence/t69-evidence-diff.json` | 前后计数 diff（新增，1,447 B） | 131→140、等级/风险/域/高频 |
| `docs/verify/line-b/evidence/t69-stk-stats.json` | 真实 `Script.pvf` 全量 `.stk` 统计（新增，12,285 B） | 9 字段分布 + 样例 |

**未改**：`docs/audit/unverified-semantics-misuse.md`、`docs/audit/web-current-state.md`、任何产品源码 / 测试 / `web-client/scripts/audit/*` / dist / Java / `docs/reverse|compare|design|test`。统计与生成脚本留在 `%TEMP%/t69_audit/`（不入库，可复现）。

---

## 2. 新增 9 条 `.stk` 域条目

全部**无 verified**（忠实 t61/t63，未凑数）：`.stk` 恢复语义 `+`/`%`/aux/target 只是 t61 的 provisional 假设，服务端把第 3 数命名 `durationMs` 与之相反。

| # | id | PVF 标签 / 字段 | 等级 | 独立源 | 行为消费 | 高频 | risk | coverage present/total | identifiers | prohibitedPatterns |
|---|---|---|---|---|---:|---|---:|---|---|---|
| 1 | `stk.hp_recovery` | `[hp recovery]` → `hpRecovery`(op/value/aux/target) | provisional | 1 | **true** | no | **high** | 161 / 6,710（2.40%） | `hpRecovery`,`hpFlat`,`hpRatePermille` | provisional-as-verified, silent-unverified-recovery, restrict-gameplay |
| 2 | `stk.mp_recovery` | `[mp recovery]` → `mpRecovery` | provisional | 1 | **true** | no | **high** | 150 / 6,710（2.24%） | `mpRecovery`,`mpFlat`,`mpRatePermille` | 同上 |
| 3 | `stk.cool_time` | `[cool time]` → `coolTimeMs` | provisional | 2 | false（诊断/显示） | no | medium | 1,290 / 6,710（19.23%） | `coolTimeMs`,`src.coolTimeMs` | restrict-cooldown-without-verified, restrict-gameplay |
| 4 | `stk.cooltime_group` | `[cooltime group]` → `coolTimeGroup` | provisional | 2 | false（诊断） | no | medium | 503 / 6,710（7.50%） | `coolTimeGroup`,`src.coolTimeGroup` | restrict-cooldown-group-without-verified, restrict-gameplay |
| 5 | `stk.usable_period` | `[usable period]` → `usablePeriod`（原值） | **unverified** | 1 | false（诊断） | no | medium | 154 / 6,710（2.30%） | `usablePeriod`,`src.usablePeriod` | unverified-time-interpretation, restrict-by-unverified-period, restrict-gameplay |
| 6 | `stk.usable_job` | `[usable job]` → `usableJobs` | provisional | 1 | false（显示/诊断） | **yes** | medium | 6,709 / 6,710（99.99%） | `usableJobs`,`src.usableJobs` | restrict-use-by-job-in-web, restrict-gameplay |
| 7 | `stk.stack_limit` | `[stack limit]` → `stackLimit` | provisional | 2 | false（显示/诊断） | no | low | 1,829 / 6,710（27.26%） | `stackLimit`,`src.stackLimit` | restrict-stack-in-web, restrict-gameplay |
| 8 | `stk.minimum_level` | `[minimum level]` → `minimumLevel` | provisional | 2 | false（诊断） | **yes** | medium | 6,339 / 6,710（94.47%） | `minimumLevel`,`src.minimumLevel` | restrict-use-by-level-in-web, restrict-gameplay |
| 9 | `stk.stackable_type` | `[stackable type]` → `stackableType`/`stackableTypeCode` | provisional | 2 | false（仅解析，web.consume=[]） | **yes** | medium | 6,709 / 6,710（99.99%） | `stackableType`,`stackableTypeCode` | restrict-use-by-type-in-web, restrict-gameplay |

每条字段齐备（t56 现有形态 + t58 规范/门禁字段）：
`id, namespace('.stk'), domain('.stk'), kind('pvf-tag'), name, where, pvf{source,tag,occurrences,files,分布,样例}, web{parse,consume}, evidenceLevel, independentSources, evidenceSources, sources, coverage{present,total,ratio,source}, identifiers, prohibitedPatterns, consumedAsBehavior, risk, recommendation, notes, note, highFrequency, updatedBy`。
（`evidenceSources`=`sources` 同内容，`note`=`notes` 同内容，兼容 t56 与门禁两种读法。）

### 2.1 真实 `Script.pvf` 全量 `.stk` 统计（t69，独立复核 t61/t63）

`stackable/stackable.lst` 9,587 条 id→stk；`.stk` **6,710** 个（≤40KB 6,704）；**0 读取失败 / 0 抛错**（脚本 `%TEMP%/t69_audit/stk_stats.py`）。

| 标签 | 行数 | 文件数 | 分布（top）+ 样例 |
|---|---:|---:|---|
| `[hp recovery]` | 161 | 161 | op `+`49/`%`112；aux 1000×119、5000×15、3000×15、2000×6、10000×2…；**aux≠1000 42**；target myself 160/party 1；值 3..3700，负值 0；样例 `stackable/susia_beer.stk`：``[hp recovery] `+` 90 1000 `myself` `` |
| `[mp recovery]` | 150 | 150 | op `+`35/`%`115；aux 1000×109、3000×15、5000×14、2000×6…；**aux≠1000 41**；target myself 148/party 2；值 -1100..3000，负值 1 行；样例 `stackable/plant_lamihwaleaf.stk`：``[mp recovery] `+` 70 1000 `myself` `` |
| `[cool time]` | 1,296 | 1,290 | 10000×533、1000×380、1500×99、1800000×69、900000×41、300000×19、5000×19、3600000×15… |
| `[cooltime group]` | 508 | 503 | 10×147、100×76、99×74、2×54、0×46、1×35、3×22、4×13… |
| `[usable period]` | 154 | 154 | 3×138、7×6、2×4、21×2、16×2、15×1、60×1 |
| `[usable job]` | 6,709 | 6,709 | all×6527、fighter×39、swordman×39、gunner×36、mage×35、priest×28、thief×12、at gunner×2 |
| `[stack limit]` | 1,829 | 1,829 | 1000×1399、1×297、100×101、10×16、50×4、20×3、1000000000×2… |
| `[minimum level]` | 6,339 | 6,339 | 1×4466、39×201、34×183、24×125、29×124、44×121、59×121、54×100… |
| `[stackable type]` | 6,709 | 6,709 | recipe×1966、cera package×822、waste×694、material×547、quest×538、avatar emblem×522、booster×410、upgradable legacy×317… 16 类 |

汇总：`%` **227/316**（hp 112 + mp 115）；aux≠1000 **83 行**（42+41）；party **3 行**（1+2）——与 t63 独立探针一致（`round-4.md:146`）。
（未列为 9 条但实测存在：`[cooltime maintenance]` 102/102、`[effect maintenance]` 108/108、`[active status recovery]` 少量；t61 仅原样解析，未做语义/等级登记。）

---

## 3. 等级依据（为什么没有 verified）

- **t61 数据侧**：`docs/impl/line-b-data-ai.md §13.4`；`web-client/src/data-pvf/stackableParser.ts:1-12`（头部明写「全部语义未逐项实证，只如实解析」）、`:262-279`（`computeStackableRecoveryDelta` 对 `%` 明确标注 provisional 假设 + 告警）。`stackableParser.ts` 接口：`hpRecovery` :72、`mpRecovery` :73、`stackLimit` :63、`minimumLevel` :64、`usablePeriod` :66、`coolTimeMs` :67-68、`coolTimeGroup` :69、`usableJobs` :75、`stackableType/Code` :55-56。
- **t63 复审**：`docs/review/battle-feel/round-4.md` BF-R4-01（high，恢复语义未告警）/ BF-R4-02（medium，本任务）/ §4.1。
- **服务端对照**：`src/main/resources/scripts-ch12/lib/consumable.js:49-52`（仅 `[waste]`/`[throw]` 可用）、`:58` minLevel、`:59` coolTime、`:60` coolGroup、`:76-89`（`effects()` 把第 3 数命名 `durationMs` → 与「立即全额恢复」冲突）、`:117-118` 等级校验、`:163` 冷却 key、`:169` `now + coolTime`；`inventory.js:519-523,656`（stackLimit 缺省 1000000、夹 `LIMIT.COUNT`）；`lottery.js:79,83`、`compound.js:22`、`upgrade.js:288`、`1_32_USE_ETC_ITEM.js:122`。**grep 无** `[usable job]` / `[usable period]` 消费（`cashshop.js:173-174` 的 `[package data include usable period]` 是礼包另一语义）。
- **t68 并行现状**（`web-client/src/data/consumableEffect.ts`，16:28 版）：`CONSUMABLE_FALLBACK_RATE=0.35`（:72）；`resolveConsumableRecover` :116-145 对 `%`/`+`/aux/party 产 provisional 告警 + 登记 `ext:consumable.recovery.pctOfMax`/`auxIgnored`/`partyTargetAsSelf`；`:147-148` `healHp=round(flat+max×permille/1000)`；`:186-213` `consumableValuesFromPvf`；`:271-300` `describeStackableGates`（只产出诊断串，不拦截）。`main.ts:1125-1141` 调 `resolveConsumableValues`→`resolveStackableAck` 并 `console.warn` 去重；`pvfTooltip.ts:612,613,662-668,1379,1381-1382` 显示字段。
- **t58 规范**：`docs/design/unverified-semantics-policy.md §2/§3` — verified 需 ≥2 条独立证据、同名统计不算第二条；provisional 仅允许显式回退+去重告警+登记；unverified 仅解析/诊断；高频（≥90%）不得作限制性玩法语义。

判定：hp/mp 只有「存在性 + 单一 provisional 公式假设」，服务端命名还相反 → **provisional**（独立源 1）；cool_time/cooltime_group/stack_limit/minimum_level/stackable_type 有服务端同名脚本消费或双来源 → 仍只能 **provisional**（独立源 2，因为字段语义未在 PC 侧逐项实证）；usable_period 服务端无消费、语义未实证 → **unverified**。

---

## 4. 前后计数（`%TEMP%/t69_audit/verify_diff.json` → 已存 `evidence/t69-evidence-diff.json`）

| 指标 | 前（t56） | 后（t69） |
|---|---|---|
| entries | 131 | **140** |
| byLevel | verified 79 / provisional 22 / unverified 18 / unknown 12 | **verified 79 / provisional 30 / unverified 19 / unknown 12** |
| byRisk | high 8 / medium 28 / low 95 | **high 10 / medium 34 / low 96** |
| byDomain | 12 个域 | 12 个不变 + **`.stk`: 9** |
| highFrequency | 5 | **8**（+3 `.stk` 高频字段） |
| scope | 无 stk | **`stkFiles`: 6710** |

**旧 131 条逐字段未改**：`oldEntriesDeepEqualPrefix=true`、`oldEntriesUnchangedFieldByField=true`（`entries[:131] == orig.entries` 且字段名集合一致）。
顶层变化仅：旧键 `entries, summary, scope, highFrequency, conclusions, method` 被同步（其中 scope 只 +`stkFiles`、highFrequency 只 +`stkFields`、method 只 +`t69`、conclusions 前 6 条原样+第 7 条新增）；新增键 `extensions, updatedAt, updatedBy`。`provisionalFallbacks`(76)、`profile`、`gradeDefinitions`、`date` 等原样。

---

## 5. 校验命令与结果

| 命令 | 结果 |
|---|---|
| `python -B %TEMP%\t69_audit\add_stk_evidence.py` | 写入 JSON；打印 old 131→new 140、等级/风险/域/高频前后值、`oldEntriesDeepEqualPrefix=true`、`newEntryIds` 9 个 |
| `python -B %TEMP%\t69_audit\update_md_t69.py` | `MD updated; reps=11; bytes=119582; lines=619`（锚点全部唯一命中） |
| `python -B %TEMP%\t69_audit\append_hr9.py` | §0.1 追加 HR-9（`.stk` 恢复语义被消费，P1）；620 行 / 120,418 B |
| `python -B %TEMP%\t69_audit\final_verify.py` | **ALL CHECKS PASSED**：entries=140；旧 131 条 deep equal + 字段名一致；9 条必填 22 字段齐全；namespace/domain=.stk、kind=pvf-tag；`evidenceSources==sources`、`note==notes`；等级 ∈ {provisional, unverified}；coverage 重算 `ratio==present/total` 且 total=6710；summary 与条目重算一致；scope/highFrequency/method 细化断言；provisionalFallbacks/profile/gradeDefinitions 未动；MD 计数一致；哈希 |
| `node web-client/scripts/audit/scan-unverified-semantics.mjs --out %TEMP%\t69_audit\gate_after_t69.json` | **exit=0**；`evidenceFile=docs/audit/pvf-semantics-evidence.json`；summary `blockers 0 / warnings 13 / infos 89 / consumedSemantics 319`；已能读新表并命中 `stk.cool_time`（详见 §6 缺口） |
| `git status --short -- docs/audit docs/verify/line-b` | 仅 `docs/audit/`、`docs/verify/line-b/` 为新增（untracked，含他人既有产物）；未触碰产品源码 |

终检哈希：JSON `28cbf0e3bd005ebb49addaba1db7b8c99bc760b53ace493e11b6f2249f08c7ef`；MD `d5ca42905e3aa77e247e46bc2b9cb9a85f9b77b2507cce7448942d8e48f20a`。

---

## 6. 对门禁 `loadEvidence` 的兼容说明（t67 适配依据）

门禁 `web-client/scripts/audit/scan-unverified-semantics.mjs`（当前仍是 14:36:52 版）`loadEvidence`（:126-178）已能直接读新条目，无需改证据表：

- 默认优先读 `docs/audit/pvf-semantics-evidence.json` 的 `data.entries` → 现在 140 条。
- `name = e.name ?? e.tag ?? e.field ?? e.symbol ?? e.id`（去首尾 `[]`）；**新条目的 `name` 带中文与 `[tag]`（与 t56 现有条目风格一致），所以门禁匹配必须走 `identifiers`**（新条目均已提供数组；`e.identifiers` 优先于 `KNOWN_IDENTIFIERS` 回退），不要按 `name` 匹配。
- `level = e.evidenceLevel`；`coverage` 对象取 `ratio`（新条目已给 `ratio/present/total/source`，=0.023994/0.022355/0.19225/0.074963/0.022951/0.999851/0.272578/0.944709/0.999851）。
- `sources`、`prohibitedPatterns`、`note`、`independentSources`、`kind`、`where` 均是门禁认识的字段；`namespace` 为附加字段。
- 本轮只读实测：门禁已加载 140 条并命中 `stk.cool_time` → `web-client/src/dungeonEngine.ts:2305`（`coolTimeMs`，**技能**的同名赋值，不是 `.stk` 消费）。说明当前 `DEFAULT_SRC_FILES`（:36-43：dungeonEngine / battleTiming / combat / monsterAi / mapParser / mobParser）**不含** `web-client/src/data/consumableEffect.ts`、`data-pvf/stackableParser.ts`、`data-pvf/stackableLoader.ts`，所以 `.stk` 解析/消费点目前仍扫不到。

### t67（门禁）待办

1. `DEFAULT_SRC_FILES` 增补 `web-client/src/data/consumableEffect.ts`、`web-client/src/data-pvf/stackableParser.ts`（如需 `stackableLoader.ts` 的 `loadStackable/peekStackable` 也可加），使 E-13 消费点进入扫描。
2. 注意 `coolTimeMs`/`stackLimit`/`minimumLevel`/`usableJobs` 等 identifier 在技能/背包/其它模块存在**同名**命中（如 `dungeonEngine.ts:2305`），建议匹配时限定 `.stk` 上下文或用更具体的 identifier（新条目已带 `src.coolTimeMs` 形式，可在门禁侧按证据来源文件限定消费文件）。
3. **R2 高频规则**：新条目 `stk.usable_job`、`stk.minimum_level`、`stk.stackable_type` 标了 `highFrequency=true` 且 `prohibitedPatterns` 含 `restrict-*` 前缀。当前代码这三处**仅诊断/显示不拦截**（`describeStackableGates` 输出诊断串、tooltip 显示），故 context 应为 `diagnostic` 而非 `restrictive`；若门禁把它们误判为 restrictive，会按 R2（:317-324）出 blocker。建议对 `prohibitedPatterns` 的 `restrict-*` 语义按「禁止的玩法用法」理解，而不是「已发生的限制」。
4. `CONSUMABLE_FALLBACK_RATE = 0.35`（`consumableEffect.ts:72`，provisional 自造回退，未入 `PROVISIONAL_FALLBACKS`）应由 t67/t68 登记回退键（如 `ext:consumable.recovery.fallbackRate`），并把 `consumableEffect.ts` 纳入门禁 B 项扫描；否则 0.35 仍是绕过回退表的自造值。
5. 可选：证据表条目已含 `coverage.source`（指向 `%TEMP%/t69_audit/stk_stats.json`），如门禁要展示覆盖率，可直接引用。

### t68（产品侧，已做/待对齐）

- 已在 `consumableEffect.ts:116-145` 对 `%`/`+`/aux/target=party 加 provisional 告警，登记键 `ext:consumable.recovery.pctOfMax`/`auxIgnored`/`partyTargetAsSelf` —— 与证据表 `stk.hp_recovery`/`stk.mp_recovery` 的 `recommendation`/`notes` 一致。
- 仍待：`0.35` 回退键登记（与 t67 协同）；`usable period`/`usable job` 保持仅诊断/显示、不拦截；`stackable_type` 无 Web 消费（仅解析）与证据表 `web.consume=[]` 对齐。
- 行号为 t68 16:28 版快照；后续若再改 `consumableEffect.ts`/`main.ts`，请复核本记录引用行号（`main.ts` 实际 1125-1141、`consumableEffect.ts` 193-212/147-148/116-145/271-300 等），证据表内 `web.parse/consume` 行号同需更新。

---

## 7. MD 更新位置

- 头部：`- **更新（t69，2027-01-01 16:38，reverse-ai）**` 一行。
- §0 计数：条目 140 / 风险 10-34-96 / 高频 8 项（.map 5 + .stk 3）。
- §0.1：追加 **HR-9**（`.stk` 恢复语义在 provisional 名义下实际参与 HP/MP 恢复，t68 已加告警）。
- §2：域表新增 `.stk` 行（6,710/≤40KB 6,704；9 字段频次；0 失败/0 抛错）；复现脚本补 `stk_stats.py`/`add_stk_evidence.py`/`update_md_t69.py`。
- §3：新增 `### .stk 消耗品字段（9 条）`（字段→id→等级速查表 + 服务端/Web 消费列 + 高频注记 + `[cooltime maintenance]`/`[effect maintenance]`/0.35 附注）。
- §4.1：追加 `stk.hp_recovery`、`stk.mp_recovery` 两行（provisional，被当行为消费）；§4.2：追加其余 6 条仅诊断/显示/仅解析行。
- §7：第 6 条（`.stk` 结论，来自 JSON conclusions[6]），原第 6 条顺延为第 7 条并加 t69 写范围说明；§8：追加 t69 增量说明（旧 131 条未改、changedTopLevelKeys、行号快照）。

---

## 8. 限制与不确定

- **大小过滤口径差**：t61 文档口径 6,696（≤40KB）/ t63 探针 6,703，与本次全量 6,710 / ≤40KB 6,704 的差异仅来自大小过滤（`entries.length<=40960`）与读取器口径，不影响标签计数（hp 161 / mp 150 / aux≠1000 83 / party 3 / `%` 227 与 t63 完全一致）。
- **语义不确定（provisional/unverified 原因）**：hp/mp 的 `%` 是「上限百分比、立即全额」还是「时长」未实证（服务端命名 `durationMs` 与之冲突）；aux 第 3 数语义未实证（83 行 ≠1000）；target=party 3 行的组队语义未实证。`usablePeriod` 原值语义完全未实证（专业/疲劳药水 `15` 等）。
- **高频判定口径**：本次为 `.stk` 文件占比（present/6710），与 `.map` 行占比不同口径；三项 `.stk` 高频当前均不用于限制，仅登记 + 提示。
- **门禁未适配前**：`DEFAULT_SRC_FILES` 不含 consumable 三文件，B 项（回退 0.35）与 A 项（.stk 消费）尚不完整；本任务未改门禁脚本（t67 范围）。
- **行号快照**：记录与证据表中的 `consumableEffect.ts`/`main.ts`/`pvfTooltip.ts` 行号为 2027-01-01 16:2x–16:45 的源码快照，t68 并行期间仍在变动，最终以合并后代码为准并复核。
- 未改冻结文档与产品源码；仅 `docs/audit/**`（JSON + MD）与 `docs/verify/line-b/**` 新增/更新。
