# t84 数据层/配置：round-7 F2（lineA opt-in 字段落地）/ F7（attackSpeed.scalePolicy 类型与基线）/ F6（clampSource 语义）—— 2027-01-01

任务：t84（web-engineer-2，attempt a6830f9e-8f71-46b6-8179-84b88ef1c405），依据 `docs/review/battle-feel/round-7.md`（t81 复审，verdict=needs_revision）。与 web-engineer-1 的 t83（引擎 F1/F5 默认改回 reaction、×3.6 仅 opt-in）并行；字段命名与 t83 统一。

写范围：`src/data/physicsProfile.ts`、`src/data-pvf/{types.ts,profiles.ts,schema.ts,combat.ts}`、`src/data/profileData.ts`、`src/data/profiles/{ch12.lineA.json,ch12.profile.json}`、`core/sim/profiles/{ch12.lineA.json,ch12.profile.json}`（Go 侧嵌入副本，字节一致由 physics.test.ts 强制）、`docs/design/examples/a12-baseline.profile.json`、`docs/design/schemas/version-profile.schema.json`（与 schema.ts 契约一致由 t15 强制）、`tests/data-pvf/**`、`tests/physics/**`、`tests/battle/**`、`docs/verify/line-b/**`、`docs/impl/{line-b-data-ai.md,line-a-physics.md}`。
**未改**：`dungeonEngine.ts` / `main.ts` / `monsterAi.ts`（t83 所有）、`scripts/audit`（t85）、`scripts/acceptance`、`tests/acceptance`、`docs/test/acceptance-matrix.md`、Java、`game-files`、tracked `dist`。未新增 `PROVISIONAL_FALLBACKS` 键（策略字段不是回退表键；t86 由 reverse-ai 另行登记证据表）。

---

## 1. F2（medium，必须修）：`lineA.hitRecoveryPolicy` / `lineA.pushAsidePolicy` 经真实 profile JSON 不可达

**根因（round-7 F2 复核属实）**：`physicsProfile.ts` 的 `LineAExtras` 无这两个字段，`parsePhysicsProfile` 只读白名单字段 → 注入 JSON 的 `lineA.hitRecoveryPolicy`/`lineA.pushAsidePolicy` 被丢弃（解析后 undefined），只有手工克隆 `DEFAULT_PHYSICS_PROFILE` 才生效 → 违反「数据驱动、版本配置可切换」。消费点 `dungeonEngine.ts:454/521` 用 `(profile as any).lineA?.…` 强转读取，读取本身没问题，问题是 profile 解析侧没带出来。

**修复（`src/data/physicsProfile.ts`）**：
- `LineAExtras`（L137-152）新增可选字段（JSDoc 写明取值、默认、语义、消费点）：
  - `hitRecoveryPolicy?: 'pc-evidence' | 'web-formula'`（默认 `'pc-evidence'`=199ms 不消费 hitRecovery，t1 §5.2 sub_5062F0 class 1/2 实证；`'web-formula'`=显式 opt-in 旧 Web 自造公式 clamp(520−0.22×rec,220,560)，provisional）；
  - `pushAsidePolicy?: 'reaction' | 'legacy-go-times-3.6'`（默认 `'reaction'`=不消费 knockbackX，保持 reaction 初速 800/400；`'legacy-go-times-3.6'`=显式 opt-in 旧 Go 近似 `|knockbackX|×3.6`，provisional）。
