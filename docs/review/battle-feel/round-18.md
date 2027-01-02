# 战斗体验复审 · 第 18 轮（t121 提示第四批 / t122 素材朝向更正 + 渲染修复 / t124 `.ai` 最小门控 + 多动作轮转 / t125 待机朝向 + 出生背离；最终 tracked dist `index-B5s1MVga.js`）

- 审查者：`reviewer`；任务 `t127`（attempt `64602d21-a893-4091-a533-e9888a070402`，Kind=work，需回填 verdict）；时间 2027-01-02 10:49–11:45（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`。
- 被审：`t121`（web-engineer-2，attempt `d27b0066-671f-4448-adf3-0ec349585752`，提示第四批）、`t122`（reverse-ai 素材判读 + captain 直接改 `renderMonster`/t88/t101，09:22–09:26）、`t124`（web-engineer-1，attempt `2fd9103a-cb7b-49b3-9cd2-7b5e108b114f`，`.ai` 门控 + 轮转）、`t125`（web-engineer-2，attempt `4970a71f-b980-48d0-aa14-053372cf448e`，待机朝向 + 出生背离），以及 captain 10:48:48 重建的最终 tracked dist。
- 依据：`docs/verify/t121-hint-batch4.md`（`4ed48a8f95f9c5d8…`，35,250 B，09:37:34）、`docs/verify/t124-ai-gate.md`（`76d334ccdc910632…`，29,895 B，10:16:16）、`docs/verify/t125-idle-facing.md`（`1a18e3a80cfa9d7e…`，17,829 B，10:47:28）、`docs/reverse/monster-facing-material-table.md`（`58b5a8c3155d7e98…`，21,156 B，09:22:56）、`docs/verify/t122-facing-material-evidence.md`（`246da5a35674be2a…`，09:23:15）、`docs/verify/pc-observed-behavior-part2-2027-01-02.md`（`6a55c849a39eaa8b…`，19,976 B，09:38:32）、`docs/verify/line-a/t122-monster-facing-fix.md`（`c3308fe44670ab8d…`，3,488 B，09:26:53）；t109 审计、t3 `monster-dungeon-ai.md`、round-13..17 复审。
- 写范围：**只写本文件** + `%TEMP%` 探针/临时构建（`t127-build-*/`、`t127-gate*.json`、`t127-behavior*.json`、`t127-demo-*.json`、`t127-probe*`/`t127-ai-probe*`/`t127-facing-probe*`/`t127-mobstat*`/`t127-veto-probe.test.ts`、`t127-action-ai.json`、`t127-mobs.json`、`t127-ai-gate-map.json`、`t127-state05-crops/`）。未改产品源码 / 测试 / audit 脚本 / dist / 其它文档；captain 的 `run-acceptance` 自动产物（`scripts/acceptance/artifacts/*`、`docs/verify/t126-run-acceptance.log`）由该进程重写，未手工触碰。
- **不采信自述**：以下为本轮读码、真实 PVF 字节（`game-files/ch12/Script.pvf`，`web-client/tools/pvf_reader.py` 只读）、独立探针、独立测试/门禁/临时构建的结果。

---

## 0. 结论

**verdict = `needs_revision`（按契约任务状态 failed）。**

- **通过的部分**：最终 tracked dist 与当前源码独立构建 **6/6 逐字节一致**；t122 的素材朝右判读、`renderMonster` 改 `m.facingLeft`、t88/t101 断言反转、t125 的 `resolveMonsterSpawnFacingLeft`（`monsterX <= playerX`）与引擎两向朝向、stay 保持、move/attack 面向目标均经独立复核成立；t121 的提示第四批（任务面板 / NPC 气泡 / 区域名 PVF / 浮字 kind / 系统消息 / genericErrors）经读码、真实 PVF 核对与独立测试复跑通过——**t97 `state-05` 的任务面板标题经我独立放大确认是「进行中的任务 (Q)」**（Q 为快捷键提示，带右下尾的圆环；t97 文字记录的「(0)」是 OCR 误读，t121 的判读成立、不是误读）；全部测试、门禁与 captain run-acceptance **17/17、405/405、fail 0** 均通过。
- **需修订（medium）**：`t124` 的 `.ai` 门控还有一个**报告未披露、测试未覆盖的行为分支**：`parseActionAi` 的 `ready` 也包含 29 个「纯 `[return] int`」（无 `[think]` 条件）的 Action.ai；引擎门控条件 `m.actionAiProgram.skillChecks.every(...)` 对空数组为真 → 这些程序会被求值，值为 **-1** 时判 `veto`（永不发起攻击）。我独立统计真实 PVF：470 个 Action.ai 中 `ready=true` 为 **58 个**（29 个带 cooltime 条件 + 29 个纯 return：26 个 -1、2 个 0、1 个 1），而 t124 报告只写「严格可求值 29 个」；再经 `pickMonsterActionAiPath` 对 1135 个真实 `.mob` 映射：**546** 个 pick 非空 → 473 个 unknown、**41 个 mob 映射到纯 return 程序**（38 个值 -1）、32 个映射到 cooltime 程序；38 个纯 -1 mob 中 **13 个带攻击动作**（`at_5t` atk6、`shavante` atk8、`kungfulizard` atk16、`gatling_tower` atk5、`rx78`×2、`glig/defend|glig|runaway` 各 1/2/2、`goblin_serve1/5/serve` 各 4、`timerunner` 2 等）且均带 `[cooltime]` 数组 → 引擎会在 Action.ai 懒加载完成后**永久 veto 它们**。我用真实引擎 harness（t124EngineRotation 的 `PvfDungeonEngine.stepDungeon` harness，把 Action.ai 文本换成纯 `[return] -1`）验证：首 tick 发起动作 0 后，加载完成后的 **240 tick 内 `launches=0`**（仅 35 帧是已在进行的攻击）。按 t3「Action.ai 返回 -1 = 不攻击」的语义，这**可能是符合 PVF 的正确行为**（`monster/newmonsters/riding/shavante/ai/action.ai` 注释即「탑승물은 AI 를 사용하지 않습니다!」= 坐骑不使用 AI；treasurebox/present_box/goblin_serve 等为事件物），但 t124 报告 §3.1/§4.2/§4.4/§6#1 只写「严格可求值 29 个（29/470）」，**未披露**还有 29 个纯 return 程序同样 ready、未披露 38 个 -1 mob 会被 veto（尤其 13 个带攻击动作的怪从「会攻击」变为「不再攻击」）、也没有测试覆盖纯 return 的 ready/veto 路径。这属于「报告与实现口径不一致 + 真实行为变化未披露、未测试」，需更正后再 pass。

---

## 1. 快照与字节绑定（10:49 冻结；复核时无漂移）

| 文件 | sha256 前 16 | 大小 (B) | mtime | 说明 |
|---|---|---|---|---|
| `dist/assets/index-B5s1MVga.js` | `9decf87341292848` | 783,105 | 10:48:48 | 最终入口；全哈希 `9decf873412928488eb3bb66b61de458f277da895ad8313a94805d38921e86d2` |
| `dist/assets/pvfWorker-198r-1f8.js` | `3525c8f4ab49662b` | 88,440 | 10:48:48 | 未变 |
| `dist/assets/index-CoKsg9pB.css` | `22f00de222a73bdf` | 5,040 | 10:48:48 | 未变 |
| `dist/index.html` | `0f57a2cf20a208de` | 5,057 | 10:48:48 | 引用 `./assets/index-B5s1MVga.js`；旧 `index-CxSgU7TF.js`、`index-DGmLzcPJ.js` 均不存在（Test-Path false） |
| `dist/wasm/core.wasm` / `wasm_exec.js` | `59b75e7271e1ef37` / `4703f2fbe910e05f` | 5,133,579 / 17,567 | 07:52:14 / 21:29:03 | 未变 |
| `src/main.ts` | `3c64d0aad04d0ddd` | 279,058 | 09:31:32 | t121 接线（t110–t116 保留） |
| `src/dungeonEngine.ts` | `efd2dee2027abfee` | 315,614 | 10:42:55 | t121 浮字 + captain t122 facing + t124/t125 接线 |
| `src/data-pvf/monsterAi.ts` | `0135c3a7f3b9d660` | 66,558 | 10:42:25 | t124 门控/轮转 + t125 `resolveMonsterSpawnFacingLeft` |
| `src/data-pvf/aiParser.ts`（新） | `4e11c1c01bc65930` | 15,971 | 10:11:47 | `.ai` 最小解析/求值/路径选择 |
| `src/data-pvf/index.ts` | `27fc66873d22e098` | 991 | 09:40:09 | 导出 t124 |
| `src/pvfPanels.ts` | `654a6701ff96b9fe` | 108,009 | 09:25:19 | t121 任务面板/区域名接入 |
| `src/pvfCatalog.ts` / `pvfWorker.ts` / `resourceManager.ts` | `cfcdb261…` / `8e5006a3…` / `180e4e46…` | 137,461 / 45,158 / 11,881 | 06:37 | 未变 |
| `src/hints/questHud.ts`（新） | `d04039bde93dabe4` | 6,906 | 09:16:27 | — |
| `src/hints/worldAreaNames.ts`（新） | `14cebd7b31ea8764` | 4,573 | 09:23:46 | — |
| `src/hints/genericErrors.ts`（新） | `0724ad7145a03756` | 5,214 | 09:30:47 | — |
| `src/hints/systemMessages.ts`（新） | `a16cc2544f6883e3` | 2,561 | 09:26:27 | — |
| `src/data/profiles/ch12.lineA.json` = `core/sim/profiles/ch12.lineA.json` | `fd5dbaac68f44dad` | 10,537 | 08:15:09 | 未变（t121 genericErrors 新 kind 键未写入，报告 §7#6② 已如实） |
| `src/data/physicsProfile.ts` | `4b405b2599d593d5` | 75,098 | 08:15:57 | 未变 |
| `src/hints/guideBar.ts` / `tutorialTips.ts` / `chatHint.ts` / `npcMenu.ts` / `worldTooltip.ts` | 未变（见 round-15/16/17） | — | — | — |

- **独立构建一致性**：`npx vite build --outDir %TEMP%\t127-build-<id> --emptyOutDir`（exit 0，8.36s）与 tracked dist 归一化后 **6/6 IDENTICAL**（index-B5s1MVga.js 783,105 `9decf873…`、pvfWorker-198r-1f8.js 88,440 `3525c8f4…`、CSS 5,040 `22f00de2…`、index.html 5,057 `0f57a2cf…`、core.wasm 5,133,579 `59b75e7271e1…`、wasm_exec 17,567 `4703f2fbe910…`）；`extra in tracked: []`。临时目录 `%TEMP%\t127-build-*/`（路径存 `t127-build-dir.txt`）。
- 复核 `tests/baseline/*.test.mjs`：**14/14 pass**（含 `dist 与当前 src 重建产物等价` 与 `dist/index.html 引用入口存在`——captain 重建后已恢复；t121 报告中该 1 项失败是当时未重建 dist 的预期快照）。

---

## 2. t122 素材朝向更正 + 渲染修复 / t125 待机朝向 + 出生背离 —— 通过

### 2.1 t122 素材判读与 t123 PC 实测 —— 成立

- **素材判读（独立看原图）**：`analysis/facing/heads/goblin__stay__f0__head.png` 目视：红眼、尖耳、吻部/獠牙在画面**右侧**，朝向 → 右；`analysis/facing/red-eye-metric.json` 15 个代表怪种（goblin、foreman_gonlinitem、botticelli、chiefmong、blackscalemoussambani、babydragon、bantu* 等）**无一条 `leftHalf > rightHalf`**：goblin `redPixels 135 / left 39 / right 96 / centroid 0.58`、foreman `18 / 0 / 18 / 0.796`、botticelli `1953 / 171 / 1782 / 0.623`。t122 报告「14 个可判读怪种默认朝右、chiefmong 正面视角对称不能判左右」成立（chiefmong metric 有右偏红点但目视对称，报告保守标「未能判定」，可取）。
- **t123 PC 实测**（`docs/verify/pc-observed-behavior-part2-2027-01-02.md` §3）：待机样本（玩家右远 x≈530、左侧哥布林 x≈70）→ 怪**朝左/背对玩家**；靠近攻击样本（三只哥布林）→ **朝右面向玩家**；玩家在左、画面右侧哥布林 → **朝左面向玩家**；并如实标明左/右/绕后完整矩阵**未测全**。t122/t125 报告未夸大（「待机不追」与 web 远距 move 追的差异见 §2.4 遗留）。

### 2.2 `renderMonster` 与 t88/t101 反转 —— 正确

- `dungeonEngine.ts:6368` `const res = this.catalog.drawAniAt(r, aniPath, sx, drawY, animClock, m.facingLeft, 0, 0, alpha)`（t122 修正）；`!m.facingLeft` 在 `src/` 仅剩注释（L6366），`monsterFlipX` 无命中。逻辑朝向、单侧攻击盒/命中判定（`m.facingLeft`）读码未改。
- t88 断言已反转为新行为：`T88-FACING` 断言 `m.facingLeft` 且 `code.includes('!m.facingLeft')===false`、`code.includes('monsterFlipX')===false`；`T88-RENDER` 用真实 `renderMonster` + fake `drawAniAt` 捕获：`facingLeft=false → flipX=0`、`true → flipX=1`，命中/dead/攻击中同步；`T88-AI` 仍过。`t101` L115 锚点为 `m.facingLeft`。独立复跑：`t88-monster-facing.test.ts` **6/6 pass**、`t101ActMonsterAnis.test.ts` **6/6 pass**。

### 2.3 t125 出生朝向 + stay 保持 + 引擎两向 —— 通过

- `monsterAi.ts:517-519` `export function resolveMonsterSpawnFacingLeft(monsterX, playerX): boolean { return monsterX <= playerX }`；`dungeonEngine.ts:29` 导入、`:1526` `facingLeft: resolveMonsterSpawnFacingLeft(mx, this.px)`（`placePlayerAtRoomEntry` 在怪物生成前设置 `this.px`）。
- 独立探针：`(70,530)=true`（怪左玩家右→facingLeft true→flipX=true→朝左背对）、`(530,70)=false`、`(100,100)=true`（同 X 沿用旧式等号侧，PC 未实测）。
- `monsterAi.ts` 朝向分支：`const facingLeft = dxToTarget < 0`（L711-713）用于 attack 发起（L735、attack.facingLeft L742）与 move（L761）；`s.state === 'attack'` 保持 `facingLeft: s.facingLeft`（L699、attack.facingLeft L706）；`hit`（L656/658）、`dead`（L642）、`frozen`（L646）保持；最终 `stay` 返回 `facingLeft: s.facingLeft`（L779）。引擎 `m.facingLeft = decision.facingLeft`（L5411 附近）为唯一写回。探针：attack 进行中输入 facingLeft=false/目标在左 → 仍 `attack facingLeft=false`；true/目标在右 → 仍 true。
- **已知差异（t125 报告 §6#2 已如实）**：web 的 AI 在 |dx| 超过 reach×chaseFactor 时会 `move` 追玩家（我的 goblin 探针：冷却 99999、目标在 650/350 远时仍 `move` 并面向目标；仅近距/停步阈值内才 `stay`）。t123 待机样本①（玩家远在右、左侧怪保持待机朝左不追）只对应 web 的 stay 条件场景；「远处不追」未改、GAP-MON-09 未关。报告未夸大。
- `t125IdleFacing.test.ts` **10/10 pass**（含 `T125-STAY-HOLD`、`T125-MOVE-TARGET`、`T125-ATTACK-FACES-TARGET`、`T125-ATTACK-IN-PROGRESS`、`T125-HIT-DOWN-DEAD-FROZEN-HOLD`、`T125-SPAWN-FACING`、`T125-AI-SOURCE`、`T125-ENGINE-SPAWN`、`T125-ENGINE-IDLE`（真实 `stepDungeon` 两向：玩家右/怪左 stay 保持 true→冷却清零 attack facingLeft=false→攻击中玩家移到背后仍 false；反向同理）、`T125-ENGINE-SOURCE`）。`t124AiGate` 的 `T123-STAY-FACING` 仍过。

---

## 3. t124 `.ai` 门控 + 多动作轮转 —— 通过（实现本身）但存在未披露/未测试的纯 `[return]` 门控（R18-F1）

### 3.1 读码与真实数据核对（成立部分）

- `aiParser.ts`：只解析第一个 `[ai pattern]` 块；支持 `[think] [void] \`is the skill in cooltime()\` n … [true]/[false] … [/think]` 与 `[return] int`；`[import ai]`、`[return str]`、其它条件、缺分支、未知 tag 一律计 unknown、不抛；`ready = nodes.length > 0 && unknownCount === 0 && returns.length > 0`；`evaluateActionAi` ready=false → unknown，按冷却分支返回 value。`pickMonsterActionAiPath`：各难度 aiPattern 中 `action.ai` 全部存在且路径一致才返回、否则 null（不猜难度）。
- **独立统计（本人从 `Script.pvf` 导出全部 470 个 `monster/**/action.ai`，用 TS `parseActionAi` 逐个解析）**：470 个、解析异常 0；**`ready=true` 58 个**：其中「带 cooltime 检查」29 个 +「纯 `[return]`（无 think）」29 个（逐值：value **-1** 26 个、**0** 2 个、**1** 1 个）；`notReady` 412。三指定怪：`botticelli` ready=false（imports `first.ai`/`second.ai`）、`chiefmong` ready=false（skillChecks `[2]` 仅诊断）、`foreman` ready=false（skillChecks `[0]`）；`monster/mj/ai/action.ai` ready=true（skillChecks `[8]`，`[false]→8`/`[true]→-1`，块注释旧树被剥）——与 t124 报告 §3.1/§3.3 一致；`botticelli` `pickMonsterActionAiPath=null`（normal/expert/master/king=`ai/Action.ai`，**hero=`ai/Action1.ai`** 不一致），`chiefmong`/`foreman` = `ai/Action.ai` 与报告 §3.2 一致。
- `monsterAi.ts`：`selectMonsterAttackAction` 读码：count≤1 / 无 cooltime / 无冷却数组 → `enabled:false`（回退 `[0]`）；从 `(last+1)%count` 起、`attackIndex = attackActionAttackIndex[i] ?? i`、越界或非有限冷却跳过；`rem≤0` 选中且 `available:true`；全部冷却 → `available:false`（不发起）；全无效 → `enabled:false`（不永久禁攻）。探针：single → enabled false；chiefmong 首次 → `{enabled:true, actionIndex:0, attackIndex:1, available:true}`；索引 1 冷却中、last 0 → 选 actionIndex 1（attackIndex 1）——与报告 §4.2 一致（注意 last=0 后动作 2 共享索引 1，报告 §3.3/§5.1 的 botticelli 共享索引跳过逻辑由 t124AiGate 测试覆盖）。攻击门控：`attackReady` 取 `skillCooldownsMs[attackIndexUsed]`（缺省回退整体 `aiCooldownMs`）、`attackBlocked = attackUnavailable===true || actionAiGate==='veto'` → 不发起（L721-726）。
- 引擎接线（读码）：`ensureMonsterActionAi`（L5528+，懒加载/回填/缓存/永不抛）、每 tick 递减 `skillCooldownsMs`、`sel = selectMonsterAttackAction({...})`、`actionAiGate` 求值（L5370-5383）、`selectionOverrides` 覆盖 `attackIndex`、发起时写 `m.attackIndex/m.attackActionIndex/m.lastAttackActionIndex`、`attack` 结束写回 `m.skillCooldownsMs[m.attackIndex]`、`monsterAttackAniInput(m, actionIdx)` 当 `actionIdx>0` 取 `attackActionAnis[actionIdx] ?? 首动作`。`t124AiGate.test.ts` **10/10**、`t124EngineRotation.test.ts` **1/1** 通过（真实 tick 动作 0→1、写回 cds[0]、foreman Action.ai unknown 不门控）。
- 报告已如实列出的遗留：CE-07 仅最小子集；CNRDAIThink 条件枚举未确认；三指定怪 Action.ai unknown、实际仅为多动作冷却轮转；轮转是冷却近似非 PC 选招；**`[attack info]` 未按选中动作索引切换**（`m.attackAtkPath` 仍首非空 `.atk`，`monsterReachInput` 仍取其 hit info；`[rg]` `attackAtkPath: mobAtkPaths[i]`、L5571 用 `m.attackAtkPath` 确认；chiefmong 空 info、botticelli 部分空——选中空 info 动作时仍可能按首 `.atk` 判定——报告 §6#5 已明确列为风险）；带 `[attack motion]` 的多动作怪不启用轮转（见 R18-F2 的数字/机制更正）；初始冷却/写回时机 provisional；Action.ai 异步回填前无门控（§6#9）。

### 3.2 R18-F1：纯 `[return] int` 的 Action.ai 也 `ready` 并进入引擎门控（veto -1）—— 未披露、未测试，影响 13 个带攻击动作的真实 mob

- **代码事实**：`aiParser.ts:347-348` `ready = nodes.length > 0 && unknownCount === 0 && returns.length > 0` —— 纯 `[return] int` 程序（nodes 仅一个 return 节点、unknownCount=0、returns=[int]）也是 `ready=true`；`dungeonEngine.ts:5370-5383` 门控条件为 `m.actionAiProgram && ready && Array.isArray(skillCooldownsMs) && length>0 && m.attackIndex>=0 && <length && m.actionAiProgram.skillChecks.every(idx => 合法)` —— **`skillChecks=[]` 时 `.every` 恒真** → 判断成立 → `evaluateActionAi` 返回 `{status:'value', value:-1}` → `actionAiGate='veto'` → `monsterAi.ts:725-726 attackBlocked=true` → 不发起攻击（回退 stay/move）。
- **报告口径不一致**：t124 报告 §3.1 说「『条件全为 `[void] \`is the skill in cooltime()\`` 且无 import/return str/其它条件』的严格可求值样本 **29** 个」、§4.4 L120「真实 29 个纯 cooltime 样本多为多动作」、§6#1「只支持 is the skill in cooltime() 条件与 [return] int …… 真实 470 个 Action.ai 中严格可求值**仅 29 个**」——**未提**另有 29 个「纯 `[return] int`」程序同样 `ready=true`（470 中 `ready=58`），也未提这些纯 return 程序会被引擎求值。§1 的「只有整树条件全部为 cooltime…才标 ready」与 §4.1 给出的公式（允许无 think 的 return）也自相矛盾。
- **真实 PVF 影响面（本人独立映射）**：`pickMonsterActionAiPath` 对 1135 个真实 `.mob`（PVF 中 `.mob` 条目 **1135**、无重复；报告写 1134，见 R18-F3）→ 546 个 pick 非空：473 个解析到 unknown（不门控）、**41 个 mob 映射到纯 return ready 程序**（值 -1 38 个、0→2 个、1→1 个）、32 个映射到 cooltime ready 程序（29 个程序被多个 mob 共享）；**38 个纯 -1 mob 中 13 个带攻击动作**（`at_5t` 6 动作/cool8、`shavante` 8/8、`kungfulizard` 16/16、`gatling_tower` 5/11、`rx78` 1/1、`miracle_landrunner/rx78` 2/2、`glig/glig` 1/1、`glig/defend` 2/2、`glig/runaway` 2/2、`goblin_serve` 4/4、`goblin_serve1` 4/4、`goblin_serve5` 4/4、`timerunner` 2/2），25 个无攻击动作；另有纯 0（`bomb_thrower` 4/4、`wedding_goblin` 2/2）与纯 1（`guardianspearman` 2/2）→ `>=0` → allow（不阻断）。
- **真实引擎验证**（`%TEMP%\t127-veto-probe.test.ts`，基于 `t124EngineRotation.test.ts` 的 `PvfDungeonEngine.stepDungeon` harness，将 Action.ai 文本替换为 `[ai pattern]\n[return] -1\n[/ai pattern]\n`）：首 tick（Action.ai 尚未异步加载完成）发起动作 0；`await` 微任务后 `actionAiProgram.ready=true`、`skillChecks=[]`；其后 **240 tick 内新发起 `launches=0`**（`attackFrames=35` 只是已在进行的动作 0、随后 `stays=205`）。对照组（真实 foreman Action.ai unknown）仍会轮转动作 0→1（`t124EngineRotation` 1/1 通过）。
- **语义判断**：t3 `monster-dungeon-ai.md` 记录「`Action.ai` 选攻击动作/技能号；`-1` = 不攻击」，`shavante/ai/action.ai` 注释为「탑승물은 AI 를 사용하지 않습니다!」（坐骑不使用 AI），`monster/goblin/ai/action.ai` 是 `[return] -1` 后跟被 `/* */` 注释的旧树——因此对纯 -1 怪 veto 可能恰是符合 PVF 的正确行为（坐骑/宝箱/事件怪本不攻击）；但 `kungfulizard`（16 攻击动作/16 cooltime）、`glig/*`（哥布林王国）、`timerunner`、`rx78`、`goblin_serve*` 等带攻击动作的怪是否在 PC 上同样永不攻击**未实证**（t3 仅为静态语义），不能据此直接认定。无论语义对错，**报告必须更正统计/口径并披露这一行为变化，且需有测试锁定**（现有 t124AiGate 10 项无纯 return 用例）。
- **requiredFix**：（a）确认意图：若认可「纯 `[return] -1` = 不攻击」符合 PVF 语义，则保留行为、在 `docs/verify/t124-ai-gate.md` 更正「严格可求值」口径为「`ready` 58/470（29 个 cooltime 条件 + 29 个纯 return），41 个 mob 映射到纯 return，38 个 -1 → veto（13 个带攻击动作）」，把该行为列进 §4.4「行为变化清单」与 §6 遗留，并补一条测试覆盖「纯 `[return] -1` → ready → veto 不再发起攻击」「纯 0/1 → allow」「skillChecks=[] 的 `.every` 不应被误读为『已检查冷却』」；若认为纯 return 不应门控，则在 `dungeonEngine.ts` 门控条件加 `m.actionAiProgram.skillChecks.length > 0`（或在 `aiParser.ready` 仅对含 think 的程序为真、并另设 `readyConst`），同时在报告写明依据与影响面，并重跑 t102/t124/t125 等回归。（b）同步更新 `aiParser.ts` 头注释（当前只写 29 个 cooltime 可完整求值）与 §4.4 的「385 个启用轮转」口径。

