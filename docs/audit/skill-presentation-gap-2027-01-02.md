# 技能表现层全量审计：PC 技能动画/特效/音效 vs Web 当前实现（2027-01-02，t135）

> 任务 t135。起因：用户 2027-01-02 12:13 实机反馈「技能效果没有」。
> 范围：只读审计（不改产品源码/测试/dist）。样本：`web-client/src/dungeonEngine.ts`（6,857 行）等当前 TS、`game-files/ch12/Script.pvf`（205,111 条）、`analysis/ida` 既有结论（t2 `docs/reverse/combat-skill-damage.md`、t3 `docs/reverse/monster-dungeon-ai.md`、t95 `docs/reverse/attack-speed-frequency.md`）。
> 证据等级：`[TS]` = 当前源码行号；`[PVF]` = 真实 Script.pvf 原文/统计；`[IDA]` = 既有 IDA 实证；`[待证]` = 未定位/需动态确认。
> 本轮新增：`docs/verify/t135_skill_pvf_probe.py`、`t135_skill_pvf_probe2.py`、`t135_web_vs_pvf.py`、`t135_cast_branches.py`，输出 `docs/verify/t135/pvf_probe_out.txt`、`web_vs_pvf_out.txt`、`branches.json`。

---

## 0. 结论速览

| # | 结论 | 等级 |
|---:|---|---|
| 1 | **根因：`castPlayerSkill` 只有 `isGunner`（职业 2 枪手 / 5 AT枪手）的内联分支有技能专属动作、特效、投射物。所有非枪手职业（剑士、格斗、法师、圣职、盗贼、AT 格斗）的全部技能都落入唯一的「Generic PVF class skill execution」分支（L3514）：固定播 `attack2` 普攻动作、时长取 `attack2.ani`（或 360 ms 回退）、唯一特效 `passiveobject/common/animation/fireexplosion.ani`、硬编码矩形一次伤害、无技能音效。** 这就是用户看到「技能效果没有」的直接原因。 | `[TS]` 高 |
| 2 | 枪手侧也仅有 **21 个 skillId**（15 个 if 分支）有专属实现（3/4/6/7/12/13/14/36/39/40/45/47/54/56/57/58/62/71/73/75/80）；其余枪手技能（如 #8/#11/#41 等）以及 **全部非枪手技能** 共约 **1,330+ 个 `.skl`** 无专属表现。 | `[TS]` 高 + `[PVF]` |
| 3 | **全库 1,351 个 `.skl` 不含任何动画名/特效/音效字段**（无 `[effect]`/`[sound]`/`[animation]`/`[motion]` 标签）。表现相关字段只有 `[skill preloading image]`（524 个，图片 `.img`）与 `[skill under cooltime effect]`（85 个，冷却图标/效果）；两者 Web 均未消费（`sklParser.ts` 只把键列入 `KNOWN_KEYS`，`ParsedSkl` 无数值/资源字段）。技能动作/特效/音效的来源在别处（见 §1）。 | `[PVF]` 高 + `[TS]` |
| 4 | **PC 技能表现数据源**：技能动作名来自 `.chr` 的 motion 列表（`[attack motion]` 3 条、`[etc motion]` 115 条、`[ghost motion]` 2 条等）→ `character/<job>/animation/<name>.ani`；技能特效在 `character/<job>/effect/animation/**`（剑士 489、格斗 869、法师 464、盗贼 369、圣职 507 个 `.ani` 资源级样本）与 `passiveobject/character/<job>/**/*.obj`（对象脚本 `[basic motion]`/`[etc motion]` + `[attack info]`）；**命中音效来自 `.atk [hit wav]`（全库 3,570 个 `.atk` 中 3,078 个有，437 个不同 tag）与 `.chr [weapon wav]`**；`.act [SOUND]` 是怪物动作音（t95）。`.skl` 只提供数值/时序字段（`.skl` 有 939 个 `[cool time]`、363 个 `[casting time]`、196 个 `[shake screen]`、1,438 个 `[static data]`、1,858 个 `[level info]`）。 | `[PVF]` 高 + `[IDA]`（t2/t3/t95） |
| 5 | **音效覆盖 = 0 个技能**：`dungeonEngine.ts` 全文 `playSfxTag` 只在 3 处调用——地图 BGM（`playBgmTag`，L1368）、可破坏物死亡/受击（`br.destroyWav`/`br.hitWav`，L4686/L4691）、以及 NPC 对话（`main.ts`）。**技能、普攻、命中均无任何音效调用**。真实音效数据有三类且全部未消费：① `.atk [hit wav]`（3,078/3,570 个 `.atk` 有、437 个不同 tag；`atkParser.ts:218-219,302` 已解析进 `PvfAtkDef.hitWav`/`pvfCatalog`，`dungeonEngine.ts` 只在可破坏物 `br.hitWav` 用，从未用于命中怪物或施放技能）；② `.chr [weapon wav]`（武器挥砍/命中 tag，Web 未解析消费）；③ **`.ani` 帧属性 `0x10 [PLAY SOUND]`**（u32 长度 + latin1 音效名；产品解析器已支持并写入 `AniFrameDef.sound`（`pvfFormat.ts:38,326-333,392`），但**全仓无任何地方播放 `frame.sound`**）。 | `[TS]` 高 + `[PVF]` 高 |
| 6 | **命中特效（hit spark）**：仅枪手子弹/投射物命中触发 `aniVfxs.push`（`hiteffect/updefault.ani` L4615；`gatlingup.ani` L3885；`steyrhit.ani` L4577；感电 `emp_lightning_hit.ani` L4955）。**近战（剑士普攻、剑士/格斗/法师/圣职/盗贼全部技能、枪手近战 #3/#4/#7）走 `applyHitboxDamage`/`stepMeleeFrameHitFor` 或 `stepMeleeFrameHit` → `damageSingleMonster`，完全没有命中特效的 `aniVfx` 推送**。`damageSingleMonster` 自身也无 hit spark。 | `[TS]` 高 |
| 7 | **技能动作**：剑士/格斗/法师/圣职/盗贼没有任何技能动作 `.ani` 连接（基础动作只有普攻 attack1/2/3 与少量职业硬编码动作用于技能，例如枪手 `fastknee`/`windmillroll`/`subweaponfrontrapid1/2`）。`.chr` 中虽有 115+ 个 etc motion 技能动作（如 `Animation/TripleSlash1..5.ani`、`Animation/UpperSlashAfter.ani`、`Animation/HardAttack.ani`），**Web 从未读过这些技能动作名**。 | `[TS]` 高 + `[PVF]` |
| 8 | **真实特效覆盖（枪手），14/15 个专属分支赋了真实 `.ani` 路径（1 个喷火器用模板拼接），全部 160 条 `GUNNER_COMBAT_ANIS` 都在 PVF 中存在**；但 `aniVfxs.push` 在 `castPlayerSkill` 内只有 1 个分支（#3/#4/#7 近战，L3885）+ 普攻/投射物路径在 `stepProjectiles`/`stepActiveSkillAction` 外部触发。枪手 21 个 skillId 中部分只是硬编码 `underAnis`/`overAnis`（`activeAction` 表现层），其真实攻击判定仍是 `applyHitboxDamage` 硬编码矩形（`t66/B-07` 多处告警）。 | `[TS]` 高 |
| 9 | **预载范围 = 仅枪手**：`preloadEffectAnis(GUNNER_COMBAT_ANIS)` 只在构造调用一次（L1110）；列表是 160 条唯一 `.ani`（135–306 行），全部枪手路径；非枪手即便以后接上特效 `.ani` 也没有任何预载。`aniVfxs` 渲染在 L6230-6245（`drawAniAt`，真实可播），`underAnis`/`overAnis` 渲染在 L6118/6144。 | `[TS]` 高 |
| 10 | **时序**：`.skl` 的 `[cool time]`/`[consume MP]`/`[casting time]`/`[level info]` 已被 `sklParser` + `resolveCooldown/resolveMpCost/resolveSkillMultiplierFromLevelInfo` 数据驱动（t65/t66 线 B），但技能**动作时长**与**命中时点**：枪手多为 `maxHoldMs` 硬编码字面量（15 处 `t66/B-08` 告警，如 #62=520、#39=2400、#13/#36=2600/4200、#47=280）；非枪手为 `attack2.ani` 非哨兵总时长（剑士 650 ms）/360 回退。`.skl [casting time]` 只在 `resolveSkillActionTiming` 用作读条冻结（`dungeonEngine.ts:3377-3428`），不驱动技能动作时长。`.skl [shake screen]` 被 `PvfSkillCombatSpec` 解析（`shakeIntensity/shakeMs`）但引擎不消费（`shakeMs` 全是自写常数，见 L4074/4207/4300/4343/4432/4548 等）。 | `[TS]` 高 + `[PVF]` |
| 11 | **普攻三段**：剑士三段已有真实动作 `.ani` + 0x0F 帧级判定（`attack1/2/3.ani` 600/650/550 ms；`stepMeleeFrameHit` L4776）与 `.atk` 参数（伤害/击退/浮空/反应），但**无命中特效、无音效、无挥砍特效**（`.chr [weapon wav]` 与 `.atk [hit wav]` 都未用）；枪手普攻有枪口（`shooteffect/up*.ani`）、子弹（`passiveobject/.../bullet*.ani`）与命中 `hiteffect/updefault.ani`，也无音效。 | `[TS]` 高 |
| 12 | **数据驱动技能表现加载的可执行路径**（无需 `.skl` 新字段）：技能 ID → `.lst` 技能文件名（`skill/swordmanskill.lst` 等，8 个职业列表共 1,248 条；`skill/<job>/*.skl` 1,349 个 + 2 sample）→ `.skl [name]`/`[name2]` 本地化键；动作名来自 `.chr` 的 `motions['etc motion']` 里与技能名同名/前缀的 `Animation/<Skill>*.ani`（如 UpperSlash↔UpperSlashAfter、TripleSlash↔TripleSlash1..5、HardAttack↔HardAttack/HardAttackChargeAfter、MoonlightSlash↔MoonlightSlash1/2/Full）；特效 `.ani` 在 `character/<job>/effect/animation/**` 与 `passiveobject/character/<job>/**`（`.obj` 的 `[basic motion]`/`[etc motion]` + `[attack info]`）；命中音效查 `.atk [hit wav]`；**映射表需由数据导出（pvf-analyst 的 fields/ani 索引）或逐技能表建立，不能凭空猜**。 | `[PVF]` 高 / `[待证]`（映射覆盖率） |

