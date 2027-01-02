# 未实证语义使用规范（Anti-Regression Policy for Unverified PVF Semantics）

> 文档：`docs/design/unverified-semantics-policy.md` · t58（architect，2027-01-01）· 规范 v1.0
> 触发：用户 2027-01-01 14:18「这种类似的错误不要再犯」。事故：[fixed] 误判（t49）与 provisional 回退值静默消费。
> 配套：门禁 `web-client/scripts/audit/scan-unverified-semantics.mjs`、自检 `web-client/scripts/audit/scan-unverified-semantics.test.mjs`、复审清单 `docs/review/checklists/unverified-semantics.md`、种子证据表 `docs/design/examples/pvf-semantics-evidence.json`、t56 权威证据表 `docs/audit/pvf-semantics-evidence.json`、t57 审计 `docs/audit/unverified-semantics-misuse.md`、t11 方案 v1.3 增补（`docs/design/web-parity-plan.md` §11）。
> 写范围：仅文档 + 只读扫描工具/测试；不改产品源码。

---

## 1. 事故复盘（为什么要这份规范）

| 时间 | 事件 | 后果 |
|---|---|---|
| 之前 | t3 §10 U7 明确：`.map [monster]` 的 `[fixed]`/`[ratio]` 语义**未实证**（只有样本与统计，没有伪代码/实测证据） | 已给出「未实证」结论 |
| t49 | 引擎把 `.map [monster]` 的 `[fixed]` 标记解释为 **「原地不追击」**：`if (m.fixed) → 丢弃 chase dx/dy / stay`（见 `dungeonEngine.ts` t55 注释、`docs/test/acceptance-matrix.md:291/306/322`） | **几乎所有怪物站桩**：全量 `.map [monster]` **16,222 行中 16,219 行带 `[fixed]`（99.98%；任务描述写作约 99.4%，以实测比值为准）**，且 `[fixed]` 与 `[normal]` 共存 16,000 行 → 按该推断所有「普通」怪都不该移动，自相矛盾 |
| t51/t53 | 复审把 `[fixed]` 记为 provisional passed；t43 验收也把它当 provisional 通过 | **没有反例回归检验**，错误推断未拦截 |
| 用户实机 | 「怪物不会动」 | 返工：t55 撤销 `[fixed] → 不追击`，`fixed` 仅保留为诊断字段（`if (m.fixed === true) warnOnce(...)`，不限制移动） |
| 2027-01-01 14:18 | 用户要求「这种类似的错误不要再犯」 | 本规范 + 门禁 + 复审清单（t58） |

**同时暴露的第二类问题**：若干 **provisional 回退值**（`220/520` 风阻/总时长、`72/180` 攻击距离、`0.65` yScale、`0.28` 暴击、`1.5/1.08` 暴击/背击倍率、`1.65/0.13` 技能倍率、`700/25000/2400` 冷却钳制、`16/3` MP 缺省、`42/28` 容差等）**长期被静默当真实行为消费**。t48 已把它们集中进 `web-client/src/data-pvf/combat.ts` 的 `PROVISIONAL_FALLBACKS`（经 `resolveCoef` 走 `warnings`/`fallbackUsed`），但仍有少量 **直接读取 `PROVISIONAL_FALLBACKS[...]` 且未走告警** 的位置（门禁已列为 warning，见 §6 演示输出）。

**根因（两条都要防）**
1. **语义靠名字/直觉推断**：`[fixed]` 看起来像「固定」，就被当成限制移动；没有做「两条独立证据 / 反例检验」。
2. **provisional 被当成正确**：复审/验收把「标了 provisional/显式回退」当成通过条件，而没有检查它是否被当作真实行为、是否有覆盖率/反证矛盾。

---

## 2. 实证等级定义（唯一权威口径）

| 等级 | 定义（进入条件） | 允许用途 | 禁止 |
|---|---|---|---|
| **verified** | **≥2 条独立证据**：例如 ① IDA 反汇编/伪代码/地址级静态证据，② PVF 全量数据/服务端脚本/动态实测中的另一类；或已有反证检验通过与来源。仅「同名统计」不算第二条 | 可作为玩法行为依据 | 仍需在代码注释/证据表标来源 |
| **provisional** | 有依据但不完整（单一来源、统计中位/样本、字段名/注释说明）或**历史 web 回退值**；**或**属于已验证公式但系数未定位（如 t2 §5.3 的暴击/背击合成） | **仅允许：显式回退 + 去重告警 + 登记表**（`resolveCoef`/`resolveCoefRange` → `warnings`/`fallbackUsed`；或 `warnOnce` 诊断）；必须在证据表/回退表登记，复审与验收可见 | 禁止静默当真实行为；禁止在验收中把 provisional 当「语义已正确」 |
| **unverified** | 没有直接行为证据：只有名字、位置、单点观测、统计；或证据互相矛盾（如 `[fixed]` 高覆盖+与 `[normal]` 共存的反证） | 只允许：**解析保留 + 诊断**（不进玩法判定）；若必须参与行为，只能走显式 provisional 回退 + 告警 + 登记，且需复审特别批准 | **禁止用于限制性玩法语义**（限制移动/追击/攻击/状态）；禁止凭名字推断 |
| **unknown** | 含义完全未知、未盘点 | 同 unverified：解析保留/诊断；不得进玩法 | 不得参与玩法行为 |

补充：
- 证据等级以**权威证据表** `docs/audit/pvf-semantics-evidence.json`（t56 产出）为准；未落盘时门禁读取种子表 `docs/design/examples/pvf-semantics-evidence.json`（本任务建立，t56 落盘后自动优先）。
- `independentSources`（独立来源数）少于 2 的条目**不得标 verified**（最多 provisional）。
- 统计覆盖率必须带 `coverage: { present, total, ratio, source }`（来源可追溯）。

---

## 3. 强制规则（R1–R10；复审/验收逐条检查）

