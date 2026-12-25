'use strict';
// Inspect a named tab in the note manager only after checking the account.
function queue({name,label,switchTab=false}){
 const q=s=>[...document.querySelectorAll(s)].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden');
 if(!['审核中','未通过'].includes(label)||location.origin!=='https://creator.xiaohongshu.com'||!['/creator/notemanage','/new/note-manager'].includes(location.pathname)||q('.name-box').length!==1||q('.name-box')[0].innerText.trim()!==name)return null;
 const tab=q('.tab-item').filter(e=>e.innerText.trim()===label);
 if(tab.length!==1)return null;
 if(switchTab){tab[0].click();return true}
 if(!tab[0].matches('.active,.tab-item--active'))return null;
 const count=q('.note-card').length;
 if(count)return {count,empty:false};
 return document.body.innerText.split('\n').some(s=>s.trim()==='没有找到相关笔记')?{count:0,empty:true}:null;
}
async function verifyQueue(t,name){
 const result={};
 for(const label of ['审核中','未通过']){
  if(!await t.call(queue,{name,label,switchTab:true}))throw Error('未能打开'+label+'列表，已停止');
  await t.wait(1300);
  let prior;
  const row=await t.until(async()=>{
   const state=await t.call(queue,{name,label});
   if(!state){prior=null;return false}
   const ok=prior&&prior.count===state.count;prior=state;return ok?state:false;
  },'未查到稳定的'+label+'列表',15000);
  result[label]=row.count;
 }
 return result;
}
module.exports={verifyQueue,queue};