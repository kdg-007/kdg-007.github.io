// Hand-drawn-like strokes for testing the recogniser: wobble, rounded or overshot corners, bowed sides, a slight
// tilt, a gap or overlap where the stroke closes, uneven pen speed, and any starting corner.
export function rng(seed){let s=seed>>>0||1;return()=>((s=Math.imul(s^s>>>15,1|s)+0x6D2B79F5|0,((s^s>>>14)>>>0)/4294967296));}
const lerp=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
function wobble(pts,R,amp){let ox=0,oy=0;return pts.map(p=>{ox=ox*.85+(R()-.5)*amp;oy=oy*.85+(R()-.5)*amp;return{x:p.x+ox,y:p.y+oy}})}
function tilt(pts,deg){const a=deg*Math.PI/180,c=pts.reduce((s,p)=>({x:s.x+p.x/pts.length,y:s.y+p.y/pts.length}),{x:0,y:0});return pts.map(p=>({x:c.x+(p.x-c.x)*Math.cos(a)-(p.y-c.y)*Math.sin(a),y:c.y+(p.x-c.x)*Math.sin(a)+(p.y-c.y)*Math.cos(a)}))}
// A closed path through corner points: sides bow a little, corners may be rounded, the end overshoots or stops short.
function loop(vs,R,{round=0,bow=0.03,closeOver=0.12,gap=0.06,per=26}={}){
  const n=vs.length,off=Math.floor(R()*n),V=[...vs.slice(off),...vs.slice(0,off)],out=[];
  for(let i=0;i<n;i++){const a=V[i],b=V[(i+1)%n],L=Math.hypot(b.x-a.x,b.y-a.y),nx=-(b.y-a.y)/L,ny=(b.x-a.x)/L,bw=(R()-.5)*2*bow*L;
    const steps=Math.max(6,Math.round(per*(0.6+R()*0.8)));for(let k=0;k<steps;k++){const t=k/steps,s=Math.sin(Math.PI*t)*bw;out.push({x:a.x+(b.x-a.x)*t+nx*s,y:a.y+(b.y-a.y)*t+ny*s})}}
  let p=out;
  if(round){const r=Math.max(1,Math.round(round));for(let it=0;it<r;it++)p=p.map((q,i)=>{const a=p[(i-1+p.length)%p.length],c=p[(i+1)%p.length];return{x:(a.x+q.x+c.x)/3,y:(a.y+q.y+c.y)/3}})}
  const end=R()<0.5?Math.floor(p.length*closeOver*R()):-Math.floor(p.length*gap*R());
  if(end>=0){for(let k=0;k<=end;k++)p.push(p[k%p.length])}else p=p.slice(0,p.length+end);
  return p;
}
export function shape(type,R,{w=150+R()*150,h=70+R()*70,x=100,y=100,amp,sloppy=1}={}){
  amp=amp??Math.min(w,h)*.03*sloppy;const t=(R()-.5)*8*sloppy,rd=R()<.5?Math.floor(R()*4):0;let p;
  if(type==='box')p=loop([{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}],R,{round:rd});
  if(type==='roundbox'){const r=Math.min(w,h)*(.4+R()*.1),arc=[];const cs=[[x+w-r,y+r,-90],[x+w-r,y+h-r,0],[x+r,y+h-r,90],[x+r,y+r,180]];for(const [cx,cy,a0] of cs)for(let k=0;k<=9;k++){const a=(a0+k*10)*Math.PI/180;arc.push({x:cx+r*Math.cos(a),y:cy+r*Math.sin(a)})}p=loop(arc,R,{per:3,bow:0})}
  if(type==='ellipse'||type==='circle'){if(type==='circle'){const s=Math.min(w,h)*1.3;w=s;h=s*(0.9+R()*.2)}const vs=[];for(let k=0;k<48;k++){const a=k/48*2*Math.PI;vs.push({x:x+w/2+w/2*Math.cos(a),y:y+h/2+h/2*Math.sin(a)})}p=loop(vs,R,{per:2,bow:0})}
  if(type==='diamond'){h=h*1.4;p=loop([{x:x+w/2,y},{x:x+w,y:y+h/2},{x:x+w/2,y:y+h},{x,y:y+h/2}],R)}
  if(type==='slanted'){const s=w*(.12+R()*.2)*(R()<.85?1:-1);p=loop(s>0?[{x:x+s,y},{x:x+w,y},{x:x+w-s,y:y+h},{x,y:y+h}]:[{x,y},{x:x+w+s,y},{x:x+w,y:y+h},{x:x-s,y:y+h}],R,{round:rd>2?2:rd})}
  if(type==='triangle'){h=h*1.3;p=loop([{x:x+w/2,y},{x:x+w,y:y+h},{x,y:y+h}],R)}
  if(type==='note'){const c=Math.min(w,h)*(.22+R()*.15);p=loop([{x,y},{x:x+w-c,y},{x:x+w,y:y+c},{x:x+w,y:y+h},{x,y:y+h}],R,{round:rd>1?1:rd})}
  if(type==='document'){const a=h*(.1+R()*.07),bot=[];for(let k=0;k<=24;k++){const u=k/24;bot.push({x:x+w*(1-u),y:y+h+a*Math.sin(u*2*Math.PI)})}p=loop([{x,y},{x:x+w,y},...bot],R,{per:6,bow:.015})}
  if(type==='line'){const a={x,y},b={x:x+w*(R()<.5?1:-1),y:y+(R()-.5)*h*2};p=[];for(let k=0;k<=40;k++)p.push(lerp(a,b,k/40));return wobble(p,R,amp)}
  if(type==='arrow'){const a={x,y},b={x:x+w,y:y+(R()-.5)*h},ang=Math.atan2(b.y-a.y,b.x-a.x),hd=18;p=[];for(let k=0;k<=40;k++)p.push(lerp(a,b,k/40));
    const h1={x:b.x-hd*Math.cos(ang-0.5),y:b.y-hd*Math.sin(ang-0.5)};for(let k=1;k<=8;k++)p.push(lerp(b,h1,k/8));return wobble(p,R,amp)}
  if(type==='curve'){p=[];for(let k=0;k<=50;k++){const u=k/50;p.push({x:x+w*u,y:y+Math.sin(u*Math.PI)*h})}return wobble(p,R,amp)}
  if(type==='scratch'){p=[];const n=5+Math.floor(R()*4);for(let i=0;i<n;i++){p.push({x:x+(i%2?w:0)*.6,y:y+i*h/n*.6});}p=p.flatMap((q,i)=>i?Array.from({length:10},(_,k)=>lerp(p[i-1],q,k/10)):[q]);return wobble(p,R,amp)}
  return wobble(tilt(p,t),R,amp);
}