**R1（标注义务）**：任何 PVF 标记/字段/常量用于**玩法行为**前，必须在**文档 + 代码注释 + 证据表**三处可追溯地标明：实证等级（verified/provisional/unverified/unknown）+ 来源（IDA 地址/PVF 统计/服务端脚本行/文档路径）。无来源 = 未登记。
**R2（provisional/unverified 仅显式回退+去重告警+登记表）**：provisional/unverified 只能作为「显式回退（`PROVISIONAL_FALLBACKS`/profile 的 provisional/unverified 系数）+ 去重告警（`warnOnce`/`warnings`→`warnCombatOnce`，同键不刷屏）+ 登记表（证据表/回退表）」使用；**禁止静默当作真实行为**。直接读取回退表而不产生告警/诊断 → 违反 R2（门禁 warning R4）。
**R3（高频标记不得限制玩法）**：**出现率 ≥ 90% 的 PVF 标记（如 `[fixed]` 99.98%、`[normal]` 98.63%）不得作为限制性玩法语义**（不得限制移动/追击/攻击/行动/状态），除非有反证之外的**独立实证**（伪代码/实测）证明该语义；仅当证据表 `evidenceLevel=verified` 且 `independentSources≥2` 且带明确反证/伪代码来源时才可豁免（须记录豁免依据与批准人）。
**R4（语义判定至少两条独立证据或标未确认）**：一个标记/字段的语义判定必须**至少两条独立证据**（不同类型）；不足则标 **未确认（unconfirmed/provisional）**，不得凭名字/直觉推断。**点名 `[fixed]` 事故**：`[fixed]` 的唯一「证据」是名字与字段位置；实际反证（99.98% 覆盖、与 `[normal]` 共存、服务端 `DungeonCatalog.java:323-356` 不消费它）全部指向「不是不移动」——却被当成了「原地不追击」。
**R5（复审与验收逐项三核对）**：复审/验收必须逐项核对 **「标记/字段（或常量） → 消费点（file:line + 上下文） → 实证来源（等级+两条证据）」**；**provisional 通过 ≠ 正确语义**——provisional 只能证明「标了/会告警/有登记」，不能证明「语义正确」。验收矩阵中必须单独列出 provisional 项及其风险（t18 教训同理：未达成/阻塞不得标通过）。
**R6（反例回归）**：每个高风险语义消费（尤其高频标记、限制性行为、`provisional` 回退）必须有至少一个**反例回归夹具**（例如 t49 的 `fixtures/t49-fixed-misuse.ts` 与 t55 正确形态 `fixtures/t55-fixed-diagnostic.ts`）；门禁演示/自检必须能复现「事故形态被拦截、正确形态通过」。
**R7（门禁可执行，不可绕过）**：改动涉及 PVF 标记/字段消费、`PROVISIONAL_FALLBACKS`、`monsterAi/combat/battleTiming/dungeonEngine` 的数值；必须在复审前运行本门禁并把报告（JSON + 退出码）附到复审记录；**blocker（exit 2）不得通过复审**；warning 必须在复审记录中逐条答复/修复或登记 waiver。
**R8（事故升级）**：发现「类 [fixed] 的错误推断」（凭名字/直觉把未实证/高频标记用于限制性玩法语义，或 provisional 被当真实行为且无告警/登记）→ **直接判 blocker**，不得以「provisional passed」或「已告警」放行；触发修复并复测反例回归。
**R9（行为漂移 / 未校准，t76 新增）**：「本次改造把旧 Web/已验证行为替换为未实证数据值或未实证公式」的消费点——**即使有 warnings/fallbackUsed/登记也不得放行**。机械判定（`scan-behavior-drift.mjs` R9-behavior-drift）：对数据驱动的行为模型，真实数据（`analysis/pvf/params/*.json`）跑当前实现 vs「旧 Web 参考行为」（回退表 `legacy*` 键或 `behavior-models.json` 的 legacy 定义），当**与旧行为量级差 > 1.5×（`driftRatio`）的样本数 ≥ 5 且占比 ≥ 10%**，且 profile 系数未 `verified` → **blocker**；必须回退到旧行为/已实证值，或在证据表/profile 提供校准证据（`verified` 数值 + before/after 与来源）才可免于 R9。`moveSpeed<=0` 被模型抬起为会动 → R9-zero-lift blocker；每 tick 步长 > 停步阈值且实现无 `clampMonsterChaseStep` 截断 → R9-step-exceeds-stop warning；速度 > 玩家 dash×1.5（`maxSpeedVsPlayerDash`）→ R9-speed-vs-player-dash warning。**t48 旧形态**（`moveSpeedPxPerSec = speedRaw * toPx.value`，toPx 回退 1.0 仅告警、旧 clamp 被移除）→ 993/1052 样本漂移（94.4%，最大 15.87×）→ BLOCK；**t73 修复后的实际代码**（回退旧包络 + 告警 + 登记）→ 0 drift、PASS。仅「回退值未校准、行为未变化」保留 warning/清单（不阻断 R9）。
**R9 子规则「回退必须显式 opt-in」（t85 新增；t102 更新 attackSpeed 方向）**：未实证公式（旧近似/旧 Web 公式）替换已验证行为**只能作为显式 profile opt-in**（t102 起：`monster.attackSpeed.scalePolicy='legacy'`（旧 Web 不缩放）、`lineA.pushAsidePolicy='legacy-go-times-3.6'`、`lineA.hitRecoveryPolicy='web-formula'`）；**默认路径**（profile 未设该字段，或设为期望默认 `'divide'`/`'reaction'`/`'pc-evidence'`）必须维持已验证/期望行为（t102：attackSpeed 默认由 `legacy` 翻转为 `divide`，依据 t95 §2.2/§3.5 PVF `.mob [attack speed]` 注释「1000=100%，调节该动画整体速度」的语义依据；EXE 消费点未定位 → 仍 provisional，不得写成 EXE 实证）。机械判定：模型探针的输出策略不等于 `expectedDefaultPolicy`（或 hitReaction 出现 `pushApplied=true`）且 profile 未显式 opt-in → **`R9-opt-in-required` blocker**（即使有 warnings、`fallbackUsed`、常量登记也不得放行）；profile 显式 opt-in → 仅 `INFO-explicit-opt-in`（opt-in 不是 blocker 依据，但报告必须可见）。门禁按 `behavior-models.json` 的 `models[].optIn`（`profilePath`/`values`）与 `current.expectedDefaultPolicy` 判定，模型三类：**monster.attackSpeed**（t102 默认 divide：动作时长/windup ÷ attackSpeedScale，无 `[cooltime]` 时冷却 = attackDelay ÷ scale、不乘 jitter（goblin 400 → windup 600/total 1300/冷却 3750）；参考基准 `reference.mode='divide'`；旧 Web 不缩放 `legacy` 220/520 + 冷却 attackDelayMs×jitter 现为显式 opt-in；未 opt-in 的 legacy 形态以 goblin 400 → 220/520/1387.5 为反例）、**monster.hitReaction**（reaction 800/400，不消费 `.atk [push aside]`；旧形态默认 ×3.6 → kb=30 得 108）、**monster.hitstun**（pc-evidence 199ms；旧形态默认旧 web 公式 220..560）。t102 同时：`[cooltime][attackIndex]` 原值 ms 直接消费（不乘 jitter、不除 scale）；jitter 默认 1.0（仅 legacy opt-in 才乘 0.75+rand×0.35）；怪物初始冷却与受击后 `max(aiCooldownMs, hit.delayMs)` 自造项去除（默认 0 / `hitCooldownMode='none'`，经 `ch12.lineA.json` 的 `monsterCooldown` 可覆盖）；玩家连段阈值（165ms/250ms）经 `ch12.lineA.json` 的 `playerCombo` 可覆盖（默认保持现值，标 [待证]）。
**R10（量级 sanity 巡检，t76 新增）**：用真实 `.mob/.skl` 数据 + 当前实现 + A12 profile 跑量级探针（`scan-behavior-drift.mjs` `sanity`）：HP（真实 .mob 抽样 200×roles）、怪物伤害、attackDelay、reach、hitstun、技能倍率、冷却、MP 消耗；任一探针越界 → **R10-sanity-out-of-range warning**（`--strict` 下 exit 2，不得以「已告警」豁免）。阈值来自 `behavior-models.json probes`（真实数据域：skillMultiplier 0..1000、冷却 0..200000、attackDelay 100..60000、hitstun 0..5000、reach 20..600、MP 0..100000 等，见 §9）。

---

## 4. 证据表 schema（`pvf-semantics-evidence.json`）

```jsonc
{
  "schemaVersion": "1.0",
  "generatedAt": "…", "status": "seed | authoritative",
  "highFrequencyThreshold": 0.9,
  "minIndependentSourcesForVerified": 2,
  "entries": [
    {
      "id": "map.monster.fixed",              // 唯一 id（建议 <域>.<字段>）
      "kind": "pvf-tag | pvf-field | pvf-constant",
      "name": "fixed",                          // 显示名/标记名（不含方括号）
      "identifiers": ["isFixed", ".fixed", "m.fixed", "live.fixed"],
      "where": ".map [monster] 行尾标记（反引号包裹 `[fixed]`）",
      "evidenceLevel": "verified | provisional | unverified | unknown",
      "independentSources": 2,                 // >=2 才可 verified
      "coverage": { "present": 16219, "total": 16222, "ratio": 0.999814, "source": "docs/reverse/monster-dungeon-ai.md:303" },
      "sources": ["IDA/伪代码/服务端脚本/实测/文档路径（每条独立证据一行）"],
      "note": "说明/事故",
      "prohibitedPatterns": ["restrict-movement", "restrict-attack", "gameplay-modifier"]  // 可选：禁止的玩法用法
    }
  ]
}
```

- 新增字段/标记消费：**先**在证据表登记条目（含 coverage/sources/等级），**再**改代码；无法给两条证据 → 只能标 `provisional`/`unverified` 并按 R2 用显式回退+告警。
- 已有字段发现新证据 → 更新等级并写 `provenance`/`sources`（例：t1 §8.1 更正 `+228` 为 `[human active status rate]`，t2/t5 全量 `.atk` 无 `hit stop` 标签 → `hitStop` 改为「无标签、默认 60 为 provisional/工具默认」）。
- **权威**：t56 `docs/audit/pvf-semantics-evidence.json` 落盘后为权威；门禁自动优先读取（见 §5）。本文件为种子（覆盖了 `fixed`、`ratio`、`normal`、`champion`、`super champion`、`boss`、`role`、`thinkTermMs`、`destinationChangeTermMs`、`moveSpeed`、`attackDelayMs`、`attackSpeed`、`sight`、`vision`、`warlike`、`keepDistanceWithTarget`、`hitRecovery`、`weight`、`aiPattern`、`damageReaction`、`pushAside`、`liftUp`、`hitInfo`、`knuckBack`、`bounce`、`forceHitStunTime`、`humanActiveStatusRate`、`recoveryMax`、`delayMaxMs/delayMinMs`、`combat.scalesConstants` 等）。

