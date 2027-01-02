# A12 real script fixtures

Regenerated from analysis/pvf/scripts/*.json (t5 exports of game-files/ch12/Script.pvf).
Header comment added; content is the reconstructed original script text.

- `swordman-attack1.atk.txt` ← `character/swordman/attackinfo/attack1.atk` (size=615)
- `thief-cutandgrabbackhit.atk.txt` ← `character/thief/attackinfo/cutandgrabbackhit.atk` (size=506)
- `goblin.mob.txt` ← `monster/goblin/goblin.mob` (size=2330)
- `botticelli.mob.txt` ← `monster/act8/botticelli/botticelli.mob` (size=7055)
- `chiefmong.mob.txt` ← `monster/act8/chiefmong/chiefmong.mob`（t79 导出，真实 PVF 条目 size=6275、194 行；`[move speed] 0 0`、`[attack speed] 850 850`、`[hit recovery] 800 800`、`[weight] 5000 5000`、`[level] 65 70`；C0 样本：0 速 + 部分字段缺失）
- `skintakeoff.mob.txt` ← `monster/character/thief/skintakeoff.mob`（t79 导出，真实 PVF 条目 size=622、39 行；`[move speed] 0 0`、`[attack speed] 0 0`、`[hit recovery] 500 1500`、`[width] 1 1`；0 速 + 0 攻速样本）
- `gunner.chr.txt` ← `character/gunner/gunner.chr` (size=14608)
- `atfighter.chr.txt` ← `character/fighter/atfighter.chr` (size=24284)
- `moonlightslash.skl.txt` ← `skill/swordman/moonlightslash.skl` (size=4819)
- `jumppowerup.skl.txt` ← `skill/swordman/jumppowerup.skl` (size=1362)
- `upperslash.skl.txt` ← `skill/swordman/upperslash.skl` (size=3637)
- `summonsandorex.skl.txt` ← `skill/mage/summonsandorex.skl` (PVF entry size=7126; CP949 text 5923 chars; RB-03 / t37) — 真实 37 列 `[level info]`（顶层与 `[pvp]` 均 3 行 × 37 列），直接从 `game-files/ch12/Script.pvf` 解密导出（非 analysis 重建）

## t48 战斗数据侧夹具（真实字节，同样从 `game-files/ch12/Script.pvf` 解密导出）

- `swordman-attack3.ani.bin` ← `character/swordman/animation/attack3.ani` (1070B，9 帧 550ms；帧2 attackBox x=-32,w=179 → 远端 147；帧3 x=15,w=137 → 152；跨帧最大 152)
- `gunner-attack1.ani.bin` ← `character/gunner/animation/attack1.ani` (260B，3 帧 10200ms；帧1/2 有 attackBox → 最大 52；available 帧 damageBox → halfW 27 / halfH 5 / height 124)
- `botticelli-bodyattack.ani.bin` ← `monster/act8/botticelli/animation/bodyattack.ani` (262B，4 帧 950ms；帧2 attackBox → 120；damageBox x=-22,w=57,h=20,d=73 → halfW 35 / halfH 10 / height 73)
- `map-b801.map.txt` ← `map/sunderlandpoison/b801.map`（CP949→UTF-8；含 `[monster]` 7 行，`[boss]` 5004 775,254、`[fixed]`/`[normal]` 标记）
- `map-mapsample.map.txt` ← `sample/mapsample.map`（CP949→UTF-8；`[monster]` 段 34 个数据行，其中 28 行为说明/标记文字（Java monsterLine 也占号，但不加入 mobs），有效 6 行 spawnIndex=[0,1,2,3,5,6]）

## t61 stackable（`.stk`）夹具（真实字节，直接从 `game-files/ch12/Script.pvf` 解密导出）

来源：`tools/pvf_reader.py` 的 `PvfReader.read_bytes` 读取原文件，CP949→UTF-8 转存（无 BOM）；文件名前缀 `stackable-` 为本仓库命名。均来自 A12 `stackable/stackable.lst` 索引内条目（9,587 条 id→stk，6,710 个 `.stk`）。

- `stackable-apple_gold.stk.txt` ← `stackable/apple_gold.stk`（465 chars）：`[stackable type] `[waste]` 1`、`[grade] 1`、`[rarity] 2`、`[weight] 1`、`[stack limit] 1000`、`[price] 10`、`[cool time] 10000`、`[cooltime group] 2`、`[hp recovery] `%` 50 1000 `myself``、`[mp recovery] `%` 50 1000 `myself``、`[usable job]` 块 `[all]`
- `stackable-bake_grilledoctopus.stk.txt` ← `stackable/bake_grilledoctopus.stk`（467 chars）：`[stackable type] `[waste]` 1`、`[grade] 35`、`[weight] 20`、`[stack limit] 1000`、`[item group name] `animal stuff``、`[price] 350`、`[cool time] 10000`、`[cooltime group] 2`、`[hp recovery] `+` 950 1000 `myself``（无 mp recovery）
- `stackable-ade_mana.stk.txt` ← `stackable/ade_mana.stk`（343 chars）：`[explain]` 无闭合文本块；`[stackable type] `[waste]` 0`；**无 hp/mp recovery、无 cool time、无 stack limit、无 price**（验证缺字段 → undefined）
- `stackable-ade_managm.stk.txt` ← `stackable/ade_managm.stk`（380 chars）：`[attach type] `[free]``、`[stackable type] `[waste]` 1`、`[price] 10`、`[stack limit] 1000`、`[mp recovery] `%` 30 1000 `myself``（无 hp recovery、无 cool time）
- `stackable-aroma_elf.stk.txt` ← `stackable/aroma_elf.stk`（459 chars）：`[stackable type] `[waste]` 4`、`[item group name] `food``、`[price] 440`、`[cool time] 10000`、`[cooltime group] 1`、`[mp recovery] `+` 160 1000 `myself``
- `stackable-chaotictrump_apophis.stk.txt` ← `stackable/chaotictrump_apophis.stk`（495 chars）：`[stackable type] `[unlimited waste]` 0`、`[weight] 10`（在 `[explain]` 无闭合文本块之后）、`[stack limit] 1`、`[cool time] 3600000`、`[cooltime group] 101`、`[cooltime maintenance] 1 1 1`；另含 `[consume item]` 块与 `[monster summons]`
- `stackable-consumption_1239.stk.txt` ← `stackable/consumption_1239.stk`（508 chars）：`[grade] 60`、`[attach type] `[free]``、`[stack limit] 1000`、`[item group name] `potion``、`[price] 600`、`[cool time] 1000`、`[cooltime group] 10`、`[active status recovery] `sleep` 70 `myself``
- `stackable-consumption_1233.stk.txt` ← `stackable/consumption_1233.stk`（565 chars）：`[flavor text]` 无闭合文本块；`[grade] 60`、`[rarity] 1`、`[weight] 1`、`[attach type] `[free]``、`[item group name] `potion``、`[price] 600`、`[cool time] 10000`、`[hp recovery] `+` 3670 1000 `myself``、`[mp recovery] `+` -1100 1000 `myself``（负值样本）

说明：真实 `.stk` 中 `[explain]` / `[flavor text]` 常无 `[/...]` 闭合，通用 `parsePvfScript` 会把夹在后面的顶层键值并入该文本块；`parseStackableScript` 只对 stackable 顶层已知字段做恢复（详见 `src/data-pvf/stackableParser.ts`），未改通用解析器。`[cool time]` 的 ms 口径沿用 `.skl` 同名；`[hp/mp recovery]` 第 3 个数字（多为 1000）语义未实证原样保留为 `aux`；**A12 stackable 无地图（城镇/副本）限制字段**（6,696 个 .stk 全量标签扫描无 map/place/zone 类字段）。

## t101 动作型怪（`.act`）夹具（真实字节，直接从 `game-files/ch12/Script.pvf` 解密导出，CP949→UTF-8、LF）

- `foreman_gonlinitem.mob.txt` ← `monster/newmonsters/goblin/foreman_gonlin/foreman_gonlinitem.mob`（PVF 条目 3825B；action-only：`[waiting action] action/Stay.act`、`[attack action]` 2 项 `Action/Attack1.act` / `Action/Combo_Attack.act`）
- `act-botticelli-{stay,move,damage1,damage2,down,overturn,tongbae}.act.txt` ← `monster/act8/botticelli/action/*.act`（`[MOTION][BASE ANI] `../Animation/<X>.ani``，均为 `../Animation/` 相对 `.act` 目录）
- `act-chiefmong-{stay,move,attack_0}.act.txt` ← `monster/act8/chiefmong/action/*.act`
- `act-foreman-{stay,move,damage1,damage2,down,overturn,attack1}.act.txt` ← `monster/newmonsters/goblin/foreman_gonlin/action/*.act`（`stay`/`move`/`damage1`/`damage2` 小写 `action/` 路径，`down`/`overturn` 大写 `Action/` 路径 → 大小写不敏感解析）
- 导出命令：`tools/pvf_reader.py` `PvfReader.read_bytes(path)`（见 `docs/verify/t101-act-monster-animation.md`）。

## t103 拾取动作（`.chr [getitem motion]` → `GetItem.ani`）夹具（真实条目，直接从 `game-files/ch12/Script.pvf` 解密导出）

- `.chr` 文本（**新导出 6 份：CP949→UTF-8、保留 CRLF、无 BOM；与 PVF 原条目非逐字节**；`gunner.chr.txt`/`atfighter.chr.txt` 为 t5 旧夹具，LF、带 `// fixture:` 头注释）：
  - `swordman.chr.txt` ← `character/swordman/swordman.chr`：`[getitem motion] `Animation/GetItem.ani``（L359；18,913B；PVF 原条目 18,226B）
  - `gunner.chr.txt` ← `character/gunner/gunner.chr`（既有夹具，`[getitem motion]` 在 L311；12,953B）
  - `fighter.chr.txt` ← `character/fighter/fighter.chr`（`[getitem motion]` 在 L300；16,050B）
  - `mage.chr.txt` ← `character/mage/mage.chr`（L334；15,583B）
  - `priest.chr.txt` ← `character/priest/priest.chr`（L356；17,520B）
  - `thief.chr.txt` ← `character/thief/thief.chr`（L336；19,904B）
  - `atgunner.chr.txt` ← `character/gunner/atgunner.chr`：`ATAnimation/GetItem.ani`（L349；16,830B）
  - `atfighter.chr.txt` ← `character/fighter/atfighter.chr`（既有夹具，L260；23,419B）
- `.ani` 二进制（**与 PVF 原条目逐字节相同**；`parseBinaryAni` 实测，非循环，身体图模板 `Character/<Job>/Equipment/Avatar/skin/<xx>_body%04d.img`）：
  - `getitem-swordman.ani.bin` ← `character/swordman/animation/getitem.ani`：1 帧 200ms（spr 158，x -232 y -333）
  - `getitem-priest.ani.bin` ← `character/priest/animation/getitem.ani`：1 帧 150ms（spr 163，x -222 y -314）
  - `getitem-mage.ani.bin` ← `character/mage/animation/getitem.ani`：2 帧 50+150=200ms（spr 53/54，x -248 y -378）
- 说明：A12 无 `pickup` 命名动作；拾取动作 = `.chr [getitem motion]` → 相对 `.chr` 目录的 `GetItem.ani`（大小写不敏感）。
  PVF 全量另有 635 个 `equipment/character/<job>/avatar|at_avatar/<part>/<variant>/getitem.ani`（纸娃娃装备层）→ 运行时按各层 `getitem.ani` 合成绘制（`ensurePaperdollMotion(rig,'getitem')`）。
- 导出：`tools/pvf_reader.py` `PvfReader.read_bytes(path)`（见 `docs/verify/t103-pickup-animation.md`）。
## t107 真实 .ani 字节夹具（R13 回归：.act [BASE ANI] 攻击动画）

以下三份为 game-files/ch12/Script.pvf 真实条目原样字节（由 reviewer round-13 探针从 PVF 解密导出），用于验证 TS parseBinaryAni 对 botticelli/chiefmong 攻击 .ani 的成功解析（t95 python ani_parser 报错不代表 TS 失败）：

- tongbae.ani.bin ← monster/act8/botticelli/animation/tongbae.ani（408 B，7 帧，totalMs **1330**，loop=false，无 0x0F 攻击框；attackSpeed=1000 → windup=total/2=665、total=1330）
- chief_attack_0.ani.bin ← monster/act8/chiefmong/animation/attack_0.ani（103 B，2 帧，totalMs **1200**，无 0x0F 攻击框；attackSpeed=850 → windup=600/0.85≈706、total=1200/0.85≈1412）
- foreman_attack1.ani.bin ← monster/newmonsters/goblin/foreman_gonlin/animation/attack1.ani（428 B，5 帧，totalMs 520，帧 3 有 0x0F → hitFrameStartMs=240、hitFrameEndMs=320）

## t110 提示体系夹具（`tests/data-pvf/fixtures/t110/`，真实条目来自 `game-files/ch12/Script.pvf`，GBK/CP949→UTF-8）

- `etc-chn-subset.str.txt` ← `etc/etc.chn.str`（string.lst 表 4）**原样行子集 7 行**：`game_server_msg_133`（活动提示原文「活动相关，后续确认))物品栏空间不足！\n参加准时活动时，请预留足够的空间以避免损失！」）、`tutorial_text_0`、`tutorial_text_6`（=「请点击赛丽亚完成任务， 并接受奖励。」）、`tutorial_text_7`、`tutorialtip_title_1`、`tutorialtip_contents_1`、`tutorial_say_0`
- `npc-chn-subset.str.txt` ← `npc/npc.chn.str`（表 8）**原样行子集 5 行**：`name_1915`（赛丽亚·克鲁敏）、`field_name_3540`（赛丽亚）、`quest_speech_3545`（愿精灵的光芒照耀您……）、`dialog_Ser_All_1`（赛丽亚问候对话）、`dialog_Ser_All_2`
- `string.lst.txt` ← `string.lst`（21 张中文表 0 Character…4 Etc…8 Npc…20 UI）
- `tutorialinfo.etc.txt` ← `etc/tutorialinfo.etc`（全量；[text] 6 → `<4::tutorial_text_6>`；[say] 职业引导行）
- `tutorialtip.etc.txt` ← `etc/tutorialtip.etc`（全量 25 条 [no]/[priority]/[level]/[title]/[content]/[image]，`<4::tutorialtip_title_N>`/`<4::tutorialtip_contents_N>`）
- `seria.npc.raw.txt` ← `npc/Seria.npc`（全量原始引用形式；`[dialog]` 的 `<8::dialog_Ser_All_1>` 等由 worker `resolveStringLinks` 用表 8 解析）
- 说明：`game_server_msg_133` 不能整条直显（带活动前缀与活动长句）→ `cleanPvfHintText(raw,'物品栏空间不足')` 取「物品栏空间不足！」（t109）；引导条文本 key 是 `tutorial_text_6`（经 `etc/tutorialinfo.etc [text] 6`），不是 `tutorialtip_*`。导出：`tools/pvf_reader.py` `PvfReader.read_bytes(path)`（见 `docs/verify/t110-hint-batch1.md`）。

## t116 任务对话夹具（`tests/data-pvf/fixtures/t116/`，真实条目来自 `game-files/ch12/Script.pvf`，CP949/GBK→UTF-8）

- `sq.qst.txt` ← `quest/seria/sq.qst`（任务 id **1016**，CP949 解码，原样保留注释；`[npc index] 2` / `[complete npc index] 2` / `[type] [meet npc]` / `[name] <11::name_1915>` / `[condition message] <11::condition_message_11100>` / `[solve message] <11::solve_message_11105>`）。
- `quest-chn-subset.str.txt` ← `quest/quest.chn.str`（string.lst 表 11）**原样行子集 4 行**：`name_1915`（与赛丽亚的初次见面）、`condition_message_11100`（找赛丽亚谈谈。）、`depend_message_11095`（((不使用）、`solve_message_11105`（要不是你， 我早就被哥布林……这是我亲手为你准备的一点小礼物， 请你收下。）。
- `tutorialtip-chn-subset.str.txt` ← `etc/etc.chn.str`（表 4）**全部 50 个 `tutorialtip_*` 键原样行**：`tutorialtip_title_1..25` + `tutorialtip_contents_1..25`（title 25 个、contents 25 个，无 contents_26）；供 `buildTutorialTipViews` 全量解析测试。
- 说明：`.chn.str` 由 `pvfWorker.ts:810` 按 **GBK** 解码、`.qst` 按 **CP949** 解码（`pvfWorker.ts:58-59`）；`PvfCatalog.loadQuest` 用 `resolveStrLinks` 把 `<11::key>` 解为真实中文。任务 1016 的真实 id 不是 t109 笔误的「11105」（11105 是 solve 文本的 key 后缀）。见 `docs/verify/t116-hint-batch3.md`。

## t121 区域名夹具（`tests/data-pvf/fixtures/t121/`，真实条目来自 `game-files/ch12/Script.pvf`，GBK→UTF-8）

- `worldmap-chn-subset.str.txt` ← `worldmap/worldmap.chn.str`（string.lst 表 **15**）全部 13 行原样：`name_18150`（天帷巨兽）、`name_3805`（格兰之森）、`name_18155`（天空之城）、`name_18165`（万年雪山）、`name_18170`（诺斯玛尔）、`name_18175`（南部灰地）、`name_18180`（月光酒馆）、`name_18185`（格兰之森山麓）、`name_18160`（诺伊佩拉）、`name_18190`（暗黑城）、`name_18195`（异次元裂缝）、`name_18200`（安特贝鲁峡谷）、`name_18205`（海上列车）。
- 说明：worldId→键来自 `worldmap/worldmap.lst` → 各 `*.wdm` 的 `[name] <15::key>`（world 1/2 → name_3805、3 → name_18155、4 → name_18150、5/12 → name_18160、6 → name_18165、7 → name_18170、8 → name_18180、9/10/14 → name_18185、11 → name_18190、13 → name_18195、15 → name_18205、100 → name_18175）；PC t97 `state-29` 悬停 tooltip 的地区行「洛兰」= world 1 首个副本名（`Dungeon.chn.str name_120`），wdm `[name]`「格兰之森」仅作第二选择。见 `docs/verify/t121-hint-batch4.md`。

## t124 Action.ai 夹具（`tests/data-pvf/fixtures/t124/`，真实条目来自 `game-files/ch12/Script.pvf`，CP949→UTF-8，换行归一 LF）

- `botticelli-action.ai.txt` ← `monster/act8/botticelli/ai/action.ai`（132 B 原文；`[hp] %>=\ 70` → `[import ai]` first/second → **unknown**）
- `chiefmong-action.ai.txt` ← `monster/act8/chiefmong/ai/action.ai`（585 B 原文；`is attack action enable() 0 0` → `is target in attack area()` → `is the skill in cooltime() 2`，true→-1 / false→2 → **unknown**）
- `foreman-action.ai.txt` ← `monster/newmonsters/goblin/foreman_gonlin/ai/action.ai`（292 B 原文；`is target in attack area() 100 100 25 25` → `is the skill in cooltime() 0`，true→-1 / false→0 → **unknown**）
- `mj-action.ai.txt` ← `monster/mj/ai/action.ai`（968 B 原文；含块注释掉的旧 think 树（`[impot ai]` 拼写错误、skill 7/0），实际 think 仅 `is the skill in cooltime() 8`：false→8 / true→-1 → **可完整求值**）
- `poisonhand-action.ai.txt` ← `monster/newmonsters/aradman/poisonhand/ai/action.ai`（134 B；skill 0：true→-1 / false→0 → 可求值）
- `ozma-action.ai.txt` ← `monster/newmonsters/dimensiongate/blackearth/ozma/ai/action.ai`（266 B；嵌套 skill 6 → true 时再看 skill 7；可求值）
- `metacow-action.ai.txt` ← `monster/newmonsters/riding/metacow/ai/action.ai`（156 B；skill 3：true→-1 / false→3；可求值）
- 说明：t124 只对「整树条件全部是 `is the skill in cooltime()` 且无 import/return str/缺分支」的 Action.ai 求值（PVF 严格统计 29/470 个）；botticelli/chiefmong/foreman 三个指定样本均为 unknown，按设计不门控（详见 `docs/verify/t124-ai-gate.md`）。
- 既有真实 `.mob` 夹具的逐动作索引（只读 PVF 核对，无 SET ACTION 行为 undefined）：botticelli 24 个 `[17,1,5,9,10,8,11,12,13,20,3,19,5,21]` 其余 undefined；chiefmong 3 个 `[1, undefined, 0]`；foreman 2 个 `[undefined, undefined]`（详见 `tests/battle/t124AiGate.test.ts`）。