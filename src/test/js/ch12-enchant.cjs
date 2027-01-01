'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
// Synthetic recipes only. No external PVF or live data needed.
const db={compound:[-2,100,0,0,-1,100,0,1,0,100,2,3,1,70,3,4,2,50,5,6]};
const e=[1,2,3,4,5,1].map((lv,i)=>[i,7000+i,8100+i,lv,[3,8100+i,1,8200,3,8300,5,1,9000+i,1,1,191,1,2],[9100,3],8100+i]);
const bounds=[224,449,674,899,1124,1349,1574,1799,2054];
const meta=['[expertness exp]',...bounds.flatMap(n=>[String(n),'0','<entry>']),'[/expertness exp]',
 '[compound rate]',...db.compound.map(String),'[/compound rate]','[items]',...e.flatMap(r=>r.slice(0,4).map(String)),'[/items]'];
const toks=new Map();
for(const [idx,id,ref,lv,data,bead,card] of e){
 toks.set(id,['[stackable type]','`[recipe]`','[int data]',...data.map(String),'[/int data]','[bead item]',...bead.map(String),'[/bead item]']);
 if(card)toks.set(data[2*data[0]+2],['[monster card id]',String(card)]);
}
let rng=()=>0;
const writer=()=>({raw:[],u8(n){this.raw.push(n);return this},u16(n){return this.u8(n&255).u8(n>>>8)},u32(n){return this.u16(n&65535).u16(n>>>16)}});
const libs={proto:{inDungeon:s=>s.dungeon,a12Decrypt:p=>p},pvftext:{tokens:path=>meta,itemTokens:i=>toks.get(i)||[]},
 skills:{sendSkillList(){}},quests:{sendQuestList(){}},charlist:{send(){}},compound:{recipe:()=>null}};
