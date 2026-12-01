/* Spread layout, shared by TravelIt (a day across the iPad screen) and ThinkIt (Timeline pages).
   Items float above and below a horizontal time line. Each settles as close to its moment as it can
   without touching anything else; sizes shrink together only as much as a busy page needs; the
   arrangement is centred and the time line sits between the two halves. */

/**
 * @param {object} o
 * @param {number} o.W, o.H     stage size in px
 * @param {Element[]} o.units   absolutely positioned items (their size is measured)
 * @param {(el:Element)=>number} o.anchor  x of each item's moment on the line
 * @param {Array<[number,string]>} o.steps  [scale, mode] tries, largest first
 * @param {(scale:number,mode:string)=>void} o.apply  sets the CSS for a try before measuring
 * @returns {{sc,mode,out,ext,need,HH,mid,band,gap,pad}} out: [{u,w,h,a,side,x,y,top}]
 */
export function placeSpread({W,H,units,anchor,steps,apply,pad=14,band=48,gap=14,step=24}){
  let best=null;
  for(const [sc,mode] of steps){
    apply(sc,mode);
    const dims=units.map(u=>{u.style.left='0px';u.style.top='0px';u.style.width='';u.style.height='';return{u,w:u.offsetWidth,h:u.offsetHeight,a:anchor(u)}});
    const placed=[[],[]],out=[];let prevSide=1;
    for(const d of dims){let pick=null;
      for(const side of [0,1]){const pref=Math.min(Math.max(pad,d.a-28),W-pad-d.w);
        for(let k=0;k<=Math.ceil(d.w*0.9/step);k++)for(const dir of k?[1,-1]:[1]){const xx=Math.min(Math.max(pad,pref+dir*k*step),W-pad-d.w);
          if(d.a<xx-d.w*0.15||d.a>xx+d.w)continue;
          // Lowest distance from the time line where this fits.
          let y=0;const hits=placed[side].filter(r=>r.x<xx+d.w+gap&&r.x+r.w+gap>xx).sort((p,q)=>p.y-q.y);
          for(const r of hits)if(y+d.h+gap>r.y&&y<r.y+r.h+gap)y=r.y+r.h+gap;
          const cost=y+Math.abs(xx-pref)*0.35+(side===prevSide?18:0);
          if(!pick||cost<pick.cost)pick={side,x:xx,y,cost}}}
      if(!pick)pick={side:prevSide?0:1,x:Math.max(pad,Math.min(d.a,W-pad-d.w)),y:Math.max(0,...placed[prevSide?0:1].map(r=>r.y+r.h+gap)),cost:0};
      prevSide=pick.side;placed[pick.side].push({x:pick.x,y:pick.y,w:d.w,h:d.h});out.push({...d,...pick})}
    const ext=[0,1].map(sd=>Math.max(0,...out.filter(o=>o.side===sd).map(o=>o.y+o.h)));
    const need=ext[0]+ext[1]+band+2*gap+2*pad;
    best={sc,mode,out,ext,need};if(need<=H)break;
  }
  apply(best.sc,best.mode);
  const HH=Math.max(H,best.need),free=HH-best.need,mid=pad+free/2+best.ext[0]+gap+band/2;
  for(const o of best.out){o.top=o.side?mid+band/2+gap+o.y:mid-band/2-gap-o.y-o.h;
    Object.assign(o.u.style,{left:o.x+'px',top:o.top+'px'});o.u.dataset.side=o.side?'below':'above'}
  return {...best,HH,mid,band,gap,pad};
}

/** Leader lines from each moment on the time line to its item: straight when the moment sits under the
    item's words, otherwise an elbow along the item's near edge. */
export function leaderPaths(plan,{textWidth=u=>u.offsetWidth,color=u=>u.style.getPropertyValue('--c'),id=u=>u.dataset.id,dot=3.5}={}){
  const {mid,band}=plan;let lines='';
  for(const o of plan.out){const c=color(o.u),y0=o.side?mid+band/2-6:mid-band/2+6,edge=o.side?o.top:o.top+o.h,inside=o.a>=o.x+6&&o.a<=o.x+Math.min(o.w,textWidth(o.u))-6;
    const elbow=o.side?edge-8:edge+8,bx=o.x+14;
    lines+=`<path data-id="${id(o.u)}" d="M${o.a} ${y0} V${inside?edge:elbow}${inside?'':` H${bx} V${edge}`}" stroke="${c}"/>${dot?`<circle data-id="${id(o.u)}" cx="${o.a}" cy="${y0}" r="${dot}" fill="${c}"/>`:''}`;
  }
  return lines;
}

/** Lights one item (Pencil hover or a tap): it and everything carrying its data-id come forward; the rest fade. */
export function lightItem(stage,id,selector='[data-id]'){if(!stage)return;stage.classList.toggle('lit',!!id);
  for(const n of stage.querySelectorAll(selector))n.classList.toggle('on',!!id&&n.dataset.id===id)}
