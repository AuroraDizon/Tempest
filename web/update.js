// Updates by way of the home server, shared by Tempest and Neptune (synchome/apps.go and fresh.go; Fresh.java on Android).
// The app around the page fetches and checks a new version by itself; here it's only offered.
//   const u=Updates({version,toast(text,label,act),save,changed})   save(): everything written is on disk when it's done
//   u.look(address)   whenever the home server answers; it asks at most once an hour
//   u.ready           the version that's waiting, or ''
//   u.now()           goes over to it
const Updates=({version,toast,save,changed=()=>{}})=>{
  let ready='',last=0,busy=false,told='';
  const page=async(q,m='POST')=>{const r=await fetch('/_update'+q,{method:m});if(!r.ok)throw Error('failed');return r.json()};
  const droid=address=>new Promise(k=>{const id=++askedN;asked.set(id,k);Droid.fresh(id,address)});
  async function look(address,force){
    if(!address||busy||!force&&Date.now()-last<36e5)return;last=Date.now();busy=true;
    try{const s=Droid?Droid.fresh&&await droid(address):await page('?do=look&at='+encodeURIComponent(address));if(s?.error)console.warn('update:',s.error);
      if((s?.ready||'')!==ready){ready=s?.ready||'';changed()}if(ready&&told!==ready){told=ready;toast('Version '+ready+' is ready.','Update',now)}}
    catch(e){console.warn('update:',e.message)}finally{busy=false}}
  async function now(){
    if(!ready)return;try{await save()}catch(e){return toast('Something couldn’t be saved, so the update waits.')}
    if(Droid){const a=Droid.freshInstall();return toast(a==='allow'?'Allow it to install updates here, then come back and press Update again.':a==='ok'?'Updating. If it closes, open it again.':'The update couldn’t be installed.')}
    try{await page('?do=now')}catch{return toast('The update couldn’t be installed.')}
    toast('Updating…');for(let i=0;i<120;i++){await new Promise(r=>setTimeout(r,500));let s;try{s=await page('','GET')}catch{continue}
      if(s.now!==version)return location.reload();if(s.error){ready='';changed();return toast(s.error)}}}
  return{look,now,get ready(){return ready}}};
