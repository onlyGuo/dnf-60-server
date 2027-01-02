# t94 验证记录：怪物朝向 / 转向 / 攻击动作根因（多怪种多状态）

> 任务：t94 · 执行者 reverse-ai · 日期 2027-01-02 03:49–04:27 · attempt `85a64433-65fb-4863-afb1-6b14a5fadb0e`
> 起因：用户 2027-01-02 03:43 实机反馈「怪物朝向不对」；t82 两张 goblin 抓帧 → t88 判「素材默认朝左、旧 `!m.facingLeft` 正确」并回退 03:07 误改。t94 要求**不沿用 t82 结论**重新全面核对（多怪种 × 多状态）。
> 主报告：`docs/reverse/monster-facing-motion.md`（结论、数据、差异清单 R1–R9、IDA 证据、未实证项、复现）。

## 1. 写范围与产物

| 文件 | 变更 | 大小 |
|---|---|---:|
| `docs/reverse/monster-facing-motion.md` | 新增（主报告：§0 结论速览、§1 方法、§2 TS 数据流、§3 PVF 数据核对（双口径）、§4 IDA 证据、§5 差异清单 R1–R9、§6 未实证项、§7 复现） | 30,994 B / 199 行 |
| `docs/verify/line-b/evidence/t94-facing-stats.json` | 新增/补全：`motion_samples`（14 个 motion 怪 × 各状态 ani 帧统计）、`action_only_samples`（4 个 action-only 怪：Web `anis` 模拟 + 每个 action → `.act` → `[BASE ANI]` 统计）、`action_source_stats`（双口径统计） | 87,765 B |
| `docs/verify/line-b/evidence/t94-scripts/` | 新增：PVF/统计脚本 14 个 + IDA 批处理脚本 `q1..q5_ida.py` + `q1..q5_out.txt` + 关键伪代码 `004DA050.c` `004DDE40.c` `005060E0.c` `00547E00.c` `005D86C0.c` + `t94_canonical.json` | 27 个文件 |
| `docs/verify/line-b/t94-facing-evidence.md` | 本记录（新增） | — |

**未改**：产品源码 / 测试 / dist / PVF / Java / `analysis/ida/DNF.exe.i64` / `analysis/pvf/*`；PVF 只读。写入仅限 `docs/reverse/**` 与 `docs/verify/**`。（工作区里其它已修改文件属并行任务，与本任务无关。）

### 1.1 源码快照（只读，SHA-256 前 16 位）

| 文件 | 字节 | 修改时间 | 哈希 |
|---|---:|---|---|
| `web-client/src/dungeonEngine.ts` | 294,674 | 01-02 03:19:53 | `D059BC541BAA3C31` |
| `web-client/src/pvfCatalog.ts` | 125,791 | 01-01 16:46:17 | `5B5852FF1C505CDF` |
| `web-client/src/data-pvf/monsterAi.ts` | 56,611 | 01-01 20:47:54 | `D432A47C1C724B8F` |
| `web-client/src/data-pvf/mobParser.ts` | 11,912 | 01-01 02:51:46 | `3F86105B990C125D` |
| `web-client/src/pvfFormat.ts` | 23,705 | 01-01 02:36:55 | `F9B9632CF4F4B761` |

> 注：自 03:19:53 起 `dungeonEngine.ts` 未再变化；所列行号均以该快照为准。

## 2. 方法

