# 阶段 0：可执行文件与 VM 边界摸底报告（`00_audit_report.md`）

- **分析对象**：`D:\DNF\国服\A12\DNF.exe`（2011 国服 A12 脱壳版，`53,784,576` 字节 / `51.29 MB`，MD5 `1282906EC35AB73BFAF7BADCB999AFB5`）
- **对比样本**：`D:\DNF\国服\A12_backup\DNF_packed.exe`（原加壳版，`32,712,056` 字节 / `31.20 MB`，MD5 `B92B877323792878C327169BA7E88F3D`）
- **评估日期**：2026-12-22
- **Go / No-Go 结论**：**GO（走“真实 PVF/NPK 数据驱动核心 + Wasm + WebGL2 外壳 + WS↔TCP 网关”路线，不强行去 VM 化）**

---

## 1. PE 结构与节表

- 格式：PE32 (`0x10B`)，x86 (`0x14C`)，Subsystem `2` (GUI)，13 节
- 编译时间戳：`0x4DF39824`（`2011-06-11 16:30:28 UTC`）
- `ImageBase`: `0x00400000`
- `EntryPoint`: RVA `0x00B1B8F2` / VA `0x00F1B8F2`（标准 VC CRT 启动：`6a 60 68 98 a5 36 01 e8 12 19 00 00`）
- `SizeOfImage`: `0x035EB000`

| 节名 | VA 区间 | 虚拟大小 | 文件大小 | 熵值 | 性质 |
| :--- | :--- | ---: | ---: | ---: | :--- |
| `nsn` #0 | `0x00401000–0x010A4946` | 12.64 MB | 12.64 MB | 6.689 | **已脱壳主代码段**（原加壳版熵值 7.941） |
| `nsn` #1 | `0x010A5000–0x014364B7` | 3.57 MB | 3.57 MB | 5.199 | 只读数据 / 字符串 / RTTI / 虚表 |
| `nsn` #2 | `0x01437000–0x01AB21A4` | 6.48 MB | 3.87 MB | 5.376 | 已初始化数据 / 全局对象 |
| `nsn` #3 | `0x01AB3000–0x01AE8241` | 0.21 MB | 0.21 MB | 0.000 | 零填充区 |
| `nsn` #4–6 | `0x01AE9000–0x01B90000` | 0.66 MB | 0.65 MB | 2.5–7.99 | 辅助数据/重定位相关 |
| `nsn` #7 | `0x01B90000–0x01BF2000` | 0.39 MB | 0.39 MB | 6.338 | `X|R` 已脱壳代码 |
| **`.tvmp`** | **`0x01BF2000–0x03885000`** | **28.57 MB** | **28.57 MB** | **6.293** | **TenProtect/VMProtect 变异代码区（无加密高熵块）** |
| `nsn` #9–10 | `0x03885000–0x0395F300` | 0.86 MB | 0.86 MB | 7.03–7.99 | 辅助区 |
| `nsn` #11 | `0x03960000–0x039E6300` | 0.54 MB | 0.54 MB | 6.845 | `X|R` 代码区 |
| `.idata` | `0x039E7000–0x039EA23E` | 12.6 KB | 16.0 KB | 5.001 | 重建导入表 |

---

## 2. 核心引擎依赖（IAT 导入表）

| 子系统 | 依赖 DLL | 说明 |
| :--- | :--- | :--- |
| 图形渲染 | `d3d8.dll` (1), `DDRAW.dll` (1), `GDI32.dll` (25), `ijl15.dll` (4) | D3D8 + DirectDraw 混合 2D 精灵渲染，Web 端映射为 **WebGL2 Sprite Batching** |
| 音频 | `fmod.dll` (29), `DSOUND.dll` (1), `WINMM.dll` (12) | FMOD 音效/流媒体播放，Web 端映射为 **Web Audio API** |
| 输入 | `DINPUT8.dll` (1), `USER32.dll` (82), `IMM32.dll` (16) | DirectInput 键盘轮询 + Win32 消息，Web 端映射为 **每帧按键位图快照** |
| 网络 | `WS2_32.dll` (32), `WININET.dll` (19), `urlmon.dll` (1), `iphlpapi.dll` (2) | 原生 TCP/UDP Socket，Web 端通过 **WebSocket↔TCP 轻量网关** 接入 |
| 运行时 | `MSVCRT.dll` (25), `MSVCP60.dll` (2) | VC6 C++ 运行时；主代码段含 `166,481` 处 x87 FPU 指令 (`D8..DF`) |

---

## 3. VM / `.tvmp` 边界分析

