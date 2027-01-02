# t101（P0，t94/R1）：`.act` 动作型怪物动画解析与回填 —— 2027-01-02

任务：t101（web-engineer-2，attempt b71a687c-dc85-4350-b1d4-22ff2c1efe85），依据 `docs/reverse/monster-facing-motion.md`（t94 §3.1/§3.2/§3.4/§5 R1）与 `docs/verify/line-b/t94-facing-evidence.md`。

**改动范围**：`web-client/src/data-pvf/mobParser.ts`（新增 `actions` 字段）、`web-client/src/data-pvf/actParser.ts`（新，`.act` 解析器）、`web-client/src/data-pvf/index.ts`（导出 actParser）、`web-client/src/pvfCatalog.ts`（`PvfMonsterDef` 新字段 + `loadMonsterDef` anis 回填 + 动画告警）、`web-client/tests/data-pvf/t101ActParser.test.ts`（新）、`web-client/tests/battle/t101ActMonsterAnis.test.ts`（新）、`web-client/tests/battle/t79ZeroSpeed.test.ts`（1 处旧断言调整）、`web-client/tests/data-pvf/fixtures/`（17 个真实 `.act` + `foreman_gonlinitem.mob.txt` + `README.md`）、本报告与 `docs/verify/t101-{gate,behavior-drift}.json`。

**未改**：`dungeonEngine.ts`/`main.ts`（t98/t99/t100 并行）、`monsterAi.ts`、`scripts/audit`、`scripts/acceptance`、`tests/acceptance`、`Java`/`game-files`、tracked `dist`；未改 PVF；未新增回退键。

---

## 1. 根因（t94 证据复核）

- 1,134 个 `monster/**/*.mob` 中：旧式 motion-only 532（`monster/` 531 + `sample/` 1）、**action-only 587**（有 `[waiting action]` 等、无有效 `* motion`）、两者都无 16、两者都有 0（口径 A，`t94-facing-evidence.md` §3.1）。
- 修复前 Web `mobParser.ts` 只读 `[waiting motion]/[move motion]/[damage motion 1|2]/[down motion]/[overturn motion]/[attack motion]`，完全不读 `* action`、也无 `.act` 解析 → 587 个 action-only 怪 `parsed.motions` 的 stay/move/attack 全空 → `pvfCatalog.loadMonsterDef` 的 `stay/move/attack` 为空且无回退源 → `anis` 七键全空（569/587）/部分空（18/587 仅 down/damage/overturn）→ `dungeonEngine.renderMonster`（L6073-6085）`aniPath` 为空 → 画 36×64 占位方块（无动画、无朝向）。
- `.act` 真实结构（导出真实 PVF 条目核对）：`[MOTION]` 内 `[BASE ANI] \`../Animation/<X>.ani\``（主 `.ani`，**相对 `.act` 所在目录**，含 `..`）+ `[SUB ANI]`（附加层 `.ani` + 首/尾帧号）；另有 `[SPEECH]`/`[SOUND]`/`[TRIGGER][FRAME]`/`[BEHAVIOR][CASTING] ms`/`[SET ACTION] [ATTACK] n`（t102 时序用）。
- `[attack action]` 为块列表：botticelli 24 项、chiefmong 3 项、foreman_gonlinitem 2 项；493 个怪有 `[attack action]` 且全部无有效 `attack motion`（t94 §3.1）。

## 2. 改动

### 2.1 `mobParser.ts`：新增 `actions` 字段

- `ParsedMob` 新增 `actions: { waiting?/move?/damage1?/damage2?/down?/overturn?/sit?/proc?, attack: string[], etc: string[] }`（L77-91）。
- `KNOWN_KEYS` 新增 `waiting action`/`move action`/`damage action 1`/`damage action 2`/`down action`/`overturn action`/`sit action`/`proc action`/`attack action`/`etc action`（不再进 `unknownFields`）。
- 行键值（L313 起）`unquoteValue(kv.v)` 存入 `actions.*`（空反引号 → 空串）；块（L366-374）`extractBacktickStrings(..., /\.act$/i)` 按序入 `actions.attack` / `actions.etc`。
- `motions`/`attackMotionPaths`/`attackInfoPaths` 语义保持不变（goblin 旧断言全过）。

### 2.2 新增 `src/data-pvf/actParser.ts`（5,632B）

