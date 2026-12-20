# PVF 编辑与一键应用

以 `dnf://docs/PVF_EDITING.md`（格式、实现、REST 接口）与 `dnf://docs/PVF_CATALOGS.md`（静态目录）为准。

## 1. 三步流程

| 步骤 | 工具 | 影响 |
|---|---|---|
| 保存 | `pvf_write`（文本）、`pvf_delete`（标记删除） | 只写入待应用变更表 `pvf_pending_edits`，Script.pvf 不动，玩家无感知 |
| 审阅 | `pvf_pending_list`、`pvf_pending_diff`、`pvf_read pending=true` | 无 |
| 应用 | `pvf_apply confirm=true` → `pvf_apply_status` | **断开所有在线玩家**，替换 PVF，玩家下次启动登录器下载新 PVF（约 85MB） |

## 2. 找到要改的文件

- 物品：`pvf_search_items q=名称` → `pvf_get_item id=` 的 `path`（如 `equipment/character/swordman/weapon/…/xxx.equ`、`stackable/…/xxx.stk`）。
- 任务：`pvf_search_quests`；副本：`pvf_list_dungeons` 的 `path`；职业与技能：`pvf_list_jobs job=`。
- 其他：`pvf_search q=路径片段`，`pvf_list dir=目录` 浏览。
- 字符串链接（`<3::name_xxx>` 之类）用 `pvf_resolve_string` 查实际文本。

## 3. 编辑规则

- **完整内容**：`pvf_write` 的 `content` 是整个文件。先 `pvf_read` 读出（文件较大时按 `nextOffset` 分段读完再拼接），只改需要的标签，其余保持原样。
- **编码**：普通脚本 CP949；路径含 `.chn.` 的中文字符串文件（`*.chn.str`）GBK。CP949 只含韩文与部分繁体汉字，**简体中文写进 CP949 脚本会被拒绝**（返回行号与字符），中文名称/说明应改对应的 `.chn.str`。
- **换行**：原文件是 CRLF 而提交的是 LF 时自动还原为 CRLF。
- **标签格式**：`[minimum level]`、`[rarity]`、`[durability]` 等标签后跟值；保持原有的换行、缩进与分隔符（通常是制表符），只替换数值本身。
- **二进制**：img/npk/ogg/wav/png… 或含 NUL 字节的文件不能文本编辑（`binary=true`、`content=null`），MCP 不支持上传 PVF 二进制文件，请用户在控制台上传。
- 同一路径多次保存会覆盖；与原文件相同时自动撤销（`unchanged=true`）。单文件上限 32MB。
- 应用或恢复任务执行期间不能保存（isError）。

## 4. 审阅

- `pvf_pending_diff path=` 返回 unified 差异与增删行数，给用户看差异再决定是否应用。
- `pvf_pending_list`：
  - **其他人的变更**：待应用变更是全服共享的，`pvf_apply` 会一起应用。看 `updatedBy` / `note`，不是本次任务的变更要问用户。
  - **冲突** `conflict=true`：保存后原文件又变了（例如从备份恢复过）。这时应用会失败，除非 `force=true`；应先 `pvf_read` 重新读取原文件、重新修改保存，而不是直接 force。
- `pvf_pending_discard path=` 撤销单个变更。

## 5. 一键应用

1. `server_status` 看 `online`，告诉用户：应用会断开全部频道的在线玩家（网关不受影响），玩家需要重启登录器下载新 PVF；客户端与服务端 PVF 不一致可能导致物品、任务显示异常。
2. 用户同意后 `pvf_apply confirm=true`，记下 `taskId`。
3. 每 1~2 秒 `pvf_apply_status id=<taskId>`，直到 `status` 为 `success` 或 `failed`。步骤：准备 → 生成新 PVF（写临时文件并校验）→ 断开在线玩家（频道暂停接受新连接，有在线角色时先全服提示，2 秒后先落库再断开）→ 备份 → 替换 → 重新加载（PVF、静态目录、脚本代次 +1）→ 刷新客户端清单 → 恢复频道 → 清空已应用变更。
4. 结果：`result.kicked` 断开人数、`result.manifestVersion` 新清单版本、`backup` 本次备份文件名。
5. 失败：替换前失败则 PVF 与待应用变更都不变；替换后失败会自动用备份回滚（`rolledBack=true`，变更保留）。回滚也失败时日志会给出备份文件名，用 `pvf_restore_backup` 手动恢复。把 `error` 原文报告给用户。
6. 成功后用 `pvf_get_item` / `pvf_read` 复核，`get_logs category=script level=ERROR` 看脚本是否因新数据报错。

## 6. 备份与恢复

- 每次应用 / 恢复前自动备份到 `data/pvf-backups/Script-yyyyMMdd-HHmmss.pvf`，只保留最近 5 份（每份约 85MB）。`pvf_backups` 列出。
- `pvf_restore_backup name= confirm=true`：流程与应用相同（同样断开所有玩家，并先备份当前文件，所以恢复也可以撤销）。待应用变更不清空，恢复后多半显示冲突。
- `pvf_reload`：只从磁盘重新加载（不断开玩家），用于有人手动替换了磁盘上的 Script.pvf。

## 7. 低峰期建议

- 先 `broadcast_message` 预告（例如「服务器将于 5 分钟后更新游戏数据，请提前下线」），等待后再应用。
- 多个修改一次性应用，不要每改一个文件应用一次。
