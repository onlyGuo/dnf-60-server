# 审查 B（第 1 轮）：线 B 数据 / 版本配置 / 技能 / 怪物模块

> 任务：`t19`（审查 B，执行者 `reviewer-b`，attempt `e2fa0deb-dc1f-4084-939c-b0976200d5ac`）。被审对象：`t13`（`web-engineer-2`，线 B）。
> 对照：`docs/design/web-parity-plan.md`（t11 §4.2 / §5.3 / §5.4，下称 t11）、`docs/compare/web-vs-pc.md`（t10）、`docs/reverse/pvf-data-fields.md`（t5）、`docs/reverse/combat-skill-damage.md`（t2）、`docs/reverse/monster-dungeon-ai.md`（t3）、`docs/reverse/protocol-boundary.md`（t8）、`docs/design/versioned-pvf-schema.md`（t6）、`AGENTS.md`。
> 写入范围：仅本文件（`docs/review/line-b/**`）。未修改任何产品源码、测试、dist 或证据文件。

## 0. 结论

**verdict：`needs_revision`**（1 个 high + 4 个 medium + 4 个 low；任何 high 必须打回）。

- 线 B 的纯逻辑模块与真实数据解析本身质量高：契约命令全过、真实 PVF 6,065 个脚本零异常回放、117,679 个 `.ani` 零诊断回放、55 个 node:test 全过、35 项独立配置/回退断言全过、未越界、无 TODO/FIXME、遵守服务器权威边界。
- **但「换 PVF 兼容」的安全回退被架空**：`drifted` 分支（`profileResolver.ts:110-111`）以 `structOk !== false` 放行，即结构校验**未提供**也放行；而生产调用点 `pvfWorker.initEngine` 只传 `fingerprintFromManifest(mfJson)`，**从不提供 `structure`**，也**没有任何结构校验实现**。实测：真实 manifest 只改 `Script.pvf` sha（size 不变、exe 版同）→ `drifted / mode=drifted / profileId=ch12 / engineConstantsAllowed=true`；甚至「任意陌生 PVF（sha 无关、size 99MB）+ 原版 A12 DNF.exe」也判 `drifted + allow=true`。这直接违反 t11 §5.3 第 2 条「drifted 必须结构校验通过」与 t6 §6.2 判定表，且 t6 §490 明确写了「driftPolicy 处理需 D2 实现结构校验后才能启用；否则 A12 profile 会在每次 PVF 编辑后失配」。引擎常量被误允许后，t20 按文档 §8.2 消费 `engineConstantsAllowed` 即会在异版 PVF 上套 A12 物理常量：「玩法绝不带 pvf-only/unknown 进入」失去兜底。
- 其余：t15 已列的两个缺陷 **F1（37 列 level info）与 F2（3 个未登记 fallbackUsed 键）** 在本轮复跑中独立复现，已收入 findings（RB-03、RB-06）；t15 归因 t20 的「主引擎未接线」「dist 未重建」**不列为线 B 缺陷**（见 §5）。

## 1. 审查方法与被审快照