const pvf={items:{get:i=>({isEquipment:()=>false,stackLimit:10000,slotStart:41,slotEnd:72})}};
function script(path,handler=false){
 const ctx={require:k=>libs[k],pvf,module:{exports:{}},server:{unix:100},writer,Math:Object.assign(Object.create(Math),{random:()=>rng()})};
 vm.runInNewContext(fs.readFileSync(__dirname+'/../../main/resources/scripts-ch12/'+path,'utf8'),ctx,{filename:path});
 return handler?ctx.handle:ctx.module.exports;
}
const I=libs.inventory=script('lib/inventory.js'), ex=libs.expert=script('lib/expert.js');
const L=script('channel/1_270_LEARN_EXPERT_RECIPE.js',true),P=script('channel/1_257_COMPOUND_ITEM_BY_EXPERT_JOB.js',true),A=script('channel/1_179_TRY_ENCHANT.js',true);
I.sendChanged=()=>{};
function reader(seq){
 const b=Buffer.from(seq);let p=0;
 return {remaining:()=>b.length-p,u8(){return b.readUInt8(p++)},u16(){p+=2;return b.readUInt16LE(p-2)},u32(){p+=4;return b.readUInt32LE(p-4)}};
}
function session(r,count=1,xp=0){
 const map=new Map(),kv=new Map(),s={closed:false,packets:[],reply(i,w){s.packets.push([i,w.raw])},notify(i,w){s.packets.push([i,w.raw])}};
 const bag={list:()=>[...map.values()],where:k=>bag.list().filter(x=>x.space===k),get:(x,y)=>map.get(x+':'+y),has:(x,y)=>map.has(x+':'+y),
 put([space,slot],obj){const o={space,slot,...obj};map.set(space+':'+slot,o);return o},remove:(x,y)=>map.delete(x+':'+y)};
 const lev=bounds.findIndex(n=>n>=xp)+1;
 const ch=s.ch={id:32,expertJob:1,expertLevel:lev,expertExp:xp,gold:789,items:bag,kv,
 skills:{row:{slot:7,level:lev},get(t,i){return t===0&&i===191?this.row:null},put(k,obj){this.row={...obj}}}};
 bag.put([0,41],{itemId:r[1],count:1});
 const d=r[4];for(let j=0;j<d[0];j++)bag.put([0,105+j],{itemId:d[1+j*2],count:d[2+j*2]*count});
 return s;
}
const snapshot=s=>JSON.stringify([s.ch.items.list().map(x=>[x.slot,x.itemId,x.count,x.locked||0,x.expireAt||0]).sort(),s.ch.gold,s.ch.expertLevel,s.ch.expertExp,s.ch.skills.row,[...s.ch.kv]]);
function learned(r,count=1,xp=0){const s=session(r,count,xp);assert.ok(ex.learn(s,r[1],41).ok,'learn '+r[1]);return s}
function deny(s,fn){const old=snapshot(s);assert.equal(fn().ok,false);assert.equal(snapshot(s),old)}
assert.equal(e.length,6);
for(const r of e){
 const lv=r[3],xp=lv===1?0:bounds[lv-2]+1;
 const s=learned(r,1,xp);
 const prod=r[4][r[4][0]*2+2];
 assert.equal(s.ch.items.get(0,41),undefined);
 const out=ex.produce(s,r[1],1);
 assert.equal(out.ok,true,'produce '+r[1]);assert.equal(out.successes,1);assert.equal(out.failures,0);
 assert.equal(out.delivered[0].itemId,prod);assert.equal(out.delivered[0].count,1);
 assert.equal(s.ch.expertExp,xp+2);assert.equal(s.ch.gold,789);assert.equal(s.ch.items.list().length,1);
 deny(s,()=>ex.produce(s,r[1],1));
}
console.log('6 synthetic recipes learned and crafted, exact ingredient debit, no duplicate output');
const r=e[5],r2=e.find(x=>x[3]===2),r3=e.find(x=>x[3]===3),r4=e.find(x=>x[3]===4);
for (const [rec,chance] of [[r2,.70],[r3,.50]]) {
 for (const roll of [chance-.001,chance]){
  const s=learned(rec);rng=()=>roll;
  const out=ex.produce(s,rec[1],1);assert.equal(out.ok,true);assert.equal(out.failures,+(roll>=chance));
  assert.equal(s.ch.items.list().length,+(roll<chance));assert.equal(s.ch.expertExp===0,roll>=chance);
 }
}
rng=()=>0;
for(const mod of [s=>s.closed=true,s=>s.dungeon=true,s=>s.ch.expertJob=0,s=>s.ch.skills.row=null,s=>s.ch.items.get(0,41).locked=1,s=>s.ch.items.get(0,41).expireAt=10]){
 const s=session(r);mod(s);deny(s,()=>ex.learn(s,r[1],41));
}
{
 const s=session(r4);deny(s,()=>ex.learn(s,r4[1],41));
 const t=learned(r);t.ch.items.put([0,41],{itemId:r[1],count:1});deny(t,()=>ex.learn(t,r[1],41));
 const u=session(r);deny(u,()=>ex.produce(u,r[1],1));
}
for(const mod of [s=>s.ch.items.get(0,105).locked=1,s=>s.ch.items.get(0,105).expireAt=1,s=>s.ch.items.get(0,106).count--,
 s=>s.ch.skills.row=null,s=>s.dungeon=true,s=>s.closed=true,s=>s.ch.expertJob=2,s=>{for(let n=3;n<=72;n++)s.ch.items.put([0,n],{itemId:999,count:1})}]){
 const s=learned(r);mod(s);deny(s,()=>ex.produce(s,r[1],1));
}
for(const method of ['takeFrom','storeTracked','canStore']){
 const s=learned(r);const old=I[method];I[method]=(...args)=>{old(...args);throw Error('synthetic failure')};
 deny(s,()=>ex.produce(s,r[1],1));I[method]=old;
}
{
 const s=learned(r);const old=I.storeTracked;I.storeTracked=(...args)=>{const result=old(...args);s.closed=true;return result};
 deny(s,()=>ex.produce(s,r[1],1));I.storeTracked=old;
 const t=learned(r,1,224);assert.ok(ex.produce(t,r[1],1).ok);assert.equal(t.ch.expertLevel,2);assert.equal(t.ch.skills.row.level,2);assert.equal(t.ch.skills.row.slot,7);
 const u=learned(r,1,2054);assert.ok(ex.produce(u,r[1],1).ok);assert.equal(u.ch.expertExp,2054);
}
console.log('OK chance boundaries, locks, job/skill, level-up, XP cap, full bag, read/write exceptions, disconnect rollback');
{
 const s=session(r,2);
 L(s,reader(writer().u32(r[1]).u16(41).raw));assert.deepEqual(s.packets[0],[270,[1,41,0]]);
 assert.deepEqual(s.packets[1],[219,writer().u8(0).u8(1).u8(1).u32(r[1]).raw]);
 const old=snapshot(s);P(s,reader(writer().u32(r[1]).u8(0).raw));assert.deepEqual(s.packets.at(-1),[257,[0,21]]);assert.equal(snapshot(s),old);
 P(s,reader(writer().u32(r[1]).u8(2).raw));
 assert.deepEqual(s.packets.at(-2),[257,writer().u8(1).u8(1).u32(9005).u32(1).u32(2).u32(0).u8(3).u8(0).u16(105).u32(2).u8(0).u16(106).u32(6).u8(0).u16(107).u32(10).u8(0).raw]);
 s.packets=[];const after=snapshot(s);
 for(const q of [[2],[2,...Array(15).fill(0)]])A(s,reader(q));
 assert.equal(s.packets.length,0);
 for(const q of [[],[2,1],[2,...Array(14).fill(0),1],[1],[0]]){A(s,reader(q));assert.deepEqual(s.packets.at(-1),[179,[0,17]])}
 assert.equal(snapshot(s),after);
}
console.log('OK 270/219/257 byte sequences, 179 cancel silent, unsupported modes fail without mutation');
{
 const x=learned(r2,2);
 let rolls=[.7,.69,0];rng=()=>rolls.shift();
 const y=ex.produce(x,r2[1],2);
 assert.equal(y.successes,1);assert.equal(y.failures,1);assert.equal(x.ch.expertExp,3);
 const a=learned(r);rng=()=>0;
 a.ch.items.get(0,106).count=1;a.ch.items.put([0,110],{itemId:r[4][3],count:2});
 assert.equal(ex.produce(a,r[1],1).consumed.length,4);
 const bad=learned(r),padded=writer().u32(r[1]).u8(1).raw.concat(Array(10).fill(0),1);
 const before=snapshot(bad);P(bad,reader(padded));assert.equal(snapshot(bad),before);
}
console.log('OK mixed success and failure, split stacks, padding rejection');
