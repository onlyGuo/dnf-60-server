# 独立验证报告 A：改造线 A（移动 / 物理 / 受击 / 判定与确定性内核）

- 任务：t14（verification，独立验证改造线 A，依赖 t12）
- 验证者角色：verifier（与实现成员 t12/web-engineer-1 不重合；只读产品源码，未修改 `web-client/src`、`web-client/core`、`src/main/java`、`web-client/tests`）
- 验证时间：2027-01-01 03:38–03:52（Asia/Shanghai）
- 仓库：`F:\Project\IdeaProject\dnf-60-server`，HEAD `c25029d`（工作区含 t12 与其他并行线的未提交改动）
- 结论：**核心验收通过（tsc / build / test:wasm 均 exit 0；golden 4 文件 900 帧 0 diff 双内核复核；公式与数据来源逐项对拍 93 项通过；/webplay/ HTTP 13/13 + 真实浏览器加载通过）**；同时发现 1 项中等级实现缺口（**G1：Go 内核起身无敌未拦截命中**，已动态复现，非本次改动引入，但 t12 文档与 golden 未覆盖）与 4 项低等级观察项。无阻断性失败；建议 G1 修复后补 golden 用例，其余为文档/产物一致性修正。

---

## 1. 验收结论总表

| # | 验收标准（契约） | 结论 | 关键证据 |
|---|---|---|---|
| 1 | 执行 `tsc --noEmit`、`npm run build`、`npm run test:wasm` 并记录退出码与摘要 | **通过** | 三者 exit 0；见 §3.1–3.3、`evidence/tsc-exit.txt`、`evidence/build-exit.txt`、`evidence/test-wasm-exit.txt` |
| 2 | golden 4 文件 900 帧 0 diff | **通过** | `npm run test:wasm` 4 files/900 frames/0 diff；出厂 `diff_runner.exe` 与独立重编 `diff_runner.rebuilt.exe` 同样 4/900/0；独立重生成 golden 与仓库行尾归一后逐字节一致；见 §3.3、§3.5、`evidence/golden-audit.log` |
| 3 | 核对速度/重力/硬直/击退/反弹/判定实现与真实数据文档一致且来源可追溯 | **主项通过，附带 G1（中等级）** | TS 67 项 + Go wasm 26 项公式探针全过；逐项来源见 §4、§5；G1 见 §9.1 |
| 4 | 核对版本配置与无硬编码 A12 值 | **通过（附 3 条低等级观察）** | profile 与 t6 示例档案字节一致、src/core 字节一致；ch12→exact、ch5→pvf-only（不套 A12）、未知→rejected 均实测；线 A 物理路径零旧近似残留；遗留与接线见 §6、§9.2–9.3 |
| 5 | 对 /webplay/ 加载给出实测结果或如实阻塞说明 | **通过（实测）** | HTTP 冒烟 13/13；真实 headless Chrome 约 14.3s 到达登录界面，webgl2=true、hasDnfCore=true、exceptions/consoleErrors/failedRequests/httpErrors 全 0；截图 `evidence/webplay-load.png`；见 §8 |
| 6 | 失败项给出复现命令与根因线索 | **通过（已给出）** | G1 复现：`node scripts/line-a/invuln-probe.mjs`（exit 2）→ 第 183 帧起身，第 189 帧命中 hp 802→715；见 §9.1 |

结构化字段（与任务契约同序）：

- `acceptanceResults`：6 项均 `passed`（第 3 项 evidence 内注明附带 G1；第 4 项注明观察项）。
- `commandsRun`：`cd web-client; npx tsc --noEmit`（exit 0）、`cd web-client; npm run build`（exit 0）、`cd web-client; npm run test:wasm`（exit 0）。

---

## 2. 验证范围、环境与方法

- 只读核对对象（t12 交付，见 `docs/impl/line-a-physics.md` §2）：
  - 新增：`web-client/src/data/physicsProfile.ts`、`web-client/src/data/profileData.ts`、`web-client/src/data/profiles/{ch12.profile.json,ch5.profile.json,ch12.lineA.json}`、`web-client/core/sim/{profile.go,physics_probe.go}`、`web-client/core/sim/profiles/{ch12.profile.json,ch12.lineA.json}`、`web-client/tests/physics/*`、`web-client/tests/golden/legacy/04_hit_hitstop_juggle.pre-t12.jsonl`。
  - 修改：`web-client/src/{dungeonEngine.ts,main.ts,input.ts,types.ts}`、`web-client/core/sim/sim.go`、`web-client/core/cmd/{golden,wasm}/main.go`、`web-client/core/{golden.exe,diff_runner.exe}`、`web-client/public/wasm/core.wasm`、`web-client/dist/**`、`web-client/tests/golden/04_hit_hitstop_juggle.jsonl`、`web-client/tests/baseline/golden-fixtures.test.mjs`（captain 授权）。
- 工作区现状说明：`git status` 同时含其他并行线（线 B / 协议 / 协议 UI）的未提交改动（`src/a12Client.ts`、`src/pvfCatalog.ts`、`src/pvfFormat.ts`、`src/pvfWorker.ts`、`tsconfig.json`、`src/data-pvf/**`、`src/protocol/**`、`src/protocol-ui/**` 等）。这些文件参与 `tsc` 与 `build`，但不属于线 A；本报告对线 A 的判定只基于线 A 文件与独立脚本。`npm run build` 产出 30 modules（t9 基线时为 16），差异来自并行线代码进入 bundle；本次 build 与 t12 在 03:39 前的 dist 产物（`index-BofeWPuO.js`、`pvfWorker-CEZj4cPo.js`）一致。
- 工具链：Node v24.14.0 / npm 11.9.0；Go `D:\application\go\bin\go.exe` go1.27.5 windows/amd64；vite 6.4.6；headless Chrome（经 `scripts/browser-smoke.mjs` 自动探测）。
- 验证脚本（本任务新增，均在允许写范围 `web-client/scripts/line-a/**`）：
  - `physics-probe.mjs`：加载 `public/wasm/core.wasm`，调用 Go 侧 `physicsProbe`，以真实 `src/data/profiles/*.json` 复算 26 项 PC 公式；
  - `ts-profile-probe.mjs`（配 `ts-resolve-hook.mjs`）：直接导入 `src/data/physicsProfile.ts`，测 TS 纯函数/版本加载/判定辅助 67 项；
  - `golden-audit.mjs`：独立复算 golden 指标（不复用 `scripts/lib/golden-metrics.mjs`，仅交叉对照）、与 HEAD/legacy 比对；
  - `invuln-probe.mjs`：Go 内核起身无敌动态探针（发现 G1）。
- 报告与证据目录：`docs/verify/line-a/report.md`、`docs/verify/line-a/evidence/**`（含日志、JSON、截图、重建产物）。上述写入均在任务写范围内。

---

## 3. 逐条命令、退出码与输出摘要

### 3.1 `npm ci`

```
cd web-client; npm ci --no-audit --no-fund
→ exit 0；added 15 packages in 5s（stderr: npm warn Unknown user config "electron_mirror"）
```

证据：`evidence/npm-ci.log`。与 t9 的 EBUSY 坑一致：本次顺序执行，未与 tsc/build 并行，一次成功。

### 3.2 `npx tsc --noEmit`

```
cd web-client; npx tsc --noEmit
→ exit 0；elapsed 3.67s；无诊断输出（仅 npm 无关 warn）
```

证据：`evidence/tsc.log`（仅 1 行无关 npm warn，无 TypeScript 诊断）、`evidence/tsc-exit.txt`。

### 3.3 `npm run build`

