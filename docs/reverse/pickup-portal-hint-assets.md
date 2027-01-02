# 拾取动画 / 城镇传送门 / 提示资源：PVF 与客户端资源核对（t96）

> 任务：t96 — 用户 2027-01-02 03:43 反馈「③拾取东西没动画；⑤地图的传送门和 PC 客户端不一致；⑥各种提示也缺失」
> 范围：只读 `game-files/ch12/Script.pvf`、NPK 与 `analysis/pvf/*.json`；对照 `web-client/src` 现状（**不改产品源码/测试/dist**）
> 产物：本文件 + `docs/verify/t96/probe_t96.py`（可复现探查脚本）+ `docs/verify/t96/probe-result.json`（机器可读统计）
> 复现：`& 'C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe' docs/verify/t96/probe_t96.py --out docs/verify/t96/probe-result.json`
> PVF 指纹：`game-files/ch12/Script.pvf` 158,170,460 字节，sha256 `eae8983dfce9098dbf131a9dbe2581afc8b59528be5cc253aa263a923b19d652`（205,111 条目，树版本 `0x1532a`，`legacyXor=false`）

## 0. 结论摘要

| # | 现象 | PVF 事实 | Web 现状 | 缺口 |
| --- | --- | --- | --- | --- |
| ③ | 拾取无动画 | 角色 `.chr` 有 `[getitem motion]` → `Animation/GetItem.ani`（非循环，总时长 **200ms**，牧师/盗贼 150ms；法师 2 帧，其余 1 帧）；**不存在 `pickup` 命名的通用动作**。掉落物静态贴图来自 `[field image]` → `item/fieldimage.img`（38 帧，默认 `#30` 宝箱）。拾取服务端成功发 `0:39`（含 `u16 actorId`）→ `0:14` → `1:46 {1}` | `renderGroundDrop` 只画静态贴图 + 药丸标签；点击（`main.ts:3411`）或 X 键（`dungeonEngine.ts:1947`）/金币自动拾取（`:1782`）直接 `sendGetItem`；`0:39` 只把掉落物移除并在原位冒 `+N 金币`/`获得 [...]` 飘字（`dungeonEngine.ts:1574-1599`），**不播放角色动作、不做飞行/消失过渡** | **缺少**：0:39 记录 actorId 但 `main.ts:1542` 用 `_actorId` 丢弃；未找 `getitem` 动作；失败回调也未接（见 §3.4）。数据齐全，纯客户端方案可落地 |
| ⑤ | 传送门与 PC 不一致 | **全 PVF 没有 `[portal]` 标签（0 个文件）**。城镇门区域在 `.map [town movable area]`：57 个含该字段的 `.map`（56 个正式城镇图 147 行 + `sample/mapsample.map` 2 行）共 149 行，全部严格 6 列 `x y w h targetVillage targetArea`；另有 `[guild agit entrance info]` 11 行（8 行与前者重复、3 行 guild-only）。门外观由 `[animation]` 的 `.ani` 负责（`GatePillar.ani`/`GatePillarLight.ani` 在 `[close]` 层，`GateBack.ani`/`GateOutLight.ani` 在 `[closeback]`，`GateLight1.ani` 等 `[normal]`），不是独立「portal」资源。`.twn [area]` 定义城镇区域、`[minimap rect]`、区域类型与落点：`[gate]` 出生点全部为 **474 234**（9 个城镇），`[dungeon gate]` 后跟世界地图 id | `pvfCatalog.ts:1313-1329` 正确解析 `[town movable area]`/`[guild agit entrance info]`（正式 56 图 147 行 + guild-only 3 行 = 150 条；若加载 sample 则 152 条）；`main.ts:2320-2326` 用矩形+`y±6` 触发切图；`main.ts:4024-4057` **额外自绘**蓝/金脉冲条和 `→ 目标名` 文案（PC 无依据）；`computePortalSpawn`（`pvfCatalog.ts:1665-1713`）对横向门按 `clampToWalkable` 就近取上下 26px 点、纵向门按左右 ±38px 并 `clampToWalkable`，均非 PVF/C# 公式；`[gate]` `[dungeon gate]` 落点在 `.twn` 实际是 `474 234`/`8` 这类数值且 web 只把 `[gate]` 用于城镇入口、未用 `.twn` 的 `[minimap rect]`（仅存 `minimapRect` 字段未消费） | 数据本身与 web 解析一致，**差异集中在**：自绘指示条/文案、触发矩形 `y±6` 与 PC 未实证、切图落点为自造公式（Java 端已有 `TownCatalog.computeReturn` 的返回点公式 `portalMid >= midX ? px-75 : px+pw+75` 等）、未做城镇门的存在性/类型说明。详见 §4 |
| ⑥ | 各种提示缺失 | PVF 文本分三层：`.str`（52 个，`key>文本`，21 张 `*.chn.str` 由 `string.lst` 0..20 映射，0=Character … 4=Etc … 20=UI）；`etc/etc.chn.str` 含 `game_server_msg_*` 153 条、`chn_game_server_msg_*` 83 条、`guide_text_*` 103 条、`guide_title_*` 61 条、`event_msg_*` 64 条、`tutorial_say_*` 52 条等；`.etc` 里还有 `etc/tutorialtip.etc`（`<4::tutorialtip_*>` 图文提示）、`etc/pvptip.etc`、`etc/chn_timesystemmessage.etc`（定时系统广播，时间/颜色/起止文案/音效）、`etc/chn_eventmessage.etc`；服务端下发通道是 **0:12 CHAT**（`gm.noticeBody(msg)` = `u8 0 + u16 0 + u8 1 + GBK 长度串`）与 `1:17 CHAT` 广播 | `a12Client.ts:1293-1308` 解析 `0:12`；`main.ts:1667-1681` 把 `type===6` 或 `actorId===0` 进系统消息栏，`type===3/7` 喇叭栏，其余聊天栏；`main.ts:751-760` `showToast`/`pushSystemMsg` 存在。但**本地错误提示多为自造中文文案**，且 `1:46` 失败、`1:48` 失败、`1:21`/`1:24` 等回包未接（`onGetItemResult` 在 `main.ts` 出现 0 次、`onMoveMapResult` 0 次） | PVF 文本资源没有接入系统提示（只做 `<n::key>` 解析）；服务端只通过 0:12 下发 3 类系统消息（`gm.broadcast`、`gmcmd`、深渊门票不足）；缺少的「提示」主要是**协议失败提示未接线** + **PVF 文案资源未使用**。详见 §5 |

## 1. 方法与产物

