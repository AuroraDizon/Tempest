// Reads handwriting where the system has no reader of its own (Linux): TrOCR, a small model by Microsoft
// (MIT license), run by ONNX Runtime. It looks at a picture, so each line is drawn from its strokes.
// The files come from /_reader/, where Tempest keeps them after the one download (readmodel.go).
const F='/_reader/',N=384,END=2;
let ready;
const start=()=>ready??=(async()=>{
  importScripts(F+'ort.wasm.min.js');
  ort.env.wasm.numThreads=1;ort.env.wasm.wasmPaths={mjs:F+'ort-wasm-simd-threaded.mjs',wasm:F+'ort-wasm-simd-threaded.wasm'};
  const open=async f=>ort.InferenceSession.create(new Uint8Array(await(await fetch(F+f)).arrayBuffer()),{executionProviders:['wasm']});
  const t=await(await fetch(F+'tokenizer.json')).json();
  return{see:await open('encoder.onnx'),say:await open('decoder.onnx'),vocab:t.model.vocab.map(v=>v[0])}})().catch(e=>{ready=null;throw e});

function picture(line){
  let a=1e9,b=1e9,c=-1e9,d=-1e9;for(const s of line)for(let i=0;i<s.length;i+=3){a=Math.min(a,s[i]);c=Math.max(c,s[i]);b=Math.min(b,s[i+1]);d=Math.max(d,s[i+1])}
  const m=Math.max(6,(d-b)*.18);a-=m;b-=m;c+=m;d+=m;
  const h=N,w=Math.min(6000,Math.max(N,Math.round(h*(c-a)/(d-b)))),k=h/(d-b),big=new OffscreenCanvas(w,h),g=big.getContext('2d');
  g.fillStyle='#fff';g.fillRect(0,0,w,h);g.setTransform(w/(c-a),0,0,k,-a*w/(c-a),-b*k);g.strokeStyle='#222';g.lineWidth=(d-b)*.055;g.lineCap=g.lineJoin='round';
  for(const s of line){g.beginPath();g.moveTo(s[0],s[1]);g.lineTo(s[0]+.1,s[1]);for(let i=3;i<s.length;i+=3)g.lineTo(s[i],s[i+1]);g.stroke()}
  const o=new OffscreenCanvas(N,N),q=o.getContext('2d');q.imageSmoothingQuality='high';q.drawImage(big,0,0,N,N);
  const p=q.getImageData(0,0,N,N).data,out=new Float32Array(3*N*N);for(let i=0;i<N*N;i++)for(let j=0;j<3;j++)out[j*N*N+i]=p[i*4+j]/127.5-1;
  return new ort.Tensor('float32',out,[1,3,N,N])}

async function read(m,line){
  const seen=Object.values(await m.see.run({pixel_values:picture(line)}))[0],ids=[END];
  while(ids.length<96){
    const r=await m.say.run({input_ids:new ort.Tensor('int64',BigInt64Array.from(ids,BigInt),[1,ids.length]),encoder_hidden_states:seen}),l=r.logits??Object.values(r)[0],size=l.dims[2],from=l.data.length-size;
    let best=0;for(let i=1;i<size;i++)if(l.data[from+i]>l.data[from+best])best=i;
    for(const x of Object.values(r))x.dispose?.();
    if(best===END)break;ids.push(best)}
  return ids.slice(1).filter(i=>i>3).map(i=>m.vocab[i]??'').join('').replaceAll('\u2581',' ').trim()}

let line=Promise.resolve();
onmessage=e=>{const {id,lines}=e.data;line=line.then(async()=>{try{const m=await start(),out=[];for(const l of lines)out.push(await read(m,l));postMessage({id,out})}catch(e){postMessage({id,error:String(e?.message||e)})}})};
