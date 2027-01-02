# t44 独立复核报告：A12 集成最终字节（阶段 A：冻结快照，in_progress）

> **状态：阶段 A（preliminary）— 本报告的结论只对下列冻结快照 S_A 有效，最终 verdict 待 captain 给出 t48/t49 完成后的最终字节快照 S_B 再复核并更新。**
> 触发依据：captain 通知（2027-01-01 约 09:57）：t20 已 completed，但用户实机反馈副本战斗问题，新建 t48（数据侧）/t49（引擎侧，deps=t48）会改动 `pvfCatalog/pvfFormat/data-pvf/monsterAi` 与 `dungeonEngine/main/a12Client` 等；要求 t44 在 t20 完成时字节复核前知悉新字节即将变化，记录被审字节 sha 与变化文件时点，结论只对冻结快照有效；并把用户反馈的战斗问题列为已知待复核范围，不得把 t48/t49 的实现自述当作已实现。
> 验证者：verifier（独立于 t20/t42/t38/t40/t47）。写范围：`docs/verify/integration-final/**`、`web-client/scripts/verify-integration/**`（新建）。未修改产品源码、测试、dist、artifacts。

## 0. 快照定义（被审字节）

| 项 | 值 |
|---|---|
| 快照 S_A 时点 | **2027-01-01 09:53:42 +08:00**（t0 哈希清单落盘）；复核无变化时点 09:57:52、09:59:15 |
| HEAD | `c25029db41a1289398e826f2bc0520da66a00f74`（未提交，工作区含全部改造） |
| 被审字节清单 | `evidence/snapshot-t0-hashes.txt`：56 个文件（`src/*.ts` 顶层、`src/data/**`、`src/data-pvf/**`、`src/protocol/**`、`src/protocol-ui/**`、`tsconfig.json`、`package.json`、`vite.config.ts`、`tools/wasm_diff_runner.mjs`、`scripts/baseline.mjs`）的 SHA-256 |
| 复核结果 | 09:57:52 与 09:59:15 两次重算：**56/56 与 S_A 一致，无漂移**；`src/**` 中 mtime > 09:53:42 的文件为 0 |
| 最近产品源码 mtime | `main.ts` 09:47:46（t20 最后改动）；`dungeonEngine.ts` 08:20:10；`pvfCatalog.ts` 08:16:33；`a12Client.ts` 08:10:03；`protocol/**` 最晚 04:26:13；`protocol-ui/**` 最晚 04:47:07；`data-pvf/**` 最晚 05:04:55 |
| `dist` 快照 | `index.html` 5057B、`assets/index-DBmWBP4S.js` 649,543B、`assets/index-CoKsg9pB.css` 5,040B、`assets/pvfWorker-MReVFexR.js` 87,347B、`wasm/core.wasm` 5,133,579B、`wasm/wasm_exec.js` 17,567B |
| 变化预期 | 截至 09:59:15 **t48/t49 尚未落盘任何产品源码变化**；后续 S_B 若与 S_A 不同，本报告 §3–§7 的结论须在 S_B 重跑，§9 的战斗问题待复核项须在 S_B 上重新独立取证 |

## 1. 阶段 A 结论（仅对 S_A）

| 项 | 阶段 A 结论 |
|---|---|
| 验收命令（tsc/build/test:wasm/各 node:test/run-acceptance/baseline） | **S_A 全通过**（退出码与摘要见 §2） |
| 范围核对 | **S_A 未发现越界**：`src/main/java` 零改动；`game-files/ch12` 未改（Script.pvf SHA-256 与 t6 档案一致）；diff 与新增文件中未检出凭据；`src/protocol/**`、`src/protocol-ui/**` 内部自 t35/t39 后无改动（mtime 佐证）；`data-pvf/**` 内部自 t38 后无改动（t20 未改内部，仅接线调用） |
| D1（0:29 重访 8 字节） | **通过**：独立探针 29/29（含 8 字节重放 `0000393000000000`、首访 mode=1/2、截断保护、跨房间快照恢复、快照缺失兜底）；`d1-status` verdict=passed |
| 主循环接线 | **S_A 源码层面已接线**（loadPhysicsProfileDetailed 调用、setPhysicsProfile、rejected/pvf-only 遮罩+return、rankConfig 注入、onStartGameResult(code) 消费、data-pvf 的 computeDamage/resolveCooldown/resolveMpCost/decideMonsterAction/computeMonsterMaxHp/computeMonsterAttackDamage、role===3→isBossRole、protocolUi 挂载/卸载/fixedStep/render/输入分发）；**但用户实机反馈的战斗问题在 S_A 仍可见**（§9，待 S_B 复核） |
| dist 一致性 | **通过**：独立构建（临时 outDir）6 文件与 tracked dist 去 CR 归一后逐字节一致；`public/wasm/core.wasm` 与 `dist/wasm/core.wasm` SHA-256 同为 `59b75e7271e1ef37665fbd8d219053f3f62127f5a6d4e66dcad3001cb909443b` |
| A12 浏览器 E2E 证据 | **部分满足**：重访 (0,0)/(1,0) 有服务端日志 `revisit true` + 截图 + 一段 WS 抓包（0:29 8 字节、1:48→1:40）**可证**；**Boss 房→0:35→0:72/0:73 4 卡→0:74→0:34/1:49 未达成**（无任何帧/日志/截图证据，报告已如实标注）；且证据链存在覆盖缺口（§8：monitor 只到 09:24:14 且绑定早期构建 `index-Bcy-sYuB.js`；WS 抓包只覆盖 09:25:24 一个窗口；09:31–09:38 的 step-61..66 无 monitor/WS 覆盖） |
| 诚实口径 | 报告口径与事实一致：真实 A5 资源缺失（`game-files/client` 不存在）、t23 failed、t24/t25/t29/t30/t31/t32 未执行/未通过；未把 A12/pvf-only 当 ch5；`room02-status` 仍输出 partial(1/7) 并在报告注明交 t43 |

