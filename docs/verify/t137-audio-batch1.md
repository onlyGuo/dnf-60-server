# t137：P0 音效第一批 —— RANDOM/GROUP 修复 + BGM 标签 + 命中/怪物/帧 sound/玩家事件 + unlock 接线（2027-01-02）

> **t142 复审更正（R20-F1/F2，2027-01-02）**：round-20 复审指出两处事实偏差并已修复——① `DREAMMAN_DMG_01` 自引用 RANDOM 组旧实现把同名成员继续展开致抽样 ≈99.7% 偏 `DREAMMAN_DMG_02`（应 50/50；影响 `chiefmong.mob [damage sound]`）；② job 6 `TF_JUMP` 真实存在（旧表/报告/测试误称缺失，暗夜使者起跳无声）。本文 §1 自引用说明、§2 job6 表、§5 测试计数/用例、§6 #7 已就地更正；详见 `docs/verify/t142-r20-audio-fix.md`。§5 的回归计数（battle 208 / data-pvf 190 等）为 t137 时点快照，t138/t139/t142 之后以实际为准。

任务：t137（web-engineer-2，attempt `ffb97d43-ec9b-4b19-89ae-f3da232122cd`）。依据：t132 `docs/reverse/audio-system.md`、t133 `docs/reverse/audio-assets-inventory.md`、t134 `docs/audit/audio-gap-2027-01-02.md`（AUD-BASE-01..09）、t135 `docs/audit/skill-presentation-gap-2027-01-02.md`；用户 12:13 反馈「音效没有」。

**结论先行（根因与修复）**：
1. **RANDOM 解析 0/1,298**：旧 `pvfWorker.loadAudioXml` 用 `/ID="([^"]+)"/gi` 抽 RANDOM 子项，真实 audio.xml 是 `<ITEM TAG="SM_ATK_01" PROB="33"/>` → 1,298 组 RANDOM（3,239 ITEM）全部丢失，所有 `R_*`（玩家挥砍/受击/死亡、怪物受击/死亡、NPC 语音、`.map [sound]` 等）查不到并静默无声。已改为纯函数 `parseAudioXml`：`TAG`+`PROB` 解析、`PROB` 加权选变体、嵌套 RANDOM 展开（≤8 层）、GROUP 解析、属性留存。**真实文件恢复 1,298 RANDOM / 3,239 ITEM、64 GROUP / 130 ITEM**。
2. **BGM 标签错误**：`M_CHARACTERSELECTSTAGE_NEW` 不在 audio.xml（三处：main L950/965/1025）→ 改真实 `M_CHARACTER_SELECT_NEW`（`music/characterSelectStage_new.ogg`）。城镇 `map.sounds[0]` / 地下城房间 `map.sounds[0]` 无条件取第一个标签（仅 ≈75% 首标签是 MUSIC）→ 改为「首个属于 MUSIC 的标签」，无则告警一次并跳过。
3. **事件从不播**：`hitWav` 只有破坏物用；`.mob` 五类音效字段未解析；`.ani` 帧 `sound` 全码无消费者；玩家事件无接线。已按事件接通（见 §4），全部数据驱动、标签缺失不猜。
4. **解锁入口不足（AUD-BASE-01）**：`unlock()` 只在 btnAudio click 与 canvas 首次 mousedown。已改为全局 `pointerdown`/`keydown` 捕获阶段手势解锁（覆盖登录/注册 DOM 按钮、Enter、纯键盘玩家），`unlock` try/catch + 失败计数可重试；`settings:toggle_audio` 真实停/恢复 BGM。
5. **RANDOM 缓存陷阱（AUD-BASE-04）**：旧 `GameAudio.fetchAndDecode` 以标签名为缓存键 → RANDOM 永远第一次变体。改为**先按 PROB 选变体、再按实际变体标签缓存/加载**；worker 回传实际命中标签。
6. **talkWav 双播**：`openNpcDialog` 与 `interactWithNpcPlacement` 都播 `talkWav`；去重为只在交互入口播一次。

---

## 1. 真实 audio.xml 解析统计（`game-files/ch12/audio.xml`，763,079 B）

