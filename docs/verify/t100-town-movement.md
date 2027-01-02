# t100 验证记录（城镇移动不消费 DASH：双击/Shift 按 walk 表 143/119/114/95）

- 任务：t100（web-engineer-1；attempt_id `c674dc7e-5a9a-49b1-b043-6c06b6efc51e`）。
- 依据：`docs/reverse/town-movement-input.md`（t93）§5.1 方案 A / §5.3；用户 2027-01-02 03:43 实机反馈「城镇双击方向键 PC 不加速、web 会加速」。
- 写范围：`web-client/src/main.ts`（仅 `stepTown` 的 `isDashing` 一行 + import）、`web-client/src/data/physicsProfile.ts`（新增常量 + 纯函数）、`web-client/tests/battle/t100-town-movement.test.ts`（新）、本报告。未改 walk/dash 表、未改触发/落点/冷却、未改 `dungeonEngine.ts` 与 `input.ts`、未改 profile JSON、未重建/覆盖 tracked dist。

## 1. 方案选择（二选一说明）

任务允许两种做法：① 新增 profile JSON 字段（如 `townDash: false`）并同步 types/JSON/Go 副本/profileData/schema/一致性测试；② 引擎内常量 + 注释引用 t93 证据。

**采用 ②：常量 `TOWN_DASH_ENABLED = false` + 纯函数 `resolveTownDashing({ isMoving, dashHeld, townDashEnabled? })`**，理由：

- 避免跨文件同步（TS 类型 / `src/data/profiles/*.json` / Go 副本 `core/sim/profiles/` / `profileData.ts` / schema / 一致性测试 t84/t15）；这些同步由并行任务（t101 等）占用，跨文件改动风险高。
- t93 §7 明确「城镇为什么禁止 dash」静态无门控分支、机制待 t97 动态校准；当前是**用户实测止血**，不是已证实的 PC 常量。等 t97 证实 PC 城镇可奔跑（或机制确定）后，再把常量（或 `resolveTownDashing` 的 `townDashEnabled`）升级为 profile 开关即可，改动面只在两处。
- `resolveTownDashing` 为纯函数，可单测且可逆：`townDashEnabled: true` 显式 opt-in 即恢复 `isMoving && dashHeld` 语义（测试 T100-MODE 已覆盖）。

## 2. 改动（行号/字节/哈希；2027-01-02 04:37–04:42 快照）

| 文件 | 改动 | 快照 |
|---|---|---|
| `web-client/src/data/physicsProfile.ts` | 在 `computeMoveVelocity` 之后新增 L959-976：`export const TOWN_DASH_ENABLED = false`（L967）+ JSDoc（t93 §5.1 依据、为何是常量而非 profile 字段）+ `export function resolveTownDashing(input: { isMoving: boolean; dashHeld: boolean; townDashEnabled?: boolean }): boolean`（L973-976；`const enabled = input.townDashEnabled ?? TOWN_DASH_ENABLED`（L974）；返回 `enabled && input.isMoving && input.dashHeld`）。 | 68,668 B 04:37:05 `ae33dfe0d2a91db7874873463463f9e17034feb6e35b2b153da985fbccc09ef5`；LF-only 1427 行（原文件 LF，保持一致） |
| `web-client/src/main.ts` | ① L54 追加 import `resolveTownDashing`（来自 `./data/physicsProfile`）；② `stepTown` L2308-2311：原 `const isDashing = isMoving && (mask & INPUT.DASH) !== 0` 替换为注释（t93 §5.1 / 用户实测 / 副本与 input 不动）+ `const isDashing = resolveTownDashing({ isMoving, dashHeld: (mask & INPUT.DASH) !== 0 })`（L2311）。其余未动：`computeMoveVelocity`（L2328，`mode: isDashing ? 'dash' : 'walk'`）、`this.selfDashing = isDashing`（L2319）、1:37 `const syncSpeed = Math.round(Math.hypot(vel.vx, vel.vy))` + `sendTownMove`（L2352-2353）、动画 `const animTime = this.selfDashing ? this.elapsedMs * 1.55 : this.elapsedMs`（L4162）、触发循环 L2357-2364、`getPortalTargetLabel` 等。 | 250,735 B 04:37:11 `302184b2841f8befb7bc6dd953108df79f7ae894974ef2be07ae300c8dae3461`（含并行任务对其它区段的改动；t100 只动上述两处）；CRLF 6230 行、LF-only 0 |
| `web-client/tests/battle/t100-town-movement.test.ts` | 新增 6 个 node:test：T100-MODE / WALK / DOUBLETAP-SHIFT / DIAGONAL / SPEED / ANCHOR（见 §4）。 | 9,843 B 04:38:43 `cf7ceb1a41db85e55eb10e72b124f03bed61d0dcd1fca7725ab139b1194773f1` |
| `docs/verify/t100-town-movement.md` | 本报告。 | — |