- 复跑时间：2027-01-01 03:42–04:10（Asia/Shanghai），工作区 HEAD `c25029db41a1289398e826f2bc0520da66a00f74`（未提交工作区，多线并行修改）。
- `web-client/src/data-pvf/**` 15 个文件 sha256 前 16 位与 `docs/verify/line-b/evidence/data-pvf-sha256-snapshot.txt` **逐条一致**（`aniParser BC3CA02D64C6DB4E` … `types 600992C1CC1054E0`），即本审查字节＝t15 被验证字节；t13 在 03:42 后未被改动。
- 读取过：`data-pvf/**` 关键实现（`combat.ts`、`monsterAi.ts`、`profileResolver.ts`、`sklParser.ts`、`atkParser.ts`、`mobParser.ts`、`chrParser.ts`、`scriptParser.ts`、`cacheKeys.ts`、`profileValidator.ts`）、`pvfCatalog/pvfFormat/pvfWorker` 的 diff、`tests/data-pvf/**`、`docs/impl/line-b-data-ai.md`、`docs/verify/line-b/report.md`、t11 §4.2/§5.3/§5.4、t6 §6.2/§6.3、docs/design/examples/*、docs/design/schemas/version-profile.schema.json。
- 静态检查：线 B 范围内（`data-pvf/**`、`pvfCatalog.ts`、`pvfFormat.ts`、`pvfWorker.ts`）`TODO|FIXME|XXX|HACK` 0 命中（唯一命中是注释「遇到下一个纯 [xxx] 块行」的误报）；`data-pvf` 内 `fetch/sendCmd/WebSocket/localStorage/indexedDB/navigator` 0 命中（仅注释），`Math.random` 仅 2 处（`combat.ts:204`、`monsterAi.ts:255`，均为可注入 `rng` 的缺省值）。

## 2. 契约命令与证据（独立复跑）

| 项 | 命令（cwd=`web-client`） | 结果 |
|---|---|---|
| 类型检查 | `npx tsc --noEmit` | **exit 0**，无编译输出（仅 npm warn `electron_mirror`）。 |
| 构建 | `npm run build -- --outDir %TEMP%\review-b-dist-out --emptyOutDir` | **exit 0**；vite 6.4.6，**30 modules**，built in 3.86s；6 产物：`index.html 5.06 kB`、`assets/index-BofeWPuO.js 477.18 kB`、`assets/pvfWorker-CEZj4cPo.js 58.08 kB`、`assets/index-CoKsg9pB.css 5.04 kB`、`wasm/core.wasm 5,123,714 B`、`wasm/wasm_exec.js 17,567 B`。 |
| wasm golden | `npm run test:wasm` | **exit 0**：`01_move_dash_turn(240)`、`02_jump_air(180)`、`03_combo_buffer_cancel(180)`、`04_hit_hitstop_juggle(300)` 全 0 diff，`ALL WASM GOLDEN PASSED: 4 files, 900 frames, 100% bit-exact vs native`。 |
| 新增 node:test | `node --test tests/data-pvf/{cacheKeys,combatMonster,scriptParsers,versionProfile}.test.ts` | **55 tests / 55 pass / 0 fail**（exit 0，415ms）。 |
| 复核脚本（t15，独立重跑） | `node scripts/line-b/verify-config-fallbacks.mjs --json %TEMP%\review-b-config.json` | **35/35 pass**，1 条 INFO（3 个未登记键，见 RB-06）。 |
| 真实脚本回放（独立重跑） | `python scripts/line-b/dump-a12-scripts.py`（**6,065 文件**：atk 3570/mob 1135/skl 1351/chr 9，missing 0，mob lossy 2）→ `node scripts/line-b/replay-a12-scripts.mjs` | **6,065/6,065 parsed，threw=0**；对比字段 54,774；差异 68：duplicate-tag 60（口径差：取首 vs 取末）、**genuineDiff=2（`skill/mage/summonsandorex.skl` 的 `levelInfoCols` 37→0 与 `levelInfoRows` 3×37→[]，即 RB-03）**；9/9 夹具与 PVF 原文解析字段一致。 |
| `.ani` 回放（独立重跑） | `python scripts/line-b/dump-a12-anis.py`（117,679 文件，26,158,494 数据字节）→ `node scripts/line-b/replay-ani.mjs --t5 analysis/pvf/ani.json` | **0 诊断、0 异常**；与 t5 对拍的 `frames/totalMs/images/loop/shadow/attackBoxes/damageBoxes/frameFields` 全 0 mismatch；仅 `frameFieldClass.delayMs-web-clamp-preexisting=2,697`（HEAD 既有 `Math.max(16, delay)` 钳制，非线 B）。 |
| t9 基线测试（观察） | `node --test tests/baseline/{golden-fixtures,wasm-golden,dist-consistency}.test.mjs` | **13/13 pass**（exit 0）。当前 `web-client/dist`（`index-BofeWPuO.js`、`pvfWorker-CEZj4cPo.js`、css）与我临时 outDir 的产物名/尺寸一致，t15 报的 F3（dist 未随 src 重建）**现在已不成立**，为并行整合线重建所致。 |
| 真实 manifest | `GET http://127.0.0.1:8080/api/update/manifest`（200，version `c09ef03c5178c861`，1787 files） | `Script.pvf 158,170,460 / eae8983d…d652`、`DNF.exe 53,784,576 / f8cb4d4e…dbb9`；`resolveVersionProfile(fingerprintFromManifest(manifest))` → `exact / ch12 / allow=true / warnings=[]`。 |

## 3. 需求与线 B 验收项核对

| 需求出处 | 核对结论 | 证据 |
|---|---|---|
| t11 §4.2-1 五类脚本字段解析、未知字段安全降级不抛异常 | **通过** | 6,065 文件 0 threw；`diagnostics` 覆盖坏数值/未知取值；`.ani` 117,679 全量 0 异常 0 诊断；未知全局/帧标签安全停止并记诊断。 |
| t11 §4.2-2 版本标识（§5 指纹）、校验、缺失回退；A5 可覆盖 | **部分不通过** | A12/A5 逐字段与 examples 一致、8/8 resolution-cases、A5→`pvf-only/allow=false`、精确指纹→`exact` 均过；但 drifted 绕过结构校验且生产路径无结构校验（RB-01）；`exact` 的 exe 不符分支为死代码（RB-02）。 |
| t11 §4.2-3 技能/伤害：CD/MP/倍率/暴击/浮动从 PVF 数据与版本档案/回退表读取，替换 `dungeonEngine.ts` 写死值 | **模块层部分通过**（主引擎接线归 t20，见 §5） | `resolveCooldown/resolveMpCost` 实测用真实 `.skl`（moonlightslash dungeon 4000 / pvp 5000、MP 17→130 Lv1/Lv50）；`computeDamage` A12 下 `fallbackUsed` 含 4 项；**但** 4 个 profile 系数（`crit.backAttackRate`、`scales.*`、`multiplier.damageBonusPercent`、`monster.attackSpeed.permilleBase`）从未被消费（RB-04）。 |
| t11 §4.2-4 怪物：移速 `.mob` px/s×dt 不再 `/260` clamp；attackDelay/think/destination/cooltime/sight/vision/warlike/keep distance 读取；攻击距离回退链 `.ani`→`.atk hit info`→配置默认+告警；覆盖追逐/攻击/受击/死亡 | **通过（数值/字段层）** | `resolveMonsterProgression` goblin 300/300、botticelli 900 px/s，无 `/260`；`resolveMonsterReach` 147→`ani.attackBoxes` / 100→`atk.hitInfo.unconfirmed`+告警 / 缺省 72 或 180+告警；`decideMonsterAction` 覆盖 dead/suspended/damage/down/attack/stay/move；`role 3=Boss`、`role 4=normal`。`.mob [ability category][HP MAX]` 已解析但 `computeMonsterMaxHp` 未消费（RB-04 同一根因，归 observation）。 |
| t11 §4.2-5 t33 rev2 combat/monster 系数三态；未实证走显式回退表、provisional、不得写成 verified | **通过** | A12 `combat{unverified:9, verified:6}`、`monster{unverified:17, verified:1}`，无 provisional、unverified 全为 null；7 个 verified 有来源；17/17 fallback-policy 路径在 `PROVISIONAL_FALLBACKS`；把 `crit.rate` 改 `verified 0.75` 后行为确实改变（实测 `crit=true`）。 |
| t11 §4.2-6 node:test 覆盖解析/配置/伤害/怪物；tsc/build/test:wasm | **通过** | §2 表。 |
| t11 §4.2-7 接线说明（导出符号/调用约定/集成步骤） | **通过（有瑕疵）** | `docs/impl/line-b-data-ai.md` §2/§8 已列；§3.2 第 1 条对 `exact` 的描述与实现不符（RB-02）。 |
| t11 §5.3-4/5 unknown→rejected 不得套用 A12；`pvf-only` 仅命中 profile 且 engine=null | **部分不通过** | `{pvf:{sha:'0'*64,size:1234}}` 无 exe 无 structure → `unknown/rejected`（对）；**但** `{pvf:{sha:'9'*64,size:A12.size}}`（无 exe、无 code、无 structure）→ `drifted/ch12/allow=true`；仅 structure 三项 true（无任何指纹）→ `drifted/ch12/allow=true`（RB-01）。 |
| t11 §5.3-6 失败可观测（版本识别/回退写入诊断字段） | **通过（记录层）** | `VersionResolution.resolution{warnings…}`、`onLog`、`dataDiagnostics`；但警告文案把「未提供」当软放行（行为问题归 RB-01）。 |
| t11 §5.4 OPFS/IDB 隔离：ch12 沿用旧根、非 ch12 用 v2 根；`manifest_latest` 兼容 + 版本槽 + 指针槽；回退校验 sha/profile，绝不跨版本 | **通过（纯函数与 worker 代码）** | `cacheKeys.test.ts` 4 项；`opfsRootForProfile('ch12')='dnf-a12-pvf-opfs-v1'`、`ch5→dnf-pvf-opfs-v2-ch5`；`manifestMatchesProfile(A12 manifest, ch5)=false`；worker `init` 接受 `profileId`，切 profile `resetCacheNamespace`。注意：pvfWorker 层没有集成测试（RB-09）。 |
| t11 §4.2 接口契约：`hitStop?` 仅字面解析、缺失 undefined+诊断不写死 60；`knuckBack/bounce/forceHitStunTime` 可选；`damageReaction` 四值先匹配 `damage except human`；`attackType` 不破坏既有类型、变体归 unknown+诊断 | **通过** | 实测回放：`[hit stop]` 0 个 → 3570 条 `atk.hitStopAbsent`；`[force hit stun time]` 1 个=1000；`[bounce]` 125 个→125 解析；`[knuck back]` 515 个文件全解析；`attack1 damageBonus -15`、`push 30/lift 30`；四值码表 none0/damage1/down2/except human3。 |
| 写范围不越界 | **通过** | 线 B 声明改动 = `data-pvf/**`(15 新)、`tests/data-pvf/**`(4+夹具)、`pvfCatalog.ts`/`pvfFormat.ts`/`pvfWorker.ts`、`tsconfig.json`(+1 行)、`docs/impl/line-b-data-ai.md`。`tsconfig` diff 仅 `"allowImportingTsExtensions": true`（captain 已授权）。`main.ts/dungeonEngine.ts/a12Client.ts/input.ts/types.ts` 的 diff 中 `data-pvf|computeDamage|decideMonsterAction|resolveVersionProfile|parseMobScript` **0 命中**（这些改动属线 A/协议线）；`pvfCatalog/pvfFormat/pvfWorker` 的 diff 中 `physicsProfile|protocol|computeMoveVelocity|iNet|PacketCodec` **0 命中**；`dungeonEngine/main/a12Client/input/types` 中对 `data-pvf` 引用 0 处（未接线，见 §5）。`core/**`、`public/wasm/**`、`tests/golden/04`、`tests/baseline/**`、`src/protocol*/**`、`src/data/**`、`client-patch-ch12/manifest.json` 的改动均非线 B 特征。 |
| 遵守服务器权威边界（t8 §2.2） | **通过** | `combat.ts:1-9`、`monsterAi.ts:1-4` 头部声明本地模拟，不写服务端状态/不决定经验掉落翻牌评分；`data-pvf/**` 无 `fetch/sendCmd/WebSocket`（仅注释）；伤害/暴击/CD/MP 为纯函数；「服务端只收 1:42 击杀与 1:49 评分」与 t8 一致。`computeMonsterMaxHp` 的 HP 为本地 provisional 兜底（不覆盖服务端 0:29）。 |
| 无 TODO/FIXME | **通过** | §1 静态扫描 0 命中。 |
| 证据可信（构建/golden/新增测试） | **通过** | §2 全部独立复跑一致；t13 自述的 28 modules、t15 的 30 modules 差异来自并行新增模块，不是线 B 问题。 |

## 4. 结构化 findings

### RB-01（**high**）：drifted/compatible 绕过结构校验，且生产路径从不提供 `structure` → 换 PVF 时静默允许 A12 引擎常量

- **file**：`web-client/src/data-pvf/profileResolver.ts` **line 111**（与 :110、:132-139 同根因）；`web-client/src/pvfWorker.ts` **line 390**（离线分支 :403 同）。
- **problem**：
  1. `matchProfile` 的 drifted 放行条件是 `driftPolicyAllows(profile) && anyEvidence && structOk !== false`（:111）。`structOk` 由 `structurePassed(fp)` 得出，`fp.structure` 未提供时返回 `null` → `null !== false` 为真 → **结构校验未提供即视为通过**。同时 `anyEvidence = codeMatch || exeOk || softHits.length > 0 || structOk === true`（:110）中 `softFingerprintHits`（:40-60）含 `pvf.size/entries/header.*/legacyXor/scriptVersion/entryCounts` 与 **`exe.sha256` 自身**（:45）。因此：exe 命中（换 PVF 不换主程序＝t6 §5 的标准场景）只要 pvf 有 sha 且不匹配，就足够 drifted；甚至 exe 不命中但 pvf.size 命中（:48）也够。
  2. `compatible` 分支 `if (exeOk && softHits.length >= 1)`（:132）中 `softHits` 恒含 `exe.sha256`（:45），所以**仅 exe 命中**即 compatible；`structOk === false` 才会拒绝，`null` 同样放行。
  3. `pvfWorker.initEngine` 网络成功/离线回退两处都调用 `resolveVersionProfile(fingerprintFromManifest(mfJson))`（:390、:403），**不传 `structure`**；全 `src` 搜索 `headerOk|listsOk|ruleFilesOk|structure:` 只有 `profileResolver.ts/types.ts`，**无任何 §6.3 结构校验实现**（PVF 头、核心 `.lst`、ruleFiles 必填 tags、字段抽样、资源）。
  4. 实测战争证据（当前字节，node 探针，deps 见 §6）：
     - `{pvf:{sha:B*64,size:158170460+4096},exe:A12 exe}` → `drifted / mode=drifted / ch12 / allow=true`；warnings 自认「结构校验未提供（按软指纹放行，需调用方补校验）」。
     - `{pvf:{sha:C*64,size:99000000},exe:A12 exe}`（完全陌生 PVF）→ `drifted/ch12/allow=true`。
     - `{pvf:{sha:E*64,size:158170460},exe:{sha:F*64,file:'DNF.exe'}}`（陌生 exe、仅 size 巧合）→ `drifted/ch12/allow=true`。
     - `{pvf:{sha:9*64,size:77777777},structure:{headerOk:true,listsOk:true,ruleFilesOk:true}}`（无 exe、无 code）→ `drifted/ch12/allow=true`。
     - `{exe: A12 exe}`（无 pvf）→ `compatible/ch12/allow=true`。
  - **影响**：t11 §5.3-2「drifted：pvf sha 不等，但结构校验通过…且 driftPolicy 允许」，t6 §6.2 表「drifted | code 或 exe 命中，pvf sha256 不等但**结构校验（§6.3）通过**」；t6 §490「driftPolicy 处理需 D2 实现结构校验后才能启用」。线 B 文档 §3.2-2 主动放宽为「或结构未提供时至少命中软指纹」，与需求冲突。换 PVF 后打开 `/webplay/`，worker 会返回 `engineConstantsAllowed=true`+仅警告，t20 按 §8.2 把 A12 `PhysicsProfile` 交给运行时 → 异常 PVF（tag/帧表/结构不兼容）上套 A12 行走/重力/受击常量，且没有遮罩或拒绝路径。这是「支持后续更换 PVF 兼容」的核心安全门，必须打回。
- **requiredFix**：
  1. `profileResolver.matchProfile`：drifted 与 compatible 都以 `structOk === true` 为硬条件（`null` 与 `false` 均不匹配）；`anyEvidence` 不得把 `pvf.size` 单独当证据（至少要求 `codeMatch || exeOk`，或结构通过）；`softFingerprintHits` 不要把 `exe.sha256` 重复计入「软指纹」。失败时返回 `matched:null`，由 `resolveVersionProfile` 归 `unknown/rejected`（`engineConstantsAllowed=false`、`profile=null`）。
  2. `pvfWorker`：实现 t6 §6.3 结构校验（PVF 头 guidLen/formatVersion/fileCount/treeLength、核心 `.lst` 存在、`etc/etcparameter.etc` 必填 tags、`.chr/.mob/.skl/.atk/.map/.ani` 各一可解析样本、audio.xml 可读），把结果作为 `fingerprint.structure` 传给 `resolveVersionProfile`；或在 structure 缺失时对非 exact 直接 `rejected` 并遮罩。`exact` 路径可保留软指纹加速，但 `structure` 一旦提供且 `headerOk/listsOk/ruleFilesOk` 任一 false 必须拒绝。
  3. 回归测试：`{真实 manifest 只改 Script.pvf sha, 同 exe, 无 structure}` → `rejected/allow=false`；`{exe 命中 A12、pvf sha 大小都不同, structure 全 true}` → `rejected/allow=false`；`{pvf 精确但 exe 不符}` 与 `{exe 仅命中}` 的预期（与 RB-02 一起定）；更新 `docs/impl/line-b-data-ai.md` §3.2 第 2/3 条。
  - 复现：`node <探针>`（§6 命令）；断言位于 `tests/data-pvf/versionProfile.test.ts:90` 的 drifted 正向用例若删掉 `structure` 参数，会得到与需求相反的 `drifted/allow=true`。

### RB-02（medium）：`exact` 的「exe 不符记告警」分支不可达，行为（rejected）与文档（仍 exact 并告警）相反

- **file**：`web-client/src/data-pvf/profileResolver.ts` **line 96-104**；`docs/impl/line-b-data-ai.md` line 74。
- **problem**：外层条件 `if (!det.exe || exeOk || !exe)`（:96）与内层告警条件 `if (det.exe && exe && !exeOk)`（:97）互斥（外层为真时 exe 不符不可能同时成立）→ 告警分支是死代码。实测 `{pvf: A12 exact sha+size, exe:{sha:'7'*64}}` → `unknown/rejected`（不是 exact，也不是 drifted）。而 `docs/impl/line-b-data-ai.md` §3.2 第 1 条写「observed exe 也应匹配；observed exe 缺失不否决，但**exe 不符记告警**」并列为 exact 分支，`tests/data-pvf/versionProfile.test.ts` 没有覆盖 exe 不符的用例。t6 §6.2 表要求 exact 的 exe 也全等，所以**行为本身**（rejected）是保守可接受的，错的是文档/测试与代码不一致，且 t20/t24 会按文档以为 exe 不符仅告警继续使用。
- **requiredFix**：二选一并保持一致——(a) 按 t6 表：exe 不符不得 exact，落到 `unknown/rejected`，删掉死告警分支，把 `docs/impl` §3.2 第 1 条改成「exe 不符 → not exact（rejected 或 drifted 按 RB-01 的结构门）」；(b) 若确需「pvf 主键、exe 仅告警」，则把外层条件改成只看 `!det.exe || def:exe=?`（并写明这是对 t6 的偏离、需 captain 裁决）。补 `{pvf exact + exe 不符}` 的回归测试。

### RB-03（medium）：37 列 `[level info]` 被 32 列上限拒收，`summonsandorex.skl` 整张等级表丢失（t15 F1，独立复现）

- **file**：`web-client/src/data-pvf/sklParser.ts` **line 114**（诊断文案另见 :156、:202）。
- **problem**：`if (!Number.isInteger(cols) || cols < 1 || cols > 32) return { cols: 0, rows: [] }`。真实 PVF `skill/mage/summonsandorex.skl` 顶层与 `[pvp]` 段 `[level info]` 首值均为 37（3 行 × 37 列）。我的回放结果（`%TEMP%\review-b-replay.json`）：`genuineDiffs` 2 项（`levelInfoCols` 导出 37 → 解析 0；`levelInfoRows` 导出 3×37 → 解析 `[]`），全量 1,351 个 `.skl` 仅此 1 个；诊断 2 条 `skl.badLevelInfo`。根因继承自 HEAD `pvfCatalog.ts`（旧上限 `nums[0] > 0 && nums[0] <= 32`，已被 t13 替换，**现在 pvfCatalog.ts 已不再有独立 32 上限**——`grep` 仅剩无关的 `id === 32`/`Math.max(120, width-32)`，修改点唯一在 `sklParser.ts`）。影响：该技能 PvE/PvP 等级数值表为空，t20 接线后 `resolveSkillMultiplierFromLevelInfo` 回退 1/0 并告警；1/1,351（0.074%）非阻断，但是数据驱动完整性的真实缺口，t5 证据早已显示 37 列存在。
- **requiredFix**：把上限放宽到 `≥64`（或改为「`cols ≤ nums.length-1` 且 rows ≥ 1`」的数据驱动校验）；同步改诊断文案 `首值不在 1..32 或为空` → 新范围；补一条 37 列 `levelInfo` 的真实夹具单测（断言 `cols===37`、`rows.length===3`、`rows[0].length===37`）；更新 `docs/impl/line-b-data-ai.md` §4.4。修复后重跑 `replay-a12-scripts.mjs`，期望 `genuineDiffs` 为空。

