# A12 音效资源盘点：audio.xml / SoundPacks / .ani `[SOUND]` / 脚本音效字段（t133）

> 任务：t133 — 用户 2027-01-02 12:13 反馈 web 端「音效没有」等；本报告从 PVF 与客户端资源侧盘点可映射「动作/技能/事件 → 音效标签 → 文件」的真实数据
> 范围：只读 `game-files/ch12/{audio.xml,Script.pvf,Music,ImagePacks2,ImagePacks4,SoundPacks}` 与 `analysis/pvf/*.json`；对照 `web-client/src` 现状（**不改产品/测试/dist/PVF/Java**）
> 产物：本文件 + `docs/verify/t133/probe_t133.py`（可复现探查脚本）+ `docs/verify/t133/audio-inventory.json`（机器可读，102,268 字节）
> 复现：`& 'C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe' -X utf8 docs/verify/t133/probe_t133.py --out docs/verify/t133/audio-inventory.json`
> 指纹：`game-files/ch12/audio.xml` 763,079 字节，sha256 `7f4c93c47b46d6172c651f42990a551ccab3cd5bc85a42251be88d4b85691a76`；`game-files/ch12/Script.pvf` 158,170,460 字节，sha256 `eae8983dfce9098dbf131a9dbe2581afc8b59528be5cc253aa263a923b19d652`（205,111 条目）

## 0. 结论速览

| 盘点项 | 实测结果 / 关键样例 |
| --- | --- |
| audio.xml 元素 | 根 `AudioTagDatabase` 下 8,548 个子元素：**EFFECT 6,445**（含 1 个空 `<EFFECT/>`，带 ID/FILE 的 6,444）、**RANDOM 1,298**（内含 `<ITEM TAG=.. PROB=..>` 3,239 个）、**AMBIENT 571**、**MUSIC 170**、**GROUP 64**（内含 `<ITEM TAG=..>` 130 个）；无顶层 ITEM。EFFECT 唯一 ID 6,439（5 个重复）、唯一文件 6,366 |
| EFFECT 前缀分类 | ID 首段前缀 1,116 种：**WZ_ 171、GN_ 148、FG_ 140、PR_ 135、MF_ 115、FT_ 109、SM_ 96、TF_ 92**、B_ 80、P_ 44、HK1_ 35、HK2_ 34 …（`SM_`=鬼剑士、`WZ_`=魔法师、`GN_`=神枪手、`FG_`=女枪、`FT_`=格斗家、`MF_`=男格斗、`PR_`=圣职者、`TF_`=盗贼；其余大量为怪物名/技能名）。按文件目录：`sounds/mon/actx` 833、`sounds/char/wizard` 448、`sounds/mon/impossible` 447、`sounds/char/gunner` 425、`sounds/char/priest` 382、`sounds/mon/act5` 354、`sounds/char/swordman` 291、`sounds/char/fighter` 228、`sounds/char/thief` 211 等 |
| 属性出现情况 | EFFECT：`VOLUME_ADJUST` 47（值全 `0`）、`PRIORITY` 47（值全 `0`）、`LOOP_DELAY` 431、`LOOP_DELAY_RANGE` 195、`DELAY` 6、`DELAY_RANGE` 1；MUSIC：`LOOP_DELAY` 167、`VOLUME_ADJUST` 1；AMBIENT：`NPCNO` 495、`LOOP_DELAY` 25、`LOOP_DELAY_RANGE` 11、`X/XRANGE/Y/YRANGE/Z/ZRANGE` 9–15、`LOOP_TIMES` 4、`VOLUME_ADJUST`/`PRIORITY` 各 1；RANDOM：`DELAY` 49、`LOOP_DELAY` 69、`LOOP_DELAY_RANGE` 65、`DELAY_RANGE` 48；GROUP 无属性 |
| 标签→文件 | `EFFECT ID → FILE`（`sounds\char\swordman\sm_atk_01.wav` 等）、`MUSIC ID → music\*.ogg`（如 `M_FOREST_TOWN → music\forest_town.ogg`）、`AMBIENT ID → sounds\effect\amb\*.wav`（如 `MOSQUITO_LOOP → sounds\effect\amb\mosquito.wav`）、`RANDOM/GROUP → [ITEM TAG ×N]` 组合标签。EFFECT 文件扩展名：`.wav` 6,431、无扩展名 12（如 `empty_sound`、`gift_open`、`skill_icon`、`death_dragon_dmg_03wav`）、`.ogg` 1（`FINALSPIRIT → sounds/char/gunner/effect/gn_finalspirit.ogg`） |
| 文件存在性 | SoundPacks 50 个 NPK 共 **6,281** 个 `.wav` 条目；audio.xml 引用其中 6,141 个、未引用 140 个。**EFFECT 6,444 条 FILE 引用中 5,710 个在 NPK、734 个缺失（724 唯一）**；**AMBIENT 571 中 506 在 NPK、65 缺失**；**MUSIC 170 中 155 在 Music 目录、15 缺失**（Music 目录实有 162 文件，7 个未被 audio.xml 引用） |
| `.ani` `[SOUND]` | 117,679 个 `.ani` 中 **812 个含 sound（0.69% 覆盖率）**，共 **1,102** 个带 sound 的帧（= 属性标签 `0x10 PLAY SOUND` 出现次数 1,102），**537 个唯一标签**：470 个 EFFECT（880 帧）、62 个 RANDOM 组（217 帧）、5 个不在 audio.xml（`A_EYE_FRASH`、`MF_KMANG`、`MNET_OUT`、`NF_KWKANG`、`R_DRAWING_SWORD`，多为拼写差）。文本 `.ani` 无 `[SOUND]`。`analysis/pvf/ani.json` 的 `frames[].sound` 已含该数据（`ani_parser_v2` 读取 0x10） |
| `.atk` | 仅 **`hit wav`** 1 个音效键：**2,997 文件 / 3,027 行**（顶层 kv 3,026 + `[pvp]` 块内重复 1）/ 290 个唯一值（含 229 个空串 `` `` ``）/ **18 个标签不在 audio.xml**。高频：`STAFF_HIT` 206、`KICK_AX_HIT` 154、`FIRE_EXPLOSION_CREATE` 88、`AXE_DMG` 76、`BLUNT_HIT` 71、`IRON_HIT` 64、`HIT_SOUND` 59、`A_WHEEL_HIT` 57、`DSTRAIGHT_HIT` 55、`R_SLASH_HIT` 50 … |
| `.skl` | **没有** `sound`/`wav`/`hit wav` 等音效字段（1,351 文件全为 0）——技能音效来自 `.ani` 0x10 `PLAY SOUND` 与 `.act [SOUND]`，不来自 `.skl` |
| `.mob` | 5 个字段：`damage sound` 525 文件/541 行、`die sound` 510/524、`appear sound` 289/292、`ambient sound` 222/229、`attack sound` 194/199；唯一标签 196/198/123/99/53，缺失（不在 audio.xml）6/9/5/3/4；空值 11/11/67/14/69。高频如 `R_GOBLIN_DMG` 58、`R_GOBLIN_DIE` 41、`DRAGONMAN_DMG` 23、`DRAGONMAN_DIE` 23、`THROWER_MEET_02` 19、`THROWER_AMB_02` 19、`THROWER_ATK` 9 |
| 其它脚本音效键（补充） | `.chr [weapon wav]` 9 文件/51 块/98 标签（如 `R_MINERALSWDA`、`MINERALSWDB`）；`.equ [move wav]` 41,550 文件/41 唯一（`CLOTH_TOUCH` 17,911、`SCRAP_TOUCH` 4,387）、`[custom wav]` 18 文件；`.stk [move wav]` 6,577 文件、`[use wav]` 23；`.npc [field wav]` 72、`[popup wav]` 70（140 值）；`.map [sound]` 2,043 文件/4,297 值/229 唯一；`.act [SOUND]` 2,121 文件/3,453 值/1,198 唯一；`.obj [create sound]` 17 文件/19 值 |
| web 侧缺口（只读） | ①`pvfWorker.ts:718-727` 的 RANDOM 成员正则用 `ID="..."`，而 audio.xml 实际是 `<ITEM TAG="..." PROB="..">` → **实测 0/1,298 个 RANDOM 组解析出成员**，`audioTags.random` 为空；②`<GROUP>` 完全未解析（64 组/130 成员）；③`main.ts:950/965/1025` 硬编码 `M_CHARACTERSELECTSTAGE_NEW` 不存在于 audio.xml（正确 `M_CHARACTER_SELECT_NEW` → `music/characterSelectStage_new.ogg`）；④`map.sounds[0]` 作 BGM，但 2,039 张有 `[sound]` 的地图中仅 1,526 张首个标签是 MUSIC，**513 张首个标签是 EFFECT/GROUP/RANDOM/AMBIENT/MISSING**；⑤`playSfxTag` 全项目只有 6 处调用（NPC talk/farewell 4 处 + 可破坏物 hit/destroy 2 处），**未消费 `.ani` 的 0x10 sound、`.atk hit wav`、`.mob` 五类 sound、`.chr weapon wav`、`.equ move wav`、`.act [SOUND]`**；⑥`loadAudioByTagOrPath` 对 RANDOM 只解一层、不处理 GROUP |