---

## 4. t121 提示第四批 —— 通过（`(Q)` 独立判读成立，不构成报告错误）

### 4.1 任务面板标题 `(Q)` 的独立判读（重点核对项）

- 我以捆绑 Python（Pillow）对 `analysis/capture-pc-obs/raw/state-05.png`（640×480 RGBA 原图）裁出右侧任务窗口：3× LANCZOS 全窗（`%TEMP%\t127-state05-crops\right_half.png`）目视标题为「进行中的任务 (Q)」；再对标题条原图坐标 `(392..482, 140..164)` 做 10×/16× 最近邻与 LANCZOS 放大、并对 `(455..500, 142..162)` 打印亮度 ASCII 像素图（`title_10x_nearest.png`、`paren_16x_lanczos.png`）：括号内字符是一个圆环 + **右下斜尾**（形如 `###` 上、`### #`/`#  #  ##`/`#   ###` 下），是 **Q** 而不是无尾的椭圆数字 0。
- **结论**：t121 报告 §2.1「PC `state-05` 的窗口标题是『进行中的任务 (Q)』，Q 为快捷键提示，非计数；t97 §6 文字记录的『(0)』是 OCR 误读」**成立**（不是误读）；`questHud.ts` 的 `windowTitleActive='进行中的任务 (Q)'` 与 `questPanelHeaderText(tab,count)`（列表分区头计数「进行中的任务 (N)」/「可接受的任务 (N)」）与截图一致。`t97` 的文字记录应在后续引用时以 `(Q)` 为准（本轮不改其它文档）。

