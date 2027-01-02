# t94 · 怪物朝向 / 转向 / 攻击动作根因：多怪种多状态核对

> 任务 t94 · reverse-ai · 2027-01-02 03:49–04:25 · attempt `85a64433-65fb-4863-afb1-6b14a5fadb0e`
> 起因：用户 2027-01-02 03:43 实机「怪物朝向不对」；t82 仅两张抓帧（goblin）→ t88 判「素材默认朝左、旧 `!m.facingLeft` 正确」。本报告重新核对，**不沿用 t82 结论**。
>
> **t122 更正（2027-01-02 09:xx，attempt `d08ef457-caee-4b2f-81e0-58391a667bd9`）**：本报告 §0 R8 / §1 中「goblin 素材默认朝左、t82 抓帧支持」的判断**被像素级判读推翻**——真实 IMG 像素（goblin/foreman/botticelli/blackscalemoussambani/babydragon/bantu 系/beastmasterlooger/kinol/seagab）默认**朝右**；t82 放大抓帧实际显示怪背对玩家（玩家在左→哥布林朝右、玩家在右→朝左），较新 t113-x1/x2 同；chiefmong 为正面视角无法判左右。→ 当前 `flipX: !m.facingLeft` 是反的，正确为 `flipX = m.facingLeft`（t88 03:07 的改法方向正确）。详见 `docs/reverse/monster-facing-material-table.md`。其余结论（R1 `.act` 缺失、R5、`flipH` 全 0 等）不受影响。
> 写范围：只读逆向 + 文档（`docs/reverse/monster-facing-motion.md`、`docs/verify/line-b/evidence/t94-*`）；**未改**产品源码/测试/dist/PVF/Java。
> 源码快照：`dungeonEngine.ts` 294,674 B 03:19:53 `D059BC54…`；`pvfCatalog.ts` 125,791 B 01-01 16:46:17 `5B5852FF…`；`monsterAi.ts` 56,611 B 20:47:54 `D432A47C…`；`mobParser.ts` 11,912 B 02:51:46 `3F86105B…`；`pvfFormat.ts` 23,705 B 02:36:55 `F9B9632C…`。

## 0. 结论速览

| 优先级 | 结论 | 证据等级 | 一句话修法 |
|---|---|---|---|
| **P0（新发现，非 t88 结论）** | **`.act` 动作型怪物在 Web 端没有待机/移动/受击动画**：按 `params/mob.json` 的 `other` 值口径（反引号路径可解析），`monster/` 下 1,134 个 `.mob` 中 **587 个有 `waiting action`（`.act` 动作脚本）而无有效 `waiting motion`**；其中 **569 个 `anis` 七键全空**（`move motion`/`attack motion` 均 0），其余 18 个仅 `down`/`damage`/`overturn` 部分非空、`stay` 仍为空。全 `monster/` 共 **603 个 `stay` 为空**。`mobParser.ts` 只读 `* motion`，Web **不解析 `* action`/`.act`** → 这些怪的 `parsed.motions` 为空 → `pvfCatalog` 的 `anis.{stay,move,attack,damage,down}` 为空 → `renderMonster` 走 `drawRect` 占位方块（无贴图、无动画，根本看不到朝向）。样本：`foreman_gonlinitem`（哥布林副本 foreman）、`botticelli`、`chiefmong`、`blackscalemoussambani`。 | **高**（PVF 全量 + 源码 + 实测解析模拟） | 在 `mobParser`/`pvfCatalog` 解析 `* action` 并用 `.act` 的 `[BASE ANI]`（+`[SUB ANI]`）回填 `anis`；详见 §3.4、§5-R1 |
| P1（t88 未实证项） | **攻击/受击/倒地/死亡期间不重算朝向**：`monsterAi` 的 `attack` 分支 `facingLeft: s.facingLeft`（整个攻击期保持进入时朝向）；`hit/down/dead/frozen` 同样保持。**玩家在怪攻击中绕到背后，怪不转身、仍朝原方向出招**（攻击盒也按旧朝向）。这一条与用户「朝向不对」的体感一致，但 PC 的转向时机静态**未定位** | 代码事实高；PC 行为**未实证** | 先标未实证并登记；不要凭猜改；按 §6 动态断点/录屏判定 PC 是否在攻击中重算（可选 profile 开关 opt-in） |
| P2 | `facingLeft = dxToTarget < 0`：当玩家与怪 **`dx===0`**（正上/正下）时 `facingLeft=false`（朝右，非面向玩家）；`stay` 分支每 tick 重算无迟滞。 | 代码事实；PC 未实证 | 加 `dx===0` 时保持上一朝向/按 y 方向处理（待 PC 证据），并核对 PC 是否有转向迟滞/阈值 |
| P2 | **`!m.facingLeft` 只被 goblin 素材验证过**：全库 `flipH` 帧 = 0（`effFlipX = flipX !== f.flipH` 实为 `flipX`）；t82 两张旧 dist 抓帧独立复核确认 goblin 两侧朝向正确。多怪种/material 默认朝向**无全量证据**（尤其 `.act` 怪解析后 base `.ani` 的默认朝向未知）。 | goblin 高；其它怪未知 | 用「`.act` 解析 + 新 dist 多怪种实机抓帧」核对；**不要再用两张 goblin 抓帧推广到所有怪** |
| P3 | `drawAniAt` 的旋转/缩放帧分支（`|rotation|>0.001` 或 `|scaleX-1|>0.001`）与非旋转分支的翻转语义不同：非旋转用 `effFlipX = flipX !== f.flipH` 传给 `drawSprite`；旋转分支把 **`sx = flipX ? -f.scaleX : f.scaleX`、`f.flipH`** 传给 `drawSpriteRotated`（`pvfCatalog.ts:2169-2177`），没有先用 `effFlipX` 合成。当前数据 `flipH` 全 0（见 §3.4）→ 暂不触发；但 monster 有 243 个 `.ani`（1,405 帧）带**负 scaleX**（多为特效/出场/`overturn`），遇到翻转时可能有「双翻/漏翻」。 | 代码事实；影响未实证 | 统一两分支为 `effFlipX`；负 scaleX 与翻转合成后加单测；先核对 `drawSpriteRotated` 的 flipH 语义 |
| P3 | 攻击动作只取 `attackMotionPaths[0]`（`pvfCatalog.ts:3056`）；按 `params.motions`，**无有效 `attack motion` 的怪有 674 个**（missing 668 + 空数组 6；有值 461），其 `anis.attack` 回退 `stay`（攻击时站着不动，t88 已记）。**`[attack action]` 块覆盖 493/1,134 个怪**（其中 2 个样本文件为空块），这些怪在 `params.motions` 里均无有效 `attack motion` → Web 全部回退 `stay`；细分：434 个 `waiting action` 有效（attacks 也在 `.act`）、47 个 `waiting motion` 有效（待机会动但攻击站着）、12 个两者皆无。如 botticelli 24 个、chiefmong 3 个、foreman 2 个 `attack action` 完全没被读取。 | 高（数据） | 同 R1；并为「无 attack 动画」逐怪告警 |
| 说明 | **`!m.facingLeft` 本身本轮没有找到「反了」的证据**：全库 `flipH` 帧 0；goblin 素材默认朝左被 t82 两张旧 dist 抓帧 + 本次读图复核支持；玩家用 `flipX: this.pFacingLeft`（`dungeonEngine.ts:2317/2451/3353/3670` 等），与怪物 `flipX: !m.facingLeft` **约定相反但素材不同**（玩家 `dx<0 → pFacingLeft=true → flipX=true` 朝左，说明玩家素材默认朝右），不能互相推断。 | — | 不要仅凭代码对称性改 `!m.facingLeft`（t88 的误改已回退） |

