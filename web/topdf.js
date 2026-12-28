// Makes an ordinary PDF with the writing on it. The writing is drawn as lines, not as a picture, so it
// stays sharp. The notebook itself travels inside as attachments, so Tempest can open the PDF on
// another device and everything can still be moved, erased and changed.
const need=(src,name)=>need[src]??=new Promise((r,j)=>{const s=document.createElement('script');s.src=src;s.onload=()=>r(window[name]);s.onerror=()=>{delete need[src];j(Error('missing '+src))};document.head.append(s)});
const num=n=>{const s=n.toFixed(2);return s.includes('.')?s.replace(/\.?0+$/,''):s};
// the little part of a canvas that the drawing code uses, written down as PDF instead
class Ink{
  constructor(){this.out=['1 J 1 j'];this.pics=[];this.font_='';this.multiply=false;this.state={};this.lineWidth=1;this.lineCap=this.lineJoin='round';this.strokeStyle=this.fillStyle='#000000';this.globalCompositeOperation='source-over';this.texts=false}
  op(...a){this.out.push(a.map(x=>typeof x==='number'?num(x):x).join(' '))}
  put(k,v,s){if(this.state[k]!==v){this.state[k]=v;this.out.push(s)}}
  color(c,o){const m=/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c)||[0,'00','00','00'];return m.slice(1,4).map(h=>(parseInt(h,16)/255).toFixed(3)).join(' ')+' '+o}
  look(fill){this.put('m',this.globalCompositeOperation,this.globalCompositeOperation==='multiply'?'/Mul gs':'/Nor gs');if(fill)this.put('f',this.fillStyle,this.color(this.fillStyle,'rg'));else{this.put('s',this.strokeStyle,this.color(this.strokeStyle,'RG'));this.put('w',this.lineWidth,num(this.lineWidth)+' w');const c={butt:0,round:1,square:2}[this.lineCap];this.put('c',c,c+' J')}}
  beginPath(){this.path=[]}
  moveTo(x,y){this.path.push(num(x)+' '+num(y)+' m');this.at=[x,y]}
  lineTo(x,y){this.path.push(num(x)+' '+num(y)+' l');this.at=[x,y]}
  quadraticCurveTo(a,b,x,y){const [p,q]=this.at;this.path.push([p+(a-p)*2/3,q+(b-q)*2/3,x+(a-x)*2/3,y+(b-y)*2/3,x,y].map(num).join(' ')+' c');this.at=[x,y]}
  arc(x,y,r){this.ellipse(x,y,r,r)} // whole circles are all that's drawn
  ellipse(x,y,a,b){const k=.5523;this.moveTo(x+a,y);for(const c of [[x+a,y+k*b,x+k*a,y+b,x,y+b],[x-k*a,y+b,x-a,y+k*b,x-a,y],[x-a,y-k*b,x-k*a,y-b,x,y-b],[x+k*a,y-b,x+a,y-k*b,x+a,y]])this.path.push(c.map(num).join(' ')+' c')}
  stroke(){this.look(false);this.out.push(...this.path,'S')}
  fill(){this.look(true);this.out.push(...this.path,'f')}
  fillRect(x,y,w,h){this.look(true);this.op(x,y,w,h,'re f')}
  strokeRect(x,y,w,h){this.look(false);this.op(x,y,w,h,'re S')}
  drawImage(b,x,y,w,h){this.look(true);let i=this.pics.indexOf(b);if(i<0)i=this.pics.push(b)-1;this.op('q',w,0,0,-h,x,y+h,'cm /P'+i,'Do Q')}
  set font(f){this.font_=f}get font(){return this.font_}
  fillText(t,x,y){if(!t)return;const z=+/([\d.]+)px/.exec(this.font_)[1];
    if([...t].every(c=>this.face.has(c.codePointAt(0)))){this.look(true);this.texts=true;this.op('BT /F1',z,'Tf 1 0 0 -1',x,y,'Tm',this.face.font.encodeText(t).toString(),'Tj ET');return}
    // letters the font doesn't have: a sharp picture of the words
    const c=document.createElement('canvas'),g=c.getContext('2d'),k=3;g.font=this.font_;const w=Math.ceil(g.measureText(t).width)+z;c.width=w*k;c.height=Math.ceil(z*1.6)*k;g.scale(k,k);g.font=this.font_;g.fillStyle=this.fillStyle;g.fillText(t,z/2,z*1.1);this.drawImage(c,x-z/2,y-z*1.1,w,c.height/k)}
}
const bytes=async b=>new Uint8Array(await b.arrayBuffer()),shot=(c,t,q)=>new Promise(r=>c.toBlob(r,t,q));
// help: {pdf, pic, paint, under, base} from app.js
async function toPDF(d,help){
  const L=await need('vendor/pdf-lib.min.js','PDFLib'),fk=await need('vendor/fontkit.min.js','fontkit'),{PDFName:N}=L;
  const srcs=new Map(),read=async k=>{if(!srcs.has(k))srcs.set(k,(async()=>{const b=await bytes(await blobOf(k?d.files[k]:d.file));let doc=null;try{doc=await L.PDFDocument.load(b,{updateMetadata:false})}catch(e){console.warn('drawn as pictures:',e.message)}return{b,doc}})());return srcs.get(k)};
  // When the PDF still has all of its pages in order, write on the PDF itself: its links and contents stay.
  const own=d.pages.filter(p=>p.k==='pdf'),key=own[0]?.src||'';let out=null,kept=false;
  if(own.length&&own.every((p,i)=>(p.src||'')===key&&p.n===i+1)){const s=await read(key);if(s.doc&&s.doc.getPageCount()===own.length){out=await L.PDFDocument.load(s.b,{updateMetadata:false});kept=true}}
  out??=await L.PDFDocument.create();
  out.registerFontkit(fk);const raw=await(await fetch('fonts/garamond.ttf')).arrayBuffer();let font=null;const has=new Set(fk.create(new Uint8Array(raw)).characterSet);
  const face={get font(){return font},has:c=>has.has(c)};font=await out.embedFont(raw,{subset:false,features:{liga:false,clig:false,dlig:false}});
  const images=new Map(),image=async(b,from)=>{if(!images.has(b))images.set(b,(async()=>{const blob=from??await shot(b,'image/png'),a=await bytes(blob);return a[0]===0x89?out.embedPng(a):out.embedJpg(a)})());return images.get(b)};
  let i=0;for(const p of d.pages){
    let page,m;const g=new Ink();g.face=face;const from=new Map();
    for(const id of new Set([...p.ink.filter(s=>s.t==='img').map(s=>s.pic),...(p.k==='pic'?[p.pic]:[])])){const b=await help.pic(d,id);if(b)from.set(b,await blobOf(d.pics[id]))}
    const src=p.k==='pdf'&&await read(p.src||'');
    if(src&&src.doc){
      if(kept)page=out.getPage(i);else{[page]=await out.copyPages(src.doc,[p.n-1]);out.addPage(page)}
      // from our 1000 wide page, y downwards, to the PDF's own directions, whichever way it's turned
      const v=(await(await help.pdf(d,p.src)).getPage(p.n)).getViewport({scale:1}),[a,b,c,e,x,y]=v.transform,k=v.width/1000,t=a*e-b*c;
      m=[k*e/t,-k*b/t,-k*c/t,k*a/t,(c*y-e*x)/t,(b*x-a*y)/t];
    }else{
      const k=.612,h=p.h*k;page=kept?out.insertPage(i,[612,h]):out.addPage([612,h]);m=[k,0,0,-k,0,h];
      if(src){const c=document.createElement('canvas');await help.base(d,p,c,2000);const j=await shot(c,'image/jpeg',.88);from.set(c,j);g.drawImage(c,0,0,1000,p.h)}else await help.under(g,d,p);
    }
    i++;
    help.paint(g,d,p);if(g.out.length<2)continue;
    const res={ExtGState:{Mul:{Type:'ExtGState',BM:'Multiply'},Nor:{Type:'ExtGState',BM:'Normal'}}};if(g.texts)res.Font={F1:font.ref};
    if(g.pics.length){res.XObject={};for(const [j,b] of g.pics.entries())res.XObject['P'+j]=(await image(b,from.get(b))).ref}
    const form=out.context.flateStream(g.out.join('\n'),{Type:'XObject',Subtype:'Form',BBox:[0,0,1000,p.h],Matrix:m,Resources:res}),name=page.node.newXObject('Tempest',out.context.register(form));
    page.node.normalize();page.node.wrapContentStreams(out.context.register(out.context.contentStream([L.pushGraphicsState()])),out.context.register(out.context.contentStream([L.popGraphicsState()])));
    page.node.addContentStream(out.context.register(out.context.contentStream([L.pushGraphicsState(),L.drawObject(name),L.popGraphicsState()])));
  }
  const at=(b,name,mimeType)=>out.attach(b,name,{mimeType,description:'Part of a Tempest notebook'});
  const {file,files,pics,copied,cover,gone,used,...rest}=d,used_=new Set(d.pages.flatMap(p=>[p.pic,...p.ink.map(s=>s.pic)]).filter(Boolean));
  const inside={tempest:1,...rest,file:!!file,files:[],pics:[]};
  if(file)await at((await read('')).b,'tempest-original.pdf','application/pdf');
  for(const k of new Set(d.pages.map(p=>p.src).filter(Boolean))){inside.files.push(k);await at((await read(k)).b,`tempest-file-${k}.pdf`,'application/pdf')}
  for(const k of used_)if(d.pics?.[k]){inside.pics.push(k);const b=await blobOf(d.pics[k]);await at(await bytes(b),`tempest-pic-${k}.${ext(b)}`,b.type)}
  await at(new TextEncoder().encode(JSON.stringify(inside)),'tempest.json','application/json');
  if(!kept){out.setTitle(d.name);out.setProducer('Tempest');out.setCreator('Tempest')}
  return new Blob([await out.save({objectsPerTick:40})],{type:'application/pdf'});
}
// the notebook inside a PDF made by Tempest, or null. What's in the file is checked before it's used.
async function fromPDF(p){
  const a=await p.getAttachments();if(!a)return null;const by=new Map(Object.values(a).map(x=>[x.filename,x.content]));if(!by.has('tempest.json'))return null;
  try{const j=JSON.parse(new TextDecoder().decode(by.get('tempest.json')));if(j.tempest!==1||!j.pages?.length)return null;
    const id=v=>{if(typeof v!=='string'||!/^[A-Za-z0-9-]{1,40}$/.test(v))throw Error('id');return v},n=(v,d=0)=>Number.isFinite(v)?v:d,col=c=>/^#[0-9a-f]{6}$/i.test(c)?c:'#14233f',str=(s,k=200)=>String(s??'').slice(0,k);
    const thing=s=>{const q={t:s.t,id:id(s.id)};if(s.l!=null)q.l=id(s.l);if(s.t==='img')return{...q,x:n(s.x),y:n(s.y),w:n(s.w,10),h:n(s.h,10),pic:id(s.pic)};if(s.t==='txt')return{...q,x:n(s.x),y:n(s.y),z:n(s.z,28),c:col(s.c),v:str(s.v,1e5)};if((s.t==='pen'||s.t==='hi')&&Array.isArray(s.p)&&s.p.length>2&&s.p.length%3===0)return{...q,c:col(s.c),w:n(s.w,3),p:s.p.map(v=>n(v)),...(Array.isArray(s.nib)?{nib:[n(s.nib[0],45),Math.max(0,Math.min(1,n(s.nib[1],.1))),...(s.nib[2]?[1]:[])]}:{}),...(s.at>0&&Array.isArray(s.d)&&s.d.length===s.p.length/3?{at:n(s.at),d:s.d.map(v=>n(v))}:{})};return null};
    const pages=j.pages.map(p=>{const q={id:id(p.id),k:['pdf','pic','ruled','dots','grid','plain'].includes(p.k)?p.k:'plain',h:Math.max(100,Math.min(20000,n(p.h,1294))),ink:(p.ink||[]).map(thing).filter(Boolean)};if(p.n)q.n=n(p.n,1);for(const k of ['src','pic','on','from'])if(p[k])q[k]=id(p[k]);if(p.layers)q.layers=p.layers.map(l=>({id:id(l.id),name:str(l.name),...(l.off?{off:true}:{})}));if(Array.isArray(p.text))q.text=p.text.map(l=>({k:str(l.k,40),v:str(l.v,2000)}));if(p.tabs)q.tabs=p.tabs.map(t=>({name:str(t.name),c:col(t.c)}));return q});
    const d={id:id(j.id),name:str(j.name)||'Notebook',folder:str(j.folder),changed:n(j.changed),at:0,pages},get=(f,type)=>{const b=by.get(f);if(!b)throw Error('missing '+f);return new Blob([b],{type})};
    if(j.file)d.file=get('tempest-original.pdf','application/pdf');if(j.files?.length)d.files=Object.fromEntries(j.files.map(k=>[id(k),get(`tempest-file-${k}.pdf`,'application/pdf')]));
    if(j.pics?.length)d.pics=Object.fromEntries(j.pics.map(k=>[id(k),by.has(`tempest-pic-${k}.png`)?get(`tempest-pic-${k}.png`,'image/png'):get(`tempest-pic-${k}.jpg`,'image/jpeg')]));
    return d}catch(e){console.warn('not used:',e.message);return null}
}
