# 打击感 / 受击表现审计：PC（A12）vs web `/webplay/` 差距清单

> 任务：t136（用户 2027-01-02 12:13 反馈「web 端打击感没有」，要求逐项比对）。角色 verifier（只读分析）。
> 出具时间：2027-01-02 12:30 +08:00。写范围仅 `docs/audit/**`、`docs/verify/**`；**未改任何产品源码/测试/dist**。
> 本文所有 web 现状均读自当前源码字节（快照见 §1），不采信任何旧报告的自述结论；PC 证据按 `[IDA]`（反编译伪代码/偏移实证）/`[PVF数据]`（A12 数据统计）/`[实测]`（PC 实机录屏/截图）/`[待证]`（未定位或未实测）分级。

## 0. 结论摘要（TL;DR）

「打击感没有」不是单一缺陷，而是**七条正向反馈链路同时缺失或偏弱**（按对体感的影响排序）：

| # | 链路 | web 现状（源码字节实证） | PC 证据等级 | 定性 |
|---|---|---|---|---|
| 1 | **命中音效** | 命中怪物/怪物命中玩家/技能命中**完全不播音效**（全客户端仅 BGM、可破坏物 `hitWav/destroyWav`、NPC 语音） | `[IDA]` `.atk [hit wav]` 3,027 次/2,997 文件 + audio.xml 标签→wav 映射；`[待证]` 播放入口未定位 | **缺**（链路已通，只差命中点调用） |
| 2 | **命中 hit spark** | 仅枪手热武器子弹/加特林/刺弹/感电命中推 `.ani` 火花（`updefault.ani` 等）；**近战普攻、剑士技能、矩形命中技能全部无命中火花** | `[IDA]` `.atk [hit info]` `[blow]/[cut]`（+384）、`[no blood]/[blood]`（+388）= 命中类型/血效字段；命中特效动画未定位 | **缺** + 解析未消费 |
| 3 | **受击闪白/染色** | `renderMonster` 无任何受击叠色；仅冰冻（蓝）、眩晕（星）、感电（条） | `[IDA 推断]` `vt[6] 0x4F5330`：`sub_E7DBE0(1.5,1.0, elapsed,200)`、`>0xC8` → 受击闪白/染色（函数名推断） | **缺** |
| 4 | **受击硬直/击退** | 已实现：默认 199ms 硬直 + 800/400 px/s 反应初速 + 加速度击退（约 79.6/39.8px 位移）、浮空/倒地/起身无敌 | `[IDA]` `sub_5062F0`（t1 §5.2）静态公式；**hitStopRaw=60 是工具默认→199ms 属 provisional**；`[实测]` 未测硬直/击退 | **有但数值未校准** |
| 5 | **伤害数字/暴击** | 普通 13px 米黄、暴击仅 15px 金色（**无「暴击」字样**）；玩家受击显示 `-17`（非红字）；**无 Exp 浮字** | `[实测]` PC：黄色数字「12」、「暴击 94」、「92 Exp」黄色浮字、红字「伤害 5」（来源未定） | **缺/错** |
| 6 | **连击 HUD** | `N Combo`（无 Hit、无 `!`）；连击杀伤率 = `bonusTechHits/totalHitsDealt`（上限 99%，**永远到不了 100%**）；评分为自造公式 | `[实测]` PC：「**3 Hit Combo!**」、「**100% 连击杀伤率 SSS 评分**」、未命中时「0% 连击杀伤率 F 评分」 | **错（文案 + 100% 上限 + 公式与实测不符）** |
| 7 | **屏幕震动** | 6 处硬编码（全部是枪手技能释放/爆炸：480/3.5、满蓄 460/3.2 否则 240/1.6、560/4.5、260/2.2、240/2.0、520/4.2）；命中/受击不震 | `[PVF数据]` `.skl [shake screen]` 196 文件（2–3 值，样例 `2 200`/`3 300`/`3 500`）；web 已解析（sklParser→pvfCatalog）**引擎未消费**；`[待证]` IDA 消费点 | **硬编码/未实证** |

**特意澄清两点（避免按旧线索误修）：

- **顿帧（hitstop）在 PC 无证据**：`[IDA]` 独立顿帧函数未定位；`[PVF数据]` A12 全量 3,570 个 `.atk` 无 `[hit stop]`/`[hit delay]`/`[hitstop]` 标签；`CAttackInfo+228` 是 `[human active status rate]`（旧误读已更正）；`web-client/tests/core.json` 的 `hitStop:60` 是 `extract_pack.py` 的工具默认。profile `lineA.hitstop.ticks = 0`（uncertain）。**保持禁用、不把旧 Go 4/4/7 tick 或 TS 2 tick 恢复**。
- **「怪物受击冻结 0.42」是旧线索误读**：当前 `freezeMs` 只用于**冰冻异常**（`statusKind==='freeze'` → `extreme 3500ms`），受击硬直走 `hurtTicks`/`hitstunMs`（199ms→12 tick），二者无关；现源码搜索不到 0.42 的受击冻结（仅剩重力/技能倍率等旧注释值）。

**第一批建议（详见 §5）**：P0 = 命中音效（CF-01）、近战/技能 hit spark（CF-02）、受击闪白（CF-03）、连击 HUD 文案+100% 上限（CF-04）、暴击/玩家受击伤害数字（CF-05）；P1 = 技能震屏数据化接 `.skl [shake screen]`（CF-06，语义待校准）、伤害数字位置/上浮/字号（CF-07）、Exp 浮字+怪物声（CF-08）。顿帧、残影不进第一批（无 PC 证据）。

## 1. 被审计字节快照与证据分级

- 快照时间：**2027-01-02 12:26 +08:00**（SHA-256 前 16 / 字节 / mtime）：

