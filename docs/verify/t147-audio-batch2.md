# t147：P0 音效第二批 —— `.chr [weapon wav]` + `.act [SOUND]` + GROUP 顺序播放 + 拾取/金币/UI 音（2027-01-02）

任务：t147（web-engineer-2，attempt `e695cc72-20bb-430d-9440-bb3594658f92`）。依据：`docs/audit/audio-gap-2027-01-02.md`（AUD-08/10/11/12/18..32 等剩余项）、`docs/reverse/audio-system.md`、`docs/reverse/audio-assets-inventory.md`、t133/T133 统计、t145 浏览器实测报告；第一批 t137+t142 结论（`docs/verify/t137-audio-batch1.md`、`t142-r20-audio-fix.md`）。写范围：`web-client/src` + `tests` + `docs/verify`。**未改** Java/PVF/矩阵/audit 脚本、未改 `docs/audit`、未重建 tracked dist（当前 `dist/assets/index-8pATNjAV.js`，799,347 B，16:00:30，captain 构建产物）。

## 0. 结论先行

1. **`.chr [weapon wav]` 已解析并接入**：`chrParser` 新增 `weaponWav: string[][]`（按块序、**保留空块占位**）；新纯函数模块 `src/data-pvf/weaponAudioTags.ts` 按 `job + weaponKey + 段号` 选标签。真实 A12：8 个 `.chr` / 48 块（每文件 6）/ **30 非空块 / 90 标签 / 62 唯一标签（全部存在于 audio.xml，missing=[]）**；`gunner.chr` 与 `atgunner.chr` 12 块**全空** → 枪手 2/5 仍无武器挥砍/命中音（不臆造）。
   - **挥砍起手**：`performNormalAttack` 先照旧播职业 `R_*_ATK`（job0/1/3/4）；**职业 attack 标签为空时**回退 `.chr [weapon wav]` 挥砍（job6 暗夜使者 `R_DAGGER`、job7 男格斗 `R_KNUCKLEA/B` 等由此有声）。4 标签块按段号奇偶 A/B 交替（1/3→A、2→B），2 标签块（法师/圣职/盗贼）固定首标签。**与角色音不叠加**（[待证] 无证据；明确选一种）。
   - **命中**：所用 `.atk [hit wav]` **非空优先**；为空（剑士/格斗等普攻 `.atk` 未写 hit wav）回退 `.chr [weapon wav]` 命中标签（4 标签 → `*_HIT` A/B 按段；2 标签 → 次标签）。**不叠加**。覆盖近战普攻（帧级 melee.hitWav）与子弹普攻项目。
   - 剑士 club：第 1 段 `R_STICKA` / `R_STICKA_HIT`，第 2 段 `STICKB_01` / `STICKB_HIT_01`，第 3 段回 A（[待证]）。
2. **`.act [SOUND]` 已解析并接入**：`actParser` 新增 `actSounds: {tag, offset?}[]`（`parseActSoundLines` 纯函数；offset 是标签后的首个数字，**语义未证：帧/毫秒/延迟未知 → 只保留不消费** [待证]）；`pvfCatalog.loadMonsterDef` 把每个动作 `.act` 的**首条** `[SOUND]` 标签映射到 `PvfMonsterDef.attackActionSounds`（与 `attackActionPaths` 同序）/ `actStaySound` / `actMoveSound` / `actDamageSound` / `actDownSound` / `actOverturnSound`。
   - 引擎接入：**怪物 attack 起手** → `.mob [attack sound]`（t137）+ `.act` 当前选中 attack action 的 `[SOUND]` 首条（按 `m.attackActionIndex`；与 attackSound **同标签去重**，不同标签两者都播 [待证]）；**受击（hp>0）** → `.mob [damage sound]` + `.act damage1` 首条（同标签去重）；**致死** → `.mob [die sound]` + `.act down` 首条（无 down 用 damage1；同标签去重）；**非致死击倒** → 状态转 down 时播 `.act down` 首条（与本次已播 damage 系同标签去重）。
   - 真实样本：`monster/act8/blackscalemoussambani/action/cannonattack.act` → `MOOSAM_SKILL_01`(0)、`MOOSAM_CANNON`(2)；`cannonattack2_1.act` → `MOOSAM_SKILL_03`(0)、`BL_SHOTCUN`(1)；`woodendoll_nb/action/damage1.act` → `R_HIT_WOOD2`(0)——3 组样本标签均在 audio.xml 存在。
