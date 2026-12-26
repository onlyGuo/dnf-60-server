// 游戏常量（显示用）

export const JOBS = ['鬼剑士', '格斗家', '神枪手', '魔法师', '圣职者', '女枪手']
export const JOB_COLORS = ['#e05a47', '#e39b3b', '#4f9fe0', '#a46be6', '#e8c84a', '#46c3a5']
export const JOB_SHORT = ['剑', '格', '枪', '法', '圣', '枪']

/** 60 版本常见转职名（grow_type 1..4），未知时回退为「转职 N」。 */
export const GROW_TYPES = {
  0: ['剑魂', '鬼泣', '狂战士', '阿修罗'],
  1: ['气功师', '散打', '街霸', '柔道家'],
  2: ['漫游枪手', '枪炮师', '机械师', '弹药专家'],
  3: ['元素师', '召唤师', '战斗法师', '魔道学者'],
  4: ['圣骑士', '蓝拳圣使', '驱魔师', '复仇者'],
  5: ['漫游枪手', '枪炮师', '机械师', '弹药专家'],
}

export function jobName(job) {
  return JOBS[job] ?? (job === null || job === undefined ? '—' : '职业 ' + job)
}
export function growName(job, grow) {
  if (!grow) return '未转职'
  return GROW_TYPES[job]?.[grow - 1] ?? '转职 ' + grow
}
export function fullJobName(job, grow) {
  return grow ? growName(job, grow) : jobName(job)
}

export const GRADES = ['最下级', '下级', '中级', '上级', '最上级']
export const RARITIES = ['普通', '高级', '稀有', '神器', '史诗']
export const RARITY_COLORS = ['#d9d9d9', '#68a7ff', '#b36bff', '#ff6bd5', '#ffb400']
export const rarityName = (r) => RARITIES[r] ?? (r === null || r === undefined ? '—' : '稀有度 ' + r)
export const gradeName = (g) => GRADES[g] ?? (g === null || g === undefined ? '—' : '品级 ' + g)

export const ROLES = ['玩家', 'GM', '超级管理员']
export const ROLE_TYPES = ['default', 'warning', 'danger']
export const roleName = (r) => ROLES[r] ?? '未知'
export const ACCOUNT_STATUS = ['正常', '封禁']

/** 物品空间（与脚本 lib/inventory.js 一致：0 背包 / 1 个人仓库 / 2 账号金库 / 3 穿戴栏 / 4 时装栏） */
export const ITEM_SPACES = {
  0: '背包',
  1: '个人仓库',
  2: '账号金库',
  3: '穿戴栏',
  4: '时装栏',
}
export const spaceName = (s) => ITEM_SPACES[s] ?? '空间 ' + s

/** 城镇编号（具体对应关系由 PVF/脚本决定，这里只显示编号） */
export const villageName = (v) => (v === null || v === undefined ? '—' : '城镇 #' + v)

export const QUEST_STATES = { 1: '进行中', 2: '已完成' }
export const DIFFICULTIES = ['普通', '冒险', '勇士', '王者']

export const SCRIPT_KINDS = { PROTOCOL: '协议', LIBRARY: '公共库', EVENT: '事件' }
export const SCRIPT_SCOPES = { CHANNEL: '频道', BRIDGE: '网关', UDP: 'UDP' }

export const LOG_LEVELS = ['DEBUG', 'INFO', 'WARN', 'ERROR']
export const LOG_CATEGORIES = { packet: '数据包', script: '脚本', system: '系统', gm: 'GM', crash: '崩溃上报' }

export const FILE_CATEGORIES = {
  resource: '普通资源',
  patch: '补丁文件',
  ignore: '不分发',
}

/** 账号名、密码规则（与服务端 AuthService 一致） */
export const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/
export const PASSWORD_RE = /^[\x21-\x7e]{6,32}$/

export function checkUsername(v) {
  if (!v) return '请输入账号'
  if (!USERNAME_RE.test(v)) return '账号为 3~20 位字母、数字或下划线'
  return ''
}
export function checkPassword(v) {
  if (!v) return '请输入密码'
  if (v.length < 6 || v.length > 32) return '密码长度为 6~32 位'
  if (!PASSWORD_RE.test(v)) return '密码只能包含可见 ASCII 字符（不含空格）'
  if (v.includes('?') || v.includes('"')) return '密码不能包含 ? 和 "'
  return ''
}
