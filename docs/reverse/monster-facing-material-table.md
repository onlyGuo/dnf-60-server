# t122 · 多怪种素材默认朝向像素级判读（R9 遗留）——「怪物朝向不对」的另一根因

> 任务 t122 · reverse-ai · 2027-01-02 09:04– 执行 · attempt `d08ef457-caee-4b2f-81e0-58391a667bd9`
> 前置：t94（`docs/reverse/monster-facing-motion.md`）R9 遗留「多怪种素材默认朝向未核验」；用户 2027-01-02 03:43 实机「怪物朝向不对」。
> 写范围：只读逆向 + 分析产物；**未改**产品源码 / 测试 / dist / PVF / Java。写入仅 `docs/reverse/**`、`analysis/facing/**`、`docs/verify/**`。

## 0. 结论速览（重要：推翻 t88/t94 的「素材默认朝左」）

| # | 结论 | 证据等级 |
|---|---|---|
| C1 | **可判读的 14 个怪种，素材（stay/move/attack/damage/down `.ani` 首帧所指 IMG 精灵）默认一律朝向画面右侧**（头/红眼/獠牙/武器/前肢在右）。没有一个怪种素材默认朝左。 | 高（原图解码 + 3× 放大目视 + 红眼像素左右度量；goblin/foreman/botticelli/blackscalemoussambani/babydragon/beastmasterlooger/kinol/seagab 高；bantu 系 6 个中）。 |
| C2 | **`chiefmong` 只能判「正面视角」，无法判左右**：stay/attack 帧都是正面兜帽长袍、双眼/帽徽/双臂对称，水平镜像后看不出差别。 | 未能判定（如实）。 |
| C3 | **当前 `renderMonster` 的 `flipX = !m.facingLeft` 与素材相反 → 怪始终背对玩家**。`facingLeft = dxToTarget < 0`（玩家在左=true）→ 当前 `flipX=!true=false` 不翻转 → 素材默认朝右 → 怪朝右=背对左侧玩家。t88 03:07 曾改成 `monsterFlipX(m.facingLeft)=facingLeft` 才是正确方向，但被「回退」成 `!m.facingLeft`（t88/t94 读图看反）。 | 高（像素判读 + t82/t113 抓帧复核互证）。 |
| C4 | **t82 两张抓帧的真实画面是「怪背对玩家」**：`t82-atk1`（玩家左、怪右）放大后哥布林红眼/尖牙/木棒在**右**；`t82-atk2`（玩家右、怪左）哥布林朝**左**。与素材默认朝右 + 当前 `!m.facingLeft` 完全一致。t88/t94 报告里写的「头/眼/嘴朝左、棒向左伸向玩家」是**读图看反**。较新抓帧 `t113-x1/x2` 同样复现（玩家在左，哥布林脸朝右=背对）。 | 高（`analysis/facing/crosscheck/*-4x.png`）。 |
| C5 | **hit→damage、dead→down 用同一 flip 与素材一致**：goblin/babydragon/bantuelite/babydragon 的 damage/down 素材同样默认朝右（受击帧红眼/头仍朝右；倒地帧横躺/带 rotation 走旋转分支）。问题不在状态映射，只在翻转符号。 | 高（样本帧目视）。 |
| C6 | 修法（建议，**本轮不改产品**）：把 `renderMonster` 的 flip 参数由 `!m.facingLeft` 改为 **`m.facingLeft`**（即恢复 t88 03:07 的语义），并把 `t88-monster-facing.test.ts` 的 T88-FACING/T88-RENDER/T88-AI 期望值与注释同步；`drawAniAt` 的 `effFlipX = flipX !== f.flipH` 不动（全库 `flipH` 帧 0）。 | 建议（待 web-engineer 落地 + browser-qa 实测）。 |

> 修正历史：t94 §3.3/§0 曾写「全库 flipH 帧 0」——该结论**仍然成立**（本次复核：`ani.json` extras 中 tag 13 是十进制 `0x0D`=DAMAGE TYPE，不是 `0x13`=FLIP TYPE；全库 `extras` 无 tag 19/0x13，`flipH` 帧 0）。t94 的错误只在「t82 读图判为怪朝玩家」这一段叙述（§1/§0 R8）。

## 1. 方法（像素级素材判读）

