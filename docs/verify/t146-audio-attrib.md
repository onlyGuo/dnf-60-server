# t146：t145 浏览器实测 6 项「未观测到 / 未达成」只读归因

- 任务：**t146**（web-auditor，attempt `9c40d1cd-714c-403e-9d74-350daadee7d0`）
- 性质：**只读归因，不修复**；只新增本文件。未改源码、测试、dist、DB、Java、PVF 或其它报告。
- 对照输入：`docs/verify/t145-browser-e2e.md`（t145，dist `index-8pATNjAV.js` 799,347 B，16:00 构建）、`analysis/e2e-final11/README.md` 与 `raw/*`。
- **快照说明**：t147（web-engineer-2）在 17:22–17:35 并行修改了 `dungeonEngine.ts`、`main.ts`、`pvfCatalog.ts`、`pvfWorker.ts`、`resourceManager.ts`、`audio.ts`、`chrParser.ts` 并新增 `weaponAudioTags.ts`。t145 实测所用 dist（16:00）**不含 t147**（实测 `weaponWav=false`、`t147=false`、`ITEM_PICK=false`、`GOLD_DROP=false`、`playPlayerSfx=true`）。下文代码行号以 **t145 当时快照**为准（`dungeonEngine.ts` 15:41 6,683 行版本），函数名用于在 t147 后重新定位。

---

## 0. 结论速览

| # | t145 未观测/未达成项 | 一句话归因 | 类别 | 确定度 |
|---|---|---|---|---|
| 1 | 怪物受击/死亡/出现音效未观测 | 洛兰真实 `.mob`（id 1/2/11）**没有任何 sound 字段**，代码接线正确但数据无音可播 | 数据无字段（非 bug） | 高 |
| 2 | 暴击「暴击 N」未出现 | 暴击率 28%，x3 四次命中全部不暴击概率 `0.72^4 ≈ 26.9%`，属采样未中 | 概率未中 | 高 |
| 3a | 受击闪白未观察到 | 致死分支直接把怪设 `dead`，不经过 `hit` 态；**致死一击代码跳过闪白** | 缺陷候选（待 PC 实测） | 高 |
| 3b | 命中火花未辨认 | 火花在致死一击也会生成，`slashsmall1.ani` 已预载；属 35ms 抓帧 + 800×600 压缩下不可辨 | 抓帧不可辨（非缺口） | 中 |
| 4 | 3 击 100% SSS 未触发 | 4 只怪几乎同 tick 被秒，第 3 击的 SSS 窗口在约 30ms 内被第 4 击覆盖，35ms 抓帧抓不到 | 可达但窗口过短 | 高 |
| 5 | 剑士 #46/#8/#5/#77 只覆盖 2 个 | 只读 DB 确认 A 槽/Z 键 = **skillId 5（鬼斩）**、S 槽 = **skillId 46（上挑）**；角色未学 #8/#77 | 数据/角色限制 | 高 |
| 6 | 跳跃音、死亡音、普攻命中音、技能音、金币音未观测 | 分属「按键未触发」「玩家未死」「`.atk` 无 hit wav」「技能 ani 无帧 sound + 技能 hitWav 未接」「未发生拾取 + t137 未接」 | 混合：未触发/数据无/遗留 | 高 |

---

## 1. 怪物受击/死亡/出现音效未观测 → 数据无字段，非 t137 接线 bug

**证据**：
- 修复后的真实 PVF 扫描（`monster/monster.lst`，1,054 个 id，脚本 `%TEMP%\t146_sm2.py`）：有任一 sound 字段的 `.mob` 共 **500** 个；`monster/goblin/goblin.mob`（id 1）、`goblinthrower.mob`（id 2）、`monster/tau/tauarmy.mob`（id 11）均**没有任何 sound 字段**（goblinthrower 仅 `[throw sound] THROW_STONE`）。
- 洛兰 `dungeon/act1/lorien.dgn`（名称 `<2::name_120>` = 「洛兰」）的 `mapPool(1)` 只取洛兰文件夹地图；`map/lorien/*.map` 35 张的 `[monster]` 首列只有 mobId **1（138 行）、2（46 行）、11（3 行）**；`map/test_lorien/` 也仅为 1/2/11/7。服务端 `DungeonCatalog.mapPool`（`DungeonCatalog.java:539-549`）按 `m.dungeonIds.contains(dungeonId)` 或同 `folderKey` 过滤，并排除 `isQuestOrSpecialMap`。
- 接线现状（t145 快照，当前源码仍在）：
  - 出现音：`dungeonEngine.ts:1722` `def?.appearSound → playSfxTag`
  - 受击音：`:5416` `mob.hp > 0 && mob.def?.damageSound → playSfxTag`
  - 死亡音：`:5513` `mob.def?.dieSound → playSfxTag`
  - 怪物攻击音：`:5871`
  - 解析：`mobParser.ts:65-69` 字段定义、`:352-367` 解析、`:470-472` 返回；`pvfCatalog.ts:3286-3290` 传入 `PvfMonsterDef`；`R_` 随机组 t137 已接（`audioTags.random`）。