| 文件 | SHA-256 前 16 | 大小 (B) | mtime |
|---|---|---|---|
| `web-client/src/dungeonEngine.ts` | `efd2dee2027abfee` | 315,614 | 10:42:55 |
| `web-client/src/main.ts` | `3c64d0aad04d0ddd` | 279,058 | 09:31:32 |
| `web-client/src/pvfCatalog.ts` | `cfcdb261435e9f5c` | 137,461 | 06:37:36 |
| `web-client/src/data-pvf/sklParser.ts` | `4f8ad8dd3b6669c7` | 11,348 | 01-01 04:20:45 |
| `web-client/src/data-pvf/atkParser.ts` | `a49c485861ff5700` | 14,248 | 01-01 04:20:45 |
| `web-client/src/data-pvf/mobParser.ts` | `740e16d8375a1422` | 14,409 | 04:34:30 |
| `web-client/src/data/profileData.ts` | `9e9eace7dcecdd67` | 43,883 | 08:15:14 |
| `web-client/src/data/physicsProfile.ts` | `4b405b2599d593d5` | 75,098 | 08:15:57 |
| `web-client/src/data/battleTiming.ts` | `64fc811de79f5cbd` | 32,975 | 05:10:55 |
| `web-client/src/audio.ts` | `34f08f51a2b9db48` | 3,670 | 2026-12-30 21:29:03 |
| `web-client/src/pvfWorker.ts` | `8e5006a369720d14` | 45,158 | 06:37:15 |
| `web-client/src/glRenderer.ts` | `8f9dcefd7da4bb76` | 13,873 | 2026-12-30 21:29:03 |
| `web-client/dist/index.html` | `0f57a2cf20a208de` | 5,057 | 10:48:48 |

- dist：`assets/index-B5s1MVga.js` 783,105 B、`assets/index-CoKsg9pB.css` 5,040 B、`assets/pvfWorker-198r-1f8.js` 88,440 B（10:48:48）。
- 分级：`[IDA]` = 伪代码/偏移已定位；`[IDA 推断]` = 有伪代码但语义为推断；`[PVF数据]` = A12 脚本统计/样例；`[实测]` = `docs/verify/pc-observed-behavior-part2-2027-01-02.md`（t123 原版客户端录屏/截图）；`[待证]` = 未定位/未实测。
- 复算脚本（t136，`%TEMP%\t136-probe.mts`，用项目 hook 运行）：`computeHitReaction(DEFAULT_PHYSICS_PROFILE, {hitStopRaw:60, hitRecovery:500, mode:'pve'})` → class1 speed 800 / delay 199 / accel −4020 / 12 tick / 位移≈79.6px；class2 400 / 199 / −2010 / 12 tick / 39.8px；class0 400 / 150 / −2666 / 9 tick / 30.0px；gravity 1500、tickHz 60、downTicks 42、hitGroundedFriction 0.92、downFriction 0.82、standUpInvincibleMs pve 500。

## 2. 「打击感」可核对项定义（30 项）

| 编号 | 项 | 类别 |
|---|---|---|
| CF-01 | 命中顿帧（hitstop）是否存在/何时/多久；web 当前配置 | A 时间控制 |
| CF-02 | 顿帧若启用的冻结范围（弹道/VFX/数字/冷却是否冻结） | A 时间控制 |
| CF-03 | 受击硬直时长（怪物/玩家） | B 受击物理 |
| CF-04 | 击退初速/加速度/位移、reaction 类差异 | B 受击物理 |
| CF-05 | 浮空/倒地/起身无敌/落地反弹 | B 受击物理 |
| CF-06 | 玩家受击反馈（硬直+击退+受击动作） | B 受击物理 |
| CF-07 | 受击闪白/染色 | C 受击表现 |
| CF-08 | 怪物受击动画映射（damage/damage2/down） | C 受击表现 |
| CF-09 | 玩家受击动作映射（damage1/down） | C 受击表现 |
| CF-10 | 目标血条显示与实时刷新 | C 受击表现 |
| CF-11 | 异常状态视觉（冰冻/眩晕/感电） | C 受击表现 |
| CF-12 | 命中音效（`.atk [hit wav]`） | D 音效 |
| CF-13 | 怪物受击/死亡/攻击/出场音（`.mob` sound 字段） | D 音效 |
| CF-14 | 角色动作音（`.chr` sound 字段） | D 音效 |
| CF-15 | `.ani` 帧音效 0x10 PLAY SOUND | D 音效 |
| CF-16 | BGM | D 音效 |
| CF-17 | 技能屏幕震动（`.skl [shake screen]` vs 硬编码） | E 屏幕震动 |
| CF-18 | 命中/受击是否震屏 | E 屏幕震动 |
| CF-19 | 普通伤害数字（颜色/字号/上浮/寿命/抖动） | F 伤害数字 |
| CF-20 | 暴击表现（颜色/字号/「暴击」字样） | F 伤害数字 |
| CF-21 | 玩家受击数字（`-N` vs「伤害 N」红字） | F 伤害数字 |
| CF-22 | 击杀 Exp 浮字（「92 Exp」） | F 伤害数字 |
| CF-23 | 回血/回蓝、金币、获得物品浮字 | F 伤害数字 |
| CF-24 | 连击计数文案（`N Combo` vs「3 Hit Combo!」） | G 连击 HUD |
| CF-25 | 连击杀伤率% 与评分（公式/上限/等级） | G 连击 HUD |
| CF-26 | 连击计时/显示阈值 | G 连击 HUD |
| CF-27 | 命中 hit spark `.ani`（近战/技能/子弹） | H 命中特效 |
| CF-28 | 武器挥砍弧光 | H 命中特效 |
| CF-29 | 挥砍残影/轨迹 | H 命中特效 |
| CF-30 | 顿帧与音效/动画同步 | I 同步 |

## 3. 逐项对比表

