// Reads what's kept on this device, then starts the app.
let BAD=[];
if(!Droid)new EventSource('/_live').onmessage=()=>window.tempestReady&&window.tempestIn(); // also tells Tempest that its window is still open
(async()=>{
  try{BAD=await loadAll()}catch(e){document.body.replaceChildren('Tempest couldn’t read its notebooks. Close it and open it again. '+e.message);return}
  document.body.append(Object.assign(document.createElement('script'),{src:'app.js'}));
})();
