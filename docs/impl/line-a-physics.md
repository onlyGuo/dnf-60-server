# 线 A：移动 / 物理 / 受击 / 判定与确定性内核改造说明（t12，web-engineer-1；t41 repair-round-2 修订）

> t41 修订（2027-01-01，web-engineer-1）：按 t16 审查 R1-A1..A10 修复，逐条见文末 §12；§5/§7/§8/§9/§10/§11 中带「t41」标记的段落为本轮新增/修改。
> t46 修订（2027-01-01，web-engineer-1）：按 t42 审查 R2-A1..A10 修复，逐条见 §13；§5/§9/§10/§11 中带「t46/R2-」标记的段落为本轮新增/修改。

> 契约：`docs/design/web-parity-plan.md` §4.1（t11 定稿）+ captain 裁决（golden 04 重录、`hitStop` 字面解析/显式暂定默认、`speedRateMax` 不 clamp、PvP provisional、`/1000` 与初值 1000、`profileId` ch12/ch5、px/s × dt）。
> 实证来源：`docs/reverse/motion-physics.md`（t1，已按 t34 修正 hitstop 说法）、`docs/reverse/combat-skill-damage.md`（t2）、`docs/reverse/tvmp-calibration.md`（t4：动态校准受阻，vz/重力读取/hitstop 未取得原版实测）、`docs/compare/web-vs-pc.md`（t10）、`docs/test/baseline.md`（t9）。

## 1. 结论

| 项 | 状态 |
|---|---|
| 移动表/斜向/空中/冲刺跳 与 千分比属性缩放（`/1000`，不再 `/85`、无 clamp） | ✅ profile 驱动，城镇（`main.ts`）与副本（`dungeonEngine.ts`）共用同一份数据 |
| 重力 `-1500`（静态实证）；起跳 vz `[jump power]` 430（provisional，待 t4） | ✅ 数据在 profile；半隐式 Euler 60Hz；积分次序待确认已注明 |
| 受击硬直/击退初速/线性减速/水平反弹 按 `sub_5062F0`（0x5062F0）实证分支 | ✅ Go 与 TS 均改；旧 Go 近似（pushAside×3.6、437ms 硬直、hitstop 4/4/7、落地弹跳 0.32、liftUp×1.58）全部作废 |
| 命中判定 3D AABB（`.ani` 帧 0x0F 框 + `delay_ms`、profile hurtbox 表） | ✅ Go `activeAttackBox` 用真实 `.ani` 攻击框；TS 剑士普攻改帧级 3D 判定，怪物攻击玩家/玩家打怪均 3D AABB |
| 版本化常量、`ch5/A5` 可覆盖、不静默回退 A12 | ✅ `src/data/**`、`core/sim/profiles/**` 同源；`ch5` 示例 `engine=null` → `pvf-only`（null）+ 告警 |
| golden 01/02/03 0 diff；golden 04 按 PC 实证重录（旧值保留） | ✅ 见 §6 |
| 新增物理/判定单测（`tests/physics`）+ 跨内核对拍（TS ↔ Go wasm） | ✅ 当前 33/33 通过（physics.test.ts 29 + wasm-crosscheck.test.ts 4；t46 复测，见 §10） |

## 2. 文件清单（本线改动）

**新增**
- t41：`web-client/tools/gen-profile-data.mjs`（profileData.ts 生成脚本）、`web-client/tests/golden/line-a/05_wakeup_invuln.jsonl`（起身无敌独立 golden，240 帧）。
- `web-client/src/data/physicsProfile.ts` —— `PhysicsProfile` 类型、`parsePhysicsProfile` / `loadPhysicsProfile` / `loadPhysicsProfileDetailed`、`DEFAULT_PHYSICS_PROFILE`，以及纯函数：`computeMoveVelocity`、`getMoveSpeedRate`、`moveAttrScale`、`moveSpeedPxPerSec`、`reactionClass`、`computeHitReaction`、`bounceHorizontal`、`integrateKnockbackVx`、`integrateVertical`、`standUpInvincibleTicks`、`liftUpVz`、`boxesOverlap`、`boxToWorld`、`makeHurtBox`、`sampleFrameBoxes`、`trunc`、`intDivTrunc`。
- `web-client/src/data/profileData.ts` —— 由 `src/data/profiles/*.json` 经 `web-client/tools/gen-profile-data.mjs` 机械生成的 TS 常量（tsconfig 未开 `resolveJsonModule`；JSON 仍为权威副本）；`tests/physics/physics.test.ts`「profile 数据同源」断言 TS 常量与 JSON / docs 示例一致。
- `web-client/src/data/profiles/ch12.profile.json`、`ch5.profile.json` —— 拷自 `docs/design/examples/`（t6 `dnf/version-profile/1`）。
- `web-client/src/data/profiles/ch12.lineA.json` —— 线 A 补充校准项（t6 schema 的 `engine` 段 `additionalProperties=false`，故独立文件）：`hitStopRaw`、`hitstop`、`decaySwitch`、`floatRandom`、`liftUpVz`、`groundBounce`、`horizontalBounce`、`downTicks`、`specialReaction3`、`jumpVzFallbackPxPerSec`、`input`（键位/双击窗口）、`backstep`、`hitboxes`、`friction`。
- `web-client/core/sim/profile.go` —— Go 侧同源 profile（`go:embed profiles/ch12.profile.json` + `profiles/ch12.lineA.json`）、`ParsePhysicsProfile`、`LoadEmbeddedCh12Profile`、`ComputeMoveVelocity`、`GetMoveSpeedRate`、`MoveAttrScale`、`ReactionClass`、`ComputeHitReaction`、`BounceHorizontal`、`StandUpInvincibleTicks`。
- `web-client/core/sim/physics_probe.go` —— `PhysicsProbe(argsJSON)`（wasm `physicsProbe` 导出），供 `tests/physics/wasm-crosscheck.test.ts` 对拍。
- `web-client/core/sim/profiles/{ch12.profile.json,ch12.lineA.json}` —— 与 `src/data/profiles/` 字节一致的 Go embed 副本（单测断言一致）。
- `web-client/tests/physics/physics.test.ts`、`wasm-crosscheck.test.ts`、`ts-resolve-hook.mjs`。
- `web-client/tests/golden/legacy/04_hit_hitstop_juggle.pre-t12.jsonl` —— 重录前旧 golden 04（仅存档，不在 `tests/golden/*.jsonl` 顶层，runner 不会扫到）。

**修改**
- `web-client/src/dungeonEngine.ts`（物理/判定区段）
- `web-client/src/main.ts`（城镇移动输入/速度/同步速度 + profile 注入 + `selfJumpPower/selfHitRecovery` 传入）
- `web-client/src/input.ts`（键位与双击窗口从 profile 注入，默认与旧行为一致）
- `web-client/src/types.ts`（`DnfCoreWasm.init` 可选 `profileJson/lineAJson`；`physicsProbe?`）
- `web-client/core/sim/sim.go`、`web-client/core/cmd/golden/main.go`、`web-client/core/cmd/wasm/main.go`、`web-client/core/golden.exe`、`web-client/core/diff_runner.exe`
- `web-client/public/wasm/core.wasm` + `web-client/dist/wasm/core.wasm`（重新编译后 SHA-256 一致）
- `web-client/tests/golden/04_hit_hitstop_juggle.jsonl`（重录，仍 300 帧）
- `web-client/tests/baseline/golden-fixtures.test.mjs`（仅 04 断言与标题；captain 授权）
- `web-client/dist`（`npm run build` 重建：assets hash 变化 + wasm 同步）

**未改动**：`pvfCatalog.ts`、`pvfFormat.ts`、`pvfWorker.ts`、`pvfPanels.ts`、`pvfTooltip.ts`、`a12Client.ts`、`src/main/java`、`src/data-pvf/**`（其他成员在并行改动这些文件，本线未触碰）。

## 3. 数据契约与加载

- `PhysicsProfile` 字段与 t6 schema 的 `engine` 段一一对应：`tickHz`、`movement{walk{x,xSlant,y,ySlant}, dash{...}, airYDivisor, dashJumpX, speedRateScale, speedRateMax}`、`physics{gravity, jumpVzFromPvf}`、`hit{recoveryMax{pve,pvp}, delayMaxMs{pve,pvp}, delayMinMs{pve,pvp}, standUpInvincibleMs{pve,pvp}, knockbackDefault, knockbackHeavy, hitstopScaleMs, knockbackDecelPerMs, bounceFactor}`。未自造 schema 字段。
- A12 取值（t6 示例档案）：walk 143/119/114/95；dash 286/238/136/114；airYDivisor 2；dashJumpX 286；speedRateScale 0.001；speedRateMax 1.0（仅保留，**不做 clamp**）；gravity 1500；jumpVzFromPvf true；hit `recoveryMax 2000/3000`、`delayMaxMs 500/500`、`delayMinMs 0/0`、`standUpInvincibleMs 500/700`、`knockbackDefault 400`、`knockbackHeavy 800`、`hitstopScaleMs 333`、`knockbackDecelPerMs 1000`、`bounceFactor -0.2`。
- `profileId` 用 `ch12` / `ch5`（不是 `a12`）；`loadPhysicsProfile('a12')` → `null` + `mode='rejected'`（未知版本）。
- `loadPhysicsProfile('ch5')` → `null`（`a5-draft.engine=null`），`loadPhysicsProfileDetailed('ch5')` → `mode='pvf-only'` + 告警。**两种 null 都不套用 A12 常量**。
- Go wasm `DnfCore.init(coreJson, profileJson?, lineAJson?)`：不传 → 嵌入 ch12；传 ch5（engine=null）→ `{ok:false, mode:'pvf-only', error, warnings}`。单测覆盖。
- PvP 值：`recoveryMax.pvp=3000`、`standUpInvincibleMs.pvp=700` 来自 t6 示例档案（etcparameter.etc 第 54–57 行）；t1 §1.3 称 PvP 未知 → 代码/文档/测试均标 **provisional 待实证**，缺失时退 PvE 并告警。

**lineA 补充校准项（provisional 说明）**

| 键 | 值 | 状态/来源 |
|---|---|---|
| `hitStopRaw.value` | 60 | **provisional/工具默认**：`extract_pack.py:84` 默认字典；A12 全量 `.atk`（t5 `atk.json` 3570 文件、33 个 kv 标签）无 `hit stop`/`hitstop`/`hit delay`/`hit time`/`hit recovery`；`CAttackInfo+228` 是 `[human active status rate]`（t2）。`s = v2[4]*0.01`。待 t4 校准。 |
| `hitstop.ticks` | 0 | **未定位**：t1 §8.1 无独立顿帧函数；旧 Go 4/4/7 tick 与旧 TS 2 tick 均无 EXE 出处，不保留。0=不启用；单测覆盖非零配置。 |
| `decaySwitch.value` | true | `CSafeInt(this+0x2494)!=0` 才启用击退位移/减速（t1 §5.2）；字段语义待确认（t1 §11#7），PvE 正常受击默认开。 |
| `floatRandom` | vertical [0.8,1.2]、horizontal [0.9,1.1] | t1 §6.2 实证区间（竖直 vz ×0.8~1.2；高度参数 ×0.9~1.1）。本轮仅把区间写入配置并在文档记录；Go/TS `applyPlayerHit` 尚未消费（见 §9 待办）。 |
| `liftUpVz.scale` | 1.0（provisional） | 浮空初速 vz = `.atk [lift up]` × scale；真实 vz 来自 `.tvmp sub_1FB4D77` 不可读；旧 Go `×1.58` 无出处已移除。 |
| `groundBounce.enabled` | false | Z 轴落地弹跳无 PC 证据（t1 §7 只有 X 轴 -0.2）；旧 Go 0.32 / 旧 TS 0.28 已禁用（保留 factor 0.32/threshold -180 仅作显式开启选项，默认关闭）。 |
| `horizontalBounce.enabledOnLand` | true（provisional 触发条件） | 公式实证：X 轴 `vx = trunc(vx × bounceFactor)`（`0x5075B8`，t1 §7）；触发条件 `phys+0xDC==4`/`this+0x22F0` 未完全定位 → 近似用「落地」与「撞世界 X 边界」。 |
| `downTicks.value` | 42（provisional 旧值） | 倒地持续 tick；旧 Go 42/48 无出处，统一为一个可配置值。 |
| `specialReaction3.enabled` | false | `reaction=3 (damage except human)` → `sub_56CE30` 未反编译；缺省不启用、按 else 分支计算并告警。 |
| `jumpVzFallbackPxPerSec.value` | 430（provisional） | `[jump power]` 取不到时的缺省（剑士 430）；`.tvmp` 不可读，待 t4。 |
| `input` | 键位 + `dashTapWindowFrames=16` | 旧 `input.ts` 键位外置（MOVE-07 P1，待 t4 实测）；默认与旧行为一致。 |
| `backstep` | recoilVx 4.4 px/tick、vz 4.2 px/tick | 技能 #169 后跳旧 TS 自造值（vz 换算 ×60 → 252 px/s）。 |
| `hitboxes` | 见 §5 | `attack1/2Fallback {x:16,y:-16,z:0,w:112,h:32,d:92}` 来自旧 Go `sim.go`（attack1/2 `.ani` 无 0x0F 框，t2 §4：可能由武器判定/引擎默认盒生成，未定位）；mob hurtbox 由 `.mob width/floatingHeight` 数据驱动 + profile 缺省。 |
| `downFriction` / `hitGroundedFriction` | 0.82 / 0.92 | 旧 Go `g.VX *= 0.82/0.92` 自造摩擦；外置为可配置常量并标 provisional。 |

## 4. 移动与缩放（MOVE-01..06）

**两段缩放**（t1 §2.1）

