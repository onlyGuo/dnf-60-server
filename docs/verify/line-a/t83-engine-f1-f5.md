# t83 验证记录（round-7 复审引擎层修复：F1 阻断 + F5 文案）

- 任务：t83（web-engineer-1；attempt_id `923270b7-c1ef-4ff2-a3a9-5484c2323964`），无依赖；与 t84（web-engineer-2，physicsProfile/types）、t85（architect，行为门禁模型）、t86（reverse-ai，F3 证据表）并行。
- 来源：`docs/review/battle-feel/round-7.md`（t81，21:43；verdict `needs_revision`；318 行）F1（high，阻断）+ F5（low）。F2/F6/F7→t84，F3→t86，F4→t85。
- 写范围（实际改动）：`web-client/src/dungeonEngine.ts`、`web-client/tests/battle/t80-engine-audit.test.ts`、`docs/verify/line-a/t80-engine-audit.md`（§4 更正 + §1 注记 + §8 遗留）、`docs/impl/{battle-feel,line-a-physics}.md`（SA2-06 表述更正）、本文件。
- 未改：`monsterAi.ts`（t80 已做、intact）、`physicsProfile.ts`/`types.ts`（t84）、`scripts/audit/**`（t85/t76）、`scripts/acceptance/**`/`tests/acceptance/**`/`docs/test/acceptance-matrix.md`（test-engineer）、`combat.ts`/`mobDefaults.ts`/`sklParser.ts`、Java/game-files、tracked `dist/`。

## 1. 快照（2027-01-01 21:57，cwd=仓库根）

| 文件 | 字节 | 修改时间 | sha256 |
|---|---|---|---|
| `web-client/src/dungeonEngine.ts` | 294,186 | 21:50:09 | `fab6b4b29a7e102c6c1fbf4e1a1e85ffa3cbef87d7482d07701fe28c77b9cf3f` |
| `web-client/tests/battle/t80-engine-audit.test.ts` | 25,178 | 21:49:47 | `6ffc25a1731b0225b33612c78f402fc4d213b1b2199815c49c15917fa91cffc5` |
| `docs/verify/line-a/t80-engine-audit.md` | 24,768 | 21:56:55 | `1cac50bf0bdb8a9b42763a5a19b7808d7704cfcfb8a0912f418270081fa7503d` |
| `docs/impl/battle-feel.md` | 82,199 | 21:57:09 | `2decd311312390a7e11c74597387ae24e7df2e09cab5ebdb1da0a6d5578caad1` |
| `docs/impl/line-a-physics.md` | 87,985 | 21:57:10 | `73cb477739cc1a76c9de0b025e932676f252ebf2ad248f6009eab8f93b31d145` |

并行快照（非 t83 改动）：`src/data/physicsProfile.ts` 67,267 B 21:56:02 `fd91152e…`（t84 已落地 `LineAExtras.hitRecoveryPolicy?: 'pc-evidence'|'web-formula'`、`pushAsidePolicy?: 'reaction'|'legacy-go-times-3.6'`，与 t83 读取字段一致）；`src/data-pvf/monsterAi.ts` 56,611 B 20:47:54（t80 intact）；`src/main.ts` 246,856 B 20:38:49（t80 intact）。tracked dist `index-vxsm0Qsx.js` 734,855 B 21:10:12（未重建，待 captain）。

## 2. F1（high，阻断）：默认恢复 reaction 初速 800/400，pushAside×3.6 改 opt-in

**round-7 判定**：t80 的 `resolveT80MonsterKnockbackSpeed` 默认分支（未设 `lineA.pushAsidePolicy`）对 `knockbackX>0` 返回 `|kb|×3.6`，直接 `mob.vx = dir*hitSpeedUsed`、accel 按新速重算 → 把**已实证的 reaction 初速 800/400**（t1 §5.2 sub_5062F0 class 1/2；同文件子弹注释「`[push aside]` 不参与 sub_5062F0 初速」；`line-a-physics.md:15`「旧 Go pushAside×3.6 … 全部作废」；当前 Go `sim.go` 用 hit.Speed 800/400、`data.go:48` 仅字段）替换为未实证公式；属 R9「即使有 warnings/fallbackUsed/登记也不得放行」。实测：剑士 attack1.atk 真实 `push aside=30` → vx 108（0.135×，慢 7.4×）。

