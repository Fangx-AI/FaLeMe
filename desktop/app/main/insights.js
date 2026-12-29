'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const H=3600000,DAY=24*H,day=t=>new Date(t+8*H).toISOString().slice(0,10);
const val=Number.isFinite;
const median=xs=>{const a=xs.filter(val).sort((x,y)=>x-y);return a.length?(a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2:null};
const norm=x=>String(x||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const groups=(rows,key)=>{const m=new Map();for(const r of rows){const k=key(r);if(!m.has(k))m.set(k,[]);m.get(k).push(r)}return m};
function exact(x,key,dt,now){
 const source=Object.hasOwn(x,'sources')?x.sources?.[key]:x.source??x.method;
 const time=Object.hasOwn(x,'times')?x.times?.[key]:x.at;
 const t=typeof time==='string'?Date.parse(time):NaN;
 return source==='后台'&&![x.source,x.method].some(v=>['报表','原记录','模拟'].includes(v))&&
   !x.demo&&!x.simulated&&!x.imported&&!x.approx?.[key]&&val(t)&&t<=now&&day(t)===dt&&
   Number.isSafeInteger(x[key])&&x[key]>=0;
}
function diff(r,k,days,now){
 if(r.kind==='mine'){
  if(r.platform==='demo'||r.method!=='后台')return null;
  if(r.platform==='sohu'&&k==='likeN'&&/公开|首赞/.test(r.evidence?.likeN||''))return null;
  const points=Object.entries(r.points||{}).filter(([dt,v])=>(r.platform!=='sohu'||k!=='likeN'||v.sohuOwnerLike===true&&!/公开|首赞/.test(v.evidence?.likeN||''))&&exact(v,k,dt,now)).map(([,v])=>v);
  r={...r,points};
 }
 const samples=Object.values(r.points||{}).filter(p=>val(p[k])&&!p.approx?.[k]).map(p=>({v:p[k],t:Date.parse(p.times?.[k]||p.at)})).filter(p=>val(p.t)&&p.t<=now).sort((a,b)=>a.t-b.t);
 const end=samples.at(-1);if(!end||now-end.t>30*H)return null;
 const gap=p=>Math.abs(end.t-p.t-days*DAY);
 // A closer timestamp on a different Beijing date cannot displace the requested day.
 const targetDate=r.kind==='mine'?day(end.t-days*DAY):null;
 const start=samples.slice(0,-1)
   .filter(p=>targetDate===null||day(p.t)===targetDate)
   .sort((a,b)=>gap(a)-gap(b))[0];
 if(!start||gap(start)>(days===1?5:12)*H||end.v<start.v)return null;
 const delta=end.v-start.v,hours=(end.t-start.t)/H;
 return {delta,hours:+hours.toFixed(1),rate:Math.round(delta*24/hours),pct:start.v?Math.round(delta/start.v*100):null,from:start.t,to:end.t}
}
function label(r){return r.format||({podcast:'播客',feed:'订阅文章',ezweekly:'周刊',bili:'视频',sph:'视频',wechat:'图文'}[r.platform])||(/\/(video|short-video)\//.test(r.url||'')?'视频':'未标注')}
function dimensions(r){
 const t=r.title||'',hour=r.time?.match(/[ T](\d{1,2}):/);
 const title=/[？?]|为什么|如何|怎么/.test(t)?'提问式':/[0-9一二三四五六七八九十]+[个次分钟步种天条万]/.test(t)?'数字式':/实测|测评|复盘|对比|从零/.test(t)?'实测复盘':'陈述式';
 const topic=/提示词|绘画|生图|海报|头像|图像/i.test(t)?'图像与提示词':/视频|剪辑|短片|运镜/i.test(t)?'视频创作':/编程|代码|开发|codex|claude|cursor/i.test(t)?'编程与开发':/创业|商业|赚钱|变现|定价|产品|一人公司|成交/.test(t)?'商业与变现':/AI|智能体|模型|工具|自动化/i.test(t)?'AI 工具':null;
 return {title,topic,slot:hour?['凌晨 00–06','上午 06–12','下午 12–18','晚间 18–24'][Math.floor(+hour[1]/6)]:null,format:label(r)}
}
const brief=r=>({id:r.id,title:r.title,name:r.name,platform:r.platform,time:r.time,first:r.first,kind:r.kind,format:label(r),url:r.url});
function build(d,opts={},now=Date.now(),counts){
 const days=[1,3,7].includes(+opts.days)?+opts.days:1,k=opts.metric==='reads'?'reads':'playN',date=day(now);
 const filter=r=>(!opts.platform||r.platform===opts.platform)&&(!opts.scope||r.kind===opts.scope);
 const eligible=d.rows.filter(filter).sort((a,b)=>Number(!!a.local)-Number(!!b.local)||Number(!!a.archive)-Number(!!b.archive)||String(b.at).localeCompare(a.at));
 const rows=[...groups(eligible,r=>r.platform+'|'+(r.url||r.id)).values()].map(a=>a[0]);
 const ranks=rows.map(r=>{const g=diff(r,k,days,now);return g&&{...brief(r),...g}}).filter(Boolean).sort((a,b)=>b.rate-a.rate||b.delta-a.delta);
 const alert=r=>r.delta>=1000||r.delta>=100&&(r.pct??0)>=50;
 const fresh=rows.filter(r=>Date.parse(r.first)>now-days*DAY&&Date.parse(r.first)<=now).sort((a,b)=>b.first.localeCompare(a.first));
 const peerUpdates=fresh.filter(r=>r.kind==='peer'&&/^20\d\d-\d\d-\d\d/.test(r.time)&&r.time.slice(0,10)>=day(now-(days-1)*DAY)&&r.time.slice(0,10)<=date).map(brief);
 const cross=[...groups(rows.filter(r=>r.kind==='mine'&&norm(r.title).length>=5),r=>norm(r.title)).values()].filter(a=>new Set(a.map(x=>x.platform)).size>1).map(a=>a.map(r=>({...brief(r),playN:r.playN,reads:r.reads,likeN:r.likeN,commentN:r.commentN,saveN:r.saveN,shareN:r.shareN})));
 const accounts=d.accounts.filter(a=>!opts.platform||a.platform===opts.platform).map(a=>{
  const hist=d.history.filter(h=>h.accountId===a.id&&val(h.fans)).sort((a,b)=>a.day.localeCompare(b.day)),end=hist.at(-1),start=end&&hist.find(h=>h.day===day(Date.parse(end.day)-days*DAY));
  const works=counts?{length:counts.get(a.id)?.works||0}:d.rows.filter(r=>r.kind==='mine'&&r.owner===a.id);
  const measured=counts?(counts.get(a.id)?.measured||0):works.filter(r=>val(r.playN)||val(r.reads)).length;
  const last=m=>d.logs.find(x=>x.id===a.id&&x.kind==='mine'&&x.mode===m);
  const problem=[last('stats'),last('works')].find(l=>l&&!l.ok);
  const delta=a.platform!=='demo'&&start&&end.day===date&&
    [start,end].every(v=>exact(v,'fans',v.day,now)&&hist.filter(x=>x.day===v.day).length===1)
    ?end.fans-start.fans:null;
  return {id:a.id,name:a.name,platform:a.platform,works:works.length,measured,fans:end?.fans,approx:end?.approx?.fans,day:end?.day,delta,
   action:problem?problem.error:!end?'补采粉丝数':!works.length?'核对作品管理页':!measured?'导入含阅读或播放的明细':end.approx?.fans?'平台简写，暂不计算精确增量':delta==null?'积累同期粉丝快照':delta<0?'对照上期内容和更新频率':delta>0?'复查同期高增长作品':'比较近期互动变化'}
 });
 const slices=[],ideas=[];
 // Compare lifetime counts in one platform, source and publication age band only.
 const dated=rows.filter(r=>/^20\d\d-\d\d-\d\d/.test(r.time)&&r.time.slice(0,10)>=day(now-89*DAY)&&r.time.slice(0,10)<=date&&val(r[k]));
 for(const pool of groups(dated,r=>r.platform+'|'+r.kind+'|'+(r.time.slice(0,10)>=day(now-6*DAY)?'近7天':r.time.slice(0,10)>=day(now-29*DAY)?'8–30天':'31–90天')).values()){
  const base=median(pool.map(r=>r[k])),p=pool[0],age=p.time.slice(0,10)>=day(now-6*DAY)?'近7天':p.time.slice(0,10)>=day(now-29*DAY)?'8–30天':'31–90天';
  for(const dim of ['title','slot','format','topic'])for(const [name,sub] of groups(pool,r=>dimensions(r)[dim])){
    if(!name||name==='未标注')continue;
    const mid=median(sub.map(r=>r[k])),ref=[...sub].sort((a,b)=>b[k]-a[k])[0];
    const row={platform:p.platform,kind:p.kind,age,dim,name,n:sub.length,total:pool.length,mid,base,ref:brief(ref)};
    slices.push(row);
  }
 }
 const seen=new Set();
 const examples=[...ranks.map(r=>({...r,why:days+' 天增加 '+r.delta})),...dated.sort((a,b)=>b.time.localeCompare(a.time)).map(r=>({...brief(r),why:'累计'+(k==='reads'?'阅读':'播放')+' '+r[k]})),...fresh.map(r=>({...brief(r),why:'新收录，待验证'}))];
 for(const r of examples){
  const {topic}=dimensions(r);if(!topic||seen.has(topic))continue;seen.add(topic);
  const token=r.title.match(/\b(?:Claude(?: Code)?|ChatGPT|Cursor|Codex|GPT[-.\d]*|Midjourney|Gemini|DeepSeek|Seedance|Sora|Qwen|OpenClaw|Veo)\b|豆包|即梦|可灵|通义千问|小红书|公众号/i)?.[0];
  const q={'图像与提示词':'同一张参考图只改一个提示词，哪版最接近原意？','视频创作':'同一段素材剪两个开场，前三秒怎么留住观众？','编程与开发':'用两种开发工具修同一个问题，耗时和返工差多少？','商业与变现':'一人公司第一笔订单，定价和交付各花了多少时间？','AI 工具':'把一周里最重复的任务交给 AI，实际省下多少时间？'}[topic];
  ideas.push({topic,q:token?token+' · '+q:q,ref:brief(r),why:r.why});
 }
 return {days,k,date,peerUpdates,total:rows.length,measured:rows.filter(r=>val(r[k])).length,ranks:ranks.slice(0,100),ranked:ranks.length,alerts:ranks.filter(alert).slice(0,50),fresh:fresh.slice(0,100).map(brief),newCount:fresh.length,cross,accounts,slices:slices.sort((a,b)=>b.n-a.n||b.mid-a.mid),ideas};
}
function report(d,days=1,now=Date.now()){
 const a=build(d,{days},now),b=build(d,{days,metric:'reads'},now);
 const site=x=>d.sites[x]||x;
 const names={mine:'自有',peer:'对标',query:'关键词'};
 const top=(list)=>list.slice(0,5).map(x=>site(x.platform)+' · '+x.name+' · '+x.title+'　+'+x.delta+'（'+x.hours+' 小时）');
 const missing=a.accounts.filter(x=>!x.measured).length;
 const lines=['发了么 · '+(days===7?'近七日周报':'运营日报')+'　'+a.date,'过去 '+days*24+' 小时新收录 '+a.newCount+' 条，含补录历史作品。共 '+a.total+' 条去重记录。','自有账号 '+a.accounts.length+' 个，'+missing+' 个缺少播放或阅读数据。','播放可比 '+a.ranked+' 条，阅读可比 '+b.ranked+' 条。增长按实测间隔折算每日增量排序，未采集的数值不计入。'];
 for(const [title,list] of [['播放增长',a.ranks],['阅读增长',b.ranks]])lines.push('',title,...(list.length?top(list):['没有符合时间窗口的双份快照，继续采集后再比较。']));
 lines.push('','自有账号',...a.accounts.map(x=>site(x.platform)+' · '+x.name+'　粉丝变化 '+(x.delta??'—')+'　有效流量 '+x.measured+'/'+x.works+'　'+x.action));
 if(a.peerUpdates.length)lines.push('','对标新作（按发布日期）',...a.peerUpdates.slice(0,8).map(x=>site(x.platform)+' · '+x.name+' · '+x.title));
 const notes=[...a.slices,...b.slices].filter(x=>x.n>=3&&x.n<x.total&&x.mid>x.base).slice(0,4);
 lines.push('','内容观察（同平台、同来源类型、同发布天数段分组，仅作相关性参考）',...(notes.length?notes.map(x=>site(x.platform)+' '+names[x.kind]+' '+x.age+' '+x.name+'，'+x.n+' 条'+(a.slices.includes(x)?'播放':'阅读')+'中位数 '+x.mid+'，组内基线 '+x.base):['同类样本不足或未见高于基线的分组。']));
 lines.push('','选题实验',...([...new Map([...a.ideas,...b.ideas].map(x=>[x.topic,x])).values()].map(x=>x.q+'　参考《'+x.ref.title+'》 · '+x.why)));
 return {date:a.date,lines,alerts:[...a.alerts.map(r=>({...r,metric:'播放'})),...b.alerts.map(r=>({...r,metric:'阅读'}))],fresh:a.peerUpdates};
}
function write(dir,r,days){
 const folder=path.join(dir,'exports');fs.mkdirSync(folder,{recursive:true});
 const filename='faleme-'+(days===7?'weekly':'daily')+'-'+r.date+'.txt',f=path.join(folder,filename);
 fs.writeFileSync(f+'.tmp','\ufeff'+r.lines.join('\r\n'));fs.renameSync(f+'.tmp',f);return filename;
}
function prepareDigest(d,now=Date.now()){
 const r=report(d,1,now),weekly=report(d,7,now);
 const notices=[{id:'brief:'+r.date,title:'运营日报与滚动周报已生成',text:r.lines[1]+' '+r.lines[2]}];
 if(r.fresh.length)notices.push({id:'fresh:'+r.date,title:'对标博主更新',text:r.fresh.slice(0,3).map(x=>x.name+' · '+x.title).join(' / ').slice(0,165)});
 for(const x of r.alerts.slice(0,10))notices.push({id:'spike:'+r.date+':'+x.id+':'+x.metric,title:x.name+' · '+x.metric+'快速增长',text:x.title+'　+'+x.delta+' / '+x.hours+' 小时'});
 return {daily:r,weekly,notices:notices.map(x=>({...x,kind:'insight',level:'info',at:new Date(now).toISOString(),action:{label:'查看运营分析',route:'insights'}}))};
}
function saveDigest(dir,{daily,weekly,notices}){
 return {files:[write(dir,daily,1),write(dir,weekly,7)],notices};
}
function digest(d,dir,now=Date.now()){return saveDigest(dir,prepareDigest(d,now))}
module.exports={build,report,digest,write,diff,dimensions,prepareDigest,saveDigest};