> 一句话：**A12 的音效资源与「标签→文件」映射基本齐全（6,141 个被引用的 wav 都在 SoundPacks）；web「音效没有」首先是映射/接线缺陷（RANDOM 组全空、GROUP 未解析、BGM 标签写错、地图首音效非 MUSIC），其次是只接了 NPC/可破坏物两类音效，未接 `.ani`/`.atk`/`.mob`/`.equ` 的音效字段。**

## 1. audio.xml 全量统计

### 1.1 元素与属性

| 元素 | 个数 | 属性（出现次数） |
| --- | ---: | --- |
| `EFFECT` | 6,445（`<EFFECT/>` 空元素 1，带 `ID/FILE` 6,444） | `ID` 6,444、`FILE` 6,444、`VOLUME_ADJUST` 47、`PRIORITY` 47、`LOOP_DELAY` 431、`LOOP_DELAY_RANGE` 195、`DELAY` 6、`DELAY_RANGE` 1 |
| `MUSIC` | 170 | `ID` 170、`FILE` 170、`LOOP_DELAY` 167、`VOLUME_ADJUST` 1 |
| `AMBIENT` | 571 | `ID` 571、`FILE` 571、`NPCNO` 495、`LOOP_DELAY` 25、`LOOP_DELAY_RANGE` 11、`X` 15、`XRANGE` 15、`Y` 9、`YRANGE` 8、`Z` 11、`ZRANGE` 11、`LOOP_TIMES` 4、`DELAY` 4、`DELAY_RANGE` 1、`VOLUME_ADJUST` 1、`PRIORITY` 1 |
| `RANDOM` | 1,298（每块 1–10 个 `ITEM`，共 3,239 个） | `ID` 1,298、`LOOP_DELAY` 69、`LOOP_DELAY_RANGE` 65、`DELAY` 49、`DELAY_RANGE` 48 |
| `GROUP` | 64（共 130 个 `ITEM`） | `ID` 64 |
| `ITEM`（仅在 RANDOM/GROUP 内） | 3,239 + 130 | `TAG` 全部、`PROB` 3,239（仅 RANDOM 内）、`DELAY` 129、`DELAY_RANGE` 57、`LOOP_DELAY` 4、`LOOP_DELAY_RANGE` 4 |

- `VOLUME_ADJUST`/`PRIORITY` 在 A12 里只出现在 47 个 EFFECT（值**全部是 `0`**）与各 1 个 MUSIC/AMBIENT，属于稀疏字段；`MUSIC.VOLUME_ADJUST` 值也是 `0`。
- 重复 ID（EFFECT 重复 5 个）：`GN_GUNGUARD_01`、`GN_GUNGUARD_02`、`SHU_DIE`、`GUARD_AMB_01`、`MEGAIRA_ATK_01`（各出现 2 次，可能指向不同文件）。
- 罕见 FILE：12 个 EFFECT 无扩展名（`GIFT_OPEN → sounds/effect/gift_open`、`SKILL_ICON → sounds/effect/skill_icon`、`EMPTY_SOUND` 与 6 个 `ESIL_* → sounds/mon/act5/empty_sound`、`DEATH_DRAGON_DMG_03 → .../death_dragon_dmg_03wav`、`NAGOR_DMG_02 → .../nagor_dmg_02wav`）；1 个 `.ogg`（`FINALSPIRIT → sounds/char/gunner/effect/gn_finalspirit.ogg`）。这些像上游数据笔误/占位，A12 客户端里对应的解析方式未验证（低确定度）。

### 1.2 EFFECT 标签前缀（ID 首段）

