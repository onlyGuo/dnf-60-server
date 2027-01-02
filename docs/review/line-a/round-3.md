# 线 A 独立审查 · 第 3 轮（复审 t46）

- 任务：`t47`（review round 3）；被审任务：`t46`（repair-round-3，web-engineer-1，修复 t42 的 R2-A1..A10）。
- 审查者：`reviewer`；attempt `98a53399-19d8-47ef-a79b-14e2eb182804`。
- 审查时间：2027-01-01 07:58–08:1x（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`，HEAD `c25029d` + 未提交并行线改动。
- 依据：`docs/design/web-parity-plan.md` §4.1/§5（t11）、`docs/design/versioned-pvf-schema.md`（t6：`manifestVersion` 不做版本身份、`detect.pvf.sha256` 为内容指纹、`driftPolicy`/`evaluatePvfStructure`）、`docs/reverse/motion-physics.md`（t1）、`docs/reverse/combat-skill-damage.md`（t2）、`docs/compare/web-vs-pc.md`（t10）、`docs/impl/line-a-physics.md`（t46 修订）、`docs/verify/line-a/report.md`（t46 更新）、`docs/review/line-a/round-2.md`（t42）。
- 写范围：仅 `docs/review/line-a/round-3.md`（本文件）。未改产品源码、测试、构建产物；独立重编/重生成/探针产物只写入 `%TEMP%\t47-review-be324ad4\` 与 `%TEMP%\t47-version-probe.mjs`。

## 0. 结论（verdict）

**`pass`**。

t42 提出的 **2 high + 1 medium + 7 low（R2-A1..A10）已逐项修复并经独立复核**。关键结论：

- **R2-A1（high，版本身份）已修复**：版本身份改为内容指纹（`/api/update/manifest` 的 `Script.pvf` sha256/size + `DNF.exe`/`DNF_test.exe` sha256）→ 复用 t13 的 `fingerprintFromManifest` + `resolveVersionProfile`；`manifestVersion` 只作诊断/缓存键。独立探针 12/12 通过：manifestVersion 变而指纹未变 → 仍 ch12 exact + 诊断告警；PVF sha 漂移 + 真实 PVF 结构探针（头/目录 CRC/8 个 .lst/2 个 ruleFile/样本/audio.xml 全部可读）→ ch12 drifted + 告警；A5 指纹（DNF_test.exe sha）+ 结构通过 → ch5 compatible → pvf-only、`engineConstantsAllowed=false`；无结构不认 ch5；陌生 PVF → rejected；空清单 → rejected；网络失败 → `fetchFailed:true`（与 rejected 区分）。
- **R2-A2（high，枪手普攻）已修复**：枪手（job 2/5）普攻经 `basicAttackAtkPathFor` + `peekPvfAtk` + `resolveBasicAttackHit` 读 `.atk` 的 damageReaction/liftUp(px/s)/damageBonus/pushAside；手炮第 3 段读 `passiveobject/character/gunner/attackinfo/jumpbullethandcannon.atk`；旧硬编码 `launchVz 3.8`/`reaction down|damage` 已移除。PVF 实测字段与回退表一致（attack1 down/-30/150/100、attack2 down/-20/150/100、jumpbullethandcannon down/无 damage bonus/200/200），且实测确认 `character/gunner/attackinfo/attack3.atk` 不存在。
- **R2-A3（medium）已修复**：`preloadBasicAttackAtks(pctx)` 在 `main.ts onDungeonRoom` 触发预载；真实接线测试（`parseAtkScript`→`toLegacyAtkDef`→`resolveBasicAttackHit`）覆盖枪手 attack1..3 与手炮第 3 段；首击回退窗口已登记 §9#20。
- **R2-A4..A10 已修复**：`hitstunAfterHitMs` 消费（`aiCooldownMs` 兜底不再写死 320）、文档行号/计数/日期/§5.4/§9#18、`Reset()` 清 `Warnings/warnSeen` + 单测、TS 百分比伤害记为 t41 行为变化 + 对照测试、`wasm_diff_runner` 递归纳入 05（5 files/1140 frames）、`/api/update/manifest` 获取失败与 rejected 分离（可重试）、浮空怪/0x0E 归 t20 登记。

**独立复核**：`tsc` exit 0（3.37s）；`npm run build` exit 0（34 modules，dist JS `e9c18ace…`）；`npm run test:wasm` exit 0（**5 files / 1140 frames / 0 diff**，含 `line-a/05_wakeup_invuln.jsonl`）；`tests/physics` **33/33**；`baseline` **14/14**；线 A 探针 26/26、67/67、`invuln-probe` exit 0 OK、golden-audit 900/4/15 全过；**独立重编** wasm/golden.exe/diff_runner.exe 与仓库**逐字节一致**（`59b75e72…`、`9044b4b3…`、`f7576c09…`）；**独立重生成** 5 个 golden 与仓库行尾归一后 **5/5 MATCH**；01/02/03 与 HEAD 一致、04 未变、legacy 保留；浏览器加载冒烟 exit 0（当前清单走 exact→ch12，进入登录界面，零异常）。

无 blocker/high/medium 遗留。仅有 1 条非阻断低等级观察（见 §7），不影响 verdict。

## 1. 复审方法

- 冻结 t46 最终字节（哈希与 captain 核对清单一致，见 §3）后只读核对源码与文档。
- 复跑契约 verify 三条命令、`tests/physics`、`tests/baseline`、t14 四个探针、浏览器加载冒烟。
- 独立重编 `cmd/wasm`、`cmd/golden`、`cmd/diff_runner` 到 `%TEMP%\t47-review-be324ad4\`，与仓库 `public/wasm`、`dist/wasm`、`core/*.exe` 比对 SHA-256；独立运行重编 `golden.rebuilt.exe` 重生成全部 golden（01–04 + `line-a/05`）并逐字节比对；与 HEAD 04 副本、legacy 副本比对。
- 编写独立版本识别探针 `%TEMP%\t47-version-probe.mjs`（12 项），直接调用产品 `resolvePhysicsVersion`/`identifyPhysicsProfileId`/`probePvfStructureFromManifest`，使用真实 `http://127.0.0.1:8080/api/update/manifest` 与真实 `Script.pvf` Range 读取。
- 对 PVF 实测 `.atk` 字段与回退表、`profileData.ts` 生成一致性、data-pvf 是否被 t46 触碰做交叉核对。

## 2. R2-A1..A10 逐项关闭状态

| R2 | t46 声称 | 复审结论 | 复核证据 |
|---|---|---|---|
| R2-A1（high）版本身份用 manifestVersion | 已修 | **closed（通过）** | `physicsProfile.ts:588-690` `resolvePhysicsVersion`/`identifyPhysicsProfileId`：`fingerprintFromManifest` + `resolveVersionProfile`（候选含 `registerPhysicsProfile` 注入）；`manifestVersion` 仅诊断，变化时追加「不参与版本身份」告警（:664-668）。`pvfStructureProbe.ts` 新增（HTTP Range 读 PVF 头/目录 CRC/核心 .lst/ruleFile/样本/audio.xml），`resolvePhysicsVersion(manifest,{structureMaterials})` 按候选各自期望 `evaluatePvfStructure` 并取 exact>drifted>compatible。`main.ts:432-477` 取 `/api/update/manifest` → `resolvePhysicsVersion` → 非 exact 跑结构探针 → rejected/pvf-only 停遮罩/告警。**独立探针 12/12 PASS**（见 §3）：当前清单→ch12 exact；`version:'deadbeef00000000'` 且 PVF/exe 未变→仍 ch12 exact + 告警；漂移无结构→rejected；真实 PVF 结构探针 ok（formatVersion 86826、fileCount 205111、crcOk true、8 .lst 均存在、2 ruleFile、样本 chr3/mob3/skl3/atk6/map3/ani3、audio 可读）；漂移 + 真实结构→ch12 drifted + 告警（软指纹 scriptVersion/pvf.size/header.*/legacyXor）；A5 指纹 + 结构通过→ch5 compatible→pvf-only、allow=false、warnings 4 条；A5 无结构→rejected；陌生 PVF/exe（manifestVersion 恰为 ch12 采集值）→rejected；空清单→rejected；结构探针网络失败→`{ok:false,fetchFailed:true}`。单测 `physics.test.ts:414-495` 覆盖①②③④+注册。§11 与 `report.md:300` F3 已同步。 |
| R2-A2（high）枪手普攻硬编码 | 已修 | **closed（通过）** | `physicsProfile.ts:698-763` `basicAttackAtkPathFor`（job 2/5、atanimation、手炮 attack3 → `passiveobject/character/gunner/attackinfo/jumpbullethandcannon.atk`、非手炮空）、`resolveBasicAttackHit`（atk→PVF 字段；null→`attackFallbacks.gunner.*`）。`dungeonEngine.ts:1568-1614` 枪手分支 `basicAttackHitParams(…,true)` → `composeBasicAttackDamageTs` → 子弹 `launchPxPerSec: hit.liftUpPxPerSec`、`reaction: hit.reaction('damage except human'→'damage')`、`knockbackX: hit.pushAside`；旧 `launchVz: isHandCannon && comboStep===3 ? 3.8 : 0` 与 `reaction ... 'down':'damage'` 已删除（`rg` 无命中）。PVF 实测（`analysis/pvf/scripts/atk.json`）：`character/gunner/attackinfo/attack1.atk` damage bonus -30 / damage reaction `[down]` / push aside 150 / lift up 100；attack2 -20 / down / 150 / 100；`passiveobject/.../jumpbullethandcannon.atk` lift up 200 / push aside 200 / down（无 damage bonus）；`character/gunner/(at)attackinfo/attack3.atk` 实测不存在。回退表 `ch12.lineA.json` `attackFallbacks.gunner.{attack1,attack2,attack3}` 与上述一致（两份 JSON 字节一致 `0e9aca67…`）。`physics.test.ts:597-665` 对照通过。§9#19 登记 provisional（非手炮第 3 段回退、手炮第 3 段取子弹 atk）。 |
| R2-A3（medium）首击异步回退/无接线测试 | 已修 | **closed（通过）** | `dungeonEngine.ts:1664-1678` `preloadBasicAttackAtks(pctx)` 对 attack1..3 调 `loadPvfAtk`；`main.ts:1405-1411` `onDungeonRoom` 触发（与房间加载并行）。`physics.test.ts:597-665` 用真实 `parseAtkScript`→`toLegacyAtkDef`→`resolveBasicAttackHit` 断言 reaction/liftUp/damageBonus/pushAside 来自 `.atk`（三组枪手 + 手炮第 3 段 + 非手炮回退 + fallback 与 JSON 一致）。预载完成前仍回退的窗口写 §9#20（含「不改 peekPvfAtk，outOfScope」说明）。 |
| R2-A4（low）hitstunAfterHitMs 无消费点 | 已修 | **closed（通过）** | `dungeonEngine.ts:3671-3672` `mob.aiCooldownMs = Math.max(..., hit.delayMs > 0 ? hit.delayMs : this.profile.lineA.fallbacks.hitstunAfterHitMs)`；`rg ': 320'/'\|\| 320'/'\?\? 320'` 于该文件仅剩技能 `maxHoldMs: 320`/`maxLifeMs: 420 : 320` 等无关常量（非受击硬直）；单测 `physics.test.ts` 新增「R2-A4 hitstunAfterHitMs 消费点」源码锚点断言通过；§9#16 已更新。 |
| R2-A5（low）文档引用/计数/日期/§5.4 | 已修 | **closed（通过）** | `physicsProfile.ts:1031` 注释改 `profile.go:662-669`（实际 `func StandUpInvincibleTicks` 位于 profile.go:662-669，复核一致）；`docs/impl` 新增 `#### 5.4 受击-倒地统一约定`（:136）；§1 单测计数「33/33（physics 29 + wasm-crosscheck 4）」、§10 更新为 5 files/1140、29+4、14/14（:19/:229-238）；日期「t46 修订（2027-01-01）」；§9#18 列出 t20 验收项（golden 浮空怪：width>44、floatingHeight、`.ani 0x0E` 帧框；明确当前 width=36 goblin golden 不视为 BOX-03 已覆盖）。 |
| R2-A6（low）Go Reset 不清 warnings | 已修 | **closed（通过）** | `sim.go:226-244` `Reset()` 增 `w.Warnings = []string{}` + `w.warnSeen = map[string]bool{}`；`wasm-crosscheck.test.ts` 新增「replay → warnings 非空 → reset() → [] → 再 replay 重新告警」用例（本轮 33/33 通过）；wasm 重编 `59b75e72…` 同步 public/dist；`docs/impl` §13 记录。 |
| R2-A7（low）两内核伤害合成不同无对照 | 已修（provisional，归 t20） | **closed（通过，非阻断声明）** | `physicsProfile.ts:766-773` `composeBasicAttackDamageTs` 注释明确「百分比乘区非 A12 实证、Go 为加法简化式、统一归线 B/t20」；`dungeonEngine.ts:1580/1625` 两处（枪手子弹、剑士 melee）统一经该纯函数；`physics.test.ts:676-704` 对照用例（TS 85/100/116 vs Go `[80,94]/[115,129]/[185,199]`，源码锚点防误宣称）；§9#17 记 t41 行为变化 + §13 登记。 |
| R2-A8（low）05 未纳入 wasm runner | 已修 | **closed（通过）** | `tools/wasm_diff_runner.mjs` 新增递归 `listGoldenFiles`（跳过 `legacy/`，打印相对 goldenDir 的 POSIX 路径）；本轮 `npm run test:wasm` 实测输出 `PASS WASM line-a/05_wakeup_invuln.jsonl (240 frames, 0 diff)`、`ALL WASM GOLDEN PASSED: 5 files, 1140 frames, 100% bit-exact vs native`；`tests/baseline/wasm-golden.test.mjs` 期望更新为 5 文件/1140（baseline 14/14 通过）。 |
| R2-A9（low）config 获取失败并入 rejected | 已修 | **closed（通过）** | `main.ts:420-440`：`/api/launcher/config` 失败仅忽略（只取 bridgePort，不阻断）；主指纹取 `/api/update/manifest`；manifest 获取失败 → `showVersionFetchError`（:547-559，提示网络错误 + 「重试（重新获取清单与指纹）」按钮，不写死 rejected）；PVF 结构读取 `fetchFailed` → 同样 `showVersionFetchError`（:447-453）；真正的 `rejected`/`pvf-only` 才走 `showVersionReject`（:458-468）。§9#21/§11 说明决策。 |
| R2-A10（low）浮空怪/0x0E 未登记 t20 | 已修（文档） | **closed（通过，登记到位）** | `docs/impl` §9#18（:216）明确 t20 必须新增 golden 浮空怪场景（`.mob width>44`、`floatingHeight`、`.ani 0x0E` 帧框 hurtbox），并写明「当前 width=36 的 goblin golden 上 BOX-03 不视为已覆盖」；`docs/test/acceptance-matrix.md` 的矩阵登记由 t43/integrator 补（t46 outOfScope）。登记已足以让 t20 不误判 BOX-03 已覆盖。 |

