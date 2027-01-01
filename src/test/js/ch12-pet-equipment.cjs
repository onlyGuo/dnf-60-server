// Run with Node.js, without a client, a PVF file or a database.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.join(__dirname, '../../main/resources/scripts-ch12');
const modules = {
  proto: {
    S2C: {ITEM_LIST:13,UPDATE_ITEM_LIST:14,ITEM_LOCK_LIST:270,ACCEPTABLE_QUEST_LIST:21},
    C2S: {FINISH_QUEST:36}, GRADE_SEEDS: [50,250,550,850,999],
    a12Decrypt: p=>p, inDungeon:s=>!!s.data.inDungeon
  }
};
function lookup(name) {
  if (!modules[name]) modules[name] = load('lib/'+name+'.js');
  return modules[name];
}
function load(file) {
  const env = {module:{exports:{}}, require:lookup, pvf, writer, server:{unix:100}, log:{info(){},error:assert.fail}};
  vm.runInNewContext(fs.readFileSync(path.join(root,file),'utf8'),env,{filename:file});
  return env.handle || env.module.exports;
}
function writer() {
  const bytes = [];
  const w = {toBytes:()=>Buffer.from(bytes)};
  for (const n of [1,2,4]) w['u'+(8*n)] = v=>{
    for(let i=0;i<n;i++) bytes.push((v >>> (8*i)) & 255);
    return w;
  };
  return w;
}
function reader(b) {
  let i=0;
  return {u8:()=>b[i++],u16:()=>b.readUInt16LE((i+=2)-2),u32:()=>b.readUInt32LE((i+=4)-4),
    length:()=>b.length,bytes:n=>{i+=n;}};
}

