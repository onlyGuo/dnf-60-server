# t72 S_C 最终字节独立复核：A12 最终工作区字节（t65/t66/t67/t68/t69 之后）

> 出具时间：2027-01-01 18:56 +08:00（verifier，t72 attempt 1）。
> **本报告与 `report.md`（S_B，2027-01-01 13:07:45 快照）互不覆盖**：S_B 报告不回改、仍只绑定其当时的旧字节；S_C 结论仅绑定第 0 节快照（2027-01-01 18:35:27）。
> 复核范围：类型检查、构建、wasm golden、全部测试套件、验收矩阵状态、语义探针、未实证语义门禁、浏览器证据（`analysis/e2e-final5/**`）独立审计。
> 写范围：`docs/verify/integration-final/report-sC.md`、`docs/verify/integration-final/evidence/SC/**`、`web-client/scripts/verify-integration/**`、`%TEMP%\t72-fakeroot`。**未改任何产品源码、测试、dist、`scripts/audit/**`、`docs/test/**`**。

## 0. 快照定义（被审字节 S_C）

- 快照时点 **2027-01-01 18:35:27 +08:00**；HEAD `c25029db41a1289398e826f2bc0520da66a00f74`；**164 个文件**逐一 SHA-256（`evidence/SC/snapshot-SC.txt`、`evidence/SC/snapshot-SC-hashes.txt`）。
- 关键字节（SHA-256 前 16 / 大小 / mtime）：

| 文件 | SHA-256 前 16 | 大小 (B) | mtime |
|---|---|---|---|
| `web-client/src/dungeonEngine.ts` | `9c67ce04997749bf` | 279,990 | 17:06:05 |
| `web-client/src/main.ts` | `a33a9d97da8b2369` | 246,135 | 16:27:09 |
| `web-client/src/data/consumableEffect.ts` | `a30f27b058418dc9` | 17,493 | 16:28:00 |
| `web-client/src/data-pvf/combat.ts` | `45fde309daf77548` | 51,374 | 16:37:15 |
| `web-client/src/data-pvf/monsterAi.ts` | `29680106bf8aa933` | 43,587 | 16:36:48 |
| `web-client/src/data-pvf/types.ts` | `0d28b23f8e30ee20` | 9,497 | 16:44:43 |
| `web-client/src/data/battleTiming.ts` | `ed76aff4db326b99` | 32,573 | 16:53:28 |
| `web-client/src/data/physicsProfile.ts` | `486889e03941901a` | 64,629 | 16:41:12 |
| `web-client/src/pvfCatalog.ts` | `5b5852ff1c505cdf` | 125,791 | 16:46:17 |
| `web-client/scripts/audit/scan-unverified-semantics.mjs` | `4ba5544dd2221ac8` | 44,587 | 17:19:22 |
| `docs/audit/pvf-semantics-evidence.json` | `28cbf0e3bd005ebb` | 248,760 | 16:38:58 |
| `web-client/dist/index.html` | `4f6acb7c3705780f` | 5,057 | 17:31:25 |
| `web-client/dist/assets/index-BNxuSLRY.js` | `aac6e3a578518c71` | 722,966 | 17:31:25 |
| `web-client/dist/assets/index-CoKsg9pB.css` | `22f00de222a73bdf` | 5,040 | 17:31:25 |
| `web-client/dist/assets/pvfWorker-MReVFexR.js` | `4fd8c382…` | 87,347 | 17:31:25 |
| `web-client/dist/wasm/core.wasm` | `59b75e7271e1ef37` | 5,133,579 | 17:31:25 |
| `web-client/dist/wasm/wasm_exec.js` | `4703f2fb…` | 17,567 | 17:31:25 |

- **18:53:34 复核快照漂移：162/164 一致；2 个一致外文件**（均非产品路径，来源：test-engineer 在 t43 于 18:34–18:39 **补记 t71 与两处更正**，append-only，声明未改产品源码/audit/dist）：
  - `docs/test/acceptance-matrix.md`：`a0152c75…`（143,888 B，18:03:01）→ `9c511fa7…`（**148,555 B、404 行、18:39:06**，生成时间 10:39:05.590Z）；内容为 t71 口径更正 + §5.4 t71 段 + 动态标注。
  - `web-client/scripts/acceptance/render-matrix.mjs`：`385623d2…` → `c95a75de…`（94,895 B，18:38:07）。
  - 产品源码（`src/**` 62 个快照文件）、`dist/**`、`tests/**`、`scripts/audit/scan-unverified-semantics.mjs`、`docs/audit/pvf-semantics-evidence.json`、`docs/review/battle-feel/round-5.md` 全部无漂移。
