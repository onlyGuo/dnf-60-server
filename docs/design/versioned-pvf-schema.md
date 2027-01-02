# 版本化 PVF / 引擎配置 Schema 与换 PVF 兼容方案

> 任务：t6（data-architect）→ **t33 rev2 扩展**（combat/monster 可选段、matched/mode 统一、hitstop 口径更正）。状态：设计稿 v2，2027-01-01。只产出设计与示例 schema/样例/校验器，不做 web-client / Java 源码实现（实现归 D2 / t13；A5 实测归 t23/t25）。
> 配套文件（全部在本目录下）：
> - [schemas/version-profile.schema.json](./schemas/version-profile.schema.json) —— profile 的 JSON Schema（draft 2020-12）
> - [examples/a12-baseline.profile.json](./examples/a12-baseline.profile.json) —— A12 基线 profile（实测值 + 67 条 provenance 证据；rev2 增 combat/monster 可选段）
> - [examples/a5-draft.profile.json](./examples/a5-draft.profile.json) —— A5/ch5 兼容草稿（未实测项为 null，不继承 A12 引擎常量；combat/monster 显式 null）
> - [examples/pvf-fields-a12.json](./examples/pvf-fields-a12.json) —— PVF 脚本字段「消费视图」（按扩展名：必填/可选/语义/缺失缺省）
> - [examples/fallback-policy.json](./examples/fallback-policy.json) —— 回退/漂移策略枚举、matched→mode 统一映射、provisional 回退登记与缺失回退矩阵
> - [examples/resolution-cases.json](./examples/resolution-cases.json) —— resolveProfile 的 matched→mode 回归样例（8 例）
> - [tools/validate-profile.mjs](./tools/validate-profile.mjs) —— 零依赖校验器（本机 node v24 可跑）

---

## 0. 结论摘要

1. **一个版本 = 一个 profile 文件**，以服务端 `client_versions.code`（`ch12` / `ch5` / 未来自定义 code）为主键。profile 分四层：`pvf`（PVF 数据字段与规则参数）、`engine`（DNF.exe 硬编码常量与公式参数）、`assets`（NPK/IMG/ANI/音频的容器格式与编码规则）、`authority`（服务端权威规则与协议常量），另有 `detect`（版本指纹）、`compat`（继承/回退/漂移策略）、`provenance`（逐项证据）。
2. **引擎常量与 PVF 数据必须分开**：行走 143/119/114/95 px/s、奔跑 286/238/136/114、重力 -1500 px/s²、反弹 -0.2、击退初速 800/400 等来自 `DNF.exe` 主代码段（IDA 实证），不随 PVF 变化；`[move speed]`/`[jump power]`/`[level info]`/`[hit recovery max]` 等来自 PVF 或服务端脚本。把它们混写在一个硬编码文件里，就是当前 web 端与 PC 不一致的根因。
3. **版本检测以服务端激活 code 为身份、以内容指纹为校验**：`client_versions.active` → `manifest.version` + `Script.pvf` 的 sha256/size/头字段 + 主程序 exe sha256 + `etc/etcparameter.etc` 的 `[script version]`。A12 实测：pvf sha256 `eae8983d…d652`、158,170,460 字节、205,111 条目、头 formatVersion 86826、exe sha256 `f8cb4d4e…5dbb9`、scriptVersion `20110217`。指纹不符不静默运行：按 `compat.driftPolicy` 决定继续（结构校验通过）或拒绝。
4. **换 PVF 不换主程序**（同一 `DNF.exe`，如私服改版 Script.pvf）：继承 `ch12` 的 engine/容器规则，仅新增 `client_versions` 行 + 新 profile（或对 A12 profile 走 `driftPolicy=accept-if-structure-ok` + 结构校验）。
5. **换主程序（A5/ch5）不得继承 A12 的引擎常量**：`engine` 必须重新逆向/实测；在实测前 `engine=null` + `fallbackPolicy=pvf-only`，禁止用 A12 的行走/重力/受击数值冒充 A5 事实。`compat.inheritable` 白名单只允许继承 PVF/资源容器格式与编码规则，`mustRevalidate` 列出必须重测的项，校验器强制两者不重叠。
6. **缺失回退分级**：字段级（`fallbackFrom: pvfDefault|engineDefault|server|null`）→ 资源级（空帧/静音/占位）→ 版本级（继承/漂移/拒绝）。引擎事实缺失宁可拒绝或降级告警，不回退到别的版本数值。
7. **校验可用**：`node docs/design/tools/validate-profile.mjs` → 两个 profile 均 PASS + resolution-cases 8/8 通过；5 个基线变异样例与 7 个 rev2 变异样例全部被拦截（§11）。
8. **rev2（t33）**：新增可选 `combat` / `monster` 段只承载版本化系数，每个系数是 `coef`/`coefRange`（`verified | provisional | unverified`）——只写有实证的；**暴击率/暴击倍率/背击/技能倍率/冷却钳制/怪物速度换算/HP 与伤害公式/硬直/攻击距离均未在 DNF.exe 定位**，A12 标 `unverified(value=null)`，web 现状硬编码只登记为 `provisionalFallbacks`，不得写成 PC 事实。统一 `matched: exact|drifted|compatible|unknown` 与 `mode: exact|drifted|compatible|pvf-only|rejected`，**取消 default**：`unknown → rejected`（不进入依赖引擎常量的玩法）；仅当命中 profile 且 `engine=null` 或 `fallbackPolicy=pvf-only` 才 `mode=pvf-only` 并告警。
9. **hitstop 口径更正（t2 确认、t1/t34 修正）**：A12 全量 `.atk` 无 `[hit stop]` 标签；`CAttackInfo+228` 是 `[human active status rate]` 不是顿帧；`web-client/tests/core.json` 的 `hitStop:60` 是 `extract_pack` 工具默认值。`engine.hit.hitstopScaleMs=333.0` 仅是受击硬直换算系数（`hitDelayMs = hitRecoveryRaw × 0.01 × 333.0`），**不得据此声称顿帧已还原**；独立顿帧常量未定位，无实证值时保持 null/未校准并显式告警。

---

## 1. 目标与非目标

**目标**
- 定义版本化配置 schema，把「PVF 数据字段 / DNF.exe 硬编码引擎常量与公式参数 / NPK 与音频资源 / 服务端权威数据」四类数据显式区分并各有归属、来源与校验。
- 定义版本检测、校验、必填/可选字段、缺失回退、资源与编码差异的处理规则。
- 以 A12 实测值为基线（`ch12`），给出 A5（`ch5`）与其他 PVF 的兼容路径，支持后续更换 PVF。
- 给 D2 / t13 一份可直接实现的契约（数据结构 + 接入点 + 硬编码迁移清单），并给 t5 / t8 / t1 / t4 明确的输入输出接口。

**非目标（本轮不做）**
- 不修改 `web-client/src/**`、`web-client/core/**`、`src/main/java/**`（任务写范围仅 `docs/design/**`、`analysis/design/**`）。
- 不重新做 PVF/NPK 字段全量导出（归 t5：`docs/reverse/pvf-data-fields.md`、`analysis/pvf/*.json`）；本设计只定义字段的**消费契约**与回退语义，并在 `examples/pvf-fields-a12.json` 给出 web 端消费面样例。
- 不补协议 opcode（归 t8/t21）；不校准 `.tvmp` 起跳初速（归 t4）；不逆向 `DNF_test.exe` 常量（归 t23/t25 与后续逆向）。
- 不把 profile 设计成完整的 JSON-Schema 校验框架实现；`tools/validate-profile.mjs` 是设计期参考校验器（实现子集），运行时校验由 D2 在 web-client 内移植等价语义。

---

## 2. 数据怎么分层：归属判据

任何一处数值/路径/字段，先回答三个问题决定它归哪层：

| 问题 | 若是 | 归属层 |
|---|---|---|
| 改动它能只换 `Script.pvf` 吗？ | 能，且在 PVF 脚本/规则表里 | **L1 PVF 数据字段**（`pvf.scriptTypes` / `pvf.ruleFiles`） |
| 改动它必须重编 `DNF.exe` / 换主程序吗？ | 能，是地址/立即数/系数 | **L2 引擎常量/公式参数**（`engine.*`） |
| 它在 PVF 外部（NPK/音频/IMG/ANI）且随资源包变吗？ | 是 | **L3 资源**（`assets.*`） |
| 它由服务端代码/数据库/协议决定，客户端只能读吗？ | 是 | **L4 服务端权威**（`authority.*` + 协议层） |

补充判据：
- **服务端与客户端共享的 PVF 参数**（`etc/etcparameter.etc` 的 `[hit recovery max]` 等、`.chr [jump power]`、`[move speed]`）：数据在 PVF，但 EXE 是否读它、怎么读由引擎决定。A12 的 `[hit recovery max]` 值 2000/3000、`[hit delay time max]` 500/500 与 `DNF.exe` 全局 `g_hitRecoveryMax`/`g_hitDelayTimeMax` 一致（KEY_FUNCTIONS.md 第 60 行、audit 报告第 103-108 行），说明 EXE 启动时从 `etcparameter.etc` 读入。因此 4 个 hit 参数在 `engine.hit` 中记录**生效值**，同时在 `pvf.ruleFiles` 的 `etc/etcparameter.etc` 必填 tags 中登记，`mustRevalidate` 包含 `pvf.ruleFiles`；PVF 被改写时这两处必须同步复核。设计上：**PVF 有同名参数 → 引擎以 PVF 为准（profile 记录基线值用于校验）；PVF 无该参数 → 引擎常量即事实来源**。
- **协议常量**（`A12_KEY = '7:;:78675;51;385'`、`cls=1` 帧格式）随客户端版本脚本（`scripts-ch12/lib/proto.js`），不是引擎常量也不是 PVF 数据 → 归 `authority.protocol`。A5 的 A5 密钥/帧格式尚未逆向 → `cmdKey: null`，禁止套用 A12。
- **服务端 `RulesCatalog` 的全局常量**（等级上限 60、COF 100/10、疲劳 156…）是服务端代码默认值，`data/*.ini` 可覆盖 → 归 `authority.rules`；客户端只读不计算。
- **UI 资源路径/布局硬编码**（960×480 画布、槽位比例 30/25/20/12.5/12.5、`UI_IMGS` 等）既不是引擎常量也不是 PVF 字段 → 归「展示层」，不属于本轮 profile（后续可加 `presentation` 段），但在 §9 迁移清单里标注，D2 可按需外置。

---

## 3. 现状盘点：web-client 与服务的版本化缺口（实测）