- 带字段的怪（示例）：`61726 richgoblin.mob`（R_GOBLIN_DMG/DIE）、`61410 foreman_gonlin.mob`、`61715 throw_goblin.mob`、`61713 kinggalok.mob`（全五声）、`65005–65008` 等。它们集中在哥布林王国（`dungeon/impossible/goblinkingdom.dgn`：`[minimum required level] 60`、`[basis level] 60`、`[necessary party] 3`、`[dimension dungeon] 1 3`）等其它副本/地图，共 627 张地图含 sound 怪；本次未确认现有 E2EProbe（单人）能到达其中任一。
- 因此 t145「未观测到怪物音」是**预期行为**，不计缺陷。t134 的 AUD-28/29/30 接线已在 t137 实现，只能用带字段的怪才能实测。

**待办**（不属本轮）：① 若需浏览器实证，需 captain 决定是否授权用带 3 人队的角色数据或 GM 方式进入哥布林王国（会改角色进度/DB，不在 t146 只读范围）；② 否则以 t137 的 stub 单测 + 代码审计为证，或用纯单测断言 `damageSingleMonster` 在 `hp>0` 播 damageSound、致死播 dieSound、`onDungeonRoom` 播 appearSound。

---

## 2. 暴击「暴击 N」未触发 → 可达，概率未中

**证据**：
- `data-pvf/combat.ts:401` `const crit = draw() < effectiveCritRate`；`draw` = `args.rng ?? Math.random`（`:318-323`），无等级差/压制项。
- `ch12.profile.json` 的 `combat.crit.rate = {status:"unverified", value:null}` → `resolveCoef` 回退 `combat.ts:25` 的默认 **0.28**；`critMultiplier` 回退 1.5（`:26`）。`backAttack` 未 verified → 保持主率 0.28（`:370-399`）。
- `dungeonEngine.ts:5363` `computeDamage({profile, attackPower: baseDamage, backAttack: isBackHit})` 未传 rng/critRate → 随机走 `Math.random`。
- `dungeonEngine.ts:5430` `crit ? '暴击 '+dmg : String(dmg)`；t145 的 dist 含「暴击 」（`true`）。t145 x3 共 4 次击杀/4 次命中，全部不暴击概率 `0.72^4 = 26.87%`，属正常样本。
- 不存在「Lv60 打 Lv1 被钳到 0」的代码。

**下一轮**：多次攻击/多怪扩大样本，统计暴击率应接近 28%；若由 captain 决定接 profile 覆盖 0.28，须注明「0.28 是 web 现状回退值，PC 暴击率公式 t2 §5.3 未定位，不得写成 PC 事实」。

---

## 3. 受击闪白 / 命中火花

### 3a 闪白：致死路径代码跳过（缺陷候选）
- `monsterHitFlashAlpha`（`dungeonEngine.ts:991-996`）：`if (state !== 'hit') return 0`；仅 `hit` 且 `stateMs < 200ms`（`MONSTER_HIT_FLASH_MS_DEFAULT=200`，峰值 0.6，线性衰减）。
- `damageSingleMonster` 致死分支 `:5506-5514` 直接 `mob.state='dead'; stateMs=0`（不经过 `hit`）；非致死 `:5515-5528` 才设 `hit`/`down`。
- **Lv60 一击秒杀 → 确实跳过闪白**。PC 致死瞬间是否闪白未实测；属表现差异/缺陷候选，**不在本轮改码**。t145 x3 的 876/918/933 帧未见闪白与此一致。