- artifacts：`web-client/scripts/acceptance/artifacts/` 的 d1/room02/CE/wiring 在 **18:39:02–06 由 test-engineer 刷新**（此前 18:37 的并行重跑使 d1/room02/CE 的 test-output 与 status `outputSha256` 不一致，已重新生成自洽：d1 `checkedAt 10:39:02.365Z` passed 3/3、room02 `10:39:02.967Z` 7/7、CE `10:39:05.151Z` partial 11/15、91/91、`stale=false`、`shaMatch=true`）。我的独立复跑时点（18:35–18:37）的副本保存在 `evidence/SC/`（`d1-status.json`、`room02-status.json`、`combat-experience-status.json`），结论一致。`acceptance-report.json`（17:47:49，16/16、324/324）与 `unverified-semantics-gate-status.json`（17:47:48，3/3）未变。
- 门禁自动产物 `web-client/scripts/audit/reports/{demo-t49.json,unverified-semantics-report.json}` 被门禁运行重写后，已从 `evidence/SC/backup-audit-reports` 恢复到 17:47 原状（最终 mtime 仍 17:47:33/17:47:36）。

## 1. 结论（verdict）

**S_C verdict = pass（A12 最终字节）**。依据（全部独立重跑，不采信任何 t65/t66/t67/t68/t69/t70/t71 的自述结论）：

1. 编译（`tsc --noEmit`）、临时构建（vite，57 modules）、wasm golden（5 文件 / 1140 帧 / 0 diff，100% bit-exact）全部通过；
2. 8 套 node:test 套件 379 测试全通过（55+122+43+14+11+61+32+41），`run-acceptance.mjs` **16/16 suites、324/324 tests、failed=0、skipped=0**，`baseline.mjs --skip-browser` 5 passed / 0 failed / 2 skipped；
3. 临时构建与 tracked `dist` **6/6 文件一致**（5 文本去 CR 归一逐字节相同、core.wasm 二进制相同）；
4. 5 个独立语义/引擎探针与 1 个浏览器证据审计脚本全部通过（57/57、73/73、15/15、29/29、5/5、23/23）；
5. 门禁 G1–G4 独立复跑：default/strict exit 0（0 blocker / 0 warning / 18 info）、`--demo t49` exit 2（BLOCKED，R1+R2 双报，`[fixed]` 覆盖率 99.98%）、t55 夹具 PASS、自检 11/11；自建 fake-root 反例通过；证据表 140 条与旧 131 条 deep-equal 前缀 + 9 条 `.stk`；
6. 状态脚本：D1 passed（3/3）、ROOM-02 passed（7/7）、CE **partial 11/15**（CE-07 blocked、CE-03/04/15 partial、R2-A10 blocked）、wired 53/53、legacy 13/13、pendingStillOpen 10/10。

**如实边界**：CE 仍 partial（E-13 等 provisional，**不写「语义正确」**）；Boss 房 → 结算 → 翻牌链在浏览器**未达成**；真实 ch5 全部阻塞；round-5 与 R3 的 low 观察/遗留仍在（见 §9）。这些不构成 S_C 字节级/回归验收的阻塞，但**不得写成已完成**。

## 2. 独立重跑命令与结果（2027-01-01 18:35–18:53 +08:00；cwd 见各条）

