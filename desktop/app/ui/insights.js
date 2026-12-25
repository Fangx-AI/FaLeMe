'use strict';
(()=>{
const opts={days:1,scope:'mine',metric:'playN',platform:'',tab:'rank'};
window.drawInsights=box=>{
 const {el,rpc,toast,openTab,modal}=DY,root=el('div',{class:'dc dc-root ri'},'正在整理本地快照…');box.replaceChildren(root);
 let serial=0;
 const div=(c,...a)=>el('div',{class:c},a),row=(...a)=>div('dc-flex',...a),b=t=>el('b',{},String(t)),small=t=>el('small',{},String(t)),num=x=>Number.isFinite(x)?x.toLocaleString('zh-CN'):'—';
 const btn=(t,f,c='')=>el('button',{type:'button',class:'dc-btn '+c,onclick:async()=>{try{await f()}catch(e){toast(e.message)}}},t);
 const tab=(t,v)=>btn(t,()=>{opts.tab=v;load()},opts.tab===v?'dc-tab selected':'dc-tab');
 const pick=(key,values,label)=>el('select',{class:'dc-field','aria-label':label,onchange:e=>{opts[key]=key==='days'?+e.target.value:e.target.value;load()}},values.map(([v,t])=>el('option',{value:v,selected:v===opts[key]},t)));
 const card=(t,body,hint)=>div('dc-card',div('dc-line',el('h3',{},t),hint?small(hint):null),body);
 const table=(headers,rows,msg='还没有符合条件的记录')=>rows.length?div('dc-scroll',el('table',{class:'dc-table'},[
  el('thead',{},el('tr',{},headers.map(t=>el('th',{},t)))),el('tbody',{},rows.map(r=>el('tr',{},r.map(t=>el('td',{},typeof t==='number'?num(t):t??'—')))))
 ])):div('dc-empty',msg,btn('查看采集记录',()=>{window.searchSeed={tab:'settings'};openTab('center')},'text'));
 const report=async days=>{
  const {lines}=await rpc('insights.report',{days});modal(days===1?'运营日报':'近七日周报',el('pre',{class:'ri-report'},lines.join('\n')),[
   {label:'关闭'},{label:'保存到本机',primary:true,onClick:async()=>{const x=await rpc('insights.report',{days,save:true});toast('已保存 '+x.filename);await rpc('center.folder')}}])
 };
 async function load(){
  const seq=++serial;
  try{
   const a=await rpc('insights.get',opts.tab==='cross'?{...opts,scope:'mine',platform:''}:opts);if(seq!==serial||!root.isConnected)return;
   const site=k=>a.sites[k]||({feed:'公开订阅',podcast:'播客',ezweekly:'周刊'})[k]||k;
   const type=k=>({mine:'自有',peer:'对标',query:'检索'})[k]||k;
   const name=opts.metric==='reads'?'阅读':'播放';
   const work=x=>div('dc-meta',x.url?btn(x.title,()=>rpc('center.open',{url:x.url}),'text ri-title'):el('b',{class:'ri-title',title:x.title},x.title),small([site(x.platform),x.name,x.time?.slice(0,16)].filter(Boolean).join(' · ')));
   const filter=row(...(opts.tab==='cross'?[]:[pick('platform',[['','全部平台'],...a.platforms.map(k=>[k,site(k)])],'平台')]),...(['rank','analysis','fresh'].includes(opts.tab)?[pick('scope',[['','全部来源'],['mine','我的账号'],['peer','对标博主'],['query','关键词']],'来源')]:[]),
    ...(['rank','analysis'].includes(opts.tab)?[pick('metric',[['playN','播放'],['reads','阅读']],'指标')]:[]),...(['rank','fresh','health','analysis'].includes(opts.tab)?[pick('days',[[1,'24 小时'],[3,'3 天'],[7,'7 天']],'周期')]:[]));
   let content;
   if(opts.tab==='rank'){
    const period=opts.days===1?'24 小时':opts.days+' 天';
    const why='需要两次相隔约 '+period+' 的采集记录，最近一次须在 30 小时内。';
    if(a.ranks.length){
     const fast=new Set(a.alerts.map(r=>r.id));
     content=div('dc-stack',
      div('mx-band',row(small('有'+name+'数据'),b(num(a.measured))),row(small('周期可比'),b(num(a.ranked))),row(small('快速增长'),b(a.alerts.length>=50?'50+':num(a.alerts.length)))),
      card(name+'增长榜',table(['作品','新增'+name,'折算每天','增幅','间隔'],a.ranks.map(x=>[div('dc-meta',fast.has(x.id)?small('快速增长'):null,work(x)),'+'+num(x.delta),num(x.rate),x.pct==null?'—':x.pct+'%',x.hours+' 小时'])),'按日均增量排序。快速增长指新增至少 1,000，或新增至少 100 且增幅达到 50%。'));
    }else{
     const {best,hasOther,recent}=a.summary;
     const jump=()=>{window.searchSeed={tab:opts.scope==='peer'?'peer':opts.scope==='query'?'query':'accounts'};openTab('center')};
     const other=opts.metric==='reads'?'playN':'reads';
     const reason=best.length?'已记录 '+num(a.measured)+' 条作品的'+name+'量。'+why:'当前范围没有可用的'+name+'量，试试其他平台或指标。';
     content=div('dc-stack',div('mx-notice',DY.glyph('Clock3',20),div('dc-meta',b('暂时无法计算 '+period+' 增长'),small(reason)),btn('去采集',jump)),
      best.length?card('累计'+name+'最高的作品',table(['作品','累计'+name,'点赞','评论','收藏','分享'],best.map(x=>[work(x),... [opts.metric,'likeN','commentN','saveN','shareN'].map(k=>x.approx?.[k]?'约 '+x.approx[k]:num(x[k]))])),'按最近采集的累计值排序，覆盖全部发布日期，最多 10 条'):
      hasOther?row(btn('切换到'+(other==='reads'?'阅读':'播放'),()=>{opts.metric=other;load()},'primary')):card('近期收录',table(['作品','来源'],recent.map(x=>[work(x),type(x.kind)]))));
    }
   }
   if(opts.tab==='fresh')content=card('新收录',table(['作品','来源','首次收录','发表日期'],a.fresh.map(x=>[work(x),type(x.kind),DY.fmtTime(x.first),x.time?.slice(0,10)||'未知'])),'含历史补录，共 '+a.newCount+' 条，展示最近 100 条');
   if(opts.tab==='cross')content=card('同题跨平台对照',table(['作品','播放','阅读','点赞','评论','收藏','分享'],a.cross.flatMap((list,i)=>list.map(x=>[div('dc-meta',small('第 '+(i+1)+' 组'),work(x)),...['playN','reads','likeN','commentN','saveN','shareN'].map(k=>num(x[k]))])),'当前没有跨平台同题作品。可导入更多作品报表。'),'自有作品按规范化标题匹配，标题至少五字。仅作候选，不合并不同平台的流量。');
   if(opts.tab==='health')content=card('自有账号增长诊断',table(['账号','粉丝快照','粉丝数','周期变化','有流量数据 / 已收录','优先处理'],a.accounts.map(x=>[div('dc-meta',b(x.name),small(site(x.platform))),x.day||'—',x.approx?'约 '+x.approx:num(x.fans),num(x.delta),x.measured+' / '+x.works,x.action])),'仅比较今天或昨天与对应基准日的粉丝快照');
   if(opts.tab==='analysis')content=div('dc-stack',card('选题实验',a.ideas.length?div('ri-ideas',...a.ideas.map(x=>div('',small(x.topic+' · '+x.why),b(x.q),work(x.ref)))):div('dc-empty','当前没有可引用的选题样本'),'依据增长、新收录和近期作品生成，未发送给外部模型'),
    card('标题、时段与形式',table(['平台与来源','发布时间','维度','分组','样本','中位'+name,'基线','代表作品'],a.slices.slice(0,100).map(x=>[site(x.platform)+' · '+type(x.kind),x.age,({title:'标题',slot:'时段',format:'形式',topic:'主题'})[x.dim],x.name,x.n+' / '+x.total,x.mid,x.base,work(x.ref)])),'过去 90 天。同平台、来源类型和发布天数段为基线，样本少于 3 条仅供观察。'));
   root.replaceChildren(div('dc-line',row(el('h2',{},'运营分析'),small(a.date+'　日报与周报覆盖全部来源')),row(btn('刷新分析',load),btn('日报',()=>report(1),'primary'),btn('周报',()=>report(7)))),
    div('dc-line',row(tab('增长榜','rank'),tab('新收录','fresh'),tab('同题对照','cross'),tab('账号诊断','health'),tab('内容与选题','analysis')),filter),content);
  }catch(e){if(seq===serial)root.replaceChildren(div('dc-empty',e.message,btn('重试',load)))}
 }
 load()
}
})();
