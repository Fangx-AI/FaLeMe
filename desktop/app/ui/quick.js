'use strict';
(()=>{
const doc=document,ui=()=>window.DY;
const node=(tag,attrs,children)=>ui().el(tag,attrs,children);
const field=(tag,opts={})=>node(tag,{class:'input',...opts});
const button=(t,fn)=>node('button',{class:'btn',onclick:fn},t);
const layout=xs=>node('div',{style:'display:grid;gap:12px;max-height:65vh;overflow:auto;padding:2px'},xs);
const select=options=>node('select',{class:'input'},options.map(([value,label])=>node('option',{value},label)));
function cover(){
 const {modal,toast}=ui();
 const ratio=select([['1080,1440','竖版 3:4'],['1920,1080','横版 16:9'],['1080,1080','方形 1:1'],['1080,1920','竖版 9:16']]);
 const title=field('textarea',{placeholder:'输入封面标题，支持手动换行',rows:2,maxlength:90}),image=field('input',{type:'file',accept:'image/jpeg,image/png,image/webp'});
 const color=field('input',{type:'color',value:'#164833'}),ink=field('input',{type:'color',value:'#ffffff'}),size=field('input',{type:'range',min:3,max:14,value:8}),position=field('input',{type:'range',min:10,max:90,value:50});
 const canvas=node('canvas',{style:'display:block;margin:auto;max-height:34vh;max-width:100%;border:1px solid #eee'}),ctx=canvas.getContext('2d');
 let picture,overflow=false;
 function draw(){
  const [w,h]=ratio.value.split(',').map(Number);
  canvas.width=w;canvas.height=h;
  ctx.fillStyle=color.value;ctx.fillRect(0,0,w,h);
  if(picture){
   const f=Math.max(w/picture.width,h/picture.height),iw=picture.width*f,ih=picture.height*f;
   ctx.drawImage(picture,(w-iw)/2,(h-ih)/2,iw,ih);
   ctx.fillStyle='#0004';ctx.fillRect(0,0,w,h);
  }
  const px=Math.round(Math.min(w,h)*size.value/100),lines=[];
  ctx.font='bold '+px+'px "Microsoft YaHei",sans-serif';ctx.textBaseline='middle';ctx.textAlign='center';ctx.fillStyle=ink.value;
  for(const part of title.value.trim().split('\n')){
   let line='';
   for(const ch of part){if(ctx.measureText(line+ch).width>w*.86){lines.push(line);line=''}line+=ch}
   lines.push(line);
  }
  const step=px*1.35,half=lines.length*step/2;
  overflow=half>h*.47;
  const mid=Math.min(h-half,Math.max(half,+position.value*h/100));
  lines.forEach((line,i)=>ctx.fillText(line,w/2,mid+(i-(lines.length-1)/2)*step));
 }
 image.onchange=async()=>{
  const f=image.files[0];if(!f)return;
  try{
   if(f.size>30*1024*1024||!['image/jpeg','image/png','image/webp'].includes(f.type))throw Error('请选择 30 MB 以内的 JPG、PNG 或 WebP');
   const next=await createImageBitmap(f);picture?.close();picture=next;draw();
  }catch(e){toast(e.message)}
 };
 for(const c of [ratio,title,ink,color,size,position])c.oninput=draw;
 const pair=(t,c)=>node('label',{style:'display:grid;grid-template-columns:80px 1fr;align-items:center;gap:10px'},[t,c]);
 draw();
 modal('封面图制作',layout([canvas,title,pair('画布比例',ratio),pair('本地底图',image),node('div',{style:'display:flex;align-items:center;gap:8px'},['底色',color,'文字',ink,button('移除底图',()=>{picture?.close();picture=null;image.value='';draw()})]),pair('字号',size),pair('位置',position)]),[{label:'关闭'},{label:'保存 PNG',primary:true,onClick:()=>{
   if(!picture&&!title.value.trim())throw Error('请先输入标题或选择底图');
   if(overflow)throw Error('文字超出画布，请缩小字号或减少文字');
   const a=node('a',{download:'封面-'+Date.now()+'.png',href:canvas.toDataURL('image/png')});a.click();return true;
 }}]);
}
function ai(mode){
 const {modal,rpc,toast}=ui(),rewrite=mode==='rewrite',video=mode==='analysis';
 const input=field('textarea',{rows:7,placeholder:video?'粘贴视频字幕、口播稿或带时间点的分镜描述':'粘贴原文',maxlength:12000});
 const answer=field('textarea',{rows:9,placeholder:'生成结果可编辑'}),check=field('input',{type:'checkbox',style:'width:auto'});
 const run=button(rewrite?'开始改写':'拆解文稿',async()=>{
  if(!input.value.trim())return toast('请先输入内容');
  if(!check.checked)return toast('请先确认发送文稿');
  run.disabled=true;const before=run.textContent;run.textContent='生成中…';
  try{
   const r=await rpc(rewrite?'ai.edit':'quick.analyze',{text:input.value,confirmed:true});
   if(!r.text)throw Error('模型未返回内容');answer.value=r.text;
  }catch(e){toast(e.message)}finally{run.disabled=false;run.textContent=before}
 });
 modal(rewrite?'文案改写':'AI爆款视频拆解 · 文稿',layout([input,node('label',{},[check,' 将上方文字发送到已配置的模型。'+(video?'仅分析文稿，不读取视频画面。':'')]),run,answer]),[{label:'关闭'},{label:'复制结果',primary:true,onClick:async()=>{if(!answer.value.trim())throw Error('还没有生成结果');await navigator.clipboard.writeText(answer.value);toast('已复制');return true}}]);
}
function search(input,chosen,apply,batch){
 const {modal,openTab}=ui();
 const words=field('textarea',{rows:5,placeholder:'每行一个关键词，例如 AI 工具、商业博主'});words.value=input.value;
 const platforms={douyin:'抖音',xhs:'小红书',kuaishou:'快手',bili:'哔哩哔哩',toutiao:'头条号',baijiahao:'百家号',zhihu:'知乎',weibo:'微博',om:'企鹅号',sohu:'搜狐号'};
 const next=new Set(chosen);
 const options=Object.entries(platforms).map(([k,t])=>node('label',{},[node('input',{type:'checkbox',checked:next.has(k),onchange:e=>e.target.checked?next.add(k):next.delete(k)}),' '+t]));
 modal(batch?'批量搜索':'选择搜索平台',layout([batch?words:null,node('div',{style:'display:grid;grid-template-columns:repeat(3,1fr);gap:12px'},options),batch?'搜索结果会保存到数据中心的关键词检索。':'']),[{label:'取消'},{label:batch?'搜索并保存':'确定',primary:true,onClick:()=>{
  if(!next.size)throw Error('请选择平台');
  if(!batch){apply([...next]);return}
  const keywords=[...new Set(words.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean))];
  if(!keywords.length||keywords.some(k=>k.length>65))throw Error('每行请输入 1 至 65 个字符');
  window.searchSeed={keyword:keywords.join('、'),keywords,platforms:[...next],runSearch:true};openTab('center');
 }}]);
}
window.DYQuick={cover,ai,search};
})();