### RB-04（medium）：profile 中 verified 系数有 4 个从未被模块消费——「换配置即生效」在这些字段上不成立

- **file**：`web-client/src/data-pvf/combat.ts` **line 27**（`PROVISIONAL_FALLBACKS['combat.crit.backAttackRate']` 为死条目）、**line 213-230**（crit 解析不读 `backAttackRate`）、**line 259**（`damagePercent / 100` 硬编码，未读 `combat.scales.percent=100`）、**line 243**（`damageBonus` 与 `combat.multiplier.damageBonusPercent` 无关联）；`web-client/src/data-pvf/monsterAi.ts` **line 433-470**（`computeMonsterMaxHp` 有 `mob` 参数，但未用 `mob.hpMaxMultiplier`）；`monster.attackSpeed.permilleBase=1000` 在 `data-pvf/**` 无任何 `resolveCoef` 调用。
- **problem**（node 探针，当前字节）：
  - 把 `profile.combat.crit.backAttackRate` 设为 `verified 0.9` 后调用 `computeDamage({profile:P', attackPower:100, critRate:0.1, backAttack:true, rng:()=>0.5})` → `crit=false, critRateUsed=0.1`，结果与默认 A12 完全一致；`fallbackUsed` 里也没有 `combat.crit.backAttackRate` → 该键在 `PROVISIONAL_FALLBACKS` 中登记但 `computeDamage` 从不 `resolveCoef` 它。文档 §5.2 写「背击时若给了 `backAttackCritRate` 则用它，否则沿用 `critRate`」，即 profile 的 `backAttackRate` 永远无效。
  - 把 `profile.combat.scales.percent` 设 `verified 50` → `computeDamage` 仍 `damage=200`（与 A12 默认的 `200` 相同），说明 `scales.percent` 未消费（`scales.attributeRead/statusRate/skillFlat` 同样未被 `data-pvf/**` 读取；它们可能由 t20/线 A 使用，但模块层「verified 系数」名不副实）。
  - `computeMonsterMaxHp(P, 10, 2, 0, 10, {hpMaxMultiplier: 80})` 与 `{hpMaxMultiplier: 1}` 结果同为 `2083` → `.mob [ability category][HP MAX]`（goblin=70、botticelli 等）解析出来了但 HP 公式不使用；t13 文档 §6/§10 也承认。
  - `combat.multiplier.damageBonusPercent`（schema 有、profile 为 unverified null）在 `computeDamage` 中从不读取；`monster.attackSpeed.permilleBase`（verified 1000）不被 `monsterAi.ts` 读取（`attackSpeed` 只解析不消费）。
  - **影响**：文档 §5.1 承诺「t4 校准后只改 profile/回退表，不改逻辑」，但上述键即使改为 verified 也没有消费代码；t15 的复跑只验证了 `crit.rate` 一项。它不破坏安全，但让「版本配置驱动」在这几个字段上只是表面数据。
