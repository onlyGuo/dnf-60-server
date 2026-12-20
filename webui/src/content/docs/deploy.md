# 部署与运维

这一页覆盖从零部署到日常运维的全部内容：运行环境、Docker 部署、服务器配置与频道、补丁分发、PVF 编辑与备份、数据备份与故障排查。

## 运行环境

| 组件 | 要求 |
|---|---|
| Java | JDK 27（项目固定版本，需要 `--enable-native-access=ALL-UNNAMED`） |
| 数据库 | MySQL 8.x（开发环境使用 `mysql:8.4`），字符集 utf8mb4 |
| 客户端文件 | 完整的 60 版本客户端放在 `game-files/client`（PVF 来源与更新分发源） |
| 登录器 / 安装器 | `launcher/dist/DNFLauncher.exe`、`launcher/dist/DNFPatchInstaller.exe`（`launcher\build.cmd` 构建） |
| 前端 | `webui/dist`（`npm run build` 构建，后端优先从这里提供静态文件） |

工作目录为项目根目录，下面这些相对路径都以它为准：

```text
./config/application-local.yml   私密配置（数据库密码等），不进版本库
./game-files/client/              客户端根目录（Script.pvf、ImagePacks2 …），dnf.paths.game-root
./data/                           规则配置 *.etc / *.ini，PVF 备份 data/pvf-backups/
./launcher/dist/                  登录器与安装器 exe，dnf.paths.launcher
./webui/dist/                     前端构建产物
./logs/server.log                 服务端日志（50MB 滚动，保留 14 份）
```

## 直接运行

```bash
# 构建（项目自带 Maven）
mvn.cmd -DskipTests package
cd webui && npm install && npm run build && cd ..
launcher\build.cmd

# 启动（工作目录为项目根）
java --enable-native-access=ALL-UNNAMED -jar target/dnf-cn-server-1.0.1.jar
```

数据库连接写在 `config/application-local.yml`，或用环境变量覆盖：

```yaml
# config/application-local.yml
spring:
  datasource:
    url: jdbc:mysql://192.168.1.25:3306/dnf?useUnicode=true&characterEncoding=utf8&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false
    username: dnf
    password: "你的密码"
dnf:
  admin:
    password: ""        # 留空时首次启动随机生成并打印在日志中
```

| 环境变量 | 默认值 | 作用 |
|---|---|---|
| `DNF_DB_HOST` | `192.168.1.25` | MySQL 主机 |
| `DNF_DB_PORT` | `3306` | MySQL 端口 |
| `DNF_DB_NAME` | `dnf` | 库名 |
| `DNF_DB_USER` | `dnf` | 用户 |
| `DNF_DB_PASSWORD` | 空 | 密码 |
| `DNF_PATCH_SYNC` | `overwrite` | 客户端补丁同步模式：`overwrite` 缺失或不同就覆盖，`missing` 只补缺失，`off` 不同步 |
| `DNF_PATCH_DIR` | 镜像内 `/app/client-patch` | 补丁文件集目录 |

首次启动时 Flyway 自动建表，自动创建超级管理员 `admin`（密码打印在日志中），并把 `application.yml` 中的 `dnf.public-host`、`dnf.public-web-url`、`dnf.server-name`、`dnf.channel.list` 导入数据库。之后这几项以控制台「服务器配置」「频道管理」为准。

## Docker 部署

官方镜像为 **`guoshengkai/dnf60-server:1.0.1`**（Docker Hub，同时有 `latest`；本机构建时也带 `dnf60-server:1.0.1` 标签）（基于 `eclipse-temurin:27-jre`，约 680MB），由项目内 `deploy/deploy.ps1` 在目标服务器上构建并部署。当前生产环境：`192.168.1.25`，目录 `/opt/dnf-server/`。

### 一键构建与部署

在开发机（Windows）项目根目录执行：

```powershell
# 首次：构建 jar 与前端 → 上传构建上下文 → 在服务器上 docker build → 同步 1.9GB 客户端 → compose 启动 → 开放防火墙端口
powershell -ExecutionPolicy Bypass -File deploy\deploy.ps1 -Target root@192.168.1.25 -PublicHost 192.168.1.25

# 之后只更新程序（不再同步客户端文件）
powershell -ExecutionPolicy Bypass -File deploy\deploy.ps1 -SkipGameFiles
```

