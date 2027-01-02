# t86 验证记录：round-7 F3 数据侧 —— t80/t83/t84 engine const / policy 键登记进证据表

> 任务：t86 · 执行者 reverse-ai · 日期 2027-01-01 22:27–22:35 · attempt `45f789b8-6748-420a-8206-fc1ab3bd410b`
> 来源：`docs/review/battle-feel/round-7.md`（t81，needs_revision）F3（medium）：t80 新增 `T80_HIT_RECOVERY_FALLBACKS`、`T80_PUSH_ASIDE_FALLBACKS` 与 opt-in policy 字段未在证据表逐键登记；policy §4「先登记再改代码」。
> 依赖 t84 已完成（attempt a6830f9e…，F2/F7/F6 数据层），t83 已完成（F1/F5 引擎默认 reaction）。

## 1. 写范围与产物

| 文件 | 变更 | 大小 / sha256 |
|---|---|---|
| `docs/audit/pvf-semantics-evidence.json` | `provisionalFallbacks.entries` 81→89（+8 条 provisional 登记）；`stats` 同步；`extensions`/`method.t86`/`updatedAt`/`updatedBy` | 293,644 B；`76c5e7689bd29a07…92b8` |
| `docs/audit/pvf-semantics-evidence.md` | 头部 t86 说明；§0 回退表 89 条；HR-7；§5 标题/统计/新增 82–89 行/provisional 分组 28 条；§7 第 5 条 | 128,440 B / 635 行；`060446f044b1f5dc…9f7a` |
| `docs/verify/line-b/t86-engine-fallback-evidence.md` | 本记录（新增） | — |
| `docs/verify/line-b/evidence/t86-*.json` | 归档：`t86-final-verify.json`、`t86-gate-before.json`、`t86-gate-default.json`、`t86-gate-all-src.json`、`t86-demo-t49.json`、`t86-behavior-strict.json`、`t86-behavior-demo-t48.json` | 见目录 |

**未改**：产品源码 / 测试 / 门禁脚本 / dist / Java / game-files / 冻结 docs；脚本留在 `%TEMP%/t86_audit/`（不入库）。

## 2. 新增 8 条登记（`provisionalFallbacks.entries`，#82–#89）

全部 `evidenceLevel=provisional`、`profileStatus=absent`；`note` 统一写「非 PC 事实；默认不消费 / 仅显式 opt-in 才用未实证公式；待实证；engine const / runtime 登记（pending calibration），非 combat.ts PROVISIONAL_FALLBACKS 键」。`sources` 均含 `docs/verify/line-a/t80-engine-audit.md`、`docs/review/battle-feel/round-7.md`、`docs/verify/line-a/t83-engine-f1-f5.md`、`docs/verify/line-b/t84-policy-fields.md`、`docs/verify/line-b/t85-behavior-models.md`、policy §4。

