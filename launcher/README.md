# DNF 60 怀旧服 登录器与补丁安装器

Windows 客户端侧的两个程序：

| 程序 | 作用 |
| --- | --- |
| `dist\DNFLauncher.exe` | 登录器，放在游戏根目录运行：检查/下载更新、账号登录、启动游戏 |
| `dist\DNFPatchInstaller.exe` | 在线补丁安装器。exe 内不含任何补丁文件，运行时从服务器下载修复文件和登录器并校验 SHA-256。门户下载包 `patch.zip` 中的 `DNF60怀旧服补丁安装器.exe` 就是它原样改名 |

两者都是 .NET Framework 4.x WinForms 程序（Win10/11 自带 4.8 运行时），无需安装其他依赖。清单为 `asInvoker`（从不请求管理员权限），声明 DPI 感知和 Win7~11 兼容。

## 目录结构

```
launcher\
  build.cmd                 构建脚本（可选代码签名）
  res\dnfchina.ico          程序图标（原版客户端图标）
  res\launcher.manifest     登录器清单：asInvoker、DPI 感知、supportedOS Win7~11
  res\installer.manifest    安装器清单（同上）
  src\Common\*.cs           共享代码：深色主题与自绘控件、对话框、ini、JSON、工具函数、公共程序集信息
  src\Launcher\*.cs         登录器
  src\Installer\*.cs        安装器
  test\                     测试工具（模拟服务端、静默安装 / 登录器回归 / 界面截图脚本）
  dist\                     构建产物
```

## 构建

```
launcher\build.cmd
```

- 使用 `C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe`（C# 5，`/langversion:5`），`/platform:x86`、`/optimize+`、`/codepage:65001`、`/warn:4 /warnaserror+`（有任何警告即构建失败）。源码为 UTF-8 BOM。
- 引用：两者都用 System.Web.Extensions（JavaScriptSerializer）；登录器另外引用 System.Web（HtmlDecode）、System.Security（DPAPI）。安装器不再引用 System.IO.Compression。
- 版本资源：csc 根据 `src\Common\AssemblyInfoCommon.cs`（公司「DNF60 怀旧服」、产品、版权）和各自的 `AssemblyInfo.cs`（标题、描述、FileVersion、InformationalVersion）自动生成 Win32 VERSIONINFO，资源管理器「属性 → 详细信息」可见。当前版本：登录器 1.1.0，安装器 2.0.0。
- 图标 `/win32icon`，清单 `/win32manifest`。不做混淆、不加壳、不动态加载代码。
- 可选代码签名：设置环境变量后再运行 build.cmd，未设置时跳过：
  ```
  set DNF_SIGN_CERT=C:\certs\dnf60.pfx
  set DNF_SIGN_PASSWORD=证书密码（可选）
  set DNF_SIGN_TIMESTAMP=http://timestamp.digicert.com（可选，默认值）
  set SIGNTOOL=C:\...\signtool.exe（可选，否则在 PATH 和 Windows Kits\10\bin 中查找）
  ```
  执行 `signtool sign /fd sha256 /td sha256 /tr <时间戳> /f <pfx>`，然后 `signtool verify /pa`。

服务端 `PatchService` 从 `paths.launcher`（默认 `./launcher/dist`）读取这两个 exe。**安装器 exe 必须原样提供下载，不能再在尾部追加 zip**，否则签名失效且会被当作 dropper。

## 补丁安装器（在线安装器）

### 服务器地址

按以下顺序取得，第一个可用的生效：

1. 命令行 `/SERVER=url`（例如 `/SERVER=http://1.2.3.4:8080`，可省略 `http://`）。
2. 安装器同目录的 `server.ini`（门户下载包自带，UTF-16LE BOM；也兼容 UTF-8/GBK）：
   ```
   [server]
   name=DNF 60 怀旧服
   url=http://服务器:8080
   host=服务器IP
   ```
3. 界面模式下弹窗让用户输入，带格式校验（只接受 http/https、必须有主机名、不能含空格 ? #）和「测试连接」（请求 `/api/patch/info` 与 `/api/portal/status`）。点「确定」时如果还没测过会先测试，连接成功才继续。静默模式没有地址时返回 1。

