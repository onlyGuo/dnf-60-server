# t125：PC 实测待机朝向（t123 证据）——stay 不更新朝向（保持 s.facingLeft）、move/attack 发起面向目标、保留渲染 m.facingLeft —— 2027-01-02

任务：t125（web-engineer-2，attempt `4970a71f-b980-48d0-aa14-053372cf448e`，依赖 t124 已完成），依据 t123 PC 实测 `docs/verify/pc-observed-behavior-part2-2027-01-02.md` §3（`analysis/capture-pc-obs2/shots/**`）与 t122 像素级素材判读（`docs/reverse/monster-facing-material-table.md`、`analysis/facing/**`）。

**结论先行**：`stay` 不转向已在 t124 的 `monsterAi.ts` 落地（`facingLeft: s.facingLeft`，L779），本轮核对确认并补全两向/多状态测试，**未重复改 stay 分支**。但核对中发现两处需要修正/说明：① **出生朝向公式 `facingLeft: mx >= this.px`（L1522 旧行）与 PC 待机样本①相反**（玩家在右、怪在左时该式为 `false` → 素材不翻 → 朝右=面向玩家，而 PC 实测朝左=背对玩家）；任务书里「玩家在右→true→朝左」的推导把不等号方向读反了。本轮新增纯函数 `resolveMonsterSpawnFacingLeft(monsterX, playerX) = monsterX <= playerX`（背离玩家）并在出生处接入，使「怪在左、玩家在右 → 朝左（背对玩家）」与 PC 样本①一致。② `decideMonsterAction` 的 JSDoc 仍写「朝向每 tick 按玩家位置决定（web 现状）」（t124 改行为时未同步注释），已更新为 t123/t125 实测语义。**渲染 `renderMonster` 的 `m.facingLeft`（t122，L6368）未动**。

只改 `monsterAi.ts`（仅加纯函数 + 注释）、`dungeonEngine.ts`（出生朝向一行 + 注释）、新增测试、报告；不改 Java/PVF/矩阵/`scripts/acceptance`；**不重建 tracked dist**。

---

## 1. PC 实测依据（t123 §3 + t122 素材判读）

- 素材原图默认**朝右**（t122 像素判读 14/15 代表怪种：goblin stay f0 红眼/獠牙/木棒在画面右侧；无默认朝左者；全库 flipH 帧 0）。
- 渲染翻转（已由 captain 在 t122 改为 `flipX = m.facingLeft`，`dungeonEngine.ts` L6368）：`facingLeft=true` → 翻转 → 朝左；`false` → 不翻 → 朝右。`drawAniAt` 的 `effFlipX = flipX !== f.flipH` 未改。
- PC 画面样本（t123 §3 表格；放大裁剪图 `analysis/capture-pc-obs2/shots/`）：
  1. `face-idle-left-goblin-f0030.png`（及 f0001/f0060/f0250）：**待机**，玩家在右侧远处（屏幕右 x≈530 全天不动），左侧哥布林（x≈70）→ **朝左（背对玩家方向）**，待机时不转向玩家。
  2. `face-attack-kill2b-f0700-goblins.png`（及 f0350 攻击/命中帧）：玩家靠近并在右侧 x≈340 攻击，三只哥布林并排（x≈90/200/300）→ **三只均朝右（面向玩家）**。
  3. `face-present-f0500.png`（`exp-attack-kill/f_0500`）：玩家在左、画面右侧一只哥布林在玩家右下方 → **朝左（面向玩家）**。
  4. `face-idle-right-goblin-f0030.png`：紧贴玩家脚下的哥布林被玩家身体遮挡 → **无法判定朝向（不做结论）**。
- t123 明确未验证：玩家在怪左侧时的待机朝向、绕后/越过怪物时是否转身、移动中/攻击中的朝向切换节点（左右/绕后矩阵未测全）。本实现只覆盖已实测的「待机不转向」与「靠近/攻击面向玩家」。

---

## 2. 现状核对（t124 之后）

