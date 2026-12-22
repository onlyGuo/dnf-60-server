# 阶段 5：残留 `.tvmp` VM 段分级处理方案（`05_vm_resolution.md`）

依据阶段 0 扫描报告（`00_audit_report.md`），`DNF.exe` 的 `.tvmp` 段（`0x01BF2000–0x03885000`，28.57 MB）包含被指令替换/栈序言变异的 12,994 个目标地址（主代码段共 44,454 处 `CALL`、12,067 处 `JMP`、2,997 处函数入口 `E9` 跳入）。

遵循红线 #2（不盲目强行去虚拟化整个 50MB EXE），逐项按优先级分级处置：

| 类别 | 原版关联模块/特征 | 处理策略 | 状态 |
| :--- | :--- | :--- | :--- |
| 1. 反作弊 / CRC / 环境检测 | `CNAntiBot`、`TerSafe.dll`、TVMP 反调试 | **直接剔除**，浏览器端不需要且不移植 | 已完成 |
| 2. 登录 / 封包加解密 | `cls=1` AES/混淆、`0:1` 种子密钥 | **由服务端/WS 网关侧掌控**；自建服 `ch12` 已完整掌握 `a12Decrypt`（`lib/proto.js`），Web 端通过 Go `gateway`（`TCP_NODELAY`）直连 | 已完成 |
| 3. 资源解析与贴图加载 | `NeoplePack_Bill` (`0x00E2F72E`)、`Neople Img File` (`0x00E5BE83`) | 全部位于已脱壳主代码段（`.tvmp` 引用为 0）；已离线实现 `pvf_reader.py`、`npk_reader.py`、`ani_parser.py` | 已完成 |
| 4. 物理/碰撞/动画状态机 | `CCharacter` 行走/奔跑/跳跃/硬直/击退公式（主代码段 `0x505580–0x50970B`, `0x7D0419–0x7D07B8`）+ `Script.pvf` `.chr/.atk/.ani/etcparameter.etc` | **已通过 IDA 9.5 实证提取并写入 Go/Wasm 内核**，不执行任何 `.tvmp` 代码 | 已完成 |
| 5. 已定位的 `.tvmp` 物理辅助 stub | `sub_1FB4D77`（起跳/浮空 `vz` 计算，被 `0x508B2B/4E`, `0x509473`, `0x5096F4`, `0x7CD4BD` 调用）、`sub_1FCE845`（`getGravity`，被 `0x508B61` 调用）、`sub_5951B5`（`CMover::setVelocity` 包装）、`sub_216410B`（`CMover::setAccel` 包装）、`sub_1F99C04`（清除移动轴）、`sub_1FACE78`/`sub_1FB3237`（轴速度 getter） | 遵循红线 #2 **不去虚拟化**：外层公式与常量（`143/119/114/95`, `286/238/136/114`, `-1500`, `hitDelayMs`, `-speed*1000/hitDelayMs`）均已在主代码段提取；后续若实机抓帧发现偏差，可采样 `(输入 → 输出)` 重建等价 Go 函数 | 已记录边界 / 预留采样 |