---

## 5. 门禁：只读扫描器（可执行）

**位置**：`web-client/scripts/audit/scan-unverified-semantics.mjs`（零依赖 ESM，Node ≥ 20；本机实测 Node v24.14.0）
**只读**：不修改源码/产品文件；仅输出报告文件（默认 `web-client/scripts/audit/reports/unverified-semantics-report.json` 可选 `--out`）。

### 5.1 用法

```bash
# 在仓库根执行（Windows PowerShell 同样）
node web-client/scripts/audit/scan-unverified-semantics.mjs \
  --out web-client/scripts/audit/reports/unverified-semantics-report.json
# → 退出码 0（无 blocker；可有 warning），报告 JSON 写盘

# 严格模式：warning 也失败（用于 CI/复审硬门限）
node web-client/scripts/audit/scan-unverified-semantics.mjs --strict

# 机器可读（stdout JSON）
node web-client/scripts/audit/scan-unverified-semantics.mjs --json

# t49 事故演示（反例回归：旧 fixed 用法应 BLOCKED；t55 正确形态 PASS）
node web-client/scripts/audit/scan-unverified-semantics.mjs --demo t49 \
  --out web-client/scripts/audit/reports/demo-t49.json
# → 退出码 2（t49 旧形态被拦截）

# 可选：显式证据表 / 指定扫描文件
node web-client/scripts/audit/scan-unverified-semantics.mjs --evidence docs/audit/pvf-semantics-evidence.json
node web-client/scripts/audit/scan-unverified-semantics.mjs --files web-client/src/dungeonEngine.ts,...
```

参数：`--root <repo>`（默认仓库根）、`--out <json>`、`--json`、`--strict`、`--evidence <json>`、`--files a,b,c`（默认扫描 dungeonEngine / battleTiming / combat / monsterAi；语义消费点扫描另含 mapParser/mobParser）、`--demo t49`、`--quiet`、`--help`。

### 5.2 退出码约定

| 退出码 | 含义 | 复审/CI 处置 |
|---:|---|---|
| **0** | 无 blocker（可含 warning） | 可进入复审；warning 需逐条答复/修复或登记 waiver（`--strict` 时 warning 也算失败） |
| **2** | 存在 **blocker**（R1/R2 等禁止模式），或 `--strict` 下存在 warning | **不得通过复审**；修复后重跑门禁并把新报告附复审记录 |
| **1** | 输入/运行错误（证据表不可读/JSON 解析失败等） | 先修环境/证据表；不得当作通过 |

### 5.3 检查项（源出；t67 收窄与 t56 表适配后）

> t67 收窄的完整规则、被忽略命中清单与前后对照见 `docs/verify/line-b/t67-gate-narrowing.md`。

- **A 被消费的 PVF 标记/字段**：按证据表 `identifiers`（或 KNOWN_IDENTIFIERS/名称推断）在源码中定位消费点。**t67 收窄**：标识符匹配使用去注释+抹字符串内容的 code 视图；跳过 import/export 语句（含 `import type`、多行花括号、`export ... from`）、对象属性键/类型位置/类型断言/泛型/大写类型注解、版本 profile 配置链（`profile.*`）同名的成员、JS 内置成员属性（`.size`/`.length`）同名碰撞；`.stk` 条目按证据 `web.parse`/`web.consume` 的文件范围限制；只有「回退键/告警/限制 token」等字符串检测才保留字符串原文。上下文分类：`parse-definition`（解析器 mapParser/mobParser/stackableParser）/ `declaration`（类型声明）/ `assignment`（对象字面量赋值）/ `diagnostic`（warnOnce、warn、diag.warn、warnings.push、console.warn、parts.push 等诊断）/ `restrictive`（限制性玩法行为）/ `read`（读取）。`restrictive` 且等级 unverified/unknown → **BLOCKER R1**；`restrictive` 且覆盖率 ≥ 阈值 0.9 → **BLOCKER R2**（R3 规则）；非诊断 `read` 且 unverified/unknown → warning R3；解析/声明/赋值不计为行为消费。候选但被收窄忽略的命中写入报告 `ignoredHits`/`ignoredSummary`（reasons：import/export 语句、TS 关键字、字符串字面量、非读取出现、.stk 范围外），**不参与 R1–R4 判定**，不是删除检查项。
- **B `PROVISIONAL_FALLBACKS` 各键消费点**：解析 `combat.ts` 的定义表（t67 时 **127 键**，含 t68 新增 `ext:consumable.recovery.{pctOfMax,auxIgnored,partyTargetAsSelf,fallbackRate35}` 4 键），扫描 dungeonEngine / combat / battleTiming / monsterAi / **consumableEffect / stackableParser / stackableLoader**（t67/BF-R4-02 纳入）的 `resolveCoef('key')`、`resolveCoefRange('key')`、`need('key')`、`PROVISIONAL_FALLBACKS['key']` 直接读取；键检测保留字符串（告警文案里的键名可见），注释已剔除。**直接读取且同窗口未见 `warnings.push/describeFallback/fallbackUsed/warnOnce/warnCombatOnce/console.warn` → warning R4**（t66 修复 B-01 后当前 **0 处**；B-01 前的 3 处 `dungeonEngine.ts:4740-4742` 原行号直读 yScale/moveStopDxPx/moveStopDyPx 属真实 warning、未豁免）。`registered` = entries id/name 命中，或 t56 顶层 `provisionalFallbacks.entries[].path` 逐键登记（输出 `registeredBy`/`evidenceLevel`）。
- **C 硬编码 magic 数值清单**：`220/520/72/180/0.65/0.28/1.5/1.08/1.65/0.13/700/25000/2400/16/3/42/28/199/400/2010/650` 等（含 0.92/100/10/0.01/0.9/0.8/1.2/0.35/0.85/0.25/1.35/15/38/7.5/95/3.8/1.85/12/4.5/6/300/1500/500/560/620/320/1000/22/76/92/250/5000 等）在 dungeonEngine / battleTiming / combat / monsterAi / **consumableEffect / stackableParser / stackableLoader**（t67 纳入）的命中；沿用 t58 口径（去注释、保留字符串）区分 **code** 与 **comment**；报告 JSON 含逐条 `file:line:value:where:snippet`。t67 当前 code 535 / comment 293。
- **D 交叉对照证据表**：未登记/未实证被当作行为 → warning；高频标记用于限制性语义 → blocker；证据表不可读 → warning R6；`PROVISIONAL_FALLBACKS` 键未在证据表逐键登记且存在静态消费者 → info（t56 的 76 键经 `provisionalFallbacks.entries` 登记后，剩余 16 条未登记 info 属 t65/t66 新增 `ext:*` 键）。

### 5.4 t58 历史基线（种子表；2027-01-01 14:xx；已被 §5.7 t67 取代）

```
$ node web-client/scripts/audit/scan-unverified-semantics.mjs --out …/unverified-semantics-report.json
exit=0
summary: blockers=0, warnings=6, infos=77
  consumedSemantics=255, fallbacks=76, fallbackConsumed=37
  codeMagic=445, commentMagic=219
evidenceFile: docs/design/examples/pvf-semantics-evidence.json（种子；t56 落盘后自动改读 docs/audit/pvf-semantics-evidence.json）
```

> **历史快照**：以上及以下 6 条 warning 为 t58 在种子表上的输出，**不再代表当前期望态**；t56 权威表（140 条）落盘 + t66 修复 + t67 收窄后的当前基线见 §5.7。