**阶段 A verdict：不给出最终 verdict（in_progress）。** 可确认：S_A 的 A12 构建/类型/golden/测试/探针/dist 均通过；未达成项（Boss 结算链）已如实标未达成。待最终字节 S_B 到达后，在 S_B 上重跑 §2 全部命令、§3–§7 核对与 §9 战斗问题独立取证，再给出 pass / needs_revision。

## 2. 验收命令独立重跑（S_A，2027-01-01 09:53:50–09:55:33 +08:00）

| 命令（cwd=`web-client` 除非注明） | 退出码 | 输出摘要 | 证据 |
|---|---|---|---|
| `npx tsc --noEmit` | 0 | elapsed 3.75s，无 TS 诊断（仅无关 npm warn） | `evidence/tsc.log`、`tsc-exit.txt` |
| `npx vite build --outDir ../docs/verify/integration-final/evidence/build-out --emptyOutDir`（等价 `npm run build`，临时 outDir，不污染 tracked dist） | 0 | vite 6.4.6，**44 modules transformed**，built in 1.36s；`index.html` 5.06kB、`assets/index-DBmWBP4S.js` 649.54kB(gzip 193.25)、`index-CoKsg9pB.css` 5.04kB、`pvfWorker-MReVFexR.js` 87.35kB；chunk >500kB 提示（非错误） | `evidence/build.log`、`build-exit.txt`、`evidence/build-out/**` |
| `npm run test:wasm` | 0 | PASS 01(240)/02(180)/03(180)/04(300)/`line-a/05_wakeup_invuln`(240) 均 0 diff；**ALL WASM GOLDEN PASSED: 5 files, 1140 frames, 100% bit-exact vs native**（注意：t44 契约与 t20 报告 §8 写“5 files 1140 frames”；t44 任务文本里“4 文件 900 帧”是 t12 时期口径，S_A 实际为 5 文件 1140 帧，既有 4 文件仍 0 diff） | `evidence/test-wasm.log`、`test-wasm-exit.txt` |
| `node --experimental-transform-types --test "tests/data-pvf/*.test.ts"` | 0 | tests 77 / pass 77 / fail 0 / skipped 0 | `evidence/data-pvf.log` |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test "tests-protocol/*.test.ts"` | 0 | 61/61 pass | `evidence/protocol.log` |
| `node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test "tests-protocol-ui/*.test.ts"` | 0 | 32/32 pass | `evidence/protocol-ui.log` |
| `node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test "tests-integration/*.test.ts"` | 0 | 11/11 pass | `evidence/integration.log` |
| `node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test "tests/acceptance/*.test.ts"` | 0 | 41/41 pass（skipped 0） | `evidence/acceptance.log` |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test "tests/physics/*.test.ts"` | 0 | 33/33 pass | `evidence/physics.log` |
| `node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs` | 0 | 14/14 pass | `evidence/baseline-fixtures.log` |
| `node scripts/acceptance/run-acceptance.mjs --json docs/verify/integration-final/evidence/run-acceptance.json` | 0 | **ACCEPTANCE PASSED: suites 13/13, tests 258/258, failed=0, skipped=0**（含临时 outDir vite build、映射对账、wiring-audit、d1-status、room02-status 各阶段 exit 0；运行后其改写的 `scripts/acceptance/artifacts/*` 已从备份恢复，与运行前逐文件哈希一致） | `evidence/run-acceptance.log`、`run-acceptance.json`、`acceptance-artifacts-before.txt` |
| `node scripts/baseline.mjs --skip-browser --out docs/verify/integration-final/evidence/baseline.json` | 0 | **BASELINE PASSED: passed=5 failed=0 skipped=2**（npm ci/浏览器冒烟 skipped；其它 tsc/build/wasm/node:test 基线夹具/HTTP 冒烟 pass） | `evidence/baseline.log`、`baseline.json` |
| `node scripts/acceptance/wiring-audit.mjs --json …` | 0 | wired=19/19、legacyCleared=8/8、pendingStillOpen=10/18（见 §4 解读） | `evidence/wiring-audit.log`、`.json` |
| `node scripts/acceptance/d1-status.mjs --json …` | 0 | `D1_STATUS verdict=passed` | `evidence/d1-status.log`、`.json` |
| `node scripts/acceptance/room02-status.mjs --json …` | 0 | `ROOM02_STATUS verdict=partial (1/7 子项通过)`，D1 passed；其余 6 项 partial（脚本未读 `tests-integration`，t20 已注明交 t43） | `evidence/room02-status.log`、`.json` |

中间态说明：S_A 期间 `src/**` 无并发改动（t0 后 56 文件哈希两次复核一致），上述结果不是中间态。`npm ci` 未在 S_A 重跑（node_modules 已存在；baseline 默认跳过 npm ci）。`npm run build` 等价用 `vite build --outDir` 执行以避免改写 tracked `dist`——§5 已独立验证等价产物与 tracked dist 一致。

## 3. 范围核对（S_A）