- 探查脚本 `docs/verify/t96/probe_t96.py` 复用既有 `web-client/tools/pvf_reader.py`（PVF 容器）、`npk_reader.py`（NPK/IMG）、`ani_parser_v2.py`（`.ani` 解析），**不改动产品代码**。
- 输出 `docs/verify/t96/probe-result.json`（61,159 字节）含：`mapTags`（2111 张 `.map` 全量标签→文件数）、`townMovable`（149 行明细/目标分布/特殊负值行）、`guildAgit`、`twns`（11 个 `.twn` 全部 `[area]`）、`pickupGetItem`（9 个 `.chr` 的 getitem 动画路径/帧/时长）、`fieldImage`（30,281 个物品的 `[field image]` 与 `fieldimage.img` 38 帧尺寸）、`strTables`（52 个 `.str` 条目数与 `string.lst` 映射、`etc.chn.str` 前缀统计）、`portalReach`（149 个门触发区（含 sample 2 行）是否与 `[virtual movable area]` 相交、正数目标边 109 条（正式 107）中 9 条（正式 7）无互向门）、`townGateAnims`（29 张城镇地图的门动画层位置）、`webMarkers`（关键代码行号快照）。
- 复现命令见文首；两次运行结果一致（脚本只读 PVF/NPK，不依赖时间）。

## 2. 拾取（③）数据全貌

### 2.1 角色通用拾取动作：`[getitem motion]`

A12 的 `.chr` **没有** `pickup` 命名动作；拾取动作沿用 `.chr` 的 `[getitem motion]` 键。全部 9 个 `.chr` 与对应 `.ani`（路径相对 `.chr` 所在目录解析，大小写不敏感）：

| `.chr` | `[job]` | `[getitem motion]` | 解析后的 PVF 路径 | 存在 | 格式 | 帧数 | 时长 | 循环 |
| --- | --- | --- | --- | --- | --- | ---: | ---: | --- |
| `character/swordman/swordman.chr` | `[swordman]` | `Animation/GetItem.ani` | `character/swordman/animation/getitem.ani` | 是 | binary | 1 | 200ms | false |
| `character/gunner/gunner.chr` | `[gunner]` | `Animation/GetItem.ani` | `character/gunner/animation/getitem.ani` | 是 | binary | 1 | 200ms | false |
| `character/fighter/fighter.chr` | `[fighter]` | `Animation/GetItem.ani` | `character/fighter/animation/getitem.ani` | 是 | binary | 1 | 200ms | false |
| `character/mage/mage.chr` | `[mage]` | `Animation/GetItem.ani` | `character/mage/animation/getitem.ani` | 是 | binary | **2** | 200ms（50+150） | false |
| `character/priest/priest.chr` | `[priest]` | `Animation/GetItem.ani` | `character/priest/animation/getitem.ani` | 是 | binary | 1 | **150ms** | false |
| `character/thief/thief.chr` | `[thief]` | `Animation/GetItem.ani` | `character/thief/animation/getitem.ani` | 是 | binary | 1 | **150ms** | false |
| `character/gunner/atgunner.chr` | `[at gunner]` | `ATAnimation/GetItem.ani` | `character/gunner/atanimation/getitem.ani` | 是 | binary | 1 | 200ms | false |
| `character/fighter/atfighter.chr` | `[at fighter]` | `ATAnimation/GetItem.ani` | `character/fighter/atanimation/getitem.ani` | 是 | binary | 1 | 200ms | false |
| `sample/charactersample.chr` | `[swordman]` | `BodyGetItem.ani` | `sample/bodygetitem.ani` | **否** | — | — | — | — |

- 帧内容（`ani.json` 复核）：以鬼剑士为例，`getitem.ani` 仅 1 帧 `spriteIndex=158`、`posX=-232,posY=-333`、`delayMs=200`、`damageBox=[-17,-5,0,30,10,60]`；神枪手 `spriteIndex=128`、`posX=-248,posY=-375`、`delayMs=200`；法师 2 帧 `spriteIndex=53/54`、`delayMs=50/150`、`posX=-248,posY=-378`；牧师 `spriteIndex=163`、`delayMs=150`；盗贼同为 1 帧 150ms。**非循环**（一次性播放），`loop=false`、`shadow` 默认 true。
- **`pickup` 命名动作的 `.ani` 为 0 个**（搜索 `*pick*` 命中的 100 个全部是技能特效 `chargecrashex/pick.ani` 等，与拾取无关）。因此「拾取动作」= 播放 `GetItem.ani`（按角色身体图层/装备图层合成），**不要**去找 `pickup.ani`。
- 渲染方法：`GetItem.ani` 的图像模板为各角色身体图（如 `Character/Swordman/Equipment/Avatar/skin/sm_body%04d.img` 的 `spriteIndex` 帧），与 `.chr` 的 `[body image path]` 同一套图层——web 的 `catalog.drawAniAt` 或纸娃娃层 `drawAni`（`pvfCatalog.ts:1984-2000` 的 `layer.anis[stem]`）可直接复用；动作名取 `.chr` 的 `getitem motion`，**不可写死路径**（女枪/男格斗的 AT 目录与男职业不同）。

### 2.2 拾取时序与协议（服务端权威）

- 请求：`1:46 GET_ITEM`（`a12Client.ts:748-758` 发送 `u16 objId + 8 零字节 + i16 x + i16 y + 2 零字节`；服务端 `drops.js:1019-1025` 读 `u16 objId`、`seek(10)` 后 `i16 x/i16 y`）。objId 找不到时服务端在 `80px` 内找最近掉落兜底。
- 成功（`drops.js:1061-1115 grant`）：
  1. 金币入账 / 物品入背包；
  2. 发 **`0:39 GET_ITEM`**（`dungeon.N.GET_ITEM`）：`u16 drop.obj + u16 actor`，金币再跟 `u8 1 + u32 count + u8 0`（后 3 组 `u8 0 + u32 0` 占位），物品跟 `u8 0×4 + u16 actor + u16 row.slot + u8 0`，**末尾补 `u32 0`**（注释：防客户端下溢）。`a12Client.ts:1551-1557` 解析 `objId, actorId, isGold, goldAmt`。
  3. 物品再发 `0:14 UPDATE_ITEM_LIST`（背包增量）。
  4. 回 `1:46 {1}`。
- 失败：
  - 背包满：回 `1:46 {0, 4}`（`drops.js:1078-1084`，注释：C# 仅处理 case 4，原 3 无响应），**保留地面掉落**。
  - objId 无效/无掉落：回 `1:46 {1}`（`drops.js:1046-1048`，视为已处理，不删掉落）。
- 组队：队长判定，`grantPickup` 在队员线程执行，`0:39` 通过 `relayExcept`/`followers` 广播给队友（`drops.js:1103-1111`）。

### 2.3 Web 现状（精确到行）