当前 6 条 warning（复审须逐条答复）：
1. `R3 R-unverified-read` — `atk.hitInfo` 在 `dungeonEngine.ts:4780/4803`、`monsterAi.ts:61` 被读取（该字段在 `monsterAi.resolveMonsterReach` 已带 `warnings`/`fallbackUsed` 告警；复审确认引用链即可）。
2. `R4` — `PROVISIONAL_FALLBACKS` 键 `ext:monster.moveSpeed.yScale` / `ext:monster.attack.moveStopDxPx` / `ext:monster.attack.moveStopDyPx` 在 `dungeonEngine.ts:4723-4725` 被**直接读取**（同窗口无 `warnOnce`）→ 应改为 `resolveCoef` 走告警或补 `warnOnce`（修复项）。

`--strict` 当前退出码 **2**（因上述 warning）。

### 5.5 t49 事故演示（t58 种子表历史输出；t67 权威表版见 §5.7）

```
$ node web-client/scripts/audit/scan-unverified-semantics.mjs --demo t49 --out …/demo-t49.json
exit=2
=== t58 门禁演示：t49 事故（[fixed] 当「原地不追击」）是否会被拦截 ===
证据表：map.monster.fixed level=unverified；覆盖率 99.98%（16,219 / 16,222 行）≥ 90% 阈值；prohibitedPatterns=[restrict-movement, restrict-attack]

t49 旧代码夹具判定：BLOCKED（exitCode=2）
  [BLOCKER R1-unverified-used-as-behavior] 未实证标记被用于限制性玩法行为：map.monster.fixed（[fixed]）@ fixtures/t49-fixed-misuse.ts:2（fixed，restrictive）；证据等级=unverified，限制 token=「state = 'stay'」
  [BLOCKER R2-high-frequency-marker-restricts-gameplay] 高频标记（覆盖率 99.98% ≥ 90%）被用于限制性玩法语义：…；除非有反证/伪代码实证，否则禁止
  （t49 夹具第 2/3 行各命中 R1+R2，共 4 条 blocker）

t55 修复后夹具（fixed 仅诊断）判定：PASS（exitCode=0）
  （无 blocker：诊断专用 warnOnce 上下文不被判为限制行为）
```

**结论：会被拦截。** t49 的「`[fixed]` → 原地不追击」形态同时触发 **R1（unverified 用于限制性玩法行为）** 与 **R2（高频标记 99.98% ≥ 90% 用于限制玩法）**，退出码 2；t55 修复后的诊断专用形态通过（exit 0），证明不会误伤正当诊断。夹具：`web-client/scripts/audit/fixtures/t49-fixed-misuse.ts`（重建等价片段，原 t49 代码已被 t55 撤销）与 `fixtures/t55-fixed-diagnostic.ts`。

> **历史口径**：t58 演示在夹具第 2/3 行各命中 R1+R2（共 4 条 blocker）。t67 起 `live: { fixed: boolean }` 参数类型位置不算读取，只剩第 3 行 `if (live.fixed)` → R1+R2 各 1 条（2 条 blocker），判定/退出码/覆盖率不变；见 §5.7。

### 5.6 CI / 复审接入建议

- 复审前（尤其改 `dungeonEngine.ts`/`data-pvf/*`/`data/battleTiming.ts` 的 PR）：运行门禁并保存 JSON 报告；`exit 2` 不得通过；`warning` 逐条答复（可登记 waiver，须注明批准人/理由/到期）。
- 建议在后续集成（t20 之后）把 `node web-client/scripts/audit/scan-unverified-semantics.mjs --out web-client/scripts/audit/reports/unverified-semantics-report.json` 加入总验收命令（t17/t32）；`--strict` 作为期望态（t58 时「先清零 warning 再启用」；**t66 修完 B-01 + t67 收窄后当前 warnings=0，`--strict` exit 0 即可作为期望态**，见 §5.7）。
- 自检：`node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs`（t58 新增独立 node:test，不改冻结测试断言；见 §7）。
- 本任务不改 `package.json`（非 t58 写范围）；若后续需要 `npm run audit:semantics`，由 integrator 在 t20 添加。

### 5.7 t67 收窄与 t56/t69 权威证据表适配（2027-01-01 17:21 当前基线）

> 完整细节（被忽略命中清单、规则、迭代记录、真实项不放行说明）：`docs/verify/line-b/t67-gate-narrowing.md`。以下为当前口径摘要。

**`--demo` 与普通扫描默认读取哪张表**：`--evidence <json>` 显式指定优先；否则 `docs/audit/pvf-semantics-evidence.json`（t56/t69 权威，140 条，含 9 条 `.stk`、`highFrequency.flags`/`stkFields`、`provisionalFallbacks.entries` 76 条）；再否则 `docs/design/examples/pvf-semantics-evidence.json`（t58 种子）。`--demo t49` 的 `evidenceFile` 字段记录实际读取的表；`--demo t55` 参数不存在（t55 是同一 demo JSON 的 `t55` 段）。

**t56 表适配（`loadEvidence`）**：无 `identifiers`/`coverage`/`prohibitedPatterns`/`sources` 时——
- coverage 依次取 `coverage.ratio|present/total` → 顶层 `highFrequency.stkFields`（按 `entryId` 匹配：`[usable job]` 99.99%、`[stackable type]` 99.99%、`[minimum level]` 94.47%）→ 顶层 `highFrequency.flags`（按 `[name]` 匹配：`[fixed]` 16,219/16,222=99.98%、`[normal]` 16,000/16,222=98.63%、`[boss]`/`[champion]`/`[ratio]`）→ 条目 `pvf.ratePct`；记录 `coverageSource`/`coverageNote`。
- `prohibitedPatterns` 缺失时 `unverified`/`unknown` 默认 `['restrict-movement','restrict-attack','gameplay-modifier']`；显式值保留。
- id 别名：`map.monster.flag.fixed` → `map.monster.fixed`（normal/ratio/champion/super_champion/boss 同理），输出规范 `semanticId` 并保留 `rawId`。
- `sources` ← `evidenceSources`；`provisionalFallbacks.entries[].path` 视为回退键登记（降低未登记 info）。

**当前基线（t56 权威表；t65/t66/t68/t69 完成字节；2027-01-01 17:21）**：

```
$ node web-client/scripts/audit/scan-unverified-semantics.mjs --out …/unverified-semantics-report.json
exit=0
blockers=0, warnings=0, infos=18
consumedSemantics=75, fallbacks=127, fallbackConsumed=38
codeMagic=535, commentMagic=293, ignoredHits=341
evidenceFile=docs/audit/pvf-semantics-evidence.json（140 条；provFallbackRegistered=76）
$ node web-client/scripts/audit/scan-unverified-semantics.mjs --strict --quiet
exit=0
```

- `infos=18` = `INFO-fallback-key-not-in-evidence` 16（t65/t66 新增 `ext:*` 键未逐键登记、有消费者）+ `INFO-fallback-keys-with-no-static-consumer` 1（36 键）+ `INFO-magic-numbers-summary` 1。
- `consumedSemantics=75` 上下文：parse-definition 26 / diagnostic 16 / assignment 11 / read 22（read 为 verified/provisional，无 R3；无 restrictive）。`ignoredHits=341`：字符串字面量 229、非读取出现 70、import/export 语句中的 TS 关键字 35、TS 关键字 6、`.stk` 范围外 1；其中 `map.type` 41 条全部 ignored（原 13 条 import 误报 warning 消失）、`map.passive_object` 125、`dgn.size` 32（详见 verify 文档）。
- R3 收窄要点：跳过 import/export 语句（含 `import type`/多行花括号/`export ... from`）与纯类型位置（`:Type`/`as Type`/泛型/`type X =`/`interface`/对象属性键）；标识符匹配用去注释+抹字符串内容视图，仅回退键/告警等字符串检测保留字符串；`.stk` 条目按证据 `web.parse`/`web.consume` 文件范围；`DIAGNOSTIC_TOKENS` 增补 `warn(`/`diag.warn(`/`parts.push(`；profile 配置链同名、`Set.size` 等内置成员同名不计。**未用文件/行白名单、未删检查项、未降级**。
- 真实项：t66 前的 3 条 R4（`dungeonEngine.ts` 原 4740-4742 直读）未豁免、由 t66 修复；t67 自检「真实读取仍报 R3 且 `--strict` 返回 2」证明门槛有效。

