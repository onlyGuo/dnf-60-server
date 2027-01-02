# 原版 PC 客户端动态实测：过关/击杀慢动作与 Finish 系统（t152，2027-01-02）

> 承接 t149 静态分析：[dungeon-clear-slowmotion.md](../reverse/dungeon-clear-slowmotion.md)（`etc/finishsystem.etc` 的 Finish 时间流速系统，触发绑定未定）。
> 证据目录：`analysis/capture-pc-finish/`（新目录，不覆盖旧目录）。本轮未改 Java/脚本/PVF/game-files/产品源码/DB；服务端 java 6176 未重启、未停止；用户正在使用电脑（Borderlands 4），抢前台操作已按 captain 指示停止。
> 环境：`F:\Project\IdeaProject\dnf60-client\DNF.exe`（PID 8692，保留运行未关闭）+ 本机 java 服务（PID 6176）。

## 0. 结论速览

| 项目 | 状态 | 结论 |
|---|---|---|
| 进入洛兰副本 | ✅ 成功（本轮） | 18:37:50 `1:15 START_GAME tutorialDone=1` → 18:37:53 `1:16 SELECT_DUNGEON id=1 diff=0 mode=0` → `进入副本 1 难度 0 房间数 6 Boss 1 2`。路径沿用 t123：赛丽亚房间向下出横门 → 艾尔文防线 → 右走 → `D_Elvengard` 的 `(-1,-1)` 地下城入口门 → 选择界面 → Space。 |
| 战斗进展 | ⚠️ 仅首间房 | 洛兰首间房击杀哥布林（画面连击杀伤率 81% A 评分 → 95% S 评分，`raw/s28-fight2.png`、`raw/s29-fight3.png`）；**未到第二间房、未到 Boss 房、未通关**（无 `1:48 MOVE_MAP` 日志；小地图显示当前右上房间、左侧「?」、右下 Boss 房牛头图标）。 |
| 慢动作 / 时间冻结 / Finish 演出 | ❌ 未观察到 | 已到达的首间房战斗段没有出现变慢、冻结、黑边、扫描、灰度、镜头推拉、震动；`raw/s27..s34*.png` 与 run1/run2 录屏均无。**因未到 Boss 房/未过关，无法证伪 finishsystem 的 Finish 演出存在性**。 |
| 时间流速（Frida 动态证据） | ✅ 主循环/帧率统计已实测；内部计时器未测 | Frida hook `timeGetTime`、`sub_46B0A0`(0x46B0A0 帧率统计)、`sub_38DDDA0`(0x38DDDA0 主 tick) 成功。**DNF 前台时主 tick 稳定 ≈196–245/s；首间房战斗/击杀前后无任何骤降再恢复**。DNF 失焦时主 tick 降到 0–51/s（captain 指示停止抢前台、用户切回 Borderlands 4 后），这是焦点效应、**不能当过关慢动作**。`effect_timer`/`object_timer` 的 Set/Speedup 执行未 hook 到。 |
| 0:31 → 1:49 → 0:34/0:35 → 1:72/1:73/1:74 时序 | ❌ 本轮未获取 | 未到 Boss 房 → 无 `0:31`；本轮服务端日志没有这些协议的收发时刻。**仅有一条历史旁证**（12:08–12:10 另一会话，非本轮）：`12:10:23.844 Boss 房清空，发 0:31 请求评分` → `12:10:24.046 通关结算`（相隔 202 ms，即服务端 `playResult` 收 `1:49` 后发 `0:34`/`0:35` 的时刻）→ `12:10:31.242` 回城；该会话有多次 `MOVE_MAP` 记录。见 §4。 |
| 翻牌交互 | ❌ 未到达 | 未触发结算窗口，无翻牌。 |

> 一句话：**本轮只走到洛兰首间房并击杀了部分哥布林，没有到达 Boss 房/通关，因此没有观察到过关慢动作或 Finish 演出，也没有拿到 0:31→1:49→0:34/0:35 的时序**；但已建立并验证可用的动态采集管线（60fps 录屏 + Frida 时间源/主 tick hook），并记录了 DNF 失焦降频这一必须与慢动作区分开的现象。

---

## 1. 本轮时间线（实测，2027-01-02）