## 3. 冻结快照、命令与证据（本轮实测）

**冻结快照 SHA-256（前 16 位）**：`main.ts e468603c`、`dungeonEngine.ts 8a4a0126`、`physicsProfile.ts ccc92b0e`、`pvfStructureProbe.ts 47af99cf`（新增）、`profileData.ts d68a48bb`、`src/data/profiles/ch12.lineA.json 0e9aca67` = `core/sim/profiles/ch12.lineA.json 0e9aca67`（7315 B）、`sim.go 0e4fbc9a`、`public/wasm/core.wasm 59b75e72` = `dist/wasm/core.wasm 59b75e72`（5,133,579 B）、`golden.exe 9044b4b3`（4,306,944 B）、`diff_runner.exe f7576c09`（4,326,400 B）、`tools/wasm_diff_runner.mjs 2360ee61`、`tests/baseline/wasm-golden.test.mjs` 已更新、`docs/impl/line-a-physics.md` 54,336 B。与 captain 核对清单一致。

| 检查 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `cd web-client; npx tsc --noEmit` | **exit 0**（3.37s；仅 npm 无关 warn） |
| 生产构建 | `cd web-client; npm run build` | **exit 0**（vite 6.4.6，34 modules，1.13s）；产物 `dist/assets/index-B1wd0c5Z.js e9c18ace…`（564,882 B）、`pvfWorker-MReVFexR.js 4fd8c382…`（87,347 B）、`index.html 0a9bea0a…`、`dist/wasm/core.wasm 59b75e72…` |
| wasm golden | `cd web-client; npm run test:wasm` | **exit 0**：`PASS WASM 01 (240)`、`02 (180)`、`03 (180)`、`04 (300)`、`line-a/05_wakeup_invuln.jsonl (240)`，均 `0 diff`；`ALL WASM GOLDEN PASSED: 5 files, 1140 frames, 100% bit-exact vs native` |
| 物理/跨内核单测 | `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/physics.test.ts tests/physics/wasm-crosscheck.test.ts` | **tests 33 / pass 33 / fail 0**（physics 29 + wasm-crosscheck 4；新增 R2-A1 版本识别、R2-A2/A3 枪手 .atk、R2-A4、R2-A6 Reset、R2-A7 对照） |
| 基线夹具 | `node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs` | **tests 14 / pass 14 / fail 0**（wasm-golden 断言已为递归 5 文件/1140 帧含 `line-a/05_wakeup_invuln.jsonl`） |
| Go 物理探针 | `node scripts/line-a/physics-probe.mjs` | **26/26 PASS**（ch5 engine=null → probe error，不沿用 A12） |
| TS 公式/版本/判定探针 | `node --experimental-transform-types --import ./scripts/line-a/ts-resolve-hook.mjs scripts/line-a/ts-profile-probe.mjs` | **67/67 PASS** |
| 起身无敌探针 | `node scripts/line-a/invuln-probe.mjs` | **exit 0**；`hpDropAfterWake: []`；`OK: Go 内核在无敌窗口内拦截了命中` |
| golden 审计 | `node … scripts/line-a/golden-audit.mjs` | **exit 0**：`SUMMARY frames=900 files=4 contiguous=true metricChecks=15 failed=0`；`legacy: 01/02/03 sameAsHead=true,true,true ; 04 sameAsLegacy=false`；落地帧 141 `vx 63.884 → -11`、起身帧 183 |
| **独立重编** | `cd web-client/core; GOOS=js GOARCH=wasm go build -o %TEMP%\t47-review-…\core.rebuilt.wasm ./cmd/wasm; go build -o …\golden.rebuilt.exe ./cmd/golden; go build -o …\diff_runner.rebuilt.exe ./cmd/diff_runner` | 均 exit 0；重编哈希与仓库**逐字节一致**：`59b75e7271e1ef37665fbd8d219053f3f62127f5a6d4e66dcad3001cb909443b`（5,133,579）= public = dist；`9044b4b32ac55c2c9dbe1cc2edec8d062ad14a85e95a6813992f6152b7119b9c`（4,306,944）= `core/golden.exe`；`f7576c09c47d14b0cd314e8257f62dec169af3f5635a1880df6ec9e1950bec9a`（4,326,400）= `core/diff_runner.exe` |
| **独立重生成 golden** | `%TEMP%\…\golden.rebuilt.exe ..\tests\core.json %TEMP%\…\golden-regen` | exit 0；生成 01–04 与 `line-a/05_wakeup_invuln.jsonl`；行尾归一后 **5/5 MATCH**（149,237 / 112,504 / 114,659 / 191,156 / 156,258 B） |
| HEAD/legacy 对照 | Python 读 `git show HEAD:web-client/tests/golden/...` | 01/02/03 `SAME_AS_HEAD`；04 `DIFF_VS_HEAD`（t12 授权重录，本轮未变）；`legacy/04 == HEAD 04` |
| **版本识别独立探针** | `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs %TEMP%\t47-version-probe.mjs` | **SUMMARY total=12 pass=12 fail=0**（真实 `/api/update/manifest`：files=1787、`Script.pvf eae8983d…`、`DNF.exe f8cb4d4e…`；exact / manifestVersion 变→exact+告警 / 漂移无结构→rejected / 真实 PVF 结构探针 ok（formatVersion 86826、fileCount 205111、crcOk、audio、8 .lst、2 ruleFile、样本 chr3/mob3/skl3/atk6/map3/ani3）/ 漂移+结构→drifted+告警 / A5 指纹+结构→ch5 compatible→pvf-only、allow=false / A5 无结构→rejected / 陌生→rejected / 空清单→rejected / 网络失败→fetchFailed） |
| PVF 实测对照 | 读 `analysis/pvf/scripts/atk.json` 的 gunner attackinfo/atk 与 jumpbullethandcannon | `character/gunner/attackinfo/attack1.atk` damage bonus -30、damage reaction `[down]`、push aside 150、lift up 100；attack2 -20/down/150/100；`passiveobject/character/gunner/attackinfo/jumpbullethandcannon.atk` lift up 200、push aside 200、damage reaction `[down]`（无 damage bonus）；`character/gunner/attackinfo/attack3.atk`、`character/gunner/atattackinfo/attack3.atk` 实测缺失 → 与回退表/路径一致 |
| profileData 生成可复现 | 独立按 `gen-profile-data.mjs` 规则重算与仓库 `profileData.ts` 比对 | `gen matches repo: true`（35,720 B，行尾归一） |
| 浏览器加载冒烟 | `node scripts/browser-smoke.mjs --url http://127.0.0.1:8080/webplay/ --timeout-ms 180000 --report %TEMP%\…\browser-smoke.json --screenshot %TEMP%\…\webplay.png` | **exit 0**；`ok=true, booted=true`，elapsedMs 4863；`loadingHidden=true`、`loginVisible=true`（当前清单走 exact→ch12 正常进入登录界面，未被版本遮罩拦下）；`hasDnfCore=true`、`webgl2=true`、canvas 960×480、`exceptions=0`、`consoleErrors=0`、`failedRequests=0`、`httpErrors=0`、requests=9 |
| TODO/FIXME | `rg` 于 `src/data`、`src/dungeonEngine.ts`、`src/main.ts`、`src/input.ts`、`src/types.ts`、`core/sim`、`core/cmd`、`tools/gen-profile-data.mjs`、`tools/wasm_diff_runner.mjs`、`tests/physics`、`tests/baseline` | **0 命中** |

