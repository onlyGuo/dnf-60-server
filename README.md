# DNF 国服 60 版本服务端（Java 重写）

由 DNF60A12-Server（C++）与已在 `DNF_test.exe` 上实测的 C# 服务端移植而来。Java 负责网络、加解密、会话、存档、PVF、Web；**协议逻辑全部是 JS 脚本**（GraalJS），可在控制台随时增删改、热更新。

## 组成
| 目录 | 内容 |
|---|---|
| `src/main/java` | Spring Boot 4.2 + Java 27：Netty（网关 7000~7004、频道 7101/7200/10001/10002、UDP 5063）、JS 引擎、MySQL 存档、REST 接口 |
| `src/main/resources/scripts` | 内置协议脚本（channel/bridge）、公共库（lib）、事件（event）、Monaco 类型声明 `_typings/dnf-api.d.ts` |
| `src/main/resources/db/migration` | Flyway 表结构 |
| `webui/` | Vite + Vue 3.6 Vapor：前台门户 + 管理控制台（账号/角色/数据库/文件/协议管理、实时日志） |
| `launcher/` | C# 登录器 `DNFLauncher.exe`（登录、哈希比对更新、启动游戏）与补丁安装器 `DNFPatchInstaller.exe` |
| `game-files/client` | 完整游戏客户端（PVF 来源 + 更新分发源，不进版本库） |
| `client-patch/` | 客户端补丁文件集（修复版 `DNF_test.exe`、`version.dll`、插件、D3D 桥接）+ `manifest.json`；服务端启动时同步到游戏目录，镜像里也带这份，详见 `docs/CLIENT_PATCH.md` |
| `data/` | `*.etc`/`*.ini` 规则配置 |
| `docs/` | `SCRIPTS.md`（基础协议与公共库）、`SCRIPTS_ITEMS.md`、`SCRIPTS_DUNGEON.md`、`SCRIPTS_SOCIAL.md`、`PVF_CATALOGS.md`、`SERVER_CONFIG.md`（服务器设置/频道管理/补丁下载）、`PVF_EDITING.md`（PVF 格式、编辑与一键应用）、`MCP.md`（AI Agent 管理接口） |
| `agent-skill/` | AI Agent 技能 `dnf60-server-admin`（SKILL.md + references），构建时打进 classpath，`/download/agent-skill.zip` 下载 |

## 运行
1. MySQL：192.168.1.25 的 Docker 容器 `dnf-mysql`（mysql:8.4，数据 `/opt/dnf-mysql/data`，3306 只对 192.168.1.0/24 开放）。连接信息在 `config/application-local.yml`（不进版本库）。
2. 构建：`mvn.cmd -DskipTests package`（项目自带 Maven，固定 JDK 27）；前端 `cd webui && npm run build`；登录器 `launcher\build.cmd`。
3. 启动：`java --enable-native-access=ALL-UNNAMED -jar target\dnf-cn-server-1.0.1.jar`（工作目录为项目根）。
4. 门户 `http://服务器:8080/`，控制台 `/admin`。首次启动自动创建超级管理员 `admin`，密码打印在日志中。
5. AI Agent 管理：超级管理员调用 `POST /api/admin/mcp/tokens` 创建 MCP 令牌，客户端接入 `http://服务器:8080/mcp`（`Authorization: Bearer <令牌>`），见 `docs/MCP.md`。
6. 对外部署：在控制台「服务器设置」中修改服务器名称、对外地址（固定 IP 或 DDNS 域名）与对外 Web 地址，在「频道管理」中增删改频道，均立即生效。`application.yml` 的 `dnf.public-host` / `dnf.public-web-url` / `dnf.channel.list` 只在首次启动时导入数据库（见 `docs/SERVER_CONFIG.md`）。

## 玩家流程
门户下载 `patch.zip`（原样安装器 + server.ini）→ 解压后运行安装器，选择原版客户端目录（或空目录），在线下载补丁文件与登录器（也可下载离线完整补丁 `patch-full.zip` 手动解压）→ 打开 `DNFLauncher.exe` → 自动比对哈希并下载缺失/变化的文件 → 登录（服务端签发一次性票据）→ 启动 `DNF_test.exe 99?host?7001?账号?票据?…`。

## 测试
`mvn.cmd -o test "-Dtest=*Test,*IT"`：PVF 目录与回写单元测试（无修改重写与原文件逐字节一致）+ 8 个集成测试（登录建角选角、城镇多人、物品商业、副本战斗组队、社交 PVP 公会拍卖、服务器设置与频道启停及补丁下载、PVF 编辑一键应用与回滚、MCP 服务），使用库 `dnf_test`（可用 `-Ddnf.test.db-url=` 覆盖）。PVF 回写测试一律复制到临时目录进行。

## Docker 部署
镜像：`guoshengkai/dnf60-server:1.0.1`（也有 `latest`；基于 eclipse-temurin:27-jre）。镜像内含 `/app/client-patch`，容器启动时把修复版 `DNF_test.exe` 等补丁文件同步到游戏目录（`DNF_PATCH_SYNC`：`overwrite` 默认 / `missing` / `off`）。镜像里**没有**游戏资源和 `Script.pvf`，把客户端放到挂载卷的 `game-files/client/` 即可。

- 直接用镜像：`docker compose -f deploy/docker-compose.yml up -d`（需要先准备 MySQL、`.env`，见部署文档）。
- 从源码构建并部署到 192.168.1.25：`powershell -ExecutionPolicy Bypass -File deploy\deploy.ps1`（构建 jar 与前端，在服务器 `docker build`，同步客户端到 `/opt/dnf-server/game-files`，`docker compose up -d`，开放防火墙端口；之后更新程序加 `-SkipGameFiles`）。
- 发布镜像到 Docker Hub：`$env:DOCKERHUB_PASSWORD='…'; powershell -ExecutionPolicy Bypass -File deploy\publish.ps1`（部署机访问不了 Docker Hub，脚本把镜像导出到本机后用 crane 推送）。

部署文档在门户「文档 → 部署与运维」，源文件 `webui/src/content/docs/deploy.md`。