| 项 | PC 证据 | 期望行为 | web 现状（文件:行） | 差距 | 优先级 | 修法 | 验收 |
|---|---|---|---|---|---|---|---|
| CF-01 hitstop | `[IDA]` 未定位独立顿帧；`[PVF数据]` 3570 个 `.atk` 0 次 hit stop 标签（`docs/reverse/motion-physics.md:30,392,481`；`docs/compare/web-vs-pc.md:41`）；`[待证]` 动态校准未做（`docs/reverse/tvmp-calibration.md:19`） | 无实证前**不启用**；如有，应为 profile 可配 | profile `lineA.hitstop.ticks=0`、`uncertain:true`（`data/profileData.ts:625-629`；`physicsProfile.ts:486-489` 解析默认 0）；引擎仅 `ticks>0` 才设置（`dungeonEngine.ts:4760-4764`、`:4884-4886`）；递减+整帧 return（`:2007-2010`） | **符合口径（缺但不应现在加）** | P2（待 t4 实测） | 保持 0；勿恢复旧 4/4/7 或 2 tick；做逐帧录屏校准后再改 profile | 单测：ticks=0 时 hitstopTicks 恒 0；非零配置仅在命中 tick 生效 |
| CF-02 顿帧冻结范围 | 同 CF-01（冻结对象/范围未见静态证据，`docs/reverse/motion-physics.md` §8.1 #6） | 若存在应统一冻结 | `stepDungeon` 在 hitstop return **之前**仍推进：标题/拾取动画/房门冷却/无敌/提示/shake/潜能/技能冷却/动画VFX/光束/伤害数字/可破坏物/掉落物/弹道（`:1913-2005`）；仅其后的玩家输入/技能/怪物冻结 | 设计不一致（有值才生效，当前 0 无影响） | P3 | 若 CF-01 校准为非零：把 VFX/数字/冷却也纳入同一模拟时钟或按 profile 冻结策略 | 单测：hitstop tick 内弹道/冷却/数字/怪物位置不变 |
| CF-03 受击硬直 | `[IDA]` `sub_5062F0`：reaction1/2 `delay=trunc(v2[4]×0.01×333)`（t1 §5.2）；`[IDA]` etc `[hit delay time max] 500 500 / min 0 0`（上下限）；`[待证]` v2[4] 真实值（`hitStopRaw=60` 是 extract_pack 工具默认，非 PVF） | 硬直时长由 `.atk` 反应类 + 引擎常量决定；PC 具体 ms 未校准 | 默认：`computeHitReaction` → class1/2 delay 199ms；`hitRecoveryPolicy='pc-evidence'` 不消费 hitRecovery；`hurtTicks=ceil(199/16.67)=12`（`physicsProfile.ts:1149-1213`；`dungeonEngine.ts:5017-5055,5099-5100`；`data/battleTiming.ts` t80 策略）；旧 `clamp(520-0.22×rec,220,560)` 仅 opt-in `web-formula` | **有但数值未校准**（199ms provisional）；旧 web 220–560ms 反而更长 | P1（校准） | 不改公式；等 t4 硬直实测（录屏命中后双方冻结 tick）；profile 可调 | 探针已复算（§1）；t4 实测后对齐 |
| CF-04 击退 | `[IDA]` reaction1 初速 800 / reaction2 400；`accel = -1000×speed/delay`；`decaySwitch`；`.atk [push aside]` 3,027 文件（含） | 击退位移 = v²/(2a)；reaction 决定 | `mob.vx = dir×hitSpeedUsed`、`knockbackAccel = dir×hitAccelUsed`（`dungeonEngine.ts:5059-5061`）；初速默认 = reaction 初速；`[push aside]`/knockbackX **默认不消费**（仅 `pushAsidePolicy='legacy-go-times-3.6'` opt-in，t83）；`stepMonsterHurtTick` 线性减速（`physicsProfile.ts:1369-1416`；`dungeonEngine.ts:5165-5195`） | 有（≈79.6px/39.8px，199ms 内完成）；pushAside 未消费（未实证） | P2 | 保持默认 reaction；pushAside 待 PC 校准后再议 | `stepMonsterHurtTick` 单测 + 位移实测 |
| CF-05 浮空/倒地 | `[IDA]` X 轴反弹 `trunc(vx×−0.2)`；[lift up] 为浮空力；`down/knockback` 分支（t1 §5.2）；`[待证]` 倒地时长、落地反弹语义 | 浮空 vz 来自 `.atk [lift up]`；down 后 `downTicks` 起身 | `liftPx = launchVz×tickHz×liftUpVz.scale`（scale=1.0 provisional）；reaction down → `state='down'`、`downTicksLeft=42`；浮空期间 `hit` 落地再 `down`；落地反弹 `bounceFactor=-0.2`；起身 → `stay` + `invulnMs=standUpInvincibleMs.pve(500)`（`dungeonEngine.ts:5068-5097,5185-5190`；`physicsProfile.ts:1369-1439`；`profileData.ts`） | 有；scale 1.0 / downTicks 42 / 500ms 均 provisional | P2 | 等 t4；profile 可覆盖 | 单测：浮空→落地→down→起身无敌 |
| CF-06 玩家受击反馈 | `[IDA]` 玩家同样走 `sub_5062F0`（t1 §5.2）；`[待证]` 玩家专属硬直公式未定位（`battleTiming.ts:302-323` 注） | 怪物命中 → 硬直+击退+受击动作 | `computeHitReaction` → `resolvePlayerHurtFeedback`：硬直 199ms、初速 400（`hit.knockbackDefault`）、accel −2010、`invulnMs=650`（`:5286-5312,5280`）；硬直期间仅推进击退位移+怪物 AI+相机（`:2039-2068`）；受击数字 `-${rawMobDmg}`（`:5281`） | 有，全 provisional（hitStopRaw/击退/650ms 无敌） | P1（校准） | 不改数值；与 CF-03 一并 t4 校准；玩家受击数字见 CF-21 | 探针：受击后 pHitstunMs=199/击退速度 400 |
| CF-07 受击闪白/染色 | `[IDA 推断]` `CNAIMonster vt[6] 0x4F5330`：`sub_E7DBE0(1.5,1.0, elapsed,200)`、`>0xC8`、`sub_4FFAE0`、`sub_D27B70` 绘制（`docs/reverse/monster-dungeon-ai.md:355`）；`[实测]` 未观测（待补） | 受击瞬间怪物闪白/染色约 100–200ms（200 参数） | `renderMonster` 只画 `m.def.anis`（`dungeonEngine.ts:6348-6373`）；叠色仅：冰冻蓝 rect（`:6375-6379`）、眩晕星（`:6380-6382`）、感电条（`:6382-6384`）；无任何受击 tint | **缺** | **P0** | `drawAniAt` 增加可选 `tint`（`glRenderer.drawSprite` 已支持顶点 RGBA tint，`glRenderer.ts:257-299`）；`renderMonster` 在 `state==='hit'`/刚受击（`stateMs<100~200ms`）叠白/亮；profile 可配时长/颜色并告警 provisional | 截图：命中首帧怪物变亮；单测：受击后 N ms 内 tint 生效 |
| CF-08 怪物受击动画 | `[PVF数据]` `.mob` 有 damage/damage2/down 动画键（`pvfCatalog.ts:3206,3250`）；`[待证]` damage2 触发条件 | hit→damage（down→down，重击→damage2 未证） | `aniKey = state==='dead' ? 'down' : state==='hit' ? 'damage' : state`（`dungeonEngine.ts:6359-6360`）；`damage2` 从未被渲染路径选用（只被解析/预载）；受击动画时钟 = `m.stateMs`，`freezeMs>0`（冰冻）时 0（`:6362`） | 有基本映射；damage2 解析未用 | P2（待 PC 确认） | 等 PC 实测（强/弱受击动作差异）；勿猜映射 | 单测：hit→damage、down→down、dead→down |
| CF-09 玩家受击动作 | `[待证]` 玩家动作映射 PC 实证（t66 A-11 为 provisional） | 按 damage reaction 选动作 | `resolvePlayerHurtMotion`：damage→damage1、down→down、damage except human→damage1、none→damage1（`dungeonEngine.ts:378-395`；`:5324-5328`）；硬直结束回 `stay`（`:2063-2067`）；`damage2` 不采用 | 有（provisional） | P3 | 保持；browser 实测 t71 只看到弱证据 | — |
| CF-10 目标血条 | `[实测]` 命中后顶部出现「人型 Lv1 哥布林」血条（`docs/verify/pc-observed-behavior-part2-2027-01-02.md:99,104`）；无故不显示 | 命中过才显示；实时减 | `renderDungeonTopOverlays`：`tm && tm.hp>0 && totalHitsDealt>0` 时画名/HP 条（`dungeonEngine.ts:6454-6478`），按 `tm.hp/tm.hpMax` 实时；名称 `Lv.1 goblin`（`.mob name`，缺「人型」前缀）；无延迟条 | 有；文案/本地化差异 | P3 | 名称前缀来自数据（`.mob` 类型）；待 PC 更多样本 | 截图对比 |
| CF-11 异常状态视觉 | `[待证]` | — | 冰冻蓝叠、眩晕「★ 眩晕 ★」、感电条闪烁（`dungeonEngine.ts:6375-6385`）；不是渐隐/染色 | 有（自造） | P3 | 暂不动 | — |
| CF-12 命中音效 | `[IDA]` `.atk [hit wav]` → `CAttackInfo+352`（`docs/reverse/combat-skill-damage.md:86`）；`[PVF数据]` 3,027 次/2,997 文件（`pvf-data-fields.md:306`），样例 `DSTRAIGHT_HIT`/`DUPPER_HIT`/`R_MKICK123_HIT`；audio.xml `DSTRAIGHT_HIT→sounds/char/priest/effect/dstraight_hit.wav`、`STAFF_HIT→sounds/effect/staff_hit.wav`（`game-files/ch12/audio.xml`）；`[待证]` 播放入口未定位 | 每次命中播放该 `.atk` 的 hit wav（至少一次/目标/命中） | `atkParser` 已解析 `hitWav`（`atkParser.ts:218-219,302,349`）→ `PvfAtkDef.hitWav`（`pvfCatalog.ts:535-550`）；**运行时无消费**：`hitWav` 仅在可破坏物处播放（`dungeonEngine.ts:4691`），`damageSingleMonster`（`:4925-5107`）/`applyHitboxDamage`（`:4729-4765`）/`stepProjectiles`（`:4614-4627`）/玩家受击（`:5272-5338`）均不播；`audio.playSfxTag` 可用（`audio.ts:95-110`），worker 按 audio.xml EFFECT 标签取 wav（`pvfWorker.ts:1023-1055`） | **缺**（数据+链路已就绪） | **P0** | 在命中点播 `atk.hitWav`：近战 `stepMeleeFrameHitFor`（才有 `.atk`：通过 `basicAttackHitParams`/`motionAttackHit` 的 `atk` 取 `hitWav`，目前 `MeleeHitState` 无此字段 → 给 `MeleeHitState` 补 `hitWav` 或在命中处 `peekPvfAtk`）；`applyHitboxDamage` 技能；`stepProjectiles` 子弹（`p.hitWav` 需透传）；玩家被击：`mob.attackAtkPath`→`mobAtkDef?.hitWav`（`:5320` 已取到 `mobAtkDef`）。一 tick 多目标命中 → 去重（同一音一次）或按 profile 限流；失败静默 | 探针：普通命中时 `playSfxTag` 收到 `DSTRAIGHT_HIT`（goblin `STAFF_HIT`）；浏览器无静音下命中出音；audio 缺文件时无异常 |
| CF-13 怪物音（damage/attack/die/appear） | `[PVF数据]` `.chr` `damage sound` 541/`die sound` 524/`appear sound` 292/`attack sound` 199（`pvf-data-fields.md:401,408,444,451`）；`[IDA]` 加载点未列 | 受击/攻击/死亡/出场按字段播音 | `mobParser.ts:104` 只把 5 个键列入 KNOWN 表，**不解析值**；无任何播放 | 缺 | P1 | mobParser 增解析并存储（damage/attack/die/appear sound），命中/死亡/攻击时播；音频走 CF-12 同一链路 | 探针：goblin 受击时播放对应 tag |
| CF-14 角色动作音 | `[PVF数据]` `.chr` 同上 | 玩家攻击/受击/死亡/入场音 | `mobParser`/`chrParser` 未解析 sound 字段（`chrParser` 仅宽高/动作）；无播放 | 缺 | P2 | 同 CF-13 | — |
| CF-15 `.ani` 帧音效 0x10 PLAY SOUND | `[IDA]` 0x0010 = PLAY SOUND（latin1 字符串），1,102 次（`pvf-data-fields.md:689,806`） | `.ani` 播放到带 sound 的帧时播音（挥砍声/受击声主要来源） | `pvfFormat.ts:326-330,392` 已解析 `frame.sound`；`drawAniAt`/`drawPaperdoll`/引擎**不读** `sound`（`docs/audit/web-current-state.md:216` 亦记「帧音效未播放」；当前 grep 无 `.sound` 消费） | 缺（解析未消费） | P1 | `drawAniAt` 采样帧切换时若 `frame.sound` 触发一次 `playSfxTag`（需按 ani 路径+帧索引防重复；随 `pause/hitstop` 同步见 CF-30） | 探针：带 sound 的 ani 首播触发一次 |
| CF-16 BGM | `[实测]` PC 有 BGM | 进副本播图音 | `map.sounds[0]` → `playBgmTag`（`dungeonEngine.ts:1367-1368`；`main.ts:2003-2004`） | 有 | — | — | — |
| CF-17 技能震屏 | `[PVF数据]` `.skl [shake screen]` 196/196 文件（`pvf-data-fields.md:615`；`pvf-semantics-evidence.md:82,232,398`），样例 `2 200`/`3 300`/`3 500`（`analysis/pvf/scripts/skl.json`：`skill/atfighter/108stairsex.skl` 3 300、`blockbuster.skl` 3 500）；`[IDA]` `v8+752` 字段表（`combat-skill-damage.md:185`，消费点未定）；`[实测]` 未观测 | 技能命中/释放按 `.skl` 的 (强度, 时长ms) 震屏；无 `.skl` 标签的不震 | 解析链就绪：`sklParser.ts:167-170,208-210,262-263` → `pvfCatalog.ts:507-508,3309-3310,3318-3319`；**引擎未读**（grep 无 `spec.shake*`）；6 处硬编码全在枪手技能：`extruder`（#71）fire `480ms/3.5`（`:4074-4075`）、`fireLaserRifle`（#39/#41）满蓄 `460/3.2` 否则 `240/1.6`（`:4207-4208`）、`quantum_warhead`（#45）落地 `560/4.5`（`:4300-4301`）、`steyr_stuck`（#40 粘弹）到期 `260/2.2`（`:4343-4344`）、`stinger_sub`（#75）落地 `240/2.0`（`:4432-4433`）、`extruder_ball` 爆炸 `520/4.2`（`:4548-4549`）；递减 `:1919`；渲染相机随机偏移 `±amp`（`:5964-5967`） | **硬编码未实证** + 数据解析未消费；剑士技能/普攻无震动 | P1 | 技能期取 `loadSkillCombatSpec(job,skillId).shakeMs/shakeIntensity`（已有），按 `.skl` 换算幅度（单位未实证→标 provisional 并保留硬编码回退，二者都进 profile/告警）；`applyHitboxDamage` 不回退震动 | 探针：读 `loadSkillCombatSpec` 样例 shakeMs=300/500；e2e 观察相机偏移 |
| CF-18 命中/受击震屏 | `[待证]` `.atk` 无 shake 字段（3,570 全量仅 96 标签） | 无证据前不加 | 无命中/受击 shake（`damageSingleMonster` 不设 `shakeMs`） | 符合口径 | P3 | 不实施 | — |
| CF-19 普通伤害数字 | `[实测]` 命中显示**黄色数字「12」**（part2 §4 f_0350）；字号/上浮速度未量 | 黄色数字，清晰醒目；上浮+淡出 | `dmgTexts.push({x: mob.x±12, y: mob.y-78-z, text, crit, lifeMs:820})`（`:4999-5005`）；每 tick `y-=0.48`（≈28.8px/s，820ms 上浮约 24px）、无 alpha 淡出（`:1973-1977`）；样式 `damage` 13px (0.98,0.95,0.78) 米黄、bold（`:844-871`；`:6263-6276`） | 有但不明显（米黄≈白、位移小） | P1（需 PC 字体/字号实测） | `floatingDmgStyle('damage')` 调为更亮黄并加描边（text 黑白双绘已用于 HUD，`textAtlas` 接口见 main） | 截图对比；`floatingDmgStyle` 单测 |
| CF-20 暴击表现 | `[实测]` 画面出现「**暴击 94**」（`s22-revive.png`；part2 §5） | 暴击有独立字样 + 更醒目数字 | 仅 `crit:true` → 15px 金色 (1.0,0.84,0.18)（`:866-869`），**无「暴击」字样、无图标/抖动**；暴击率默认 0.28 provisional（combat 回退） | **缺「暴击」字样** | **P0（文案）** | 暴击时 push `text: '暴击 '+dmg` 或附第二行「暴击」；样式加大；不依赖字体资源 | 截图：「暴击 NN」可见 |
| CF-21 玩家受击数字 | `[实测]` 待机时画面右上出现红字「**伤害 5**」持续约 1.5s（part2 §5，HP 是否扣未证实——来源未定）；`[待证]` 玩家常规受伤数字未单测 | 玩家受伤应有醒目的红色「伤害 N」 | 玩家受伤 push `-${rawMobDmg}`、crit:false（`:5281`）→ 13px 米黄 (`-17`)，无红、无「伤害」；`invulnMs=650`（`:5280`） | 文案/颜色不符（但 PC「伤害5」来源未定，谨慎） | P1 | `resolvePlayerHurtFeedback` 的（或新增）`kind:'hurt'` 红色样式；字面待 PC 实测确认后改「伤害 N」 | 截图红色数字 |
| CF-22 Exp 浮字 | `[实测]` 击杀 Lv1 哥布林后「**92 Exp**」黄色浮字位于角色上方（part2 §4/§6） | 击杀后显示「N Exp」黄色浮字 | `dmgTexts` 无 Exp kind/无「Exp」字样（grep `Exp` 无）；击杀仅 `killCount++` + `sendDieMonster`（`:5078-5084`） | **缺**（Exp 数据入口不明，待查协议/结算） | P1 | 若服务端 0:43/0:34 或本地击杀可给经验 → 角色上方黄色 `N Exp`；否则记录待协议 | 击杀后出现 Exp 浮字 |
| CF-23 治疗/金币/物品浮字 | `[待证]` PC 未观测（仅 92 Exp、伤害、暴击） | — | 治疗 `+N HP/MP` 13px 绿（`:1090-1091`）；金币 `+N 金币` kind 'gold' 15px 金；物品 `获得 [name]` kind 'item' 13px 绿（`:1699` 段） | 有（自造） | P3 | 不动 | — |
| CF-24 连击文案 | `[实测]`「**3 Hit Combo!**」（part2 §4 f_0500；大小写/感叹号原文） | `N Hit Combo!` | `${comboCount} Combo`（右对齐 x=630 y=304 size16 金，`:6581-6590`）；阈值 `comboCount>=2` | **错（文案）** | **P0** | 改为 `${n} Hit Combo!`（实测原文）；阈值待实测 | 截图/单测字符串 |
| CF-25 连击杀伤率/评分 | `[实测]` 未命中时「0% 连击杀伤率 F 评分」；**3 击后「100% 连击杀伤率 SSS 评分」**（part2 §4；进副本初始 HUD §2） | 3 击 → 100% + SSS（至少单怪正面三连击场景） | `getTechHitRatePct = min(99, round(bonusTechHits×100/totalHitsDealt))`，**上限 99**（`:1872-1875`）；`bonusTechHits++` 仅当 `isAerialHit||isBackHit||comboCount>=2`（`:4992-4994`）；3 击正面 → 仅第 3 击 `comboCount≥2` → 1/3=33%；评分 `score=killCount×360+maxCombo×165+techPct×36−hitTaken×110` 自造阈值（`:1878-1890`）→ 3 击 1 怪：33×36+3×165=1683→B 评分；**与实测 100%/SSS 不一致**；上限 99 令「100%」永不可达 | **错（公式/上限）** | **P0** | 先修上限 `min(100, …)`；把「连击杀伤率」度量为命中率/连击伤害占比的定义与公式按 PC 实测重做（需更多样本：空挥/单击/多击/多怪）；评分阈值表数据化并告警 provisional；短期至少使 3 击=100% 与 PC 实测一致（定义修改前标 [待校准]） | 探针：3 连击正面单怪 → 100%；初始 0%/F；截图 |
| CF-26 连击计时 | `[待证]` | — | `comboExpireMs=2800`（每次命中重置，`:4997`）；到 0 清零（`:2012-2015`）；`maxCombo` 只增（`:4996`） | 有（自造） | P3 | 待 PC 实测 | — |
| CF-27 hit spark | `[IDA]` `.atk [hit info]` 命中类型 `[blow]/[cut]/[burn]/[etc]/[mana burn]`（+384）、`[no blood]/[blood]`（+388）`combat-skill-damage.md:88-89`；`[PVF数据]` 全库 `.atk` hit info 1,558 次（monster-dungeon-ai.md:248）；命中特效动画资源**未定位** | 命中位置播放火花；出血/不出血按 hit info | 枪手子弹命中：`updefault.ani`（`:4614-4627`，z=24 起）；加特林 `gatlingup.ani`（`:3885-3894`）；刺弹 `steyrhit.ani`（`:4578`）；拔击 `hitonsubweapon.ani`（`:3568`）；感电 `effect_emp_lightning_hit.ani`（`:4955-4963`）；**近战/剑士/矩形技能命中不推任何 aniVfx**（`stepMeleeFrameHitFor` 4870-4886、`applyHitboxDamage` 4752-4758 只有伤害）；`atkParser` 解析 `hitInfo.kind/blood`（`:36-42,136-147`）但运行时**只消费 values 作诊断（A-04 起不再作 reach），kind/blood 未消费** | **缺（近战/技能）+ 解析未消费** | **P0** | 命中后按目标位置推 `aniVfxs`（现成可用资源 `character/gunner/effect/animation/hiteffect/updefault.ani` 已在统一预载表 `:151-154`；按 hitInfo.kind 选火花/血效为 P2 扩展）；近战（`stepMeleeFrameHitFor` 命中分支）、`applyHitboxDamage`（命中分支）、`stepProjectiles` 子弹已有 → 统一；一目标一次 | 探针：近战命中后 `aniVfxs` 多一条；浏览器截图见命中火花 |
| CF-28 挥砍弧光 | `[实测]` f_0160 见「挥剑弧光」（part2 §4）；`[PVF数据]` `.chr` attack 动画 | 攻击动作自带弧光 | 来自 `.chr` attack `.ani` 帧（`drawPaperdoll`，`pvfCatalog.ts:2279+`；`dungeonEngine.ts:6132-6141`）；t71 浏览器实测 X 普攻有橙色弧光（`analysis/e2e-final5/raw/t71-x1/0019_00761ms.jpg`） | 有 | — | — | — |
| CF-29 残影/轨迹 | `[待证]` | — | 无 trail/afterimage 代码（grep 无） | 缺（无证据） | P3 | 不实施 | — |
| CF-30 顿帧与音效/动画同步 | `[待证]` | 若顿帧存在，音效应与动画同步冻结 | 当前 hitstop=0；若开启，帧音效/命中音效若在 `stepDungeon` 里播放会在 return 前（`:1913-2010`）；动画 `pMotionMs`/`m.stateMs` 在冻结段（玩家渲染 `drawPaperdoll` 用 `pMotionMs`；怪物 `animClock=stateMs`）→ 冻结时停帧正确 | N/A（现无音效） | P2 | CF-01/CF-15 启用后一并验收 | 单测 |

