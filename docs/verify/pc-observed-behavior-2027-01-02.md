# 原版 PC 客户端实机行为观测（2027-01-02，t97）

> 目的：为 2027-01-02 03:43 用户六项实机反馈（怪物朝向、攻速/频次、拾取无动画、城镇双击/Shift 加速、传送门、提示缺失）采集**原版 PC 客户端**（`F:\Project\IdeaProject\dnf60-client\DNF.exe` + `Script.pvf`）的可见行为证据。
> 证据目录：`analysis/capture-pc-obs/`（`tools/` 可复现脚本，`raw/` 60fps 帧序列 / 逐帧 CSV / 截图）。
> 相关：[t4 校准受阻记录](../reverse/tvmp-calibration.md)、[motion-physics.md](../reverse/motion-physics.md)（静态公式，仅作参照）。

## 0. 结论速览

| # | 反馈项 | 本次实测结果 | 证据 |
|---|---|---|---|
| 1 | 城镇移动：按住方向键走速 | **实测约 220 px/s**（640×480 画面坐标） | `raw/exp-town-walk-right/` |
| 1a | 城镇**双击方向键**是否加速/奔跑 | **不加速**：双击+按住 ≈ 228 px/s，与单按 ≈ 220 px/s 一致（误差内） | `raw/exp-town-doubletap-right-02/` |
| 1b | 城镇**按住 Shift** 是否加速 | **不加速**：Shift+右 ≈ 221 px/s，与单按一致；画面无奔跑/冲刺姿态 | `raw/exp-town-shift-right/` |
| 1c | 城镇 vs 副本（洛兰）对比 | **未达成**：本服原版客户端在城镇点击地图「洛兰」后发 `CHANNEL cls=1 id=317`，服务端日志「未实现协议」→ 无法进入副本 | `raw/state-27-map-dbl.png`、`raw/server-log-317.txt` |
| 2 | 怪物朝向（待机/移动/攻击、左/右/背后） | **未达成**（未进入副本，未遇到怪物） | — |
| 3 | 玩家 X/连段间隔、怪物攻击间隔（-17） | **未达成**（未进副本；城镇内按 X 无可见动作） | `raw/exp-town-x-c/` |
| 4 | 拾取表现（掉落/动画/提示） | **未达成**（未进副本，无掉落可拾） | — |
| 5 | 城镇传送门外观/位置/标签/提示；副本门 | **部分**：城镇「格兰之森」场景内未见地面传送门；按 N 打开的 Town Map 是世界地图；悬停洛兰显示区域提示；点击不传送（服务端未实现 317）。副本门未见到。 | `raw/state-23-nkey.png`、`raw/state-29-map-realclick.png`、`raw/map-lolan-crop.png` |
| 6 | 各类提示 | **部分**：底部新手引导提示、NPC 对话文本、系统菜单、Town Map 悬停提示已截图；系统消息/聊天/获得物品/条件不足未触发 | `raw/state-04/05/08/12/29*.png` |

> 一句话：**只有「城镇移动 / 双击 / Shift」这一项取得了可直接对照的定量实测**（结论：PC 城镇普通行走 ≈ 220 px/s，双击与 Shift 均不加速）；其余五项因原版客户端在本服无法进入副本（服务端未实现进入副本流程的 317 号协议）而**未能实测**，不做任何推断。

---

## 1. 环境与启动链路（可复现）

