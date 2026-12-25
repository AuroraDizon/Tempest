// Stands in for Android's bridge in the page; Fake.java does the work.
module.exports=()=>{const call=(f,args,body)=>{const x=new XMLHttpRequest();x.open('POST','/_b/'+f,false);x.setRequestHeader('X-Arg',encodeURIComponent(args.join('\n')));x.send(body??'');return x.responseText==='true'};
 window.log=[];window.TempestAndroid={write:(n,t)=>call('write',[n],t),begin:n=>call('begin',[n]),more:s=>call('more',[],s),done:()=>call('done',[]),drop:i=>call('drop',[i]),copyBegin:(i,f,n)=>call('copyBegin',[i,f,n]),copyDone:()=>call('done',[]),uncopy:i=>{log.push('uncopy')},hand:(i,h)=>{log.push(h);return true},incoming:()=>'[]',hasPicture:()=>true,
 net:(id,ask)=>{fetch('/_b/net',{method:'POST',body:id+'\n'+ask}).then(r=>r.json()).then(r=>netDone(id,r))},netDrop(){},
 find:id=>{fetch('/_b/find',{method:'POST'}).then(r=>r.json()).then(r=>netDone(id,r))},
 picture:()=>{const c=document.createElement('canvas');c.width=c.height=90;c.getContext('2d').fillRect(0,0,90,90);return c.toDataURL()},full:o=>log.push('full '+o)}};