- `normalizePvfDotSegments(p)`（L45）：规范化 `.`/`..` 段（`a/b/../c → a/c`，不越根）。
- `parseActScript(text, actPath)`（L61）：读 `[MOTION]` → `[BASE ANI]`（`baseAniRaw` 原样 + `baseAni` = `normalizePvfDotSegments(resolveRelativePvfPath(actPath, raw))`，`../Animation/Stay.ani` 相对 `.act` 目录解析，大小写不敏感）；`[SUB ANI]` 列表（`rawPath`/`path`/`from`/`to`）；`[BEHAVIOR][CASTING] ms` → `castingMs`、`[SET ACTION] [ATTACK] n` → `setActionAttackIndex`；`[SOUND]`/`[SPEECH]` 行保留；`rawText` 原样保留；`unknownTopBlocks` 汇总。无 `[BASE ANI]`（仅 SUB ANI/空文本）→ `baseAni: undefined`。
- `resolveActBaseAni(actPath, actText)`（L109）便捷取 base。
- **未解析 `[TRIGGER]`/`[SET ACTION]` 的时序语义**（t95/t102），不臆断。

### 2.3 `pvfCatalog.ts`：`loadMonsterDef` anis 回填（L3060-3160）

- 新增 import `parseActScript`（L13）；`PvfMonsterDef` 新增 `attackActionPaths?: string[]`（`.mob` 相对 `.act` 列表）与 `attackActionAnis?: string[]`（同序解析后 `.ani`）；`warnings` 注释注明 t101 追加 `[mob.anis]` 动画告警。
- **回填顺序（每状态）**：`* motion` 优先（旧式路径/值完全不变）→ 缺失/空时取对应 `* action` 的 `.act` `[BASE ANI]` → 再否则按旧回退链（`move←stay`、`attack←stay`、`damage←stay`、`damage2←damage`、`down←damage`、`overturn←down`）：
  - `stay = motion.waiting ‖ act(actions.waiting)`；`move = motion.move ‖ act(actions.move) ‖ stay`；`attack = attackMotionPaths[0] ‖ act(actions.attack[0]) ‖ stay`；`damage = motion.damage1 ‖ act(actions.damage1) ‖ stay`；`damage2 = motion.damage2 ‖ act(actions.damage2) ‖ damage`；`down = motion.down ‖ act(actions.down) ‖ damage`；`overturn = motion.overturn ‖ act(actions.overturn) ‖ down`。
- `.act` 读取：`resolveRelativePvfPath(mp, rel)` → `res.readPvfText(actPath, false)`（**无需改 pvfWorker**：现有 `readPvfTexts` 按 `decodePvfText`（`.chn.` GBK 否则 CP949）解码任意文本条目，`.act` 可原样读取）；所有 `.act` 一次 `Promise.all` 并发读；解析结果按 `rel` 缓存到本地 `actionBase` Map（同 `.mob` 内去重）。
- 保留 `attackActionPaths = actions.attack.slice()`、`attackActionAnis = paths.map(actBase)`（供 t102 多动作冷却索引）。
- **告警（不新增回退键）**：
  - `.act` 读取失败 → `[mob.anis] <mob 路径>: <rel> → .act 读取失败（<actPath>）；该动作回退`；
  - `.act` 缺 `[BASE ANI]` → `[mob.anis] … → .act 缺 [MOTION][BASE ANI]（<actPath>）；该动作回退`；
  - 七键全无可用动画 → `[mob.anis] <mob 路径>: 无可用动画（* motion 与 * action 的 .act [BASE ANI] 均缺失）→ 占位方块兜底（t101/t94 R1）`。
  - 告警：messages 含 `.mob` 路径 → 合并进 `def.warnings`（`md.warnings + animWarnings`，仅在有告警时存在），并 `recordDiagnostics('mob:'+mp, [{code:'pvf.mob.anis', level:'warn', message, key:'anis'}])` 进 `dataDiagnostics`。`dungeonEngine.ts:1319` 已 `for (const w of md?.warnings ?? []) this.warnOnce(\`mobdefaults:${w}\`, w)` → **逐怪独立 key**（消息含路径）→ 每怪只告警一次；无动画怪仍走 `renderMonster` 的 else 占位方块（兜底保留）。
  - 真实正常怪（botticelli/chiefmong/foreman/goblin）零 `[mob.anis]` 告警。