```
cd web-client; npm run build
→ exit 0；elapsed 2.78s；vite v6.4.6 building for production… 30 modules transformed
dist/index.html                5.06 kB (gzip 1.90)
dist/assets/pvfWorker-CEZj4cPo.js 58.08 kB
dist/assets/index-CoKsg9pB.css    5.04 kB
dist/assets/index-BofeWPuO.js   477.18 kB (gzip 143.32)
✓ built in 1.28s
```

- 构建后 `dist` 与仓库当前已重建产物一致（`index-BofeWPuO.js`、`pvfWorker-CEZj4cPo.js`；旧 hash `index-B-xcyYiT.js`、`pvfWorker-C3QyqKSe.js` 在 HEAD 中已被 t12 标记删除）。
- `git -c core.whitespace=cr-at-eol diff --ignore-cr-at-eol -- web-client/dist` 仅有：index.html 入口 hash 行（`index-B-xcyYiT.js`→`index-BofeWPuO.js`）与 wasm（5010497→5123714 字节）；无其它语义差异。Windows 下 Vite 重写行尾是已知坑（`docs/test/baseline.md` §9），不影响内容。**本次 build 只改 `web-client/dist`（验收命令要求的产物重建），未改 `src`/`tests`。**

### 3.4 `npm run test:wasm`

```
cd web-client; npm run test:wasm       # node tools/wasm_diff_runner.mjs
→ exit 0；elapsed 1.01s
PASS WASM 01_move_dash_turn.jsonl (240 frames, 0 diff)
PASS WASM 02_jump_air.jsonl (180 frames, 0 diff)
PASS WASM 03_combo_buffer_cancel.jsonl (180 frames, 0 diff)
PASS WASM 04_hit_hitstop_juggle.jsonl (300 frames, 0 diff)
ALL WASM GOLDEN PASSED: 4 files, 900 frames, 100% bit-exact vs native
```

证据：`evidence/test-wasm.log`、`evidence/test-wasm-exit.txt`。**4 文件 / 900 帧 / 0 diff**。

### 3.5 交叉复核（独立、非契约必需）

| 检查 | 命令（概要） | 退出码 | 结果摘要 | 证据 |
|---|---|---|---|---|
| 出厂 native `diff_runner.exe` | `cd web-client/core; .\diff_runner.exe ..\tests\core.json ..\tests\golden` | 0 | 4 files/900 frames/0 diff，`100% bit-exact` | `evidence/native-diff-runner.log` |
| Go wasm 源码一致性 | `go build -o <ev>/rebuild/core.rebuilt.wasm ./cmd/wasm`（GOOS=js GOARCH=wasm） | 0 | 重编 SHA-256 `39b55233583ba5b8f75be12038f690ce287dbd7d909eb404165da9ad109e5409` = `public/wasm/core.wasm` = `dist/wasm/core.wasm`（5,123,714 字节）——**字节完全一致** | §7、`evidence/rebuild/` |
| Go native 重建 | `go build -o <ev>/rebuild/golden.rebuilt.exe ./cmd/golden` 等 | 0 | 重编 exe 与出厂 exe 仅 38 字节不同（全部位于 0x610–0x638 的 Go buildid，contentID 后半相同）；重编两次哈希稳定；重编 `diff_runner.rebuilt.exe` 对拍 4/900/0；重编 `golden.rebuilt.exe` 重生成 4 个 golden 与仓库行尾归一后逐字节一致 | §7.3、`evidence/rebuild/*.log` |
| golden 独立审计 | `node scripts/line-a/golden-audit.mjs --json …` | 0 | 15/15 项 04 指标复算一致；01/02/03 与 HEAD 行尾归一后逐字节一致；04 与 legacy 不同（预期重录）；帧号连续 900 | `evidence/golden-audit.json`、`evidence/golden-audit.log` |
| Go 物理探针 | `node scripts/line-a/physics-probe.mjs --json …` | 0 | 26/26 PASS（见 §4/§5） | `evidence/physics-probe.json` |
| TS 物理/版本/判定探针 | `node --experimental-transform-types --import ./scripts/line-a/ts-resolve-hook.mjs scripts/line-a/ts-profile-probe.mjs --json …` | 0 | 67/67 PASS（见 §4/§5/§6） | `evidence/ts-profile-probe.json` |
| t12 自带 physics 测试 | `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/physics.test.ts tests/physics/wasm-crosscheck.test.ts` | 0 | tests 23 / pass 23 / fail 0（21 单测 + 2 跨内核对拍；只读复核） | `evidence/physics-tests.log` |
| baseline 夹具 | `node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs` | 0 | tests 13 / pass 13 / fail 0（只读复核） | `evidence/baseline-fixtures.log` |
| Go 起身无敌探针 | `node scripts/line-a/invuln-probe.mjs --json …` | **2（GAP）** | 第 183 帧石像起身 hp=802，第 189 帧（仅 6 tick 后，30 tick 无敌窗内）被 attack1 命中 hp 802→715 → **Go 内核起身无敌不生效** | `evidence/invuln-probe.log`、`.json` |
| HTTP 冒烟 | `node scripts/http-smoke.mjs --base http://127.0.0.1:8080 --json …` | 0 | 13/13 PASS | `evidence/http-smoke.log`、`.json` |
| 浏览器冒烟 | `node scripts/browser-smoke.mjs --url http://127.0.0.1:8080/webplay/ --timeout-ms 180000 --report … --screenshot …` | 0 | ok=true、booted=true、约 14.3s 到达登录界面（详见 §8） | `evidence/browser-smoke.json`、`evidence/webplay-load.png` |

> 说明：`invuln-probe.mjs` 的 exit 2 是「发现 G1」的设计信号，不是命令本身崩溃；其余全部 exit 0。

---

## 4. 常量 / 公式来源核对（可追溯性）

数据来源链：t6 版本档案（`docs/design/examples/a12-baseline.profile.json`、`a5-draft.profile.json`，65 条 provenance）→ 拷入 `web-client/src/data/profiles/` 与 `web-client/core/sim/profiles/`（两处**字节一致**，且与 t6 examples 文件**字节一致**，本验证用 SHA-256 实测）→ TS `physicsProfile.ts`（经 `profileData.ts` 机械副本）与 Go `profile.go`（`go:embed`）共同消费。公式实证来源：`docs/reverse/motion-physics.md`（t1）、`docs/reverse/combat-skill-damage.md`（t2）、t4 阻塞记录、`docs/compare/web-vs-pc.md`（t10）。

### 4.1 移动 / 缩放