| 命令 | 结果 | 证据（`evidence/SC/`） |
|---|---|---|
| `npx tsc --noEmit`（web-client） | exit 0，3.26 s | `tsc.log`、`tsc-exit.txt` |
| `npx vite build --outDir <SC>/build-out --emptyOutDir` | exit 0，vite 6.4.6，57 modules，`index-BNxuSLRY.js` 722.97 kB，built 1.21 s（elapsed 2.5 s） | `build.log`、`build-out/**` |
| `npm run test:wasm` | exit 0：**5 files / 1140 frames / 0 diff / 100% bit-exact** | `test-wasm.log` |
| `--test tests/battle/*.test.ts`（physics hook） | exit 0：**55/55** | `battle.log` |
| `--test tests/data-pvf/*.test.ts` | exit 0：**122/122** | `data-pvf.log` |
| `--test tests/physics/*.test.ts`（physics hook） | exit 0：**43/43** | `physics.log` |
| `--test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs` | exit 0：**14/14** | `baseline-fixtures.log` |
| `tests-integration` | exit 0：**11/11** | `integration.log` |
| `tests-protocol` | exit 0：**61/61** | `protocol.log` |
| `tests-protocol-ui` | exit 0：**32/32** | `protocol-ui.log` |
| `tests/acceptance`（acceptance hook） | exit 0：**41/41**（0.82 s） | `acceptance.log` |
| `node scripts/acceptance/run-acceptance.mjs --json <SC>/run-acceptance.json` | exit 0：**16/16 suites、324/324 tests、failed=0、skipped=0**（36.32 s）；运行前后 `scripts/acceptance/artifacts` 备份恢复一致（比较 True） | `run-acceptance.log`、`run-acceptance.json`、`acceptance-artifacts-before.txt` |
| `node scripts/baseline.mjs --skip-browser` | exit 0：**passed=5 failed=0 skipped=2**（浏览器冒烟按 `--skip-browser` 跳过） | `baseline.log`、`baseline.json` |
| `wiring-audit` `--json` | exit 0：wired **53/53**、legacy **13/13**、pendingStillOpen **10/10**（AI-08、DMG-06、SKILL-04、COMBAT-TIMING、BOX-06、RESULT-01、RESULT-05、MOVE-08、CH5、BOOMERANG） | `wiring-audit.json` |
| `d1-status --json` | exit 0：verdict **passed**（3/3） | `d1-status.json` |
| `room02-status --json` | exit 0：verdict **passed**（7/7） | `room02-status.json` |
| `combat-experience-status --json` | exit 0：verdict **partial**，**11/15**（tests 91/91） | `combat-experience-status.json` |
| `unverified-semantics-gate-status --json` | exit 0：verdict **passed**（3/3） | `unverified-semantics-gate-status.json` |
| `check-map --json` | exit 0：p0p1 112 mapped 112，missing []，extra []；statusCounts passed 44 / partial 27 / blocked 41 | `check-map.log` |
| 门禁 G1 `scan-unverified-semantics.mjs --out <SC>/gate-default.json` | **exit 0**，summary `{blockers:0, warnings:0, infos:18, consumedSemantics:75, fallbacks:127, fallbackConsumed:38, codeMagic:535, commentMagic:293, ignoredHits:341}`；evidenceFile=`docs/audit/pvf-semantics-evidence.json` | `gate-default.log/.json` |
| 门禁 G2 `--strict --out <SC>/gate-strict.json` | **exit 0** | `gate-strict.log/.json` |
| 门禁 G3 `--demo t49 --out <SC>/demo-t49.json` | **exit 2（预期 BLOCKED）**：t49 夹具 R1+R2 双报，`map.monster.fixed` unverified 覆盖率 **99.98%（16219/16222）**，禁止模式 `[restrict-movement, restrict-attack, gameplay-modifier]`；同一运行的 t55 夹具 **PASS exit 0** | `demo-t49.log/.json`、`demo-t49-exit.txt` |
| 门禁自检 `node --test scripts/audit/scan-unverified-semantics.test.mjs` | exit 0：**11/11**（15.51 s） | `gate-selftest.log` |
| 自建 fake-root：`--root %TEMP%\t72-fakeroot --files web-client/src/sample.ts` | **exit 2**：blockers=2（R1+R2）、warnings=0、infos=1、consumed=3、ignored=6 | `fakeroot.log`、`fakeroot-exit.txt`、`fakeroot/sample.ts`、`fakeroot/out.json` |
| 证据表对比（旧 131 vs 新 140） | 旧 missing 0、changed 0；**旧 131 = 新 140 按排序键 deep-equal 的精确前缀 = true**；新增 9 条全部 `stk.*`；top 字段 deep-equal 全 true | `evidence-140-vs-131.log` |
| S_C 探针 5 个 | 见 §4 | 各 `*-probe.log/.json` |
| t71 浏览器证据独立审计 `e2e-final5-audit.mjs` | exit 0：**23/23** | `e2e-final5-audit.log/.json` |
| 快照重算（164 文件） | 162/164 无漂移；2 个漂移为 t43 文档/验收脚本（§0） | 本报告 §0 |

## 3. dist 一致性（独立构建 vs tracked dist）

- `build-out` 与 `web-client/dist` 文件列表相同（6 文件）；5 个文本文件去 CR 归一后逐字节相同 = true：`index.html` 5,057 B、`assets/index-BNxuSLRY.js` 722,966 B、`assets/index-CoKsg9pB.css` 5,040 B、`assets/pvfWorker-MReVFexR.js` 87,347 B、`wasm/wasm_exec.js` 17,567 B；`wasm/core.wasm` 二进制相同 5,133,579 B。
- dist 哈希（`evidence/SC/dist-hashes.txt`）：index.html `4f6acb7c3705780f…`；index-BNxuSLRY.js `aac6e3a578518c71…`；css `22f00de222a73bdf…`；pvfWorker `4fd8c382…`；wasm_exec `4703f2fb…`；core.wasm `59b75e7271e1ef37…`。入口清单与 t71 入口资源 5 项逐项 SHA 相同（见 §7）。

## 4. 语义/引擎探针（`web-client/scripts/verify-integration/`，自建断言，不复制 tests/ 的断言；运行均 exit 0）

