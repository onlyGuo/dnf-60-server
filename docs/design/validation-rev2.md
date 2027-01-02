# 版本档案 rev2（t33）校验实测记录

- 日期：2027-01-01
- 范围：`docs/design/schemas/version-profile.schema.json`（`dnf/version-profile/1` rev2）、`examples/a12-baseline.profile.json`、`examples/a5-draft.profile.json`、`examples/fallback-policy.json`、`examples/resolution-cases.json`、`tools/validate-profile.mjs`
- 未改动：`docs/design/web-parity-plan.md`、`web-client/src/**`、`web-client/core/**`、`src/main/java/**`
- 运行环境：Windows / node v24.14.0（零依赖；本机无 ajv / python jsonschema）

## 1. 正向校验（最终输出）

命令（项目根）：

```powershell
node docs/design/tools/validate-profile.mjs
```

输出（2027-01-01 复跑，exit=0）：

```text
PASS a12-baseline.profile.json (profileId=ch12, status=baseline; 9 项语义检查; provenance 67 条)
PASS a5-draft.profile.json (profileId=ch5, status=draft; 8 项语义检查; provenance 20 条)

全部 2 个 profile 通过
PASS resolution-cases: 8/8 通过（matched→mode 统一规则）
```

检查项（rev2 新增部分）：

1. `combat` / `monster` 可选段的 `coef` / `coefRange` 语义：
   - `verified`：value（或 min/max）必须为数字、`fallback` 不得 `true`、`coefRange` 要求 `min<=max`；
   - `provisional`：value（或 min/max）必须为数字、`fallback` 必须 `true`、`status=baseline` 的 profile 不允许、路径必须登记在 `examples/fallback-policy.json.provisionalFallbacks.entries`；
   - `unverified`：value 必须 `null`（coefRange 为 min=max=null）、不得 `fallback=true`。
2. `engine === null` 的 profile 不得携带带数值的 `combat`/`monster` 系数（A5 不继承 A12 系数）。
3. `examples/resolution-cases.json` 8 例按统一规则计算 `matched → mode` 并比对 `expect {mode, engineConstantsAllowed, warn}`。
4. 原有检查保持不变（JSON Schema 子集；baseline 的 engine/detect 非 null；provenance 路径存在且覆盖 mustRevalidate；inheritable/mustRevalidate 不重叠；inherits 可解析；fieldTable 引用命中）。

## 2. A12 / A5 档案核对

| 项 | A12（ch12） | A5（ch5） |
|---|---|---|
| status | baseline | draft |
| engine | 6 组常量（见文档 §7） | `null`（未逆向） |
| combat | 实测部分：`variance.horizontal 0.9~1.1`、`variance.vertical 0.8~1.2`、`scales.attributeRead 10.0`、`scales.statusRate 0.01`、`scales.percent 100.0`、`scales.skillFlat 0.9`（verified，带 source）；`crit.*`/`multiplier.*`/`cooldown.*` 全部 `unverified(value=null)` | `null`（显式；不继承） |
| monster | 实测部分：`attackSpeed.permilleBase 1000`（verified）；`moveSpeed.toPxPerSec`、`rhythm.*`、`damage.*`、`hitRecovery.*`、`reachPx.*` 全部 `unverified(value=null)` | `null`（显式；不继承） |
| compat | `inheritable` 不含 combat/monster；`mustRevalidate` 含 `combat`、`monster`；`fallbackPolicy=inherit-with-warnings`；`driftPolicy=accept-if-structure-ok` | `inheritable` 不含 combat/monster；`mustRevalidate` 含 `combat`、`monster`；`fallbackPolicy=pvf-only`；`driftPolicy=reject` |
| provenance | 67 条（含 `combat`、`monster`、`engine.hit.hitstopScaleMs` 更正说明） | 20 条（含 combat/monster 不继承说明） |

