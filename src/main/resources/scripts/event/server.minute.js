// @kind event
// @name server.minute
// @title 每分钟任务
// @category 系统
// @desc 每分钟：拍卖行到期结算（auction.settle）；向在线角色投递时限物品清理（inventory.purgeExpired）；游戏日（北京时间 06:00）变化时投递 fatigue.dailyReset（在各自线程重置已用疲劳并推送 0:36）。

function handle(s) {
  try {
    require('auction').settle(null);
  } catch (e) {
    log.error('拍卖结算出错', e);
  }
  const peers = server.sessions();
  for (const peer of peers) peer.post('inventory', 'purgeExpiredAndSync');

  const today = server.gameDay();
  const last = server.sharedGet('fatigue.lastDay', null);
  if (last === today) return;
  server.sharedSet('fatigue.lastDay', today);
  if (last === null) return; // 服务端刚启动：选角时会自行检查
  for (const peer of peers) peer.post('fatigue', 'dailyReset', true);
  log.info('每日疲劳重置，游戏日', today, '在线', peers.length);
}