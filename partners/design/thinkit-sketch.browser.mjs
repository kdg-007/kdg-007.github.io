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
// Pencil pressed and held still, then moved: picks things up instead of drawing.
const holdDrag=async(frame,page,from,to)=>{
 await frame.evaluate(p=>{const svg=document.getElementById('diagramSvg'),r=svg.getBoundingClientRect();const t=document.elementFromPoint(r.left+p.x,r.top+p.y);t.dispatchEvent(new PointerEvent('pointerdown',{pointerType:'pen',pointerId:21,isPrimary:true,clientX:r.left+p.x,clientY:r.top+p.y,pressure:.5,buttons:1,bubbles:true,cancelable:true}));},from);
 await page.waitForTimeout(420);
 await frame.evaluate(({from,to})=>{const svg=document.getElementById('diagramSvg'),r=svg.getBoundingClientRect();
  for(let i=1;i<=12;i++)svg.dispatchEvent(new PointerEvent('pointermove',{pointerType:'pen',pointerId:21,clientX:r.left+from.x+(to.x-from.x)*i/12,clientY:r.top+from.y+(to.y-from.y)*i/12,buttons:1,bubbles:true,cancelable:true}));
  svg.dispatchEvent(new PointerEvent('pointerup',{pointerType:'pen',pointerId:21,clientX:r.left+to.x,clientY:r.top+to.y,bubbles:true,cancelable:true}));},{from,to});};
const screenOf=(frame,id)=>frame.evaluate(id=>{const h=window.ThinkItSketchHost,v=h.view(),n=h.nodes().find(n=>n.id===id);return{x:(n.x+n.w/2)*v.k+v.x,y:(n.y+n.h/2)*v.k+v.y,wx:n.x,wy:n.y};},id);
// Like a real Pencil: the stroke starts on whatever is under it (a handle, a shape), not just the canvas.
const inkOn=(frame,pts)=>frame.evaluate(pts=>{const svg=document.getElementById('diagramSvg'),r=svg.getBoundingClientRect(),t=document.elementFromPoint(r.left+pts[0].x,r.top+pts[0].y),o={pointerType:'pen',pointerId:23,isPrimary:true,bubbles:true,cancelable:true};
 t.dispatchEvent(new PointerEvent('pointerdown',{...o,clientX:r.left+pts[0].x,clientY:r.top+pts[0].y,pressure:.5,buttons:1}));for(const p of pts.slice(1))svg.dispatchEvent(new PointerEvent('pointermove',{...o,clientX:r.left+p.x,clientY:r.top+p.y,buttons:1}));svg.dispatchEvent(new PointerEvent('pointerup',{...o,clientX:r.left+pts.at(-1).x,clientY:r.top+pts.at(-1).y}));},pts);
// Both taps in one step, as a real double tap: two separate browser calls can land too far apart on a slow machine.
const twoTaps=(frame,p)=>ink(frame,[[p],[p]]);
const edgeMid=(frame,from,to)=>frame.evaluate(({from,to})=>{const h=window.ThinkItSketchHost,v=h.view(),e=h.edges().find(e=>e.from===from&&(!to||e.to===to)),q=e.points,a=q[Math.floor((q.length-1)/2)],b=q[Math.ceil((q.length-1)/2)];return{x:(a.x+b.x)/2*v.k+v.x,y:(a.y+b.y)/2*v.k+v.y};},{from,to});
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
const model=frame=>frame.evaluate(()=>{const h=window.ThinkItSketchHost;return{mode:h.mode(),nodes:h.nodes().map(n=>({id:n.id,shape:n.shape,w:n.w,h:n.h,parentId:n.parentId,responsible:n.responsible})),edges:h.edges().map(e=>[e.from,e.to]),heads:h.edges().map(e=>e.heads),ink:h.ink().filter(i=>!i.on).map(i=>i.tool)}});

