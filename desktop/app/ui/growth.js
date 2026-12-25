'use strict';
(function(){
 function growth(row){
  const available=Object.entries(row.points||{}).filter(([d,x])=>/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(x?.playN)).sort(([a],[b])=>a.localeCompare(b));
  if(available.length<2)return null;
  const [[from,a],[to,b]]=available.slice(-2);
  const hours=(Date.parse(b.at)-Date.parse(a.at))/36e5;
  if(!Number.isFinite(hours)||hours<=0||b.playN<a.playN)return null;
  return {from,to,delta:b.playN-a.playN,hours,rate:(b.playN-a.playN)*24/hours};
 }
 function coverage(rows){
  const ids=new Set(rows.map(x=>x.platform+'|'+(x.url||x.id)));
  return {hits:rows.length,links:ids.size,plays:rows.filter(x=>Number.isFinite(x.playN)).length,comparable:rows.filter(x=>growth(x)).length};
 }
 if(typeof module!=='undefined')module.exports={growth,coverage};else window.StudioStats={growth,coverage};
})();