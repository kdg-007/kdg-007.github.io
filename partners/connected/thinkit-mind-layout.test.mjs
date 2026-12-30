// KI-094 ThinkIt mind map: topics are placed relative to their own parent, collapsed branches take no room,
// and nothing overlaps, even with hundreds of topics. Synthetic map only.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
// Loaded as the browser loads it (a plain script that sets ThinkItMindLayout), whatever Node's module settings.
const sandbox={};sandbox.globalThis=sandbox;vm.runInNewContext(readFileSync('thinkit/ae77075fb58b3483a94b/assets/mind-layout.js','utf8'),sandbox);
const L=sandbox.ThinkItMindLayout;assert.equal(typeof L?.propose,'function','mind-layout.js defines ThinkItMindLayout.propose');

// A big synthetic map: 11 first-level branches, some with up to 120 children, a few with grandchildren.
let seq=0;const nodes=[],add=(label,parentId,w=160)=>{const n={id:'n'+(seq++),label,parentId,x:100+seq*3,y:100+seq*37,w,h:36,collapsed:false,pinned:false};nodes.push(n);return n;};
const root=add('Model',null,280);root.x=1500;root.y=9000;root.h=50;
const sizes=[120,40,50,3,11,1,2,1,90,4,6];
sizes.forEach((count,i)=>{const b=add('Branch '+i,root.id,220);for(let k=0;k<count;k++){const c=add(`Topic ${i}.${k} with a longer label`,b.id,160+(k%5)*40);if(k%17===0)for(let g=0;g<3;g++)add(`Detail ${i}.${k}.${g}`,c.id,140);}});
const page={nodes},settings={style:'balanced',siblingGap:20,levelGap:100,branchGap:65,order:'manual'};
const byId=new Map(nodes.map(n=>[n.id,n]));
const visible=()=>nodes.filter(n=>{let p=byId.get(n.parentId);while(p){if(p.collapsed)return false;p=byId.get(p.parentId);}return true;});
const arrange=()=>{const pos=L.propose(page,settings);for(const n of nodes)if(pos[n.id]){n.x=pos[n.id].x;n.y=pos[n.id].y;}};
const overlaps=()=>{const v=visible();let hits=0;for(let i=0;i<v.length;i++)for(let j=i+1;j<v.length;j++){const a=v[i],b=v[j];
 if(Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)>3&&Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)>3)hits++;}return hits;};
const height=()=>{const v=visible();return Math.max(...v.map(n=>n.y+n.h))-Math.min(...v.map(n=>n.y));};

arrange();
assert.deepEqual([root.x,root.y],[1500,9000],'the central topic stays where it is');
assert.equal(overlaps(),0,`${nodes.length} topics: nothing overlaps`);
// Relative to the parent: each child starts one level gap beyond its own parent's edge (by the parent's real width).
for(const n of visible()){const p=byId.get(n.parentId);if(!p)continue;
 const right=n.x>p.x;assert.equal(right?n.x:n.x+n.w,right?p.x+p.w+100:p.x-100,`${n.label}: placed beside its parent`);}
const full=height();

// Collapse most branches: the rest close up around the central topic, and children stay beside their parent.
const first=nodes.filter(n=>n.parentId===root.id);
for(const b of first)if(!['Branch 1','Branch 3','Branch 9'].includes(b.label))b.collapsed=true;
arrange();
assert.equal(overlaps(),0,'after collapsing: nothing overlaps');
assert.ok(height()<full/4,`after collapsing the map is compact (${height()} < ${full}/4)`);
for(const b of first.filter(b=>!b.collapsed)){
 const kids=nodes.filter(n=>n.parentId===b.id),top=Math.min(...kids.map(k=>k.y)),bottom=Math.max(...kids.map(k=>k.y+k.h));
 assert.ok(top<=b.y+b.h&&bottom>=b.y,`${b.label}: its children are centred on it, not left far away`);
 assert.ok(Math.abs((top+bottom)/2-(b.y+b.h/2))<60,`${b.label}: children centred on their parent`);
}
// Every first-level topic is within reach of the centre once most are collapsed.
for(const b of first)assert.ok(Math.abs(b.y-root.y)<1200,`${b.label} sits near the central topic`);

// Expanding again makes room: no overlaps, children beside their parent.
for(const b of first)b.collapsed=false;arrange();
assert.equal(overlaps(),0,'expanded again: nothing overlaps');

// A pinned topic stays put; its children are arranged around it.
const pin=first[4];pin.pinned=true;pin.x=4000;pin.y=200;arrange();
assert.deepEqual([pin.x,pin.y],[4000,200]);
for(const c of nodes.filter(n=>n.parentId===pin.id))assert.ok(c.x===pin.x+pin.w+100||c.x+c.w===pin.x-100,'children of a pinned topic sit beside it');
console.log('THINKIT_MIND_LAYOUT_PASS');
