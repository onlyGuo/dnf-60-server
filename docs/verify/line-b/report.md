# t15 独立验证 B：线 B（数据/版本配置/技能/怪物模块）报告

> 任务：`t15`（验证 B，执行者 `verifier-b`）。被验证对象：`t13`（`web-engineer-2`，线 B）。
> 写范围：本报告与 `web-client/scripts/line-b/**`（本次仅新增文件，未改任何产品源码）。
> 契约要求的三条 verify 命令全部按原样在当前工作区执行并记录；另做了三项独立复核（真实 PVF 回放、`.ani` 回放、配置/回退复核）。

## 0. 结论摘要

| 项 | 结论 | 证据 |
|---|---|---|
| `npx tsc --noEmit` | **PASS**（exit 0） | §2 C1 |
| `npm run build` | **PASS**（exit 0，28 modules） | §2 C2；契约命令原地写 `dist` 已恢复，见 §2.1 |
| `npm run test:wasm`（golden） | **PASS**（4 文件 900 帧 0 diff） | §2 C3 |
| 新增 `tests/data-pvf` node:test | **PASS**（55/55，exit 0） | §2 C4 |
| PVF 字段解析核对（真实 A12） | **PASS（1 个真实缺陷 F1，1/1,351 .skl）** | §3.1、§4 |
| 版本配置 / 缺失回退核对 | **PASS**（独立复核 35/35） | §3.2 |
| 技能/怪物公式数据驱动与回退 | **PASS**（模块与解析层；引擎接线属 t20） | §3.3 |
| 无硬编码 A12 常量 / 无越界改动 | **PASS（2 条低严重度观察）** | §3.4、§3.5 |
| 失败项复现与根因线索 | **PASS**（F1、F3 均给出命令与根因） | §4 |

**总体判定：线 B 通过验收**，带 1 个真实但非阻断的缺陷 **F1**（`summonsandorex.skl` 37 列 `level info` 被旧上限拒收；旧实现 `pvfCatalog.ts:2899` 同样有 `<=32` 上限，线 B 将其迁入新解析器，影响 1 个技能）和 2 个低严重度观察。**引擎级接线不属于线 B**：`dungeonEngine.ts`/`main.ts` 对 `data-pvf` 引用为 0，按 `docs/impl/line-b-data-ai.md` §8/§10 由 t20 完成；本报告的「数据驱动」结论针对模块、`pvfCatalog`/`pvfWorker` 接入与测试，不代表 Web 战斗运行时就已数据驱动。

## 1. 环境与快照

| 项 | 值 |
|---|---|
| 时间 | 2027-01-01 03:00–03:36（Asia/Shanghai） |
| 工作区 | `F:\Project\IdeaProject\dnf-60-server`（未提交工作区；HEAD `c25029db41a1289398e826f2bc0520da66a00f74`） |
| Node / npm | v24.14.0 / 11.9.0；Vite 6.4.6 |
| 被验证模块 | `web-client/src/data-pvf/**` 15 个文件（aniParser 57、atkParser 364、cacheKeys 116、chrParser 349、combat 406、index 16、mobParser 374、monsterAi 478、profileResolver 301、profiles 846、profileValidator 310、schema 1268、scriptParser 212、sklParser 251、types 300 行） |
| 快照 | 15 个文件 sha256 前 16 位见 `./evidence/data-pvf-sha256-snapshot.txt`；03:36 复算 diff=0（验证期间线 B 模块未被改动） |
| 真实数据 | `game-files/ch12/Script.pvf` 158,170,460 B；随附产出 `analysis/pvf/scripts|params|ani.json`（t5）、`docs/design/examples|schemas`（t6/t33） |

**并发环境提示（如实记录）**：工作区是多条改造线并行修改的共享状态。验证期间观察到的线 A / 协议线 / 内核线改动（`dungeonEngine.ts` 引入 `./data/physicsProfile`、`main.ts`、`a12Client.ts`、`core/sim/*`、`core/cmd/*`、`public|dist/wasm/core.wasm`、`tests/golden/04_hit_hitstop_juggle.jsonl` 等）与本报告结论无关，§3.6 已逐项排除归属。03:28 的临时 outDir 重建（30 modules）与 03:01 的首次构建（28 modules）之间，src 的差异来自这些并行改动，而非线 B。

## 2. 契约命令执行记录