## 4. 关键数值对照（PC 静态 vs web 现值）

| 量 | PC 证据 | 值 | web（profile） | 评级 |
|---|---|---|---|---|
| 受击硬直（reaction damage/down） | `sub_5062F0`：`delay=trunc(s×0.01×333)`，s=v2[4] | v2[4] 未知；工具默认 60 → **199ms** | 199ms（`hitStopRaw=60`（uncertain）；`hitstopScaleMs=333`） | [IDA 公式]、[provisional 输入] |
| reaction1 初速 | `sub_5062F0` reaction1 | 800 px/s（accel −4020，约 79.6px） | 800（`knockbackHeavy`） | [IDA] 有、[实测] 无 |
| reaction2 初速 | reaction2 | 400 px/s（accel −2010，约 39.8px） | 400（`knockbackDefault`） | [IDA] 有、[实测] 无 |
| 玩家受击 | 公式未定位（t1） | — | 199ms 硬直、400 px/s 击退、−2010、无敌 650ms | [provisional] |
| 浮空初速 | `[lift up]`（goblin 300） | ×scale 待校准 | `liftUpVz.scale=1.0`（provisional） | [待证] |
| 倒地 | downTicks Go 42 | 42 tick=700ms | 42、起身无敌 500ms（pve） | [provisional] |
| 顿帧 | 无证据 | — | `hitstop.ticks=0` | — |
| 震屏（`.skl [shake screen]`） | 2 值（强度/时长），196 文件 | 样例 2 200 / 3 300 / 3 500 | 解析 `shakeIntensity/shakeMs`；硬编码 6 处 240–560ms / 1.6–4.5 | [PVF数据未实证] |
| `.atk [hit wav]` | +352 wstring 命中特效音 | 3,027 次/2,997 文件 | 解析未消费（玩家/怪物命中） | [IDA 数据] / [待证 播放入口] |
| `.atk [hit info]` | +384 kind / +388 blood | 1,558 次 | 解析 kind/blood 未消费 | [IDA 数据] |
| `.ani` 帧 0x10 sound | PLAY SOUND | 1,102 次 | 解析 `frame.sound` 未播放 | [IDA] |
| 伤害数字 | 实测黄色「12」「暴击 94」「92 Exp」「伤害 5」红字 | — | 13/15px 米黄/金；`-N`；无 Exp/暴击字 | [实测] |

