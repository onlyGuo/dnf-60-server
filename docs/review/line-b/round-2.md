# 审查 B（第 2 轮）：线 B 数据 / 版本配置 / 技能 / 怪物模块复审

> 任务：`t38`（review-round-2，执行者 `reviewer-b`，attempt `bc04a5a4-1078-41f5-94fe-0f5f1fc95ca7`）。被审对象：`t37`（`web-engineer-2`，repair round 2，修复 t19 的 RB-01..09）。
> 对照：`docs/review/line-b/round-1.md`（t19）、`docs/design/web-parity-plan.md`（t11 §4.2/§5.3/§5.4）、`docs/design/versioned-pvf-schema.md`（t6 §6.2/§6.3/§6.4）、`docs/reverse/combat-skill-damage.md`（t2）、`docs/reverse/monster-dungeon-ai.md`（t3）、`docs/reverse/pvf-data-fields.md`（t5）。
> 写入范围：仅本文件（`docs/review/line-b/**`）。未修改产品源码、测试、dist、脚本或证据。

## 0. 结论

**verdict：`pass`** — t19 的 1 high（RB-01）、4 medium（RB-02/03/04/05）、4 low（RB-06/07/08/09）**全部已在当前字节修复并被独立复验**；本轮未发现新的 blocker/high/medium。3 条非阻断观察见 §5（均不要求本轮返工）。

| 项 | 结果 |
|---|---|
| 契约 `npx tsc --noEmit` | PASS（见 §2；首跑遇 t41 瞬时 `dtSec` 错误，5s 重试 exit 0，与 data-pvf 无关） |
| `npm run build`（临时 outDir） | PASS：vite 6.4.6，**31 modules**，built 1.16s，6 产物 |
| `npm run test:wasm` | PASS：4 文件 900 帧 0 diff，100% bit-exact |
| 新增 `tests/data-pvf` | **77/77 pass**（原 55 → 77，+22；含 `workerGating.test.ts` 5 项真实 `pvfWorker` 生产路径） |
| 独立 tsconfig（RB-09） | `npx tsc -p tests/data-pvf/tsconfig.json --noEmit` exit 0 |
| t15 独立脚本（t45 同步后） | **39/39 pass**、exit 0；`unregistered-used-keys=[]` |
| 真实 PVF 回放 | 6,065/6,065 parsed、threw 0、**genuineDiffCount 0**（余 duplicateTag 60 为口径差） |
| t9 基线 | 13 项 12 pass / 1 fail，唯一失败 `dist-consistency`（tracked dist 未随 src 重建，**归 t20**，不列 t37 缺陷）；联合 90 项 89 pass / 1 fail（同一项） |
| RB-01 拒绝路径探针 | 缺 structure / 仅 size / structure-only / exe-only / 错 exe / 真 manifest 改 sha 全部 `rejected`（allow=false、profile=null） |
| RB-03 / RB-04 / RB-05 | 37 列 cols=37/rows=3；verified 系数改值全部改变行为；各分支消费阈值全部进入 `fallbackUsed/warnings` |

## 1. 快照与稳定性（t37 completed 之后）

- t37 于 ~05:25 之前 completed；`docs/impl/line-b-data-ai.md` 最后写入 05:22:06；数据层最后改动 05:04:55（`monsterAi.ts`）。
- 第一次快照 05:23:50，30 秒稳定性复核（05:25:26 对比 05:24:56/05:23:50）**diff=0**；05:29:35 与 05:34:50 复核仍与 05:25:26 完全一致。报告结论绑定以下字节：