---

## 1. PC 技能表现数据链（真实 PVF 证据）

### 1.1 `.skl` 的字段面（1,351 个文件；全库统计）

`docs/verify/t135/pvf_probe_out.txt`：行首标签统计（截选）

| 标签 | 次数 | 说明 |
|---|---:|---|
| `[name]` / `[name2]` | 1,351 / 1,351 | 本地化键，如 `<12::name_18105>`（上挑）；名称文本在 `skill.*.str` |
| `[type]` / `[skill class]` / `[maximum level]` / `[growtype maximum level]` | 各 1,351 | 主动/被动/等级 |
| `[level info]` | 1,858（含 pvp/death tower/warroom 块内） | 首值=列数；逐级数值行 |
| `[static data]` | 1,438 | 技能自定义参数（注释如滑行速度/加速度）；Web 已解析但仅用于少量枪手分支？见下 |
| `[icon]` | 1,352 | 图标（框架数据） |
| `[cool time]` | 939 | 毫秒（dungeon/pvp 双块） |
| `[consume mp]` | 745 | |
| `[command]` | 633 | 指令；`[command key explain]` 613 |
| `[casting time]` | 363 | 读条毫秒 |
| `[skill command advantage]` | 348 | 冷却/MP 减少（0.1% 单位） |
| `[weapon effect type]` | 299 | 物理/魔法 |
| `[start cool time]` | 266 | |
| `[shake screen]` | 196 | 屏幕震动（Web 解析未用） |
| `[skill preloading image]` | 524 | `.img` 资源路径（如 `Character/Mage/Effect/MagicMissile.img`）；**Web 未消费** |
| `[skill under cooltime effect]` / `[...each]` | 85 / 54 | 冷却中效果；**Web 未消费** |
| `[effect]` / `[sound]` / `[animation]` / `[motion]` / `[ani]` | **0** | **不存在** |

含 `wav` 字样 20 个 `.skl` 全部是名字/说明键里带 "wave"（如 `NormalWave`、`WaveSpinArea`），**不是音效字段**；含 `.ani`/`animation` 的 4 个 `.skl` 全在**韩文注释**中（`skill/priest/slowheal.skl` "…Character/Priest/Effect/Animation/SlowHealCast1.ani 수정하시오"；`skill/gunner/blackrose.skl` "…BlackRose.ani의 마지막 프레임…"），说明作者以注释提示要改哪个 `.ani` 时长——**印证技能动画不在 `.skl` 值里，而在角色/特效动画文件**。

**结论**：`.skl` 是数值+条件脚本，**不是表现脚本**。不能从 `.skl` 直接读"技能动画名/特效/音效"；Web 若想数据驱动需要「技能名/ID → 动作 .ani / 特效 .ani / `.atk hit wav`」的映射（由 `.chr` 的 etc motion 命名约定 + 真实资源目录 + `.atk` 推导，见 §1.4）。

### 1.2 `.chr`：动作列表与技能动作 `.ani`

`character/swordman/swordman.chr`（PVF 原文，大小写不敏感）：

- `[attack motion]` 3 条：`Animation/Attack1.ani`、`Attack2.ani`、`Attack3.ani`（普攻）
- `[ghost motion]` 2 条：`Animation/Ghost.ani`、`Ghost_Dodge.ani`
- `[etc motion]` **115 条**，含技能动作：`Animation/HardAttack.ani`、`HitBack.ani`、`TripleSlash1..5.ani`、`MomentarySlash.ani`、`Wave.ani`、`Grab.ani`、`DashAttackMultiHit.ani`、`UpperSlashAfter.ani`、`MoonlightSlash1/2/Full.ani`、`VaneSlash*.ani`、`OutRageBreak*.ani`、`HundredSword*.ani` 等（完整列表在 `docs/verify/t135/pvf_probe_out.txt` 或由 `swordman.chr` 读取）
- 另外 `[waiting motion]`/`[move motion]`/`[damage motion 1/2]`/`[down motion]`/`[overturn motion]`/`[jump motion]`/`[jumpattack motion]`/`[dash motion]`/`[dashattack motion]`/`[getitem motion]`/`[buff motion]`/`[back motion]`/`[attack motion]` 等；共 27 个 `motion` 词项（`[weapon wav]` 6 个块：`[weapon wav]` 含 4 个武器音效标签，如剑 `R_MINERALSWDA`/`MINERALSWDB`/`R_MINERALSWDA_HIT`/`MINERAL_SWDB_HIT`）
- **Web `chrParser.ts` 已解析 `motions`（L79/197/240/280-285/321-327）**，但 `dungeonEngine.ts` 只取「attack motion / jumpattack motion」等基础动作，**技能动作（etc motion 115 条）从未被用来播放技能**。
- 其他职业同样：`character/mage/animation/` 131 个、`thief` 175、`fighter` 137、`priest` 125 个 `.ani`（PVF 目录统计）；每职业 `.chr [etc motion]` 含其技能动作列表（如 `skill/mage/magicmissile.skl` 之外的 `character/mage/animation/...`）。

**技能动作命名约定**（抽查，`[PVF]` 高）：

