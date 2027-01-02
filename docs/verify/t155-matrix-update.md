# t155 最终验收 + 矩阵刷新（append-only）：音效第二批 / 技能表现第二批 / 过关判定与慢动作证据 / round-22 / t154

- 任务：t155（test-engineer；attempt_id `6733fccb-d7ec-4fb5-876b-c4a5eb76f371`，attempt 1；2027-01-02 21:29–21:45）。
- 写范围：`docs/test/acceptance-matrix.md`、`web-client/scripts/acceptance/render-matrix.mjs`（+ 运行自动 artifacts）、本文件。**未改**产品源码 / 测试 / dist / audit 脚本 / 其它文档。

## 1. 输入（落盘实测）

| 路径 | 字节 | 行数 | mtime (UTC) | sha256 前缀 |
|---|---|---|---|---|
| `docs/review/battle-feel/round-22.md` | 36,791 | 212 | 2027-01-02T12:54:14Z | `c9bf2630e53700a7` |
| `docs/verify/t147-audio-batch2.md` | 27,445 | 116 | 10:03:43Z | `c0e11e919f8e5135` |
| `docs/verify/t148-skill-batch2.md` | 25,104 | 206 | 10:44:39Z | `cf3db8a65fc7b4ad` |
| `docs/verify/t148-candidates.json` | 846,812 | - | 10:31:40Z | `c64834b233b4688f` |
| `web-client/tools/derive_skill_presentation.py` | 15,214 | 282 | 10:31:45Z | `fdd0cd2c7393672d` |
| `docs/verify/t146-audio-attrib.md` | 20,141 | 159 | 09:54:37Z | `8f5db042d26443bc` |
| `docs/verify/t154-browser-e2e.md` | 11,586 | 69 | 13:27:48Z | `9cddb913e8517093` |
| `analysis/e2e-final12/README.md` | 33,860 | 223 | 13:27:49Z | `a629b6152e3b4a3e` |
| `docs/reverse/dungeon-clear-slowmotion.md` | 31,777 | 247 | 09:28:38Z | `1676d1533bcbd88c` |
| `docs/reverse/pvf-clear-slowmotion-inventory.md` | 43,720 | 401 | 09:45:56Z | `29264d0965f7f201` |
| `docs/verify/t150/clear-slowmotion-inventory.json` | 51,172 | - | 09:44:02Z | `00b1ed5ab7f6415e` |
| `docs/reverse/t151-finish-trigger.md` | 31,098 | 261 | 09:53:16Z | `c441c5c99c82a61e` |
| `docs/verify/pc-observed-finish-2027-01-02.md` | 21,330 | 206 | 11:48:07Z | `0f5a09fd12bdd783` |

- **round-22（t153，reviewer）**：**verdict = pass**，无 blocker / high / medium；三处如实说明（① 自检旧报 18/21 超时 → 本任务已验证 21/21；② artifacts 未刷新 → 本任务已刷新 439/439；③ `.act [SOUND]` 统计两口径并列）。独立构建 6/6 与 tracked dist 一致。
- **t152**（`docs/verify/pc-observed-finish-2027-01-02.md`）：PC 原版动态实测只到洛兰首间房、未到 Boss 房 / 未通关，**未观察到慢动作（无法证伪）**；前台主 tick ≈196–245/s 无骤降，失焦降频 0–51/s 属正常降频非慢动作。

## 2. 全量验收重跑（21:30:12–21:33:13 本地）

命令：`node web-client/scripts/acceptance/run-acceptance.mjs`（后台 job，RUN_EXIT=0）。