| 项 | profile 值 | 实证来源（t1 §） | TS 消费点 | Go 消费点 | 独立探针结果 |
|---|---|---|---|---|---|
| walk x / xSlant / y / ySlant | 143 / 119 / 114 / 95 | §1.1 浮点常量 `flt_10D65C0/C4/B8/BC`；§1.2 立即数 `0x509335…`；§2.2 | `physicsProfile.ts` `computeMoveVelocity`；`main.ts:2020-2027`（城镇）、`dungeonEngine.ts:1244-1253`（副本） | `profile.go` `ComputeMoveVelocity`；`sim.go` §`stepPlayer` | `move walk right`=143/0；`walk slant`=119/95；`walk down`=0/114 ✔ |
| dash x / xSlant / y / ySlant | 286 / 238 / 136 / 114 | §1.2 `0x7D0423…`；§2.2 `sub_7D01B0` | 同上 | 同上 | `dash right`=286/0；`dash slant`=238/-114 ✔ |
| air（普通跳） | X=walk 表不折半；Y=floor(walk.y/2)=57，slant 47 | §3.1 `0x5095CF–0x50967B`（`sar eax,1`，X 不变） | `computeMoveVelocity` `'air'` | `ComputeMoveVelocity` `"air"` | `air right`=143/0；`air slant`=119/47 ✔ |
| dashJump | X=286，Y=0 | §3.2 `0x509497/0x50949C` `push 0x11E`、Y=0 | `computeMoveVelocity` `'dashJump'`；`dungeonEngine.ts:1161` `pDashJump` | `ComputeMoveVelocity` `"dashJump"`；`sim.go:558-562` | `dashJump`=286/0 ✔ |
| 层 A `getMoveSpeedRate` | 1.0 + Σ slots[0..24]，**不 clamp** | §2.1 `0x51B3E0`（25 槽）；`flt_10C8D88=1.0` 仅基类桩 | `physicsProfile.ts:414-424`；`main.ts:2023-2024`、`dungeonEngine.ts:1248-1249` 传 `null`→1.0 | `profile.go:458-473` | 25×0.01→1.25；25×0.2→6.0，**未截断到 speedRateMax=1.0** ✔ |
| 层 B 属性千分比 | scale=0.001（850→0.85）；attr<=0→1.0 | §2.1 `setMoveDir 0x505580`、`flt_10C4BB8` | `physicsProfile.ts:430-433`；`main.ts:305` 初值 0；`main.ts:857` 取服务端属性原值 | `MoveAttrScale`；`sim.go:530`（golden 固定 1.0，已注明） | attr 850→0.85 → walk 121.55；attr 0→1.0 ✔ |
| 单位与积分 | px/s × dt（1/60） | t12 定稿约定；t4 待校准积分次序（§9.5） | `dungeonEngine.ts:1150-1172`；`main.ts:2021-2027` | `sim.go:566-568` 半隐式 Euler | 两内核同序；TS 跳跃峰 58.083 与 golden 02 一致（t12 记录；本轮 test:wasm 通过） |

旧近似清理（线 A 物理路径）：在 `dungeonEngine.ts` / `main.ts` / `input.ts` / `sim.go` 中检索 `/85`、`clamp(attr…`、`ExeWalk/ExeDash/ExeHit/ExeKnockback/ExeStandUp/ExeHitstop`、`×3.6`、`1.58`、`0.32`/`0.28`、`520 - recov*0.22`、`weightScale`、`2.5/1.65/2.35/4.3/4.1/1.55/2.45` 等——命中项全部为**注释**（声明作废/来源说明）或图形颜色数值，物理代码无残留。`sim.go` 顶部旧 `Gravity/Exe*` 常量已删除；`profile.go` 中仅剩 `groundBounce.factor`/`threshold` 的默认 0.32/-180（仅 `enabled=true` 时生效，A12 默认 false，属文档化 provisional 默认）。

### 4.2 重力与跳跃

| 项 | 值 | 状态 | 来源 | 验证 |
|---|---|---|---|---|
| gravity | 1500 px/s²（Z 轴向下） | 静态实证 | t1 §4.1（`0x6ED352/0x6EE2C3/0x6FA932` `setAccel(2,-1500)`） | 探针 `integrateVertical(0,430,1500,1/60)` → z=6.75, vz=405 ✔；golden 04 `maxGZ=27.5`（300 px/s 半隐式峰）✔ |
| 起跳 vz | 来自 PVF `[jump power]`=430（`core.json` swordman.jumpPower=430）；缺省 fallback 430 | **provisional，未取得原版实测（t4 阻塞）** | t1 §3.3：`.tvmp sub_1FB4D77` 不可读；430 是否直接等于 vz 未证实 | `profileData.ts`/`physicsProfile.ts` 标 `provisional`，lineA JSON `jumpVzFallbackPxPerSec.provisional=true`；`dungeonEngine.ts:1158-1159` `jumpVzFromPvf && jp>0 ? jp : fallback`；`sim.go:200-204` 同 |
| 积分次序/步长 | 半隐式 Euler，60Hz | 待 t4 校准（文档已注明） | t12 约定；两内核一致 | TS 探针 `integrateVertical` 与 Go 探针一致；golden 02/04 通过 |

### 4.3 受击（`sub_5062F0`，0x5062F0）

| 项 | 值 / 公式 | 来源 | 验证（TS 与 Go 探针均通过） |
|---|---|---|---|
| s | `v2[4] * 0.01`；A12 无 PVF 实证字段 → `hitStopRaw` | t1 §5.1–5.2；t2 §2.2（`.atk` 无 hit stop）；lineA.json `hitStopRaw.value=60, uncertain=true`（**provisional/工具默认**） | `s=0.6` |
| reaction=1（`damage`） | speed=800，delay=trunc(s×333)=199ms，accel=trunc(-1000×800/199)=-4020 | §5.2；`knockbackHeavy=800`、`hitstopScaleMs=333`、`knockbackDecelPerMs=1000` 入 profile | `800/199/-4020` ✔ |
| reaction=2（`down`） | speed=400，delay=199ms，accel=-2010 | §5.2 | `400/199/-2010` ✔ |
| else 分支 | base 400/150；`v2[3]!=0`→0/0；`v2[2]==-1`→0/30ms；`v2[6]!=0`→显式延迟覆盖；否则插值 `(rmax-rec)*(dmax-dmin)/max(rmax,1)`，`interpDelay=trunc((dmin+interp)*s)`，`delay=min(150, interpDelay)` | §5.2；`delayMin/Max`、`recoveryMax` 来自 `etcparameter.etc`（profile，PvE 2000/500/0；PvP 3000/500/0 标 provisional） | rec=250 → 400/150；rec=2000 → 400/0/0；forceZeroMove→0/0；marker −1→0/30；explicit 77→77；reaction=3 → else+warning ✔ |
| decaySwitch | `CSafeInt(this+0x2494)!=0` 才启用位移/减速 | lineA.json `decaySwitch.value=true`（语义未确认，PvE 默认开） | TS `else rec=250` accel=-2666 = trunc(-400000/150) ✔ |
| hitstop（独立顿帧） | `hitstop.ticks=0` | **未定位（provisional）**；旧 4/4/7、2 tick 均无出处已删 | golden 04 `hitstopFrames=[]`；非零仅经 profile 启用（单测 t12 覆盖；本次未改） |
| 浮空初速 | `vz = [lift up] × liftUpVz.scale(1.0 provisional)`；Go golden 用 `.atk [lift up]=300` → 峰 27.5；TS 技能表 `launchVz` 仍 px/tick ×tickHz（技能数据化归线 B） | t1 §6.1（`.tvmp` 不可读）；t12 定稿 | `maxGZ=27.5` ✔；`liftUpVz(P,300)=300` ✔ |
| X 轴反弹 | `trunc(vx × -0.2)`，向零截断 | t1 §7 `0x5075B8`（`0x99999999`/`sar`） | 400→−80、−400→80、333→−66 ✔；golden 04 落地帧 141：`vx 63.884 → −11`（当帧先按空中摩擦 ×0.92 → 58.77，`trunc(58.77×−0.2)=−11`，与 Go 步序一致） |
| Z 轴落地弹跳 | 默认禁用（`groundBounce.enabled=false`）；旧 0.32/0.28 作废 | t1 §7 仅 X 轴证据 | golden 04 无 Z 弹跳；TS/Go 仅在显式开启时执行 |
| 水平反弹触发条件 | 以「浮空落地」与「撞世界/房间 X 边界」近似 | **provisional**（`phys+0xDC==4`、`this+0x22F0` 未完全定位） | 已在 lineA.json 标 `provisional:true`；代码注释注明 |
| 位移积分 | Go：`X += VX*dt`；Grounded 时线性减速（跨零归零）；空中 `×HitGroundFriction(0.92)`；倒地 `×DownFriction(0.82)`；TS 同序（`stepMonsters`） | t1 §5.2 `0x5064AF`；lineA `downFriction=0.82`/`hitGroundedFriction=0.92`（provisional） | golden 04 击退滑行轨迹（79→97→118 命中后位移）与指标复算一致；TS/Go 探针一致 |
| 起身无敌 | `standUpInvincibleMs.pve=500`→round(500/16.667)=30 tick；pvp=700→42 tick（provisional） | `etcparameter.etc` 第 57 行（t6 provenance） | 探针 `invuln pve=30`、`pvp=42` ✔；**但 Go 内核未在命中判定消费 `InvulnTicks` → G1（§9.1）**；TS `damageSingleMonster` 有 `if (mob.invulnMs>0) return` |
| 倒地 tick | `downTicks=42`（provisional 旧值） | lineA.json；旧 42/48 无出处统一 | golden 04：118 命中→183 起身（65 tick ≈ 击退/浮空/落地 + 42 tick）✔ |

