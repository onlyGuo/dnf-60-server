# 战斗体验复审 · 第 19 轮（t129：round-18 R18-F1/F2/F3 修复复核 —— t124 报告 `ready 58/470` 口径 + 纯 `[return]` 门控测试 + aiParser 头注释；产品逻辑与 tracked dist 未变）

- 审查者：`reviewer`；任务 `t130`（attempt `35c54000-9cd1-461d-818b-306755526420`，Kind=work，需回填 verdict）；时间 2027-01-02 11:43–11:56（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`。
- 被审：`t129`（web-engineer-1，attempt `c61df896-b753-4b9f-a469-ff414cf32bc8`，round-18 的 R18-F1/F2/F3 修复）；依据 `docs/verify/t129-r18-fix.md`（`5881a82ec065833a…`，22,448 B，11:41:20，210 行）、`docs/verify/t124-ai-gate.md`（`ad50d76985465dd1…`，48,468 B，11:38:56）、`docs/review/battle-feel/round-18.md`（`ba80257ee7e2a120…`）、`docs/reverse/monster-dungeon-ai.md`（t3）、round-18 复审。
- 写范围：**只写本文件** + `%TEMP%` 临时构建（`t130-build-*/`、`t130-build-dir.txt`）与门禁输出（`t130-gate*.json`、`t130-behavior*.json`、`t130-demo-t48.json`）及复算探针（`t130-recount.mjs`）。未改产品源码 / 测试 / audit 脚本 / dist / 其它文档；未重建/覆盖 tracked dist。
- **不采信自述**：以下为本轮读码、真实 PVF 导出（复用 round-18 从 `game-files/ch12/Script.pvf` 导出的 `%TEMP%\t127-action-ai.json` 470 个 Action.ai 与 `t127-mobs.json` 1135 个 `.mob`，并用当前 `aiParser.ts`/`parseMobScript` 重新解析）、独立复算、独立构建与独立测试/门禁复跑的结果。

---

## 0. 结论

**verdict = `pass`。** t129 的三项修复（R18-F1/F2/F3）全部经独立复核关闭：

- **R18-F1（medium）关闭**：`t124-ai-gate.md` 全文统一为 **`ready` 58/470**（29 个 cooltime 条件 + 29 个纯 `[return] int`：26 个 -1、2 个 0、1 个 1；412 个 unknown），§1 与 §4.1 的 `ready` 公式一致（不要求存在 `[think]`）；§3.1 列出 13 个带攻击动作的纯 -1 mob 真实路径、动作数/cooltime 长度与判断线索；§4.4 行为变化清单增列纯 return 门控（`-1 → veto` 不发起；`0/1 → allow`；41 个 mob 映射、38 个 -1、13 个带攻击动作）；§6 遗留更新（13 怪 PC 实际行为未实证、`[attack info]` 未按动作切换、纯 0/1 不映射动作、CNRDAIThink 不可静态确认等）；§9 增 t121 复审更正段；§2 有 t129 修订快照。**我独立复算的所有数字与报告一致**（见 §2）。`aiParser.ts` 仅头注释改 58 口径，行为代码未动；**独立临时构建与 tracked dist 仍 6/6 IDENTICAL**。新增 3 项单测级 + 3 项真实 `stepDungeon` 引擎级测试，读码确认真实、非自证循环，复跑 13/13、3/3。
- **R18-F2（low）关闭**：报告更正为——`monster/` 下 1134 个 `.mob` 中多动作 387 个、`attackMotionPaths` 非空 460 个、**交集 0**（`hasAttackMotion` 分支真实数据未命中）；`sample.mob`/`sample2.mob` 各 **3** 动作（`masterappendage`/`throw`/`appendage2`，末尾空项被过滤）、`attackMotionPaths=[]`（四个空反引号被过滤）、`cooltimeMs=[0,0,0,0]`、索引全 `undefined` → `hasAttackMotion=false`，**不会因 motion 优先禁用轮转**。我的独立复算完全一致。
- **R18-F3（low）关闭**：全库 `.mob` 口径为 **1135**（`monster/` 1134 + `sample/monstersample.mob` 1）——报告已在 §3.1/§3.3 统一；残留的「1134」均限定为「`monster/` 下」或历史快照语境，正确。
- **产品逻辑与 tracked dist 未变**：`monsterAi.ts` `0135c3a7…`、`dungeonEngine.ts` `efd2dee2…`、`main.ts` `3c64d0aa…`、`pvfPanels.ts` `654a6701…` 与本轮前一致；`dist/assets/index-B5s1MVga.js` `9decf873…` 783,105 B 10:48:48 未变，旧 `index-CxSgU7TF.js` / `index-DGmLzcPJ.js` 不存在。全部测试/门禁复跑通过（battle **196/196**、data-pvf 183、physics 52、acceptance 41、integration 11、protocol 72、protocol-ui 32、wasm 1140 frames/0 diff、baseline 14/14；两道门禁 default/strict exit 0；demo t48 exit 2；自检 21/21）。
- **low 观察（不阻断）**：R19-L1 报告 §2 仍保留 10:12 原始快照行（以「t129 修订快照」块补充最新值，需以修订块为准）；R19-L2 更正段以引号引用旧口径「仅 29」（属更正语境，非残留错误）；R19-L3 当前 `acceptance-report.json`（11:29:16、17/17、405/405）早于 t129 新测试（11:30:06/11:30:32）不含 t129 新增 3 项，待 t131 重跑（以新 artifacts 为准）；R19-L4 13 个带攻击动作的纯 -1 mob 中 `kungfulizard` 等 PC 实际行为未实证（报告已列遗留）。

---

## 1. 快照与字节绑定（11:43 冻结；复核时未变）

| 文件 | sha256 前 16 | 大小 (B) | mtime | 说明 |
|---|---|---|---|---|
| `docs/verify/t124-ai-gate.md` | `ad50d76985465dd1` | 48,468 | 11:38:56 | t129 更正（54→? 全篇 58 口径 + §9） |
| `docs/verify/t129-r18-fix.md`（新） | `5881a82ec065833a` | 22,448 | 11:41:20 | t129 报告（210 行） |
| `web-client/src/data-pvf/aiParser.ts` | `14b3258a1f6284b8` | 16,718 | 11:29:03 | **仅头注释**（原 15,971 B `4e11c1c0`） |
| `web-client/tests/battle/t124AiGate.test.ts` | `c3e845b638ea8c88` | 32,634 | 11:30:06 | 原 10 → **13** 项（+`T129-PURE-RETURN-PARSE`/`-GATE`/`T129-UNKNOWN-THREE-ROTATE`） |
| `web-client/tests/battle/t129PureReturnGate.test.ts`（新） | `6dc87df2a4913cc5` | 10,902 | 11:30:32 | 3 项引擎级（真实 `stepDungeon`） |
| `src/data-pvf/monsterAi.ts`（**未变**） | `0135c3a7f3b9d660` | 66,558 | 10:42:25 | 与 round-18 相同（`0135c3a7`） |
| `src/dungeonEngine.ts`（**未变**） | `efd2dee2027abfee` | 315,614 | 10:42:55 | 与 round-18 相同（`efd2dee2`） |
| `src/main.ts` / `src/pvfPanels.ts`（**未变**） | `3c64d0aad04d0ddd` / `654a6701ff96b9fe` | 279,058 / 108,009 | 09:31:32 / 09:25:19 | 未动 |
| `dist/assets/index-B5s1MVga.js` | `9decf87341292848` | 783,105 | **10:48:48** | 未变（全哈希 `9decf873412928488eb3bb66b61de458f277da895ad8313a94805d38921e86d2`） |
| `dist/assets/pvfWorker-198r-1f8.js` / `index-CoKsg9pB.css` | `3525c8f4ab49662b` / `22f00de222a73bdf` | 88,440 / 5,040 | 10:48:48 | 未变；`dist/assets` 仅此 3 个文件；旧 `index-CxSgU7TF.js`、`index-DGmLzcPJ.js` 均不存在 |
| `dist/index.html` | `0f57a2cf20a208de` | 5,057 | 10:48:48 | 引用 `./assets/index-B5s1MVga.js` |
| `dist/wasm/core.wasm` / `wasm_exec.js` | `59b75e7271e1ef37` / `4703f2fbe910e05f` | 5,133,579 / 17,567 | 07:52:14 / 21:29:03 | 未变 |

- **改动范围**：11:23 之后被改动的非 artifacts/reports 文件为——t129 的 5 个文件（`aiParser.ts`、`t124AiGate.test.ts`、`t129PureReturnGate.test.ts`、`t124-ai-gate.md`、`t129-r18-fix.md`）；另有 t128 的矩阵同步（`scripts/acceptance/render-matrix.mjs` 11:29:59、`docs/verify/t128-matrix-update.md` 11:30:42、`docs/test/acceptance-matrix.md` 11:31:30）与 `scripts/acceptance/combat-experience-status.mjs` 11:25:28、上轮我的 `round-18.md` 11:23:03。t129 声明与实际改动一致，产品源码 `monsterAi.ts`/`dungeonEngine.ts`/`main.ts`/`pvfPanels.ts` 均未动。
- **独立构建一致性**：`npx vite build --outDir %TEMP%\t130-build-<id> --emptyOutDir`（exit 0，2.04s）与 tracked dist 归一化后 **6/6 IDENTICAL**：`index-B5s1MVga.js` 783,105 `9decf87341292848`、`index-CoKsg9pB.css` 5,040 `22f00de222a73bdf`、`pvfWorker-198r-1f8.js` 88,440 `3525c8f4ab49662b`、`index.html` 4,948→5,057 `0f57a2cf20a208de`、`wasm/core.wasm` 5,132,890→5,133,579 `59b75e7271e1ef37`、`wasm/wasm_exec.js` 16,992→17,567 `4703f2fbe910e05f`；`extra in tracked: []`。**`aiParser.ts` 仅注释变化未改变产物**（与 tracked dist 哈希相同）。

---

## 2. R18-F1 关闭 —— 独立复算与报告逐项一致

### 2.1 独立复算（`%TEMP%\t130-recount.mjs`，当前 `aiParser.ts` + `parseMobScript` + `pickMonsterActionAiPath` + `resolveRelativePvfPath` 重新解析 round-18 导出的真实 PVF 文本）

| 项 | 我的独立结果 | t129 报告 | 一致 |
|---|---:|---|---|
| Action.ai 总数（`monster/**/action.ai`） | **470**（解析异常 0） | 470 | ✓ |
| `parseActionAi().ready=true` | **58** | 58 | ✓ |
| 其中 cooltime 条件程序（`skillChecks` 非空） | **29** | 29 | ✓ |
| 其中纯 `[return] int`（`skillChecks=[]`） | **29**（值 `-1` **26**、`0` **2**、`1` **1**） | 同 | ✓ |
| `ready=false`（unknown） | **412** | 412 | ✓ |
| Script.pvf 全库 `.mob` 条目 | **1135**（`monster/` **1134** + `sample/monstersample.mob` 1） | 1135（1134+1） | ✓ |
| `.mob` → `Action.ai` pick 非空 | **546** | 546 | ✓ |
| ├ 映射到 unknown | **473**（含 1 个 `monster/newmonsters/cartel/westcoast/tower/tower_o.mob` → `…/tower/monster/goblin/ai/action.ai`，**该路径不存在**） | 473（含 `tower_o.mob` 缺失路径） | ✓ |
| ├ 映射到纯 return 程序 | **41**（值 `-1` **38**、`0` **2**、`1` **1**） | 41（38/2/1） | ✓ |
| └ 映射到 cooltime 程序 | **32**（29 个程序被多 mob 共享） | 32 | ✓ |
| 纯 `-1` mob 中带攻击动作 | **13**（名单见 §2.2） | 13 | ✓ |
| 纯 `-1` mob 中无攻击动作 | 25 | 25 | ✓ |
| 纯 `0` 带攻击的 mob | `bomb_thrower`（atk **4**）、`wedding_goblin`（atk **0**） | 同 | ✓ |
| 纯 `1` 带攻击的 mob | `guardianspearman`（atk **2**） | 同 | ✓ |
| `monster/` 多动作（`attackActionPaths.length>1`） | **387** | 387 | ✓ |
| `attackMotionPaths` 非空 | **460** | 460 | ✓ |
| 多动作 ∩ motion 非空 | **0** | 0 | ✓ |
| 多动作且 `cooltimeMs` 非空 / 其中全 0 | 387 / 4 | 387 / 4 | ✓ |
| `sample.mob` / `sample2.mob` | atk **3**、`attackMotionPaths=[]`、`cooltime=[0,0,0,0]`、无 SET ACTION | 同 | ✓ |

### 2.2 13 个带攻击动作的纯 `-1` mob（独立名单与报告 §3.1 表逐项一致）

`at_5t` atk6/cool8、`rx78` 1/1、`goblin_serve1` 4/4、`glig/defend/body` 2/2、`glig/glig/body` 1/1、`kungfulizard` 16/16、`goblin_serve5` 4/4、`shavante` 8/8、`timerunner` 2/2、`goblin_serve` 4/4、`miracle_landrunner/rx78` 2/2、`gatling_tower` 5/11、`glig/runaway/body` 2/2（全路径 `monster/newmonsters/…`）。

### 2.3 报告与头注释核对

- **`t124-ai-gate.md`**：§1 已写 `ready = nodes.length > 0 && unknownCount === 0 && returns.length > 0`（不要求 `[think]`）与 58/470 口径；§3.1 有 58/470 明细、纯 return 例（`shavante` 坐骑注释、`bomb_thrower`→0、`guardianspearman`→1、`rx78` 注释旧 think）、1135/1134 映射、13 怪表+判断、可求值示例；§4.1 纯 `[return] int` 说明（`skillChecks=[]` 不是「已检查冷却」、求值不调用 `isSkillInCooltime`）、`ready` 公式不要求 `[think]`；§4.2/§4.3 门控（`skillChecks.every(...)` 空数组恒真、纯 `-1` 回填后不再发起新攻击、已发起动作仍播完、`0/1` allow）；§4.4 行为变化清单增列纯 return（41 映射 / 38 -1 / 13 带攻击动作、`n>=0` 不映射动作）；§6 #1/#4/#6/#11/#12/#13 更新（13 怪 PC 行为未实证、`[attack info]` 未切换、纯 0/1 不映射、CNRDAIThink 不可静态确认、dist 状态、t129 记录）；§9 t121 复审更正表（R18-F1/F2/F3）；§2 有 `t129 修订快照`（aiParser/t124AiGate/t129PureReturnGate 哈希、`monsterAi`/`dungeonEngine` 未改、dist `index-B5s1MVga.js`）。
- **残留核对**：旧句「严格可求值仅 29」只在 §3.1「t129/R18-F1 更正」段与 §9 表「原文问题」列中作为被更正的旧口径出现；「1134」在报告中均限定为「`monster/` 下 1134」（且 1135 全库口径已写明）；未发现把旧口径当现状的表述。
- **`aiParser.ts` 头注释**：已改为 58/470（29 cooltime + 29 纯 return：26 -1、2 0、1 1；412 unknown），写明「纯 `[return]` 程序可完整求值」、「`ready` 不要求 `[think]`」、「`skillChecks=[]` 不是已检查冷却」、「-1 → veto、0/1 → allow」。**行为代码未动**：`const ready = nodes.length > 0 && unknownCount === 0 && returns.length > 0`（现 L353；round-18 时 L348，行号下移 5 行仅因注释变长）、`evalNodes`（L358）、`evaluateActionAi`（L384）、`pickMonsterActionAiPath`（L393）原样；独立构建 6/6 IDENTICAL 佐证。
- **意图确认**：t129 选择**保留**「纯 `[return] -1` → veto 不发起」；依据 t3「Action.ai 返回 -1 = 不攻击」+ PVF 数据线索（3 个 `riding/*` 骑乘载具含 `[ridableskill explain]`/`탑승` 注释、`shavante/ai/action.ai` 明示「탑승물은 AI 를 사용하지 않습니다!」；`rx78`×2 为 `[machine]`/`[fixture]`；`goblin_serve*`×3 在 `event` 目录且带 `[fixture]`/`[stay]`；`glig/*`×3 在 `goblinkingdom` 带 `[fixture]`/`[stay]`；`timerunner` 为 `[machine]`/`[fort armor]`）。`kungfulizard`（16 动作、10 非空 attack info、`[dragon]`，无注释线索）与 `rx78`×2、`timerunner` 等 PC 上是否同样永不攻击**未实证**——报告 §3.1「判断」与 §6#1 已明确列为遗留，并给出后续若 PC 实证有攻击行为时的改法（仅 `skillChecks.length>0` 才 gate 或数据驱动开关）。结论成立、未夸大。

---

## 3. R18-F2 / R18-F3 关闭

- **R18-F2**：`t124-ai-gate.md` §3.3/§4.3/§4.4/§6#6 已改为——`monster/` 下 1134 个 `.mob` 中多动作 387、`attackMotionPaths` 非空 460、**交集 0** → `hasAttackMotion = !!m.def?.attackMotionPaths?.[0]` 分支在真实数据中未命中；`sample.mob`/`sample2.mob` 各 **3** 动作（`Action_Goblin/masterappendage.act`、`throw.act`、`appendage2.act`；末尾 `` 空项被过滤）、`attackMotionPaths=[]`（原文 `[attack motion] `` `` `` `` ` 四个空反引号被过滤）、`cooltimeMs=[0,0,0,0]`、`attackActionAttackIndex` 全 `undefined` → `hasAttackMotion=false`，**不会因 motion 优先被禁用轮转**。我的独立复算（§2.1）逐项一致。
- **R18-F3**：全库 `.mob` **1135**（`monster/` 1134 + `sample/monstersample.mob` 1，小写去重后仍 1135）；报告 §3.1/§3.3/§9 已统一；残留「1134」仅为「`monster/` 下」限定或 §2 历史快照，正确。

---

## 4. 新增测试真实性（读码 + 独立复跑）

- **`t124AiGate.test.ts`（13/13 复跑通过；原 10 项保留）**：
  - `T129-PURE-RETURN-PARSE`：对 `[return] -1/0/1` 断言 `ready=true`、`skillChecks=[]`、`returns=[v]`、`unknownCount=0`；`evaluateActionAi` 返回 `{status:'value', value:v}` 且 **`envCalls=0`**（不查询冷却）；真实形态「块注释旧 think + 纯 `[return] -1`」（`rx78` 型）仍 ready、`skillChecks=[]`；锚点断言引擎保留 `m.actionAiProgram.skillChecks.every(...)`、**不含** `skillChecks.length > 0` 限制（对应 t129 保留纯 return 门控的意图）。
  - `T129-PURE-RETURN-GATE`：`gateOf` 复刻引擎受限求值 → 纯 -1=veto、纯 0/1=allow、foreman unknown=undefined（不传门控）；`decideMonsterAction({...actionAiGate:'veto'})` → 近距 `stay`（不攻击）；`allow` → `attack`、`attackActionIndexUsed:0`；纯 0/1 在 `isSkillInCooltime:()=>true` 下仍返回常量（与冷却无关）。
  - `T129-UNKNOWN-THREE-ROTATE`：三怪真实 Action.ai `ready=false`、`evaluateActionAi` → unknown；foreman `unknown` 时仍可 `attack`；`selectMonsterAttackAction` 对 botticelli/chiefmong/foreman 仍 `enabled:true`（首动作 `attackIndex` 17/1/0，动作数 24/3/2）。
- **`t129PureReturnGate.test.ts`（3/3 复跑通过；真实 `PvfDungeonEngine.stepDungeon` harness，`mobDef` 两动作 action-only、`cooltimeMs=[3500,1000]`、`aiPattern` 指向 `ai/Action.ai`；`boot(aiText)` 通过 `res.readPvfText` 的返回替换 Action.ai 文本）**：
  - `T129-ENGINE-PURE-RETURN-VETO`（aiText=`[ai pattern]\n[return] -1\n[/ai pattern]`）：首 tick 发起动作 0（`state='attack'`、`attackActionIndex=0`；此时 Action.ai 尚未异步加载）→ `await` 后 `reads` 含 `monster/t124/ai/action.ai`、`actionAiProgram.ready=true`、`skillChecks=[]` → 240 tick 内 `launches=0`、`attackFrames>0`（已发起动作 0 仍播完）、结束时不在 `attack`、`sawPositiveCd0`（动作 0 结束仍写回 `[cooltime][0]=3500`）——断言明确区分「首 tick 已发起」与「加载后不再发起」。
  - `T129-ENGINE-PURE-RETURN-ALLOW`（纯 `0` 与纯 `1`）：加载后 `launches>0` 且 `seenAction1=true`（动作 0 结束后轮转到动作 1）。
  - `T129-ENGINE-CONTROL-UNKNOWN`（真实 foreman Action.ai `unknown`）：`ready=false`、`launches>0`、`seenAction1=true`（对照，排除 harness 失效）。
  - **非自证循环**：用真实 `PvfDungeonEngine` 与 `stepDungeon`，断言状态迁移（首 tick 发起/240 tick 新发起数/动作索引/冷却写回），与我在 round-18 独立写的探针（`%TEMP%\t127-veto-probe.test.ts`：加载后 launches=0、attackFrames 35）结论一致；`t124EngineRotation`（foreman 真实 unknown 仍轮转）1/1 通过。

---

## 5. 未变确认与独立复跑

| 验证 | 结果 |
|---|---|
| `npx tsc --noEmit` | **exit 0** |
| `t124AiGate.test.ts` / `t129PureReturnGate.test.ts` / `t124EngineRotation.test.ts` | **13/13 / 3/3 / 1/1**（含 T129 三项 ✔ 输出） |
| `t125IdleFacing` / `t102-attack-speed` / `t88-monster-facing` / `t101ActMonsterAnis` | **10/10 / 6/6 / 6/6 / 6/6** |
| `tests/battle/*.test.ts` | **196/196**（t124 后 190 + 新增 6） |
| `tests/data-pvf/*` / `tests/physics/*` / `tests/acceptance/*` | **183/183 / 52/52 / 41/41** |
| `tests-integration/*` / `tests-protocol/*` / `tests-protocol-ui/*` | **11/11 / 72/72 / 32/32** |
| `npm run test:wasm` | **5 files / 1140 frames / 100% bit-exact** |
| `node --test tests/baseline/*.test.mjs` | **14/14 pass**（dist 与当前 src 重建一致、入口存在） |
| 主门禁 default（`--out %TEMP%\t130-gate.json`）/ `--strict` | **exit 0 / exit 0**；summary `{blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:921,commentMagic:449,ignoredHits:472}`；coverage `75/14/61`（与 round-18/t125 一致） |
| 行为门禁 default / `--strict` | **exit 0 / exit 0**；`{blockers:0,warnings:0,infos:0,models:4}`；moveSpeed 1052/0、attackSpeed 1052/0、hitReaction 2537/0、hitstun 292/0；ratioRange 1..1 |
| `--demo t48` | **exit 2**（1 blocker `R9-behavior-drift`，预期） |
| 自检 `scan-unverified-semantics.test.mjs` | **21/21 pass** |
| 未变：`monsterAi.ts` `0135c3a7…` 66,558、`dungeonEngine.ts` `efd2dee2…` 315,614、`main.ts` `3c64d0aa…`、`pvfPanels.ts` `654a6701…` | 与 round-18 冻结字节一致 |
| tracked dist | `index-B5s1MVga.js` `9decf873…` 783,105 B 10:48:48、`index.html` `0f57a2cf…`、`pvfWorker` `3525c8f4…`、CSS `22f00de2…`、wasm 未变；旧入口不存在；本轮未重建/覆盖（构建只写 `%TEMP%`） |

---

## 6. 遗留 / 说明（不阻断）

1. **artifacts 时点**：当前 `scripts/acceptance/artifacts/acceptance-report.json` 为 11:29:16（`2a554116aa307c5f`，25,390 B，suites 17/17、tests 405/405、failed=0），**早于** t129 的 `t124AiGate`（11:30:06）与 `t129PureReturnGate`（11:30:32），故 405 **不含** t129 新增 3 项；`behavior-drift-gate-status`（11:29:14 `b9c4ef34`）、`unverified-semantics-gate-status`（11:28:38 `dd5af55d`）同为 t128 时点。t131（test-engineer）将重跑全量验收并刷新矩阵（预期 battle 196、总测试数按实际，可能 408）；本轮不把旧 405 当作含 t129 测试，已独立复跑 battle 196/196 等（§5）。
2. **t124 报告 §2 历史快照**：row2 仍保留 10:12 原始字节（`aiParser.ts` 15,971 B `4e11c1c0`、`t124AiGate` 24,826 B `9325ae3b` 等），其下以「t129 修订快照」块补充最新值并说明「row2 为历史快照」——非失实，读者以修订块为准（R19-L1）。
3. **更正段引用旧口径**：`t124-ai-gate.md` §3.1/§9 以引号出现「严格可求值仅 29 个」是为说明更正内容；非残留错误（R19-L2）。
4. **产品未变**：t129 不改 `monsterAi.ts`/`dungeonEngine.ts`；纯 -1 veto、多动作轮转、Action.ai 受限子集（58/470）与 t125 合并状态保持。tracked dist 不需因 t129 重建（`aiParser.ts` 仅注释、测试/报告变更，独立构建 6/6 IDENTICAL）。
5. **遗留不变**（引用时不得写成 PC 事实）：13 个带攻击动作的纯 -1 mob 中 `kungfulizard`（16 动作、10 非空 `[attack info]`）、`rx78`×2、`timerunner`、`glig`×3、`goblin_serve`×3 的 PC 实际行为未实证（仅 PVF 静态 `[return] -1` 语义与目录/属性线索；若后续 PC 实证其会攻击，应改门控条件为仅 `skillChecks.length > 0` 才 gate 或加数据驱动开关并重跑 t102/t124/t125）；`tower_o.mob` 的 `[ai pattern]` 指向不存在的 `monster/goblin/ai/action.ai`（归 unknown、不门控）；CNRDAIThink 条件枚举→字符串映射静态不可确认（provisional）；`[attack info]` 未按选中动作索引切换（chiefmong 3 列全空、botticelli 部分空；轮转选中空 info 动作仍可能按首 `.atk` 命中，t124 §6#5 风险仍在）；纯 0/1 不映射为动作/skill 号；`[import ai]` 不递归、`.ai` 其余段未接；t121/t122/t125 既有遗留同 round-18。
6. **未做**：本轮为文档/注释/测试修复的快速确认；未做浏览器实机复测（与 round-18 同，`/webplay/` 当前 dist 未变 `index-B5s1MVga.js`）。

---

## 7. 复现（cwd=`web-client`，除注明外）

```powershell
npx tsc --noEmit
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t124AiGate.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t129PureReturnGate.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t124EngineRotation.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t125IdleFacing.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t102-attack-speed.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t88-monster-facing.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t101ActMonsterAnis.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts
node --experimental-transform-types --test tests/data-pvf/*.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts
node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts
node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts
node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/*.test.ts
node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test tests-protocol-ui/*.test.ts
npm run test:wasm
node --test tests/baseline/*.test.mjs
node scripts/audit/scan-unverified-semantics.mjs --out "$env:TEMP\t130-gate.json" --quiet
node scripts/audit/scan-unverified-semantics.mjs --strict --out "$env:TEMP\t130-gate-strict.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --out "$env:TEMP\t130-behavior.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --strict --out "$env:TEMP\t130-behavior-strict.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --demo t48 --out "$env:TEMP\t130-demo-t48.json" --quiet
node --test scripts/audit/scan-unverified-semantics.test.mjs
npx vite build --outDir "$env:TEMP\t130-build-<id>" --emptyOutDir
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs "$env:TEMP\t130-recount.mjs"
```

`%TEMP%` 产物：`t130-build-dir.txt`、`t130-build-*/`、`t130-gate.json`、`t130-gate-strict.json`、`t130-behavior.json`、`t130-behavior-strict.json`、`t130-demo-t48.json`、`t130-recount.mjs`；复用的真实 PVF 导出：`t127-action-ai.json`、`t127-mobs.json`、`t127-ai-gate-map.json`。

---

## 8. 结论与建议

- **verdict = `pass`**：R18-F1（medium）/R18-F2（low）/R18-F3（low）全部关闭。t129 未改产品逻辑：`aiParser.ts` 仅头注释改 58 口径（行为代码未动，独立构建与 tracked dist 6/6 IDENTICAL）；`monsterAi.ts` `0135c3a7` / `dungeonEngine.ts` `efd2dee2` 未动；tracked dist `index-B5s1MVga.js` `9decf873…` 783,105 B 10:48:48 未变。报告更正与独立复算逐项一致（470→58/29+29（26/2/1）/412；1135（1134+1）→546→473/41/32；纯 -1 带攻击 13；387/460/0；sample 3 动作/motion=[]），新增测试真实非自证（13/13 + 3/3），全量测试/门禁/自检复跑通过（battle 196/196、data-pvf 183、physics 52、acceptance 41、protocol 72、protocol-ui 32、integration 11、wasm 1140/0、baseline 14/14、主门禁/行为门禁 default/strict 0、demo t48 exit 2、自检 21/21）。
- 建议：captain 可按 t129 状态收尾；待 t131 重跑全量验收后以新 artifacts 为准（当前 11:29:16 的 405/405 不含 t129 新增 3 项；预计 battle 196、总测试数按实际可能 408）；数字与口径的最终基准为 t129 之后的报告（`t124-ai-gate.md` `ad50d769…`、`t129-r18-fix.md` `5881a82e…`）。无阻断/中风险项；无需改代码或重建 dist。