3. **GROUP（关键反直觉结论）**：真实 audio.xml 64 GROUP / 130 成员（44 个多成员组、30 组含 RANDOM 成员 / 35 个 RANDOM 成员引用），**含 MUSIC 成员的 GROUP = 0**（直接成员 0；经 RANDOM 成员展开后仍 0）——与任务书「GROUP 内含 MUSIC 成员，取首个 MUSIC 作 BGM」的假设相反。因此 `pickBgmTagFromMapSounds` 的 GROUP 展开规则已实现为**通用数据驱动**（合成夹具可测到 MUSIC 成员返回该 MUSIC），但**真实 150 张 GROUP 首标签地图的 BGM 仍然无解**（数据里没有 MUSIC 可播，不臆造；需 PC 证据另找来源；第三批）。
   - **GROUP 顺序播放已实现**：`audioXml.resolveGroupPlayback(tags, groupId, rng)`（纯函数；成员 RANDOM 先解析、嵌套 GROUP 延迟累加、深度 ≤8 防环）→ `resourceManager.resolveGroupPlayback` → `GameAudio.playSfxTag` 按 `{tag, delayMs}` 用 `setTimeout` 调度；`setEnabled(false)` 清理未触发的 timer（防关闭后仍响）。DELAY 单位=秒 → ×1000ms（真实值 0/0.1/0.2/0.3/0.5/0.65/0.7/1/2/3/4/5/6/7/9/10；RANGE 0..10）；`DELAY_RANGE` 为随机抖动 [推断/中]；**按相对整组起点（绝对偏移）** 计算并按 delay 升序返回 [待证]（按「相对上一成员间隔」解释也可，但无证据；G_LOWKICK 两成员 0/0 同时起播、G_BACK_SUPLEX_START 0.5s=500ms 无歧义）。worker `loadAudioByTagOrPath` 对 GROUP 做兜底（取计划首成员）。
4. **拾取 / 金币 / UI**：`dungeonEngine.onItemPickedUpPacket`（0:39 成功包到达）**自机（actorId===selfActorId）**：金币（`isGold || 拾取物 itemId===0`）→ `GOLD_DROP1` 或 `GOLD_DROP2`（随机 50/50 [待证]）；非金币 → `ITEM_PICK`（二选一，不叠加 [待证]）。队友拾取、旧 3 参调用（无 actorId）不播；发送 1:46 请求时（`dg:pickup:`）不播。`main.handleUiClick` 命中已注册按钮 → `CLICK_BUTTON1`（真实有 `CLICK_BUTTON1..4` 四个 EFFECT，用 1 [待证]；只在此真实鼠标点击入口播一次，滑条拖动/槽位拖动/自动化 `executeButton` 调用不播）。
5. **脚步/落地：未做，列第三批**（证据弱）。探针发现 `.equ/.stk [move wav]` 真实值是**物品拿起/触碰音**（`POTION_TOUCH`→`sounds/stak/ptn.wav`、`NECKLACE_TOUCH`→`sounds/equip/acc/necklace.wav`、`BONE_TOUCH`、`FOOD_TOUCH` 等；51 个唯一值、5 个不在 audio.xml：`BONESWD_TOUCH`、`Bracelet_TOUCH`、`ROSARY_TOUCH`、`STONE_TOUCH`、`UI_MONEY_DROP`），**不是角色脚步音**。`.equ` 42,028 文件/41,548 行；`.stk` 6,703 文件/6,572 行（equipment+stackable 目录口径）。真正脚步/落地的数据源未定位 → 不猜。

## 1. 改动清单