- **`src/main/java` 零改动**：`git status --short -- src/main/java` 为空；`git diff --stat -- src/main/java` 为空。
- **`game-files/ch12` 未被改/删**：`git status --short -- game-files` 为空；`game-files/ch12/Script.pvf` 存在，158,170,460 B，mtime 2026-12-30 23:02:55，SHA-256 `eae8983dfce9098dbf131a9dbe2581afc8b59528be5cc253aa263a923b19d652`（与 t6 A12 profile detect 一致）。
- **敏感信息**：`git diff -U0 -- web-client` 检索 `Authorization|Bearer …|password=|admin-token|.db-secrets` 无命中；新增脚本/测试目录（`web-client/scripts/**`、`tests-integration/**`、`tests/acceptance/**`）同样无命中。`analysis/e2e-run2/raw/` 内 t20 已声明删除 `admin-token.txt`（不在我的写范围，未复核其内容；S_A 未在 `web-client` 侧发现凭据）。
- **tracked 修改清单（S_A，git diff --stat）**：`client-patch-ch12/manifest.json`（非本次集成改动，AGENTS.md §7 已记录的既有本地改动，t20 报告未声明由它修改——**低风险待确认**，见 §10 F-S4）；`web-client/core/cmd/{golden,wasm}/main.go`、`core/sim/sim.go`、`core/{golden.exe,diff_runner.exe}`、`core/public/dist wasm`（线 A t41/t46 内核与重编）；`web-client/src/{a12Client,dungeonEngine,input,main,pvfCatalog,pvfFormat,pvfPanels,pvfWorker,resourceManager,types}.ts`；`web-client/tests/golden/04…jsonl`；`web-client/tools/wasm_diff_runner.mjs`；`web-client/tsconfig.json`；`web-client/package.json` 在 S_A 未见改动（mtime 2026-12-30 21:29:03，`vite.config.ts` 未改）。`web-client/scripts/baseline.mjs` 属 t20 报告 §2 声明的改动（wasm golden 判定改为校验摘要而非写死文件数；位于未跟踪目录 `web-client/scripts/**`）。
- **未声明改 `src/protocol/**` 或 `src/protocol-ui/**` 内部**：`protocol/**` 文件 mtime 为 04:17–04:26（t35），`protocol-ui/**` 为 03:18–04:47（t22/t39）；t20 集成时段（07:43–09:48）无内部修改；`data-pvf/**` 最晚 05:04:55。t20 对协议层的使用限于通过 `src/protocol/index.ts` 暴露的 `setPlayResultRankConfig/parseA12RankConfig` 与 `protocolUi` 入口（main.ts 接线）。`src/protocol/rankConfig.ts` 属 t35 修复范围（RV-05），非本轮新增改动。
- **未跟踪/新增目录**：`web-client/src/{data,data-pvf,protocol,protocol-ui}`、`tests-integration`、`tests-protocol*`、`tests/acceptance`、`tests/baseline`、`tests/physics`、`tests/golden/line-a`、`tests/golden/legacy`、`web-client/scripts/**`、`web-client/tools/{gen-profile-data.mjs,ani_parser_v2.py,export_a12_params.py,gen_pvf_fields_doc.py,pvf_script_parser.py}`、`docs/{integration,review,verify,…}`、`analysis/**`、`dist/assets/{index-DBmWBP4S.js,pvfWorker-MReVFexR.js}`。t20 报告声明的文件均在 `web-client/**` 与 `docs/integration/**`；`tsconfig.json` 改动（`?"allowImportingTsExtensions": true` 行）与历史 t12 叙述一致（t12 已列 `M web-client/tsconfig.json`），非 t20 新增。
- **注意**：`web-client/tools/wasm_diff_runner.mjs` 在 S_A 为修改状态（递归 golden 目录 + 跳过 `legacy/`）——t46 线 A 变更，t20 报告 §2 已提及（baseline 判定不再写死 4 files）。

## 4. D1（0:29 重访 8 字节）独立验证

### 4.1 源码证据（S_A）

- `src/a12Client.ts:1413-1463` `case 29`：读 `x=u8,y=u8,seed=u32,hellDifficulty=u8(若余),mode=u8(若余)`；`if (mode === 0 || r.remaining() < 4) { cb.onDungeonRoomRevisit?.({x,y,hellDifficulty}); break }`；首访 mode=1/2 读 `mapId u16 + mobCnt u8 + N×14B 怪物行 + objCount + N×16B 对象 + hellEnabled u8`；`monsters` 五字段形状 `{spawnIndex,objId,monsterId,level,role}`；`objects` 七字段 `{binding,uid,itemId,addInfo,durability,upgrade,upgradeValue}`。
- `src/main.ts:1458-1461` `onDungeonRoomRevisit: (room) => { this.screen='dungeon'; this.dungeon.onDungeonRoomRevisit(room) }`。
- `src/dungeonEngine.ts:613-615` `roomStates/mapIdByCoord`；`:786-800` `saveRoomSnapshot()`（切房前按旧坐标保存引用）；`:857-1049` `onDungeonRoom`（首访写入本房间快照 `:1036-1044`）；`:1055-1106` `onDungeonRoomRevisit`：按坐标取快照恢复 `roomMap/monsters/breakables/drops/targetMonster`（**不重建地图、不重新生成怪**），保留 `clearedRooms/visitedRooms`，清瞬态（projectiles/beams/aniVfxs/dmgTexts/activeAction/recoilVz/pz/pvz），`placePlayerAtRoomEntry(this.roomMap, dx, dy)`，`try/finally` 中 `roomLoading=false` + `client.sendFinishLoading()`；快照缺失：`console.warn` + 仅当 `!roomMap && mapIdByCoord.get(rKey) !== undefined` 才按**该坐标的 mapId**（非 0）懒加载，否则保留当前地图不卡死。
- 未调用 `loadDungeonRoomMap(0)`：`onDungeonRoomRevisit` 中仅 `mapIdByCoord.get(rKey)`（首访写入的 `room.mapId`）用于懒加载；首访 `loadDungeonRoomMap(room.mapId)`。无硬编码 0。

### 4.2 独立探针（不复用 `tests-integration` 的断言/夹具；脚本 `web-client/scripts/verify-integration/d1-revisit-probe.ts` + 自建 `ts-resolve-hook.mjs`）

命令：`cd web-client; node --experimental-transform-types --import ./scripts/verify-integration/ts-resolve-hook.mjs scripts/verify-integration/d1-revisit-probe.ts --json ../docs/verify/integration-final/evidence/d1-revisit-probe.json` → **exit 0，29/29 PASS**（`evidence/d1-revisit-probe.log`、`.json`）。关键项：