## 1. 方法与证据来源

- **真实 PVF 全量**（`game-files/ch12/Script.pvf`，只读）：`pvf_facing.py`/`pvf_facing2.py`（`pvf_reader` 直读 `.mob`/`.act`/`.ani` 原文）、`ani_facing_stats.py`（`analysis/pvf/params/mob.json` + `analysis/pvf/ani.json`）、`flip_global.py`（全部 117,629 个可解析 `.ani` 的 `flipH`/负 `scaleX`）、`classify_check.py`/`classify_detail.py`/`classify_calib.py`/`action_only_breakdown.py`/`attack_action_coverage.py`（口径 A/B 核对与 `[attack action]` 覆盖）、`t94_canonical.py`（输出统一口径统计 `t94_canonical.json`）、`t94_build_evidence.py`（生成证据 JSON 含 4 个 action-only 样本 `.act→.ani` 与统计）。脚本见 `docs/verify/line-b/evidence/t94-scripts/`，结果见 `docs/verify/line-b/evidence/t94-facing-stats.json`。
- **IDA 9.5 批处理**（`ida.exe -A -S`，临时副本 `%TEMP%/t94/db/DNF.exe.i64`，**未改** `analysis/ida/DNF.exe.i64`）：`q1..q5_ida.py` 反编译 `CNAIMonster` vtable 0x120753C 的绘制/帧更新/方向相关槽；伪代码存 `docs/verify/line-b/evidence/t94-scripts/004DBC70.c` 等（另存 %TEMP%/t94/pseudo）。注：`CNAIMonster` 的 992/999 个 xref 绝大多数是 vtable 数据引用，软件静态调用者很少，故用「vtable 槽→函数→调用者」追。
- **截图复核**：`analysis/e2e-final6/raw/t82-atk1-montage.png`（旧 dist `index-CceF_ZJN.js`，玩家在左、怪在右）→ 哥布林朝左；`analysis/e2e-final6/raw/t82-atk2/0001_01705ms.jpg`（玩家在右、怪在左）→ 哥布林朝右。**仅覆盖 goblin、两张**，不可外推到其他怪种。
- **TS 快照只读**：`dungeonEngine.ts` `renderMonster`（L5991-6028）、`monsterAi.ts` `decideMonsterAction`（L598-720）、`pvfCatalog.ts` `loadMonsterDef`（L3009-3095）、`drawAniAt`（L2137-2184）、`mobParser.ts`（L273-341）、`pvfFormat.ts`（L343-349）。