### 4.4 命中判定（3D AABB 与 `.ani` 帧框）

| 项 | 实现 | 来源/状态 | 验证 |
|---|---|---|---|
| `boxesOverlap` / Go `Rect3D.Overlaps` | 严格不等 3D AABB（边界相接不算命中） | t1 §8.2；两内核同语义 | TS 探针：相接=false、轻重叠=true、Z 不重叠=false ✔ |
| `boxToWorld` / Go `activeAttackBox` | `worldX = round(x) ± bx.x`（面左镜像 `x-(bx.x+w)`），`worldY=round(y)+y`，`worldZ=round(z)+z` | t1 §8.2 | TS 探针 facing+1/facing−1 与文档数值一致 ✔ |
| `.ani` 0x0F 帧框 | Go：优先当前帧 `AttackBoxes[0]`；attack1/2 帧 2..5 用 profile fallback；TS：`stepMeleeFrameHit` 用 `sampleFrameBoxes`（按 `delay_ms` 累计，非循环停末帧）+ `sampleFrameBoxes` 纯函数 | t2 §4；`attack3` 帧 2/3 为 PVF 实测 | 用 `tests/core.json` 实测：attack3 帧2 `{x:-32,y:-13,z:0,w:179,h:26,d:94}`、帧3 `{x:15,y:-13,z:1,w:137,h:26,d:138}` ✔；attack1/2 `.ani` 无 attackBoxes（走 fallback）✔；fallback `{x:16,y:-16,z:0,w:112,h:32,d:92}` ✔ |
| 受击盒 hurtbox | TS `mobHurtBox`：宽取 `.mob width` 与 profile 缺省（min 44）、高 default 76 / down 28；`playerHurtBox` 22/16/92（`.chr width` 接入为后续）。Go `hurtBox` 用 profile（mob 22/16/76；down 28；player 22/16/92） | profile lineA.hitboxes（provisional，来源注释完整） | TS 探针 `makeHurtBox`/defaults ✔；Go 探针 peak 与 golden 04 一致 |
| TS 玩家普攻 | `performNormalAttack` → `activeAction.melee` → `stepActiveSkillAction` → `stepMeleeFrameHit`（仅剑士；枪手仍弹道）；每目标一次 `melee.hitMobs`；`hitstop.ticks>0` 时设置 `hitstopTicks` | t12 文档 §5/§8 | 代码核对：`dungeonEngine.ts:1563-1575`（melee 构建）、`:2241`+`:2259`（调用）、`:3324-3377`（实现）；旧「按键当帧一次性 2D 矩形」已删 |
| 怪物攻击玩家 | `mobAtkBox`（reach×34，Z 0..mobHurtHeightDefault）与 `playerHurtBox()` 3D 相交；`reach=72/180` 仍为旧常数（线 B B-4） | t12 §5；已知边界 | 代码 `dungeonEngine.ts:3578-3593` ✔ |
| Go 命中判定 | `atkBox.Overlaps(hurt)` → `applyPlayerHit`；`AttackHitMask` 单次去重 | t12 §5/§7 | golden 04 命中帧 79/97/118、combo 3 ✔ |

### 4.5 写范围外的历史遗留（非线 A 失败项，如实记录）

- `dungeonEngine.ts` 中仍为旧硬编码、t12 文档 §9 已声明的待办（属线 B/技能数据化）：怪物 `reach 72/180`、`atkRange 160/62`、`attackDelayMs ?? 1300`、`stateMs>=520`、`moveSpeed/260`、暴击 `0.28`、技能倍率 `1.65+0.13L`、技能 `launchVz` px/tick（`4.4`→×tickHz）等；`p.vz -= 0.42`（手雷弹道，非角色物理）、`m.hitstunMs || 320` 兜底、`mob.def?.hitRecovery ?? 500` 兜底。
- `input.ts` 键位/双击窗口已可注入（`setKeyConfig`，默认与旧行为一致；`dashTapWindowFrames=16`），但键位仍是旧 TS 默认，不是 PC 实证（MOVE-07 待 t4）；已标 provisional。

---

## 5. 独立探针逐项结果（全部来自本轮实测）

### 5.1 Go wasm `physicsProbe`（`evidence/physics-probe.log`，26/26 PASS）

- 受击：reaction1 `800/199/-4020`；reaction2 `400/199/-2010`；else rec=250 `400/150`；rec=2000 `400/0/0`；forceZeroMove `0/0/else-zero`；marker −1 `0/30/else-minus1`；explicit 77→77；reaction=3→`else-base`+warning。
- 移动：walk 143/0；slant 119/95；down 0/114；dash 286/0；dash slant 238/−114；air 143/0；air slant 119/47；dashJump 286/0；attr 850×0.001→walk 121.55。
- 反弹：400→−80；−400→80；333→−66。
- 缩放：rate 25 槽 0.01→1.25；25 槽 0.2→6.0（**不 clamp**）；attr=0.85。
- 无敌 tick：pve=30；pvp=42。
- 版本：`ch5 engine=null` → probe 返回 error（**不套用 A12**）。

### 5.2 TS `physicsProfile.ts`（`evidence/ts-profile-probe.log`，67/67 PASS）

- 版本加载：`loadPhysicsProfileDetailed('ch12')` → exact/ch12；`('ch5')` → profile=null、mode=`pvf-only`；`('a12')` → null、mode=`rejected`；`loadPhysicsProfile('ch5')===null`。
- profile 值与 t6 JSON 逐字段一致（walk/dash/airYDivisor/dashJumpX/speedRateScale/gravity/jumpVzFromPvf/hit 全段）；lineA provisional 标注正确（hitStopRaw 60 uncertain、hitstop 0、liftUp 1.0 provisional、groundBounce false、jumpVzFallback 430 provisional）。
- 移动/受击/反弹/积分/无敌/`liftUpVz` 数值全部与文档一致（同 §5.1 + `integrateKnockbackVx(800,-4020,1/60)→733`、`integrateVertical(0,430,1500,1/60)→z=6.75,vz=405`）。
- 判定辅助：`boxesOverlap` 严格不等；`boxToWorld` 正/负 facing 镜像；`makeHurtBox`；`sampleFrameBoxes` 对 `core.json` attack3 帧 2/3 的 0x0F 框数值（`{-32,-13,0,179,26,94}` / `{15,-13,1,137,26,138}`）；attack1/2 无帧框；profile fallback 与 hurtbox 默认 [22,16,76,28]。
- lineA 缺失场景：仍可解析但 `warnings` 非空（hitStopRaw 60 告警）；engine 缺字段 → profile=null、mode=`pvf-only`（不静默回退 A12）。

### 5.3 golden 独立审计（`evidence/golden-audit.log`）

