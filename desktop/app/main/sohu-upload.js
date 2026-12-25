module.exports=function upload({index,title,cover}){
const fields=[...document.querySelectorAll('.upload-button input[type=file][accept*="image"]')];
if(fields.length!==1)throw Error('封面上传框不唯一');
const input=fields[0];
   const c=document.createElement('canvas');c.width=1440;c.height=960;
   const g=c.getContext('2d');
   const [bg,accent]=[['#142638','#f9c669'],['#203c38','#d1e59a'],['#312e4e','#c4b7fc'],['#552725','#ffbd8a'],['#0a3950','#90dcd6']][index%5];
   g.fillStyle=bg;g.fillRect(0,0,1440,960);
   g.fillStyle=accent;g.fillRect(106,128,58,10);g.font='bold 43px "Microsoft YaHei"';
   g.fillText(cover?.series||'创作笔记',106,214,1220);
   const lines=cover?.lines||Array.from(title).join('').match(/.{1,10}/gu);
   if(lines.length>3){lines.splice(3);lines[2]=lines[2].slice(0,9)+'…'}
   g.textBaseline='middle';g.font='bold 118px "Microsoft YaHei"';
   lines.forEach((x,i)=>{g.fillStyle=i===lines.length-1?accent:'#fffdf4';g.fillText(x,98,482+(i-(lines.length-1)/2)*162,1240)});
   g.fillStyle=accent;g.fillRect(108,788,1220,2);g.font='38px "Microsoft YaHei"';g.fillText(cover?.footer||'图文',108,852,1200);
   const bytes=Uint8Array.from(atob(c.toDataURL('image/png').split(',')[1]),ch=>ch.charCodeAt(0));
   const dt=new DataTransfer();dt.items.add(new File([bytes],'cover-'+(index+1)+'.png',{type:'image/png'}));
   input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));
   return {bytes:bytes.length};
 }