- 层 A `getMoveSpeedRate(axis)`：`axis>1 → 1.0`；否则 `1.0 + Σ slots[0..24]`。本轮 25 槽来源未追（t1 §11#5）→ Go/TS 传空槽（rate=1.0）。**不设上限 clamp**；`speedRateMax=1.0` 仅保留字段（`flt_10C8D88=1.0` 是基类虚槽 `vtable+0x4E4` 桩的返回值，25 槽累加版 `0x51B3E0` 无上限证据）。单测断言 rate=2.0 时不被截断。
- 层 B 属性千分比：`s = attr * speedRateScale`（0x505580 `setMoveDir`，`flt_10C4BB8=0.001`）。`attr=850 → 0.85`；`attr<=0`（未收到 0:2 属性包）→ 1.0，不启用倍率。
- 奔跑/斜向：`isSlant = dx≠0 && dy≠0` → X 取 `xSlant`、Y 取 `ySlant`（不是 ×0.707）；奔跑同理 `dash.xSlant/ySlant`。
- 空中（普通跳）：X 仍用行走表（不折半），Y = `floor(walk.y / airYDivisor)` = 57、`floor(95/2)` = 47（t1 §3.1 `sar eax,1`）。
- 冲刺跳：起跳瞬间按住 DASH/处于 dash → `mode='dashJump'`，X = `dashJumpX` = 286、Y = 0（t1 §3.2）。
- 单位：`px/s × dt(1/60)`。旧 TS `dungeonEngine` 的 2.5/1.65（walk）、4.3/2.5（dash）与 `main.ts` 的 2.35/1.55、4.1/2.45 常量全部删除。
- 城镇 `main.ts`：`selfMoveSpeed` 初值 100（/85→1.176）改为 **0 = 未收到属性包（不启用倍率）**；`st.moveSpeed>20` 时取服务端属性原值（850）；`computeMoveVelocity(profile,...)` 同副本；`sendTownMove` 的 speed 改为实际速度 `round(hypot(vx,vy))`（旧写死 140/240 作废）。
- 副本 `dungeonEngine`：`attrScale = moveAttrScale(pctx.selfMoveSpeed, speedRateScale)`；`actionWalk` 技能行走 ×`actionWalkSpeedFactor` 0.78。

## 5. 受击（sub_5062F0，0x5062F0；t1 §5.2）与 3D AABB 判定

**reaction 映射**（t2 §2.2 `[damage reaction]`→`CAttackInfo+236`）：`none→0`、`damage→1`、`down→2`、`damage except human→3`。

```
s = v2[4] * 0.01
v2[2]==1 → speed = 800 px/s, delay = trunc(s*333)          // reaction1
v2[2]==2 → speed = 400 px/s, delay = trunc(s*333)          // reaction2
else:
  v2[3]!=0 → 0 / 0
  v2[2]==-1 → 0 / 30ms
  否则 base = 400 / 150ms
     v2[6]!=0 → delay = v2[6]（直接覆盖，不与 base 取 min）
     否则 rec = hitRecovery; rmax/dmin/dmax = profile.hit[mode];
          denom=max(rmax,1); interp = (rmax-rec)*(dmax-dmin)/denom（<=0 → 0）；
          interpDelay = trunc((dmin+interp)*s); delay = min(base, interpDelay)
decaySwitch 开：accel = trunc(-1000*speed/delay)（整数截断，随朝向取反）否则 speed=0, accel=0
v2[2]==3 → specialReaction3 缺省不启用 → 按 else 分支 + 告警
```

- 数值：`s=60*0.01=0.6` → `delay = trunc(0.6*333) = 199ms`（12 tick@60Hz，ceil）；reaction 1 → `accel = trunc(-1000*800/199) = -4020`；reaction 2 → `trunc(-1000*400/199) = -2010`；else rec=250 → `interp=437.5`、`interpDelay=trunc(262.5)=262` → `min(150,262)=150`；rec=2000 → `interp=0`、`interpDelay=0` → delay=0。
- **`v2[4]` 的 PVF 来源**：A12 全量 `.atk` 无 `hit stop` 等标签 → 使用 profile `hitStopRaw=60`（**provisional/工具默认/待 t4 校准**）。t13 已为 `PvfAtkDef` 增加 `hitStop?`（字面解析，A12 数据下为 `undefined`）；t12 按定稿不依赖该字段（t20 可接线 `atk.hitStop ?? profile.lineA.hitStopRaw.value`）。
- **hitstop（独立顿帧）**：未定位 → `hitstop.ticks=0` 默认不启用；Go/TS 均只在 `ticks>0` 时设置冻结，单测覆盖非零配置。
- **浮空**：`vz = .atk [lift up] × liftUpVz.scale(1.0 provisional)`。TS 侧技能表 `launchVz` 仍是旧 px/tick 单位 → `× tickHz × scale` 转 px/s（技能表数据化归线 B/t20；与 Go `[lift up]` 数值可能不同，属技能数据层遗留，非本线物理公式差异）。
- **反弹**：X 轴 `trunc(vx × -0.2)`，向零截断（`400→-80`、`-400→80`、`333→-66`；与 schema 描述 "floor" 措辞不同，以 t1 机器码 `sar`/`shr+add` 的向零截断为准）；Go 撞世界 X 边界、TS 落地与撞房间 X 边界触发（provisional 触发条件）。Z 轴落地弹跳默认禁用。
- **位移**：Go `g.VX = Facing*speed; g.KnockbackAccel = Facing*accel`，`stepGoblin` 先 `X += VX*dt` 再线性减速、跨零归零；TS `mob.vx/knockbackAccel` 同样以速度积分（旧 `mob.x += dir*knockbackX*weightScale` 瞬时跳位删除），旧 `weightScale=clamp(45000/weight)`、`hitstunMs=clamp(520-recov*0.22)` 删除。
- **起身无敌**：`standUpInvincibleMs.pve=500` → 30 tick（PvP 700 → 42，provisional）；Go `InvulnTicks`（原硬编码 500 改 profile），TS `mob.invulnMs`（无敌期间 `damageSingleMonster` 直接返回）。
- **倒地**：Go `DownTicks = lineA.downTicks = 42`（旧 48/42 统一）；TS `downWaitMs = downTicks × tickMs`（provisional）。

**t41（R1-A1/A2/A3/A4/A5/A8）修订**

- **起身无敌守卫（R1-A1）**：`core/sim/sim.go` 的 `Step` 命中判定已加 `g.InvulnTicks <= 0`（无敌窗内攻击框即使覆盖 hurtbox 也不命中、不置 `AttackHitMask`、不造成伤害/状态变化，保持可出招）；`applyPlayerHit` 开头另有防御性早退。`invuln-probe.mjs` 退出码由 2 → 0（verdict=OK）。独立 golden `tests/golden/line-a/05_wakeup_invuln.jsonl`：183 起身、184 出 attack1（184..219 hp 恒 802/state=idle）、215 窗后 attack2 → 220 命中 hp 680。04 与顶层 4 文件/900 帧未变（守卫只在无敌窗内攻击时生效，04 无此输入）。
- **普攻 `.atk` 数据驱动（R1-A2）**：TS 剑士普攻 `performNormalAttack` 经 `basicAttackAtkPath`（`character/<class>/attackinfo/attack1..3.atk`，AT 版 `atattackinfo`）读 `catalog.peekPvfAtk`：`damageReaction → reaction`（四值；`damage except human` 走 else 分支 + warnings）、`liftUp`（px/s，与 Go 同单位 `vz0 = liftUp×liftUpVz.scale`）、`damageBonus`（百分比增量，`baseAtk×mult×(1+bonus/100)`，合成式归线 B）、`pushAside`（记入 melee，但 sub_5062F0 初速不消费它，与 Go 一致）。`.atk` 未就绪（`peekPvfAtk` 返回 null）→ 用 profile `lineA.attackFallbacks`（与 core.json swordman.attacks 同值）并 `console.warn` 去重一次；就绪即用 PVF 数据。Go 侧浮空初速仍取 core.json `AttackInfo.LiftUp×scale`（由 PVF 导出）；两内核统一为 `[lift up]` px/s × scale。TS 技能表旧 px/tick `launchVz` 在 `damageSingleMonster` 内统一 `×tickHz×scale`（数据化归线 B/t20）。`melee.liftUpPxPerSec/tickHz` 传入 `damageSingleMonster` 后 = liftUp×scale px/s。
- **两内核 down/受击状态机统一（R1-A3）**：约定 `hit`（浮空/受击，Go StateHit "hit"）/ `down`（倒地，Go StateDown），落地才切 down；击退 `KnockbackAccel` 只在地面受击（hit && grounded）消费，`StateDown` 不消费 accel、仅 `vx *= downFriction`（无 `|vx|<1` 截断）；落地水平反弹 `trunc(vx×bf)`+accel=0；downTicks 用尽 → idle + 起身无敌窗。TS `LiveMonster.state` 改为 `'stay'|'move'|'attack'|'hit'|'down'|'dead'`（渲染时 hit→`.mob` 的 damage 动画）；新增 `hurtTicks/downTicksLeft`。物理由纯函数 `stepMonsterHurtTick(profile, {state,x,z,vx,vz,accel,grounded,hitstunTicks,downTicks})` 逐 tick 镜像 Go `stepGoblin`，`stepMonsters` 的 hit/down 分支直接调用它（不再在前置通用垂直积分里重复积分）。`tests/physics/physics.test.ts` 118→183 帧逐帧对拍 golden 04 的 Go 轨迹（hit→141 落地 down→183 idle）；`tests/physics/wasm-crosscheck.test.ts` 新增「Go wasm step 重放 golden 04 输入 vs TS stepMonsterHurtTick 119..190 帧逐帧一致」。
- **hurtbox 宽度（R1-A4）**：Go `hurtBox` 对非玩家读 `Data.Goblin.Width/Depth`：`halfW = max(profile.mobHurtHalfW, round(width/2))`（width=36→22，width=100→50）；width≤0 回退 profile 并 `World.warnOnce` 告警；Depth 本轮仅校验/告警（深度仍 profile `mobHurtHalfH`；TS 的 `PvfMonsterDef` 无 depth 字段，`.mob depth/floatingHeight` 的深度维度与 `.ani 0x0E` 帧框接入**降级划归 t20**，文档在此明确）。TS `mobHurtBox` 改用同一纯函数 `mobHurtHalfWidth(profile, width)`，width 缺失回退并去重告警。单测 `physics.test.ts`：width=36（半宽 22，攻击框 116..228 vs hurtbox 238..282 未命中）/width=100（半宽 50，hurtbox 210..310 命中）与 Go 同式。
- **profile 字段化（R1-A5）**：`ch12.lineA.json` 新增 `droppedItemGravityPxPerSecSq`（1980）、`projectileGravityPxPerSecSq`（stinger 900/grenade 1512）、`invuln`（onCharacterLive 2000/grab 1500/grabLoop 1300/monsterHit 650）、`fallbacks`（hitRecovery 500/hitstunAfterHit 320）、`attackFallbacks`；TS 全部接入（掉落物/投掷物以 `px/s²×dt/tickHz` 换算回原 px/tick 单位，行为与旧常数等价；`this.invulnMs` 各点与 `320/500` 兜底不再硬编码）；Go `rawLineAJSON` 同步解析（Go 内核暂无掉落物/投掷物实体，字段仅解析）。均标 provisional，见 §9。
- **warnings（R1-A8）**：TS `damageSingleMonster` 读取 `hit.warnings` 并 `warnedKeys` 去重 `console.warn('[line-a] …')`（reaction=3 的 `damage except human` 告警、extreme hitRecovery 等）；Go `applyPlayerHit` 收集 `hit.Warnings` 到 `World.Warnings`（`warnOnce` 去重），wasm 新增 `DnfCore.warnings()` 导出；`main.ts` 启动时一次性 `console.warn` 输出版本 profile 的 warnings（去重）；`wasm-crosscheck.test.ts` 断言 reactionClass=3 的 Go/TS warnings 非空且跨内核一致、其它类为空。

**判定（BOX-01/03/05；t1 §8.2）**

- Go `activeAttackBox`：优先当前 `.ani` 帧 `AttackBoxes[0]`（attack3 帧 2/3 的真实 0x0F 框），attack1/2 帧 2..5 用 profile `playerAttack1/2Fallback`；`hurtBox` 用 profile（player halfW 22/halfH 16/height 92；mob 22/16/76；down 28）；`Rect3D.Overlaps` 3D 严格相交。**0x0E damage_boxes 的逐帧 hurtbox 消费未做**（Go 仍用 profile 尺寸；TS 用 `.mob width` + profile 缺省）；EXE 内 box 激活/去重函数未定位（t1 §8.2，t2 §7#4）——本轮按帧 `delay_ms` 采样 + 每目标单次命中（`AttackHitMask`/`hitMobs`/`attackDidHit`）。
- TS `applyHitboxDamage(minX,maxX,minY,maxY,...)`：旧 `mob.x∈[minX,maxX] && mob.y∈[minY,maxY]` 点入矩形 → 3D AABB（`{x:minX,y:minY,z:zMin,w:maxX-minX,h:maxY-minY,d:playerAttackDepth(92)}` vs `mobHurtBox`，width 来自 `.mob` 数据（最小 44），down 高 28）。
- TS 剑士普攻：`performNormalAttack` 不再当帧一次性矩形；由 `stepMeleeFrameHit` 用 `pctx.selfRig` body 层 `.ani` + `sampleFrameBoxes(ani.frames, pMotionMs)` 按 `.ani` `delay_ms` 取帧框（attack3 帧 2/3 真框；attack1/2 无 0x0F → profile fallback 帧 2..5；`.ani` 尚未缓存时用可配置 fallback 占位），`boxToWorld` → `boxesOverlap` 与 `mobHurtBox`，每目标一次（`melee.hitMobs`）。
- TS 怪物攻击玩家：`distX<=reach && distY<=34 && pz<28` → `boxesOverlap(mobAtkBox{reach×34, Z 0..76}, playerHurtBox())`（reach 仍为旧常数，攻击距离数据化归线 B/怪物 AI）。
- TS `playerHurtBox`：profile `playerHurtHalfW/H=22/16`、`playerHurtHeight=92`（`.chr width` 接入列为后续）。
- 可配置 hitbox 表：`profile.lineA.hitboxes`（`playerAttack1Fallback/2Fallback`、`playerAttackDepth/ ZMin`、mob/player hurtbox 缺省）；`sampleFrameBoxes` 纯函数单测覆盖帧时点（帧 2 = `x-32,y-13,z0,w179,h26,d94`；帧 3 = `x15,y-13,z1,w137,h26,d138`；非循环停末帧）。

#### 5.4 受击-倒地统一约定

两内核（Go `stepGoblin` 与 TS `stepMonsterHurtTick`/`stepMonsters`）共用以下状态机约定（`physicsProfile.ts` 的 `stepMonsterHurtTick` 与 `dungeonEngine.ts` 的 `stepMonsters` 注释均引用本节）：

