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

const TABLE=['Date\tTitle\tPoints\tCategory\tSource',
 '1817\tRunning machine\tTwo wheels, no pedals; Pushed along by the feet\tInventions\tA',
 'Early 1860s*\tPedal velocipede\tCranks on the front wheel\tInventions\tA',
 '1870s\tHigh-wheelers\tLarge front wheel for speed; Hard to mount\tDesign\tB',
 '1885\tSafety bicycle\tChain drive to the rear wheel; Equal wheels\tDesign\tA/B',
 '1888\tPneumatic tyre\tA smoother ride\tInventions\tC',
 '1903\tFirst long stage race\tSix stages over three weeks\tRacing\tB',
 '18 Jun 1937\tDerailleur allowed in racing\tChanging gears without stopping\tRacing\tB',
 'Early 1970s*\tSmall-wheel stunt bikes\tFrom motocross on dirt tracks\tDesign\tC',
 'Jul 1981\tMountain bikes sold widely\tWider tyres; Flat bars\tDesign\tC',
 '2010s\tElectric assist\tSmall motor helps pedalling\tInventions\tC'].join('\n');

async function checkWorkspace(browser){
 const context=await browser.newContext({viewport:{width:1180,height:820},acceptDownloads:true,ignoreHTTPSErrors:true,serviceWorkers:'block'});
 try{
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin+'/partners/connected/?connected-app=thinkit',{waitUntil:'domcontentloaded'});
  const shell=page.frameLocator('iframe[title="ThinkIt diagramming and Mind Map workspace"]');
  await shell.locator('#diStartCreate').click();
  await shell.locator('[data-project-mode=timeline]').click();
  await shell.getByRole('button',{name:'Create blank project',exact:true}).click();
  const tl=shell.frameLocator('#tlFrame');
  await tl.locator('#status').getByText('Ready').waitFor();
  assert.match(await shell.locator('#diActiveMode').textContent(),/Timeline/);
  // Paste a table: dates as people write them, points split on ";", categories created by name.
  await tl.getByRole('button',{name:'Import',exact:true}).click();
  await tl.locator('#dock textarea').fill(TABLE);
  await tl.locator('#pasteHint').getByText('10 events found · all with readable dates').waitFor();
  await tl.getByRole('button',{name:'Add',exact:true}).click();
  await tl.locator('#status').getByText('Added 10 events').waitFor();
  // A source key pasted as its own table fills the key used in the era footers.
  await tl.getByRole('button',{name:'Import',exact:true}).click();
  await tl.locator('#dock textarea').fill('Key\tReference\tURL\nA\tA history of bicycles\thttps://example.org/a');
  await tl.locator('#pasteHint').getByText('Source key: 1 source found (A)').waitFor();
  await tl.getByRole('button',{name:'Add',exact:true}).click();
  assert.equal(await tl.locator('.spread .unit').count(),10);
  assert.match(await tl.locator('.unit',{hasText:'Pedal velocipede'}).first().textContent(),/Early 1860s\*[\s\S]*Pedal velocipede[\s\S]*Cranks on the front wheel/);
  // Eras become their own pages, side by side.
  await tl.getByRole('button',{name:'Eras & key'}).click();
  for(const [title,from,to] of [['Invention','1800','1899'],['The modern bicycle','1900','2030']]){
   await tl.getByRole('button',{name:'+ Era'}).click();const era=tl.locator('#dock details.era[open]').last();
   await era.locator('[name=era-title]').fill(title);await era.locator('[name=era-from]').fill(from);await era.locator('[name=era-to]').fill(to);
  }
  await tl.locator('#dock [name=era-why]').last().fill('Racing and new materials made the bicycle lighter and more varied.');
  await tl.getByRole('button',{name:'Done'}).click();
  await tl.locator('#pageSel option',{hasText:'Invention'}).waitFor({state:'attached'});
  for(let i=0;i<40&&await tl.locator('.spread').count()!==3;i++)await page.waitForTimeout(100);
  assert.equal(await tl.locator('.spread').count(),3);
  assert.equal(await tl.locator('.spread[data-page] .stage').nth(1).locator('.unit').count(),5);
  // Each page fits: events clear of each other and of the line; every event has a marker and a leader line.
  const check=async()=>{for(const g of await tl.locator('.spread .stage').evaluateAll(st=>st.map(s=>{const r=s.getBoundingClientRect(),a=s.querySelector('.axis').getBoundingClientRect();
    return{box:[r.left,r.top,r.right,r.bottom],axis:[a.top+14,a.bottom-14],marks:s.querySelectorAll('.ax-mark').length,lines:s.querySelectorAll('.lines path').length,
     units:[...s.querySelectorAll('.unit')].map(u=>{const b=u.getBoundingClientRect();return[b.left,b.top,b.right,b.bottom]})}}))){
   assert.equal(g.marks,g.units.length);assert.equal(g.lines,g.units.length);
   for(const [i,b] of g.units.entries()){assert.ok(b[0]>=g.box[0]-1&&b[2]<=g.box[2]+1,'event inside its page');assert.ok(b[3]<=g.axis[0]+1||b[1]>=g.axis[1]-1,'event clear of the line');
    for(const c of g.units.slice(i+1))assert.ok(b[2]<=c[0]+1||c[2]<=b[0]+1||b[3]<=c[1]+1||c[3]<=b[1]+1,'events do not overlap')}}};
  await check();
  // Time scale: even spacing, to scale, compressed (with marked breaks).
  const xs=async()=>tl.locator('.spread').first().locator('.ax-mark').evaluateAll(m=>m.map(n=>parseFloat(n.style.left)).sort((a,b)=>a-b));
  // Fit: in date order, spaced by the notes (the All page keeps all ten, so it stacks like the other scales).
  const fit=await tl.locator('.spread').nth(1).locator('.ax-mark').evaluateAll(m=>m.map(n=>parseFloat(n.style.left)));
  assert.ok(fit.every((x,i)=>!i||x>fit[i-1]+20),'Fit keeps date order with room between markers');
  assert.match(await tl.locator('.spread').nth(1).locator('.scale-note').textContent(),/spaced to fit the notes/);
  const units=await tl.locator('.spread').nth(1).locator('.unit').evaluateAll(u=>u.map(n=>n.dataset.side));
  assert.deepEqual(units.slice(0,4),['above','below','above','below'],'Fit alternates above and below the line');
  await tl.getByRole('button',{name:'To scale'}).click();await tl.locator('.spread').first().locator('.ax-tick').first().waitFor();
  const real=await xs();assert.ok(real[1]-real[0]>real[4]-real[3],'1817→1860s is longer than 1885→1888 when to scale');await check();
  await tl.getByRole('button',{name:'Compressed'}).click();await tl.locator('.spread').first().locator('.ax-break').first().waitFor();await check();
  // Pencil hover lights one event; tapping an event edits it beside the page.
  await tl.locator('.spread').first().locator('.unit',{hasText:'Safety bicycle'}).locator('.u-title').hover();
  await tl.locator('.stage.lit .unit.on',{hasText:'Safety bicycle'}).waitFor();
  await tl.locator('.spread').first().locator('.unit',{hasText:'Safety bicycle'}).locator('.u-text').click();
  // The editor opens beside the page and the page re-flows; type once it has settled.
  await tl.locator('#dock [name=title]').and(tl.locator('[value^="Safety bicycle"]')).waitFor();await page.waitForTimeout(400);
  for(let i=0;i<3&&!await tl.locator('#whenHint').getByText(/1885 \(a year, approximate\) · marked uncertain/).isVisible();i++){await tl.locator('#dock [name=when]').fill('c. 1885*');await page.waitForTimeout(300);}
  await tl.locator('#whenHint').getByText(/1885 \(a year, approximate\) · marked uncertain/).waitFor();
  await tl.locator('#dock [name=note]').fill('Several makers claim the first.');
  await tl.locator('#dock [name=title]').fill('Safety bicycle (Rover)');
  await tl.locator('.spread').first().locator('.unit',{hasText:'Safety bicycle (Rover)'}).getByText('c. 1885*').waitFor();
  await tl.locator('#dock [name=text]').fill('Starley’s Rover made cycling safe for everyone.\n\nIt set the shape bicycles still have.');
  const rover=tl.locator('.spread').first().locator('.unit',{hasText:'Safety bicycle (Rover)'});
  await rover.locator('.u-para p').nth(1).getByText('It set the shape bicycles still have.').waitFor();
  assert.ok(await rover.locator('.u-para').isVisible()&&await rover.locator('.u-notes').isVisible(),'free-text notes and points both show in full');
  await tl.getByRole('button',{name:'Done'}).click();await tl.locator('#status').getByText('Saved in the project').waitFor();
  assert.match(await tl.locator('.spread .ef').first().innerText(),/c\. 1885\*: Several makers claim the first/);
  assert.match(await tl.locator('.spread .ef').first().innerText(),/A history of bicycles — https:\/\/example\.org\/a/);
  // Saved in the project: export, save and reopen.
  const exported=page.waitForEvent('download');
  await shell.locator('#diMenuTabs [data-tab=File]').click();await shell.locator('#diMenuPopup [data-dcmd="file.saveCopy"]').click();
  const project=JSON.parse(await readFile(await (await exported).path(),'utf8'));
  const data=project.pages.find(p=>p.mode==='timeline').timelineData;
  assert.equal(data.events.length,10);assert.equal(data.eras.length,2);assert.equal(data.scale,'compressed');
  assert.ok(data.events.some(e=>e.when==='c. 1885*'&&e.note==='Several makers claim the first.'&&/still have\.$/.test(e.text)));
  await shell.locator('#btnSave').click();await shell.locator('#saveStatus[data-state=saved]').waitFor();
  await page.reload();await shell.locator('#diStartResume').click();
  await tl.locator('.unit',{hasText:'Safety bicycle (Rover)'}).first().waitFor();
  assert.equal(await tl.locator('.spread').count(),3);
  assert.deepEqual(errors,[]);
  return project;
 }finally{await context.close();}
}