| 文件 | 改动（行号为改后源码） |
|---|---|
| `web-client/src/data-pvf/weaponAudioTags.ts`（新，6,160 B） | 纯函数：`WEAPON_WAV_BLOCK_ORDER`（各职业 6 块 → 武器目录名；含 UNKNOWN/空位）、`weaponWavBlockFor(job, weaponKey)`（别名 lswd→hsword / bglove→boxglove / twinswd→twinsword / beamswd→beamsword）、`pickWeaponWav(weaponWav, job, weaponKey, comboStep, kind)`；头注释记录真实数据与 [推断/中]/[待证] 确定度 |
| `web-client/src/data-pvf/chrParser.ts` | L76-81 `ParsedChr.weaponWav: string[][]`；L200 变量；L272-281 `case 'weapon wav'`（每块提取反引号标签并去重、**空块也 push** 保持块序）；L383 返回 |
| `web-client/src/data-pvf/actParser.ts` | L30-31 `ActSoundCue {tag, offset?}`；L36-52 `parseActSoundLines`（反引号 tag + 首个数字 offset 原值；无标签行跳过）；L69 `ParsedAct.actSounds`；L129 计算；L133 返回（`soundLines` 原文保留向后兼容） |
| `web-client/src/data-pvf/audioXml.ts` | L333-368 `pickBgmTagFromMapSounds` 增加 GROUP 展开 → `pickMusicInGroup`（含嵌套、RANDOM 展开、深度 ≤8）；L375-413 `resolveGroupPlayback(tags, groupTag, rng)`（秒→ms、DELAY_RANGE 抖动、成员 RANDOM 先解析、嵌套 GROUP 累加、环防、delay 升序）；`audioTagKind`/`resolveAudioTagVariant` 未改（R20-F1/F2 行为保持） |
| `web-client/src/audio.ts` | L25 `sfxGroupTimers`；L85-86 `setEnabled(false)` 清 timer；L191 `resolveGroupPlan`（经 `res.resolveGroupPlayback`）；L204 `playSingleSfx`（原 playSfxTag 主体）；L227 `playSfxTag` 先看 GROUP 计划：delay≤0 立即、>0 `setTimeout` 调度并记 timer；非 GROUP 走原路径。未改 RANDOM 变体解析/缓存/inflight/unlock |
| `web-client/src/resourceManager.ts` | L11 import `resolveGroupPlayback`；L149-151 `resolveGroupPlayback(tagOrPath)` 透传 audioTags |
| `web-client/src/pvfWorker.ts` | L38 import；L1011-1015 GROUP 兜底：若 key 是 GROUP → 取 `resolveGroupPlayback` 首成员标签继续（正常主线程已展开，不会到达） |
| `web-client/src/pvfCatalog.ts` | L269-272 `JobClassMeta.weaponWav?`；L293 `PaperdollRig.weaponWav?`；L969 jobs.set 透传；L2173 buildPaperdollRig 把 `meta.weaponWav` 带到 rig；L495-501 `PvfMonsterDef` 新字段 `attackActionSounds / actStaySound / actMoveSound / actDamageSound / actDownSound / actOverturnSound`；L3201/L3236 actionSound Map；L3210-3233 actResults 带 `snd`（首条 SOUND）；L3260-3268 组装；L3320 有数据才挂字段 |
| `web-client/src/dungeonEngine.ts` | L42 import `pickWeaponWav`；L2642-2653 `performNormalAttack`：`nextComboStep`、职业 attack 标签优先、空则 weapon swing；L2706/2783/2804/2926/2951 五处普攻命中 `hitWav: this.attackHitWav(...)`（.atk hitWav 优先，空回退 weapon hit）；L3045-3072 `weaponWavTag` / `attackHitWav` / `playSfxSafe`；`playPlayerSfx` 改为返回 boolean（其他调用方不关心返回值）；L1899-1904 自机拾取成功音（ITEM_PICK / GOLD_DROP1|2，随机）；L5461 受击 `actDamageSound`；L5562 致死 `actDownSound`；L5576-5577 非致死 down 动作 `actDownSound`；L5939 attack 起手 `attackActionSounds[m.attackActionIndex]`（在 attackActionIndex 赋值后；与 attackSound 去重） |
| `web-client/src/main.ts` | L2961-2963 `handleUiClick` 命中已注册按钮 → `void this.audio.playSfxTag('CLICK_BUTTON1')`（在 `executeButton(b.id)` 前） |
| `web-client/tests/data-pvf/t147AudioBatch2.test.ts`（新，10 项） | CHR-PARSE / PICK / REAL-AUDIO-TAGS / REAL-GROUP-NO-MUSIC / GROUP-PLAYBACK / GROUP-PLAYBACK-SYNTH / BGM-GROUP-EXPAND / ACT-SOUND / ACT-SOUND-LINES / SOURCE 锚点 |
| `web-client/tests/battle/t147AudioBatch2Events.test.ts`（新，6 项） | WEAPON-SWING / WEAPON-HIT / ACT-ATTACK-SOUND / ACT-DAMAGE-DOWN / PICKUP-SFX / AUDIO-GROUP-QUEUE |
| `web-client/tests/data-pvf/fixtures/t147/`（新，11 文件） | 真实 PVF 抽取：`weaponwav-{swordman,fighter,mage,priest,thief,gunner}.chr.txt`（逐字 `[weapon wav]` 段，含原注释）、`cannonattack.act.txt`、`cannonattack2_1.act.txt`、`monster_act8_woodendoll_nb_action_damage1.act.txt`、`…damage2.act.txt`、`audio-groups-subset.xml`（真实 GROUP `G_LOWKICK/G_KBUGS_AMB/G_LORIEN/G_BACK_SUPLEX_START` + `R_BIRD_LOOP` RANDOM + 相关 EFFECT/RANDOM，逐字） |
| `docs/verify/t147-audio-batch2.md`（本报告） | — |
| `docs/verify/t147-gate.json`、`t147-behavior-drift.json` | 门禁证据（归档） |

