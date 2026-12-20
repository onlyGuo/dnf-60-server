# PVF 编辑与一键应用

控制台可以直接编辑 `Script.pvf` 内的文件。流程分三步：**保存**（写入待应用变更，PVF 不动）、**审阅**（列表与差异）、**一键应用**（生成新 PVF、断线、替换、重载、刷新客户端清单）。
每次应用前会自动备份，也可以从备份恢复。

## Script.pvf 格式

已用真实文件验证（126281 个文件）：读取后不做修改直接重写，结果与原文件**逐字节相同**（`PvfWriterTest`）。

```
u32 guidLen
u8  guid[guidLen]
u32 version
u32 treeLen            目录密文长度（4 的倍数）
u32 treeKey            目录 key
u32 fileCount
u8  tree[treeLen]      目录密文
u8  body[...]          文件体区
```

**目录明文**：共 fileCount 项，按顺序排列，末尾补零到 4 字节倍数。每项为：

```
u32 文件号            按原值保留，不一定从 0 连续；新增文件分配「现有最大值 + 1」
u32 路径长
u8  路径[路径长]       CP949 编码，小写、正斜杠
u32 文件长度          明文字节数
u32 文件校验          同时也是该文件的加解密 key
u32 相对偏移          相对文件体区起点
```

**加解密**：数据按 4 字节小端 dword 处理。

- 解密：`v = rotr32(v ^ key, 6)`
- 加密：`v = rotl32(v, 6) ^ key`
- 目录用 `treeKey`，文件用该文件自己的「文件校验」。

**校验**（CRC32 为标准反射多项式 0xEDB88320，crc 从 `~seed` 开始，结束时取反，实现见 `PvfArchive.crc32`）：

- `treeKey = CRC32(目录明文全部字节, seed = fileCount)`
- `文件校验 = CRC32(文件明文补零到 4 字节倍数, seed = 文件号)`

实测时还发现这几点，回写必须照顾到：

- 文件体在磁盘上占 `(长度 + 3) & ~3` 字节，按偏移顺序紧凑排列，与目录顺序无关。
- 原文件中补齐用的 1~3 个尾字节**不一定是 0**，是打包时残留的数据。CRC 覆盖的是磁盘上的实际字节。未修改的文件必须原样拷贝密文，不能解密后重新加密。
- 长度为 0 的文件不占体区空间，偏移与相邻文件相同。
- 校验失败时 `PvfArchive` 会退回旧的「额外异或 0x81A79011」变体（只读兼容），这种 PVF 不支持回写。

### 读取实现（`PvfArchive`）

用 `AsynchronousFileChannel` 定位读取，按需解密。这样做有三个好处：

- 线程安全；
- 读取线程被中断时不会关闭整个归档（`FileChannel` 遇到中断会被关闭）；
- Windows 上以允许删除的共享方式打开，旧归档仍在读取时，新 PVF 可以原子替换同名文件。

旧归档在重新加载后保留 30 秒再关闭（`PvfService.setRetireDelayMs`），让正在进行的读取完成。

### 回写实现（`PvfWriter`）

- 输入是当前归档和变更集（路径 → 新明文，`null` 表示删除），输出到临时文件。
- 目录项保持原顺序，文件号和原始路径字节不变；新增文件追加到末尾。
- 文件体按原偏移顺序排列。未修改的文件直接区间拷贝密文（连续区间合并成一次拷贝）；修改或新增的文件重新计算校验并加密。
- 流式写出，内存中只保留目录和被修改文件的内容。85MB 的 PVF 重写约需 0.3 秒。
- 写完后重新打开新文件做校验：目录 CRC、条目数、每个变更文件的内容与校验、被删除的文件确实不存在，并抽样比对约 300 个未修改文件的内容、key 与文件号。

## 待应用变更（`pvf_pending_edits`）

| 列 | 说明 |
|---|---|
| `path` | PVF 内路径（小写、正斜杠），主键 |
| `op` | `upsert` 修改或新增；`delete` 删除 |
| `content` | 新字节（文本已按 charset 编码） |
| `charset` | `CP949` / `GBK`；二进制上传时为空 |
| `size` / `sha256` | 新内容的大小与 SHA-256 |
| `orig_sha256` | 保存时 PVF 中原文件的 SHA-256（新增文件为空），应用前用来检测原文件是否已变化 |
| `note` / `updated_by` / `updated_at` | 备注、修改人、时间 |

规则：