| 时间 | 事件 | 证据 |
|---|---|---|
| 17:35 | 第一次启动，17:39:40 才连上频道，票据已过期（`LOGIN 校验失败 账号=admin`） | logs/server.log |
| 17:43:54 | `restart_and_enter.ps1`：新票据 + 启动 DNF（PID 8692）；17:44:53 `1_4_SELECT_CHARACTER 进入游戏 DragnSoul Lv3 城镇 1 区域 1` | `raw/restart-enter.log`、`raw/s04-after-enter.png` |
| 17:49:15–16 | 引导 flags 40/41 变更（期间误按 M 打开任务手册/个人信息，后关闭） | logs/server.log |
| 18:31:42 | 第一次触到 `(-1,-1)` 门 → `1_15 START_GAME tutorialDone=1`，选择界面出现；**约 30.5s 后自动 `1_142 LEAVE_DUNGEON_SELECT`（18:32:13）**。之后两次同样（18:35:21→18:35:51、18:36:34→18:37:05），都是选择界面 30 秒自动退出 | logs/server.log |
| **18:37:50.744** | 第 4 次 `1_15 START_GAME tutorialDone=1` | logs/server.log |
| **18:37:53.557** | `1_16 SELECT_DUNGEON id=1 diff=0 mode=0`（在同一次驱动内触门后等约 2.2 s 再按 Space，赶在 30 s 超时前） | logs/server.log |
| **18:37:53.719** | `进入副本 1 难度 0 房间数 6 Boss 1 2` | logs/server.log |
| 18:37:56.869 | `未实现协议 CHANNEL cls=1 id=321 len=0`（不影响） | logs/server.log |
| 18:38–18:44 | 首间房战斗：左走靠近哥布林、连续 X 攻击（输入间隔 220/190 ms）、画面 81% A → 95% S；期间录屏 run1 自 18:33:20 开始 | `raw/s27-fight1.png`、`s28-fight2.png`、`s29-fight3.png`、`s30-now.png` |
| 18:44–18:50 | 首间房内探索出口：右走 3s×2、上+左走、左走；未出现 `1:48 MOVE_MAP`；小地图：当前右上房间、左侧「?」、右下 Boss 房 | `raw/s31..s34*.png`、`shots/minimap-s33.png`、`shots/minimap-s34.png` |
| 18:45:22 | 第二轮录屏 run2 + timehook2 启动（第一轮 run1/timehook 于 18:43:21/18:43:26 自然结束） | `frames/run2.mp4`、`raw/timehook2.jsonl` |
| 18:50:40 起 | DNF 失焦（按 captain 指示停止抢前台 / 用户回 Borderlands 4），主 tick 从 ~210/s 降到 0–51/s | `raw/timehook2-summary.txt` |
| 18:55:23 | run2 与 timehook2 自然结束；无残留采集进程 | `frames/run2.mp4`、`raw/timehook2.jsonl` |

### 1.1 本轮总结的最大障碍（与执行有关）

- **选择界面只有约 30 秒**：4 次触门中前 3 次都在约 30.5 s 后被服务端 `1_142 LEAVE_DUNGEON_SELECT` 自动回城。要在触门后 2–3 s 内按 Space（同一个进程序列里完成）才进得去；第 4 次成功。
- **用户正在用电脑**：前台长期被 Borderlands 4 占用。我先用 `SwitchToThisWindow` / `SetForegroundWindow` / `AttachThreadInput` 并保持焦点，才能把按压送达 DNF（`raw/s14..s29` 是在保焦点时成功驱动的）；这会短暂打断用户游戏。captain 通知后已**停止任何抢前台/发键操作**，只保留后台 ffmpeg 与 Frida timehook 采集。

---

## 2. 慢动作 / Finish 演出观测

### 2.1 已到达范围内：未观察到

- 首间房战斗（`raw/s27-fight1.png`、`s28-fight2.png`、`s29-fight3.png`、`s30-now.png`、`s33-explore.png`、`s34-left-edge.png`）与两段 60fps 录屏（`frames/run1.mp4`、`run2.mp4`）均未出现：慢动作、时间冻结、黑边（Finish_black_bar）、扫描（StartScan）、灰度（SetGrayScale）、镜头推拉（MoveToInside/Outside）、震动（Shake）、Success 图（Finish_Success）、RewardBuff。
- **逐帧抽检**：`shots/run1-t040.png`（城镇）、`run1-t120.png`（Map Select 标题）、`run1-t200.png`（洛兰选择界面）、`run1-t300/360/420/450.png`（18:38:20–18:40:50，进副本后尚未开打的「0% 连击杀伤率 F 评分」站立画面）、`run1-t520.png`（≈18:42:00，角色正与 3 只哥布林交战）、`run1-t560.png`（≈18:42:40，「81% 连击杀伤率 A 评分」战斗）——与实况截图 `s28-fight2.png`（18:42:11，81% A）一致。**录屏含真实的战斗画面，未见冻结**。（此前曾误以为 t300 段与实况矛盾，经核对时间戳：战斗始于 ≈18:41，t300/t450 早于战斗。）
- run2 抽帧 `shots/run2-t150.png`（≈18:47:52，95% 连击杀伤率 S 评分、角色在右侧）与实况 `s32/s33` 一致。
- 结论：在**首间房**内没有任何全局或局部时间变慢/演出。**Boss 房击杀 / 通关 / 结算窗口前后是否有 Finish 演出：未测**。