### 3b 火花：代码可达且致死也生成，未辨认为抓帧问题
- `damageSingleMonster` 本身不生成火花；调用方在伤害后生成：普攻近战 `:5281 → :5295-5302`，`t138Covered = selfJob===0 && stem ∈ attack1/2/3` → `NORMAL_ATTACK_HIT_FX[0] = 'common/hiteffect/animation/slashsmall1.ani'`（`skillPresentation.ts:192-194`）；否则 `spawnDefaultHitFx`（`updefault.ani`，`dungeonEngine.ts:1000`）。通用 `applyHitboxDamage` `:5113-5114`。
- `spawnHitFxAt`（`:5129-5141`）`maxLifeMs = ani.totalMs`（`slashsmall1` = 200ms、3 帧；`updefault` = 240ms、4 帧），**无 hp/致死判断 → 致死一击也生成**。
- 渲染 `:6670-6684` yDraw `drawAniAt`（缓存未命中 `pvfCatalog.ts:2278-2279` 返回 `drawn=false`）；预载 `dungeonEngine.ts:1254-1259` → `preloadEffectAnis([...GUNNER_COMBAT_ANIS, ...skillPresentationPreloadAnis()])`，`skillPresentation.ts:199-208` 含 `NORMAL_ATTACK_HIT_FX` 与 `hitAni` → `slashsmall1` 已预载（`pvfCatalog.ts:3439-3452` readAnis + loadImg）。
- 抓帧数据：`t145-x3/frames.json` 238 帧/9000ms，帧间隔 min 6 / p25 26 / **median 35ms** / p75 46 / max 124；`keys:["None"]`。命中时刻附近 876/918/933ms 未辨出火花；放大图 `hitnum-0038_01518ms.png`、`hitnum-0039_01584ms.png` 只见重叠白字伤害数字（229/220/227）与玩家挥剑姿态。200ms 窗口仅覆盖约 5–6 帧，且重叠与压缩使小尺寸特效不可辨。
- 结论：**不是代码跳过**，是抓帧/可辨度问题；t139 自认 provisional/未浏览器实测。

**下一轮**：≥60fps 录屏 + 命中区域裁剪/像素差；或让单怪不死（低伤武器）后抓帧；或只读调试确认 `aniVfxs` 被 push 且 `drawn=true`。

---

## 4. 3 击 100% SSS 未触发 → 可达，窗口极短被第 4 击覆盖

**证据**：
- `COMBO_KILL_RATE_SAMPLES = [{comboCount:0,pct:0},{comboCount:3,pct:100}]`（`dungeonEngine.ts:934-937`）；`resolveComboKillRatePct`（`:939-949`）命中样本→`pc-sample`，否则旧公式 `bonusTechHits*100/totalHitsDealt`（clamp 0..100）。
- `resolveLiveRankIdx`（`:955-…`）：无命中无击杀→F(8)；`comboCount===3 && pct>=100`→SSS(0)；否则旧公式 + `warnOnce`（`:2041-2057`）。
- `comboCount++` 在每次 `damageSingleMonster` 命中（`:5422`）；`comboExpireMs=2800`（`:5424`）；衰减 `:2197-2199`。HUD 绘制 `:7070-7079`（`comboCount>=2` 才画 `N Hit Combo!`）、`:7084-7091`。
- t145 x3 时间线：`startedAt 08:25:33.037Z`；4 个 `1:42`（`ASoACAAAANI=`）回包在 `08:25:33.907Z`（1 条）与 `.948Z`（3 条），对应 4 只怪几乎同 tick 死亡。comboCount 0→4 在一两 tick 内；第 3 击的 SSS(100%) 状态只持续到第 4 击（约 30ms），35ms 中位抓帧几乎必跳过。`[t139] 连击数 4 不在样本 → 回退旧公式` 告警位于 `08:25:33.907Z`。t145 抓到的帧 876/918/933 是 0%/F，2139ms 是 `4 Hit/50% F`（旧公式）。
- t139 已记录「3 击 SSS→4 击掉档」非单调（`docs/verify/t139-impact-batch1.md` §遗留；PC 4 击 HUD 未观测）。

**下一轮**：不要一次秒 4 只怪；对单怪连续命中 3 击，第 3 击后停手，在 HUD 区域抓帧/60fps 录屏；期望 3 击显示 `3 Hit Combo!`、`100% 连击杀伤率`、`SSS`，且无 `[t139]` 告警（告警只在 4+ 击出现）。

---

