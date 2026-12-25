// The parts only the real app has: files on disk, the PDF copy, opening a copy again. node real.js path/to/tempest folderWithPdfs
const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),os=require('os'),{spawn,execFileSync}=require('child_process');const exe=path.resolve(process.argv[2]),P=path.resolve(process.argv[3]);let bad=0;
const is=(n,a,b)=>{const g=JSON.stringify(a)===JSON.stringify(b);if(!g)bad++;console.log(g?'ok  ':'FAIL',n,g?'':JSON.stringify(a)+' wanted '+JSON.stringify(b))};
const run=[];const serve=async(d,extra=[])=>{const c=spawn(exe,['-data',d+'/data','-copies',d+'/Documents/Tempest','-no-window',...extra]);run.push(c);c.stderr.on('data',x=>console.log(''+x));return{c,url:await new Promise(r=>c.stdout.once('data',x=>r((''+x).trim())))}};
const tmp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'tempest-'));
const books=d=>fs.readdirSync(d+'/data/notebooks').map(n=>JSON.parse(fs.readFileSync(`${d}/data/notebooks/${n}/notebook.json`)));
const walk=d=>fs.existsSync(d)?fs.readdirSync(d,{recursive:true}).filter(f=>f.endsWith('.pdf')).sort():[];
const inks=(d,b)=>b.pages.map(p=>JSON.parse(fs.readFileSync(`${d}/data/notebooks/${b.id}/pages/${p.id}.json`)));
(async()=>{const b=await chromium.launch();
const open=async url=>{const c=await b.newContext({viewport:{width:900,height:1200}}),p=await c.newPage();p.setDefaultTimeout(6000);p.on('pageerror',e=>{bad++;console.log('FAIL error',e.message)});p.on('console',m=>/error|warn/.test(m.type())&&!/404/.test(m.text())&&console.log(m.type(),m.text().slice(0,300)));await p.goto(url);await p.waitForSelector('body[data-ready]');return p};
const until=async(n,f,w=8000)=>{const t=Date.now();let v;while(Date.now()-t<w){try{v=f()}catch{v=0}if(v){is(n,true,true);return v}await new Promise(r=>setTimeout(r,100))}is(n,v,true)};
const line=async(p,a)=>{await p.mouse.move(...a[0]);await p.mouse.down();for(const q of a.slice(1))await p.mouse.move(...q,{steps:8});await p.mouse.up()};
try{
const d=tmp(),out=d+'/Documents/Tempest';let s=await serve(d),p=await open(s.url);await p.screenshot({path:'r-empty.png'});is('empty',await p.isVisible('#none'),true);
await p.setInputFiles('#file',P+'/odd.pdf');await p.waitForSelector('#desk:not([hidden])');await p.waitForTimeout(500);
is('nothing written, no copy',walk(out),[]);
// the same marks on all four pages: a cross, a highlight, words, a picture
const png=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=300;c.height=200;const g=c.getContext('2d');g.fillStyle='#246';g.fillRect(0,0,150,200);return c.toDataURL('image/png').split(',')[1]});
for(let i=0;i<4;i++){await p.$eval('#view',(v,i)=>v.scrollTop=document.querySelectorAll('.sheet')[i].offsetTop-64,i);await p.waitForTimeout(150);const y=await p.$$eval('.sheet',(e,i)=>e[i].getBoundingClientRect().top,i);
 await p.click('#t-pen');await line(p,[[100,y+100],[300,y+200],[500,y+120]]);await p.click('#t-hi');await line(p,[[90,y+260],[400,y+262]]);
 await p.click('#t-type');await p.mouse.click(150,y+320);await p.keyboard.type(i===1?'Привет 日本 ok':'Typed words, fine');await p.keyboard.press('Escape');
 if(i%2===0){await p.setInputFiles('#image',{name:'a.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});await p.waitForSelector('.sel')}}
await p.click('#t-hand');await p.waitForTimeout(500);for(let i=0;i<4;i++){await p.$eval('#view',(v,i)=>v.scrollTop=document.querySelectorAll('.sheet')[i].offsetTop-64,i);await p.waitForTimeout(300);await p.locator('.sheet').nth(i).screenshot({path:`r-page${i+1}.png`})}
await p.click('#back');await until('copy made',()=>walk(out).includes('odd.pdf'));let bk=books(d)[0],k=inks(d,bk);is('ink on disk',k.map(x=>x.length),[4,3,4,3]);
fs.copyFileSync(out+'/odd.pdf','r-odd.pdf');for(const f of ['Fresh','x'])0;execFileSync('pdftoppm',['-r','100','-png','r-odd.pdf','r-pdf']);
is('original untouched',fs.readFileSync(`${d}/data/notebooks/${bk.id}/files/original.pdf`).equals(fs.readFileSync(P+'/odd.pdf')),true);
// rename and move: the copy follows
await p.click('#books .x');await p.click('.list button:text("Rename")');await p.fill('#newname','Storm: notes?');await p.keyboard.press('Enter');await until('copy renamed',()=>/^Storm notes\.pdf$/.test(walk(out).filter(x=>x!=='odd.pdf').join())&&walk(out).length===1);
await p.click('#books .x');await p.click('.list button:text("Move to a folder")');await p.fill('#newname','School');await p.keyboard.press('Enter');await until('copy moved',()=>/^School.Storm notes\.pdf$/.test(walk(out)+''));
// a file of someone else's with the same name is left alone
await p.click('#fresh');await p.fill('#newname','Mine');fs.writeFileSync(out+'/Mine.pdf','not ours');await p.click('#ask .fill');await p.waitForTimeout(300);await p.click('#t-pen');await line(p,[[200,300],[400,400]]);await p.click('#back');await until('second name',()=>walk(out).includes('Mine (2).pdf'));is('theirs is left',fs.readFileSync(out+'/Mine.pdf')+'','not ours');
// remove, undo, put back, delete
await p.waitForTimeout(400);await p.click('li:has-text("Mine") .x');await p.screenshot({path:'r-menu.png'});await p.click('.list button:text("Remove")');await until('copy gone',()=>!walk(out).includes('Mine (2).pdf'));await p.reload();await p.waitForSelector('body[data-ready]');await p.waitForTimeout(300);is('still removed',await p.$$eval('#books li',e=>e.length),1);await p.screenshot({path:'r-shelf.png'});
await p.click('#bin');await p.waitForTimeout(100);await p.screenshot({path:'r-bin.png'});await p.click('button:text("Put back")');await until('copy back',()=>walk(out).includes('Mine (2).pdf'));is('back',await p.$$eval('#books li',e=>e.length),2);
await p.click('li:has-text("Mine") .x');await p.click('.list button:text("Remove")');await p.click('#bin');await p.click('.had button:text("Delete")');await p.click('#ask .fill');await p.waitForTimeout(400);is('one notebook left on disk',books(d).length,1);
// opening the copy here opens the notebook itself
const copy=out+'/School/'+fs.readdirSync(out+'/School')[0];await p.setInputFiles('#file',copy);await p.waitForSelector('#desk:not([hidden])');await p.waitForTimeout(300);is('same one',books(d).length,1);await p.context().close();s.c.kill();
// on another device, handed over on the command line: everything is still there to change
const e=tmp();s=await serve(e,[copy]);p=await open(s.url);await p.waitForSelector('#desk:not([hidden])');await p.waitForTimeout(700);is('name',await p.inputValue('#name'),'Storm: notes?');let o=books(e)[0];{const flat=x=>x.map(q=>q.map(t=>Object.entries(t).sort((a,b)=>a[0]<b[0]?-1:1)));is('same ink',JSON.stringify(flat(inks(e,o)))===JSON.stringify(flat(k)),true)};is('id kept',o.id,bk.id);
await p.locator('.sheet').first().screenshot({path:'r-other1.png'});await p.click('#t-pen');await p.$eval('#view',v=>v.scrollTop=0);await line(p,[[100,600],[500,640]]);await p.click('#back');await until('its own copy',()=>walk(e+'/Documents/Tempest').length);
const newer='r-newer.pdf';fs.copyFileSync(e+'/Documents/Tempest/School/'+walk(e+'/Documents/Tempest/School')[0],newer);
// back on the first one: asks
s=await serve(d);p=await open(s.url);await p.setInputFiles('#file',newer);await p.waitForSelector('.list button:text("Replace")');await p.screenshot({path:'r-ask.png'});await p.click('.list button:text("Replace")');await p.waitForSelector('#desk:not([hidden])');await p.waitForTimeout(500);
let all=books(d);is('replaced',all.filter(x=>!x.gone).map(x=>inks(d,x)[0].length),[5]);is('old one kept in removed',all.filter(x=>x.gone).map(x=>inks(d,x)[0].length),[4]);
await p.reload();await p.waitForSelector('body[data-ready]');await p.waitForTimeout(400);is('opens again where it was',await p.inputValue('#name'),'Storm: notes?');
// a page added and one removed; then a PDF that other programs may not take apart
await p.click('#count');await p.click('#pages li button:text("Add one after")');await p.click('#ask .fill');await p.waitForTimeout(300);await p.click('#pages li:nth-child(4) button:text("Remove")');await p.click('#back');await p.waitForTimeout(3500);
{const f=out+'/School/'+fs.readdirSync(out+'/School')[0];fs.copyFileSync(f,'r-mixed.pdf');is('4 pages',/Pages:\s+4\b/.test(execFileSync('pdfinfo',[f])+''),true)}
await p.click('#folders button');await p.setInputFiles('#file',P+'/locked.pdf');await p.waitForSelector('#desk:not([hidden])');await p.waitForTimeout(500);await p.click('#t-pen');await line(p,[[100,300],[500,400]]);await p.click('#back');await until('copy of a protected one',()=>walk(out).includes('locked.pdf'));fs.copyFileSync(out+'/locked.pdf','r-locked.pdf');is('its 4 pages',/Pages:\s+4\b/.test(execFileSync('pdfinfo',['r-locked.pdf'])+''),true);
// only Tempest's own window gets in
const u=new URL(p.url()).origin;is('no key, no notebooks',(await fetch(u+'/_data/')).status,401);
is('odd names refused',await p.evaluate(async()=>[(await fetch('/_data/x/../../settings.json')).status,(await fetch('/_data/a/pages/..%2f..%2fz.json')).status,(await fetch('/_data/a/evil.exe',{method:'PUT',body:'x'})).status]),[404,400,400]);
}catch(e){bad++;console.log('FAIL',e.message.slice(0,900))}
await b.close();for(const c of run)c.kill();console.log(bad?bad+' failed':'all passed');process.exit(bad?1:0)})();