**修复**（`dungeonEngine.ts` L485 `T80_PUSH_ASIDE_FALLBACKS`、L509 `resolveT80MonsterKnockbackSpeed`、L522 `optIn`、L528 `if (!optIn)`、L535-544 默认告警、L550-553 opt-in、消费点 L4820 `const kbSpeed = …`、L4828-4850 受击块）：
- **默认（未设 / `'reaction'`）不消费 knockbackX**：`speed = reactionSpeed`（computeHitReaction 已证初速 800/400）；delay 199ms（hitRecovery 不参与不变）；accel 按最终 speed/delay 同式 → 默认与旧实现完全一致（800/199 → −4020；down 400/199 → −2010）。
  - `kb>0` → 仅诊断告警「`knockbackX=${kb} 未消费（默认 reaction；opt-in profile.lineA.pushAsidePolicy='legacy-go-times-3.6' 才用 legacy-go ×3.6）；保持已实证的 reaction 原速 …`」+ `fallbackUsed` 登记 `ext:t80.pushAside.reactionDefault`；
  - `kb=0/缺失/非有限` → 告警「`knockbackX=0/缺失（非有限亦按缺失）→ 不改变初速，回退 reaction 原速 …`」；
  - `kb<0` → 见 F5。
- **仅显式 opt-in `lineA.pushAsidePolicy='legacy-go-times-3.6'`（同义别名 `'web-go-times-3.6'`）**：`kb>0` → `speed=|kb|×3.6`（旧 Go 近似 provisional/未实证），告警含 `policy=legacy-go-times-3.6 显式 opt-in … provisional … 登记 T80_PUSH_ASIDE_FALLBACKS.speedPerUnit=3.6 + fallbackUsed ext:t80.pushAside.legacyGoTimes3_6`，登记 `ext:t80.pushAside.legacyGoTimes3_6`；`kb=0/缺失` → 回退 reaction 原速；`kb<0` → 回退 reaction 原速 + 登记待校准（不取绝对值）。
- `T80_PUSH_ASIDE_FALLBACKS = { speedPerUnit: 3.6, defaultPolicy: 'reaction', optInPolicy: 'legacy-go-times-3.6', source, note }`：3.6 为 **opt-in 说明**（默认不采用）；JSDoc 写明「默认不消费、×3.6 未实证仅 opt-in」。
- 同步矛盾注释：引擎子弹击退注释（L2467-2469）改为「默认不参与 sub_5062F0 初速，Go 同；t83/round-7 F1：仅 profile 显式 `lineA.pushAsidePolicy='legacy-go-times-3.6'` 才用旧 Go 近似 |pushAside|×3.6，默认保持 reaction 初速」；消费点注释（L4811-4814）写明当前口径。
- 与 t84 统一命名：`physicsProfile.ts` 的 `LineAExtras.pushAsidePolicy?: 'reaction' | 'legacy-go-times-3.6'`（t84 已落地，默认 `'reaction'`；引擎侧未设/非法同样按 `'reaction'`）。

**before/after（真实 `damageSingleMonster`，reaction=damage；首 tick 位移 = vx×(1000/60)/1000）**：

| knockbackX | t80（F1 判错） | t83 默认 | t83 opt-in `legacy-go-times-3.6` |
|---|---|---|---|
| 0 | 800 / −4020 / 13.333px | 800 / −4020 / 13.333px | 800 |
| 30（剑士 attack1.atk 实测） | **108 / −542 / 1.8px（慢 7.4×）** | **800 / −4020 / 13.333px** | 108 / −542 / 1.8px |
| 100（goblin attack1.atk） | 360 / −1809 | **800 / −4020** | 360 / −1809 |
| 450（p90） | 1620 / −8140 | **800 / −4020** | 1620 / −8140 |
| 7100（max） | **25560 / −128442 / 426px** | **800 / −4020 / 13.333px** | 25560 / −128442 |
| down kb=30 | 108 | **400 / −2010 / 6.667px** | 108 / −542 |
| down kb=0 | 400 | 400 | 400 |
| 缺失 | 800 | 800（文案「0/缺失」） | 800 |