### 2.2 录屏有效性说明

- `ffprobe`：`run1.mp4` 640×480、600 s、25,193 帧（平均 41.99 fps，**未达到 60 fps 目标**）；`run2.mp4` 600 s、21,711 帧（平均 36.2 fps）。受 gdigrab 抓帧开销/前台切换影响，**不能用作逐帧毫秒级时间测量**，只能作定性画面证据（帧间隔用 `frames/run1-ffmpeg.log`、`run2-ffmpeg.log` 的 `pts_time`）。
- 有效截图（单帧，实时抓取）：`raw/s14..s34*.png`。
- 录屏内容核验：run1 t520≈18:42:00（角色与 3 只哥布林交战）、t560≈18:42:40（81% A）与实况一致；run2 t150≈18:47:52（95% S）与实况一致。**未见录屏冻结**。
- 注意：18:50:37 之后 DNF 失去前台（停止抢前台/用户切回 Borderlands 4），`timehook2` 的 tick 降至 0–51/s；该段的画面/帧率不代表正常前台游戏状态。

---

## 3. 时间流速动态证据（Frida）

### 3.1 方法（脚本 `tools/frida_timehook.py`）

- 环境：Frida **17.32.3**（`pip install frida` 到 `D:\application\honkTool\cfg\local\Python\pythoncore-3.15-64`；原 venv 的 frida 16.7.19 目录已不在）。`frida.attach(8692)` 成功（RUNASINVOKER 使 DNF 为 Medium 完整性）。
- hook 点（均在 DNF.exe 主模块基址 0x400000 + 文件偏移；模块内地址直接 VA）：
  - `winmm!timeGetTime`（`Module.findGlobalExportByName`，Frida 17 需要 Global 版）— 每次返回累计 `tgtd`（时间推进 ms）与调用次数 `tgtc`；
  - `sub_46B0A0`（0x46B0A0，帧率/耗时统计主函数，t149 §3.3）— 计数 `fpsc`；
  - `sub_38DDDA0`（0x38DDDA0，主循环 tick，t149 §3.3）— 计数 `tickc`。
- 每 100 ms 聚合一次写入 JSONL：`raw/timehook.jsonl`（run1，18:33:25–18:43:26，600 s，5925 行）、`raw/timehook2.jsonl`（run2，18:45:27–18:54:44，约 9 分 17 秒，4402 行）。摘要 `raw/timehook-summary.txt`、`raw/timehook2-summary.txt`（脚本 `tools/analyze_timehook.py`）。
- 挂钩成功日志：`{"kind":"hooked","what":"timeGetTime","at":"0x75be8e80"}`、`hooked sub_46B0A0(fps) at 0x46B0A0`、`hooked sub_38DDDA0(tick) at 0x38DDDA0`、`init base 0x400000`（`raw/timehook-test.jsonl` 亦有）。

### 3.2 结果

**run1（18:33:25–18:43:26；含城镇→选图→进副本→首间房战斗）**
- 每秒主 tick：`min=22 p10=168 median=196 max=257`（`raw/timehook-summary.txt`）。
- 低 tick 段（≤ median/4）：只有最开始的 18:33:25（1 s）和最后的 18:43:26（1 s）——**首尾采集边界**。
- 18:33:25–18:34:16 约 120–165/s；18:34:17 起升到 ≈235–245/s；18:38（进副本后）≈190–200/s。**18:37:50–18:37:56（START_GAME→SELECT_DUNGEON→进入副本）和 18:38–18:43（首间房击杀）期间没有「骤降再恢复」**。
- 这些变化是场景/帧率档位变化（城镇/地图界面/副本），幅度 20–40%，不是时间缩放；且没有出现接近 0 的谷。

