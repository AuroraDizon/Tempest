/* ---- samples ---- */
function samples(){
  const g=make('canvas').getContext('2d'),t=Date.now(),mark=(n,a,c)=>{for(const l of sample(g,n)){const i=l.s.indexOf(a);if(i>=0){g.font=font(29);const x=120+l.at(l.s.slice(0,i)),w=l.at(a);return{x,w,y:l.y,s:{t:'hi',id:uid(),c,w:34,p:[x-4,l.y-9,.5,x+w+4,l.y-9,.5]}}}}};
  const wob=(f,n,w=3.2,c=PEN[0][0])=>{const p=[];for(let i=0;i<=n;i++){const [x,y]=f(i/n);p.push(Math.round(x*10)/10,Math.round(y*10)/10,Math.round((.9+.25*Math.sin(i/n*3.1))*100)/100)}return{t:'pen',id:uid(),c,w,p}};
  const a=mark(0,'It was probably captured.',HI[0][0]),b=mark(1,'kept its corners.',HI[1][0]),c=mark(1,'Those who kept hold were told the truth.',HI[0][0]),h=mark(1,'Voyager 2 found it in 1989.',HI[0][0]);
  const under=(m,d=9)=>wob(u=>[m.x+m.w*u,m.y+d+2.2*Math.sin(u*9)],40),txt=(x,y,v,z=26,c='#1f5fae')=>({t:'txt',id:uid(),x,y,z,c,v});
  const pg=(k,n,ink)=>({id:uid(),k,n,h:H,ink:ink.filter(Boolean)});
  return[{id:'s-reader',name:'The Moons of Neptune',folder:'Reading',used:t,at:0,pages:[{...pg('sample',0,[a?.s]),tabs:[{name:'Orbits',c:TABC[1]}]},pg('sample',1,[h?.s,b&&under(b),c?.s]),({...pg('sample',2,[txt(150,215,'It goes against the planet’s spin, so it\ncan’t have formed in the same disc.')]),tabs:[{name:'Homework',c:TABC[0]}]})]},
   {id:'s-notes',name:'Night sky notes',folder:'',used:t-1,at:0,pages:[{id:uid(),k:'plain',h:H,tabs:[{name:'Neptune',c:TABC[1]}],ink:[txt(120,96,'Sketch from the roof, Tuesday',38,'#14233f'),
     wob(u=>[500+190*Math.cos(u*6.4),460+190*Math.sin(u*6.4)],90,3.6),wob(u=>[500-130+260*u,390+14*Math.sin(u*3)],40,2.4),wob(u=>[500-178+356*u,440+18*Math.sin(u*3)],40,2.4),wob(u=>[430+38*Math.cos(u*6.6),540+20*Math.sin(u*6.6)],40,3),
     wob(u=>[500+400*Math.cos(2.6+u*4.2),470+120*Math.sin(2.6+u*4.2)],90,2,PEN[1][0]),wob(u=>[860+13*Math.cos(u*6.5),382+13*Math.sin(u*6.5)],24,3,PEN[1][0]),
     txt(780,300,'moon, very faint'),txt(120,800,'Clouds came in at eleven.\nTry again when the moon is down.',30,'#14233f')]}]},
   {id:'s-form',name:'Harbour pass',folder:'',used:t-2,at:0,pages:[pg('form',0,[txt(395,217,'Ione Vale',28),txt(395,301,'Triton, south landing',28)])]}];
}
