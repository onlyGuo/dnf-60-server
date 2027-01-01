// @kind library
// @name fatigue
// @title 疲劳与虚弱
// @category 公共库
// @desc 疲劳 0:36、每日 06:00 重置（server.gameDay 与 ch.fatigueResetDay）、虚弱 0:33、选角按时间恢复（pvf.rules.staminaRecover）、城镇定时 +10%（0:4）、金币解除虚弱。虚弱包只在城镇下发（问题 #1）。

'use strict';

const P = require('proto');

/** 城镇虚弱恢复周期（C# EnsureWeaknessTimer 30 秒 +10%）。 */
const TICK_MS = 30000;
const TICK_GAIN = 10;

/**
 * 疲劳上限（ch.fatigueMax，缺省 pvf.rules.maxFatigue = 156）。
 * @param {Character} ch
 * @returns {number}
 */
function maxOf(ch) {
  return ch.fatigueMax > 0 ? ch.fatigueMax : pvf.rules.maxFatigue;
}

/**
 * 发送疲劳（cls=0 id=36，C# SendFatigueSync）：u16 已用 + u16 上限 + u16 0（累计/网吧） + u16 疲劳 buff。
 * @param {Session} s
 */
function sendFatigue(s) {
  const ch = s.ch;
  if (!ch) return;
  const max = maxOf(ch);
  s.notify(P.S2C.FATIGUE, writer().u16(Math.min(max, Math.max(0, ch.fatigueUsed))).u16(max).u16(0).u16(ch.fatigueBuff || 0));
}

/**
 * 每日 06:00（北京时间）疲劳重置：ch.fatigueResetDay 不等于今天的游戏日时清零已用疲劳。
 * 可通过 RemoteSession.post('fatigue', 'dailyReset', true) 在对方线程执行（server.minute 事件）。
 * @param {Session} s
 * @param {boolean} [push=false] 重置后是否推送 0:36
 * @returns {boolean} 是否发生了重置
 */
function dailyReset(s, push) {
  const ch = s && s.ch;
  if (!ch) return false;
  const today = server.gameDay();
  if (ch.fatigueResetDay === today) return false;
  ch.fatigueUsed = 0;
  ch.fatigueResetDay = today;
  if (push) sendFatigue(s);
  if (push) apEvent(s,'day');
  return true;
}

/**
 * 消耗疲劳（副本切房间等）。
 * @param {Session} s
 * @param {number} n
 * @returns {boolean} 不足时返回 false 且不扣
 */
function consume(s, n) {
  const ch = s.ch;
  const max = maxOf(ch);
  if (ch.fatigueUsed + n > max) return false;
  ch.fatigueUsed = ch.fatigueUsed + n;
  if (n > 0 && ch.fatigueUsed >= 156 && ch.fatigueUsed - n < 156) apEvent(s,22);
  sendFatigue(s);
  return true;
}

/**
 * 发送虚弱（cls=0 id=33，u8 0..100）。在副本中不下发（问题 #1：副本里不显示解除虚弱图标，C# 只在城镇同步）。
 * @param {Session} s
 * @param {boolean} [force=false] 强制下发（忽略副本判断）
 */
function sendStamina(s, force) {
  if (!s.ch) return;
  if (!force && P.inDungeon(s)) return;
  s.notify(P.S2C.STAMINA, writer().u8(Math.max(0, Math.min(100, s.ch.stamina))));
}

/**
 * 按离线时间恢复虚弱（C# 选角时 StaminaAndFatigue.RecoverStamina，规则见 pvf.rules.staminaRecover）。不发包。
 * @param {Character} ch
 * @returns {number} 恢复后的虚弱值
 */
function recoverByTime(ch) {
  const now = server.unix;
  const r = pvf.rules.staminaRecover(ch.stamina, ch.staminaUpdatedAt || 0, now);
  if (r.stamina !== ch.stamina) ch.stamina = r.stamina;
  if (r.ts !== ch.staminaUpdatedAt) ch.staminaUpdatedAt = r.ts;
  return ch.stamina;
}

/**
 * 设置虚弱值（副本放弃惩罚等），并在城镇中下发 0:33。
 * @param {Session} s
 * @param {number} value 0..100
 */
function setStamina(s, value) {
  s.ch.stamina = Math.max(0, Math.min(100, value));
  s.ch.staminaUpdatedAt = server.unix;
  sendStamina(s);
}