| 技能（韩文原名） | 技能文件 / `.lst` id | `.chr` 动作 `.ani` | 实测帧时长 |
|---|---|---|---:|
| 上挑 (어퍼 슬래쉬, UpperSlash) | `skill/swordman/upperslash.skl`；swordmanskill.lst **id 46** | `character/swordman/animation/upperslashafter.ani`（5 帧，无 0x0F 框） | **500 ms** |
| 三段斩/断空斩 (단공참, TripleSlash) | `skill/swordman/tripleslash.skl`；lst **id 8** | `tripleslash1..5.ani` 各 5 帧、均无 0x0F 框 | 各 **580 ms**（5 段合计 2,900 ms 若顺序播放） |
| 鬼斩 (귀참, HardAttack) | `skill/swordman/hardattack.skl`；lst **id 5** | `hardattack.ani` 18 帧 / `hardattackchargeafter.ani` 11 帧 | **950 ms / 650 ms** |
| 月光斩 (달빛베기, MoonlightSlash) | `skill/swordman/moonlightslash.skl`；lst **id 77** | `moonlightslash1/2/full.ani` | `moonlightslash1` 解析失败（`0xFFFA` 特殊 tag）；`moonlightslash2`/`full`（t2 实测 540 ms / 550 ms） |
| 鬼影步/闪 (귀영보/귀영섬, GhostStep/GhostStepSlash) | lst **id 18 / 60** | `ghoststep*.ani` 在 `character/swordman/animation/` 目录；`ghoststepslash.ani` **不在**该目录（t95 实测 MISSING；在 `character/swordman/effect/animation/ghoststepslash/move.ani` 存在但 `ani_parser` 报 `unknown prop tag 0x0000` — 属于特效 `.ani` 的解析缺口） | — |

> 注意：`upperslash.ani` 不存在，实际动作为 `upperslashafter.ani`（`[etc motion]` 名 `UpperSlashAfter.ani`）；`upperslash.atk`（`character/swordman/attackinfo/upperslash.atk`）有 `[damage reaction] [down]`、`[attack direction] [hit lift up]`、**`[hit wav] R_SLESSSWDA_HIT`**。`tripleslash1.atk` 有 **`[hit wav] R_SQUARESWDC_HIT`**；`hardattack.atk` 有 `[elemental property] [dark element]`（鬼斩=魔法/暗）、`[push aside] 300`、`[lift up] 300`（**未在 web 任何分支消费**）。

### 1.3 特效与被动对象（`effect/animation`、`passiveobject`）

- `character/<job>/effect/animation/**` 是技能特效 `.ani` 主目录：剑士 489、格斗 869、法师 464、盗贼 369、圣职 507 个 `.ani`（PVF 目录统计；含 `vaneslash/upper.ani`、`hardattackfullcharge1/2.ani`、`ghoststepslash/move.ani`、`icewave.ani`、`freeze` 等）。
- `passiveobject/character/<job>/**`：剑士 589 个条目、83 个 `.obj`（如 `passiveobject/character/swordman/waveeye.obj`、`icewave3ex.obj`、`blastbloodex.obj`、`grabblastblood.obj`）。`.obj` 例（`waveeye.obj` 原文）：`[basic motion]`` [etc motion] `Animation/WaveEye/FinishHit.ani` [/etc motion] [attack info] `AttackInfo/WaveEye.atk``；`icewave3ex.obj`：`[basic motion] Animation/IceWaveEx/ice_dodge_middle3.ani`、`[etc motion] ice_normal_down3.ani`、`[attack info] AttackInfo/IceWaveEx.atk`。即技能特效/弹道/爆炸是**被动对象**，由 `.obj` + `.ani` + `.atk` 组成（`[attack info]` 74/80 抽样 `.obj` 有）。
- `.act`（动作脚本，botticelli 等怪物；t95 已证）对玩家技能：`skill/swordman/*.act` 0 个、`character/swordman/animation/*.act` 0 个（PVF 目录）；玩家技能用 `.chr` motion + effect/`passiveobject`，不是 `.act`。（`.act` 的 `[SOUND]`/`[SUB ANI]` 是怪物用。）
- **特效渲染能力**：`dungeonEngine.ts` 的 `aniVfxs`（`LiveAniVfx`）由 `drawAniAt` 在 L6230-6245 播放（`elapsedMs` 推进 L1965-1967），`underAnis`/`overAnis` 在 L6118/6144 以玩家为锚播放；`preloadEffectAnis` 是 `readAnis` 缓存（`pvfCatalog.ts:3378-3382`）。所以**特效管线是存在的，缺的是「把技能的真实 .ani 路径接进来」**。

### 1.4 音效数据（PVF，`[IDA]`/`[PVF]`）

- `.atk [hit wav]`：**3,570 个 `.atk` 中 3,078 个有 `[hit wav]`，437 个不同 tag**（`STAFF_HIT`/`KICK_AX_HIT`/`FIRE_EXPLOSION_CREATE`/`AXE_DMG`/`IRON_HIT`/`SPEAR_HIT`/`AUPPER_HIT` 等；`[hit wav]` 注释「타격시 출력할 효과음의 태그」=命中时输出的音效标签）。`.atk` 样本：`upperslash.atk R_SLESSSWDA_HIT`、`tripleslash1.atk R_SQUARESWDC_HIT`。
- `.chr [weapon wav]`：每武器 4 个 tag（挥砍 A/B + 命中 A/B），如剑 `R_MINERALSWDA`/`MINERALSWDB`/`R_MINERALSWDA_HIT`/`MINERAL_SWDB_HIT`。
- `.act [SOUND]`（怪物动作音，t95 已证：`[SOUND] \`VOTI_SKILL_06_1\` 0` 等）。
- **`.ani` 帧内嵌音效 `0x10 [PLAY SOUND]`**（第三类音效源）：全库 117,679 个 `.ani` 中 **812 个文件含该帧属性，共 1,102 个标签、537 个不同音效名**（与 `docs/reverse/pvf-data-fields.md` L689「0x0010 u32 len + bytes PLAY SOUND（latin1 字符串）1,102 次」一致；统计见 `docs/verify/t135/ani_play_sound_out.txt`）。按目录：格斗 139、passiveobject/character 132、盗贼 96、枪手 86、圣职 59、装备 32、法师 29、剑士 25 等。示例：`character/swordman/animation/gorecross.ani` → `GORECROSS_ATK3`；`waveeyespear.ani` → `SM_HOANYOUNG_02`；`flowmindone.ani` → `SM_BOONGSAN`/`MOON_ATK_02`；`bloodswordmake.ani` → `BLOODSWORD_READY`。**产品解析器已读出 `AniFrameDef.sound`（`pvfFormat.ts:38,270,326-333,392`），但 `dungeonEngine.ts`/`main.ts` 无任何 `frame.sound`/`f.sound` 消费**（全仓 grep `\.sound\b` 仅接口声明）。→ 技能动作/特效 `.ani` 自带的音效可按帧直接播放，是最直接的音效补法之一。**注意** `web-client/tools/ani_parser.py`（Python 分析工具，非产品）未支持 0x10（把 `0x10` 当 IMAGE_ROTATE f32），分析/导出时要用 `pvfFormat.ts` 的解析结果。
- 音效资源 `game-files/ch12/SoundPacks` 与 `audio.xml`（763 KB）为 wav 表；Web `audio.ts:95-110 playSfxTag` 可直接按 tag/路径播放（已用于 NPC 语音与地图 BGM）。
- **Web 消费现状**：`atkParser.ts:218-219` 解析 `[hit wav]` → `hitWav`，`pvfCatalog.ts` 的 `PvfAtkDef` 带入 `hitWav`（`pvfCatalog.ts:204,550,1511-1531`）；但 `dungeonEngine.ts` 只在可破坏物 `br.hitWav` 调用 `playSfxTag`（L4691）；`castPlayerSkill` / `performNormalAttack` / `damageSingleMonster` / `stepMeleeFrameHitFor` **没有一次**用 `hitWav` 或 `weapon wav` 或任何音效 → **技能/普攻音效 0 覆盖**。

