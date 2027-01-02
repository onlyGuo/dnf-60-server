// 协议 UI 面板渲染（9 个面板：队伍/交易/公会/拍卖/决斗/好友/摊位/物品锁/副职业）。
// 每次 render 重建命中矩形；handleEvent(click) 时按 id 调 actions.dispatchHit。
// 坐标在 960×480 逻辑画布：面板固定在游戏区（0..640）内，x=28..612、y=28..452。

import type { ProtocolRenderCtx, ProtocolHitRect, ProtocolPanelId } from './types'
import type { ProtocolUiEnv } from './handle'
import { button, clipText, frame, row, text } from './widgets'

export const PANEL_X = 28
export const PANEL_Y = 28
export const PANEL_W = 586
export const PANEL_H = 424

export const PANEL_TITLES: Record<Exclude<ProtocolPanelId, 'none'>, string> = {
  party: '队伍',
  trade: '交易',
  guild: '公会',
  auction: '拍卖行',
  pvp: '决斗场',
  friends: '好友 / 黑名单 / 师徒',
  store: '个人商店',
  itemlock: '物品锁',
  expert: '副职业',
}

const TB: Array<[ProtocolPanelId, string]> = [
  ['party', '队伍'], ['trade', '交易'], ['guild', '公会'], ['auction', '拍卖'], ['pvp', '决斗'],
  ['friends', '好友'], ['store', '摊位'], ['itemlock', '锁'], ['expert', '副职业'],
]

const GRADE_NAMES: Record<number, string> = { 0: '会员', 1: '会长', 2: '副会长', 3: '干部', 4: '干部', 5: '无' }
const MODE_NAMES: Record<number, string> = { 0: '个人', 1: '团队', 2: '接力', 3: '特殊', 4: '特殊' }

let hits: ProtocolHitRect[] = []

export function currentHits(): readonly ProtocolHitRect[] {
  return hits
}

export function hitAt(x: number, y: number): ProtocolHitRect | null {
  for (let i = hits.length - 1; i >= 0; i--) {
    const h = hits[i]
    if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h
  }
  return null
}

/** 自动换行的按钮组：返回最后一行按钮的 y（调用方据此继续排下方内容）。 */
function autoButtons(
  r: ProtocolRenderCtx, hit: (id: string, x: number, y: number, w: number, h: number) => void,
  startX: number, y: number, maxW: number, defs: Array<[string, string, { disabled?: boolean; active?: boolean }?]>,
): number {
  let x = startX
  let yy = y
  for (const [id, label, opts] of defs) {
    const w = Math.max(40, Math.round(r.draw.measure(label, 11)) + 14)
    if (x > startX && x + w > startX + maxW) { x = startX; yy += 23 }
    button(r, hit, id, x, yy, w, 20, label, opts)
    x += w + 4
  }
  return yy
}

function windowOffset(len: number, rows: number, sel: number): number {
  if (len <= rows) return 0
  return Math.max(0, Math.min(len - rows, Math.max(0, sel - Math.floor(rows / 2))))
}

