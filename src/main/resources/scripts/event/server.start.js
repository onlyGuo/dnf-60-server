// @kind event
// @name server.start
// @title 服务端启动
// @category 系统
// @desc 服务端启动完成后执行一次：输出环境信息，并做脚本 API 自检。

function handle(s) {
  try {
    require('trade').recoverEscrow(null);
  } catch (e) {
    log.error('交易托管恢复出错', e);
  }
  const cfg = server.config;
  log.info('脚本引擎已启动，服务器', cfg.serverName, '频道数', cfg.channels.length, '运行中', cfg.channels.filter(c => c.running).length, '对外地址', cfg.publicHostValue, '→', cfg.publicIp);

  // 自检：读写器往返
  const w = writer().u8(1).u16(0x1234).u32(0xDEADBEEF).fixedStr('测试', 8).lenStr('GBK字符串');
  const r = reader(w);
  const ok = r.u8() === 1 && r.u16() === 0x1234 && r.u32() === 0xDEADBEEF && r.fixedStr(8) === '测试' && r.lenStr() === 'GBK字符串';
  if (!ok) log.error('PacketReader/PacketWriter 自检失败');

  // 自检：PVF 读取
  if (pvf.loaded) {
    const chr = pvf.script('character/swordman/swordman.chr');
    log.info('PVF 自检：鬼剑士移动速度', chr ? chr.num('[move speed]', -1) : '未找到', '静态目录', pvf.catalogNames.join(','));
  }

  // 自检：数据库
  const row = db.queryOne('SELECT COUNT(*) AS n FROM accounts');
  log.info('账号总数', row.n, '游戏日', server.gameDay());
}
