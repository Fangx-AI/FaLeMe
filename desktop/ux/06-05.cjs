'use strict';
// Only two copied UI sources. All storage, accounts, DOM and platforms are local fixtures.
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const assert=require('node:assert/strict');
const read=name=>fs.readFileSync(path.join(process.env.REVIEWAPP||path.join(__dirname,'mock'),'ui',name),'utf8');
const app=read('app.js'), lists=read('account-lists.js');
function part(from,to) {
  const a=app.indexOf(from), b=app.indexOf(to,a+from.length);
  assert(a>=0 && b>a,'Source boundary missing: '+from);
  return app.slice(a,b);
}
const source=[
  part('function inPanelList(', 'function releaseClosedTab('),
  part('function isUiNick(', 'async function batchStartSelected('),
  part("const listed = railAccounts('');", "rail.append(el('button',{class:'r3-check'"),
  '({rail,accountCount,allCheck,selection,noMatches,groups})'
].join('\n');
function el(tag,props={},children=[]) {
  const node={tag,...props,hidden:!!props.hidden,dataset:{acc:props['data-acc']},
    children:[].concat(children).filter(c=>c && typeof c==='object'),
    style:{setProperty(){}},classList:{toggle(){}},
    append(c){this.children.push(c)},setAttribute(k,v){this[k]=v},
    querySelectorAll(q){
      const hit=c=>q[0]==='#'?c.id===q.slice(1):String(c.class||'').split(' ').includes(q.slice(1));
      return this.children.flatMap(c=>[...(hit(c)?[c]:[]),...c.querySelectorAll(q)]);
    },
    querySelector(q){return this.querySelectorAll(q)[0]}
  };
  return node;
}
const forbidden=()=>assert.fail('unexpected external action');
const stub=()=>null;
function mount({extra=false,excluded=false}={}) {
  const accounts=Array.from({length:17},(_,i)=>({
    id:'u'+i, name:[0,5].includes(i)?'双名':('松枝'+i),platform:i===5?'b':'a',
    loginState:'ok', groups:i<5?['甲']:i<7?['乙']:i<12?['丙']:[],
    note:i===12?'特殊备注':'',unread:i===0?83:0
  }));
  const names=['甲','乙','丙'];
  if(extra){names.push('空组');accounts[0].groups.push('乙')}
  if(excluded){
    accounts.push({...accounts[0],id:'off',loginState:'expired'},
      {...accounts[0],id:'tmp',name:'待登录'});
  }
  const state={accounts,settings:{groups:names},railQuery:'',railSel:{},live:{}};
  const memory=new Map();
  const ctx=vm.createContext({state,window:{},el,selId:null,
    PLATFORMS:{a:{name:'云台'},b:{name:'星台'}},
    localStorage:{getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v)},
    icon:stub,glyph:stub,railAvatar:stub,platIco:stub,
    batchStartSelected:forbidden,batchStopSelected:forbidden,openAddAccount:forbidden,
    rpc:forbidden,modal:forbidden,toast:forbidden,renderPage:forbidden});
  vm.runInContext(app.slice(app.indexOf('function accountDisplayLabel('),app.indexOf('function openAccountPicker(')),ctx,{timeout:1000});
  vm.runInContext(lists,ctx,{timeout:1000,filename:'account-lists.js'});
  const ui=vm.runInContext(source,ctx,{timeout:1000,filename:'app-rail.js'});
  const sections=ui.groups.lists.querySelectorAll('.fl-section');
  const search=value=>ui.rail.querySelector('#rail-q').oninput({target:{value}});
  const fold=i=>sections[i].querySelector('.fl-toggle').onclick();
  const select=n=>{
    ui.allCheck.onchange({target:{checked:true}});
    assert.equal(ui.selection.textContent,'已选 '+n);
  };
  function check(total,counts,nRows,nIds=nRows){
    assert.equal(ui.accountCount.textContent,total);
    assert.deepEqual(sections.map(s=>Number(s.querySelector('.fl-count').textContent)),counts);
    const ids=[];
    sections.forEach((s,i)=>{
      assert.equal(!!s.hidden,!!state.railQuery.trim() && !counts[i]);
      const rows=s.querySelectorAll('.rail-row').filter(r=>!s.hidden&&!r.hidden);
      assert.equal(rows.length,s.querySelector('.fl-toggle')['aria-expanded']==='true'?counts[i]:0);
      ids.push(...rows.map(r=>r.dataset.acc));
    });
    assert.equal(ids.length,nRows);
    assert.equal(new Set(ids).size,nIds);
    assert.equal(ui.noMatches.hidden,total!=='0/17');
    assert.equal(ui.allCheck.disabled,!nIds);
  }
  return {sections,search,fold,select,check,ui};
}
const standard=[5,2,5,5];
const a=mount();
a.check('17',standard,17);
assert.deepEqual(a.sections.map(s=>s.querySelector('.fl-toggle').title),['甲','乙','丙','默认列表']);
a.fold(0); a.check('17',standard,12); a.select(12);
a.search(' 双名 '); a.check('2/17',[1,1,0,0],2); a.select(2);
a.fold(0); a.check('2/17',[1,1,0,0],1);
assert.equal(a.ui.selection.textContent,'已选 1');
a.search('星台'); a.check('1/17',[0,1,0,0],1);
a.search('特殊备注'); a.check('1/17',[0,0,0,1],1);
a.search('无此记录'); a.check('0/17',[0,0,0,0],0);
a.search(''); a.check('17',standard,12);
a.fold(0); a.check('17',standard,17);
for(let i=0;i<4;i++)a.fold(i);
a.check('17',standard,0);
console.log('PASS 17 = 5/2/5 + 5；折叠首组可见12，全折叠可见0；同名异平台2/17，平台1/17，备注1/17，无匹配0/17');
const b=mount({extra:true});
b.check('17',[5,3,5,0,5],18,17); b.select(17);
assert.equal(b.sections[3].querySelector('.fl-empty').hidden,false);
assert.equal(b.sections[3].querySelector('.fl-check').disabled,true);
b.fold(0); b.check('17',[5,3,5,0,5],13);
assert.equal(b.ui.selection.textContent,'已选 13');
b.search('双名'); b.check('2/17',[1,2,0,0,0],3,2); b.select(2);
b.fold(0); b.check('2/17',[1,2,0,0,0],2,2);
console.log('PASS 多归属 18 行/17 个账号，全选17；空组0且禁选；同名筛选3行/2个账号');
mount({excluded:true}).check('17',standard,17);
console.log('PASS 另加过期和占位名各1个，列表仍为17');
