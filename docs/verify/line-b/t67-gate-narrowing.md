# t67 门禁规则收窄与 t56/t69 权威证据表适配（验证记录）

> 任务：t67（architect，attempt 1，`1e6f9923-e208-4c2c-84fe-432bc83df0c8`）。写范围：`web-client/scripts/audit/**`、`docs/verify/line-b/**`、`docs/design/unverified-semantics-policy.md`、`docs/review/checklists/unverified-semantics.md`、`docs/design/web-parity-plan.md`（§9 #16 期望态；t11 verdict 不变）。**未改产品源码、`web-client/tests/**`、验收脚本、dist、Java、game-files/ch12。**
>
> 背景：t63 复审（`docs/review/battle-feel/round-4.md`）BF-R4-03 medium（门禁/自检按种子表 schema 写断言，但默认读 t56 权威表；`--demo t49` 丢 R2、缺 coverage）与 BF-R4-02（`DEFAULT_SRC_FILES` 缺 t61/t62 新增文件）；另有 12~13 条 `map.type` import 误报等 R3 噪声。本记录给出收窄前后计数、被忽略命中清单、规则与证据表适配说明、复跑命令与退出码。

## 1. 结论

- **规则收窄完成、真实检测保留**：不删检查项、不降等级、不用文件/行白名单；只收窄「非消费位置」的同名/关键字命中。收窄后 t56 权威表实跑：`blockers=0、warnings=0、infos=18`，**`--strict` exit 0**（t66 已完成 B-01 后）。
- **t56/t69 权威表适配完成**（R2 恢复）：默认 `--demo t49` 读 `docs/audit/pvf-semantics-evidence.json`（140 条，含 9 条 `.stk`），`t49.verdict=BLOCKED、exitCode=2`、**R1+R2 双报**，`coveragePercent=99.98`（来源 `highFrequency.flags`：16,219 / 16,222 行含 `[fixed]`），`prohibitedPatterns=[restrict-movement, restrict-attack, gameplay-modifier]`；`t55.verdict=PASS`、exit 0。种子表 `--evidence docs/design/examples/pvf-semantics-evidence.json --demo t49` 行为不退化（BLOCKED exit 2、R1+R2、99.98%、t55 PASS）。
- **BF-R4-02 完成**：`DEFAULT_SRC_FILES`/`DEFAULT_SCAN_FILES` 纳入 `web-client/src/data/consumableEffect.ts`、`web-client/src/data-pvf/stackableParser.ts`、`web-client/src/data-pvf/stackableLoader.ts`；t68 的 `ext:consumable.recovery.{pctOfMax,auxIgnored,partyTargetAsSelf,fallbackRate35}` 4 键（回退表 127 键）被 B 项识别，4 键均为 `reference`（告警文案里出现键名），无 R4。
- **自检 11/11 通过**（原 6 项 + 新增 5 项 t67：import/类型/字符串/对象键不误报、真实读取仍报 R3 且 `--strict` 2、`.stk` 按证据 web 范围限制且诊断 `parts.push` 不误报、权威表演示 R1+R2、种子表演示不退化）。
- **真实项未放行**：t66 完成前的 3 条 R4（`dungeonEngine.ts` 原 4740-4742 直读 `PROVISIONAL_FALLBACKS` 的 `ext:monster.moveSpeed.yScale` / `ext:monster.attack.moveStopDxPx` / `ext:monster.attack.moveStopDyPx`，t57 B-01）在收窄规则下**照常报 warning**（由 t66 修复，t67 未豁免、未加白名单）；t67 自检「真实读取……仍报 R3 warning（--strict 返回 2）」证明门槛未被削弱。

## 2. 快照与计数

时间均为 2027-01-01（Asia/Shanghai）。`evidenceFile` 除种子表两行外均为 `docs/audit/pvf-semantics-evidence.json`。

| 快照 | 时点 / 来源 | blockers | warnings | infos | consumed | fallbacks | fallbackConsumed | codeMagic | commentMagic | `--strict` |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 收窄前（t56 表 + t61 字节） | 16:03 预研，`%TEMP%/t67-precheck-report.json` | 0 | 15 | 80 | 306 | 79 | 37 | 447 | 230 | 2 |
| 收窄前（t68+t69，t66 未完成） | 16:48 预演，`%TEMP%/t67-afterdeps.json` | 0 | 13 | 89 | 320 | 127 | 38 | 480 | 253 | 2 |
| **收窄后（t65/t66/t68/t69 完成）** | **17:21 正式报告** `web-client/scripts/audit/reports/unverified-semantics-report.json`（467,485 B） | **0** | **0** | **18** | **75** | **127** | **38** | **535** | **293** | **0** |
| 收窄后（种子表，对照） | 17:21 `docs/verify/line-b/evidence/t67-seed-scan.json` | 0 | 0 | 93 | 115 | 127 | 38 | 535 | 293 | — |