**说明**：抽查的上挑/三段斩/鬼斩/格林等 `.ani` 本身不含 `0x10`（其音效来自 `.atk [hit wav]`/武器 wav）；大量其他技能/特效 `.ani` 自带帧音效——**技能音效需要「`.atk hit wav` + `.chr weapon wav` + `.ani` 帧 sound」三路汇总**。

### 1.5 `.skl` 与特效/音效有关的全部数据（明确边界）

| 项 | `.skl` 字段 | Web 解析 | Web 消费 |
|---|---|---|---|
| 名称/图标 | `[name]`/`[name2]`/`[icon]` | tooltip 用名称/图标 | 有（提示条/技能栏） |
| 图标预载 | `[skill preloading image]`（524） | 无（仅 `KNOWN_KEYS`） | **无** |
| 冷却中效果 | `[skill under cooltime effect]`（85） | 无 | **无** |
| 屏幕震动 | `[shake screen]` intensity/ms（196） | 有（`PvfSkillCombatSpec.shakeIntensity/shakeMs`） | **无**（引擎自写 shakeMs/shakeAmp 常数 L4074/4207/4300/4343/4432/4548） |
| 数值 | `[level info]`/`[static data]`/`[cool time]`/`[consume mp]`/`[casting time]` | 有（sklParser） | 有（MP/CD/倍率/读条；`static data` 仅部分枪手硬编码同值？`castPlayerSkill` 用 `spec?.staticData`？grep 无消费者—`staticData` 在 `PvfSkillCombatSpec` 中定义但 `dungeonEngine.ts` 未读，属未消费） |
| **动作/特效/音效** | **无任何字段** | — | —（表现必须在别处接入） |

---

## 2. Web 当前实现（只读，行号证据）

### 2.1 `castPlayerSkill` 结构（L2804-3591）

- L2804 起：冷却检查、`peekSkill`（提示名/冷却/MP）、`peekSkillCombatSpec`（`.skl` 数值）；`resolveMpCost`/`resolveCooldown`（数据驱动，t65/t66）；`resolveSkillMultiplierFromLevelInfo`（level info 第 0/3 列；缺行回退 `1.0 + 0`）。
- L2848：`const isGunner = pctx.selfJob === 2 || pctx.selfJob === 5`
- L2886：`if (isGunner) { ... 15 个 if 分支 ... return }`，然后 **L3514 通用分支（全部非枪手职业，以及枪手未匹配分支）**。
- L3514 通用分支原文（核心行）：
  - `pMotion = 'attack2'; pMotionMs = 0`（L3516-3517）
  - `genDur = aniActionDurationMs(playerMotionAni(pctx, 'attack2'))`；`maxHoldMs: genDur ? genDur.durationMs : 360`（L3519-3537；剑士 attack2.ani 650 ms，攻速 850 时约 765 ms）
  - `overAnis: ['passiveobject/common/animation/fireexplosion.ani']`（L3540）
  - `applyHitboxDamage(px±260, py±64, round(baseSkillDmg*2.1), 32, 4.8, 'down', pctx)`（L3548-3560）
  - **无 `underAnis`、无 `aniVfxs.push`、无 `playSfxTag`、无 `findHit` 帧级判定、无技能动作名** → 所有非枪手技能表现 = 「普攻第二段动作 + 一次火焰爆炸特效 + 一次矩形伤害」。
- 枪手 15 分支统计（`docs/verify/t135/branches.json`，脚本 `t135_cast_branches.py`）：

| 分支行 | skillId | 技能 | kind | `.ani` 字面量（under/over 等） | `aniVfxs.push` | `projectiles.push` | `applyHitboxDamage` | 音效 |
|---|---:|---|---|---:|---|---|---|---|
| L2888 | 62 | 潜能爆发 | buff | 3（subweaponstuckdown 3 条） | 否 | 否 | 否 | 无 |
| L2922 | 39 | 激光炮（含 41 蓄电） | laser | 2（laserrifle frontrapid1a/1b） | 否 | 否（`fireLaserRifle` 在 L4200 后发射） | 否 | 无 |
| L2953 | 13 / 36 | 喷火器 / 聚焦喷火器 | flamethrower | 0 字面量（模板 `subDir` 拼 `flamethrower{,boost}/frontrapid1a/b.ani`） | 否 | 否 | 是（L3742，循环内） | 无 |
| L2988 | 12 | 格林机枪 | gatling | 2（gatling/frontrapid1a/1b） | 否（L3885 在 stepActiveSkillAction 的 bbq 分支） | 否（step 内 L3802 循环子弹） | 否 | 无 |
| L3018 | 14 | BBQ | bbq | 1（aerialkneekick） | 否（L3885 在 step 的 bbq 命中） | 否 | 否 | 无 |
| L3048 | 40 | 反坦克炮 | steyr | 2（steyrheavyrifle frontonce1a/1b） | 否 | 否（step 内 L3995） | 否 | 无 |
| L3078 | 45 | 量子爆弹 | quantum | 2（gunnertargetwarningterrible*） | 否 | 是（quantum_warhead、L4302 爆炸） | 是（落地爆炸 L4302 区域） | 无 |
| L3132 | 71 | 压缩量子炮 | extruder | 3（extruder bodyready1/2/glowready） | 否 | 否（step 内 L4082） | 否 | 无 |
| L3165 | 75 / 80 | FM-92 刺弹炮 / G2 | stinger | 2（stinger uponce1a/1b） | 否 | 否（step 内 L4123） | 否 | 无 |
| L3195 | 73 | 加农炮 | cannon | 2（cannon charge1/2） | 否 | 否（step 内 L4168） | 否 | 无 |
| L3227 | 54 | 卫星射线 | satellite | 6（cast1/2、satelaser*） | 否 | 是（satellite_beam） | 否 | 无 |
| L3287 | 6 | 踏射 | punisher | 1（trytread） | 否 | 否 | 是（L3961） | 无 |
| L3317 | 56/57/58 | 手雷（3 种） | grenade | 3（grenadenone/light/water） | 否 | 是（L4504 爆炸） | 是（L4516） | 无 |
| L3373 | 47 | 浮空弹 | normal_shot | 2（liftshotup、liftshot） | 否 | 是（L3373 后） | 否 | 无 |
| L3421 | 3/4/7 | 回旋踢/膝撞/瞬踢 | melee | 6（fastknee/turningshoot/windmilldodge/windmilldust1/fireexplosion/hitonsubweapon） | **是（L3885 以外，L3568 为 #34 重火器拔击驱动）** | 否 | 是（L3961/L3520 附近） | 无 |

> 上表`aniVfxs.push` 在 castPlayerSkill 主体中只在 #3/#4/#7 前的 `triggerSubweaponDrawHit`（L3568）？`t135_cast_branches.py` 统计到 1 个分支含 `aniVfxs.push`；L3885 属于 `stepActiveSkillAction` 的 bbq 分支（按 step 函数范围 3592-4200）。更准确表述：**整个 `castPlayerSkill` 只有 #3/#4/#7 分支块内出现 `aniVfxs.push`（通过 `triggerSubweaponDrawHit` 的 #34 hitonsubweapon，L3568）**；其余 14 个分支仅在 `activeAction.underAnis/overAnis` 设置持续动作特效，命中特效/爆炸在 `stepActiveSkillAction`/`stepProjectiles` 中另行推送。