### 量化扫描结果（`nsn` #0 主代码段 `0x00401000–0x010A4946`）
- 主代码段常规 x86 特征：`55 8B EC` 序言 **28,529** 处、`6A FF 68` SEH 序言 **11,952** 处、RTTI 类名 **1,970** 个（非 UI 控件类 **1,665** 个）。
- 跨入 `.tvmp`（`0x01BF2000–0x03885000`）的引用：
  - `E8 CALL`：**44,454** 处
  - `E9 JMP`：**12,067** 处
  - 唯一 `.tvmp` 目标地址：**12,994** 个
  - 函数入口级 `E9` 跳入（前驱为 `CC/90/C3`）：**2,997** 处
- `.tvmp` 内容画像（458 个 64KB 块）：
  - 全零块：`0`，熵 > 7.2 高熵压缩/加密块：`0`，常规代码/变异指令熵块：**458**
  - 采样入口汇编（如 `0x01C110FE`、`0x021E88DA`、`0x0380ACE4`）呈现典型 **指令替换/栈操作变异**（如 `lea esp,[esp-4]; mov [esp],ebp; mov ebp,[esp]; ...`、`pushfd; push eax; ...`），**并非传统高熵密文字节码**，但分布极广（覆盖主代码段 `0x00401000–0x01001000` 全部区域）。

### 关键符号与字符串定位
- **完全位于已脱壳主代码/只读数据段**：
  - `NeoplePack_Bill` (`0x013376C8`) → 仅 main code 引用 `0x00E2F72E`（`.tvmp` 引用 0）
  - `Neople Img File` (`0x0133B3CC`) → 仅 main code 引用 `0x00E5BE83`, `0x00E5D47D`, `0x00E5D830`（`.tvmp` 引用 0）
  - `[jump power]` (`0x012C5604`), `[move speed]` (`0x012C569C`), `setScrollBasisObject` (`0x010E3F44`), `CNAntiBot` (`0x0131F86C`)
  - 核心 RTTI 类：`CNGameCore`, `CNRDStage`, `CNRDDungeon`, `CNRDDungeonMap`, `CNAnimationLoader`, `CNRDSkill`, `CNAIMonster`, `CNGameSocket`, `CharUDPSocket`, `CNRDSecuService`, `CNCrypto*`

### 结论（分类与处置）
| 分类 | 说明 | Web 端处置策略 |
| :--- | :--- | :--- |
| 反作弊 / CRC / 壳初始化 | `CNAntiBot`、`TerSafe.dll`、TVMP 反调试 | **直接剔除**（不移植） |
| 登录 / 协议加解密 | `cls=1` AES/校验（服务端已完全掌控，见 `ch12` `lib/proto.js`） | **由 WS↔TCP 网关或协议层处理** |
| 业务 / UI | 448 个 `CNRD*` 窗口类与脚本 | **Web 端重构轻量 UI 外壳** |
| 核心每帧循环 / 物理 / 动画 | 帧循环与资源加载锚点在主代码段，但约 2,997 个函数入口被 `.tvmp` 变异/偷序言；同时 **全部物理常数、动画帧延迟、攻击框/受击框均明文保存在 `Script.pvf` 中** | **基于真实 `Script.pvf` 数据编写纯净 Wasm 内核 + 逐帧对拍验证**（不强行去虚拟化 28.5MB `.tvmp`） |

---

## 4. 2GB 游戏资源格式盘点（`D:\DNF\国服\A12\`）

| 目录/文件 | 文件数 | 体积 | 封装格式与解码可行性 |
| :--- | ---: | ---: | :--- |
| `ImagePacks2/` | 978 | 1,709.57 MB | `NeoplePack_Bill\0` NPK，采样全为 `Neople Img File` **v2**（ARGB1555/4444/8888 + zlib），可直接离线转 WebP |
| `ImagePacks4/` | 79 | 111.62 MB | 同上，采样全为 IMG **v2** |
| `SoundPacks/` | 50 | 372.18 MB | `NeoplePack_Bill\0` NPK，采样全为标准 **RIFF/WAV**，Web Audio 可直接解码 |
| `Music/` | 162 | 217.61 MB | 标准 **OGG Vorbis**，浏览器原生流式播放 |
| `Script.pvf` | 1 | 150.83 MB | 205,087 条目，`rotr32(v ^ key, 6)`（仓库 `PvfArchive.java` 已完全支持） |
| `Video/` | 98 | 84.01 MB | 技能演示/过场视频（按需跳过或懒加载） |
| `fonts/` | 4 | 9.53 MB | 客户端字体 |
| `start/` | 376 | 88.50 MB | TenProtect 启动器资源（**Web 端丢弃**） |

---

## 5. 本地工具链与风险清单