镜像内容：`/app/app.jar`、`/app/webui/dist`（门户与控制台）、`/app/launcher/dist`（登录器与在线安装器，原样分发，不做任何修改）、`/app/data-template`（规则配置模板，首次启动复制到数据卷）。

`/app/client-patch` 是客户端补丁文件集（修复版 `DNF_test.exe`、`version.dll`、插件、D3D 桥接，附 `manifest.json`）。容器启动时按 `DNF_PATCH_SYNC` 把它同步到游戏目录，空目录、旧版补丁或被改坏的文件都会变成正确版本（旧文件备份到 `data/client-patch-backup/`），并自动归为「补丁文件」，所以 `patch-full.zip` 与登录器更新拿到的都是正确补丁。镜像不含游戏资源和 `Script.pvf`，需要把客户端放到 `game-files/client/`。原因与细节见仓库 `docs/CLIENT_PATCH.md`。

### 目录与卷

| 宿主机 | 容器 | 内容 |
| --- | --- | --- |
| `/opt/dnf-server/game-files/client` | `/app/game-files/client` | 完整客户端（Script.pvf 与更新分发源；PVF 一键应用会原地替换其中的 Script.pvf） |
| `/opt/dnf-server/data` | `/app/data` | `*.etc` / `*.ini` 规则配置、`pvf-backups/` |
| `/opt/dnf-server/logs` | `/app/logs` | `server.log` |
| `/opt/dnf-server/.env` | — | `DNF_DB_PASSWORD=…`、`DNF_PUBLIC_HOST=…`（权限 600，不进版本库） |

### docker-compose.yml（实际使用）

```yaml
services:
  dnf60-server:
    image: ${DNF_IMAGE:-guoshengkai/dnf60-server:1.0.1}
    container_name: dnf60-server
    restart: unless-stopped
    network_mode: host            # 频道端口可在控制台随时增删启停，无需改端口映射
    stop_grace_period: 40s        # 停止时先让所有在线玩家存档落库
    environment:
      DNF_DB_HOST: 127.0.0.1      # 同机的 MySQL 容器 dnf-mysql（mysql:8.4，3306）
      DNF_DB_PORT: "3306"
      DNF_DB_NAME: dnf
      DNF_DB_USER: dnf
      DNF_DB_PASSWORD: ${DNF_DB_PASSWORD}
      DNF_PUBLIC_HOST: ${DNF_PUBLIC_HOST:-192.168.1.25}   # 仅首次初始化，之后以控制台「服务器配置」为准
      JAVA_OPTS: "-XX:MaxRAMPercentage=60 -XX:+UseG1GC"
    command: ["--dnf.public-host=${DNF_PUBLIC_HOST:-192.168.1.25}"]
    volumes:
      - /opt/dnf-server/game-files:/app/game-files
      - /opt/dnf-server/data:/app/data
      - /opt/dnf-server/logs:/app/logs
```

### 常用命令

```bash
cd /opt/dnf-server
docker compose ps                    # 状态（含健康检查）
docker compose logs -f --tail 200    # 实时日志
docker compose restart               # 重启（在线玩家先落库再断开）
docker compose down && docker compose up -d
```

### 注意事项

- **端口与防火墙**：Web 8080/tcp、网关 7000~7004/tcp、频道端口/tcp、UDP 5063。部署脚本会在 firewalld 中开放默认端口；**在控制台新建频道使用新端口时，记得在宿主机防火墙放行**。MySQL 3306 只对局域网 192.168.1.0/24 开放。
- **对外地址**：容器内看不到玩家实际访问的地址，必须在控制台「服务器配置」中填写固定 IP 或 DDNS 域名；补丁包与登录器使用的地址都来自这里。
- **同一数据库只能运行一个服务端实例**，否则在线存档会互相覆盖。
- MySQL 的 `max_allowed_packet` 需大于 32MB（PVF 待应用变更存在数据库中，单文件上限 32MB）。
## 服务器配置

