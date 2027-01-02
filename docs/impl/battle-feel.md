# 战斗体验修复（t49，引擎侧）：攻速/动作时序、判定帧、怪物攻击与受击反馈、出生点与 hurtbox

> 范围：t49（引擎侧，web-engineer-1）。数据侧（t48：`.mob`/`.chr`/`.ani`/`.map`/`.atk` 解析与纯函数）由 web-engineer-2 交付，
> 见 `docs/impl/line-b-data-ai.md` §11。本文登记 t49 的决策、公式、单位口径、provisional 清单与未覆盖项。
> 改文件：`web-client/src/data/battleTiming.ts`（新，纯函数）、`web-client/src/dungeonEngine.ts`、`web-client/src/main.ts`、
> `web-client/tests/battle/battle-feel.test.ts`（新）、`web-client/dist/**`（build 重写）、`docs/impl/line-a-physics.md` §14（追加）、本文。
> 未改：`src/data-pvf/**`、`pvfCatalog.ts`、`pvfFormat.ts`、`a12Client.ts`、`input.ts`、`tests/acceptance/**`、`scripts/acceptance/**`、Go/wasm。

## 1. 用户实机反馈 → 根因 → 修复对照

| 实机反馈 | 根因（captain 核对 + 本线复核） | t49 修复 |
|---|---|---|
| 打怪判定不对（攻击打空/背对也中） | 普攻动作与 `.ani` 脱节：`maxHoldMs` 写死 240/310/320，而 `.ani` 总时长 600/650/550ms（剑士 attack1/2/3）、200/500/100ms（枪手非哨兵）；冲刺/跳跃普攻 `applyHitboxDamage` 一次性矩形；attack1/2 无 0x0F 帧框走 profile fallback | 动作时长改 `.ani` 非哨兵总时长；`phaseMs`/`pMotionMs` 按攻速缩放累加，`sampleFrameBoxes` 帧时点与 `.ani` 同步；冲刺（剑士 7 框/枪手 8 框）与跳跃（剑士 1 框）改帧级 0x0F 判定（走 `.atk` 命中参数）；attack1/2 无 0x0F 保留 profile 帧框回退（provisional）；枪手 jumpattack 无 0x0F → 保留子弹路径（provisional） |
| 怪物攻击范围/朝向不对（背对也打到） | `mobAtkBox` 对称 `x=m.x-reach, w=reach*2`，不看 `facingLeft`；`y=m.y-34, h=68`、`d=mobHurtHeightDefault` 写死；`decideMonsterAction` 只传 `reach:{isRanged}`（未接 `.ani` 攻击框与 `.atk` hit info） | `mobAttackBoxAt` 单侧朝前（面左 `x=round(x)-reach`，面右 `x=round(x)`，`w=reach`）；Y 纵深/Z 高度用 t48 `resolveMobHurtDims`（`.mob width/depth → halfH`、height 76）；`reach` 传 `aniAttackReachPx(AniDef)` 与 `.atk [hit info].values`（`.mob [attack info]` 相对路径解析为完整 PVF 路径并预载） |
| 怪物位置不对（出生在怪位置/挤在边角） | `onDungeonRoom` 把 `.map` 点位 `clamp(minX+48..maxX-20, minY..maxY)`；`pvfSpots[si]` 把 `spawnIndex` 当数组下标（`spawnIndex` 是 `.map` 原始行号，无效行也占号） | 出生坐标用 `.map` 原坐标 mx/my（不 clamp，越出可走矩形仅告警 `t49mobout:`）；`pvfSpots.findIndex(p => (p.spawnIndex>>>0) === si)` 按行号匹配；`LiveMonster.fixed` 来自 `.map [fixed]`（**t55 纠正**：仅诊断字段，不再用于禁止移动；见 §13） |
| 怪物移动（乱追/追击速度不对） | 追击消费 `decision.dx/dy`（moveSpeed px/s × dt、Y×0.65），但 `[fixed]` 标记未接入；`monsterCapsOf` 缺 `depth/floatingHeight` | ~~`fixed` 怪丢弃 chase 位移（t49 错误推断）~~ → **t55 撤销**：所有怪按 `decision`/意图移动（`[fixed]` 约 99.4% 数据行带且与 `[normal]` 共存，语义未实证 → 不得据此禁止移动）；`monsterCapsOf` 补 `depth/floatingHeight`；移动经 walkRect clamp；t55 起移动按 thinkTerm/destinationChangeTerm 意图节拍（见 §13） |
| 玩家攻速不生效 | `main.onSelfStats` 只存 `selfMoveSpeed`；`DungeonPlayerContext` 无攻速字段；`stepActiveSkillAction` 无时钟缩放；`.skl [casting time]` 未消费 | `main` 存/传 `selfAttackSpeed/selfCastSpeed`；动作时钟按攻速缩放（`scaledStepMs`）；读条 `[casting time]` 按施放缩放后先读条再动作 |
| 判定盒/hurtbox 尺寸不对 | `mobHurtBox` 只读 `.mob width` 且 `halfW=max(22,width/2)`、固定 halfH=16；`playerHurtBox` 固定 22/16/92；`.mob depth`、`floatingHeight`、`.ani 0x0E`、`.chr width/depth` 未接 | `mobHurtBox/playerHurtBox` 改调 t48 `resolveMobHurtDims/resolvePlayerHurtDims` + `hurtBoxAt`（`.mob`/`.chr` width/depth、`.ani 0x0E` 候选、倒地高度 28、回退沿用 profile 并告警） |
| 命中仅扣血、没有受击反馈 | 怪物命中玩家只 `onModifyHpMp + invulnMs=650`，无硬直/击退/受击动作 | `pHitstunMs/pHurtVx/pHurtAccel` + `pMotion='damage1'`；硬直期间不响应技能/普攻/移动/跳跃/道具（仍推进垂直物理、击退、怪物 AI、相机）；沿用 `invulnMs=invuln.monsterHitMs(650)` |

## 2. 玩家攻速/施放：单位口径与缩放公式（provisional）

### 2.1 单位口径（与 t48 核对一致）
- `a12Client.ts` 的 `SelfCharStats.attackSpeed/castSpeed = getInt16(70|72, true) / 10`（`moveSpeed = getUint32(66)/10`）。
- 服务端 `JobStats.java:148-150`：`moveSpeed10=(int)(init[13]*10)`、`attackSpeed10=(int)(init[14]*10)&0xFFFF`、`castSpeed10=(int)(init[15]*10)&0xFFFF`（`init[]` 为 `.chr [initial value]` 原值）。故客户端 `/10` 还原出的就是 `.chr` 千分比原值（1000 = 100%）。
- A12 实测：`gunner.chr` move=820/attack=950/cast=800；`atfighter.chr` 880/950/700。与 `.mob [attack speed]` 的 `permilleBase=1000`（t3 §3.1，verified 仅限 `.mob`）**同口径假设**为 provisional（玩家侧 .chr/协议包单位无 EXE 实证）。
- `.chr` 的 `[attack speed]`/`[cast speed]` 与 `.mob` 一样是千分比；`0`/缺失/非法 → 回退 1000（scale=1）并告警，**不套用 A12 常数**，不做除零。

### 2.2 缩放公式（`web-client/src/data/battleTiming.ts`）
- `resolvePlayerSpeedScale(attr, kind)`：`scale = attr / 1000`（有效 attr>0）；否则 `{permille:1000, scale:1, fellBack:true, warnings:[...]}`。
- `scaledDurationMs(baseMs, scale, floor=1) = max(floor, round(baseMs / scale))`（攻速越高动作越短）。
- `scaledStepMs(dtMs, scale) = dtMs * scale`：每 tick 的**缩放后时钟**增量（`phaseMs`/`pMotionMs`/`chargeMs`/`tickAccumMs` 同乘一个 scale）。
- 一致性：动作基时长 B、时长目标 = B/scale；每 tick 时钟 +dt·scale，累计到 B 需 N = B/(dt·scale) tick ⇒ 墙钟 = B/scale。因此 `maxHoldMs` 存**基时长 B（未缩放）**，动作时钟按 scale 累加；`phaseMs` 与 `pMotionMs` 同步 → `sampleFrameBoxes` 的帧时点与 `.ani` 帧序一致（`timerStretch` 的整数 tick 舍入 ±1 tick 属正常）。
- **PC EXE 对玩家攻速/施放的精确消费点未定位** → 「÷scale」与「phaseMs/pMotionMs 同乘 scale」均 provisional。**t52（BF-R1-06）修正**：t49 只在缺失/回退时告警，有效攻速下 `warnings=[]`，与本节原「首次消费 warnOnce 输出」不一致；现 `resolvePlayerSpeedScale` 对**有效** attr 也输出 1 条规则告警（`[t52] 玩家 attack/cast speed = N‰ → scale=…（÷scale 为 provisional）`），引擎与测试消费者经 `warnOnce('t49:'+w, w)` 去重 → 每个方向只输出一次；缺失/非法仍走原回退告警（不重复）。

### 2.3 `main.ts` 接线
- 新字段 `selfAttackSpeed`、`selfCastSpeed`（初值 0 = 未收到属性包 → `resolvePlayerSpeedScale` 回退 1000 并告警一次）。
- `onSelfStats`：`if (st.attackSpeed > 0) this.selfAttackSpeed = st.attackSpeed`、`if (st.castSpeed > 0) this.selfCastSpeed = st.castSpeed`（不覆盖 valid 值；0/非法保持未收到状态）。
- `buildDungeonPlayerContext` 返回对象新增 `selfAttackSpeed: this.selfAttackSpeed`、`selfCastSpeed: this.selfCastSpeed`；`DungeonPlayerContext` 增可选字段 `selfAttackSpeed?/selfCastSpeed?`。

## 3. 动作时长：`.ani` 总时长（排除哨兵帧）

- `aniActionDurationMs(ani)`：累加帧 `delayMs`；**排除 `delayMs ≥ 5000` 的帧**（`ANI_HOLD_FRAME_SENTINEL_MS=5000`）。实测枪手：
  - `attack1.ani` 3 帧 delay 100,100,10000 → 非哨兵 200ms（`totalMs=10200`）；
  - `attack2.ani` 7 帧（含尾帧 10000）→ 非哨兵 500ms（`totalMs=10500`）；
  - `attack1shootdown.ani` 首尾各 10000 → 非哨兵 100ms（`totalMs=20100`）。
  10000ms 帧的语义（保持/循环等待输入/哨兵）**未实证**；直接计入会得到 10200/10500/20100ms 的荒谬动作时长，故排除并在此登记 provisional。
- 剑士/其它职业：`attack1=600`、`attack2=650`、`attack3=550`、`dashattack=630`、`jumpattack=300`（剑士）；`fighter 400/480/700`、`mage 550/740/800`、`priest attack1=410`、`thief attack1=560`（实测，无哨兵帧）。
- 全部哨兵帧/空帧 → `undefined` → 调用方回退。
- `resolveBasicAttackTiming({motion, ani, attackSpeed, weaponKey?, isGunner?})`：
  - 基时长 B = `aniActionDurationMs(ani)?.durationMs`；`.ani` 未就绪 → 回退 web 旧值（`BASIC_ATTACK_FALLBACK_MS`：attack1/2/3/attack1shootdown/jumpattack=240、dashattack=320、枪手手炮 attack1shootdown=310）并告警 provisional；
  - `attackScale = resolvePlayerSpeedScale(attackSpeed)`；`durationMs = scaledDurationMs(B, attackScale)`（诊断/测试用）；返回 `{durationMs, baseMs:B, attackScale, baseSource:'ani'|'fallback', sentinelMs, fellBack, warnings}`。
  - 引擎侧 `performNormalAttack` 把 `maxHoldMs = baseMs`、`actionScale = attackScale` 写入 `ActiveSkillAction`；**不再**写死 240/310/320。

### 3.1 普攻/冲刺/跳跃/技能各自的时序
| 动作 | 基时长来源 | 时钟缩放 | 判定 |
|---|---|---|---|
| 地面连段 attack1/2/3（剑士）| `.ani` 600/650/550ms | `actionScale`（attackSpeed） | `stepMeleeFrameHitFor` → `sampleFrameBoxes(ani.frames, pMotionMs)`（pMotionMs 已缩放）：attack3 帧 2/3 的 0x0F 框；attack1/2 无 0x0F → profile `playerAttack1/2Fallback`（帧 2..5，provisional） |
| 地面连段 attack1/2/attack1shootdown（枪手）| `.ani` 200/500/100ms | `actionScale`（attackSpeed） | 子弹路径（`stepProjectiles`），`launchPxPerSec`/`pushAside`/`reaction` 来自 `.atk`（t41/t46 已接） |
| 冲刺 dashattack | `.ani` 630ms（剑士）/720ms（枪手） | `actionScale` | `.ani` 有 0x0F（剑士 7 框/枪手 8 框）→ 帧级判定 `stepMeleeFrameHitFor`（`pMotion='dashattack'`，`animClock=pMotionMs`，`pDashing` 已在分支置 false）；命中参数 `resolveMotionAttackHit`（`.atk` 剑士 damage/30/40/30、枪手 down/150/0/100，实测回退表）；`.ani` 无框/未就绪 → 保留旧一次性矩形（provisional，不双重命中） |
| 跳跃 jumpattack（剑士）| `.ani` 300ms | `jumpAttack.actionScale`（独立 `jumpAttack` 状态，不建 `activeAction` 以保持空中可移动）；**t52（BF-R1-02）**：`remainMs` 改为按缩放时钟 `scaledStepMs(dtMs, actionScale)` 递减（原 dtMs 墙钟 → 850 攻速 300ms 清空、应 353ms；高攻速反被拖长） | `.ani` 有 0x0F（帧 2 框 `[13,-13,-11,88,26,167]`）→ 帧级判定（`.atk` down/180/10/270）；`pMotionMs` 按攻速缩放累加 |
| 跳跃 jumpattack（枪手）| `.ani` 100ms | 同上 | gunner `jumpattack.ani` 无 0x0F → **保留子弹路径**（旧参数：damage×1.15、knockback 16、launchVz 2.2、reaction damage 等，provisional 告警 `t49:jump:gunner-bullet`） |
| 技能（各 kind）| 读条 `.skl [casting time]`（ms）；动作阈值保留现有 phase 常量 | 读条：`castScale`（castSpeed）墙钟先递减 `castRemainMs`，期间冻结 phase；之后动作时钟 `actionScale`（有读条技能 = `castScale`，无读条 = `attackScale`） | 除 `melee`/`dash_attack`/`normal_shot` 外仍用矩形/子弹（`applyHitboxDamage`、`damageSingleMonster`）→ provisional |

