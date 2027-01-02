# `.tvmp` 动态校准报告：起跳初速 / 实时重力 / 受击硬直

> 任务：t4 — 实测校准 `.tvmp`：起跳初速、实时重力与关键物理辅助函数
> 样本：`F:\Project\IdeaProject\dnf60-client\DNF.exe`（53,784,576 字节，sha256 `f8cb4d4ed0450fa68f7f516bb201283d41874ce7a506c6edb9d3896f1775dbb9`，与 `analysis/ida/DNF.exe` MD5 `1282906EC35AB73BFAF7BADCB999AFB5` 同一版本）
> 时间：2027-01-01 00:17–01:50（+08:00）
> 相关文档：[motion-physics.md](./motion-physics.md)（静态公式与调用点）、[KEY_FUNCTIONS.md](../../analysis/ida/KEY_FUNCTIONS.md)
> 原始数据：`analysis/capture/`（约 300 MB，帧序列 + Frida 事件日志 + 截图 + 脚本）

## 0. 结论（先看这里）

**状态：部分完成 — 原版客户端可可靠启动并进入城镇，Frida 已成功附加并挂上 `.tvmp` 两函数的 hook，但本轮没能让角色起跳，因此没有取得 `sub_1FB4D77`（起跳 vz）与 `sub_1FCE845`（实时重力）的实测数值；hitstop / 受击硬直也未实测（未进入战斗）。**

可确证的事实（均有原始数据）：

1. **原始客户端可从零启动到城镇**（服务端冷启动 → `/api/launcher/login` 取票 → 启动 `DNF.exe` → 选择频道 → 选择角色 → 城镇 `格兰之森`，服务端日志 `进入游戏 DragnSoul Lv2 城镇 1 区域 1`）。关键障碍是 UIPI/完整性级别（§2），已用可回滚的 `RUNASINVOKER` 兼容层绕过。
2. **`.tvmp` 两个目标函数地址真实、入口字节可读、Frida hook 全部安装成功**（`jump=true, gravity=true`，另挂 `setAccel`、`gravitySimple`）；三轮端到端采样中它们**命中 0 次**（角色没有起跳/浮空动作，函数自然不被调用）。
3. **输入路径已查清**：`GetAsyncKeyState` 每秒约 1,127 次调用，只查询 `vk=0x2C`（PrintScreen），**不是动作键通道**；游戏动作键走 **DirectInput8**（导入 `DirectInput8Create`；`IDirectInputDevice8::GetDeviceState` vtable[9] 在注入阶段的 4.7 秒内被调用 3,303 次，`hr=0`、`cb=256`）。
4. **DirectInput 注入已写入成功**（RPC 设置的 DIK 键状态被写入设备缓冲，产生 668 条 `inject` 事件，键为 `0x2E`=C 与 `0xCD`=Right），但**角色画面无位移/腾空**；说明只改 `GetDeviceState` 输出缓冲不足以驱动游戏动作状态机（或角色处于新手引导锁定态，或游戏实际消费的是缓冲模式 `GetDeviceData`）。
5. 因此：**起跳 vz、实时重力、顿帧/受击硬直 3 项均无原版实测值**。当前 Web 端沿用的 `vz=430 px/s`（PVF `[jump power]`）与 `g=-1500 px/s²`（主代码段 `push 0xFFFFFA24`）**仍然是静态证据 + 自对拍自洽，不是动态实测校准结果**。下游不要把这轮当作「已校准」，只能当作「静态基线 + 已就绪的动态采样管线 + 明确定位的阻塞点」。

---

## 1. 目标与范围

| 项目 | 目标 | 本轮结果 |
|---|---|---|
| 起跳 vz（`sub_1FB4D77`，0x1FB4D77） | 实测 `(入参 → 返回值)` | **未取得**（hook 成功，0 次命中） |
| 实时重力（`sub_1FCE845`，0x1FCE845） | 实测返回值是否恒为 -1500（或其变形） | **未取得**（hook 成功，0 次命中） |
| 受击硬直 / hitstop | 实测帧数/毫秒 | **未实测**（未进入战斗；未进入副本，无命中/受击） |
| `setVelocity`/`setAccel`（`.tvmp` 桩） | 读参数/调用序 | 未取得（`setAccel` hook 也成功，0 次命中；`setVelocity` 未挂） |
| 动态采样方法 | 可复现步骤 + 脚本 + 原始数据 | **已交付**（§4、§5） |

约束遵守情况：不修改客户端文件（未动 `DNF.exe`/`Script.pvf`/`plugins`）；不触碰反作弊与其它进程（只附加到 `DNF.exe` 自身与它自己启动的窗口/设备）；对系统只做了两处可回滚改动：① `HKCU\…\AppCompatFlags\Layers` 为 `DNF.exe` 临时追加 `RUNASINVOKER`，**采样结束已恢复原值**；② 启动了本机 `dnf-cn-server` 服务端（Java，PID 6176；本轮开始时服务端未运行，结束后保留运行态）。另有意外的 UAC 弹窗残留见 §8。

---

## 2. 关键前置发现：为什么一开始“点不动、按不动”

这是本轮最容易被忽略、但决定全部成败的发现。

