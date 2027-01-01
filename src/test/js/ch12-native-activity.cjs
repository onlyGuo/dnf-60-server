'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=p=>fs.readFileSync(__dirname+'/../../main/resources/scripts-ch12/'+p,'utf8');
const actual=Array.from({length:119},(_,i)=>{
  const n=i+1,kind=n>34?5:n;
  const pts=kind===13?[4,2,1,0,0]:[1,0,0,0,0];
  return [n,kind===24?22:kind===22?21:kind>25?5:kind,kind,1,...pts,'``',kind===24?'`SUN`':'``',0,0];
});

const table=(k,a)=>['['+k+']',...a.map(x=>x.join(' ')),'[/'+k+']'].join('\n');
const rules=[table('action point list',actual.map(r=>[...r,'`name`','`note`'])),
  table('action point today reward',[10,60,80,100].map((p,i)=>[i+1,p,1000,2680773+i,1])),
  table('action point medal reward',[[80,89,2680770,1],[90,99,2680771,1],[100,1000,2680772,1]])].join('\n');
const pvf={text:()=>rules.replace('[/action point list]','[//action point list]'),items:{get:()=>({})}};
let day=21003,full=false,trade=false,award=0,id=0,notified,replied,committed,missed=false;
const server={gameDay:()=>day,sharedGet:()=>trade};
const inbox=new Map();
const chan=11; const s={channelId:chan,ch:{id:1,level:60,kv:new Map()},account:{},data:{},
 notify(n,w){assert.equal(n,292);notified=Buffer.from(w.b)},reply(n,w){replied=[n,...w.b]}};
const writer=()=>({b:[],u8(n){this.b.push(n&255);return this},i8(n){return this.u8(n)},u16(n){return this.u8(n).u8(n>>>8)},u32(n){return this.u16(n).u16(n>>>16)},zero(n){this.b.push(...Array(n).fill(0));return this},length(){return this.b.length}});
const db={tx(fn){const back=structuredClone(inbox);try{return fn()}catch(e){inbox.clear();for(const [k,v]of back)inbox.set(k,v);throw e}},
 queryOne(sql,cid,sender,title,item,count){
   if(sql.includes('FROM character_kv'))return missed?null:{v:JSON.stringify(s.ch.kv.get(sender))};
   if(sql.includes('FROM characters'))return {id:cid};
   const m=inbox.get(cid+title);return m&&(!item||m.item_id===item&&m.item_count===count)?m:null
 },
 exec(sql,cid,sender,title,body,item,count){assert(!inbox.has(cid+title));inbox.set(cid+title,{id:++id,item_id:item,item_count:count,claimed:0,deleted:0});return 1}};
const libs={proto:{inDungeon:s=>s.data.inDungeon,randomHex:()=>'test'+(++id),a12Decrypt:x=>x},
 inventory:{snapshot(){const a=award;return{restore(){award=a}}},sendChanged(){}},
 mail:{claim(s,id){const m=[...inbox.values()].find(x=>x.id===id);if(!m||m.claimed||full)return {ok:false,error:4};
 m.claimed=1;award++;return {ok:true,rows:[]}},notifyNew(){}}};
function load(p){
 const c={module:{exports:{}},require:k=>libs[k],log:{error(k,e){throw e}},server,pvf,db,writer,util:{gbk:s=>Buffer.from(s)}};
 vm.runInNewContext(read(p),c);return c
}
libs.pvftext=load('lib/pvftext.js').module.exports;
const ctx=load('lib/fatigue.js'),ap=libs.fatigue=ctx.module.exports,claim=load('channel/1_318_AP_CLAIM.js').handle,mail=load('channel/1_98_MAILBOX_EXTRACT_ITEM.js').handle;
function attempt(index,expected,len=16,type=0){
 server.now=(server.now||0)+400;replied=null;claim(s,{length:()=>len,u8:()=>type,u32:()=>index});assert.deepEqual(replied,[318,+expected]);
}
const key='ap.a12.v1',get=()=>s.ch.kv.get(key);
let cases=0;
for(const level of [1,5,15,30,50,60])for(const expertJob of [0,1,2,3,4])for(let d=0;d<7;d++)for(let cid=1;cid<=8;cid++){
 s.ch={id:cid,level,expertJob,kv:new Map()};day=21000+d;
 notified=null;ap.apEvent(s,'login');
 assert.equal(notified.length,3313);assert.equal(notified.readUInt32LE(4),get().total);
 let found=0;
 for(let i=13;i<3313;i+=11){
 const row=notified.readUInt16LE(i);if(!row){assert(notified.subarray(i).every(n=>n===0));break;}
 const action=notified.readUInt32LE(i+2);assert.equal(get().picked[action],row);
 for(let j=0;j<5;j++)assert.equal(notified.readInt8(i+6+j),+actual[row-1][4+j]===0?0:j<(get().hits[action]||0)?1:-1);
 found++;
 }
 assert(found>0);cases++;
}
s.channelId=0;notified=null;ap.apEvent(s,'login');assert.equal(notified,null);replied=null;claim(s,{});assert.equal(replied,null);
s.channelId=chan;s.ch.id=99;s.ch.kv.clear();ap.apEvent(s,'login');attempt(0,false);
get().total=100;ap.apEvent(s,'login');assert.equal(inbox.size,4);
attempt(4,false);attempt(0,false,4);attempt(0,false,16,1);attempt(0,false,8);
full=true;attempt(0,false);full=false;trade=true;attempt(0,false);trade=false;
s.data.inDungeon=true;attempt(0,false);s.data.inDungeon=false;
s.ch.id=100;attempt(0,false);s.channelId=0;notified=null;ap.apEvent(s,'login');assert.equal(notified,null);replied=null;claim(s,{});assert.equal(replied,null);
s.channelId=chan;s.ch.id=99;day++;attempt(0,false);day--;
missed=true;attempt(0,false);missed=false;assert.equal(award,0);
for(const i of [0,1,2]){attempt(i,true,i===0?5:16);assert.equal(notified[9+i],1);attempt(i,false);}
for(const ch of [11,12,21,31]){
 s.channelId=ch;s.data={};notified=null;ap.apEvent(s,'login');
 assert.deepEqual([...notified.slice(9,13)],[1,1,1,0]);attempt(0,false);assert.equal(award,3);
}
s.channelId=chan;ap.apEvent(s,'login');
const last=[...inbox.values()][3];mail(s,{u32:()=>last.id});assert.equal(notified[12],1);attempt(3,false);assert.equal(award,4);
attempt(0,false);
assert.equal(award,4);console.log('PASS',chan,cases,'PVF login frames, 4 tiers, invalid input, closed contexts, duplicates, full bag, cross-day, stale session, receipt rollback, mailbox sync');

// Jar credit requires a confirmed source from an eligible NPC.
s.ch={id:202,level:60,kv:new Map()};s.data={};ap.apEvent(s,'login');
const start=get().total;
ap.apSpecial(s,'jar',undefined);
assert.equal(get().total,start);
pvf.npcs={shop:no=>no===9?{items:[7125]}:null};
ap.apSpecial(s,'jar',7010);
assert.equal(get().total,start);
ap.apSpecial(s,'jar',7125);
assert.equal(get().total,start+1);