| 探针 | 结果 | 覆盖与要点 |
|---|---|---|
| `battle-feel-probe.ts` | **57/57** | A-05 更新：`hitPoint = !attackDidHit && elapsed >= windupMs` 不再要求 `stateMs < windupMs`；B11b 期望 true、新增 B11c 已命中→false、B11d 大步长 dt=1000→true、B11e 逐 tick 命中恰 1 次、B11f 冻结 40 tick 解冻首 tick→true。更新前 52/53 留档 `battle-feel-probe-before.log`（失配项即 B11b，属探针旧期望） |
| `sc-data-probe.ts` | **73/73** | A-02（背击 unverified → `critRateUsed .28`、`critRateSource main`、告警 + `ext:combat.crit.backAttackRate.keepMainRate`；显式 `backAttackCritRate` 生效；profile verified 采用；默认主暴击 .28）、A-03（`HP MAX` 默认 ignore：带 70 与不带同 HP 190，告警 `ext:monster.damage.hpMaxMultiplierIgnored`；`percent-of-base` 才启用；role=3 boss HP 721，比值 3.795≈3.8；role=4 非协议值不判 boss）、A-05（attackAni 520/首框 240 @400‰ → windup 600 / total 1300、timingSource ani；无框 total/2=260 + aniHitFallbackHalfTotal；@1000‰ 240/520；逐 tick 命中 1 次；冻结后 true；已命中 false）、A-06（默认 120 且告警 aniScale/aniReachCandidate；verified 1.25→150 无 aniScale；provisional 2×60=120；61×1.25→76）、A-08（row 存在仍告警 levelInfoRow；row=null 回退 1/0）、A-09（2 值插值 300 + twoValueInterpolation；maxLevel 缺 → 第 1 值 100 + maxLevelMissing；1/3 值无告警；casting base 600/400）、A-11（down→down；damage/damage except human/none→damage1；缺失回退+告警；override 生效）、A-12（60 uncertain → 199/400/2010 且告警；80 certain → 250/1600「已校准」；未传为「未提供」+uncertain）、B-01（decide 默认 dx5/dy3.25/moveYScale .65、stopDx12/stopDy6；profile yScale .3 → dy 1.5 且 fb 不含 yScale；attack 分支无 move 字段）、B-02/B-03（`collectLineAProvisionalItems(DEFAULT).length=21`；`loadPhysicsProfileDetailed('ch12').warnings` 21 条 t65/B-02-B-03）、B-05（默认 7 键 8000/.24/12/3500/2400/1.26/35000，warnings 7；profile.statusEffects 覆盖生效）、B-09（默认 42/fallback/告警 `ext:player.melee.verticalTolerancePx`；explicit 30 无告警；verified 60 无告警；halfDepth 39/27/39）、B-10（[2,5] 帧窗 2/5 true、1/6 false；[3,4] 生效；默认框值）、B-18（greedCharToMask A{0,true}/P{15,true}/Z{0,false}/空 false；decode 1×1 取首字符 P→15、A→0；'Z'→0 + invalidChar 诊断 + warnings≥2；缺格 missingCell；'ABCD'→[[0,2]]）、B-19（全缺省 36/45000/500/300/1500/300、warnings12、fb6、diag6、default；全越界 20/15000/100/80/400/120、clamped6；正常 0 告警；仅 width=40 得 10 warnings）、E-13/B-06（%50/50 → hpRate500/mpRate500/pctOfMax true，heal 2500/1000、source pvf、warnings1 含 `ext:consumable.recovery.pctOfMax`；+950 → heal950、warnings1 含 auxIgnored；合成 aux2000/party + mp-1100 → heal 3670/-1100、mpAfter0、warnings3 含 aux(2000)/target=party；{} → 0 restore 0 warnings、source pvf；null → 35% 1750/350 告警 fallbackRate35；仅 hpRate500 无诊断位仍 1 条 % 告警；ack ok=false applied false 原值 count 不变；ack ok=true mpFlat34 → MP 44、count0、healMp34）、BF-R4-04（仅 MP 变时 mpMax200 目标 134 → changed true、floatHp0、floatMp34；applied false → changed false、原值；满血 changed false；缺口 10 → floatHp100）、BF-R4-05（`ResolvedReach.source` 联合仅 ani/profile/fallback，无旧 `atk.hitInfo` 成员；仅诊断兼容保留 + @deprecated；dungeonEngine 无 `atkHitInfoReachCandidate(` 调用；combat fallback 键标注「仅诊断兼容」；hitInfo [90,30]/[200,1]/[-1,-1] 均 reach 72 fallback、fb 不含旧键、告警含忽略） |
| `sc-engine-probe.ts` | **15/15** | A-01（Boss 房 (1,2) 末位普通怪 role=0 → LiveMonster.role=0、HP 190（普通）；role=3 → role=4、HP 721=computeMonsterMaxHp(role=3) > 普通）、B-01（引擎默认一步怪 (100,250)→玩家 (500,300)：dx 5、dy 3.25，与 decide 同参完全一致；profile yScale=.3 → dx 5、dy 1.5 一致；aiChasing true、aiDestX 500/16、aiThinkMs 0、aiDestMs 0；告警含 `[t66]…占位节拍`）、A-14（玩家在右 5 tick：x 递增 105..125；切到左侧远处 px=16（|dx|=109>reach 72）后 5 tick：125→100，每次 -5，不追旧目的地 700、无冻结；ai* 快照仅诊断：aiDestX=16、aiThinkMs 0、aiDestMs 0、aiChasing true；源码 advanceMonsterIntentTimers/monsterChaseStep 仅 import 0 调用）、B-04（physAtk=magAtk=10、Lv60 普攻 melee.damage ≈9 = composeBasicAttackDamageTs(10,1,damageBonus)，远小于旧下限 45+18×60=1125 → 自造下限已移除、不托底；告警 t66:attack-floor-removed；源码无 45+18Lv/65+22Lv，`baseAtk/rawAtk=Math.max(physAtk,magAtk)`，else 走 resolveSkillMultiplierFromLevelInfo(null)+t66:B04-skill-fallback）、A-11（怪物命中 |dy|=20 玩家 HP 实降；pMotion=damage1；告警含 `[t66/A-11]`）、R5-02 观察（构造器传 profile → lineA t65/B-02-B-03 告警未输出=false；调 setPhysicsProfile 后 21 条；loadPhysicsProfileDetailed('ch12').warnings 21 条） |
| `d1-revisit-probe.ts` | **29/29** | 0:29 重访 8 字节 `0100393000000000`（x=1,y=0,seed=12345,hell=0,mode=0）：首访/重访解码与 padding 语义（详见既有 S_B 段与 `d1-revisit-probe.log`） |
| `battle-engine-probe.ts` | **5/5** | 越界 `.map` 出生点 (999,60) 不 clamp（仅告警）、`[fixed]` 传播 true/false、loadCalls=[3]、1:40 下行 |
| `e2e-final5-audit.mjs` | **23/23** | 见 §7 |

