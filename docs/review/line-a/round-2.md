# 线 A 独立审查 · 第 2 轮（复审 t41）

- 任务：`t42`（review round 2）；被审任务：`t41`（repair-round-2，web-engineer-1，修复 t16 的 R1-A1..A10）。
- 审查者：`reviewer`；attempt `0c1ff1ff-34ef-4ffb-9957-5d9aa4b15e7e`。
- 审查时间：2027-01-01 06:12–06:35（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`，HEAD `c25029d` + 未提交并行线改动。
- 依据：`docs/design/web-parity-plan.md` §4.1/§5（t11）、`docs/design/versioned-pvf-schema.md`（t6：`manifestVersion` 不做版本身份、`detect.pvf.sha256` 为内容指纹）、`docs/reverse/motion-physics.md`（t1）、`docs/compare/web-vs-pc.md`（t10）、`docs/impl/line-a-physics.md`（t41 修订，248 行）、`docs/verify/line-a/report.md`（t41 更新）、`docs/review/line-a/round-1.md`（t16）。
- 写范围：仅 `docs/review/line-a/round-2.md`（本文件）。未改产品源码、测试、构建产物；独立重编与重生成产物只写入 `%TEMP%\t42-review-cc01b396\`。

## 0. 结论（verdict）

**`needs_revision`**。

t41 对 t16 R1-A1..A10 的修复整体真实落地：起身无敌守卫与 05 golden 已闭环（探针 exit 0 OK）、两内核受击/倒地状态机已统一并有逐帧对拍、hurtbox 宽度两内核同式、掉落物/投掷物/无敌值/兜底已入 profile、`floatRandom` 文案与生成脚本修正、warnings 已接线、出厂 exe 与源码重编字节一致；本轮所有 verify 命令与测试均通过，独立重编 wasm/exe 与仓库字节一致，重生成的 5 个 golden 与仓库逐字节一致。

但存在 **2 个 high 级新问题**，必须再修一轮：

1. **R2-A1（high，t41 新引入）**：运行时版本识别函数 `identifyPhysicsProfileId` 以 `manifestVersion`（清单摘要）作为版本身份。而 profile 自身 notes、t6 schema 与 `GameFileService.recomputeVersion()` 都表明该值随游戏目录**任何**非 ignore 文件的 path+sha256 变化；PVF 编辑/一键应用会 `refreshFile → recomputeVersion` 改变它。结果：换 PVF、编辑 PVF、任何补丁文件更新后，`main.ts` 的识别返回 `null` → `showVersionReject` 直接拒绝进入玩法，与「换 PVF 兼容」和 `ch12.compat.driftPolicy=accept-if-structure-ok` 相悖；ch5 的 `detect.manifestVersion=null`，服务端总会返回非空 `manifestVersion`，且不匹配时不回退 exe 指纹，因此真实 A5 资源到位后也无法被识别为 ch5（应走 `pvf-only` 固定提示）。t41 另写了一个只按 manifestVersion/exe 文件名的简化识别器，未复用 t13 已落盘的 `resolveVersionProfile`/`fingerprintFromManifest`（PVF sha256/exe sha256/driftPolicy/结构校验）。
2. **R2-A2（high）**：枪手普攻仍写死 `launchVz: isHandCannon && comboStep===3 ? 3.8 : 0` 与 `reaction: ... 'down' : 'damage'`（`dungeonEngine.ts:1588-1589`），未读 `.atk`；`character/gunner/attackinfo|atattackinfo` 下存在 151 个 `.atk`（含 `attack1.atk`/`attack2.atk`）。这是 R1-A2 同类问题：硬编码 A12 值、不可被 profile/ch5 覆盖、换 PVF 不生效，浏览器运行的枪手普攻仍不受数据驱动。

另有 3 条 medium/low 级残留（首击异步回退与测试覆盖缺口、`hitstunAfterHitMs` 未消费且 320 仍硬编码、文档/注释计数与行号失准、Go `Reset()` 不清理 warnings、TS/Go 伤害合成差异等）。按契约，high 存在 → verdict=`needs_revision`。

## 1. 复审方法

- 只读核对 t41 改动（`sim.go`、`physicsProfile.ts`、`dungeonEngine.ts`、`main.ts`、`pvfCatalog.ts`、`tools/gen-profile-data.mjs`、`tests/physics`、`tests/baseline`、`core/cmd/*`、profile JSON、文档）。
- 复跑契约 verify 三条命令、t14 四个探针、`tests/physics`、`tests/baseline`、浏览器加载冒烟。
- 独立重编 `cmd/wasm`、`cmd/golden`、`cmd/diff_runner` 到临时目录并与仓库二进制比对 SHA-256；独立运行 `golden.rebuilt.exe` 重生成全部 golden（含 `tests/golden/line-a/05_wakeup_invuln.jsonl`）并逐字节比对；独立验证 `profileData.ts` 生成结果。
- 针对 R2-A1：实测 `identifyPhysicsProfileId` 的 5 组输入；读 `src/data-pvf/profileResolver.ts` 的 `fingerprintFromManifest`/`resolveVersionProfile`；核对 `GameFileService.recomputeVersion()`、`PvfApplyService.refreshManifest/refreshFile` 与 `LauncherController.config()`。

## 2. 结构化 findings（第 2 轮）

| id | severity | file:line | problem | requiredFix |
|---|---|---|---|---|
| R2-A1 | **high** | `web-client/src/data/physicsProfile.ts:484-505`（`identifyPhysicsProfileId`；调用方 `web-client/src/main.ts:426-439`） | **运行时版本识别以 `manifestVersion` 为身份**。`identifyPhysicsProfileId` 先按 `detect.manifestVersion` 精确匹配；`manifestVersion` 存在但不匹配即 `return null`（不再用 exe 指纹）。但：① `ch12.profile.json:6` notes 明说「`detect.manifestVersion` 是采集时的清单摘要，随游戏目录文件变化会改变，**不是版本身份**；身份以 profileId + `detect.pvf.sha256` 为准」；② t6 文档 §6 表：`manifestVersion`「**不稳定**（游戏目录任何文件变化即变，如补丁同步）… **不做版本身份**」；③ 服务端 `GameFileService.recomputeVersion()`（`src/main/java/com/dnfcn/server/update/GameFileService.java:213-225`）对 cache 中所有非 ignore 的 path+sha256 求摘要，PVF 编辑/一键应用会 `PvfApplyService.refreshManifest → refreshFile → recomputeVersion`（`PvfApplyService.java:400-440`）改变它，任何补丁/上传/删除文件同样改变；④ 实测：`{manifestVersion:'deadbeef00000000', exeFile:'DNF.exe'}` → `null`；`{manifestVersion:'deadbeef00000000', exeFile:'DNF_test.exe'}` → `null`；⑤ ch5 profile 的 `detect.manifestVersion=null`、`detect.exe={DNF_test.exe, sha256 1d04ba53…}`，而 `/api/launcher/config` 始终返回当前清单版本（非空），故真实 A5 资源到位后 `manifestVersion` 与 ch5 的 null 不匹配 → `null` → `showVersionReject('未识别')`，不会进入 `pvf-only` 固定提示，也不会被识别为 ch5；⑥ 未使用 t13 已落盘的 `src/data-pvf/profileResolver.ts`（`fingerprintFromManifest`：从 `/api/update/manifest` 的 `files[]` 取 `Script.pvf` sha256/size、exe sha256；`resolveVersionProfile`：PVF sha256/exe sha256/exact→drifted→compatible、`driftPolicy`、`engineConstantsAllowed`），另写的简化识别器与 t6/t11 契约不一致。**后果：换 PVF、编辑 PVF、或任何清单文件变化后，当前 A12 也被拒绝进入玩法，直接破坏「换 PVF 兼容」；ch5 无法识别。** 当前环境 manifestVersion 恰为 `c09ef03c5178c861`（实测 `/api/launcher/config` 与 `/api/update/manifest` 一致），所以本轮命令与浏览器加载未暴露。 | 以内容指纹为版本身份：启动时取 `/api/update/manifest`（已有 `Script.pvf sha256=eae8983d…`、`DNF.exe sha256=f8cb4d4e…`，实测可取），用 `fingerprintFromManifest` + `resolveVersionProfile`（或等价实现）按 `detect.pvf.sha256/size` + `detect.exe.sha256` 匹配；`manifestVersion` 仅作诊断/缓存键（值变化但 PVF/exe 未变 → 仍应 `exact`/`compatible` ch12，记告警）；`drifted`（PVF sha 漂移且 `driftPolicy=accept-if-structure-ok` 且结构校验通过）允许并告警；`unknown` 才 `rejected`；ch5 通过 exe sha256（`DNF_test.exe` `1d04ba53…`）识别 → `engine=null` → `pvf-only` 遮罩。补单测：① manifestVersion 变化但 PVF/exe 指纹未变 → 仍 ch12（exact 或带告警）；② PVF sha 变化且 driftPolicy 允许 → ch12 drifted + 告警；③ `manifestVersion` 任意非空 + exe `DNF_test.exe`（sha 匹配 ch5）→ ch5→pvf-only；④ 未知 → rejected。同步 `docs/impl/line-a-physics.md` §11 与 `docs/verify/line-a/report.md` 的 F3 描述。 |
| R2-A2 | **high** | `web-client/src/dungeonEngine.ts:1588-1589`（`performNormalAttack` 枪手分支；`launchVz` 于 `damageSingleMonster` :3611 施加） | **枪手普攻仍硬编码 A12 式参数**：`launchVz: isHandCannon && this.comboStep === 3 ? 3.8 : 0`、`reaction: isHandCannon && this.comboStep === 3 ? 'down' : 'damage'`，未读 `.atk`。PVF 中 `character/gunner/attackinfo/attack1.atk|attack2.atk` 与 `atattackinfo/attack1.atk|attack2.atk` 均存在（`analysis/pvf/scripts/atk.json` 共 151 个 gunner attackinfo 文件；`tests/core.json` 无 `gunner.attacks`，Go golden 也未覆盖枪手）。同 R1-A2 的缺陷类别：硬编码、不可被 profile/ch5 覆盖、换 PVF 不生效；且枪手普攻开火（`normal_shot`）为走 `peekPvfAtk` 的剑士分支之外的一条独立路径。t12 acceptance 第 4/5 条要求全职业/全路径数据驱动；t41 只修了剑士。 | 枪手普攻同样经 `peekPvfAtk`（路径按 `basicAttackAtkPath` 的 job 0..7 表或 body 层 layerDir 推导）读 `.atk` 的 `damageReaction`/`liftUp`/`damageBonus`/`pushAside`；`launchVz` 统一为 `[lift up]` px/s × `liftUpVz.scale`；`.atk` 未就绪走 profile `lineA.attackFallbacks`（为各职业/普攻段补充条目，或至少对 `gunner.attackinfo/attack1..3` 同值）并 `console.warn` 去重；给 `tests/physics` 增加枪手普攻（含手炮第 3 段）的 .atk/回退对照断言；如确需保留旧值，必须在 `docs/impl` §9 逐项登记 provisional 并说明不可被版本配置覆盖的原因。 |
| R2-A3 | medium | `web-client/src/pvfCatalog.ts:3023-3029`（`peekPvfAtk`）；`web-client/src/dungeonEngine.ts:1599-1627`；`web-client/tests/physics/physics.test.ts:496-515` | **首击异步回退**：`peekPvfAtk` 未命中时 `void this.loadPvfAtk(norm)` 后返回 `null`，因此每个普攻段第一次（及加载完成前的若干次）必定走 `profile.lineA.attackFallbacks`（即 `tests/core.json` 的 A12 值），PVF `.atk` 直到后续攻击才生效；没有进入副本/选角时预载。换 PVF 后**首击**仍用 A12 fallback 值，与「换 PVF 后数据驱动」有偏差。另：`physics.test.ts:496` 只断言 `attackFallbacks === core.json` 与纯函数 `computeHitReaction`/`liftUpVz` 的值，**没有测试 `peekPvfAtk → 字段 → melee → damageSingleMonster → stepMeleeFrameHit` 的真实接线**（R1-A2 的运行时路径无集成覆盖）。 | 在进入副本（或登录后/首次加载 rig）时对 `basicAttackAtkPath` 的 attack1..3 执行 `await loadPvfAtk`/预载；或在命中时刻若 `atkReady` 未命中则等待加载完成再取参数（避免首击 A12 值）；至少把「首击回退」写入 `docs/impl` §9 并说明窗口；补一个可运行的接线测试（用 `atkParser`/`PvfAtkDef` 构造 `.atk` 文本 → 断言 TS 普攻得到的 reaction/liftUp/damageBonus 来自 `.atk` 而非 fallback）。 |
| R2-A4 | low | `web-client/src/dungeonEngine.ts:3644`（`aiCooldownMs = Math.max(..., hit.delayMs > 0 ? hit.delayMs : 320)`）；`web-client/src/data/physicsProfile.ts:333`、`src/data/profiles/ch12.lineA.json:94` | `flags.hitstunAfterHitMs`（320）已写入 profile 并由 `physicsProfile.ts` 解析，但 **`src/dungeonEngine.ts` 中无任何消费点**（`rg hitstunAfterHitMs src/dungeonEngine.ts` 无结果）；`320` 仍硬编码在 `aiCooldownMs` 兜底。`docs/impl` §9#16 称「TS 兜底 `fallbacks={hitRecoveryMs:500,hitstunAfterHitMs:320}`：仅 `.mob hitRecovery` 缺失/硬直缺失时使用」，与实际不符（`hitRecoveryMs` 已用，`hitstunAfterHitMs` 未用）。 | 将 `:320` 改为 `this.profile.lineA.fallbacks.hitstunAfterHitMs`，或删除该字段并更正 `docs/impl` §9#16/§12；同步 `profileData.ts`（`gen-profile-data.mjs` 重生成）与单测。 |
| R2-A5 | low | `docs/impl/line-a-physics.md:3`、`:18`、`:204-219`、`:246`；`web-client/src/data/physicsProfile.ts:763`；`web-client/src/dungeonEngine.ts:3692` | 文档/注释失准：① `physicsProfile.ts:763` 注「Go profile.go:645-652 同式」，实际 `StandUpInvincibleTicks` 在 `core/sim/profile.go:662-669`（t41 新增行后偏移；docs §12 也写 645-652）；② `docs/impl` §1（:18）仍写「21 + 2 项通过」、§10 命令块（:214/:216）仍写「21 + 2 tests」「13/13 通过」，与同一文件 :219 t41 复测「26/26 + 3/3、14/14」及实测（29 tests、14 tests）不一致；③ `docs/impl:3` 写「t41 修订（**2026-01-01**）」应为 2027-01-01（§10 :219 为 2026-01-01 同样笔误）；④ `src/data/physicsProfile.ts:853` 与 `dungeonEngine.ts:3692` 引用「docs/impl/line-a-physics.md §5.4」，但该文档没有 §5.4 标题（t41 段落只在 §5 内）；⑤ `docs/impl:204` §9#18 写「GoblinData.Depth 仅校验/告警……`.mob floatingHeight` 与 `.ani 0x0E` 帧框逐帧 hurtbox 接入明确划归 t20」，可保留，但 R1-A4 要求的「golden 浮空怪场景」未在 t20 清单中显式登记。 | 修正行号/计数/日期；在 `docs/impl` 增加 `#### 5.4 受击-倒地统一约定`（或删除两处 §5.4 引用）；把「golden 浮空怪场景（width>44、floatingHeight、0x0E）」写入 t20 待办/§9#18。 |
| R2-A6 | low | `web-client/core/sim/sim.go:226-252`（`Reset`） | `World.Warnings`/`warnSeen` 在 `Reset()` 中未清空（只 `w.Events = nil`）。`DnfCore.reset()` 后 `warnings()` 仍返回旧告警，同一告警在重置后的世界不再输出（`warnOnce` 已记录）；对「每次重放独立告警」的测试/诊断语义有偏差。 | 在 `Reset()` 中按产品语义重置 `Warnings`/`warnSeen`（若告警是 per-world，则清空两者；若需保留历史，则在文档写明并改名），补 `Reset` 后 `warnings()` 的单测。 |
| R2-A7 | low | `web-client/src/dungeonEngine.ts:1630-1632`（TS `baseAtk * mult * (1 + damageBonus/100)`）；`web-client/core/sim/sim.go:467`（Go `baseDmg + info.DamageBonus + RNG`） | 两内核伤害合成公式不同：TS 把 `[damage bonus]` 作为百分比乘区（attack1 -15% → ×0.85、attack3 +20% → ×1.20），Go 为加法（95-15=80、165+20=185）并叠加 RNG；t41 起 TS 普攻伤害相对 t12 发生变化（attack1 降低、attack3 提高），浏览器行为改变。`docs/impl` §9#17 已声明「两内核伤害合成公式统一归线 B/t20」，但无对照测试，也未在 `docs/compare`/验收矩阵标注该行为变化。 | 在文档中把「TS 普攻 damageBonus 百分比并入」记为 t41 行为变化（provisional/归 t20），或暂与 Go 对齐；给线 B/t20 增加两内核伤害对照用例（同 `.atk` 输入）；不得把 TS 百分比式当作 A12 实证。 |
| R2-A8 | low | `web-client/tools/wasm_diff_runner.mjs:33`（`fs.readdirSync(goldenDir).filter(*.jsonl)` 不递归）；`web-client/tests/baseline/wasm-golden.test.mjs:17-33`（固定 4 文件名与 4 files/900 frames 断言） | 新增的 `tests/golden/line-a/05_wakeup_invuln.jsonl` 未纳入 `npm run test:wasm` 与 `wasm-golden.test.mjs` 的 wasm 对拍（runner 只扫顶层 4 个 `.jsonl`）；05 仅由 `tests/baseline/golden-fixtures.test.mjs` 做指标断言（JS 侧指标，不经过 wasm）。本复审手动调用 `DnfCore.replayGolden(05)` → `ok:true, frames:240`，功能上通过；但若将来 Go 内核回归，`npm run test:wasm` 不会自动拦住 05。 | 扩展 `wasm_diff_runner.mjs` 递归扫描 `tests/golden/**/*.jsonl`（或显式加入 `line-a/05_wakeup_invuln.jsonl`），相应更新 `wasm-golden.test.mjs` 的期望（4 files/900 frames 变为 5 files/1140 frames 或新增独立断言），保持 STDOUT 约定一致。 |
| R2-A9 | low | `web-client/src/main.ts:418-431`（`fetch('/api/launcher/config')` 失败 → `cfg={}` → `identifyPhysicsProfileId({null,null})` → `null` → `showVersionReject`） | `/api/launcher/config` 网络失败/非 2xx 与「客户端版本未识别」被合并为同一条 rejected 遮罩（提示「未识别（manifestVersion=无，exe=无）」），没有区分「配置接口暂时不可用/可重试」与「确实未识别版本」；对正常 A12 用户，一次接口抖动即进入永久遮罩（无重试）。 | 区分获取失败（提示重试/网络错误，可重试按钮）与识别失败（rejected 遮罩）；或失败时回退到 `/api/update/manifest` 取指纹；在 `docs/impl` 说明该决策。 |
| R2-A10 | low | `docs/impl/line-a-physics.md:204`（§9#18） | R1-A4 修复要求中的「golden 浮空怪场景（width>44 / floatingHeight / 0x0E 帧框）」未补；t41 仅做 width 的单测，depth/floatingHeight/0x0E 以文档「降级 t20」处理，未写入 t20 的显式验收项（与 R2-A5 第⑤合并处理即可，独立列出以便追踪）。 | 在 t20 任务/验收矩阵登记 golden 浮空怪场景与 `.ani 0x0E` 帧框 hurtbox 的验收，或在本轮补一个最小浮空怪 golden；不得在未登记的情况下视为已覆盖 BOX-03。 |

> 阻塞/高等级判定：R2-A1、R2-A2 为 **high** → verdict=`needs_revision`。

## 3. t16 R1-A1..A10 逐项关闭状态

| R1 | t41 声称 | 复审结论 | 复核证据 |
|---|---|---|---|
| R1-A1 Go 起身无敌未拦截 | 已修 | **closed（通过）** | `sim.go:429-438` 命中判定加 `g.InvulnTicks <= 0`、`:450-452` `applyPlayerHit` 早退、`AttackHitMask` 不被窗内攻击置位；`node scripts/line-a/invuln-probe.mjs` → `OK: Go 内核在无敌窗口内拦截了命中`（exit 0；183 帧起身后 hp 恒 802，窗后 220 帧命中）；`05_wakeup_invuln.jsonl` 240 帧（f183 idle hp802、f184 attack1 hp802、f214 hp802、f220 hit hp680、f240 idle hp680），独立重生成与仓库 MATCH；baseline 新增断言通过。 |
| R1-A2 TS 普攻 reaction/launchVz 写死 | 已修（剑士） | **partially closed** | 剑士：`dungeonEngine.ts:1594-1640` 经 `basicAttackAtkPath`→`peekPvfAtk` 读 `damageReaction`/`liftUp`/`damageBonus`/`pushAside`，`attack3` liftUp 300 → `vz=300 px/s` 与 Go 相同单位（`vz0=liftUp×scale`，仅乘一次）；`physics.test.ts:496-515` 对照 core.json 与 golden 04（vx 800/400、vz 300）通过。**但** 枪手普攻仍写死（R2-A2）、首击异步回退（R2-A3）、真实 PVF→TS 接线无集成测试（R2-A3）。 |
| R1-A3 down 分支/浮空状态名双内核分叉 | 已修 | **closed（通过）** | `physicsProfile.ts:889-959` `stepMonsterHurtTick` 镜像 `sim.go:673-755`（hit 落地→down、StateDown 不消费 accel 仅 `vx*=downFriction`、hitstunTicks 只在 grounded 递减、downTicks 用尽→idle+wokeUp）；`dungeonEngine.ts:3660-3729` 受击/倒地分支调用该纯函数并跳过前置通用垂直积分；`physics.test.ts:438-495` 118→183 逐帧、`wasm-crosscheck.test.ts:210-...` 119→190 逐帧与 golden 04/Go wasm 一致；本轮 29/29 通过。 |
| R1-A4 hurtbox 未读 .mob width | 已修（depth/0x0E 降级） | **closed（width）/ 降级项部分** | `sim.go:321-354` 非玩家 `width := w.Data.Goblin.Width` → `halfW=max(22, round(width/2))`、width≤0 回退+`warnOnce`、Depth≤0 告警；`physicsProfile.ts:841-846` 同式 `mobHurtHalfWidth`；`dungeonEngine.ts:3486-3502` 使用并告警；`physics.test.ts:392-407` width=36/100 未命中→命中。depth/floatingHeight/0x0E 与 golden 浮空怪未做（R2-A10；文档 §9#18 登记降级 t20）。 |
| R1-A5 掉落物/投掷物 vz、invuln 等未入 profile | 已修 | **mostly closed；残留 R2-A4** | `ch12.lineA.json` 新增 `droppedItemGravityPxPerSecSq=1980`、`projectileGravityPxPerSecSq={stinger:900,grenade:1512}`、`invuln={2000,1500,1300,650}`、`fallbacks={500,320}`、`attackFallbacks`（三副本一致）；TS 引用 `dungeonEngine.ts:1117/3062/3164/3589/985/2537/2619/3752`；Go `rawLineAJSON` 解析（`profile.go:190-202`）；`physics.test.ts:517` 断言；均标 provisional 并登记 §9#15/16（§9#16 的 hitstun 未消费 → R2-A4）。 |
| R1-A6 版本切换未接线 / register 缺失 | 已修 | **wiring closed；但引入 R2-A1（high）** | `main.ts:416-446` 读 `/api/launcher/config` → `identifyPhysicsProfileId` → `loadPhysicsProfileDetailed` → `setPhysicsProfile`/`setKeyConfig`，rejected/pvf-only → `showVersionReject` 停在遮罩（:506-512）；`physicsProfile.ts:470-472` `registerPhysicsProfile`；`physics.test.ts:408-436` 覆盖 ch12/ch5/未知/注册/ch99；ch5 未注册时 `pvf-only`（实测 `loadPhysicsProfileDetailed('ch5')` → profile null、mode pvf-only）。**但识别身份用 manifestVersion，见 R2-A1。** |
| R1-A7 floatRandom.source 文案 | 已修 | **closed（通过）** | 三份副本 source 均为「仅配置记录、运行时未消费（待 t20/t4）…」（实测 `a==b`、`profileData.ts` 含）；`tools/gen-profile-data.mjs` 生成结果与仓库 `profileData.ts` 逐字节一致（本轮独立重算 `gen matches repo: true`，40,096 B）；`physics.test.ts:517+` 断言 source 匹配 `/仅配置记录/`。 |
| R1-A8 HitResult.warnings 丢弃 | 已修 | **closed（通过）；R2-A6 观察** | TS `dungeonEngine.ts:3592-3598` 读 `hit.warnings` 去重 `console.warn('[line-a] ...')`；Go `sim.go:489-491` `w.warnOnce(msg)` → `World.Warnings`；`cmd/wasm/main.go:166-171` `warnings()` 导出（实测 `typeof api.warnings === 'function'`，返回 `[]`）；`main.ts:446` 启动一次性输出去重 profile warnings；`wasm-crosscheck` 断言 reactionClass=3 warnings 非空且跨内核一致。Go `Reset()` 未清 warnings（R2-A6）。 |
| R1-A9 出厂 exe 与源码重编差 buildid | 已修 | **closed（通过）** | 仓库 `core/golden.exe` SHA-256 `bdf78ede…`、`core/diff_runner.exe` `82961e6b…`、`public/dist wasm` `6eea50cf…`（5,132,542 B）；本轮独立重编三个产物得到**完全相同哈希与大小**（4305920 / 4325376 / 5132542）；重编 golden 重生成 5 个 golden 与仓库行尾归一后逐字节一致；`docs/verify/line-a/report.md:249-252/284/291/298/310` 已记录新哈希与 G1/F3/F2/F5 状态。 |
| R1-A10 注释/文档引用 | 已修（部分） | **mostly closed；残留 R2-A5** | `profileData.ts` 头部指向 `physics.test.ts` 与生成脚本；`tools/gen-profile-data.mjs` 存在且可复现；`golden-fixtures.test.mjs:168` 注释 `f113→f112` 已改；`docs/impl` §2 文件清单补充。**但** `physicsProfile.ts:763` 行号（profile.go:645-652）已过时，应为 662-669；`docs/impl` §1/:214/:216 旧计数（21+2、13/13）未更新；日期 2026-01-01；§5.4 引用无对应标题。 |

## 4. 命令与证据复核（本轮实测）

| 检查 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `cd web-client; npx tsc --noEmit` | **exit 0**（4.44s；仅 npm 无关 warn） |
| wasm golden | `cd web-client; npm run test:wasm` | **exit 0**：01 240 / 02 180 / 03 180 / 04 300 帧均 0 diff；`ALL WASM GOLDEN PASSED: 4 files, 900 frames, 100% bit-exact vs native`（**不含 05**，见 R2-A8） |
| 生产构建 | `cd web-client; npm run build` | **exit 0**（vite 6.4.6，31 modules，1.02s）；产物 `index-ClGBAnEL.js a3822c79…`、`pvfWorker-MReVFexR.js 4fd8c382…`、`index.html 42b103b0…`、`core.wasm 6eea50cf…`，**与构建前仓库 dist 完全一致**（构建未产生语义变化；Windows 行尾已知坑不影响） |
| Go 物理探针 | `cd web-client; node scripts/line-a/physics-probe.mjs` | **26/26 PASS**（ch5 engine=null → probe error，不沿用 A12） |
| TS 公式/版本/判定探针 | `node --experimental-transform-types --import ./scripts/line-a/ts-resolve-hook.mjs scripts/line-a/ts-profile-probe.mjs` | **67/67 PASS** |
| 起身无敌探针 | `cd web-client; node scripts/line-a/invuln-probe.mjs` | **exit 0**；`hpDropAfterWake: []`；`OK: Go 内核在无敌窗口内拦截了命中` |
| 物理/跨内核单测 | `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/physics.test.ts tests/physics/wasm-crosscheck.test.ts` | **tests 29 / pass 29 / fail 0**（physics 26 + wasm-crosscheck 3；含新增 R1-A3 逐帧对拍、R1-A2 普攻对照、R1-A4 hurtbox、R1-A6 版本识别） |
| 基线夹具 | `node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs` | **tests 14 / pass 14 / fail 0**（新增 `line-a/05_wakeup_invuln` 断言） |
| 独立重编 | `cd web-client/core; GOOS=js GOARCH=wasm go build -o %TEMP%\…\core.rebuilt.wasm ./cmd/wasm`；`go build -o …\golden.rebuilt.exe ./cmd/golden`；`go build -o …\diff_runner.rebuilt.exe ./cmd/diff_runner` | 均 exit 0；哈希与仓库**逐字节一致**：`6eea50cf…`（5,132,542）、`bdf78ede…`（4,305,920）、`82961e6b…`（4,325,376） |
| golden 重生成 | `%TEMP%\…\golden.rebuilt.exe ..\tests\core.json %TEMP%\…\golden-regen` | exit 0；生成 01/02/03/04 与 `line-a/05_wakeup_invuln.jsonl`；行尾归一后 **5/5 MATCH**（含 05：156,258 B） |
| HEAD 对照 | Python 读 `git show HEAD:web-client/tests/golden/...` | 01/02/03 `SAME_AS_HEAD`；04 `DIFF_VS_HEAD`（t12 授权重录，未变）；legacy 04 保留 |
| 05 wasm 重放 | 独立脚本 `api.replayGolden(05)` | `{ok:true, frames:240}`（虽未被 runner 自动覆盖，功能通过） |
| 05 指标 | 读 `05_wakeup_invuln.jsonl` | 240 帧；f183 idle hp 802；f184 attack1 hp 802；f214 hp 802；f215 attack；f220 hit hp 680（vx 800）；f240 idle hp 680；inputs `[0,2,32]` |
| profileData 生成 | 独立重算 `gen-profile-data.mjs` 的 body 与仓库 `profileData.ts` 比对 | `gen matches repo: true`（40,096 B；行尾归一） |
| profile 副本 | 读 `ch12.lineA.json` / `core/sim/profiles/ch12.lineA.json` / `profileData.ts` | `floatRandom.source` 三处一致含「仅配置记录」；新字段（droppedItemGravity…/projectileGravity…/invuln/fallbacks/attackFallbacks）均在 `src/data/profiles/ch12.lineA.json` 与 Go 副本 |
| 浏览器冒烟 | `cd web-client; node scripts/browser-smoke.mjs --url http://127.0.0.1:8080/webplay/ --timeout-ms 180000 --report %TEMP%\…\browser-smoke.json --screenshot %TEMP%\…\webplay.png` | **exit 0**；`ok=true, booted=true`；title 正确；`hasDnfCore=true`、`webgl2=true`、canvas 960×480、`exceptions=0`、`consoleErrors=0`、`failedRequests=0`、`httpErrors=0`、requests=8 |
| 版本识别实测 | 直接导入 `physicsProfile.ts` 调用 `identifyPhysicsProfileId` | `{c09ef03c5178c861, DNF.exe}→ch12`；`{deadbeef00000000, DNF.exe}→null`；`{null, DNF.exe}→ch12`；`{deadbeef00000000, DNF_test.exe}→null`；`{null, DNF_test.exe}→ch5`；`loadPhysicsProfileDetailed('ch5')→pvf-only, null`（R2-A1 复现） |
| 服务端指纹 | `GET /api/launcher/config`；`GET /api/update/manifest` | config：`manifestVersion=c09ef03c5178c861, exe=DNF.exe`；manifest：`version=c09ef03c5178c861, files=1787, scanning=false`，`Script.pvf sha256=eae8983d…`、`DNF.exe sha256=f8cb4d4e…`（可供 R2-A1 的 `fingerprintFromManifest` 使用） |
| TODO/FIXME | `rg -n 'TODO|FIXME|HACK|XXX'` 于 `src/data`、`src/dungeonEngine.ts`、`src/main.ts`、`src/input.ts`、`src/types.ts`、`core/sim`、`core/cmd`、`tools/gen-profile-data.mjs`、`tests/physics` | **0 命中** |

