# t108 矩阵补记（append-only）：t104 新 dist 浏览器实测 + round-13 → t107 → round-14 闭环

- 任务：t108（test-engineer；attempt_id `76b87bfc-cdc4-4927-a572-41cd3e17e733`，attempt 1；2027-01-02 06:05–06:12）。
- 写范围：`docs/test/acceptance-matrix.md`、`web-client/scripts/acceptance/render-matrix.mjs`（+ 运行自动 artifact `artifacts/wiring-audit.json` 重写）、本文件。**未改**产品源码 / 测试 / `scripts/audit` / tracked dist / README / 其它文档；**未重跑验收**。
- 输入证据（均为落盘实测，06:06–06:09 读取）：
  - `analysis/e2e-final7/README.md` 31,957 B / 207 行 / 06:03:53（t104 browser-qa，新 dist `index-BlZU7o4C.js` 746,584 B `096e5019448f…`）
  - `docs/review/battle-feel/round-13.md` 31,165 B / 181 行 / 05:57:01（t105 failed，verdict=needs_revision）
  - `docs/review/battle-feel/round-14.md` 14,633 B / 非空 81 行（split 111 行）/ 06:08:42 落盘；实测 sha256 `0bb5ea41786ab9784f143151fdd0cb4069c42ef797fe03f6e17ad894b5d7ec61`；verdict=pass（captain 消息记 `5a233d82…`，以当前文件实测为准）
  - `docs/verify/t102-attack-speed.md` 34,250 B 06:04:10；`docs/verify/t100-town-movement.md` 14,470 B 06:04:17；`web-client/tests/battle/t102-attack-speed.test.ts` 28,332 B 06:02:19；`web-client/tests/data-pvf/fixtures/README.md` 10,331 B 06:08:40（R14-L1 修复后）；dist 05:35:11 未变。

## 1. 改动（render-matrix.mjs）