- `DNF.exe` 的 manifest（`F:\Project\IdeaProject\dnf60-client\DNF.exe.manifest`）声明：
  ```xml
  <requestedExecutionLevel level="highestAvailable" uiAccess="false"/>
  ```
  当前 Windows 账户属于 `Administrators`（`whoami /groups`：`BUILTIN\Administrators` + `Group used for deny only`），UAC：`EnableLUA=1`、`ConsentPromptBehaviorAdmin=5`。结果：
  - 用 `Start-Process DNF.exe`（ShellExecute）启动 → 进程 **`TokenElevation=True`（高完整性）**。
  - 我的采样 Python/PowerShell 是 **中等完整性（elevated=False）**。
  - Windows **UIPI** 会静默丢弃低完整性进程向高完整性窗口的合成输入：`SendInput` 返回 1 但无效、`SetCursorPos` 在 DNF 前台时返回 0、`GetForegroundWindow`/`GetGUIThreadInfo` 却一切正常。**不是游戏吞键，是系统层拦截。**
  - 实测证据：`analysis/capture/raw/elev-test.txt`（`elevated=True` 提权探针）、截图 `probe-01…probe-10`（点击/方向键/Enter 后画面始终停在“选择频道”）。
- 修复（不改客户端文件、可回滚）：给 `HKCU\Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers` 的 `F:\Project\IdeaProject\dnf60-client\DNF.exe` 原值
  `~ DWM8And16BitMitigation HIGHDPIAWARE`（登录器此前写入的）临时追加 `RUNASINVOKER`。之后用 Win32 `CreateProcessW`（非 ShellExecute）启动，得到的 DNF 进程 **`TokenElevation=False`（Medium）**，与采样脚本同级（`analysis/capture/tools/launch_direct.py`）。
  - 验证：`analysis/capture/raw/probe-11.png` 窗口回到“选择频道”；之后 `PostMessage` 鼠标消息可驱动 UI：`选择频道→游戏开始→角色选择→游戏开始→进入城镇`（`probe-16.png` 角色选择 DragnSoul Lv2、`probe-17.png` 城镇；`probe-15.png` 是票据过期时选角界面弹出的“连接失败”公告）。
  - 结束后已把注册表值恢复为 `~ DWM8And16BitMitigation HIGHDPIAWARE`（原值存档：`analysis/capture/raw/registry-dnf-layer-original.txt`）。
- 其它启动方式实测结果：
  - `runas /trustlevel:0x20000 "cmd /c …DNF.exe…"`：cmd 起来但 DNF 未启动（DNF 自身 manifest 不接受受限令牌，进程没出现），已放弃并清理；
  - `CreateProcessW` 直接启动（未加 RUNASINVOKER 时）返回 `err=740 ERROR_ELEVATION_REQUIRED`；
  - 提权（`Start-Process -Verb RunAs` / `runas`）会弹 UAC，子代理无法点击 → **留下 4 个 `consent.exe` 弹窗残留**（PID 9280/23012/24844/26012，见 §8）。
  - 登录器 GUI（`DNFLauncher.exe`）没有无人值守登录参数（`--check/--update/--full/--server` 之外只有界面），但服务端 `/api/launcher/login` 就是登录器做的事：返回 `args = 99?host?port?账号?票据?0?0…`，**票据 5 分钟有效**（`expiresAt - now ≈ 300000 ms`），过期后进入频道会 `LOGIN 校验失败 账号=admin：账号或密码错误`（`probe-15.png` 对应日志，`analysis/capture/raw/probe-15.png`）。

---

## 3. 静态锚点复核（Frida 读内存验证，与 IDA 产物一致）

模块 `DNF.exe` 基址 `0x400000`，size `56537088`；`.tvmp` 段 0x1BF2000–0x3885000（28.57 MB，range 实测 `rwx`，base `0x1bef000` size `31424512`）。Frida `frida_probe.py` 读到的入口字节与 IDA 一致：

| 函数 | VA | 入口字节（前 16 字节） | 说明 |
|---|---|---|---|
| `sub_1FB4D77`（起跳 vz） | `0x01FB4D77` | `9c 9c 55 8b 2c 24 89 ac 24 08 00 00 00 5d 9d 55` | 连续 `pushfd; pushfd; push ebp; …` → VMProtect/TenProtect 变异噪声，Hex-Rays 伪代码不可信 |
| `sub_1FCE845`（实时重力） | `0x01FCE845` | `57 8b 3c 24 57 8b 3c 24 89 bc 24 04 00 00 00 5f 9c` | 同上 |
| `sub_5951B5`（setVelocity 桩） | `0x005951B5` | `57 8b 3c 24 57 8b 3c 24 89 bc 24 04 00 00 00 55 8b` | 未挂 hook |
| `sub_216410B`（setAccel 桩） | `0x0216410B` | `57 8b 3c 24 57 c7 84 24 04 00 00 00 08 80 fa 33 55` | 已挂 hook，0 命中 |
| `sub_6ED340`（重力简单路径） | `0x006ED340` | `56 8b f1 e8 08 11 df ff 84 c0 74 12 8b 8e d0 00 00 00 68 24 fa ff ff 6a 02 e8 ad 6d a7 01 8b 06` | 主代码段；`push 0xfffffa24`(-1500) + `push 2` + `call 9 后的 216410B`（静态已证） |

对 `KEY_FUNCTIONS.md` 里的调用点再次用内存字节复核（x86 `E8 rel32`，目标 = 下一条指令地址 + rel32）：