| 文件 | sha256 前 16 位 | mtime |
|---|---|---|
| src/data-pvf/atkParser.ts | A49C485861FF5700 | 04:20:45 |
| src/data-pvf/sklParser.ts | 4F8AD8DD3B6669C7 | 04:20:45 |
| src/data-pvf/combat.ts | 22E70D5930DD6C6B | 04:33:33 |
| src/data-pvf/monsterAi.ts | 17651CED23BF1BA4 | 05:04:55 |
| src/data-pvf/profileResolver.ts | 08C0A1A474480B5C | 04:59:50 |
| src/data-pvf/types.ts | 600992C1CC1054E0 | 04:34:52 |
| src/data-pvf/{aniParser,cacheKeys,chrParser,index,mobParser,profiles,profileValidator,schema,scriptParser}.ts | BC3CA02D / 14BC1536 / A2446DB5 / 3EF1F03F / 3F86105B / 2BE1806E / B6CCA172 / 1B88B9D9 / 45E5093A | 02:31–02:51（未改） |
| src/pvfWorker.ts | 7580173C6E29C623 | 05:03:33 |
| src/pvfCatalog.ts | 20FA06C0FB987D0C | 02:58:06（与 t13 一致，t37 未改） |
| src/pvfFormat.ts | F9B9632CF4F4B761 | 02:36:55（与 t13 一致，t37 未改） |
| tsconfig.json（根） | C83FD6E45A7C7385 | 02:48:02（仅 t13 授权的一行） |
| tests/data-pvf/versionProfile.test.ts | ADF7CB5EC6F02069 | 05:06:14 |
| tests/data-pvf/cacheKeys.test.ts | 6C87B963BBB74038 | 02:53:45（未改） |
| tests/data-pvf/combatMonster.test.ts | 919CC8191D6C31B5 | 05:16:06 |
| tests/data-pvf/scriptParsers.test.ts | 3EA9444B2D6B7352 | 05:16:24 |
| tests/data-pvf/workerGating.test.ts（新） | F2D44D045399D5C9 | 05:18:19 |
| tests/data-pvf/node-shims.d.ts（新） | 3B1329E288782443 | 05:16:00 |
| tests/data-pvf/tsconfig.json（新） | 979AF0CA1F9ED7DD | 05:15:31 |
| tests/data-pvf/fixtures/summonsandorex.skl.txt（新） | 见 §7 | — |
| docs/impl/line-b-data-ai.md | A47FB08A82796B3C | 05:22:06 |

- 并行线影响记录：`t41` 仍只改 `src/data/physicsProfile.ts`、`ch12.lineA.json`、`src/data/profileData.ts`、`core/sim/**`，与 data-pvf 不重叠；t38 首跑 `npx tsc --noEmit` 于 ~05:24 遇 `src/dungeonEngine.ts(2971,75)/(3073,75) error TS2304: Cannot find name 'dtSec'`（exit 2），约 5 秒后重试 exit 0、再重试 exit 0——属 t41 瞬时在途状态，**不属 t37**；之后 05:25–05:34 的复跑均 exit 0。`scripts/line-b/verify-config-fallbacks.mjs` 05:17 的修改是 `t45`（verifier-b）的同步，不属 t37、不判缺陷。

## 2. 契约命令与复跑证据（cwd=`web-client`，最终字节）

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | **exit 0**（两次重试均 0；见 §1 瞬时错误说明） |
| `npx tsc -p tests/data-pvf/tsconfig.json --noEmit` | **exit 0**（独立 tsconfig 覆盖 `node-shims.d.ts` + 5 个 `*.test.ts`） |
| `npm run build -- --outDir %TEMP%\review-b-r2-dist --emptyOutDir` | **exit 0**；vite 6.4.6，31 modules，1.16s；`index.html 5.06 kB`、`assets/pvfWorker-MReVFexR.js 87.35 kB`、`assets/index-B7no4iBl.js 482.23 kB`、`assets/index-CoKsg9pB.css 5.04 kB`、`wasm/core.wasm`、`wasm/wasm_exec.js`（等价编译验证，不写 tracked dist） |
| `npm run test:wasm` | **exit 0**：`01(240)/02(180)/03(180)/04(300)` 全 0 diff，`4 files, 900 frames, 100% bit-exact vs native` |
| `node --test "tests/data-pvf/*.test.ts"` | **77/77 pass**、exit 0（~3.1s） |
| `node scripts/line-b/verify-config-fallbacks.mjs --json %TEMP%\review-b-r2-config.json` | **39/39 pass, 0 fail**、exit 0；INFO `fallback.unregistered-used-keys=[]`（t45 同步后的 4 条负向回归全过） |
| `python scripts/line-b/dump-a12-scripts.py` → `node scripts/line-b/replay-a12-scripts.mjs` | 6,065 文件 parsed 6,065、threw 0；对拍 54,774 字段；`genuineDiffCount 0`、`duplicateTagDiffs 60`（仅口径差）；`fixtures 9/9 parsedFieldsEqual`；`diffByField` 中已无 `skl.levelInfoCols/Rows` |
| `node --test tests/baseline/{golden-fixtures,wasm-golden,dist-consistency}.test.mjs` | 13 项 **12 pass / 1 fail**；唯一失败 `dist 与当前 src 重建产物等价`（tracked `dist` 仍为 `index-BofeWPuO.js`/`pvfWorker-CEZj4cPo.js`；当前 src 重建为 `index-B7no4iBl.js`/`pvfWorker-MReVFexR.js`）→ **t20 重建 dist**，不列 t37 |
| 联合 90 项（baseline 13 + data-pvf 77） | **89 pass / 1 fail**（同一 `dist-consistency`），与 captain 口径一致 |

