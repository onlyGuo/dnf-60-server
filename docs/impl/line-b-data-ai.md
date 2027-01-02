# 线 B（t13）实施说明：数据驱动解析、版本配置、技能/伤害/怪物 AI 模块

> 任务：t13（web-engineer-2）。基线：`docs/design/web-parity-plan.md` §4.2/§5（t11 定稿）、`docs/design/schemas/version-profile.schema.json`（dnf/version-profile/1 rev2，t33）、`docs/reverse/combat-skill-damage.md`（t2）、`docs/reverse/monster-dungeon-ai.md`（t3）、`docs/reverse/pvf-data-fields.md`（t5）、`docs/reverse/protocol-boundary.md` §2（t8）。
> 结论先说：线 B 全部以**纯逻辑模块 + 单测**交付；`dungeonEngine.ts` 的接线按写范围留给 t20（integrator），`pvfCatalog/pvfFormat/pvfWorker` 已接入 data-pvf 并在小处做了安全加固。**没有把任何无实证数值写成 A12 事实**：combat/monster 系数全部 `verified/provisional/unverified` 标记，未实证项走 `combat.ts` 的 `PROVISIONAL_FALLBACKS` 显式回退表并逐项告警。

## 1. 改动清单（写范围内）

| 文件 | 改动 |
|---|---|
| `web-client/src/data-pvf/**`（新增） | 见 §2 模块表；全部纯逻辑、无 DOM 依赖 |
| `web-client/src/pvfCatalog.ts` | `PvfAtkDef` 新增字段并改用 `parseAtkScript`；`PvfMonsterDef` 新增 AI 字段并改用 `parseMobScript`；`PvfSkillCombatSpec` 扩展并改用 `parseSklScript`；`JobClassMeta.initialValues`；新增 `PvfCatalog.dataDiagnostics`（warn 级诊断，最多 1000 条）；**既有字段/签名不删改** |
| `web-client/src/pvfFormat.ts` | 按 t5 §8.1 修正 `.ani` 解析 4 处（`0x0B graphicEffect=6` 负载 4B；文本判定需前 64B 全可打印 ASCII 且无 NUL；帧属性 `0x01`=u8/`0x18`=u16/`0x1A`=u32；全局 `0x12`=15B/`0x1C`=u16）；未知标签写诊断并安全停止；`parseBinaryAni` 保持原签名并新增可选 `diagnostics?: string[]`；解析异常安全降级为空 AniDef；新增导出 `looksLikeTextAni` |
| `web-client/src/pvfWorker.ts` | OPFS/IDB 命名空间按 profile 隔离（ch12 沿用旧根）；manifest 分槽写入 + 指针槽；离线回退只读经校验的缓存（绝不跨版本读旧 A12 manifest）；`init` 接受可选 `profileId`；返回 `profileId` / `manifestFromCache` / `version`（`VersionResolution`）；`readAnis` 收集 `.ani` 诊断。**t37（RB-01/07）**：t6 §6.3 结构校验接入 `initEngine`（`collectPvfStructure` → `evaluatePvfStructure` → `fingerprintFromManifest(..., {structure, scriptVersion, pvf:{entries,legacyXor,header}})` → `resolveVersionProfile`），`rejected` 清状态并抛错（主线程遮罩）、检测 profileId 与请求命名空间不一致拒绝；删除 `currentManifest`/`unvalidatedManifestWarn` 死变量；`loadAudioXml` 返回可读性 `xmlOk`；`parsePvfDirectory` 记录 PVF 头观测与目录 CRC 结果 `pvfCrcOk` |
| `web-client/tsconfig.json` | 增加 `"allowImportingTsExtensions": true`（captain 授权；现有 `noEmit:true` 已满足前提）。根 `include` 仍为 `["src"]`；测试类型检查用独立 `tests/data-pvf/tsconfig.json`（t37 RB-09） |
| `web-client/tests/data-pvf/**`（新增；t37 扩充） | `node:test` **77 项** + 真实 A12 脚本文本夹具（`fixtures/`，9 个由 `analysis/pvf/scripts/*.json` 重建 + `summonsandorex.skl.txt` 从真实 `Script.pvf` 导出 37 列）；`workerGating.test.ts` 在 Node 中执行真实 `pvfWorker.init`（5 项：A12 exact / 目录头损坏 rejected / exe 不符 rejected / 离线无校验缓存不回退 / 请求 ch5 遇 ch12 指纹拒绝）；`tsconfig.json` + `node-shims.d.ts` 独立类型检查 |
| `web-client/scripts/baseline.mjs` | （t37 RB-09，captain 授权范围含 baseline.mjs）node:test 步骤同时收集 `tests/baseline/*.test.mjs` 与 `tests/data-pvf/*.test.ts`；不改变其它步骤与 `dist` 约定 |
| `web-client/src/data-pvf/types.ts` | 仅保留 t13 原字段（`VersionStructureCheck` 含 `headerOk/listsOk/ruleFilesOk/samplesOk?/details?`）；t37 未保留任何额外增改 |
| `docs/impl/line-b-data-ai.md` | 本文（§3.2、§4.4、§5、§6、§7、§9、§10 已按 t37 修订） |

未改：`main.ts`、`dungeonEngine.ts`、`input.ts`、`types.ts`、`core/**`、`public/wasm/**`、`src/data/**`、`a12Client.ts`、`tests/golden/**`、`src/main/java/**`。`pvfPanels.ts` / `pvfTooltip.ts` 无需改动（技能 MP/CD 展示已从 `.skl` 读取；本轮不触碰其 UI 逻辑）。

## 2. `data-pvf` 模块与导出符号

| 模块 | 导出（主要） | 职责 |
|---|---|---|
| `types.ts` | `VersionProfile`、`DetectSection`、`EngineSection`、`CombatSection`、`MonsterSection`、`ProfileCoef`、`ProfileCoefRange`、`VersionFingerprint`、`VersionResolution`、`VersionMatch`、`VersionMode`、`VersionStructureCheck`、`PvfDiagnostic` 等 | 严格对齐 `version-profile.schema.json` rev2（combat/monster 为 profile **顶层**可选段） |
| `profiles.ts` | `A12_BASELINE_PROFILE`、`A5_DRAFT_PROFILE`、`BUILTIN_PROFILES`、`findBuiltinProfile(id)` | 由 `docs/design/examples/*.profile.json` 机械生成；测试逐字段 deepEqual 断言一致（修改 profile 请先改 examples 再同步生成） |
| `schema.ts` | `VERSION_PROFILE_SCHEMA` | 由 schema.json 机械生成，供运行时校验器 |
| `scriptParser.ts` | `parsePvfScript(text)`、`topKvs/topSecs/firstKv/firstSec/rawTexts`、`extractEnum/extractEnums/extractBacktickStrings/unquoteValue`、`parseFirstNumber/parseNumberList/extractNumbers`、`DiagnosticCollector`、`stripPvfComment` | 通用 CP949 文本 KV/块树解析：`[key] value`、`[key]…[/key]`、无 `[/key]` 的块遇到下一个纯 `[key]` 自动闭合、`//` 注释；与 t5 `pvf_script_parser.py` 规则一致 |
| `atkParser.ts` | `parseAtkScript(text, path): ParsedAtk`、`parseAttackType`、`parseDamageReaction`、`DAMAGE_REACTION_CODES`、类型 `ParsedAtkFields/ParsedAtk/AtkAttackKind/AtkDamageReaction/AtkHitInfo` | `.atk` 字段解析（见 §4.1） |
| `chrParser.ts` | `parseChrScript(text, path): ParsedChr`、`ChrInitialValues`、`ChrWeaponHitInfoRow`、`ChrWeaponSkillInfoRow` | `.chr` 的 `[initial value]` 17 子键、growtype/awakening 块、`[weapon hit info]`/`[weapon skill info]`、`[attack info]` 列表、motion 路径、`[skill]` 对 |
| `mobParser.ts` | `parseMobScript(text, path): ParsedMob` | `.mob` 数值/节奏/AI 字段、`[ai pattern]` 5 难度块、`[cooltime]`、`[attack info]`/`[attack motion]`、`[ability category]`（HP MAX 倍率）、`[category]`、`[face image]` |
| `sklParser.ts` | `parseSklScript(text, path): ParsedSkl`、`SklModeData`；**t37 新增** `LEVEL_INFO_MAX_COLS = 64` | `.skl` 顶层 + `[dungeon]/[pvp]/[death tower]/[warroom]` 模式段：`consume mp` / `cool time` / `casting time` / `start cool time` / `static data` / `level info`（首值=列数，1..64 且 ≤ 可用数值数）/ `level property` / `shake screen` / `skill command advantage` / `weapon effect type` 等 |
| `aniParser.ts` | `parseAniScript(path, bytes): { ani, summary, diagnostics }`、`summarizeAni`、`attackReachFromAni` | 包装 `pvfFormat.parseBinaryAni`，补 `.ani` 摘要与攻击框水平远端 `max(|x|, |x+w|)` |
| `combat.ts` | `computeDamage(args)`、`resolveCooldown(args)`、`resolveMpCost(args)`、`resolveSkillSeriesValue`、`resolveSkillMultiplierFromLevelInfo`、`resolveCoef`、`resolveCoefRange`、`PROVISIONAL_FALLBACKS`；**t37 新增** `applyAttributeReadScale(raw, profile, warnings?, fallbackUsed?)`、`statusPermilleToRate(rawPermille, profile, …)`、`applySkillFlatScale(raw, profile, …)`、`rollHitVariance(profile, rng?)`（返回 `HitVarianceResult`） | 战斗/技能纯逻辑（见 §5） |
| `monsterAi.ts` | `decideMonsterAction(input)`、`resolveMonsterProgression`、`resolveMonsterReach`、`resolveMonsterHitstunMs`、`computeMonsterMaxHp`、`computeMonsterAttackDamage`、`atkHitInfoReachCandidate`、`describeMonsterSpeedSource`；**t37**：`MonsterCaps.attackSpeed?`、`MonsterProgression.attackSpeedScale?`；无 `num()` 直读，全部经 `resolveCoef` 登记 | 怪物状态机/属性（见 §6） |
| `cacheKeys.ts` | `opfsRootForProfile`、`idbNameForProfile`、`safeProfileToken`、`manifestSlotKey`、`manifestPointerKey`、`manifestMatchesProfile`、`manifestPvfFingerprint`、`manifestExeFingerprint`、`findManifestPvf`、常量 `LEGACY_A12_OPFS_ROOT` 等 | OPFS/IDB/manifest 缓存键与校验纯函数（见 §7） |
| `profileValidator.ts` | `validateVersionProfile(profile, knownProfileIds?)`、`lookupPath`、`leafPaths`、`expandPatterns` | 移植 t6/t33 `validate-profile.mjs` 的 JSON Schema 子集 + 语义校验（status=baseline 完整性、provenance 路径存在性、mustRevalidate 覆盖、inheritable 不重叠、inherits 存在、coef 语义、engine=null 不得带数值 combat/monster）；不查 fieldTable 文件系统（运行时无法访问 docs；由设计期工具负责） |
| `profileResolver.ts` | `resolveVersionProfile(fingerprint, options?)`、`matchProfile`、`resolveMatchedMode`、`fingerprintFromManifest`、`getProfileById`；**t37 新增** `evaluatePvfStructure(obs: PvfStructureObservation): PvfStructureEvaluation`、类型 `PvfStructureObservation` / `PvfStructureEvaluation` / `ProfileMatchAttempt` | 版本指纹匹配与 matched→mode 统一规则（见 §3）；RB-01 结构校验纯函数 |
| `index.ts` | `export *` 上述模块 | 统一入口（测试/后续接线可直接 `import … from './data-pvf/index.ts'`） |

## 3. 版本档案与版本解析

### 3.1 数据契约（t33 rev2）

- `schemaVersion=1`，`profileId` 用 `ch12`/`ch5`（不是 `a12`）；`engine` 仍只有 tickHz/movement/physics/hit；**`combat`/`monster` 为顶层可选段**，其中每个系数是 `coef`（`{status, value, source, fallback?, note?}`）或 `coefRange`（`{status, min, max, source, fallback?, note?}`），`status ∈ verified|provisional|unverified`。A12 baseline 中暴击/倍率/冷却钳制/怪物系数等未定位项均为 `unverified, value=null`；`variance.horizontal/vertical`（击退/浮空随机浮动 0.9~1.1 / 0.8~1.2）与 `scales.*`、`monster.attackSpeed.permilleBase=1000` 为 verified。A5 草案 `engine=null` 且 `combat=null`/`monster=null`。

### 3.2 `resolveVersionProfile(fingerprint, options?)`

```ts
interface VersionFingerprint {
  code?: string | null                 // 服务端将来若暴露激活 code
  manifestVersion?: string | null
  pvf?: { sha256?: string; size?: number; entries?: number; legacyXor?: boolean; header?: Partial<PvfHeaderFingerprint>; etcParameterSha256?: string } | null
  exe?: { file?: string; size?: number; sha256?: string } | null
  scriptVersion?: string | null
  entryCounts?: Record<string, number>
  structure?: { headerOk: boolean; listsOk: boolean; ruleFilesOk: boolean; samplesOk?: boolean } | null
}
```

返回 `VersionResolution`：

```ts
{ profile: VersionProfile | null, profileId: string | null,
  matched: 'exact'|'drifted'|'compatible'|'unknown',
  mode: 'exact'|'drifted'|'compatible'|'pvf-only'|'rejected',
  engineConstantsAllowed: boolean,
  warnings: string[], fallbackUsed: string[], missingFields: string[],
  resolution: { matched, mode, profileId, engineConstantsAllowed, warnings } // 与 schema $defs.resolution 同形，供 t31/t32 采证
}
```

匹配规则（t6 §6.2 + t11 §5.3 + t33 resolution-cases）：

> t37（RB-01/02）收紧后的安全语义：`drifted` 与 `compatible` 都以 **`structOk === true`** 为硬条件（`structure` 缺失或任一项 false 一律不匹配）；`softFingerprintHits` 仅计非 exe 软指纹（`scriptVersion / pvf.size / pvf.entries / header.formatVersion / header.treeLength / header.fileCount / header.treeKey / legacyXor / entryCounts`）；`pvf.size` 不能单独成立证据。

1. **exact**：`profile.detect.pvf.sha256` 与 observed `pvf.sha256` 相等且 size 不矛盾；profile 声明了 exe 时 observed exe 必须也匹配（**exe 不符 → 不得 exact，不匹配 → rejected**，不做「仅告警」；RB-02 选 (a) 按 t6 §6.2 表）。若调用方提供了 `structure` 且核心项 `headerOk/listsOk/ruleFilesOk` 任一非 true → 精确指纹也拒绝（t6 §6.3/§6.4）；`samplesOk=false` 不否决 exact。未提供 `structure` 时 exact 仍可命中。A12 实测指纹 `eae8983d…` + `DNF.exe f8cb4d4e…` → exact/ch12。
2. **drifted**：profile 声明了 detect.pvf，observed pvf sha/size 不等；`compat.driftPolicy !== 'reject'`；**`structure` 必须提供且 `headerOk&&listsOk&&ruleFilesOk` 全 true（`samplesOk !== false`）**；证据必须 `codeMatch` 命中，或 `exeOk` 命中且至少 1 项非 exe 软指纹；仅 `pvf.size`/软指纹巧合、无 exe/code 一律不匹配。drifted 必带 `pvfDrift` 告警；`driftPolicy=reject`（ch5 当前）或结构失败 → 不匹配。只改 Script.pvf sha、同 exe、未提供 structure → rejected。
3. **compatible**：无 exact/drifted 命中（profile 无 detect.pvf，或 observed 未给 pvf 指纹）；**必须 `structure` 全通过（三项全 true 且 `samplesOk !== false`）** 且 exe sha 命中；或 code 命中且档案无任何指纹可比对（同样要求结构通过）。缺 structure 或结构失败 → 不匹配。必带告警。
4. **unknown**：以上都不成立 → `profile=null, profileId=null, mode='rejected', engineConstantsAllowed=false`，warnings 含「未识别的客户端版本」；**禁止套用 A12 常量，不做「无匹配 pvf-only」**。
5. 命中后 mode 映射（`resolveMatchedMode`）：`unknown→rejected`；命中 profile 且 `engine===null` 或 `compat.fallbackPolicy==='pvf-only'` → `pvf-only`（`engineConstantsAllowed=false`，告警「引擎常量未校准」，`missingFields` 含 engine 等）；否则 mode 取 matched 对应值，`engineConstantsAllowed=true`，drifted/compatible 必告警。已按 `docs/design/examples/resolution-cases.json` 的 8 个 case 回归（测试 `resolution-cases.json 8/8`）。
6. A5 当前草稿（`detect.pvf=null`，仅 `DNF_test.exe` 指纹）：给 exe sha **且提供结构校验通过**时 matched=compatible → mode=pvf-only（告警；不套 A12 引擎常量）；**缺 structure 的 A5 exe 指纹现在按 RB-01 一律 rejected**（t15 脚本的旧 A5 用例由 t45 同步补合法 structure 输入，断言不变）。t11 §5.3 要求「玩法绝不带 pvf-only 或 unknown 进入」，**上层（t20/t24）必须据 `mode` 决定不进入玩法/遮罩提示**。
7. **`evaluatePvfStructure(observation)`**（t37 新增，纯函数，RB-01）：t6 §6.3 结构校验——PVF 头（guidLen>0、formatVersion==期望 86826、fileCount>0、treeLength 4 对齐、bodyBase 一致、headByteLength≥bodyBase、目录 CRC 通过）、核心 8 个 `.lst` 存在且声明条目数的比对、ruleFiles 必填 tags（正则 `^\s*\[tag\]`，i 模式）与 `[script version]` 提取（剥 `//` 注释后取首 token；A12 实测 `20110217`）、抽样 `.chr`（job+moveSpeed+jumpPower+body image path）/`.mob`/`.skl`/`.atk`/`.map`/ANI（至少一帧）各一可解析、audio.xml 可读、manifest 含 Script.pvf 与 DNF.exe/DNF_test.exe。期望值默认取内置档案 `pvf.lists`/`pvf.ruleFiles`，可被 t24 覆盖。返回 `{check: VersionStructureCheck, scriptVersion}`；不抛异常。
8. **worker 生产接线**（RB-01，`pvfWorker.initEngine`）：读 manifest（网络 / 离线校验缓存）→ 选命名空间 → 读 PVF 头与目录 → 加载 audio.xml（返回可读性）→ `collectPvfStructure` 收集观测（核心 `.lst` 文本/行数、ruleFiles 文本、各扩展名**按文件大小降序**取样本：`.chr/.mob/.skl/.map` 各 3、`.atk` 6、`.ani` 3 个 >4 字节——真实 A12 最小 .ani 为 0/6 字节空帧，不能取最小）→ `fingerprintFromManifest(mf, {structure, scriptVersion, pvf:{entries, legacyXor, header}})` → `resolveVersionProfile`。`mode==='rejected'` 时 `resetCacheNamespace` 并抛错（消息含 `mode=rejected，profile=null，engineConstantsAllowed=false` 与最近告警），`main.ts` 的 `catch` 把错误写入加载遮罩，遮罩保持可见、不进入登录/玩法。检测出的 `profileId` 与请求命名空间不一致时也拒绝并抛出（禁止隐式跨版本复用缓存，提示 `profileId=<detected>` 重新 init）。返回 `version` 为本次解析结果（含 exact 的 structure 校验结果）。

`fingerprintFromManifest(manifest)`：从 `/api/update/manifest` 的 `files` 取 `Script.pvf` 与 `DNF.exe`（或 `DNF_test.exe`）的 sha256/size 构造指纹（`manifestVersion` 仅作诊断，不是版本身份）。

### 3.3 校验器

`validateVersionProfile(A12_BASELINE_PROFILE, ['ch12','ch5'])` 与 `validateVersionProfile(A5_DRAFT_PROFILE, …)` 均通过；变异测试拦截 walk.x=0、baseline engine=null、verified 缺值、unverified 带值等。`PROVISIONAL_FALLBACKS` 的 path 覆盖 `docs/design/examples/fallback-policy.json.provisionalFallbacks.entries` 全部登记项（测试断言）。