控制台「服务器配置」（超级管理员）管理以下内容，保存后**立即生效**：

| 项目 | 说明 |
|---|---|
| 服务器名称 | 门户、登录器、补丁包 `server.ini` 中显示 |
| 对外地址模式 | 固定 IP（IPv4）或 DDNS 域名 |
| 对外地址 | 网关下发的频道 IP、登录器启动参数 `host`、补丁包 `host=` 使用它（DDNS 时为解析结果） |
| Web 端口 | 只用于拼接默认的对外 Web 地址，不改变实际监听端口 |
| 对外 Web 地址 | 补丁包 `url=`、MCP 端点、注册页地址；留空时为 `http://对外地址:Web端口`（80 省略） |

只读项（`application.yml`，修改需重启）：网关端口、UDP 端口、绑定地址 `dnf.bind-host`、Web 实际监听端口 `server.port`。

### DDNS

- DDNS 模式下每 60 秒（`dnf.ddns-refresh-ms`）把服务器和各频道用到的域名解析为 IPv4，取第一个 A 记录。
- 解析失败时继续使用上次成功的结果，并在实时日志中告警（持续失败只告警一次）。从未解析成功时对外 IP 为空：网关下发空 IP，登录器登录接口返回 409。
- 「立即解析」会马上解析全部域名。Java 自带约 30 秒 DNS 缓存，记录变化后最多约 90 秒生效。

> [!TIP]
> 已安装的登录器使用 `launcher.ini` 里的 `url` 连接服务器，修改对外 Web 地址后，老玩家的登录器不会自动改地址。如果网址变了，请在公告里提醒玩家重新下载补丁，或者保留旧地址的反向代理。

## 频道管理

控制台「频道管理」列出每个频道的配置与运行状态，每 5 秒刷新：

| 字段 | 说明 |
|---|---|
| 频道号 | 1~255，客户端用 `Channel N` 匹配频道映射，创建后不可修改 |
| 端口 | 唯一，不能与网关端口、Web 端口冲突 |
| 类型 | 普通 / 决斗（PVP） |
| 人数上限 | 下发给客户端显示负载 |
| 地址 | 继承服务器（默认），或单独的固定 IP / DDNS 域名 |
| 启用 | 启用的频道在服务端启动时自动监听；停用立即停止监听 |
| 排序 | 决定网关下发频道的顺序 |

运行时行为：

- 新建且启用 → 立即监听。修改端口 → 关闭旧端口（玩家落库后断开）并监听新端口。修改名称、类型、人数 → 原地更新。
- 「停止」「重启」只影响本次运行，不改「启用」；服务端重启后按「启用」决定是否监听。
- 停止 / 删除时，在每个会话的业务线程里**先落库再断开**，最多等待 15 秒完成断线流程。
- 端口被占用等监听失败时，状态显示「监听失败」与原因；新建或修改接口仍会保存配置并给出警告。
- PVF 一键应用期间所有频道「暂停接入」：端口不关闭，但新连接会被立即关闭。

## 补丁分发

| 地址 | 内容 |
|---|---|
| `GET /download/patch.zip`（主推） | 在线安装器 `DNF60怀旧服补丁安装器.exe`（原样）+ `server.ini`（名称、url、host）+ `安装说明.txt` |
| `GET /download/patch-full.zip` | 离线完整补丁：修复文件 + `DNFLauncher.exe` + `launcher.ini` + `补丁说明.txt` |
| `GET /download/installer.exe` | 安装器原样（运行时需要手动输入服务器地址） |
| `GET /download/launcher.exe` | 登录器原样 |
| `GET /download/patch.exe` | 旧地址，302 跳转到 `patch.zip` |
| `GET /api/patch/info` | 服务器名称与地址、安装器与登录器的大小和 SHA-256、补丁文件清单 |

- **补丁文件**是客户端文件清单中分类为「补丁文件」（patch）的文件，在控制台「文件管理」中设置分类。安装器只下载这些文件；登录器按完整清单（「普通资源」+「补丁文件」）更新，「不分发」的文件不会出现在清单中。
- 服务端**不修改 exe**，也不把 zip 追加到安装器尾部；zip 在请求时流式生成，`server.ini` 为 UTF-16LE 带 BOM。
- 「强制更新」（required）的文件，玩家本地内容不一致时一定会被覆盖；非强制的文件只在缺失时下载。
- 替换或上传客户端文件后，清单版本变化，登录器下次启动自动更新。手动改了磁盘上的文件时，在「文件管理」中执行「重新扫描」。