- `resolveSkillActionTiming({castingTimeMs, level, maxLevel, attackSpeed, castSpeed})`：
  - `skillCastingBaseMs(values, level, maxLevel)`：1 值直接取；2 值按 `(level-1)/(maxLevel-1)` 线性插值；每级数组取 `[level-1]`（与 `resolveSkillSeriesValue` 同语义）；缺失/非法 → `undefined`。
  - 有读条（>0）：`castMs = scaledDurationMs(base, castScale)`、`castSource='skl'`、`actionScale = castScale`；
  - 无读条：`castMs=0`、`castSource='none'`、`actionScale = attackScale`。
- `stepActiveSkillAction` 首 tick 懒初始化：`act.actionScale === undefined` 时按 `act.skillId > 0` 查 `catalog.peekSkillCombatSpec(pctx.selfJob, skillId)`；**t52（BF-R1-04）**：`.skl` 经 worker 往返读取通常 >33ms，原「最多等 2 tick（33ms）超时按无读条」会让首击丢 `[casting time]` → 现等待延长到 **60 tick（约 1s 墙钟；等待期间冻结动作时钟，等同读条准备）**，等待期间主动 `loadSkillCombatSpec(...).catch(()=>{})`，超时才按无读条并告警 `t52:skill-spec-missing:`；并且 `preloadBasicAttackAtks`（`main.onDungeonRoom` 每次进房调用）追加预载 `pctx.quickSkills`/`allSkillSlots` 中已学技能的 `.skl` 战斗规格 → 常态首击不再等待。`act.castRemainMs = timing.castMs`；`act.phaseMs += step`、`this.pMotionMs += step` 以及 `chargeMs/tickAccumMs` 均用 `step = scaledStepMs(dtMs, actionScale)`。
- 读条规则（读条先于动作、读条期间不可行动、读条墙钟按 castSpeed ÷ scale）为 **provisional**（首次触发告警 `t49:cast-rule`）。
- **未覆盖/仍旧常量**：绝大多数技能的动作 `.ani` 总时长未逐个接入（仅普攻/冲刺/跳跃动作 + `.skl castingTimeMs` 读条 + 攻速/施放缩放已接）；各技能 phase 阈值（如 240/220/380/180/550/200/340/250/210/350/320 等）为基值，按攻速缩放但未改为对应 `.ani` 时长 → provisional，归后续（t20/新任务）。`normal_shot`/`dash_attack` 的 `skillId=0` 走无 `.skl` 路径（`actionScale=attackScale`）。

## 4. 判定帧（`.ani 0x0F` + `sampleFrameBoxes`）

- 地面/冲刺/跳跃共用 `stepMeleeFrameHitFor(melee, stem, animClock, pctx)`：
  - `animClock` 为已按攻速缩放的 `pMotionMs`（冲刺/跳跃 `pDashing=false`，不乘 1.55）；`sampleFrameBoxes(ani.frames, animClock)` 取当前帧 `attackBoxes`；
  - `aniReady=true` 且当前帧无框（attack3 帧 0/1/4..8、dashattack/jumpattack 非框帧）→ 不命中；
  - `aniReady=true` 且 `frameIdx 2..5` 且 `stem` 为 attack1/attack2 → `profile.lineA.hitboxes.playerAttack1/2Fallback`（provisional：attack1/2 `.ani` 无 0x0F 帧框，t2 §4 未定位）；
  - `aniReady=false`（首击异步窗口）→ 冲刺/跳跃用 `melee.fallbackBox`（旧一次性矩形局部框，provisional）；attack1/2 用 profile 回退；
  - `boxToWorld(lb, px, py, pz, dir)` → 3D AABB 与 `mobHurtBox(mob)` 相交；每目标每次攻击只命中一次（`melee.hitMobs`）；
  - **t52（X 普攻 Y 判定 / t50 未命中排查）**：`.ani` 帧框 Y 半深仅 13–16（jumpattack/attack3/fallback 32/2=16），叠加 `.mob depth→halfH=5` 后有效 `|dy| ≤ 18–21px`；旧版近战为 `py±42`（`applyHitboxDamage` 2D 矩形）→ 2.5D 站位下 X 普攻在上下错位 22–42px 时必然打空，是 t50 浏览器实测「X 普攻多次未命中」的根因（同批修复 BF-R1-03 连段窗口后自然连段也恢复）。修复：`stepMeleeFrameHitFor` 的命中判定对每只怪用 `meleeAttackYHalfDepth({boxHalfH, targetHalfH: mobHurtDims.halfH})` 重算 Y 半深（= `max(boxHalfH, 42+2-targetHalfH)`，attack1 fallback/0x0E 下 = 39 → 实际命中带 `|dy| ≤ 43`），`boxesOverlap(atkBoxY, mobBox)`；**X/Z 仍用 `.ani` 帧框几何（单侧朝向/boxToWorld 不变）**。`PLAYER_MELEE_VERTICAL_TOLERANCE_PX=42` 取自旧版近战 Y 半幅（web 现状，provisional，文档 §9 登记）。
  - 命中参数取 `melee`（伤害 `composeBasicAttackDamageTs`；`reaction/liftUpPxPerSec/damageBonus/pushAside` 来自 `.atk` 或显式回退）；`liftUpPxPerSec / tickHz` 传入 `damageSingleMonster`（与 t41 同式）。
- `resolveMotionAttackHit`（`battleTiming.ts`，纯函数）：`.atk` 就绪 → `[damage reaction]` 归一（非 down/none/damage except human 一律 damage）、`liftUp`、`damageBonus`（缺失→0）、`pushAside`、`source='atk'`；未就绪 → `MOTION_ATTACK_FALLBACKS`（实测值）+ 告警 provisional。
- `preloadBasicAttackAtks` 追加预载 `dashattack.atk`/`jumpattack.atk`（AT 版走 `atattackinfo`），关掉首次使用的回退窗口。
- 其它技能（laser/flamethrower/gatling/bbq/punisher/steyr/extruder/stinger/cannon/grenade 等）仍用 `applyHitboxDamage`/子弹固定矩形 → **保留并登记 provisional**。

## 5. 怪物攻击（reach 数据链 + 朝向单侧攻击盒 + 节奏）

- `decideMonsterAction` 输入 `reach: this.monsterReachInput(m)`（两处：`state==='attack'` 与 stay/move）：
  - `isRanged: m.def?.isRanged`；
  - `aniAttackReachPx`：`.mob [attack motion]` 的 `anis.attack`（`loadMonsterDef` 已 `readAnis` 缓存）经 `aniAttackReachPx(AniDef)` 取跨帧最大远端 px（如 botticelli bodyattack=120；未缓存 → undefined，首次触发 `readAnis` 不阻塞）；
  - `atkHitInfoValues`：`.mob [attack info]` 首个 `.atk` 的 `[hit info].values`；`.mob` 路径来自 `catalog.ensureMonsterIndex()`（`monster/monster.lst`），用 `resolveRelativePvfPath(mobPath, atkRel)` 得完整路径（如 `monster/goblin/attackinfo/attack1.atk`），出生时 `void catalog.loadPvfAtk(full)` 预载；未就绪 → undefined。
  - 回退链（`.ani 攻击框 → .atk hit info → profile.monster.reachPx → fallback 72/180`）由 t48 `resolveMonsterReach` 实现，引擎不重复。
- 节奏：`windupMs/totalMs/hitPoint/nextAiCooldownMs` 直接消费 `decideMonsterAction` 的 `decision.attack` 值。**t102（t95 §2.2/§3.5，用户「怪物攻击频次不对」）**：默认 `monster.attackSpeed.scalePolicy='divide'` → 动作时长/windup ÷ attackSpeedScale（goblin 400：520/0.4=1300ms、240/0.4=600ms；PVF 注释 1000=100% 调动画整体速度的语义依据；EXE 消费点未定位 → provisional）；旧 Web 不缩放基线（legacy 220/520）仅 profile 显式 opt-in。冷却：`.mob [cooltime][attackIndex]` 优先（原值 ms、不乘 jitter、不除 scale；`attackIndex` = `.act [SET ACTION][ATTACK] n`（t101 `attackActionAttackIndex`）或攻击动作序号 0；语义 [待证]）；无 `[cooltime]` 的旧式怪回退 `[attack delay]`：divide → attackDelay ÷ scale、**不乘 jitter（默认 1.0）**；仅 legacy opt-in 才 `attackDelay×(0.75+rand×0.35)`。命中时点仍为 `decision.attack?.hitPoint && !m.attackDidHit`；`nextState==='stay'` 时 `m.aiCooldownMs = decision.nextAiCooldownMs`（`cooldownSource` 诊断字段 = `'cooltime' | 'attackDelay'`）。
- **t102 怪物自造项去除（profile 可覆盖，`ch12.lineA.json`）**：出生初始冷却 `650+(i%4)*260` → `lineA.monsterCooldown.initialCooldownMs/initialCooldownStaggerMs`，默认 **0**（不施加初始冷却）；受击后 `max(aiCooldownMs, hit.delayMs)` → `lineA.monsterCooldown.hitCooldownMode` 默认 **`none`**（不额外抬 AI 冷却），显式 `'hit-delay'` 恢复旧行为。`lineA.playerCombo`（默认 `reattackThresholdMs=165`、`resetGraceMs=250`）覆盖玩家普攻可再攻击阈值（原 dungeonEngine 硬编码 165）与连段窗口容差（原 `COMBO_RESET_GRACE_MS`），`battleTiming.ts` 导出 `PLAYER_COMBO_REATTACK_THRESHOLD_MS=165`/`COMBO_RESET_GRACE_MS=250` 为默认。PC 初始冷却/受击时机/连段窗口均未定位（t95 §6），如实标 [待证]。
- 攻击盒：`mobAttackBoxAt({x:m.x, y:m.y, z:m.z, facingLeft:m.facingLeft, reach: decision.reachPx, halfDepth: mobDims.halfH, height: mobDims.height})`：
  - `x = facingLeft ? round(x) - reach : round(x)`，`w = reach`；`y = round(y) - halfH`，`h = 2×halfH`；`z = round(z)`，`d = height`；
  - `mobDims = resolveMobHurtDims(versionProfile, {width: m.def?.parsed?.width ?? m.def?.width, depth: m.def?.depth, floatingHeight: m.def?.floatingHeight}, {down:false})`（goblin 40/10 → halfH 5、height 76；缺失回退 16/76 并告警 `hurtdims:`）；
  - **t52（BF-R1-01）**：`halfDepth` 不再直接取 `mobDims.halfH`，而用 `monsterAttackBoxHalfDepth({mobHalfH: mobDims.halfH, playerHalfH: resolvePlayerHurtDims(...).halfH, verticalTolerancePx: PROVISIONAL_FALLBACKS['ext:monster.attack.verticalTolerancePx'].value})` = `max(mobHalfH, 容差 + 2 - 玩家 halfH)`。goblin(5)+玩家(5)+容差 28 → **25**（`|dy| ≤ 28` 时两盒 Y 必相交；旧 `halfDepth=5` 时 `|dy|∈[10,28]` 属「必出招必落空」死区）。**单侧朝向与 reach 链不改**；告警 `t52:mob-atk-y` 去重一次。
  - 保留接受验收锚点字面 `boxesOverlap(mobAtkBox, this.playerHurtBox())`。
  - 旧对称实现（`x=m.x-reach, y=m.y-34, w=reach*2, h=68`）已移除。