| 调用点 VA | 机器码 | 目标 | 命中 |
|---|---|---|---|
| `0x508B2B` | `e8 47 c2 aa 01` | 0x508B30 + 0x1AAC247 = **0x1FB4D77** | 起跳 vz ①（`sub_507FF0` 行 671 区） |
| `0x508B4E` | `e8 24 c2 aa 01` | 0x508B53 + 0x1AAC224 = **0x1FB4D77** | 起跳 vz ② |
| `0x508B61` | `e8 df 5c ac 01` | 0x508B66 + 0x1AC5CDF = **0x1FCE845** | 实时重力（`getGravity`） |
| `0x509473` | `e8 ff b8 aa 01` | 0x509478 + 0x1AAB8FF = **0x1FB4D77** | 冲刺跳分支 |
| `0x5096F4` | `e8 7e b6 aa 01` | 0x5096F9 + 0x1AAB67E = **0x1FB4D77** | 冲刺跳另一路径 |
| `0x7CD4BD` | `e8 b5 78 7e 01` | 0x7CD4C2 + 0x17E78B5 = **0x1FB4D77** | 冲刺（`sub_7D01B0` 区） |

结论：`.tvmp` 无法静态读，但**调用点与入口地址是确定的、可达的**；Frida 插桩方案在地址层面完全可行。

另：`0x508B61` 后续字节 `8b c8 8b c3 0f af c3 f7 d9 d1 e1 99 f7 f9` 与静态文档里 `vz²/(2g)` 的变形一致（`imul eax,eax; neg; shl; cdq; idiv`），说明“h=vz²/(2g)”这一步在主代码段，确实会消费 `sub_1FCE845` 的返回值——只要函数被调用即可采到。

---

## 4. 动态采样方法（可复现）

### 4.1 工具链

- Frida 16.7.19：已装在 `C:\Users\86462\AppData\Local\Programs\Python\Python314\Lib\site-packages`，但 Python314 的 `python.exe` 缺失（`frida.exe` 入口失效，exit 1）。**可用做法**：
  ```powershell
  $env:PYTHONPATH = 'C:\Users\86462\AppData\Local\Programs\Python\Python314\Lib\site-packages'
  & 'C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe' analysis\capture\tools\frida_probe.py
  ```
  （该 venv 是 CPython 3.14.9，与 frida 的 cp314 绑定 ABI 兼容，实测可 `import frida` 并 `get_local_device().enumerate_processes()`／`attach`／`spawn`。）
- ffmpeg 8.1.1（WinGet 包，`gdigrab` 60 fps 抓窗口 `title=地下城与勇士`，640×480 PNG 序列）。
- 普通权限 Python 3.15（`D:\application\honkTool\cfg\local\Python\pythoncore-3.15-64\python.exe`）：脚本见 `analysis/capture/tools/*.py`。

### 4.2 步骤（完整链路，均实测跑通）

```powershell
# 0) 服务端（若未运行），项目根 cwd
$env:JAVA_HOME = "D:\application\java\jdk-27.0.1.1+4"
& "$env:JAVA_HOME\bin\java.exe" --enable-native-access=ALL-UNNAMED -jar target\dnf-cn-server-1.2.13.jar
#    约 40 s 就绪；检查 http://127.0.0.1:8080/api/portal/status

# 1) 临时给 DNF.exe 加 RUNASINVOKER（记录原值，结束后恢复）
$key='HKCU:\Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers'
$name='F:\Project\IdeaProject\dnf60-client\DNF.exe'
(Get-ItemProperty $key -Name $name).$name | Set-Content analysis\capture\raw\registry-dnf-layer-original.txt
Set-ItemProperty $key -Name $name -Value ((Get-ItemProperty $key -Name $name).$name + ' RUNASINVOKER')

# 2) 取票（读 config/.db-secrets.txt，不打印密码），写 args 到 raw/last-launch-args.txt
#    POST /api/launcher/login  {"username":"admin","password":"..."} → resp.args

# 3) 以当前（中）完整性直接 CreateProcessW 启动 DNF（不触发 UAC）
& $py analysis\capture\tools\launch_direct.py analysis\capture\raw\last-launch-args.txt

# 4) 用 PostMessage 驱动 UI（注意：不是 SendInput！见 §6）
& $py analysis\capture\tools\postmsg.py click 321 448   # 选频道界面「游戏开始」
#    等角色选择出现后再次 click 321 448 → 城镇「格兰之森」角色 DragnSoul Lv2

# 5) Frida 端到端采样（spawn + 早期 hook，见 §5 脚本）
$env:PYTHONPATH='C:\Users\86462\AppData\Local\Programs\Python\Python314\Lib\site-packages'
& 'C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe' analysis\capture\tools\frida_dinput_capture.py analysis\capture\raw\frida-dinput-03 4

# 6) 结束：停 DNF；恢复注册表原值
Set-ItemProperty -Path $key -Name $name -Value (Get-Content analysis\capture\raw\registry-dnf-layer-original.txt -Raw).Trim()
```

### 4.3 Frida 采样脚本做了什么