- **requiredFix**：(a) 明确每个 profile 键的消费者：`crit.backAttackRate` 在 `computeDamage` 的 backAttack 分支 `resolveCoef`（缺 `backAttackCritRate` 时用）并补测试；`scales.percent` 用于 `damagePercent/100`（或 `resolveAtkNumber` 的默认值来源），`damageBonusPercent` 用于 `damageBonus/100`；`monster.attackSpeed.permilleBase` 用于缩放 `.mob [attack speed]`（或迁移到 t20 并在文档标「未消费」）。(b) `computeMonsterMaxHp` 要么消费 `mob.hpMaxMultiplier`，要么删除未使用的 `mob` 参数并在 docs §10 明示（避免 t20 误以为已接入）。(c) 若某键设计上不消费，不得在 `PROVISIONAL_FALLBACKS` 留死条目；文档中把「未消费」单列一节。(d) 补「改 profile 值→行为改变」的参数化测试（覆盖每个 verified 键）。

### RB-05（medium）：`decideMonsterAction` 用 `num()` 直读回退表，多数未实证常量不产生 `fallbackUsed/warnings`，`provisional` 可被误标为 false

- **file**：`web-client/src/data-pvf/monsterAi.ts` **line 243-245**（`num()` 只取值不登记）、**line 276-278**（`windupMs/totalMs/verticalTolerancePx` 直读）、**line 323-327**（jitter 只在「本 tick 恰好结束攻击」才 push `fallbackUsed`）、**line 372-376**（`yScale` 仅当 `toPxPerSec` 已回退才告警）、**line 304/317/419/451/495**（`downMs/minMs/maxMs ??500/Math.min(4,…)`）、以及 `combat.ts:417/428/432`（`min/max` 等 `num()` 使用点）。
- **problem**：实测 `decideMonsterAction(P, botticelli, stay, target, dt=16.7)` 的 `provisional` 由 `resolveMonsterProgression`（`toPxPerSec` unverified→回退 1.0）点亮，但攻击时点 220/520ms、jitter 0.75/0.35、`dy` 容差 28、Y 缩放 0.65、倒地 620ms 均为字面量回退，未逐项写入 `fallbackUsed`/warnings；若将来 t4 把 `monster.moveSpeed.toPxPerSec` 校准为 verified，则 stay/move 分支 `provisional` 可能变成 `false`，但 attack 仍用未实证 220/520/jitter 而不告警（`provisional=false` 与事实不符）。t11 §4.2-5 要求「未实证项…逐项告警」，t13 文档 §5.1/§6 宣称逐一告警，实际只覆盖了部分。
- **requiredFix**：所有 `num(key)` 改为经 `resolveCoef(key, undefined, warnings, fallbackUsed)`（或在 `num` 内登记）；attack 分支的 windup/totalMs/jitter 告警移到使用点（tick 一次即可），Y 缩放与 `downMs` 无条件登记；`provisional` 改为「本次决策实际消费了任何未实证值」的统一判定（含 `num` 命中回退表）。补测试断言每个分支的 `fallbackUsed`。