- `parsePhysicsProfile`（L313-338）读取并保留：`readPolicy(v, allowed, default, key)` —— 缺失（undefined）→ 默认、不告警（兼容旧 profile）；合法字符串枚举 → 保留；非法/非字符串/null → `laWarnings.push('lineA.<key> 非法（…）：使用默认 …（t84/F2；允许 …）')` 并取默认（并入 `profile.warnings`）。
- extras 构造（L535-536）显式写入 `hitRecoveryPolicy`、`pushAsidePolicy`；**不进** `lineAProvisional` 清单（它们是策略枚举，不是 provisional 数值；默认值=已实证基线）。
- 默认值显式写入 `src/data/profiles/ch12.lineA.json`（L6-7：`"hitRecoveryPolicy": "pc-evidence"`、`"pushAsidePolicy": "reaction"`；同时同步 Go 嵌入副本 `core/sim/profiles/ch12.lineA.json`，字节一致）→ `profileData.ts`（`node tools/gen-profile-data.mjs` 重新生成，L600-601）→ `DEFAULT_PHYSICS_PROFILE.lineA.hitRecoveryPolicy==='pc-evidence'`、`pushAsidePolicy==='reaction'`。

**消费层核对（只读，t83 已修）**：`dungeonEngine.ts` `resolveT80MonsterHitstun`（L451-475）读 `lineA.hitRecoveryPolicy`，默认/`pc-evidence` → delay 沿用 199ms 不消费 hitRecovery；`'web-formula'` → 旧公式 + 告警 + 登记。`resolveT80MonsterKnockbackSpeed`（L509-567）读 `lineA.pushAsidePolicy`，默认/`reaction` → 保持 reaction 初速 800/400、不消费 knockbackX（告警「未消费」+登记 `ext:t80.pushAside.reactionDefault`）；`'legacy-go-times-3.6'`（或别名 `'web-go-times-3.6'`）→ `|knockbackX|×3.6` + 告警 + 登记 `ext:t80.pushAside.legacyGoTimes3_6`；负值（F5）文案区分「负值（语义未评估）→ 回退 reaction 原速，登记待校准」。t84 未改引擎。

**JSON 路径测试（真实解析，不手工克隆字段）**：
- `tests/physics/t84LineAPolicyParse.test.ts`（4 项）：① 默认值落在 `ch12.lineA.json`（src+core 两份）与 `DEFAULT_PHYSICS_PROFILE`；不产生策略告警/不进 provisional 清单；② `parsePhysicsProfile(CH12_PROFILE, lineA)` JSON 注入 `web-formula`/`legacy-go-times-3.6` 解析后保留（修复前 undefined）；`pc-evidence`/`reaction` 也合法；③ `registerPhysicsProfile('t84json', raw, lineA)` + `loadPhysicsProfileDetailed('t84json')` 路径两字段生效；ch12 加载路径仍默认；④ 非法值（字符串非法/数字/null/布尔）告警取默认；缺失 → 默认不告警。
- `tests/battle/t84PolicyWiring.test.ts`（5 项，t83 修复后的 `resolveT80*` 消费层）：默认 profile（DEFAULT/ch12 JSON 解析）→ `resolveT80MonsterHitstun` policy `pc-evidence`、hitRecovery 0/500/900/1400 均 199ms；JSON 注入 `hitRecoveryPolicy='web-formula'` → 解析后 policy 切换、rec=900 → 322ms + provisional 告警 + 登记；默认 → `resolveT80MonsterKnockbackSpeed` policy `reaction`、kb 30/100/450/7100 均 800（down 400）、负值 -850 回退 800 且文案为「负值（语义未评估）」；JSON 注入 `pushAsidePolicy='legacy-go-times-3.6'` → 解析后 30×3.6=108、`pushApplied=true`、登记 `ext:t80.pushAside.legacyGoTimes3_6`；`registerPhysicsProfile`+`loadPhysicsProfileDetailed('t84wire')` 路径同样驱动两个 `resolveT80*` 切换，ch12 加载路径仍默认。

## 2. F7（low）：`monster.attackSpeed.scalePolicy` 无类型/数据落点

