// Shows Tempest's notebooks in another app, to read only. Needs sync.js, paper.js, draw.js and pdf.js.
//
//   const n=Notebooks({sync,pdfjs,state,cache,updated})
//     sync     from Sync.open()
//     pdfjs    a function that gives pdf.js (pdfjsLib, its worker already set), called when a PDF is first needed
//     state    what n.state() gave last time (plain, to keep with your "since"), or nothing
//     cache    {get(key), put(key,bytes), drop(key)}, each may be async: keeps things for when you're offline.
//              The keys are letters, digits, '-' and '.'. Without it, everything is fetched when it's shown.
//     updated  called with a notebook's id when it, or one of its pages, has changed, arrived or gone
//   await n.take(items)      give it every changes() answer's items, before you save "since"; the rest it leaves alone.
//                            When changes() said restarted, call n.forget() first
//   n.list()                 [{id,name,folder,changed,pages:[{id,ratio,tabs:[{name,c}]}]}], newest first; ratio is height/width
//   await n.draw(canvas,id,page,width)   page is a number from 0; width in the canvas's own pixels
//   n.close(id)              frees the PDFs of a notebook you no longer show
function Notebooks({sync,pdfjs,state,cache,updated=()=>{}}){
  const books=new Map(state||[]),mem=new Map(),pdfs=new Map(),pics=new Map(),td=new TextDecoder(),okId=v=>typeof v==='string'&&/^[A-Za-z0-9-]{1,40}$/.test(v);
  const key=(id,k)=>(id+'.'+k).replace(/\//g,'.');
  // the latest known version of something; kept things carry their number in their name
  async function get(id,k,rev){const c=key(id,k)+(rev?'.'+rev:'');const had=await cache?.get(c);if(had)return had;const g=await sync.get(`tempest/${id}/${k}`);if(!g)return null;if(cache&&(!rev||g.rev===rev))await cache.put(c,g.bytes);return g.bytes}
  const old=(id,k,rev)=>rev&&cache?.drop(key(id,k)+'.'+rev);
  async function take(items){
    const touched=new Set();
    for(const i of items){const m=/^tempest\/([A-Za-z0-9-]{1,40})\/(book|page\/([A-Za-z0-9-]{1,40}))$/.exec(i.path);if(!m)continue;const id=m[1],b=books.get(id)||{revs:{}};
      if(m[3]){if(b.revs[m[3]]===i.rev)continue;await old(id,'page/'+m[3],b.revs[m[3]]);b.revs[m[3]]=i.gone?0:i.rev;mem.delete(id+'/'+m[3]);books.set(id,b);touched.add(id);continue}
      if(i.gone){books.delete(id);close(id);touched.add(id);continue}
      const g=await sync.get(i.path);if(!g)continue;const j=JSON.parse(td.decode(g.bytes));if(!Array.isArray(j.pages)||!j.pages.every(p=>okId(p.id)&&p.h>0))continue;
      b.book=j;books.set(id,b);touched.add(id)}
    for(const id of touched)updated(id)}
  const list=()=>[...books].filter(([,b])=>b.book&&!b.book.gone).map(([id,{book:b}])=>({id,name:String(b.name),folder:String(b.folder||''),changed:b.changed||0,pages:b.pages.map(p=>({id:p.id,ratio:p.h/1000,tabs:p.tabs||[]}))})).sort((a,b)=>b.changed-a.changed);
  async function ink(id,p){const k=id+'/'+p.id,rev=books.get(id).revs[p.id];if(!mem.has(k)){const g=rev&&await get(id,'page/'+p.id,rev),i=g?JSON.parse(td.decode(g)):[];mem.set(k,Array.isArray(i)?i:[])}return mem.get(k)}
  const pdf=(id,p)=>{const k=id+'/files/'+(p.src||'original')+'.pdf';if(!pdfs.has(k)){const w=(async()=>{const b=await get(id,k.slice(id.length+1));if(!b)throw Error('missing');return(await pdfjs()).getDocument({data:b.slice(),isEvalSupported:false,useSystemFonts:true}).promise})();pdfs.set(k,w);w.catch(()=>pdfs.delete(k))}return pdfs.get(k)};
  const pic=(id,b,k)=>{const name=(b.have||[]).find(h=>h.startsWith('pics/'+k+'.')),at=id+'/'+k;if(!pics.has(at))pics.set(at,(async()=>{try{const x=name&&await get(id,name);const i=x?await createImageBitmap(new Blob([x],{type:name.endsWith('png')?'image/png':'image/jpeg'})):null;if(i)pics.set(at,i);else pics.delete(at);return i}catch{pics.delete(at);return null}})());return pics.get(at)};
  async function draw(canvas,id,n,width){
    const b=books.get(id)?.book,p=b?.pages[n];if(!p)throw Error('no such page');
    const turn=canvas.turn_=(canvas.turn_||0)+1,strokes=await ink(id,p),q={...p,ink:strokes},w=Math.round(width),h=Math.round(w*p.h/1000),c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');
    for(const s of strokes)if(s.t==='img')await pic(id,b,s.pic);
    if(p.k==='pdf'){const x=await(await pdf(id,p)).getPage(p.n),v=x.getViewport({scale:1});await x.render({canvasContext:g,viewport:x.getViewport({scale:w/v.width})}).promise}
    g.setTransform(w/1000,0,0,w/1000,0,0);if(p.k==='pic'){const i=await pic(id,b,p.pic);if(i)g.drawImage(i,0,0,1000,p.h)}else if(p.k!=='pdf')paper(g,p.k,p.h);
    Draw.paint(g,q,{picture:k=>{const i=pics.get(id+'/'+k);return i instanceof Promise?null:i}});
    if(canvas.turn_!==turn)return;canvas.width=w;canvas.height=h;canvas.getContext('2d').drawImage(c,0,0)} // a later draw on the same canvas wins
  function close(id){for(const [k,p] of [...pdfs])if(k.startsWith(id+'/')){pdfs.delete(k);p.then(x=>x.destroy(),()=>{})}for(const m of [mem,pics])for(const k of [...m.keys()])if(k.startsWith(id+'/'))m.delete(k)}
  return{take,list,draw,close,forget(){for(const id of books.keys())close(id);books.clear()},state:()=>JSON.parse(JSON.stringify([...books]))};
}
