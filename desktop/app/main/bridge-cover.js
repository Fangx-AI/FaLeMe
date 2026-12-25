'use strict';
function drop(title){
 const box=document.querySelector('#js_description_area .js_upload_btn_container input[type=file]');
 if(document.querySelectorAll('#js_description_area .js_upload_btn_container input[type=file]').length!==1||document.querySelector('#js_cover_area .js_cover_preview_new')?.clientWidth||!box||!document.querySelector("#js_cover_area").innerText.includes('拖拽或选择封面'))return false;
 const c=document.createElement('canvas');c.width=1500;c.height=640;
 const g=c.getContext('2d');
 g.fillStyle='#123f39';g.fillRect(0,0,c.width,c.height);g.textAlign='center';g.fillStyle='#f5f4dd';g.font='bold 76px "Microsoft YaHei"';
 const lines=Array.from(title).join('').match(/.{1,16}/gu);
 lines.forEach((s,i)=>g.fillText(s,750,345+(i-(lines.length-1)/2)*105,1320));
 const dt=new DataTransfer(),bytes=Uint8Array.from(atob(c.toDataURL().split(',')[1]),ch=>ch.charCodeAt(0));
 dt.items.add(new File([bytes],'studio-cover.png',{type:'image/png'}));
 box.files=dt.files;box.dispatchEvent(new Event("change",{bubbles:true}));
 return true;
}
function crop(){
 const ds=[...document.querySelectorAll('.weui-desktop-dialog')].filter(e=>e.clientWidth);
 if(ds.length!==1||!ds[0].innerText.startsWith('编辑封面')||!ds[0].innerText.includes('2.35:1')||/发表|群发|发布/.test(ds[0].innerText))return false;
 const buttons=[...ds[0].querySelectorAll('button,a')].filter(e=>e.clientWidth&&!e.disabled&&e.innerText.trim()==='确认');
 if(buttons.length!==1)return false;
 buttons[0].click();return true
}
module.exports=async function cover(t,title){
 await t.until(()=>t.call(()=>document.querySelector('#js_description_area .js_upload_btn_container input[type=file]')!=null),'封面控件未就绪',12000);
 if(!await t.call(drop,title))throw Error('请手动核对封面');
 await t.until(()=>t.call(crop),'请在官方页核对封面裁剪',25000);
 await t.until(()=>t.call(()=>document.querySelector('#js_cover_area .js_cover_preview_new')?.clientWidth>0),'封面未能回读');
};