- 8 字节重放：`bodyHex='0000393000000000'`（与 t20 `ws-frames.jsonl` 一致）→ `dispatch(0,29)` 触发 `onDungeonRoomRevisit` 1 次、`onDungeonRoom` 0 次；解码 `{x:0,y:0,hellDifficulty:0}`；`seed=12345` 与 bodyHex 第 3–6 字节一致。
- 截断/极短包（mode≠0 但余<4）：仍走重访回调，坐标/hell 原样（不产生 mapId=0 误包）。
- 首访 mode=1 手写字节完整包：onDungeonRoom 1 次、cleared=false、mapId=3、怪物 `{spawnIndex:7,objId:500,monsterId:100,level:1,role:3}`、对象条目 `uid=4321,itemId=5001,addInfo=2`、hellEnabled=true；无重访回调。
- 首访 mode=2：cleared=true。
- 引擎跨房间：首访 A(map3, spawnIndex=1→坐标 x=520, 对象绑定 dropObjId=4321/dropItemId=5001) → 本地改死怪/毁物/加掉落/标记已清 → 首访 B(map4, objId=501) → **重访 A**：恢复 A 自己的 map（引用 === 首访 A 的 map，不是 B）、恢复 A 自己的 monsters 引用且仍 dead/hp=0、breakables 引用仍 destroyed、drops 引用保留（objId=777）、clearedRooms 保留、`roomLoading=false`、`sendFinishLoading` 计数 3、loadCalls 仍 `[3,4]`（**无 0**）、从右门进入 px=824、门冷却 45。
- 再重访 B：map4、objId=501 仍活（stay）、不调 0、finishLoading=4。
- 快照缺失（5,5）：不抛异常、roomLoading=false、仍发 1:40、不新增任何 loadDungeonRoomMap 调用、保留当前地图（B map4）不卡死。

### 4.3 既有回归与状态脚本（S_A 独立重跑）

- `tests-integration` 11/11 pass（`evidence/integration.log`；覆盖 `tests-integration/dungeon-revisit.test.ts` 全 11 条：8 字节、mode=1/2、截断、首访对象+hellEnabled、跨房间重访、spawnIndex、role===3/APC、cleared、1:42 isObject+掉落、SPO binding 契约）。
- `tests/acceptance` 41/41 pass（含 `d1-revisit-acceptance.test.ts` 3 条已激活，skipped 0）。
- `d1-status.mjs` → `verdict=passed`（protocol/engine 信号、3/3 测试、e2e-run2 交叉核对均满足；`evidence/d1-status.json`）。

## 5. dist 一致性（S_A）

- 独立构建目录 `evidence/build-out` 与 tracked `web-client/dist` 文件列表完全相同（6 文件：`index.html`、`assets/index-CoKsg9pB.css`、`assets/index-DBmWBP4S.js`、`assets/pvfWorker-MReVFexR.js`、`wasm/core.wasm`、`wasm/wasm_exec.js`）。
- 文本文件去 CRLF→LF 归一后全部逐字节相同（`index.html` 5057B、`index-DBmWBP4S.js` 649,543B、`index-CoKsg9pB.css` 5,040B、`pvfWorker-MReVFexR.js` 87,347B、`wasm_exec.js` 17,567B）；`wasm/core.wasm` 二进制逐字节相同（5,133,579B）。
- `public/wasm/core.wasm` 与 `dist/wasm/core.wasm` SHA-256 均为 `59b75e7271e1ef37665fbd8d219053f3f62127f5a6d4e66dcad3001cb909443b`（与 t20 报告 §8 一致）；`public/wasm/wasm_exec.js` 与 `dist/wasm/wasm_exec.js` 同哈希。
- 结论：**dist 与源码构建一致、public↔dist wasm 同哈希**（S_A）。注意 t41/t46 线 A 重编了 core.wasm（HEAD 5,010,497B/94fb… → 当前 5,133,579B/59b7…），属于本轮内核改造预期。

## 6. 主循环接线有效性（S_A 源码取证 + 运行证据）

> 说明：t44 为只读复核，以下为 S_A 快照上 grep/源码行号与已运行测试的对应；不采信任何实现自述。

### 6.1 版本 profile 运行时接线

| 项 | 证据（S_A） |
|---|---|
| 版本识别（内容指纹） | `main.ts:439-471`：`/api/update/manifest` → `resolvePhysicsVersion(manifest)`；非 exact 且有指纹时 `probePvfStructureFromManifest` 结构校验；`rejected`/无 profileId → `showVersionReject(...)` 并 `return`（`:466-471`） |
| `loadPhysicsProfileDetailed` 被调用 | `main.ts:475` `const loadRes = loadPhysicsProfileDetailed(profileId)`；`:476-481` `!loadRes.profile \|\| vres.mode === 'pvf-only'` → `showVersionReject` + `return`（不进入玩法）；`:484` `setPhysicsProfile(loadRes.profile)`；`:485-488` `input.setKeyConfig({...profile.lineA.input.keys, dashTapWindowFrames})` |
| `setPhysicsProfile` | `main.ts:266-268` 更新自身 + `dungeon.setPhysicsProfile`；`dungeonEngine.ts:635-637` |
| pvfWorker 运行时版本拒绝 | `main.ts:517` `res.init(..., {profileId})`；`:519-525` `res.version` 为 rejected/pvf-only/`!engineConstantsAllowed` → `showVersionReject` + `return`（加载遮罩不隐藏，`:575-581`） |
| `findBuiltinProfile` → `dungeon.setVersionProfile` | `main.ts:474` `this.versionProfile = findBuiltinProfile(profileId)`；`:514` `this.dungeon.setVersionProfile(this.versionProfile)`；`dungeonEngine.ts:640-642` |
| PVF 的 rankConfig 注入 | `main.ts:532-543`：`res.readPvfText('etc/ranksysteminfo.etc', false)` → `parseA12RankConfig(rankText)` → `setPlayResultRankConfig(cfg)` + `console.log('[rankConfig] …')`；无文件/异常时告警并保留默认表 |
| `onStartGameResult(code)` 消费 | `a12Client.ts:881-890` 丢首字节读 code、`cb.onStartGameResult?.(code)`、`code===0x16` 额外 `onDungeonEntered(false,0x16)`；`protocol/callbacks.ts:267` `onStartGameResult?: (code:number)=>void`；`main.ts:1429-1432`：`0x16` 直接 return（已由 onDungeonEntered 提示），非 `0x15` → toast「进入副本请求失败」；`0x15` 由 0:27 `onDungeonSelectEntered` 打开选择界面（`main.ts:1420-1426`） |
| 运行证据 | `tests-protocol` 61/61（client-transport 覆盖 1:15 两分支）；`tests/acceptance/physics-acceptance`（41/41 内）含版本拒绝；`tests/data-pvf` 77/77 含 versionProfile 测试；`wiring-audit` wired 19/19；t46/t47 的 12/12 探针为 t47 自述，本任务未复跑其独立脚本（不采信为证）。 |

