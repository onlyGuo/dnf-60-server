# 客户端补丁文件集（client-patch）

## 为什么需要
这份客户端的 `DNF_test.exe` 末尾有一段调试残留（VA `0xD03F80`），把**所有 IPv4 `connect()` 的目标 IP 强制改写成 `127.0.0.1`**，端口保持不变：

```
D03F80: mov eax,[esp+8]            ; sockaddr*
        test eax,eax / jz 放行
        cmp word [eax],2 / jnz 放行 ; AF_INET
D03F8E: mov dword [eax+4],0x0100007F   ; 把 sin_addr 写成 127.0.0.1（文件偏移 0x903F8E，7 字节）
D03F95: jmp [connect]
```

原版 4 处 `connect` 调用（`0xB133F4`、`0xB8788D`、`0xBF86A9`、`0xBF887F`）都改走这个桩。启动参数里的服务器地址、网关返回的频道地址都不生效，客户端永远连本机，所以服务端不在本机时登录后会提示“接收频道信息失败”。

## 修复
把文件偏移 `0x903F8E` 处的 7 字节 `C7 40 04 7F 00 00 01` 改成 7 个 `90`（NOP）。修复版 `DNF_test.exe` 放在仓库的 `client-patch/` 里，SHA-256：

| 文件 | SHA-256 |
|---|---|
| 原版 `DNF_test.exe` | `9af31b2ac276e5ef97d0699751bc7e39d81fc3aa7dd13d7cbe935d9aecd91281` |
| 修复版（`client-patch/DNF_test.exe`） | `1d04ba539b8865a7e2080e64c4cc4967e7b7ea8819d14e861d928f810cea23a1` |

## 怎么保证大家拿到的是正确的补丁
- **仓库**：`client-patch/` 随代码提交，`manifest.json` 记录每个文件的大小和 SHA-256，并用 `obsolete` 列出要删除的旧文件（`plugins/netfix.dll`）。
- **服务端启动时同步**：`ClientPatchService` 把 `client-patch/` 同步到游戏目录（`dnf.paths.game-root`）。游戏目录是空的、是旧版补丁、或者 `DNF_test.exe` 被改坏，启动后都会变成清单里的版本，旧文件先备份到 `data/client-patch-backup/<时间>/`。
- **补丁分发**：这些文件在客户端文件清单里归为「补丁文件」（强制更新），所以 `/download/patch-full.zip`、`/api/patch/info`、登录器更新拿到的都是同一份。
- **Docker 镜像**：镜像内含 `/app/client-patch`（`DNF_PATCH_DIR`），容器启动时用同样的逻辑同步到挂载的游戏目录。镜像里不带游戏资源和 `Script.pvf`，需要部署者自己放进 `game-files/client/`。
- **自动化测试**：`ClientPatchServiceTest` 校验仓库里的清单哈希、修复位置确实是 NOP；`FreshDeployIT` 用空游戏目录启动，检查游戏目录、`/api/patch/info`、`patch-full.zip` 三处都与清单一致，并检查被改坏的文件会被修复。

### 同步模式
环境变量 `DNF_PATCH_SYNC`（配置 `dnf.patch.sync`）：

| 值 | 行为 |
|---|---|
| `overwrite`（默认） | 缺失或哈希不同就覆盖，并清理 `obsolete` 里的旧文件 |
| `missing` | 只补缺失的文件，不覆盖已有文件 |
| `off` | 不同步（自己维护游戏目录里的补丁文件时使用） |

`DNF_PATCH_DIR`（配置 `dnf.patch.dir`）指定补丁目录，默认 `./client-patch`，镜像里是 `/app/client-patch`。

## 更新补丁
改动 `client-patch/` 里的文件后，运行：

```powershell
powershell -ExecutionPolicy Bypass -File client-patch\make-manifest.ps1
```

它重新生成 `manifest.json`。清单和文件哈希不一致时，服务端会拒绝同步该文件并在日志里报错。

## 已弃用：netfix.dll
早期用 `plugins/netfix.dll`（`client-plugins/netfix/`，IAT hook `ws2_32!connect`）绕过这个问题。直接修 exe 更简单，也不会在桩上再叠一层 hook，所以 `netfix.dll` 已不再分发，清单的 `obsolete` 会把服务器和旧游戏目录里的 `plugins/netfix.dll` 删掉。源码保留在 `client-plugins/netfix/` 仅供参考。
