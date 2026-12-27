// The library on Tempest's shelf: read a PDF or picture from the home server, write on a copy of it, or put new
// ones there. library.js does the list; this file does the pages around it.
// api: {$, make, btn, dialog, shut, toast, svg, sync(), pdfjs, notebooks() -> list, addFile(file) -> notebook, open(d), save(d), pref}
function ShelfLibrary(api){
  const {$,make,btn,dialog,shut,toast}=api,esc=s=>String(s).replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`),P='library/pics/';
  const past=()=>{const l=api.pref.get('read',[]);return Array.isArray(l)?l:[]},mineOf=i=>api.notebooks().filter(d=>d.lib&&(d.lib===i.key||i.ids?.includes(d.lib))),MB=n=>Math.max(1,Math.round(n/1e6))+' MB';
  const BIG=80e6,MOST=Droid?150e6:900e6; // a notebook goes whole to every device, and a tablet has to hold it in memory to send it
  const lib=Library({sync:api.sync,esc,toast:(t,undo)=>toast(t,undo&&'Undo',undo),open:read,novel:()=>null,past,load:i=>libraryDoc(api.sync(),api.pdfjs,i),pdfjs:api.pdfjs,reads:!Droid,connect:'Press Sync on the shelf first.',note:i=>mineOf(i).length?'in your notebooks':'',
    store:{read:()=>Keep.read('library/base/list.json'),write:async t=>Keep.text('library/base/list.json',t),pic:async k=>{const r=await fetch(D+P+k+'.jpg');return r.ok?r.blob():null},keepPic:(k,b)=>Keep.blob(P+k+'.jpg',b),text:h=>Keep.read(`library/base/text-${h}.json`),keepText:async(h,t)=>Keep.text(`library/base/text-${h}.json`,t)}});
  function top(){$('libadd').hidden=!lib.canAdd}
  function open(){$('library').hidden=false;if(!$('libbody').firstChild)$('libbody').innerHTML=lib.html();else{lib.draw();lib.refresh(true)}top();clearInterval(timer);timer=setInterval(()=>$('library').hidden?clearInterval(timer):top(),500)}let timer;
  const close=()=>{$('library').hidden=true;$('libbody').replaceChildren()};

  // ---- reading
  let doc=null,item=null,turn=0,eye=null,at=1,zoom=1;
  async function read(i,page){const me=++turn;stop();item=i;at=page||past().find(x=>[i.key,...i.ids||[]].some(k=>x.key==='lib:'+k))?.page||1;zoom=1;$('reader').hidden=false;$('readname').textContent=i.name;$('readat').textContent='';buttons();$('leafs').replaceChildren(make('p',{className:'note',role:'status',textContent:'Opening…'}));
    const lost=e=>{if(me!==turn)return;stop();$('leafs').replaceChildren(make('p',{className:'note',role:'alert',textContent:e?.why?'The home server can’t be reached now.':e?.message==='changed'?'It was changed or moved on the home server.':e?.message==='cut'?'Its end is missing, so it probably wasn’t copied completely. Copy it to the library again.':e?.name==='PasswordException'?'That PDF is locked with a password, which Tempest can’t open yet.':'That file couldn’t be opened. It may be damaged.'}),btn('Try again',()=>read(i,page),'edge'))};
    try{let d;for(let k=0;!d;k++){try{d=await libraryDoc(api.sync(),api.pdfjs,i,e=>doc&&doc===d&&lost(e))}catch(e){if(k||e.message!=='changed')throw e;i=await lib.ready(i.key,true)||i;if(me!==turn)return;item=i}}
      if(me!==turn)return d.destroy();let r;if(d.pic)r=d.pic.width/d.pic.height;else{const v=(await d.getPage(1)).getViewport({scale:1});r=v.width/v.height}if(me!==turn)return d.destroy();doc=d;lay(r)}catch(e){console.warn('library',e?.message);lost(e)}}
  function lay(r){const L=$('leafs');L.replaceChildren(...Array.from({length:doc.numPages},(_,n)=>{const e=make('div',{className:'leaf',ariaLabel:'Page '+(n+1)});e.style.aspectRatio=r;e.n=n+1;return e}));size();
    eye=new IntersectionObserver(es=>{for(const e of es){e.target.near=e.isIntersecting;e.isIntersecting?paint(e.target):(e.target.replaceChildren(),e.target.w=0)}},{root:L,rootMargin:'800px 0px'});for(const e of L.children)eye.observe(e);
    at=Math.min(at,doc.numPages);L.scrollTop=L.children[at-1].offsetTop-8;L.onscroll=()=>{const y=L.scrollTop+L.clientHeight*.3;let n=at;const c=L.children;while(n<c.length&&c[n].offsetTop<=y)n++;while(n>1&&c[n-1].offsetTop>y)n--;if(n!==at){at=n;count()}};count()}
  const size=()=>{$('leafs').style.setProperty('--w',zoom)};
  let keepT;function count(){$('readat').textContent=`${at} of ${doc.numPages}`;clearTimeout(keepT);keepT=setTimeout(remember,400)}
  function remember(){if(!item)return;const k='lib:'+item.key;api.pref.set('read',[{key:k,at:Date.now(),page:at},...past().filter(x=>x.key!==k)].slice(0,60))}
  async function paint(e){const w=Math.min(3000,Math.round(e.clientWidth*Math.min(3,devicePixelRatio||1))),mine=doc;if(!w||e.w===w)return;e.w=w;const c=make('canvas');
    try{if(mine.pic){c.width=w;c.height=Math.round(w*mine.pic.height/mine.pic.width);c.getContext('2d').drawImage(mine.pic,0,0,c.width,c.height)}else{const p=await mine.getPage(e.n),o=p.getViewport({scale:1}),v=p.getViewport({scale:w/o.width});if(mine!==doc)return;e.style.aspectRatio=o.width/o.height;c.width=v.width;c.height=v.height;await p.render({canvasContext:c.getContext('2d'),viewport:v}).promise}
      if(mine===doc&&e.near&&e.w===w)e.replaceChildren(c)}catch(x){if(mine===doc){e.w=0;console.warn('page',e.n,x?.message)}}}
  let sizeT;const again=()=>{clearTimeout(sizeT);sizeT=setTimeout(()=>{if(doc)for(const e of $('leafs').children)if(e.near)paint(e)},150)};addEventListener('resize',again);
  function bigger(k){if(!doc)return;zoom=Math.min(3,Math.max(.5,zoom+k));const L=$('leafs'),e=L.children[at-1],part=(L.scrollTop-e.offsetTop)/e.offsetHeight;size();L.scrollTop=e.offsetTop+part*e.offsetHeight;again()}
  function stop(){eye?.disconnect();eye=null;$('leafs').onscroll=null;doc?.destroy();doc=null}
  function shutReader(){if(doc)remember();turn++;stop();item=null;$('reader').hidden=true;$('leafs').replaceChildren();if(!$('library').hidden)lib.draw()}
  function buttons(){const own=mineOf(item)[0];$('readcopy').textContent=own?'Open my notebook':'Write on a copy'}

  // ---- writing on a copy
  let getting=false;
  async function copy(i,sure){const own=mineOf(i)[0];if(own&&!sure)return dialog('You already have a notebook of this',make('p',{textContent:own.name}),make('div',{className:'list'},btn('Open it',()=>{shut();leave();api.open(own)}),btn('Make another copy',()=>{shut();copy(i,true)})),make('div',{className:'row'},btn('Cancel',shut)));
    if(i.s>MOST)return dialog('Too large to write on here',make('p',{textContent:`This file is ${MB(i.s)}. ${Droid?'On a tablet, a notebook can start from a file of up to '+MB(MOST)+'. You can still read it here, or make the notebook on your PC.':'You can still read it here.'}`}),make('div',{className:'row'},btn('Done',shut,'fill')));
    if(i.s>BIG&&sure!=='big')return dialog('This is a large file',make('p',{textContent:`A notebook is kept whole on every device that syncs Tempest. This one takes ${MB(i.s)} on each. The original stays in your library either way.`}),make('div',{className:'row'},btn('Cancel',shut),btn('Make the notebook',()=>{shut();copy(i,'big')},'fill')));
    if(getting)return;getting=true;$('readcopy').disabled=true;try{toast('Getting it from the home server…');const type=/\.pdf$/i.test(i.p)?'application/pdf':/\.png$/i.test(i.p)?'image/png':'image/jpeg',b=await libraryBlob(api.sync(),i,type,x=>toast(`Getting it from the home server… ${Math.round(x*100)}%`));
      const d=await api.addFile(new File([b],i.name+(type==='application/pdf'?'.pdf':type==='image/png'?'.png':'.jpg'),{type}));if(!d)return;d.lib=i.key;await api.save(d);leave();$('toast').hidden=true;await api.open(d);
    }catch(e){console.warn('library',e?.message);toast(e?.why?'The home server can’t be reached now.':'That couldn’t be copied. Try again.')}finally{getting=false;$('readcopy').disabled=false}}
  const leave=()=>{shutReader();close()};

  // ---- putting new ones in
  const PLACES=['Flexcil','Boox','Scribe','Scanned notebooks'];
  function add(files){files=files.filter(f=>/\.(pdf|png|jpe?g)$/i.test(f.name)||/^(application\/pdf|image\/(png|jpeg))$/.test(f.type));if(!files.length)return toast('Only PDFs, PNGs and JPEGs can go in the library.');
    let to=api.pref.get('addto','');const own=make('input',{id:'newname',placeholder:'Another folder',ariaLabel:'Another folder',autocomplete:'off',maxLength:80,value:PLACES.includes(to)?'':to}),list=make('div',{className:'list choices'},...['',...PLACES].map(p=>make('button',{type:'button',textContent:p||'No folder',ariaPressed:p===to,onclick(){to=p;own.value='';for(const b of list.children)b.ariaPressed=b===this}})));own.oninput=()=>{to=own.value.trim();for(const b of list.children)b.ariaPressed=false};
    dialog(files.length===1?`Add “${files[0].name}”`:`Add ${files.length} files`,make('p',{textContent:'They are copied to your library on the home server, into “Added from my devices”. Where did they come from?'}),list,own,make('div',{className:'row'},btn('Cancel',shut),make('button',{className:'fill',textContent:'Add'}))).onsubmit=e=>{e.preventDefault();shut();api.pref.set('addto',to);send(files,to)}}
  let sending=false;
  async function send(files,folder){if(sending)return toast('Wait until the others are there.');sending=true;let n=0,had=0;const bad=[];try{for(const [k,f] of files.entries()){const say=x=>toast(`Adding ${files.length>1?`${k+1} of ${files.length}, `:''}“${f.name}”… ${Math.round(x*100)}%`);say(0);
        try{const s=api.sync();if(!s)throw libraryOffline();const r=await s.add(f,{name:f.name,folder},say);r.had?had++:n++}catch(e){console.warn('add',f.name,e?.message);bad.push(f);if(e.why==='offline')bad.push(...files.slice(k+1));if(e.why==='offline')break}}
      if(!bad.length)toast([n&&`${n} added.`,had&&`${had===1?'One was':had+' were'} in your library already.`].filter(Boolean).join(' '));
      else dialog('Not everything was added',make('p',{textContent:`${n+had} of ${files.length} are in your library. These aren’t yet:`}),make('div',{className:'list'},...bad.slice(0,30).map(f=>make('p',{textContent:f.name}))),make('div',{className:'row'},btn('Close',shut),btn('Try these again',()=>{shut();send(bad,folder)},'fill')));
    }finally{sending=false;lib.refresh(true)}}

  $('libback').innerHTML=$('readback').innerHTML=api.svg('back');$('libback').onclick=close;$('readback').onclick=shutReader;$('readin').onclick=()=>bigger(.25);$('readout').onclick=()=>bigger(-.25);
  $('readcopy').onclick=()=>item&&(mineOf(item)[0]?(d=>{leave();api.open(d)})(mineOf(item)[0]):copy(item));
  $('libadd').onclick=()=>$('libfile').click();$('libfile').onchange=e=>{const l=[...e.target.files];e.target.value='';if(l.length)add(l)};
  // Android's back button, and Escape
  const back=()=>{if(!$('reader').hidden){shutReader();return true}if(!$('library').hidden){if(!lib.back())close();return true}return false};
  return{open,back,add,lib,isOpen:()=>!$('library').hidden};
}