- §5.4 旧 t104/t105 占位段整段替换（旧句「README 未落盘…不写 t104 结论」等已清除）为三段 + 占位：
  1. **t104 段**（browser-qa，completed）：入口（CDP 5 资源 + HTTP 5 资源 sha256 与 dist 一致、OPFS 命中 0）；monitor 05:37:43→06:00:24、final=true、events 246、全 0 错误、warn 102 全 provisional/规则；城镇移动（单按右 +130 px、单按左 −124 px、双击+按住 +130 px 无加速、Shift+右 +112 px，均 walk 远低于 dash 243，读数 ±）；副本（洛兰两图仅 4 只哥布林、动画正常、右侧 4 只面朝玩家、无占位方块；怪速 64–74 px/s 中位≈70，吻合 t73 69.23）；攻击（divide console.warn 证实；-17 命中 6 帧 4118/6255/8048/9159/13204/14292ms、间隔 2137/1793/1111/4045/1088ms；4 只轮番不可当单只冷却、不能断言 3750ms 精确验证；对 t82 主观变慢）；受击/击退与 HP 24814→24423/28350；X 4 Combo 50% 1:42 0→4、Z MP−17；传送门视觉（自绘条/浮动目标名已消失、PVF 门柱光效保留）；**未达成/未验证 11 条如实列举**（`.act` 怪未到达、拾取 GetItem.ani 未分辨、失败 toast 未触发、消耗品 Digit1 未验证、换房/重访 1:48 未复测、0 速怪/出生越界未遇到、副本内 dash 未做、冷却精确未验证、玩家左侧/绕后/多怪种 pixel 未做、Boss/翻牌/协议 UI/A-11 未做、与 PC 对照未重做）。
  2. **round-13 / t107 / round-14 段**：t105 round-13 **needs_revision（failed）**——产品/字节/测试/门禁/验收全通过（独立构建 6/6 IDENTICAL、tsc 0、battle 117/117、data-pvf 161/161、acceptance 41/41、主门禁 0/0 infos 50、行为门禁四模型 drift 0、四 demo exit 2、自检 21/21、run-acceptance 17/17 371/371）；唯一 medium R13-F1（t102 报告 L18/L69/L130 误称 botticelli/chiefmong `.ani` 解析失败回退 220/520；TS parseBinaryAni 实际成功：tongbae 408 B/7 帧/1330ms、attack_0 103 B/2 帧/1200ms、diagnostics=[]；decide 按 timingSource=ani ÷scale → botticelli 665/1330、chiefmong 706/1412）；3 low R13-F2（t102 测试旧 dist 名断言失效）、R13-F3（t100 报告单位口径）、R13-F4（pvfCatalog:3176 预载遗留）。t107 **completed**：t102 报告 34,250 B `2a9e3eba…`（三处更正 + §7 + R13-F4 记入）、t100 报告 14,470 B `f5f73d12…`、t102 测试 28,332 B `5b5fcc93…`（删硬编码旧 dist 名→读 dist/index.html；新增 T102-REAL-ANI-R13：真实 `.ani` 字节→parseBinaryAni→timing→loadMonsterDef 缓存→monsterAttackAniInput→decide：665/1330、706/1412、300/650；夹具 tongbae 408 B / chief_attack_0 103 B / foreman_attack1 428 B）；自测 tsc 0、t102 6/6、battle 118/118、data-pvf 161/161、acceptance 41/41、门禁默认/strict exit 0、demo t48/t80-attack-speed exit 2；**产品源码与 dist 未改**。round-14 **verdict=pass**（无正式任务 ID，按 captain 请求产出）：R13-F1..F4 全部关闭（R13-F4 记录性质、当前缓存命中、属未来 `.ai` 多动作轮转前提）；独立复跑 tsc 0、t102 6/6、battle 118/118、data-pvf 161/161、acceptance 41/41、主门禁/strict exit 0、行为门禁 exit 0（attackSpeed policiesSeen [divide]）、demo exit 2；**新增 R14-L1（low，文档）**：fixtures/README.md 5 处控制字符损坏——**captain 06:08:40 已修复**（5 处替换、bad ctls 0、仍 10,331 B）。dist/源码未因 t107 改动（index-BlZU7o4C.js 746,584 B `096e5019…` 05:35:11、pvfCatalog 9379bb82、dungeonEngine e855b273、monsterAi 384f17f2、main d3b22142 等未变）→ t106 05:55:18 的 acceptance-report（17/17、371/371）与 CE 05:49:43 仍对应当前产品/dist 字节。
  3. **后续进行中占位**（按 team.json 只记状态、不写结论）：t109（web-auditor 提示体系审计）in_progress、t110（web-engineer-2 提示体系修复第一批）in_progress、t111（web-engineer-1 城镇传送门落点/触发对齐）in_progress。
- 交付行（§5.4 L456）：完成列表加 `t104/t107`；动态状态加 t104/t107/t108/t109/t110/t111；t105 标 `=failed（reviewer）（needs_revision）→ t107 =completed（web-engineer-1）→ round-14（reviewer）verdict=pass（无正式任务 ID）`；补「t108 仅补记…未重跑验收（artifacts 仍 t106 运行）」。
- §2 标题注明 artifacts 来自 t106 05:55:18 全量重跑、t108 未重跑；§6 标题加 `t106..t111`。
- §5.3「当前判定」行后新增 **CE 现状（t108 核对，artifacts 未变）**：CE 保持 **partial 10/17**（tests 153/153、stale=false、05:49:43）——攻速语义已按 t102 默认 divide 落地（t104 console.warn 证实、CE-05 landed=true），但 **EXE 攻速消费点未定位 → CE-05 仍 partial/待证**；CE-03/04/15/16/17 partial、CE-07 blocked（.ai 未接）；passed CE-01/02/06/08/09/10/11/12/13/14；t105/t107/round-14 未改产品与 dist，CE/验收 artifacts 未重算。

## 2. 矩阵渲染与核对（2027-01-02 06:09:54–06:09:56，本地）