- 硬直始终 199ms（kb 不影响 delay）。
- 旧 Go 口径复核：`core/sim/sim.go` `applyPlayerHit` 用 `hit.Speed`（800/400），`data.go:48` 仅 `PushAside` 字段、无 ×3.6 消费 → 与默认口径一致。

## 3. F5（low）：负值文案与 0/缺失区分

- 现状（t80）：`kb<0`（真实 48 个，min −850）落入「0/缺失」分支，文案写「`knockbackX=−850（0/缺失）→ 不改变初速`」与事实不符。
- t83 修复：`kb===0 || !Number.isFinite(kb)` → 「`knockbackX=0/缺失（非有限亦按缺失）→ 不改变初速，回退 reaction 原速 …`」；`kb<0` → 「`knockbackX=${kb} 为负值（语义未评估）→ 不改变初速，回退 reaction 原速 ${reactionSpeed} px/s，登记待校准（F5；policy=reaction 默认 [或 opt-in policy]；登记 ext:t80.pushAside.negativeUnresolved）`」+ `fallbackUsed` 登记 `ext:t80.pushAside.negativeUnresolved`；默认（reaction）下 `kb>0` 提示「未消费（默认 reaction；opt-in 才用 legacy-go ×3.6）」（见 §2）。三类文案互斥、均不含错误的「0/缺失」字样。
- 真实负值样本（round-7 扫描 `analysis/pvf/scripts/atk.json` 3570 文件/2915 命中，<0 共 48）：−5×33、−100×3、−850×2、−500×2、−400×2，其余为少数其他负值；min −850。负值语义（反向推？）未评估 → 一律回退 reaction 原速并登记待校准，不取绝对值、不按 ×3.6。

## 4. 测试更新（`tests/battle/t80-engine-audit.test.ts`）

- 头部注释 SA2-06 行改为 t83 口径（默认不消费；opt-in 才 ×3.6；负值文案区分）。
- `T80-SA2-06` 整段重写（t83）：纯函数默认 kb=0/30/100/450/7100 → speed 800（down 400）、pushApplied=false、policy='reaction'、kb>0 告警「未消费（默认 reaction；opt-in …）」+ `fallbackUsed` 含 `ext:t80.pushAside.reactionDefault`、kb=0/缺失文案「0/缺失」；负值 −850 文案「负值（语义未评估）… 登记待校准」且不含「0/缺失」+ 登记 `ext:t80.pushAside.negativeUnresolved`；opt-in `'legacy-go-times-3.6'` → 30→108、100→360、450→1620、7100→25560、kb=0→800、负值→800（仍回退），告警含 `legacy-go-times-3.6`/`provisional`，`fallbackUsed` 含 `ext:t80.pushAside.legacyGoTimes3_6`；别名 `'web-go-times-3.6'`→360。
- 引擎行为（默认）：kb=0/30/100/450/7100 → vx 800、accel −4020、hitstun 199ms；kb=30 首 tick 位移 13.333px（旧 t80 为 1.8px）；down kb=0/30/100 → vx 400、accel −2010、state down；kb=−850 → vx 800，告警含「负值（语义未评估）」且不含「0/缺失」；kb=30 告警含「未消费」；登记键 `ext:t80.pushAside.reactionDefault` 在告警中可见。
- 引擎行为（opt-in）：30→108/−542、100→360/−1809、450→1620/−8140、7100→25560/−128442、down kb=30→108、kb=0→800；告警含 `legacy-go-times-3.6` + `显式 opt-in` + `ext:t80.pushAside.legacyGoTimes3_6`。
- 源码断言：`const optIn = policyRaw === 'legacy-go-times-3.6' || policyRaw === 'web-go-times-3.6'`、`if (!optIn) {`、默认分支返回 `{ speed: input.reactionSpeed, pushApplied: false, policy, warnings, fallbackUsed }`、告警文案「未消费（默认 reaction；opt-in profile.lineA.pushAsidePolicy=」、「为负值（语义未评估）」、子弹注释含「默认不参与 sub_5062F0 初速」与 `lineA.pushAsidePolicy='legacy-go-times-3.6' 才用旧 Go 近似 |pushAside|×3.6`；`damageSingleMonster` 函数体引用 `resolveT80MonsterKnockbackSpeed`（传 `knockbackX`）且 `mob.vx = dir * hitSpeedUsed`/`mob.knockbackAccel = dir * hitAccelUsed`。
- 测试计数：t80-engine-audit.test.ts 仍 **7/7**（SA2-07×2、SA2-05×3、SA2-06×1、SA2-02×1）。