## 2. 当前 TS 朝向/动画数据流（代码事实）

```
.mob 文本 ──mobParser.parseMobScript──► parsed.motions{waiting,move,damage1,damage2,down,overturn} + attackMotionPaths[]
                                              │  （只读 [waiting motion]/[move motion]/[damage motion 1|2]/[down motion]/[overturn motion] + [attack motion] 的 .ani）
pvfCatalog.loadMonsterDef ──► anis{stay,move,attack,damage,damage2,down,overturn}   （pvfCatalog.ts:3054-3070；空→回退 stay）
renderMonster（dungeonEngine.ts:5991）
  aniKey = m.state==='dead'?'down' : m.state==='hit'?'damage' : m.state   (L6002)
  aniPath = m.def?.anis[aniKey] || m.def?.anis.stay || ''                (L6003)
  if (aniPath) drawAniAt(r, aniPath, sx, drawY, animClock, !m.facingLeft, 0, 0, alpha)   (L6010)
  else         r.drawRect(sx-18, drawY-64, 36, 64, …)  ← **占位方块**                (L6014)
drawAniAt（pvfCatalog.ts:2137-2184）
  effFlipX = flipX !== f.flipH ;  dx = effFlipX ? worldX - offX - spr.w : worldX + offX  （offX=f.posX+spr.keyX）
```

- **`m.facingLeft` 语义**（`monsterAi.ts`）：`stay/move` 分支每 tick `facingLeft = dxToTarget < 0`（玩家在左→true，L655-657）；`attack` 分支 `facingLeft: s.facingLeft`（L644、L650）不重算；`hit/down/dead/frozen` 同样返回 `s.facingLeft`（L600/604/614/616）。进入 attack 的那一 tick 用的是 stay/move 分支算出的 `facingLeft`（L662-678）；引擎 `m.facingLeft = decision.facingLeft`（`dungeonEngine.ts:5141`）；生成时 `facingLeft: mx >= this.px`（L1428，怪在玩家右→朝左面向玩家）。
- **玩家对照**：`pFacingLeft` 在 `dx<0` 时置 true（`dungeonEngine.ts:1991`），渲染 `flipX: this.pFacingLeft`（L2317/2451/3353/3670 等）→ 玩家素材默认**朝右**（朝左时翻转）；怪物 `flipX: !m.facingLeft` → 若怪物素材默认朝**左**则一致（goblin 实测如此）。两套素材默认朝向不同，**不能互推**。

## 3. PVF 真实数据核对（多怪种）

### 3.1 动作来源：`* motion` 与 `* action` 两套（双口径，不可混用）

对 `monster/**/*.mob` 全量 1,134 个（`params/mob.json` 共 1,135 条含 `sample/monstersample.mob`）。**两套口径数字不同，引用一律用口径 A**：

**口径 A（值口径，本文默认）**：`params/mob.json` 的 `other.waiting action` / `other.waiting motion` 的反引号路径是否**可解析**（1,135 条）：

| 分类 | 数量 |
|---|---:|
| 有 `waiting action`、无有效 `waiting motion`（action-only） | **587**（全部在 `monster/` 下） |
| 无 `waiting action`、有有效 `waiting motion`（motion-only） | 532（`monster/` 531 + `sample/` 1） |
| 两者都无 | 16（`monster/character/thief/skintakeoff.mob` 的 `waiting motion` 是空反引号 `` `` ``；另 15 个无这两个键） |
| 两者都有 | 0 |
| `monster/` 内 `stay` 为空（无有效 `waiting motion`） | **603**（= 1,134 − 531；含 587 action-only + 16 两者都无） |

- `[attack motion]`（`params.motions`，1,135 条）：有值 **461** / 键缺失 **668** / 空数组 **6** → 无有效值 **674**；`waiting motion` 有值但无 `attack motion`：**71**。
- `[attack action]` 块（`.mob` 原文 `^\s*\[attack action\]`，`monster/` 1,134 个中的 **493** 个）：这 493 个在 `params.motions` 里均无有效 `attack motion` → Web 攻击动作全部回退 `stay`；细分：`waiting action` 有效 **434**（纯 action 怪）、仅 `waiting motion` 有效 **47**（混合型：待机 `.ani`、攻击 `.act`）、两者皆无 **12**。
- **R1 影响面（口径 A）**：587 个 action-only 中 `anis` 七键全空 **569** 个；其余 18 个只有 `down motion` 18、`damage motion 1` 17、`damage motion 2` 17、`overturn motion` 20、`sit motion` 14；`move motion`/`attack motion` 覆盖均为 **0** → 587 个的 `stay`/`move`/`attack` 全空（18 个的 `damage`/`down` 部分非空）。