- **ACCEPTANCE PASSED：17/17 套件、439/439 测试、failed=0、skipped=0**。
- 阶段：tsc exit 0（4,345ms）；acceptance 41/41；physics 52/52；**data-pvf 217/217**；protocol 72/72；protocol-ui 32/32；integration 11/11；**baseline 14/14**；wasm golden 通过；d1 665ms；room02 937ms；CE 8,586ms；check-map 353ms；wiring-audit 276ms；**gate16 121,442ms passed**；**gate17 27,307ms passed**；vite build（临时 outDir）2,151ms passed。
- 439 = acceptance 41 + physics 52 + data-pvf 217 + protocol 72 + protocol-ui 32 + integration 11 + baseline 14；**`tests/battle` 238/238 由 CE 阶段执行并计入 CE tests**（run-acceptance 总数不含 battle）。
- **`acceptance-report.json`**：25,558 B、mtime `2027-01-02T13:33:13.169Z`、generatedAt `2027-01-02T13:33:13.167Z`（本地 21:33:13）、sha256 `40043cea5492d1b2…`、17/17、439/439、fail 0、skip 0。
- **tracked dist 未被重写**（vite build 走临时 outDir）：`index-BHo2YjXx.js` 813,172 B `b0bdfa1a55e92a85b4c6ad6a667615ee641bcc3e802c54913bb3ff7de4a3fb9c`，`pvfWorker-A5Gm-knD.js` 92,544 B `c81f1a80a3b7f7c4…`，`index.html` 5,057 B `f66f2e08c46311dd…`，CSS 5,040 B `22f00de2…`；全部 mtime `2027-01-02T10:47:23.891Z`（本地 18:47:23），与 t154 / round-22 记录一致。

## 3. artifacts 实测（本轮新产物）

| artifact | 字节 | mtime (UTC) | sha256 前缀 | 关键值 |
|---|---|---|---|---|
| `acceptance-report.json` | 25,558 | 13:33:13.169Z | `40043cea5492d1b2` | 17/17、439/439、fail 0、skip 0 |
| `combat-experience-status.json` | 53,483 | 13:30:41.617Z | `e5113385f355a3fa` | partial 10/17、tests 274/274、stale=false、shaMatch=true、checkedAt `13:30:41.602Z` |
| `combat-experience-test-output.json` | 72,875 | 21:30:41 本地 | - | 含 T147 6 条 + T148 6 条新用例 |
| `unverified-semantics-gate-status.json` | 3,236 | 13:32:43.695Z | `cedce39846347e51` | passed 3/3、selfTest 21/21 |
| `behavior-drift-gate-status.json` | 15,564 | 13:33:11.002Z | `06d0d9623276a88a` | passed 3/3 |
| `d1-status.json` | 6,076 | 13:30:32.100Z | `7f200edb41f53ce2` | passed、stale=false |
| `room02-status.json` | 8,562 | 13:30:33.039Z | `f9851ef70eadd429` | passed 7/7、stale=false |
| `wiring-audit.json` | 21,386 | 13:38:23.054Z | `eec5107542c1c468` | 57/57、13/13、9/9 |

**CE 逐项**：passed = CE-01/02/06/08/09/10/11/12/13/14；partial = CE-03/04/05/07/15/16/17；**blocked 0**；CE-07 partial 且 landed=true。tests 274/274 = battle 238/238 + integration 11/11 + data 25/25（较 t141 的 262 增加 12：t147 6 条 + t148 6 条）。t147/t148 不改 CE 17 项判定，`combat-experience-status.mjs` 未被本任务修改。

**gate16 自检 21/21 已确认（两条独立证据）**：
1. 本轮 `run-acceptance` 的 gate16 stage：exit 0、duration 121,442ms；artifact `selfTest` = `{pass:true, exitCode:0, durationMs:106413, tests:21, passCount:21, failCount:0, skipped:0}`，outputTail 含 `tests 21 / pass 21 / fail 0`；strict `{blockers:0, warnings:0, infos:50, consumedSemantics:108, fallbacks:132, fallbackConsumed:40, codeMagic:929, commentMagic:484}`。
2. 独立单跑 `node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs`（21:33:24–21:35:07）：**exit 0**（SELFTEST_EXIT=0）。→ round-22 中「18/21 超时」为当时环境所致，本轮确认 21/21。

**gate17**：passed 3/3，A 子项 exit 0、`{blockers:0, warnings:0, infos:0, models:4}`。

## 4. 矩阵改动（`render-matrix.mjs` 250,765 → 278,843 B；+28,078）