- 4 文件 900 帧，帧号 1..N 连续；
- 04 指标 15 项全对：`hpDropFrames=[79,97,118]`、`hpDrops=1109/989/802`、`hitstopFrames=[]`、`maxGoblinHitstun=12`、`maxGZ=27.5`、`finalPlayerXf=532.441`、`finalGoblinXf=762.671`、`finalGoblinHp=802`、`finalGoblinState=idle`、`finalPlayerState=idle`、`inputMasks=[0,2,32]`、`comboMax=3`、`states=[idle,walk,dash,attack1,attack2,attack3]`、`anims=[stay,move,dash,attack1,attack2,attack3]`、`goblinStates=[idle,hit,down]`；
- 01/02/03 与 HEAD 版本（`git show HEAD:web-client/tests/golden/…`）行尾归一后**逐字节一致**；04 与 `tests/golden/legacy/04_hit_hitstop_juggle.pre-t12.jsonl` 不同（captain 授权的重录，legacy 存档保留）；
- 落地帧 141（`vx 63.884 → −11`，见 §4.3）；起身帧 183。

---

## 6. 版本配置与无硬编码 A12 值

### 6.1 数据与版本（实测）

- `web-client/src/data/profiles/ch12.profile.json`、`web-client/core/sim/profiles/ch12.profile.json`、`docs/design/examples/a12-baseline.profile.json` 三者 SHA-256 相同；`ch12.lineA.json` src/core 字节一致；`ch5.profile.json` 与 `a5-draft.profile.json` 字节一致且 `engine=null`。
- TS：`loadPhysicsProfileDetailed('ch12'|'ch5'|'a12')` 行为符合 §5.2；Go wasm：`DnfCore.init(coreJson, profileJson?, lineAJson?)` 传 ch5 → `{ok:false, mode:'pvf-only', error:…}`（t12 自带跨内核测试 `wasm-crosscheck` 覆盖 `init` 注入 ch5 draft；本轮该测试通过）。
- 运行时默认：`DnfWebApp.physicsProfile = DEFAULT_PHYSICS_PROFILE`（模块初始化时由 ch12 profile + ch12.lineA 解析，见 `main.ts:256`、`physicsProfile.ts:387-391`）；`setPhysicsProfile(profile)` 供 t20/t24 注入（`main.ts:259-262`，同时更新 `dungeon`）。

### 6.2 硬编码审计

- **线 A 物理/受击/判定公式数值**：全部经 profile 读取。TS 检索（`dungeonEngine.ts` 1100–3640 行、`main.ts` 城镇移动、`physicsProfile.ts`）与 Go（`sim.go`、`profile.go`）中无旧近似/旧速度/旧重力/旧硬直残留（命中项均为注释或图形数值）；`speedRateMax` 在 TS/Go 中均**未用于 clamp**（探针 6.0 不截断）。
- **公式内立即数**（`base=150`、`marker −1 → 30ms` 等）仍以字面量写在两内核的 `computeHitReaction` 中：它们来自 t1 §1.2/§5.2 的机器码立即数（`0x506371 mov edi,0x1e`、`0x50637E mov edi,0x96`），不是可配置的 etc 参数；t6 schema 的 `engine.hit` 也无对应字段。属公式常量而非 A12 版本值，两内核一致、探针覆盖。
- **lineA 缺省（provisional 默认）**：`physicsProfile.ts:214-330` 与 `profile.go:299-331` 内置缺省（60、0、0.32/−180、0.82/0.92、42、0.78、4.4/4.2、92、76/28、22/16/92 等）；仅当 lineA JSON 缺失/缺字段时启用并**逐条 push warning**（实测 §5.2 覆盖）；A12 的 lineA JSON 存在时不会走到这些缺省。`src/data/profileData.ts` 内嵌同样的 ch12 lineA 数据（机械副本），分散值与之相同。
- **未数据化的遗留**（非线 A 验收范围，t12 §9 已列）：TS 技能表 `launchVz`（px/tick 旧值）、怪物 AI/攻击距离/速度（72/180、160/62、…/260）、伤害暴击/技能倍率等。属于线 B / 技能数据化后续工作，不构成本线 A 的硬编码 A12 物理值。

### 6.3 观察项

见 §9.2（F3：`main.ts` 导入 `loadPhysicsProfileDetailed` 未使用，运行时固定默认 ch12，版本选择靠 `setPhysicsProfile` 注入）、§9.3（F2）。

---

## 7. `public/wasm` 与 `core` 源码一致性（哈希变化说明）

### 7.1 wasm：字节可复现

| 项 | HEAD（改动前） | 当前（t12 + 本轮重编） |
|---|---|---|
| `public/wasm/core.wasm` SHA-256 | `94fb278673ce666d4a6cf1fb92790d29aa9b5190b7421275b30e5fe548dd3de1`（5,010,497 B） | `39b55233583ba5b8f75be12038f690ce287dbd7d909eb404165da9ad109e5409`（5,123,714 B） |
| `dist/wasm/core.wasm` | 同 HEAD public | 同 public（`=39b55233…`） |
| 独立重编（`go build` GOOS=js GOARCH=wasm ./cmd/wasm → `evidence/rebuild/core.rebuilt.wasm`） | — | **SHA-256 完全相同**（`39b55233…`，5,123,714 B） |

结论：当前 `core` 目录源码 + 当前 Go 工具链（go1.27.5）重编 **字节级复现** 仓库 `public/wasm/core.wasm`；`dist/wasm/core.wasm` 与 `public` 一致；`wasm_exec.js` 两侧一致。**哈希变化**（t12 重编带来的 5,010,497→5,123,714 字节、哈希 94fb…→39b5…）由线 A 内核新增 `profile.go`/`physics_probe.go` 与 `sim.go` 改造导致，可复现属于预期。

### 7.2 `src/data/profiles` ↔ `core/sim/profiles`

`ch12.profile.json`（818C9B4F…）、`ch12.lineA.json`（29008088…）字节一致（实测），Go `go:embed` 与 TS 常量同源；重编 wasm 与仓库 wasm 字节一致进一步证明嵌入数据与当前文件一致。

### 7.3 native exe 的 buildid 差异（低风险，非功能失败）

- 出厂 `core/golden.exe` SHA-256 `550438ce…`，独立重编 `evidence/rebuild/golden.rebuilt.exe` `dcab7320…`；出厂 `core/diff_runner.exe` `58ec8e36…`，重编 `8d3f28da…`。文件大小相同（4,298,240 / 4,318,208）。
- 逐字节比较 `golden.exe` vs 重编：**38 字节不同，全部位于 0x610–0x638**；`go tool buildid` 显示该区域正是 build id，前段（actionID）不同、后段（contentID `L7feHzdsI_YEsVa1Vvef/YwAbAlaaS6ZLuDG97bRk`）相同——即代码/数据内容一致，仅构建 ID 不同。重编两次哈希稳定（`dcab7320…` 两次一致）。
- 功能等价：重编 `diff_runner.rebuilt.exe` 4/900/0 PASS；重编 `golden.rebuilt.exe` 重生成 4 个 golden，行尾归一后与仓库 `tests/golden/` 逐字节一致。
- 疑似原因：出厂 exe 构建于 03:22:57，早于 `core/sim/sim.go`（03:36:17）/`data.go` 的最后写入时间；或当时构建输入（路径/环境等）不同只影响 Go actionID。**建议**：线 A 定稿时用当前源码重编 `golden.exe`/`diff_runner.exe` 并同步记录哈希（t12 已重编过但与本轮重建哈希不同），后续以可复现构建为准。不构成本轮阻断。