未动文件（只读核对）：

- `web-client/src/dungeonEngine.ts`：298,646 B 04:26:31 `6b1b27ca10050a2a78db0ba183754a334614a9beee926c6a4713670fd9d7aa5f`。副本 dash 锚点保持：L2060 `const isDash = !actionWalk && (mask & INPUT.DASH) !== 0`、L2061 `this.pDashing = isDash`、L2068 `: isDash ? 'dash' : 'walk'`、L4626/L5846 `const animClock = this.pDashing ? this.pMotionMs * 1.55 : this.pMotionMs`。
- `web-client/src/input.ts`：9,381 B 03:36:17 `52022749b9e826e42aea8ac1e653a85990492c0180cc9c1a7157fb338d668859`。双击（16 帧窗）/Shift 仍产出 `INPUT.DASH`（L201/L205 `dashLatchedDir`、L220-221 `K.dashKeys.some(...) || this.dashLatchedDir !== 0 → m |= INPUT.DASH`），未删（副本仍用；真实键位/窗口待 t97）。
- `web-client/src/data/profiles/*.json`、Go 副本 `core/sim/profiles/`、`profileData.ts`、schema：**未改**（未新增 profile 字段；`speedRateScale: 0.001` 等原值未动）。
- tracked dist：`web-client/dist/assets/index-CceF_ZJN.js` 736,625 B 22:22:36 `20e40a6f2adbb146822f1531616fb634238da14f88f1ab1587a7106c6f3b00e8` 未重建/未覆盖。

## 3. 行为前后对照（walk / dash / 1:37 speed）

> **口径说明（R13-F3，t107 补充）**：t97 实测的 PC 城镇速度约 **220 px/s 是 640×480 屏幕可见像素**（屏幕位移量出的速度）；本报告里的 **143 / 119 / 95 / 114 等是 `DEFAULT_PHYSICS_PROFILE.movement.walk` 的 EXE 内部常量/单位体系（DNF 世界坐标 px/s）**。二者**不是同一单位体系，不能直接等同或换算**；**143 不是 PC 实测值**。t100 是按用户 03:43 实测「城镇双击方向键 PC 不加速」做的行为止血（城镇改用内部 walk 表、不消费 INPUT.DASH），PC 城镇真实速度与内部常量之间的换算待 t97/后续实机校准。另：本报告 §2 记录的 tracked dist（`index-CceF_ZJN.js` 736,625 B 22:22:36 `20e40a6f…`）为 t100 当时未重建快照；captain 已于 2027-01-02 05:35:11 统一重建为 `dist/assets/index-BlZU7o4C.js` 746,584 B `096e5019448f…`。

profile 表（`DEFAULT_PHYSICS_PROFILE.movement`，t100 未改）：walk `x=143 / xSlant=119 / y=114 / ySlant=95`；dash `x=286 / xSlant=238 / y=136 / ySlant=114`；`airYDivisor=2`、`dashJumpX=286`、`speedRateScale=0.001`。

缩放：`attrScale = moveAttrScale(attr, 0.001)`（attr=1000 → 1.0；attr=850 → 0.85）；`rate0=getMoveSpeedRate(null,0)`、`rate1=getMoveSpeedRate(null,1)` 默认均为 1.0。`vx = dx * baseX * rate0 * attrScale`、`vy = dy * baseY * rate1 * attrScale`（px/s）；60 tick × `dt=1000/60 ms` 总 1000ms → 位移 = 速度值（px）。1:37 `syncSpeed = round(hypot(vx, vy))`（每 12 帧上报一次，L2349-2354 未改）。