1. **PVF 只读全量**（`game-files/ch12/Script.pvf`，158,170,460 B）：`web-client/tools/pvf_reader.py` 读 `.mob`/`.act`/`.ani` 原文；`analysis/pvf/params/mob.json`（1,135 条，含 `monster/` 1,134 + `sample/monstersample.mob`）与 `analysis/pvf/ani.json`（117,679 个 `.ani`）。脚本见 §4。
2. **双口径分类**：口径 A = `params.other` 值能否解析出反引号路径（本文默认）；口径 B = `.mob` 原文子串（含 `//` 注释行，`pvf_facing2.py`）。两者数字不同，已在主报告 §3.1 分别列出并说明差异来源。
3. **Web 行为模拟**：按 `pvfCatalog.ts:3054-3070` 的规则用 `params` 复算 `anis.{stay,move,attack,damage,damage2,down,overturn}`；按 `renderMonster`（`dungeonEngine.ts:5991-6028`）判定 `drawRect` 占位路径。
4. **IDA 9.5 批处理**：`ida.exe -A -S`（临时数据库副本 `%TEMP%/t94/db/DNF.exe.i64`）。MCP 方式在本轮失败（`ida-mcp` 打开的 idat worker 立即退出，日志 `nexus/logs/347d36.log` 显示已加载后退出），改走批处理；脚本结尾 `ida_pro.qexit(0)`。**未改** `analysis/ida/DNF.exe.i64`（683,173,903 B）。`CNAIMonster` vtable `0x120753C`；`vt[7]=0x4DBC70` 绘制、`vt[8]=0x4DDE40` 帧更新、`vt[54]=0x4DA050` 方向 getter、`vt[57]=0x4DA3F0` atan2 仰角、`vt[58]=0x4DAB80`、`vt[112]=0x547E00` → `0x5060E0` → `0x5D86C0`。`0x4DA050` 的 code 调用者仅 3 个（`0x9E9A50`、`0x9EC275`、`0x1B9B3CE`），其余为 vtable 数据引用。
5. **截图复核**（只读，不新抓帧）：`analysis/e2e-final6/raw/t82-atk1-montage.png`（玩家左、怪右 → 哥布林朝左）、`analysis/e2e-final6/raw/t82-atk2/0001_01705ms.jpg`（玩家右、怪左 → 哥布林朝右）、`t82-atk1/0006_01452ms.jpg`。

## 3. 关键数值（实测）

### 3.1 动作来源（口径 A，值可解析；1,135 条 params）

| 分类 | 数量 |
|---|---:|
| 有 `waiting action`、无有效 `waiting motion`（action-only） | **587**（全在 `monster/`） |
| 无 `waiting action`、有有效 `waiting motion`（motion-only） | 532（`monster/` 531 + `sample/` 1） |
| 两者都无 | 16（1 个 `waiting motion` 为空反引号 + 15 个无键） |
| 两者都有 | 0 |
| `monster/` 内 `stay` 为空 | **603**（1,134 − 531） |

- 口径 B（原文子串，含注释行）：`motion_only 485 / action_only 599 / both 49 / neither 1`；`both 49` = 47 个混合型（`waiting motion` 有值 + `[attack action]` 块）+ 2 个注释冲突（`monster/goblin/sample.mob`、`sample2.mob` 的 `//[waiting motion]`）。**口径 B 的 49/599 不可当「两套字段都有」/「纯 action」用**。
- `[attack motion]`（`params.motions`）：有值 461 / 缺失 668 / 空数组 6 → 无有效值 **674**；`waiting motion` 有值但无 `attack motion`：**71**。
- `[attack action]` 块（原文 `^\s*\[attack action\]`）：覆盖 `monster/` 1,134 个中的 **493** 个（其中 `sample`/`sample2` 为空块）；这 493 个在 `params.motions` 均无有效 `attack motion`；细分：`waiting action` 有效 434、仅 `waiting motion` 有效 47、两者皆无 12。
- R1 影响面：587 个 action-only 中 `anis` 七键全空 **569** 个；其余 18 个仅 `down motion` 18 / `damage motion 1` 17 / `damage motion 2` 17 / `overturn motion` 20 / `sit motion` 14 部分非空；`move motion`/`attack motion` 覆盖均为 0。

### 3.2 4 个 action-only 样本（`.act` → `[BASE ANI]`，Web `anis` 全空）

| mob | stay | move | damage1 | down | `attack action` |
|---|---|---|---|---|---:|
| `botticelli` | 1 帧 400ms loop | 6 帧 600ms loop | 1000ms | 5 帧 1600ms | 24 个（`tongbae` 7 帧 1330ms、`bodyattack` 4 帧 950ms、`summon` 12 帧 1300ms、`taekuk` 8 帧 980ms 含 2 帧 scaled 等） |
| `chiefmong` | 4 帧 720ms loop | 4 帧 720ms loop | — | — | 3 个（`attack_0` 2 帧 1200ms、`attack_1` 4 帧 800ms loop、`teleport` 4 帧 720ms） |
| `foreman_gonlinitem` | 1 帧 80ms loop | 6 帧 600ms loop | 10000ms | 5 帧 20660ms | 2 个（`attack1` 5 帧 520ms、`combo_attack` 4 帧 250ms） |
| `blackscalemoussambani` | 1 帧 200ms loop | 6 帧 900ms loop | 1000ms | 5 帧 1600ms | 0（属 674 个无 attack 动画之一） |

