// MCP 工具分组与「需要 confirm: true」标记。
// /api/admin/mcp/info 的工具清单只有 name/title/description/readOnly/destructive，没有分组，
// 这里按 docs/MCP.md 第 7 节的分组整理；不在表中的工具归入「其他」。

export const TOOL_GROUPS = [
  { key: 'status', label: '状态与审计', icon: 'activity', tools: ['server_status', 'list_sessions', 'kick_session', 'broadcast_message', 'get_logs', 'get_audit_log', 'list_crash_reports', 'get_crash_report'] },
  { key: 'server', label: '服务器设置与频道', icon: 'radio', tools: ['get_server_settings', 'update_server_settings', 'resolve_ddns', 'list_channels', 'create_channel', 'update_channel', 'delete_channel', 'start_channel', 'stop_channel', 'restart_channel'] },
  { key: 'account', label: '账号', icon: 'users', tools: ['list_accounts', 'get_account', 'create_account', 'update_account', 'reset_account_password', 'kick_account', 'delete_account'] },
  { key: 'character', label: '角色', icon: 'sword', tools: ['list_characters', 'get_character', 'update_character', 'give_item', 'remove_item', 'complete_quest', 'send_mail', 'gm_action', 'kick_character', 'delete_character', 'restore_character'] },
  { key: 'script', label: '协议脚本', icon: 'code', tools: ['list_scripts', 'get_script', 'get_script_builtin', 'validate_script', 'create_script', 'update_script', 'delete_script', 'get_script_revisions', 'get_script_revision', 'reset_script_to_builtin', 'reload_scripts', 'eval_js', 'get_script_typings', 'get_unhandled_packets'] },
  { key: 'db', label: '数据库', icon: 'database', tools: ['db_list_tables', 'db_describe_table', 'db_browse_table', 'db_query', 'db_execute'] },
  { key: 'files', label: '客户端文件', icon: 'folder', tools: ['files_status', 'files_list', 'files_read_text', 'files_write_text', 'files_upload_base64', 'files_delete', 'files_rename', 'files_mkdir', 'files_set_meta', 'files_rescan'] },
  { key: 'pvf', label: 'PVF', icon: 'layers', tools: ['pvf_list', 'pvf_search', 'pvf_read', 'pvf_resolve_string', 'pvf_write', 'pvf_delete', 'pvf_pending_list', 'pvf_pending_diff', 'pvf_pending_discard', 'pvf_apply', 'pvf_apply_status', 'pvf_backups', 'pvf_restore_backup', 'pvf_reload'] },
  { key: 'catalog', label: 'PVF 目录', icon: 'package', tools: ['pvf_search_items', 'pvf_item_categories', 'pvf_get_item', 'pvf_search_quests', 'pvf_list_dungeons', 'pvf_list_jobs'] },
  { key: 'portal', label: '门户', icon: 'news', tools: ['list_news', 'create_news', 'update_news', 'delete_news'] },
]

/** 高风险工具：参数必须带 confirm: true */
export const CONFIRM_TOOLS = new Set(['pvf_apply', 'pvf_restore_backup', 'stop_channel', 'restart_channel', 'delete_channel', 'delete_account', 'delete_character', 'files_delete', 'db_execute'])

const index = new Map()
TOOL_GROUPS.forEach((g, i) => g.tools.forEach((t, j) => index.set(t, { group: g.key, order: i * 100 + j })))

/** 把接口返回的工具按分组整理：[{ key, label, icon, items: [tool] }] */
export function groupTools(tools) {
  const groups = TOOL_GROUPS.map((g) => ({ key: g.key, label: g.label, icon: g.icon, items: [] }))
  const other = { key: 'other', label: '其他', icon: 'box', items: [] }
  const byKey = new Map(groups.map((g) => [g.key, g]))
  for (const t of tools) {
    const ix = index.get(t.name)
    ;(ix ? byKey.get(ix.group) : other).items.push({ ...t, confirm: CONFIRM_TOOLS.has(t.name), order: ix ? ix.order : 99999 })
  }
  for (const g of groups) g.items.sort((a, b) => a.order - b.order)
  return [...groups, other].filter((g) => g.items.length)
}

/** 工具类型：read | write | danger */
export function toolKind(t) {
  return t.readOnly ? 'read' : t.destructive ? 'danger' : 'write'
}
