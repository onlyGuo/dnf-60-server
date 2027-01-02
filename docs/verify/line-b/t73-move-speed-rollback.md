# t73 怪物移动速度/行为异常回滚修复（旧 Web 显式包络 + 步进限幅 + 出生越界防瞬移）—— 2027-01-01

任务：t73（attempt `9ff71de6-9724-4953-a3cf-26b8e9cfe61f`）；执行：web-engineer-2。触发：用户 2027-01-01 19:32 实机反馈「怪物的移动速度 已经行为很奇怪」，captain 定位（源码 + t71 运行证据）。

## 1. 根因（确认）

1. **速度未实证直消费**（根因 1）：t48 起 `resolveMonsterProgression` 把 `.mob [move speed]`（PVF 注释 px/s；但 t3 §5.2/U4 明确「EXE 是否再缩放静态未定位」，t56 证据表 `mob.move_speed`=unverified）按 `moveSpeed × profile.monster.moveSpeed.toPxPerSec` 消费；A12 profile 该键 `unverified/null` → 回退表 `monster.moveSpeed.toPxPerSec=1.0` → goblin 300→**300 px/s**（旧 Web `clamp(moveSpeed/260,0.85,2.1)px/tick`×60Hz ≈ **69.23 px/s** 的 4.3 倍、玩家行走 143 的 2.1 倍）、foreman 800→800、最高 2000 px/s；t71 观察进房 <0.34s 贴身。t48/t65 虽加了 provisional 告警/登记，但仍把未实证假设当确定行为消费。
2. **步进未限幅**（根因 2）：`monsterAi.ts` move 分支 `dx = sign×stepPx`、`dy = sign×stepPx×yScale` 未按剩余距离截断。当 `stepPx > |d|-moveStop`（高速怪 10–33px/tick > stop 12/6；或大 dt）时越过玩家到另一侧 → facing 每 tick 翻转、来回抖动/绕玩家。本轮速度回退后 stepPx 降为 1.15–2.1px/tick，但仍按 t73 要求做限幅（防大 dt/未来 profile 覆盖）。
3. **A-14 语义保留**（根因 3）：t66 撤销 think/dest 节拍、每 tick 按 decision 重算方向（t70 复审通过）——**未回退**；`advanceMonsterIntentTimers`/`monsterChaseStep` 不再被引擎使用。
4. **出生点越界被拉回边界**（根因 4）：`dungeonEngine.ts` 怪物移动分支 `m.x = clamp(wr.x+18, wr.x+wr.w-18, nx)`、`m.y = clamp(wr.y+8, wr.y+wr.h-8, ny)` 无条件把坐标夹进 `walkRects[0]`；若出生点（`.map` 原坐标，t49 C-03 不 clamp）在 walkRect 外，第一步就被拉回边界 → 瞬移感。

## 2. 修复（数据驱动 + 不静默 + 不臆断）

### 2.1 速度回退旧 Web 显式 provisional 包络（`src/data-pvf/monsterAi.ts` + `combat.ts`）