## 4. PVF 字段解析器（B-1 / B-2）

所有解析器：输入脚本文本/字节，输出结构化对象 + `diagnostics: PvfDiagnostic[]`；**不抛异常**；未知字段/非法数值安全降级（`undefined` 或既有默认 + 诊断/`unknownFields`）。每个 fixture 测试来自独立复原的 A12 实录（`tests/data-pvf/fixtures/`，由 `analysis/pvf/scripts/{chr,atk,mob,skl}.json` 重建；`fixtures/README.md` 记录来源 path/size）。

### 4.1 `.atk` → `ParsedAtk`（`atkParser.ts`），并在 `PvfAtkDef` 暴露

| 字段 | 解析 |
|---|---|
| `attackType: 'physic'\|'magic'` | **保持既有类型**（兼容字段）：`physic→physic`，`magic/magical→magic`，`ignore defense/physical/weapon→physic`（旧逻辑一致） |
| `attackKind?: 'physic'\|'magic'\|'ignore defense'\|'unknown'` | 精确语义：physic/magic/ignore defense 为已知；`physical`(3)/`magical`(1)/`weapon`(1) 归 **unknown** + `attackTypeRaw` 保留原值 + 诊断 `atk.attackTypeVariant`（不静默丢弃、不臆造） |
| `damageReaction: 'none'\|'damage'\|'down'\|'damage except human'` | **先匹配 damage except human**；`damageReactionCode`：none=0/damage=1/down=2/damage except human=3（t2 §2.2 +236）。实测 params 分布 damage 2057/down 1174/none 303/damage except human 21（共 3555）。未知取值归 damage + 诊断 |
| `element` | `[no element]/[fire element]/[water element]/[light element]/[dark element]` → none/fire/water/light/dark；变体/未知记诊断 |
| `hitStop?: number` | **仅字面解析** `[hit stop]`（兼容 `[hit delay]`/`[hitstop]`）；A12 全量 .atk 无这些标签 → **undefined** + 诊断 `atk.hitStopAbsent`；**不写死 60、不宣称 60 实证** |
| `knuckBack?: number` | `[knuck back]`（原文拼写）+280 float；缺失 undefined + 诊断（`atk.hitStopAbsent` 同类；knuckBack 缺失不逐个刷屏，值非法才 `atk.badNumber`） |
| `bounce?: number` | `[bounce]` +312 float；同上 |
| `forceHitStunTime?: number` | `[force hit stun time]` +432 float；A12 唯一实测 `cutandgrabbackhit.atk=1000ms`；缺失 undefined |
| `pushAside: number` | 标签缺失 → 100；存在但非法 → 0 + 诊断（与旧 pvfCatalog 一致） |
| `liftUp: number` | 缺失 0；非法 0 + 诊断 |
| `hitWav: string` | 缺失 `''` |
| `weaponDamageApply/attackEnemy/attackFriend/attackMyself?: boolean` | 数值 !=0 |
| `attackDirection/hitDirection?: string` | 反引号枚举值（hit down/hit horizon/hit lift up/front/back/…） |
| `damageBonus/damage/absoluteDamage/criticalHit/stuck?: number` | 数值（非法记诊断） |
| `hitInfo?: { kind?, blood?, values: number[] }` | 行内 kv 形如 `` `[blow]` `[no blood]` -1 -1 ``（t5 实测为行内 kv 非块） |
| `pvp?: ParsedAtkFields` | `[pvp]` 块单独解析为 overlay，**不覆盖主值**（旧实现遇 `[pvp]` 即停，主值语义保持一致） |
| `diagnostics` | 未知取值、坏数值、hitStop 缺失等 |

**供 t12 的调用约定**：`pvfCap.loadPvfAtk(path)` 返回 `PvfAtkDef`；`def.hitStop` 在 A12 为 `undefined`，请用 `def.hitStop ?? 60` 并注明「60 为 web 工具默认/extract_pack.py 默认，非 A12 实证，provisional 待 t4 校准」；`forceHitStunTime`、`knuckBack`、`bounce` 同样 `def.x ?? <显式默认>`。

### 4.2 `.chr` → `ParsedChr`（`chrParser.ts`）；`PvfCatalog.jobs.get(job).initialValues` 挂载

- `[initial value]` 17 子键：`hpMax/mpMax/physicalAttack/physicalDefense/magicalAttack/magicalDefense/inventoryLimit/mpRegenSpeed/moveSpeed/attackSpeed/castSpeed/hitRecovery/jumpPower/weight/jumpSpeed/darkResistance/lightResistance`；未知子键进 `extras` + `chr.initialUnknownKey` 诊断；非法数值 `chr.badNumber`。
- `job`（去掉反引号/方括号）、`width/depth`、`growTypeNames`（保留 `<n::key>` 或直写原文）、`growBlocks`（growtype N / awakening N 块、初始技能对、moduleDamageRate、awakeningNames）、`weaponHitInfo[]`（`[cut/blow] [blood/no blood] v1..v4`）、`weaponSkillInfo[]`（物理 MP/物理冷却/魔法 MP/魔法冷却 四倍率）、`attackInfo/jumpAttackInfo/dashAttackInfo/etcAttackInfo`（`.atk` 路径）、`motions`（waiting/move/dash/damage/down/… `.ani` 路径）。
- 实测 fixture：gunner.chr moveSpeed 820 / jumpPower 490 / hitRecovery 600 / hpMax 160；atfighter.chr moveSpeed 880、weaponHitInfo 6 行、weaponSkillInfo 6 行。
- `JobClassMeta.initialValues?: ChrInitialValues` 为可选新增；既有字段保留。

### 4.3 `.mob` → `ParsedMob`（`mobParser.ts`）；`PvfMonsterDef.parsed` 与可选 AI 字段

- 旧 `PvfMonsterDef` 字段保持既有默认/clamp 语义（`width/weight/hitRecovery/moveSpeed/attackDelayMs/sight` 等）不变；**原始值**与新增字段写入 `parsed` 及 `PvfMonsterDef` 顶层可选字段：`vision`、`warlike`、`thinkTermMs`、`destinationChangeTermMs`、`cooltimeMs[]`、`keepDistanceWithTarget`、`intelligence[]`、`attackSpeed`、`castSpeed`、`attackInfoPaths[]`、`attackMotionPaths[]`、`aiPattern`（难度 → 4 个 `.ai` 路径，5 难度块）、`hpMaxMultiplier`（`[ability category] [HP MAX] * N`）、`levelMin/levelMax`。
- `[attack info]`/`[attack motion]` 块内反引号路径；`[face image]` → `{img, frame}`；`[range combat]` 文本/`attack kind` → `isRanged`；未知字段去重汇总到 `unknownFields` 并记一条 info `mob.unknownFields`。
- 实测 fixture：goblin.mob（moveSpeed 300/300、attackDelay 1500、warlike 60、sight 300、hpMaxMultiplier 70、attackInfo 1 条、attackMotion 2 条）；botticelli.mob（moveSpeed 900、thinkTerm 200、destChangeTerm 1000、vision 1000、keepDistance 200、aiPattern 5 难度 × 4 路径、cooltime 非空；无 `[attack delay]` → 回退 1500 告警）。

### 4.4 `.skl` → `ParsedSkl`（`sklParser.ts`）；`PvfSkillCombatSpec` 扩展

- 顶层：`name/name2/type/skillClass/maxLevel/requiredLevel/growtypeMaxLevel[]`、`consumeMp[]`、`coolTimeMs[]`、`castingTimeMs[]`、`startCoolTimeMs[]`、`maintainMp[]`、`durabilityDecreaseRate[]`、`staticData[]`、`levelInfoCols/levelInfoRows`（首行整数=列数，数据驱动：1..64 且不得超过可用数值数；非法 → cols=0 rows=[] + `skl.badLevelInfo`，文案「首值不在 1..64 或为空（或列数大于可用数值数）」；RB-03 放宽，27-36 列与 `skill/mage/summonsandorex.skl` 真实 37 列（顶层与 `[pvp]` 均 3 行 × 37 列）现可解析）、`levelProperty[]`、`shakeIntensity/shakeMs`、`command`、`commandKeyExplain`、`skillCommandAdvantage {cooldownRaw, mpRaw}`（0.1% 单位原值）、`weaponEffectType`、`autoCooltimeApply`、`purchaseCost`。
- `modes: { dungeon?, pvp?, deathTower?, warroom? }`：各模式独立解析 `consumeMp/coolTimeMs/castingTimeMs/startCoolTimeMs/staticData/levelInfo*/levelProperty/durabilityDecreaseRate/shake`（t2 实测：moonlightslash `[dungeon]` consume mp 17 130、cool time 4000 4000；`[pvp]` cool time 5000 5000）。
- pvfCatalog 保持 `[dungeon]` 段优先（`staticData` / `levelInfoCols` / `levelInfoRows` 优先取 dungeon，缺失回退顶层），`PvfSkillCombatSpec.consumeMp/coolTimeMs/...` 同样 dungeon 优先；`PvfSkillCombatSpec.modes` / `diagnostics` 完整保留。既有 staticData/levelInfoCols/levelInfoRows/shakeIntensity/shakeMs 语义不变。
- 实测 fixture：moonlightslash、jumppowerup（consume mp 13 32、cool time 25000 105000、levelInfo 1 列 20+ 行、static data 200）、upperslash；**`summonsandorex.skl.txt`（真实 37 列：`levelInfoCols===37`、3 行、每行 37 列，顶层与 `[pvp]` 均成立；RB-03，直接从 `game-files/ch12/Script.pvf` 解密导出）**。

### 4.5 `.ani`（`pvfFormat.ts` + `aniParser.ts`）

- 按 t5 §8.1 修正：`0x0B graphicEffect === 6` → 负载 4 字节（原 6）；文本判定改为「首字节 `#`/`[` 且前 64 字节全可打印 ASCII（允许 \t\r\n）且无 NUL」；帧属性补 `0x01`(1B)/`0x18`(2B)/`0x1A`(4B)；全局标签补 `0x12`(15B)/`0x1C`(2B)。未知帧/全局标签记录诊断并安全停止扫描。
- `parseBinaryAni(path, data, diagnostics?)` 原签名兼容；内部 try/catch 捕获异常返回空 AniDef + 诊断（不因单个损坏文件打断加载）。`looksLikeTextAni` 导出供测试。
- `aniParser.ts` 提供 `summary.maxAttackReachPx = max(|x|, |x+w|)`（attack3.ani 帧2 `x=-32,w=179` → 147），供怪物攻击距离回退链。

## 5. 战斗/技能纯逻辑（`combat.ts`，B-3）

权威边界（t8 §2.2 / t2 §0）：副本内伤害/暴击/冷却/MP 全为客户端本地模拟（服务端不校验、只收 1:42 击杀与 1:49 评分）；本模块**只服务本地表现与击杀判定，不写服务端状态、不决定经验/掉落/翻牌/评分/金币/物品/疲劳**；`resolveCooldown` 是本地冷却（服务端不校验）；城镇/交易/拍卖/PVP 结算以服务端下发为准。

### 5.1 系数来源与 `PROVISIONAL_FALLBACKS`

- `resolveCoef(path, coef, warnings, fallbackUsed)`：`verified` 且数字 → 直用（status verified，无告警）；`provisional` 且数字 → 用 + 告警；`unverified/null/缺失` → `PROVISIONAL_FALLBACKS[path]` 并告警「非 PC 实证 + 来源」。`resolveCoefRange` 同理。
- `PROVISIONAL_FALLBACKS` 集中定义全部回退占位（含来源文件:行与说明），覆盖 t33 `fallback-policy.json.provisionalFallbacks` 登记的 17 个 path（测试断言）；补充 `ext:` 前缀项（证据未定位的 web 现状，如 `ext:combat.cooldown.defaultMs=2400`、`ext:monster.attack.windupMs=220`、`ext:monster.hitRecovery.downMs=620` 等）。**暴击率 0.28 / 暴击倍率 1.5 / 背击 1.08 / 伤害浮动 0.92..1.08 / 技能倍率 1.65+0.13×lv / 冷却钳制 700..25000 全部是 provisional（web 现状），不是 A12 实证**。注意 `profile.combat.variance.horizontal/vertical`（0.9~1.1 / 0.8~1.2）是 t1 实证的**击退/浮空浮动**，不用于伤害浮动（伤害浮动未定位 → 回退 `combat.variance.damageRoll`）。
- `monster.moveSpeed.toPxPerSec` 回退取 `1.0`（按 t3 §5.2 PVF 注释单位 px/s 直接消费；t11 §4.2 要求替换 `/260` clamp）。t33 registry 里的 webValue 仍记录旧 `/260` 行为，二者差异在本文说明，等 t4 校准后改 profile/回退表即可。

### 5.2 `computeDamage(args): AccountingHit`

```ts
const hit = computeDamage({
  profile,                         // VersionProfile（combat 段可 null → 全走回退表并告警）
  attackPower,                     // 攻击力基数（来自 .chr/角色属性；调用方给出）
  skillMultiplier?, skillFlatBonus?, // 由 .skl [level info] 经 resolveSkillMultiplierFromLevelInfo 得到；缺省 1/0
  atk?: { damageBonus?, absoluteDamage?, damagePercent? }, // .atk 字段（PvfAtkDef 同名可选）
  critRate?, critDamageMultiplier?, backAttack?, backAttackCritRate?, backAttackMultiplier?,
  rng?: () => number,              // 缺省 Math.random；建议注入确定性 RNG
  skillLevel?,                     // 仅当未给 skillMultiplier 时：web 现状 1.65+0.13×level（provisional 回退）
})
// → { damage, crit, backAttack, variance, critRateUsed, critMultiplierUsed, backAttackMultiplierUsed,
//     provisional, warnings[], fallbackUsed[], randomDraws[] }
```

公式（**provisional 组合**；t2 §5.3 明确最终伤害/暴击/背击公式未定位）：

```
percentScale = profile.combat.scales.percent（A12 verified=100）；damagePercent 为 0 时用其他回退值
bonusScale   = profile.combat.multiplier.damageBonusPercent（A12 unverified → 回退 100）
base = attackPower × (damagePercent / percentScale) × skillMultiplier + skillFlatBonus + absoluteDamage
base = base × (1 + damageBonus / bonusScale)
dmg  = round(base × variance × (crit ? critMultiplier : 1) × (backAttack ? backAttackMultiplier : 1))
damage = max(1, dmg)
```

- 随机数消耗顺序：draw#1 = 伤害浮动（`min + r*(max-min)`），draw#2 = 暴击判定（`r < critRate`）；全部记录在 `randomDraws`。
- 背击：`backAttack` 为 true 时若调用方给了 `backAttackCritRate` 则用它作暴击率，否则 `resolveCoef('combat.crit.backAttackRate', combat.crit.backAttackRate)`（A12 unverified → 回退 0；RB-04）；不再沿用 `critRate`。乘 `backAttackMultiplier`。
- RB-04：**每个 profile 系数都有明确消费者**（改值→行为改变的参数化测试见 §9）。`combat.variance.horizontal/vertical`（A12 verified 0.9~1.1 / 0.8~1.2）→ `rollHitVariance(profile, rng)` 返回 `{horizontal, vertical, warnings, fallbackUsed, provisional, randomDraws}`（每项消费 1 个随机数）；`combat.scales.attributeRead=10` → `applyAttributeReadScale(raw, profile, w, f)`；`combat.scales.statusRate=0.01` → `statusPermilleToRate(rawPermille, profile, w, f)`；`combat.scales.skillFlat=0.9` → `applySkillFlatScale(raw, profile, w, f)`（三个消费语义均为 t2 §5.2 证据标注，消费位置由 t20 接线）。`monster.attackSpeed.permilleBase=1000` → `resolveMonsterProgression` 的 `attackSpeedScale = mob.attackSpeed / permilleBase`（缺 `[attack speed]` 为 undefined；RB-04）。`combat.crit.backAttackRate`、`combat.multiplier.damageBonusPercent` 已如上行所述被 `computeDamage` 消费。**未消费**：`monster.rhythm.cooltimeFallbackMs`（profile 里 unverified/null，`.mob [cooltime]` 缺失时不消费该 profile 键——这是 §10 未消费矩阵中仅剩的键；玩法不依赖它）。
- RB-06：回退表 3 个曾未登记的键已补登记并带 `source`/`note`：`ext:combat.skillMultiplier`、`atk.hitInfo.unconfirmed`、`ext:monster.moveSpeed.missingDefault`；AI 内联阈值集中为 `ext:monster.attack.windupMs/totalMs/delayJitterMin/delayJitterRange/chaseFactor/chaseDyLimitPx/moveStopDxPx/moveStopDyPx/verticalTolerancePx`、`ext:monster.moveSpeed.yScale`、`ext:monster.hitRecovery.downMs/hitstunFallbackMs/defaultHitRecovery/minMs/maxMs`、`ext:monster.damage.hpMaxMultiplierBase/difficultyMax` 等；删除未消费的死条目（`ext:monster.moveSpeed.bossMul`、`monster.rhythm.cooltimeFallbackMs`、`ext:monster.attack.hitVerticalTolerancePx`、`ext:monster.attack.hitZLimit`）。未登记 path 仍由 `resolveCoef` 以「未登记回退 → 0（provisional）」告警（消息含 path）。
- `provisional = fallbackUsed.length > 0`。A12 profile 下 `combat.variance.damageRoll` 永远回退（伤害浮动未定位）且 `combat.multiplier.damageBonusPercent` 为 unverified → 回退 100，所以总是 provisional 并告警——这是刻意的：不把无根据数值当实证。

### 5.3 技能等级数值

- `resolveSkillMultiplierFromLevelInfo(row)`：`row[0]/100`（攻击力%）为倍率、`row[3]`（攻击力+）为固定加值（t2 §3.2，数据高/组合低）；无行 → 1/0 + 告警。
- `resolveSkillSeriesValue(values, level, maxLevel)`：1 值常数；2 值 = 1 级 ↔ 满级线性插值（t2 §3.1：`[consume MP]`/`[cool time]` 两值为 1 级/满级）；≥3 值按等级索引（1 级取 [0]，越界夹取）。
- `resolveCooldown({profile, baseCooldownMs?|coolTimeValues?, level?, maxLevel?, weaponCooldownMul?, commandAdvantageRaw?, defaultMs?})`：
  `cd = base × weaponCooldownMul × (1 - commandAdvantageRaw×0.001)`，再按 `profile.combat.cooldown.clampMinMs/clampMaxMs`（verified/provisional）或回退 700/25000 钳制并 round。缺 `[cool time]` → 回退 2400（`ext:combat.cooldown.defaultMs`）告警；调用方可传 `defaultMs` 覆盖（如无冷却技能传 0）。返回 `{cooldownMs, baseMs, provisional, warnings, fallbackUsed}`。
- `resolveMpCost({profile, baseMpCost?|consumeMpValues?, level?, maxLevel?, weaponMpMul?, commandAdvantageRaw?})`：`mp = base × weaponMpMul × (1 - commandAdvantageRaw×0.001)` 向上取整；缺 → `16 + level×3` 回退告警。返回 `{mpCost, baseMp, provisional, warnings, fallbackUsed}`。
- `.chr [weapon skill info]` 4 倍率（物理 MP/冷却、魔法 MP/冷却）由 `parseChrScript().weaponSkillInfo` 提供，调用方按武器索引取 `weaponMpMul/weaponCooldownMul` 传给上述函数。

## 6. 怪物 AI / 属性（`monsterAi.ts`，B-4）

全部以 `ParsedMob`（`MonsterCaps` 结构兼容）为输入，配合 `VersionProfile.monster`（可 null）与显式回退表；`warnings/fallbackUsed/provisional` 可观测。