未改：`docs/audit/**`、t145 报告、Java/PVF、audit 脚本、`audioXml.resolveAudioTagVariant/pickWeightedRandom`、`playerAudioTags.ts`、tracked `web-client/dist/**`。

## 2. 事件 → 标签 → 来源（真实数据驱动）

| 事件 | 标签来源（数据） | 触发/规则 | 确定度 |
|---|---|---|---|
| 玩家普攻挥砍起手（近战/冲刺/跳跃普攻入口） | 职业 `R_*_ATK`（`playerAudioTags.ts`，t137）→ **空** → `.chr [weapon wav]` 选定块的挥砍标签（4 标签：A/B 按段；2 标签：首） | `performNormalAttack` 入口，段号 = `(comboStep%3)+1`；**不叠加**（职业标签存在时只用职业标签） | 数据 [PVF] 高；A/B 交替、优先级 [推断/中] [待证] |
| 玩家普攻命中（近战帧级 melee.hitWav；枪手普攻子弹 hitWav） | `.atk [hit wav]`（t137）非空 → 它；空 → `.chr [weapon wav]` 命中标签（4 标签：`_HIT` A/B 按段；2 标签：次） | 命中成功（`damageSingleMonster(..., hitWav)` 保持不变，只在构造 hitWav 时回退） | 优先级规则 [推断/中] [待证] |
| 怪物 attack 起手 | `.mob [attack sound]`（t137）+ `.act` 当前 attack action 的 `[SOUND]` 首条（`attackActionSounds[m.attackActionIndex]`） | 进入 attack 状态（`decision.action==='attack'`）|| `attackActionIndex` 赋值后；同标签去重；不同标签两者都播 | 首条起手 [待证]；offset 未消费 [待证] |
| 怪物受击（存活） | `.mob [damage sound]`（t137）+ `.act damage1` 的 `[SOUND]` 首条（`actDamageSound`） | `damageSingleMonster` hp>0 分支；同标签去重 | [推断/中] [待证] |
| 怪物致死 | `.mob [die sound]`（t137）+ `.act down` 的 `[SOUND]` 首条（无 down 用 damage1） | hp<=0 致死分支；同标签去重 | [推断/中] [待证] |
| 怪物非致死击倒（reaction=down） | `.act down` 的 `[SOUND]` 首条 | 状态转 down 时；与本次已播 damage/damageSound 同标签去重 | [推断/中] [待证] |
| 自机拾取成功（0:39） | 金币 → `GOLD_DROP1`/`GOLD_DROP2`（EFFECT，随机 50/50）；非金币 → `ITEM_PICK`（EFFECT） | `onItemPickedUpPacket`，仅 `actorId===selfActorId`；二选一不叠加；旧 3 参不播；队友不播；发送 1:46 时不播 | 标签 [PVF] 高；触发/选择 [推断/中] [待证] |
| UI 按钮点击（鼠标） | `CLICK_BUTTON1`（EFFECT；真实另有 CLICK_BUTTON2..4） | `handleUiClick` 命中已注册按钮（`executeButton` 前）一次 | 用 1 还是随机 [待证] |
| 任意 SFX 标签是 GROUP | `audioTags.groups`（64 组/130 成员，DELAY/DELAY_RANGE 秒） | `GameAudio.playSfxTag` → `resolveGroupPlayback` → 延迟调度成员（成员 RANDOM 先解析为具体变体再播放，不以组名请求加载）；关闭音效清 timer | DELAY 相对起点 [待证]；数据 [PVF] 高 |
| 地图 `[sound]` 首标签是 GROUP → BGM | 规则：GROUP 展开找首个 MUSIC | 已实现；**真实 64 组 0 个 MUSIC 成员 → 仍 null**（150 张 GROUP 首标签图的 BGM 仍无解，不臆造） | 实测 [PVF] 高 |

## 3. 真实数据统计（本轮独立探测，game-files/ch12）