| 场景 | 旧（城镇消费 DASH → dash 表） | 新（t100：城镇恒 walk 表） | 说明 |
|---|---|---|---|
| 按住右 attr=1000，60 tick 位移 | 286 px | **143 px** | walk.x |
| 按住右 attr=850，60 tick 位移 | 243.1 px | **121.55 px** | 143×0.85 |
| 双击右 / Shift+右 attr=1000，60 tick | 286 px（dash） | **143 px** | `resolveTownDashing` 恒 false |
| 双击右 / Shift+右 attr=850，60 tick | 243.1 px | **121.55 px** | 同上 |
| 斜向右下 attr=1000，每轴 60 tick | 238 / 114 px | **119 / 95 px** | walk.xSlant / walk.ySlant |
| 斜向右下 attr=850，每轴 60 tick | 238×0.85=202.3 / 114×0.85=96.9 px | **101.15 / 80.75 px** | 119×0.85 / 95×0.85 |
| 1:37 speed attr=1000 直线 | 286 | **143** | round(143) |
| 1:37 speed attr=1000 斜向 | 264（hypot(238,114)=263.894） | **152**（hypot(119,95)=152.269） | round |
| 1:37 speed attr=1000 竖直（↓） | 136 | **114** | walk.y |
| 1:37 speed attr=850 直线 | 243（286×0.85=243.1） | **122**（143×0.85=121.55） | t93 §5.1 例 |
| 1:37 speed attr=850 斜向 | 224（263.894×0.85=224.31） | **129**（152.269×0.85=129.43） | t93 §5.1 例 |
| 1:37 speed attr=850 竖直 | round(136×0.85)=116 | **97**（round(114×0.85=96.9)） | 按实现 round |
| 停止移动（wasMovingLastTick） | sendTownMove(..., 0) | 不变（0） | L2365-2369 未改 |

副本对照（`dungeonEngine` 未改，仅数值回归）：attr=1000 直线 dash 286、斜向 238/114、竖直 136；attr=850 直线 243 / 斜向 224。`computeMoveVelocity(prof, {dx:1,dy:0,mode:'dash'}, 1,1, 1).vx = 286`、斜向 `vx=238, vy=114`（测试 T100-DIAGONAL 断言）。

连带自动收敛（代码未额外改动，均因 `isDashing=false`）：

- `this.selfDashing = isDashing`（L2319）→ false；城镇渲染 `animTime = this.selfDashing ? this.elapsedMs * 1.55 : this.elapsedMs`（L4162）→ 不 ×1.55（动画仍走 `selfMotion='move'`，无 dash 动画选择）。
- `mode: isDashing ? 'dash' : 'walk'`（L2328）→ 恒 `'walk'` → 走 walk 表。
- 1:37 `syncSpeed = Math.round(Math.hypot(vel.vx, vel.vy))`（L2352）→ walk 值（上表）。

## 4. 测试

新增 `web-client/tests/battle/t100-town-movement.test.ts`（6 个 node:test）：复刻 `stepTown` 同一顺序（`resolveTownDashing` → `computeMoveVelocity(mode)` → 积分 60 tick → `round(hypot)`），断言：

1. **T100-MODE**：`TOWN_DASH_ENABLED === false`；默认 `resolveTownDashing` 对 `(isMoving,dashHeld)` 四种组合（含双击/Shift 的 `dashHeld=true`）均 false；`townDashEnabled: true` 显式 opt-in → `isMoving && dashHeld` 为 true、`townDashEnabled: false` 覆盖为 false；walk 表 143/119/114/95 与 dash 表 286/238/136/114 均未改。
2. **T100-WALK**：城镇按住右 60 tick attr=1000 → 143 px（y=0、dashingEver=false、speed 143）；attr=850 → 121.55 px、speed 122。
3. **T100-DOUBLETAP/SHIFT**：`dashHeld=true`（模拟双击 16 帧窗 / Shift）在 attr=1000 与 850 下均 143 / 121.55 px、speed 143 / 122，并非 286 / 243.1。
4. **T100-DIAGONAL**：斜向 attr=1000 → 119/95 px、speed 152；attr=850 → 101.15/80.75 px、speed 129；dash 斜向表仍 238/114、attr=850 dash 直线 243 / 斜向 224（表未改）。
5. **T100-SPEED**：1:37 speed 单 tick 对照：attr=1000 直线 143 / 斜向 152 / 竖直 114；attr=850 直线 122 / 斜向 129 / 竖直 round(96.9)=97。
6. **T100-ANCHOR**（源码锚点）：`main.ts` 含 `const isDashing = resolveTownDashing({ isMoving, dashHeld: (mask & INPUT.DASH) !== 0 })`（L2311）、**不含**旧式 `const isDashing = isMoving && (mask & INPUT.DASH) !== 0`；仍含 `this.selfDashing = isDashing`、`mode: isDashing ? 'dash' : 'walk'`、`const animTime = this.selfDashing ? this.elapsedMs * 1.55 : this.elapsedMs`、`const syncSpeed = Math.round(Math.hypot(vel.vx, vel.vy))`、`computeMoveVelocity(`（MOVE-06 锚点）；`dungeonEngine.ts` 仍含 `const isDash = !actionWalk && (mask & INPUT.DASH) !== 0`、`const mode = this.pz > 0 ? (this.pDashJump ? 'dashJump' : 'air') : isDash ? 'dash' : 'walk'`、`this.pDashing = isDash`、`const animClock = this.pDashing ? this.pMotionMs * 1.55 : this.pMotionMs`；`input.ts` 仍含 `m |= INPUT.DASH`、`K.dashKeys.some(`、`this.dashLatchedDir = 1` / `= -1`。

