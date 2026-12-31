// Updates from the home server or the public releases on GitHub, shared by Tempest and Neptune (synchome/apps.go and fresh.go; Fresh.java on Android).
// The app around the page fetches and checks a new version by itself; here it's only offered.
//   const u=Updates({version,toast(text,label,act),save,changed})   save(): everything written is on disk when it's done
//   u.look(address)   whenever the home server answers; it asks at most once an hour. GitHub it asks by itself
//   u.ready           the version that's waiting, or ''
//   u.now()           goes over to it
//   u.check()         looks now, and says what it found; the button with the id newver, at the top of the app, does this
// A new version is offered in a small window of its own, once, and never while somebody is typing.
//   wanted()          may GitHub be asked too?
const Updates=({version,toast,save,changed=()=>{},wanted=()=>true})=>{
  let ready='',busy=false,told='',home='';const last=new Map();
  const page=async(q,m='POST')=>{const r=await fetch('/_update'+q,{method:m});if(!r.ok)throw Error('failed');return r.json()};
  const droid=(address,web)=>new Promise(k=>{const id=++askedN;asked.set(id,k);Droid.fresh(id,address,!!web)});
  async function look(address,force){
    home=address||home;const k=address||'',web=()=>force||wanted();if(busy||!force&&!home&&!wanted()||!force&&Date.now()-(last.get(k)||0)<36e5)return;last.set(k,Date.now());busy=true;address=home;
    try{const s=Droid?Droid.fresh&&await droid(address,web()):await page('?do=look&at='+encodeURIComponent(address)+(web()?'&public=1':''));if(s?.error)console.warn('update:',s.error);
      if((s?.ready||'')!==ready){ready=s?.ready||'';mark();changed()}if(ready&&told!==ready&&!force){told=ready;soon()}return s||{error:'none'}}
    catch(e){console.warn('update:',e.message);return{error:e.message}}finally{busy=false}}
  // the button at the top says so too
  const mark=()=>{const b=document.getElementById('newver');if(b){b.classList.toggle('news',!!ready);const t=ready?'Update to '+ready:'Check for updates';b.title=t;b.setAttribute('aria-label',t);if(b.dataset.icon===undefined)b.textContent=t}};
  let typed=0;addEventListener('keydown',()=>typed=Date.now(),true);
  const soon=()=>{if(!ready)return;if(Date.now()-typed<5000||document.hidden||document.querySelector('dialog[open]'))return setTimeout(soon,2000);offer()};
  function offer(){if(document.querySelector('.freshbox'))return;const d=document.createElement('dialog');d.className='ask freshbox';d.style.margin='auto';const h=document.createElement('h2'),p=document.createElement('p'),r=document.createElement('div'),b=(t,c,f)=>{const x=document.createElement('button');x.textContent=t;x.className=c;x.onclick=()=>{d.close();f&&f()};return x};h.textContent='Version '+ready+' is out';p.textContent='It’s here already and has been checked. '+(Droid?'Android asks you before it goes on.':'It opens again by itself in a moment.')+' Everything you wrote is saved first.';r.className='row';r.append(b('Update now','fill',now),b('Later','quiet edge'));d.append(h,p,r);d.onclose=()=>d.remove();document.body.append(d);d.showModal()}
  async function check(){if(ready)return offer();const b=document.getElementById('newver');if(b)b.disabled=true;let s;try{for(let i=0;busy&&i<40;i++)await new Promise(r=>setTimeout(r,250));s=await look('',true)}finally{if(b)b.disabled=false}
    if(ready)offer();else toast(s&&!s.error?'You have the newest version, '+version+'.':'The new version couldn’t be looked for. Is this device online?')}
  async function now(){
    if(!ready)return;try{await save()}catch(e){return toast('Something couldn’t be saved, so the update waits.')}
    if(Droid){const a=Droid.freshInstall();return toast(a==='allow'?'Allow it to install updates here, then come back and press Update again.':a==='ok'?'Updating. If it closes, open it again.':'The update couldn’t be installed.')}
    try{await page('?do=now')}catch{return toast('The update couldn’t be installed.')}
    toast('Updating…');for(let i=0;i<120;i++){await new Promise(r=>setTimeout(r,500));let s;try{s=await page('','GET')}catch{continue}
      if(s.now!==version)return location.reload();if(s.error){ready='';changed();return toast(s.error)}}}
  document.getElementById('newver')?.addEventListener('click',check);
  setTimeout(()=>look(''),6000);setInterval(()=>look(''),6*36e5);
  return{look,now,check,get ready(){return ready}}};