### 3.1 `.chr [weapon wav]`（PvfReader list_dir('character') → 8 个 `.chr`）
- 8 文件 × 6 块 = **48 块**；**30 非空**（swordman 5、fighter 5、atfighter 5、mage 5、priest 5、thief 5；gunner 0、atgunner 0）；**90 标签**、**62 唯一**。
- 布局：4 标签（swordman/fighter/atfighter）`[挥砍 A, 挥砍 B, 命中 A_HIT, 命中 B_HIT]`；2 标签（mage/priest/thief）`[挥砍, 命中]`；gunner/atgunner 全空。
- 62 唯一标签在 audio.xml **全部存在**（RANDOM 或 EFFECT；如 `R_MINERALSWDA` 是 RANDOM（MINERALSWDA_01..03 33/33/34）、`MINERALSWDB` 是 EFFECT `sounds\char\swordman\weapon\minSwdB.wav`、`R_KNUCKLEA` RANDOM → KNUCKLEA_01、`R_DAGGER` RANDOM → DAGGER_01/02 50/50）。
- 块序 ↔ 武器目录（注释韩文名 + `.equ [item group name]` + `equipment/character/<job>/weapon/<dir>/` 交叉核对）：swordman `ssword/katana/club/hsword/''/beamsword`；fighter、atfighter `knuckle/gauntlet/claw/boxglove/''/tonfa`；mage `spear/pole/rod/staff/broom/''`；priest `cross/rosary/totem/scythe/axe/''`；thief `dagger/twinsword/vajra/wand/''/chakram`；gunner、atgunner `revolver/automatic/musket/hcannon/bowgun/''`（空）。
- 这些映射是**从韩文注释语义对照目录名推断**（[推断/中]）；块序/标签本身是 [PVF] 高。换 PVF 若有新武器/改序需复核（`WEAPON_WAV_BLOCK_ORDER` 是显式表）。

### 3.2 GROUP（audio.xml 64 组）
- 64 组 / 130 成员 / **44 个多成员组**；**30 组含 RANDOM 成员**（35 个 RANDOM 成员引用）。示例：`G_BACK_SUPLEX_START` → `FT_BACK_SUPLEX`(EFFECT) DELAY 0.5s；`G_LORIEN` → `R_BIRD_LOOP`(RANDOM) DELAY 4.0 RANGE 2.0；`G_AMON` → `R_FLYDRAGON_LOOP`(RANDOM)；`G_SNOW` → `R_SNOW_AMB`(RANDOM)；`G_LOWKICK` → `FT_KICK_LOW_01`(EFFECT) + `LOWKICK_SWING`(EFFECT) 均 0/0；`G_KBUGS_AMB` → `KBUGS_AMB` 5+3、`R_CRICKET_LOOP` 4+3、`R_MONKEY_LOOP` 9+3。
- **含 MUSIC 成员的 GROUP = 0**（直接 0；经 RANDOM 展开后仍 0）。`pickBgmTagFromMapSounds(Object.keys(groups), realTags)` → null。→ GROUP 是环境/对白/技能音组；150 张 GROUP 首标签地图不是「BGM 被 GROUP 遮挡」而是数据里就没有 MUSIC 可播。

### 3.3 `.act [SOUND]`（口径：`monster/` 目录，`[SOUND]…[/SOUND]` 块内反引号）
- `monster/` 下 `.act` 共 **6,189**；含 `[SOUND]` 块 **1,724 个文件 / 2,889 条 cue / 1,009 个唯一标签**；其中 **6 个标签不在 audio.xml**（`DIRE_MOUTH`、`MEGAIRA_ATK_02`、`MILITIAN_ATK02`、`M_MCGEE`、`R_IGHOULC_SKILL`、`R_PCHAIR_DMG`）→ 引擎不猜，GameAudio 在加载失败时计数 + 每标签告警一次。
- 口径差异说明：`docs/audit/audio-gap-2027-01-02.md` 的「2,121 文件 / 3,453 值 / 1,198 标签」为 t133 的**全库 `.act`** 口径（8,933 个 `.act` 含非 monster 目录/其它写法）；本轮只统计 `monster/` 目录 + `[SOUND]` 块，故数字更小（6,189 文件中 1,724 含 SOUND）。两口径均指向同一结论：monster 动作 `.act [SOUND]` 数据量大且此前 0 消费。
- 采样样本（夹具）：`cannonattack.act`（1593 B）`MOOSAM_SKILL_01` 0 / `MOOSAM_CANNON` 2；`cannonattack2_1.act`（934 B）`MOOSAM_SKILL_03` 0 / `BL_SHOTCUN` 1；`woodendoll_nb/action/damage1.act`（169 B）`R_HIT_WOOD2` 0；5 个标签均在 audio.xml（EFFECT）。`soundLines` 原文在 fixture 中长度 2/2/1。