`parseAudioXml` 全量解析（测试 `T137-REAL-AUDIO` 在真实文件存在时运行）：

| 项 | 旧实现 | 新实现（实测） |
|---|---|---|
| RANDOM 组 | **0** / 1,298 | **1,298** |
| RANDOM ITEM（TAG+PROB） | 0 / 3,239 | **3,239**（PROB 1..100，全部有限正数；warnings=0） |
| GROUP 组 / 成员 | 0 / 0 | **64 / 130**（DELAY/DELAY_RANGE 秒） |
| EFFECT 有效 | 6,444（含 .ogg 归 music） | 6,443 + 1 个 `.ogg`EFFECT（`FINALSPIRIT`，旧规则 `.ogg`→music）→ music=171 |
| MUSIC | 170 | 171（170 MUSIC + 1 个 .ogg EFFECT） |
| AMBIENT | 571（并入 effects） | 571（单独归类 `ambient`，同时保留在 effects 兼容旧 `loadAudioByTagOrPath`） |
| 空 `<EFFECT/>` | 跳过 | 跳过（`stats.skipped=1`） |
| 属性 | 未解析 | `attrs`：VOLUME_ADJUST/PRIORITY/LOOP_DELAY/LOOP_DELAY_RANGE/DELAY/DELAY_RANGE 等（只解析留存，本批不消费混音） |

说明：t133 统计「EFFECT 6,445（含 1 空）、MUSIC 170、AMBIENT 571」；新实现按旧规则把 `.ogg` 文件（FINALSPIRIT）归入 music，故 music 171 / effects 7,014（6,443 + 571），与 t133 不矛盾。

示例（真实片段，见夹具 `tests/data-pvf/fixtures/t137/audio-subset.xml`）：
- `R_SM_ATK` → `[{SM_ATK_01,33},{SM_ATK_02,33},{SM_ATK_03,34}]`（固定 rng 边界：`<0.33`→01，`[0.33,0.66)`→02，`≥0.66`→03）
- `G_BACK_SUPLEX_START` → `[{FT_BACK_SUPLEX, delay 0.5, delayRange 0}]`
- `SM_ATK_01` → `sounds/char/swordman/sm_atk_01.wav`，attrs `{volumeAdjust:0, priority:0}`
- `M_FOREST_TOWN` → `music/forest_town.ogg`，attrs `{loopDelay:0, volumeAdjust:0}`
- `MOSQUITO_LOOP` → `sounds/effect/amb/mosquito.wav`，attrs `{loopDelay:30, loopDelayRange:10}`

RANDOM 嵌套与自引用（**t142/R20-F1 更正，见 `docs/verify/t142-r20-audio-fix.md`**）：真实文件全库唯一自引用 RANDOM 组是 `DREAMMAN_DMG_01`（`audio.xml` L11391 `EFFECT DREAMMAN_DMG_01` wav + L11392 `EFFECT DREAMMAN_DMG_02`；L11518-11520 `RANDOM DREAMMAN_DMG_01` 成员 `{DREAMMAN_DMG_01:50, DREAMMAN_DMG_02:50}`）——**不是「非真嵌套」这么轻**：t137 原实现会把选回的**同名成员**继续按 RANDOM 展开重掷到 8 层上限，4,000 次抽样 3,987 次落 `DREAMMAN_DMG_02`、13 次落 `01`（≈99.7%:0.3%，应 50/50），真实 `monster/act8/chiefmong/chiefmong.mob` 的 `[damage sound] DREAMMAN_DMG_01` 因此恒定偏播 02 受击音。**t142 已修**：`resolveAudioTagVariant` 对 depth≥1 的成员若命中同名具体标签（effects/music）则视为终态返回（`audioXml.ts` `hasConcreteSameName`），worker 对同名具体标签不再二次随机；修后抽样 01:1981 / 02:2019（≈50/50，固定 rng 0→01、0.5→02）。真嵌套（`R_TEST_NESTED → R_SM_ATK → SM_ATK_0x`，成员为纯 RANDOM 组名不命中具体标签）仍正常展开；纯循环仍由 8 层上限终止。GROUP 成员有 35 个引用 RANDOM（如 `G_BACK_SUPLEX_START` 组）——**本批仅解析 GROUP，不播放 GROUP**（列遗留）。

