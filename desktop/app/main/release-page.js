'use strict';
// Self-contained checks run in the official editor immediately before any click.
function check({p,form:f,name,count,expected,commit=false,mediaOnly=false}){
 const all=s=>[...document.querySelectorAll(s)].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden');
 const one=s=>{const xs=all(s);return xs.length===1?xs[0]:null};
 const norm=t=>String(t??'').normalize('NFC').replace(/[\u200b\ufeff]/g,'').replace(/\u00a0/g,' ').replace(/\r\n?/g,'\n').trim();
 const val=e=>norm(e?.value??e?.innerText);
 const page=document.body.innerText,sp=p==='sph',dy=p==='douyin',red=p==='xhs';
 const movie=f.kind==='video';
 const path=location.pathname;
 if(!({sph:path==='/micro/content/post/create',douyin:path==='/creator-micro/content/post/video',xhs:path==='/publish/publish'})[p])return {error:'编辑器已切换'};
 const problems=[];
 const requireOK=(ok,label)=>{if(!ok)problems.push(label)};
 const preview=val(one('.post-media-preview-wrap'));
 const author=sp?preview.split('\n').map(x=>x.trim()).includes(name):dy?val(one('[class^=user-name-]'))==='@'+name:val(one('.name-box'))===name;
 requireOK(author,'账号');
 const head=one(sp?'input[placeholder*="短标题"]':dy?'input[placeholder*="填写作品标题"]':'input.d-text[placeholder*="填写标题"]');
 // XHS renders a playable local blob before the upload has finished.
 // Use the same scoped checks while waiting and on every subsequent readback.
 let primaryCover='';
 if(red&&movie){
  if(location.origin!=='https://creator.xiaohongshu.com')return {error:'小红书编辑页已变化'};
  const area=one('.publish-page-content-media-content');
  const state=val(area).split('\n').filter(line=>!/\.(mp4|mov)$/i.test(line.trim())).join('\n'),action=one('.video-plugin-title-action');
  const busy=state.match(/^(?:上传中|正在上传|转码中|正在转码|处理中|正在处理)(?:\s*\d+(?:\.\d+)?%)?/m);
  if(all('[class*=captcha],iframe[src*=captcha]').length)return {error:'请本人完成小红书验证'};
  if(/上传失败|上传出错|转码失败|处理失败|视频异常|重新尝试上传/.test(state))return {error:'小红书视频上传或处理失败，未提交'};
  if(!author&&(!mediaOnly||all('.name-box').length))return {error:'小红书视频账号不一致'};
  const v=one('.video-preview video'),pic=one('.cover-plugin-preview .cover > .default:not(.operator)');
  primaryCover=pic&&getComputedStyle(pic).backgroundImage;
  let pending='';
  if(busy||all('.cover-container .uploading').length||val(action)==='取消上传')pending=busy?.[0]||'视频上传中';
  else if(!area||!action||!area.contains(action)||val(action)!=='重新上传')pending='未确认小红书视频上传完成';
  else if(!v||v.error||v.readyState<2||!v.videoWidth||!v.videoHeight||!Number.isFinite(v.duration)||v.duration<=0||!v.currentSrc)pending='视频预览未就绪';
  else if(!/^url\(/.test(primaryCover||'')||!pic.offsetWidth||!pic.offsetHeight)pending='视频主封面未生成';
  else if(!head||!author)pending='等待视频编辑器';
  if(pending)return {pending,error:'需核对：'+pending};
  if(mediaOnly)return {stamp:JSON.stringify([v.currentSrc,v.duration,v.videoWidth,v.videoHeight,primaryCover])};
 }
 requireOK(head&&val(head)===norm(f.title),'标题');
 const ed=one(sp?'.input-editor[contenteditable]':dy?'.zone-container[contenteditable=true]':'.tiptap.ProseMirror[contenteditable=true]');
 const tagSel=sp?'[data-type="topic"]':dy?'[data-mention="#"]':'[data-type="topic"],a.topic,[data-topic-id],.topic-tag';
 let tags=ed?[...ed.querySelectorAll(tagSel)].map(e=>val(e).replace(/^#/,'')):[];
 const flat=v=>norm(v).replace(/[ \t]+/g,' ').replace(/\n+/g,'\n');
 let editorText=val(ed),topicIds=[];
 if(red&&ed){
  const links=[...ed.querySelectorAll('a.tiptap-topic[data-topic]')].filter(e=>e.classList?.contains('tiptap-topic'));
  if(links.length){
   tags=links.map(e=>{
    let meta;try{meta=JSON.parse(e.getAttribute('data-topic'))}catch{}
    const label=meta?.name;
    if(!label||!meta.id||e.firstChild?.nodeValue!=='#'+label||!['#'+label,'#'+label+'[话题]#'].includes(val(e)))return null;
    topicIds.push(meta.id);return label;
   });
   const rendered=[f.description,...links.map(val)].filter(Boolean).join(' ');
   if(flat(editorText)===flat(rendered)&&tags.every(Boolean))editorText=[f.description,...tags.map(tag=>'#'+tag)].filter(Boolean).join(' ');
   else requireOK(false,'正文或话题格式');
   requireOK(new Set(topicIds).size===links.length,'话题标识');
  }
 }
 requireOK(ed&&flat(editorText)===flat(f.body),'正文或空白要求');
 requireOK(JSON.stringify(tags)===JSON.stringify(f.topics),'话题未被平台识别');
 const checked=all('input:checked').map(e=>val(e.closest('label')));
 const selections=[...document.querySelectorAll('input:checked')].map(e=>val(e.closest('label')));
 const ai=sp?val(one('.mark-tag-select .select-display'))==='含AI生成内容':dy?page.includes('作者声明：内容由AI生成'):val(one('.declaration-control'))==='笔记含AI合成内容';
 requireOK(ai===f.ai&&(ai||(sp?!!one('.mark-tag-select .select-display'):dy?page.includes('请选择自主声明'):!!one('.declaration-control'))),'AI 声明');
 let albumName='';
 if(red){
  const original=f.original===true;
  const cards=all('.custom-switch-card').filter(e=>val(e.querySelector('.custom-switch-text-content .has-tips'))==='原创声明');
 const switches=cards.length===1?[...cards[0].querySelectorAll('.custom-switch-switch input[type="checkbox"]')]:[];
 const toggle=switches.length===1?switches[0]:null;
 const modal=all('[role="dialog"],.d-modal,.d-dialog,.d-modal-mask').length>0;
 const originalOK=!!toggle&&toggle.checked===original&&!modal;
  requireOK(originalOK,'原创声明或平台确认');
  const albums=[...all('.collection-plugin-wrapper .collection-plugin-button'),...all('.collection-plugin-wrapper .collection-plugin-choose .collection-name')];
  const album=albums.length===1?albums[0]:null;
  albumName=val(album);
  const selected=one('.declaration-control .d-select');
  const blank=['添加内容类型声明','请选择内容声明','请选择声明','请选择自主声明','请选择','选择声明'].includes(val(selected))||!!selected?.querySelector('.d-select-placeholder,.d-select-description.is-placeholder,[class~="--color-text-placeholder"]')&&!/含AI|虚构|演绎|来源声明/.test(val(selected));
  requireOK(album&&val(album)===(f.collection||'选择合集')&&!all('.collection-plugin-popover-content').length,'合集');
  requireOK(selected&&(f.ai===true?val(selected)==='笔记含AI合成内容':f.ai===false&&blank),'小红书 AI 声明');
 }
 if(sp){
  requireOK(val(one('.post-position-wrap'))==='不显示位置','不显示位置');
  requireOK(selections.includes('不定时')&&!selections.includes('定时'),'立即发表');
  requireOK(!/仅自己|私密|部分可见|指定时间发表/.test(page),'可见范围');
 }else if(dy){
  const syncShown=/同步发布|同时发布|同步到|同步至|头条号|西瓜视频/.test(page)||
   !!document.querySelector?.('[class*=sync-publish i],[class*=syncPublish i],[class*=toutiao i],[class*=shareTo i]');
  const noCrosspost=selections.includes('不同时发布')&&!selections.includes('同时发布')||
   (movie&&!syncShown&&/发布设置/.test(page)&&/发布时间/.test(page)&&selections.includes('公开')&&selections.includes('立即发布'));
  requireOK(['公开','立即发布'].every(v=>selections.includes(v))&&noCrosspost,'公开、立即发布或同步设置');
  requireOK(!/封面设置中|是否确认应用此封面|请选择封面/.test(page),'封面待确认');
 }else requireOK(page.includes('公开可见')&&!selections.includes('定时发布'),'公开可见或时间');
 const video=all('video').find(e=>e.readyState>=2&&e.videoWidth&&Number.isFinite(e.duration)&&e.duration>0);
 const imgs=red&&movie?[]:all(dy&&movie?'[class^="coverControl-"] img':red&&!movie?'.format-img img.preview':sp?'.cover-preview-wrap img':'[class*="cover"] img,[class*="Cover"] img').filter(e=>e.naturalWidth>0);
 if(red&&!movie)requireOK(imgs.length===count,'图片数量');
 else{
  if(!red)requireOK(video&&!/^(?:上传失败|上传中|转码中|正在上传)/m.test(page),'视频未就绪');
  if(movie){
   requireOK(all('video').filter(e=>e.readyState>=2&&e.videoWidth).length===1,'视频预览不唯一');
   requireOK(!all('[role=dialog],.d-modal,.d-dialog,.d-modal-mask,[class*=captcha],iframe[src*=captcha]').length,'存在弹窗或验证');
   requireOK(!red||!all('.format-img img.preview').length,'误入图文页');
  }
  if(!red)requireOK(movie&&typeof f.cover==='object'||imgs.length>0||dy&&page.includes('封面效果检测通过'),'封面未生成');
 }
 const buttons=red?all('xhs-publish-btn').filter(b=>!b.disabled&&!b.hasAttribute('disabled')&&b.getAttribute('aria-disabled')!=='true'):all('button').filter(b=>norm(b.innerText)===(sp?'发表':'发布')&&!b.disabled&&b.getAttribute('aria-disabled')!=='true'&&!/disabled/.test(b.className));
 requireOK(buttons.length===1,'提交按钮');
 const stamp=JSON.stringify([path,primaryCover||imgs.map(x=>x.currentSrc||x.src),video?.currentSrc,video?.duration,video?.videoWidth,video?.videoHeight,checked,dy&&movie?selections:null,ai,red?f.original===true:null,albumName,topicIds]);
 requireOK(!expected||expected===stamp,'预览发生变化');
 if(problems.length)return {error:'需核对：'+problems.join('、')};
 if(commit){
  const b=buttons[0];
  if(red)return {error:'请通过小红书专用发布流程核对按钮，未点击'};
  b.click();
 }
 let cover='';
 if(!commit&&imgs[0]){
  try{
   const c=document.createElement('canvas'),img=imgs[0],scale=Math.min(1,260/Math.max(img.naturalWidth,img.naturalHeight));
   c.width=Math.round(img.naturalWidth*scale);c.height=Math.round(img.naturalHeight*scale);
   c.getContext('2d').drawImage(img,0,0,c.width,c.height);
   cover=c.toDataURL('image/jpeg',0.8);
  }catch{}
 }
 return {stamp,cover,detail:red&&!movie?count+' 张图片':Math.round(video.duration)+' 秒 · '+video.videoWidth+'×'+video.videoHeight};
}
function clickText({label,selector='button,span,div,li,label'}){
 const els=[...document.querySelectorAll(selector)].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'&&!e.disabled&&e.innerText?.trim()===label);
 const leaves=els.filter(e=>!els.some(x=>e!==x&&e.contains(x)));
 if(leaves.length!==1)return false;
 leaves[0].click();return true;
}
async function setOptions(call,wait,p,form,account){
 const click=(label,selector)=>call(clickText,{label,selector});
 if(p==='sph'){
  for(let retry=0;retry<3;retry++){
   if(await call(()=>document.querySelector('.post-position-wrap')?.innerText.trim()==='不显示位置'))break;
   await call(()=>{if(!document.querySelector('.location-filter-wrap')?.getClientRects().length)document.querySelector('.location-name,.position-display')?.click()});
   await wait(550);await click('不显示位置');await wait(700);
  }
  if(!await call(()=>document.querySelector('.post-position-wrap')?.innerText.trim()==='不显示位置'))throw Error('未核实不显示位置，已停止');
  if(form.ai&&!await call(()=>document.querySelector('.mark-tag-select .select-display')?.innerText.trim()==='含AI生成内容')){
   await click('选择视频标注');await wait(420);await click('含AI生成内容');await wait(500);
  }
 }else if(p==='douyin'&&form.ai){
  if(!await call(()=>document.body.innerText.includes('作者声明：内容由AI生成'))){
   await click('请选择自主声明');await wait(480);await click('内容由AI生成');await wait(420);
   if(await call(()=>document.body.innerText.includes('作者声明：内容由AI生成')))await click('确定','button');
  }
 }else if(p==='xhs'){return require('./xhs-options').apply(call,wait,account,form)}
}
function feedback(p){
 const text=document.body.innerText;
 if(/扫码验证|安全验证|需要验证身份/.test(text))return 'verify';
 if(/发布失败|发表失败|提交失败/.test(text))return 'unknown';
 if(/^(发布成功|发表成功|已发表|提交成功|作品已提交审核)$/m.test(text))return 'submitted';
 return '';
}
function match({p,form,createdAt}){
 const image=p==='douyin'&&form.kind==='image';
 const page=location.origin+location.pathname;
 const pages={douyin:'https://creator.douyin.com/creator-micro/content/manage',sph:'https://channels.weixin.qq.com/micro/content/post/list',xhs:'https://creator.xiaohongshu.com/creator/notemanage'};
 if(!Number.isFinite(Date.parse(createdAt))||page!==pages[p])return null;
 const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility==='visible'&&Number(getComputedStyle(e).opacity)>0&&!e.closest('[hidden],[aria-hidden=true]');
 const sel=p==='sph'?'.post-feed-item':p==='douyin'?'[class^="creator-work-card-"]':'.note-item,.note-card,.note-list-item';
 const norm=s=>s.replace(/[\s\u200b\ufeff]/g,'');
 const rows=[...document.querySelectorAll(sel)].filter(e=>visible(e)&&!e.className.includes('creator-work-card__'));
 const found=rows.filter(e=>{
  const s=e.innerText,times=[...s.matchAll(/(20\d\d)[年\/.-](\d{1,2})[月\/.-](\d{1,2})日?\s+(\d\d?):(\d\d)/g)];
  if(times.length!==1)return false;
  const t=times[0],dt=Date.UTC(+t[1],t[2]-1,+t[3],+t[4]-8,+t[5]);
  if(dt<Date.parse(createdAt)-60000||dt>Date.parse(createdAt)+900000)return false;
  if(image){
   const linked=e.querySelector('a[href*="/note/"]')||/(^|\s)图文(\s|$)/.test(s);
   const literal=s.split('\n').some(line=>norm(line)===norm(form.title)||norm(line)===norm(form.title+form.body));
   if(!linked||!literal){
    // 新版图文卡片合并标题和正文，且无作品链接。按提交分钟、正文及全部话题复核。
    const prefix=norm(form.description||'').slice(0,24);
    if(!s.includes('平均浏览图片数')||e.querySelector('a[href*="/video/"]')||!norm(form.title)||!form.topics.length||
       prefix.length<24||!norm(s).includes(prefix)||Math.floor(Date.parse(createdAt)/60000)!==dt/60000)return false;
   }
  }
  if(p==='sph'){const title=e.querySelector('.post-title');return !!title&&visible(title)&&norm(title.innerText)===norm(form.body)}
  if(!image&&![...e.querySelectorAll('[class*=title],[class*=videoTitle],a[href]')].some(n=>visible(n)&&norm(n.innerText)===norm(form.title)))return false;
  return norm(s).includes(norm(form.title))&&(!form.topics.length||form.topics.every(v=>s.includes('#'+v)));
 });
 if(found.length!==1)return null;
 const el=found[0],txt=el.innerText;
 if(/未通过|不通过|违规|仅自己|仅我|失败|已删除|已撤回|私密|部分可见|好友可见|不可见|下架|草稿|未发布|定时发布/.test(txt))return null;
 // The post itself can mention “已发布”. Only a separate visible status and a
 // unique platform work link can advance this record to published.
 const labels=[...el.querySelectorAll('[role=status],[class*=status]')].filter(e=>visible(e)&&!e.closest('[class*=title],[class*=description],a[href]'));
 if(labels.length!==1)return null;
 const label=labels[0].innerText.trim();
 if(/^(审核中|待审核|审核处理中|已提交审核)$/.test(label))return {phase:'review',url:''};
 if(/^(已提交|发布中)$/.test(label))return {phase:'submitted',url:''};
 if(!/^(已发布|已发表)$/.test(label)||/审核中|待审核|审核处理中|已提交审核|发布中/.test(txt))return null;
 const pattern=p==='sph'?/^https:\/\/weixin\.qq\.com\/sph\/[a-z0-9_-]+$/i:
   p==='xhs'?/^https:\/\/(?:www\.)?xiaohongshu\.com\/explore\/[a-z0-9]+$/i:
   image?/^https:\/\/(?:www\.)?douyin\.com\/note\/\d+$/:/^https:\/\/(?:www\.)?douyin\.com\/video\/\d+$/;
 const urls=new Set([...el.querySelectorAll('a[href]')].filter(visible).map(a=>a.href.split(/[?#]/)[0]).filter(url=>pattern.test(url)));
 return urls.size===1?{phase:'published',url:[...urls][0]}:null;
}
module.exports={check,clickText,setOptions,feedback,match};