## 5. A/B/E 逐项复核（相对 t57 审计的 A/B/E 项；以探针/源码只读/测试输出为准，不采信报告自述）

### 5.1 本轮独立复核成立的项

- **A-01**（Boss 仅 `role===3` 且 HP 同源）：`dungeonEngine.ts` `isBoss = sp.role===3`、`computeMonsterMaxHp(… isBoss?3:sp.role …)`、`role: isBoss?4:sp.role`；引擎探针 Lv1/diff0：普通 190，role=3 boss 721 倍乘生效；Boss 房末位非 Boss 不托底。
- **A-02**：背击 unverified 不替换主暴击率（critRateUsed .28、source main、fb key），显式/verified 覆盖生效。
- **A-03**：默认 ignore（不带/带 HP MAX 70 同 190，告警+登记），显式 percent-of-base 才启用。
- **A-04**：`.atk [hit info]` 仅诊断，不作为 reach 候选（探针；BF-R4-05 同证）。
- **A-05**：attackAni 时序（ani 源）、windup 判定不再要求 `stateMs<windup`、逐 tick 恰一次（大步长/冻结场景覆盖）。
- **A-06**：ani 远端候选默认 120 + provisional 告警/登记；verified 1.25 → 150；provisional 2×60。
- **A-08**：level info 行存在仍告警；row 缺失回退 1/0。
- **A-09**：2 值序列 maxLevel 缺失回退第 1 值 + 告警（不再默认 2 插值）；有 maxLevel 线性插值 + provisional 登记；技能施放基值同样。
- **A-11**：`PLAYER_HURT_MOTION_DEFAULT` 映射 + 缺失回退 + override；引擎命中有告警。
- **A-12**：hitStopRaw uncertain → 199/400/2010 + A-12 告警；certain 80 → 250/1600「已校准」；未传「未提供」。
- **A-14**：引擎每 tick 按 decision.action；无旧目的地冻结；dead import 仅存 import 行（R5-01 low）。
- **B-01**：decide 默认/覆盖与引擎意图块同源（dx5/dy3.25 与 yScale .3→dy1.5 两项完全一致）。
- **B-02/B-03**：lineA provisional 21 项；`loadPhysicsProfileDetailed('ch12')` 21 条告警（可达性口径见 SC-01/§9）。
- **B-04**：去自造下限；普攻/技能不托底；告警。
- **B-05**（仍 provisional）：7 键缺省与 profile 覆盖生效（回退表仍在 dungeonEngine，见 SC-04）。
- **B-06/E-13**：PVF 恢复公式按数值应用；`%`/aux/party 行为数值不变但显式 provisional 告警（不写语义正确）；null 回退 35%；ack 写回门控（only applied、仅正向变化飘字）。
- **B-07/B-08**（登记/告警已落地，数值未数据化 → CE-03 partial）：`applyHitboxDamage(` 调用 **15 处**、`maxHoldMs` 字面量赋值 **15 处**，`t66:skill-rect:` **15 处**、`t66:skill-hold:` **15 处** warnOnce（grep 只读核对：dungeonEngine.ts；数值与实现未改，仍硬编码）。
- **B-09/B-10**：近战 Y 容差默认 42+fallback 告警、explicit/verified 无告警；帧窗 [2,5] 可 profile 覆盖。
- **B-18/B-19**：greed 掩码解码（A→0、P→15、非法/缺格显式诊断+告警，每格取首字符）；mobDefaults 缺省/越界/部分缺失告警与 fb 计数。
- **t68 BF-R4-01/04/05/06**：%/+ /aux/party 三类 provisional 告警与回退登记齐备；写回门控/飘字仅正向；A-04 清理（无旧 union 成员、无生产调用、仅诊断兼容）；文档 15 处为 t68 自述，本轮未逐行复核（如实）。

### 5.2 未做/未独立复验（如实，不写通过）

