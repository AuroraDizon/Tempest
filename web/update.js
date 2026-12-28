// Updates from the home server or the public releases on GitHub, shared by Tempest and Neptune (synchome/apps.go and fresh.go; Fresh.java on Android).
// The app around the page fetches and checks a new version by itself; here it's only offered.
//   const u=Updates({version,toast(text,label,act),save,changed})   save(): everything written is on disk when it's done
//   u.look(address)   whenever the home server answers; it asks at most once an hour. GitHub it asks by itself
//   u.ready           the version that's waiting, or ''
//   u.now()           goes over to it
//   wanted()          may GitHub be asked too?
const Updates=({version,toast,save,changed=()=>{},wanted=()=>true})=>{
  let ready='',busy=false,told='',home='';const last=new Map();
  const page=async(q,m='POST')=>{const r=await fetch('/_update'+q,{method:m});if(!r.ok)throw Error('failed');return r.json()};
  const droid=address=>new Promise(k=>{const id=++askedN;asked.set(id,k);Droid.fresh(id,address,!!wanted())});
  async function look(address,force){
    home=address||home;const k=address||'';if(busy||!home&&!wanted()||!force&&Date.now()-(last.get(k)||0)<36e5)return;last.set(k,Date.now());busy=true;address=home;
    try{const s=Droid?Droid.fresh&&await droid(address):await page('?do=look&at='+encodeURIComponent(address)+(wanted()?'&public=1':''));if(s?.error)console.warn('update:',s.error);
      if((s?.ready||'')!==ready){ready=s?.ready||'';changed()}if(ready&&told!==ready){told=ready;toast('Version '+ready+' is ready.','Update',now)}}
    catch(e){console.warn('update:',e.message)}finally{busy=false}}
  async function now(){
    if(!ready)return;try{await save()}catch(e){return toast('Something couldn’t be saved, so the update waits.')}
    if(Droid){const a=Droid.freshInstall();return toast(a==='allow'?'Allow it to install updates here, then come back and press Update again.':a==='ok'?'Updating. If it closes, open it again.':'The update couldn’t be installed.')}
    try{await page('?do=now')}catch{return toast('The update couldn’t be installed.')}
    toast('Updating…');for(let i=0;i<120;i++){await new Promise(r=>setTimeout(r,500));let s;try{s=await page('','GET')}catch{continue}
      if(s.now!==version)return location.reload();if(s.error){ready='';changed();return toast(s.error)}}}
  setTimeout(()=>look(''),6000);setInterval(()=>look(''),6*36e5);
  return{look,now,get ready(){return ready}}};