- **`resolveMonsterProgression(profile, mob)`**：
  - `moveSpeedPxPerSec = mob.moveSpeed × toPxPerSec`（toPxPerSec 回退 1.0，告警）；`moveSpeedPxPerMs = pxPerSec/1000`；`moveSpeedSource: 'mob' | 'fallback'`。**不再 clamp(moveSpeed/260, 0.85, 2.1)**。缺 `.mob [move speed]` → 经 `resolveCoef('ext:monster.moveSpeed.missingDefault')` 回退 300（登记 + 告警「回退 300 px/s」）。
  - `attackDelayMs` 取 `.mob [attack delay]`（source `mob`）；缺失 → profile `rhythm.attackDelayFallbackMs` 或回退 1500（source `fallback`）。`thinkTermMs`（缺失回退 500）、`destinationChangeTermMs`（缺失回退 500）同理；`cooltimeMs` 原样数组；另有 `sightPx/visionPx/warlike/keepDistancePx`。
  - **`attackSpeedScale = mob.attackSpeed / monster.attackSpeed.permilleBase`**（RB-04；A12 `permilleBase` verified 1000、goblin `[attack speed]` 400 → 0.4）。**t48 更新（见 §11）**：缺/非法 `[attack speed]` → 回退 `ext:monster.attackSpeed.missingPermille`=1000 → scale=1（登记 provisional 告警），不再返回 undefined；`attackSpeedSource: 'mob'|'fallback'`。`MonsterCaps.attackSpeed?: number`、`depth?: number`、`floatingHeight?: number` 为可选字段。
- **`resolveMonsterReach(profile, mob, {aniAttackReachPx?, atkHitInfoValues?, isRanged?})`** 回退链：
  1. `.ani attackBoxes` 的水平远端（`attackReachFromAni` / 调用方传 `summary.maxAttackReachPx`）→ source `'ani.attackBoxes'`；
  2. `.atk [hit info]` 数值中的首个正数 → source `'atk.hitInfo.unconfirmed'` + 告警（t3 §10 U5 两数值含义未确认）；
  3. `profile.monster.reachPx.melee/ranged`（verified/provisional 值）→ source `'profile.monster.reachPx'`；
  4. 回退 72（近战）/180（远程）→ source `'fallback'` + 告警。`reachPx` 与 `reachSource` 在 `decideMonsterAction` 输出中。
- **`decideMonsterAction({profile, mob, state, target, dtMs, reach?, rng?, suspended?, targetHittable?})`** 单步纯函数（不修改入参），覆盖状态（RB-05：**所有未实证阈值/系数都经 `resolveCoef(key, undefined, warnings, fallbackUsed)` 在消费点登记**，含原 `num()` 直读的 220/520/jitter/28/0.65/620/320 等；`provisional` 统一为 `fallbackUsed.length > 0`，即本次决策实际消费任何未实证值——progression/reach 的未实证值也计入）：
  - `dead` → action `dead`，不移动不攻击；
  - `suspended`（冻结/眩晕/抓取由调用方判断）→ action `frozen`；
  - `damage/damage2/down`：`elapsed = stateMs+dtMs`；消费 `ext:monster.hitRecovery.downMs`（620）与 `ext:monster.hitRecovery.hitstunFallbackMs`（320）；`elapsed >= (down ? downMs : hitstunMs||hitstunFallbackMs) && z===0` → `nextState='stay'`，否则保持；action `hit`；
  - `attack`：消费 `ext:monster.attack.windupMs`（220）与 `ext:monster.attack.totalMs`（520），**每个 attack tick 均登记**；`elapsed >= windupMs` 且此前未命中 → `attack.hitPoint=true`；`elapsed >= totalMs` → `nextState='stay'`，并消费 `ext:monster.attack.delayJitterMin`（0.75）/`delayJitterRange`（0.35）→ `nextAiCooldownMs = attackDelayMs × (jitterMin + rng()×jitterRange)`（draw 记录在 `randomDraws`）；
  - `stay/move`：`facingLeft = target.x < x`；冷却递减；消费 `ext:monster.attack.verticalTolerancePx`（28）；`|dx| <= reach && |dy| <= tol && aiCooldown<=0` → 消费 `windupMs/totalMs` → `nextState='attack'`；否则消费 `ext:monster.attack.chaseFactor`（0.85）与 `ext:monster.attack.chaseDyLimitPx`（20）：`|dx| > reach×chaseFactor || |dy| > chaseDyLimitPx` → action `move`，`dx = sign(dx) × speedPxPerSec × dtMs/1000`（消费 `ext:monster.attack.moveStopDxPx`=12 才移），`dy = sign(dy) × step × yScale`（消费 `ext:monster.moveSpeed.yScale`=0.65 与 `ext:monster.attack.moveStopDyPx`=6 才移）；否则 `stay`。
  - 返回 `{action, state, nextState, facingLeft, dx, dy, nextStateMs, nextHitstunMs, nextAiCooldownMs, attack, speedPxPerSec, reachPx, reachSource, attackDelayMs, thinkTermMs, destinationChangeTermMs, warnings, fallbackUsed, provisional, randomDraws}`。

- **`resolveMonsterHitstunMs(profile, hitRecovery, warnings?, fallbackUsed?)`**（**t80/SA2-05：已接入引擎**——`resolveT80MonsterHitstun` 的 `web-formula` opt-in 分支调用它；默认 `pc-evidence` 不调用它、damage/down 硬直仍 199ms 并显式告警；详见 `docs/verify/line-a/t80-engine-audit.md` §3）：`clamp(round(offset - hitRecovery×scale), 220, 560)`；offset/scale 经 `monster.hitRecovery.formulaOffsetMs/formulaScale`（A12 unverified → 回退 520/0.22），min/max/`defaultHitRecovery` 经 `ext:monster.hitRecovery.minMs/maxMs/defaultHitRecovery` 并登记（web 现状；t3 U6 未证实怪物沿用玩家公式）。
- **`computeMonsterMaxHp(profile, level, difficulty, role, playerLevel?, mob?)`**：`round((95 + lv²×7.5 + lv×38) × (1+diff×0.35) × roleMul)`，`roleMul = boss 3.8（role===3）/ champion|superChampion 1.85（role 1/2）/ normal 1`；`diff` 上限 `ext:monster.damage.difficultyMax`（4，登记）；`playerLevel` 提供时消费 `ext:monster.damage.levelScaleThreshold`（15）与 `levelScale`（1.35）；`max(hpMin=60, …)`。**`mob.hpMaxMultiplier` 被消费（RB-04）：`mobHpScale = hpMaxMultiplier / ext:monster.damage.hpMaxMultiplierBase(100)`（A12 goblin 70 → 0.7×；foreman 800 → 8×；缺失/≤0 → 1×），`maxHp = max(60, round(baseHp × scale × mobHpScale))`；该乘数语义为 provisional 占位，非 PC 实证**。**role 3=Boss、role 4 不再当 Boss（t3 §6.4 修正）**。返回 `{maxHp, role, warnings, fallbackUsed, provisional}`。
- **`computeMonsterAttackDamage(profile, level, difficulty, warnings?, fallbackUsed?)`**：`max(6, round((12 + lv×4.5) × (1 + diff×0.25)))` 回退（web 现状）。
- 以上公式全部 provisional（`provisional=true` 并带告警），不得宣称 A12 实证；`.ai` think 解释器未实现（只解析 `[ai pattern]` 路径，执行留给后续/校准）。

## 7. OPFS/缓存版本隔离（`cacheKeys.ts` + `pvfWorker.ts`）

- **根/IDB 命名**：`opfsRootForProfile('ch12') = 'dnf-a12-pvf-opfs-v1'`、`idbNameForProfile('ch12') = 'dnf-a12-pvf-idb-v1'`（沿用旧根，兼容既有 A12 缓存零重拉）；非 ch12 → `dnf-pvf-opfs-v2-<safeProfileToken>` / `dnf-pvf-idb-v2-<safeProfileToken>`（`safeProfileToken` 仅留 `[a-z0-9_-]`，≤40，空 → `unknown`）。
- **manifest 缓存**：网络成功时按 resolve 出的 `profileId` 选命名空间，写 `meta/manifest_latest.json`（兼容保留）+ `meta/manifest_<version>.json` 槽 + `meta/manifest_slot_<profileId>.json` 指针槽（`{profileId, manifestVersion, pvfSha256, pvfSize}`）。离线回退顺序：指针槽 → `manifest_<version>.json`（指针与 profile.detect.manifestVersion）→ `manifest_latest.json`；每个候选都必须经 `manifestMatchesProfile` 校验（`Script.pvf` 的 sha256/size == profile.detect.pvf；`DNF.exe/DNF_test.exe` 存在且 sha256/size == profile.detect.exe；新格式 `profileId` 一致）。**校验失败的缓存一律不使用；无可用缓存则抛出原网络错误。ch5 命名空间下永远是自己的缓存，绝不跨版本回退到旧 A12 manifest。**
- **worker 行为（t37 RB-01/07 更新）**：`init` 消息支持可选 `msg.profileId`（缺省 `ch12`）；`initEngine` 先尝试网络拉 manifest，失败则 `readValidatedCachedManifest(requestedProfileId)`（按 profile 校验的缓存，绝不跨版本回退旧 A12 manifest；无可用缓存抛原网络错误），`manifestFromCache` 记录实际缓存槽名、网络成功为 null；随后 `applyManifestIndex` → 读 PVF 头/目录 → `loadAudioXml`（返回可读性）→ `collectPvfStructure` → `fingerprintFromManifest(mf, {structure, scriptVersion, pvf})` → `resolveVersionProfile`。**`mode==='rejected'` 或 `profile===null` 时：`resetCacheNamespace(currentProfileId)` 清空半初始化状态并抛错**（消息含 `mode=rejected，profile=null，engineConstantsAllowed=false` 与告警），由 `main.ts` 的 catch 显示到加载遮罩 → 不进入登录/玩法；检测出的 `profileId` 与请求命名空间不同也拒绝并抛错（要求调用方以 `profileId=<detected>` 重新 init，禁止隐式跨版本复用缓存）。成功时返回 `{ manifestVersion, fileCount, pvfEntries, audioTags, stats, profileId, manifestFromCache, version: VersionResolution }`。RB-07：删除未使用的 `currentManifest`/`unvalidatedManifestWarn` 变量与赋值；`loadAudioXml` 末尾 `return xmlOk`（文本非空且含 MUSIC/EFFECT/AMBIENT/RANDOM 标签）。同一 Worker 内请求的 profile 与当前不同 → `resetCacheNamespace` 后重载。
- **ResourceManager（不在 t13/t37 写范围，需 t20 接线）**：`ResourceManager.init()` 目前 `call('init', {})` 不传 `profileId`（默认 ch12）；切 ch5 时 t20 应传 `profileId: 'ch5'` 并消费 `res.result.version`（`pvf-only` 时禁止进入依赖引擎常量的玩法/遮罩提示；`rejected` 时 worker 已抛错，主线程 catch 显示遮罩）。
- 其余缓存键（`pvf_head_${pvfSha16}.bin`、`pvf_files/${pvfSha16}_${num}.bin`、`npk_hdr`、`img_raw`、`sfx_raw`、`bgm`、`audio_${sha16}`）本就内容寻址；根/named namespace 隔离后不串版本。

## 8. 接线说明（t20 integrator / t24 / t31）

### 8.1 t20：`dungeonEngine.ts` 替换点（本线未改这些行）

1. **伤害（3223-3225）**：`const hit = computeDamage({ profile: profileFor(this), attackPower: baseDamage, skillMultiplier: 1, atk: { damageBonus: 0, absoluteDamage: 0, damagePercent: 100 }, critRate: undefined, backAttack: isBackHit, rng: this.rng }); dmg = hit.damage; crit = hit.crit;`（`baseDamage` 仍由调用方算，或改用 `.skl [level info]` 的 `resolveSkillMultiplierFromLevelInfo` 得倍率/固定加值并把 `skillFlatBonus` 传入；`profile` 来自 §8.2 的 `resolveVersionProfile`）。`hit.provisional` 时把 `hit.warnings` 记入 `catalog.dataDiagnostics`/控制台（一次性，避免每击刷屏）。
2. **技能 MP/CD（1503-1504）**：从 `PvfSkillCombatSpec`（`loadSkillCombatSpec`）取 `consumeMp`/`coolTimeMs` 与 `maxLevel`，调用 `resolveMpCost({ profile, consumeMpValues: spec.consumeMp, level, maxLevel: spec.maxLevel, weaponMpMul?, commandAdvantageRaw: spec.skillCommandAdvantage?.mpRaw })` 与 `resolveCooldown({ profile, coolTimeValues: spec.coolTimeMs, level, maxLevel: spec.maxLevel, weaponCooldownMul?, commandAdvantageRaw: spec.skillCommandAdvantage?.cooldownRaw })`；`.pvp` 用 `spec.modes.pvp`（若 PvP 启用）。不再硬编码 `Math.max(700, Math.min(25000, … || 2400))`。
3. **技能伤害倍率（1520）**：`const row = spec ? spec.levelInfoRows[clamp(level-1,0,len-1)] : null; const mul = resolveSkillMultiplierFromLevelInfo(row, warnings, fallbackUsed); baseSkillDmg = round(rawAtk * mul.multiplier + mul.flatBonus) * buffMul`（保留现有 buffMul 表现层；公式为 provisional）。
4. **怪物伤害（3357）**：`const d = computeMonsterAttackDamage(profile, m.level, this.activeDifficulty); rawMobDmg = d.damage`。
5. **怪物 AI（3370-3374 / 3382-3396 / 3342 / 3305-3307）**：用 `decideMonsterAction` 替换 `stepMonsters` 的 stay/move/attack/damage 分支；把返回的 `dx/dy` 加到位移（先按房间 walkRect 夹取），`attack.hitPoint` 为 true 的那一 tick 做命中判定（`|dx|<=decision.reachPx`，或后续按 `.ani` 3D AABB，线 A 的判定区段可消费 `reachPx`/`reachSource` 诊断）；状态受击硬直用 `resolveMonsterHitstunMs(profile, m.def?.hitRecovery)`；`down` 最短用决定输出的 `nextStateMs >= 620` 规则；`role === 3` 判 Boss（不再 `role >= 4`）。攻击动画的 `summary.maxAttackReachPx`（`aniParser.summarizeAni`）经 `reach.aniAttackReachPx` 传入 `decideMonsterAction`；`.atk [hit info] values` 经 `reach.atkHitInfoValues` 传入。
6. **怪物 HP（751-756）**：`computeMonsterMaxHp(profile, m.level, difficulty, role, playerLevel)`；`role 3=Boss`。
7. **命中判定 3D AABB / 受击物理（线 A 范围）**：本模块只给 `reachPx`（回退链）与 `forceHitStunTime`/`knuckBack`/`bounce`（`.atk` 解析值，供给线 A 的受击/击退公式），不实现线 A 的 AABB 与击退衰减。

### 8.2 版本 profile 的获取与注入

- `pvfWorker.init` 返回的 `result.version: VersionResolution` 可直接作为启动期解析结果；`result.profileId` 为缓存命名空间。若 `version.mode === 'rejected'` 或 `'pvf-only'`：t20 按 t11 §5.3 不进入依赖引擎常量的玩法（遮罩提示/诊断），**不要**继续用 A12 `PhysicsProfile` 常量。`version.engineConstantsAllowed === true` 时才把 `profile.engine` 交给线 A 的 `PhysicsProfile`（t24 把 `__proto__`?不，是 t20/t12 的数据文件）。
- 非 worker 代码可自行调用 `resolveVersionProfile(fingerprintFromManifest(manifest))`（纯函数、无 DOM）；内置档案为 `BUILTIN_PROFILES`（ch12/ch5）。A5/ch5 资源就绪后，由 t24 提供同 schema 的 ch5 profile 并把它传给 `resolveVersionProfile(fp, { profiles })` 或更新内置档案；`engine=null` 或 `fallbackPolicy='pvf-only'` 时解析必然返回 `pvf-only`（不得套 A12 常量）。
- `profileId` 一律用 `ch12`/`ch5`（`VersionProfile.profileId`），不是 `a12`。

### 8.3 t24 / t31（ch5 兼容验证）

- `pvfWorker` 的 `profileId` 参数传 `'ch5'` → 使用 `dnf-pvf-opfs-v2-ch5` 命名空间与 `dnf-pvf-idb-v2-ch5`，不读取旧 A12 根的 manifest；网络失败时仅使用经 `manifestMatchesProfile` 校验的 ch5 缓存（A12 缓存对 ch5 校验失败）。`version` 字段给 t31 采证（matched/mode/warnings/profileId/engineConstantsAllowed）。
- ch5 profile 由 t24 按同一 schema 写 `engine=null` 时为 pvf-only；t31 应验证 `/webplay/` 在真实 A5 资源下不套 A12 引擎常量且模式/告警可观测。

## 9. 验收与测试证据（t13 本地运行，2027-01-01）

| 项 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `cd web-client; npx tsc --noEmit` | **PASS，exit 0**（最终工作区，协议线修复 `a12Client.ts`/`protocol/dispatch.ts` 之后复跑，无输出）。过程中我的文件曾报 3 个错误（`types.ts` 缺 `sourceTag`、`pvfWorker.ts` 从错误模块导入 `findBuiltinProfile`），已修复；曾出现的 24 个 `a12Client.ts`/`protocol/**` 错误为协议线在途改动，已由 protocol-engineer 修复，不在 t13 写范围。 |
| 构建 | `cd web-client; npm run build -- --outDir <临时目录>`（等价 `npm run build`，避免改写 tracked `dist` 行尾） | **PASS，exit 0**：vite 6.4.6，`✓ 28 modules transformed`，`✓ built in 1.17s`；产物 6 个：`index.html` 5.06 kB、`assets/index-DBSqgGI7.js` 458.86 kB、`assets/index-CoKsg9pB.css` 5.04 kB、`assets/pvfWorker-CEZj4cPo.js` 58.08 kB、`wasm/core.wasm` 5,010,497 B、`wasm/wasm_exec.js` 17,567 B。`git status -- dist` 为空（tracked dist 未被改写；dist 重建归 t20）。曾因协议线 `a12Client.ts` 重复导出导致 build 失败（非 t13 引入），已解除。 |
| wasm golden | `cd web-client; npm run test:wasm` | **PASS，exit 0**：4 文件 900 帧 0 diff，`ALL WASM GOLDEN PASSED: 4 files, 900 frames, 100% bit-exact vs native`。本线只改 TS 资源解析/缓存，不动 Go 内核/golden。 |
| 新增 node:test | `cd web-client; node --test tests/data-pvf/*.test.ts` | **89 tests / 89 pass / 0 fail**（t48 完成时；t37 为 76；t55 后 94；**t61 后 107 tests / 107 pass / 0 fail**，新增 `t61P0Data.test.ts` 13 项并更新 4 处旧断言，详见 §13）：`versionProfile.test.ts` 21、`scriptParsers.test.ts` 26、`combatMonster.test.ts` 21（t48 更新攻击时序断言：goblin[attack speed]=400 → windup 550/total 1300/冷却基数 3750）、`cacheKeys.test.ts` 4、`workerGating.test.ts` 5、`t48CombatData.test.ts` 12（attackSpeedScale 消费、reach 提取、hurtbox、.map 标记与 Java 同口径索引）。 |
| 测试自身类型检查（RB-09） | `cd web-client; npx tsc -p tests/data-pvf/tsconfig.json --noEmit` | **PASS，exit 0**：`tests/data-pvf/tsconfig.json` 独立配置（继承根配置，含 `node-shims.d.ts` 最小 Node 内建声明 + `*.test.ts`），不改根 `tsconfig.json` 的 `include`（避免把测试用的 Node 全局类型混入 src 编译）；`scripts/baseline.mjs` 收集该测试（见 §10）。 |
| 真实 37 列夹具 | `tests/data-pvf/fixtures/summonsandorex.skl.txt` | 从 `game-files/ch12/Script.pvf` 解密导出（7126 B）：`parseSklScript` 顶层与 `[pvp]` 均 `levelInfoCols===37`、3 行、每行 37 列；RB-03 回归。 |
| 真实 PVF 回放（RB-03） | `node scripts/line-b/replay-a12-scripts.mjs --texts <t15 导出文本> --json <out>` | 全量 6,065 脚本：`skl.levelInfoCols/levelInfoRows` 差异归零，`genuineDiffs` 为空（t37 复跑，见任务记录 evidence）。 |
| t15 校验脚本（`verify-config-fallbacks.mjs`） | `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs scripts/line-b/verify-config-fallbacks.mjs --json ../docs/verify/line-b/evidence/verify-config-fallbacks-rb01.json` | **39/39 pass，0 fail**（t45 verifier-b 已按 RB-01 新语义给旧 A5 用例补 `structure={headerOk:true,listsOk:true,ruleFilesOk:true}`，原断言不变；新增 4 条缺 structure / headerOk:false / samplesOk:false → rejected 回归）。t37 复跑于 t45 完成后（exit 0；脚本未设 process.exitCode，以 `SUMMARY 39/39 pass, 0 fail` 为准）。`fallback.unregistered-used-keys=[]`。 |
| 真实数据夹具 | `tests/data-pvf/fixtures/*.txt` | 9 个 A12 真实脚本文本（从 `analysis/pvf/scripts/{chr,atk,mob,skl}.json` 重建）+ README 来源；测试断言真实数值：attack1 damageBonus -15、cutandgrabbackhit forceHitStunTime 1000、gunner initial values、goblin/botticelli mob、moonlightslash/jumppowerup `.skl` |