- 4 个样本的 `web_anis_nonempty` 七键全 `False`；`.act` base `.ani` 帧内 `flipH` 全 0；`posX`：botticelli -227、chiefmong -187、foreman -91、blackscalemoussambani -243。

### 3.3 14 个 motion 样本（`t94-facing-stats.json:motion_samples`）

- `goblin`/`kinol`/`seagab`：stay 1 帧 80ms loop、move 6 帧 600ms loop、attack 5 帧 520ms（loop=false）、damage 1 帧 10000ms、down 5 帧 20660ms、overturn rotation=1；`posX=-91, posY=-152`；`flipH` 全 0。
- `babydragon`：stay 8 帧 640、move 8 帧 560、attack 7 帧 560、damage 1 帧 80、down 5 帧 20560（4 帧 rotation）；`posX=-199`。
- `bantu` 系：stay 1 帧 80、move 6 帧 400~580、attack 4~11 帧、damage 2~7 帧 10080/10480、down 3~4 帧 880/900；`posX=-249/-239`；`beastmasterlooger`/`labina` 全帧 `scaleX != 1`（走旋转分支）；`bash` attack 4 帧 810（1 帧 scaled，`posX -259..-235`）。
- 14 个样本的 98 个状态 ani **`flipH` 全 0**。

### 3.4 全库 `.ani`（`flip_global.py`）

- 可解析 `.ani` **117,629**、帧 **654,943**、**`flipH` 帧 0**（全库与 character 均 0）。
- monster 范围 17,562 个 `.ani` / 82,489 帧 `flipH` 0；**负 `scaleX` 帧 1,405（243 个 `.ani`）**，Top：`monster/newmonsters/screamingcave/eviledge2/animation/die.ani` 37、`monster/casillas/animation/appear/normal1.ani` 32、`grim_kungfu_staff/.../jangpung_eff_3_loof.ani` 31、`normal2.ani` 24、`dodge.ani` 21 等。

## 4. 复现命令

```powershell
$py = "C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe"
$env:PYTHONIOENCODING='utf-8'; $env:PYTHONDONTWRITEBYTECODE='1'
$S = "docs/verify/line-b/evidence/t94-scripts"
& $py -B "$S/pvf_facing.py"                # 字段出现次数（原文子串）
& $py -B "$S/pvf_facing2.py"               # 口径 B：485/599/49/1
& $py -B "$S/classify_check.py"            # 口径 A：587/532/16；attack motion 461/674；71
& $py -B "$S/classify_detail.py"           # 16 个「两者都无」与注释冲突样本
& $py -B "$S/classify_calib.py"            # both 49 = 47 混合 + 2 注释冲突
& $py -B "$S/action_only_breakdown.py"     # 587 → 569 全空 / 18 部分
& $py -B "$S/attack_action_coverage.py"    # [attack action] 493 细分
& $py -B "$S/ani_facing_stats.py"          # 14 motion 样本帧统计（原路径写 %TEMP%\t94）
& $py -B "$S/flip_global.py"               # 117,629 ani / flipH 0 / 负 scaleX 1,405
& $py -B "$S/t94_canonical.py"             # 统一统计 → %TEMP%\t94\t94_canonical.json
& $py -B "$S/t94_build_evidence.py"        # 写 t94-facing-stats.json（14 + 4 + stats）
# IDA（临时副本，勿对 analysis/ida/DNF.exe.i64 直接跑）：
& "D:\application\IDA Professional 9.5\ida.exe" -A "-L%TEMP%\t94\q3_ida.log" "-S$S\q3_ida.py" "%TEMP%\t94\db\DNF.exe.i64"
```

> 归档脚本的 `OUT`/`T` 路径多数写死 `%TEMP%\t94\...`，复跑前先 `New-Item -ItemType Directory -Force "$env:TEMP\t94"`（需要临时 i64 副本时先 `Copy-Item analysis/ida/DNF.exe.i64 "$env:TEMP\t94\db\DNF.exe.i64"`）。`t94_build_evidence.py` 依赖 `%TEMP%\t94\ani_facing_stats.json`（`ani_facing_stats.py` 的产出）与 `t94_canonical.json`（`t94_canonical.py` 的产出）。