**t41（repair-round-2，web-engineer-1）更新**：已用与 `cmd/wasm` 同批次的当前源码重编出厂 `golden.exe`/`diff_runner.exe`（含 05 起身无敌场景与 `InvulnTicks` 守卫）：

- `core/golden.exe` SHA-256 `bdf78edec27fd539d594f9b6053704f82ed884535989a886237f49d4189cdd2f`（旧 `550438ce…`）
- `core/diff_runner.exe` SHA-256 `82961e6b4472effbc3855f4b94ca2298fa861d192aa668dd4ee04efc6e24bb36`（旧 `58ec8e36…`）
- `public/wasm/core.wasm` ≡ `dist/wasm/core.wasm`（同批次重编）；原生 `diff_runner.exe`：4 files/900 frames/0 diff（10 顶文件计数与 wasm-golden.test.mjs 不变）；新 05 golden 在 `tests/golden/line-a/05_wakeup_invuln.jsonl`（240 帧）。

**t46（repair-round-3，web-engineer-1）更新**：`core/sim/sim.go` 的 `Reset()` 清空 `Warnings/warnSeen`（R2-A6）后，与 `cmd/wasm` 同批次重编出厂 exe 与 wasm（`golden.exe`/`diff_runner.exe` 的 buildid 随源码变化，属预期）：

- `core/golden.exe` SHA-256 `9044b4b32ac55c2c9dbe1cc2edec8d062ad14a85e95a6813992f6152b7119b9c`（旧 `bdf78ede…`）
- `core/diff_runner.exe` SHA-256 `f7576c09c47d14b0cd314e8257f62dec169af3f5635a1880df6ec9e1950bec9a`（旧 `82961e6b…`）
- `public/wasm/core.wasm` ≡ `dist/wasm/core.wasm`（同批次重编，前缀 `59B75E7271E1EF37…`）；`npm run test:wasm` **5 files/1140 frames/0 diff**（新增 `PASS WASM line-a/05_wakeup_invuln.jsonl (240 frames, 0 diff)`，runner 已递归 `tests/golden/**/*.jsonl` 并跳过 `legacy/` 历史快照；wasm-golden.test.mjs 期望更新为 5 files/1140）。
- 原生 `diff_runner.exe ../tests/core.json ../tests/golden` 仍 4 files/900 frames/0 diff（native runner 只读顶层 4 文件；05 由 wasm runner 覆盖）；重编 `golden.exe` 重生成 01–04 与仓库行尾归一后一致（Reset 只清 Warnings，不改快照字段）；`core/sim/profiles/ch12.lineA.json` 与 `src/data/profiles/ch12.lineA.json` 同步 `attackFallbacks.gunner`（哈希 `0E9ACA67F3A135BA…`，两份副本字节一致）。

---

## 8. `/webplay/` 实测结果

- 服务端：8080 由既有 java 进程 PID 6176（2027-01-01 00:18:17 启动）提供；本验证未启动/停止/重启服务。
- 页面：`GET /webplay/` → 200，5057 字节，`text/html`；`GET /webplay` → 302 `/webplay/`。
- `node web-client/scripts/http-smoke.mjs --base http://127.0.0.1:8080 --json …` → **13/13 PASS**（exit 0）：
  - `/webplay/` 200 HTML；`/webplay/assets/index-BofeWPuO.js` 200（477,179 B，与 t12 build 产出一致）；`/webplay/assets/index-CoKsg9pB.css` 200（5,040 B）；首页含 web-client 特征标记；
  - `/webplay/wasm/core.wasm` 200（5,123,714 B，sha256 `39b55233583ba5b8…`，**与 `public/wasm/core.wasm` 一致**）；`/webplay/wasm/wasm_exec.js` 200 且与 public 一致；
  - `/api/portal/status`、`/api/launcher/config`、`/api/patch/info`、`/api/update/manifest`（version `c09ef03c5178c861`、1787 files、Script.pvf 158,170,460 B）均 200；`Script.pvf`/`audio.xml` Range 206。
- 真实浏览器（headless Chrome + 原生 CDP，`scripts/browser-smoke.mjs`）→ **ok=true，booted=true，bootFailed=false**，elapsed 14,330 ms：
  - `state.title` = 「地下城与勇士 · 2011 国服 A12 网页端」；readyState=complete；loadingHidden=true；**loginVisible=true**；
  - `hasDnfCore=true`；`webgl2=true`；canvas 960×480；topStatus「OPFS 缓存命中: 0 | 网络分片请求: 95 (33.5 MB) | DrawCalls: 31」；
  - **exceptions=0、consoleErrors=0、failedRequests=0、httpErrors=0**；requests=8；
  - 截图：`evidence/webplay-load.png`（285,875 B）；报告：`evidence/browser-smoke.json`。
- 边界说明：本次浏览器冒烟只验证「加载到登录界面」（只读、不登录、不进入战斗）。线上战斗路径（TS `PvfDungeonEngine` 的新 3D 判定/受击/移动）的浏览器端到端行为未在本任务授权/工具范围内实测；本轮以 TS 纯函数探针（67 项）、静态代码核对与 golden/跨内核对拍作为等价证据（见 §10）。

---

## 9. 发现项（含复现与根因线索）

### 9.1 **G1（中等级，功能缺口）Go 确定性内核的「起身无敌」未拦截命中**

- 事实：`core/sim/sim.go` 中 `InvulnTicks` 仅出现于字段声明（L109）、`stepGoblin` 顶部递减（L636-637）与倒地起身时赋值（L701）；**`Step` 的命中检测（L395-404）与 `applyPlayerHit`（L413-477）都没有 `g.InvulnTicks > 0` 守卫**。TS 侧对应逻辑有效：`dungeonEngine.ts:3405` `if (mob.invulnMs > 0) return`，`3573` 起身时赋 `invulnMs = standUpInvincibleMs.pve`。
- 动态复现（`node web-client/scripts/line-a/invuln-probe.mjs --json docs/verify/line-a/evidence/invuln-probe.json`，exit 2）：重放 golden 04 前 118 帧后让玩家右移靠近，第 183 帧石像起身（`gstate=idle, ghp=802, ghitstun=12`），第 184 帧出 `attack1` → **第 189 帧（距起身 6 tick，远小于 500ms=30 tick 无敌窗口）命中，`ghp 802→715`**，石像重新进入 hit 状态。`evidence/invuln-probe.log` 有逐帧轨迹。
- 根因线索：`InvulnTicks` 只做设置/递减，没有在命中判定处被读取；`t12` 声明「起身无敌 500ms → 30 tick；Go `InvulnTicks`（原硬编码 500 改 profile）」只把常量换成了 profile 计算，未接上拦截点。对照 `git show HEAD:web-client/core/sim/sim.go`，HEAD 同样未消费（**非 t12 引入**，属遗留缺陷被线 A 文档表述为已实现）。
- 影响：golden 04 在 183 帧起身后再无攻击输入，因此 4 文件 900 帧对拍不受影响；但 any 后续集成测试在无敌窗内再次命中会与 PC 预期/TS 行为不一致。评估：不阻断线 A 的构建、golden、跨内核纯函数对拍与浏览器加载；建议作为 t12 修复补丁（在 `Step` 命中判定前加 `g.InvulnTicks <= 0` 条件，或 `applyPlayerHit` 开头早退）并补 golden 用例后重录。
- 建议修复后验证：`cd web-client/core && go build ./cmd/wasm …` 同步 `public/wasm`、`dist/wasm`；重跑 `node tests/physics/...`（跨内核对拍）与 `npm run test:wasm`；用本报告 `scripts/line-a/invuln-probe.mjs` 确认 `verdict=OK`。