- `resolveMonsterProgression`（monsterAi.ts L187-252）：**默认**（`profile.monster.moveSpeed.toPxPerSec` 为 unverified/null/缺失/非数值）→
  `perTickPx = clamp(moveSpeed / 260, 0.85, 2.1)`（旧 60Hz tick）× `tickHz`（`profile.engine.tickHz`，缺失/engine=null → 60）→ `moveSpeedPxPerSec`；
  返回值新增可选诊断 `moveSpeedMode: 'legacy-envelope-fallback' | 'profile-toPxPerSec' | 'non-positive-zero'`、`moveSpeedPerTickPx?`（`moveSpeedSource` 语义保留：'mob'|'fallback'）。
  - 等价：**goblin 300 → 300/260×60 = 69.230769 px/s**；**foreman 800 → 封顶 2.1×60 = 126 px/s**；**2000 → 126 px/s**；下限 1→0.85×60=51 px/s；缺 `.mob [move speed]` → 回退 300（旧缺省）再经包络 → 69.230769 px/s。
  - **`moveSpeed <= 0`（71 个固定炮台/不可移动怪）→ 0（不移动）**：旧 `clamp` 下限 0.85px/tick 会把 0 抬成会动（旧 bug 一并修）；`moveSpeedMode='non-positive-zero'`，登记 `ext:monster.moveSpeed.zeroNoMove`，告警含 t73/`<= 0`/速度 0；即使 profile `toPxPerSec` verified 也保持 0。
  - **profile 覆盖**：仅当 `monster.moveSpeed.toPxPerSec` 的 `status` 为 `verified` 或 `provisional` 且 `value` 为有限数值 → 走 `moveSpeed × value px/s` 显式路径（`moveSpeedMode='profile-toPxPerSec'`）；provisional 告警 + `fallbackUsed.push('monster.moveSpeed.toPxPerSec')`；unverified（即使带 value）不采用 → 仍 legacy。
  - 告警文案（t73）：`[monster.moveSpeed] t73：.mob [move speed]=<raw> 直接按 px/s 未实证（t3 §5.2 U4；t56 mob.move_speed=unverified；EXE 是否再缩放未定位）→ 回退旧 Web clamp(moveSpeed/260, 0.85, 2.1) px/tick（provisional；perTickPx=…、tickHz=… → … px/s；登记 ext:monster.moveSpeed.legacyPerTickDivisor/legacyPerTickMin/legacyPerTickMax/legacyEnvelope）`。
- 新增回退键（`combat.ts` PROVISIONAL_FALLBACKS，仅追加；`monster.moveSpeed.toPxPerSec` 保留 value=1.0 仅作 profile 覆盖缺省，note/source 更新为 t73 语义）：
  - `ext:monster.moveSpeed.legacyPerTickDivisor` = **260**
  - `ext:monster.moveSpeed.legacyPerTickMin` = **0.85**
  - `ext:monster.moveSpeed.legacyPerTickMax` = **2.1**
  - `ext:monster.moveSpeed.legacyEnvelope` = 0（非数值登记：走旧包络）
  - `ext:monster.moveSpeed.zeroNoMove` = 0（非数值登记：moveSpeed≤0 不移动）
  均带 source/note（旧 Web 现状、非 PC 实证、t73 显式回退）。

### 2.2 步进限幅（`src/data-pvf/monsterAi.ts`）

- 新纯函数 `clampMonsterChaseStep(toTarget, stepPx, stopPx)`（L447-457）：`|toTarget| <= stopPx` → 0；否则 `sign × min(stepPx, |toTarget| - stopPx)`（不小于 0）。
- `decideMonsterAction` move 分支（L641-651）：`dx = clampMonsterChaseStep(dxToTarget, stepPx, moveStopDxPx)`、`dy = clampMonsterChaseStep(dyToTarget, stepPx * yScale, moveStopDyPx)`（旧 `sign×stepPx` 已移除）。**不会越过玩家**、不会两侧翻转抖动；停步阈值 12/6px 语义不变。
- 注意：move 分支进入条件仍为 `absDx > reach×chaseFactor(0.85) || absDy > chaseDyLimitPx(20)`（未改）；限幅只作用在 move 分支的 dx/dy 上。

### 2.3 出生点越界防瞬移（`src/data-pvf/monsterAi.ts` 新纯函数 + `src/dungeonEngine.ts` 最小接线）

- 新纯函数 `clampMonsterMoveToWalkRect(cur, delta, rect, halfW=18, halfH=8)`（L411-443）：**按轴独立**：
  - 当前坐标在该轴 walkRect 内/边界 → 正常钳制（与旧 `clamp` 行为一致，不越界）；
  - 当前坐标在该轴界外（出生点越界，t49 C-03 保留原坐标）→ **不拉回边界**（不瞬移）：只允许朝界内方向移动（按 dx 平移；超大步长不越过另一侧边界）；朝界外方向不动；delta=0 保持原坐标（旧 clamp 会把界外坐标拉到边界）。
  - 无 walkRect → 原样 `cur+delta`。