| 前缀 | 次数 | 含义/示例 | 前缀 | 次数 | 示例 |
| --- | ---: | --- | --- | ---: | --- |
| `WZ_` | 171 | 魔法师（wizard）；`WZ_ATK_01`、`WZ_SUMMON_FHULK` | `HK1_` | 35 | 街机/活动 `HK1_*` |
| `GN_` | 148 | 男神枪手（gunner）；`GN_*` | `HK2_` | 34 | 街机/活动 `HK2_*` |
| `FG_` | 140 | 女神枪手（female gunner）；`FG_CANNONBALL_FIRE`、`FG_MULTIHEAD_FIN` | `BL_` | 30 | — |
| `PR_` | 135 | 圣职者（priest）；`PR_EXPLOSION`、`PR_SWIND` | `THIEF_` | 29 | 盗贼（thief） |
| `MF_` | 115 | 男格斗家（male fighter）；`MF_JPOONG`、`MF_BOONG` | `MONAHUN_` | 29 | 怪物/NPC |
| `FT_` | 109 | 格斗家（fighter）；`FT_UPPER_READY`、`FT_BLOCKBUSTER` | `SOSI_` | 29 | — |
| `SM_` | 96 | 鬼剑士（swordman）；`SM_ATK_01/02/03`、`SM_DMG_01..03`、`SM_GUE_ATK_01/02` | `ROCKETMAN_` | 24 | 活动/怪物 |
| `TF_` | 92 | 盗贼/thief 相关（`TF` 前缀亦出现在 `.skl`/ani 音效，如 `TFLANDING`） | `SNOW_` | 26 | — |
| `B_` | 80 | 怪物/活动 BOSS 类 | `GUN_`/`DOG_`/`BANTU_`/`BAKAL_`/… | 21–22 | 怪物名 |

完整 1,116 种前缀与全部示例见 `audio-inventory.json` 的 `audioXml.effect.idPrefixTop`（前 30）与脚本重跑。**不能仅靠前缀建表**：大量非角色/非怪物 ID 用技能名/活动名（如 `SQUARESWDB`、`CLICK_BUTTON4`、`DDASH`、`JUDGMENT_FIN`）。

EFFECT 文件目录 Top（按 FILE 前三段）：`sounds/mon/actx` 833、`sounds/char/wizard` 448、`sounds/mon/impossible` 447、`sounds/char/gunner` 425、`sounds/char/priest` 382、`sounds/mon/act5` 354、`sounds/char/swordman` 291、`sounds/mon/act6` 265、`sounds/mon/act7` 262、`sounds/char/fighter` 228、`sounds/char/thief` 211、`sounds/creature/effect` 197、`sounds/char/fighter_m` 188、`sounds/char/gunner_f` 168、`sounds/mon/act4` 167、`sounds/mon/actx_1` 155、`sounds/mon/act3` 121、`sounds/mon/act2` 119、`sounds/mon/act8` 116、`sounds/mon/act1` 106 …

### 1.3 MUSIC / AMBIENT / RANDOM / GROUP 样例

- **MUSIC**（170 个唯一 ID/唯一文件，全在 `music\*.ogg`，`LOOP_DELAY=0` 167 个）：
  - `M_FOREST_TOWN → music\forest_town.ogg`（`LOOP_DELAY=0 VOLUME_ADJUST=0`）
  - `M_FOREST_01 → music\forest01.ogg`、`M_GATE → music\gate.ogg`、`M_CHARACTER_SELECT → music\characterSelectStage.ogg`、`M_CHARACTER_SELECT_NEW → music\characterSelectStage_new.ogg`、`M_HENDONMYRE → music\hendonmyre_new.ogg`、`M_WESTCOAST → music\westcoast_new.ogg`（后两者带 `_new` 后缀文件）。
- **AMBIENT**（571 个唯一 ID；`NPCNO` 495 个带 NPC 编号，用于 NPC 环境声）：
  - `MOSQUITO_LOOP → sounds\effect\amb\mosquito.wav`（`LOOP_DELAY=30.0 LOOP_DELAY_RANGE=10.0 X=0 XRANGE=2 Y=1 YRANGE=2 ...`）
  - `BIRD_01 → sounds\effect\amb\bird_01.wav`（`DELAY=3 X=0 XRANGE=5 Y=7 YRANGE=3 ...`）
  - `MONKEY_02 → sounds\effect\amb\monkey.wav`（`LOOP_DELAY=0.3 LOOP_DELAY_RANGE=0.15 LOOP_TIMES=2`）
- **RANDOM**（1,298 组，成员用 `TAG` + `PROB`（百分比权重））：
  - `R_SM_ATK` → `SM_ATK_01`(33)、`SM_ATK_02`(33)、`SM_ATK_03`(34)
  - `R_SM_GUE` → `SM_GUE_ATK_01`(50)、`SM_GUE_ATK_02`(50)；`R_SM_JUMP_ATK` → `SM_JUMP_ATK_01/02`；`R_SM_DMG` → `SM_DMG_01/02/03`（33/33/34）；`R_SM_MOANING_LOOP`（4×25）…
  - 成员最多的组（`random.largestGroups`）：`R_HORROR_AMB` 10 项（`LOOP_DELAY=20 LOOP_DELAY_RANGE=5`）、`R_SNOW_AMB` 8、`R_NPC_KIRI_FAREWELL` 8、`R_NPC_KIRI_TALK` 7。
  - 组名前缀：`NPC` 145、`WZ` 35、`GN` 30、`FG` 30、`TF` 26、`PR` 12、`B` 12、`FT` 11、`THIEF` 11、`SOSI` 9、`HIT` 8、`BIRD` 8 …
- **GROUP**（64 组，成员用 `TAG` + `DELAY/DELAY_RANGE`）：
  - `G_BACK_SUPLEX_START` → `FT_BACK_SUPLEX`（`DELAY=0.5`）；`G_MONAHUN_DIALOG_01` → `MONAHUN_DIALOG_01`（`DELAY=3 DELAY_RANGE=2`）…

**组合标签的递归关系**（实测）：
- RANDOM 成员共 3,239 个引用、3,111 个唯一 TAG：按出现次数 2,700 次命中 EFFECT、506 次 AMBIENT、17 次 MUSIC、1 次同时出现在 EFFECT/RANDOM（重复 ID 情形）、15 次 MISSING（`GBOMB_*`、`GUARD_AMB_02`、`HORROR_AMB_10`、`LOOGER_03` 等，audio.xml 内不存在）。
- GROUP 成员 130 个引用：84 次 EFFECT、**35 次 RANDOM**（27 个唯一组，如 `R_45CALIBERA`、`R_50CALIBERA`、`R_BIRD_LOOP`、`R_CAVE_AMB`、`R_CRICKET_LOOP`）、11 次 AMBIENT；0 个 MISSING。**GROUP 会引用 RANDOM 组，不是单纯 EFFECT 列表。**
- 即：`.ani`/`.map` 的标签可以直接是 EFFECT（单文件）、RANDOM（随机选一项）、GROUP（按 DELAY 顺序/间隔播放一组，可能嵌套 RANDOM）或 AMBIENT。

