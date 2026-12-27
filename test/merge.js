const fs=require('fs');const M=new Function(fs.readFileSync(process.argv[2]+'/merge.js')+';return Merge')();let bad=0;
const is=(n,a,b)=>{const g=JSON.stringify(a)===JSON.stringify(b);if(!g)bad++;console.log(g?'ok  ':'FAIL',n,g?'':JSON.stringify(a)+' wanted '+JSON.stringify(b))};
const s=(id,x=0)=>({t:'pen',id,p:[x,0,1]}),ids=l=>l.map(q=>q.id+(q.p?q.p[0]:'')).join();
const b=[s('a'),s('b'),s('c')],P=M.prints(b);
is('both add',ids(M.things(P,[...b,s('m')],[...b,s('t')])),'a0,b0,c0,t0,m0');
is('one removes, one adds',ids(M.things(P,[s('a'),s('c')],[...b,s('t')])),'a0,c0,t0');
is('they remove',ids(M.things(P,b,[s('b')])),'b0');
is('they move it, I remove it',ids(M.things(P,[s('b'),s('c')],[s('a',5),s('b'),s('c')])),'a5,b0,c0');
is('I move it, they remove it',ids(M.things(P,[s('a',5),s('b'),s('c')],[s('b'),s('c')])),'b0,c0,a5');
is('moved on both',ids(M.things(P,[s('a',1)],[s('a',2)])),'a1');
{const m=[...b];is('nothing new keeps the same list',M.things(P,m,[...b])===m,true)}
const pg=(id,o={})=>({id,k:'ruled',h:9,...o}),B=p=>({name:'n',pages:p}),o=[pg('1'),pg('2'),pg('3')],pi=x=>x.pages.map(p=>p.id).join('');
is('pages added on both',pi(M.book(B(o),B([o[0],pg('m'),o[1],o[2]]),B([...o,pg('t')]))),'1m23t');
is('page removed here, added there',pi(M.book(B(o),B([o[0],o[2]]),B([pg('t'),...o]))),'t13');
is('page order',pi(M.book(B(o),B([o[2],o[0],o[1]]),B([...o,pg('t')]))),'3t12');
is('page changed there, removed here',pi(M.book(B(o),B([o[0]]),B([o[0],pg('2',{k:'dots'}),o[2]]))),'12');
is('name here, folder there',(({name,folder})=>[name,folder])(M.book({name:'a',pages:o},{name:'b',pages:o},{name:'a',folder:'F',pages:o})),['b','F']);
is('put back',M.book({name:'a',gone:5,pages:o},{name:'a',pages:o},{name:'a',gone:5,pages:o}).gone??null,null);
const L=[{id:'1',name:'L1'}];is('layers on both',M.book(B([pg('1',{layers:L})]),B([pg('1',{layers:[...L,{id:'m',name:'M'}]})]),B([pg('1',{layers:[{id:'1',name:'Low'},{id:'t',name:'T'}]})])).pages[0].layers.map(l=>l.name),['Low','M','T']);
is('tabs on both',M.book(B(o),B([pg('1',{tabs:[{name:'x',c:'1'}]}),o[1],o[2]]),B([pg('1',{tabs:[{name:'y',c:'1'}]}),o[1],o[2]])).pages[0].tabs.map(t=>t.name).sort(),['x','y']);
is('words read on one, a tab added on the other',(p=>[p.text,p.tabs.length])(M.book(B(o),B([pg('1',{text:[{k:'a',v:'storm'}]}),o[1],o[2]]),B([pg('1',{tabs:[{name:'y',c:'1'}]}),o[1],o[2]])).pages[0]),[[{k:'a',v:'storm'}],1]);
is('first meeting',pi(M.book(undefined,B(o),B(o))),'123');
// both ways round give the same things
for(let k=0;k<3000;k++){const r=n=>Math.floor(Math.random()*n),base=[...Array(r(6))].map((_,i)=>s('b'+i)),side=p=>{const l=base.filter(()=>r(4)).map(x=>r(4)?x:s(x.id,p));for(let i=r(3);i--;)l.push(s(p+''+i));return l},m=side(1),t=side(2),Q=M.prints(base),x=M.things(Q,m,t),again=M.things(M.prints(t),x,t);
 if(ids(again)!==ids(x)){is('settles '+k,ids(again),ids(x));break}const lost=[...m,...t].filter(q=>!base.some(z=>z.id===q.id)&&!x.some(z=>z.id===q.id));if(lost.length){is('nothing new is lost',lost,[]);break}}
console.log(bad?bad+' failed':'all passed');