## 4. 验收项复核（t12 / t41 / t46）

| # | t12 验收项 | 结论 | 说明 |
|---|---|---|---|
| 1 | 移动/奔跑/斜向/空中/前冲跳与属性缩放，城镇与副本一致 | **通过** | 探针 26/26、67/67 与 33 项单测通过；`main.ts` 城镇与 `dungeonEngine` 副本共用 `computeMoveVelocity`；`attrScale` 0.001、`selfMoveSpeed=0`。 |
| 2 | 重力/跳跃按校准来源并注明不确定性 | **通过（provisional 已标注）** | 1500 静态实证、430 provisional、60Hz 半隐式；TS 峰值 58.083 = golden 02；`docs/impl` §9#3-5。 |
| 3 | hitstop/硬直/击退减速/反弹按 docs/reverse 实证 | **通过** | `computeHitReaction` 两内核一致；`stepMonsterHurtTick` 与 Go 逐帧对拍；05 golden 验证起身无敌；R2-A2 枪手已走 `.atk` 数据路径（reaction 取自 PVF 的 down），两内核单位统一为 `[lift up] px/s × scale`。 |
| 4 | 命中判定 3D AABB + 帧数据，不再仅点入矩形 | **通过（含明确降级）** | 剑士普攻帧级、怪物攻击 3D、`applyHitboxDamage` 3D、Go `.ani` 0x0F + hurtbox width 同式；`.mob depth/floatingHeight`/`.ani 0x0E` 与 golden 浮空怪已在 §9#18 登记为 t20 验收项，**不视为 BOX-03 已覆盖**。 |
| 5 | 常量/参数从版本配置读取、可被 ch5/A5 覆盖、无硬编码 A12 值；不 clamp；PvP provisional | **通过** | 版本识别已改为内容指纹：manifestVersion 变化不改变 ch12 判定、PVF 漂移按 `driftPolicy`+结构校验、A5 指纹走 ch5→pvf-only、未知 rejected；枪手/剑士普攻均读 `.atk` 并可回退 profile 表；`speedRateMax` 不 clamp；PvP 3000/700 provisional。 |
| 6 | golden 01/02/03 0 diff；04 重录并保留旧值与依据；05 有效 | **通过** | 01/02/03 与 HEAD 逐字节一致；04 与 HEAD 不同（t12 授权重录，本轮未变）；05 独立子目录 240 帧，已由 `npm run test:wasm` 自动对拍（5 files/1140）；legacy 04 == HEAD 04；重生成 5/5 MATCH。 |
| 7 | 新增物理/判定单测全部通过 | **通过** | 33/33（physics 29 + crosscheck 4）；覆盖 R2-A1 版本识别、R2-A2/A3 枪手 `.atk` 接线、R2-A4 消费点、R2-A6 Reset、R2-A7 伤害对照；baseline 14/14。 |
| 8 | tsc / build / test:wasm 通过 | **通过** | 本轮实测均 exit 0；wasm/源码重编字节一致；build 产物与仓库 dist 一致（构建前后 JS 哈希均为 `e9c18ace…`、wasm `59b75e72…`）。 |