**t41（repair-round-2）状态：G1 已修复（closed）**。`core/sim/sim.go` 的 `Step` 命中判定已加 `g.InvulnTicks <= 0` 守卫、`applyPlayerHit` 开头另有防御性早退（无敌窗内可出招、不造成伤害/状态变化，且不置 `AttackHitMask` 以免吞掉窗后命中）。wasm 已按 `GOOS=js GOARCH=wasm go build ./cmd/wasm` 重编并同步 `public/wasm` 与 `dist/wasm`；`node scripts/line-a/invuln-probe.mjs` 现输出 `OK: Go 内核在无敌窗口内拦截了命中`（exit 0，旧 exit 2）。新增独立 golden 用例 `tests/golden/line-a/05_wakeup_invuln.jsonl`（240 帧）：183 起身、184 出 attack1（窗内 184..219 hp 恒 802、state=idle），220 帧窗后命中 hp 680；04 与顶层 4 文件/900 帧未变（`golden-fixtures.test.mjs` 追加断言通过）。跨内核对拍：`tests/physics/wasm-crosscheck.test.ts` 新增「Go wasm step 重放 golden 04 输入 vs TS stepMonsterHurtTick 逐帧一致」（119..190 帧）。

### 9.2 F3（低等级，版本接线）运行时未按版本自动选择 profile

- 事实：`web-client/src/main.ts:51` 导入 `loadPhysicsProfileDetailed`，但全文件无调用（`grep loadPhysicsProfileDetailed src/main.ts` 仅 import 行）；`DnfWebApp` 固定 `private physicsProfile: PhysicsProfile = DEFAULT_PHYSICS_PROFILE`（ch12），仅 `setPhysicsProfile(profile)` 可由外部注入（文档 §11 把 ch5 覆盖留给 t20/t24）。`DnfCore.init` 在浏览器运行时也未被调用（wasm 仅作 AES/zlib/CRC 工具——t7/t9 既有结论；Go 物理内核只在 `npm run test:wasm`/tests/physics 中被驱动）。
- 影响：A12 默认场景行为正确；ch5（`engine=null`）**不会**自动进入 pvf-only 拒绝路径，除非 t20/t24 显式注入/调用加载器。不违反「不静默回退 A12」的纯函数/加载器契约（探针已验证 ch5→null、a12→rejected），但运行时切换尚未接线。建议 t20/t24 按 `docs/design/versioned-pvf-schema.md` 接线，并删除/使用未用导入。

**t41 状态：F3 已修复（closed）**。`main.ts` 的 `start()` 在创建引擎前读 `/api/launcher/config`（`manifestVersion`/`exe`）→ `identifyPhysicsProfileId`（按档案 `detect` 匹配）→ `loadPhysicsProfileDetailed(profileId)` → `setPhysicsProfile`；未识别（rejected）与 `engine=null`（pvf-only，如 ch5 示例）均停在加载遮罩（`showVersionReject`），不进入依赖引擎常量的玩法；exact 时注入 profile、配置输入键并一次性 `console.warn` 输出去重后的 profile warnings。新增 `registerPhysicsProfile(profileId, profileJson, lineAJson?)` 供 t24 注入实测 ch5 档案；`docs/impl/line-a-physics.md` §11 同步。单测：`tests/physics/physics.test.ts` 覆盖指纹识别（ch12/ch5/未知）、注册注入与 ch5 未注入不静默用 ch12。

**t46 状态（R2-A1 复核修订）**：R2-A1 指出 t41 仍以 `manifestVersion`（清单摘要，随目录任意文件变化）为版本身份，编辑 PVF/补丁更新后 A12 被 rejected、ch5 无法识别。t46 已改为**内容指纹**：`main.ts start()` 取 `/api/update/manifest` 的 `files[]`（`Script.pvf` sha256/size + `DNF.exe` 优先 / `DNF_test.exe` sha256）→ `resolvePhysicsVersion(manifest)`（`physicsProfile.ts` 复用 data-pvf 的 `fingerprintFromManifest` + `resolveVersionProfile`，候选含 `registerPhysicsProfile` 注入的档案）；`manifestVersion` 只作诊断/缓存键并告警变化（PVF/exe 未变仍 ch12 exact）。非 exact 且存在任何指纹时，`src/data/pvfStructureProbe.ts` 用 HTTP Range 读真实 PVF 头/目录 CRC/核心 .lst/ruleFile/样本/audio.xml，`resolvePhysicsVersion(manifest,{structureMaterials})` 按每个候选档案自身的 lists/ruleFiles/formatVersion 期望分别 `evaluatePvfStructure` 并取 exact>drifted>compatible：PVF sha 漂移 + `driftPolicy=accept-if-structure-ok` + 结构通过 + exe 命中 → drifted+告警；ch5（仅 exe sha256 命中）+ 结构通过 → compatible → engine=null → pvf-only 遮罩；unknown 才 rejected。`/api/launcher/config` 失败仅告警（不阻断，bridgePort 默认）；`/api/update/manifest` 或 PVF 结构读取的网络/HTTP 失败 → `showVersionFetchError`（提示网络错误 + 重试按钮，与真正 rejected 分离，R2-A9）。单测（`tests/physics/physics.test.ts`「R2-A1 版本识别」）：①manifestVersion 变化仍 ch12 exact ②PVF 漂移→drifted+告警（结构失败→rejected）③ch5 exe→compatible→pvf-only ④未知→rejected，以及注册档案按内容指纹识别。`docs/impl/line-a-physics.md` §11/§13 已同步。

### 9.3 F2（低等级，配置来源注释与实现不一致）`floatRandom` 声明已用于浮空初速，实际两内核均未消费

- `src/data/profiles/ch12.lineA.json`（及 `profileData.ts`、`core/sim/profiles/ch12.lineA.json`）`floatRandom.source` 写「本轮仅把 0.8~1.2 应用于浮空初速（Go LCG 确定性 rng%1000）；0.9~1.1 的消费点未确认」，但 `core/sim/sim.go:461` 实为 `g.VZ = info.LiftUp * prof.LineA.LiftUpVzScale`（无 rng、无 FloatRandom）；`grep FloatRandom core/sim` 仅 `profile.go` 解析与字段，无消费；`docs/impl/line-a-physics.md` §9#6 也自述「Go/TS 运行时未消费」。TS 同样只解析未使用。
- 影响：golden 04 的 `maxGZ=27.5` 基于「无随机」；若后续按 source 文字接入随机，golden 需重录。建议把 lineA.json 的 source 文案改为与文档一致（「仅配置记录、运行时未消费」），或实现消费并重录 golden。不影响本轮任何验收命令。

**t41 状态：F2 已修复（closed）**。`src/data/profiles/ch12.lineA.json` 的 `floatRandom.source` 已改为「仅配置记录、运行时未消费（待 t20/t4）…消费点未定位，Go/TS 运行时均未应用（保持 golden 04 可复现）」；Go 副本 `core/sim/profiles/ch12.lineA.json` 与 `src/data/profileData.ts`（经 `web-client/tools/gen-profile-data.mjs` 重新生成）同步一致；`tests/physics/physics.test.ts` 断言源 JSON 与 profileData 中的 source 均含「仅配置记录/未消费」。

### 9.4 F5（低等级，遗留边界，已在 t12 文档 §9 声明）

- TS `dungeonEngine.ts` 中仍有旧硬编码（§4.5）；其中 `m.hitstunMs || 320`（`:3567`）与 `hitRecovery: mob.def?.hitRecovery ?? 500`（`:3472`）是未在 t12 §9 显式列出的兜底值（`.mob` 通常有 hitRecovery，如 core.json goblin=250）；属线 B/后续数据化。
- `go` 侧 `base=150`、`delay=30`（−1 分支）为机器码立即数（t1 §1.2），未入 profile；两内核一致，已由探针覆盖。
- 结论：不构成本线 A 的硬编码 A12 物理值违例；建议在后续迭代补齐兜底值来源注释或数据化。

