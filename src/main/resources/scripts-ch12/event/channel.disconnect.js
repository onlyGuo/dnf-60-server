// @kind event
// @name channel.disconnect
// @title 频道连接断开
// @category 系统
// @desc 断线：交易/决斗/好友下线通知（social.onLeaveGame）、离开队伍、关闭个人商店与分解店、通知同频道玩家离开（0:6）、吊销 GM 令牌。会话定时器由服务端自动清理，存档随后自动保存并卸载。

function handle(s) {
  hook('社交下线', () => require('social').onLeaveGame(s));
  hook('离开队伍', () => { if (s.ch) require('party').leave(s); });
  hook('关闭个人商店', () => require('privatestore').close(s));
  hook('关闭分解店', () => require('expert').closeStore(s));
  try {
    require('town').leave(s);
  } finally {
    require('gm').revokeAuth(s);
  }
}

/** 每个模块独立容错，保证断线流程完整执行。 */
function hook(name, fn) {
  try { fn(); } catch (e) { log.error('断线钩子出错 [' + name + ']', e); }
}