| 编号 | 命令（cwd=`web-client`） | 退出码 | 耗时 | 输出摘要 |
|---|---|---|---|---|
| C1 | `npx tsc --noEmit` | **0** | 3.26s / 3.4s（两次） | 无编译输出；仅 npm warn `Unknown user config "electron_mirror"` |
| C2 | `npm run build` | **0** | 1.87s（vite built in 960ms） | `vite v6.4.6`，`✓ 28 modules transformed`；`dist/index.html 5.06 kB`、`pvfWorker-CEZj4cPo.js 58.08 kB`、`index-CoKsg9pB.css 5.04 kB`、`index-BHbocjL0.js 458.91 kB` |
| C2b | `npm run build -- --outDir <TEMP>/line-b-verify-build-out --emptyOutDir` | **0** | 2.62s（1.66s） | 03:28 并行改动后的复跑：`✓ 30 modules transformed`；`index-YfAIqm-n.js 475.54 kB`、`pvfWorker-CEZj4cPo.js 58.08 kB` |
| C3 | `npm run test:wasm` | **0** | 0.68s / 0.66s | goldens 见下 |
| C4 | `node --test tests/data-pvf/cacheKeys.test.ts tests/data-pvf/combatMonster.test.ts tests/data-pvf/scriptParsers.test.ts tests/data-pvf/versionProfile.test.ts` | **0** | 0.46s / 0.52s | `tests 55 / pass 55 / fail 0 / cancelled 0 / skipped 0 / todo 0`（duration_ms 375 / 425） |

**C3 wasm golden 输出（两次一致）**：

```
PASS WASM 01_move_dash_turn.jsonl (240 frames, 0 diff)
PASS WASM 02_jump_air.jsonl (180 frames, 0 diff)
PASS WASM 03_combo_buffer_cancel.jsonl (180 frames, 0 diff)
PASS WASM 04_hit_hitstop_juggle.jsonl (300 frames, 0 diff)
ALL WASM GOLDEN PASSED: 4 files, 900 frames, 100% bit-exact vs native
```

**C4 新增测试组成**（t13 交付）：`versionProfile.test.ts` 11、`scriptParsers.test.ts` 22、`combatMonster.test.ts` 18、`cacheKeys.test.ts` 4 = 55，全部 `✔`。其中 9 个真实 A12 夹具（`fixtures/`）的测试在 §3.1 另行核对。

### 2.1 契约命令的副作用与恢复（必须知道）

- 契约要求原样执行 `cd web-client; npm run build`，而该命令默认 `outDir=dist`，因此**原地改写了 tracked `web-client/dist`**：旧 `assets/index-B-xcyYiT.js`、`assets/pvfWorker-C3QyqKSe.js` 被删除，`index.html` 改写（入口 hash 变化），新增 `index-BHbocjL0.js`、`pvfWorker-CEZj4cPo.js`；`index-CoKsg9pB.css` 仅行尾差异（改动前三者：228 行、1 行、220 行；新增 110/146 行）。
- 执行前已完整备份 `dist`，执行后用备份逐字节恢复，恢复后 `git status --porcelain -- web-client/dist` 为空。C2b 的临时 outDir 复跑不触碰 `dist`。
- **模型侧已知**：`docs/test/baseline.md` §9 与 t13 文档 §9 均记录「Windows 下 `npm run build` 会改写 tracked dist 行尾/产物，故 t13 用临时 outDir」。本报告如实记录契约命令原样执行造成的改写与恢复。
- 后续并发改动（非本次验证造成，亦非线 B）：03:27–03:28 观察到 `web-client/dist/wasm/core.wasm` 与 `public/wasm/core.wasm` 被内核线重建（两者一致），`web-client/dist/assets/` 又被重建为 `index-YfAIqm-n.js`（未跟踪）/`index-B-xcyYiT.js` 等，`tests/golden/04_hit_hitstop_juggle.jsonl` 被改（+257/−257）。**03:39:48 并行整合线再次重建 dist**：入口变为 `assets/index-BofeWPuO.js`（477,179 B）/ `index-CoKsg9pB.css` / `pvfWorker-CEZj4cPo.js`，`dist/wasm/core.wasm` 为 03:28:26 的 5,123,714 B；截至 03:41 `git status -- web-client/dist` 为 4 个 tracked 改动（`index.html`、css、删除旧 `index-B-xcyYiT.js`/`pvfWorker-C3QyqKSe.js`、`wasm/core.wasm`）+ 2 个未跟踪产物；同时 `src/{dungeonEngine,main,input,types}.ts` 03:36 再被并行线改动，`data-pvf/**` 哈希仍与快照 diff=0。**线 B 未改 dist；t13 声明未改 golden；归属见 §3.6，dist 现状以 t20 最终重建为准。**

## 3. 独立复核（不依赖 t13 的测试文件）