| 位置 | 现状 | 对换 PVF/换版本的影响 | 目标字段（本设计） |
|---|---|---|---|
| `web-client/src/pvfWorker.ts:79` | OPFS 根目录写死 `dnf-a12-pvf-opfs-v1` | 换版本后缓存目录名仍写 a12；A5/A12 混用同一根 | `compat`+`assets`：命名空间按 profileId+指纹 |
| `pvfWorker.ts:96` | IndexedDB `dnf-a12-pvf-idb-v1` | 同上 | 同上 |
| `pvfWorker.ts:279-292` | 前缀写死 `imagepacks2/` `imagepacks4/` `soundpacks/`；ImagePacks2 置前 | 若某 PVF 资源目录名/优先级不同会错配 | `assets.imageRoots/imagePrecedence/soundRoots/musicRoots` |
| `pvfWorker.ts:296-298` | 只从清单找 `script.pvf`，取 `sha256.slice(0,16)` | 版本检测只看 16 位前缀，不做 profile 匹配 | `detect.pvf.sha256`（完整 64 hex） |
| `pvfWorker.ts:496-498` | 文本解码：路径含 `.chn.` → GBK，否则 CP949 | 基本正确；A5/其它 PVF 若编码不同无法配置 | `pvf.encoding.{default,localized,localizedMarker}` |
| `pvfWorker.ts:392` | audio.xml 用 `<(MUSIC\|EFFECT\|AMBIENT)\s+[^>]*?ID="…"[^>]*?FILE="…"` 正则，依赖属性顺序 | 若 audio.xml 属性顺序不同会漏读 | `assets.audioIndex`（路径/大小/sha256） |
| `pvfWorker.ts:639-676` | NPK magic `NeoplePack_Bill`、20+count×264、256 字节 name XOR | 容器格式常量 sensible to 版本 → 归容器规则 | `assets.img.{npkMagic,npkNameKey}` |
| `pvfWorker.ts:263-267` | manifest 不可达时回退 OPFS `manifest_latest.json` | 回退无 profile 校验 | §6 检测流程第 0-2 步 |
| `a12Client.ts:7` | `A12_KEY` 写死 | A5 必须换密钥/帧格式 | `authority.protocol.cmdKey` |
| `a12Client.ts:54-63` | `BASE_JOB_NAMES` 写死 8 职业中文名 | A5 职业集合不同（如无 thief/atgunner） | `pvf` 字段 + 职业表（见 §9 迁移） |
| `pvfCatalog.ts:369-435` | `JOB_CONFIG` 写死 8 职业 aniDir/equipDir/defaultWeapon；`:621` 只有表里有的 job 才登记 | A5/新 PVF 若职业集合/目录不同 → 缺职业 | 职业元数据外置（profile 或 PVF 派生） |
| `pvfCatalog.ts:437-474` | `GROWTYPE_EQU_BY_JOB` 写死各职业各转职 .equ 路径 | 换 PVF 后转职后缀/路径可能不同 | 同上 |
| `pvfCatalog.ts:476` | `AVATAR_DEFAULT_PARTS` 写死 9 个默认部位 | 外观层；A5 部位差异 | 展示层/可配置 |
| `pvfCatalog.ts:479-482` | `PVF_QUEST_NPC_IDS` 写死任务 NPC 集合（声称由 quest.lst 统计） | 换 PVF 后集合必然变 → 任务 NPC 判定错 | 运行时从 `quest/quest.lst` 派生，不硬编码 |
| `pvfCatalog.ts:2757-2786` | 怪物数值缺省写死（width 36/weight 45000/hitRecovery 500/moveSpeed 300/attackDelay 1500/sight 300 + clamp 下限） | 回退值不属于任何版本事实 | `pvf.scriptTypes[".mob"]` 字段表 `fallbackFrom` |
| `pvfCatalog.ts:2899-2904` | `[level info]` 首值须 1..32，否则整表空 | 技能等级表静默为空 → 技能数值退化 | 字段表 `.skl` 缺失策略 |
| `pvfFormat.ts:129-357` | ANI 二进制标签表（0x07/0x08/0x09/0x0b/0x0c/0x0e/0x0f/0x10/0x13/0x14/0x1b） | 换 PVF 可能出现未知 tag（当前遇未知即停止该帧） | `pvf.scriptTypes[".ani"]` + 字段表 risk 说明 |
| `pvfFormat.ts:448-570` | IMG 支持 v1/v2/v4、fmt 0x0e/0x0f/0x10、comp 0x05/0x06、ref 0x11 | 容器规则 | `assets.img.*` |
| `dungeonEngine.ts:1189-1191` | `spd = clamp(selfMoveSpeed/85, 0.9, 1.5)`，vx 2.5/4.3、vy 1.65/2.5（px/tick） | **与 IDA 实证不符**（应 143/286 px/s × moveSpeed/1000 ÷ 60Hz）；写死 85 基数 | `engine.movement.*` |
| `dungeonEngine.ts:658` | `roomDoorCooldownTicks = 45` | 常量 750ms 写死；是否 PC 一致未验证 | 可配置（引擎/表现） |
| `dungeonEngine.ts:1357` | 空中后坐 `pvz = max(pvz, 2.5)` | 写死 | 技能参数（t2 范围） |
| `dungeonEngine.ts` 中 bullet 速度/射程/pierce（`resolveGunnerBulletAssets`） | 10.5/390/3、16.5/540/2、14.0/440/1、15.0/470/1 写死 | 武器/弹药常量应来自 PVF/武器表 | 技能/武器参数（t2） |
| `dungeonEngine.ts` 中 `baseAtk = max(physAtk, magAtk, 45 + level*18)`（`performNormalAttack` 起） | 伤害兜底公式写死 | 服务端权威计算 + 客户端预测公式 | t2 + `authority` |
| `dungeonEngine.ts:1985` 等 `baseSkillDmg * 1.85` | 技能倍率写死 | 同上 | t2 |
| `main.ts:4/392/3226` | 画布 960×480 = 640×480 + 320×480、`InputSampler(canvas,960,480)` | 展示层，不影响数据层；PC 原生 800×600 | 展示层（后续 `presentation`） |
| `main.ts:142/153/165/182` | `SKILL_TAB_LABELS`/`PLAYER_JOB_TAG`/`CREATE_JOBS`/`UI_IMGS` 写死 | UI 标签/图标/职业列表，A5 可能不同 | 展示层/职业表 |
| `pvfPanels.ts:115/142/156/166` | `GLOBAL_NAV_IMGS`/`WORLD_AREA_NAMES`/`NPC_FUNC_FILTERS`/`QUEST_FILTERS` 写死 | 世界区域中文名是 A12 内容，换 PVF 后名称/区域不同 | 展示层/可从 PVF 字符串表派生 |
| `pvfTooltip.ts:119/150/172/184/229` | `WEAPON_ARCHETYPES`/`EQUIP_TYPE_META`/`JOB_TAG_CN`/`JOB_TAG_TO_ID`/`ITEM_BORDER_IMGS` 写死 | 同上 | 展示层 |
| `pvfTooltip.ts:1294-1295` | 槽位比例 30/25/20/12.5/12.5% 写死 | 未知是否 PC 事实 | 展示层；待 t2 确认来源 |
| `web-client/core/sim/sim.go:60-84` | 物理常量写死（Gravity 1500、行走 143/119/114/95、奔跑 286/238/136/114、hitRecoveryMax 2000、hitDelay 500、knockback 400/800、hitstop 333…） | Go 内核与 profile 脱节；换版本无法改 | `engine.*` 注入 `sim.Config`（D2 实现） |
| 服务端 `/api/portal/status`（实测返回） | 有 `manifestVersion`/`totalFiles`/`totalSize`/`channels`，**没有激活 clientVersion code** | Web 端无法直接知道当前是 ch12 还是 ch5；只能靠指纹猜 | **建议**：返回 `clientVersion`（或新增接口），见 §13 |
| 服务端 `/api/update/manifest` | `{scanning, version, files[{path,size,sha256,required}]}`，`version` 是路径+sha256 排序后摘要前 16 hex（`GameFileService.recomputeVersion`） | 清单摘要随任意文件变化，不能当版本身份 | 版本身份用 `code`；指纹见 §6 |
| `client_versions` 表（`V7__client_versions.sql`） | 已按 code 隔离 `scripts`/`pvf_pending_edits`/`game_files`；`ch5`/`ch12` 内置；`ClientVersionService` 支持 `X-Client-Version`/`cv` | 服务端已具备版本化底座；缺的是**给 Web 客户端公开当前激活 code + profile 映射** | 见 §13 接口建议 |

> 结论：服务端「按版本隔离 PVF/脚本/文件」已完备；Web 客户端**完全没有版本概念**，全部从 A12 硬编码来。本设计就是补这一层。

---

## 4. 四层数据模型（Schema 总览）

profile 顶层（`schemaVersion: 1`）：

| 段 | 必填 | 作用 | 对应示例 |
|---|---|---|---|
| `profileId` / `displayName` / `status` / `notes` | 是 | 身份元数据；`profileId` 与 `client_versions.code` 同值同正则（`^[a-z][a-z0-9_-]{0,31}$`，`ClientVersionService.java:58`） | `ch12` / `ch5` |
| `detect` | 是 | 指纹：`manifestVersion`、`pvf{size,sha256,entries,legacyXor,etcParameterSha256,header{…}}`、`exe{file,size,sha256}`、`scriptVersion`、`entryCounts` | §6 |
| `engine` | 是（可为 null） | L2：tick、移动、物理、受击常量；null = 未逆向，只能 pvf-only | §7 |
| `combat` | **否（rev2 可选；null 或对象）** | L2b：版本化战斗系数（暴击率/倍率/浮动/冷却钳制/属性缩放），每项为 `coef`/`coefRange`（verified/provisional/unverified）；无实证不写死 | §7.1 |
| `monster` | **否（rev2 可选；null 或对象）** | L2c：版本化怪物系数（速度换算/攻击节奏缺省/HP 与伤害/硬直/攻击距离），每项同上；PVF 字段值由 `.mob` 读取 | §7.1 |
| `pvf` | 是 | L1：PVF 文件、编码、核心 .lst、规则文件与必填标签、各扩展名脚本与字段表引用 | §8 |
| `assets` | 是 | L3：清单 API、NPK 根与优先级、audio.xml 指纹、IMG 容器参数、可选目录 | §8 |
| `authority` | 是 | L4：版本表/内置 code/请求头、脚本目录、协议密钥、服务端规则默认值、服务端数据文件 | §10 |
| `compat` | 是 | 继承白名单 `inheritable`、必须重验证项 `mustRevalidate`、`fallbackPolicy`、`driftPolicy`、`inherits` | §9/§12 |
| `provenance` | 否（基线 profile 实际必填覆盖） | 点分路径 → 证据（IDA 地址、源码行、实测命令）；校验器检查键存在且覆盖 `mustRevalidate` | 67 条证据（A12） |

> 机器可读 schema 见 `schemas/version-profile.schema.json`（`dnf/version-profile/1`，rev2 向后兼容扩展：旧 profile 不加 `combat`/`monster` 仍通过）。注意：schema 用 `oneOf` 允许 `engine`/`detect.pvf`/`detect.exe`/`audioIndex`/`cmdKey` 为 null（未实测），但校验器额外强制 **status=baseline 时这些不得为 null**；`combat`/`monster` 为可选段（缺省=未提供、不继承）。