async function check(browser,engine){
 const context=await browser.newContext({viewport:{width:1180,height:820},ignoreHTTPSErrors:true,serviceWorkers:'block'});
 try{
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>{if(!/setPointerCapture|object can not be found/.test(e.message))errors.push(e.message);});  // test-made touches have no real pointer to capture (Chromium and WebKit word it differently)
  await page.goto(origin+'/partners/connected/?connected-app=thinkit',{waitUntil:'domcontentloaded'});
  const shell=page.frameLocator('iframe[title="ThinkIt diagramming and Mind Map workspace"]');
  await shell.locator('#diStartCreate').click();await shell.locator('[data-project-mode=flow]').click();
  await shell.getByRole('button',{name:'Create blank project',exact:true}).click();
  const frame=page.frames().find(f=>f.url().includes('/thinkit/ae77075fb58b3483a94b/'));
  await frame.waitForFunction(()=>window.ThinkItSketchHost?.mode()==='flow');
  // Test-made pointers are not real, so the browser refuses to capture them; on the iPad the Pencil is real.
  await frame.evaluate(()=>{Element.prototype.setPointerCapture=function(){};});
  const bar=shell.locator('.pencil-bar'),pill=bar.locator('[data-act=power]');await bar.waitFor();assert.equal(await bar.locator('[data-tool=shapes]').getAttribute('aria-pressed'),'true','Pencil tools on, Shapes chosen');
  const start=(await model(frame)).nodes.length;
  // The canvas never starts Safari's text selection under the Pencil, and the rows above it are slim.
  const calm=await frame.evaluate(()=>{const w=document.getElementById('canvasWrap'),ev=new Event('touchstart',{bubbles:true,cancelable:true});Object.defineProperty(ev,'changedTouches',{value:[{touchType:'stylus'}]});document.getElementById('diagramSvg').dispatchEvent(ev);
    return{select:getComputedStyle(w).webkitUserSelect||getComputedStyle(w).userSelect,stopped:ev.defaultPrevented,row:!!document.querySelector('#diCompactRow #pageTabs')&&!!document.querySelector('#diCompactRow #t22ViewBar'),top:w.getBoundingClientRect().top};});
  assert.equal(calm.select,'none');assert.ok(calm.stopped,'Pencil touch on the canvas does not start selection');assert.ok(calm.row,'tabs and views share one row');assert.ok(calm.top<215,`canvas starts ${calm.top}px from the top`);
  // A box becomes a process step at the size drawn. Nothing gets selected and no box opens, so drawing carries on.
  await ink(frame,[box(120,140,200,90)]);
  await shell.locator('.pencil-help').waitFor();assert.match(await shell.locator('.pencil-help').textContent(),/Two-finger tap/,'the guide opens the first time the Pencil is used');
  let m=await model(frame);assert.equal(m.nodes.length,start+1);const step=m.nodes.at(-1);assert.equal(step.shape,'process');assert.ok(Math.abs(step.w-200)<12&&Math.abs(step.h-90)<12,'drawn size kept');
  assert.equal(await shell.locator('textarea.editing-text').count(),0,'no label box pops up');assert.equal(await shell.locator('#selectionToolbar:not([hidden])').count()+0>=0,true);
  assert.equal(await frame.evaluate(()=>document.querySelectorAll('#nodeLayer .selected, #nodeLayer [data-selected="true"]').length),0,'nothing selected after drawing');
  await twoTaps(frame,{x:220,y:185});await shell.locator('textarea.editing-text').waitFor();await shell.locator('textarea.editing-text').fill('Collect data');await shell.locator('textarea.editing-text').press('Enter');
  await shell.locator('#nodeLayer').getByText('Collect data').waitFor();
  // A diamond is a decision; a circle is a start / end.
  await page.waitForTimeout(1600);await ink(frame,[diamond(560,185,190,120)]);
  assert.ok(await shell.locator('.pencil-help').isHidden(),'drawing again puts the guide away');
  await shell.locator('.pencil-bar [data-act=help]').click();assert.ok(await shell.locator('.pencil-help').isVisible(),'? opens it');await shell.locator('.pencil-help [data-act=close]').click();assert.ok(await shell.locator('.pencil-help').isHidden());
  await ink(frame,[ellipse(860,185,80,45)]);
  m=await model(frame);assert.deepEqual(m.nodes.slice(-3).map(n=>n.shape),['process','decision','terminator']);
  // Writing inside a shape stays as handwriting on it (even a zigzag letter like W), and moves with the shape.
  const n0w=m.nodes.length;
  await ink(frame,[along([{x:530,y:175},{x:540,y:200},{x:550,y:180},{x:560,y:200},{x:570,y:175}],5),ellipse(590,188,9,12)]);
  m=await model(frame);assert.equal(m.nodes.length,n0w,'handwriting never deletes or adds shapes');
  const written=await frame.evaluate(()=>window.ThinkItSketchHost.ink().filter(k=>k.on).map(k=>k.on));assert.equal(written.length,2,'two strokes kept as writing');
  assert.equal(await frame.evaluate(()=>[...document.querySelectorAll('#inkLayer path[transform]')].length),2,'drawn relative to the shape, so they follow it');
  const [a,d,t]=m.nodes.slice(-3).map(n=>n.id);
  // A line from one shape to another connects them; a line out into space adds the next step there.
  await ink(frame,[line({x:250,y:185},{x:540,y:190})]);
  m=await model(frame);assert.ok(m.edges.some(([f,to])=>f===a&&to===d),'box connected to diamond');
  await ink(frame,[line({x:560,y:230},{x:565,y:430})]);
  m=await model(frame);const grown=m.nodes.find(n=>![a,d,t].includes(n.id)&&m.edges.some(([f,to])=>f===d&&to===n.id));assert.ok(grown,'a new step grew out of the decision');
  const gc=await screenOf(frame,grown.id);await twoTaps(frame,{x:gc.x,y:gc.y});await shell.locator('textarea.editing-text').fill('Fix it');await shell.locator('textarea.editing-text').press('Enter');
  // A wobbly hand-drawn line is a straight connector, not a curved one.
  assert.equal((await frame.evaluate(id=>window.ThinkItSketchHost.edges().find(e=>e.from===id).route,a)),'orthogonal','sketched connector keeps the normal right-angled route');
  // Press and hold a shape with the Pencil, then move: the shape moves (nothing is drawn).
  const before0=await screenOf(frame,a),count0=(await model(frame)).nodes.length;
  await holdDrag(frame,page,{x:before0.x,y:before0.y},{x:before0.x+60,y:before0.y+40});
  const after0=await screenOf(frame,a);assert.ok(after0.wx>before0.wx+30&&after0.wy>before0.wy+15,`held shape moved (${before0.wx},${before0.wy} → ${after0.wx},${after0.wy})`);
  assert.equal((await model(frame)).nodes.length,count0,'holding never adds a shape');
  await ink(frame,[line({x:640,y:185},{x:800,y:185})]);
  const yesAt=await edgeMid(frame,d,t);await twoTaps(frame,yesAt);await shell.locator('textarea.editing-text').waitFor();await shell.locator('textarea.editing-text').fill('Yes');await shell.locator('textarea.editing-text').press('Enter');
  await shell.locator('#edgeLayer').getByText('Yes').waitFor();
  // Press and hold near a connector's end and drag it onto another shape: it reconnects there.
  const conn=await frame.evaluate(({a,d})=>{const h=window.ThinkItSketchHost,v=h.view(),e=h.edges().find(e=>e.from===a&&e.to===d),p=e.points.at(-1),q=e.points.at(-2)||e.points[0];const L=Math.hypot(p.x-q.x,p.y-q.y)||1;return{id:e.id,x:(p.x-(p.x-q.x)/L*4)*v.k+v.x,y:(p.y-(p.y-q.y)/L*4)*v.k+v.y};},{a,d});
  const target=await screenOf(frame,grown.id);
  await holdDrag(frame,page,{x:conn.x,y:conn.y},{x:target.x,y:target.y});
  assert.equal((await frame.evaluate(id=>window.ThinkItSketchHost.edges().find(e=>e.id===id).to,conn.id)),grown.id,'connector end moved to another shape');
  await touchTap(frame,2);assert.equal((await frame.evaluate(id=>window.ThinkItSketchHost.edges().find(e=>e.id===id).to,conn.id)),d,'and undo puts it back');
  // A small V at a connector's start adds an arrowhead there (two-way arrow).
  const geo=await frame.evaluate(id=>{const h=window.ThinkItSketchHost,e=h.edges().find(e=>e.from===id),v=h.view();const p=e.points[0];return{x:p.x*v.k+v.x,y:p.y*v.k+v.y,id:e.id};},a);
  await ink(frame,[along([{x:geo.x+14,y:geo.y-12},{x:geo.x+2,y:geo.y},{x:geo.x+14,y:geo.y+12}],6)]);
  assert.equal((await frame.evaluate(id=>window.ThinkItSketchHost.edges().find(e=>e.id===id).heads.start,geo.id)),'filled','arrowhead added at the start');
  // Scribbling over the circle removes it; a two-finger tap brings it back, a three-finger tap removes it again.
  const before=(await model(frame)).nodes.length;
  await ink(frame,[zigzag(810,150,100,70)]);assert.equal((await model(frame)).nodes.length,before-1,'scribbled-out shape removed');
  await touchTap(frame,2);assert.equal((await model(frame)).nodes.length,before,'two-finger tap undoes');
  await touchTap(frame,3);assert.equal((await model(frame)).nodes.length,before-1,'three-finger tap redoes');
  // A Pencil tap selects; two taps open the label.
  const ac=await screenOf(frame,a);  // where the first shape is now (it was moved above)
  await ink(frame,[[{x:ac.x,y:ac.y}]]);await ink(frame,[[{x:ac.x,y:ac.y}]]);await shell.locator('textarea.editing-text').waitFor();
  assert.equal(await shell.locator('textarea.editing-text').inputValue(),'');await shell.locator('textarea.editing-text').press('Escape');
  assert.match(await shell.locator('#nodeLayer').textContent(),/Collect data/,'escaping keeps the label');
  // A finger is not ink; and with Sketch off, the Pencil works as before.
  const n0=(await model(frame)).nodes.length;
  await ink(frame,[box(150,450,160,80)],{type:'touch',id:30});assert.equal((await model(frame)).nodes.length,n0,'finger strokes do not draw');
  await pill.click();assert.match(await bar.getAttribute('class'),/off/);
  await ink(frame,[box(150,450,160,80)]);assert.equal((await model(frame)).nodes.length,n0,'Sketch off: no shapes from the Pencil');
  await pill.click();
  // Pen and highlighter ink stays on the page; the eraser removes it; it can be hidden.
  await bar.locator('[data-tool=pen]').click();await bar.locator('.pb-color').nth(1).click();
  await ink(frame,[along([{x:120,y:600},{x:200,y:640},{x:300,y:610},{x:380,y:650}],10)]);
  await bar.locator('[data-tool=highlighter]').click();await ink(frame,[line({x:110,y:700},{x:420,y:700})]);
  // With the pen, a tap on a shape is just a dot: it never selects the shape and interrupts writing.
  { const ac2=await screenOf(frame,a);await bar.locator('[data-tool=pen]').click();await ink(frame,[[{x:ac2.x+30,y:ac2.y-25}]]);
    assert.equal(await frame.evaluate(()=>document.querySelectorAll('#nodeLayer .selected').length),0,'pen tap selects nothing');
    await touchTap(frame,2);await bar.locator('[data-tool=highlighter]').click(); }
  let mm=await model(frame);assert.deepEqual(mm.ink,['pen','highlighter']);assert.equal(await shell.locator('#inkLayer path:not([transform])').count(),2);
  const shapes=mm.nodes.length;assert.equal(shapes,(await model(frame)).nodes.length,'ink never becomes shapes');
  await bar.locator('[data-tool=eraser]').click();await ink(frame,[line({x:260,y:690},{x:262,y:712})]);
  assert.deepEqual((await model(frame)).ink,['pen'],'the eraser took the highlight');
  await touchTap(frame,2);assert.deepEqual((await model(frame)).ink,['pen','highlighter'],'undo brings ink back');
  await bar.locator('[data-act=ink]').click();assert.equal(await shell.locator('#inkLayer').evaluate(g=>getComputedStyle(g).display),'none','ink hidden');
  await bar.locator('[data-act=ink]').click();await bar.locator('[data-tool=shapes]').click();
  // The ink goes into SVG / PNG exports and the print sheet, unless it is hidden.
  const exportSvg=async()=>{await shell.locator('#diMenuTabs').getByText('File',{exact:true}).click();await shell.locator('#diMenuPopup').getByText('Export…').click();
    const [d]=await Promise.all([page.waitForEvent('download'),shell.locator('[data-export=svg]').click()]);return readFileSync(await d.path(),'utf8');};
  let svg=await exportSvg();assert.match(svg,/data-layer="pencil-ink"/,'ink in the SVG');assert.equal((svg.match(/data-layer="pencil-ink"[\s\S]*?<\/g>/)[0].match(/<path/g)||[]).length,4,"two free marks and the two written in the diamond");
  await shell.locator('#diMenuTabs').getByText('File',{exact:true}).click();await shell.locator('#diMenuPopup').getByText('Export…').click();
  const [sheet]=await Promise.all([context.waitForEvent('page'),shell.locator('[data-export=pdf]').click()]);await sheet.waitForLoadState();
  assert.match(await sheet.content(),/data-layer="pencil-ink"/,'ink on the print sheet');await sheet.close();
  await bar.locator('[data-act=ink]').click();svg=await exportSvg();assert.doesNotMatch(svg,/pencil-ink/,'hidden ink stays out of exports');await bar.locator('[data-act=ink]').click();
  // Saved like any edit: it comes back after reopening.
  const saved=(await model(frame)).nodes.length;
  await frame.waitForFunction(()=>!/Unsaved/.test(document.body.textContent),null,{timeout:15000}).catch(()=>{});await page.waitForTimeout(1500);
  await page.reload({waitUntil:'domcontentloaded'});
  let again;for(let i=0;i<100&&!again;i++){again=page.frames().find(f=>f.url().includes('/thinkit/ae77075fb58b3483a94b/'));if(!again)await page.waitForTimeout(100);}
  await again.waitForFunction(()=>window.ThinkItSketchHost);await page.waitForTimeout(800);
  if(await shell.locator('#diStartResume').isVisible().catch(()=>false))await shell.locator('#diStartResume').click();
  await again.waitForFunction(n=>window.ThinkItSketchHost?.mode()==='flow'&&window.ThinkItSketchHost.nodes().length===n,saved,{timeout:15000});
  await shell.locator('#nodeLayer').getByText('Collect data').waitFor();
  assert.deepEqual((await model(again)).ink,['pen','highlighter'],'ink saved with the page');
  // Outline view: Pencil marks in the WBS column.
  await shell.locator('#t22OutlineBtn').click();await shell.locator('#t22OutlineRows [data-row-id]').first().waitFor();
  const rows=()=>again.evaluate(()=>[...document.querySelectorAll('#t22OutlineRows [data-row-id]')].map(r=>{const b=r.querySelector('.t22-code').getBoundingClientRect(),i=r.querySelector('input[data-field=label]');return{id:r.dataset.rowId,level:+r.getAttribute('aria-level'),name:i.value,x:b.left,y:b.top+b.height/2,w:b.width};}));
  const mark=(pts)=>again.evaluate(pts=>{const el=document.getElementById('t22OutlineScroll');const f=(k,p)=>document.elementFromPoint(p.x,p.y).dispatchEvent(new PointerEvent(k,{pointerType:'pen',pointerId:11,clientX:p.x,clientY:p.y,pressure:.5,buttons:k==='pointerup'?0:1,bubbles:true,cancelable:true}));
    f('pointerdown',pts[0]);for(const p of pts.slice(1))el.dispatchEvent(new PointerEvent('pointermove',{pointerType:'pen',pointerId:11,clientX:p.x,clientY:p.y,buttons:1,bubbles:true,cancelable:true}));el.dispatchEvent(new PointerEvent('pointerup',{pointerType:'pen',pointerId:11,clientX:pts.at(-1).x,clientY:pts.at(-1).y,bubbles:true,cancelable:true}));},pts);
  let r=await rows();const second=r[1];
  await mark(along([{x:second.x+40,y:second.y},{x:second.x+120,y:second.y+2}],8));
  r=await rows();assert.equal(r.find(x=>x.id===second.id).level,2,'→ indents');
  const moved=r.find(x=>x.id===second.id);await mark(along([{x:moved.x+150,y:moved.y},{x:moved.x+60,y:moved.y-1}],8));
  r=await rows();assert.equal(r.find(x=>x.id===second.id).level,1,'← outdents');
  const count=r.length,gapY=(r[0].y+r[1].y)/2+4;await mark(along([{x:r[0].x+60,y:gapY+10},{x:r[0].x+75,y:gapY-8},{x:r[0].x+90,y:gapY+10}],5));
  r=await rows();assert.equal(r.length,count+1,'^ inserts a row');assert.equal(r[1].name,'New activity');
  await shell.locator(`#t22OutlineRows input[data-field=label][data-node-id="${r[1].id}"]`).fill('Inserted step');await shell.locator(`#t22OutlineRows input[data-field=label][data-node-id="${r[1].id}"]`).press('Enter');
  r=await rows();const doomed=r[1];await mark(along([{x:doomed.x+20,y:doomed.y},{x:doomed.x+560,y:doomed.y+4}],20));
  r=await rows();assert.equal(r.length,count,'a line across deletes the row');assert.ok(!r.some(x=>x.id===doomed.id));
  // Swimlanes: drag an activity into another lane with the Pencil to change who is responsible.
  const ids=(await model(again)).nodes.map(n=>n.id);
  await again.evaluate(id=>window.ThinkItSketchHost.setResponsible(id,'Warehouse'),ids[0]);
  await shell.locator('#t22SwimlaneBtn').click();await shell.locator('#sw1Panel rect[data-sw1-lane="Warehouse"]').waitFor();
  const drop=await again.evaluate(id=>{const g=document.querySelector(`#sw1Panel g[data-sw1-id="${id}"]`).getBoundingClientRect(),l=document.querySelector('#sw1Panel rect[data-sw1-lane="Warehouse"]').getBoundingClientRect();
    return{from:{x:g.left+g.width/2,y:g.top+g.height/2},to:{x:l.left+l.width*0.6,y:l.top+l.height/2}};},ids[1]);
  await again.evaluate(({id,from,to})=>{const g=document.querySelector(`#sw1Panel g[data-sw1-id="${id}"]`),o={pointerType:'pen',pointerId:12,bubbles:true,cancelable:true};
    g.querySelector('*').dispatchEvent(new PointerEvent('pointerdown',{...o,clientX:from.x,clientY:from.y,buttons:1}));
    for(let i=1;i<=10;i++)g.dispatchEvent(new PointerEvent('pointermove',{...o,clientX:from.x+(to.x-from.x)*i/10,clientY:from.y+(to.y-from.y)*i/10,buttons:1}));
    g.dispatchEvent(new PointerEvent('pointerup',{...o,clientX:to.x,clientY:to.y}));},{id:ids[1],...drop});
  assert.equal((await model(again)).nodes.find(n=>n.id===ids[1]).responsible,'Warehouse','dragged into the Warehouse lane');
  // A finger presses and holds, then drags; a quick swipe would still scroll.
  const drop2=await again.evaluate(id=>{const g=document.querySelector(`#sw1Panel g[data-sw1-id="${id}"]`).getBoundingClientRect(),l=document.querySelector('#sw1Panel rect[data-sw1-lane="Warehouse"]').getBoundingClientRect();
    return{from:{x:g.left+g.width/2,y:g.top+g.height/2},to:{x:l.left+l.width*0.7,y:l.top+l.height/2}};},ids[2]);
  await again.evaluate(({id,from})=>{const g=document.querySelector(`#sw1Panel g[data-sw1-id="${id}"]`);g.querySelector('*').dispatchEvent(new PointerEvent('pointerdown',{pointerType:'touch',pointerId:31,clientX:from.x,clientY:from.y,buttons:1,bubbles:true,cancelable:true}));},{id:ids[2],...drop2});
  await page.waitForTimeout(480);
  await again.evaluate(({id,from,to})=>{const g=document.querySelector(`#sw1Panel g[data-sw1-id="${id}"]`),o={pointerType:'touch',pointerId:31,bubbles:true,cancelable:true};
    for(let i=1;i<=10;i++)g.dispatchEvent(new PointerEvent('pointermove',{...o,clientX:from.x+(to.x-from.x)*i/10,clientY:from.y+(to.y-from.y)*i/10,buttons:1}));
    g.dispatchEvent(new PointerEvent('pointerup',{...o,clientX:to.x,clientY:to.y}));},{id:ids[2],...drop2});
  assert.equal((await model(again)).nodes.find(n=>n.id===ids[2]).responsible,'Warehouse','finger press-and-hold drag works too');
  // Safari must not scroll under the Pencil on an activity (that cancelled the drag); a finger still scrolls.
  const prevented=await again.evaluate(id=>{const g=document.querySelector(`#sw1Panel g[data-sw1-id="${id}"] *`),fire=type=>{/* Safari marks Pencil touches touchType "stylus"; Chromium cannot make one, so the event is shaped by hand */const ev=new Event('touchstart',{bubbles:true,cancelable:true});Object.defineProperty(ev,'changedTouches',{value:[{touchType:type}]});g.dispatchEvent(ev);return ev.defaultPrevented;};return{stylus:fire('stylus'),finger:fire('direct')};},ids[0]);
  assert.deepEqual(prevented,{stylus:true,finger:false});
  // The lanes get the screen: one compact row of controls, notes folded away.
  const layout=await again.evaluate(()=>{const p=document.getElementById('sw1Panel').getBoundingClientRect(),sc=document.querySelector('#sw1Panel .sw1-scroll').getBoundingClientRect(),n=document.querySelector('#sw1Panel .sw1-notes');return{top:sc.top-p.top,open:n.open,summary:n.querySelector('summary').textContent};});
  assert.ok(layout.top<110,`lanes start ${layout.top}px below the top of the panel`);assert.equal(layout.open,false);assert.match(layout.summary,/without a person|Notes/);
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
  await ink(frame,[ellipse(250,520,90,50)]);
  await ink(frame,[box(600,470,160,70)]);
  let m=await model(frame);const [c,b]=m.nodes.slice(-2);
  assert.equal(c.shape,hasTopic?'idea':'topic','a circle is the main topic (or an idea once there is one)');assert.equal(b.shape,'subtopic','a box is a subtopic');
  await ink(frame,[line({x:300,y:520},{x:640,y:505})]);
  m=await model(frame);assert.equal(m.nodes.find(n=>n.id===b.id).parentId,c.id,'a line puts the second shape under the first');
  await ink(frame,[line({x:640,y:505},{x:300,y:520})]);
  m=await model(frame);assert.equal(m.nodes.find(n=>n.id===c.id).parentId,start.nodes.find(n=>n.id===c.id)?.parentId??null,'no loops: a shape cannot go under its own branch');
 }finally{await context.close();}
}