---

## 2. 玩家职业前缀（实测更正任务书假设）

任务书假设 `WZ_`=格斗家。实测 audio.xml EFFECT 的 FILE 目录反查：
- `sounds\char\swordman` → **SM**（鬼剑士 job 0）
- `sounds\char\fighter` → **FT**（格斗家 job 1）
- `sounds\char\gunner` → **GN**（神枪手 job 2）
- `sounds\char\wizard` → **WZ**（魔法师 job 3）← **WZ 是魔法师，不是格斗家**
- `sounds\char\priest` → **PR**（圣职者 job 4）
- `sounds\char\gunner_f` → **FG**（神枪手(女) job 5）
- `sounds\char\thief` → **TF**（暗夜使者 job 6）
- `sounds\char\fighter_m` → **MF**（格斗家(男) job 7）

新模块 `src/data-pvf/playerAudioTags.ts`（`PLAYER_AUDIO_TAGS` + `pickPlayerAudioTag(job, event, comboStep)`）：

| job | attack（挥砍起手） | damage（受击） | die（死亡） | jump（起跳） |
|---|---|---|---|---|
| 0 鬼剑士 | R_SM_ATK | R_SM_DMG | SM_DIE | SM_JUMP |
| 1 格斗家 | R_FT_ATK | R_FT_DMG | R_FT_DIE | FT_JUMP |
| 2 神枪手 | —（无 R_GN_ATK） | R_GN_DMG | R_GN_DIE | GN_JUMP |
| 3 魔法师 | R_WZ_ATK | R_WZ_DMG | WZ_DIE | WZ_JUMP |
| 4 圣职者 | R_PR_ATK_01/02/03（按连段） | R_PR_DMG | PR_DIE | PR_JUMP |
| 5 女枪手 | —（无 R_FG_ATK；有 R_FG_HIT 但语义未确认，未猜） | R_FG_DMG | R_FG_DIE | FG_JUMP |
| 6 暗夜使者 | —（攻击候选 `R_TF_ATK12`/`TF_ATK12_01/02`/`TF_ATK3/4` 真实存在但语义未确认 → 未接；t142 记录） | R_TF_DMG | TF_DIE | **TF_JUMP**（t142/R20-F2 更正：真实存在，`sounds/char/thief/tf_jump.wav`） |
| 7 男格斗家 | — | R_MF_DMG | MF_DIE | MF_JUMP |

`T137-REAL-AUDIO` 断言上表全部标签在真实 audio.xml 存在（missing=[]）。无标签职业/事件返回空串 → 引擎不播（不猜标签、不造音效）。**事件语义与触发时点是 [推断/中]/[待证]**（t132 §7：PC 调用点未静态定位）；本表为显式回退，待 PC 录屏/动态实测校准。

---

## 3. 改动清单（15 个文件）

