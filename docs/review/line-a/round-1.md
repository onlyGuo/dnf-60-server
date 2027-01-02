# 线 A（物理 / 判定 / 确定性内核）独立审查 · 第 1 轮

- 任务：`t16`（review，第 1 轮）；被审查任务：`t12`（web-engineer-1）。
- 审查者：`reviewer`；attempt `754589fd-6113-4d40-b66a-e54cb7496ed6`。
- 审查时间：2027-01-01 03:55–04:25（Asia/Shanghai）；工作区：`F:\Project\IdeaProject\dnf-60-server`，HEAD `c25029d` + 未提交并行线改动。
- 依据：`docs/design/web-parity-plan.md` §4.1（t11）、`docs/compare/web-vs-pc.md`（t10：MOVE/JUMP/STUN/KNOCK/BOUNCE/BOX 行）、`docs/reverse/motion-physics.md`（t1）、`docs/reverse/combat-skill-damage.md`（t2）、`docs/reverse/tvmp-calibration.md`（t4）、`docs/design/versioned-pvf-schema.md`（t6）、`docs/impl/line-a-physics.md`（t12）、`docs/verify/line-a/report.md`（t14）、AGENTS.md。
- 写范围：仅 `docs/review/line-a/round-1.md`（本文件）。未修改任何产品源码、测试、构建产物。

## 0. 结论（verdict）

**`needs_revision`**。

线 A 的主干改造真实落地且可复现：profile 同源、`tsc`/`build`/`test:wasm` 全部 exit 0、golden 01/02/03 与 HEAD 逐字节一致（行尾归一）、04 按授权重录并有旧值存档、wasm 与源码重编字节一致、受击公式按 `sub_5062F0` 实现且 provisional 标注大体到位、未发现越界写入或测试特判。但存在 **2 个必须修复的问题（1 high + G1）**及若干中/低等级缺陷：

1. **R1-A2（high）**：浏览器实际运行的 TS 引擎（`dungeonEngine.ts`）里，剑士普攻的受击反应与浮空初速仍是写死常量（`reaction` 按连段号硬编码、`launchVz=4.4` px/tick → 264 px/s），未读取 `.atk` 数据，也与 Go 内核的 `[lift up]=300 → 300 px/s` 不一致（浏览器浮空峰值约 21 px，Go golden 27.5 px）；换 PVF 不生效。违反 t12 acceptance「逻辑中无硬编码 A12 值、接口可被不同版本覆盖」。
2. **R1-A1（medium，t14 G1）**：Go 确定性内核的起身无敌只设置/递减、不在命中判定消费；我独立复现：第 183 帧起身、第 189 帧（30 tick 无敌窗内）命中 hp 802→715；而 `docs/impl/line-a-physics.md` §5 把「Go 起身无敌」写成已实现，golden 04 未覆盖。
3. 另有 4 条 medium（Go/TS 受击-倒地积分与状态机不一致、hurtbox 未数据化且两内核不一致、掉落物/投掷物/无敌等物理常量未入 profile、运行时版本切换未接线）与 4 条 low（floatRandom 文案、运行时告警不可观测、出厂 exe buildid 差异、文档/注释引用不实）。

> 说明：t14 的验证报告本身可信（见 §3 的独立复跑与重编），G1 与 F3/F2/F5 与本审查结论一致；本审查新增 R1-A2/A3/A4/A5/A8/A10 及对 G1 的复现。

## 1. 审查方法