| 路径 | 代码（`src/data-pvf/monsterAi.ts`，t124 后） | 与 PC 样本 |
|---|---|---|
| `stay`（待机） | 返回 `facingLeft: s.facingLeft`（L779；t124 起）；**不**再每 tick 用 `dxToTarget < 0` 重算 | ✓ 样本①：保持输入朝向不转向玩家 |
| `move`（追逐） | `const facingLeft = dxToTarget < 0`（L713）→ 返回 `facingLeft`（L761） | ✓ 样本③：面向玩家（移动中朝向未实测，按目标） |
| `attack` 发起（`stay`→`attack` 直接路径 / `move`→`attack`） | 同一 `if (absDx <= reach && absDy <= tol && attackReady && !attackBlocked)` 分支（L729 附近）→ `facingLeft`（L735）与 `attack.facingLeft`（L742）**按目标重算**；从 `stay` 直接发起也面向目标 | ✓ 样本②：靠近攻击时朝右面向玩家（两向均验证，t125 测试） |
| `attack` 进行中（`s.state === 'attack'`） | `facingLeft: s.facingLeft`（L699）与 `attack.facingLeft`（L706）保持 | ✓ 未实测，保持现状 |
| `damage`/`damage2`/`down`（受击/倒地） | `action: 'hit'`，`facingLeft: s.facingLeft`（L656/L658）保持 | t94 现状未改（t123/t122 无受击朝向证据） |
| `dead` / `frozen`（suspended） | `facingLeft: s.facingLeft`（L642/L646）保持 | 保持现状 |
| 引擎写回 | `m.facingLeft = decision.facingLeft`（`dungeonEngine.ts` L5411，**唯—一处** `m.facingLeft` 赋值）；`attack` 状态分支不写 `m.facingLeft`（只读作输入/攻击盒）；`damage/down/dead/frozen` 分支在决策前 `continue` | 决策输出驱动朝向 |
| 渲染 | `drawAniAt(r, aniPath, sx, drawY, animClock, m.facingLeft, 0, 0, alpha)`（L6368，captain t122 改） | ✓ 保留不动 |

探针实测（`decideMonsterAction`，`A12_BASELINE_PROFILE` + goblin caps；reach 72、冷却 99999 时 |dx|≤40 走 stay、≥70 走 move）：

- `stay`：输入 `facingLeft=true`、目标在右近处（冷却中）→ `action=stay, facingLeft=true`；输入 `false`、目标在左 → `stay, facingLeft=false`；skillCooldowns / `actionAiGate:'veto'` / `attackUnavailable` 门控 → 同样保持；dx=0 → 保持输入朝向。
- `move`：输入 `facingLeft=true`、目标在右远 → `move, facingLeft=false`；反向 → `true`；`state='move'` 输入同样按目标。
- `attack` 发起：从 `stay`（`facingLeft` 与目标相反）且冷却就绪、目标在 reach 内 → `action=attack, nextState=attack, facingLeft=false`（玩家在右）/`true`（玩家在左），`attack.facingLeft` 同步。
- `attack` 进行中（`stateMs=0`, `attackDidHit=false`）：输入 `facingLeft=false`、玩家在左 → 保持 `false`；输入 `true`、玩家在右 → 保持 `true`。
- `damage`/`damage2`/`down`/`dead`/`suspended`：两向输入均保持 `s.facingLeft`（`action` 分别 `hit`/`dead`/`frozen`）。

---

## 3. 本轮改动（最小）

### 3.1 `src/data-pvf/monsterAi.ts`

- 新增导出纯函数 `resolveMonsterSpawnFacingLeft(monsterX: number, playerX: number): boolean`（L508-519；函数体 L517-519）：返回 `monsterX <= playerX` —— **出生朝向 = 背离玩家**（怪在玩家左侧 → `true` → 朝左/背对；怪在玩家右侧 → `false` → 朝右/背对；同 X → `true` 沿用旧式等号侧语义，PC 未实测）。注释写明 PC 样本①依据与旧式 `mx >= px` 的差异。
- `decideMonsterAction` 的 JSDoc（L521-530）：「朝向每 tick 按玩家位置决定（web 现状）」→ 改为 t123/t125 语义：**stay 保持 `s.facingLeft`（不重算）**；`move`/发起 `attack` 按目标 `facingLeft = dxToTarget < 0`；`attack` 进行中/hit/down/dead/frozen 保持 `s.facingLeft`。
- **`stay` 分支代码未改**（t124 已为 `facingLeft: s.facingLeft`，L777-779 注释保留）；`move`/`attack`/`hit`/`dead`/`frozen` 分支逻辑未改。