---

## 5. 版本标识：四个不同概念，不要混

| 概念 | 值/来源 | 是否稳定 | 用途 |
|---|---|---|---|
| 客户端版本 code | `client_versions.code`（`ch12`/`ch5`/自定义）；也是 `profileId` | 稳定直到管理员建/删版本 | **身份主键**；选 profile；服务端隔离（脚本/PVF/文件） |
| 清单摘要 manifestVersion | `/api/update/manifest.version` = 排序后 path+sha256 的摘要前 16 hex；A12 实测 `c09ef03c5178c861` | **不稳定**（游戏目录任何文件变化即变，如补丁同步） | 资源缓存键、诊断；**不做版本身份** |
| PVF 指纹 | `Script.pvf` sha256（64 hex）+ size + 条目数 + 头字段（guidLen/guid/formatVersion/treeLength/treeKey/fileCount/bodyBase）+ legacyXor | 稳定，除非 PVF 被编辑（服务端 `PVF_EDITING` 会改） | 内容校验；换 PVF 检测；`driftPolicy` 判定 |
| 主程序指纹 | `DNF.exe` / `DNF_test.exe` sha256+size | 稳定，换补丁/换版本才变 | 判定引擎常量家族（A12 vs A5） |

**A12 实测指纹（2027-01-01，game-files/ch12）**

| 项 | 实测值 | 来源 |
|---|---|---|
| `Script.pvf` size | 158,170,460 | `Get-Item` |
| `Script.pvf` sha256 | `eae8983dfce9098dbf131a9dbe2581afc8b59528be5cc253aa263a923b19d652` | `Get-FileHash`（与 AGENTS.md §7 记录一致） |
| PVF 条目数 | 205,111（`fileCount` 头字段一致） | `pvf_reader.py`；**audit 报告里的 205,087 是旧值**，以实测为准 |
| PVF 头 | guidLen 36；guid `13ff9a94-0204-0410-845a-ceeffe637190`；formatVersion 86826；treeLength 16,325,248；treeKey 445,761,668；fileCount 205,111；bodyBase 16,325,304 | 直读头 + CRC32(目录明文,seed=fileCount)==treeKey → legacyXor=false |
| `etc/etcparameter.etc` | 解密 56,608 字节 / 1110 行；sha256 `d85ae14825ff29a0f97095faae614c2b127b0336836ac3d0ca132dbc7f24ba49`；`[script version] 20110217`（第 5 行） | 本次实测 |
| `DNF.exe` | 53,784,576 字节；sha256 `f8cb4d4ed0450fa68f7f516bb201283d41874ce7a506c6edb9d3896f1775dbb9` | AGENTS.md §6；与清单条目一致 |
| `audio.xml` | 763,079 字节；sha256 `7f4c93c47b46d6172c651f42990a551ccab3cd5bc85a42251be88d4b85691a76`；MUSIC 170 / EFFECT 6445 / AMBIENT 571 / RANDOM 1298 | 本次实测 |
| 资源目录 | ImagePacks2 978 文件 1709.6 MB；ImagePacks4 79 / 111.6 MB；SoundPacks 50 / 372.2 MB；Music 162 / 217.6 MB | 本次实测 |
| 清单 | 1787 文件；totalSize 2,957,585,392；manifestVersion `c09ef03c5178c861` | `/api/portal/status`、`/api/update/manifest` |

**A5 已核实指纹（仅这些，其余 null）**：`DNF_test.exe`（`client-patch/`）25,829,376 字节，sha256 `1d04ba539b8865a7e2080e64c4cc4967e7b7ea8819d14e861d928f810cea23a1`；`scripts/` 目录 212 文件；`ClientVersionService.rootFor` 对 DEFAULT（ch5）用 `dnf.paths.game-root` = `./game-files/client`，`pvf` 缺省为 `gameRoot/Script.pvf`。**`game-files/ch5` 与 `game-files/client` 当前均不存在**，A5 的 pvf/音频/engine 全为 null。

---

## 6. 版本检测与校验

### 6.1 理想输入（按优先级）

1. **服务端激活 code**：`client_versions.active` → 直接选 `profileId === code`。当前公开 API 不返回 code（`/api/portal/status` 只有 `manifestVersion`）→ 见 §13 建议字段；在补齐前走第 2 步。
2. **指纹匹配**：从 `/api/update/manifest` 的 `files` 取 `Script.pvf`、`DNF.exe`、`audio.xml` 的 sha256/size，从 PVF 头取 header 字段，从 `etc/etcparameter.etc` 取 `[script version]`；与各 profile 的 `detect` 比对。
3. **兜底**：无匹配 → **不进入玩法**，遮罩提示「未识别的客户端版本」，并提示管理员在 `client_versions` 中补充 profile（对应 code + detect）。

### 6.2 匹配算法（D2 可移植）

```
match(profile, observed):
  hard = []
  if profile.detect.pvf != null:
      hard += (observed.pvf.sha256 == profile.detect.pvf.sha256) ? ok : fail  // 漂移由 driftPolicy 处理
      soft: size/entries/header.formatVersion/legacyXor/scriptVersion/entryCounts
  if profile.detect.exe != null:  hard += (observed.exe.sha256 == profile.detect.exe.sha256)
  score = 命中的软指纹数 / 软指纹总数；hard 任一 fail → 不匹配（除非结构校验通过且 driftPolicy 允许）
```

**统一枚举（rev2，取消 `default`/`fallback` 等旧措辞；schema `$defs.matched` / `$defs.mode` / `$defs.resolution`）**

- `matched`（4 值）：`exact | drifted | compatible | unknown` —— 只描述「匹配到了什么」。
- `mode`（5 值）：`exact | drifted | compatible | pvf-only | rejected` —— 描述「接下来以什么模式运行」。
- 规范输出 `resolution = { matched, mode, profileId, engineConstantsAllowed, warnings[] }`；`engineConstantsAllowed` 仅 `mode ∈ {exact, drifted, compatible}` 为 true。

判定结果与动作（唯一映射；`drifted`/`compatible` 必须告警，`pvf-only` 必须告警，`unknown` 必须告警）：

| `matched` | 条件 | `mode` | `engineConstantsAllowed` | 备注 |
|---|---|---|---|---|
| `exact` | code 匹配且 `detect.pvf.sha256`、`detect.exe.sha256` 全等 | `exact` | true | 正常加载，provenance 记录来源 |
| `exact` | 命中 profile，但 `profile.engine === null` 或 `compat.fallbackPolicy === 'pvf-only'` | **`pvf-only`** | false | 仅「命中 profile 且引擎常量未校准」才进 pvf-only（A5 草稿当前如此） |
| `drifted` | code 或 exe 命中，pvf sha256 不等但结构校验（§6.3）通过，且 `driftPolicy` 允许（`accept-if-structure-ok`/`warn-and-accept`） | `drifted`（若引擎未校准则 `pvf-only`） | true（`pvf-only` 时 false） | 记 `pvfDrift` 告警（旧/新 sha256 摘要）；`driftPolicy=reject` 或结构校验失败 → **按 `unknown` 处理**（`rejected`） |
| `compatible` | 无 code，但 exe sha256 + PVF 头/关键 .lst/`scriptVersion` 等软指纹命中 | `compatible`（若引擎未校准则 `pvf-only`） | true（`pvf-only` 时 false） | 用最具体 profile；记 `matchedBy=fingerprint` 告警 |
| `unknown` | 未命中任何已登记 profile（含 `driftPolicy=reject` 的漂移） | **`rejected`** | false | **不进入任何依赖引擎常量的玩法**；遮罩提示；不得套用 A12 常量；**不得因为存在 pvf-only 档案就进入 pvf-only** |

> `default` / `fallback` 两个旧值已取消：任何 profile、解析结果或文档片段都不应再出现「默认档案」「fallback 模式」。`resolution-cases.json` 8 例与 `validate-profile.mjs` 回归覆盖上表（含「unknown 即便 ch5 存在也必须 rejected」）。

### 6.3 结构校验（不依赖 sha256，用于漂移判定）

1. **PVF 头**：`guidLen>0`；`formatVersion` ∈ {86826}（或 profile 声明值）；`fileCount>0`；`treeLength` 4 字节对齐且不越界；目录 CRC32 校验通过（标准 rotr6-xor）或 legacy 变体（只读）→ 记 `legacyXor`。
2. **核心 .lst 存在**：`character/character.lst`、`npc/npc.lst`、`town/town.lst`、`region/region.lst`、`quest/quest.lst`、`monster/monster.lst`、`itemshop/itemshop.lst`、`passiveobject/passiveobject.lst`（对应 `pvf.lists`；值为 null 表示只校验存在不校验条目数）。
3. **ruleFiles 必填 tags**：`etc/etcparameter.etc` 的 `[script version]`、`[hit recovery max]`、`[hit delay time max]`、`[hit delay time min]`、`[stand up invincible time]`、`[damage fomula constant]`、`[equipment weight constant]`（实测全部存在）。
4. **字段抽样**：`.chr` 至少一个职业含 `[job]`、`[initial value]`、`[body image path]`、`[jump power]`、`[move speed]`；`.mob`/`.skl`/`.atk`/`.map` 各至少一个可解析；ANI 至少一个二进制可解析（用于发现标签表不兼容）。
5. **资源**：audio.xml 可读、manifest 中有 `Script.pvf`/`DNF.exe`（或 profile 指定的 exe 名）。

### 6.4 校验分级

| 级别 | 示例 | 处理 |
|---|---|---|
| fatal | PVF 缺失/无法解析/目录 CRC 失败；manifest 与缓存都不可达；profile 校验器报错（strict） | 停止加载，遮罩提示 |
| error | `pvf.ruleFiles` 中 required 的标签缺失；必填 `.lst` 缺失；`engine=null` 却要求物理/战斗 | 拒绝该 profile 或禁用对应玩法（pvf-only） |
| warn | 继承项（`inheritable`）被使用；pvf sha 漂移但结构通过；`manifestVersion` 变化；怪物缺省值回退；ANI 未知 tag 停止扫描 | 继续，记诊断（UI 可见/可上报） |
| info | 版本切换成功；profile 命中的软指纹数量 | 日志 |

---

## 7. 引擎常量与公式参数（L2，`engine.*`）

**A12 基线实测值（全部有证据，见 `a12-baseline.profile.json` 的 `provenance`）**