## 5. t12 验收项复核（第 2 轮）

| # | 验收项 | 结论 | 说明 |
|---|---|---|---|
| 1 | 移动/奔跑/斜向/空中/前冲跳与属性缩放，城镇与副本一致 | **通过** | 同 t16；本轮未见回归（探针 26/26、67/67 与 29 项单测通过；`main.ts:2020-2027`、`dungeonEngine.ts` 仍共用 `computeMoveVelocity`；`attrScale` 0.001、`selfMoveSpeed=0`）。 |
| 2 | 重力/跳跃按校准来源并注明不确定性 | **通过（provisional 已标注）** | 1500 静态实证、430 provisional、60Hz 半隐式；TS 峰值 58.083 = golden 02；`docs/impl` §9#3-5。 |
| 3 | hitstop/硬直/击退减速/反弹按 docs/reverse 实证 | **通过（受击公式与两内核状态机已统一）** | `computeHitReaction` 两内核一致；`stepMonsterHurtTick` 逐帧对拍 Go；05 golden 验证无敌；无旧近似（grep 命中均为注释/图形数值/配置）。R2-A2 枪手硬编码与 R2-A3 首击回退属"数据驱动/全职业"维度，不是公式本身。 |
| 4 | 命中判定 3D AABB + 帧数据，不再仅点入矩形 | **部分通过** | 剑士普攻帧级、怪物攻击 3D、`applyHitboxDamage` 3D、Go `.ani` 0x0F + hurtbox `width`；hurtbox 宽度两内核同式；`.mob depth/floatingHeight`/`.ani 0x0E` 与 golden 浮空怪降级 t20（R2-A10）。 |
| 5 | 常量/参数从版本配置读取、可被 ch5/A5 覆盖、无硬编码 A12 值；不 clamp；PvP provisional | **不通过（未闭环）** | profile 同源/可注册/可注入/不 clamp/PvP 标注 ✔；但：R2-A1（版本识别绑定不稳定 manifestVersion，实际使换 PVF/更新清单即拒绝）、R2-A2（枪手普攻硬编码）、R2-A3（首击回退）、R2-A4（hitstunAfterHitMs 未消费、320 仍写死）。 |
| 6 | golden 01/02/03 0 diff；04 重录并保留旧值与依据 | **通过** | 01/02/03 与 HEAD 逐字节一致；04 与 HEAD 不同（t12 授权重录，本轮未变，legacy 存档）；05 新增、独立子目录，04/顶层 4 文件/900 帧不变；重生成 5/5 MATCH。 |
| 7 | 新增物理/判定单测全部通过 | **通过（有覆盖缺口）** | 29/29（physics 26 + crosscheck 3）；缺口：无枪手普攻 `.atk` 路径测试（R2-A2）、无 `peekPvfAtk → melee` 真实接线测试（R2-A3）、05 未纳入 wasm runner 自动对拍（R2-A8）。 |
| 8 | tsc / build / test:wasm 通过 | **通过** | 本轮实测均 exit 0；wasm/源码重编字节一致；build 前后产物哈希一致。 |