### 测试覆盖点

- **版本**：内置 profile 与 docs/design/examples 逐字段一致；校验器正向/变异；`resolution-cases.json` 8/8；exact A12、drifted（结构通过）、结构失败→rejected、未知→rejected、A5 exe→compatible+pvf-only、空指纹→rejected；`fingerprintFromManifest`。
- **解析**：`.atk` 真实夹具 + damageReaction 四值 + attackType 变体 unknown + hitStop 缺失 undefined+诊断 + knuckBack/bounce/forceHitStunTime + `[pvp]` overlay + 坏数值降级；`.chr` 真实 initial values/武器表/未知子键；`.mob` 真实字段、ai pattern 5 难度块、类别去括号、未知字段汇总；`.skl` 真实 dungeon/pvp 段与坏 level info；`.ani` 文本判定、graphicEffect=6(4B)、0x18/0x1A/0x01、0x12/0x1C、未知 tag 诊断、异常安全降级、attackBox reach。
- **战斗**：回退表覆盖 t33 登记 path；computeDamage 多边形（暴击/背击/倍率/浮动/atk 字段/skillLevel 回退/确定性/randomDraws）；`resolveCooldown`/`resolveMpCost`/系列插值/levelInfo 倍率。
- **怪物**：progression（300/900 px/s、不再 /260）；reach 回退链；decideMonsterAction 追逐/攻击（220ms 命中点、520ms 回击冷却）/受击/倒地/死亡/冻结；硬直/血量（role 3=Boss、role 4=normal）/伤害；A5 pvf-only 下只走回退表。
- **缓存**：根/IDB 命名、manifest 槽/指针、`manifestMatchesProfile` 跨版本拒绝、指纹读取。

## 10. 边界、未决与风险

- **命中 3D AABB / 受击物理**：属线 A（t12）范围，本线不实现；本线只提供 `.atk` 字段（forceHitStunTime/knuckBack/bounce/hitStop）与怪物 `reachPx` 回退链。
- **伤害/暴击/背击公式**：t2 §5.3 明确未定位；`computeDamage` 的组合公式与全部未实证系数均为 provisional，`PROVISIONAL_FALLBACKS` 逐项告警；t4 校准后只改 profile/回退表，不改逻辑。
- **`.ai` 解释器**：只解析 `[ai pattern]` 5 难度 × 4 路径（`ParsedMob.aiPattern`），未执行 `.ai` think 树（条件词/内建函数语义 t3 U1/U2 未确认）；`decideMonsterAction` 是 web 现状行为（进入 reach 且冷却好就攻击、否则追逐）的数据化版本（节奏/速度/距离参数已数据驱动）。
- **`hitStop`**：A12 全量 .atk 无标签 → `undefined` + 诊断；`core.json` 的 60 是 `extract_pack.py:84` 默认，不是实证；t12 用 `def.hitStop ?? 60`（provisional，待 t4）。
- **`attackType`**：保留 `'physic'|'magic'` 兼容字段；精确语义（含 ignore defense/unknown）在 `attackKind`/`attackTypeRaw`；`physical/magical/weapon` 归 unknown 并诊断。
- **`pvf-only`/`rejected` 消费**（t37 更新）：`resolveVersionProfile` 给结论/告警；**`pvfWorker.initEngine` 在 `mode==='rejected'`（含 structure 缺失/失败造成的 rejected）时已 `resetCacheNamespace` 并抛错，主线程 `main.ts` 的 catch 把错误写入加载遮罩（遮罩保持可见、不进入登录/玩法）**；`pvf-only`（A5 草稿，`engine=null`）仍返回 `version`（`engineConstantsAllowed=false`），由 **t20/t24 按 `version.mode` 不进入依赖引擎常量的玩法/遮罩并记录日志**（t11 §5.3）。`Script.pvf` 缺失等前置错误仍按 fatal 抛出。
- **RB-01 证据口径相对 t6 §6.2 的更严处**：t6 drifted 写「code 或 exe 命中 + 结构通过 + driftPolicy 允许」；t37 按 RB-01 requiredFix 的回归要求（`{exe 命中 A12、pvf sha/大小都不同、structure 全 true}` → rejected），drifted 的 `exeOk` 还需至少 1 项**非 exe** 软指纹佐证（`scriptVersion / pvf.entries / pvf.size / header.* / legacyXor / entryCounts`），仅 `codeMatch` 可单独成立；`pvf.size` 永不单独成立。t6 §6.2 允许的 `code 命中` 路径保持可用。worker 对真实 A12 PVF 会提供 entries/header/legacyXor/scriptVersion，故「同 exe、PVF 改动但结构通过」的真实漂移仍可判 drifted 并告警。
- **未消费的 profile 键（t37 盘点）**：`monster.rhythm.cooltimeFallbackMs`（A12 unverified/null；`.mob [cooltime]` 缺失时 `resolveMonsterProgression` 返回空数组、不消费该 profile 键，属未消费；玩法不依赖它，capability 显式声明）。其余 `profile.combat.*` / `profile.monster.*` 的每个键都有消费者：`computeDamage`（crit.rate/damageMultiplier/backAttackRate/backAttackMultiplier/multiplier.damageBonusPercent/skillLevelBase/skillLevelStep/scales.percent）、`resolveCooldown`（cooldown.clampMinMs/clampMaxMs）、`resolveMonsterProgression`（moveSpeed.toPxPerSec/rhythm.*FallbackMs/attackSpeed.permilleBase）、`computeMonsterMaxHp`（damage.hpBase/hpPerLevel/hpPerLevelSquared/difficultyMul/bossMul/championMul + mob.hpMaxMultiplier）、`resolveMonsterHitstunMs`（hitRecovery.formulaOffsetMs/formulaScale）、`resolveMonsterReach`（reachPx.melee/ranged）、`rollHitVariance`（variance.horizontal/vertical）、`applyAttributeReadScale`/`statusPermilleToRate`/`applySkillFlatScale`（scales.attributeRead/statusRate/skillFlat）。后三个消费函数的调用点在 t20（dungeonEngine），本线只提供纯函数与行为测试。
- **profile 载荷**：内置 TS 常量（`profiles.ts`）；t24 的 ch5 档案需同步更新（或传 `options.profiles`）。
- **`ResourceManager.init` 未改**（不在写范围）：当前不传 `profileId`（默认 ch12），`result.version` 也未消费；t20 需接线（t37 起 `rejected` 会在 worker 抛错，主线程 catch 已显示遮罩；`pvf-only` 仍由上层判断）。
- **校验器运行时**：不检查 `fieldTable` 文件存在性（无 fs），由设计期 `validate-profile.mjs` 负责；`status=baseline` 不允许 provisional（与 t33 一致）。
- **测试收集（RB-09 已接线）**：`scripts/baseline.mjs` 的 node:test 步骤现同时收集 `tests/baseline/*.test.mjs` 与 `tests/data-pvf/*.test.ts`；`tests/data-pvf/tsconfig.json` 独立对测试自身做类型检查（`npx tsc -p tests/data-pvf/tsconfig.json --noEmit`，`node-shims.d.ts` 最小声明 `node:test/node:assert/node:fs/node:path/node:url/node:module`，不依赖 `@types/node`）。根 `tsconfig.json` 的 `include` 仍为 `["src"]`（避免把 Node 全局类型带入 src/browser 编译）。
- **t15 校验脚本**：`web-client/scripts/line-b/verify-config-fallbacks.mjs` 属 t15 独立验证资产，t37 不改（captain 裁决）；t45（verifier-b）已按 RB-01 新语义同步两处旧 A5 用例输入并新增缺 structure/headerOk:false/samplesOk:false → rejected 回归；t37 在 t45 完成后复跑 **39/39 pass，0 fail**。
- **构建/类型门限**：t37 完成时 `npx tsc --noEmit` exit 0、`npm run build`（临时 outDir）exit 0、`npm run test:wasm` exit 0、tests/data-pvf 77/77 见 §9。
- **tracked `dist`**：按 captain/t9 约定，本线构建验证用临时 outDir，不写入 tracked `web-client/dist`；dist 重建归 t20。

## 11. t48 战斗体验修复（数据侧）—— 给 t49 的接口清单与 `.map` 全量核对（2027-01-01）

范围：仅数据侧（`src/data-pvf/**`、`src/pvfCatalog.ts`、`tests/data-pvf/**`、本文）；**未改** `dungeonEngine.ts`/`main.ts`/`src/main/java`/`protocol*`/`src/data/**`（t49 接线）。所有未实证语义均登记 `PROVISIONAL_FALLBACKS` 并带 source/note 与告警；不把 web 自造值写成实证。

### 11.1 `.mob [attack speed]` → `attackSpeedScale` 消费契约（t48 实现，t49 直接用 decide 输出）

> **t80/SA2-02 修订（2027-01-01）**：下列 ÷scale 公式未实证（t3 §3.1 只证 1000=100% 单位）；t80 起默认 **legacy 不缩放**：windup/total 取基础值（.ani 时序或 220/520）、冷却 ttackDelayMs×jitter 不除 scale；ttackSpeedScale 仅诊断输出（ttackSpeedScalePolicy='legacy'、ttackSpeedScaleApplied=false）。仅 profile 显式 monster.attackSpeed.scalePolicy='divide' 才恢复 ÷scale（provisional + 告警）。详见 docs/verify/line-a/t80-engine-audit.md §5–6。

- 口径：`.mob [attack speed]` 注释 `1000=100%`（t3 §3.1）；`profile.monster.attackSpeed.permilleBase` A12 **verified=1000**；`attackSpeedScale = mob.attackSpeed / permilleBase`（goblin 真实 400 → **0.4**、botticelli 1000 → 1.0）。
- 缺/非法（undefined / NaN / ≤0）`[attack speed]` → `resolveCoef('ext:monster.attackSpeed.missingPermille')` = **1000‰**（→ scale=1）并告警登记（t48 前为 `undefined`、不消费）；`MonsterProgression.attackSpeedScale: number`（不再 optional）、`attackSpeedSource: 'mob'|'fallback'`。
- 消费公式（**provisional 数据契约占位**；「攻速越高动作越短」方向 + 线性反比为 web 契约假设，PC EXE 实际公式未定位）：
  - `scale = attackSpeedScale`；`windupMs = max(1, round(baseWindupMs / scale))`；`totalMs = max(windupMs, round(baseTotalMs / scale))`；
  - 攻击结束后的冷却基数 `attackDelayMs / scale`，再乘 jitter `(ext:monster.attack.delayJitterMin + rng()×delayJitterRange)`；
  - `baseWindupMs/baseTotalMs` 仍来自 `ext:monster.attack.windupMs`(220)/`totalMs`(520)（web 现状回退，与 `.ani` 帧无实证映射；t49 若要改用 `.ani.totalMs` 可自行传给 decide 前换算，但 decide 输出的缩放公式不变）。
- `decideMonsterAction` 输出变更（t49 直接用，**不要再除 scale**）：
  - `attack.windupMs` / `attack.totalMs` = **缩放后的有效值**，`attack.hitPoint` 按缩放后的 windup 判断；新增 `attack.baseWindupMs` / `attack.baseTotalMs`（缩放前，诊断）。
  - `nextAiCooldownMs` 已用缩放后的冷却基数乘 jitter。
  - 顶层新增 `attackSpeedScale: number`、`attackSpeedSource: 'mob'|'fallback'`；`attackDelayMs` 仍为**未缩放**的 `.mob/回退` 原值（诊断用）；`thinkTermMs` / `destinationChangeTermMs` 仍原样输出供 t49 自建重决策计时（t48 不改 AI 行为节拍）。
  - goblin(400) 实测：`windup=550ms、total=1300ms、结束冷却基数=3750ms`；`attackSpeed=1000` → 220/520；`attackSpeed=2000` → 110/260。`tests/data-pvf/combatMonster.test.ts` 已按新语义更新（基础 220/520 用 attackSpeed=1000 的 goblin 变体断言；新增真实 400/2000 缩放断言）。

### 11.2 reach 候选提取（纯函数，t49 接线）

- `aniAttackReachPx(ani: AniDef | null | undefined): number | undefined`（`data-pvf/aniParser.ts`，index 导出）：遍历 `ani.frames[].attackBoxes`（0x0F）取 `max(|x|, |x+w|)` 的跨帧最大值，**正数 px、无朝向符号**；无帧框 undefined。真实夹具：剑士 `attack3.ani` 两帧框 147/152 → **152**（`attack1/2` 无帧框 → undefined）；枪手 `attack1.ani` → **52**；botticelli `bodyattack.ani` → **120**。`attackReachFromAni` 同实现（原函数）。
- `attackBoxesFromAni(ani): AniBox3D[]`（帧框原样展开，供逐帧判定，不折算）。
- `.atk`：`atkHitInfoReachCandidate(values: readonly number[] | undefined | null): number | undefined`（已存在；取首个有限正数）。输入取 `PvfAtkDef.hitInfo?.values` / `ParsedAtk.hitInfo?.values`（`[hit info]` 行解析为 `{kind?, blood?, values:number[]}`；真实 `cutandgrabbackhit.atk` → [50,1] → 50；`attack1.atk` 无 hitInfo → undefined）。含义未确认 → `resolveMonsterReach` 内部标 `atk.hitInfo.unconfirmed` 并告警。
- 传入 `decideMonsterAction({..., reach: { isRanged, aniAttackReachPx, atkHitInfoValues } })`；链 `ani.attackBoxes → atk.hitInfo.unconfirmed → profile.monster.reachPx.melee/ranged（A12 unverified→回退 72/180）` 不变。

### 11.3 hurtbox 尺寸纯函数（t48 新增；t49 替换 mobHurtBox/playerHurtBox 用）

- `resolveMobHurtDims(profile, mob: {width?, depth?, floatingHeight?} | null, opts?: {down?: boolean; aniDamageBoxes?: {halfW,halfH?,height}; useDepth?: boolean}) → ResolvedHurtDims`（`data-pvf/monsterAi.ts`，index 导出）。
- `resolvePlayerHurtDims(profile, chr: {width?, depth?, floatingHeight?} | null, opts?) → ResolvedHurtDims`。
- 返回 `ResolvedHurtDims = { halfW, halfH, height, halfWSource: 'ani.damageBoxes'|'mob.width'|'chr.width'|'fallback', halfHSource, heightSource, floatingHeight?, warnings[], fallbackUsed[], provisional }`。**3D AABB 轴语义同 `physicsProfile.Box3D`/`makeHurtBox`：w=2×halfW（X），h=2×halfH（Y 纵深），d=height（Z 高度）**。
- 规则（全部 provisional，回退值集中 `PROVISIONAL_FALLBACKS`）：
  - halfW：`.ani 0x0E` 候选 → `.mob/.chr [width]` 第 1 值：mob `max(ext:mob.hurt.minHalfWidth=22, round(width/2))`（沿用 `mobHurtHalfWidth`/Go 同式），player `max(1, round(width/2))`（**不再固定 22**；.chr gunner/atfighter width=40 → 20）→ 缺失时回退 22（mob/player 缺省）。
  - halfH（Y 纵深）：`.ani 0x0E` halfH → `.mob/.chr [width]` 第 2 值 `depth` → `round(depth/2)`（**depth→受击纵深的语义未实证 → 采用即 `provisional=true` 并告警/登记 `ext:mob.hurt.depthAdopted` / `ext:player.hurt.depthAdopted`；可用 `useDepth:false` 关闭**）→ 缺失回退 16（`ext:mob.hurt.halfDepthDefault` / `ext:player.hurt.halfDepthDefault`）。**A12 实测 goblin 40/10 → halfW 22、halfH 5（旧为固定 16）；botticelli 无 width → 回退 22/16**。
  - height（Z）：`.ani 0x0E` 候选 → mob：`down=true` → `ext:mob.hurt.heightDown`(28)，否则 `ext:mob.hurt.heightDefault`(76)；player → `ext:player.hurt.heightDefault`(92)。
  - `[floating height]`（0..180）**不参与** hurtbox 尺寸，只原样回传 `floatingHeight` 供渲染偏移。
  - `.ani 0x0E`：`damageBoxHurtDimsFromAni(ani)`（aniParser）取所有帧 damageBoxes：halfW = max(|x|,|x+w|)、halfH = max(h/2)、height = max(d)（**provisional：帧框→受击盒语义未实证**）；提供 `opts.aniDamageBoxes` 时三轴优先并登记 `ext:mob.hurt.aniDamageBoxes`。真实夹具：botticelli bodyattack → halfW 35 / halfH 10 / height 73；gunner attack1 → 27 / 5 / 124。
- `hurtBoxAt(x, y, z, dims): {x,y,z,w,h,d}`：`x-round... = {x: round(x)-halfW, y: round(y)-halfH, z: round(z), w: 2×halfW, h: 2×halfH, d: height}`（与 `makeHurtBox` 同式；可直接传给 `boxesOverlap`）。
- `MonsterCaps` 新增 `depth?: number`、`floatingHeight?: number`；`PvfMonsterDef` 新增 `depth?: number`（`parsed.depth` 原始值）；`JobClassMeta` 新增 `width?/depth?`（`.chr [width]` 两值：gunner 40/10、atfighter 40/10）。t49 `monsterCapsOf` 需补 `depth: def.depth, floatingHeight: def.floatingHeight`。
- 回退/登记键（`combat.ts` PROVISIONAL_FALLBACKS 新增）：`ext:monster.attackSpeed.missingPermille=1000`、`ext:mob.hurt.halfWidthDefault=22`、`ext:mob.hurt.halfDepthDefault=16`、`ext:mob.hurt.heightDefault=76`、`ext:mob.hurt.heightDown=28`、`ext:mob.hurt.minHalfWidth=22`、`ext:player.hurt.halfWidthDefault=22`、`ext:player.hurt.halfDepthDefault=16`、`ext:player.hurt.heightDefault=92`，以及非数值登记键 `ext:mob.hurt.depthAdopted`/`ext:player.hurt.depthAdopted`/`ext:mob.hurt.aniDamageBoxes`（value=0，仅作 fallbackUsed 可观测标记，不参与计算）。

### 11.4 `.map [monster]` 标记、字段与索引一致性（t48；全量 2111 张 `.map` 核对）

