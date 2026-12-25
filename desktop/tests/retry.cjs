const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict')
const dir=process.argv[2]||'next',src=fs.readFileSync(path.join(dir,'ui/app.js'),'utf8').replace(/\r/g,'\n').replace(/\n\n/g,'\n')
const sub=(n,end)=>{const a=src.indexOf(n),b=src.indexOf(end,a+n.length);assert(a>=0&&b>a,n);return src.slice(a,b)}
async function check(typed){
 const a={name:'灯塔',groups:'旧列表',id:'mock-1',platform:'xhs',loginState:'ok'},state={panelSel:a.id,active:'panel',accounts:[a,{...a,id:'mock-2'}],navWant:{[a.id]:typed}}
 let retry,tries=[]
 const host={isConnected:true,getBoundingClientRect:()=>({left:0,top:20,width:850,height:600})}
 const bar={querySelector:s=>s==='.url-text'?{after:x=>{retry=x}}:null}
 const ctx={state,document:{hidden:false,querySelector:s=>s==='.panel-split .url-bar'?bar:s.includes('.live-pane')?host:null},window:{dyWin:{embed:{show:async p=>{tries.push(p.url);return {ok:false,error:'offline'}}}}},el:(tag,props)=>({...props,remove(){}}),scheduleEmbed:()=>{},isBlankSel:()=>false,paneAcc:()=>a,useEmbed:()=>true,toast:()=>{}}
 vm.runInNewContext(sub('const EMBED_LOGIN','let embedFrame')+sub('async function syncEmbed(', 'let refreshCoalesce')+sub('function accountDisplayLabel(', 'function openAccountPicker('),ctx)
 let issues=[]
 try{assert(ctx.accountDisplayLabel(a).includes('灯塔'))}catch(e){issues.push('legacy group render')}
 await ctx.syncEmbed();assert(retry)
 retry.onclick();await ctx.syncEmbed()
 if(tries.length!==2||tries[0]!==tries[1])issues.push(typed?'typed retry':'home retry')
 return issues
}
;(async()=>{const problems=[...new Set([...await check(''),...await check('https://example.invalid/sample')])];console.log(dir,problems.length?problems:'PASS legacy label, home and typed URL retry');if(problems.length)process.exitCode=1})().catch(e=>{console.error(e);process.exitCode=2})