// Small catalog fixture for the three quest rewards and two delivery materials.
const wear = new Map([[63519,20],[63520,20],[64013,21]]);
const pvf = {
  items:{get(id){
    const pet=wear.has(id);
    return {category:pet?'artifact':'other',isEquipment:()=>pet||id===12806,
      space:pet?7:0,spaceSlotStart:140,spaceSlotEnd:188,wearSlot:wear.get(id),
      slotStart:9,slotEnd:40,usableBy:()=>true,minLevel:1,durability:10};
  }},
  quests:{availableIds:()=>[],expReward:()=>0,get(id){
    const cost=id===2352?5:6;
    return {isRepeatable:()=>false,questType:id===2351?'[condition under clear]':'[seeking]',
      intData:[3015,cost,3012,cost],selectRewardItems:[],
      rewardItems:[{itemId:[63519,63520,64013][id-2351],count:1}]};
  }}
};
modules.exp={addExp:()=>0,sendExpUp(){}};
const I=lookup('inventory'),Q=lookup('quests'),C=lookup('cargo'),M=lookup('mail');
let checks=0;
function check(c,msg){if(!c)throw Error(msg);checks++}
function create(channelId){
 const all=new Map(),items={list:()=>Array.from(all.values()),where:k=>items.list().filter(x=>x.space===k),get:(a,b)=>all.get(a+':'+b),has:(a,b)=>all.has(a+':'+b),put:([space,slot],obj)=>{const v={...obj,space,slot};all.set(space+':'+slot,v);return v},remove:(x,y)=>all.delete(x+':'+y),move:(a,b)=>{
 const x=items.get(...a),y=items.get(...b);items.remove(...a);items.remove(...b);
 if(x)items.put(b,x);if(y)items.put(a,y);
 }};
 const qs=new Map(),quests={get:i=>qs.get(i),put:([i],obj)=>qs.set(i,{questId:i,...obj}),remove:i=>qs.delete(i),list:()=>Array.from(qs.values())};
 const seen=[],s={channelId,ch:{level:60,job:0,growType:0,items,quests,gold:100,sp:0,exp:0,kv:{get:(k,v)=>v}},data:{},seen,reply(id,w){seen.push([1,id,w.toBytes()])},notify(id,w){seen.push([0,id,w.toBytes()])}};
 I.ensureCoins(s.ch);return s;
}
function has(s,id,slot,key){
 return s.seen.some(([cls,cmd,data])=>{
 if(cls||id!==cmd)return false;
 const b=reader(data);if(b.u8()!==7)return false;
 const n=b.u16();check(b.length()===3+25*n,'pet length');
 for(let i=0;i<n;i++){const pos=b.u16(),k=b.u32();b.bytes(19);if(pos===slot&&k===key)return true}
 return false;
 });
}
for(const channel of [11,12,21,31]){
 for(const [qid,id]of [[2351,63519],[2352,63520],[2353,64013]]){
 for(const full of [false,true]){
  const s=create(channel),ch=s.ch,it=ch.items;
  ch.quests.put([qid],{state:1,progress:1});
  it.put([0,73],{itemId:3015,count:10});it.put([0,74],{itemId:3012,count:10});
  it.put([0,140],{itemId:3037,count:1});
  if(full)for(let k=140;k<=188;k++)it.put([7,k],{itemId:63519,count:1});
  const before=JSON.stringify(it.list());
  const r=Q.complete(s,qid,-1,1);
  if(full){
   check(!r.ok&&r.error===4&&ch.quests.get(qid).state===1&&before===JSON.stringify(it.list()),'full quest '+qid);
   continue;
  }
  check(r.ok&&it.get(7,140).itemId===id&&it.get(0,140).itemId===3037&&ch.quests.get(qid).state===2,'quest '+qid);
  check(has(s,14,140,id),'quest notify');
  const b=reader(s.seen[0][2]);check(b.u8()===1&&b.u16()===qid,'quest ack');b.bytes(5);const n=b.u8();if(n)b.bytes(n*7);
  check(b.u8()===0&&b.u8()===0,'no tab0 phantom');
  check(!Q.complete(s,qid,-1,1).ok&&it.where(7).length===1,'duplicate');
 }}
 const s=create(channel),it=s.ch.items;
 const marker={itemId:63519,count:1,grade:3,upgrade:5,durability:12,locked:1,extra:[32,0,237],enchantCard:42};
 it.put([0,20],marker);it.put([1,1],marker);it.put([0,9],{itemId:12806,count:1});
 check(I.normalizeArtifacts(s)===1&&I.normalizeArtifacts(s)===0,'normalize once');
 check(!it.get(0,20)&&it.get(1,1).itemId===63519&&it.get(0,9).itemId===12806,'untouched');
 const intact=x=>Object.keys(marker).every(k=>JSON.stringify(x[k])===JSON.stringify(marker[k]));
 check(intact(it.get(7,140)),'fields');
 I.sendFull(s);I.sendLockList(s);check(has(s,13,140,63519),'reload');
 const m={item_id:64013,item_count:1,gold:0};
 const mail=M.applyAttachment(s,m);check(mail&&mail.rows.length===1&&it.get(7,141).itemId===64013,'mail');
 I.sendChanged(s,mail.rows,false);check(has(s,14,141,64013),'mail delta');
 const move=(srcWire,srcSlot,dstWire,dstSlot,srcItem)=>C.move(s,{srcWire,srcSlot,dstWire,dstSlot,srcItem,dstItem:0,count:1}).ok;
 check(!move(7,141,0,10,64013)&&!move(7,141,7,189,64013)&&!move(7,141,7,139,64013)&&!move(7,141,2,1,64013),'wrong destination');
 check(move(7,141,2,0,64013)&&move(2,0,7,188,64013),'cargo');
 check(!move(2,1,0,11,63519)&&move(2,1,7,142,63519)&&intact(it.get(7,142)),'stored gear');
 check(move(7,188,7,145,64013)&&!move(7,145,3,20,64013)&&move(7,145,3,21,64013)&&move(3,21,7,145,64013),'wear');
 check(move(0,9,2,2,12806)&&move(2,2,0,9,12806),'normal cargo');
 for(let k=140;k<=188;k++)it.put([7,k],{itemId:63519,count:1});
 it.put([0,20],marker);
 check(!I.normalizeArtifacts(s)&&intact(it.get(0,20)),'full stay');
 check(!M.applyAttachment(s,m)&&it.where(7).length===49&&!it.where(0).some(r=>r.itemId===64013),'mail full');
}
console.log('pet equipment assertions:',checks);
