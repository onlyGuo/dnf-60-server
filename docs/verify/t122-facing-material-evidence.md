# t122 验证记录：多怪种素材默认朝向像素级判读（R9 遗留）

> 任务：t122 · 执行者 reverse-ai · 日期 2027-01-02 09:04– · attempt `d08ef457-caee-4b2f-81e0-58391a667bd9`
> 来源：t94 R9 遗留（`docs/reverse/monster-facing-motion.md`）——「素材默认朝左」只验证过 goblin（t82 两帧 + t88 回退），多怪种未做像素级核验；用户 2027-01-02 03:43 实机「怪物朝向不对」。
> 主报告：`docs/reverse/monster-facing-material-table.md`。

## 1. 写范围与产物

| 路径 | 变更 | 大小/数量 |
|---|---|---|
| `docs/reverse/monster-facing-material-table.md` | 新增（主报告：结论 C1–C6、判读表、抓帧交叉验证、修法建议、局限） | 新增 |
| `analysis/facing/verdicts.json` | 15 怪种判读结论 + 逐帧参数 + redEye + basis | 31,752 B |
| `analysis/facing/sprite-stats.json` | 28 个代表帧 IMG 元数据/像素统计 + PNG 路径 | 27,397 B |
| `analysis/facing/sprite-stats-more.json` | 补充 18 帧（damage/down/overturn/attack） | 9,991 B |
| `analysis/facing/red-eye-metric.json`、`overview-stay.png` | 红眼像素左右度量、15 怪 stay 总览 | 4,321 B / 83,094 B |
| `analysis/facing/frames/*.png`、`heads/*.png` | 3× 放大帧（36 张）与头部特写（7 张） | 36 + 7 |
| `analysis/facing/crosscheck/*.png` | t82/t104/t113 抓帧裁剪放大（21 张） | 21 |
| `analysis/facing/tools/*.py` | 只读 PVF/NPK 判读脚本（9 个） | 9 |
| `docs/verify/t122-facing-material-evidence.md` | 本记录（新增） | — |

**未改**：产品源码 / 测试 / dist / PVF / Java / `analysis/ida/*`；只读源码快照见主报告 §7。

## 2. 核心结论（证据等级）

| 结论 | 证据 | 等级 |
|---|---|---|
| 可判读 14 个怪种素材**默认朝右**；无默认朝左 | `analysis/facing/frames/*.png`（3× 放大）+ `overview-stay.png` + `verdicts.json`；多个以红眼像素质心在右半（goblin 右/左=96/39、foreman 18/0、seagab 36/0、botticelli 1782/171、blackscalemoussambani 8172/1323、bantu 系 816/480） | 高（goblin/foreman/botticelli/blackscale/babydragon/beastmasterlooger/kinol/seagab）；中（bantu 系 6 怪） |
| `chiefmong` 正面视角，无法判左右 | stay f0/f1、attack_0 f0/f1、attack_1 f0/f3：正面兜帽长袍，双眼/帽徽/双臂对称 | 未能判定 |
| 当前 `flipX = !m.facingLeft` 让怪背对玩家；正确为 `flipX = m.facingLeft` | `dungeonEngine.ts:6180` 当前仍 `!m.facingLeft`；`monsterAi.ts:683` `facingLeft = dxToTarget < 0`；素材默认朝右推导（玩家左→facingLeft=true→当前 flipX=false 不翻→朝右=背对） | 高 |
| t82 两张抓帧实测是「背对」；t113-x1/x2 同样 | `analysis/facing/crosscheck/t82-atk1-0000-topleft4x.png`（玩家左、哥布林右，红眼/尖牙/木棒在右）、`t82-atk2-0001-monster4x.png`（玩家右、哥布林左，朝左）、`t113-x1-0005-monster4x.png`、`t113-x2-0000-monster4x.png`（玩家左、哥布林朝右） | 高 |
| `[FLIP TYPE]` 全库 0 帧仍成立 | extras tag 直方图：13=0x0D（DAMAGE TYPE）；tag 19/0x13=0；`ani.json` flipH 全空；`ani_parser_v2`/`pvfFormat.ts` 真 0x13 分支未触发 | 高 |
| hit→damage、dead→down 同 flip 与素材一致 | goblin damage1 f0/down f1、babydragon damage1 f0、bantuelite damage f0 均朝右；down 帧横躺/旋转 | 高 |
| 修法（**未落地**）：`!m.facingLeft` → `m.facingLeft`，同步 t88 测试断言/注释 | 见主报告 §4 | 建议 |

**对历史结论的更正**：
- t88 `docs/verify/line-a/t88-monster-facing.md` 的「素材默认朝左、旧 `!m.facingLeft` 正确」**错误**（t82 抓帧读图看反；t82 README §5.3 同错）；t88 03:07 的 `monsterFlipX(m.facingLeft)` 才是正确方向，回退是误回退。
- t94 `docs/reverse/monster-facing-motion.md` §0 R8 / §1 引用的「goblin 默认朝左被 t82 两张抓帧支持」**错误**；其余 t94 结论（R1 `.act` 缺失等）不因此改变。已在这两份文档头部加 t122 更正提示（原文保留）。
- 本轮**未改** `!m.facingLeft`（只读任务）；修复归实现任务。

## 3. 方法摘要

`analysis/pvf/ani.json`（真实 PVF `.ani` 导出）取帧 `images/imageIndex/spriteIndex/flipH/flipV/scaleX/scaleY/rotation` → `analysis/pvf/npk-index.json` 定位 `sprite/<img>` 的 NPK 包与偏移 → `web-client/tools/npk_reader.py`（`parse_img_v2`/`decode_img_frame`，ARGB1555，无翻转）解码像素 → 3× 最近邻放大 PNG（棋盘底、标签）→ 目视判读（头/红眼/牙/吻部/武器在左或右）+ 红眼像素左右分布辅助。抓帧用 PIL 裁剪 4× 放大。

## 4. 复现命令与自检

```powershell
$py = "C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe"
& $py -B analysis/facing/tools/probe_img.py
& $py -B analysis/facing/tools/render_sprites.py
& $py -B analysis/facing/tools/render_more.py
& $py -B analysis/facing/tools/overview_and_metric.py
& $py -B analysis/facing/tools/build_verdicts.py
& $py -B analysis/facing/tools/probe_botticelli_attacks.py
```

自检（详见下方命令结果）：
- `verdicts.json` 可解析：15 怪种、37 帧（14 个 right（high 8 + medium 6）、1 个 unresolved（chiefmong））。
- `overview-stay.png` 目视：15 怪 stay f0 均朝右（chiefmong 正面）。
- 文档无连续百分号残留；`git status --short -- docs/reverse docs/verify analysis/facing` 显示仅本任务新增/修改（docs 目录整体未跟踪；`analysis/facing/` 新增）。
- 未改任何产品源码/测试/dist/PVF/Java。
- 解码失败帧（如实）：`botticelli.img` 仅 spriteIndex 0–6 可解码（24 个 attack action 全部 ≥34 → 攻击动作未能判定）、`blackscalemoussambani.img` 仅 0–6 可解码（damage/down 46/47/50 未能判定）。原因：f12 起数据头部非 zlib `78 9c`，raw deflate 也失败 → 标「未能判定」，未改解码器。
