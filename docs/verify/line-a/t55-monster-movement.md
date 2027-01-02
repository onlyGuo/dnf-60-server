# t55 怪物移动/攻击时序/技能数据化（撤销 [fixed] 误判）验证记录

- 任务：t55（work，attempt `2fdbba5f-d4d0-4359-b701-52867faf36ad`），web-engineer-1
- 时间：2027-01-01（用户 14:15 实机反馈「怪物不会动、攻击和技能不对」）
- 实现说明：`docs/impl/battle-feel.md` §13；`docs/impl/line-a-physics.md` §16；`docs/impl/line-b-data-ai.md` §12（接口契约追加）
- 改动文件：`web-client/src/dungeonEngine.ts`、`web-client/src/data/battleTiming.ts`、`web-client/src/data-pvf/monsterAi.ts`（captain 批准，仅新增可选字段）、`web-client/tests/battle/battle-feel.test.ts`（fixed 断言更新）、`web-client/tests/battle/t55-monster.test.ts`（新，6 项）、`web-client/tests/data-pvf/t55AttackAni.test.ts`（新，5 项）、`web-client/dist/**`、`docs/impl/battle-feel.md`、`docs/impl/line-a-physics.md`、`docs/impl/line-b-data-ai.md`、本文件
- 未改：`pvfCatalog.ts`、`pvfFormat.ts`、`pvfWorker.ts`、`a12Client.ts`、`input.ts`、`protocol*/`、`tests/acceptance/**`、`scripts/acceptance/**`、`docs/test/acceptance-matrix.md`、`src/main/java`、`game-files/ch12`；`src/data-pvf/**` 除 `monsterAi.ts` 外未动；`tests/data-pvf` 既有文件未动

## 修复摘要

| 项 | 修复 | 证据 |
|---|---|---|
| A（P0）怪物不会动 | 撤销 t49 `.map [fixed]`→「原地不追击」；所有怪按意图/decision 移动；fixed 仅诊断（告警 `t55:fixed-not-immobile`） | `T55-FIXED-MOVES`：带 `[fixed]` 的 goblin x 320→520（40 tick）；`T55-MOVE-SPEED`：12 tick 位移 60.0px（300px/s） |
| C 怪物攻击时序 | `monsterAi.ts` 新增 `attackAni` 输入与 `timingSource`/`attackVerticalTolerancePx` 输出；`baseWindupMs/baseTotalMs` 优先 `.ani` 帧时序（total=非哨兵时长、windup=首个 0x0F 帧起点/缺省 total/2）÷attackSpeedScale；无 attackAni 保持 t48 220/520 回退 | `T55-ATTACK-ANI`：goblin 240/520÷0.4=600/1300（回退 550/1300）；`T55-ATTACK-ANI-ENGINE`：命中 600ms 非 550ms、持久 ≈1300ms；`t55AttackAni.test.ts` 5/5 |
| B 移动节拍 | `advanceMonsterIntentTimers`/`monsterChaseStep`；`LiveMonster.aiThinkMs/aiDestMs/aiChasing/aiDestX/aiDestY`；think 到期重评意图、destination 到期重选目的地（玩家位置快照），周期内保持；移动条件 `decision.action==='move' \|\| m.aiChasing`，walkRect clamp | `T55-THINK-DEST`：think 200/dest 300 节拍 [F,T,F,T,F,T]/[F,F,T,F,F,T]；目的地保持旧快照后到期重选；chase step 速度/阈值/yscale |
| D 技能帧级/时长 | 枪手 #4/#7/#3 fastknee(565ms,4 框)/windmillroll(400ms,4 框)：时长 ← `.ani` 非哨兵总时长 ÷attackSpeed；判定 ← `stepMeleeFrameHitFor`（0x0F 帧框 + boxToWorld + boxesOverlap + mobHurtBox，`statusKind` 透传 stun）；无框保留矩形。通用职业技能时长 ← `aniActionDurationMs(attack2)`（未就绪 360ms 回退）。枪手 jumpattack 子弹参数 ← `.atk`（down/0/10/100） | `T55-SKILL-FRAME`：cast 当 tick 不命中，命中时 `pMotionMs∈[125,205]`（fastknee 帧 1 框窗），maxHoldMs=565、actionScale=0.95、墙钟 ≈595ms |
| D 未完成 | 仍 ~14 处 `applyHitboxDamage` 矩形（投射物/爆炸/无 0x0F 技能）；枪手技能蓄力/连射 maxHoldMs 常量未替换；玩家受击动作固定 damage1；普攻 attack1/2 无 0x0F 仍 fallback；`.ai`/CNRDAIThink 状态机、DestinationSelect/Action/MoveMethod、keep distance、intelligence、sight/warlike、cooltime 分段未接 | `docs/impl/battle-feel.md` §13.3/§13.4 |