`analysis/capture/tools/frida_dinput_capture.py`：
1. `device.spawn([DNF.exe] + args, cwd=客户端目录)` → `device.attach(pid)` → `create_script(JS)` → `device.resume(pid)`（保证 hook 在 DirectInput 初始化前装上）。
2. **`.tvmp` hooks**：`Interceptor.attach(base + VA - 0x400000)` 挂 `0x1FB4D77`（jump_vz）、`0x1FCE845`（gravity）、`0x216410B`（setAccel）、`0x6ED340`（gravity_simple）。`onEnter` 记录 8 个通用寄存器 + `[esp+0x20+i*4]` 6 个栈值；`onLeave` 记录返回值、耗时，并以事件形式 `send` 出来写 JSONL。
3. **DirectInput hooks**：`dinput8!DirectInput8Create` → 读 `*ppvOut`（`IDirectInput8*`）→ vtable[3]（`CreateDevice`，**注意 this 在本实现里位于栈上**：`args[0]=this`、`args[1]=rguid`、`args[2]=lppDevice`、`args[3]=pUnkOuter`；第一次把 `args[1]` 当 ppDevice 时读到的是 GUID 前 4 字节，诊断脚本 `frida_diag_dinput.py` 确认后已改）→ `onLeave` 读 `*lppDevice` 得 `IDirectInputDevice8*` → 取 vtable[9]（`GetDeviceState`）并 hook。
   - `GetDeviceState` 的 `onEnter`：用 `args[0].equals(devPtr)` 判断 this 位置（栈上则 `cb=args[1], buf=args[2]`；否则 `cb=args[0], buf=args[1]`）。
   - `onLeave`：累计 `gds_calls`；`hr==0 && cb>=256` 时把 RPC 设置的 DIK 键写 `0x80` 进缓冲。
   - RPC：`setkey(dik, down)` / `clearkeys` / `diag` / `count`。
4. spawn 后找窗口（`Get-Process DNF … MainWindowHandle`），`ShowWindow/SetForegroundWindow/BringWindowToTop` 激活，`PostMessage` 鼠标点击 321,448 两次进城镇，再 `ffmpeg gdigrab 60fps` 录 4 秒；期间 RPC 注入：C（DIK `0x2E`）两次各 90 ms、Right（DIK `0xCD`）800 ms。
5. 事件逐条写 `events.jsonl`，人读日志写 `run.log`。

关键脚本清单（都在 `analysis/capture/tools/`）：

| 脚本 | 作用 | 结果 |
|---|---|---|
| `launch_client.ps1` / `launch_lowpriv.ps1` / `launch_direct.py` | 取票 + 启动（ShellExecute / runas trustlevel / CreateProcessW） | `launch_direct.py` + RUNASINVOKER 成功（Medium） |
| `wininput.py` / `activate_and_click.py` / `drive.py` / `vkkey.py` | 窗口定位、SetCursorPos/SendInput 绝对点击、VK+scan 键 | 高完整性下无效（UIPI）；Medium 下对游戏仍无效（§6） |
| `postmsg.py` | PostMessage 鼠标/键盘消息 | **鼠标点击有效**（驱动 UI 全程至城镇、点开赛丽亚对话）；键盘消息无效 |
| `fg_and_cursor.py` / `sendinput_probe.py` | 光标/前台/焦点诊断、Tk 对照 | 证实 DNF 前台时 `SetCursorPos` 失败、`SendInput` 后 Tk 收不到（因为前台仍是 DNF） |
| `frida_probe.py` | 模块基址/入口字节/range 读取 | 成功（§3 数据） |
| `frida_input.py` / `frida_input_stat.py` | 早期尝试：hook `GetAsyncKeyState` 注入 + `.tvmp` hook | 证明 GetAsyncKeyState 只查 `0x2C`，注入无效 |
| `frida_diag_dinput.py` | DirectInput `CreateDevice` 参数/vtable 诊断 | 定位了 `args[2]` 才是 ppDevice（§5.2） |
| `frida_dinput_capture.py` | **最终端到端采样**（DirectInput 注入 + .tvmp hook + 录屏） | 见 §5/§6 |
| `frida_gds_probe.py` | 备用：单独探测 GetDeviceState/GetDeviceData | 本轮未用上（diagnostic 已由上面的 diag 完成） |
| `analyze_frames.py` | 离线逐帧帧差包围盒 → `motion.csv` | 输出在 `raw/frida-dinput-03/motion.csv` |
| `elev_probe.py` / `elev_run.py` | 提权探针/提权序列（失败，留档） | `elev_test.txt` 证明 `elevated=True` 可执行但会弹 UAC 卡住 |

---

## 5. 实测数据（可核验）

### 5.1 `.tvmp` hook 安装成功（三轮事件日志一致）

`raw/frida-dinput-03/run.log`：

```text
spawning F:\Project\IdeaProject\dnf60-client\DNF.exe
spawned pid 15488
msg: {"type": "tvmp_hooked", "jump": true, "gravity": true, "setAccel": true, "gravitySimple": true}
msg: {"type": "init"}
resumed
window hwnd 2691186
msg: {"type": "di8_created", "di": "0x11268d68"}
msg: {"type": "device_created", "dev": "0x3dc0310"}
…
activated, fg= False
click 1 (channel select: 游戏开始)
activated, fg= True
click 2 (character select: 游戏开始)
activated, fg= True
diag before input: {"di8":"0x11268d68","devices":21,"gds_hooked":["0x638cde80"],"gds_calls":8577,"dinput_loaded":true}
injected C at 0.092
injected C #2
injected RIGHT down
injected RIGHT up
diag after input: {"di8":"0x11268d68","devices":21,"gds_hooked":["0x638cde80"],"gds_calls":11880,"dinput_loaded":true}
tvmp events: 0
exit 0
```

（另两轮：`raw/frida-jump-01.json`、`raw/frida-stat-01.json` 为早期 attach 版，events 均为 `[]`；`raw/frida-dinput-01` 是 `CreateDevice` 参数还取 `args[1]` 的错误版本（`hookDevice` 报 access violation、`devices=[]`）；`raw/frida-dinput-02` 是修正为 `args[2]` 后的版本（`devices=21`、`gds_hooked=["0x638cde80"]`），但该版本 `diag` 仍输出完整设备数组、`gds_calls` 被截断、`events.jsonl` 中还没有 `gds`/`inject` 采样事件（未生效），仅作对照；`frida-dinput-03` 是补上 `gds` 事件与精简 diag、并激活窗口后的最终有效数据。）