- **朝向（t88 复核，2027-01-02）**：`renderMonster` 的 `drawAniAt(..., flipX = !m.facingLeft, ...)` 为**正确实现、保留不改**。素材默认朝**左**（旧 dist `index-CceF_ZJN.js` 的 browser-qa t82 实测：`t82-atk1` 玩家在怪左→怪朝左、`t82-atk2` 玩家在怪右→怪朝右，两侧均面向玩家；真实 Goblin Attack1.ani 帧无 `flipH`，`drawAniAt` `effFlipX = flipX !== f.flipH`）。逻辑 `facingLeft = 玩家在左`（`dxToTarget < 0`）→ `flipX=false`（不翻转，朝左）；`facingLeft=false`（玩家在右）→ `flipX=true`（翻转，朝右）。t88 曾误改为 `m.facingLeft`（`monsterFlipX`），03:13 依 t82 实测暂停后已回退，净行为改动 0（临时 build 产物与 tracked dist 字节一致）。详见 `docs/verify/line-a/t88-monster-facing.md`。
- **攻击动作/动画时钟（t88 核对；t102 更新）**：有 `.mob [attack motion]` → `anis.attack`（goblin Attack1.ani 5 帧 80/80/80/80/200=520ms、loop=false、帧3 0x0F、windup 240；t102 默认 divide → 1300/600）；**无 `[attack motion]` 的怪**（t101 已回填 `[attack action]` 的 `.act [BASE ANI]` → `attackActionAnis`）→ t102 起 `monsterAttackAniInput` 改取 `attackActionAnis[0]` 作攻击动画时序（botticelli/chiefmong 的 `.ani` 解析失败 → 该路径 undefined → 仍回退 220/520 provisional；foreman 等可解析 `.act` 怪用真实帧时序）；仅当无 attack motion 且无 action base 时维持旧 `stay` 回退说明。`.act [BEHAVIOR][CASTING] ms` 不作时长来源（单位/语义 [待证]，t95 §6#4）。`stepMonsters` `m.stateMs += dtMs` → `decide` `stateMs: m.stateMs - dtMs`（`elapsed = m.stateMs`）→ `nextStateMs` 回写；`animClock = m.stateMs`（freezeMs>0→0）；≥totalMs 同 tick 转 stay 且 `stateMs=0`（切回 stay.ani，不出现 Attack1 取模回绕帧）。`attack` 状态 `facingLeft: s.facingLeft` 固定不转向（玩家绕后不转身；PC 面向切换规则未定位、未实证）；hit→damage、dead/down→down 动画同一 flipX。
- 怪物 AI `[fixed]`（**t55 纠正，原 t49「不追击」推断作废**）：`LiveMonster.fixed = spotDef?.isFixed === true || (spotDef?.tags ?? []).includes('fixed')` 仅保留为诊断字段；`[fixed]` 约 99.4% `.map [monster]` 数据行带（16,219/16,222）且常与 `[normal]` 共存（16,000+），t3 §10 U7 明确语义未实证 → **不得据此禁止移动**。t55 起所有怪（含 fixed）均参与移动/追击；仅在 fixed 怪实际移动时输出一次说明性告警 `t55:fixed-not-immobile:<monsterId>`。
- 移动：所有怪消费意图节拍（§13 B）：thinkTerm 到期重评「追/停」意图、destinationChangeTerm 到期重选目的地（=玩家位置快照），朝目的地用 `monsterChaseStep`（阈值 moveStopDx 12 / moveStopDy 6、Y×0.65 与 t48 decide move 分支同源；`[move speed] px/s × dt`）并 clamp 到 walkRect（`wr.x+18..wr.x+wr.w-18`、`wr.y+8..wr.y+wr.h-8`）。当本 tick `decision.action==='move'` 或意图 `aiChasing` 为真时移动；`attack` 优先。

## 6. 出生点与 `spawnIndex`

- `onDungeonRoom` 怪物出生：`x = mx, y = my`（**`.map` 原坐标**，不再 `clamp(minX+48..maxX-20, minY..maxY)`）；`mx/my` 越出 `walkRects[0]` → 仅告警 `t49mobout:<objId>`（provisional：不篡改 `.map` 数据）；`z=0`。
- `pvfSpots` 匹配：`const bySpawn = pvfSpots.findIndex(p => (p.spawnIndex>>>0) === si)`；`usedSpot` 记录 `spawnIndex`（不再记录数组下标）；回退匹配改按 `p.spawnIndex` 查；唯一例外 `sample/mapsample.map`（34 行、6 有效、spawnIndex=[0,1,2,3,5,6]）也由该 find 正确覆盖。
- 预载：出生时 `mobAtkPaths[i]` 存 `.mob [attack info]` 解析后的完整 `.atk` 路径到 `LiveMonster.attackAtkPath`。

## 7. 受击盒（hurtbox）

- `mobHurtBox(mob)` → `resolveMobHurtDims(versionProfile, {width: mob.def?.parsed?.width ?? mob.def?.width, depth: mob.def?.depth, floatingHeight: mob.def?.floatingHeight}, {down: mob.state==='down', aniDamageBoxes: down? undefined : damageBoxHurtDimsFromAni(getCachedAni(mob.def?.anis.attack))})` → `hurtBoxAt(mob.x, mob.y, mob.z, dims)`。告警去重 `hurtdims:<msg>`。
  - 数据：goblin 40/10 **无 0x0E 时** halfW 22、halfH 5、height 76；**t52（BF-R1-07）**：运行时 `loadMonsterDef` 必载 `anis.attack`，故 goblin 站立时 `mobHurtBox` 走 `.ani 0x0E` 分支 → 实测 `monster/goblin/animation_goblin2/attack1.ani`（5 帧 520ms，damageBoxes 跨帧极值 halfW=max(|x|,|x+w|)=42、halfH=max(h/2)=5、height=max(d)=66）→ **运行时为 42/5/66**（provisional，`ext:mob.hurt.aniDamageBoxes`）；倒地不传 0x0E → height 28；botticelli 缺 width → 回退 22/16/76（带 `.ani 0x0E` 时 35/10/73，provisional）。测试 `T52-HURT-0x0E` 覆盖 0x0E 分支。
  - `.ani 0x0E`（攻击动作 `.ani` 的 `damageBoxes`，`damageBoxHurtDimsFromAni`：halfW=max(|x|,|x+w|)、halfH=max(h/2)、height=max(d)）→ 采用即 provisional（`ext:mob.hurt.aniDamageBoxes`，t48 已登记）；`floatingHeight` 只回传不参与尺寸（渲染偏移仍在 `renderMonster` 的 `drawY` 使用）。
- `playerHurtBox()` → `resolvePlayerHurtDims(versionProfile, this.pChrDims)` → `hurtBoxAt(this.px, this.py, this.pz, dims)`；`pChrDims` 在 `stepDungeon` 每 tick 从 `catalog.jobs.get(pctx.selfJob)` 刷新 `{width, depth}`（`.chr [width]` 40/10 → halfW 20、halfH 5、height 92；缺失 `catalog.jobs` 或 `.chr` 尺寸 → 回退 22/16/92 并告警 `phurtdims:`）。告警去重。
- `.mob depth → halfH` 与 `.chr depth → halfH` 的语义未实证 → 采用即 provisional（t48：`ext:mob.hurt.depthAdopted`/`ext:player.hurt.depthAdopted`）。

## 8. 玩家受击反馈（provisional）

- 触发：怪物攻击命中（`invulnMs<=0` 且 `mobAtkBox` 与 `playerHurtBox()` 相交）后，除扣血外：
  - `pHit = computeHitReaction(profile, {reactionClass: reactionClass('damage'), hitStopRaw: lineA.hitStopRaw.value, hitRecovery: pctx.selfHitRecovery ?? lineA.fallbacks.hitRecoveryMs, mode:'pve'})`（复用受击物理公式，warnings 去重 `phitwarn:`）；
  - `fb = resolvePlayerHurtFeedback({damage: rawMobDmg, hitstunMs: pHit.delayMs>0 ? pHit.delayMs : lineA.fallbacks.hitstunAfterHitMs, knockbackPxPerSec: profile.hit.knockbackDefault}, {knockbackDecelPerMs: profile.hit.knockbackDecelPerMs})`：
    - `hitstunMs = clamp(round(hitstunMs), 0, 2000)`；`knockbackMs = hitstunMs`；
    - `knockbackAccel = trunc(decel × speed / hitstunMs)`（默认 decel=1000、speed=400、delay=199 → 2010 px/s²），与受击公式 `-1000×speed/delay` 同式取整；
    - `provisional: true` + 告警（`t49:` 去重）。
  - 方向：怪物→玩家，`away = px >= m.x ? 1 : -1`；`pHurtVx = away × knockbackDefault(400)`、`pHurtAccel = -away × fb.knockbackAccel`；
  - 状态：`pHitstunMs = fb.hitstunMs`、`pMotion='damage1'`、`pMotionMs=0`、`activeAction=null`、`jumpAttack=null`、`pDashing=false`、`recoilVx=0`、`comboStep=0`；`invulnMs = profile.lineA.invuln.monsterHitMs`（650，沿用）保持不变；`pMotion='damage1'` 同时 `ensurePaperdollMotion(rig,'damage1')` 预热（preloadCombatMotions 已含 damage1/damage2/down）；告警 `t49:hurt-anim`（受击动作固定 damage1，未按受击类型区分，provisional）。
  - 致死（`nextHp<=0`）：`pAlive=false`、`activeAction=null`、受击状态清零、`sendDieCharacter`（不再进入硬直）。
- `stepDungeon` 硬直分支（`pHitstunMs>0`，位于 `!pAlive` 之后、`recoilVx` 之前）：
  - 递减 `pHitstunMs`；仍走垂直物理（半隐式 Euler，避免空中被击卡住）；
  - 击退：`moveWithinRoom(pHurtVx × dtSec, 0)` + `integrateKnockbackVx(pHurtVx, pHurtAccel, dtSec)`（线性减速到 0）；结束时速度/加速度清零、`pMotion='stay'`、`pMotionMs=0`；
  - **跳过**：消耗品、跳跃、技能热键、X 键普攻、`stepActiveSkillAction`、移动/朝向输入（硬直期间不能行动）；**仍执行**：`stepMonsters`（怪物 AI/物理/命中）、`updateCamera`。
  - `invulnMs`（650）与 `pHitstunMs`（~199）独立；无敌窗内的后续怪物命中因 `invulnMs<=0` 不成立而不触发（t41 不变）。
- 单位/公式未实证：玩家被击退初速/硬直/减速度的 PC 公式未定位（`hit.knockbackDefault=400` 为 t1 静态实证的 Go 默认击退常量；`hitStopRaw=60` 为 provisional 工具默认 → delay=199ms）。`resolvePlayerHurtFeedback` 为纯函数，可单测（`T49-HURT-FEEDBACK`）。

## 9. provisional 登记（t49 新增/沿用）

| 项 | 取值/口径 | 状态 | 告警键/登记 |
|---|---|---|---|
| 玩家攻速/施放单位 | `.chr` 千分比 1000=100%（与 .mob 同口径假设） | provisional（.mob 侧 verified） | `t49:<resolvePlayerSpeedScale 文案>` |
| 玩家攻速/施放消费 | scale=attr/1000；时长 ÷scale；phaseMs/pMotionMs 同乘 scale | provisional（PC EXE 未定位） | `t49:` 前缀 |
| 攻速/施放缺失 | 回退 1000（scale=1），不套 A12 常数 | provisional | 含「缺失/非法」文案 |
| `.ani` 哨兵帧 | delay ≥ 5000ms 排除（枪手 10000ms 保持帧） | provisional（语义未实证） | 由 `aniActionDurationMs` 排除，无单独告警；文档登记 |
| 普攻动作回退 | `.ani` 未就绪 → 240/310/320（web 旧值） | provisional | `t49:普攻动作 ... 回退` |
| 冲刺/跳跃 `.atk` 回退 | `MOTION_ATTACK_FALLBACKS`（实测 .atk 值） | provisional | `t49:... .atk 未就绪` |
| 技能读条规则 | `[casting time]` 先读条、读条期间冻结动作、读条 ÷castScale | provisional | `t49:cast-rule` |
| 技能动作阈值 | 保留 phase 常量（按攻速缩放但未逐个接 `.ani` 总时长） | provisional（未覆盖项） | 文档登记 |
| 枪手 jumpattack | `.ani` 无 0x0F → 保留子弹路径（旧参数） | provisional | `t49:jump:gunner-bullet` |
| 技能矩形判定 | `applyHitboxDamage`/子弹固定矩形（非帧级） | provisional | 文档登记 |
| `.map [fixed]` 语义 | **t55 纠正**：语义未实证（t3 U7），约 99.4% 数据行带 `[fixed]` 且与 `[normal]` 共存 → **不再解释为「不移动/不追击」**（t49 错误推断撤销）；仅诊断字段，所有怪默认可移动 | 已撤销错误推断 | `t55:fixed-not-immobile:<monsterId>`（说明性，仅 fixed 怪移动时一次） |
| 出生点越界 | `.map` 原坐标保留，不 clamp，仅告警 | provisional | `t49mobout:<objId>` |
| `spawnIndex` 匹配 | 按 `.map` 行号 find（不再数组下标） | 与 Java `monsterLine` 对齐（t48） | — |
| `.mob/.chr depth → halfH` | depth/2（goblin 5、gunner 5） | provisional（t48） | `t49: ... depth=` |
| `.ani 0x0E` 受击框 | 用作 hurtbox halfW/halfH/height | provisional（t48） | `t49:采用 .ani 0x0E` |
| 玩家受击硬直/击退/动作 | delay=hitStopRaw 公式（199ms）、初速 400 px/s、accel=trunc(1000×400/199)=2010、动作固定 damage1 | provisional | `t49:玩家受击反馈...` / `t49:hurt-anim` |
| 怪物攻击盒 Y/Z | **t52（BF-R1-01）**：Y 半深 `halfDepth = max(mobDims.halfH, 容差(垂直容差 28) + 2 - 玩家 halfH)` = goblin 25（与发起容差同源；旧 5 有 10–28 死区）；Z 高度仍 `mobDims.height`（76；回退 16/76） | provisional（t48；容差 28 为回退表） | `t52:mob-atk-y`；`[t49] .mob depth 缺失...` |
| 玩家近战 Y 判定容差 | **t52（X 普攻根因）**：`PLAYER_MELEE_VERTICAL_TOLERANCE_PX=42`（旧版近战 py±42，web 现状非 A12 实证）；`meleeAttackYHalfDepth` = `max(boxHalfH, 42+2-目标 halfH)`（attack1 fallback + 0x0E 目标 → 39，命中带 ≤43） | provisional | 文档 §4 / `T52-X-YTOL`（运行时无单独告警键，随 §4 登记） |
| 普攻连段窗口 | **t52（BF-R1-03）**：`resolveComboWindowMs(durationMs)` = 该段动作缩放后墙钟 + `COMBO_RESET_GRACE_MS=250`（容差为输入缓冲占位）；原固定 700ms | provisional | `t52:combo-window`（首次按 X 输出，含当前段墙钟与容差） |
| 跳跃普攻 remainMs | **t52（BF-R1-02）**：按 `scaledStepMs(dtMs, actionScale)` 缩放时钟递减（= `durationMs` 墙钟） | 与攻速 ÷scale 同口径（provisional） | 无单独告警（随攻速规则告警） |
| 读条首击等待 | **t52（BF-R1-04）**：spec 未就绪等待 ≤60 tick（≈1s）后按无读条；`preloadBasicAttackAtks` 预载 quickSkills/allSkillSlots 的 `.skl` | provisional（读条规则本身 provisional） | `t52:skill-spec-missing:<id>` |
| 怪物 attackSpeedScale | 消费 t48 缩放后的 windup/total/hitPoint（不再除 scale） | 依赖 t48 | t48 warnings（`combat:`） |

