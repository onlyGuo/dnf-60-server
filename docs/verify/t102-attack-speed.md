# t102 验证记录（怪物攻速/频次：默认 divide、消费 [cooltime]、去自造 jitter/初始冷却、玩家连段阈值 profile 化）

- 任务：t102（web-engineer-1；attempt_id `d7d428a7-961f-4458-b4e1-5c4a3521c974`）。
- 依据：`docs/reverse/attack-speed-frequency.md`（t95）§2.2/§3.5/§4/§5 A1/A2/A3/A5；用户反馈「玩家和怪物攻击速度频次不对」；t101（`.act` 解析接口，已完成：`attackActionPaths/Anis`、`parseActScript`）。
- 写范围：`web-client/src/data-pvf/monsterAi.ts`、`pvfCatalog.ts`、`src/data/physicsProfile.ts`、`src/data/battleTiming.ts`、`src/data/profiles/ch12.profile.json`、`ch12.lineA.json`、`core/sim/profiles/*`、`docs/design/examples/a12-baseline.profile.json`、`src/data-pvf/profiles.ts`、`profileData.ts`、`schema.ts`、`types.ts`、`src/dungeonEngine.ts`、`tests/…`、`scripts/audit/…`、`docs/audit/…`、`docs/design/unverified-semantics-policy.md`、`docs/impl/battle-feel.md`、本报告。
- **未改**：Java/Go 引擎代码（`core/sim/*.go`）、`pvfWorker`、`input.ts`、`acts` 解析器本身（t101）、PVF、tracked dist（仍 `index-CceF_ZJN.js` 736,625 B 22:22:36 `20e40a6f…`，未重建）。

## 1. 口径与方案（数据驱动 + 标注证据级别）

| 项 | t102 前 | t102 后 | 证据级别 |
|---|---|---|---|
| `.mob [attack speed]` 策略默认 | `scalePolicy='legacy'`（不缩放，t80/SA2-02 回退基线） | **`divide`**（动作时长/windup ÷ attackSpeedScale）；`legacy` 保留为显式 opt-in（旧基线，且冷却乘旧 jitter） | **PVF 语义依据**（`[attack speed]` 注释「1000=100%，调节该动画整体速度」）；**EXE 消费点未定位 → provisional，不写成 EXE 实证**（t95 §2.2/§6#1） |
| `[cooltime]` | 已解析、未消费 | 攻击结束优先 `cooltimeMs[attackIndex]`（原值 ms，不乘 jitter、不除 scale） | PVF 数据（t3/t95 §3.1 每招专属冷却）；PC 门控 `.ai is the skill in cooltime()` 未接（[待证]） |
| `[attack delay]` 旧式怪 | 冷却 `attackDelay × (0.75 + rand×0.35)`（jitter 自造） | divide：`attackDelay / scale`，**不乘 jitter（默认 1.0）**；legacy opt-in 才 `attackDelay×(0.75+rand×0.35)` | PVF `[attack delay]` 数据；jitter 为旧 Web 自造 → 默认去除（t95 §5 A2/A5） |
| 怪物初始冷却 | `650 + (i%4)*260`（dungeonEngine 硬编码） | `lineA.monsterCooldown.initialCooldownMs/initialCooldownStaggerMs`，**默认 0/0**（不施加初始冷却） | 旧 Web 自造；PC 字段/时机未定位 [待证] |
| 受击后冷却 | `max(aiCooldownMs, hit.delayMs)`（自造） | `lineA.monsterCooldown.hitCooldownMode` 默认 **`'none'`**（不额外抬 AI 冷却）；显式 `'hit-delay'` 恢复旧行为 | 旧 Web 自造；PC 由 hitRecovery/.ai 决定未定位 [待证]（t95 §3.5/§6#9） |
| 攻击索引 | 无 | `LiveMonster.attackIndex` 初始 0；发起攻击时 `decision.attackIndexUsed`；值 = `[attack action][0]` 的 `.act [SET ACTION][ATTACK] n`（t101 `attackActionAttackIndex`）或动作序号 0 | `.act [SET ACTION][ATTACK] n` 语义 [待证]（t95 §6#4）；当前引擎每次攻击只用 `[attack action][0]`（与 `[attack motion][0]` 对应），多动作轮转待 `.ai` |
| `.act` 攻击动画 | action-only 怪无 attackAni → 回退 220/520 | `monsterAttackAniInput`：`[attack motion]` 缺失时取 `attackActionAnis[0]`（t101 `.act [BASE ANI]`），**TS `parseBinaryAni` 对 botticelli `tongbae.ani`（408 B、7 帧、1330ms）与 chiefmong `attack_0.ani`（103 B、2 帧、1200ms）均成功解析（无诊断）**，按真实帧时长 ÷scale：botticelli（attackSpeed 1000 → scale 1）→ windup=total/2=**665**、total=**1330**；chiefmong（850 → 0.85）→ windup=600/0.85≈**706**、total=1200/0.85≈**1412**；无 0x0F 帧框 → 命中时点按 t65/A-05 provisional 回退 total/2（665 / 600→706）。**只有 TS 解析失败或 `.ani` 未缓存时才回退 220/520（divide：550/1300）**。`[BEHAVIOR][CASTING] ms` **不作**时长（单位/语义 [待证]）；t95 python `ani_parser` 报 unknown prop tag 不代表 TS 失败（已实测更正，见 §7） | PVF `.ani` 帧时序（真实字节）；`.act CASTING` 单位 [待证] |
| 玩家可再攻击阈值 | 硬编码 165（`phaseMs >= 165`，基时长） | `lineA.playerCombo.reattackThresholdMs`（默认 165，保持现值）；`PLAYER_COMBO_REATTACK_THRESHOLD_MS` 常量同值 | 旧 Web 自造；PC 连段窗口未定位 [待证]（t95 §2.5/§6#2） |
| 玩家连段窗口容差 | `COMBO_RESET_GRACE_MS=250` 硬编码默认 | `lineA.playerCombo.resetGraceMs`（默认 250，保持现值）；`resolveComboWindowMs(durationMs, comboGraceMs)` | 同上 [待证] |

