/* ThinkIt mind-map layout (KI-094): every topic is placed relative to its parent.
 * Pure and deterministic; reads the page and returns positions, writes nothing.
 *
 * - A child sits beside its own parent (to the right or left, by the parent's real width), so wide topics
 *   never overlap the next level, however many topics the map has.
 * - Each branch reserves the height its visible descendants need, so branches never overlap each other.
 * - The central topic stays where it is: arranging moves topics around it, not the whole map elsewhere.
 * - A pinned topic stays where it is, and its own children are arranged around it.
 * - Collapsed branches take no room; expanding one makes room for it.
 * - Order: by the topic's mindOrder, then the order on the page (or alphabetical when chosen).
 */
(function(root,factory){
 'use strict';
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.ThinkItMindLayout=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
 const finite=n=>n&&['x','y','w','h'].every(k=>Number.isFinite(n[k]));

 function model(page,settings){
  const nodes=page.nodes.filter(finite),byId=new Map(nodes.map(n=>[n.id,n])),index=new Map(nodes.map((n,i)=>[n.id,i])),kids=new Map();
  for(const n of nodes){const p=n.parentId&&byId.has(n.parentId)?n.parentId:null;if(p){if(!kids.has(p))kids.set(p,[]);kids.get(p).push(n);}}
  const order=settings.order==='alphabetical'
   ?(a,b)=>String(a.label||'').localeCompare(String(b.label||''))||index.get(a.id)-index.get(b.id)
   :(a,b)=>(Number.isFinite(a.mindOrder)?a.mindOrder:Infinity)-(Number.isFinite(b.mindOrder)?b.mindOrder:Infinity)||index.get(a.id)-index.get(b.id);
  for(const list of kids.values())list.sort(order);
  return {nodes,byId,children:n=>n.collapsed?[]:(kids.get(n.id)||[])};
 }

 // The tree root of a topic (following parents, safe against cycles).
 function rootOf(byId,n){const seen=new Set();while(n.parentId&&byId.has(n.parentId)&&!seen.has(n.id)){seen.add(n.id);n=byId.get(n.parentId);}return n;}

 function propose(page,settings={},opts={}){
  if(!page||!Array.isArray(page.nodes))throw Error('Mind-map layout needs a page');
  const space=clamp(Number(settings.siblingGap)||38,12,260),level=clamp(Number(settings.levelGap)||96,25,380),groupSpace=clamp(Number(settings.branchGap)||90,18,360);
  const {nodes,byId,children}=model(page,settings),pos={},spans=new Map();
  const span=n=>{if(spans.has(n.id))return spans.get(n.id);spans.set(n.id,n.h);
   const cc=children(n),total=cc.reduce((t,c)=>t+span(c),0)+Math.max(0,cc.length-1)*space;
   const h=Math.max(n.h+space*.35,total);spans.set(n.id,h);return h;};
  const place=(n,x,y)=>{pos[n.id]=n.pinned?{x:n.x,y:n.y}:{x,y};return pos[n.id];};
  // Lay out the children of `parent` (already placed at `at`) on one side, centred on the parent.
  const lay=(parent,at,side,list=children(parent))=>{
   const centre=at.y+parent.h/2,total=list.reduce((t,c)=>t+span(c),0)+Math.max(0,list.length-1)*space;let y=centre-total/2;
   for(const c of list){const h=span(c),x=side==='left'?at.x-level-c.w:at.x+parent.w+level,p=place(c,x,y+h/2-c.h/2);lay(c,p,side);y+=h+space;}};
  const sideOf=(n,top)=>n.mindSide==='left'||n.mindSide==='right'?n.mindSide:(n.x+n.w/2<top.x+top.w/2?'left':'right');

  const scope=opts.scopeRoot?byId.get(opts.scopeRoot):null;
  if(scope){
   // One branch: its topic stays put; its descendants are arranged on the side it grows towards.
   const top=rootOf(byId,scope),at={x:scope.x,y:scope.y};pos[scope.id]=at;
   if(scope===top)arrangeRoot(scope,at);else{let first=scope;while(first.parentId&&first.parentId!==top.id)first=byId.get(first.parentId);lay(scope,at,sideOf(first,top));}
   return pos;
  }
  // Whole map: each central topic keeps its place; separate trees are then kept apart.
  const roots=nodes.filter(n=>!n.parentId||!byId.has(n.parentId));
  const boxes=[];
  for(const r of roots){
   const at={x:r.x,y:r.y};pos[r.id]=at;arrangeRoot(r,at);
   const ids=[r.id];for(let i=0;i<ids.length;i++)for(const c of children(byId.get(ids[i])))ids.push(c.id);
   const box=bbox(ids);
   // Move this tree below any tree it would overlap (pinned topics stay where they are).
   let shift=0;for(const b of boxes)if(box.x<b.x+b.w&&box.x+box.w>b.x&&box.y+shift<b.y+b.h+groupSpace&&box.y+box.h+shift>b.y-groupSpace)shift=Math.max(shift,b.y+b.h+groupSpace-box.y);
   if(shift)for(const id of ids)if(!byId.get(id).pinned)pos[id]={x:pos[id].x,y:pos[id].y+shift};
   boxes.push({...box,y:box.y+shift});
  }
  return pos;

  function bbox(ids){let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;for(const id of ids){const n=byId.get(id),p=pos[id];x0=Math.min(x0,p.x);y0=Math.min(y0,p.y);x1=Math.max(x1,p.x+n.w);y1=Math.max(y1,p.y+n.h);}return{x:x0,y:y0,w:x1-x0,h:y1-y0};}
  function arrangeRoot(r,at){
   const cc=children(r);
   if(settings.style==='radial')return radial(r,at,cc);
   if(settings.style==='one-sided')return lay(r,at,settings.side==='left'?'left':'right',cc);
   // Balanced: topics marked left or right keep their side; the rest go to the shorter side.
   const left=[],right=[];let lh=0,rh=0;
   for(const c of cc){const s=c.mindSide==='left'||c.mindSide==='right'?c.mindSide:rh<=lh?'right':'left';
    if(s==='left'){left.push(c);lh+=span(c)+space;}else{right.push(c);rh+=span(c)+space;}}
   lay(r,at,'left',left);lay(r,at,'right',right);
  }
  function radial(r,at,cc){
   // First-level branches around the topic, each in a sector sized by its descendants; deeper levels as above.
   const weights=cc.map(c=>Math.max(1,Math.ceil(span(c)/(c.h+space)))),sum=weights.reduce((a,b)=>a+b,0)||1,radius=Math.max(280,sum*25);
   const cx=at.x+r.w/2,cy=at.y+r.h/2;let current=-Math.PI;
   cc.forEach((c,i)=>{const step=2*Math.PI*weights[i]/sum,theta=current+step/2;current+=step;const side=Math.cos(theta)<0?'left':'right';
    const p=place(c,cx+Math.cos(theta)*radius-c.w/2,cy+Math.sin(theta)*radius*.85-c.h/2);lay(c,p,side);});
  }
 }

 // Where a dragged topic was dropped decides its side (for first-level topics) and its place among its siblings.
 function dropOrder(page,id,drop,settings={}){
  const {byId,children}=model(page,settings),n=byId.get(id);if(!n||!n.parentId||!byId.has(n.parentId))return null;
  const parent=byId.get(n.parentId),top=rootOf(byId,n),firstLevel=parent.id===top.id;
  const side=firstLevel?(drop.x+n.w/2<top.x+top.w/2?'left':'right'):null;
  const siblings=(byId.get(parent.id).collapsed?[]:children(parent)).filter(s=>s.id!==id&&(!firstLevel||(s.mindSide||'right')===(side||'right')||s.mindSide==null));
  const before=siblings.filter(s=>s.y+s.h/2<drop.y+n.h/2),order=[...before,n,...siblings.filter(s=>!before.includes(s))];
  const all=children(parent),rest=all.filter(s=>!order.includes(s));
  return {side,order:[...order,...rest].map(s=>s.id)};
 }
 return {propose,dropOrder};
});