说明：
- 16:03 预研时 `fallbacks=79`（t56/t61 时 combat.ts 键数 79；t68 扩至 127）。
- 16:48 的 13 条 warning 全部是 `semanticId=map.type`（t56 条目 `name=[type]` → 推断 identifier `type` → 命中 `import type`），行：`dungeonEngine.ts:6,28,29,54,56,75,76,78`（8）、`data/battleTiming.ts:11,14`（2）、`data-pvf/combat.ts:10`（1）、`data-pvf/monsterAi.ts:10,11`（2）。captain 口径中的「12 条」未含 `battleTiming.ts:14`（亦是 import 行，t68 后新增/漂移），13 条均为 import 语句行。
- 16:03 的 15 条 warning = 上述 12 条 `map.type` import 行（当时 `battleTiming.ts:14` 尚未出现）+ 3 条真实 R4（`dungeonEngine.ts:4740-4742`）。
- 收窄后 `infos=18`：`INFO-fallback-key-not-in-evidence` 16、`INFO-fallback-keys-with-no-static-consumer` 1、`INFO-magic-numbers-summary` 1。16 条未登记键 = t65/t66 新增的 `ext:*` 键（`ext:combat.crit.backAttackRate.keepMainRate`、`ext:monster.damage.hpMaxMultiplierIgnored`、`ext:monster.damage.hpMaxMultiplierScale`、`ext:consumable.recovery.*` 4 键、`ext:monster.attack.aniHitFrameStartMs`、`ext:monster.attack.aniHitFallbackHalfTotal`、`ext:monster.reachPx.aniScale`、`ext:monster.attack.aniReachCandidate`、`ext:combat.skillMultiplier.levelInfoRow`、`ext:combat.skillSeries.twoValueInterpolation`、`ext:combat.skillSeries.maxLevelMissing`、`ext:player.melee.verticalTolerancePx`、`ext:physics.playerHurtFeedback` 等）；旧 76 个回退键已由 t56 顶层 `provisionalFallbacks.entries[].path` 逐键登记（`registeredBy='provisionalFallbacks.entries'`），故 info 从 87/89 降至 16（无消费者键数 36、magic 汇总随新文件纳入而变为 535/293）。
- 收窄后 `consumedSemantics=75` 的上下文构成：`parse-definition 26 / diagnostic 16 / assignment 11 / read 22`（read 22 条 = `map.monster.boss` 的 `isBoss` 10 条 [dungeonEngine] + `stk.hp_recovery`/`stk.mp_recovery` 在 `consumableEffect.ts` 的 12 条；等级为 verified/provisional，不产生 R3）。无 `restrictive` 上下文。

## 3. 被忽略的命中（收窄后 `ignoredHits=341`；全量见报告 JSON）

`ignoredHits` 每条含 `{semanticId, semantic, identifier, file, line, reason, snippet}`；`ignoredSummary` 按「semanticId｜reason」聚合。**忽略项不参与 R1–R4 判定**，但保留在报告中供复审抽查（不是删除命中）。