- 服务端：本机 `dnf-cn-server`（Java，PID 6176，2027-01-01 起运行），`/api/portal/status` 返回 200。
- 客户端：`F:\Project\IdeaProject\dnf60-client`（未修改任何客户端文件；`DNF.exe` manifest 为 `requestedExecutionLevel=highestAvailable`）。
- 关键障碍与解法（沿用 t4 结论并已验证）：
  1. DNF.exe 若经 ShellExecute 启动会以**高完整性**运行，普通权限脚本的 `SendInput` 被 UIPI 静默丢弃 → 用**兼容层** `RUNASINVOKER`（`HKCU\Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers` 的 `F:\Project\IdeaProject\dnf60-client\DNF.exe` 值临时追加，结束后恢复原值 `~ DWM8And16BitMitigation HIGHDPIAWARE`）+ `CreateProcessW` 启动，得到 **Medium 完整性** DNF。
  2. 鼠标 UI 用 `PostMessage`（`WM_MOUSEMOVE/LBUTTONDOWN/LBUTTONUP`）驱动：选频道「游戏开始」→ 选角色「游戏开始」→ 进城。`raw/state-01..04.png`。
  3. 键盘：**必须带 `KEYEVENTF_EXTENDEDKEY`（0x0001）** 才能让方向键（VK 0x25/0x26/0x27/0x28）被 DirectInput 识别——本次定位并修复了 t4 中方向键无效的直接原因之一（`vkkey.py`/`keyseq.py` 已修）。ESC（0x1B，非扩展键）可打开系统菜单（`raw/state-08-esc.png`），证明键盘通道有效；方向键修好前移动无效、修好后移动正常（`raw/test-right-02/` vs `raw/test-right-03/`）。
  4. 票据：`POST /api/launcher/login`（凭据运行时从 `config/.db-secrets.txt` 读取，不打印）；返回 `args`，约 5 分钟有效，过期会「连接失败」公告（`raw/probe-15` 同现象见 t4）。
- 启动脚本：`tools/start_client.ps1`（取票 + 兼容层 + CreateProcessW + 等窗口），`tools/stop_client.ps1`（如在，见 README）。
- 本机 Python：普通脚本用 `D:\application\honkTool\cfg\local\Python\pythoncore-3.15-64\python.exe`；需要 cv2/numpy 的跟踪脚本用 `C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe` 且 `PYTHONPATH=C:\Users\86462\AppData\Local\Programs\Python\Python314\Lib\site-packages`。

---

## 2. 测量方法（城镇走速）

1. 录屏：`ffmpeg -f gdigrab -framerate 60 -i "title=地下城与勇士" -t N -pix_fmt rgb24 raw/<exp>/f_%04d.png`（640×480，客户区）。
2. 按键：`tools/keyseq.py "down 0x27; wait 1000; up 0x27"`（SendInput，VK + scancode 双份，方向键带 EXTENDEDKEY）。按键时刻打印到 stdout，与录屏起始时间对齐（脚本中先启动 ffmpeg 再等 0.4–0.5 s 后按）。
3. **镜头滚动**（世界位移的一部分）：`tools/measure_scroll.py <dir> 60 200 160`——取画面上部背景带 y∈[60,200)、对相邻帧做水平一维 SAD 最小平移搜索（±160 px），累计得到镜头滚动像素。输出 `scroll.csv`（`frame,shift,cum_shift,diff_energy`；shift>0 = 画面内容左移，即角色向右）。
   - 注意：城镇里角色**先在屏幕内行走**（此时 scroll=0），到屏幕右侧“跟随线”后镜头才滚动（此时屏幕位置基本不再变，滚动=行走）。
4. **屏幕位移**：`tools/track_cv2_seq.py <dir> <ref_idx> <x0> <y0> <x1> <y1> 30 0.5`——以角色头顶名字标签「Lv.3 DragnSoul」为模板，`cv2.matchTemplate`（TM_CCOEFF_NORMED）在上一帧位置 ±30 px 窗口内序贯搜索；分数 <0.5 的帧标记 `valid=0` 并沿用上一帧。先通过整帧搜索（`track_cv2.py`）确认无跳点。
5. **世界位移 = 屏幕位移（名字标签 x 差）+ 镜头累计滚动**。速度 = 世界位移 / 按住时长（平均）。
6. 误差说明：帧率 60 fps（16.67 ms/帧）、名字标签模板 1 px 对齐、滚动搜索整数像素；单次测量误差估计 ±5–10 px 与 ±2 帧（≈±0.03 s），速度误差约 ±5%。各组用不同方向/起点复核一致。

---

## 3. 项 1：城镇移动速度（实测）

### 3.1 单按右方向键（`raw/exp-town-walk-right/`，150 帧 @60fps）