## 5. 技能只测 A/S 槽 → 只读 DB 确认 A/Z=#5 鬼斩、S=#46 上挑

**方法**：从 `target/dnf-cn-server-1.2.13.jar` 的 `BOOT-INF/lib/mysql-connector-j-26.10.0.jar` 解压驱动到 `%TEMP%\t146_db`，用 JDK 27 运行只读 `SELECT`（`QuerySkills.java` / `QueryMore.java`，凭据来自 `config/.db-secrets.txt`，未回显）。**未改 DB**。

**DB 结果**：`characters id=10002 name=E2EProbe job=0 grow_type=0 awakening=0 level=60 sp=2000`；`character_skills tree=0` 共 11 行：**skill 5 lvl1 slot 0**、**skill 46 lvl1 slot 1**、48 lvl1 slot 48、181 lvl2 slot174、182 lvl2 slot175、184 lvl1 slot176、173 lvl1 slot177、179 lvl7 slot178、169 lvl1 slot179、170 lvl1 slot180、174 lvl1 slot181。无其它 E2E% 角色；无任何角色学 skill 8/77。

**客户端映射**：
- `main.ts:1372-1390 onSkills`（0:19 回调）把 slot 0..5 放入 `quickSkills`（A..H）；`dungeonEngine.ts:2325-2332` `KeyA..KeyH → quickSkills.get(0..5)`；`:2341-2346` **KeyZ 取 `quickSkills.get(0)`（A 槽）**（兜底 `get(0) ?? 第一个 ?? 硬编码`）。
- `data-pvf/skillPresentation.ts`：`:88-99 '0:5'` = **鬼斩**（hardattack/hardattackchargeafter，950/650ms，段特效 hardattack1/2，hitAni darkhit1）；`:48-59 '0:46'` = **上挑**（upperslashafter，500ms，特效 vaneslash/upper.ani，hitAni slashsmall1）；`:100-122 '0:77'` = 月光斩；`:62-83 '0:8'` = 三段斩；`:125-… '2:12'`、`2:14`、`5:14`、`2:47` 为枪手技能。
- 因此 t145 的「Z/A 紫黑月牙」= **#5 鬼斩**（t145 备注的 #77 猜测不成立）；「S 举剑蓄力/上挑」= **#46 上挑**。已实测 2 技能（0:5、0:46）。

**未能测**：#8 三段斩、#77 月光斩（角色未学，无 DB 改动无法测）；枪手 2:12/2:14/5:14/2:47（E2EProbe job=0 剑士）；技能 48（取消上挑，slot48 非快捷栏，亦不在表现表）。均需经批准的 DB 改动或不同角色，超出 t146 只读范围。

**技能音效**：`skillPresentation` 的 0:5/0:46 动作 ani 与特效 ani 经 `ani_parser_v2` 检查均**无 `0x10` sound 帧**（hardattack 18 帧 950ms、hardattackchargeafter 11 帧 650ms、upperslashafter 5 帧 500ms、vaneslash/upper 5 帧 350ms、hardattack1/2 各 8 帧 550ms、slashsmall1 3 帧 200ms、darkhit1 6 帧 198ms、updefault 4 帧 240ms）。t137 的 `.ani` 帧 sound 接线（`dungeonEngine.ts:2137-2151`）对这两个技能无帧可播；技能近战 `hitWav` 未接（`melee` 构造 `:3830-3865` 不带 hitWav；t137 §4 明确不做）。所以 t145「技能无音效」= **数据无帧 sound + 技能 melee hitWav 未接**，不是 loadAudio 漏。属 t134 AUD-10/11/12/13 遗留。

---

## 6. 其它未观测项归类