1. **取真实 `.ani` 帧参数**（`analysis/pvf/ani.json`，来自 `Script.pvf`）：目标帧的 `images[frame.imageIndex]`、`spriteIndex`、`posX/posY`、`flipH/flipV`、`scaleX/scaleY/rotation`、`delayMs`。当前 `flipH/flipV` 全 0（见 §5 复核）。
2. **定位真实 IMG**：`images` 路径转 `sprite/<小写>` → `analysis/pvf/npk-index.json` 找到所属 NPK 包与偏移大小 → `web-client/tools/npk_reader.py` 的 `parse_img_v2` + `decode_img_frame` 解码 ARGB1555 像素（未做任何翻转，即「素材默认显示」）。
3. **生成放大图**：`analysis/facing/tools/render_sprites.py`（代表帧）+ `render_more.py`（受击/倒地/攻击补充帧），输出 `analysis/facing/frames/<怪>__<ani>__f<n>.png`（3× 最近邻放大 + 棋盘底 + 帧参数标签）；头部特写 `analysis/facing/heads/*__head.png`；总览 `analysis/facing/overview-stay.png`。
4. **目视判读**：看头/红眼/獠牙/吻部/武器/前伸的拳在哪一侧；正面视角（双眼对称、双臂对称）标「未能判定」。
5. **客观辅助度量**：`analysis/facing/tools/overview_and_metric.py` 统计放大图中「红眼像素」（r≥110、g≤90、b≤90 且 r−max(g,b)≥50）落在左半/右半的占比与质心（`red-eye-metric.json`）。

**口径说明**：这里说的「素材默认朝向」= IMG 精灵像素**不经任何翻转**直接显示时的朝向（`drawAniAt` 中 `flipX=false, f.flipH=false` 的情形）。

## 2. 逐怪种判读表

「帧」列 = `.ani` 帧序号（0 起）/ `spriteIndex`（IMG 内精灵号）。所有帧 `flipH=0`、`flipV=0`（除表内注明），`scaleX/scaleY` 默认 1（除注明），`rotation` 默认 0（除注明）。

| 怪种（.mob 键） | 样本动画 / 帧 | 图像路径（NPK） | 目视依据（哪一侧有什么） | 默认朝向 | 置信 |
|---|---|---|---|---|---|
| `monster/goblin/goblin.mob` | stay f0 spr0；move f0 spr11；attack1 f1 spr1、f2 spr2 | `Monster/Goblin/Event/Goblin.img` → `sprite_monster_goblin_event.NPK` | 红眼、尖耳、獠牙在画面右半；attack1 f2 举棒过头、脸与躯干朝右；move f0 前倾朝右 | **右** | 高 |
| `monster/newmonsters/goblin/foreman_gonlin/foreman_gonlinitem.mob` | stay f0 spr0；attack1 f1 spr1、f2 spr2 | `Monster/Impossible_Goblin/impossible_body_02.img` → `sprite_monster_impossible_goblin.NPK` | 同系素材（尺寸/key 与 goblin 同：stay 46×76 key(77,84)）；红眼/尖耳在右，attack1 f2 出拳前倾朝右 | **右** | 高 |
| `monster/act8/botticelli/botticelli.mob` | stay f0 spr6；move f0 spr0 | `Monster/Act8/Turtle/Botticelli.img` → `sprite_monster_act8_turtle.NPK` | 龟首/上颚/牙/角在右、右前臂在右；move f0 龟首朝右 | **右** | 高 |
| `monster/act8/chiefmong/chiefmong.mob` | stay f0 spr0、f1 spr1；attack_0 f0 spr12、f1 spr13；attack_1 f0 spr14、f3 spr17 | `Monster/Act8/chiefsars/Chief_mong.img` → `sprite_monster_act8_chiefsars.NPK` | 正面兜帽长袍、双眼/帽徽/双臂左右对称；正面对水平镜像不敏感 | **未能判定**（正面） | — |
| `monster/act8/blackscalemoussambani/blackscalemoussambani.mob` | stay f0 spr6；move f0 spr0 | `Monster/Act8/crokhan/BlackScaleMoussambani.img` → `sprite_monster_act8_crokhan.NPK` | 鳄鱼头/长吻/红眼朝右；背鳍与带刺尾在左；胸前法宝在右臂侧 | **右** | 高 |
| `monster/babydragon/babydragon.mob` | stay f0 spr0；attackbite f2 spr10；damage1 f0 spr38 | `Monster/BabyDragon/Serred.img` → `sprite_monster_babydragon.NPK` | 头/绿眼/角在右，身体右倾朝右；attackbite f2 张口朝右 | **右** | 高 |
| `monster/bantu/beastmasterlooger.mob` | stay f0 spr0 | `Monster/Bantu/BeastMaster/BeastMasterLooger.img` → `sprite_monster_bantu.NPK` | 红眼/尖耳在右侧、右拳向右平伸 → 朝右 | **右** | 高 |
| `monster/bantu/kinol.mob`（`monster/goblin/kinol.mob` 同键见 t94） | stay f0 spr0 | `Monster/Goblin/Event/Kinol.img` | 红眼/尖耳在右，木棒握于右侧 → 朝右 | **右** | 高 |
| `monster/goblin/seagab.mob` | stay f0 spr0 | `monster/Goblin/body7.img` | 红眼/嘴在右、身体右倾 → 朝右 | **右** | 高 |
| `monster/bantu/bantuamazones.mob` | stay f0 spr0 | `Monster/Bantu/BantuAmazones.img` → `sprite_monster_bantu.NPK` | 头部/视线朝右、右拳在右；斜侧 3/4 态 | **右** | 中 |
| `monster/bantu/bantuelite.mob` | stay f0、damage f0 spr21、down f0 spr23 | `Monster/Bantu/BantuElite.img` | 待机头/拳朝右；受击头后仰仍朝右；倒地帧横躺 | **右** | 中 |
| `monster/bantu/bantufighter.mob` | stay f0 spr0 | `Monster/Bantu/BantuFighter.img` | 同系素材，头/拳朝右 | **右** | 中 |
| `monster/bantu/bash.mob` | stay f0 spr0 | `Monster/Bantu/Bash.img` | 同系素材，头/拳朝右 | **右** | 中 |
| `monster/bantu/labina.mob` | stay f0 spr0 | `Monster/Bantu/Labina.img` | 同系素材，头/拳朝右（`scaleX=1.1`） | **右** | 中 |
| `monster/bantu/emre.mob` | stay f0 spr0 | `Monster/Bantu/Emre.img` | 同系素材，头/拳朝右 | **右** | 中 |