- **状态名**：浮空/受击期间为 `hit`（Go `StateHit`，动画 `damage1`）；落地（或 `reaction=down` 且无 liftUp）才切 `down`（Go `StateDown`，动画 `down`）。不再在命中瞬间无条件 `down`。
- **浮空初速**：`vz0 = [lift up]（px/s）× liftUpVz.scale`（scale 只乘一次；t41 修正了此前重复乘 scale）；`damageSingleMonster` 的 `launchVz` 入参仍是旧技能表 px/tick（内部 `×tickHz×scale` 换算），普攻经 `.atk` 的路径传入 `liftUpPxPerSec/tickHz` 或用 `launchPxPerSec`（子弹出）。
- **击退**：`vx = 朝向 × speed`（reaction damage=800 px/s、down=400 px/s、none/else 见 §5.1 公式），`accel = 朝向 × trunc(-1000×speed/delay)`；`KnockbackAccel` 只在地面受击（`hit && grounded`）时消费，`down` 状态不消费 accel、仅 `vx *= downFriction`（无 `|vx|<1` 截断）。
- **落地**：`z=0` 且 `vz<=0` → 落地；水平反弹 `vx = trunc(vx × bounceFactor)`（只作用一次，同时 `accel=0`）；Z 轴弹跳默认禁用（`lineA.groundBounce.enabled=false`）。
- **倒地计时**：落地进入 `down` 时 `downTicksLeft = lineA.downTicks(42)`；`down` 状态逐 tick 递减，归零 → `wokeUp`（`state=idle`/`stay`）并开启起身无敌窗 `standUpInvincibleMs.pve=500ms` → `InvulnTicks/mob.invulnMs`；窗内命中一律不生效（Go `Step` 的 `g.InvulnTicks<=0` 守卫、TS `damageSingleMonster` 的 `mob.invulnMs>0` 早退）。
- **受击硬直**：`delay = trunc(hitStopRaw×0.01×333)`（provisional 60 → 199ms/12 tick@60Hz）；`hitstunTicks = ceil(delay/tickMs)`；AI 冷却兜底读 `lineA.fallbacks.hitstunAfterHitMs`（R2-A4，不再写死 320）。

## 6. golden 04 重录（captain 授权；旧值保留）

- 旧 04：`tests/golden/legacy/04_hit_hitstop_juggle.pre-t12.jsonl`（未改）。旧场景输入 `f48/f74/f104` 原地三连。
- 新物理下原因：reaction damage→800 px/s（旧 pushAside×3.6=108），前两击各推约 86.3 px（旧约 23–27 px），`attack3` 帧 2 框（世界 x = px-32..px+147）够不到石像 692.6 → 第三击落空。故重排 04 场景输入：`f5/6` 右、`f7/8` 停、`f9..42` 右（dash → 446.8）、`f43` 停、`f44..72` 右（walk → 515.9）、`f74` attack1（命中 f79 → 石像 520→606.3）、`f92` attack2（cancel window af≥6；命中 f97 → 606.3→692.6）、`f112` attack3（cancel af≥7；命中 f118，[lift up] 300 → 浮空峰值 27.5px；落地水平反弹 vx=+61→-12；倒地 42 tick；起身无敌 30 tick）。仍 300 帧，掩码 `[0,2,32]`。
- 旧→新指标对照（`tests/baseline/golden-fixtures.test.mjs` 已按授权只更新 04）：

| 指标 | 旧值 | 新值 | 依据 |
|---|---|---|---|
| 命中帧 `hpDropFrames` | [53,79,109] | [79,97,118] | 场景重排（见上）；HP 值 1109/989/802 不变（伤害计算未改） |
| `hitstopFrames` | 15 帧 [53..56,79..82,109..115] | `[]` | 独立顿帧未定位，`hitstop.ticks=0`（provisional）；旧 4/4/7 无出处 |
| `maxGoblinHitstun` | 27 tick（437ms = exeHitDelayMs(250,1.0)） | 12 tick（199ms = trunc(0.6×333)） | sub_5062F0 reaction 1/2 |
| `maxGZ`（浮空峰） | 70.95（liftUp×1.58=474 px/s） | 27.5（liftUp×1.0=300 px/s，半隐式） | liftUpVz.scale=1.0 provisional；旧 1.58 无出处 |
| `finalPlayerXf` | 463.332 | 532.441 | 场景重排（走近后出招） |
| `finalGoblinXf` | 597.277 | 762.671 | 击退 800/400 px/s 线性减速 + 场景重排 |
| `goblinStates` | idle/hit/down | idle/hit/down | 仍覆盖 |
| `states`/`anims`/`comboMax`/`inputMasks`/`finalGoblinHp` | 同 | 同 | — |

- golden 01（240 帧）、02（180 帧）、03（180 帧）逐步与旧文件字节一致（**0 diff**）：`command 用本地生成核对（忽略行尾 CR）`——只改了 04。
- 重录命令：`cd web-client/core && go run ./cmd/golden ../tests/core.json <outDir>`（`cmd/golden/main.go` 的 04 场景已按上表重排并注释；01/02/03 场景未动）。重录后 `core/golden.exe` / `core/diff_runner.exe` 重编；`public/wasm/core.wasm` 重编并同步 `dist/wasm`。

## 7. Go 内核改动摘要（`core/sim/sim.go`, `profile.go`, `cmds`）

- `sim.go` 顶部常量 `Gravity`、`ExeWalkSpeed*`、`ExeDashSpeed*`、`ExeAirSpeed*`、`ExeHit*`、`ExeKnockback*`、`ExeStandUpInvulnMsPvE`、`ExeHitstopScaleMs` 全部删除；`TickMs` 改为 `World.TickMs = 1000/TickHz`。
- `World` 新增 `Profile *PhysicsProfile`、`TickHz`、`TickMs`；`NewWorld(data)` 用嵌入 ch12；新增 `NewWorldWithProfile(data, prof)`。
- `stepPlayer`：walk/dash/air/dashJump 走 `ComputeMoveVelocity`（rate0/rate1=1.0，属性倍率 Go golden 固定 1.0；`MoveAttrScale(0)=1.0`）；重力 `prof.Physics.Gravity`；跳跃 `w.jumpVelZ`（`jumpVzFromPvf`→`data.Swordman.Physics.JumpPower`，否则 `lineA.JumpVzFallback`）。
- `applyPlayerHit`：hitstop=`lineA.HitstopTicks`；`ComputeHitReaction`；`g.VX = Facing*speed`、`g.KnockbackAccel = Facing*accel`；浮空 `VZ = LiftUp*liftUpVz.scale`；down 无 lift → 直接倒地 `DownTicks=lineA.DownTicks`。
- `stepGoblin`：线性减速（Grounded）/ `HitGroundFriction`（空中）；重力 `prof.Physics.Gravity`；落地 `BounceHorizontal(VX, bounceFactor)` + `KnockbackAccel=0`；Z 弹跳仅 `lineA.GroundBounceOn`（默认 false）；`DownFriction`；起身 `StandUpInvincibleTicks(prof,"pve")`。
- `activeAttackBox`：`.ani` 帧 `AttackBoxes[0]`；attack1/2 fallback 用 profile `PlayerAttack1/2Box`；`hurtBox` 用 profile。
- `clampGoblinWorld`：X 越界 `BounceHorizontal(vx,bounceFactor)` 且 `KnockbackAccel=-KnockbackAccel`（撞墙反弹）；玩家 `clampWorld` 保持清零。
- `cmd/wasm/main.go`：`init(coreJson, profileJson?, lineAJson?)` 注入 + `physicsProbe` 导出；`warnings` 转成 `[]any`（`js.ValueOf` 不支持 `[]string`，曾导致 Go panic，已修）。
- `cmd/golden/main.go`：04 场景重排（注释保留旧说明与依据）。
- 未改：`data.go`（内容无变化，行尾由 CRLF→LF 是编辑过程，提交时 git 归一化）。

## 8. TS 引擎改动摘要

- `dungeonEngine.ts`：import profile；`private profile: PhysicsProfile`（构造第 8 个可选参数，默认 `DEFAULT_PHYSICS_PROFILE`；`setPhysicsProfile(profile)` 供 t20/t24）。
- 玩家跳跃：`pvz` 改 px/s（起跳 `pctx.selfJumpPower`（PVF 430）或 `jumpVzFallback`；后跳 `backstep.vzPerTick×tickHz`）；`pvz -= gravity*dtSec; pz += pvz*dtSec`；`pDashJump` 标志（起跳时按住 DASH）驱动空中 `dashJump` 模式；着陆清零。
- 玩家移动：profil 表 + 属性缩放（同 §4）；`moveWithinRoom(vx*dtSec, vy*dtSec)`。
- 手炮空中悬停 `this.pvz = max(..., 2.5*tickHz)`（旧 2.5 px/tick → 150 px/s 换算）。
- `applyHitboxDamage` → 3D AABB（见 §5）；`mobHurtBox`/`playerHurtBox`/`stepMeleeFrameHit`/`moveMonsterX` 新增。
- `damageSingleMonster`：invuln 检查；`computeHitReaction`；`mob.vx/knockbackAccel`；`launchVz × tickHz × liftUpVz.scale`；`hitstunMs = hit.delayMs`。
- `stepMonsters`：`m.invulnMs` 递减；重力 px/s²；落地水平反弹；Z 弹跳按 profile；受击线性减速/摩擦；倒地 `downTicks` + 起身无敌；怪物攻击玩家改 3D AABB。
- `LiveMonster` 新增 `vx/knockbackAccel/invulnMs`（onDungeonRoom 初始化 0）。
- `main.ts`：`selfMoveSpeed=0` 初值；`stepTown(snap, dtMs)`；`computeMoveVelocity` + `moveAttrScale` + `getMoveSpeedRate`；`sendTownMove` 上报实际速度；`InputSampler.setKeyConfig(profile.lineA.input)`；`buildDungeonPlayerContext` 加 `selfJumpPower/selfHitRecovery`（来自 `selfStats`）；`setPhysicsProfile`。
- `input.ts`：`InputKeyConfig`、`setKeyConfig`；默认 `DEFAULT_INPUT_KEYS` 与旧行为一致；双击窗口用 `dashTapWindowFrames`（profile 16）。
- `types.ts`：`DnfCoreWasm.init` 可选 `profileJson/lineAJson` + 返回 `mode/profileId/warnings`；`physicsProbe?`。

## 9. 未解决 / 待 t4 校准（provisional 清单）

1. `hitStopRaw`（v2[4]）=60：**工具默认**，非 A12 PVF 实证；`.atk` 全量无 hit stop 标签；t13 `PvfAtkDef.hitStop` 字面解析在 A12 下为 `undefined`。t4 若能采样原版受击硬直，请更新 profile 值并重录 04。
2. `hitstop.ticks=0`（独立顿帧未定位）：若 t4 确认存在独立顿帧，改 profile 后即可启用（Go/TS 两处均已接入 `ticks>0` 判断）。
3. 起跳 vz = `[jump power]` 430：`.tvmp sub_1FB4D77` 未去虚拟化、t4 动态采样受阻（角色未起跳/0 次命中），PVF 430 是否直接等于 vz 未证实。
4. 重力 `-1500` 是静态实证（三处 `setAccel(2,-1500)`）；实时 `sub_1FCE845` 是否恒等于该值待 t4。
5. 积分次序（半隐式 Euler，`vz -= g*dt; z += vz*dt`）与 60Hz 步长待 t4 确认；当前 Go/TS 一致（TS 跳跃峰值 58.083 与 Go golden 02 相同）。
6. `floatRandom`（vz ×0.8~1.2 / 高度 ×0.9~1.1）：区间已入 profile；**Go/TS 运行时未消费**（未对浮空 vz 施加随机，保持 golden 04 可复现；需在定稿/后续把它接进 `applyPlayerHit` 或单列为待办）。
7. 25 槽 `getMoveSpeedRate` 来源未追（t1 §11#5）：默认 rate=1.0；TS/Go 已支持传入 slots（单测 1+Σ=1.25/1.5 不 clamp），正式来源待数据。
8. 水平反弹触发条件（`phys+0xDC==4`、`this+0x22F0` 标记）未完全定位 → 本轮以「落地 / 撞 X 边界」近似（provisional）。
9. `sub_56CE30`（reaction 3 重算）未反编译：缺省不启用并告警，按 else 分支。
10. 0x0E `damage_boxes` 逐帧 hurtbox：Go 仍用 profile 尺寸；TS 用 `.mob width` + profile 缺省（`.ani` damageBoxes 采样函数已提供，但未接入运行时 hurtbox）。EXE 内 box 激活/去重函数未定位。
11. TS 技能表 `launchVz`（旧 px/tick 自造值）与 Go `[lift up]`（PVF 值）来源不同：属技能数据层；物理层统一为 px/s（TS `× tickHz`）；线 B/集成再数据化。**t41 更新**：剑士普攻三段已从 `.atk` 读取 `[lift up]`/`[damage reaction]`/`[damage bonus]`/`[push aside]`（R1-A2，与 Go core.json AttackInfo 同字段 px/s），只有非普攻技能仍走旧技能表 `launchVz`（归线 B/t20，见 §9#14/#19）。
12. 怪物 `reach=72/180`、`attackDelayMs` 等怪物 AI 参数仍为旧硬编码（属线 B B-4）。
13. Go 的 `MoveAttrScale` 在 golden 场景固定为 1.0（core.json 无角色属性）；属性缩放由 TS（运行时）与单测/跨内核 probe 覆盖。
14. **`.ani` 帧 0x0F 只验证了剑士 attack3 的帧 2/3**（PVF 实测）；其余职业/技能的 attackBoxes 数据已有（`pvfFormat.AniFrameDef.attackBoxes`），但 TS 仅剑士普攻接入帧级；其他近战技能仍走 `applyHitboxDamage`（3D AABB + profile hitbox 深度）。

**t41 新增 provisional 登记（R1-A5/A7/A8）**