- `dungeonEngine.ts` L4949-4953 的 3 行 clamp 改为 `const mv = clampMonsterMoveToWalkRect({ x: m.x, y: m.y }, { dx, dy }, wr, 18, 8); m.x = mv.x; m.y = mv.y`（并 import 该函数，L26）——**仅此一处最小改动**（dungeonEngine 原属 t66；t73 根因 4 明确授权处理）；t49 C-03「.map 原坐标保留」及出生越界 `t49mobout` warnOnce 告警保持；A-14（不再用 think/dest 节拍）、B-01 等已通过语义未动。

## 3. 受影响旧断言更新清单

| 文件 | 旧期望 | 新期望（t73） |
|---|---|---|
| `tests/data-pvf/combatMonster.test.ts` L219-244（resolveMonsterProgression） | goblin `moveSpeedPxPerSec===300`、botticelli 900；`fallbackUsed` 含 `monster.moveSpeed.toPxPerSec` | goblin = (300/260)×60 = **69.230769**；botticelli = **126（封顶）**；`moveSpeedMode==='legacy-envelope-fallback'`；fallbackUsed 含 legacy 4 键（不再含 toPxPerSec）；新增 800/2000→126、1→51、0/−50→0、tickHz=30、engine=null→60、profile verified/provisional/unverified 覆盖断言 |
| `tests/data-pvf/combatMonster.test.ts` L280-300（decide 追逐） | `dx=-30`、`dy=19.5`、`speedPxPerSec=300` | `dx=-stepPx≈-6.9230769`、`dy=stepPx×0.65≈4.5`、`speedPxPerSec≈69.230769` |
| `tests/data-pvf/combatMonster.test.ts` L641-646（RB-06 缺 speed） | `missing.moveSpeedPxPerSec===300` | ≈69.230769（缺省 300 经 legacy 包络），并新增 profile 覆盖/0 值断言 |
| `tests/data-pvf/t65P1DataSemantics.test.ts` B-01 两项 | `mv.dx=-30`、`mv.dy=19.5`；profile 覆盖 `mv.dy=15` | `mv.dx=-6.9230769…`、`mv.dy=stepPx×0.65`；覆盖 `mv.dy=stepPx×0.5`（按 t73 包络速度与步进限幅） |
| `tests/battle/t55-monster.test.ts` T55-FIXED-MOVES | 40 tick 位移 `> x0+50`（按 300 px/s 期望≈200px） | t73 包络 40 tick ≈ **46.15px**（`> x0+20` 且 `|mob.x-(x0+expMove)|<1.5`；expMove=1.153846×40） |
| `tests/battle/t55-monster.test.ts` T55-MOVE-SPEED → 改名 T73-MOVE-SPEED | 12 tick 位移 ≈60px（`x0+30..x0+90`） | 12 tick ≈ **13.846px**（`x0+5..x0+25` 且 `|mob.x-(x0+exp)|<1.0`） |
| `tests/battle/t66-p1-engine.test.ts` T66-B01 | `dec.dy = (300×(1000/60)/1000)×0.5 = 2.5` | `dec.dy = stepPx73×0.5`（`stepPx73=(300/260)×60×(1000/60)/1000=1.153846`；同源 moveYScale 断言保留） |
| `tests/battle/t55-monster.test.ts` 新增 T73-SPAWN-OUTSIDE | — | 出生在界外 x=10、首步 `≈10+1.153846`（不被拉到 34）、y=150 朝内首步不拉到 164；t49 告警源码锚点保留 |
| `scripts/line-b/verify-config-fallbacks.mjs`（t15 线 B 校验） | `monster.speed-from-mob-data` 300/900；`monster.speed-not-legacy-260`；`missing-data-fallback-with-warning` 期望 toPxPerSec；`monster.action-follows-mob-data` dx 30/60 | 旧期望按 t73 同步：goblin 69.2308/126；`monster.speed-not-legacy-260` → **`monster.speed-t73-legacy-envelope`**（断言 legacy 包络+告警+4 键登记）；missing 断言 missingDefault+legacyEnvelope+回退 300+速度≈69.23；action dx = legacyPerSec(300)×0.1=6.923 / legacyPerSec(600)×0.1=12.6；`fallback.monster-speed-documented-deviation` 断言补 legacy 260/0.85/2.1 且说明更新为 t73。check 总数仍 39 |
| 新增 `tests/data-pvf/t73MoveSpeed.test.ts` | — | 9 项：速度回退/0 值/ profile 覆盖、clampMonsterChaseStep、X 与 Y 逐 tick 13/33/62px 限幅（300/800/2000）、walkRect 界内钳制/出生越界不拉回、源码锚点（含 A-14 未回退） |