### 6.2 data-pvf 主循环接线（grep 非注释消费点 + 运行测试）

| 接线 | 源码（S_A 行号） | 测试/运行证据 |
|---|---|---|
| 伤害 `computeDamage`，无 `Math.random()<0.28` 暴击 | `dungeonEngine.ts:15` import；`:3846-3853` `computeDamage({profile: this.versionProfile, attackPower: baseDamage, backAttack: isBackHit})` → `combatHit.crit/damage`、warnings 去重 | S_A 全 `src` 中 `0.28` 仍出现在 `:2098`（某技能 `baseDamage * 0.28` 倍率，非暴击率）与 `:5402`（UI 颜色）/ `:4942`（颜色）；**无 `Math.random() < 0.28` 暴击硬编码**（唯一旧式在 `:2098` 为倍率数值，待 S_B 复核其语义，见 §10 F-S5） |
| 技能 CD/MP `resolveCooldown/resolveMpCost` | `:16-17` import；`:1932-1950` `resolveMpCost({...})`/`resolveCooldown({coolTimeValues: spec?.coolTimeMs, ...})` | `tests/data-pvf/combatMonster.test.ts`（77/77 内）；`tests/acceptance` 41/41 |
| 技能倍率 `resolveSkillMultiplierFromLevelInfo` | `:18` import；`:1973` `resolveSkillMultiplierFromLevelInfo(lvRow, mulW, mulF)` | 同上，及 `:1605` `1.65 + level*0.13` 仍用于无 spec 时的旧值兜底（需在 §10 复核是否已按设计回退） |
| 怪物 AI `decideMonsterAction` | `:23` import；`:4062`（attack 状态）、`:4125`（stay/move）；`:4143` `m.facingLeft = decision.facingLeft`；`:4147-4170` attack/move 分支 | `tests/data-pvf/monsterAi` 相关（77/77）；`tests/acceptance` 41/41 |
| 怪物 HP `computeMonsterMaxHp` | `:993` `computeMonsterMaxHp(this.versionProfile, lv, this.activeDifficulty, sp.role, playerLevel, mobCaps)` → `:1011-1012 hp/hpMax` | 同上 |
| 怪物伤害 `computeMonsterAttackDamage` | `:4097` `computeMonsterAttackDamage(this.versionProfile, m.level, this.activeDifficulty)` | 同上 |
| `role===3` Boss | `:266` `isBossRole(role)`（3/4）；`:937` `isBoss = sp.role === 3 \|\| (bossX,bossY 末位)`；`:1001` `role: isBoss ? 4 : sp.role`；`:4920/4931/4933/5024-5034` 渲染用 `isBossRole` | `tests-integration/dungeon-revisit.test.ts`（role=3→4+targetMonster；role=5 不判 Boss）11/11 |

### 6.3 protocol-ui 挂载（grep 非注释调用 + 运行证据）

- `main.ts:26` 起 import `protocolUi`（由 `src/protocol-ui/index.ts` 导出）；`bindProtocolCallbacks` 末尾 `:1632` `this.mountProtocolUi()`；`mountProtocolUi` `:1639-1665` `protocolUi.init({client, toast, prompt=window.prompt, getScreen, getSelfName, getSelfActorId, getBagItems, now, log, sendMoveItem, onPanelVisibilityChange})`；`unmountProtocolUi` `:1668-1671` `protocolUi.destroy()`；进入城镇 `onSelectResult` `:908` 重新 init（幂等）；回登录/断连/回选角 `:728,1505,1792` unmount。
- 每帧：`fixedStep` 面板打开时接管 Esc/点击防穿透 `:1872/:1876`、未开面板时点击先给邀请横幅 `:1936`；`render()` 末尾 `:3554-3566` `protocolUi.render({...})` + `syncDomInputs()`；HUD 入口 `gmenu:proto:*` / `gmenu:comm:*` `:2957-2988` 调 `protocolUi.handleEvent({type:'open', panel})`。
- 运行证据：`tests-protocol-ui` 32/32 pass（ui-mount 覆盖 init/destroy/reset、fixedStep 防穿透等）；E2E 截图 `step-63-proto-party.png`（面板渲染）/`step-64-panel-closed.png`（Esc 关闭）存在（§8 说明其 monitor 覆盖缺口）。

## 7. A12 浏览器 E2E 证据复核（S_A；`analysis/e2e-run2/raw`，独立审计脚本 `scripts/verify-integration/e2e-evidence-audit.mjs` + `ws-wire-decode.mjs`）

### 7.1 已核对为真实/一致的证据