### 4.2 其余各项（读码 + 真实 PVF + 复跑）

- `hints/questHud.ts`：`questGradeBadge`（无方括号：主线/重复/普通/转职/觉醒/紧急/成就/修炼）、`questBadgeFor(q, ready)`（ready→「已完成」）、`questPanelWindowTitle`（未过滤 →「进行中的任务 (Q)」；过滤 →「任务 · NPC」）、`questPanelHeaderText(tab,count)`、`questPanelEmptyText`、`questAcceptedSectionText`、`buildNpcQuestBubble({inProgress,turnIn})`（inProgress 第一条非空 `conditionMsg` → turnIn → null；空白折叠单行）。`pvfPanels.ts` 接入：L1490 标题、L1558 列表头、L1591 徽章、L1606-1607 NPC bigFace 18×18、L1616 任务名截断、L1619 复选框（仅显示）、L1628「已接取任务 (N)」；任务逻辑/筛选/按钮未改（读码）。
- **真实任务 1016**：`Quest.chn.str` `condition_message_11100`=「    找赛丽亚谈谈。」（前导 4 空格，`readMsg`→`unquote` 去空白 →「找赛丽亚谈谈。」）；`buildNpcQuestBubble` 取该句；无任务/空文本 → null（不臆造）。`main.ts` L4535-4537：`!this.dialogNpc && Math.hypot(...) <= NPC_QUEST_BUBBLE_RANGE(95)` → `buildNpcQuestBubble({inProgress,turnIn})` → `renderNpcQuestBubble(sx,labelY,text)`。报告 §7#2 已如实：PC 截图的「找赛丽亚谈谈。」实际出现在左侧任务详情窗（非头顶气泡），本实现按要求做「靠近 NPC 头顶气泡」，位置/样式/时机为最小近似、PC 未实测。
- `hints/worldAreaNames.ts`：`WORLD_AREA_NAME_TABLE=15`；`WORLD_AREA_NAME_KEYS` 与真实 `worldmap/*.wdm` 的 `[name] <15::key>` **逐项独立核对一致**（从真实 PVF 读 `worldmap.lst` 16 个 id：1/2→name_3805、3→18155、4→18150、5/12→18160、6→18165、7→18170、8→18180、9/10/14→18185、11→18190、13→18195、15→18205、100→18175；我另读 `worldmap.chn.str` 13 行：name_18150 天帷巨兽、name_3805 格兰之森、name_18155 天空之城、name_18165 万年雪山、name_18170 诺斯玛尔、name_18175 南部灰地、name_18180 月光酒馆、name_18185 格兰之森山麓、name_18160 诺伊佩拉、name_18190 暗黑城、name_18195 异次元裂缝、name_18200 安特贝鲁峡谷、name_18205 海上列车）。`resolveWorldTooltipAreaLine`：首副本名（world 1 → 洛兰，与 t97 state-29 实测一致）→ wdm `[name]`（格兰之森）→ fallback（旧 11 项）→ 占位；world 100 PVF「南部灰地」vs 旧 fallback「亡者峡谷」等差异报告 §2.2/§7#3 已如实、除 world 1 外 PC tooltip 未实测。`pvfPanels` L1183/1186 接入。
- `dungeonEngine.ts`：`FloatingDmgKind = 'gold'|'item'|'damage'|'heal'|'crit'`、`floatingDmgStyle`（gold 15px 1.0/0.84/0.18；item 13px 0.42/1.0/0.62；heal 同 item 色 13px；crit 15px 金；damage 13px 0.98/0.95/0.78；**缺省 kind 与旧 isElectro→isHeal→crit→普通逐值一致**）；`onItemPickedUpPacket` 金币 L1721 `kind:'gold'`（crit 兼容字段保留，位置/时长不变）、物品 L1733 `kind:'item'`（isHeal 兼容字段保留）；渲染 L6267 `floatingDmgStyle(dt)`。报告 §7#4 已如实（gold/item 沿用旧色旧字号/旧时长、PC 未实测；文本仍为 `+N 金币`/`获得 [name]`）。
- `systemMessages.ts` + main：L692 `STARTUP_SYSTEM_MESSAGES` 循环（保留「经验值加成」「暂时关闭金币寄售系统。」两条 web 自造，注明）；L693 `console.info('[t121] …pvfReadyDiagText…')`（不再 `pushSystemMsg`）；L1676 `unreadMailSystemText`、L2091 `goToMapSystemText`；报告 §7#5 已如实（公告仍 TS 表、未迁 profile；金币寄售点击提示 `showToast('暂时关闭金币寄售系统。')` 未动）。
- `genericErrors.ts` + main：6 类 `GENERIC_ERROR_BASE`、`GENERIC_ERROR_CODES`（码值来自服务端脚本只读核对，报告 §2.3 列出；文案说明性中文、PC 未实测）；`genericErrorText`：overrides→已知码（无后缀）→ 未知码「base（错误码 N）」→ 未知 kind null。main：L721 `setGenericErrorOverrides(overrides)`（与 `setHintRuntime` 同一份合并 overrides）、L1033 char-create（18 专门提示保留）、L1386 learn-skill、L1455 quest-finish、L1567 upgrade、L1590 disjoint、L1666 mail-send。报告 §7#6 已如实（未把新 kind 键写入 `ch12.lineA.json`；protocol-ui 另一套 `errorText` 未统一；`protocol/errorText.ts` 未动）。
- 测试：`t121HintBatch4.test.ts` **15/15 pass**（读码确认含真实 `PvfDungeonEngine.onItemPickedUpPacket` 金币/物品断言、真实 `PvfPanelsManager.ensureWorldAreaName`（`Object.create(prototype)` + fake catalog）、`floatingDmgStyle` 全分支、`genericErrors`、main 锚点）；`t121WorldAreaNames.test.ts` **4/4 pass**（真实 `worldmap-chn-subset.str.txt` 13 行、15 个键逐值断言、与 t112 行构造兼容）。
- 报告 §7 遗留如实（徽章底图/头像/复选框/已接取区近似、NPC 气泡 PC 实为左侧详情窗、区域名除 world 1 未实测、gold/item 旧色旧时长、系统公告 TS 表、genericErrors 未入 JSON、protocol-ui 未统一、dist 由 captain 统一重建后 baseline 恢复）。

