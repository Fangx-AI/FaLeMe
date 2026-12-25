'use strict';
const day=ms=>new Date(ms+28800000).toISOString().slice(0,10);
function when(raw,now=Date.now()){
 const s=String(raw||'').trim().replace(/^发布于\s*/,'');
 const today=day(now), clock=new Date(now+28800000).toISOString().slice(11,16);
 const specific=s.match(/^(?:(20\d\d)[-/.年])?(\d{1,2})[-/.月](\d{1,2})(?:日)?(?:\s+(\d{1,2}:\d{2}))?/);
 if(specific){
  const [,y,m,d,t]=specific;
  let date=(y||today.slice(0,4))+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0');
  if(!y&&date>today)date=(+today.slice(0,4)-1)+date.slice(4);
  const stamp=Date.parse(date+'T00:00:00+08:00');
  if(!Number.isFinite(stamp)||day(stamp)!==date||date>today)return '';
  return date+(t?' '+t.padStart(5,'0'):'')
 }
 const literal=s.match(/^(今天|昨天|前天)\s*(\d{1,2}:\d{2})?/);
 if(literal)return day(now-['今天','昨天','前天'].indexOf(literal[1])*86400000)+(literal[2]?' '+literal[2].padStart(5,'0'):'');
 if(/^刚刚/.test(s))return today+' '+clock;
 const delta=s.match(/^(\d+)\s*(秒|分钟|小时|天)前/);
 if(!delta)return '';
 const unit={秒:1000,分钟:60000,小时:3600000,天:86400000}[delta[2]];
 const stamp=now-unit*Number(delta[1]);
 if(!Number.isFinite(stamp)||Math.abs(stamp-now)>366*86400000)return '';
 // Round-down relative timestamps can straddle midnight. Do not classify these as today.
 if(day(stamp)===today&&day(stamp-unit+1)!==today)return '';
 return new Date(stamp+28800000).toISOString().slice(0,unit>3600000?10:16).replace('T',' ')
}
const MIN_LIKES=1000;
function begin(today){return day(Date.parse(today+'T00:00:00+08:00')-29*86400000)}
function qualified(row,today){
 if(row.format!=='视频'||!Number.isFinite(row.likeN)||row.likeN<MIN_LIKES||row.digest||row.archive||row.local||row.kind==='mine'||/编辑/.test(row.dateText||''))return false;
 const date=String(row.time||'').slice(0,10);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>today||date<begin(today))return false;
 const n=Date.parse(date+'T00:00:00+08:00');
 return Number.isFinite(n)&&day(n)===date
}

function current(rows,at=Date.now()){
 const seen=new Map(),today=day(at),tracked=new Map(),issues=new Map();
 for(const r of rows){
  if(!['peer','query'].includes(r.kind)||r.local||r.archive||!['xhs','douyin','sph'].includes(r.platform)||!r.url)continue;
  if(r.digest){if(r.issue&&r.issue<=today)issues.set(r.url,r);continue}
  if(r.kind==='peer')tracked.set(r.url,r);
  if(!r.radar)continue;
  const prior=seen.get(r.url);
  if(!prior||!prior.time&&r.time||!!prior.time===!!r.time&&r.at>prior.at)seen.set(r.url,r);
 }
 const all=[...seen.values()];
 const hot=all.filter(x=>qualified(x,today)&&x.measured?.includes('likeN')&&Number.isFinite(Date.parse(x.at))).sort((a,b)=>b.likeN-a.likeN||b.at.localeCompare(a.at));
 const daily=[...issues.values()].filter(x=>x.issue===today).sort((a,b)=>b.issue.localeCompare(a.issue)||(b.likeN??-1)-(a.likeN??-1));
 const videos=[...tracked.values()].filter(x=>!x.digest&&x.kind==='peer'&&x.format==='视频').sort((a,b)=>String(b.time||'').localeCompare(a.time||'')||a.position-b.position);
 const recent=all.filter(x=>!x.digest&&x.radar&&x.format==='视频'&&x.time&&x.time>=day(at-7*86400000)&&x.time<=today+' 23:59').sort((a,b)=>b.time.localeCompare(a.time));
 const catalog=[...new Map([...issues,...tracked,...seen]).values()].sort((a,b)=>String(b.issue||b.time||'').localeCompare(a.issue||a.time||'')||b.at.localeCompare(a.at));
 return {today,since:begin(today),minLikes:MIN_LIKES,hot,daily,videos,recent,catalog}
}
module.exports={day,when,current,begin,qualified,MIN_LIKES};

