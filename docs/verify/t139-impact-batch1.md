# t139：P0 打击感第一批（依赖 t137/t138，2027-01-02）

任务：t139（web-engineer-2，attempt `f196479e-6f68-4ebb-91da-0f54bb9b1f79`）。依据：t136 `docs/audit/combat-feel-gap-2027-01-02.md`（CF-01..30，t136 出具于 12:30，行号是 t137/t138 前快照）、t123 PC 实测 `docs/verify/pc-observed-behavior-part2-2027-01-02.md`（HUD「3 Hit Combo!」「100% 连击杀伤率 SSS 评分」、初始「0% 连击杀伤率 F 评分」、暴击「暴击 94」、红字「伤害 5」）、依赖 t137（音效）与 t138（技能表现）的已完成结果。

**结论先行**：本轮把 t136 的第一批 P0 里尚未覆盖的 4 项补齐——① **CF-27 命中火花补漏**（t138 只给剑士普攻加了 `common/hiteffect/animation/slashsmall1.ani`，枪手原有 `updefault.ani` 子弹命中；非剑士普攻 / 剑士冲刺·跳跃普攻 / 通用矩形技能 `applyHitboxDamage` 此前**无任何命中火花**，本轮补默认 `character/gunner/effect/animation/hiteffect/updefault.ani`，每怪每 tick 限 1）；② **CF-07 受击闪白**（此前 `renderMonster` 无任何受击叠色；本轮 `hit` 态 `stateMs < 200ms` 以 additive 白重绘同一帧 sprite，渐隐；`[IDA 推断]` 200ms 未校准，可经 `versionProfile.combat.monsterHitFlashMs` 覆盖）；③ **CF-24/CF-25 连击 HUD**（文案 `N Combo` → `N Hit Combo!`；`getTechHitRatePct` 上限 99 → 100；连击杀伤率/评分按 PC 实测两档做数据化样本表：0 击→0%/F、3 击→100%/SSS，其它连击数回退旧 web 公式 + warnOnce）；④ **CF-20/CF-21 伤害数字**（暴击文本加「暴击 」前缀 →「暴击 N」；玩家受击数字改红字 `isHurt`，文本仍 `-N`、来源逻辑不变）。**CF-17 技能震屏 t138 已完成**（6 处改 `applySkillShake` 消费 `.skl [shake screen]`），本轮**未重复实现**，仅回归锚点；**顿帧/命中震屏/残影/Exp 浮字/CF-19 数字醒目度按任务书不做/列第二批**。

---

## 1. 证据分级（先于实现）

| 项 | PC 证据 | 本轮用法 |
|---|---|---|
| 连击文案「3 Hit Combo!」 | `[实测]` t123 part2 §4 f_0500（原文含空格与感叹号） | 直接照抄 `N Hit Combo!` |
| 连击杀伤率/评分 | `[实测]` 仅两档：0 击「0% 连击杀伤率 F 评分」、3 击「100% 连击杀伤率 SSS 评分」（part2 §4 f_0350/f_0500） | 样本表驱动；**通用公式未证实 → 其它连击数回退旧 web 公式 + warnOnce**（不臆造通用公式） |
| 暴击数字「暴击 94」 | `[实测]` part2 §5 `s22-revive.png` | 暴击文本前缀「暴击 」；字号/颜色沿用既有（15px 金） |
| 玩家受击红字「伤害 5」 | `[实测]` 红字样式有据（part2 §5 f183–273，x≈480–620/y≈250–270）；**来源/是否扣 HP 未定**（t123 明确不下定论） | 只改**颜色**（`isHurt` → 红），文本仍 `-N`、来源不变；字面「伤害 N」不改 |
| 受击闪白 | `[IDA 推断]` vt[6] 0x4F5330 `sub_E7DBE0(1.5,1.0,elapsed,200)`、`>0xC8`；`[实测]` 未观测（待补） | 仅 `hit` 态、200ms 窗口、峰值 alpha 0.6、线性衰减；**全部标 provisional/待证**、可配置 |
| 近战/技能命中火花资源 | `[IDA]` `.atk [hit info]` 命中类型（+384）、血效（+388）存在；**命中特效动画资源未定位** | 默认用已预载的 `updefault.ani`（t136 §5 建议）；剑士普攻沿用 t138 `slashsmall1`；不重复 |
| 顿帧 / 命中震屏 / 残影 | `[IDA]` 未定位（t136 明确「无证据」） | **不做**；`hitstop.ticks` 保持 0（`DEFAULT_PHYSICS_PROFILE`），不臆造 |