**口径 B（`.mob` 原文子串，脚本 `pvf_facing2.py`）**：`[waiting action]`/`[attack action]` 或 `[waiting motion]`/`[attack motion]` 子串（**含 `//` 注释行**）→ `motion_only 485 / action_only 599 / both 49 / neither 1`。其中 `both 49` = **47 个混合型**（`waiting motion` 有值 + `[attack action]` 块）+ **2 个注释冲突**（`monster/goblin/sample.mob`、`sample2.mob` 的 `//[waiting motion]` 注释行 + `[waiting action]`）。→ **口径 B 的 49/599 不能当「两套 action 字段都有」或「纯 action」用**。

旧 `pvf_facing.py` 的原文子串单字段出现次数（含注释行/块头/空块，仅供参考）：`waiting action` 600、`move action` 583、`damage action 1` 553、`attack action` 493、`waiting motion` 535、`move motion` 508、`damage motion 1` 531、`attack motion` 467、`etc motion` 397。

> **Web `parsed.motions` 只来自 `* motion`**（`mobParser.ts:273-290`、`313-317`）；`waiting action`/`move action`/`damage action 1|2`/`down action`/`overturn action`/`attack action` **完全不读**（`grep` `web-client/src` 无 `waiting action|move action|attack action|damage action|\.act\b` 命中）。

### 3.2 实测模拟：action-only 怪的 Web `anis` 全部为空

按 `pvfCatalog.ts:3054-3070` 的规则用 `params/mob.json` 的 `other` 模拟（脚本 `ani_facing_stats.py` 初版；完整样本与 `action_source_stats` 见 `t94_build_evidence.py` 生成的 `docs/verify/line-b/evidence/t94-facing-stats.json`）：

| mob | `[waiting action]` | `.act` 的 `[BASE ANI]` 实得 | Web `anis`（stay/move/attack/damage/down） |
|---|---|---|---|
| `monster/act8/botticelli/botticelli.mob` | `Action/Stay.act` | `monster/act8/botticelli/animation/stay.ani`（1 帧 400ms loop；`move` 6 帧 600ms、`damage1` 1000ms、`down` 5 帧 1600ms） | **全部为空**（`False`×7） |
| `monster/act8/chiefmong/chiefmong.mob` | `Action/stay.act` | `monster/act8/chiefmong/animation/stay.ani`（4 帧 720ms loop；`move` 4 帧 720ms） | **全部为空** |
| `monster/newmonsters/goblin/foreman_gonlin/foreman_gonlinitem.mob` | `action/Stay.act` | `monster/newmonsters/goblin/foreman_gonlin/animation/stay.ani`（1 帧 80ms loop；`move` 6 帧 600ms、`damage1` 10000ms、`down` 5 帧 20660ms） | **全部为空** |
| `monster/act8/blackscalemoussambani/blackscalemoussambani.mob` | `Action/Stay.act` | `monster/act8/blackscalemoussambani/animation/stay.ani`（1 帧 200ms loop；`move` 6 帧 900ms、`damage1` 1000ms、`down` 5 帧 1600ms） | **全部为空** |

> 全量影响面：587 个 action-only 怪中 **569 个 `anis` 七键全空**（对应 `renderMonster` 占位方块），其余 **18 个**仅 `down`/`damage`/`overturn` 部分非空（`stay`/`move`/`attack` 仍空）。4 个样本的 `act_base`（每个 action → `.act` → `[BASE ANI]` 的帧统计，含 `attack action` 列表）见 `t94-facing-stats.json` 的 `action_only_samples`。

`.act` 内容示例（`monster/act8/botticelli/action/stay.act`，113 B）：
```
[MOTION]
	[BASE ANI] `../Animation/Stay.ani`
	[SUB ANI]
		`../Animation/Fire/Stay.ani` 0 10
	[/SUB ANI]
[/MOTION]
```
（`[SUB ANI]` 是附加层，含首/尾帧号；`[BASE ANI]` 为主贴图 `.ani`。）→ `pvfCatalog.loadMonsterDef` 只要用 `[BASE ANI]` 回填 `anis`，就能先让这 **587 个怪恢复待机/移动/受击动画**（其中 569 个当前七键全空，18 个只有 `damage`/`down`/`overturn` 部分非空）；攻击动作另需 `[attack action]` 列表（覆盖 493 个怪）。

### 3.3 旧式 motion 怪（14 个样本）：帧参数核对（`flipH` / `posX` / `loop` / `total`）