## 3. RB-01..09 逐条复核

### RB-01（原 high，换 PVF 安全门）— **resolved**
- `profileResolver.matchProfile` 现要求 drifted/compatible 以 `structOk === true` 为硬条件（`structurePassed` 缺失返回 null → 不匹配；`samplesOk === false` 也不通过；`structureCoreFailed` 在 exact 路径拒绝核心三项失败）。`anyEvidence` 改为 `codeMatch || (exeOk && softHits.length >= 1)`，`softFingerprintHits` 不再计 `exe.sha256`（`profileResolver.ts:46-66, 105-180`）。RB-02 采用 (a)：pvf 精确但 exe 不符/缺失 → `matched:null` → rejected（不再有死告警分支）。
- `pvfWorker`：`collectPvfStructure` 读 8 个核心 `.lst`（存在+条目数）、`etc/etcparameter.etc` 等 ruleFiles 必填 tags（`[script version]` 取 20110217）、`.chr/.mob/.skl/.atk/.map/.ani` 各取最大样本实测解析、audio.xml 可读性、manifest 含 Script.pvf/exe（`pvfWorker.ts:410-504`）；`initEngine` 把它作为 `fingerprint.structure` 传给 `resolveVersionProfile`（:572-593）；`mode==='rejected'` 时 `resetCacheNamespace` 并 `throw`（:596-602，消息含 `mode=rejected、profile=null、engineConstantsAllowed=false`）；检测档案与请求 `profileId` 不一致也拒绝（:603-610）。`loadAudioXml` 改为返回 boolean 可读性（:688-695）。
- 新增 `evaluatePvfStructure(obs)` 纯函数（`profileResolver.ts:379-505`）实现 t6 §6.3 结构校验；`fingerprintFromManifest` 支持 `extra` 注入 `structure/scriptVersion/pvf.entries/legacyXor/header`。
- 独立探针（node 24 直跑 TS，见 §4）：缺 structure、仅 size 吻合、structure-only、exe-only、错 exe、缺 exe、真 manifest 改 sha 全部 `rejected`；exe+非 exe 软指纹+结构通过 → `drifted`（须 exe 同时有 pvf.size/scriptVersion 等佐证，且 driftPolicy 允许）；exe-only+结构通过 → `compatible`（须告警）；A5 仅 exe 无 structure → rejected，A5 仅 exe+结构通过 → `compatible/pvf-only/allow=false`。
- 回归测试：`versionProfile.test.ts` 新增 RB-01 用例 8 项（:106, :122, :136, :149, :161, :201, :212, :223）；`workerGating.test.ts` 5 项用**真实 `pvfWorker.ts` + 真实 A12 `Script.pvf`/`audio.xml`** 覆盖：真实结构 → exact；目录头损坏 → init 失败 rejected；pvf 精确但 exe 不符 → rejected；离线无校验缓存 → 不回退旧 A12 manifest；请求 ch5 而指纹解析 ch12 → 拒绝。