/**
 * 启动城镇虚弱恢复定时器（C# EnsureWeaknessTimer）：每 30 秒、不在副本且虚弱 < 100 时 +10%，推送 cls=0 id=4（u8 新值）。
 * 断线时定时器自动清理；重复调用会替换旧定时器。
 * @param {Session} s
 */
function startTownTicker(s) {
  if (s.data.staminaTimer) s.clearTimer(s.data.staminaTimer);
  s.data.staminaTimer = s.setInterval(() => {
    const ch = s.ch;
    if (!ch || P.inDungeon(s) || ch.stamina >= 100) return;
    const next = Math.min(100, ch.stamina + TICK_GAIN);
    ch.stamina = next;
    ch.staminaUpdatedAt = server.unix;
    s.notify(P.S2C.STAMINA_TICK, writer().u8(next));
  }, TICK_MS);
}

/**
 * 停止城镇虚弱恢复定时器（返回选角时）。
 * @param {Session} s
 */
function stopTownTicker(s) {
  if (s.data.staminaTimer) s.clearTimer(s.data.staminaTimer);
  s.data.staminaTimer = 0;
}

/**
 * 金币解除虚弱（C# HandleRecoverStamina，费用 pvf.towns.staminaRecoveryCost）。
 * @param {Session} s
 * @returns {{ok:boolean, error?:number, cost?:number, gold?:number}} error 1 已满/未选角，2 金币不足
 */
function recoverWithGold(s) {
  const ch = s.ch;
  if (!ch || ch.stamina >= 100) return { ok: false, error: 1 };
  const cost = pvf.towns.staminaRecoveryCost(ch.level, ch.stamina);
  if (ch.gold < cost) return { ok: false, error: 2 };
  ch.gold = ch.gold - cost;
  ch.stamina = 100;
  ch.staminaUpdatedAt = server.unix;
  return { ok: true, cost, gold: ch.gold };
}

module.exports = {
  TICK_MS, TICK_GAIN, maxOf, sendFatigue, dailyReset, consume, sendStamina, recoverByTime, setStamina,
  startTownTicker, stopTownTicker, recoverWithGold,
};