| 分组 | 常量 | 值 | 证据 |
|---|---|---|---|
| timing | `tickHz` | 60（TickMs=1000/60） | `main.ts:4`、`sim.go:65` |
| movement.walk | x / xSlant / y / ySlant | 143 / 119 / 114 / 95 px/s | EXE `0x10D65C0` 等 4 个 flt；`KEY_FUNCTIONS.md:52-53` |
| movement.dash | x / xSlant / y / ySlant | 286 / 238 / 136 / 114 px/s | `0x7D0423=0x11E`、`0x7D0439=0xEE`、`0x7D044F=0x88`；`0x10D9C48/4C` |
| movement | `airYDivisor` | 2（空中 Y = floor(114/2)=57、floor(95/2)=47） | `0x509663 sar eax,1`；`sim.go:53-54` |
| movement | `dashJumpX` | 286（Y=0） | `0x509497 push 0x11E` 两次；`KEY_FUNCTIONS.md:56` |
| movement | `speedRateScale` / `speedRateMax` | 0.001（moveSpeed/1000）/ 1.0 | `flt_10C4BB8`、`flt_10C8D88`；`KEY_FUNCTIONS.md:58-59` |
| physics | `gravity` | 1500 px/s²（EXE push `0xFFFFFA24`=-1500 → 加速度） | `0x6ED355`/`0x6EE2C6`/`0x6FA936`；`sim.go:66` |
| physics | `jumpVzFromPvf` | true（起跳初速取 `.chr [jump power]`；`.tvmp sub_1FB4D77` 静态不可读，A12 gunner 实测 490，待 t4 动态校准） | `KEY_FUNCTIONS.md §4.2` |
| hit | `recoveryMax` (pve/pvp) | 2000 / 3000 | `etcparameter.etc:54`；EXE `0x182C0D8` |
| hit | `delayMaxMs` (pve/pvp) | 500 / 500 | `etcparameter.etc:55`；`0x182C0E8` |
| hit | `delayMinMs` (pve/pvp) | 0 / 0 | `etcparameter.etc:56`；`0x182C0F8` |
| hit | `standUpInvincibleMs` (pve/pvp) | 500 / 700 | `etcparameter.etc:57`；`0x182C108` |
| hit | `knockbackDefault` / `knockbackHeavy` | 400 / 800 px/s | `sub_5062F0`；`KEY_FUNCTIONS.md:61` |
| hit | `hitstopScaleMs`（**遗留命名，实为受击硬直换算**） | 333.0（`hitDelayMs = hitRecoveryRaw × 0.01 × 333.0`，0.01=`flt_10C26DC`）；**与顿帧无关**：t2 确认 A12 全量 `.atk` 无 `[hit stop]` 标签、`CAttackInfo+228` 是 `[human active status rate]`、`web-client/tests/core.json` 的 `hitStop:60` 是 `extract_pack` 工具默认值（t1/t34 更正） | `flt_10D6444`；`KEY_FUNCTIONS.md:60` |
| hit | `knockbackDecelPerMs` | 1000（`decel = -1000 × speed / hitDelayMs`） | `0x5064AF imul -1000` |
| hit | `bounceFactor` | -0.2（floor） | `0x5075B8 imul 0x99999999; sar edx,1` |

**公式参数（非表值）** 以伪代码形式写进文档与字段表，D2 在 `sim.Config`/`dungeonEngine` 用配置数值重算：
- 移动：`dxPxPerTick = baseSpeedX(方向/斜向) × min(speedRateMax, moveSpeed × speedRateScale) / tickHz`；`moveSpeed` 来自 `.chr [initial value][move speed]`（gunner 820 → 0.82）。
- 受击硬直：`hitDelayMs = clamp(hitRecoveryRaw × 0.01 × hitstopScaleMs, delayMinMs, delayMaxMs)`，`recoveryMax` 为上限；`hitRecoveryRaw` 来自 `.chr [hit recovery]`（gunner 600）与 `.mob [hit recovery]`。**独立顿帧（hit stop）常量在 DNF.exe 未定位**：不得把 `hitstopScaleMs`、`CAttackInfo+228` 或 `core.json hitStop:60` 当作顿帧实证；顿帧在 profile 中无实证值时保持未校准并显式告警（禁止用 60 或 A12 数值冒充）。
- 击退：初速 800/400（类型分支），减速 `-1000 × speed / hitDelayMs`；水平反弹 `floor(vx × -0.2)`。
- 跳跃：`vz0 = .chr [jump power]`；`gz = -gravity`。

**PVF 覆盖规则**：`etc/etcparameter.etc` 的 4 个 hit 参数与 `[damage fomula constant]`（第 18-44 行，26 个系数）属 PVF 数据；profile 中 `engine.hit` 记录基线值与 `pvf.ruleFiles` 必填标签联合校验。若 PVF 值与 profile 不一致 → `pvfDrift` 告警（先以 PVF 为准，属 t1/t4 复核）。

**当前偏差（待 D2 按 `engine.*` 修）**：`dungeonEngine.ts:1189-1191` 的 `MoveSpeed/85` 归一化与 2.5/4.3/1.65/2.5 px/tick 与上表不符；`sim.go:60-84` 常量需改为从 profile 注入（`sim.Config`）。这是本设计对 D2 的直接输入，不在本轮改源码。

### 7.1 战斗 / 怪物版本化系数（rev2 可选段 `combat.*` / `monster.*`）

> 任务来源：t33。数据来源：`docs/reverse/combat-skill-damage.md`（t2，2027-01-01）与 `docs/reverse/monster-dungeon-ai.md`（t3）；物理随机浮动来自 `docs/reverse/motion-physics.md`（t1）。
> 该段为 **可选**：旧 profile 不写 `combat`/`monster` 仍然通过 schema 与校验器（`dnf/version-profile/1` 向后兼容）。缺失段 = 未提供，**不继承、不套用**。

**系数对象 `coef` / `coefRange`（schema `$defs.coef`、`$defs.coefRange`）**

每一项版本化系数必须是对象（或 `null`），禁止裸数字，必须带 `status`、`source`（证据路径/IDA 地址/实测命令）：

| status | value / min·max | fallback | 含义 | 校验器强制 |
|---|---|---|---|---|
| `verified` | 数字（coefRange 要求 `min<=max`） | 不得为 true | 有实证来源（地址/注释/实测）；可运行时直接采用 | value 必须数字、不得 fallback=true、基线的 `provenance` 必须覆盖（`mustRevalidate` 含 `combat`/`monster`） |
| `provisional` | 数字 | **必须 `true`** | 非 PC 实证的显式回退占位（如 web 现状硬编码）；**只能出现在非 baseline profile**，使用时必须告警；A12 baseline 不用（否则报错） | value 必须数字、fallback=true、baseline 禁止、且路径必须已登记在 `examples/fallback-policy.json.provisionalFallbacks.entries` |
| `unverified` | `null` | 不得为 true | 已核对但无实证值；运行时禁用该效果或按 `provisionalFallbacks` 显式回退并告警 | value 必须 null（coefRange 为 min=max=null） |
| `null`（整项） | — | — | 未提供/未评估 | 允许 |

**A12 基线填写（`a12-baseline.profile.json`，只写有实证来源项；其余 `unverified(value=null)`）**

| 路径 | status | 值 | 证据 |
|---|---|---|---|
| `combat.variance.horizontal` | verified | `min 0.9, max 1.1` | `motion-physics.md §1.1`：`dbl_10D6538=0.9` / `dbl_10D6540=1.1`（`00507FF0:823-824`）击退/浮空水平随机浮动 |
| `combat.variance.vertical` | verified | `min 0.8, max 1.2` | `motion-physics.md §1.1`：`dbl_10D6548=0.8` / `dbl_10D6550=1.2`（`00507FF0:805/809`）浮空竖直随机浮动 |
| `combat.scales.attributeRead` | verified | `10.0` | `combat-skill-damage.md §5.2`：`flt_10DC9CC=10.0`，`[physical attack]` 等读入 `×10.0`（`t2_weaponinfo_ADA240.c`） |
| `combat.scales.statusRate` | verified | `0.01` | `combat-skill-damage.md §5.2`：`flt_10C26DC=0.01`（`[human active status rate]` 千分比→倍率；同一常量也用于受击恢复千分比→秒） |
| `combat.scales.percent` | verified | `100.0` | `combat-skill-damage.md §5.2`：`flt_10C99A4=100.0`（进度/百分比基准；`KEY_FUNCTIONS.md`） |
| `combat.scales.skillFlat` | verified | `0.9` | `combat-skill-damage.md §5.2`：`flt_10DC1C0=0.9`（`sub_AFC3C0 L876` 分支）；数值有地址实证、消费语义确定度中 → 使用方留意 |
| `monster.attackSpeed.permilleBase` | verified | `1000` | `monster-dungeon-ai.md §3.1`：`.mob [attack speed]` 注释 `1000=100%`（动画整体速度；1,135 个 .mob 中 1000 出现 254 次） |
| `combat.crit.{rate,damageMultiplier,backAttackRate,backAttackMultiplier}` | unverified | null | `combat-skill-damage.md §5.3`：**暴击/背击合成公式未在 DNF.exe 定位**（低确定度）；web 现状 0.28/×1.5/×1.08 属 provisional 回退，不得写成 verified |
| `combat.multiplier.{skillLevelBase,skillLevelStep,damageBonusPercent}` | unverified | null | 同 §5.3：技能倍率来自 `.skl [level info]` 列 0/3（数据高、组合低）；web 现状 `1.65+level*0.13` 为自造 |
| `combat.cooldown.{clampMinMs,clampMaxMs}` | unverified | null | `combat-skill-damage.md §3.3`：`[cool time]` 是 PVF 毫秒值；PC 全局钳制未定位；web 700..25000/默认 2400 为回退 |
| `monster.moveSpeed.toPxPerSec` | unverified | null | `monster-dungeon-ai.md §5.3/§10 U4`：PVF 注释单位 px/sec，但 EXE 是否再缩放未定位 |
| `monster.rhythm.{attackDelayFallbackMs,cooltimeFallbackMs,thinkTermFallbackMs,destinationChangeTermFallbackMs}` | unverified | null | `monster-dungeon-ai.md §3.1`：PVF 标签存在且已统计（attack delay 517 个 .mob 300..7000ms；cooltime 664；think term 648 中位 500；destination change term 647），但 PC 标签缺失时的缺省未定位；由 `.mob` 字段驱动优先 |
| `monster.damage.{hpBase,hpPerLevel,hpPerLevelSquared,attackBase,attackPerLevel,difficultyMul,bossMul,championMul}` | unverified | null | `monster-dungeon-ai.md §2/§3`：客户端怪物 HP 由服务端 `0:29` 下发、`.mob [ability category]` 提供倍率；攻击由 `.atk/.skl` 驱动。web 现状 `95+lv²×7.5+lv×38`、`12+lv×4.5`、×3.8/×1.85 为自造（audit W-MOB-01 / W-HIT-03） |
| `monster.hitRecovery.{formulaScale,formulaOffsetMs}` | unverified | null | `monster-dungeon-ai.md §10 U6`：怪物是否沿用玩家受击公式（`sub_5062F0`）未证实 |
| `monster.reachPx.{melee,ranged}` | unverified | null | `monster-dungeon-ai.md §6.1`：攻击判定由 `.atk/.ani` 攻击框驱动；web 现状 72/180 为自造 |