### RB-02（原 medium，exact 的 exe 不符死代码/文档不一致）— **resolved**
- 选择 (a)：`exact` 在 `det.exe` 存在而 observed exe 缺失/不符时 `matched:null`（rejected），不再进入 drifted；死代码已删（`profileResolver.ts:121-129`）。`docs/impl/line-b-data-ai.md` §3.2 第 1 条已改写为「exe 必须也匹配 → 不符 rejected，不做仅告警」（:78）。测试 `RB-02：pvf 精确指纹 + exe 不符 → rejected`、`pvf+exe 全等 → exact`、`exact 但 headerOk=false → rejected` 均通过。
- 观察：现在 `observed exe 缺失` 亦 rejected（旧 t13 文档曾说「缺失不否决」）；这是 (a) 的一致延伸，保守方向，与 t6 §6.2「exact 需 pvf 与 exe 全等」一致。

### RB-03（原 medium，37 列 level info）— **resolved**
- `sklParser.ts:117-118` 改为 `cols` 为整数、`1..64` 且 `cols <= nums.length-1`；诊断文案同步改；测试 `RB-03：[level info] 37 列真实夹具 skill/mage/summonsandorex.skl（顶层与 [pvp] 均 cols=37、3 行、每行 37 列）` 与 `RB-03：列数超过 64 或首值非整数 → cols=0` 均通过（新增真实夹具 `fixtures/summonsandorex.skl.txt`）。
- 独立复跑真实 PVF 回放：`skl.levelInfoCols/Rows` 差异消失，`genuineDiffCount 0`；`pvfCatalog.ts` 仍无独立 32 上限（与 t13 一致）。

### RB-04（原 medium，verified 系数未消费）— **resolved**
- `computeDamage`：`combat.scales.percent` 作 `damagePercent` 分母、`multiplier.damageBonusPercent` 作 `damageBonus` 分母（`combat.ts:261-265, 283-284`）；背击缺 `backAttackCritRate` 时 `resolveCoef('combat.crit.backAttackRate', ...)`（:271-280）。
- 新增导出消费函数：`applyAttributeReadScale`（scales.attributeRead=10）、`statusPermilleToRate`（statusRate=0.01）、`applySkillFlatScale`（skillFlat=0.9）、`rollHitVariance`（variance.horizontal/vertical）。
- `monsterAi.resolveMonsterProgression`：`attackSpeedScale = mob.attackSpeed / monster.attackSpeed.permilleBase`（verified 1000；`:129-158`）。`computeMonsterMaxHp` 消费 `mob.hpMaxMultiplier`：按 `ext:monster.damage.hpMaxMultiplierBase`（回退 100，provisional 占位）缩放（:470-484）。
- 独立探针（§4）实测全部「改 profile 值 → 行为改变」：`backAttackRate` verified 0.9 → `crit=true, critRateUsed=0.9` 且不再进 fallbackUsed；`scales.percent` 50 vs 100 → `damage 400 vs 200`；`damageBonusPercent` 50 vs 100 → `142 vs 121`；`hpMaxMultiplier` 80 vs 1 → `1666 vs 60` 且 `fallbackUsed` 含 `ext:monster.damage.hpMaxMultiplierBase`；`attackSpeed permilleBase` 500 vs 1000 → `attackSpeedScale 2 vs 1`。测试 `RB-04：每个 A12 verified 系数「改 profile 值 → 行为改变」（参数化）` 覆盖 7 个 verified 路径并断言 backAttackRate 默认回退 0 不暴击、verified 0.9 暴击。

### RB-05（原 medium，num() 直读回退表、provisional 误标）— **resolved**
- `decideMonsterAction` 内 `need(key)` 一律经 `resolveCoef(key, undefined, warnings, fallbackUsed)`；`windupMs/totalMs/verticalTolerancePx/chaseFactor/chaseDyLimitPx/moveStopDxPx/moveStopDyPx/yScale/downMs/hitstunFallbackMs/jitter` 全部从集中回退表取值并在消费点登记；`out()` 统一 `provisional = fallbackUsed.length > 0`（`monsterAi.ts:243-410`）。
- 独立分支探针（§4，T1–T9）证实每个分支实际消费的阈值都进入 `fallbackUsed`/warnings：stay→attack 含 verticalTolerancePx/windupMs/totalMs；move 含 chaseFactor/moveStopDxPx/yScale/moveStopDyPx；stay（冷却）含 verticalTolerancePx/chaseFactor/chaseDyLimitPx；attack hitPoint 含 windupMs/totalMs；attack 结束含 windupMs/totalMs/jitterMin/jitterRange；damage/down 含 downMs/hitstunFallbackMs；把 `toPxPerSec` 改 verified 后 move 分支 `provisional` 仍为 true。测试 `RB-05` 通过。
- 说明：探针里「未被该分支消费」的键（如 move 分支不消费 windupMs）不登记是「本次实际消费」语义的正确表现，不是遗漏。