| 项 | 归类 | 证据 |
|---|---|---|
| 跳跃 `SM_JUMP` | 未触发（不是缺口） | `dungeonEngine.ts:2303 playPlayerSfx(job,'jump')`；`playerAudioTags.ts` job0 jump=`SM_JUMP`。t145 x3 `keys:["None"]`、events 无 KeyC/跳跃（仅启动期 `[lineA:jumpVzFallbackPxPerSec]` 告警）。 |
| 玩家死亡 `SM_DIE` | 未触发 | `:5773 playPlayerSfx(job,'die')`（job0 SM_DIE）；t145 玩家未死亡（x1 仅 -17 红字，未用复活币）。 |
| 普攻命中 `hitWav` | 数据无字段 | 剑士 `attack1/2/3.atk` 均无 `[hit wav]`（实测 false）；reaction = damage/damage/down，lift up 30/0/300，push aside 30/30/40，damage bonus -15/—/+20。剑士 85 个 atk 中 37 个带 hit wav（tripleslash1..5=R_SQUARESWDC_HIT、upperslash/upperslashafter=R_SLESSSWDA_HIT、rapidmoveslash=JAKYEOL_HIT、gorecross、chargecrash 等）。普攻挥砍已有 `R_SM_ATK`（t145 通过）；玩家受击 `STAFF_HIT`（怪木棒 atk）通过。t147 正在补 `.chr [weapon wav]`（t145 dist 无）。 |
| `.ani` 帧 sound | 已接但本轮 ani 无数据 | `dungeonEngine.ts:2137-2151`；0:5/0:46 的 ani 全无 sound（见 §5）。t134 的 812 个有 sound ani 属其它技能/怪物。 |
| 金币/物品拾取音 | 未触发 + t137 未接 | t145 `0:39=0`、画面无 `+N 金币`/获得提示。t137 §4 明确未接 `ITEM_PICK`/`CLICK_BUTTON1`；当前源码 `dungeonEngine.ts:1869/1900` 已出现 t147 拾取成功音，但 t145 dist 的 `ITEM_PICK/GOLD_DROP` 均为 false。t134 AUD-20/21/24 是当时真缺口（t147 进行中）。 |
| UI 音 | 真缺口（t134 遗留） | t137 明确不做 `CLICK_BUTTON1`；t145 未覆盖 UI 音。 |
| 技能 melee hitWav | 真缺口（t134 遗留） | 见 §5；0:5/0:46 数据无帧 sound 且未接 hitWav。 |
| `.act [SOUND]`、AMBIENT、GROUP 循环、环境音 | 真缺口（t134 遗留） | t137 §4 L117 明确不做；t145 未覆盖。 |
| `[throw sound] THROW_STONE`（GoblinThrower） | 数据有、未接的小缺口 | `goblinthrower.mob` 有 `[throw sound] THROW_STONE`；`mobParser` 无 throw case；`THROW_STONE` 在 audio.xml 为 EFFECT 且在某 RANDOM/GROUP 内（`t146_throw.cjs` 验证）。t134 未列。 |
| 错误/边界 | 无 audio 相关告警 | 未确认任何 audio console.warn（`warn-classify.txt`：`[audio]-related warns: 0 []`）。 |

---

## 7. 待建修复/验证任务清单（供 captain 立项；t146 不自行修复）

1. **致死一击闪白（缺陷候选，P2）**：`damageSingleMonster` 致死分支不进 `hit` 态 → 闪白永不出现。需先由 PC 实测/参考确认致死瞬间是否显示受击白，再决定让致死分支短暂保留闪白（或至少一帧受击白）。改 `dungeonEngine.ts:5506-5514` 附近。
2. **技能 melee `.atk hit wav` 未接（P2，t134 AUD-10/11 遗留）**：0:5 鬼斩、0:46 上挑等技能无音；0:5/0:46 的 ani 无帧 sound。需从技能 `.skl`/`.atk` 取 `[hit wav]` 并接到命中。可并入 t147 或另立任务；需先核实 `.skl`/技能 melee 的 hit wav 数据来源。
3. **拾取/金币/UI 音（t134 AUD-20/21/24）**：t137 未接，t147 正在做拾取音；UI `CLICK_BUTTON1` 等仍需排期验证。
4. **带字段怪浏览器实证（可选验证）**：优先查现有可进副本有无带 sound 怪；若 captain 批准，用临时/只读方式授权进哥布林王国（需 3 人/60 级）；否则用单测断言 damage/die/appear 接线 + 代码审计。
5. **t134 其余遗留**：`.act [SOUND]`、GROUP/AMBIENT 循环、音量/延迟/优先级、环境音、NPC 语音、`.skl` 技能音；`[throw sound]` 新增解析/接线。
6. **不改码的验证改进**：暴击多次采样（验证 ≈28%）；3 击单怪 + 停手 2.8s + HUD 抓帧（SSS 100%）；60fps 录屏/裁剪确认闪光火花；补测跳跃/死亡；如需 #8/#77/枪手技能，经批准再改角色数据。

---

## 8. 下一轮浏览器验证建议（具体动作）

