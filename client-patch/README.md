# client-patch：客户端补丁文件集

这是让 2010 国服 60 版本客户端在现代 Windows 上运行、并连接本服务端所需的**全部补丁文件**。它是补丁的唯一来源：

- 补丁包（`/download/patch.zip`、`/download/patch-full.zip`）和登录器的更新清单，都来自服务端游戏目录里「补丁文件」分类的文件；
- 服务端**启动时**会按本目录的 `manifest.json` 校验游戏目录里的补丁文件，缺少或哈希不一致就用这里的版本覆盖，并刷新文件清单；
- Docker 镜像内置本目录（`/app/client-patch`），所以直接用镜像部署时补丁也一定是正确的。

不包含 `Script.pvf`、`ImagePacks*` 等 2GB 的游戏资源，这些由部署者放进游戏目录（`game-files/client`）。

## 文件

| 文件 | 作用 |
| --- | --- |
| `DNF_test.exe` | 脱壳、修复后的客户端主程序，**并且已去掉强制连 127.0.0.1 的调试补丁**（见下） |
| `version.dll` | 代理加载器，启动时自动加载 `plugins\*.dll` |
| `plugins\core.dll` `assist.dll` `gm.dll` | 客户端修复补丁与辅助/GM 面板 |
| `d3d8.dll` `d3dx9_43.dll` | D3D8→D3D9 桥接（现代 Windows 渲染） |
| `msvcr71.dll` `dbghelp.dll` `BugTrap.dll` `DNF.exe.manifest` | 运行库与兼容配置 |

## DNF_test.exe 的服务器地址补丁

之前的调试版本在文件末尾空闲区（VA `0xD03F80`）塞了一段代码，把所有 IPv4 `connect()` 的目标 IP 强制改成 `127.0.0.1`，导致启动参数里的服务器地址和服务端下发的频道地址都无效，服务端不在本机就连不上。

本目录的 `DNF_test.exe` 已去掉这句：文件偏移 `0x903F8E` 起的 7 字节 `C7 40 04 7F 00 00 01`（`mov dword [eax+4], 0x0100007F`）改成 7 个 `90`（NOP）。

| | SHA-256 |
| --- | --- |
| 改前 | `9af31b2ac276e5ef97d0699751bc7e39d81fc3aa7dd13d7cbe935d9aecd91281` |
| 改后（本目录） | `1d04ba539b8865a7e2080e64c4cc4967e7b7ea8819d14e861d928f810cea23a1` |

服务端的单元测试会检查：该偏移处必须是 7 个 `0x90`，防止有人用旧版覆盖回来。

## 修改补丁文件之后

1. 替换/新增文件；
2. 运行 `powershell -ExecutionPolicy Bypass -File client-patch\make-manifest.ps1` 刷新 `manifest.json`；
3. 已废弃的文件在脚本的 `-Obsolete` 参数里列出（默认含 `plugins/netfix.dll`），服务端同步时会从游戏目录删除；
4. 重新构建镜像并发布。

## 同步策略（环境变量 `DNF_PATCH_SYNC`）

| 值 | 行为 |
| --- | --- |
| `overwrite`（默认） | 缺失或哈希不同的补丁文件一律用本目录版本覆盖；旧文件先备份到 `data/client-patch-backup/` |
| `missing` | 只补齐缺失的文件，不覆盖已有文件（管理员想自行替换某个补丁文件时用） |
| `off` | 不同步 |

另可用 `DNF_PATCH_DIR` 指定补丁目录（默认 `./client-patch`，镜像内 `/app/client-patch`）。