所有新脚本位于 `web-client/scripts/line-b/`；证据 JSON 位于 `./evidence/`。命令均在 `web-client` 下执行。

### 3.1 真实 PVF 原文回放与 t5 导出的逐字段对拍

- `python scripts/line-b/dump-a12-scripts.py --out <a12-scripts-text.json>`：用只读 `PvfReader` 直接读 `Script.pvf` 的 4 类 CP949 文本脚本原文 → atk 3,570 / mob 1,135 / skl 1,351 / chr 9 = **6,065 文件**（`lossy`: mob 2 个文件含替换字符，不影响解析）。
- `node scripts/line-b/replay-a12-scripts.mjs --texts ... --json ...`：对 6,065 文件逐个跑 TS 解析器，并与 `analysis/pvf/params/*.json`（t5 导出）对拍 18+13+10+4 组字段。
- **结果（`./evidence/replay-a12-scripts.json` / `.brief.txt`）**：
  - 解析：**6,065 / 6,065 成功，`threw=0`**。
  - 对拍字段值：**54,774** 项；差异 68 项，按根因分类：
    - `duplicate-tag` **60**（atk 47 + mob 13）：同一标签在文件中出现多次，t5 导出取**首个**（`kv[key][0]`），解析器循环赋值取**末个**。例：`groundkick.atk` L6 `[attack direction] [hit lift up]` + L9 `[hit down]`；`heart.mob` L36/L40 两条 `[move speed]`。**Web 无法据此宣称谁对；属口径差，不是缺陷**（建议线 B 文档注明「重复标签取末值」）。
    - `duplicate-block` **3**：`glueyfruitex.skl`、`legsuplexex.skl`、`divinecrush.skl` 出现两个顶层 `[static data]` 块；t5 取后者覆盖（`divinecrush` → `[40,8]`），解析器 `readStaticData` 取首个（`[20,10]`）。口径差。
    - `exporter-shape` **3**：t5 对 `static data` 每行只取首数字（`[200]` vs 解析器 `[200,1000]`；`tombstonerainex` `[-150,150,0]` vs `[-150,50,150,50,0,-50]`；`chainsawex` 12 vs 14 项）。口径差，非缺陷。
    - `parser-gap` **2**（同一文件，**真实缺陷 F1**，见 §4）：`skill/mage/summonsandorex.skl` 的 `levelInfoCols`（导出 37 → 解析 0）与 `levelInfoRows`（导出 3×37 → 解析 `[]`）。
  - **9/9 夹具与真实 PVF 原文解析字段一致**（`fixtures`：去掉首行注释后，夹具解析结果与 PVF 原文解析结果 deep-equal，忽略 `path`/`diagnostics`）；夹具文件行数少于原文是因为去掉了注释行/空白（例 goblin 74 vs 87 非空行），**字段级保真成立**。
  - 字面标签核对（atk 3,570 文件）：`[hit stop]` 标签 **0**（`hitStop` 全为 `undefined`，`atk.hitStopAbsent` 3,570 条 info 诊断）；`[force hit stun time]` 1 文件 → 1 解析；`[bounce]` 125 标签 / 125 文件 / 125 解析；`[knuck back]` 516 行标签分布在 515 个文件（`character/priest/attackinfo/machinegunjabex.atk` 顶层 L11 与 `[pvp]` L19 各 1 行），**515 个文件全部解析出 `knuckBack`（缺失 0）**；t5 `params/atk.json` 导出 `knuckBack` 515 个文件，**文件级一致**。`[pvp]` 内的 `[knuck back]` 不覆盖主值（`machinegunjabex` 主值取自顶层 L11 的 `-1`）。

### 3.2 版本配置与回退（`verify-config-fallbacks.mjs`，独立脚本，35 项断言全过）

`./evidence/verify-config-fallbacks.json`：**35/35 pass，0 fail**，另 1 条低严重度观察（§4 F2）。要点：

