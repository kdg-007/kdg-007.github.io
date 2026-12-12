// Hand-drawn-like strokes for testing the recognizer: wobble, uneven corners, overshoot, any start point.
export function rng(seed){let s=seed>>>0||1;return()=>((s=Math.imul(s^s>>>15,1|s)+0x6D2B79F5|0,((s^s>>>14)>>>0)/4294967296));}
const lerp=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
function wobble(pts,R,amp){let ox=0,oy=0;return pts.map(p=>{ox=ox*.85+(R()-.5)*amp;oy=oy*.85+(R()-.5)*amp;return{x:p.x+ox,y:p.y+oy}})}
function poly(vs,R,{per=24,closeOver=0.08,round=0}={}){const out=[];const n=vs.length,off=Math.floor(R()*n);
  const V=[...vs.slice(off),...vs.slice(0,off)];
  for(let i=0;i<n;i++){const a=V[i],b=V[(i+1)%n];for(let k=0;k<per;k++){out.push(lerp(a,b,k/per))}}
  const over=Math.floor(per*n*closeOver*R());for(let k=0;k<=over;k++)out.push(out[k%out.length]);
  if(round){/* round corners by smoothing */let p=out;for(let it=0;it<round;it++)p=p.map((q,i)=>{const a=p[(i-1+p.length)%p.length],c=p[(i+1)%p.length];return{x:(a.x+q.x+c.x)/3,y:(a.y+q.y+c.y)/3}});return p}
  return out}
export function shape(type,R,{w=160+R()*120,h=70+R()*60,x=100,y=100,amp}={}){
  amp=amp??Math.min(w,h)*.035;let p;
  if(type==='box')p=poly([{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}],R);
  if(type==='roundbox'){const r=Math.min(w,h)*.42,arc=[];const cs=[[x+w-r,y+r,-90],[x+w-r,y+h-r,0],[x+r,y+h-r,90],[x+r,y+r,180]];for(const [cx,cy,a0] of cs)for(let k=0;k<=18;k++){const a=(a0+k*5)*Math.PI/180;arc.push({x:cx+r*Math.cos(a),y:cy+r*Math.sin(a)})}p=poly(arc,R,{per:3})}
  if(type==='ellipse'){const vs=[];for(let k=0;k<64;k++){const a=k/64*2*Math.PI;vs.push({x:x+w/2+w/2*Math.cos(a),y:y+h/2+h/2*Math.sin(a)})}p=poly(vs,R,{per:2})}
  if(type==='circle'){const s=Math.min(w,h)*1.2;return shape('ellipse',R,{w:s,h:s*(0.9+R()*.2),x,y,amp})}
  if(type==='diamond'){h=h*1.4;p=poly([{x:x+w/2,y},{x:x+w,y:y+h/2},{x:x+w/2,y:y+h},{x,y:y+h/2}],R)}
  if(type==='slanted'){const s=w*.2;p=poly([{x:x+s,y},{x:x+w,y},{x:x+w-s,y:y+h},{x,y:y+h}],R)}
  if(type==='triangle'){h=h*1.3;p=poly([{x:x+w/2,y},{x:x+w,y:y+h},{x,y:y+h}],R)}
  if(type==='line'){const a={x,y},b={x:x+w*(R()<.5?1:-1),y:y+(R()-.5)*h*2};p=[];for(let k=0;k<=40;k++)p.push(lerp(a,b,k/40))}
  if(type==='arrow'){const a={x,y},b={x:x+w,y:y+(R()-.5)*h},ang=Math.atan2(b.y-a.y,b.x-a.x),hd=18;p=[];for(let k=0;k<=40;k++)p.push(lerp(a,b,k/40));
    const h1={x:b.x-hd*Math.cos(ang-0.5),y:b.y-hd*Math.sin(ang-0.5)};for(let k=1;k<=8;k++)p.push(lerp(b,h1,k/8))}
  if(type==='curve'){p=[];for(let k=0;k<=50;k++){const t=k/50;p.push({x:x+w*t,y:y+Math.sin(t*Math.PI)*h})}}
  if(type==='scratch'){p=[];const n=5+Math.floor(R()*4);for(let i=0;i<n;i++){p.push({x:x+(i%2?w:0)*.6,y:y+i*h/n*.6});}p=p.flatMap((q,i)=>i?Array.from({length:10},(_,k)=>lerp(p[i-1],q,k/10)):[q])}
  return wobble(p,R,amp)}
