{
const $=i=>document.getElementById(i),B=document.body,uid=()=>Math.random().toString(36).slice(2,10);
const I={back:'<path d="M15 5l-7 7 7 7"/>',more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
 hand:'<path d="M7 12V6.5a1.5 1.5 0 013 0V11m0-1V4.5a1.5 1.5 0 013 0V11m0-5a1.5 1.5 0 013 0v6m0-3a1.5 1.5 0 013 0v5c0 4-2.5 7-6.5 7-3 0-4.500-1.500-6-4l-2.700-4.500a1.500 1.500 0 012.500-1.600L8.500 14"/>',
 pen:'<path d="M4 20l1.200-5L16 4.200a1.800 1.800 0 012.600 0l1.200 1.200a1.800 1.800 0 010 2.600L9 18.800z"/><path d="M14 6.500l3.500 3.500"/>',
 hi:'<path d="M9 14l-2 2v3h4l1.500-1.500M9 14l7.500-9.500 4 3.500-8 9.500zM3 21.500h12"/>',
 rub:'<path d="M8 19l-4-4a1.800 1.800 0 010-2.600L12.500 4a1.800 1.800 0 012.600 0l4.900 4.900a1.800 1.800 0 010 2.600L12.500 19zM8.500 8l7.500 7.500M8 19h12"/>',
 type:'<path d="M5 7V5h14v2M12 5v14M9 19h6"/>',move:'<path d="M4.500 9.500c0-3.300 3.400-5.500 7.500-5.500s7.500 2.200 7.500 5.500-3.400 5.500-7.500 5.500c-1.400 0-2.700-.250-3.800-.700"/><circle cx="6.700" cy="13.700" r="1.700"/><path d="M6.700 15.400c.300 2-.500 3.600-2.200 4.600"/>',
 pic:'<rect x="3.500" y="5" width="17" height="14" rx="2"/><circle cx="8.700" cy="10" r="1.500"/><path d="M4 17l5-4 3 2.500 4-4.500 4.500 4.500"/>',tab:'<path d="M7 4h10v16l-5-4-5 4z"/>',undo:'<path d="M8 5L4 9l4 4M4 9h9a6 6 0 010 12h-3"/>',redo:'<path d="M16 5l4 4-4 4M20 9h-9a6 6 0 000 12h3"/>'};
const svg=n=>`<svg viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;
const make=(t,o={},...k)=>{const e=Object.assign(document.createElement(t),o);e.append(...k);return e};

const VERSION='1.7.1',extra={}/*more kinds of page*/;
let toastT;window.toast=function toast(t,act,fn){$('toast').replaceChildren(make('span',{textContent:t}));if(act)$('toast').append(make('button',{textContent:act,onclick(){$('toast').hidden=true;fn()}}));$('toast').hidden=false;clearTimeout(toastT);toastT=setTimeout(()=>$('toast').hidden=true,act?7000:4000)};
const toast=window.toast;

/* ---- PDFs ---- */
let lib;const pdfs=new Map();
const pdfjs=()=>lib??=new Promise((r,j)=>document.head.append(make('script',{src:'vendor/pdf.min.js',onload(){pdfjsLib.GlobalWorkerOptions.workerSrc='vendor/pdf.worker.min.js';r(pdfjsLib)},onerror(){lib=null;j(Error('reader'))}})));
const pdf=(d,src)=>{const key=src||d.src||d.id;if(!pdfs.has(key))pdfs.set(key,(async()=>(await pdfjs()).getDocument({data:new Uint8Array(await(await blobOf(src?d.files[src]:d.file)).arrayBuffer()),isEvalSupported:false,useSystemFonts:true}).promise)());return pdfs.get(key)};
async function addPdf(f,asTemplate,quiet){
  if(!f)return;if(/^image\//.test(f.type))return addPicDoc(f,asTemplate,quiet);if(!/pdf$/i.test(f.type)&&!/\.pdf$/i.test(f.name))return toast('That is not a PDF or a picture.');
  toast('Opening…');const d={id:uid(),name:f.name.replace(/\.pdf$/i,''),file:new Blob([await f.arrayBuffer()],{type:'application/pdf'}),pages:[],folder:folder||'',used:Date.now(),at:0};
  try{const p=await pdf(d),was=!asTemplate&&await fromPDF(p);if(was){pdfs.delete(d.id);p.destroy();$('toast').hidden=true;return comesBack(was,quiet)}for(let i=1;i<=p.numPages;i++){const v=(await p.getPage(i)).getViewport({scale:1});d.pages.push({id:uid(),k:'pdf',n:i,h:Math.round(1000*v.height/v.width),ink:[]})}}
  catch(e){pdfs.delete(d.id);return toast(e.name==='PasswordException'?'That PDF is locked with a password, which Tempest can’t open yet.':'That PDF couldn’t be opened. It may be damaged.')}
  $('toast').hidden=true;if(asTemplate){d.template=true;await put(d);return d}await put(d);return quiet?d:openDoc(d);
}
// a PDF that Tempest made: the notebook inside it, with everything still changeable
async function comesBack(d,quiet){
  d.folder||=folder||'';d.used=Date.now();const here=mem.get(d.id);
  const keep=async()=>{await put(d);return quiet?d:openDoc(d)},both=()=>{d.id=uid();d.name+=' (from the file)';for(const p of d.pages)p.id=uid();return keep()};
  if(!here)return keep();
  if(here.gone||(here.changed||0)===d.changed){if(here.gone){delete here.gone;touched(here);await put(here)}return quiet?here:openDoc(here)}
  if(quiet)return both();
  const newer=d.changed>(here.changed||0);
  return new Promise(r=>dialog('You already have this notebook',make('p',{textContent:newer?'The one in the file is newer than the one here.':'The one here is newer than the one in the file.'}),make('div',{className:'list'},btn('Open the one here',()=>{shut();r(openDoc(here))}),btn('Keep both',()=>{shut();r(both())}),btn('Replace the one here',async()=>{shut();await put({...here,id:uid(),name:here.name+' (replaced)',gone:Date.now(),copied:0,cover:'',pages:(await whole(here)).pages.map(p=>({...p,id:uid()}))});clearPdf(here.id);r(keep())})),make('div',{className:'row'},btn('Cancel',()=>{shut();r()}))));
}
const clearPdf=k=>{pdfs.get(k)?.then(p=>p.destroy()).catch(()=>{});pdfs.delete(k)};
// pictures: kept with the document, made smaller if they are huge
const bits=new Map();
const pic=(d,id)=>{if(!bits.has(id))bits.set(id,(async()=>{try{const b=await createImageBitmap(await blobOf(d.pics[id]));bits.set(id,b);return b}catch{return null}})());return bits.get(id)};
async function takePic(d,f){let b;try{b=await createImageBitmap(f)}catch{toast('That picture couldn’t be opened.');return}
  const k=Math.min(1,2000/Math.max(b.width,b.height)),c=make('canvas',{width:Math.round(b.width*k),height:Math.round(b.height*k)});c.getContext('2d').drawImage(b,0,0,c.width,c.height);
  const id=uid(),png=f.type==='image/png';d.pics={...d.pics,[id]:await new Promise(r=>c.toBlob(r,png?'image/png':'image/jpeg',.9))};await pic(d,id);return{id,w:c.width,h:c.height}}
async function addPicDoc(f,asTemplate,quiet){const d={id:uid(),name:f.name.replace(/\.\w+$/,''),pages:[],pics:{},folder:folder||'',used:Date.now(),at:0},q=await takePic(d,f);if(!q)return;d.pages=[{id:uid(),k:'pic',pic:q.id,h:Math.round(W*q.h/q.w),ink:[]}];if(asTemplate){d.template=true;await put(d);return d}await put(d);return quiet?d:openDoc(d)}
// what lies under the ink
async function base(d,p,c,w){
  const h=Math.round(w*p.h/W);
  if(p.k==='pdf'){const q=await(await pdf(d,p.src)).getPage(p.n),v=q.getViewport({scale:1}),t=make('canvas',{width:w,height:h});await q.render({canvasContext:t.getContext('2d'),viewport:q.getViewport({scale:w/v.width})}).promise;c.width=w;c.height=h;c.getContext('2d').drawImage(t,0,0);return}
  c.width=w;c.height=h;const g=c.getContext('2d');g.scale(w/W,w/W);if(p.k==='pic'){const b=await pic(d,p.pic);if(b)g.drawImage(b,0,0,W,p.h);return}extra[p.k]?extra[p.k](g,p.n):paper(g,p.k,p.h);
}
// the same, but drawn as lines in a PDF
async function under(g,d,p){if(p.k==='pic'){const b=await pic(d,p.pic);if(b)g.drawImage(b,0,0,W,p.h)}else extra[p.k]?extra[p.k](g,p.n):paper(g,p.k,p.h)}

/* ---- ink: a page holds things (strokes, words, pictures), each on one of its layers ---- */
const PEN=[['#14233f','Dark blue'],['#1f5fae','Blue'],['#a8232c','Red'],['#21714a','Green'],['#5b3a8c','Purple']],HI=[['#fbe67a','Yellow'],['#a9e3f5','Blue'],['#f8c2d8','Pink'],['#c5ecb0','Green']],TABC=['#f0c96a','#8cc4ea','#eda3bd','#9fd3a4'];
// edge: a flat nib {a: its angle, thin: how thick the edge is, by: how much broader than the size chosen, two: a split nib}
const NIBS=[['ball','Pen'],['fount','Fountain pen'],['brush','Brush'],['copper','Copperplate'],['chisel','Chisel tip',{a:45,thin:.07,by:3.4}],['italic','Italic',{a:35,thin:.24,by:2.2}],['quill','Quill',{a:30,thin:.1,by:3}],['scroll','Scroll pen',{a:45,thin:.06,by:5,two:1}]],ANGLES=[0,20,30,35,45,60,90,135];
const edgeOf=n=>NIBS.find(q=>q[0]===n)?.[2],inkOf=(l,n=l.n)=>{const e=edgeOf(n);return e?{w:Math.round(l.w*e.by*10)/10,nib:[l.as?.[n]??e.a,e.thin,...(e.two?[1]:[])]}:{w:l.w}};
const {layersOf,ordered,seg,stroke,lines,ruler}=Draw,onLayer=p=>{const l=layersOf(p);return l.find(q=>q.id===p.on)??l.at(-1)};
const paint=(g,d,p,again)=>Draw.paint(g,p,{again,skip:editing,picture:id=>pic(d,id)});
async function thumb(d,p,c,w=300){for(const s of p.ink)if(s.t==='img')await pic(d,s.pic);await base(d,p,c,w);const g=c.getContext('2d');g.setTransform(w/W,0,0,w/W,0,0);paint(g,d,p)}
function bounds(s){if(s.t==='img')return[s.x,s.y,s.x+s.w,s.y+s.h];if(s.t==='txt'){const l=lines(s);return[s.x,s.y,s.x+Math.max(...l.map(q=>ruler.measureText(q).width)),s.y+l.length*s.z*1.3]}
  let a=1e9,b=1e9,c=-1e9,d=-1e9;for(let i=0;i<s.p.length;i+=3){a=Math.min(a,s.p[i]);c=Math.max(c,s.p[i]);b=Math.min(b,s.p[i+1]);d=Math.max(d,s.p[i+1])}const r=s.w/2;return[a-r,b-r,c+r,d+r]}
const around=ss=>ss.map(bounds).reduce((a,b)=>[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[2],b[2]),Math.max(a[3],b[3])]);
// the same thing, moved by dx, dy and grown by k from the point ox, oy
const shift=(s,dx,dy,k=1,ox=0,oy=0)=>{const X=x=>ox+(x-ox)*k+dx,Y=y=>oy+(y-oy)*k+dy;if(s.t==='img')return{...s,x:X(s.x),y:Y(s.y),w:s.w*k,h:s.h*k};if(s.t==='txt')return{...s,x:X(s.x),y:Y(s.y),z:s.z*k};return{...s,w:s.w*k,p:s.p.map((v,i)=>i%3===0?X(v):i%3===1?Y(v):v)}};

/* ---- the shelf ---- */
let folder=null,side='pages',editing=null;
const X='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';
async function shelf(){
  $('desk').hidden=true;$('shelf').hidden=false;pref.set('open',null);cur=null;setTimeout(sweep,700);poke();
  const every=(await all()).sort((a,b)=>b.used-a.used),fs=[...new Set(every.map(d=>d.folder).filter(Boolean))].sort((a,b)=>a.localeCompare(b));if(folder&&!fs.includes(folder))folder=null;
  $('folders').hidden=!fs.length;$('folders').replaceChildren(...[null,...fs].map(f=>make('button',{textContent:f??'Everything',ariaPressed:f===folder,onclick(){folder=f;shelf()}})));
  const q=$('find').value.trim().toLowerCase(),has=t=>t.toLowerCase().includes(q),hits=q?every.flatMap(d=>d.pages.flatMap((p,i)=>(p.tabs||[]).filter(t=>has(t.name)).map(t=>({d,p,i,t})))):[];
  $('hits').replaceChildren(...hits.map(({d,p,i,t})=>{const c=make('span',{className:'chip',textContent:t.name});c.style.background=t.c;return make('button',{async onclick(){if(await openDoc(d))go(p)}},c,`page ${i+1} of ${d.name}`)}),...(q.length>1?every.flatMap(d=>d.pages.flatMap((p,i)=>(p.text||[]).filter(l=>has(l.v)).map(l=>({d,p,i,l})))):[]).slice(0,40).map(({d,p,i,l})=>make('button',{async onclick(){if(await openDoc(d))go(p)}},make('span',{className:'wrote',textContent:l.v}),make('small',{textContent:`page ${i+1} of ${d.name}`}))));
  const ds=every.filter(d=>q?has(d.name)||has(d.folder||''):!folder||d.folder===folder);
  $('none').hidden=ds.length+$('hits').children.length>0;$('none').textContent=q?'Nothing has that name, tab or words.':'Nothing here yet. Open a PDF or start a notebook.';
  const gone=[...mem.values()].filter(d=>d.gone).sort((a,b)=>b.gone-a.gone);$('bin').hidden=!gone.length||!!q;$('bin').textContent=`Recently removed (${gone.length})`;$('bin').onclick=()=>binMenu(gone);
  $('books').replaceChildren(...ds.map(d=>{const c=cover(d);
    return make('li',{},make('button',{className:'go',onclick(){openDoc(d)}},c,make('b',{textContent:d.name}),make('small',{textContent:(d.template?'Template, ':d.file||extra[d.pages[0].k]?'PDF, ':d.pages[0].k==='pic'?'Picture, ':'Notebook, ')+d.pages.length+(d.pages.length===1?' page':' pages')})),
      make('button',{className:'x',ariaLabel:'Rename, copy or move '+d.name,innerHTML:svg('more'),onclick(){bookMenu(d)}}))}));
}
// the picture of a notebook is kept with it, so the shelf needn't open every PDF
const coverKey=d=>d.pages[0].id+(d.changed||0);
function cover(d){
  if(d.cover===coverKey(d))return make('img',{src:`${D}${d.id}/cover.jpg?${d.cover}`,alt:'',onerror(){d.cover='';this.replaceWith(cover(d))}});
  const c=make('canvas'),k=coverKey(d);(async()=>{await whole(d);await thumb(d,d.pages[0],c,440);const b=await new Promise(r=>c.toBlob(r,'image/jpeg',.88));if(!mem.has(d.id)||coverKey(d)!==k)return;await Keep.blob(d.id+'/cover.jpg',b);d.cover=k;await put(d)})().catch(e=>console.warn(e));return c}
$('find').oninput=()=>shelf();
const touched=d=>{d.changed=Math.max(Date.now(),(d.changed||0)+1);poke()};
function binMenu(gone){dialog('Recently removed',make('p',{textContent:'These go for good 30 days after you removed them.'}),make('div',{className:'list'},...gone.map(d=>make('div',{className:'had'},make('span',{textContent:d.name}),make('span',{},btn('Put back',async()=>{shut();delete d.gone;d.copied=0;touched(d);await put(d);shelf()}),btn('Delete',()=>dialog('Delete “'+d.name+'” for good?',make('p',{textContent:'This can’t be undone.'}),make('div',{className:'row'},btn('Cancel',shut),btn('Delete',async()=>{shut();await wipe(d);clearPdf(d.id);mem.delete(d.id);inLine(()=>drop(d.id));shelf()},'fill')))))))),make('div',{className:'row'},btn('Done',shut)))}

/* ---- the ordinary PDF with the writing on it ---- */
const stale=d=>(d.changed||0)>(d.copied||0)&&!(d.template&&!d.pages.some(p=>!p.ink||p.ink.length));
const copies=new Map(); // one at a time for each notebook
function copy(d){const r=(copies.get(d.id)??Promise.resolve()).catch(()=>{}).then(async()=>{if(!stale(d)&&d.copied)return;await whole(d);const at=d.changed||(d.changed=1);await fontsReady;const b=await toPDF(d,{pdf,pic,paint,under,base});await Keep.copy(d.id,d.folder||'',d.name,b);d.copied=at;await put(d)});copies.set(d.id,r);return r}
let sweeping=null;
// brings every copy up to date while the shelf is showing
const sweep=()=>sweeping??=(async()=>{for(const d of await all()){if(cur)break;if(stale(d))try{await copy(d)}catch(e){console.warn('copy',e);if(!copyTold){copyTold=true;toast(/open|use/i.test(e.message)?e.message:'The PDF copy of '+d.name+' couldn’t be saved.')}}}})().finally(()=>sweeping=null);
let copyTold=false,idle;
async function hand(d,how){toast('Making the PDF…');try{await copy(d);if(await Keep.hand(d.id,how)===false&&Droid)toast('No app on this device can do that with a PDF.');else $('toast').hidden=true}catch(e){console.warn(e);toast('The PDF couldn’t be made. '+(/open|use/i.test(e.message)?e.message:''))}}
const outs=d=>Droid?[['Share as a PDF',()=>hand(d,'share')],['Open the PDF in another app',()=>hand(d,'open')]]:[['Show the PDF in its folder',()=>hand(d,'show')]];
const dialog=(title,...k)=>{const f=make('form',{onsubmit(e){e.preventDefault()}},make('h2',{textContent:title}),...k);$('ask').replaceChildren(f);$('ask').hidden=false;return f},shut=()=>{$('ask').hidden=true};
const btn=(t,f,c='')=>make('button',{type:'button',className:c,textContent:t,onclick:f});
function askName(title,v,word,fn,extra){const n=make('input',{id:'newname',value:v,placeholder:'Name',ariaLabel:'Name',autocomplete:'off'}),f=dialog(title,n,...(extra||[]),make('div',{className:'row'},btn('Cancel',shut),make('button',{className:'fill',textContent:word})));f.onsubmit=e=>{e.preventDefault();const q=n.value.trim();if(!q)return n.focus();shut();fn(q)};n.focus();n.select()}
function bookMenu(d){
  dialog(d.name,make('div',{className:'list'},
    btn('Rename',()=>askName('Rename',d.name,'Rename',async v=>{d.name=v;touched(d);await put(d);shelf()})),
    btn('Duplicate',async()=>{shut();await whole(d);const c={...d,id:uid(),name:d.name+' copy',used:d.used+1,copied:0,cover:'',pages:d.pages.map(p=>({...p,id:uid()}))};touched(c);await put(c);await shelf();toast('Duplicated.')}),
    btn('Move to a folder',async()=>{const fs=[...new Set((await all()).map(q=>q.folder).filter(Boolean))],mv=async v=>{shut();d.folder=v;touched(d);await put(d);await shelf();toast(v?'Moved to '+v+'.':'Taken out of its folder.')};
      askName('Move to a folder','','Move',mv,[make('div',{className:'list'},...fs.filter(f=>f!==d.folder).map(f=>btn(f,()=>mv(f))),...(d.folder?[btn('No folder',()=>mv(''))]:[]))]);$('newname').placeholder='New folder'}),
    btn(d.template?'Stop using as a template':'Use as a notebook template',async()=>{shut();d.template=!d.template;touched(d);await put(d);if(d.template)pref.set('paper','t:'+d.id);await shelf();toast(d.template?'New notebooks will start with this.':'No longer a template.')}),
    btn('Time warp',()=>warpMenu(d)),
    ...outs(d).map(([t,f])=>btn(t,()=>{shut();f()})),
    btn('Remove',async()=>{shut();d.gone=Date.now();touched(d);await put(d);Keep.uncopy(d.id).catch?.(()=>{});await shelf();toast('Removed.','Undo',async()=>{delete d.gone;d.copied=0;touched(d);await put(d);if(!cur)shelf()})})),make('div',{className:'row'},btn('Cancel',shut)));
}
$('open').onclick=()=>$('file').click();$('file').onchange=e=>{take([...e.target.files]);e.target.value=''};
async function take(fs){if(fs.length===1)return addPdf(fs[0]);for(const f of fs)await addPdf(f,false,true);if(!cur)shelf()};
addEventListener('dragover',e=>e.preventDefault());addEventListener('drop',e=>{e.preventDefault();const fs=[...e.dataTransfer?.files??[]];if(!fs.length)return;if(shelfLib.isOpen())return shelfLib.add(fs);cur&&/^image\//.test(fs[0].type)?addPic(fs[0]):take(fs)});
addEventListener('paste',e=>{const f=[...e.clipboardData?.files??[]].find(q=>/^image\//.test(q.type));if(f){e.preventDefault();cur?addPic(f):addPicDoc(new File([f],'Pasted picture.png',{type:f.type}))}});
// new pages: plain paper, or the pages of a template without anything written on them
const fresh=k=>({id:uid(),k,h:H,ink:[]});
function fromTemplate(d,t,ps){return ps.map(p=>{const q={id:uid(),k:p.k,h:p.h,ink:[],from:t.id};if('n'in p)q.n=p.n;if(p.k==='pdf'){q.src=p.src||'f'+t.id;d.files={...d.files,[q.src]:p.src?t.files[p.src]:t.file}}if(p.k==='pic'){q.pic=p.pic;d.pics={...d.pics,[p.pic]:t.pics[p.pic]}}return q})}
$('fresh').onclick=()=>choose('New notebook',true,(k,n,t)=>{const d={id:uid(),name:n||(t?t.name+' notebook':'Untitled notebook'),pages:[],folder:folder||'',used:Date.now(),at:0};d.pages=t?fromTemplate(d,t,t.pages):[fresh(k)];touched(d);put(d);openDoc(d)});
async function choose(title,named,fn){
  let ts=(await all()).filter(d=>d.template),k=pref.get('paper','ruled');const n=make('input',{id:'newname',placeholder:'Name',ariaLabel:'Name',autocomplete:'off'}),ks=make('div',{id:'kinds'}),pick=make('input',{type:'file',id:'tfile',accept:'application/pdf,.pdf,image/*',hidden:true});
  const draw=()=>{if(!(k in PAPERS)&&!ts.some(t=>'t:'+t.id===k))k='ruled';
    const tile=(q,name,c)=>make('button',{type:'button',ariaPressed:q===k,onclick(){k=q;draw()}},c,name);
    ks.replaceChildren(...ts.map(t=>{const c=make('canvas',{width:200,height:240});thumb({...t,pics:t.pics},{...t.pages[0],ink:[]},c,200).catch(()=>{});return tile('t:'+t.id,t.name,c)}),
     ...Object.entries(PAPERS).map(([q,name])=>{const c=make('canvas',{width:200,height:240}),g=c.getContext('2d');g.scale(.42,.42);paper(g,q);return tile(q,name,c)}),
     make('button',{type:'button',id:'addt',onclick(){pick.click()}},make('span',{textContent:'+'}),'Your PDF'))};draw();
  pick.onchange=async()=>{const f=pick.files[0];pick.value='';if(!f)return;const d=await addPdf(f,true);if(!d)return;ts=[d,...ts];k='t:'+d.id;$('toast').hidden=true;draw();if(!cur)shelf()};
  dialog(title,...(named?[n]:[]),ks,pick,make('div',{className:'row'},btn('Cancel',shut),make('button',{className:'fill',textContent:named?'Start':'Add'}))).onsubmit=e=>{e.preventDefault();shut();pref.set('paper',k);fn(k,n.value.trim(),ts.find(t=>'t:'+t.id===k))};
}
$('ask').onclick=e=>{if(e.target===$('ask'))shut()};

/* ---- the library on the home server, and Time warp ---- */
const shelfLib=ShelfLibrary({$,make,btn,dialog,shut,toast,svg,pref,sync:()=>Sy.s,pdfjs,notebooks:()=>[...mem.values()].filter(d=>!d.gone),addFile:f=>addPdf(f,false,true),open:d=>openDoc(d),async save(d){touched(d);await put(d)}});
$('lib').onclick=()=>shelfLib.open();
const warp=Warp({mem,shared:d=>shared(d),whole,put,touched,uid,open:()=>cur,busy:()=>busy(),free:()=>free(),async reopen(d){if(cur!==d)return;pickNone();const n=now;await openDoc(d);go(d.pages[Math.min(n,d.pages.length-1)])}});
window.warpDrop=id=>Promise.resolve(warp.drop(id)).catch(()=>{});
const WHY={m:'Kept by you',b:'Before going back',j:'Before another device’s changes'},whenAt=t=>new Date(t).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'}),dayOf=t=>{const d=new Date(t).toDateString();return d===new Date().toDateString()?'Today':d===new Date(Date.now()-864e5).toDateString()?'Yesterday':new Date(t).toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',...(new Date(t).getFullYear()===new Date().getFullYear()?{}:{year:'numeric'})})};
async function warpMenu(d,shown=40){
  if(cur===d){pickNone();clearTimeout(saveT);saveT=0;await put(d)}let l;try{await whole(d);await warp.snap(d)}catch(e){console.warn(e)}l=await warp.moments(d.id);let was='';
  dialog('Time warp',make('p',{textContent:'“'+d.name+'” as it was. A moment is kept when you open a notebook that changed, and every ten minutes while you write.'}),
   make('div',{className:'list warps'},...l.slice(0,shown).flatMap(m=>{const h=dayOf(m.at),first=h!==was;was=h;return[...(first?[make('h3',{textContent:h})]:[]),make('button',{type:'button',onclick(){warpLook(d,m)}},whenAt(m.at),make('small',{textContent:[WHY[m.why],m.pages+(m.pages===1?' page':' pages'),m.marks+(m.marks===1?' mark':' marks')].filter(Boolean).join(', ')}))]}),...(l.length>shown?[btn('Show older ones',()=>warpMenu(d,shown+100))]:[])),
   make('div',{className:'row'},btn('Done',shut),btn('Keep this moment',async()=>{try{await warp.snap(d,'m');toast('Kept.')}catch{}warpMenu(d)},'fill')));
}
async function warpLook(d,m){const bad=e=>{console.warn('warp',e?.message);toast('That moment couldn’t be read. Nothing was changed.')};let r;try{r=await warp.read(d,m.at)}catch(e){return bad(e)}
  let n=Math.min(cur===d?now:0,r.pages.length-1);const c=make('canvas',{id:'warppic'}),at=make('span'),draw=async()=>{at.textContent=`Page ${n+1} of ${r.pages.length}`;try{await thumb(d,r.pages[n],c,500)}catch(e){console.warn(e)}},step=k=>{const q=n+k;if(q>=0&&q<r.pages.length){n=q;draw()}},run=f=>async()=>{shut();try{await f()}catch(e){bad(e)}};draw();
  dialog(dayOf(m.at)+', '+whenAt(m.at),c,make('div',{className:'row turn'},btn('‹',()=>step(-1)),at,btn('›',()=>step(1))),make('div',{className:'row'},btn('Back',()=>warpMenu(d)),btn('Open as a separate notebook',run(async()=>{const q=await warp.apart(d,m.at);if(cur){pickNone();clearTimeout(saveT);saveT=0;await put(cur)}await openDoc(q);toast('This is a copy. Your own notebook is unchanged.')}),'edge'),btn('Go back to this',run(async()=>{await warp.back(d,m.at);if(!cur)await shelf();toast('You went back. How it was just now is kept in Time warp too.')}),'fill')))}

/* ---- the open document ---- */
let cur=null,zoom=1,els=new Map(),undo=[],redo=[],saveT;
let tool='hand',look={pen:{c:PEN[0][0],w:3.4,n:'fount'},hi:{c:HI[0][0],w:30}},finger=pref.get('fingers',false),night=pref.get('night',false);
{const l=pref.get('look',{});for(const k in look)Object.assign(look[k],l[k])}
const save=()=>{const d=cur;clearTimeout(saveT);saveT=setTimeout(()=>{saveT=0;put(d)},350);clearTimeout(idle);idle=setTimeout(()=>{const n=d.file||d.files;if(cur===d&&!live&&!n&&stale(d))copy(d).catch(()=>{})},25000)};
const keepNow=()=>{leaving=true;if(cur&&saveT){clearTimeout(saveT);saveT=0;put(cur)}if(cur)rush(cur);pref.now();setTimeout(()=>leaving=false,500)};
addEventListener('pagehide',keepNow);addEventListener('visibilitychange',()=>document.hidden&&keepNow());window.tempestHide=keepNow;
// the window closed right after a lot was written on one page: wait for it (a little gets there anyway)
addEventListener('beforeunload',e=>{if(Droid||!cur)return;const n=cur.pages.filter(p=>p.ink&&savedInk.get(p)!==p.ink);keepNow();if(n.some(p=>JSON.stringify(p.ink).length>=20000))e.preventDefault()});
// one page at a time, as large as fits on the screen; only zooming in makes it larger than that
const fit=p=>{const v=$('view');return Math.max(40,Math.min(v.clientWidth,v.clientHeight*W/p.h))};
async function openDoc(d){
  try{await whole(d)}catch(e){console.warn(e);return toast('That notebook couldn’t be read.')}
  const uses=new Set([d.id,...d.pages.map(p=>p.src)]);for(const k of [...pdfs.keys()])if(!uses.has(k)&&!sweeping)clearPdf(k); // a copy being made may still be reading one
  cur=d;d.used=Date.now();undo=[];redo=[];zoom=1;els=new Map();$('shelf').hidden=true;$('desk').hidden=false;$('menu').hidden=$('pages').hidden=true;B.classList.remove('bare');$('name').value=d.name;pref.set('open',d.id);
  nowId=d.pages[Math.max(0,Math.min(d.pages.length-1,Math.floor(d.at*d.pages.length)))].id;lay();setTool(Droid||pref.get('sawpen',false)?'pen':'hand');tabs();put(d);poke();warp.snap(d).catch(()=>{});return true;
}
function lay(){ // pages that are still the same keep their pictures
  pickNone();const old=els;els=new Map();$('roll').replaceChildren(...cur.pages.map(p=>{let o=old.get(p.id);if(o?.p!==p||o.k!==p.k){const s=make('div',{className:'sheet'});s.dataset.id=p.id;o={p,s,k:p.k,u:make('canvas'),b:make('canvas'),h:make('canvas',{className:'hi'})};s.append(o.b,o.h)}else ink(o);els.set(p.id,o);return o.s}));
  const i=cur.pages.findIndex(p=>p.id===nowId);show1(i<0?Math.min(now,cur.pages.length-1):i);
}
// the page at i is on the screen; the ones beside it are drawn already, for turning to them
let now=0,nowId,rw=0;
function show1(i){now=i;nowId=cur.pages[i].id;cur.pages.forEach((p,j)=>{const o=els.get(p.id);o.near=Math.abs(j-i)<2;o.s.classList.toggle('on',j===i)});size();for(const o of els.values())if(o.near)render(o);else if(o.drawn)blank(o);
  $('count').textContent=i+1+' of '+cur.pages.length}
function size(){rw=innerWidth;const v=$('view'),r=$('roll'),a=cur.pages[now],w=fit(a)*zoom,h=w*a.h/W,wide=w>v.clientWidth+1,tall=h>v.clientHeight+1;v.classList.toggle('fits',!wide&&!tall);
  const box=[wide?w:v.clientWidth,tall?h:v.clientHeight];r.style.width=box[0]+'px';r.style.height=box[1]+'px';
  for(const o of els.values())if(o.near){const w=fit(o.p)*zoom,h=w*o.p.h/W;Object.assign(o.s.style,{width:w+'px',height:h+'px',left:Math.max(0,(v.clientWidth-w)/2)+'px',top:Math.max(0,(v.clientHeight-h)/2)+'px'});for(const t of o.s.querySelectorAll('.words'))t.style.transform=`scale(${w/W})`}}
const blank=o=>{o.drawn=0;for(const c of [o.u,o.b,o.h])c.width=c.height=0};
async function render(o){ // o.u keeps the bare page, o.b shows it with the ink
  const w=Math.min(Math.round(fit(o.p)*zoom*Math.min(devicePixelRatio||1,2)),2400);if(o.drawn===w)return;o.drawn=w;const c=make('canvas');
  try{await base(cur,o.p,c,w)}catch{return}if(!o.near)return blank(o);if(o.drawn!==w)return;o.u=c;o.h.width=w;o.h.height=c.height;ink(o)}
function ink(o){if(!o.drawn||!o.u.width||live?.o===o&&live.s)return;const g=o.b.getContext('2d'),w=o.u.width;if(o.b.width!==w||o.b.height!==o.u.height){o.b.width=w;o.b.height=o.u.height}else g.setTransform(1,0,0,1,0,0);
  g.drawImage(o.u,0,0);g.setTransform(w/W,0,0,w/W,0,0);paint(g,cur,o.p,()=>ink(o));o.h.getContext('2d').clearRect(0,0,o.h.width,o.h.height)}
// change([[page, {ink, layers, on, tabs}], ...]) is one step that can be undone
function change(list){undo.push(list.map(([p,n])=>({p,n,o:Object.fromEntries(Object.keys(n).map(k=>[k,p[k]]))})));redo=[];for(const [p,n] of list)Object.assign(p,n);after(list.map(q=>q[0]))}
function after(ps){touched(cur);for(const p of ps){const o=els.get(p.id);if(!o)continue;if(o.k!==p.k){o.k=p.k;if(o.near){o.drawn=0;render(o)}}else ink(o)}btns();tabs();save();if(!$('pages').hidden&&side==='text'&&ps.includes(cur.pages[now]))readSoon()}
function step(from,to,k){pickNone();const u=from.pop();if(!u)return;to.push(u);
  if(u.pages){touched(cur);const was=cur.pages;cur.pages=u.pages[k==='o'?0:1];const back=cur.pages.find(p=>!was.includes(p));if(back)nowId=back.id;lay()}else{for(const c of u)Object.assign(c.p,c[k]);after(u.map(c=>c.p));if(!u.some(c=>c.p===cur.pages[now]))go(u[0].p)}
  btns();tabs();save();panel()}
const doUndo=()=>step(undo,redo,'o'),doRedo=()=>step(redo,undo,'n');
function setPages(next){undo.push({pages:[cur.pages,next]});redo=[];cur.pages=next;touched(cur);lay();btns();tabs();save();panel(true)}
function addPage(i){choose('Add a page',false,(k,_,t)=>{let p;if(t){const b=cur.pages[i-1],j=b?.from===t.id?t.pages.findIndex(q=>q.n===b.n&&q.k===b.k&&q.pic===b.pic):-1;[p]=fromTemplate(cur,t,[t.pages[(j+1)%t.pages.length]])}else p=fresh(k);setPages([...cur.pages.slice(0,i),p,...cur.pages.slice(i)]);go(p)})}
const go=p=>{const i=cur.pages.indexOf(p),v=$('view'),was=now;if(i<0)return;if(sel&&sel.o.p!==p)pickNone();show1(i);v.scrollLeft=v.scrollTop=0;cur.at=(i+.5)/cur.pages.length;save();if(was!==i&&!$('pages').hidden)side==='pages'?markNow():panel()};
const markNow=()=>{for(const [i,l] of [...$('pages').querySelectorAll('ol>li')].entries())l.className=i===now?'now':''};
// the keyboard on the screen takes away height: then the page stays as it is, and the words are brought into sight
let rs;addEventListener('resize',()=>{if(!cur)return;clearTimeout(rs);rs=setTimeout(()=>{if(!cur)return;const a=document.activeElement;if(Droid&&rw===innerWidth&&a?.matches('input,textarea,.words')){if(a.matches('.words'))a.scrollIntoView({block:'nearest'});return}refit()},120)});
const refit=()=>{rw=innerWidth;size();redraw()};
const redraw=()=>{for(const o of els.values())if(o.near)render(o)};
$('name').onchange=()=>{const n=$('name').value.trim();if(n&&n!==cur.name){cur.name=n;touched(cur)}$('name').value=cur.name;save()};$('name').onkeydown=e=>e.key==='Enter'&&e.target.blur();
$('back').innerHTML=svg('back');$('more').innerHTML=svg('more');$('mark').innerHTML=svg('tab');$('back').onclick=async()=>{document.activeElement?.blur?.();pickNone();clearTimeout(saveT);saveT=0;clearTimeout(idle);await put(cur);shelf()};

/* ---- bookmark tabs ---- */
function tabs(){$('tabs').replaceChildren(...cur.pages.flatMap(p=>(p.tabs||[]).map(t=>{const b=btn(t.name,()=>go(p));b.style.background=t.c;return b})))}
$('mark').onclick=()=>{const p=cur.pages[now];let c=TABC[(p.tabs?.length??0)%4];const cs=make('div',{className:'cols'},...TABC.map((q,i)=>{const s=make('span');s.style.background=q;return make('button',{type:'button',ariaLabel:['Yellow','Blue','Pink','Green'][i],ariaPressed:q===c,onclick(e){c=q;for(const x of cs.children)x.ariaPressed=x===e.currentTarget}},s)}));
  const old=(p.tabs||[]).map(t=>{const r=make('div',{className:'had'},make('span',{className:'chip',textContent:t.name}),btn('Remove',()=>{shut();change([[p,{tabs:p.tabs.filter(q=>q!==t)}]])}));r.firstChild.style.background=t.c;return r});
  askName('Tab on page '+(now+1),'','Add',v=>change([[p,{tabs:[...p.tabs||[],{name:v,c}]}]]),[cs,...old]);$('newname').placeholder='A word to find it by'};

/* ---- tools ---- */
const TOOLS=[['hand','Read and turn pages'],['pen','Pen'],['hi','Highlighter'],['rub','Eraser'],['type','Type'],['pic','Add a picture'],['move','Move things']];
$('bar').append(...TOOLS.map(([k,n])=>make('button',{id:'t-'+k,title:n,ariaLabel:n,innerHTML:svg(k),onclick(){B.classList.remove('inking');if(k==='pic')Droid?.hasPicture()?picMenu():$('image').click();else if(tool===k&&look[k])opts($('opts').hidden);else setTool(k)}})),make('i'),
  make('button',{id:'undo',title:'Undo',ariaLabel:'Undo',innerHTML:svg('undo'),onclick:doUndo}),make('button',{id:'redo',title:'Redo',ariaLabel:'Redo',innerHTML:svg('redo'),onclick:doRedo}));
const btns=()=>{$('undo').disabled=!undo.length;$('redo').disabled=!redo.length};
function setTool(k){tool=k;pickNone();for(const [q] of TOOLS)if(q!=='pic')$('t-'+q).ariaPressed=q===k;const ds=['pen','hi','rub','move'].includes(k);
  B.classList.toggle('draw',ds&&finger);B.classList.toggle('scroll',!(ds&&finger));B.classList.toggle('type',k==='type');opts(false);btns()}
function opts(on){$('opts').hidden=!on;if(!on)return;const l=look[tool],set=(k,v)=>{l[k]=v;pref.set('look',look);opts(true)},cs=tool==='pen'?PEN:HI,own=!cs.some(q=>q[0]===l.c);
  const any=make('label',{className:'any',title:'Any color'},make('input',{type:'color',id:'anycolor',ariaLabel:'Any color',value:l.c,oninput(e){l.c=e.target.value;pref.set('look',look)},onchange(){opts(true)}}));if(own)any.style.boxShadow='inset 0 0 0 2px var(--fill)';
  const row=(...k)=>make('div',{},...k);
  $('opts').replaceChildren(...(tool==='pen'?[make('div',{className:'nibs'},...NIBS.map(([n,t])=>make('button',{className:'nib',ariaPressed:l.n===n,onclick(){set('n',n)}},trial(l,n),t))),
     ...(edgeOf(l.n)?[make('div',{className:'tilts',role:'group',ariaLabel:'Angle of the tip'},...ANGLES.map(a=>{const i=make('i');i.style.transform=`rotate(${-a}deg)`;return make('button',{className:'c',title:a+'°',ariaLabel:'Angle '+a+' degrees',ariaPressed:inkOf(l).nib[0]===a,onclick(){set('as',{...l.as,[l.n]:a})}},i)}))]:[])]:[]),
   row(...cs.map(([c,n])=>make('button',{className:'c',ariaLabel:n,ariaPressed:l.c===c,onclick(){set('c',c)}},make('span',{style:'background:'+c}))),any),
   row(...(tool==='pen'?[2,3.4,6,11]:[20,30,44]).map((w,i)=>make('button',{className:'w',ariaLabel:['Thin','Medium','Thick','Very thick'][i],ariaPressed:l.w===w,onclick(){set('w',w)}},make('span',{style:`width:${5+i*5}px;height:${5+i*5}px`})))))}

// a little flourish, written with that pen
function trial(l,n){const c=make('canvas',{width:176,height:72}),g=c.getContext('2d'),s={t:'pen',c:'#f0eadd',...inkOf({...l,w:edgeOf(n)?2:Math.min(l.w,3.4)},n),p:[]},e={pointerType:'pen',pressure:.5};g.scale(1.6,1.6);
  for(let i=0;i<=60;i++){const t=i/60,x=12+84*t+8*Math.sin(t*12.6),y=22-14*Math.cos(t*12.6);s.p.push(x,y,nib(n,e,x,y,i?s:null))}stroke(g,s);return c}

/* ---- writing: the pen always writes; fingers write or scroll, two fingers always move the page ---- */
let live=null,penAt=0,quiet;
const pos=(o,e)=>{const r=o.s.getBoundingClientRect(),k=W/r.width;return[(e.clientX-r.left)*k,(e.clientY-r.top)*k]};
// how wide the line is at this point, for the nib in use
function nib(n,e,x,y,s){const pr=e.pointerType==='pen'?Math.max(.05,e.pressure):null,p=s?.p,k=p?.length;if(n==='quill'){const v=pr===null?1:.5+pr;return k?p[k-1]*.7+v*.3:v*.8}if(edgeOf(n))return 1;if(!k)return n==='ball'?1:n==='fount'?.6:n==='copper'?.3:.35;
  const dx=x-p[k-3],dy=y-p[k-2],was=p[k-1];if(n==='ball')return pr===null?1:was*.6+(.75+.5*pr)*.4;
  if(n==='copper'){const down=Math.max(0,dy/(Math.hypot(dx,dy)||1));return was*.7+(.28+down*down*(pr===null?1.9:.5+2.8*pr))*.3} // fine upwards, swelling downwards
  if(n==='fount'){const a=Math.abs(Math.sin(Math.atan2(dy,dx)+.75));return was*.72+(.3+1.25*a)*(pr===null?1:.6+.8*pr)*.28}
  const v=Math.hypot(dx,dy);return was*.75+(pr===null?Math.max(.3,2-v/16):.15+2.6*pr*pr+.3*pr)*.25}
$('roll').addEventListener('pointerdown',e=>{
  const s=e.target.closest('.sheet');if(!s||e.button>0&&e.button!==5&&!(e.pointerType==='pen'&&e.button===2))return;const o=els.get(s.dataset.id);
  if(!$('opts').hidden)opts(false);$('menu').hidden=true;
  if(e.pointerType==='pen'){penAt=Date.now();if(!pref.get('sawpen',false))pref.set('sawpen',true);if(tool==='hand')setTool('pen')}
  let t=tool;if(e.pointerType==='pen'&&(e.button===5||e.button===2||e.buttons&34))t='rub';
  if(e.target.closest('.act'))return;
  if(t==='type'){if(!e.target.closest('.words'))o.tap=[e.clientX,e.clientY];return}
  if(t==='hand'||live)return;
  if(e.pointerType==='touch'&&(!finger||Date.now()-penAt<600)){if(!finger&&!penAt&&!pref.get('hinted',false)){pref.set('hinted',true);toast('Only the pen writes. To write with a finger too, look under the three dots.')}return}
  if(e.pointerType==='mouse')e.preventDefault();document.activeElement?.blur?.();
  try{s.setPointerCapture(e.pointerId)}catch{}
  const [x,y]=pos(o,e);live={o,id:e.pointerId,t,kind:e.pointerType};clearTimeout(quiet);
  if(t==='move'){live.from=[x,y];if(sel&&sel.o===o&&e.target.closest('.sel')){live.grab=e.target.closest('.grow')?'grow':'drag';live.was=o.p.ink;live.box=around(sel.ss);live.ss=sel.ss}else{pickNone();live.path=[x,y];live.g=o.h.getContext('2d');live.g.setTransform(o.h.width/W,0,0,o.h.width/W,0,0)}return}
  const l=onLayer(o.p);if(l.off){o.p.layers=layersOf(o.p).map(q=>q===l?{...q,off:false}:q);ink(o)}live.l=l.id;
  if(t==='rub'){live.was=o.p.ink;rub(x,y)}
  else{const k=look[t];live.s={t,id:uid(),l:l.id,c:k.c,...(t==='pen'?inkOf(k):{w:k.w}),p:[x,y,t==='hi'?1:nib(k.n,e,x,y)]};live.n=k.n;if(t==='pen'){live.s.at=Date.now();live.s.d=[0];live.t0=e.timeStamp}const c=t==='hi'?o.h:o.b;live.g=c.getContext('2d');live.g.setTransform(c.width/W,0,0,c.width/W,0,0);if(t==='pen')seg(live.g,live.s,0)}
});
const rub=(x,y)=>{const o=live.o,R=16,first=layersOf(o.p)[0].id,left=o.p.ink.filter(s=>{if(!s.p||(s.l??first)!==live.l)return true;const r=R+s.w/2,p=s.p;for(let i=0;i<p.length;i+=3){const a=p[i],b=p[i+1],c=p[i+3]??a,d=p[i+4]??b,l=(c-a)**2+(d-b)**2,t=l?Math.max(0,Math.min(1,((x-a)*(c-a)+(y-b)*(d-b))/l)):0;if((a+t*(c-a)-x)**2+(b+t*(d-b)-y)**2<r*r)return false}return true});if(left.length<o.p.ink.length){o.p.ink=left;ink(o)}};
$('roll').addEventListener('pointermove',e=>{
  if(e.pointerType==='pen')penAt=Date.now(); // also when it only hovers: a hand may be resting
  if(!live||e.pointerId!==live.id)return;B.classList.add('inking');if(e.pointerType==='pen')penAt=Date.now();
  if(live.t==='move')return moving(e);
  const list=e.getCoalescedEvents?.()??[];for(const c of list.length?list:[e]){const [x,y]=pos(live.o,c);if(live.t==='rub'){rub(x,y);continue}
    const s=live.s,n=s.p.length;if((x-s.p[n-3])**2+(y-s.p[n-2])**2<3)continue;s.p.push(Math.round(x*10)/10,Math.round(y*10)/10,s.t==='hi'?1:Math.round(nib(live.n,c,x,y,s)*100)/100);if(s.d)s.d.push(Math.max(s.d.at(-1),Math.round((c.timeStamp||e.timeStamp)-live.t0)));
    if(s.t==='pen')seg(live.g,s,n);else{const g=live.g;g.lineWidth=s.w;g.strokeStyle=s.c;g.lineCap='round';g.beginPath();g.moveTo(s.p[n-3],s.p[n-2]);g.lineTo(x,y);g.stroke()}}
});
function rest(){clearTimeout(quiet);quiet=setTimeout(()=>B.classList.remove('inking'),1600)}
function finish(keep){const l=live;live=null;if(!l)return;const p=l.o.p;if(l.t==='move'){clearTimeout(quiet);B.classList.remove('inking');return dropped(l,keep)}rest();
  if(l.t==='rub'){const n=p.ink;p.ink=l.was;if(!keep)return ink(l.o);if(n!==l.was)change([[p,{ink:n}]]);return}
  if(!keep)return ink(l.o);
  if(l.t==='hi'){const q=l.s.p,xs=q.filter((_,i)=>i%3===0),ys=q.filter((_,i)=>i%3===1),dx=Math.max(...xs)-Math.min(...xs),dy=Math.max(...ys)-Math.min(...ys);
    if(dx>60&&dy<dx*.22&&dy<40){const y=ys.reduce((a,b)=>a+b)/ys.length;l.s.p=[Math.min(...xs),y,1,Math.max(...xs),y,1]}} // a nearly level stroke becomes straight
  change([[p,{ink:[...p.ink,l.s]}]])}
$('roll').addEventListener('pointerup',e=>{
  if(live&&e.pointerId===live.id){if(live.kind==='pen')penAt=Date.now();live.end=e;return finish(true)}
  const s=e.target.closest?.('.sheet'),o=s&&els.get(s.dataset.id);if(!o?.tap)return;const [a,b]=o.tap;o.tap=null;if(Math.hypot(e.clientX-a,e.clientY-b)>9||tool!=='type')return;
  if(document.activeElement?.classList.contains('words'))return document.activeElement.blur();
  const [x,y]=pos(o,e),hit=[...ordered(o.p)].reverse().find(q=>{if(q.t!=='txt')return false;const c=bounds(q);return x>c[0]-10&&x<c[2]+10&&y>c[1]-8&&y<c[3]+8});
  write(o,hit??{t:'txt',id:uid(),l:onLayer(o.p).id,x:Math.min(x,W-140),y:y-20,z:28,c:look.pen.c,v:''},!hit)
});
$('roll').addEventListener('pointercancel',e=>{if(live&&e.pointerId===live.id)finish(live.kind==='pen'&&live.t!=='move')});

/* ---- the mover: loop around things or tap one, then drag it, grow it by its corner, copy it or remove it ---- */
let sel=null;
function pickNone(){sel?.el.remove();sel=null}
function choosePick(o,ss){pickNone();if(!ss.length)return;const el=make('div',{className:'sel'},make('span',{className:'grow'}),make('div',{className:'act'},btn('Copy',()=>{const {o,ss}=sel,n=ss.map(s=>({...shift(s,34,34),id:uid()}));change([[o.p,{ink:[...o.p.ink,...n]}]]);choosePick(o,n)}),...(cur.pages.length>1?[btn('Other page',()=>otherPage(sel))]:[]),btn('Remove',()=>{const {o,ss}=sel;pickNone();change([[o.p,{ink:o.p.ink.filter(s=>!ss.includes(s))}]])})));sel={o,ss,el};o.s.append(el);frame()}
function otherPage({o,ss}){const n=cur.pages.length;askName('Move to page','','Move',v=>{const i=+v-1,p=cur.pages[i];if(!p)return toast('There are pages 1 to '+n+'.');if(p===o.p)return;const L=onLayer(p).id,[,b,,d]=around(ss),dy=Math.min(0,Math.max(-b,p.h-d)),moved=ss.map(s=>({...shift(s,0,dy),l:L}));
  change([[o.p,{ink:o.p.ink.filter(s=>!ss.includes(s))}],[p,{ink:[...p.ink,...moved]}]]);go(p);choosePick(els.get(p.id),moved)});Object.assign($('newname'),{placeholder:'1 to '+n,inputMode:'numeric'})}
function frame(){const [a,b,c,d]=around(sel.ss),h=sel.o.p.h,m=8;Object.assign(sel.el.style,{left:(a-m)/10+'%',top:(b-m)/h*100+'%',width:(c-a+2*m)/10+'%',height:(d-b+2*m)/h*100+'%'});sel.el.classList.toggle('low',b<90);sel.el.classList.toggle('far',a>700)}
let tick=0;
function moving(e){const l=live,[x,y]=pos(l.o,e);
  if(l.path){const n=l.path.length,g=l.g;g.strokeStyle='#a97f33';g.lineWidth=2.5;g.setLineDash([]);g.beginPath();g.moveTo(l.path[n-2],l.path[n-1]);g.lineTo(x,y);g.stroke();l.path.push(x,y);return}
  const [a,b,c,d]=l.box;let f;if(l.grab==='drag')f=s=>shift(s,x-l.from[0],y-l.from[1]);else{const k=Math.max(.1,Math.hypot(x-a,y-b)/Math.hypot(c-a,d-b));f=s=>shift(s,0,0,k,a,b)}
  l.moved=true;sel.ss=l.ss.map(f);const m=new Map(l.ss.map((s,i)=>[s,sel.ss[i]]));l.o.p.ink=l.was.map(s=>m.get(s)??s);frame();cancelAnimationFrame(tick);tick=requestAnimationFrame(()=>ink(l.o))}
function dropped(l,keep){const o=l.o,p=o.p;
  if(l.path){o.h.getContext('2d').clearRect(0,0,W,p.h);if(!keep)return;const q=l.path;let xs=q.filter((_,i)=>!(i%2)),ys=q.filter((_,i)=>i%2);const all=ordered(p);
    if(Math.max(...xs)-Math.min(...xs)<14&&Math.max(...ys)-Math.min(...ys)<14){const [x,y]=l.from,hit=all.reverse().find(s=>{const b=bounds(s);if(x<b[0]-8||x>b[2]+8||y<b[1]-8||y>b[3]+8)return false;if(!s.p)return true;for(let i=0;i<s.p.length;i+=3){const c=s.p[i+3]??s.p[i],d=s.p[i+4]??s.p[i+1],L=(c-s.p[i])**2+(d-s.p[i+1])**2,t=L?Math.max(0,Math.min(1,((x-s.p[i])*(c-s.p[i])+(y-s.p[i+1])*(d-s.p[i+1]))/L)):0;if(Math.hypot(s.p[i]+t*(c-s.p[i])-x,s.p[i+1]+t*(d-s.p[i+1])-y)<14+s.w/2)return true}return false});return choosePick(o,hit?[hit]:[])}
    const inside=(x,y)=>{let r=false;for(let i=0,j=xs.length-1;i<xs.length;j=i++)if(ys[i]>y!==ys[j]>y&&x<(xs[j]-xs[i])*(y-ys[i])/(ys[j]-ys[i])+xs[i])r=!r;return r};
    return choosePick(o,all.filter(s=>{const b=bounds(s);if(!s.p)return inside((b[0]+b[2])/2,(b[1]+b[3])/2);let k=0,n=0;for(let i=0;i<s.p.length;i+=3){n++;if(inside(s.p[i],s.p[i+1]))k++}return k>n/2}))}
  const next=p.ink,ss=sel?.ss;p.ink=l.was;if(!keep){if(sel){sel.ss=l.ss;frame()}return ink(o)}if(!l.moved)return;
  change([[p,{ink:next}]])}

/* pictures on the page */
async function addPic(f){const d=cur,o=els.get(d.pages[now].id),q=await takePic(d,f);if(!q||cur!==d)return;const k=Math.min(1,560/q.w,620/q.h),w=q.w*k,h=q.h*k,r=o.s.getBoundingClientRect(),y=(innerHeight/2-r.top)*W/r.width-h/2,s={t:'img',id:uid(),l:onLayer(o.p).id,pic:q.id,x:(W-w)/2,y:Math.max(20,Math.min(o.p.h-h-20,y)),w,h};
  setTool('move');change([[o.p,{ink:[...o.p.ink,s]}]]);choosePick(o,[s])}
function picMenu(){dialog('Add a picture',make('div',{className:'list'},btn('Choose a picture',()=>{shut();$('image').click()}),btn('Paste the one you copied',async()=>{shut();const b=Droid.picture();if(!b)return toast('That picture couldn’t be read.');addPic(await(await fetch(b)).blob())})),make('div',{className:'row'},btn('Cancel',shut)))}
$('image').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)addPic(f)};

/* two fingers: move and zoom. A pen must not scroll the page. */
let pinch=null;const mid=t=>[(t[0].clientX+t[1].clientX)/2,(t[0].clientY+t[1].clientY)/2],far=t=>Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY);
$('view').addEventListener('touchstart',e=>{
  if(live&&live.kind!=='touch'||Date.now()-penAt<600||live?.grab&&e.touches.length===1){if(e.cancelable&&tool!=='hand'&&tool!=='type'&&!e.target.closest('.act'))e.preventDefault();return}
  if(e.touches.length===2){if(live?.kind==='touch')finish(false);if(e.cancelable)e.preventDefault();const [x,y]=mid(e.touches),r=els.get(nowId).s.getBoundingClientRect();pinch={x,y,x0:x,y0:y,d:far(e.touches),z:zoom,fx:(x-r.left)/r.width,fy:(y-r.top)/r.height}}
},{passive:false});
$('view').addEventListener('touchmove',e=>{if(!pinch||e.touches.length!==2)return;if(e.cancelable)e.preventDefault();const [x,y]=mid(e.touches);let z=pinch.z*far(e.touches)/pinch.d;if(Math.abs(z/pinch.z-1)<.06)z=pinch.z;pinch.x=x;pinch.y=y;zoomAt(z,pinch.fx,pinch.fy,x,y)},{passive:false});
$('view').addEventListener('touchend',e=>{if(pinch&&e.touches.length<2){const q=pinch,dx=q.x-q.x0;pinch=null;if(zoom<1.08)zoomAt(1,.5,.5,innerWidth/2,innerHeight/2);redraw();
  if(q.z===1&&zoom===1&&Math.abs(dx)>70&&Math.abs(dx)>1.3*Math.abs(q.y-q.y0))turnPage(dx<0?1:-1,true)}}); // two fingers turn the page as well, for when one finger writes
function zoomAt(z,fx,fy,x,y){zoom=Math.max(1,Math.min(6,z));size();const v=$('view'),r=els.get(nowId).s.getBoundingClientRect();v.scrollLeft+=r.left+fx*r.width-x;v.scrollTop+=r.top+fy*r.height-y}
let wz;$('view').addEventListener('wheel',e=>{if(!e.ctrlKey)return wheelTurn(e);e.preventDefault();const r=els.get(nowId).s.getBoundingClientRect();zoomAt(zoom*Math.exp(-e.deltaY*.003),(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height,e.clientX,e.clientY);clearTimeout(wz);wz=setTimeout(redraw,150)},{passive:false});

// the mouse wheel moves a page that's zoomed in; where it can't go on, it turns the page
let wheelAt=0;
function wheelTurn(e){const v=$('view'),d=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY,t=Date.now(),more=d>0?v.scrollTop<v.scrollHeight-v.clientHeight-1:v.scrollTop>1;if(more){wheelAt=t;return}
  if(t-wheelAt<350)return;if(live||editing||Math.abs(d)<8)return;wheelAt=t;turnPage(d>0?1:-1)}

/* ---- a finger swipes sideways to turn the page. Zoomed in, it moves the page first and turns at its edge ---- */
let swipe=null,turning=false;
const still=matchMedia('(prefers-reduced-motion:reduce)');
const GAP=24;
// what a swipe past the last or the first page adds: paper like that page, or the template's next page
const empty=p=>!p.ink.length&&!p.tabs?.length&&(p.k in PAPERS||!!p.from);
async function another(dir){const q=cur.pages[now],t=q.from&&(await all()).find(d=>d.id===q.from&&d.template);if(t){const j=t.pages.findIndex(x=>x.n===q.n&&x.k===q.k&&x.pic===q.pic),n=t.pages.length;if(j>=0)return fromTemplate(cur,t,[t.pages[(j+dir+n)%n]])[0]}
  const k=q.k in PAPERS?q.k:pref.get('paper','ruled');return{...fresh(k in PAPERS?k:'ruled'),h:q.k==='pic'?H:q.h}}
// puts the next page beside this one, exactly where it will come to rest
function beside(w,dir){
  if(w.dir===dir)return;unbeside(w);w.dir=dir;const p=cur.pages[now+dir],v=$('view');let s;
  if(p){w.p=p;s=els.get(p.id).s}else{if(!w.touch||empty(cur.pages[now]))return;const q=cur.pages[now];w.add=true;s=els.get(q.id).s.cloneNode();s.classList.remove('on');s.classList.add('new');s.append(make('span',{textContent:'New page'}));$('roll').append(s)}
  w.s=s;s.classList.add('by');s.style.transform=`translate(${dir*(v.clientWidth+GAP)+v.scrollLeft}px,${v.scrollTop}px)`}
const unbeside=w=>{if(w.s){w.s.style.transform='';w.s.classList.remove('by');if(w.add)w.s.remove()}w.s=w.p=null;w.add=false;w.dir=0};
const slide=(x,ms)=>{const r=$('roll');r.style.transition=ms?`transform ${ms}ms cubic-bezier(.2,.7,.3,1)`:'';r.style.transform=x?`translateX(${x}px)`:''};
function endSwipe(w,turn){
  swipe=null;if(!w.on)return;const v=$('view'),yes=turn&&(w.p||w.add),ms=still.matches?0:yes?230:180;turning=true;slide(yes?-w.dir*(v.clientWidth+GAP):0,ms||1);if(turn&&w.touch&&!yes)toast('This new page is still empty.');
  const d=cur,done=async()=>{const p=yes&&w.p,add=yes&&w.add,dir=w.dir;let q;try{q=add&&cur===d&&await another(dir)}catch(e){console.warn(e)}
    turning=false;slide(0,0);unbeside(w);v.classList.remove('turning');if(cur!==d)return;if(p&&d.pages.includes(p))go(p);else if(q){const i=dir>0?d.pages.length:0;setPages([...d.pages.slice(0,i),q,...d.pages.slice(i)]);go(q)}};setTimeout(done,ms+20)}
function turnPage(dir,touch){if(swipe||turning||!cur||!cur.pages[now+dir]&&!touch)return;pickNone();const w={on:true,dir:0,touch};$('view').classList.add('turning');beside(w,dir);slide(0,0);$('roll').offsetWidth;endSwipe(w,true)}
$('view').addEventListener('touchstart',e=>{
  if(swipe){if(e.touches.length>1)endSwipe(swipe,false);return}const t=e.touches[0],v=$('view');
  if(turning||e.touches.length>1||live||pinch||Date.now()-penAt<600||e.target.closest('.act,.sel,.words'))return;
  swipe={touch:true,x:t.clientX,y:t.clientY,t:Date.now(),dx:0,dir:0,left:v.scrollLeft<=1,right:v.scrollLeft>=v.scrollWidth-v.clientWidth-1}},{passive:true});
$('view').addEventListener('touchmove',e=>{const w=swipe;if(!w)return;const t=e.touches[0],dx=t.clientX-w.x,dy=t.clientY-w.y;
  if(live||e.touches.length>1||Date.now()-penAt<600)return endSwipe(w,false); // the pen came down: this was a hand
  if(!w.on){if(Math.abs(dx)<6&&Math.abs(dy)<6)return;if(!e.cancelable||Math.abs(dx)<Math.abs(dy)*1.3||!(dx<0?w.right:w.left)){swipe=null;return}w.on=true;w.off=dx;pickNone();$('view').classList.add('turning')}
  e.preventDefault();w.dx=dx-w.off;beside(w,w.dx<0?1:-1);slide(w.s?w.dx:w.dx*.25,0)},{passive:false});
$('view').addEventListener('touchend',()=>{const w=swipe;if(!w)return;const far=Math.abs(w.dx)>Math.min(160,$('view').clientWidth*.22),flick=w.on&&Math.abs(w.dx+w.off)>40&&Date.now()-w.t<350;endSwipe(w,far||flick&&!w.add)});
$('view').addEventListener('touchcancel',()=>swipe&&endSwipe(swipe,false));

/* ---- typed words ---- */
function write(o,s,fresh){
  editing=s;ink(o);const e=make('div',{className:'words',textContent:s.v,contentEditable:'true',ariaLabel:'Typed words',spellcheck:false});
  e.style.cssText=`left:${s.x/10}%;top:${s.y/o.p.h*100}%;font-size:${s.z}px;color:${s.c};max-width:${W-s.x-20}px;width:max-content;min-width:60px;min-height:${s.z*1.3}px;transform:scale(${o.s.clientWidth/W})`;
  e.onblur=()=>{const v=e.innerText.replace(/\n$/,'').trimEnd();e.onblur=null;e.remove();editing=null;if(v===s.v||fresh&&!v)return ink(o);const n={...s,v};change([[o.p,{ink:fresh?[...o.p.ink,n]:v?o.p.ink.map(q=>q===s?n:q):o.p.ink.filter(q=>q!==s)}]])};
  e.addEventListener('paste',q=>{if(q.clipboardData.files.length)return;q.preventDefault();document.execCommand('insertText',false,q.clipboardData.getData('text/plain'))});
  e.onkeydown=q=>{q.stopPropagation();if(q.key==='Escape')e.blur()};o.s.append(e);e.focus()}

/* ---- layers ---- */
function layersPanel(){side='layers';$('pages').hidden=false;const p=cur.pages[now],ls=layersOf(p),act=onLayer(p),set=n=>{pickNone();change([[p,n]]);layersPanel()};
  const swap=(i,j)=>{const n=[...ls];[n[i],n[j]]=[n[j],n[i]];set({layers:n})},mine=l=>p.ink.filter(s=>(s.l??ls[0].id)===l.id);
  $('pages').replaceChildren(make('header',{},make('span',{textContent:'Layers on page '+(now+1)}),btn('Done',()=>$('pages').hidden=true)),
   make('ol',{className:'layers'},...ls.map((l,i)=>{const n=mine(l).length,b=make('button',{className:'pick',ariaPressed:l===act,onclick(){p.on=l.id;save();layersPanel()}},l.name,make('small',{textContent:l===act?'Drawing here':l.off?'Hidden':n?n+(n===1?' thing':' things'):'Empty'}));
     const r=[btn(l.off?'Show':'Hide',()=>set({layers:ls.map(q=>q===l?{...q,off:!q.off}:q)})),btn('Rename',()=>askName('Rename the layer',l.name,'Rename',v=>set({layers:ls.map(q=>q===l?{...q,name:v}:q)})))];
     if(i<ls.length-1)r.push(btn('Up',()=>swap(i,i+1)));if(i)r.push(btn('Down',()=>swap(i,i-1)));if(ls.length>1)r.push(btn('Remove',()=>{const rest=ls.filter(q=>q!==l),first=ls[0].id;set({layers:rest,on:l===act?rest.at(-1).id:p.on,ink:p.ink.map(s=>s.l?s:{...s,l:first}).filter(s=>s.l!==l.id)});toast('Layer removed.','Undo',doUndo)}));
     return make('li',{},b,...(l===act||l.off?[make('div',{className:'acts'},...r)]:[]))}).reverse()),
   btn('Add a layer',()=>{const id=uid(),first=ls[0].id;set({layers:[...ls,{id,name:'Layer '+(ls.length+1)}],on:id,ink:p.ink.map(s=>s.l?s:{...s,l:first})})},'edge'))}

/* ---- handwriting as text (read.js). The strokes stay as they are; the words are kept with the page ---- */
const panel=pages=>{if(!$('pages').hidden)pages||side==='pages'?pagesPanel():side==='text'?textPanel():layersPanel()};
let reader=null,readT,reads=Promise.resolve(),readTurn=0;
const readSoon=()=>{clearTimeout(readT);readT=setTimeout(()=>{if(cur&&!live&&!$('pages').hidden&&side==='text'&&!$('pages').contains(document.activeElement))textPanel();else if(live)readSoon()},1500)};
// one page after another; true if its words are up to date now
const readPage=(d,p,again)=>reads=reads.catch(()=>{}).then(async()=>{for(let i=0;i<3&&(again||Read.stale(p));i++){const text=await Read.page(p,reader.how,again);again=false;if(!Merge.eq(text,p.text||[])){p.text=text;touched(d);if(cur===d)save();else await put(d)}}});
const written=p=>(p.text||[]).map(l=>l.v).filter(Boolean).join('\n');
async function copyText(t){if(!t)return toast('There are no words to copy.');try{await navigator.clipboard.writeText(t)}catch{const a=make('textarea',{value:t});a.style.cssText='position:fixed;opacity:0';B.append(a);a.select();const ok=document.execCommand('copy');a.remove();if(!ok)return toast('That couldn’t be copied.')}toast('Copied.')}
async function readAll(){const d=cur,ps=[...d.pages];try{for(const [i,p] of ps.entries()){if(cur!==d)return;toast(`Reading page ${i+1} of ${ps.length}…`);await readPage(d,p)}if(cur!==d)return;panel();toast('Every page has been read.','Copy all',()=>copyText(ps.map(written).filter(Boolean).join('\n\n')))}catch(e){console.warn('read:',e);toast('The handwriting couldn’t be read. Your writing is safe.')}}
async function getReader(b,note){b.disabled=true;const base='Downloading…';note.textContent=base;
  const t=setInterval(async()=>{const s=await Read.state().catch(()=>({}));if(s.got)note.textContent=base+' '+Math.min(99,Math.floor(100*s.got/s.size))+'%'},1000);
  try{await Read.get();reader=null;clearInterval(t);if(cur&&!$('pages').hidden&&side==='text')textPanel()}catch(e){clearInterval(t);b.disabled=false;note.textContent=/^The download/.test(e.message)?e.message:'The download didn’t work. Is this device on the internet?'}}
async function textPanel(again){
  const d=cur,p=d.pages[now],turn=++readTurn,mine=()=>turn===readTurn&&cur===d&&!$('pages').hidden&&side==='text';side='text';$('pages').hidden=false;
  const show=(note,...k)=>$('pages').replaceChildren(make('header',{},make('span',{textContent:'Text on page '+(d.pages.indexOf(p)+1)}),btn('Done',()=>{$('pages').hidden=true})),...(note?[typeof note==='string'?make('p',{className:'note',textContent:note}):note]:[]),...k);
  const list=()=>make('div',{className:'read'},...(p.text||[]).map((l,i)=>{const e=make('textarea',{rows:1,value:l.v,ariaLabel:'Line '+(i+1),placeholder:'Couldn’t be read',spellcheck:false,onchange(){const v=e.value.replace(/\s+/g,' ').trim();p.text=p.text.map(q=>q.k===l.k?{...q,v}:q);touched(d);save()}});return e}));
  if(!reader||reader.state!=='ready'){show('One moment…');try{reader=await Read.state()}catch(e){console.warn('read:',e);reader={state:'none'}}if(!mine())return}
  if(reader.state==='none')return show('This device has no way to read handwriting.');
  if(reader.state==='get'){const note=make('p',{className:'note',role:'status'}),b=btn('Download',()=>getReader(b,note),'edge');return show(`To read handwriting, Tempest first has to download a reader${reader.size?' of about '+Math.round(reader.size/1e6)+' MB':''}, once. Your writing is then read on this device and isn’t sent anywhere.`+({model:' It reads English.',mlkit:' It’s Google’s ML Kit: it does tell Google how it’s used, such as the kind of device, its speed and errors, but not what you write.'}[reader.how]||''),b,note)}
  const old=Read.stale(p)||again===true;if(old){show('Reading…',list());try{await readPage(d,p,again===true)}catch(e){console.warn('read:',e);if(mine())show('The handwriting couldn’t be read just now. Your writing is safe.',btn('Try again',()=>textPanel(),'edge'));return}if(!mine())return}
  if(!p.text?.length)return show('There’s no handwriting on this page.',btn('Read every page',readAll,'edge'));
  show('Your handwriting stays as it is. If a word is wrong, you can put it right here.',list(),make('div',{className:'acts'},btn('Copy',()=>copyText(written(p)),'edge'),btn('Read again',()=>textPanel(true)),btn('Read every page',readAll)));
  for(const e of $('pages').querySelectorAll('textarea')){e.style.height='auto';e.style.height=e.scrollHeight+2+'px'}}

/* ---- the seal, settings, pages ---- */
$('moon').onclick=()=>{const b=B.classList.toggle('bare');B.classList.remove('inking');refit();$('moon').ariaPressed=b;$('moon').ariaLabel=b?'Show the tools':'Hide the tools'};
$('more').onclick=()=>{const on=$('menu').hidden;$('pages').hidden=true;$('menu').hidden=!on;$('more').ariaExpanded=on;if(on)menu()};
function menu(){const row=(n,v,f)=>make('button',{onclick(){f();if(!$('menu').hidden)menu()}},n,make('em',{textContent:v}));
  $('menu').replaceChildren(row('Dark pages',night?'On':'Off',()=>{night=!night;pref.set('night',night);B.classList.toggle('night',night)}),row('Write with',finger?'Pen or finger':'Pen only',()=>{finger=!finger;pref.set('fingers',finger);setTool(tool)}),...(cur.pages[now].k in PAPERS?[row('Paper',PAPERS[cur.pages[now].k],paperPick)]:[]),
   row('Layers',layersOf(cur.pages[now]).length>1?layersOf(cur.pages[now]).length+' on this page':'',()=>{$('menu').hidden=true;layersPanel()}),
   row('Handwriting as text','',()=>{$('menu').hidden=true;textPanel()}),
   row('Page size',zoom===1?'Whole page':Math.round(zoom*100)+'%',()=>{zoomAt([1,1.5,2,3].find(q=>q>zoom+.01)??1,.5,.5,innerWidth/2,innerHeight/2);redraw()}),
   row('Add a page after this one','',()=>{$('menu').hidden=true;addPage(now+1)}),
   row('Time warp','',()=>{$('menu').hidden=true;warpMenu(cur)}),
   row('Full screen','',()=>{$('menu').hidden=true;if(Droid)Droid.full(full=!full);else(document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(()=>{})}),
   ...outs(cur).map(([t,f])=>row(t,'',()=>{$('menu').hidden=true;f()})))}
let full=false;
// swap dots, lines or grid for something else, on this page or all of them
function paperPick(){$('menu').hidden=true;const p=cur.pages[now];let k=p.k;const ks=make('div',{id:'kinds'},...Object.entries(PAPERS).map(([q,name])=>{const c=make('canvas',{width:200,height:240}),g=c.getContext('2d');g.scale(.42,.42);paper(g,q);const b=make('button',{type:'button',ariaPressed:q===k,onclick(){k=q;for(const x of ks.children)x.ariaPressed=x===b}},c,name);return b}));
  const own=cur.pages.filter(q=>q.k in PAPERS),set=ps=>{shut();change(ps.map(q=>[q,{k}]))};dialog('Paper',ks,make('div',{className:'row'},btn('Cancel',shut),...(own.length>1?[btn('All pages',()=>set(own),'edge')]:[]),btn(own.length>1?'This page':'Use this',()=>set([p]),'fill')))}
B.classList.toggle('night',night);
$('count').onclick=()=>{$('menu').hidden=true;const on=$('pages').hidden||side!=='pages';$('pages').hidden=!on;if(on)pagesPanel()};
const peek=new IntersectionObserver(es=>{for(const e of es)if(e.isIntersecting){peek.unobserve(e.target);thumb(cur,e.target.page,e.target,224).catch(()=>{})}},{root:$('pages')});
function pagesPanel(){side='pages';peek.disconnect();const ps=cur.pages;$('pages').replaceChildren(make('header',{},make('span',{textContent:'Pages'}),make('button',{textContent:'Done',onclick(){$('pages').hidden=true}})),make('ol',{},...ps.map((p,i)=>{const c=make('canvas',{width:112,height:Math.round(112*p.h/W)});c.page=p;peek.observe(c);
  const d=make('div',{},make('p',{textContent:'Page '+(i+1)}),...(p.tabs||[]).map(t=>{const e=make('span',{className:'chip',textContent:t.name});e.style.background=t.c;return e}),make('button',{textContent:'Add one after',onclick(){addPage(i+1)}}));if(ps.length>1)d.append(make('button',{textContent:'Remove',onclick(){setPages(cur.pages.filter(q=>q!==p));toast('Page removed.','Undo',doUndo)}}));
  return make('li',{className:i===now?'now':''},make('button',{className:'go',ariaLabel:'Go to page '+(i+1),onclick(){go(p);if(innerWidth<900)$('pages').hidden=true}},c),d)})))}
addEventListener('keydown',e=>{if(e.key==='Escape'){if($('ask').hidden&&shelfLib.back())return;$('ask').hidden=$('menu').hidden=$('pages').hidden=true;opts(false)}if(!cur||e.target.closest?.('input,textarea,.words'))return;const k=e.key.toLowerCase();if(['arrowright','arrowleft','pagedown','pageup'].includes(k)&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&$('ask').hidden){e.preventDefault();return turnPage(k==='arrowright'||k==='pagedown'?1:-1)}if((e.ctrlKey||e.metaKey)&&k==='z'){e.preventDefault();e.shiftKey?doRedo():doUndo()}else if((e.ctrlKey||e.metaKey)&&k==='y'){e.preventDefault();doRedo()}});

/* ---- syncing with a home server: every device keeps everything, and the changes are joined ---- */
// On the server a notebook is tempest/<id>/book (its name, folder and list of pages), page/<page> (the ink of
// each) and the PDFs and pictures as they are. base/ on this device remembers what the two last agreed on.
const updates=Updates({version:VERSION,wanted:()=>pref.get('news',true),toast,changed(){$('newer').hidden=!updates.ready;$('newer').textContent='Update to Tempest '+updates.ready},async save(){document.activeElement?.blur?.();pickNone();clearTimeout(saveT);saveT=0;if(cur&&!await put(cur))throw Error('full');pref.now()}});$('newer').onclick=()=>updates.now();
const newsWord=()=>{$('news').textContent='Look for new versions on GitHub: '+(pref.get('news',true)?'on':'off')};$('news').onclick=()=>{pref.set('news',!pref.get('news',true));newsWord()};
const Sy={s:null,state:'',at:0,seen:new Map(),line:Promise.resolve()};
const LOCAL=['at','used','cover','copied','pushed','changed_'],enc=v=>new TextEncoder().encode(JSON.stringify(v)),dec=b=>JSON.parse(new TextDecoder().decode(b));
const haves=d=>[...(d.file?['files/original.pdf']:[]),...Object.keys(d.files||{}).map(k=>`files/${k}.pdf`),...Object.entries(d.pics||{}).map(([k,v])=>`pics/${k}.${v instanceof Kept?v.path.split('.').pop():ext(v)}`)].sort();
const shared=d=>{const {file,files,pics,pages,...o}=d;for(const k of LOCAL)delete o[k];const h=haves(d);if(h.length)o.have=h;o.pages=pages.map(({ink,on,...p})=>p);return JSON.parse(JSON.stringify(o))};
const era=()=>pref.get('sync',{}).era||'',mark=d=>era()+':'+(d.changed||0),unsent=d=>d.pushed!==mark(d);
// what the server and this device last agreed on: {rev, t: fingerprints of the ink} or {rev, book}
async function baseOf(id,k){const p=`${id}/base/${k}`;if(!Sy.seen.has(p))Sy.seen.set(p,await Keep.read(p+'.json'));const b=Sy.seen.get(p);return b&&b.era===era()?b:{rev:0}}
async function agree(id,k,v){v.era=era();await Keep.text(`${id}/base/${k}.json`,JSON.stringify(v));Sy.seen.set(`${id}/base/${k}`,v)}
const busy=()=>live||editing,free=async()=>{while(busy())await new Promise(r=>setTimeout(r,120))};
// checked before it's used, like a file from anywhere else
const okId=v=>typeof v==='string'&&/^[A-Za-z0-9-]{1,40}$/.test(v),okBook=b=>b&&typeof b.name==='string'&&Array.isArray(b.pages)&&b.pages.length>0&&b.pages.every(p=>okId(p.id)&&p.h>0)&&(b.have||[]).every(h=>/^(files|pics)\/[A-Za-z0-9-]{1,60}\.(pdf|png|jpg)$/.test(h));
function putFile(d,h,b){const [,dir,k,x]=/^(\w+)\/(.+)\.(\w+)$/.exec(h),f=b instanceof Kept?b:new Blob([b],{type:{pdf:'application/pdf',png:'image/png',jpg:'image/jpeg'}[x]});if(h==='files/original.pdf')d.file=f;else if(dir==='files')d.files={...d.files,[k]:f};else d.pics={...d.pics,[k]:f}}
const fileOf=(d,h)=>{const [,dir,k]=/^(\w+)\/(.+)\.\w+$/.exec(h);return h==='files/original.pdf'?d.file:d[dir]?.[k]};

// brings one notebook and the server together. items: what's new there {what: {rev,gone}}
async function meet(id,items={}){
  const s=Sy.s,P=`tempest/${id}/`;let d=mem.get(id),bb=await baseOf(id,'book'),theirs=null,inks={},gone=false;
  // 1. fetch what's new
  if(items.book&&items.book.rev!==bb.rev){if(items.book.gone)gone=true;else{const g=await s.get(P+'book');if(g){const b=dec(g.bytes);if(okBook(b))theirs={rev:g.rev,b};else throw Error('odd notebook '+id)}else gone=true}}
  if(gone){ // deleted for good on another device
    if(!d)return;if(d.gone||!unsent(d)){if(cur===d)await leave();clearPdf(id);await drop(id);forget(id);if(!cur)shelf();return}
    bb={rev:0};for(const p of d.pages)await agree(id,p.id,{rev:0});await agree(id,'book',bb)}
  if(!d&&!theirs){if(!Object.keys(items).length)return;const g=await s.get(P+'book');if(!g)return;theirs={rev:g.rev,b:dec(g.bytes)};if(!okBook(theirs.b))throw Error('odd notebook '+id)}
  const page=async pid=>{const g=await s.get(P+'page/'+pid);if(!g)return;const i=dec(g.bytes);if(Array.isArray(i)&&i.every(q=>q&&okId(q.id)))inks[pid]={rev:g.rev,ink:i}};
  const want=new Set(Object.keys(items).filter(k=>k.startsWith('page/')&&!items[k].gone).map(k=>k.slice(5)).filter(okId));
  for(const pid of [...want])if((await baseOf(id,pid)).rev===items['page/'+pid].rev)want.delete(pid);
  if(theirs)for(const p of theirs.b.pages)if(!d?.pages.some(q=>q.id===p.id))want.add(p.id);
  for(let l=[...want];l.length;)await Promise.all(l.splice(0,6).map(page));
  const files={};for(const h of theirs?.b.have||[])if(!d||!haves(d).includes(h)){const g=await s.get(P+h);if(!g)throw Error('not there yet: '+h);files[h]=g.bytes}
  // 2. join it with what's here, in one go, when nothing is being written
  if(theirs||Object.keys(inks).length){
    if(d)await whole(d);await free();
    if(!d){if(!theirs)return;const {have,...b}=theirs.b;d={...b,id,at:0,used:b.changed||Date.now(),pages:b.pages.map(p=>({...p,ink:[]}))};for(const h of have||[])putFile(d,h,files[h]);for(const p of d.pages)if(inks[p.id])p.ink=inks[p.id].ink}
    else await join(d,bb,theirs,inks,files);
    if(!await put(d))throw Error('not saved');
    for(const [pid,{rev,ink}] of Object.entries(inks))await agree(id,pid,{rev,t:Merge.prints(ink)});
    if(theirs)bb={rev:theirs.rev,book:theirs.b};if(theirs)await agree(id,'book',bb);
    show(d,inks,theirs)}
  // 3. send what's only here
  if(!d)return;await whole(d);const upTo=mark(d);
  for(const p of [...d.pages]){
    for(let n=0;;n++){const b=await baseOf(id,p.id),ink=p.ink,t=Merge.prints(ink);if(b.rev&&Merge.eq(t,b.t||{}))break;if(n>5)throw Error('too busy');
      const r=await s.put(P+'page/'+p.id,enc(ink),b.rev);if(r.ok){await agree(id,p.id,{rev:r.rev,t});break}
      if(!r.bytes){await agree(id,p.id,{rev:0});continue}
      const i={[p.id]:{rev:r.rev,ink:dec(r.bytes)}};await free();await join(d,bb,null,i,{});if(!await put(d))throw Error('not saved');await agree(id,p.id,{rev:r.rev,t:Merge.prints(i[p.id].ink)});show(d,i,null)}}
  const sent=bb.sent||bb.book?.have||[];for(const h of haves(d))if(!sent.includes(h))await s.put(P+h,new Uint8Array(await(await blobOf(fileOf(d,h))).arrayBuffer()),0); // the same everywhere, so "it's there already" is fine
  const mineNow=shared(d);if(!bb.rev||!Merge.eq(mineNow,bb.book)){const r=await s.put(P+'book',enc(mineNow),bb.rev);if(!r.ok)return meet(id,{book:{rev:r.rev,gone:!r.bytes}});await agree(id,'book',{rev:r.rev,book:mineNow})}
  if(d.pushed!==upTo){d.pushed=upTo;await put(d)}
}
// no waiting for anything in here once the joining starts, or a stroke could slip in between
async function join(d,bb,theirs,inks,files){
  await warp.before(d);
  const base={};for(const pid of Object.keys(inks))base[pid]=(await baseOf(d.id,pid)).t||{};await free();
  if(theirs){for(const [h,b] of Object.entries(files))putFile(d,h,b);
    const m=Merge.book(bb.book,shared(d),theirs.b),old=new Map(d.pages.map(p=>[p.id,p]));delete m.have;
    for(const k of Object.keys(shared(d)))if(k!=='pages'&&k!=='have'&&!(k in m))delete d[k];
    const pages=m.pages.map(p=>{const q=old.get(p.id);if(!q)return{...p,ink:inks[p.id]?.ink??[]};for(const k of Object.keys(q))if(!(k in p)&&k!=='ink'&&k!=='on')delete q[k];return Object.assign(q,p)});
    const same=pages.length===d.pages.length&&pages.every((p,i)=>p===d.pages[i]);Object.assign(d,m,{pages:same?d.pages:pages})}
  for(const p of d.pages){const i=inks[p.id];if(i&&p.ink!==i.ink)p.ink=Merge.things(base[p.id],p.ink,i.ink);
    const ls=layersOf(p).map(l=>l.id);if(p.ink.some(q=>q.l&&!ls.includes(q.l)))p.ink=p.ink.map(q=>q.l&&!ls.includes(q.l)?{...q,l:ls[0]}:q)}
  d.changed=Math.max(d.changed||0,theirs?.b.changed||0);
}
function show(d,inks,theirs){
  if(cur!==d){if(!cur&&theirs&&$('ask').hidden)shelf();return}
  if(d.gone){toast('“'+d.name+'” was removed on another device.');leave();return}
  if(sel&&inks[sel.o.p.id])pickNone();undo=[];redo=[];btns(); // steps back would undo the other device's writing too
  if(document.activeElement!==$('name'))$('name').value=d.name;
  const laid=[...els.keys()];if(laid.join()!==d.pages.map(p=>p.id).join()||d.pages.some(p=>els.get(p.id)?.p!==p)){lay()}
  else for(const p of d.pages){const o=els.get(p.id);if(o.k!==p.k){o.k=p.k;if(o.near){o.drawn=0;render(o)}}else if(inks[p.id]||theirs)ink(o)}
  tabs();panel()}
async function leave(){pickNone();clearTimeout(saveT);saveT=0;clearTimeout(idle);await shelf()}
const forget=id=>{for(const k of [...Sy.seen.keys()])if(k.startsWith(id+'/'))Sy.seen.delete(k)};
// deleted for good here: the others are told, and the space on the server is freed
async function wipe(d){if(!pref.get('sync',null))return;const P=`tempest/${d.id}/`,b=await baseOf(d.id,'book');if(!b.rev)return;
  const all=[P+'book',...haves(d).map(h=>P+h),...d.pages.map(p=>P+'page/'+p.id)];pref.set('wipe',[...pref.get('wipe',[]),...all]);poke()}
async function wipeNow(){for(const p of [...pref.get('wipe',[])]){const g=await Sy.s.get(p);if(g)await Sy.s.remove(p,g.rev);pref.set('wipe',pref.get('wipe',[]).filter(q=>q!==p))}}

const inLine=f=>Sy.line=Sy.line.catch(()=>{}).then(f);
const say=(state,why)=>{Sy.state=state;Sy.why=why;$('sync').textContent=!pref.get('sync',null)?'Sync':state==='on'?'Synced':state==='now'?'Syncing…':state==='words'?'Sync has stopped':'Not synced';$('sync').className=state==='on'||state==='now'?'quiet':'edge'};
const trouble=e=>{console.warn('sync:',e.message);say(e.why==='words'?'words':'off',e.why||e.message)};
async function sendAll(){await wipeNow();for(const d of [...mem.values()])if(unsent(d)){say('now');await meet(d.id)}}
let pokeT;function poke(ms=1200){if(!Sy.s)return;clearTimeout(pokeT);pokeT=setTimeout(()=>inLine(async()=>{if(!Sy.s)return;try{await sendAll();say('on');Sy.at=Date.now()}catch(e){trouble(e)}}),ms)}
// asks the server for news for as long as Tempest is on the screen
async function listen(){
  const s=Sy.s,me=Sy.run={};let rest=3000,was=false;const on=()=>Sy.run===me&&Sy.s===s&&!document.hidden;
  while(on()){try{
      const c=pref.get('sync',{}),wait=Sy.state==='on'?50:0,r=await s.changes(c.since||0,wait);if(!on())return;
      await inLine(async()=>{if(!on())return;
        if(r.restarted)pref.set('sync',{...pref.get('sync'),era:uid(),since:0});
        shelfLib.lib.news(r.items);const by=new Map(Object.entries(pref.get('again',{}))),again={};for(const i of r.items){const m=/^tempest\/([A-Za-z0-9-]{1,40})\/(.+)$/.exec(i.path);if(m)by.set(m[1],{...by.get(m[1]),[m[2]]:{rev:i.rev,gone:i.gone}})}
        for(const [id,items] of by){const news=[];for(const [k,i] of Object.entries(items))if(k==='book'||k.startsWith('page/'))news.push((await baseOf(id,k==='book'?k:k.slice(5))).rev!==i.rev);if(news.some(Boolean)){say('now');try{await meet(id,items)}catch(e){if(e.why)throw e;console.warn('sync: one notebook waits:',e.message);again[id]=items}}}
        await sendAll();pref.set('sync',{...pref.get('sync'),since:r.since});pref.set('again',again);pref.now();say('on');Sy.at=Date.now()});updates.look(s.address);if(!was){was=true;shelfLib.lib.online()}rest=3000}
    catch(e){if(!on())return;was=false;trouble(e);if(e.why==='words')return;
      // it may have a new address, or this device is home again
      if(e.why==='offline'){const c=pref.get('sync',{});if(await s.seek([c.address],find).catch(()=>false)){if(!on())return;pref.set('sync',{...pref.get('sync'),last:s.address});rest=3000;continue}if(!on())return}
      await new Promise(k=>{Sy.wake=k;setTimeout(k,rest)});rest=Math.min(60000,rest*2)}}}
async function connect(){Sy.run=null;Sy.s=null;const c=pref.get('sync',null);if(!c)return say('');say('off');Sy.s=await Sync.open({address:c.last||c.address,words:c.words,net});listen()}
addEventListener('visibilitychange',()=>{if(!Sy.s)return;if(document.hidden){Sy.run=null;poke(0)}else listen()});addEventListener('online',()=>Sy.wake?.());

const forWords='Type these on your other devices, in Tempest or Neptune. Anyone who has them can read your notebooks.',atHome=c=>/\/\/127\.0\.0\.1:/.test(c.address);
const where=h=>[h.home?.length&&'At home: '+h.home.join(' or '),h.away?.length&&'From anywhere, with Tailscale: '+h.away.join(' or ')].filter(Boolean).join('. ');
$('sync').onclick=async()=>{const c=pref.get('sync',null);if(!c)return syncSetup();const h=await home().catch(()=>({})),off=atHome(c)&&h.can&&!h.on&&!h.running;
  dialog('Sync',make('p',{textContent:off&&Sy.state==='off'?'This PC doesn’t sync your devices any more: that was turned off. Everything you write is safe on this device.':{on:'Your notebooks are the same on every device you’ve set up.',now:'Syncing now…',words:'The home server doesn’t know your secret words any more. That happens when its files were lost or it was set up anew. Nothing is lost here: give it your words again.',off:Sy.why==='full'?'The home server is full.':'The home server doesn’t answer right now. Tempest keeps trying, and everything you write is safe on this device.'}[Sy.state]||''}),
   ...(h.on?[make('p',{textContent:'This PC syncs your devices whenever it’s on and awake, also when Tempest is closed.'}),make('p',{className:'at',textContent:where(h)})]:[]),...(atHome(c)?[]:[make('p',{textContent:'Home server: '+Sy.s.address.replace(/^http:\/\//,'')})]),
   make('div',{className:'list'},...(off?[btn('Turn it on again',()=>turnOn(h,()=>{shut();Sy.wake?.()}))]:[]),...(Sy.state==='words'?[btn('Give it my words again',()=>syncAgain(h))]:[]),btn('Show my secret words',()=>dialog('Your secret words',make('p',{className:'secret',textContent:c.words}),make('p',{textContent:forWords}),make('div',{className:'row'},btn('Done',shut,'fill')))),
    ...(h.on?[btn('My other devices can’t find this PC',()=>cantFind(h)),btn('Stop using this PC for syncing',()=>dialog('Stop using this PC for syncing?',make('p',{textContent:'Every notebook and novel stays on every device. They just won’t change together any more, in Tempest or in Neptune, until you turn it on again.'}),make('div',{className:'row'},btn('Cancel',shut),btn('Stop',async()=>{shut();try{await home('off');if(atHome(c)){pref.set('sync',null);pref.now();connect()}toast('This PC no longer syncs your devices.')}catch{toast('That didn’t work. Try again.')}},'fill'))))]:[]),
    btn('Stop syncing on this device',()=>dialog('Stop syncing here?',make('p',{textContent:'Every notebook stays on this device and on your others. They just won’t change together any more.'}),make('div',{className:'row'},btn('Cancel',shut),btn('Stop syncing',()=>{shut();pref.set('sync',null);pref.now();connect()},'fill'))))),make('div',{className:'row'},btn('Done',shut)))};
const homeWhy=e=>e.message==='other'?'Another Solless Sync is already running on this PC. Close it first, or choose “First device” and give its address and code.':'It didn’t start. Something on this PC, such as a virus scanner, may be holding it back.';
async function turnOn(h,then){toast('Starting…');try{await home('on');$('toast').hidden=true;then()}catch(e){toast(homeWhy(e))}}
function cantFind(h){dialog('When a device can’t find this PC',make('p',{textContent:'Check that this PC is awake, and that the device is on the same home network. '+(h.home?.length?'If it doesn’t find this PC by itself, type its address there: '+h.home.join(' or ')+'.':'')}),make('p',{textContent:'Windows may be keeping your devices out. This button lets them in, only from your own network. Windows asks you to confirm it.'}),make('div',{className:'row'},btn('Done',shut),btn('Let my devices in',async()=>{try{await home('allow');toast('Now try again on the other device.')}catch{toast('Windows didn’t allow that.')}},'fill')))}
// the same words on a server that has forgotten them; every device then sends what it has
function syncAgain(h={}){const c=pref.get('sync'),give=async code=>{await(await Sync.open({...c,net})).start(code);shut();pref.set('sync',{...c,era:uid(),since:0});connect()};
  if(atHome(c)&&h.running)return give(h.code).catch(()=>toast('That didn’t work. Try again.'));
  const i=make('input',{id:'scode',placeholder:'Server code',ariaLabel:'Server code',autocomplete:'off'}),bad=make('p',{className:'bad',role:'alert'});
  dialog('Give the server your words again',make('p',{textContent:'Solless Sync shows its code when it starts.'}),i,bad,make('div',{className:'row'},btn('Cancel',shut),make('button',{className:'fill',textContent:'Go on'}))).onsubmit=async e=>{e.preventDefault();try{await give(i.value)}catch(e){bad.textContent=e.why==='code'?'That isn’t the server’s code.':'Nothing answers there right now.'}};i.focus()}
async function syncSetup(){
  const h=await home().catch(()=>({}));
  const field=(id,label,more={})=>make('input',{id,placeholder:label,ariaLabel:label,autocomplete:'off',spellcheck:false,autocapitalize:'off',...more}),bad=make('p',{className:'bad',role:'alert'});
  const say_=(e,pc)=>{bad.textContent={offline:pc?homeWhy({}):'Nothing answers at that address. Is the PC or server on, and is this device on the same network?',code:'That isn’t the server’s code. It’s shown on the server, under its address.',words:(pc?'This PC':'That server')+' doesn’t know these words. Check them'+(pc?'.':', or choose First device.')}[e.why]||'That didn’t work: '+e.message};
  const go=async(b,address,words,code,pc)=>{bad.textContent='';b.disabled=true;try{const s=await Sync.open({address,words,net});await s.hello();if(code!==undefined)await s.start(code);await s.check();pref.set('sync',{address:s.address,words:Sync.tidy(words),era:uid(),since:0});pref.now();return true}catch(e){say_(e,pc);return false}finally{b.disabled=false}};
  const spelled=w=>{const x=Sync.wrongWord(w.value);if(x)bad.textContent=/ /.test(x)?x+'.':'“'+x+'” isn’t one of the words. Check its spelling.';return!x};
  const newWords=(w,more)=>dialog('Your secret words',make('p',{className:'secret',textContent:w}),make('p',{textContent:'Write these down and keep them safe. You type them on every other device, in Tempest or Neptune. They lock your notebooks before they leave this device, so nobody else can read them, and nobody can give you new ones if you lose them.'}),...more,make('div',{className:'row'},btn('I wrote them down',()=>{shut();connect()},'fill')));
  // this PC as the home server. fresh: new words, though it has been used before
  const pc=fresh=>{bad.textContent='';const known=h.used&&!fresh,w=field('swords','Your 8 secret words'),ok=make('button',{className:'fill',textContent:known?'Start syncing':'Turn it on'});
    dialog('Use this PC',...(h.on?[make('p',{textContent:'This PC already syncs your devices.'})]:[make('p',{textContent:'A small part of Tempest then keeps running without a window, also when Tempest is closed, and starts with Windows. You can turn it off here at any time.'}),make('p',{textContent:'Your devices sync while this PC is on and awake. When it isn’t, they keep everything and catch up later.'}),make('p',{textContent:'If Windows asks about networks, choose Allow, or your other devices can’t reach this PC.'})]),
     ...(known?[make('p',{textContent:'Type the 8 secret words you got when you first used this PC for syncing, in Tempest or Neptune.'}),w]:[]),bad,make('div',{className:'row'},btn('Back',syncSetup),...(known?[btn('I lost them',()=>dialog('Start again with new words?',make('p',{textContent:'This device sends everything it has under the new words. Your other devices, and Neptune, need the new words too. If another device still syncs, press Sync there first: it can show you the old ones.'}),make('div',{className:'row'},btn('Back',()=>pc()),btn('Use new words',()=>pc(true),'fill'))))]:[]),ok)).onsubmit=async e=>{e.preventDefault();if(known&&!spelled(w))return;ok.disabled=true;bad.textContent=h.running?'':'Starting…';
      let n;try{n=h.running&&h.on?h:await home('on')}catch(e){bad.textContent=homeWhy(e);ok.disabled=false;return}
      const words=known?w.value:Sync.newWords();if(!await go(ok,n.address,words,known?undefined:n.code,true))return;
      if(known){shut();connect()}else newWords(words,[make('p',{textContent:'There, choose “Another device”. At home, it finds this PC by itself.'}),make('p',{className:'at',textContent:where(n)})])};if(known)w.focus()};
  const first=()=>{bad.textContent='';const a=field('saddr','Address, such as 192.168.1.20'),c=field('scode','Server code'),ok=make('button',{className:'fill',textContent:'Go on'});dialog('First device',make('p',{textContent:'Solless Sync shows its address and its code when it starts.'}),a,c,bad,make('div',{className:'row'},btn('Back',syncSetup),ok)).onsubmit=async e=>{e.preventDefault();const w=Sync.newWords();if(await go(ok,a.value,w,c.value))newWords(w,[])};a.focus()};
  const other=()=>{bad.textContent='';const w=field('swords','Your 8 secret words'),a=field('saddr','Address, such as 192.168.1.20'),note=make('p',{textContent:'Looking for your PC or home server…',role:'status'}),ok=make('button',{className:'fill',textContent:'Start syncing'});let seen=[];
    find().catch(()=>[]).then(l=>{seen=l;note.textContent=l.length?'Found it on your network.':'Nothing answered by itself. Type the address of your PC or home server.';if(l.length&&!a.value)a.value=l[0]});
    dialog('Another device',w,note,a,bad,make('div',{className:'row'},btn('Back',syncSetup),ok)).onsubmit=async e=>{e.preventDefault();if(!spelled(w))return;if(!a.value.trim()){bad.textContent='Type the address too.';return}
      for(const x of a.value===seen[0]?seen:[a.value])if(await go(ok,x,w.value)){shut();connect();return}};w.focus()};
  dialog('Keep your devices the same',make('p',{textContent:'Your notebooks go, locked, through one computer at home to your other devices and to Neptune. '+(h.can?'It can be this PC, or a home server with the program Solless Sync.':'It can be your Windows PC: open Tempest there, press Sync and choose “Use this PC”. A home server with the program Solless Sync works too.')}),
   make('div',{className:'list'},...(h.can?[btn(h.on?'Join in: this PC already syncs your devices':'Use this PC to sync my devices',()=>pc())]:[]),btn('Another device, I have the secret words',other),btn('First device, with a home server',first)),make('div',{className:'row'},btn('Cancel',shut)))}

/* ---- starting ---- */
// Android's back button: closes what's open, then the notebook; false lets the app go to the background
window.tempestBack=()=>{for(const k of ['ask','menu','pages','opts'])if(!$(k).hidden){$(k).hidden=true;return true}if(shelfLib.back())return true;if(full){full=false;Droid?.full(false);return true}if(B.classList.contains('bare')){$('moon').click();return true}if(cur){$('back').click();return true}return false};
// files opened with or shared to Tempest
let taking=Promise.resolve();
window.tempestIn=()=>taking=taking.then(async()=>{const fs=[];for(const f of await Keep.incoming())try{const r=await fetch('/_in/'+f.id);if(!r.ok)throw Error();fs.push(new File([await r.blob()],f.name,{type:f.type}))}catch{toast(f.name+' couldn’t be read.')}
  if(!fs.length)return;if(cur&&fs.length===1&&/^image\//.test(fs[0].type))return addPic(fs[0]);if(cur){clearTimeout(saveT);saveT=0;pickNone();await put(cur)}await take(fs)}).catch(e=>console.warn(e));
const fontsReady=Promise.all(['29px Garamond','italic 29px Garamond','50px Fell'].map(f=>document.fonts.load(f).catch(()=>{})));
(async()=>{
  await fontsReady;/*samples*/
  for(const d of [...mem.values()])if(d.gone&&Date.now()-d.gone>30*864e5){await wipe(d);await drop(d.id)}
  newsWord();$('where').textContent=(Droid?'Every notebook is also saved as an ordinary PDF, with your writing on it, in Documents, Tempest on this device.':'Every notebook is also saved as an ordinary PDF, with your writing on it, in the Tempest folder in your Documents.')+' Tempest '+VERSION+'.';
  if(BAD.length)toast(BAD.length===1?'One notebook couldn’t be read. Its files were left alone.':BAD.length+' notebooks couldn’t be read. Their files were left alone.');
  const id=pref.get('open',null),d=id&&mem.get(id);if(!d||d.gone||!await openDoc(d))await shelf();
  await window.tempestIn();window.tempestReady=true;connect();document.body.dataset.ready='1';
})();
}
