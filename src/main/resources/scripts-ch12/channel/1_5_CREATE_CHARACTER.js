// @kind protocol
// @scope channel
// @cls 1
// @id 5
// @name CREATE_CHARACTER
// @title 创建角色
// @category 角色
// @desc 请求：u8 职业 + u32 名字长度(1..29) + GBK 名字。校验职业（pvf.jobs）、名字（1..12 字、无空白/控制符/特殊符号）、重名、角色数上限（account.maxSlots）。按 C# 初始化：1 级、PVF 默认技能含后跳 169（问题 #6）、新手任务 1016（trigger 1）、复活币 10、疲劳上限 156、虚弱 100。成功回 1:5 {1} 并刷新 0:2 列表；失败 {0, 18} 重名 / {0, 2} 其他（A12）。

function handle(s, pkt) {
  const P = require('proto');
  if (!s.account) return;
  if (s.ch) {
    s.reply(require('proto').C2S.CREATE_CHARACTER, writer().u8(0).u8(2));
    return;
  }
  const r = pkt.remaining() >= 16 && pkt.remaining() % 16 === 0 ? P.a12Decrypt(pkt) : pkt;
  log.info("A12 CREATE_CHARACTER plain=" + r.hex());
  const job = r.u8();
  const name = P.readLenStr(r, 29);
  const fail = (code, why) => {
    log.warn('创建角色失败：' + why);
    s.reply(P.C2S.CREATE_CHARACTER, writer().u8(0).u8(code));
  };
  if (name === null) return fail(2, '名字长度非法');
  const nm = name.trim();
  if (!pvf.jobs.get(job)) return fail(2, '职业不存在 ' + job);
  if (nm.length < 1 || nm.length > 12 || /[\s\u0000-\u001f'"`\\%;<>?#]/.test(nm)) return fail(2, '名字不合法 ' + nm);
  if (db.nameExists(nm)) return fail(18, '重名 ' + nm);
  const list = db.characters(s.accountId);
  if (list.length >= (s.account.maxSlots || 8)) return fail(2, '角色数已满');
  let order = 0;
  for (const c of list) order = Math.max(order, Number(c.displayOrder) + 1);
  const now = server.unix;
  const spawn = pvf.towns.gateArea(1);
  const id = db.createCharacter(s.accountId, {
    name: nm, job, growType: 0, level: 1, exp: 0, gold: 0, sp: 0, slot: list.length, displayOrder: order,
    village: 1, area: spawn.area, posX: spawn.x, posY: spawn.y, direction: 5,
    fatigueUsed: 0, fatigueMax: pvf.rules.maxFatigue, fatigueResetDay: server.gameDay(),
    stamina: 100, staminaUpdatedAt: now, tutorialDone: 0,
  });
  // 用存档 API 写子表（与选角完全相同的模型），然后立即卸载
  const ch = s.selectCharacter(id);
  require('skills').grantDefaultSkills(ch);
  ch.quests.put([require('quests').TUTORIAL_QUEST], { state: require('quests').ACTIVE, progress: 1 });
  require('inventory').ensureCoins(ch);
  s.unselectCharacter();
  log.info('创建角色', nm, 'id=' + id, '职业', P.JOB_NAMES[job] || job);
  s.reply(P.C2S.CREATE_CHARACTER, writer().u8(1));
  require('charlist').send(s, 2);
}