- **编码**：普通脚本用 CP949；路径含 `.chn.` 的中文字符串文件（`*.chn.str` 等）用 GBK，与 `PvfService.text` 一致。保存时可以用 `charset` 指定。
  内容里有该编码表示不了的字符时返回 400，并指出行号和字符。例如简体中文写进 CP949 脚本：CP949 只含韩文和部分繁体汉字，中文应写进 `*.chn.str`。
- **换行**：原文件全部用 CRLF，而提交的内容只有 LF（浏览器文本框会去掉 `\r`）时，自动还原成 CRLF。
- **二进制**：扩展名为 img/npk/ogg/wav/mp3/png/jpg/bmp/gif/dds/tga/dll/exe/bin/zip/pvf，或前 64KB 含 NUL 字节，视为二进制，不能文本编辑，只能上传替换。
- 同一路径多次保存会覆盖之前的变更。保存的内容与原文件完全相同时，自动撤销该路径的变更（返回 `unchanged: true`）。
- 标记删除一个只存在于待应用变更中的新文件，等于撤销这次新增。
- 单个文件上限 32MB（受 MySQL `max_allowed_packet` 限制）。
- **冲突**：保存后原文件又变了（例如从备份恢复过），`orig_sha256` 与当前文件不一致，列表中 `conflict=true`。这时应用会失败，除非传 `force: true`。
- 应用或恢复期间禁止保存，返回 409。

## 一键应用流程（`PvfApplyService`，后台单线程任务）

1. **准备**：读出全部变更，检查冲突。
2. **生成新 PVF**：写到 `gameRoot/Script.pvf.applying.tmp` 并校验。临时文件以 `.tmp` 结尾，客户端清单扫描会忽略它。
3. **断开在线玩家**：频道暂停接受新连接。有在线角色时先调用 `gm.broadcast` 发全服提示，等 2 秒，再在每个会话的业务线程里**先落库再断开**。
4. **备份**：当前 `Script.pvf` 复制到 `data/pvf-backups/Script-yyyyMMdd-HHmmss.pvf`。
5. **替换**：原子移动临时文件覆盖 `Script.pvf`。Windows 上目标被占用时，先把旧文件改名到旁边再移入。
6. **重新加载**：`PvfService.open()` 和 `PvfCatalogs.init()`，然后脚本仓库代次 +1。各业务线程下次执行时会丢弃已编译的处理函数和公共库模块缓存，所以 JS 中缓存的 `pvf.items` 等目录对象会换成新的。
   `JsPvf` 本身只持有服务对象，每次访问都取当前目录。各目录对象只持有 `PvfService`，不缓存归档。
7. **刷新客户端清单**：`GameFileService.refreshFile("Script.pvf")` 重新计算哈希，清单版本随之改变，登录器下次启动就会下载新 PVF。
8. **恢复频道**，清理多余的备份（只保留最近 5 份）。
9. **清空已应用的变更**，写审计日志。

**失败处理**：

- 替换之前失败（生成、校验、断线、备份）：删除临时文件，恢复频道。PVF 和待应用变更都不变。
- 替换之后失败（重载、刷新清单等）：用本次的备份恢复 `Script.pvf`，重新加载，刷新清单，再恢复频道。任务状态为 `failed`、`rolledBack=true`，待应用变更保留。
- 回滚本身也失败时，日志会给出备份文件名，请在「PVF 备份」中手动恢复。

**从备份恢复**：先复制并校验备份文件，然后走和应用相同的流程：断线、备份当前文件（所以恢复也可以撤销）、替换、重载、刷新清单、恢复频道。待应用变更不清空；恢复后它们多半会显示冲突。

`POST /api/admin/pvf/reload` 只从磁盘重新加载并让脚本代次 +1，不断开玩家。用于手动替换了文件之后。

## REST 接口

读操作需要 GM（`@RequireRole(1)`），写操作需要超级管理员（`@RequireRole(2)`）。错误统一为 `{"error": "中文原因"}`：参数错误 400，任务冲突或正在应用时保存 409。

### `GET /api/admin/pvf/file?path=&pending=false&charset=`

```json
{ "path": "character/swordman/swordman.chr", "source": "pvf|pending", "exists": true, "deleted": false,
  "binary": false, "charset": "CP949", "size": 1234, "sha256": "…", "content": "文本或 null",
  "hasPending": true, "pendingOp": "upsert", "pendingNote": "备注" }
```