- 枪手分支之外，**全局** `aniVfxs.push` 位置（L2530/2666：枪手普攻/跳跃 muzzle+bullet；L3568 #34；L3885 BBQ 命中；L4302 量子爆头；L4345 steyr 黏弹；L4383 stinger 分裂；L4434 stinger 子弹；L4504 手雷爆炸；L4550 extruder 爆炸；L4577 steyr 命中；L4615 子弹命中 `updefault`；L4638 cannon 爆炸；L4955 感电）。即：**所有 `aniVfxs` 都是枪手技能/投射物**，**没有任何一处是剑士/格斗/法师/圣职/盗贼**。
- 命中特效仅：`updefault.ani`（普通/格林子弹）、`gatlingup.ani`、`steyrhit.ani`、`emp_lightning_hit.ani`（感电）；其余近战/爆炸类走 `applyHitboxDamage` 无 `aniVfx`（`damageSingleMonster` 只更新 `dmgTexts` 飘字）。
- `preloadEffectAnis(GUNNER_COMBAT_ANIS)` 只在 `dungeonEngine` 构造 L1110 调用；`GUNNER_COMBAT_ANIS` L135-306 = 160 条唯一 `.ani`，全部在 PVF 存在（`t135_web_vs_pvf.py`：313 引用/160 唯一/160 存在/0 缺失）；源码中**没有非枪手 `.ani` 字面量**（`character/swordman|fighter|mage|priest|thief/animation/*.ani` 引用数 0；`character/<job>/effect/animation` 字面量 0 除 `passiveobject/common/animation/fireexplosion.ani`）。
- `t66/B-08` 字面量告警 15 处（`dungeonEngine.ts:2892,2927,2959,2992,3022,3052,3081,3136,3169,3198,...`）：`maxHoldMs` 为 web 现状字面量（#62=520、#39=2400、#13/36=2600/4200、#40 等）；`playSfxTag` 在 cast/step/damage 路径 **0 次**。
- `underAnis`/`overAnis` 渲染：L6118-6144（玩家锚点，`drawAniAt`），`aniVfxs` 渲染 L6230-6245；`stepActiveSkillAction` L3592-4199（`phaseMs += scaledStepMs(dt, actionScale)` 等，动作时钟按攻速缩放，t95）。
- `sklParser.ts` 的 `ParsedSkl` 有 `shakeIntensity/shakeMs`、`staticData`、`levelInfoRows`、`coolTimeMs` 等；`PvfSkillCombatSpec` 有 `staticData`/`shakeIntensity`/`shakeMs` 等；**`shakeIntensity`/`shakeMs`/`staticData` 在 `dungeonEngine.ts` 无消费**（grep：`shakeIntensity` 仅 pvfCatalog 声明；`shakeMs` 全部为字面量赋值；`staticData` 无引擎读）。
- `.skl [skill preloading image]` / `[skill under cooltime effect]`：**`sklParser.ts` 未解析（仅 `KNOWN_KEYS` 名单），`dungeonEngine.ts` 无消费**。
- `chrParser.ts` 解析 `motions` record（含 `etc motion`、`ghost motion` 等，L79/197/240/280-285/321-327）；但 `dungeonEngine.ts` 只调用 `playerMotionAni(pctx, motion)` 取 `attack1/2/3`、`attack1shootdown`、`jumpattack`、`dashattack` 以及枪手 `fastknee`/`windmillroll`/`subweaponfrontrapid1` 等**硬编码动作名**；**无任何「技能→etc motion」的读取**。

### 2.2 普攻三段现状

- 剑士：`performNormalAttack`（L2400 起）→ `pMotion=attack1/2/3`，`maxHoldMs=comboTiming.baseMs`，`actionScale=attackSpeed/1000`；`stepMeleeFrameHit`（L4776-4789）按 `.ani` 帧 0x0F 框或 `attack1/2` 的 profile 回退帧 2..5 做判定；**无 `aniVfx`、无 `playSfxTag`、无挥砍/命中特效**。
- 枪手：`performNormalAttack` 枪手分支 L2666 起：`aniVfxs.push` muzzle（`resolveGunnerBulletAssets` → `shooteffect/up*.ani`）、`projectiles.push` 子弹（`bulletpistol.ani` 等）→ `stepProjectiles` L4615 子弹命中 `hiteffect/updefault.ani`。**无音效**。
- `.chr [weapon wav]`（武器挥砍/命中音效标签）、`.atk [hit wav]`（命中音效）均未被普攻使用。

### 2.3 音效覆盖（`dungeonEngine.ts` 全文件 grep）

| 位置 | 调用 | 用途 |
|---|---|---|
| L1368 | `audio.playBgmTag(map.sounds[0])` | 地图 BGM |
| L4686 | `if (br.destroyWav) playSfxTag(br.destroyWav)` | 可破坏物破坏 |
| L4691 | `if (br.hitWav) playSfxTag(br.hitWav)` | 可破坏物受击 |
| —（main.ts） | NPC `talkWav`/`farewellWav` | NPC 对话 |
| **技能/普攻/命中** | **0 处** | **无** |

---

## 3. 全量统计（回答「技能总数、有真实特效/音效的技能数」）

| 统计项 | 数值 | 口径/证据 |
|---|---:|---|
| `.skl` 文件总数（全库） | **1,351**（含 2 个 `sample/*.skl`；游戏内 1,349） | `t135_web_vs_pvf.py`；目录：swordman 171、gunner 165、mage 191、thief 130、fighter 171、priest 173、atgunner 165、atfighter 183 |
| 职业技能表条目 | swordman **154**、gunner **151**、mage **177**、thief **124**、fighter **157**、priest **158**、atgunner **151**、atfighter **176**（合计 1,248） | 8 个 `skill/*skill.lst`（`.lst` 有注释/重复项） |
| `castPlayerSkill` 有专属实现的 skillId 数 | **21**（15 个 if 分支；全部在 `isGunner` 内）：3,4,6,7,12,13,14,36,39,40,45,47,54,56,57,58,62,71,73,75,80 | `t135_cast_branches.py`、`branches.json` |
| 其中赋真实 `.ani` 资源（under/over 路径）的分支 | **14/15 个分支有 `.ani` 字面量**；第 15 个（#13/#36 flamethrower）用模板 `subDir` 拼 2 条真实 `.ani` 路径 → **15/15 个分支都有真实特效 `.ani` 路径**（`#3/#4/#7` 的 `fireexplosion.ani` 是通用 fallback 特效；fastknee/turningshoot/windmilldodge/windmilldust1 为专属） | 同上 |
| 枪手 `GUNNER_COMBAT_ANIS` 预载列表 | **160 条唯一 `.ani`**，313 次字面量引用；全部 PVF 存在（0 缺失） | `t135_web_vs_pvf.py` |
| 有真实**技能命中特效** `aniVfx` 的技能分支（cast 范围内） | **0 个**（`aniVfxs.push` 在 cast 内仅 #34 的 `hitonsubweapon.ani`，L3568；它是「重火器拔击」buff/触发性表现，非技能命中）；命中特效在 `stepActiveSkillAction`/`stepProjectiles`：BBQ #14（gatlingup，L3885）、steyr #40（steyrhit，L4577）、手雷 #56/57/58（爆炸 anis L4504）、量子 #45（L4302）、stinger #75/80（L4383/4434）、extruder #71（L4550）、cannon #73（L4638）、浮空弹 #47（子弹命中 updefault L4615） | `dungeonEngine.ts` aniVfxs.push 全表 |
| 非枪手职业有专属技能动作/特效的技能数 | **0**（剑士 171、格斗 171、法师 191、圣职 173、盗贼 130、AT 格斗 183 个 `.skl` 全部走通用分支） | `dungeonEngine.ts:3514-3560`、`t135_web_vs_pvf.py`（非枪手 `.ani` 字面量 0） |
| 有真实**音效**的技能数 | **0**（全库 0 个技能有 `playSfxTag` 调用；`.atk.hitWav` 已解析但未在命中时消费；`[weapon wav]` 未消费；`.ani` 帧 `0x10 PLAY SOUND` 已解析但无 `frame.sound` 消费） | `dungeonEngine.ts` grep、`atkParser.ts:218-219`、`pvfCatalog.ts:204,550`、`pvfFormat.ts:38,326-333,392` |
| `.skl` 表现相关未消费字段覆盖 | `[skill preloading image]` 524、`[skill under cooltime effect]` 85、`[shake screen]` 196、`[static data]` 1,438（部分）未/未完全消费 | `pvf_probe_out.txt`、`sklParser.ts`、`PvfSkillCombatSpec` |
| 命中音效数据（PVF 可用） | `.atk [hit wav]`：3,078/3,570 个 `.atk`，437 个不同 tag；`.chr [weapon wav]` 每职业 6 武器 × 4 tag | `t135` 脚本 |
| 实际特效资源规模（PVF 可用） | 剑士 effect/animation 489、格斗 869、法师 464、盗贼 369、圣职 507 个 `.ani`；剑士 `passiveobject/character/swordman` 589 个条目（83 `.obj`，74 含 `[attack info]`） | `t135_web_vs_pvf.py` |