| mob | stay | move | attack | damage | down | 帧内 `flipH` | 备注 |
|---|---|---|---|---|---|---|---|
| `monster/goblin/goblin.mob` | 1 帧 80ms loop | 6 帧 600ms loop | 5 帧 520ms | 1 帧 10000ms | 5 帧 20660ms | **全 0** | `posX=-91,posY=-152` 全帧一致；`overturn` 有 rotation=1 |
| `monster/goblin/kinol.mob` / `seagab.mob` | 同上 | 同上 | 同上 | 同上 | 同上 | **全 0** | 同家族素材（不同 `img`：`Kinol.img`/`body7.img` vs `Goblin.img`） |
| `monster/babydragon/babydragon.mob` | 8 帧 640ms | 8 帧 560ms | 7 帧 560ms | 1 帧 80ms | 5 帧 20560ms（4 帧 rotation） | **全 0** | `posX=-199`；`down` 有 rotation（倒地转向） |
| `monster/bantu/bantuamazones.mob` | 1 帧 80ms | 6 帧 400ms | 7 帧 540ms | 7 帧 10480ms | 3 帧 900ms | **全 0** | `posX=-249`；`overturn` rotation=1 |
| `monster/bantu/bantuelite.mob` / `bantufighter.mob` | 1 帧 80ms | 6 帧 | 11 帧 700ms | 2 帧 10080ms | 4 帧 880ms | **全 0** | `posX=-239` |
| `monster/bantu/bash.mob` | 1 帧 80ms | 6 帧 | 4 帧 810ms（1 帧 scale） | 2 帧 | 4 帧 | **全 0** | `posX=-259..-235` |
| `monster/bantu/beastmasterlooger.mob` | 1 帧（scale） | 6 帧（scale 6） | 11 帧（scale 11） | 2 帧 | 4 帧 | **全 0** | 全帧带 `scaleX != 1`（旋转分支） |
| `monster/bantu/labina.mob` | 同上（scaled） | 6 帧 | 5 帧 260ms | 2 帧 | 4 帧 | **全 0** | 全帧 scaled |
| `monster/bantu/emre.mob` / `tower_*` / `bantuamazones` 等 | — | — | — | — | — | **全 0** | 统计见 `t94-facing-stats.json`（14 个样本，共 98 个状态 ani） |

- 结论：**所有样本的 stay/move/attack/damage/down `.ani` 帧 `flipH` 均为 0**；帧参数 `posX` 为统一负偏移（锚点在右侧，不代表朝向）；`scaleX != 1` 与 `rotation != 0` 只在个别 `overturn`/`down`/特定家族的 `attack` 出现（走 `drawAniAt` 的旋转分支）。
- 全库（`flip_global.py`）：117,629 个可解析 `.ani`、654,943 帧，**`flipH` 为 0 帧**；monster 范围 17,562 个 `.ani`/82,489 帧 `flipH` 0；**负 `scaleX` 帧 1,405（monster 243 个 `.ani`）**（多为特效/出场/死亡，如 `eviledge2/animation/die.ani` 37 帧、`casillas/animation/appear/normal1.ani` 32 帧）。
- **判读限制**：`.ani` 没有 `flipH`、没有像素级朝向标注；「素材默认朝左/朝右」只能靠图像判读或 PC 引擎证据。t82 的两张抓帧只覆盖 goblin；**其它怪种（尤其 `.act` 怪的 `Animation/*.ani`）默认朝向本轮没有像素级核验**。

### 3.4 action 型怪 `.act` 的帧参数（供 R1 修复后核对）

- `botticelli`：stay 1 帧 400ms loop；move 6 帧 600ms loop；damage1 1000ms；down 5 帧 1600ms；`flipH` 全 0；`posX=-227`；`attack action` 共 **24** 个 `.act`（如 `tongbae.act` 7 帧 1330ms、`bodyattack.act` 4 帧 950ms、`summon.act` 12 帧 1300ms、`taekuk.act` 8 帧 980ms 含 2 帧 scaled）。
- `chiefmong`：stay 4 帧 720ms loop；move 4 帧 720ms loop；`posX=-187`；`attack action` 3 个（`attack_0.act` 2 帧 1200ms、`attack_1.act` 4 帧 800ms loop、`teleport.act` 4 帧 720ms）。
- `foreman_gonlinitem`：stay 1 帧 80ms loop；move 6 帧 600ms loop；damage1 10000ms；down 5 帧 20660ms；`posX=-91`（与 goblin 同系素材）；`attack action` 2 个（`attack1.act` 5 帧 520ms、`combo_attack.act` 4 帧 250ms）。
- `blackscalemoussambani`：stay 1 帧 200ms loop；move 6 帧 900ms loop；damage1 1000ms；down 5 帧 1600ms；`posX=-243`；**无 `attack action`**（与 493 个有 attack action 的怪之外，属于无 attack 动画的 674 个）。
- 4 个样本的 `.act` base `.ani` 帧内 `flipH` 均为 **0**（`t94-facing-stats.json`：`action_only_samples[].act_base.*.stats.flipH`）。

## 4. IDA 证据：CNAIMonster 的「方向值 → 绘制翻转」

CNAIMonster vtable `0x120753C` 槽位（本次复核）：`vt[7]`（+0x1C）= `0x4DBC70` 绘制；`vt[8]`（+0x20）= `0x4DDE40` 帧更新；`vt[54]`（+0xD8）= `0x4DA050` 方向读取；`vt[57]`（+0xE4）= `0x4DA3F0`（atan2 仰角）；`vt[58]`（+0xE8）= `0x4DAB80`；`vt[112]`（+0x1C0）= `0x547E00` 绘制入口。