## 2. 文件存在性（SoundPacks NPK / Music）

### 2.1 汇总

| 来源 | 文件引用数 | 命中位置 | 缺失 |
| --- | ---: | --- | ---: |
| audio.xml EFFECT（6,444 个带 FILE） | 6,444 | SoundPacks NPK 5,710 | **734**（724 唯一） |
| audio.xml AMBIENT（571） | 571 | SoundPacks NPK 506 | **65** |
| audio.xml MUSIC（170） | 170 | `Music/` 目录 155 | **15** |
| SoundPacks 全部 `.wav` 条目 | 6,281（50 个 NPK） | — | 被 audio.xml 引用 6,141；未引用 140 |

- 全量 NPK 索引（SoundPacks + ImagePacks2 + ImagePacks4）共 43,268 个唯一路径；声音条目 6,281 个全部位于 `SoundPacks`（50 个 NPK，合计约 372.2MB）。
- EFFECT 缺失按目录：`sounds/mon/impossible` 222、`sounds/char/fighter_m` **188**、`sounds/mon/actx` 92、`sounds/creature/effect` 39、`sounds/char/swordman` 20、`sounds/char/wizard` 20、`sounds/char/gunner` 13、`sounds/char/thief` 11、`sounds/char/fighter` 9、`sounds/effect/magic` 9、`sounds/mon/act2` 8、`sounds/mon/act1` 7 …（完整见 JSON）。即 **女格斗（fighter_m）与后续版本怪物（impossible/actx 一部分）的很多音效在 A12 客户端里就没有文件**，属于 A12 数据本身的缺档（换 PVF 时需按 fingerprint 重新核对）。
- MUSIC 缺失 15 个（全部列出）：`avata.ogg`、`bakalcastle.ogg`、`bakalcastle_boss.ogg`、`bakalcastle_intro.ogg`、`blackearth.ogg`、`blackearth_boss.ogg`、`blackearth_named.ogg`、`dimensionspace.ogg`、`dimensionspace_boss.ogg`、`eventbgm.ogg`、`ghost_train.ogg`、`ghost_train_boss.ogg`、`grakkarak.ogg`、`leshphon.ogg`、`leshphon_boss.ogg`（这些是后期版本曲目，A12 2011 客户端 Music 目录没有）。Music 目录实有 162 个文件，其中 7 个未被 audio.xml 引用：`alfhlyra.ogg`、`grozny_boss.ogg`、`hendonmyre.ogg`、`odesa.ogg`、`odesa_boss.ogg`、`result.ogg`、`westcoast.ogg`（多为被 `*_new.ogg` 替代的旧文件）。
- 抽查 30 个 EFFECT（`audio-inventory.json` 的 `fileExistence.samples`，每 30 抽 1）：25 个命中 NPK 的均通过 **RIFF/WAVE 头校验**（`RIFF....WAVE`；抽样含 `SM_ATK_01 → sounds_char_swordman.npk 12,632B`、`WZ_SUMMON_FHULK → sounds_char_wizard.npk 51,882B`、`50CALIBERA_01 → sounds_char_gunner_weapon.npk 40,384B`、`SATI_MEET_02 → sounds_mon_act5.npk 161,246B`、`AGANZO_AMB → sounds_mon_actx.npk 969,338B`、`REWARD_CHARACTER → sounds_ui.npk 32,668B` 等），3 个缺失（`MF_JPOONG`、`P_VIPER_SHOT_01`、`GAU_SKILL_01`）无文件。完整抽样表（30 行，含 NPK 名/偏移/大小/RIFF 判定）见 JSON 的 `fileExistence.samples`。
- 典型映射：
  - `SM_ATK_01 → sounds/char/swordman/sm_atk_01.wav`；NPK `sounds_char_swordman.npk` `offset=80302 size=12632`（`SM_ATK_02` 92,934/11,224；`SM_ATK_03` 104,158/21,720）
  - `CLICK_BUTTON4 → sounds/ui/click4.wav`；`sounds_ui.npk` `offset=2338382 size=70738`
  - `FT_BLOCKBUSTER → sounds/char/fighter/ft_blockbuster.wav`；`sounds_char_fighter.npk` `304768/28228`
  - `SQUARESWDB → sounds/char/swordman/weapon/sqrswdb.wav`；`sounds_char_swordman_weapon.npk` `720174/18012`

## 3. `.ani` 中的 `[SOUND]`

### 3.1 解析器/字段确认

- 二进制 `.ani` 的帧属性 **`0x10` = PLAY SOUND**：`u32 len + len 字节 latin1 字符串`；`web-client/tools/ani_parser_v2.py` 在 `parse_binary_ani` 的 `0x10` 分支读取并写入 `frame["sound"]`（仅非空时写），`web-client/src/pvfFormat.ts` 的 `parseBinaryAni` 同样解析 `sound?: string`。
- 全量复核：`analysis/pvf/ani.json` 中 `frames[].sound` 存在且统计为 **812 个文件 / 1,102 帧 / 537 个唯一标签**，与直接遍历 PVF 重新解析（`ani_parser_v2.parse_ani_any`）完全一致；也与 t5 导出 `propTags["0x0010"]=1102` 一致（即一帧最多一个 0x10，不存在覆盖丢标签）。
- **文本 `.ani`**（22 个）中没有 `[SOUND]`/`[PLAY SOUND]` 键（`textAniKeys={}`）；0 字节 `.ani` 24 个无。
- 注意：`.ani` 的字段是 **`[SOUND]` 语义（二进制 0x10）**，不是 `.act` 的文本块 `[SOUND]`；两者都在本报告里分别统计。

### 3.2 全量统计

| 项 | 值 |
| --- | ---: |
| 全部 `.ani` | 117,679 |
| 含 sound 的 `.ani` | **812**（覆盖率 **0.69%**） |
| 带 sound 的帧 | **1,102** |
| 唯一 sound 标签 | **537** |
| 按标签类别（帧次） | EFFECT 880（470 个标签）、RANDOM 217（62 个标签）、GROUP 0、AMBIENT 0、MUSIC 0、MISSING 5 |
| 文本 `.ani` sound 键 | 0 |
| 缺失标签（audio.xml 中无此 ID） | `A_EYE_FRASH`、`MF_KMANG`、`MNET_OUT`、`NF_KWKANG`、`R_DRAWING_SWORD`（近似 `A_EYE_FLASH`、`MF_KMKANG` 等，各 1 帧） |