### 2.4 夹具（真实字节，`tools/pvf_reader.py` 从 `game-files/ch12/Script.pvf` 解密导出，CP949→UTF-8、LF）

- `foreman_gonlinitem.mob.txt`（3825B）、`act-botticelli-{stay,move,damage1,damage2,down,overturn,tongbae}.act.txt`、`act-chiefmong-{stay,move,attack_0}.act.txt`、`act-foreman-{stay,move,damage1,damage2,down,overturn,attack1}.act.txt`；`fixtures/README.md` 登记。

## 3. 样本实测（真实夹具 + `loadMonsterDef` 解析）

| mob（`.mob`） | 旧 Web `anis` | t101 回填后 `anis`（stay/move/attack/damage/damage2/down/overturn） |
|---|---|---|
| `botticelli`（action-only） | 全空 | stay=`monster/act8/botticelli/animation/stay.ani`（←`Action/Stay.act`）、move=`…/move.ani`、attack=`…/tongbae.ani`（←`attack[0] Action/Tongbae.act`）、damage=`…/damage1.ani`、damage2=`…/damage2.ani`、down=`…/down.ani`、overturn=`…/overturn.ani`；`attackActionPaths` 24 项 |
| `chiefmong`（action-only） | 全空 | stay=`monster/act8/chiefmong/animation/stay.ani`、move=`…/move.ani`、attack=`…/attack_0.ani`（←`Action/Attack_0.act`）；无 `[damage action 1]`/`[down action]` → damage/down 按旧回退链回退 stay；`attackActionPaths` 3 项；`actions.etc` 5 项保留 |
| `foreman_gonlinitem`（action-only，大小写混合 `action/` 与 `Action/`） | 全空 | stay=`monster/newmonsters/goblin/foreman_gonlin/animation/stay.ani`、move=`…/move.ani`、damage=`…/damage1.ani`、damage2=`…/damage2.ani`、down=`…/down.ani`、overturn=`…/overturn.ani`、attack=`…/attack1.ani`；`attackActionPaths` 2 项；`[SUB ANI]` stay 4 层 |
| `goblin`（旧式 motion-only 回归） | 不变 | stay=`monster/goblin/animation_goblin2/stay.ani` 等 7 键与旧规则完全一致（`attack`=`…/attack1.ani` ← `[attack motion][0]`）；`actions` 仅 `{attack:[], etc:[]}`；无 `[mob.anis]` 告警 |

`.act` 解析实测：`botticelli` stay/move/down/overturn/damage1/damage2/tongbae 的 `[BASE ANI]`（`../Animation/<Name>.ani`）→ 上述绝对路径；tongbae：`[SUB ANI]` 4 项（`typhoondust1.ani 0 -10` … `fire/tongbae.ani 0 10`）、`[BEHAVIOR][CASTING] 1330` → `castingMs=1330`、`[SET ACTION] [ATTACK] 17` → `setActionAttackIndex=17`。

## 4. 测试

- 新增 `web-client/tests/data-pvf/t101ActParser.test.ts`（**5 项**）：`mobParser` 的 `actions`（botticelli 24/chiefmong 3 + etc 5/foreman 2/goblin 空）；`parseActScript` 真实 `.act` base 解析（botticelli 7/chiefmong stay+attack_0/foreman stay 4 SUB ANI+attack1）；`..`/大小写/反引号规范化、同目录、无 base、空文本；`[SUB ANI]`/`CASTING`/`SET ACTION` 保留。
- 新增 `web-client/tests/battle/t101ActMonsterAnis.test.ts`（**6 项**，真实 `PvfCatalog` 路径 fake ResourceManager + 真实夹具）：botticelli/chiefmong/foreman anis 非空且路径正确、`attackActionPaths/Anis` 保留；goblin 旧式回归；无动画（合成 `none.mob`）与 `.act` 无 `[BASE ANI]`（`badact.mob`）→ 逐怪 `[mob.anis]` 告警（含怪路径）+ `dataDiagnostics pvf.mob.anis` + 占位兜底（anis 空）；混合型（motion 优先 + attack action[0] 回填 + 多 action 列表）；`renderMonster` 源码锚点（`aniPath` 取 `anis[aniKey]||anis.stay`；非空走 `drawAniAt`，占位方块仅 `else`）。
- 调整旧断言 1 处：`tests/battle/t79ZeroSpeed.test.ts` L168 合成正常怪无动画 → `def.warnings` 现含 `[mob.anis]` 无可用动画告警；改为「过滤 `[mob.anis]` 后 length===0（无 mobDefaults 告警）」。
- 运行计数（cwd=`web-client`，04:30–04:45 快照）：
  - `npx tsc --noEmit` → **0**；`npx tsc -p tests/data-pvf/tsconfig.json --noEmit` → **0**
  - `tests/data-pvf`：**157/157**（原 152 + t101ActParser 5）
  - `tests/battle`：**101/101**（含 t101ActMonsterAnis 6）
  - `tests/physics`：**47/47**；`tests/acceptance`：**41/41**
  - 临时 outDir `npm run build -- --outDir %TEMP%\t101-dist-out --emptyOutDir` → **exit 0**（1.38s；临时目录已删；tracked `dist` 未动：`dist/index.html` mtime 01-01 22:22）