- 新纯函数 `data-pvf/mapParser.ts`：`parseMapMonsterDataLine(line, spawnIndex) → ParsedMapMonsterLine | null`、`parseMapMonsterSection(text) → {rows, dataLineCount, invalidLines}`。`pvfCatalog.buildTownMap` 的 `[monster]` 分支改用 `parseMapMonsterDataLine`（旧逻辑只 push `mobId>0` 且不占号）。
- `MapMonsterPlacement` 新增字段（原 `mobId/champType/x/y/z/isBoss` 保留）：`spawnIndex`（Java `monsterLine`：段内数据行 0 起，**无效行也占号**）、`relativeLevel`（第2列!=0）、`levelParam`（第3列；`champType` 同值兼容）、`role: 0|1|2|3`（Java 同判定：`[boss]`→3、`[super champion]`→2、`[champion]`→1）、`tags: string[]`（小写：fixed/ratio/normal/champion/super champion/boss/half/immune-*/...）、`isFixed`/`isRatio`/`isNormal`/`isChampion`/`isSuperChampion`/`isBoss`。解析条件与 Java 对齐：`tokens.length>=5` 且 `toIntStrict(tokens[0]) ∈ [0,65535]`；x/y/z 不可解析 → 0（Java `toInt(def=0)` 语义）。
- **标记语义未实证（t3 U7）**：`pvfCatalog` 注释 + 本文明示 `[fixed]`/`[ratio]`/`[half]` 等仅解析，不臆断；t49 若用 `isFixed` 做「原地不追击」必须标 provisional 告警（captain/t49 约定）。
- **全量扫描（真实 `game-files/ch12/Script.pvf`，2111 张 `.map`，Python `PvfReader` 对数，模拟 Java `DungeonCatalog.java:323-356` + `PvfText.strip/split/toInt`）**：
  - `[monster]` 段数据行 **16,256**（strip `//` 后）；满足 Java 加入条件 **16,228** 行；**mobId 范围 1..64518，无 mobId≤0 行**（因此旧客户端 `nums[0]>0` 对真实行数与 Java 加入数一致）；无效行 **28** 行，全部在 `sample/mapsample.map`（游戏不加载的样例图；为韩文说明/反引号标记行）。
  - 有效行数 == `monsterLine` 的图 **2110/2111**；唯一不一致：`sample/mapsample.map`（`monsterLine` 34、有效 6，spawnIndex=`[0,1,2,3,5,6]`；Java 也如此，即 Java 的 spawnIndex 也带 4/7... 空洞）。**修法**：客户端按 Java 同口径「每数据行占号、仅有效行产出」，`MapMonsterPlacement.spawnIndex` 记录 Java 行号；消费方（t49 `onDungeonRoom`）按 `spawnIndex` 匹配出生点（`pvfSpots.find(p => p.spawnIndex === sp.spawnIndex)`）而**不能**再以数组下标索引（2110 张正常图下标==spawnIndex，mapsample 例外）；0:29 `placementIdx`(spawnIndex) 对齐见 §8.1/`dungeonEngine.ts:930-963`。
  - 标记统计（`[monster]` 行内反引号 `[...]`）：fixed 16,220、normal 16,001、boss 200、champion 28、ratio 4、half 4、super champion 1，另有 immune-*/speedup-*/enhance-*/enchant-*/onattack-* 等稀有标记；无 `[fixed]` 的行 36 行（如 champion/half/ratio/immune 组合）。旧客户端未解析任何标记。
  - 夹具：`tests/data-pvf/fixtures/map-b801.map.txt`（`map/sunderlandpoison/b801.map`，`[monster]` 7 行有效、boss 行 5004 775,254）、`map-mapsample.map.txt`。
- `tests/data-pvf/t48CombatData.test.ts` 覆盖：b801 字段/role/tags/spawnIndex 连续；mapsample dataLineCount 34 / rows 6 / invalid 28 / spawnIndex=[0,1,2,3,5,6]；边界 mobId=0 有效、<0/>65535/非整数/<5 列无效、`[super champion]` 优先于 `[champion]`、boss 优先。

### 11.5 t48 验证（2027-01-01）

- `cd web-client; npx tsc --noEmit` → exit 0；`npx tsc -p tests/data-pvf/tsconfig.json --noEmit` → exit 0。
- `node --test tests/data-pvf/*.test.ts` → **89/89 pass**（新增 `t48CombatData.test.ts` 12 项；`combatMonster.test.ts` 旧时序断言已按 attackSpeedScale 生效更新：goblin(400) windup 550/total 1300/冷却 3750×(0.75+r×0.35)，base 220/520 用 attackSpeed=1000 断言）。
- 真实 PVF 回放（`dump-a12-scripts.py` → `replay-a12-scripts.mjs`，只写 TEMP）：6,065 文件 parsed 6,065、threw 0、genuineDiffCount 0。
- t15 校验脚本 `verify-config-fallbacks.mjs`（t45 同步后）：39/39 pass, 0 fail（新增回退键无 unregistered）。
- `npm run build -- --outDir <TEMP> --emptyOutDir` → exit 0；`npm run test:wasm` → exit 0（4 文件 900 帧 0 diff）。tracked dist 未由本线改写。
- **已知外部影响（不在 t48 写入范围）**：`tests/acceptance/data-acceptance.test.ts` AI-06 仍断言 goblin(400) 旧时序（220ms hitPoint true、520ms 回 stay、冷却 1500×0.925）——attackSpeedScale 真实生效后这些期望必然变成 550/1300/3750×0.925；该文件归 test-engineer/t17（t43），请其按新语义同步。`scripts/acceptance/wiring-audit.mjs` 的 `ATTACK-SPEED expect absent` 也会在 t49 接线后由 t43/t49 更新。

## 12. t55 追加（引擎侧消费 `[attack motion]` `.ani` 帧时序；在 `monsterAi.ts` 只增可选字段）

- 背景：用户实机「怪物不会动、攻击和技能不对」。t55（引擎侧）在 `dungeonEngine.ts` 撤销 `[fixed]`→不追击的错误推断；经 captain 批准，`monsterAi.ts` 仅**新增可选**接口字段（不传时 t48 行为/数值/JSON 字节完全不变）。
- **`MonsterAttackAniTiming`**（新导出）：`{ totalDurationMs: number; hitFrameStartMs?: number; hitFrameEndMs?: number; source: 'ani' }`。由引擎从 `.mob [attack motion]` 的 `.ani`（已缓存 `AniDef`）经 `battleTiming.monsterAttackAniTiming` 计算：`totalDurationMs` = 非哨兵帧（delay < 5000ms）delay 累加；`hitFrameStartMs/EndMs` = 首个含 0x0F `attackBoxes` 帧的起止时刻；无 0x0F 则缺省（decide 用 total/2）。**.mob 未明确给 `[attack motion]` 不传**（`loadMonsterDef` 会把 `anis.attack` 回退为站姿动画，站姿时长不得当攻击时长）。
- **`DecideMonsterActionInput.attackAni?: MonsterAttackAniTiming | null`**（新可选输入）。
- **`decideMonsterAction` 行为**：有 `attackAni` → `baseTotalMs = round(totalDurationMs)`、`baseWindupMs = hitFrameStartMs ?? round(total/2)`，再经既有 `scaleMs`（÷attackSpeedScale）缩放；`hitPoint` 仍按缩放后 windup；无 `attackAni` → 原 `need('ext:monster.attack.windupMs' / 'totalMs')` 回退 220/520（provisional 告警不变）。**覆盖 attack 状态与 stay/move 发起两个分支**。
- **`DecideMonsterActionOutput.attack.timingSource?: 'ani' | 'fallback'`**（新可选输出，诊断）；**`DecideMonsterActionOutput.attackVerticalTolerancePx?: number`**（新可选输出 = 本次决策实际消费的 `ext:monster.attack.verticalTolerancePx`，回退 28；引擎攻击盒 Y 半深必须用它 → O3 同源，不在引擎侧另读回退表）。
- 测试：`web-client/tests/data-pvf/t55AttackAni.test.ts`（新增 5 用例：不传 attackAni 与 t48 一致；goblin `.ani` 240/520÷0.4=600/1300 与 hitPoint 550→600；botticelli 无框 total/2 与帧 2 框 400；发起分支；attackVerticalTolerancePx=28）。t48 既有 89 用例未改、全过。

## 13. t61 P0 数据侧修复（A-02 / A-03 / A-04 / E-13）—— 2027-01-01

范围：`web-client/src/data-pvf/**`、`web-client/src/pvfCatalog.ts`、`web-client/tests/data-pvf/**`、`web-client/scripts/line-b/**`、本文与 `docs/verify/line-b/**`。**未改** `dungeonEngine.ts`/`main.ts`/`a12Client`/`input`/`pvfFormat`/`protocol*`/`tests/acceptance`/`scripts/acceptance`/`src/main/java`/`game-files/ch12`/`web-client/tools/pvf_reader.py`/`tools/__pycache__`。依据：`docs/audit/unverified-semantics-misuse.md` 的 A-02/A-03/A-04 与 E-13。

### 13.1 A-02 背击暴击率：不以 unverified / 回退 0 替换主暴击率

- 旧行为（已修）：背击且未显式传 `backAttackCritRate` 时，`resolveCoef('combat.crit.backAttackRate', …)` 取 profile 值；A12 profile 该键为 `unverified/null` → 落到 `PROVISIONAL_FALLBACKS['combat.crit.backAttackRate'].value = 0`，**背击暴击率恒 0**（比非背击主暴击率 0.28 还低，语义错误）。
- 新策略（`combat.ts` `computeDamage`）：
  1. 调用方显式 `backAttackCritRate`（有限数，含 0）→ 采用，`critRateSource = 'explicit-backAttack'`；
  2. 否则仅当 `profile.combat.crit.backAttackRate.status === 'verified'` 且 `value` 有限 → 采用其值，`critRateSource = 'profile-verified-backAttack'`；
  3. 否则（默认 A12：`unverified/null`、缺失、带值但非 verified）→ **保持主暴击率 `critRateUsed`**，`critRateSource = 'main'`，并告警
     `[combat.crit.backAttackRate] profile 背击暴击率未 verified（status=…）→ 不替换主暴击率，保持主暴击率 X（t61/A-02 provisional policy：背击不改变暴击率；独立/叠加语义未实证，未采用回退 0）`，
     `fallbackUsed.push('ext:combat.crit.backAttackRate.keepMainRate')`（不再 push `combat.crit.backAttackRate`）。
- `AccountingHit` 新增 **`critRateSource: 'main' | 'explicit-backAttack' | 'profile-verified-backAttack'`**（可观测字段；t62 断言/日志可用）。
- 回退表：`PROVISIONAL_FALLBACKS['combat.crit.backAttackRate']` 的 note 改为「默认不采用、仅 verified 采用、回退值仅登记占位」；新增非数值登记键 `ext:combat.crit.backAttackRate.keepMainRate`（value 0）。
- 注意：**`provisional = fallbackUsed.length > 0`** → A12 下背击未 verified 时 `provisional=true`（旧行为下也为 true，因旧版 push 了 `combat.crit.backAttackRate`）。

### 13.2 A-03 `.mob [ability category][HP MAX]` 绝对值不得当 ×100 百分比缩放

- 旧行为（已修）：`computeMonsterMaxHp` 把 `mob.hpMaxMultiplier`（A12 实测 goblin **70** / foreman **800**）当百分比：`scale = hpMaxMultiplier / ext:monster.damage.hpMaxMultiplierBase(100)` → goblin HP ×0.7、foreman ×8。
- 新契约：`computeMonsterMaxHp(profile, level, difficulty, role, playerLevel?, mob?, options: MonsterHpOptions = {})`，`MonsterHpOptions = { hpMaxPolicy?: 'ignore' | 'percent-of-base' }`（默认 **`'ignore'`**）：
  - `'ignore'`（默认）：`mobHpScale = 1`（不参与 HP，HP 仅数据公式），`mobHpMultiplier` 值 > 0 有限时告警
    `[monster.damage.hpMaxMultiplier] .mob [ability category][HP MAX] 绝对值 N 不参与 HP 缩放（t61/A-03：当 ×N/100 百分比缩放未实证 → 默认忽略，provisional；HP 仅数据公式）`，并 `fallbackUsed.push('ext:monster.damage.hpMaxMultiplierIgnored')`；
  - `'percent-of-base'`（显式 opt-in，调用方须知情）：才 `resolveCoef('ext:monster.damage.hpMaxMultiplierBase')` 并 `scale = N / base`、告警「显式启用 provisional 占位语义」、`fallbackUsed.push('ext:monster.damage.hpMaxMultiplierScale')`；
  - `N` 缺/非法/≤0 → 不参与，**不告警也不登记**（与旧行为一致）。
- 回退表新增非数值登记键 `ext:monster.damage.hpMaxMultiplierIgnored`、`ext:monster.damage.hpMaxMultiplierScale`；`ext:monster.damage.hpMaxMultiplierBase` 仅显式 policy 时被消费。
- 影响：A12 goblin / 任意带 `[HP MAX]` 的 `.mob` **默认不再缩放**（HP 与不传 mob 时相同，level 10 diff 2 role 0 = 2083）；显式 `'percent-of-base'` 时 80→1666、1→60（hpMin 钳制）、10→208、800→16664。

### 13.3 A-04 reach 链移除 `.atk [hit info]` 候选（仅诊断）

- `resolveMonsterReach` 链（新）：`.ani attackBoxes（0x0F）` → `profile.monster.reachPx.melee/ranged`（verified/provisional 才用）→ 回退 `ext:monster.reachPx.melee=72` / `ranged=180` + 告警/登记。
- 传入 `atkHitInfoValues` 非空时**只追加诊断告警**：`[monster.reachPx] 忽略 .atk [hit info] 数值 [...]：两数值含义未确认（t3 §10 U5），t61/A-04 起不作为攻击距离候选（仅诊断）`；**不改变** reachPx/source，也不再 push `atk.hitInfo.unconfirmed`。
- `ResolvedReach['source']` 联合改为 `'ani.attackBoxes' | 'atk.hitInfo.diagnostic-only' | 'profile.monster.reachPx' | 'fallback'`（**移除 `'atk.hitInfo.unconfirmed'`**）；`atkHitInfoReachCandidate()` 保留但 `@deprecated 仅诊断用`（纯提取仍可用：`[50,1]→50`）。
- 影响：`tests/data-pvf/combatMonster.test.ts`、`tests/data-pvf/t48CombatData.test.ts`、`scripts/line-b/verify-config-fallbacks.mjs`（`monster.reach-chain` 断言：hit info → 72/fallback、告警含「忽略 .atk [hit info]」与 A-04 标签）已同步。**不在 t61 范围的旧断言需同步**：`tests/acceptance/data-acceptance.test.ts`（AI-06 等）、`scripts/verify-integration/battle-feel-probe.ts`（旧 reach 90/atk.hitInfo.unconfirmed）、`tests/battle` 中 hpMaxMultiplier / backAttackRate 相关断言 → 请 t43 / t62 按上述新语义更新（见下「给 t62 的契约变更」）。

### 13.4 E-13 stackable（`.stk`）数据侧读取与导出（给 t62 的接口清单）

- 新模块 `src/data-pvf/stackableParser.ts`（纯逻辑）：
  - `parseStackableScript(text, path): ParsedStackable`（不抛异常；缺字段 → `undefined`；非法数值/恢复行 → 诊断 `stackable.badNumber` / `stackable.badRecovery` / `stackable.badActiveStatusRecovery`，对应字段 `undefined`）；
  - `ParsedStackable`：`path, name?, name2?, stackableType?, stackableTypeCode?, attachType?, itemGroupName?, grade?, rarity?, price?, weight?, stackLimit?, minimumLevel?, usablePeriod?, coolTimeMs?, coolTimeGroup?, cooltimeMaintenance?: number[], effectMaintenance?: number[], hpRecovery?: {op:'+'|'%', value, aux, target, raw}, mpRecovery?: 同上, activeStatusRecovery: Array<{status, value, target?, raw}>, usableJobs: string[], diagnostics: PvfDiagnostic[]`；
  - `computeStackableRecoveryDelta(effect, maxValue) → {amount, applied, provisional, warnings}`（`+` → amount=value；`%` → `round(maxValue×value/100)`；**provisional 假设**，告警含 `[stackable.recovery]` 与 `aux` 语义未实证）。
- `src/data-pvf/stackableLoader.ts`（纯逻辑读取器，`PvfCatalog` 委托）：`new StackableLoader({ readLst, readPvfText })`、`load(itemId): Promise<ParsedStackable|null>`（同一 itemId 缓存同一 Promise）、`peek(itemId)`（仅读 ready，未就绪不触发）、`diagnostics`（warn 级，带 `stackable:` / `stackable:<path>:` 前缀）。lst 找不到 itemId → null + `stackable.notFound`；读取返回 null/抛错/lst 读取失败 → null + `stackable.readFailed`（**Promise 不 reject**）；itemId ≤ 0 → null 无诊断。
- `src/pvfCatalog.ts`：导出 `type PvfStackableDef = ParsedStackable`；`loadStackable(itemId): Promise<PvfStackableDef|null>`（缓存 + 同步诊断到 `dataDiagnostics`）；`peekStackable(itemId): PvfStackableDef|null`（就绪返回同一对象，未就绪触发 `loadStackable` 并返回 null）。**pvfWorker 未改**：读取链复用既有 `readLst`/`readPvfText` → worker `readPvfTexts` op。
- 给 t62 的用法（示例）：
  ```ts
  const st = await pvfCatalog.loadStackable(itemId)          // 或 peekStackable(itemId)（同步，未就绪 null）
  if (st?.hpRecovery) {
    const d = computeStackableRecoveryDelta(st.hpRecovery, pctx.hpMax) // provisional，warnings 并入引擎告警通道
    // 仅在服务端 1:47 使用确认成功后应用；失败回滚归 t62/B-06
  }
  ```
  消费时注意：`coolTimeMs` 沿用 `.skl` 同名 ms 口径（stackable 侧未逐项实证，可能需与 `cooltime group`/`cooltime maintenance` 组合，语义未实证）；`usablePeriod`/`aux`/`cooltimeMaintenance`/`effectMaintenance` 语义未实证原样保留；**A12 stackable 无地图限制字段**（全量 6,696 个 ≤40KB `.stk` 的标签扫描无 map/place/zone 类标签 → 城镇/副本可用限制须由服务端规则或显式回退 + 告警实现，不能从 `.stk` 推出）。
- 真实 PVF 实测（`game-files/ch12/Script.pvf`，`PvfReader` 读取）：`stackable/stackable.lst` 479,763 B、9,587 条 id→stk；`.stk` 共 6,710 个；扫描 6,696 个（≤40KB）。`[stackable type]` 分布：recipe 1965、cera package 822、waste 693、material 546、quest 538、avatar emblem 522、booster 406、upgradable legacy 316、material expert job 192、etc 165、enchant waste 140…。字段出现次数：`[usable job]` 6693、`[cool time]` 1290、`[cooltime group]` 508、`[hp recovery]` 161、`[usable period]` 154、`[mp recovery]` 150、`[effect maintenance]` 107、`[cooltime maintenance]` 102、`[active status recovery]` 54、`[stack limit]` 1476、`[minimum level]` 5449。`[hp recovery]` 模式 `%` 112 / `+` 49（`aux` 以 1000 最常见，另有 500/1/10/2000/3000/5000/10000/30000）；`[mp recovery]` `%` 115 / `+` 35（含负值 `+ -1100`）；target `myself` / `party`；`[cool time]` 常见 10000/1000/1500/1800000/900000…；`[stack limit]` 1000/1/100…；`usable job` all 6508 等。
- 语法要点：`[hp recovery] \`+\` 950 1000 \`myself\``（`+` 固定 / `%` 百分比，第 3 数 `aux`、`myself`/`party`）；`[active status recovery] \`sleep\` 70 \`myself\``；`[cooltime maintenance] 1 1 1`；`[stackable type] \`[waste]\` 1`（枚举 + 数字码）。**真实 `.stk` 的 `[explain]`/`[flavor text]` 常无 `[/…]` 闭合**，通用 `parsePvfScript` 会把它们之后的 `[grade]`/`[attach type]`/… 并入该文本块（实测 ade_mana、chaotictrump_apophis、consumption_1233）；`parseStackableScript` 只对 stackable 顶层已知字段做恢复，**未改通用 `parsePvfScript`**（其它脚本解析不受影响）。
- 夹具：`tests/data-pvf/fixtures/stackable-*.stk.txt` 8 个真实 `.stk`（`apple_gold`/`bake_grilledoctopus`/`ade_mana`/`ade_managm`/`aroma_elf`/`chaotictrump_apophis`/`consumption_1239`/`consumption_1233`），来源与字段见 `fixtures/README.md`。
- 测试：`tests/data-pvf/t61P0Data.test.ts`（13 项：A-02 2、A-03 2、A-04 1、E-13 8）—— 真实夹具断言 + 合成非法文本 + `StackableLoader` 缓存/诊断。`scripts/line-b/verify-stackable-catalog.mjs`（真实 `PvfCatalog` + fake ResourceManager，15/15 pass）。

