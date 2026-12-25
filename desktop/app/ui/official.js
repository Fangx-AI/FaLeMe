'use strict';
(function(){
 const sites={wechat:'微信公众号',xhs:'小红书',douyin:'抖音',toutiao:'头条号',bili:'哔哩哔哩',kuaishou:'快手',sph:'微信视频号',baijiahao:'百家号',zhihu:'知乎',csdn:'CSDN'};
 const work={playN:'播放',reads:'阅读',likeN:'点赞 / 赞同',commentN:'评论',shareN:'分享',saveN:'收藏',gained:'吸粉量',finish:'完播率(%)',finish5:'5秒完播率(%)',seconds:'平均观看秒数',expose:'曝光',coin:'投币',bullet:'弹幕',heart:'喜欢',watch:'在看'};
 const priority=['totalFansCount','netFansCount','playCount','readCount','diggCount','commentCount','shareCount','collectCount','publishCount','riseFansCount','cancelFansCount'];
 function project(cache,from,to){
  const groups=Object.values(cache.groups),rows=[],history=[],accounts=[],fields={},metrics={};
  for(const g of groups){
   for(const a of g.accounts){
    const trend=g.trends.find(t=>t.owner===a.id),stats={},daily=new Map();
    const options=fields[a.platform]??={};
    for(const m of trend?.metrics||[]){
     const key='m_'+m.key;
     const label=(m.label||m.key)+(m.kind==='rate'?'（原值）':'');
     options[key]=label;metrics[key]??=label;
     const pairs=Object.entries(m.days).filter(([day,v])=>day>=from&&day<=to&&Number.isFinite(v)).sort(([a],[b])=>a.localeCompare(b));
     if(!pairs.length)continue;
     for(const [day,v] of pairs){
      if(!daily.has(day))daily.set(day,{accountId:a.id,day,at:trend.at,platform:a.platform,name:a.name});
      daily.get(day)[key]=v;
     }
     const sum=pairs.reduce((s,[,v])=>s+v,0);
     stats[key]=m.agg==='LAST'?pairs.at(-1)[1]:+(sum/(m.agg==='AVG'?pairs.length:1)).toFixed(4);
    }
    history.push(...daily.values());
    accounts.push({...a,...stats,stats:{fans:stats.m_totalFansCount,works:stats.m_publishCount},at:daily.size?trend.at||g.updated.account:null,days:daily.size});
    for(const w of g.works)if(w.owner===a.id)rows.push({...w,name:a.name});
   }
  }
  rows.sort((a,b)=>b.time.localeCompare(a.time));
  history.sort((a,b)=>b.day.localeCompare(a.day));
  return {accounts,rows,history,sites,fields,metrics,logs:cache.log};
 }
 const order=fields=>Object.fromEntries([...new Set([...priority.map(k=>'m_'+k),...Object.keys(fields)])].filter(k=>fields[k]).map(k=>[k,fields[k]]));
 const api={sites,work,project,order};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 else window.DYOfficial=api;
})();