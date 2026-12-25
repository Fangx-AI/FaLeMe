'use strict';
// Read only visible cards in the logged-in creator's own note manager.
function scan({name,title,at,link=false,publishedTab=false,exactMinute=false,series=false}){
 if(location.origin!=='https://creator.xiaohongshu.com'||!['/creator/notemanage','/new/note-manager'].includes(location.pathname))return null;
 const all=s=>[...document.querySelectorAll(s)].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden');
 const clean=s=>String(s||'').normalize('NFC').replace(/[\u200b\ufeff]/g,'').trim();
 const names=all('.name-box');
 if(names.length!==1||clean(names[0].innerText)!==name)return null;
 const tab=all('.tab-item.active,.tab-item.tab-item--active').map(e=>clean(e.innerText)).join('');
 const cards=all('.note-card');
 if(!cards.length||!Number.isFinite(Date.parse(at)))return null;
 const list=cards.map(e=>{
  const s=e.innerText,m=s.match(/(20\d\d)[年/.-](\d{1,2})[月/.-](\d{1,2})日?\s+(\d\d?):(\d\d)/);
  const time=m?Date.parse(m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0')+'T'+m[4].padStart(2,'0')+':'+m[5]+':00+08:00'):NaN;
  const exact=s.split('\n').some(v=>clean(v)===clean(title)||clean(v).replace(/^(?:审核中|审核处理中|待审核|已发布)\s*/,'')===clean(title));
  return {e,time,s,exact};
 });
 const from=series?Math.floor(Date.parse(at)/60000)*60000:Date.parse(at)-60000,until=Date.parse(at)+900000;
 const matched=list.filter(x=>x.exact&&(exactMinute?x.time===Math.floor(Date.parse(at)/60000)*60000:x.time>=from&&x.time<=until));
 const valid=list.filter(x=>Number.isFinite(x.time)),newest=valid.length?Math.max(...valid.map(x=>x.time)):null;
 const summary={count:list.length,dated:valid.length,newest,tab:tab.slice(0,18),matches:matched.length,same:list.filter(x=>x.exact).map(x=>x.time)};
 // Require positive coverage through the original attempt, never infer absence from a blank list.
 const absent=all('.tab-item.active,.tab-item.tab-item--active').length===1&&/^全部/.test(tab)&&valid.length===list.length&&newest<from&&list.length>=2;
 if(matched.length!==1)return {...summary,absent};
 const {s,e}=matched[0];
 if(/未通过|不通过|违规|仅自己|失败|已删除|已下架|私密/.test(s))return {...summary,absent:false,blocked:true};
 const phase=/审核中|待审核|审核处理中/.test(s)?'review':/已发布|已发表/.test(s)||/^已发布/.test(tab)?'published':'submitted';
 if(publishedTab&&phase==='submitted'&&/^全部/.test(tab)){
  const tabs=all('.tab-item').filter(e=>/^已发布(?:[（(\s\d]|$)/.test(clean(e.innerText)));
  if(tabs.length===1){tabs[0].click();return {switching:true}}
 }
 if(link&&phase!=='review'){
  const img=e.querySelector('img.content');if(img)img.click();
 }
 return {...summary,absent:false,phase};
}
function notice(){
 if(location.origin!=='https://creator.xiaohongshu.com')return 'unknown';
 const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
 const text=[...document.querySelectorAll('[role=alert],[role=dialog],.d-modal,.d-toast,.d-message,.d-notification,[class*=toast],[class*=dialog],[class*=verify]')].filter(visible).map(e=>e.innerText).join('\n');
 const page=document.body.innerText.split('\n').filter(s=>s.length<38).join('\n');
 if(/扫码验证|安全验证|需要验证身份|请扫码|身份验证|验证后发布|请完成验证/.test(text+'\n'+page)||[...document.querySelectorAll('iframe')].some(e=>visible(e)&&e.clientHeight>100&&/captcha|verify/i.test(e.src)))return 'verify';
 if(/发布失败|发表失败|提交失败|请稍后再试|笔记发布异常|发布次数已达/.test(text+'\n'+page))return 'failed';
 if(/^(发布成功|笔记发布成功|已发布成功|发表成功|提交成功|作品已提交审核|笔记已提交审核)[！!。]?$/m.test(page+'\n'+text))return 'submitted';
 if(/确认发布|继续发布|确定发布/.test(text))return 'dialog';
 return '';
}
async function read(t,wc,site,row,{needAbsence=false,post=false}={}){
 const arg={name:row.name,title:row.form.title,at:row.clickedAt||row.at,exactMinute:row.channel==='xhs-foreground',series:row.channel==='xhs-series'};
 await t.go(site.worksUrl);
 let last;
 const stable=async()=>{
  const r=await t.call(scan,arg);
  if(!r||!r.dated)return false;
  const k=JSON.stringify(r);
  if(k!==last){last=k;return false}
  if(post&&!r.phase&&!r.blocked)return false;
  return r;
 };
 let r=await t.until(stable,'作品列表未返回稳定记录',post?21000:34000);
 if(needAbsence||!r.phase||r.phase==='review')return r;
 if(r.phase==='submitted'){
  const result=await t.call(scan,{...arg,publishedTab:true});
  if(result?.switching){
   const confirmed=await t.until(async()=>{const x=await t.call(scan,arg);return x?.phase==='published'&&/^已发布/.test(x.tab)?x:false},'已发布列表未匹配',10000).catch(()=>null);
   if(!confirmed)return r;
   r=confirmed;
  }
 }
 let url='';
 wc.setWindowOpenHandler(({url:u})=>{
  const clean=u.split(/[?#]/)[0];
  if(/^https:\/\/www\.xiaohongshu\.com\/(?:explore|discovery\/item)\/[a-z0-9]+$/i.test(clean))url=clean;
  return {action:'deny'};
 });
 try{
  const same=await t.call(scan,{...arg,link:true});
  if(!same||same.phase!==r.phase)return r;
  await t.wait(1300);
  return {...r,url};
 }finally{if(!wc.isDestroyed())wc.setWindowOpenHandler(()=>({action:'deny'}))}
}
module.exports={scan,notice,read};