1. **新增独立章节 `## 5.6 2027-01-02 17:00 后：表现层第二批（音效/技能表现）与过关判定/慢动作证据`**，含 6 个小节：
   - `### 5.6.1 t147 音效第二批（completed）落地`：`.chr [weapon wav]`（8 .chr / 48 块 / 30 非空 / 90 标签 / 62 唯一、missing=[]；gunner/atgunner 12 块全空；R_*_ATK 优先不叠加；STICKA_HIT_01/02）；`.act [SOUND]`（首条、offset 不消费、stay/move/damage2 未接；统计两口径并列：t147 报告 1,724 文件 / 2,889 cue / 1,009 唯一；round-22 含注释 1,739 / 1,710 非注释 cue / 2,890 / 1,009；6 缺失标签一致）；GROUP 64 组 / 130 ITEM / 44 成员、**0 MUSIC**（150 图 BGM 仍无解）；拾取 ITEM_PICK / GOLD_DROP1,2 / UI CLICK_BUTTON1；测试 t147AudioBatch2 10/10、t147AudioBatch2Events 6/6。
   - `### 5.6.2 t148 技能表现第二批（completed）落地`：候选工具 `derive_skill_presentation.py`（1,248 行 / 1,349 skl；exact 110 / fuzzy 201 / none 937；启发式非权威）；表 8→28 键（新 20 键及 certainty）；通用分支去 fireexplosion 占位 → attack2 + overAnis [] + warnOnce；判定/伤害/冷却未改；哨兵帧寿命修复（handstrike 620/560）；预载 79 条；测试 t148SkillBatch2 7/7、t148SkillBatch2Engine 6/6；49 夹具 fallback 0 mismatch。
   - `### 5.6.3 t153 round-22（reviewer）verdict=pass`：无 blocker/high/medium；独立复跑 battle 238、data-pvf 217、baseline 14/14、门禁 exit 0（0/50/108/132/40/929/484/482、coverage 79/14/65、6/6 IDENTICAL）；三处如实说明及本任务的对应处置。
   - `### 5.6.4 t146 归因与 t154 浏览器实测（新 dist index-BHo2YjXx.js）`：t146 六项归因（洛兰 goblin 无 sound 字段、暴击 0.72^4≈26.9%、致死分支跳过闪白=缺陷候选、命中火花抓帧不可辨、3 击 SSS 窗口 ~30ms 被第 4 击覆盖、A/Z=#5 鬼斩 / S=#46 上挑）；t154 通过项（手势 unlock 381ms→running/48kHz、decode 全 ok、BGM 4 首、NPC_SERIA_TALK_02 仅 1 次、weapon hit 回退 STICKA_HIT_01×3 / STICKA_HIT_02×1、挥砍仍 SM_ATK_01/02/03、SM_JUMP 0.14s/6300B、CLICK_BUTTON1 0.46s/21888B、ITEM_PICK 0.0294s/2500B×2、Z/A=#5 鬼斩 1988ms、S=#46 上挑 1949ms、受击红字、console 零错误）与**未观测/未达成**（物理出声 headless 静音、GOLD_DROP1/2、`.act [SOUND]` 无样本、`.ani` 帧 sound #5/#46、B 段 STICKB_HIT_01 未抽到、#5/#46 仅帧级近似、其它 20 键未触发、3 击 SSS 未触发、暴击 8<20 采样、受击闪白/命中火花未 60fps 裁剪、顿帧未见、金币飘字未触发、任务面板/气泡/城镇双击/朝向未复测）。
   - `### 5.6.5 过关判定与慢动作证据（t149–t152，如实：多为静态/部分动态）`：无全局 timeScale 慢动作；唯一候选 = `etc/finishsystem.etc` Finish 系统（A12 代码 0 次 SlowDown）；t151 更像组队 2–4 人终结/成功失败演出 → 「单人过关击杀慢动作」降级为候选；t150 PVF 205,111 条目无慢动作字段、`.mob [die effect]` 939 条（937+2、69 唯一）、`.dgn [clear condition]` 3 文件与 `[boss room entrance condition]` 3 文件未消费；t152 只到首间房未观察到慢动作（无法证伪）；**更正注记**：t149 §5 写 web「发 1:49（28B 旧布局）」是旧快照，现码已走 `encodePlayResult(score, rankCode)`（A12 百分制 0..100，t35/RV-05 已修）→ 矩阵写「1:49 百分制已修；0:34 未解析、1:73 回包未处理」并注明 t149 该表述过时。
   - `### 5.6.6 第二批与过关慢动作遗留清单（如实）`：t147 遗留（脚步/落地、GROUP 无 MUSIC、gunner 无 weapon wav、`.act` offset/多行/stay/move/overturn、AMBIENT/混音、技能施放音、`.npc field wav`、`.obj`、纸娃娃帧 sound）；t148 遗留（候选启发式非 PC 权威、未映射技能走通用 attack2、奖励/伤害/冷却未改、`skillPresentation.ts` 仍在门禁 coverage missing）；t154 未确认项；过关慢动作候选未证实与 0:34/1:73/1:74 协议缺口。