Top 标签（前 30，`audio-inventory.json` 的 `aniSounds.topTags`）：

| # | 标签 | 帧次 | 类别 | 示例文件（#帧序） |
| ---: | --- | ---: | --- | --- |
| 1 | `R_DOUBLEP_KICK` | 25 | RANDOM | `character/fighter/animation/legsuplexexspin.ani#1`、`character/fighter/atanimation/definitegrab.ani#1` |
| 2 | `SQUARESWDB` | 16 | EFFECT | `monster/soldier/animationaxionexpeller/attack.ani#2`、`attackcommand.ani#4` |
| 3 | `CLICK_BUTTON4` | 15 | EFFECT | `map/suspiciousvillage/animation/count9.ani#0/#1` |
| 4 | `R_FG_MULTIHEAD` | 14 | RANDOM | `character/gunner/atanimation/multiheadshotexkick.ani#0`、`multiheadshotextract.ani#0` |
| 5 | `R_HCOMBI` | 14 | RANDOM | `character/priest/animation/heavenlycombinationex.ani#7` |
| 6 | `DOUBLEP_SWORD` | 12 | EFFECT | `character/thief/animation/cutandgrabbackhit.ani#1`、`dashswingcut.ani#0` |
| 7 | `SQUARESWDC_01` | 11 | EFFECT | `monster/soldier/animationaxionexpeller/pierce.ani#1` |
| 8 | `DDASH` | 10 | EFFECT | `character/fighter/animation/jumpsuplexlariat.ani#0`、`earthbreak.ani#0` |
| 9 | `R_50CALIBERA` | 10 | RANDOM | `creature/reva/ranger/skill.ani#2/#3` |
| 10 | `R_KUNGFUMAN_KICK` | 9 | RANDOM | `character/fighter/atanimation/108stairsexkick.ani#3`、`crashlowkick.ani#7` |
| 11 | `JUDGMENT_FIN` | 9 | EFFECT | `character/fighter/atanimation/nenflowerfinal.ani#10` |
| 12 | `BENDYCUT_SPINSWORD` | 9 | EFFECT | `character/thief/animation/rorentocut1.ani#1` |
| 13 | `LIGHTNING_DASH_FIN` | 8 | EFFECT | `character/fighter/animation/legsuplexexthrow1.ani#2` |
| 14 | `BANGSIL_DRINK` | 8 | EFFECT | `creature/rat_female/animation/speedup.ani#0/#2` |
| 15 | `ANTIGRAVITY_STEAM` | 8 | EFFECT | `passiveobject/character/mage/animation/antigravity/smoke1.ani#0` |
| 16 | `R_MLIGHTATK` | 7 | RANDOM | `character/fighter/atanimation/whitetigerattack1.ani#3` |
| 17 | `R_GN_MULTIHEAD` | 7 | RANDOM | `character/gunner/animation/multiheadshotexkick.ani#0` |
| 18 | `R_MJAP` | 7 | RANDOM | `character/priest/animation/heavenlycombinationex.ani#17` |
| 19 | `R_BIRD_CRY_E` | 7 | RANDOM | `monster/babydragon/babydragonanimation/attackfireball.ani#8` |
| 20 | `WZ_SWING` | 6 | EFFECT | `character/mage/effect/animation/swingex/dark_normal.ani#5` |
| 21 | `APOCAL_GET` | 6 | EFFECT | — |
| 22 | `R_LIGHTNING_DASH` | 6 | RANDOM | — |
| 23 | `SILVER_ATK12` | 6 | EFFECT | — |
| 24 | `ASTORM_EXP_FIRE` | 6 | EFFECT | — |
| 25 | `R_CASILLAS_DROP` | 6 | RANDOM | — |
| 26–30 | `BENDYCUT_SWORD`、`SMASHER_CATCH`、`BIGPUNCH_12SWING`、`MVULCAN_READY`、`LIGHTNING_DASH_01` | 5–6 | EFFECT/RANDOM | — |

（完整 537 个标签与每个标签的 part 文件见 JSON 的 `aniSounds.topTags` 与统计；文档只列前 30 以控篇幅。）

### 3.3 常见动作的 sample

对 6 个职业的 `attack1/attack2/attack3/damage1/down/stay/move/jump/getitem` 以及 `monster/goblin/animation_goblin/attack1/attack2/move/damage1/down/stay` 共 60 个 `.ani` 逐一查 sound：

- **只有 2 个有 sound**：`character/thief/animation/attack3.ani`（frame 0，`R_BASIC_KICK`）与 `character/thief/animation/jump.ani`（frame 15，`TFLANDING`）。
- 其余 58 个（6 职业的普攻 `attack1/2/3`、`damage1`、`down`、`stay`、`move`、`getitem` 等，以及 goblin 的 6 个）**均无 sound**。
- 结论：**角色/怪物的普攻、受击、死亡音效不靠 `.ani` 的 sound 字段**；它们来自：
  - `.atk [hit wav]`（命中音，如 `SM_*` 类实际为 `STAFF_HIT`/`KICK_AX_HIT` 等）+ `.chr [weapon wav]`（挥动武器音，如 `R_MINERALSWDA`、`MINERALSWDB`、`R_MINERALSWDA_HIT`）+ `.equ [move wav]`（物品触摸/切换 `CLOTH_TOUCH` 等）；
  - audio.xml 的硬编码组/标签 `R_SM_ATK`/`R_SM_DMG`/`R_SM_GUE` 等（PC 客户端把角色基础动作绑到这些随机组；web 目前没有这些调用，见 §5）。
- `.ani` 的 0x10 sound 主要出现在**技能/特效/怪物技能动画**（例如 `character/fighter/animation/legsuplexexspin.ani` → `R_DOUBLEP_KICK`、`monster/soldier/.../attack.ani` → `SQUARESWDB`、`map/suspiciousvillage/.../count9.ani` → `CLICK_BUTTON4`）。**这就是技能音效的主要来源**——`.skl` 无音效字段，技能音效在 `.ani`（+ `.act`）。

## 4. `.atk` / `.skl` / `.mob` 中的音效字段

统计口径：对每类全部文件逐行匹配 `[键]` 行（含块内行），标签取反引号内第一个 token（无引号取首 token）；空串（`` `` ``）计入 `emptyTags` 不计入唯一标签；标签命中 audio.xml 的 ID（EFFECT/RANDOM/GROUP/AMBIENT/MUSIC 任一）为"存在"。