## 5. 版本/数据驱动与来源可追溯

- **版本身份（R2-A1 核心）**：候选档案来自 `PROFILES`（ch12/ch5 + `registerPhysicsProfile` 注入）；指纹只从 `/api/update/manifest` 的 `Script.pvf` 与 `DNF.exe`（优先）/`DNF_test.exe` 提取（`fingerprintFromManifest`）；`resolveVersionProfile` 按 `detect.pvf.sha256/size` + `detect.exe.sha256` 匹配；exact 直接命中（不经结构探针）；非 exact 且有任何指纹时，`pvfStructureProbe` 用真实 PVF 头/目录 CRC/核心 `.lst`/ruleFile/样本/audio.xml 生成结构观测，按每个候选自己的 `lists/ruleFiles/formatVersion` 期望分别 `evaluatePvfStructure`，取 exact>drifted>compatible；`manifestVersion` 仅诊断/缓存键并附变化告警。实测行为与 t6 schema、ch12 notes「身份以 detect.pvf.sha256 为准」一致。
- **driftPolicy**：PVF sha 漂移、结构通过、exe 命中、软指纹充分 → `ch12 drifted`（`engineConstantsAllowed=true`）并带告警；结构失败（我在单测中见 headerOk=false 场景）→ rejected。真实 PVF 结构材料下也得到 drifted，说明结构探针对 A12 PVF 的头/目录/lst/ruleFile/样本解析正确。
- **ch5/A5**：`DNF_test.exe` sha256 命中 + 结构校验通过 → `ch5 compatible` → `engine=null` → `mode=pvf-only`、`engineConstantsAllowed=false`、4 条告警；无结构不认（rejected）。真实 A5 资源仍缺失，本轮以「A5 指纹 + 结构通过」验证契约路径；真实 A5 PVF 的结构需在 t25/t31 用真实资源复核（属 ch5 线验收，不是本轮阻断）。
- **来源可追溯**：枪手 `.atk` 字段值由 A12 PVF 实测（-30/100/150、-20/100/150、200/200、down）并与回退表一致；`attackFallbacks` 三副本（JSON/Go/profileData）一致且由 `gen-profile-data.mjs` 可复现；`composeBasicAttackDamageTs` 注释明确百分比乘区非 A12 实证、Go 加法式差异归 t20；`hitstunAfterHitMs=320` 已消费且标 provisional（§9#16）。