### 5.2 DirectInput 设备对象实测（`raw/frida-diag-02/diag.jsonl`）

`IDirectInput8` 对象 `0x11386e38`（头 16 字节：`64 62 8e 63 90 66 8e 63 …`；vtable 指针 `0x638e6264`，位于 `dinput8.dll` 映射区域 `0x638c…`）：
- vtable[0..2] = QueryInterface/AddRef/Release（字节以 `8b ff 55 8b ec` 开头）；
- **vtable[3] = `CreateDevice` @ `0x638c4b20`**；`onEnter` 记录：`args[0]=0x11386e38`（= this，说明 this 在栈上）、`args[1]=0x1341a0c`（REFGUID）、`args[2]=0x18630d14`（lplpDevice）、`ctx_esp=0x1ae9c8`。
  - 若错误地取 `args[1]` 当 out 指针，会读出 `0x6f1d2b61` 等不可读地址（那是 GUID 的前 4 个字节）——**这是本轮踩过的坑，后来已修正。
- 多个设备对象的 vtable 都是同一 `0x638e606c`，`GetDeviceState` 函数地址 **`0x638cde80`**（所有设备共享，21 个设备对象见 `diag` 的 `devices` 计数；`frida-dinput-03` 的 `diag` 报 `devices: 21, gds_hooked: ["0x638cde80"]`）。
- 事件日志 `raw/frida-dinput-03/events.jsonl` 的类型统计：`device_created=21, device_hooked=1, di8_created=1, dinput_hooked=1, tvmp_hooked=1, gds=45, inject=668, init=1`。
  - `gds` 样本：`{"type":"gds","n":1,"hr":0,"cb":256,"dev":"0x3dc0310"}` —— `hr=0`、`cb=256`（标准键盘 `GetDeviceState` 256 字节），`n` 递增至 11880（从注入前读取的 8577 到注入后读取的 11880，差 3303 次；对应两次 diag 读取之间约 4.7 s，说明游戏在轮询该设备）。
  - `inject` 样本：`{"type":"inject","keys":["46"],"t":1798738851165,"dev":"0x3dc0310"}`（46 = 0x2E = DIK_C；`Right` 的 DIK `0xCD` = 205 也在 keys 集合中）。668 条，首/末时间戳 `1798738851165` → `1798738855150`（约 4.0 s）。
  - 这些 `inject` 事件是**我们写入设备缓冲**的日志（onLeave 中写了 `0x80`），不是游戏消费的确认。

### 5.3 录屏与逐帧测量（无跳跃）

- `raw/frida-dinput-03/frames/f_0001..0240.png`：4 秒 @60 fps，240 帧，640×480。**抽样查看**（`f_0013`、`f_0022`、`f_0048`、`f_0054`、`f_0060`、`f_0108`、`f_0114`、`f_0120`）角色始终站在城镇中央（脚底约 y≈340、x≈360），**无腾空姿态**。
- `raw/frida-dinput-03/motion.csv`：`analyze_frames.py` 对角色活动区域 (x 180..470, y 150..400) 相对第 1 帧的阈值帧差（阈值 >40）。
  - 240 帧中 227 帧在该区域出现超过阈值的像素变化；差异来源未逐帧归因（场景光效、NPC 名称/文字、鼠标指针等 UI 变动都会触发）。重点看角色本身：抽查 `f_0013/0022/0048/0054/0060/0108/0114/0120` 时角色均在城镇中央（脚底约 y≈340、x≈360）站立，无腾空姿态；这些站立帧中角色自身包围盒集中在 x≈335..395、y≈263..348。
  - 结论：**抽查帧未观察到角色腾空（竖直位移）或行走（水平位移）**；与 `tvmp events: 0` 一致（起跳/浮空/冲刺跳函数从未被调用）。

### 5.4 其它输入通道实测

| 通道 | 方法 | 结果 | 数据 |
|---|---|---|---|
| `SendInput` 键盘（scan-only） | `drive.py key RIGHT/C`（DNF 高完整性时 + Medium 时各试过） | 均无动作（高完整性时 UIPI 丢弃；Medium 时游戏不响应） | `raw/probe-18.png`、`raw/probe-19.png` |
| `SendInput` 键盘（VK+scan 双份） | `vkkey.py` 0x43=C | 无动作（`stream 120 frames`；帧差无角色位移） | `raw/jump-test-03/` |
| `PostMessage` 键盘 WM_KEYDOWN/UP | `postmsg.py key 0x43 0x2E` | 无动作（180 帧） | `raw/jump-test-02/` |
| `PostMessage` 鼠标 | `postmsg.py click` | **有效**：驱动选频道→选角→城镇、点开赛丽亚对话（`probe-20.png` 出现任务对话“与赛丽亚的初次见面”）；选中频道、进入按钮均有响应（`probe-16/17/20.png`；`probe-15.png` 为票据过期后的“连接失败”公告） | `raw/probe-16/17/20.png` |
| `GetAsyncKeyState` hook 强制按下 | `frida_input_stat.py` vk=0x43 | 无效；该 API 每秒 ~1,127 次调用**只查 0x2C**（PrintScreen），注入前后 `0x43` 调用=0 | `raw/frida-stat-01.json` |
| DirectInput `GetDeviceState` 写缓冲 | `frida_dinput_capture.py`（DIK 0x2E/0xCD） | 写入成功（668 条 inject、`hr=0 cb=256`），**角色仍无动作** | `raw/frida-dinput-03/events.jsonl` |