provisional 回退登记（`examples/fallback-policy.json.provisionalFallbacks.entries`，均为 web 现状硬编码、非 PC 实证）：暴击率 0.28、暴击 ×1.5、背击 ×1.08、伤害浮动 0.92..1.08、技能 1.65+0.13L、冷却 700/25000（默认 2400）、怪物速度 `/260 clamp(0.85,2.1)`（boss ×1.2、Y ×0.65）、attackDelay 1500/下限 400、thinkTerm 500、destinationChangeTerm 500、HP 95+lv²×7.5+lv×38、伤害 12+lv×4.5（难度 ×(1+0.25×diff)）、硬直 `520-recov×0.22 clamp(220,560)`、reach 72/180。A12 的 `provenance.combat`/`provenance.monster` 已写明这些是 provisional 回退、不得当作 PC 事实。

## 3. 变异样例回归（临时目录，不写入仓库）

做法：把 `docs/design` 复制到系统临时目录；对 A12/A5 副本做字段变异写入临时 `mut/`（不放进 `examples/` 避免污染默认加载），用 `node <tmp>/tools/validate-profile.mjs <变异文件>` 运行；resolution 变异则改临时 `examples/resolution-cases.json` 后无参运行并恢复。对每个变异断言：退出码非 0 且输出含预期关键词。结果为 21/21 符合预期（基线正向 1 + profile 变异 14 + resolution 变异 6），复跑 exit=0。

| # | 样例 | 期望 | 实际 exit |
|---|---|---|---|
| m01 | `engine.movement.walk.x = 0` | 拦截（exclusiveMinimum） | 1 |
| m02 | `engine = null` 但 status=baseline | 拦截（baseline engine 不得为 null 等） | 1 |
| m03 | 删除 `provenance["engine.hit.recoveryMax"]` | 拦截（mustRevalidate 缺 provenance 证据） | 1 |
| m04 | 增加 `provenance["engine.nope"]` | 拦截（provenance 键在 profile 中不存在） | 1 |
| m05 | `detect.pvf.sha256` 截断 8 位 | 拦截（pattern 不匹配） | 1 |
| m06 | `combat.crit.rate = 0.28`（裸数字） | 拦截（oneOf 0 分支） | 1 |
| m07 | `combat.crit.rate = {status:"verified", value:null}` | 拦截（verified 必须 value 数字） | 1 |
| m08 | `combat.scales.skillFlat = {status:"provisional", value:0.9}`（缺 fallback） | 拦截（provisional 必须 fallback=true） | 1 |
| m09 | `combat.variance.horizontal = {status:"verified", min:1.1, max:0.9}` | 拦截（min>max） | 1 |
| m10 | `combat.variance.vertical = {status:"unverified", min:0.8, max:1.2}` | 拦截（unverified 必须 min=max=null） | 1 |
| m11 | A12 baseline 写 `status:"provisional"` 项 | 拦截（baseline 不允许 provisional） | 1 |
| m12 | A5 `combat.scales.skillFlat = {verified, 0.9}` | 拦截（engine=null 不得携带带数值的 combat 系数） | 1 |
| m13 | A5 `monster.attackSpeed.permilleBase = {verified, 1000}` | 拦截（engine=null 不得携带带数值的 monster 系数） | 1 |
| m14 | 删除 `provenance.combat`/`provenance.monster` | 拦截（mustRevalidate 缺证据） | 1 |
| r01 | resolution-case `matched="default"` | 拦截（不在枚举 + 已取消旧值） | 1 |
| r02 | `unknown-no-profile` 期望 `mode=pvf-only` | 拦截（expect.mode 不符，实际 rejected） | 1 |
| r03 | `exact-a5-pvf-only` 期望 `mode=exact` | 拦截（expect.mode 不符，实际 pvf-only） | 1 |
| r04 | `exact-a5-pvf-only` 期望 `engineConstantsAllowed=true` | 拦截（实际 false） | 1 |
| r05 | `unknown-no-profile` 期望 `engineConstantsAllowed=true` | 拦截（实际 false） | 1 |
| r06 | `exact-a12` 期望 `mode=pvf-only` | 拦截（expect.mode 不符，实际 exact） | 1 |
| baseline | 未变异的两个 profile + resolution-cases | 通过 | 0 |