| reason | 条数 | 说明 / 典型来源 |
|---|---:|---|
| 字符串字面量命中（已抹空字符串内容） | 229 | 标识符匹配改用去注释+抹字符串内容的 code 视图。典型：`map.passive_object` 125（`dungeonEngine.ts` 内 `'passiveobject/character/.../*.ani'` 路径字面量）、`skl.cool_time` 11、`mob.cooltime` 7、`mob.sight` 6、`mob.attack_info` 6、`skl.level_info` 6、`mob.attack_motion` 5、`stk.hp_recovery`/`stk.mp_recovery` 各 4（告警文案里的 `hpFlat` 等）、`mob.think_term`/`mob.vision` 各 4 等。t58 旧口径的 `map.passive_object` 117 条 read 全部属于此类。 |
| 非读取出现（对象属性键/类型位置/类型断言/泛型/profile 配置链/内置成员属性同名） | 70 | 逐出现位置判定 `isReadOccurrence`。典型：`dgn.size` 31（dungeonEngine 渲染参数 `{ size: 11, ... }` 等对象键/属性）、`mob.level` 11、`atk.damage` 10、`map.type` 非 import 6（见下）、`stk.*` 字段接口/类型位置 17、`mob.width`/`mob.depth`/`mob.sight` 等；`dungeonEngine.ts:4349/4350/4472/4473` 的 `this.profile.lineA.hitstop.ticks`（profile 配置链同名 `hitstop`）。 |
| import/export 语句中的 TS 关键字（非语义标识符） | 35 | `map.type` 的 `type` 关键字位于 import/export 语句块（含多行 `import type {`、`import { type X }` 续行、`export type {` 等）：`dungeonEngine.ts:6,26,28,29,55,57,60-68,74,76,77,79,98-101`（23）、`battleTiming.ts:11`（1）、`combat.ts:10`（1）、`monsterAi.ts:10,11`（2）、`mobParser.ts:7,22,23`（3）、`stackableParser.ts:13,26,27`（3）、`stackableLoader.ts:8,9`（2）。 |
| TS 关键字（非语义标识符） | 6 | `map.type` 的 `type` 出现在 `export type CoefSource = ...`（combat.ts:175）、`export type MonsterState = ...`（monsterAi.ts:13）、类型词表/字符串 `'attach type'`、`'stackable type'` 与 `firstKv(items, 'stackable type')`（stackableParser.ts:120,133,187,194）——`type` 已被判定为关键字/非标识符，非 `.map [type]` 消费。 |
| `.stk` 条目：不在证据 web.parse/web.consume 文件范围内 | 1 | `stk.cool_time` 的 `coolTimeMs` 命中 `dungeonEngine.ts:2415`（收窄前旧行号 2305，t66 行号漂移）；证据 `web.parse/consume` 仅列 `stackableParser.ts`/`consumableEffect.ts`（及 main/pvfTooltip，不在扫描集），属技能/冷却同名撞车，不算 `.stk` 消费。 |

按 semanticId 的忽略聚合（前 12）：`map.passive_object` 125、`map.type` 41、`dgn.size` 32、`skl.cool_time` 11、`stk.mp_recovery` 8、`stk.hp_recovery` 8、`mob.sight` 8、`mob.warlike` 7、`mob.vision` 7、`mob.cooltime` 7、`mob.attack_info` 6、`map.monster.fixed` 6（类型位置/对象键/字符串，非读取）。

> 收窄前/后的对照口径：`map.type` 收窄前 33 条消费点（17 declaration + 3 parse-definition + 13 read→13 warning）；收窄后 41 条全部 ignored（35 import/export + 6 关键字），0 消费点、0 warning。`map.passive_object` 125（117 read + 8 assignment）→ 125 ignored、0 消费。`dgn.size` 32（22 read + 9 assignment + 1 parse-definition）→ 32 ignored、0 消费。

## 4. 收窄规则（`web-client/scripts/audit/scan-unverified-semantics.mjs`，44,587 B）

`stripSource(src)` 由「数组」改为返回四视图对象（行号保持逐行对齐；跨行模板字符串延续、块注释处理）：
- `codeAll`：去注释、**保留字符串原文** → 仅用于「回退键/告警文案」等需要字符串的检测（B 项 `PROVISIONAL_FALLBACKS` 键检测、C 项 code/comment 分类、RESTRICT/DIAGNOSTIC 窗口）。
- `codeNoStr`：去注释且抹空字符串内容 → A 项标识符匹配。
- `codeClean`：`codeNoStr` 再对注释块遗留行置空 → 去注释后无真实代码的行不参与。
- `inImport`：布尔数组，标记 import/export 语句块：`import ...`（含 `import type`、多行花括号续行、`import {type X}`、`import x = require`）、`export ... from`/`export type {`/`export *`。