### 9.5 无阻断失败项

- 三条 verify 命令全部 exit 0；golden 4/900/0；所有公式/数据/版本探针通过；/webplay/ HTTP 13/13 + 真实浏览器加载通过。G1 是非阻断但应修的实现缺口（已给出复现与修复建议）；F2/F3/F5 为文档/接线/遗留边界。

**t41 补充**：G1/F2/F3 已修复；F5 的 `320/500` 兜底已外置到 profile `lineA.fallbacks`（provisional，登记待 t4 校准），修正了 §9.4 所列硬编码。完整修复清单见 `docs/impl/line-a-physics.md` §12。

---

## 10. 未覆盖 / 范围外 / 不确定项（如实声明）

1. **t4 provisional 项未动态校准**（沿用 t4 阻塞结论，本轮不重复采样）：起跳 vz=430（`[jump power]` 是否等于真实 vz 未证实）；实时重力 `sub_1FCE845` 是否恒等 −1500；积分次序/60Hz 步长；hitStopRaw=60（工具默认，非 A12 PVF 实证）；hitstop 独立顿帧未定位（ticks=0）；floatRandom 消费；25 槽 `getMoveSpeedRate` 来源（运行时传 null）；水平反弹触发条件（近似「落地/撞 X 边界」）；`sub_56CE30`（reaction 3）未反编译（默认不启用+告警）；Go 的 `MoveAttrScale` 在 golden 固定 1.0（TS 运行时按属性）；`.ani` 0x0E damage_boxes 逐帧 hurtbox 未接入；技能 `launchVz` 仍是旧 px/tick；怪物 AI 参数（reach 等）仍硬编码；`.ani` 0x0F 仅剑士 attack3 帧 2/3 验证。
2. **浏览器端到端战斗**：仅验证 `/webplay/` 加载到登录界面（webgl2/DnfCore/PVF 资源/CSS/无异常）；未登录、未进入副本、未在浏览器内实测 3D 判定/受击/移动手感（超出本轮工具/授权；需要账号与 PVF 大资源加载，且 t9 评估为后续 E2E 范围）。TS 侧证据为纯函数探针 + 静态核对 + Go/TS 同源数据 + golden/跨内核对拍。
3. **TS/Go 两内核逐帧等价**：`physicsProbe` 覆盖纯公式（hit/move/bounce/rate/attr/invuln）与 67 项 TS 探针/26 项 Go 探针一致；完整状态机逐帧 TS↔Go 对拍不在本任务（golden 是 Go 内核自身自洽；TS 引擎由浏览器运行时消费，本轮未做头部对拍）。G1 已证明两内核在无敌消费处不一致。
4. **工作区并行线改动**：`src/pvfCatalog.ts`、`src/pvfFormat.ts`、`src/pvfWorker.ts`、`src/a12Client.ts`、`tsconfig.json`、`src/data-pvf/**`、`src/protocol/**`、`src/protocol-ui/**` 等非线 A 文件在 tsc/build 中被编译；它们可能影响 bundle 内容与体积（30 modules），但不改变线 A 探针/对拍结论。`tsconfig.json` 的改动亦属其他线（本报告未做其评审）。
5. **构建产物副作用**：`npm run build` 重写 tracked `web-client/dist/index.html` 行尾与资产（Windows 已知坑）；内容语义差异仅入口 hash 行与 wasm（与 t12 dist 一致）。t9 已记录该坑（`docs/test/baseline.md` §9）。
6. **未评审 t12 自带测试代码质量**：本轮仅运行并记录 `tests/physics` 23/23、`tests/baseline` 13/13 通过（只读复核）；未逐行评审其断言完备性（我的独立探针不依赖它们）。

---

## 11. 复现命令（从仓库根，PowerShell）

```powershell
cd web-client
npm ci --no-audit --no-fund
npx tsc --noEmit
npm run build
npm run test:wasm
cd core
.\diff_runner.exe ..\tests\core.json ..\tests\golden
# 独立重编与对拍（产物只写入 docs/verify/line-a/evidence/rebuild）
$ev = "F:\Project\IdeaProject\dnf-60-server\docs\verify\line-a\evidence"
D:\application\go\bin\go.exe build -o "$ev\rebuild\golden.rebuilt.exe" ./cmd/golden
D:\application\go\bin\go.exe build -o "$ev\rebuild\diff_runner.rebuilt.exe" ./cmd/diff_runner
$env:GOOS='js'; $env:GOARCH='wasm'; D:\application\go\bin\go.exe build -o "$ev\rebuild\core.rebuilt.wasm" ./cmd/wasm; Remove-Item Env:GOOS,Env:GOARCH
cd ..
# 独立探针与审计
node scripts/line-a/physics-probe.mjs --json ../docs/verify/line-a/evidence/physics-probe.json
node --experimental-transform-types --import ./scripts/line-a/ts-resolve-hook.mjs scripts/line-a/ts-profile-probe.mjs --json ../docs/verify/line-a/evidence/ts-profile-probe.json
node scripts/line-a/golden-audit.mjs --json ../docs/verify/line-a/evidence/golden-audit.json
node scripts/line-a/invuln-probe.mjs --json ../docs/verify/line-a/evidence/invuln-probe.json   # exit 2 = G1 缺口
node scripts/http-smoke.mjs --base http://127.0.0.1:8080 --json ../docs/verify/line-a/evidence/http-smoke.json
node scripts/browser-smoke.mjs --url http://127.0.0.1:8080/webplay/ --timeout-ms 180000 --report ../docs/verify/line-a/evidence/browser-smoke.json --screenshot ../docs/verify/line-a/evidence/webplay-load.png
```

> 运行环境：Node v24.14.0 / npm 11.9.0；Go go1.27.5（`D:\application\go\bin\go.exe`）；Chrome 由 browser-smoke 自动探测。运行 `invuln-probe.mjs` 需要 `public/wasm/core.wasm` 当前版本（39b552…）。

---

## 12. 产物清单

| 路径 | 说明 |
|---|---|
| `docs/verify/line-a/report.md` | 本报告 |
| `docs/verify/line-a/evidence/` | 全部证据：日志、`*-exit.txt`、`pre-hashes.txt`、`physics-probe.json`、`ts-profile-probe.json`、`golden-audit.json`、`invuln-probe.json`、`http-smoke.json`、`browser-smoke.json`、`webplay-load.png` |
| `docs/verify/line-a/evidence/rebuild/` | 独立重编的 `core.rebuilt.wasm`、`golden.rebuilt.exe`、`diff_runner.rebuilt.exe`、`golden-out/*.jsonl`（重生成 golden）及构建/对拍日志 |
| `web-client/scripts/line-a/physics-probe.mjs` | Go wasm 物理公式探针（26 项） |
| `web-client/scripts/line-a/ts-profile-probe.mjs` + `ts-resolve-hook.mjs` | TS 物理/版本/判定探针（67 项） |
| `web-client/scripts/line-a/golden-audit.mjs` | golden 指标独立复算与 legacy 比对（15 项） |
| `web-client/scripts/line-a/invuln-probe.mjs` | Go 起身无敌动态探针（G1 复现） |

本任务未修改任何产品源码/测试；`npm run build` 按验收命令重建了 `web-client/dist`（见 §2、§7、§10.5）。所有新增文件位于 `docs/verify/line-a/**` 与 `web-client/scripts/line-a/**`。