说明：变异脚本是本次临时运行（`%TEMP%\t33-mut*.mjs`），不写入仓库；上表可用同一方法复现。r01 的完整输出还显示 `mode 不在枚举内: default`、`expect.mode="exact"，实际="default"`。

## 4. resolution-cases 8 例（`examples/resolution-cases.json`）

| case | matched | profile | 期望 mode | engineConstantsAllowed | warn |
|---|---|---|---|---|---:|
| exact-a12 | exact | ch12（engine 存在） | exact | true | false |
| drifted-a12 | drifted | ch12 | drifted | true | true |
| compatible-a12 | compatible | ch12 | compatible | true | true |
| exact-a5-pvf-only | exact | ch5（engine=null） | pvf-only | false | true |
| drifted-a5-pvf-only | drifted | ch5 | pvf-only | false | true |
| compatible-a5-pvf-only | compatible | ch5 | pvf-only | false | true |
| unknown-no-profile | unknown | null | rejected | false | true |
| unknown-with-a5-present | unknown | null | rejected | false | true |

规则（唯一映射，取消 default/fallback）：`unknown → rejected`（不进入依赖引擎常量的玩法，也不得进入 pvf-only）；命中 profile 且 `engine!==null` 且 `fallbackPolicy!=='pvf-only'` → `mode` 取 `matched` 对应的 exact/drifted/compatible；命中 profile 但 `engine===null` 或 `fallbackPolicy==='pvf-only'` → `pvf-only` 并告警。

## 5. 与 t5 字段表的对齐（2027-01-01，t5 completed）

- `analysis/pvf/fields-a12.json` alignment：`checkedExtensions=[.chr,.atk,.mob,.skl]`、`matched=91`、`missingInPvf=[]`（来源 `docs/reverse/pvf-data-fields.md §8.3`）；已写入 `examples/pvf-fields-a12.json.alignmentWithT5`。
- 4 处同步修正（t5 反馈）：
  1. `.atk [hit info]` 为**行内 kv**（如 `` `[blow]` `[no blood]` -1 -1 ``；3,315 次/3,293 文件），不是 block；
  2. `.ani` 帧属性 `0x0B GRAPHIC EFFECT` 值=6 时实际 `+4B`（不是 +6B；6 个 veiledcut 文件）；
  3. 补齐帧属性 `0x01(u8)/0x18(u16)/0x1A(u32)`（1,056 文件）与全局 `0x12(15B)/0x1C(u16)`（232 文件）；运行时 `pvfFormat.ts` 修复建议见 `docs/reverse/pvf-data-fields.md §8.1`（参考 `web-client/tools/ani_parser_v2.py`），由 t13/D2 实施；
  4. `.mob [waiting motion]` 非必填（533/1,135 提供），已从 required 移到 optional。
- 运行时 `pvfFormat.ts` 的 4 处 ANI 缺陷（0x0B 值=6 的 +4B、文本判定前 64 字节 ASCII 无 NUL、0x01/0x18/0x1A、全局 0x12/0x1C；合计 1,187 个二进制受影响）属 t13/D2 实现范围，本设计只记录契约，不改源码。

## 6. 结论

- 两个 profile 通过 schema 与全部语义检查；A5 的 `combat`/`monster` 显式 `null` 且不被继承；A12 只填有实证来源的 combat/monster 项，未证实项一律 `unverified(value=null)`。
- `matched` 4 值 / `mode` 5 值的统一语义已写入 schema `$defs`、`examples/resolution-cases.json`、`examples/fallback-policy.json`、`docs/design/versioned-pvf-schema.md`，取消 `default`/`fallback`；`unknown` 必须 `rejected`，`pvf-only` 仅限「命中 profile 且 engine=null 或 fallbackPolicy=pvf-only」。
- 变异回归 21/21 符合预期；provisional 回退全部登记并可追踪，未证实数值没有写进 baseline 的 verified。