| 文件 | 改动 |
|---|---|
| `src/data-pvf/audioXml.ts`（新，纯函数） | `parseAudioXml`（EFFECT/MUSIC/AMBIENT/RANDOM/GROUP + 属性 + warnings/stats）、`pickWeightedRandom`（PROB 加权，rng 注入）、`resolveAudioTagVariant`（RANDOM 解析，嵌套≤8 层）、`isRandomAudioTag`、`audioTagKind`、`pickBgmTagFromMapSounds`；`AudioTagMap` 加可选 `randomItems/groups/ambient/attrs`（旧 `music/effects/random` 保持） |
| `src/pvfWorker.ts` | `AudioTagMap` 改从 `audioXml.ts` 导入/再导出；`loadAudioXml`（L685）改用 `parseAudioXml`（L699），audioTags 带 randomItems/groups/ambient/attrs，MUSIC 仍经 manifest 映射；`loadAudioByTagOrPath`（L1009）RANDOM 兜底改 `resolveAudioTagVariant`（L1013），返回 `tag`；`loadAudio` 响应回传 `tag`（L1147） |
| `src/resourceManager.ts` | 保存 `audioTags`（init L133-134）、`getAudioTags()`（L139）、`resolveAudioTagVariant`（L144）、`pickBgmTagFromMapSounds`（L149）；`loadAudio` 返回 `tag`（L351） |
| `src/audio.ts` | `unlock`（L35）try/catch + `unlockFailures/unlockLastError`、半初始化清理、成功才 enabled；`setEnabled(on)`（L76）关闭停 BGM、保留 desiredBgmTag；`resolvePlayableTag`（L96）；`fetchAndDecode`（L110）先解析变体再按实际标签缓存（L139），`inflight` 按 kind 分键（L118，AUD-BASE-04）；缺失（L128）与解码失败计数+每标签一次 warn（`decodeFailures`）；`playSfxTag`（L182）空标签防御 |
| `src/data-pvf/mobParser.ts` | `ParsedMob` 加 `damageSound/dieSound/appearSound/ambientSound/attackSound`（L65-70 附近）；`parseMobScript` switch 加 5 个 case（L353-367，`unquoteValue`，真实写法 `[damage sound] \`R_GOBLIN_DMG\``）；返回对象带上 |
| `src/pvfCatalog.ts` | `PvfMonsterDef` 加 5 个可选字段（L491-499）；`loadMonsterDef` 返回映射（L3281-3285） |
| `src/data-pvf/playerAudioTags.ts`（新，纯数据） | 职业→事件标签映射 + `pickPlayerAudioTag`（见 §2） |
| `src/dungeonEngine.ts` | 见 §4：BGM 选 MUSIC；怪物出现/攻击发起/受击/死亡/命中；`.atk hitWav` 接入（近战/子弹）；玩家跳跃/挥砍/受击/死亡标签；`.ani` VFX 帧 sound 逐帧采样（L1982-2000，`soundKeys` 去重）；`MeleeHitState.hitWav`/`LiveProjectile.hitWav`/`LiveAniVfx.soundKeys`；`atkHitWav`（L2855）/`playPlayerSfx`（L2861）；`damageSingleMonster` 加 `hitWav` 参数（L4999） |
| `src/main.ts` | 三处 BGM 标签改 `M_CHARACTER_SELECT_NEW`（L965/980/1040）；城镇地图 BGM 选 MUSIC（L2021-2031，无则告警一次）；手势解锁 `pointerdown`/`keydown` capture（L830-834）+ `audioMutedByUser`；`unlockSound` 成功才显示已开启（L816-826）；`settings:toggle_audio` 走 unlock/setEnabled(false)（L3693-3707）；`openNpcDialog` 去掉 talkWav（只 `interactWithNpcPlacement` L2765 播一次） |
| `tests/data-pvf/t137Audio.test.ts`（新） | 7 项（见 §5；**t142 追加 3 项 R20-F1/F2 用例 → 10 项**） |
| `tests/battle/t137AudioEvents.test.ts`（新） | 12 项（见 §5） |
| `tests/data-pvf/fixtures/t137/audio-subset.xml`（新） | 真实 audio.xml 逐字片段（EFFECT 空+5 个、MUSIC 2、AMBIENT 1、RANDOM 4 + 2 测试组、GROUP 1、属性） |
| `tests/data-pvf/fixtures/t137/foreman_gonlinitem.mob.txt`（新，4,484 B） | 真实 foreman `.mob` 全文（含 2 个有效 sound + 3 个被注释 sound） |
| `docs/verify/t137-audio-batch1.md`（本报告） | — |
| `docs/verify/t137-gate.json`、`t137-behavior-drift.json` | 门禁证据 |

未改 Java/PVF/矩阵/`scripts/acceptance`/audit；**未重建 tracked dist**（captain 已于 10:48:48 重建为 `index-B5s1MVga.js` 783,105 B，本轮临时构建到 `%TEMP%` 未触碰 tracked dist，前后 mtime 均 10:48:48）。

---

## 4. 事件 → 标签源 → 调用点 → 测试（全部经 `this.audio.playSfxTag(...)`，可 stub）