### 3.4 拾取/金币/UI/脚步
- 真实 audio.xml 存在：`ITEM_PICK`、`GOLD_DROP1`、`GOLD_DROP2`、`CLICK_BUTTON1..4`（均 EFFECT）；**不存在** `GOLD_DROP`、`CLICK_BUTTON`（不得使用）。
- `.equ/.stk [move wav]`：`.equ` 42,028 文件 / 41,548 行；`.stk` 6,703 文件 / 6,572 行；**51 个唯一值**（`APC_PACK_TOUCH`、`AXE_TOUCH`、`BEAMSWD_TOUCH`、`BGLOVE_TOUCH`、`BONE_TOUCH`、`BOOK_TOUCH`、`BOTTLE_TOUCH`、`BOWGUN_TOUCH`、`BRACELET_TOUCH`、`BROOM_TOUCH`、`CLAW_TOUCH`、`CLOTH_TOUCH`、`CROSS_TOUCH`、`DAGGER_TOUCH`、`FOOD_TOUCH`、`POTION_TOUCH`、`NECKLACE_TOUCH` …）；**5 个不在 audio.xml**（`BONESWD_TOUCH`、`Bracelet_TOUCH`、`ROSARY_TOUCH`、`STONE_TOUCH`、`UI_MONEY_DROP`）。样本作用域（`[move wav]` 与 `[icon]`/`[stackable type]` 或 `[equipment type]` 相邻，`POTION_TOUCH`→`sounds\stak\ptn.wav`、`NECKLACE_TOUCH`→`sounds\equip\acc\necklace.wav`）→ **物品拿起/触碰音，不是脚步**。

## 4. 规则确定度汇总

- **[PVF] 高**：`.chr [weapon wav]` 48 块/30 非空/90 标签/62 唯一且全存在；各块标签原文；gunner/atgunner 全空；`.act [SOUND]` 样本、monster 全量统计、6 个缺失标签；GROUP 64/130/44 多成员/30 含 RANDOM/0 含 MUSIC；DELAY/RANGE 数值与单位秒；ITEM_PICK/GOLD_DROP1,2/CLICK_BUTTON1..4 存在、GOLD_DROP/CLICK_BUTTON 不存在；`.equ/.stk [move wav]` 51 值=物品触碰音。
- **[推断/中]**：块序↔武器目录映射（韩文注释 + 目录 + group name 对齐）；挥砍 A/B 奇偶交替与命中 A/B 同规则；职业 R_*_ATK 存在时不用武器挥砍（不叠加）；`.atk hit wav` 非空优先、否则 weapon hit（不叠加）；`.act` 首条起手 + 与 `.mob` 字段同标签去重、不同标签都播；offset 不消费；GROUP DELAY 相对组起点（绝对偏移）；GOLD_DROP1/2 用于金币拾取；CLICK_BUTTON1 通用按钮音。
- **[待证]**：以上所有触发时点（PC 调用点未静态/动态定位，t132 §7）；A/B 与段号的真实对应；`.act` offset 的真实单位/语义；GROUP DELAY 语义；金币/物品拾取二选一是否 PC 如此。

## 5. 测试与门禁

