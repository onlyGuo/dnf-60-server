// @kind protocol
// @scope channel
// @cls 1
// @id 318
// @name AP_CLAIM
// @title 原生活跃度礼盒
// @category 活跃度
// @desc ch12 原生窗口。共用当前角色当日邮件附件，拒领也回执以释放按钮。
function handle(s,pkt){
  if(!(Number(s.channelId)>0) || s.closed)return;
  const now=Number(server.now);
  if(s.data.apLastClick && now-s.data.apLastClick<300){s.reply(318,writer().u8(0));return;}
  s.data.apLastClick=now;
  let ok=false;
  try{ok=require('fatigue').apNativeClaim(s,pkt);}
  catch(e){log.error('A12 AP request failed',e);}
  if(!s.closed){
    s.reply(318,writer().u8(ok?1:0));
    const a=require('fatigue');
    if(s.ch&&a.apNativeSync)a.apNativeSync(s);
  }
}