### RB-06（原 low，3 个未登记键 + 内联阈值）— **resolved**
- `PROVISIONAL_FALLBACKS` 现 64 条；`fallback-policy.json` 17/17 覆盖；3 个键已补并带 `source/note`：`ext:combat.skillMultiplier`（:40）、`ext:monster.moveSpeed.missingDefault`（:51）、`atk.hitInfo.unconfirmed`（:67）。AI 内联阈值全部入表（chaseFactor 0.85、chaseDyLimitPx 20、moveStopDxPx 12、moveStopDyPx 6、verticalTolerancePx 28、yScale 0.65、windupMs 220、totalMs 520、jitterMin 0.75、jitterRange 0.35、downMs 620、hitstunFallbackMs 320、defaultHitRecovery 500、difficultyMax 4、hpMaxMultiplierBase 100 等）。
- `verify-config-fallbacks` 复跑 INFO `unregistered-used-keys=[]`；测试 `RB-06：3 个曾未登记键已进回退表（含 source/note）；所有条目 source/note 非空；AI 内联阈值均已入表` 通过。

### RB-07（原 low，pvfWorker 死变量）— **resolved**
- `grep unvalidatedManifestWarn|currentManifest src/pvfWorker.ts` 0 命中（已清除）。

### RB-08（原 low，hitStop=0 误报/[pvp] 诊断丢失）— **resolved**
- `atkParser.ts:304` 改为 `if (out.hitStop === undefined)`；`[pvp]` 诊断经 `diag.add(...)` 带 `#pvp` 前缀合并进返回 `diagnostics`（:319-333）。测试 `RB-08：[hit stop] 0 是合法值 → hitStop===0 且不记 atk.hitStopAbsent`、`[pvp] 段坏值诊断合并（带 #pvp 前缀）且不污染 pve 主字段` 均通过。

### RB-09（原 low，测试缺口）— **resolved**
- 测试 55 → **77**；新增 `workerGating.test.ts`（5 项，真实 worker/PVF/audio）；`tests/data-pvf/tsconfig.json`（继承根配置 + `node-shims.d.ts`，覆盖 `*.test.ts`）；`scripts/baseline.mjs` 的 node:test 步骤同时收集 `tests/baseline/*.test.mjs` 与 `tests/data-pvf/*.test.ts`（`baseline.mjs:150-190`，captain 已授权该范围）；`docs/impl` §10 已说明。契约命令 `npx tsc -p tests/data-pvf/tsconfig.json --noEmit` exit 0。

## 4. 独立探针结果（当前字节，仅写 `%TEMP%`）

### RB-01 / RB-02（`resolveVersionProfile`）

| 场景 | 结果 |
|---|---|
| 陌生 PVF + A12 exe，无 structure | unknown / rejected / profile=null / allow=false |
| 陌生 PVF + A12 exe，structure 全 true（无非 exe 软指纹） | unknown / rejected / allow=false |
| 只改 Script.pvf sha（同 size、同 exe），无 structure | unknown / rejected / allow=false |
| 只改 Script.pvf sha（同 size、同 exe）+ structure 全 true | drifted / ch12 / allow=true（告警；exe 命中 + pvf.size 非 exe 软指纹 ≥1 + 结构通过 + driftPolicy 允许） |
| 同上 + scriptVersion=20110217 | drifted / ch12 / allow=true（告警） |
| 仅 pvf.size 吻合，无 exe、无 structure | unknown / rejected / allow=false |
| structure 全 true、无 exe、无 code、无软指纹 | unknown / rejected / allow=false |
| 仅 exe、无 pvf、无 structure | unknown / rejected / allow=false |
| 仅 exe、无 pvf、structure 全 true | compatible / ch12 / allow=true（告警） |
| pvf 精确 + 错 exe | unknown / rejected / allow=false |
| pvf 精确 + 缺 exe | unknown / rejected / allow=false |
| pvf+exe 精确 + structure headerOk=false | unknown / rejected / allow=false |
| pvf+exe 精确 + structure samplesOk=false | exact / ch12 / allow=true（RB-01 原话「samplesOk 不否决 exact」，设计明示） |
| A5 仅 exe，无 structure | unknown / rejected / allow=false |
| A5 仅 exe + structure 全 true | compatible / pvf-only / ch5 / allow=false |
| 真实 manifest 指纹（无 structure） | exact / ch12 / allow=true（真实 sha `eae8983d…`/`f8cb4d4e…`） |
| 真实 manifest 只改 Script.pvf sha（无 structure） | unknown / rejected / allow=false |