| 事件 | 标签源 | 调用点（dungeonEngine.ts） | 触发语义/状态 |
|---|---|---|---|
| 玩家攻击命中怪物 | 所用 `.atk [hit wav]`（`PvfAtkDef.hitWav`，atkParser 已解析） | `damageSingleMonster` 新增末参 `hitWav`（L4999）；来源 `atkHitWav(hit.atkPath/jHit.atkPath)`（近战普攻/冲刺/跳跃；子弹创建时写入 `LiveProjectile.hitWav` L2525/2602/2623/2745/2770）；子弹命中处传 `p.hitWav`（L4686 附近） | 命中成功一次，空则不播（剑士普攻 `.atk` 无 hit wav → 空） |
| 怪物受击 | `.mob [damage sound]` | `damageSingleMonster` L5062（`mob.hp > 0`） | 非致死时 |
| 怪物死亡 | `.mob [die sound]` | `damageSingleMonster` 死亡分支 L5158 | 致死瞬间 |
| 怪物攻击发起 | `.mob [attack sound]` | `stepMonsters` `decision.action==='attack'` L5515 | 进入 attack 状态 |
| 怪物攻击命中玩家 | 该怪 `attackAtkPath` 的 `.atk hit wav` | L5356-5357 | 命中玩家时 |
| 怪物出现 | `.mob [appear sound]` | `onDungeonRoom` 生成 `live` 后 L1583 | 出生时刻 |
| 玩家挥砍起手 | `pickPlayerAudioTag(selfJob,'attack',comboStep)`（R_SM_ATK 等） | `performNormalAttack` 入口 L2471 | 普攻动作创建（含冲刺/跳跃普攻）；[待证] 精确起手帧 |
| 玩家受击 | `pickPlayerAudioTag(selfJob,'damage')`（R_SM_DMG 等） | 怪物命中玩家、`nextHp > 0` L5358 | 怪物攻击命中 |
| 玩家死亡 | `pickPlayerAudioTag(selfJob,'die')`（SM_DIE 等） | `nextHp <= 0` 死亡分支 L5417 | 死亡瞬间 |
| 玩家跳跃 | `pickPlayerAudioTag(selfJob,'jump')`（SM_JUMP 等） | C 键起跳分支 L2151（后跳分支不播，未接线） | 起跳瞬间 |
| `.ani` 帧 `sound` | `AniFrameDef.sound`（tag 0x10 PLAY_SOUND） | `stepDungeon` aniVfxs 推进循环 L1982-2000：`sampleAniFrame(ani, v.elapsedMs)`，每 ani 记 `soundKeys[aniPath]='frameIdx:sound'` | 进入带声帧播一次，同帧多 tick 不重复；换帧再播 |
| 城镇 BGM | `map.sounds` 首个属于 MUSIC 的标签 | main L2021 `res.pickBgmTagFromMapSounds` | 无 MUSIC 告警一次并跳过 |
| 地下城房间 BGM | 同上 | dungeonEngine L1377-1386 | 同上 |
| 角色选择 BGM | `M_CHARACTER_SELECT_NEW` | main L965/980/1040 | 登录/频道/角色选择三处 |

**已注明不做的**：`GROUP` 播放（仅解析）、`AMBIENT` 环境音循环、音量/延迟/优先级/并发上限（`VOLUME_ADJUST/PRIORITY/LOOP_DELAY` 等属性只解析留存）、`.act [SOUND]`、拾取/UI `ITEM_PICK`/`CLICK_BUTTON1`、技能 `.skl`/技能 `melee` 的 `hitWav`、纸娃娃动作帧 `sound`（仅 `aniVfxs` 帧）、NPC 语音双播之外的 `farewellWav`（两处调用点：main L2406/2662 均在对话关闭路径，未确认重复，未改）。

**不足 5 个不在 audio.xml 的帧标签**（t133）：`A_EYE_FRASH/MF_KMANG/MNET_OUT/NF_KWKANG/R_DRAWING_SWORD` → 加载失败仅计数/告警一次（AUD-BASE-05），不报错。

---