---

## 2. 改动清单（产品源码仅 `dungeonEngine.ts`；未改 `glRenderer.ts`——`drawSprite` 已支持 RGBA tint + `BlendMode.Additive`，本轮以 additive 重绘实现闪白）

| CF 项 | 改动 | 文件:行（当前） |
|---|---|---|
| **CF-27 命中火花补漏** | 新增 `hitFxTickMobs`（每 tick 清空）+ `spawnDefaultHitFx(mob)`（每怪每 tick 限 1）；`applyHitboxDamage` 命中的怪物：`hitAni` 非空 → t138 专属特效；`hitAni` 为 `undefined`（通用矩形技能）→ 默认 `updefault.ani`；`hitAni === null` 显式不追加（保留 t138 语义）；`stepMeleeFrameHitFor`：剑士普攻三段（`t138Covered`）仍用 `NORMAL_ATTACK_HIT_FX[0]`=slashsmall1，其余（非剑士普攻 / 剑士冲刺·跳跃普攻 / 帧级技能）→ 默认火花。**不改伤害/判定**；命中音效仍走 t137（`.atk [hit wav]`），`spawnHitFxAt` 不播音效 | `hitFxTickMobs` L1147；`spawnDefaultHitFx` L1158；每 tick 清空 L2081；`applyHitboxDamage` 命中分支 L5113-5114（`if (hitAni) … else if (hitAni !== null) this.spawnDefaultHitFx(mob)`）；`stepMeleeFrameHitFor` L5295-5301（`t138Covered` → slashsmall1，否则默认）；`T139_DEFAULT_HIT_FX_ANI` L1000 |
| **CF-07 受击闪白** | 新增纯函数 `monsterHitFlashAlpha(state, stateMs, flashMs=200)`（仅 `hit` 态、线性衰减、峰值 0.6）；`monsterHitFlashMs()` 读 `versionProfile.combat.monsterHitFlashMs`（缺省 200）；`renderMonster`：`flashA > 0` 时用**同一帧 sprite** additive 白重绘（同几何/翻转/旋转；`res` 不可用时退回矩形叠加），位于冰冻蓝/眩晕星/感电条之前、互不影响。未改 `drawAniAt`（`pvfCatalog.ts` 不在写范围） | `MONSTER_HIT_FLASH_MS_DEFAULT` L989；`monsterHitFlashAlpha` L991；`monsterHitFlashMs` L1153；`renderMonster` L6818（`monsterHitFlashAlpha(m.state, m.stateMs, this.monsterHitFlashMs())`）、additive 重绘 L6842/L6851、矩形回退 L6858；原冰冻蓝 L6865 / 眩晕星 L6868 / 感电条 L6870 保留未动 |
| **CF-24 连击文案** | `comboHudText(n)` → `` `${n} Hit Combo!` ``；HUD 渲染处调用 | `comboHudText` L920；HUD L7070 |
| **CF-25 连击杀伤率/评分** | `resolveComboKillRatePct`：`COMBO_KILL_RATE_SAMPLES` = `[{0,0},{3,100}]` 命中 → `pc-sample`；否则回退旧 web 公式（`bonusTechHits×100/totalHitsDealt`，上限 `clamp 0..100`，**去掉 99 截断**）；`resolveLiveRankIdx`：0 击 → F(8)，3 击且 100% → SSS(0)（`pc-sample`）；其它情形旧 web 评分式（`kill×360+maxCombo×165+pct×36−hitTaken×110` 阈值 6200/4600/3400/2400/1600/1000/550/220）→ `legacy-fallback`；`getLiveRankIdx` 在回退分支 `warnOnce('t139:combo-killrate-fallback', …)`；`getTechHitRatePct`/`getLiveRankIdx` 改为调用上述纯函数 | 纯函数 L934/L939/L955；`getTechHitRatePct` L2032；`getLiveRankIdx` L2041 |
| **CF-20 暴击文案** | `damageSingleMonster` 伤害数字：`text: crit ? \`暴击 ${dmg}\` : String(dmg)`（PC 实测「暴击 94」/普通「12」）；`crit` 字段与样式不变 | L5430 |
| **CF-21 玩家受击红字** | `FloatingDmgText.isHurt?` + `floatingDmgStyle` 顶部 `if (dt.isHurt) return {size:13,r:1.0,g:0.25,b:0.22}`（不收 `kind` 类型字符串，t121 的 gold/item/heal/crit/damage 断言不变）；玩家受击 push 加 `isHurt: true`，文本仍 `` `-${rawMobDmg}` `` | `isHurt` 路由 L891；字段 L870-871；push L5717 |
| CF-17 震屏 | t138 已完成（`applySkillShake` 消费 `.skl [shake screen]`），**本轮未改** | 回归锚点：L5148 `applySkillShake`、L4426/L4559/L4652/L4695/L4784/L4900 六处调用 |