**provisional 显式回退登记（`examples/fallback-policy.json.provisionalFallbacks`）**：web 现状硬编码（暴击 0.28、×1.5、背击 ×1.08、伤害浮动 0.92..1.08、技能 1.65+0.13L、冷却 700..25000、怪物速度 `/260 clamp(0.85,2.1)`、`attackDelay` 1500/下限 400、HP/伤害公式、硬直 `520-recov×0.22 clamp(220,560)`、reach 72/180）全部登记为「provisional：非 PC 实证，仅显式回退且必须告警」。**不得写入 A12 baseline 的 verified**；运行时若启用必须打 `provisionalFallback.<path>` 告警，或在 D2 决定启用前先在 profile 中改为 `status=provisional,fallback=true`（校验器会要求登记）。注意与已实证的「击退/浮空随机浮动 0.9~1.1 / 0.8~1.2」（`combat.variance.*`，verified）区分：后者是速度浮动，不是伤害浮动。

**A5（ch5）**：`a5-draft.profile.json` 中 `combat: null`、`monster: null`，`compat.inheritable` 不含 combat/monster，`mustRevalidate` 增加 `combat`、`monster` → 不得继承 A12 系数；`engine=null` 时校验器额外禁止任何带数值的 combat/monster 系数（不继承）。直到 t23/t25 用真实 A5 资源 + `DNF_test.exe` 实测后再填 `verified`。

**hitstop 口径（重要更正）**：`engine.hit.hitstopScaleMs` 是受击硬直的换算系数（333.0，`flt_10D6444`），与 `hit stop` 无关。t2 确认 **A12 全量 `.atk` 无 `[hit stop]` 标签**；`CAttackInfo+228` 是 `[human active status rate]`（`×0.01`），不是顿帧；`web-client/tests/core.json` 的 `hitStop:60` 是 `extract_pack` 工具默认值（t1 由 t34 修正）。独立顿帧常量未在 DNF.exe 定位 → 不得声称已还原；profile 中没有、也不应凭空新增 `hitStop` 实证值；需要时显式回退并告警。

---

## 8. 必填 / 可选字段与缺失回退

### 8.1 三个「必填」层级

1. **profile 级（schema `required`）**：`schemaVersion`、`profileId`、`displayName`、`status`、`detect`、`engine`、`pvf`、`assets`、`authority`、`compat`；各段内部必填见 schema；`compat` 必填 `baselineFor/inherits/inheritable/mustRevalidate/fallbackPolicy/driftPolicy`；`engine` 对象内必填 `tickHz/movement{walk,dash,airYDivisor,dashJumpX,speedRateScale,speedRateMax}/physics{gravity,jumpVzFromPvf}/hit{9 项}`。
2. **PVF 级（`pvf.ruleFiles` + `pvf.lists`）**：核心 `.lst` 必须存在（条目数可 null=不校验）；`etc/etcparameter.etc` 必填 tags 见 §6.3；缺失 → error。
3. **字段级（`examples/pvf-fields-a12.json` 的 `requirement`）**：`required`（缺失影响该对象可用性）/`recommended`/`optional`；每项带 `fallbackFrom`（`pvfDefault|engineDefault|server|profile|extends|null`）与 `fallback`（缺省值）。

### 8.2 字段表（消费视图）摘要

| 扩展名 | 格式/编码 | 必填（required） | 典型可选 | web 端消费点 |
|---|---|---|---|---|
| `.chr` | text-kv / cp949 | `job`、`growtype name`、`body image path`、`initial value` | `awakening *`、`* motion`、`weapon *`、抗性 | `pvfCatalog.ts:618-667` jobs 元数据；数值属性待接入 |
| `.atk` | text-kv / cp949 | `attack type`、`damage reaction`、`hit wav` | `elemental property`、`push aside`、`lift up`、`attack direction`、`hit info`（**行内 kv**，非块，如 `` `[blow]` `[no blood]` -1 -1 ``；t5 实测 3,315 次/3,293 文件）、`damage bonus` | `pvfCatalog.ts:2946-2991` |
| `.mob` | text-kv / cp949 | `name`、`ability category`、`category`、`level`；**`waiting motion` 非必填**（t5 实测 533/1,135 提供，pvf-data-fields.md §6.3） | `waiting motion`、`width`、`floating height`、`hit recovery`、`move speed`、`attack delay`、`sight`、`weight`、`face image`、`attack info`、`* resistance` | `pvfCatalog.ts:2746-2843` |
| `.skl` | text-kv / cp949 | `name`、`type`、`maximum level`、`required level`、`level info` | `static data`、`level property`、`consume mp`、`cool time`、`casting time`、`command`、`icon`、`pvp`、`dungeon`、`shake screen` | `pvfCatalog.ts:2856-2929` |
| `.ani` | binary / latin1 路径；文本回退 cp949(euc-kr)；二进制判定需**前 64 字节全可打印 ASCII 且无 NUL**（9 个首字节 0x23/0x5b 的二进制被误判文本，t5 §8.1） | `frameCount`、`imageCount`、`images[]`、`frames[]` | delay/scale/rotation/RGBA/flip/box/sound；**0x0B 值=6 为 +4B（不是 +6B）**；帧属性补 0x01(u8)/0x18(u16)/0x1A(u32)、全局补 0x12(15B)/0x1C(u16)（见下） | `pvfFormat.ts:129-432` |
| `.equ` | text-kv / cp949 | `name`、`equipment type`、`minimum level`、`rarity` | `usable job`、`icon`、`field image`、`layer variation`、`price/value` | 物品目录（t5/服务端 `ItemCatalog`） |
| `.stk` | text-kv / cp949 | `name`、`stackable type`、`icon` | `explain`、`package data` | 同上 |
| `.qst` | text-kv / cp949 | `grade`、`type`、`name`、`npc index` | `reward *`、`level`、`job`、`grow type`、`* message` | `pvfCatalog.ts:2141-2269` |
| `.dgn` | text-kv / cp949 | `name`、`worldmap info`、`maze info`、`start map`、`boss map` | `minimap image`、`pathgate object`、`minimum required level` | `pvfCatalog.ts:2563` |
| `.twn` | text-kv / cp949 | `name`、`area` | `entering title`、`cutscene image` | `pvfCatalog.ts:682` |
| `.npc` | text-kv / cp949 | `name`、`field animation`、`role` | `small/big/popup face`、`dialog`、`favor_*`、`quest speech` | `pvfCatalog.ts:807-971` |
| `.shp` | text-kv / cp949 | `npc`、`type`、`sell item` | `message` | `pvfCatalog.ts:2275-2313` |
| `.map` | text-kv / cp949 | `type`、`tile`、`town movable area`、`passive object`、`npc` | `virtual movable area`、`animation`、`sound`、`map name` | `pvfCatalog.ts:985-1399` |

> 完整标签集合以 t5 的 `docs/reverse/pvf-data-fields.md` 与 `analysis/pvf/*.json` 为准（`chr/atk/mob/skl/ani/...` 的 keys）。本表是 web 端实际消费与缺失默认的契约，样例见 `examples/pvf-fields-a12.json`（已含 `alignmentWithT5`：`checkedExtensions=[.chr,.atk,.mob,.skl]`、`matched=91`、`missingInPvf=[]`，来源 `docs/reverse/pvf-data-fields.md §8.3` / `analysis/pvf/fields-a12.json`）。
>
> **ANI 口径（t5 §8.1 实测，2027-01-01）**：旧离线工具 `web-client/tools/ani_parser.py` 的标签表与实证冲突（0x07/0x08/0x09/0x0A/0x0B 等），**不可作为事实源**；运行时 `pvfFormat.ts` 的标签表整体正确（0x07=IMAGE RATE 2×f32、0x08=IMAGE ROTATE f32、0x09=RGBA 4×u8、0x0A=INTERPOLATION u8、0x0B=GRAPHIC EFFECT u16+extra），但有 4 处差异使 1,187 个二进制 `.ani` 解析不完整或误判（1,178 不完整 + 9 误判文本）：① 0x0B 值=6 应 `pos += 4`（不是 6，影响 6 个 veiledcut）；② 文本判定需前 64 字节可打印 ASCII 且无 NUL；③ 补帧属性 0x01(u8)/0x18(u16)/0x1A(u32)（影响 1,056 文件）；④ 补全局 0x12(15B)/0x1C(u16)（影响 232 文件）。参考实现 `web-client/tools/ani_parser_v2.py`；D2/t13 以 `pvfFormat.ts` 为运行时并修正这 4 处；本设计只记录契约，不改运行时源码。

### 8.3 缺失回退规则（详见 `examples/fallback-policy.json` 的 `matrix`）

- **字段级**：按字段表 `fallbackFrom` 取缺省并记 warn。例：`.mob` 数值缺省 width 36 / weight 45000 / hitRecovery 500 / moveSpeed 300 / attackDelay 1500 / sight 300（`pvfCatalog.ts:2756-2786`）；`.atk` push aside 缺省 100（标签缺失）但存在却解析失败为 0（`:2956/2977`）；`.skl [level info]` 首值 1..32 否则空表；`.ani` delay 缺省 100ms 下限 16ms。
- **对象级**：`.atk` 整文件缺失 → 该攻击无属性；`.ani` 缺失 → 空帧占位；`.mob` motion 回退链（stay→move/attack/damage，damage→down→overturn）。
- **资源级**：NPK 子条目/IMG 帧缺失 → 空帧（rgba=null），不影响整图；音频缺失 → 静音；audio.xml 缺失 → 走直接路径兜底并告警。
- **引擎级**：engine 子项缺失 → 校验失败，不得运行（strict）；`engine=null` → pvf-only。
- **服务端权威**：服务端规则/掉落/经验/角色数据永不在客户端兜底（只显示服务端下发值）。

---

## 9. 资源 / 编码差异（L3，`assets.*` + `pvf.encoding`）