## 6. 来源可追溯性与版本/数据驱动（第 2 轮重点）

- **已成立**：profile 三副本与 Go embed 一致（`ch12.lineA.json` 新字段已在 `src/data/profiles` 与 `core/sim/profiles` 同步，`profileData.ts` 由脚本可复现生成）；`ch12`→exact、`ch5`→pvf-only、未知→rejected 在纯函数/加载器层成立；`registerPhysicsProfile` 注入；`speedRateMax` 不 clamp；新字段（1980/900/1512/2000/1500/1300/650/500/320/attackFallbacks）均标 provisional 并登记 §9#15/16/19；`.atk` 数据经 `peekPvfAtk` 在剑士普攻生效（`damageReaction/liftUp/damageBonus/pushAside`）。
- **未成立**：
  1. 运行时识别身份用 `manifestVersion`（易变清单摘要），与 profile notes、t6 schema、服务端 `recomputeVersion` 语义冲突（R2-A1）；`detect.pvf.sha256`/`exe.sha256`、`driftPolicy`、结构校验、data-pvf 的 `resolveVersionProfile` 均未用在运行时识别。
  2. 枪手普攻仍为硬编码 A12 式 `launchVz=3.8/down`（R2-A2）；`peekPvfAtk` 首击必回退 A12 fallback（R2-A3）。
  3. `hitstunAfterHitMs=320` 未消费（R2-A4）；`aiCooldownMs` 兜底 `320` 写死。
  4. TS 与 Go 伤害合成式不同（R2-A7，已声明归 t20，但无对照测试）。