上述告警经 `warnOnce(key, msg)`（`warnedCombat`/`warnedKeys`）去重，**同 key 仅输出一次**，避免每击/每怪刷屏；不写入 profile JSON（本轮未改 profile JSON/profileData；profileData 生成脚本不需要）。

## 10. 测试与验证（t49 实跑）

| 命令（cwd=`web-client`） | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npm run build` | exit 0，`dist/assets/index-CfHpdnGQ.js`（当前）等重建（dist 与源码一致） |
| `npm run test:wasm` | PASS 5 files / 1140 frames / 0 diff（未改 Go/wasm） |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/physics.test.ts tests/physics/wasm-crosscheck.test.ts` | 33/33 pass |
| `node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs` | 14/14 pass（build 后 dist 一致性通过） |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | 12/12 pass（新增 `T49-SPEED/ANI-DURATION/TIMING/CLOCK/SKILL/MOTION-HIT/ANI-FRAMES/MOB-ATTACK-BOX/HURT-FEEDBACK/HURT-DIMS/SRC-ENGINE/SRC-MAIN`） |
| `node --test tests/data-pvf/*.test.ts` | 89/89 pass |
| `node scripts/acceptance/run-acceptance.mjs` | **ACCEPTANCE PASSED：suites 15/15，tests 281/281，failed 0**（tsc/physics(33)/data-pvf(89)/acceptance(41)/protocol(61)/protocol-ui(32)/baseline(14)/wasm(5 files,1140 frames,0 diff)/integration(11)/wiring-audit/build 全部通过） |

新增测试文件：`web-client/tests/battle/battle-feel.test.ts`（LF）。运行方式：`node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts`。

## 11. 未覆盖 / 边界

- 技能动作 `.ani` 总时长未逐个接入（仅普攻/冲刺/跳跃 + `.skl castingTimeMs` 读条 + 攻速/施放缩放已接）；技能 phase 阈值仍为旧常量（基值，按攻速缩放）。
- 技能命中判定仍为 `applyHitboxDamage`/子弹矩形（除 `melee`/`dash_attack`/`normal_shot` 的帧级或子弹路径）；未接 `.ani 0x0F`。
- 枪手 `jumpattack` 子弹参数未数据化（旧参数）。
- 玩家受击动作固定 `damage1`（`.chr motion` 未按受击类型区分）；玩家倒地/死亡动作仍走旧逻辑（`down` 仅在渲染/死亡路径使用，未接入受击倒地状态机）。
- `.map [ratio]/[normal]/[champion]` 等其它标记语义未消费（仅 `[boss]`、role 与诊断字段 `[fixed]`）；`[fixed]` 语义未实证但**不再参与玩法判定**（t55 撤销 t49 的「不移动」解释）。
- 怪物 `.atk [hit info]` 候选含义（t3 §10 U5）未确认；`atkHitInfoValues` 的 reach 取值由 t48 回退链处理（首个正数值）。
- 玩家攻击盒与 hurtbox 的 `.atk`/`.ani` 源在首击异步窗口内仍可能回退一次（预载后消除）。
- 未改 Go/wasm（`npm run test:wasm` 5 files/1140 frames 0 diff 证明内核不变）；未改 `tests/acceptance/**`、`tests/physics/**`、`scripts/acceptance/**`。
- 复用 t48 纯函数与 `src/data/battleTiming.ts` 新增纯函数；未改 `src/data-pvf/**`、`pvfCatalog.ts`、`pvfFormat.ts`、`a12Client.ts`、`input.ts`。

## 12. t52 修复清单（t51 独立审查 BF-R1-01..08 与 t50 实测 X 普攻未命中）

> 任务：t52（work，attempt `d8ebd46b…`）。写范围同 t49；未改 `src/data-pvf/**`、`pvfCatalog.ts`、`pvfFormat.ts`、`a12Client.ts`、`input.ts`、`tests/acceptance/**`、`scripts/acceptance/**`、`tests/physics/**`、Go/wasm。新增/修改：`web-client/src/data/battleTiming.ts`、`web-client/src/dungeonEngine.ts`、`web-client/tests/battle/battle-feel.test.ts`、`web-client/tests/battle/battle-behavior.test.ts`（新，引擎桩行为级）、`web-client/dist/**`、本文、`docs/impl/line-a-physics.md` §15、`docs/verify/line-a/t52-battle-feel-fix.md`（新）。

### 12.1 逐项对照

| id | 严重度 | 修复 | 证据 |
|---|---|---|---|
| BF-R1-01 | high | 怪物攻击盒 Y 半深与「发起容差」同源：`monsterAttackBoxHalfDepth({mobHalfH, playerHalfH, verticalTolerancePx})` = `max(mobHalfH, 容差 + 2 - 玩家 halfH)`；`dungeonEngine` 命中块用 `PROVISIONAL_FALLBACKS['ext:monster.attack.verticalTolerancePx'].value`（28，与 t48 `decide` 的 `need()` 同源）+ `resolvePlayerHurtDims().halfH` → goblin 25 + 玩家 5 → `|dy| ≤ 28` 必相交（旧 `halfDepth=5` 时 `|dy|∈[10,28]` 死区）。单侧朝向与 reach 链未改。 | `T52-MOB-TOLERANCE`（dy=0..28 发起且 `boxesOverlap` 为真；旧 halfDepth=5 于 dy≥10 为假；dy=29 不发起）；`T52-MOB-HIT`（引擎：goblin 在 `|dy|=20` 发起并实际扣玩家 HP + 硬直/击退/`damage1`）；`t52:mob-atk-y` 告警 |
| BF-R1-02 | medium | `jumpAttack.remainMs` 改为按 `scaledStepMs(dtMs, actionScale)` 递减（与 `pMotionMs` 同缩放时钟；`baseMs` 语义不变） | `T52-JUMP-TIMING`：850 攻速存活 ≈ 353ms（22 tick）、1700 攻速 ≈ 176ms（11 tick），均 ±2.5 tick；旧实现固定 300ms |
| BF-R1-03 | medium | `performNormalAttack` 的 `comboResetMs` 改为 `resolveComboWindowMs(comboTiming.durationMs)` = 缩放后动作墙钟 + `COMBO_RESET_GRACE_MS`(250)；不再固定 700ms | `T52-COMBO-WINDOW`：850 攻速 attack1 墙钟 ≈ 706ms（43 tick）自然结束后 `comboStep` 仍为 1 且窗口 ≥ 墙钟；紧接着按 X → `attack2`（maxHoldMs 650）；再自然结束按 X → `attack3`（550）。旧实现此时 comboStep 已清零 → 又 attack1 |
| BF-R1-04 | low | 首击补 `.skl` spec：`stepActiveSkillAction` 等待由 2 tick 提升到 60 tick（≈1s，等待期间冻结动作时钟、主动触发 `loadSkillCombatSpec`、保留超时告警 `t52:skill-spec-missing`）；`preloadBasicAttackAtks`（`main.onDungeonRoom` 每次进房调用）追加预载 `pctx.quickSkills`/`allSkillSlots` 的 `.skl` 战斗规格 | `T52-CAST-FIRST`：spec 第 8 次调用后才就绪（>2 tick）仍等到；`actionScale=0.7`（castSpeed 700）、`castRemainMs ≈ round(600/0.7) - dt = 840.3`、读条期间 `phaseMs` 不推进 |
| BF-R1-05 | low | `monsterReachInput` 的 `readAnis` 改 `void this.res.readAnis([aniPath]).catch(() => {})`（保留 `warnedKeys` 一次性触发） | `T52-READ-ANIS-REJECT`：`readAnis` reject 时不触发 `unhandledRejection`，`monsterReachInput` 返回 `aniAttackReachPx: undefined`（不阻塞回退链） |
| BF-R1-06 | low | `resolvePlayerSpeedScale` 对**有效** attr 也输出 1 条规则告警（`[t52] 玩家 attack/cast speed = N‰ → scale=…（÷scale 为 provisional）`），引擎经 `warnOnce('t49:'+w)` 每方向去重一次；文档 §2.2/§9 已同步。缺失/非法路径仍走原告警（改测试断言：有效 → 1 条/方向；`resolveSkillActionTiming` 有效 → 2 条） | `T49-SPEED`/`T49-SKILL` 更新断言通过 |
| BF-R1-07 | low | 文档 §7 改为「goblin 带已缓存 `animation_goblin2/attack1.ani` 0x0E 运行时为 **42/5/66**（provisional）；无 0x0E 时 22/5/76；倒地 28」；`battle-feel.test.ts` 增 `T52-HURT-0x0E`（真实帧框 0x0E → `damageBoxHurtDimsFromAni` = 42/5/66 → `resolveMobHurtDims` 带 aniDamageBoxes → halfW 42/height 66/halfHSource etc.） | `T52-HURT-0x0E`；§7 文本 |
| BF-R1-08 | low | 新增 `web-client/tests/battle/battle-behavior.test.ts`（8 项）：实例化 `PvfDungeonEngine` 最小桩真实跑 `stepDungeon` 循环 + 纯函数交叉断言。`T49-SRC-ENGINE` 保留为补充锚点 | 8/8 pass：`T52-X-HIT`/`T52-X-YTOL`/`T52-COMBO-WINDOW`/`T52-JUMP-TIMING`/`T52-MOB-TOLERANCE`/`T52-MOB-HIT`/`T52-CAST-FIRST`/`T52-READ-ANIS-REJECT` |

### 12.2 t50「X 普攻未命中」核查结论（与 BF-R1-01/03 同源）

- **实测（t50，`analysis/e2e-final/README.md` §3.3）**：Z 技能命中正常（伤害 5483/4911、`1:42`×8 清 4+4 怪），X 普攻在 `step-13/15/16/18` 连拍、6 连按与 `raw/screencast-x` 80 帧（按键 300ms/1200ms）均无伤害数字/怪物受击/`1:42`。
- **复现（本线行为级）**：`PvfDungeonEngine` 桩 + 真实 goblin `.mob`（40/10、`animation_goblin2/attack1.ani` 0x0E → hurtbox 42/5/66）+ 剑士 `attack1` 帧数据（10 帧 600ms、无 0x0F → profile `playerAttack1Fallback` 帧 2..5）：
  - 同 Y（`dy=0`）且怪物在玩家前方 30px、面朝右：**修复前后都能命中**——按 X 后约 7–8 tick（≈117–134ms，帧 2 起）命中、伤害数字/`totalHitsDealt`/`comboCount` 增加、怪物死亡触发 `client.sendDieMonster`（1:42 上行）→ **命中链路本身没有时序坏掉**（探针与 `T52-X-HIT` 证明）。
  - 旧版近战 Y 容差实测：`attack1` fallback 盒 Y 半深 16（h=32） + `.mob depth/2` 目标的 halfH 5 → 有效 `|dy| ≤ 21`（带 0x0E 时同 5）；`attack3` 帧框 Y 半深 13 → ≤18；`jumpattack` 同 13。旧版（t49 前）近战为 `py±42`（2D 矩形）→ **Y 方向命中带从 ±42 缩到 ±18–21**。t50 截图（`raw/step-18-swing-a1.png`、`raw/screencast-x/0008_00374ms.jpg`）中角色与哥布林在 2.5D 纵深上明显错位（脚底纵差目测 ~30–45 世界像素），正落在 `22–42` 死区 → X 普攻必空，而 Z 技能矩形/子弹的 Y 范围更大（`applyHitboxDamage` 用 py±38..55）故能中。
  - 叠加因素：BF-R1-03（`comboResetMs=700` 固定墙钟 < attack1 墙钟 706ms）让自然节奏连段丢失，按 X 永远回 `attack1`（其判定帧窗为帧 2..5，其他帧无框）；X 连拍若在前段取消（`phaseMs≥165` 缩放时钟）也反复停在 attack1 早期。它**不单独导致伤害为 0**（attack1 帧 2..5 仍命中，见 `T52-X-HIT`），但与 Y 死区叠加使用户看到的「挥剑但没伤害」更难出现连段补打。
