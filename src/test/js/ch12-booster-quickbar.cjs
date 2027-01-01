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
const filename='1_170_USE_BOOSTER_ITEM.js', method='openBooster', cmd=170;
const pvf={items:{get:id=>({isEquipment:()=>id===12806})}};
const handle=load('channel/' + filename);
function run(slot,itemId,mode,expectRefresh) {
  const bag=new Map([[slot,{slot,itemId,count:mode==='stack'?2:1}],
    [12,{space:0,slot:12,itemId:12806,count:1,locked:1,upgrade:7,enchantCard:42}]]);
  const packets=[];
  const items={where:k=>k===0?[...bag.values()]:[],list:()=>[...bag.values()],get:(k,i)=>k===0?bag.get(i):null};
  const s={ch:{items,gold:50},reply:record,notify:record};
  function record(id,w){packets.push([id,w.toBytes()]);}
  let opens=0;
  modules.lottery={[method](){
    opens++;
    if(mode==='fail')return {ok:false,error:4};
    if(mode==='stack')bag.get(slot).count--;else bag.delete(slot);
    const dest=mode==='reuse'?slot:55;
    const row={slot:dest,itemId:1001,count:2};
    if(mode==='gold')Object.assign(row,{slot:0,itemId:0,count:s.ch.gold=100});
    else bag.set(dest,row);
    return {ok:true,result:row,entries:[{...row,row}],remaining:mode==='stack'?1:0,rewards:[row]};
  }};
  handle(s,{u16:()=>slot});
  assert.equal(opens,1);
  assert.deepEqual(packets.map(x=>x[0]),mode==='fail'?[cmd]:expectRefresh?[cmd,14,13,270]:[cmd,14]);
  if(mode==='fail')return assert.equal(bag.get(slot).count,1);
  if(mode==='stack')assert.equal(bag.get(slot).count,1);
  const decode=b=>{
    const r=reader(b),rows=new Map();
    assert.equal(r.u8(),0);
    const n=r.u16();
    assert.equal(b.length,3+25*n);
    for(let j=0;j<n;j++){
      const pos=r.u16(),id=r.u32(),qty=r.u32(),upgrade=r.u8();
      r.bytes(3);
      const card=r.u32();
      r.bytes(7);
      rows.set(pos,{id,qty,upgrade,card});
    }
    return rows;
  };
  const delta=decode(packets[1][1]);
  if(cmd===29&&!bag.has(slot))assert.ok(!delta.has(slot));
  if(mode==='gold')assert.equal(delta.get(0).qty,100);
  if(!expectRefresh)return;
  const full=decode(packets[2][1]);
  assert.equal(full.get(0).qty,s.ch.gold);
  assert.equal(full.get(slot)?.id,bag.get(slot)?.itemId);
  assert.equal(full.get(12).card,42);
  assert.equal(full.get(12).upgrade,7);
  assert.equal(packets[3][1].readUInt16LE(0),1);
}

for(const slot of [3,4,5,6,7,8,41]) for(const id of [2680773,2680774,2680775,2680776,1001])
  for(const mode of ['last','stack','fail','reuse'])
    run(slot,id,mode,slot<=8&&id!==1001&&['last','reuse'].includes(mode));