## 2. 改动（行号/字节/哈希；2027-01-02 05:03–05:33 快照）

| 文件 | 改动 | 快照 |
|---|---|---|
| `web-client/src/data-pvf/monsterAi.ts` | ① `DecideMonsterActionInput` 新增 `attackIndex?: number`；输出新增 `cooldownSource?: 'cooltime'\|'attackDelay'`、`attackIndexUsed: number`；② 默认策略翻转（L532 `scalePolicyRaw === 'legacy' ? 'legacy' : 'divide'`）；告警文本改为 t102 口径（divide 默认 / legacy opt-in，PVF 语义依据、EXE 消费点待证）；③ 攻击结束分支（L650-663）：`const ct = prog.cooltimeMs[attackIndexUsed]` → `nextAiCooldownMs = ct`（原值 ms）→ 否则 legacy 才 `attackDelayMs * (jMin + draw()*jRange)` → 否则 `prog.attackDelayMs / attackSpeedScaleUsed`（不乘 jitter）；④ `attackIndexUsed = max(0, floor(input.attackIndex ?? 0))`（L535）。 | 58,368 B 04:59:35 `384f17f2a36bfca40c7a429bcf19aef94b6e7766c5dd4505ec87466fe20a0ecc` |
| `web-client/src/pvfCatalog.ts` | `PvfMonsterDef` 新增 `attackActionAttackIndex?: Array<number \| undefined>`（L442）；`loadMonsterDef` 收集每个 `.act` 的 `setActionAttackIndex`（`actionAttackIdx` Map，L3174 附近）并随 `attackActionPaths` 同序输出（L3223 附近）。 | 134,300 B 05:03:20 `9379bb821e7dd9a7aed5cfddbc59a82f11654b8a796fc4954eb2d4b3b4b89077`（t99 改过 portals 后仅 t102 区段新增） |
| `web-client/src/dungeonEngine.ts` | ① `LiveMonster.attackIndex` 字段 + 初始 0；② 出生初始冷却（L1467-1469）改读 `lineA.monsterCooldown.initialCooldownMs/initialCooldownStaggerMs`（默认 0）；③ 受击后冷却（L5019）仅 `hitCooldownMode==='hit-delay'` 才 `max(...)`；④ 玩家可再攻击阈值（L2088）与连段窗口容差（L2540）读 `lineA.playerCombo`；⑤ 两处 `decideMonsterAction` 传 `attackIndex`（攻击中：`m.attackIndex`；stay/move：`this.monsterAttackIndexInput(m)`），发起时 `m.attackIndex = decision.attackIndexUsed`（L5303）；⑥ `monsterAttackAniInput`（L5351）：motion 缺失时取 `attackActionAnis[0]`；新增 `monsterAttackIndexInput`（L5364）：`attackActionAttackIndex[0]` 或 0；⑦ import `PLAYER_COMBO_REATTACK_THRESHOLD_MS`、`COMBO_RESET_GRACE_MS`。 | 305,103 B 05:14:09 `e855b2732afbb4a466ed339e5f4500f315103dd0b7f05cf36ce7bd565cb460f3`（含并行 t103 等对其它区段的改动；t102 仅上述区段） |
| `web-client/src/data/physicsProfile.ts` | `LineAExtras` 新增 `playerCombo?: { reattackThresholdMs; resetGraceMs; provisional; source }` 与 `monsterCooldown?: { initialCooldownMs; initialCooldownStaggerMs; hitCooldownMode: 'none'\|'hit-delay'; provisional; source }`；`parsePhysicsProfile` 从 `lineA.playerCombo`/`lineA.monsterCooldown` 读取（缺省 165/250、0/0/none；非法值告警并回默认；`hitCooldownMode` 经 `readPolicy` 枚举校验）。 | 72,118 B 05:10:51 `079f0051e6c4d92ef1c2b1d0291be08a2d5121c29218d7ac33c8fbc892dcc069`（含 t100 的 TOWN_DASH_ENABLED 改动） |
| `web-client/src/data/battleTiming.ts` | 新增导出 `PLAYER_COMBO_REATTACK_THRESHOLD_MS = 165`（[待证] 说明）；`COMBO_RESET_GRACE_MS = 250` 保留。 | 32,975 B 05:10:55 `64fc811de79f5cbd70c0073089b0b8eb4a8f6665911f190df0bfe2cdafbdb9a6` |
| `web-client/src/data/profiles/ch12.profile.json`（+ `core/sim/profiles/ch12.profile.json`、`docs/design/examples/a12-baseline.profile.json` 字节一致） | L111 `"scalePolicy": "legacy"` → `"divide"`。 | 22,140 B 05:05:42 `afdb7a81cfefc67a1a6454de7802d85860e710287d24266d62a8128fc80bcb5d` |
| `web-client/src/data/profiles/ch12.lineA.json`（+ `core/sim/profiles/ch12.lineA.json` 字节一致） | 新增 `playerCombo`（`reattackThresholdMs:165`、`resetGraceMs:250`、`provisional:true`、source）与 `monsterCooldown`（`initialCooldownMs:0`、`initialCooldownStaggerMs:0`、`hitCooldownMode:"none"`、`provisional:true`、source）。 | 8,229 B 05:16:55 `de04ca71f70cc4f45c3c3c8d8d9e62dd540475f917c90ea47a3ea6072008fff0` |
| `web-client/src/data-pvf/profiles.ts` | `A12_BASELINE_PROFILE.monster.attackSpeed.scalePolicy`: `legacy` → `divide`（L207）。 | 33,506 B 05:05:42 `8aeb7bf641cbcae4b621bc59789ad8e60cffb46f8fc5dfb0615629bfb7f28c67` |
| `web-client/src/data/profileData.ts` | 用 `node tools/gen-profile-data.mjs` 机械重生成：`CH12_PROFILE.scalePolicy=divide`、`CH12_LINEA.playerCombo/monsterCooldown`。 | 41,911 B 05:16:59 `8d30bc77d3a4ae45cf2c4b1644c8f84ea40c1a3921b8c053a9b8099f46c11e2c` |
| `web-client/src/data-pvf/schema.ts` | `monster.attackSpeed.scalePolicy` 的 `description` 改为 t102 口径（divide 默认/PVF 语义依据/EXE 消费点未定位；legacy=显式 opt-in 旧不缩放基线）。enum/结构未变。 | 39,580 B 05:31:08 `fd1f21a4d06b77fac6a0fc74c3d8985ddc371c679df70f97e8f9959c37e3e402` |
| `web-client/src/data-pvf/types.ts` | `MonsterAttackSpeedCoefs.scalePolicy` 的 JSDoc 改为 t102 口径（divide 默认；legacy=显式 opt-in）。 | 10,196 B 05:31:13 `a983f7d903e90a3b24bdb28a46ba08185da517fc1048cf0d3b5f74e10041bac4` |
| `web-client/tests/battle/t102-attack-speed.test.ts`（新） | 5 个 node:test（见 §4）；t107 加固为 6 个（新增 `T102-REAL-ANI-R13`，见 §4/§7）。 | 28,332 B 06:02:19 `5b5fcc93e4fdf353de4837dbab7d68ff8a40aa077d0e870634e7a67c93a74075`（t107 快照；t102 交付时为 17,240 B 05:29:20 `55aca479…`） |
| 旧测试断言同步（默认翻转导致） | `tests/data-pvf/combatMonster.test.ts`（894bcb80… 05:16:26）、`t48CombatData.test.ts`（4735e5ea… 05:16:26）、`t55AttackAni.test.ts`（9b7c4f6e… 05:14:43）、`t84PolicyFields.test.ts`（704771e6… 05:16:34）；`tests/battle/t55-monster.test.ts`（6d1a38ef… 05:15:19）、`t80-engine-audit.test.ts`（bf97d42d… 05:15:28）、`t88-monster-facing.test.ts`（03f0aaf3… 05:15:36）；`tests/acceptance/data-acceptance.test.ts`（c55bf936… 05:17:51）。全部按 t102 新默认翻转（divide 600/1300、冷却 3750/1500 不乘 jitter；legacy opt-in 保留旧形态断言）。 | 见各文件 |
| `web-client/scripts/audit/behavior-models.json` | `monster.attackSpeed`：`current.expectedDefaultPolicy` `legacy`→`divide`；`current.optInPolicy` `divide`→`legacy`；`optIn.values` `["divide"]`→`["legacy"]`、`label` `legacy`；新增 `reference.mode='divide'`（参考基准：÷scale、冷却不乘 jitter）；legacy/description 文本同步。 | 9,171 B 05:19:28 `30936632a6f4c552f9de0ce67d259b3af8a042138f95306756198d01d3884e12` |
| `web-client/scripts/audit/scan-behavior-drift.mjs` | `evaluateAttackSpeed`：支持 `model.reference.mode`（divide=round(base/scale)、冷却 attackDelay/scale 不乘 jitter；legacy=旧基线）；样本新增 `referenceMode/referenceScale/referenceWindupMs/referenceTotalMs/referenceCooldownMs`；stats 新增 `referenceMode/reference`；blocker 文案随基准；`DEMOS['t80-attack-speed']` label 改为 `t80-attack-speed-legacy-unscaled-default`。 | 54,455 B 05:20:30 `cb52fec2ba803ef275628435e6a6dfe96d092da55eac4ed44218c49a0d926b76` |
| `web-client/scripts/audit/fixtures/t80-attack-speed-scale.ts` | **语义反转**：原强制默认 `divide`（t102 后已是期望默认，不再构成反例）→ 现强制默认 `legacy` 不缩放（未 opt-in），验证门禁仍拦截。 | 1,980 B 05:20:30 `f1301c178b410c95f28b23c278ede39fec16f2f77ebcd66fbb531815efe4b713` |
| `web-client/scripts/audit/scan-unverified-semantics.test.mjs` | t85 三处断言同步：① 默认四模型 PASS（expectedDefaultPolicy=divide、referenceMode=divide、policiesSeen 含 divide）；② t80-attack-speed 反例改为 legacy 形态（drift 500/1052=47.5%、ratio 0.2..2、goblin 400 current 220/520、reference 550/1300、defaultPolicyReplacementSamples=1052/1052）；③ opt-in 用例改 `legacy`（driftSamples 500、profilePolicy=legacy）。 | 36,256 B 05:23:02 `f3abe98d5eeb9398ea8e629310df1e64ac28e8217f36faae7790ad96878e1717` |
| `docs/audit/pvf-semantics-evidence.json` | `provisionalFallbacks.entries` 的 `ext:monster.attackSpeed.scalePolicy`：`value` `legacy`→`divide`；`source/note/recommendation` 改 t102 口径（PVF 语义依据、EXE 消费点未定位）；`webRefs` 行号更新（monsterAi 531/532/540/545；ch12.profile.json 111 `divide`）；`sources` 追加 t102；jitter 两键 `note` 加「t102 默认不乘 jitter（1.0），仅 legacy 才消费」；`updatedAt` 2027-01-02 05:30、`updatedBy` 同步。旧 140 条与 summary 140 不变。 | 294,642 B 05:26:53 `ef69a0f64768536f226372de1c503962d707f86fac0db0036dc8594190defb70` |
| `docs/audit/pvf-semantics-evidence.md` | 头部追加 t102 更新记录；L469/470 jitter 行加 t102 说明；L522 条目 86：`legacy`→`divide`、值/说明/行号（532）同步。 | 129,882 B 05:27:15 `f5741d4f0ede64629f69e7051c6c7f8b409bcda1d6236fa2264ce3cc469a5c83` |
| `docs/design/unverified-semantics-policy.md` | §3 R9 子规则（attackSpeed 期望默认/optIn 改为 divide/legacy + t102 说明）；§5 命令/夹具说明；§5.8 模型与 optIn 定义；t102 当前结果段。 | 55,955 B 05:27:42 `263240a571488130d706c836c2ad50667660c3caa618e9c4a9754abbe1ab7681` |
| `docs/impl/battle-feel.md` | 节奏段（t102 默认 divide、cooltime 索引、jitter 默认 1.0）；新增「t102 怪物自造项去除（profile 可覆盖）」段；攻击动作/动画时钟段补 `.act [BASE ANI]` 攻击时序与 `[CASTING]` 不作时长。 | 85,877 B 05:27:57 `c67e17286a0c24d732b0d0f15b2b5b02cfffd0742e894f696f483f30e5e20318` |