**`--demo t49` 当前输出（读 t56 权威表）**：

```
exit=2
t49 旧代码夹具判定：BLOCKED（exitCode=2）
  [BLOCKER R1-unverified-used-as-behavior] … map.monster.fixed（[fixed]）@ fixtures/t49-fixed-misuse.ts:3（fixed，restrictive）；证据等级=unverified，限制 token=「state = 'stay'」
  [BLOCKER R2-high-frequency-marker-restricts-gameplay] 高频标记（覆盖率 99.98% ≥ 90%）…
t55 修复后夹具（fixed 仅诊断）判定：PASS（exitCode=0）
```

`t49.coveragePercent=99.98`、`t49.coverageSource` 含 `highFrequency.flags`（16,219 / 16,222 行）、`prohibitedPatterns` 为默认三项、`hits` 含 canonical `semanticId='map.monster.fixed'` 且 `context='restrictive'`。种子表演示 `--evidence docs/design/examples/pvf-semantics-evidence.json --demo t49` 仍 BLOCKED exit 2、R1+R2、99.98%、t55 PASS。

**自检**：`node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs` → 11 tests / 11 pass（原 6 + t67 新增 5；`--strict` 断言改为按当前 `report.warnings>0` 动态判定）。

### 5.8 t76/t85 行为漂移 / 量级巡检门禁（2027-01-01 22:12 当前；t85 增补三模型 + R9 opt-in 子规则）

> 背景：t48 把 `.mob [move speed]` 从旧 Web `clamp(moveSpeed/260, 0.85, 2.1) px/tick`（goblin 300 → 69.23 px/s）改为 `moveSpeed px/s` 直消费（300 px/s，4.33×）；t65 只加 provisional 告警/登记，t67 门禁 `warnings=0`/`--strict exit 0` 放行——**「已告警登记」≠「行为正确/已校准」**。t76 新增独立门禁 `web-client/scripts/audit/scan-behavior-drift.mjs`（只读、零依赖；Node 24 原生 TS 导入以运行真实实现），**不再以 warnings=0 当通过**。

**命令 / 退出码**：

```
node web-client/scripts/audit/scan-behavior-drift.mjs --out web-client/scripts/audit/reports/behavior-drift-report.json --quiet   # 0=无 blocker（可含 warning）
node web-client/scripts/audit/scan-behavior-drift.mjs --strict --quiet                                                           # 2=有 blocker 或 warning
node web-client/scripts/audit/scan-behavior-drift.mjs --demo t48 --out web-client/scripts/audit/reports/demo-t48.json             # 旧形态反例：exit 2（R9-behavior-drift）
node web-client/scripts/audit/scan-behavior-drift.mjs --demo t80-attack-speed --out web-client/scripts/audit/reports/demo-t80-attack-speed.json   # t102：夹具强制默认 legacy 不缩放（未 opt-in）反例：exit 2
node web-client/scripts/audit/scan-behavior-drift.mjs --demo t80-pushaside --out web-client/scripts/audit/reports/demo-t80-pushaside.json         # 旧 ×3.6 反例：exit 2
node web-client/scripts/audit/scan-behavior-drift.mjs --demo t80-hitstun --out web-client/scripts/audit/reports/demo-t80-hitstun.json             # 旧 web 公式反例：exit 2
```

`--demo t48` 夹具 `web-client/scripts/audit/fixtures/t48-move-speed-legacy-direct.ts`：toPx 回退 1.0 仅告警 + 旧 clamp 包络被移除 + `moveSpeedPxPerSec = speedRaw * toPx` 直消费（等价片段）。

**t85 新增反例夹具（`web-client/scripts/audit/fixtures/`）**：`t80-attack-speed-scale.ts`（**t102 语义反转**：包装真实 `decideMonsterAction` 并强制默认 `attackSpeedScalePolicy='legacy'`（不缩放），等价「未 opt-in 就把旧 Web 基线当默认」；原 t85 强制 `'divide'`——t102 后 divide 已是期望默认，旧夹具不再构成反例）、`t80-pushaside-default-times36.ts`（默认 `.atk [push aside]×3.6` 覆盖 reaction）、`t80-hitstun-default-webformula.ts`（默认 `resolveMonsterHitstunMs` 旧公式）。`probe-t80-runtime.mjs` 为 t85 新增只读子进程 helper：以 `--experimental-transform-types --no-warnings` 导入真实 `dungeonEngine.ts`（含 TS class parameter property，strip-only 不能导入），向主门禁输出 `defaults/profilePolicies/counts/knockback[]/hitstun[]`；`ts-resolve-hook.mjs` 使其可解析省略扩展名的 TS 导入。

**模型与阈值（数据驱动：`web-client/scripts/audit/behavior-models.json`）**：

- **monster.moveSpeed**（首个模型）：真实数据 `analysis/pvf/params/mob.json`（1,135 文件；1,052 有 moveSpeed、1,986 个值含 118 个 0）；当前实现 = `resolveMonsterProgression`，**真实管线**先经 `resolveMobDefaults`（t75/SA2-01：`moveSpeed=0` 曾被 `raw!==0` 当缺失→300→69.23；t79 已修 `resolveMobDefaults({moveSpeed:0})` → 0/`non-positive-zero`，故当前 `zeroLiftSamples=0`）；旧 Web 参考 = `clamp(raw/260, 0.85, 2.1) px/tick × tickHz(60)`（回退表 `ext:monster.moveSpeed.legacyPerTick{Divisor,Min,Max}`，t74：`.mob [move speed]` 原值写入 +0x62C/+0x634 无缩放，但怪物基准速度表未定位 → 仍 unverified，legacy 包络是「旧 Web 行为」不是 PC 事实）。
- **阈值**：`driftRatio=1.5`（R9 blocker 需要漂移样本 ≥ `driftMinSamples=5` 且占比 ≥ `driftMinFraction=0.10`）；`maxSpeedVsPlayerDash=1.5`（玩家 dash 286 → 429 px/s）；`maxStepPerTickVsStopDx=1.0`（每 tick 步长 > 停步 dx=12 且无 `clampMonsterChaseStep` 才报）；`zeroLift=true`。**为什么 1.5×**：旧 Web 参考（goblin 69.23）与 t48 px/s 直消费（300）是 4.33×；阈值取 1.5 留出 `attackDelay`/`hitRecovery` 等正常量级波动余量，同时能稳定识别「未实证公式替换旧行为」；t73 回退旧包络后比值为 1.0（0 漂移）。校准豁免：`profile.monster.moveSpeed.toPxPerSec.status==='verified'` 且数值（当前 A12 = unverified/null → 不豁免）。
- **R9-step-exceeds-stop**：每 tick 步长 = px/s ÷ 60；t73 实际最大 2.1px ≤ 停步 12/6（安全）；t48 旧形态最大 33.3px（514 样本超）；实现若含 `clampMonsterChaseStep` 截断则只作 warning 不当越界 blocker。
- **monster.attackSpeed（t85，round-7 F4）**：真实数据 `analysis/pvf/params/mob.json` 的 attackSpeed（1,052 样本：<1000 有 740 个、中位 750；0 有 22 个）；当前实现 = `decideMonsterAction`（`state='stay'` → attack 得 windup/total；`state='attack'` 且 `stateMs+dt≥total` → `nextAiCooldownMs`；rng=0.5、attackDelay 取 `.mob` 值或缺省 1500、无 attackAni）——**默认 `monster.attackSpeed.scalePolicy='legacy'` 不缩放**（220/520；冷却 attackDelayMs×(0.75+0.5×0.35)）；旧参考 = 同样不缩放（旧 Web 220/520 + 冷却不除 scale）。旧错误形态（t48 ÷scale，opt-in `'divide'`）→ goblin 400 得 550/1300/3468.75；实测漂移 396/1052（37.6%）、ratio 0.5..5 → `R9-opt-in-required` + `R9-behavior-drift`；默认路径实际策略=legacy、drift 0/1052。
- **monster.hitReaction（t85）**：真实数据 `analysis/pvf/params/atk.json` 的 `[push aside]`：3,570 文件，2,915 非 undefined（零 330、负 48、正 2,537；p50=100、p90=500、max=7100）；当前实现 = `resolveT80MonsterKnockbackSpeed`（t83，默认 `'reaction'`：不消费 knockbackX，返回 `computeHitReaction` 的 reaction 初速 class 1=800 / class 2=400；负值回退 reaction 并登记）；旧参考 = reaction 800/400。旧错误形态（t80 默认 ×3.6）→ 2,537 正值全部 `pushApplied`，kb=30 得 108（7.4×）；实测漂移 1,924/2,537（75.8%）→ blocker；默认路径 drift 0/2537、pushApplied=0。
- **monster.hitstun（t85）**：真实数据 `.mob hitRecovery` 前 300 文件（291 样本）+ 缺省 500 = 292 样本；当前实现 = `computeHitReaction`（class 1，hitStopRaw=60 → delay 199ms）+ `resolveT80MonsterHitstun`（t83 默认 `'pc-evidence'`：沿用 199ms、hitRecovery 不参与）；旧错误形态（默认旧 web 公式 `resolveMonsterHitstunMs` 220..560）→ 241/292（82.5%）漂移 → blocker；默认路径 drift 0/292、硬直全 199ms。
- **R9-opt-in-required（t85，blocker；t102 更新）**：模型输出策略 ≠ `expectedDefaultPolicy`（或 hitReaction `pushApplied=true`）且 profile 未显式 opt-in → blocker；`optIn` 定义（t102）：attackSpeed `profilePath=monster.attackSpeed.scalePolicy`、`values=['legacy']`（旧 Web 不缩放）；hitReaction `lineA.pushAsidePolicy`、`['legacy-go-times-3.6','web-go-times-3.6']`；hitstun `lineA.hitRecoveryPolicy`、`['web-formula']`。显式 opt-in 时仅记 `INFO-explicit-opt-in`（模型仍输出 drift 样本数供观察，但不作 blocker 依据）。`R9-probe-unavailable`（helper 失败）为 blocker，不得静默通过。
- **R10 sanity 探针（真实数据 + A12 profile）**：`monsterMaxHp`（真实 .mob level/HP MAX 抽样 200×4 roles；range 1..1,000,000）、`monsterAttackDamage`（level 1/20/40/60 × diff 0/4；1..100,000）、`attackDelayMs`（真实 .mob attackDelay + 缺省；100..60,000）、`monsterReachPx`（melee/ranged=72/180；20..600）、`monsterHitstunMs`（真实 hitRecovery 抽样 300 + 缺省；0..5,000）、`skillMultiplier`（真实 .skl levelInfo 行 ≤3000；0..1000；0 为合法数据行）、`skillCooldownMs`（真实 .skl [cool time] 300 样本；0..200000；t79 已取消旧 clamp 25000 → 现 0 越界）、`skillMpCost`（真实 .skl [consume mp] 341 样本；0..100,000）。