## 5. 防复发门禁（默认 / --strict）

| 门禁 | 结果 |
|---|---|
| `scan-unverified-semantics.mjs --out %TEMP%\t101-gate.json --quiet` | **exit 0**；`{blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:913,commentMagic:425,ignoredHits:457}` |
| 同上 `--strict --quiet` | **exit 0** |
| 覆盖率 | `discovered=61, scanned=14, missing=47`（新增 `actParser.ts` 列入未扫描清单；`t101-related infos=1` 即该「未纳入扫描清单」汇总；`actParser`/`pvfCatalog` 未新增 magic 命中） |
| `scan-behavior-drift.mjs --out %TEMP%\t101-drift.json --quiet` | **exit 0**；`{blockers:0,warnings:0,infos:0,models:4}` |
| 同上 `--strict --quiet` | **exit 0** |
| 同上 `--demo t48 --quiet` | **exit 2**（R9 反例回归保持） |

- t101 未新增 `PROVISIONAL_FALLBACKS` 键（动画告警不是回退表值）；证据：`docs/verify/t101-gate.json`、`docs/verify/t101-behavior-drift.json`。

## 6. 遗留 / 待后续

1. **`.act` 时序（t102）**：`[BEHAVIOR][CASTING]`/`[SET ACTION] [ATTACK] n`/`[TRIGGER][FRAME]` 已由 `parseActScript` 解析为 `castingMs`/`setActionAttackIndex`/`rawText` 保留，但 **`decideMonsterAction` 的 attackAni 时序尚未接 `.act` 的 `.ani`**（`attackActionAnis[0]` 已备好；`monsterAttackAniTiming` 目前仅 `.mob [attack motion]` 的 `.ani` 读取链，action-only 怪攻击时序仍走 220/520 回退）；`[attack action]` 多动作与 `[attack info]`/`[cooltime]` 的索引对齐（t94 R6）由 t102 负责。
2. **R9 多怪种默认朝向像素级验证**：t94 只对 goblin 有抓帧证据；botticelli/chiefmong/foreman 等 `.act` 怪素材默认朝向未核验（`!m.facingLeft` 未改），需后续用新 dist 抓帧或离线 `.img` 像素判读建「素材默认朝向表」。
3. **`[SUB ANI]` 附加层渲染**：已解析保留（`subAnis`），运行时未绘制（PC `.act` 附加层语义未实证，t94 §6#5）；`[SOUND]`/`[SPEECH]` 同理只保留。
4. **`renderMonster` 占位方块兜底保留**：仍无动画的怪（16 个两者都无 + 数据异常）会画方块并有逐怪 `[mob.anis]` 告警；正常 587 个 action-only 已不再走方块。
5. **`actParser.ts` 不在主门禁 14 文件扫描清单**：只令 `coverage.missing` 46→47，无 INFO/blocker/warning；如后续 t85 纳管需按流程处理。
6. **t98/t99/t100 并行**：`dungeonEngine.ts`/`main.ts` 的 `warnOnce` 消费与 `renderMonster` 未改，t101 仅改 `pvfCatalog.ts` 的 `loadMonsterDef`/`PvfMonsterDef`/import 区与 `mobParser.ts`；合并后请重跑 `t101ActParser` 与 `t101ActMonsterAnis`。