## 3. 数值对照（walk 无关；仅怪物攻击/频次与玩家连段阈值）

### 3.1 goblin 400（`[attack speed] 400`，`attack1.ani` 5 帧 80/80/80/80/200 = 520ms、首个 0x0F 帧起点 240ms；`[attack delay] 1500`，无 `[cooltime]`）

| 项 | t102 前（默认 legacy） | t102 后（默认 divide） | 说明 |
|---|---|---|---|
| windupMs | 240 | **600**（240 / 0.4） | 命中时点；t95 §3.4 候选值 |
| totalMs | 520 | **1300**（520 / 0.4） | 动画总时长；命中提前 2.5× 问题修复 |
| `nextAiCooldownMs`（攻击结束） | 1387.5（1500×0.925，jitter） | **3750**（1500 / 0.4，不乘 jitter） | 旧 jitter 0.75+rand×0.35 默认去除 |
| 两击间隔（发起→下次可发起，估） | ≈ 520 + 1387.5 = 1907.5ms | ≈ 1300 + 3750 = 5050ms | 粗估（未计 AI 距离/受击） |
| legacy 显式 opt-in | — | 240/520、冷却 1500×0.925=1387.5、抽 1 个随机数 | 完全复现旧行为 |
| attackSpeed=2000（scale 2） | 220/520（不缩放） | 220/2=110、520/2=260 | divide；legacy 才 220/520 |
| 无 attackAni 的回退（旧式无 motion 解析） | 220/520 | 220/0.4=**550**、520/0.4=**1300** | `timingSource='fallback'` |