| 类 | 字段 | 文件数 | 出现次数 | 唯一标签 | 空值 | 不在 audio.xml | Top 值（次数） |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| `.atk` | `hit wav` | 2,997 | 3,027（顶层 kv 3,026 + pvp 内 1） | 290 | 229 | 18 | `STAFF_HIT` 206、`KICK_AX_HIT` 154、`FIRE_EXPLOSION_CREATE` 88、`AXE_DMG` 76、`BLUNT_HIT` 71、`IRON_HIT` 64、`HIT_SOUND` 59、`A_WHEEL_HIT` 57、`DSTRAIGHT_HIT` 55、`R_SLASH_HIT` 50、`R_GOURD_HIT` 45、`CLAWB_HIT_01` 45、`FLAMES_HIT` 43、`AUPPER_HIT` 40 |
| `.skl` | （无） | — | 0 | 0 | — | — | `hit wav`/`sound`/`wav`/`attack sound`/`casting sound` 全 0（1,351 个 `.skl` 无音效键） |
| `.mob` | `damage sound` | 525 | 541 | 196 | 11 | 6 | `R_GOBLIN_DMG` 58、`DRAGONMAN_DMG` 23、`R_THROWER_DMG` 21、`BOX_HIT` 13、`R_BARMY_DMG` 12 |
| `.mob` | `die sound` | 510 | 524 | 198 | 11 | 9 | `R_GOBLIN_DIE` 41、`DRAGONMAN_DIE` 23、`R_THROWER_DIE` 21、`R_GOBLIN_DIE_01` 16、`BOX_OPEN` 13 |
| `.mob` | `appear sound` | 289 | 292 | 123 | 67 | 5 | `THROWER_MEET_02` 19、`FT_AVATAR_HORROR_02` 7、`R_GACKLE_MEET` 5、`HOODLUM_MEET` 4 |
| `.mob` | `ambient sound` | 222 | 229 | 99 | 14 | 3 | `THROWER_AMB_02` 19、`R_GOBLIN_TALK` 10、`R_SCARECROW_AMB` 8、`R_GOLEM_AMB` 6 |
| `.mob` | `attack sound` | 194 | 199 | 53 | 69 | 4 | `R_GOBLIN_TALK` 17、`THROWER_ATK` 9、`R_RIZARD_ATK` 8、`R_BARMY` 6 |

样例行（原文）：
- `.atk`：`passiveobject/monster/soceress/attackinfo/luis_iceniddle.atk` → ``[hit wav] `ICICLE_HIT` // 타격시 출력할 효과음의 태그``；`character/fighter/atattackinfo/108stairsexblow1.atk` → ``[hit wav] `DSTRAIGHT_HIT` ``；空值样例 ``[hit wav] `` // 타격시 출력할 효과음의 태그``（`monster/newmonsters/.../attack.atk` 等 229 行）。
- `.mob`：`monster/newmonsters/goblin/foreman_gonlin/foreman_gonlinitem.mob` → ``[damage sound] `R_GOBLIN_DMG` //20``、``[die sound] `R_GOBLIN_DIE` ``；`infected_ghoulc.mob` → ``[appear sound] `R_IGHOULC_MEET` ``、``[damage sound] `R_IGHOULC_DMG` ``、``[die sound] `IGHOULC_DIE` ``；`soniccannon-thunder.mob` → ``[ambient sound] `GAS_OUT` ``（注释：需循环）。
- `.atk hit wav` 缺失 18 例：`HIT_SOUND`、`R_STICK_HIT`、`RUCY_KISS1`、`A_WHELL_HIT`、`R_BOMB_HITT`、`NIGHT_HIT`、`BIGPUNCH3_HIT`、`R_KATANA_HIT`、`ASTROM_HIT_FIRE`、`R_GROURD_HIT`、`APPER_HIT`、`SLASH_HIT` …（`HIT_SOUND` 在 `.mob` 也出现，本身也引用缺失）。
- `.mob` 缺失例：`R_GOBLIN_DIE_01`、`R_GSEEKERMANB_DMG`、`R_FRENKENJACO_ATK`、`FRENKENJACO_DIE`、`R_SCAVENGER_DI`、`R_RESERCHER_MEET`、`R_CARECROW_HIT`、`R_DIRE_DIE`、`R_BARMY`、`R_GSEEKERMOM_DIE`、`VENTING_AMB` …

### 4.1 其它脚本的同类音效字段（补充，供完整映射）

| 类 | 字段 | 文件数 | 取值数 | 唯一 | 说明/示例 |
| --- | --- | ---: | ---: | ---: | --- |
| `.chr` | `weapon wav`（块） | 9 | 51 个块 / 98 标签 | 68（6 缺失） | 剑士小剑：`R_MINERALSWDA`、`MINERALSWDB`、`R_MINERALSWDA_HIT`、`MINERAL_SWDB_HIT`；格斗家：`R_KNUCKLEA/B`、`R_KNUCKLEA/B_HIT`；按武器类型分块（51 个 `[weapon wav]` 块，注释标武器名） |
| `.equ` | `move wav` | 41,550 | 41,551 | 41（3 缺失） | `CLOTH_TOUCH` 17,911、`SCRAP_TOUCH` 4,387、`PAPER_TOUCH` 3,836、`BONE_TOUCH` 2,940、`NECKLACE_TOUCH` 2,547、`RING_TOUCH` 1,537、`Bracelet_TOUCH` 1,364、`NAME_TOUCH` 719、`GUN_TOUCH` 417、`RIFLE_TOUCH` 400 |
| `.equ` | `custom wav`（块） | 18 | 22 | 8（2 缺失） | `HALLOWEEN_GHOST` 7、`HALLOWEEN_BAT` 7、`WHIP_SOUND` 2、`HIT_SOUND` 2 |
| `.stk` | `move wav` | 6,577 | 6,579 | 21（3 缺失） | `PAPER_TOUCH` 2,426、`BONE_TOUCH` 1,445、`JEWEL_TOUCH` 657、`FOOD_TOUCH` 552 |
| `.stk` | `use wav` | 23 | 23 | 4（1 缺失） | `ABILITY_UP_ITEM` 11、`EXPERIENCE_UP_ITEM` 6、`SP_UP_ITEM` 5 |
| `.npc` | `field wav` | 72 | 72 | 45（1 缺失） | `R_COKE_AMB_LOOP` 13、`R_NPC_JAR_AMB_LOOP` 5、`R_NPC_BQM_AMB_LOOP` 3 … |
| `.npc` | `popup wav`（可多值） | 70 | 140 | 89（2 缺失） | `COKE_BUTTON` 26、`R_NPC_JAR_TALK` 5、`R_NPC_JAR_FAREWELL` 5 … |
| `.map` | `sound`（块） | 2,043 | 4,297 | 229（4 缺失） | 环境/BGM 标签混合：`WIND_AMB_03` 152、`WIND_AMB_01` 151、`G_AMON` 151、`G_SUNDERLAND` 149、`M_SUNDERLAND` 135、`G_MIRKWOOD` 124、`R_ABYSMAL` 118、`M_MIRKWOOD` 114、`M_MAGMA_CAVE` 110、`RM_SKYCASTLE` 109 |
| `.act` | `SOUND`（块，`TAG [延迟?]`） | 2,121 | 3,453 | 1,198（12 缺失） | `R_SILKHET_CARD` 65、`MACHINEGUNA_01` 48、`GUN_DRAW1` 40、`R_WREVOLVERA` 39 …（如 ``[SOUND] `RIZARD_WAVE` 3``） |
| `.obj` | `create sound` | 17 | 19 | 11（0 缺失） | `BELZEBUITE_SKILL_CRASH` 6、`ASHCORE_FIRE_LOOP` 3、`P_ICECANNON_SHOT` 2 |