## 7. 写范围与越界检查（t41）

- **t41 范围内**：`web-client/core/sim/{sim.go,profile.go,profiles/ch12.lineA.json}`、`core/cmd/{golden,wasm}/main.go`、`core/{golden,diff_runner}.exe`、`public/wasm/core.wasm`、`dist/wasm/core.wasm`、`dist/assets/*`（`npm run build` 重建）、`src/{dungeonEngine,main,input,types}.ts`、`src/data/{physicsProfile.ts,profileData.ts,profiles/ch12.lineA.json}`、`tests/golden/line-a/05_wakeup_invuln.jsonl`、`tests/physics/**`、`tests/baseline/golden-fixtures.test.mjs`、`tools/gen-profile-data.mjs`、`docs/impl/line-a-physics.md`、`docs/verify/line-a/report.md`（t41 inScope 明确包含）。未发现 t41 新增 `TODO/FIXME`。
- **并行线未提交改动（非 t41，未判越界）**：`src/pvfCatalog.ts`（t13 的 `import { parseAtkScript, toLegacyAtkDef } from './data-pvf/atkParser.ts'` 与 `parseAtkScript` 接线；`peekPvfAtk/loadPvfAtk` 在 HEAD 已存在，非 t41 新增）、`src/pvfFormat.ts`、`src/pvfWorker.ts`、`src/a12Client.ts`、`src/protocol/**`、`src/protocol-ui/**`、`src/data-pvf/**`、`tests-protocol*/**`、`tests/data-pvf/**`、`tests/acceptance/**`、`tsconfig.json`（`allowImportingTsExtensions`，t13 amend）、`client-patch-ch12/manifest.json`（既有本地改动）、`docs/integration/**`、`docs/design/**`（他线）。
- 结论：t41 未见越界写入；`dist` 与非线 A 文件的变化需在 t20 集成时以 `git diff` 再核对归属。
- **测试特判检查**：`sim.go` 仍无场景名/帧号特判；05 golden 通过 `runScenario` 正常生成、断言 240 帧指标（`golden-fixtures.test.mjs:204-...`）；04 与顶层 4 文件计数/断言未放宽；`wasm-crosscheck` 的逐帧对拍使用真实 Go wasm 重放（119..190 帧），非硬编码期望。