**证据等级：中–高（结构链清晰；但「方向值语义/写入时机」未闭合）**

1. `vt[54] = 0x4DA050`（方向 getter）：
   ```c
   int __thiscall sub_4DA050(char **this) {
     v1 = *(this + 52);                 // *(this+0xD0) → 某数据对象（vtable 指针处）
     if (*(DWORD *)v1 != 0) return *(char *)(*(DWORD *)v1 + 52);
     else                    return v1[60];
   }
   ```
   返回一个 **char（方向/朝向值）**。
2. **绘制 `vt[7] = 0x4DBC70`（`004DBC70.c` L87-93）**：
   ```c
   LOBYTE(v31) = (*(int (__thiscall **)(int))(*(_DWORD *)a1 + 216))(a1) != 1;   // = (vt[54](this) != 1)
   (*(void (__thiscall **)(int, _DWORD, int, int, _BYTE))(*(_DWORD *)a1 + 448))(
       a1, 0, v30 + *(_DWORD *)(a1 + 472), v14 + *(_DWORD *)(a1 + 476), v31);   // vt[112]=0x547E00(…, flip=v31)
   ```
   同函数 L105-107/112-117/132-137/142-147：`v31 ? v30 - v16[4] : v30 + v16[4]` —— 子部件 x 偏移随 `v31` 取反。→ **PC 的帧绘制有一个由「vt[54] 方向值」派生的翻转/镜像字节**；这与 TS 的 `flipX` 概念对应。
3. **帧更新 `vt[8] = 0x4DDE40`（`004DDE40.c` L46-49）**：
   ```c
   if ((*(int (__thiscall **)(int *))(*this + 216))(this) != 0)  v3 = *(this + 55) + x;
   else                                                            v3 = x - *(this + 55);
   ```
   同一方向 getter 还决定 x 偏移符号（`!=0` / `!=1` 两种比较，暗示方向值至少有 2 个有效态，可能 0/1/2；具体值域未证明）。
4. `0x547E00`（vt[112]）→ `sub_5060E0`（`005060E0.c`）→ `sub_5D86C0`（`005D86C0.c`）：把 `(a2(0/1), a3(x), a4(y), a5(=v31 翻转))` 透传给 18 个内部子对象（`vfunc+24`/`+60`）。`sub_547E00` 内还以 `sub_59A250(a3-35, a4-12, …)` / `sub_59A250(a3-252, a4-260, …)` 绘制附加图标 —— 翻转链最终落在子对象的绘制函数。
5. `vt[57] = 0x4DA3F0`：`atan2(目标Y - 自身Y, |目标X - 自身X|) * flt_10D2D08` —— 用 `|dx|` 做 atan2 → 这是**上下仰角**（投掷/朝向仰角）而非左右朝向；x 用绝对值说明它不区分左右。
6. **软件 xref 极少**：`0x4DA050` 的 code 调用者仅 3 个（`0x9E9A50` 5 字节 thunk、`0x9EC275` 432B、`0x1B9B3CE` 41B），其余 ~996 为 vtable 数据引用；`0x4DA3F0`/`0x4DAB80` 全是 vtable 引用。**没找到 `CNAIMonster` 在攻击/受击/伤害时「重算 facing」的写入函数**（方向字段写入点未定位；`this+52` 对象的 +52 字节未能归属到具体类）。

> 结论（如实）：**PC 的绘制翻转由「CNAIMonster 的 vt[54] 方向值」决定（`vt54 != 1` 作为帧绘制翻转字节；`vt54 != 0` 决定 x 偏移符号）**。**本轮没有静态证据证明 PC 在攻击中/玩家绕后/受击时一定重算或一定不重算朝向**——这是 t88 也标注的未实证项；不能把「攻击中保持」当 PC 事实。

## 5. 差异清单与修法（对照当前 TS；只给建议，不改产品代码）