- **B-11/B-12/B-13**（20+ 技能倍率、连发/弹量/反冲/浮空/爆炸运行参、枪手子弹 speed/range/pierce 等）未数据化，本轮未复验（仍待办）。
- **E-06/B-21**（`.atk → computeDamage`/attackType/element/active status；damageRoll）未做。
- **A-07/A-10/A-13**、**B-14..B-17/B-20/B-22**、**E-01..E-05/E-07..E-14** 未在 S_C 逐项独立复验（沿用 round-5 的未做/残留口径；本报告不声称验证）。
- **Boss 房 → 0:35 → 0:72/0:73 → 0:74 → 0:34/1:49** 未达成（§7）；**ROOM-05 blocked、RESULT-01/RESULT-03/ROOM-06 partial** 不变。
- **真实 ch5（A5）**：`game-files/client` 不存在、`web-client/src/ch5` 不存在 → A5 各项阻塞；未把 A12/pvf-only 当 ch5。
- CE-03/04/15 partial、CE-07 blocked（.ai 状态机未接）；R2-A10 blocked、BOX-03 partial（无浮空怪 golden 场景）。

## 6. 门禁 G1–G4 与证据表独立复核

- **G1 默认**：exit 0；`blockers 0 / warnings 0 / infos 18`；`consumedSemantics 75`、`fallbacks 127`、`fallbackConsumed 38`、`codeMagic 535`、`commentMagic 293`、`ignoredHits 341`；evidenceFile 指向 `docs/audit/pvf-semantics-evidence.json`（门禁的自动产物 `reports/**` 已从备份恢复，见 §0）。**G2 strict** exit 0（0/0/18）。
- **ignoredHits 341 构成**（不是白名单，是语法/上下文判定；仍需在交付口径中写明）：非读取出现（对象属性键/类型位置/类型断言/泛型/profile 配置链/内置成员同名）**70**、字符串字面量命中 **229**、import/export 语句 TS 关键字 **35**、TS 关键字 **6**、`.stk` 条目：不在证据 web.parse/web.consume 文件范围内 **1**。bySemantic 前几：map.passive_object 125、map.type 41、dgn.size 32、skl.cool_time 11、mob.sight 8、stk.hp_recovery 8、stk.mp_recovery 8、mob.cooltime 7、mob.warlike 7、mob.vision 7、map.monster.fixed 6、skl.level_info 6、mob.attack_info 6。
- **G3 demo t49**：exit 2；`map.monster.fixed`（[fixed]）以 `state='stay'` 为 restrictive token 触发 **R1-unverified-used-as-behavior + R2-high-frequency-marker-restricts-gameplay**；覆盖率 **99.98%（16219/16222）≥90%**；同时运行内 t55 夹具 PASS（exit 0）。`--demo` 未阻断门禁（t49 是刻意 BLOCKED 反例）。
- **G4 自检**：`node --test scripts/audit/scan-unverified-semantics.test.mjs` → **11/11** exit 0。
- **自建 fake-root**（`%TEMP%\t72-fakeroot`，证据表副本 + 自写 `sample.ts`，与 t70 无关）：exit 2，`blockers=2（R1+R2 @ sample.ts:17）`、warnings=0、infos=1、consumed=3（fixed:restrictive、fixed:diagnostic、sight:read）、ignored=6（非读取 2 个 dgn.size、字符串 2 个、import 关键字 1 个、`.stk` 范围外 1 个）。`import type`/字符串路径/`{size:11}` 对象键/`mob.size.length` 被 ignored；`m.fixed===true` 仅诊断；`const s=m.sight` 记为 read。**同时独立复现 R5-04 盲区**：`pm.usableJobs` 的真实读取被归入 ignored「`.stk` 条目：不在证据 web.parse/web.consume 文件范围内」→ 范围外文件读取不报（低风险观察，见 SC-02）。
- **证据表**：新 140 条 = 旧 131 条精确前缀（排序键 deep-equal true），新增 9 条全为 `stk.*`：hp_recovery/mp_recovery/cool_time/cooltime_group/usable_job/stack_limit/minimum_level/stackable_type = **provisional**，usable_period = **unverified**；等级分布 verified 79 / provisional 30 / unverified 19 / unknown 12；domain 13 个（新增 `.stk` 9）；`schemaVersion/task/author/date/pvf/gradeDefinitions/highRiskTop/provisionalFallbacks/profile` deep-equal 全 true。旧表对比文件取自 t69 审计原表 `%TEMP%\t69_audit\orig\pvf-semantics-evidence.json`。

## 7. t71 浏览器证据独立审计（`analysis/e2e-final5/**`；`e2e-final5-audit.mjs`，23/23 PASS，exit 0）

不采信 t71 的自述摘要，脚本自 `ws-full.jsonl` 用 base64 独立切帧 + 去模糊（`((x>>2)|(x<<6))^0xB5`），自算 dist/入口 SHA-256，并与服务端日志/截图核对：