**t76 结果（2027-01-01 20:57 快照；t65/t66/t73/t74/t75/t78/t79 字节）**：

```
$ node web-client/scripts/audit/scan-behavior-drift.mjs --out …/behavior-drift-report.json
exit=0；blockers=0 warnings=0 infos=0
models.monster.moveSpeed: total=1052 driftSamples=0 driftFraction=0 ratioRange={min:1,max:1}
  current px/s min/median/max=51/126/126（= 旧 Web 参考）；zeroLiftSamples=0；overDashSamples=0；stepOverStopSamples=0
  pipelineApplied=true；clampPresent=true；tickHz=60；legacyParams={divisor:260,min:0.85,max:2.1}；coefStatus=unverified
  walk=143 dash=286 stopDx=12 stopDy=6 maxStepPerTickPx=2.1
sanity: 8/8 探针 samples>0、outOfRange=0（HP 190..146013、伤害 17..564、attackDelay 300..7000、reach 72/180、hitstun 220..520、技能倍率 0..1000、冷却 0..200000、MP 0..1800）
$ node web-client/scripts/audit/scan-behavior-drift.mjs --strict --quiet
exit=0
$ node web-client/scripts/audit/scan-behavior-drift.mjs --demo t48
exit=2；R9-behavior-drift blocker：drift 993/1052（94.4%），ratioRange min/max=1.96/15.87，stepOverStopSamples=514（max 33.3px），overDashSamples=877（max 2000 px/s）；demo clampPresent=false
```

**t85 当前结果（2027-01-01 22:12 快照；t83/t84 均已完成、字段已落盘：`lineA.pushAsidePolicy=reaction`、`hitRecoveryPolicy=pc-evidence`、`monster.attackSpeed.scalePolicy=legacy`；22:19 与 t86 证据表更新后 22:30–22:33 复跑均一致：主门禁 infos=50/fallbacks=132/fallbackConsumed=40/consumed=107/codeMagic=913/commentMagic=419/ignoredHits=457、47 条未登记回退键 INFO 不变；t86 的 8 条 engine const/runtime 登记不覆盖 combat 回退键）**：

```
$ node web-client/scripts/audit/scan-behavior-drift.mjs --out …/behavior-drift-report.json
exit=0；blockers=0 warnings=0 infos=0；models=4
  monster.moveSpeed:  total=1052 drift=0 ratio 1..1（同 t76/t79）
  monster.attackSpeed: total=1052 drift=0 invalid=0；默认 path profile=legacy、策略 legacy；windup/total=220/520；cooldown 277.5..6475（中位 1387.5）；ratio 1..1
  monster.hitReaction: total=2537 drift=0；策略 reaction、pushApplied=0；初速 400/800；opt-in 对照（显式）漂移 1924/2537（不阻断）
  monster.hitstun:     total=292 drift=0；策略 pc-evidence；硬直 199/199；opt-in 对照（显式）220..520、漂移 241/292（不阻断）
  sanity: monsterHitstunMs 走当前默认路径（199..199，policy=pc-evidence，path=current-default，292 样本）；monsterHitstunLegacyWebFormulaMs（220..520，path=legacy-web-formula）仅作对照；其余 8 项同 t76/t79（HP 190..146013、伤害 17..564、attackDelay 300..7000、reach 72/180、技能倍率 0..1000、冷却 0..200000、MP 0..1800）outOfRange=0
$ … --strict --quiet → exit=0
$ … --demo t48            → exit=2；R9-behavior-drift（993/1052，94.4%）【t76 不退化】
$ … --demo t80-attack-speed → exit=2；R9-opt-in-required + R9-behavior-drift（396/1052=37.6%，ratio 0.5..5）；defaultPolicyReplacementSamples=1052/1052
$ … --demo t80-pushaside   → exit=2；R9-opt-in-required + R9-behavior-drift（1924/2537=75.8%）；pushAppliedSamples=2537/2537
$ … --demo t80-hitstun     → exit=2；R9-opt-in-required + R9-behavior-drift（241/292=82.5%）；硬直 220..520（旧公式）
显式 opt-in 合规（临时 profile：scalePolicy=divide；physics profile 覆盖 pushAsidePolicy=legacy-go-times-3.6、hitRecoveryPolicy=web-formula）：exit=0、blockers=0、warnings=0、infos=3（INFO-explicit-opt-in×3），drift 仍记录 396/1924/241 但不阻断
```

**与 t83/t84 命名对齐（t102 更新）**：策略字段名如 §3 R9 子规则；`expectedDefaultPolicy` 依次 `divide` / `reaction` / `pc-evidence`；`optIn.label` 依次 `legacy` / `legacy-go-times-3.6`（t83 亦接受别名 `web-go-times-3.6`）/ `web-formula`。t84 字段为 undefined 时门禁读运行时输出策略（代码默认），不会误报（t84 已于 22:19 前完成并落盘）。t102 后 `behavior-models.json` 的 `monster.attackSpeed.reference.mode='divide'`：R9 的漂移基准按 divide 计算（round(base/scale)、冷却 attackDelay/scale、不乘 jitter），旧 legacy 值保留为 opt-in 对照。