15. 掉落物重力 `lineA.droppedItemGravityPxPerSecSq=1980`（旧 TS 0.55 px/tick² ×60²）与投掷物重力 `lineA.projectileGravityPxPerSecSq={stinger:900,grenade:1512}`（旧 0.25/0.42 px/tick²）均为旧 TS 常数换算，**无 PC 证据**；投掷物其余水平/垂直单位仍为 px/tick（整条投掷物数据化归 t20）。
16. 玩家无敌值 `lineA.invuln={onCharacterLiveMs:2000,grabMs:1500,grabLoopMs:1300,monsterHitMs:650}`：旧 TS 硬编码外置，**无 PC 证据**。TS 兜底 `lineA.fallbacks={hitRecoveryMs:500,hitstunAfterHitMs:320}`：仅 `.mob hitRecovery` 缺失/硬直缺失时使用（Go 内核用 core.json goblin.hitRecovery=250，无 320 兜底）；两内核的 hitRecovery/hitstun 语义以 `hitStopRaw` 公式为准，兜底值待 t4 校准。**t46/R2-A4 更新**：`hitstunAfterHitMs` 消费点已接入 `dungeonEngine.ts` 受击硬直 AI 冷却兜底（`hit.delayMs > 0 ? hit.delayMs : profile.lineA.fallbacks.hitstunAfterHitMs`，旧硬编码 320 已移除，physics 测试断言源码锚点）；`hitRecoveryMs` 仍仅作 `.mob hitRecovery` 缺省值（`damageSingleMonster` 已引用）。
17. TS 普攻 `.atk` `[damage bonus]` 按百分比乘区 `baseAtk×mult×(1+bonus/100)` 进入（t2 §2.4 百分比语义，确定度中，**不是 A12 实证**）；Go 内核是 `baseDmg + DamageBonus + RNG(0..14)` 的简化加法（baseDmg 95/115/165、无连段倍率）；两内核伤害合成公式统一归线 B/t20。`[push aside]` 记入 melee/子弹 `knockbackX` 但不参与 sub_5062F0 的初速（Go 同）。**t46/R2-A7 更新**：TS 两处（剑士 melee、枪手子弹）统一经纯函数 `composeBasicAttackDamageTs(baseAtk, mult, damageBonus)`；`physics.test.ts` 新增「R2-A7 两内核普攻伤害合成对照」用例（TS attack1 80→85 恒值 vs Go 80..94 区间；连段倍率仅 TS 有；源码锚点防误宣称），并注明 t41 把 TS 改成百分比式属 t41 行为变化、两式差异归 t20 统一。
18. **降级 t20（已列入 t20 验收项，BOX-03 未覆盖）**：`GoblinData.Depth` 仅校验/告警（Go hurtBox 深度仍 profile mobHurtHalfH；TS `PvfMonsterDef` 无 depth）；`.mob floatingHeight`（渲染已用 `m.def.floatingHeight` 作绘制偏移，未参与 hurtbox 高度）与 `.ani 0x0E` 帧框逐帧 hurtbox 接入明确划归 t20；t41 仅保证 width 两端同式（R1-A4，width=36/100 单测）。**t46/R2-A10 补充**：t20 必须新增「golden 浮空怪场景」——`.mob width>44`（半宽 >22，真正走 `round(width/2)` 而非 profile 下限）、`floatingHeight`（浮空怪高度/绘制偏移参与 hurtbox 的验证）、`.ani 0x0E` 帧框 hurtbox（逐帧 damage_boxes 消费）；在当前 width=36 的 goblin golden 上 BOX-03 **不视为已覆盖**；`docs/test/acceptance-matrix.md` 的矩阵登记由 t43/integrator 补（本轮 outOfScope），此处先落 §9 验收清单。
19. TS 普攻 `.atk` 未就绪时回退 `lineA.attackFallbacks`：顶层 attack1..3 为剑士（与 `tests/core.json` swordman.attacks 同值：attack1 damage/-15/30/30、attack2 damage/0/30/0、attack3 down/20/40/300；顺序 reaction/damageBonus/pushAside/liftUp）；**t46/R2-A2 扩展 `gunner` 子表**：gunner.attack1 down/-30/150/100、attack2 down/-20/150/100（A12 PVF `character/gunner/(at)attackinfo/attack1..2.atk` 实测），gunner.attack3 down/200/0/200（PVF 无 `attack3.atk`（实测），取手炮子弹 `passiveobject/character/gunner/attackinfo/jumpbullethandcannon.atk` 实测，provisional：非手炮武器第 3 段也走该回退）。枪手普攻与剑士同一条 `.atk` 读路径（`basicAttackAtkPathFor` + `peekPvfAtk` + `resolveBasicAttackHit` + `composeBasicAttackDamageTs`），旧硬编码 `launchVz 3.8 / reaction down/damage` 已移除；子弹以 `launchPxPerSec = [lift up]（px/s）` 进入 `damageSingleMonster`（其内 ×scale 一次），`knockbackX` 记 `[push aside]`。其它职业/技能仍走各自旧表（数据化归 t20）。

**t46 新增 provisional 登记（R2-A2/A3/A7/A9）**

20. **首击回退窗口（R2-A3）**：`peekPvfAtk` 为同步取缓存，首次进副本 `.atk` 尚未异步加载完成时会走 `attackFallbacks`。本轮在 `main.ts onDungeonRoom` 触发 `dungeon.preloadBasicAttackAtks(pctx)`（与房间加载并行，预载 attack1..3；手炮第 3 段预载 jumpbullethandcannon.atk），关闭「进入副本后首击」窗口；但**若玩家在预载完成前出招**（或 `.atk` 读取失败/不存在如非手炮第 3 段），仍回退并 `console.warn` 去重一次，属可接受回退窗口，不改 `pvfCatalog.peekPvfAtk`（outOfScope）。真实接线测试：`physics.test.ts`「R2-A2/A3 枪手普攻 .atk 数据驱动」用真实 `parseAtkScript`→`toLegacyAtkDef` 解析 `.atk` 文本经 `resolveBasicAttackHit` 得出 reaction/liftUp/damageBonus/pushAside，并对照 fallback 路径；`basicAttackAtkPathFor` 覆盖 job 2/5、atanimation、手炮/非手炮第 3 段路径。
21. **版本识别结构探针（R2-A1/A9）**：`src/data/pvfStructureProbe.ts`（main 线程）在非 exact 时经 HTTP Range 读 Script.pvf 头/目录树/核心 .lst/ruleFile/样本/audio.xml，产出结构观测；复用 data-pvf 的 `evaluatePvfStructure` + `fingerprintFromManifest` + `resolveVersionProfile`（不修改 data-pvf 内部）。drifted 依赖 driftPolicy=accept-if-structure-ok 与软指纹（pvf.size 不单独成立）；compatible（ch5 仅 exe 指纹）依赖结构校验通过 → pvf-only 停遮罩。`manifestVersion` 只作诊断/缓存键与告警。网络/HTTP 获取失败与「未识别版本」分开（`showVersionFetchError` 提示可重试 + 重试按钮，不写死 rejected）。

## 10. 验收命令与结果

```
cd web-client; npx tsc --noEmit                                  → exit 0
cd web-client; npm run build                                     → exit 0（dist 重建：assets hash + wasm）
cd web-client; npm run test:wasm                                 → 5 files / 1140 frames / 0 diff（01/02/03 与旧字节一致；04 重录；05 在 line-a/ 子目录，R2-A8 递归纳入）
cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/physics.test.ts tests/physics/wasm-crosscheck.test.ts
                                                                 → 29 + 4 tests 全部通过（t46 复测 33/33）
cd web-client; node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs
                                                                 → 14/14 通过（04 断言更新为授权范围；05 断言 + wasm-golden 5 files/1140）
```

**t41 复测（2027-01-01）**：`npx tsc --noEmit` exit 0；`npm run build` exit 0；`npm run test:wasm` 4 files/900 frames/0 diff；`tests/physics/physics.test.ts` 26/26 + `wasm-crosscheck.test.ts` 3/3 全过；`tests/baseline/*` 14/14 通过（新增 05 起身无敌断言）；`node scripts/line-a/invuln-probe.mjs` exit 0（verdict=OK）；原生 `diff_runner.exe` 4 files/900 frames/0 diff；`public/wasm/core.wasm` ≡ `dist/wasm/core.wasm`。

**t46 复测（2027-01-01）**：`npx tsc --noEmit` exit 0；`npm run build` exit 0（dist 重建）；`npm run test:wasm` **5 files/1140 frames/0 diff**（`PASS WASM line-a/05_wakeup_invuln.jsonl (240 frames, 0 diff)`）；`tests/physics` **33/33**（physics 29 + wasm-crosscheck 4）；`tests/baseline/*` **14/14**；`node scripts/line-a/invuln-probe.mjs` exit 0（OK）；原生 `diff_runner.exe ../tests/core.json ../tests/golden` 4 files/900 frames/0 diff（顶层 4 文件；05 在 line-a/ 由 wasm runner 覆盖，native runner 不递归）；`public/wasm/core.wasm` ≡ `dist/wasm/core.wasm`（哈希 `59B75E7271E1EF37…`）；phase1 重生成 golden 未改动 01–04（Go 仅 Reset 清 Warnings，不改快照字段）；`core/sim/profiles/*` 与 `src/data/profiles/*` 字节一致（ch12.lineA.json `0E9ACA67F3A135BA…`）。

## 11. 对下游（t14/t16/t20/t24）的接口

- `web-client/src/data/physicsProfile.ts` 导出：
  - `PhysicsProfile`、`LineAExtras`、`DEFAULT_PHYSICS_PROFILE`、`loadPhysicsProfile(versionId): PhysicsProfile | null`、`loadPhysicsProfileDetailed(versionId): { profile, mode: 'exact'|'pvf-only'|'rejected', warnings }`、`parsePhysicsProfile(profileJson, lineAJson?)`。
  - 纯函数（Go `profile.go` 有同名镜像，`physicsProbe` 对拍）：`computeMoveVelocity(profile, {dx,dy,mode}, rate0, rate1, attrScale)`、`getMoveSpeedRate(slotsByAxis|null, axis)`、`moveAttrScale(attr, speedRateScale)`、`computeHitReaction(profile, {reactionClass, hitStopRaw, hitRecovery, mode, forceZeroMove?, explicitDelayMs?, reactionMarker?})`、`bounceHorizontal(vx, factor)`、`integrateKnockbackVx`、`integrateVertical`、`standUpInvincibleTicks(profile, mode)`、`liftUpVz(profile, liftUp)`、`boxesOverlap`、`boxToWorld`、`makeHurtBox`、`sampleFrameBoxes(frames, elapsedMs)`。
  - **t46 新增**：`resolvePhysicsVersion(manifest, {structure?, structureMaterials?, scriptVersion?, pvfExtra?})` → `{profileId, matched, mode, engineConstantsAllowed, warnings, pvfSha256, pvfSize, exeFile, exeSha256, manifestVersion}`；`identifyPhysicsProfileId(manifest, opts?)`（**签名已改**：入参为 `/api/update/manifest` 形状而非旧的 `{manifestVersion, exeFile}`）；`basicAttackAtkPathFor(job, bodyLayerDir, key, weaponKey?)`；`resolveBasicAttackHit({key, isGunner, atkPath, atk, fallbacks})`；`composeBasicAttackDamageTs(baseAtk, mult, damageBonus)`；类型 `AttackFallbackEntry`、`BasicAttackAtkFields`、`BasicAttackHit`、`PhysicsVersionResolution`、`UpdateManifestLike`、`PvfStructureMaterials`。`src/data/pvfStructureProbe.ts`：`probePvfStructureFromManifest(manifest, fetchImpl?)`（main 线程，返回 `{ok, fetchFailed?, error?, materials?}`）。
- `PvfDungeonEngine` 构造第 8 参数 `profile?: PhysicsProfile`；`setPhysicsProfile(profile)`。
- `DnfWebApp.setPhysicsProfile(profile)`（`main.ts`）。
- Go wasm：`DnfCore.init(coreJson, profileJson?, lineAJson?)`；`DnfCore.physicsProbe(argsJson)`（测试专用）；t41 新增 `DnfCore.warnings()`（返回 `World.Warnings` JSON 数组，去重）。
- **t41 起支持注入**：`registerPhysicsProfile(profileId, profileJson, lineAJson?)`（`physicsProfile.ts` 导出）把外置版本档案注册进 `PROFILES`，随后 `loadPhysicsProfileDetailed(profileId)`/`resolvePhysicsVersion(manifest, opts)` 即可识别与解析；未注册的未知版本仍 `rejected`，engine=null 仍 `pvf-only`。t24 ch5：实测后调用 `registerPhysicsProfile('ch5', ch5ProfileJson, ch5LineAJson)` 或经 `setPhysicsProfile` 注入（ch5 示例 `engine=null` 时 `loadPhysicsProfile('ch5') === null`（`pvf-only`），不得沿用 ch12 常量）。
- **t46/R2-A1/A9 版本识别已改为内容指纹**：`main.ts start()` 取 `/api/launcher/config`（仅 `bridgePort`）与 `/api/update/manifest`（`version` + `files[{path,size,sha256,required}]`）→ `resolvePhysicsVersion(manifest)`（内部 `fingerprintFromManifest` 取 `Script.pvf` 的 sha256/size 与 `DNF.exe`（优先）/`DNF_test.exe` 的 sha256，`resolveVersionProfile` 按档案 `detect.pvf.sha256/size` + `detect.exe.sha256` 匹配，候选 = `PROFILES` 全部档案含注册注入）→ exact 直接命中；非 exact 且有任何指纹 → `probePvfStructureFromManifest` 读真实 PVF 结构（头/目录 CRC/核心 .lst/ruleFile/样本/audio.xml）→ `resolvePhysicsVersion(manifest, {structureMaterials})` 按每个候选档案各自的 lists/ruleFiles/formatVersion 期望分别评估 `evaluatePvfStructure`，选 exact > drifted > compatible；`manifestVersion` 只作诊断/缓存键与变化告警，**不参与匹配**；drifted/compatible 告警；`mode=rejected` → `showVersionReject` 遮罩，`mode=pvf-only`（ch5）/engine=null → 同样停遮罩不进入玩法；`/api/update/manifest` 或 PVF 结构读取的网络/HTTP 失败 → `showVersionFetchError`（提示网络错误可重试 + 重试按钮，**不写死 rejected**）。t46 新增导出：`resolvePhysicsVersion`、`identifyPhysicsProfileId(UpdateManifestLike, opts?)`（旧 `{manifestVersion, exeFile}` 签名已废弃）、`basicAttackAtkPathFor`、`resolveBasicAttackHit`、`composeBasicAttackDamageTs`；`PvfDungeonEngine.preloadBasicAttackAtks(pctx)`（`main.ts onDungeonRoom` 已接线，进入副本时预载 attack1..3 的 `.atk`）；`registerPhysicsProfile` 的 profile 需含 `detect.pvf` 或 `detect.exe{file,sha256}` 才能被指纹识别（`fingerprintFromManifest` 只读 Script.pvf/DNF.exe/DNF_test.exe）。
- 行为接线（t46）：`gunner` 普攻（job 2/5）经同一 `.atk` 读路径（attack1/2：`character/gunner/(at)attackinfo/attackN.atk`；attack3 手炮：`passiveobject/character/gunner/attackinfo/jumpbullethandcannon.atk`；非手炮空 → 回退）；子弹 `launchPxPerSec` 进入 `damageSingleMonster`（`×scale` 一次）；`mob.aiCooldownMs` 兜底读 `lineA.fallbacks.hitstunAfterHitMs`；两内核普攻伤害差异见 §9#17（R2-A7，`composeBasicAttackDamageTs`）。Go `World.Reset()` 清空 `Warnings/warnSeen`（R2-A6）；`wasm_diff_runner.mjs` 递归 `tests/golden/**/*.jsonl` 跳过 `legacy/`（R2-A8，5 files/1140）。
- t14/t16 验证要点：`grep` 确认 `dungeonEngine.ts`/`main.ts` 中无 `/85`、无 `0.46`/`0.42`/`0.28`/`1.58`/`3.6`/`520 - recov*0.22` 等旧近似；`speedRateMax` 无 `Math.min(...speedRateMax)`；`hitStopRaw/hitstop/liftUpVz` 的 provisional 标注；golden 01/02/03 字节级 0 diff；04 仅 `tests/golden` 顶层 4 文件；`core/sim/profiles/*` 与 `src/data/profiles/*` 字节一致。