| # | path | value | risk | 结论 / 对齐实际代码 |
|---:|---|---|---|---:|---|
| 82 | `ext:engine.lineA.hitRecoveryOutlierMaxMs` | 20000 | medium | 引擎常量（`dungeonEngine.ts:394-398` `T80_HIT_RECOVERY_FALLBACKS.outlierMaxMs`）；仅作 `.mob [hit recovery]` 异常值安全上限（>20000 clamp + 告警，<0→0，缺失→500）；PC 真实上限未定位。 |
| 83 | `ext:engine.lineA.hitRecoveryDefaultPolicy` | `'pc-evidence'` | medium | 引擎常量（:396）；默认不消费 hitRecovery（damage/down 199ms，hitStopRaw=60 工具默认 provisional）；仅 opt-in `profile.lineA.hitRecoveryPolicy='web-formula'` 才用旧 Web 公式 clamp(520−0.22×rec,220,560)；profile 字段名 t84 最终：`lineA.hitRecoveryPolicy?: 'pc-evidence' \\| 'web-formula'`。 |
| 84 | `ext:engine.lineA.pushAsideSpeedPerUnit` | 3.6 | medium | 引擎常量（:485-494 `T80_PUSH_ASIDE_FALLBACKS.speedPerUnit`）；**默认不消费 knockbackX；仅显式 opt-in `profile.lineA.pushAsidePolicy='legacy-go-times-3.6'`（别名 `'web-go-times-3.6'`）才用 `\\|knockbackX\\|×3.6`（旧 Go 近似）**；`.atk [push aside]` 消费点未定位（t1 §11#9）。 |
| 85 | `ext:engine.lineA.pushAsideDefaultPolicy` | `'reaction'` | medium | 引擎常量（:489 `defaultPolicy: 'reaction'`）；默认保持已实证 reaction 800/400（t1 sub_5062F0）+ hitRecovery 不参与 + 199ms；t83 修复把默认从 ×3.6 改回 reaction（t81 F1/R9）。 |
| 86 | `ext:monster.attackSpeed.scalePolicy` | `'legacy'` | medium | **运行时实际键** `fallbackUsed.push('ext:monster.attackSpeed.scalePolicy')`（`monsterAi.ts:529,534`）；默认 legacy 不除 `attackSpeedScale`（goblin 400 → 220/520）；仅 opt-in `profile.monster.attackSpeed.scalePolicy='divide'` 才恢复 ÷scale（t48 旧 Web 公式）；profile 字段名 `monster.attackSpeed.scalePolicy`（t84 落 `types.ts` + `ch12.profile.json` L111）。 |
| 87 | `ext:t80.pushAside.reactionDefault` | 0（非数值登记） | low | runtime fallbackUsed（`dungeonEngine.ts:543`）；默认 reaction 且 `kb>0` 时登记（告警「未消费（默认 reaction…）」）。 |
| 88 | `ext:t80.pushAside.legacyGoTimes3_6` | 0（非数值登记） | low | runtime fallbackUsed（:553）；仅 opt-in `legacy-go-times-3.6` 且 `kb>0` 时 ×3.6 生效并登记。 |
| 89 | `ext:t80.pushAside.negativeUnresolved` | 0（非数值登记） | low | runtime fallbackUsed（:538 默认 / :560 opt-in）；`knockbackX<0`（真实 48 个，min −850）语义未评估 → 回退 reaction 原速 + 告警登记（t81 F5）。 |

### 2.1 与 t83 报告 / captain 建议键名的对齐
- captain 建议的 `monster.attackSpeed.scalePolicy` 在代码里**实际落为两处**：profile 字段 `monster.attackSpeed.scalePolicy`（`types.ts`/`ch12.profile.json`）与运行时 `fallbackUsed` 字符串 `ext:monster.attackSpeed.scalePolicy`（`monsterAi.ts:529,534`）。本次以运行时实际键 `ext:monster.attackSpeed.scalePolicy` 作为 path，`note`/`recommendation` 标明 profile 字段名，避免门禁/verify 按实际键查不到。
- t83 代码里运行时使用的 3 个 `ext:t80.pushAside.*` 键（`reactionDefault` / `legacyGoTimes3_6` / `negativeUnresolved`）已一并登记（#87–#89）；`T80_PUSH_ASIDE_FALLBACKS` 其它字段 `optInPolicy: 'legacy-go-times-3.6'`、`source`、`note` 在 #84 的 source/note 中说明。
- 策略字段名按 t84 最终落地：`lineA.hitRecoveryPolicy?: 'pc-evidence' | 'web-formula'`、`lineA.pushAsidePolicy?: 'reaction' | 'legacy-go-times-3.6'`（t83 别名 `'web-go-times-3.6'`）、`monster.attackSpeed.scalePolicy?: 'legacy' | 'divide'`；默认值 `ch12.lineA.json` L6-7（pc-evidence / reaction）、`ch12.profile.json` L111（legacy）。
- t80 的常量**不在 combat.ts `PROVISIONAL_FALLBACKS`**（t84 确认「未新增 PROVISIONAL_FALLBACKS 键」；combat.ts 仍是原键集）→ 这些条目为 **engine const / runtime 登记（pending calibration）**，不改产品回退表；门禁 `scanProvisionalFallbacks` 的「PROVISIONAL_FALLBACKS 132 键」集合不变。

## 3. 前后计数