1. **怪物音**：换到含带 sound 字段怪的副本（哥布林王国 `impossible01.map`，mapId 16100，怪 61409/61410 等；需 3 人队/60 级，先确认可达性），或在允许后临时授权；观察 `pmHook` 是否出现 `R_GOBLIN_DMG/R_GOBLIN_DIE` 等及实际播放。
2. **暴击**：多轮攻击/多只怪累积 ≥30 次命中，统计「暴击」出现次数 ≈28%；同时确认无等级压制逻辑。
3. **3 击 SSS**：只留 1 只怪，连续命中 3 次后停手，对 HUD 区域 60fps 录屏/逐帧截图，确认 `3 Hit Combo!`、`100% 连击杀伤率`、`SSS`。
4. **闪白/火花**：60fps 录屏（或对怪物/命中区域裁剪 + 帧间像素差）；用低伤武器让怪不死，确认 `hit` 态闪白；致死一击单独观察是否不闪（验证 §3a）。
5. **跳跃/死亡/金币**：按 C 跳跃验证 `SM_JUMP`；让角色死亡或使用复活币观察 `SM_DIE`；拾取物品/金币验证 t147 接线。
6. **技能**：如需 #8/#77 或枪手技能，需经批准调整角色技能数据（不在 t146 只读范围）。
7. **音频 hook**：`pmHook` 记录 `loadAudio` 标签与播放；t145 的 12 个 loadAudio 标签（5 BGM + NPC_SERIA_TALK_03 + SM_ATK_01/02/03 + SM_DMG_01/02/03 + STAFF_HIT）作为基线。

---

## 9. 确定度与限制

- 本报告基于**静态代码 + 真实 PVF 数据 + 只读 DB + t145 抓帧证据**；未在浏览器重放（除查看 t145 已有图片/帧列表）。
- t145 实测环境无物理声卡输出/自动播放限制，只能靠 hook/日志确认；本报告未改任何运行环境。
- t147 于 17:22–17:35 并行改源码，行号可能漂移；以函数名（`damageSingleMonster`、`monsterHitFlashAlpha`、`resolveLiveRankIdx`、`onSkills` 等）定位。t145 dist 定格 16:00 `index-8pATNjAV.js`（799,347 B，`f1fee8ec…`），不含 t147。
- DB 只读查询时间 17:1x；`character_skills` 结果仅代表查询时点；未改 DB、未创建/删除任何角色。
- 确定度：§1、§2、§4、§5、§6 高（直接数据/代码）；§3a 高（代码路径明确，但 PC 致死是否闪白未实测）；§3b 中（代码可达与预载确定，抓帧不可辨属于推断）。

---

## 10. 复现命令（不含凭据）

- PVF 只读脚本（Python，`web-client/tools/pvf_reader.py`）：`%TEMP%\t146_sm2.py`（sound 怪统计）、`t146_reach.py`（地图/副本）、`t146_gk.py`（哥布林王国）、`t146_react.py`（普攻 atk）、`t146_hitlist.py`（剑士 hit wav 清单）、`t146_fx.py`（ani sound）。
- DB 只读：`%TEMP%\t146_db\QuerySkills.java`（`characters`/`character_skills` 查询），凭据从 `config/.db-secrets.txt` 读入环境变量 `DNF_DB_*`（不打印）；JDK `D:\application\java\jdk-27.0.1.1+4\bin\java.exe`；驱动 `%TEMP%\t146_db\mysql-connector.jar`。
- t145 帧数据：`analysis/e2e-final11/raw/t145-x3/frames.json`（238 帧/9000ms，median 35ms，keys `None`）；图片 `raw/t145-x3/0021_00876ms.jpg`、`0022_00918ms.jpg`、`0023_00933ms.jpg`、`raw/hitnum-0038_01518ms.png`、`hitnum-0039_01584ms.png`。
- 关键源码（t145 快照行号）：`dungeonEngine.ts:934-949, 955+, 991-996, 1722, 2137-2151, 2197-2199, 2303, 2325-2346, 5113-5141, 5281-5302, 5363, 5416, 5422-5424, 5430, 5506-5528, 5773, 5871, 6670-6684, 7030-7091`；`combat.ts:25-26, 318-323, 370-401`；`skillPresentation.ts:48-122, 192-208`；`mobParser.ts:65-69, 352-367, 470-472`；`pvfCatalog.ts:2256-2281, 3286-3290, 3439-3452`。