| 项 | A12 实测 | 配置字段 | 差异风险 |
|---|---|---|---|
| 文本编码 | 非 `.chn.` 用 CP949（韩文注释正常）；`.chn.str`（21 个）GBK 可解、CP949 失败；`string.lst` 两种都可（纯 ASCII 路径） | `pvf.encoding.{default,localized,localizedMarker}` | A5 可能编码/本地化后缀不同 |
| 路径 | CP949 解码、反斜杠→正斜杠、小写；PVF 内部相对路径相对所在脚本目录 | `pvf.encoding.path`；`resolveRelativePvfPath` | 大小写/分隔符已归一化 |
| NPK 容器 | `NeoplePack_Bill` 头 20 字节 + count×264（offset u32,size u32,name 256 字节 XOR key） | `assets.img.{npkMagic,npkNameKey}` | key 构造常量 `puchikon@neople dungeon and fighter ` + 补 DNF 至 255 + 末尾 0 |
| 图片根/优先级 | ImagePacks2（978，1709.6MB）在前，ImagePacks4（79，111.6MB，EX 技能补充）在后 | `assets.imageRoots/imagePrecedence` | `pvfWorker.ts:283-285` 已按 ImagePacks2-first |
| IMG 版本/像素格式 | v1（前缀 `Neople Image Fi…`）/v2/v4（v4 调色板）；fmt 0x0e ARGB1555、0x0f ARGB4444、0x10 BGRA8888；comp 0x05 未压缩、0x06 zlib；0x11 引用帧 | `assets.img.{versions,formats,compressions,refTag}` | 新版本若出现 fmt/comp/value 未支持 → 空帧 + 告警 |
| ANI | 二进制（117,679 个 .ani），极少数文本（首字节 `0x23 '#'`/`0x5b '['`，euc-kr）；标签表见字段表 | `pvf.scriptTypes[".ani"]` | 未知 tag 当前静默停止该帧属性扫描；需诊断 |
| 音频索引 | 根 `audio.xml`（UTF-8，无 BOM；XML 声明 `<?xml version="1.0"?>`），标签 MUSIC 170 / EFFECT 6445 / AMBIENT 571 / RANDOM 1298；MUSIC→`Music/*.ogg`；EFFECT→`SoundPacks/*.npk` 内 `sounds/...wav`；RANDOM 组随机选 | `assets.audioIndex` | 正则依赖 `ID` 在 `FILE` 前；A5 可能无 audio.xml |
| 根目录 | `ImagePacks2` `ImagePacks4` `SoundPacks` `Music` `Video` `fonts` `start` `Tenio` | `assets.{imageRoots,soundRoots,musicRoots,optionalRoots}` | `start` 为 TenProtect 启动器资源，Web 端丢弃 |
| OPFS/IDB 缓存 | 根 `dnf-a12-pvf-opfs-v1`、`dnf-a12-pvf-idb-v1`；pvf 文件按 `${pvfSha16}_${num}.bin`、NPK 头按 sha16、IMG raw 按 `${npkSha16}_${off}_${size}` | `compat` + D2 实现约定：命名空间包含 `profileId` + 指纹 | 旧根名写死 `a12`；跨版本共享会串 |
| manifest | `/api/update/manifest` → `files[{path,size,sha256,required}]`；`/api/update/file?path=` 支持 Range（206） | `assets.manifestApi`/`fileApi` | 缺失 `Script.pvf` → 抛错（`pvfWorker.ts:296-297`） |

---

## 10. 服务端权威数据（L4，`authority.*`）

**权威边界（写进 `authority` 与文档；D2 实现时照此判断）**

| 数据 | 所有者 | 客户端角色 | 来源 |
|---|---|---|---|
| 角色属性/等级/经验/金币/物品/技能学习/任务进度/疲劳/COF | 服务端 | 只展示；预测仅用于表现，最终以回包覆盖 | `0:2` 属性块、`0:19` 技能树、协议脚本 `scripts-ch12/` |
| 掉落/翻牌/强化/分解/经验表 | 服务端 | 展示结果 | 服务端 `pvf.dungeons/monsters` + 脚本 |
| 伤害/暴击/命中判定结果 | 服务端 | 客户端用同一 PVF 做表现预测；**最终数值以服务端为准** | 协议脚本 + `etc/etcparameter.etc [damage fomula constant]` |
| 等级上限 60、COF 阈值 100/步长 10、疲劳 156、体力恢复 60s/10、入口端口 7001 | 服务端（`RulesCatalog`；`data/*.ini` 可覆盖） | 只读；不缓存为事实 | `RulesCatalog.java:31/33/35/49/51/53/57` |
| 教程副本 10000 / 教程地图 61000 | 服务端默认（优先 `dungeon.lst` 的 `Tutorial/Tutorial.dgn`） | 只读 | `EtcCatalog.java:17/19` |
| 版本表/激活版本、脚本集（按 code）、文件清单、PVF 待应用变更 | 服务端（`client_versions`/`scripts`/`game_files`/`pvf_pending_edits`） | 读取（manifest/portal） | `V7__client_versions.sql`、`ClientVersionService` |
| 协议密钥/帧格式 | 版本侧（脚本集） | A12 `cmdKey` 仅供协议层使用，不写死在 a12Client | `a12Client.ts:7`、`CLIENT_COMPAT.md:14` |
| `data/*.ini`（server/disjoint/dungeon_tickets/sp_table/pvp_channels/schedule/village_siege…） | 服务端（`RulesCatalog`；实测 10 个文件） | 不读取、不缓存 | `data/` 目录 |
| `etc/serverparameter.etc`（教程奖励、经验参数） | 服务端（`EtcCatalog` 读取） | 不自行解析 | `EtcCatalog.java:34-72` |

**要点**：`RulesCatalog` 是服务端全局单例（不随 `client_versions` 切换），因此 `authority.rules` 在 A12/A5 相同；但 `data/*.ini` 在运行期可变，客户端只作为「服务端规则」展示，不能据此计算。`pvf.rules`/`pvf.etc` 服务端目录（`docs/PVF_CATALOGS.md`）与 Web 端 PVF 解析是两份实现，字段语义以阶段 A 与 IDA 为准。

---

## 11. 校验器与实测结果

**命令**（项目根）：

```powershell
node docs/design/tools/validate-profile.mjs
# PASS a12-baseline.profile.json (profileId=ch12, status=baseline; 9 项语义检查; provenance 67 条)
# PASS a5-draft.profile.json (profileId=ch5, status=draft; 8 项语义检查; provenance 20 条)
# 全部 2 个 profile 通过
# PASS resolution-cases: 8/8 通过（matched→mode 统一规则）
# exit=0（2027-01-01 rev2 实测）
```

**校验器检查项**：JSON Schema 子集（type/enum/const/required/properties/additionalProperties/pattern/minLength/minimum/exclusiveMinimum/minItems/items/oneOf/$ref；`oneOf` 失败时附各分支首条错误）；`status=baseline` 时 `engine`、`detect.pvf`、`detect.exe`、`detect.scriptVersion`、`detect.manifestVersion` 非 null；`provenance` 键必须解析到 profile 中存在的路径（支持含点/斜杠键）；`provenance` 覆盖 `compat.mustRevalidate`（容器项要求整组说明或全部非空叶子有证据；`null` 叶子可免）；`inheritable` 与 `mustRevalidate` 不重叠；`inherits` 可解析到存在的 profile；`pvf.scriptTypes[*].fieldTable` 文件与 JSON Pointer 命中。
**rev2 新增**：`combat`/`monster` 的 `coef`/`coefRange` 语义（`verified` 必须数字且不得 `fallback=true`；`provisional` 必须数字、`fallback=true`、baseline 禁止且路径必须登记在 `fallback-policy.json.provisionalFallbacks.entries`；`unverified` 必须 `value=null` 或 `min=max=null` 且不得 `fallback=true`；`coefRange` 要求 `min<=max`）；`engine=null` 的 profile 不得携带带数值的 `combat`/`monster` 系数（不继承 A12 系数）；`examples/resolution-cases.json` 的 `matched→mode` 统一规则回归（8 例；matchers 用 examples 全量 profile 映射）。

**负向测试基线（旧 5 项，仍在 rev2 中通过）**：

| 变异 | 校验器输出（摘要） |
|---|---|
| `engine.movement.walk.x = 0` | `$.engine: oneOf …；$.engine.movement.walk.x: 应 > 0，实际 0` |
| `engine = null` 但 `status=baseline` | `status=baseline 时 engine 不得为 null`；provenance 键在 profile 中不存在（多条） |
| 删除 `engine.hit.recoveryMax` 的证据键 | `mustRevalidate 项 "engine.hit" 缺少 provenance 证据` |
| 增加不存在的 `provenance["engine.nope"]` | `provenance 键 "engine.nope" 在 profile 中不存在` |
| `detect.pvf.sha256` 截断为 8 位 | `$.detect.pvf.sha256: 不匹配 ^[0-9a-f]{64}$` |

**rev2 变异（2027-01-01 实测，全部被拦截 exit 1；共 14 个 profile 变异 + 6 个 resolution-case 变异 = 20 个，连同基线正向 1 个，总计 21/21 符合预期；完整记录见 [validation-rev2.md](./validation-rev2.md)）**：

| 变异 | 期望拦截原因 |
|---|---|
| `combat.crit.rate = 0.28`（裸数字） | `oneOf` 0 分支（系数必须是 coef 对象/null） |
| `combat.crit.rate = {status:"verified", value:null}` | verified 必须 value 为数字 |
| `combat.scales.skillFlat = {status:"provisional", value:0.9}`（缺 fallback） | provisional 必须 fallback=true |
| `combat.variance.horizontal = {status:"verified", min:1.1, max:0.9}` | coefRange min>max |
| `combat.variance.vertical = {status:"unverified", min:0.8, max:1.2}` | unverified 必须 min=max=null |
| A12 baseline 中出现 `status:"provisional"` 项 | status=baseline 不允许 provisional 回退项 |
| A5 `combat.scales.skillFlat={verified,0.9}`（继承 A12） | engine=null 的 profile 不得携带带数值的 combat 系数 |
| A5 `monster.attackSpeed.permilleBase={verified,1000}` | engine=null 的 profile 不得携带带数值的 monster 系数 |
| 删除 A12 `provenance.combat` / `provenance.monster` | mustRevalidate 项 `combat`/`monster` 缺少 provenance 证据 |
| resolution-case `matched="default"` | matched 不在枚举内 + 使用了已取消的旧值 |
| `unknown-no-profile` 期望 `mode=pvf-only` | expect.mode 不符（实际 rejected） |
| `exact-a5-pvf-only` 期望 `mode=exact` | expect.mode 不符（实际 pvf-only） |
| `exact-a5-pvf-only` 期望 `engineConstantsAllowed=true` | expect.engineConstantsAllowed 不符（实际 false） |
| `unknown-no-profile` 期望 `engineConstantsAllowed=true` | expect.engineConstantsAllowed 不符（实际 false） |
| `exact-a12` 期望 `mode=pvf-only` | expect.mode 不符（实际 exact） |

**正向基线**：两个 profile 分别 9/8 项语义检查 PASS（A12 provenance 67 条，A5 20 条）；resolution-cases 8/8 通过：`exact-a12→exact/allowed`、`drifted-a12→drifted/allowed+warn`、`compatible-a12→compatible/allowed+warn`、`exact/drifted/compatible-a5→pvf-only/notAllowed+warn`、`unknown-no-profile→rejected/notAllowed+warn`、`unknown-with-a5-present→rejected/notAllowed+warn`。