新增测试（cwd=web-client）：
- `node --test tests/data-pvf/t147AudioBatch2.test.ts` → **10/10**：`T147-CHR-WEAPONWAV`（真实片段 6 块、空块占位、4/2/全空布局、6 夹具 25 非空/70 标签/62 唯一，+atfighter 复制 = 真实 30/90）、`T147-PICK-WEAPONWAV`（A/B 交替、2 标签固定、空块/未知/枪手空串、别名、段号 0 归一）、`T147-REAL-AUDIO-TAGS`（真实 audio.xml：62 标签 missing=[]、RANDOM 变体、ITEM_PICK/GOLD_DROP/CLICK_BUTTON 存在、GOLD_DROP/CLICK_BUTTON 不存在、`.act` 采样标签存在）、`T147-REAL-GROUP-NO-MUSIC`（64 组/130 成员/44 多成员/直接 MUSIC 0/RANDOM 路径 0、`pickBgmTagFromMapSounds(全部组名)=null`）、`T147-GROUP-PLAYBACK`（G_LOWKICK 0/0、G_BACK_SUPLEX_START 500ms、G_KBUGS_AMB rng0→CRICKET_01@4000/KBUGS_AMB@5000/MONKEY_01@9000、rng0.5→CRICKET_02@5500/KBUGS_AMB@6500/MONKEY_02@10500、G_LORIEN rng0→BIRD_01@4000、rng0.5→BIRD_03@5000、未知/空/null/非组 → []）、`T147-GROUP-PLAYBACK-SYNTH`（嵌套延迟累加 300+500ms、RANDOM 变体、自引用环 8 层终止、非组不展开）、`T147-BGM-GROUP-EXPAND`（合成 GROUP 含 MUSIC → 取首个 MUSIC、嵌套、混合成员；真实 G_LORIEN → null；直接 MUSIC 回归）、`T147-ACT-SOUND`（真实 3 夹具 tag+offset、soundLines 原文保留、baseAni 正常、无 SOUND → []）、`T147-ACT-SOUND-LINES`（缺 offset/空行/无标签行/多数字取首个/负数）、`T147-SOURCE`（引擎/audio/main/resourceManager/worker/catalog 锚点）。
- `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t147AudioBatch2Events.test.ts` → **6/6**：`T147-WEAPON-SWING`（job0 只播 R_SM_ATK 不叠加武器；job6 R_DAGGER；job7 A/B 交替；job4 角色标签优先；job2 无武器标签）、`T147-WEAPON-HIT`（`.atk hitWav=''` → club R_STICKA_HIT/STICKB_HIT_01；命中成功播 melee.hitWav；`.atk hitWav='AXE_HIT'` 优先且不叠加；thief 2 标签固定 R_DAGGER_HIT；gunner 空）、`T147-ACT-ATTACK-SOUND`（attack 起手播 GOLEM_ATK + MOOSAM_SKILL_01；同标签只播一次；多 attack action 按 attackActionIndex；无 act 字段保持原行为）、`T147-ACT-DAMAGE-DOWN`（存活 → R_GOBLIN_DMG + MOOSAM_DMG_ACT，不播 down/die；致死 → R_GOBLIN_DIE + MOOSAM_DOWN_ACT，不播 damage；同标签去重；非致死 down → 播放 actDownSound 一次）、`T147-PICKUP-SFX`（自机物品 ITEM_PICK、不让金币音；金币 GOLD_DROP1|2 恰一个且不播 ITEM_PICK；64 次两标签都出现；队友不播；旧 3 参不播）、`T147-AUDIO-GROUP-QUEUE`（G_LOWKICK 0ms 立即 + 40ms 延迟按序加载；不以组名请求；长延迟 150ms 在 setEnabled(false) 后不再播；非 GROUP 单标签路径仍走）。

全量回归（最终代码，cwd=web-client）：
- `npx tsc --noEmit` → exit 0
- `tests/data-pvf/*.test.ts` → **210/210**（原 200 + t147 10；含 t137Audio 10/10）
- `tests/battle/*.test.ts` → **232/232**（原 226 + t147 6；含 t137AudioEvents 12/12、t66 9/9）
- `tests/physics` 52/52、`tests/acceptance` 41/41、`tests-protocol` 72/72、`tests-protocol-ui` 32/32、`tests-integration` 11/11
- `tests/baseline` **13/14**：`dist 与当前 src 重建产物等价` 预期失败（tracked dist 为 captain 16:00:30 的 `index-8pATNjAV.js` 799,347 B，本轮未重建；不重建 tracked dist）
- 门禁（仓库根）：`node web-client/scripts/audit/scan-unverified-semantics.mjs --out %TEMP%\t147-gate.json --quiet` → exit 0；`--strict --quiet` → exit 0；summary `{"blockers":0,"warnings":0,"infos":50,"consumedSemantics":108,"fallbacks":132,"fallbackConsumed":40,"codeMagic":929,"commentMagic":481,"ignoredHits":483}`，coverage discovered 79 / scanned 14 / missing 65（t142 时 78/14/64；新增 `weaponAudioTags.ts` 进 coverage.missing，如实记录；`commentMagic` 478→481 为注释内数字命中 +3，无 blocker/warning）
- `node web-client/scripts/audit/scan-behavior-drift.mjs --out %TEMP%\t147-drift.json --quiet` → exit 0，summary `{"blockers":0,"warnings":0,"infos":0,"models":4}`；`--strict --quiet` → exit 0；`--demo t48 --quiet` → exit 2（期望反例）
- 证据：[t147-gate.json](t147-gate.json)、[t147-behavior-drift.json](t147-behavior-drift.json)

## 6. 遗留（未做/第三批，如实）

