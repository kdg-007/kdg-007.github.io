// KI-094 ThinkIt mind map: expanding or collapsing a topic re-arranges the map, so children sit beside their
// parent and collapsed branches leave no gaps; nothing overlaps; undo restores it in one step.
// Synthetic map only. Chromium and WebKit.
import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,readdirSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join,extname,sep} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(resolve(process.cwd(),'package.json')),{chromium,webkit}=require('playwright');
const root=resolve('.'),temp=mkdtempSync(join(tmpdir(),'saved-work-'));
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(temp,'key'),'-out',join(temp,'cert'),'-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.webmanifest':'application/manifest+json','.wasm':'application/wasm'};
const server=createServer({key:readFileSync(join(temp,'key')),cert:readFileSync(join(temp,'cert'))},(req,res)=>{
 const pathname=decodeURIComponent(new URL(req.url,'https://127.0.0.1').pathname),file=resolve(root,'.'+pathname+(pathname.endsWith('/')?'index.html':''));
 try{assert.ok(file.startsWith(root+sep));assert.ok(statSync(file).isFile());res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(readFileSync(file));}catch{res.writeHead(404);res.end();}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const origin='https://127.0.0.1:'+server.address().port;

const engines=process.env.STABILITY_CHROMIUM_ONLY||process.env.KEEPIT_BROWSER_ENGINE==='chromium'?[[chromium,'CHROMIUM']]:[[chromium,'CHROMIUM'],[webkit,'WEBKIT']];
// 1 central topic, 8 branches (two of them large), positioned as if arranged with everything expanded.
let seq=0;const nodes=[],add=(label,parentId,y)=>{const n={id:'m'+(seq++),shape:parentId?'subtopic':'topic',x:900,y,w:parentId?200:260,h:parentId?36:50,label,parentId,collapsed:false,pinned:false};nodes.push(n);return n;};
const centre=add('Central topic',null,3000);
const counts=[60,4,3,45,2,5,1,3];let y=100;
const branches=counts.map((count,i)=>{const b=add('Branch '+i,centre.id,y);for(let k=0;k<count;k++){add(`Item ${i}.${k}`,b.id,y);y+=44;}y+=60;return b;});
const project={format:'DIAGRAMIT',version:2,id:'mindtest00000000000000000000001',name:'Synthetic mind map',activePageId:'p1',
 pages:[{id:'p1',name:'Map',mode:'mind',nodes,edges:[],annotations:[],mindLayout:{style:'balanced',siblingGap:20,levelGap:100,branchGap:65,scope:'all',side:'right',order:'manual'}}],
 createdAt:'2026-12-29T00:00:00Z',updatedAt:'2026-12-29T00:00:00Z'};
try{
 for(const [engine,name] of engines){
  const browser=await engine.launch({headless:true});
  try{
   const context=await browser.newContext({viewport:{width:1280,height:820},ignoreHTTPSErrors:true,serviceWorkers:'block'});
   await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(origin+'/thinkit/ae77075fb58b3483a94b/index.html');
   await page.locator('#diStartCreate').click();await page.locator('[data-project-mode=flow]').click();
   await page.getByRole('button',{name:'Create blank project',exact:true}).click();
   await page.waitForFunction(()=>window.keepItAppFiles?.capture().then(c=>!!c,()=>false));
   await page.evaluate(async raw=>{const now=await window.keepItAppFiles.capture({opening:true});await window.keepItAppFiles.open(raw,now.token);},JSON.stringify(project));
   const state=async()=>JSON.parse((await page.evaluate(()=>window.keepItAppFiles.capture())).payload).pages[0].nodes;
   const toggle=async id=>{await page.locator(`#outlineTree [data-collapse-id="${id}"]`).first().dispatchEvent("click");await page.waitForTimeout(150);};
   // Collapse the two large branches and two small ones.
   for(const b of [branches[0],branches[3],branches[5],branches[7]])await toggle(b.id);
   let now=await state();const by=new Map(now.map(n=>[n.id,n])),c=by.get(centre.id);
   assert.deepEqual([c.x,c.y],[centre.x,centre.y],'the central topic stays where it is');
   // Every visible child sits beside its own parent and centred on it; first-level topics close up around the centre.
   for(const b of [branches[1],branches[2],branches[4],branches[6]]){
    const p=by.get(b.id),kids=now.filter(n=>n.parentId===b.id),top=Math.min(...kids.map(k=>k.y)),bottom=Math.max(...kids.map(k=>k.y+k.h));
    assert.ok(Math.abs((top+bottom)/2-(p.y+p.h/2))<40,`${b.label}: children centred on their parent`);
    for(const k of kids)assert.ok(k.x===p.x+p.w+100||k.x+k.w===p.x-100,`${k.label}: beside its parent`);
   }
   for(const b of branches)assert.ok(Math.abs(by.get(b.id).y-c.y)<500,`${b.label}: near the central topic once the big branches are collapsed`);
   // Expanding a big branch makes room for it: its items sit beside it and nothing overlaps.
   await toggle(branches[3].id);now=await state();
   const vis=now.filter(n=>{let p=now.find(x=>x.id===n.parentId);while(p){if(p.collapsed)return false;p=now.find(x=>x.id===p.parentId);}return true;});
   for(let i=0;i<vis.length;i++)for(let j=i+1;j<vis.length;j++){const a=vis[i],b=vis[j];
    assert.ok(!(Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)>3&&Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)>3),`${a.label} overlaps ${b.label}`);}
   const big=now.find(n=>n.id===branches[3].id),items=now.filter(n=>n.parentId===big.id);
   assert.ok(items.every(k=>k.x===big.x+big.w+100||k.x+k.w===big.x-100),'expanded items beside their parent');
   // Undo puts the previous arrangement back in one step.
   await page.locator('#btnUndo').dispatchEvent('click');await page.waitForTimeout(150);
   now=await state();assert.equal(now.find(n=>n.id===branches[3].id).collapsed,true,'undo collapses the branch again');
   assert.deepEqual(errors,[]);
   console.log(`THINKIT_MIND_COLLAPSE_${name}_PASS`);
   await context.close();
  }finally{await browser.close();}
 }
}finally{server.close();rmSync(temp,{recursive:true,force:true});}