| 测试命令（cwd=`web-client`） | 结果 |
|---|---|
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t100-town-movement.test.ts` | **6/6 pass**（04:38:57 复跑） |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | **95/95 pass**（含 t100 6 个；旧 89） |
| `node --experimental-transform-types --test tests/data-pvf/*.test.ts` | 152/152 pass |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts` | 47/47 pass |
| `node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts` | 11/11 pass |
| `node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts` | 41/41 pass；含 **MOVE-06**（main/dungeonEngine 均调用 `computeMoveVelocity`） |
| `npm run test:wasm` | ALL WASM GOLDEN PASSED：5 files / 1140 frames / 100% bit-exact |
| `npx tsc --noEmit` | exit 0 |

## 5. 门禁（cwd=仓库根；2027-01-02 04:39–04:42 快照）

| 命令 | 结果 |
|---|---|
| `node web-client/scripts/audit/scan-unverified-semantics.mjs --out web-client/scripts/audit/reports/unverified-semantics-report.json --quiet` | exit 0；summary `blockers:0, warnings:0, infos:50, consumedSemantics:107, fallbacks:132, fallbackConsumed:40, codeMagic:913, commentMagic:425, ignoredHits:457` |
| 同上 `--strict --quiet` | exit 0（blockers 0 / warnings 0） |
| `node web-client/scripts/audit/scan-behavior-drift.mjs --out web-client/scripts/audit/reports/behavior-drift-report.json --quiet` | exit 0 |
| 同上 `--strict --quiet` | exit 0 |
| 行为门禁 `--demo t48 --quiet` | exit 2（期望：旧反例仍被拦） |
| 主门禁 `--demo t49 --quiet` | exit 2（期望） |
| `node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs` | 21/21 pass |
| 临时 outDir 构建 `npm run build -- --outDir %TEMP%\t100-dist-check --emptyOutDir`（cwd=web-client） | exit 0（`✓ built in 1.46s`）；tracked dist 未动 |

## 6. 遗留 / 边界

- **副本双击 / Shift 的真实键位与窗口**：`input.ts` 双击 16 帧窗 / `dashKeys` 是否与 PC 一致，静态未定位，待 t97 动态实测；t100 按任务要求未删、未改 `input.ts`。
- **城镇为何不 dash 的机制**：t93 §7 定级「不确定」——可能是输入层在城镇不触发或上层状态机限制；t100 是依用户实测的行为止血（不消费 INPUT.DASH），未声称还原 PC 内部机制。
- **若 t97 证实 PC 城镇可奔跑**：把 `TOWN_DASH_ENABLED` 或 `resolveTownDashing` 的 `townDashEnabled` 升级为 profile 开关（届时需按 t84/t15 约束同步 types/JSON/Go 副本/profileData/schema/一致性测试）。
- 城镇动画：`selfDashing=false` 时 `selfMotion` 仍为 `'move'`、`animTime` 不 ×1.55；dash 动画帧本身未在城镇选择（t93 §5.1：dash 动画选择 `selfMotion` 仍为 `'move'`，未改）。
- 未改：walk/dash 表、`getMoveSpeedRate` / `moveAttrScale` 公式、触发/落点/冷却、`dungeonEngine.ts`、`input.ts`、profile JSON、Java/Go、dist。
- 并行任务（t97/t101 等）持续改 `main.ts`/`dungeonEngine.ts`/`physicsProfile.ts` 其它区段；本轮验证快照见各节时间/哈希。tracked dist 仍为 `index-CceF_ZJN.js` 736,625 B 22:22:36 `20e40a6f…`，待 captain 统一重建；`run-acceptance` 的 baseline golden 若在此前运行会因 dist 未重建为 13/14（预期，非 t100 引起）。
