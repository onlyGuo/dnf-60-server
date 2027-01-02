# t44 独立复核报告（S_B 最终字节）：A12 集成最终工作区字节

> **状态：最终（S_B，2027-01-01 13:07:45 +08:00 冻结）。verdict（A12 范围）= pass，附非阻断 low 观察与如实列出的未达成/遗留项。**
> 任务：t44（verification，独立于 t20/t42/t38/t40/t47/t51/t53）。attempt 2 = `0b180b43-0fdc-4a39-b6e8-db602d2a81ea`（attempt 1 = `ad442d33-3250-4d5f-ad8e-883514d886d1` 完成了阶段 A 冻结快照 S_A，备份见 `stage-a-report.md`，证据在 `evidence/` 根下；本报告为 S_B 最终版本）。
> 写范围：`docs/verify/integration-final/**`、`web-client/scripts/verify-integration/**`（新建）。未修改产品源码、测试、dist、`src/main/java`、`game-files`。`run-acceptance` 运行期间改写的 `scripts/acceptance/artifacts/*` 已从备份恢复；随后 t43 于 13:10:03–13:10:52 自行刷新 artifacts 与 `docs/test/acceptance-matrix.md`（非本任务写入）。
> 依据：captain「可复核」最终字节时点通知（2027-01-01 13:07 +08:00）：产品源码自 t52 完成后未再变化（t53/t54/t43 均未改产品字节）。

---

## 0. 快照定义（被审字节 S_B）

| 项 | 值 |
|---|---|
| 快照 S_B 时点 | **2027-01-01 13:07:45 +08:00**（`evidence/SB/snapshot-SB.txt` 落盘）；防漂移复核 13:10:11、13:20:18：**全部关键文件与 S_B 一致**；`src/**` 中 mtime > 13:07:45 的文件为 0 |
| HEAD | `c25029db41a1289398e826f2bc0520da66a00f74`（未提交，工作区含全部改造） |
| 关键文件（SHA-256 与 captain 口径逐项一致） | `dungeonEngine.ts 689671334558745ae0e474cb3bc52437693c49684f1bb962e3901fbad619481b`（247,566 B，12:23:30）；`main.ts 59547dd79ae77a03c8c8ec12db71035cbc64440a92f4630b8df8a558cd5ca409`（242,562 B，10:34:07）；`data/battleTiming.ts f18f1da238609c0035a1d31c62459661bfb91f8c9cecc94100ead329aa20b1d6`（22,555 B，12:21:41）；`data-pvf/monsterAi.ts 4c1ddf6f2df5e9c091034c8db006d7d450cef0ebcd87ba84e1bcc41848019268`（35,075 B，10:16:56）；`data-pvf/combat.ts ab8e40d9a69cf31a62475d6d609ead1c581eb1aaee08252f08381b5b18e4259d`（32,724 B，10:13:07）；`data-pvf/mapParser.ts 7aaae97508cb7aafec68deee070f3c42ab8f7e5cc41238cbe33e13cc2abc3fc5`（5,593 B，10:13:07）；`pvfCatalog.ts 92790ce6601d130178e969b98904be4c22a3fd97f028ca155ca001fdb1dc16f2`（120,692 B，10:13:42）；`a12Client.ts d42312ef9d10a51faca35270032ac864d78cfbcc761523067590c776ef78099a`（58,241 B，08:10:03） |
| dist | `index.html 12e8f07db6da0023cd65265c6a992ed3d069a9f5e8a95f03b793d2c19125d71d`（5,057 B，12:29:52）；`assets/index-aVJnKAtI.js`（671,232 B，sha256 `fecb6f8b502f2a66e94380c0d9cc2db4e105a594ea91ab9eaf631dad03ac3928`）；`assets/index-CoKsg9pB.css`（5,040 B，`22f00de2…`）；`assets/pvfWorker-MReVFexR.js`（87,347 B，`4fd8c382…`）；`wasm/core.wasm`（5,133,579 B，`59b75e7271e1ef37665fbd8d219053f3f62127f5a6d4e66dcad3001cb909443b`）；`wasm/wasm_exec.js`（17,567 B，`4703f2fb…`） |
| 文档 | `docs/impl/battle-feel.md bf1d1ff7…`（39,806 B，12:30:41）；`docs/impl/line-a-physics.md 56aca2e2…`（62,033 B，12:29:40）；`docs/verify/line-a/t52-battle-feel-fix.md`（4,476 B，12:30:41）；`docs/review/battle-feel/round-2.md`（26,992 B，12:48:58） |
| 后续非产品变更 | `docs/test/acceptance-matrix.md` 13:10:52（93,809 B，373→ 更新为含 t54 §5.4）；`scripts/acceptance/artifacts/{combat-experience-status,combat-experience-test-output,d1-status,d1-test-output,room02-status,room02-integration-output,wiring-audit}.json` 13:10:03–13:10:52；`acceptance-report.json` 仍为 12:37:38。**均不改变 S_B 产品字节** |

---

## 1. 结论（verdict）

| 验收标准 | 结果 | 证据 |
|---|---|---|
| 1. 范围核对（无越界、无敏感信息、未声明改 protocol/protocol-ui 内部） | **通过** | §3 |
| 2. D1 重访 8 字节（独立探针复现 + 跨房间快照恢复） | **通过** | §4；`evidence/SB/d1-revisit-probe.json`（29/29） |
| 3. 主循环接线有效性（data-pvf / protocol-ui / 版本 profile / rankConfig / onStartGameResult） | **通过** | §6；独立数值探针 50/50 + 引擎行为探针 5/5 + tests/battle 21/21 |
| 4. 验收命令全量独立重跑（记录退出码） | **通过** | §2 全部 exit 0：`run-acceptance` 15/15 suites 281/281 |
| 5. dist 去 CR 归一与源码构建一致、public↔dist wasm 同哈希 | **通过** | §5 |
| 6. A12 浏览器 E2E 证据复核 | **部分通过（如实）**：最终 dist 的加载/登录/进副本/X 普攻命中/Z 对照/换房/重访/协议 UI 实测通过；**Boss 房→0:35→0:72/0:73 4 卡→0:74→0:34/1:49 未达成**；连段递增、浏览器侧受击硬直/击退/damage1 连续帧未观测到 → 不判通过 | §7；`evidence/SB/e2e-final2-audit.json`（37/37） |
| 7. 诚实口径（真实 A5 缺失、ch5 全阻塞、未把 A12/pvf-only 当 ch5） | **通过** | §8 |

**verdict（A12 范围）= pass**：S_B 的构建/类型/golden/各测试套/run-acceptance/D1/dist 全部通过；5 项用户反馈战斗问题在最终字节上有真实源码消费点、独立探针与行为测试证据（§6）；未达成项（Boss 结算链、连段递增、浏览器侧受击连续帧）与遗留项（技能 `.ani` 时长/技能矩形/`.ai` 状态机等）**如实列为 partial/未达成**，不当作通过。非阻断 low 观察见 §9。真实 ch5 仍被 t23 阻塞，不计入通过判定。

---

## 2. 验收命令独立重跑（S_B，2027-01-01 13:07:59–13:10:52 +08:00）