| 位置 | 现状 | 与 PC 数据的差距 |
| --- | --- | --- |
| `dungeonEngine.ts:5738-5744`、`6031-6084 renderGroundDrop` | 掉落物按 `y` 排序绘制：`[field image]` 帧（缺省 `item/fieldimage.img #30` 宝箱）+ 深青药丸标签；金币 `#25/#27/#26` 按数量档 | 贴图/标签是静态的；无拾取动作、无走入/飞向角色、无缩小消失、无拾取进度 |
| `main.ts:3411-3418`（点击 `dg:pickup:<objId>`） | 命中后置 `drop.pickedSent=true` 立即 `sendGetItem`，**先置位后发** | 若 `1:46` 回 `{0,4}` 背包满，`pickedSent` 无法复位（`onGetItemResult` 未接线，`main.ts` 中 0 次），`findNearestItemDrop`（`dungeonEngine.ts:2086-2098`）与 X 键拾取（`:1948-1951`）都跳过 `pickedSent` 的掉落——**掉落物在客户端「隐身」且无任何提示** |
| `dungeonEngine.ts:1772-1786`（金币自动拾取 ≤44px） | 同样先 `pickedSent=true` 再发 | 同上；且金币被服务端视为成功回 `1:46 {1}` 后才有 `0:39`，无失败分支 |
| `dungeonEngine.ts:1946-1951`（X 键拾取 54px） | `findNearestItemDrop(54)` → 直接发 | 无动作；未用 `getitem motion` |
| `a12Client.ts:1551-1557` → `dungeonEngine.ts:1574-1599 onItemPickedUpPacket` | 收到 `0:39` 删除掉落、原坐标冒飘字（金币 `+N 金币`；物品 `获得 [名]`） | **没有按 `actorId` 找角色播 `GetItem.ani`**；飘字是自绘而非 PVF 资源；无飞入/消失过渡（直接 splice） |
| `main.ts:1542-1543` | `onItemPickedUp: (objId, _actorId, isGold, goldAmount) => this.dungeon.onItemPickedUpPacket(objId, isGold, goldAmount)` | **`_actorId` 被丢弃**——这是 0:39 里唯一定位「谁拾取的」字段 |
| `main.ts` 全文件 | `onGetItemResult` 出现 **0 次**（`protocol/callbacks.ts:261` 定义了但未挂） | `1:46 {0,4}` 背包满失败无提示、无回落 |

### 2.4 可落地的数据与建议（不改产品代码，仅数据依据）

1. **动作**：角色 `.chr` 解析时同时取 `[getitem motion]`（`pvfCatalog.ts:801-820` 的 `.chr` 逐行解析处可扩展），按 `.chr` 目录解析为 `.ani` 路径（AT 角色为 `atanimation/getitem.ani`）；收到 `0:39` 且 `actorId === selfActorId` 时播放一次 `GetItem.ani`（时长按 `ani.totalMs`，150/200ms，非循环），世界坐标与角色当前 `selfX/selfY` 对齐；其他玩家（`actorId !== self`）可用同法在 peer 位置播放（若 peer 数据可定位）。
2. **掉落物表现**：保留现有 `renderGroundDrop` 静态帧（PVF 数据正确：`[field image]` 30281 个物品、`fieldimage.img` 38 帧）。如需「飞向角色/消失」，PVF 没有专门的拾取 VFX 动作可引用；可在 `0:39` 时对 `d` 做 120–200ms 收拢/淡出（纯 UI 过渡，需标注非 PVF 事实）。
3. **提示**：`0:39` 的飘字已有；`1:46 {0,4}` 应提示「背包已满」（服务端 `drops.js:1079` 注释：DNF.exe `sub_423BC0` 仅处理 case 4，Args 25），并**在失败时清除 `pickedSent` 让掉落物重新可拾取**。
4. **时序**：`pickedSent` 建议改为「发送中」状态，收到 `1:46` 成功/失败后再终态；或在 `onGetItemResult(false, 4)` 时把对应 objId 的 `pickedSent` 复位。

## 3. 掉落物表现资源：`fieldimage.img` 与 `[field image]`

- `[field image]` 出现在 `.equ` 25,924 个、`.stk` 4,357 个（合计 30,281 个物品）。语法 ``[field image] `Item/FieldImage.img` 帧号``（相对 PVF 的 `sprite/` 根）。Top 帧分布（`probe-result.json` 的 `fieldImage.topFrames`）：`item/fieldimage.img #28` ×5,770、`#5` ×1,612、`#6` ×1,592、`#7` ×1,585、`#0..#4` 各约 480、`item/field_equip.img #0..#5` 各约 500–576。
- `fieldimage.img` 位于 `ImagePacks2/sprite_item.NPK` → 条目 `sprite/item/fieldimage.img`（偏移 6,086，大小 10,977 字节，Neople Img File v2，38 帧），帧尺寸（`w×h`，格式 14=ARGB1555、16=ARGB8888）：
  - `#0` 29×20、`#1` 29×23、`#2` 21×19、`#3` 18×13、`#4` 24×24、`#5` 11×15、`#6` 17×18、`#7` 11×9、`#8` 56×21、`#9` 48×19、`#10` 53×25(i10)、`#11` 59×18、`#12` 66×18、`#13` 96×25(i10)、`#14` 23×16、`#15` 25×15、`#16` 25×19、`#17` 34×27(i10)、`#18` 37×19、`#19` 26×9、`#20` 15×21、`#21` 33×22、`#22` 42×35、`#23` 33×23、`#24` 22×21、`#25` 20×18、`#26` 10×7、`#27` 27×18、`#28` 26×17、`#29` 25×18、**`#30` 24×20**、`#31` 31×18、`#32` 36×25、`#33` 39×42、`#34` 31×22、`#35` 38×14、`#36` 23×22、`#37` 34×33（除 `#10/#13/#17/#33` 为格式 16=ARGB8888 外均格式 14=ARGB1555）。
- web 默认 `#30` 宝箱（24×20）、金币 `#25/#27/#26` 与数据一致；金币帧按数量取档（≥200→25，≥30→27，否则 26）是 web 自定映射，PVF 并未规定金币帧号（金币掉落 `itemId===0` 由服务端 `isGoldItem` 判定）。`field_equip.img` 也被 576+ 物品参考，web 的 `fieldIcon` 已读 `[field image]`（`pvfTooltip.ts:648`）。

## 4. 传送门 / 门（⑤）数据全貌与差异

### 4.1 `[portal]` 不存在，真实字段是 `[town movable area]`