- **bantu 系 6 个怪**（bantuamazones/bantuelite/bantufighter/bash/labina/emre）的待机帧像素统计完全相同（53×107、key(216,195)、opaque 2533、bbox 0..52/0..106、红眼 1296 像素、质心 0.531）→ 同系/同一素材内容（即便 IMG 文件名不同）；`beastmasterlooger` 为独立造型（68×112，`scaleX=1.2`，红眼质心 0.453 但不影响目视「右拳朝右」）。
- `chiefmong` 若按「正面视角」处理：两种 flip 看起来都近似正面（镜像是自身），**不会背对**；因此不在「修 flip 后变错」风险内。
- `botticelli` 的 `tongbae/bodyattack` 等 24 个 `attack action` 目标是 spriteIndex 34–70，**IMG 该区间解码失败**（`decode_img_frame` 返回 None：f12 起的原始数据头部不是 zlib 头 `78 9c`），故**攻击动作默认朝向未能判定**；但 `stay`/`move` 可解码且朝右，同一 `.img` 同一角色，默认朝右一致。
- `blackscalemoussambani` 同样只有 spriteIndex 0–6 可解码（stay/move 所在），damage/down 帧（46/47/50）不可解码 → 受击/倒地未能判定。

## 3. 交叉验证：现有 PC/浏览器抓帧