/** 渲染当前面板；返回新的命中矩形列表。 */
export function renderPanel(env: ProtocolUiEnv, r: ProtocolRenderCtx): ProtocolHitRect[] {
  hits = []
  const panel = env.currentPanel()
  if (panel === 'none') return hits
  const hit = (id: string, x: number, y: number, w: number, h: number) => { hits.push({ id, x, y, w, h }) }

  const contentY = frame(r, hit, PANEL_TITLES[panel], PANEL_X, PANEL_Y, PANEL_W, PANEL_H)
  // 顶部页签（切换面板）
  let tx = PANEL_X + 10
  for (const [pid, label] of TB) {
    const w = Math.max(34, Math.round(r.draw.measure(label, 11)) + 10)
    button(r, hit, `tab:${pid}`, tx, contentY, w, 18, label, { size: 10, active: pid === panel })
    tx += w + 3
  }
  const bodyY = contentY + 24
  const st = env.state
  const p = env.client.protocol

  switch (panel) {
    case 'party': {
      let y = bodyY
      if (st.partyInvitePending && st.partyInvite) {
        text(r, `收到组队邀请：actor ${st.partyInvite.actor}  疲劳 ${st.partyInvite.fatigueUsed}/${st.partyInvite.stamina}`, PANEL_X + 12, y, 'gold', 12)
        y += 18
        autoButtons(r, hit, PANEL_X + 12, y, 560, [['party:accept', '接受'], ['party:reject', '拒绝']])
        y += 26
      }
      if (st.tradeInvite) {
        text(r, `收到交易邀请：actor ${st.tradeInvite.actor}（1:10 type 1）`, PANEL_X + 12, y, 'gold', 12)
        y += 18
        autoButtons(r, hit, PANEL_X + 12, y, 560, [['trade:accept', '接受交易'], ['trade:reject', '拒绝交易']])
        y += 26
      }
      const info = st.party
      if (!info) {
        text(r, '当前没有队伍。点击「设置/创建」可创建队伍（1:12 模式 0）。', PANEL_X + 12, y + 6, 'info', 12)
        y += 26
      } else {
        text(r, `队伍 #${info.partyId}  标题 ${info.title}${info.customName ? '(' + info.customName + ')' : ''}  人数上限 ${info.capacity}  模式 ${info.mode}`, PANEL_X + 12, y, 'title', 12)
        y += 20
        for (let seat = 0; seat < 4; seat++) {
          const m = info.members[seat]
          const present = m && m.present
          const label = present
            ? `座位 ${seat}  actor ${m.actor}${m.actor === env.selfActor() ? '（我）' : ''}${info.leader === seat ? '  ★队长' : ''}${st.partyHost === seat ? '  房主' : ''}`
            : `座位 ${seat}  —— 空位 ——`
          row(r, hit, `party:seat:${seat}`, PANEL_X + 12, y, 330, 20, label, st.partySeatSelected === seat, present ? 'info' : 'dim')
          y += 23
        }
        y += 4
      }
      autoButtons(r, hit, PANEL_X + 12, y, 560, [
        ['party:set', '设置/创建队伍'], ['party:invite', '邀请组队'], ['party:kick', '踢出选中座位'],
        ['party:host', '移交队长给选中座位'], ['party:leave', '离开队伍'],
      ])
      if (st.partyResult) text(r, clipText(r, st.partyResult, 560), PANEL_X + 12, PANEL_Y + PANEL_H - 24, 'ok', 11)
      if (st.partySelection.length) text(r, `选择界面成员状态：${st.partySelection.map(m => `${m.actor}${m.ready ? '✓' : ''}`).join(' ')}`, PANEL_X + 360, bodyY, 'dim', 11)
      break
    }

    case 'trade': {
      const y0 = bodyY
      text(r, `交易状态：${st.tradeOpen ? '进行中' : '未开启'}${st.tradeCloseCode >= 0 ? `（上次关闭 code=${st.tradeCloseCode}）` : ''}`, PANEL_X + 12, y0, 'title', 12)
      if (st.tradeInvite) {
        text(r, `收到交易邀请：actor ${st.tradeInvite.actor}`, PANEL_X + 12, y0 + 18, 'gold', 12)
        autoButtons(r, hit, PANEL_X + 12, y0 + 34, 560, [['trade:accept', '接受交易'], ['trade:reject', '拒绝交易']])
      }
      // 双方状态
      const stLine = st.tradeStates.map(s => `${s.actor === env.selfActor() ? '我' : '对方'}(${s.actor}): ${['待准备', '已准备', '已取消', '已确认'][s.state] || s.state}`).join('   ')
      text(r, stLine || '状态：无（0:17 通知）', PANEL_X + 12, y0 + (st.tradeInvite ? 62 : 20), 'info', 11)
      // 对方/我方已放入
      const listY = y0 + (st.tradeInvite ? 84 : 44)
      text(r, `交易栏（对方放入的显示，0:15）：共 ${st.tradeOffers.length} 项`, PANEL_X + 12, listY, 'title', 11)
      let y = listY + 18
      if (st.tradeOffers.length === 0) { text(r, '（空）', PANEL_X + 20, y, 'dim', 11); y += 18 }
      for (let i = 0; i < Math.min(st.tradeOffers.length, 6); i++) {
        const o = st.tradeOffers[i]
        const label = `槽 ${o.tslot}  物品 ${o.itemId} ×${o.count}  强化+${o.upgrade} 耐久 ${o.durability}  均价 ${o.avgPrice}`
        row(r, hit, `trade:take:${i}`, PANEL_X + 12, y, 300, 18, label + '  [取回]', false, 'info', 10)
        y += 20
      }
      // 背包 → 放入
      const bag = env.bag().slice(0, 6)
      text(r, `背包（前 6 格，目标交易槽 ${st.tradeTargetSlot}）`, PANEL_X + 330, listY, 'title', 11)
      let by = listY + 18
      for (let i = 0; i < bag.length; i++) {
        const b = bag[i]
        row(r, hit, `trade:bag:${i}`, PANEL_X + 330, by, 240, 18, `槽${b.slot} 物品${b.itemId} ×${b.count}`, st.tradeBagSelected === i, 'info', 10)
        by += 20
      }
      if (bag.length === 0) text(r, '（背包未提供：integrator 需传 getBagItems）', PANEL_X + 330, listY + 18, 'dim', 10)
      const opsY = Math.max(y, by) + 8
      autoButtons(r, hit, PANEL_X + 12, opsY, 560, [
        ['trade:invite', '发起交易邀请(type1 1:10)'], ['trade:put', '放入选中背包物品→交易栏'],
        ['trade:gold', '放入金币'], ['trade:ready', '准备'], ['trade:confirm', '确认(提交)'], ['trade:cancel', '取消'], ['trade:reset', '重置'],
      ])
      text(r, '提示：1:26 回包在提交完成后才到达；状态以 0:17/0:18/0:16 为准（服务端两阶段提交）。', PANEL_X + 12, PANEL_Y + PANEL_H - 38, 'dim', 10)
      if (st.tradeDone.length) text(r, `交易完成（0:18）：${st.tradeDone.map(d => `交易槽${d.tradeSlot}→背包槽${d.bagSlot}`).join(' ')}`, PANEL_X + 12, PANEL_Y + PANEL_H - 24, 'ok', 11)
      break
    }

    case 'guild': {
      const info = st.guildInfo
      const y0 = bodyY
      if (info) {
        text(r, `${info.name}  Lv.${info.level}  成员 ${info.members}  积分 ${info.points}  经验 ${info.experience}  ` + `职位 ${GRADE_NAMES[st.guildGrade] || st.guildGrade}${info.isMaster ? '（会长）' : ''}`, PANEL_X + 12, y0, 'title', 12)
        text(r, `公告：${clipText(r, info.message || '（无）', 560)}`, PANEL_X + 12, y0 + 18, 'info', 11)
      } else {
        text(r, `尚未加入公会（0:139 职位 ${st.guildGrade}）`, PANEL_X + 12, y0, 'title', 12)
        text(r, '输入名称/地址后将先 166/167 查重，两项都通过才提交 1:71 创建。', PANEL_X + 12, y0 + 18, 'dim', 11)
      }
      let ty = y0 + 36
      if (st.guildInvite) {
        text(r, `公会邀请：${st.guildInvite.guildName}（邀请人 ${st.guildInvite.inviterName}）`, PANEL_X + 12, ty, 'gold', 12)
        autoButtons(r, hit, PANEL_X + 12, ty + 16, 240, [['guild:accept', '接受'], ['guild:reject', '拒绝']])
        ty += 42
      }
      if (st.guildInviteResult) { text(r, st.guildInviteResult, PANEL_X + 300, ty - 26, 'info', 11) }
      // 成员列表：按当前视图（online/all）选列表（t39 RV-UI-02），并按服务端 totalMembers 显示；续页已追加（RV-UI-01）。
      const page = st.guildView === 'all' ? st.guildMembersAll : st.guildMembers
      // 总人数以服务端 totalMembers 为准；仅收到续页（无首页头部）时用已加载数兜底
      const total = page ? (page.totalMembers > 0 ? page.totalMembers : page.members.length) : 0
      text(r, page ? `成员（${st.guildView === 'all' ? '全部' : '在线'} 命令 ${page.cmd}，已加载 ${page.members.length}/${total}，共 ${total} 人）` : `成员列表：点击「在线成员」「全部成员」拉取（当前视图 ${st.guildView === 'all' ? '全部' : '在线'}）`, PANEL_X + 12, ty, 'title', 11)
      ty += 16
      const rows = 9
      if (page) {
        const off = windowOffset(page.members.length, rows, Math.max(0, page.members.findIndex(m => m.name === st.guildSelected)))
        for (let i = off; i < Math.min(page.members.length, off + rows); i++) {
          const m = page.members[i]
          const line = `${m.name}  Lv.${m.level}  ${['', '会长', '副会长', '干部', '干部', '会员'][m.grade] ?? m.grade}  频道 ${m.channel === 255 ? '离线' : m.channel}${m.memo ? '  ' + m.memo : ''}`
          row(r, hit, `guild:select:${i}`, PANEL_X + 12, ty, 340, 18, line, st.guildSelected === m.name, 'info', 10)
          ty += 20
        }
        if (page.members.length === 0) { text(r, '（无成员数据）', PANEL_X + 20, ty, 'dim', 11); ty += 18 }
      }
      // 查重状态
      text(r, `查重：名称 ${st.guildGradeCheck.name === 'ok' ? '✓' : st.guildGradeCheck.name === 'fail' ? `✗(${st.guildGradeCheck.error})` : '未查'}  地址 ${st.guildGradeCheck.address === 'ok' ? '✓' : st.guildGradeCheck.address === 'fail' ? `✗(${st.guildGradeCheck.error})` : '未查'}`, PANEL_X + 12, PANEL_Y + PANEL_H - 56, 'dim', 10)
      const btnY = PANEL_Y + PANEL_H - 78
      autoButtons(r, hit, PANEL_X + 12, btnY - 54, 560, [
        ['guild:members', '在线成员'], ['guild:all', '全部成员'], ['guild:next', '下一页/续页'], ['guild:info', '刷新信息'],
      ])
      autoButtons(r, hit, PANEL_X + 12, btnY - 30, 560, [
        ['guild:invite', '邀请'], ['guild:leave', '退出公会'], ['guild:expel', '开除选中'], ['guild:grade', '设职位'], ['guild:message', '公告'], ['guild:delegate', '转让会长'], ['guild:levelup', '公会升级'],
      ])
      autoButtons(r, hit, PANEL_X + 12, btnY - 6, 560, [['guild:create', '创建公会(查重+71)'], ['guild:open_create', '打开创建窗口(168)']])
      if (st.guildLastResult) text(r, clipText(r, st.guildLastResult, 560), PANEL_X + 12, PANEL_Y + PANEL_H - 24, 'ok', 11)
      break
    }

    case 'auction': {
      let y = bodyY
      text(r, `拍卖行${st.auctionOpen ? '开放' : '未开放（0:197=false）'}  最近：${st.auctionLastAction || '—'}`, PANEL_X + 12, y, 'title', 12)
      y += 18
      autoButtons(r, hit, PANEL_X + 12, y, 560, [
        ['auction:search_item', '按物品编号搜索'], ['auction:search_cond', '按条件搜索'], ['auction:mine', '我的上架'], ['auction:bids', '我的竞拍'], ['auction:avg', '均价'],
      ])
      y += 24
      autoButtons(r, hit, PANEL_X + 12, y, 560, [['auction:prev', '上一页'], ['auction:next', '下一页（60/页）']])
      y += 24
      const list = st.auctionList
      text(r, list ? `${list.kind === 'search' ? '搜索' : list.kind === 'mine' ? '我的上架' : '我的竞拍'}：总数 ${list.total}，本页 ${list.rows.length}` : '结果：尚未查询', PANEL_X + 12, y, 'info', 11)
      y += 16
      const rows = 10
      if (list) {
        const off = windowOffset(list.rows.length, rows, st.auctionSelected)
        for (let i = off; i < Math.min(list.rows.length, off + rows); i++) {
          const a = list.rows[i]
          const line = `#${a.auctionId}  价 ${a.price}  一口价 ${a.buyout}  ${a.hoursLeft}h  卖家 ${a.sellerName}  物品 ${a.item.itemId}×${a.item.count} +${a.item.upgrade}`
          row(r, hit, `auction:row:${i}`, PANEL_X + 12, y, 480, 18, line, st.auctionSelected === i, 'info', 10)
          y += 20
        }
        if (list.rows.length === 0) { text(r, '（空）', PANEL_X + 20, y, 'dim', 11); y += 18 }
      }
      if (st.auctionAverage) text(r, `近 30 天成交均价：${st.auctionAverage}`, PANEL_X + 360, bodyY + 70, 'gold', 11)
      const btnY = PANEL_Y + PANEL_H - 58
      autoButtons(r, hit, PANEL_X + 12, btnY - 22, 560, [['auction:bid', '出价选中'], ['auction:buyout', '一口价购买选中'], ['auction:cancel', '取消选中（我的上架）']])
      // 上架：背包选中
      const bag = env.bag().slice(0, 5)
      let bx = PANEL_X + 12
      for (let i = 0; i < bag.length; i++) {
        const b = bag[i]
        row(r, hit, `auction:bag:${i}`, bx, btnY + 2, 100, 18, `槽${b.slot} 物${b.itemId}`, st.auctionBagSelected === i, 'info', 10)
        bx += 104
      }
      autoButtons(r, hit, bx + 4, btnY + 2, Math.max(0, PANEL_X + PANEL_W - 12 - bx - 4), [['auction:regist', '上架选中(193)']])
      break
    }

    case 'pvp': {
      let y = bodyY
      if (st.pvpReportRequested && !st.pvpReported) {
        text(r, '服务端请求上报成绩（0:49）→ 请点「上报成绩 1:61」', PANEL_X + 12, y, 'gold', 12)
        y += 18
      }
      autoButtons(r, hit, PANEL_X + 12, y, 560, [['pvp:create', '创建房间'], ['pvp:enter', '进入选中/输入房间号'], ['pvp:quick', '快速加入']])
      y += 24
      text(r, `房间列表（0:41）：${st.pvpRooms.length} 个`, PANEL_X + 12, y, 'title', 11)
      y += 16
      for (let i = 0; i < Math.min(st.pvpRooms.length, 4); i++) {
        const rm = st.pvpRooms[i]
        const n = rm.seats.filter(s => s.actor !== 0xffff).length
        const line = `#${rm.id} ${rm.title === 0 ? rm.name : '预设' + rm.title}  ${MODE_NAMES[rm.mode] || rm.mode}  地图 ${rm.map}  ${n}/8  房主位 ${rm.host}${rm.hasPassword ? '  🔒' : ''}`
        row(r, hit, `pvp:room:${i}`, PANEL_X + 12, y, 420, 18, line, st.pvpRoomSelected === i, 'info', 10)
        y += 20
      }
      y += 4
      const rs = st.pvpRoomState
      if (rs) text(r, `房间 #${rs.id}  状态 ${rs.state === 2 ? '战斗中' : '等待'}  地图 ${rs.map}  ${MODE_NAMES[rs.mode] || rs.mode}  房主位 ${rs.host}`, PANEL_X + 12, y, 'title', 11)
      else text(r, '房间状态：无（0:42）', PANEL_X + 12, y, 'dim', 11)
      y += 16
      if (st.pvpSeats) {
        text(r, `座位（0:43 模式 ${st.pvpSeats.mode}）：` + st.pvpSeats.seats.map(s => `[${s.seat}]${s.team <= 2 ? '队' + s.team : '-'}/${s.actor === 0xffff ? '空' : s.actor}${st.pvpReady[s.seat] ? '✓' : ''}`).join(' '), PANEL_X + 12, y, 'info', 10)
        y += 16
      } else { text(r, '座位：无（0:43）', PANEL_X + 12, y, 'dim', 11); y += 16 }
      if (st.pvpStart) text(r, `开战（0:45）：地图 ${st.pvpStart.map} 模式 ${st.pvpStart.mode}`, PANEL_X + 12, y, 'gold', 11)
      if (st.pvpDeath) text(r, `阵亡（0:46）：座位 ${st.pvpDeath.seat} 击杀者座位 ${st.pvpDeath.killerSeat}`, PANEL_X + 280, y - 16, 'info', 11)
      y += 16
      const rec = st.pvpRecord
      if (rec) text(r, `战绩（0:48）：${rec.wins} 胜 ${rec.losses} 负  经验 ${rec.exp} 段位 ${rec.grade}（${rec.lower}..${rec.upper}）`, PANEL_X + 12, y, 'info', 10)
      const res = st.pvpResult
      if (res) text(r, `结算（0:47）：胜者座位 ${res.winnerSeat}  胜点 +${res.winPoint}  段位 ${res.grade}  经验 ${res.expDelta >= 0 ? '+' : ''}${res.expDelta}${res.draw ? '  平局' : ''}`, PANEL_X + 12, y + 16, 'gold', 10)
      const btnY = PANEL_Y + PANEL_H - 56
      autoButtons(r, hit, PANEL_X + 12, btnY - 28, 560, [['pvp:ready', '准备'], ['pvp:unready', '取消准备'], ['pvp:mode', '改模式'], ['pvp:map', '改地图'], ['pvp:seat', '座位状态'], ['pvp:die', '上报阵亡']])
      autoButtons(r, hit, PANEL_X + 12, btnY - 4, 560, [['pvp:report', '上报成绩(1:61)'], ['pvp:timeout', '超时(1:59)'], ['pvp:confirm', '确认结算(1:60)']])
      if (st.pvpReply) text(r, st.pvpReply, PANEL_X + 12, PANEL_Y + PANEL_H - 24, 'info', 11)
      break
    }

    case 'friends': {
      let y = bodyY
      autoButtons(r, hit, PANEL_X + 12, y, 560, [
        ['friends:add', '添加好友(63)'], ['friends:remove', '删除选中/输入(64)'], ['friends:black_list', '拉取黑名单(130)'], ['friends:black_add', '加入黑名单(128)'], ['friends:black_remove', '移出黑名单(129)'],
      ])
      y += 24
      text(r, `好友列表（0:56）：${st.friends.length}`, PANEL_X + 12, y, 'title', 11)
      y += 16
      for (let i = 0; i < Math.min(st.friends.length, 6); i++) {
        const f = st.friends[i]
        const line = `${f.name}  Lv.${f.level}  ${f.online ? '在线' : '离线'}  频道 ${f.channel === 255 ? '—' : f.channel}${f.blocksMe ? '  ⛔拉黑我' : ''}`
        row(r, hit, `friends:friend:${i}`, PANEL_X + 12, y, 280, 18, line, st.friendSelected === i, f.online ? 'info' : 'dim', 10)
        y += 20
      }
      if (st.friends.length === 0) { text(r, '（空：进游戏时服务端推送 0:56）', PANEL_X + 20, y, 'dim', 10); y += 18 }
      const rightY = bodyY + 24
      text(r, `黑名单（1:130）：${st.blacklist.length}`, PANEL_X + 300, rightY, 'title', 11)
      let by = rightY + 16
      for (let i = 0; i < Math.min(st.blacklist.length, 6); i++) {
        const b = st.blacklist[i]
        row(r, hit, `friends:black:${i}`, PANEL_X + 300, by, 260, 18, `${b.name}  ${1900 + b.year}-${b.month + 1}-${b.day}`, st.blacklistSelected === i, 'info', 10)
        by += 20
      }
      if (st.blacklist.length === 0) { text(r, '（空）', PANEL_X + 306, by, 'dim', 10); by += 18 }
      let ey = Math.max(y, by) + 4
      autoButtons(r, hit, PANEL_X + 12, ey, 560, [['friends:emotion', '表情(273)'], ['friends:mentor_list', '师徒列表(82)'], ['friends:mentor_invite', '师徒申请(79)'], ['friends:mentor_secede', '解除师徒(81)']])
      ey += 24
      if (st.mentorInvite) {
        text(r, `师徒邀请：${st.mentorInvite.name}（Lv.${st.mentorInvite.level}）`, PANEL_X + 12, ey, 'gold', 11)
        autoButtons(r, hit, PANEL_X + 260, ey - 3, 300, [['friends:mentor_accept', '接受'], ['friends:mentor_reject', '拒绝']])
        ey += 22
      }
      const ml = st.mentorList
      if (ml) {
        const nm = (e: { name: string; level: number; channel: number } | null) => e ? `${e.name} Lv.${e.level}${e.channel === 255 ? '(离线)' : ''}` : '无'
        text(r, `师父：${nm(ml.master)}  徒弟(${ml.students.length})：${ml.students.map(nm).join('、') || '无'}`, PANEL_X + 12, ey, 'info', 10)
        ey += 18
      }
      if (st.lines.length) {
        text(r, clipText(r, st.lines[st.lines.length - 1].text, 560), PANEL_X + 12, PANEL_Y + PANEL_H - 24, st.lines[st.lines.length - 1].tone === 'err' ? 'err' : 'info', 11)
      }
      break
    }

    case 'store': {
      let y = bodyY
      autoButtons(r, hit, PANEL_X + 12, y, 560, [['store:browse', '浏览摊位(86)'], ['store:exit', '离开摊位(87)'], ['store:create', '开始摆摊(88)'], ['store:remove', '收摊(89)']])
      y += 24
      const br = st.storeBrowse
      if (br && br.ok) {
        text(r, `摊位（店主 actor ${br.sellerActor}）：${br.listings.length} 件`, PANEL_X + 12, y, 'title', 11)
        y += 16
        for (let i = 0; i < Math.min(br.listings.length, 8); i++) {
          const l = br.listings[i]
          const line = `格${l.slot}  物品${l.itemId}×${l.count}  单价${l.price}  耐久${l.durability} +${l.upgrade}`
          row(r, hit, `store:row:${i}`, PANEL_X + 12, y, 320, 18, line, st.storeSelected === i, 'info', 10)
          y += 20
        }
        autoButtons(r, hit, PANEL_X + 340, y - 40, 240, [['store:buy', '购买选中(85)'], ['store:remove', '收我的摊(89)']])
      } else if (br && !br.ok) {
        text(r, `浏览失败（错误码 ${br.error}：摊位失效/不存在）`, PANEL_X + 12, y, 'err', 11)
        y += 18
      } else {
        text(r, '点击「浏览摊位」输入店主 actor（城镇同区域可见 0:81 摊位标题）', PANEL_X + 12, y, 'dim', 11)
        y += 18
      }
      if (st.storeTitles.size) {
        const titles = Array.from(st.storeTitles.entries()).slice(0, 5).map(([a, t]) => `${a}:${t}`).join('  ')
        text(r, `同区域摊位：${clipText(r, titles, 560)}`, PANEL_X + 12, y, 'dim', 10)
        y += 16
      }
      // 摆摊草稿
      text(r, `摆摊草稿${st.storeSetup ? '（摆摊设置中）' : ''}：${st.storeDraft.length} 件`, PANEL_X + 12, y, 'title', 11)
      y += 16
      const bag = env.bag().slice(0, 5)
      let bx = PANEL_X + 12
      for (let i = 0; i < bag.length; i++) {
        const b = bag[i]
        row(r, hit, `store:bag:${i}`, bx, y, 104, 18, `槽${b.slot} 物${b.itemId}×${b.count}`, st.storeBagSelected === i, 'info', 10)
        bx += 108
      }
      autoButtons(r, hit, bx + 2, y, Math.max(0, PANEL_X + PANEL_W - 12 - bx - 2), [['store:add', '添加'], ['store:complete', '完成摆摊(90)']])
      y += 22
      for (let i = 0; i < Math.min(st.storeDraft.length, 6); i++) {
        const d = st.storeDraft[i]
        row(r, hit, `store:draft:${i}`, PANEL_X + 12, y, 300, 18, `摊位格${d.slot}  背包槽${d.bagSlot}  ×${d.count}  单价${d.price}`, st.storeDraftSelected === i, 'info', 10)
        if (st.storeDraftSelected === i) autoButtons(r, hit, PANEL_X + 320, y, 240, [['store:draft_remove', '移除草稿项']])
        y += 20
      }
      if (st.storeSold) text(r, `售出（0:82）：${st.storeSold.buyerName} 买了 ${st.storeSold.itemId} ×${st.storeSold.count}，得 ${st.storeSold.amount} 金币`, PANEL_X + 12, PANEL_Y + PANEL_H - 40, 'ok', 11)
      if (st.storeStock) text(r, `库存（0:83）：摊位格 ${st.storeStock.slot} 剩余 ${st.storeStock.left}`, PANEL_X + 360, PANEL_Y + PANEL_H - 40, 'info', 11)
      break
    }

    case 'itemlock': {
      let y = bodyY
      text(r, '物品锁：选中背包物品后上锁（1:286）；0:270 列表里选中后可解锁(1:287)/取消解锁(1:288)。', PANEL_X + 12, y, 'dim', 10)
      y += 18
      const bag = env.bag().slice(0, 8)
      let bx = PANEL_X + 12
      for (let i = 0; i < bag.length; i++) {
        const b = bag[i]
        row(r, hit, `lock:bag:${i}`, bx, y, 66, 18, `槽${b.slot} 物${b.itemId}`, st.lockBagSelected === i, 'info', 9)
        bx += 68
        if (i === 7) { bx = PANEL_X + 12; y += 20 }
      }
      y += 24
      autoButtons(r, hit, PANEL_X + 12, y, 560, [['lock:lock', '上锁选中背包物品'], ['lock:unlock', '解锁选中'], ['lock:cancel', '取消解锁选中']])
      y += 26
      text(r, `已锁定物品（0:270）：${st.itemLocks.length}`, PANEL_X + 12, y, 'title', 11)
      y += 16
      for (let i = 0; i < Math.min(st.itemLocks.length, 10); i++) {
        const l = st.itemLocks[i]
        row(r, hit, `lock:row:${i}`, PANEL_X + 12, y, 300, 18, `空间${l.space} 槽${l.slot} ${l.locked ? '已锁定' : '未锁'} 解锁剩余${l.unlockSeconds}s`, st.lockSelected === i, 'info', 10)
        y += 20
      }
      break
    }

    case 'expert': {
      let y = bodyY
      const info = st.expertInfo
      if (info) {
        text(r, `副职业 ${info.expertJob}（1..4）  分解机 Lv.${info.machineLevel}  耐久 ${info.endurance}  放弃次数 ${info.giveups}  配方数 ${info.recipes.length}`, PANEL_X + 12, y, 'title', 11)
      } else {
        text(r, '副职业信息未加载（0:219）：进游戏或学习配方后服务端推送。', PANEL_X + 12, y, 'dim', 11)
      }
      y += 20
      autoButtons(r, hit, PANEL_X + 12, y, 560, [['expert:repair', '修理分解机(255)'], ['expert:upgrade', '升级分解机(259)'], ['expert:giveup', '放弃副职业(258)']])
      y += 24
      autoButtons(r, hit, PANEL_X + 12, y, 560, [['expert:store_create', '开分解店(253)'], ['expert:enter_store', '进分解店(260)'], ['expert:store_close', '关分解店(261)']])
      y += 24
      const bag = env.bag().slice(0, 6)
      let bx = PANEL_X + 12
      for (let i = 0; i < bag.length; i++) {
        const b = bag[i]
        row(r, hit, `expert:bag:${i}`, bx, y, 92, 18, `槽${b.slot} 物${b.itemId}`, st.expertBagSelected === i, 'info', 9)
        bx += 96
      }
      y += 22
      autoButtons(r, hit, PANEL_X + 12, y, 560, [['expert:disjoint', '分解选中(254)'], ['expert:learn', '学配方(270)'], ['expert:compound', '制作(257)']])
      y += 24
      autoButtons(r, hit, PANEL_X + 12, y, 560, [['expert:enchant', '附魔(179，服务端未实现)']])
      y += 24
      const last = st.lines.slice(-4)
      for (const l of last) {
        text(r, clipText(r, l.text, 560), PANEL_X + 12, y, l.tone === 'err' ? 'err' : l.tone === 'ok' ? 'ok' : 'info', 10)
        y += 15
      }
      break
    }
  }

  // 通用日志尾行（除已显示日志的面板外）
  if (panel !== 'expert' && st.lines.length) {
    const last = st.lines[st.lines.length - 1]
    text(r, clipText(r, last.text, 560), PANEL_X + 12, PANEL_Y + PANEL_H - 10, last.tone === 'err' ? 'err' : 'dim', 9)
  }
  return hits
}