A 项（`scanConsumedSemantics` → `scanSourceText`，主扫描与 `--demo` 共用同一函数，保证口径一致）判定顺序：
1. 证据条目的 identifier 若在 `TS_KEYWORDS`（type/interface/class/as/from/export/import/const/……）→ 非语义标识符，记 ignored；`identifiers` 推断前先做 `Array.from(new Set(...))` 去重（`stk.cool_time` 的 `coolTimeMs`/`src.coolTimeMs` 等保留）。
2. `.stk` 条目（id 以 `stk.` 开头）只在其证据 `web.parse`/`web.consume` 列出的 `web-client/src/...ts` 文件范围内匹配；范围外同名（如 `coolTimeMs`）记 ignored（t69 建议）。
3. 行内必须先在 `codeAll` 出现 identifier，再在 `codeNoStr` 出现（字符串字面量命中 → ignored）。
4. 该行在 `inImport` 内或 `codeClean` 为空 → ignored（import/export 语句不是消费点）。
5. 逐出现位置调用 `isReadOccurrence(line, start, end, ident, entry)`（行=`codeClean`）；任一处为「值读取」才算读取。以下出现位置不算读取：
   - 属性键/类型成员：ident 后紧跟 `:` 或 `?:`（且其前不是 `.`/`?`）；
   - `interface`/`type`/`declare`/`enum` 等整行类型声明（`isDecl`）；`type X =`、`readonly` 行；
   - 类型断言/约束/继承：`as`/`extends`/`implements`/`keyof`/`typeof`/`satisfies` 之后；泛型参数/实参位置（`<...>` 内）；类型注解位置的大写类型名；
   - **版本 profile 配置链**（`profile`/`prof`/`pvfProfile`/`versionProfile` 成员链上的同名成员，如 `this.profile.lineA.hitstop.ticks`）→ 读的是 VersionProfile，不是 PVF 数据；
   - **JS 内置成员属性**（`.size`/`.length`，接收者与语义域不匹配，如 `unknownFields.size > 0` 命中 `dgn.size`）→ 同名碰撞。
6. 上下文（窗口 `codeAll`，`ln-2..ln+6`）：`restrictive`（命中 `RESTRICT_TOKENS` 且无 `DIAGNOSTIC_TOKENS`）/`diagnostic`/`declaration`/`assignment`/`read`；`parse-definition` 仅对解析器文件（`mapParser`/`mobParser`/`stackableParser`）。`DIAGNOSTIC_TOKENS` 增补 `warn(`、`diag.warn(`、`parts.push(`（使 `describeStackableGates` 的 `parts.push(...)` 诊断行归 `diagnostic`；t55 夹具 `warn('...')` 也归诊断，不判 restrictive）。
7. 不做文件/行白名单；真实项（unverified/unknown 的 read、restrictive）仍按原 R1–R4 规则判定。

`KNOWN_IDENTIFIERS` 同步修正：`fixed: ['isFixed','fixed']`、`boss: ['isBoss']`（原 `p.isBoss`/`spotDef.isBoss` 等在带点写法下不可能命中）；`ratio/normal/champion/super champion` 不变。

B 项（`scanProvisionalFallbacks`）：`combat.ts` 定义正则不变（当前 127 键，含 4 个 `ext:consumable.recovery.*`，位于 combat.ts 约 114-117 行）；扫描源增补 `consumableEffect.ts`、`stackableParser.ts`、`stackableLoader.ts`。键检测用 `codeAll`（保留字符串，告警文案/注释登记说明里的键名可见）；`PROVISIONAL_FALLBACKS[` 直读与 `resolveCoef|resolveCoefRange|describeFallback|need(` 判定用去注释的 `codeAll`；`hasWarn` 窗口增补 `console.warn`。`registered` 判定：`entries` id/name 命中 **或** t56 顶层 `provisionalFallbacks.entries[].path` 命中（新增 `registeredBy`、`evidenceLevel` 字段）。

C 项（`scanMagicNumbers`）：沿用 t58 口径（去注释、保留字符串）以保持 code/comment 分类可比；扫描文件新增 3 个 t61/t62 文件，故 `codeMagic 535 / commentMagic 293`（分布：dungeonEngine 389、battleTiming 17、combat 111、monsterAi 8、consumableEffect 7、stackableParser 2、stackableLoader 1）。

## 5. 证据表适配（`loadEvidence`）

`--demo` 与普通扫描同一解析。读表优先级不变：`--evidence <json>` → `docs/audit/pvf-semantics-evidence.json`（t56/t69 权威）→ `docs/design/examples/pvf-semantics-evidence.json`（t58 种子）。**默认 `--demo t49` 与 `--strict` 读取 t56 权威表**（报告 `evidenceFile` 与 `evidenceProfile.entries=140` 可查）。