| 抓帧 | 玩家位置 | 当前代码预测（`!m.facingLeft`） | 放大图实际画面 | 与素材判读一致？ |
|---|---|---|---|---|
| `analysis/e2e-final6/raw/t82-atk1`（旧 dist `index-CceF_ZJN.js`，约 03:03） | 画面左下（怪右侧）→ `facingLeft=true` | `flipX=!true=false` 不翻转 → 素材默认朝右 → **怪朝右（背对玩家）** | 放大 4×：`analysis/facing/crosscheck/t82-atk1-0000-topleft4x.png` / `-0006-…`：玩家在左、哥布林在右，哥布林红眼/尖牙/木棒在**右** → 朝右=背对玩家 | ✔ 一致（推翻 t88/t94/t82 README §5.3 的「朝左面向玩家」） |
| `analysis/e2e-final6/raw/t82-atk2/0001_01705ms.jpg` | 右跑穿过怪，玩家在画面右（怪左侧）→ `facingLeft=false` | `flipX=!false=true` 翻转 → 素材朝右翻成**朝左（背对玩家）** | `t82-atk1-0000…`/`t82-atk2-0001-monster4x.png`：玩家在右、怪在左，哥布林脸朝**左**=背对玩家 | ✔ 一致 |
| `analysis/e2e-final8/raw/t113-x1`（新 dist，约 23:40） | 画面左下（怪右侧） | 同上（`!m.facingLeft`）→ 怪朝右 | `t113-x1-0000-monster4x.png` / `-0005-…`：玩家在左、哥布林在右，红眼/尖牙/木棒朝**右** → 背对玩家 | ✔ 一致 |
| `analysis/e2e-final8/raw/t113-x2/0000_00092ms.jpg` | 画面左下（怪右侧） | 同上 → 怪朝右 | `t113-x2-0000-monster4x.png`：玩家在左、哥布林在右，朝右=背对 | ✔ 一致 |
| `analysis/e2e-final7/raw/t104-move1`、`t104-consume`、`analysis/e2e-final9/raw/t117-toast1` | 城镇地图 / 城镇 NPC / 对话 | — | 画面内无怪物（城镇场景/菜单）→ 不用于朝向判定 | — |

- 读图修正要点：哥布林「尖耳在左还是右」不是朝向依据（两耳都在头上）；要看**红眼、獠牙、鼻尖、木棒握持与挥击方向**。t82-atk1 的 `0006` 帧中怪身体前倾、棒从右肩方向伸出，脸与红眼在右侧（即背着左侧玩家挥空），玩家头顶的 `-17` 是攻击盒/命中按逻辑朝向的另一条链，不能反过来当「面向玩家」的证据。
- 因此 t88（`docs/verify/line-a/t88-monster-facing.md`）与 t94（`docs/reverse/monster-facing-motion.md` §0 R8 / §1）中「素材默认朝左、旧 `!m.facingLeft` 正确」的结论**被本次像素级证据推翻**；t94 其余结论（`.act` 解析缺失 R1、攻击/受击不转向未实证 R2/R3、dx===0 R4、旋转分支 R5、attack motion 回退 R6、flipH 全 0 R8 的数据部分）不受影响。

## 4. 与当前实现的关系与修法建议（只给建议，不改产品）

当前代码（快照 `web-client/src/dungeonEngine.ts` 305,103 B / 05:14:09 / `E855B273…`）：

```
renderMonster L6180: drawAniAt(r, aniPath, sx, drawY, animClock, !m.facingLeft, 0, 0, alpha)
monsterAi.ts:683   facingLeft = dxToTarget < 0        // 玩家在怪左侧 → true
```

推导（素材默认朝**右**）：

| 玩家位置 | `dxToTarget` | `facingLeft` | 当前 `flipX=!facingLeft` | 画面朝向 | 应为（面向玩家） | 正确 `flipX` |
|---|---|---|---|---|---|---|
| 怪左侧 | <0 | true | false（不翻） | 右（背对）✘ | 左 | **true = `facingLeft`** |
| 怪右侧 | >0 | false | true（翻） | 左（背对）✘ | 右 | **false = `facingLeft`** |
| 正上/下（dx=0） | 0 | false（t94 R4） | true | 左 | 保持上一朝向（t94 R4） | 待 R4 处理 |

→ **`flipX = m.facingLeft`**（等价：恢复 t88 03:07 的 `monsterFlipX(m.facingLeft) = facingLeft`）。仅渲染视觉；逻辑朝向 `m.facingLeft`、单侧攻击盒、命中判定不变。

**数据驱动建议（按优先级）**：