| 项 | 事实（独立审计） | 证据 |
|---|---|---|
| 截图 | 62 张 `step-01-login.png`..`step-66-room-01b.png`；关键：`step-59-revisit-00.png`(467,979B)、`step-60-revisit-10.png`(459,556B)、`step-62-hud-menu.png`(481,457B)、`step-63-proto-party.png`(410,556B)、`step-64-panel-closed.png`(467,500B)、`step-66-room-01b.png`(444,416B) 全部存在 | `evidence/e2e-evidence-audit.json` |
| 服务端日志（`server-log-full.txt`，00:18:30–09:25:24） | `E2EProbe`：`09:07:39 进入副本 1 难度 0 房间数 6 Boss 0 2`；`09:17:14 MOVE_MAP -> 1 0 mapId 4 revisit false mobs 4`；**`09:19:06 -> 0 0 mapId 3 revisit true mobs 0`**、`09:23:03 -> 1 0 mapId 4 revisit true`、**`09:25:24 -> 0 0 mapId 3 revisit true mobs 0`**（4 条 revisit true，与报告 §3 一致；报告写的 09:35:50 不在此文件，见 §8 缺口） | 同上 |
| 实时日志 `logs/server.log` | 另有 `09:34:49 -> 1 0 revisit true`、`09:35:50 -> 0 0 revisit true`、`09:35:53 -> 0 1 mapId 8 revisit false`、`09:37:35 同账号在别处登录，断开旧连接（#29 admin/E2EProbe）`；证明后续还有重访与协议 UI 时段，也印证“被并行会话顶号” | 本报告直接 grep（未复制进 evidence） |
| WS 原始抓包（`ws-full.jsonl`，`01:25:07.750Z`–`01:27:37.765Z`）独立解码 | 2 帧上行（`1:48` seq39 total29、`1:40` seq40 total29）、2 帧下行：`0:26`(5B 全零)、`1:48`(体 `01`)、**`0:29` wire total=19（7 头 + 12 体：`d6d63216d6d6d6d6d6d6d6d6`）→ 去模糊 plainHex `0000393000000000`+4 字节尾零；有效包体 8 字节 = x=0,y=0,seed=0x3039=12345,hell=0,mode=0**、`1:40`(体 `01`)、`0:30`(8B 全零)。随后紧接着 `ws.sent 1:40`（seq40）→ `1:40` 回包 → `0:30`。 | `evidence/ws-wire-decode.json`、`.log` |
| 与客户端解码一致性 | `a12Client.ts:787-804 drainFrames`：`total` 取 recvBuf 前 total 字节（`slice(7,total)`）→ `transport.decodeBody`（`src/protocol/transports/a12.ts:40-49` `deobfuscate`）→ `dispatch(0,29)` 读到 12 字节（含 4 尾零）时 `remaining()` 逐步读 x,y,seed,hell=0,mode=0 → `mode===0` → `onDungeonRoomRevisit`。与独立解码的 plainHex 完全吻合（`bodyPrefix = 0000393000000000`）。 | 源码 + `ws-wire-decode.json` |
| 0:29 8 字节独立重放 | `d1-revisit-probe.ts` 用同一 `0000393000000000` → onDungeonRoomRevisit、无 onDungeonRoom（§4.2） | `evidence/d1-revisit-probe.log` |

### 7.2 未达成（不得判通过）

- **Boss 房 (0,2) → 0:35 CLEAR_REWARD → 0:72/0:73 4 卡 → 0:74 → 0:34 / 1:49**：独立审计在 `ws-frames.jsonl`、`ws-full.jsonl`、`events.jsonl`、`server-log-full.txt`、`logs/server.log` 中均**未发现** 0:35 结算、0:72/0:73/1:74 上行、0:34 评分、1:49 上行（E2EProbe 服务端日志最后一条是 09:37:35 断开；从未进入 (0,2) 的日志）。`bossClearEvidence` 全 false。**t20 报告 §5 已如实标注“未达成”，与本独立审计一致；t44 不将其判通过。**
- 协议 UI 面板“实际发帧”（如点「设置/创建队伍」发 1:12）：报告 §5 已如实标未点击验证；本独立审计的 WS 抓包（只 09:25:24 窗口）也无该类帧；面板渲染/关闭有截图。

### 7.3 E2E 证据链覆盖缺口（见 §8 与 §10 F-S1/F-S2）

## 8. 阶段 A findings（结构化；均为 preliminary，待 S_B 复核）

