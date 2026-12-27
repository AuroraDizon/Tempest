// Tempest.apk on an Android emulator that's already running, with ML Kit itself: node emulator.js path/to/adb
// (needs the internet, for ML Kit's language file). Install the APK first; it starts with nothing in it.
const {_android}=require('playwright'),fs=require('fs'),path=require('path'),{execFileSync}=require('child_process');const adb=(...a)=>execFileSync(process.argv[2],a)+'';let bad=0;
const is=(n,a,b)=>{const g=JSON.stringify(a)===JSON.stringify(b);if(!g)bad++;console.log(g?'ok  ':'FAIL',n,g?'':JSON.stringify(a)+' wanted '+JSON.stringify(b))};
const INK=JSON.parse(fs.readFileSync(path.join(__dirname,'ink.json'))),APP='app.solless.tempest';
(async()=>{
  adb('shell','am','force-stop',APP);adb('logcat','-c');const [d]=await _android.devices();d.setDefaultTimeout(30000);await d.shell('am start -n '+APP+'/.Main');
  const p=await(await d.webView({pkg:APP})).page();p.setDefaultTimeout(20000);p.on('pageerror',e=>{bad++;console.log('FAIL error',e.message)});
  const tap=s=>p.locator(s).evaluate(e=>e.click()),shot=n=>fs.writeFileSync(n,execFileSync(process.argv[2],['exec-out','screencap','-p'],{maxBuffer:1e8}));
  try{
    await p.waitForSelector('body[data-ready]');is('starts empty',await p.locator('#books li').count(),0);await tap('#fresh');await p.locator('#newname').evaluate(e=>e.value='Log');await tap('#ask .fill');await p.waitForSelector('#desk:not([hidden])');await tap('#t-pen');
    const L=[...INK.print.slice(0,2),INK.joined[2],INK.joined[3]];
    await p.evaluate(ls=>{const s=document.querySelector('.sheet'),r=s.getBoundingClientRect(),k=r.width/1000,f=(t,x,y)=>s.dispatchEvent(new PointerEvent(t,{pointerId:9,pointerType:'pen',pressure:.5,clientX:r.left+x*k,clientY:r.top+y*k,bubbles:true,button:0,buttons:1}));
      for(const q of ls){f('pointerdown',q[0],q[1]);for(let i=2;i<q.length;i+=2)f('pointermove',q[i],q[i+1]);f('pointerup',q.at(-2),q.at(-1))}},L.flatMap(l=>l.strokes));
    await p.waitForTimeout(800);const ink=()=>p.evaluate(async()=>{const id=JSON.parse(await(await fetch('/_data/')).text())[0];return(await fetch('/_data/'+id+'/ink')).text()}),was=await ink();
    await tap('#more');await tap('#menu button:has-text("Handwriting as text")');await p.waitForSelector('#pages .edge, .read');
    if(await p.locator('#pages button:text-is("Download")').count()){shot('r-android-get.png');console.log('    ',await p.locator('#pages .note').first().innerText());const t=Date.now();await tap('#pages button:text-is("Download")');await p.waitForFunction(()=>document.querySelector('.read')||/didn/.test(document.querySelector('#pages')?.innerText),null,{timeout:100000});console.log('     downloaded in',Date.now()-t,'ms')}
    await p.waitForSelector('#pages .acts');const got=await p.$$eval('.read textarea',l=>l.map(e=>e.value));is('ML Kit reads',got,L.map(l=>l.text));is('the handwriting is just as it was',await ink()===was&&was.length>1000,true);shot('r-android.png');
  }catch(e){bad++;console.log('FAIL',e.message.slice(0,700),await p.evaluate(()=>document.querySelector('#pages').innerText).catch(()=>''));shot('r-stuck.png')}
  console.log(adb('logcat','-d','-s','Tempest:*','AndroidRuntime:E').split('\n').slice(0,25).join('\n'));await d.close();console.log(bad?bad+' failed':'all passed');process.exit(bad?1:0)})();
