'use strict';
// Run with Node.js. Uses only an in-memory inventory and synthetic goods.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const libs={proto:{},pvftext:{tokenize:t=>t.split(' '),num:Number}};
const catalog='[coin] 101 1 10 0 0 25 label 0 1 [/coin]';
for(const k of ['inventory','cashshop']){
  const context={module:{exports:{}},require:n=>libs[n],log:{info(){}},server:{unix:1},pvf:{text:()=>catalog}};
  vm.runInNewContext(fs.readFileSync(__dirname+'/../../main/resources/scripts-ch12/lib/'+k+'.js','utf8'),context);
  libs[k]=context.module.exports;
}
const I=libs.inventory,limit=I.LIMIT.COUNT;
for(const qty of [1,10,50,100]){
  libs.cashshop.goods()[101].count=qty;
  for(const n of [null,'occupied',-1,0,50,1.5,limit-qty,limit-qty+1,limit]){
    let row=n===null?undefined:{itemId:n==='occupied'?2:1,count:n==='occupied'?4:n};
    const copy=JSON.stringify(row);
    const s={ch:{gold:100,items:{get:()=>row,put:(k,v)=>{row=v;return v}}},account:{kv:new Map(),cera:1000}};
    const valid=n===null || (Number.isInteger(n)&&n>=0&&n<=limit-qty);
    const out=libs.cashshop.purchase(s,{goods:101,payment:0,extras:0});
    assert.equal(out.ok,valid);
    assert.equal(s.account.cera,valid?975:1000);
    assert.equal(s.ch.gold,100);
    assert.equal(s.account.kv.has('cashLimit'),valid);
    if(valid)assert.equal(row.count,(n===null?10:n)+qty);
    else assert.equal(JSON.stringify(row),copy);
  }
}
console.log('36 coin boundary cases passed');
