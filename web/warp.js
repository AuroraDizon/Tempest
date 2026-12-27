// Time warp: a notebook as it was at a moment. The ink of each page is kept once however many moments it was the
// same in, in a file named after what's in it; a moment is a list of those. Nothing is ever written over.
//   warp-<notebook>/pages/<page>-<print>.json   the ink of one page
//   warp-<notebook>/base/<ms>.json              a moment: {v,at,why,book,refs}
//   warp-<notebook>/base/index.json             all moments, short: [{at,why,pages,marks,key,changed}]
// The PDFs and pictures aren't copied: a notebook never throws those away.
// api: {mem, shared(d), whole(d), put(d), touched(d), free(), uid, open() -> the open notebook, busy(), reopen(d)}
function Warp(api){
  const EVERY=10*6e4,DAY=864e5,KEEP=30*DAY,SHORT=5*6e4;
  const prints=new WeakMap(),had=new Map(),idx=new Map(),last=new Map();let line=Promise.resolve(),failed=false;
  const F=id=>'warp-'+id,hash=s=>{let a=0xdeadbeef,b=0x41c6ce57;for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);a=Math.imul(a^c,2654435761);b=Math.imul(b^c,1597334677)}a=Math.imul(a^a>>>16,2246822507)^Math.imul(b^b>>>13,3266489909);b=Math.imul(b^b>>>16,2246822507)^Math.imul(a^a>>>13,3266489909);return(b>>>0).toString(36)+(a>>>0).toString(36)};
  const day=t=>new Date(t).toDateString(),good=l=>Array.isArray(l)?l.filter(m=>m&&m.at>0&&typeof m.key==='string'):[];
  async function moments(id){if(!idx.has(id))idx.set(id,good(await Keep.read(F(id)+'/base/index.json')));return idx.get(id)}
  const moment=(id,at)=>Keep.read(`${F(id)}/base/${at}.json`);
  // why: a by itself, m by hand, b before going back, j before another device's changes. What it holds is taken at once
  function snap(d,why='a'){
    if(!d||d.gone||d.id.length>35||!d.pages.every(p=>p.ink))return Promise.resolve(false);
    const id=d.id,changed=d.changed||0,book=api.shared(d),inks=d.pages.map(p=>[p.id,p.ink]),now=Date.now();last.set(id,now);
    const p=line.catch(()=>{}).then(async()=>{const l=await moments(id);const same=async()=>{if(why==='b'&&l[0].why!=='m'&&l[0].why!=='b'){l[0].why='b';await Keep.text(F(id)+'/base/index.json',JSON.stringify(l))}return l[0]}; // it's there already, but now it has to stay
      if(why!=='m'&&l[0]?.changed===changed)return same();
      if(!had.has(id))had.set(id,new Set((l[0]&&await moment(id,l[0].at))?.refs||[]));const have=had.get(id),refs=[];let marks=0,n=0;
      for(const [pid,ink] of inks){let h=prints.get(ink),s;if(!h){s=JSON.stringify(ink);h=hash(s);prints.set(ink,h);if(++n%8===0)await new Promise(r=>setTimeout(r))}
        const ref=pid+'-'+h;if(!have.has(ref)){await Keep.text(`${F(id)}/pages/${ref}.json`,s??JSON.stringify(ink));have.add(ref)}refs.push(ref);marks+=ink.length}
      const key=hash(refs.join()+JSON.stringify({...book,changed:0}));if(why!=='m'&&l[0]?.key===key){l[0].changed=changed;return same()}
      const at=Math.max(now,(l[0]?.at||0)+1),m={at,why,pages:refs.length,marks,key,changed};
      await Keep.text(`${F(id)}/base/${at}.json`,JSON.stringify({v:1,at,why,book,refs}));l.unshift(m);await Keep.text(F(id)+'/base/index.json',JSON.stringify(l));failed=false;await thin(id,l).catch(e=>console.warn('warp',e));return m});
    line=p.catch(e=>{console.warn('warp',e);if(!failed&&why!=='b')toast('Time warp couldn’t keep this moment. The device may be full.');failed=true});return p}
  // for a month every moment stays; of older days the last one does. Those by hand or before going back always stay
  async function thin(id,l){const out=l.filter((m,i)=>i&&m.at<Date.now()-KEEP&&(m.why==='a'||m.why==='j')&&day(l[i-1].at)===day(m.at));if(!out.length)return;
    const stay=l.filter(m=>!out.includes(m)),used=new Set(),old=new Set();for(const m of stay){const x=await moment(id,m.at);if(!x)return;for(const r of x.refs)used.add(r)} // one can't be read: then it isn't known what can go
    for(const m of out)for(const r of (await moment(id,m.at))?.refs||[])if(!used.has(r))old.add(r);
    l.splice(0,l.length,...stay);await Keep.text(F(id)+'/base/index.json',JSON.stringify(l));for(const m of out)await Keep.bin(`${F(id)}/base/${m.at}.json`);for(const r of old){had.get(id)?.delete(r);await Keep.bin(`${F(id)}/pages/${r}.json`)}}
  // all of a moment, or an error: never half a notebook
  async function read(d,at){const m=await moment(d.id,at);if(m?.v!==1||!Array.isArray(m.refs)||m.refs.length!==m.book?.pages?.length||!m.refs.length)throw Error('damaged');const pages=[];
    for(const [i,p] of m.book.pages.entries()){const ref=m.refs[i],ink=ref.startsWith(p.id+'-')&&await Keep.read(`${F(d.id)}/pages/${ref}.json`);if(!Array.isArray(ink)||hash(JSON.stringify(ink))!==ref.slice(p.id.length+1))throw Error('damaged');if(p.k==='pdf'&&!(p.src?d.files?.[p.src]:d.file)||p.k==='pic'&&!d.pics?.[p.pic])throw Error('its PDF is missing');pages.push({...p,ink})}
    return{pages,book:m.book}}
  // the notebook becomes what it was; its name and folder stay. As it is now is kept first
  async function back(d,at){await api.whole(d);await read(d,at);await api.free();await snap(d,'b');const {pages}=await read(d,at);await api.free();d.pages=pages;d.cover='';api.touched(d);if(!await api.put(d))throw Error('not saved');await api.reopen(d)}
  async function apart(d,at){const {pages}=await read(d,at),t=new Date(at).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}),c={...d,id:api.uid(),name:d.name+', '+t,used:Date.now(),at:0,copied:0,cover:'',pages:pages.map(p=>({...p,id:api.uid()}))};delete c.pushed;api.touched(c);if(!await api.put(c))throw Error('not saved');return c}
  setInterval(()=>{const d=api.open();if(d&&!api.busy()&&Date.now()-(last.get(d.id)||0)>=EVERY)snap(d).catch(()=>{})},3e4);
  return{snap,moments,read,back,apart,
    // before another device's changes are joined in, at most every few minutes
    async before(d){if(Date.now()-(last.get(d.id)||0)<SHORT)return;try{await snap(d,'j')}catch{}},
    drop(id){idx.delete(id);had.delete(id);last.delete(id);return id.length>35?undefined:Keep.drop(F(id))}};
}