**不做/未改**（按任务书）：顿帧（`hitstop.ticks` 保持 0）、命中震屏、残影/轨迹、硬直/击退/浮空数值、血条文案/异常视觉/连击计时、CF-19 伤害数字醒目度（色调/描边/上浮/寿命——范围大列第二批）、CF-22 Exp 浮字（数据入口待查）。

---

## 3. 与既有代码/测试的关系

- **t138 命中特效不重复**：剑士普攻三段仍只推 `common/hiteffect/animation/slashsmall1.ani`；枪手子弹原有 `updefault.ani`（`stepProjectiles` 内）未动。新增默认火花只在「此前无火花」的三处路径。
- **`applyHitboxDamage` 六处 t138 专属技能调用**（`pres?.hitAni` / 通用分支 `pres?.hitAni`）走 `hitAni` 分支，不叠默认火花；其余通用矩形调用（冲刺/跳跃普攻矩形、帧级技能、卫星光束、Gatling/BBQ/踏射溅射、拔击、激光、量子爆弹、斯特尔、毒刺、extruder 等）走默认火花。
- **`T88-RENDER` 既有 harness**：其 `res` 为 `{}`（无 `getCachedAni`）→ `renderMonster` 闪白对 `res` 做防御式读取（无方法则退回矩形叠加），t88 6/6 通过，未改既有测试。
- **t121 样式锚点**：`floatingDmgStyle` 缺省分支的旧三色三元组保持唯一出现（原断言未改、通过）；gold/item/heal/crit/damage 全量样式值不变。
- **t137 音效锚点**：`hitWav`、怪物五声、`.ani` 帧 sound 逐帧、玩家事件、BGM 选择均未改；`aniVfxs` 帧 sound 循环对新增命中火花同样生效（`.ani` 无 sound 帧时不播，不重复音效）。

---

## 4. 测试与门禁

新增 `web-client/tests/battle/t139ImpactBatch1.test.ts`（**11 项，11/11**）：
1. `T139-COMBO-HUD-PURE`：`comboHudText`（`3 Hit Combo!` 等）、0→0% / 3→100%（`pc-sample`）、回退分支上限 100（`legacy-fallback`）、0→F(8)、3→SSS(0)、源码锚点（去注释后无 `Math.min(99`）。
2. `T139-FLASH-PURE`：200ms、峰值 0.6、半衰、199ms>0、200ms=0、非 hit 态全 0、`flashMs` 可配、additive 白叠绘锚点、冰冻蓝/眩晕星/感电条保留。
3. `T139-DMGSTYLE-PURE`：`isHurt` 红字、旧 5 种样式不变、暴击前缀锚点、受击文本 `-N`+`isHurt` 锚点。
4. `T139-HITSPARK-OTHER-JOB`（**真实引擎**）：job4 圣职者近战普攻命中 → `updefault.ani` 推入 `aniVfxs`、不误用 slashsmall1。
5. `T139-HITSPARK-SWORD-NODUP`（真实引擎）：job0 剑士普攻仍只 slashsmall1、不叠 `updefault`（无双火花）。
6. `T139-HITSPARK-RECT`（真实引擎）：通用矩形技能命中 → 1 个默认火花；同 tick 同怪再命中不新增；清 tick 后可再推；显式 `hitAni` 用该特效不叠默认；`hitAni=null` 不追加。
7. `T139-HITFLASH-RENDER`（真实 `renderMonster` + stub 渲染器）：hit@0 additive 白 alpha≈0.6；hit@100ms 半衰；hit@200ms 不闪；stay/move/attack/down/dead 不闪；hit+冻结时冰冻蓝仍绘制且闪白仍叠。
8. `T139-CRIT-TEXT`（真实引擎，`Math.random` 固定）：暴击文本 `/^暴击 \d+$/`；普通伤害 `/^\d+$/`。
9. `T139-HURT-RED`（真实引擎，怪物真实攻击命中玩家）：伤害数字带 `isHurt`、文本 `/^-\d+$/`、样式红。
10. `T139-COMBO-ENGINE`（真实引擎 3 次命中）：`comboCount=3`、`totalHitsDealt=3`、杀伤率 100%、SSS；初始 0%/F；`hitstop.ticks` 仍 0。
11. `T139-T138-ANCHORS`：`applySkillShake` 与 6 处调用（#71 两处/#45/#40/#75 + 激光按 `act.skillId`）、`t138Covered`/`NORMAL_ATTACK_HIT_FX[0]` 保留。