## 5. 结论等级与未实证项（如实）

| 结论 | 等级 | 说明 |
|---|---|---|
| R1：587 个 action-only 怪无 `* motion` → Web `anis` 空 → 占位方块 | **高**（PVF 全量 + 源码 + 模拟；569 全空/18 部分） | **仅建议修，未改产品代码**；不是「已修复」 |
| `[attack action]` 493 个怪未被 Web 读取、`attack motion` 无有效值 674 个 | 高（数据） | 同上，仅建议 |
| `!m.facingLeft` **没有**「反了」的证据；goblin 素材默认朝左 | goblin 高（t82 两张抓帧 + 本次读图复核）；其它怪**未知** | 不支持再改 `!m.facingLeft`；t88 回退正确 |
| 全库 `flipH` 帧 0；monster 负 `scaleX` 1,405 帧（243 `.ani`） | 高（全量数据） | `drawAniAt` 旋转分支未合成 `effFlipX` 目前不触发 flipH 问题，仅对负 scaleX 帧有潜在影响 |
| PC 在攻击中/受击/倒地/死亡后是否重算朝向（R2/R3） | **未实证**（中–高结构链，语义/写入时机未闭合） | 未定位写方向字段的函数；`vt[54]` 返回值值域（0/1/2）未证；需动态断点 |
| `dx===0 → facingLeft=false`（R4）、stay 每 tick 无迟滞 | 代码事实高；PC 未实证 | 仅登记 |
| 多怪种素材默认朝向（R9） | **未验证**（除 goblin）；`.act` 怪 base `.ani` 默认朝向未知 | 需新 dist 抓帧或离线像素判读 |
| PC `.act` 其他语义（`[SUB ANI]`、多段、帧区间 `0 10`） | 未解析 | 仅确认 `[BASE ANI]` 路径与帧统计 |

## 6. 与 t82 / t88 的关系

- t82 只抓了 goblin 两张帧（玩家左→怪朝左、玩家右→怪朝右），t88 据此判「素材默认朝左、`!m.facingLeft` 正确」并回退 03:07 的误改。**本报告不推翻也不外推该结论**：goblin 的两侧朝向证据复核成立；但 t82 只覆盖 goblin 的 stay/attack 素材，**不能推广到全部怪种**。
- 本轮新发现（t82/t88 未涉及）：**动作来源**维度——587 个怪只有 `.act` 动作、Web 完全不解析 `.act`，`anis` 为空 → `renderMonster` 画矩形占位，**根本看不到朝向**。这很可能是用户「朝向不对」体感的最大面（尤其 foreman_gonlinitem 等哥布林副本怪）；**先修 R1（`.act` 解析回填 anis）**，再按 R9 对新 dist 抓帧核对各怪种默认朝向，最后才谈 R2/R3/R4 的转向时机（需 PC 动态证据）。
- 与 t88 一致的未实证项：PC 攻击中/受击/倒地是否重算朝向未定位（主报告 §6）。R5（旋转分支 `effFlipX`）、R6（多 attack action / 回退 stay）、R7（damage2/overturn）为数据/代码事实登记。

## 7. 自检

- 主报告 `docs/reverse/monster-facing-motion.md` 存在、199 行、无连续百分号残留；关键数字与 `t94-facing-stats.json` 一致（`params_total` 1135、`monster_total` 1134、`stay_empty_monster` 603、`action_only_anis_all_empty` 569、`attack_action_block_mobs` 493）。
- `t94-facing-stats.json` 可解析：`motion_samples` 14、`action_only_samples` 4（`web_anis_all_empty` 全 `True`）、`action_source_stats` 含双口径。
- `git status --short -- docs/reverse docs/verify` 仅 `?? docs/reverse/`、`?? docs/verify/`（两目录整体未跟踪）；未改产品源码/测试/dist/PVF/Java。
- 后台 IDA 作业 `pwsh-f5adba6e3ec8411d` 已 kill，遗留的 `ida.exe`（我启动的 PID 6908）已结束；无遗留 `ida/idat` 进程。