**run2（18:45:27–18:54:44；首间房探索→停止抢前台后失焦）**
- 每秒主 tick：`min=0 p10=3 median=207 max=225`。
- 低 tick 段：
  - `18:45:27–18:45:41`（15 s）— 刚开始时 DNF 尚在后台（tick 4–34/s）；
  - `18:45:43–18:50:37` 稳定 203–225/s（前台，探索房间）；
  - `18:50:40–18:55:09`（270 s）— **0–51/s**；与我方停止抢前台/用户切回 Borderlands 4 的时刻一致（18:50:37 前 DNF 在前台）。
- **关键区分**：DNF 失焦后主 tick 会掉到个位/几十每秒——这是 Windows 前台/帧率节流（失焦暂停渲染），**不能当「过关慢动作」**。反过来，DNF 前台时的 190–245/s 主 tick 在已录段内没有任何慢动作特征。

**未测/未 hook**：`effect_timer` / `object_timer` 的 `Set`/`Speedup`/`SlowDown` 执行器（t149 未能静态定位），因此**不能直接读出「时间流速比」值**；`sub_46B0A0` 的帧率比值（`flt_181C3EC` 等）也未单独记录；`timeGetTime` 只是被调用频率/返回值统计，不能看到游戏是否在别处对返回值做倍率。基于主 tick 稳定这一事实，可以确认**本轮首间房击杀期间没有全局主循环时间缩放**。

---

## 4. 协议时序（本轮未获取；历史旁证）

### 4.1 本轮（未到 Boss 房 → 无 0:31）

本轮日志只有：
```
18:31:42 START_GAME tutorialDone=1 / 18:32:13 LEAVE_DUNGEON_SELECT
18:35:21 START_GAME / 18:35:51 LEAVE_DUNGEON_SELECT
18:36:34 START_GAME / 18:37:05 LEAVE_DUNGEON_SELECT
18:37:50.744 START_GAME tutorialDone=1
18:37:53.557 SELECT_DUNGEON id=1 diff=0 mode=0
18:37:53.719 进入副本 1 难度 0 房间数 6 Boss 1 2
18:37:56.869 未实现协议 CHANNEL cls=1 id=321 len=0
```
无 `0:31 BOSS_DIE_RANK_REQ` 发送、无 `1:49 SET_PLAY_RESULT`、`0:34 PLAY_RESULT`、`0:35 CLEAR_REWARD`、`1:72/1:73/1:74`；本轮**没有抓 TCP/WS 包**（未起抓包工具，服务端日志是唯一时间来源）。**慢动作相对 0:31/1:49/0:34/0:35 的位置无法标定**——因为既没有到 Boss 房，也没有观察到慢动作。

### 4.2 历史旁证（非本轮；仅供后续对齐时参考）

`logs/server.log` 的 12:08–12:10 段（另一会话，账号 admin，角色 DragnSoul，频道 12 C7207；不是本轮 PID 8692 会话）：
```
12:08:48.587  START_GAME tutorialDone=1
12:08:50.122  SELECT_DUNGEON id=1 diff=0 mode=0
12:08:50.138  进入副本 1 难度 0 房间数 6 Boss 0 2
12:09:04.889  MOVE_MAP -> 1 0 mapId 12 revisit false
12:09:36.204  MOVE_MAP -> 0 0 mapId 3 revisit true
12:09:38.775  MOVE_MAP -> 0 1 mapId 8 revisit false
12:09:54.325  MOVE_MAP -> 0 2 mapId 14 revisit false
12:10:23.844  Boss 房清空，发 0:31 请求评分
12:10:24.046  通关结算 副本 1 难度 0 评分 105 分数 99 a12(99+0) len=16
12:10:31.242  EPLP_COMMAND USERINFO mode=0
12:10:31.246  回城（after-clear） 1 2 568 249
```
- 可读出的时序：`0:31`（服务端）→ 202 ms 后 `1:49 SET_PLAY_RESULT` 到达并触发 `0:34`/`0:35`（服务端日志「通关结算」在 `playResult` 中 `sendClear` 时刻）→ 7.2 s 后 EPLP 回城（`1:75`）。
- 这次会话的 `MOVE_MAP` 序列可推路径：起始房 → (1,0) → (0,0) → (0,1) → (0,2)（Boss 房，坐标 (0,2)），说明洛兰 6 房的地图布局是可清完推进的（t123 那次是 Boss 0 2；本轮是 Boss 1 2，说明每次进入副本房间布局/编号会变化或与进入方式有关）。
- **该历史段没有任何视频/慢动作时间标记**，且不是本轮实测；只能作为「0:31→1:49 约 0.2 s」的参考。

