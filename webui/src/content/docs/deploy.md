# 私有部署与 GM 指南

本服务端已完全开源并提供开箱即用的全量 Docker 镜像，内置 **2011 国服 A12 完整客户端（2.95 GB）**、**Windows 在线安装器与自动更新登录器**、**macOS 一体化安装包（DMG）** 以及 **210 个可热更新 JS 协议脚本**。无需编译代码、无需到处找客户端资源，几分钟即可拉起一套属于你和朋友的 DNF 60 怀旧服。

- **GitHub 开源仓库**：[GitHub - onlyGuo/dnf-60-server: DNF 60 服务器 · GitHub](https://github.com/onlyGuo/dnf-60-server)（欢迎 Star ⭐ 与提交 PR）
- **Docker Hub 镜像仓库**：[guoshengkai/dnf60-server](https://hub.docker.com/r/guoshengkai/dnf60-server)（提供 `:full` 全量包与 `:latest` 轻量包）
- **本机快捷入口**：[进入管理控制台 (`/admin`)](/admin) · [前往客户端下载页 (`/download`)](/download) · [配置 AI 运维令牌 (`/admin/mcp`)](/admin/mcp) · [查看 MCP 89 个工具手册](/docs/mcp)

> [!TIP]
> **本页快速导航**：[一句话让豆包 / Workbuddy 自动部署](#最快方案-一句话让豆包或-workbuddy-自动部署) · [手动 Docker Compose 部署](#手动-docker-compose-一键部署) · [怎么登录后台与发放装备](#登录后台与发放装备) · [怎么配置 MCP 用豆包直接管 GM](#配置-mcp-用豆包直接管理-gm) · [端口与公网 DDNS](#端口放行与公网-ddns-配置)

---

## 最快方案：一句话让豆包或 Workbuddy 自动部署

如果你使用支持操作服务器 / 本地终端的 AI 助手（例如 **豆包**、**Workbuddy**、**Claude Code**、**Cursor** 等），不需要记任何 Linux 命令——连上你的服务器后，直接复制下面这句话发给它即可：

```text
帮我部署并启动这个docker镜像：guoshengkai/dnf60-server:full，并告诉我访问地址和GM账号。
```

![跟豆包或 Workbuddy 说一句话自动部署全量服](/docs-img/ai-quick-deploy.svg)

### AI 助手会自动为你完成什么？

1. **拉取并启动 MySQL 8.4 与全量服务端容器**：自动配置 `utf8mb4` 字符集与 `--max-allowed-packet=64M`，启动 `guoshengkai/dnf60-server:full`（`network_mode: host`）。
2. **自动建表与释放完整客户端**：首次启动时 Flyway 自动完成 `V1`~`V9` 数据库迁移，默认激活 **2011 国服 A12 版本（`DNF.exe`）**，并自动校验生成客户端更新清单（1,800+ 个文件）。
3. **提取门户地址与初始超级管理员账号**：从容器启动日志中读取随机生成的 `admin` 初始密码，直接告诉你：
   - **玩家门户与下载页**：`http://<服务器IP>:8080`（玩家在此注册账号、下载 Windows 登录器或 macOS 客户端，自动从你的服务器拉取完整资源进入游戏）
   - **GM 管理控制台**：`http://<服务器IP>:8080/admin`（超级管理员账号 `admin`）

### 两个官方浮动镜像标签怎么选？

| 镜像标签 | 体积 | 内置内容 | 适用场景 |
|---|---|---|---|
| **`guoshengkai/dnf60-server:full`**（强烈推荐） | 约 3.6 GB | 服务端 + Web 控制台 + Windows 登录器/安装器 + **macOS 客户端 DMG** + **完整 2.95GB 国服 A12 客户端** | **零准备开箱即玩**，任何人拉下来启动就能直接下载登录器进游戏 |
| **`guoshengkai/dnf60-server:latest`** | 约 450 MB | 服务端 + Web 控制台 + Windows 登录器/安装器 + A12/A5 双版本修复补丁（不含 2GB 游戏资源） | 已有本地客户端资源、或仅需快速升级服务端程序 |

> [!WARNING]
> **使用 `:full` 全量镜像时的唯一避坑提醒**：
> `:full` 镜像内部的 `/app/game-files/ch12` 已经装好了完整的 2.95GB 客户端（含 `Script.pvf` 与 `ImagePacks2`）。启动容器时，`/app/game-files` **必须使用 Docker 具名卷**（如 `dnf_game_files:/app/game-files`）或**不挂载该目录**；**切勿把宿主机上的空文件夹 bind-mount 挂载到 `/app/game-files`**（例如 `- ./game-files:/app/game-files`），否则宿主机空目录会遮盖镜像内置的客户端资源，导致玩家下载后缺文件报错！

---

## 手动 Docker Compose 一键部署

如果你习惯自己敲命令部署，只需在一台装有 Docker 的 Linux 服务器（推荐 2 核 4GB 起步，磁盘预留 12GB）上新建 `docker-compose.yml`：

```yaml
services:
  mysql:
    image: mysql:8.4
    container_name: dnf-mysql
    restart: unless-stopped
    environment:
      MYSQL_ROOT_PASSWORD: change_me_root_pwd
      MYSQL_DATABASE: dnf
      MYSQL_USER: dnf
      MYSQL_PASSWORD: change_me_dnf_pwd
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
      DNF_DB_PASSWORD: change_me_dnf_pwd
      # 把下面的 IP 换成你服务器的局域网 IP、公网 IP 或 DDNS 域名
      DNF_PUBLIC_HOST: 192.168.1.100
      JAVA_OPTS: "-XX:MaxRAMPercentage=60 -XX:+UseG1GC"
    command: ["--dnf.public-host=${DNF_PUBLIC_HOST:-192.168.1.100}"]
    volumes:
      # 注意：使用具名卷 dnf_game_files，Docker 首次启动会自动把镜像内置的 2.95GB 客户端复制进卷中
      - dnf_game_files:/app/game-files
      - ./data:/app/data
      - ./logs:/app/logs

volumes:
  dnf_mysql_data:
  dnf_game_files:
```

执行启动并查看初始 GM 密码：

```bash
docker compose up -d
# 查看自动生成的超级管理员 admin 初始密码
docker compose logs dnf60-server | grep -E "超级管理员|admin"
```

启动日志中会打印类似下面的信息：

```text
已创建超级管理员账号: admin  密码: xxxxxxxx（随机生成，请登录后修改）
```

> [!NOTE]
> 如果你拉取的是轻量镜像 `guoshengkai/dnf60-server:latest`，请先将自备的 2011 国服 A12 客户端放入宿主机 `./game-files/ch12/`（或将 A5 客户端放入 `./game-files/client/`），再将上面的 `dnf_game_files:/app/game-files` 改为 `./game-files:/app/game-files` 即可，容器启动时会自动同步对应的修复版 EXE 与 `plugins/core.dll`。

---

## 登录后台与发放装备

部署完成后，无论是设置公网地址、充值点券，还是给玩家刷 +13 史诗武器与天空套，都可以在可视化 Web 后台一键完成。

### 第一步：登录管理控制台并核对对外地址

1. 浏览器打开 [`/admin`（管理控制台）](/admin)（即 `http://<你的服务器IP>:8080/admin`），输入账号 `admin` 与启动日志中的初始密码登录。
2. 首次登录后建议先前往 [个人中心 (`/me`)](/me) 或后台 [账号管理 (`/admin/accounts`)](/admin/accounts) 修改管理员密码。
3. 打开左侧菜单 **[服务器配置 (`/admin/server`)](/admin/server)**，确认以下两项（保存后**立即生效，无需重启**）：
   - **对外地址**：局域网联机填服务器局域网 IP；云服务器或家庭宽带公网联机填**公网 IP** 或 **DDNS 域名**（网关下发的频道 IP 和登录器连接地址均取自此处）。
   - **对外 Web 地址**：例如 `http://你的公网IP或域名:8080`。玩家在 [下载页 (`/download`)](/download) 下载 `patch.zip` 时，`server.ini` 会自动写入该地址。

![登录后台与配置对外地址示意图](/docs-img/admin-login-config.svg)

### 第二步：注册游戏账号、充值点券与设置 GM 身份

1. 在门户 [注册页 (`/register`)](/register) 注册你的游戏账号，打开登录器进入游戏创建角色（例如角色「大枪」）。
2. 回到后台 **[账号管理 (`/admin/accounts`)](/admin/accounts)**，找到你的账号点击编辑：
   - **充值点券 / 代币券**：直接修改 `点券 (cera)` 与 `代币券 (ceraPoint)` 数值，游戏内商城立即可用。
   - **提升为 GM**：将「角色身份」设为 `GM (1)` 或 `超级管理员 (2)`。拥有 GM 身份的账号不仅能进后台，还能在**游戏内聊天框**直接使用 `//` 开头的 GM 命令！

### 第三步：在后台可视化发放装备、金币与改等级

打开后台左侧菜单 **[角色管理 (`/admin/characters`)](/admin/characters)**，点击任意角色进入**角色详情页**：

![后台角色详情发放 +13 最上级装备示意图](/docs-img/admin-give-item.svg)

- **发放物品（支持在线秒到账）**：
  1. 点击右上角 **「发放物品」** 按钮，在搜索框中直接输入中文名或物品编号（服务端已索引 `Script.pvf` 内全部 **18,600+ 件物品**，如搜索 `尼克尔激光手炮`、`无影剑`、`梵风衣`、`狂野牛仔`、`炉岩炭`）。
  2. 选择目标空间（`主背包` / `穿戴栏` / `时装栏`）、数量、**强化等级**（如 `+12`、`+13`）以及**装备品级**（如 `最上级`）。
  3. 点击确认发放：**若该角色当前在线，装备会在会话线程中直接塞入背包并实时弹窗提示；若角色离线，则自动转为一封 GM 系统邮件投递**，上线即可在赛丽亚房间邮箱领取！
- **发送 GM 邮件**：点击 **「发送邮件」**，可自定义邮件标题、正文，并同时附带**大量金币**与指定装备/材料。
- **修改等级 / 金币 / SP / 完成任务**：
  - 在角色详情页直接修改**等级**时，服务端会**自动按官方经验表同步对齐该等级对应的总经验值**，彻底避免经验条显示负数的问题。
  - 在「任务」页签可查看角色当前已接任务，点击 **「完成任务」** 即可一键完成并发放任务奖励。
  - 在「物品栏」页签可直观查看角色当前穿戴装备、背包、时装栏、宠物栏与仓库中的全部物品，也支持一键删除异常物品。

---

## 配置 MCP 用豆包直接管理 GM

除了手动点后台，本服务端原生内置了符合最新规范的 **MCP（Model Context Protocol）Streamable HTTP 服务**，暴露了 **89 个运维与 GM 工具**。配置一次后，你就可以直接在 **豆包**、**Workbuddy**、**Cursor** 或 **Claude** 里用大白话当 GM、查日志、改脚本甚至在线改 PVF！

![配置 MCP 后通过豆包或 Workbuddy 自然语言管理 GM](/docs-img/doubao-mcp-gm.svg)

### 第一步：在后台生成 MCP 访问令牌

1. 使用超级管理员登录后台，进入左侧菜单底部 **[MCP / Agent (`/admin/mcp`)](/admin/mcp)**。
2. 点击 **「新建令牌」**：
   - **名称**：例如 `doubao-gm`
   - **权限**：选择 **`full`（完全权限，等同超级管理员，可发装备/改属性/管频道/改脚本）**；如果仅用于日常查状态选 `readonly`（只读）。
3. 点击确定后，**立即复制弹出的 `dnfmcp_...` 明文令牌**（出于安全考虑，明文仅显示这一次），并记下页面上方显示的 **MCP 端点地址**（形如 `http://<你的服务器IP>:8080/mcp`）。

### 第二步：把 MCP 接入豆包 / Workbuddy / Cursor / Claude

在 **豆包（桌面端 / 智能体 MCP 工具配置）**、**Workbuddy**、**Cursor（`~/.cursor/mcp.json`）** 或其他支持 Streamable HTTP MCP 的客户端中，填入以下配置（控制台 [`/admin/mcp`](/admin/mcp) 页面也支持粘贴令牌自动生成完整 JSON 一键复制）：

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

如果你使用 **Claude Code** 命令行，也可以一行命令完成绑定：

```bash
claude mcp add --transport http dnf60 http://你的服务器IP:8080/mcp --header "Authorization: Bearer dnfmcp_替换为你的令牌"
```

> [!TIP]
> **可选增强：安装官方 Agent Skill 运维技能包**
> 你可以直接下载服务端自带的技能包 [`/download/agent-skill.zip`](/download/agent-skill.zip)，解压到你的 AI 客户端 `skills/` 目录下（如 `~/.claude/skills/` 或 Workbuddy 技能目录）。技能包内置了安全操作守则、先读后写校验与协议热更新标准工作流。完整 89 个工具说明请查阅 **[MCP 与 Agent Skill 详解](/docs/mcp)**。

### 第三步：像聊天一样用豆包管理你的服务器

连接成功后，直接对 **豆包** 或 **Workbuddy** 说自然语言即可：

| 你想做的事 | 直接对豆包 / Workbuddy 说的话术示例 | AI 自动调用的底层 MCP 工具 |
|---|---|---|
| **发极品装备** | `给角色「大枪」发一把 +13 最上级的尼克尔激光手炮，再发 500 万金币邮件` | `list_characters` → `pvf_search_items` → `give_item` → `send_mail` |
| **秒升满级** | `把角色「大枪」升到 60 级，SP 加 3000，顺便给他账号充 10 万点券` | `update_character`（自动对齐 60 级经验）→ `update_account` |
| **发全服福利/公告** | `在游戏里发一条全服公告：今晚 8 点开启双倍掉落活动！并在门户首页置顶一条公告` | `broadcast_message` → `create_news` |
| **动态开关频道** | `帮我新建一个决斗场 PVP 频道，端口用 7201，人数上限 200` | `list_channels` → `create_channel` |
| **排查登录/崩溃** | `看看最近有没有玩家客户端崩溃上报？顺便查一下账号 xiaoming 为什么登不上去` | `list_crash_reports` → `get_crash_report` → `get_account` |
| **在线热改玩法** | `查一下角色升级奖励的协议脚本，帮我改成每升 5 级自动发 10 个复活币` | `list_scripts` → `get_script` → `validate_script` → `update_script` |

---

## 端口放行与公网 DDNS 配置

无论是局域网还是云服务器 / 家庭宽带公网开服，请在服务器防火墙（及云服务器安全组 / 路由器端口转发）放行以下端口：

| 端口 | 协议 | 用途 | 说明 |
|---|---|---|---|
| `8080` | TCP | 门户网站、GM 控制台、补丁与客户端自动更新、`/mcp` 接口 | 可自定义对外映射端口（如路由器把外网 `8002` 映射到内网 `8080`） |
| `7000 ~ 7004` | TCP | 游戏网关（登录握手、下发频道列表） | 登录器默认连接 `7001` |
| `7101`, `7200`, `10001`, `10002` | TCP | 默认的 4 个游戏频道端口 | 在 [频道管理 (`/admin/channels`)](/admin/channels) 新增或修改端口后需同步放行 |
| `5063` | UDP | 游戏内 NAT 探测与组队/决斗 P2P 辅助通信 | 建议放行 UDP |

### 家庭宽带动态公网 IP（DDNS）支持

在控制台 **[服务器配置 (`/admin/server`)](/admin/server)** 中将「对外地址模式」切换为 **DDNS 域名**（例如 `dns.example.com`），服务端每 60 秒自动解析最新 IPv4 A 记录并实时更新网关下发的频道 IP。即使家里光猫重拨换了公网 IP，玩家也无需重新下载补丁。

---

## 客户端双版本、补丁分发与崩溃上报

### A12 与 A5 双客户端版本隔离与热切换

本服务端原生支持两套经典 60 版本客户端，协议脚本、PVF 与客户端文件目录按版本完全隔离：

- **`ch12`（默认激活）**：**2011 国服 A12 版本（`DNF.exe`）**，包含完整时装属性、死亡之塔/迷茫之塔专属掉落与出塔自动清理、任务掉落与翻牌结算修复，`:full` 镜像已内置该版本完整客户端。
- **`ch5`**：**国服进化之光 A5 版本（`DNF_test.exe`）**，100% 保持原汁原味兼容。

超级管理员可在后台 **[客户端版本 (`/admin/versions`)](/admin/versions)** 页面一键切换当前激活版本，[协议管理 (`/admin/scripts`)](/admin/scripts)、[PVF 管理 (`/admin/pvf`)](/admin/pvf) 与 [文件管理 (`/admin/files`)](/admin/files) 顶部均支持按版本标签独立查看与编辑。

### 多端下载与补丁自动同步

| 下载入口 | 说明 |
|---|---|
| `GET /download/patch.zip` | Windows 主推在线安装器 + 自动写好本服地址的 `server.ini` |
| `GET /download/patch-full.zip` | 离线完整补丁包（修复版 `DNF.exe`、`version.dll`、`plugins/core.dll`、`DNFLauncher.exe`、`launcher.ini`） |
| `GET /download/mac.dmg` | **macOS 客户端安装包**（Apple Silicon / Intel 通用，内置 Wine 运行环境与原生登录器，打开即自动拉取资源） |
| `GET /download/launcher.exe` | 单独下载最新自动更新登录器 `DNFLauncher.exe` |

### 客户端崩溃与诊断日志自动回传

当玩家客户端发生未捕获异常闪退，或玩家在登录器「设置」中点击 **「上传诊断日志」** 时，客户端会自动解码 `DNF.trc` 跟踪日志、采集 `plugins.log` 崩溃堆栈与关键文件 SHA-256 完整性校验表上传至服务器。管理员可在后台 **[崩溃日志 (`/admin/crashes`)](/admin/crashes)**（或让豆包调用 `list_crash_reports`）直接查看现场原因，告别远程截图猜 Bug。

---

## PVF 在线编辑与数据备份

### 在线改 PVF 并一键同步给所有玩家

在后台 **[PVF 管理 (`/admin/pvf`)](/admin/pvf)** 中，无需下载 85MB 的 `Script.pvf`：

1. 直接在线搜索并编辑物品、技能、副本或掉落脚本（自动识别 CP949 / GBK 编码并校验），`Ctrl+S` 暂存为**待应用变更**。
2. 在「待应用变更」中并排对比差异，确认无误后在低峰期点击 **「一键应用」**。
3. 服务端会自动完成：**安全保存并断开在线玩家 → 自动备份原 PVF（保留最近 5 份，随时可一键回滚）→ 生成并替换新 `Script.pvf` → 热重载服务端内存目录 → 刷新客户端文件哈希清单 → 恢复频道监听**。玩家下次打开登录器即可自动增量下载新 PVF！

### 数据库与存档定时备份

所有账号、角色、背包物品、邮件、公会、拍卖行、你修改过的协议脚本历史版本以及服务器配置均存储在 MySQL 中。建议配置每日定时备份（`--single-transaction` 在线热备不锁表）：

```bash
docker exec dnf-mysql mysqldump -u dnf -p你的数据库密码 \
  --single-transaction --routines --default-character-set=utf8mb4 dnf \
  | gzip > /opt/dnf-backup/dnf-$(date +%F).sql.gz
```