- `pending=true` 且有待应用变更时，返回待应用版本。删除操作对应 `deleted=true`、`content=null`。
- 文件只存在于待应用的新增中时，必须加 `pending=true`。
- 二进制文件的 `content` 为 null。

### `PUT /api/admin/pvf/file`

请求：`{ "path"*, "content"*, "charset": "CP949|GBK（可省略）", "note" }`
响应：`{ "ok": true, "path", "unchanged": false, "pending": Pending, "pendingCount": 3 }`

### `POST /api/admin/pvf/file/upload`（multipart）

字段：`file`*（文件）、`path`（PVF 内路径，缺省为上传文件名）、`note`。响应同上。

### `DELETE /api/admin/pvf/file?path=&note=`

标记删除。响应同上（撤销新增时 `unchanged=true`）。

### `GET /api/admin/pvf/pending`

`{ "count": 3, "conflicts": 0, "applying": false, "items": [Pending] }`，其中 Pending 为：

```json
{ "path", "op": "upsert|delete", "charset": "CP949|GBK|null", "size", "sha256", "origSha256",
  "note", "updatedBy", "updatedAt", "existsInPvf": true, "conflict": false, "currentSha256" }
```

### `DELETE /api/admin/pvf/pending?path=`

撤销单个变更。响应：`{ "ok": true, "pendingCount": 2 }`

### `GET /api/admin/pvf/pending/diff?path=`

```json
{ "path", "op", "kind": "modify|add|delete", "binary": false, "charset": "CP949",
  "originalSize", "newSize", "originalSha256", "newSha256", "conflict", "note", "updatedBy", "updatedAt",
  "original": "原文（新增时 null）", "modified": "新文（删除时 null）",
  "unified": "--- a/…\n+++ b/…\n@@ -1,3 +1,4 @@\n…", "addedLines": 1, "removedLines": 0 }
```

二进制文件的 `original`、`modified`、`unified` 为 null。前端可以用 `original`/`modified` 做并排差异（Monaco diff），也可以直接显示 `unified`。

### `POST /api/admin/pvf/apply`

请求（可省略）：`{ "force": false }`
响应：`{ "taskId": "a1b2c3d4e5f6", "task": Task }`
没有待应用变更时返回 400，已有任务在执行时返回 409。

### `GET /api/admin/pvf/apply/status?id=`

`{ "busy": false, "task": Task|null }`。`id` 省略时返回最近一个任务。

Task：

```json
{ "id", "type": "apply|restore", "status": "running|success|failed", "step": "生成新 PVF", "progress": 0-100,
  "operator", "startedAt", "finishedAt", "error", "rolledBack": false, "backup": "Script-20250101-120000.pvf",
  "result": { "changes", "entries", "modified", "added", "deleted", "size", "kicked",
              "manifestBefore", "manifestVersion", "restoredFrom" },
  "logs": [ { "time": 1700000000000, "message": "【断开在线玩家】" } ] }
```

建议每 500ms 轮询一次，直到 `status` 不是 `running`。

### `GET /api/admin/pvf/backups`

`{ "dir": "…/data/pvf-backups", "items": [ { "name": "Script-20250101-120000.pvf", "size", "createdAt" } ] }`，新的在前。

### `POST /api/admin/pvf/backups/restore`

请求：`{ "name": "Script-20250101-120000.pvf" }`
响应：`{ "taskId", "task" }`，用 `/apply/status` 轮询。

### 其他

- `GET /api/admin/pvf/list?dir=`：文件项新增 `pending`（`upsert`/`delete`/null）。只存在于待应用变更中的新文件也会列出，带 `added: true`、`size: -1`。
- `GET /api/admin/pvf/search`、`GET /api/admin/pvf/string`：不变。
- `POST /api/admin/pvf/reload`：重新加载，写审计日志。

## 注意事项

- 应用会断开**所有**频道玩家，请在低峰期操作。网关连接不受影响。
- 新 PVF 只通过登录器的哈希比对更新到玩家客户端：清单版本变化后，登录器下次启动会下载 85MB 的 Script.pvf。
- 已经打开游戏的玩家要重新启动登录器才会更新。客户端和服务端 PVF 不一致可能导致物品、任务显示异常。
- 应用期间如果有登录器正在下载旧的 Script.pvf，会拿到旧内容，哈希校验失败后重新下载。
- 每份备份约 85MB，最多保留 5 份。
- 测试必须在临时目录中复制 PVF 后操作，不能直接修改 `game-files/client` 下的线上文件。`PvfWriterTest`、`PvfApplyIT` 就是这样做的。