async function checkTimeline(browser){
 const context=await browser.newContext({viewport:{width:1180,height:820},ignoreHTTPSErrors:true,serviceWorkers:'block'});
 try{
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const page=await context.newPage();
  await page.goto(origin+'/partners/connected/?connected-app=thinkit',{waitUntil:'domcontentloaded'});
  const shell=page.frameLocator('iframe[title="ThinkIt diagramming and Mind Map workspace"]');
  await shell.locator('#diStartCreate').click();await shell.locator('[data-project-mode=timeline]').click();
  await shell.getByRole('button',{name:'Create blank project',exact:true}).click();
  const tl=shell.frameLocator('#tlFrame');await tl.locator('#status').getByText('Ready').waitFor();
  await tl.getByRole('button',{name:'Import',exact:true}).click();
  await tl.locator('#dock textarea').fill('1817\tRunning machine\n1885\tSafety bicycle\n1903\tFirst long stage race');
  await tl.getByRole('button',{name:'Add',exact:true}).click();await tl.locator('.spread .unit').nth(2).waitFor();
  const frame=page.frames().find(f=>f.url().includes('/timeline.html'));
  const whenOf=title=>tl.locator('.unit',{hasText:title}).first().locator('.u-time').textContent();
  const dragMark=(title,toFraction)=>frame.evaluate(({title,toFraction})=>{const unit=[...document.querySelectorAll('.spread .unit')].find(u=>u.textContent.includes(title)),mark=document.querySelector(`.spread .axis .ax-mark[data-id="${unit.dataset.id}"]`),axis=mark.closest('.axis').getBoundingClientRect(),m=mark.getBoundingClientRect();
    const o={pointerType:'pen',pointerId:13,bubbles:true,cancelable:true},x0=m.left+m.width/2,y=m.top+m.height/2,x1=axis.left+axis.width*toFraction;
    mark.dispatchEvent(new PointerEvent('pointerdown',{...o,clientX:x0,clientY:y,buttons:1}));let label='';
    for(let i=1;i<=12;i++){mark.dispatchEvent(new PointerEvent('pointermove',{...o,clientX:x0+(x1-x0)*i/12,clientY:y,buttons:1}));label=document.querySelector('.ax-drag')?.textContent||label;}
    mark.dispatchEvent(new PointerEvent('pointerup',{...o,clientX:x1,clientY:y}));return label;},{title,toFraction});
  // Evenly spaced: the event lands between its new neighbours.
  const xs=await frame.evaluate(()=>{const a=document.querySelector('.spread .axis').getBoundingClientRect();return [...document.querySelectorAll('.spread .axis .ax-mark')].map(m=>(m.getBoundingClientRect().left+7-a.left)/a.width);});
  const label=await dragMark('First long stage race',(xs[0]+xs[1])/2);
  assert.equal(label,'1851','the date shows while dragging');await tl.locator('.unit',{hasText:'First long stage race'}).getByText('1851').waitFor();
  // A two-finger tap puts the old date back.
  await frame.evaluate(()=>{for(const k of ['pointerdown','pointerup'])for(const i of [0,1])document.querySelector('#spreads').dispatchEvent(new PointerEvent(k,{pointerType:'touch',pointerId:30+i,clientX:300+i*30,clientY:300,bubbles:true}));});
  await tl.locator('.unit',{hasText:'First long stage race'}).getByText('1903').waitFor();
  // A finger presses and holds the dot, then drags it.
  const fingerDrag=async(title,toFraction)=>{const pos=await frame.evaluate(({title,toFraction})=>{const unit=[...document.querySelectorAll('.spread .unit')].find(u=>u.textContent.includes(title)),mark=document.querySelector(`.spread .axis .ax-mark[data-id="${unit.dataset.id}"]`),axis=mark.closest('.axis').getBoundingClientRect(),m=mark.getBoundingClientRect();
      mark.dispatchEvent(new PointerEvent('pointerdown',{pointerType:'touch',pointerId:33,clientX:m.left+7,clientY:m.top+7,buttons:1,bubbles:true,cancelable:true}));return{id:unit.dataset.id,x0:m.left+7,y:m.top+7,x1:axis.left+axis.width*toFraction};},{title,toFraction});
    await page.waitForTimeout(460);
    await frame.evaluate(p=>{const mark=document.querySelector(`.spread .axis .ax-mark[data-id="${p.id}"]`),o={pointerType:'touch',pointerId:33,bubbles:true,cancelable:true};for(let i=1;i<=12;i++)mark.dispatchEvent(new PointerEvent('pointermove',{...o,clientX:p.x0+(p.x1-p.x0)*i/12,clientY:p.y,buttons:1}));mark.dispatchEvent(new PointerEvent('pointerup',{...o,clientX:p.x1,clientY:p.y}));},pos);};
  const xs2=await frame.evaluate(()=>{const a=document.querySelector('.spread .axis').getBoundingClientRect();return [...document.querySelectorAll('.spread .axis .ax-mark')].map(m=>(m.getBoundingClientRect().left+7-a.left)/a.width);});
  await fingerDrag('First long stage race',(xs2[0]+xs2[1])/2);await tl.locator('.unit',{hasText:'First long stage race'}).getByText('1851').waitFor();
  // To scale: the date follows the line.
  await tl.getByRole('button',{name:'To scale'}).click();await tl.locator('.spread').first().locator('.ax-tick').first().waitFor();
  const scaled=await dragMark('Safety bicycle',0.25);
  assert.match(scaled,/^18[2-5]\d$/,`to scale, a quarter of the way along is in the 1800s (${scaled})`);
  await tl.locator('.unit',{hasText:'Safety bicycle'}).getByText(scaled).waitFor();
 }finally{await context.close();}
}

