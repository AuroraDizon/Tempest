// Keeps notebooks as files, through the app around these pages: Android's bridge, or Tempest's own
// small server on Windows. A notebook is a folder: notebook.json, pages/<page>.json with the ink of
// each page, the untouched PDFs in files/, pictures in pics/, and cover.jpg.
const Droid=window.TempestAndroid,D='/_data/';
// a file already on the device, read only when it's needed
class Kept{constructor(path){this.path=path}
  async blob(){const r=await fetch(D+this.path);if(!r.ok)throw Error('missing file '+this.path);const b=await r.blob(),t={pdf:'application/pdf',png:'image/png',jpg:'image/jpeg'}[this.path.split('.').pop()];return b.slice(0,b.size,t)}}
const blobOf=async x=>x instanceof Kept?x.blob():x;
const b64=b=>new Promise((r,j)=>{const f=new FileReader();f.onload=()=>r(f.result.slice(f.result.indexOf(',')+1));f.onerror=()=>j(f.error);f.readAsDataURL(b)});
const PIECE=768*1024; // divides by 3, so the pieces join up
async function pieces(b,fn){for(let i=0;i<b.size||!i;i+=PIECE)if(!fn(await b64(b.slice(i,i+PIECE))))throw Error('full')}
let turn=Promise.resolve();const alone=f=>turn=turn.catch(()=>{}).then(f); // Android takes one big file at a time
let leaving=false;
async function ask(method,path,body){const small=leaving&&(typeof body==='string'?body.length:body?.size??0)<20000,r=await fetch(path,{method,body,keepalive:small});if(!r.ok)throw Error((await r.text()).trim()||'failed');return r}
const Keep={
  list:async()=>(await(await fetch(D)).json()),
  read:async p=>{const r=await fetch(D+p,{cache:'no-store'});return r.ok?r.json():null},
  // text goes in one go, so on Android it's safe on disk before this returns
  text(p,s){if(!Droid)return ask('PUT',D+p,s);if(!Droid.write(p,s))throw Error('full')},
  async blob(p,b){if(!Droid)return void await ask('PUT',D+p,b);await alone(async()=>{if(!Droid.begin(p))throw Error('full');await pieces(b,s=>Droid.more(s));if(!Droid.done())throw Error('full')})},
  async bin(p){if(Droid)Droid.bin(p);else await ask('DELETE',D+p)}, // only a moment of Time warp
  async drop(id){if(Droid)Droid.drop(id);else await ask('DELETE',D+id)},
  // the ordinary PDF with the writing on it, where other apps can open it
  async copy(id,folder,name,b){
    if(!Droid)return(await ask('PUT',`/_copy/${id}?folder=${encodeURIComponent(folder)}&name=${encodeURIComponent(name)}`,b)).text();
    return alone(async()=>{if(!Droid.copyBegin(id,folder,name))throw Error('full');await pieces(b,s=>Droid.more(s));if(!Droid.copyDone())throw Error('full')})},
  async uncopy(id){if(Droid)Droid.uncopy(id);else await ask('DELETE','/_copy/'+id)},
  // 'share' or 'open' on Android, 'show' on Windows
  async hand(id,how){if(Droid)return Droid.hand(id,how);return(await ask('POST',`/_copy/${id}`)).ok},
  async incoming(){try{return Droid?JSON.parse(Droid.incoming()):await(await fetch('/_in/')).json()}catch{return[]}},
};
// the way to the home server (see net() in sync.js)
const asked=new Map();let askedN=0;window.netDone=(id,r)=>{asked.get(id)?.(r);asked.delete(id)};
async function net({method,url,headers,body,timeout}){
  if(!Droid){const r=await fetch(`/_net?m=${method}&t=${timeout}&u=${encodeURIComponent(url)}`,{method:'POST',headers:{'X-Send':JSON.stringify(headers)},body:body??undefined});if(!r.headers.has('x-status'))throw Error('nothing answers');
    return{status:+r.headers.get('x-status'),headers:JSON.parse(r.headers.get('x-got')),bytes:new Uint8Array(await r.arrayBuffer())}}
  const id=++askedN;try{
    if(body)await alone(async()=>{if(!Droid.begin('_net/'+id))throw Error('full');await pieces(new Blob([body]),s=>Droid.more(s));if(!Droid.done())throw Error('full')});
    const r=await new Promise(k=>{asked.set(id,k);Droid.net(id,JSON.stringify({method,url,headers,timeout,body:!!body}))});if(!r)throw Error('nothing answers');
    return{...r,bytes:new Uint8Array(await(await fetch('/_net/'+id)).arrayBuffer())}}finally{Droid.netDrop(id)}}