| 命令（cwd=`web-client` 除非注明） | 退出码 | 输出摘要 | 证据（`evidence/SB/`） |
|---|---|---|---|
| `npx tsc --noEmit` | 0 | 3.72s，无 TS 诊断 | `tsc.log`、`tsc-exit.txt` |
| `npx vite build --outDir ../docs/verify/integration-final/evidence/SB/build-out --emptyOutDir`（等价 `npm run build`，临时 outDir 不污染 tracked dist） | 0 | vite 6.4.6，**52 modules transformed**，built in 1.34s；`index.html` 5.06kB、`assets/index-aVJnKAtI.js` 671.23kB（gzip 208.37）、`index-CoKsg9pB.css` 5.04kB、`pvfWorker-MReVFexR.js` 87.35kB | `build.log`、`build-exit.txt`、`build-out/**` |
| `npm run test:wasm` | 0 | PASS 01(240)/02(180)/03(180)/04(300)/`line-a/05_wakeup_invuln`(240) 均 0 diff；**ALL WASM GOLDEN PASSED: 5 files, 1140 frames, 100% bit-exact vs native** | `test-wasm.log`、`test-wasm-exit.txt` |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test "tests/battle/*.test.ts"` | 0 | **tests 21 / pass 21 / fail 0**（battle-feel 13 + battle-behavior 8；含 T52-X-HIT / T52-X-YTOL / T52-COMBO-WINDOW / T52-JUMP-TIMING / T52-MOB-TOLERANCE / T52-MOB-HIT / T52-CAST-FIRST / T52-READ-ANIS-REJECT / T52-HURT-0x0E） | `battle.log`、`battle-exit.txt` |
| `node --experimental-transform-types --test "tests/data-pvf/*.test.ts"` | 0 | 89/89 pass | `data-pvf.log` |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test "tests-protocol/*.test.ts"` | 0 | 61/61 pass | `protocol.log` |
| `node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test "tests-protocol-ui/*.test.ts"` | 0 | 32/32 pass | `protocol-ui.log` |
| `node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test "tests-integration/*.test.ts"` | 0 | 11/11 pass | `integration.log` |
| `node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test "tests/acceptance/*.test.ts"` | 0 | 41/41 pass（skipped 0） | `acceptance.log` |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test "tests/physics/*.test.ts"` | 0 | 33/33 pass | `physics.log` |
| `node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs` | 0 | 14/14 pass | `baseline-fixtures.log` |
| `node scripts/acceptance/run-acceptance.mjs --json docs/verify/integration-final/evidence/SB/run-acceptance.json` | 0 | **ACCEPTANCE PASSED: suites 15/15, tests 281/281, failed=0, skipped=0**（tsc、tests/acceptance 41、physics 33、data-pvf 89、protocol 61、protocol-ui 32、integration 11、baseline 14、wasm golden、d1-status、room02-status、combat-experience-status、check-map、wiring-audit、vite build 临时 outDir 各阶段 exit 0）；运行后其改写的 artifacts 已恢复（与运行前逐文件哈希一致） | `run-acceptance.log`、`run-acceptance.json`、`acceptance-artifacts-before.txt`、`backup-acceptance-artifacts/` |
| `node scripts/baseline.mjs --skip-browser --out docs/verify/integration-final/evidence/SB/baseline.json` | 0 | **BASELINE PASSED: passed=5 failed=0 skipped=2**（npm ci/浏览器冒烟 skipped；tsc/build/wasm/node:test 基线夹具/HTTP 冒烟 pass） | `baseline.log`、`baseline.json` |
| `node --experimental-transform-types --import ./scripts/verify-integration/ts-resolve-hook.mjs scripts/verify-integration/d1-revisit-probe.ts --json …` | 0 | **29/29 PASS**（D1 独立探针，§4） | `d1-revisit-probe.log`、`.json` |
| `node --experimental-transform-types --import ./scripts/verify-integration/ts-resolve-hook.mjs scripts/verify-integration/battle-feel-probe.ts --json …` | 0 | **50/50 PASS**（独立战斗数值探针，§6） | `battle-feel-probe.log`、`.json` |
| `node --experimental-transform-types --import ./scripts/verify-integration/ts-resolve-hook.mjs scripts/verify-integration/battle-engine-probe.ts --json …` | 0 | **5/5 PASS**（独立引擎行为探针：出生点不 clamp、`[fixed]` 传播，§6） | `battle-engine-probe.log`、`.json` |
| `node web-client/scripts/verify-integration/e2e-final2-audit.mjs --json …` | 0 | **37/37 PASS**（t54 证据独立审计，§7） | `e2e-final2-audit.log`、`.json` |
| `node scripts/acceptance/wiring-audit.mjs --json …` | 0 | wired=53/53、legacyCleared=13/13、pendingStillOpen=10/10（见 §9 LEG-01） | `wiring-audit.log`、`.json` |
| `node scripts/acceptance/d1-status.mjs --json …` | 0 | `D1_STATUS verdict=passed` | `d1-status.log`、`.json` |
| `node scripts/acceptance/room02-status.mjs --json …` | 0 | `ROOM02_STATUS verdict=passed`（7/7 子项全部 passed） | `room02-status.log`、`.json` |
| `node scripts/acceptance/combat-experience-status.mjs --json …` | 0 | `verdict=partial`，**7/10 passed**：CE-01/02/05/06/08/09/10 passed；CE-03/04 partial；CE-07 blocked；R2-A10 blocked；testEvidence ok=true stale=false shaMatch=true tests=44 pass=44 | `combat-experience-status.log`、`.json` |

中间态：S_B 之前我曾漏加 `--import ./tests/physics/ts-resolve-hook.mjs` 运行 tests/battle，导致 `battle-behavior.test.ts` 加载失败（`battle.log` 被正确命令重写）；按文件头注释补上 flag 后 21/21 通过——属我的命令错误，不是产品缺陷。

---

## 3. 范围核对（S_B）

- **`src/main/java` 零改动**：`git status --short -- src/main/java` 为空；`git diff --stat -- src/main/java` 为空。
- **`game-files` 未被改/删**：`git status --short -- game-files` 为空；`game-files/ch12/Script.pvf` 158,170,460 B，mtime 2026-12-30 23:02:55，SHA-256 `eae8983dfce9098dbf131a9dbe2581afc8b59528be5cc253aa263a923b19d652`（与 t6 档案一致）。
- **无敏感信息**：`git diff -U0 -- web-client` 与 `web-client/scripts/verify-integration/**` 检索 `Authorization|Bearer …|password=|admin-token|.db-secrets` 无命中。
- **`src/protocol/**` 与 `src/protocol-ui/**` 内部未改**：`protocol/**` mtime 均 ≤ 04:26:13（t35），`protocol-ui/**` 均 ≤ 04:47:07（t39）；S_A→S_B 期间无变化。`src/data-pvf/**` 的 S_A→S_B 变化（`aniParser/combat/index/mapParser/monsterAi`）与新增 `src/data/battleTiming.ts` 均为 t48/t49 声明的数据侧/引擎侧改动；`dungeonEngine/main/pvfCatalog` 的 S_A→S_B 变化亦为 t48/t49/t52 声明范围。
- **S_A→S_B 变化清单（对照 `evidence/snapshot-t0-hashes.txt` 重算，仅产品 src）**：`data-pvf/aniParser.ts`、`data-pvf/combat.ts`、`data-pvf/index.ts`、`data-pvf/monsterAi.ts`、`dungeonEngine.ts`、`main.ts`、`pvfCatalog.ts`；新增 `data-pvf/mapParser.ts`、`data/battleTiming.ts`、`tests/battle/*`、`tests/data-pvf/t48CombatData.test.ts`、`tests/data-pvf/combatMonster.test.ts` 等（t48/t49/t52/t53 范围）。无其他产品文件变化。
- **F-S4（阶段 A 观察）**：`client-patch-ch12/manifest.json` 按 captain 确认归为 AGENTS.md §7 记载的既有本地改动（非 t20/t48/t49/t52），保留、不列为越界/缺陷。
- **`dist/**`**：t52 重建的 `index-aVJnKAtI.js` 等（见 §5），本任务未改写。

---

## 4. D1 回归（0:29 重访 8 字节）

- 源码复核：`a12Client.ts:1413-1463` case 29 按 `u8 x,y + u32 seed + u8 hell + u8 mode`；`mode===0 || remaining()<4` → `onDungeonRoomRevisit({x,y,hellDifficulty})`；首访解析 mapId/mobCnt/怪物行/objects/hellEnabled。`main.ts:1458-1461` 回调接线；`dungeonEngine.ts:1055-1106 onDungeonRoomRevisit` 恢复该坐标自己的 `roomMap/monsters/breakables/drops/targetMonster` 快照，保留 `clearedRooms/visitedRooms`，清瞬态，`placePlayerAtRoomEntry`，`finally` 中 `roomLoading=false` + `sendFinishLoading()`；快照缺失仅 warning，且懒加载只用 `mapIdByCoord.get(rKey)`（非 0），否则保留当前地图不卡死；不调用 `loadDungeonRoomMap(0)`。
- **独立探针 `scripts/verify-integration/d1-revisit-probe.ts` → 29/29 PASS（exit 0）**（`evidence/SB/d1-revisit-probe.log` 与 `.json`；自建 ts-resolve-hook，不引用 tests-integration 夹具）：
  - 8 字节 `0000393000000000` → `onDungeonRoomRevisit` 1 次、`onDungeonRoom` 0 次、解码 `{x:0,y:0,hellDifficulty:0}`、seed=12345 与 bodyHex 一致；
  - 截断/极短包仍走重访回调、坐标/hell 原样；
  - 首访 mode=1 手写字节完整包 → onDungeonRoom、mapId=3、怪物 `{spawnIndex:7,objId:500,monsterId:100,level:1,role:3}`、对象条目 `uid=4321,itemId=5001,addInfo=2`、hellEnabled=true；mode=2 → cleared=true；
  - 引擎跨房间：A(map3, spawnIndex=1→x=520，对象绑定 dropObjId=4321) → 怪死/物毁/加掉落/标记已清 → B(map4) → 重访 A：恢复 A 自己的 map（引用 === 首访 A 的 map）、monsters 引用仍 dead/hp=0、breakables 仍 destroyed、drops 引用保留（objId=777）、clearedRooms 保留、`roomLoading=false`、`sendFinishLoading`=3、`loadCalls` 仍 `[3,4]`（无 0）、从右门进入 px=824、门冷却 45；再重访 B：map4、objId=501 仍活、不调 0、finish=4；
  - 快照缺失 (5,5)：不抛异常、`roomLoading=false`、仍发 1:40、不新增 `loadDungeonRoomMap` 调用、保留当前地图（B map4）。
- 既有回归：`tests-integration` 11/11、`tests/acceptance` 41/41（含 D1 三条，skipped 0）、`d1-status` verdict=passed。
- `room02-status` 在 S_B 已为 **passed（7/7 子项）**（t43 更新脚本判定，读取 tests-integration 等真实输出；D1 passed）——与 stage-A 的 partial(1/7) 不同，是脚本更新而非产品行为变化。

---

## 5. dist 一致性（S_B）

- 独立构建 `evidence/SB/build-out` 与 tracked `web-client/dist` 文件列表完全相同（6 文件：`index.html`、`assets/index-CoKsg9pB.css`、`assets/index-aVJnKAtI.js`、`assets/pvfWorker-MReVFexR.js`、`wasm/core.wasm`、`wasm/wasm_exec.js`）。
- 文本文件去 CRLF→LF 归一后**逐字节相同**：`index.html` 5,057B、`index-aVJnKAtI.js` 671,232B、`index-CoKsg9pB.css` 5,040B、`pvfWorker-MReVFexR.js` 87,347B、`wasm_exec.js` 17,567B；`wasm/core.wasm` 二进制相同（5,133,579B）。
- `public/wasm/core.wasm` 与 `dist/wasm/core.wasm` SHA-256 均为 `59b75e7271e1ef37665fbd8d219053f3f62127f5a6d4e66dcad3001cb909443b`；`wasm_exec.js` 两侧同为 `4703f2fb…`（`evidence/SB/wasm-sha256.txt`）。
- `dist/index.html` 实际引用 `./assets/index-aVJnKAtI.js` 与 `./assets/index-CoKsg9pB.css`（与 t54 证据入口一致，见 §7）。
- 注：HEAD 旧 wasm 94fb2786…/5,010,497B → 当前 59b75e72…/5,133,579B 为 t41/t46 线 A 重编预期；t52 未再改 wasm。

---

## 6. 5 项用户反馈战斗问题 —— 最终字节独立取证（不采信 t48/t49/t51/t52/t53 自述）

探针：**`battle-feel-probe.ts` 50/50 PASS**（直接导入 `src/data/battleTiming.ts` 与 `src/data-pvf/index.ts` 的纯函数/解析器，自建断言）；**`battle-engine-probe.ts` 5/5 PASS**（自建最小引擎桩）；运行证据：`tests/battle` 21/21、`tests/data-pvf` 89/89、`tests-integration` 11/11、`run-acceptance` 281/281；并已独立阅读源码消费点。

### 6.1 项 1：玩家攻速/施放接入与动作时长 —— **已修复（provisional 规则）**

- 接线链（最终字节）：`a12Client.ts:1225-1226` `attackSpeed = getInt16(70)/10`、`castSpeed = getInt16(72)/10` → `onSelfStats`；`main.ts:982-983` 存 `selfAttackSpeed/selfCastSpeed`（0/非法不覆盖）→ `main.ts:3398-3399` 传入 `buildDungeonPlayerContext` → `dungeonEngine.ts:529-532` `DungeonPlayerContext.selfAttackSpeed/selfCastSpeed`。
- 引擎消费：`dungeonEngine.ts:1839-1850 basicAttackTiming` → `resolveBasicAttackTiming({motion, ani, attackSpeed, weaponKey, isGunner})`（`battleTiming.ts:129-163`：`.ani` 帧 delay 累加排除 ≥5000ms 哨兵帧 → 基时长，`durationMs = round(base/scale)`）；`performNormalAttack` `:2052-2070` 用 `comboTiming.baseMs` 作 `maxHoldMs`、`attackScale` 作 `actionScale`；`stepActiveSkillAction` `:2929-2982`：`.skl [casting time]` → `resolveSkillActionTiming`（读条按 castSpeed，`castRemainMs` 墙钟递减；其余动作时钟 `scaledStepMs(dtMs, actionScale)`，`phaseMs/pMotionMs` 同步缩放）；`jumpAttack.remainMs -= scaledStepMs(dtMs, actionScale)`（`:1636`，BF-R1-02）；`pMotionMs += scaledStepMs(...)`（`:1675/:1686`）；移动动画时钟仍按 dt（不属攻击动作）。
- 独立探针（`battle-feel-probe` A1–A17）：850‰→scale 0.85（有效值亦输出 1 条 provisional 告警，BF-R1-06）；缺失→回退 1000/1 + 告警；700‰→0.7；`scaledDurationMs(600,0.85)=706`、`(550,0.85)=647`；真实夹具 `swordman-attack3.ani.bin` → 基 550ms（无哨兵）；`gunner-attack1.ani.bin` → 动作基 200ms + 哨兵 10,000ms；剑士 attack3 @850 → 647ms；`.ani` 未就绪回退 attack1 240ms（provisional 告警）→ 墙钟 282ms；`attack1shootdown` 手炮回退 310ms；技能读条 `.skl casting 800ms @施放 700` → 1143ms（actionScale 0.7）；无 `[casting time]` → actionScale 0.85、castMs 0；`skillCastingBaseMs` 单/双/多值语义；连段窗口 `resolveComboWindowMs(706)=956`（BF-R1-03）。
- 行为测试（产品自带，S_B 重跑通过）：`T52-COMBO-WINDOW`（850 攻速 attack1 墙钟 ≈706ms 后按 X → attack2 → attack3；maxHoldMs 600/650/550）、`T52-JUMP-TIMING`（850 攻速 jumpAttack 存活 ≈353ms、高攻速不拖长）、`T52-CAST-FIRST`（spec 第 8 次才就绪仍等到，castMs=857，读条期冻结动作时钟）。

### 6.2 项 2：怪物 `attackSpeedScale`、reach 单侧朝向与缩放后 windup/total —— **已修复（provisional；windup/total 基值仍非 `.ani` 帧时序 → CE-04 partial）**

- 数据/纯函数：`monsterAi.ts:147-213 resolveMonsterProgression`：`attackSpeedScale = mob.attackSpeed / permilleBase(1000 verified)`（缺失→回退 1000 + 告警）；`decideMonsterAction`（`:282-...`）：`scaleMs = max(1, round(base / attackSpeedScale))`，`baseWindupMs=220`、`baseTotalMs=520`（`combat.ts:56-57` PROVISIONAL_FALLBACKS，非 `.ani` 帧时序），`attack.windupMs/totalMs = scaleMs(base)`，冷却 `(attackDelay/scale)*(jMin + rng*jRange)`；`reach` 经 `resolveMonsterReach`（`.ani attackBoxes → .atk [hit info] 首正数 → profile.monster.reachPx → fallback`，`monsterAi.ts:73-105`）。
- 引擎消费：`dungeonEngine.ts:4463-4512` 调用 `decideMonsterAction`（attack 状态），命中时点 `decision.attack.hitPoint`；`reach = decision.reachPx`；攻击盒 `mobAttackBoxAt({x:m.x,y:m.y,z:m.z,facingLeft:m.facingLeft,reach,halfDepth:atkHalfDepth,height:mobDims.height})`（`:4500-4508`）——**单侧朝向前伸**（`battleTiming.ts:233-246`：面左 `x0-reach`、面右 `x0`，`w=reach`）；`nextStateMs/nextAiCooldownMs` 来自 decision（`:4565-4571`）；`m.facingLeft = decision.facingLeft`（`:4596`）；`monsterReachInput(m)`（`:4629-4649`）读 `.mob [attack motion]` 的 `.ani` 缓存（`aniAttackReachPx`）与 `.atk [hit info]`。
- 独立探针（B1–B12、B14–B20）：goblin 夹具 attackSpeed=400/width=40/depth=10/hitRecovery=500/moveSpeed=300/attackDelay=1500；scale=0.4（source=mob）；1000‰→1；缺失→回退 1000 + fallback 告警；reach 链：ani 120 → `ani.attackBoxes`、无 ani 时 atk [90,30] → `atk.hitInfo.unconfirmed` 90、无 ani/atk → profile/fallback（正值）；goblin(0.4) 发起攻击 `windup 550 / total 1300`（base 220/520 ÷0.4）、1000‰ 时 `220/520`；stateMs=500→hitPoint=false；stateMs=540（elapsed 556.67≥550 且 stateMs<550）→ hitPoint=true（只触发一次窗口）；stateMs=560→false；@1300ms → nextState=stay，冷却 `1500/0.4×0.75=2812.5`；Y 容差 dy=28→attack、dy=29→move（不发起）；朝向：目标在左→facingLeft=true（B14）；面右盒 `x=100,w=120,y=175,h=50,d=76`，面左 `x=-20,w=120`；**|dy|=28 面右重叠、面左（背对）不重叠**；旧 halfDepth=5 在 |dy|=28 不重叠（死区证据）。

### 6.3 项 3：`[fixed]` 标记 —— **已解析并消费（provisional 语义：原地不追击、仍可面向/攻击）**

- 解析：`data-pvf/mapParser.ts:45-86 parseMapMonsterDataLine`：行尾反引号标签收入 `tags`、`isFixed = has('fixed')`、`role`（Boss/super champion/champion/normal）；`pvfCatalog` `[monster]` 行流式解析与之同口径（`spawnIndex` 为 `[monster]` 段数据行原始行号，无效行占号；`:1020-1040` 区域逻辑）。
- 引擎消费：`dungeonEngine.ts:1119` `fixed: spotDef?.isFixed === true || (spotDef?.tags ?? []).includes('fixed')`；`:4602-4615` `decision.action==='move'` 时若 `m.fixed` → `m.state='stay'` 丢弃 chase dx/dy 并 `warnOnce('t49fixed:…')`（仍按 `decision.facingLeft` 面向玩家、进入距离仍可攻击）。
- 独立探针（C1–C4）：真实 `.map` 行 `5003 1 0 773 184 … \`[fixed]\` \`[normal]\`` → isFixed=true、tags=[fixed,normal]、role=0、x=773/y=184；`[fixed]+[boss]` → isBoss=true、role=3；`map-b801.map.txt` `[monster]` 段 `isFixed` 行数 = 原文 `[fixed]` 标记数（>0）；非 fixed 行 isFixed=false。
- 引擎行为探针（`battle-engine-probe`）：`isFixed=true` 的 `pvfMonsters` 槽 → `LiveMonster.fixed=true`，非 fixed → false。

### 6.4 项 4：出生点不 clamp —— **已修复**

- 源码：`dungeonEngine.ts:1060-1108`（`onDungeonRoom` 怪物构建）：`mx/my` 直接取 `.map [monster]` 槽位坐标（`spawnIndex` 按 `.map` 原始行号匹配，`spawnOf`；越界只 `warnOnce('t49mobout:…', '保留 .map 原坐标不 clamp')`），`LiveMonster` `x: mx, y: my`（`:1095-1096`）**无 `Math.max(minX+48, …)` clamp**。
- 独立引擎行为探针（`battle-engine-probe` 5/5）：`.map` 出生点 `(999,60)` 远超 walkRect `(16,156,864,184)` → `LiveMonster.x=999, y=60` 原样保留；在界内 `(520,240)` 原样；产生 `t49mobout/保留 .map 原坐标` 告警；`loadDungeonRoomMap` 仅调用 `[3]` 一次、`roomLoading=false`、1:40 发一次。
- 同族数据化：`spawnIndex` 按 `.map` 原始行号（`dungeonEngine.ts:1020-1050`）；`mobHurtBox` 用 `resolveMobHurtDims`（`.mob width/depth/floatingHeight` + `.ani 0x0E` 帧框，`mobHurtDimsOf` `:4194-4211`；无 0x0E 时 goblin 22/5/76、倒地 height 28、带真实 0x0E 时 42/5/66，见 `T52-HURT-0x0E` 与探针 E1/E2）；`playerHurtBox` 用 `resolvePlayerHurtDims`（`.chr width/depth`）。

### 6.5 项 5：玩家受击反馈（硬直/击退/damage1） —— **引擎已接通并通过行为测试；浏览器侧仅部分确认（如实）**

- 源码：`dungeonEngine.ts:4510-4562` 怪物命中玩家后：`computeHitReaction(profile,{reactionClass: reactionClass('damage'), hitStopRaw: lineA.hitStopRaw.value, hitRecovery: selfHitRecovery ?? fallback, mode:'pve'})` → `resolvePlayerHurtFeedback({damage: rawMobDmg, hitstunMs: pHit.delayMs>0 ? pHit.delayMs : fallback, knockbackPxPerSec: profile.hit.knockbackDefault},{knockbackDecelPerMs: profile.hit.knockbackDecelPerMs})` → `pHitstunMs = fb.hitstunMs`；`pHurtVx = away × 400`；`pHurtAccel = -away × fb.knockbackAccel`；`pHurtFeedback = {hitstunMs, knockbackMs, knockbackAccel, source:'monster'}`；清 `activeAction/jumpAttack/pDashing/recoilVx/comboStep`；`pMotion='damage1'` + `ensurePaperdollMotion(rig,'damage1')` + 去重告警（`玩家受击动作固定用 damage1`，provisional）。
- 消费：`dungeonEngine.ts:1492-1522` `pHitstunMs>0` 时冻结玩家输入（不响应技能/普攻/移动/跳跃/道具，跳过 activeAction），只推进 `moveWithinRoom(pHurtVx*dtSec)` + `integrateKnockbackVx(pHurtVx,pHurtAccel,hurtDtSec)`（线性减速到 0 或 cross-zero 归零），并继续 `stepMonsters` 与相机；硬直结束回 `pMotion='stay'`；死亡时清 `pHitstunMs/pHurtVx/pHurtAccel` 并发 `sendDieCharacter`。
- 独立探针（D1–D4）：`resolvePlayerHurtFeedback({damage:17,hitstunMs:199,knockbackPxPerSec:400},{knockbackDecelPerMs:1000})` → `hitstunMs=199, knockbackMs=199, knockbackAccel=2010, provisional=true`；无伤害/硬直 → 0/0/0；硬直上限 2000ms 钳制；并输出 provisional 告警。
- 行为测试（产品自带，S_B 重跑 21/21）：`T52-MOB-HIT`：goblin 在 `|dy|=20`（旧 10–28 死区）发起攻击 → 真实 `stepDungeon` 循环中 `hpEvents` 收到扣血（<5000）、`pHitstunMs>0`、`pMotion==='damage1'`、`pHurtFeedback.source==='monster'`、硬直期间按 X 不触发普攻 → 通过。
- **浏览器侧（t54，见 §7）**：仅观察到 `step-08-approach.png` 的红色 `-17` 受击数字（怪物前扑），HP 红球像素前后同为 2224（阈值裁剪 `hp-orb-red.py`），`ws.recv 0:32 = 0`，**未捕获到可证的 `damage1` 动作帧、硬直冻结或击退位移连续帧** → 浏览器实测「部分/未确认」，不判通过（引擎侧已由源码+探针+行为测试证明）。
- captain 核对口径的独立源码确认：`main.ts:3376-3420 buildDungeonPlayerContext` 每次调用重新读 `this.hpCur`（`hpCur: this.hpCur`），`onModifyHpMp` 回写 `this.hpCur = clamp(hp)`，`stepDungeon` 每 tick 由 `main.ts:2026` 传入新 `buildDungeonPlayerContext()`；HP 球绘制 `main.ts:4204 hpRatio = this.hpCur / max(1,this.hpMax)`（还有 `:4223` tooltip `HP:${this.hpCur}/${this.hpMax}`）。因此 `-17` 扣血真实写入 `this.hpCur`，其对血球像素的可见差异可能 <1px（-17 相对 60 级 hpMax 很小），**非显示缺陷**；`0:32` 是服务端下发的角色存活状态（`a12Client.ts` case 32 → `onCharacterLiveState`），受击扣血是客户端本地模拟，本轮不收到 `0:32` 与「无客户端上行 HP 变」一致，不构成缺陷。结论：受击反馈引擎链路成立；浏览器实测确认度不足，保持 partial 记录。

### 6.6 t52 BF-R1-01..08 逐项复验（以最终字节独立核对 + tests/battle 21/21 运行）

| id | 最终字节证据（独立核对） | 复验 |
|---|---|---|
| BF-R1-01 | `battleTiming.ts:364-378 monsterAttackBoxHalfDepth`：`max(mobHalfH, tol+2-playerHalfH)`；`dungeonEngine.ts:4493-4508` 用 `attackYTol=PROVISIONAL_FALLBACKS['ext:monster.attack.verticalTolerancePx'].value ?? 28` + `resolvePlayerHurtDims(...).halfH` 计算 `atkHalfDepth` 并传给 `mobAttackBoxAt`；探针 B17=25、B19/B20 死区/重叠复现；`T52-MOB-TOLERANCE`/`T52-MOB-HIT` 通过 | 关闭 |
| BF-R1-02 | `dungeonEngine.ts:1636` `jumpAttack.remainMs -= scaledStepMs(dtMs, actionScale)`；`:1675/:1686` `pMotionMs += scaledStepMs(...)`；探针 A6；`T52-JUMP-TIMING`（850→≈353ms、高攻速不拖长）通过 | 关闭 |
| BF-R1-03 | `battleTiming.ts:380-392 resolveComboWindowMs`（`max(1, ceil(d+grace))`，grace=250）；`dungeonEngine.ts:2052-2055` `comboResetMs = resolveComboWindowMs(comboTiming.durationMs)`；探针 A17=956；`T52-COMBO-WINDOW` 真实循环 attack1→attack2→attack3 通过 | 关闭 |
| BF-R1-04 | `dungeonEngine.ts:2941-2949` `timingWaitTicks <= 60` 等待、超时告警；`:2179-2214 preloadBasicAttackAtks` 预载 quickSkills/allSkillSlots 的 `.skl`；`T52-CAST-FIRST` 通过（spec 第 8 次才就绪仍等到） | 关闭 |
| BF-R1-05 | `dungeonEngine.ts:4640` `void this.res.readAnis([aniPath]).catch(() => {})`；`T52-READ-ANIS-REJECT` 通过（无 unhandledRejection） | 关闭 |
| BF-R1-06 | `battleTiming.ts:51-58` 有效攻速/施放各输出 1 条 provisional 告警；`dungeonEngine.ts:1848` 经 `warnOnce('t49:'+w)` 去重；探针 A2/A4；`T49-SPEED` 通过 | 关闭 |
| BF-R1-07 | `docs/impl/battle-feel.md §7` 与 `T52-HURT-0x0E`：真实 goblin `Animation_Goblin2/Attack1.ani` 0x0E → `damageBoxHurtDimsFromAni` 42/5/66；无 0x0E 22/5/76；`dungeonEngine.ts:4194-4206 mobHurtDimsOf` 异步取 attack `.ani` 并传 `aniDamageBoxes`；探针 E1/E2 | 关闭 |
| BF-R1-08 | `tests/battle/battle-behavior.test.ts`（27,437 B，新增 8 项，真实 `PvfDungeonEngine` 最小桩 + `stepDungeon` 循环）；S_B 重跑 `tests/battle` 21/21（battle-feel 13 + battle-behavior 8） | 关闭 |

### 6.7 遗留复核（F-S5）：`0.28` 与 `1.65+0.13L`

- `dungeonEngine.ts:2412 baseDamage: Math.round(baseSkillDmg * 0.28)` 是 **#12 M-137 格林机枪**的技能固定伤害倍率（同区域 `:2409` 是 `#39/#41 激光炮` 的 `0.44/0.36` 倍率等），**不是暴击率**；全 `src` 中已无 `Math.random() < 0.28` 暴击硬编码（`computeDamage` 接线 `:3846-3853` 已在 S_A/S_B 验证）。→ 遗留技能数值硬编码（CE-03 范围），非「暴击 0.28」缺陷。
- `dungeonEngine.ts:2291` `baseSkillDmg = Math.round(rawAtk * (1.65 + level * 0.13) * buffMul)` 仍在 `.skl [level info]` 行缺失（异步未就绪）时的 else 分支；`resolveSkillMultiplierFromLevelInfo` 路径在 spec/lvRow 存在时优先（`:2284-2289`）。注释 `:2281` 写「provisional 告警」但该 else 分支**未发现实际 `warnOnce` 调用**（仅注释）——见 §9 OBS-01。t48/t49 未移除该回退（t52 也未改）→ 如实列为遗留 provisional 回退 + 注释与实现不一致（low）。

---

## 7. A12 浏览器 E2E 证据复核（t50 `analysis/e2e-final` + t54 `analysis/e2e-final2`）

### 7.1 t54（`analysis/e2e-final2/**`，基于 t52 最终 dist）独立审计：**37/37 PASS**（`evidence/SB/e2e-final2-audit.log`、`.json`；脚本 `web-client/scripts/verify-integration/e2e-final2-audit.mjs`，不依赖 t54 的 tools 实现）

| 项 | 独立复核结果 |
|---|---|
| 入口与 dist 绑定 | `events.jsonl` `entry.resource` 5 项（index.html、CSS、`assets/index-aVJnKAtI.js`、wasm_exec.js、core.wasm）全部 HTTP 200、SHA-256 **与 `web-client/dist` 对应文件逐字节一致**；`dist/index.html` 5,057B/`12e8f07d…`、`index-aVJnKAtI.js` 671,232B/`fecb6f8b…`、`core.wasm` 5,133,579B/`59b75e72…`；请求 URL 仅加载最终 `index-aVJnKAtI.js`（无旧 bundle） |
| monitor 全程 | `events.jsonl` 166 条，以 `monitor.start` 开始（`04:34:06.014Z`→`04:56:11.556Z`，UTC；本地 12:34:06→12:56:11）；kind 计数：request 11、entry.resource 5、console 3（均 `type=log`：协议 UI 挂载 ×2、rankConfig 接线 ×1）、console.warn 58、ws.created 2、ws.sent 39、ws.recv 46、ws.closed 1；**无 console error/assert 事件、无 failedRequest/httpError 事件**；`monitor-summary.json` `final=true`（t54 自算，与我的重算一致）；58 条 warn 为 provisional/回退告警（例：hpBase 回退、`[t49] 怪物 … [fixed]`、`[t52] attack/cast speed`、`[combat] 暴击/背击回退`） |
| WS 原始解码（我独立从 `ws-full.jsonl` base64 切帧 + 去模糊 `((x>>2)|(x<<6))^0xB5`） | **112 帧**（与 `ws-frames.jsonl` 行数一致）+ 4 条网关控制短消息（id 2827/2833/12044/36626、`total=0`、非 A12 游戏帧，单独归类）；`ws.recv 0:29`×3：首访 `(0,0)` mode=1 mapId=3 mobCnt=4、首访 `(1,0)` mode=1 mapId=4 mobCnt=4、**重访 `(0,0)` wire 12B = `0000393000000000` + 4 字节尾零（x=0,y=0,seed=12345,hell=0,mode=0）**；`ws.sent 1:48`×2、`1:40`×3、`1:42`×8（DIE_MONSTER 上行）；`ws.recv 1:40`×3；`1:46`×1 |
| 重访不卡死证据 | 服务端日志 `server-log-final2-round.txt`：12:38:07 进入副本 1 难度 0 房间数 6 Boss 0 2；`12:52:02.567 MOVE_MAP -> 1 0 mapId 4 revisit false`；`12:56:11.551 MOVE_MAP -> 0 0 mapId 3 revisit true mobs 0`；重访后 `1:40` sent/recv；截图 `step-25-revisit-after3s.png` 存在（已清房间正常渲染，非加载提示） |
| X 普攻命中（t52 核心） | 截图 + 抓帧存在：`step-08-approach.png`（红色 `-17` 出现）、`step-09-after-x1.png`、`t54-x1/0013_00568ms.jpg` 与 `0014_00600ms.jpg`（README 记录伤害 976/1444、2 Combo、D 评分）、`ws.sent 1:42` 0→2（我独立统计为整段 8 次，与 README 计数链一致）；t54 站位 `|dy|≈0–10` 命中 |
| 连段（三连） | `t54-x3/0045_01551ms.jpg`（959、C）与 `0072_02448ms.jpg`（attack3 大弧光）存在；`1:42` 2→3；**未观察到伤害递增**（976/1444→959；第三击未见数字）→ 如实「部分」 |
| Z 技能对照 | `t54-z2/0015_00639ms.jpg` 存在（6390、B 评分、1:42 3→4）；`step-11/12/13/14` 清房截图存在 |
| 协议 UI 面板 | `step-26-proto-party-panel.png`、`step-27-panel-closed.png` 存在（队伍面板渲染 + Esc 关闭）；未点击发帧按钮（如实） |
| 怪物攻击/受击反馈 | `step-08-approach.png` 的 `-17` 数字存在；HP 球前后像素同为 2224（`step-08-hp-orb-before-after.png`）；`ws.recv 0:32` 为 0（未收到）；未捕获 `damage1`/硬直/击退连续帧 → **部分/未确认**（不判通过，见 §6.5） |
| Boss 结算链 | `ws.recv 0:35`、`0:34`、`0:72/0:73/0:74`、`ws.sent 1:72/1:73/1:74/1:49` 均 0；服务端日志无 `CLEAR_REWARD`/结算/翻牌行；未到 `(0,2)` → **未达成**（不判通过） |

### 7.2 t50（`analysis/e2e-final/**`，t49 构建）

- 该证据入口为 `assets/index-CfHpdnGQ.js`（669,085B，t49 11:03:47 构建）；**不是 S_B 最终 dist（`index-aVJnKAtI.js`）**，仅属 t49 阶段证据；其结论（X 普攻未观察到命中，Z 命中 5483/4911、换房、重访 0:29 8B、协议 UI、monitor 160 事件全 0 错误）与 t52 后 t54 的复测结论相衔接（t54 在最终 dist 上确认 X 命中）。不把 t50 当作 S_B 最终字节的 E2E 证据。
- **F-S1/F-S2（阶段 A 记录的 t20 早期 t20 证据缺口）**：`analysis/e2e-run2`（t20）的加载绑定 `index-Bcy-sYuB.js`（早期 temp outDir 构建）与 monitor 只到 09:24 的缺口属实，保留为历史事实、不回改 t20 历史报告；S_B 的最终 dist 证据以 t54 的 `analysis/e2e-final2` 为准（已独立核验入口 hash 与 dist 一致、monitor 全程无错误、重访/协议 UI/换房有证据）。仍无 Boss/翻牌证据（未达成）——如实保留。
- **F-S2 补充**：t20 报告 §3/§5 引用的 09:35:50 revisit true 只存在于实时 `logs/server.log`（不在 `analysis/e2e-run2/raw/server-log-full.txt`，该文件止于 09:25:24.952）；历史报告不回改，S_B 只记录该索引差异。

---

## 8. 诚实口径（S_B）

- 真实 A5 资源缺失：`game-files/` 仅 `ch12`；`game-files/client` 不存在；`game-files/client/Script.pvf` 不存在；`web-client/src/ch5` 不存在（`wiring-audit` pending CH5）。t23 failed；t24/t25/t29/t30/t31/t32 未执行/未通过；本轮只保留版本 profile/transport 拒绝路径（A5 draft `engine=null` → pvf-only 遮罩，不继承 A12 常量）。**未把 A12/pvf-only 当 ch5 通过**。
- `room02-status` 在 S_B = **passed（7/7）**；`d1-status` passed；`combat-experience-status` = **partial 7/10**（CE-01/02/05/06/08/09/10 passed；CE-03/04 partial；CE-07 blocked；R2-A10 blocked）；`acceptance-report.json` 15/15 suites 281/281（12:37:38，t43 重跑，与我重跑一致）；`docs/test/acceptance-matrix.md` 13:10:52（93,809 B，含 §5.4 t54）与最终字节口径一致。
- Boss 房→0:35→0:72/0:73→0:74→0:34/1:49：**未达成**（t54 无证据；t50/t20 同），不判通过。
- 连段伤害递增、浏览器侧受击硬直/击退/damage1 连续帧、协议 UI 面板发帧按钮：**未观测/未确认**，不判通过。

---

## 9. 结构化记录：非阻断观察（low）与遗留（partial / blocked）

> 无 blocker / high / medium 缺陷。以下均在最终字节上有源码行号或工具输出为证；不阻断 A12 交付，如实登记。

| ID | 等级 | 事项 | 证据/复现 |
|---|---|---|---|
| OBS-01 | low | `dungeonEngine.ts:2281` 注释称 `.skl` 未就绪回退 `1.65 + 0.13×Lv` 为「provisional 告警」，但 else 分支 `:2290-2292` 未见实际 `warnOnce` 输出（仅有 if 分支 `:2289` 的 `skillmul` 告警）。回退数值本身保留（`.skl` 行存在时优先 `resolveSkillMultiplierFromLevelInfo`），t48/t49/t52 未处理 → 如实列为遗留与注释/实现不一致 | grep `1.65 +` / `skillmul`（dungeonEngine.ts:2281-2292）；`battle-feel-probe` 未覆盖该引擎分支（属技能命中遗留 CE-03/04） |
| OBS-02 | low | `dungeonEngine.ts:2412 baseDamage: round(baseSkillDmg * 0.28)` 是 #12 格林机枪固定倍率（同区激光炮 0.44/0.36 等），**非暴击率**；无 `Math.random() < 0.28` 暴击残留（`computeDamage` 在 `:3846-3853`）→ 技能伤害倍率硬编码属 CE-03 遗留，非 F-S5 暴击缺陷 | 源码 :2409/:2412、`:3846-3853`、grep `0.28` |
| OBS-03 | low | t53 O1：`meleeAttackYHalfDepth` 给 39 → 近战有效命中带 `|dy| ≤ 43`（旧版 ≤57，窄 14px）；`|dy|=44/45` 仍落空。t54 实测仅覆盖 `|dy|≈0–10` 命中，**未实测 44–45**；我的独立重叠计算：0/20/30/40/42/43 命中、44/50 不命中（B23）→ 窄带为已知 provisional 取旧版 42 的取舍，非新回归；边界 44–45 待更强实测覆盖 | `battle-feel-probe.log` B21–B23；`docs/review/battle-feel/round-2.md` §5-O1；`analysis/e2e-final2/README.md` §4.1 |
| OBS-04 | low | t53 O2：`damageBreakablesInBox` 仍用未扩展的 `atkBox.y..atkBox.y+atkBox.h`（±16/±13），与怪物 Y 容差不同源 | round-2.md §5-O2；`dungeonEngine.ts` `damageBreakablesInBox` 调用点 |
| OBS-05 | low | t53 O3：`dungeonEngine.ts:4493` 硬读 `PROVISIONAL_FALLBACKS['ext:monster.attack.verticalTolerancePx'].value ?? 28`，`data-pvf/profiles.ts` 的 `monster` 段无 `attack.verticalTolerancePx` 字段；当前同表同值（28）无分叉，未来若 profile 支持该字段需同步 | grep `verticalTolerancePx` |
| OBS-06 | low | t53 O4：某技能 `.skl` 永久缺失/失败时，每次施放冻结最多 60 tick（≈1s）才按无读条继续（`:2941-2949`，`timingWaitTicks` 每次新 action 重新计数）；概率低 | 源码 `:2941-2949`；round-2.md §5-O4 |
| OBS-07 | low | t53 O5：`T52-X-HIT` 仅断言 `firstHitTick >= 0` 与 `totalHitsDealt >= 1`，未断言 `comboCount` 具体值/首次命中 tick 精确值（`battle-behavior.test.ts:352-367`）；测试强度建议 | grep `comboCount`（该用例无断言） |
| OBS-08 | low | t53 O6：`battle-behavior.test.ts:121-122` `gunnerChr = parseMobScript(FIX('goblin.mob.txt'), …)` 占位变量（`void` 掉，未用；命名与内容不符） | 源码行号 |
| OBS-09 | low | 浏览器侧受击反馈仅「部分」：`-17` 数字出现、HP 球像素前后同为 2224（`-17` 相对 hpMax 占比极小可解释像素差 <1px，非显示缺陷）、`0:32` 为 0、未捕获 `damage1`/硬直/击退连续帧；引擎侧已由源码+`T52-MOB-HIT`+独立探针 D1–D4 证明。建议更高帧率/连续攻击复测 | `analysis/e2e-final2/README.md` §4.4、`hp-orb-red.py`；`main.ts:2026/3376-3420/4204`；`battle-feel-probe` D1–D3 |
| OBS-10 | low | 浏览器 X 三连未观察到伤害递增（首击 976/1444，二击 959，三击只有弧光/`1:42` 2→3 未见数字）；t54 如实标「部分」，不判通过伤害递增 | `analysis/e2e-final2/README.md` §4.2 |
| LEG-01 | — | 遗留（如实 partial/blocked，`wiring-audit` pendingStillOpen=10/10、CE 7/10）：技能动作 `.ani` 总时长未逐个接（14 处 `maxHoldMs` 字面量基值，按攻速缩放但非 `.ani`）；15 处 `applyHitboxDamage` 技能矩形（CE-03）；`.ai` 状态机/thinkTerm/destination 未消费（CE-07 blocked；`dungeonEngine` 中 `thinkTermMs/destinationChangeTermMs` 仅作为 caps 传参，`decision.thinkTermMs` 未被行为消费；`pvfCatalog` 仅解析 `aiPattern`）；windup/total base 仍回退 220/520（CE-04）；玩家受击动作固定 `damage1`；枪手 jumpattack 旧子弹参数；`AI-08` 未接 `resolveMonsterHitstunMs`；`DMG-06` computeDamage 未传注入 RNG（不可复现）；`SKILL-04` onSkillCooldown 私有事件未接 UI；`RESULT-01` 0:34 `onPlayResult` 未消费（仅 0:35）；`RESULT-05` 1:43/1:44/1:45 回包解析未见；`MOVE-08` 0:22 无 speed；`BOOMERANG` floatRandom 未消费（t4 未校准）；`CH5` 未交付。 | `evidence/SB/wiring-audit.json/.log`；`combat-experience-status.json`；`docs/test/acceptance-matrix.md` §5 |
| LEG-02 | — | Boss 房 `(0,2)` → 0:35 CLEAR_REWARD → 0:72/0:73 4 卡 → 0:74 → 0:34 / 1:49：**未达成**（t54 无帧/无日志/无截图；t50、t20 同） | `e2e-final2-audit.json` `bossEvidence` 全 0；§7 |
| LEG-03 | — | 真实 A5 资源缺失：`game-files/client` 不存在、`game-files/client/Script.pvf` 不存在、`web-client/src/ch5` 不存在；t23 failed；t24/t25/t29/t30/t31/t32 未执行/未通过；**不得以 A12/pvf-only 结果当 ch5 通过** | 文件系统核对；`docs/integration/final-report.md` §10；`wiring-audit` CH5 |
| LEG-04 | low | R2-A10：golden 浮空怪场景（`.mob width>44` / `floatingHeight` / `.ani 0x0E`）仍缺 → BOX-03 partial、R2-A10 blocked（t46 登记、t43 矩阵保留） | `combat-experience-status.json` `r2a10`；matrix §5.2 |
| LEG-05 | low | t43 矩阵/artifacts 刷新时点：`docs/test/acceptance-matrix.md` 现为 13:10:52（93,809 B，已含 §5.4 t54 与 §5.2 R2-A10），比 captain 给的 12:38:31（89,978 B）新；`scripts/acceptance/artifacts/acceptance-report.json` 仍 12:37:38（15/15、281/281）；其余 7 个 artifacts 为 13:10:03–13:10:52。我 13:09:26 的 run-acceptance 备份恢复未覆盖其后的 t43 刷新 | `evidence/SB/acceptance-artifacts-before.txt`、mtime 表；本文 §0 |

> 任务写范围核对：本任务新增/修改仅 `docs/verify/integration-final/**`（报告、`evidence/SB/**`、脚本产物 JSON/日志）与 `web-client/scripts/verify-integration/{ts-resolve-hook.mjs,d1-revisit-probe.ts,battle-feel-probe.ts,battle-engine-probe.ts,e2e-final2-audit.mjs}`；`docs/verify/integration-final/stage-a-report.md` 为阶段 A 报告备份。**未改产品源码/测试/dist/`src/main/java`/`game-files`**。

---

## 10. 独立复核脚本（`web-client/scripts/verify-integration/`）

| 脚本 | 用途 / S_B 结果 |
|---|---|
| `ts-resolve-hook.mjs` | 自建 Node TS 解析 hook（verifier 独立于产品测试） |
| `d1-revisit-probe.ts` | D1 0:29 8 字节重放、首访/截断/跨房间快照恢复/快照缺失兜底 → **29/29**（阶段 A 亦 29/29） |
| `battle-feel-probe.ts` | 玩家攻速/施放/动作时长/连段窗口、怪物 attackSpeedScale/reach/单侧盒/容差半深、`[fixed]` 解析、受击反馈、hurtbox → **50/50** |
| `battle-engine-probe.ts` | 引擎行为：出生点越界 `.map` 坐标不 clamp + 告警、`[fixed]` 传播到 LiveMonster、1:40/地图加载计数 → **5/5** |
| `e2e-final2-audit.mjs` | t54 证据独立审计：入口 hash、monitor 计数、WS 原始 payload 切帧/去模糊、0:29 三帧、1:48/1:40/1:42、Boss 证据缺失、截图/帧目录、dist hash → **37/37** |
| （阶段 A 保留）`e2e-evidence-audit.mjs`、`ws-wire-decode.mjs` | t20 `analysis/e2e-run2` 独立审计与 ws-full 解码（阶段 A 证据，见 `stage-a-report.md`） |

---

## 11. 证据索引

- 快照：`evidence/SB/snapshot-SB.txt`（13:07:45，HEAD 与关键文件 SHA-256/mtime）；阶段 A 快照 `evidence/snapshot-t0.txt`、`evidence/snapshot-t0-hashes.txt`。
- 命令输出与退出码：`evidence/SB/{tsc,build,test-wasm,battle,data-pvf,protocol,protocol-ui,integration,acceptance,physics,baseline-fixtures,run-acceptance,baseline,wiring-audit,d1-status,room02-status,combat-experience-status}.log` 与 `*-exit.txt`。
- 独立构建：`evidence/SB/build-out/**`；wasm 哈希 `evidence/SB/wasm-sha256.txt`。
- 独立探针：`evidence/SB/{d1-revisit-probe,battle-feel-probe,battle-engine-probe,e2e-final2-audit}.{json,log}`。
- 结构化运行器报告：`evidence/SB/{run-acceptance,baseline,wiring-audit,d1-status,room02-status,combat-experience-status}.json`。
- 阶段 A 证据（历史）：`evidence/` 根下的 t20 快照/命令/探针/E2E 审计（`e2e-evidence-audit.json`、`ws-wire-decode.json`）与 `stage-a-report.md`。
- t54 证据：`analysis/e2e-final2/{README.md,raw/**,tools/**}`；t50 证据：`analysis/e2e-final/**`（t49 构建，历史）。
- t43 验收口径：`docs/test/acceptance-matrix.md`（13:10:52，93,809 B）；`web-client/scripts/acceptance/artifacts/*`（13:10 刷新）；`docs/review/battle-feel/round-2.md`（t53）；`docs/verify/line-a/t52-battle-feel-fix.md`（t52）；`docs/impl/battle-feel.md`（bf1d1ff7…）、`docs/impl/line-a-physics.md`（56aca2e2…）。

---

**最终结论（S_B，verdict=pass，A12 范围）**：最终字节 S_B 全量验收（tsc / 临时 outDir build 52 modules `index-aVJnKAtI.js` / test:wasm 5 文件 1140 帧 / tests 全套 / run-acceptance 15-15 281-281 / baseline 5-0-2）全部通过；D1 独立探针 29/29；dist 与独立构建去 CR 归一后逐字节一致、public↔dist wasm 同哈希；5 项用户反馈战斗问题（玩家攻速与动作时长、怪物 attackSpeedScale/reach 单侧朝向、`[fixed]`、出生点不 clamp、受击硬直/击退/damage1）在最终字节有真实消费点、独立数值/行为探针与运行测试证据（t52 BF-R1-01..08 全部复验关闭）；t54 最终 dist 证据独立审计 37/37（入口 hash 与 dist 一致、monitor 166 事件全零错误、重访 8 字节不卡死、X 命中/Z 对照/协议 UI）；未达成（Boss/翻牌结算链、连段递增、浏览器侧受击连续帧、协议 UI 发帧）与遗留/partial（CE-03/04/07、技能 `.ani` 时长、技能矩形、`.ai` 状态机、玩家受击动作固定 damage1、R2-A10、ch5 阻塞）均如实记录，不判通过。