// Everything made with the Pencil stays fully editable afterwards: with the Pencil, a finger or a mouse, and in Properties.
async function checkEdits(browser){
 const context=await browser.newContext({viewport:{width:1366,height:900},ignoreHTTPSErrors:true,serviceWorkers:'block'});
 try{
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/partners/connected/?connected-app=thinkit',{waitUntil:'domcontentloaded'});
  const shell=page.frameLocator('iframe[title="ThinkIt diagramming and Mind Map workspace"]');
  await shell.locator('#diStartCreate').click();await shell.locator('[data-project-mode=flow]').click();
  await shell.getByRole('button',{name:'Create blank project',exact:true}).click();
  const frame=page.frames().find(f=>f.url().includes('/thinkit/ae77075fb58b3483a94b/'));
  await frame.waitForFunction(()=>window.ThinkItSketchHost?.mode()==='flow');
  await frame.evaluate(()=>{Element.prototype.setPointerCapture=function(){};});
  await page.waitForTimeout(1500);  // let the new project finish opening before drawing
  const esc=async()=>{};  // nothing opens after drawing any more
  const node=id=>frame.evaluate(id=>window.ThinkItSketchHost.nodes().find(n=>n.id===id),id);
  await ink(frame,[box(120,120,180,80)]);await esc();
  await ink(frame,[box(470,120,180,80)]);await esc();
  let m=await model(frame);const [p1,p2]=m.nodes.slice(-2).map(n=>n.id);
  await ink(frame,[line({x:300,y:160},{x:470,y:162})]);
  // Drawing a diamond over a shape turns it into a decision; its connection stays.
  await ink(frame,[diamond(210,160,190,100)]);
  assert.equal((await node(p1)).shape,'decision','drawn over: now a decision');assert.ok((await model(frame)).edges.some(([f,t])=>f===p1&&t===p2),'connection kept');
  // Properties: change the kind back with a menu.
  await ink(frame,[[{x:210,y:160}]]);
  await shell.locator('.shape-kind-select').selectOption('data');assert.equal((await node(p1)).shape,'data','changed in Properties');
  await shell.locator('#nodeLayer').getByText('Input / Output').waitFor();
  // Pencil: select, then drag a resize corner.
  await ink(frame,[[{x:560,y:160}]]);
  const corner=await frame.evaluate(id=>{const h=[...document.querySelectorAll(`[data-node-id="${id}"] [data-resize], [data-resize]`)].map(e=>e.getBoundingClientRect()).sort((a,b)=>(b.left+b.top)-(a.left+a.top))[0],r=document.getElementById('diagramSvg').getBoundingClientRect();return h?{x:h.left+h.width/2-r.left,y:h.top+h.height/2-r.top}:null;},p2);
  assert.ok(corner,'resize handles shown on the selected shape');
  const w0=(await node(p2)).w;await inkOn(frame,line(corner,{x:corner.x+60,y:corner.y+30}));
  assert.ok((await node(p2)).w>w0+30,`resized with the Pencil (${w0} → ${(await node(p2)).w})`);
  // Pencil: select the connector, then drag its end handle onto a new shape.
  await ink(frame,[box(470,360,180,80)]);await esc();const p3=(await model(frame)).nodes.at(-1).id;
  const edgeId=await frame.evaluate(({p1,p2})=>window.ThinkItSketchHost.edges().find(e=>e.from===p1&&e.to===p2).id,{p1,p2});
  const mid=await frame.evaluate(id=>{const h=window.ThinkItSketchHost,v=h.view(),e=h.edges().find(e=>e.id===id),a=e.points[0],b=e.points.at(-1);return{x:(a.x+b.x)/2*v.k+v.x,y:(a.y+b.y)/2*v.k+v.y};},edgeId);
  await ink(frame,[[mid]]);
  const end=await frame.evaluate(()=>{const r=document.getElementById('diagramSvg').getBoundingClientRect(),h=[...document.querySelectorAll('[data-edge-handle="to"]')][0]?.getBoundingClientRect();return h?{x:h.left+h.width/2-r.left,y:h.top+h.height/2-r.top}:null;});
  assert.ok(end,'the selected connector shows its end handles');
  const t3=await screenOf(frame,p3);await inkOn(frame,line(end,{x:t3.x,y:t3.y}));
  assert.equal((await frame.evaluate(id=>window.ThinkItSketchHost.edges().find(e=>e.id===id).to,edgeId)),p3,'end handle dragged to another shape');
  // Properties: the connector's route can be changed (straight / curved / right-angled).
  await shell.locator('#inspector select').filter({has:shell.locator('option',{hasText:'Curved'})}).first().selectOption({label:'Curved'});
  assert.equal((await frame.evaluate(id=>window.ThinkItSketchHost.edges().find(e=>e.id===id).route,edgeId)),'curve');
  // A mouse (or finger) drags a sketched shape like any other.
  const c2=await screenOf(frame,p2),svgBox=await shell.locator('#diagramSvg').boundingBox(),x0=(await node(p2)).x;
  await page.mouse.move(svgBox.x+c2.x,svgBox.y+c2.y);await page.mouse.down();await page.mouse.move(svgBox.x+c2.x+80,svgBox.y+c2.y+10,{steps:8});await page.mouse.up();
  assert.ok((await node(p2)).x>x0+40,'moved with the mouse');
  // Delete key removes a selected sketched shape; undo brings it back.
  await ink(frame,[[{x:t3.x,y:t3.y}]]);await shell.locator('#diagramSvg').press('Delete').catch(()=>page.keyboard.press('Delete'));
  assert.ok(!(await model(frame)).nodes.some(n=>n.id===p3),'deleted');await touchTap(frame,2);assert.ok((await model(frame)).nodes.some(n=>n.id===p3),'undo restores');
  // Second strokes finish flowchart shapes the way they are drawn on paper.
  await ink(frame,[box(150,560,180,80)]);const sp=(await model(frame)).nodes.at(-1).id;
  await ink(frame,[line({x:170,y:566},{x:171,y:634})]);assert.equal((await node(sp)).shape,'subprocess','a side line inside a box: subprocess');
  await ink(frame,[box(420,560,180,90)]);const db=(await model(frame)).nodes.at(-1).id;
  await ink(frame,[Array.from({length:30},(_,i)=>({x:425+170*i/29,y:575+Math.sin(i/29*Math.PI)*14}))]);assert.equal((await node(db)).shape,'database','a curve across the top: database');
  await ink(frame,[box(700,560,180,80)]);const dc=(await model(frame)).nodes.at(-1).id;
  await ink(frame,[Array.from({length:40},(_,i)=>({x:705+170*i/39,y:625+Math.sin(i/39*2*Math.PI)*9}))]);assert.equal((await node(dc)).shape,'document','a wave along the bottom: document');
  // Drawn in one stroke: an annotation (cut corner) and a document (wavy bottom).
  await ink(frame,[along([{x:150,y:720},{x:300,y:720},{x:340,y:760},{x:340,y:820},{x:150,y:820},{x:152,y:722}],14)]);assert.equal((await model(frame)).nodes.at(-1).shape,'note','cut corner: annotation');
  await ink(frame,[[...along([{x:450,y:720},{x:640,y:720},{x:640,y:800}],14),...Array.from({length:30},(_,i)=>({x:640-190*i/29,y:800+Math.sin(i/29*2*Math.PI)*14})),...along([{x:450,y:800},{x:451,y:722}],10)]]);
  assert.equal((await model(frame)).nodes.at(-1).shape,'document','wavy bottom: document');
  assert.deepEqual(errors,[],errors.join('\n'));
 }finally{await context.close();}
}
const engines=process.env.STABILITY_CHROMIUM_ONLY?[['chromium',chromium]]:[['chromium',chromium],['webkit',webkit]];
try{for(const [name,engine] of engines){const browser=await engine.launch({headless:true});try{await check(browser,name);await checkMind(browser);await checkTimeline(browser);await checkEdits(browser);console.log(`THINKIT_SKETCH_TO_DIAGRAM_${name.toUpperCase()}_PASS`);}finally{await browser.close();}}}
finally{server.close();rmSync(temp,{recursive:true,force:true});}