- **已具备**：`node v24.22.2` / `npm 11.19.1`、`go 1.27.4`（原生支持 `GOOS=js GOARCH=wasm` 与高性能 WS 网关）、Python 3.14（`Pillow` 支持 **WebP 编码**、`numpy`、`websockets`）、VS2026 x86 MSVC、Java 27 / Maven、**IDA Professional 9.5 + `ida-pro-mcp` (`127.0.0.1:13337`, `hexrays_ready: true`)**。
- **未安装 / 未启用**：`emcc`（Emscripten）、`rustc`/`cargo`、`clang`（VS Llvm 目录无 `clang.exe`）、`frida`、`capstone`、`ffmpeg`。
- **架构选型调整**：使用 **Go 1.27.4** 编写纯逻辑、零 DOM/Win32 依赖的 `core/` 内核，可**同时**编译为原生命令行 `core.exe`（高速自动化逐帧对拍）和浏览器 WebAssembly `core.wasm`（零额外下载工具链）。
- **IDA 实证关键地址与常数（2026-12-22 复核更新）**：
  - `CSafeInt::set` = `0x004066A0`, `CSafeInt::get` = `0x00E8B9C0`, `CSafeFloat::get` = `0x00455D30`, `__ftol` = `0x00F16A1C`
  - `CCharacter::loadChr` = `0x00AD6650`, `CAttackInfo::loadAtk` = `0x00A5CA30`, `CCharacterData` ctor = `0x005AEAB0`
  - `CCharacter` 虚表起始 = `0x012018C4`（`vtable[0x4E4]`=`getMoveSpeedRate` `0x51B3E0`, `vtable[0x55C]`=`setMoveSpeed` `0x505980`, `vtable[0x568]`=`0x505460`, `vtable[0x56C]`=`setMoveDir` `0x505580`, `vtable[0x664]`=`0x505910`, `vtable[0x668]`=`0x505A60`）
  - **行走速度**（`0x5082BB–0x508315`, `flt_10D65B8–10D65C4`, `0x50932F–0x50937E`）：`X=143 (0x8F)`, `X_slant=119 (0x77)`, `Y=114 (0x72)`, `Y_slant=95 (0x5F)` px/s
  - **奔跑速度**（`0x7D0419–0x7D046C`, `0x7D076D–0x7D07B8`, `flt_10D9C48–10D9C4C`）：`X=286 (0x11E = 2×143)`, `X_slant=238 (0xEE = 2×119)`, `Y=136 (0x88)`, `Y_slant=114 (0x72)` px/s
  - **空中速度**：普通跳 `0x5095CF–0x50967B` (`X=143/119, Y=114>>1=57 / 95>>1=47`)；前冲跳 `0x509497–0x5094BB` (`X=286, Y=0`)
  - **标准 Z 轴重力**：`0x6ED352`, `0x6EE2C3`, `0x6FA932` (`push -1500; push 2; call setAccel`)
  - **硬直与击退减速公式**（`0x5062F0–0x5064BA` + `etc/etcparameter.etc` 第 54–57 行）：
    - `g_hitRecoveryMax` (`0x182C0D8`) = `2000` (PvE) / `3000` (PvP)
    - `g_hitDelayTimeMax` (`0x182C0E8`) = `500 ms`；`g_hitDelayTimeMin` (`0x182C0F8`) = `0 ms`
    - `g_standUpInvincibleTime` (`0x182C108`) = `500 ms` (PvE) / `700 ms` (PvP)
    - 击退线性减速度：`accel = speed * (-1000) / hitDelayMs`（`0x5064AF`: `imul eax, 0FFFFFC18h`）
    - 水平反弹系数：`vx = int(vx * -0.2)`（`0x5075B8`: `imul 0x99999999; sar edx, 1`）
  - **落入 `.tvmp` 的物理辅助函数**：起跳 `vz` 计算 `sub_1FB4D77`、重力读取 `sub_1FCE845`、速度设置包装 `sub_5951B5` / `sub_216410B`（均已记录 VA，遵循红线 #2 不强行去虚拟化）。
- **风险与约束**：
  1. 虽然大部分状态切换与常数已在主代码段通过 IDA Hex-Rays/反汇编直接提取验证，但起跳 `vz` (`sub_1FB4D77`) 与实时重力读取 (`sub_1FCE845`) 仍位于 `.tvmp` 中，采用实测 `Script.pvf` `[jump power]=430` 与 EXE `-1500 px/s²` 对齐，并通过 `diff_runner` 验证原生与 Wasm **100% 逐帧零误差**。
  2. `Script.pvf` 内 `.ani`/`.atk` 为二进制/编译格式，需通过 Python 解析器精确提取帧时长、锚点、贴图索引与碰撞框。
  3. 严禁一次性把 2.55 GB 资源打入静态目录：必须按分片导出 `manifest.json` 并通过 Web Worker + OPFS 按需缓存。