### 3.2 `src/dungeonEngine.ts`

- 导入 `resolveMonsterSpawnFacingLeft`（L29）。
- 出生朝向：`facingLeft: mx >= this.px` → `facingLeft: resolveMonsterSpawnFacingLeft(mx, this.px)`（L1523-1526，附注释：t123 PC 样本① 玩家在右远处、左侧哥布林待机 → 朝左背对；旧式在「玩家在右、怪在左」给 `false` → 朝右面向玩家，与 PC 相反；之后 stay 保持，move/attack 发起面向玩家）。
- **未改**：`m.facingLeft = decision.facingLeft`（L5411）、`renderMonster` 的 `m.facingLeft`（L6368）、`isBackHit` 判定、玩家 `pFacingLeft`、t124 的 AI 门控/轮转/冷却逻辑、captain 的 t122 渲染修正。
- 说明：`placePlayerAtRoomEntry`（L1260-1289）在怪物生成（L1509+）之前设置 `this.px`，故出生朝向使用房间入口处的玩家位置。首次进入（dx=0）玩家在左入口（`px=minX+92`）；方向性入口（dx>0 / dx<0）按 `pg[0]/pg[1]`。

### 3.3 测试

- 新 `tests/battle/t125IdleFacing.test.ts`（10 项）：
  1. `T125-STAY-HOLD`：stay 传入与目标相反的 `facingLeft` → 保持（两向）；冷却中 / `skillCooldownsMs` / `actionAiGate:'veto'` / `attackUnavailable` 门控下保持；dx=0 保持输入朝向。
  2. `T125-MOVE-TARGET`：move 按目标（两向；输入朝向相反也翻转；`state='move'` 输入同样）。
  3. `T125-ATTACK-FACES-TARGET`：靠近且冷却就绪 → attack 面向玩家（两向；`stay→attack` 与 `move→attack`；`attack.facingLeft` 同步）。
  4. `T125-ATTACK-IN-PROGRESS`：攻击进行中保持 `s.facingLeft`（两向，玩家在背后也不转）。
  5. `T125-HIT-DOWN-DEAD-FROZEN-HOLD`：`damage`/`damage2`/`down`/`dead`/`suspended(frozen)` 保持（两向）。
  6. `T125-SPAWN-FACING`：出生朝向纯函数两向（`(70,530) → true` 朝左背对；`(530,70) → false` 朝右背对；同 X → true）＋与旧式 `mx >= px` 在样本①的相反性对照。
  7. `T125-AI-SOURCE`：`monsterAi.ts` 源码锚点（stay 返回块 `facingLeft: s.facingLeft` 且不含按目标 `facingLeft`；attack 发起分支与 move 分支用 `facingLeft` 变量、attack.facingLeft 同步；attack 进行中 `s.facingLeft` 保持）。
  8. `T125-ENGINE-SPAWN`：真实 `onDungeonRoom` 后 `mob.facingLeft` — 怪在玩家右侧（x=320，入口 px≈136）→ `false`（朝右背对）；怪在玩家左侧（x=60）→ `true`（朝左背对，PC 样本①）。
  9. `T125-ENGINE-IDLE`：真实 `stepDungeon` tick（fake catalog/anis，foreman 单动作无 `[cooltime]` → `attackReady` 走整体 `aiCooldownMs`）：**两向**验证 — 玩家在右、怪在左（出生朝左）→ 冷却中（`aiCooldownMs=99999`、距离在 reach 内）`stay` 且 `facingLeft` 保持 `true`（多帧）；冷却清零 → `state='attack'`、`facingLeft=false`（面向右的玩家）；攻击中把玩家移到背后（左）→ 仍 `attack` 且 `facingLeft=false`（不转身）。反向：玩家在左、怪在右（出生朝右）→ stay 保持 `false` → attack 面向左 `true`。
  10. `T125-ENGINE-SOURCE`：`facingLeft: resolveMonsterSpawnFacingLeft(mx, this.px)` 在；旧 `facingLeft: mx >= this.px` 不在；`m.facingLeft = decision.facingLeft` 存在且 `m.facingLeft` 赋值全文件仅 1 处；`drawAniAt(… m.facingLeft …)` 保留；去注释代码不含 `!m.facingLeft`。
