const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
// Tiny synthetic index with both supported column counts and embedded line breaks.
const ids=[[27602,10103],[3037,13002],[5800,31305],[2680741,13006],[2680671,13006]];
const catalog=ids.map(([id,code],i)=>id+' '+'0 '.repeat(9+i%2)+'`multi\nline` `name` '+code).join('\n');
const paths={auction:'lib/auction',AUCTION_SEARCH_BY_ITEM_KEY:'channel/1_196_AUCTION_SEARCH_BY_ITEM_KEY',AUCTION_SEARCH_BY_NO_ITEM_KEY:'channel/1_197_AUCTION_SEARCH_BY_NO_ITEM_KEY'};
const source=f=>fs.readFileSync(__dirname+'/../../main/resources/scripts-ch12/'+paths[f]+'.js','utf8');
function make(input) {
 let rows=[],resp,reads=0;
 const dict=new Map([[27602,{rarity:1,minLevel:5}],[3037,{rarity:1,minLevel:1}],[5800,{rarity:3,minLevel:1}],[2680741,{rarity:2,minLevel:1}],[2680671,{rarity:2,minLevel:1}],[9999999,{rarity:2,minLevel:1}]]);
 const ctx=vm.createContext({module:{exports:{}},pvf:{text:p=>{reads++;return input},items:dict},
   log:{warn(){}},server:{unix:10},db:{
    queryOne(q,t){return {top_id:rows.length}},
    query(q,t,min,max,...args){const top=args.pop(),after=args.pop();return rows.filter(a=>a.state===0&&a.deadline>t&&a.upgrade>=min&&a.upgrade<=max&&a.id>after&&a.id<=top&&(!args.length||args.includes(a.item_id))).slice(0,512)}
   },writer(){
     let count=0;
     return {sent:[],u8(i){count++;this.sent.push(i);return this},u16(i){count+=2;this.sent.push(i);return this},
       u32(i){count+=4;this.sent.push(i);return this},fixedStr(s,n){count+=n;return this},
       zero(n){count+=n;return this},length:()=>count};
   },
   require(n){return n==='social'?{C2S:{AUCTION_SEARCH_BY_ITEM_KEY:196}}:n==='auction'?ctx.module.exports:n==='proto'?{a12Decrypt:p=>p}:{wireCount:()=>1}}});
 vm.runInContext(source('auction'),ctx);
 const keyed=vm.runInContext('(()=>{'+source('AUCTION_SEARCH_BY_ITEM_KEY')+';return handle})()',ctx);
 const noKey=vm.runInContext('(()=>{'+source('AUCTION_SEARCH_BY_NO_ITEM_KEY')+';return handle})()',ctx);
 return {load(ids){rows=ids.map((i,j)=>({id:j+1,state:0,item_id:i,deadline:12,upgrade:0}))},row:i=>rows[i],reads:()=>reads,
 query({key,code,offset=0,min=0,max=31,rarity=6,lo=0,hi=0}){
  let data=key?[offset,min,max,key.length,code,...key]:[offset,code,rarity,min,max,lo,hi];
  data.unshift(0);
  let bytes=key?10+key.length*4:12;
  const reader={remaining:()=>bytes,u8:()=>{bytes--;return data.shift()},u16:()=>{bytes-=2;return data.shift()},u32:()=>{bytes-=4;return data.shift()}};
  const s={ch:{},reply(id,body){assert.equal(id,196);resp=body.sent}};
  (key?keyed:noKey)(s,reader);assert.equal(data.length,0);assert.equal(bytes,0);
  const market=resp[0]===1?1:2;
  assert.equal(resp[market],0);resp.splice(market,1);return resp.slice(0,3);
 },index:()=>vm.runInContext('readCategories()',ctx),match:(a,b)=>ctx.categoryMatch(a,b)};
}
const x=make(catalog),index=x.index();
assert.equal(index.size,5);assert.equal(new Set(index.values()).size,4);
for(const [k,v] of [[27602,10103],[3037,13002],[5800,31305],[2680741,13006],[2680671,13006]])assert.equal(index.get(k),v);
for(const [id,c] of index)assert(x.match(c,index.get(id)));
assert(!x.match(1,1)&&x.match(1,2)&&x.match(1,6)&&!x.match(1,7));
assert(x.match(750,847)&&!x.match(750,848));
x.load([27602,3037,5800,2680741,2680671,9999999,27602,3037]);
x.row(6).deadline=10;x.row(7).state=1;
for(const [code,n] of [[10103,1],[13002,1],[13006,2],[31305,1],[10002,6],[65535,6],[0x84de,6],[50000,0]])assert.deepEqual(x.query({code}),[1,n,n]);
assert.deepEqual(x.query({code:0,key:[27602,3037]}),[1,2,2]);
assert.deepEqual(x.query({code:13002,key:[27602,3037]}),[1,1,1]);
assert.deepEqual(x.query({code:13002,key:[27602]}),[1,0,0]);
assert.deepEqual(x.query({code:10103,rarity:1,lo:5,hi:5}),[1,1,1]);
assert.deepEqual(x.query({code:10103,rarity:2}),[1,0,0]);
assert.deepEqual(x.query({code:10103,lo:8}),[1,0,0]);
x.row(0).upgrade=12;assert.deepEqual(x.query({code:10103,min:11,max:12}),[1,1,1]);
assert.deepEqual(x.query({code:10103,min:13}),[1,0,0]);
x.load([...Array(10001).fill(3037),...Array(65).fill(27602)]);
for(const [offset,n]of [[0,60],[60,5],[65,0]])assert.deepEqual(x.query({code:10103,offset}),[1,65,n]);
assert.equal(x.reads(),1);
const bad=make('not an index');bad.load([27602]);
assert.deepEqual(bad.query({code:10103}),[0,151]);
assert.deepEqual(bad.query({code:65535}),[1,1,1]);
console.log('PASS 5 ids / 4 leaves / multiline names / parent boundaries / both channels / unrestricted / combined criteria / expired and sold / 10066 listings / pagination / malformed index');