## 6. 写范围与越界检查

- **t46 改动（均在其 inScope）**：`src/data/physicsProfile.ts`、`src/data/pvfStructureProbe.ts`（新增）、`src/data/profiles/ch12.lineA.json`、`src/data/profileData.ts`、`src/main.ts`、`src/dungeonEngine.ts`、`core/sim/sim.go`、`core/sim/profiles/ch12.lineA.json`、`tools/wasm_diff_runner.mjs`、`tests/physics/physics.test.ts`、`tests/physics/wasm-crosscheck.test.ts`、`tests/baseline/wasm-golden.test.mjs`（+ `golden-fixtures.test.mjs` 既有断言）、`core/{golden.exe,diff_runner.exe}`、`public/wasm/core.wasm`、`dist/**`（`npm run build` 重建）与 `docs/impl/line-a-physics.md`、`docs/verify/line-a/report.md`。
- **未触碰（mtime 早于 t46 开始 07:43）**：`src/pvfCatalog.ts`（02:58）、`src/pvfFormat.ts`（02:36）、`src/pvfWorker.ts`（05:03）、`src/a12Client.ts`（04:19）、`src/data-pvf/**`（最新 05:04）；`src/data-pvf` 未改，`pvfStructureProbe.ts` 是新文件放在 `src/data/`（线 A 范围），复用 data-pvf 只读导出。`tests/physics`、`tests/baseline` 属线 A 授权范围。未见越界写入 `src/main/java`、协议线/线 B 文件。
- 无 `TODO/FIXME` 残留（scope 内 0 命中）。
- 测试特判检查：`sim.go` 无场景/帧号特判（仅 `Reset` 清 warnings）；05 golden 由 `runScenario` 正常生成并经 wasm 对拍 240 帧；04 与顶层 4 文件断言未放宽；`wasm-crosscheck` 的逐帧对拍为真实 Go wasm 重放；`physics.test.ts` 的 R2-A2/A3/R2-A7 使用真实 `parseAtkScript` 与纯函数，源码锚点断言仅为防误宣称。