### RB-06（low）：3 个 `fallbackUsed` 键未在 `PROVISIONAL_FALLBACKS` 登记 + 若干内联阈值未入表（t15 F2，独立复现）

- **file / line**：`web-client/src/data-pvf/combat.ts:292`（`ext:combat.skillMultiplier`）、`web-client/src/data-pvf/monsterAi.ts:82`（`atk.hitInfo.unconfirmed`）、`web-client/src/data-pvf/monsterAi.ts:146`（`ext:monster.moveSpeed.missingDefault`）；内联阈值：`monsterAi.ts:305` `s.hitstunMs || 320`、`:367` `absDx > reachPx*0.85 || absDy > 20`、`:370` `absDx > 12`、`:374` `absDy > 6`、`:419` `hitRecovery ?? 500`、`:451/:495` `Math.min(4, …)`；`combat.ts:112` `PROVISIONAL_FALLBACKS[path]` 缺登记时静默用 0（`describeFallback` 仅文案）。
- **problem**：`verify-config-fallbacks.mjs` 复跑输出 `INFO fallback.unregistered-used-keys` 列出上述 3 个键；`fallbackUsed` 中的键不可枚举反查（包括 `ext:monster.moveSpeed.missingDefault` 这种「缺 `.mob` 字段」的默认值没有来源/备注）；`decideMonsterAction` 的 0.85/20/12/6/320/500/4 不在集中表，无法被 t4 校准统一替换。
- **requiredFix**：3 个键补进 `PROVISIONAL_FALLBACKS`（带 source/note、明确非 PC 实证），或改记为 `warnings`-only 不进 `fallbackUsed`；内联阈值集中为 `PROVISIONAL_FALLBACKS` 常量（`ext:monster.attack.reachRatio`、`ext:monster.attack.stopDistancePx` 等）；`resolveCoef` 遇到缺登记 path 时 `console.warn`/告警含 path（已含）并补回归测试。