**回答用户口径**：「技能效果没有」不是个别技能 bug，而是架构性缺口：**所有非枪手技能 = 通用分支（attack2 动作 + 一个 fireexplosion + 矩形伤害）；音效 0；命中特效近战 0；技能专属动作 0（除枪手硬编码 21 个 skillId）。**

---

## 4. 抽查：PC 应有表现 vs Web 现状（逐技能代表性样本）

> PC 应有表现列只列可从 PVF 直接读到的资源；「技能→动作/特效」的绑定在 PC 客户端代码（`.skl` 无字段）。音效 tag 来自 `.atk [hit wav]`/`.chr [weapon wav]`（`[IDA]` t2 语义）。`.ani` 帧时长为 `ani_parser` 实测（部分特殊 tag 解析失败，标注）。行号均为当前 `web-client/src/dungeonEngine.ts`。

| 技能（ID/名称） | PC 应有：动作 ani / 帧时长 | PC 应有：特效 ani（例） | PC 应有：音效 | Web 现状 | 缺口/优先级 |
|---|---|---|---|---|---|
| **剑士普攻 1/2/3** | `attack1/2/3.ani` 600/650/550 ms（t2 §4.2）；`.atk attack1..3.atk`（bonus -15/0/+20、reaction damage/damage/down、hit direction down/horizon/lift up） | `character/swordman/effect/animation/weaponcombo/light1-*.ani`（t2 有）等未接 | `.chr [weapon wav]`（剑 `R_MINERALSWDA/B`+`*_HIT`）；`.atk` 无 hit wav 于 attack1..3（样本未见）；命中可用武器 HIT 音 | `performNormalAttack` L2400：真实动作 + 0x0F 帧判定；**无特效、无音效**、无挥砍/命中 spark | **P0**：普攻命中特效 + 武器挥砍/命中音效；动作已有 |
| **剑士 上挑 UpperSlash #46** | `upperslashafter.ani` 500 ms（5 帧）；`.atk upperslash.atk`（[down]、[hit lift up]） | `character/swordman/effect/animation/vaneslash/upper.ani`（`ani_parser` 报 0x0002 tag，需解析器升级）；`passiveobject` 无上挑专属 obj | `.atk [hit wav] R_SLESSSWDA_HIT` | **通用分支**：attack2 动作、fireexplosion、矩形 2.1 倍率 | **P0**：真实动作/帧时序/命中特效/音效；技能动作映射 + `.atk` 参数接入 |
| **剑士 三段斩 TripleSlash #8** | `tripleslash1..5.ani` 各 580 ms（无 0x0F 框；帧判定需 `profile` 回退或 `attackinfo/tripleslash1..5.atk` 的 hit info）；`.atk tripleslash1..5.atk`（push 200、lift 0、[hit down]） | 多段斩击特效（`character/swordman/effect/animation/...` 大量） | `.atk [hit wav] R_SQUARESWDC_HIT` | 通用分支：1 次攻击2 动作 + 1 个 fireexplosion + 1 次矩形伤害（不是 5 段） | **P0**：多段动作序列（5 段）+ 每段 `.atk` + 帧时序 + hit wav + 特效 |
| **剑士 鬼斩 HardAttack #5** | `hardattack.ani` 950 ms（18 帧）；`hardattackchargeafter.ani` 650 ms（11 帧）；`.atk hardattack.atk`：**magic/dark element**、down、push 300、lift 300 | `character/swordman/effect/animation/...` 暗属性斩击特效（未列全） | `.atk hardattack.atk` 是否有 hit wav 未抽到（样本未见） | 通用分支：attack2 + fireexplosion（火/物理视觉） | **P0/P1**：魔法/暗属性动作 + 特效 + 击飞参数（push 300/lift 300）、音效 |
| **剑士 月光斩 MoonlightSlash #77** | `moonlightslash1.ani`（解析失败 0xFFFA）、`moonlightslash2.ani`（t2 540 ms）、`moonlightslashfull.ani`（t2 550 ms，5 帧 0x0F） | `character/swordman/effect/animation/...` | `.atk moonlightslash*.atk` | 通用分支 | **P1** |
| **剑士 鬼影步/闪 GhostStep #18 / GhostStepSlash #60** | `ghoststep* ani` 目录；`character/swordman/effect/animation/ghoststepslash/move.ani`（ani_parser 0x0000 报错） | 残影/冲刺特效 | `.atk ghoststepslash.atk` | 通用分支 | **P1** |
| **枪手 格林机枪 #12** | `subweaponfrontrapid1/2.ani` 400/200 ms；特效 `subweapon/gatling/frontrapid1a.ani`（解析失败 0x0064）、`frontrapid1b.ani` 400 ms；`hiteffect/gatlingup.ani` 命中（L3885） | **Web 已有**：under/over 1a/1b + 命中 gatlingup | 无音效 | **专属分支 L2988**：真实 underAnis/overAnis + step 投射物 + 命中特效；`maxHoldMs` 硬编码（t66/B-08）；**无音效** | **P1（补音效/时序数据化）** |
| **枪手 浮空弹 LiftShot #47** | 过 `attack1` 动作（无专属动作）；`liftshotup.ani` over、`liftshot.ani` 子弹；`.atk lift shot` 数据？ | **Web 已有** projectile anis + over | 无音效 | 专属分支 L3373（`maxHoldMs=280` 字面量，projectile + 命中 updefault） | **P1** |
| **枪手 BBQ AerialGatling #14** | `aerialkneekick.ani`（over）；BBQ 命中 gatlingup.ani（L3885） | **Web 已有** | 无音效 | 专属分支 L3018（硬编码） | **P1** |
| **枪手 激光炮 #39 / 蓄电 #41** | `laserrifle/frontrapid1a/1b`（1a 解析失败 0x0064）、`charge*`、`laserfire/lasertile/laserend` 等 | **Web 已有**（大量 anis L2922） | 无音效 | 专属分支 L2922；#41 通过 hasCharge 合并在 #39 | **P1** |
| **枪手 喷火器 #13 / 聚焦 #36** | `flamethrower{,boost}/frontrapid1a/b.ani`（模板路径，`flamethrowerboost/frontrapid1a.ani` 400 ms 实测） | **Web 已有**（模板 `subDir`） | 无音效 | 专属 L2953，模板路径 + `applyHitboxDamage` 循环 | **P1** |
| **枪手 反坦克炮 #40 / 刺弹 #75 / G2 #80 / 加农 #73 / 量子 #45 / 压缩量子 #71 / 卫星 #54 / 手雷 #56/57/58** | 各真实特效 anis（Web L3048/3165/3195/3078/3132/3227/3317），实测多存在 | **Web 已有**（除 #45 需查 gunnertargetwarningterrible* 解析） | 无音效 | 专属分支，部分 `projectiles` + `applyHitboxDamage` 硬编码，`t66/B-07` 告警 | **P1**：补音效、替换硬编码矩形为 `.atk`/帧判定 |
| **枪手 膝撞/瞬踢/回旋踢 #4/#7/#3** | `fastknee.ani`（解析失败 bad box count）、`windmillroll.ani` 400 ms 4 帧 0x0F；特效 `fastknee/turningshoot/windmilldodge/windmilldust1`；fireexplosion 用于 hitbox fallback？ | **Web 已有**（under/over + `aniVfxs` hitonsubweapon 来自 #34） | 无音效 | 专属 L3421；melee 有 0x0F 帧判定时走 `stepMeleeFrameHitFor`，否则 applyHitboxDamage | **P1** |
| **剑士/格斗/法师/圣职/盗贼 全部技能**（如 法师 MagicMissile #11、盗贼 RisingCut #1 等） | `.skl` 无数值动作字段；动作在 `.chr [etc motion]` + 特效 `character/<job>/effect/animation/**` + `passiveobject/<job>/*.obj`；例：法师 `character/mage/animation/` 131 个、effect 464 个；盗贼 animation 175/effect 369 | 全部未接 | `.atk [hit wav]`（3,078 个 atk 有） | **通用分支 L3514**：attack2 动作（剑士 650ms） + fireexplosion.ani + 矩形 2.1 倍率；**0 专属动作/特效/音效** | **P0**：至少让「职业专属动作 from `.chr` etc motion + 真实效果 .ani」驱动；否则永远「技能无效果」 |

