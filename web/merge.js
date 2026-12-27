// Joins two devices' changes to one notebook. "base" is how it was when the two last agreed.
const Merge=(()=>{
  const plain=v=>Array.isArray(v)?v.map(plain):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,plain(v[k])])):v;
  const text=v=>JSON.stringify(plain(v))??'',eq=(a,b)=>a===b||text(a)===text(b);
  // a short fingerprint, enough to see that a stroke is still the same one
  const print=v=>{const s=text(v);let a=0xdeadbeef,b=0x41c6ce57;for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);a=Math.imul(a^c,2654435761);b=Math.imul(b^c,1597334677)}a=Math.imul(a^a>>>16,2246822507)^Math.imul(b^b>>>13,3266489909);b=Math.imul(b^b>>>16,2246822507)^Math.imul(a^a>>>13,3266489909);return(b>>>0).toString(36)+(a>>>0).toString(36)};
  const prints=ink=>Object.fromEntries(ink.map(s=>[s.id,print(s)]));
  // the things on one page. base: their fingerprints. Changed on one side wins over removed on the other;
  // changed on both keeps mine.
  function things(base,mine,theirs){
    const m=new Map(mine.map(s=>[s.id,s])),t=new Set(theirs.map(s=>s.id)),out=[];
    for(const s of theirs){const q=m.get(s.id),b=base[s.id];if(!q){if(!b||print(s)!==b)out.push(s);continue}const h=print(q);out.push(h===b&&print(s)!==h?s:q)}
    for(const s of mine)if(!t.has(s.id)&&(!base[s.id]||print(s)!==base[s.id]))out.push(s);
    return out.length===mine.length&&out.every((s,i)=>s===mine[i])?mine:out;
  }
  const value=(b,m,t)=>eq(m,b)?t:m;
  // a list whose entries have a key, such as pages; an entry added on one side goes after the one it followed there
  function list(base,mine,theirs,key,entry){
    base??=[];mine??=[];theirs??=[];const by=l=>new Map(l.map(x=>[key(x),x])),B=by(base),M=by(mine),T=by(theirs),both=l=>l.map(key).filter(k=>M.has(k)&&T.has(k)&&B.has(k)).join('\n');
    const [first,second]=both(mine)===both(base)?[theirs,mine]:[mine,theirs],have=new Map;
    for(const k of new Set([...M.keys(),...T.keys()])){const b=B.get(k),m=M.get(k),t=T.get(k);if(m&&t)have.set(k,entry(b,m,t));else if(!b||!eq(m??t,b))have.set(k,m??t)}
    const out=first.map(key).filter(k=>have.has(k));let after=null;
    for(const x of second){const k=key(x);if(!have.has(k))continue;if(!out.includes(k))out.splice(after===null?0:out.indexOf(after)+1,0,k);after=k}
    return out.map(k=>have.get(k));
  }
  function fields(b={},m,t,own={}){const o={};for(const k of new Set([...Object.keys(m),...Object.keys(t)])){const v=(own[k]??value)(b?.[k],m[k],t[k]);if(v!==undefined)o[k]=v}return o}
  const id=x=>x.id,layer=(b,m,t)=>fields(b,m,t),tabKey=t=>t.name+'\n'+t.c;
  const some=f=>(b,m,t)=>m===undefined&&t===undefined?undefined:eq(m,b)?t:eq(t,b)?m:f(b,m,t);
  const page=(b,m,t)=>fields(b,m,t,{layers:some((b,m,t)=>list(b,m,t,id,layer)),tabs:some((b,m,t)=>list(b,m,t,tabKey,(b,m)=>m))});
  const all=(b,m,t)=>{const l=[...new Set([...m||[],...t||[]])].sort();return l.length?l:undefined};
  function book(b,m,t){const o=fields(b,m,t,{pages:(b,m,t)=>{const l=list(b,m,t,id,page);return l.length?l:t},have:all,changed:(b,m,t)=>Math.max(m||0,t||0)});return o}
  return{things,book,prints,print,eq};
})();