### RB-07（low）：`pvfWorker` 两个死变量

- **file**：`web-client/src/pvfWorker.ts` **line 93-94**（`currentManifest` 只有赋值 :395/:406 与重置 :157，从未读取；`unvalidatedManifestWarn` 从未被读取或赋值）。
- **problem**：为版本隔离加的声明未使用（tsc `noUnusedLocals` 未开故未报）；`unvalidatedManifestWarn` 暗示的「未校验 manifest 告警」功能不存在。
- **requiredFix**：让 `unvalidatedManifestWarn` 真正在离线回退未校验时置位并返回诊断（或在 `revision` 警告里带 `manifestFromCache` 来源），否则删除；`currentManifest` 删除或用于导出给诊断。

### RB-08（low）：`atkParser` 两处小瑕疵（hitStop=0 误报缺失；`[pvp]` 段诊断丢失）

- **file**：`web-client/src/data-pvf/atkParser.ts` **line 304**（`if (!out.hitStop)`，对合法值 `[hit stop] 0` 仍记 `atk.hitStopAbsent`「无标签」）、**line 324-328**（`pdiag = new DiagnosticCollector()` 未并入 `diag.items`）。
- **problem**：前者在将来 PVF 给出 0 值时误报；后者 `[pvp]` 块内的坏数值/未知取值诊断被丢弃（`diagnostics` 只含主段）。
- **requiredFix**：用 `out.hitStop === undefined` 判断；`pvp` 诊断合并进返回 `diagnostics`（前缀 `#pvp` 区分）。补对应单测。