- `node web-client/scripts/acceptance/render-matrix.mjs` → exit 0；脚本内部打印 `wrote … (426 lines)`，以文件实测为准。
- **矩阵 `docs/test/acceptance-matrix.md`：mtime 2027-01-01T22:09:56.530Z（本地 2027-01-02 06:09:56）、226,784 B（较 t106 的 220,588 B +6,196）、451 行（+4）、生成时间 22:09:54.753Z、无 NaN**（t108 标 completed 后再渲染一次，最终 mtime/字节/行数见 append-only 证据）。
- 渲染后实测（true）：t104 段、round-13/t107/round-14 段、t109–t111 占位；`verdict=pass`、`非空 81 行`、`0bb5ea41`、`R14-L1`、`T102-REAL-ANI-R13`、`R13-F1`、`R13-F4`、`+130 px`、`双击右+按住 +130 px`、`Shift+右 1000ms +112 px`、`2137/1793/1111/4045/1088`、`不能断言 3750ms 精确验证`、`拾取 GetItem.ani 未分辨出独立拾取姿态`、`失败提示 toast 未触发`、`CE 现状（t108 核对，artifacts 未变）`、`CE-05 仍 partial/待证`、`partial 10/17`、`tests 153/153`；旧占位句（「当前仅 raw/profile/tools 进行中快照、README **未落盘**」「t104/t105 完成后由后续矩阵刷新补记结论」等）均为 false。

## 3. artifacts（未重算；06:09 核对）

| artifact | 时间 | 读数 |
|---|---|---|
| `acceptance-report.json` | 05:55:18，25,114 B | generatedAt `2027-01-01T21:55:18.881Z`；17/17 套件、371/371 用例、failed=0 |
| `combat-experience-status.json` | 05:49:43，48,409 B | partial 10/17、tests 153/153、stale=false |
| `behavior-drift-gate-status.json` | 05:55:13，15,567 B | passed 3/3（t106 后未变） |
| `unverified-semantics-gate-status.json` | 05:54:13，3,236 B | passed 3/3（未变） |
| `d1-status.json` / `room02-status.json` | 05:49:28 / 05:49:29 | passed；room02 7/7；均无 stale |
| `wiring-audit.json` | 06:09:56（render-matrix 既有行为重写，21,386 B 同大小） | wired 57/57、legacy 13/13、pending 9/9 |

- tracked dist 未动：`index-BlZU7o4C.js` 746,584 B 05:35:11、`index.html` 5,057 B、`pvfWorker-C4lLI55x.js` 88,188 B。
- 备注：t107 只改文档/测试/夹具、未重跑全量验收——battle 118/118 与 t102 6/6 为 t107/round-14 独立复跑；artifacts 中 tests 计数（battle 117、合计 371）待下一轮 run-acceptance 刷新（预计 372）。本表已如实注明。

## 4. 状态写法确认（t108 最终矩阵）

- t104：`t104（新 dist 浏览器实测）=completed（browser-qa）`；§5.4 段首为「t104（browser-qa，completed）新 dist 浏览器实测」。
- t105：`t105（round-13 复审）=failed（reviewer）（needs_revision）`；§5.4 段为「round-13 复审（t105，reviewer，failed / verdict=needs_revision…）」。
- t107：`t107（R13-F1..F4 文档/测试修复，产品源码与 dist 未改）=completed（web-engineer-1）`。
- round-14：`verdict=pass`（round-13 findings 全关闭；无正式任务 ID）；报告 14,633 B / 非空 81 行 / 06:08:42 / sha256 `0bb5ea41…`（实测）。
- t108：`t108（矩阵补记 t104/round-13/t107/round-14）`（标完成后重渲染显示 completed）；t109/t110/t111：`in_progress`（只记状态、不写结论）。

## 5. 最终渲染（t108 标 completed 后重渲染，2027-01-02 06:10:53 本地）

- 矩阵 `docs/test/acceptance-matrix.md`：**mtime 2027-01-01T22:10:53.391Z（本地 06:10:53）、226,782 B、451 行、生成时间 22:10:51.641Z、无 NaN**；t108 显示 `completed（test-engineer）`；t104=completed、t105=failed（reviewer）（needs_revision）、t107=completed、round-14 verdict=pass（无正式任务 ID）、t109–t111 in_progress 均核对为 true。
- artifacts 未变：acceptance-report 05:55:18、17/17、371/371、failed=0；CE 05:49:43 partial 10/17、tests 153/153、stale=false；wiring-audit 06:10:53 由 render-matrix 既有行为重写（21,386 B 同大小）；%TEMP%\t108-* 已清理；未改产品源码/测试/dist/audit 脚本。