- 对 2,111 张 `.map` 全量扫描：`[portal]` 标签 **0 张**；`[portal `（带参数）也 **0 张**。对 `.twn/.dgn/.etc/.txt/.str/.key/.lst` 的搜索同样 0。
- `.map` 全量节标题（按文件数，`probe-result.json` 的 `mapTags.tags`）：`[tile]` 2111、`[pvp start area]` 2110、`[pathgate pos]` 2053、`[sound]` 2042、`[greed]` 1966、`[monster]` 1960、`[dungeon]` 1895、`[animation]` 1890、`[passive object]` 1866、`[background animation]` 1701、`[monster specific ai]` 1652、`[event monster position]` 1414、`[special passive object]` 1170、`[extended tile]` 484、`[npc]` 325（323 文件）、`[ai character]` 131、`[pvp practice start area]` 125、**`[town movable area]` 纯标签行 56 段/56 文件**（另 `sample/mapsample.map` 为 `[town movable area]\t// 注释`，按前缀匹配 57 文件；`townMovable.rows=149` 含其 2 行）、`[virtual movable area]` 56、`[monster condition]` 27、`[monster spawn pos]` 21、**`[guild agit entrance info]` 11**、`[monster team]` 8、`[show dust]` 6、`[blood phase time]` 6、`[attacked monster info]` 5、`[item]` 1、`[chaos *]` 8 个…（完整表见 JSON）。
- `[town movable area]` 行格式经 149 行 100% 验证为 **6 个整数**：`x y w h targetVillage targetArea`。样本（`map/hendonmyre/hendon.map`）：

  ```
  [town movable area]
  1 230 19 195 2 6      // 左边缘竖门 → 城镇2 区域6
  285 161 107 21 2 2    // 顶部横门 → 城镇2 区域2
  839 454 100 40 2 1    // 底部横门 → 城镇2 区域1
  1863 180 96 14 2 4
  2220 232 19 193 3 0   // 右边缘竖门 → 城镇3 区域0（西海岸）
  [/town movable area]
  ```

- 目标分布（149 行：正式城镇图 147 行 + `sample/mapsample.map` 2 行）：`(-1,-1)` 20 行（地下城入口，触发 `sendStartGame` 打开副本地图选择）、`(-2,-2)` 20 行（公会大厅入口/内部出口）、正数 `(town, area)` 109 行（含 sample 2 行；正式 107 行）；正数目标全部能在 `.twn [area]` 解析到区域类型（含 sample 统计）：`normal` 76、`gate` 8、`dungeon gate` 23、`safe zone against a/b` 各 1（`warfare.twn`）；排除 sample 2 行（`(1,1)` gate、`(1,2)` dungeon gate）后正式 107 行 = normal 76 / gate 7 / dungeon gate 22 / safe zone 各 1。**无悬空目标**（`unresolvedPositiveTargets=[]`）。
- `[guild agit entrance info]`：11 行，其中 8 行与同图 `[town movable area]` 的 `(x,y,w,h,-2,-2)` 重复，仅 3 行独有——`map/guildagit/guildagit_b.map`、`guildagit_s.map`、`guildagit_h0.map` 各一行 `30 229 30 40 8 0`（指向城镇8 区域0，即公会大厅回主厅）。web 把两者合并并用 `(x,y,tv,ta)` 去重（`pvfCatalog.ts:1316-1319`），因此**会多收录这 3 行**（它们不是 `[town movable area]` 语义的「门」，而是公会内部返回点；但目标 (8,0) 是合法区域）。
- `[pathgate pos]`：2,053 张 `.map` 出现（副本地图为主）；57 个含 `[town movable area]` 的图中只有 **1 张** `sample/mapsample.map` 出现（其余 2,052 为副本/战场图）。格式为 4 对坐标 `Left, Right, Up, Down`（如 `map/sunderlandpoison/b801.map`：`12 245 / 1555 237 / 784 144 / 784 348`）。**它是副本/大地图 pathgate 的进入站位，不是城镇门**；web `pvfCatalog.ts:1271-1275` 只收前 4 对，`dungeonEngine.ts:1185,5291` 消费。城镇切换不使用它。
- `[greed]`：1,966 张 `.map` 出现（副本图为主），其中仅 1 张同时含 `[town movable area]`（`sample/mapsample.map`）。格式是反引号包裹的字符网格（如 `` `FF FF` ``，每格 2 字符），语义为副本房间「门掩码」（A..P→0..15 的 4-bit 门位：1=右/2=上/4=左/8=下；web `data-pvf/greedGrid.ts` 已标 provisional）。**与城镇传送门无关**。

### 4.2 城镇门的「外观」在 `[animation]`，不是 portal 图

城镇地图（57 张）`[animation]` 的层统计：`normal` 280、`closeback` 208、`bottom` 107、`close` 39、`middleback` 5、`distantback` 2。与门相关的动画（按出现次数）：

| 动画 | 层 | 出现次数 | 说明 |
| --- | --- | ---: | --- |
| `Animation/GatePillar.ani` | `[close]` | 16 | 门柱（前景遮挡层） |
| `Animation/GatePillarLight.ani` | `[close]` | 16 | 门柱光效 |
| `Animation/GateLight1.ani` | `[normal]` | 8 | 门光（`469 -119 0` 等坐标） |
| `Animation/GateBack.ani` | `[closeback]` | 8 | 门背景（`0 0 0`） |
| `Animation/GateOutLight.ani` | `[closeback]` | 8 | 门外光 |
| `Animation/Gate03.ani` | `[normal]` | 4 | 城镇内城门（`894 480 0`） |
| `Animation/Gate04.ani` | `[closeback]` | 2 | （`376 165 0`） |
| `Animation/Gate00/01/02.ani` | `closeback/normal/bottom` | 2/3/2 | 其他城镇门 |
| `Animation/StormBattleGate*-*.ani`、`HeavenBattleGate*.ani` | `normal` | 4/3 | 势力战/天界战场门 |
| `Animation/D_Gate.ani`、`D_GateEdge.ani`、`D_GateLight.ani` | `bottom` | 2 | 地下城入口门 |
| `Animation/UDGate.ani` | `close` | 2 | — |

29 张城镇地图含门动画；`gate_*.map`（每张城镇的「赛丽亚房间」门厅）各有 7 条门动画：`GatePillar.ani [close]`、`GatePillarLight.ani [close]`、`GateLight1.ani [normal]`、`GateBack.ani [closeback]`、`GateOutLight.ani [closeback]` 等（`gate_hendon.map`/`gate.map` 实测）。**这些 `.ani` 的坐标全是 0/固定值**（`GatePillar` 在 0,0 全屏；`GateLight1` 在 469,-119），与 `[town movable area]` 的门矩形无坐标绑定——PC 的「门」是整张门厅场景图 + 门柱/光效动画，门矩形只是可行走区域边界处的触发条。

### 4.3 `.twn`（城镇定义）全量

