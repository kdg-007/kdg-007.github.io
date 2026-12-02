// A busy day (fourteen stops with notes) stays readable: stops pack in time order, wrap onto further lines
// when they do not fit across, never overlap, and each sits clear of its own time line. Synthetic workbook only.
import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join,extname,sep} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(resolve(process.cwd(),'package.json')),{chromium,webkit}=require('playwright');
const root=resolve('.'),temp=mkdtempSync(join(tmpdir(),'busy-day-')),book=join(temp,'busy.xlsx');
execFileSync('python3',['partners/travelit/thinkit/afda98f5ced9406d0fe5/tests/trip-workbook-variants.py',book,'busy']);
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(temp,'key'),'-out',join(temp,'cert'),'-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=createServer({key:readFileSync(join(temp,'key')),cert:readFileSync(join(temp,'cert'))},(req,res)=>{
 const pathname=decodeURIComponent(new URL(req.url,'https://127.0.0.1').pathname),file=resolve(root,'.'+pathname+(pathname.endsWith('/')?'index.html':''));
 try{assert.ok(file.startsWith(root+sep));assert.ok(statSync(file).isFile());res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(readFileSync(file));}catch{res.writeHead(404);res.end();}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const origin='https://127.0.0.1:'+server.address().port;
try{
 for(const engine of process.env.STABILITY_CHROMIUM_ONLY?[chromium]:[chromium,webkit]){
  const browser=await engine.launch({headless:true});
  try{
   const context=await browser.newContext({viewport:{width:1180,height:820},ignoreHTTPSErrors:true,serviceWorkers:'block'});
   const tilePng=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');let tileHits=0;  // stands in for a street tilelet tileHits=0;
   await context.route('**/*',route=>{const u=new URL(route.request().url());if(u.host==='tile.openstreetmap.org'){tileHits++;return route.fulfill({status:200,contentType:'image/png',headers:{'access-control-allow-origin':'*'},body:tilePng});}return u.origin===origin?route.continue():route.abort();});
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
   await page.goto(origin+'/partners/travelit/thinkit/afda98f5ced9406d0fe5/trips.html');
   const chooser=page.waitForEvent('filechooser');await page.getByRole('button',{name:'Import spreadsheet'}).first().click();await (await chooser).setFiles(book);
   await page.locator('.dayc-stage .unit').first().waitFor();await page.waitForTimeout(600);
   const day=await page.evaluate(()=>{const st=document.querySelector('.dayc-stage'),box=n=>{const r=n.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom];};
     const axes=[...st.querySelectorAll('.dayc-axis')].map(a=>{const r=a.getBoundingClientRect();return [r.top+20,r.bottom-4];});
     return {axes,stage:box(st),units:[...st.querySelectorAll('.unit')].map(u=>({start:+u.dataset.start,box:box(u),side:u.dataset.side})),lines:st.querySelectorAll('.dayc-lines path').length,scale:getComputedStyle(st).getPropertyValue('--s')};});
   assert.equal(day.units.length,14,'all fourteen stops on day 1');assert.equal(day.lines,14,'each stop has its leader line');
   assert.ok(day.axes.length>=2,'a day this busy wraps onto a second line');assert.ok(parseFloat(day.scale)>=0.88,'text stays readable');
   const order=[...day.units].sort((a,b)=>a.start-b.start);
   for(const [i,u] of day.units.entries()){const b=u.box;
     assert.ok(b[0]>=day.stage[0]-1&&b[2]<=day.stage[2]+1,'stop within the page width');
     assert.ok(day.axes.every(a=>b[3]<=a[0]+1||b[1]>=a[1]-1),'stop clear of every time line');
     for(const v of day.units.slice(i+1)){const c=v.box;assert.ok(b[2]<=c[0]+1||c[2]<=b[0]+1||b[3]<=c[1]+1||c[3]<=b[1]+1,'stops do not overlap');}}
   // Reading order: along each line left to right, then the next line.
   const lineOf=u=>day.axes.findIndex(a=>u.side==='above'?u.box[3]<=a[0]+1:u.box[1]>=a[1]-1&&(day.axes.indexOf(a)===day.axes.length-1||u.box[3]<=day.axes[day.axes.indexOf(a)+1][0]));
   const keys=order.map(u=>[lineOf(u),u.box[0]]);for(let k=1;k<keys.length;k++)assert.ok(keys[k][0]>keys[k-1][0]||(keys[k][0]===keys[k-1][0]&&keys[k][1]>keys[k-1][1]),'stops read in time order');
   // A day, or the whole trip, becomes a real PDF file (no print sheet needed); printing stays available.
   await page.evaluate(()=>{window.__prints=[];window.print=()=>window.__prints.push(document.querySelector('#print-package').innerHTML);});
   const pdfBytes=()=>page.evaluate(async()=>{const a=document.querySelector('#sheet a[href^="blob:"]');const b=new Uint8Array(await (await fetch(a.href)).arrayBuffer());let s='';for(const x of b)s+=String.fromCharCode(x);return s;});
   await page.locator('[data-act=package][data-day="2026-12-05"]').first().click();
   await page.locator('#sheet select[name=day]').waitFor();assert.equal(await page.locator('#sheet select[name=day]').inputValue(),'2026-12-05');
   await page.locator('#sheet').getByRole('button',{name:'Make PDF'}).click();await page.locator('#sheet').getByText('PDF ready').waitFor({timeout:30000});
   const dayPdf=await pdfBytes();assert.ok(dayPdf.startsWith('%PDF-'),'a PDF file');assert.equal((dayPdf.match(/\/Type \/Page\b/g)||[]).length,3,'a busy day: its map, the whole day on one page, its places');
   assert.ok(tileHits>0&&/\/Subtype \/Image/.test(dayPdf),'the street map is printed into the PDF, not only the pins');
   assert.match(await page.locator('#sheet').innerText(),/Busy · Sat, Dec 5\.pdf|· Sat, Dec 5\.pdf/);assert.match(await page.locator('#sheet').innerText(),/Not saved in KeepIt: Open TravelIt from KeepIt/);
   await page.locator('#sheet').getByRole('button',{name:'Print instead'}).click();await page.waitForFunction(()=>window.__prints.length===1);
   const printed=await page.evaluate(()=>window.__prints[0]);assert.equal((printed.match(/<section class="day">/g)||[]).length,1);assert.match(printed,/Busy day stop 14/);
   assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('#print-package')).display),'none','the printable package stays off screen');
   await page.getByRole('link',{name:'Trip details'}).click();await page.locator('#sheet').getByRole('button',{name:'Trip package (PDF)'}).click();
   await page.locator('#sheet').getByRole('button',{name:'Make PDF'}).click();await page.locator('#sheet').getByText('PDF ready').waitFor({timeout:30000});
   const tripPdf=await pdfBytes();assert.ok(tripPdf.startsWith('%PDF-'));assert.ok((tripPdf.match(/\/Type \/Page\b/g)||[]).length>=6,'overview, days, things to bring, budget, bookings, places, notes');
   await page.locator('#sheet').getByRole('button',{name:'Close'}).click();
   // The map names every pin it can and fans out pins that would overlap, so each one can be seen and tapped.
   await page.getByRole('link',{name:'Map',exact:true}).click();await page.locator('.leaflet-marker-icon .pin').nth(6).waitFor();await page.waitForTimeout(800);
   const map=await page.evaluate(()=>{const r=n=>{const b=n.getBoundingClientRect();return [b.left,b.top,b.right,b.bottom]};
     return {pins:[...document.querySelectorAll('.leaflet-marker-icon .pin')].map(r),labels:[...document.querySelectorAll('.leaflet-marker-icon .plab:not([hidden])')].map(r)};});
   const hit=(a,b)=>a[0]<b[2]-1&&a[2]>b[0]+1&&a[1]<b[3]-1&&a[3]>b[1]+1;
   assert.equal(map.pins.length,7,'six close places and the café');
   const centre=b=>[(b[0]+b[2])/2,(b[1]+b[3])/2];map.pins.forEach((a,i)=>map.pins.slice(i+1).forEach(b=>{const [x1,y1]=centre(a),[x2,y2]=centre(b);assert.ok(Math.hypot(x1-x2,y1-y2)>=28,'no pin hides another');}));
   assert.ok(map.labels.length>=5,'most pins carry their names');
   map.labels.forEach((a,i)=>{map.labels.slice(i+1).forEach(b=>assert.ok(!hit(a,b),'labels do not overlap'));map.pins.forEach(b=>assert.ok(!hit(a,b),'labels do not cover pins'));});
   // Every trip detail stays editable on the trip: trip notes and time zone, places (kind, stage, delete).
   await page.getByRole('link',{name:'Trip details'}).or(page.getByRole('button',{name:'Trip details'})).first().click();
   await page.locator('#sheet textarea[name=notes]').waitFor();
   assert.match(await page.locator('#sheet textarea[name=notes]').inputValue(),/Open decisions[\s\S]*Room not booked/);
   assert.equal(await page.locator('#sheet input[name=timezone]').inputValue(),'Asia/Manila');
   await page.locator('#sheet textarea[name=notes]').fill('Call the lodge on day 1.');await page.locator('#sheet input[name=timezone]').fill('Asia/Tokyo');
   await page.locator('#sheet').getByRole('button',{name:'Save',exact:true}).click();await page.locator('#sheet').waitFor({state:'hidden'});
   await page.getByRole('link',{name:'Today',exact:true}).click();await page.locator('.trip-notes').getByText('Call the lodge on day 1.').waitFor({state:'attached'});
   const saved=await page.evaluate(async()=>JSON.parse((await window.keepItAppFiles.capture()).payload).records.find(r=>r.type==='trip').data);
   assert.equal(saved.timezone,'Asia/Tokyo');assert.equal(saved.notes,'Call the lodge on day 1.');
   const records=async()=>JSON.parse((await page.evaluate(()=>window.keepItAppFiles.capture())).payload).records;
   const cafe=(await records()).find(r=>r.type==='place'&&r.data.name==='Sample café');
   const editPlace=()=>page.evaluate(id=>{const b=document.createElement('button');b.dataset.act='edit-place';b.dataset.id=id;document.body.append(b);b.click();b.remove();},cafe.id);
   await editPlace();await page.locator('#sheet select[name=stage]').selectOption('Visited');await page.locator('#sheet select[name=category]').selectOption('Restaurant');
   await page.locator('#sheet').getByRole('button',{name:'Save place'}).click();await page.locator('#sheet').waitFor({state:'hidden'});
   let place=(await records()).find(r=>r.id===cafe.id).data;assert.equal(place.stage,'Visited');assert.equal(place.category,'Restaurant');
   assert.ok((await records()).some(r=>r.type==='stop'&&r.data.placeId===cafe.id),'stops point at the café before it is deleted');
   await editPlace();await page.locator('#sheet').getByRole('button',{name:'Delete place'}).click();await page.locator('#sheet').waitFor({state:'hidden'});
   const after=await records();assert.ok(!after.some(r=>r.id===cafe.id),'place deleted');
   assert.ok(after.filter(r=>r.type==='stop').every(r=>r.data.placeId!==cafe.id),'no stop is left pointing at the deleted place');
   assert.equal(after.filter(r=>r.type==='stop').length,16,'the stops themselves are kept');
   assert.deepEqual(errors,[]);await context.close();
  }finally{await browser.close();}
  console.log(`TRAVELIT_BUSY_DAY_WRAPS_IN_TIME_ORDER_${engine.name().toUpperCase()}_PASS`);
 }
}finally{server.close();rmSync(temp,{recursive:true,force:true});}
