# 阶段 4：核心手感内核 Wasm 化与逐帧数值对拍报告（`04_diff_report.md`）

## 1. 架构与编译产物

- **核心内核**：`web-client/core/sim/`（纯 Go 1.27，零 DOM / 零 Win32 依赖）
- **数据来源**：`web-client/public/assets/packs/core.json`（直接从 `D:\DNF\国服\A12\Script.pvf` 解析提取，包含 `swordman.chr` 物理参数、`attack1..3.atk` 击退/浮空/反应参数、鬼剑士 9 组与哥布林 5 组二进制 `.ani` 帧延迟、锚点偏移与 3D Hitbox/Hurtbox）
- **双端编译产物**：
  - 原生命令行基准与对拍器：`web-client/tools/bin/golden.exe`、`web-client/tools/bin/diff_runner.exe`
  - 浏览器 WebAssembly：`web-client/public/wasm/core.wasm`（**`4,472,067` 字节 / `4.26 MB`**）+ `wasm_exec.js`

## 2. 逐帧精度策略

- 逻辑步长严格固定为 **60 Hz**（`16.6667 ms`/tick），与 `requestAnimationFrame(dt)` 完全解耦。
- 所有物理计算与 RNG（显式 LCG，种子 `0x1337A120`）均使用确定性 `float64`（IEEE-754）/ 整数状态机，消除跨平台（`amd64` vs `wasm32`）精度漂移。
- 动画帧推进严格依据 `.ani` 文件内解析出的毫秒 `delay_ms` 累积步进。

## 3. 对拍验证结果（IDA 实证校准后 · Native vs Wasm）

### 关键物理常数校准（`D:\DNF\国服\A12\DNF.exe` + `etc/etcparameter.etc`）

| 参数 | 校准前（估算） | 校准后（IDA/PVF 实证） | 证据地址 |
| :--- | :--- | :--- | :--- |
| 行走 X / 斜 X | `187` px/s | **`143` / `119` px/s** | `0x5082BB–0x508315`, `flt_10D65C0/C4`, `0x50932F` |
| 行走 Y / 斜 Y | `119` px/s | **`114` / `95` px/s** | `flt_10D65B8/BC`, `0x50935B` |
| 奔跑 X / 斜 X | `323` px/s | **`286` / `238` px/s** | `0x7D0419`, `0x7D0773`, `flt_10D9C4C` |
| 奔跑 Y / 斜 Y | `170` px/s | **`136` / `114` px/s** | `0x7D0445`, `0x7D0789`, `flt_10D9C48` |
| 空中 Y / 斜 Y | `77.35` px/s | **`57` / `47` px/s** (`>> 1`) | `0x509644`, `0x509663` |
| 前冲跳 X / Y | 同普通跳 | **`286` / `0` px/s** | `0x509497–0x5094BB` |
| 重力加速度 | `1180` px/s² | **`1500` px/s²** | `0x6ED352`, `0x6EE2C3`, `0x6FA932` |
| 起跳初速度 `vz` | `494.5` (`430×1.15`) | **`430` px/s** (峰高 `58.08 px`) | `swordman.chr` `[jump power]` (`sub_1FB4D77` 为 `.tvmp`) |
| 哥布林硬直 | 固定 `24` ticks | **`437 ms` / `27` ticks** | `0x506440–0x50647C`, `etcparameter.etc` L54–56 |
| 击退减速度 | `vx *= 0.88` 指数 | **`-speed×1000 / hitDelayMs` 线性** | `0x5064AF–0x5064BA` |
| 起身无敌 | 无 | **`500 ms` (PvE) / `30` ticks** | `0x5083F8`, `etcparameter.etc` L57 |

### 对拍结果

执行命令：
```bash
web-client\tools\bin\diff_runner.exe web-client\public\assets\packs\core.json web-client\tests\golden
node web-client\tools\wasm_diff_runner.mjs
```

| 基准用例 | 帧数 | 关键实测指标 | Native 对拍 | Wasm 对拍 |
| :--- | ---: | :--- | :--- | :--- |
| `01_move_dash_turn.jsonl` | 240 | `walk_vx=143`, `dash_vx=286`, `final_x=542.167` | **PASS (0 diff)** | **PASS (0 diff)** |
| `02_jump_air.jsonl` | 180 | `peak_z=58.083`, `air_ticks=34`, `air_vx=143` | **PASS (0 diff)** | **PASS (0 diff)** |
| `03_combo_buffer_cancel.jsonl` | 180 | 6 帧输入缓冲、取消窗口、三连招衔接 | **PASS (0 diff)** | **PASS (0 diff)** |
| `04_hit_hitstop_juggle.jsonl` | 300 | 3 命中 `[53, 79, 109]`, `hitstop=15`, `hitstun=27`, `maxGZ=70.95`, `combo=3`, `goblin_x: 520→597.277` | **PASS (0 diff)** | **PASS (0 diff)** |
| **合计** | **900** | | **100% 逐帧零误差** | **100% 逐帧零误差** |

> [!NOTE]
> **透明度说明**：行走/奔跑/空中/前冲跳速度、标准重力、硬直公式、线性击退减速、起身无敌时间均已从脱壳 `DNF.exe` 与 `Script.pvf` 直接提取验证；仅 `sub_1FB4D77`（起跳 `vz` 换算）与 `sub_1FCE845`（实时重力读取）位于 `.tvmp` 内，未强行去虚拟化，待后续若挂载实机抓帧再做二次微调。