## 12. t41（repair-round-2）修复清单（对应 t16 R1-A1..A10）

| 项 | 状态 | 证据 |
|---|---|---|
| R1-A1 Go 起身无敌不拦截命中 | 已修 | `sim.go` Step `g.InvulnTicks<=0` + applyPlayerHit 早退；`invuln-probe` exit 0 OK；`tests/golden/line-a/05_wakeup_invuln.jsonl` + `golden-fixtures.test.mjs` 断言；wasm 重编同步 public/dist |
| R1-A2 TS 普攻 reaction/launchVz 写死 | 已修 | `performNormalAttack` 读 `peekPvfAtk`（reaction/liftUp/damageBonus/pushAside）+ `attackFallbacks` 回退告警；`basicAttackAtkPath`；`physics.test.ts` 普攻三段与 golden 04 对照（vx 800/400、vz 300） |
| R1-A3 down 分支/浮空状态名双内核分叉 | 已修 | `hit`（浮空）→ 落地 `down`；`stepMonsterHurtTick` 镜像 Go；TS `stepMonsters` 接入；逐帧对拍（physics 118..183、wasm-crosscheck 119..190）；04 down 段滑行（141..183）覆盖 |
| R1-A4 hurtbox 未读 .mob width | 已修（depth/0x0E 降级 t20） | Go/TS 同式 `max(22, round(width/2))`；width=36/100 命中未命中单测；缺省回退+告警；文档 §5/§9#10 说明 depth/floatingHeight/0x0E 归 t20 |
| R1-A5 掉落物/投掷物 vz 重力、invulnMs 硬编码 | 已修 | lineA 新增 droppedItemGravity(1980)/projectileGravity(stinger 900/grenade 1512)/invuln(2000/1500/1300/650)/fallbacks(500/320)；TS 引用；Go 解析；均 provisional 并在 §9 登记 |
| R1-A6 版本切换未接线 / register 未实现 | 已修 | `main.ts` 接线（识别→load→set；rejected/pvf-only 遮罩）；`registerPhysicsProfile` 实现；§11 改为支持注入；单测识别/注册/ch5 不静默用 ch12 |
| R1-A7 floatRandom.source 文案不实 | 已修 | 三份副本（TS JSON/Go 副本/profileData.ts 生成）文案「仅配置记录、运行时未消费」；生成脚本 `tools/gen-profile-data.mjs`；单测断言 |
| R1-A8 HitResult.warnings 丢弃 | 已修 | TS `damageSingleMonster` + Go `applyPlayerHit` 去重收集输出；`main.ts` 启动一次性输出 profile warnings；wasm `warnings()`；reaction=3 跨内核告警断言 |
| R1-A9 出厂 exe 与源码重编差 buildid | 已修 | `golden.exe` 新哈希 `bdf78ede…`、`diff_runner.exe` 新哈希 `82961e6b…`（当前源码 + 05 场景复杂度），`docs/verify/line-a/report.md` §7.3 已记录；原生 4/900/0 |
| R1-A10 注释/文档引用 | 已修（t46/R2-A5 更正为 `profile.go:662-669`） | `profile.go:645-652`→`662-669` 注释；`web-client/tools/gen-profile-data.mjs`；`golden-fixtures.test.mjs` 注释 f113→f112；本文件 §2 文件清单与 §10/§11 同步 |

**未改/降级**：`pvfCatalog.ts`/`pvfFormat.ts`/`pvfWorker.ts`/`pvfPanels.ts`/`pvfTooltip.ts`/`a12Client.ts`/`src/main/java` 均未触碰（t41 outOfScope）；`.mob depth/floatingHeight` 的深度维度与 `.ani 0x0E` 帧框接入、投掷物整条数据化、25 槽来源、hitStopRaw 等仍待 t20/t4（§9）。

## 13. t46（repair-round-3）修复清单（对应 t42 R2-A1..A10）

| 项 | 状态 | 证据 |
|---|---|---|
| R2-A1 版本识别以 manifestVersion 为身份（编辑 PVF/补丁后被 rejected；ch5 资源到位无法识别） | 已修 | `physicsProfile.resolvePhysicsVersion`/`identifyPhysicsProfileId` 改为内容指纹：`fingerprintFromManifest` + `resolveVersionProfile`，按 `detect.pvf.sha256/size` + `detect.exe.sha256` 匹配；`manifestVersion` 仅诊断/缓存键并告警变化；新增 `src/data/pvfStructureProbe.ts`（main 线程真实 PVF 结构观测，按候选档案各自期望 `evaluatePvfStructure`）；`main.ts` 改取 `/api/update/manifest`；单测 ①manifestVersion 变化仍 ch12 exact ②PVF 漂移+结构通过 → drifted+告警 ③ch5 exe → compatible → pvf-only ④未知 → rejected；§11 同步 |
| R2-A2 枪手普攻写死 launchVz 3.8/down、未读 `.atk` | 已修 | `basicAttackAtkPathFor`（job 2/5、atanimation、手炮 attack3 用 `jumpbullethandcannon.atk`、非手炮回退）+ `resolveBasicAttackHit`；`gunner` 普攻读 `peekPvfAtk` 的 damageReaction/liftUp/damageBonus/pushAside；子弹 `launchPxPerSec=[lift up] px/s`（×scale 一次）；`attackFallbacks.gunner.attack1..3` 入权威 JSON 两份并重生成 profileData；旧硬编码移除；§9#19 登记 |
| R2-A3 peekPvfAtk 首击异步回退、无真实接线测试 | 已修 | `dungeonEngine.preloadBasicAttackAtks(pctx)` + `main.ts onDungeonRoom` 触发预载 attack1..3（手炮第 3 段 jumpbullethandcannon.atk）；首击窗口写入 §9#20；`physics.test.ts` 真实 `parseAtkScript`→`toLegacyAtkDef`→`resolveBasicAttackHit` 断言来自 `.atk` 而非 fallback |
| R2-A4 `hitstunAfterHitMs=320` 无消费点、aiCooldownMs 320 硬编码 | 已修 | `dungeonEngine.ts` `hit.delayMs > 0 ? hit.delayMs : this.profile.lineA.fallbacks.hitstunAfterHitMs`；单测源码锚点断言无 320；§9#16 更新 |
| R2-A5 文档引用/计数/日期/§5.4 标题/§9#18 | 已修 | 本文件新增 `#### 5.4 受击-倒地统一约定`；`physicsProfile.ts` 注释改 `profile.go:662-669`；§1/§10 计数改当前 33/33（physics 29 + wasm-crosscheck 4）、baseline 14/14；日期 2027-01-01；§9#18 列 t20 验收 |
| R2-A6 Go Reset 未清 Warnings/warnSeen | 已修 | `core/sim/sim.go Reset()` 清 `Warnings=[]string{}` + `warnSeen=map[string]bool{}`；`wasm-crosscheck.test.ts` 新增「重放后 warnings 非空 → reset() → [] → 再次重放重新告警」；wasm 重编（`59B75E72…`）同步 public/dist，重编 `golden.exe=9044B4B3…`、`diff_runner.exe=F7576C09…`（report §7.3） |
| R2-A7 两内核伤害合成不同且无对照用例 | 已修（provisional，归 t20） | TS 统一经 `composeBasicAttackDamageTs`（百分比乘区，**非 A12 实证**）；`physics.test.ts`「R2-A7 两内核普攻伤害合成对照」列 TS/Go(加法+RNG) 差异与源码锚点；§9#17 记为 t41 行为变化、统一归线 B/t20；未把百分比式当 A12 实证 |
| R2-A8 wasm runner 不递归 → 05 未纳入 | 已修 | `tools/wasm_diff_runner.mjs` 递归 `tests/golden/**/*.jsonl`（跳过 `legacy/` 历史快照）；`tests/baseline/wasm-golden.test.mjs` 期望 5 files/1140 + `line-a/05_wakeup_invuln.jsonl` PASS 行；`npm run test:wasm` 实测通过 |
| R2-A9 `/api/launcher/config` 获取失败并入 rejected 无重试 | 已修 | `main.ts`：`launcher/config` 失败仅 warn 不阻断（bridgePort 默认）；主指纹取 `/api/update/manifest`；manifest 或 PVF 结构读取的网络/HTTP 失败 → `showVersionFetchError`（网络错误可重试 + 重试按钮），与 `showVersionReject`（真正未识别/pvf-only）分离；§9#21/§11 说明决策 |
| R2-A10 golden 浮空怪场景 / BOX-03 未覆盖未登记 | 已修（文档） | §9#18 写明 t20 验收项：golden 浮空怪场景（`.mob width>44`、`floatingHeight`、`.ani 0x0E` 帧框 hurtbox）；当前 width=36 goblin golden **不视为 BOX-03 已覆盖**；`docs/test/acceptance-matrix.md` 由 t43/integrator 补（outOfScope） |

**t46 未改/降级**：`src/data-pvf/**`、`pvfWorker.ts`、`pvfFormat.ts`、`pvfCatalog.ts`、`resourceManager.ts`、`src/main/java`、`docs/test/acceptance-matrix.md` 未触碰（inScope/outOfScope 约束）；结构探针仅在非 exact 时运行（normal A12 exact 零额外请求），`legacy/` golden 仅历史对照；非手炮枪手第 3 段仍走 `gunner.attack3` 回退（provisional，归 t20）；其它职业/技能旧表与投掷物/25 槽等仍待 t20/t4（§9）。
## 14. t49（战斗体验，引擎侧；attempt `5bc401ad…`）修复清单

详见 `docs/impl/battle-feel.md`（新增）；本节只列与线 A 物理/判定的关系与验收锚点。

| 项 | 状态 | 证据 |
|---|---|---|
| 玩家攻速/施放：动作时长改 `.ani` 非哨兵总时长 ÷ scale；`phaseMs`/`pMotionMs`/`chargeMs`/`tickAccumMs` 按攻速/施放缩放累加；`.skl [casting time]` 读条接入 | 已修（provisional） | `src/data/battleTiming.ts`（`resolvePlayerSpeedScale/scaledStepMs/resolveBasicAttackTiming/resolveSkillActionTiming/skillCastingBaseMs`）；`dungeonEngine.ts` `performNormalAttack` 写 `maxHoldMs=baseMs`/`actionScale`；`stepActiveSkillAction` 首 tick 懒初始化 + `castRemainMs` 读条冻结；`main.ts` `selfAttackSpeed/selfCastSpeed`；`tests/battle` T49-SPEED/TIMING/CLOCK/SKILL/SRC-MAIN；口径与 provisional 登记见 battle-feel §2/§3/§9 |
| 判定帧：普攻（剑士 attack3 帧 2/3、枪手子弹）、冲刺（剑士 7 框/枪手 8 框）、跳跃（剑士帧 2 框）走 `.ani 0x0F` + `sampleFrameBoxes`；attack1/2 无 0x0F 保留 `playerAttack1/2Fallback`（帧 2..5，provisional） | 已修（帧级路径） | `stepMeleeFrameHitFor(melee, stem, animClock, pctx)`（`stepMeleeFrameHit(` 保留为 activeAction 包装）；`motionAttackAtkPath/motionAttackHit` 读 dashattack/jumpattack `.atk`；`preloadBasicAttackAtks` 预载；`resolveMotionAttackHit`+`MOTION_ATTACK_FALLBACKS`；T49-ANI-FRAMES/MOTION-HIT/SRC-ENGINE；`sampleFrameBoxes(` 锚点保留 |
| 怪物攻击：`decideMonsterAction` 传 `reach:{isRanged, aniAttackReachPx, atkHitInfoValues}`；`mobAtkBox` 改单侧朝向（`mobAttackBoxAt`）；Y/Z 用 t48 hurtbox 维度；windup/total/hitPoint 消费 t48 缩放后值 | 已修 | `monsterReachInput(m)`（`.mob anis.attack` → `aniAttackReachPx`；`[attack info]` 相对 `.mob` 解析 → `loadPvfAtk` 预载 → `hitInfo.values`）；`mobAttackBoxAt({... halfDepth: mobDims.halfH, height: mobDims.height})`；旧 `x: m.x - reach, w: reach*2` 已移除；T49-MOB-ATTACK-BOX/SRC-ENGINE；`boxesOverlap(mobAtkBox, this.playerHurtBox())` 锚点保留 |
| 命中后玩家受击反馈：硬直计时 + 击退（怪物→玩家）+ `pMotion='damage1'` + 沿用 `invulnMs=650` | 已修（provisional） | `resolvePlayerHurtFeedback`（`hitstunMs`/`knockbackMs`/`knockbackAccel`）；`dungeonEngine` `pHitstunMs/pHurtVx/pHurtAccel/pHurtFeedback`；`stepDungeon` 硬直分支（跳过输入/技能，仍走垂直物理 + `integrateKnockbackVx` + `moveWithinRoom` + `stepMonsters`）；T49-HURT-FEEDBACK/SRC-ENGINE；battle-feel §8/§9 |
| 出生点用 `.map` 原坐标（仅越界告警，不 clamp）；`spawnIndex` 按 `.map` 行号匹配（旧桩/缺字段数据按数组下标兼容）；`LiveMonster.fixed`（provisional：原地不追击、仍面向/攻击） | 已修 | `onDungeonRoom` `x: mx, y: my`、`t49mobout:` 告警；`spawnOf(p, idx)` 按 `spawnIndex` find（`sample/mapsample.map` 覆盖）；`fixed: spotDef?.isFixed …` + `if (m.fixed)` 丢弃 chase dx/dy；tests-integration ROOM-02 11/11 通过；T49-SRC-ENGINE |
| hurtbox：`mobHurtBox/playerHurtBox` 调 t48 `resolveMobHurtDims/resolvePlayerHurtDims + hurtBoxAt`（`.mob/.chr width/depth`、`.ani 0x0E`、down 28、回退告警） | 已修（provisional） | goblin 22/5/76、botticelli 回退 22/16/76（带 0x0E → 35/10/73）、枪手 20/5/92；`pChrDims` 由 `catalog.jobs.get(pctx.selfJob)` 每 tick 刷新；T49-HURT-DIMS |
| 回归锚点 | 保持 | `composeBasicAttackDamageTs(baseAtk, mult, hit.damageBonus)`、`hit.delayMs > 0 ? hit.delayMs : this.profile.lineA.fallbacks.hitstunAfterHitMs`、`boxesOverlap(mobAtkBox, this.playerHurtBox())`、`bounceHorizontal(`、`standUpInvincibleMs`、`boxToWorld`、`mobHurtBox(`、`playerHurtBox(`、`stepMeleeFrameHit(`、`sampleFrameBoxes(`、`computeMoveVelocity(`；wiring-audit 全部通过（legacy cleared 无重现） |