- 只读核对产品源码与文档；独立运行契约 verify 命令、物理/基线测试、t14 的 4 个探针，并对 Go 源码做独立重编与 golden 重生成（产物写入系统临时目录 `%TEMP%\t16-review-55f9399d\`，未写入仓库）。
- 交叉核对数据副本 SHA-256、git diff hunk 范围、HEAD 与工作区 golden 字节、legacy 04 与 HEAD 04 一致性。
- 未复跑 t14 的 `/webplay/` HTTP 冒烟与浏览器冒烟（非 t16 契约项；采信 `docs/verify/line-a/evidence/` 的 13/13 与 headless Chrome 证据，并在 §10 声明）。

## 2. 结构化 findings

（`file`/`line` 为工作区当前行号；`severity ∈ {blocker, high, medium, low}`）

| id | severity | file:line | problem | requiredFix |
|---|---|---|---|---|
| R1-A2 | **high** | `web-client/src/dungeonEngine.ts:1570-1571`（另 `:3484`） | 浏览器运行时（TS `PvfDungeonEngine`，t7 已确认浏览器不用 `core/sim`）的剑士普攻 `reaction` 与 `launchVz` 是写死的 A12 式常量：`reaction: this.comboStep === 3 ? 'down' : 'damage'`、`launchVz: this.comboStep === 3 ? 4.4 : 0`（px/tick → `×tickHz` = 264 px/s）。`.atk` 数据未参与（`pvfCatalog` 的 `PvfAtkDef` 已有 `damageReaction`/`liftUp`/`damageBonus`/`pushAside`，无调用方读取）；与 Go 内核（`sim.go:445-461` 用 `core.json` `AttackInfo.Reaction`/`LiftUp=300` → vz 300 px/s）不一致：TS 浮空峰值 ≈ 21 px，Go golden 04 `maxGZ=27.5`。该值不可被 profile/ch5 覆盖，换 PVF 不生效。文档 §9#11 将其列为待办，但按 t12 acceptance 第 4 条（逻辑中无硬编码 A12 值、接口可被不同版本覆盖）与 t11 §4.1（浮空初速/受击参数由数据/profile 驱动）属未完成。 | 让 TS 普攻/技能命中参数从 `.atk` 数据读取：`damageReaction→reactionClass`、`[lift up]`（按统一单位：直接为 vz0 px/s 或 `×tickHz×scale` 两内核取同一种）、`[damage bonus]`/`[push aside]` 通过 t13 已落盘的 `atkParser`/`PvfAtkDef` 进入；`.atk` 尚未就绪时显式回退并告警（不得静默用 4.4/down）。统一 Go 与 TS 的浮空初速来源（core.json `AttackInfo` 改由 PVF 数据注入或两内核按同一字段），补 TS 普攻三段与 Go golden 的对照断言；重录受影响的 golden；同步 `docs/impl/line-a-physics.md` §5/§9#11。 |
| R1-A1 | medium | `web-client/core/sim/sim.go:395-404`（声明 `:109`、递减 `:636-638`、赋值 `:701`）；文档 `docs/impl/line-a-physics.md:111` | **G1：Go 内核起身无敌未拦截命中**。`Step` 的命中判定（395-404）与 `applyPlayerHit`（413-477）均不读 `g.InvulnTicks`；TS 侧 `dungeonEngine.ts:3405` 有 `if (mob.invulnMs > 0) return`。独立复现 `node scripts/line-a/invuln-probe.mjs`（exit 2）：第 183 帧起身（ghp 802、gstate idle），第 184 帧 attack1，第 189 帧命中 ghp 802→715，距起身 6 tick ≪ 30 tick 无敌窗。HEAD 同样缺失（非 t12 引入），但文档 §5 表述为「Go `InvulnTicks`（原硬编码 500 改 profile）」已实现，且 golden 04 在 183 帧后无攻击输入未覆盖此窗口。 | `Step` 命中判定前加 `g.InvulnTicks <= 0` 守卫（或在 `applyPlayerHit` 开头 `if g.InvulnTicks > 0 { return }` 并在攻击框判定处同样短路），保持玩家攻击仍可出招但不造成伤害/状态变化；重编 wasm（`GOOS=js GOARCH=wasm go build ./cmd/wasm`）同步 `public/wasm` 与 `dist/wasm`；用 `node scripts/line-a/invuln-probe.mjs` 确认 `verdict=OK`；补 golden 用例（起身后无敌窗内再攻击应不命中、窗后命中；建议新增独立用例文件，04 当前在 183 帧起身后无攻击输入，修复后 04 预期不变、不改变已重录值），并同步 `tests/baseline/golden-fixtures.test.mjs`（授权范围内）；更新 `docs/impl/line-a-physics.md` §5/§9/§11 与 `docs/verify/line-a/report.md` 的 G1 状态。 |
| R1-A3 | medium | `web-client/core/sim/sim.go:684-704` 与 `web-client/src/dungeonEngine.ts:3551-3559`、`:3496-3501` | Go/TS 受击-倒地积分与状态机不一致。（a）Go `StateDown` 分支只做 `g.VX *= DownFriction`（0.82），**不消费** `KnockbackAccel`；TS 在 `state==='down'` 时仍走 `m.knockbackAccel !== 0 && m.z === 0` 的线性减速（`m.vx += accel*dt`）。（b）Go 浮空期间保持 `StateHit`（落地才转 `StateDown`），TS 命中时若 `reaction==='down' || launchVz>2.6 || mob.z>8` 立即 `state='down'`（z>0 仍是 down 且按 down 步进）。两内核在倒地滑行距离/状态名/受击计数上会分叉，t11「单一数据源、不得两套常量漂移」与跨内核一致性未完全满足；`physicsProbe` 只对拍纯函数，未覆盖状态机。 | 以同一 PC 证据/同一 provisional 约定统一两内核的 down 分支：明确「击退 accel 在 StateDown 是否继续」与「浮空期间状态名」（若未反编译则两内核取同一约定并写入 `docs/impl/line-a-physics.md`）；在 `tests/physics/wasm-crosscheck` 增加受击-倒地逐帧对拍（Go `step` 与 TS `stepMonsters` 的同输入轨迹）；golden 04 覆盖 down 段滑行。 |
| R1-A4 | medium | `web-client/core/sim/sim.go:305-322`、`web-client/core/sim/data.go:21-28`；`web-client/src/dungeonEngine.ts:3380-3386` | hurtbox 未按要求数据化且两内核不一致。Go `hurtBox` 固定用 profile `MobHurtHalfW=22`（44 宽），虽 `data.go` 解析了 `GoblinData.Width/Depth` 但 `sim.go` 从不使用；TS `mobHurtBox` 用 `mob.def.width`（`Math.max(22, round(width/2))`），且忽略 `floatingHeight`/`depth`。`.mob width>44` 的怪物两内核 hurtbox 宽度分叉；`.ani` 0x0E `damageBoxes` 与 `.mob floatingHeight` 未接入（文档 §5/§9#10 已声明未做）。t11 BOX-03 要求由 `.chr/.mob` 的 width/depth/floatingHeight + `.ani` 0x0E 帧框驱动、profile 仅作缺省。 | Go `hurtBox` 对非玩家读取 `w.Data.Goblin.Width/Depth`（与 TS 同式，缺省回退 profile 并告警），使两内核同宽；两端按同一优先级接入 `.ani` 0x0E 帧框与 `.mob floatingHeight`（可在 t20 接线，但须在文档明确验收降级）；补「width=36/100 的怪物命中/未命中」单测与 golden 浮空怪场景；更新文档 §5/§9#10。 |
| R1-A5 | medium | `web-client/src/dungeonEngine.ts:1087`（`d.vz -= 0.55`）、`:2967`（`p.vz -= 0.25`）、`:3068`（`p.vz -= 0.42`）、`:3598`（`invulnMs = 650`）、`:2448`（1500）、`:2527`（1300）、`:957`（2000）、`:3567`（`hitstunMs \|\| 320`）、`:3472`（`hitRecovery ?? 500`）、`:3581`/`:3585`（reach 72/180） | 线 A 物理范围内仍有未入 profile 的旧常量，且未全部在 §9 声明：掉落物 `d.vz -= 0.55`（px/tick 不变）、Stinger 载具 `p.vz -= 0.25`、手雷 `p.vz -= 0.42` 仍是每 tick 递减的旧单位，未统一为 `profile.physics.gravity` 的 px/s²×dt 或单独配置（t11 JUMP-02 明确「各实体共用，特殊弹道单独配置」）；玩家受击后 `invulnMs=650`/复活 2000/BBQ 1500/踏射 1300 为无出处硬编码（BOUNCE-02 要求 500ms 由 profile 或标 provisional）；`m.hitstunMs \|\| 320`、`hitRecovery ?? 500` 是未在 §9 列出的兜底值（t14 F5 已指出后两者）。 | 把掉落物/投掷物 vz 与重力改为 profile 字段（如 `lineA.projectileGravity`/按实体配置）或统一为 px/s²×dt，并在无 PC 证据处标 provisional；`invulnMs` 各值改为 profile 或显式 provisional 注释+登记；`320`/`500` 兜底值加来源注释或列入 §9 待办；更新 `docs/impl/line-a-physics.md` §9。 |
| R1-A6 | medium | `web-client/src/main.ts:51`、`:256-262`、`:411-414`；`web-client/src/data/physicsProfile.ts:364-384` | 运行时版本切换未接线（t14 F3）。`main.ts:51` 导入 `loadPhysicsProfileDetailed` 但全文件无调用；`DnfWebApp` 固定 `DEFAULT_PHYSICS_PROFILE`（ch12）；`setPhysicsProfile` 仅可由外部注入，且 `DnfCore.init` 在浏览器运行时不调用（wasm 仅作 AES/zlib/CRC，t7 已知）。`docs/impl/line-a-physics.md:207` 称可由 `loadPhysicsProfile`/`register` 传入，但 `physicsProfile.ts` 只有只读 `PROFILES`（ch12/ch5），**没有 `register` 接口**。因此 ch5/A5 若不显式注入会直接以 ch12 常量运行，不会走 pvf-only 拒绝路径；未识别版本也没有运行时遮罩——换 PVF 兼容只在纯函数/加载器层成立。 | 接上「版本识别→`loadPhysicsProfileDetailed(profileId)`→`setPhysicsProfile`」：未识别→rejected 遮罩不进入玩法，`engine=null`→pvf-only 告警并禁用依赖引擎常量的行为；删除未用导入；若 t20/t24 之外还需 `register(profileId, profileJson, lineAJson)` 则实现之，否则把 §11 改为「仅支持注入」，并补运行时单测（ch5 不注入时不得静默用 ch12）。 |
| R1-A7 | low | `web-client/src/data/profiles/ch12.lineA.json:24`（亦 `web-client/core/sim/profiles/ch12.lineA.json`、`web-client/src/data/profileData.ts` 内嵌文案） | F2：`floatRandom.source` 写「本轮仅把 0.8~1.2 应用于浮空初速（Go LCG 确定性 rng%1000）」；实际 `sim.go:461` 为 `info.LiftUp * LiftUpVzScale`、`dungeonEngine.ts:3484` 为 `launchVz * tickHz * scale`，两内核均未消费 `floatRandom`（仅解析；`docs/impl` §9#6 自述未消费）。三份数据副本文案一致但均与实现矛盾。 | 将三份 `floatRandom.source`（含生成源 JSON）改为「仅配置记录、运行时未消费（待 t20/t4）」，或实现带 seed 的 0.8~1.2 随机并重录 golden、更新文档。副本须由脚本生成或在单测中做文件级 deepEqual 校验。 |
| R1-A8 | low | `web-client/core/sim/sim.go:445`（`hit := ComputeHitReaction(...)`）、`web-client/src/dungeonEngine.ts:3469`（`computeHitReaction(...)`）；`web-client/src/main.ts:256` | 告警不可观测：`HitResult.Warnings`（reaction=3 `sub_56CE30` 未反编译告警）在两个调用方均被丢弃，运行时不输出任何日志/UI；`DEFAULT_PHYSICS_PROFILE.warnings` 实测为 `[]`（ch12 数据完整，合理），但 `loadPhysicsProfileDetailed('ch5')` 的 pvf-only 告警只在调用者（当前无）；`docs/design/web-parity-plan.md` 要求 reaction 3「缺省不启用并告警」、provisional 值「写入 profile 并告警」。 | 在 `applyPlayerHit`/`damageSingleMonster` 读取 `hit.warnings` 并去重后输出（console warn/系统消息）；在 `main.ts` 启动时输出 profile 的 warnings（一次性）；补 `reaction=3` 运行时告警的单测/探针。 |
| R1-A9 | low | `web-client/core/golden.exe`、`web-client/core/diff_runner.exe` | 出厂 native exe 与当前源码独立重编不一致：相同大小（4,298,240 / 4,318,208），逐字节差异 38 / 39 字节，全部位于 `0x610–0x638`（Go buildid 区，`go tool buildid` contentID 后半相同）；带 `-trimpath` 重编则长度不同（4,290,048 / 4,310,016），说明出厂构建未用 trimpath。功能等价已验证：重编 `golden.rebuilt.exe` 重生成 4 个 golden 与仓库行尾归一后逐字节一致。wasm 无此问题（重编 = `39b55233…` = public = dist）。建议定稿用同一次构建重编 exe 并记录 SHA-256，避免「出厂产物来自旧源码」的疑问。 | 用当前源码 `go build ./cmd/golden`、`./cmd/diff_runner` 重编出厂 exe（与 `cmd/wasm` 同批次），记录 `golden.exe 550438ce…`→新哈希、`diff_runner.exe 58ec8e36…`→新哈希于 `docs/verify/line-a/report.md` §7.3 或实现文档。 |
| R1-A10 | low | `web-client/src/data/profileData.ts:3`、`web-client/src/data/physicsProfile.ts:642`、`web-client/tests/baseline/golden-fixtures.test.mjs:168`、`docs/impl/line-a-physics.md:22` | 引用不实/笔误：① `profileData.ts` 头注释与 `docs/impl` §2 称由 `tests/physics/profile-data.test.ts` 校验，但该文件不存在（实际断言在 `tests/physics/physics.test.ts:42-60`）；② `physicsProfile.ts:642` 注释写 `Go sim.go:753 同式`，实际 `StandUpInvincibleTicks` 在 `profile.go:645-652`；③ `docs/impl` §2 称 `profileData.ts` 为「机械生成」，但 `web-client/tools/` 无对应生成脚本（无 profile→TS 生成器），只有单测 deepEqual 保一致；④ `tests/baseline/golden-fixtures.test.mjs:168` 注释写 `attack3(f113)`，代码/文档为 `f112`（命中 `f118`），`docs/impl` §6 写 `f112`。 | 修正注释/文档：指向 `physics.test.ts` 与 `profile.go` 的实际行号；为 `profileData.ts` 补生成脚本（放入 `web-client/tools/`）或改称「手工同步、由单测 deepEqual/字节比对保障」；把 `f113` 改为 `f112`。 |

> 阻塞/高等级判定：R1-A2 为 **high**，因此本轮 verdict 必须为 `needs_revision`；R1-A1（G1）为 **medium** 但属真实功能缺陷且文档表述与实现不符，必须修复。

## 3. 命令与证据复核（本审查实测）

| 检查 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `cd web-client; npx tsc --noEmit` | **exit 0**（13.28s；仅 npm 的 `electron_mirror` 无关 warn） |
| wasm golden | `cd web-client; npm run test:wasm` | **exit 0**：`PASS WASM` 01 240 帧 / 02 180 / 03 180 / 04 300，均 0 diff；`4 files, 900 frames, 100% bit-exact vs native` |
| 生产构建 | `cd web-client; npm run build` | **exit 0**（vite 6.4.6，30 modules，3.22s）；产物哈希：`index-BofeWPuO.js f3c6a7cf…`、`pvfWorker-CEZj4cPo.js c5ec41fd…`、`index.html 5fef2ab1…`、`core.wasm 39b55233…`（5,123,714 B）——**构建前后哈希完全一致**，本次 build 未产生语义差异（Windows 行尾已知坑仍存在，内容未变） |
| 物理/跨内核单测 | `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/physics.test.ts tests/physics/wasm-crosscheck.test.ts` | **23/23 通过**（21 单测 + 2 跨内核对拍） |
| 基线夹具 | `node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs` | **13/13 通过** |
| Go 公式探针 | `node scripts/line-a/physics-probe.mjs` | **26/26 PASS** |
| TS 公式/版本/判定探针 | `node --experimental-transform-types --import ./scripts/line-a/ts-resolve-hook.mjs scripts/line-a/ts-profile-probe.mjs` | **67/67 PASS** |
| 起身无敌探针 | `node scripts/line-a/invuln-probe.mjs` | **exit 2（GAP）**：183 帧起身 → 184 attack1 → **189 帧命中 hp 802→715**（R1-A1 复现） |
| Go wasm 重编 | `cd web-client/core; $env:GOOS='js'; $env:GOARCH='wasm'; go build -o %TEMP%\t16-review-…\core.rebuilt2.wasm ./cmd/wasm` | **exit 0**；SHA-256 `39b55233…`、5,123,714 B = `public/wasm/core.wasm` = `dist/wasm/core.wasm`（**字节一致**） |
| Go exe 重编 | `go build -o %TEMP%\…\golden.rebuilt2.exe ./cmd/golden` 等 | 与出厂 exe 同大小、差异 38/39 字节（全在 `0x610–0x638` buildid 区）；重编两次哈希稳定（`golden.rebuilt.exe` 两次 `f8c51154…`，无 `-trimpath` 时 `dcab7320…` 两次一致） |
| golden 重生成 | `%TEMP%\…\golden.rebuilt2.exe ..\tests\core.json %TEMP%\…\golden-regen` | **exit 0**；4 文件（240/180/180/300 帧）；与仓库行尾归一后 **4/4 MATCH** |
| HEAD/legacy 对照 | Python 读 `git show HEAD:…` 做 CRLF 归一比较 | 01/02/03：`SAME_AS_HEAD`；04：`DIFF_VS_HEAD`（授权重录）；`legacy/04 == HEAD 04`（逐字节一致，300 帧；两者 inputMasks 均为 `[0,2,32]`） |
| 数据副本 | `Get-FileHash` / `cmp` | `src/data/profiles/ch12.profile.json` = `core/sim/profiles/ch12.profile.json` = `docs/design/examples/a12-baseline.profile.json`（`818c9b4f…`，22,109 B）；`ch12.lineA.json` 两处 = `29008088…`；`ch5.profile.json` = `a5-draft.profile.json`（`ba9d9992…`，`engine:null`） |
| TS 运行时告警 | 直接导入 `physicsProfile.ts` 检查 `DEFAULT_PHYSICS_PROFILE.warnings` / `loadPhysicsProfileDetailed('ch12')` | `mode: exact`，`warnings: []`（ch12 数据完整）；缺 lineA 时 37 条 provisional 告警、`profile` 仍可解析；缺 engine 字段 → `pvf-only`、`profile:null` |
| TODO/FIXME | `rg -n 'TODO|FIXME|HACK|XXX'` 于 `src/data`、`src/dungeonEngine.ts`、`src/main.ts`、`src/input.ts`、`src/types.ts`、`core/sim`、`core/cmd` | **0 命中** |
| 越界 | `git status` + `git diff --stat` + 内容归属核对 | 见 §5 |

结论：t14 的三条 verify 结论、golden 4/900/0、wasm 字节可复现、golden 可复现、G1 复现全部独立复核成立；t14 的观察项 F3/F2/F5 亦成立（见 R1-A6/A7/A5）。**t14 未覆盖但成立**：R1-A2（high，TS 受击参数数据源/双内核单位不一致）、R1-A3（down 积分与状态机）、R1-A4（Go 未消费 `.mob width`）、R1-A8（HitResult.warnings 丢弃）。

## 4. 逐条验收核对（t12 acceptance，来源：team.json t12）

| # | t12 验收项 | 结论 | 证据 |
|---|---|---|---|
| 1 | 移动/奔跑/斜向/空中/前冲跳速度与千分比属性缩放按实证数据实现，城镇与副本一致 | **通过** | `physicsProfile.ts:462-485` / `profile.go:485-527` 读 profile（143/119/114/95、286/238/136/114、airYDivisor 2、dashJumpX 286）；`main.ts:2020-2027`（城镇）与 `dungeonEngine.ts:1247-1253`（副本）共用 `computeMoveVelocity`；`moveAttrScale` 0.001、attr≤0→1.0；`selfMoveSpeed` 初值 0（`main.ts:305`）；探针 walk/slant/dash/air/dashJump/attr 全过（26+67）。`getMoveSpeedRate` 无 clamp（6.0 不截断）✔；城镇与副本不再有 `/85`、`2.35/1.65/4.1/2.45`（grep 仅注释/图形数值）。**但**残留 constants 见 R1-A5。 |
| 2 | 重力与跳跃参数按校准来源实现并注明不确定性 | **通过（provisional 已标注）** | `gravity=1500` 静态实证（t1 §4.1）；`jumpVzFromPvf=true`、430 为 provisional（`lineA.json` + `physicsProfile.ts:289-296`、`profile.go:198-205`、`sim.go:51-53` 注释）；半隐式 Euler 60Hz 两内核一致；TS 跳跃峰值 58.083 = Go golden 02（`physics.test.ts:158-178` 实测通过）；`docs/impl` §9#3-5 声明 vz/实时重力/积分次序待 t4。**但**掉落物/投掷物重力未统一 → R1-A5。 |
| 3 | hitstop/硬直/击退减速/反弹公式按 docs/reverse 实证实现（以 PC 实证为准，不保留 Go 旧近似） | **通过（受击公式）/ 部分不通过（双内核状态机、TS 数据源）** | `computeHitReaction`（TS 548-613 / Go 563-637）完整分支：reaction 1→800、2→400、`trunc(s×333)`、else 分支（`v2[3]`/`-1`/`base=150`+插值取 min/`v2[6]` 覆盖/`v2[2]==3` 告警）；`accel=trunc(-1000×speed/delay)` 整数截断；`bounceFactor -0.2` 向零截断；decaySwitch 开关；旧 4/4/7、2 tick、1.58、3.6、437ms、0.28/0.32 已取消（grep 仅注释/配置默认）；单测覆盖 199ms/12 tick、-4020/-2010、else 150/0、v2[3]/v2[6]/marker、reaction=3；golden 04 指标 15 项复算一致（t14 + 本轮重生成）。**不通过点**：未读取 `.atk` 的 `[damage reaction]`/`[lift up]`（R1-A2）、Go/TS down 积分与浮空状态不一致（R1-A3）、Go 无敌未拦截（R1-A1）、`floatRandom` 未消费且文案矛盾（R1-A7）。`hitstop.ticks=0`（未定位，默认不启用，provisional 已声明）✔；`hitStopRaw=60` 标 provisional/工具默认 ✔。 |
| 4 | 命中判定使用 3D AABB 与可配置 hitbox/帧数据，不再仅用点入硬编码矩形 | **部分通过** | 3D AABB：TS `boxesOverlap`/`boxToWorld`/`makeHurtBox`/`sampleFrameBoxes`（`physicsProfile.ts:664-713`）、`applyHitboxDamage`→3D（`dungeonEngine.ts:3289-3306`）、剑士普攻 `stepMeleeFrameHit` 帧驱动（3324-3377）、怪物攻击 3D（3585-3593）；Go `Rect3D.Overlaps`（85-89）、`activeAttackBox` 用 `.ani` `AttackBoxes[0]` + profile fallback（270-303）、`hurtBox`（305-322）。`.ani` 0x0F attack3 帧 2/3 真框、attack1/2 fallback 数值均实测。**不通过点**：hurtbox 未数据化且两内核宽度分叉（R1-A4）；`.ani` 0x0E / `.mob floatingHeight` 未接入（已声明但属 BOX-03 要求）；`launchVz`/`reaction` 硬编码（R1-A2）。 |
| 5 | 常量/参数从版本配置或数据文件读取，接口可被 ch5/A5 覆盖，逻辑中无硬编码 A12 值；speedRateMax 不 clamp；PvP 标 provisional | **部分通过** | profile 同源、ch12→exact、ch5→pvf-only（不套 A12）、未知→rejected（探针 + wasm init 测试 + 本轮导入实测）；`speedRateMax` 无 clamp；PvP 3000/700 标 provisional；Go `NewWorldWithProfile`/wasm `init(coreJson, profileJson?, lineAJson?)` 可注入。**不通过点**：R1-A2（TS 硬编码 A12 值，不可覆盖）、R1-A5（残留旧常量）、R1-A6（运行时未接线、`register` 不存在的文档失实）。 |
| 6 | golden 01/02/03 保持 0 diff；04 按 PC 实证公式重录并保存旧值/差异/依据 | **通过** | 01/02/03 与 HEAD CRLF 归一逐字节一致；04 重录 300 帧（inputMasks `[0,2,32]`、命中 `[79,97,118]`、hpDrops `1109/989/802`、hitstopFrames `[]`、maxGoblinHitstun 12、maxGZ 27.5、combo 3、finalPlayerXf 532.441、finalGoblinXf 762.671）；旧文件 `tests/golden/legacy/04_hit_hitstop_juggle.pre-t12.jsonl` == HEAD 04（本轮实测）；命令重生成 4/4 MATCH；`cmd/golden/main.go:109-137` 注释保留旧说明与依据；`golden-fixtures.test.mjs` 仅 04 断言更新（captain 授权）。**注意**：`hitstopFrames=[]` 与 `hitStopRaw=60` 均标 provisional ✔；`docs/impl` §9#11 的 TS `launchVz` 与 Go `LiftUp` 来源差异已在文档声明但未解决（R1-A2）。 |
| 7 | 新增物理/判定单测全部通过 | **通过** | `tests/physics/physics.test.ts`（21 项，覆盖数据同源、加载/回退、移动表与两段缩放、重力/跳跃峰值、reaction 映射与全部受击分支、减速积分、反弹、无敌 tick、liftUp、判定辅助、sampleFrameBoxes、无敌/顿帧配置）+ `wasm-crosscheck.test.ts`（2 项）→ 本轮 23/23；t14 67 项 TS 探针 + 26 项 Go 探针亦复跑通过。**覆盖缺口**：无 Go 状态机起身无敌用例（R1-A1）、无 TS/Go 状态机逐帧对拍（R1-A3）、无不同 `.mob width` 的 hurtbox 用例（R1-A4）。 |
| 8 | `npx tsc --noEmit` / `npm run build` / `npm run test:wasm` 通过 | **通过** | 本轮实测均 exit 0（§3）；wasm 与源码重编字节一致，build 前后产物哈希一致。 |

## 5. 写范围与越界检查

- **线 A 契约内文件**（t12 inScope）：`web-client/src/{main.ts,dungeonEngine.ts,input.ts,types.ts}`、`web-client/core/**`、`web-client/public/wasm/core.wasm`、`web-client/src/data/**`、`web-client/tests/golden/**`、`web-client/tests/physics/**`、`web-client/tests/baseline/golden-fixtures.test.mjs`、`docs/impl/line-a-physics.md`。`git status` 可见的对应改动：`core/sim/sim.go`、`core/cmd/{golden,wasm}/main.go`、`core/{golden,diff_runner}.exe`、`core/sim/{profile.go,physics_probe.go,profiles/**}`、`public/wasm/core.wasm`、`src/data/**`、`src/{dungeonEngine,main,input,types}.ts`、`tests/golden/04...`（+ `tests/golden/legacy/` 新增）、`tests/physics/**`、`dist/**`（`npm run build` 重建，属验收命令产物）、`docs/impl/line-a-physics.md`。与 t12 文件清单一致。
- **非线 A 的并行改动**（工作区共享未提交，按内容归属他线，不判越界）：`src/pvfCatalog.ts`、`src/pvfFormat.ts`、`src/pvfWorker.ts`、`src/a12Client.ts`（线 B/协议线，含 t13 的 `PvfAtkDef.hitStop/knuckBack/bounce/forceHitStunTime` 与 4 值 `damageReaction`）、`src/data-pvf/**`、`src/protocol/**`、`src/protocol-ui/**`、`tests/data-pvf/**`、`tests-protocol*/**`、`tsconfig.json`（`allowImportingTsExtensions` 属 t13 已授权 amend）、`client-patch-ch12/manifest.json`（本地既有改动）。线 A 未写 `pvf*.ts`/`a12Client.ts`/`src/main/java`/`src/data-pvf/**`（工作区 diff 中这些文件的改动内容为线 B/协议线特征，且 `docs/impl/line-a-physics.md:42` 声明未触碰，与 `git diff -- src/main.ts src/dungeonEngine.ts` 的 hunk 只落在物理/判定/输入区段相符）。
- **未发现越界写入**。需提示：工作区同时含其他线未提交改动，`git diff` 不能单独证明归属，只能按内容与 hunk 范围判断；t20 集成时以 `git diff` 再核对一次。
- 无 `TODO/FIXME/HACK/XXX` 残留（scope 内 grep 0 命中）。
- 测试特判检查：`core/sim/sim.go` 无 `golden`/场景名/输入帧号特判（只按输入位与 profile 运算）；`golden-fixtures.test.mjs` 只更新 04 期望值（授权），未放宽 01/02/03；04 场景重排写进 `cmd/golden/main.go` 并保留旧说明；重录不是「改物理去凑旧值」，而是按 `sub_5062F0` 公式重算后重排输入。`tests/golden/legacy/` 在顶层 `tests/golden/` 之外（`wasm_diff_runner.mjs` 只扫 `*.jsonl` 顶层），不会误入对拍（本轮 `readdirSync` 过滤结果 4 文件）。
- 既有功能：`/webplay/` 加载路径本轮未复跑（采信 t14 的 HTTP 13/13 + headless Chrome 14.3s 到登录界面、exceptions/consoleErrors 全 0）；`tsc`/`build` 通过；01/02/03 golden 与 HEAD 逐步一致，说明移动/跳跃/连段旧行为未被破坏。

## 6. 来源可追溯性核对（摘要）

| 数值/公式 | 来源 | 消费点 | 判定 |
|---|---|---|---|
| walk 143/119/114/95、dash 286/238/136/114、airYDivisor 2、dashJumpX 286 | t1 §1.1/§1.2/§2/§3；t6 example `a12-baseline.profile.json`（65 条 provenance） | `physicsProfile.ts` / `profile.go` → `main.ts`、`dungeonEngine.ts`、`sim.go` | 可追溯 ✔ |
| gravity 1500 | t1 §4.1（三处 `push 0xFFFFFA24`），静态实证 | profile `physics.gravity` | 可追溯，实时值待 t4 ✔ |
| 起跳 vz 430 | `[jump power]`（`.chr`）+ `extract` 工具；t4 未取得实测 | profile `jumpVzFromPvf`/`jumpVzFallback` | provisional 已标注；`docs/impl` §9#3 ✔（不可宣称实测） |
| hitStopRaw 60 / `s=v2[4]×0.01` | `extract_pack.py:84` 默认字典，非 A12 PVF 数据（t1 §8.1 #3、t2 §2.2） | `lineA.hitStopRaw` → `computeHitReaction` | provisional/uncertain=true、文档标注 ✔（但文案在 `floatRandom` 上矛盾，R1-A7） |
| 800/400、`trunc(s×333)`、else 150/30、插值 | t1 §5.2（`sub_5062F0` 0x5062F0）；t2 §2.2 reaction 映射 | `computeHitReaction` | 可追溯 ✔ |
| `-1000*speed/delay` 整数截断 | t1 §5.2 行 110-121（`0x5064AF`） | `computeHitReaction` TS `intDivTrunc` / Go `math.Trunc` | 可追溯 ✔（Go 与 TS 对负数向零截断一致） |
| `vx=trunc(vx×-0.2)` 仅 X 轴 | t1 §7（`0x5075B8`） | `bounceHorizontal` / `BounceHorizontal` | 公式可追溯；触发条件 provisional 已标注 ✔ |
| 起身无敌 500ms PvE（30 tick）/ 700ms PvP（42，provisional） | t6 provenance `etcparameter.etc` 第 57 行；t1 §1.3 | `StandUpInvincibleTicks` → `sim.go:701`、`dungeonEngine.ts:3573` | 数值可追溯；**Go 未消费 → R1-A1** |
| attack3 帧 2/3 0x0F 框 | t2 §4（`.ani` 实测：`-32,-13,0,179,26,94` / `15,-13,1,137,26,138`） | Go `activeAttackBox`、TS `sampleFrameBoxes` | 可追溯 ✔（`.ani` 0x0E 与 attack1/2 fallback 未定位，已声明 provisional） |
| 25 槽 `getMoveSpeedRate` | t1 §2.1 `0x51B3E0`；来源未追（t1 §11#5） | 两端传 `nil`/`null`→1.0 | 接口支持、默认 1.0、已注明 ✔ |
| 浮空初速 `[lift up]` | Go `core.json` `AttackInfo.LiftUp=300`（PVF 值）；TS 技能表 `launchVz` px/tick 旧值（264） | `sim.go:461` / `dungeonEngine.ts:3484` | **TS 数据源为自造旧值、两内核不一致 → R1-A2** |
| reaction 映射 | t2 §2.2：none0/damage1/down2/except human3 | `ReactionClass`（Go）/`reactionClass`（TS）；但 TS 普攻调用方写死 `'down'/'damage'` | 映射函数可追溯 ✔；**调用方未读 `.atk` → R1-A2** |
| 掉落物/手雷/载具 vz | 旧 TS 值（0.55/0.42/0.25 px/tick），无 PC 证据 | `dungeonEngine.ts:1087/2967/3068` | **未入 profile → R1-A5** |

## 7. 版本配置 / 数据驱动核对

- **已成立**：profile JSON ↔ Go embed ↔ TS 常量三方一致（`physics.test.ts:42-60` + 本轮 SHA-256 实测）；wasm 重编与 `public/wasm` 字节一致 → Go embed 确实嵌入当前数据；`ch12`→exact、`ch5`(`engine=null`)→`pvf-only` 且 `profile=null`、未知（含 `a12`）→`rejected`（TS 探针、Go physicsProbe、`wasm-crosscheck` 的 `init` 注入测试均通过）；`DnfCore.init(coreJson, profileJson?, lineAJson?)` 与 `NewWorldWithProfile` 具备注入接口；`setPhysicsProfile` 供 t20/t24 注入；`speedRateMax` 仅字段不 clamp（探针 rate=6.0 不截断、单测断言）。
- **未成立**：运行时（浏览器）不调用加载器（`main.ts:51` 导入未用，R1-A6）；`register` 接口不存在而文档声称存在；TS 普攻反应/浮空参数不可被 profile/ch5 覆盖（R1-A2）；ch5 未注入时静默使用 ch12（R1-A6，运行时层面）；`floatRandom` 公告与实现不符（R1-A7）。

## 8. provisional / 未解决项核对（与 t4 裁决一致）

| 项 | 实现/标注 | 审查意见 |
|---|---|---|
| 起跳 vz 430 | profile `jumpVzFallback` + `jumpVzFromPvf=true`，`uncertain/provisional` 字段、注释、单测 | 未宣称实测 ✔（t4 未取得原版实测，本轮沿用） |
| 实时重力 `sub_1FCE845` | 使用静态 1500，注释标静态基线；无实测 | 已注明；不宣称实测 ✔ |
| hitStopRaw 60 | `hitStopRaw.uncertain=true`、`source` 说明工具默认、`docs/impl` §9#1、单测断言 source 匹配 provisional/待 t4 | 标注完整 ✔；与 `floatRandom` 文案矛盾属另一项（R1-A7） |
| hitstop 独立顿帧 | `ticks=0` 默认不启用，非零仅 profile 启用；golden 04 `hitstopFrames=[]` | 旧 4/4/7 与 2 tick 已取消 ✔；文档 §9#2 声明待 t4 ✔ |
| liftUpVz.scale=1.0 | `provisional:true`，旧 1.58 已移除 | TS 侧初速值本身仍为旧表 264（R1-A2）；Go 用 300（数据来源 core.json） |
| groundBounce 默认禁用 | `enabled:false`，factor/threshold 仅显式开启生效 | 旧 0.32/0.28 已不作为默认 ✔ |
| horizontalBounce 触发条件 | 以落地/撞边界近似，`provisional:true` | 已声明 ✔ |
| specialReaction3 默认禁用 | 告警只在 `HitResult.Warnings` 返回，运行时丢弃（R1-A8） | 数值按 else 分支 ✔；告警不可观测 |
| 25 槽 rate | 默认 nil → 1.0，接口可注入 | 已声明来源未追 ✔ |
| downTicks 42 | provisional 字段 + 注释 | 已声明 ✔；两内核 down 积分差异见 R1-A3 |
| PvP 3000/500/0/700 | profile 含 PvP 值，单测断言 pvp=3000/700，文档标 provisional | 已声明 ✔（t1 §1.3 称 PvP 未取，此处以 t6 示例为唯一来源并标注） |

## 9. 与 t10/t11 需求节点对照（线 A 相关行）

| 节点（t10/t11） | 要求 | 结果 |
|---|---|---|
| MOVE-01..06 | walk/dash/air/dashJump 按 profile、斜向按轴取表、城镇/副本共用、`/85`→`/1000`、`selfMoveSpeed` 初值不启用倍率、无 clamp | **通过**（探针 + 单测 + 源码；城镇 `main.ts:2020-2027`、副本 `dungeonEngine.ts:1247-1253`、`selfMoveSpeed=0`；`sendTownMove` 上报 `round(hypot)`；旧常量仅注释） |
| JUMP-01/02/03 | vz provisional、重力静态 1500、各实体共用 px/s²×dt、浮空随机 0.8~1.2 入配置 | **部分**：玩家/怪物已统一 px/s²；**掉落物/投掷物/载具仍 px/tick 旧值（R1-A5）**；随机仅配置未消费（R1-A7，t10 标 P1 随机部分） |
| HITSTOP-01/02 | 独立顿帧未定位；旧 4/4/7 与 2 tick 不得宣称实证；默认不启用、可配置 | **通过（已声明未定位）**：`ticks=0`，非零仅 profile 启用；golden 04 hitstopFrames=[]；文档/代码/单测一致；t11 允许「可配置默认 + 标注 provisional」 |
| STUN-01 | `sub_5062F0` 完整分支、reaction 映射、`v2[3]/v2[6]/-1/3`、插值取 min、`-1000*v0/delay` | **通过**（公式/映射/单测/探针）**附**：运行时调用方未从 `.atk` 取 reaction/liftUp（R1-A2）、TS/Go down 积分分叉（R1-A3） |
| KNOCK-01/02 | 初速 800/400、线性减速、不瞬时跳位、权重公式删除 | **通过**（Go `g.VX=Facing*speed` + accel；TS `mob.vx/knockbackAccel` + `stepMonsters` 积分；`weightScale`/`45000/weight`/`520-recov*0.22` 仅注释）**附**：Go down 分支不消费 accel（R1-A3） |
| KNOCK-03 | `v2[3]`/`v2[6]`/reaction 3 禁用+告警 | **部分**：分支实现与单测 ✔；运行时告警丢弃（R1-A8） |
| BOUNCE-01/02 | X 轴 `trunc(vx×-0.2)`；Z 弹跳不启用；起身无敌 500ms profile | **部分**：公式与禁用 ✔；**Go 起身无敌未拦截（R1-A1）**；玩家受击后 650ms 等硬编码仍存（R1-A5） |
| BOX-01/03/05/06 | 3D AABB、`.ani` 0x0F/0x0E 帧框 + delay_ms、hurtbox 由 `.chr/.mob` + `.ani` 0x0E、怪物攻击 3D | **部分**：剑士普攻与 Go 攻击框帧驱动 ✔、怪物攻击 3D ✔；**hurtbox 未数据化/两内核不一致（R1-A4）**；`.ani` 0x0E、floatingHeight、`.chr width` 未接入（已声明） |

## 10. 未覆盖 / 本审查未复跑项

1. 未复跑 t14 的 HTTP 冒烟（13/13）与 headless Chrome 加载（14.3s、exceptions 0）；采信 `docs/verify/line-a/evidence/{http-smoke,browser-smoke}.json` 与 `webplay-load.png`。
2. 未在浏览器内做战斗端到端（登录→副本→普攻/受击）：本轮只做纯函数/内核探针、golden 与源码核对；R1-A2 的影响按代码与数值推算（TS 264 px/s → 半隐式峰值 ≈ 21 px vs Go 300 → 27.5 px），未做成浏览器实测。t14 §10.2 已说明同类边界。
3. 未逐行评审 t12 全部测试断言（已运行 23/23 + 13/13 并核对关键断言项）；未评审其他线的文件。
4. 未改任何产品文件；临时重编产物和 golden-regen 位于 `%TEMP%\t16-review-55f9399d\`（可删除），未写入仓库。

## 11. 复现命令（从仓库根，PowerShell）

```powershell
cd web-client
npx tsc --noEmit
npm run build
npm run test:wasm
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/physics.test.ts tests/physics/wasm-crosscheck.test.ts
node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs
node scripts/line-a/physics-probe.mjs
node --experimental-transform-types --import ./scripts/line-a/ts-resolve-hook.mjs scripts/line-a/ts-profile-probe.mjs
node scripts/line-a/invuln-probe.mjs          # exit 2 = G1 复现（R1-A1）
# 独立重编/重生成（产物写入临时目录，不写仓库）
cd core
$tmp = Join-Path $env:TEMP 't16-review'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$env:GOOS='js'; $env:GOARCH='wasm'
go build -o "$tmp\core.rebuilt.wasm" ./cmd/wasm
Remove-Item Env:GOOS,Env:GOARCH
go build -o "$tmp\golden.rebuilt.exe" ./cmd/golden
go build -o "$tmp\diff_runner.rebuilt.exe" ./cmd/diff_runner
& "$tmp\golden.rebuilt.exe" ..\tests\core.json "$tmp\golden-regen"   # 4 文件，与 tests/golden 行尾归一后逐字节一致
```

环境：Node v24.14.0 / npm 11.9.0；Go `D:\application\go\bin\go.exe` go1.27.5 windows/amd64；vite 6.4.6；HEAD `c25029d`。

## 12. 对下游（t20 修复/集成、t26 复验）的要点

1. **必须先修**：R1-A1（Go 无敌拦截 + 探针 OK + golden 用例）、R1-A2（TS 读取 `.atk` 数据并统一两内核浮空单位；建议以 `PvfAtkDef.liftUp`/`damageReaction` 为源，在 `performNormalAttack`/`stepMeleeFrameHit` 中从 `.atk` 取值，`.atk` 缺失时显式回退+告警，并补 TS 与 Go 的对照）。
2. **建议同批修**：R1-A3（down 积分/状态机统一）、R1-A4（Go 消费 `.mob width`，`.ani` 0x0E/floatingHeight 接入或书面降级）、R1-A5（掉落物/投掷物 vz 与无敌值入 profile/登记）、R1-A6（版本切换接线，删除未用 import；实现或更正 `register` 文档）。
3. **文档/数据卫生**：R1-A7（floatRandom 文案）、R1-A8（运行时告警输出）、R1-A9（定稿重编 exe 并记录哈希）、R1-A10（引用/笔误修正）。
4. 修复后复验命令同 §11；G1 修复须 `node scripts/line-a/invuln-probe.mjs` 返回 OK 且 golden 04/新增无敌用例 0 diff；R1-A2 修复后重录受影响的 golden 并与 `tests/baseline/golden-fixtures.test.mjs` 同步（captain 授权范围内）。