- `A12_BASELINE_PROFILE` 与 `docs/design/examples/a12-baseline.profile.json` 逐字段相等；`A5_DRAFT_PROFILE` 同理；`VERSION_PROFILE_SCHEMA` 与 `docs/design/schemas/version-profile.schema.json` 逐字段相等。
- 校验器：A12/A5 正样本 `ok=true`；7 个变异（`walk.x=0`、`baseline.engine=null`、`verified.value=null`、`unverified.value=0.28`、删 `detect.pvf.sha256` 的 provenance、把 `engine.movement.walk` 加入 inheritable 与 mustRevalidate 冲突、`unverified.fallback=true`）**全部拦截**（`ok=false`，报错文本见证据 JSON）。
- `resolution-cases.json` **8/8** 符合（exact/drifted/compatible/unknown → mode，含 A5 pvf-only、unknown→rejected 不得 pvf-only）。
- 指纹解析：A12 精确指纹 → `exact/ch12/engineConstantsAllowed=true`；未知指纹 → `rejected/profile=null`；A5 exe 指纹 → `compatible/pvf-only/allow=false`（`engine=null, combat=null, monster=null`，不继承 A12 引擎常量）。
- 回退表：`fallback-policy.json.provisionalFallbacks.entries` **17/17 path 在 `PROVISIONAL_FALLBACKS` 中**；数值型全部一致；`combat.variance.damageRoll = 0.92..1.08`；`monster.moveSpeed.toPxPerSec` 回退表为 **1.0**（px/s 直接消费），而 registry `webValue` 记的是旧 `/260` 钳制——这是 t11 §4.2 的刻意替换，`docs/impl/line-b-data-ai.md` §5.1 已说明，登记为有记录的偏离。
- **A12 系数状态**：`combat.status` 计数 `{unverified:9, verified:6}`；`monster.status` 计数 `{unverified:17, verified:1}`；**无 provisional**；全部 `unverified` 的 `value=null`（min/max 未设）；7 个 `verified` 全部带实证来源（`variance.horizontal 0.9/1.1`、`vertical 0.8/1.2`、`scales.attributeRead 10`、`statusRate 0.01`、`percent 100`、`skillFlat 0.9`、`attackSpeed.permilleBase 1000`）。即：web 现状的 0.28/1.5/1.08/700/25000 等**没有**被写成 A12 verified。

### 3.3 技能/怪物公式数据驱动与回退（同一脚本）

| 断言 | 结果 |
|---|---|
| `resolveCoef`：profile `verified` 0.5 → 直用、无告警、无 `fallbackUsed` | PASS |
| `resolveCoef`：profile `unverified(null)` → 回退 0.28 + 告警（含「非 PC 实证」） | PASS |
| `computeDamage`：A12 profile + rng 0.5 → `provisional=true`，`fallbackUsed` 含 `combat.crit.rate`/`variance.damageRoll` 等 | PASS |
| 数据改变行为：把 `combat.crit.rate` 改成 `verified 0.75` → `crit=true`、`critRateUsed=0.75`、不再计入 fallback | PASS |
| A5 `combat=null` → 仍走显式回退表，不继承 A12 | PASS |
| 怪物移速来自 `.mob`：goblin 300/300 → `300 px/s`；botticelli 900 → `900 px/s`；不再是旧 `/260` 钳制 | PASS |
| 缺 `.mob` 移速 → 回退 `speedSource=fallback`、300、产生告警 | PASS |
| 攻击距离回退链：ani 攻击框 147 → `ani.attackBoxes`；`.atk hit info` 100 → `atk.hitInfo.unconfirmed`（告警「含义未确认」）；缺省 → 72/`fallback`（告警） | PASS |
| `decideMonsterAction` 行为随数据：goblin(300 px/s, 100ms) `dx=30`；mob 改 600 → `dx=60` | PASS |
| `role`：3=Boss（`hp=4655`）、4=normal（`hp=1225`），role>=4 不再当 Boss | PASS |
| 怪物 HP / 伤害公式 → `provisional=true` 且带「web 现状回退」告警 | PASS |
| `resolveMonsterHitstunMs`：hitRecovery 500 → 410（`520-500*0.22`，回退公式） | PASS |
| 技能 CD 来自真实 `.skl`：moonlightslash `[dungeon] cool time 4000 4000` → 4000；`[pvp] 5000` → 5000 | PASS |
| 技能 MP 来自真实 `.skl`：`consume mp 17 130` → Lv1 17 / Lv50 130 | PASS |
| 缺 CD/MP 数据 → 回退 2400 / 19 且 `provisional=true` | PASS |
| `.chr` 初始值来自数据：gunner move 820 / jumpPower 490；atfighter move 880 / weight 50000；`[weapon skill info]` 6 行 | PASS |

**范围说明**：`dungeonEngine.ts` 等主引擎文件**未引用 `data-pvf`**（见 §3.5），因此上述「技能/怪物数据驱动」目前只在模块与 `pvfCatalog`/`pvfWorker` 解析层生效；t20 接线后应再跑一次同样的断言与单测，并做端到端技能/怪物验证。

### 3.4 硬编码扫描（`web-client/src/data-pvf`，28 个字面量）