## 命令与结果（cwd = `web-client`）

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npm run build` | exit 0；`dist/assets/index-BEa1REvK.js`（675,905 B）、`index-CoKsg9pB.css`（5,040 B）、`pvfWorker-MReVFexR.js`（87,347 B） |
| `npm run test:wasm` | 5 files / 1140 frames / 0 diff |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | 27/27（battle-feel 13 + battle-behavior 8 + t55-monster 6） |
| `node --test tests/data-pvf/*.test.ts` | 94/94（t48 89 不变 + t55AttackAni 5） |
| `tests/physics` | 33/33 |
| `tests/baseline` | 14/14 |
| `tests-integration` | 11/11 |
| `tests/acceptance` | 41/41 |
| `node scripts/acceptance/run-acceptance.mjs` | exit 0；`ACCEPTANCE PASSED: suites 15/15, tests 286/286, failed=0, skipped=0`（wiring-audit PASS，由 t43 将 L114 过期守卫 `if \(m\.fixed\)` 改为 `t55:fixed-not-immobile:` 后重跑；15 个 suite 全 PASS） |

## 说明
- `tests/battle/battle-feel.test.ts` 的 `T49-SRC-ENGINE` 原断言 `de.includes('if (m.fixed)')` 与 t55 撤销冲突，已更新为 `!de.includes('if (m.fixed)')` + `t55:fixed-not-immobile:` + `decision.action === 'move'`；这是 t55 语义变化的预期断言更新（非 acceptance）。
- `combat-experience-status.mjs` / `acceptance-map.mjs` 的 CE-06/CE-11/CE-07 判定由 t43 负责更新（本轮不改 scripts/acceptance）。
- `docs/impl/line-b-data-ai.md` 只在其末尾追加 §12，未改既有裁决/§11。

## 最终字节与哈希（2027-01-01，供 t55 output 与后续复审引用）

| 文件 | 字节 | 时间 | sha256（小写） |
|---|---|---|---|
| `web-client/src/dungeonEngine.ts` | 256,834 | 14:33:07 | `99b09227838463e04ce814c30f2c35abb76ced645dca1b1bdb2b339e26573151` |
| `web-client/src/data/battleTiming.ts` | 27,515 | 14:23:10 | `2253a2ab33f9ba07b1a6f0b2fb89de9c8960e78b6c7e2ddf22a9085705b68457` |
| `web-client/src/data-pvf/monsterAi.ts` | 37,685 | 14:22:39 | `72a0ea8e1d9df86df9a18e9461c42849bcce793abd41f73633ebc5bcde6777ce` |
| `web-client/dist/assets/index-BEa1REvK.js` | 675,905 | 14:38:21 | `20cdfe9889257acc26d01a729e1d6a21d7419cb0ed7b0c06764deeb3ed86b49b` |
| `web-client/dist/assets/index-CoKsg9pB.css` | 5,040 | 14:38:21 | `22f00de222a73bdf822f1432f4a8076f3c077e03c616518b8bc723a58c643ce8` |
| `web-client/dist/assets/pvfWorker-MReVFexR.js` | 87,347 | 14:38:21 | `4fd8c382bfc44b10bebc08a7571b639b8d5eb807d904188038e1d13e6e4e8cad` |
| `web-client/dist/index.html` | 5,057 | 14:38:21 | `00f469d26546fdc48dfdfb038a9c89a281e9c44ac8e56922c6558fce5cfcaaa6` |
| `web-client/tests/battle/t55-monster.test.ts` | 21,915 | 14:32:31 | `5c325eb58430713c43c8af246574ecfae20641d5c659353c3fc1d96fa20616af` |
| `web-client/tests/data-pvf/t55AttackAni.test.ts` | 8,077 | 14:33:28 | `778f895921376ac70ddc25e5f3100f9a2ff3b32dba5ad4b539b80dacda11e0b5` |

- **dist 与源码一致性**：dist 构建于 14:35:22，晚于全部 t55 源码（monsterAi 14:22:39 / battleTiming 14:23:10 / dungeonEngine 14:33:07）；14:38 重跑 `npm run build` 后 `index-BEa1REvK.js` 的 sha256 与重跑前**逐字节一致**（`20cdfe98…`，675,905 B），`dist/index.html` 引用的即 `assets/index-BEa1REvK.js` 与 `assets/index-CoKsg9pB.css`（无旧 bundle 残留引用）。
- `dist/wasm/core.wasm`（5,133,579 B，sha256 `59b75e7271e1ef37665fbd8d219053f3f62127f5a6d4e66dcad3001cb909443b`，t55 未改）。
- **t66/A-14 撤销注记（2027-01-01）**：上述 B 项 thinkTerm/destinationChangeTerm 节拍（dvanceMonsterIntentTimers/monsterChaseStep、到期重评意图/玩家位置快照、周期内冻结）经 t57 A-14 判定**语义未实证**（PC 由 .ai/CNRDAIThink 驱动、未接入）→ **t66 已撤销**：引擎不再调用上述两函数，回退为每 tick 按 decision.action 行动（decision.dx/dy，与 decide 同源）；iChasing/aiDestX/aiDestY/aiThinkMs/aiDestMs 仅保留为**诊断快照**（每 tick 同步当前 decision/当前玩家位置，aiThinkMs/aiDestMs=0 表示占位节拍未启用）；	55:think-intent 告警保留并改为说明「占位节拍未启用/语义未实证」。T55-THINK-DEST 已按 captain 批准改写（think=500 与 3000 行为一致、玩家移动后追当前玩家、不追旧目的地）。详见 docs/impl/battle-feel.md §15.1 与 docs/verify/line-a/t66-p1-engine.md。T55-FIXED-MOVES/T55-MOVE-SPEED/T55-ATTACK-ANI*/T55-SKILL-FRAME 其余 5 项保持通过。
