'use strict';
const path=require('path');
const cols={title:'作品标题',url:'作品链接',time:'发布时间',playN:'播放量',reads:'阅读量',expose:'曝光量',likeN:'点赞',commentN:'评论',saveN:'收藏',shareN:'分享',finish:'完播率(%)',gained:'吸粉量',income:'收益',recommendUsers:'推荐人数',recommend:'推荐量',heart:'喜欢',ctr:'封面点击率(%)',seconds:'人均观看时长(秒)',bullet:'弹幕',coin:'投币'};
const aliases={title:['标题','文章标题','内容','视频标题','笔记标题','作品名称','作品','稿件标题','视频名称'],time:['发布日期','时间','发文时间','日期','上传时间'],url:['文章链接','链接','视频链接','作品地址','笔记链接'],playN:['播放','播放次数','观看量','视频播放量'],reads:['阅读','浏览量','阅读次数','图文阅读量'],expose:['曝光','展现量','展示量'],recommendUsers:['推荐人数'],recommend:['推荐量'],heart:['喜欢数'],ctr:['封面点击率'],seconds:['人均观看时长'],bullet:['弹幕数','弹幕量'],coin:['投币数','投币量','硬币数'],likeN:['赞同','点赞量','点赞数','赞','获赞','获赞数'],commentN:['评论数','评论量'],saveN:['收藏量','收藏数'],shareN:['转发','转发量','分享量','分享数','转发数'],gained:['新增粉丝','涨粉量','吸粉量'],finish:['完播率','视频完播率'],income:['总收益','累计收益','收益(元)']};
function csv(s){
 const rows=[];let q=false,r=[],t='';const sep=s.split(/\r?\n/)[0].includes('\t')?'\t':',';
 for(let i=0;i<=s.length;i++){let c=s[i]??'\n';
  if(c==='"'){if(q&&s[i+1]==='"'){t+='"';i++}else q=!q}
  else if(!q&&(c===sep||c==='\n')){r.push(t.trim());t='';if(c==='\n'){rows.push(r);r=[]}}
  else t+=c;
 }if(q)throw Error('CSV 引号不完整');return rows;
}
async function parse(p){
 const Excel=require('./excel.min.js');
 const b=Buffer.from(String(p.content||''),'base64');if(!b.length||b.length>5*1024*1024)throw Error('只支持 5 MB 内的表格');
 let grid=[];
 if(p.xlsx){
   let total=0;for(let i=0;(i=b.indexOf(Buffer.from([80,75,1,2]),i))!==-1;i+=4){total+=b.readUInt32LE(i+24);if(total>60e6)throw Error('工作簿展开后过大，请导出 CSV')}
   const book=new Excel.Workbook();await book.xlsx.load(b);const sheet=book.worksheets[0];if(!sheet||sheet.rowCount>20010||sheet.columnCount>300)throw Error('首张表为空或行列过多');
   sheet.eachRow(r=>{const row=[];r.eachCell((cell,col)=>{
    const x=cell.value;row[col-1]=x instanceof Date?x.toISOString():typeof x==='number'&&cell.numFmt?.includes('%')?+(x*100).toFixed(2)+'%':cell.hyperlink||cell.text;
   });grid.push(row)});
 }else{
  let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(b)}catch{text=new TextDecoder('gb18030').decode(b)}grid=csv(text.replace(/^\uFEFF/,''));
 }
 const clean=s=>String(s||'').replace(/[\s（）()%％]/g,'').toLowerCase();
 let index=-1,map={};for(const line of grid.slice(0,10)){index++;map={};
  for(const [k,v] of Object.entries(cols)){const keys=[v,k,...(aliases[k]||[])].map(clean);const i=line.findIndex(x=>keys.includes(clean(x)));if(i>=0)map[k]=i}
  if(map.title!=null)break;
 }
 if(map.title==null||Object.keys(map).length<2)throw Error('需要作品标题和至少一个数据列，可参考 Excel 模板');
 const rows=grid.slice(index+1).map(row=>Object.fromEntries(Object.entries(map).map(([k,i])=>[k,row[i]]))).filter(r=>r.title&&!['合计','汇总','总计'].includes(r.title));
 if(!rows.length||rows.length>20000)throw Error('请导入 1 至 20000 条作品');return rows;
}
async function encode(d,p={}){
 const Excel=require('./excel.min.js'),book=new Excel.Workbook();
 const note=r=>[...Object.entries(r.approx||{}).map(([k,v])=>(cols[k]||k)+'约 '+v),...Object.entries(r.evidence||{}).map(([k,v])=>(cols[k]||k)+' · '+v),r.visibility==='restricted'?'平台状态受限或待审':''].filter(Boolean).join('，');
 const choose=new Set(p.ids||[]),items=p.filtered?d.rows.filter(x=>choose.has(x.id)):d.rows;
 const add=(name,headers,rows)=>{
  const s=book.addWorksheet(name,{views:[{state:'frozen',ySplit:1}]});
  s.columns=headers.map(h=>({header:h,width:/标题|链接|原因/.test(h)?48:/时间|日期|账号|来源/.test(h)?25:16}));
  s.addRows(rows);s.autoFilter={from:{row:1,column:1},to:{row:1,column:headers.length}};
  s.getRow(1).eachCell(c=>{c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF087B61'}};c.font={bold:true,color:{argb:'FFFFFFFF'}}});s.getRow(1).height=23;
 };
 const name=id=>d.accounts.find(a=>a.id===id)?.name||'历史账号',site=k=>({podcast:'Apple 播客',ezweekly:'产品周刊'})[k]||d.sites[k]||'公开订阅';
 if(p.template)add('作品导入',Object.values(cols),[]);
 else if(d.official){
  const spec=require('../ui/official'),owners=new Set(p.accounts||[]),acc=d.accounts.filter(a=>owners.has(a.id));
  if(p.report!=='works'){
   const cols=spec.order(Object.assign({},...acc.map(a=>d.fields[a.platform])));
   const values=r=>Object.keys(cols).map(k=>r[k]??null);
   add('账号数据',['平台','账号','起始日','截至日','有效天数',...Object.values(cols),'接口更新时间'],acc.map(a=>[site(a.platform),a.name,p.from,p.to,a.days,...values(a),a.at]));
   add('逐日指标',['日期','平台','账号',...Object.values(cols)],d.history.filter(h=>owners.has(h.accountId)).map(h=>[h.day,site(h.platform),h.name,...values(h)]));
  }
  if(p.report!=='accounts'){
   const selected=items.filter(w=>owners.has(w.owner)&&w.time.slice(0,10)>=p.from&&w.time.slice(0,10)<=p.to);
   const values=r=>Object.keys(spec.work).map(k=>r[k]??null);
   add('作品明细',['平台','账号','作品标题','发布时间','作品链接',...Object.values(spec.work),'接口更新时间'],selected.map(w=>[site(w.platform),w.name,w.title,w.time,w.url,...values(w),w.at]));
   add('作品每日快照',['日期','平台','账号','作品标题',...Object.values(spec.work)],selected.flatMap(w=>Object.entries(w.points||{}).map(([day,r])=>[day,site(w.platform),w.name,w.title,...values(r)])));
  }
 }
 else{
  add('作品明细',['范围','平台','账号或来源','作者',...Object.values(cols),'时长(分钟)','采集时间','采集方式','来源与精度说明'],items.map(r=>[({mine:'自己',peer:'对标',query:'检索'})[r.kind],site(r.platform),r.name,r.author,...Object.keys(cols).map(k=>r[k]??null),r.minutes??null,r.at,r.method,note(r)]));

  const unique=new Map();
  for(const r of items.filter(r=>r.kind!=='mine')){
    const k=r.url||r.id,old=unique.get(k);
    if(old){old.labels.add(r.name);if(old.r.at<r.at)old.r=r}
    else unique.set(k,{r,labels:new Set([r.name])});
  }
  if(unique.size){
    const list=[...unique.values()].sort((a,b)=>(b.r.playN??-1)-(a.r.playN??-1)||b.r.time.localeCompare(a.r.time));
    add('公开内容去重',['作品标题','作者或博主','来源或命中词','平台','播放量','发布时间','采集时间','作品链接'],list.map(({r,labels})=>[r.title,r.author||(r.kind==='peer'?r.name:null),[...labels].join(' / '),site(r.platform),r.playN??null,r.time,r.at,r.url]));
  }
  const fields=Object.keys(cols).slice(3);
  add('作品每日快照',['日期','平台','账号或来源','标题','链接',...fields.map(k=>cols[k]),'采集时间'],items.flatMap(r=>Object.entries(r.points||{}).map(([day,x])=>[day,site(r.platform),r.name,r.title,r.url,...fields.map(k=>x.approx?.[k]?'约 '+x.approx[k]:x[k]??null),x.at])));
  if(p.filtered&&['accounts','dash'].includes(p.report)){
    const ids=new Set(p.accounts||[]);
    add('账号数据',['日期','平台','账号','粉丝总数','获赞','作品数','累计播放','累计阅读','累计收益','采集时间'],d.history.filter(h=>ids.has(h.accountId)&&h.day>=p.from&&h.day<=p.to).map(h=>[h.day,site(d.accounts.find(a=>a.id===h.accountId)?.platform),name(h.accountId),h.approx?.fans?'约 '+h.approx.fans:h.fans,h.likes,h.works,h.plays,h.reads,h.income,h.at]));
  }
  if(!p.filtered){
    add('账号趋势',['日期','账号','粉丝','获赞','作品数','累计播放','累计阅读','累计收益','采集时间'],d.history.map(h=>[h.day,name(h.accountId),h.approx?.fans?'约 '+h.approx.fans:h.fans,h.likes,h.works,h.plays,h.reads,h.income,h.at]));
    add('采集日志',['时间','来源','结果','条目数','新增','未完成原因'],d.logs.map(l=>[l.at,l.name,l.ok?'成功':'未完成',l.count,l.added,l.error]));
  }
 }
 
 for(const sh of book.worksheets){
  const c=sh.getRow(1).values.findIndex(t=>t==='作品链接'||t==='链接');
  if(c>0)sh.getColumn(c).eachCell((cell,i)=>{if(i>1&&typeof cell.value==='string'&&cell.value.startsWith('https://')){cell.value={text:cell.value,hyperlink:cell.value};cell.font={color:{argb:'FF007657'},underline:true}}});
 }
 if(!d.official&&p.report==='accounts'&&book.getWorksheet('账号数据')){
   for(const sheet of [...book.worksheets])if(sheet.name!=='账号数据')book.removeWorksheet(sheet.id);
 }
 return {bytes:Buffer.from(await book.xlsx.writeBuffer()),count:items.length,template:!!p.template};
}
async function storeFile({bytes,count,template}){
 const dir=path.join(require('./store').DATA_DIR,'exports');
 const io=require('node:fs').promises;
 await io.mkdir(dir,{recursive:true});
 const filename=(template?'作品导入模板':'发了么数据中心')+'-'+Date.now()+'-'+require('node:crypto').randomUUID().slice(0,8)+'.xlsx';
 await io.writeFile(path.join(dir,filename),bytes,{flag:'wx'});
 return {filename,count};
}
async function write(d,p={}){return storeFile(await encode(d,p))}
module.exports={parse,write,encode,storeFile};