### 13.5 t61 验证（2027-01-01，本地）

- `cd web-client; npx tsc --noEmit` → exit 0；`npx tsc -p tests/data-pvf/tsconfig.json --noEmit` → exit 0。
- `node --test tests/data-pvf/*.test.ts` → **107 tests / 107 pass / 0 fail**（原 94：含 3 处旧断言按新语义同步）。
- `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs scripts/line-b/verify-config-fallbacks.mjs --json <TEMP>` → **39/39 pass, 0 fail**，`fallback.unregistered-used-keys=[]`（`monster.reach-chain` 断言已按 A-04 同步）。
- `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs scripts/line-b/verify-stackable-catalog.mjs` → **15/15 pass**。
- 真实 PVF 回放（`scripts/line-b/replay-a12-scripts.mjs --texts %TEMP%/t37-a12-scripts-text.json`）：files 6065、parsed 6065、threw 0、genuineDiffCount 0（与改前一致；回放不覆盖 stackable）。
- `npm run build -- --outDir %TEMP%/t61-dist-out --emptyOutDir` → exit 0（临时目录，已删除；tracked `dist` 未由本线改写）；`npm run test:wasm` → exit 0（5 files / 1140 frames / 0 diff）。
- t58 门禁 `node scripts/audit/scan-unverified-semantics.mjs`：**blockers 0**；warnings **17 → 15**（改前 17；我改掉 2 条 `combat.ts` 回退表备注中的 PVF 标签文字命中：把 note 里的 `[attack delay]`/`[hit recovery]` 改为字段标识符 `attackDelayMs`/`hitRecovery`，标签名留在注释；**未改门禁脚本**）。剩余 15 条：`dungeonEngine.ts` 8 条 `map.type`（`type` 标识符误报）+ 3 条 R4 direct-read（yScale/moveStopDxPx/moveStopDyPx）、`data/battleTiming.ts:11` 1 条 `map.type` 误报、我文件 `combat.ts:10`/`monsterAi.ts:10,11` 3 条 `map.type`（均为 TypeScript `import type` 行，门禁 `isDecl` 不剥 `import type` 关键字 → 误报，未为绕门禁改代码）。`--strict` 仍会因 warning 失败；门禁规则修订归 t58/captain（`scripts/audit` 不在 t61 写入范围）。
- 发现（未改，非本线范围）：`parsePvfScript` 符号链接/`explain` 文本块吞 kv 属通用解析器行为，本线只在 stackable 侧恢复；`scripts/verify-integration/battle-feel-probe.ts` 与 `tests/acceptance/data-acceptance.test.ts` 的旧 reach/HP/背击断言需 t43/t62 按 §13.1–13.3 同步。

### 13.6 给 t62 的契约变更（引擎调用方需知）

1. `computeDamage` 返回新增 `critRateSource`；背击默认（A12 未 verified）**保持主暴击率**（不再为 0）、`provisional=true`、`fallbackUsed` 含 `ext:combat.crit.backAttackRate.keepMainRate`（不含 `combat.crit.backAttackRate`）；显式 `backAttackCritRate` 仍生效；profile verified 时采用并标 `profile-verified-backAttack`。若引擎侧有「背击暴击率 = 0」的断言/测试需同步。
2. `computeMonsterMaxHp` 新增第 7 参 `options`：默认 `mob.hpMaxMultiplier` 不缩放（goblin 70 / foreman 800 不再 ×0.7/×8）；只有显式 `{ hpMaxPolicy: 'percent-of-base' }` 才恢复旧占位。引擎侧若有 HP 期望值/`fallbackUsed.includes('ext:monster.damage.hpMaxMultiplierBase')` 断言需同步。
3. `resolveMonsterReach`：`atkHitInfoValues` 仅诊断，返回 reach 为 72/180 回退（或 ani/profile），`source` 不再有 `'atk.hitInfo.unconfirmed'`；`fallbackUsed` 不再含 `atk.hitInfo.unconfirmed`；`decideMonsterAction` 透传的 `reachSource` 同样。`dungeonEngine.monsterReachInput` 仍可传 `atkHitInfoValues`（只产生告警，不影响行为），如要清理请 t62 自行决定，勿删 data-pvf 侧 `atkHitInfoValues` 入参（保持兼容）。
4. E-13：`PvfCatalog.loadStackable(itemId)` / `peekStackable(itemId)` / `PvfStackableDef` 见 §13.4；读取失败/缺字段语义见上。

## 14. t65 P1 语义批（数据/物理层：A-05/A-06/A-08/A-09、B-01 协调项、B-18/B-19、B-09/B-10/B-02/B-03/A-12 数据层）—— 2027-01-01

范围：`src/data-pvf/**`（`monsterAi.ts`/`combat.ts`/`types.ts`/`index.ts` + 新 `greedGrid.ts`/`mobDefaults.ts`）、`src/pvfCatalog.ts`、`src/data/battleTiming.ts`、`src/data/physicsProfile.ts`、`tests/data-pvf/**`、`tests/physics/**`、`tests/battle/t65P1DataSemantics.test.ts`（新增）、两份 impl 文档与 `docs/verify/**`。**未改** `dungeonEngine.ts`/`main.ts`/`a12Client`/`input`/`pvfFormat`/`pvfWorker`/`schema.ts`/`profiles.ts`/内置 ch12 profile JSON/`tests/acceptance`/`scripts/acceptance`/tracked `dist`/`src/main/java`/`game-files/ch12`。约束：不改用户可见行为数值（除 A-05 hitPoint 条件、A-09 maxLevel 缺省），所有新增 provisional 项登记于 `PROVISIONAL_FALLBACKS`（`ext:` 键，source/note 非空）；不新增未登记回退。

### 14.1 A-05 怪物攻击命中时点（hitPoint 条件修复 + timing provisional 告警）

- `monsterAi.ts` `decideMonsterAction` attack 分支：`hitPoint = !s.attackDidHit && elapsed >= windupMs`（**移除 `&& s.stateMs < windupMs`**，t65/A-05；保证跨帧/大步长/冻结跨 windup 时恰好触发一次，去重仍由调用方 `attackDidHit` 负责）。
- 命中时点来源告警（此前只有 dungeonEngine 一条总告警）：`baseWindupMs()` 在有 `attackAni` 时——首个 0x0F 帧框帧起点 → 告警 `[monster.attack.timing] 命中时点取 …首个 0x0F 帧框帧起点 Nms（t65/A-05 provisional…）` + 登记 `ext:monster.attack.aniHitFrameStartMs`；无 0x0F 帧框 → 回退 `total/2` → 告警（t65/A-05 provisional 回退）+ 登记 `ext:monster.attack.aniHitFallbackHalfTotal`。无 `attackAni` → 回退 220ms（`ext:monster.attack.windupMs` 告警保持）。
- 行为变更仅限「原本会漏判」的 tick（stateMs 已 ≥ windup 但 attackDidHit=false）；正常 dt=16.7 轨迹结果不变（仍 1 次）。测试 `t65P1DataSemantics.test.ts`：dt=16.7/dt=100/windup=1/冻结跨 windup 恰一次、无框告警。

### 14.2 A-06 `.ani` 0x0F 帧框远端 → reach：显式 provisional + 登记 + profile 可配

- `resolveMonsterReach` 的 `ani.attackBoxes` 分支（此前直接 return、无 warnings/fallbackUsed）：现在 `resolveCoef('ext:monster.reachPx.aniScale', profile?.monster?.reachPx?.aniScale, warnings, fallbackUsed)` → `reachPx = max(1, round(aniReach × aniScale))`（缺省回退表 1 = 不缩放，既有 ani 120/147/152 保持）；告警 `[monster.reachPx] .ani 0x0F 帧框 max abs 水平远端 N × aniScale S → reach R（t65/A-06 provisional…）`；`fallbackUsed` 含 `ext:monster.attack.aniReachCandidate` 与 `ext:monster.reachPx.aniScale`（profile verified 覆盖时后者不登记、不告警）。
- 绑定：`types.ts` `MonsterReachCoefs.aniScale?: ProfileCoef`（可选；不改 schema/内置 profile）。测试：默认 120/147/152 数值保持 + 告警；verified 0.5 → 200→100、provisional 告警采用、非法回退 1。

### 14.3 B-01 协调项（t66 请求）：decide move 分支输出 `moveYScale`/`moveStopDxPx`/`moveStopDyPx`

- `DecideMonsterActionOutput` 新增可选字段 `moveYScale?: number`、`moveStopDxPx?: number`、`moveStopDyPx?: number`——**仅 move 分支输出**（attack/stay/hit/frozen/dead 不含这些键，既有快照断言/告警集合不变）；值为 move 分支同一批 `resolveCoef` 结果：`ext:monster.moveSpeed.yScale`、`ext:monster.attack.moveStopDxPx`、`ext:monster.attack.moveStopDyPx`（缺省回退 0.65/12/6 + 告警 + 登记，与旧 `need()` 完全相同）。
- profile 可覆盖（可选字段；**不改 schema.ts/内置 ch12 JSON/profiles.ts**）：`MonsterMoveSpeedCoefs.yScale?: ProfileCoef`、新 `MonsterAttackCoefs { moveStopDxPx?, moveStopDyPx? }` 挂 `MonsterSection.attack?: MonsterAttackCoefs`。verified 覆盖 → 输出覆盖值、不告警不登记；provisional → 告警采用并登记；缺省 → 回退。
- 测试：无 profile 时 move 分支输出 0.65/12/6 且三键在 warnings/fallbackUsed；profile 覆盖（verified/混合/provisional）；attack/stay 分支不含三键且不登记。

### 14.4 A-08 技能 [level info] 列语义：row 存在也告警 + 列映射可配

- `resolveSkillMultiplierFromLevelInfo(row, warnings?, fallbackUsed?, opts?: SkillLevelInfoColumnMap)`：`SkillLevelInfoColumnMap = { percentCol?: number; flatCol?: number; percentScale?: number }`（缺省 0/3/100，行为不变）；row 存在时**必输出** provisional 告警（含实际列/单位/结果，t65/A-08）并登记 `ext:combat.skillMultiplier.levelInfoRow`；缺行 `ext:combat.skillMultiplier` 回退 1/0 照旧。向后兼容（第 4 参可选）。测试：`[150,350,100,20]` → `{1.5, 20}` + 告警（computeDamage 1000 攻 → 1520）；缺行回退；opts 覆盖。

### 14.5 A-09 技能 2 值序列插值与 maxLevel 缺省（行为修复）

- `resolveSkillSeriesValue(values, level, maxLevel?, warnings?, fallbackUsed?)`（`combat.ts`）与 `skillCastingBaseMs(castingTimeMs, level, maxLevel?, warnings?, fallbackUsed?)`（`battleTiming.ts`）：
  - 2 值 + 合法 `maxLevel ≥ 2`：按 `[1, maxLevel]` 线性插值，输出 provisional 告警并登记 `ext:combat.skillSeries.twoValueInterpolation`（「2 值 = 1 级/满级」为推断）；
  - **2 值 + maxLevel 缺失/非法（undefined/NaN/<2）：不再默认 maxLevel=2** → 回退第 1 值，输出告警并登记 `ext:combat.skillSeries.maxLevelMissing`（A-09 行为修复）；
  - 1 值/≥3 值索引：不告警（数据布局）。
- `resolveCooldown`/`resolveMpCost` 把 warnings/fallbackUsed 通道透传给 `resolveSkillSeriesValue`；`resolveSkillActionTiming` 透传给 `skillCastingBaseMs`。**引擎已传 `maxLevel: spec?.maxLevel`**（dungeonEngine mpRes/cdRes/timing），且 mpRes/cdRes.warnings 在 L2404、mulW 在 L2438、timing.warnings 在 L3192/3205 已输出 → 新告警可见，t66 无需改传参。
- 行为修复点：仅「spec 已就绪且缺 maxLevel」的 2 值技能（MP/冷却/读条）从「默认 2 插值」变为「回退第 1 值 + 告警」；spec 未就绪时调用方传 baseMpCost/baseCooldownMs 不进 series，不受影响。测试：`[13,32]` level 3 maxLevel 5 → 22.5（MP ceil 23；cd `[2000,10000]`→6000）；缺 maxLevel → 13/2000、读条 `[600,1000]`→600。

### 14.6 A-12（数据层）：`resolvePlayerHurtFeedback` 明确输出 hitStopRaw provisional/uncertain

- `PlayerHurtFeedbackInput` 新增可选 `hitStopRaw?: number`、`hitStopRawUncertain?: boolean`（缺省 true=未校准）；`warnings` 追加 `[t65/A-12] 玩家受击硬直来源 hitStopRaw=…（uncertain：provisional 工具默认/待 t4 校准）→ delay=…ms、accel=…（trunc(decel×speed/delay)，provisional 公式；登记 ext:physics.playerHurtFeedback）`（未传 hitStopRaw 时写「未提供」；uncertain=false 写「已校准」）。数值/公式不变。t66 引擎已传 `hitStopRaw: profile.lineA.hitStopRaw.value` + `hitStopRawUncertain`（dungeonEngine L4818/4819）并把 fb.warnings 经 `warnOnce('t49:'+w)` 输出（L4824）。

### 14.7 B-09 近战 Y 容差移入回退表/profile（接口给 t66）

- `battleTiming.ts` 新导出：
  - `PLAYER_MELEE_VERTICAL_TOLERANCE_PX = 42` 保留（向后兼容常量）；
  - `resolveMeleeYTolerance(input: { tolerance?: number; profile?: { combat?: … } | null; warnings?: string[]; fallbackUsed?: string[] }): { tolerancePx: number; source: 'explicit' | 'profile-verified' | 'profile-provisional' | 'fallback'; warnings: string[]; fallbackUsed: string[] }`——优先级：显式 `tolerance>0` → `profile.combat.meleeAttack.verticalTolerancePx`（resolveCoef：verified 直接用/不告警；provisional 告警采用）→ 回退 `ext:player.melee.verticalTolerancePx = 42` + 告警 + 登记；
  - `meleeAttackYHalfDepth(input: { boxHalfH: number; targetHalfH: number; tolerance?: number }, opts: MeleeYToleranceInput = {}): number`——**仍返回 number，向后兼容**；`opts` 可传 `profile`/`warnings`/`fallbackUsed`（不传时走回退但告警写入内部临时数组、外部不可见——**t66 消费点必须传 `warnings` 数组并经 warnOnce 输出，或先 `resolveMeleeYTolerance({profile, warnings, fallbackUsed})` 取 tolerancePx 再传 `tolerance` 给 meleeAttackYHalfDepth**）。
  - `types.ts` `CombatSection.meleeAttack?: { verticalTolerancePx?: ProfileCoef | null } | null`（可选；不改 schema/内置 JSON）。
- 边界语义（不变）：容差 T 为「保证内」`|dy| ≤ T` 必相交；`meleeAttackYHalfDepth` 的 `+2` 取整余量使 `|dy| = T+1` 仍可能命中（T=42 → 43 命中、44 起不命中）；`halfDepth = max(boxHalfH, T + 2 - targetHalfH, 1)`。goblin halfH=5 → 39。
- t66 消费点现状（只读，未改）：dungeonEngine L4426 仍 `meleeAttackYHalfDepth({ boxHalfH, targetHalfH: mobDim.halfH })`（未传 profile/warnings）——请 t66 改为传 `{ profile: this.versionProfile, warnings: […] }` 并输出，或改用 `resolveMeleeYTolerance`；旧 `PLAYER_MELEE_VERTICAL_TOLERANCE_PX` 直接依赖可移除。

### 14.8 B-18 `.map [greed]` 门掩码解码（新 `data-pvf/greedGrid.ts` + pvfCatalog）

- `decodeGreedDoorGrid(mazeW, mazeH, greedStr): GreedDecodeResult`（`doorGrid`、`warnings`、`diagnostics`、`invalidCells`、`totalCells`、`invalidCount`）与 `greedCharToMask(ch)`（A..P→0..15 valid；其它/缺失→0 invalid）。**数值语义不变**：每格 2 字符、`(y*mazeW+x)*2` 取首字符、A..P→charCode-65、非法/缺失→0。
- 新增告警：始终一条 provisional 总告警 `[map.greed] [greed] 门掩码解码 A..P→0..15…为代码推断…（t65/B-18 provisional；登记 ext:map.greedDoorMask）`；有非法/缺失时加一条汇总 `[map.greed] [greed] 共 N 格非法/缺失（缺失 a、非法字符 b；前 8 例…）→ 按 0 解码（t65/B-18：不再静默；provisional 回退；登记 ext:map.greedUnknownCode）`；逐格诊断 `pvf.greed.invalidChar` / `pvf.greed.missingCell`（key `x,y`，最多 50 条，level warn）→ `pvfCatalog.recordDiagnostics('greed', …)` 进 `dataDiagnostics`。
- `pvfCatalog.loadDungeonDef` 改用 `decodeGreedDoorGrid`，并在返回的 `PvfDungeonDef` 新增可选 **`warnings?: string[]`**（始终含 provisional 总告警）。**t66 应在加载/进入副本时 `for (const w of def.warnings ?? []) warnOnce('greed:'+w, w)`**（当前引擎未消费该字段，仅 dataDiagnostics；如实记为待接）。
- `PROVISIONAL_FALLBACKS` 登记：`ext:map.greedDoorMask`（0）、`ext:map.greedUnknownCode`（0）。测试：A..P 映射、2×2 行优先、非法/缺失/@ 诊断+汇总告警、`PvfCatalog.loadDungeonDef` 真实代理（见 §14.10）。

### 14.9 B-19 `.mob` 缺省/下限外置（新 `data-pvf/mobDefaults.ts` + pvfCatalog）

- `resolveMobDefaults(parsed: { width?; weight?; hitRecovery?; moveSpeed?; attackDelayMs?; sight? }): { values; sources: {field: 'pvf'|'default'|'clamped'}; warnings; fallbackUsed; diagnostics }`——数值与旧 `pvfCatalog` 完全一致：truthy 有限 → `max(min, raw)`；否则 → 缺省；缺省 36/45000/500/300/1500/300、下限 20/15000/100/80/400/120。
- 缺字段 → `resolveCoef(defaultKey, undefined, …)`（标准回退告警 + fallbackUsed）+ 字段名告警 `[mob.defaults] .mob 字段 [tag]（field）缺失/非法（raw）→ 使用缺省 N（t65/B-19…）` + 诊断 `pvf.mob.default`；越界 → `resolveCoef(minKey, …)` + `[mob.defaults] … 原值 X < 下限 M → 夹到 M（t65/B-19…）` + 诊断 `pvf.mob.clamped`；正常 → 原值、无告警无登记。
- 新登记键（仅追加）：`ext:mob.width.default`(36)/`.min`(20)、`ext:mob.weight.default`(45000)/`.min`(15000)、`ext:mob.hitRecovery.min`(100)（缺省沿用既有 `ext:monster.hitRecovery.defaultHitRecovery`=500）、`ext:mob.moveSpeed.min`(80)（缺省沿用 `ext:monster.moveSpeed.missingDefault`=300）、`ext:mob.attackDelayMs.default`(1500)/`.min`(400)、`ext:mob.sight.default`(300)/`.min`(120)。
- `pvfCatalog.loadMonsterDef` 改用 `resolveMobDefaults`（width/weight/hitRecovery/moveSpeed/attackDelayMs/sight 六字段），诊断 `this.recordDiagnostics('mob:'+mp, md.diagnostics)`；返回的 `PvfMonsterDef` 新增可选 **`warnings?: string[]`**（仅在有缺省/越界时出现；正常 mob 无此字段）。**t66 在 `loadMonsterDef` 结果消费处 `for (const w of def.warnings ?? []) warnOnce('mobdefaults:'+w, w)`**（当前引擎未消费该字段；如实记为待接）。
- 测试：全缺 → 六值 + 12 条 warnings（6 标准 + 6 字段名）+ 登记；越界 → 下限 + 告警登记；正常无告警；0/NaN → 缺省（旧三目语义）。

