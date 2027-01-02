# 战斗体验复审 · 第 11 轮（t101：`.act` 动作型怪动画解析与回填，t94/R1）

- 审查者：`reviewer`（web-engineer-2 直接请求的独立复审；团队任务列表无正式 t101-review 任务，按前例只读核对 + 写报告，不改产品/测试/dist/其它文档）；时间 2027-01-02 04:44–04:56（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`。
- 被审任务：`t101`（web-engineer-2，completed，attempt `b71a687c-dc85-4350-b1d4-22ff2c1efe85`）。
- 依据：`docs/reverse/monster-facing-motion.md` §3.1/§3.2/§3.4/§5 R1；`docs/verify/line-b/t94-facing-evidence.md`；`docs/verify/t101-act-monster-animation.md`（`b03c87f2` 13,523 B 04:41:57）；`docs/verify/t101-gate.json`；`docs/verify/t101-behavior-drift.json`；真实 `analysis/pvf/params/mob.json`、`game-files/ch12/Script.pvf`（`pvf_reader` 直读）、真实夹具。
- 写范围：**只写本文件** 与 `%TEMP%` 探针/构建（`t101-review-probe.mjs`、`t101-review/`、`t101-review-*.json`、`t101-review-build-*/`）。未改产品源码 / 测试 / dist / scripts / 其它文档；复跑门禁按设计重写 `scripts/audit/reports/*`（自动产物）。
- **不采信自述**：以下为本轮读码 + 独立探针 + 真实 PVF/数据核对 + 复跑。

---

## 0. 结论

**verdict = `pass`。** t101 对 t94/R1（587 个 action-only 怪 `anis` 空 → 占位方块）的修复实现正确、数据依据成立、范围合规、测试与门禁经独立复核通过；未发现阻断/中风险问题。5 项 low 观察（T101-L1..L5）+ 2 项说明（L6/L7），不阻断。

**须随前轮 T98-F1 一起处理**：tracked `dist` 仍未重建（`index-CceF_ZJN.js` `20e40a6f…` 736,625 B 22:22:36），我独立构建当前源码得 `index-vKORz-6q.js` 741,860 B（`1b579b38…`）等——**t101 的 `pvfCatalog`/`mobParser` 回填与 t98 的回调接线都不在 tracked dist 中**；合并 t98/t99/t100/t101/t102/t103 后由 captain 统一重建 dist 并做浏览器验证前，webplay 实际仍显示旧行为（action-only 怪仍方块）。

---

## 1. 快照（04:44 与 04:51 核对；并行 t102/t103 仍在落盘）

| 文件 | sha256（前 16） | 大小 (B) | mtime | 说明 |
|---|---|---|---|---|
| `web-client/src/data-pvf/mobParser.ts`（t101） | `740e16d8375a1422` | 14,409 | 04:34:30 | 两次核对未变 |
| `web-client/src/data-pvf/actParser.ts`（t101 新） | `eb71beae6e6babc0` | 5,632 | 04:35:57 | 未变 |
| `web-client/src/data-pvf/index.ts`（t101） | `5a75dd86470b88fb` | 826 | 04:38:14 | 未变；含 `export * from './actParser.ts'` |
| `web-client/src/pvfCatalog.ts`（t101；**04:50:44 被并行任务再改**） | `ce7d9ea6fe973118` | 133,502 | 04:50:44 | t101 结束时 `e67b8e0551cef7c8` 130,861 04:37:43；当前 t101 段仍 intact（`parseActScript` 等 rg 命中），当前字节重跑 t101 测试 5/5、6/6 通过 |
| `web-client/src/dungeonEngine.ts`（t98/t88，t101 未改） | `6b1b27ca10050a2a` | 298,646 | 04:26:31 | 含 `warnOnce('mobdefaults:'+w)` 既有消费（约 L1320） |
| `web-client/src/main.ts`（t98/t100 等并行；t101 未改） | `302184b2841f8bef` | 250,735 | 04:37:11 | — |
| `web-client/tests/data-pvf/t101ActParser.test.ts` | `9fde65705be87c89` | 9,824 | 04:39:20 | 新 |
| `web-client/tests/battle/t101ActMonsterAnis.test.ts` | `3e625dbe029dde10` | 13,947 | 04:40:13 | 新 |
| `web-client/tests/battle/t79ZeroSpeed.test.ts` | `ff6bd3ac8594d233` | 10,016 | 04:38:57 | 改 1 处断言（过滤 `[mob.anis]`，合理） |
| `docs/verify/t101-act-monster-animation.md` | `b03c87f2a5d9e9d8` | 13,523 | 04:41:57 | 报告 |
| `docs/verify/t101-gate.json` | `5f8a99851b4a3b15` | 676,426 | 04:41:03 | 与我实测 summary 逐字段一致 |
| `docs/verify/t101-behavior-drift.json` | `b5d75c0c8965a6ab` | 3,093,913 | 04:41:17 | — |
| `web-client/dist/assets/index-CceF_ZJN.js` | `20e40a6f2adbb146` | 736,625 | **22:22:36** | **未覆盖**（未重建） |
| `web-client/dist/index.html` | `f63fda2bc87f36ba` | 5,057 | 22:22:36 | 引用 `index-CceF_ZJN.js` |

- 04:00–04:51 并行改动：`main.ts` 04:37:11、`physicsProfile.ts` 04:37:05、`pvfCatalog.ts` 04:37:43→04:50:44、`mobParser.ts`/`actParser.ts`/`index.ts`（t101）、`t100-town-movement.test.ts` 04:38:43 等；t101 自己文件稳定（pvfCatalog 除外被后续并行任务继续改）。
- 夹具 18 个（`foreman_gonlinitem.mob.txt` + 17 个 `act-*.act.txt`）mtime 04:38:05，未改动。

---

## 2. 实现核对

### 2.1 `mobParser.ts`
- `ParsedMob.actions`（L77-91）：`waiting/move/damage1/damage2/down/overturn/sit/proc` + `attack: string[]`、`etc: string[]`；`KNOWN_KEYS` 增加 `* action` 10 键（L100-103），不再进 `unknownFields`（探针：真实 4 个夹具 `unknownHasAction=false`）。
- 行键值（L313-336）：`unquoteValue(kv.v)` 存入 actions.*（空反引号 → 空串）；块（L366-374）：`[attack action]`/`[etc action]` 用 `extractBacktickStrings(..., /\.act$/i)` 按序入数组——与真实 `.mob` 结构（行键值 + 多行块）一致。
- 探针（真实夹具）：botticelli `actions.attack` 24 项（首 `Action/Tongbae.act`…）、`motions.waiting=undefined`、`attackMotionPaths=0`；chiefmong 3 项 + `etc` 5 项（`NoDamage…`）；foreman 2 项 + `sit/proc/down/overturn/damage1/damage2` 大小写混合；goblin `actions={attack:[],etc:[]}` 旧式不变。

### 2.2 `actParser.ts`（5,632 B）
- `normalizePvfDotSegments`（L45）：`.`/`..` 规范化，越根忽略；探针：`../Animation/Stay.ani`→`animation/stay.ani`、`a/../b/../c/./d.ani`→`c/d.ani`、`../../../../x.ani`→`x.ani`、`/abs/Path.ani`→`abs/path.ani`、`Action\X.act`→`action/x.act`。
- `parseActScript(text, actPath)`（L61）：`[MOTION]` → `[BASE ANI]` 反引号取值（fallback `unquoteRaw`）→ `resolveRelativePvfPath(actPath, raw)` 后 `normalizePvfDotSegments` → 绝对 `.ani`；`[SUB ANI]` 逐行取 `.ani` + 尾随两数字（from/to）；遍历顶层 `behavior` 块取 `casting`（`Number.isFinite` 才写）与 `set action` 的 `[ATTACK] n`；`[SOUND]`/`[SPEECH]` 行保留；`rawText` 全文；`unknownTopBlocks`；`resolveActBaseAni` 便捷函数。
- 独立探针（真实 `.act` 夹具）：`act-botticelli-tongbae.act.txt` → `baseAni=monster/act8/botticelli/animation/tongbae.ani`（raw `../Animation/Tongbae.ani`）、`subAnis` **4** 项（`typhoondust1 0 -10`、`typhoondust3 0 0`、`typhoondust2 0 0`、`fire/tongbae.ani 0 10`）、`castingMs=1330`、`setActionAttackIndex=17`、`soundLines` 2、`speechLines` 1、`rawText.length=533`、`unknownTopBlocks=[]`；`act-chiefmong-attack_0.act.txt` → base `…/attack_0.ani`、subAni `…/effect/attack_0.ani 0 0`、`setActionAttackIndex=1`、无 casting；`act-foreman-move.act.txt` → base `…/move.ani`、subAnis 4；无 `[BASE ANI]` 文本 → `baseAni=undefined` 但仍保留 subAnis/castingMs；`[CASTING] abc` → `castingMs=undefined`（不写 NaN）。

### 2.3 `pvfCatalog.ts` / `index.ts`
- `PvfMonsterDef` 增 `attackActionPaths?` / `attackActionAnis?`（L427-430 区间）；import `parseActScript`（L13）；`index.ts` 导出 `actParser`。
- `loadMonsterDef` 回填（t101 段）：`* motion` 优先（旧式路径/值不变）→ `* action` 的 `.act` base → 旧回退链（`move←stay`、`attack←stay`、`damage←stay`、`damage2←damage`、`down←damage`、`overturn←down`）；`attack = attackMotion[0] || act(attack[0]) || stay`；`actRels` 去重（`actions.waiting/move/damage1/damage2/down/overturn + ...actions.attack`），`Promise.all` 并发 `res.readPvfText(actPath, false)`（`actPath = resolveRelativePvfPath(mp, rel)`）；解析结果 `actionBase` Map；`.act` 读取失败/缺 BASE ANI → `[mob.anis] <mp>: <rel> → …（<actPath>）；该动作回退`；七键全空 → `[mob.anis] <mp>: 无可用动画（…）→ 占位方块兜底（t101/t94 R1）`；`animWarnings` 并入 `def.warnings`（`md.warnings + animWarnings`，仅在有告警时存在）并 `recordDiagnostics('mob:'+mp, warn 级 pvf.mob.anis)`；`attackActionPaths=actions.attack.slice()`、`attackActionAnis=paths.map(actBase)`（未解析为 ''）。
- `resolveM`/`resolveRelativePvfPath`/`normalizePvfPath` 均小写化路径；`readPvfText`（resourceManager:154）先 `normalizePvfPath(path)` 再 `readPvfTexts([norm], resolveLinks)` → 大小写不敏感与 `readPvfText(..., false)` 语义成立；未改 `pvfWorker`。
- 既有消费：`dungeonEngine.ts:1319-1320` `for (const w of md?.warnings ?? []) this.warnOnce('mobdefaults:'+w, w)`——消息含 `.mob` 路径 → 逐怪独立 key；`renderMonster` 未改（`aniPath = m.def?.anis[aniKey] || m.def?.anis.stay || ''` → 非空走 `drawAniAt`，空才画方块）。

---

## 3. 数据核对（独立于 t94 复算）

- **动作来源口径 A**：我最初用正则直接解析 `other.waiting action/waiting motion` 得 action-only 585 / 两者都无 18，与 t94 的 587/16 不一致。原因已定位：`monster/newmonsters/dimensiongate/cosmofiend/gaunis/gaunis.mob` 与 `monster/newmonsters/goblinkingdom/golgo/golgo.mob` 的 `other["waiting action"]` 在 `params/mob.json` 是**数组**（两元素），t94 的 `q()` 对 list 取首元素；按 t94 `q()` 复算得 **587 (True,False) / 531 (False,True) / 16 (False,False)**，与 t94 证据及 t101 报告一致。→ **t94 的 587 成立**。
- **真实 PVF `[attack action]` 块**：用 `pvf_reader` 直读 `game-files/ch12/Script.pvf` 全量 `monster/**/*.mob`（1,134 个），正则 `^\s*\[attack action\]` 命中 **493**（其中 24 个块内无可解析 `.act` 路径，如 `sample`/`sample2` 等）→ 与 t94 `attack_action_block_mobs=493` 一致。
- **真实 `.act` 条目**：PVF 205,111 条目；`monster/act8/botticelli/action/*.act` 条目名全小写（`tongbae.act` 533 B，与夹具 `act-botticelli-tongbae.act.txt` 533 B 一致；首行 `[MOTION]` + `[BASE ANI] \`../Animation/Tongbae.ani\``）；`resolveRelativePvfPath` 结果 `monster/act8/botticelli/animation/tongbae.ani` 与真实条目对应（lowercase 规范化）。
- **t94 §3.4 样本与测试断言一致**：botticelli 24 attack action、chiefmong 3（+etc 5）、foreman 2；`chiefmong` 无 damage/down action → 回退 stay（旧链）；`foreman` 大小写混合路径（`action/Stay.act` 与 `Action/Down.act`）；goblin 旧式不变（`actions` 空、anis 7 键旧值、无 `[mob.anis]` 告警）。
- **占位方块影响面**：t94 报 569/587 七键全空（另 18 部分非空）；t101 回填后这三只真实 action-only 怪 anis 非空。**全量 587 只逐怪真实 `loadMonsterDef` 复核未做**（成本高；单测覆盖 3 个真实样本 + 合成边界，数据面来自 t94 口径 A + 本轮 493 复核）；口径上「587 不再方块」是把 t94「569 全空/18 部分」+ 全部 action-only 均有 waiting action 推得，属合理推论但未见全量真实跑批结果（见 §5 T101-L3 说明）。

---

## 4. 测试真实性（独立 5/5 + 6/6；当前字节重跑）

| 测试 | 断言 | 真实性判断 |
|---|---|---|
| `t101ActParser.test.ts`（5） | 真实夹具 `parseMobScript`：botticelli 24、chiefmong 3+etc5、foreman 2、goblin 空、`unknownFields` 无 action；真实 `.act` `parseActScript` base 绝对路径（stay/move/down/overturn/damage1/damage2/tongbae/chief stay/foreman stay）；大小写/反引号/`..` 规范化；24 个 attack action 中真实夹具（前 2 个）与通用合成 | 真实函数 + 真实夹具，非自证；但 24 个中仅 tongbae 为真实 `.act` 夹具、其余由 `genericAct` 合成（测试名/报告已注明「前 2 个有真实 .act 夹具」，可接受） |
| `t101ActMonsterAnis.test.ts`（6） | **真实 `PvfCatalog.loadMonsterDef`**（fake `ResourceManager` 读真实 `.mob`/`.act` 夹具）：botticelli 7 键非空+路径正确+`attackActionPaths/Anis[0]`；chiefmong stay/move/attack_0 + damage/down 回退 stay + 24→3 列表；foreman 7 键 + 大小写 + 列表 2；goblin 旧式不变 + actions 空 + 无 `[mob.anis]`；合成无动画/坏 `.act` → 逐怪 `[mob.anis]` 告警（含路径）+ `dataDiagnostics` `pvf.mob.anis` warn + 占位兜底；混合型 motion 优先 + attack 取 action[0] | 真实 PvfCatalog 路径（fake res 仅提供文本/空 anis 读）；无自证循环 |
| `t79ZeroSpeed.test.ts`（改 1 处） | 合成正常怪无动画现带 `[mob.anis]` 告警 → 过滤后仍断言无 `mobDefaults` 告警 | 合理重算（非抄 actual） |

- **覆盖缺口（T101-L2）**：测试 5 名含「.act 缺失」，但 `makeCatalog().readPvfText` 对所有 `.act` 返回 `genericAct(p)`，**不会**返回 null/throw；`SYNTH_MISSING_ACT`（10106）定义但未 `loadMonsterDef`。实际被覆盖的是「无任何动画（10105）」与「`.act` 缺 `[BASE ANI]`（10107）」，**`.act` 读取失败/回退告警分支未被测试触发**。源码路径存在（`if (!actTxt) return {..., err:'.act 读取失败'}`，pvfCatalog L3108 附近）——非功能缺陷，但测试名/报告「.act 缺失」名不副实，建议补一个 `readPvfText` 返回 null/throw 的合成用例并断言 `该动作回退` 文案。

---

## 5. 独立重跑（cwd=`web-client`，04:44–04:52）

| 项 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `tests/data-pvf/t101ActParser.test.ts` | **5/5**（两轮：04:44、04:51 当前字节均 5/5） |
| `tests/battle/t101ActMonsterAnis.test.ts` | **6/6**（两轮均 6/6） |
| `tests/data-pvf/*.test.ts` | **157/157**（152 + 5） |
| `tests/battle/*.test.ts` | **101/101**（89 + t101 6 + 并行 t99/t100 等） |
| `tests/physics/*.test.ts` / `tests/acceptance/*.test.ts` | 47/47 / 41/41 |
| 主门禁 default | exit 0；`{blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:913,commentMagic:425,ignoredHits:457}`；`coverage discovered 61 / scanned 14 / missing 47`；**与 `docs/verify/t101-gate.json` 逐字段一致** |
| 主门禁 `--strict` | exit 0 |
| 行为门禁 default / `--strict` / `--demo t48` | exit 0（`{0,0,0,models:4}`）/ exit 0 / **exit 2**（R9 反例保持） |
| 临时 outDir 构建（`npx vite build --outDir %TEMP%\t101-review-build-* --emptyOutDir`，04:51） | exit 0；产物 `index-vKORz-6q.js` **741,860 B**（`1b579b38…`）、`pvfWorker-D416Pj9L.js` 88,188 B（`18ff274f…`）、`index.html` 5,057 B（`84ce057f…`）、`index-CoKsg9pB.css` 5,040 B、`core.wasm` 5,132,890、`wasm_exec.js` 16,992；**与 tracked dist（`index-CceF_ZJN.js` 736,625 / `f63fda2b…`）不同**（dist 未重建，见 §0/T98-F1） |
| 独立探针 | `%TEMP%\t101-review-probe.mjs`（真实夹具 `.act` 字段、规范化边界、`actions`、坏 CASTING/无 BASE ANI）；`%TEMP%\t101-review\probe-multi.mjs`（真实 PVF 导出的 gaunis/golgo `.mob` 双 `[waiting action]` 解析） |

---

## 6. Findings / 观察（均低，不阻断）

### T101-L1（low）—— 重复 `[waiting action]` 的取舍：`mobParser` 取末、t94 口径 A 取首
- 真实 `gaunis.mob`、`golgo.mob` 各有 **两行 `[waiting action]`**（`params/mob.json` 的 `other["waiting action"]` 为数组）。`mobParser` 逐行处理覆盖 → `actions.waiting` 取**最后一行**：gaunis `Action/Stay.act`、golgo `Action/nochair_stay.act`（探针实测）；t94 `q()` 取**首元素**：`Action/WaitStay.act`、`Action/chair_stay.act`。两条 `.act` 在 PVF 均存在。→ 这两只怪的 `stay.ani` 取「首」还是「末」是**未实证**的。t101 报告/测试未提；不影响 587 的覆盖统计。
- **建议**：在 t101 报告/TODO 注明该边界，待 t97 实测或后续逆向确认；当前不阻断（2/1134）。

### T101-L2（low）—— 测试名含「`.act` 缺失」但该失败分支未实际覆盖
- `t101ActMonsterAnis.test.ts:169-191` 第 5 项测试；`makeCatalog().readPvfText` 对任意 `.act` 返回 `genericAct`（`:81-86`），`SYNTH_MISSING_ACT`（10106）未被 `loadMonsterDef`。实际未触发 `pvfCatalog` 的 `.act 读取失败` 分支。建议补合成用例（返回 null 或抛错）断言 `[mob.anis] … .act 读取失败 … 该动作回退` 并测试 `attackActionAnis` 对应空串；或把测试名改为「无任何动画 / `.act` 缺 BASE ANI」。

### T101-L3（low，口径）—— 报告/README 的夹具字节数与「587 全量不再方块」
- `foreman_gonlinitem.mob.txt` 实际 **4,361 B**（UTF-8/LF 导出后）；报告 §2.4 与 fixtures README 写「（3825B）」是 PVF 原条目（CP949）字节。建议写「PVF 条目 3825 B → UTF-8/LF 夹具 4,361 B」，避免误读为夹具大小。
- 「正常 587 个 action-only 已不再走方块」由 t94 口径 A（569 全空/18 部分）+ t101 单测 3 个真实样本推得；**未做 587 只真实 PVF 全量 `loadMonsterDef` 跑批**，也未在浏览器核对（dist 未重建）。口径应注明为「数据面 + 样本」推论，不是逐怪全量实测。

### T101-L4（low）—— 报告行号漂移 + 并行任务继续改 `pvfCatalog.ts`
- t101 快照 `pvfCatalog.ts` `e67b8e05` 130,861 B 04:37:43；04:50:44 并行任务（t102/t103）改为 `ce7d9ea6` 133,502 B；t101 段仍 intact，当前字节重跑 5/5、6/6 通过。报告 §2.3 的 L3060-3160 等行号在当前字节已漂移（当前 `parseActScript` 在 L3138 附近）——源码锚点测试以字符串为主，不受影响；建议报告注明「行号随并行改动漂移，以锚点/字符串为准」。

### T101-L5（low）—— 新模块未入门禁清单 / 告警字符串未入证据表
- `actParser.ts` 不在主门禁默认 14 文件清单（coverage missing 46→47）；t101 未新增 `PROVISIONAL_FALLBACKS` 键（`[mob.anis]` 是动画告警不是数值回退）、门禁 infos 50 无新增。t101 报告 §6.5 已如实记录。建议 t85 后续纳管时把 `pvf.mob.anis` 告警来源登记；非阻断。

### 说明（L6/L7，不单列 finding）
- **L6**：`loadMonsterDef` 对每个怪的 `actions.attack` 全列表都并发读 `.act`（botticelli 24、chiefmong 3…），即使用于 `anis.attack` 的只有 `attack[0]`；当前 493 个怪有 attack action 块，首次进房的 worker 读取量增加。t102 需要全列表（`attackActionAnis`），可保留；若实测加载变慢可改为懒读/缓存。本轮无浏览器，不判定性能。
- **L7**：`parseActScript` 对多个 `[BEHAVIOR]` 块里的 `[CASTING]` 只保留最后一个（循环覆写），`[SET ACTION] [ATTACK] n` 亦只保留最后一个；真实夹具 tongbae 有 1 个 CASTING（1330）/17，chief attack_0 无 CASTING/1——t102 消费时序时需注意多 CASTING 的真实数据（未全量统计），属未实证边界；`[TRIGGER][FRAME]` 仅 `rawText` 保留（无结构化解析），报告 §6.1 已写。

---

## 7. 遗留 / 口径（如实）

- **t101 自述遗留**（本轮复核同意）：`.act` 时序接 `attackAni` → t102；R9 多怪种默认朝向像素级验证（`!m.facingLeft` 未改，`.act` 怪素材默认朝向未核验；本轮未做浏览器）；`[SUB ANI]` 只保留未渲染（PC 附加层语义未实证）；`[SOUND]`/`[SPEECH]` 只保留；无动画怪仍占位方块 + `[mob.anis]` 告警（16 个两者都无 + 数据异常）；`actParser.ts` 不在扫描清单；`etc action`/`sit`/`proc` 只解析保留，不参与 anis 回填（旧 `anis` 七键无这两个槽）。
- **未在范围/未做**：`dungeonEngine.ts`/`main.ts`（t101 未改；当前改动属 t98/t100 并行）；`monsterAi.ts`（t102 范围）；`scripts/audit`/`scripts/acceptance`/`tests/acceptance`/Java/game-files/tracked dist 未动。
- **口径**：`587` 是 t94 口径 A（params `other` 值；list 取首），不是「所有 action-only 怪都只有一行 waiting action」；t94 的 569 全空/18 部分为**修复前**数据面，t101 修复后 3 只真实样本 anis 非空经单测证实，其余为数据面推断（未全量跑批）。`botticelli`/`chiefmong`/`foreman` 默认朝向未实证——不得写「朝向已证正确」；`587 不再方块` 需重建 dist 后浏览器复测。

---

## 8. 复现命令（cwd=`web-client`，轻量）

```powershell
npx tsc --noEmit
node --experimental-transform-types --test tests/data-pvf/t101ActParser.test.ts                                              # 5/5
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t101ActMonsterAnis.test.ts  # 6/6
node --experimental-transform-types --test tests/data-pvf/*.test.ts                                                        # 157/157
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts              # 101/101
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts             # 47/47
node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts       # 41/41
node scripts/audit/scan-unverified-semantics.mjs --out $env:TEMP\t101-review-gate.json                                      # exit 0；0/0/50；coverage 61/14/47（= t101-gate.json）
node scripts/audit/scan-unverified-semantics.mjs --strict --out $env:TEMP\t101-review-gate-strict.json                      # exit 0
node scripts/audit/scan-behavior-drift.mjs --out $env:TEMP\t101-review-behavior.json --quiet                                  # exit 0；0/0/0；models 4
node scripts/audit/scan-behavior-drift.mjs --demo t48 --out $env:TEMP\t101-review-behavior-demo.json --quiet                  # exit 2（预期）
npx vite build --outDir $env:TEMP\t101-review-build-<id> --emptyOutDir                                                        # exit 0；产物 ≠ tracked dist（未重建）
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs $env:TEMP\t101-review-probe.mjs
python  # %TEMP%\t101-review\... 见 §3：t94 q() 复算 587/531/16；pvf_reader 统计 493；真实 .act 条目与 gaunis/golgo 双 waiting action
```