1. **脚步/落地未接**：`.equ/.stk [move wav]` 实测语义是物品拿起/触碰音（51 唯一值，5 个缺标签），不是脚步；玩家本体动作 `.ani` 帧 0x10 sound 未消费（t137 只消费独立 `aniVfxs` 的帧 sound）；真正脚步/落地数据源与触发点待证 → 第三批。
2. **`.act [SOUND]` 精确 offset 与时机**：offset 语义未证（帧/毫秒/延迟）→ 不消费；只按动作起手播首条；多行（如 cannonattack 2 条、cannonattack2_1 2 条）只播首条，第二条不播；stay/move/overturn 的 `.act` 音只解析进 `actStaySound/actMoveSound/actOverturnSound` 未播（防待机/移动每帧刷音）；`damage2` 动作的 `.act` 未接（只 damage1/down）；怪物 `down` 动作的 `.mob [die sound]`/`.act` 在非致死击倒时仅 actDownSound（无 .mob 对应字段）。
3. **GROUP**：真实 64 组 0 MUSIC 成员 → 150 张 GROUP 首标签地图 BGM 仍无解（不是可修 bug，需 PC 证据）；地图 `[sound]` 的 EFFECT/AMBIENT/GROUP 环境音多标签未接（`main`/`dungeonEngine` 只挑首个 MUSIC 作 BGM）；AMBIENT 循环（LOOP_DELAY/LOOP_DELAY_RANGE/LOOP_TIMES/坐标衰减/pan）、VOLUME_ADJUST/PRIORITY/并发上限/混音未做；GROUP 播放的 DELAY 语义（相对起点 vs 相对前一成员）[待证]；嵌套 GROUP 延迟累加与环防已测但真实无嵌套（合成夹具覆盖）。
4. **技能音效**：技能 `.atk [hit wav]`/技能近战 `melee.hitWav`/技能专属命中音/`.skl` 无音效字段（技能音来自 `.ani` 帧 sound 与 `.atk`）——本轮只做普攻（近战/子弹）的 `.atk hitWav` + weapon hit 回退；技能 cast/命中、`.obj [create sound]`、`.npc [field wav]`、纸娃娃动作帧 sound 未接。
5. **`.chr [weapon wav]` 映射表**：韩文块注释 → 武器目录名的对应是推断；换 PVF 若有新武器类型/改块序需更新 `WEAPON_WAV_BLOCK_ORDER`；gunner/atgunner 无武器 wav（数据缺失）；job2/5 普攻仍静默；job6 `R_TF_ATK12` 等攻击候选未接（语义未确认，t142 记录）；职业 R_*_ATK 存在时武器挥砍不播（不叠加 [待证]）；`applyHitboxDamage` 矩形回退路径（`.ani` 未就绪/无帧框）不播命中音（只有帧级 melee.hitWav 路径）；`damageSingleMonster` 多段命中同帧多次调用的节流未做（沿用 t137 逐 hit 一次）。
6. **`.act` 标签缺失**：monster/ 目录 1,009 唯一标签中 6 个不在 audio.xml（`DIRE_MOUTH`、`MEGAIRA_ATK_02`、`MILITIAN_ATK02`、`M_MCGEE`、`R_IGHOULC_SKILL`、`R_PCHAIR_DMG`）；GameAudio 已有 decodeFailures + 每标签一次告警，不猜、不阻断。
7. **UI 音**：`CLICK_BUTTON1..4` 具体语义/是否按按钮类型或随机未证；只接鼠标按钮命中一处（`handleUiClick`），协议 UI/世界点击/NPC 对话等其它点击路径未接；鼠标滚轮/拖拽不播。
8. **金币**：`GOLD_DROP1/2` 名称像掉落；作为金币拾取音是任务书的假设，[待证]；随机 50/50 为选定规则；金币与物品二选一（不同时播 ITEM_PICK）为选定规则。
9. **未浏览器实测**：tracked dist 未重建（captain 统一构建后另派复测）；单测覆盖真实夹具 + 真实 audio.xml 全量标签/统计，但群组延迟真实听感、`.act` 首条起手音听感、拾取音听感需浏览器/PC 验证。
10. **口径差异**：`.act [SOUND]` 全库 t133 口径（2,121 文件/3,453 值/1,198 标签）与本轮 monster/ 目录口径（6,189 中 1,724 文件/2,889 cue/1,009 标签）不同，报告已注明；t147 以 monster/ 目录为准（怪物动作音是本轮目标）。

## 7. 复审记录

（待 reviewer 复审后追加。）
