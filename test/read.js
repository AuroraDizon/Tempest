// Handwriting to words, in the real app: node read.js path/to/tempest [channel, such as msedge]
// Windows reads by itself. With TEMPEST_READER=model (always so on Linux) it's the model; put its files in
// the folder READER, or they are downloaded (about 83 MB).
const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),os=require('os'),{spawn}=require('child_process');let bad=0;
const is=(n,a,b)=>{const g=JSON.stringify(a)===JSON.stringify(b);if(!g)bad++;console.log(g?'ok  ':'FAIL',n,g?'':JSON.stringify(a)+' wanted '+JSON.stringify(b))};
const INK=JSON.parse(fs.readFileSync(path.join(__dirname,'ink.json'))),model=process.env.TEMPEST_READER==='model'||process.platform!=='win32';
const letters=s=>s.toLowerCase().replace(/[^a-z]/g,'');
function off(a,b){const d=[...Array(b.length+1).keys()];for(let i=1;i<=a.length;i++){let p=d[0];d[0]=i;for(let j=1;j<=b.length;j++){const t=d[j];d[j]=Math.min(d[j]+1,d[j-1]+1,p+(a[i-1]!==b[j-1]));p=t}}return d[b.length]}
(async()=>{
  const d=fs.mkdtempSync(path.join(os.tmpdir(),'tempest-')),j=spawn(path.resolve(process.argv[2]),['-data',d+'/data','-copies',d+'/copies','-no-window']);j.stderr.on('data',x=>console.log(''+x));
  const url=await new Promise(r=>j.stdout.once('data',x=>r((''+x).trim())));if(process.env.READER)fs.cpSync(process.env.READER,d+'/data/reader',{recursive:true});
  const b=await chromium.launch({channel:process.argv[3]}),c=await b.newContext({viewport:{width:1300,height:900},locale:'en-US'}),p=await c.newPage();await c.grantPermissions(['clipboard-read','clipboard-write']);p.setDefaultTimeout(180000);
  p.on('pageerror',e=>{bad++;console.log('FAIL error',e.message)});p.on('console',m=>/error|warn/.test(m.type())&&!/404/.test(m.text())&&console.log(m.type(),m.text().slice(0,300)));
  const write=(ls,dy=0)=>p.evaluate(([ls,dy])=>{const s=document.querySelector('.sheet.on'),r=s.getBoundingClientRect(),k=r.width/1000,f=(t,x,y)=>s.dispatchEvent(new PointerEvent(t,{pointerId:9,pointerType:'pen',pressure:.5,clientX:r.left+x*k,clientY:r.top+(y+dy)*k,bubbles:true,button:0,buttons:1}));
    for(const q of ls){f('pointerdown',q[0],q[1]);for(let i=2;i<q.length;i+=2)f('pointermove',q[i],q[i+1]);f('pointerup',q.at(-2),q.at(-1))}},[ls,dy]);
  const B=()=>d+'/data/notebooks/'+fs.readdirSync(d+'/data/notebooks')[0],ink=()=>{const f=B()+'/pages';return fs.readFileSync(f+'/'+fs.readdirSync(f)[0],'utf8')},book=()=>JSON.parse(fs.readFileSync(B()+'/notebook.json'));
  const got=()=>p.$$eval('.read textarea',l=>l.map(e=>e.value)),done=()=>p.waitForFunction(()=>document.querySelector('.read')&&document.querySelector('#pages .acts'));
  const near=(n,a,b)=>{const e=b.reduce((t,s,i)=>t+off(letters(a[i]||''),letters(s)),0),all=b.reduce((t,s)=>t+letters(s).length,0);console.log('    ',e+' of '+all+' letters wrong',e?JSON.stringify(a):'');if(a.length!==b.length||e>all*.1){bad++;console.log('FAIL',n)}else console.log('ok  ',n)};
  try{
    await p.goto(url);await p.waitForSelector('body[data-ready]');await p.click('#fresh');await p.fill('#newname','Log');await p.click('#ask .fill');await p.waitForSelector('#desk:not([hidden])');await p.click('#t-pen');
    // the lines out of order, and the second word of the first one put in last
    const L=INK.print,first=L[0].strokes,word=first.slice(3,8);
    await write(L[2].strokes);await write([...first.slice(0,3),...first.slice(8)]);await write(L[1].strokes);await write(word);await write(INK.joined[3].strokes);
    await p.waitForTimeout(900);const was=ink(),things=JSON.parse(was);is('every stroke has its times',things.every(s=>s.at>0&&s.d.length===s.p.length/3&&s.d.every((v,i)=>!i||v>=s.d[i-1])),true);
    await p.click('#more');await p.click('#menu button:has-text("Handwriting as text")');
    if(model&&!process.env.READER){await p.waitForSelector('#pages .edge');await p.screenshot({path:'r-get.png'});await p.click('#pages button:text("Download")')}
    let t=Date.now();await done();console.log('     read in',Date.now()-t,'ms');near('words',await got(),[...L.slice(0,3),INK.joined[3]].map(l=>l.text));await p.screenshot({path:'r-text.png'});
    await p.waitForTimeout(700);is('the handwriting is just as it was',ink(),was);is('words kept with the page',book().pages[0].text.length,4);
    // put right by hand, and that stays when more is written
    await p.fill('.read textarea >> nth=1','Remember to call Juniper on Sunday');await p.press('.read textarea >> nth=1','Tab');await p.evaluate(()=>document.activeElement.blur());
    await write(L[3].strokes,130);await p.waitForFunction(()=>document.querySelectorAll('.read textarea').length===5);await done();const now=await got();is('own words stay',now[1],'Remember to call Juniper on Sunday');near('new line',now.slice(4),[L[3].text]);
    is('and the ink only grew',JSON.stringify(JSON.parse((await p.waitForTimeout(700),ink())).slice(0,things.length)),JSON.stringify(things));
    await p.click('#pages button:text-is("Copy")');is('copied',(await p.evaluate(()=>navigator.clipboard.readText())).replaceAll('\r',''),now.join('\n'));
    await p.keyboard.press('Control+z');await p.waitForTimeout(100);
    await p.click('#pages button:text("Done")');await p.click('#back');await p.waitForSelector('#shelf:not([hidden])');await p.fill('#find','on sunday');await p.waitForSelector('#hits .wrote');is('found by what was written',await p.$$eval('#hits button',l=>l.map(e=>e.innerText.replace(/\s+/g,' '))),['Remember to call Juniper on Sunday page 1 of Log']);await p.screenshot({path:'r-find.png'});
    // the PDF copy carries strokes, times and words
    const pdf=d+'/copies/Log.pdf';for(let i=0;i<100&&!fs.existsSync(pdf);i++)await p.waitForTimeout(100);await p.waitForTimeout(1500);
    const back=await p.evaluate(async b64=>{const L=await pdfjs_();const doc=await L.getDocument({data:Uint8Array.from(atob(b64),c=>c.charCodeAt(0))}).promise,q=await fromPDF(doc);return{t:q.pages[0].text.map(l=>l.v),timed:q.pages[0].ink.every(s=>s.at&&s.d.length===s.p.length/3)};
      function pdfjs_(){return new Promise(r=>{if(window.pdfjsLib)return r(pdfjsLib);const s=document.createElement('script');s.src='vendor/pdf.min.js';s.onload=()=>{pdfjsLib.GlobalWorkerOptions.workerSrc='vendor/pdf.worker.min.js';r(pdfjsLib)};document.head.append(s)})}},fs.readFileSync(pdf).toString('base64'));
    is('the PDF brings it all back',[back.t[1],back.timed],['Remember to call Juniper on Sunday',true]);
  }catch(e){bad++;console.log('FAIL',e.message.slice(0,900));await p.screenshot({path:'r-stuck.png'})}
  await b.close();j.kill();console.log(bad?bad+' failed':'all passed');process.exit(bad?1:0)})();