`./evidence/verify-config-fallbacks.json` 的 `hardcodeScan`。命中全部集中在：`combat.ts` 的 `PROVISIONAL_FALLBACKS` 集中回退表（每个条目带 `source`/`note`）、`profiles.ts`/`schema.ts`（与 `docs/design` 契约/示例逐字段一致的数据常量）、以及 `monsterAi.ts` 少量内联回退。**未发现**把 A12 实证常量写死为 `verified` 的地方；0.28/1.5/1.08/1.65/0.13/700/25000/1500/2400 等全部只出现在回退表或契约数据中。

低严重度观察：`monsterAi.ts` 仍有未入表的字面量——`:143/145` `speedRaw = 300`（有告警，但未登记键）、`:305` `s.hitstunMs || 320`、`:367` `absDx > reachPx*0.85 || absDy > 20`、`:370` `absDx > 12`、`:374` `absDy > 6`、`:419` `hitRecovery ?? 500`、`:451/495` `Math.min(4, …)`（这些是 web 现状回退的阈值/缺省，未逐项告警）。`pvfCatalog.ts` 旧字段仍保留旧 clamp（如 `Math.max(20, width)`、`Math.max(80, moveSpeed)`），但原始值另存于 `PvfMonsterDef.parsed` 与新增字段，属于兼容旧调用方的语义保留，不是把未实证数值当成 A12 事实。

### 3.5 `.ani` 全量回放（线 B 对 `pvfFormat.ts` 的 4 处修正）

- `python scripts/line-b/dump-a12-anis.py --out <a12-anis.bin>`：从 `Script.pvf` 导出全部 `.ani` 原始字节（117,679 文件，26,158,494 数据字节，34,635,851 B 流）。
- `node scripts/line-b/replay-ani.mjs --bin ... --t5 analysis/pvf/ani.json --json ...`（`./evidence/replay-ani.json` / `.brief.txt`）：
  - **解析 117,679 / 117,679，`threw=0`，带诊断文件 0，诊断总数 0**（无未知全局/帧标签，全部新表覆盖真实数据）。
  - 与 t5 `ani.json` 对拍：t5 共 117,679（binary 117,633 / text 22 / empty 24）；binary 117,633 中 `binaryMissingInT5=0`；对拍的 `frames / totalMs / images / loop / shadow / attackBoxes / damageBoxes / frameFields` 全部 **0 差异**。
  - 唯一残余：`frameFieldClass.delayMs-web-clamp-preexisting = 2,697` 帧——`pvfFormat.ts:303` 的 `Math.max(16, delay)` 是 HEAD **既有** web 钳制（`git show HEAD:web-client/src/pvfFormat.ts` 第 266 行已有），t5 保留原始值 `15`。**非线 B 引入**，仅记录。
  - 校验器口径：`ani.json` 的 box 是数组 `[x,y,z,w,h,d]`、TS `AniBox3D` 是对象 `{x,y,z,w,h,d}`；回放脚本统一成同一字符串比较（第一次 19,439 处「boxes」差异纯属表示差异，修正后 0）。
  - 该回放只比 t5 导出字段（不含 `extras`/`graphicEffectParams` 等），`extras` 的 `0x01/0x18/0x1A` 只在标签统计层面由 t5 自证；解析无诊断 + 7 类帧字段全等可证 `.ani` 4 处修正未破坏真实数据。

### 3.6 越界修改核对（`git diff/status` + 内容特征）

- **t13 声明的写范围**（`docs/impl/line-b-data-ai.md` §1）：新增 `web-client/src/data-pvf/**`、`web-client/tests/data-pvf/**`、`docs/impl/line-b-data-ai.md`；修改 `web-client/src/pvfCatalog.ts`、`src/pvfFormat.ts`、`src/pvfWorker.ts`、`web-client/tsconfig.json`（`allowImportingTsExtensions` 1 行）。这些均在。
- **t13 声明未改的文件**（`main.ts`、`dungeonEngine.ts`、`input.ts`、`types.ts`、`core/**`、`public/wasm/**`、`src/data/**`、`a12Client.ts`、`tests/golden/**`、`src/main/java/**`）：`git status` 中确有这些文件被改，但内容核对全部**不含线 B 关键词**：
  - `git diff -- web-client/src/pvfCatalog.ts web-client/src/pvfFormat.ts web-client/src/pvfWorker.ts` 中 `physicsProfile|protocol|profile.go|computeMoveVelocity|iNet|PacketCodec` **0 命中**（三文件 diff 仅 `.ani`/`.skl`/`.mob`/`.atk`/`.chr` 解析、dataDiagnostics、profile 隔离缓存）。
  - `git diff -- web-client/src/dungeonEngine.ts main.ts a12Client.ts input.ts types.ts` 中 `data-pvf|parseMobScript|computeDamage|decideMonsterAction` **0 命中**；`dungeonEngine.ts` 实际引入的是 `./data/physicsProfile`（`DEFAULT_PHYSICS_PROFILE`）、`main.ts` 同（线 A）。
  - `data-pvf/**` 不导入 `physicsProfile`/`protocol`/`../data/*`（独立 grep 0）；仅被 `pvfCatalog.ts`（5 处）与 `pvfWorker.ts`（5 处）引用；**`dungeonEngine.ts`、`main.ts`、`a12Client.ts`、`input.ts`、`types.ts` 引用 `data-pvf` 0 处** → 模块未接线到主引擎（t20 待办，t13 文档 §8/§10 已声明），不是越界。
  - 并发内含：`web-client/core/cmd/golden/main.go`、`core/cmd/wasm/main.go`、`core/sim/*`、`core/{diff_runner,golden}.exe`、`public|dist/wasm/core.wasm`、`tests/golden/04_hit_hitstop_juggle.jsonl`（+257/−257）、`tests/baseline/`、`tests/physics/`、`tests-protocol*/`、`src/data/physicsProfile`、`src/protocol*/`、`client-patch-ch12/manifest.json` 等是线 A/协议线/内核线/基线线产物，非 t13。