### 服务端接口

| 接口 | 用途 |
| --- | --- |
| `GET /api/patch/info` | `{serverName, serverUrl, host, bridgePort, launcher:{size, sha256}, files:[{path, size, sha256}]}`。`path` 相对游戏根目录、正斜杠。列表里的 `DNFLauncher.exe`、`launcher.ini` 会被忽略（登录器单独下载，ini 在本地生成） |
| `GET /api/update/file?path=<urlencoded>` | 下载补丁文件，支持 Range；响应头 `X-File-Sha256` |
| `GET /download/launcher.exe` | 下载登录器 |
| `GET /api/portal/status` | 欢迎页显示在线人数（失败不影响安装） |

校验值以 `patch/info` 中的 `sha256` 为准。清单缺少 sha256 时改用响应头 `X-File-Sha256`；两者都没有就拒绝安装该文件。两者都有但不一致时，说明服务器文件在安装过程中变了，直接报错（不重试）。

### 向导流程

1. 欢迎：显示服务器名称、在线状态（`/api/portal/status`）、服务器地址及其来源、补丁文件数与总大小。连接失败时显示原因，提供「重新连接」和「更改服务器…」。
2. 选择目录：自动探测（只读）注册表（Tencent\DNF 等键、卸载信息中名称含「地下城与勇士」/DNF 的条目）、各固定磁盘下的 `DNF`、`地下城与勇士`、`腾讯游戏\地下城与勇士` 等目录、当前目录、安装器所在目录。存在 `Script.pvf` 或 `ImagePacks2` 才算游戏目录。也可以选空目录或新目录，安装后登录器会自动下载完整客户端。目录不可写时提示改选其他目录（不会自动提权重启）。
3. 文件清单：每个文件一行，显示 新增 / 更新 / 已是最新 / 保留 和大小。本地文件大小一致时计算 SHA-256，与服务器相同即为「已是最新」，不会下载。另外显示 launcher.ini 的处理方式。
4. 安装：
   - 逐个下载到 `目标文件.part`，边下载边算 SHA-256，与清单比对。单个文件最多尝试 3 次，连接中断后用 `Range` 续传，校验失败删除后重下。界面显示当前文件、总进度和速度，可随时取消。
   - 所有文件都下载并校验成功后才开始写游戏目录。任何文件失败或用户取消时删除全部 `.part`，游戏目录保持原样。
   - 写入阶段：被替换的原文件先复制到 `目标\patch-backup-yyyyMMdd-HHmmss\`（保持相对路径），再用 `.part` 替换。写入中途失败（如文件被占用）会从备份恢复已替换的文件。
   - 写入 launcher.ini（见下文）。
5. 完成：可勾选创建桌面快捷方式、开始菜单快捷方式，以及「立即启动登录器」（普通可见窗口）。

快捷方式用 Shell 的 ShellLink 组件创建：`IShellLinkW` + `IPersistFile` 以 `ComImport` 静态声明（`src\Installer\ShellLink.cs`），不使用 WScript.Shell，不用反射调用。

### launcher.ini

UTF-16LE BOM，格式与旧版本一致：

```
[server]
name=服务器名称（patch/info 的 serverName，其次 server.ini 的 name）
url=本次实际连接成功的服务器地址
host=游戏地址
[game]
exe=DNF_test.exe
```

- `url` 写本次连接成功的地址，而不是 `patch/info` 里的 `serverUrl`（两者不同时在清单页和日志中提示）。
- `host` 依次取 server.ini 的 `host`、`patch/info` 的 `host`、`url` 中的主机名。当 `url` 不是本机地址时，跳过 `127.0.0.1`、`localhost` 这类只在服务器本机有效的值。
- 已有 launcher.ini 且服务器地址相同（或为空）：只更新 name/url/host，保留其他键（如 `register=`、自定义的 `[game] exe`）。内容没变化时不写。
- 已有 launcher.ini 且服务器地址不同：界面询问替换或保留；静默模式默认替换，带 `/KEEPINI` 时保留。替换时写一份全新的配置。
- 改写前原文件备份到 `patch-backup-*`。

其他规则：`DNF_CHINA.cfg`、`launcher.cache`、`logininfo.inf` 已存在时永不覆盖；检测到目标目录中正在运行 DNF / DNF_test / DNFLauncher 时提醒先关闭。

### 安装器不做的事

不写注册表（只读取注册表探测游戏目录），不提权（清单 asInvoker，也不会用 runas 重启自己），不修改游戏目录以外的程序，不自删除，不启动隐藏进程。exe 里没有载荷，也不读取自身文件内容。

### 命令行（NSIS 风格）

| 参数 | 说明 |
| --- | --- |
| `/S` | 静默安装，无界面 |
| `/SERVER=url` | 服务器地址，优先于 server.ini |
| `/SHORTCUTS` | 静默模式下也创建桌面与开始菜单快捷方式（默认不创建） |
| `/KEEPINI` | 静默模式下 launcher.ini 地址不同时保留原文件（默认替换并备份） |
| `/D=目录` | 目标目录。必须放在最后，可以含空格且不加引号。不带 `/S` 时用于预填向导 |

示例：`DNF60怀旧服补丁安装器.exe /S /SERVER=http://1.2.3.4:8080 /D=D:\Games\DNF 60`