11 个 `.twn` 共 66 个 `[area]`：`town.lst` 引用 9 个城镇（54 个区域：elvengard 4、hendonmyre 10、westcoast 11、alfhlyra 5、stormpass 4、gent 5、warfare 6、guildagit 5、lufthafen 4）+ 未引用副本 `town/hendonmyre.jpn.twn`（10 个）+ `sample/townsample.twn`（2 个）。`town.lst` 编号→文件：1 `town/elvengard.twn`、2 `town/hendonmyre.twn`、3 `town/westcoast.twn`、4 `town/alfhlyra.twn`、5 `town/stormpass.twn`、6 `town/gent.twn`、7 `town/warfare.twn`、8 `town/guildagit.twn`、9 `town/lufthafen.twn`。区域类型计数（11 文件 66 区域）：`normal` 30、`dungeon gate` 24、`gate` 10、`safe zone against a/b` 各 1。

`[area]` 结构（逐行）：区域号 → `` `地图路径` `` → `` `[minimap rect]` `` 4 个数（**起点 x,y 与终点 x,y**，注释「시작점(x, y) 끝점(x, y)」）→ `` `[normal]` ``/`` `[gate]` ``/`` `[dungeon gate]` ``/`` `[pub]` ``/`` `[fishing place]` `` 等区域类型 → 类型参数行：

- `[gate]`（赛丽亚房间）：**全部 9 个城镇的出生点都是 `474 234`**（`hendonmyre` 区域 5、`elvengard` 区域 1、`westcoast`、`alfhlyra`、`stormpass`、`gent`、`guildagit`、`lufthafen` 等）；`[gate]` 后面跟 `474 234` 两数。
- `[dungeon gate]`：后跟一个整数 = 世界地图 id（`hendonmyre` 区域 4→`8`（酒馆）、6→`2`（格兰之森）、7→`14`、9→`7`；`stormpass` 区域 2/3→`6`；`hendonmyre` 区域 6/7 对应 `D_Hendon.map`/`D_Hendon2.map` 等）。
- `[minimap rect]` 示例（`hendonmyre`）：区域 0 `175 201 325 230`、区域 1 `209 245 363 270`、区域 2 `218 155 295 183`、区域 3 `255 101 292 123`、区域 4（酒馆 dungeon gate）`320 167 358 187`、区域 5（gate）`258 149 271 157` 等。
- `[normal]`/`[pub]`/`[fishing place]`/`[safe zone against a/b]` 无参数行（`safe zone` 是 `warfare.twn` 的势力战安全区）。

### 4.4 Web 当前实现对照

| 环节 | Web 位置 | 现状 | 与 PVF 数据差异 |
| --- | --- | --- | --- |
| 解析 `[town movable area]` | `pvfCatalog.ts:1313-1329` | 6 整数 → `MapPortal{x,y,w,h,targetVillage,targetArea}`；与 `[guild agit entrance info]` 合并，按 `(x,y,tv,ta)` 去重 | **数据解析正确**（147 行 + sample 2 行 + guild-only 3 行全部读到）；仅多收 3 行 guild-only（§4.1） |
| 解析 `.twn [area]` | `pvfCatalog.ts:859-956` | 区域号/地图路径/类型/`[minimap rect]`/`[gate]` 出生点/`[dungeon gate]` worldmapId 均读；`gateAreaId/gateX/gateY` 取 `[gate]` 区域 | 正确；`minimapRect` 仅存字段（`pvfCatalog.ts:25,889`），**全项目无消费**（`rg minimapRect` 仅 3 处：接口/赋值/声明）——N 键城镇地图用 `region/minimap/*.mm` 的世界坐标（`pvfCatalog.ts:2266-2353`），不用 `minimapRect` |
| 门触发判定 | `main.ts:2319-2327` | `selfX∈[p.x,p.x+p.w]` 且 `selfY∈[p.y-6, p.y+p.h+6]` | 矩形交集对 149 行（正式 147 + sample 2）与 `[virtual movable area]` **全部可达**（`portalReach.triggerReachable=149/149`，含 `y±6`）；但 `y±6` 是自定容差，PVF 无依据 |
| 门指示条/文案 | `main.ts:4024-4057` | 每个门画 8px 高蓝/金脉冲条（宽 `min(72,w*0.8)`），玩家距门中心 `<170` 显示 `→ 目标名`（`getPortalTargetLabel` 自造中文名，`main.ts:4222-4237`） | **PVF 中无此元素**：PC 门外观是 `[animation]` 的门柱/光效动画（§4.2），没有脉冲条与浮动目标名。这是「传送门和 PC 不一致」的最直接来源之一 |
| 切图落点 | `pvfCatalog.ts:1665-1713 computePortalSpawn` | 找目标地图中 `targetVillage/targetArea` 回指源 `(v,a)` 的门：横向门（`w>h*1.4`）在 `y+h+26` 与 `y-26` 中取 `clampToWalkable` 更近者；纵向门取左门 `x+w+38`（朝右 5）或右门 `x-38`（朝左 3）再 `clampToWalkable`；无互向门→`[gate]` 出生点或首个 `walkRects` 中点，兜底 `474,234` | **非 PVF/C# 公式**：PVF 只给门矩形；Java 端 `TownCatalog.computeReturn`（C# `ComputeDungeonReturnFromMap`）算法是 `portalMid=(px+pw/2)`，`portalMid>=midX ? px-75 : px+pw+75`、`ry=py+ph/2`，再夹取到 `[minX+40,maxX-40]`/`[minY+20,maxY-20]`（`midX=(minX+maxX)/2`、walk 包围盒）；web 的 ±26/±38 与「横向门上下跳 26px」无出处 |
| 互向门一致性 | `computePortalSpawn` 依赖回指门 | 正数目标边 109 条（正式 107）中 **9 条无互向门**（正式 7 条，`portalReach.positiveEdgesWithoutReciprocal`）：`map/church/church.map`(→2,1)、`map/guildagit/gate_guildagit.map`(8,4 → 2,2)、`map/hendonmyre/jap_replace/hendon.map` 5 条（该图不在城镇表内）、`sample/mapsample.map` 2 条 | 对 `gate_guildagit.map`（城镇8 区域4）实际会命中 web 特判 `main.ts:1818-1825`（回进入前城镇）；`jap_replace`/`sample` 是替换/样例图，非正常路径；`church.map` 的 `src` 为 None（church 未在 `.twn` 登记 → 该门只在调试/特殊入口可达） |
| `-1,-1`（地下城入口） | `main.ts:1792-1809` | 把角色往地图中线内侧推 22px、`cooldown=45`，`sendStartGame` 打开选择界面 | 与 PVF 数据一致（`(-1,-1)` 20 行覆盖 20 个地下城入口区）；是否应推 22px 无 PVF 依据 |
| `-2,-2`（公会） | `main.ts:1811-1825` | `sendChangeArea` 到城镇8 区域4（`gate_guildagit.map`），退出时回进入前城镇 | 城镇8 区域4 在 `guildagit.twn` 中为 `gate` 类型（赛丽亚房间式）且公会各图有 `-2,-2` 行；方向一致；「回进入前城镇」为 web 自定（PVF 的 `[town movable area]` 只给 `(2,2)` 等回指） |
| 城镇门厅 `[gate]` 出生 | `main.ts:943`、`pvfCatalog.ts:1705-1707` | 进 `.twn [gate]` 区域用 `gateX/gateY` | 与 PVF 一致（全为 474 234） |