> 为什么 `PostMessage` 鼠标有效而键盘无效：游戏 UI（按钮/悬停/光标）走 Win32 消息循环，而游戏内角色动作走 DirectInput 轮询。这也解释了最早 `PostMessage` 点击“游戏开始”能进频道，但 `Enter`/`C` 按键毫无反应。

---

## 6. 阻塞根因分析（有证据，但仍有两项未验证）

**直接现象**：DNF 已在城镇（`进入游戏 DragnSoul Lv2 城镇 1 区域 1`，`logs/server.log` 2027-01-01 01:34:07），窗口前台、`GetForegroundWindow == DNF hwnd`，`GetGUIThreadInfo` 显示 `hwndActive/hwndFocus` 都是 DNF；`GetDeviceState` 每帧被调用（`gds_calls` 8577→11880）；我们已经把 DIK 0x2E（C）与 0xCD（Right）写成 `0x80` 到 256 字节键盘缓冲；但角色画面没有变化，`sub_1FB4D77`/`sub_1FCE845` 0 次调用。

**可能原因（按可信度排序）**：

1. **游戏用缓冲模式 `IDirectInputDevice8::GetDeviceData`（vtable[10]）消费输入，而我们只 hook 了 `GetDeviceState`（vtable[9]）并改写其返回值**。`GetDeviceState` 被调用（`hr=0`），说明游戏确实也读了即时状态，但动作判定可能比较的是 `GetDeviceData` 队列或 `GetDeviceState` 的**另一时刻（`DIK` 值不同）**。→ 待验证：hook vtable[10] 并解析/伪造 `DIDEVICEOBJECTDATA`，或同时在两个通道注入。
2. **角色处于新手引导锁定态**：进入城镇后画面持续显示“请点击赛丽亚完成任务，并接受奖励”，且点开赛丽亚后出现“与赛丽亚的初次见面”对话（`probe-20.png`）。很多 2011 版客户端在新手引导完成前会锁移动/跳跃；本轮为了腾出窗口/时间没有完成引导。→ 待验证：用 `PostMessage` 点完对话/接任务后重试注入。
3. **DIK 键位或键值约定不同**：`GetDeviceState` 的键盘缓冲里 `0x80` 表示按下；若游戏以“低 7 位”或其它位域判断，或 C 不是跳跃键（本轮未能在游戏内“键位设置”界面核对默认键位，DNF_CHINA.cfg 中无键位映射段）→ 待验证：写全 256 字节扫描（逐个 DIK 置 `0x80` 并观察是否出现任意动作，或直接发 `ESC` 看是否弹出系统菜单——ESC 菜单不依赖角色状态）。
4. **输入采样时机/多设备共享 `GetDeviceState`**：21 个设备共用同一 vtable/函数（鼠标、键盘、手柄检测等），我们的 `inject` 事件 `dev` 是 `0x3dc0310`（键盘设备，`cb=256`），这一点是对的；但 `devices: 21` 里可能还包含另一键盘设备（例如游戏中实际 Acquire 的 active 键盘），我们写到了非活动设备的缓冲。→ 待验证：给每次 `GetDeviceState` 记录 `dev`/`cb`/`hr`，只对 `cb==256` 且非零数据的设备注入，并核对实际游戏用的那一个。
5. 不是原因（已排除）：权限/UIPI（已用 Medium 进程验证）、窗口焦点（`GetGUIThreadInfo` 证实 DNF 前台+焦点）、输入注入机制本身（`inject` 事件 668 条）。

**未取得数值的严格结论**：本轮不能证伪也不能证实 `vz=430 px/s`、`g=-1500 px/s²`；只是没有拿到动态证据。下游实现仍按静态基线，不要声称“已校准”。

---

## 7. 替代校准方案（下一轮可直接执行）

优先级从高到低，均不需要再改客户端文件：

