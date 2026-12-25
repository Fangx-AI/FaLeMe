'use strict';
(()=>{
 const el=(...args)=>DY.el(...args);
 const option=(value,label)=>el('option',{value},label);
 const account=id=>DY.state.accounts.find(a=>a.platform==='xhs'&&a.id===id);
 function controls(select,persist=false){
  const ai=el('select',{class:'input','aria-label':'小红书 AI 声明'},[
   option('',persist?'逐篇确认':'请选择 AI 声明'),option('yes','笔记含AI合成内容'),option('no','未使用 AI 合成内容')]);
  const pick=el('select',{class:'input','aria-label':'小红书合集'});
  const custom=el('input',{class:'input',maxlength:'80','aria-label':'已有合集名称',placeholder:'输入小红书已有合集全名'});
  const note=el('small',{class:'xs-note',role:'status','aria-live':'polite'});
  const grid=el('div',{class:'xs-fields'},[
   el('label',{},[persist?'默认合集':'加入合集',pick,custom]),
   el('label',{},[persist?'默认 AI 声明':'AI 声明',ai])
  ]);
  const original=el('input',{type:'checkbox','aria-label':'本篇声明原创'});
  const rights=persist?el('small',{class:'xs-note'},'原创声明按作品单独确认，默认关闭。'):el('label',{class:'xs-original'},[original,'原创声明 · 我确认本篇是本人原创，符合平台要求']);
  const box=el('div',{class:'xs-settings'},[grid,rights,note]);
  const message=()=>persist?'按小红书账号保存。图文、长文可单篇调整，通用排期按预览时的设置执行。':'仅对本篇生效。实际合集与声明将在平台回读。';
  let seq=0,loaded='',names=[];
  const sync=()=>{custom.hidden=pick.value!=='custom';if(!custom.hidden)custom.focus()};
  pick.onchange=sync;
  const toggle=disabled=>{for(const x of [pick,custom,ai])x.disabled=disabled};
  async function reload(){
   const rev=++seq,a=account(select.value);
   loaded='';original.checked=false;ai.value='';custom.value='';custom.hidden=true;toggle(true);
   pick.replaceChildren(option('','不加入合集'));
   if(!a){note.textContent='请先选择小红书账号';return}
   note.textContent='正在读取账号设置…';
   try{
    const v=await DY.rpc('xhs.preferences',{accountId:a.id,name:a.name});
    if(rev!==seq||select.value!==a.id)return;
    names=[...new Set([...v.choices,v.collection].filter(Boolean))];
    names.forEach((n,i)=>pick.append(option(String(i),n)));
    pick.append(option('custom','填写其他已有合集…'));
    pick.value=v.collection?String(names.indexOf(v.collection)):'';
    ai.value=v.ai===true?'yes':v.ai===false?'no':'';
    loaded=a.id;toggle(false);note.textContent=message();
   }catch(e){if(rev===seq)note.textContent=e.message}
  }
  function read(){
   if(!loaded||loaded!==select.value)throw Error('请等待账号设置加载完成');
   const collection=pick.value==='custom'?custom.value.trim():pick.value===''?'':names[Number(pick.value)];
   if(pick.value==='custom'&&!collection)throw Error('请输入已有合集名称或选择不加入合集');
   if(!persist&&!ai.value)throw Error('请确认小红书 AI 声明');
   return {collection,...(persist?{}:{original:original.checked}),ai:ai.value?ai.value==='yes':null};
  }
  select.addEventListener('change',reload);reload();
  return {box,ai,read,note,reload};
 }
 function panel(){
  const accounts=DY.state.accounts.filter(a=>a.platform==='xhs'&&!a.provisional);
  const picker=el('select',{class:'input','aria-label':'设置小红书账号'},accounts.length?accounts.map(a=>option(a.id,a.name)):[option('','尚未添加小红书账号')]);
  const c=controls(picker,true);
  const save=el('button',{class:'btn btn-primary',disabled:!accounts.length,onclick:async()=>{
   const a=account(picker.value);
   if(!a)return;
   try{
    const args=c.read();
    save.disabled=true;picker.disabled=true;
    await DY.rpc('xhs.preferences',{accountId:a.id,name:a.name,write:true,...args});
    await c.reload();c.note.textContent='已保存到「'+a.name+'」。已预检的作品和已排队任务保持原设置。';
    DY.toast('小红书后台设置已保存');
   }catch(e){c.note.textContent=e.message}finally{save.disabled=false;picker.disabled=false}
  }},'保存小红书设置');
  return el('div',{class:'xs-panel'},[
   el('label',{},['小红书账号',picker]),c.box,
   el('div',{class:'xs-actions'},[save,el('small',{},'仅使用已有合集。找不到指定合集时停止，不创建新合集。')])
  ]);
 }
 function card(){return el('section',{class:'card xs-card'},[el('h3',{},'小红书后台设置'),panel()])}
 function open(){DY.modal('小红书后台设置',panel(),[{label:'关闭'}])}
 window.XhsSettings={controls,card,open};
})();