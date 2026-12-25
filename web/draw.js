// Draws what's on a page: strokes, highlights, words and pictures. Tempest and Neptune share it.
// Every page is 1000 units wide (W in paper.js); scale the canvas before calling.
const Draw=(()=>{
const layersOf=p=>p.layers??[{id:'1',name:'Layer 1'}];
const ordered=p=>layersOf(p).filter(l=>!l.off).flatMap(l=>p.ink.filter(s=>(s.l??layersOf(p)[0].id)===l.id));
function seg(g,s,i){const p=s.p,x=p[i],y=p[i+1];g.strokeStyle=s.c;g.lineCap=g.lineJoin='round';g.lineWidth=s.w*p[i+2];
  g.beginPath();if(!i){g.moveTo(x,y);g.lineTo(x+.1,y)}else{const a=p[i-3],b=p[i-2],m=i>3?(p[i-6]+a)/2:a,n=i>3?(p[i-5]+b)/2:b;g.moveTo(m,n);g.quadraticCurveTo(a,b,(a+x)/2,(b+y)/2)}g.stroke()}
function stroke(g,s){const p=s.p;
  if(s.t==='hi'){g.strokeStyle=s.c;g.lineWidth=s.w;g.lineCap='butt';g.lineJoin='round';g.beginPath();g.moveTo(p[0],p[1]);for(let i=3;i<p.length;i+=3)g.lineTo(p[i],p[i+1]);if(p.length<4)g.lineTo(p[0]+s.w/2,p[1]);g.stroke();return}
  let i=0;for(;i<p.length;i+=3)seg(g,s,i);i-=3;if(i>=3){g.beginPath();g.moveTo((p[i-3]+p[i])/2,(p[i-2]+p[i+1])/2);g.lineTo(p[i],p[i+1]);g.stroke()}}
const ruler=document.createElement('canvas').getContext('2d'),wordFont=z=>`${z}px Garamond,Georgia,serif`;
function lines(s){ruler.font=wordFont(s.z);const max=Math.max(80,W-s.x-20),out=[];for(const l of s.v.split('\n')){let a='';for(const w of l.split(' ')){const b=a?a+' '+w:w;if(a&&ruler.measureText(b).width>max){out.push(a);a=w}else a=b}out.push(a)}return out}
// picture(id) gives the picture, or a promise of it; again() is called when a late one is there
function paint(g,p,{picture,again,skip}){for(const s of ordered(p)){if(s===skip)continue;
  if(s.t==='hi'){g.globalCompositeOperation='multiply';stroke(g,s);g.globalCompositeOperation='source-over'}
  else if(s.t==='pen')stroke(g,s);
  else if(s.t==='txt'){g.fillStyle=s.c;g.font=wordFont(s.z);g.textBaseline='alphabetic';lines(s).forEach((l,i)=>g.fillText(l,s.x,s.y+s.z*(1+i*1.3)))}
  else if(s.t==='img'){const b=picture(s.pic);if(b instanceof Promise)b.then(x=>x&&again?.());else if(b)g.drawImage(b,s.x,s.y,s.w,s.h)}}}
return{layersOf,ordered,seg,stroke,lines,paint,ruler}})();
