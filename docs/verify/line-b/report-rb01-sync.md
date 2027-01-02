# t45 补充记录：t15 独立验证脚本同步 RB-01（t37）新语义

> 任务：`t45`（执行者 `verifier-b`；t15 原报告与证据的作者）。
> 背景：`t37`（`web-engineer-2`，RB-01 修复）把 `resolveVersionProfile` 的安全门收紧为：
> `drifted`/`compatible` 必须结构校验通过（`structOk === true`），缺 `structure`（`null`/`undefined`）一律不匹配 → `mode='rejected'`、`engineConstantsAllowed=false`。
> 由此 t15 脚本 `web-client/scripts/line-b/verify-config-fallbacks.mjs` 中两处旧 A5 用例（未提供 `structure` 却断言 `pvf-only`）出现 2 项 FAIL（基线实测 **33/35**）。
> **本记录仅补充说明 t45 的脚本同步、回归与结果，不更改 t15 原 verdict，也不更改 t37 的产品实现。**

## 1. 采用的源码语义（只读核对）

`web-client/src/data-pvf/types.ts`：

```ts
export interface VersionStructureCheck {
  headerOk: boolean
  listsOk: boolean
  ruleFilesOk: boolean
  samplesOk?: boolean
  details?: string[]
}
// VersionFingerprint.structure?: VersionStructureCheck | null
```

`web-client/src/data-pvf/profileResolver.ts`（RB-01 / t37 后，只读，未修改）：

- `structurePassed(fp)`：`structure` 为 null/undefined → 返回 `null`；否则返回
  `s.headerOk === true && s.listsOk === true && s.ruleFilesOk === true && s.samplesOk !== false`。
- `compatible` 分支（profile 无 `detect.pvf` 或 observed 未给 pvf 指纹，例如 A5 草稿只给 `DNF_test.exe` 指纹）：`if (structOk !== true)` → `matched=null`；随后 `resolveVersionProfile` 把它映射为 `unknown` → `mode='rejected'`、`engineConstantsAllowed=false`、`profileId=null`。
- `exact` 路径：`structure` 未提供仍可 exact（既有用例 `resolver.a12-exact` 不带 `structure`，保持通过）；`structure` 一经提供且核心项失败则拒绝（`structureCoreFailed`）。

因此 A5 的 `compatible → pvf-only` 场景必须提供**结构校验通过**的观测；只给 exe 指纹不构成「命中」。

## 2. 本次改动（仅 `web-client/scripts/line-b/verify-config-fallbacks.mjs`）

1. **两处旧 A5 用例只补输入，断言与 id 不变**：
   - 抽出 `A5_EXE_FP`（原 `A5_DRAFT_PROFILE.detect.exe` 的 file/sha256/size，与 t15 相同）；
   - `A5_STRUCT_OK = { headerOk: true, listsOk: true, ruleFilesOk: true }`（最小合法集；`samplesOk` 可选，按源码省略即不否决）；
   - `rA5` 输入由 `{ exe: … }` 改为 `{ ...A5_EXE_FP, structure: A5_STRUCT_OK }`，代表「A5 真实且结构校验通过」场景；
   - `resolver.a5-pvf-only`：`mode === 'pvf-only' && profileId === 'ch5' && engineConstantsAllowed === false`（**表达式未改**）；
   - `resolver.a5-no-a12-inherit`：`profile?.engine === null && profile?.combat === null && profile?.monster === null`（**表达式未改**）；
2. **新增 4 条负向回归（同一 A5 指纹 `A5_EXE_FP`，防 RB-01 安全门回退）**：
   - `resolver.a5-missing-structure-rejected`：`structure: null` → `mode==='rejected' && profile===null && engineConstantsAllowed===false`；
   - `resolver.a5-undefined-structure-rejected`：不提供 `structure` 字段（`undefined`）→ 同上三项；
   - `resolver.a5-structure-failed-rejected`：`structure: { ...A5_STRUCT_OK, headerOk: false }` → 同上；
   - `resolver.a5-samples-failed-rejected`：`structure: { ...A5_STRUCT_OK, samplesOk: false }` → 同上（`samplesOk === false` 在 `structurePassed` 中否决通过）。
   - 4 条的断言表达式同为 `r.mode==='rejected' && r.profile===null && r.engineConstantsAllowed===false`；脚本内放在 `/* ---------- 3b. RB-01 安全门负向回归（t45 新增） ---------- */` 注释段之后。
3. **其它 33 项断言与数值未改**；脚本头部注释、`check()` 定义、回退表/数据驱动/硬编码扫描等逻辑未动；未修改产品源码、`tests/data-pvf`、`tests-protocol`，未回退或改动 t37 实现。

