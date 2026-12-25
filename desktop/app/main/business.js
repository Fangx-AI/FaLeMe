'use strict';
const catalog={
 '1783725999':['dontbesilent 聊赚钱','直播复盘'],
 '1660516524':['小马宋商业观察','营销与品牌'],
 '1695418514':['一人公司丨商业人物故事','创业访谈'],
 '1701927638':['铁林想聊 ｜ 一人公司','个人商业'],
 '1697785250':['搞钱搞流量','流量与转化'],
 '1719563087':['自由指北','副业案例'],
 '1760676812':['搞钱学姐','个人商业'],
 '1896861990':['悄悄赚钱','变现案例']
};
function pod(id){
 if(!Object.hasOwn(catalog,id))throw Error('节目不在公开目录中');
 const [name,tag]=catalog[id];
 return {id:'pod-'+id,platform:'podcast',tag,name,url:'https://podcasts.apple.com/cn/podcast/id'+id,group:'business'};
}
function list(){
 return [pod('1783725999'),...Object.keys(catalog).filter(k=>k!=='1783725999').map(pod),
  {id:'ezweekly',platform:'ezweekly',name:'独立开发变现周刊',url:'https://www.ezindie.com/weekly',tag:'产品与收入',group:'business'}];
}
function normalizeEpisode(id,t){
 if(!Object.hasOwn(catalog,id)||!String(t.title||'').trim()||!/^\d{7,18}$/.test(String(t.episode||''))||isNaN(Date.parse(t.time)))return null;
 return {title:t.title.trim(),author:t.author||'',time:t.time,minutes:t.minutes||null,url:pod(id).url+'?i='+t.episode};
}
async function read(peer,signal){
 const options={signal:AbortSignal.any([signal,AbortSignal.timeout(20000)]),redirect:'error'};
 if(peer.id==='ezweekly'){
  const r=await fetch('https://www.ezindie.com/weekly',options);
  if(!r.ok)throw Error('周刊页面暂不可用 '+r.status);
  const rows=[],html=await r.text();
  for(const [,href,body] of html.matchAll(/<a href="(\/weekly\/issue-\d+)" class="weekly-card"([^]*?)<\/a>/g)){
   const time=body.match(/datetime="([^"]+)"/)?.[1],n=body.match(/<h3[^>]*>([^<]+)</)?.[1],a=body.match(/class="weekly-description"[^>]*>([^<]*)</)?.[1];
   if(n&&time)rows.push({url:'https://www.ezindie.com'+href,time,title:n+(a?' '+a:'')});
  }
  if(!rows.length)throw Error('未找到周刊条目');return rows;
 }
 const id=peer.id.replace(/^pod-/,'');pod(id);
 const r=await fetch('https://itunes.apple.com/lookup?id='+id+'&country=cn&entity=podcastEpisode&limit=200',options);
 if(!r.ok)throw Error('Apple 播客目录暂不可用 '+r.status);
 const j=await r.json();
 const rows=j.results.filter(t=>t.kind==='podcast-episode'&&String(t.collectionId)===id).map(t=>normalizeEpisode(id,{title:t.trackName,author:j.results[0].artistName,time:t.releaseDate,episode:t.trackId,minutes:Math.round(t.trackTimeMillis/60000)})).filter(Boolean);
 if(!rows.length)throw Error('没有识别到该节目的单集');return rows;
}
module.exports={pod,list,normalizeEpisode,read};