### RB-09（low）：测试缺口（不覆盖本轮发现的边界）

- **file**：`web-client/tests/data-pvf/**`（`versionProfile.test.ts:56-173`、`scriptParsers.test.ts`、`combatMonster.test.ts`）。
- **problem**：55 项测试覆盖真实夹具、四态、回退链与 8/8 resolution-cases，**但未覆盖**：(1) `structure` 缺失/仅软指纹时的 drifted 判定（现有 drifted 用例都带全 true 的 structure，:90）；(2) 37 列 level info；(3) profile verified 系数（`backAttackRate`/`scales.*`/`damageBonusPercent`）改值后行为是否改变；(4) `pvfWorker` 层的 `profileId` 切换/缓存槽/离线回退（只有 `cacheKeys` 纯函数 4 项）；(5) `[hit stop] 0` 与 `[pvp]` 诊断；(6) `tests/data-pvf/*.test.ts` 不在 `tsconfig.json` 的 `include`（`["src"]`）内，`tsc --noEmit` 不检查测试自身类型（t15 §4 F4 已提）；(7) 不被 `scripts/baseline.mjs` 收集（t13 文档 §10 已声明）。
- **requiredFix**：按 RB-01/03/04/08 的 requiredFix 新增用例；由 t17/t20 把 `tests/data-pvf` 纳入 tsc（`include` 扩展或独立 `tsconfig`）与 `baseline.mjs` 收集。

## 5. 范围边界与非线 B 事项（不计为 t13 缺陷）

