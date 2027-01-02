# t106 验证记录（acceptance 侧行为门禁期望改 divide 口径 + CE-05 旧文案同步 + 矩阵刷新 + 全量验收 17/17）

- 任务：t106（test-engineer；attempt_id `8cf3adf2-e195-4457-a288-1dc3f085d75d`，attempt 1；2027-01-02 05:40–05:57）。
- 触发：captain 05:35 重建 tracked dist 后跑全量验收 → **16/17 套件、371/371 测试、failed=0**，唯一失败是 stage「行为漂移/量级巡检门禁（behavior-drift-gate）」阶段 A `modelsOk=false`。根因在 **acceptance 侧期望未随 t102 同步**：`scripts/acceptance/behavior-drift-gate-status.mjs` 的 `modelExpect['monster.attackSpeed']` 仍写 t80/SA2-02 的 legacy 期望（expectedDefaultPolicy/profilePolicy=`legacy`、policiesSeen `['legacy']`、windupMs 220、totalMs 520、cooldownRange {277.5, 6475}、cooldownMedian 1387.5），而 t102 已把行为模型默认翻转为 divide（`scripts/audit/behavior-models.json` 30936632：`reference.mode=divide`、`current.expectedDefaultPolicy=divide`、`current.optInPolicy=legacy`）。audit 门禁本身 `--strict` exit 0、blockers 0、warnings 0、四 demo exit 2、all-src 0（见 `docs/verify/t104-run-acceptance.log`）。
- 写范围：`web-client/scripts/acceptance/{behavior-drift-gate-status.mjs,combat-experience-status.mjs,render-matrix.mjs}`（及运行产生的 `artifacts/*.json`）、`docs/test/acceptance-matrix.md`、本文件。**未改**产品源码 / 测试 / `scripts/audit` / tracked dist / README / 其它文档。

---

## 1. 失败快照（t106 前，05:37–05:39 artifacts）

- `acceptance-report.json` 05:39:09，generatedAt `2027-01-01T21:39:09.235Z`：`16/17` 套件、`371/371` 测试、failed=0、skipped=0；唯一 FAIL 阶段 behavior-drift-gate（exit 1，63,706ms）。
- `behavior-drift-gate-status.json` 05:38:59：`failed (2/3)`——A failed（exit 0、blockers 0、warnings 0、helperOk=true、modelsOk=false、sanityOk=true）、B passed（四 demo exit 2）、C passed（all-src exit 0、0/0、missing 0）。
- `modelIssues` 7 条（全部只指向 attackSpeed 的 legacy 期望）：
  `policiesSeen=["divide"]（期望 ["legacy"]）` / `expectedDefaultPolicy=divide（期望 legacy）` / `profilePolicy=divide（期望 legacy）` / `currentWindupMs={"min":110,"max":1100,"median":293}（期望 min=max=220）` / `currentTotalMs={"min":260,"max":2600,"median":693}（期望 min=max=520）` / `currentCooldownMs={"min":384.615,"max":12500,"median":1904.76}（期望 min=277.5, max=6475）` / `currentCooldownMs.median=1904.76（期望 1387.5）`。
- 真实 stats（divide 口径，audit 门禁实测）：`total=1052`、`driftSamples=0`、`driftFraction=0`、`invalidSamples=0`、`explicitOptIn=false`、`profilePolicy=divide`、`expectedDefaultPolicy=divide`、`policiesSeen=["divide"]`、`defaultPolicyReplacementSamples=0`、`referenceMode=divide`、`legacy {windupMs:220,totalMs:520,jitterMin:0.75,jitterRange:0.35,jitDraw:0.5,defaultAttackDelayMs:1500}`、`currentWindupMs {110,1100,293}`、`currentTotalMs {260,2600,693}`、`currentCooldownMs {384.615,12500,1904.76}`、`legacyCooldownMs {277.5,6475,1387.5}`、`ratioRange {1,1}`、`ratioRanges.windup/total/cooldown` 均 `{min:1,max:1,median:1}`。