### 4.5 位置/尺寸/外观/触发/落点差异清单（可对照修法）

1. **外观**：删除/默认关闭 `main.ts:4024-4057` 的脉冲条与 `→ 目标名` 浮动文案（PC 无此 UI；门厅的 `GatePillar.ani`/`GatePillarLight.ani` `[close]` 层与 `GateBack.ani`/`GateOutLight.ani` `[closeback]` 已由 `main.ts:4017-4021,4151-4155` 正常绘制，`pvfCatalog.ts:1234-1257` 解析也正确）。若保留提示，应改为可配置的「辅助标记」并默认关。
2. **门位置/尺寸**：直接采用 `[town movable area]` 的 `x y w h`（web 已如此）；去掉 `y±6` 自定容差或改为 profile 配置（PVF 未给容差）。
3. **门归属**：`[guild agit entrance info]` 的 3 行 guild-only（`30 229 30 40 8 0`）不应进入 `portals`，或单独作为「公会内部返回点」处理；`[town movable area]` 的正式 147 行（+sample 2 行）才是门。
4. **切图落点**：用 Java `TownCatalog.computeReturn`（C# 原算法）替代 `computePortalSpawn` 的 ±26/±38：对当前图（源图）找 `(-1,-1)` 门与 `[virtual movable area]` 包围盒算「地下城返回点」；对城镇互切，目标图内回指门的落点应按 C# 的 `portalMid>=midX ? px-75 : px+pw+75, ry=py+ph/2` 再夹取到 walk 包围盒内（这是服务端/客户端返回点公式，不是「门外 38px」）。
5. **方向**：web 对纵向门「左门朝右(5)/右门朝左(3)」的规则在 C# 公式里不存在（C# 只算坐标）；朝向应由角色进入方向/目标门在目标图中的位置决定，或保持现状并标 provisional。
6. **地下城入口/公会**：`(-1,-1)`/`(-2,-2)` 处理与数据一致；可按 `[dungeon gate]` 区域的世界地图 id（`.twn` 参数，如 8/2/14/7/6）校验 `openDungeonSelect` 的 `worldmapId`，避免打开错误的区域地图（web 目前用 `areaDef?.worldmapId`，已从 `.twn` 读取，正确）。
7. **`.twn [minimap rect]`**：4 个数是「起点 x,y 终点 x,y」的像素矩形；如需 N 键地图标注门/区域，可按此映射（当前未用，非缺陷但属可对齐项）。

## 5. 提示资源（⑥）数据与缺口

### 5.1 PVF 中的提示/文案资源

- **`.str` 字符串表**：共 52 个文件，按语言分 `chn`/`kor`/`jpn`；`string.lst` 定义 21 张中文表编号（`0 Character`、`1 Common`、`2 Dungeon`、`3 equipment`、`4 Etc`、`5 ItemShop`、`6 Map`、`7 Monster`、`8 Npc`、`9 PassiveObject`、`10 Pet`、`11 Quest`、`12 Skill`、`13 stackable`、`14 Town`、`15 WorldMap`、`16 Creature`、`17 AICharacter`、`18 Quest/EpicQuest`、`19 Region`、`20 UI`）。`*.str` 是 `key>value` 行（`>` 前键、后为文本），`//` 注释；web `pvfWorker.ts:855-865` 按同样规则解析，并在 `preloadCoreStringTables`（`:813-853`）预载 `town/map/npc/etc/ui/char/region/worldmap/equipment/stackable` 相关表，其他按 `<n::key>` 懒加载（`:878-894`）。
- 各表条目数（`probe-result.json` 的 `strTables.counts`）：`etc/etc.chn.str` 1,737、`skill/skill.chn.str` 5,149、`npc/npc.chn.str` 2,127、`dungeon/dungeon.chn.str` 313、`monster/monster.chn.str` 2,299、`ui/ui.chn.str` 62、`map/map.chn.str` 5、`town/town.chn.str` 9（`common/common.chn.str` 仅 38 字节无 `>` 条目；条目最多的是 `equipment/equipment.chn.str` 109,300、`stackable/stackable.chn.str` 26,753、`quest/quest.chn.str` 10,491）。
- **`etc/etc.chn.str` 的提示类前缀**（`etcChnPrefixes`）：`tutorial*` 259、`channel_info_cname` 233、`guide_*` 184（含 `guide_text_*` 103、`guide_title_*` 61）、`game_server_msg_*` 153、`chn_game_server_msg_*` 83、`etcparameter_prohibited_name` 79、`pvp_combo_name` 71、`event_msg_*` 64、`dtower_*` 90、`pvp_apc_job/name` 32、`nexon_pcroom_msg` 27、`dungeonGuideTip` 23、`dialog_*`、`tutorialtip_*` 等。样例：
  - `game_server_msg_133` = 「活动相关，后续确认))物品栏空间不足！\n参加准时活动时，请预留足够的空间以避免损失！」（**背包空间不足提示的 PVF 原文**；`chn_game_server_msg_*` 为达标/转职等祝贺广播；`game_server_msg_01..06` 为活动/服务器广播类）。
  - `guide_text_0..102` 新手教程图文；`guide_title_0..60` 栏目名；`tutorial_say_0..51` 赛丽亚教学对话；`tutorial_pvptext_*` 决斗场教学。
- **`.etc` 提示/消息资源**（`etc/` 共 137 个 `.etc`）：`etc/tutorialtip.etc`（`[no]`/`[priority]`/`[level]`/`[title]<4::tutorialtip_title_N>`/`[content]`/`[image]` 图文提示 100+ 条）、`etc/pvptip.etc`（`<4::pvp_tip1..12>`）、`etc/chn_timesystemmessage.etc`（`[system message time]` 行：`序号 星期(`MON`..) 时刻(`HH:MM`) 偏移秒 文案(`...`，含 `%d/%s` 占位) 音效`——定时系统广播）、`etc/chn_eventmessage.etc`（`[event message]`：序号 R G B 起始文案 结束文案）、`etc/invalidname.etc`（非法角色名字符表）、`etc/slangname.etc`/`slanglist.etc`（敏感词）、`etc/chatsystem.etc`（聊天窗口分栏与消息类型 0..7 映射：0 公告、1  whispers、2 组队、3 区域、4 频道、5 PVP、6 公会、7 好友）、`etc/etcparameter.etc`、`etc/serverparameter.etc`、`etc/deathtowerdialog.etc` 等。
- `ui/ui.chn.str` 仅区域名 (`zone_name_*`/`dungeon_name_zone_*`)，不承担系统提示。