| 指标 | 前（t74 后） | 后（t86） | 说明 |
|---|---|---|---|
| entries（summary） | 140 | **140** | 未新增顶层条目，summary 不变（verified 79 / provisional 30 / unverified 19 / unknown 12；risk 10 / 34 / 96；highFrequency 8） |
| provisionalFallbacks.entries | 81 | **89** | +8（全部 provisional） |
| stats.byLevel | verified 7 / provisional 20 / unverified 54 | **verified 7 / provisional 28 / unverified 54** | — |
| stats.byRisk | high 30 / medium 34 / low 17 | **high 30 / medium 39 / low 20** | +medium 5、+low 3 |
| stats.allReferenced | true | true（注：指旧 81 条消费引用口径；新增 8 条为登记型） | stats.note 已注明 |
| 旧 140 条 entries | — | **逐字段未改**（`d === orig` entries 断言） | — |
| 旧 81 条回退条目 | — | **逐字段未改**（`pf[:81] === orig` 断言） | — |

`docs/audit/pvf-semantics-evidence.json` 顶层变化：`provisionalFallbacks`（entries+stats）、`extensions`（追加 t86）、`method.t86`、`updatedAt`、`updatedBy`；其余顶层键不变。

## 4. 门禁实测（cwd=仓库根；跑时快照）

源码/门禁快照：`dungeonEngine.ts` FAB6B4B2 21:50:09；`monsterAi.ts` D432A47C 20:47:54；`combat.ts` C97C2190 21:57:01；`physicsProfile.ts` FD91152E 21:56:02；`ch12.lineA.json` A37D2847 21:56:12；`ch12.profile.json` C42ACB50 21:56:28；`scan-unverified-semantics.mjs` 95B7B459 20:42:34；`scan-behavior-drift.mjs` 151AA0FF 22:11:05；`behavior-models.json` 5053C397 21:57:01。

| 命令 | exit | 结果 |
|---|---:|---|
| `node web-client/scripts/audit/scan-unverified-semantics.mjs --out %TEMP%/t86_audit/gate_before.json` | 0 | blockers 0 / warnings 0 / infos **50**；consumedSemantics 107；fallbacks 132；fallbackConsumed 40；coverage discovered 59 / scanned 14 / missing 45 |
| `node web-client/scripts/audit/scan-unverified-semantics.mjs --out %TEMP%/t86_audit/gate_after.json` | 0 | blockers 0 / warnings 0 / infos **50**（同前；**新增 8 条为 engine const / runtime 登记，不在 combat.ts 回退键集合，故 47 条 `INFO-fallback-key-not-in-evidence` 不变**；T80 相关 info 0 条）；consumedSemantics 107；fallbacks 132 / fallbackConsumed 40；coverage 59/14/45 |
| 同上 `--strict` | 0 | blockers 0 / warnings 0 / infos **50**（与默认同） |
| 同上 `--all-src` | 0 | blockers 0 / warnings 0 / infos **49**（`INFO-source-files-not-in-scan-list` 消失）；coverage **59/59、missing 0**；consumedSemantics 135；codeMagic 2570 |
| `node web-client/scripts/audit/scan-behavior-drift.mjs --strict` | 0 | summary `{blockers:0, warnings:0, infos:0, models:4}`；models 4（moveSpeed / attackSpeed / hitReaction / hitstun） |
| `node web-client/scripts/audit/scan-unverified-semantics.mjs --demo t49 --json` | 2 | t49 **BLOCKED**（blockers 2：`R1-unverified-used-as-behavior`、`R2-high-frequency-marker-restricts-gameplay`，coverage 99.98%）；t55 **PASS** exit 0 |
| `node web-client/scripts/audit/scan-behavior-drift.mjs --demo t48 --json` | 2 | demo `t48-move-speed-direct`；blockers 1（`R9-behavior-drift`：993/1052 样本 94.4% 量级差 >1.5×）、warnings 2、infos 1、models 4 |

### 4.1 infos 50→50 的原因（未变不是遗漏）
- `INFO-fallback-key-not-in-evidence` 只检查 **combat.ts `PROVISIONAL_FALLBACKS` 定义的 132 个键**（`scanProvisionalFallbacks` 的 `defs` 只从 combat.ts 读取）；t80 的常量/策略不在 combat.ts（t84 未新增键），所以主门禁既不会对它们报 info（改前 47 条未登记键中无 T80），登记后也不会让 infos 下降。
- 47 条仍未登记的 combat.ts 键中仍含 `ext:mob.moveSpeed.min`（与 t86 无关，未在本次范围；不在本次改动内）。
- 证据表新增条目是给 policy §4 / 评审 / 后续 verify 用的逐键登记；门禁覆盖看 `docs/audit/pvf-semantics-evidence.json` 的 `provisionalFallbacks.entries`（89 条）。