- **入口字节**：5 个 `entry.resource` HTTP 200、SHA=dist 逐项一致（index.html 5,057 / css 5,040 / index-BNxuSLRY.js 722,966 / wasm_exec.js 17,567 / core.wasm 5,133,579）；`assets-hash-check.txt` 的 pvfWorker HTTP 补核 hash 与 dist 一致。
- **monitor**：`events.jsonl` 203 条、以 `monitor.start` 开始；`consoleErrors=0 / exceptions=0 / logErrors=0 / failedRequests=0 / httpErrors=0`（无 error/assert 事件）；`console.warn` 103 条，其中 **[t66/A-11]=1、[t65/A-12]=1、[t62]=2**（PVF 限制/冷却诊断 + 固定值 aux provisional 登记，无 %/target 告警）。
- **WS 计数（独立切帧）**：共 **111 帧**（sent 37 帧 + recv 74 帧），**0 malformed**，另有 **4 条网关短消息**（total=0）单独归类。`ws.sent`：1:42×**8**、1:40×**3**、1:48×**2**、1:47×**1**、1:37×17 等。`ws.recv`：0:29×**3**、1:47×**1**、1:48×2、1:40×3、0:37×8、0:38×8；**0:32 = 0**（无角色状态帧）。
- **0:29 三帧**：首访 (1,0) 73B mode=1 mapId=4 mobCnt=4；首访 (0,0) 73B mode=1 mapId=3 mobCnt=4；重访 (1,0) **12B wire → 8B body `0100393000000000`**（x=1,y=0,seed=12345,hell=0,mode=0）+ 4 字节尾零（notifyPadding）。
- **消耗品 1:47**：`ws.sent` 22B（`2027-01-01T10:17:19.907Z`）→ `ws.recv` 4B（`10:17:19.949Z`），**往返 42 ms**；界面：HP 24335/28350 不变、MP 16116/16150 → 16150/16150（**+34 回满**）、第 1 格绿色叶子图标→空；`0013_00540ms` 首次出现 +34 飘字（keyDown 后约 114 ms），0010/0011/0012 无飘字图标仍在 → 与 ack 后应用/扣道具一致，但**不能严格证明 ack 前零预加**；未见 35% 预加。
- **X/Z**：X（t71-x1，91 帧）在 (1,0) 面朝左怪 → `ws.sent 1:42` 0→4，recv 1:42/0:38/0:37 各 8；Z（t71-z2，在 (0,0)，99 帧）→ `ws.sent 1:42` 4→8；t71-z1 在已清房空放仍为 4。
- **受击/怪物移动**：站立 14 帧/0.34–14.18 s 首帧贴身；多帧 -17、HP 实降 26395→24335/28350（step-09）；A-11 分支告警 1 次；动作帧仅弱证据（`0011_00455ms` 头顶 -17、`0013_00521ms` 受击姿态、`0016_00629ms` 恢复）；**damage1 命名/硬直时长/击退/650ms 无敌未确证**（0:32=0）。
- **换房/重访**：`server.log` `MOVE_MAP -> 0 0 mapId 3`、`MOVE_MAP -> 1 0 mapId 4 revisit true`；无 `DIE_MONSTER`（击杀以 1:42 上行 ×8 + 0:37/0:38 各 8 + 画面怪物消失为证）；不卡加载。
- **Boss 结算链未达成**：0:35=0、0:34=0、0:72=0、0:73=0、0:74=0、1:49=0；服务端日志无 `CLEAR_REWARD`/结算/翻牌行。**A-01 未在浏览器触发验证**。
- **文件存在**：23 个关键截图/帧存在（含 `step-09-charinfo-after-hits.png`、`step-22/23-hp-*-consume.png`、`t71-hurt-idle/0011_00455ms.jpg` 等）；帧目录非空：observe 24、t71-consume 95、t71-hurt-idle 75、t71-x1 91、t71-z1 85、t71-z2 99 张（不含 frames.json/zoom png）；**t71-z1 目录下不存在 `0016_00710ms.jpg`（该帧属 t71-z2），不引用**。

## 8. 验收状态（当前 artifacts，18:39 刷新后）

- **ROOM-02**：`passed 7/7`；`D1`：`passed 3/3`（e2e-run2 真实产物 + sha 一致）；`check-map` p0p1 112/112 mapped、missing []、extra []；状态计数 passed 44 / partial 27 / blocked 41。
- **CE（战斗体验）**：**verdict=partial，11/15**（CE-01/02/05/06/08/09/10/11/12/13/14 passed；**CE-03 partial、CE-04 partial、CE-07 blocked、CE-15 partial**）；`tests 91/91`、`stale=false`、`shaMatch=true`；**R2-A10 blocked**（无浮空怪 golden 场景，BOX-03 不视为已覆盖）。
- **wiring-audit**：wired 53/53、legacy 13/13、**pendingStillOpen 10/10**。
- **unverified-semantics-gate-status**：passed 3/3（G1 strict exit 0 且 0/0/18；G2 demo t49 BLOCKED R1+R2 + t55 PASS；G3 自检 11/11）。
- 验收矩阵：`docs/test/acceptance-matrix.md`（18:39:06，404 行、148,555 B；生成 10:39:05.590Z）——含有 t71 两处更正（快捷键编号≠数量；ack 前瞬态口径）与未达成项；本轮报告口径与之一致。

## 9. 未达成 / 遗留（如实；不得写成已完成）