> 说明：本机无 ajv / python `jsonschema`；校验器是手写子集实现，不保证覆盖 JSON Schema 全部关键字，仅用于本设计示例的自检与回归。D2 落地运行时应移植等价语义（或引入 ajv 时以 schema 文件为准做标准校验）。

---

## 12. A5 / 其他 PVF 兼容方案

### 12.1 A5（ch5）：草稿 → candidate → baseline

**现状（2027-01-01）**：`client-patch/DNF_test.exe` 存在（sha256 `1d04ba53…`，25,829,376 字节）；`scripts/`（212 文件）存在；`game-files/ch5`、`game-files/client` 均不存在，A5 的 Script.pvf/资源未落盘（t23 在做）。`ch5` 是内置版本，`ClientVersionService.rootFor` 对 DEFAULT(ch5) 用 `dnf.paths.game-root`= `./game-files/client`。

**已写入 `a5-draft.profile.json` 的项**：`profileId=ch5`、`status=draft`、`detect.exe={DNF_test.exe, 25829376, 1d04ba53…}`、`pvf` 编码与脚本类型（沿用容器规则）、`assets` 容器/img 规则、`authority` 的 versionTable/headers/scriptsDir(`scripts`)/rules/dataFiles、`compat.inherits=["ch12"]`、`fallbackPolicy="pvf-only"`、`driftPolicy="reject"`；`engine=null`、`combat=null`、`monster=null`、`detect.pvf=null`、`detect.manifestVersion=null`、`detect.scriptVersion=null`、`audioIndex=null`、`protocol.cmdKey=null`。

**继承白名单 `inheritable`**：`pvf.encoding`、`pvf.file`、`assets.img`、`assets.manifestApi`、`assets.fileApi`、`assets.imagePrecedence`、`assets.soundRoots`、`assets.musicRoots`、`assets.imageRoots`。**不得继承**（`mustRevalidate`）：`detect.*`、`engine.*`、`combat`、`monster`、`pvf.lists`、`pvf.ruleFiles`、`assets.audioIndex`、`authority.scriptsDir`、`authority.protocol.cmdKey`、`authority.rules`。校验器强制两者不重叠（`mustRevalidate` 里的项若出现在 `inheritable` 会报错）；`engine=null` 时校验器还禁止任何带数值的 `combat`/`monster` 系数（不继承 A12 系数）。

**晋级步骤（t23/t25 → D2）**：
1. 把 A5 客户端资源放到 `game-files/client`（或配置 `client_versions.game_root` 指向实际目录）；`client_versions.pvf_path` 留空或指到实际 Script.pvf。
2. 采集指纹：对 A5 `Script.pvf` 计算 size/sha256、用 `pvf_reader.py` 读头与条目数；读 `etc/etcparameter.etc` 的 `[script version]`、`[hit recovery max]` 等；采集 `audio.xml` sha256/大小；**逐扩展名统计条目数**；把以上填进 `detect`。
3. `engine`：必须对 `DNF_test.exe`（或 A5 客户端真实主程序）做与 A12 同等级的 IDA 实证 + 动态校准；在此之前保持 `engine=null`。禁止复制 A12 常量冒充。`combat`/`monster`：A5 系数同样未实测，保持 `null`；待 A5 PVF/主程序实证后再逐项写 `verified`（未证实项目继续 `null`/`unverified`，显式回退走 `provisionalFallbacks` 并告警）。
4. `pvf.lists`、`pvf.ruleFiles`：按 A5 PVF 实测填写；`authority.protocol.cmdKey` 由 t8/t21 补 A5 线格式后填写（不得用 A12 密钥）。
5. `status` 提升为 `candidate`，`fallbackPolicy` 改为 `inherit-with-warnings`（或 `strict` 视验收），跑校验器 → 通过后由 ch5-verifier/browser-qa 在真实 A5 资源上走通登录/选角/城镇/副本 → `status=baseline`。
6. `driftPolicy` 在候选期用 `reject`（指纹不稳），实测稳定后改 `accept-if-structure-ok`。

### 12.2 其他 PVF（同主程序 / 私服改版）与换 PVF 流程

场景 A：**同一 `DNF.exe`，换 `Script.pvf`（或服务端 `PVF_EDITING` 改写了 PVF）**
- 建 `client_versions` 行（如 `code=a12-xxx`）并指向新游戏目录/PVF；`scripts` 可 `cloneVersion` 自 `ch12`。
- 若新 PVF 改动很小：沿用 `ch12` 的 `engine`/`assets`/`authority`，只把 `detect.pvf.{sha256,size,entries,etcParameterSha256}` 改为新值 → 新 profile（`profileId=code`）或对 A12 profile 走 `driftPolicy=accept-if-structure-ok`（结构校验通过才继续，并记 `pvfDrift` 告警）。
- 若 PVF 字段缺失/新增：在字段表（t5 的 `analysis/pvf/*.json` + 本设计的消费视图）里加差异；`pvf.lists`/`ruleFiles` 更新；缺失走 §8.3 字段级回退并告警。
- `authority.rules`（服务端常量）不受 PVF 影响；PVF 中 `etc/etcparameter.etc` 的 4 个 hit 参数与伤害系数变化须同步 `engine.hit` 基线或由 t1/t2 复核。

场景 B：**换主程序（不同 `DNF.exe` 版本/改版）** → 等同 A5 流程：`engine` 必须重新实证，`detect.exe` 改新指纹；`combat`/`monster` 的 `verified` 系数（来自 EXE 常量与实证）必须重新核对，不得直接继承。

场景 C：**未知 PVF（无 profile 命中）** → `matched=unknown → mode=rejected`，不进入依赖引擎常量的玩法；提示「未识别的客户端版本，请在 client_versions 配置并补充 profile」。不得静默套用 A12；也不得因存在 pvf-only 档案就进入 pvf-only。

**换 PVF 操作检查单**
1. 服务端：`client_versions` 新建/指向新目录；`scripts` 准备好对应版本；激活（`activate` 会断线重连并重扫文件）。
2. 采集：`/api/update/manifest` 的 `Script.pvf` sha256/size + exe sha256 + audio.xml sha256；PVF 头/条目数/`[script version]`/扩展名计数。
3. 更新/新建 profile → `node docs/design/tools/validate-profile.mjs` 通过。
4. 一致性：`pvf.lists` 核心 .lst 存在；`etcparameter.etc` 必填标签存在；抽样解析 `.chr/.mob/.skl/.atk/.map/.ani`。
5. 冒烟：真实加载 `/webplay/`，走登录/选角/城镇/副本；对比关键数值（移动速度、受击、技能等级表）；诊断面板无 `error`。
6. 回滚：保留旧 `client_versions` 行与旧 profile；`activate` 回旧 code。

---

## 13. 给 D2 / t13 的实现契约（本轮不改源码）

**服务端（t8/服务端负责人，非本轮）**
- `/api/portal/status` 或 `/api/launcher/config` 增加 `clientVersion: "<code>"`（当前激活 `ClientVersionService.activeCode()`）；或新增 `GET /api/webplay/version` 返回 `{code, profileId, manifestVersion, pvfSha256, exe}`。让 Web 端拿**身份**而不是靠指纹猜。
- 可选：发布 profile 文件（如 `/api/webplay/profiles/<code>.json`）或随 `web-client` 打包静态 profile；manifest 可附 `profileId`。

**Web 客户端（D2）**
1. 新增 `versionProfile` 模块（建议 `web-client/src/versionProfile.ts` 或 `versions/`）：加载内置 profile（`ch12`/`ch5` + 将来 code）→ `resolveProfile({code, manifest, pvfHeader, fileHashes})` → 输出 `{profile, matched, mode, profileId, engineConstantsAllowed, warnings[], diagnostics[]}`。`matched ∈ exact|drifted|compatible|unknown`；`mode ∈ exact|drifted|compatible|pvf-only|rejected`（**取消 default/fallback**）；`engineConstantsAllowed = mode ∈ {exact,drifted,compatible}`；映射按 §6.2 与 `examples/resolution-cases.json` 回归。校验语义移植 §11 规则（含 rev2 coef 三态、engine=null 不继承 combat/monster）。
2. 启动顺序：`/api/portal/status`（拿 code/manifestVersion）→ `/api/update/manifest` → 读 PVF 头（已有 Range 读）→ 结构校验（§6.3）→ 选定 profile → 才进 `initEngine`；失败走遮罩提示。
3. `pvfWorker.ts`：`init` 消息携带 `profileId`/`pvfSha16`/`manifestVersion`；OPFS 根名与 IDB 名含 `profileId`（替换 `dnf-a12-pvf-opfs-v1`/`dnf-a12-pvf-idb-v1`）；`audio.xml`、NPK 根、编码规则从 `assets`/`pvf.encoding` 读。
4. `pvfFormat.ts`：ANI/IMG 容器规则从 `assets.img`/`pvf.scriptTypes[".ani"]` 读（`versions/formats/compressions/refTag/npkMagic/npkNameKey`）；按 t5 §8.1 修 4 处 ANI 差异（0x0B 值=6 改为 +4B；文本判定需前 64 字节 ASCII 无 NUL；补帧属性 0x01/0x18/0x1A；补全局 0x12 15B/0x1C u16；参考 `web-client/tools/ani_parser_v2.py`）；未知 tag 的上报改为诊断事件。`.atk [hit info]` 按行内 kv 解析（不是块）；`.mob [waiting motion]` 可选（t5 实测 533/1,135）。
5. `pvfCatalog.ts`：怪物缺省值、技能 level info 上限、`.atk` 缺省从 pvf 字段表读取；`JOB_CONFIG`/`GROWTYPE_EQU_BY_JOB`/`PVF_QUEST_NPC_IDS` 改为 profile/PVF 派生（`character/character.lst` + `.chr [job]`；`quest/quest.lst`）；`BASE_JOB_NAMES`/UI 表移到展示层或 profile。
6. `a12Client.ts`：`A12_KEY` 从 `authority.protocol.cmdKey` 取（A5 null 时不得连接频道，按 t21 的 A5 线格式实现）；频道显示名从服务端数据/配置。
7. `dungeonEngine.ts` + `web-client/core/sim`：物理/受击/伤害公式改用 `engine.*` 数值；`sim.Config` 由 profile 生成（Go 侧常量是可执行核验基线，不得与 profile 漂移）；`MoveSpeed/85` 归一化与 2.5/4.3/1.65/2.5 替换为 §7 公式。战斗/怪物系数从 `combat`/`monster` 读取：仅 `verified` 直接采用；`unverified/null` 禁用该效果或按 `fallback-policy.provisionalFallbacks` 显式回退并告警；`provisional` 使用必告警。`pvf-only`/`rejected` 不得进入依赖引擎常量（及 combat/monster verified 系数）的玩法；不得把 web 现状 0.28/1.5/±8%/1.65+0.13L/700..25000/`/260`/95+… 写入 verified。**顿帧 hit stop 无实证值，不得把 `hitstopScaleMs` 或 `core.json hitStop:60` 当顿帧实现。**
8. 缓存键：pvf 文件/NPK 头/raw/音频键保持 sha 内容寻址（已有），但根命名空间加 `profileId`；切换版本后旧缓存可保留（内容寻址），根目录按 profile 隔离。
9. 诊断上报：`profileId`、`matched`、`mode(exact/drifted/compatible/pvf-only/rejected)`、`engineConstantsAllowed`、`fallbackUsed[]`、`missingFields[]`、`provisionalFallbackUsed[]`、`pvfDrift` 旧/新 sha256 摘要；写入现有崩溃/日志通道（t9/verifier 可断言）。