t56 表适配（t56/t69 表 entries 无 `identifiers`/`coverage`/`prohibitedPatterns`/`sources`）：
- 覆盖率：`coverage.ratio`/`coverageRatio` 或 `present/total`；否则按 `[name]` 匹配顶层 `highFrequency.flags`（`ratePct/100`，rows/total 取 `monsterRowTotal`；`[fixed]`→99.98%、`[normal]`→98.63%）、按 `entryId` 匹配 `highFrequency.stkFields`（`[usable job]` 99.99%、`[stackable type]` 99.99%、`[minimum level]` 94.47%）、或条目自身 `pvf.ratePct/rows/total`。`coverageSource`/`coverageNote` 记录来源与计数。
- 禁止模式：`prohibitedPatterns` 缺失时，`unverified`/`unknown` 默认 `['restrict-movement','restrict-attack','gameplay-modifier']`；显式值保留（如 `.stk` 高频 provisional 条目的显式 `prohibitedPatterns`）。
- id 别名：`map.monster.flag.fixed → map.monster.fixed`（normal/ratio/champion/super_champion/boss 同理）；输出规范 id（`semanticId`），`rawId` 保留原表 id。
- `sources`：`e.sources` 缺失时用 `e.evidenceSources`。
- 回退键登记：`provisionalFallbacks.entries[].path`（76 条）视为已登记，降低 info 噪声。
- 其它：`pvf.occurrences` 只作提示（**未**作为排除条件；见 §7 迭代记录）。

R2 判定：`restrictive` 上下文 + `coverage >= threshold(0.9)` → R2；`--demo t49` 中 `map.monster.fixed` 在 t56 表下 coverage 由 `highFrequency.flags` 推导为 0.9998 → 触发 R2。

## 6. 复跑命令与退出码（2027-01-01 17:21 快照）

在仓库根 `F:\Project\IdeaProject\dnf-60-server`：

| 命令 | 退出码 | 结果 |
|---|---:|---|
| `node web-client/scripts/audit/scan-unverified-semantics.mjs --out web-client/scripts/audit/reports/unverified-semantics-report.json --quiet` | **0** | `blockers=0 warnings=0 infos=18 consumed=75 fallbacks=127 fallbackConsumed=38 codeMagic=535 commentMagic=293 ignoredHits=341`；`evidenceFile=docs/audit/pvf-semantics-evidence.json`（140 条） |
| `node web-client/scripts/audit/scan-unverified-semantics.mjs --demo t49 --out web-client/scripts/audit/reports/demo-t49.json` | **2** | 读 t56 权威表；t49 `BLOCKED`（R1+R2 各 1 条；hits=1 `map.monster.fixed@fixtures/t49-fixed-misuse.ts:3`，restrictive，限制 token `state = 'stay'`）；coveragePercent 99.98（`highFrequency.flags`：16,219/16,222 行）；t55 `PASS`（hits=1 diagnostic） |
| `node web-client/scripts/audit/scan-unverified-semantics.mjs --strict --quiet` | **0** | 无 blocker、无 warning（t66 已修复 B-01） |
| `node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs` | **0** | 11 tests / 11 pass / 0 fail（原 6 项 + t67 新增 5 项） |
| `node … --evidence docs/design/examples/pvf-semantics-evidence.json --demo t49 --out docs/verify/line-b/evidence/t67-seed-demo-t49.json --quiet` | **2** | 种子表：t49 BLOCKED（R1+R2、99.98%）、t55 PASS（不退化） |
| `node … --evidence docs/design/examples/pvf-semantics-evidence.json --out docs/verify/line-b/evidence/t67-seed-scan.json --quiet` | **0** | 种子表全量：`blockers=0 warnings=0 infos=93 consumed=115 fallbacks=127 fallbackConsumed=38 codeMagic=535 commentMagic=293 ignoredHits=152` |

文本工件：`web-client/scripts/audit/reports/unverified-semantics-summary.txt`（35,754 B）、`demo-t49.txt`（1,147 B）；快照：`docs/verify/line-b/evidence/t67-authority-scan.json`、`t67-authority-demo-t49.json`、`t67-seed-scan.json`、`t67-seed-demo-t49.json`。

## 7. 真实项处理与迭代记录（如实）

