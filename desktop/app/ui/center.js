'use strict';
(()=>{
 const s={radar:true,scope:'all',local:true,tab:'peer',word:'',owner:'',site:'',order:'time',page:1,since:'',until:'',keyword:'AI',platforms:['douyin','xhs','sph'],pick:'',group:false};
 const tabs={peer:'对标作品',query:'关键词检索',mine:'我的作品',accounts:'我的账号',settings:'采集记录'};
 const fields={playN:'播放',reads:'阅读',likeN:'点赞',commentN:'评论',saveN:'收藏',shareN:'分享',expose:'曝光',income:'收益',finish:'完播率',gained:'吸粉量',recommendUsers:'推荐人数',recommend:'推荐量',heart:'喜欢',ctr:'封面点击率',seconds:'人均观看秒数',bullet:'弹幕'};
 const norm=t=>String(t||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
 const fmt=x=>x==null?'—':Number(x).toLocaleString('zh-CN',{maximumFractionDigits:2});
 const val=(r,k)=>r.approx?.[k]?'约 '+r.approx[k]:fmt(r[k])+(r[k]!=null&&['finish','ctr'].includes(k)?'%':'');
 const tm=t=>t?new Date(t).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'—';
 let target,d,timer,serial=0,wasBusy=false,starting=false;
 const node=(tag,cls,children,props={})=>DY.el(tag,{class:cls,...props},children);
 const div=(cls,children)=>node('div',cls,children),b=t=>node('b','',String(t)),small=t=>node('small','',String(t)),span=t=>node('span','',String(t));
 const btn=(text,fn,cls='',icon)=>node('button','dc-btn '+cls,[icon?DY.glyph(icon,16):null,...[].concat(text)],{type:'button',onclick:()=>safe(fn)});
 const link=(t,url)=>url?btn(t,()=>DY.rpc('center.open',{url}),'text'):span(t);
 const inp=(v,ph,fn,type='text')=>node('input','dc-field',null,{value:v,placeholder:ph,'aria-label':ph,type,oninput:e=>fn(e.target.value)});
 const sel=(v,opts,fn,title)=>node('select','dc-field',opts.map(([x,t])=>node('option','',t,{value:x,selected:x===v})),{'aria-label':title,onchange:e=>fn(e.target.value)});
 const cb=(t,on,fn)=>node('label','dc-check',[node('input','',null,{type:'checkbox',checked:on,onchange:e=>fn(e.target.checked)}),t]);
 const panel=(title,body,extra)=>div('dc-card',[div('dc-line',[node('h3','',title),extra]),...[].concat(body)]);
 const row=(...parts)=>div('dc-flex',parts);
 const safe=async fn=>{try{return await fn()}catch(e){DY.toast(e.message||'操作未完成')}};
 const modal=(title,children,buttons=[])=>DY.modal(title,div('dc dc-modal',children),buttons);
 const empty=t=>div('dc-empty',[DY.glyph('Inbox',26),span(t)]);
 const source=k=>({podcast:'Apple 播客',ezweekly:'产品周刊'})[k]||d.sites[k]||'公开订阅';
 function grid(headers,rows){
  return rows.length?div('dc-scroll',node('table','dc-table',[
    node('thead','',node('tr','',headers.map(t=>node('th','',t)))),
    node('tbody','',rows.map(r=>node('tr','',r.map(x=>node('td','',typeof x==='string'?x:x??'—')))))
  ])):empty('暂无符合条件的数据');
 }
 function switchTo(k,id=''){s.hits=null;if(k!=='peer')s.manage=false;Object.assign(s,{tab:k,word:'',owner:id,site:'',page:1,since:'',until:'',group:false});render()}
 function alive(){return target?.isConnected&&DY.state.active==='center'}
 const rankedView=()=>s.tab==='peer'&&s.radar&&['hot','rising'].includes(s.rview||'hot');
 async function load(){
   clearTimeout(timer);
   const v=++serial;
   const model=await DY.rpc('center.get',{conditional:true,scope:rankedView()?'ranks':'full',revision:d?.revision});if(!alive()||serial!==v)return;
   if(model.unchanged&&d?.revision===model.revision){
    d.progress=model.progress;d.peerWatch=model.peerWatch;
   }else d=model;
   wasBusy=!!model.progress;render();poll();
   if(s.runSearch){s.runSearch=false;target.querySelector('.dc-searchbox .primary')?.click()}
 }
 document.addEventListener('visibilitychange',()=>{
   clearTimeout(timer);
   if(alive()&&!document.hidden&&d)poll(0);
 });
 function poll(delay){
   clearTimeout(timer);if(!alive()||document.hidden)return;
   const generation=serial;
   timer=setTimeout(async()=>{
    if(!alive()||document.hidden||generation!==serial)return;
    try{const pulse=await DY.rpc('center.pulse');if(!alive()||generation!==serial||document.hidden)return;
    const p=pulse.progress;
    if((pulse.watch?.revision!==d.peerWatch?.revision||pulse.last!==d.logs[0]?.at)&&s.radar&&s.tab==='peer'){
      if(target.querySelector('.rd-filter input:focus')){poll();return}
      await load();return
    }
    if(!p&&!wasBusy&&d.radar&&s.radar&&s.tab==='peer'&&new Date(Date.now()+28800000).toISOString().slice(0,10)!==d.radar.today){await load();return}
    if(p&&s.radar&&s.tab==='peer'&&p.done?.length>(d.progress?.done?.length||0)){await load();return}
    if(!p&&wasBusy){wasBusy=false;await load();return}
    wasBusy=!!p;d.progress=p;status();
    }catch{}poll();
   },delay??(d.progress||starting?1000:6000));
 }
 function status(){
   const host=target?.querySelector('.dc-task');if(!host)return;host.replaceChildren();
   const p=d.progress;
   if(p||starting)host.append(div('dc-line dc-active',[span(p?'正在读取 '+p.label+'　'+p.index+' / '+p.total:'正在连接来源…'),btn('停止',()=>DY.rpc('center.stop'))]));
   target.querySelectorAll('.collect').forEach(e=>e.disabled=!!p||starting);
 }
 async function collect(kind,id,mode,batch){
   if(starting||d.progress)return;
   starting=true;status();poll();
   try{
    const r=await DY.rpc('center.run',{kind,id,mode,batch});
    const errors=r.items.filter(i=>!i.ok);
    DY.toast(kind==='radar'?(r.cancelled?'已停止更新':'已读取 '+r.ok+' 个来源'+(errors.length?'，'+errors.length+' 项未完成，详见采集记录':'')):mode==='metrics'&&r.ok?'已复测 '+r.items[0].count+' 条已收录作品，未检索新作':(r.cancelled?'已停止。':'')+'核心项齐全或已读取 '+(r.ok-r.partial)+' 项，部分 '+r.partial+' 项，失败 '+r.fail+' 项'+(errors.length?'。'+errors[0].error:''));
   }finally{starting=false;if(alive())await load()}
 }
 async function xlsx(params={}){
   const r=await DY.rpc('center.export',params);
   DY.toast('已保存 '+r.filename);await DY.rpc('center.folder');
 }
 const targets=['douyin','xhs','sph'];
 const homesButton=who=>!who.archive&&['douyin','xhs'].includes(who.platform)?btn('打开平台网页',()=>openPublic(who.platform),'text'):null;
 const openPublic=k=>DY.rpc('center.publicLogin',{platform:k});
 function addPeer(prefill={}){
   let name=prefill.author||'',url=prefill.profile||'',group='ai';
   modal('跟踪同行',[
    inp(name,'填写平台显示的完整昵称',x=>name=x),inp(url,'抖音、小红书个人主页或视频号作品分享链接',x=>url=x),
    sel(group,peerGroups.slice(2),v=>group=v,'归入分组'),
    small('抖音和小红书读取公开主页。视频号请粘贴 weixin.qq.com/sph/ 开头的作品链接，仅跟踪这一条。其他平台仍支持原有公开主页。'),
    row(btn('打开抖音网页',()=>openPublic('douyin'),'text'),btn('打开小红书网页',()=>openPublic('xhs'),'text')),
    small('小红书和抖音使用独立的公开网页会话，不复用发布账号。遇到登录或验证要求，采集会停止。'),
    btn('添加并读取',async()=>{
     const {batch}=await DY.rpc('center.manage',{name,url,group});
     s.scope='all';s.manage=false;s.tab='peer';s.site='';s.word='';s.owner=batch[0];s.page=1;s.since=s.until='';
     if(s.radar){s.rsite=url.includes('xiaohongshu.com')?'xhs':url.includes('douyin.com')?'douyin':url.includes('weixin.qq.com')?'sph':'';if(!s.rsite)s.radar=false;s.rview='videos'}if(s.peersView)s.peersView.mode='ideas';
     DY.closeModal();await load();await collect('peer',batch[0]);
    },'primary collect')
   ]);
 }
 function publicSources(){
  const add=async site=>{
   const {batch}=await DY.rpc('center.manage',{publicIndex:true,site});
   DY.closeModal();s.scope='all';s.manage=false;s.word=s.owner=s.since=s.until='';s.site=site;s.tab='peer';s.page=1;
   s.peersView={mode:'ideas',key:'likeN',latest:false,range:'all'};
   await load();await collect('peer',null,null,batch);
  };
  modal('收录公开案例',[
    small('按原作链接收录，重复更新只补充已有记录。公开资料中的数据标注为历史引用，不计算增长。'),
    ...targets.map((site,i)=>div('dc-line',[div('dc-meta',[b(source(site)),small(['两期 AI 周报与 CinePrompt 公开拆解','WaytoAGI 引用的 AI 工具笔记','爱思唯尔服务号与 wei9783 的公开作品分享页'][i])]),btn('收录'+source(site),()=>add(site),'collect')])),
    row(btn('全部收录',()=>add(''),'primary collect'),btn('另加同行',()=>{DY.closeModal();addPeer()},'text'))
  ]);
 }
 function accessStrip(peers,p){
  const filter=site=>{
    s.scope='all';s.owner=s.word=s.since=s.until='';s.site=site;s.page=1;
    p.mode='ideas';p.range='all';p.latest=false;render();
  };
  const all=d.rows.filter(x=>x.kind==='peer');
  const choices=['',...targets,'bili'].map(k=>{
   const n=new Set(all.filter(x=>!k||x.platform===k).map(x=>x.url||x.id)).size;
   const item=btn([k?source(k):'全部平台',small(fmt(n))],()=>filter(k),'text pc-site');
   item.setAttribute('aria-pressed',String(k===s.site));return item
  });
  const search=()=>{const site=targets.includes(s.site)?s.site:'';Object.assign(s,{hits:null,tab:'query',platforms:site?[site]:targets.slice(),site,local:true,keyword:'AI',owner:'',word:'',page:1,since:'',until:'',group:false});render()};
  return div('pc-access',[div('pc-sites',choices),row(btn('AI 视频对标',()=>{s.radar=true;render()},'primary'),btn('搜关键词',search,'text','Search'),btn('收录公开案例',publicSources,'text'),btn('跟踪同行',addPeer,'text','Plus'))])
 }

 function remove(type,obj){
   modal('停止跟踪',[span('停止跟踪「'+(obj.name||obj.keyword)+'」后，已采集内容仍保留。'),btn('停止跟踪',async()=>{await DY.rpc('center.manage',{type,remove:obj.id});DY.closeModal();s.owner='';await load()})]);
 }
 function latest(p,mode){return d.logs.find(l=>l.id===p.id&&(!mode||l.mode===mode))}
 function include(r){
   if(s.tab!=='peer'||s.scope==='all')return true;
   if(s.scope==='dbs')return ['pod-1783725999','bili-275565632'].includes(r.owner||r.id);
   if(s.scope==='business')return (d.peers.find(p=>p.id===r.owner)||r).group==='business';
   const peer=d.peers.find(x=>x.id===(r.owner||r.id))||r;
   return (peer.group||(['feed','bili'].includes(peer.platform)?'ai':'other'))===s.scope;
 }
 const peerGroups=[['all','全部分组'],['dbs','dontbesilent'],['ai','AI 博主'],['business','个人商业'],['other','其他来源']];
 const peerClass=p=>p.digest||p.archive?'digest':p.platform==='sph'?'share':['feed','podcast','ezweekly'].includes(p.platform)?'sub':'author';
 const peerCount=k=>d.peers.filter(x=>peerClass(x)===k).length;
 const openRoster=()=>{
  s.fromRadar=s.radar;s.radar=false;s.manage=true;s.rosterKind='author';s.rosterWord=s.rosterSite='';s.scope='all';s.rosterErrors=false;render()
 };
 const rosterBtn=()=>btn('我的博主 '+peerCount('author'),openRoster,'pc-roster-btn','UsersRound');
 function peerManager(){
  const kind=s.rosterKind||'author',group=d.peers.filter(p=>peerClass(p)===kind);
  const label={author:'博主主页',sub:'订阅频道',share:'单条作品',digest:'榜单与资料'};
  const display=k=>k==='bili'?'B 站':source(k);
  const rank=p=>['xhs','douyin','bili','sph'].indexOf(p.platform);
  const hasIssue=p=>latest(p,'list')?.ok===false;
  const list=group.filter(p=>include(p)&&(!s.rosterSite||p.platform===s.rosterSite)&&(!s.rosterErrors||hasIssue(p))&&(!s.rosterWord||norm([p.name,p.tag,source(p.platform),display(p.platform)].join(' ')).includes(norm(s.rosterWord)))).sort((a,b)=>rank(a)-rank(b));
  const back=()=>{s.manage=false;s.radar=!!s.fromRadar;s.scope='all';render()};
  const choose=(k,v)=>{s[k]=v;render()};
  const pill=(title,selected,fn)=>{const el=btn(title,fn,'text pr-choice');el.setAttribute('aria-pressed',String(selected));return el};
  const tabs=Object.keys(label).map(k=>pill([label[k],small(peerCount(k))],kind===k,()=>{Object.assign(s,{rosterWord:'',rosterSite:'',scope:'all',rosterErrors:false,rosterKind:k});render()}));
  const platforms=[...new Set(group.map(x=>x.platform).concat(kind==='author'?['xhs','douyin','bili','sph']:[]))].sort((a,b)=>rank({platform:a})-rank({platform:b}));
  const platformBtns=['',...platforms].map(k=>pill((k?display(k):'全部')+' '+group.filter(p=>!k||p.platform===k).length,(s.rosterSite||'')===k,()=>choose('rosterSite',k)));
  const query=inp(s.rosterWord||'','搜索名称或平台',()=>{},'search');
  const submit=()=>choose('rosterWord',query.value.trim());
  query.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)submit()};query.onsearch=submit;
  const explanation={author:'点名字查看已收录作品。抖音精选和视频号分享链接单独列出。',sub:'按频道订阅，包含播客、周刊和公开订阅源。',share:'只更新这条作品，无法自动获取同一作者的新作。',digest:'按来源更新，同一榜单里的作者不会自动加入追踪。'};
  const errors=group.filter(hasIssue).length;


  const restore=async()=>{s.scope='all';s.rosterSite=s.rosterWord='';s.rosterErrors=false;await DY.rpc('center.manage',{restore:true});await load()};
  const byPeer=new Map();
  for(const r of d.rows)if(r.kind==='peer'){
    const bucket=byPeer.get(r.owner)||[];bucket.push(r);byPeer.set(r.owner,bucket);
  }
  const rows=list.map(p=>{
   const works=byPeer.get(p.id)||[],last=latest(p,'list'),measured=latest(p,'metrics');
   const open=()=>{s.manage=false;s.site='';s.scope='all';s.peersView={mode:'ideas',key:'likeN',range:'all',latest:false};switchTo('peer',p.id)};
   const time=last?.at||works.map(r=>r.at).filter(Boolean).sort().at(-1);
   const options=()=>{
    const action=(title,fn)=>btn(title,()=>{DY.closeModal();return fn()},'text');
    modal(p.name,[
     small([source(p.platform),p.tag].filter(Boolean).join(' · ')),
     last&&!last.ok?node('small','warn',last.error):null,
     measured?small(measured.ok?'复测 '+measured.count+' 条 · '+tm(measured.at):measured.error):null,
     div('pc-options',[
      action('查看作品',open),link('打开来源',p.url),
      p.platform==='bili'&&works.length&&!d.progress&&!starting?action('复测近 '+Math.min(10,works.length)+' 条播放',()=>collect('peer',p.id,'metrics')):null,
      action('停止跟踪',()=>remove('peer',p))
     ])])
   };
   const extra=btn('•••',options,'text pc-more');extra.setAttribute('aria-label',p.name+' 的更多操作');
   const category=sel(p.group||(['feed','bili'].includes(p.platform)?'ai':'other'),peerGroups.slice(2),v=>safe(async()=>{await DY.rpc('center.manage',{type:'peer',move:p.id,group:v});await load()}),'调整博主分组');
   const name=btn(p.name,open,'text pc-person');name.title=p.name;
   const problem=btn(/登录/.test(last?.error)?'需确认登录':/识别/.test(last?.error)?'未读到作品':'查看原因',options,'text pc-warning');problem.title=last?.error||'查看异常';
   return div('pr-entry',[node('span','pr-site pr-'+p.platform,display(p.platform)),name,category,span(fmt(works.length)),hasIssue(p)?problem:span(time?tm(time):'尚未采集'),row(btn('更新',()=>collect('peer',p.id),'text collect'),extra)])
  });
  return [
   div('dc-line pr-header',[row(btn('返回',back,'text','ChevronLeft'),node('h2','','我的追踪'),small('共 '+d.peers.length+' 个来源')),
    row(btn('恢复推荐',restore,'text'),btn('添加博主',addPeer,'primary','Plus'))]),
   div('dc-task',[]),
   div('pr-tabs',tabs),
   div('dc-line pr-note',[small(explanation[kind]),errors?pill('上次更新未成功 '+errors,!!s.rosterErrors,()=>choose('rosterErrors',!s.rosterErrors)):null]),
   div('dc-line pr-tools',[div('pr-platforms',platformBtns),row(sel(s.scope,peerGroups,v=>choose('scope',v),'博主分组'),query,btn('查找',submit),s.rosterWord?btn('清除',()=>choose('rosterWord',''),'text'):null)]),
   div('pr-entry pr-head',['平台',kind==='author'?'博主名称':'来源名称','分组','作品数','上次更新',list.length?btn('更新所列 '+list.length+' 项',()=>collect('peer',null,null,list.map(x=>x.id)),'text collect'):'操作'].map(x=>typeof x==='string'?span(x):x)),...rows,
   list.length?null:empty(kind==='author'&&s.rosterSite==='douyin'&&!group.some(p=>p.platform==='douyin')?'暂未追踪抖音博主。公开精选在「榜单与资料」里。':'没有匹配的来源'),
   small('定时采集'+(d.auto.enabled?'已开启':'已关闭')+' · 上次更新未成功的来源仍保留原有作品。')
  ]
 }

 function searchPanel(){
   const submit=async()=>{
     if(!s.keyword.trim())throw Error('请输入关键词');
     const keywords=s.keywords;s.keywords=null;
     if(!s.platforms.length)throw Error('请选择检索平台');
     const {batch}=await DY.rpc('center.manage',{type:'query',keyword:s.keyword,keywords,platforms:s.platforms,local:s.local});
     s.owner=batch.length===1?batch[0]:'';s.hits=batch;s.word='';s.site='';s.page=1;s.since='';s.until='';await load();await collect('query',null,null,batch);
   };
   const q=inp(s.keyword,'输入要检索的关键词',v=>s.keyword=v);q.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)safe(submit)};
   return div('dc-card dc-searchbox',[
    row(btn('平台搜索',()=>{s.local=false;s.hits=null;s.site=s.owner='';s.platforms=s.platforms.filter(k=>k!=='sph');if(!s.platforms.length)s.platforms=['douyin'];render()},s.local?'chip':'chip chosen'),btn('搜同行库',()=>{s.local=true;s.hits=null;s.site=s.owner='';s.platforms=targets.slice();render()},s.local?'chip chosen':'chip')),
    row(q,btn('搜索并保存',submit,'primary collect','Search'),...['AI 编程','AI 工具实测','AI 视频','智能体'].map(t=>btn(t,()=>{q.value=s.keyword=t},'chip'))),
    row(...(s.local?targets:Object.keys(d.sites).filter(k=>!['sph','wechat'].includes(k))).map(k=>cb(source(k),s.platforms.includes(k),v=>{s.platforms=v?[...new Set([...s.platforms,k])]:s.platforms.filter(i=>i!==k)}))),
    s.local?small('仅检索已收录同行的标题和作者。视频号限已添加的作品。不会读取自有账号。'):row(small('平台搜索需公开网页可访问。视频号请使用「搜同行库」。'),...['douyin','xhs'].map(k=>btn('打开'+source(k)+'网页',()=>openPublic(k),'text'))),
    s.hits?row(small('本次检索 · '+d.queries.filter(q=>s.hits.includes(q.id)).map(q=>source(q.platform)+' '+q.keyword).join('、')),btn('查看全部检索',()=>switchTo('query'),'text')):null,
    s.hits&&!d.progress&&!starting?div('dc-flex',d.queries.filter(q=>s.hits.includes(q.id)&&latest(q)&&!latest(q).ok).map(q=>node('small','warn',source(q.platform)+' · '+latest(q).error+'。此前收录仍保留。'))):null,
    d.queries.length?row(...d.queries.filter(p=>!!p.local===!!s.local).map(p=>row(btn(source(p.platform)+' · '+p.keyword+(p.local?' · 同行库':''),()=>{s.keyword=p.keyword;s.platforms=[p.platform];switchTo('query',s.owner===p.id?'':p.id)},s.owner===p.id?'chip chosen':'chip'),btn('×',()=>remove('query',p),'text quiet')))):null
   ]);
 }
 function growthText(g){return g?g.from+' 至 '+g.to+'，间隔 '+g.hours.toFixed(1)+' 小时，新增播放 '+fmt(g.delta):'没有两次可比的跨日播放数据'}
 function details(r){
   const measures=Object.keys(fields).filter(k=>r[k]!=null);
   modal('作品详情',[b(r.title),r.likeTrace&&r.likeTrace.first.at!==r.likeTrace.last.at?small('点赞变化 · '+tm(r.likeTrace.first.at)+'  '+fmt(r.likeTrace.first.n)+' → '+tm(r.likeTrace.last.at)+'  '+fmt(r.likeTrace.last.n)):r.playN!=null?small(growthText(StudioStats.growth(r))):null,small([source(r.platform),r.name,r.author,r.time,r.minutes?r.minutes+' 分钟':''].filter(Boolean).join(' · ')),
    row(r.url?link('打开原文',r.url):null,r.profile&&r.author?btn('跟踪这位博主',()=>{DY.closeModal();addPeer(r)},'text'):null),
    r.digest?small('AI 情报站 · '+r.issue+' 期。此日期是榜期，未核实发布日期。'):null,r.archive?small('来自公开资料的历史引用，未在平台实时核验，不计入增长。'):null,
    r.platform==='sph'&&r.kind==='peer'?btn('查看该作者已收录作品',()=>{DY.closeModal();s.radar=false;s.peersView??={};s.site='sph';s.scope='all';s.word=r.author;s.owner=s.since=s.until='';s.page=1;s.peersView.mode='ideas';render()},'text'):null,
    r.local?small('同行库检索 · '+r.originMethod+' · 原采集 '+tm(r.originAt)):null,
    r.visibility==='restricted'?small('后台标记为受限或待审，部分指标可能未展示。'):null,
    ...Object.entries(r.evidence||{}).map(([key,src])=>small(fields[key]+' · '+src)),
    small('首次收录 '+tm(r.first)+' · 最近采集 '+tm(r.at)+' · '+r.method),
    row(...measures.map(k=>div('dc-value',[small(fields[k]),b(val(r,k))]))),
    measures.length&&!Object.keys(r.points||{}).length?null:measures.length?grid(['快照日期',...measures.map(k=>fields[k])],Object.entries(r.points||{}).reverse().map(([dt,x])=>[dt,...measures.map(k=>val(x,k))])):small('来源没有显示互动指标。'),
    small('上方保留各字段最近一次有效值。快照中的横线表示当天未取得该项。')]);
 }
 function pickRows(){
   return d.rows.filter(r=>r.kind===s.tab&&include(r)&&(!(s.tab==='query'&&s.hits)||s.hits.includes(r.owner))&&(!s.owner||r.owner===s.owner)&&(!s.site||r.platform===s.site)&&
     (!s.since||r.time&&r.time.slice(0,10)>=s.since)&&(!s.until||r.time&&r.time.slice(0,10)<=s.until)&&
     norm([r.title,r.author,r.name].join(' ')).includes(norm(s.word)))
    .sort((a,b)=>['time','at'].includes(s.order)?String(b[s.order]).localeCompare(a[s.order])||b.at.localeCompare(a.at):(b[s.order]??-1)-(a[s.order]??-1));
 }

 function analysis(rows){
  const sample=rows.slice(0,50);const counts=new Map();
  for(const r of rows)for(const token of new Set(r.title.match(/(?:[A-Za-z][A-Za-z0-9.+-]{1,20}|智能体|大模型|编程|视频|图像|工具|教程|工作流|自动化|提示词|开源|实测|剪辑)/gi)?.map(x=>x.toUpperCase())))counts.set(token,(counts.get(token)||0)+1);
  const top=[...counts].sort((a,b)=>b[1]-a[1]).slice(0,12);
  const result=div('dc-prose',[]);
  modal('选题与复盘',[
    b('标题高频词 · '+rows.length+' 条'),row(...top.map(([k,n])=>btn(k+'  '+n,()=>{s.word=k;s.page=1;DY.closeModal();render()},'chip'))),
    small('点击词条筛选。高频只表示出现次数，不代表热度。'),
    b('AI 复盘'),small('点击下方按钮将把当前排序前 '+sample.length+' 条标题、平台、日期和指标发送给运行设置中配置的模型，不发送账号名称或链接。'),
    btn('确认发送并分析',async()=>{result.textContent='正在分析…';try{const r=await DY.rpc('center.ai',{confirmed:true,ids:sample.map(r=>r.id)});result.textContent=r.text}catch(e){result.textContent=e.message}},'primary','Sparkles'),result]);
 }
 // Peer browsing has different populations for cumulative metrics, growth and ideas.
 function peerLibrary(){
  const peers=d.rows.filter(r=>r.kind==='peer'&&include(r));
  const authors=[...new Map(peers.map(r=>[r.owner,r.name+' · '+source(r.platform)])).entries()];
  const sites=[...new Set(peers.map(r=>r.platform))];
  const growth=new Map();
  for(const r of peers){const g=StudioStats.growth(r);if(g)growth.set(r,g)}
  const modes=[['ideas','全部作品','BookOpen'],['rank','作品排行','ChartColumn'],['rise','播放增长','ChartNoAxesCombined']];
  const p=s.peersView??={mode:'ideas',key:'likeN',range:'all',latest:false};
  const metrics=['playN','likeN','saveN','shareN','commentN','reads',...Object.keys(fields).filter(k=>!['playN','likeN','saveN','shareN','commentN','reads'].includes(k))].filter(k=>peers.some(x=>(!s.site||x.platform===s.site)&&Number.isFinite(x[k])));
  if(!metrics.includes(p.key))p.key=metrics[0]||'playN';
  if(!metrics.length||s.owner&&!peers.some(x=>x.owner===s.owner&&Number.isFinite(x[p.key])))p.mode='ideas';
  const results=div('pc-results',[]),views=div('pc-views',[]),active=div('pc-active',[]);
  const update=()=>{s.page=1;draw()};
  const choose=mode=>{p.mode=mode;update()};
  const clear=()=>{Object.assign(s,{word:'',owner:'',site:'',since:'',until:'',page:1,scope:'all'});Object.assign(p,{range:'all',key:'playN',latest:true});render()};
  const groups=peerGroups;
  const group=sel(s.scope,groups,v=>{s.scope=v;switchTo('peer')},'博主分组');
  const word=inp(s.word,'搜索标题或博主',v=>{s.word=v;update()},'search');
  const date=n=>new Date(Date.now()+28800000-n*86400000).toISOString().slice(0,10);
  const format=x=>Number(x).toLocaleString('zh-CN',{maximumFractionDigits:1});
  const day=t=>t?.slice(0,10)||'日期未知';
  const setLabel=(el,label)=>{el.title=label;el.setAttribute('aria-label',label);return el};
  const selectText=(label,select,cls='')=>node('label','pc-select '+cls,[label,DY.glyph('ChevronDown',15),select]);
  const navigation=selectText('对标作品',sel('peer',Object.entries(tabs),v=>switchTo(v),'切换采集页面'),'pc-heading');
  const filter=btn('筛选',filters,'text pc-filter','ListFilter');
  let current=[];
  function filters(){
   const values={owner:s.owner,site:s.site,since:s.since,until:s.until};
   const field=(label,item)=>node('label','pc-field',[span(label),item]);
   const start=inp(values.since,'起始日期',v=>values.since=v,'date'),end=inp(values.until,'结束日期',v=>values.until=v,'date');
   const range=sel(!values.since&&!values.until?'all':p.range==='all'?'custom':p.range,[['all','全部时间'],['7','近 7 天'],['30','近 30 天'],['90','近 90 天'],['custom','自定义日期']],v=>{
    if(v==='custom')return;
    start.value=values.since=v==='all'?'':date(+v-1);
    end.value=values.until=v==='all'?'':date(0)
   },'按发布日期筛选');
   for(const el of [start,end])el.addEventListener('input',()=>range.value='custom');
   const err=node('small','warn','');
   modal('筛选作品',[div('pc-filter-fields',[
    field('博主',sel(s.owner,[['','全部博主'],...authors],v=>values.owner=v,'选择博主')),
    field('平台',sel(s.site,[['','全部平台'],...sites.map(k=>[k,source(k)])],v=>values.site=v,'选择平台')),
    field('发布时间',range),div('pc-dates',[start,span('至'),end]),err
   ])],[{label:'清除筛选',onClick:()=>{Object.assign(s,{owner:'',site:'',since:'',until:''});p.range='all';update()}},
   {label:'应用',primary:true,onClick:()=>{
    if(values.since&&values.until&&values.since>values.until){err.textContent='开始日期不能晚于结束日期';return true}
    Object.assign(s,values);p.range=range.value;s.page=1;if(s.site)p.mode='ideas';render()
   }}])
  }
  function more(){
   const item=(label,fn,icon)=>btn(label,()=>{DY.closeModal();return fn()},'text',icon);
   modal('更多操作',[div('pc-options',[
    current.length?item('选题复盘',()=>analysis(current),'Sparkles'):null,
    current.length?item('导出当前结果',()=>xlsx({filtered:true,ids:current.map(r=>r.id)}),'ArrowUpFromLine'):null,
    item('全部导出',()=>xlsx(),'ArrowUpFromLine'),item('运营分析',()=>DY.openTab('insights'),'ChartColumn'),
    item('添加博主',addPeer,'Plus'),item('采集记录与每日设置',()=>switchTo('settings'),'Clock')
   ]),small(d.peerWatch?.enabled?'小红书后台更新已开启':d.auto.enabled?'每天 '+d.auto.at+' 自动更新':'定时采集已关闭')])
  }
  const manage=rosterBtn();
  const grouped=s.scope!=='all'||!!s.site||!!s.owner,batch=d.peers.filter(x=>include(x)&&(!s.site||x.platform===s.site)&&(!s.owner||x.id===s.owner)).map(x=>x.id);
  const main=btn(grouped?'更新所选':'更新全部',()=>!batch.length?publicSources():grouped?collect('peer',null,null,batch):collect('peer'),'primary collect','RefreshCw');
  main.title='更新'+(grouped?'本组':'全部')+' '+batch.length+' 个来源';
  const warning=d.failures?.length?btn(d.failures.length+' 项待处理',()=>switchTo('settings'),'text pc-warning','CircleAlert'):null;
  const header=div('dc-line pc-top',[navigation,div('pc-actions',[warning,manage,main,setLabel(btn('•••',more,'text pc-more'),'更多操作')])]);
  const toolbar=div('pc-toolbar',[views,div('pc-tools',[div('pc-search',[DY.glyph('Search',16),word]),selectText(groups.find(([k])=>s.scope===k)?.[1]||'全部分组',group),filter])]);
  function chips(){
   const tag=(label,fn)=>btn([label,DY.glyph('X',13)],()=>{fn();update()},'text pc-tag');
   active.replaceChildren(...[
    s.owner?tag(authors.find(([id])=>id===s.owner)?.[1]||'已选博主',()=>s.owner=''):null,
    s.site&&!targets.includes(s.site)&&s.site!=='bili'?tag(source(s.site),()=>s.site=''):null,
    s.since||s.until?tag((s.since||'不限')+' 至 '+(s.until||'不限'),()=>{s.since=s.until='';p.range='all'}):null
   ].filter(Boolean));
  }
  const compact=(x,label)=>Number.isFinite(x)&&Math.abs(x)>=10000?fmt(x/10000)+'万':label;
  const measure=(r,k)=>node('span','pc-value',compact(r[k],val(r,k)),{title:val(r,k)});
  const primary=(x,max,label,full)=>node('div','pc-primary',[
   div('pc-track',[node('i','',null,{style:'width:'+Math.min(100,Math.max(0,x/(max||1)*100))+'%'})]),b(label)
  ],{title:full});
  const title=r=>{
   const icon=r.platform==='bili'?node('img','',null,{src:'/ui/platforms/bili.png',alt:'哔哩哔哩'}):DY.glyph(r.platform==='podcast'?'Radio':'Newspaper',15);
   return div('pc-copy',[node('span','pc-name',r.title||'无标题',{title:r.title||''}),div('pc-sub',[icon,span((r.author||r.name||source(r.platform))+(r.archive?' · 历史引用':'')),small(day(r.time)+(r.minutes?'  ·  '+r.minutes+' 分钟':''))])])
  };
  function draw(){
   const raw=pickRows(),preferred=new Map();
   for(const x of raw){const k=x.url||x.id,old=preferred.get(k);if(!old||old.archive&&!x.archive)preferred.set(k,x)}
   const rows=raw.filter(x=>preferred.get(x.url||x.id)===x);
   const rank=rows.filter(x=>Number.isFinite(x[p.key])).sort((a,b)=>b[p.key]-a[p.key]||String(b.time||'').localeCompare(a.time||''));
   const rise=rows.filter(x=>growth.has(x)).sort((a,b)=>growth.get(b).rate-growth.get(a).rate);
   const ideas=rows.slice().sort((a,b)=>String(b[p.latest?'time':'at']||'').localeCompare(a[p.latest?'time':'at']||''));
   const set={rank,rise,ideas};
   const entries=set[p.mode],isRank=p.mode==='rank',isRise=p.mode==='rise';
   current=entries;chips();
   views.replaceChildren(...modes.map(([key,label])=>{
    const t=btn([label,small(fmt(set[key].length))],()=>choose(key),'text pc-view');
    t.setAttribute('aria-pressed',String(key===p.mode));return t
   }));
   const pageCount=Math.max(1,Math.ceil(entries.length/15));s.page=Math.max(1,Math.min(s.page,pageCount));
   const start=(s.page-1)*15,part=entries.slice(start,start+15);
   const latest=entries.map(r=>r.at).filter(Boolean).sort().at(-1);
   const keyLabel=fields[p.key];
   const cols=['playN','likeN','saveN','shareN','commentN','reads'].filter(k=>k!==p.key&&entries.some(x=>Number.isFinite(x[k]))).slice(0,2);
   const sort=isRank&&metrics.length?selectText((['playN','likeN','shareN','saveN','commentN','reads','bullet','expose'].includes(p.key)?'累计':'')+keyLabel,sel(p.key,metrics.map(k=>[k,'按'+fields[k]+'排行']),k=>{p.key=k;update()},'排行指标'),'pc-sort'):isRise?span('日均新增播放'):selectText(p.latest?'最新发布':'最近采集',sel(p.latest?'time':'at',[['time','最新发布'],['at','最近采集']],k=>{p.latest=k==='time';update()},'选题排序'),'pc-sort');
   const note=isRank?(entries.length&&entries.every(r=>r.platform==='bili')?'当前榜单均为 B 站作品':'仅含已取得'+keyLabel+'数据的作品')+(latest?'　最近采集 '+tm(latest):''):isRise?'按最近两次跨日采集估算日均新增，'+rise.filter(r=>growth.get(r).delta>0).length+' 条播放量上升。':'包含全部匹配作品，按'+(p.latest?'发布时间':'采集时间')+'排序';
   const labels=isRank?cols.map(k=>btn(fields[k],()=>{p.key=k;update()},'text pc-switch')):isRise?[span('新增播放'),span('采集区间')]:[span('来源')];
   const layout='pc-row pc-'+p.mode+' pc-count-'+cols.length;
   const heading=div(layout+' pc-labels',[span(isRank||isRise?'排名':'序号'),span(isRank||isRise?'作品与博主'+(entries.length&&entries.every(r=>r.platform==='bili')?' · B 站':''):'选题与博主'),sort,...labels,span('')]);
   if(!entries.length){
    const issue=s.owner&&d.logs.find(x=>x.kind==='peer'&&x.id===s.owner);
    const who=issue&&d.peers.find(x=>x.id===issue.id);
    if(issue&&!issue.ok&&who){results.replaceChildren(div('pc-empty',[b(who.name),span(issue.error),row(homesButton(who),btn('重新读取',()=>collect('peer',who.id),'collect'),btn('全部作品',clear,'text'))]));return}
    results.replaceChildren(heading,div('pc-empty',[DY.glyph('Inbox',24),b(ideas.length?(isRise?'没有跨日播放记录':'这些作品没有'+keyLabel+'数据'):'没有符合筛选条件的作品'),ideas.length?btn('查看 '+ideas.length+' 条匹配选题',()=>choose('ideas'),'text'):btn('清空筛选',clear,'text')]));
    return
   }
   const top=isRise?growth.get(entries[0]).rate:entries[0][p.key];
   const lines=part.map((r,i)=>{
    const g=growth.get(r),index=start+i+1;
    const position=node('span','pc-index'+(index<=3&&(isRank||isRise)?' first':''),String(index).padStart(2,'0'));
    const numbers=isRank?[primary(r[p.key],top,compact(r[p.key],val(r,p.key)),val(r,p.key)),...cols.map(k=>measure(r,k))]:
    isRise?[primary(g.rate,top,(g.rate>0?'+':'')+format(g.rate),format(g.rate)+' / 日'),span((g.delta>0?'+':'')+fmt(g.delta)),node('span','pc-period',g.from.slice(5)+' 至 '+g.to.slice(5),{title:g.from+' 至 '+g.to+' · '+format(g.hours)+' 小时'})]:
    [span(p.latest?day(r.time):tm(r.at)),span(source(r.platform))];
    const copy=title(r);
    if(!isRise&&!isRank&&p.latest)copy.querySelector('small').textContent=r.minutes?r.minutes+' 分钟':'';
    if(!isRise&&!isRank&&targets.includes(r.platform))copy.querySelector('small').textContent=['likeN','saveN','shareN','commentN','heart'].filter(k=>Number.isFinite(r[k])).map(k=>fields[k]+' '+val(r,k)).join('　')||'未显示互动数';
    return node('button',layout+' pc-work',[position,copy,...numbers,DY.glyph('ChevronRight',16)],{type:'button',onclick:()=>safe(()=>details(r)),'aria-label':'查看详情 '+r.title})
   });
   const jump=v=>{s.page=v;draw();toolbar.scrollIntoView({block:'start',behavior:'instant'})};
   const paging=row(small('第 '+s.page+' / '+pageCount+' 页'),s.page>1?btn('上一页',()=>jump(s.page-1)):null,s.page<pageCount?btn('下一页',()=>jump(s.page+1)):null);
   results.replaceChildren(heading,...lines,div('dc-line pc-foot',[small(note),paging]));
  }
  draw();
  return [header,div('dc-task',[]),accessStrip(peers,p),toolbar,active,results]
 }
 function library(){
  const base=d.rows.filter(r=>r.kind===s.tab&&include(r)&&(s.tab!=='query'||!!r.local===!!s.local)),owners=[...new Map(base.map(r=>[r.owner,r.name+(s.tab==='query'?' · '+source(r.platform):'')])).entries()];
  const contents=div('dc-contents',[]);
  const repaint=()=>{s.page=1;draw()};
  function draw(){
   const rows=pickRows().filter(x=>s.tab!=='query'||!!x.local===!!s.local);
   const coverage=StudioStats.coverage(rows);
   const growthMode=s.order==='growth'&&!s.group;
   if(growthMode)rows.sort((a,b)=>(StudioStats.growth(b)?.rate??-1)-(StudioStats.growth(a)?.rate??-1));
   let entries=rows;
   if(s.tab==='query'&&!s.owner&&!s.group){
     const byURL=new Map();for(const r of rows)if(!byURL.has(r.url||r.id))byURL.set(r.url||r.id,r);
     entries=[...byURL.values()];
   }
   if(s.group){
    const m=new Map();for(const r of rows){const k=norm(r.title)||r.id;if(!m.has(k))m.set(k,[]);m.get(k).push(r)}
    entries=[...m.values()].filter(l=>new Set(l.map(x=>x.platform)).size>1);
   }
   if(growthMode)entries=entries.filter(r=>StudioStats.growth(r));
   const total=Math.max(1,Math.ceil(entries.length/15));s.page=Math.min(total,Math.max(1,s.page));
   const part=entries.slice(15*(s.page-1),15*s.page);
   const metricKeys=Object.keys(fields).filter(k=>rows.some(r=>r[k]!=null));
   if(metricKeys.includes(s.order))metricKeys.unshift(...metricKeys.splice(metricKeys.indexOf(s.order),1));
   const shown=metricKeys.slice(0,4);
   const lines=part.map(r=>s.group?[
    b(r[0].title),span(r.map(x=>source(x.platform)).join(' / ')),btn('对比',()=>modal('同标题作品',[b(r[0].title),grid(['平台','账号','阅读','播放','点赞','评论','收藏'],r.map(x=>[source(x.platform),x.name,...['reads','playN','likeN','commentN','saveN'].map(k=>fmt(x[k]))]))]),'text')
   ]:[btn(r.title,()=>details(r),'dc-title'),div('dc-meta',[b(r.kind==='peer'?r.name:r.author||(r.local?'未标明作者':r.name)),small(source(r.platform)+(r.archive?' · 历史引用':r.local?' · 同行库':'')+(r.minutes?' · '+r.minutes+' 分钟':''))]),span(r.time?.slice(0,10)||'—'),...(growthMode?[growthText(StudioStats.growth(r))]:[]),...shown.map(k=>val(r,k)),btn('详情',()=>details(r),'text')]);
   const selected=s.group?entries.flat():entries;
   const count=s.group?entries.length+' 组同题作品':fmt(entries.length)+' 条作品';
   contents.replaceChildren(div('dc-line mx-library-head',[row(node('h3','',count),small(s.group?'跨平台对照':(s.tab==='query'?'命中 '+coverage.hits+' 次，已去重　':'')+'有播放数据 '+coverage.plays+' 条，跨日可比 '+coverage.comparable+' 条')),
    row(selected.length?btn('选题复盘',()=>analysis(selected),'text','Sparkles'):null,selected.length?btn('导出筛选',()=>xlsx({filtered:true,ids:selected.map(r=>r.id)}),'text'):null)]),
    growthMode?small(coverage.comparable?'按最近两次测量的日均新增排序':'请在不同日期更新同一来源，缺失或下降的计数不参与排序。'):'',
    grid(s.group?['作品标题','分发平台','操作']:['作品标题','作者 / 来源','发布时间',...(growthMode?['增量与间隔']:[]),...shown.map(k=>fields[k]),'操作'],lines),
    div('dc-line',[small('第 '+s.page+' / '+total+' 页'),row(s.page>1?btn('上一页',()=>{s.page--;draw()}):null,s.page<total?btn('下一页',()=>{s.page++;draw()}):null)]));
  }
  draw();
  return div('dc-card',[
   div('dc-filters',[
    inp(s.word,'筛选标题或作者',v=>{s.word=v;repaint()}),
    sel(s.owner,[['','全部来源'],...owners],v=>{s.owner=v;s.hits=null;s.page=1;render()},'按来源筛选'),
    sel(s.site,[['','全部平台'],...[...new Set(base.map(r=>r.platform))].map(k=>[k,source(k)])],v=>{s.site=v;repaint()},'平台'),
    inp(s.since,'开始日期',v=>{s.since=v;repaint()},'date'),inp(s.until,'结束日期',v=>{s.until=v;repaint()},'date'),
    sel(s.order,[['time','最新发布'],['at','最近采集'],['growth','跨日播放增速'],...Object.entries(fields).map(([k,v])=>[k,v+'优先'])],v=>{s.order=v;repaint()},'排序'),
    btn('重置',()=>{s.order='time';switchTo(s.tab)},'text')]),
    s.tab==='mine'?row(cb('跨平台对比同标题作品',s.group,v=>{s.group=v;repaint()}),btn('导入平台报表',importPanel,'text'),btn('下载模板',()=>xlsx({template:true}),'text')):null,contents]);
 }
 function importPanel(){
   let id=d.accounts[0]?.id;
   if(!id)throw Error('请先添加账号');
   const file=node('input','dc-field',null,{type:'file',accept:'.csv,.xlsx'});
   modal('导入平台报表',[small('选择对应账号，导入 CSV 或 XLSX 首张表。需有作品标题列，建议同时保留链接和发布时间。仅接受 5 MB 内的报表。'),sel(id,d.accounts.map(a=>[a.id,a.name+' · '+source(a.platform)]),x=>id=x,'所属账号'),file,btn('导入并合并',async()=>{
     const f=file.files[0];if(!f||f.size>5242880)throw Error('请选择不超过 5 MB 的文件');
     const content=await new Promise((ok,bad)=>{const r=new FileReader();r.onload=()=>ok(r.result.split(',')[1]);r.onerror=bad;r.readAsDataURL(f)});
     const v=await DY.rpc('center.import',{id,content,xlsx:/\.xlsx$/i.test(f.name)});
     DY.closeModal();DY.toast('合并 '+v.count+' 条，新增 '+v.added+' 条');await load();
   },'primary')]);
 }
 function trend(a){
  const points=d.history.filter(h=>h.accountId===a.id).sort((a,b)=>b.day.localeCompare(a.day));
  modal(a.name+' · 每日快照',[small('只记录当天读到的账号指标，同天多次采集按字段更新。'),grid(['日期','粉丝','获赞','作品','累计播放','累计阅读','累计收益'],points.map(x=>[x.day,...['fans','likes','works','plays','reads','income'].map(k=>fmt(x[k]))]))]);
 }
 const labels={fans:'粉丝',likes:'获赞',works:'作品',plays:'播放',reads:'阅读',income:'收益'};
 function identity(x){
  const item=(x.kind==='mine'?d.accounts:x.kind==='peer'?d.peers:d.queries).find(q=>q.id===x.id);
  return (item?source(item.platform)+' · ':'')+x.name
 }
 function describe(x){
   if(!x)return '未采集';
   if(!x.ok)return x.cancelled?'已停止':(x.error||'未完成')+' · '+(x.retryable?'可重试':/登录|验证/.test(x.error)?'需本人验证':x.kind==='mine'?'检查平台或导入报表':'核对公开来源');
   if(x.fields)return (x.quality||'')+' · 读到 '+x.fields.map(k=>labels[k]).join('、');
   return [x.quality,x.coverage?.expected>x.count?'已读 '+x.count+' / '+x.coverage.expected+' 条，尚差 '+(x.coverage.expected-x.count)+' 条':x.count+' 条',x.coreCount!=null?'核心指标 '+x.coreCount+'/'+x.count:'',x.withMetrics!=null?x.withMetrics+' 条含指标':'',x.coverage?.reason,x.coverage?.details?'分析页补充 '+x.coverage.details+' 个值':'',x.coverage?.note].filter(Boolean).join(' · ');
 }
 function inspectAccount(a){
   const st=a.stats||{},mine=d.rows.filter(x=>x.kind==='mine'&&x.owner===a.id);
   const sample=mine.slice().sort((a,b)=>b.time.localeCompare(a.time)).slice(0,10);
   modal(a.name+' · 采集核对',[
    small('概览和作品分开读取。旧值保留，未取得的字段显示横线。'),
    grid(['账号指标','最近有效值','读取时间','最近一轮'],Object.keys(labels).map(k=>[labels[k],val(st,k),tm(st.times?.[k]),latest(a,'stats')?.ok&&st.measured?.includes(k)?'已读取':'未更新'])),
    st.fanPeriod?small('粉丝数据所示日期 '+st.fanPeriod+'，平台简写保留原精度。'):null,
    b('最近作品 · 共 '+mine.length+' 条'),
    grid(['作品指标','有有效值','暂缺'],Object.keys(fields).filter(k=>mine.some(r=>r[k]!=null)||['likeN','commentN','shareN','saveN'].includes(k)).map(k=>{const n=mine.filter(r=>r[k]!=null).length;return [fields[k],n+' / '+mine.length,mine.length-n]})),
    small(describe(latest(a,'works'))),
    grid(['作品','发布日期','阅读','播放','点赞','收藏'],sample.map(r=>[r.url?link(r.title,r.url):span(r.title),r.time||'—',...['reads','playN','likeN','saveN'].map(k=>fmt(r[k]))])),
    row(...['stats','works'].map(k=>a.supported?btn(k==='stats'?'只更新概览':'只更新作品',()=>{DY.closeModal();return collect('mine',a.id,k)},'collect'):null))
   ]);
 }
 function chooseAccounts(){
  const all=d.accounts.filter(a=>a.supported&&a.login);
  const selected=new Set(all.filter(a=>![latest(a,'stats'),latest(a,'works')].some(l=>l&&!l.ok&&/登录|验证|昵称|受限/.test(l.error))).map(a=>a.id));
  const list=div('ri-picker',[]),run=btn('',async()=>{
   if(!selected.size)throw Error('请至少选择一个账号');
   DY.closeModal();await collect('mine',null,null,[...selected])
  },'primary collect');
  const count=()=>{run.textContent='开始采集 · '+selected.size+' 个账号';run.disabled=!selected.size};
  function paint(){
   list.replaceChildren(...d.accounts.map(a=>{
    const check=cb(source(a.platform)+' · '+a.name+(a.login?'':' · 待登录'),selected.has(a.id),on=>{if(on)selected.add(a.id);else selected.delete(a.id);count()});
    check.querySelector('input').disabled=!all.includes(a);return check
   }));count()
  }
  paint();
  modal('选择采集账号',[small('本次只读取勾选账号的概览和作品，不会更改每日计划。上次需验证或昵称不符的账号默认不选。'),row(btn('全选可用账号',()=>{all.forEach(a=>selected.add(a.id));paint()},'text'),btn('清空选择',()=>{selected.clear();paint()},'text')),list,row(run,btn('取消',()=>DY.closeModal()))]);
 }

 function accounts(){
  return panel('我的账号',[
    small('概览核心项为粉丝数和作品数，作品核心项为播放或阅读、点赞和评论。上次有效数据会保留，后台页面变化或权限不足时可导入报表。'),
    grid(['账号','粉丝','获赞','作品数','统计 / 作品','最近结果','操作'],d.accounts.map(a=>{
     const st=a.stats||{},l=latest(a,'stats'),w=latest(a,'works'),msg=[l,w].filter(x=>x&&!x.ok).map(x=>x.error);
     return [div('dc-meta',[b(a.name),small(source(a.platform)+(a.login?'':' · 待登录'))]),st.approx?.fans?div('dc-meta',[b('约 '+st.approx.fans),small(st.fanPeriod||'平台简写')]):fmt(st.fans),fmt(st.likes),fmt(st.works),
      div('dc-meta',[small(tm(st.at)),small(tm(a.worksAt))]),
      div('dc-meta',[node('small',l&&!l.ok?'warn':'','概览 · '+describe(l)),node('small',w&&!w.ok?'warn':'','作品 · '+describe(w))]),
      row(btn('核对',()=>inspectAccount(a),'text'),btn('趋势',()=>trend(a),'text'),a.supported?btn('更新',()=>collect('mine',a.id),'text collect'):null)];
    })),row(btn('导入报表',importPanel),btn('旧版数据看板',()=>DY.openTab('olddash'),'text'))],small('只读 · 不发布内容'));
 }
 function settings(){
   const p={...d.settings,at:d.auto.at,enabled:d.auto.enabled};
   return div('dc-stack',[
    panel('每日采集',[row(cb('开启',p.enabled,v=>p.enabled=v),inp(p.at,'时间',v=>p.at=v,'time'),
     sel(p.limit,[30,100,300].map(v=>[v,'每来源最多 '+v+' 条']),v=>p.limit=+v,'单次作品上限'),
     cb('包含对标',p.peers,v=>p.peers=v),cb('包含关键词',p.search,v=>p.search=v),
     btn('保存计划',async()=>{await DY.rpc('center.settings',p);DY.toast('已保存采集设置');await load()},'primary')),
     small('程序运行时每天按本机时间采集一次，默认读取自己的账号。平台的可见范围与翻页能力决定实际数量。上次计划运行 '+tm(d.auto.lastRunAt))]),
    panel('最近采集',grid(['时间','来源','状态','读取','新增','说明'],d.logs.slice(0,100).map(x=>[tm(x.at),identity(x),node('span',x.ok&&x.quality!=='部分读取'&&x.quality!=='仅收录标题'?'good':'warn',x.quality||'未完成'),fmt(x.count),fmt(x.added),describe(x)])) )
   ]);
 }
 function radarView(){
  const model=d.radar,byId=new Map(d.rows.map(x=>[x.id,x])),site=s.rsite||'',view=s.rview||'hot';
  const ranked=['hot','rising'].includes(view);
  const rule='近 30 天 · '+fmt(model.minLikes)+' 赞起';
  const labels={hot:'高赞',rising:'趋势',videos:'追踪作品',recent:'最新发现',daily:'今日精选',catalog:'已收录'};
  
  const term=norm(s.rfilter||'');
  const list=k=>(model[k]||[]).map(id=>byId.get(id)).filter(x=>x&&(!site||x.platform===site)&&(!term||[x.author,x.title,x.name].some(t=>norm(t).includes(term))));
  const apply=()=>{s.rfilter=box.value.trim();s.rdraft=null;s.rlimit=20;render()};
  const box=inp(s.rdraft??s.rfilter??'','标题或作者',v=>{s.rdraft=v});box.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)apply()};
  const filter=div('rd-filter',[box,btn('筛选',apply,'text'),s.rfilter?btn('清除',()=>{s.rfilter='';s.rdraft=null;s.rlimit=20;render()},'text'):null]);
  const paste=()=>{
   const area=node('textarea','dc-field rd-paste',null,{placeholder:'https://weixin.qq.com/sph/…','aria-label':'视频号分享链接'});
   modal('批量收录视频号作品',[small('每行一个公开作品链接，最多 20 条。已有链接仅更新，不重复收录。'),area,
    btn('收录并读取',async()=>{
     const result=await DY.rpc('center.manage',{shares:area.value});
     DY.closeModal();s.rfilter='';s.rsite='sph';s.rview='videos';s.rlimit=20;
     DY.toast('新加 '+result.added.length+' 条，重复 '+result.duplicates+' 条');
     await load();await collect('peer',null,null,result.batch);
    },'primary collect')])
  };
  const verify=()=>DY.rpc('center.verify',{platform:site});
  const inspectErrors=()=>modal('未更新的来源',failed.map(x=>div('rd-problem',[b(x.name),small(tm(x.at)+' · '+x.error)])));
  
  const rows=list(view),shown=rows.slice(0,s.rlimit||20);
  const change=(k=site,t=view)=>{if(s.rsite!==k){s.rfilter='';s.rdraft=null}s.rsite=k;s.rview=t;s.rlimit=20;render()};
  const choice=(label,selected,fn)=>{const el=btn(label,fn,'text rd-choice');el.setAttribute('aria-pressed',String(selected));return el};
  const sites=['','xhs','douyin','sph'].map(k=>choice(k?source(k):'全部平台',k===site,()=>change(k,view)));
  const library=()=>{s.radar=false;s.manage=false;switchTo('peer')};
  const card=(r,i)=>{
   const gain=gainFor(r);
   const tracked=d.peers.some(p=>r.profile&&p.url===r.profile);
   const date=r.digest?r.issue+' 收录':r.time||'日期未显示';
   const like=r.measured?.includes('likeN')?val(r,'likeN'):'—';
   const title=btn(r.title,()=>details(r),'text rd-title');title.title=r.title;
   return div('rd-row',[
    node('span','rd-num',String(i+1).padStart(2,'0')),
    div('rd-work',[title,div('rd-info',[node('span','rd-platform rd-'+r.platform,source(r.platform)),span(r.author),small(r.digest?'公开精选':r.kind==='peer'?(r.platform==='sph'?'分享页':'已追踪'):r.name),r.profile&&!tracked?btn('＋ 追踪',()=>addPeer(r),'text rd-follow'):null])]),
    div('rd-date',[span((r.dateText?.endsWith('前')&&r.time?'约 ':'')+date),small(tm(r.at)+' 采集')]),
    div('rd-count',[b(like),top?div('rd-track',[node('i','',null,{style:'width:'+100*r.likeN/rows[0].likeN+'%'})]):null]),
    div('rd-count rd-gain',[b(gain==null?'—':(gain>0?'+':'')+fmt(gain)),rise?small(tm(r.likeTrace.first.at).slice(-5)+' – '+tm(r.likeTrace.last.at).slice(-5)):null]),
    div('rd-action',[btn('详情',()=>details(r),'text'),link('原文',r.url)])
   ])
  };
  const desc={catalog:'按原作链接去重。精选显示榜期，其他作品显示发布日期。',rising:'千赞视频今天至少两次读取到精确点赞数，间隔至少 2 分钟。按首次到最近一次的净增排序。',hot:'按近 30 天发布的视频累计点赞排序。',videos:'按发布日期排列。未显示日期的作品排在最后，视频号只更新单条作品，B 站请从「我的博主」查阅。',recent:'最近 7 天内发布的视频。保留未公开点赞数的作品。',daily:'AI 情报站今天收录的作品。日期为榜单日期，作品可能更早发布。'};
  
  const lookup=async()=>{let keyword='AI工具',platform=site==='douyin'?'douyin':'xhs',sort='hot';
    modal('搜索 AI 视频',[inp(keyword,'关键词',v=>keyword=v),sel(platform,[['xhs','小红书'],['douyin','抖音']],v=>platform=v,'平台'),

    small('小红书按点赞优先，只收录近 30 天发布的千赞视频。抖音读取公开检索页，需先完成平台验证。'),
    btn('保存并检索',async()=>{const {batch}=await DY.rpc('center.manage',{type:'query',keyword,platforms:[platform],sort:platform==='douyin'?'latest':sort});DY.closeModal();change(platform,platform==='xhs'?'hot':'recent');await collect('query',null,null,batch)},'primary collect')]);
  };
  const dyn=d.logs.find(l=>d.queries.some(q=>q.platform==='douyin'&&!q.local&&q.id===l.id));
  const currentIds=new Set([...d.queries.filter(q=>q.sort&&!q.local),...d.peers.filter(p=>p.digest||p.platform==='sph'||!p.archive&&['douyin','xhs'].includes(p.platform)&&p.group==='ai')].filter(x=>!site||x.platform===site).map(x=>x.id));
  const latestLog=new Map();for(const l of d.logs)if(currentIds.has(l.id)&&!latestLog.has(l.id))latestLog.set(l.id,l);
  const failed=[...latestLog.values()].filter(x=>!x.ok);
  const note=site==='sph'?'视频号仅更新已添加的作品链接，暂不支持全站检索。':site==='douyin'?(dyn?.ok?'抖音网页结果与每日精选分开展示。':'抖音网页待验证，当前可看公开精选。'):site==='xhs'?'小红书读取公开搜索和博主主页。':'小红书可直连 · 抖音提供公开精选 · 视频号仅支持分享链接';
  const w=d.peerWatch||{},monitor=!site||site==='xhs';
  const lastLog=d.logs.find(l=>l.ok&&currentIds.has(l.id));
  const top=ranked&&view==='hot',rise=view==='rising';
  const showTime=t=>t?(t<=Date.now()?'待更新':tm(t).slice(-5)):'—';
  const watchDialog=()=>{
    modal('小红书后台更新',[
     b(w.enabled?'正在监控小红书':w.reason||'后台更新已关闭'),
     span('发了么运行期间，每 15 分钟检索视频，每小时更新 AI 博主。只收录近 30 天发布且至少 1,000 赞的小红书视频。最小化或切换页面后继续。'),
     small('通过独立的公开网页会话直连读取。遇到登录或验证要求自动暂停，发布任务优先。'),
     w.lastSuccess?span('上次成功 '+tm(w.lastSuccess)+'　读取 '+w.read+' 个来源'+(w.failed?'，失败 '+w.failed+' 个':'')):null,
     w.enabled?span('下次检索 '+showTime(w.nextQuery)+'　博主更新 '+showTime(w.nextPeer)):null,
     btn(w.enabled?'关闭后台更新':w.reason?'恢复后台更新':'开启后台更新',async()=>{
      await DY.rpc('center.watch',{enabled:!w.enabled});DY.closeModal();await load()
     },w.enabled?'':'primary')
    ])
  };
  const gainFor=r=>{
   const {first:a,last:z}=r.likeTrace||{};
   if(!a||!z||r.at!==z.at||z.n!==r.likeN||!r.measured?.includes('likeN')||r.approx?.likeN||
      ![a,z].every(p=>Number.isFinite(p.n)&&Number.isFinite(Date.parse(p.at))&&new Date(Date.parse(p.at)+28800000).toISOString().slice(0,10)===model.today)||
      Date.parse(z.at)-Date.parse(a.at)<120000)return null;
   return z.n-a.n
  };
  const browse=()=>change(site,site==='sph'?'videos':site==='douyin'&&list('daily').length?'daily':'catalog');
  const headerActions=row(rosterBtn(),btn(ranked?'作品库':'返回榜单',ranked?browse:()=>change(site,'hot')),site==='sph'?btn('批量收录',paste,'','Plus'):btn('搜索视频',lookup,'text','Search'),btn(site==='douyin'&&!dyn?.ok?'更新抖音精选':site?'更新'+source(site):'立即更新',()=>collect('radar',null,site||'all'),'primary collect','RefreshCw'));
  const statusText=w.running?'小红书更新中':w.reason?'小红书已暂停':w.enabled?'小红书自动更新':'小红书自动更新已关';
  const watchLine=monitor&&d.peerWatch?row(
    btn(statusText,watchDialog,'text rd-watch '+(w.enabled?'on':w.reason?'paused':'')),
    w.reason?small(w.reason):w.enabled?small('下次检索 '+showTime(w.nextQuery)+'　博主 '+showTime(w.nextPeer)):null,
    w.enabled&&w.newTop!=null&&w.finished&&new Date(w.finished+28800000).toISOString().slice(0,10)===model.today?small('上轮新进前十 '+w.newTop+' 条'):null
  ):null;
  const rankTabs=div('rd-views',['hot','rising'].map(k=>choice([labels[k],small(fmt(list(k).length))],k===view,()=>change(site,k))));
  const libraryFilter=ranked?null:row(sel(view,['catalog','videos','recent','daily'].map(k=>[k,labels[k]+'  '+fmt(list(k).length)]),k=>change(site,k),'作品库分类'),btn('全部来源与导出',library,'text'));
  return [
   div('dc-line rd-header',[row(node('h2','',ranked?'AI 视频对标':'视频作品库'),small(ranked?rule:model.today+'　北京时间')),headerActions]),
   div('dc-line rd-nav',[ranked?rankTabs:libraryFilter,div('rd-sites',sites),filter]),
   div('dc-line rd-meta',[watchLine,row(small(lastLog?'最近成功 '+tm(lastLog.at):'暂无采集记录'),failed.length?btn(failed.length+' 项未完成',inspectErrors,'text mx-warning'):null,btn('采集记录',()=>switchTo('settings'),'text'),['douyin','sph'].includes(site)?btn(site==='douyin'?'打开抖音验证':'打开助手登录',verify,'text'):null)]),
   div('dc-task',[]),
   site==='sph'||site==='douyin'?div('rd-hint',[span(note),ranked?btn('查看作品库',browse,'text'):null]):null,
   !ranked?div('rd-hint',[span(desc[view])]):null,
   rows.length?div('rd-list '+(rise?'rd-rise':'rd-hot'),[
    div('rd-row rd-head',[span('排名'),span('视频与作者'),span(view==='daily'?'收录日期':view==='catalog'?'发布 / 收录':'发布时间'),span('累计点赞'+(top?' ↓':'')),span('今日净增'+(rise?' ↓':'')),span('查看')]),
    ...shown.map(card),
    rows.length>shown.length?btn('再看 20 条',()=>{s.rlimit=shown.length+20;render()},'rd-more'):null
   ]):div('rd-none',[b(s.rfilter?'未找到匹配作品':rise?'还没有可比较的涨赞数据':top?'近 30 天暂无千赞视频':'当前筛选暂无作品'),
    small(s.rfilter?'可以换个关键词或清除筛选。':rise?'需在今天间隔至少两分钟读到两次准确点赞数，且净增大于零。':top?'仅收录能确认近 30 天发布且累计点赞满 1,000 的视频。过往记录可在作品库查看。':note),
    row(ranked?btn('查看作品库',browse):btn('全部来源与导出',library),site!=='sph'?btn('添加博主',()=>addPeer(),'text'):null)]),
   ranked?small(rise?'按今天首次至最近一次采集的点赞净增排序，仅计两次相隔至少 2 分钟的准确数据。':'按北京时间 '+model.since+' 至 '+model.today+' 发布的视频累计点赞排序。横线表示缺少可比数据。'):null
  ]
 }


 function render(){
   if(!alive())return;
   if(d.scope==='ranks'&&!rankedView()){
     target.replaceChildren(small('正在读取作品库…'));
     const currentTarget=target;
     load().catch(e=>{
       if(alive()&&target===currentTarget)target.replaceChildren(row(small(e.message),btn('重新加载',load),btn('返回榜单',()=>{s.radar=true;s.rview='hot';s.tab='peer';render()})));
     });
     return;
   }
   if(s.tab==='peer'&&s.radar&&d.radar){target.replaceChildren(div('dc dc-root mx-library pb-clean rd',radarView()));status();return}
   const collectKind=['mine','accounts'].includes(s.tab)?'mine':s.tab;
   const title={peer:'更新全部 '+d.peers.length+' 个来源',query:'更新已存检索',mine:'选择账号采集'}[collectKind];
   const m=d.rows.filter(x=>x.kind==='mine'),peers=d.rows.filter(x=>x.kind==='peer'),q=d.rows.filter(x=>x.kind==='query');
   const counts={query:q.length,mine:m.length,accounts:d.accounts.length};
   const latestProblem=d.logs.find(l=>l.kind===collectKind&&(s.tab!=='query'||d.queries.some(q=>q.id===l.id&&!!q.local===!!s.local&&(!s.hits||s.hits.includes(l.id)))));
   const errors=d.failures?.length||0;

   if(s.tab==='peer'){target.replaceChildren(div('dc dc-root mx-library pb-clean',s.manage?peerManager():peerLibrary()));status();return}
   target.replaceChildren(div('dc dc-root mx-library',[
    div('dc-line',[row(btn('返回榜单',()=>{s.radar=true;s.rview='hot';switchTo('peer')},'text'),node('h2','','对标与采集'),small(d.auto.enabled?'每天 '+d.auto.at+' 自动更新':'定时采集关闭')),
     row(btn('运营分析',()=>DY.openTab('insights')),btn('全部导出',()=>xlsx()),title?btn(s.tab==='query'&&s.local?'更新库内检索':title,()=>collectKind==='mine'?chooseAccounts():s.tab==='query'?collect('query',null,null,d.queries.filter(q=>!!q.local===!!s.local).map(q=>q.id)):collect(collectKind),'primary collect','RefreshCw'):null)]),
    div('dc-line',[row(...Object.entries(tabs).map(([k,t])=>btn([t,counts[k]!=null?small(fmt(counts[k])):null],()=>switchTo(k),'dc-tab '+(k===s.tab?'selected':'')))),
     errors&&s.tab!=='settings'?btn(errors+' 项待处理',()=>switchTo('settings'),'text mx-warning','CircleAlert'):null]),
    div('dc-task',[]),
    s.tab==='settings'?div('dc-line',[small('账号数据覆盖 '+d.accounts.filter(a=>a.stats?.at).length+' / '+d.accounts.length+(d.auto.retry?'　网络失败重试 '+tm(d.auto.retry.at):'')),errors?btn('仅重试未完成项 · '+errors,()=>collect('retry'),'collect'):null]):null,
    latestProblem&&!latestProblem.ok&&!(s.tab==='query'&&s.hits)?row(node('small','warn',latestProblem.name+' · '+latestProblem.error),btn('查看记录',()=>switchTo('settings'),'text')):null,
    s.tab==='query'?searchPanel():null,
    s.tab==='accounts'?accounts():s.tab==='settings'?settings():library()
   ]));status();
 }
 window.drawCenter=box=>{const seed=window.searchSeed;if(seed){s.radar=false;Object.assign(s,{keywords:null,hits:null,local:false,...seed,tab:seed.tab||'query',owner:'',word:'',page:1});window.searchSeed=null}target=node('div','dc-wrap',[small('正在读取本地数据…')],{id:'mx-library'});box.append(target);load().catch(e=>{target.textContent=e.message.includes('未知方法')?'数据中心已安装。请从右下角系统托盘退出发了么，再打开桌面快捷方式加载新后台。':e.message})};
})();