> 说明：脚本末尾没有 `process.exitCode` 设置（t15 原样，保持不改）；因此退出码恒为 0，本次以 `SUMMARY` 计数为判定依据（与 t15 一致）。如果后续希望失败时非零退出，可在汇总后加 `process.exitCode = report.summary.fail > 0 ? 1 : 0`，属未做的建议项。

## 3. 重跑命令、退出码与计数

环境：Node v24.14.0，cwd 见各条命令。

| 命令 | 退出码 | 输出摘要 |
|---|---|---|
| cwd=`web-client`：`node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs scripts/line-b/verify-config-fallbacks.mjs` | **0** | **SUMMARY 39/39 pass, 0 fail** |
| cwd=仓库根：`node --experimental-transform-types --import ./web-client/tests-protocol/ts-resolve-hook.mjs web-client/scripts/line-b/verify-config-fallbacks.mjs --json docs/verify/line-b/evidence/verify-config-fallbacks-rb01.json` | **0** | **SUMMARY 39/39 pass, 0 fail**，写出 `evidence/verify-config-fallbacks-rb01.json` |
| cwd=仓库根，任务字面命令 `… --import ./tests-protocol/ts-resolve-hook.mjs web-client/scripts/line-b/verify-config-fallbacks.mjs` | **1** | `ERR_MODULE_NOT_FOUND: file:///F:/…/tests-protocol/ts-resolve-hook.mjs`——从仓库根执行时 hook 相对路径应为 `./web-client/tests-protocol/…`，属**路径写法**问题，非断言失败；等价命令见上一行（exit 0） |
| cwd=`web-client`，字面相对路径 `web-client/scripts/line-b/…` | **1** | 同上，路径自 cwd 重复 `web-client/` 不存在；用 `scripts/line-b/…` 即 exit 0 |

RB-01 前基线（t45 开始、仅作对照）：同脚本 cwd=`web-client` 运行 **33/35 pass, 2 fail**，两条 FAIL 为 `resolver.a5-pvf-only`（`mode=rejected matched=unknown allow=false`）与 `resolver.a5-no-a12-inherit`（`profile` 为 null 无法断言 engine/combat/monster）。

## 4. 新旧证据对比（只核对，不改原证据）

- 旧证据 `evidence/verify-config-fallbacks.json`（t15 快照，**35/35 pass**）保留不动；新证据为 `evidence/verify-config-fallbacks-rb01.json`（**39/39 pass**）与 `evidence/verify-config-fallbacks-rb01.brief.txt`（PASS/FAIL 摘要与 `SUMMARY` 行）。
- 原 35 个 check id **全部保留**、结论全部 `ok=true`；无删除。
- 新增 4 个 id：`resolver.a5-missing-structure-rejected`、`resolver.a5-undefined-structure-rejected`、`resolver.a5-structure-failed-rejected`、`resolver.a5-samples-failed-rejected`，全部 `ok=true`（detail 均为 `mode=rejected matched=unknown profile=null allow=false`）。
- 原有两条 A5 用例在 RB-01 后仍通过：`resolver.a5-pvf-only — mode=pvf-only matched=compatible allow=false`、`resolver.a5-no-a12-inherit — A5 draft: engine=null combat=null monster=null`。
- `coefSummary` / `caseDetails` / `mutantResults` / `stringFormulasInRegistry` 新旧完全一致。
- 仅以下差异来自 t15 之后其它线对产品代码的改动（非本次脚本改动；本次未动 `combat.ts`/`profiles.ts`/`monsterAi.ts`）：
  - `combat.a12-damage-provisional-and-warned` 的 detail 中 `fallbackUsed` 由 7 项变为 8 项（多 `combat.multiplier.damageBonusPercent`，check 表达式未改，仍 ok=true）；
  - `hardcodeScan.hits` 中 `300` 由 2 处变 1 处；`unregisteredFallbackKeys` 由 3 个变为 `[]`（t15 的 F2 观察项已被其它线补登记）。

## 5. 声明

- t45 写入范围：`web-client/scripts/line-b/verify-config-fallbacks.mjs`（修改）；`docs/verify/line-b/report-rb01-sync.md`、`docs/verify/line-b/evidence/verify-config-fallbacks-rb01.json`、`docs/verify/line-b/evidence/verify-config-fallbacks-rb01.brief.txt`（新增）；`docs/verify/line-b/report.md` 末尾追加指向本记录的一行（不改原 verdict）。**未改产品源码、`tests/data-pvf`、`tests-protocol`、`tests/baseline`、t37 实现、t15 原证据文件与 t15 verdict。**
- 复现：`cd web-client; node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs scripts/line-b/verify-config-fallbacks.mjs --json ../docs/verify/line-b/evidence/verify-config-fallbacks-rb01.json`。