**修复**：
- `src/data-pvf/types.ts`（L159-168）：`MonsterAttackSpeedCoefs` 新增 `scalePolicy?: 'legacy' | 'divide'`（JSDoc：`'legacy'` 默认=动作时长/冷却不 ÷ attackSpeedScale，A12 基线显式写 `'legacy'`；`'divide'`=显式 opt-in 旧 ÷scale，provisional；monsterAi 仅 `'divide'` 生效）。
- `src/data/profiles/ch12.profile.json` L111、`core/sim/profiles/ch12.profile.json`（Go 嵌入副本）、`docs/design/examples/a12-baseline.profile.json`（契约示例）三份字节一致：`monster.attackSpeed.scalePolicy: "legacy"`；`src/data-pvf/profiles.ts` L207 `A12_BASELINE_PROFILE.monster.attackSpeed.scalePolicy = "legacy"`；`tools/gen-profile-data.mjs` 重新生成 `src/data/profileData.ts`（L208 `"scalePolicy": "legacy"`）。
- **schema 同步**（否则 `validateVersionProfile` 的 `additionalProperties:false` 会报「不允许的字段」）：`docs/design/schemas/version-profile.schema.json` 与 `src/data-pvf/schema.ts` 的 `monster.attackSpeed.properties` 新增 `scalePolicy: { type: "string", enum: ["legacy","divide"], description: … }`（schema.ts L405）；两份契约一致由 t15 `schema.ts-equals-contract` 校验（39/39 通过）。
- 消费路径只读核对：`monsterAi.ts:522-523` `scalePolicyRaw = profile.monster.attackSpeed.scalePolicy`；`attackSpeedScalePolicy = scalePolicyRaw === 'divide' ? 'divide' : 'legacy'`（t83 未改；`'legacy'`/缺省/其他 = 当前行为，不变）。
- **数据驱动测试** `tests/data-pvf/t84PolicyFields.test.ts`（3 项）：① A12_BASELINE_PROFILE、三份 JSON、CH12_PROFILE 均显式 `legacy`；`validateVersionProfile(A12).ok===true` 且无 scalePolicy 错误；非法枚举 `'bogus'` 被 schema 拒绝（报枚举错误）；② `decideMonsterAction` 直接用 `A12_BASELINE_PROFILE`（goblin attackSpeed 400）→ `attackSpeedScalePolicy='legacy'`、`attackSpeedScaleApplied=false`、`attackSpeedScale=0.4`（仅诊断）、告警含「默认 legacy」；JSON 往返仍 legacy；JSON 把 `scalePolicy` 改 `'divide'` → `attackSpeedScalePolicy='divide'`、`attackSpeedScaleApplied=true`、登记 `ext:monster.attackSpeed.scalePolicy` + 告警（策略字段真正驱动行为）；③ F6 见下。

**一致性保持**：`tests/data-pvf/versionProfile.test.ts`「内置 profile 与 docs/design/examples 的 JSON 逐字段一致（ch12/ch5）」通过（A12 与 a12-baseline 同步）；`tests/physics/physics.test.ts`「profile 数据同源」通过（profileData.ts 常量 === src/data/profiles JSON；src 与 core/sim/profiles 字节一致；ch12 engine 段 === docs 示例）；t15 `profile.a12-builtin-equals-contract`、`schema.ts-equals-contract`、`validator.builtin-pass` 全部通过（39/39）。

## 3. F6（low）：`clampSource` 语义澄清（`src/data-pvf/combat.ts`）