（`.dgn`、`.qst` 无音效键；`.act` 还有 `[sound category]` 181 个、`[sound probability]` 2 个——只作分类/过滤，不是标签本身。）

### 4.2 「动作/技能/事件 → 标签 → 文件」可用链（示例）

| 触发 | 源字段（文件） | 标签 | audio.xml 类型 | 文件 / NPK |
| --- | --- | --- | --- | --- |
| 鬼剑士剑系普攻命中 | `.atk [hit wav]`（如 `character/swordman/attackinfo/attack1.atk` 等对应） | 实际使用 `STAFF_HIT`/`KICK_AX_HIT` 等 | EFFECT | `sounds/...` → 对应 NPK |
| 鬼剑士挥剑（武器音） | `.chr [weapon wav]`（`character/swordman/swordman.chr`） | `R_MINERALSWDA`（随机） | RANDOM → 成员如 `MINERALSWDA` | `sounds/char/swordman/...` |
| 角色基础攻击（PC 硬编码随机组） | audio.xml 的 `R_SM_ATK` | 成员 `SM_ATK_01/02/03` | EFFECT | `sounds/char/swordman/sm_atk_01.wav` → `sounds_char_swordman.npk` offset 80302 size 12632 |
| 角色受击（PC 硬编码随机组） | `R_SM_DMG` | `SM_DMG_01/02/03` | EFFECT | `sounds/char/swordman/sm_dmg_*.wav` |
| 技能特效（如格斗家 legsuplexexspin） | `.ani` frame#1 `0x10 PLAY SOUND` | `R_DOUBLEP_KICK` | RANDOM → 成员 | 依 audio.xml 成员 → NPK |
| 怪物受击/死亡/出场/环境/攻击 | `.mob [damage sound] / [die sound] / [appear sound] / [ambient sound] / [attack sound]` | 如 `R_GOBLIN_DMG` | RANDOM | 成员 → EFFECT → `sounds/mon/act1/...` |
| 地图 BGM/环境 | `.map [sound]` 块 | `M_HENDONMYRE`（MUSIC）或 `WIND_AMB_03`（EFFECT/AMBIENT） | MUSIC/AMBIENT/EFFECT/RANDOM/GROUP | `Music/hendonmyre_new.ogg` 等 |
| 怪物/物件动作脚本 | `.act [SOUND]` | 如 `RIZARD_WAVE` 3（`TAG [delay?]`） | EFFECT | → NPK |
| 物品触摸/切换 | `.equ [move wav]` / `.stk [move wav]` | `CLOTH_TOUCH` / `PAPER_TOUCH` … | EFFECT | → NPK |
| NPC 对话/离开 | `.npc [popup wav]`（可多值）/`[field wav]` | `R_NPC_MINTAI_TALK` 等 | RANDOM/EFFECT | → NPK |

## 5. Web 侧现状与「音效没有」的根因（仅只读核对，未改代码）

对照 `web-client/src/{pvfWorker.ts,audio.ts,main.ts,dungeonEngine.ts,pvfFormat.ts}`：

1. **RANDOM 组全空（最直接的缺陷）**：`pvfWorker.ts:703-727` 的 `loadAudioXml` 对 `<RANDOM>` 用 `itemRe = /ID="([^"]+)"/gi` 抓成员，但 audio.xml 的 RANDOM 成员是 `<ITEM TAG="SM_ATK_01" PROB="33"/>`（无 `ID=`）。实测 **1,298 个 RANDOM 块中 0 个能匹配** → `audioTags.random` 恒为 `{}`；`loadAudioByTagOrPath`（`:1026-1029`）的 RANDOM 分支永远不会命中。`.ani` 的 537 个标签中有 62 个 RANDOM 组（217 帧）因此完全无法播放；`.mob`/`.atk`/`.map` 里大量 `R_*` 标签（如 `R_GOBLIN_DMG`、`R_SLASH_HIT`、`R_ABYSMAL`）同理。
2. **`<GROUP>` 完全未解析**：audio.xml 有 64 个 GROUP、130 个 ITEM（成员含 84 EFFECT、35 RANDOM、11 AMBIENT）；web 的 `AudioTagMap` 只有 `{music, effects, random}`，没有 group，`loadAudioXml` 也未读 `<GROUP>`。`.map [sound]` 的首标签有 **150 张图是 GROUP**（如 `G_AMON`、`G_SUNDERLAND`、`G_LORIEN`），按 BGM 播放必然失败。
3. **硬编码 BGM 标签写错**：`main.ts:950/965/1025` 播放 `M_CHARACTERSELECTSTAGE_NEW`；audio.xml 中实际是 `M_CHARACTER_SELECT`（`music/characterSelectStage.ogg`）与 `M_CHARACTER_SELECT_NEW`（`music/characterSelectStage_new.ogg`），**`M_CHARACTERSELECTSTAGE_NEW` 不存在** → 选角/频道/建角界面 BGM 无声。
4. **`.map [sound]` 首标签不一定是 MUSIC**：2,039 张有 `[sound]` 的地图里首标签类型为 MUSIC 1,526，EFFECT 223、GROUP 150、RANDOM 135、AMBIENT 2、MISSING 3（非 MUSIC 共 513 张 ≈25%）。web `dungeonEngine.ts:1368`/`main.ts:2004` 用 `map.sounds[0]` 当 BGM 播放（`playBgmTag`），这些图会找不到/播到非 BGM 标签。
5. **音效播放接线极少**：`playSfxTag` 全项目 6 处调用——`main.ts:2406/2610/2662/2738`（NPC `talkWav`/`farewellWav`）、`dungeonEngine.ts:4686/4691`（可破坏物 `destroyWav`/`hitWav`）；`playBgmTag` 用于 `map.sounds[0]`（BGM）与硬编码选角 BGM。**未消费**：`.ani` 0x10 `sound`（`pvfFormat.ts` 已解析 `AniFrameDef.sound`，但 `drawAniAt`/`sampleAniFrame` 渲染路径没有播放）、`.atk [hit wav]`、`.mob` 五类 sound、`.chr [weapon wav]`、`.equ/.stk [move wav]`、`.map [sound]` 的非首个标签、`.act [SOUND]`、`.obj [create sound]`。
6. **资源侧其它注意**：AMBIENT 被 `loadAudioXml` 归入 `effects`（因 FILE 不以 `.ogg` 结尾），但 web 没有环境声调度；`audio.ts` 的 SFX `playSfxTag` 只接受标签/路径，实际 `loadAudioByTagOrPath` 只解一层 RANDOM、无 GROUP/AMBIENT；`decodeAudioData` 对 `.ogg`/`.wav` 依赖浏览器支持（正常）。
7. **资源是否够用**：是。6,141 个被 audio.xml 引用的 wav 全部存在于 SoundPacks（`soundEntries=6281`，`referencedByAudioXml=6141`，`unreferenced=140`；抽样 25 个命中项全部 RIFF/WAVE 合法）。缺失的 734 个 EFFECT/65 个 AMBIENT/15 个 MUSIC 是 A12 本身缺档（如 `sounds/char/fighter_m` 188、`sounds/mon/impossible` 222、后期 BGM 15），不是 web 造成的。

