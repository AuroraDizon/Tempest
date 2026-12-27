// Handwriting to words, on this device. The strokes are never changed: the words are kept beside them,
// in p.text = [{k: which strokes, v: the words}, ...], one entry for each line of writing on the page.
// Who does the reading: ML Kit on Android, Windows Ink on Windows, and elsewhere a small model that
// runs in readmodel.js.
const Read=(()=>{
  let place; // where each stroke comes in the order of writing
  const mid=a=>{const b=[...a].sort((x,y)=>x-y);return b.length?b[b.length>>1]:0};
  function box(s){let a=1e9,b=1e9,c=-1e9,d=-1e9;for(let i=0;i<s.p.length;i+=3){a=Math.min(a,s.p[i]);c=Math.max(c,s.p[i]);b=Math.min(b,s.p[i+1]);d=Math.max(d,s.p[i+1])}return{s,a,b,c,d,h:d-b,w:c-a,y:(b+d)/2}}
  const apart=(p,q)=>Math.max(0,p.a-q.c,q.a-p.c);
  // the pen strokes of a page as lines of writing, from top to bottom: [{k, strokes}]
  function lines(p){
    place=new Map(p.ink.map((s,i)=>[s,i]));let all=Draw.ordered(p).filter(s=>s.t==='pen').map(box);const size=Math.max(12,mid(all.map(q=>q.h).filter(h=>h>8)));
    all=all.filter(q=>q.h<=Math.max(200,size*6)&&!(q.w>size*7&&q.h<size*.35)); // drawings, frames and rules under words
    const small=q=>q.h<size*.4,big=all.filter(q=>!small(q)),out=[];
    // each stroke joins the line whose nearest letters are at the same height, so a sloping line stays whole
    for(const q of big){let best=null,far=size*.85;for(const l of out){const near=l.map(r=>[apart(q,r),r]).sort((x,y)=>x[0]-y[0]).slice(0,3),y=near.reduce((t,[,r])=>t+r.y,0)/near.length,e=Math.abs(q.y-y);if(e<far){far=e;best=l}}
      best?best.push(q):out.push([q])}
    // dots, commas and the bars of a t go with the letters nearest to them
    for(const q of all.filter(small)){let best=null,far=1e9;for(const l of out)for(const r of l){if(r.small)continue;const e=Math.hypot(apart(q,r),2*Math.max(0,r.b-q.y,q.y-r.d));if(e<far){far=e;best=l}}
      q.small=true;if(best&&far<size*4)best.push(q);else out.push([q])}
    return out.filter(l=>l.some(q=>!q.small)||l.length>2).sort((x,y)=>mid(x.map(q=>q.y))-mid(y.map(q=>q.y))).map(l=>({k:Merge.print(l.map(q=>q.s.id).sort()),strokes:inOrder(l,size)}));
  }
  // as it was written: the readers go by that order. Only where the pen skipped a piece or went back is the
  // line cut, and the pieces are put from left to right, so a word added later comes in its place
  function inOrder(l,size){const runs=[],at=new Map(l.map(q=>[q.s,q]));let last=null;
    const order=l.map(q=>q.s).sort((x,y)=>place.get(x)-place.get(y)).map(s=>at.get(s));
    for(const q of order)if(!q.small){if(!last||q.a-last.c>size*.8||last.a-q.c>size*1.2)runs.push({a:q.a,c:q.c,q:[]});const r=runs.at(-1);r.q.push(q);r.a=Math.min(r.a,q.a);r.c=Math.max(r.c,q.c);last=q}
    if(!runs.length)return order.map(q=>q.s);
    for(const q of order)if(q.small)runs.map(r=>[apart(q,r),r]).sort((x,y)=>x[0]-y[0])[0][1].q.push(q);
    return runs.sort((x,y)=>x.a-y.a).flatMap(r=>r.q.map(q=>q.s).sort((x,y)=>place.get(x)-place.get(y)))}
  // what the readers get: strokes as x, y, time, x, y, time. Pauses are cut short; -1: the time isn't known
  function plain(strokes){const sum=f=>strokes.reduce((t,s)=>t+f(s),0),timed=strokes.every(s=>s.at&&s.d?.length===s.p.length/3)&&sum(s=>s.d.at(-1))>=2*sum(s=>s.d.length); // times that can't be true mislead ML Kit
    let t=0,was=null;
    return strokes.map(s=>{if(timed&&was!==null){const gap=s.at-was;t+=gap>0&&gap<600?gap:300}const o=[];for(let i=0;i<s.p.length;i+=3)o.push(s.p[i],s.p[i+1],timed?t+s.d[i/3]:-1);if(timed){t+=s.d.at(-1);was=s.at+s.d.at(-1)}return o})}

  const lang=navigator.language||'en-US';let model=null,jobs=new Map(),n=0;
  const droid=(what,more)=>new Promise((r,j)=>{const id=++askedN;asked.set(id,v=>v&&!v.error?r(v):j(Error(v?.error||'failed')));Droid.read(id,JSON.stringify({what,lang,...more}))});
  // {state: 'ready', 'get' (something has to be downloaded first) or 'none', how, size}
  const state=async()=>Droid?Droid.read?droid('state'):{state:'none'}:(await ask('GET','/_read?lang='+encodeURIComponent(lang))).json();
  const get=async()=>{if(Droid)await droid('get');else await ask('POST','/_read/get')};
  function byModel(ls){if(!model){model=new Worker('readmodel.js');model.onmessage=e=>{const [r,j]=jobs.get(e.data.id);jobs.delete(e.data.id);e.data.error?j(Error(e.data.error)):r(e.data.out)};
      model.onerror=e=>{for(const [,j] of jobs.values())j(Error(e.message||'the reader stopped'));jobs.clear();model=null}}
    return new Promise((r,j)=>{const id=++n;jobs.set(id,[r,j]);model.postMessage({id,lines:ls})})}
  async function words(ls,how){const l=ls.map(q=>plain(q.strokes));if(Droid)return droid('read',{lines:l});if(how==='model')return byModel(l);return(await ask('POST','/_read?lang='+encodeURIComponent(lang),JSON.stringify(l))).json()}
  const stale=p=>{const l=lines(p),t=p.text||[];return l.length!==t.length||l.some((q,i)=>q.k!==t[i].k)};
  // the new p.text. Lines whose strokes are still the same keep their words, also words put right by hand
  async function page(p,how,again){const ls=lines(p),old=new Map(again?[]:(p.text||[]).map(l=>[l.k,l.v])),want=ls.filter(l=>!old.has(l.k)),got=want.length?await words(want,how):[];
    want.forEach((l,i)=>old.set(l.k,String(got[i]??'').trim()));return ls.map(l=>({k:l.k,v:old.get(l.k)}))}
  return{lines,plain,state,get,page,stale}})();
