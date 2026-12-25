'use strict';
(()=>{
 const s={acc:'',filter:'open',find:'',search:'',key:'',limit:60,details:false,busy:'',queue:false,stop:false};
 const E=(tag,cls,...children)=>{const e=document.createElement(tag);if(cls)e.className=cls;for(const v of children.flat(Infinity))if(v!==null&&v!==false&&v!==undefined)e.append(v);return e};
 const d=(...x)=>E('div',...x),sp=(...x)=>E('span',...x);
 const btn=(title,fn,cls='',disabled=false)=>{const b=E('button',cls,title);b.type='button';b.disabled=!!disabled;b.onclick=fn;return b};
 const input=(hint,value,fn)=>{const i=E('input');i.type='search';i.placeholder=hint;i.setAttribute('aria-label',hint);i.value=value;i.oninput=()=>fn(i.value);return i};
 const when=t=>t?new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'尚未同步';
 const contains=(str,q)=>String(str).toLowerCase().includes(q.trim().toLowerCase());
 const draftKey=r=>'fm.comment.'+r.key;
 const draft=r=>localStorage.getItem(draftKey(r))||'';
 const pending=r=>!r.handled&&!r.answered&&!r.sending;
 const status=r=>r.answered?'已回复':r.sending?'待核实':r.handled?'已处理':r.ambiguous?'需核对':'待处理';
 const group=(rs,f)=>rs.filter(r=>({open:pending(r),all:true,question:/[?？]|怎么|请问|求|哪里|能否|如何|请教|可以吗|链接|教程|提示词/.test(r.text),star:r.star,draft:!!draft(r),done:r.handled||r.answered,check:r.sending||r.ambiguous})[f]);
 let generation=0,current;
 window.drawComments=(box,api)=>{
  const {rpc,state,toast,modal,visit,PLATFORMS,accountMark,openTab,glyph}=api;
  const stamp=++generation,root=d('ci'),ico=(id,n=16)=>glyph(id,n),plat=a=>PLATFORMS[a.platform]?.name||a.platform;
  box.replaceChildren(root);root.append(d('ci-loading','读取本机评论…'));
  const alive=()=>generation===stamp&&root.isConnected;
  let accounts=[],platforms={},rows=[],rules=[],selected,scroll=0,railTop=0;
  function scope(){return accounts.find(a=>a.id===s.acc)}
  const supported=a=>!!platforms[a.platform];
  const external=(a,url)=>{
   if(url){let u;try{u=new URL(url)}catch{return}
    if(u.protocol!=='https:'||!['creator.douyin.com','mp.toutiao.com','www.douyin.com','www.toutiao.com','www.xiaohongshu.com'].includes(u.hostname))return}
   visit(a,url)
  };
  const owner=r=>r.a.name+' · '+plat(r.a);
  function reset(){s.key='';s.limit=60;s.details=false;scroll=0}
  async function load(){
   const [data,conf]=await Promise.all([rpc('comments.inbox'),rpc('autoreply.get',{kind:'comment'}).catch(()=>({}))]);
   if(!alive())return;
   if(!data?.accounts)throw Error('请重新启动发了么以加载评论服务');
   rules=conf.conf?.rules||[];platforms=data.platforms;
   accounts=state.accounts.map(a=>({...a,...data.accounts.find(x=>x.id===a.id)})).filter(a=>Array.isArray(a.rows));
   rows=accounts.flatMap(a=>a.rows.map(x=>({...x,a}))).sort((a,b)=>String(b.firstAt||'').localeCompare(a.firstAt||''));
   if(!scope())s.acc='';
   const t=window.commentTarget;
   if(t){delete window.commentTarget;const hits=rows.filter(r=>r.a.id===t.accountId&&r.author===t.author&&r.text===t.text);
    s.acc=t.accountId;s.find='';s.filter='all';s.search='';reset();
    if(hits.length===1){s.key=hits[0].key;s.details=true;s.limit=rows.length}else toast('请按作者核对原评论，未自动定位')}
   render()
  }
  const reload=()=>load().catch(e=>{if(alive())root.replaceChildren(d('ci-empty',e.message,btn('重试',reload)))});
  current=reload;
  async function action(a,params){return rpc('comments.action',{id:a.id,...params})}
  async function sync(list){
   if(s.busy||s.queue||!list.length)return;
   s.queue=list.length>1;s.stop=false;let ok=0,added=0;
   try{
    for(const [i,a] of list.entries()){
     if(s.stop)break;
     s.busy=a.name+' · '+(i+1)+'/'+list.length;render();
     try{const result=await action(a,{action:'sync'});added+=result.added;ok++}catch(e){toast(a.name+' · '+e.message);if(/登录|验证|账号/.test(e.message))break}
    }
   }finally{s.busy='';s.queue=false;await current();if(ok)toast(ok+' 个账号同步完成，新增 '+added+' 条')}
  }
  async function mark(r,field){
   try{await action(r.a,{action:'mark',key:r.key,field,value:!r[field]});if(field==='handled')reset();await current()}catch(e){toast(e.message)}
  }
  function write(r,value){if(value)localStorage.setItem(draftKey(r),value);else localStorage.removeItem(draftKey(r))}
  function review(r,value){
   const body=d('ci-confirm',sp('',owner(r)),E('strong','',r.work),d('','回复给 '+r.author),d('ci-quote',r.text),d('ci-content',value),d('ci-muted','将以该账号公开回复这条评论。'));
   modal('核对公开回复',body,[{label:'返回编辑'},{label:'确认发送',primary:true,onClick:async()=>{
    if(s.busy||draft(r).trim()!==value)throw Error('草稿已变动或任务进行中，请重新核对');
    s.busy='核对原评论';render();
    try{const res=await action(r.a,{action:'reply',key:r.key,author:r.author,match:r.text,text:value,confirm:true});toast(res.message)}
    finally{s.busy='';await current()}
   }}])
  }
  function enqueue(a){
   s.acc=a?.id||'';s.filter='open';s.find='';reset();render()
  }
  const logo=a=>sp('ci-logo',accountMark(a));
  function render(){
   if(!alive())return;
   const prev=root.querySelector('.ci-accounts');if(prev)railTop=prev.scrollTop;
   const a=scope(),my=rows.filter(r=>!a||r.a.id===a.id);
   const due=r=>r.filter(pending).length;
   const rail=d('ci-accounts');
   const railContent=()=>{
    rail.replaceChildren();
    const hit=accounts.filter(a=>contains(plat(a)+' '+a.name,s.search));
    for(const ac of hit){
     const num=due(ac.rows);
     const row=btn([logo(ac),d('ci-label',E('strong','',ac.name),sp('ci-muted',plat(ac),ac.status?.error?' · 同步异常':!supported(ac)?' · 官方页':'')),num?sp('ci-count',num):ac.status?.error?sp('ci-warn','!'):ac.at?sp('ci-dot'):null],()=>enqueue(ac),'ci-account'+(ac.id===s.acc?' selected':''));
     row.title=ac.name+' · '+plat(ac)+' · '+(ac.status?.error||when(ac.at));rail.append(row)
    }
    if(!hit.length)rail.append(d('ci-muted','没有匹配的账号'))
   };railContent();
   const left=d('ci-rail',btn([ico('Inbox',19),E('strong','','全部账号'),sp('ci-count',due(rows))],()=>enqueue(null),'ci-account ci-all'+(!a?' selected':'')),d('ci-search',ico('Search'),input('查找账号或平台',s.search,v=>{s.search=v;railContent()})),rail);
   const can=accounts.filter(supported);
   const title=E('h2','',a?[logo(a),a.name]:'评论收件箱');
   const time=a?(supported(a)?(a.status?.error||(!a.at?'尚未同步':when(a.at)+' 同步 · 本次读取 '+(a.status?.count??my.length)+' 条'+(a.status?.omitted?' · 跳过 '+a.status.omitted+' 条':''))):'请在官方后台查看此账号的评论'):can.filter(x=>x.at).length+' / '+can.length+' 个可同步账号已有记录';
   const syncList=a?[a]:can;
   const syncBtn=s.busy?btn(s.queue?(s.stop?'正在停止':'停止后续同步'):s.busy,()=>{s.stop=true;render()},'ci-primary',!s.queue||s.stop):
    a&&!supported(a)?btn('打开账号后台',()=>external(a),'ci-primary'):btn([ico('RefreshCw'),'同步评论'],()=>{if(syncList.length<2)return sync(syncList);modal('同步评论',d('ci-confirm','依次读取以下账号当前可见的评论，最多每个账号 100 条。不会发送回复。',...syncList.map(x=>d('ci-identity',logo(x),x.name,sp('ci-muted',plat(x))))),[{label:'取消'},{label:'开始同步',primary:true,onClick:()=>{void sync(syncList)}}])},'ci-primary',!syncList.length);
   const header=d('ci-head',d('ci-id',title,d(a?.status?.error?'ci-warn':'ci-muted',s.busy?'正在核对 '+s.busy:time)),
    d('ci-tools',a&&supported(a)?btn('官方评论页',()=>external(a,platforms[a.platform]),'ci-text'):null,btn([ico('Settings2'),'回复规则'],()=>openTab('monitor')),syncBtn));
   const wrap=d('ci-body'),middle=d('ci-feed'),side=d('ci-reader'),stream=d('ci-stream'),tabs=d('ci-tabs');
   let results=[];
   function filters(){
    tabs.replaceChildren();
    for(const [k,v] of [['open','待处理'],['all','全部'],['question','提问'],['star','星标'],['draft','草稿'],['done','已处理'],['check','待核实']]){
     const n=group(my,k).length;
     if(!n&&k==='check'&&s.filter!==k)continue;
     const b=btn([v,sp('',n)],()=>{s.filter=k;reset();filters();paint()},k===s.filter?'chosen':'');b.setAttribute('aria-pressed',k===s.filter);tabs.append(b)
    }
   }
   const search=d('ci-search',ico('Search'),input('搜索评论、作者或作品',s.find,v=>{s.find=v;reset();paint();stream.scrollTop=0}));
   function paint(){
    results=group(my,s.filter).filter(r=>contains([r.text,r.author,r.work,r.quote,r.a.name,plat(r.a)].join(' '),s.find));
    selected=results.find(r=>r.key===s.key)||results[0];s.key=selected?.key||'';
    stream.replaceChildren();side.replaceChildren();
    wrap.classList.toggle('is-empty',!selected);wrap.classList.toggle('is-reading',s.details&&!!selected);
    if(!selected){
     const any=my.length||s.find||!['open','all'].includes(s.filter),unsupported=a&&!supported(a);
     const empty=any?(s.filter==='open'&&!s.find?'待处理评论已清空':'没有匹配的评论'):unsupported?'此平台请在官方后台查看':a?.status?.error?'同步未完成':a?.at?'当前评论页没有新内容':a?'同步 '+a.name+' 的评论':'从常用账号开始';
     const holder=d('ci-empty',ico(any?'ListChecks':'MessagesSquare',32),E('h3','',empty));
     if(any)holder.append(btn('查看全部评论',()=>{s.filter='all';s.find='';reset();render()}));
     else if(!a){
      holder.append(d('ci-muted','选择一个账号同步评论，或在右上角一起同步。'));
      for(const ac of can)holder.append(btn([logo(ac),d('ci-label',E('strong','',ac.name),sp('ci-muted',plat(ac)+' · '+(ac.status?.error||when(ac.at)))),sp('ci-accent','查看 ›')],()=>enqueue(ac),'ci-option'))
     }else holder.append(d('ci-muted',unsupported?'当前还不能直接读取该平台的评论。':a.status?.error||'仅读取官方页面已加载的评论，历史记录保存在本机。'),btn(unsupported?'进入账号':'打开官方评论页',()=>external(a,platforms[a.platform])));
     stream.append(holder);return
    }
    for(const r of results.slice(0,s.limit)){
     const row=btn([d('ci-line',sp('ci-avatar',Array.from(r.author||'评')[0]),E('strong','',r.author||'未显示昵称'),sp('ci-date',r.time||'时间未知')),d('ci-snippet',r.text),
      d('ci-line',sp('ci-source',logo(r.a),a?(r.work||r.hint||'评论'):r.a.name),sp(r.star?'ci-amber':'',r.star?'★':''),sp('ci-badge',draft(r)?'草稿':status(r)))],()=>{
       s.key=r.key;s.details=true;selected=r;wrap.classList.add('is-reading');for(const b of stream.querySelectorAll('.ci-row'))b.classList.toggle('selected',b===row);reader(r)
      },'ci-row'+(r===selected?' selected':''));
     stream.append(row)
    }
    if(results.length>s.limit)stream.append(btn('显示更多',()=>{scroll=stream.scrollTop;s.limit+=60;paint();stream.scrollTop=scroll},'ci-more'));
    stream.scrollTop=scroll;reader(selected)
   }
   function reader(r){
    const info=d('ci-detail',d('ci-line',btn('‹ 列表',()=>{s.details=false;wrap.classList.remove('is-reading')},'ci-back'),logo(r.a),sp('ci-owner',owner(r)),btn(r.star?'★ 已星标':'☆ 星标',()=>mark(r,'star'),r.star?'ci-amber ci-text':'ci-text',r.ambiguous)),
     E('h3','',r.author||'未显示昵称'),d('ci-muted',[r.hint||'评论',r.time,status(r)].filter(Boolean).join(' · ')),d('ci-content',r.text),r.quote?d('ci-quote',r.quote):null);
    const locate=async()=>{
     if(s.busy)return;s.busy='正在核对原笔记';render();
     try{const x=await action(r.a,{action:'locate',key:r.key});toast(x.matched?'已核实原笔记和评论':'已找到笔记，未能定位唯一留言，请在原页核对')}catch(e){toast(e.message)}finally{s.busy='';await current()}
    };
    info.append(d('ci-work',sp('ci-muted','来源作品'),sp('ci-work-title',r.work||'尚未关联作品'),r.url?[r.a.platform==='xhs'&&!r.ambiguous?btn('复核评论',locate,'ci-text',s.busy):null,btn('打开原文 ↗',()=>external(r.a,r.url),'ci-text')]:r.a.platform==='xhs'&&!r.ambiguous?btn('定位笔记',locate,'ci-text',s.busy):btn('官方页 ↗',()=>external(r.a,platforms[r.a.platform]),'ci-text')));
    const ta=E('textarea');ta.value=draft(r);ta.maxLength=300;ta.placeholder='写回复，草稿自动保存在本机';ta.setAttribute('aria-label','回复内容');
    const counter=sp('ci-muted'),copy=btn('复制回复',async()=>{try{await navigator.clipboard.writeText(ta.value.trim());toast('已复制，尚未发送')}catch{ta.select();toast('请按 Ctrl+C 复制')}});
    const canSend=r.a.platform==='xhs'&&r.hint==='评论了你的笔记'&&!!r.ref&&pending(r)&&!r.ambiguous;
    const next=canSend?btn('核对回复',()=>review(r,ta.value.trim()),'ci-primary'):btn(r.sending?'核对原文':'去官方页回复',()=>external(r.a,r.url||platforms[r.a.platform]),'ci-primary');
    const changed=()=>{counter.textContent=ta.value.length+'/300';copy.disabled=!ta.value.trim();next.disabled=!!s.busy||(canSend&&!ta.value.trim())};
    ta.oninput=()=>{write(r,ta.value);changed();filters();const b=stream.querySelector('.selected .ci-badge');if(b)b.textContent=ta.value?'草稿':status(r)};changed();
    const match=rules.find(x=>x.on!==false&&x.keyword&&x.reply&&(x.match==='exact'?x.keyword.trim().toLowerCase()===r.text.trim().toLowerCase():contains(r.text,x.keyword)));
    const insert=()=>{const val=match.reply.replace(/\{\{\s*author\s*\}\}/g,()=>r.author).replace(/\{\{\s*keyword\s*\}\}/g,()=>match.keyword);if(ta.value.length+val.length>300)return toast('加入后超出 300 字');ta.setRangeText(val,ta.selectionStart,ta.selectionEnd,'end');ta.oninput();ta.focus()};
    side.replaceChildren(info,d('ci-compose',d('ci-line',E('strong','','回复草稿'),match?btn('插入「'+match.keyword+'」话术',insert,'ci-text'):null,counter),ta,
     r.text==='[表情]'?d('ci-muted','具体表情请在官方页查看。'):r.sending||r.ambiguous?d('ci-warn',r.sending?'回复结果待核实，请勿重复发送。':'存在同文评论，请到官方页核对。'):null,
     d('ci-line ci-actions',btn(r.handled?'撤销处理':'标为已处理',()=>mark(r,'handled'),'ci-text',r.ambiguous),sp('ci-space'),copy,next)))
   }
   stream.onscroll=()=>{if(stream.isConnected)scroll=stream.scrollTop};
   middle.append(search,stream);wrap.append(middle,side);
   const main=d('ci-main',header,tabs,wrap);
   root.replaceChildren(left,main);rail.scrollTop=railTop;filters();paint()
  }
  reload()
 }
})();