- 本次验证者自身写入（仅允许范围）：`docs/verify/line-b/**`（本报告 + 7 个证据文件）、`web-client/scripts/line-b/**`（5 个脚本）。清理了 `_tmp_dist_diff.cjs` 与两个可重建的大中间产物（`a12-scripts-text.json` 13.7MB、`a12-anis.bin` 34.6MB；均可按 §5 命令重生成）；运行 Python `dump` 意外刷新的 tracked `web-client/tools/__pycache__/pvf_reader.cpython-314.pyc` 已 `git restore --source=HEAD` 恢复；构建改写的 `dist` 已从备份恢复。

### 3.7 t9 基线测试（附加回归观察）

`node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs` → **13 项 12 通过 1 失败**（exit 1）：

```
✖ dist 与当前 src 重建产物等价（行尾归一后逐文件一致）
  AssertionError: 重建产物文件清单与 tracked dist 不一致
  + 'assets/index-B_NZmNoH.js' / + 'assets/pvfWorker-CEZj4cPo.js'
  - 'assets/index-B-xcyYiT.js' / - 'assets/pvfWorker-C3QyqKSe.js'
```

根因：tracked `dist` 未随 t13 的 `src/data-pvf` + `pvfCatalog/pvfFormat/pvfWorker` 改动重建（t13 文档 §9/§10 声明用临时 outDir、dist 重建归 t20）；03:21 时 dist 仍是旧产物（引用 index-B-xcyYiT.js），之后 03:27、03:39:48 又被并行线重建（现入口 index-BofeWPuO.js）。**非线 B 验收项**，但为 t20 的待办；复现命令同上（在当前工作区复跑前请先确认 dist 与 src 处于同一快照）。golden 夹具 / wasm golden / dist 资源一致性共 12 项通过（`tests/baseline/` 中 4 个 golden 指标断言均过：`dash vx=286`、`peak_z=58.083`、`hitstop 15`、`硬直 27` 等）。

## 4. 发现的缺陷与观察（含复现与根因线索）

### F1（真实缺陷，中）：37 列 `level info` 被 32 列上限拒收 → 整张等级表丢失

- **文件**：`web-client/src/data-pvf/sklParser.ts:114` `if (!Number.isInteger(cols) || cols < 1 || cols > 32) return { cols: 0, rows: [] }`。
- **命中**：`skill/mage/summonsandorex.skl`（A12 原文）`[level info]` 首行 `37`，随后 3 行 × 37 列数值；`[pvp]` 内亦为 37 列（2 条 `skl.badLevelInfo`）。全量 1,351 个 `.skl` 中**唯一** >32 列的文件；其余 3 条 `skl.badLevelInfo` 是合法诊断（`smartthrow` 空 `[level info]`、`equipbroom` 首值 0）。
- **现象**：t5 导出 `mode.dungeon.levelInfoCols=37 / rows=3 行`；TS 解析 `cols=0 / rows=[]`（回放证据 `./evidence/replay-a12-scripts.json` 的 `kinds.skl.genuineDiffs`）。
- **影响**：该技能 PvE/PvP 等级数值表为空；若 t20 接入，召唤兽等级数据走 `resolveSkillMultiplierFromLevelInfo` 回退（1/0）。仅 1/1,351 `.skl`（0.074%），非阻断。
- **根因线索**：上限 32 继承自 HEAD 旧 `pvfCatalog.ts:2899`（`nums[0] > 0 && nums[0] <= 32`），t13 把它原样迁入 `sklParser.readLevelInfo`；t5 证据（`analysis/pvf/scripts/skl.json`）已显示 37 列真实存在。t13 文档 §4.4 写明「首行整数=列数 1..32」，但这是 web 旧上限而非 A12 事实。
- **复现命令**（`web-client` 下，需先生成文本 dump 或直接用解析器）：

  ```powershell
  python scripts/line-b/dump-a12-scripts.py --out "$env:TEMP\a12.json"
  node scripts/line-b/replay-a12-scripts.mjs --texts "$env:TEMP\a12.json" --json "$env:TEMP\replay.json"
  # 期望看到 kinds.skl.genuineDiffs 含 summonsandorex 的 2 条 parser-gap；t5 exports 对照:
  node -e "const j=require('../analysis/pvf/params/skl.json');console.log(j.files['skill/mage/summonsandorex.skl'].levelInfo[0][0])"  # -> 37
  ```