- 动作：`down 0x27; wait 1000; up 0x27`（按住右方向键 1.0 s）。
- 名字标签 x（`label_cv2.csv`）：起始 f_0010 = **235**；f_0026 起开始移动；f_0059 = 335（停在该处约 f_0059–f_0067）；f_0068 起继续；f_0091 = 423；之后 **424** 停。
  - 屏幕位移：424 − 235 = **189 px**。
- 镜头滚动（`scroll.csv`）：f_0060–f_0068 共 **+31 px**（cum 0→31）。
- **世界位移 = 189 + 31 = 220 px**；名字标签位移帧 f_0032–f_0092（约 1.0 s，含起步/收尾）→ **平均 ≈ 220 px/s**（按住名义 1.0 s 亦为 220 px/s）。
- 对应截图：`f_0010.png`（站中央）、`f_0110.png`（到右侧装备箱旁「Lv.3 DragnSoul」）。
- 现象：角色走到屏幕右侧约名字标签 x≈335（角色中心 x≈385，画面宽 640）时镜头开始跟随滚动；到城镇右边界（名字标签 x≈424）停住。城镇左右边界：`raw/state-25-right-edge.png`、`raw/state-26-left-edge.png`——**走到最左/最右都不会切图**。

### 3.2 按住 Shift + 右方向键（`raw/exp-town-shift-right/`，180 帧 @60fps）