### 3.2 botticelli / chiefmong（action-only，`[attack action]` 的 `.act`）

| 样本 | `[cooltime]` | `.act [SET ACTION][ATTACK] n` | t102 冷却（`cooltimeMs[n]`） | 说明 |
|---|---|---|---|---|
| botticelli | 24 项：0=30000、1..3=3000、4=30000、5/6=4000、7=20000、8..14=1000、15=6000、16=17000、**17=4000**、18=6000、19=1000、20=4000、21=1000、22=9000000、23=30000 | `Tongbae.act` → **17** | **4000ms**（原值，不乘 jitter、不除 scale；attackSpeed=850 也仍 4000） | 旧：`attackDelay`（缺省 1500）× jitter = 1125–1650ms；`cooltimeMs` 完全未用 |
| chiefmong | 3 项 `[500, 500, 500]` | `Attack_0.act` → **1** | **500ms** | 旧同上；`[attack info]` 全空（不直接攻击）仍由 .ai 语义决定（未接） |
| 索引越界/无 cooltime | — | — | 回退 `[attack delay]`：divide → `attackDelay / scale`（如 chiefmong attackSpeed 850：1500/0.85=1764.7，不乘 jitter） | `cooldownSource='attackDelay'` |
| 攻击时序 `.act`（`.act [MOTION][BASE ANI]`） | — | `attackActionAnis[0]` | **TS 解析成功**（真实 PVF 字节）：botticelli `tongbae.ani` 408 B → 7 帧 1330ms（无 0x0F）→ `{totalDurationMs:1330, source:'ani'}` → ÷scale 后 windup **665** / total **1330**（attackSpeed 1000）；chiefmong `attack_0.ani` 103 B → 2 帧 1200ms（无 0x0F）→ `{1200, source:'ani'}` → 600/0.85≈**706** / 1200/0.85≈**1412**（attackSpeed 850）；foreman `attack1.ani` 428 B → 5 帧 520ms、帧 3 有 0x0F → windup 240 / total 520 → ÷scale（attackSpeed 800 → 300/650）。无 0x0F 帧框 → 命中时点按 t65/A-05 provisional 回退 total/2（÷scale 前 665 / 600）。**只有 TS 解析失败/未缓存才回退 220/520（→÷scale 550/1300）** | `[BEHAVIOR][CASTING] ms` 不作时长（[待证]）；t95 python `ani_parser` 报错被误套到 TS（R13-F1 更正） |