---

## 5. 合并回归与门禁（独立复跑）

| 验证 | 结果 |
|---|---|
| `npx tsc --noEmit` / `npx tsc -p tests/data-pvf/tsconfig.json --noEmit` | **exit 0 / exit 0** |
| `t125IdleFacing.test.ts` / `t121HintBatch4.test.ts` / `t121WorldAreaNames.test.ts` | **10/10 / 15/15 / 4/4** |
| `t88-monster-facing.test.ts` / `t101ActMonsterAnis.test.ts` / `t102-attack-speed.test.ts` | **6/6 / 6/6 / 6/6** |
| `t124AiGate.test.ts` / `t124EngineRotation.test.ts` | **10/10 / 1/1** |
| `tests/data-pvf/*.test.ts` | **183/183** |
| `tests/battle/*.test.ts` | **190/190**（含 t98–t112、t116、t117、t121、t124、t125、t88/t101/t102/t103…） |
| `tests/physics/*` / `tests/acceptance/*` / `tests-protocol/*` / `tests-protocol-ui/*` / `tests-integration/*` | **52/52 / 41/41 / 72/72 / 32/32 / 11/11** |
| `npm run test:wasm` | **5 files / 1140 frames / 100% bit-exact** |
| `node --test tests/baseline/*.test.mjs` | **14/14 pass**（含 `dist 与当前 src 重建产物等价`、入口存在——captain 重建后恢复） |
| 主门禁 `scan-unverified-semantics.mjs`（`--out %TEMP%\t127-gate.json`） | **exit 0**；`summary {blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:921,commentMagic:449,ignoredHits:472}`；coverage `discovered=75, scanned=14, missing=61`（与 t125 报告 §6 一致） |
| 主门禁 `--strict` | **exit 0** |
| `--demo t49` | **exit 2**（预期：blockers 2=R1+R2、coverage 99.98、t55 PASS） |
| 行为门禁默认 / `--strict` | **exit 0 / exit 0**；`{blockers:0,warnings:0,infos:0,models:4}`；moveSpeed 1052/0、attackSpeed 1052/0（`divide`）、hitReaction 2537/0、hitstun 292/0；ratioRange 1..1 |
| `--demo t48 / t80-attack-speed / t80-pushaside / t80-hitstun` | **均 exit 2**（t48：1 blocker `R9-behavior-drift`；其余 2 blockers `R9-behavior-drift,R9-opt-in-required`），预期 |
| 自检 `node --test scripts/audit/scan-unverified-semantics.test.mjs` | **21/21 pass** |
| captain `run-acceptance`（job `pwsh-04ec4fa43daf4648`，日志 `docs/verify/t126-run-acceptance.log` 1,183 B 10:54:16 `fa2c6fada3e478a7…`） | **ACCEPTANCE PASSED：suites 17/17、tests 405/405、failed=0、skipped=0**；`acceptance-report.json` 25,395 B 10:54:16 `5db173b6cd713b3b…`（17 阶段全 passed：`unverified-semantics-gate` 185,458ms、`behavior-drift-gate` 87,094ms、`vite build` 6,322ms 等）；`behavior-drift-gate-status.json` 15,567 B 10:54:09 `2b8b4c06e3d29c8b…` verdict=passed 3/3、modelsOk=true |
| 最终字节复核 | `dist/assets/index-B5s1MVga.js` `9decf873…` 783,105 B 10:48:48 未变；旧 `index-CxSgU7TF.js`、`index-DGmLzcPJ.js` 均不存在；本轮未重建/覆盖 tracked dist（独立构建只写 `%TEMP%`） |

