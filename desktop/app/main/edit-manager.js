'use strict';
const {withEditorFocus}=require('./xhs-options');
const {scan}=require('./xhs-receipt');
function card({name,at,hover,click}){
 if(location.origin!=='https://creator.xiaohongshu.com'||!['/new/note-manager','/creator/notemanage'].includes(location.pathname))return null;
 const all=(sel,e=document)=>[...e.querySelectorAll(sel)].filter(n=>n.getClientRects().length&&getComputedStyle(n).visibility==='visible');
 const ns=all('.name-box');
 if(ns.length!==1||ns[0].innerText.trim()!==name||all('[role=dialog],.d-modal,.d-dialog,.d-modal-mask,[class*=captcha]').length)return null;
 const cards=all('.note-card').filter(e=>e.innerText.includes(at));
 if(cards.length!==1||/审核中|审核处理中|待审核|未通过|违规|已下架|私密|仅自己/.test(cards[0].innerText))return null;
 const e=cards[0];
 if(!hover&&!click)e.scrollIntoView({block:'center',behavior:'instant'});
 const list=all('.note-card__action-btn:not(.note-card__action-btn--del)',e);
 const boxes=list.map(b=>{const r=b.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}});
 if(!hover)return boxes;
 const i=boxes.findIndex(p=>p.x===hover.x&&p.y===hover.y);
 if(i<0||!list[i].contains(document.elementFromPoint(hover.x,hover.y)))return false;
 const tips=all('.d-popover-tooltip').filter(e=>Number(getComputedStyle(e).opacity)>0);
 if(tips.length!==1||!['编辑','编辑笔记'].includes(tips[0].innerText.trim()))return false;
 if(click)list[i].click();
 return true
}
async function open({t,wc,site},{row,noteId,lookupTitle}){
 const arg={name:row.name,at:row.clickedAt,title:lookupTitle||row.form.title,exactMinute:true};
 const at=new Date(Date.parse(row.clickedAt)+28800000).toISOString().slice(0,16).replace('T',' ');
 await t.go(site.worksUrl);
 const found=await t.until(async()=>{const r=await t.call(scan,arg);return r?.dated&&r.matches&&r},'作品管理未加载',26000);
 if(found.phase==='review'&&found.matches===1)throw Object.assign(Error('原帖正在审核，未编辑'),{code:'REVIEW'});
 if(!found.phase||found.phase==='review'||found.matches!==1)throw Error('原帖审核中、不可编辑或发布时间不唯一');
 let link='',route='';
 wc.setWindowOpenHandler(({url})=>{
  const u=new URL(url);
  if(u.origin==='https://www.xiaohongshu.com'&&u.pathname.endsWith('/'+noteId))link=u.pathname;
  if(u.origin==='https://creator.xiaohongshu.com'&&u.pathname==='/publish/update'&&u.searchParams.get('id')===noteId)route=u.href;
  return {action:'deny'}
 });
 try{
  await t.call(scan,{...arg,link:true});
  await t.until(()=>link,'作品链接与原帖不匹配，未操作',4000);
  if(!['/explore/'+noteId,'/discovery/item/'+noteId].includes(link))throw Error('作品链接未核实');
  await withEditorFocus(wc,async()=>{
   const base={at,name:row.name};
   const boxes=await t.call(card,base);
   if(!boxes?.length)throw Error('原帖卡片不可用');
   for(const hover of [...boxes].reverse()){
    t.guard();wc.sendInputEvent({type:'mouseMove',x:215,y:140});await t.wait(760);
    wc.sendInputEvent({type:'mouseMove',...hover});await t.wait(890);
    if(!await t.until(()=>t.call(card,{...base,hover}),'未发现编辑提示',1400).catch(()=>false))continue;
    if(!await t.call(card,{...base,hover,click:true}))throw Error('编辑入口变化');
    return;
   }
   throw Error('未核实官方编辑按钮');
  });
  await t.wait(1100);if(route)await t.go(route);
 }finally{wc.setWindowOpenHandler(()=>({action:'deny'}))}
 await t.until(()=>t.call(id=>location.pathname==='/publish/update'&&new URLSearchParams(location.search).get('id')===id&&!!document.querySelector('.tiptap.ProseMirror[contenteditable=true]')&&!!document.querySelector('.format-img img.preview'),noteId),'未进入原帖编辑器',22000);
 await t.wait(1400)
}
module.exports={open,card};