- 既有测试未改：`t88-monster-facing.test.ts`（T88-FACING/RENDER/AI、T88-CLOCK）、`t101ActMonsterAnis.test.ts`、`t102-attack-speed.test.ts`、`t124AiGate.test.ts`（含 `T123-STAY-FACING`）、`t124EngineRotation.test.ts`、`t103`、`t62`、`t66`、`t55`、`t80` 等全部通过（见 §5）。

---

## 4. 改动文件

- 改：`web-client/src/data-pvf/monsterAi.ts`（新纯函数 L508-519 + JSDoc 更新 L521-530；`stay` 分支代码未改）
- 改：`web-client/src/dungeonEngine.ts`（导入 L29；出生朝向 L1526 用 `resolveMonsterSpawnFacingLeft` + 注释）
- 新：`web-client/tests/battle/t125IdleFacing.test.ts`（10 项）
- 新：`docs/verify/t125-idle-facing.md`（本报告）、`docs/verify/t125-gate.json`、`docs/verify/t125-behavior-drift.json`

**未改**：Java、`game-files`、PVF、`tests/acceptance/*`、`docs/test/acceptance-matrix.md`、`scripts/acceptance/*`、`tests/baseline/*`、`tests/battle/t88*`/`t101*`/`t102*`/`t124*`、`data-pvf/aiParser.ts`、tracked `dist/`（`index-CxSgU7TF.js` 767,644 B / 08:38:39 未动）。`monsterAi.ts`/`dungeonEngine.ts` 中 t124 与 captain t122 的既有改动保留。

---

## 5. 测试与门禁