1. **P0（最小、正确）**：`renderMonster` 的 `!m.facingLeft` 改回 `m.facingLeft`；`t88-monster-facing.test.ts` 的断言/注释与 `dungeonEngine.ts` 注释（L6177-6179「素材默认朝左」）同步更正为「素材默认朝右；facingLeft=true（玩家在左）→ flipX=true 翻转朝左」。这是数据/证据驱动的结论（15 怪种 14 可判读全部朝右），不是按怪名硬编码。
2. **P1（可选、数据化）**：若后续发现个别怪的某个 `.ani` 默认朝左（例如特殊正面/背面素材、或 IMG 内本身带镜像的帧），建议在 **profile/数据层** 增加每怪/每动画的 `materialBaseFlip`（默认 `right`，默认翻转 = `facingLeft`；`left` 的怪翻转 = `!facingLeft`），由 `loadMonsterDef` 从 `.mob`/`.act` 派生或按素材指纹登记——不要写死怪名清单；`chiefmong` 这类正面视角怪对 flip 不敏感，可归 `either`/缺省。本轮尚未发现任何默认朝左的怪种，故该字段暂无真实数据，仅是接口预留建议（未实现、未改 profile 文件）。
3. **P2**：`drawAniAt` 的 `effFlipX = flipX !== f.flipH` 与旋转分支（t94 R5）保持现状（全库 `flipH` 0、负 `scaleX` 帧 1,405）；若将来 flipH 修复/负 scaleX 遇到翻转，再按 t94 R5 统一。
4. **验证建议**：修后由 browser-qa 用新 dist 抓 goblin 两侧（玩家左/右）画面 + 至少 foreman/botticelli 各一帧；预期玩家在左→怪朝左（面向）、玩家在右→怪朝右（面向）。

**hit→damage、dead→down 是否与素材一致**：一致。受击帧（goblin `damage1.ani` f0、babydragon `damage1.ani` f0、bantuelite `damage.ani` f0）角色面部/红眼仍朝画面右，与 stay 同默认；倒地帧（goblin `down.ani` f1 spr6 红眼在右；babydragon `down.ani` f2 带 `rotation=-1.047` 走旋转分支呈平躺；bantuelite `down.ani` f0 平躺）同样按「素材默认朝右」设计。因此「同一 `flipX` 用于 stay/move/attack/damage/down」本身与素材一致，问题只在符号；但注意 `dead→down` 的 down 文件是「死亡倒地」动画，与 `hit→damage` 用的是同一映射（t94 R7）——本轮未发现该映射导致朝向不一致。

## 5. `flipH` / 帧参数复核（纠正一个口径陷阱）

- `analysis/pvf/ani.json` 的帧 `extras` 里 `{"tag": 13, "u16": 1}` 是**十进制 13 = 0x0D（DAMAGE TYPE）**，不是 `0x13`（FLIP TYPE，十进制 19）。全库 `extras` tag 直方图：`10(0x0A) 26810`、`13(0x0D) 18482`、`23(0x17) 6009`、`24(0x18) 2076`、`26(0x1A) 363`、`27(0x1B) 263`、`__u8 736`；**tag 19/0x13 = 0 帧**。→ t94「全库 flipH 帧 0」仍成立；`ani_parser_v2.py`/`pvfFormat.ts` 对真正 0x13 的解析未被触发。
- 本次代表帧参数（`analysis/facing/verdicts.json` 逐帧）：goblin stay 1 帧 80ms / attack 5 帧 520ms，foreman stay 1 帧 80ms、attack1 5 帧，botticelli stay 1 帧 400ms、move 6 帧 600ms，chiefmong stay 4 帧 720ms、attack_0 2 帧、attack_1 4 帧，blackscalemoussambani stay 1 帧 200ms、move 6 帧 900ms，babydragon stay 8 帧 640ms、attackbite 7 帧 560ms，bantu 系 stay 1 帧 80ms、move 6 帧 400–580ms、attack 4–11 帧。帧 `posX/posY` 全为负偏移（如 goblin -91/-152、botticelli -227/-329、chiefmong -187/-323），**posX 负值不代表朝向**（是锚点/画布偏移）。
- 旋转/缩放帧：goblin `overturn.ani` f0 `rotation=3.14002`（π，倒置）、babydragon `down.ani` f2 `rotation=-1.047`、beastmasterlooger stay `scaleX=1.2`、labina stay `scaleX=1.1`、bantuamazones 等 `scaleX=1`。这些走 `drawAniAt` 旋转/缩放分支（t94 R5 指其未合成 `effFlipX`）；**默认朝向判读使用未旋转/未翻转的 stay/move 帧**，旋转帧不参与。

## 6. 局限

