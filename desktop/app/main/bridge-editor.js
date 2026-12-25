'use strict';
const {labels}=require('./bridge-kit'),upload=require('./bridge-upload');
const video=p=>['sph','douyin'].includes(p);
function plan(p,form){
 if(!Object.hasOwn(labels,p))throw Error('未知平台');
 const read=v=>typeof v==='string'?v.replace(/\r\n?/g,'\n').trim():'';
 const title=read(form.title),body=read(form.body);
 if(!title&&p!=='weibo')throw Error('请填写标题');
 if(p==='wechat'&&Array.from(title).length>64)throw Error('公众号标题请控制在 64 字以内');
 if(!body&&!video(p))throw Error('请填写正文');
 if(/[\n]/.test(title)||title.length>200||body.length>100000)throw Error('标题需为单行，请检查稿件长度');
 const text=[title,body].filter(Boolean).join('\n');
 if(p==='weibo'&&Array.from(text).length>140)throw Error('此入口支持 140 字以内的短微博，请精简正文');
 return {title,body,text};
}
function readName(p){
 if(/login|passport/i.test(location.pathname))return '';
 const sel={xhs:'.name-box',weibo:'.woo-tab-nav a[title][href*="/u/"]',douyin:'[class*=account-trigger] [class^=name-]',wechat:'.acount_box-nickname,.account_box-panel-head__nickname,.weui-desktop-account__nickname,.weui-desktop-name,.weui-desktop-account__name,.account_nickname',sph:'.finder-nickname,.account-name,.user-info .nickname,.header .nickname,.finder-name'}[p];
 const found=[...document.querySelectorAll(sel)].filter(e=>e.getClientRects().length).map(e=>(p==='weibo'?e.title:e.innerText)?.trim()).filter(n=>n&&n.length<=60&&!/\n|登录|切换账号|二维码/.test(n));
 return new Set(found).size===1?found[0]:'';
}
async function identify(t,p,name,ms=30000){
 const nick=await t.until(()=>t.call(readName,p),'未核实平台昵称，请先登录或检查账号',ms);
 if(name&&nick!==name)throw Error('当前平台昵称与所选账号不一致，已停止');
 return nick;
}
function inspect({p,title,body,text,name,ai,topics}){
 const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
 const all=s=>[...document.querySelectorAll(s)].filter(visible);
 const clean=s=>String(s||'').normalize('NFC').replace(/[\s\u200b\ufeff]/g,'');
 const same=(s,v)=>{const a=all(s);return a.length===1&&clean(a[0].value??a[0].innerText)===clean(v)};
 const button=label=>all('button,[role=button],.weui-desktop-btn').some(e=>e.innerText.trim()===label&&!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&!/disabled/.test(e.className));
 if(p==='xhs')return same('input.d-text[placeholder*="填写标题"]',title)&&all('.publish-page-preview .article-publish-preview').length&&all('xhs-publish-btn').length?'已进入长文笔记预览，需在官方页面核对封面与可见范围':'';
 if(p==='weibo')return same('textarea[placeholder*="新鲜事"]',text)&&button('发送')?'短微博回读完整，发送按钮可用':'';
 if(p==='wechat')return clean(document.querySelector('#title')?.value)===clean(title)&&same('.rich_media_content .ProseMirror[contenteditable=true]',body)&&same('.appmsg_account_name',name)&&same('.title-editor__input .ProseMirror[contenteditable=true]',title)&&all('#js_cover_area .js_cover_preview_new').length&&button('发表')?'标题、正文和封面已回读，发表按钮可用':'';
 const ed=all(p==='sph'?'.input-editor[contenteditable]':'.zone-container[contenteditable=true]');
 if(ed.length!==1)return '';
 const normalized=x=>String(x||'').replace(/[\u200b\ufeff]/g,'').replace(/[ \t\u00a0]+/g,' ').replace(/\n+/g,'\n').trim();
 if(normalized(ed[0].innerText)!==normalized(body))return '';
 const actual=[...ed[0].querySelectorAll(p==='sph'?'[data-type="topic"]':'[data-mention="#"]')].map(e=>e.innerText.trim().replace(/^#/,''));
 const wanted=topics||[...String(body||'').matchAll(/#([^\s#]+)/g)].map(x=>x[1]);
 if(JSON.stringify(actual)!==JSON.stringify(wanted))return '';
 if(p==='sph'&&all('.post-position-wrap')[0]?.innerText.trim()!=='不显示位置')return '';
 const declared=p==='sph'?all('.mark-tag-select .select-display')[0]?.innerText.trim()==='含AI生成内容':document.body.innerText.includes('作者声明：内容由AI生成');
 if(typeof ai!=='boolean'||ai!==declared)return '';
 const v=all('video').find(e=>e.readyState>=2&&e.videoWidth&&Number.isFinite(e.duration)&&e.duration>0);
 if(!v||/^(?:上传失败|上传中|重新上传中|转码中|正在上传)(?:\s|\.|…|\d|$)/m.test(document.body.innerText))return '';
 if(p==='douyin'){
  if(!same('[class^=user-name-]','@'+name)||!same('input[placeholder*="填写作品标题"]',title)||body&&!same('.zone-container[contenteditable=true]',body)||!button('发布'))return '';
  }else if(!same('input[placeholder*="短标题"]',title)||body&&!same('.input-editor[contenteditable]',body)||!all('.post-media-preview-wrap').some(e=>e.innerText.split('\n').some(x=>x.trim()===name))||!all('.cover-preview-wrap img').some(e=>e.naturalWidth>0)||!button('发表'))return '';
 return '预览 '+Math.round(v.duration)+' 秒 · '+v.videoWidth+'×'+v.videoHeight+'，请核对封面及可见范围';
}
async function verify(t,p,form,name,ms){
 return t.until(()=>t.call(inspect,{p,...form,name}),'无法确认预览完整，请打开官方页面检查',ms??(video(p)?180000:20000));
}
async function prepare(t,p,form,name,file,stage){
 const {title,body,text}=form;
 const ready=s=>t.until(()=>t.call(s=>[...document.querySelectorAll(s)].some(e=>e.getClientRects().length),s),'编辑器未就绪，请检查官方页面');
 const click=async(sel,label)=>t.until(()=>t.call(({sel,label})=>{
  const b=[...document.querySelectorAll(sel)].filter(e=>e.getClientRects().length&&!e.disabled&&e.innerText?.trim()===label).pop();
  if(!b)return false;
  b.click();return true;
 },{sel,label}),'未找到「'+label+'」，已停止');
 stage('核对平台昵称');
 await identify(t,p,name);
 stage('正在打开编辑器');
 if(p==='xhs'){
  await click('.creator-tab','写长文');await click('button,span,div','开始写作');
  await ready('.new-article-workspace textarea.title-input');
  await t.fill('.new-article-workspace textarea.title-input',title);
  await t.fill('.article-editor[contenteditable=true]',body);
  await click('button.article-next-button','下一步');
 }else if(p==='weibo'){
  await ready('textarea[placeholder*="新鲜事"]');
  await t.fill('textarea[placeholder*="新鲜事"]',text);
 }else if(p==='wechat'){
  await click('.new-creation__menu-item,.new-creation__menu-title,.new-creation__menu-item-title','文章');
  const sel='.title-editor__input .ProseMirror[contenteditable=true]';
  await ready(sel);
  await t.until(()=>t.call(n=>document.querySelector('.appmsg_account_name')?.innerText.trim()===n,name),'公众号编辑器昵称不匹配');
  await t.fill(sel,title);
  await t.fill('.rich_media_content .ProseMirror[contenteditable=true]',body);
  stage('正在生成标题封面并核对裁剪');
  await require('./bridge-cover')(t,title);
 }else{
  if(p!=='douyin')throw Error('请使用独立视频号窗口');
  await t.go(require('./platforms').get(p).publishUrl);
  stage('正在上传视频，平台可能自动保存草稿');
  await upload(t,file);
  const sel='input[placeholder*="填写作品标题"]';
  await ready(sel);await t.fill(sel,title);
  if(body)await t.fill('.zone-container[contenteditable=true]',body);
 }
 stage('正在检查预览与内容');
 return verify(t,p,form,name);
}
module.exports={plan,video,identify,prepare,verify,readName,inspect};