- **建议**：把上限放宽到 `1..64`（或按「首值 ≤ 数据字节数/4」校验，不设固定 32）；补一条 37 列真实样本测试；同步更新 `docs/impl/line-b-data-ai.md` §4.4。修复后 `replay-a12-scripts.mjs` 应输出 `genuineDiffs` 为空、`parserGapDiffs=0`。

### F2（低，观察）：3 个 `fallbackUsed` 键未在 `PROVISIONAL_FALLBACKS` 集中登记；少量内联阈值未走表

- `combat.ts:292` `ext:combat.skillMultiplier`、`monsterAi.ts:82` `atk.hitInfo.unconfirmed`、`monsterAi.ts:146` `ext:monster.moveSpeed.missingDefault` 被写入 `fallbackUsed`，但 `PROVISIONAL_FALLBACKS` 中没有对应条目（仅 17 条 fallback-policy path 覆盖 + ext 项，未含这 3 个）。不影响告警，但 `fallbackUsed` 的键不可穷举反查。
- `monsterAi.ts:305/367/370/374/419/451/495` 还有内联阈值（`320`、`reachPx*0.85`、`absDy>20`、`absDx>12`、`absDy>6`、`?? 500`、`Math.min(4,…)`）——文档说明为 web 现状回退，但未逐项登记/告警（见 §3.4）。
- 复现：`node scripts/line-b/verify-config-fallbacks.mjs --json <out>` 输出的 `unregisteredFallbackKeys` 与 `hardcodeScan.locations.monsterAi.ts`。
- 修复建议：把 3 个键补进 `PROVISIONAL_FALLBACKS`（或从 `fallbackUsed` 改为 `warnings`-only 标记）；把 `monsterAi.ts` 的阈值集中成常量并在 `PROVISIONAL_FALLBACKS` 带来源。

### F3（已知，非线 B）：t9 基线 dist-consistency 失败

见 §3.7：tracked dist 未随 src 重建。t13 文档 §10「dist 重建归 t20」。复现：`cd web-client; node --test tests/baseline/dist-consistency.test.mjs`。修复建议：t20 整合后重建 `web-client/dist` 并过 t9 门。

### F4（边界观察，非缺陷）：

- **主引擎未接线**：`dungeonEngine.ts`/`main.ts` 对 `data-pvf` 引用 0（§3.6），线 B 模块当前不被运行时战斗循环消费；「Web 行为与 PC 一致」的最终验收以及 t13 文档 §8 的接线点（`computeDamage`、`resolveCooldown`、`decideMonsterAction`、`computeMonsterMaxHp`、`role===3`）均属 t20/t24。t20 完成后须重跑本报告 §3.2–§3.3 的断言。
- **`.mob` 未消费字段**：全量 1,135 个 `.mob` 均有 `unknownFields`（`mob.unknownFields` info 1,135 条）——如 `stuckbonus on damage` 875、`ability table` 675、`waiting action` 587、各 resistance 等。t3 要求的 AI/数值字段已解析；未消费字段按设计汇总而非静默丢弃。`[targeting nearest]`、`[HP MAX]` 已单独解析（`hpMaxMultiplier`），但 `mob` 仅在这些字段上解析；`computeMonsterMaxHp` 的 `mob` 参数也未消费 `hpMaxMultiplier`（怪物 HP 目前完全走 provisional 回退公式），建议 t20 接线时确认是否使用。
- **测试类型检查**：`tsconfig.json` 的 `include` 为 `["src"]`，`tests/data-pvf/*.test.ts` 不在 `tsc --noEmit` 覆盖内（由 Node 24 type-stripping 直接运行）；测试文件 `scripts/baseline.mjs` 也不收集（t13 文档 §10 已声明）。建议 t17/t20 把新测试接入 `scripts/baseline.mjs` 并纳入类型检查。