### RB-04

| 探针 | 结果 |
|---|---|
| `backAttackRate`=verified 0.9，backAttack=true、critRate=0.1、rng=0.5 | `crit=true, critRateUsed=0.9`，`fallbackUsed` 不含该键 |
| `scales.percent` 50 vs 100 | `damage 400 vs 200` |
| `damageBonusPercent` 50 vs 100（damageBonus 20） | `damage 142 vs 121` |
| `computeMonsterMaxHp` mob `hpMaxMultiplier` 80 vs 1（L10/难度2/role0） | `1666 vs 60`，`fallbackUsed` 含 `ext:monster.damage.hpMaxMultiplierBase` |
| `monster.attackSpeed.permilleBase` 500 vs 1000（mob attackSpeed=1000） | `attackSpeedScale 2 vs 1` |

### RB-05（`decideMonsterAction` 各分支 fallbackUsed）

| 分支 | 登记的回退键（节选） |
|---|---|
| stay→attack（近距，冷却好） | monster.moveSpeed.toPxPerSec、monster.rhythm.{thinkTerm,destinationChangeTerm}FallbackMs、monster.reachPx.melee、ext:monster.attack.verticalTolerancePx/windupMs/totalMs |
| stay→move（远距） | 同上基础 + ext:monster.attack.chaseFactor/moveStopDxPx/moveStopDyPx、ext:monster.moveSpeed.yScale |
| stay（冷却中） | ext:monster.attack.verticalTolerancePx/chaseFactor/chaseDyLimitPx |
| attack 命中时点（0→220） | ext:monster.attack.windupMs/totalMs |
| attack 结束（500→530） | 上述 + ext:monster.attack.delayJitterMin/delayJitterRange |
| damage（硬直中/恢复）、down | ext:monster.hitRecovery.downMs/hitstunFallbackMs |
| `toPxPerSec` 改 verified 后的 move | `provisional=true`，fallbackUsed 含其余 7 项 |

## 5. 非阻断观察（不要求本轮返修；供 t20/t24 参考）