## 5. 第一批修复清单（建议按序实施；每一项都注明依赖的证据等级与验收）

### P0（不改任何「未实证」数值；全是「已解析未消费」或文案/渲染补齐）

| 序 | 修复 | 文件:行 | 理由/证据 | 验收 |
|---|---|---|---|---|
| 1 | **CF-12 命中音效**：玩家近战/技能/子弹命中播 `.atk [hit wav]`；玩家被击播怪物攻击 `.atk [hit wav]` | `dungeonEngine.ts:4870-4886`（近战命中）、`:4741-4765`（矩形技能）、`:4614-4627`（子弹）、`:5320-5338`（玩家受击）；`MeleeHitState`（`:805-822`）补 `hitWav`；`basicAttackHitParams`（`:2730-2744`）/`motionAttackHit`（`:2421-2427`）可携 atk；`pvfCatalog.ts:535-550`（已解析） | `[IDA]`+`[PVF数据]`：`.atk [hit wav]` 3,027 次；`audio.xml` 有映射；`pvfWorker.ts:1023-1055`/`audio.ts:95-110` 链路已通；仅缺调用 | 探针：命中时 `playSfxTag` 被调用一次且 tag=该 `.atk` 的 hitWav（如 goblin `STAFF_HIT`）；浏览器命中可听；标签缺失/未知时静默不崩 |
| 2 | **CF-27 近战/技能 hit spark** | `stepMeleeFrameHitFor` 命中后（`:4870-4886`）、`applyHitboxDamage` 命中后（`:4752-4758`）推 `aniVfxs`（`character/gunner/effect/animation/hiteffect/updefault.ani`，已预载 `:151-154`）；玩家位置/目标位置 `mob.x, mob.y, mob.z+24`、`maxLifeMs≈180` | `[IDA]` `.atk [hit info]` 类型/血效字段存在；PC 命中特效具体资源 `[待证]` → 先用现成资源，标 provisional | 探针：近战命中后 `aniVfxs` 新增 1 条；截图可见火花；单测不破坏既有 111 帧感知 |
| 3 | **CF-07 受击闪白/染色** | `drawAniAt` 增加 `tint?`（或 `renderMonster` 命中首帧叠加 additive 白 rect），`renderMonster`（`:6348-6373`）当 `m.state==='hit' && m.stateMs < flashMs` 时叠加；`glRenderer.drawSprite` 已支持顶点 RGBA tint（`:257-299`） | `[IDA 推断]` `vt[6] 0x4F5330` `E7DBE0(1.5,1.0, elapsed,200)`、`>0xC8` → 受击 200ms 染色/闪白 | 单测：受击后 `stateMs<200` 时叠加生效、之后恢复；截图命中首帧怪物变亮 |
| 4 | **CF-24/CF-25 连击 HUD** | `dungeonEngine.ts:6581-6590` 文案改 `${n} Hit Combo!`（PC 实测原文）；`:1872-1875` 上限 `min(100, …)`（去掉 99 截断）；「连击杀伤率」公式/评分阈值（`:1878-1890`）按 PC 实测（3 击→100%/SSS）重做或先数据化+告警 | `[实测]` part2 §4：f_0500「3 Hit Combo!」「100% 连击杀伤率 SSS 评分」；f_0350「0% 连击杀伤率 F 评分」；现实现 3 击=33%/B、99% 上限 | 探针：3 击正面单怪 → `100%`、`SSS`；初始 `0%`/`F`；浏览器截图 |
| 5 | **CF-20/CF-21 伤害数字文案** | 暴击 push `text:'暴击 '+dmg`（`:4999-5005` 附近，`crit` 分支）；玩家受击数字改红色/可配字面（`:5281`，样式 `floatingDmgStyle` 加 `hurt` kind） | `[实测]`「暴击 94」；红字「伤害 5」（来源未定 → 只改样式与「暴击」字样，字面留可配） | 截图：暴击显示「暴击 NN」；玩家受击数字红色；单测 style |