**未改**：`tests/acceptance/data-acceptance.test.ts`（不在 t73 写范围；其中 `AI-01/AI-02/PVF-08` 与 `AI-06` 仍断言旧 `moveSpeedPxPerSec` 300/900 与 `move.dx=-30/dy=19.5/speed=300` —— 见 §5「遗留/需同步」）。

## 4. 验证（cwd=`web-client`，2027-01-01 ~19:45–20:05 快照）

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npx tsc -p tests/data-pvf/tsconfig.json --noEmit` | exit 0 |
| `node --test tests/data-pvf/*.test.ts` | **131 tests / 131 pass / 0 fail**（原 122 + 新增 `t73MoveSpeed.test.ts` 9） |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts` | **43/43 pass** |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | **56/56 pass**（原 55 + 新增 T73-SPAWN-OUTSIDE；T55-FIXED-MOVES / T73-MOVE-SPEED / T66-B01 已按 t73 更新） |
| `npm run test:wasm` | exit 0：**5 files / 1140 frames / 0 diff**（100% bit-exact） |
| `npm run build -- --outDir %TEMP%\t73-dist-out --emptyOutDir` | exit 0（vite built in 1.91s；临时目录已删除；tracked `dist` 未动） |
| `scripts/line-b/verify-config-fallbacks.mjs`（t15，更新旧速度期望后） | **SUMMARY 39/39 pass, 0 fail**；`fallback.unregistered-used-keys=[]` |
| `scripts/acceptance/run-acceptance.mjs --json %TEMP%\t73-acceptance.json`（快照） | suites **14/16**、tests **330/333**、failed **3**：① `tests/acceptance` 39/41 —— `AI-01/AI-02/PVF-08`（旧 300/900）与 `AI-06`（旧 `move.dx=-30, dy=19.5, speed=300`）两用例（**tests/acceptance 不在 t73 写范围**，需 test-engineer/captain 同步到 t73：goblin 69.2308、botticelli 126、dx/dy/ speed 见上）；② `tests/baseline` 13/14 —— `dist-consistency`（tracked dist 仍是 t61/t62 产物 index-_b_dgPY4.js；当前源码构建 hash 不同；按约定由 captain 统一重建 → 预期）；其余 acceptance 39/41 之外的 14、physics 43/43、data-pvf 131/131、protocol 61/61、protocol-ui 32/32、integration 11/11、wasm、D1/ROOM/CE 状态、check-map、wiring-audit、**未实证语义防复发门禁（exit 0）**、临时 build 全过。运行期间被改写的 `scripts/acceptance/artifacts/*`（不在写范围）已用运行前备份还原（SHA256 一致；新增 artifact 已删）。 |

**门禁（`node scripts/audit/scan-unverified-semantics.mjs`，t67 收窄后；只读运行，未改 scripts/audit）**：
- before（t73 开工，19:41 快照）：`{blockers:0, warnings:0, infos:18, ...}`
- after（t73 完成）：`{blockers:0, warnings:0, infos:23, fallbacks:132, fallbackConsumed:40, ...}` —— 新增 5 条 **INFO**：`INFO-fallback-key-not-in-evidence`（新回退键 `ext:monster.moveSpeed.legacyPerTickDivisor/legacyPerTickMin/legacyPerTickMax/legacyEnvelope/zeroNoMove` 未在 `pvf-semantics-evidence.json` 逐键登记；回退表来源 combat.ts 已登记 source/note）——**非 warning/blocker**，建议 captain 安排证据表补登记（或后续 reverse-ai 校准后替换）。
- `--strict`：exit **0**（无 warning/blocker）；`--demo t49`：exit **2**（BLOCKED 反例回归保持：`R2-high-frequency-marker-restricts-gameplay`；t55 诊断夹具 PASS 仍输出）——未退化。
- 证据：`docs/verify/line-b/t73-gate-before.json`、`t73-gate-after.json`（默认门禁，含 infos）、`t73-verify-config-fallbacks.json`、`t73-run-acceptance.json/.log`。

## 5. 遗留 / 需他人同步（如实）

- **PC 真实速度换算仍待实证**：t73 只是把未实证的 `px/s 直消费` 回滚为旧 Web 显式 provisional 包络（goblin≈69.23 px/s、封顶 126），**不是 PC 事实**；t3 §5.2/U4 未定位（`moveSpeed/1000`？难度/等级系数？）。建议后续 reverse-ai / runtime-capture 专项：录屏测 goblin/foreman 实际移动速度/到达时间，或逆向 EXE 移动消费点；校准后只改 profile `monster.moveSpeed.toPxPerSec`（verified 数值）或替掉 legacy 包络键即可，无需改代码逻辑。t56 证据表 `mob.move_speed` 仍 unverified；新增 5 个扩展键的 evidence 逐键登记待 captain/t69 安排（当前仅 INFO）。
- **`tests/acceptance/data-acceptance.test.ts`**（不在 t73 写范围，未改）：2 用例失败（旧 300/900/30/19.5 期望，见 §3/§4），请 test-engineer/captain 按 t73 新语义同步（或由 captain 授权我同步）。
- **`tracked dist`**：未重建（按约定由 captain 统一重建）；重建后 `tests/baseline` dist-consistency 应恢复 14/14。
- **仍需后续（非 t73 范围）**：PC 端停步阈值（12/6px）与玩家/怪物身体重叠的观感问题（根因 3 说明——A-14 已撤销节拍；阈值本身是旧 Web 占位，是否需按实测调整留给 t4/后续）；`dungeonEngine.ts` 的 1 处 clamp 接线（t73 根因 4 最小改动）在 t66 所有文件上；后续若 t66 再改该段需保留 `clampMonsterMoveToWalkRect` 调用（数据层函数已导出并有单测）。
- **未改**：`tests/acceptance`、`scripts/acceptance`、`docs/test/acceptance-matrix.md`、`src/main/java`、`game-files/ch12`、tracked `dist`；A-14/B-01 等已通过语义不动。

## 6. t78（round-6 R6-02..06 小修，2027-01-01 20:xx）—— 不改速度/步进语义

t77 round-6 复审 t73 verdict=pass，6 条 low（R6-01 证据表补 5 键由 reverse-ai 在 t74 处理；R6-02..06 由本任务小修）：

- **R6-02（测试精度，`tests/data-pvf/t73MoveSpeed.test.ts:169`）**：X 轴 `stepPx = perTick(speed) * DT` 单位错（perTick 是 px/tick，DT 是 ms → ≈19.23，单步上限断言被放宽 ~16.67 倍近乎恒真）。改为 `stepPx = perTick(speed) * 60 * (DT / 1000)`（= perTick，因为 dt=1000/60ms）并加严格断言：`stepPx === perTick(speed)`；goblin 300 → 300/260=1.153846 px/tick、800/2000 → 2.1（封顶）；每步 `|dx| ≤ stepPx + 1e-9`；**首步 `|dx| === min(stepPx, dist-12)`**（13→1、33/62→stepPx，对 300/800/2000 分别严格等值）；Y 轴 `stepY = perTick×0.65` 保持并新增首步 `|dy| === min(stepY, dist-6)` 精确断言；不越过/停 12/6/facing/大步长（dt=100 → dx=-1）断言不变。t73MoveSpeed 9/9 仍通过（修正后断言真正可检出回归）。
- **R6-03（注释/死码，`monsterAi.ts:5-6`、`describeMonsterSpeedSource`）**：文件头注释更新为 t73 语义（默认旧 Web 显式 provisional 包络 `clamp(moveSpeed/260,0.85,2.1)px/tick × tickHz`；`toPxPerSec` 仅 verified/provisional 且带数值时显式覆盖；`moveSpeed<=0 → 0`；`.mob [move speed]` 直接按 px/s 未实证 t3 §5.2 U4）。`describeMonsterSpeedSource`（无生产调用者，grep 仅定义处）保留导出并标 `@deprecated 仅诊断兼容、无生产调用；t73 后语义已过时（返回 'fallback' 只表示 toPxPerSec 非 verified/provisional → 将走 legacy 包络）；新代码读 resolveMonsterProgression().moveSpeedMode`（未删除，避免破坏外部引用）。
- **R6-04（tickHz 口径）**：`resolveMonsterProgression` tickHz 处注释注明：A12 `profile.engine.tickHz=60` 与 `main.ts` 主循环固定 `STEP_MS=1000/60` 一致（stepPx=perTickPx，无歧义）；若未来某 profile tickHz≠60，`moveSpeedPxPerSec=perTickPx×tickHz` 成为相对 60Hz 的加速系数（两义），如需与主循环一致应另行适配（统一 tick 源），当前不改行为。并在 `profile.engine.tickHz` 为有限正数且 ≠60 时追加一条说明性 warning（`[monster.moveSpeed] t78/R6-04：profile.engine.tickHz=… ≠ 60 …`），不改速度、不新增 fallbackUsed 登记、不改变 provisional；测试新增 tickHz=30 有 R6-04 告警、tickHz=60/默认无该告警、tickHz=60 与默认速度一致。
- **R6-05（界外「朝外不动」设计语义）**：在 `monsterAi.ts` `clampMonsterMoveToWalkRect` 注释与本文补注：界外怪「朝界外方向不动」为**设计语义（非 bug、非卡死）**——不拉回边界（不瞬移）、不继续越界；玩家进入界内或到怪内侧后，怪朝界内每 tick 正常移动（例：怪 x=10、goblin 1.153846px/tick → 第 21 tick 进入界内 x=34）。行为不改。
- **R6-06（helper 读回退表，`t73MoveSpeed.test.ts:26-27`）**：`perTick` helper 改为从 `PROVISIONAL_FALLBACKS['ext:monster.moveSpeed.legacyPerTickDivisor'/'…legacyPerTickMin'/'…legacyPerTickMax']` 读取 260/0.85/2.1（不再硬编码；t74 校准/替换回退键后测试自动跟随；同时测试仍显式断言 69.230769/126/51/0 等期望，回退表数值改动会使断言失败并提示同步）。
- 验证（t78）：`npx tsc --noEmit` exit 0；`npx tsc -p tests/data-pvf/tsconfig.json --noEmit` exit 0；`tests/data-pvf` **131/131**（t73MoveSpeed 9/9）；`tests/physics` 43/43；`tests/battle` 56/56；`npm run test:wasm` 5/1140/0 diff；`run-acceptance` 快照（见 §4 环境：dist-consistency 若因 tracked dist 未重建失败属预期，其余应过，acceptance 41/41 保持）；门禁 blockers 0 / warnings 0 / infos 23（R6-01 未补登记前；reverse-ai 补 5 键后应回落 18）——见 `docs/verify/line-b/t78-*`（若存证）。未改速度/步进/界外逻辑、`dungeonEngine`、tracked `dist`、`tests/acceptance`、`scripts/acceptance`、`scripts/audit`。
