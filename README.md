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

[在线体验测试服](http://dns.icoding.ink:8002/) · [快速开始](#快速开始docker-推荐) · [文档](#文档) · [二次开发](#二次开发) · [QQ 群 866626769](#交流)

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

**🤖 MCP 支持，AI 帮你运维**
- 内置 MCP 服务端，**87 个工具**，涵盖账号、角色、物品、频道、脚本、PVF、日志、数据库查询。
- 附带 Agent Skill（`/download/agent-skill.zip`），Claude、Cursor、各类 Agent 客户端拿到令牌就能用。
- 你可以直接说：“给 Kirov 发一套 60 级装备”“把频道 B 改成 PVP”“查一下昨天谁登录失败了”。令牌分只读和完全两种权限。

**🧩 自带登录器和补丁**
- 自带 C# 登录器 `DNFLauncher.exe`：登录、哈希比对、增量更新、一键启动。
- 自带客户端补丁集 `client-patch/`，让这份老客户端能在现代 Windows 上跑起来，并且**已经修好了写死 127.0.0.1 的调试残留**（只能连本机的那个坑，详见 [docs/CLIENT_PATCH.md](docs/CLIENT_PATCH.md)）。
- 服务端启动时会自动把补丁同步到游戏目录，Docker 镜像里也带着同一份。你拿到的和我测过的是同一个版本。

**📝 在线编辑 PVF**
- 浏览器里查看和编辑 PVF 文件，编码自动校验，先暂存为“待应用”，随时查看差异、撤销。
- **一键应用**：自动暂停频道 → 断开玩家 → 替换 Script.pvf（自动备份）→ 重新加载 → 刷新客户端文件清单 → 恢复频道。失败自动回滚。
- 玩家下次打开登录器就会看到更新，客户端文件**自动同步**。

**🧱 工程上扎实**
- Spring Boot 4.2 + Java 27 + Netty，MySQL 8.4 存档，Flyway 管理表结构，一切持久化。
- 业务按玩家分车道执行，一个玩家的脚本卡住不会拖慢别人。
- 39 个自动化测试，包含完整的登录 → 选角 → 进城 → 副本 → 社交 → 多人同城集成测试，以及“空目录全新部署”测试。

> **兼容性**：理论上支持大部分 60 版本客户端，**目前在“进化之光”版本上测试通过**。如果你在别的版本上跑通了（或者没跑通），欢迎提 Issue，一起补。

---

## 快速开始（Docker 推荐）

整个过程大约 10 分钟，不含下载客户端的时间。

### 你需要准备

- 一台 Linux 服务器（Windows、macOS 也行，只要装了 Docker 和 Docker Compose v2），2 核 2GB 起步
- 一份 DNF 60 版本完整客户端（含 `Script.pvf`）。**本项目不提供任何游戏资源**，请自行准备
- 如果要让朋友从外网进来：一个公网 IP，或者一个 DDNS 域名，并且能做端口映射

### 第一步：准备目录和客户端

```bash
mkdir -p /opt/dnf-server/{game-files/client,data,logs,mysql}
cd /opt/dnf-server

# 把完整客户端放进 game-files/client/，保证 Script.pvf 在这一层：
#   /opt/dnf-server/game-files/client/Script.pvf
#   /opt/dnf-server/game-files/client/ImagePacks2/...
```

不用管补丁。容器启动时会自动把修复版的 `DNF_test.exe`、`version.dll`、插件等补丁文件同步进去。

### 第二步：写 `docker-compose.yml` 和 `.env`

`.env`（把密码换成你自己的）：

```ini
DB_ROOT_PASSWORD=change-me-root
DB_PASSWORD=change-me-dnf
# 玩家客户端连接的地址：局域网填内网 IP，外网填公网 IP 或 DDNS 域名
DNF_PUBLIC_HOST=192.168.1.100
```

`docker-compose.yml`：

```yaml
services:
  mysql:
    image: mysql:8.4
    container_name: dnf-mysql
    restart: unless-stopped
    environment:
      MYSQL_ROOT_PASSWORD: ${DB_ROOT_PASSWORD}
      MYSQL_DATABASE: dnf
      MYSQL_USER: dnf
      MYSQL_PASSWORD: ${DB_PASSWORD}
      TZ: Asia/Shanghai
    command:
      - --character-set-server=utf8mb4
      - --collation-server=utf8mb4_unicode_ci
      - --max-allowed-packet=64M        # PVF 存在数据库里，这个必须调大
    ports:
      - "127.0.0.1:3306:3306"           # 只对本机开放
    volumes:
      - ./mysql:/var/lib/mysql

  dnf60-server:
    image: guoshengkai/dnf60-server:latest
    container_name: dnf60-server
    restart: unless-stopped
    depends_on:
      - mysql
    network_mode: host                  # 频道端口可以在控制台随时增删，用 host 网络最省事
    stop_grace_period: 40s              # 停止时给服务器时间保存玩家存档
    environment:
      DNF_DB_HOST: 127.0.0.1
      DNF_DB_PORT: "3306"
      DNF_DB_NAME: dnf
      DNF_DB_USER: dnf
      DNF_DB_PASSWORD: ${DB_PASSWORD}
      DNF_PUBLIC_HOST: ${DNF_PUBLIC_HOST}
    command: ["--dnf.public-host=${DNF_PUBLIC_HOST}"]
    volumes:
      - ./game-files:/app/game-files    # 完整的客户端文件目录，可以本机安装原版客户端后拷贝过去
      - ./data:/app/data
      - ./logs:/app/logs
```

### 第三步：启动，拿到管理员密码

```bash
docker compose up -d
docker compose logs -f dnf60-server
```

首次启动会自动建表、同步补丁、创建超级管理员。在日志里找这一行：

```
已创建超级管理员账号: admin  密码: xxxxxxxx（随机生成，请登录后修改）
```

扫描 1.9GB 的客户端文件需要一两分钟。看到“客户端文件扫描完成”就可以了。

### 第四步：开放端口

| 端口 | 用途 |
|---|---|
| `8080/tcp` | 门户、控制台、补丁下载、MCP |
| `7000-7004/tcp` | 网关（登录、频道列表） |
| `7101` `7200` `10001` `10002`（tcp） | 默认的 4 个频道，改了频道端口要同步开放 |
| `5063/udp` | 游戏内 UDP |

防火墙放行，公网访问时再在路由器上做同样的端口映射。

### 第五步：在控制台里做最后配置

打开 `http://服务器地址:8080/admin`，用 `admin` 登录，先改密码，然后到 **“服务器设置”**：

1. **服务器名称**：显示在门户和登录器里。
2. **对外地址模式**：固定 IP，或者 DDNS 域名（每 60 秒自动解析，IP 变了玩家也能进）。
3. **对外 Web 地址**：登录器会用它来更新。外网访问时务必填成外网能访问的地址。
4. **频道管理**：想要几个频道、什么端口、什么类型，自己定。

这些配置存在数据库里，改完立即生效，不用重启。

### 第六步：让玩家进游戏

让朋友打开门户 `http://服务器地址:8080/`，进入 **“下载”** 页：

1. 可以下载 **离线完整补丁**（`patch-full.zip`），解压到客户端目录，覆盖即可。也可以直接下载`DNFLauncher.exe`并放到任意目录，它可以自动连接服务器全量更新。
2. 先在门户上注册账号，再双击 `DNFLauncher.exe` 登录，登录器会自动比对文件、更新缺失或变化的部分。
3. 点“开始游戏”，选频道，进入阿拉德。

注册入口在门户右上角，游戏账号和控制台账号是同一套。

> **没有客户端的朋友怎么办？** 把整个客户端放到网盘，让他们解压后再按上面三步走。以后你改了 PVF，他们打开登录器就会自动更新，不用再重发整包。

### 环境变量速查

| 变量 | 默认值 | 说明 |
|---|---|---|
| `DNF_DB_HOST` / `DNF_DB_PORT` | `127.0.0.1` / `3306` | MySQL 地址 |
| `DNF_DB_NAME` / `DNF_DB_USER` / `DNF_DB_PASSWORD` | `dnf` / `dnf` / 空 | 数据库名、用户、密码 |
| `--dnf.public-host`（命令行参数） | `127.0.0.1` | 首次初始化用的对外地址，之后以控制台为准 |
| `DNF_PATCH_SYNC` | `overwrite` | 客户端补丁同步：`overwrite` 覆盖，`missing` 只补缺，`off` 不同步 |
| `DNF_PATCH_DIR` | `/app/client-patch` | 补丁文件集目录 |
| `JAVA_OPTS` | `-XX:MaxRAMPercentage=60 -XX:+UseG1GC` | JVM 参数 |

> 同一个数据库只能同时被一个服务端实例使用，否则存档会互相覆盖。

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

# 4. 把完整客户端放到 game-files/client/（Script.pvf 在这一层）

# 5. 启动（在项目根目录运行，因为它会读取 ./webui/dist、./launcher/dist、./client-patch）
export DNF_DB_HOST=127.0.0.1 DNF_DB_NAME=dnf DNF_DB_USER=dnf DNF_DB_PASSWORD=your-password
java --enable-native-access=ALL-UNNAMED -jar target/dnf-cn-server-1.1.1.jar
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
| `src/main/java/com/dnfcn/server/` | Netty 网络层、会话、JS 运行时、PVF 解析与写入、REST 接口、MCP |
| `src/main/resources/scripts/` | **所有协议逻辑**：`channel/`（频道协议）、`bridge/`（网关协议）、`lib/`（公共库）、`event/`（事件）、`_typings/dnf-api.d.ts`（Monaco 提示用类型） |
| `src/main/resources/db/migration/` | Flyway 表结构 |
| `webui/` | Vite + Vue 3.6 Vapor：门户 + 管理控制台 + 文档站 |
| `launcher/` | C# 登录器与补丁安装器 |
| `client-patch/` | 客户端补丁文件集与 `manifest.json` |
| `client-plugins/` | 客户端插件源码（C++） |
| `agent-skill/` | AI Agent 技能包 `dnf60-server-admin` |
| `deploy/` | Dockerfile、compose、部署与发布脚本 |
| `docs/` | 详细文档 |

### 改玩法：不用碰 Java

大多数玩法改动只需要改 JS。最快的方式：

1. 登录控制台，进 **协议管理**。
2. 找到想改的协议，比如 `channel/1_1_LOGIN.js`，在 Monaco 里直接改。
3. 保存。立即生效，在线玩家下一个包就会走新逻辑。写坏了可以回退到历史版本。

脚本里能用的全局对象、数据包读写、会话、数据库、PVF 查询都在门户的文档页里有中文说明，也有可以直接抄的示例。想自己加一个 GM 命令、改经验倍率、调整掉率，从这里开始就行。

内置脚本随程序打包。你改过的脚本保存在数据库里，升级程序时不会被覆盖；没改过的脚本会随新版本自动更新。

### 改客户端补丁

```powershell
# 替换 client-patch/ 里的文件后，重新生成清单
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

测试服的门户里也有同样的文档站，带搜索和示例：<http://dns.icoding.ink:8002/>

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
- 仓库**不包含**任何游戏客户端资源和 `Script.pvf`。DNF（地下城与勇士）的相关版权归其权利人所有，请自行准备合法来源的客户端。
- `client-patch/` 中的修复版 `DNF_test.exe` 是对原客户端的字节级补丁，仅用于让学习环境中的客户端连接自建服务器。
- 因使用本项目产生的一切后果由使用者自行承担。

<div align="center">

**阿拉德的大门，现在由你来开。**

</div>
