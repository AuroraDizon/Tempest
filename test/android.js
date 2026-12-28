// The Android side of the pages, with Shelf.java doing the saving: node android.js webDir classesDir some.pdf
const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),os=require('os'),{spawn,execFileSync}=require('child_process');const [,,web,cls,PDF]=process.argv;let bad=0;
const is=(n,a,b)=>{const g=JSON.stringify(a)===JSON.stringify(b);if(!g)bad++;console.log(g?'ok  ':'FAIL',n,g?'':JSON.stringify(a)+' wanted '+JSON.stringify(b))};
(async()=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),'tempest-')),j=spawn('java',['-cp',cls,'app.solless.tempest.Fake',d,path.resolve(web)]);const url=await new Promise(r=>j.stdout.once('data',x=>r((''+x).trim())));
const b=await chromium.launch(),c=await b.newContext({viewport:{width:800,height:1280},hasTouch:true,isMobile:true}),p=await c.newPage();p.setDefaultTimeout(6000);p.on('pageerror',e=>{bad++;console.log('FAIL error',e.message)});p.on('console',m=>/error|warn/.test(m.type())&&!/404/.test(m.text())&&console.log(m.type(),m.text().slice(0,300)));
await p.addInitScript(require('./bridge.js'));
try{await p.goto(url);await p.waitForSelector('body[data-ready]');
const big=path.join(d,'big.pdf');execFileSync('python3',['-c',`from reportlab.pdfgen import canvas
import os,zlib
c=canvas.Canvas(${JSON.stringify(big)})
from PIL import Image
Image.frombytes('RGB',(1200,900),os.urandom(1200*900*3)).save(${JSON.stringify(d+'/n.png')})
for i in range(3):c.drawImage(${JSON.stringify(d+'/n.png')},50,300,400,300);c.drawString(80,700,'Page %d'%i);c.showPage()
c.save()`]);console.log('size',fs.statSync(big).size);
await p.setInputFiles('#file',big);await p.waitForSelector('#desk:not([hidden])');await p.waitForTimeout(500);const id=fs.readdirSync(d+'/notebooks')[0],B=d+'/notebooks/'+id;is('PDF arrived whole',fs.readFileSync(B+'/files/original.pdf').equals(fs.readFileSync(big)),true);
const pen=(y,n=1)=>p.evaluate(([y,n])=>{const s=document.querySelector('.sheet.on'),f=(t,x,y)=>s.dispatchEvent(new PointerEvent(t,{pointerId:9,pointerType:'pen',pressure:.5,clientX:x,clientY:y,bubbles:true,button:0,buttons:1}));for(let k=0;k<n;k++){f('pointerdown',200,y+k*4);for(let i=0;i<20;i++)f('pointermove',200+i*9,y+k*4+i*2);f('pointerup',380,y+k*4+40)}},[y,n]);
await p.tap('#t-pen');await pen(200);const ink=()=>{const f=fs.readdirSync(B+'/pages').map(n=>JSON.parse(fs.readFileSync(B+'/pages/'+n))).map(x=>x.length);return f.reduce((a,b)=>a+b)};
await p.evaluate(()=>tempestHide());is('saved at once when leaving',ink(),1);
await p.tap('#t-pic');await p.tap('.list button:text("Paste")');await p.waitForSelector('.sel');await p.waitForTimeout(500);is('copied picture',[ink(),fs.readdirSync(B+'/pics').length],[2,1]);
await p.tap('#more');await p.screenshot({path:'a-menu.png'});await p.tap('#menu button:has-text("Full screen")');await p.tap('#more');await p.tap('#menu button:has-text("Share as a PDF")');await p.waitForFunction(()=>log.includes('share'),null,{timeout:15000});is('handed over',await p.evaluate(()=>log),['full true','share']);
const o=fs.readFileSync(d+'/docs/big.pdf');is('copy whole',/Pages:\s+3\b/.test(execFileSync('pdfinfo',[d+'/docs/big.pdf'])+''),true);
is('back: full screen, notebook, out',await p.evaluate(()=>[tempestBack(),tempestBack(),0]),[true,true,0]);await p.waitForSelector('#books li');await p.waitForTimeout(500);is('back at the shelf',await p.evaluate(()=>tempestBack()),false);await p.screenshot({path:'a-shelf.png'});
await p.tap('#books li button');await p.waitForSelector('#desk:not([hidden])');await p.waitForTimeout(300);await pen(400,3);await p.evaluate(()=>tempestHide());is('writes again',ink(),5);
await p.reload();await p.waitForSelector('body[data-ready]');await p.waitForTimeout(500);is('kept',await p.inputValue('#name'),'big');
}catch(e){bad++;console.log('FAIL',e.message.slice(0,900));await p.screenshot({path:'a-stuck.png'})}
await b.close();j.kill();console.log(bad?bad+' failed':'all passed');process.exit(bad?1:0)})();
