'use strict';
(()=>{
const states={},names={douyin:'抖音',xhs:'小红书',kuaishou:'快手',sph:'微信视频号',bili:'哔哩哔哩',wechat:'微信公众号',toutiao:'头条号',baijiahao:'百家号',zhihu:'知乎',weibo:'微博',om:'企鹅号',sohu:'搜狐号',qy:'企微',jianshu:'简书号',yiche:'易车号',netease:'网易号',dayu:'大鱼号',yidian:'一点号',xueqiu:'雪球号',demo:'本地演练'};
const accountKeys={fans:'粉丝总数',plays:'播放量',reads:'阅读量',likes:'获赞',works:'作品数',income:'收益'};
const workKeys={playN:'播放',likeN:'点赞',commentN:'评论',shareN:'分享',saveN:'收藏',gained:'吸粉量',reads:'阅读',finish:'完播率',recommendUsers:'推荐人数',recommend:'推荐量',heart:'喜欢',ctr:'封面点击率',seconds:'人均观看秒数',bullet:'弹幕',coin:'投币',expose:'曝光',income:'收益'};
const date=n=>new Date(Date.now()+28800000-n*86400000).toISOString().slice(0,10);
const fmt=n=>n==null?'—':String(n);
const stamp=t=>t?new Date(t).toLocaleString('zh-CN',{hour12:false}).replaceAll('/','-'):'—';
const sum=xs=>{const vs=xs.filter(Number.isFinite);return vs.length?vs.reduce((a,b)=>a+b,0):null};
const inRange=(iso,s)=>!!iso&&iso.slice(0,10)>=s.from&&iso.slice(0,10)<=s.to;
// An old login error can also mean that the page did not identify the owner.
function biliIdentityIssue(l){
 return l&&!l.ok&&!l.cancelled&&/login|登录|身份|昵称/i.test(l.error||'');
}
const finite=n=>Number.isSafeInteger(n)&&n>=0;
const at=t=>t&&Number.isFinite(Date.parse(t))?new Date(Date.parse(t)+28800000).toISOString().slice(0,16).replace('T',' '):'';
function biliOverviewHeader(d,a){
 if(a?.platform!=='bili'||!a.id)throw Error('请选择一个 B 站账号');
 const log=m=>(d.logs||[]).find(l=>l.mode===m&&l.id===a.id);
 const sl=log('stats'),wl=log('works');
 const stats=a.stats||{};
 const item=k=>stats.measured?.includes(k)&&stats.times?.[k]===stats.at&&at(stats.at)&&finite(stats[k])?
   {value:stats[k],approx:!!stats.approx?.[k]}:null;
 const fans=item('fans'),plays=item('plays'),likes=item('likes'),works=item('works');
 const reasons=[];
 if(String(a.name||'').trim()==='主站')reasons.push('「主站」是导航文字，不能凭它确认本人身份。');
 if(!a.login||[sl,wl].some(biliIdentityIssue))reasons.push('本机记录无法确认当前登录状态。');
 if(!fans&&!plays&&!likes&&!works)reasons.push('概况暂无可显示的本人账号指标，空白不代表零。');
 const hint=reasons.length?reasons.join('')+'在账号详情中核对本人资料后预览。预览仅供核对，不保存，也不并入历史。':'';
 return {sl,wl,stats,fans,plays,likes,works,hint};
}
// Build a view from one creator only. Keep public comparisons, cached fields,
// reports, cumulative counters and daily account history separate.
function comparable(point,key,dt){
 if(!point||!!point.approx?.[key]||point.imported||point.simulated||point.demo)return false;
 const source=Object.hasOwn(point,'sources')?point.sources?.[key]:point.source??point.method;
 const time=Object.hasOwn(point,'times')?point.times?.[key]:point.at;
 return source==='后台'&&![point.source,point.method].some(x=>['报表','模拟','原记录'].includes(x))&&
    typeof time==='string'&&Number.isFinite(Date.parse(time))&&at(time).slice(0,10)===dt&&
    Number.isSafeInteger(point[key])&&point[key]>=0;
}
function biliSnapshot(d,a){
 const {sl,wl,stats,fans,plays,likes,works,hint}=biliOverviewHeader(d,a);
 const validDay=s=>/^\d{4}-\d\d-\d\d$/.test(s)&&at(s).slice(0,10)===s;
 const warnings=hint?[hint]:[],daily=[],rows=[],seen=new Set();
 for(const h of d.history||[]){
   if(h.accountId!==a.id||!validDay(h.day)||!finite(h.fans))continue;
   daily.push(comparable(h,'fans',h.day)?{day:h.day,fans:h.fans}:{day:h.day});
 }
 const date=at(stats.at).slice(0,10);
 if(fans&&date&&comparable(stats,'fans',date)&&!daily.some(h=>h.day===date))daily.push(fans.approx?{day:date}:{day:date,fans:fans.value});
 daily.sort((x,y)=>x.day.localeCompare(y.day));
 for(const [l,name] of [[sl,'账号'],[wl,'作品']]){
   if(l&&!l.ok)warnings.push(name+'最近一次更新'+(l.cancelled?'已停止':'未成功')+'，如有数据，显示的是历史记录。');
   if(l?.ok&&['部分读取','仅收录标题'].includes(l.quality))warnings.push(name+'数据本次未读全，缺失指标保留空白。');
 }
 let cached=0;
 for(const r of d.rows||[]){
   if(r.kind!=='mine'||r.platform!=='bili'||r.owner!==a.id||r.method!=='后台'||!r.id||seen.has(r.id))continue;
   seen.add(r.id);
   if(!at(a.worksAt)||r.at!==a.worksAt){cached++;continue}
   const today=at(r.at).slice(0,10),point=r.points?.[today];
   const record={title:String(r.title||'未命名作品').slice(0,260),time:validDay(r.time?.slice(0,10))?r.time.slice(0,10):'',approx:{}};
   for(const k of ['playN','likeN','commentN','shareN','saveN','coin','bullet']){
     if(!r.measured?.includes(k)||!finite(r[k])||point?.times?.[k]!==r.at||point[k]!==r[k])continue;
     record[k]=r[k];
     if(point.approx?.[k]||r.approx?.[k])record.approx[k]=true;
   }
   rows.push(record);
 }
 if(cached)warnings.push('另有 '+cached+' 条旧作品记录，未计入本批。');
 if(a.biliPending)warnings.push('有 '+a.biliPending+' 条同名、时间重合的无链接记录留待核对。');
 const covered=rows.filter(r=>finite(r.playN)).length;
 const expected=wl?.ok&&finite(wl.expected)?wl.expected:null;
 if(expected!=null&&expected>rows.length)warnings.push('后台显示 '+expected+' 条，本批收录 '+rows.length+' 条。');
 return {daily,rows,warnings,native:{fans,plays,likes,works,covered,expected,stat:at(stats.at),work:at(a.worksAt)}};
}
window.replicaData=async(box,route)=>{
 const {el,rpc,glyph,toast,modal,openTab}=window.DY,dash=route==='dash',works=route==='works';
 const n=(tag,c,ch,props={})=>el(tag,{class:c,...props},typeof ch==='number'?String(ch):ch);
 const div=(c,ch)=>n('div',c,ch),txt=(v,c='')=>n('span',c,String(v??''));
 const btn=(text,fn,c='')=>n('button','mx-action '+c,text,{onclick:async ev=>{try{await fn(ev)}catch(e){toast(e.message)}}});
 const row=(...xs)=>div('xr-row',xs);
 const input=(v,fn,type='text',ph='')=>n('input','xr-input',null,{type,value:v,placeholder:ph,onchange:e=>fn(e.target.value)});
 const title=dash?'仪表盘':works?'作品数据':'账号数据';let keys=works?workKeys:accountKeys;
 const s=states[route]??={platform:'',from:date(6),to:date(0),kw:'',owner:'',sort:'',desc:true,page:1,size:10,visible:Object.keys(keys),dim:'账号维度',metric:'fans'};
 const root=div('mx-root '+(dash?'mx-home':''),txt('加载中…'));box.replaceChildren(root);
 let d,busy=false;
 s.progress='';
 const update=async()=>{try{
   d=await rpc('center.mine');
   if(root.isConnected)paint()
 }catch(e){root.replaceChildren(txt(e.message))}};
 const action=async(id)=>{
  if(busy)return rpc('center.stop');
  const targets=d.accounts.filter(a=>(id?a.id===id:(!s.platform||s.platform===a.platform)&&(!s.owner||s.owner===a.id)&&(works||a.name.toLowerCase().includes(s.kw.toLowerCase())))&&a.supported);
  if(!targets.length){toast('未找到可读取的账号，请在账号空间添加或导入报表');return}
  busy=true;let ok=0,partial=0,fail=0,why='';
  try{
   for(const [i,a] of targets.entries()){
    if(!root.isConnected)break;
    s.progress='读取中 '+(i+1)+'/'+targets.length;paint();
    const r=await rpc('center.run',{kind:'mine',id:a.id,mode:dash?undefined:works?'works':'stats'});
    ok+=r.ok;partial+=r.partial||0;fail+=r.fail;why ||=r.items.find(x=>!x.ok)?.error;
    if(r.cancelled)break;
   }
   toast('核心项齐全 '+(ok-partial)+' 项，部分 '+partial+' 项，未完成 '+fail+' 项'+(why?' · '+why:''));
  }finally{busy=false;s.progress='';await update()}
 };
 const filter=()=>{
  let kw=s.kw,owner=s.owner,platform=s.platform;
  const select=(items,old,fn)=>n('select','xr-input',items.map(([id,label])=>n('option','',label,{value:id,selected:old===id})),{onchange:e=>fn(e.target.value)});
  modal('数据筛选',div('xr-fields',[
    dash?select([['','全部平台'],...Object.entries(names)],platform,v=>platform=v):null,
    select([['','全部账号'],...d.accounts.filter(a=>dash||!s.platform||a.platform===s.platform).map(a=>[a.id,a.name+' · '+names[a.platform]])],owner,v=>owner=v),
    input(kw,v=>kw=v,'text',works?'作品或账号关键词':'账号关键词'),
    btn('查看采集记录',()=>{DY.closeModal();window.searchSeed={tab:'settings'};openTab('center')}),
    btn('导入报表',()=>{DY.closeModal();window.searchSeed={tab:'accounts'};openTab('center')})
  ]),[{label:'重置',onClick:()=>{Object.assign(s,{kw:'',owner:'',platform:dash?'':s.platform,page:1});paint()}},{label:'确定',primary:true,onClick:()=>{if(owner&&platform&&!d.accounts.some(a=>a.id===owner&&a.platform===platform))throw Error('所选平台和账号不匹配');Object.assign(s,{kw:kw.trim(),owner,platform,page:1});paint()}}]);
 };
 const fields=()=>{
  const chosen=new Set(s.visible);
  modal('字段设置',div('xr-fields',Object.entries(keys).map(([k,v])=>n('label','',[n('input','',null,{type:'checkbox',checked:chosen.has(k)?'checked':null,onchange:e=>e.target.checked?chosen.add(k):chosen.delete(k)}),txt(v)]))),[{label:'取消'},{label:'确定',primary:true,onClick:()=>{if(!chosen.size)throw Error('至少选择一个字段');s.visible=Object.keys(keys).filter(k=>chosen.has(k));s.columns[s.fieldKey]=s.visible;if(!s.visible.includes(s.sort))s.sort='';paint()}}]);
 };
 const pick=(label,value,items,fn)=>n('select','mx-control',items.map(([v,t])=>n('option','',t,{value:v,selected:v===value})),{'aria-label':label,title:label,onchange:e=>fn(e.target.value)});
 const ico=(k,size=16)=>glyph(k,size);
 const button=(label,icon,fn,style='')=>btn([icon?ico(icon):null,label],fn,'mx-button '+style);
 const muted=t=>txt(t,'mx-muted');
 const number=v=>Number.isFinite(v)?v.toLocaleString('zh-CN',{maximumFractionDigits:3}):'—';
 const sign=v=>v>0?'+'+number(v):number(v);
 const shortDay=t=>t?.slice(5,10).replace('-','/')||'—';
 const day=t=>t&&Number.isFinite(Date.parse(t))?new Date(Date.parse(t)+28800000).toISOString().slice(0,10):'';
 const badge=k=>Object.hasOwn(names,k)&&k!=='demo'?n('img','mx-logo',null,{src:'/ui/platforms/'+k+'.png',alt:names[k],title:names[k]}):txt(names[k]||k);
 const caption=(t,c='')=>n('span','mx-cap '+c,t,{title:t});
 const delta=x=>txt(sign(x),x>0?'mx-up':x<0?'mx-down':'mx-muted');
 const goCenter=tab=>{window.searchSeed={tab};openTab('center')};
 const openView=(target,p={})=>{
  states[target]={from:s.from,to:s.to,owner:s.owner,platform:s.platform,kw:s.kw,page:1,size:10,desc:true,sort:'',...p};
  openTab(target)
 };
 const wrap=(h,extra,content)=>div('mx-panel',[div('mx-heading',[n('h3','',h),extra]),content]);
 const split=(...xs)=>div('mx-flex',xs);
 const compact=t=>String(t||'未命名作品').replace(/\s+/g,' ').trim();
 const val=(r,k)=>r.approx?.[k]?'约 '+r.approx[k]:number(r[k])+(['finish','ctr'].includes(k)&&r[k]!=null?'%':'');
 function snapshots(accounts,history){
  const list=accounts.map(a=>{
   const hs=history.filter(h=>h.accountId===a.id).sort((x,y)=>y.day.localeCompare(x.day));
   const r={...a,at:hs[0]?.at,hs,daysByKey:{},approx:{}};
   for(const k of Object.keys(accountKeys)){
    const live=a.stats||{},h=hs.find(x=>Number.isFinite(x[k]));
    // A partial Bilibili refresh can carry forward values with no original timestamp.
    const wholeSnapshot=!live.times&&!Array.isArray(live.measured);
    const at=Object.hasOwn(live,'times')?live.times?.[k]:(wholeSnapshot||live.measured?.includes(k)?live.at:null);
    const dt=day(at);
    const fresh=Number.isFinite(live[k])&&inRange(dt,s)&&(!h||dt>=h.day);
    const src=fresh?live:h;
    r[k]=src?.[k];r.approx[k]=src?.approx?.[k];
    r.daysByKey[k]=fresh?dt:h?.day;
    if(fresh&&(!r.at||dt>day(r.at)))r.at=at;
   }
   const last=hs[0],prev=hs[1];
   if(a.platform!=='demo'&&comparable(last,'fans',last?.day)&&comparable(prev,'fans',prev?.day)&&hs[2]?.day!==prev.day&&Date.parse(last.day)-Date.parse(prev.day)===86400000){
    r.change=last.fans-prev.fans;r.compare=shortDay(last.day)+' 较 '+shortDay(prev.day);
   }
   return r;
  });
  return list;
 }
 function paint(){
  const all=d.accounts.filter(a=>(!s.platform||a.platform===s.platform)&&(!s.owner||s.owner===a.id));
  const contains=t=>String(t||'').toLowerCase().includes(s.kw.toLowerCase());
  const accounts=all.filter(a=>works||contains(a.name));
  const byId=new Map(accounts.map(a=>[a.id,a]));
  const mine=d.rows.filter(r=>r.kind==='mine'&&byId.has(r.owner)&&(!works||contains(r.title+' '+r.name))).map(r=>{
   if(!Array.isArray(r.measured))return r;
   const item={...r,approx:{...r.approx}};
   for(const k of Object.keys(workKeys))if(!r.measured.includes(k)){delete item[k];delete item.approx[k]}
   return item;
 });
  const available=mine.filter(r=>inRange(r.time,s));
  const undated=works||dash?mine.filter(r=>r.platform==='bili'&&!r.time).length:0;
  const history=d.history.filter(h=>byId.has(h.accountId)&&inRange(h.day,s));
  const current=snapshots(accounts,history);
  const data=works?available:current;
  // A failed refresh leaves the last valid snapshot in place. Keep its scope visible
  // after a tab switch, independently for account metrics and work details.
  const recent=new Map((d.logs||[]).map(l=>[l.mode+'|'+l.id,l]));
  const seenWorks=new Set(d.rows.filter(r=>r.kind==='mine').map(r=>r.owner));
  const gaps=mode=>accounts.flatMap(a=>{
    const log=recent.get(mode+'|'+a.id);
    const at=mode==='works'?a.worksAt:a.stats?.at;
    const known=at||(mode==='works'&&seenWorks.has(a.id));
    const issue=!log?(known?'':'尚未采集'):!log.ok?(log.cancelled?'已停止':'采集失败'):
      ['部分读取','仅收录标题'].includes(log.quality)?log.quality:'';
    return issue?[{a,mode,issue,at,log}]:[];
  });
  const workGaps=dash||works?gaps('works'):[];
  const issues=works?workGaps:[...workGaps,...gaps('stats')];
  const workCount=!available.length&&(!accounts.length||workGaps.length||undated)?'—':number(available.length);
  const sites=Object.entries(names).filter(([k])=>d.accounts.some(a=>a.platform===k));
  const pList=[['','全部平台'],...sites];
  const last=[...(!works?current:[]),...(dash||works?available:[])].map(x=>x.at).filter(Boolean).sort().at(-1);
  const change=opts=>{Object.assign(s,{page:1},opts);paint()};
  const duration=v=>{change({from:date(+v-1),to:date(0)})};
  const active=days=>s.from===date(days-1)&&s.to===date(0);
  const range=()=>{let from=s.from,to=s.to;modal(works?'按作品发布日期筛选':dash?'选择统计日期':'按账号采集日期筛选',div('mx-range',[txt('开始'),input(from,v=>from=v,'date'),txt('结束'),input(to,v=>to=v,'date')]),[{label:'取消'},{label:'应用',primary:true,onClick:()=>{if(!from||!to||from>to||from<'2000-01-01'||to>'2100-12-31')throw Error('请检查起止日期');change({from,to})}}])};
  const exp=async()=>{
    const p={filtered:true,ids:available.map(x=>x.id),report:works?'works':dash?'dash':'accounts',accounts:accounts.map(a=>a.id),from:s.from,to:s.to};
    const r=await rpc('center.export',p);toast('已保存 '+r.filename);await rpc('center.folder')
  };
  const biliFields={playN:'播放',likeN:'赞',commentN:'评论',saveN:'收藏',shareN:'分享',coin:'投币',bullet:'弹幕'};
  const biliValue=(v,approx)=>finite(v)?(approx?'约 ':'')+v.toLocaleString('zh-CN'):'未取得';
  function describeBatch(rows,expected){
    const fields=Object.entries(biliFields);
    const total=finite(expected)?expected:'未知';
    const count=rows.reduce((sum,r)=>sum+fields.filter(([k])=>finite(r[k])).length,0);
    return [txt('本批 '+rows.length+' 条稿件，后台总数 '+total+'，有效指标 '+count+' / '+rows.length*fields.length),
      muted(fields.map(([k,label])=>label+' '+rows.filter(r=>finite(r[k])).length+' 条').join(' · '))];
  }
  function showBiliReport({rows,warnings,native:v}){
    const ranking=rows.filter(r=>finite(r.playN)).sort((a,b)=>b.playN-a.playN);
    modal('B 站本人概况',div('mx-detail',[
      ...warnings.map(w=>muted(w)),
      muted('账号采集 '+stamp(v.stat)+' · 稿件采集 '+stamp(v.work)),
      txt([['粉丝',v.fans],['播放',v.plays],['获赞',v.likes],['作品',v.works]].map(([k,x])=>k+' '+biliValue(x?.value,x?.approx)).join('　')),
      ...describeBatch(rows,v.expected),
      muted('播放排行仅含本批有播放数的 '+ranking.length+' 条，约数按显示值排序。'),
      ...ranking.slice(0,10).map((r,i)=>div('mx-between',[txt((i+1)+' '+r.title),txt(biliValue(r.playN,r.approx.playN))]))
    ]));
  }
  function biliReadOnly(a){
    const result=div('mx-detail',[]);
    const preview=button('只读预览','Search',async()=>{
      preview.disabled=true;
      result.replaceChildren(muted('正在核对本人资料和稿件…'));
      try{
        const r=await rpc('center.biliPreview',{id:a.id});
        if(!r.ok){result.replaceChildren(muted(({login:'请先登录。',verification:'请在原窗口完成验证。',busy:'账号正在使用，请稍后再试。'})[r.reason]||'未能核对本人数据，已停止。'));return}
        result.replaceChildren(txt('仅预览，不写入历史。粉丝 '+biliValue(r.stats?.fans,r.stats?.approx?.fans)),
          ...describeBatch(r.rows||[],r.coverage?.expected),muted(r.coverage?.complete?'已核对稿件总数和末页。':'未确认完整覆盖。'));
      }catch{result.replaceChildren(muted('预览中断，未保存。'))}finally{preview.disabled=false}
    });
    return div('mx-detail',[preview,result]);
  }
  const biliAccounts=all.filter(a=>a.platform==='bili');
  const openBili=()=>{
    if(biliAccounts.length!==1)return toast('请在账号筛选中选择一个 B 站账号');
    return showBiliReport(biliSnapshot(d,biliAccounts[0]));
  };
  function showScope(){
    const entries=Object.entries(names).filter(([key])=>key!=='demo').map(([key,name])=>{
      const states=d.accounts.filter(a=>a.platform===key).map(a=>a.availability);
      const labels=[...new Set(states)].map(state=>state+(states.length>1?' × '+states.filter(x=>x===state).length:''));
      return div('mx-between',[txt(name),muted(labels.join(' · ')||'未配置')]);
    });
    modal('读取范围',div('mx-detail',[muted('按本机账号和读取入口列出。可用性须在本人后台核对，报表导入另计。'),...entries]));
  }
  const showMore=()=>modal('更多操作',div('mx-range',[
    muted('当前未启用旧版开放接口。可通过本机账号更新数据，或在筛选中导入报表。'),
    ...(biliAccounts.length?[button('B 站本人概况','History',openBili)]:[]),
    button('连接 AI','Sparkles',()=>{DY.closeModal();openTab('connect')}),
    button('旧版看板','History',()=>{DY.closeModal();openTab('olddash')}),
    button('采集记录','List',()=>{DY.closeModal();goCenter('settings')})
  ]));
  s.columns??={};
  const fk=[route,'local',s.platform,Object.keys(keys).join(',')].join('/');
  const biliWorks=works&&(s.platform==='bili'||(accounts.length>0&&accounts.every(a=>a.platform==='bili')));
  if(s.fieldKey!==fk||s.biliWorks!==biliWorks){
    s.fieldKey=fk;
    s.biliWorks=biliWorks;
    if(!Object.hasOwn(keys,s.sort))s.sort='';
    // Keep the Bilibili defaults stable even when the first paint has no rows.
    s.visible=s.columns[fk]||(biliWorks?['playN','likeN','commentN','bullet','coin','saveN','shareN']:
      (works?['playN','reads','likeN','commentN','saveN','shareN']:Object.keys(keys)).filter(k=>k in keys&&data.some(x=>x[k]!=null)).slice(0,works?6:5));
    if(!s.visible.length)s.visible=Object.keys(keys).slice(0,5);if(s.sort&&!s.visible.includes(s.sort))s.visible=[s.sort,...s.visible.slice(0,5)]
  }
  const cal=button([7,30].some(active)?'自定义':shortDay(s.from)+' – '+shortDay(s.to),'CalendarDays',range);
  cal.title=s.from+' 至 '+s.to;
  function aggregate(list,k,unit='条作品'){
    const measured=list.filter(r=>Number.isFinite(r[k]));
    const value=(measured.some(r=>r.approx?.[k])?'约 ':'')+number(sum(measured.map(r=>r[k])));
    const scope=list.length?'覆盖 '+measured.length+' / '+list.length+' '+unit:'暂无记录';
    return {measured,value,scope};
  }
  const fans=aggregate(current,'fans','个账号');
  const summary=works?'按发布日期筛选，数值为最近采集的累计值':dash?'按发布日期统计作品，账号取区间内最新数据':'每项取所选日期内最后一次有效记录';
  const toolbar=div('mx-head',[split(n('h2','',title),muted('本机账号'+(last?'　更新于 '+shortDay(day(last))+' '+stamp(last).slice(-8,-3):''))),
   split(...(biliAccounts.length===1&&all.length===1?[button('B 站概况','History',openBili)]:[]),button('读取范围','Eye',showScope),button('导出','ArrowUpFromLine',exp),button(busy?s.progress+' · 停止':'更新数据','RefreshCw',()=>action(),'mx-primary'),button('更多','Ellipsis',showMore))]);
  const picker=div('mx-tools',[split(pick('选择平台',s.platform,pList,v=>change({platform:v,owner:'',sort:''})),
    pick('选择账号',s.owner,[['','全部账号'],...d.accounts.filter(a=>!s.platform||a.platform===s.platform).map(a=>[a.id,a.name+' · '+names[a.platform]])],v=>change({owner:v})),
    button(s.kw||'筛选','ListFilter',filter,s.kw?'mx-ink':''),!dash&&Object.keys(keys).length?button('字段','SlidersHorizontal',fields):null),
    split(div('mx-seg',[7,30].map(v=>btn('近 '+v+' 天',()=>duration(v),active(v)?'on':''))),cal)]);
  root.replaceChildren(toolbar,picker);
  if(all.length===1&&accounts.length===1&&biliAccounts[0]?.id){
    const {hint}=biliOverviewHeader(d,biliAccounts[0]);
    if(hint)root.append(div('mx-health',txt(hint)));
  }
  const pending=accounts.reduce((sum,a)=>sum+(a.biliPending||0),0);
  if((dash||works)&&pending)root.append(div('mx-health',txt('有 '+number(pending)+' 条无链接的 B 站记录与已知稿件同名且时间重合，暂不重复计入，原记录已保留待核对。')));
  if(undated)root.append(div('mx-health',txt('有 '+number(undated)+' 条 B 站作品缺少发布日期，未计入所选时段。')));
  const accountName=a=>split(badge(a.platform),div('mx-stack',[caption(a.name),muted(names[a.platform]||a.platform)]));
  if(issues.length){
    const affected=new Set(issues.map(x=>x.a.id)).size;
    const failed=issues.filter(x=>x.issue==='采集失败');
    const failedCount=new Set(failed.map(x=>x.a.id)).size;
    const scope='涉及 '+(failedCount||affected)+' / '+accounts.length+' 个账号'+
      (failedCount&&affected>failedCount?'，另有 '+(affected-failedCount)+' 个账号数据不完整':'');
    const note=failed.length?(failed.some(x=>x.at)?'采集失败，已保留历史数据':'采集失败，查看原因'):'部分数据未取得';
    const detail=()=>modal('采集情况',div('mx-detail',[
      ...issues.map(({a,mode,issue,at,log})=>div('mx-stack',[
        accountName(a),txt((mode==='works'?'作品':'账号')+' · '+issue+(a.platform==='bili'&&biliIdentityIssue(log)?
          ' · 上次未能确认本人身份，当前登录状态请以 B 站创作中心为准':log?.error?' · '+log.error:'')),
        muted((log?.at?'最近尝试 '+stamp(log.at)+'　':'')+(at?'最近有效记录 '+stamp(at):'暂无有效记录'))
      ])),
      button('查看采集记录','History',()=>{DY.closeModal();goCenter('settings')})
    ]));
    root.append(div('mx-health',[
      split(button(note,'CircleAlert',detail,'mx-warn'),txt(scope)),
      muted('仅汇总本机已有记录，点开查看账号和最近有效时间')
    ]));
  }
  function workTitle(r){
   const full=compact(r.title);
   const brief=full.match(/^(.{7,40}?)\s+(?=[\u4e00-\u9fa5#【])/u)?.[1];
   const b=btn(dash&&brief&&full.length>32?brief:full,()=>info(r),'mx-title');b.title=r.title||'';
   return split(badge(r.platform),div('mx-stack',[b,caption((r.name||byId.get(r.owner)?.name||'')+'　'+(names[r.platform]||r.platform)+'　'+(r.time?.slice(0,10)||'日期未知'),'mx-sub')]))
  }
  function info(r){
   const metrics=workKeys;
   const detail=Object.entries(metrics).filter(([k])=>r[k]!=null);
   modal('作品详情',div('mx-detail',[n('h3','',compact(r.title)),muted((names[r.platform]||'')+' · '+r.name+'　'+(r.time||'发布时间未知')),muted((r.method==='报表'?'报表导入':r.method==='后台'?'后台采集记录':r.method==='原记录'?'历史缓存':'来源未标注')+' · '+stamp(r.at)),
    div('mx-values',detail.map(([k,v])=>div('mx-stack',[muted(v),n('strong','',val(r,k))]))),
    r.url?button('打开原文','ArrowUpRight',()=>rpc('center.open',{url:r.url})):null,
    ...Object.entries(r.daily||{}).filter(([,x])=>x.source==='后台').map(([dt,x])=>txt(dt+' 当日　'+Object.keys(metrics).filter(k=>Number.isFinite(x[k])).map(k=>metrics[k]+' '+val(x,k)).join('　')+' · 读取于 '+stamp(x.at))),
    ...Object.entries(r.points||{}).sort(([a],[b])=>b.localeCompare(a)).map(([dt,x])=>txt(dt+'　'+detail.filter(([k])=>x[k]!=null).map(([k,v])=>v+' '+val(x,k)+'（'+(x.sources?.[k]||'来源未标注')+'）').join('　')))]))
  }
  async function previewAccount(a,output){
   output.textContent='正在核对所选账号，未写入历史…';
   try{
    const r=await rpc('center.ownerPreview',{id:a.id,platform:a.platform});
    if(!r.ok){
     const why={overlay:'页面被登录或验证提示遮挡','identity-unknown':'页面可见，但无法确认本人身份',
      'page-unavailable':'页面未加载完成或读取中断','fans-missing':'未确认当前粉丝总数','works-missing':'未确认当前笔记总数',
      identity:'本人身份不唯一或已变化',select:'请重新选择账号',unsupported:'该平台缺少本人统计口径',missing:'页面未给出可确认的数据',login:'请核对登录状态',gate:'请先完成登录或验证',verification:'请在本人后台完成验证',busy:'正在切换账号或有其他任务'};
     output.textContent=(why[r.reason]||'未能确认本人数据')+'，未更新历史';return;
    }
    const labels={fans:'粉丝总量',works:'作品数',plays:'累计播放',reads:'累计阅读',likes:'累计获赞',reportedNet30:'平台近30天净增'};
    const data=Object.entries(labels).filter(([k])=>Number.isFinite(r.stats[k])).map(([k,v])=>v+' '+(r.stats.approx?.[k]?'约 ':'')+r.stats[k]);
    output.textContent='本次预检 · '+stamp(r.at)+' · '+(data.join('，')||'所列指标缺失')+'。仅显示已识别字段，未写入历史。';
   }catch{output.textContent='预检中断，未更新历史'}
  }
  function biliOneTime(a){
   const field=n('input','xr-input',null,{type:'text',inputmode:'numeric',maxlength:'23',autocomplete:'off',placeholder:'本人的 B 站公开 UID','aria-label':'本人的 B 站公开 UID'});
   const status=muted('仅在本次比对创作中心首页与视频稿件页，不保存 UID 或预览结果。');
   const check=button('确认是本人并预览','Eye',async()=>{
    const uid=String(field.value||'').trim();field.value='';
    if(!/^[1-9]\d{0,22}$/.test(uid)){status.textContent='请输入正确的公开 UID。';return}
    check.disabled=true;status.textContent='正在核对两个页面的本人资料…';
    try{
     const r=await rpc('center.checkBiliOnce',{id:a.id,uid,confirmed:true});
     if(!r.ok){status.textContent=({busy:'账号正在使用，请稍后再试。',login:'请先核对原窗口登录状态。',verification:'页面要求本人验证。'})[r.reason]||'未能在两页核对同一 UID 和作品，未保存。';return}
     status.textContent='本次预览 · 粉丝 '+(r.stats.approx?.fans?'约 ':'')+r.stats.fans+' · 读到 '+r.count+' 条稿件'+(r.complete?'':'（覆盖未确认）')+'。未保存或绑定账号。';
    }catch{status.textContent='核对中断，未保存。'}finally{check.disabled=false}
   });
   return div('mx-detail',[muted('“主站”是导航文字。请从自己的 B 站个人空间核实公开 UID。'),field,check,status]);
  }
  function accountInfo(a){
   const output=muted('本次仅核对后台数据，不更新历史');
   modal('账号详情',div('mx-detail',[accountName(a),muted('本机记录 '+stamp(a.at)),muted('近 30 天粉丝净增 '+sign(a.net30)+' · 截至 '+date(0)),a.note?txt(a.note):null,
    ...Object.entries(keys).filter(([k])=>a[k]!=null).map(([k,v])=>div('mx-between',[txt(v),muted(a.daysByKey[k]||''),n('strong','',val(a,k))])),
    ...a.hs.map(h=>muted(h.day+'　'+(h.fans!=null&&!comparable(h,'fans',h.day)?'历史粉丝快照（不作增量比较）　':'')+Object.entries(keys).filter(([k])=>h[k]!=null).map(([k,v])=>v+' '+val(h,k)).join('　'))),
    a.legacyConflict?muted('这条旧记录只有导航名，身份冲突仍保留。请对照原始绑定资料，或由本人在官方个人空间核实公开 UID 后申请人工核对。这里不会恢复登录或重新绑定。'):
    a.checkBiliOnce?biliOneTime(a):a.platform==='bili'?biliReadOnly(a):a.manualPreview?split(button('只读预检','Eye',()=>previewAccount(a,output)),output):a.platform==='qy'?muted('企微客户数不计作粉丝，暂不支持本人统计'):a.platform!=='demo'?muted('请核对登录、账号身份和本人读取支持情况'):null,
    a.platform==='bili'?button('B 站本人概况','History',()=>showBiliReport(biliSnapshot(d,a))):null,
    split(button('查看作品','FileText',()=>{DY.closeModal();openView('works',{platform:a.platform,owner:a.id,kw:''})}),a.supported&&!a.legacyConflict?button('更新账号','RefreshCw',()=>{DY.closeModal();return action(a.id)}):null)]))
  }
  const empty=(msg)=>div('mx-empty',[muted(msg),button('重置筛选','Undo2',()=>{duration(30);change({kw:'',owner:'',platform:''})}),button('查看采集记录','History',()=>goCenter('settings'))]);
  const sorted=(list,k,desc=true)=>list.slice().sort((a,b)=>a[k]==null?b[k]==null?0:1:b[k]==null?-1:(b[k]-a[k])*(desc?1:-1));
  const bars=(v,max)=>div('mx-track',n('i','',null,{style:'width:'+Math.min(100,Math.max(0,100*v/(max||1)))+'%'}));
  if(dash){
   const metrics=[['playN','播放','CirclePlay'],['reads','阅读','BookOpen'],['likeN','点赞 / 赞同','Sparkles'],['commentN','评论','MessageCircle'],['saveN','收藏','BookMarked'],['shareN','分享','Send']];
   const k=(available.some(x=>Number.isFinite(x[s.rank]))?s.rank:null)||metrics.find(([key])=>available.some(x=>x[key]!=null))?.[0]||'playN';
   const rank=sorted(available.filter(x=>Number.isFinite(x[k])),k),peak=rank[0]?.[k];
   const label=workKeys[k];
   root.append(div('mx-over',[div('mx-between',[n('h3','','已收录作品　'+workCount+(workCount==='—'?'':' 条')),muted('按发布日期筛选，以下为作品累计值')]),
    div('mx-totals',metrics.map(([key,t,icon])=>{
     const {measured,value,scope}=aggregate(available,key);
     const b=btn([split(ico(icon,17),txt(t)),n('strong','',value),muted(scope)],()=>change({rank:key}),'mx-measure'+(k===key?' on':''));
     b.disabled=!measured.length;b.title=measured.length?'按'+t+'查看作品排名':'尚无该指标，可切换时间范围';return b
    }))]));
   const toplist=rank.slice(0,5).map((r,i)=>div('mx-work',[txt(i+1,'mx-order'),workTitle(r),div('mx-end',[n('b','',val(r,k)),bars(r[k],peak)])]));
   const link=btn('全部作品',()=>openView('works',{sort:k,kw:''}),'mx-link');
   const fanOrder=sorted(s.byChange?current.filter(a=>Number.isFinite(a.change)):fans.measured,s.byChange?'change':'fans'),missing=current.filter(a=>!a.at);
   const switchRank=div('mx-seg',['粉丝数','日增'].map((t,i)=>btn(t,()=>change({byChange:!!i}),!!s.byChange===!!i?'on':'')));
   const availableTotal=sum(rank.map(x=>x[k]));
   const contribution=availableTotal>0&&rank.length>=3&&peak>rank.at(-1)[k]?Math.round((rank[0][k]+rank[1][k])*100/availableTotal):null;
   const scopeHint=contribution>0?muted('前两条占已统计'+label+'的 '+contribution+'%'):null;
   const accts=fanOrder.slice(0,5).map(a=>{
    const b=btn([accountName(a),div('mx-end',[s.byChange?delta(a.change):n('b','',val(a,'fans')),s.byChange?muted(a.compare||'区间内净增'):a.change!=null?split(muted('日增'),delta(a.change)):muted(shortDay(a.daysByKey.fans||day(a.at))+' 记录')])],()=>accountInfo(a),'mx-owner');
    b.title=a.compare||'查看账号详情';return b
   });
   root.append(div('mx-duo',[
    wrap('作品'+label+'榜',split(scopeHint,link),toplist.length?div('mx-ranks',toplist):empty('这段时间没有可排名的'+label+'数据')),
    wrap('账号表现',switchRank,accts.length?div('mx-ranks',accts):div('mx-empty',[muted(s.byChange?'需要连续两天的粉丝数据':'暂无粉丝记录')]))
   ]));
   const foot=div('mx-health',[split(ico('UsersRound'),txt('粉丝合计'),n('b','',fans.value),muted(fans.scope),btn('全部账号',()=>openView('accounts',{sort:'fans'}),'mx-link')),missing.length?button(missing.length+' 个账号暂无数据','CircleAlert',()=>modal('暂无数据的账号',div('mx-detail',[...missing.map(accountName),button('查看账号','UsersRound',()=>{DY.closeModal();openView('accounts')})])),'mx-warn'):null]);
   root.append(foot);
   const exact=current.filter(a=>Number.isSafeInteger(a.net30));
   const change30=n('table','mx-changes',[
     n('thead','',n('tr','',['账号','区间内最新粉丝','记录日','两日快照净增','平台近 30 天净增'].map(v=>n('th','',v)))),
     n('tbody','',current.map(a=>n('tr','',[n('td','',accountName(a)),n('td','',val(a,'fans')),n('td','',a.daysByKey.fans||'—'),n('td','',delta(a.net30)),n('td','',a.reportedNet30==null?'—':'平台明示 '+sign(a.reportedNet30))])))
   ]);
   root.append(wrap('近 30 天粉丝净增',muted('快照可比 '+exact.length+' / '+current.length+' 个账号，平台明示 '+current.filter(a=>a.reportedNet30!=null).length+' 个'),
    div('mx-stack',[muted('按北京时间 '+date(30)+' 与 '+date(0)+' 两日精确记录比较。缺任一端、重复或约数显示横线。平台列单列今日读取的近 30 天净增，截止时间以平台为准。'),div('mx-tablebox',change30)])));
   drawDash(accounts,mine,available,history);return
  }
  const visualDefault=works?'playN':'fans';
  const rows=s.visible.includes(s.sort)?sorted(data,s.sort,s.desc):works?data.slice().sort((a,b)=>(b.time||'').localeCompare(a.time||'')):sorted(data,visualDefault);
  const max=Math.max(1,Math.ceil(rows.length/s.size));s.page=Math.min(s.page,max);
  const stats=works?[
    ['已收录作品',{value:workCount}],['累计播放',aggregate(data,'playN')],
    ['累计阅读',aggregate(data,'reads')],['点赞 / 赞同',aggregate(data,'likeN')]
  ]:[
    ['账号数',{value:number(data.length)}],['粉丝合计',fans],
    ['有记录',{value:number(data.filter(a=>a.at).length)}],['暂无数据',{value:number(data.filter(a=>!a.at).length)}]
  ];
  root.append(div('mx-band',stats.map(([label,{value,scope}])=>div('mx-stack',[
    split(muted(label),n('b','',value)),scope?muted(scope):null
  ]))));
  const heads=s.visible.map(k=>n('th','',btn(keys[k]+' '+(s.sort===k?s.desc?'↓':'↑':'↕'),()=>change({desc:s.sort!==k||!s.desc,sort:k}),'mx-sort')));
  const trend=!works&&s.visible.includes('fans');
  const table=n('table','mx-table '+(works?'mx-works':'mx-accounts'),[n('thead','',n('tr','',[n('th','',works?'作品 / 发布日期':'账号 / 平台',{style:'width:'+(works?40:30)+'%'}),...heads,trend?n('th','','粉丝日增'):null,n('th','','操作')])),
   n('tbody','',rows.slice((s.page-1)*s.size,s.page*s.size).map(r=>n('tr','',[
    n('td','',works?workTitle(r):btn(accountName(r),()=>accountInfo(r),'mx-who')),
    ...s.visible.map(k=>n('td',k===s.sort?'mx-selected':'',[txt(val(r,k)),!works&&r.daysByKey[k]&&r.daysByKey[k]!==day(r.at)?muted(shortDay(r.daysByKey[k])+' 记录'):null],{title:!works?r.daysByKey[k]||'':keys[k]})),
    trend?n('td','',delta(r.change),{title:r.compare||'需要区间内连续两天的粉丝数'}):null,
    n('td','',split(btn('详情',()=>works?info(r):accountInfo(r),'mx-link'),!works&&r.supported&&!r.legacyConflict?btn(ico('RefreshCw',14),()=>action(r.id),'mx-link'):null))
   ])))],{style:'min-width:'+(335+94*(s.visible.length+(trend?1:0)))+'px;--cols:'+(s.visible.length+(trend?1:0))});
  const pager=split(button('上一页','ChevronLeft',()=>change({page:Math.max(1,s.page-1)})),txt(s.page+' / '+max),button('下一页','ChevronRight',()=>change({page:Math.min(max,s.page+1)})),pick('每页数量',s.size,[10,20,50,100].map(x=>[x,x+' 条/页']),v=>change({size:+v})));
  const reset=btn('恢复常用列',()=>{delete s.columns[fk];s.fieldKey=null;s.sort='';paint()},'mx-link');
  root.append(wrap(works?'作品明细':'账号明细',split(muted(summary),reset),rows.length?div('mx-tablebox',table):empty('没有符合筛选条件的记录')),div('mx-between',[muted('共 '+rows.length+' 条　— 表示未采集到该指标'),pager]));
  if(!works)root.querySelectorAll('.mx-table td:last-child button:nth-child(2)').forEach(b=>b.title='更新此账号');
 }

 function drawDash(accounts,mine,available,history){
  const isAccount=s.dim==='账号维度';
  
  const labels={fans:'粉丝',playN:'播放/阅读数',commentN:'评论数',likeN:'点赞数',saveN:'收藏数',shareN:'转发数',expose:'曝光数'};
  const dates=[];
  for(let t=Math.max(Date.parse(s.from),Date.parse(s.to)-89*86400000);t<=Date.parse(s.to);t+=86400000)dates.push(new Date(t).toISOString().slice(0,10));
  const days=dates.slice(-90),toMap=new Map();
  for(const h of d.history){
   const id=h.accountId+'|'+h.day;
   toMap.set(id,toMap.has(id)?null:h);
  }
  const works=isAccount?mine:available;
  const fields=['playN','reads','likeN','commentN','saveN','shareN'];
  const directDays=[];
  for(const dt of [...days].reverse()){
   const values=works.filter(r=>r.platform!=='demo'&&r.method==='后台'&&r.daily?.[dt]?.source==='后台').map(r=>r.daily[dt]);
   if(!values.length)continue;
   directDays.push(n('tr','',[n('td','',dt),...fields.map(k=>{
    const seen=values.map(x=>x[k]).filter(Number.isSafeInteger);
    return n('td','',[txt(number(sum(seen))),muted('　'+seen.length+'/'+works.length)]);
   })]));
  }
  const directTable=n('table','mx-changes',[n('thead','',n('tr','',['日期','播放','阅读','点赞','评论','收藏','分享'].map(x=>n('th','',x)))),n('tbody','',directDays)]);
  root.append(wrap('每日作品数据',muted('平台按日提供 · 各列显示覆盖数'),
   directDays.length?div('mx-tablebox',directTable):muted('未取得带日期的当日数据。累计播放、阅读和互动不计入本表。')));
  const diffs=(dt,k)=>{
   const prev=new Date(Date.parse(dt)-86400000).toISOString().slice(0,10);
   const records=k==='fans'?accounts:isAccount?mine:available;
   const values=[];
   for(const r of records){
    const point=key=>k==='fans'?toMap.get(r.id+'|'+key):r.points?.[key];
    const end=point(dt),start=point(prev);
    if(!end||!start||r.platform==='demo')continue;
    if(k==='likeN'&&r.platform==='sohu'&&(!start.sohuOwnerLike||!end.sohuOwnerLike||[r,start,end].some(v=>/公开|首赞/.test(v.evidence?.likeN||''))))continue;
    const field=k==='playN'&&end.playN==null&&start.playN==null?'reads':k;
    if(comparable(end,field,dt)&&comparable(start,field,prev))values.push(end[field]-start[field]);
   }
   return {value:sum(values),count:values.length,total:records.length};
  };
  const metrics=Object.keys(labels).filter(k=>isAccount||k!=='fans');
  if(!metrics.includes(s.metric))s.metric=metrics[0];
  const series=Object.fromEntries(metrics.map(k=>[k,days.map(day=>diffs(day,k))]));
  const daysWithValues=days.map((date,i)=>({date,i})).filter(({i})=>metrics.some(k=>Number.isFinite(series[k][i].value))).reverse();
  const dims=div('mx-seg',['账号维度','作品维度'].map((t,i)=>btn(i?'区间发布作品':'所有作品',()=>{s.dim=t;paint()},s.dim===t?'on':'')));
  const rows=daysWithValues.map(({date,i})=>n('tr','',[n('td','',date),...metrics.map(k=>n('td','',[delta(series[k][i].value),muted('　'+series[k][i].count+'/'+series[k][i].total)])) ]));
  const list=n('table','mx-changes',[n('thead','',n('tr','',[n('th','','日期'),...metrics.map(k=>n('th','',labels[k]))])),n('tbody','',rows)]);
  root.append(wrap('每日变化',dims,div('mx-stack',[muted('仅比较北京时间相邻两天的精确快照，属于采集时点差值，不代表平台整日新增。每格标出可比数 / 所选记录数。作品排除导入和来源不明值。最多展示最近 90 天。'),rows.length?div('mx-tablebox',list):muted('尚无可比的日期，隔天再更新一次即可比较。')])));
 }
 await update();
};
})();