## 5. 测试与门禁

新增测试（cwd=web-client）：
- `node --test tests/data-pvf/t137Audio.test.ts` → **原 7/7；t142 后 10/10**：`T137-PARSE-SUBSET`（EFFECT/MUSIC/AMBIENT/RANDOM(TAG+PROB)/GROUP/属性/空跳过/非法 PROB warning）、`T137-WEIGHTED`（PROB 边界、嵌套、非 RANDOM 原样、旧结构兼容）、`T137-BGM-PICK`（首个 MUSIC、无则 null、audioTagKind）、`T137-REAL-AUDIO`（真实 1,298/3,239/64/130/571/171/7,014、玩家标签全部存在）、`T137-PLAYER-TAGS`（WZ=魔法师、FT=格斗家、圣职者连段、**job6 jump=TF_JUMP（t142 更正）**）、`T137-MOB-SOUNDS`（真实 foreman：有效 2 个、注释 3 个不解析）、`T137-SOURCE`（源码锚点）；**t142 追加**：`T142-R20-F1-DREAMMAN`（自引用 RANDOM 终态/50-50 抽样/真嵌套与防环回归）、`T142-R20-F1-CHIEFMONG`（真实 chiefmong.mob damageSound→01/02 wav）、`T142-R20-F2-TAGS`（TF_JUMP 真实存在→加回 jump；全表逐项在真实 audio.xml `missing=[]`；攻击候选仅记录未接）。
- `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t137AudioEvents.test.ts` → **12/12**：`T137-SPAWN-APPEAR`、`T137-HIT-WAV + MOB-DAMAGE`、`T137-MOB-DIE`、`T137-PLAYER-JUMP`（job0 SM_JUMP；**job6 起跳 TF_JUMP（t142/R20-F2 更正，旧「无标签不播」为误判）**）、`T137-PLAYER-SWING`（job0 / job4 连段）、`T137-MONSTER-ATTACK-SOUND`、`T137-PLAYER-HURT`（怪物 `.atk hitWav` + R_SM_DMG）、`T137-ANI-FRAME-SOUND`（同帧多 tick 只播一次、换帧再播）、`T137-AUDIO-RANDOM-CACHE`（两次 RANDOM 选到 SM_ATK_01/02 各自加载、从不请求组名、同变体缓存命中）、`T137-AUDIO-UNLOCK-RETRY`（无 AudioContext 不抛错、计数、下次成功）、`T137-AUDIO-SETENABLED`、`T137-AUDIO-INFLIGHT-KIND`（同标签 BGM/SFX 并发各自加载，旧实现串用）。

全量回归（最终代码）：
- `npx tsc --noEmit` → exit 0
- `tests/battle/*.test.ts` → **208/208**（原 196 + t137 12）
- `tests/data-pvf/*.test.ts` → **190/190**（原 183 + t137 7）
- `tests/physics` 52/52、`tests/acceptance` 41/41、`tests-protocol` 72/72、`tests-protocol-ui` 32/32、`tests-integration` 11/11
- `tests/baseline` 13/14（`dist-consistency` 预期失败：tracked dist 为 captain 10:48:48 重建产物，非本轮源码重建；临时构建 `index-Z-YAGX3_.js` 788,500 B / `pvfWorker-CjVZ-gCL.js` 91,642 B，构建 exit 0，构建后已删）
- 门禁（仓库根）：`scan-unverified-semantics` exit 0，summary `{blockers:0,warnings:0,infos:50,consumedSemantics:108,fallbacks:132,fallbackConsumed:40,codeMagic:922,commentMagic:450,ignoredHits:479}`，coverage 77/14/63（新增 `audioXml.ts`、`playerAudioTags.ts` 进入 missing，如实记录）；`--strict` exit 0；`scan-behavior-drift` exit 0 `{0,0,0,models:4}`；`--strict` exit 0；`--demo t48` exit 2。证据 `docs/verify/t137-gate.json`、`t137-behavior-drift.json`。

---

## 6. 遗留（如实）