### 14.10 t65 验证（2027-01-01，本地；t66/t67 并行期间快照）

- `cd web-client; npx tsc --noEmit` → exit 0；`npx tsc -p tests/data-pvf/tsconfig.json --noEmit` → exit 0。
- `node --test tests/data-pvf/*.test.ts` → **122/122 pass**（原 107 + 新增 `t65P1DataSemantics.test.ts` 15；`combatMonster.test.ts` 旧 A-04 断言按 A-06 更新：aniReach 由 `warnings.length===0` 改为告警+登记断言）。
- `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts` → **43/43 pass**（原 33 + 新增 `t65P1PhysicsSemantics.test.ts` 10）。
- `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t65P1DataSemantics.test.ts` → **5/5 pass**（新增）；`tests/battle/*.test.ts` 快照 **46/47**（唯一失败 `t66-p1-engine.test.ts` 为 t66 并行新增文件自身 `SyntaxError: Identifier 'assert' has already been declared`，非 t65 改动导致；t66 进行中，以其最终为准）。
- `npm run test:wasm` → exit 0（5 files / 1140 frames / 0 diff）；`npm run build -- --outDir %TEMP%\t65-dist-out --emptyOutDir` → exit 0（临时目录已删，tracked `dist` 未动）。
- t15 `verify-config-fallbacks.mjs` → **39/39 pass, 0 fail**，`fallback.unregistered-used-keys=[]`。
- `run-acceptance`（t66/t67 并行快照）：suites 14/15、tests 323/324；唯一失败 `tests/baseline` 13/14 = `dist-consistency`（tracked dist 仍是 t61/t62 产物 index-_b_dgPY4.js，当前源码构建出 index-Cvr8DftG.js；按约定 tracked dist 由 captain 统一重建 → 预期）。其余：acceptance 41/41、physics 43/43、data-pvf 122/122、protocol 61/61、protocol-ui 32/32、integration 11/11、wasm、临时 build 全过。运行 `run-acceptance` 时被其改写的 `scripts/acceptance/artifacts/*`（不在本任务写范围）已用运行前备份逐字节还原（SHA256 校验一致）。
- t58/t69 门禁 `scan-unverified-semantics.mjs`（t67 尚未收窄）：**baseline（开工）** blockers 0 / warnings 15（dungeonEngine 11 = 8 import type 误报 + 3 R4 yScale/moveStopDx；combat 1、monsterAi 2、battleTiming 1——均 import type 行）；**after** blockers 0 / warnings 25：dungeonEngine 8（t66 修掉 3 条 R4 direct-read）、battleTiming 1、combat 1、monsterAi 2（均为既有 `import type` 行误报，未新增）；新增命中 `stackableParser.ts` 9（6×map.type + 2×atk.active_status + 1×stk.usable_period）、`stackableLoader.ts` 2（map.type）、`consumableEffect.ts` 2（stk.usable_period）——来自 t69 扩充证据表（140 条，16:38 更新）对既有文件的扫描，非本次改动引入；`greedGrid.ts`/`mobDefaults.ts` 无 warning。新回退键全部在 `PROVISIONAL_FALLBACKS` 登记（t15 未登记键=[]）。证据：`docs/verify/line-b/t65-gate-before.json`、`t65-gate-after.json`、`t65-verify-config-fallbacks.json`、`t65-run-acceptance.json/.log`；验证报告 `docs/verify/line-b/t65-p1-data-semantics.md`。

### 14.11 遗留项（如实）

- **门禁脚本并行状态**：完成时（约 17:00）`scripts/audit/scan-unverified-semantics.mjs`（16:55:07，t67 正收窄 import 误报的中间态）在 `scanProvisionalFallbacks` L335 崩溃（`TypeError: Cannot read properties of undefined (reading 'includes')` —— `stripSource` 已改为返回 `{codeAll,codeNoStr,codeClean,inImport}` 对象但该处仍按数组 `code[ln]` 使用）；非 t65 文件导致、未改 `scripts/audit`。最后有效快照 16:54:18（warnings 25 / blockers 0）已作为 `docs/verify/line-b/t65-gate-after.json`；请 t67 修复后复跑取最终数字。
- 以上所有 provisional 语义仍待 t4 动态校准/静态复核（A-05 命中时点=首个 0x0F 帧起点、A-06 帧框远端→reach、A-08 列语义/单位、A-09 2 值=1 级/满级、B-02/B-03 lineA 值、B-09 近战 Y 容差 42、B-10 fallback 帧窗 2..5、B-18 greed 门掩码、B-19 缺省/下限）——本次只做显式标定 + 告警 + 登记，不改数值/语义。
- 数据侧已输出但**引擎尚未消费**（t66，非 t65 范围）：`PvfDungeonDef.warnings`（greed）、`PvfMonsterDef.warnings`（mob defaults）、`collectLineAProvisionalItems(profile)`（逐项清单，供运行时 warnOnce）、`resolveMeleeYTolerance`（dungeonEngine L4426 仍用旧签名，只得到默认 42 且外部不可见告警）、`decision.moveYScale/moveStopDxPx/moveStopDyPx`（引擎意图块尚未切到 decision 值，t66 先做 resolveCoef 最小修复）。t66 完成后应接：
  - `for (const w of def.warnings ?? []) this.warnOnce('greed:' + w, w)`（loadDungeonDef 后）；
  - `for (const w of mobDef.warnings ?? []) this.warnOnce('mobdefaults:' + w, w)`（loadMonsterDef 后）；
  - `for (const it of this.profile.lineAProvisional ?? collectLineAProvisionalItems(this.profile)) this.warnOnce('lineA:' + it.key + ':' + it.name, it.warning)`；
  - 近战 Y：`const tol = resolveMeleeYTolerance({ profile: this.versionProfile, warnings: … }); meleeAttackYHalfDepth({ boxHalfH, targetHalfH }, { profile: this.versionProfile, warnings: … })` 并把 warnings 经 warnOnce 输出；或直接用 `decision.moveYScale` 等。
- t66 的 `tests/battle/t66-p1-engine.test.ts` 当前 SyntaxError（重复 `assert` 声明）与 t65 无关，t66 自行修复；t66 完成后应把 `tests/battle/t55-monster.test.ts` 等并行断言同步。
- tracked `dist` 未由本任务重建（按约定）；`tests/baseline` dist-consistency 在 captain 统一重建后应恢复 14/14。

## 15. t73（用户实机反馈「怪物移动速度/行为异常」）：moveSpeed 回退旧 Web 显式包络 + 步进限幅 + 出生越界防瞬移 —— 2027-01-01

背景：t48 起 `.mob [move speed]` 按 `moveSpeed × monster.moveSpeed.toPxPerSec`（A12 unverified/null → 回退 1.0）直消费 px/s，而 t3 §5.2/U4 未定位 EXE 是否缩放（t56 `mob.move_speed`=unverified）→ goblin 300 px/s（旧 Web 包络 ≈69.23 的 4.3 倍、玩家行走 143 的 2.1 倍）、foreman 800、最高 2000；t71 进房 <0.34s 贴身。t48/t65 仅告警/登记仍把未实证当行为。t73 回滚为**旧 Web 显式 provisional 包络**并修复步进越过玩家（facing 抖动）与出生点在 walkRect 外首步被拉回边界（瞬移感）。**PC 真实速度换算仍待实证**（建议 reverse-ai/录屏专项校准；校准后只改 profile `monster.moveSpeed.toPxPerSec` 为 verified 数值或替换 legacy 键，不改逻辑）。