// A12 AP. All entry points run on the owning character session thread.
// Event adapters pass only committed game outcomes.
const AP_KEY = 'ap.a12.v1';
let apConfig;
function apRules() {
  if (apConfig) return apConfig;
  const toks = require('pvftext').tokenize((pvf.text('etc/chn_actionpointsystem.etc') || '').replace('[//action point list]', '[/action point list]'));
  function table(key, width, count) {
    const start = toks.indexOf('['+key+']'), end = toks.indexOf('[/'+key+']');
    if (start < 0 || end-start-1 !== width*count) throw Error('AP table '+key);
    const rows=[];
    for (let i=start+1; i<end; i+=width) rows.push(toks.slice(i,i+width));
    return rows;
  }
  const raw=table('action point list',15,119);
  const rules=raw.map((row,i)=>{
    const [id,group,action]=row.slice(0,3).map(Number);
    const points=row.slice(4,9).map(Number);
    const arg=String(row[9]).slice(1,-1),dow=String(row[10]).slice(1,-1);
    const lo=Number(row[11]),hi=Number(row[12]);
    if (id!==i+1 || !(group>=1 && group<=25) || !(action>=1 && action<=34) ||
        !points.every(p=>Number.isInteger(p)&&p>=0&&p<=10) || !Number.isInteger(lo) || !Number.isInteger(hi))
      throw Error('AP row '+id);
    return {id,group,action,points,arg,dow,lo,hi};
  });
  const boxes=table('action point today reward',5,4).map(r=>r.slice(1).map(Number));
  const medals=table('action point medal reward',4,3).map(r=>r.map(Number));
  if (JSON.stringify(boxes)!=='[[10,1000,2680773,1],[60,1000,2680774,1],[80,1000,2680775,1],[100,1000,2680776,1]]' ||
      JSON.stringify(medals)!=='[[80,89,2680770,1],[90,99,2680771,1],[100,1000,2680772,1]]' ||
      !boxes.concat(medals).every(r=>!!pvf.items.get(r[2]))) throw Error('AP reward definitions');
  apConfig={rules,boxes,medals};
  return apConfig;
}
function apNew(ch,day) {
  const dow=['SUN','MON','TUE','WED','THU','FRI','SAT'][(day+4)%7];
  const eligible={}, picked={};
  for (const r of apRules().rules) {
    if ((r.lo && ch.level<r.lo)||(r.hi && ch.level>r.hi)||(r.dow && r.dow!==dow)) continue;
    if (r.group===24 && [0,31,29,32,30][Number(ch.expertJob||0)]!==r.action) continue;
    if (!eligible[r.group]) eligible[r.group]=[];
    eligible[r.group].push(r);
  }
  for (const g of Object.keys(eligible)) {
    const options=eligible[g];
    // Stable per character and game day, even if the session reconnects.
    let seed=(Number(ch.id)*31+day*173+Number(g)*997)>>>0;
    seed=Math.imul(seed^(seed>>>16),0x45d9f3b)>>>0;
    const r=options[seed%options.length];
    picked[r.action]=r.id;
  }
  return {day,picked,hits:{},total:0,claimed:[],pending:[]};
}
function apCount(st,action,arg) {
  const id=st.picked[action];
  if (!id || st.total>=100) return false;
  const r=apRules().rules[id-1];
  if (!r || r.action!==action || (action===11 && String(arg)!==r.arg)) return false;
  const n=Number(st.hits[action]||0);
  if (!Number.isInteger(n) || n<0 || !r.points[n]) return false;
  st.total=Math.min(100, st.total+r.points[n]);
  st.hits[action]=n+1;
  return true;
}
const AP_LABELS={1:'登录',3:'心情',4:'袖珍罐',6:'NPC生产',7:'分解',8:'金牌',9:'拍卖上架',10:'组队通关',11:'赠礼',12:'强化',13:'加百利',14:'每日任务',15:'无复活通关',16:'S级',17:'王者',18:'个人战',19:'团队战',20:'擂台赛',21:'金牌装备',22:'疲劳156',24:'逆袭之谷',25:'南部溪谷',26:'无尽祭坛',27:'远古',28:'异界',29:'炼金',30:'控偶',32:'自用分解机',34:'副职业'};
function apLetterTitle(day) {
  return '今日挑战 '+new Date(day*86400000).toISOString().slice(0,10);
}
function apSummary(st,guide) {
  const rows=apRules().rules, left=[];
  let done=0;
  for(const key of Object.keys(st.picked)){
    const name=AP_LABELS[key], row=rows[st.picked[key]-1];
    if(!name || !row || row.action!==Number(key))continue;
    const points=row.points[st.hits[key]||0];
    if(!points){done++;continue;}
    let tag=name;
    if(key==='11'){
      const npc=pvf.npcs && pvf.npcs.get ? pvf.npcs.get(Number(row.arg)) : null;
      tag='赠礼'+(npc && npc.name ? String(npc.name).slice(0,8):'#'+row.arg);
    }
    left.push(tag+'+'+points);
  }
  const tier=apRules().boxes.find(r=>r[0]>st.total);
  const line=st.total>=100?'已满分，次日可获金牌。':
    '下档 '+tier[0]+' 点，还差 '+(tier[0]-st.total)+' 点。';
  const body=['活跃度 '+st.total+'/100  '+line,'10 / 60 / 80 / 100 点礼盒可在活跃度窗口或邮件领取一次。'];
  if(st.total<100){
    if(st.total>=80)body.push('普通通关额外 +5，今日还可计 '+Math.max(0,4-(st.catchUpClears||0))+' 次。');
    const labels=guide?left:left.slice(0,6);
    if(labels.length)body.push('可继续挑战（下次得分）');
    for(let i=0;i<labels.length;i+=3)body.push(labels.slice(i,i+3).join('  '));
  }
  body.push('本次快照，早上 6 点重置。');
  while(body.length>4 && util.gbk(body.join('\n')).length>445)body.splice(-2,1);
  return body.join('\n');
}
// One durable identity per character, game day and tier. Keep the pre-existing
// title format so manually requested, claimed and deleted letters still count.
function apInsert(ch,title,body,item,count) {
  const cid=ch.id,sender='活跃度';
  return db.tx(()=>{
    if(!db.queryOne('SELECT id FROM characters WHERE id=? AND deleted=0 FOR UPDATE',cid))throw Error('AP character unavailable');
    const old=db.queryOne('SELECT item_id,item_count FROM mails WHERE character_id=? AND sender_id=0 AND sender_name=? AND title=? LIMIT 1 FOR UPDATE',cid,sender,title);
    if(old){
      if(Number(old.item_id)!==item || Number(old.item_count)!==count)throw Error('AP reward identity mismatch');
      return false;
    }
    const n=db.exec('INSERT INTO mails (character_id,sender_id,sender_name,title,body,item_id,item_count) VALUES (?,0,?,?,?,?,?)',
      cid,sender,title,body,item,count);
    if(n!==1)throw Error('AP mail not confirmed');
    return true;
  });
}
function apQueue(st) {
  const queue=st.boxQueue||(st.boxQueue=[]);
  if(!Array.isArray(queue))throw Error('AP queue invalid');
  for(const r of apRules().boxes) {
    if(r[0]<=st.total && !st.claimed.includes(r[0]) && !queue.some(x=>x[0]===st.day&&x[1]===r[0]))queue.push([st.day,r[0]]);
  }
}
function apDeliver(s,st,allowMedals) {
  const rules=apRules(), ch=s.ch;
  let sent=false;
  for(let i=0;st.boxQueue.length && i<8;i++){
    const [day,points]=st.boxQueue[0],r=rules.boxes.find(x=>x[0]===points);
    if(!r || !Number.isInteger(day) || day<1 || day>st.day || (day===st.day&&points>st.total))throw Error('AP tier invalid');
    const body=day===st.day?apSummary(st,false):'补发前一游戏日已达到的活跃度礼盒，请领取附件。';
    sent=apInsert(ch,'礼盒 '+points+'点 AP-'+day,body,r[2],r[3])||sent;
    if(day===st.day && !st.claimed.includes(points))st.claimed.push(points);
    st.boxQueue.shift();ch.kv.set(AP_KEY,st);
  }
  if(allowMedals)for(let i=0;st.pending.length && i<4;i++){
    const [day,p]=st.pending[0],r=rules.medals.find(x=>p>=x[0]&&p<=x[1]);
    if(!r || !Number.isInteger(day) || day<1 || day>=st.day || !Number.isInteger(p) || p>100)throw Error('AP medal invalid');
    sent=apInsert(ch,'奖牌 AP-'+day,'上个游戏日获得 '+p+' 点活跃度，请领取奖牌。',r[2],r[3])||sent;
    st.pending.shift();ch.kv.set(AP_KEY,st);
  }
  return sent;
}
// Only create the day's briefing on a real mailbox request. Reuse the actual
// letter ID and the native attachment pickup path; never synthesize AP packets.
function apInbox(s) {
  if(!s || !s.ch)return null;
  try{
    if(apEvent(s,'inbox')===undefined)return null;
    const st=s.ch.kv.get(AP_KEY,null);
    if(!st || st.day!==Number(server.gameDay()))return null;
    const title=apLetterTitle(st.day),body=apSummary(st,true);
    if(!st.guideCreated){
      apInsert(s.ch,title,body,0,0);
      st.guideCreated=true;s.ch.kv.set(AP_KEY,st);
    }
    return {title,body};
  }catch(e){log.error('AP inbox unavailable',e);return null;}
}
function apEvent(s,actions,arg,ordinaryClear) {
  try {
    const ch=s && s.ch;
    if (!ch || !ch.id) return;
    const day=Number(server.gameDay());
    if (!Number.isInteger(day) || day<1) return;
    const saved=ch.kv.get(AP_KEY,null);
    let st=saved?JSON.parse(JSON.stringify(saved)):null;
    if (st && (!Number.isInteger(st.day)||st.day>day||!Number.isInteger(st.total)||st.total<0||st.total>100||
      !st.picked||!st.hits||!Array.isArray(st.claimed)||!Array.isArray(st.pending))) throw Error('AP invalid saved state');
    const fresh=!st || st.day!==day;
    if (fresh) {
      const old=st;
      st=apNew(ch,day);
      if (old) {
        apQueue(old);
        st.boxQueue=old.boxQueue;
        st.pending=old.pending;
        if (old.total>=80) st.pending.push([old.day,old.total]);
      }
    }
    const previous=st.total;
    let changed=fresh, sent=false;
    const cmd=typeof actions==='string' ? actions : '';
    const events=Array.isArray(actions)?actions.slice():[actions];
    if (cmd==='login' || cmd==='day' || fresh) events.push(1);
    if ((cmd==='login'||cmd==='day'||events.includes(14)||cmd==='job') && ch.expertJob>0) apCount(st,34);
    for (const action of events) if (Number.isInteger(action)) apCount(st,action,arg);
    // Optional catch-up. The clear that first reaches 80 is not eligible.
    const used=st.catchUpClears===undefined?0:st.catchUpClears;
    if (ordinaryClear===true && previous>=80 && previous<100 && st.total<100 &&
        Number.isInteger(used) && used>=0 && used<4) {
      st.catchUpClears=used+1;
      st.total=Math.min(100,st.total+5);
    }
    apQueue(st);
    if (changed || previous!==st.total || st.boxQueue.length)ch.kv.set(AP_KEY,st);
    if(st.boxQueue.length || st.pending.length)
      sent=apDeliver(s,st,['login','inbox'].includes(cmd));
    if(sent && cmd!=='inbox')require('mail').notifyNew(s);
    if(changed||sent||previous!==st.total||cmd==='login'||cmd==='day')apNativeSync(s);
    return st.total;
  } catch(e) {
    log.error('A12 AP event failed',e);
  }
}
function apClear(s,d,rank) {
  try {
    if (!d || !d.bossKilled || d.tutorial || d.apRecorded) return;
    d.apRecorded=true;
    const a=[];
    if (d.leaderSid || (d.followers && d.followers.length)) a.push(10);
    if (d.revivals===0) a.push(15);
    if (rank>=85) a.push(16);
    if (d.difficulty>=3) a.push(17);
    const def=pvf.dungeons.get(d.dungeonId);
    if (def && Number(d.dungeonId)===3503 && def.folderKey==='counterattackarea') a.push(24);
    if (d.secretOpened && d.secretPlan && [1002,1003].includes(d.secretPlan.npc)) a.push(13);
    if (def && Number(d.dungeonId)===100 && def.folderKey==='grimseeker') a.push(25);
    if (def && def.isAncient) a.push(27);
    if (def && def.dimensionGroup>0) a.push(28);
    // Only server-confirmed clears from the normal settlement handler qualify.
    const ordinary=!!(def && d.active && d.clearSent && !d.altar && !d.tower &&
      !def.isAltar && !def.isTower && !def.isEvent && !def.isAncient && !def.isHell &&
      !def.dimensionGroup && d.dungeonId>0 && d.dungeonId<10000 &&
      ![100,3503].includes(Number(d.dungeonId)));
    apEvent(s,a,undefined,ordinary);
  } catch(e) { log.error('A12 AP clear failed',e); }
}
function apSpecial(s,kind,id) {
  try {
    if (kind==='jar') {
      // A missing source cannot establish eligibility for the jar task.
      if (!Number.isSafeInteger(id) || id < 1) return;
      const found=[9,13,14,23,27].some(no=>{
        const shop=pvf.npcs.shop(no);return shop && Array.from(shop.items).includes(id);
      });
      if (found) apEvent(s,4);
    } else if (kind==='quest') {
      const q=pvf.quests.get(id);
      apEvent(s,q&&String(q.grade)==='[daily]'?14:'job');
    } else if (kind==='recipe') {
      const shop=pvf.npcs.shop(20);
      if (shop && Array.from(shop.items).includes(id)) apEvent(s,6);
    }
  } catch(e) { log.error('A12 AP special failed',e); }
}
module.exports.apEvent=apEvent;
module.exports.apClear=apClear;
module.exports.apSpecial=apSpecial;
module.exports.apInbox=apInbox;