## 7. 非阻断观察（low，不影响 verdict）

| id | severity | file:line | 说明 | 建议 |
|---|---|---|---|---|
| R3-O1 | low | `web-client/src/data/physicsProfile.ts:645-652` | `structureMaterials` 逐候选评估时，把每个落选候选（如 ch5）的 `res.warnings` 一并并入 `allWarnings`；drifted 结果的告警中因此混入一条「未识别的客户端版本（matched=unknown → mode=rejected）…」的通用文案（探针实测 drifted warnings 共 4 条，其中 1 条属 ch5 候选的 unknown 提示）。不影响 `matched/mode` 与放行结论，仅日志噪音。 | 后续可在合并时过滤落选候选的通用 unknown 告警，或降级为 debug 诊断；本轮不阻断。 |

（其余无 blocker/high/medium。R2-A7 的 TS 百分比伤害与 Go 加法式差异为已声明的 provisional/归 t20 项，不属于本轮线 A 缺陷。）

## 8. 未复跑 / 边界

1. 未在浏览器内做战斗端到端（登录→选角→副本→普攻/受击/枪手）；本轮复跑浏览器**加载**冒烟（exit 0，进入登录界面、零异常），以及版本识别独立探针、单测与重编/重生成。R2-A2 枪手路径以 PVF 实测字段 + 真实 `parseAtkScript` 接线测试 + 源码核对为证据，未做浏览器实机。
2. 真实 A5 资源仍缺失（t23 failed）；R2-A1 的 ch5 路径以「A5 exe sha256 指纹 + 结构通过 → compatible → pvf-only」单测与独立探针验证契约；真实 A5 `Script.pvf` 的结构校验与 t7/t25/t31 真实资源端到端属 ch5 线后续验收，本轮不据此判线 A 失败。
3. 未启停服务端（8080 既有 java 进程）；仅只读访问 `/api/launcher/config`、`/api/update/manifest`、`/api/update/file`（Range）与 `/webplay/`。
4. 未评审并行线（线 B/协议线/ch5）改动；`tsc`/`build` 的 34 modules 含并行线代码（如 data-pvf 被线 A 只是引用）。
5. 本报告未改任何产品文件；临时产物在 `%TEMP%\t47-review-be324ad4\` 与 `%TEMP%\t47-version-probe.mjs`，可删除。

## 9. 复现命令

```powershell
cd web-client
npx tsc --noEmit
npm run build
npm run test:wasm                     # 5 files / 1140 frames / 0 diff，含 line-a/05_wakeup_invuln.jsonl
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/physics.test.ts tests/physics/wasm-crosscheck.test.ts
node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs
node scripts/line-a/physics-probe.mjs
node --experimental-transform-types --import ./scripts/line-a/ts-resolve-hook.mjs scripts/line-a/ts-profile-probe.mjs
node scripts/line-a/invuln-probe.mjs                 # exit 0 OK
node --experimental-transform-types --import ./scripts/line-a/ts-resolve-hook.mjs scripts/line-a/golden-audit.mjs
# 版本识别独立探针（本审查编写，位于 %TEMP%）：读实时 /api/update/manifest 与真实 Script.pvf 结构
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs (Join-Path $env:TEMP 't47-version-probe.mjs')
# 独立重编/重生成（产物仅写 %TEMP%）：
cd core
$tmp = Join-Path $env:TEMP 't47-review'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$env:GOOS='js'; $env:GOARCH='wasm'; go build -o "$tmp\core.rebuilt.wasm" ./cmd/wasm; Remove-Item Env:GOOS,Env:GOARCH
go build -o "$tmp\golden.rebuilt.exe" ./cmd/golden
go build -o "$tmp\diff_runner.rebuilt.exe" ./cmd/diff_runner
& "$tmp\golden.rebuilt.exe" ..\tests\core.json "$tmp\golden-regen"
```

环境：Node v24.14.0 / npm 11.9.0；Go `D:\application\go\bin\go.exe` go1.27.5 windows/amd64；vite 6.4.6；HEAD `c25029d`；8080 由既有 java 进程提供（未启停）。

## 10. 对 t20（integrator）的接口与提醒

1. **线 A 已可交付**：`npm run test:wasm` 现为 5 files/1140 frames，`tests/golden/line-a/05_wakeup_invuln.jsonl` 已被自动对拍；`tests/physics` 33/33、`baseline` 14/14。t20 接线后须重跑这些命令并确认 01/02/03 仍与 HEAD 一致、04 未变、05 有效。
2. **版本入口**：`main.ts start()` 现取 `/api/update/manifest` + `resolvePhysicsVersion(manifest, {structureMaterials})`。若 t20 接入 data-pvf 主循环或替换版本层，请保持「内容指纹识别 + manifestVersion 仅诊断」语义，不要退回 manifestVersion 身份；保持 `showVersionFetchError`（可重试）与 `showVersionReject`（rejected/pvf-only）分离。
3. **t20 验收项（来自 §9#18）**：新增「golden 浮空怪场景」——`.mob width>44`、`floatingHeight` 参与 hurtbox、`.ani 0x0E` 帧框逐帧 hurtbox；在补齐前 BOX-03 不视为已覆盖，`docs/test/acceptance-matrix.md` 由 t43/integrator 登记。
4. **仍属 t20/t24/t4 的待办**：`hitStopRaw=60`/`hitstop.ticks=0`/`jumpVz=430`（provisional，待 t4）；25 槽 `getMoveSpeedRate` 来源；`floatRandom` 未消费（仅配置记录）；非普攻技能 `launchVz` 旧 px/tick 与其它职业 `.atk` 数据化；TS 百分比伤害 vs Go 加法伤害合成统一（线 B/t20，已登记 §9#17）；真实 A5 资源的 ch5 端到端（t25/t31，t23 资源阻塞）。
