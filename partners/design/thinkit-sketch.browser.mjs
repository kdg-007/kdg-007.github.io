import assert from 'node:assert/strict';
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';

const require=createRequire(resolve('package.json'));
const { chromium,webkit }=require('playwright');
const root=resolve('.'),temp=mkdtempSync(join(tmpdir(),'thinkit-tl-'));
const key=join(temp,'key.pem'),cert=join(temp,'cert.pem');
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,
 '-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.webmanifest':'application/manifest+json'};
const server=createServer({key:readFileSync(key),cert:readFileSync(cert)},async(req,res)=>{
 try{
  const url=new URL(req.url,'https://127.0.0.1');
  const path=resolve(root,'.'+url.pathname+(url.pathname.endsWith('/')?'index.html':''));
  assert.ok(path.startsWith(root+sep));
  const bytes=await readFile(path);
  res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream','Cache-Control':'no-store'});
  res.end(bytes);
 }catch{res.writeHead(404).end();}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const origin='https://127.0.0.1:'+server.address().port;
const image={name:"proof.png",mimeType:"image/png",buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8SsAAAAASUVORK5CYII=","base64")};
const paths=['/thinkit/','/partners/connected/?connected-app=thinkit'];


// Pencil strokes as the iPad sends them: pointer events with pointerType "pen", in screen coordinates.
const ink=(frame,strokes,{type='pen',id=7}={})=>frame.evaluate(({strokes,type,id})=>{
 const svg=document.getElementById('diagramSvg'),r=svg.getBoundingClientRect();
 const fire=(kind,p,extra={})=>svg.dispatchEvent(new PointerEvent(kind,{pointerType:type,pointerId:id,isPrimary:true,clientX:r.left+p.x,clientY:r.top+p.y,pressure:kind==='pointerup'?0:.5,buttons:kind==='pointerup'?0:1,bubbles:true,cancelable:true,composed:true,...extra}));
 for(const s of strokes){fire('pointerdown',s[0]);for(const p of s.slice(1))fire('pointermove',p);fire('pointerup',s.at(-1));}
},{strokes,type,id});
const touchTap=(frame,n)=>frame.evaluate(n=>{const svg=document.getElementById('diagramSvg'),r=svg.getBoundingClientRect();
 for(let i=0;i<n;i++)svg.dispatchEvent(new PointerEvent('pointerdown',{pointerType:'touch',pointerId:40+i,clientX:r.left+600+i*30,clientY:r.top+500,bubbles:true,cancelable:true}));
 for(let i=0;i<n;i++)svg.dispatchEvent(new PointerEvent('pointerup',{pointerType:'touch',pointerId:40+i,clientX:r.left+600+i*30,clientY:r.top+500,bubbles:true,cancelable:true}));},n);
const wob=(i)=>Math.sin(i*1.7)*1.5;
const along=(pts,per=14)=>pts.flatMap((p,i)=>i?Array.from({length:per},(_,k)=>({x:pts[i-1].x+(p.x-pts[i-1].x)*(k+1)/per+wob(i*per+k),y:pts[i-1].y+(p.y-pts[i-1].y)*(k+1)/per+wob(i*per+k+3)})):[p]);
const box=(x,y,w,h)=>along([{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h},{x:x+4,y:y+3}]);
const diamond=(cx,cy,w,h)=>along([{x:cx,y:cy-h/2},{x:cx+w/2,y:cy},{x:cx,y:cy+h/2},{x:cx-w/2,y:cy},{x:cx+3,y:cy-h/2+2}]);
const ellipse=(cx,cy,rx,ry)=>Array.from({length:70},(_,i)=>{const a=i/64*2*Math.PI;return{x:cx+rx*Math.cos(a)+wob(i),y:cy+ry*Math.sin(a)+wob(i+2)}});
const line=(a,b)=>along([a,b],30);
const zigzag=(x,y,w,h)=>along(Array.from({length:7},(_,i)=>({x:x+(i%2?w:0),y:y+i*h/6})),10);
const model=frame=>frame.evaluate(()=>{const h=window.ThinkItSketchHost;return{mode:h.mode(),nodes:h.nodes().map(n=>({id:n.id,shape:n.shape,w:n.w,h:n.h,parentId:n.parentId})),edges:h.edges().map(e=>[e.from,e.to])}});

async function check(browser,engine){
 const context=await browser.newContext({viewport:{width:1180,height:820},ignoreHTTPSErrors:true,serviceWorkers:'block'});
 try{
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>{if(!/setPointerCapture/.test(e.message))errors.push(e.message);});  // test-made touches have no real pointer to capture
  await page.goto(origin+'/partners/connected/?connected-app=thinkit',{waitUntil:'domcontentloaded'});
  const shell=page.frameLocator('iframe[title="ThinkIt diagramming and Mind Map workspace"]');
  await shell.locator('#diStartCreate').click();await shell.locator('[data-project-mode=flow]').click();
  await shell.getByRole('button',{name:'Create blank project',exact:true}).click();
  const frame=page.frames().find(f=>f.url().includes('/thinkit/ae77075fb58b3483a94b/'));
  await frame.waitForFunction(()=>window.ThinkItSketchHost?.mode()==='flow');
  const pill=shell.locator('.sketch-toggle');await pill.waitFor();assert.equal(await pill.getAttribute('aria-pressed'),'true','Sketch is on by default');
  const start=(await model(frame)).nodes.length;
  // A box becomes a process step at the size drawn, with its label box open for the Pencil (or keyboard).
  await ink(frame,[box(120,140,200,90)]);
  let m=await model(frame);assert.equal(m.nodes.length,start+1);const step=m.nodes.at(-1);assert.equal(step.shape,'process');assert.ok(Math.abs(step.w-200)<12&&Math.abs(step.h-90)<12,'drawn size kept');
  await shell.locator('textarea.editing-text').waitFor();await shell.locator('textarea.editing-text').fill('Collect data');await shell.locator('textarea.editing-text').press('Enter');
  await shell.locator('#nodeLayer').getByText('Collect data').waitFor();
  // A diamond is a decision; a circle is a start / end.
  await ink(frame,[diamond(560,185,190,120)]);await shell.locator('textarea.editing-text').press('Escape');
  await ink(frame,[ellipse(860,185,80,45)]);await shell.locator('textarea.editing-text').press('Escape');
  m=await model(frame);assert.deepEqual(m.nodes.slice(-3).map(n=>n.shape),['process','decision','terminator']);
  const [a,d,t]=m.nodes.slice(-3).map(n=>n.id);
  // A line from one shape to another connects them; a line out into space adds the next step there.
  await ink(frame,[line({x:250,y:185},{x:540,y:190})]);
  m=await model(frame);assert.ok(m.edges.some(([f,to])=>f===a&&to===d),'box connected to diamond');
  await ink(frame,[line({x:560,y:230},{x:565,y:430})]);
  m=await model(frame);const grown=m.nodes.find(n=>![a,d,t].includes(n.id)&&m.edges.some(([f,to])=>f===d&&to===n.id));assert.ok(grown,'a new step grew out of the decision');
  await shell.locator('textarea.editing-text').fill('Fix it');await shell.locator('textarea.editing-text').press('Enter');
  // Scribbling over the circle removes it; a two-finger tap brings it back, a three-finger tap removes it again.
  const before=(await model(frame)).nodes.length;
  await ink(frame,[zigzag(810,150,100,70)]);assert.equal((await model(frame)).nodes.length,before-1,'scribbled-out shape removed');
  await touchTap(frame,2);assert.equal((await model(frame)).nodes.length,before,'two-finger tap undoes');
  await touchTap(frame,3);assert.equal((await model(frame)).nodes.length,before-1,'three-finger tap redoes');
  // A Pencil tap selects; two taps open the label.
  await ink(frame,[[{x:200,y:180}]]);await ink(frame,[[{x:200,y:180}]]);await shell.locator('textarea.editing-text').waitFor();
  assert.equal(await shell.locator('textarea.editing-text').inputValue(),'');await shell.locator('textarea.editing-text').press('Escape');
  assert.match(await shell.locator('#nodeLayer').textContent(),/Collect data/,'escaping keeps the label');
  // A finger is not ink; and with Sketch off, the Pencil works as before.
  const n0=(await model(frame)).nodes.length;
  await ink(frame,[box(150,450,160,80)],{type:'touch',id:30});assert.equal((await model(frame)).nodes.length,n0,'finger strokes do not draw');
  await pill.click();assert.equal(await pill.getAttribute('aria-pressed'),'false');
  await ink(frame,[box(150,450,160,80)]);assert.equal((await model(frame)).nodes.length,n0,'Sketch off: no shapes from the Pencil');
  await pill.click();
  // Saved like any edit: it comes back after reopening.
  const saved=(await model(frame)).nodes.length;
  await frame.waitForFunction(()=>!/Unsaved/.test(document.body.textContent),null,{timeout:15000}).catch(()=>{});await page.waitForTimeout(1500);
  await page.reload({waitUntil:'domcontentloaded'});
  let again;for(let i=0;i<100&&!again;i++){again=page.frames().find(f=>f.url().includes('/thinkit/ae77075fb58b3483a94b/'));if(!again)await page.waitForTimeout(100);}
  await again.waitForFunction(()=>window.ThinkItSketchHost);await page.waitForTimeout(800);
  if(await shell.locator('#diStartResume').isVisible().catch(()=>false))await shell.locator('#diStartResume').click();
  await again.waitForFunction(n=>window.ThinkItSketchHost?.mode()==='flow'&&window.ThinkItSketchHost.nodes().length===n,saved,{timeout:15000});
  await shell.locator('#nodeLayer').getByText('Collect data').waitFor();
  assert.deepEqual(errors,[],errors.join('\n'));
 }finally{await context.close();}
}

async function checkMind(browser){
 const context=await browser.newContext({viewport:{width:1180,height:820},ignoreHTTPSErrors:true,serviceWorkers:'block'});
 try{
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const page=await context.newPage();
  await page.goto(origin+'/partners/connected/?connected-app=thinkit',{waitUntil:'domcontentloaded'});
  const shell=page.frameLocator('iframe[title="ThinkIt diagramming and Mind Map workspace"]');
  await shell.locator('#diStartCreate').click();await shell.locator('[data-project-mode=mind]').click();
  await shell.getByRole('button',{name:'Create blank project',exact:true}).click();
  const frame=page.frames().find(f=>f.url().includes('/thinkit/ae77075fb58b3483a94b/'));
  await frame.waitForFunction(()=>window.ThinkItSketchHost?.mode()==='mind');
  const start=await model(frame),hasTopic=start.nodes.some(n=>n.shape==='topic');
  await ink(frame,[ellipse(250,520,90,50)]);await shell.locator('textarea.editing-text').press('Escape');
  await ink(frame,[box(600,470,160,70)]);await shell.locator('textarea.editing-text').press('Escape');
  let m=await model(frame);const [c,b]=m.nodes.slice(-2);
  assert.equal(c.shape,hasTopic?'idea':'topic','a circle is the main topic (or an idea once there is one)');assert.equal(b.shape,'subtopic','a box is a subtopic');
  await ink(frame,[line({x:300,y:520},{x:640,y:505})]);
  m=await model(frame);assert.equal(m.nodes.find(n=>n.id===b.id).parentId,c.id,'a line puts the second shape under the first');
  await ink(frame,[line({x:640,y:505},{x:300,y:520})]);
  m=await model(frame);assert.equal(m.nodes.find(n=>n.id===c.id).parentId,start.nodes.find(n=>n.id===c.id)?.parentId??null,'no loops: a shape cannot go under its own branch');
 }finally{await context.close();}
}
const engines=process.env.STABILITY_CHROMIUM_ONLY?[['chromium',chromium]]:[['chromium',chromium],['webkit',webkit]];
try{for(const [name,engine] of engines){const browser=await engine.launch({headless:true});try{await check(browser,name);await checkMind(browser);console.log(`THINKIT_SKETCH_TO_DIAGRAM_${name.toUpperCase()}_PASS`);}finally{await browser.close();}}}
finally{server.close();rmSync(temp,{recursive:true,force:true});}