- **主引擎未接线**：`dungeonEngine.ts`/`main.ts`/`a12Client.ts`/`input.ts`/`types.ts` 对 `data-pvf` 引用 0；`dungeonEngine.ts:3409` 仍 `Math.random() < 0.28`、`:1604` 仍 `1.65 + level * 0.13`（行号为当前并行线改动后的位置）。按 t11 §4.5 写范围表，`main.ts`/`dungeonEngine.ts` 由 t20 接线，线 B 禁改；故「硬编码是否已替换/纯随机是否替换」的结论只能是**模块层已完成、运行时尚未生效**。t20 接线后必须重跑本报告 §2 的 35 项断言 + 55 项单测 + 真实浏览器技能/怪物端到端验证。
- **tracked `dist` 未随 src 重建（t15 F3）**：本审查时 `web-client/dist` 已含 `index-BofeWPuO.js`/`pvfWorker-CEZj4cPo.js`/`css`，与我临时 outDir 产物名一致，t9 基线 13/13（含 dist-consistency）通过；`git status -- dist` 的 4 项改动为并行整合线重建（03:39:48），不属 t13。
- **A5/ch5 的 transport/资源与 pvf-only 端到端**：`t24/t31` 范围；线 B 只提供 `A5_DRAFT_PROFILE`（engine/combat/monster 全 null）+ `resolveVersionProfile` 的 `pvf-only` 分支（实测 exe 指纹→`compatible/pvf-only/allow=false`）。真实 A5 资源未落盘，无法验证结构校验/换 PVF 真场景（这正是 RB-01 修复后 t31 的验证点）。
- **`.ai` think 解释器**：t3 U1/U2 未确认，线 B 文档 §10 已声明不做；不列为缺陷，但 `decideMonsterAction` 当前是「web 现状 AI 的数据化版本」，不是 PC `CNRDAIThink` 等价物——t20/t24 应对「行为与 PC 一致」保持如实标注。
- **`hitStop=60`/`g=-1500`/`vz=430` 等未实证值**：线 B 未把它们写成 verified；`PROVISIONAL_FALLBACKS`/profile 中 `hitStop` 字面缺失→undefined+诊断（3,570 条），符合 t11 裁决。
- **`.mob [ability category] [HP MAX]` 与 `computeMonsterMaxHp`**：作为 RB-04 的 observation 子项；4 个 `ext:` 条目（`yScale`、`windupMs`、`totalMs`、`hitRecovery.downMs` 等）是 web 现状回退，不宣称 A12 事实。

## 6. 复现命令（均在 `web-client` 下；仅写 `%TEMP%`）

```powershell
npx tsc --noEmit
npm run build -- --outDir "$env:TEMP\review-b-dist-out" --emptyOutDir   # 等价编译验证，不写 tracked dist
npm run test:wasm
node --test tests/data-pvf/cacheKeys.test.ts tests/data-pvf/combatMonster.test.ts tests/data-pvf/scriptParsers.test.ts tests/data-pvf/versionProfile.test.ts
node scripts/line-b/verify-config-fallbacks.mjs --json "$env:TEMP\review-b-config.json"
$env:PYTHONDONTWRITEBYTECODE='1'
python scripts/line-b/dump-a12-scripts.py --out "$env:TEMP\review-b-a12-scripts.json"
node scripts/line-b/replay-a12-scripts.mjs --texts "$env:TEMP\review-b-a12-scripts.json" --json "$env:TEMP\review-b-replay.json"
python scripts/line-b/dump-a12-anis.py --out "$env:TEMP\review-b-a12-anis.bin"
node scripts/line-b/replay-ani.mjs --bin "$env:TEMP\review-b-a12-anis.bin" --t5 ../analysis/pvf/ani.json --json "$env:TEMP\review-b-replay-ani.json"
node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs
```

RB-01/04 探针（当前字节，Node 24 直接跑 TS）：

```js
// 1) drifted 绕过结构校验（等价于 pvfWorker 真实调用形态：只有 fingerprintFromManifest，无 structure）
import { resolveVersionProfile, A12_BASELINE_PROFILE as A } from "file:///F:/Project/IdeaProject/dnf-60-server/web-client/src/data-pvf/index.ts";
const exe = { sha256: A.detect.exe.sha256, file: "DNF.exe", size: A.detect.exe.size };
resolveVersionProfile({ pvf: { sha256: "c".repeat(64), size: 99000000 }, exe }); // → drifted / ch12 / allow=true
// 2) backAttackRate 不被消费、scales.percent 不被消费、mob.hpMaxMultiplier 不被消费：见 RB-04 文字，均以同方式 import computeDamage/computeMonsterMaxHp 探针验证。
```

## 7. 本审查的写入与副作用声明

- 仅新增/写入：`docs/review/line-b/round-1.md`（该目录此前不存在）。未修改 `web-client/src/**`、`web-client/core/**`、`web-client/tests/**`、`web-client/dist/**`、`src/main/java/**`、任何证据文件。
- 运行 `dump-a12-scripts.py`/`dump-a12-anis.py` 时设了 `PYTHONDONTWRITEBYTECODE=1`（避免刷新 tracked 的 `__pycache__`）；大中间产物（13.7MB txt、34.6MB bin）只写 `%TEMP%`，未写入仓库。构建只写 `%TEMP%\review-b-dist-out`；`web-client/dist` 保持审查开始时的字节（`git status -- dist` 与开始时一致）。
- 复跑得到的快照与 `docs/verify/line-b/evidence/data-pvf-sha256-snapshot.txt` 逐条一致；被审字节未在审查期间变化。
- 给 t15 的结论衔接：t15「通过验收」基于模块/解析层与 35 项断言；本审查新增的是 RB-01（high，换 PVF 安全门）与 RB-02/04/05/07/08/09，故 verdict 为 `needs_revision`，F1/F2（RB-03/RB-06）已如实收入。