| ID | 等级 | 问题 | 证据 | 需 S_B 复核/建议 |
|---|---|---|---|---|
| F-S1 | 中（证据链缺口，非产品缺陷） | **E2E 的 monitor/console/网络事件与“最终字节+最终 dist”不绑定**：`events.jsonl` 的两次页面加载请求的是 `assets/index-Bcy-sYuB.js`（出现于 t20 的 temp outDir 构建记录 `t20-baseline-final.json` 等，属早期构建 hash，非最终 dist `index-DBmWBP4S.js`）；monitor.summary 978 条覆盖 08:25:57–09:24:14（UTC 00:25:57–01:24:14），不含 09:31–09:38 的 step-61..66（协议 UI 面板、09:34:49/09:35:50 重访、09:37 断线）。故 final-report §5 “多次重访…均 1:48→1:40 正常收尾”及“协议 UI 挂载由真实浏览器生效”的**控制台零异常证据只覆盖早期构建/至 09:24**，不能直接绑定到 S_A 最终 dist；09:25 之后只有 live `logs/server.log` + 截图 + 报告叙述。`ws-full/ws-frames` 抓包仅 09:25:07–09:27:37 一个窗口。 | `evidence/e2e-evidence-audit.json`、`ws-wire-decode.json`、`tests/baseline/artifacts/t20-*.json` 中 `index-Bcy-sYuB.js` 构建记录 | 建议（S_B 阶段）：用 S_B dist 重跑一次最小 E2E（加载→重访→打开/关闭协议面板），保留与当前 `dist/index.html` 引用的 hash 一致的请求记录 + monitor 全时段零异常 + WS 帧；或在报告中明确把现有 E2E 证据标注为“针对 t20 早期构建 hash，非最终字节”。 |
| F-S2 | 低（文档表述） | `final-report.md` §3/§5 引用的 `09:35:50 -> 0 0 revisit true` 不在 `raw/server-log-full.txt`（该文件止于 09:25:24.952），而在实时 `logs/server.log`；§3 括注的 “09:23:03 … 09:25:24 再次 → 0 0 … 09:35:50 → 0 0 revisit true” 混用了两个文件。非造假（实时日志确有），但证据索引不精确。 | 本报告 §7.1 grep 结果 | 建议把 09:35:50 的来源标为 `logs/server.log`（或把该段日志附到 e2e-run2）。 |
| F-S3 | 低（验收脚本滞后，已由 t20 声明） | `room02-status.mjs` 仍 `partial(1/7)`；`wiring-audit` 仍把 ROOM-02×2、T22-UI、DMG、AI-02..07、SKILL-04/10、RESULT-01、PVF-13 等列为 pending/stillOpen=true（正则未随接线更新；T22-UI/ROOM-02 已实际接线/已修，D1 passed 与 32/32 UI 测试、11/11 integration 测试为实）。 | `evidence/room02-status.json`、`wiring-audit.json` | 交 t43 按最终字节更新脚本判定；t44 以独立探针（§4.2、§6）作为实际判定，不把脚本 partial 当实现失败、也不把脚本 info 当接线成功证据。 |
| F-S4 | 低（范围归属待确认） | `git status` 中 `client-patch-ch12/manifest.json` 为 `M`（4 行 diff）但 t20 报告 §2 未列、声明的写范围不含 `client-patch-ch12`。AGENTS.md §7 记载它是更早会话的既有本地改动（manifest 哈希修复），非本轮集成产物。 | `git diff -- client-patch-ch12/manifest.json`（4 行，hi 为 hash 修正） | 建议 captain 确认该既有改动不属于本轮越界；t44 不将其计为 t20 越界（无证据是本轮引入）。 |
| F-S5 | 低（复核项） | `dungeonEngine.ts:2098 baseDamage: Math.round(baseSkillDmg * 0.28)` 仍是字面量 0.28（某技能倍率，非暴击率）；`1.65 + level*0.13`（`:1605`）作为无 spec 时的旧兜底仍在。需确认是否线 B 设计允许的显式回退（`resolveSkillMultiplierFromLevelInfo`/`resolveCooldown` 在 spec 就绪时优先）。 | grep 行号 | S_B 复核其上下文标注与线 B 文档；t44 不据此判失败（t20 已声明 provisional 回退）。 |

**阶段 A 未发现阻断性产品缺陷**（S_A 命令全通过、D1 独立验证通过、dist 一致）；但 **最终 verdict 未定**：§9 的用户反馈战斗问题在 S_A 快照仍可见，必须等 t48/t49 后的 S_B 字节重新独立验证。

## 9. 用户反馈的副本战斗问题 —— t44 已知待复核范围（基于 S_A 快照的独立源码取证，不采信 t48/t49 自述）

captain 通知列出的战斗问题（攻速未接入、怪物 reach/朝向、`[fixed]` 标记、出生点 clamp、动作时长与 `.ani` 帧时序等）。以下为 S_A 快照（t20 字节，t48/t49 尚未落盘）上的独立信号，作为 S_B 的复核基线：

| 问题点 | S_A 事实（grep/源码） | 判定（S_A） |
|---|---|---|
| 怪物攻速未接入 | `data-pvf/mobParser.ts:205` 解析 `.mob [attack speed]`→`MonsterCaps.attackSpeed`；`dungeonEngine.ts:989/:4181` 把 `attackSpeed: def.attackSpeed` 传入 mobCaps；`data-pvf/monsterAi.ts:129-157` `resolveMonsterProgression` 计算 `attackSpeedScale = mob.attackSpeed / attackSpeedPermilleBase`（1000 verified）并在 `:197` 返回；但 `dungeonEngine.ts` 中**没有任何 `attackSpeedScale` 消费点**（grep 仅 989/4181 的 `attackSpeed:` 字段传入），`decideMonsterAction` 返回值也不含 `attackSpeedScale`（`decision.attack.windupMs/totalMs` 取常量/回退而非 `.ani` 帧时序×攻速）。 | **攻速未接入成立**（S_A）：scale 被计算但未缩放动画/攻击时序。 |
| 怪物 reach / 朝向 | `dungeonEngine.ts:4083` `reach = decision.reachPx`；`:4088` 攻击盒 `{x: m.x - reach, y: m.y - 34, w: reach*2, h: 68}` **以怪物为中心的对称盒（无 facing 偏移）**；调用输入仅 `reach: { isRanged: m.def?.isRanged }`（`:4078/:4140`），未传 `.ani` 攻击框或 `.atk hit info`，故 `resolveMonsterReach` 走 `profile.monster.reachPx.melee/ranged` 或 fallback（`monsterAi.ts:68-100`），不使用真实 `.ani` 帧框；朝向 `m.facingLeft = decision.facingLeft`（`:4143`）由 dxToTarget 决定，但命中盒不随朝向偏移。 | **reach 数据化未达 `.ani` 帧框、攻击盒对称**成立（S_A）：S_B 复核。 |
| `[fixed]` 标记 | `src/pvfCatalog.ts`、`src/data-pvf/mobParser.ts` 中无 `[fixed]` 标记解析（仅 `fixedGbk/fixedAscii` 读字节工具）；`data-pvf/*` 无 `fixed` 字段。 | **未解析 `[fixed]`** 成立（S_A）；S_B 复核。 |
| 出生点 clamp | `dungeonEngine.ts:1003` `x: Math.max(minX + 48, Math.min(maxX - 20, mx))`：PVF `.map [monster]` 的出生 x 被夹到 walkRect 内 `[minX+48, maxX-20]`（y 夹 `[minY,maxY]`），非原始坐标。 | **出生点被 clamp** 成立（S_A）；S_B 复核。 |
| 动作时长与 `.ani` 帧时序 | `monsterAi.ts:330-354` attack 状态：`windupMs = need('ext:monster.attack.windupMs')`、`totalMs = need('ext:monster.attack.totalMs')`（回退常量，与旧 220/520 同值），`hitPoint = !attackDidHit && elapsed>=windupMs && stateMs<windupMs`，`elapsed>=totalMs` 回 stay；未读 `.ani` 帧 `delay_ms`/攻击帧时序。`dungeonEngine.ts:4081-4095` 命中时点由 `decision.attack.hitPoint` 驱动。 | **动作时长仍为常量/回退，无 `.ani` 帧时序** 成立（S_A）；S_B 复核。 |