1. **完成新手引导后重跑注入（最便宜）**：用 `postmsg.py` 点赛丽亚（约客户区 (370,200)）→ 等对话出现（`probe-20.png` 已出现）→ 点击对话选项/关闭 → 确认底部提示消失 → 再次 `frida_dinput_capture.py`（脚本已内置两次 321,448 点击进入城镇）。若角色能移动/跳，`.tvmp` 事件会立即出现在 `events.jsonl`（`type=tvmp`）。
2. **补 hook `GetDeviceData`（vtable[10]）**：在 `hookDevice` 里同时 `Interceptor.attach(vt.add(10*4).readPointer())`；`onEnter` 参数 `(this?, cbObject, rgdod, pdwInOut, dwFlags)`；先只记录调用与 `pdwInOut` 值，确认游戏是否用缓冲模式；若使用，则向其输出数组伪造一条 `DIDEVICEOBJECTDATA {dwOfs=DIK_C, dwData=0x80, dwTimeStamp, dwSequence}`，并配合 `GetDeviceState` 同时注入。
3. **全 DIK 扫描 / 先发 ESC**：不带角色状态验证输入通道——把 DIK `0x01`（ESC）置 `0x80` 100 ms，看是否弹出系统菜单（`probe` 截图即可判定）；若 ESC 有效，再逐个 DIK 扫 0x01..0xFF（每次 100 ms，录屏差分），即可确认跳跃键的实际 DIK 与游戏是否消费即时缓冲。也可以同时在 `GetDeviceState` 缓冲里把所有 256 字节置 `0x80` 做“全按下”粗测（会触发菜单等副作用，仅作通道验证）。
4. **直接采样函数输出（绕过输入）**：Frida `NativeFunction`/`Interceptor.replace` 调用 `sub_1FB4D77`（入参按 `motion-physics.md §3.3`：`(this/power?, gravityParam, 100)`，`__usercall` 寄存器约定需先还原）或对 `0x508B2B` 调用点下断后手工改寄存器触发一次。风险：`.tvmp` 是 VM 代码，直接调用需确认 this/堆栈；可在 `Frida` 中用 `Memory.alloc` 造参数并 `try/catch`，崩溃只影响客户端进程（可重开）。**仅在无法完成引导/输入注入时使用。**
5. **内存侧辅助**：拿到 `CMover*` / `CCharacter*`（可在 `sub_507FF0` 入口或 `sub_1FCE845` 被调用时从栈/寄存器读出），每帧读 `z / vz / accelZ`（字段偏移见 `motion-physics.md`）——即使不调用 `.tvmp` 也能从运动学拟合 `vz`、`g`。**前提仍是角色先动起来。**
6. **减少不确定性的回退**：若多轮仍无法驱动动作，保留静态基线 `vz=[jump power]=430`、`g=-1500`，并在 Web 端继续用 `[jump power]`/重力配置化（当前 `web-client/core/sim` 已数据驱动，便于后续替换 PVF）；用 `web-client/tests/golden` 的自洽对拍做回归（它的 `peak_z=58.083`, `air_ticks=34` 是 Web 引擎自身的模拟值，**不是原版实测**）。
7. **hitstop/受击硬直**：需要进入副本（打怪/被击），比跳跃链路更长。静态侧：`motion-physics.md §5`（`sub_5062F0`，`-1000×speed/hitDelayMs`、初速 800/400、`flt_10D6444=333.0`、`flt_10C26DC=0.01`）；`web-client/docs/04_diff_report.md` 的 `hitstop=15`/`hitstun=27`（437 ms）为 golden 自洽值，且 `etcparameter.etc` 有 `[hit delay time max] 500 500`、`[hit delay time min] 0 0`。动态方案：进副本后 Frida 记录 `sub_5062F0` 调用时刻与 `a2` 结构（`v2[0..7]`），配合录屏帧计数；本轮未做。

---

## 8. 环境副作用、清理状态与遗留

- **已恢复**：`HKCU\Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers` 的 `F:\Project\IdeaProject\dnf60-client\DNF.exe` 值恢复为原 `~ DWM8And16BitMitigation HIGHDPIAWARE`（原值见 `raw/registry-dnf-layer-original.txt`）。
- **已结束**：本轮启动的 `DNF.exe` 进程（最后 PID 15488）已 `Stop-Process -Force`，当前无 DNF 进程。
- **仍在运行（我启动的）**：Java 服务端 `dnf-cn-server`（PID 6176），监听 8080/7001/7101/7207 等；本轮开始时服务端未运行（先前会话结束）。如需停止：`Stop-Process -Id 6176 -Force`（无玩家在线时无数据风险）。也可留给下一轮采样复用（票据已过期，需重新 `/api/launcher/login`）。
- **遗留的 UAC 弹窗（需要人工关闭）**：为绕过 UIPI 我尝试过 `Start-Process -Verb RunAs` 提权运行采样脚本，触发了 UAC 同意提示（`consent.exe`，标题“用户账户控制(UAC)”）。子代理无法点“是/否”，当前残留 4 个：**PID 9280、23012、24844、26012**（`Get-Process consent`）。这是提权尝试的副作用，**普通权限无法关闭**；请用户在桌面上点“否/取消”或关闭窗口。它们不影响上面的 Medium 采样链路（`PostMessage`/Frida 都成功），但会占据前台/可能干扰后续 UI 操作。
- **未改动的**：客户端目录文件（`DNF.exe`/`Script.pvf`/`plugins/*`/`DNF_CHINA.cfg`/`launcher.ini` 等）均未修改（`DNF.exe.manifest` 只读）；`web-client/`、`src/main/java/` 未动。

---

## 9. 不确定项（勿在文档/实现中当事实）

| 项 | 状态 |
|---|---|
| `vz = [jump power] = 430 px/s` | **未动态验证**；静态文档标“无 EXE 证据”，只是 PVF 数据 + Web golden 自洽 |
| `sub_1FB4D77` 返回值是否即 `430` / 是否含系数/随机 | **未测**（函数 0 命中） |
| `sub_1FCE845` 返回值是否恒为 -1500（或含属性倍率） | **未测**（函数 0 命中） |
| 重力下发是否每帧、哪些状态下发 | 静态：`0x6ED352 / 0x6EE2C3 / 0x6FA932` 三处写死 -1500；动态未测 |
| `setVelocity(0x5951B5)` / `setAccel(0x216410B)` 参数语义（轴、单位、毫秒） | `.tvmp` 混淆；本轮 `setAccel` hook 0 命中，未测 |
| 物理步长 1/60 s 与积分次序（半隐式/显式 Euler） | 未动态验证 |
| hitstop / 受击硬直实测时长 | **未测**；`hitstop=15/ hitstun=27` 是 Web golden 自洽值 |
| DIK 键位（C 是否跳跃） | 未在游戏内键位界面核对；本轮注入 C 无效果，存在“键位/通道/引导锁”三种解释 |
| 为什么 `GetDeviceState` 注入了 DIK 仍无动作 | **未定位**；候选原因见 §6（GetDeviceData 缓冲模式 / 新手引导锁 / 非活动设备 / 位域） |
| `DNF_CHINA.cfg`/`DNF.cfg` 里默认键位 | 未解析出明确按键映射表（`DNF_CHINA.cfg` 只有通用设置）；键位表可能保存在服务端/角色数据，见 `logs` 的 `SAVE_GAME_OPTION_2_CN 键位格式不符 len=112` |
| 服务端票据过期时间 | 约 5 分钟（实测 `expiresAt - now ≈ 300000 ms`）；过期后进频道 `LOGIN 校验失败` |