### P1（有 PVF 数据/实测线索，但语义或数值需再校准或扩样）

| 序 | 修复 | 文件:行 | 说明 |
|---|---|---|---|
| 6 | **CF-17 震屏接 `.skl [shake screen]`** | `pvfCatalog.ts:507-508,3309-3319`（已解析）；`dungeonEngine.ts:4074-4075,4207-4208,4300-4301,4343-4344,4432-4433,4548-4549`（硬编码）→ 按 `loadSkillCombatSpec` 的 `shakeMs/shakeIntensity` 取（无标签则保留硬编码并 warnOnce provisional） | `[PVF数据]` 196 文件；样例 2 200 / 3 300 / 3 500；`[IDA]` v8+752；语义（强度/时长）未实证 → 告警 + 可 profile 覆盖 |
| 7 | **CF-19 伤害数字醒目度** | `floatingDmgStyle`（`:844-871`）、`dmgTexts` 更新（`:1973-1977`） | `[实测]` 黄色数字「12」；现米黄、上浮小、无淡出；色调调亮、加描边（需确认 textAtlas 支持，`main.ts` 有双绘先例）、上浮/寿命按 PC 录屏校准（待量） |
| 8 | **CF-13/14/15 其它音效** | `mobParser.ts:104`（解析 damage/die/attack/appear sound）；`pvfFormat.ts:326-330`（frame.sound 已解析）；`drawAniAt` 轮询触发 | `[PVF数据]` `.mob/.chr` sound 字段 + `.ani` 0x10；与 CF-12 同一播放器 |
| 9 | **CF-22 Exp 浮字** | `dungeonEngine.ts:5078-5084`（击杀处）/结算路径 | `[实测]`「92 Exp」黄色；数据入口待查（协议是否下发经验） |