// Only expose this character's own tasks. Claim the original AP mail attachment,
// never grant a second copy through a parallel reward path.
function currentBox(s,day,rule,lock){
  return db.queryOne("SELECT id,claimed,deleted FROM mails WHERE character_id=? AND sender_id=0 AND sender_name=? AND title=? AND item_id=? AND item_count=? LIMIT 1"+(lock?" FOR UPDATE":""),
    s.ch.id,'活跃度','礼盒 '+rule[0]+'点 AP-'+day,rule[2],rule[3]);
}
function claimAttachment(s,q){
  const st=s.ch.kv.get(AP_KEY,null);
  const r=apRules().boxes.find(x=>x[0]===q.tier);
  if(!st || !r || q.day!==st.day || st.day!==Number(server.gameDay()) || st.total<r[0])return {ok:false,message:'积分或日期已变化，请刷新。'};
  const I=require('inventory'),snap=I.snapshot(s),key='a12.ap.receipt',before=s.ch.kv.get(key,'');
  let result;
  try{
    db.tx(()=>{
      const row=currentBox(s,st.day,r,true);
      if(!row || Number(row.claimed) || Number(row.deleted))throw Error('gone');
      s.ch.kv.set(key,q.newTicket);
      result=require('mail').claim(s,Number(row.id));
      if(!result.ok)throw Error('claim');
      const check=db.queryOne('SELECT v FROM character_kv WHERE character_id=? AND k=?',s.ch.id,key);
      if(!check||JSON.parse(String(check.v))!==q.newTicket)throw Error('save');
      return true;
    });
  }catch(e){
    snap.restore();s.ch.kv.set(key,before);
    return {ok:false,message:result&&result.error===4?'背包已满，请腾出空格后再领。':'未能领取，请刷新核对邮箱和背包。'};
  }
  try{I.sendChanged(s,result.rows,false);require('mail').notifyNew(s);}catch(e){log.error('AP panel sync',e);}
  return {ok:true,message:q.tier+' 点礼盒已放入当前角色背包。'};
}