全量回归（最终代码，cwd=web-client）：
- `npx tsc --noEmit` → exit 0
- `tests/battle/*.test.ts` → **225/225**（t138 后 214 + t139 11）
- `tests/data-pvf/*.test.ts` → **197/197**
- `tests/physics` 52/52、`tests/acceptance` 41/41、`tests-protocol` 72/72、`tests-protocol-ui` 32/32、`tests-integration` 11/11
- `tests/baseline` 13/14（`dist-consistency` 预期失败：tracked dist 未重建，仍为 captain 10:48:48 的 `index-B5s1MVga.js` 783,105 B / `index.html` 5,057 B；本轮临时构建 `npm run build -- --outDir %TEMP%\t139-dist-out` exit 0，产物 `index-DwBK-UXu.js` 798,900 B / `pvfWorker-CjVZ-gCL.js` 91,642 B / css 5,040 B，构建后已删；tracked dist mtime 前后均 10:48:48）
- 门禁（仓库根）：`scan-unverified-semantics` exit 0，summary `{blockers:0,warnings:0,infos:50,consumedSemantics:108,fallbacks:132,fallbackConsumed:40,codeMagic:929,commentMagic:477,ignoredHits:483}`，coverage 78/14/64（本轮未新增 src 文件，纯函数放 `dungeonEngine.ts` 内导出）；`--strict` exit 0；`scan-behavior-drift` exit 0 `{0,0,0,models:4}`；`--strict` exit 0；`--demo t48` exit 2。证据 `docs/verify/t139-gate.json`、`t139-behavior-drift.json`。

---

## 5. 遗留（如实）

1. **数值均为 provisional/待证**：
   - 连击杀伤率/评分只有 PC 两档样本（0 击 F、3 击 SSS）；其它连击数回退旧 web 自造公式 + 告警，通用公式未证实。`getLiveRankIdx` 的 `pc-sample` 判定只覆盖「0 击初始」与「3 击且 100%」两情形；3 击之后（如 4 击）仍回退旧公式——**可能出现「3 击 SSS、4 击掉档」的非单调现象**（PC 未观测 4 击 HUD），需更多 PC 样本校准（建议 captain 补录 2/4/5/10 击与多怪场景）。
   - 受击闪白 200ms/峰值 0.6/线性衰减来自 `[IDA 推断]`，未动态实测；`versionProfile.combat.monsterHitFlashMs` 可覆盖但未接入 `types.ts` 的版本档案字段（当前通过 `as unknown as` 读，属显式可选覆盖）。
   - 命中火花用 `updefault.ani`（枪手风格）作中性默认；PC 命中特效资源未定位（t136 CF-27 标 [待证]）。
   - 暴击「暴击 N」字号/颜色未按 PC 样本量；红字 RGB (1.0,0.25,0.22)/13px 为近似；「伤害 N」字面来源未定未改。
2. **未做（第二批/范围外）**：CF-19 伤害数字醒目度（更亮黄/描边/上浮/寿命）、CF-22 Exp 浮字、CF-23 其它浮字、CF-10 血条文案、CF-11 异常视觉、CF-26 连击计时；命中震屏/残影无证据不做；顿帧保持禁用。
3. **未浏览器实测**：本轮无浏览器/截图验收（渲染路径用 stub 渲染器断言 additive 白矩形参数，非真实 WebGL 像素）；需 /webplay/ 实看确认火花/闪白/红字/HUD。
4. **`getTechHitRatePct` 的 100% 仅对 3 击样本**；其它连击数走回退公式可达 100%（bonusTechHits=totalHitsDealt 时），但显示是否与 PC 一致未知。
5. **`T88-RENDER` 兼容处理**：闪白叠绘对 `res` 做防御（无 `getCachedAni` 退回矩形），真实启动路径 `res` 为 `ResourceManager` 实例走 sprite 路径；此防御属测试 harness 兼容，不影响生产行为。
6. **tracked dist 未重建**（captain 统一）；`tests/baseline` 13/14 预期。

---

## 6. 复审记录

（待 reviewer 复审后追加。）