- **O-1（口径、非缺陷）**：drifted 证据比 t6 §6.2 表更严——t6 表只要求「code 或 exe 命中 + 结构校验通过 + driftPolicy 允许」，t37 额外要求「exe 命中时还有 ≥1 项非 exe 软指纹（scriptVersion/pvf.size/entries/header.*/legacyXor/entryCounts）」。后果：「换 PVF 但保留原版 DNF.exe，且 size、header、entries、scriptVersion 全部变化」的改版 PVF 会 `rejected`（要求登记新 profile），而不是 drifted。方向保守（不会把未知 PVF 当 A12 用引擎常量），且 docs/impl §3.2 第 2 条已明示；换 PVF 的推荐路径仍是新增 profile（t6 §5）。建议 t24/t20 确认该口径可接受。
- **O-2（语义选择，明示）**：`exact` 在 `structure.samplesOk=false` 时不否决（sha+exe 全等即可），仅 drifted/compatible 受 samplesOk 约束。t37 文档与测试均明示（`pvf+exe 全等 + samplesOk=false → exact`）。sha 精确意味着 PVF 即 A12 原文件，保守性可接受；若未来认为字段抽样失败必须 error，可在 t20/captain 复核 t6 §6.4 分级。
- **O-3（provisional 占位）**：`computeMonsterMaxHp` 引入 `ext:monster.damage.hpMaxMultiplierBase=100` 作为 `.mob [ability category] [HP MAX] * N` 的缩放基准（goblin 70 → ×0.7、foreman 800 → ×8）。这是对 RB-04「必须消费 hpMaxMultiplier」的 provisional 占位语义（进入 fallbackUsed 并告警），PC 真实公式未定位（t3 §8.4）；t4 校准后只改回退表/ profile。
- **O-4（原有行为保留）**：`resolveCoef` 遇到未在 `PROVISIONAL_FALLBACKS` 登记的 path 仍返回 0 并在 warning 中写「未登记回退 → 使用 0（provisional）」。当前 64 条已覆盖全部调用键（`unregistered-used-keys=[]` 测试断言）；保留此行为是可接受的防御，不阻断。
- **O-5（范围）**：`t9` 基线失败项 `dist-consistency` 是 tracked `web-client/dist`（`index-BofeWPuO.js`/`pvfWorker-CEZj4cPo.js`）未随 src 重建（当前 src 重建为 `index-B7no4iBl.js`/`pvfWorker-MReVFexR.js`，31 modules），归 **t20**；主引擎（`dungeonEngine.ts`/`main.ts`）对 `data-pvf` 引用 0，接线归 **t20**；真实 A5/ch5 资源（t23 failed）归 t24/t31；`t15` 旧脚本 33/35 已由 `t45` 同步为 39/39，不判缺陷。

## 6. 范围与写入声明

- t37 写范围内改动：`web-client/src/data-pvf/{profileResolver,combat,monsterAi,sklParser,atkParser}.ts`、`web-client/src/pvfWorker.ts`、`web-client/tests/data-pvf/**`（含新增 `workerGating.test.ts`、`node-shims.d.ts`、`tsconfig.json`、`fixtures/summonsandorex.skl.txt`）、`web-client/scripts/baseline.mjs`（captain 授权的 RB-09 收集）、`docs/impl/line-b-data-ai.md`。`types.ts` 字节仍为 t13 的 `600992C1`（t37 未保留额外字段）；`pvfCatalog.ts`/`pvfFormat.ts` 与 t13 一致（t37 未改）；`main.ts/dungeonEngine.ts/input.ts/types.ts(根)/core/**/public/wasm/**/src/data/**/src/main/java/**` 无 data-pvf 引用或 t37 特征（主引擎未接线归 t20）。
- 本审查仅写入 `docs/review/line-b/round-2.md`；探针与临时 JSON/构建产物均写 `%TEMP%`；未改写 tracked dist；未改任何产品源码、测试、脚本、证据文件；运行 Python dump 时设置了 `PYTHONDONTWRITEBYTECODE=1`。
- 最终字节：05:25:26 冻结，30 秒稳定性复核 diff=0，05:29:35 / 05:34:50 复核仍一致。

## 7. 复现命令（cwd=`web-client`，必要时先 `cd ..` 到仓库根）

```powershell
npx tsc --noEmit
npx tsc -p tests/data-pvf/tsconfig.json --noEmit
npm run build -- --outDir "$env:TEMP\review-b-r2-dist" --emptyOutDir
npm run test:wasm
node --test "tests/data-pvf/*.test.ts"
node scripts/line-b/verify-config-fallbacks.mjs --json "$env:TEMP\review-b-r2-config.json"
$env:PYTHONDONTWRITEBYTECODE='1'
python scripts/line-b/dump-a12-scripts.py --out "$env:TEMP\review-b-r2-scripts.json"
node scripts/line-b/replay-a12-scripts.mjs --texts "$env:TEMP\review-b-r2-scripts.json" --json "$env:TEMP\review-b-r2-replay.json"
node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs
node --test tests/baseline/*.test.mjs tests/data-pvf/*.test.ts   # 联合 90 项：89 pass / 1 fail（dist-consistency，t20）
```

RB-01/04/05 探针（当前字节，Node 24 直跑 TS，仅写 `%TEMP%`）：见审查过程临时脚本 `%TEMP%\review-b-r2-probe*.mjs`（关键断言与结果已列于 §4；与 `tests/data-pvf` 的 RB-01/04/05 用例一致）。