// home servers that answer on this network
const find=async()=>Droid?new Promise(k=>{const id=++askedN;asked.set(id,k);Droid.find(id)}):(await fetch('/_find')).json();
// Windows only: this PC as the home server (synchome/home.go). what: on, off, allow
const home=async what=>{if(Droid)return{};const r=await fetch('/_home'+(what?'?do='+what:''),{method:what?'POST':'GET'});if(!r.ok)throw Error((await r.text()).trim());return r.json()};
let settings={},setT;
const pref={get(k,d){return settings[k]??d},set(k,v){if(JSON.stringify(settings[k])===JSON.stringify(v))return;settings[k]=v;clearTimeout(setT);setT=setTimeout(pref.now,300)},now(){clearTimeout(setT);setT=0;try{Promise.resolve(Keep.text('settings.json',JSON.stringify(settings))).catch(()=>{})}catch{}}};

const mem=new Map(),savedInk=new WeakMap(),savedMeta=new Map(),queue=new Map();
const all=async()=>[...mem.values()].filter(d=>!d.gone);
const ext=b=>b.type==='application/pdf'?'pdf':b.type==='image/png'?'png':'jpg';
const meta=d=>JSON.stringify({format:1,...d,file:d.file?.path?.slice(d.id.length+1),files:names(d,d.files),pics:names(d,d.pics),pages:d.pages.map(({ink,...p})=>p)});
const names=(d,o)=>o&&Object.fromEntries(Object.entries(o).map(([k,v])=>[k,v.path?.slice(d.id.length+1)]));
async function own(d,x,to){if(x instanceof Kept&&x.path.startsWith(d.id+'/'))return x;const b=await blobOf(x),p=`${d.id}/${to}.${ext(b)}`;await Keep.blob(p,b);return new Kept(p)}
const mine=(d,x)=>x instanceof Kept&&x.path.startsWith(d.id+'/');
async function write_(d){
  // big things first and the list of them last, so a notebook on disk is always whole
  if(d.file&&!mine(d,d.file))d.file=await own(d,d.file,'files/original');
  for(const [k,v] of Object.entries(d.files||{}))if(!mine(d,v))d.files={...d.files,[k]:await own(d,v,'files/'+k)};
  for(const [k,v] of Object.entries(d.pics||{}))if(!mine(d,v))d.pics={...d.pics,[k]:await own(d,v,'pics/'+k)};
  for(const p of [...d.pages])if(p.ink&&savedInk.get(p)!==p.ink){const i=p.ink,r=Keep.text(`${d.id}/pages/${p.id}.json`,JSON.stringify(i));if(r)await r;savedInk.set(p,i)}
  const m=meta(d);if(savedMeta.get(d.id)!==m){const r=Keep.text(d.id+'/notebook.json',m);if(r)await r;savedMeta.set(d.id,m)}
}
// the window is closing in the middle of a save, which stops with it: sends the rest once more, in a way that gets there.
// Not while a PDF or picture is still being kept, because the list may only name what's there
function rush(d){if(Droid||!queue.has(d.id)||[d.file,...Object.values(d.files||{}),...Object.values(d.pics||{})].some(x=>x&&!mine(d,x)))return;
  for(const p of d.pages)if(p.ink&&savedInk.get(p)!==p.ink)Keep.text(`${d.id}/pages/${p.id}.json`,JSON.stringify(p.ink)).catch(()=>{});const m=meta(d);if(savedMeta.get(d.id)!==m)Keep.text(d.id+'/notebook.json',m).catch(()=>{})}
// one save at a time for each notebook, in order
function put(d){mem.set(d.id,d);const run=()=>write_(d);let r;
  if(!queue.has(d.id))r=run();else r=queue.get(d.id).then(run);
  const done=r.then(()=>true,e=>{console.warn(e);toast('That couldn’t be saved. The device may be full.');return false});queue.set(d.id,done);done.then(()=>{if(queue.get(d.id)===done)queue.delete(d.id)});return done}
const drop=async id=>{mem.delete(id);savedMeta.delete(id);await queue.get(id);await Keep.drop(id).catch(()=>{});await window.warpDrop?.(id)};
// the ink is read when a notebook is opened
const whole=async d=>{if(d.pages.every(p=>p.ink))return d;const i=await Keep.read(d.id+'/ink');if(!i)throw Error('unreadable');for(const p of d.pages)if(!p.ink){p.ink=Array.isArray(i[p.id])?i[p.id]:[];savedInk.set(p,p.ink)}return d};
async function loadAll(){
  settings=await Keep.read('settings.json')??{};
  const ids=await Keep.list(),bad=[];await Promise.all(ids.map(async id=>{try{const m=await Keep.read(id+'/notebook.json'),d=revive(m,id);mem.set(id,d);savedMeta.set(id,meta(d))}catch{bad.push(id)}}));return bad;
}
function revive({format,...d},id){if(!d.pages?.length||d.id!==id)throw Error('not a notebook');const k=p=>new Kept(id+'/'+p),o=x=>x&&Object.fromEntries(Object.entries(x).map(([a,b])=>[a,k(b)]));if(d.file)d.file=k(d.file);if(d.files)d.files=o(d.files);if(d.pics)d.pics=o(d.pics);return d}