---

## 6. Findings（结构化）

| ID | 严重度 | 位置 | 问题 | requiredFix |
|---|---|---|---|---|
| **R18-F1** | **medium** | `docs/verify/t124-ai-gate.md` §3.1 L36、§4.4 L120、§6#1 L166（同时涉及 `web-client/src/data-pvf/aiParser.ts:347-348`、`web-client/src/dungeonEngine.ts:5370-5383`、`web-client/src/data-pvf/monsterAi.ts:721-726`） | 报告称真实 470 个 Action.ai 中「严格可求值仅 29 个」（29/470），但实现 `parseActionAi().ready` 为 **58 个**（29 个带 `is the skill in cooltime()` 条件 + 29 个纯 `[return] int`：26 个 -1、2 个 0、1 个 1）；且引擎 Action.ai 门控对 `skillChecks=[]`（`.every` 恒真）同样求值：值为 -1 → `actionAiGate='veto'` → 永不发起攻击。经真实 PVF 映射：41 个 mob 映射到纯 return 程序（38 个 -1），其中 **13 个带攻击动作**（`at_5t` 6、`shavante` 8、`kungfulizard` 16、`gatling_tower` 5、`rx78` 1、`miracle_landrunner/rx78` 2、`glig/glig` 1、`glig/defend` 2、`glig/runaway` 2、`goblin_serve` 4、`goblin_serve1` 4、`goblin_serve5` 4、`timerunner` 2；均带 `[cooltime]`）在 Action.ai 加载后会被永久 veto、不再发起攻击（真实 `stepDungeon` harness 探针：加载后 240 tick 内 `launches=0`；对照组 foreman unknown 仍轮转）。t3 文档「Action.ai 返回 -1 = 不攻击」意味着这可能是符合 PVF 的正确行为（坐骑/宝箱/事件物本不攻击），但 t124 报告未披露该类别、未列进 §4.4 行为变化清单/§6 遗留，且现有 10 项 t124 测试无纯 return 用例；「严格可求值 29」与实现 `ready=58` 不一致（§1 的「只有整树条件全部为 cooltime 才标 ready」也与 §4.1 公式矛盾）。 | （a）确认意图：若认可「纯 `[return] -1` = 不攻击」符合 PVF 语义，保留行为，并把报告 §3.1/§4.1/§4.2/§4.4/§6#1 更正为「`ready` 58/470（29 个 cooltime 条件 + 29 个纯 return），546 个 mob pick 非空 → 41 个 mob 映射到纯 return（38 个 -1 → veto，13 个带攻击动作）」；§4.4 行为变化清单增列「纯 `[return] -1` 程序加载后 veto」，§6 增列对应遗留（PC 是否同样不攻击未实证）。若认为纯 return 不应门控，则在 `dungeonEngine.ts` 门控条件加 `m.actionAiProgram.skillChecks.length > 0`（或让 `aiParser.ready` 仅对含 think 条件程序为真、另设纯常量标记），在报告写明依据与影响面。（b）补测试：纯 `[return] -1` → ready → 引擎/`decideMonsterAction` 不再发起攻击；纯 0/1 → allow；`skillChecks=[]` 不得当作「已检查冷却」；并同步 `aiParser.ts` 头注释的「29 个」口径。（c）重跑 t102/t124/t125 回归与两道门禁。 |
| **R18-F2** | low | `docs/verify/t124-ai-gate.md` §3.3 L59、§4.3 L105、§4.4 L117、§6#6 L171 | 报告称「多 attack action 的 387 个中同时带 `[attack motion]` 的只有 2 个（`monster/goblin/sample.mob`、`sample2.mob`，各 4 动作/4 motion）→ 这 2 个走 t55/t102 motion 优先口径、不启用轮转」。我用真实 `parseMobScript` 与 `PvfCatalog.loadMonsterDef` 实测两者：`attackActionPaths` 各 **3** 个（`Action_Goblin/masterappendage.act`、`throw.act`、`appendage2.act`；末尾 ` `` ` 空项被过滤）、`attackMotionPaths = []`（原文 `[attack motion] `` `` `` `` ` 四个空反引号被过滤）、`cooltimeMs=[0,0,0,0]`、`attackActionAttackIndex=[null,null,null]` → `hasAttackMotion = !!m.def?.attackMotionPaths?.[0]` 为 **false**，两 sample 不会因 motion 优先而禁用轮转（多动作 387 个在引擎中全部满足 `attackActionPaths.length>1`；是否启用轮转取决于 cooltime/冷却数组）。`[attack motion]` 标签的解析/过滤与「4 动作/4 motion」的说法不符。 | 更正报告 §3.3/§4.4/§6#6 的 sample 计数与机制描述（`attackMotionPaths=[]`、3 动作、cooltime 4 项全 0）；确认 `sample/sample2` 是测试用样例而非实怪，并在测试/文档中说明「真实多动作 mob 的 `attackMotionPaths` 全为空」这一实测结论（`hasAttackMotion` 分支在真实数据中未命中）。 |
| **R18-F3** | low | `docs/verify/t124-ai-gate.md` §3.3 L59 | 报告写「真实 PVF 里 1134 个 `.mob`」；我从真实 `Script.pvf` 读到的 `.mob` 条目为 **1135** 个（小写去重后仍 1135，无重复）。 | 更正为 1135（或注明统计口径来源）。 |