### P2/P3（待 PC 校准，不现在动）

- CF-01/02 顿帧：**无 PC 证据**；待 t4 逐帧录屏后再谈（当前 `hitstop.ticks=0` 正确）。
- CF-03/04/05/06 硬直/击退/浮空/倒地：已经按 t1 §5.2 静态公式实现；`hitStopRaw=60`、`liftUpVz.scale=1.0`、`downTicks=42`、`standUpInvincibleMs=500`、玩家 `knockbackDefault=400`/无敌 650 均为 provisional，等 t4 校准。
- CF-18 命中震屏、CF-29 残影：无证据，不实施。
- CF-10 血条文案、CF-11 异常视觉、CF-23 其他浮字、CF-26 连击计时：自造口径，保留。

## 6. 为什么「打击感没有」——体感归因（供 prioritization）

1. **无声**：命中/受击/攻击无任何音效（CF-12/13/15）。PC 数据里 `[hit wav]` 覆盖 2,997/3,570 `.atk`、`.mob` sound 字段 541/524/199/292 个、`.ani` 0x10 1,102 次，web 一套都没播。
2. **无火花**：近战/剑士技能命中没有 hit spark（只有枪手热武器子弹有），CF-27。
3. **无受击闪白**：怪物被打只有 damage 动画，没有 PC `vt[6]` 的 200ms 染色/闪白（CF-07）。
4. **数字不醒目/无名**：不像 PC 有「暴击 94」「92 Exp」红字「伤害 5」，web 只是 13px 米黄数字（CF-20/21/22）。
5. **HUD 与 PC 实测不符**：PC 3 击是「3 Hit Combo!」「100% 连击杀伤率 SSS 评分」，web 是「3 Combo」「33% 连击杀伤率 B 评分」（且 99% 上限）（CF-24/25）。
6. **顿帧/命中震屏无据**，但**技能震屏是硬编码**、`.skl [shake screen]` 解析未消费（CF-17）。