1. **未浏览器实听**：本轮无浏览器/音频设备实测；「音效有没有出声」需 /webplay/ 实听确认（尤其 RANDOM 修复后 NPC 语音、挥砍/受击、技能帧 sound）。
2. **事件触发时点为 [待证]**：PC 侧 `EA3AD0` 调用点未静态定位（t132 §7），挥砍/受击/死亡/跳跃的精确帧、是否命中才播还是起手就播（玩家受击/死亡现挂怪物命中扣血分支；玩家挥砍挂动作创建入口）需 t97 录屏逐帧校准。
3. **GROUP 不播放**：64 组/130 成员已解析（`audioTags.groups`），但 DELAY/DELAY_RANGE 顺序播放未实现 → 以 GROUP 为首标签的地图/技能仍不播（t134 AUD-BASE-03 的「首标签 GROUP 的图能播」未完成）。
4. **混音属性未消费**：VOLUME_ADJUST/PRIORITY/LOOP_DELAY/LOOP_DELAY_RANGE/DELAY/DELAY_RANGE、AMBIENT 坐标/NPCNO/LOOP_TIMES 只解析留存；无 SFX 并发上限/优先级/循环 BGM 淡出；`sfxGain 0.65`/`bgmGain 0.28` 仍硬编码（AUD-BASE-06/07 部分未做）。
5. **`.act [SOUND]`**（2,121 文件/3,453 行）未接；技能 `.skl`/技能 `melee`/纸娃娃动作帧 sound 未接（仅 `aniVfxs` 帧 sound）；拾取 `ITEM_PICK`、UI `CLICK_BUTTON1` 未接。
6. **`.mob` 五类音效触发语义 [推断/中]**：字段名直读（damage/die/attack/appear/ambient）；`ambientSound` 只解析不播；注释掉的键不解析（真实 foreman 夹具验证）。
7. **玩家职业标签缺口**（t142/R20-F2 更正）：job 2/5/6/7 均**无 `R_XX_ATK` 挥砍组** → 这些职业挥砍静默（不猜）。**job 6 的 `TF_JUMP` 真实存在**（`audio.xml` L1547，`sounds\char\thief\tf_jump.wav`；旧文称「无 TF_JUMP / 实测缺失」为事实错误）→ t142 已加回 `jump:'TF_JUMP'`，暗夜使者起跳有声（`t137Audio.test.ts` 旧断言 `''` 已改正；`t137AudioEvents.test.ts` 旧「无标签不播」断言已更正为 `TF_JUMP`）。job 6 攻击候选 `R_TF_ATK12`（RANDOM→`TF_ATK12_01/02` 各 50）/`TF_ATK12_01/02`/`TF_ATK3`/`TF_ATK4`（thief 目录）与 job 5 `R_FG_HIT`/`FG_HIT_*`、job 7 `MF_1ATK..4ATK`/`MF_DASHATK` 等**真实存在但语义（是否普攻挥砍音）未确认 → 仍未接**；job 2 神枪手无 `GN_*ATK` 组（`R_GN_ATK` 不存在）。全表逐项在真实 audio.xml 核对 `missing=[]`（t142 新增 T142-R20-F2-TAGS 核实全部为 EFFECT 或 RANDOM 组）。
8. **BGM 侧 RANDOM 未变体化**：SFX 的 `inflight` 已按 `bgm:/sfx:` 分键（L118）、缓存 map 本就分开（AUD-BASE-04 修）；但 `playBgmTag` 若传 RANDOM 组名，`desiredBgmTag` 仍按组名（正式调用只传 MUSIC 标签，`fetchAndDecode` 内部已解析变体），BGM 用 RANDOM 组名的场景未做专门处理。
9. **unlock 失败提示**：只有 `console.warn` + `unlockFailures` 计数与按钮文本回退，无 UI 可见提示；AUD-BASE-01 的「未解锁时 SFX 入队」未做。
10. **NPC `farewellWav`** 未改（两处均在对话关闭路径，未确认是否会双播）。
11. **tracked dist 未由本轮重建**（captain 统一）；`tests/baseline` 13/14 预期。

---

## 7. 复审记录

（待 reviewer 复审后追加。）