**与其他任务的接口**
- t1/t4：`engine.*` 的权威数值（含 `.tvmp` 起跳 vz 动态校准结果）→ 更新 `a12-baseline.profile.json` 的 `engine.physics.jumpVzFromPvf` 或新增显式值；`provenance` 记录来源。
- t2：技能/伤害公式参数（`[damage fomula constant]` 26 系数语义、技能 `[static data]/[level info]` 列语义）→ 补充字段表与 `engine` 公式参数。t2 已确认暴击/背击/伤害合成未定位 → `combat.crit.*`/`combat.multiplier.*` 保持 `unverified(null)`，不得写成 verified。
- t5：`docs/reverse/pvf-data-fields.md`、`analysis/pvf/*.json` 作为 PVF 字段全量来源（t5 已 completed，2027-01-01）。对齐结果：`checkedExtensions=[.chr,.atk,.mob,.skl]`、`matched=91`、`missingInPvf=[]`；4 处修正已并入本设计与 `examples/pvf-fields-a12.json`（`.atk hit info` 行内 kv；`.ani` 0x0B 值=6 +4B；补 0x01/0x18/0x1A 与全局 0x12/0x1C；`.mob waiting motion` 非必填）。运行时 `pvfFormat.ts` 4 处缺陷留给 t13 按 t5 §8.1 修（参考 `web-client/tools/ani_parser_v2.py`）。
- t8/t21：A5 协议（`authority.protocol.cmdKey`/帧格式）与 `clientVersion` 公开字段。
- t23/t25：按 §12.1 晋级 `ch5` profile。

---

## 14. 未决问题与风险

1. **起跳 vz**：`sub_1FB4D77` 在 `.tvmp` 不可静态反编译；当前用 `.chr [jump power]`（A12 gunner 490）经 t4 动态校准，`physics.jumpVzFromPvf=true` 是显式待校准项。
2. **ANI 标签表（t5 已收尾）**：旧 `web-client/tools/ani_parser.py` 只覆盖约 59% 且标签表与实证冲突，**不可作为事实源**。t5 实测（`ani_parser_v2.py`，117,633 二进制全部对齐/22 文本/24 空/0 错误）：运行时 `pvfFormat.ts` 标签表整体正确，但有 4 处缺陷（0x0B 值=6 应 +4B（6 个 veiledcut）；文本判定需前 64 字节 ASCII 无 NUL（9 个二进制误判文本）；补帧属性 0x01/0x18/0x1A（1,056 文件）；补全局 0x12 15B/0x1C u16（232 文件）），合计 1,187 个二进制受影响 → t13/D2 按 `docs/reverse/pvf-data-fields.md §8.1` 修；本设计只记录字段契约与对齐结果。
3. **条目数 205,111 vs 205,087**：audit 报告旧值 205,087；本次 `pvf_reader.py` 实测 205,111（头 `fileCount` 一致）。以实测为准，审计文档待更新。
4. **服务端不暴露激活 code**：当前 Web 端无法直接知道 ch12/ch5（`/api/portal/status` 无 `clientVersion`）；短期靠指纹，长期需服务端返回（§13）。
5. **A5 资源缺失**：`game-files/ch5`/`game-files/client` 均不存在；A5 profile 的 pvf/音频/engine/协议全部 null —— 需要 t23 落盘后再实测，不能靠猜。
6. **PVF 被编辑后 sha 漂移**：`PVF_EDITING.md` 表明服务端可改写 Script.pvf；`driftPolicy` 处理需 D2 实现结构校验后才能启用；否则 A12 profile 会在每次 PVF 编辑后失配。
7. **`RulesCatalog` 全局单例**：`authority.rules` 在 A12/A5 相同（服务端代码默认值 + data/*.ini）；若后续让 `RulesCatalog` 按版本切换，本 profile 的 `authority.rules` 需同步改为 per-code。
8. **`PVF_QUEST_NPC_IDS` 等硬编码集合**：换 PVF 必然漂移；D2 必须改为运行时从 `quest/quest.lst` 派生（本设计标为 must-fix）。
9. **UI/展示层常量**（画布 960×480、槽位比例、`UI_IMGS`/`WORLD_AREA_NAMES` 等）不在本轮 profile 段内；后续若要换皮肤/换 PVF 显示一致，可加 `presentation` 段（schema 扩展点：`additionalProperties:false` 需同步放开）。
10. **JSON Schema 校验器非标准**：本机无 ajv/jsonschema；`tools/validate-profile.mjs` 是子集实现。D2 若引入 ajv，按 `schemas/version-profile.schema.json` 做标准校验即可（schema 本身是 draft 2020-12 合法 JSON Schema；`oneOf` 的 null 分支与 `minLength` 共存按 2020-12 语义只在字符串上生效）。
11. **`pvf.encoding.localized`**：A12 实测 21 个 `.chn.str` 为 GBK；其它 PVF 可能用 `.chn.` 不同后缀或 UTF-8 → `localizedMarker` 可配置；profile 校验需检测编码失败时按 `fallbackFrom` 告警。
12. **战斗/怪物系数多数未实证（rev2）**：t2 明确暴击率/暴击倍率/背击/技能倍率/冷却钳制的合成公式未在 DNF.exe 定位；t3 明确怪物速度换算（U4）、硬直（U6）、HP/伤害公式/攻击距离未实证。因此 A12 `combat.crit.*`/`combat.multiplier.*`/`combat.cooldown.*`、`monster.moveSpeed.toPxPerSec`/`rhythm.*`/`damage.*`/`hitRecovery.*`/`reachPx.*` 全部 `unverified(value=null)`；web 现状值只在 `fallback-policy.provisionalFallbacks` 登记为显式回退（必须告警），不得当 PC 事实。待 t2/t4 动态校准或后续逆向补充后再标 `verified`。
13. **hitstop 更正**：`engine.hit.hitstopScaleMs` 是遗留名（受击硬直换算 333.0），不是顿帧。t1/t34 更正：A12 全量 `.atk` 无 `[hit stop]` 标签；`CAttackInfo+228` 是 `[human active status rate]`；`web-client/tests/core.json` 的 `hitStop:60` 是 `extract_pack` 工具默认值。独立顿帧常量未定位，profile 不写 `hitStop` 实证值；缺失时禁用/显式回退告警。
14. **t5 对齐结果**：`analysis/pvf/fields-a12.json` 的 alignment：matched=91，checkedExtensions=[.chr,.atk,.mob,.skl]，missingInPvf=[]；已同步至 `examples/pvf-fields-a12.json.alignmentWithT5` 与本文 §8.2。

---

## 15. 文件清单与复现

| 文件 | 说明 |
|---|---|
| `docs/design/versioned-pvf-schema.md` | 本文档 |
| `docs/design/schemas/version-profile.schema.json` | profile JSON Schema（draft 2020-12） |
| `docs/design/examples/a12-baseline.profile.json` | A12 基线 profile，67 条 provenance；rev2 填 combat/monster 的实证项，其余 unverified(null) |
| `docs/design/examples/a5-draft.profile.json` | A5/ch5 草稿（engine/combat/monster/pvf null，继承白名单不含 combat/monster） |
| `docs/design/examples/pvf-fields-a12.json` | PVF 字段消费视图（13 类脚本）；含 t5 alignment（matched=91, missingInPvf=[]）与 4 处 t5 修正 |
| `docs/design/examples/fallback-policy.json` | 回退/漂移策略枚举、matched→mode 统一映射、provisional 回退登记表、缺失回退矩阵 |
| `docs/design/examples/resolution-cases.json` | matched→mode 回归样例 8 例（exact/drifted/compatible/unknown → pvf-only/rejected） |
| `docs/design/tools/validate-profile.mjs` | 零依赖校验器（含 rev2 coef 语义、provisional 登记、engine=null 不继承、resolution-cases 回归） |
| `docs/design/validation-rev2.md` | rev2 校验实测记录（正向输出 + 21 个变异/回归样例结果 + 复现命令） |

**复现校验**：

```powershell
node docs/design/tools/validate-profile.mjs          # 2 个 profile 通过 + resolution-cases 8/8
# 实测（rev2）：A12 9 项语义检查/67 条 provenance；A5 8 项/20 条；exit=0
# 变异样例（临时目录，不写入仓库）：21/21 符合预期（基线正向 1 + profile 变异 14 + resolution 变异 6），记录见 validation-rev2.md
```

**实测采集命令摘要（用于复核 A12 值）**
- 指纹：`Get-FileHash game-files/ch12/Script.pvf -Algorithm SHA256`；`Get-FileHash game-files/ch12/DNF.exe -Algorithm SHA256`；`Get-FileHash client-patch/DNF_test.exe -Algorithm SHA256`；`Get-FileHash game-files/ch12/audio.xml -Algorithm SHA256`。
- PVF 头/条目：`pvf_reader.py`（`web-client/tools/`）读 header（guidLen、formatVersion、treeLength、treeKey、fileCount、legacyXor）与 `len(entries)`、扩展名计数；`etc/etcparameter.etc` 解 CP949 读 `[script version]`/hit 参数/`[damage fomula constant]`。
- 清单：`GET /api/update/manifest`、`GET /api/portal/status`、`GET /api/launcher/config`、`GET /api/patch/info`（本机 127.0.0.1:8080，服务端 2027-01-01 运行中）。
- 引擎常量：`analysis/ida/KEY_FUNCTIONS.md`（地址/值/公式）与本轮 read 的 `sim.go:60-84`、`web-client/docs/00_audit_report.md:95-111`。

> 附注：阶段 A 字段表（t5）已于 2027-01-01 completed：`docs/reverse/pvf-data-fields.md`、`analysis/pvf/*.json`（含 `fields-a12.json`）。对齐结果 `matched=91`、`checkedExtensions=[.chr,.atk,.mob,.skl]`、`missingInPvf=[]`；4 处修正（`.atk hit info` 行内 kv、`.ani` 0x0B 值=6 +4B、补 0x01/0x18/0x1A 与全局 0x12/0x1C、`.mob waiting motion` 非必填）已并入 `examples/pvf-fields-a12.json` 与本文 §8.2。运行时 `pvfFormat.ts` 的 4 处 ANI 缺陷留给 t13/D2 按 t5 §8.1 实施；本设计只记录契约，不改运行时源码。
