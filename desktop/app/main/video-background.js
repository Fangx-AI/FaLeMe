'use strict';
const fs=require('node:fs'),path=require('node:path');
const {account,mediaInfo,withArchive,build}=require('./release');
function target(db,platform,name,group){
 if(!['xhs','douyin'].includes(platform)||typeof name!=='string'||!name.trim()||name.trim()!==name)throw Error('请明确平台 xhs 或 douyin 和账号昵称');
 if(group!==undefined&&(typeof group!=='string'||!group.trim()))throw Error('账号分组无效');
 const list=db.accounts.filter(a=>a.platform===platform&&a.name===name);
 if(list.length!==1)throw Error('账号不存在或同名，请核对平台和昵称');
 const row={platform,name,accountId:list[0].id,...(group?{group}:{})};
 account(db,row);return row;
}
function local(value,cover){
 const re=cover?/\.(png|jpe?g)$/i:/\.(mp4|mov)$/i;
 const valid=s=>typeof s==='string'&&path.isAbsolute(s)&&!/^[/\\]{2}/.test(s)&&re.test(s)&&
  (process.platform!=='win32'||/^[a-z]:[\\/][^:]*$/i.test(s));
 if(!valid(value)||!fs.lstatSync(value).isFile())throw Error('需提供本机视频或封面绝对路径，不接受链接');
 const file=fs.realpathSync(value);
 if(!valid(file))throw Error('媒体路径无效');
 const fd=fs.openSync(file,'r'),b=Buffer.alloc(16);
 try{if(fs.readSync(fd,b,0,16,0)<16)throw Error('媒体文件过短')}finally{fs.closeSync(fd)}
 if(cover?(/\.png$/i.test(file)?b.toString('hex',0,8)!=='89504e470d0a1a0a':b.toString('hex',0,3)!=='ffd8ff'):
    !['ftyp','moov','mdat','wide','free'].includes(b.toString('ascii',4,8)))throw Error('视频或封面文件头与扩展名不符');
 return file;
}
async function inspectFiles(files){
 if(!Array.isArray(files)||files.length<1||files.length>2)throw Error('需要一个视频，可附一张封面');
 const media=await mediaInfo([local(files[0],false)],false);
 if(files.length===2)media[0].cover=(await mediaInfo([local(files[1],true)],true))[0];
 return media;
}
async function plan(store,doc){
 const {platform,group,title,description,topics,ai,collection,original}=doc;
 const known=['platform','name','account','group','file','video','cover','title','description','topics','ai',...(platform==='xhs'?['collection','original']:[])];
 if(Object.keys(doc).some(k=>!known.includes(k))||('name'in doc&&'account'in doc&&doc.account!==doc.name)||('file'in doc&&'video'in doc&&doc.video!==doc.file))throw Error('视频稿含冲突或未支持的字段，请核对');
 if(typeof title!=='string'||typeof description!=='string'||typeof ai!=='boolean'||!Array.isArray(topics)||topics.some(x=>typeof x!=='string'))throw Error('请明确标题、简介、话题数组和 AI 声明');
 if(platform==='xhs'&&(typeof original!=='boolean'||typeof collection!=='string'))throw Error('请明确小红书合集和原创声明');
 const input={...target(store.db,platform,doc.name??doc.account,group),title,description,topics,ai,collection,original};
 const files=[local(doc.file??doc.video,false)];
 if(doc.cover!==undefined&&doc.cover!=='')files.push(local(doc.cover,true));
 const media=await inspectFiles(files);
 const [row]=build(withArchive(store.db,store.DATA_DIR),[input],media,undefined,undefined,true);
 return {input,files,video:true,preview:{kind:'video',platform,account:row.name,group,media,form:row.form,version:row.version}};
}
module.exports={target,inspectFiles,plan,local};