- **改动**：`clampSource` 改为**仅表示实际发生钳制时的来源**——新增一行（L649-651）`if (clampApplied === 'none') clampSource = 'none'`；JSDoc（L536-544）与 legacy 分支注释（L596-597）写清：`clampApplied` 为 `'min'|'max'` 才表示实际夹紧；`clampSource` 在未夹紧时恒为 `'none'`（即使 profile 配置了可用上下界或 `useLegacyClampFallback:true` 已评估回退表上下界）；`fallbackUsed` 含 `combat.cooldown.clampMinMs/clampMaxMs` 只表示评估/消费了该上下界（provisional 告警+登记），不代表实际发生夹紧（是否夹紧看 `clampApplied`）。
- 行为：`useLegacyClampFallback:true` 未夹紧时仍 `fallbackUsed` 两键 + `provisional=true`（消费了旧回退表上下界，provisional 告警保留），但 `clampSource='none'`；profile verified/provisional 未夹紧时 `clampSource='none'`（profile 值不登记）；实际夹紧时 `clampSource='profile'|'legacy-fallback'` 不变；默认（A12 unverified/null）不钳制不变。
- **同步测试**：`tests/data-pvf/t79DataFixes.test.ts` 未夹紧断言更新 —— legacy `mid`（L273-282）`clampSource` `'legacy-fallback'`→`'none'`（并加 `fallbackUsed` 含两键断言）；profile verified 未夹紧 `none`（L301-308）`'profile'`→`'none'`；provisional 单侧未夹紧 `b`（L322-327）新增 `clampSource==='none'`；实际夹紧断言（lo/hi/a/c）不变。`tests/data-pvf/combatMonster.test.ts`（t79 更新后的冷却用例）默认 `clampApplied/clampSource='none'` 不变。

## 4. 文件与字节（t84 改动清单）

| 文件 | 字节 | 改动落点 |
|---|---|---|
| `web-client/src/data/physicsProfile.ts` | 67267 | L137-152 `LineAExtras` 两字段；L313-338 `parsePhysicsProfile` `readPolicy` + 两字段解析；L535-536 extras 写入 |
| `web-client/src/data/profiles/ch12.lineA.json` / `web-client/core/sim/profiles/ch12.lineA.json` | 7386 / 7386 | L6-7 `hitRecoveryPolicy: pc-evidence`、`pushAsidePolicy: reaction`（两份字节一致） |
| `web-client/src/data/profiles/ch12.profile.json` / `web-client/core/sim/profiles/ch12.profile.json` / `docs/design/examples/a12-baseline.profile.json` | 22140 ×3 | L111 附近 `attackSpeed.scalePolicy: "legacy"`（三份字节一致） |
| `web-client/src/data/profileData.ts` | 41068 | `node tools/gen-profile-data.mjs` 重新生成（L208 scalePolicy、L600-601 两 policy） |
| `web-client/src/data-pvf/types.ts` | 9985 | L159-168 `MonsterAttackSpeedCoefs.scalePolicy?: 'legacy' \| 'divide'` |
| `web-client/src/data-pvf/profiles.ts` | 33506 | L207 A12 基线 `attackSpeed.scalePolicy: "legacy"` |
| `web-client/src/data-pvf/schema.ts` | 39451 | L405 `attackSpeed.properties.scalePolicy` enum |
| `docs/design/schemas/version-profile.schema.json` | 29585 | 同 schema 契约（与 schema.ts 逐字段一致） |
| `web-client/src/data-pvf/combat.ts` | 60062 | L536-543 `clampSource` JSDoc；L596-597 legacy 注释；L649-651 未夹紧归 'none' |
| `web-client/tests/data-pvf/t84PolicyFields.test.ts`（新） | 9528 | F7 2 项 + F6 1 项 |
| `web-client/tests/physics/t84LineAPolicyParse.test.ts`（新） | 7315 | F2 解析 4 项 |
| `web-client/tests/battle/t84PolicyWiring.test.ts`（新） | 7346 | F2 引擎消费 5 项 |
| `web-client/tests/data-pvf/t79DataFixes.test.ts` | — | F6 同步 2 处（mid、none）+ 1 处新增断言（b） |

副本哈希（一致）：`ch12.lineA.json` src/core `A37D28475517C136…`；`ch12.profile.json` src/core/examples `C42ACB5058F8F2F9…`。

## 5. 验证（cwd=`web-client`，2027-01-01 21:45–22:10 快照）