### 5.2 服务端会下发哪些提示（协议与脚本）

- **`0:12 CHAT`（系统/公告/喇叭/聊天）**：`a12Client.ts:1293-1308` 解析 `u8 type + u16 actorId + [u8 服务器组?] + u32 长度 + GBK 文本`，`main.ts:1667-1681` 分类：
  - `type===6` 或 `actorId===0` → `pushSystemMsg(text)`（系统栏，金字）；
  - `type===3` 或 `7` → 喇叭栏（`box:'horn'`，金色 `sender : text`）；
  - 其他（`2` 组队 → tab 1；其余 `0/1/4/5`）→ 聊天栏 `sender : text`。
  - 服务端下发点（`rg 'S2C\.CHAT|noticeBody'`）：`lib/gm.js:204` `broadcast`（Dashboard 全服公告，`noticeBody`=`u8 0 + u16 0 + u8 1 + GBK 长度串`，即 `type=0, actorId=0, 服务器组=1` → web 走系统栏）、`lib/gmcmd.js:14`（`!gm` 文本命令回执，同样 `noticeBody`）、`lib/dungeon.js:1263-1265`（**深渊派对门票不足**：`gm.noticeBody('玩家[名]缺少[物品]N个，无法进入深渊派对。')` 发给玩家与队友，同时 `1:15` 失败回包 `{0, 27, 1, u16 slot}`）、`channel/1_17_CHAT.js:30-37`（玩家聊天回显/按区域广播）、`lib/pvp.js:678-689`（PVP 房聊天）。**0:12 是通用文本通道，不需要新协议即可把 PVF 文案发到 web 聊天栏/系统栏。**
- **协议失败回包（web 已解析/未接线）**：

  | 回包 | 失败载荷 | 服务端位置 | web 状态 |
  | --- | --- | --- | --- |
  | `1:46 GET_ITEM` | `{0, 4}` 背包满（保留地面掉落） | `drops.js:1078-1084` | `a12Client.ts:1044-1047` 已回调 `onGetItemResult(ok, err)`；**`main.ts` 无此回调 → 无提示、`pickedSent` 不复位** |
  | `1:48 MOVE_MAP` | `{0, 19}` 不相邻/不存在 | `1_48_MOVE_MAP.js` 描述、`a12Client.ts:1048-1051` | `onMoveMapResult` **未接线**（`main.ts` 0 次）→ 无提示 |
  | `1:47 USE_STACKABLE` | `{0, 19, space}`（城镇/副本限制、冷却、等级等规则失败） | `1_47_USE_STACKABLE.js`、`consumable.use` | `main.ts:1128` 有静态文案「该消耗品只能在地下城中使用或处于冷却中」但未用服务端错误码；`onStackableUsed` 失败仅 toast 通用句 |
  | `1:16 SELECT_DUNGEON`（疲劳不足时另补发 `1:15`） | `{0, 0x16}` 疲劳不足（`dungeon.js:397,481,1222-1223`，并补发 `1:15 {0,0x16,座位}`）；`{0, 0x08}` 条件不符；深渊门票不足 `{0,27,1,u16 slot}` + `0:12` 系统消息（`:1260-1269`） | `1_16_SELECT_DUNGEON.js`、`lib/dungeon.js` | `a12Client.ts:885-893` 解析 1:15/1:16（1:15 `code===0x16` 也触发 `onDungeonEntered(false,0x16)`）；`main.ts:1503-1511` 显示「进入地下城失败 (错误码 22/8)」——**错误码直出而非 PVF 文案**；`1:15` 正常 `{0,0x15}` 为安全空分支（不提示） |
  | `1:44 USE_COIN` | `{0, 2}` 无复活币 / `{0, 19}` 未死亡或不在副本 | `1_44_USE_COIN.js` | `main.ts:1563-1565` 有 toast「复活币不足或无法复活」 |
  | `1:21 BUY_ITEM` / `1:24 SELL_ITEM` / `1:27 COMPOUND` / `1:50 DROP_ITEM` | `1:27` 失败 `{0, 17 / 10 / 4}`；`1:50` 失败 `{0, 0}`；`1:21`/`1:24` 失败为 `{0, err}` | 各自 `channel/1_*.js` | `main.ts:1314` 等有通用「失败 (错误码 N，请检查金币或背包空间)」；未按错误码映射 |
  | `1:17 CHAT` | 回 `{1}`；文本过滤/长度失败静默 | `1_17_CHAT.js` | 正常 |
  | 组队/交易/商城/拍卖等 | 各错误码 | 各 `lib/*.js` | 多数只有通用 toast |

- **服务端会主动发、但 web 未显示的系统通知（例子）**：深渊门票不足的 `0:12`（web 已能显示系统栏——前提是 `type=0, actorId=0` 被正确解析）；`gm.broadcast` 全服公告（web 可显示）；`chn_game_server_msg_*`/`game_server_msg_*` 这类 PVF 文本**服务端脚本未直接引用**（`rg game_server_msg scripts-ch12` 0 命中），属于客户端本地提示资源，web 当前完全没有读取 `etc/etc.chn.str` 的 `guide_*`/`tutorial*`/`game_server_msg_*`（`pvfWorker` 只按 `<n::key>` 解析；`etc.chn.str` 表 4 会被预载但只为引用服务）。

### 5.3 建议的「缺失提示」清单（按数据依据）