静默模式输出写到 stdout（重定向时为 UTF-8）和 `%TEMP%\DNFPatchInstaller.log`（界面模式也写这个日志）。
退出码：`0` 成功；`1` 参数或连接错误（缺少 /D、没有服务器地址、地址格式错误、无法获取补丁信息、目录不可写）；`2` 下载、校验或写入失败（游戏目录已恢复原样）。

## 登录器

### 配置

- `游戏目录\launcher.ini`（安装器写入，UTF-16LE BOM；读取时也兼容 UTF-8 / GBK）：
  ```
  [server]
  name=DNF 60 怀旧服
  url=http://服务器:8080
  host=服务器IP
  register=（可选，注册页地址，默认 url + /register）
  [game]
  exe=DNF_test.exe
  ```
  缺少地址时，登录器启动后会让用户填写并保存。「设置」里修改的服务器地址和游戏程序也会写回这个文件。
- `%APPDATA%\DNF60Launcher\settings.json`：记住的账号、启动后行为、兼容/提示/自动更新开关。勾选「记住密码」时，密码用 DPAPI（`ProtectedData`，CurrentUser 范围，带附加熵）加密后保存，别的 Windows 账户或电脑无法解密。
- `游戏目录\launcher.log`：运行日志（服务端清单会忽略 *.log）。

### 更新流程

打开登录器时（可在设置中关闭）以及点击「开始游戏」时执行：

1. `GET /api/update/manifest` 取清单 `{version, scanning, files:[{path,size,sha256,required}]}`。
2. 本地校验（后台线程，界面显示「正在校验 n/N」和字节进度）：
   - 哈希缓存 `游戏目录\launcher.cache`，每行 `path|size|mtime(UTC ticks)|sha256`。大小和修改时间都没变的文件直接用缓存的哈希；否则以 1 MB 缓冲流式计算 SHA-256。
   - 必需文件：本地不存在报空字符串（→ missing）。大小与清单不同时直接报一个不匹配的值，不必计算哈希（→ changed）。
   - 非必需文件（`required=false`）：本地存在就上报，不存在就不报。这与服务端 `GameFileService.diff` 的语义一致：已有的非必需文件不强制覆盖，缺失的照常下载。
3. `POST /api/update/check` 提交 `{files:{路径:sha}}`，得到需要下载的列表（含 `url`，相对服务器地址）。
4. 逐个下载到 `路径.part`：
   - 已有 `.part` 时发送 `Range: bytes=N-` 续传。`206` 校验 `Content-Range` 起点后追加；`200` 表示服务器不支持续传，从头写；`416` 删除 `.part` 重来。
   - 下载的同时计算 SHA-256（续传时先把已有部分计入），完成后与清单比对，不一致就删除重下。
   - 每个文件最多尝试 3 次。连接中断后的重试从已下载的位置继续。
   - 通过校验后用 `File.Replace` 替换原文件（不支持时退回删除 + 移动），并更新哈希缓存。目标被占用或无权限时立即停止，提示关闭游戏后重试。
   - 界面显示总进度、当前文件、速度（最近 4 秒滑动平均）和剩余时间。可点「取消更新」，`.part` 会保留供下次续传。