**t49 未改/降级**：未改 Go/wasm（`npm run test:wasm` 5 files/1140 frames 0 diff）；未改 `src/data-pvf/**`、`pvfCatalog.ts`、`pvfFormat.ts`、`a12Client.ts`、`input.ts`、`tests/acceptance/**`、`scripts/acceptance/**`、`tests/physics/**`、`docs/test/acceptance-matrix.md`；技能动作 `.ani` 总时长未逐个接入（仅普攻/冲刺/跳跃 + `.skl castingTimeMs` 读条）、技能命中仍为矩形（provisional）、枪手 jumpattack 子弹参数未数据化、玩家受击动作固定 `damage1`、`.map` 其它标记未消费。
## 15. t52（t51 审查 BF-R1-01..08 修复 + t50 X 普攻未命中排查；attempt `d8ebd46b…`）

详见 `docs/impl/battle-feel.md` §12 与 `docs/verify/line-a/t52-battle-feel-fix.md`。要点：

| 项 | 修复 | 证据 |
|---|---|---|
| BF-R1-01（high）怪物发起容差 vs 命中盒 Y 失配 | `monsterAttackBoxHalfDepth({mobHalfH, playerHalfH, verticalTolerancePx})`（容差来自 `PROVISIONAL_FALLBACKS['ext:monster.attack.verticalTolerancePx']`=28，与 t48 `decide` 的 `need()` 同源）→ `halfDepth = max(mobHalfH, 容差+2-玩家halfH)`；goblin 5/5 → 25，`|dy| ≤ 28` 必相交；旧 10–28 死区消除。单侧朝向/ reach 链不变 | `T52-MOB-TOLERANCE`（交叉断言）/`T52-MOB-HIT`（引擎实际命中） |
| BF-R1-02（medium）jumpAttack.remainMs 墙钟 | 改为 `scaledStepMs(dtMs, actionScale)` 递减（与 `pMotionMs` 同缩放时钟） | `T52-JUMP-TIMING`（850→≈353ms，1700→≈176ms） |
| BF-R1-03（medium）comboResetMs 固定 700ms | `resolveComboWindowMs(comboTiming.durationMs)` = 缩放后动作墙钟 + 250ms 容差 | `T52-COMBO-WINDOW`（850：attack1 706ms 后按 X → attack2 → attack3） |
| BF-R1-04（low）读条首击 2 tick 超时 | 等待提升到 60 tick（≈1s，冻结动作时钟、主动触发 load、超时告警）；`preloadBasicAttackAtks` 预载 quickSkills/allSkillSlots 的 `.skl` | `T52-CAST-FIRST` |
| BF-R1-05（low）readAnis 无 catch | `monsterReachInput` 改 `.then(...).catch(()=>{})` | `T52-READ-ANIS-REJECT` |
| BF-R1-06（low）有效攻速无规则告警 | `resolvePlayerSpeedScale` 对有效 attr 也输出 1 条 provisional 规则告警（引擎 warnOnce 每方向一次） | `T49-SPEED`/`T49-SKILL` 更新断言 |
| BF-R1-07（low）文档 goblin 运行时 hurtbox | 改为带 0x0E 时 **42/5/66**（无 0x0E 22/5/76、倒地 28）；新增 0x0E 分支测试 | `T52-HURT-0x0E` |
| BF-R1-08（low）缺行为级测试 | 新增 `web-client/tests/battle/battle-behavior.test.ts`（引擎最小桩跑真实 `stepDungeon` 循环 8 项 + 纯函数交叉） | 8/8 pass |
| t50 X 普攻未命中（核查） | 根因：t49 的 `.mob depth→halfH=5` + 近战帧框 Y 半深 13–16 → 有效 `|dy|` 仅 18–21（旧版 py±42），2.5D 站位错位 22–42px 必空；叠加 BF-R1-03 连段回退。命中链路本身正常（对齐时 attack1 帧 2..5 命中并触发 1:42）。修复：`meleeAttackYHalfDepth`（`PLAYER_MELEE_VERTICAL_TOLERANCE_PX=42`）在 Y 方向扩展攻击盒（X/Z、单侧朝向、`boxToWorld` 不变），`|dy| ≤ 42` 必中（含 round 余量 ≤43） | `T52-X-HIT`（完整链路+1:42 语义）/`T52-X-YTOL`（dy 扫描 0..43 命中、44+ 落空） |

**t52 未改**：`src/data-pvf/**`（含 monsterAi.ts 的 verticalTolerancePx 回退 28 未动——测试/文档核对 28）、`pvfCatalog.ts`、`pvfFormat.ts`、`a12Client.ts`、`input.ts`、`tests/acceptance/**`、`scripts/acceptance/**`、`tests/physics/**`、Go/wasm。`T49` 原有锚点（`boxesOverlap(mobAtkBox, this.playerHurtBox())`、`stepMeleeFrameHit(`、`sampleFrameBoxes(`、`mobHurtBox(`、`playerHurtBox(`、`bounceHorizontal(`、`standUpInvincibleMs`、`boxToWorld` 等）保留；`tests/battle` 21/21（13+8）。
## 16. t55（用户实机「怪物不会动、攻击和技能不对」；attempt `2fdbba5f…`）

详见 `docs/impl/battle-feel.md` §13 与 `docs/verify/line-a/t55-monster-movement.md`。要点：

| 项 | 修复 | 证据 |
|---|---|---|
| A（P0）撤销 `[fixed]`→不追击 | `dungeonEngine` stay/move 分支不再有 `if (m.fixed)` 丢弃 chase；所有怪（含 fixed）按意图/`decision` 移动；`LiveMonster.fixed` 仅诊断；告警 `t55:fixed-not-immobile:<monsterId>`（说明性，fixed 怪移动时一次）；docs §1/§5/§9/§11 已纠正 | `T55-FIXED-MOVES`（带 `[fixed]` goblin 玩家 380px 外 → x 320→520 接近）、`T55-MOVE-SPEED`（12 tick 60px = 300px/s） |
| C 怪物攻击时序数据化 | `monsterAi.ts`（只增）：`DecideMonsterActionInput.attackAni`、`attack.timingSource`、`attackVerticalTolerancePx`；`baseWindupMs=hitFrameStartMs`（缺省 total/2）、`baseTotalMs=totalDurationMs`，÷attackSpeedScale；无 attackAni 保持 220/520 回退（t48 不变）。引擎 `monsterAttackAniInput`（仅 `.mob` 有 `[attack motion]` 时）传 `attackAni`；`attackYTol = decision.attackVerticalTolerancePx ?? 28`（O3 同源，不再自读回退表） | `T55-ATTACK-ANI`（goblin .ani total 520/帧3 起点 240 → 600/1300；回退 550/1300；无框 total/2；容差 28）、`T55-ATTACK-ANI-ENGINE`（命中 600ms 非 550）、`tests/data-pvf/t55AttackAni.test.ts` 5 |
| B thinkTerm / destinationChangeTerm 节拍 | `battleTiming`：`advanceMonsterIntentTimers`、`monsterChaseStep`；`LiveMonster` 增 `aiThinkMs/aiDestMs/aiChasing/aiDestX/aiDestY`；think 到期重评意图（追/停）、destination 到期重选目的地（玩家位置快照），周期内保持；移动 `decision.action==='move' || aiChasing`（attack 优先），walkRect clamp；告警 `t55:think-intent` | `T55-THINK-DEST`（200/300 周期节拍、目的地保持/重选、chase step 阈值/yscale） |
| D 技能帧级判定/时长 | 枪手 #4/#7/#3（fastknee 565ms/帧 1 起 0x0F 框、windmillroll 400ms/4 框）：`maxHoldMs=basicAttackTiming.baseMs`、帧级 `melee`（`stepMeleeFrameHitFor` + `statusKind` 透传 stun）；无框保留矩形（`t55:skill-rect-fallback`）。通用职业技能 `maxHoldMs` ← `aniActionDurationMs(attack2)`（未就绪 360ms 回退告警 `t55:skill-duration-fallback`）。枪手 jumpattack 子弹参数 ← `.atk`（`motionAttackHit`：down/0/10/100），告警 `t55:jump:gunner-bullet` | `T55-SKILL-FRAME`（cast 当 tick 不命中 → `pMotionMs∈[125,205]` 帧 1 框窗命中；动作墙钟 ≈595ms @950）；`T49`/`T52` 既有 21 项保持通过 |
| D 未完成（如实） | 仍 ~14 处 `applyHitboxDamage` 矩形（投射物/爆炸/无 0x0F 技能）；枪手技能蓄力/连射 maxHoldMs 常量（520/2400/1350/560…）未替换；玩家受击动作固定 damage1；普攻 attack1/2 无 0x0F 仍 profile fallback；`.ai`/CNRDAIThink 全量状态机、`.ai DestinationSelect/Action/MoveMethod`、keep distance、intelligence、sight/warlike、cooltime 分段未接（移动仍直线追） | docs §13.4 / §13.3 |

**t55 未改**：`pvfCatalog.ts`、`pvfFormat.ts`、`pvfWorker.ts`、`a12Client.ts`、`input.ts`、`protocol*/`、`tests/acceptance/**`、`scripts/acceptance/**`、`docs/test/acceptance-matrix.md`、`src/main/java`、`game-files/ch12`；`src/data-pvf/**` 仅 `monsterAi.ts`（captain 批准，新增可选字段、不传行为不变）。
## 17. t62（t57 审计 P0 引擎侧：A-01 Boss/HP 同源、B-06 消耗品 ack 时序、E-13 PVF 消耗品数值；attempt `86edae2c…`）

详见 `docs/impl/battle-feel.md` §14 与 `docs/verify/line-a/t62-p0-fixes.md`。要点：

| 项 | 修复 | 证据 |
|---|---|---|
| A-01 Boss 判定与 HP 同源 | `isBoss` 只取协议 `sp.role===3`（删除「Boss 房最后一只怪 = Boss」自造兜底）；`computeMonsterMaxHp(..., isBoss ? 3 : sp.role, ...)` 与 `live.role = isBoss ? 4 : sp.role` 同一判定 → 显示/目标/评分/血条/HP 自洽 | `T62-A01-BOSS-ROOM-LAST-NORMAL`（Boss 房最后一只 role 0/1/2 → role 保持原值、HP 无 bossMul）、`T62-A01-ROLE3-BOSS`（role 3 → live.role=4、HP 含 bossMul 且 > 普通怪）、`T62-A01-SOURCE` |
| B-06 消耗品 ack 时序 | 引擎 Digit1..6 只发送 1:47（不再本地预加 35% HP/MP、不预飘字、不回调 onModifyHpMp）；`main.ts onStackableUsed` 失败只 toast（不预加/无需回滚）；成功才 `resolveStackableAck` 恢复并扣 1 个；新增 `pushHealFloatText` 仅 ack 成功后由 main 调用 | `T62-B06-NO-PREHEAL`（stepDungeon 真实按键：发送 1 次、HP/MP 不变、hpEvents=0）、`T62-B06-ACK-FAIL`、`T62-B06-ACK-SUCCESS-PVF`、`T62-B06-E13-SOURCE` |
| E-13 PVF stackable 数值 | `src/data/consumableEffect.ts`：`consumableValuesFromPvf`（`+` 固定值含负值 / `%` 百分比→千分比）、`resolveConsumableRecover`（PVF 数值或 null→35% 显式回退+告警）、`resolveStackableAck`（ok/count 状态转移）、`describeStackableGates`（cd/限制字段诊断消费、不拦截）；`main.ts resolveConsumableValues` ← `catalog.peekStackable`（t61）；发送点预热 `loadStackable` | `T62-B06-ACK-FALLBACK`（null/undefined → 35% + 告警）、`T62-E13-PVF-VALUES`（`+`=300/50；`%` 30/25 → 1500/500；`{}`→0 恢复不回退；负值 clamp）、`T62-E13-GATES`（诊断含 coolTimeMs/minimumLevel/usableJobs、不拦截、无地图限制字段说明） |

**t62 未完成（如实）**：tracked `dist/` 未重建（按约定临时 outDir 验证，`tests/baseline/dist-consistency` 暂 13/14，待 captain 统一重建）；冷却/限制仅诊断不拦截（语义未实证，服务端权威）；t61 接口若变更需同步映射函数。

## 18. t65 P1 语义批（物理/时序数据层：B-02/B-03/B-09/B-10/A-12；另 A-05/A-06 见 `line-b-data-ai.md` §14）—— 2027-01-01

写入范围：`web-client/src/data/physicsProfile.ts`、`src/data/battleTiming.ts`、`src/data-pvf/**`、`tests/physics/t65P1PhysicsSemantics.test.ts`（新增 10 项）、`tests/data-pvf/t65P1DataSemantics.test.ts`（15 项）、`tests/battle/t65P1DataSemantics.test.ts`（5 项）。**未改** `dungeonEngine.ts`/`main.ts`/`core/**`/`pvfFormat`/`schema`/内置 JSON/`tests/acceptance`/`scripts/acceptance`/tracked `dist`。数值/语义不变，只做显式 provisional 标定 + 逐项可见告警 + 回退登记。

### 18.1 B-02 / B-03：lineA provisional/uncertain 逐项可见清单（不变量值）

- `physicsProfile.ts` 新导出：
  - `interface LineAProvisionalItem { key; name; value; uncertain; provisional; source; warning }`；
  - `collectLineAProvisionalItems(profile): LineAProvisionalItem[]` —— 逐项扫描 ch12.lineA：`hitStopRaw`(60, **uncertain**) / `hitstop.ticks`(0, uncertain) / `liftUpVz.scale`(1) / `downTicks`(42) / `fallbacks.hitRecoveryMs`(500) / `fallbacks.hitstunAfterHitMs`(320) / `invuln`(2000/1500/1300/650) / `droppedItemGravityPxPerSecSq`(1980) / `projectileGravityPxPerSecSq`(900/1512) / `backstep`(4.4/4.2) / `jumpVzFallbackPxPerSec`(430) / `decaySwitch`(true；来源「字段语义未确认」) / `downFriction`(0.82) / `hitGroundedFriction`(0.92) / `actionWalkSpeedFactor`(0.78) / `horizontalBounce` / `groundBounce`(默认禁用) / `specialReaction3`(默认禁用) / 以及 B-10 的 `hitboxes.playerAttack1/2Fallback` 与 `hitboxes.playerAttackFrameWindow`；warning 文案格式 `[lineA:<name>] 当前值 <v>（provisional[/uncertain]；t65/B-02-B-03 登记 <key>；来源：<source>）`，每个 key 对应 `PROVISIONAL_FALLBACKS` 的 `ext:physics.lineA.*`/`ext:lineA.playerAttack*` 登记。
  - `collectLineAProvisionalWarnings(profile): string[]`（纯文案便捷版）。
  - `PhysicsProfile.lineAProvisional?: LineAProvisionalItem[]`（parse 时填充）；`parsePhysicsProfile` 把清单去重并入 `warnings`（`profile.warnings` 同一数组）。
  - 规则：`provisional===false` 的项视为已校准不进清单；`hitStopRaw/hitstop` 用 `uncertain` 标志（缺省 true）。