### 3.3 初始冷却 / 受击冷却 / 玩家连段阈值

| 项 | t102 前 | t102 后 | profile 覆盖 |
|---|---|---|---|
| 怪物初始 `aiCooldownMs` | `650 + (i%4)*260`（i=0..3 → 650/910/1170/1430） | **0**（不施加初始冷却） | `monsterCooldown.initialCooldownMs`（650）/`initialCooldownStaggerMs`（260）可恢复 |
| 受击后 `aiCooldownMs` | `max(aiCooldownMs, hit.delayMs > 0 ? hit.delayMs : lineA.fallbacks.hitstunAfterHitMs)` | **不修改**（`hitCooldownMode='none'` 默认） | 显式 `'hit-delay'` 恢复旧行为 |
| 玩家可再攻击阈值 | 硬编码 `phaseMs >= 165`（基时长） | `lineA.playerCombo.reattackThresholdMs`（默认 165） | 任意数值可覆盖（如 200） |
| 连段窗口容差 | `COMBO_RESET_GRACE_MS=250` | `lineA.playerCombo.resetGraceMs`（默认 250）；`comboResetMs = ceil(durationMs + grace)` | 任意数值可覆盖（如 320） |
| 玩家攻速方向 | `÷scale`（`attr/1000`，与 `.chr` 注记一致） | **不变**（`÷scale`；PVF 注释 1000=100% 一致；EXE 消费点仍 [待证]） | — |
| 装备/称号 `[attack speed]` 加成 | 只取服务端 `0:2` 包 offset70；服务端只发 `.chr` 初值 + 可选 kv | **未变**（服务端限制，不在 0:2 包内；客户端无法获取，未伪造） | —（如实记为未达成） |

## 4. 测试

新增 `web-client/tests/battle/t102-attack-speed.test.ts`（5 个 node:test；t107/R13-F1 加固为 6 个，新增第 6 条真实 `.ani` 字节回归）：

1. **T102-DIVIDE**：goblin 400 默认 divide → 1300/600（`baseTotalMs=520/baseWindupMs=240`，`attackSpeedScale=0.4`，`attackSpeedScalePolicy='divide'`，`attackSpeedScaleApplied=true`）；590ms 未命中、600ms 命中；divide 显式同义；legacy 显式 opt-in → 520/240 且告警；无 attackAni 回退 divide → 550/1300。
2. **T102-COOLTIME**：botticelli `Tongbae.act` → `setActionAttackIndex=17` → `cooltimeMs[17]=4000`（`cooldownSource='cooltime'`、`attackIndexUsed=17`、`randomDraws.length=0`）；attackSpeed 850 仍 4000（不除 scale）；chiefmong `Attack_0.act` → `1` → `cooltimeMs[1]=500`；越界 → 回退 attackDelay/scale（1500/0.85=1764.7）；goblin 无 cooltime → divide 3750（不抽随机数）；legacy → 1387.5（抽 1 个）。
3. **T102-COOL-INDEX**：真实 `PvfCatalog.loadMonsterDef`（fake ResourceManager + 真实夹具）：botticelli `attackActionAnis[0]=…/tongbae.ani`、`attackActionAttackIndex[0]=17`、`cooltimeMs[17]=4000`；chiefmong `attackActionAttackIndex[0]=1`、`cooltimeMs=[500,500,500]`。
4. **T102-PROFILE**：`DEFAULT_PHYSICS_PROFILE.lineA.playerCombo` = 165/250、`monsterCooldown` = 0/0/none；`PLAYER_COMBO_REATTACK_THRESHOLD_MS=165`、`COMBO_RESET_GRACE_MS=250`、`resolveComboWindowMs(706,250)=956`；经 `parsePhysicsProfile(CH12_PROFILE, la)` 可覆盖到 200/320/650/260/hit-delay。
5. **T102-ANCHOR**：monsterAi（默认 divide、`cooltimeMs[attackIndexUsed]`、cooltime 原值、attackDelay/scale、legacy jitter）；dungeonEngine（`attackActionAnis?.[0]`、`attackIndex` 传递、`m.attackIndex = decision.attackIndexUsed`、`attackActionAttackIndex?.[0]`、初始冷却 0、受击 none、playerCombo 两处）；pvfCatalog（`attackActionAttackIndex` 收集）；tracked dist 存在性（未重建）。
6. **T102-REAL-ANI-R13（t107 新增）**：真实 PVF `.ani` 字节夹具（`tongbae.ani.bin` 408 B / `chief_attack_0.ani.bin` 103 B / `foreman_attack1.ani.bin` 428 B）→ `parseBinaryAni` 成功且 `diagnostics=[]`（tongbae 7 帧 1330ms、attack_0 2 帧 1200ms、foreman attack1 5 帧 520ms 帧 3 有 0x0F）→ `monsterAttackAniTiming` → 真实 `PvfCatalog.loadMonsterDef` 预载缓存命中 → `PvfDungeonEngine.prototype.monsterAttackAniInput` 返回 `{1330}/'ani'`、`{1200}/'ani'`、`{520,240,320}/'ani'` → `decideMonsterAction`：botticelli `timingSource='ani'` base 665/1330、windup/total 665/1330（attackSpeed 1000）；chiefmong base 600/1200、windup 706 / total 1412（850→0.85）；foreman 240→300/520→650（800→0.8）；仅未缓存时回退 220/520（botticelli scale 1 → 220/520；goblin 400 → 550/1300）。