**帧时序实测备注**：`ani_parser.py`（web-client/tools）对若干技能/特效 `.ani` 报错（`moonlightslash1.ani` 0xFFFA、`fastknee.ani` bad box count、`gatling/frontrapid1a.ani`/`laserrifleeffect/frontrapid1a.ani`/`flamethrower/frontrapid1a.ani` 0x0064、`vaneslash/upper.ani` 0x0002、`ghoststepslash/move.ani` 0x0000、`chargecrashex/upper.ani` 0x0000、`turn/tongbae/chiefmong` 0xFFC8/0xFFD6/0xC8FF）。这意味着**即使接入这些真实 `.ani`，现有解析器也可能读不出帧/框**——需要升级 `aniParser`/`ani_parser` 对特殊 tag 的支持（与 t94 的 `ani_parser_v2` 可能相关，需核对当前 `web-client/src/data-pvf/aniParser.ts` 是否已支持）。

---

## 5. 第一批实施建议（P0/P1，供 web-engineer/集成）

**P0（先做，直接回应「技能效果没有」）**

1. **打破通用分支的单一表现**：`dungeonEngine.ts:3514-3560` 的 Generic 分支至少拆为「按职业/技能读取 `.skl` 数值 + `.chr` etc motion 动作 + 真实 effect `.ani`」。即使暂时不能逐技能映射，优先给每个职业的**核心常用技能**建立明确动画/特效表。
2. **建立「技能→动作 `.ani`」数据表（数据驱动）**：
   - 来源：`.chr [etc motion]`（剑士 115 条、法师/格斗/圣职/盗贼同结构）→ 技能名/文件名的命名约定（`UpperSlashAfter.ani`、`TripleSlash1..5.ani`、`HardAttack.ani`、`MoonlightSlash1/2/Full.ani`、`VaneSlash*.ani`、`IllusionSlash*.ani` 等）；
   - 对每个 `.skl` 的 `[name2]`/文件名 → 同名/前缀 `.ani` 建立候选映射（导出 JSON，附匹配度/人工确认状态）；无法匹配的技能保留「使用职业通用攻击动作」并显式告警（不再静默 fireexplosion）。
   - 动作时长：用真实 `.ani` 帧时长（非哨兵）作为 `maxHoldMs`；`.skl [casting time]` 作为读条（方向已用 `castSpeed`）；`.skl [static data]` 可按 t2 注释值驱动（如滑行速度/加速度）。
3. **普攻三段表现补齐**：
   - 剑士近战命中时播放真实 hit spark `.ani`（`character/swordman/effect/animation/...` 中选择，命名/表中登记），并播放 `.chr [weapon wav]` 的 HIT 音效（如剑 `R_MINERALSWDA_HIT`/`MINERAL_SWDB_HIT`）；
   - 枪手普攻已有 muzzle/bullet/updefault，补 `playSfxTag`（武器 wav / 命中 wav）；
   - 挥砍/命中音效统一由「当前武器 `[weapon wav]`（或 `.atk [hit wav]`）」驱动，命中播放 `hitWav`（已解析 `PvfAtkDef.hitWav`，见 `atkParser.ts:218-219`/`pvfCatalog.ts`）。
4. **接通音效调用点**：在 `damageSingleMonster`（命中成功、HP 扣减后）播放当前攻击的 `hitWav`/`weapon wav`（去抖/限流）；在 `castPlayerSkill` 起点播放技能挥动/施放音（若 `.skl` 无音效字段，从 `.atk [hit wav]`/武器 wav 代用，标 [待证]）；`audio.playSfxTag` 已存在（`audio.ts:95-110`）。
5. **接通 `.skl` 已有但未消费的表现字段**：`[shake screen]`→`shakeMs/shakeAmp`（现为自写常数）；`[skill preloading image]`→预载效果图/技能预览；`[skill under cooltime effect]`→冷却图标效果（可选）；`staticData` 接入技能参数（[待证]）。
6. **预载非枪手特效**：`preloadEffectAnis(GUNNER_COMBAT_ANIS)` 仅枪手（L1110）；为各职业技能动作/特效 `.ani` 增加按需预载（或 `preloadEffectAnis` 扩到 job 表）。

**P1（核心技能真实化：逐技能表）**

- 剑士：上挑（UpperSlashAfter 500ms + `vaneslash/upper.ani` + `R_SLESSSWDA_HIT`）、三段斩（TripleSlash1..5 各 580ms + 5 段 `.atk` + `R_SQUARESWDC_HIT`）、鬼斩（HardAttack 950ms + 暗属性特效 + push/lift 300）、月光斩（MoonlightSlash1/2/Full）、鬼影步（GhostStep）。
- 枪手：格林（已部分）、浮空弹（已部分）、BBQ（已部分）、激光/喷火/反坦克/刺弹/加农/量子/压缩/卫星/手雷/踏射/膝撞/瞬踢/回旋踢——补齐 `playSfxTag`、把 `t66/B-08` `maxHoldMs` 字数改为 `.ani`/`.skl` 驱动、把 `applyHitboxDamage` 替换为帧级/`.atk` 命中参数。
- 法师：MagicMissile（`character/mage/effect/animation/`，`.skl [skill preloading image]` 有 `Character/Mage/Effect/MagicMissile.img`）、UpperSwing（천격）、Swing。
- 盗贼：RisingCut（#1）、Slicer 等（`character/thief/effect/animation/` 369 个资源）。
- 注意：`ani_parser` 对 0x0002/0x0000/0x0064/0xFFFA/0xFFC8/0xFFD6/0xC8FF 等特殊 tag 的解析需先修，或使用 `ani_parser_v2` 能力；否则无法得到真实帧时序/攻击框。

**验收口径（建议）**
- 每个第一批技能：技能动作 `.ani` 与真实 `underAnis/overAnis` 被加载（`drawAniAt` 实际播放、无 `fallback` 告警）；`aniVfxs` 命中特效出现；`playSfxTag` 音效触发；`maxHoldMs` 来自 `.ani` 帧时序（不再 B-08 字面量）；`.atk` 的 `damageReaction/pushAside/liftUp/hitWav` 被使用。
- 统计：技能表现从「1,349 个 `.skl` 中 21 个（枪手）有专属表现、0 个有音效」→ 第一批 ≥ N 个（建议 30+）有专属动作+特效+音效；非枪手不再全落 `fireexplosion.ani`。

---

## 6. 未解决/待证