> 上述 5 项在 S_A 为“独立可见的现有缺口”，与用户实机反馈方向一致；t44 不修代码，仅登记为待复核基线。t48/t49 在 S_B 的修复是否成立，必须由 t44 在最终字节上重新 grep/运行对应测试与（如可得）真实浏览器复现来独立判定，**不采信 t48/t49 自述**。

## 10. 诚实口径核对（S_A）

- 真实 A5 资源：`game-files/` 仅有 `ch12`（mtime 2026-12-30 23:03:05）；`game-files/client` **不存在**；`game-files/client/Script.pvf` 不存在。与 t23 failed 一致。
- t20 最终报告 §10 声明：t24/t25/t29/t30/t31/t32 未执行/未通过；只预留 `ResourceManager.init(...,{profileId})`、`pvfWorker` 版本解析返回、`resolvePhysicsVersion` 内容指纹识别与 pvf-only/rejected 遮罩、`createTransportForProfile(core,'ch5')` 显式抛「未实现」。**报告未把 A12/pvf-only 当 ch5 通过**；t44 独立复核确认 `game-files/client` 不存在，S_A 对 ch5 的验证只能到“拒绝路径/未继承 A12”（见 `tests/data-pvf`、`tests/acceptance` 内相关用例），不构成 ch5 通过。
- `room02-status` 仍 partial(1/7)、Boss 结算链未达成、协议 UI 面板未发帧：均已在 t20 报告中如实标注，t44 独立审计一致。

## 11. 阶段 A 证据索引

| 路径 | 说明 |
|---|---|
| `docs/verify/integration-final/report.md` | 本报告（阶段 A；最终 verdict 待 S_B 更新） |
| `docs/verify/integration-final/evidence/snapshot-t0.txt`、`snapshot-t0-hashes.txt` | 快照 S_A 时点、HEAD、56 文件 SHA-256 |
| `docs/verify/integration-final/evidence/{tsc,build,test-wasm,data-pvf,protocol,protocol-ui,integration,acceptance,physics,baseline-fixtures,run-acceptance,baseline,wiring-audit,d1-status,room02-status}.log` 与 `*-exit.txt` | 命令输出与退出码 |
| `docs/verify/integration-final/evidence/build-out/**` | 独立临时构建产物（与 tracked dist 对照） |
| `docs/verify/integration-final/evidence/{run-acceptance,baseline,wiring-audit,d1-status,room02-status}.json` | 各运行器结构化报告（独立副本） |
| `docs/verify/integration-final/evidence/d1-revisit-probe.json/.log`、`e2e-evidence-audit.json/.log`、`ws-wire-decode.json/.log` | 独立探针与 E2E 审计输出 |
| `docs/verify/integration-final/evidence/acceptance-artifacts-before.txt`、`backup-acceptance-artifacts/` | run-acceptance 改写 artifacts 前的备份（已恢复，哈希一致） |
| `web-client/scripts/verify-integration/ts-resolve-hook.mjs`、`d1-revisit-probe.ts`、`e2e-evidence-audit.mjs`、`ws-wire-decode.mjs` | 独立复核脚本（仅写本范围；不依赖产品测试夹具） |

## 12. 待 S_B（最终字节）复核清单（captain 给出时点后执行）

1. 记录新快照 S_B 时点、HEAD、文件 SHA-256 清单，与 S_A 做 diff（列出 t48/t49 改动文件）。
2. 在 S_B 上重跑 §2 全部命令（tsc、临时 outDir build、test:wasm、data-pvf、protocol、protocol-ui、integration、acceptance、physics、baseline fixtures、run-acceptance、baseline --skip-browser、wiring-audit、d1-status、room02-status）。
3. 在 S_B 上重跑 `d1-revisit-probe.ts`（D1 回归必须仍 29/29；若 t49 改了 a12Client/dungeonEngine 需确认未回退 D1）。
4. 重新核对 §5 dist 与独立构建、wasm 哈希。
5. 在 S_B 上重新独立取证 §9 的 5 项战斗问题（grep + 对应测试 + 如有真实浏览器复现则记录）；通过标准：每项须有最终字节上的实际源码消费点/测试结果，且与用户反馈方向一致；缺一即列 finding。
6. 复核 E2E 证据是否补齐/标注（F-S1/F-S2），必要时用 S_B dist 重跑最小 E2E。
7. 更新本报告 verdict（pass / needs_revision）并附证据；范围核对、诚实口径保持。

---

**阶段 A 结论（冻结快照 S_A）**：验收命令全通过；D1 独立验证通过；dist 与构建一致；范围未发现越界；Boss 结算链 E2E 未达成已如实标注；用户反馈战斗问题在 S_A 仍可见（§9）；E2E 证据链存在覆盖缺口（F-S1/F-S2）。**最终 verdict = 待定（in_progress），等待最终字节快照 S_B。**