> 结论：优先修 web 的 **RANDOM 成员正则（TAG= 而不是 ID=）**、补 **GROUP 解析**、把硬编码 `M_CHARACTERSELECTSTAGE_NEW` 改为 `M_CHARACTER_SELECT_NEW`/`M_CHARACTER_SELECT`、BGM 选择改为只看首标签为 MUSIC（或按类型分流），然后接入 `.ani` 的 0x10 sound（帧播放时）、`.atk hit wav`（命中时）、`.mob` 五类声音（出生/受击/死亡/攻击/环境循环）、`.chr [weapon wav]`（普攻武器音）、`.equ/.stk [move wav]`、`.act [SOUND]` 等。数据全部可由 audio.xml 的 ID→FILE 与 RANDOM/GROUP 展开得到；无需硬编码文件名（除上面提到的角色基础动作 `R_SM_ATK`/`R_SM_DMG` 等需要客户端自行绑定的语义——这些在 audio.xml 中存在，但「哪个动作触发哪个组」需另按 C#/客户端规则确认，属客户端行为）。

## 6. 复现与口径

- 复现：文首命令；输出 JSON 的顶层键：`source`（audio.xml/Script.pvf 指纹、Music 文件数、SoundPacks 数）、`audioXml`（counts/attributes/volumeAdjustPriority/effect/music/ambient/random/group）、`fileExistence`（EFFECT/AMBIENT/MUSIC 的 status/缺失、samples 30 行含 RIFF 校验、musicDirUnreferenced、soundPacks）、`aniSounds`（总数/含 sound 数/覆盖率/帧次/唯一标签/类别/缺失标签/topTags 50/样例/常见动作 60 个/textAniKeys/aniJsonWithSound）、`scriptFields`（.atk/.skl/.mob/.chr/.equ/.stk/.npc/.map/.act/.obj 的每个键：files/nodes/uniqueTags/emptyTags/missingInAudioXml/top/samples）、`web`（webMarkers 与 notes）。
- 口径：
  - audio.xml 计数用 ElementTree 顶层子元素（`EFFECT` 6,445 含无 ID 的 `<EFFECT/>`；`EFFECT.withIdFile=6,444`；ID 去重 6,439；FILE 去重 6,366）。
  - 文件存在性：NPK 索引覆盖 `SoundPacks`、`ImagePacks2`、`ImagePacks4` 全部 43,268 个条目，路径按小写、`\`→`/` 归一；MUSIC 先按 `Music/` 目录 basename 匹配。
  - 脚本字段计数按逐行 `[键]` 匹配（含块内行：`.chr [weapon wav]`、`.equ [custom wav]`、`.map [sound]`、`.act [SOUND]` 等；`.atk hit wav` 3,027 含 `[pvp]` 块内 1 行）；空串 `` `` `` 计入 `emptyTags`，不计入唯一标签；标签命中 audio.xml 的任一 ID 即视作存在（不是所有标签都是 EFFECT：RANDOM/GROUP/AMBIENT/MUSIC 都算）。
  - `.ani` 遍历 `parse_ani_any`（binary+text+empty）；仅二进制有 sound 字段；`ani.json` 复核 `frames[].sound` 与重算一致（812 文件，1,102 帧，537 标签）。
- 确定度：
  - **高**：audio.xml 计数/属性/前缀/标签→文件；NPK 文件存在性（含 RIFF 校验抽查）；`.ani` sound 覆盖与标签清单；`.atk/.mob/.skl` 字段计数；`.equ/.stk/.npc/.map/.act/.obj` 补充计数；web 行号与 RANDOM 正则 0/1298 实测。
  - **中**：把 `.atk hit wav`、`.mob sound`、`.ani sound` 作为 PC 实际播放入口的语义（字段名/注释/行号可证，但未实机录屏逐事件验证）；`.map [sound]` 首标签非 MUSIC 时 web 的具体失败表现（`playBgmTag` 行为可推测）。
  - **低/未知**：audio.xml 的 12 个无扩展 FILE 与 1 个 `.ogg` EFFECT 的实际解析方式；`RANDOM` 的 `PROB` 权重规则（字段存在，客户端按什么算法抽未验证）；`GROUP` 的 `DELAY` 播放语义（按间隔顺序播？）；缺失 15 个 MUSIC/65 个 AMBIENT/734 个 EFFECT 是否在其它客户端版本存在（A12 不具备，换 PVF 需重新核对）。
- 边界：本任务未改任何 `web-client/src`、测试、dist、PVF 或 Java；`web` 节只做只读对照与原因指出。