| 命令（cwd=`web-client`） | 结果 |
|---|---|
| `npx tsc --noEmit` | **exit 0** |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t125IdleFacing.test.ts` | **10/10 pass** |
| `… --test tests/battle/*.test.ts` | **190/190 pass**（t124 后 180 + t125 10） |
| `node --test tests/data-pvf/*.test.ts` | **183/183 pass** |
| `… --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts` | **52/52 pass** |
| `node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts` | **41/41 pass** |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/*.test.ts` | **72/72 pass** |
| `node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test tests-protocol-ui/*.test.ts` | **32/32 pass** |
| `node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts` | **11/11 pass** |
| 相关回归（t88/t101/t102/t103/t124AiGate/t124EngineRotation/t62/t66/t55/t80，改出生朝向后先跑） | **77/77 pass**（含 t88 T88-AI 现有 stay 用例） |
| `npm run build -- --outDir %TEMP%\t125-dist-out --emptyOutDir` | **exit 0**（`✓ built in 1.25s`；`index-B5s1MVga.js` 783,105 B、`index-CoKsg9pB.css` 5,040 B、`pvfWorker-198r-1f8.js` 88,440 B；临时目录已删除）；tracked `dist/index.html` 仍 08:38:39、`index-CxSgU7TF.js` 767,644 B 未变 |

门禁（2027-01-02 10:4x，cwd=仓库根）：

| 门禁 | 结果 |
|---|---|
| `node web-client/scripts/audit/scan-unverified-semantics.mjs --out %TEMP%\t125-gate.json --quiet` | **exit 0**；`summary {blockers:0, warnings:0, infos:50, consumedSemantics:107, fallbacks:132, fallbackConsumed:40, codeMagic:921, commentMagic:449, ignoredHits:472}` |
| 同上 `--strict --out %TEMP%\t125-gate-strict.json --quiet` | **exit 0** |
| `node web-client/scripts/audit/scan-behavior-drift.mjs --out %TEMP%\t125-drift.json --quiet` | **exit 0**；`{blockers:0, warnings:0, infos:0, models:4}` |
| 同上 `--strict --quiet` | **exit 0** |
| `scan-behavior-drift.mjs --demo t48 --quiet` | **exit 2**（期望反例） |

- 无新增 blocker / warning；`infos=50` 同前；`codeMagic 921` 同前；`commentMagic 447→449`、`ignoredHits 471→472`（本轮新增注释/纯函数命中，如实记录）；`coverage {discovered:75, scanned:14, missing:61}`（与 t124 后一致——未新增 src 文件；`monsterAi.ts`/`dungeonEngine.ts` 不在 14 个扫描文件内）。归档：`docs/verify/t125-gate.json`（691,611 B）、`docs/verify/t125-behavior-drift.json`（3,181,876 B）。
- 未跑 `tests/baseline`（t125 只改 src，tracked dist 按约定不重建；t121/t124 后 `dist-consistency` 已为预期失败 13/14，待 captain 统一重建 dist 后复跑）。

---

## 6. 遗留 / 待证

1. **出生朝向 = 「背离玩家」为唯一 PC 样本的对称泛化**：t123 只给出「怪在玩家左侧待机 → 朝左」（样本①，玩家在右远处 x≈530、怪在左 x≈70）。本轮改为 `monsterX <= playerX`（怪在左→朝左、怪在右→朝右，两侧均背对玩家）；其中「怪在玩家右侧（玩家在左）待机 → 朝右」无 PC 实测（t123 §3 明列未验证）。同 X（dx=0）保留旧式等号侧语义 `true`（朝左），PC 未实测。旧 web 的 `mx >= px` 是「面向玩家」；PC 样本①证明待机时不是面向玩家——若后续 PC 样本显示出生朝向与玩家位置无关（如固定朝左/朝右或由 `.map` 出生朝向决定），需再校准此纯函数。`GAP-MON-09`（出生朝向未实证）仍未关闭。
2. **PC 待机样本①中怪「不追玩家」**：PC `exp-idle-monster` 8 s 零输入里，玩家在右 x≈530 不动、左侧哥布林保持待机（x≈70、朝左）。web 的 AI（`decideMonsterAction`）在 |dx| 超过 `reachPx × chaseFactor` 时进入 `move` 追逐并**面向玩家**——这是 web 的追击回退行为（t66/provisional，无 `.ai` 完整选招/视野逻辑；t124 仅 29/470 可求值 Action.ai）；本任务只按 t123 实测修「待机（stay）不转向」与「靠近/攻击面向目标」，**未改**「远处是否追击/何时察觉玩家」的 AI 行为。因此在 web 中「玩家在右远处时左侧怪保持朝左 stay」只会在 stay 条件（冷却中/门控/停步阈值内等）出现；若要完整复现样本①（远距离待机不追），需另行处理 AI 视野/think 语义（待 PC 更多实测）。
3. **受击/倒地/死亡/冻结/攻击进行中的朝向保持**：t94 现状未改（t123/t122 未提供受击/绕后/移动中转向证据）；断言只覆盖保持现状。`dx=0`、玩家绕后越过怪物、移动中切换节点均未实测。
4. **`monsterAi.ts` 的 `stay` 分支未在本轮改动**：t124 已实现 `facingLeft: s.facingLeft`；本轮只补测试与注释。若 reviewer 期望 t125 内出现源代码 diff，请以 t124 为行为改动主体 + t125 的出生朝向修正（`resolveMonsterSpawnFacingLeft`、`dungeonEngine.ts` L1526）为准。
5. **新增纯函数未进 profile**：`resolveMonsterSpawnFacingLeft` 是布尔规则常量（无阈值/魔法数字）；未新增 `PROVISIONAL_FALLBACKS` 键。若后续想 profile 化「出生朝向策略」，可迁 `lineA` 并登记；当前未做（如实标注 provisional 依据仅 1 个样本）。
6. **tracked dist 未重建**：仍为 captain 08:38:39 的 `index-CxSgU7TF.js` 767,644 B；t121/t124/t125 的源码改动待 captain 统一重建（临时构建产物 `index-B5s1MVga.js` 783,105 B 已删除）。`tests/baseline` 的 `dist-consistency` 预期 13/14，重建后应恢复。
7. **t124 遗留不变**：CE-07 仅 29/470 Action.ai 子集、CNRDAIThink 枚举未确认、轮转为冷却近似、`[attack info]` 按动作索引未接、带 `[attack motion]` 多动作怪不启用轮转、冷却写回时机/语义待证——见 `docs/verify/t124-ai-gate.md` §6。

---

## 7. 复审记录

（待 reviewer 复审后追加。）