---

## 2. 改动（2027-01-02 05:40–05:47，cwd=仓库根；行号为当时的锚点）

### 2.1 `web-client/scripts/acceptance/behavior-drift-gate-status.mjs`（门禁期望改 divide，**保持严格、不放宽**）

| 项 | 改动 |
|---|---|
| `modelExpect['monster.attackSpeed']` | 整块重写为 t102 divide 口径：`expectedDefaultPolicy:'divide'`、`profilePolicy:'divide'`、`policiesSeen:['divide']`、`referenceMode:'divide'`、`explicitOptIn:false`、`defaultPolicyReplacementSamples:0`、`ratioRange:{min:1,max:1}`、`ratioRanges:{windup/total/cooldown 均 {min:1,max:1,median:1}}`、`windupRange:{min:110,max:1100,median:293}`、`totalRange:{min:260,max:2600,median:693}`、`cooldownRange:{min:384.615,max:12500}` + `cooldownMedian:1904.76`、`legacyCooldownRange:{min:277.5,max:6475,median:1387.5}`（旧基线对照）；保留 `kind:'attack-speed'`、`total:1052`、`driftFraction:0`、`invalidSamples:0`。 |
| `checkModelStats` | 新增严格断言：`referenceMode` 精确相等；`windupRange`/`totalRange` 的 min/max/**median** 精确相等；`ratioRanges` 三个键（windup/total/cooldown）各 min/max/median 精确相等；`legacyCooldownRange` min/max/median 精确相等；`explicitOptIn===false`、`defaultPolicyReplacementSamples===0` 在期望声明或 stats 含该字段时强制检查（原有逻辑保留）。**未删任何断言、未放宽**。 |
| 头注 / `contract` | 补 t102 说明：attackSpeed 期望 divide；t80-attack-speed 夹具语义反转（强制默认 legacy 不缩放、未 opt-in，仍为 R9-opt-in-required + R9-behavior-drift 反例）；contract A 记录 divide 期望与 legacy 对照；contract B 补充夹具反转说明。 |
| `DEMO_CASES` | 未改（四 demo 仍要求 exit 2 且 blockers 含预期规则/模型）。 |

### 2.2 `web-client/scripts/acceptance/combat-experience-status.mjs`（CE-05 t102 口径 + CE-04/CE-17 旧口径同步）

| 项 | 改动 |
|---|---|
| CE-05 整块 | 不再写「t80/SA2-02 默认 legacy 不除 attackSpeedScale…仅 opt-in divide」。新口径：**t102 默认 divide**（动作时长/windup ÷attackSpeedScale；PVF 注释 1000=100% 调速语义依据，**EXE 消费点未定位 → provisional/待证**）；`[cooltime]` 消费（攻击结束优先 `prog.cooltimeMs[attackIndexUsed]` 原值 ms，攻击索引来自 `.act [SET ACTION][ATTACK] n` 或 0，不乘 jitter、不除 scale）；无 cooltime 时 divide 冷却 = `attackDelay / attackSpeedScale`（不乘 jitter、默认 1.0）；仅 profile `monster.attackSpeed.scalePolicy='legacy'` 显式 opt-in 才回旧基線 220/520 + `attackDelay×(jMin+draw×jRange)`。 |
| CE-05 signals / landed | 保留 `policyFields = /attackSpeedScalePolicy/.test(ai) && /attackSpeedScaleApplied/.test(ai)`（已核对 t102 后 `monsterAi.ts` L385-387/L595-596 仍输出这两个字段，正则仍匹配）；新增 divide 默认锚点 `scalePolicyRaw === 'legacy' ? 'legacy' : 'divide'` + `base / attackSpeedScaleUsed`、cooltime 锚点 `prog.cooltimeMs[attackIndexUsed]` + `attackDelayMs / attackSpeedScaleUsed`；`landed = policyFields && divideDefault && cooltimeUsed && engHitPoint`（全部源码锚点）。 |
| CE-05 测试映射 | `[/t48 attackSpeedScale/, /T49-SRC-ENGINE/, /T102-DIVIDE/, /T102-COOLTIME/, /T102-COOL-INDEX/, /T102-PROFILE/, /T102-ANCHOR/, /T102（改自 T80-SA2-02）/]`（真实测试输出 153 条中均存在且 ok）。 |
| CE-05 residual / boundary | 如实保留 **partial**（EXE 消费点未实证；不写「攻速缩放已证正确」）；记录 t80 回退 → t102 翻回 divide 的历史与前后数值（goblin 400：.ani 600/1300、fallback 550/1300、冷却 3750；legacy 220/520/1387.5；botticelli/chiefmong cooltime 4000/500；初始冷却 0、受击 none、连段 165/250；装备/称号 [attack speed] 不在 0:2 包，未达成未伪造）。 |
| CE-04（3 处） | 「无 attackAni 仍回退 220/520」→「无 attackAni 仍回退 base 220/520（t102 默认 divide 再 ÷scale，如 goblin 400 → 550/1300）」（注释/信号/residual 同步）；CE-04 保持 partial。 |
| CE-17（4 处） | 「SA2-02 攻速 scalePolicy 默认 legacy」→「自 t102 起默认 divide、legacy 仅显式 opt-in」；t84 策略字段信号的「scalePolicy=legacy」→「自 t102 起显式 divide（默认）、legacy 仅 opt-in」。 |

### 2.3 `web-client/scripts/acceptance/render-matrix.mjs`（矩阵文案）

- §0 CE-05 摘要与 §0 标题清单：改 t102 divide 口径（含 [cooltime]、旧式冷却不乘 jitter、legacy 仅 opt-in、provisional/待证）。
- §2 标题：改为「t106 按 t102 等修复后最终字节重跑（t65..t103+t106；tracked dist index-BlZU7o4C.js 746,584 B 096e5019448f… 05:35:11 重建）」；§6 标题加 `t98..t104+t106`。
- §2.3 口径说明：attackSpeed 期望 divide（referenceMode、ratioRanges 三项 {1,1,1}、current 范围与 median、legacy 对照、验收脚本逐项精确断言）；
- §2.3 attackSpeed `fmtMs`：由 `windup/total min/max` 改为 `referenceMode`、`windup/total/cooldown` 各自 `min..max (median …)`、`ratioRanges` 三项。
- §5.4 交付行（L456）：状态列表加 `t98..t103/t106`；加「t106 已按 t102 等修复后最终字节重跑并刷新（t85+t98..t103+t106；dist index-BlZU7o4C.js 746,584 B）」；动态状态补 t98/t99/t100/t101/t102/t103/t104/t105/t106；timeout 注记更新为第 16 阶段 900000、第 17 阶段 1200000、all-src 600000。
- 历史段加注（标明为当时快照、现状见 t102/t106 段）：t80 段 AI-06；round-7 段 scalePolicy 默认 legacy；t88 段 fallback 220/520 与 legacy 240/520。
- **新增 §5.4 段（§6 之前）**：t98（协议失败回包/拾取复位，14,392 B）、t99（传送门视觉，10,393 B）、t100（城镇 walk，13,587 B）、t101（.act 怪动画 587 只，13,523 B）、t102（攻速默认 divide/[cooltime]/去自造项，25,938 B；含「acceptance 侧同步（t106）」小段）、t103（GetItem.ani，13,345 B，635/640 层有 getitem.ani、5 层缺）、t104/t105 进行中占位（**不写结论**：`analysis/e2e-final7/` 仅 raw/profile/tools 进行中快照、README 未落盘；round-13 报告未落盘）；当前 tracked dist 绑定（index-BlZU7o4C.js 746,584 B 096e5019448f… 05:35:11、pvfWorker-C4lLI55x.js 88,188 B、index.html 5,057 B 363936466705）。

---

## 3. 验证（2027-01-02 05:43–05:57）

| 步骤 | 命令 | 结果 |
|---|---|---|
| 语法 | `node --check behavior-drift-gate-status.mjs` / `combat-experience-status.mjs` / `render-matrix.mjs` | 全部 exit 0（期间修 1 处 contract 文案手误：`'divide'` 单引号嵌单引号字符串，改为不带引号） |
| 第 17 阶段单跑 | `node web-client/scripts/acceptance/behavior-drift-gate-status.mjs --json %TEMP%\t106-g17.json` | **passed 3/3、exit 0**：A strict exit 0、blockers 0、warnings 0、infos 0、models 4、**helperOk=true、modelsOk=true、sanityOk=true**；B 四 demo（t48 / t80-attack-speed / t80-pushaside / t80-hitstun）exit 2 且 pass=true；C all-src exit 0、0/0、missing 0 |
| CE 单跑 | `node web-client/scripts/acceptance/combat-experience-status.mjs --json %TEMP%\t106-ce.json` | `partial (10/17)`、tests **153/153**、stale=false；**CE-05 landed=true、status=partial**（label「t102 默认 divide…provisional/待证」；signals：t102 默认 divide 锚点 + cooltime 锚点 + hitPoint 消费 + 策略字段）；CE-17 landed=true、partial（t102 口径）；CE-04 partial、sig 含 t102 |
| **全量验收** | `node web-client/scripts/acceptance/run-acceptance.mjs`（05:48:51–05:55:18，后台） | **ACCEPTANCE PASSED: suites 17/17, tests 371/371, failed=0, skipped=0** |
| 矩阵渲染 | `node web-client/scripts/acceptance/render-matrix.mjs`（两次：05:55:23 → 05:56:23，第二次在 t106 标 completed 后） | exit 0；最终 `docs/test/acceptance-matrix.md` **mtime 2027-01-01T21:56:26.229Z（本地 2027-01-02 05:56:26）、220,588 B、447 行、无 NaN**；生成时间 `2027-01-01T21:56:23.474Z`；渲染后核对 t98–t103 段、t104/t105 in_progress、t106 completed（test-engineer）、CE-05 divide 摘要、§2.3 divide 口径、dist 绑定文案均为 true |

全量验收各阶段（05:48:51–05:55:18，日志摘录）：

- PASS tsc --noEmit exit=0 9405ms；验收测试 (41/41)；线 A 物理单测 (47/47)；线 B 数据单测 (161/161)；协议层单测 (65/65)；协议 UI 单测 (32/32)；集成回归 (11/11)；基线 golden 夹具 (14/14)；wasm golden 对拍；D1；ROOM-02；战斗体验状态 exit=0 13897ms；映射对账；运行时接线审计；未实证语义防复发门禁 exit=0 268032ms；行为漂移/量级巡检门禁 exit=0 60378ms；vite build（临时 outDir）exit=0 5344ms。
- `acceptance-report.json` 05:55:18，generatedAt `2027-01-01T21:55:18.881Z`：17/17、371/371、failed=0、skipped=0；stage16 passed、stage17 passed。

---

## 4. 最终 artifacts（05:49–05:56）

| artifact | 时间 | 读数 |
|---|---|---|
| `acceptance-report.json` | 05:55:18，25,114 B | 17/17 套件、371/371 用例、failed=0、skipped=0 |
| `behavior-drift-gate-status.json` | 05:55:13，15,567 B | passed 3/3；A exit 0 {blockers 0,warnings 0,infos 0,models 4}、modelsOk=true、sanityOk=true、helperOk=true；attackSpeed stats：total 1052、drift 0、driftFraction 0、invalid 0、explicitOptIn false、profilePolicy divide、expectedDefaultPolicy divide、policiesSeen [divide]、defaultPolicyReplacementSamples 0、referenceMode divide、currentWindupMs {110,1100,293}、currentTotalMs {260,2600,693}、currentCooldownMs {384.615,12500,1904.76}、legacyCooldownMs {277.5,6475,1387.5}、ratioRange {1,1}、ratioRanges 三项 {1,1,1}；B 四 demo exit 2（t48: R9-behavior-drift；t80-attack-speed/t80-pushaside/t80-hitstun: R9-opt-in-required+R9-behavior-drift）；C all-src exit 0 {blockers 0,warnings 0,infos 49,consumedSemantics 135,fallbacks 132,fallbackConsumed 40,codeMagic 2585,commentMagic 614,ignoredHits 1156}、coverage discovered 61/scanned 61/missing []；gaps [] |
| `combat-experience-status.json` | 05:49:43，48,409 B | partial 10/17、tests 153/153、stale=false、shaMatch=true；passed CE-01/02/06/08/09/10/11/12/13/14；partial CE-03/04/05/15/16/17；blocked CE-07；R2-A10 blocked |
| `combat-experience-test-output.json` | 05:49:43，42,390 B | battle 117/117、integration 11/11、data 25/25 |
| `d1-status.json` / `d1-test-output.json` | 05:49:28 | passed、stale=false |
| `room02-status.json` / `room02-integration-output.json` | 05:49:29 | passed 7/7、stale=false |
| `unverified-semantics-gate-status.json` | 05:54:13，3,236 B | passed 3/3（G1 strict exit 0、blockers 0、warnings 0、infos 50、consumed 107、fallbacks 132、fallbackConsumed 40、codeMagic 916、commentMagic 433；G2 demo R1+R2；G3 自检 21/21） |
| `wiring-audit.json` | 05:56:26（render-matrix 既有行为重写，大小 21,386 B≈不变） | wired 57/57、legacy 13/13、pending 9/9、pendingUnexpectedlyFixed [] |

**tracked dist 未动**（未重建/覆盖）：`web-client/dist/assets/index-BlZU7o4C.js` 746,584 B `096e5019448f…` 05:35:11；`index.html` 5,057 B 363936466705 05:35:11；`pvfWorker-C4lLI55x.js` 88,188 B 05:35:11。

---

## 5. 遗留 / 如实标注

1. **t104（browser-qa，新 dist 浏览器实测）与 t105（reviewer，round-13 复审）进行中**：矩阵已写 in_progress 占位并注明「不写结论」；`analysis/e2e-final7/` 当前仅有 raw/profile/tools 进行中目录、README 未落盘；round-13 报告未落盘。待其完成后由后续矩阵刷新补记（模板已含 t98–t103 段与 t104/t105 动态状态，重跑 `render-matrix.mjs` 即可更新状态）。
2. **CE-05 仍 partial**：EXE 的攻速→动画帧时长消费点未定位（t95 §2.2/§6#1）；t102 的 divide 默认是 PVF 注释语义依据 + provisional，不写成 PC 事实。CE-17 的 scalePolicy 仅同步默认值描述，其余（SA2-05/06/07 口径）未变。
3. **`tests/acceptance` 未改**：AI-06 已在 t102 侧同步（goblin 400 divide 550/1300/3750、legacy 220/520/1387.5），本次验收 tests/acceptance 41/41 通过，无需改动。
4. **矩阵中历史段**（t80/t88/round-7）保留当时快照原值并加注「t102 起反转为默认 divide」；以 t102/t106 段为现状。
5. 自动化 artifacts（`scripts/acceptance/artifacts/*.json`）由本次 run-acceptance/CE/gate 运行重写；`wiring-audit.json` 由 render-matrix 既有行为重写（不涉产品行为）。`%TEMP%\t106-*` 临时文件已清理。
