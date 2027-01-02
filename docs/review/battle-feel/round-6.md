# 战斗体验修复独立复审 · 第 6 轮（t73：怪物移动速度回退旧 Web 包络 + 步进限幅 + 出生越界防瞬移）

- 任务：`t77`（review，attempt `247ec4e3-d294-4886-81ff-596e0e20195f`，attempt 1）。
- 被审任务：`t73`（web-engineer-2，completed，attempt `9ff71de6…`；用户 2027-01-01 19:32 实机反馈「怪物移动速度/行为很奇怪」）。
- 审查者：`reviewer`；时间 2027-01-01 20:01–20:18（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`。
- 依据：`docs/review/battle-feel/round-5.md`（t70，pass）；`docs/verify/line-b/t73-move-speed-rollback.md`（t73，14,823 B）；`docs/impl/line-b-data-ai.md` §15、`docs/impl/line-a-physics.md` §19；`docs/design/unverified-semantics-policy.md`（t67 更新版）；`docs/review/checklists/unverified-semantics.md`（t67 更新版）；`docs/audit/pvf-semantics-evidence.json`（140 条）；t3 §5.2/U4（`.mob [move speed]` 换算未定位）；t56 `mob.move_speed`=unverified；t65 B-01/B-09；t66 A-14。
- 写范围：**只写本文件**（`docs/review/battle-feel/round-6.md`）与 `%TEMP%` 探针/临时产物（`t77-probe.mjs`、`t77-probe-engine.mjs`（首版 `STEP` 公式取错为 `perTick×DT`、`界内 x=34.5` 因进入 stay 未触发 clamp；已重写修正并补测 x=35+玩家 −100 的越墙钳制；python 写回导致的编码损坏已用 UTF-8 重写，非产品问题）、`t77-build-9904f060/`、`t77-acceptance.json`、`t77-gate.json`、`t77-gate-strict.json`、`t77-demo-t49.json`、`t77-demo-seed.json`）。未改产品源码/测试/dist/scripts。
- **自动产物说明**：我复跑 `run-acceptance`（含 `combat-experience-status`、`wiring-audit`、`check-map`、`unverified-semantics-gate` 等）时，脚本按设计重写 `web-client/scripts/acceptance/artifacts/*.json`（约 20:08–20:11；CE `checkedAt` 12:08:58Z=20:08:58+08、gate-status 20:09:21）；我复跑门禁自检时重写 `web-client/scripts/audit/reports/{demo-t49,unverified-semantics-report}.json`（约 20:07–20:10）。`scripts/acceptance/artifacts/*` 20:00 的一批由 captain 重建 dist 后运行 run-acceptance 产生。另 test-engineer 并行刷新：`tests/acceptance/data-acceptance.test.ts` 20:04:05（同步 t73 期望）、`combat-experience-status.mjs` 20:07:59（新增 CE-16）、`docs/test/acceptance-matrix.md` 20:11:13（11/16、含 CE-16）——非 t73 改动。

## 0. 结论（verdict）

**`pass`**。

- t73 三处根因修复经读码 + 独立纯函数探针（`t77-probe.mjs`）+ 真实引擎探针（`t77-probe-engine.mjs`，`PvfDungeonEngine.stepDungeon`）+ 全部测试/门禁独立复跑成立，**无 blocker/high/medium**。
- 核心结论（必须原样保留，不得放大）：**t73 是把未实证的 `.mob [move speed]` px/s 直消费回滚为「旧 Web 显式 provisional 包络」`clamp(moveSpeed/260, 0.85, 2.1) px/tick × tickHz`（A12 tickHz=60），并修 `moveSpeed<=0 → 0`、步进不越过、出生越界不拉回；这是「回退旧行为 + 待 PC 实证校准（t74 进行中）」，不是「速度已证正确」**。t56 `mob.move_speed` 仍 `unverified`；CE-16 保持 `partial`（residual 写明「不得写速度已证正确」）；`docs/impl` §15/§19 与 t73 报告 §5 也如实写「非 PC 事实/待 t74」。本复审不判速度语义「正确」，只判「回退 + 告警 + 登记 + 测试」的修复行为成立。
- 6 条 low（R6-01..06）：R6-01 **5 个新回退键未入证据表（infos 23，+5 INFO）→ 必须补登记，不豁免**（由 captain 安排 reverse-ai 补 `docs/audit/pvf-semantics-evidence.json` 或 t76 规则；非阻断、info 级、回退表 source/note 已登记）；R6-02 X 轴单步上限测试断言被放宽 16.67 倍（low 测试精度）；R6-03 文件头旧注释/死诊断函数与实现相反；R6-04 `tickHz` 与主循环/PhysicsProfile.tickHz 的耦合观察（A12 均 60，当前无影响）；R6-05 界外怪「朝外不动」的设计边界记录；R6-06 测试 helper 硬编码回退常数（提示）。
- 独立重跑：`tsc` 0；临时 outDir build 0 且与 tracked `dist/` **6/6 IDENTICAL**（`assets/index-BotwGUSO.js` 726,996 / sha `a5322bdc…`）；`test:wasm` 5/1140/0；data-pvf **131/131**；battle **56/56**；physics **43/43**；baseline **14/14**；integration 11/11；protocol 61/61；protocol-ui 32/32；acceptance **41/41**（test-engineer 已同步）；`run-acceptance` **16/16、333/333、failed=0**；wiring 53/53；check-map 112/112；`verify-config-fallbacks` 39/39；门禁 exit 0 / blockers 0 / warnings 0 / infos 23 / ignoredHits 341；`--strict` 0；`--demo t49` exit 2 R1+R2（99.98、t55 PASS）、种子表不退化；自检 11/11。

## 1. 快照与写范围

### 1.1 最终字节（20:01 首核、20:17 复核一致；与 captain 19:59 清单一致）

| 文件 | sha256（前 16） | 大小 (B) | mtime |
|---|---|---|---|
| `web-client/src/data-pvf/monsterAi.ts`（t73） | `558ecb307b1f053a` | 51,677 | 19:49:17 |
| `web-client/src/data-pvf/combat.ts`（t73 5 键） | `01915afadd2624a4` | 53,628 | 19:44:18 |
| `web-client/src/dungeonEngine.ts`（t73 仅 import+接线） | `868eee51859bc2e7` | 280,222 | 19:49:31 |
| `web-client/tests/data-pvf/t73MoveSpeed.test.ts`（新） | `efffcc4725143e35` | 19,402 | 19:51:11 |
| `web-client/tests/battle/t55-monster.test.ts` | `4249d0a5684ed382` | 26,518 | 19:52:57 |
| `web-client/tests/battle/t66-p1-engine.test.ts` | `fb207ab0ef91e4ae` | 28,279 | 19:46:22 |
| `web-client/tests/data-pvf/t65P1DataSemantics.test.ts` | `8079d65a61b71504` | 29,157 | 19:46:04 |
| `web-client/tests/data-pvf/combatMonster.test.ts` | `8050a7c6ff54c143` | 42,006 | 19:45:45 |
| `web-client/scripts/line-b/verify-config-fallbacks.mjs` | `2d225d6ac7fd0dae` | 27,789 | 19:55:57 |
| `web-client/scripts/audit/scan-unverified-semantics.mjs`（t67，未变） | `4ba5544dd2221ac8` | 44,587 | 17:19:22 |
| `web-client/dist/index.html` | `f28cb11d1713dfe5` | 5,057 | 19:59:32 |
| `web-client/dist/assets/index-BotwGUSO.js` | `a5322bdc8f63b1ed`（重建与 dist 一致） | 726,996 | 19:59:32 |
| `web-client/public/wasm/core.wasm` | `59b75e7271e1ef37` | 5,133,579 | 07:52:14（未变） |
| `docs/audit/pvf-semantics-evidence.json`（t69，**t73 未改**） | `28cbf0e3bd005ebb` | 248,760 | 16:38:58 |
| `web-client/src/main.ts`（t68，未变） | `a33a9d97da8b2369` | 246,135 | 16:27:09 |
| `web-client/src/data/consumableEffect.ts`（t68，未变） | `a30f27b058418dc9` | 17,493 | 16:28:00 |
| `web-client/src/data/battleTiming.ts`（t65，未变） | `ed76aff4db326b99` | 32,573 | 16:53:28 |
| `web-client/src/data/physicsProfile.ts`（t65，未变） | `486889e03941901a` | 64,629 | 16:41:12 |
| `web-client/src/pvfCatalog.ts`（t65，未变） | `5b5852ff1c505cdf` | 125,791 | 16:46:17 |
| `web-client/src/pvfFormat.ts` / `pvfWorker.ts` / `a12Client.ts` / `input.ts` | 未变（02:36:55 / 05:03:33 / 08:10:03 / 03:36:17） | — | — |
| `docs/verify/line-b/t73-move-speed-rollback.md` | `c2d30efbce157cfa` | 14,823 | 19:57:11 |

`dist/index.html` 引用 `./assets/index-BotwGUSO.js`（captain 19:59:32 统一重建；t70 的 `index-BNxuSLRY.js` 17:31 过期，不用于本轮）。

### 1.2 19:00 后改动时间线（归属核对）

- **t73（19:43–19:58）**：`docs/verify/line-b/t73-gate-before.json` 19:43:16；`combat.ts` 19:44:18；`tests/data-pvf/combatMonster.test.ts` 19:45:45；`tests/data-pvf/t65P1DataSemantics.test.ts` 19:46:04；`tests/battle/t66-p1-engine.test.ts` 19:46:22；`monsterAi.ts` 19:49:17；`dungeonEngine.ts` 19:49:31；`tests/data-pvf/t73MoveSpeed.test.ts` 19:51:11；`tests/battle/t55-monster.test.ts` 19:52:57；`docs/verify/line-b/t73-run-acceptance.json/.log` 19:54:27；`scripts/line-b/verify-config-fallbacks.mjs` 19:55:57；`t73-move-speed-rollback.md` 19:57:11；`docs/impl/line-b-data-ai.md` §15、`line-a-physics.md` §19 19:57:56；`t73-verify-config-fallbacks.json` 19:58:14；`t73-gate-after.json` 19:58:18。
- **captain（19:59:32）**：`web-client/dist/**` 重建（`index-BotwGUSO.js` 726,996）。
- **test-engineer/t43 并行（非 t73）**：19:59:46–20:00:18 `scripts/acceptance/artifacts/*`（captain 的 run-acceptance）；`tests/acceptance/data-acceptance.test.ts` **20:04:05**（同步 t73 期望）；`scripts/acceptance/combat-experience-status.mjs` **20:07:59**（新增 CE-16）；`docs/test/acceptance-matrix.md` **20:11:13**（11/16、CE-16/CE-07 blocked/CE-15 partial）。20:00 前 `scripts/acceptance/*.mjs` 未在 t73 时段改动。
- **only t73 changed**：`src/data-pvf/monsterAi.ts`、`src/data-pvf/combat.ts`、`src/dungeonEngine.ts`（仅 import + L4953）、上述 5 个测试文件、`scripts/line-b/verify-config-fallbacks.mjs`、`docs/verify/line-b/t73-*.{md,json,log}`、`docs/impl/{line-b-data-ai.md,line-a-physics.md}`。

### 1.3 写范围结论

- t73 严格在其范围（数据层 `monsterAi.ts`/`combat.ts`；引擎最小接线 `dungeonEngine.ts`；tests/data-pvf、tests/battle、`scripts/line-b/verify-config-fallbacks.mjs`；docs/impl、docs/verify/line-b）——与自述一致。
- **outOfScope 未被 t73 触碰（已核 mtime/哈希）**：`tests/acceptance`（20:04:05 为 test-engineer 同步，非 t73）、`scripts/acceptance`（t73 时段未改；20:07:59 为 test-engineer）、`docs/test/acceptance-matrix.md`（20:11:13 为 test-engineer）、`src/main/java`、`game-files/ch12`、`src/main.ts`（16:27:09 未变）、`consumableEffect.ts`/`battleTiming.ts`/`physicsProfile.ts`/`pvfCatalog.ts`/`pvfFormat.ts`/`pvfWorker.ts`/`a12Client.ts`/`input.ts`（均早于 19:00 未变）、`tracked dist`（由 captain 19:59:32 统一重建）、Go/wasm 未改、`core.wasm` 未变。
- `dungeonEngine.ts` 仅 +232 B（279,990→280,222）：探针证实旧内联 `m.x = wr ? Math.max(wr.x + 18, …) : nx` 出现 **0 次**，`m.x = wr ? Math.max(wr.x + 18` 形态消失；`clampMonsterMoveToWalkRect({ x: m.x, y: m.y }, { dx, dy }, wr, 18, 8)` 在 L4953 存在；A-14/B-01 语义未动（见 §2.4）。t73 未清理的 `advanceMonsterIntentTimers`/`monsterChaseStep` import（dungeonEngine.ts:40/47）是 round-5 R5-01 的遗留，**t73 未引入、未回归**（`rg` 仅 import 行、无调用）。t73 未改 `main.ts`（其 `dungeonEngine` 构造/主循环不受影响）。

## 2. 根因与语义复核（读码 + 独立探针 + 真实引擎探针）

### 2.0 根因确认

t73 自述根因经独立读码/探针/数值复算成立：
1. t48 起 `.mob [move speed]` 按 `moveSpeed × profile.monster.moveSpeed.toPxPerSec`（A12 `unverified/null` → 回退表 `1.0`）直消费 px/s → goblin 300 px/s、foreman 800、最高 2000；t56 `mob.move_speed`=unverified；t65 只在 B-01 加告警未回退（round-5 已记录）。**t73 前的实际值 300 px/s 是旧 Web 包络 `clamp(300/260,0.85,2.1)px/tick×60Hz=69.23 px/s` 的 4.33 倍。**
2. `decideMonsterAction` move 分支旧 `dx = sign×stepPx`、`dy = sign×stepPx×yScale`，无止动截断 → stepPx > 剩余距离时越过玩家到另一侧、facing 每 tick 翻转（用户「行为很奇怪」）。
3. `dungeonEngine` 移动段旧无条件 `clamp` 到 `walkRects[0]`：出生点在 `.map` 原坐标（t49 C-03 不 clamp）且越界时，首步被拉回边界 → 瞬移。

### 2.1 速度回退（`monsterAi.ts:187-252`、`combat.ts:49,176-180`）— 通过（回退旧行为 + 待校准）

- 读码：`speedRaw` 缺失 → `resolveCoef('ext:monster.moveSpeed.missingDefault')`=300 + 告警；`tickHz = profile.engine.tickHz` 有限且 >0 否 → 60；`toPxUsable` 仅 `toPxCoef.status ∈ {verified, provisional}` 且 `value` 有限数；`speedRaw <= 0` → 0 + `zeroNoMove`；`toPxUsable` → `speedRaw × mul`（provisional 告警 + `fallbackUsed.push('monster.moveSpeed.toPxPerSec')`；verified 不告警）；默认 → `perTickPx = clamp(speedRaw/260, 0.85, 2.1)`（三值经 `resolveCoef` + warnings + fallbackUsed）、`moveSpeedPxPerSec = perTickPx × tickHz`、`moveSpeedMode='legacy-envelope-fallback'`、告警含「t73 / 未实证 / clamp(moveSpeed/260, 0.85, 2.1) / 登记」+ `legacyEnvelope`。`moveSpeedSource` 仍 `'mob'`（raw 来源），由 `moveSpeedMode` 区分路径。
- **独立探针**（`%TEMP%\t77-probe.mjs`）：

| 输入（goblin, A12 profile） | moveSpeedPxPerSec | mode | perTick | fallbackUsed（速度相关） |
|---|---|---|---|---|
| 300 | **69.23076923076923**（= (300/260)×60，差 0） | legacy-envelope-fallback | 1.1538461538461537 | legacyPerTickDivisor/Min/Max/legacyEnvelope |
| 800 / 2000 / 600 / 546 | **126**（封顶 2.1×60） | legacy | 2.1 | 同上 |
| 1 / 52（下限） | **51**（0.85×60） | legacy | 0.85 | 同上 |
| 0 / −50 | **0** | non-positive-zero | 0 | zeroNoMove（无 legacy 键） |
| 缺 `moveSpeed` | **69.23076923076923**（missingDefault 300 再经包络） | legacy | 1.153846 | missingDefault + legacy 4 键；warnings 含「回退 300」 |
| tickHz=30（profile.engine.tickHz） | **34.61538461538461**（= (300/260)×30） | legacy | — | 4 键 |
| engine 缺失（A12 实际有 tickHz=60） | 69.230769 | legacy | — | — |

- **profile 覆盖路径**（独立探针）：
  - `toPxPerSec verified value=2` → **600** `profile-toPxPerSec`，`fallbackUsed` 不含 legacy 键，无 legacy 告警、无 provisional 告警；
  - `toPxPerSec provisional value=0.5` → **150** `profile-toPxPerSec`，`fallbackUsed` 含 `monster.moveSpeed.toPxPerSec`，告警含「provisional」，无 legacy 告警；
  - `toPxPerSec unverified value=0.5`（即使带 value）→ **69.23076923076923** `legacy-envelope-fallback`（不采用）；含 legacy 告警、无 toPxPerSec 告警；
  - `moveSpeed<=0` 且 `toPxPerSec verified 2` → **0** `non-positive-zero`（覆盖不抬起 0）；`moveSpeed=-10` 同理 0。
- 回退表核对：`ext:monster.moveSpeed.legacyPerTickDivisor=260`、`legacyPerTickMin=0.85`、`legacyPerTickMax=2.1`、`legacyEnvelope`（0，note 含「PC 真实速度换算待 reverse-ai 专项校准」）、`zeroNoMove`（0）；`monster.moveSpeed.toPxPerSec` 保留 `value=1.0`，note 改为「仅 verified/provisional 覆盖缺省；默认不再按 px/s 直消费」。`toPxPerSec` 生产代码不再调用 `resolveCoef`（探针 `fallbackUsed` 不含它；`rg` 仅 `toPxCoef` 显式读取）——**旧「`toPxPerSec=1.0` 回退 + 仅告警」的错误形态已被覆盖**：默认走 legacy 包络，`1.0` 不再作为行为默认值。
- **`perTickPx × tickHz` 与 60Hz 主循环一致性**：A12 `A12_BASELINE_PROFILE.engine.tickHz=60`（探针打印 `P.engine.tickHz=60`）；`main.ts:1889 STEP_MS = 1000/60` 固定 60Hz；decide 的 `stepPx = moveSpeedPxPerSec × dtMs/1000`。tickHz=60 → `stepPx = perTickPx × 1`，实测 goblin 300 **dx=1.1538461538461537**（= perTick）、800 **dx=2.1**（= 2.1），与旧包络逐 tick 位移完全一致，**无二次缩放**。tickHz=30 的 profile 下 `moveSpeedPxPerSec=34.615` px/s（时间量纲自洽：60Hz 主循环每 tick 走 34.615×(1/60)=0.5769px、每秒 34.615px），但与「旧 60Hz tick 语义」不同（见 R6-04 观察）。

### 2.2 步进限幅（`monsterAi.ts:447-461`、`:650-651`）— 通过

- 读码：`clampMonsterChaseStep(toTarget, stepPx, stopPx)`：`|t| <= stop || s <= 0 → 0`，否则 `sign × min(s, max(0, |t| − stop))`；`decide` move 分支 `dx = clampMonsterChaseStep(dxToTarget, stepPx, moveStopDxPx)`、`dy = clampMonsterChaseStep(dyToTarget, stepPx × yScale, moveStopDyPx)`；`moveStopDxPx/DyPx/yScale` 仍经 `resolveCoef`（profile 可覆盖，12/6/0.65 缺省）→ 原停步语义保持。
- **独立探针**（`clampMonsterChaseStep` 边界 18 组）：13→1、33→21、62→33.3（step 33.3）；62→50、13→1（step 100）；100→6.9、12→0、5→0、step 0→0；−13→−1、−33→−21、−12→0；Y：13/step 21.645/stop 6→7、6→0；12.1→0.1、12.5→0.5、13→1（step 1.153846——「略大于 12」一步收敛到 12 后停）；NaN→0。
- **逐 tick 模拟**（目标 y=1e6 保持 chase，只观察 X；以正确步长 `perTick = clamp(speed/260,0.85,2.1)` 计算）：

| speed | start | finalX | ticks | maxStep（独立） | 预期 stepPx | bad（越 12/超步长/反向） | flip（dx>0） |
|---|---|---|---|---|---|---|---|
| 300 | 13 | **12** | 2 | 1.0000 | 1.1538 | 0 | 0 |
| 300 | 33 | **12** | 20 | 1.1538 | 1.1538 | 0 | 0 |
| 300 | 62 | **12** | 45 | 1.1538 | 1.1538 | 0 | 0 |
| 800 | 13 | **12** | 2 | 1.0000 | 2.1000 | 0 | 0 |
| 800 | 33 | **12** | 11 | 2.1000 | 2.1000 | 0 | 0 |
| 800 | 62 | **12** | 25 | 2.1000 | 2.1000 | 0 | 0 |
| 2000 | 13 | **12** | 2 | 1.0000 | 2.1000 | 0 | 0 |
| 2000 | 33 | **12** | 11 | 2.1000 | 2.1000 | 0 | 0 |
| 2000 | 62 | **12** | 25 | 2.1000 | 2.1000 | 0 | 0 |

- **Y 轴模拟**（speed 300/800/2000 × start 13/33/62，9 组）：**finalY=6、bad=0、flip=0**；首步/末步按 `stepPx×0.65` 截断到 `|dy|−6`。
- 大步长：dt=100、goblin 从 x=13（target 0、y 远）→ `dx=−1`（min(6.923, 1)）；x=12 → `dx=0`（action='move' 但 dx=0 → 引擎转 stay）。dt=20000 → 截到 `−(|dx|−12)`（tests/acceptance AI-06 断言 −188 → 停在 512，距玩家 12px）。
- **兼容性**：停步阈值仍 12/6（t65 B-01 的 `moveStopDxPx/moveStopDyPx` 经 resolveCoef）；`|dx|` 一旦 ≤12 即 0，不再有停在阈值外到不了的情形（12.1→12，0.1px 一步）。不翻转（facingLeft 由 `dxToTarget<0` 决定；限幅不改符号）。

### 2.3 出生越界防瞬移（`monsterAi.ts:411-444` + `dungeonEngine.ts:26,4953`）— 通过

- 读码：`clampMonsterMoveToWalkRect(cur, delta, rect, halfW=18, halfH=8)`：无 rect → 原样；轴独立：`c ∈ [mn,mx]` → 正常 `clamp(c+d, mn, mx)`；`c < mn`（界外低侧）→ `d <= 0` 保持 `c`（`clamped=d!==0`），`d > 0` → `min(c+d, mx)`（不拉回、不越过另一侧）；`c > mx`（界外高侧）→ `d >= 0` 保持 `c`，`d < 0` → `max(c+d, mn)`。`dungeonEngine.ts:4953`：`const mv = clampMonsterMoveToWalkRect({ x: m.x, y: m.y }, { dx, dy }, wr, 18, 8); m.x = mv.x; m.y = mv.y;`（在 `dx===0&&dy===0 → stay` 的 else 分支内；旧内联 clamp 0 次出现）。
- **纯函数探针**：界内 x100 dx−100→34；x850 dx100→862；y200 dy−100→164、dy200→332；轴独立 x100,y200 dx−100,dy10→(34,210)；**界外低侧 x10**：dx1.15→11.15（旧 clamp 会到 34）、dx30→40（可一次进入界内）、dx−5→10（不动）、dx5000→862（不越过另一侧）；**界外高侧 x900**：dx−4→896、dx4→900；**Y 界外低侧 y150**：dy2→152、dy−2→150；**Y 高侧 y400**：dy−5→395、dy5→400；无 rect → 原样 (15,7)。**逐步朝内**：从 x=10，每 tick +1.153846 → **第 21 tick 进入界内**、60 tick 后 x=79.23（不会永远卡界外）。
- **真实引擎探针**（`PvfDungeonEngine.stepDungeon`，walkRect x∈[34,862]、y∈[164,332]）：
  - `SPAWN-X-10`：x0=10 → **x=11.153846**（dx=+1.153846 = 期望，**未被拉到 34**），state='move'；继续 25 tick → **x=40.000**（进入界内，正常）。
  - `SPAWN-Y-150`：y0=150，玩家 py=200（朝内）→ **y=150.75**（dy=+0.75 = 1.153846×0.65，**未拉到 164**）。
  - `SPAWN-Y-400`（高侧界外，朝内）→ **y=399.25**（dy=−0.75，未拉到 332）。
  - `IN-RECT x=35 toward wall`（玩家 x=−100 远 → chase 朝左）→ **x=34**（界内正常钳到 xMin）；`toward right` → **x=36.153846**（正常移动，不钳）。
  - **0 速 30 tick**（mobDef.moveSpeed=0）：x=320、y=240、state='stay'（不动）。
  - 攻击判定未受影响：clamp 只在 move 段（`dx/dy ≠ 0`）生效；attack 判定由坐标/reach/dy 容差决定，不依赖 walkRect；界外怪在 reach 内仍可发起攻击（坐标不拉回）。
- 与 t49 C-03 兼容：`.map` 原坐标不 clamp / 出生越界告警（`t49mobout`）仍在（T73-SPAWN-OUTSIDE 源码锚点断言 `超出可走矩形` 与 `保留 .map 原坐标不 clamp` 保留；`rg` 证实）。

### 2.4 A-14 / B-01 语义未回归 — 通过

- `dungeonEngine.ts`：`advanceMonsterIntentTimers(` 调用 **无**、`monsterChaseStep(` 调用 **无**（`rg` 仅 import 行——R5-01 旧遗留）；`t55:think-intent` 说明仍在。
- B-01 意图块（`decision.action === 'move'` 段起）：`const dx = decision.dx`、`const dy = decision.dy` 存在；该段前后 60 行内无 `PROVISIONAL_FALLBACKS[` 直读。
- **真实引擎探针**：profile `yScale verified 0.3` → 引擎位移 `{dx:1.153846, dy:0.346154}`，与 `1.153846×0.3` 一致；默认 yScale 0.65 → `dy=0.75`（= 1.153846×0.65）→ **意图块与 decide 同源，t73 改速度后仍同源**（t70 验证的 B-01 未被回退）。
- A-14：右侧 5 tick x=325.77 → 切左后 5 tick x=[324.62,323.46,322.31,321.15,320]（每 tick 立即改向），aiDestX=100、aiThinkMs=0。
- `dungeonEngine.ts` 的 `clampMonsterMoveToWalkRect({ x: m.x, y: m.y }, { dx, dy }, wr, 18, 8)` 存在（探针+源码断言）；旧内联 `m.x = wr ? Math.max(wr.x + 18` 0 次。

## 3. 旧断言更新复核（是否仍真测行为，而非「只改成 actual」）

| 文件/位置 | 更新内容 | 复核结论 |
|---|---|---|
| `tests/data-pvf/t73MoveSpeed.test.ts`（新，9 项） | ①速度回退 69.230769…/126/51/0/缺省 69.23，回退表 5 键 value+source/note 含 t73/旧 Web，mode/perTick/fallbackUsed/告警文案；②moveSpeed<=0（0/−50/−1）→0、mode、perTick、zeroNoMove、告警（含 profile verified 仍 0）；③profile toPxPerSec verified 600/provisional 150（+告警+登记）/unverified 仍 legacy；④`clampMonsterChaseStep` 精确值 13→1、33→21、62→33.3、62(step100)→50、13(step100)→1、100→6.9、12→0、5→0、step0→0、负值对称、Y step×0.65 stop6→7、NaN→0；⑤X 逐 tick：300/800/2000×13/33/62 → 最终 **12**、`|dx|≤stepPx`、facing 全 true、不越过 12、不反向；dt=100 x=13→−1、x=12→0；⑥Y 逐 tick：300/800/2000×13/33/62 → 最终 **6**、不越过 6、不翻转；⑦walkRect 界内：x100→34、x850→862、x34/862 边界、y→164/332、轴独立、无 rect 原样；⑧walkRect 界外：x10 dx1.15→11.15（非 34）、dx30→40、dx−5→10、dx5000→862、x900 dx−4→896/dx4→900、y150 dy2→152/dy−2→150、y400、混合、delta0 保持；⑨源码断言：`clampMonsterChaseStep(dxToTarget, stepPx, moveStopDxPx)`/`(dyToTarget, stepPx * yScale, moveStopDyPx)` 存在、旧 `Math.sign(dxToTarget) * stepPx : 0` 为 false、`clampMonsterMoveToWalkRect(...wr, 18, 8)` 存在、旧 `m.x = wr ? Math.max(wr.x + 18…` 为 false、`advanceMonsterIntentTimers(` 为 false、t73 告警文案保留 | **真实行为断言**（精确值/边界/逐 tick），非恒真；**除 R6-02** 的 X 轴单步上限断言被放宽 ~16.67×（见 §8）。Y 轴 stepY 正确 |
| `tests/battle/t55-monster.test.ts` T55-FIXED-MOVES | `mob.x > x0+20` 且 `|mob.x−(x0+expMove)| < 1.5`，`expMove = clamp(300/260,0.85,2.1)×40 ≈ 46.15`（旧 >50 基于 300 px/s） | 真实（由公式独立导出期望 + 容差 1.5）；仍验证「[fixed] 怪会移动接近」「无旧告警」；独立探针 40 tick 位移 = 46.15 量级 |
| `tests/battle/t55-monster.test.ts` T73-MOVE-SPEED（原 T55-MOVE-SPEED） | 12 tick 位移 `exp = clamp×12 ≈ 13.846`，`x0+5 < x < x0+25` 且 `|mob.x−(x0+exp)| < 1.0`（旧 60） | 真实（公式对照 + 区间）；独立引擎探针 12 tick = 13.846（t77-probe-engine 5 tick dx 1.153846/步） |
| `tests/battle/t55-monster.test.ts` T73-SPAWN-OUTSIDE（新） | 引擎步：`|mob.x−(x0+stepPx)| < 1e-6`（stepPx=clamp×60×DT/1000≈1.153846）且 `mob.x < 34`；Y 界外朝内 `y0 < mob.y < 164`；源码锚点 `超出可走矩形`/`保留 .map 原坐标不 clamp` | 真实（精确步长 + 不拉回 + 源码锚点）；与我的引擎探针一致 |
| `tests/battle/t66-p1-engine.test.ts` T66-B01 | 保留 `moveYScale=0.5`（profile verified）、`dec.dy = stepPx73×0.5`（stepPx73=(300/260)×60×(1000/60)/1000=1.153846）、`dec.dy == moveYScale×stepPx73`、默认 `moveYScale=0.65`；意图块同源断言保留 | 真实（同源等价式 + 精确值）；独立探针 yScale 0.3 → 0.346154 一致 |
| `tests/data-pvf/t65P1DataSemantics.test.ts` B-01 两项 | `mv.dy = stepPx73×0.65`（stepPx73=(300/260)×60×0.1≈6.923）、`mvStop.dy=0`（|dy|=6 不触发）；profile verified 0.5/stop 20/10 → `mv.dy = stepPx73b×0.5`、无 yScale/stop 告警+登记；provisional yScale=1 → 告警+登记；混合 yScale=0.8 → 仅 stop 两键登记 | 真实（精确值 + 告警/登记对照）；stepPx73 公式正确（dt=100ms） |
| `tests/data-pvf/combatMonster.test.ts` | 69.23076923076923（goblin 300）、126（botticelli 900 封顶、2000）、1→51、0/−→0；`moveSpeedMode`、`moveSpeedPerTickPx=300/260`、legacy 4 键 `fallbackUsed`、不含 `monster.moveSpeed.toPxPerSec`；decide 追逐 dx=−6.9230769（stepPx=(300/260)×60×0.1）、dy=stepPx×0.65、speed=69.230769；缺 speed → 300→69.230769（missingDefault+legacy）；profile 覆盖 600 / unverified 不采用 | 真实（固定精确值 + 路径 + 登记对照）；与独立探针一致 |
| `scripts/line-b/verify-config-fallbacks.mjs`（39/39） | `fallback.monster-speed-documented-deviation`：toPxPerSec.value=1.0 且 legacy 260/0.85/2.1；`monster.speed-from-mob-data`：goblin=(300/260)×60、botticelli=126、mode=legacy；`monster.speed-t73-legacy-envelope`：数值+4 键 fallbackUsed+t73 告警；`monster.missing-data-fallback-with-warning`：missingDefault+legacyEnvelope+「回退 300」+69.23；`monster.action-follows-mob-data`：dx=69.2308×0.1 / 126×0.1=12.6；check 总数仍 39 | 真实（数值/告警/登记三元）；独立重跑 **39/39、0 fail**、`fallback.unregistered-used-keys=[]` |

**结论**：旧断言更新是「按 t73 新语义重算期望并保留行为/边界/告警/登记断言」，不是把 expected 改成 actual 的恒真化；**唯一 low 是 t73MoveSpeed X 轴 `stepPx` 单位（R6-02）**，不改变其余断言与独立探针的结论。

## 4. tests/acceptance 同步复核（test-engineer 20:04:05）

- `tests/acceptance/data-acceptance.test.ts`（20:04:05，非 t73）：AI-01/AI-02/PVF-08 标题写「t73：速度=旧 Web 显式包络 … goblin 300→69.230769、botticelli 900→126 封顶；0/负值→0 不动」；断言 `gp.moveSpeedPxPerSec === envelope(300)` 且 `|…−69.23076923076923|<1e-9`、`bp.moveSpeedPxPerSec === envelope(900) === 126`、2000→126、缺省 300→69.23。**符合 t73 语义**。
- AI-06：`stepPx73=(300/260)×60×0.1`，`|move.dx−(−stepPx73)|<1e-9`、`|move.dx+6.923076923076923|<1e-9`、`|move.dy−stepPx73×0.65|<1e-9`、`|move.dy−4.5|<1e-9`、`speedPxPerSec=69.23076923076923`；`dtMs=20000` 从 x=700 追 x=500 → `dx=−(200−12)=−188`（停 512、距玩家 12、不越过）；`moveSpeed=0 → dx/dy=0、speed=0`；attack/cooling 既有断言保留。**符合 t73 语义（步进限幅/0 速/停步阈值）**。
- 我独立重跑 `tests/acceptance` → **41/41**；`run-acceptance` → **16/16 suites、333/333 tests、failed=0、skipped=0**（tsc、acceptance 41、physics 43、data-pvf 131、protocol 61、protocol-ui 32、integration 11、baseline 14、wasm、d1-status、room02-status、combat-experience-status、check-map、wiring-audit、unverified-semantics-gate、vite build 全 PASS）。旧期望（300/900/30/19.5）已无残留（`rg "19.5|-30|speedPxPerSec = 300"` 仅命中注释「不是 300 px/s 直消费」）。→ **建议：接受 test-engineer 的同步改法**。
- CE 现状（artifacts 20:08:58 由我复跑重写；CE 脚本 20:07:59 test-engineer）：`partial` **11/16**（CE-01/02/05/06/08/09/10/11/12/13/14 passed；CE-03/04/07/15/16 partial/blocked；**CE-16 新增（t73）partial**，residual 写「t73 只是回退到旧 Web 显式 provisional 包络… PC 真实速度换算仍待实证… 不得写速度已证正确；本项保持 partial」；**CE-07 blocked**（t70 R5-06 已统一）；CE-11 passed 并含 t73 clamp 信号；R2-A10 blocked）；`docs/test/acceptance-matrix.md` 20:11:13 已刷新为 11/16、含 CE-16、CE-07 blocked（与 CE 一致；我复核 matrix 含 CE-16 5 处、CE-07「blocked」、CE-15/CE-16「部分」）→ 之前 R5-06 的 CE-07 口径已统一。`d1-status` passed、`room02-status` 7/7。

## 5. 门禁与登记

- **G1**：`node scripts/audit/scan-unverified-semantics.mjs --out %TEMP%\t77-gate.json` → **exit 0；blockers 0、warnings 0、infos 23、ignoredHits 341、consumedSemantics 75、fallbacks 132、fallbackConsumed 40、codeMagic 542、commentMagic 300**；`evidenceFile` = `docs/audit/pvf-semantics-evidence.json`（权威表 140 条，16:38:58 未变）。`t73` 前 18 infos → 23 = **新增 5 条 `INFO-fallback-key-not-in-evidence`**：`ext:monster.moveSpeed.legacyPerTickDivisor`（260）、`legacyPerTickMin`（0.85）、`legacyPerTickMax`（2.1）、`legacyEnvelope`（0）、`zeroNoMove`（0）——均为 `combat.ts:176-180` 显式回退键（source/note 非空，含「旧 Web 现状、非 PC 实证 / 待 reverse-ai 专项校准」），按 policy §5.3 D 属 **info** 级（已有回退表来源），**无 warning/blocker**。
- **G2**：`--demo t49 --out %TEMP%\t77-demo-t49.json` → **exit 2**；t49 BLOCKED、blockers=2（`R1-unverified-used-as-behavior` + `R2-high-frequency-marker-restricts-gameplay`）、coverage 99.98、t55 PASS（默认权威表）；`--evidence docs/design/examples/pvf-semantics-evidence.json --demo t49` → exit 2、t55 PASS（种子表不退化）。
- **G3**：`node --test scripts/audit/scan-unverified-semantics.test.mjs` → **11/11** pass，exit 0。
- **G4**：**不通过（登记 TODO，不阻断本轮 verdict；须由 captain 安排补登记，不豁免）**：`docs/audit/pvf-semantics-evidence.json` 未新增 t73 的 5 个回退键条目（`provisionalFallbacks.entries` 仍 76 条、无 legacy 键；`rg legacy|zeroNoMove` 仅命中 `.stk` 的 `upgradable legacy` 文本）；`mob.move_speed` 旧条目仍 `unverified`、`consumedAsBehavior=true`，其 `web.consume` 行号（`monsterAi.ts:154-162,417`、`dungeonEngine.ts:4713-4716`）在 t73 后已漂移（当前速度段 187-252、move 分支 650-651、walkRect clamp 集 411-444；`dungeonEngine` 移动段 ~4950），`recommendation` 仍写「toPxPerSec=1.0 仍是 unverified → 保留告警」（t73 已不默认采用 1.0，改为 legacy 包络；该条需同步）。按 policy §4「新增字段/标记消费：先在证据表登记条目，再改代码；…只能标 provisional/unverified 并按 R2 用显式回退+告警」与 checklist G4「未登记不得合并」，t73 的 5 个新回退键应补证据表条目（建议 `evidenceLevel: provisional`，`sources` 含旧 Web 现状 + t73 回退说明 + t56 mob.move_speed unverified，`coverage` 用 t56 统计/回退说明，`prohibitedPatterns: ['gameplay-modifier']` 或不适用），并更新 `mob.move_speed` 条目的 web/consumption/recommendation（行号+「默认改回退 legacy 包络、toPxPerSec 仅显式覆盖」）。**该缺口是流程/登记级**：行为已由显式回退+告警+回退表 source/note 登记覆盖、门禁 info 级、无 warning/blocker → 不构成 t73 行为缺陷；但**不得豁免为「永久 info」**，应作为 captain 指派 reverse-ai 的明确 TODO（或 t76 将「已登记回退键的 legacy 包络」纳入规则后才可自动消解）；在补登记前，**不得把 t73/t77 写成「速度语义已证正确」**——正确表述是「回退旧行为 + 告警 + 登记（回退表）+ 待 PC 实证校准（t74）」。
- `--strict`：exit 0（warnings 0）。
- 说明：我复跑门禁自检时自动重写 `scripts/audit/reports/{demo-t49,unverified-semantics-report}.json`（自动产物，非源码改动）；门禁脚本本身 `4ba5544d…`（17:19:22，t67）未变；t73 未改 `scripts/audit`。

## 6. 独立重跑（verify/测试/构建/门禁；全部本人复跑，cwd=`web-client`）

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| 临时 outDir `npx vite build --outDir %TEMP%/t77-build-9904f060 --emptyOutDir` | exit 0；与 tracked `dist/` 行尾归一后 **6/6 IDENTICAL**：`assets/index-BotwGUSO.js` 726,996（sha256 `a5322bdc8f63b1ed`）、`index-CoKsg9pB.css` 5,040、`pvfWorker-MReVFexR.js` 87,347、`index.html` 4,948（`f28cb11d…`，dist 中 5,057 B 含 BOM/行尾差）、`wasm/core.wasm` 5,132,890、`wasm/wasm_exec.js` 16,992 |
| `npm run test:wasm` | 5 files / 1140 frames / 0 diff，exit 0 |
| `tests/data-pvf/*.test.ts` | **131/131** pass（122+9：t73MoveSpeed 9 新）；exit 0 |
| `tests/battle/*.test.ts`（physics hook） | **56/56** pass（原 55+1：T73-SPAWN-OUTSIDE 新；T55-FIXED-MOVES/T73-MOVE-SPEED/T66-B01 更新）；exit 0 |
| `tests/physics/*.test.ts`（全目录） | **43/43** pass |
| `tests/baseline/{golden-fixtures,wasm-golden,dist-consistency}` | **14/14** pass（dist-consistency 通过） |
| `tests-integration` / `tests-protocol` / `tests-protocol-ui` | 11/11、61/61、32/32（exit 0） |
| `tests/acceptance/*.test.ts` | **41/41** pass（已含 t73 期望同步） |
| `node scripts/acceptance/run-acceptance.mjs --json %TEMP%/t77-acceptance.json` | exit 0：**16/16 suites、333/333 tests、failed=0、skipped=0**（tsc、acceptance 41、physics 43、data-pvf 131、protocol 61、protocol-ui 32、integration 11、baseline 14、wasm、d1-status、room02-status、combat-experience-status、check-map、wiring-audit、unverified-semantics-gate、vite 全 PASS） |
| `node scripts/acceptance/wiring-audit.mjs` | exit 0：wired 53/53、legacyCleared 13/13、pendingStillOpen 10/10 |
| `node scripts/acceptance/check-map.mjs` | p0p1=112、mapped=112、missingInMap=[]、extraInMap=[]；statusCounts passed 44/partial 27/blocked 41 |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs scripts/line-b/verify-config-fallbacks.mjs` | **39/39 pass，0 fail**；`fallback.unregistered-used-keys=[]` |
| `scan-unverified-semantics.mjs --out %TEMP%/t77-gate.json` | **exit 0**；blockers 0、warnings 0、infos 23、ignoredHits 341、consumedSemantics 75、fallbacks 132、fallbackConsumed 40、codeMagic 542、commentMagic 300；evidenceFile 权威表 |
| `scan-unverified-semantics.mjs --strict --out %TEMP%/t77-gate-strict.json` | **exit 0** |
| `scan-unverified-semantics.mjs --demo t49 --out %TEMP%/t77-demo-t49.json` | **exit 2**；t49 BLOCKED、blockers=2（R1+R2）、coverage 99.98、hits=1、t55 PASS；种子表 `--evidence docs/design/examples/…` exit 2、t55 PASS |
| `node --test scripts/audit/scan-unverified-semantics.test.mjs` | **11/11** pass，exit 0 |
| `tests/data-pvf/t73MoveSpeed.test.ts`（battle/data-pvf 内含；独立统计） | 9 项通过（见 §3） |
| 独立纯函数探针 `%TEMP%\t77-probe.mjs` | 速度 300→69.23076923076923 / 800·2000·600·546→126 / 1·52→51 / 0·−50→0 / 缺省→69.23；tickHz 30→34.615384；profile verified 2→600、provisional 0.5→150（+告警+登记）、unverified 0.5→69.23（legacy）；0 即使 verified→0；decide 300 dx=1.1538461538461537、800 dx=2.1、0 速 dx=dy=0、speed=0；clampMonsterChaseStep 18 组；X/Y 9+9 组逐 tick bad=0/flip=0、final 12/6；dt=100 x=13→−1、x=12→0；walkRect 界内/界外/无 rect 全部；界外逐步朝内第 21 tick 入界；A-14 无 `advanceMonsterIntentTimers(`/`monsterChaseStep(` 调用；B-01 意图块 `const dx = decision.dx`、`dy = decision.dy`、无 `PROVISIONAL_FALLBACKS[` 直读；旧内联 clamp 0 次；t73 接线正则命中 |
| 独立引擎探针 `%TEMP%\t77-probe-engine.mjs`（真实 `PvfDungeonEngine.stepDungeon`） | SPAWN-X-10：dx=1.153846（不拉回 34）；+25 tick x=40 已入界；SPAWN-Y-150：dy=0.75（不拉回 164）；SPAWN-Y-400 朝内：dy=−0.75（不拉回 332）；IN-RECT x=35 朝墙→34；朝右→36.153846；SPEED-0 30 tick x=320 y=240 stay；B-01 yScale 默认 0.65 → dy 0.75、yScale 0.3 → dy 0.346154（与 decide 同源）；A-14 右 5 tick x=325.77 → 切左 5 tick [324.62,323.46,322.31,321.15,320] |
| CE / matrix / d1 / room02 | CE `partial 11/16`（CE-01/02/05/06/08/09/10/11/12/13/14 passed；CE-03/04/07/15/16 partial/blocked；**CE-16 partial** 新增，residual「PC 真实速度换算仍待实证… 不得写速度已证正确；保持 partial」；CE-07 blocked；R2-A10 blocked）；matrix 20:11:13 已刷新（11/16、含 CE-16） |

说明：`run-acceptance`/`wiring-audit`/`check-map` 复跑按设计重写 `scripts/acceptance/artifacts/*.json`（20:08–20:11）；门禁自检重写 `scripts/audit/reports/*`（自动产物）。未跑浏览器端到端（t73 修复的实机效果需 browser-qa/t72 复测新 dist `index-BotwGUSO.js`）；未重编 Go（未改 Go）。

## 7. 未实证语义复审（按 `docs/review/checklists/unverified-semantics.md`，U1–U10 / G1–G4）

### 7.1 G1–G4

| 项 | 结果 | 说明 |
|---|---|---|
| G1 门禁运行 | ✅ | exit 0；blockers 0、warnings 0、infos 23、ignoredHits 341；`--strict` exit 0；报告 `%TEMP%\t77-gate.json`。infos 23 = 16 旧回退键（round-5 已逐条答复/waiver）+ **5 条 t73 新键 INFO**（须补登记，R6-01）+ 1 条「36 键无静态消费点」汇总 + 1 条 magic 汇总。 |
| G2 反例回归 | ✅ | 默认权威表 `--demo t49` exit 2、BLOCKED、blockers=2（R1+R2）、coverage 99.98、hits=1（canonical `map.monster.fixed`、restrictive、prohibitedPatterns 含 gameplay-modifier）、t55 PASS；种子表 `--evidence docs/design/examples/…` 同样 exit 2、t55 PASS（不退化）；t49/t55 夹具仍在；t73 未修改门禁/证据表。 |
| G3 自检 | ✅ | 11/11 通过（t58 原 6 + t67 新 5；t67 收窄/真实读取仍报 R3/`.stk` 范围/两表演示）。 |
| G4 证据表同步 | ❌ 登记 TODO（不阻断本轮 verdict，不豁免） | `.stk` 9 条（t69）在表；t65/t66/t68 的 16 个 `ext:*` 回退键为 info 级。**t73 新增 5 个 `ext:monster.moveSpeed.*` 回退键未在 `docs/audit/pvf-semantics-evidence.json` 逐键登记**（表 140 条、`provisionalFallbacks.entries` 76 条未变，无 legacy 键；该表 mtime 16:38:58 早于 t73）→ 符合 policy §4 的「先登记再改代码」要求未做，checklist G4「未登记不得合并」字面不满足。**requiredFix（captain 安排 reverse-ai，不豁免）**：在 `provisionalFallbacks.entries`（或 `entries`）补 5 键（`ext:monster.moveSpeed.legacyPerTickDivisor/Min/Max/legacyEnvelope/zeroNoMove`；`evidenceLevel: provisional`、`sources` 含旧 Web 现状 + t73 回退说明 + t56 `mob.move_speed`=unverified、note 标注「非 PC 事实，待 t74 校准；校准后改 profile toPxPerSec verified 或替 legacy 键」），并更新 `mob.move_speed` 条目的 web.consume 行号（当前 154-162,417 / 4713-4716 已漂移）与 recommendation（默认改回退 legacy 包络、toPxPerSec 仅显式覆盖）；或由 t76 门禁把「已回退表登记且带 source/note 的 legacy 回退键」纳入豁免规则后重跑门禁并归档。**未补前 t73/t77 不得写「速度语义已证正确」**。 |

### 7.2 U1–U10

| # | 结果 | 说明 |
|---|---|---|
| U1 新标记/字段消费已给实证来源或显式回退+告警（R1/R2） | ✅（附 G4 登记 TODO） | `.mob [move speed]` 证据表 `mob.move_speed`=unverified；t73 默认改回退旧 Web 显式 provisional 包络（260/0.85/2.1 经 `resolveCoef` + warnings + fallbackUsed；5 键在 `PROVISIONAL_FALLBACKS` 有 source/note）；告警含「t73/未实证/clamp/登记」；`moveSpeed<=0→0` 单独告警 + `zeroNoMove`；profile verified/provisional 显式覆盖（provisional 告警+登记）；`toPxPerSec=1.0` 不再默认消费。**登记：5 键未入证据表（R6-01，须补）**。 |
| U2 不得用高频标记限制玩法（R3） | ✅ | t73 未用高频标记限制行为（`[fixed]` 仅诊断不变；`moveSpeed<=0` 是显式数值 0 的物理不移动，非 `.map` 标记推断；`fallbackUsed`/告警表明显式回退）；门禁 blockers 0、demo R2 保持触发。 |
| U3 语义判定 ≥2 条独立证据或标未确认（R4） | ✅ | t73 明确标「未实证/旧 Web 现状非 PC 事实/待 t74 校准」（代码注释、回退表 note、告警、§15/§19、CE-16 residual 均标注）；未把 300 或 69.23 写成 PC 实证。 |
| U4 provisional/unverified 只能显式回退 + 去重告警 + 登记表（R2） | ✅（附 G4 TODO） | 5 键经 `resolveCoef`/显式常量 + `warnings` + `fallbackUsed`；`warnCombatOnce`/`warnOnce` 去重；回退表 source/note 已登记；证据表逐键登记欠 R6-01。 |
| U5 三核对（标记→消费点→证据来源）；provisional passed ≠ 语义正确 | ✅ | §7.3 三核对表；t73 回退为 provisional，速度语义仍**未确认**；未写「已证正确」。 |
| U6 provisional 项在验收矩阵可见（R5） | ✅ | CE-16 partial（residual 明列「PC 真实速度换算仍待实证… 不得写速度已证正确」）；matrix 20:11:13 含 CE-16「部分」与 gap；CE-15/CE-03/04 partial、CE-07 blocked、R2-A10 blocked；`docs/impl` §15/§19 与 t73 报告 §5 如实。 |
| U7 反例回归夹具存在（R6） | ✅ | t49/t55 夹具 + 默认权威表演示 R1+R2（blockers=2）+ 种子表不退化；t73 新增 9 项行为/边界测试（含 `clampMonsterChaseStep`/`clampMonsterMoveToWalkRect` 多起点、越界、0 速、告警/登记）；未涉及限制性新语义，无需新门禁夹具。 |
| U8 类 [fixed] 错误推断列为 blocker（R8） | ✅ 通过 | t73 未引入 [fixed] 类推断；相反是把未实证 px/s 直消费退出默认行为（t57/t73 的「未实证值进入行为」被回退 + 告警）。未发现「provisional 被当真实行为且无告警/登记」的新增误用。 |
| U9 门禁报告归档（R7） | ✅ | gate JSON `%TEMP%\t77-gate.json`（exit 0/0/0/23/341）；strict、demo、自检；23 infos 已逐条答复（16 旧 + 5 新 + 2 汇总）；门禁自检自动写 `scripts/audit/reports/*`（自动产物）；t73 自己的证据 `docs/verify/line-b/t73-gate-{before,after}.json`、`t73-verify-config-fallbacks.json`、`t73-run-acceptance.json/.log`。 |
| U10 状态真实（不得把未达成/阻塞标通过） | ✅ | CE-16 partial（不是 passed）；CE-07 blocked；CE-15/CE-03/04 partial；R2-A10 blocked；`mob.move_speed` unverified、t74 未完成（t74/t75/t76 仍 in_progress）；tests/acceptance 已同步（20:04:05）与 run-acceptance 16/16 333/333 如实；t73 遗留（PC 真实换算、停步 12/6 旧占位、`describeMonsterSpeedSource` 死导出）如实记录。 |

### 7.3 三核对表（t73 新增/改变语义）

| 语义/值 | 等级（证据表/回退表） | 消费点（file:line） | 实证来源 | 判定 |
|---|---|---|---|---|
| `.mob [move speed]`（raw，px/s 注释） | **unverified**（`mob.move_speed`，t56/t69 表；`toPxPerSec`=unverified/value null） | `monsterAi.ts:192-198`（读取/缺省 300）、`:210-218`（<=0→0）、`:219-229`（toPxPerSec 仅 verified/provisional 覆盖）、`:230-244`（默认 legacy 包络）、`:642/650-651`（decide stepPx + 截断）；`dungeonEngine.ts:5022`（monsterCapsOf 的 raw `moveSpeed`） | t3 §5.2/U4（EXE 是否再缩放未定位）；t56 `mob.move_speed` unverified；旧 Web `clamp(moveSpeed/260,0.85,2.1)px/tick`（t49 前 dungeonEngine 现状）；t73 仅回退旧行为 | ✅ 通过：**explicit fallback + 告警 + 回退表登记（5 键）**；语义未确认（provisional；待 t74）；非「速度已证正确」 |
| `ext:monster.moveSpeed.legacyPerTickDivisor`（260）/ `legacyPerTickMin`（0.85）/ `legacyPerTickMax`（2.1） | provisional 回退键（combat.ts:176-178；**未入证据表 → INFO，R6-01**） | `monsterAi.ts:232-241`（resolveCoef → warnings/fallbackUsed）；`decide` 经 `moveSpeedPxPerSec×dt`（:642） | 旧 Web 现状（t49 前 dungeonEngine 现状），非 PC 实证；回退表 source/note 已注明 | ✅ 行为通过（显式回退 + 告警 + 登记表）；G4 逐键登记待补 |
| `ext:monster.moveSpeed.legacyEnvelope`（0）/ `zeroNoMove`（0） | 非数值登记（combat.ts:179-180；**未入证据表 → INFO，R6-01**） | `monsterAi.ts:243`（legacyEnvelope 告警登记）、`:218`（zeroNoMove 告警登记）、`:216-218`（<=0→0 + 告警） | 同上；告警文案含「t73/未实证/登记键」 | ✅ 行为通过（告警 + 登记）；G4 待补 |
| `monster.moveSpeed.toPxPerSec`（回退表 value=1.0；A12 profile unverified/value null） | 回退表登记（combat.ts:49 note 更新）；`provisionalFallbacks.entries` 仍含 path | `monsterAi.ts:201-206`（仅 `verified/provisional` 数值才 usable）、`:219-229`（覆盖 + provisional 告警 + `fallbackUsed.push('monster.moveSpeed.toPxPerSec')`）；`describeMonsterSpeedSource`（:815-820，无调用者——旧诊断） | t3 §5.2；t11 §4.2；t73 语义变更：不再默认按 px/s 直消费 | ✅ 通过（旧「toPxPerSec=1.0 回退+仅告警」错误形态已弃用）；旧条目 recommendation/行号需随 R6-01 同步 |
| 步进限幅 `clampMonsterChaseStep`（stopDx=12 / stopDy=6 / yScale=0.65） | 回退键 `ext:monster.attack.moveStopDxPx/Min...` 既有（t65 回退表，info 级既有 16 条之一）；t73 新增限幅纯函数（无数值常数） | `monsterAi.ts:453-461`（纯函数）；`:645-651`（move 分支 `dx=clamp(...)`、`dy=clamp(dyToTarget, stepPx×yScale, stopDy)`）；`dungeonEngine.ts:4940-4960`（意图块消费 decision.dx/dy） | 旧停步阈值 12/6 为 t65 回退（旧 Web 现状，provisional）；限幅为**行为修复**（按剩余距离截断），不依赖新实证；t3 未定位阈值 | ✅ 通过（行为修复 + 既有告警/登记；阈值仍 provisional——观察：停步 12/6 与身体重叠观感为旧 Web 占位，t73 如实遗留） |
| 出生越界防瞬移 `clampMonsterMoveToWalkRect`（halfW=18/halfH=8；无 walkRect 原样） | 无数值回退键（18/8 是旧 clamp 边距沿用；函数无系数） | `monsterAi.ts:411-444`（纯函数）；`dungeonEngine.ts:26`（import）、`:4953`（调用 `{dx,dy}, wr, 18, 8`，旧内联 clamp 0 次） | 旧行为：界内 x±18/y±8（t49 起）；t49 C-03 `.map` 原坐标不 clamp + `t49mobout` 告警；t73 修复「界外首步被拉回边界」 | ✅ 通过（行为修复；界内钳制不变；界外不拉回、只朝内可走；无永久卡死——21 tick 入界；攻击判定不受影响） |
| `.mob [move speed] <= 0` → 0 不移动 | 显式数值语义（`zeroNoMove` 登记；**未入证据表 → INFO**） | `monsterAi.ts:210-218`（`speedRaw<=0` → 0 + 告警 + `zeroNoMove`）；`:650-651`（stepPx=0 → dx=dy=0）；`dungeonEngine.ts` move 分支 `dx===0&&dy===0 → stay`（0 速不动） | 旧 clamp 下限 0.85 把 0 抬起为会动的旧 bug（t73 修）；t3 未定位；探针 0/−50/−10→0，引擎 30 tick 不动 | ✅ 通过（显式 0 + 告警 + 登记；旧 bug 修复） |
| A-14 每 tick `decision.action`；B-01 意图块 `decision.dx/dy` | 既有（t66/t65） | `dungeonEngine.ts:4921-4964`（每 tick decision；ai* 诊断快照；`t55:think-intent` 说明）；`monsterAi.ts:640-666`（B-01 输出 moveYScale/stop，仅 move） | t57 A-14（think/dest 未实证，`.ai` 未接）；t65 B-01（profile 覆盖同源） | ✅ 未回归（源码断言 + 引擎探针 profile yScale 0.3→dy 0.346154 与 decide 同源；A-14 每 tick 改向） |

## 8. Findings（全部 low；无 high/medium；无阻断）

| id | severity | file:line | problem | requiredFix | evidence |
|---|---|---|---|---|---|
| **R6-01** | low（**登记 TODO，须补，不豁免；G4 不通过**） | `web-client/src/data-pvf/combat.ts:176-180`；`docs/audit/pvf-semantics-evidence.json`（mtime 16:38:58，未改） | t73 新增 5 个回退键（`ext:monster.moveSpeed.legacyPerTickDivisor=260`、`legacyPerTickMin=0.85`、`legacyPerTickMax=2.1`、`legacyEnvelope=0`、`zeroNoMove=0`）只在 `combat.ts PROVISIONAL_FALLBACKS` 登记（source/note 非空），**未在权威证据表 `docs/audit/pvf-semantics-evidence.json` 逐键登记** → 门禁 infos 23（+5 条 `INFO-fallback-key-not-in-evidence`）；`provisionalFallbacks.entries` 仍 76 条、无 legacy 键。违反 policy §4「新增字段/标记消费先登记再改代码」与 checklist G4「未登记不得合并」的字面要求。另 `mob.move_speed` 旧条目 `web.consume` 行号（`monsterAi.ts:154-162,417`、`dungeonEngine.ts:4713-4716`）在 t73 后漂移，`recommendation` 仍写「toPxPerSec=1.0 仍是 unverified → 保留告警」（t73 已默认回退 legacy，不再直消费 1.0）→ 条目需同步。**非行为缺陷（回退+告警+回退表登记已成立、无 warning/blocker）；但须由 captain 安排 reverse-ai 补登记（或 t76 规则），不得长期豁免。** | ① 在 `docs/audit/pvf-semantics-evidence.json`（`provisionalFallbacks.entries` 或 `entries`）补 5 键：`evidenceLevel: provisional`（或随附说明）、`sources` 含旧 Web 现状（t49 前 dungeonEngine）/t73 回退说明/t56 `mob.move_speed`=unverified、note 写「非 PC 事实，待 t74 校准；校准后改 profile toPxPerSec verified 或替 legacy 键」；② 更新 `mob.move_speed` 的 `web.consume` 行号（当前 `monsterAi.ts:187-252/642/650-651/411-444`、`dungeonEngine.ts:4953`）与 `recommendation`（默认回退 legacy；toPxPerSec 仅显式覆盖）；③ 重跑门禁（infos 23→18 或据实）、`--strict`、`--demo t49` 并归档；④ t76 若做门禁规则，确保「已登记 legacy 回退键」不长期停留在 INFO，且不掩盖未登记行为。 | `t77-gate.json` infos 23（新增 5 条含 `ext:monster.moveSpeed.legacy*`/`zeroNoMove`）；`python` 检查 `provisionalFallbacks.entries` 76 条、`has legacy: False`；`rg -c "legacyPerTickDivisor|legacyPerTickMin|legacyPerTickMax|legacyEnvelope|zeroNoMove|moveSpeed\\.toPxPerSec"` 证据表仅 6 处（`provisionalFallbacks` 的 `toPxPerSec` path），无 legacy；证据表 mtime 16:38:58；`mob.move_speed` 条目 `web.consume` 行号与当前源码不符 |
| **R6-02** | low（测试精度） | `web-client/tests/data-pvf/t73MoveSpeed.test.ts:169`（X 轴模拟）、`:192`（Y 轴正确） | X 轴模拟里 `const stepPx = perTick(speed) * DT`：`perTick` 是 px/tick（300→1.153846），`DT=16.667` ms，乘积约 **19.23**；实际每 tick 步长是 `perTick`（1.153846），故 `assert.ok(Math.abs(d) <= stepPx + 1e-9)` 的单步上限被放宽约 **16.67 倍**（近乎恒真）。Y 轴 `stepY = perTick(speed) * 0.65` 单位正确。核心「不越过阈值 12/6」「最终停在 12/6」「facing 不翻转」「大步长 dx=−1 / x=12→0」断言仍严格；我的独立探针按正确步长验证 `maxStep` ≤ 1.153846/2.1（X）与 ≤ stepY（Y）成立。 | 改为 `const stepPx = perTick(speed)`（或 `perTick(speed) * 60 * (DT / 1000)`/`perTick(speed) * DT / 1000 * 60`，明确 px/tick 单位）；Y 轴保持不变；同步注释（去掉「× (DT/1000)×1000」的歧义写法）。 | 测试行 169/175 原文；独立计算 `perTick=1.153846…`、`perTick×DT=19.230769…`、实际 `decide.dx=1.153846…`（`t77-probe.mjs` [sim X speed=300 start=13] maxStep=1.0000；start=33/62 maxStep=1.1538；800/2000 maxStep=2.1）；`t77` 测试 `|d|<=stepPx` 的 stepPx 为 19.23 → 未捕获越界 |
| **R6-03** | low（注释/死代码） | `web-client/src/data-pvf/monsterAi.ts:5-6`（文件头注释）；`:814-820`（`describeMonsterSpeedSource`） | 文件头注释仍写旧 t48 语义「移动速度：.mob [move speed]（PVF 注释 px/s）× profile.monster.moveSpeed.toPxPerSec（未实证→回退 1.0 告警）× dt，**不再使用** clamp(moveSpeed/260, 0.85, 2.1)」——与 t73 实现**相反**（t73 默认回退旧 clamp 包络，不再用 toPxPerSec 1.0 直消费）。`describeMonsterSpeedSource`（导出，注释「用于 t20 接线告警」）`rg` 仅定义、**无调用者**；其 `status` 仍按 toPxPerSec verified/provisional/fallback 判定，与 t73 `moveSpeedMode`（legacy/profile-toPxPerSec/non-positive-zero）不对应。 | 更新文件头注释为 t73 语义（默认 legacy 包络；toPxPerSec 仅 explicit 覆盖；<=0→0）；`describeMonsterSpeedSource` 删除或改返回 t73 `moveSpeedMode`（若保留需加 `@deprecated 仅兼容` 注释并说明无生产调用；测试若有引用请同步）。 | 文件头 5-6 行原文 vs `monsterAi.ts:187-244` 实现；`rg -n "describeMonsterSpeedSource" src tests scripts` 仅 `monsterAi.ts:815` 定义；探针 [speed 300] mode=legacy-envelope-fallback |
| **R6-04** | low（兼容性观察） | `web-client/src/data-pvf/monsterAi.ts:199-200,237`（`profile.engine.tickHz`）；`web-client/src/main.ts:1889`（`STEP_MS = 1000/60` 固定）；`web-client/src/dungeonEngine.ts`（其余物理用 `this.profile.tickHz`（PhysicsProfile）） | `moveSpeedPxPerSec = perTickPx × tickHz`（`VersionProfile.engine.tickHz`，A12=60）；主循环固定 60Hz（`STEP_MS=1000/60`，不读该 tickHz）；dungeonEngine 其它 per-tick→px/s 换算用 `PhysicsProfile.tickHz`（同为 60）。当前 A12 三处均 60 → 无二次缩放（探针：dx=1.153846=perTick）。若未来版本 profile `engine.tickHz ≠ 60`（或与 PhysicsProfile `tickHz` 不一致），速度按 `perTick×tickHz` 折算而主循环/其它物理仍按 60Hz/PhysicsProfile.tickHz → 数值两义（例：tickHz=30 → 34.615 px/s 在 60Hz 主循环下每 tick 只走 0.5769px，与「旧 60Hz tick 1.153846px/tick」不同）。当前不触发。 | 后续（t74/t76/兼容）明确口径：要么主循环 `STEP_MS = 1000 / (profile.engine.tickHz || 60)` 与 `PhysicsProfile.tickHz` 统一，要么在 `resolveMonsterProgression` 对 `tickHz !== 60` 输出 warnOnce 并写明 legacy 包络固定 60Hz 语义；在 t73 文档 §15/§19 补一句「A12 tickHz=60 与主循环一致；非 60 时需同步」即可。 | 探针 `P.engine.tickHz=60`；`main.ts:1889 STEP_MS=1000/60`；`rg tickHz src`（main 无 tickHz；physicsProfile.ts:1078/1202/1229 用 PhysicsProfile tickHz；dungeonEngine:1589/1706/... 用 `this.profile.tickHz`）；`tickHz=30 → 34.61538461538461`（探针） |
| **R6-05** | low（设计边界记录） | `web-client/src/data-pvf/monsterAi.ts:430-439`（界外「朝外不动」分支） | 界外怪只允许朝界内方向移动：若玩家恰在怪物同一侧且更靠界外（怪物在 x=10、玩家 x<10），怪物 dx 朝界外 → 不动（`c` 保持），不会追；玩家进入界内或到其内侧后怪物朝内可走（探针：x=10 每 tick +1.153846 → 第 21 tick 进入界内）。这是「只允许朝界内」的设计语义（t49 C-03 保留原坐标、不篡改出生点），非缺陷；攻击判定独立于 walkRect（界外怪在 reach 内仍可攻击）。记录以避免被误当 bug；若未来期望「界外怪可绕回/被拉回」，须先有 PC 依据。 | 无需改行为；在 §15/§19/CE-16 的 boundary 注明「界外怪朝外不动（设计）」；后续若 t74/实测要求「墙外怪不可追/可追」再调。 | 探针：[界外 x10 dx−5] → x=10（clampedX=true）；[界外 x=10 朝外 dx=−1.153846] → x=10；[界外逐步朝内 60 tick] → x=79.23、进入界内 tick=21；引擎 `SPAWN-X-10` → x=11.153846 后 +25 tick x=40；T73-SPAWN-OUTSIDE 通过 |
| **R6-06** | low（提示） | `web-client/tests/data-pvf/t73MoveSpeed.test.ts:26-27`（`perTick` helper 硬编码 260/0.85/2.1） | 测试 helper `perTick = Math.min(2.1, Math.max(0.85, raw / 260))` 硬编码回退常数（未从 `PROVISIONAL_FALLBACKS['ext:monster.moveSpeed.legacyPerTick*']` 读取）；将来若按 t74 校准只改回退键/profile 而测试不随之更新，会出现假红/假绿；属测试维护提示（非缺陷；其他断言 `69.23076923076923`/`126` 也同样是固定值，按 t73 当前语义正确）。 | 后续可把 helper 改为读 `PROVISIONAL_FALLBACKS` 值（或保留固定值但加注释「t73 旧 Web 包络固定 0.85/2.1/260，t74 校准后同步」）；不阻断。 | `t73MoveSpeed.test.ts:26-27`；`combat.ts:176-178` 回退键 260/0.85/2.1；t73 报告 §5 已写「校准后只改 profile toPxPerSec verified 或替 legacy 键」 |

**无 high/medium；以上 6 条均 low（登记流程/测试精度/注释死码/兼容性观察/设计边界/提示），不阻断 t73 本轮 verdict=pass。** 其中 R6-01 是需要 captain 派发明确补登记任务的 TODO（不豁免）；R6-02 建议随 t73 文档小修；R6-03 建议更新旧注释；R6-04/R6-05/R6-06 为后续观察/提示。

## 9. 遗留 / 未完成（如实；不得写成已完成）

- **PC 真实移动速度换算仍未实证**（t3 §5.2 U4；t56 `mob.move_speed`=unverified）：t73 回退的是旧 Web 显式 **provisional** 包络 `clamp(moveSpeed/260, 0.85, 2.1) px/tick × tickHz`（A12 tickHz=60 → goblin 300→69.230769 px/s、800/2000→126 封顶、1→51、≤0→0、缺省 300→69.23），**不是 PC 事实**；**t74（reverse-ai 逆向：CNAIMonster 速度倍率/通道/难度/单位，`[move speed]` → 实际移动速度）仍在 in_progress**，t73 仅为「回退旧行为 + 待校准」；**不得写「速度已证正确」**（CE-16 保持 partial；校准后仅改 profile `toPxPerSec` verified 数值或替 legacy 键，不改逻辑）。
- **停步阈值 12/6px**（t65 回退键 `ext:monster.attack.moveStopDxPx/DyPx`）与玩家/怪物身体重叠观感仍是旧 Web 占位（provisional；t73 未改阈值，仅截断步进防越过/翻转）；`yScale 0.65` 同为旧 Web 现状；`[think term]/[destination change term]` 仅解析诊断（A-14 撤销占位节拍后不参与行为）——`.ai`/CNRDAIThink 状态机未接 → **CE-07 blocked**（t70 R5-06 已统一口径；matrix 20:11:13 已写 blocked）。
- **browser 端到端**：未跑新 dist `index-BotwGUSO.js`（19:59:32）的浏览器实测；用户 19:32 实机反馈的「速度/行为奇怪」修复需 browser-qa/t72 复测（移动速度≈旧包络、不越过玩家不抖动、出生越界不瞬移、0 速怪不动、攻击/技能正常）。
- **t73/R6-01**：5 个新回退键证据表补登记（reverse-ai 或 t76 规则）；`mob.move_speed` 条目行号/recommendation 同步。
- **round-5/更早遗留（非 t73 范围，未回归但仍在）**：R5-01 `dungeonEngine.ts:40/47` 仍 import `advanceMonsterIntentTimers`/`monsterChaseStep`（无调用，低）；R5-02 `warnLineAProvisional` 在真实启动路径不可达（告警仍由 main.ts:516 输出 21 条）；R5-03 B-05 `T66_STATUS_FALLBACKS` 7 键未迁 combat.ts/证据表；R5-04 门禁默认未含 greedGrid/mobDefaults/physicsProfile/pvfCatalog + `.stk` scope 盲区；R5-05 `windowContext` diag 窗口跨函数串味（t58 既有）；R5-06 已由 t43 在 CE-07 blocked 中统一。R3-02（fastknee/windmillroll 回退 240 vs 注释 320/440）、R3-03（通用职业技能未设 actionScale）、R3-05 第二部分（59.4% `.mob` 无 attack motion 回退 220/520）仍遗留。B-11/B-12/B-13 未数据化；E-06/B-21 未做；B-07 仍 15 处矩形/B-08 仍 15 处字面量（仅登记+告警，未数据化）；B-05/E-13 仍 provisional；A-07/A-10/A-13、B-14..B-17/B-20/B-22、E-01..E-05/E-07..E-14 未做；CE-03/04/07/15/16 partial/blocked、R2-A10 blocked、BOX-03 partial；Boss 房/翻牌浏览器未达、受击硬直连续帧未获证。
- **t74/t75/t76**：t74（速度逆向专项）、t75（全盘行为审计）、t76（门禁升级/行为漂移巡检）仍 in_progress；其产物（若已落盘）不作为本轮必需；t73 复审对象仅为 t73 字节与修复（含其旧断言更新）。注意 t75 可能提出「未实证值带告警却直接决定行为」的更大清单——t73 的 legacy 回退是「带告警的回退旧行为」，**不是**「带告警却直接消费未实证值」（`toPxPerSec=1.0` 直消费已退出默认），但 t74 校准前 t73 速度值仍非 PC 事实。
- 未跑浏览器端到端；未重编 Go（未改 Go）；未改 Java/ch12。

## 10. 给 captain 的建议与复现

1. **结论**：round-6 **verdict=pass**（t73 三处修复经独立探针/引擎探针/测试/门禁成立；无 blocker/high/medium）。**t73 = 「未实证 px/s 直消费 → 回退旧 Web 显式 provisional 包络 + 保留告警/登记 + 待 PC 实证校准（t74）」；不是「速度已证正确」**；CE-16 保持 partial 正确。可让 browser-qa（t72）用 19:59:32 新 dist `index-BotwGUSO.js` 实测用户 19:32 反馈的「怪物移动速度/行为」；tests/acceptance 已由 test-engineer 20:04:05 同步（41/41）、run-acceptance 16/16 333/333。
2. **行动项（按优先级）**：
   - **R6-01（必须，不豁免）**：captain 安排 reverse-ai 在 `docs/audit/pvf-semantics-evidence.json` 补 5 个 t73 回退键条目（provisional；sources 含旧 Web 现状 + t73 回退说明 + t56 `mob.move_speed` unverified；note 非 PC 事实/待 t74），同步 `mob.move_speed` 的 web.consume 行号与 recommendation；重跑门禁默认/strict/demo 并归档（infos 23 → 应减少 5）。若 t76 做门禁升级，按「已登记回退键的 legacy 回退」处理并保留未登记阻断/提示规则，不能长期以 INFO 豁免。
   - **R6-02（建议随 t73 小修）**：`t73MoveSpeed.test.ts:169` X 轴 `stepPx` 改 `perTick(speed)`（或 `*60*(DT/1000)`）；Y 轴不动。
   - **R6-03（建议）**：更新 `monsterAi.ts:5-6` 头注释；删除或标注 `describeMonsterSpeedSource`（`rg` 无调用者）。
   - **R6-04/R6-05/R6-06（观察/提示）**：tickHz≠60 的兼容性说明（或主循环统一 tickHz）；界外「朝外不动」设计注明；测试 helper 读回退表或注明常量来源。
   - **t74**：完成后按结论调 `profile.monster.moveSpeed.toPxPerSec`（verified 数值）或替 legacy 键；**不得把 t73 的 69.23/126 写成 PC 事实**（当前仅旧 Web 回退）；t74 若得 PC 换算，应更新证据表 `mob.move_speed` 等级/来源、CE-16 与 matrix、t73 的 9 项测试/acceptance 期望（同时按 R6-06 换 helper）。
   - **t72/浏览器**：复测新 dist 的怪物移动（不越过、不抖动、出生越界不瞬移、0 速不动、走速≈69.23 px/s 级、攻击/技能/受击）。
3. **CE/矩阵现状**：CE `partial 11/16`（CE-01/02/05/06/08/09/10/11/12/13/14 passed；CE-03/04/07/15/16 partial/blocked；CE-07 blocked；R2-A10 blocked）；matrix 20:11:13 已刷新（含 CE-16、CE-07 blocked、11/16）；`d1-status` passed、`room02-status` 7/7；wiring 53/53；check-map 112/112。
4. **复现命令（cwd = `web-client`）**：
   - `npx tsc --noEmit`；临时 `npx vite build --outDir %TEMP%/t77-build-9904f060 --emptyOutDir`（与 `dist/` 归一 **6/6 IDENTICAL**，`assets/index-BotwGUSO.js` 726,996 / sha `a5322bdc…`）；`npm run test:wasm`（5/1140/0）
   - `node --experimental-transform-types --test tests/data-pvf/*.test.ts`（131）；`node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts`（56）；同 hook `tests/physics/*.test.ts`（43）；`node --test tests/baseline/{golden-fixtures,wasm-golden,dist-consistency}.test.mjs`（14）
   - integration（11）/protocol（61）/protocol-ui（32）/acceptance（41）同前轮 hook
   - `node scripts/acceptance/run-acceptance.mjs --json %TEMP%\t77-acceptance.json`（16/16、333/333）；`node scripts/acceptance/wiring-audit.mjs`（53/53）；`node scripts/acceptance/check-map.mjs`（p0p1 112/mapped 112/missing []/extra []）
   - `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs scripts/line-b/verify-config-fallbacks.mjs`（39/39）
   - `node scripts/audit/scan-unverified-semantics.mjs --out %TEMP%\t77-gate.json`（exit 0；0/0/23、ignoredHits 341）；`--strict --out %TEMP%\t77-gate-strict.json`（exit 0）；`--demo t49 --out %TEMP%\t77-demo-t49.json`（exit 2、R1+R2、99.98、t55 PASS）；`--evidence docs/design/examples/pvf-semantics-evidence.json --demo t49 --out %TEMP%\t77-demo-seed.json`（exit 2、t55 PASS）；`node --test scripts/audit/scan-unverified-semantics.test.mjs`（11/11）
   - 独立探针：`node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs %TEMP%\t77-probe.mjs`（速度/步进/walkRect/A-14/B-01 源码）；`... %TEMP%\t77-probe-engine.mjs`（真实引擎：出生越界/界内钳制/0 速/ yScale 同源/A-14）
   - 证据表核对：`python` 查 `provisionalFallbacks.entries` 76 条无 legacy、`mob.move_speed` 条目 unverified/web.consume 行号；`docs/audit/pvf-semantics-evidence.json` mtime 16:38:58（未改）
---

## 附：t78（round-6 R6-02..06 小修）补充独立复核 · t77 审查者跟进（2027-01-01 20:22–20:35）

> 非独立任务（无新 task 指派）；由 `web-engineer-2` t78（completed）完成后请复审。审查者 `reviewer`；只读 + `%TEMP%`。本附仅追加，不改变 t73 round-6 `verdict=pass` 结论；t78 只改低风险项、未改速度/步进/界外行为语义。

### 快照（t78 改动文件；审查期间哈希稳定）

| 文件 | sha256（前 16） | 大小 (B) | mtime |
|---|---|---|---|
| `web-client/src/data-pvf/monsterAi.ts`（t78） | `600b3c1bba486a20` | 54,489 | 20:18:59 |
| `web-client/tests/data-pvf/t73MoveSpeed.test.ts`（t78） | `1fe1f09c8391661f` | 22,776 | 20:19:37 |
| `web-client/src/data-pvf/combat.ts`（t73，未变） | `01915afadd2624a4` | 53,628 | 19:44:18 |
| `web-client/src/dungeonEngine.ts`（t73，未变） | `868eee51859bc2e7` | 280,222 | 19:49:31 |
| `web-client/src/main.ts` / `mobDefaults.ts` / `pvfCatalog.ts` | 未变（16:27:09 / 16:45:45 / 16:46:17） | — | — |
| `web-client/tests/battle/t55-monster.test.ts` / `t66-p1-engine.test.ts` / `tests/acceptance/data-acceptance.test.ts` | 未改（19:52:57 / 19:46:22 / 20:04:05） | — | — |
| `docs/audit/pvf-semantics-evidence.json` | `6cb1fc169b35fb37` | 263,807 | **20:23:04（并行任务已更新：provisionalFallbacks 76→81，补入 t73 的 5 个 legacy 键；R6-01 关闭）** |
| `web-client/dist/index.html` / `dist/assets/index-BotwGUSO.js` | `f28cb11d` / 726,996 | — | 19:59:32（**t78 未重建 dist**；t78 源码临时构建得 `index-CYiixNLi.js` 727,367 / sha `8f8c0e111e6509c8…`） |

t78 写范围：`src/data-pvf/monsterAi.ts`（头注释、tickHz 注释+说明性 warning、clamp 注释、`describeMonsterSpeedSource` @deprecated）、`tests/data-pvf/t73MoveSpeed.test.ts`、`docs/verify/line-b/t73-move-speed-rollback.md` §6、`docs/impl/line-b-data-ai.md` §15、`docs/impl/line-a-physics.md` §19、`docs/verify/line-b/t78-*.json/.log` —— 未改 `combat.ts`、`dungeonEngine.ts`、`main.ts`、`tests/acceptance`、`tests/battle`、`scripts/acceptance`、`scripts/audit`、`tests/data-pvf` 除 t73MoveSpeed.test.ts 外、tracked dist。

### R6-02..06 关闭复核（读码 + 独立探针）

| Finding | 状态 | 独立证据 |
|---|---|---|
| **R6-02**（low）X 轴单步上限测试单位错 | **关闭** | `t73MoveSpeed.test.ts:190` `const stepPx = perTick(speed) * 60 * (DT / 1000)`（= perTick：300→1.153846、800/2000→2.1）；`:191` `|stepPx − perTick(speed)| < 1e-12`；`:193-194` 硬断言 300→300/260、800/2000→2.1；`:200` `|d| ≤ stepPx + 1e-9` 用了修正后 stepPx；`:202` 首步精确 `||dx| − min(stepPx, dist−12)| < 1e-9`；Y 轴 `stepY = perTick(speed)*0.65`（本来正确）+ 首步 `min(stepY, dist−6)`。独立探针（按 `moveSpeedPxPerSec×DT/1000` 计算）：300×13→|dx|=1.0（min(1.1538,1)）、300×33/62→1.1538、800/2000×13→1.0、×33/62→2.1 —— 9/9 与期望一致（pass=true）。t73MoveSpeed **9/9** 通过。不再放宽恒真。 |
| **R6-03**（low）文件头注释旧 t48 语义 + 死诊断函数 | **关闭** | `monsterAi.ts:5-10` 已改为 t73 语义（默认旧 Web 显式 provisional 包络 `clamp(moveSpeed/260, 0.85, 2.1) px/tick × tickHz`；`toPxPerSec` 仅 verified/provisional 且带值才显式覆盖；`moveSpeed<=0 → 0`；`.mob [move speed]` 直按 px/s 未实证、仅回退+告警+登记）。`:833-840` `describeMonsterSpeedSource` 已标 `@deprecated 仅诊断兼容、无生产调用（t73 后语义已过时；改读 moveSpeedMode）` 并说明返回 `'fallback'` 仅代表 toPxPerSec 非 verified/provisional；`rg describeMonsterSpeedSource src tests scripts` 仅定义行（无调用者）。 |
| **R6-04**（low）tickHz≠60 口径两义 | **关闭**（说明性 warning + 注释） | `monsterAi.ts:202-213` 注释写明 A12 `engine.tickHz=60` 与 `main.ts` 固定 `STEP_MS=1000/60` 一致；`engTickHz` 有限正数且 `≠60` 时追加 `warnings.push('[monster.moveSpeed] t78/R6-04：profile.engine.tickHz=… ≠60 … 两义 … 行为未改')`；不改变行为、不新增回退登记。独立探针（`%TEMP%\t78-probe.mjs`）：A12 默认（tickHz=60）`speed=69.23076923076923`、6 warnings、无 `R6-04`；`tickHz=30` → `speed=34.61538461538461`、7 warnings、含 `t78/R6-04`、`tickHz=30`、`60Hz`，`fallbackUsed` 不含 tickHz/R6-04（legacy 4 键 + rhythm 不变）。测试 `t73MoveSpeed.test.ts:67-83` 覆盖 30Hz 告警/60 无告警/60 与默认一致/engine=null→60。 |
| **R6-05**（low）界外「朝外不动」设计边界 | **关闭**（文档 + 注释） | `monsterAi.ts:424-431` clamp 注释写明「设计边界（t78/R6-05，非 bug、非卡死）」：界外怪朝界外不动（不继续越界、不吸回）、玩家进入界内或怪内侧后每 tick 正常移动（x=10 每 tick +1.153846 → 第 21 tick 入 34）、函数只决定坐标不改 facing/状态机；`docs/verify/line-b/t73-move-speed-rollback.md:97` 与 `docs/impl/line-b-data-ai.md:539`/`line-a-physics.md:410` 同步注明。行为未改（clamp 分支未动）。 |
| **R6-06**（low）helper 硬编码回退常数 | **关闭** | `t73MoveSpeed.test.ts:29-34` `LEGACY_DIVISOR/MIN/MAX` 从 `PROVISIONAL_FALLBACKS['ext:monster.moveSpeed.legacyPerTickDivisor'/'…Min'/'…Max']` 读取，`perTick = clamp(raw / LEGACY_DIVISOR, LEGACY_MIN, LEGACY_MAX)`；下方 69.230769/126/51/0 等显式断言保留（回退表被改动时测试会红，提示同步期望）。 |

### 门禁 / 测试 / 状态（t78 字节，独立重跑）

- 门禁默认：exit **0**、blockers 0、warnings 0、**infos 18**（并行任务 20:23 已把 t73 的 5 个 legacy 键补入证据表 `provisionalFallbacks.entries` 76→81、更新 `mob.move_speed` 条目行号；R6-01 随之关闭；t78 未改门禁/证据表）；`--strict` exit 0；`--demo t49` exit 2、R1+R2 双报、blockers=2、coverage 99.98、t55 PASS；自检 11/11。
- `npx tsc --noEmit` exit 0；`tests/data-pvf` **131/131**（t73MoveSpeed **9/9**）；`tests/battle` **56/56**；`tests/physics` **43/43**；`npm run test:wasm` 5 files/1140 frames/0 diff；`verify-config-fallbacks` **39/39**、`fallback.unregistered-used-keys=[]`。
- **唯一失败（预期）**：`tests/baseline` 13/14 —— **dist-consistency**：t78 改 `monsterAi.ts` 后临时构建产物为 `assets/index-CYiixNLi.js`（727,367 B，sha `8f8c0e111e6509c8…`）与 tracked `dist/`（19:59:32 `index-BotwGUSO.js` 726,996）不一致 → **需 captain 统一重建 tracked dist**（非 t78 缺陷，按约定 t78 未动 dist）；重建后 baseline 应恢复 14/14、`run-acceptance` 15/16→16/16（其余 15 套件含 tsc、acceptance 41、physics 43、data-pvf 131、protocol 61、protocol-ui 32、integration 11、wasm、d1/room02/combat-experience-status/check-map/wiring/门禁/vite 全 PASS）。
- 独立 `run-acceptance`（t78 当前字节）：15/16 suites、332/333、failed=1（仅 dist-consistency）——与自述一致。
- 行为语义未变：独立探针 A12 默认速度 69.23076923076923、legacy 4 键 `fallbackUsed`、6 warnings 与 t73 相同；R6-04 只在 tickHz≠60 时加 1 条告警；`clampMonsterChaseStep`/`clampMonsterMoveToWalkRect`/decide 分支源码未动（t73 首步/不越过/不瞬移语义保持）。

### 结论

- **t78：通过**（R6-02 / R6-03 / R6-04 / R6-05 / R6-06 全部关闭；R6-01 已由并行证据表补登记关闭）。无新增高/中问题；无回归。
- **待 captain**：① 用 t78 最终源码**统一重建 tracked dist**（新 bundle `index-CYiixNLi.js` 727,367 B）并复跑 baseline / run-acceptance（预期 16/16、333/333）；② R6-01 证据表 5 键（并行已补 76→81）复核并归档、重跑门禁 infos 23→18 已确认；③ 结论仍**不写「速度已证正确」**——t73/t78 仅回退旧 Web 显式 provisional 包络（t74 未完成）。