旧断言同步（不改行为，只改期望数字/策略名/opt-in 形态）：`combatMonster.test.ts`（攻击冷却与 jitter/RB-05）、`t48CombatData.test.ts`（goblin 400 与 botticelli permilleBase=500 的 divide/legacy 切换）、`t55AttackAni.test.ts`（不传 attackAni 回退 550/1300、ani 600/1300、发起分支 600/1300 与 550/1300）、`t84PolicyFields.test.ts`（显式 divide 基线 + legacy opt-in 反例）、`t55-monster.test.ts`（T55-ATTACK-ANI 600/1300、ENGINE 600ms/1300ms、legacy 240/520）、`t80-engine-audit.test.ts`（T102 SA2-02 源码锚点）、`t88-monster-facing.test.ts`（T88-CLOCK 600/1300、550/1300；循环上限 140、结束 tick 77–81）、`data-acceptance.test.ts`（AI-06 基础冷却 1500、goblin divide 550/1300/3750、legacy 220/520/1387.5）。

| 测试命令（cwd=`web-client`） | 结果（t107 复核 06:04–06:05 快照；t102 交付时 05:32–05:33 同绿，见 §7） |
|---|---|
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t102-attack-speed.test.ts` | **6/6 pass**（t102 交付 5/5；t107 新增 T102-REAL-ANI-R13） |
| `… --test tests/battle/*.test.ts` | **118/118 pass**（t102 交付 117/117；+T102-REAL-ANI-R13） |
| `node --experimental-transform-types --test tests/data-pvf/*.test.ts` | **161/161 pass** |
| `npx tsc -p tests/data-pvf/tsconfig.json --noEmit` | exit 0 |
| `… --test tests/acceptance/*.test.ts` | **41/41 pass**（含 MOVE-06、AI-06） |
| `… --test tests/physics/*.test.ts` | **47/47 pass** |
| `… --test tests-integration/*.test.ts` | **11/11 pass** |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/*.test.ts` | **65/65 pass** |
| `node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test tests-protocol-ui/*.test.ts` | **32/32 pass** |
| `npx tsc --noEmit` | **exit 0** |
| `npm run test:wasm` | ALL WASM GOLDEN PASSED：5 files / 1140 frames / 100% bit-exact |
| 临时 outDir `npm run build -- --outDir %TEMP%\t102-dist-check --emptyOutDir` | exit 0（`✓ built in 1.32s`）；tracked dist 未动：`index-CceF_ZJN.js` 736,625 B 22:22:36 `20e40a6f…` |
| `node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs` | **21/21 pass** |

## 5. 门禁 / 证据同步（05:32–05:33 复跑；t107 06:04–06:05 复核：行为门禁默认/`--strict` exit 0、`--demo t48`/`--demo t80-attack-speed` exit 2、主门禁默认/`--strict` exit 0，见 §7）

| 门禁 | 结果 |
|---|---|
| `node web-client/scripts/audit/scan-unverified-semantics.mjs --out …/unverified-semantics-report.json --quiet` | **exit 0**；`summary {blockers:0, warnings:0, infos:50, consumedSemantics:107, fallbacks:132, fallbackConsumed:40, codeMagic:916, commentMagic:433, ignoredHits:463}` |
| 同上 `--strict --quiet` | **exit 0** |
| 主门禁 `--demo t49 --quiet` | **exit 2**（期望） |
| `node web-client/scripts/audit/scan-behavior-drift.mjs --out …/behavior-drift-report.json --quiet` | **exit 0**；`{blockers:0, warnings:0, infos:0, models:4}`；attackSpeed：`total=1052 drift=0 invalid=0 explicitOptIn=false profilePolicy=divide expectedDefaultPolicy=divide policiesSeen=[divide] defaultPolicyReplacementSamples=0 referenceMode=divide` |
| 同上 `--strict --quiet` | **exit 0** |
| 行为门禁 `--demo t48 --quiet` | **exit 2**（不退化） |
| 行为门禁 `--demo t80-attack-speed --quiet` | **exit 2**：`R9-opt-in-required` + `R9-behavior-drift`（drift 500/1052=47.5%，ratio 0.2..2，goblin 400 current 220/520，reference 550/1300，`defaultPolicyReplacementSamples=1052/1052`） |
| `t80-pushaside` / `t80-hitstun` demo | 未改（沿用 t85；自检 21/21 覆盖） |
| 证据表 | `docs/audit/pvf-semantics-evidence.json`（`ext:monster.attackSpeed.scalePolicy` value=`divide`、note/recommendation/sources/webRefs 同步；jitter 两键 note 加 t102；updatedAt 05:30）、`docs/audit/pvf-semantics-evidence.md`（头部 t102 更新记录 + L469/470 + L522 条目 86）；`summary` 140 / `provisionalFallbacks.entries` 89/90 条数未变 |
| 规范/实现文档 | `docs/design/unverified-semantics-policy.md`（R9 子规则/optIn 定义/夹具/当前结果）、`docs/impl/battle-feel.md`（节奏、t102 自造项去除、攻击动画） |

**门禁语义变更说明**：`behavior-models.json` 的 `monster.attackSpeed` 参考基准由「旧 Web 不缩放」改为 `reference.mode='divide'`（动作时长/windup ÷ scale、冷却 attackDelay/scale、不乘 jitter）；`expectedDefaultPolicy='divide'`、`optIn.values=['legacy']`。因此 `--demo t80-attack-speed` 的夹具语义反转为「强制默认 legacy 不缩放（未 opt-in）」——它仍验证 R9-opt-in-required + R9-behavior-drift（exit 2），但拦截的是「未 opt-in 的旧基线」而非「未 opt-in 的 ÷scale」。R9 规则本身（默认路径出现未 opt-in 的替换 → blocker）不变；t85 的自检测试三处已同步新期望（21/21）。

## 6. 遗留 / 待证（不得写成 PC 事实）

1. **EXE 的攻速→动画帧时长消费点未定位**（t95 §2.2/§6#1）：`.mob/.chr [attack speed]` → `+0x63C/+0x644` 原值存储已证（PVF/IDA 高），但「时长 ÷ scale」只是 PVF 注释语义依据，**EXE 未实证** → 代码与证据表均标 provisional；若后续定位到真实公式再替换（`divide` 默认与 `legacy` opt-in 均可切换）。
2. **`.act [BEHAVIOR][CASTING] ms` 单位/语义未证**（t95 §6#4）：目前未用作动作时长（action-only 怪取 `[BASE ANI]` 的 `.ani` 帧时序）。**更正（R13-F1）**：botticelli `tongbae.ani`、chiefmong `attack_0.ani` 在 TS 中**解析成功**（真实 PVF 字节实测：408 B 7 帧 1330ms / 103 B 2 帧 1200ms，diagnostics=[]；`loadMonsterDef` 缓存命中、`monsterAttackAniInput` 返回 `{totalDurationMs:1330/1200, source:'ani'}`），`decideMonsterAction` 以 `timingSource='ani'` 的 1330/1200 ÷scale 计算（botticelli 665/1330；chiefmong 600→706 / 1412）；无 0x0F 帧框 → 命中时点按 t65/A-05 provisional 回退 total/2。**只有 TS 解析失败或未缓存 `.ani` 才回退 220/520（→÷scale 550/1300）**。t95 python `ani_parser` 的 unknown prop tag 报错不代表 TS 失败（此为 t102 报告错误来源）。`[SET ACTION][ATTACK] n` 作为 `[cooltime]` 索引是 t95 的推断 [待证]；当前每次攻击仅用 `[attack action][0]`（多动作轮转需 `.ai`）。
3. **`.ai` 决策未接入**：`[think term]`/`[destination change term]` 节拍仍为 t66 撤销状态（每 tick 直接 decide）；`is the skill in cooltime()` 门控、`Action.ai` 返回动作号、`[intelligence]` 未接 → 多招轮转与真实 AI 选招仍与 PC 有差距（t95 §3.5 #12）。
4. **初始冷却/受击时机/连段窗口/可再攻击阈值**均为旧 Web 自造，PC 未定位（t95 §6#2/#9）：现默认 0/none 与 165/250（保持现值），均经 `lineA.monsterCooldown`/`lineA.playerCombo` 可覆盖，待 t4 实机校准。
5. **装备/称号 `[attack speed]` 加成不在 `0:2` 包内**（服务端只发 `.chr` 初值 + 可选 kv；t95 §6#7）：客户端无法获取真实装备攻速加成，**未达成、未伪造**（不改 Java）。
6. **`.mob [attack speed]` 是否线性除 / windup 时点（0x0F 帧起点 vs 帧末）**：EXE 未证；命中时点仍取首个 0x0F 帧起点（t65/A-05 provisional）。
7. **`schema.ts` 的 `description` 文本更新**不会影响校验（enum 未变）；`t84` 自检以 `validateVersionProfile` 验证通过（data-pvf 161/161）。
8. 并行任务：t103（拾取动画）等改 `dungeonEngine.ts`/`main.ts` 其它区段；快照时间/哈希见 §2 表。**tracked dist 已由 captain 于 05:35:11 统一重建为 `dist/assets/index-BlZU7o4C.js` 746,584 B `096e5019448f325b…`**（§2 的 `index-CceF_ZJN.js` 为 t102 当时未重建快照）；t107 未再重建/覆盖 dist。
9. **R13-F4（t107 记录，不改产品逻辑）**：`web-client/src/pvfCatalog.ts:3176` 的 `loadMonsterDef` 只把 `[stay,move,attack,damage,damage2,down,overturn]` 交给 `readAnis` 预载，**未纳入 `attackActionAnis` 中非 `attack[0]` 回填路径的其他 `.act [BASE ANI]`**。当前引擎每次攻击只用 `attackActionAnis[0]`（botticelli `tongbae.ani`、chiefmong `attack_0.ani`、foreman `attack1.ani` 实测均缓存命中，见 `T102-REAL-ANI-R13`），因此当前行为不受影响；未来 `.ai` 接入多动作轮转时，需要把这些 `attackActionAnis` 一并预载，或在 `monsterAttackAniInput` 中对未缓存的 `aniPath` 懒读 `res.readAnis([aniPath])`（当前二者均未做）。

## 7. 复审更正记录（round-13 → t107，2027-01-02 05:58–06:05）

`docs/review/battle-feel/round-13.md`（verdict=needs_revision）确认 t102 产品代码、最终 tracked dist 与验收均通过，**唯一 medium 为文档事实错误 R13-F1**，另有 R13-F2/F3/F4（low，测试/文档/记录）。t107 只改文档与测试（+ 真实 `.ani` 字节夹具），**不改产品逻辑**：

| Finding | t102 交付时位置 | t107 更正 / 修复 |
|---|---|---|
| **R13-F1（medium）** | §1 表「`.act` 攻击动画」行（原 L18）、§3.2 表「攻击时序」行（原 L69）、§6 第 2 条（原 L130） | 三处原称 botticelli `tongbae.ani`/chiefmong `attack_0.ani`「特殊 tag `.ani` 解析失败 → undefined → 仍回退 220/520」**为事实错误**（把 t95 python `ani_parser` 的 unknown prop tag 报错误套到 TS）。**真实 PVF 字节实测**：TS `parseBinaryAni` 成功解析（tongbae 408 B、7 帧、1330ms、loop=false；attack_0 103 B、2 帧、1200ms；均 `diagnostics=[]`）；`loadMonsterDef` 缓存命中；`monsterAttackAniInput` 返回 `{totalDurationMs:1330, source:'ani'}` / `{1200, source:'ani'}`；`decideMonsterAction` 以 `timingSource='ani'` 的 1330/1200 ÷scale：botticelli（attackSpeed 1000）→ **665/1330**；chiefmong（850）→ 600/0.85≈**706**、1200/0.85≈**1412**；无 0x0F 帧框 → 命中时点按 t65/A-05 provisional 回退 total/2（665；chiefmong ÷scale 前 600）。foreman `attack1.ani` 428 B / 5 帧 / 520ms / 帧 3 有 0x0F（240/320）→ attackSpeed 800 → 300/650。**只有 TS 解析失败或 `.ani` 未缓存才回退 220/520（divide → 550/1300）**。三处已更正；新增 `T102-REAL-ANI-R13`（§4 第 6 条）以真实字节回归 parseBinaryAni → monsterAttackAniTiming → 真实 loadMonsterDef 缓存 → `PvfDungeonEngine.prototype.monsterAttackAniInput` → `decideMonsterAction`；新增夹具 `tests/data-pvf/fixtures/tongbae.ani.bin`（408 B `bf1618af7a6d733f63fb0ed177d467c026c400182b69c8773e8c7fbc23f9aa8e`）、`chief_attack_0.ani.bin`（103 B `2b39836ab7942e0fc67f72304bd9281db04e5fbbab356847973e34e705015f95`）、`foreman_attack1.ani.bin`（428 B `fbf8e47b2456cad7a9703e0d61b1e19b42d32191385ce2af8cb7d9e8e627964f`），并在 `fixtures/README.md` 登记。 |
| **R13-F2（low）** | `tests/battle/t102-attack-speed.test.ts` T102-ANCHOR 末尾（原 L237） | 原断言硬编码旧 dist 文件名 `dist/assets/index-CceF_ZJN.js`（已随 05:35:11 重建删除；`if (fs.existsSync(...))` 使断言静默跳过、形同虚设）。t107 改为：若 `dist/index.html` 存在，从其 `src="./assets/index-*.js"` 读出当前入口名，断言该入口存在且非空、`dist/assets` 只存在该 `index-*.js` 入口（不再硬编码任何会过期的文件名）。 |
| **R13-F3（low）** | `docs/verify/t100-town-movement.md` §3 数值表 | 已在 t100 报告补口径：t97 实测 PC 城镇约 **220 px/s 是 640×480 屏幕可见像素**；web 的 **143 是 `DEFAULT_PHYSICS_PROFILE.movement.walk.x`（EXE 内部常量/单位体系）**，两者**不是同一单位体系，不能直接等同或换算**；143 不是 PC 实测值。 |
| **R13-F4（low，记录）** | `web-client/src/pvfCatalog.ts:3176`（`aniPaths` 预载清单） | 已记入 §6 第 9 条：当前 `attackActionAnis[0]`（三怪）缓存命中；非 `attack[0]` 的 `.act [BASE ANI]` 未预载，仅未来 `.ai` 多动作轮转需预载或懒读——本次不改产品逻辑。 |
| 非 finding 小疵 | §3.2 表头「攻击攻击时序」 | 已改为「攻击时序 `.act`（`.act [MOTION][BASE ANI]`）」。 |

**t107 验证（06:04–06:05，cwd=web-client / 仓库根）**：`npx tsc --noEmit` **exit 0**；`tests/battle/t102-attack-speed.test.ts` **6/6**；`tests/battle/*.test.ts` **118/118**；`tests/data-pvf/*.test.ts` **161/161**；`tests/acceptance/*.test.ts` **41/41**；行为门禁默认/`--strict` **exit 0**；`--demo t48` **exit 2**、`--demo t80-attack-speed` **exit 2**；主门禁默认/`--strict` **exit 0**。tracked dist 未动：仍 `dist/assets/index-BlZU7o4C.js` 746,584 B 05:35:11 `096e5019448f…`（`dist/assets` 只有 `index-BlZU7o4C.js`/`index-CoKsg9pB.css`/`pvfWorker-C4lLI55x.js`）。