**已核实为「如实」、不构成 finding 的项**：t121 的 `(Q)` 判读（独立放大确认是 Q；t97 文字 (0) 为 OCR 误读——后续引用以 (Q) 为准）；t122 素材朝右 14/15 + chiefmong 对称未能判定；t125 的 `(Q)→朝向` 两向、stay 保持、move/attack 面向目标、`resolveMonsterSpawnFacingLeft=monsterX<=playerX`；t124 的三怪 Action.ai unknown、botticelli `pick=null`（hero `Action1.ai` 不一致）、`[attack info]` 未按动作索引切换（§6#5 已列风险）、轮转为近似、CE-07 最小子集、异步回填前无门控（§6#9）；t121 的遗留（徽章底图/头像/复选框/已接取区近似、PC 气泡实为左侧详情窗、区域名除 world 1 未实测、gold/item 旧色旧时长、系统公告 TS 表、genericErrors 未入 JSON、protocol-ui 未统一）；t125 的遗留（GAP-MON-09、待机远处不追未实现/现有 AI 仍会 move 追、出生朝向单样本泛化、同 X=true、受击/倒地/攻击中保持未实证、纯函数未进 profile）。

**其它观察（不列 finding）**：t124 报告快照的 `monsterAi.ts` 65135 B/10:11:25 `269d4d9b…`、`dungeonEngine.ts` 315102 B/10:09:38 `5d06c125…` 是 t124 交付时点，当前 66,558/315,614 为 t125 并行改动之后，属正常快照差异；t121/t124 报告的多处 `main.ts`/`dungeonEngine.ts` 行号为其交付快照（当前因 t124/t125 改动有偏移），锚点内容均在；`t121`/`t124`/`t125` 报告 §8 复审记录仍为占位（待 web-engineer-2/1 追加，本轮以本报告回应）。