2. **任务状态行**（t132–t155 动态，`teamTaskStatus`）：t137–t155 全量列出；t145 改标「旧 dist 浏览器实测」、t146–t152 归因/第二轮/过关慢动作、**t153（reviewer round-22，verdict=pass）**、t154（新 dist 浏览器实测）、t155（最终验收 + 矩阵/CE 刷新）。
3. **交付行**：done-list 增补 `t146/t147/t148/t149/t150/t151/t152/t154`，并加「**t153 round-22 复审 verdict=pass**」「**t154 新 dist index-BHo2YjXx.js 浏览器实测（第二轮）**」；状态串尾部追加 t146–t155（t145 标签改为「旧 dist 浏览器实测」）。
4. **§2 标题**改为 t155 重跑版：`artifacts 来自 t155 重跑全量验收（tracked dist index-BHo2YjXx.js 813,172 B b0bdfa1a… 18:47:23 重建；ACCEPTANCE PASSED 17/17、439/439、failed=0、skipped=0；acceptance-report 2027-01-02T13:33:13.167Z、25558 B、sha 40043cea5492…；439 = acceptance 41+physics 52+data-pvf 217+protocol 72+protocol-ui 32+integration 11+baseline 14；tests/battle 238/238 由 CE 阶段执行并计入 CE tests 274/274）…`。
5. **§5.3 CE 现状整行**替换为 t155 核对版：partial 10/17、tests 274/274（battle 238/238 + integration 11/11 + data 25/25）、stale=false、shaMatch=true、checkedAt 2027-01-02T13:30:41.602Z、53,483 B、sha256 `e5113385f355a3fa…`、passed/partial/blocked 列表、CE-07 partial/landed=true、CE-05 待证、t147/t148/t153/t154/t146/t149–t152 不改 CE 口径、dist 未变。
6. **§6 标题**：`t98..t145 遗留` → `t98..t155 遗留`。
7. **wiring 说明**：`t141 按 t124..t139 最终字节重核` → `t155 按 t124..t148 最终字节重核（t155 无产品改动）`。

## 5. 矩阵最终状态

- 文件：`docs/test/acceptance-matrix.md`，**mtime `2027-01-02T13:38:23.064Z`（本地 21:38:23）、347,659 B、621 行、生成时间 `13:38:18.707Z`、无 NaN**（此前 t141 版：319,813 B / 573 行 / 08:09:06Z）。
- 渲染后核对为 true 的关键字：`## 5.6 2027-01-02 17:00 后`、`### 5.6.1`–`### 5.6.6`、`t147（P0 音效第二批）`、`t148（P0 技能表现第二批）`、`t153（reviewer round-22，verdict=pass）`、`t154（新 dist 浏览器实测）`、`CE 现状（t155 核对`、`partial 10/17`、`tests 274/274`、`blocked 0`、`439/439`、`17/17`、`40043cea5492`、`25558 B`、`R20-F1`、`round-22`、`t155（最终验收 + 矩阵/CE 刷新）`。
- `render-matrix.mjs`：250,765 → **278,843 B**、737 行（+47 行）、`node --check` exit 0。

## 6. 备注

- round-22 verdict=pass，无 findings 需上报；t153 已 completed、t154 已 completed、t155 本任务。
- 本任务**未改**产品源码 / 测试 / dist / audit 脚本 / `combat-experience-status.mjs` / 其它文档；未重建 tracked dist（hash 与 mtime 未变）。
- 如实保留：t154 未观测项不写通过（headless 静音只证明管线；1:49 百分制已修 + 0:34 未解析 / 1:73 回包未处理；t149 §5 旧快照已在矩阵更正）；t145 旧 dist 证据不作为本批依据。
- `%TEMP%\t155-*` 已清理。