---

## 5. 未达成项、阻塞与下一步

| 项 | 未达成 | 原因 | 下一步（后台可行） |
|---|---|---|---|
| 到达 Boss 房 / 通关 | 只到首间房 | 用户占用电脑，按指示停止前台输入；首间房清怪后未找到出口门（未确认房间清空；无 `1:48 MOVE_MAP`） | 待用户空闲（idle 检测见 `tools/idle_watch.py`）或有授权时：继续清首间房残余怪物 → 找门（小地图问号房是未访问，Boss 牛头在右下）→ 逐房推进 → Boss 房 (1,2) 杀 Boss → 触发 `0:31` |
| 观察慢动作 / Finish | 未观察到 | 未到触发点（Boss 房/过关） | 到 Boss 房并在 **0:31 前后**保持 60fps 录屏；同时对 `CNRDPlayDungeonResultWindow`（vftable 0x12f0194）/结算窗口构造、`0:34`/`0:35` 收包处下 Frida hook 做时间线 |
| 直接读 effect_timer/object_timer | 未测 | Finish 解释器执行器静态未定位（t149）；本轮只 hook 了时间源/主 tick | 继续 IDA 定位 `finishsystem.etc` 读取方/执行器（t151 reverse-ida 并行），或静态在 `sub_4807C0` 字符串 key 解密处断到 `etc/finishsystem.etc` 加载 |
| 0:31→1:49→0:34/0:35→1:72/1:73/1:74 时序 | 本轮未获取 | 无 0:31（未到 Boss 房）；未起抓包 | 到 Boss 房后用服务端日志（`Boss 房清空，发 0:31` / `通关结算` / `回城（after-clear）`）+ 本地 TCP 回环抓包（或 client Frida hook send/recv）对齐；用视频时间戳标慢动作相对位置 |
| 翻牌交互 | 未到达 | 同上 | 同上 |

**已验证可复用的资产**：
- `tools/robust_drive.py`：**以 `GetForegroundWindow+GetGUIThreadInfo` 焦点检查驱动**（本轮成功：任务手册/个人信息窗口、ESC、方向移动 700ms→门、Space 进副本）。⚠️ 它会抢前台——已按 captain 禁用；仅在未来用户明确离开/授权时使用。
- `tools/frida_timehook.py` + `tools/analyze_timehook.py`：时间源/主 tick 监控（不占前台，已验证可挂 DNF）。
- `tools/idle_watch.py`、`tools/wait_free_and_drive.py`：等用户空闲窗口的封装（本轮未使用）。
- 录屏命令见 §6。

---

## 6. 复现要点（本轮用过的命令）

```powershell
# 启动（RUNASINVOKER 兼容层 + 取票 + CreateProcessW）
& analysis\capture-pc-finish\tools\start_client.ps1     # 或 restart_and_enter.ps1 一次进城镇
# 进副本（t123 路径）：城镇1区域1向下出横门 → 艾尔文防线 → 右走7s+3s → 上+右1.5s → 右2s
#   触到 (-1,-1) 地下城入口门（1:15 START_GAME）→ 等约 2.2s 选择界面 → key 0x20(Space) → 1:16 SELECT_DUNGEON
#   ⚠️ 选择界面仅约 30s 有效：必须在同一次驱动序列内完成 触门+Space（本轮前三次超时失败）
# 后台时间源 hook（不占前台）
& D:\application\honkTool\cfg\local\Python\pythoncore-3.15-64\python.exe analysis\capture-pc-finish\tools\frida_timehook.py 8692 analysis\capture-pc-finish\raw\timehook2.jsonl 600
# 60fps 录屏（gdigrab，实际约 36–42fps；DNF 失焦后 tick 降至 0–51/s，画面/帧率不代表正常前台状态）
ffmpeg -hide_banner -loglevel info -f gdigrab -framerate 60 -i "title=地下城与勇士" -t 600 -vf showinfo -c:v libx264 -preset ultrafast -crf 16 -pix_fmt yuv420p -y analysis\capture-pc-finish\frames\run2.mp4
# 汇总 timehook
& ...python... analysis\capture-pc-finish\tools\analyze_timehook.py analysis\capture-pc-finish\raw\timehook2.jsonl analysis\capture-pc-finish\raw\timehook2-summary.txt
```

---

## 7. 环境状态与清理