| # | 严重度 | 位置 | 问题 | 修法（建议） |
|---|---|---|---|---|
| **R1** | **高（P0）** | `web-client/src/data-pvf/mobParser.ts:273-290`（只读 `* motion`）+ `pvfCatalog.ts:3054-3070` | **587/1,134 个 `.mob` 的 `waiting action` 有值而无有效 `waiting motion`（口径 A）**；其中 **569 个 `anis` 七键全空**，其余 18 个仅 `down`/`damage`/`overturn` 部分非空（`stay`/`move`/`attack` 仍空）；`monster/` 共 **603 个 `stay` 为空**。Web 不解析 `.act` → `parsed.motions` 里 stay/move/attack 为空 → `anis.stay` 为空 → `renderMonster` L6013-6015 画占位方块（无动画，更无朝向）。样本：`foreman_gonlinitem`、`botticelli`、`chiefmong`、`blackscalemoussambani`。**这是「怪物行为/表现不对」的最大面**。 | ① `mobParser` 增加 `waiting action`/`move action`/`damage action 1`/`damage action 2`/`down action`/`overturn action`/`attack action`（块/行）字段；② 新增 `.act` 解析：读取 `[MOTION]` 内 `[BASE ANI] \`path\``（主 `.ani`）+ `[SUB ANI]`（附加层）；③ `loadMonsterDef` 的 `stay/move/damage/down/overturn/attack` 先取 `* motion`，缺时用 `.act` 的 base ani 回填；④ `attack` 用 `attack action` 列表（多动作）对齐 `[attack info]`——该块覆盖 **493/1,134 个怪**（434 纯 action、47 混合型、12 无 waiting），且这些怪全部无有效 `attack motion`；⑤ 加测试：botticelli/foreman 的 anis 非空、render 不再画矩形占位。**不改 `.mob`/PVF**。 |
| **R2** | **中–高（P1）** | `web-client/src/data-pvf/monsterAi.ts:621-651`（attack 分支 `facingLeft: s.facingLeft`、`attack.facingLeft` 同） | 攻击中不重算朝向：玩家绕到怪背后，怪仍朝进入攻击时的方向（视觉 + 单侧攻击盒都按旧朝向）。t88 也标「PC 规则未定位」。 | 待 §6 动态判定；在拿到 PC 证据前**不要擅改**，可先加 `profile.lineA.monsterFacingPolicy`（默认保持现行为 + 告警）作为 opt-in 实验位；不要以未实证假设覆盖已验证行为。 |
| R3 | 中 | `monsterAi.ts:600/604/614/616`（dead/frozen/hit/down 分支 `facingLeft: s.facingLeft`） | 受击、浮空、倒地、冻结、死亡期不转向（玩家绕后同理）。 | 同上：待动态/静态 PC 证据；可与 R2 同一策略开关。 |
| R4 | 中 | `monsterAi.ts:655-657` | `facingLeft = dxToTarget < 0`：当 `dxToTarget === 0`（玩家正上/正下方）→ `facingLeft=false`（朝右，不面向玩家）；且 `stay` 每 tick 重算、无迟滞/阈值。 | `dx===0` 时保留上一朝向（或用 |dx| < 阈值 + 上次朝向）；PC 是否有阈值/迟滞未实证→先登记。 |
| R5 | 中 | `pvfCatalog.ts:2169-2177`（`drawAniAt` 旋转/缩放分支） | 旋转分支未用 `effFlipX`：`sx = flipX ? -f.scaleX : f.scaleX`，`f.flipH` 原样传给 `drawSpriteRotated`，与普通分支的 `effFlipX = flipX !== f.flipH` 语义不一致；对 `flipH` 帧或负 `scaleX` 帧（monster 243 anis / 1,405 帧）可能双翻/漏翻。当前 `flipH` 全 0 → 目前只对负 scaleX 帧有潜在影响（多为特效/倒地）。 | 统一：旋转分支也以 `effFlipX` 合成（`sx = effFlipX ? -|f.scaleX| : |f.scaleX|` 或等价），并核对 `drawSpriteRotated` 的 flipH/flipV 参数含义；补「负 scaleX + flipX」「flipH=true + flipX」单测。 |
| R6 | 中 | `pvfCatalog.ts:3056`（`attackMotionPaths[0]`）、`mobParser.ts:313-317` | `anis.attack` 只取第一个 `attack motion`；按 `params.motions`，无有效 `attack motion` 的怪 **674/1,135**（缺失 668 + 空数组 6；有值 461）→ `anis.attack` 回退 `stay`（攻击时站着不动）。`[attack action]` 块覆盖 **493/1,134 个怪**（其中 2 个 sample 为空块），这些怪**全部无有效 `attack motion`** → 攻击动作全部回退 `stay`；如 botticelli 24 个、chiefmong 3 个、foreman 2 个 `attack action` 完全未读。 | R1 同时覆盖 `attack action`（多动作）——按 `[attack info]` / `attack action` 列表索引对齐。缺动画时逐怪 `warnOnce`（不要只全局文案）。 |
| R7 | 低 | `dungeonEngine.ts:6002`（`hit→damage`、`dead→down`） | 只使用 `damage`（damage1），不用 `damage2`（重击）；死亡/倒地都用 `down`（不用 `overturn`）。t88 已记；非朝向。 | 记录在案；按 `.atk [damage reaction]` 与 PC 证据再决定是否映射 `damage2`/`overturn`。 |
| R8 | 信息 | `renderMonster L6010` / `drawAniAt` | 全库 `flipH` 帧 0 → `effFlipX = flipX`；goblin 素材默认朝左由 t82 两张抓帧 + 本次读图复核支持（玩家在左→怪朝左；玩家在右→怪朝右）。**「!m.facingLeft 反了」没有证据**，t88 回退正确。 | 保持 `!m.facingLeft`；但**多怪种默认朝向未全量验证**（见 R9）——这是 t88 结论的外推风险。 |
| R9 | 中 | 全怪种（遇 R1 修复后尤其） | 「怪物素材默认朝左」只验证了 goblin；`.act` 怪的 base `.ani`（botticelli/foreman/chiefmong 等）默认朝向未做像素级核验；若某怪素材默认朝右，`!m.facingLeft` 对它就是反的。 | R1 修完后：用新 dist 对 goblin + foreman + botticelli（给定玩家在左/右）至少各抓一帧；或离线读 `.img` 关键帧做头部/武器侧像素判定，按怪种建立「素材默认朝向表」（数据驱动，缺省左）。 |