5. 自更新：如果更新列表里有 `DNFLauncher.exe` 本身，它会被下载为 `DNFLauncher.exe.new`。更新结束后登录器退出，把自己改名为 `.old`，再把 `.new` 改成正式文件名，然后带 `--updated` 参数重新启动。新进程启动后在后台删除 `.old`。如果启动时发现遗留的 `.new`（例如之前用 `--update` 下载的），会先完成替换。
6. 首次在空目录运行（只有 DNFLauncher.exe 和 launcher.ini）也走同样的流程，按清单下载完整客户端。下载前会检查磁盘剩余空间并给出警告。

### 启动游戏

1. 检查游戏 exe 是否已经在运行（按进程名，并核对进程路径是否在本游戏目录下），在运行时询问是否继续。
2. 执行上面的更新流程。失败时可以选择重试、跳过更新直接启动或取消。
3. 仅当设置中开启了「现代 Windows 兼容」时写入兼容标志（见下文，默认关闭，不写注册表）。
4. `POST /api/launcher/login {username,password}`。成功后取 `args`，例如 `99?host?7001?账号?票据?0?…`；HTTP 400 时显示服务端返回的 `{"error":"…"}` 原因。
5. `Process.Start(游戏exe, args)`，工作目录为游戏根目录。
6. 按设置最小化登录器、关闭登录器或保持不变（默认最小化）。

其他界面功能：服务器名称与在线人数（`/api/launcher/config`、`/api/portal/status`，每 60 秒刷新；`/api/launcher/config` 返回的 `host` 与 launcher.ini 的 `host=` 不同时只在日志和底部状态栏提示，不会改写 launcher.ini）、公告列表（`/api/portal/news`，单击查看详情，HTML 会转成纯文本）、「注册账号」用浏览器打开门户注册页、「游戏目录」打开资源管理器、日志区和底部状态栏。

### 命令行

| 参数 | 说明 |
| --- | --- |
| `--check` | 只检查更新，不下载、不显示界面。结果写到 stdout 和 launcher.log。退出码：`0` 已是最新，`2` 有文件需要更新，`1` 出错 |
| `--update` | 无界面检查并下载更新。退出码 `0` 成功，`1` 出错 |
| `--full` | 配合 `--check` / `--update` 使用：忽略 launcher.cache，全部重新计算哈希 |
| `--server=URL` | 覆盖 launcher.ini 中的服务器地址，只对本次运行有效，不写回 |

示例：

```powershell
Start-Process .\DNFLauncher.exe -ArgumentList '--check','--server=http://localhost:8080' -Wait -RedirectStandardOutput check.txt
Get-Content check.txt -Encoding UTF8
```

（这是窗口程序。stdout 被重定向时输出 UTF-8；从 cmd 直接运行时会附加到父控制台输出。）

### 现代 Windows 兼容（默认关闭）

设置中的「现代 Windows 兼容」**默认关闭**，首次运行和默认设置下登录器不写注册表。只有用户在「设置」中手动开启后，启动游戏前才会在
`HKCU\Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers`
为游戏 exe 的完整路径写入 `~ HIGHDPIAWARE`，让系统不对老客户端做位图拉伸，用于解决高 DPI 屏幕下画面模糊。设置页里有这段说明和当前值。

- 可以另外勾选「禁用全屏优化」，追加 `DISABLEDXMAXIMIZEDWINDOWEDMODE`。
- 只增删这两个标志。用户自己设置的其他标志（例如兼容模式）会保留。不会写入 `RUNASADMIN`。
- 关闭开关并保存设置时，如果注册表里有这两个标志就移除（值为空时删除整个注册表值）；没有就不做任何写入，也不会创建 Layers 键。
- 设置字段由旧版本的 `Compat`（默认开启）改名为 `CompatLayers`（默认关闭），所以老用户升级后也是关闭状态。以前写入的标志会保留到用户在设置中保存一次（届时移除）。
- 只写当前用户的注册表，不需要管理员权限。

