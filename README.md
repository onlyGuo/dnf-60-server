<div align="center">

# DNF 60 版本服务端 · Java 重写版

**把当年那个再也回不去的夏天，装进一个 Docker 容器。**

[![Java](https://img.shields.io/badge/Java-27-orange?logo=openjdk)](https://openjdk.org/)
[![Spring Boot](https://img.shields.io/badge/Spring%20Boot-4.2-6DB33F?logo=springboot)](https://spring.io/projects/spring-boot)
[![Netty](https://img.shields.io/badge/Netty-4.x-blue)](https://netty.io/)
[![Vue](https://img.shields.io/badge/Vue-3.6%20Vapor-42b883?logo=vuedotjs)](https://vuejs.org/)
[![MySQL](https://img.shields.io/badge/MySQL-8.4-4479A1?logo=mysql&logoColor=white)](https://www.mysql.com/)
[![Docker](https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white)](https://hub.docker.com/r/guoshengkai/dnf60-server)
[![MCP](https://img.shields.io/badge/MCP-AI%20ops-8A2BE2)](docs/MCP.md)

[在线体验测试服](http://dns.icoding.ink:8002/) · [一句话极速部署](#一句话极速部署豆包--workbuddy) · [Docker 部署](#快速开始docker-推荐) · [后台发装备与豆包 GM](#登录后台发放装备与豆包-mcp-运维) · [二次开发](#二次开发) · [QQ 群 866626769](#交流)

</div>

---

## 写在前面

还记得那个暑假吗？

下了一个 2GB 的客户端，等到深夜才解压完。网吧里一个人带着三个朋友刷格兰之森，打僵尸，相互帮助完成转职任务。后来随着版本迭代，朋友散了，QQ 头像也灰了，当年那个夏天似乎再也回不去了。

我们想做的事很简单：**让这扇门重新打开。**

这个项目是对60版本客户端的修复，同时也参考了很多开源作品。它不只是“能跑起来”。它想成为你**真的愿意拿来架设、改玩法、半夜修 bug 也不崩溃**的那一个。

> 想看看它现在长什么样？直接打开测试服：**<http://dns.icoding.ink:8002/>**
> 门户、控制台、补丁下载、文档都在里面。

---

## 为什么是它

|  | 传统 60 服务端 | 本项目 |
|---|---|---|
| 改一个协议 | 改 C++、重新编译、重启服务器、全服掉线 | 在浏览器里改 JS，保存即生效，**不停机** |
| 开新频道 | 改配置、重启 | 控制台点一下，**即时监听**，不影响其他频道 |
| 改 PVF | 本地改完替换文件，重启，让玩家重新下载 | 网页里直接编辑，一键应用，客户端**自动同步更新** |
| 玩家怎么进游戏 | 群文件里找补丁，还不一定对 | 门户一键下载，自带登录器，自动比对更新 |
| 运维 | SSH 上去翻日志 | Web 控制台 + **AI 通过 MCP 帮你运维** |
| 二开 | 翻代码、不断调试、重启 |  **AI 通过 MCP 帮你改好，热更新，免停机维护** |
| 部署 | 装环境装一天 | `docker compose up -d` |

### 核心特性

**🔥 热更新，不停机**
- 全部游戏协议逻辑（登录、选角、背包、副本、社交、PVP……共 210 个内置脚本）写在 **JavaScript** 里，跑在 GraalJS 上。
- 控制台内置 Monaco 编辑器和中文协议文档，保存即生效。每次保存都有历史版本，写坏了可以随时回退。
- 玩家在线，你照样改。

**📡 频道自由管理**
- 频道的新增、删除、改端口、改名字、改类型（普通 / PVP）、启用停用，全部在控制台里完成，即时生效。
- 停止或删除频道时，会话会先落库再优雅断开，玩家数据不丢。
- 支持固定 IP 和 **DDNS**，家用宽带也能开服。

**🤖 MCP 支持，豆包 / Workbuddy / Claude 帮你当 GM 与运维**
- 内置 Streamable HTTP MCP 服务端，**89 个工具**，涵盖账号、角色发装备/改等级、频道、协议脚本、PVF、崩溃诊断报告、实时日志与数据库查询。
- 附带 Agent Skill（`/download/agent-skill.zip`），**豆包**、**Workbuddy**、Claude Code、Cursor 等 Agent 客户端拿到令牌就能用。
- 你可以直接对豆包说：“给大枪发一把 +13 最上级激光手炮”“把角色升到 60 级”“查一下刚才谁客户端闪退了”。令牌分只读和完全两种权限。

**🧩 双版本隔离（A12 + A5）与 Windows / macOS 双端客户端**
- 默认激活 **2011 国服 A12 版本（`ch12`，`DNF.exe`）**，同时完整保留 **进化之光 A5 版本（`ch5`，`DNF_test.exe`）**，可在后台一键切换。
- 自带 C# 登录器 `DNFLauncher.exe`（登录、SHA-256 哈希比对、断点续传增量更新、崩溃与 `DNF.trc` 诊断日志自动回传）以及 **macOS 一体化安装包 `DNF60-macOS.dmg`**（内置 Wine 环境，Apple Silicon / Intel 即开即玩）。
- 全量镜像 `guoshengkai/dnf60-server:full` 已内置完整 2.95GB A12 客户端与全部补丁，拉下来就能直接玩！

**📝 在线编辑 PVF**
- 浏览器里查看和编辑 PVF 文件，编码自动校验，先暂存为“待应用”，随时查看差异、撤销。
- **一键应用**：自动暂停频道 → 断开玩家 → 替换 Script.pvf（自动备份）→ 重新加载 → 刷新客户端文件清单 → 恢复频道。失败自动回滚。
- 玩家下次打开登录器就会看到更新，客户端文件**自动同步**。

**🧱 工程上扎实**
- Spring Boot 4.2 + Java 27 + Netty，MySQL 8.4 存档，Flyway 管理表结构，一切持久化。
- 业务按玩家分车道执行，一个玩家的脚本卡住不会拖慢别人。
- 39 个自动化测试，包含完整的登录 → 选角 → 进城 → 副本 → 社交 → 多人同城集成测试，以及“空目录全新部署”测试。

> **兼容性**：默认激活 **2011 国服 A12 版本**（内置于 `:full` 镜像），同时 100% 兼容 **“进化之光” A5 版本**（可在后台「客户端版本」一键切换）。如果你在别的版本上跑通了（或者没跑通），欢迎提 Issue，一起补。

---

## 一句话极速部署（豆包 / Workbuddy）

最省心的开服方式：连上你的服务器后，直接跟 **豆包** 或 **Workbuddy** 说下面这句话：

```text
帮我部署并启动这个docker镜像：guoshengkai/dnf60-server:full，并告诉我访问地址和GM账号。
```

![跟豆包或 Workbuddy 说一句话自动部署全量服](webui/public/docs-img/ai-quick-deploy.svg)

`guoshengkai/dnf60-server:full` 是**开箱即玩的全量镜像**，已经内置了服务端、2.95GB 2011 国服 A12 客户端、Windows 登录器/在线安装器以及 macOS 客户端安装包（默认激活 A12）。启动后打开门户下载登录器即可自动从你的服务器拉取资源直接进入游戏！

| Docker Hub 浮动标签 | 说明 |
|---|---|
| **`guoshengkai/dnf60-server:full`** | **推荐 · 全量开箱即玩包**：内置 2.95GB A12 完整客户端 + Windows 登录器 + macOS DMG，无需自备客户端 |
| **`guoshengkai/dnf60-server:latest`** | **轻量程序包**（约 450MB）：含服务端、登录器与 A12/A5 双版本补丁，需自行挂载客户端文件到 `/app/game-files` |

---

## 快速开始（Docker 推荐）

### 方案 A：使用 `:full` 全量镜像（无需准备客户端，5 分钟开服）

> ⚠️ **注意**：使用 `:full` 镜像时，`/app/game-files` **必须使用 Docker 具名卷**（如 `dnf_game_files:/app/game-files`）或不挂载；**切勿挂载宿主机空目录**（如 `./game-files:/app/game-files`），否则空目录会遮盖镜像内置的 2.95GB 客户端文件！

新建 `docker-compose.yml`：

```yaml
services:
  mysql:
    image: mysql:8.4
    container_name: dnf-mysql
    restart: unless-stopped
    environment:
      MYSQL_ROOT_PASSWORD: change-me-root
      MYSQL_DATABASE: dnf
      MYSQL_USER: dnf
      MYSQL_PASSWORD: change-me-dnf
      TZ: Asia/Shanghai
    command:
      - --character-set-server=utf8mb4
      - --collation-server=utf8mb4_unicode_ci
      - --max-allowed-packet=64M
    ports:
      - "127.0.0.1:3306:3306"
    volumes:
      - dnf_mysql_data:/var/lib/mysql

  dnf60-server:
    image: guoshengkai/dnf60-server:full
    container_name: dnf60-server
    restart: unless-stopped
    depends_on:
      - mysql
    network_mode: host
    stop_grace_period: 40s
    environment:
      DNF_DB_HOST: 127.0.0.1
      DNF_DB_PORT: "3306"
      DNF_DB_NAME: dnf
      DNF_DB_USER: dnf
      DNF_DB_PASSWORD: change-me-dnf
      DNF_PUBLIC_HOST: 192.168.1.100   # 改成你的局域网 IP、公网 IP 或 DDNS 域名
    command: ["--dnf.public-host=192.168.1.100"]
    volumes:
      - dnf_game_files:/app/game-files
      - ./data:/app/data
      - ./logs:/app/logs

volumes:
  dnf_mysql_data:
  dnf_game_files:
```

启动并查看自动生成的 `admin` 初始密码：

```bash
docker compose up -d
docker compose logs dnf60-server | grep -E "超级管理员|admin"
```

### 方案 B：使用 `:latest` 轻量镜像（自备客户端）

如果你已有本地客户端资源，想使用约 450MB 的轻量镜像 `guoshengkai/dnf60-server:latest`：

```bash
mkdir -p /opt/dnf-server/{game-files/ch12,game-files/client,data,logs,mysql}
cd /opt/dnf-server
# 将 2011 国服 A12 客户端放入 game-files/ch12/（或将 A5 客户端放入 game-files/client/），确保 Script.pvf 在该层目录下
```

然后将上面 `docker-compose.yml` 中的镜像改为 `guoshengkai/dnf60-server:latest`，并将卷挂载改为 `- ./game-files:/app/game-files` 即可。容器启动时会自动把对应版本的修复补丁同步进去。

### 开放防火墙与安全组端口

| 端口 | 用途 |
|---|---|
| `8080/tcp` | 门户、控制台、补丁与客户端资源下载、MCP 接口 |
| `7000-7004/tcp` | 网关（登录握手、频道列表） |
| `7101` `7200` `10001` `10002`（tcp） | 默认的 4 个频道，改了频道端口要同步开放 |
| `5063/udp` | 游戏内 UDP 通信 |

防火墙与云服务器安全组放行上述端口；家庭宽带公网访问时在路由器上做同样的端口映射。

### 在控制台核对对外地址

打开 `http://服务器地址:8080/admin`，用 `admin` 登录，先改密码，然后到 **「服务器配置」**：

1. **服务器名称**：显示在门户、补丁包 `server.ini` 和登录器里。
2. **对外地址模式**：固定 IP，或者 DDNS 域名（每 60 秒自动解析，动态公网 IP 变了玩家也能进）。
3. **对外 Web 地址**：登录器会用它拉取更新。公网访问时务必填成外网能访问的地址（如 `http://你的公网IP或域名:8080`）。
4. **频道管理**：想要几个频道、什么端口、普通还是决斗（PVP），随时在线增删启停。

这些配置存在数据库里，改完**立即生效，不用重启**。

### 让玩家进游戏（Windows / macOS）

让朋友打开门户 `http://服务器地址:8080/`，先在右上角**注册账号**，再进入 **「下载」** 页：

1. **Windows 玩家**：下载主推的 **`patch.zip`（在线安装器）**，解压到同一个文件夹后运行安装器——本地已有 60 客户端就选客户端目录（只下十几 MB 修复补丁）；**本地没有客户端直接选一个空目录**，打开生成的 `DNFLauncher.exe` 登录器就会自动从你的服务器拉满完整客户端（支持断点续传与 SHA-256 校验）！也可以下载 `patch-full.zip` 离线补丁手动覆盖。
2. **macOS 玩家（Apple Silicon / Intel）**：直接下载 **`DNF60-macOS.dmg`**，拖入「应用程序」打开，内置原生登录器与 Wine 环境，无需另装任何依赖，自动从你的服务器同步资源进入游戏。
3. 输入账号密码登录，点「开始游戏」，选频道进入阿拉德。

### 环境变量速查

| 变量 | 默认值 | 说明 |
|---|---|---|
| `DNF_DB_HOST` / `DNF_DB_PORT` | `127.0.0.1` / `3306` | MySQL 地址 |
| `DNF_DB_NAME` / `DNF_DB_USER` / `DNF_DB_PASSWORD` | `dnf` / `dnf` / 空 | 数据库名、用户、密码 |
| `--dnf.public-host`（命令行参数） | `127.0.0.1` | 首次初始化用的对外地址，之后以控制台「服务器配置」为准 |
| `DNF_PATCH_SYNC` | `overwrite` | 客户端补丁同步：`overwrite` 覆盖，`missing` 只补缺，`off` 不同步 |
| `JAVA_OPTS` | `-XX:MaxRAMPercentage=60 -XX:+UseG1GC` | JVM 参数 |

> 同一个数据库只能同时被一个服务端实例使用，否则存档会互相覆盖。

---

## 登录后台、发放装备与豆包 MCP 运维

### 1. 怎么登录后台与发放装备

![登录后台与配置对外地址示意图](webui/public/docs-img/admin-login-config.svg)

1. 打开 `http://服务器地址:8080/admin`，用 `admin` 与容器启动日志中的随机密码登录，并在 **「服务器配置」** (`/admin/server`) 中确认对外 IP / DDNS 与 Web 地址。
2. **可视化发装备 / 发金币 / 改等级**：进入左侧 **「角色管理」** (`/admin/characters`) → 点击角色名进入详情页 → 点击右上角 **「发放物品」**（可按中文名搜索 `Script.pvf` 内 18,600+ 件装备/时装/材料，自选 `+12/+13` 强化等级与 `最上级` 品级；**角色在线秒进背包并弹窗提示，离线自动转为 GM 邮件**）或 **「发送邮件」**（附带金币与装备）。修改角色等级时会自动同步对应等级经验。
3. **充点券 / 设 GM**：在 **「账号管理」** (`/admin/accounts`) 中直接给玩家充值点券、代币券，或将身份改为 `GM`（可在游戏聊天框使用 `//item`、`//level` 等指令）。

![后台角色详情发放 +13 最上级装备示意图](webui/public/docs-img/admin-give-item.svg)

### 2. 怎么配置 MCP 后通过豆包 / Workbuddy 直接管理 GM

![配置 MCP 后通过豆包或 Workbuddy 自然语言管理 GM](webui/public/docs-img/doubao-mcp-gm.svg)

1. 超管登录后台 → 左侧底部 **「MCP / Agent」** (`/admin/mcp`) → 新建令牌，权限选 **`full`（完全权限，等同超级管理员）**，复制只显示一次的 `dnfmcp_...` 令牌。
2. 在 **豆包（桌面端 / 智能体 MCP 插件）**、**Workbuddy**、**Cursor** 或 **Claude** 中添加 Streamable HTTP MCP 服务：

```json
{
  "mcpServers": {
    "dnf60": {
      "type": "http",
      "url": "http://你的服务器IP:8080/mcp",
      "headers": {
        "Authorization": "Bearer dnfmcp_替换为你的令牌"
      }
    }
  }
}
```

3. 之后直接对豆包或 Workbuddy 说自然语言即可管理全服（共 **89 个内置 MCP 工具**，所有写操作自动记入审计日志）：
   - *“给角色「大枪」发一把 +13 最上级的尼克尔激光手炮，再发 500 万金币邮件”*
   - *“把角色「大枪」升到 60 级，SP 加 3000，顺便给他账号充 10 万点券”*
   - *“新建一个端口 7201 的决斗场 PVP 频道，并发一条全服公告”*
   - *“看看最近有没有客户端崩溃日志上报，帮我排查原因”*

门户内置了完整的交互式图文指南，启动后访问 `http://服务器地址:8080/docs/deploy`（顶部菜单 **「私有部署」**）即可查看。

---

## 本地编译

适合想改代码、调试，或者不想用 Docker 的人。

### 环境

| 工具 | 版本 |
|---|---|
| JDK | 27 |
| Maven | 3.9+ |
| Node.js | 22+（构建前端） |
| MySQL | 8.x，字符集 utf8mb4，`max_allowed_packet` ≥ 32MB |
| .NET SDK / Visual Studio | 只在需要重新编译登录器时用 |

### 步骤

```bash
git clone https://github.com/onlyGuo/dnf-60-server.git
cd dnf-60-server

# 1. 建库（用户名、密码自己定，跟下面的环境变量对上）
#    CREATE DATABASE dnf DEFAULT CHARACTER SET utf8mb4;
#    CREATE USER 'dnf'@'%' IDENTIFIED BY 'your-password';
#    GRANT ALL ON dnf.* TO 'dnf'@'%';

# 2. 构建前端（产物在 webui/dist）
cd webui && npm ci && npm run build && cd ..

# 3. 构建后端
mvn -DskipTests package

# 4. 把完整客户端放到 game-files/ch12/（2011 国服 A12，默认激活）或 game-files/client/（进化之光 A5），确保 Script.pvf 在该层目录下

# 5. 启动（在项目根目录运行，它会读取 ./webui/dist、./launcher/dist、./client-patch-ch12、./client-patch）
export DNF_DB_HOST=127.0.0.1 DNF_DB_NAME=dnf DNF_DB_USER=dnf DNF_DB_PASSWORD=your-password
java --enable-native-access=ALL-UNNAMED -jar target/dnf-cn-server-1.2.14.jar
```

Windows PowerShell 把 `export` 换成 `$env:DNF_DB_HOST="127.0.0.1"` 即可。项目里的 `mvn.cmd` 是作者本机的 JDK 和 Maven 封装，你用自己的 `mvn` 就行。

私有配置（数据库密码等）也可以放进 `config/application-local.yml`，该文件已被 `.gitignore` 忽略，不会误提交。

启动后：

- 门户：<http://localhost:8080/>
- 控制台：<http://localhost:8080/admin>（管理员密码见启动日志）

### 构建登录器（可选）

仓库里已经带了编译好的 `launcher/dist/DNFLauncher.exe`。想自己改登录器的话，在 Windows 上运行 `launcher\build.cmd`。

### 打包 Docker 镜像

```powershell
# 构建 jar 与前端，上传到目标机并 docker build，同步客户端，docker compose up -d，开放防火墙端口
powershell -ExecutionPolicy Bypass -File deploy\deploy.ps1 -Target root@你的服务器 -PublicHost 你的地址

# 之后只更新程序，不再同步 1.9GB 客户端
powershell -ExecutionPolicy Bypass -File deploy\deploy.ps1 -SkipGameFiles
```

### 测试

```bash
mvn test "-Dtest=*Test,*IT" -Ddnf.test.db-url="jdbc:mysql://127.0.0.1:3306/dnf_test?useUnicode=true&characterEncoding=utf8&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false"
```

集成测试使用一个单独的库（`dnf_test`，需要提前创建并授权给上面的用户），并需要 `game-files/client/Script.pvf` 存在。PVF 相关的测试只在临时目录里写文件，不会动你的 `game-files/client`。

---

## 二次开发

这个项目最想让你做的事，是**改它**。

### 项目结构

| 目录 | 内容 |
|---|---|
| `src/main/java/com/dnfcn/server/` | Netty 网络层、会话、JS 运行时、PVF 解析与写入、崩溃报告收集、REST 接口、MCP |
| `src/main/resources/scripts-ch12/` | **2011 国服 A12 版本（`ch12`，默认激活）全部 210 个协议脚本、公共库与事件** |
| `src/main/resources/scripts/` | **进化之光 A5 版本（`ch5`）全部协议脚本**与 `_typings/dnf-api.d.ts`（Monaco 智能提示类型） |
| `src/main/resources/db/migration/` | Flyway 表结构迁移（`V1` ~ `V9`） |
| `webui/` | Vite + Vue 3.6 Vapor：门户 + 管理控制台 + 私有部署与协议开发文档站 |
| `launcher/` | C# 登录器（支持增量更新与崩溃诊断日志自动回传）与在线补丁安装器 |
| `macos-port/` | macOS 客户端移植与打包工程（`DNF60-macOS.dmg`） |
| `client-patch-ch12/` / `client-patch/` | A12（`DNF.exe`）与 A5（`DNF_test.exe`）客户端补丁文件集及 `manifest.json` |
| `client-plugins/` | 客户端插件源码（C++，含 A12 `core_a12.cpp` VEH 崩溃捕获与兼容补丁） |
| `agent-skill/` | AI Agent 运维技能包 `dnf60-server-admin` |
| `deploy/` | `Dockerfile`（轻量包）、`Dockerfile.full`（全量包）、compose 与部署脚本 |
| `docs/` | 详细技术与运维文档 |

### 改玩法：不用碰 Java

大多数玩法改动只需要改 JS。最快的方式：

1. 登录控制台，进 **协议管理**（顶部标签可切换 A12 `ch12` / A5 `ch5`）。
2. 找到想改的协议，比如 `channel/1_1_LOGIN.js`，在 Monaco 里直接改。
3. 保存。立即生效，在线玩家下一个包就会走新逻辑。写坏了可以回退到历史版本。

脚本里能用的全局对象、数据包读写、会话、数据库、PVF 查询都在门户的 **「私有部署」** 文档页里有中文说明，也有可以直接抄的示例。想自己加一个 GM 命令、改经验倍率、调整掉率，从这里开始就行。

内置脚本随程序打包。你改过的脚本保存在数据库里，升级程序时不会被覆盖；没改过的脚本会随新版本自动更新。

### 改客户端补丁

```powershell
# 替换 client-patch-ch12/（A12）或 client-patch/（A5）里的文件后，重新生成清单
powershell -ExecutionPolicy Bypass -File client-patch-ch12\make-manifest.ps1
powershell -ExecutionPolicy Bypass -File client-patch\make-manifest.ps1
```

服务端启动时会按清单校验并同步。清单和文件哈希不一致时，服务端会拒绝同步并在日志里告警，不会悄悄分发错误的文件。

### 让 AI 帮你改

1. 控制台 → MCP 页面 → 生成令牌（只读或完全）。
2. 在 Agent 客户端里添加 MCP：`http://服务器地址:8080/mcp`，请求头 `Authorization: Bearer <令牌>`。
3. 下载 `/download/agent-skill.zip`，解压到你的 Agent 技能目录。

之后你可以让 AI 去查脚本、写新协议、改完直接保存并验证，当一个不睡觉的运维。详见 [docs/MCP.md](docs/MCP.md)。

### 欢迎贡献

- 发现 Bug、某个协议和客户端对不上、别的 60 版本跑不通：开 Issue，带上日志和客户端版本。
- 补了一个新协议、一个新玩法、一篇文档：直接发 Pull Request。
- 提交前请跑一遍 `mvn test "-Dtest=*Test,*IT"`。

---

## 文档

| 文档 | 内容 |
|---|---|
| [docs/CLIENT_PATCH.md](docs/CLIENT_PATCH.md) | 客户端补丁文件集，写死 127.0.0.1 的原因与修复，同步机制 |
| [docs/SERVER_CONFIG.md](docs/SERVER_CONFIG.md) | 服务器设置、频道管理、DDNS |
| [docs/SCRIPTS.md](docs/SCRIPTS.md) | 协议脚本总览与公共库 |
| [docs/SCRIPTS_ITEMS.md](docs/SCRIPTS_ITEMS.md) · [DUNGEON](docs/SCRIPTS_DUNGEON.md) · [SOCIAL](docs/SCRIPTS_SOCIAL.md) | 物品、副本、社交协议 |
| [docs/PVF_CATALOGS.md](docs/PVF_CATALOGS.md) · [PVF_EDITING.md](docs/PVF_EDITING.md) | PVF 目录与在线编辑、一键应用 |
| [docs/MCP.md](docs/MCP.md) | MCP 接口与 AI 运维 |

测试服门户的「私有部署」页（`/docs/deploy`）内置了完整的图文教程、全文搜索与代码示例：<http://dns.icoding.ink:8002/docs/deploy>

---

## 测试服

我自己的机器上一直开着一个（我自己调试用，随时会关）：

### 👉 <http://dns.icoding.ink:8002/>

可以注册账号、下载补丁、进游戏看看效果。它跑在家里的一台小机器上，偶尔重启或者维护，不要在上面存重要的东西。

---

## 交流

- QQ 群：**866626769**。门户里有一封《写给勇士的一封信》，写给当年那一批人。
- Issue：Bug 和建议请优先发在 [GitHub Issues](https://github.com/onlyGuo/dnf-60-server/issues)。

如果它让你想起了某个人、某个夜晚、某次一起通关的副本，给它点个 ⭐ 吧。这是对作者最大的鼓励。

---

## 免责声明

- 本项目仅供学习和技术交流，不得用于任何商业用途。
- GitHub 源码仓库 **不包含** 2GB 游戏客户端资源和 `Script.pvf`。DNF（地下城与勇士）的相关版权归其权利人所有。
- `client-patch-ch12/` 与 `client-patch/` 中的客户端兼容补丁仅用于学习与技术研究环境中连接自建服务器。
- 因使用本项目产生的一切后果由使用者自行承担。

<div align="center">

**阿拉德的大门，现在由你来开。**

</div>
