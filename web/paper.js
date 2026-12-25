// Draws paper. Every page is 1000 units wide.
const W=1000,H=1294;
const PAPERS={ruled:'Ruled',dots:'Dots',grid:'Grid',plain:'Plain'};
function paper(g,kind,h=H){
  g.fillStyle='#fbfaf6';g.fillRect(0,0,W,h);g.strokeStyle='#b9c9dc';g.fillStyle='#9fb2c9';g.lineWidth=1.2;
  if(kind==='ruled')for(let y=150;y<h-50;y+=44){g.beginPath();g.moveTo(0,y);g.lineTo(W,y);g.stroke()}
  if(kind==='dots')for(let y=44;y<h-20;y+=40)for(let x=40;x<W-20;x+=40){g.beginPath();g.arc(x,y,2,0,7);g.fill()}
  if(kind==='grid'){g.strokeStyle='#d3deea';for(let y=47;y<h;y+=40){g.beginPath();g.moveTo(0,y);g.lineTo(W,y);g.stroke()}for(let x=20;x<W;x+=40){g.beginPath();g.moveTo(x,0);g.lineTo(x,h);g.stroke()}}
}