1. **像素判读误差**：3× 最近邻放大 + 目视；小尺寸素材（bantu 系 53×107）头部仅约 20 px，判读置信为中；红眼像素度量只作辅助（babydragon/blackscalemoussambani 等大面积红色会稀释）。已在 `verdicts.json` 标 `confidence`（high/medium/unresolved）。
2. **动作帧姿态**：`attack` 帧常有前倾/转身，单帧不能代表全程；本表的「默认朝向」来自 `stay`/`move`/`attack` 首帧与 `damage`/`down` 代表帧一致的目视，非逐帧全量。`botticelli` 的 24 个 `attack action` 帧全部不可解码 → 攻击动作未判（只判 stay/move）。
3. **IMG 解码**：`npk_reader.decode_img_frame` 对 `botticelli.img` 的 spriteIndex≥12（除 0–6）与 `blackscalemoussambani.img` 的 ≥7 返回 None，原因是这些帧数据不以 zlib `78 9c` 开头（raw deflate -15 也失败）；可能是该 IMG 用了别的压缩变体或 NPK 条目/索引的细节未覆盖。未改解码器，如实标「未能判定」。Web 客户端自身用 core.wasm 的 IMG 解码路径（`ensureImg`）也许能解——建议后续用 Web 侧解码复核受影响帧。
4. **正面/背面素材**：`chiefmong` 正面对水平镜像不敏感 → 无法用镜像判读，标未能判定；这 ≠ 默认朝左或右。
5. **样本范围**：15 个怪种（含 5 个 `.act` action-only 代表 + 10 个旧式 motion 代表）；PVF 全量 1,134 个 `.mob` 未逐一判读。但「同系素材复用」在 goblin/kinol/seagab/foreman、bantu 6 怪上已被证实，存在「某些怪独有素材默认朝左」的可能性，不能排除；建议后续对剩余常见怪或全量用相同管线批量判读（`analysis/facing/tools/render_sprites.py` 可直接扩展 TARGETS）。
6. **动作/朝向逻辑**：本任务只核验「素材默认朝向」，未涉及 PC 原版朝向状态机（t94 R2/R3 攻击/受击/倒地不重算朝向，PC 规则仍未实证）——修 flip 只解决「面向」问题；「攻击中玩家绕后是否转身」仍是独立未实证项。

## 7. 复现与产物

```powershell
$py = "C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe"
& $py -B analysis/facing/tools/probe_img.py            # 目标 IMG 帧数/尺寸/spriteIndex
& $py -B analysis/facing/tools/render_sprites.py       # 28 个代表帧 → analysis/facing/frames/*.png + sprite-stats.json
& $py -B analysis/facing/tools/render_more.py          # damage/down/overturn/attack 补充帧（部分不可解码）
& $py -B analysis/facing/tools/overview_and_metric.py  # overview-stay.png + red-eye-metric.json
& $py -B analysis/facing/tools/build_verdicts.py       # verdicts.json（判读结论 + 逐帧参数）
& $py -B analysis/facing/tools/crop_captures.py        # t82 抓帧裁剪放大（部分框未含怪物，见 crosscheck/ 下 t82-atk1-*-topleft4x、t82-atk2-0001-monster4x）
& $py -B analysis/facing/tools/probe_botticelli_attacks.py  # botticelli 攻击动作可解码性
```

| 产物 | 说明 |
|---|---|
| `analysis/facing/verdicts.json` | 15 怪种判读结论（defaultFacing/confidence/basis/redEye/逐帧参数/png）。 |
| `analysis/facing/sprite-stats.json`、`sprite-stats-more.json` | 36+ 帧的 IMG 元数据、像素统计（bbox/opaque/左右分布/质心）、PNG 路径。 |
| `analysis/facing/overview-stay.png` | 15 怪种 stay f0 总览（一眼可见朝右）。 |
| `analysis/facing/frames/*.png`、`heads/*.png` | 3×/9× 放大原图与头部特写。 |
| `analysis/facing/crosscheck/*.png` | t82-atk1/atk2、t113-x1/x2 抓帧放大（t82-atk1 怪物在画面左下角 (0,450)-(240,640)）。 |
| `analysis/facing/tools/*.py` | 上述复现脚本（只读 PVF/NPK）。 |
| 验证记录 | `docs/verify/t122-facing-material-evidence.md`。 |

**源码快照（只读，2027-01-02 09:0x）**：`dungeonEngine.ts` 305,103 B 05:14:09 `E855B2732AFBB4A4`；`monsterAi.ts` 58,368 B 04:59:35 `384F17F2A36BFCA4`；`pvfCatalog.ts` 137,461 B 06:37:36 `CFCDB261435E9F5C`；`tests/battle/t88-monster-facing.test.ts` 16,157 B 05:15:36 `03F0AAF378A414C6`。tracked dist `index-CxSgU7TF.js` 767,644 B 08:38:39。