async function checkPrint(browser,project){
 const context=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',viewport:{width:1180,height:820}});
 try{
  const page=await context.newPage();
  await page.goto(origin+'/thinkit/ae77075fb58b3483a94b/timeline.html');
  const model=project.pages.find(p=>p.mode==='timeline').timelineData;
  await page.evaluate(model=>{window.thinkItAcceptTimelineEdit=()=>true;window.print=()=>document.body.dataset.printCalled='true';
   window.postMessage({channel:'thinkit-timeline-v1',type:'load',session:'test',pageId:'print',title:'Bicycles',model},location.origin)},model);
  await page.locator('.unit').first().waitFor();
  await page.getByRole('button',{name:'Print A3'}).click();
  assert.equal(await page.locator('body').getAttribute('data-print-called'),'true');
  assert.equal(await page.locator('#printRoot .sheet').count(),2,'one A3 sheet per era');
  assert.match(await page.locator('#printRoot .sheet').first().locator('.pf').textContent(),/01–05 of 10 events/);
  if(browser.browserType().name()==='chromium'){
   const pdf=(await page.pdf({preferCSSPageSize:true,printBackground:true})).toString('latin1');
   assert.equal((pdf.match(/\/Type\s*\/Page\b/g)||[]).length,2);
   const [,w,h]=pdf.match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/);
   assert.ok(Math.abs(Number(w)*25.4/72-420)<.5&&Math.abs(Number(h)*25.4/72-297)<.5,'A3 landscape');
  }
 }finally{await context.close();}
}