- **未改** `computeHitReaction()` 的返回数值/`warnings`（wasm 跨内核 `warnings` 对比 `tests/physics/wasm-crosscheck.test.ts` 要求 TS 与 Go 一致；本次只在数据层清单输出）。t66 引擎可在运行时 `for (const it of profile.lineAProvisional) warnOnce('lineA:'+it.key+':'+it.name, it.warning)` 逐项去重输出（当前引擎尚未消费该字段；parse warnings 经 main `loadRes.warnings` 已有通道）。
- 测试（`t65P1PhysicsSemantics.test.ts`）：逐项清单含 17+ 点名项与 uncertain 标记/登记键；`hitStopRaw` 60→100 → `computeHitReaction` reactionClass 1 delay 199→333、accel 变化 + 清单/warnings 显示 100（uncertain 仍 true）；`downTicks` 42→5 → `stepMonsterHurtTick` 醒来 42→5 tick；`liftUpVz.scale` 1→1.5 → `liftUpVz(prof,300)` 300→450；`invuln`/`droppedItemGravity`/`projectileGravity`/`backstep`/`jumpVzFallback`/`downFriction`/`hitGroundedFriction`/`decaySwitch` 变值 → profile 字段与清单值同步更新；decaySwitch=false → speed/accel 0（既有行为）。

### 18.2 B-09：近战 Y 容差 42 移入回退表 + profile 可覆盖 + warnings（接口给 t66）

- `battleTiming.ts` 新导出：
  - `PLAYER_MELEE_VERTICAL_TOLERANCE_PX = 42`（保留兼容常量）；
  - `resolveMeleeYTolerance({ tolerance?, profile?, warnings?, fallbackUsed? }) → { tolerancePx, source: 'explicit'|'profile-verified'|'profile-provisional'|'fallback', warnings, fallbackUsed }`：显式 `tolerance>0` 优先（不告警）→ `profile.combat.meleeAttack.verticalTolerancePx`（resolveCoef：verified 不告警/不登记；provisional 告警采用并登记）→ 缺省回退 `ext:player.melee.verticalTolerancePx = 42`（resolveCoef 告警 + 登记）；
  - `meleeAttackYHalfDepth(input: { boxHalfH; targetHalfH; tolerance? }, opts?: MeleeYToleranceInput): number`——**仍返回 number、向后兼容**；opts 支持 `profile`/`warnings`/`fallbackUsed`；不传 warnings 时告警只进内部临时数组（外部不可见）——t66 消费点应传 `{ profile, warnings }` 并 warnOnce，或先 `resolveMeleeYTolerance` 再传 `tolerance`。
  - `types.ts` 新增可选 `CombatSection.meleeAttack?: { verticalTolerancePx?: ProfileCoef | null } | null`（不改 schema/内置 ch12 JSON；`versionProfile.test.ts` 内置 profile 与 examples 逐字段一致不受影响）。
- 语义不变：`halfDepth = max(boxHalfH, T+2-targetHalfH, 1)`；T=42 → goblin(targetHalfH=5) 39；|dy|≤42 必中；+2 取整余量使 43 仍可命中、44 起不中（t52 既有说明）。
- t66 现状（只读）：`dungeonEngine.ts` L4426 `meleeAttackYHalfDepth({ boxHalfH, targetHalfH: mobDim.halfH })` 尚未传 profile/warnings——请 t66 接入并输出告警（或改用 resolveMeleeYTolerance）；完成前默认仍 42 且不改变行为。

### 18.3 B-10：玩家普攻 fallback 框与帧窗 2..5 provisional 标注/告警

- `LineAExtras.hitboxes.playerAttackFrameWindow?: [number, number]`（parse 缺省 `[2,5]`，可由 lineA JSON 覆盖）；`parsePhysicsProfile` 保留 `playerAttack1Fallback`/`playerAttack2Fallback` 值 `{x:16,y:-16,z:0,w:112,h:32,d:92}`（旧 Go sim.go:327-330；t2 §4 未定位）。
- 逐项告警（`collectLineAProvisionalItems`）：`hitboxes.playerAttack1Fallback`（`ext:lineA.playerAttack1Fallback`）、`hitboxes.playerAttack2Fallback`（`ext:lineA.playerAttack2Fallback`）、`hitboxes.playerAttackFrameWindow`（`ext:lineA.playerAttackFallbackFrameWindow`，值 `[2..5]`）；登记键加入 `PROVISIONAL_FALLBACKS`。
- 新纯函数：`isPlayerAttackFallbackFrame(frameIdx, window = [2,5])`（闭区间、floor、NaN false）供 t66 读取 `profile.lineA.hitboxes.playerAttackFrameWindow` 判定（替代硬编码 2..5）。测试：帧窗 1/2/5/6 边界、2.9→true、自定义窗口 [1,3]/[0,1]；框值；告警。

### 18.4 A-12（数据层）：`resolvePlayerHurtFeedback` 明确输出 hitStopRaw provisional/uncertain

- `battleTiming.ts` `PlayerHurtFeedbackInput` 新增可选 `hitStopRaw?: number`、`hitStopRawUncertain?: boolean`（缺省 true）；`warnings` 追加 `[t65/A-12] 玩家受击硬直来源 hitStopRaw=…（uncertain：provisional 工具默认/待 t4 校准）→ delay=…ms、accel=…（trunc(decel×speed/delay)，provisional 公式；登记 ext:physics.playerHurtFeedback）`；未传写「未提供」；uncertain=false 写「已校准」。`provisional: true` 与总 warning 保持。t66 已传 `hitStopRaw/hitStopRawUncertain`（L4818/4819）并 `warnOnce('t49:'+w)` 输出（L4824）。
- 测试：hitStopRaw=60 → hitstunMs 199 / accel 2010 + warning 含 `hitStopRaw=60`、`uncertain`；hitStopRaw=100（computeHitReaction 给出 delay 333）→ accel 1201；未提供 → 「未提供」；uncertain=false → 「已校准」。

### 18.5 t65 验证（物理层）

- `npx tsc --noEmit` exit 0；`tests/physics` 43/43（原 33 + 新增 10）；`tests/data-pvf` 122/122；`tests/battle/t65P1DataSemantics.test.ts` 5/5；`npm run test:wasm` 5 files/1140 frames/0 diff；临时 outDir build exit 0；t15 verify 39/39（未登记回退键=[]）；`run-acceptance` 14/15 suites（唯一失败 `tests/baseline` 13/14 = dist-consistency：tracked dist 仍是 t61/t62 产物、当前源码构建 hash 不同，按约定由 captain 统一重建；运行期间被改写的 `scripts/acceptance/artifacts/*` 已还原）。门禁 before 15 / after 25 warnings（详见 `line-b-data-ai.md` §14.10）：增量来自 t69 扩充证据表对既有文件的扫描，非本任务改动引入；本任务新增文件无 warning；新回退键全部登记。
- 详细证据：`docs/verify/line-b/t65-p1-data-semantics.md` 与 `docs/verify/line-b/t65-*.json`。
- 门禁脚本并行状态（如实）：完成时 `scripts/audit/scan-unverified-semantics.mjs`（t67 16:55:07 中间态）在 `scanProvisionalFallbacks` L335 崩溃（`stripSource` 返回对象被当数组用），非 t65 原因、未改 `scripts/audit`；最后有效快照 16:54:18（before 15 → after 25 warnings、blockers 0），待 t67 修复后复跑。
## 19. t66（P1 语义批·引擎层；attempt `ce5b80af-0ef4-4475-ba83-3606fdd0afdc`）

详见 `docs/impl/battle-feel.md` §15 与 `docs/verify/line-a/t66-p1-engine.md`。要点：

| 项 | 修复 | 证据 |
|---|---|---|
| A-14 think/dest 占位节拍撤销 | 引擎不再调用 `advanceMonsterIntentTimers`/`monsterChaseStep`；每 tick 按 `decision.action` 行动（`decision.dx/dy`）；`aiChasing/aiDestX/aiDestY/aiThinkMs/aiDestMs` 仅诊断快照并每 tick 同步；`t55:think-intent` 保留改说明 | `T66-A14`、`T55-THINK-DEST`（改写：think 500 vs 3000 行为一致、不追旧目的地） |
| B-01 三键直读移除 | 意图块不再直读 `PROVISIONAL_FALLBACKS`（yScale/moveStopDx/moveStopDy）；移动用 decide 同源 `decision.dx/dy`（t65 以 resolveCoef 产出 + profile 覆盖 + warnings）；`attackYTol` 缺失回退 28 + warnOnce `t66:b01-attack-y-tol-fallback` | `T66-B01`；门禁 R4 3 条消失（15→13） |
| A-11 受击动作映射 | `resolvePlayerHurtMotion(reaction)`：down→`down`、damage/缺失→`damage1`、damage2 未实证不采用；`profile.lineA.hurtMotionByReaction` 可覆盖；受击块读怪 `.atk [damage reaction]`；硬直结束 `down` 也回 stay | `T66-A11`、`T52-MOB-HIT` 仍过 |
| A-12 受击反馈 warnings | 引擎传 `hitStopRaw`/`hitStopRawUncertain`（t65 新字段）；`phitwarn:`/`t49:` warnOnce 去重保留；t65 逐项 warnings 含原值/uncertain/已校准 | `T66-A12` |
| B-04 自造下限 / else 告警 | `rawAtk`/`baseAtk` 去 `65+22Lv`/`45+18Lv` 下限（`max(physAtk,magAtk)`）+ 告警；else 分支走 `resolveSkillMultiplierFromLevelInfo(null,…)`（回退 1/0）+ 告警 | `T66-B04`（Lv1 physAtk=10 → baseDamage 10 非 63） |
| B-05 状态/维持数值外置 | `T66_STATUS_FALLBACKS` 7 键 + `resolveT66StatusEffects`（`profile.statusEffects` 可覆盖）；electro/freeze/stun/buffMul/miracleVision 逐项告警；不再直写 8000/3500/2400/1.26/35000 | `T66-B05` |
| B-07/B-08/B-10 逐处登记 | 15 处 `applyHitboxDamage` → `t66:skill-rect:*`；15 处 `maxHoldMs` 字面量 → `t66:skill-hold:*`；fallback 帧窗 2..5 / fallbackBox 局部框 → `t66:b10-fallback:${stem}:{localbox,profile,frame2to5}`；**数值均未改、未接 `.ani`**（如实） | `T66-B07` / `T66-B08` / `T66-B10` |

**t66 未完成（如实）**：B-11/B-12/B-13 未数据化（留 P1 数据化批）；E-06/B-21 留数据化批；P2 项未动；B-07 仍 15 处矩形、B-08 仍 15 处字面量（仅登记+告警）；B-05 仍 provisional（未接 `.atk [active status]`/`.skl`，回退表在引擎内未迁 combat.ts）；tracked dist 未重建（按约定）。

## 19. t73（用户实机反馈「怪物移动速度/行为异常」）：移动速度回退旧 Web 显式包络 + 步进限幅 + 出生越界防瞬移 —— 2027-01-01

背景与根因：①`monsterAi.ts resolveMonsterProgression` 自 t48 起把 `.mob [move speed]` 未实证地按 px/s 直消费（profile `monster.moveSpeed.toPxPerSec` A12 unverified/null → 回退 1.0；t3 §5.2/U4 EXE 是否缩放未定位；t56 `mob.move_speed`=unverified）→ goblin 300 px/s（旧 Web 包络≈69.23 的 4.3 倍）、foreman 800、最高 2000，t71 进房 <0.34s 贴身；②move 分支 `dx=sign×stepPx`/`dy=sign×stepPx×yScale` 未按剩余距离截断 → 跳过停步阈值、越过玩家到另一侧、facing 每 tick 翻转抖动；③t66/A-14 每 tick 按 decision（已复审，**未回退**）；④`dungeonEngine.ts` 移动分支无条件 `clamp` 到 `walkRects[0]`（x±18/y±8），出生点（`.map` 原坐标不 clamp，t49 C-03）在 walkRect 外 → 第一步被拉回边界 → 瞬移感。