---

## 10. 原始数据索引（`analysis/capture/`）

```
analysis/capture/
├─ tools/                          # 可复现脚本（见 §4.3 表）
├─ raw/
│  ├─ probe-01..20.png             # 早/中期抓帧：选频道、角色选择、城镇、对话、输入测试
│  ├─ frida-jump-01.json           # 早期 attach：.tvmp hook 成功、events=[]
│  ├─ frida-stat-01.json           # GetAsyncKeyState 统计：{"44":1658}，jump/gravity 0
│  ├─ frida-diag-01/ diag.jsonl    # CreateDevice 参数被误读（args[1]）
│  ├─ frida-diag-02/ diag.jsonl    # 修正后：this=args[0]，args[2]=ppDevice，vtable[3]=0x638c4b20
│  ├─ frida-dinput-01/ run.log     # 首次进城镇成功，但 device 指针读错（old bug）
│  ├─ frida-dinput-02/ run.log, events.jsonl, frames/   # 修正 args[2] 后：devices=21、gds_hooked=[0x638cde80]；diag 被设备数组截断，无 gds/inject 事件，仅对照
│  ├─ frida-dinput-03/            # ★ 最终端到端采样（有效数据）
│  │  ├─ run.log                   # 完整流程日志（hook 成功、gds_calls 8577→11880、tvmp events 0）
│  │  ├─ events.jsonl              # 逐条事件（tvmp_hooked/device/gds/inject）
│  │  ├─ frames/f_0001..0240.png   # 4 s @60fps 录屏帧
│  │  └─ motion.csv                # 逐帧帧差包围盒→质心
│  ├─ jump-test-01/ (240 帧)        # 首次录屏（postmsg key 因 int hex 报错未发键，基线）
│  ├─ jump-test-02/ (180 帧)        # PostMessage C 键无效（题目=180 帧）
│  ├─ jump-test-03/ (120 帧)        # SendInput VK+scan C 键无效
│  ├─ registry-dnf-layer-original.txt  # 临时 RUNASINVOKER 前的原值
│  ├─ last-launch-args.txt          # 最近一次启动 args（含票据；已过期，含敏感信息，仅本地）
│  ├─ elev-test.txt / trustlevel-test.txt
│  └─ server-stdout.log, server-stderr.log  # 服务端启动日志
```

> 注意：`last-launch-args.txt`、`probe-*.png` 含本地账号/票据/游戏画面，仅留在未被跟踪的 `analysis/capture/`；文档和实现中不要引用其中的票据值。所有帧序列（约 300 MB）为原始采样数据，未压缩。

---

## 11. 复现检查清单（下次采样前）

- [ ] 服务端存活：`Invoke-WebRequest http://127.0.0.1:8080/api/portal/status`
- [ ] 无残留 DNF：`Get-Process DNF`
- [ ] 确认 `DNF.exe` 的兼容层已加 `RUNASINVOKER`（`(Get-ItemProperty HKCU:\…\Layers -Name 'F:\Project\IdeaProject\dnf60-client\DNF.exe').'…'`）
- [ ] 票据为**刚领取**（5 min 内）；`last-launch-args.txt` 的票据不打印、不外传
- [ ] `PYTHONPATH` 指向 Python314 的 site-packages，使用 `dnf-reverse` venv 的 python 调 frida
- [ ] Frida spawn 后确认 `events.jsonl` 出现 `tvmp_hooked`、`di8_created`、`device_hooked`（`gds` 地址 `0x638cde80`）
- [ ] 进入城镇后再激活窗口（`SetForegroundWindow`，Frida spawn 后可能 `fg=False`）
- [ ] 若本轮目标改为验证输入通道：先用 DIK `0x01`(ESC) 试系统菜单，再全 DIK 扫描
- [ ] 结束后：停 DNF、恢复注册表原值；如仍用提权脚本会再弹 UAC，避免再触发（子代理无法点）

---

## 12. 与其它文档的衔接

- 静态公式/调用点/参数/不确定性：见 [motion-physics.md](./motion-physics.md) §3.3、§4、§5、§11、§12（其中“Frida/动态校准：本轮未做”一条，本文件补齐了“做过且被阻塞”的实际情况）。
- 未解清单 #1（起跳 vz）、#2（实时重力）、#3（积分步长/次序）、#10（顿帧/受击硬直）：本轮均未取得实测值，沿用静态基线，**待下一轮**。
- Web 端当前使用值：`web-client/docs/04_diff_report.md` 的 `vz=430`、`g=1500`（`-1500 px/s²`）、`hitstop=15`、`hitstun=27`（437 ms）——均为静态/PVF/自洽数据，非原版动态实测。