## 6. 未实证项与下一步验证

1. **PC 何时重算朝向**（攻击开始/攻击中/玩家绕后/受击/倒地/死亡）：静态未定位（vt[54] 只有读；没找到写方向字段的函数）。→ 需动态：在 `0x4DBC70`/`0x4DDE40` 或 `0x4DA050` 下断点，读取 `vt[54]` 的返回值随「玩家绕后」的变化；或在 `0x4DAA30`/`0x4DAE10` 等 AI 宿主方法上下断，观察方向字段（`*(this+52)+52` 字节）谁写。
2. **vt[54] 返回值 0/1/2 的含义与 `!=1` 的精确语义**：`vt7` 用 `!=1`、`vt8` 用 `!=0`；值域与「左/右」对应未证。→ 动态读取该字节 + 与帧的 flip 字节对照。
3. **多怪种素材默认朝向**：仅 goblin 有截图证据（t82）；见 R9。
4. **攻击动画/`.act` 修复后的攻击帧时序**（`[attack motion]` 只用于 `monsterAttackAniInput` 的 240/520 等）；`[attack action]` 的 `.act` → `.ani` 帧时序需按同样方式解析；先做「有动画」再做「准确时序」。
5. **PC `.act` 的其他语义**：`[SUB ANI]` 附加层、`[MOTION]` 里多段、帧区间 `0 10` 等本轮只确认了 `[BASE ANI]` 存在与路径，未解析全部字段。

## 7. 复现（脚本已归档 `docs/verify/line-b/evidence/t94-scripts/`）

```powershell
$py = "C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe"
# （脚本原在 %TEMP%/t94；从归档目录运行亦可；pvf_reader 只读 Script.pvf）
& $py -B docs/verify/line-b/evidence/t94-scripts/pvf_facing.py      # .mob 动作字段/样本原文
& $py -B docs/verify/line-b/evidence/t94-scripts/pvf_facing2.py     # 口径 B（原文子串）action_only/motion_only/both/neither
& $py -B docs/verify/line-b/evidence/t94-scripts/ani_facing_stats.py # 14 怪状态帧统计 + .act→.ani + 结果 JSON
& $py -B docs/verify/line-b/evidence/t94-scripts/flip_global.py     # 全库 flipH / 负 scaleX 统计
& $py -B docs/verify/line-b/evidence/t94-scripts/classify_check.py  # 口径 A（params 值）核对（587/532/16）
& $py -B docs/verify/line-b/evidence/t94-scripts/classify_calib.py  # 口径 B 的 both 49 细分（47 混合 + 2 注释冲突）
& $py -B docs/verify/line-b/evidence/t94-scripts/action_only_breakdown.py # 587 的 anis 覆盖（569 全空 / 18 部分）
& $py -B docs/verify/line-b/evidence/t94-scripts/attack_action_coverage.py # [attack action] 493 的细分
& $py -B docs/verify/line-b/evidence/t94-scripts/t94_canonical.py   # 统一口径统计 → %TEMP%\t94\t94_canonical.json
& $py -B docs/verify/line-b/evidence/t94-scripts/t94_build_evidence.py # 证据 JSON（14 motion + 4 action-only + stats）
# IDA 批处理（临时 i64 副本；未改 analysis/ida/DNF.exe.i64）：
& "D:\application\IDA Professional 9.5\ida.exe" -A "-L%TEMP%\t94\q3_ida.log" "-Sdocs\verify\line-b\evidence\t94-scripts\q3_ida.py" "%TEMP%\t94\db\DNF.exe.i64"
#   q1: 0x547E00 / vt 槽 ；q2: 0x5060E0 / 0x567490 / 0x5674D0 / vt54 callers ；q3: 0x4DDE40 / 0x9EC275 / 0x1B9B3CE；
#   q4: 0x5D86C0 ；q5: 0x4DA3F0 / 0x4DA050 / 0x4DAB80 xrefs。输出在 q*_out.txt。
#   注：归档副本 q*_ida.py 的 OUT 路径写死 %TEMP%\t94\*_out.txt，运行前需存在该目录（或按需改 OUT）。
```

**归档产物**：`docs/verify/line-b/evidence/t94-facing-stats.json`（约 88 KB，14 个 motion 怪状态帧 + 4 个 action-only 样本 + `action_source_stats`）、`docs/verify/line-b/evidence/t94-scripts/`（脚本 + q*_out.txt + 关键伪代码），以及 `docs/verify/line-b/t94-facing-evidence.md`（校验记录）。
