const INK='#1b2231';
const SAMPLE=[
[['t','The Moons of Neptune'],['i','A short reader'],
 ['p','Neptune has sixteen known moons. One of them, Triton, holds nearly all the mass. The rest are small, dark and easily missed, and most were not seen until a spacecraft went to look.'],
 ['p','William Lassell found Triton in October 1846, only seventeen days after Neptune itself was discovered. It circles the wrong way round, against the turning of its planet, which suggests that it was not born there. It was probably captured.'],
 ['p','The second moon took another century. Gerard Kuiper photographed Nereid in 1949. Its path is one of the most stretched of any moon: it swings from about 1.4 million kilometres out to almost ten million, and takes nearly a year to come back.'],
 ['fig']],
[['h','Proteus, the hidden one'],
 ['p','Proteus is larger than Nereid, yet nobody had seen it from Earth. It lies so close to Neptune, and is so dark, that the planet’s glare hides it. Voyager 2 found it in 1989.'],
 ['p','It is about 420 kilometres across and is not quite round. A body of ice much larger than this would be pulled into a sphere by its own weight. Proteus stopped just short, and kept its corners.'],
 ['p','Its largest crater, Pharos, is more than two hundred kilometres wide. The blow that made it must have come close to breaking the moon apart.'],
 ['h','The name'],
 ['p','In Greek myth Proteus was the old man of the sea, who herded seals and knew all things. He would answer a question only if he could be held, and he changed his shape to escape: a lion, a serpent, water, a tree. Those who kept hold were told the truth.']],
[['h','Questions to think about'],
 ['p','1.  Why does Triton’s backward orbit suggest that it was captured?'],['gap',150],
 ['p','2.  Why was Proteus missed for so long, although it is larger than Nereid?'],['gap',150],
 ['p','3.  What would you have to know about a moon to explain its shape?'],['gap',150]]];
const font=(s,st='')=>`${st} ${s}px Garamond,Georgia,serif`;
// Lays a sample page out; returns its lines so that marks can be placed on a phrase.
function sample(g,n){
  const out=[];g.fillStyle='#fffefb';g.fillRect(0,0,W,H);g.fillStyle=INK;g.textBaseline='alphabetic';let y=150;
  for(const [k,v] of SAMPLE[n]){
    if(k==='t'){g.font='58px Fell,Garamond,serif';g.fillText(v,120,y);y+=46}
    else if(k==='i'){g.font=font(30,'italic');g.fillText(v,120,y);y+=66}
    else if(k==='h'){g.font='40px Fell,Garamond,serif';g.fillText(v,120,y);y+=58}
    else if(k==='gap')y+=v;
    else if(k==='fig'){orbit(g,y+10)}
    else{g.font=font(29);let line='';
      const put=()=>{g.fillText(line,120,y);out.push({s:line,y,at:t=>g.measureText(t).width});y+=41};
      for(const w of v.split(' ')){if(line&&g.measureText(line+' '+w).width>760){put();line=w}else line+=(line?' ':'')+w}
      put();y+=20}
  }
  g.font=font(24);g.textAlign='center';g.fillText(n+1,W/2,1230);g.textAlign='start';return out;
}
function orbit(g,y){ // Nereid's real shape of orbit: eccentricity 0.75, Neptune at one focus
  const a=330,e=.75,b=a*Math.sqrt(1-e*e),cx=500,cy=y+b*.62+20;g.strokeStyle=INK;g.lineWidth=2;
  g.beginPath();g.ellipse(cx,cy,a,b*.62,0,0,7);g.stroke();
  const f=cx-a*e;g.fillStyle='#2d62b0';g.beginPath();g.arc(f,cy,13,0,7);g.fill();
  g.fillStyle='#7c8492';g.beginPath();g.arc(cx+a*Math.cos(-.7),cy+b*.62*Math.sin(-.7),7,0,7);g.fill();
  g.fillStyle=INK;g.font=font(25,'italic');g.fillText('Neptune',f+24,cy+8);g.fillText('Nereid',cx+a*Math.cos(-.7)+16,cy+b*.62*Math.sin(-.7)-10);
}
function form(g){
  g.fillStyle='#fffefb';g.fillRect(0,0,W,H);g.fillStyle=INK;g.strokeStyle='#8b93a1';g.lineWidth=1.5;
  g.font='50px Fell,Garamond,serif';g.fillText('Harbour Pass, Larissa Station',110,150);
  g.font=font(28);let y=250;for(const t of ['Name of traveller','Arriving from','Name of vessel','Date of arrival']){g.fillText(t,110,y);g.beginPath();g.moveTo(380,y+8);g.lineTo(890,y+8);g.stroke();y+=84}
  g.fillText('Reason for visit',110,y+10);y+=50;for(const t of ['Trade','Study','Passing through','Visiting family']){g.strokeRect(110,y,28,28);g.fillText(t,158,y+24);y+=56}
  y+=30;g.fillText('Anything the harbour master should know',110,y);g.strokeRect(110,y+24,780,190);
  y+=320;g.beginPath();g.moveTo(110,y);g.lineTo(520,y);g.stroke();g.font=font(24,'italic');g.fillText('Signature',110,y+32);
}
