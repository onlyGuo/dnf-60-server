# 战斗体验复审 · 第 14 轮（round-13 findings 关闭确认：t107 文档 / 测试 / 真实 .ani 夹具更正，未改产品逻辑）

- 审查者：`reviewer`；时间 2027-01-02 06:05–06:09（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`。
- 任务来源：captain 的 round-14 快速确认请求（团队任务列表无正式 reviewer 任务 ID；`t107` 为 web-engineer-1 的修复任务，completed，attempt `f49461c4-4fb3-4c49-a8c5-833c04036638`）。被审对象：`t107` 对 round-13 findings（R13-F1/F2/F3/F4）的修复。
- 依据：`docs/review/battle-feel/round-13.md`（`0a5e6573231390bc`，31,165 B，05:57:01）；`docs/verify/t102-attack-speed.md`（`2a9e3ebae8ca2e7f…`，34,250 B，06:04:10）；`docs/verify/t100-town-movement.md`（`f5f73d12f52f3d57…`，14,470 B，06:04:17）；`web-client/tests/battle/t102-attack-speed.test.ts`（`5b5fcc93e4fdf353…`，28,332 B，06:02:19）；`web-client/tests/data-pvf/fixtures/{tongbae,chief_attack_0,foreman_attack1}.ani.bin`（05:47:30）与 `fixtures/README.md`（`556bfa5b820de620…`，10,331 B，05:59:54）。
- 写范围：**只写本文件** + `%TEMP%` 门禁输出（`t107-gate.json`、`t107-gate-strict.json`、`t107-behavior.json`、`t107-behavior-strict.json`、`t107-demo-*.json`）。未改产品源码 / 测试 / dist / scripts / 其它文档。
- **不采信自述**：以下为本轮读码、真实 PVF 字节比对、独立测试/门禁复跑的结果。

---

## 0. 结论

**verdict = `pass`。** round-13 的 R13-F1/F2/F3 已以实测证据关闭，R13-F4 以文档记录方式关闭（当前行为不受影响，属未来 `.ai` 多动作轮转前提）；**产品源码与 tracked dist 未变**（dist `index-BlZU7o4C.js` `096e5019448f325b` 746,584 B 05:35:11、`main.ts` `d3b22142`、`dungeonEngine.ts` `e855b273`、`pvfCatalog.ts` `9379bb82`、`monsterAi.ts` `384f17f2`、`battleTiming.ts` `64fc811d`、`physicsProfile.ts` `079f0051` 全部与本轮前一致）。新增一条 low 文档瑕疵（**R14-L1**：`fixtures/README.md` t107 新增段有 5 处控制字符损坏），不影响测试、产品与验收，建议 web-engineer-1 顺手修正，不阻断 pass。

---

## 1. 快照（06:05 冻结，06:07 复核未变）

| 文件 | sha256 前 16 | 大小 (B) | mtime | 说明 |
|---|---|---|---|---|
| `docs/verify/t102-attack-speed.md` | `2a9e3ebae8ca2e7f` | 34,250 | 06:04:10 | t107 更正；152 行（+§7、§6#9） |
| `docs/verify/t100-town-movement.md` | `f5f73d12f52f3d57` | 14,470 | 06:04:17 | t107 补口径（L35） |
| `web-client/tests/battle/t102-attack-speed.test.ts` | `5b5fcc93e4fdf353` | 28,332 | 06:02:19 | +`T102-REAL-ANI-R13`，dist 断言改读 `dist/index.html` |
| `tests/data-pvf/fixtures/tongbae.ani.bin` | `bf1618af7a6d733f` | 408 | 05:47:30 | 真实 PVF 字节（见 §1.2） |
| `tests/data-pvf/fixtures/chief_attack_0.ani.bin` | `2b39836ab7942e0f` | 103 | 05:47:30 | 同上 |
| `tests/data-pvf/fixtures/foreman_attack1.ani.bin` | `fbf8e47b2456cad7` | 428 | 05:47:30 | 同上 |
| `tests/data-pvf/fixtures/README.md` | `556bfa5b820de620` | 10,331 | 05:59:54 | 登记三夹具（R14-L1 控制字符） |
| `web-client/dist/assets/index-BlZU7o4C.js` | `096e5019448f325b` | 746,584 | **05:35:11** | **未变**（`dist/assets` 仍只有 `index-BlZU7o4C.js`/`index-CoKsg9pB.css`/`pvfWorker-C4lLI55x.js`） |
| `dist/index.html` / `index-CoKsg9pB.css` / `pvfWorker-C4lLI55x.js` | `36393646…` / `22f00de2…` / `03533fde…` | 5,057 / 5,040 / 88,188 | 05:35:11 | 未变 |
| `src/main.ts` / `dungeonEngine.ts` / `pvfCatalog.ts` / `monsterAi.ts` / `battleTiming.ts` / `physicsProfile.ts` | `d3b22142…` / `e855b273…` / `9379bb82…` / `384f17f2…` / `64fc811d…` / `079f0051…` | 251,023 / 305,103 / 134,300 / 58,368 / 32,975 / 72,118 | 04:54–05:14 | **未变** |

- **改动范围核对**：05:58 之后被修改、且不在 `artifacts/`、`reports/`、`node_modules`、`__pycache__` 中的文件只有上述 4 个（t102 报告、t100 报告、t102 测试、README）+ 3 个新 `.ani.bin`（05:47:30 落盘）——全部属 t107 声明的文档/测试/夹具范围，未动产品逻辑或 dist。
- **`.ani.bin` 与真实 PVF 逐字节一致**（与 round-13 我从 `game-files/ch12/Script.pvf` 原样导出的 `%TEMP%\t105-ani\{tongbae,chief_attack_0,foreman_attack1}.ani.bin` 比对 sha256 全文相同）：`tongbae` `bf1618af…` 408 B、`chief_attack_0` `2b39836a…` 103 B、`foreman_attack1` `fbf8e47b…` 428 B。

---

## 2. R13-F1（t102 报告事实错误）—— 已关闭

- **三处更正到位**（`docs/verify/t102-attack-speed.md`，152 行）：
  - L18（§1 表）：改为「TS `parseBinaryAni` 对 botticelli `tongbae.ani`（408 B、7 帧、1330ms）与 chiefmong `attack_0.ani`（103 B、2 帧、1200ms）均成功解析（无诊断），按真实帧时长 ÷scale：botticelli → 665/1330；chiefmong → 600/0.85≈706 / 1200/0.85≈1412；无 0x0F 帧框 → 命中时点按 t65/A-05 provisional 回退 total/2；**只有 TS 解析失败或 `.ani` 未缓存时才回退 220/520（divide：550/1300）**」。
  - L69（§3.2 表）：改为「**TS 解析成功**（真实 PVF 字节）…」逐怪给出 1330 / 1200 / foreman 520（帧 3 0x0F 240/320）与 ÷scale 结果（665/1330、706/1412、300/650），并写明「无 0x0F → 命中时点回退 total/2」「只有 TS 解析失败/未缓存才回退 220/520」。
  - L131（§6#2）：改为「**更正（R13-F1）**：…在 TS 中**解析成功**…`decideMonsterAction` 以 `timingSource='ani'` 的 1330/1200 ÷scale 计算…**只有 TS 解析失败或未缓存 `.ani` 才回退 220/520**；t95 python `ani_parser` 的 unknown prop tag 报错不代表 TS 失败（此为 t102 报告错误来源）」。
  - L140–152 新增 §7「复审更正记录（round-13 → t107）」：四种 finding 对应表 + t107 验证；§3.2 表头「攻击攻击时序」小疵已改为「攻击时序 `.act`（`.act [MOTION][BASE ANI]`）」（L69）。
  - 全文其余「解析失败」只出现在更正后句子的「只有 TS 解析失败/未缓存才回退 220/520」或 §7 引用旧错误表述的语境中（已由 rg 核对），不存在残留旧结论。
- **真实 `.ani` 回归测试 `T102-REAL-ANI-R13`（测试 L255–407）真实性核对**：不是自证循环——
  1. 直接读三份真实 `.ani.bin` 字节 → 真实 `parseBinaryAni`（断言 `diagnostics.length===0`、帧数 7/2/5、totalMs 1330/1200/520、`monsterAttackAniTiming` → `{1330}`/`{1200}`/`{520,240,320}`）；夹具已证实与真实 PVF 逐字节一致。
  2. 真实 `PvfCatalog.loadMonsterDef`（真实 `.mob/.act` 文本夹具 + 真实 `.ani` 字节；fake `res` 只提供文件 IO/ani 缓存），断言 `attackActionAnis[0]` 指向真实 `.ani`、**已由 `loadMonsterDef` 的 `readAnis` 预载入缓存**、`attackActionAttackIndex[0]` = 17/1。
  3. 真实 `PvfDungeonEngine.prototype.monsterAttackAniInput`（经缓存）→ `{totalDurationMs:1330/1200/520, source:'ani'}`（foreman 带 240/320）。
  4. 真实 `decideMonsterAction`：botticelli `timingSource='ani'`、base 665/1330、windup/total 665/1330、scale 1、policy divide，且告警含 `total/2`/`665`、不含 220 回退；chiefmong base 600/1200 → 706/1412；foreman 240/520 → 300/650；另断言「未缓存 → `monsterAttackAniInput` undefined → decide 回退 220/520（botticelli scale 1）」与 goblin 400 回退 550/1300。
  - 上述数值与 round-13 我的独立探针（`%TEMP%\t105-real-ani-probe.mjs`、`t105-probe2.mjs`）完全一致；独立复跑 `t102-attack-speed.test.ts` **6/6 pass**（`T102-REAL-ANI-R13` 实测通过），`tests/battle/*.test.ts` **118/118**。

## 3. R13-F2（t102 测试旧 dist 文件名断言失效）—— 已关闭

- `t102-attack-speed.test.ts` L240–252：删除硬编码的 `index-CceF_ZJN.js` 断言；改为读取 `dist/index.html` 中 `src="./assets/(index-[A-Za-z0-9_-]+\.js)"`，断言（a）匹配到入口、（b）该入口存在且 >0 字节、（c）`dist/assets` 下 `index-*.js` 恰为 `[index.html 引用的入口]`（`assert.deepEqual(entries, [m[1]])`）。旧文件名仅出现在注释（说明为何改）。
- 当前 `dist/index.html` 引用 `./assets/index-BlZU7o4C.js`、`dist/assets` 仅该入口 → 断言实际执行并通过；不再有「existsSync 旧文件 → 静默跳过」的失效路径（`if (fs.existsSync(indexPath))` 仅在 dist 完全不存在的场景跳过，当前 tracked dist 存在）。独立复跑 6/6 pass。

## 4. R13-F3（t100 报告未明写单位体系）—— 已关闭

- `docs/verify/t100-town-movement.md` L35 新增口径段（原文核对）：「t97 实测的 PC 城镇速度约 **220 px/s 是 640×480 屏幕可见像素**…本报告里的 **143 / 119 / 95 / 114 等是 `DEFAULT_PHYSICS_PROFILE.movement.walk` 的 EXE 内部常量/单位体系**…二者**不是同一单位体系，不能直接等同或换算**；**143 不是 PC 实测值**…另：…tracked dist（`index-CceF_ZJN.js`…）为 t100 当时未重建快照；captain 已于 05:35:11 统一重建为 `index-BlZU7o4C.js`…」。口径与 t97、round-13 一致，无夸大。

## 5. R13-F4（aniPaths 预载未含非 attack[0] 的 attackActionAnis）—— 已关闭（记录性质，不改产品逻辑）

- `docs/verify/t102-attack-speed.md` §6 新增第 9 条（L138）：明确 `pvfCatalog.ts:3176` 只预载 `[stay,move,attack,damage,damage2,down,overturn]`，未纳入非 `attack[0]` 的其他 `.act [BASE ANI]`；当前引擎每次只用 `attackActionAnis[0]`（三怪实测均缓存命中），**当前行为不受影响**；未来 `.ai` 多动作轮转时需把这些一并预载或在 `monsterAttackAniInput` 中对未缓存路径懒读。§7 表（L149）同步记录。
- `T102-REAL-ANI-R13` L352 断言三怪 `.ani` 已由 `loadMonsterDef` 预载入缓存，为当前「缓存命中」提供防回归锚点。
- **残余（非阻断，不改变本轮 pass）**：未在源码注释/设计文档/测试中另加「`attackActionAnis.length>1` 时缓存完备」的断言，也未改 `aniPaths` 或懒读逻辑；属 t107 明确不改产品逻辑的范围，作为未来 `.ai` 多动作轮转的前置项保留（与 t102 报告 §6#2/#3/#9 一致）。

## 6. 独立复跑（cwd=`web-client`；均为本人实跑）

- `npx tsc --noEmit` → **exit 0**。
- `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t102-attack-speed.test.ts` → **6/6 pass**（含 `T102-REAL-ANI-R13`）。
- `… --test tests/battle/*.test.ts` → **118/118 pass**；`node --experimental-transform-types --test tests/data-pvf/*.test.ts` → **161/161 pass**；`… --test tests/acceptance/*.test.ts` → **41/41 pass**。
- 主门禁 `scan-unverified-semantics.mjs --out %TEMP%\t107-gate.json` → **exit 0**；`--strict` → **exit 0**。
- 行为门禁 `scan-behavior-drift.mjs --out %TEMP%\t107-behavior.json` → **exit 0**，`summary {blockers:0,warnings:0,infos:0,models:4}`；四模型：moveSpeed total 1052 drift 0 ratioRange 1..1、**attackSpeed total 1052 drift 0 policiesSeen `[divide]` ratioRange 1..1**、hitReaction 2537 drift 0 ratioRange 1..1、hitstun 292 drift 0 ratioRange 1..1；`--strict` → **exit 0**。
- 反例 demo：`t48` → **exit 2**（1 blocker `R9-behavior-drift`）；`t80-attack-speed` → **exit 2**（2 blockers `R9-behavior-drift,R9-opt-in-required`）。与预期一致。
- 复跑后核对：dist `index-BlZU7o4C.js` `096e5019…` 746,584 05:35:11、t102 测试 `5b5fcc93…`、t102 报告 `2a9e3eba…`、t100 报告 `f5f73d12…` 均未变。captain 05:48 那轮的 `acceptance-report.json`（17/17、371/371）仍对应当前产品/ dist 字节（t107 未改产品与 dist，故该轮验收仍有效）。

---

## 7. 新增低风险观察（不阻断，建议修正）

| ID | 严重度 | 位置 | 问题 | 建议 |
|---|---|---|---|---|
| **R14-L1** | low（文档） | `web-client/tests/data-pvf/fixtures/README.md` L70、L72、L73、L74（t107 新增段落） | 5 处控制字符损坏：L70 `python \x07ni_parser`（应为 `ani_parser`）、L72 列表前缀 `\t` + `ongbae.ani.bin`（应为 `tongbae.ani.bin`，且 `\t` 代替了 `t`）、L72/L73 的 `\x07ttackSpeed`（应为 `attackSpeed`，各 1 处）、L74 `\x0coreman_attack1.ani.bin`（应为 `foreman_attack1.ani.bin`，`\x0c` 代替了 `f`）。疑似写文件时把 `\t`/`\a`/`\f` 当转义处理；整文件恰为 TAB×1、BEL×3、FF×1，均落在 t107 段。 | 重写这几行为普通文本（`tongbae.ani.bin`、`attackSpeed`、`foreman_attack1.ani.bin`、`ani_parser`）；仅文档，不影响测试（测试直接读 `.ani.bin` 字节）、产品与验收。 |

**说明**：R14-L1 是 t107 新增文档的排版损坏，与 round-13 四条 finding 的关闭判定无关；round-13 findings 全部关闭。README 中夹具名与字节如实（三份 `.ani.bin` 与真实 PVF 逐字节一致，已核）。

---

## 8. 复审边界

- 本轮只核对 t107 的四处文档/测试/夹具修改与 round-13 findings 的关闭，以及必要测试/门禁；未改产品源码/测试/dist/其它文档；未做浏览器实机复测（本轮无产品/ dist 改动，无需）。
- round-14 无正式 reviewer 任务 ID（t107 属 web-engineer-1），本报告按 captain 请求产出；verdict 已回报 captain。

## 9. 复现命令（cwd=`web-client`）

```powershell
npx tsc --noEmit
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t102-attack-speed.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts
node --experimental-transform-types --test tests/data-pvf/*.test.ts
node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts
node scripts/audit/scan-unverified-semantics.mjs --out "$env:TEMP\t107-gate.json" --quiet
node scripts/audit/scan-unverified-semantics.mjs --strict --out "$env:TEMP\t107-gate-strict.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --out "$env:TEMP\t107-behavior.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --strict --out "$env:TEMP\t107-behavior-strict.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --demo t48 --out "$env:TEMP\t107-demo-t48.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --demo t80-attack-speed --out "$env:TEMP\t107-demo-t80-attack-speed.json" --quiet
```

%TEMP% 产物：`t107-gate.json`、`t107-gate-strict.json`、`t107-behavior.json`、`t107-behavior-strict.json`、`t107-demo-{t48,t80-attack-speed}.json`。