| 项 | 状态 |
|---|---|
| DNF 进程 | **PID 8692 保留运行**（captain 指示：用户未授权，不关闭）；当前在洛兰首间房 |
| 服务端 java | PID 6176 未重启、未停止 |
| 采集进程 | ffmpeg run1/run2 与 Frida timehook 均已自然结束；**无残留** capture 进程 |
| 注册表兼容层 | 收尾已恢复 `~ DWM8And16BitMitigation HIGHDPIAWARE`（本轮临时加 RUNASINVOKER 以便 DNF 以 Medium 运行；原值存 `raw/registry-layer-original.txt`）。运行中的 DNF 不受影响，下次启动按原值 |
| Frida 安装 | frida 17.32.3 已 `pip install` 到 `D:\application\honkTool\cfg\local\Python\pythoncore-3.15-64`（系统环境改动：新增包）；旧 venv 的 frida 16.7.19 目录已不在，未恢复 |
| 用户桌面 | 本轮多次为驱动 DNF 短暂抢占前台（Borderlands 4 被切离）；**captain 指示后已停止**，后续未再发键/切前台 |
| 未改 | 客户端文件、game-files、PVF、dist、产品源码、Java、数据库 |
| 凭据 | 仅运行时从 `config/.db-secrets.txt` 读取，未输出；`raw/last-launch-args.txt` 含票据，勿外传/不提交 |
| 证据体积 | 约 245 MB（run1/run2 两段 mp4 共 213 MB、timehook JSONL 1.5 MB、截图与抽帧约 20 MB） |

---

## 8. 证据索引（`analysis/capture-pc-finish/`）

| 路径 | 内容 |
|---|---|
| `frames/run1.mp4`（600s，25,193 帧，126 MB） | 18:33:20–18:43:21 录屏：城镇→选择界面→进副本（18:38 前）→首间房战斗（≈18:41 起：t520 见 3 只哥布林交战、t560 见 81% A）。抽帧核验与实况一致，未见冻结 |
| `frames/run2.mp4`（600s，21,711 帧，87 MB） | 18:45:22–18:55:23 录屏：首间房探索（t150≈18:47:52 见 95% S，与实况一致）→18:50:37 后 DNF 失焦（tick 降为 0–51/s，帧率不代表前台状态） |
| `frames/run1-ffmpeg.log`、`run2-ffmpeg.log` | ffmpeg `-vf showinfo` 逐帧 pts/校验日志（每帧一行，含 pts_time） |
| `raw/timehook.jsonl`（600s，5925 行） | run1 的 timeGetTime / sub_46B0A0 / sub_38DDDA0 每 100ms 聚合 |
| `raw/timehook2.jsonl`（~9m17s，4402 行） | run2 同上；含 18:45:27–41 与 18:50:40–55:09 两段失焦低 tick |
| `raw/timehook-summary.txt`、`timehook2-summary.txt` | 每秒主 tick 序列 + 低 tick 段汇总（`tools/analyze_timehook.py` 生成） |
| `raw/timehook-test.jsonl` | hook 安装成功的首测日志（6s） |
| `raw/s01..s34*.png` | 过程截图：启动/选角/城镇/移动/选择界面/进副本/战斗/探索；`s24-select.png`（洛兰选择界面）、`s26-dungeon.png`（进副本）、`s27..s29`（战斗 81% A→95% S）、`s30..s34`（探索/小地图） |
| `shots/run1-t040..t590.png`、`shots/run2-t*.png` | 录屏抽帧（用于慢动作/Finish 特征目检） |
| `shots/minimap-s33.png`、`minimap-s34.png` | 小地图放大（当前右上房间、左侧「?」、右下 Boss 牛头） |
| `raw/restart-enter.log` | 重启+进城镇脚本日志（含票据过期报错→新票据成功） |
| `tools/` | `start_client.ps1`/`stop_client.ps1`、`robust_drive.py`（焦点感知驱动，已禁用于用户占用时）、`frida_timehook.py`、`frida_probe17.py`、`analyze_timehook.py`、`idle_watch.py`、`wait_free_and_drive.py`、`focus_send.py`（旧）、`postmsg.py`、`keyseq.py` 等 |
| `raw/session-key-log.txt`（在 t123 目录） | 相关日志摘录（另有本轮日志文本见 §1/§4） |

> 备注：`raw/last-launch-args.txt` 含一次性票据，已在 `.gitignore` 中排除；`frames/*.mp4` 大文件也在 `.gitignore` 中排除。