| # | 项 | 现状 |
|---:|---|---|
| 1 | **技能→动作/特效的权威映射** | `.skl` 无字段；PC 客户端内部代码（或动作命名约定/技能 ID 表）做映射；本轮只抽查到命名一致（UpperSlash↔UpperSlashAfter、TripleSlash1..5、HardAttack、MoonlightSlash 等）。全量 1,349 `.skl` 的映射覆盖率未做；需构建候选表并由 pvf/实测确认 |
| 2 | **`.ani` 特殊 tag 解析** | `web-client/tools/ani_parser.py`（Python 分析工具，非产品）对 0x0002/0x0000/0x0064/0xFFFA/0xFFC8/0xFFD6/0xC8FF 报错，且未支持 0x10 PLAY SOUND → 用它做的统计会低估帧属性；**产品解析器 `web-client/src/pvfFormat.ts` 用另一套 tag 表（0x01/0x07-0x1b 等，未知 tag 记诊断并停止该帧属性扫描，L367-368）**。moonlightslash1(0xFFFA)、vaneslash/upper(0x0002)、ghoststepslash/move(0x0000)、gatling/laserrifle/flamethrower frontrapid1a(0x0064) 在 Python 工具报出；`pvfFormat.ts` 的 default 分支对它们是同一后果（该帧后续属性停止）。需用真实文件跑产品解析器核对（本轮未运行产品代码）。 |
| 3 | **命中特效/技能特效的具体 .ani 绑定** | 各行 `character/<job>/effect/animation/**` 与技能的对应关系（如 `vaneslash/upper.ani` 对应上挑）部分命名可 corroborate，但无权威表；`passiveobject` 的 `[attack info]`/`[basic motion]` 只覆盖部分技能（如 waveeye、icewave3ex、blastbloodex）；需要全量索引 |
| 4 | **`.skl [static data]` 语义** | t2 已列部分注释（滑行速度/加速度等），Web 未消费；每个技能的列定义在注释里，需按技能解析 |
| 5 | **音效 tag→SoundPacks 文件映射** | `audio.ts playSfxTag` 已支持；PVF `.atk [hit wav]`/`.chr [weapon wav]`/`.ani 0x10 PLAY SOUND`（537 个不同名）与 `SoundPacks` wav 对应关系未在本次逐一核对（audio.xml 763KB） |
| 6 | **枪手 `t66/B-08` 15 处 `maxHoldMs` 与真实动作 `.ani` 的关系** | 硬编码（#62/39/13/36/...）；`stepActiveSkillAction` 用相同时钟；需替换为数据驱动（`.ani` 非哨兵总时长 / `.skl [static data]` 注） |
| 7 | **普攻/技能命中时候选 hit spark .ani 的选择规则** | 枪手已知 `updefault/gatlingup/steyrhit`；剑士近战没有；需要按技能/武器/命中类型选定 |
| 8 | **`.skl [skill preloading image]` 是效果图/预览图的性质** | 例 `Character/Mage/Effect/MagicMissile.img` 为 `.img`，非 `.ani`；Web 未消费；冷却效果 `[skill under cooltime effect]` 未解析 |
| 9 | **`.act` 是否用于玩家技能** | `skill/swordman/*.act` 0、`character/swordman/animation/*.act` 0；玩家技能用 `.chr` motion + effect/passiveobject；仅怪物用 `.act` |
| 10 | **`.atk [hit wav]` 在 `.skl` 技能上的完整覆盖** | 全库 3078/3570 atk 有 hit wav，但技能是否每段都有需按技能逐段核对（上挑/三段斩已有样本） |

---

## 7. 证据索引

| 文件/位置 | 内容 |
|---|---|
| `docs/verify/t135_skill_pvf_probe.py` / `probe2.py` / `docs/verify/t135/pvf_probe_out.txt` | `.skl` 1,351 文件全量行首标签统计（无 effect/sound/ani 字段）；`skill/*.lst` 各职业条目；`.skl` 样本原文（上挑/三段斩/格林/BBQ） |
| `docs/verify/t135_web_vs_pvf.py` / `docs/verify/t135/web_vs_pvf_out.txt` | 源码字面量 `.ani` 统计（313 引用/160 唯一/160 存在/0 缺失）；剑士/枪手/法师/盗贼等动画/特效目录与帧时长样本；`.ani` 解析失败清单 |
| `docs/verify/t135_cast_branches.py` / `docs/verify/t135/branches.json` | `castPlayerSkill` 15 个分支（21 skillId）逐个 `.ani`/underOver/aniVfxs/projectiles/hitbox/sfx 统计；通用分支（L3514）识别 |
| `web-client/src/dungeonEngine.ts` | `GUNNER_COMBAT_ANIS` L135-306（160 条）；`preloadEffectAnis` L1110；`castPlayerSkill` L2804-3591（分支 L2888/2922/2953/2988/3018/3048/3078/3132/3165/3195/3227/3287/3317/3373/3421；通用分支 L3514-3560）；`stepActiveSkillAction` L3592-4199；`performNormalAttack` L2400 起（普攻 L2173/2211/2400/2666/2530）；`stepMeleeFrameHit` L4776；`applyHitboxDamage` L4729；`stepProjectiles` 命中特效 L4302/4345/4383/4434/4504/4550/4615/4638；`damageSingleMonster` L4925；`playSfxTag` 仅 L4686/L4691；`underAnis/overAnis` 渲染 L6118/6144；`aniVfxs` 渲染 L6230-6245；`t66/B-08` 15 处 |
| `web-client/src/data-pvf/sklParser.ts` | `ParsedSkl` 数值字段（无表现资源）；`KNOWN_KEYS` L70-84（含 preloading image/under cooltime effect 但无解析） |
| `web-client/src/data-pvf/actParser.ts` | `.act` 解析（`[BASE ANI]`/`[SOUND]`/`[CASTING]`/`[SET ACTION]`；用于怪物） |
| `web-client/src/data-pvf/chrParser.ts` | `motions` 解析 L79/197/240/280-285/321-327（含 `etc motion`/`ghost motion`） |
| `web-client/src/data-pvf/atkParser.ts` | `hitWav` 解析 L53/169/178/218-219/302/349 |
| `web-client/src/pvfCatalog.ts` | `PvfSkillCombatSpec` 字段；`preloadEffectAnis` L3378-3382；`hitWav` L204/550/1511-1531；`loadSkillCombatSpec` 只读数值 |
| `web-client/src/audio.ts` | `playBgmTag` L70；`playSfxTag` L95-110 |
| `web-client/src/pvfFormat.ts` | `AniFrameDef.sound` L38；ani 解析 `sound` L270/326-333/392；`0x10 [PLAY SOUND]` u32 len+str；未知 tag L367-368 |
| `docs/verify/t135/ani_play_sound_out.txt` | 全库 `.ani` 0x10 PLAY SOUND 统计（117,679 ani → 812 文件 / 1,102 标签 / 537 不同名；按目录/TOP 音效名） |
| `game-files/ch12/Script.pvf`（只读 `pvf_reader.py`/`ani_parser.py`） | `.skl` 1,351；`skill/*skill.lst`；`character/<job>/animation|effect/**`；`passiveobject/character/<job>/**/*.obj`；`.atk [hit wav]` 3,078/3,570；`swordman.chr` motions/weapon wav |
| 既有 `docs/reverse/combat-skill-damage.md`（t2） | `.atk`/`.skl` 字段语义；`.ani` 帧时序（attack1 600/650/550ms 等）；`.atk` 的 hit wav 与 [damage reaction]/[push aside]/[lift up] |
| 既有 `docs/reverse/monster-dungeon-ai.md`（t3） | `.act`/`.ani` 怪物动作、`passiveobject`/`.obj`、目录约定 |
| 既有 `docs/reverse/attack-speed-frequency.md`（t95） | `.act`（`[BASE ANI]`/`[CASTING]`/`[SET ACTION]`) 与 `.ani` 时序/攻击框；动画帧时长基准 |
| `docs/audit/full-parity-gap-2027-01-02.md` | 仅 GAP-UI-08 涉及技能提示（MP/冷却文案）；**无技能表现/特效/音效条目** —— 本审计为新增发现 |
