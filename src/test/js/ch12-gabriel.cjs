'use strict';
// Synthetic PVF, mailbox and game day. No network, live accounts or secret inputs.
const fs=require('node:fs'), vm=require('node:vm'), assert=require('node:assert/strict');
const script=k=>fs.readFileSync(__dirname+'/../../main/resources/scripts-ch12/lib/'+k+'.js','utf8');
const catalog=['[level section]','0 1 60','[/level section]','[level npc]','0 1002 10000','[/level npc]',
  '[dungeon npc]','3503 1000 10000','[/dungeon npc]','[npc] 1002','[level] 0 2',
  '501 0 20 0 1 10','502 0 30 0 1 10','[/level]','[/npc]'].join('\n');
const packets=[];
const inv={
 LIMIT:{COUNT:2147483647,GOLD:2147483647},gold:s=>s.ch.gold,
 itemDef:id=>({space:0,isEquipment:()=>id===501,attachType:'[sealing]'}),
 snapshot(s){const before=structuredClone(s.ch);return {restore(){s.ch=before}};},
 storeAll(s,items){if(s.full)return null;s.ch.items.push(...items);return items;},
 addGold(s,n){s.ch.gold+=n;return !s.failDebit;}
};
const libs={proto:{inDungeon:s=>s.data.inDungeon},inventory:inv};
const pvf={text:()=>catalog,items:{get:inv.itemDef}};
const writer=()=>({u32(){return this},u8(){return this}});
const ctx={module:{exports:{}},pvf,writer,require:k=>libs[k],log:{error(k,e){throw e}}};
vm.runInNewContext(script('shop'),ctx);
const shop=ctx.module.exports;
function session(){
 return {ch:{gold:100,items:[]},data:{inDungeon:true},notify:n=>packets.push(n)};
}
function enter(s,id,shared){
 const d=s.data.dg={active:true,dungeonId:id,basisLevel:20};
 shop.enterSecret(s,d,shared);
 assert.equal(shop.openSecret(s,d),false);
 d.bossKilled=d.clearSent=true;
 assert.equal(shop.openSecret(s,d),id===2);
 assert.equal(shop.openSecret(s,d),false);
 return d;
}
const s=session(),friend=session();
const run=enter(s,2);
enter(friend,2,run.secretPlan);
const buy=(id,n=1)=>shop.secretBuy(s,id,n);
assert.equal(buy(900).ok,false);
assert.equal(buy(501,0).ok,false);
assert.equal(buy(501,2).ok,false);
s.full=true;assert.equal(buy(501).error,4);s.full=false;
s.failDebit=true;assert.equal(buy(501).ok,false);s.failDebit=false;
assert.equal(s.ch.gold,100);assert.equal(s.ch.items.length,0);
assert.equal(buy(501).ok,true);assert.equal(s.ch.gold,80);assert.equal(s.ch.items[0].seal,1);
assert.equal(buy(501).error,95);
assert.equal(shop.secretBuy(friend,501,1).ok,true);
s.ch.gold=29;assert.equal(buy(502).error,10);
s.ch.gold=100;s.data.inDungeon=false;assert.equal(buy(502).ok,false);
s.data.inDungeon=true;enter(s,3503);assert.equal(buy(502).ok,false);
assert.equal(packets.filter(n=>n===283).length,2);
console.log('PASS vendor sessions, settlement, inventory rollback, costs and limits');