## 8. 未复跑 / 边界

1. 本轮未做浏览器内战斗端到端（登录→副本→普攻/受击）；仅复跑浏览器加载冒烟（exit 0，ok/booted，零异常）。R2-A1 的拒绝路径理论上会在清单变化后触发于 `start()`（无需进入战斗）；本轮用直接导入函数 + 5 组输入复现，并在服务端源码/接口层核对，未实际修改清单触发遮罩（避免改动服务端状态）。R2-A2 的枪手路径为代码与数据存在性核对，未做浏览器实机。
2. 未重跑 t14 的 HTTP 冒烟脚本（本轮只调用了 `/api/launcher/config` 与 `/api/update/manifest` 两个只读接口）；未启停服务端、未改 Java。
3. 未评审并行线（线 B/协议线）的改动；`tsc`/`build` 的 31 modules 含并行线代码。
4. 本报告未改任何产品文件；临时产物在 `%TEMP%\t42-review-cc01b396\`，可删除。

## 9. 复现命令

```powershell
cd web-client
npx tsc --noEmit
npm run build
npm run test:wasm
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/physics.test.ts tests/physics/wasm-crosscheck.test.ts
node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs
node scripts/line-a/physics-probe.mjs
node --experimental-transform-types --import ./scripts/line-a/ts-resolve-hook.mjs scripts/line-a/ts-profile-probe.mjs
node scripts/line-a/invuln-probe.mjs                 # 现 exit 0 OK（G1 已修）
# 版本识别复现（R2-A1）：
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --input-type=module -e "import {identifyPhysicsProfileId} from './src/data/physicsProfile.ts'; console.log(identifyPhysicsProfileId({manifestVersion:'deadbeef00000000',exeFile:'DNF.exe'})); console.log(identifyPhysicsProfileId({manifestVersion:'deadbeef00000000',exeFile:'DNF_test.exe'}))"
# 独立重编/重生成（产物仅写 %TEMP%）：
cd core
$tmp = Join-Path $env:TEMP 't42-review'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$env:GOOS='js'; $env:GOARCH='wasm'; go build -o "$tmp\core.rebuilt.wasm" ./cmd/wasm; Remove-Item Env:GOOS,Env:GOARCH
go build -o "$tmp\golden.rebuilt.exe" ./cmd/golden
go build -o "$tmp\diff_runner.rebuilt.exe" ./cmd/diff_runner
& "$tmp\golden.rebuilt.exe" ..\tests\core.json "$tmp\golden-regen"
# 服务端指纹（只读）：
Invoke-WebRequest http://127.0.0.1:8080/api/launcher/config -UseBasicParsing
Invoke-WebRequest http://127.0.0.1:8080/api/update/manifest -UseBasicParsing
```

环境：Node v24.14.0 / npm 11.9.0；Go `D:\application\go\bin\go.exe` go1.27.5 windows/amd64；vite 6.4.6；HEAD `c25029d`；8080 由既有 java 进程提供（未启停）。

## 10. 对下一轮（repair）/t20 的要点

1. **必须修**：
   - R2-A1：改 `identifyPhysicsProfileId`/`main.ts` 的运行时版本识别为内容指纹（PVF sha256/size + exe sha256），复用 `fingerprintFromManifest`/`resolveVersionProfile` + `/api/update/manifest`，manifestVersion 降级为诊断；补「清单变化仍 ch12」「PVF 漂移→drifted+告警」「A5 exe→ch5→pvf-only」「未知→rejected」单测；同步 §11 与 verify 报告 F3。
   - R2-A2：枪手普攻读 `.atk`（路径/回退/告警/单位统一），补测试。
2. **建议同批修**：R2-A3（预载 `.atk` 或命中时等待、补真实接线测试）、R2-A4（消费/删除 `hitstunAfterHitMs` 与 320）、R2-A5/A10（文档与 t20 登记）、R2-A6（Reset 清 warnings）、R2-A7（伤害合成差异登记/对照）、R2-A8（05 纳入 wasm runner）、R2-A9（config 获取失败区分可重试）。
3. 修复后复验：同 §9；R2-A1 修复后需保证当前环境（manifestVersion `c09ef03c5178c861`）仍进入登录界面（浏览器冒烟 ok），并新增「manifestVersion 改变 + PVF/exe 未变 → 仍 ch12」用例；R2-A2 修复后枪手普攻数据/回退测试纳入 `tests/physics`；`npm run test:wasm` 若纳入 05，需同步 `wasm-golden.test.mjs` 的期望计数。