- `monsterAi.ts` `resolveMonsterProgression`（L187-252）：默认走 `perTickPx = clamp(moveSpeed/260, 0.85, 2.1)`（旧 60Hz tick）× `tickHz`（`profile.engine.tickHz` 或 60）→ `moveSpeedPxPerSec`；返回值新增可选 `moveSpeedMode?: 'legacy-envelope-fallback'|'profile-toPxPerSec'|'non-positive-zero'`、`moveSpeedPerTickPx?`。**goblin 300→69.230769 px/s；800/2000→126（封顶）；1→51（下限）；`moveSpeed<=0`→0（固定/不可移动，不移动；旧 0.85 下限抬起旧 bug 一并修）；缺 speed→回退 300 再经包络→69.23**。仅当 `profile.monster.moveSpeed.toPxPerSec` 为 **verified/provisional 且 value 为数值** 才走 `moveSpeed×value px/s`（provisional 告警 + `fallbackUsed.push('monster.moveSpeed.toPxPerSec')`；verified 不告警；unverified 即使带 value 仍 legacy）。t73 告警明确「`.mob [move speed]=N 直接按 px/s 未实证（t3 §5.2 U4；t56 mob.move_speed=unverified）→ 回退旧 Web clamp(moveSpeed/260, 0.85, 2.1) px/tick（provisional；perTickPx、tickHz → px/s；登记 legacy 4 键）」。
- `combat.ts` `PROVISIONAL_FALLBACKS` 仅追加：`ext:monster.moveSpeed.legacyPerTickDivisor=260`、`legacyPerTickMin=0.85`、`legacyPerTickMax=2.1`（旧 Web 现状、非 PC 实证 note/source）、`ext:monster.moveSpeed.legacyEnvelope`(0，非数值登记)、`ext:monster.moveSpeed.zeroNoMove`(0，非数值登记)；`monster.moveSpeed.toPxPerSec` 保留 value=1.0 仅作 profile 覆盖缺省，note 更新为 t73 语义。
- 步进限幅（`monsterAi.ts` 新纯函数 `clampMonsterChaseStep(toTarget, stepPx, stopPx)` L447-457 + `decideMonsterAction` move 分支 L650-651）：`dx = sign × min(stepPx, max(0, |dxToTarget|-moveStopDxPx))`、`dy = sign × min(stepPx×yScale, max(0, |dyToTarget|-moveStopDyPx))`——不再 `sign×stepPx` 越过玩家到另一侧（消除 facing 每 tick 翻转/来回抖动）；停步阈值 12/6 语义不变。`stepPx = prog.moveSpeedPxPerSec × dtMs/1000`。
- 出生越界防瞬移（`monsterAi.ts` 新纯函数 `clampMonsterMoveToWalkRect(cur, delta, rect, halfW=18, halfH=8)` L411-443；`dungeonEngine.ts` L4953 最小接线，import L26）：按轴独立——当前该轴在 walkRect 内/边界 → 正常钳制（旧行为一致）；当前在界外（`.map` 原坐标保留，t49 C-03）→ **不拉回边界**，仅允许朝界内移动（超大步长不越过另一侧）、朝界外不动、delta=0 保持原坐标。`dungeonEngine` 旧 `m.x = clamp(...nx)`/`m.y = clamp(...ny)` 已替换为调用该函数（仅此 1 处；dungeonEngine 原 t66 所有，t73 根因 4 授权处理）；t49 `t49mobout` 告警与 A-14（撤销 think/dest 节拍）/B-01 语义保留。
- 测试：新增 `tests/data-pvf/t73MoveSpeed.test.ts`（9 项：速度回退/0 值/profile 覆盖；clampMonsterChaseStep；X/Y 从 13/33/62px 逐 tick 限幅（300/800/2000）停在 12/6 阈值、facing 不翻转；walkRect 界内钳制/出生越界不拉回；源码锚点含 A-14 未回退）。更新旧断言：`combatMonster.test.ts`（300→69.23、900→126、dx/dy、缺省 300→69.23、fallbackUsed 改 legacy 键）、`t65P1DataSemantics.test.ts` B-01 位移期望、`tests/battle/t55-monster.test.ts` T55-FIXED-MOVES/T55-MOVE-SPEED（改名 T73-MOVE-SPEED，40/12 tick 位移改 46.15/13.846px）+ 新增 T73-SPAWN-OUTSIDE、`tests/battle/t66-p1-engine.test.ts` T66-B01 的 dy 期望（改 stepPx73=1.153846×0.5）、`scripts/line-b/verify-config-fallbacks.mjs` 4 条旧速度期望（`monster.speed-not-legacy-260` → `monster.speed-t73-legacy-envelope`；check 数仍 39）。
- 验证（cwd=web-client，2027-01-01 19:45–20:05 快照）：`npx tsc --noEmit` exit 0；`npx tsc -p tests/data-pvf/tsconfig.json --noEmit` exit 0；`tests/data-pvf` **131/131**（原 122+9）；`tests/physics` **43/43**；`tests/battle` **56/56**（原 55+1）；`npm run test:wasm` 5 files/1140 frames/0 diff；临时 outDir build exit 0（tracked dist 未动）；t15 `verify-config-fallbacks` **39/39 pass**（`fallback.unregistered-used-keys=[]`）；`run-acceptance` **14/16 suites、330/333 tests**：`tests/acceptance` 39/41（仅旧速度期望 `AI-01/AI-02/PVF-08` 与 `AI-06` 失败，`tests/acceptance` 不在 t73 写范围，待 test-engineer/captain 按 t73 同步）+ `tests/baseline` 13/14 dist-consistency（预期，待 captain 重建 tracked dist）；其余全过（含未实证语义防复发门禁 exit 0）；运行期间 `scripts/acceptance/artifacts` 改写已备份还原。门禁 `scan-unverified-semantics.mjs`：before `{blockers:0,warnings:0,infos:18}` → after `{blockers:0,warnings:0,infos:23}`（新增 5 条 `INFO-fallback-key-not-in-evidence`：t73 新回退键未在 evidence 表逐键登记；**无 warning/blocker**，建议 captain 安排补登记）；`--strict` exit 0；`--demo t49` exit 2（反例回归保持）。
- 证据/报告：`docs/verify/line-b/t73-move-speed-rollback.md`、`t73-gate-before.json`、`t73-gate-after.json`、`t73-verify-config-fallbacks.json`、`t73-run-acceptance.json/.log`。
- 遗留：PC 真实速度换算待实证（t73 为旧 Web 显式 provisional 包络，非 PC 事实）；`tests/acceptance/data-acceptance.test.ts` 旧期望（L180/185/225-227：300/900/-30/19.5/300）待同步；tracked dist 待 captain 统一重建；`dungeonEngine.ts` L4953 的 t73 clamp 调用在 t66 文件内（若后续 t66 再改该段须保留）。
- **t78（round-6 R6-02..06 小修，不改速度/步进语义）**：R6-02 `t73MoveSpeed.test.ts` X 轴 `stepPx` 改 `perTick(speed)*60*(DT/1000)`（=perTick；旧 `*DT` ≈19.23 放宽 16.67 倍）+ 首步 `min(stepPx, dist-12)` 精确断言（goblin 1.153846、800/2000→2.1；Y 轴首步 `min(stepY, dist-6)`）；R6-03 `monsterAi.ts` 文件头注释更新为 t73 语义、`describeMonsterSpeedSource` 标 `@deprecated`（无生产调用者，仅兼容保留；新代码读 `moveSpeedMode`）；R6-04 tickHz 口径注释（A12=60 与 main.ts 固定 60Hz 一致；非 60 时 moveSpeedPxPerSec 是相对 60Hz 加速系数/两义，需另行适配；`profile.engine.tickHz` 有限正数且≠60 时追加说明性 warning `[monster.moveSpeed] t78/R6-04`，不改行为/不新增回退登记；测试 tickHz=30/60 断言）；R6-05 界外「朝外不动」设计语义写入 `clampMonsterMoveToWalkRect` 注释与 t73 报告（非卡死：玩家进入界内或到怪内侧后可走；x=10 每 tick+1.153846 第 21 tick 进 34）；R6-06 测试 `perTick` helper 改读 `PROVISIONAL_FALLBACKS` legacyPerTickDivisor/Min/Max（仍保留 69.230769/126/51/0 显式断言）。验证：tsc 0、tests tsconfig 0、data-pvf 131/131、physics 43/43、battle 56/56、wasm 5/1140/0、run-acceptance 快照、门禁 blockers 0/warnings 0/infos 23（R6-01 由 reverse-ai/t74 补证据表 5 键后回落 18）。

## 16. t79 数据层全盘审计明确缺陷修复（SA2-01 零速被吞 / SA2-14 0 值被吞 / SA2-04 冷却自造 clamp）—— 2027-01-01

依据 `docs/audit/self-audit-2.json`（t75 web-auditor 20:17）。写范围限定 `src/data-pvf/{mobDefaults.ts,combat.ts}`、`tests/data-pvf/**`、`tests/battle/**`、`docs/verify/line-b/**`、本文件；**未改** `dungeonEngine.ts`/`main.ts`/`monsterAi.ts`（t80 by web-engineer-1）、`tests/acceptance`、`scripts/acceptance`、`scripts/audit`、Java、`game-files`、tracked `dist`。**不新增 `PROVISIONAL_FALLBACKS` 键**。报告：`docs/verify/line-b/t79-data-fixes.md`；证据：`t79-gate-before.json`、`t79-gate-after.json`、`t79-run-acceptance.json/.log`、`t79-verify-config-fallbacks.json`。

- **SA2-01（blocker）`mobDefaults.ts`**：根因 `truthy = typeof raw==='number' && !isNaN && raw!==0` 把 `.mob [move speed]=0`（真实数据 59 只：chiefmong、skintakeoff、`chn_event_dg_*_treasure_box` 等）当缺失 → `ext:monster.moveSpeed.missingDefault=300` → 经 t73 legacy 包络 ≈69.23 px/s，t73 `resolveMonsterProgression` 的 `speedRaw<=0 → 0 / 'non-positive-zero' / zeroNoMove` 分支从真实数据不可达。修复：`MobDefaultFieldSpec.zeroIsValue?: boolean`，`MOB_DEFAULT_SPECS` 仅 `moveSpeed` 标 true（L42/L50）；`resolveMobDefaults`（L86 起）对 `moveSpeed` 有限数且 `<=0`（0/负值）→ **保留原值**，`values.moveSpeed===raw`、`sources.moveSpeed==='pvf'`（显式零速原值，不是 default/clamped），**不**走缺省 300、**不**走下限 80、**不**告警/不登记，仅 info 诊断 `pvf.mob.zeroMoveSpeedKept`（pvfCatalog.recordDiagnostics 只收 warn → 不进 dataDiagnostics）；`truthy` 收紧为 `isFiniteNum && raw!==0`（undefined/NaN/Infinity → 缺省 300 + 告警 + 登记）。调用链只读核实（无需改）：`mobParser.ts:199-203` 0 原样 → `pvfCatalog.ts:3028-3046` `md.values.moveSpeed` 原样 → `dungeonEngine.ts:5022-5026` `monsterCapsOf` 原样 `moveSpeed: def.moveSpeed` → `monsterAi.ts resolveMonsterProgression` `speedRaw<=0 → 0` + `zeroNoMove` 告警/登记。行为：真实 0 速怪 `moveSpeedPxPerSec=0`、`moveSpeedMode='non-positive-zero'`、30 tick 不移动；正常 300 怪仍 legacy 包络（不受影响）。
- **SA2-14（medium）`mobDefaults.ts`（仅 hitRecovery 等五字段；attackSpeed 不改）**：`attackSpeed=0`（22 只）不经 mobDefaults，`monsterAi.ts` 的 `attackSpeedRaw<=0 → missingPermille 1000` 现有告警「缺/非法 [attack speed]」未区分显式 0 → t79 **不改 monsterAi**（t80 范围），报告列待校准/后续；`hitRecovery=0`（17 只）与 width/weight/attackDelayMs/sight 显式 0 仍按旧 Web truthy 当缺失（**值保留旧缺省** 500/36/45000/1500/300，0 语义无实证不臆断），但**不再静默**：告警文案改为「原值显式 0 → 旧 Web truthy 语义当作缺失 → 使用缺省 N（t79/SA2-14 待校准；登记键…）」并额外输出 `pvf.mob.zeroAsMissing`（warn，`key=field`）诊断；原 `pvf.mob.default` 诊断保留。非 0 越界 clamp 不误报；undefined 不算显式 0。
- **SA2-04（high）`combat.ts`**：根因 `resolveCooldown` 无条件 `resolveCoef('combat.cooldown.clampMinMs'/'clampMaxMs')`（ch12 profile 两键 unverified/null → 回退表 700/25000）并 `Math.min(hi, Math.max(lo, cd))`——自造 clamp 改写 PVF `[cool time]` 真值（真实数据 600 值/300 技能：中位 20000、p75 40000、p90 60000、max 200000；119/300 技能有 >25000 被截断如 lightningdragon 45000、jumppowerup `[25000,105000]`；4 个 <700 被抬 700）。口径（D-14/t57 B-04/t2 §3.3，`docs/audit/pvf-semantics-evidence.md` L224/L443-444/L532-533）：全局 clamp 700/25000 是自造回退，PC 是否有全局冷却钳制未定位，「未实证；不得当事实」。修复：默认**不钳制**（仅 `Math.max(0, Math.round(cd))`）；`ResolveCooldownArgs.useLegacyClampFallback?: boolean`（默认 false）；`ResolveCooldownResult` 新增 `clampApplied?: 'none'|'min'|'max'`、`clampSource?: 'none'|'profile'|'legacy-fallback'`；`usableClamp(coef)` = verified/provisional 且 value 有限数——仅此时按 profile 值夹（`clampSource='profile'`；provisional 侧额外告警 + `fallbackUsed.push`，verified 不告警不登记；`lo>hi` 交换）；显式 `useLegacyClampFallback=true` → 固定走回退表 700/25000（`resolveCoef(..., undefined, …)` 告警 + 登记，`clampSource='legacy-fallback'`，不读 profile 值）；**真正被夹紧时**输出 `[combat.cooldown.clamp] 冷却 Xms 超出 <旧 Web 显式回退|profile verified/provisional 冷却钳制> <下限|上限> Bms → 夹为 Yms（t79/SA2-04：默认不钳制 PVF [cool time] 真值；登记键 …）`；未夹紧无该告警。缺 `[cool time]` 仍 2400 + `ext:combat.cooldown.defaultMs` 告警/登记；A-09 两值插值、武器冷却倍率、指令优势（4356）不变。回退表 `combat.cooldown.clampMinMs`/`clampMaxMs` 数值保留 700/25000、note 改为「t79/SA2-04 默认不消费…仅显式 useLegacyClampFallback=true 或 profile verified/provisional 数值时用」（L32-33）。`dungeonEngine.ts:2414` 调用点不传该参数 → 默认不钳制，`cdRes.cooldownMs` 直接进 `skillCooldownsMs`（未改 dungeonEngine）。
- **行为变化样本**：`[100,100]` 700→**100**；`[40000,40000]` 25000→**40000**；`[45000,45000]`→**45000**；`[200000,200000]`→**200000**；`jumppowerup [25000,105000]` maxLevel 20 lv1→**25000**、lv10→**62895**（`25000+80000×9/19=62894.736…`）、lv20→**105000**；`summonsandorex [50000,50000]`→**50000**；`moonlightslash [4000,4000]`（`[dungeon]` 块）/`upperslash [2000,2000]` 不变；2000/6000/4356/2400 不变；legacy=true 时 `[100,100]→700`（min、legacy-fallback）、`[40000,40000]→25000`（max）；profile verified `1000/50000` → 500→**1000**、60000→**50000**、40000 不夹（无 clamp 告警、不登记）；profile provisional `clampMinMs=900` → 100→**900** + provisional 告警 + 登记；unverified 带数值不采用（100 保持 100）。
- **测试**：新增 `tests/data-pvf/t79DataFixes.test.ts`（18 项：SA2-01/14/04 纯函数 + 真实夹具）；新增 `tests/battle/t79ZeroSpeed.test.ts`（5 项：**真实 `PvfCatalog` 路径** fake ResourceManager + 真实 `chiefmong`/`skintakeoff` `.mob` 夹具：loadMonsterDef.moveSpeed=0 →（monsterCapsOf 同形映射）→ 0 速/zeroNoMove，0 速怪 decide 30 tick 不动，正常 300 对照仍追近，SA2-14 `[hit recovery] 0` → 500 + 告警 + dataDiagnostics `pvf.mob.zeroAsMissing`）；更新 `combatMonster.test.ts` L179-214 冷却旧断言（test 名改 t79 语义；`one.fallbackUsed` 不含 clampMinMs/clampMaxMs + clampApplied/clampSource 'none' + 无 clamp 告警；`[100,100]`→100、`[40000,40000]`→40000、新增 45000/200000；其余插值 6000/adv 4356/missing 2400 保持）。新增真实夹具 `tests/data-pvf/fixtures/{chiefmong.mob.txt,skintakeoff.mob.txt}`（`tools/pvf_reader.py` 从 `game-files/ch12/Script.pvf` 解密导出，CP949→UTF-8、LF；PVF 条目 6275B/622B）+ `fixtures/README.md` 登记。旧断言仍通过：t65P1DataSemantics B-19（全缺 12 告警/6 字段告警/10 条 t65/B-19；越界 clamp；`{width:0,weight:NaN,hitRecovery:19,moveSpeed:80,…}` → 36/45000/100/80/401/121）、A-09 冷却（6000/2000/4000）、t73MoveSpeed 9/9、t15 `verify-config-fallbacks` 39/39。
- **验证**（cwd=web-client，20:37–20:53 快照）：`npx tsc --noEmit` exit 0；`npx tsc -p tests/data-pvf/tsconfig.json --noEmit` exit 0；`tests/data-pvf` **149/149**（原 131+18；20:44 与 20:52 两次单跑均过）；`tests/physics` **43/43**；`tests/battle` **61/61**（原 56+5）；`npm run test:wasm` 5/1140/0 diff；临时 outDir build exit 0（tracked dist 未动）；t15 verify **39/39**；门禁（当前 20:52 脚本）default `{blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:907,commentMagic:400,ignoredHits:455}`、`--strict` exit 0、`--demo t49` exit 2。`run-acceptance`（20:50 快照，并用任务 t80 进行中）**12/16 suites、341/351**：`tests/acceptance` 39/41（`SKILL-04/10` = L145/147/148 旧冷却断言待同步，`tests/acceptance` 不在 t79 写范围；`AI-06` L303 = t80 并行 `monsterAi.ts` attackSpeed 改动，非 t79）、`tests/data-pvf` 142/149（t48/t55 attackSpeed 时序旧期望因 t80 20:47 改 `monsterAi.ts` 的进行中瞬间；20:52 单跑恢复 149/149）、`tests/baseline` 13/14 dist-consistency（预期，tracked dist 待 captain 重建）、`unverified-semantics-gate` exit 1（G1/G2 过、G3 自检 14/16 来自并行 20:42–20:50 的 `scripts/audit` 改动，不在 t79 写范围）；其余 12 stage 全过。artifacts 已备份还原（哈希 0 差异）。
- **门禁 before/after 口径**：before（20:31）`infos 18` → after（20:52）`infos 50`，键级 diff：`INFO-fallback-key-not-in-evidence` 16→47（+31：`ext:physics.lineA.*` 16、`ext:lineA.playerAttack*` 3、`ext:map.greed*` 2、`ext:mob.*` 10 —— 均为既有键/其它任务键，**t79 未新增任何 `PROVISIONAL_FALLBACKS` 键**）+ 新增 `INFO-source-files-not-in-scan-list` 1 条（45 个源文件未纳入扫描清单）；增长源于并行任务 20:42–20:50 的 `web-client/scripts/audit/scan-unverified-semantics.mjs` 改动、20:25 新增 `scan-scope.mjs`（R5-04 盲区清单）与证据表/扫描范围调整，以及 t80 20:38–20:47 改 `main.ts`/`dungeonEngine.ts`/`monsterAi.ts`；t79 源码改动只在 mobDefaults/combat 的文案、类型、诊断，未新增回退键、未新增 warning/blocker。`--strict` 仍 exit 0。
- **遗留/待校准**：PC 全局冷却钳制语义仍未实证（默认不钳制；需 profile verified/provisional 数值启用，或显式 `useLegacyClampFallback:true` 告警+登记；回退表 700/25000 值保留供校验）；SA2-14 `attackSpeed=0`（22 只）在 `monsterAi.ts` 未区分显式 0/缺失（t80 范围；建议后续文案区分并评估 0 语义），`hitRecovery=0`（17 只）/width/weight/attackDelayMs/sight 显式 0 仍旧缺省（仅加强告警+`pvf.mob.zeroAsMissing`），moveSpeed 正但 <80 仍夹 80（旧下限保留待校准）；`tests/acceptance/data-acceptance.test.ts` L145/147/148 旧冷却断言待 sync；tracked dist 待 captain 重建（重建后 dist-consistency 应 14/14）；`run-acceptance` 快照期瞬时失败由并行 t80/audit 改动引起，非 t79。
- **t76 新门禁复跑（21:02–21:08 快照，architect 通知）**：`web-client/scripts/audit/scan-behavior-drift.mjs`（R9 行为漂移 + R10 量级）default **exit 0**、summary `{blockers:0,warnings:0,infos:0,models:1}`；`--strict` exit 0；`--demo t48` **exit 2**（R9-behavior-drift，993/1052=94.4% 漂移、ratio 1.96..15.87）反例回归保持。`monster.moveSpeed` 模型：样本 1052、当前/旧参考 px/s min/median/max 均为 51/126/126、比值范围 1..1、`driftSamples=0`、`zeroLiftSamples=0`（0 速经真实 `resolveMobDefaults→resolveMonsterProgression` 管线未被抬起 → **t79/SA2-01 修复被新门禁验证 PASS**）、`overDashSamples=0`、`stepOverStopSamples=0`、`maxStepPerTickPx=2.1 ≤ stopDx 12`、`clampPresent=true`、`tickHz=60`、legacy 260/0.85/2.1、walk 143/dash 286；R10 量级 8 项探针 outOfRange=0（冷却 range [0,200000] 含真实 max 200000，与 t79 不截断 25000 一致）。主门禁 default **exit 0**、`{blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:912,commentMagic:405,ignoredHits:457}`、`coverage={discovered:59,scanned:14,missing:45}`；`--strict` exit 0；`--all-src` exit 0、`coverage={59,59,0}`；自检 `scan-unverified-semantics.test.mjs` **16/16**（原 11 + t76 新增 5）。t79 无新增回退键/无 blocker/warning；codeMagic +5 来自并行任务 21:00 改 dungeonEngine.ts。证据：`docs/verify/line-b/t79-behavior-drift-report.json`、`t79-behavior-drift-summary.txt`、`t79-gate-after-t76.json`、`t79-gate-all-src.json`；报告 §7。

## 17. t80 引擎层审计修复（SA2-02 attackSpeed ÷ scale 回退；另 SA2-05/06/07 见 `line-a-physics.md` §20 与 `docs/verify/line-a/t80-engine-audit.md`）—— 2027-01-01

- **SA2-02（monsterAi.ts，仅 attackSpeed 缩放相关）**：`decideMonsterAction` 默认 `legacy` — **不再 **÷ attackSpeedScale**：`scaleMs(base)=max(1,round(base))`、冷却 `attackDelayMs×(jMin+draw×jRange)` 不除 scale；`attackSpeedScale` 仅诊断输出（0.4/1/2）。显式 opt-in `profile.monster.attackSpeed.scalePolicy='divide'` → 恢复旧 ÷scale（provisional）并告警。每决策告警 `[monster.attackSpeed] t80/SA2-02：…` + `fallbackUsed.push('ext:monster.attackSpeed.scalePolicy')`；新增诊断字段 `attackSpeedScalePolicy`、`attackSpeedScaleApplied`。
- **行为变化**：goblin 400 → windup 550→220、total 1300→520、冷却基数 3750→1500（×0.925=1387.5）；`.ani` 240/520（600/1300 仅 opt-in divide）；botticelli 1000 不变；permilleBase=500 变体 legacy 仍 220/520。依据：t3 §3.1 只证 `[attack speed] 1000=100%` 单位，t48 的「时长/冷却 ÷scale」公式未实证（t48 注释自认 PC EXE 公式未定位；真实 attackSpeed 中位 750，740/1052 只 <1000）。
- **旧断言同步**：`tests/data-pvf/{combatMonster,t48CombatData,t55AttackAni}.test.ts` 与 `tests/battle/t55-monster.test.ts`（T55-ATTACK-ANI、T55-ATTACK-ANI-ENGINE）改为 legacy 预期并补 divide opt-in；清单见 `docs/verify/line-a/t80-engine-audit.md` §6。**未改**：`tests/acceptance/data-acceptance.test.ts` AI-06（t43 范围，失配待 test-engineer/captain 同步）；SKILL-04/10 失配来自 t79 SA2-04（冷却默认不 clamp），非 t80。
- **验证（t80 21:0x，t79 合流后）**：tsc 0；battle 68/68；data-pvf 149/149；physics 33/33（run-acceptance 43/43）；integration 11/11；wasm 5/1140/0；临时 build 0；主门禁默认/`--strict` exit 0（blockers 0/warnings 0/infos 50）；行为门禁默认/`--strict` exit 0（moveSpeed stats drift 0 / ratioRange 1..1 / sanity 8 项 outOfRange 0）、`--demo t48` exit 2；自检 16/16；run-acceptance 14/16（348/351）。
- **遗留**：PC 真实 `[attack speed]` 换算/公式仍未实证（默认回退旧 Web 显式基线，calibrate 后只改 profile/回退表）；`wiring-audit` AI-08（resolveMonsterHitstunMs）现 observed（pendingUnexpectedlyFixed，脚本不失败，待 t43 同步）；tracked dist 未重建（captain）。
## 18. t84 round-7 数据层/配置（F7 attackSpeed.scalePolicy 落点；F6 clampSource 语义）—— 2027-01-01

（对应 t81 round-7 复审 `docs/review/battle-feel/round-7.md`；web-engineer-1 的 t83 负责引擎 F1/F5，t84 负责 profile/类型侧；报告 `docs/verify/line-b/t84-policy-fields.md`。）

- **F7（low）**：`types.ts` `MonsterAttackSpeedCoefs` 新增 `scalePolicy?: 'legacy' | 'divide'`（L168；JSDoc：'legacy' 默认 = 不 ÷ attackSpeedScale，A12 基线显式写 'legacy'；'divide' 仅显式 opt-in 旧 ÷scale，provisional）。A12 基线 `profiles.ts` L207、`src/data/profiles/ch12.profile.json` L111、`core/sim/profiles/ch12.profile.json`、`docs/design/examples/a12-baseline.profile.json` 三份字节一致均加 `monster.attackSpeed.scalePolicy: "legacy"`；`src/data/profileData.ts` 重新生成（`node tools/gen-profile-data.mjs`，L208）。schema 同步：`docs/design/schemas/version-profile.schema.json` 与 `src/data-pvf/schema.ts` L405 `attackSpeed.properties.scalePolicy` enum `["legacy","divide"]`（否则 `additionalProperties:false` 会让 validateVersionProfile(A12) 报「不允许的字段」；schema.ts 与 schema.json 逐字段一致由 t15 强制）。消费路径只读核对未改：`monsterAi.ts` L522-523 `scalePolicyRaw === 'divide' ? 'divide' : 'legacy'`（A12 显式 legacy 行为不变）。测试 `tests/data-pvf/t84PolicyFields.test.ts`：A12_BASELINE_PROFILE/三份 JSON/CH12_PROFILE 均 legacy；validateVersionProfile(A12).ok=true 且反例 'bogus' 报枚举错误；`decideMonsterAction` 用 A12_BASELINE_PROFILE（goblin attackSpeed 400）→ `attackSpeedScalePolicy='legacy'`、`attackSpeedScaleApplied=false`、`attackSpeedScale=0.4`；JSON 把 scalePolicy 改 'divide' → policy 'divide'、applied true、登记 `ext:monster.attackSpeed.scalePolicy` + 告警。
- **F6（low）**：`combat.ts` `resolveCooldown`：`clampSource` JSDoc（L536-543）改为「实际发生钳制时的来源」：仅 `clampApplied !== 'none'` 时为 'profile'/'legacy-fallback'，未夹紧恒 'none'；`fallbackUsed` 含 `combat.cooldown.clampMinMs/clampMaxMs` 只表示评估/消费了上下界（provisional 告警+登记，不代表实际夹紧）；legacy 分支注释 L596-597；L649-651 `if (clampApplied === 'none') clampSource = 'none'`。同步 `t79DataFixes.test.ts`：legacy 未夹紧 mid（L273-282）与 profile verified 未夹紧 none（L301-308）`clampSource` 断言由 'legacy-fallback'/'profile' 改 'none'；provisional 单侧未夹紧 b 新增 `clampSource==='none'`；实际夹紧（min/max）的 clampSource 断言保持；legacy 未夹紧仍登记两键（provisional）。
- **验证**（21:45–22:10 快照）：tsc 0；tests tsc 0；data-pvf **152/152**（149+3）；physics **47/47**（43+4）；battle **73/73**（68+5；t83 并行后）；wasm 5/1140/0；t15 verify **39/39**（含 profile.a12-builtin-equals-contract、schema.ts-equals-contract、validator.builtin-pass）；临时 outDir build 0；主门禁 default **exit 0** `{blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:913,commentMagic:419,ignoredHits:457}`、`--strict` exit 0、`--all-src` exit 0（无新增回退键）。run-acceptance（22:04–22:06，t83/t85 并行快照）14/17 suites、357/358：tests/acceptance **41/41**（旧冷却断言已由并行任务同步）、physics 47/47、data-pvf 152/152 均过；FAIL 仅 tests/baseline 13/14（dist-consistency，tracked dist 未重建，预期）、unverified-semantics-gate（G1/G2 过、G3 自检 13/16：3 条失败为 t85 并行中间态——`behavior-models.json` 21:57 已升 1.1 增补 attackSpeed/hitReaction/hitstun 模型而 `scan-behavior-drift.mjs` 仍 20:53 旧版 → TypeError reading 'divisor'）、behavior-drift-gate（A/B 同因 exit 1；C --all-src --strict 过）。artifacts 已备份还原（0 差异）。
- **遗留**：t85 更新 `scan-behavior-drift.mjs` 后复跑行为门禁（预期默认 0/0、--strict 0、--demo t48 exit 2）；tracked dist 待 captain 重建（baseline）；t80 文档 §4/CE-17 的「已修」表述由 web-engineer-1/test-engineer 更新；t86 reverse-ai 把策略键登记进证据表；t84 未改 dungeonEngine/main.ts/monsterAi.ts/scripts/audit/scripts/acceptance/tests/acceptance/matrix/Java/game-files/tracked dist。
- **t85 更新后复跑（22:12–22:19 最终快照）**：`scan-behavior-drift.mjs`（t85 22:09:54 更新，52273B）default **exit 0**（summary `{blockers:0,warnings:0,infos:0,models:4}`）、`--strict` exit 0、`--demo t48` exit 2（R9-behavior-drift 反例保持）；新模型均读取到 t84 默认字段：`monster.attackSpeed` profilePolicy `legacy`=expectedDefaultPolicy、drift 0/1052；`monster.hitReaction` profilePolicy `reaction`=expected、drift 0/2537、pushApplied 0；`monster.hitstun` profilePolicy `pc-evidence`=expected、drift 0/292、delay 199..199；`monster.moveSpeed` drift 0/1052、zeroLift 0、pipelineApplied true。门禁自检 `scan-unverified-semantics.test.mjs` **16/16**。`run-acceptance` 最终 **16/17 suites、357/358**（唯一 FAIL `tests/baseline` 13/14 dist-consistency，tracked dist 未重建，预期；`unverified-semantics-gate` PASS、`behavior-drift-gate` PASS、`tests/acceptance` 41/41、physics 47/47、data-pvf 152/152）；artifacts 还原 0 差异。证据 `docs/verify/line-b/t84-behavior-drift-report.json`、`t84-run-acceptance.json/.log`（最终快照）。
