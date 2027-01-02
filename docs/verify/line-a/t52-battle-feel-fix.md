# t52 战斗体验审查修复（BF-R1-01..08 + t50 X 普攻未命中核查）验证记录

- 任务：t52（work，attempt `d8ebd46b-72c4-49f6-8a4c-e992836b5ee5`），web-engineer-1
- 时间：2027-01-01
- 依据：`docs/review/battle-feel/round-1.md`（t51，verdict=needs_revision）、`analysis/e2e-final/README.md` §3.3/§7
- 实现说明：`docs/impl/battle-feel.md` §12；`docs/impl/line-a-physics.md` §15
- 改动文件：`web-client/src/dungeonEngine.ts`、`web-client/src/data/battleTiming.ts`、`web-client/tests/battle/battle-feel.test.ts`、`web-client/tests/battle/battle-behavior.test.ts`（新）、`web-client/dist/**`（build 重写）、`docs/impl/battle-feel.md`、`docs/impl/line-a-physics.md`、本文件
- 未改：`src/data-pvf/**`、`pvfCatalog.ts`、`pvfFormat.ts`、`a12Client.ts`、`input.ts`、`tests/acceptance/**`、`scripts/acceptance/**`、`tests/physics/**`、`tests-integration/**`、Go/wasm

## 修复摘要

| id | 修复位置 | 说明 |
|---|---|---|
| BF-R1-01 | `battleTiming.ts monsterAttackBoxHalfDepth` + `dungeonEngine` 怪物攻击命中块 | 攻击盒 Y 半深 = max(mobDims.halfH, 发起容差 28 + 2 - 玩家 halfH) → goblin 25；`|dy| ≤ 28` 必相交（旧 5 时 10–28 死区）；单侧朝向/reach 链不变 |
| BF-R1-02 | `dungeonEngine` jumpAttack 块 | `remainMs -= scaledStepMs(dtMs, actionScale)`（850→353ms、1700→176ms） |
| BF-R1-03 | `battleTiming.ts resolveComboWindowMs` + `performNormalAttack` | 连段窗口 = 缩放后动作墙钟 + 250ms 容差（850 attack1 706→956ms） |
| BF-R1-04 | `stepActiveSkillAction` 首击等待 + `preloadBasicAttackAtks` | 等待 2→60 tick；进房预载 quickSkills/allSkillSlots 的 `.skl` |
| BF-R1-05 | `monsterReachInput` | `readAnis(...).catch(() => {})` |
| BF-R1-06 | `resolvePlayerSpeedScale` | 有效攻速/施放也输出 1 条 provisional 规则告警（warnOnce 去重） |
| BF-R1-07 | `battle-feel.md` §7 + `T52-HURT-0x0E` | goblin 带 `animation_goblin2/attack1.ani` 0x0E → 运行时 42/5/66 |
| BF-R1-08 | `tests/battle/battle-behavior.test.ts`（新 8 项） | 引擎最小桩真实 stepDungeon 循环：X 普攻完整命中链路/连段窗口/跳跃时序/怪物容差交叉与实击/读条首击/readAnis reject |
| t50 X 普攻未命中 | `battleTiming.ts meleeAttackYHalfDepth` + `stepMeleeFrameHitFor` | 根因：t49 纵深数据化使近战 Y 有效带由旧 py±42 缩到 18–21（帧框半深 13–16 + 目标 halfH 5），2.5D 错位站位必空；修复 Y 向同源容差 42（X/Z、朝向不变）→ `|dy| ≤ 42` 必中；并修 BF-R1-03 恢复自然连段。命中链路本身正常（行为测试证明命中、伤害、1:42 sendDieMonster） |

## 命令与结果（cwd = `web-client`）

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npm run build` | exit 0；dist 重建：`assets/index-aVJnKAtI.js`（671,232 B）、`assets/index-CoKsg9pB.css`、`assets/pvfWorker-MReVFexR.js`、`wasm/core.wasm` |
| `npm run test:wasm` | 5 files / 1140 frames / 0 diff |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | 21/21（battle-feel 13 + battle-behavior 8） |
| `tests/physics` | 33/33 |
| `tests/baseline` | 14/14 |
| `tests/data-pvf` | 89/89 |
| `tests-integration` | 11/11 |
| `tests/acceptance` | 41/41 |
| `node scripts/acceptance/run-acceptance.mjs` | **ACCEPTANCE PASSED: suites 15/15, tests 281/281, failed=0, skipped=0**（tsc、tests/acceptance 41/41、physics 33/33、data-pvf 89/89、protocol 61/61、protocol-ui 32/32、integration 11/11、baseline 14/14、test:wasm、d1-status、room02-status、combat-experience-status、check-map、wiring-audit、vite build 临时 outDir） |

## 说明

- 行为测试 `T52-X-HIT` 用真实 goblin `.mob`（40/10、`animation_goblin2/attack1.ani` 0x0E → hurtbox 42/5/66）+ 剑士 attack1 帧（10 帧 600ms、无 0x0F → fallback 帧 2..5）；按 X 后怪物 HP 下降、`totalHitsDealt`/`comboCount` 增加、击杀触发 `sendDieMonster`（1:42 上行）。
- `T52-X-YTOL` 证明旧容差死区与修复后的命中带：dy=0/20/21/30/40/42/43 命中，dy=44/50 不命中；`meleeAttackYHalfDepth({boxHalfH:16,targetHalfH:5})=39`。
- 测试桩会 `console.warn` 收集 t49/t52 provisional 告警并在每个用例后恢复 `console.warn`。
- 未改 `tests/acceptance/**` 与 `scripts/acceptance/**`；`run-acceptance.mjs` 仅按其设计重写 `scripts/acceptance/artifacts/*`。