- **真实 R4 未豁免**：t66 完成前的 3 条 R4（dungeonEngine 原 4740-4742 直读三键）在收窄后仍会被 B 项报出（R4 规则未变）；本任务未用白名单/降级处理它们。t66 于 17:06 前后完成 B-01（改为 `resolveCoef`/`need` 走告警），最终字节 `PROVISIONAL_FALLBACKS[` 直读为 0 处。由于 t66 与 t67 并行、t67 最终实跑时 t66 已完成，**未能在最终字节上复现「收窄后 strict=2 仅由 3 条 R4 造成」的快照**；收窄过程中（17:10 前中间版本）R4 3 条真实存在且未放行，是依据。`--strict` 的 warning 门槛通过自检「真实读取……仍报 R3（--strict 返回 2）」验证仍有效。
- **已撤销的中间试验（非最终行为）**：
  1. 17:10 前后曾尝试「`name` 取第一个方括号」归一化，导致 `[hit stop]/[hitstop]/...` 被截成 `hit stop`、`[width] 第 1 值」→`width` 等通用词，制造大量同名撞车（曾报 5 条 `atk.hit_stop` 的 `hitstop` R3：`dungeonEngine.ts:4349/4350/4472/4473` 的 `this.profile.lineA.hitstop.ticks`，以及增加 `mob.width` 等命中）。已回退为 t58 口径（仅剥首尾方括号）；并以「profile 配置链」规则而非「名称截断」处理同名——`atk.hit_stop` 最终 0 消费、0 warning（它是 VersionProfile 读取，不是 `.atk [hit stop]` 消费）。
  2. 17:11 前后曾用 `pvf.occurrences===0` 作为通用排除条件，误伤 `mob.width`/`atk.damage`/`mob.level` 等条目（这些条目该字段为 0 是统计口径问题，实际有 533/443/1134 文件出现），已撤销（该规则未保留在脚本中）。
  3. `--strict` 原自检硬断言 exit 2（t66 前 3 条 R4）已改为按当前 `report.warnings>0` 动态判定（无 warning → 期望 0；有 warning → 期望 2），保留「warning 可作门限」语义；t58 种子表断言未改。
- **`.stk` 相关**：9 条 `.stk` 条目消费点均为真实（`consumableEffect.ts` 诊断 `parts.push` 等 → diagnostic；`stackableParser.ts` → parse-definition；`hpRecovery/hpFlat/hpRatePermille` 等在 `consumableEffect.ts` 为 provisional read，不产生 R3）；同名/字符串/对象键/范围外命中已按 §3 忽略。`stk.hp_recovery` 的 `hpFlat` 等在 `consumableEffect.ts:125` 的告警文案中为 diagnostic，另在 89/90/112/113 等为真实读取（provisional）。
- 其它首次纳入文件：`stackableParser.ts` 的 `diag.warn(` 诊断行（`parseRecovery` 等）中 `hpRecovery` 等仅在字符串/类型位置，未产生额外 warning；`stackableLoader.ts` 无 `.stk` 字段消费点（仅 import `PvfDiagnostic`/`parseStackableScript`，`map.type` 关键字已忽略）。
- **未纳入扫描的 t65 新文件**：`web-client/src/data-pvf/mobDefaults.ts`（`resolveCoef(spec.defaultKey/minKey, ...)` 动态键，静态键名不可见）、`web-client/src/data/physicsProfile.ts`（仅注释提到登记键）、`web-client/src/pvfCatalog.ts`（注释提到 `ext:mob.*`）未加入 `DEFAULT_SRC_FILES`；t67 范围仅按 BF-R4-02 纳入 t61/t62 三文件（t68 明确要求），如需后续覆盖可由复审/后续任务追加。

## 8. 关联文档更新

- `docs/design/unverified-semantics-policy.md`：§5.3 检查项补充 t67 收窄与适配；§5.4/§5.5 标注为 t58 种子表历史快照，新增 t67 小节（收窄后 t56 权威表基线与演示）；§7 自检更新为 11 项；§8 变更历史追加 t67。
- `docs/review/checklists/unverified-semantics.md`：G1/G2/G4 补充 t67 期望态（默认读 t56 表、`--demo t49` R1+R2、`--strict` t66 后 exit 0、新文件纳入扫描、`.stk` 范围、`ignoredHits` 抽查）。
- `docs/design/web-parity-plan.md` §9 #16：追加 t67 收窄与证据表适配说明；t11 verdict 不变、不重开。