- **数据层（`src/data-pvf/monsterAi.ts`、`combat.ts`）**：`resolveMonsterProgression` 默认回退 `perTickPx=clamp(moveSpeed/260,0.85,2.1)`（旧 60Hz tick）×`tickHz`（`profile.engine.tickHz` 或 60）→ px/s（goblin 300→69.230769、800/2000→126 封顶、1→51 下限、缺失→300 再经包络→69.23）；`moveSpeed<=0`（固定/不可移动）→0（旧 0.85 下限抬起 bug 一并修）；profile `monster.moveSpeed.toPxPerSec` 仅 verified/provisional 数值时走显式 `moveSpeed×value px/s`（provisional 告警+登记；unverified 仍 legacy）。新增可选诊断 `moveSpeedMode`/`moveSpeedPerTickPx`。`PROVISIONAL_FALLBACKS` 追加 `ext:monster.moveSpeed.legacyPerTickDivisor=260/legacyPerTickMin=0.85/legacyPerTickMax=2.1`、`ext:monster.moveSpeed.legacyEnvelope`、`ext:monster.moveSpeed.zeroNoMove`（均登记 note/source；t73 告警明确「px/s 未实证（t3 U4）→ 回退旧 Web clamp…」）。新纯函数 `clampMonsterChaseStep`：`dx/dy = sign×min(step, |d|-stop)`（不越过；X 阈值 12、Y 阈值 6 不变）。
- **引擎最小接线（`src/dungeonEngine.ts`，原 t66 所有；t73 根因 4 授权）**：仅 L4953 移动段——旧 `m.x = wr ? clamp(wr.x+18, wr.x+wr.w-18, nx) : nx` / `m.y = wr ? clamp(wr.y+8, wr.y+wr.h-8, ny) : ny` 替换为 `clampMonsterMoveToWalkRect({x:m.x,y:m.y},{dx,dy},wr,18,8)`（新纯函数，L411-443）。语义：该轴在 walkRect 内/边界 → 正常钳制（旧行为不变）；该轴在界外（出生越界，t49 C-03 保留原坐标）→ 不拉回边界（不瞬移），仅允许朝界内移动（不越过另一侧）、朝界外不动。t49 `t49mobout` 出生越界告警保留；A-14（撤销 think/dest 节拍）/B-01 语义未动（t73 源码测试断言 `advanceMonsterIntentTimers(` 不再出现于 dungeonEngine）。
- **测试（t73）**：`tests/data-pvf/t73MoveSpeed.test.ts` 新增 9 项（速度回退/0 值/profile 覆盖；`clampMonsterChaseStep`；X/Y 13/33/62px 逐 tick 停在 12/6 阈值、facing 不翻转（300/800/2000）；walkRect 界内钳制/出生越界不拉回；源码锚点）；`tests/battle/t55-monster.test.ts` 更新 T55-FIXED-MOVES / T55-MOVE-SPEED（改名 T73-MOVE-SPEED）位移期望为 t73 包络值（40 tick≈46.15px、12 tick≈13.846px）+ 新增 T73-SPAWN-OUTSIDE（界外 x=10 首步≈10+1.153846 不被拉到 34；y=150 朝内不被拉到 164）；`tests/battle/t66-p1-engine.test.ts` T66-B01 的 dy 期望改 stepPx73（1.153846）×0.5；`tests/data-pvf/combatMonster.test.ts`/`t65P1DataSemantics.test.ts` 旧 300 px/s 位移期望改新包络；`scripts/line-b/verify-config-fallbacks.mjs` 4 条旧速度断言同步（check 仍 39）。
- **验证**：`npx tsc --noEmit` exit 0；`tests/data-pvf` 131/131；`tests/battle` 56/56；`tests/physics` 43/43；`npm run test:wasm` 5/1140/0 diff；临时 outDir build exit 0；t15 `verify-config-fallbacks` 39/39（未登记 fallback=[]）；`run-acceptance` 14/16 suites 330/333：`tests/acceptance` 39/41（仅旧速度期望 `AI-01/AI-02/PVF-08`、`AI-06` 失败；该文件不在 t73 写范围，待 test-engineer/captain 同步）+ `tests/baseline` 13/14 dist-consistency（预期，待 captain 重建 tracked dist）；门禁 before `{0,0,18}` → after `{blockers 0, warnings 0, infos 23}`（新增 5 条 `INFO-fallback-key-not-in-evidence`：新 legacy/zero 键未在 evidence 表逐键登记，非 warning/blocker，待 captain 安排补登记）；`--strict` exit 0；`--demo t49` exit 2（反例回归保持）。
- **遗留**：PC 真实移动速度换算仍待实证（t73 为旧 Web 显式 provisional 包络，非 PC 事实——建议 reverse-ai/录屏专项校准；校准后只改 profile `toPxPerSec` verified 或替 legacy 键，不改逻辑）；停步阈值 12/6px 与身体重叠观感属旧 Web 占位（不恢复 t55 节拍）；`tests/acceptance` 旧期望待同步；tracked dist 待重建。详 `docs/verify/line-b/t73-move-speed-rollback.md` 与 `line-b-data-ai.md` §15。
- **t78（round-6 R6-02..06 小修，不改速度/步进/界外逻辑）**：R6-02/R6-06 测试（`t73MoveSpeed.test.ts` X 轴步长单位改 `perTick×60×(DT/1000)`=perTick + 首步精确断言；helper 读 `PROVISIONAL_FALLBACKS` legacy 三键）；R6-03 `monsterAi.ts` 头注释更新、`describeMonsterSpeedSource` `@deprecated`（仅诊断兼容/无生产调用）；R6-04 tickHz 口径（A12=60 与 main.ts 固定 60Hz 一致；tickHz≠60 仅在 warnings 追加 `t78/R6-04` 说明，不改行为/不新增回退登记）；R6-05 界外「朝外不动」为设计语义（出生越界不拉回、仅朝内可走、非卡死；x=10 每 tick+1.153846 第 21 tick 进 34），已写入 `clampMonsterMoveToWalkRect` 注释与 t73 报告 §6；行为/数值/`dungeonEngine` clamp 调用未动。验证 t78：tsc 0、tests tsconfig 0、data-pvf 131/131、physics 43/43、battle 56/56、wasm 5/1140/0、run-acceptance 快照、门禁 blockers 0/warnings 0/infos 23（R6-01 待 reverse-ai 补证据表后回落 18）。

## 20. t80（全盘审计 self-audit-2 引擎层：SA2-07 / SA2-05 / SA2-06）—— 2027-01-01

> 任务 t80（web-engineer-1；attempt `28138ec4-53a9-432a-8409-9ae0a13d9b27`）。完整证据/哈希/旧断言清单见 `docs/verify/line-a/t80-engine-audit.md`；新测试 `tests/battle/t80-engine-audit.test.ts`。

- **SA2-07**：`PvfDungeonEngine` 构造器调用 `warnLineAProvisional(this.profile)`；`main.ts` 启动 warnings 跳过 `[lineA:*]`（引擎统一输出、只一次），并在 `new PvfDungeonEngine` 之后补 `this.dungeon.setPhysicsProfile(this.physicsProfile)`（warnOnce 去重）。行为无变化。
- **SA2-05**：引擎内 `T80_HIT_RECOVERY_FALLBACKS` / `sanitizeT80MonsterHitRecovery` / `resolveT80MonsterHitstun`：默认 `pc-evidence`（damage/down 硬直仍 199ms，sub_5062F0 class 1/2 不消费 hitRecovery；显式告警 `hitRecovery not consumed for damage/down` + 登记）；hitRecovery >20000（真实 9,600,000 nugol）→ clamp 20000 + 告警；`profile.lineA.hitRecoveryPolicy='web-formula'` 显式 opt-in → 接入 `resolveMonsterHitstunMs`（旧 web 公式 520−0.22×rec clamp 220..560，provisional）。
- **SA2-06（t83/round-7 F1/F5 更正）**：`T80_PUSH_ASIDE_FALLBACKS`（`defaultPolicy:'reaction'`、`optInPolicy:'legacy-go-times-3.6'`、`speedPerUnit:3.6` 仅 opt-in 说明）/ `resolveT80MonsterKnockbackSpeed`：**默认（未设/`'reaction'`）不消费 knockbackX**，保持已实证的 reaction 初速 800/400（sub_5062F0 class 1/2，`:2467-2469` 注释一致：「默认不参与 sub_5062F0 初速，Go 同」）+ 199ms；`kb>0` 仅诊断告警「未消费（默认 reaction；opt-in profile.lineA.pushAsidePolicy='legacy-go-times-3.6' 才用 legacy-go ×3.6）」+ 登记 `ext:t80.pushAside.reactionDefault`；`kb=0/缺失` 文案「0/缺失 → 回退 reaction 原速」；`kb<0`（真实 48 个，min −850）文案「负值（语义未评估）→ 回退 reaction 原速，登记待校准」+ 登记 `ext:t80.pushAside.negativeUnresolved`。**仅显式 opt-in `'legacy-go-times-3.6'`（别名 `'web-go-times-3.6'`）且 kb>0** → `|kb|×3.6`（旧 Go 近似、provisional/未实证，PC 消费点未定位 §5.2/§11#9）+ 告警 + 登记 `ext:t80.pushAside.legacyGoTimes3_6`；opt-in 下 kb=0/缺失、负值仍回退 reaction 原速。`knockbackAccel` 按最终 speed/delay 以 `-trunc(knockbackDecelPerMs×speed/delay)` 重算（`mob.vx = dir*hitSpeedUsed`、`mob.knockbackAccel = dir*hitAccelUsed`）；默认 speed=hit.speed → accel 与旧一致（−4020/−2010）。验证：`docs/verify/line-a/t83-engine-f1-f5.md`。
- **验证快照（21:0x）**：tsc 0；battle 68/68；data-pvf 149/149；physics 33/33（run-acceptance 43/43）；integration 11/11；wasm 5/1140/0；临时 build 0；主门禁默认/`--strict` exit 0（blockers 0/warnings 0/infos 50）；自检 16/16；行为门禁默认/`--strict` exit 0、`--demo t48` exit 2；run-acceptance 14/16（acceptance 39/41：AI-06 t80 预期回退 + SKILL-04/10 t79；baseline 13/14：tracked dist 未重建）。
- **未改**：physicsProfile.ts、combat.ts、tests/physics、t73 移动速度/步进/界外逻辑；`hit.delayMs` 命名保留（R2-A4 源码断言）。
## 21. t84 round-7 F2（数据/物理 profile 层：lineA.hitRecoveryPolicy / pushAsidePolicy 经真实 JSON 解析可达）—— 2027-01-01

（t83 负责引擎 F1/F5 默认改回 reaction、×3.6 仅 opt-in；t84 负责 physicsProfile 解析/默认数据侧；报告 `docs/verify/line-b/t84-policy-fields.md`。）

- **根因**：`physicsProfile.ts` 的 `LineAExtras` 无 policy 字段、`parsePhysicsProfile` 只读白名单 → JSON 注入的 `lineA.hitRecoveryPolicy`/`lineA.pushAsidePolicy` 被丢弃（解析后 undefined），只有手工克隆 `DEFAULT_PHYSICS_PROFILE` 才生效；dungeonEngine 的 `resolveT80MonsterHitstun`/`resolveT80MonsterKnockbackSpeed` 用 `(profile as any).lineA?.…` 读取，读本身没问题，是 profile 侧没带出来。
- **修复**：`LineAExtras` L137-152 新增 `hitRecoveryPolicy?: 'pc-evidence' | 'web-formula'`（默认 pc-evidence=199ms 不消费 hitRecovery）、`pushAsidePolicy?: 'reaction' | 'legacy-go-times-3.6'`（默认 reaction=不消费 knockbackX，保持 reaction 800/400；legacy-go-times-3.6=显式 opt-in ×3.6，provisional）；`parsePhysicsProfile` L313-338 `readPolicy`：合法枚举保留，缺失 → 默认（兼容旧 profile，不告警），非法/非字符串/null → `laWarnings.push('lineA.<key> 非法（…）：使用默认 …（t84/F2；允许 …）')` 并取默认（并入 profile.warnings）；extras L535-536 写入两字段（不进 lineAProvisional）。默认值显式写入 `src/data/profiles/ch12.lineA.json` L6-7（`pc-evidence`/`reaction`）+ 同步 `core/sim/profiles/ch12.lineA.json`（字节一致）→ 重新生成 `src/data/profileData.ts` L600-601 → `DEFAULT_PHYSICS_PROFILE.lineA` 带默认值。
- **消费核对（只读；t83 已修 dungeonEngine）**：`resolveT80MonsterHitstun`（dungeonEngine L451-475）默认 pc-evidence → 199ms 不消费 hitRecovery；web-formula → 旧公式 clamp(520−0.22×rec,220,560)（rec=900 → 322ms）+ 告警 + 登记。`resolveT80MonsterKnockbackSpeed`（L509-567）默认 reaction → kb 30/100/450/7100 均 800（down 400），负值 -850 回退 800 + 「负值（语义未评估）」文案（F5）；legacy-go-times-3.6（或别名 web-go-times-3.6）→ 30×3.6=108、pushApplied=true、登记 ext:t80.pushAside.legacyGoTimes3_6。profile JSON 层只接受 `'legacy-go-times-3.6'`（任务统一字段名；web-go-times-3.6 别名仅引擎层兼容，JSON 写别名会被 parse 判非法并取默认）。
- **测试**：`tests/physics/t84LineAPolicyParse.test.ts`（4 项：默认值落 ch12.lineA.json(src/core)+CH12_LINEA+DEFAULT、不告警不进 provisional；JSON 注入 web-formula/legacy-go-times-3.6 经 parsePhysicsProfile 保留；registerPhysicsProfile+loadPhysicsProfileDetailed('t84json') 路径生效且 ch12 仍默认；非法字符串/数字/null/布尔告警取默认、缺失→默认不告警）；`tests/battle/t84PolicyWiring.test.ts`（5 项：用解析出的 profile 驱动 resolveT80MonsterHitstun / resolveT80MonsterKnockbackSpeed 默认 199/reaction、JSON opt-in → 322/108 + 告警+登记、register+load 路径切换）；`tests/physics/physics.test.ts` profile 数据同源（src=core=profileData，ch12 engine=docs 示例）保持；t15 verify 39/39。
- **验证**（21:45–22:10 快照）：tsc 0；physics 47/47（43+4）；battle 73/73（68+5）；data-pvf 152/152；wasm 5/1140/0；t15 39/39；主门禁 default {blockers:0,warnings:0,infos:50}、--strict exit 0、--all-src exit 0；run-acceptance 14/17、357/358（仅 baseline dist-consistency 与 t85 并行中间态所致的行为门禁/自检 3 项失败；tests/acceptance 41/41 过；artifacts 还原 0 差异）。
- **遗留**：t85 更新 scan-behavior-drift.mjs 后复跑行为漂移门禁（t84 给 ch12.lineA 显式写 pushAsidePolicy='reaction' 即其新模型 expectedDefaultPolicy 期望值，给 attackSpeed 显式 legacy 即 attackSpeed 模型期望）；tracked dist 待 captain 重建；t80 文档 §4/CE-17 由 web-engineer-1/test-engineer 更新；t86 登记策略键进证据表。
- **t85 更新后复跑（22:12–22:19 最终快照）**：`scan-behavior-drift.mjs`（t85 22:09:54 更新）default **exit 0**（summary `{blockers:0,warnings:0,infos:0,models:4}`）、`--strict` exit 0、`--demo t48` exit 2；新模型读取到 t84 默认字段：`monster.attackSpeed` profilePolicy `legacy`=expected、drift 0/1052；`monster.hitReaction` profilePolicy `reaction`=expected、drift 0/2537、pushApplied 0（reactionSpeeds 800/400）；`monster.hitstun` profilePolicy `pc-evidence`=expected、drift 0/292、延迟 199..199；`monster.moveSpeed` 1052、drift 0、zeroLift 0、pipelineApplied true。门禁自检 16/16。`run-acceptance` 最终 **16/17 suites、357/358**（唯一 FAIL `tests/baseline` dist-consistency，tracked dist 未重建，预期；`unverified-semantics-gate`/`behavior-drift-gate` PASS；`tests/acceptance` 41/41；physics 47/47；data-pvf 152/152）；artifacts 还原 0 差异。证据 `docs/verify/line-b/t84-behavior-drift-report.json`、`t84-run-acceptance.json/.log`。
