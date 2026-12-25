// "Use this PC to sync my devices": two apps on one PC, a tablet (Java) and another PC: node home.js tempest classes webDir folderWithPdfs olderTempest
// olderTempest: the same, built with a lower Version in synchome/home.go
// Needs port 47931 free. On Linux the switch only exists with SOLLESS_SYNC_DIR.
const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),os=require('os'),{spawn,execSync}=require('child_process');const [,,exe,cls,web,P,older]=process.argv.map(x=>path.resolve(x));let bad=0;
const is=(n,a,b)=>{const g=JSON.stringify(a)===JSON.stringify(b);if(!g)bad++;console.log(g?'ok  ':'FAIL',n,g?'':JSON.stringify(a)+' wanted '+JSON.stringify(b))};
const until=async(n,f,w=12000)=>{const t=Date.now();let v;while(Date.now()-t<w){try{v=await f()}catch{v=0}if(v){console.log('ok  ',n,Date.now()-t,'ms');return v}await new Promise(r=>setTimeout(r,60))}bad++;console.log('FAIL',n)};
const root=fs.mkdtempSync(path.join(os.tmpdir(),'thome-')),run=[],S=root+'/Solless Sync',env={...process.env,SOLLESS_SYNC_DIR:S};
const hello=()=>fetch('http://127.0.0.1:47931/hello').then(r=>r.json()).catch(()=>null),servers=()=>execSync('pgrep -f -- "-sync-home$" || true')+'';
(async()=>{const b=await chromium.launch();
const start=(c,a,e)=>new Promise(r=>{const p=spawn(c,a,{env:e});run.push(p);p.stderr.on('data',x=>/Picked/.test(x)||console.log(''+x));p.stdout.once('data',x=>r([p,(''+x).trim()]))});
const dev=async(name,kind,prog=exe)=>{const d=root+'/'+name;fs.mkdirSync(d,{recursive:true});const [proc,url]=kind==='droid'?await start('java',['-cp',cls,'app.solless.tempest.Fake',d,web],process.env):await start(prog,['-data',d,'-copies',d+'/docs','-no-window'],kind==='pc'?env:process.env);
 const c=await b.newContext({viewport:{width:900,height:1000}}),p=await c.newPage();p.setDefaultTimeout(6000);p.on('pageerror',e=>{bad++;console.log('FAIL error',name,e.message)});if(kind==='droid')await p.addInitScript(require('./bridge.js'));await p.goto(url);await p.waitForSelector('body[data-ready]');
 return{p,d,proc,close:async()=>{await c.close();proc.kill()},books:()=>fs.existsSync(d+'/notebooks')?fs.readdirSync(d+'/notebooks').length:0,shot:n=>p.screenshot({path:n+'.png'}),state:()=>p.textContent('#sync'),pick:t=>p.click(`.list button:text("${t}")`)}};
try{
const A=await dev('one','pc'),before=await hello();is('port is free, and nothing runs by itself',[before,servers()],[null,'']);
await A.p.setInputFiles('#file',P+'/odd.pdf');await A.p.waitForSelector('#desk:not([hidden])');await A.p.click('#back');
await A.p.click('#sync');await A.p.waitForSelector('#ask .list');await A.shot('h-1');await A.pick('Use this PC');await A.shot('h-2');await A.p.click('#ask .fill');await A.p.waitForSelector('.secret');await A.shot('h-3');const words=await A.p.textContent('.secret');await A.p.click('#ask .fill');await until('this PC synced',async()=>await A.state()==='Synced');is('by its own server',(await hello()).home,true);
// the tablet finds it without an address
const T=await dev('tablet','droid');await T.p.click('#sync');await T.p.waitForSelector('#ask .list');await T.shot('h-4');is('no such switch on a tablet',await T.p.locator('button:text("Use this PC")').count(),0);await T.pick('Another device');await until('found by itself',async()=>/:47931$/.test(await T.p.inputValue('#saddr')));await T.p.fill('#swords',words);await T.shot('h-5');const at=await T.p.inputValue('#saddr');await T.p.click('#ask .fill');await until('tablet has the notebook',()=>T.books()===1);
// so does another PC, which sees it from outside
const L=await dev('laptop');await L.p.click('#sync');await L.pick('Another device');await until('found by a PC',async()=>/:47931$/.test(await L.p.inputValue('#saddr')));await L.p.fill('#swords',words);await L.p.click('#ask .fill');await until('laptop has it',()=>L.books()===1);
// a second app on the same PC joins the same server
const N=await dev('two','pc');await N.p.click('#sync');await N.p.waitForSelector('#ask .list');await N.pick('Join in');await N.shot('h-6');await N.p.fill('#swords',words.replace(/^\w+/,'able'));await N.p.click('#ask .fill');await until('wrong words',()=>N.p.isVisible('.bad:has-text("doesn’t know")'));await N.p.fill('#swords',words);await N.p.click('#ask .fill');await until('second app has it',()=>N.books()===1);is('one server',servers().trim().split('\n').length,1);
// closing the app doesn't stop it; starting again doesn't start another
await A.close();await N.close();await new Promise(r=>setTimeout(r,1500));is('goes on when the apps are closed',(await hello())?.home,true);
await T.p.click('#fresh');await T.p.fill('#newname','From the tablet');await T.p.click('#ask .fill');await T.p.waitForSelector('#desk:not([hidden])');await until('laptop gets it meanwhile',()=>L.books()===2);
const A2=await dev('one','pc');await until('caught up',()=>A2.books()===2);await new Promise(r=>setTimeout(r,1500));is('still one',servers().trim().split('\n').length,1);
// killed (a restart): the app brings it back
execSync('pkill -9 -f -- "-sync-home$" || true');await until('noticed',async()=>await T.state()==='Not synced'||!await hello());await A2.close();const A3=await dev('one','pc');await until('back with the app',async()=>(await hello())?.home);await until('tablet synced again',async()=>await T.state()==='Synced',40000);
// an older copy is replaced
{await A3.p.click('#sync');await A3.pick('Stop using this PC');await A3.p.click('#ask .fill');await until('off',async()=>!servers()&&await A3.state()==='Sync');await A3.p.waitForTimeout(300);await A3.close();
 const O=await dev('one','pc',older);await O.p.click('#sync');await O.pick('Use this PC');await O.p.fill('#swords',words);await O.p.click('#ask .fill');await until('on again with the same words',async()=>await O.state()==='Synced');is('an older one',(await hello()).version,'1.0.9');const old=servers();await O.close();const A4=await dev('one','pc');
 await until('replaced by a newer copy',()=>servers()&&servers()!==old&&servers().trim().split('\n').length===1);await until('answers',async()=>(await hello())?.version==='1.1.0');
 await until('and synced',async()=>await A4.state()==='Synced',30000);await A4.p.click('#sync');await A4.p.waitForSelector('#ask .list');await A4.shot('h-7');await A4.pick('My other devices');await A4.shot('h-8');await A4.p.click('#ask button:text("Done")');
 // its memory is lost: the app knows the code itself
 execSync('pkill -9 -f -- "-sync-home$" || true');fs.rmSync(S+'/spaces',{recursive:true});await A4.close();const A5=await dev('one','pc');await until('says so',async()=>await A5.state()==='Sync has stopped',40000);await A5.p.click('#sync');await A5.pick('Give it my words again');await until('given again, without a code',async()=>await A5.state()==='Synced',20000);
 // off
 await A5.p.click('#sync');await A5.pick('Stop using this PC');await A5.p.click('#ask .fill');await until('turned off',async()=>!await hello()&&!servers());await until('its copy is gone',()=>!fs.existsSync(S+'/Solless Sync'));is('what it kept is not',fs.existsSync(S+'/spaces'),true);await until('says Sync',async()=>await A5.state()==='Sync');
 const N2=await dev('two','pc');await new Promise(r=>setTimeout(r,2500));is('stays off',[servers(),await N2.state()],['','Not synced']);await N2.p.click('#sync');await N2.p.waitForSelector('#ask .list');await N2.shot('h-9');await N2.pick('Turn it on again');await until('on again from the other app',async()=>await N2.state()==='Synced',20000);
 // the address changed: the laptop typed one that no longer answers
 await L.p.evaluate(()=>{pref.set('sync',{...pref.get('sync'),address:'http://127.0.0.9:47931',last:'http://127.0.0.9:1'});pref.now()});await L.p.waitForTimeout(500);await L.p.reload();await until('found under its new address',async()=>await L.state()==='Synced',20000);is('and remembered',await L.p.evaluate(()=>/:47931$/.test(pref.get('sync').last)),true);
 // something pretending to be a server
 const fake=await A5.p.evaluate(()=>1)&&require('http').createServer((q,r)=>{r.setHeader('x-time',Date.now());r.end('{"seq":0,"from":0,"items":[]}')}).listen(47990);is('a pretender is not believed',await L.p.evaluate(async()=>{const c=pref.get('sync'),s=await Sync.open({address:'127.0.0.1:1',words:c.words,net});return[await s.seek([],async()=>['127.0.0.1:47990']),s.address]}),[false,'http://127.0.0.1:1']);fake.close()}
}catch(e){bad++;console.log('FAIL',e.message.slice(0,600))}
await b.close();execSync('pkill -f -- "-sync-home$" || true');for(const p of run)p.kill();console.log(bad?bad+' failed':'all passed');process.exit(bad?1:0)})();