- 动作：`down 0xA0(LShift); wait 100; down 0x27; wait 1500; up 0x27; up 0xA0`。
- 名字标签 x：f_0015 = **205** → f_0064 = 303 → f_0125 = 489 → f_0130 起 **497** 停（(`label_cv2.csv`）；f_0065–f_0075 的 305 平台是镜头滚动段）。
  - 屏幕位移：497 − 205 = **292 px**。
- 镜头滚动：f_0065–f_0075 累计 **+40 px**。
- **世界位移 = 292 + 40 = 332 px**；位移发生在 f_0035–f_0130（约 1.58 s）→ **≈ 210 px/s**（按名义按住 1.5 s 算为 221 px/s；取区间 210–221 px/s）。
- 与单按（≈220 px/s）**一致 → Shift 不加速**；抽查 f_0020.png / f_0150.png 角色为普通行走姿态，无奔跑/冲刺特效。
- 备注：该录屏前 f_0005–f_0010 的标签 x=199 是模板在静止段的误匹配（score 0.63；f_0015 起 score=1.0、x=205 稳定），不计入位移。

### 3.3 双击右方向键 + 按住（`raw/exp-town-doubletap-right-02/`，180 帧 @60fps）

- 动作：`tap 0x27 35ms; wait 70; down 0x27; wait 1300; up 0x27`（在 70 ms 内双击后保持按住，覆盖 DNF 判定“双击进入奔跑”的常见窗口）。
- 名字标签 x（`label_seq.csv`）：f_0020 = **215** → f_0025 起动 → f_0055 = 310（f_0056–f_0079 停在 **315**，对应镜头滚动段）→ f_0080 起继续 → f_0110 起 **427** 停。
  - 屏幕位移：427 − 215 = **212 px**。
- 镜头滚动：f_0056–f_0080 累计 **+85 px**。
- **世界位移 = 212 + 85 = 297 px**；位移发生在 f_0025–f_0110（约 1.42 s）→ **≈ 209 px/s**（按名义按住 1.3 s 算为 228 px/s；取区间 209–228 px/s）。
- 与单按（≈220 px/s）**一致 → 双击方向键不加速、不进入奔跑**。抽查 f_0100.png / f_0150.png：角色普通行走姿态，无冲刺/残影/奔跑速度值。
- 补充对照：`raw/test-right-03/`（修好 EXTENDEDKEY 后从城镇右侧按住右 1.0 s）：镜头直接滚动 **152 px**（无屏幕位移，角色已在跟随线）→ 152 px / 约 0.70 s（f_0026–f_0067 有位移帧，含滚动起止滞后）≈ 217 px/s，与上面三组一致。
- 早期失败样本（保留对照）：`raw/exp-town-doubletap-right/`（角色已在最右边界，按键后画面不动，scroll=0）；`raw/test-right-01/`、`raw/test-right-02/`（方向键未带 EXTENDEDKEY 时无效，画面静止）。

### 3.4 城镇 vs 副本

- **未能在原版客户端进入副本**（详见 §5）：城镇地图点击洛兰后服务端日志 `未实现协议 CHANNEL cls=1 id=317`，客户端停留在地图界面。因此**副本内走速 / 奔跑（PC 副本里 Shift 或双击是否奔跑）没有实测**。
- 静态参照（仅作待证）：`docs/reverse/motion-physics.md` 列城镇/冲刺走速常量 143/286 px/s 等，但那是 EXE 内部常量与单位体系，和本次 640×480 可见像素的 ≈220 px/s 不能直接等同；**不要拿本次 220 px/s 去反推内部常量**。

**对用户反馈 #4 的意义**：PC 原版城镇中**双击方向键不加速、按住 Shift 不加速**，普通行走平均约 **220 px/s**（640×480 画面像素）。如果 web 端在城镇双击方向键会加速/奔跑，则与 PC 不一致，应去掉城镇的该加速。（端口数值请 web 侧自行按其画面比例对照；本次未测 web。）

---

## 4. 项 2/3/4：怪物朝向、攻速频次、拾取——**未达成（无实测）**

- 原因：无法进入副本（在城镇里没有遇到任何怪物、没有掉落物、没有攻击目标）。原版用户此前 03:39 的日志曾有 `START_GAME tutorialDone=1` → `SELECT_DUNGEON id=2` → `进入副本 2`（服务端 `logs/server.log` 2027-01-02T03:39:44–46，来自上一个客户端会话），说明本服**有能力**进入副本 2（洛兰），但本次从城镇 UI 没走通这条路径（见 §5 的尝试记录），因此没有采集到副本内画面。
- 城镇内能否攻击/跳跃（`raw/exp-town-x-c/`，239 帧 @60fps）：动作 `tap 0x58(X) ×2 → tap 0x43(C) → tap 0x58 ×3`，间隔 400–500 ms 连按；抽查 f_0015/f_0080 等帧，角色始终站立、无攻击/跳跃姿态。**城镇内 X/C 无可见动作**（或城镇不允许战斗动作）。因此也无法用城镇当替代测攻击频次。
- 结论：反馈 #1（怪物朝向）、#2（攻速/频次）、#3（拾取动画）**本次未取得原版 PC 实测证据**，不得据本站文档下结论；保留为待测项。

---

## 5. 项 5：城镇传送门 / 地图 / 副本入口（部分实测）

### 5.1 城镇「格兰之森」场景内

- 场景（`raw/state-04.png`、`state-21.png`）：画面中有 NPC「赛丽亚」（中央偏上，y≈200）、「破烂的铁质金库」（左下宝箱）、「邮件箱」（右侧箱子）、顶部右侧「ch11 格兰之森」+「决斗场」按钮。**没有看到带名称/特效的地面传送门**（左右两侧走了个遍，走到边界也没有传送/切图：`state-25-right-edge.png`、`state-26-left-edge.png`）。
- 位置/外观/标签/提示：该城镇场景内**未见**类似 PC 常见的门形传送阵；可能本城镇的出口通过「N 地图」界面，而非场景内传送门（或本次角色未解锁对应区域）。

### 5.2 「N」键 Town Map（世界地图界面，`raw/state-23-nkey.png`）

- 按 `N`（VK 0x4E）打开，标题「Town Map」，左上两个搜索栏（「搜索地区名」「时空之门」样式）、右上关闭 X 与「回到角色」下拉；底图为世界地图（格兰之森、洛兰、艾尔文防线、赫顿玛尔、西海岸、天空之城、天帷巨兽、万年雪山、诺斯玛尔、暗黑城等）。
- 地图上各区域图标（带红叉交叉剑）：当前所在地「格兰之森」高亮为金框；**洛兰**位于画面约 (530,285) 的交叉剑图标、下方文字「洛兰」（`raw/map-lolan-crop.png` 放大）。
- **悬停提示**：真实鼠标移到洛兰图标上，弹出黑底白字 tooltip（`raw/state-29-map-realclick.png`）：
  - `Lv1~Lv2`
  - `洛兰`
  - `洛兰深处`
  - `比尔马克帝国试验场`
  - `黑暗玄廊`
  即该区域的「推荐等级+副本名列表」提示。
- **点击/双击洛兰不传送**：`PostMessage` 单击、双击、真实鼠标单击/双击图标与文字（`raw/state-27/28/29/30/31*.png`）后，画面仍停留 Town Map；期间服务端仅出现一条：
  - `2027-01-02T03:57:51.629 WARN ... 未实现协议 CHANNEL cls=1 id=317 len=16 99 3B 56 FA D7 29 8C BC E6 F3 30 E6 ED EA AD B4`
  - 解密后 `a12=05 00 00 00 02 00 00 00 00 00 00 00 00 00 00 00 00`（见 `raw/server-log-317.txt`）。
  - 服务端没有 317 的 handler → 客户端收不到回应/不下发副本选择界面 → 无法进副本。**这是本次「进不了洛兰」的直接阻塞**。
- 对比 `1_16_SELECT_DUNGEON.js`（id=16，请求 u16 副本 + u8 难度 + u8 模式）——之前 03:39 那次能发 16 进副本 2；推测 317 是地图界面点击区域后 A12 客户端新增的「区域选择/城镇切换」类请求，服务端尚未实现（本次不改服务端代码）。

### 5.3 副本房间门

- 未进入副本，**未观测**。记录为待测。

---

## 6. 项 6：提示显示（部分实测）

| 提示类型 | 实测画面 | 说明 |
|---|---|---|
| 底部引导提示（黄色！圆形图标 + 文本条） | `raw/state-04.png`、`state-21.png` | 文本「请点击赛丽亚完成任务，并接受奖励。」；左侧有「!」图标、右侧有「X」关闭；持续显示在城镇底部（引导态）。 |
| NPC 对话文本 | `raw/state-05.png`、`state-12-dialog2.png` | 点赛丽亚弹出对话框：左侧赛丽亚立绘；文本「赛丽亚·克鲁敏 / 好感度：」「您好！我叫赛丽亚。我来到这里，是为了帮助那些有困难的冒险…」；左上聊天/任务面板「与赛丽亚的初次见面」、右侧「进行中的任务 (0)」；「已接取任务」列表有 主线-铁匠林纳斯、已完成-已完成任务、重复-铜牌升级/银牌升级。 |
| 系统菜单（ESC） | `raw/state-08-esc.png` | 纵向菜单：游戏设置 / 键盘设置 / 选择角色 / 选择频道 / 返回城镇 / 结束游戏。 |
| NPC 右键菜单 | `raw/state-11-dialog.png` | 「赛丽亚·克鲁敏」标题 + 对话 / 物品店 / 学习技能 / 任务 / 商城 / 设置二级密码。 |
| 商店/装备栏窗口 | `raw/state-15-quest.png` | 点物品店后弹出「赛丽亚克鲁敏 商店」与「装备栏(I)」（物品栏/装扮/宠物、装备/消耗品/材料/副职业/任务；金币 9、代币券 0、重量）。 |
| Town Map 悬停 tooltip | `raw/state-29-map-realclick.png` | 见 §5.2。 |
| 世界地图上的任务/NPC 标记 | `raw/state-23-nkey.png` | 地图上「艾尔文防线」「西海岸」等处有黄色「!」/「?」标记和头像小图标。 |
| 聊天栏/系统消息/获得物品/条件不足提示 | — | **未触发**：城镇引导流程短、未进副本无掉落；城镇内未见公共聊天消息与系统公告（本次会话无其他玩家）。未实测。 |
| 连接失败公告 | t4 已见（`analysis/capture/raw/probe-15.png`） | 票据过期进频道时弹「连接失败！请稍候几分钟再登陆 不便之处，敬请谅解」。 |

---

## 7. 未达成项与原因汇总

| 项 | 状态 | 阻塞/原因 | 可继续的方向 |
|---|---|---|---|
| 1c 城镇 vs 副本走速（含 PC 副本奔跑） | 未测 | 城镇地图点洛兰发 `cls=1 id=317`，服务端「未实现协议」→ 进不去副本 | 服务端补 317 handler（或由服务端/脚本按 `SELECT_DUNGEON` 路径引导进副本 2）；或复用 03:39 会话的进副本方式 |
| 2 怪物朝向 | 未测 | 同上（无副本 → 无怪物） | 进副本后 60fps 录屏 + 逐帧标注；多只怪、左右/绕后 |
| 3 攻速/攻击频次 | 未测 | 同上；城镇内 X 无可见动作 | 副本内连续按 X 录屏，帧间隔测量；怪物两次 -17 需服务端/客户端包日志 |
| 4 拾取表现 | 未测 | 无掉落 | 副本内击杀后录屏 + 走近/点击/拾取键 |
| 5 城镇传送门 | 部分：Town Map 布局/悬停提示已截图；城镇场景内未见地面传送门；点洛兰不传送 | 317 未实现 | 进副本前先测完城镇→副本切换表现；进场后可看副本房间门 |
| 6 提示 | 部分（见 §6 表） | 系统消息/获得物品/条件不足未触发 | 副本内击杀/拾取/条件不满足操作时录屏 |

> 本次未修改服务端代码（不在本任务写范围），只记录阻塞。

---

## 8. 复现步骤（最短）

```powershell
# 0) 前提：本机服务端 8080 在跑；DNF 无残留进程；不动用户桌面 Chrome
# 1) 启动原版客户端（临时 RUNASINVOKER + 取票 + CreateProcessW；脚本内不打印凭据）
& F:\Project\IdeaProject\dnf-60-server\analysis\capture-pc-obs\tools\start_client.ps1
# 2) 进入城镇：PostMessage 点两次「游戏开始」（选频道 → 选角色）
$py = 'D:\application\honkTool\cfg\local\Python\pythoncore-3.15-64\python.exe'
& $py F:\Project\IdeaProject\dnf-60-server\analysis\capture-pc-obs\tools\postmsg.py click 321 448
Start-Sleep 5
& $py F:\Project\IdeaProject\dnf-60-server\analysis\capture-pc-obs\tools\postmsg.py click 321 448
# 3) 测速：激活窗口 → 录屏 → 按键（先录屏后台启动，再按键）
& $py ...\tools\drive.py fg
$ff = (Get-Command ffmpeg).Source
$dir = 'F:\Project\IdeaProject\dnf-60-server\analysis\capture-pc-obs\raw\exp-town-walk-right'
Start-Process $ff -ArgumentList '-hide_banner','-loglevel','error','-f','gdigrab','-framerate','60','-i','title=地下城与勇士','-t','2.5','-pix_fmt','rgb24','-y',"$dir\f_%04d.png" -WindowStyle Hidden
Start-Sleep -Milliseconds 500
& $py ...\tools\keyseq.py 'down 0x27; wait 1000; up 0x27'
# 4) 分析
$env:PYTHONPATH='C:\Users\86462\AppData\Local\Programs\Python\Python314\Lib\site-packages'
& 'C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe' ...\tools\measure_scroll.py $dir 60 200 160 "$dir\scroll.csv"
& 'C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe' ...\tools\track_cv2_seq.py $dir 10 235 213 335 233 30 0.5 "$dir\label_seq.csv"
# 5) 收尾：关 DNF、恢复注册表
Get-Process DNF | Stop-Process -Force
Set-ItemProperty 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers' -Name 'F:\Project\IdeaProject\dnf60-client\DNF.exe' -Value '~ DWM8And16BitMitigation HIGHDPIAWARE'
```

---

## 9. 环境副作用与清理

| 项 | 状态 |
|---|---|
| 自启 DNF 进程 | 已全部 `Stop-Process -Force`（最后 PID 24628）；当前无 DNF 进程 |
| 注册表兼容层 | 已恢复原值 `~ DWM8And16BitMitigation HIGHDPIAWARE`（原值存档：`raw/registry-layer-original.txt`；带 RUNASINVOKER 的临时值存档：`raw/registry-layer-with-runasinvoker.txt`） |
| 服务端 Java（PID 6176） | 任务开始时已在运行（**非本轮启动**），未停止，保持原状 |
| 用户桌面 Chrome | 未操作 |
| PC 客户端文件 / `game-files` | 未修改（`git status` 中 `client-patch-ch12/manifest.json` 等改动为其它队友/前序工作，非本任务） |
| 凭据 | `config/.db-secrets.txt` 仅运行时读取，未输出；`raw/last-launch-args.txt` 含本地账号与一次性票据，**不外传、不提交** |
| 证据体积 | 约 425 MB（多组 60fps PNG 帧序列）；`analysis/capture-pc-obs/.gitignore` 已排除大文件与票据文件 |
| UAC 弹窗 | 本任务未做提权尝试；收尾时 `Get-Process consent` 为空（无残留） |

---

## 10. 证据索引（`analysis/capture-pc-obs/`）

| 路径 | 内容 |
|---|---|
| `tools/start_client.ps1` | 取票 + 临时 RUNASINVOKER + CreateProcessW 启动 + 等窗口（复现入口） |
| `tools/vkkey.py` / `tools/keyseq.py` | SendInput 键盘（VK+scan，方向键带 EXTENDEDKEY；keyseq 支持 down/up/tap/wait 序列） |
| `tools/postmsg.py` | PostMessage 鼠标（驱动 UI：选频道/选角色/点 NPC/点地图） |
| `tools/drive.py` / `tools/activate_and_click.py` | 激活窗口；真实鼠标（SetCursorPos 先移后点） |
| `tools/measure_scroll.py` | 背景水平滚动（镜头滚动）逐帧测量 → `scroll.csv` |
| `tools/track_cv2.py` / `track_cv2_seq.py` | cv2.matchTemplate 跟踪角色名字标签（全局 / 序贯 ±win）→ `*_cv2.csv` / `*_seq.csv` |
| `tools/track_actor.py` / `track_label.py` / `track_name_label.py` | 早期模板/亮像素跟踪尝试（效果差，保留） |
| `raw/exp-town-walk-right/` | ★ 单按右 1.0 s：150 帧 + `scroll.csv` + `label_cv2.csv`（235→424，滚动+31 → 220 px） |
| `raw/exp-town-shift-right/` | ★ Shift+右 1.5 s：180 帧 + `scroll.csv` + `label_cv2.csv`（205→497，滚动+40 → 332 px） |
| `raw/exp-town-doubletap-right-02/` | ★ 双击右+按住：180 帧 + `scroll.csv` + `label_seq.csv`（215→427，滚动+85 → 297 px） |
| `raw/exp-town-hold-right-3s/` | 角色在最右边界按住右 3 s：画面不动（边界，无位移） |
| `raw/exp-town-doubletap-right/` | 角色在最右边界双击：画面不动（对照） |
| `raw/exp-town-x-c/` | 城镇内 X×2 → C → X×3：239 帧，无可见动作 |
| `raw/test-right-01..03/` | 方向键调试录屏（01/02 无 EXTENDEDKEY 无效；03 修正后从右侧直接滚动 152 px） |
| `raw/state-01..32*.png` | 各阶段抓帧：选择频道/角色、城镇、ESC 菜单、NPC 对话、商店、N 地图、悬停提示、地图点击前后、左右边缘 |
| `raw/map-lolan-crop.png` | 地图洛兰区域放大（图标 (530,285)、文字） |
| `raw/server-log-317.txt` | 点击洛兰后服务端 `未实现协议 id=317` 日志摘录 |
| `raw/summary.csv` | 三组测速汇总（位移、耗时、速度） |
| `raw/last-launch-args.txt` | 最近一次启动参数（含票据；敏感，仅本地） |

复现方法详见 `analysis/capture-pc-obs/README.md`。