1. **Boss 房 (1,2) → 0:35 → 0:72/0:73 → 0:74 → 0:34/1:49 未达成**（无帧、无结算/翻牌截图）；ROOM-05 blocked、RESULT-01/RESULT-03/ROOM-06 partial 保持。
2. **A-11**：分支已触发（warn 1 次），动作帧仅弱证据；damage1 命名/硬直/击退/650ms 无敌未逐帧确证；**0:32 帧 = 0**；协议 UI 未做。
3. **真实 ch5（A5）全部阻塞**：`game-files/client` 不存在、`web-client/src/ch5` 不存在；t23 failed，t24/t25/t29/t30/t31/t32 未执行/未通过；未把 A12 当 ch5。
4. **未做/未数据化项**：B-11/B-12/B-13、E-06/B-21、A-07/A-10/A-13、B-14..B-17/B-20/B-22、E-01..E-05/E-07..E-14（本轮未独立复验，沿用 round-5 口径）；CE-03/04/15 partial、CE-07 blocked、R2-A10 blocked、BOX-03 partial。
5. **round-5 的 6 条 low 观察现状**（不阻断；本轮独立复现了其中 4 条、核实 1 条已关闭）：
   - **SC-01（R5-02，low）**：`warnLineAProvisional` 只在 `setPhysicsProfile` 触发；构造器传 profile 时 lineA 告警未输出（`sc-engine-probe` R5-02：false→true→21 条）；`loadPhysicsProfileDetailed('ch12').warnings` 21 条；按源码 `main.ts:516` 逐条 `console.warn` 仍保证可见。
   - **SC-02（R5-04，low）**：门禁 `.stk` 匹配按证据 `web.parse/web.consume` 文件范围限定 → 范围外文件（如 `pm.usableJobs`）的真实读取被归 ignored（fake-root 独立复现），不会报警告。
   - **SC-03（R5-01 + R3-02，low）**：`dungeonEngine.ts:39/46` `advanceMonsterIntentTimers`/`monsterChaseStep` 仅 import 无调用（死 import，tsc 未启用 noUnusedLocals）；`:3022` 注释仍 `isWindmill?440:320`（R3-02 残留）。
   - **SC-04（R5-03，low）**：B-05 的 7 键回退表仍在 `dungeonEngine.ts:317-325` 内，不在 `combat.ts PROVISIONAL_FALLBACKS`/证据表（证据表无 `statusEffects|miracleVision` 命中；门禁 fallbacks 127 不覆盖这 7 键）。
   - **SC-05（R5-05，low，未独立复验）**：`windowContext` 的 diag token 窗口 `ln-2..ln+7` 跨函数，理论上可把邻近函数的 `console.warn(e.fixed)` 当作诊断上下文；本轮未构造复现（如实）。
   - **R5-06（已关闭）**：CE-07 口径已统一为 **blocked**（当前 CE 脚本/矩阵/artifacts 一致）。

## 10. 诚实口径

- 本报告所有命令均在快照时点后于本机独立重跑（18:35–18:53 +08:00），证据在 `evidence/SC/`；对 **18:35:27 之后**由 test-engineer（t43）在 18:34–18:39 追加的两处文档/验收脚本漂移与 18:39 artifacts 刷新，已在 §0 明确披露，产品字节不受影响。
- 未修改任何产品源码/测试/dist/audit/test 文档；未重编 Go/Java；未重启服务；浏览器证据为对 `analysis/e2e-final5/**` 的**离线独立审计**（未在 S_C 再开浏览器，t71 已在最终 dist 上完成本轮浏览器实测）。
- 明确不做的事：不把 provisional 写成 PC 实证；不把 Boss 结算/翻牌写成通过；不把 A12 当 ch5；不把 S_B（旧字节）结论回改。
- 后续：t43 待 S_C verdict 后按最终字节补记；本报告为 S_C 的独立结论。

## 11. 证据索引

- 快照：`evidence/SC/snapshot-SC.txt`、`evidence/SC/snapshot-SC-hashes.txt`
- 重跑：`evidence/SC/{tsc,build,test-wasm,battle,data-pvf,physics,baseline-fixtures,integration,protocol,protocol-ui,acceptance,baseline,run-acceptance,wiring-audit,d1-status,room02-status,combat-experience-status,unverified-semantics-gate-status,check-map}.log` 与各 `*-exit.txt`；`run-acceptance.json`、`baseline.json`
- 探针：`evidence/SC/{battle-feel-probe,sc-data-probe,sc-engine-probe,d1-revisit-probe,battle-engine-probe,e2e-final5-audit}.{log,json}`；`battle-feel-probe-before.{log,json}`
- 门禁：`evidence/SC/{gate-default,gate-strict,demo-t49}.json`、`gate-selftest.log`、`fakeroot.log`、`fakeroot/out.json`、`fakeroot/sample.ts`、`evidence-140-vs-131.log`、`backup-audit-reports/**`
- dist：`evidence/SC/build-out/**`、`evidence/SC/dist-hashes.txt`
- 独立审计脚本：`web-client/scripts/verify-integration/{battle-feel-probe.ts,d1-revisit-probe.ts,battle-engine-probe.ts,sc-data-probe.ts,sc-engine-probe.ts,e2e-final5-audit.mjs}`（自建 `ts-resolve-hook`）
- 浏览器证据：`analysis/e2e-final5/**`；t71 README 为自述，本报告以 `e2e-final5-audit.json` 为准。