## 7. 证据与复现

- web 源码：见 §1 快照；（全部为只读 grep/读取）
- 数值复算：`%TEMP%\t136-probe.mts`（`node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs %TEMP%\t136-probe.mts`）→ 输出见 §1；
- PC 实测：`docs/verify/pc-observed-behavior-part2-2027-01-02.md` §0/§2/§4/§5/§6/§10（截图为 `analysis/capture-pc-obs2/**`；`s19-after-attack.png`、`s22-revive.png` 实测存在）；
- PC 逆向：`docs/reverse/motion-physics.md` §8.1（`hitstop` 未定位）、§5.2（sub_5062F0）；`docs/reverse/combat-skill-damage.md` §2.2（hit info/hit wav/shake screen）；`docs/reverse/monster-dungeon-ai.md` §3.3（atk 标签统计）、§vt[6]（受击闪白推断）；`docs/reverse/pvf-data-fields.md`（sound/`hit wav`/`shake screen`/`.ani` 0x10）；
- 既有条目：`docs/audit/pvf-semantics-evidence.md`（`skl.shake` unverified、`hitstop`）、`docs/compare/web-vs-pc.md`（HITSTOP-02/CAL-03）、`docs/impl/line-a-physics.md`（hitstop=0）、`docs/audit/self-audit-2.md:135`。

## 8. 限制（如实）

- 本审计**没有**新做 PC 实机录屏或 IDA 反编译；PC 证据全部来自已有 `[IDA]`/`[PVF数据]`/t123 `[实测]` 文档。因此：
  - 顿帧「是否存在」= `[待证]`（不臆造）；震屏 `.skl` 语义（强度/时长单位）= `[PVF数据未实证]`；命中特效资源路径 = `[待证]`；PC 播放入口（hit wav 的触发时机/次数）= `[待证]`；
  - 「伤害 5」红字来源未定（part2 §5 明确不下定论），CF-21 仅按「红色样式」建议、不改字面；
  - 伤害字体/字号/上浮速度未实测（只知颜色与文字）。
- web 端现状以只读源码为准，未在本任务运行游戏/测试（t136 为只读分析；`docs/verify/**` 可放补充证据，本次仅新增本文件）。
- 与 t132（音效证据 A）/t134（web 音效现状）/t135（技能表现）可能重叠：本文件只从「打击感」角度取证，音效资源/标签映射细节以 t132/t133 为准。