// A12 ch12 only. The original AP screen consumes one fixed-length table.
// No custom UI, client binaries or independently issued reward objects.
function apNativeFrame(st,rules,claimed) {
  if (!st || !Number.isInteger(st.total) || st.total<0 || st.total>100 ||
      claimed.length!==4 || !claimed.every(n=>n===0||n===1)) throw Error('invalid AP state');
  const rows=[];
  for(const key of Object.keys(st.picked)){
    const k=Number(key),id=st.picked[key],r=rules[id-1],done=Number(st.hits[key]||0);
    if(!Number.isInteger(id)||!r||r.id!==id||!Number.isInteger(k)||k!==r.action||k<1||k>34)
      throw Error('AP task mismatch');
    if(!AP_LABELS[k])continue;
    const max=r.points.filter(x=>x>0).length;
    if(!max||max>5||!Number.isInteger(done)||done<0||done>max||
       r.points.slice(0,max).some(x=>x<=0))throw Error('AP task shape');
    rows.push({id,k,max,done});
  }
  if(!rows.length||rows.length>300)throw Error('AP empty or over capacity');
  rows.sort((a,b)=>a.id-b.id);
  const w=writer().u32(0).u32(st.total).u8(0);
  for(const flag of claimed)w.u8(flag);
  for(const row of rows){
    w.u16(row.id).u32(row.k);
    for(let j=0;j<5;j++)w.i8(j>=row.max?0:j<row.done?1:-1);
  }
  w.zero((300-rows.length)*11);
  if(w.length()!==3313)throw Error('AP table size');
  return w;
}
function apNativeSync(s){
  try{
    if(!s||!(Number(s.channelId)>0)||!s.ch||!s.account||s.closed||s.data.inSelect)return;
    const st=s.ch.kv.get(AP_KEY,null);
    if(!st||st.day!==Number(server.gameDay()))return;
    const cfg=apRules(),ids=[];
    const flags=cfg.boxes.map(rule=>{
      const row=st.total>=rule[0]?currentBox(s,st.day,rule,false):null;
      if(row)ids.push(Number(row.id));
      return row&&Number(row.claimed)===1?1:0;
    });
    const frame=apNativeFrame(st,cfg.rules,flags);
    s.notify(292,frame);
    s.data.nativeAp={cid:s.ch.id,day:st.day,ids};
  }catch(e){log.error('A12 native AP state unavailable',e);}
}
function apNativeAfterMail(s,id){
  const last=s.data.nativeAp;
  if(last&&last.cid===s.ch.id&&last.ids.includes(Number(id)))apNativeSync(s);
}
function apNativeClaim(s,pkt){
  if(!(Number(s.channelId)>0)||!s.ch||!s.account||s.closed||s.data.inSelect||s.data.pstore||s.data.pstoreSetup||
     P.inDungeon(s)||server.sharedGet('trade.s.'+s.id,null))return false;
  const active=s.data.nativeAp;
  if(!active||active.cid!==s.ch.id||active.day!==Number(server.gameDay()))return false;
  const r=P.a12Decrypt(pkt);
  if((r.length()!==5&&r.length()!==16)||r.u8()!==0)return false;
  const index=r.u32();
  if(!Number.isInteger(index)||index<0||index>3)return false;
  const rule=apRules().boxes[index];
  const row=currentBox(s,active.day,rule,false);
  if(!row||!active.ids.includes(Number(row.id))||Number(row.claimed)||Number(row.deleted))return false;
  // One durable, transaction-checked attachment shared by native AP and mail.
  return claimAttachment(s,{tier:rule[0],day:active.day,newTicket:P.randomHex(16)}).ok===true;
}
module.exports.apNativeSync=apNativeSync;
module.exports.apNativeClaim=apNativeClaim;
module.exports.apNativeAfterMail=apNativeAfterMail;