## 5. 自动校验（`%TEMP%/t86_audit/final_verify_t86.py` → `ALL CHECKS PASSED`）

- entries=140、fallbacks=89、旧 140 条与旧 81 条 deep-equal、8 条必填字段（path/value/source/note/evidenceLevel/profileStatus/risk/webRefs/refCount/recommendation/sources）齐全、全部 `provisional`/`absent`。
- stats 重算一致：`{verified:7, provisional:28, unverified:54}`、`{high:30, medium:39, low:20}`；summary 仍 140 条（79/30/19/12；10/34/96；highFrequency 8）。
- MD 检查：头部 t86 行、`**89** 条`、§5 标题、82–89 行、`provisional（28 条）`、8 个键名均出现、无 `%%`。
- 归档：`docs/verify/line-b/evidence/t86-*.json`（final-verify + gate before/default/all-src + demo t49 + behavior strict + demo t48）。

## 6. 与 t83 / t84 / t85 的命名对齐（最终口径）

| 概念 | 最终字段/键 | 证据表登记 |
|---|---|---|
| hitRecovery 默认/opt-in | `profile.lineA.hitRecoveryPolicy?: 'pc-evidence' \\| 'web-formula'`（默认 pc-evidence；opt-in 才用旧 Web 公式） | `ext:engine.lineA.hitRecoveryDefaultPolicy`（常量侧）、`ext:engine.lineA.hitRecoveryOutlierMaxMs` |
| pushAside 默认/opt-in | `profile.lineA.pushAsidePolicy?: 'reaction' \\| 'legacy-go-times-3.6'`（别名 `'web-go-times-3.6'`；默认 reaction 800/400；×3.6 仅 opt-in） | `ext:engine.lineA.pushAsideDefaultPolicy`、`ext:engine.lineA.pushAsideSpeedPerUnit` |
| attackSpeed 缩放 | `profile.monster.attackSpeed.scalePolicy?: 'legacy' \\| 'divide'`（默认 legacy；divide opt-in） | `ext:monster.attackSpeed.scalePolicy`（运行时实际键） |
| pushAside 运行时登记 | `fallbackUsed.push('ext:t80.pushAside.reactionDefault' / 'legacyGoTimes3_6' / 'negativeUnresolved')` | #87–#89 |
| 行为门禁 | t85 `behavior-models.json` 4 模型（moveSpeed/attackSpeed/hitReaction/hitstun）；R9-opt-in-required | 行为门禁 `--strict` exit 0，models 4 |

## 7. 遗留 / 限制

- **PC 实证仍缺**：`outlierMaxMs 20000`、`×3.6`、`hitStopRaw=60`（→199ms）、attackSpeed `÷scale` 均为 Web/旧 Go 近似，未定位 PC 消费点（`.atk [push aside]` t1 §11#9；hitRecovery 怪物沿用玩家公式 t3 U6）；`legacy`/`pc-evidence`/`reaction` 是策略默认（保持已验证旧行为），非 PC 数值。
- 本次 **不改产品代码与 combat.ts PROVISIONAL_FALLBACKS**（按 t86 写范围）；若后续 web-engineer 把上述键移入 combat.ts 回退表，需要重跑主门禁并核对 `INFO-fallback-key-not-in-evidence` 是否消除、`fallbacks` 计数是否变化。
- 行为门禁/主门禁均为并行期快照（t83/t84/t85 已落地的现状；t85 22:11:05 版本）；若后续再有改动以重跑为准。
- 47 条 combat.ts 未登记键（含 `ext:mob.moveSpeed.min`）非本次范围，仍为 info。
- t81 建议同步 `docs/impl/line-a-physics.md` / `battle-feel.md`：battle-feel / line-a-physics 的 t83 口径同步由 t83/owner 处理（t83 报告 §文档同步 称已改）；t86 只写 docs/audit 与 docs/verify/line-b。