// Importing a whole .xlsx: each sheet is recognised by its first row, eras and sources come in with the milestones,
// BCE dates are ordered before CE ones, and sheets of other kinds are skipped.
async function checkImport(browser){
 const file=join(temp,'Architecture_Timeline.xlsx');execFileSync('python3',['partners/design/thinkit-timeline-fixture.py',file]);
 const context=await browser.newContext({viewport:{width:1180,height:820},ignoreHTTPSErrors:true,serviceWorkers:'block'});
 try{
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin+'/thinkit/ae77075fb58b3483a94b/timeline.html');
  await page.evaluate(()=>{window.thinkItAcceptTimelineEdit=(w,m)=>{window.saved=m.model;return true;};
   window.postMessage({channel:'thinkit-timeline-v1',type:'load',session:'s',pageId:'p',title:'Timeline 1',model:null},location.origin);});
  await page.locator('#status').getByText('Ready').waitFor();
  await page.getByRole('button',{name:'Import',exact:true}).click();
  await page.locator('#importFile').setInputFiles(file);
  const plan=page.locator('#importPlan');await plan.getByText('5 milestones').waitFor();
  assert.match(await plan.innerText(),/Milestones · 5 milestones[\s\S]*Eras · 2 eras[\s\S]*Source key · 2 sources[\s\S]*Skipped: Import instructions/);
  await plan.getByRole('button',{name:'Import',exact:true}).click();
  await page.locator('#status').getByText('Imported 5 milestones in 2 eras').waitFor();
  assert.deepEqual(await page.locator('#pageSel option').allTextContents(),['All','Ancient','Modern']);
  const ancient=page.locator('.spread[data-page]').nth(1);
  assert.deepEqual(await ancient.locator('.u-title').allTextContents(),['Great Pyramid','Parthenon','Pantheon']);
  assert.match(await ancient.innerText(),/Stone and concrete\.[\s\S]*3000 BCE–500 CE/);
  assert.match(await page.locator('.spread .ef').first().innerText(),/Ancient buildings index — https:\/\/example\.org\/a/);
  await page.waitForTimeout(600);
  assert.equal(await page.evaluate(()=>window.saved.title),'Architecture Timeline');
  assert.equal(await page.evaluate(()=>window.saved.events.find(e=>e.title==='Eiffel Tower').when),'1889');
  assert.deepEqual(await page.evaluate(()=>window.saved.categories.map(c=>c.name)),['Monuments','Temples']);
  assert.deepEqual(errors,[]);
 }finally{await context.close();}
}

try{
 for(const engine of process.env.STABILITY_CHROMIUM_ONLY?[chromium]:[chromium,webkit]){
  const browser=await engine.launch({headless:true});
  try{await checkImport(browser);const project=await checkWorkspace(browser);await checkPrint(browser,project);console.log('THINKIT_TIMELINE_PASTE_ERAS_SCALES_SAVE_AND_A3_PRINT_'+engine.name().toUpperCase()+'_PASS');}
  finally{await browser.close();}
 }
}finally{await new Promise(ok=>server.close(ok));rmSync(temp,{recursive:true,force:true});}