### F5（机制观察）：`npm run build` 原地改写 tracked dist

见 §2.1。契约 verify 命令即为此；t9/t13 的约定是用临时 outDir。若希望契约命令本身不产生工作区副作用，需要 t20 调整 `vite.config` 或在 CI 后重建 dist；本次已备份恢复。

## 5. 复现清单（均在 `web-client` 下）

```powershell
npx tsc --noEmit
npm run build                                   # 会原地改写 dist，见 §2.1
npm run test:wasm
node --test tests/data-pvf/cacheKeys.test.ts tests/data-pvf/combatMonster.test.ts tests/data-pvf/scriptParsers.test.ts tests/data-pvf/versionProfile.test.ts

# 独立复核（本次新增，仅读产品源码）
python scripts/line-b/dump-a12-scripts.py --out "$env:TEMP\a12-scripts-text.json"
node scripts/line-b/replay-a12-scripts.mjs --texts "$env:TEMP\a12-scripts-text.json" --json ../docs/verify/line-b/evidence/replay-a12-scripts.json
node scripts/line-b/verify-config-fallbacks.mjs --json ../docs/verify/line-b/evidence/verify-config-fallbacks.json
python scripts/line-b/dump-a12-anis.py --out "$env:TEMP\a12-anis.bin"
node scripts/line-b/replay-ani.mjs --bin "$env:TEMP\a12-anis.bin" --t5 ../analysis/pvf/ani.json --json ../docs/verify/line-b/evidence/replay-ani.json

# t9 基线（附加观察）
node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs
```

注：`dump-a12-scripts.py` / `dump-a12-anis.py` 只读 `game-files/ch12/Script.pvf`；运行后会刷新 tracked `web-client/tools/__pycache__/pvf_reader.cpython-314.pyc`，本次已用 `git restore --source=HEAD -- web-client/tools/__pycache__/pvf_reader.cpython-314.pyc` 复原，复跑时请同样处理。

## 6. 我的写入范围 / 证据文件

- `docs/verify/line-b/report.md`（本文）
- `docs/verify/line-b/evidence/commands-summary.json`（命令/退出码/摘要的机器可读记录）
- `docs/verify/line-b/evidence/replay-a12-scripts.json|.brief.txt`（6,065 脚本回放与 54,774 字段对拍结果、差异分类）
- `docs/verify/line-b/evidence/verify-config-fallbacks.json`（35 项独立断言 + 硬编码扫描 + 未登记键）
- `docs/verify/line-b/evidence/replay-ani.json|.brief.txt`（117,679 `.ani` 全量回放）
- `docs/verify/line-b/evidence/data-pvf-sha256-snapshot.txt`（被验证 15 个模块文件 sha256 前 16 位）
- `web-client/scripts/line-b/{dump-a12-scripts.py, replay-a12-scripts.mjs, dump-a12-anis.py, replay-ani.mjs, verify-config-fallbacks.mjs}`

已清理：`web-client/scripts/line-b/_tmp_dist_diff.cjs`、`docs/verify/line-b/evidence/a12-scripts-text.json`（13.7MB）、`docs/verify/line-b/evidence/a12-anis.bin`（34.6MB，均可由 §5 命令重生成）。

**声明**：本报告未修改 `web-client/src/**`、`web-client/core/**`、`web-client/tests/**`、`src/main/java/**`；所有写操作仅限 `docs/verify/line-b/**` 与 `web-client/scripts/line-b/**`（另：契约构建命令产生的 dist 已恢复；Python dump 的 pycache 已恢复；构建备份保留在 `%TEMP%\line-b-verify-dist-backup-20270101-030051`）。

---

**补充（t45，2027-01-01 05:15 起）**：`t37`（RB-01）收紧了 `resolveVersionProfile` 的安全门，t45 仅同步本报告的独立复核脚本 `web-client/scripts/line-b/verify-config-fallbacks.mjs`：给两处 A5 用例输入补上合法 `structure`（`headerOk/listsOk/ruleFilesOk` 全 true）、新增 4 条「缺/失败 structure → rejected」负向回归，**原 35 项断言与数值未改、原 verdict 不变**；同步后 **39/39 pass**。详见 [report-rb01-sync.md](./report-rb01-sync.md) 与 `evidence/verify-config-fallbacks-rb01.json`（原证据 `verify-config-fallbacks.json` 作为 t15 快照保留）。