- **修复**：
  1. 近战攻击盒 Y 半深同源：`meleeAttackYHalfDepth({boxHalfH, targetHalfH})` = `max(boxHalfH, 42+2-targetHalfH)`（`PLAYER_MELEE_VERTICAL_TOLERANCE_PX=42`，旧版近战 Y 半幅，provisional）；`stepMeleeFrameHitFor` 以 `atkBoxY`（中心不变、Y 半深扩展）与 `mobBox` 做 `boxesOverlap`，**X/Z 与单侧朝向/`boxToWorld` 不变**；`|dy| ≤ 42` 必中（实际含 +1 round 余量 → ≤43）。`T52-X-YTOL`：dy=0/20/21/30/40/42/43 命中、dy=44/50 不命中（旧 18–21 死区消除）。
  2. BF-R1-03 连段窗口联动（见上）。
  3. 未改 `.ani` 帧框数据、未改 `data-pvf`、未改 `tests/acceptance/**`。

### 12.3 t52 验证（cwd=`web-client`）

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npm run build` | exit 0（dist 重建，最终 `assets/index-*.js` 与源码一致；见 §10 更新与验证记录） |
| `npm run test:wasm` | 5 files / 1140 frames / 0 diff（未改 Go/wasm） |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | **21/21 pass**（battle-feel 13 + battle-behavior 8） |
| `tests/physics` | 33/33 |
| `tests/baseline` | 14/14（build 后 dist 一致性） |
| `tests/data-pvf` | 89/89 |
| `tests-integration` | 11/11 |
| `tests/acceptance` | 41/41 |
| `node scripts/acceptance/run-acceptance.mjs` | **ACCEPTANCE PASSED：15/15 suites、281/281 tests、0 failed**（t52 实跑，详见 `docs/verify/line-a/t52-battle-feel-fix.md`） |
## 13. t55 修复清单（用户 14:15 实机「怪物不会动、攻击和技能不对」；撤销 [fixed] 误判 + 怪物移动/攻击时序数据化）

> 任务 t55（work，attempt `2fdbba5f…`）。写范围：`web-client/src/dungeonEngine.ts`、`web-client/src/data/battleTiming.ts`、`web-client/src/data-pvf/monsterAi.ts`（captain 批准只增可选字段）、`web-client/tests/battle/**`、`web-client/tests/data-pvf/t55AttackAni.test.ts`（新，只增）、`web-client/dist/**`、`docs/impl/battle-feel.md`、`docs/impl/line-a-physics.md`、`docs/impl/line-b-data-ai.md`（只追加接口契约）、`docs/verify/line-a/t55-monster-movement.md`（新）。

### 13.0 根因（用户实机反馈）
- **怪物不会动**：t49 把 `.map [monster]` 的 `[fixed]` 标记解释为 provisional「原地不追击、丢弃 chase dx/dy」（`LiveMonster.fixed` 来自 `spotDef.isFixed`/tags）。但 `.map [monster]` 全量约 99.4% 数据行带 `[fixed]`（16,219/16,222；t3 §10 U7 语义「仅有样本、无伪代码证据」，`[fixed]` 与 `[normal]` 常同时出现）→ 按 t49 逻辑几乎全部怪站桩，仅靠近后原地攻击。**该 provisional 是错误推断，t55 撤销**。
- **攻击和技能不对**：怪物攻击 windup/total 的 base 仍是 `ext:monster.attack.windupMs=220 / totalMs=520` 回退，未用 `.mob [attack motion]` 的 `.ani` 帧时序；技能命中仍为 `applyHitboxDamage` 矩形；技能动作 maxHoldMs 为字面量；枪手 jumpattack 子弹参数旧硬编码；thinkTerm/destinationChangeTerm 未消费。

### 13.1 A（P0）：撤销 `[fixed]` → 不追击的错误推断
- `dungeonEngine.ts` stay/move 分支**不再有 `if (m.fixed) { m.state='stay' }`**：所有怪（含 fixed）在满足追逐条件时按意图移动（`decision.action === 'move' || m.aiChasing` 分支，`monsterChaseStep` 朝目的地、walkRect clamp）。
- `LiveMonster.fixed` 保留为诊断字段（注释已改：语义未实证、不得据此禁止移动）；仅当 fixed 怪实际移动时 `warnOnce('t55:fixed-not-immobile:<monsterId>')` 说明一次（文案含「[fixed] 标记」「t55 已撤销…」）。
- `docs` 已纠正：§1 表、§5「怪物 AI [fixed]」、§9 登记、§11 未覆盖（不再说「fixed 语义为 provisional 且按不追击处理」）。
- 行为证据：`T55-FIXED-MOVES`（带 `[fixed]` 的 goblin 在玩家 380px 外 → 40 tick 内 x 320→520 位移接近玩家；告警含 `[fixed] 标记`+t55、不含「原地不追击」）；`T55-MOVE-SPEED`（12 tick 位移 ≈60px = 300 px/s × dt）。

### 13.2 C（怪物攻击时序数据化 + O3 容差同源）
- `monsterAi.ts`（只增）：新增可选输入 `DecideMonsterActionInput.attackAni?: MonsterAttackAniTiming`（`{totalDurationMs; hitFrameStartMs?; hitFrameEndMs?; source:'ani'}`）；
  - `baseTotalMs()`：有 attackAni → `round(totalDurationMs)`；否则 `need('ext:monster.attack.totalMs')`（t48 回退 520，行为不变）。
  - `baseWindupMs()`：有 attackAni → `hitFrameStartMs`（缺省 `total/2`）；否则 `need('ext:monster.attack.windupMs')`（回退 220）。
  - 二者再经既有 `scaleMs`（÷attackSpeedScale）缩放；`hitPoint` 用缩放后 windup。
  - 输出 `attack.timingSource?: 'ani' | 'fallback'`（attack/stay→attack 两处 attack 对象都带上）；新增输出 `attackVerticalTolerancePx`（本次决策实际消费的 `ext:monster.attack.verticalTolerancePx`，回退 28，O3）。
  - **不传 attackAni 时行为/数值/JSON 与 t48 完全一致**（tests/data-pvf t48 89/89 不动）。
- `battleTiming.ts` 新增纯函数 `monsterAttackAniTiming(ani)`：total = 非哨兵帧 delay 累加（与 `aniActionDurationMs` 同口径）；hitFrameStart/End = 首个含 0x0F `attackBoxes` 帧的起止；无 0x0F → 无 hitFrame（decide 用 total/2）；无 `.ani`/无有效帧 → undefined。goblin `animation_goblin2/attack1.ani`（5 帧 80/80/80/80/200）→ total 520、帧 3 框起点 240、终点 320。
- `dungeonEngine.ts`：`monsterAttackAniInput(m)` —— 只认 `.mob` 明确给出 `[attack motion]` 的怪（`def.attackMotionPaths[0]` 非空；`loadMonsterDef` 缺省会把 `anis.attack` 回退成站姿动画，站姿时长不得当攻击时长），从已缓存 `AniDef` 计算；两处 `decideMonsterAction` 调用传 `attackAni`。攻击命中块改用 `decision.attackVerticalTolerancePx ?? 28` 作 `attackYTol`（**不再在引擎侧自读 `PROVISIONAL_FALLBACKS` 常量**），再经 `monsterAttackBoxHalfDepth` 与玩家 hurtbox halfH 求攻击盒 Y 半深（t52 BF-R1-01）。
- 数据结果：goblin（[attack speed] 400 → scale 0.4）：base 220/520 → 550/1300 变为 **base 240/520 → windup 600 / total 1300**（hitPoint 在 stateMs 跨 600 时）；原地回退（无 [attack motion]）仍 550/1300 且 `timingSource='fallback'` 告警。
- 证据：`T55-ATTACK-ANI`（纯函数 + decide：goblin 600/1300、无 attackAni 回退 550/1300、botticelli 无框 → total/2、attackVerticalTolerancePx=28）；`T55-ATTACK-ANI-ENGINE`（引擎桩：goblin 带 [attack motion] → 命中发生在 600ms 而非 550ms；attack 持续 ≈1300ms）；`tests/data-pvf/t55AttackAni.test.ts` 5 用例。

### 13.3 B（怪物移动意图节拍：thinkTerm / destinationChangeTerm）——**t66/A-14 已撤销（语义未实证）**
- `battleTiming.ts` 新增纯函数 `advanceMonsterIntentTimers({timers:{thinkMs,destMs},dtMs,thinkTermMs,destinationChangeTermMs})`（每 tick 递减；到期该 tick 返回 thinkDue/destDue 并重置为该 term；term ≤0 按 1）与 `monsterChaseStep({x,y,destX,destY,speedPxPerSec,dtMs,yScale,stopDxPx,stopDyPx})`（朝目的地位移，阈值 12/6、Y×0.65 与 t48 decide move 分支同源）。
- `LiveMonster` 新增：`aiThinkMs`、`aiDestMs`、`aiChasing`、`aiDestX`、`aiDestY`（出生初始化 0/0/false/出生坐标）。
- `stepMonsters` stay/move 分支：每 tick 调 `advanceMonsterIntentTimers` → **think 到期**：`m.aiChasing = decision.action === 'move'`（重评「追/停」意图）；**destination 到期**：`m.aiDestX=this.px; m.aiDestY=this.py`（重选目的地=玩家位置快照）；周期内保持意图/目的地。移动条件：`decision.action === 'move' || m.aiChasing`（attack 优先），用 `monsterChaseStep` 朝 `aiDestX/aiDestY` 位移（速度 `decision.speedPxPerSec` 即 [move speed] px/s × dt；yScale/stopDx/stopDy 取回退表 0.65/12/6，provisional），再 walkRect clamp。
- 告警（去重一次）：`t55:think-intent`（thinkTerm/destinationChangeTerm 已消费，provisional 简化：目的地=到期时玩家位置快照，**非 PC `.ai` DestinationSelect/CNRDAIThink 状态机**）。
- 证据：`T55-THINK-DEST`（thinkTerm=200/destinationChangeTerm=300：首个 tick 目的地=玩家位置、周期内玩家换位目的地保持旧快照、到期重选为新位置；纯函数节拍 [false,true,...]/[false,false,true,...]；chase step 速度/阈值/yscale）。
- **未完成**：`.ai`/CNRDAIThink 全量状态机、`.ai DestinationSelect/Action/MoveMethod` 解释器、`[keep distance with target]`、`[intelligence]` 概率、`[sight]/[vision]/[warlike]` 视野/好战度、`[cooltime]` 分段；移动仍为直线追（Y×0.65），只是意图/目的地按数据周期更新。CE-07 仍应视为 partial（不是 blocked 的「完全未消费」）。

> **t66/A-14 状态更新**：本节描述的 thinkTerm/destinationChangeTerm 节拍（`advanceMonsterIntentTimers`/`monsterChaseStep`、到期重评意图、目的地=玩家位置快照、周期内冻结、移动条件 `decision.action==='move' || m.aiChasing`）**已被 t66 撤销**（t57 A-14：该语义未实证；PC 由 `.ai`/CNRDAIThink 驱动、未接）。现状：每 tick 按 `decision.action` 行动（消费 decide 同源 `decision.dx/dy`）；`ai*` 仅诊断快照并每 tick 同步；`t55:think-intent` 告警保留改说明。`T55-THINK-DEST` 已改写。本节原文保留为历史记录，现行口径见 §15.1。
### 13.4 D（技能帧级判定 / 动作时长 / 枪手 jumpattack 子弹）
- **枪手近战技能 #4 膝撞 / #7 瞬踢 / #3 回旋踢**（kind 'melee'，`fastknee`/`windmillroll`）：
  - 动作时长：`maxHoldMs = basicAttackTiming(pctx, skillMotion, true).baseMs`（fastknee `.ani` 565ms、windmillroll 400ms；旧字面量 320/440）；`actionScale = attackScale`。
  - 判定：若 `fastknee/windmillroll` `.ani` 已缓存且有 0x0F `attackBoxes`（fastknee 帧 1/2 共 4 框、windmillroll 4 框）→ `activeAction.melee` 走 `stepMeleeFrameHitFor`（`sampleFrameBoxes` + `boxToWorld` + `boxesOverlap` + `mobHurtBox` 同源；`MeleeHitState` 新增可选 `statusKind` 以保留瞬踢 stun；Y 方向近战容差 42 同源，X/Z 用帧框几何）；伤害/反应/浮空/击退沿用该技能原参数（`source:'fallback'` provisional，`.skl` 无技能命中参数）。否则保留 `applyHitboxDamage` 矩形（provisional，alert `t55:skill-rect-fallback`）。
  - 证据：`T55-SKILL-FRAME`（枪手 job 2、攻速 950、fastknee 真实帧：cast 当 tick 不扣血 → 命中时 `pMotionMs ∈ [125, 205]`（帧 1 框窗）；`maxHoldMs=565`、`actionScale=0.95`、`melee` 已建；动作墙钟 ≈ 565/0.95≈595ms）。
- **通用职业技能**（`pMotion='attack2'`，如剑士等未特化的技能）：maxHoldMs 优先 `aniActionDurationMs(playerMotionAni(pctx,'attack2'))`（精确 `.ani` 总时长），未就绪回退 360ms 并向 `t55:skill-duration-fallback` 告警；判定仍为矩形（`attack2` 无 0x0F 帧框，`[attack info2]` 语义未确认）→ provisional。注：`.skl` 不存技能动画总时长（只有 `[casting time]`），该口径为 provisional。
- **枪手 jumpattack 子弹参数数据化**：`motionAttackHit(pctx,'jumpattack',true)` 读 `character/gunner/attackinfo/jumpattack.atk`（down / liftUp 0 / damageBonus 10 / pushAside 100；未就绪回退 `MOTION_ATTACK_FALLBACKS.jumpattack.gunner` 并告警）；子弹参数 `damage=composeBasicAttackDamageTs(baseAtk,1.15,damageBonus)`、`knockbackX=pushAside`、`launchVz=0`、`launchPxPerSec=liftUp`（0）、`reaction=down`、`atkSource`；告警 `t55:jump:gunner-bullet`。仍保留子弹路径（jumpattack.ani 无 0x0F 帧框）。
- **D 未完成（如实登记）**：
  - 仍有 **15 处** `applyHitboxDamage` 硬编码矩形（实测 `this.applyHitboxDamage(` 计数 15；枪手激光/火焰/加特林/BBQ/量子/手雷/飞弹/卫星等投射物与效果判定、通用职业技能；t68/BF-R4-06 按实测更正，旧文「约 14 处」）→ 这些技能没有可用的 0x0F 帧级 `.ani` 数据（或为子弹/爆炸类效果），保留矩形并归 provisional；
  - 枪手技能 maxHoldMs 字面量（520/2400/1350/560/2000/2200/1200/280/320/1150/360 等蓄力/持续/循环时长）：多数是「蓄力/连射/维持」参数而非动画动作时长，未按 `.ani` 替换（保留现常量，归 CE-02 遗留）；
  - 玩家受击动作仍固定 `damage1`（`.chr motion` 未区分）；
  - 普攻 attack1/2 无 0x0F 仍用 profile `playerAttack1/2Fallback`（t55 保持，provisional）。
  - 上述未完成项与 CE-03/CE-02 的对应关系由 t43 更新状态（本轮不改 tests/acceptance、scripts/acceptance）。

### 13.5 新增/改动测试与验证（cwd=`web-client`）
| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npm run build` | exit 0（dist 重建，最终 `assets/index-*.js` 与源码一致） |
| `npm run test:wasm` | 5 files / 1140 frames / 0 diff |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | **27/27**（battle-feel 13 + battle-behavior 8 + t55-monster 6） |
| `tests/physics` | 33/33 |
| `tests/baseline` | 14/14 |
| `node --test tests/data-pvf/*.test.ts` | **94/94**（t48 89 不变 + 新增 `t55AttackAni.test.ts` 5） |
| `tests-integration` | 11/11 |
| `tests/acceptance` | 41/41（未改断言） |
| `node scripts/acceptance/run-acceptance.mjs` | 见 `docs/verify/line-a/t55-monster-movement.md` |

**t55 未改**：`pvfCatalog.ts`、`pvfFormat.ts`、`pvfWorker.ts`、`a12Client.ts`、`input.ts`、`protocol*/`、`tests/acceptance/**`、`scripts/acceptance/**`、`docs/test/acceptance-matrix.md`、`src/main/java`、`game-files/ch12`；`src/data-pvf/**` 仅按 captain 批准改 `monsterAi.ts` 三处（新增可选接口字段，无既有语义变化）；`tests/data-pvf` 既有无改动（只新增文件）。
## 14. t62 修复清单（t57 审计 P0 引擎侧：A-01 Boss 判定/HP 同源、B-06 消耗品 ack 时序、E-13 消费 PVF stackable 数值）

> 任务 t62（work，attempt `86edae2c…`）。写范围：`web-client/src/dungeonEngine.ts`、`web-client/src/main.ts`、`web-client/src/data/consumableEffect.ts`（新，纯函数）、`web-client/tests/battle/t62-p0.test.ts`（新）、`docs/impl/battle-feel.md`、`docs/impl/line-a-physics.md`、`docs/verify/line-a/t62-p0-fixes.md`（新）。未改 `src/data-pvf/**`、`pvfCatalog/pvfFormat/pvfWorker/a12Client/input/protocol*`、`tests/acceptance/**`、`scripts/acceptance/**`、`docs/test/acceptance-matrix.md`、`src/main/java`、`game-files/ch12`。

### 14.1 A-01（P0，t57 审计）：删除「Boss 房最后一只怪 = Boss」自造兜底；Boss 判定只看协议 role===3；HP 与显示同源
- 旧：`dungeonEngine.ts` `const isBoss = sp.role === 3 || (room.x === this.bossX && room.y === this.bossY && i === room.monsters.length - 1)`；HP 用 `computeMonsterMaxHp(..., sp.role, ...)`（只有 role===3 给 bossMul=3.8）；`live.role = isBoss ? 4 : sp.role` → Boss 房末位普通怪显示/目标/血条按 Boss、血量按普通怪。
- 新：`const isBoss = sp.role === 3`；HP 传 `isBoss ? 3 : sp.role`（与 `live.role` 同一判定）；`live.role = isBoss ? 4 : sp.role`（内部 4 保持渲染/目标/评分兼容，`isBossRole(role)` 认 3/4）。
- 证据：`T62-A01-BOSS-ROOM-LAST-NORMAL`（Boss 房最后一只 role 0/1/2 → live.role 保持原值、HP=computeMonsterMaxHp(...,role,...) 无 bossMul）、`T62-A01-ROLE3-BOSS`（role 3 → live.role=4、HP=computeMonsterMaxHp(...,3,...) 含 bossMul 且 > 普通怪）、`T62-A01-SOURCE`。

### 14.2 B-06（P0，t57 审计）：消耗品等 1:47 成功 ack 后再应用；失败不预加/无需回滚；成功按 PVF 数值恢复并扣 1 个；缺失显式回退 + 告警
- 旧：`dungeonEngine.ts` Digit1..6 在 `sendUseStackable(bSlot,0)` 后立即 `round(pctx.hpMax×0.35)`/`round(pctx.mpMax×0.35)` + `onModifyHpMp` + 预飘字；1:47 失败不回滚（白回血）；`main.ts` onStackableUsed 只减数量、失败只 toast。
- 新：
  - `dungeonEngine.ts` Digit1..6 只发送 1:47（发送前预热 t61 `catalog.loadStackable(itemId)`，防御性调用）；**不**改 HP/MP、**不**预飘字、不回调 onModifyHpMp（失败时无需回滚）。新增 `pushHealFloatText(healHp, healMp)` 仅供 ack 成功后由 main 调用。
  - `main.ts` `onStackableUsed(ok, slot)`：失败分支只 toast 并 return（不改 HP/MP、不扣数量、无回滚）；成功分支用 `resolveStackableAck`（新 `src/data/consumableEffect.ts`）：按 PVF 数值恢复 HP/MP（clamp 到上限）并扣 1 个（count>1 减 1，count=1 删格/删快捷栏），写 `this.hpCur/mpCur` 并调 `pushHealFloatText`。
  - 回退：PVF 数值未就绪/缺失（`peekStackable` 返回 null）→ 显式回退旧 35% 上限（`CONSUMABLE_FALLBACK_RATE=0.35`，provisional）并 `console.warn`（main `stackableWarned` 去重）；不再是静默 35%。
  - 城镇右键路径（`onRightClickBagSlot`）同样只在成功 ack 后应用（发送前预热 loadStackable），本地不预加。
- 证据：`T62-B06-NO-PREHEAL`（真实引擎 stepDungeon 按 Digit1：发送 1 次、pctx.hpCur/mpCur 不变、hpEvents=0、无 heal 飘字）、`T62-B06-ACK-FAIL`、`T62-B06-ACK-SUCCESS-PVF`、`T62-B06-ACK-FALLBACK`、`T62-B06-E13-SOURCE`。

### 14.3 E-13（P0，引擎侧）：消费 t61 PVF stackable 数值（HP/MP 恢复）与冷却/限制字段
- 数据侧接口（t61，`pvfCatalog.ts`）：`catalog.loadStackable(itemId)`（异步缓存）/ `catalog.peekStackable(itemId)`（同步，未就绪 null 并触发异步加载）→ `PvfStackableDef`（`hpRecovery`/`mpRecovery` = `{op:'+'|'%', value, aux, target, raw}`、`coolTimeMs`、`coolTimeGroup`、`minimumLevel`、`stackLimit`、`usableJobs`、`usablePeriod` 等；A12 stackable **无**地图限制字段）。
- 引擎侧消费（t62）：
  - `consumableValuesFromPvf(src)`：`op '+'` → `hpFlat/mpFlat = value`（可为负，如 MP `+ -1100`）；`op '%'` → `hpRatePermille/mpRatePermille = value×10`（等价 t61 `round(max×value/100)`，单测 `30% → 1500 @hpMax 5000`）；`src=null/undefined` → `null`（未就绪 → 35% 回退+告警）；`{}`（就绪但无恢复字段，buff/功能类）→ `{}`（0 恢复、**不**回退 35%、不告警）。
  - `main.ts resolveConsumableValues(itemId)`：`peekStackable` → `consumableValuesFromPvf`。`onStackableUsed` 成功分支：`resolveStackableAck` + `describeStackableGates`（冷却/限制字段诊断消费）。
  - 冷却/限制（`describeStackableGates`）：**只诊断记录、不拦截**——语义未实证（coolTimeMs 沿用 .skl 口径、usablePeriod 原值语义未实证），且 A12 stackable 无地图限制字段；城镇/副本可用性与冷却由服务端 1:47 权威判定（失败 ack → toast），未实证语义不得用于限制玩法（t58 门禁）。
  - 负值固定恢复：保留原值并 clamp 到 [0,max]（`healMp=-1100` → `mpCur=0`）。
  - **t68（BF-R4-01，high 修复）**：PVF 数值语义为 **provisional 假设**——行为数值不变，但 `resolveConsumableRecover` 在 `source='pvf'` 时不再 `warnings=[]`：`%` 视为「上限百分比、立即全额恢复」（pctOfMax）、`+` 固定值按原值立即恢复（plusFlat）、忽略 `aux`（真实 83 行 ≠1000）、`target=party` 按自身处理，四类各产出一条 provisional 告警（含 t62/provisional/aux/target/登记键，`Array.from(new Set())` 去重）并置诊断位 `pctOfMax/plusFlat/auxIgnored/partyTargetAsSelf`；`main.ts` 的 `stackableWarned` 去重输出。**登记键**（`PROVISIONAL_FALLBACKS`，combat.ts 仅追加）：`ext:consumable.recovery.pctOfMax`、`ext:consumable.recovery.auxIgnored`、`ext:consumable.recovery.partyTargetAsSelf`、`ext:consumable.recovery.fallbackRate35`（0.35）。**E-13 仍为 provisional、不是语义正确**（`.stk` `%`/aux/target 语义未实证，等证据表 t69 与后续实证）。
  - **t68（BF-R4-04，low 修复）**：`main.ts` 成功 ack 写回改由纯函数 `resolveStackableWriteback` 计算——`applied===true` 即写回 `res.hpCur/mpCur`（已 clamp），不再被旧门控 `if (res.healHp > 0 || res.healMp > 0)` 丢弃纯负值/零恢复写回（如仅 `mpFlat=-1100` → MP 扣减被写回）；飘字仅在正向且实际变化时（`wb.floatHp/floatMp`）。
- 证据：`T62-E13-PVF-VALUES`、`T62-E13-GATES`、`T62-B06-E13-SOURCE`；`T62-B06-ACK-FALLBACK`（null/undefined 才回退）；t68：`T68-BF-R4-01-AUX-PARTY`、`T68-BF-R4-01-REGISTRY`、`T68-BF-R4-04-WRITEBACK`、`T68-BF-R4-05-CLEANUP`。

### 14.4 未完成 / 边界（如实登记）
- **tracked `dist/` 未重建**：t62 按 captain 约定用临时 outDir 验证 build（`npx vite build` → `index-BSq-sIha.js` 683,270 B 等，详见验证记录），不动 tracked dist；统一重建由 captain 指定（t61 并行改动 pvfCatalog/pvfWorker，避免互相覆盖）。因此 `tests/baseline/dist-consistency.test.mjs` 当前 13/14（dist 与 src 不一致，待统一重建后恢复 14/14）。
- **t61 仍在 in_progress**：E-13 引擎侧已按 t61 已落盘的 `peekStackable`/`loadStackable` 接口接线并通过 tsc；若 t61 最终改动字段名/结构，需按变更同步 `consumableValuesFromPvf`/`resolveConsumableValues`（当前 op/value/字段名与 t61 注释与 stackableParser.ts 一致）。
- 冷却组/限制未做本地拦截与 UI 提示（仅诊断；由服务端权威）——未实证语义不拦截。
- 玩家 ack 成功但本地背包无该 slot（cur 缺失）→ 不应用（return）；ack 成功但 count 为 0 → resolveStackableAck applied=false（不扣/不恢复）。
- 城镇消耗品成功 ack 后也应用 HP/MP 恢复（与副本一致；服务端成功即权威），但城镇无独立飘字/动画（引擎飘字仅在副本渲染）。
- `tests/data-pvf` 由 t61 负责（其 A-02/A-03/A-04 与 stackable 解析测试）；t62 未改该目录。`tests/battle` 新增 `t62-p0.test.ts` 10 项（本地 tsc 通过、37/37 通过）。
## 15. t66 修复清单（P1 语义批·引擎层：A-11/A-12/A-14、B-01/B-04/B-05、B-07/B-08/B-10 告警/登记与可数据化项）

> 任务 t66（work，attempt `ce5b80af-0ef4-4475-ba83-3606fdd0afdc`）。范围：`web-client/src/dungeonEngine.ts`、`tests/battle/t66-p1-engine.test.ts`（新）、`tests/battle/t55-monster.test.ts`（仅 T55-THINK-DEST，captain 批准）、`tests/battle/battle-feel.test.ts`（仅 T49-SRC-ENGINE 受击动作锚点）、`docs/impl/battle-feel.md`、`docs/impl/line-a-physics.md`、`docs/verify/line-a/**`。未改 `src/data-pvf/**`/`src/data/**`（t65 并行）、`scripts/acceptance/**`、`tests/acceptance/**`、`src/main/java`、`game-files/ch12`、tracked `dist/`。证据详见 `docs/verify/line-a/t66-p1-engine.md`；测试 `tests/battle/t66-p1-engine.test.ts` 9/9。

### 15.1 A-14（引擎层）：撤销 t55 的 thinkTerm/destinationChangeTerm 占位节拍（语义未实证）
- 依据：t57 A-14 判定 `.mob [think term]`/`[destination change term]` 的「重评追/停周期、重选目的地周期」语义**未实证**（PC 由 `.ai`/CNRDAIThink 驱动、尚未接入）。t55 把 think 到期当「追/停意图重评」、destination 到期当「目的地=玩家位置快照」并周期内冻结，是自造 provisional 简化。
- 现状（t66 起）：`dungeonEngine.ts` stay/move 段**不再调用** `advanceMonsterIntentTimers` 与 `monsterChaseStep`（纯函数保留在 `battleTiming.ts`，由 t65 所有，引擎不再消费）；**每 tick 按 `decision.action` 行动**：`attack` → 进入攻击；`move` → 直接消费 decide 同源的 `decision.dx/dy`（walkRect clamp；`dx=dy=0` 时 stay）；否则 `stay`。
- `aiChasing/aiDestX/aiDestY/aiThinkMs/aiDestMs` 字段**保留为诊断快照**（每 tick 同步：`aiChasing = decision.action==='move'`、`aiDestX/Y = this.px/py`、`aiThinkMs/aiDestMs = 0` 表示占位节拍未启用），不再有跨周期冻结与旧目的地快照。
- `t55:think-intent` 告警保留并改说明：`[t66] 怪物移动：.mob [think term] … / [destination change term] … 的「追/停节拍 / 目的地快照」语义未实证（PC 由 .ai/CNRDAIThink 驱动、未接）→ t66/A-14 撤销 t55 占位节拍（未启用）；改为每 tick 按 decision.action 行动（decision.dx/dy 与 decide 同源）`。
- 测试：`T55-THINK-DEST` 改写（think=500 与 3000 行为一致；玩家换到左侧后 `aiDestX=100` 且怪立即向左追、不追旧目的地 700；ai* 诊断快照值）；`T66-A14` 源码断言。**t55 的 think-intent 结论降级为 provisional 占位并撤销**（§13.3 原文保留为历史，以本节为准）。

### 15.2 B-01：意图块不再直读 PROVISIONAL_FALLBACKS；`attackYTol` 回退显式告警
- 删除 `dungeonEngine.ts` 的三处直读：`PROVISIONAL_FALLBACKS['ext:monster.moveSpeed.yScale']?.value ?? 0.65`、`['ext:monster.attack.moveStopDxPx'] ?? 12`、`['ext:monster.attack.moveStopDyPx'] ?? 6`（门禁 `R4-fallback-direct-read-without-warning` 3 条由 15→13 消除）。
- 移动阈值/Y 缩放改由 decide 同源产出：t65 在 `decideMonsterAction` 的 move 分支用 `resolveCoef('ext:monster.attack.moveStopDxPx'|'…moveStopDyPx', profile.monster.attack.moveStopDxPx|moveStopDyPx, warnings, fallbackUsed)`、`resolveCoef('ext:monster.moveSpeed.yScale', profile.monster.moveSpeed.yScale, …)` 计算 `dx/dy` 并输出 `moveYScale/moveStopDxPx/moveStopDyPx`（profile 可覆盖；缺省回退 0.65/12/6 + warnings/fallbackUsed）。意图块直接消费 `decision.dx/dy` —— 与 decide 同值同源，无静默兜底。
- `decision.attackVerticalTolerancePx ?? 28`：`decide` 未回传该值（类型缺失/旧路径）时显式回退 28，并 `warnOnce('t66:b01-attack-y-tol-fallback', '[t66/B-01] 怪物攻击 Y 容差：decide 未回传 attackVerticalTolerancePx → 显式回退 28（ext:monster.attack.verticalTolerancePx 回退表；provisional）')`。
- 测试：`T66-B01`（源码无三键直读/无 `?? 0.65`/`?? 6`/无 `moveStopDxPx|moveStopDyPx` 直读；有 `t66:b01-attack-y-tol-fallback`；profile 覆盖 yScale=0.5 → `decide.moveYScale===0.5` 且 `dec.dy === stepPx×0.5 === moveYScale×stepPx`；无覆盖 → 0.65 + warnings 含 `ext:monster.moveSpeed.yScale` + fallbackUsed）。

### 15.3 A-11：玩家受击动作按 `.atk [damage reaction]` 映射（不再无条件 damage1）
- 新增导出 `PLAYER_HURT_MOTION_DEFAULT`（`damage → damage1`、`down → down`、`damage except human → damage1`、`none → damage1`）与纯函数 `resolvePlayerHurtMotion(reaction, overrides?)`：产出 `{motion, reactionKind, warnings}`。
  - `down` → 动作 `down`（`.chr` motion 已有 down；**倒地时长/起身未单独建模**，硬直结束回 stay）；`damage`/`damage except human`/缺失 → `damage1`；**重击 `damage2` 未实证 → 默认不采用**，仅 `profile.lineA.hurtMotionByReaction`（可选覆盖表）可指定。
  - 告警（provisional，逐条 warnOnce `t66:hurt-anim:`）：down 映射、reaction 缺失回退、一般映射（含 `damage2` 未实证说明）。
- 引擎受击块：`const mobAtkDef = m.attackAtkPath ? this.catalog.peekPvfAtk(m.attackAtkPath) : null` → `resolvePlayerHurtMotion(mobAtkDef?.damageReaction, hurtAnimOverrides)` → `this.pMotion = hurtAnim.motion` + `ensurePaperdollMotion(pctx.selfRig, hurtAnim.motion)`。硬直结束：`damage1 || damage2 || down` → stay。
- 测试：`T66-A11`（纯函数 + 源码断言）。`battle-feel.test.ts` T49-SRC-ENGINE 的 `de.includes("this.pMotion = 'damage1'")` 锚点改为断言映射（`resolvePlayerHurtMotion(`、`this.pMotion = hurtAnim.motion`、默认映射）。

### 15.4 A-12：玩家受击反馈的 t65 逐项 warnings 在引擎侧 warnOnce 去重可见 + profile 可调
- 引擎调用 `resolvePlayerHurtFeedback(...)` 增传 `hitStopRaw: this.profile.lineA.hitStopRaw.value` 与 `hitStopRawUncertain: this.profile.lineA.hitStopRaw.uncertain !== false`（t65 新字段）；保留 `for (const w of pHit.warnings) warnOnce('phitwarn:'+w)` 与 `for (const w of fb.warnings) warnOnce('t49:'+w)`（去重）。t65 的 `resolvePlayerHurtFeedback` 现于 warnings 内输出 `[t65/A-12] … hitStopRaw=<原值>（uncertain/provisional 或 已校准）→ delay=…、accel=…`。
- 测试：`T66-A12`（`computeHitReaction` hitStopRaw 60 vs 120 → delayMs 变化，120>60；`resolvePlayerHurtFeedback` 告警含 `t65/A-12`+`hitStopRaw=60`+`uncertain`+`t49`，`hitStopRaw:120,uncertain:false` → `已校准`；accel 随变体变化；源码含 `hitStopRaw: this.profile.lineA.hitStopRaw.value`、`hitStopRawUncertain: … !== false`、两个 warnOnce 循环）。

### 15.5 B-04：攻击力自造下限移除；`.skl [level info]` 缺行改走 resolveSkillMultiplierFromLevelInfo(null) 告警
- 技能：`rawAtk = Math.max(pctx.physAtk, pctx.magAtk)`（删 `65 + selfLevel*22`，旧值无来源、托底低属性角色）；普攻：`baseAtk = Math.max(pctx.physAtk, pctx.magAtk)`（删 `45 + selfLevel*18`）；各 `warnOnce('t66:attack-floor-removed[:normal]', '[t66/B-04] … 自造下限…已移除…现取 max(physAtk, magAtk)')`。
- `else` 分支（`.skl [level info]` 行缺失/未就绪）：改走 `const mul = resolveSkillMultiplierFromLevelInfo(null, mulW, mulF)` → `baseSkillDmg = round((rawAtk × mul.multiplier + mul.flatBonus) × buffMul)`（回退 multiplier 1 / flat 0），`warnOnce('skillmul:'+w)` + `warnOnce('t66:B04-skill-fallback', …)`。旧 inline `rawAtk × (1.65 + 0.13×Lv)` 无告警公式移除。
- 测试：`T66-B04`（源码断言 + `resolveSkillMultiplierFromLevelInfo(null)`→1/0+warning+fallbackUsed；行为：harness `selfLevel=1, physAtk=10, magAtk=10` → `performNormalAttack` → `activeAction.baseDamage===10`（旧 63 托底），warns 含 `t66/B-04`）。

### 15.6 B-05：状态异常/潜能爆发数值移入显式回退表（profile.statusEffects 可覆盖）+ 逐项告警
- 新增导出 `T66_STATUS_FALLBACKS`（7 键，带 source/note，均标 provisional）：`ext:status.electro.durationMs`=8000、`ext:status.electro.bonusPct`=0.24、`ext:status.electro.bonusMin`=12、`ext:status.freeze.durationMs`=3500、`ext:status.stun.durationMs`=2400、`ext:buff.miracleVision.mul`=1.26、`ext:buff.miracleVision.durationMs`=35000；新增 `resolveT66StatusEffects(profile)`：读 `(profile as any).statusEffects`（可选覆盖 T66StatusEffects：electroDurationMs/electroBonusPct/electroBonusMin/freezeDurationMs/stunDurationMs/miracleVisionMul/miracleVisionDurationMs）→ 覆盖则告警「profile.statusEffects 覆盖」，缺省用回退表并逐项告警（含键名/值/来源）。
- 引擎消费点：`castPlayerSkill` 入口 `const statFx = resolveT66StatusEffects(this.versionProfile)` + `warnOnce('t66:stat:'+w)`；`buffMul = miracleVisionMs>0 ? statFx.values.miracleVisionMul : 1.0`；潜能爆发 `miracleVisionMs = statFx.values.miracleVisionDurationMs`；`damageSingleMonster` 的 statusKind 分支 `fx.values.electroDurationMs/electroBonusPct/electroBonusMin/freezeDurationMs/stunDurationMs`（`if (statusKind)` 包裹，逐项 warnOnce）。**未做**：`.atk [active status]`/`.skl` 接线（未实证；显式回退 + 告警 + 可覆盖，登记待迁入 combat.ts `PROVISIONAL_FALLBACKS`）。
- 测试：`T66-B05`（7 默认值 + 逐项告警；profile.statusEffects 覆盖→1234/0.5/7/444/555/2.0/777 + 覆盖告警；源码不含 8000/3500/2400/1.26/35000 硬编码、含 5 处 `fx.values.*`/`statFx.values.*`）。

### 15.7 B-07 / B-08 / B-10：矩形判定、`maxHoldMs`、fallback 帧窗逐处告警登记（未假称已数据化）
- **B-07**：`this.applyHitboxDamage(` 实测 15 处，逐处前置 `warnOnce('t66:skill-rect:<tag>', '[t66/B-07] 矩形命中判定回退（<技能/动作>）…provisional（无 0x0F 帧框/投射物或爆炸类效果；登记 docs/impl/battle-feel.md §15）')`，tag：`dashattack`、`jumpattack-swordman`、`gunner#4#7#3-no-frame`、`generic-class-skill`、`skill#34-subweapon-draw`、`flamethrower#13#36`、`punisher#6-splash`、`laser#39#41`、`projectile:quantum_warhead`、`projectile:steyr_stuck`、`projectile:stinger_sub`、`projectile:satellite_beam`、`projectile:grenade`、`projectile:extruder_ball`、`projectile:cannon`。**这 15 处仍为硬编码矩形判定（未接 `.ani 0x0F`）**。剩余矩形清单 = 上列 15 处（含 4 处单行调用：stinger_sub、satellite_beam、extruder_ball、cannon）。
- **B-08**：`maxHoldMs:` 实测 15 处（14 数值/`isBoost` 三元 + `genDur ? … : 360`），逐技能前置 `warnOnce('t66:skill-hold:<tag>', '[t66/B-08] 技能 <名> maxHoldMs=<v> 为 web 现状字面量（蓄力/连射/维持时长；无 .ani/.skl 数据可接；provisional…）')`，tag：`skill#62-miracle-vision`(520)、`skill#39-laser`(2400)、`skill#36-focus`(isBoost?4200:2600)、`skill#12-gatling`(2000)、`skill#14-bbq`(1350)、`skill#40-antitank`(560)、`skill#45-quantum`(520)、`skill#71-compressed`(2200)、`skill#75#80-steyr`(560)、`skill#73-cannon`(1200)、`skill#54-satellite`(560)、`skill#6-punisher`(1150)、`skill#58-freeze-grenade`(320)、`skill#47-lifting`(280)、`generic-class-skill`(genDur?…:360)。已数据化 3 处（`dashTiming.baseMs`、`comboTiming.baseMs`、`skTiming.baseMs`）未动。**数值未改**。
- **B-10**：`stepMeleeFrameHitFor` 三个 fallback 分支逐处带动作名 `warnOnce`：`t66:b10-fallback:${stem}:localbox`（`.ani` 未就绪 + `melee.fallbackBox` 局部框）、`…:${stem}:profile`（`.ani` 未就绪 attack1/2 → profile.playerAttack1/2Fallback）、`…:${stem}:frame2to5`（`.ani` 就绪但无 0x0F 帧框、帧 2..5 → profile fallback）。帧窗边界 `frameIdx >= 2 && frameIdx <= 5` 保留。数据层 B-10 标注由 t65。

### 15.9 t65 接口接入（17:06 追加；t65 已 completed）
- **B-09 消费点**：`stepMeleeFrameHitFor` 先 `resolveMeleeYTolerance({profile, warnings, fallbackUsed})` 取容差（profile 可选 `combat.meleeAttack.verticalTolerancePx`；缺省回退 `ext:player.melee.verticalTolerancePx`=42），warnings 逐条 `warnOnce('t66:b09-melee-tol:'+w)` + 一条来源说明 `t66:b09-melee-tol:info`；再 `meleeAttackYHalfDepth({boxHalfH,targetHalfH,tolerance})`。边界不变（42 保证内/43 因 +2 余量仍可中/44 起不中）。
- **B-02/B-03 消费点**：`setPhysicsProfile` → `warnLineAProvisional(profile)`：`profile.lineAProvisional ?? collectLineAProvisionalItems(profile)` 逐项 `warnOnce('lineA:'+it.key+':'+it.name, it.warning)`（hitStopRaw/fallbacks/downTicks/invuln 等 provisional/uncertain 项逐项可见）。
- **B-10 帧窗**：`isPlayerAttackFallbackFrame(frameIdx, hb.playerAttackFrameWindow ?? [2,5])`（profile 覆盖 `lineA.hitboxes.playerAttackFrameWindow`；默认 [2,5]）。
- **B-18/B-19 消费点**：`loadDungeonDef(...).then(def=>…)` 内 `def?.warnings` 逐项 `warnOnce('greed:'+w, w)`；`onDungeonRoom` 的 `mobDefs` 后 `md?.warnings` 逐项 `warnOnce('mobdefaults:'+w, w)`。
- 未消费 t65 的 `decision.moveYScale/moveStopDxPx/moveStopDyPx`（引擎已用 `decision.dx/dy`，同源无需再取）。
### 15.8 t66 未完成 / 遗留（如实）
- **B-11 / B-12 / B-13 未数据化（留待 P1 数据化批，captain 另建任务）**：20+ 技能倍率字面量、连发/弹量/反冲/浮空/爆炸等运行参数、枪手子弹 speed/range/pierce 与 `pierceLeft` 99/999；t66 未改这些数值，也未逐项登记（除 B-07/B-08 的 15+15 处）。
- **E-06 `.atk` 接线 / B-21 damageRoll** 留数据化批；**A-07/A-10/A-13、B-14..B-17/B-20/B-22、E-01..E-05/E-07..E-14** 留 P2 批。
- **B-05 仍 provisional**（未接 `.atk [active status]`/`.skl`；T66_STATUS_FALLBACKS 在 dungeonEngine.ts 内，未迁 combat.ts `PROVISIONAL_FALLBACKS`——t65 写范围）。
- **B-07 仍 15 处矩形、B-08 仍 15 处字面量**（仅登记 + 告警，不是数据化）。
- **tracked `dist/` 未重建**（按约定由 captain 统一重建）：baseline 13/14、run-acceptance 14/15（323/324）；重建后应 15/15、324/324。
- **门禁脚本 t67 半成品**（16:55 版 `stripSource` 返回对象、调用方仍按数组索引）运行时 TypeError；非 t66 范围，待 t67 修好后复跑。R4 3 条（dungeonEngine.ts:4740-4742）已由 t66 消除（中途快照 warnings 15→13）。

## 16. t80 修复清单（全盘审计 self-audit-2 引擎层：SA2-07 / SA2-05 / SA2-06 / SA2-02）

> 任务 t80（web-engineer-1，attempt `28138ec4-53a9-432a-8409-9ae0a13d9b27`）；依赖 t78，t79 合流后验证。证据与快照见 `docs/verify/line-a/t80-engine-audit.md`；新测试 `tests/battle/t80-engine-audit.test.ts` 7/7。

### 16.1 SA2-07 lineA provisional 告警真实启动可见且只一次
- `PvfDungeonEngine` 构造器在赋值 profile 后调用 `this.warnLineAProvisional(this.profile)`（21 条 `[lineA:*]` 逐项 `warnOnce`，实例级 `warnedCombat` 去重）。
- `main.ts` 启动 warnings 循环跳过 `[lineA:*]`（由引擎统一输出，避免 `:516` 与引擎重复）；`new PvfDungeonEngine(...)` 之后补 `this.dungeon.setPhysicsProfile(this.physicsProfile)`（构造后注入；同 profile 再调被 warnOnce 去重）。
- 行为无变化（仅告警可见性）；旧 `main.setPhysicsProfile`(:510) 早于 new 的 no-op 顺序保留（其仍负责 `this.physicsProfile = profile` 供 input/构造使用）。

### 16.2 SA2-05 怪物受击硬直 hitRecovery（显式回退 + 异常值 + 死代码接入）
- 新增引擎内显式回退表 `T80_HIT_RECOVERY_FALLBACKS = { outlierMaxMs: 20000, defaultPolicy: 'pc-evidence', … }`（不新增 combat.ts 键）；`sanitizeT80MonsterHitRecovery`（缺失→profile 500 兜底；>20000（真实 max 9.6M nugol）→clamp 20000+告警；<0→0+告警）；`resolveT80MonsterHitstun`（默认 pc-evidence：damage/down 沿用 `computeHitReaction.delayMs=199ms`，**显式告警** `hitRecovery not consumed for damage/down（reaction class N）`；`profile.lineA.hitRecoveryPolicy='web-formula'` opt-in → `resolveMonsterHitstunMs` 旧 web 自造公式 `clamp(520−0.22×rec,220,560)` 覆盖 delay，provisional 告警 + `fallbackUsed` 登记，死代码接入）。
- 行为：默认 damage/down 仍 199ms（sub_5062F0 class 1/2 不看 hitRecovery；t3 U6 未证怪物沿用）；新增告警/异常 clamp；opt-in 下 hitRecovery 500→410、1400→220。
- 注意：未改 physicsProfile.ts；`hit.delayMs` 名称保留（physics R2-A4 源码断言锁定），策略覆盖时写回 `hit.delayMs`；`mob.hitstunMs/hurtTicks/aiCooldownMs` 用最终 delay。

### 16.3 SA2-06 `.atk [push aside]` / 技能 knockbackX → 受击初速 —— **t83（round-7 F1/F5）已更正**
> **t83 更正（2027-01-01）**：t80 原实现默认对 `knockbackX>0` 用 `|knockbackX|×3.6` 覆盖 reaction 初速 800/400，被 round-7 F1 判为阻断（R9：未实证公式替换已实证行为）。现**默认恢复 reaction 800/400（不消费 knockbackX）**；仅 `lineA.pushAsidePolicy='legacy-go-times-3.6'`（opt-in，别名 `'web-go-times-3.6'`）才用 `|knockbackX|×3.6` + 告警 + `fallbackUsed` 登记；负值（48 个，min −850）文案区分并回退 reaction 原速登记待校准。详见 `docs/verify/line-a/t83-engine-f1-f5.md`。
- `T80_PUSH_ASIDE_FALLBACKS = { speedPerUnit: 3.6, defaultPolicy: 'reaction', optInPolicy: 'legacy-go-times-3.6', … }` 与 `resolveT80MonsterKnockbackSpeed`：默认 `'reaction'`/未设 → `speed = reaction 原速`（damage 800 / down 400；`kb>0` 仅告警「未消费（默认 reaction；opt-in …）」+ 登记 `ext:t80.pushAside.reactionDefault`；`kb=0/缺失` → 「0/缺失」回退；`kb<0` → 「负值（语义未评估）」回退 + 登记 `ext:t80.pushAside.negativeUnresolved`）。仅显式 opt-in `legacy-go-times-3.6` 且 `kb>0` → `|kb|×3.6`（旧 Go 近似，provisional/未实证）+ 告警 + 登记 `ext:t80.pushAside.legacyGoTimes3_6`。
- `mob.vx = dir * hitSpeedUsed`；`knockbackAccel` 按最终 speed/delay 同式重算 `-trunc(knockbackDecelPerMs×speed/delay)`：默认即旧实现（800/199 → −4020；down 400/199 → −2010）；opt-in 下如 360/199 → −1809、108/199 → −542。硬直不变 199ms。`damageSingleMonster` 函数体引用 `knockbackX`（`resolveT80MonsterKnockbackSpeed` 调用传 `knockbackX`）。
- 已实证：reaction 初速 800/400（sub_5062F0 class 1/2）、减速同式、`[push aside]` 为 `.atk` 字段但消费点未定位（§11#9）；provisional/未实证：×3.6（旧 Go 近似）与 pushAside 覆盖 reaction 基速语义 → **默认不采用**，仅 opt-in。

### 16.4 SA2-02 attackSpeed ÷ scale 回退
- monsterAi.ts `decideMonsterAction`：默认 `legacy` 不缩放（`scaleMs` 不除 scale、冷却 `attackDelayMs×(jMin+draw×jRange)` 不除 scale）；`windup/total` 取 `.ani` 帧时序或 220/520；仅 `profile.monster.attackSpeed.scalePolicy='divide'` 显式 opt-in 恢复 ÷scale（provisional）。
- 每决策告警 `[monster.attackSpeed] t80/SA2-02：… legacy …` + `fallbackUsed.push('ext:monster.attackSpeed.scalePolicy')`；新增诊断字段 `attackSpeedScalePolicy`、`attackSpeedScaleApplied`（`attackSpeedScale` 仍诊断输出 0.4 等）。
- 行为（goblin 400）：550/1300/冷却 3750 → **220/520/1500**；`.ani` 240/520（不再 ÷0.4）；botticelli 1000 不变；permilleBase=500 变体 legacy 仍 220/520。
- 旧断言更新：`tests/data-pvf/combatMonster.test.ts`（slowHit*/RB-05 slowTick）、`t48CombatData.test.ts`、`t55AttackAni.test.ts`、`tests/battle/t55-monster.test.ts`（T55-ATTACK-ANI* 两处）——清单见 `t80-engine-audit.md` §6。**未改的失配**：`tests/acceptance/data-acceptance.test.ts` AI-06（t43 范围，待 test-engineer 同步）；SKILL-04/10 为 t79 冷却改动所致，非 t80。

### 16.5 验证与遗留（t80）
- tsc 0；battle 68/68；data-pvf 149/149；physics 33/33（run-acceptance 43/43）；integration 11/11；wasm 5/1140/0；t80 新测 7/7；临时 build 0；run-acceptance 14/16、348/351（acceptance 39/41 = AI-06(t80 预期回退)+SKILL-04/10(t79)；baseline 13/14 = tracked dist 未重建）。
- 主门禁默认/`--strict`/`--all-src` exit 0（`blockers=0 warnings=0 infos=50`）；自检 16/16；行为门禁默认/`--strict` exit 0（blockers 0/warnings 0，moveSpeed stats drift 0/zeroLift 0/overDash 0/stepOverStop 0/ratioRange 1..1，sanity 8 项 outOfRange 0）；`--demo t48` exit 2（期望）。
- 遗留：PC 真实攻速换算/硬直公式/击退公式仍未实证（默认回退旧 Web/旧 Go 显式 provisional，profile opt-in 可切换）；`wiring-audit` AI-08 现 observed（pendingUnexpectedlyFixed，脚本不失败，待 t43/test-engineer 同步）；tracked dist 未重建。