| 优先级 | 提示 | PVF/协议依据 | 建议来源 |
| --- | --- | --- | --- |
| P0 | 拾取失败「背包已满」且掉落物保留可再拾 | `drops.js:1078-1084` 回 `1:46 {0,4}`；`etc/etc.chn.str` `game_server_msg_133` 有「物品栏空间不足！」 | 接 `onGetItemResult`；失败时 `pickedSent=false`；文案优先取 `game_server_msg_133` 或 profile 覆盖 |
| P0 | 换房失败（不相邻/不存在） | `1_48_MOVE_MAP.js` `{0,19}` | 接 `onMoveMapResult`，toast/系统栏提示 |
| P0 | 深渊派对门票不足 | `dungeon.js:1263-1265` 已下发 `0:12` 系统消息 | 确认 `0:12` 解析（`u8 type=0 + u16 actor=0 + u8 组 + u32 len + GBK`）在 `a12Client.ts:1297-1306` 的 `maybeLenDirect` 分支中把 `0x01` 组字节跳过；当前若把组字节当长度会错位——需以实测验证 |
| P1 | 疲劳不足进副本 | `1:16 {0,0x16}` 并补发 `1:15 {0,0x16,座位}` | 用 `dungeon.chn.str`/`etc` 的疲劳文案或 profile 文案替换「错误码 22」直出 |
| P1 | 技能冷却/MP 不足（本地） | `combat-skill-damage.md` SKILL-04；PVF `skill.chn.str` 无对应冷却提示文本，属客户端 UI 文案 | 保留本地文案，允许 profile 配置 |
| P1 | 教程/引导提示（`tutorialtip.etc` + `etc.chn.str` `tutorialtip_*`/`guide_text_*`） | `etc/tutorialtip.etc` 图文提示、`guide_text_0..102` | 按 `[no]/[priority]/[level]` 展示；web 当前无 |
| P2 | 定时/活动系统广播（`chn_timesystemmessage.etc`、`chn_eventmessage.etc`） | 时间表 + 起止文案 | 客户端本地调度；服务端只做 `0:12` 公告 |
| P2 | PVP 提示（`pvptip.etc` `<4::pvp_tipN>`） | `etc/pvptip.etc` | PVP 面板显示 |

> 结论：PVF 里**没有**一套统一的「ErrorCode→提示文本」表；错误提示要么来自服务端 `0:12` 文本，要么由客户端按协议错误码 + 本地 `.str`/`.etc` 文案映射。web 缺的主要不是文案数据（`.str`/`.etc` 已可读），而是**失败回包接线**（`1:46`/`1:48`/`1:47`/`1:15` 等）与**PVF 文案资源的消费**。

## 6. 复现与核对清单

- 复现：文首命令；`docs/verify/t96/probe-result.json` 为完整结果（61,159 字节）。
- 已核对项与结论：
  - `[portal]` 0 张（2,111 张 `.map` + `.twn/.dgn/.etc/.txt/.str/.key/.lst`）；`[town movable area]` 149 行/57 文件全部 6 列；`[guild agit entrance info]` 11 行（8 重复、3 独有）；`[pathgate pos]` 城镇图仅 1 张；`[greed]` 城镇图仅 1 张。
  - 149 个门触发区（正式 147 + sample 2，含 web `y±6`）全部与 `[virtual movable area]` 相交（0 不可达）；正数目标边 109 条（正式 107）中 9 条无回指门：正式 7 条（`church.map` 1 条未在 `.twn` 登记、`gate_guildagit.map` 1 条走 web 特判、`jap_replace` 5 条）+ `sample` 2 条。
  - 9 个 `.chr` 的 `[getitem motion]` 路径全部解析；8 个存在（1 个 `sample` 缺 `BodyGetItem.ani`）；`GetItem.ani` 共 9 个文件（含 AT 目录），1–2 帧，150–200ms，`loop=false`；`pickup` 命名 `.ani` 0 个。
  - `[field image]` 30,281 个物品；`fieldimage.img` 38 帧（`#30` 24×20）；Top 帧 `#28` 5,770 次。
  - `.str` 52 个；`etc.chn.str` 的 `game_server_msg_*` 153 / `chn_game_server_msg_*` 83 / `guide_text_*` 103 / `guide_title_*` 61 / `event_msg_*` 64 / `tutorial_say_*` 52。
  - 服务端 `0:12` 下发点 5 处（gm.broadcast、gmcmd、dungeon.js 深渊、1:17、pvp.js）；`1:46` 失败 `{0,4}`、`1:48` 失败 `{0,19}`、`1:15` `{0,0x16}` 等。
- Web 关键行号（只读核对，未改动）：`pvfCatalog.ts:106-113`（MapPortal）、`:859-956`（.twn）、`:1175,1313-1329`（portals 解析）、`:1623-1626`、`:1665-1713`（computePortalSpawn）、`:1715-1717`（hitsPortal）、`:1234-1257`（animation 层解析）；`main.ts:943`、`:1747-1787`（switchTownMapLocal）、`:1789-1840`（triggerAreaPortal）、`:1842-1863`（teleportToVillage）、`:2319-2327`（门触发）、`:4024-4057`（自绘指示条）、`:4151-4155`（[close] 层门动画）、`:4222-4237`（getPortalTargetLabel）；`a12Client.ts:748-758`（sendGetItem）、`:1044-1047`（1:46 回包）、`:1293-1308`（0:12）、`:1551-1557`（0:39）；`dungeonEngine.ts:1574-1599`（onItemPickedUpPacket）、`:1772-1786`（金币自动拾取）、`:1946-1951`（X 键拾取）、`:2086-2098`（findNearestItemDrop）、`:5738-5744`/`:6031-6084`（renderGroundDrop）；`pvfWorker.ts:813-853`（预载 `.str`）、`:855-894`（解析与 `<n::key>`）；`pvfTooltip.ts:648`（fieldIcon）；`main.ts:751-760`（showToast/pushSystemMsg）。

## 7. 确定度与边界

- **高**：`[portal]` 不存在、`[town movable area]` 6 列 149 行、`[guild agit entrance info]` 11 行、`.twn` 区域/类型/`[gate]=474 234`/`[minimap rect]`、`.chr [getitem motion]`→`GetItem.ani` 路径/时长、`pickup` 命名 `.ani` 为 0、`[field image]` 与 `fieldimage.img` 帧表、`.str` 结构与条目数、服务端 `0:12` 构造与 5 个下发点、web 各关键行号与未接线回调。
- **中**：门外观动画与门矩形的「PC 展示方式」是依 `.map [animation]` 数据 + web 渲染逻辑推断（未在 PC 实机录像逐帧对照）；`(-1,-1)` 角色内推 22px 属 web 自定；`getitem` 动作在 PC 上的具体叠加层/是否同时触发物品飞入，PVF 无专门动画资源（只能是推测或需实机录屏验证）。
- **低/未知**：`0:12` 中「服务器组」字节在 A12 与 C# 的差异（`1_17_CHAT.js` 注释说明 C# 无该字节；web `a12Client.ts:1297-1306` 用启发式 `maybeLenDirect` 判断）；`[greed]` 字符网格的精确位语义（web 已标 provisional，属副本房间门，不是城镇门）；PVF `guide_*`/`tutorial*` 在 PC 的触发时机（配置驱动，未逐条验证）。
- 边界：本任务**未修改**任何 `web-client/src`、测试或 dist；所有差异与修法均以数据依据形式给出，供后续实现任务引用。