---

## 7. 遗留 / 待证（引用时不得写成 PC 事实）

- **t122/t125 朝向**：`Action.ai`/素材默认朝向仅 1 个待机样本（玩家右远、怪左）支持出生「背离玩家」；玩家在左、怪在右的待机样本未测；同 X=true、受击/倒地/死亡/冻结/攻击进行中保持、绕后/移动中转向节点均未实测；`isBackHit`/攻击盒逻辑未改但未做 PC 实证；`t123` 待机不追 vs web 远距 move 追为既有 AI 差异（GAP-MON-09 未关）；chiefmong 素材对称未能判定；botticelli 24 动作与 blackscalemoussambani damage/down 部分 IMG 解码失败未判（t122 报告如实）；素材默认朝向未 profile 化（当前无 `materialBaseFlip` 字段）。
- **t124 `.ai`**：CE-07 仅最小子集（只完整求值 `is the skill in cooltime()` 条件与 `[return] int`；**按 `ready` 实为 58/470**，其中含 29 个纯 return，见 R18-F1）；CNRDAIThink 条件枚举→字符串映射静态不可确认（provisional）；三指定怪 Action.ai 不门控、仅多动作冷却轮转；轮转为按冷却近似非 PC 选招（`n≥0` 只 allow、不映射动作）；`[SET ACTION][ATTACK] n` 语义 [待证]；**`[attack info]` 未随选中动作切换**（`attackAtkPath`/reach 仍首非空 `.atk`，选中空 info 动作仍可能按首 `.atk` 命中；chiefmong 3 列全空、botticelli 部分空）；`[attack motion]` 优先规则在真实数据中 `attackMotionPaths` 为空（见 R18-F2）；`skillCooldownsMs` 初值同 `aiCooldownMs`、攻击结束写回时机沿用 t102（PC 冷却起点未确认）；启用轮转后整体 `aiCooldownMs` 不再阻断发起；Action.ai 异步回填前无门控（§6#9）；`.ai` 的 Event/DestinationSelect/MoveMethod 段、`[import ai]` 递归、AI 难度映射、完整 CNRDAIThink 状态机未做；未做 PC 实机/截图对比。
- **t121 提示第四批**：任务面板其余区块/复选框勾选行为、徽章底图/头像像素复刻、NPC 头顶气泡（PC 实为左侧任务详情窗）、区域名除 world 1 的 PC tooltip 实测（PVF 输出与旧 fallback 差异已列）、`gold`/`item` 旧色旧时长与文本自造、`systemMessages` 仍 TS 常量（未迁 profile）、genericErrors 新 kind 键未写入 `ch12.lineA.json`、`protocol-ui` 另一套 `errorText` 未统一、`showToast('暂时关闭金币寄售系统。')` 未动、`UI.chn.str` 表 20 未使用——报告 §7 均已如实。
- **既有前轮遗留不变**：t110 的 `HINT_TEXT_OVERRIDES` 仍 TS 常量、tutorialtip 触发/排序规则待证；t117（R17-L1..L6）低风险观察；t124/t125 报告 §8 复审记录占位；`docs/test/acceptance-matrix.md` 由 t115 刷新（不在本轮范围）；浏览器实机未在本轮复测（本轮只做真实 PVF + 单测/门禁/临时构建）；`/webplay/` 当前 dist 已含 t121/t122/t124/t125（`index-B5s1MVga.js`），观感须浏览器验收。

