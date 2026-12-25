const accounts=[['xhs','简衣日记'],['douyin','简衣穿搭'],['sph','简衣研究室'],['xhs','衣橱小报']].map(([platform,name],i)=>({id:'a'+i,name,platform,loginState:'ok',groups:[i!==3?'工作室':'日常'],lastLoginAt:'2026-12-22T10:03:00+08:00'}))
const tasks=[],drafts=[]
const topics=['年会穿搭','驼色大衣搭配','针织开衫的三种穿法','阔腿裤穿搭','通勤一周怎么穿','羽绒服的层次感','白衬衫搭配','冬日色彩笔记','围巾的四种系法','皮衣与百褶裙','挑一件基础毛衣','出差的六件单品','冷色系叠穿','羊绒开衫','雪地里的亮色','秋冬短靴','大衣的长度','黑色连衣裙','小个子长裙','灰色西装','牛仔外套','毛呢半裙','通勤包的选择','复古背心','日落色系','棉服穿搭','周末慢跑','冬季衣橱整理']
const messages={stopped:'未匹配到话题「年会穿搭」，提交前已停止。',published:'平台回执确认作品已发布。',unknown:'点击发布后连接中断，未收到平台回执。',submitted:'平台已接收，尚未确认作品上线。',review:'平台正在审核，尚未返回最终结果。',manual:'本人在创作中心确认作品已上线。'}
const specs=[[[0,'stopped']],[[0,'published']],[[0,'unknown'],[1,'published']],[[0,'published']],[[1,'review']],[[0,'published'],[2,'published']],[[0,'published']],[[3,'submitted']],[[1,'published']],[[3,'published']],[[0,'published']],[[1,'published']],[[0,'published']],[[3,'published']],[[0,'published']],[[0,'published']],[[0,'published']],[[3,'published']],[[0,'published']],[[0,'published']],[[1,'published']],[[0,'manual']],[[0,'stopped']],[[1,'published']],[[1,'published']],[[0,'published']],[[0,'published']],[[0,'published']]]
for(const [i,targets] of specs.entries()){
 const at='2026-12-'+(23-Math.floor(i/9))+'T'+String(17-Math.floor((20*(i%9)+55)/60)).padStart(2,'0')+':'+String((64-20*(i%9)+180)%60).padStart(2,'0')+':00+08:00'
 const title=topics[i]+' · '+String(46-i).padStart(2,'0')+' 期'
 const kind=targets.length===1&&targets[0][0]===1||i===5?'video':'image'
 const media=Array.from({length:kind==='image'?[9,6,4,7,9][i%5]:1},(_,j)=>kind==='image'?'look-0'+j+'.jpg':'winter.mp4')
 const d={id:'d'+i,kind,media,title,body:'穿搭笔记',createdAt:at,updatedAt:at}
 drafts.push(d)
 for(const [j,[which,phase]] of targets.entries()){
 const a=accounts[which],clicked=phase!=='stopped'
 const message=phase==='stopped'&&i!==0?'缺少封面，提交前已停止。':messages[phase]
 const t={id:'t'+i+'_'+j,kind,title,draftId:d.id,hbRequestId:'batch-'+i,createdAt:at,updatedAt:at,accountIds:[a.id],results:[],status:phase==='stopped'?'interrupted':phase==='published'||phase==='manual'?'done':'submitted',release:{accountId:a.id,name:a.name,platform:a.platform,phase,message,form:{title,body:d.body},media,clickedAt:clicked?at:null,history:[{at,phase,message}]}}
  const r=t.release
 Object.assign(r,{id:t.id,kind,at,createdAt:at,form:{...r.form,topics:[]},media:r.media.map(name=>({name}))})
 const state=({stopped:'cancelled',unknown:'manual',submitted:'submitted',review:'submitted',manual:'ok',published:'ok'})[r.phase]
 t.status=state==='ok'?'done':state
 t.results=[{accountId:r.accountId,platform:r.platform,state,at,ok:state==='ok',platformVerified:r.phase==='published',message:r.message}]
 tasks.push(t)
 }}
module.exports={accounts,tasks,drafts:[]}