## PVF 编辑与备份

控制台「PVF 管理」：

1. **编辑**：打开文件 → 「编辑」→ `Ctrl+S` 保存为待应用变更（可填备注）。普通脚本使用 CP949，`*.chn.*` 中文字符串文件使用 GBK，内容中有该编码表示不了的字符时会拒绝保存并指出行号。二进制文件只能「上传替换」。
2. **审阅**：「待应用变更」列出路径、操作、大小、修改人、时间、备注、冲突标记；点击查看并排差异，可撤销单项。
3. **一键应用**：确认后台任务依次执行 准备 → 生成新 PVF → 断开在线玩家 → 备份当前 PVF → 替换 Script.pvf → 重新加载 PVF 与脚本 → 刷新客户端清单 → 恢复频道 → 清理待应用变更，界面实时显示步骤、进度与日志。
4. **失败处理**：替换之前失败时什么都不变；替换之后失败时自动用本次备份恢复并重新加载（任务状态「已回滚」，待应用变更保留）。
5. **备份**：每次应用或恢复前自动备份到 `data/pvf-backups/Script-yyyyMMdd-HHmmss.pvf`，只保留最近 5 份。「备份」页可以从任意一份恢复（同样会断开玩家，并在恢复前再备份一次）。

> [!WARNING]
> 一键应用会断开**所有**频道玩家，请在低峰期操作；玩家需要重启登录器下载新的 Script.pvf（约 85MB）。已经打开游戏的玩家，客户端与服务端 PVF 不一致可能导致物品、任务显示异常。

手动替换了磁盘上的 Script.pvf 时，用「重新加载」从磁盘读取（不断开玩家）。

## 数据备份

| 数据 | 位置 | 备份方式 |
|---|---|---|
| 账号、角色、物品、公会、拍卖、脚本与历史版本、配置、审计 | MySQL | 定时 `mysqldump`（见下） |
| Script.pvf | `game-files/client/Script.pvf` | 一键应用自动备份到 `data/pvf-backups/`（5 份）；大改前另行复制一份 |
| 客户端文件 | `game-files/client/` | 文件系统备份 |
| 规则配置 | `data/*.etc`、`data/*.ini` | 随仓库或文件系统备份 |
| 私密配置 | `config/application-local.yml` | 妥善保管 |

```bash
# 每天 05:00 备份数据库（--single-transaction 不锁表，在线也能备份）
mysqldump -h 127.0.0.1 -u dnf -p --single-transaction --routines --default-character-set=utf8mb4 dnf \
  | gzip > /backup/dnf-$(date +%F).sql.gz
```

> [!TIP]
> 恢复数据库前先停服或停止全部频道：在线玩家的内存存档会在下一次落库时覆盖恢复出的数据。

## 日常运维清单

| 场景 | 做法 |
|---|---|
| 查看运行状况 | 控制台「仪表盘」：运行时长、内存、在线、端口监听、业务线程、脚本错误数、PVF 与文件清单状态 |
| 发全服公告 | 仪表盘底部「全服公告」（通过 `gm.broadcast` 发给所有在线玩家），或门户「公告管理」 |
| 玩家进不去 | 检查账号状态 → 频道是否运行、有无监听失败 → 对外 IP 是否是玩家能访问的地址（内网 IP 给外网玩家会连不上）→ 实时日志中 LOGIN 的失败原因 |
| 换服务器 IP | 「服务器配置」改对外地址；已在线玩家下次登录生效，一般不需要重启频道 |
| 修协议 | 「协议管理」改脚本保存，看「实时日志」分类 script 的错误；出问题用历史版本回滚 |
| 改 PVF | 「PVF 管理」编辑 → 审阅 → 低峰期一键应用 |
| 交给 AI | 「MCP / Agent」创建令牌，按需选 readonly 或 full |