**t102 当前结果（2027-01-02 05:30 快照；默认 `monster.attackSpeed.scalePolicy=divide`、jitter 默认 1.0、[cooltime] 优先）**：行为门禁默认 exit 0（blockers 0/warnings 0/infos 0/models 4）；monster.attackSpeed total=1052 drift=0 invalid=0、profilePolicy=divide、policiesSeen=[divide]、referenceMode=divide、defaultPolicyReplacementSamples=0；`--strict` exit 0。`--demo t80-attack-speed`（夹具强制默认 legacy 不缩放、未 opt-in）exit 2：R9-opt-in-required + R9-behavior-drift（drift 500/1052=47.5%，ratio 0.2..2；goblin 400 current 220/520，divide 参考 550/1300），defaultPolicyReplacementSamples=1052/1052；`--demo t48` exit 2（不退化）。显式 opt-in 合规（临时 profile `scalePolicy=legacy` + pushAside/hitRecovery overrides）exit 0、infos=3、drift 500 仅记录不阻断。自检 `node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs` → **21/21**。

**扫描范围（`scan-unverified-semantics.mjs`，t76/R5-04）**：`DEFAULT_SRC_FILES`/`DEFAULT_SCAN_FILES` 纳入 `greedGrid.ts`/`mobDefaults.ts`/`physicsProfile.ts`/`pvfCatalog.ts`/`pvfTooltip.ts`（t75 指出的盲区）；默认扫描清单=14 文件，报告新增 `coverage: { discovered:59, scanned:14, missing:45 }`，未纳入清单的源文件本身以 `INFO-source-files-not-in-scan-list` finding 列出；`--all-src` 走全量发现（59/59，`missing=[]`；实测 exit 0、blockers 0、warnings 0、consumed=135、infos=49，耗时 ~21s）。回退键 B 项也改为全量源文件（`discoverSrcFiles`；空目录回退核心集合）。`.stk` 盲区：证据 `web.parse/web.consume` 范围外的显式 stackable 对象成员读取（`pm.usableJobs`、`src.*` 不再在内）→ 计为消费（命中标 `scopeOutside:true`）并报 **R5-stk-field-read-outside-evidence-scope** warning（不再静默 ignored）；同名撞车（`spec?.coolTimeMs`、`spec?.usablePeriod`）仍 ignored。`stripSource` 字符串状态改为行内处理（修复跨行模板状态把 `scriptParser.ts:194` JSDoc 注释误判为 read）。

**当前主门禁基线（t76；20:57 快照；t74 证据表 140 条 + 回退表 81 条）**：`evidenceFile=docs/audit/pvf-semantics-evidence.json`、`blockers=0、warnings=0、infos=50`（47 条 `INFO-fallback-key-not-in-evidence` 为盲区文件纳入后新发现的未登记 ext:* 回退键 + 1 无消费者键汇总 + 1 magic 汇总 + 1 源文件覆盖清单）、`consumedSemantics=107`（parse 30 / diagnostic 16 / assignment 21 / read 40）、`fallbacks=132`、`fallbackConsumed=40`、`codeMagic=912`、`commentMagic=405`、`ignoredHits=457`；默认扫描清单 14 文件（扩展后）。`--all-src`：`blockers=0 warnings=0 infos=49 consumed=135 fallbacks=132 fallbackConsumed=40 codeMagic=2569 commentMagic=567 ignoredHits=1146`。`--strict` exit 0（默认）。`--demo t49` exit 2（R1+R2，coverage 99.98%，t55 PASS）不退化。

**与 t75 autoRules 对齐（20:30 版 self-audit-2.json 20 条）**：已自动：AR-01 零速被 defaults 吞（真实管线探针 `pipelineApplied` → zeroLift，t79 修复后 0）、AR-03 包络饱和（stats/ratio 反映 75.5% 封顶于 126）、AR-04 冷却 clamp（真实 `.skl` 值 0..200000 纳入探针；t79 已取消旧 25000 clamp）、AR-08 HP 量级、AR-09 怪物伤害量级（sanity range）、**t85 起 AR-02 攻速÷scale（monster.attackSpeed 模型：真实 1052 样本，旧 ÷scale 形态 396 漂移 → blocker）、AR-05 hitRecovery 不参与硬直（monster.hitstun 模型 + R10 当前默认路径探针）、AR-06 pushAside 不生效（monster.hitReaction 模型：默认 reaction 800/400、pushApplied=0；旧 ×3.6 形态 1924 漂移 → blocker）**；部分自动：AR-14 零 attackSpeed/hitRecovery 被吞（attackSpeed=0 有 22 个，门禁按 decide 输出处理，未单列 zeroLift 子规则）、AR-15 异常值（sanity range 覆盖）；仍需人工/逆向：AR-07 lineA 告警不可达、AR-10 computeDamage 未传 .atk、AR-11 damageRoll undefined、AR-12 weaponMul 未传、AR-13/16/17/18/19/20（字面量计数/学技能/.ai/verified 闲置等）——见 `docs/verify/line-b/t76-behavior-gate.md` 与 `docs/verify/line-b/t85-behavior-models.md` 逐条列。

---

## 6. 复核清单（必须逐项勾选）

见 `docs/review/checklists/unverified-semantics.md`（复审 must-check：新标记/字段消费须给证据或显式回退+告警；不得用高频标记限制玩法；provisional 项在验收矩阵可见；`[fixed]` 类错误推断列为 blocker；复审必须附门禁报告与反例回归结果）。复审记录按清单逐项写「通过/不通过/waiver」+ 证据链接（门禁 JSON、报告）。

---

## 7. 自检与回归（t58 新增文件）

- `web-client/scripts/audit/scan-unverified-semantics.test.mjs`：node:test 自检（不改冻结测试）
  1. `--demo t49` 退出码 2、`t49.verdict=BLOCKED`、含 R1/R2 blocker、`t55.verdict=PASS`（反例回归）；
  2. 当前工作区扫描退出码 0、`blockers=0`、`fallbacks=76`、报告含 `consumedSemantics`/`provisionalFallbacks`/`magicNumbers` 分节；
  3. `--strict` 在当前 warning 下退出码 2（warning 可门限化）；
  4. 证据表可读性：`map.monster.fixed` 的 `evidenceLevel=unverified`、`coverage.ratio≈0.9998`、`independentSources≥2`。
  运行：`node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs`。
- **t67 起共 11 项**（原 6 项保留；第 2 项 `fallbacks` 实测 127、`consumedSemantics` 仍含 `map.monster.fixed`；第 3 项 `--strict` 改为按当前 `report.warnings>0` 动态判定：有 warning→2、无 warning→0，保留 warning 可门限化语义）。t67 新增 5 项：
   7. 收窄：import type / 类型位置 / 字符串路径 / 对象属性键 / profile 链 / 内置成员同名不误报 R3，且 `ignoredHits` 记录原因；
   8. 收窄：真实读取未实证标识符（`src.isFixed`）无诊断/回退告警仍报 R3，`--strict` 返回 2；
   9. `.stk` 条目按证据 `web.parse`/`web.consume` 文件范围限制；诊断上下文（`parts.push`）不算行为读取；范围外同名 `coolTimeMs` 不算 `.stk` 消费；
   10. t56 权威表下 `--demo t49` 必须是 BLOCKED exit 2、R1+R2 双报、coverage 99.98（`highFrequency.flags`）、t55 PASS、默认 prohibitedPatterns 含 `gameplay-modifier`；
   11. 种子表演示（`--evidence docs/design/examples/… --demo t49`）不退化：BLOCKED exit 2、R1+R2、99.98%、t55 PASS。
  运行：`node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs` → 11/11（t67 实测 17:21）。