## 5. 验证（2027-01-01 21:47–21:59 快照；t84 已同时落地 physicsProfile 字段，t85 进行中）

| 项 | 命令（cwd=web-client 除非注明） | 结果 |
|---|---|---|
| tsc | `npx tsc --noEmit` | exit 0（21:56 复跑，含 t84 的 physicsProfile） |
| t80 新测 | `… --test tests/battle/t80-engine-audit.test.ts` | **7/7** |
| battle | `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | **68/68** |
| data-pvf | `node --experimental-transform-types --test tests/data-pvf/*.test.ts` | **149/149**（快照；t84 并行可能增） |
| physics | `… --test tests/physics/physics.test.ts tests/physics/wasm-crosscheck.test.ts` | **33/33**（run-acceptance 中 43/43） |
| integration | `node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts` | 11/11 |
| wasm | `npm run test:wasm` | `ALL WASM GOLDEN PASSED: 5 files, 1140 frames, 100% bit-exact vs native` |
| 临时 build | `npm run build -- --outDir %TEMP%\t83-dist-check --emptyOutDir` | exit 0：`index-CKsaNmJD.js` 736,031 B `ba2545b571d4651f381ec24108479dab80fc29608ce0ec2ddcc6a44d219c691f`、CSS `index-CoKsg9pB.css` 5,040 B、`pvfWorker-MReVFexR.js` 87,347 B |
| run-acceptance | `node scripts/acceptance/run-acceptance.mjs` | **16/17 套件，350/351，failed=1**：唯一失败 baseline 13/14（tracked dist 未重建，待 captain）；acceptance 41/41（t43 已同步 AI-06）、physics 43/43、data-pvf 149/149、protocol 61/61、protocol-ui 32/32、integration 11/11、wasm PASS、wiring-audit PASS、主门禁 PASS、行为门禁 PASS、vite build PASS |
| 主门禁默认 | `node web-client/scripts/audit/scan-unverified-semantics.mjs --out …report.json --quiet` | **exit 0**；`summary={blockers:0, warnings:0, infos:50, consumedSemantics:107, fallbacks:132, fallbackConsumed:40, codeMagic:913, commentMagic:414, ignoredHits:457}` |
| 主门禁 strict | `--strict --quiet` | **exit 0** |
| 主门禁 all-src | `--all-src --quiet` | exit 0 |
| 主门禁自检 | `node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs` | **16/16** |
| 行为门禁默认（t76） | `node web-client/scripts/audit/scan-behavior-drift.mjs --out …behavior-drift-report.json --quiet` | **exit 0**，blockers 0 / warnings 0；`models['monster.moveSpeed'].stats`：driftSamples 0、ratioRange {min:1,max:1} |
| 行为门禁 strict（t76） | `--strict --quiet` | **exit 0** |
| 行为门禁反例（t76） | `--demo t48 --out …demo-t48.json --quiet` | **exit 2**（期望，R9-behavior-drift） |

## 6. 遗留 / 待办

- **×3.6 仍待 PC 实证**（`.atk [push aside]` 消费点未定位 §11#9；旧 Go 近似、motion-physics §10 仅记录）：现默认不采用、仅 `lineA.pushAsidePolicy='legacy-go-times-3.6'` 显式 opt-in（告警+登记）；reverse-ai t86 负责 F3 证据表登记（`T80_HIT_RECOVERY_FALLBACKS`、`T80_PUSH_ASIDE_FALLBACKS` 等键未进 `pvf-semantics-evidence.json`，主门禁 infos 50 仍看不到）。
- **CE-17 措辞**：由 test-engineer 更新（t80 曾写「已消费 pushAside/×3.6」→ 现行「默认不消费，opt-in 才 ×3.6」）；已回报 captain。
- **t84**（physicsProfile/types 字段解析与合法值告警、F6/F7）、**t85**（行为门禁模型 F4）、**t86**（F3 证据表）并行/待办，非 t83 范围。
- **F5 负值语义未评估**（48 个样本，反向推？）：一律回退 reaction 原速 + 登记待校准；未做实体位移实测/录屏比对。
- **tracked dist 未重建**（当前 `index-vxsm0Qsx.js` 734,855 B 21:10:12）：baseline 13/14；重建后 run-acceptance 应 17/17、351/351（由 captain 统一重建）。
- **文档同步**：`t80-engine-audit.md` §4 已改为 t83 后口径并加更正注记（§1 注记 + §8 遗留）；`battle-feel.md` §16.3、`line-a-physics.md` §20 SA2-06 已更正；F3 证据表/行为门禁模型由 t86/t85 负责。

## 7. 最终复跑（22:01–22:07 快照；t84 已落地，t85 脚本更新中）

- 源码/测试字节未变（t83 文件自 21:50 起未再改）：`dungeonEngine.ts` 294,186 B 21:50:09 `fab6b4b2…`；`t80-engine-audit.test.ts` 25,178 B 21:49:47 `6ffc25a1…`。
- 并行快照：`src/data/physicsProfile.ts` 67,267 B 21:56:02 `fd91152e…`（t84）；`src/data-pvf/types.ts` 9,985 B 21:56:28 `e9cf6dc4…`（t84）；`behavior-models.json` 8,653 B 21:57:01 `5053c397…`（t85 新模型）但 `scan-behavior-drift.mjs` 仍 26,248 B 20:53:52 `f4495e79…`（t85 旧脚本）→ 中间态。
- 复跑结果（t84 已落地 + t85 中间态）：
  - `npx tsc --noEmit` exit 0；`tests/battle` **68/68**；`t80-engine-audit.test.ts` **7/7**；`tests/data-pvf` **149/149**；`tests/physics` 33/33（单独）/ **47/47**（run-acceptance，t84 增）；`tests-integration` 11/11；`test:wasm` 5/1140/0。
  - 主门禁默认/`--strict` **exit 0**（`blockers=0 warnings=0 infos=50`；`codeMagic=913, commentMagic=419, consumedSemantics=107, fallbacks=132, fallbackConsumed=40, ignoredHits=457`；G1 strict 通过）。
  - **主门禁自检 13/16（3 fail）、行为门禁默认/`--strict`/`--demo t48` 均 exit 1** —— 原因：t85 的 `behavior-models.json`（21:57:01 新结构）与 `scan-behavior-drift.mjs`（20:53:52 旧版）不匹配，旧 `evaluateModel` 读 `.divisor` 抛 `TypeError`；自检 3 项失败即 t76 的 `t48 旧形态/当前代码/--strict` 行为门禁用例（`scan-behavior-drift` 报「缺导出 decideMonsterAction」或 `TypeError: ... 'divisor'`）。**与 t83 改动无关**（t83 仅改 `dungeonEngine.ts` 与 `t80-engine-audit.test.ts`；21:56 前的中间快照曾全绿：行为门禁 exit 0/demo exit 2/自检 16/16）。待 t85 更新脚本后由 t85/captain 复跑确认。
  - 临时 build exit 0（最终快照）：`index-CceF_ZJN.js` 736,625 B `20e40a6f2adbb146822f1531616fb634238da14f88f1ab1587a7106c6f3b00e8`、CSS `index-CoKsg9pB.css` 5,040 B `22f00de2…`、`pvfWorker-CrRJIPu0.js` 87,368 B `096a36a1…`。
  - `run-acceptance`（22:04 快照）：**14/17 套件，357/358，failed=1**；PASS：tsc、acceptance 41/41、physics 47/47、data-pvf 152/152、protocol 61/61、protocol-ui 32/32、integration 11/11、wasm、d1-status、room02-status、combat-experience-status、check-map、wiring-audit、vite build；FAIL：baseline 13/14（tracked dist 未重建，待 captain）、unverified-semantics-gate（G1 strict 通过；G3 自检 13/16 因上述 t85 中间态）、behavior-drift-gate（A strict / B demo 因上述 t85 中间态；C all-src 通过）。
  - 期望态（t85 完成 + captain 重建 dist 后）：主门禁与行为门禁 exit 0、自检 16/16、run-acceptance 17/17、351/351（tests 总数随 t84 增至 358+ 时以合流后为准）。

## 8. t84/t85/t86 完成后的最终复跑（2027-01-01 22:35–22:41；verdict 不变）

- 任务状态：t84（physicsProfile/types）completed、t85（行为门禁脚本/模型）completed、t86（F3 证据表）completed；t83 源文件字节未变（`dungeonEngine.ts` 294,186 B 21:50:09 `fab6b4b2…`；`t80-engine-audit.test.ts` 25,178 B 21:49:47 `6ffc25a1…`）。
- 快照：`physicsProfile.ts` 67,267 B 21:56:02（t84）；`types.ts` 9,985 B 21:56:28（t84）；`scan-behavior-drift.mjs` 52,371 B 22:11:05（t85 新脚本）；`behavior-models.json` 8,653 B 21:57:01（models 4）；`docs/audit/pvf-semantics-evidence.json` 293,644 B 22:24:41 `76c5e768…`（t86，回退表 81→89，含 `ext:engine.lineA.pushAsideSpeedPerUnit`、`ext:engine.lineA.pushAsideDefaultPolicy`、`ext:engine.lineA.hitRecoveryOutlierMaxMs`、`ext:engine.lineA.hitRecoveryDefaultPolicy`、`ext:monster.attackSpeed.scalePolicy` 及 3 个 runtime fallbackUsed 键 `ext:t80.pushAside.reactionDefault` / `legacyGoTimes3_6` / `negativeUnresolved`；经只读核对与代码一致）。
- 主门禁：默认 `--quiet` **exit 0**、`--strict --quiet` **exit 0**；`summary={blockers:0, warnings:0, infos:50, consumedSemantics:107, fallbacks:132, fallbackConsumed:40, codeMagic:913, commentMagic:419, ignoredHits:457}`。
- 行为门禁（t85 新脚本）：默认 `--quiet` **exit 0**、`--strict --quiet` **exit 0**；`--demo t48 --quiet` **exit 2**（期望）。§7 记录的 22:01–22:04 中间态（旧脚本读新 models 的 `.divisor` TypeError、`--demo` 缺导出 `decideMonsterAction`）已随 t85 脚本落地消除。
- 主门禁自检：`node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs` → **21/21**（t85 新增用例后；§7 的 13/16 中间态已消除）。
- `run-acceptance`（22:41 快照，tracked dist 已由 captain 重建 `index-CceF_ZJN.js` 736,625 B 22:22:36）：**ACCEPTANCE PASSED: suites 17/17, tests 358/358, failed=0, skipped=0**；PASS：tsc、acceptance 41/41、physics 47/47、data-pvf 152/152、protocol 61/61、protocol-ui 32/32、integration 11/11、baseline 14/14、wasm、d1-status、room02-status、combat-experience-status、check-map、wiring-audit、unverified-semantics-gate、behavior-drift-gate、vite build。§7 的 baseline 13/14 与两道门禁失败均已消除。
- 结论：t83（F1/F5）在合流后全部门禁与验收套件通过；无新增遗留。