其他检查（结果写在日志里）：
- 运行库和插件：`d3d8.dll`、`d3dx9_43.dll`、`msvcr71.dll`、`version.dll`、`plugins\core.dll`。缺失时提示，并由更新补齐（前提是服务端清单里有这些文件）。
- 游戏路径：含系统代码页无法表示的字符、含 `# % & ! ; ^ ' \`` 等符号、长度超过 150 个字符、位于 Program Files 下（需要管理员权限，且可能被重定向到虚拟存储）时给出提示。

「设置 → 修复」：
- 「全量校验并修复」：忽略哈希缓存重新校验，下载缺失或损坏的文件。
- 「清除未完成的下载」：删除游戏目录下所有 `.part` 文件。

## 测试

所有脚本都在 `%TEMP%` 下建临时目录，会自动编译并启动 `test\MockServer.cs`，结束时停止它。

- `test\test-installer.ps1`：安装器静默模式。依次验证：无 server.ini 且无 /SERVER 返回 1；/SERVER 格式错误返回 1；服务器无法连接返回 1；缺少 /D 返回 1；用 server.ini 安装到含空格的目录（文件下载与 SHA-256、中文/空格文件名、登录器、备份目录、`DNF_CHINA.cfg` 保留、launcher.ini 的 BOM/name/url/host/[game] exe、无残留 .part）；再次运行全部「已是最新」且不产生新备份；`/KEEPINI`；地址不同时替换并备份 ini；`/SERVER` 优先于 server.ini；安装到新的空目录；server.ini 地址格式错误返回 1；服务器返回被改动的文件时重试 3 次后返回 2 且游戏目录不变；下载中断后用 Range 续传；exe 尾部没有载荷。
  ```
  powershell -ExecutionPolicy Bypass -File launcher\test\test-installer.ps1
  ```
- `test\test-launcher.ps1`：登录器回归。`--check`（有更新返回 2、最新返回 0、`--full`）、`--update`（第一次下载中断后续传）、launcher.ini 不被改写；用 32 位 PowerShell 反射调用 `Compat.ApplyLayers` 验证默认关闭、关闭时不写注册表、开启后写入、再关闭后移除（只使用临时目录下的假 exe 路径）。
- `test\test-gui.ps1`：编译 `test\Shot.cs`（x86）并截图到 `%TEMP%\dnfpatch-gui-test\shots`：登录器主界面（含 host 不一致提示）、设置、服务器地址对话框（已测试连接）、欢迎页离线状态、欢迎页、选择目录、文件清单、下载进度、完成页，并用 ShellLink 创建快捷方式后读回目标路径验证。注意：登录器主界面会读取当前用户真实的 `%APPDATA%\DNF60Launcher\settings.json`（只读，不保存）。
- `test\MockServer.cs`：最小模拟服务端（TcpListener），实现 launcher config、portal status/news、update manifest/check/file（Range、`X-File-Sha256`）、login、`/api/patch/info`、`/download/launcher.exe`。选项：`--patch=目录`、`--launcher=文件`、`--drop=路径`（第一次下载只发一半后断开）、`--corrupt=路径`（返回被改动的内容）、`--host=`、`--cfghost=`、`--slow=毫秒`。

## 降低杀毒软件误报

已经做的：exe 不再携带追加的 zip（不再是自解压 dropper 结构）；不用 WScript.Shell / 反射 COM；登录器默认不写 AppCompatFlags；安装器不写注册表、不提权、不自删除、不启动隐藏进程；完整版本信息、图标、清单；不混淆、不加壳。

仍可能触发启发式或信誉类报毒的原因：未签名的新文件没有下载信誉（SmartScreen「未知发布者」、国内安全软件云查杀）；程序会从网络下载 exe/dll 并写入另一个程序的目录（下载器行为）；登录器启动游戏时带账号票据参数；文件名含「安装器」。最有效的办法是用代码签名证书签名（OV 可用，EV 能更快获得 SmartScreen 信誉）并保持签名主体稳定；发布前可把产物提交给各家厂商的误报申诉通道（微软 WDSI、火绒、360、腾讯电脑管家）。