- **t76 起共 16 项**（原 11 项保留并全部通过）+ 独立行为门禁 `scan-behavior-drift.mjs`：t76 新增 5 项——t48 旧形态 demo exit 2/R9-behavior-drift（drift 993/1052、ratioRange 1.96..15.87、带 warnings/fallbackUsed 仍 blocker）；t73 实际代码行为门禁 exit 0（blockers 0；drift 0、ratio 1.0、zeroLift 0、pipelineApplied true、maxStepPerTick 2.1≤12、clampPresent true；8 项 sanity 有真实样本；`--strict` 动态）；扫描范围（默认 14 文件含 5 个盲区文件、coverage missing 为 info、`--all-src` missing=0）；`.stk` 作用域盲区（`pm.usableJobs` → R5-stk-field-read-outside-evidence-scope warning + scopeOutside 消费点；`spec?.usablePeriod` 仍 ignored）；行为门禁 `--strict` 动态（warning→2 / 无 warning→0）。
- **t85 起共 21 项**（原 16 项保留并全部通过）+ 行为门禁新增 5 项（round-7 F4）：① 默认路径四模型 PASS（attackSpeed 1052/漂移 0/策略 legacy；hitReaction 2537/漂移 0/pushApplied 0/策略 reaction；hitstun 292/漂移 0/全 199ms/策略 pc-evidence；moveSpeed 保持 t76/t79）；② `--demo t80-attack-speed` 旧 ÷scale → exit 2、R9-opt-in-required + R9-behavior-drift（漂移 396/1052、ratio 0.5..5、goblin 400 当前 550/1300、旧 220/520）；③ `--demo t80-pushaside` 旧 ×3.6 → exit 2、双 R9（漂移 1924/2537、pushApplied 全量、kb=30/class1 当前 108 旧 800）；④ `--demo t80-hitstun` 旧 web 公式 → exit 2、双 R9（漂移 241/292、hitRecovery=1400 → 220 vs 199）；⑤ 显式 opt-in 合规：临时 profile（scalePolicy=divide）+ physics 覆盖（pushAsidePolicy=legacy-go-times-3.6、hitRecoveryPolicy=web-formula）→ exit 0、blockers 0、infos 3 条 INFO-explicit-opt-in、drift 396/1924/241 仍记录但不阻断。R10 `monsterHitstunMs` 已改走当前默认路径（`computeHitReaction` class 1 199ms + `resolveT80MonsterHitstun` pc-evidence），旧公式 220..520 保留为 `monsterHitstunLegacyWebFormulaMs` 对照（path=legacy-web-formula）。运行：`node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs` → **21/21**（t85 实测 22:12–22:15，耗时见 `docs/verify/line-b/t85-behavior-models.md`）。
- 报告工件：`web-client/scripts/audit/reports/unverified-semantics-report.json`（当前工作区）、`demo-t49.json`、`unverified-semantics-summary.txt`、`demo-t49.txt`、**`behavior-drift-report.json`、`behavior-drift-summary.txt`、`demo-t48.json`、`demo-t80-attack-speed.json`、`demo-t80-pushaside.json`、`demo-t80-hitstun.json`**；t67 证据快照 `docs/verify/line-b/evidence/t67-*.json`；t76 快照 `docs/verify/line-b/evidence/t76-{authority-scan,demo-t49,behavior-drift,demo-t48,all-src-scan}.json`；t85 快照 `docs/verify/line-b/evidence/t85-{behavior-drift,behavior-strict,demo-t48,demo-t80-attack-speed,demo-t80-pushaside,demo-t80-hitstun,gate-scan,demo-t49,all-src-scan}.json`。

---

## 8. 变更历史

| 日期 | 变更 | 作者 |
|---|---|---|
| 2027-01-01 | 初版：定义实证等级、R1–R8、证据表 schema、门禁用法/退出码/当前基线/t49 演示、复审清单与自检 | architect（t58） |
| 2027-01-01 | **t67**：门禁适配 t56/t69 权威证据表（`highFrequency.flags`/`stkFields` 推导 coverage、`evidenceSources`→`sources`、id 别名、unverified/unknown 默认 `prohibitedPatterns`、`provisionalFallbacks.entries` 登记）；R3 误报收窄（四视图 `codeAll`/`codeNoStr`/`codeClean`/`inImport`、import/export 与类型位置/对象键/字符串/profile 链/内置成员不计、`.stk` 按证据文件范围、`DIAGNOSTIC_TOKENS` 增补 `warn(`/`diag.warn(`/`parts.push(`）；BF-R4-02 纳入 `consumableEffect.ts`/`stackableParser.ts`/`stackableLoader.ts`；`--demo` 与主扫描共用 `scanSourceText`；自检 6→11 项、`--strict` 断言动态化；重跑报告（t56 权威表 `blockers=0 warnings=0 infos=18 consumed=75 fallbacks=127`，`--strict` exit 0）；规范 §5.3 更新、§5.4/§5.5 标历史、新增 §5.7；`docs/verify/line-b/t67-gate-narrowing.md` | architect（t67） |
| 2027-01-01 | **t85（round-7 F4 门禁补全）**：行为门禁 `behavior-models.json` schemaVersion 1.1 增补 **monster.attackSpeed**（legacy 不缩放 220/520/冷却不除 scale；旧 ÷scale 旧形态 goblin 400→550/1300/3468.75）、**monster.hitReaction**（reaction 800/400、不消费 `.atk [push aside]`；旧 ×3.6 → 108）、**monster.hitstun**（pc-evidence 199ms；旧 web 公式 220..560）三模型；`scan-behavior-drift.mjs` 按 `kind` 泛化 + `probe-t80-runtime.mjs` 子进程（`--experimental-transform-types` 导入真实 `dungeonEngine.ts`）+ `ts-resolve-hook.mjs`；新增 **R9-opt-in-required** 子规则（默认路径出现未实证替换且 profile 未显式 opt-in → blocker；显式 opt-in 仅 INFO）与 `R9-probe-unavailable`；新夹具 `t80-attack-speed-scale.ts`/`t80-pushaside-default-times36.ts`/`t80-hitstun-default-webformula.ts`；R10 `monsterHitstunMs` 改走当前默认路径 199ms（旧公式 220..520 保留 `monsterHitstunLegacyWebFormulaMs` 对照）；自检 16→21 项；22:12 快照：行为门禁 exit 0/blockers 0/warnings 0/models 4（四模型 drift 0）；demo t80-attack-speed / t80-pushaside / t80-hitstun 均 exit 2（R9-opt-in-required + R9-behavior-drift）；t48 不退化；显式 opt-in 合规 exit 0（infos 3）；主门禁 exit 0/`--strict` 0、`--all-src` 59/59；`--demo t49` exit 2 不退化；`docs/verify/line-b/t85-behavior-models.md` | architect（t85） |
| 2027-01-01 | **t76**：新增行为漂移/量级巡检门禁 `web-client/scripts/audit/scan-behavior-drift.mjs` + `behavior-models.json` + `fixtures/t48-move-speed-legacy-direct.ts`；规则 **R9**（行为漂移；t48 旧形态 BLOCK exit 2：993/1052=94.4% 样本 >1.5×；t73 实际代码 PASS：drift 0、ratio 1.0）与 **R10**（量级 sanity：HP/伤害/attackDelay/reach/hitstun/技能倍率/冷却/MP；8/8 通过）；阈值 driftRatio 1.5 / driftMinSamples 5 / driftMinFraction 0.10 / dash×1.5 / step≤stopDx / zeroLift；真实管线探针 `resolveMobDefaults→resolveMonsterProgression`（t75 AR-01，t79 修后 zeroLift=0）；主门禁 `DEFAULT_SRC_FILES`/`DEFAULT_SCAN_FILES` 纳入 `greedGrid`/`mobDefaults`/`physicsProfile`/`pvfCatalog`/`pvfTooltip` + `coverage` 分节 + `INFO-source-files-not-in-scan-list` + `--all-src`（59/59 missing=0）；`.stk` 作用域盲区 `R5-stk-field-read-outside-evidence-scope`（pm.usableJobs 等不再静默 ignored）；`stripSource` 字符串按行处理（修复注释误判）；自检 11→16 项（t76 新增 5），行为门禁 `--strict` 可接验收；规范 §3 增 R9/R10、新增 §5.8、§7 更新；`docs/verify/line-b/t76-behavior-gate.md` | architect（t76） |

**待 t56/t57 合并**：t56 `docs/audit/pvf-semantics-evidence.json` 落盘后为权威证据表（门禁默认优先读取）；t57 `docs/audit/unverified-semantics-misuse.md` 的消费点审计应逐项对应本规范 R1–R8 并补全证据表条目；t57 发现的 `provisional`/直接读取项由 t55/后续修复线按 R2 修复后重跑门禁。