| 项 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npx tsc -p tests/data-pvf/tsconfig.json --noEmit` | exit 0 |
| `tests/data-pvf` 全量 | **152/152**（原 149 + t84PolicyFields 3） |
| `tests/physics` 全套（transform-types + hook） | **47/47**（原 43 + t84LineAPolicyParse 4） |
| `tests/battle` 全套（transform-types + hook） | **73/73**（原 68 + t84PolicyWiring 5；t83 并行改动后） |
| `npm run test:wasm` | 5 files / 1140 frames / 0 diff（exit 0） |
| 临时 outDir build `npm run build -- --outDir %TEMP%\t84-dist-out --emptyOutDir` | exit 0（临时目录已删，未碰 tracked dist） |
| t15 `scripts/line-b/verify-config-fallbacks.mjs` | **39/39**（`t84-verify-config-fallbacks.json`） |
| 主门禁 `scan-unverified-semantics.mjs --out %TEMP%\t84-gate.json --quiet` | **exit 0**；`{blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:913,commentMagic:419,ignoredHits:457}`；`coverage={discovered:59,scanned:14,missing:45}`（`t84-gate.json`）；`--strict` **exit 0**；`--all-src` **exit 0** |

### 5.1 run-acceptance 快照（最终 22:14–22:19，`t84-run-acceptance.json/.log`；t83/t85 已完成）

`ACCEPTANCE FAILED: suites 16/17, tests 357/358, failed=1, skipped=0`（唯一失败为预期中的 dist-consistency）：

| stage | 结果 | 说明 |
|---|---|---|
| `tsc` | PASS exit 0 | — |
| `tests/acceptance` | **PASS 41/41** | t79 旧冷却断言已由 test-engineer 同步（`data-acceptance.test.ts` L145-147 已改为 `!includes`），AI-06 等已由 t83/t80 同步 |
| `tests/physics` | **PASS 47/47** | 含 t84 F2 解析 4 项 |
| `tests/data-pvf` | **PASS 152/152** | 含 t84 F7/F6 3 项 |
| `tests-protocol` 61/61、`tests-protocol-ui` 32/32、`tests-integration` 11/11、`wasm`、`d1-status`、`room02-status`、`combat-experience-status`、`check-map`、`wiring-audit`、`vite build (临时 outDir)` | PASS | — |
| `unverified-semantics-gate` | **PASS exit 0** | t85 更新 `scan-behavior-drift.mjs`（22:09:54，52273B）后恢复：G1 strict、G2 demo 过、G3 自检 16/16 |
| `behavior-drift-gate` | **PASS exit 0** | A/B/C 全过（t85 更新脚本后） |
| `tests/baseline` | FAIL 13/14 | 仅 dist-consistency（tracked dist 未重建，预期，captain 统一重建） |

- 跑前备份 `scripts/acceptance/artifacts` 10 个文件到 `%TEMP%\t84b-accept-artifacts-backup`，跑后还原（哈希 0 差异、新增 artifact 已删）。
- 早先 22:04–22:06 的一次快照（14/17、357/358）中防复发门禁 G3 13/16 与 behavior-drift-gate A/B 失败是 t85 并行中间态（`behavior-models.json` 21:57 已升 1.1 增补 attackSpeed/hitReaction/hitstun 模型，而 `scan-behavior-drift.mjs` 当时仍为 20:53 版 → TypeError reading 'divisor'），与 t84 无关；t85 更新脚本后已恢复并复跑通过。

### 5.2 行为漂移/量级门禁复跑（22:12，t85 脚本更新后，`t84-behavior-drift-report.json`）

| 命令 | 结果 |
|---|---|
| `node web-client/scripts/audit/scan-behavior-drift.mjs --out %TEMP%\t84-drift.json --quiet` | **exit 0**；summary `{blockers:0,warnings:0,infos:0,models:4}` |
| 同上 `--strict --quiet` | **exit 0** |
| 同上 `--demo t48 --quiet` | **exit 2**（反例回归保持，R9-behavior-drift） |
| `node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs` | **16/16 pass** |

新模型实测均读取到 t84 写入的默认策略字段（`blockers 0 / warnings 0`）：

| 模型 | 统计 | 策略 |
|---|---|---|
| `monster.moveSpeed` | total 1052、driftSamples 0、zeroLiftSamples 0、overDashSamples 0、stepOverStopSamples 0、pipelineApplied true、clampPresent true | — |
| `monster.attackSpeed` | total 1052、driftSamples 0、invalidSamples 0、explicitOptIn false、defaultPolicyReplacementSamples 0 | profilePolicy `legacy` = expectedDefaultPolicy `legacy`，policiesSeen `["legacy"]` |
| `monster.hitReaction` | total 2537、driftSamples 0、helperOk true、explicitOptIn false、pushAppliedSamples 0、defaultPolicyReplacementSamples 0 | profilePolicy `reaction` = expectedDefaultPolicy `reaction`，policiesSeen `["reaction"]`，reactionSpeeds `{1:800,2:400}` |
| `monster.hitstun` | total 292、driftSamples 0、helperOk true、explicitOptIn false、defaultPolicyReplacementSamples 0 | profilePolicy `pc-evidence` = expectedDefaultPolicy `pc-evidence`，当前 delay `{min:199,max:199}` |

（即 t84 的 `A12_BASELINE_PROFILE.monster.attackSpeed.scalePolicy='legacy'` 与 `ch12.lineA.json` 的 `hitRecoveryPolicy='pc-evidence'`/`pushAsidePolicy='reaction'` 正是新门禁 `expectedDefaultPolicy` 的读取来源，四模型全过。）

## 6. 遗留 / 需他人同步（如实）

1. **行为漂移门禁**：t85 已更新 `scan-behavior-drift.mjs`（22:09:54），t84 复跑 default `{blockers:0,warnings:0,infos:0,models:4}`、`--strict` exit 0、`--demo t48` exit 2、自检 16/16；不再有遗留。
2. **tests/baseline dist-consistency**：tracked `dist` 待 captain 统一重建（重建后 14/14、run-acceptance 17/17 与 358/358）。
3. **t80 文档 §4 / CE-17 的「已修」表述**（round-7 F1 要求同步修正）由 web-engineer-1 / test-engineer 更新；t84 不改 `docs/verify/line-a/t80-engine-audit.md`、`docs/test/acceptance-matrix.md`。
4. **证据表登记**：t83/t84 策略键（`lineA.hitRecoveryPolicy`、`lineA.pushAsidePolicy`、`monster.attackSpeed.scalePolicy`、`t80.pushAside.*` 等）由 reverse-ai 的 t86 登记进 `docs/audit/pvf-semantics-evidence.json`（依赖 t84 完成）；t84 未新增 `PROVISIONAL_FALLBACKS` 键（主门禁 fallbacks 仍 132、infos 仍 50）。
5. **PC 全局冷却钳制 / attackSpeed=0 / hitRecovery=0 校准**（t79 遗留）不变；t84 仅使 `'web-formula'`/`'divide'`/`'legacy-go-times-3.6'` opt-in 真正可经 profile JSON 切换，默认值均为已实证基线（pc-evidence / reaction / legacy）。
6. `profileData.ts` 为生成的 TS 常量：以后改 `src/data/profiles/*.json` 须重跑 `node tools/gen-profile-data.mjs`（physics.test.ts 同源断言会强制）。

## 7. 证据文件（`docs/verify/line-b/`）

- `t84-gate.json`（主门禁 default 快照：blockers 0/warnings 0/infos 50）、`t84-verify-config-fallbacks.json`（t15 39/39）、`t84-run-acceptance.json`、`t84-run-acceptance.log`（最终 16/17、357/358 快照）、`t84-behavior-drift-report.json`（t85 更新后 4 模型全过）。