---

## 8. 复现（cwd=`web-client`，除注明外）

```powershell
npx tsc --noEmit
npx tsc -p tests/data-pvf/tsconfig.json --noEmit
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t125IdleFacing.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t121HintBatch4.test.ts
node --experimental-transform-types --test tests/data-pvf/t121WorldAreaNames.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t88-monster-facing.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t101ActMonsterAnis.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t124AiGate.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t124EngineRotation.test.ts
node --experimental-transform-types --test tests/data-pvf/*.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts
node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts
node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/*.test.ts
node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test tests-protocol-ui/*.test.ts
node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts
npm run test:wasm
node --test tests/baseline/*.test.mjs
node scripts/audit/scan-unverified-semantics.mjs --out "$env:TEMP\t127-gate.json" --quiet
node scripts/audit/scan-unverified-semantics.mjs --strict --out "$env:TEMP\t127-gate-strict.json" --quiet
node scripts/audit/scan-unverified-semantics.mjs --demo t49 --out "$env:TEMP\t127-demo-t49.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --out "$env:TEMP\t127-behavior.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --strict --out "$env:TEMP\t127-behavior-strict.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --demo t48 --out "$env:TEMP\t127-demo-t48.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --demo t80-attack-speed --out "$env:TEMP\t127-demo-t80-attack-speed.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --demo t80-pushaside --out "$env:TEMP\t127-demo-t80-pushaside.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --demo t80-hitstun --out "$env:TEMP\t127-demo-t80-hitstun.json" --quiet
node --test scripts/audit/scan-unverified-semantics.test.mjs
npx vite build --outDir "$env:TEMP\t127-build-<id>" --emptyOutDir
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs "$env:TEMP\t127-ai-probe.mjs"        # 470 Action.ai：total/ready/notReady + 三怪
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs "$env:TEMP\t127-ai-probe5.mjs"       # mob→Action.ai→ready 映射（546/473/41/32）
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs "$env:TEMP\t127-negstat.mjs"        # 纯 -1 mob=38，带攻击=13
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test "$env:TEMP\t127-veto-probe.test.ts"  # 纯 [return] -1 → 加载后 240 tick launches=0
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs "$env:TEMP\t127-facing-probe2.mjs"  # spawn 两向
```

`%TEMP%` 产物：`t127-build-dir.txt`、`t127-build-*/`、`t127-gate.json`、`t127-gate-strict.json`、`t127-behavior.json`、`t127-behavior-strict.json`、`t127-demo-{t49,t48,t80-attack-speed,t80-pushaside,t80-hitstun}.json`、`t127-action-ai.json`（470 个 Action.ai 原文，从 Script.pvf CP949 解码）、`t127-mobs.json`（1135 个 `.mob` 原文）、`t127-ai-gate-map.json`（`{picked,pureMobs,coolMobs}` 映射）、`t127-negstat.mjs`、`t127-ai-probe*.mjs`、`t127-facing-probe*.mjs`、`t127-mobstat*.mjs`、`t127-veto-probe.test.ts`（真实引擎 harness 变体）、`t127-state05-crops/*.png`（t97 state-05 裁剪/放大图）。

---

## 9. 结论与建议

- **verdict = `needs_revision`**（按契约任务状态 failed）：t122/t125 朝向与渲染修复、t121 提示第四批、t124 实现与测试（10+1）、全部回归/门禁/captain 验收（17/17、405/405）成立；**但 R18-F1（medium）**：t124 的 `.ai` 门控对「纯 `[return] int`」程序（29 个，报告未计）同样生效，38 个真实 mob（13 个带攻击动作）会因此被 veto 永不发起攻击，而报告只写「严格可求值 29 个（29/470）」且无披露/无测试；另有 R18-F2/F3（low）sample `[attack motion]` 与 mob 计数口径需更正。
- 建议：优先处理 R18-F1——由 web-engineer-1/2 与 captain 明确「纯 `[return] -1` → veto」是否为有意语义（若是有意，更正报告统计/行为清单并补测试；若不是，在 `dungeonEngine` 门控加 `skillChecks.length > 0` 限制并重跑回归），然后更正 R18-F2/F3；完成后可复审转 pass。当前 dist 与验收（17/17、405/405）不受影响（本轮只做只读复核与 `%TEMP%` 探针）；浏览器实机观感（朝向两向、任务面板、NPC 气泡、tooltip、tutorialtip）仍待 browser-qa 复测。
