// Trip workbook export round trip and the main-roads offline map download.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readTripWorkbook} from '../js/trip-workbook-import.js';
import {exportTripWorkbook,itineraryHtml} from '../js/trip-workbook-export.js';
import {tripRoadBounds,downloadMainRoads} from '../js/trip-route-roads.js';
import {downloadRoadBox,viewPieces} from '../js/trip-route-roads.js';
import {prepareRegionAtlas} from '../js/region-atlas.js';

const sample=new Uint8Array(readFileSync(new URL('./fixtures-sample-trip.xlsx',import.meta.url)));

test('an exported trip imports again with the same contents',async()=>{
  const a=readTripWorkbook(sample);
  const {blob,filename}=exportTripWorkbook({trip:a.trip,stops:a.stops,places:a.places,packing:a.packing,expenses:a.expenses});
  assert.match(filename,/^Lake_weekend_TravelIt_2030-03-01\.xlsx$/);
  const b=readTripWorkbook(new Uint8Array(await blob.arrayBuffer()));
  const view=r=>({counts:r.report.counts,stops:r.stops.map(s=>[s.code,s.title,s.date,s.time,s.durationMinutes,s.activityType,s.priority||'',r.places.find(p=>p.id===s.placeId)?.name||'']),
    costs:r.expenses.map(e=>[e.label,e.group,e.plannedPhp,e.actualPhp,!!e.amountPending]),packing:r.packing.map(p=>[p.label,p.quantity,p.unit,p.owner,p.group,p.packed]),
    bookings:r.trip.bookings.map(x=>[x.name,x.checkIn,x.checkOut,x.status]),shopping:r.trip.shopping.map(x=>[x.name,x.plannedQty,x.pricePhp]),pins:r.places.map(p=>[p.name,p.lat,p.lng])});
  assert.deepEqual(view(b),view(a));
});

test('the shared itinerary is a read-only page with every stop and escaped text',()=>{
  const a=readTripWorkbook(sample),html=itineraryHtml({trip:{...a.trip,title:'Lake <weekend>'},stops:a.stops,places:a.places});
  assert.match(html,/^<!DOCTYPE html>/);assert.ok(!html.includes('<weekend>'));assert.match(html,/Lake &lt;weekend&gt;/);
  for(const s of a.stops)assert.ok(html.includes(s.title.replace(/&/g,'&amp;').replace(/'/g,'&#39;')),s.title);
  assert.ok(!/<script/i.test(html),'no script in the shared page');
});

test('main roads across the trip area become an offline atlas',async()=>{
  const bounds=tripRoadBounds([{lat:14.5,lng:121.28},{lat:14.75,lng:121.72}]);
  assert.ok(bounds.minLat<14.5&&bounds.maxLng>121.72);
  assert.throws(()=>tripRoadBounds([{lat:14.5,lng:121}]),/at least two/);
  assert.throws(()=>tripRoadBounds([{lat:10,lng:120},{lat:14,lng:124}]),/too wide/);
  let query='';
  const fetcher=async(url,{body})=>{query=body.get('data');return new Response(JSON.stringify({elements:[
    {type:'way',tags:{highway:'primary',ref:'N601'},geometry:[{lat:14.52,lon:121.3},{lat:14.6,lon:121.45},{lat:14.62,lon:121.6}]},
    {type:'way',tags:{highway:'secondary',name:'Infanta road'},geometry:[{lat:14.62,lon:121.6},{lat:14.74,lon:121.65}]}]}),{status:200})};
  const atlas=await downloadMainRoads({bounds,name:'Trip · main roads',fetcher});
  assert.match(query,/motorway\|trunk\|primary\|secondary\|tertiary/);assert.ok(!/residential/.test(query),'only main roads are requested');
  const {manifest,tiles}=await prepareRegionAtlas(atlas);
  assert.equal(manifest.name,'Trip · main roads');assert.ok(tiles.length>=3,'the roads cross several map cells');
  await assert.rejects(downloadMainRoads({bounds,name:'x',fetcher:async()=>new Response('',{status:502})}),/HTTP 502/);
});

test('a saved view is split into pieces of at most 7 km and larger views are refused',()=>{
  const b={minLat:14.50,maxLat:14.67,minLng:121.00,maxLng:121.18};// about 19 × 19 km
  const pieces=viewPieces(b);assert.equal(pieces.length,9);
  assert.throws(()=>viewPieces({minLat:14,maxLat:14.5,minLng:121,maxLng:121.5}),/Zoom in/);
});
test('a view piece downloads every street in its box',async()=>{
  let query='';
  const fetcher=async(url,{body})=>{query=body.get('data');return new Response(JSON.stringify({elements:[{type:'way',tags:{highway:'residential',name:'Mabini St'},geometry:[{lat:14.55,lon:121.05},{lat:14.551,lon:121.052}]}]}))};
  const atlas=await downloadRoadBox({bounds:{minLat:14.54,maxLat:14.56,minLng:121.04,maxLng:121.06},name:'Test',fetcher});
  assert.match(query,/way\["highway"\]\["highway"!~"\^\(footway\|path[^"]*service\)\$"\]\(14\.540000,121\.040000,14\.560000,121\.060000\)/);assert.match(query,/way\["highway"="service"\]\["name"\]/);
  assert.ok(JSON.stringify(atlas).includes('Mabini St'));
});

test('a workbook laid out by hand imports: title banner, other column names, day ranges and day headings',async()=>{
  const {execFileSync}=await import('node:child_process'),{mkdtempSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
  const dir=mkdtempSync(join(tmpdir(),'trip-variants-')),file=join(dir,'variants.xlsx');
  execFileSync('python3',[new URL('./trip-workbook-variants.py',import.meta.url).pathname,file]);
  const r=readTripWorkbook(new Uint8Array(readFileSync(file)));
  assert.equal(r.trip.title,'Sample Valley | Rev 2');assert.equal(r.trip.startDate,'2026-12-05');assert.equal(r.trip.endDate,'2026-12-07');
  assert.deepEqual(r.stops.map(s=>[s.code,s.date,s.time,s.durationMinutes,s.kind]),[['1.01','2026-12-05','03:30',240,'Travel'],['1.02','2026-12-05','07:30',45,'Meal'],['2.01','2026-12-06','09:00',120,'Activity'],['3.01','2026-12-07','08:00',300,'Travel']]);
  assert.match(r.stops[0].notes,/^Leave early/);
  assert.deepEqual(r.trip.bookings.map(b=>[b.name,b.checkIn,b.checkOut,b.status]),[['Sample Inn','2026-12-05','2026-12-06','CONFIRMED'],['Sample Lodge','2026-12-06','2026-12-07','NOT BOOKED']]);
  assert.deepEqual(r.expenses.map(e=>[e.label,e.category,e.plannedPhp,e.actualPhp]),[['Guided walk','Activities',1200,600],['Breakfast stop','Food',500,0]]);
  assert.deepEqual(r.places.map(p=>[p.code,p.lat,p.navigationUrl,p.sourceUrl]),[['PX01',null,'https://example.org/p1',''],['PX02',15.5,'https://example.org/p2','https://example.org/s2']]);
  assert.equal(r.stops[1].placeId,r.places[1].id);
  // Nothing in the workbook is dropped where the app has a place for it, and all of it stays editable.
  assert.equal(r.places[1].notes,'Opens 07:00\nAddress: Main road\nContact: 0900 000 0000\nHours: 07:00–21:00');
  assert.deepEqual(r.trip.bookings.map(b=>b.amountPhp),[3000,2500]);
  assert.equal(r.trip.notes,'Open decisions\n[HIGH] Lodge Room not booked. → Reserve a family room. (OPEN)\n\nSources\nLodge — Sample listing — https://example.org/lodge');
  // Total lines under the costs are not costs themselves.
  assert.deepEqual(r.report.warnings,['2 total lines in the cost sheet were left out (the app adds up the costs itself).']);
  // The suite's older synthetic workbook: banner plus "DAY n" heading rows with no date.
  const older=join(dir,'older.xlsx');execFileSync('python3',[new URL('./excel-fixture.py',import.meta.url).pathname,older]);
  const o=readTripWorkbook(new Uint8Array(readFileSync(older)));
  assert.equal(o.trip.startDate,'2026-12-05');assert.equal(o.stops.length,48);assert.match(o.report.warnings[0],/8 heading or note rows/);
});

test('the trip package holds every part of the trip, one page per day, and escapes text',async()=>{
  const {tripPackageHtml}=await import('../js/trip-package.js');
  const {execFileSync}=await import('node:child_process'),{mkdtempSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
  const file=join(mkdtempSync(join(tmpdir(),'trip-package-')),'v.xlsx');execFileSync('python3',[new URL('./trip-workbook-variants.py',import.meta.url).pathname,file]);
  const r=readTripWorkbook(new Uint8Array(readFileSync(file)));r.stops[0].notes+=' <script>x</script>';
  const bundle={trip:r.trip,stops:r.stops,places:r.places,packing:r.packing,expenses:r.expenses};
  const full=tripPackageHtml(bundle,{made:new Date('2026-12-01T00:00:00Z')});
  assert.equal((full.match(/<section class="day">/g)||[]).length,3,'a page per day');
  for(const part of ['Days at a glance','Bookings','Trip notes','Places and contacts','Budget','Packing checklist','Sample Inn','Room not booked','Guided walk','Contact: 0900 000 0000'])assert.ok(full.includes(part),part);
  assert.ok(!full.includes('<script>x</script>')&&full.includes('&lt;script&gt;'),'notes are escaped');
  assert.match(full,/<a href="https:\/\/example.org\/m1">example.org<\/a>/,'links in notes stay tappable');
  assert.match(full,/@page\{size:A4 portrait/);
  const one=tripPackageHtml(bundle,{day:'2026-12-06',paper:'A5'});
  assert.equal((one.match(/<section class="day">/g)||[]).length,1,'one day only');assert.ok(one.includes('Heritage walk')&&!one.includes('Drive home'));
  assert.ok(!one.includes('Packing checklist')&&!one.includes('<h2>Budget</h2>'),'trip-wide lists stay out of a single day');assert.match(one,/size:A5/);
  const some=tripPackageHtml(bundle,{sections:new Set(['days'])});assert.ok(!some.includes('Days at a glance')&&some.includes('<section class="day">'));
});

test('the PDF package: drawn like the app, map, things to bring, budget table, tappable links',async()=>{
  const {buildPackagePdf,PACKAGE_SECTIONS}=await import('../js/trip-package-pdf.js');
  const vendor=new URL('../vendor/',import.meta.url),mod={exports:{}};
  new Function('module','exports','window','globalThis',readFileSync(new URL('jspdf/jspdf.umd.min.js',vendor),'utf8'))(mod,mod.exports,undefined,globalThis);
  const JsPDF=mod.exports.jsPDF,fonts={regular:readFileSync(new URL('fonts/Roboto-Regular.ttf',vendor)).toString('base64'),medium:readFileSync(new URL('fonts/Roboto-Medium.ttf',vendor)).toString('base64')};
  const {execFileSync}=await import('node:child_process'),{mkdtempSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
  const file=join(mkdtempSync(join(tmpdir(),'trip-pdf-')),'v.xlsx');execFileSync('python3',[new URL('./trip-workbook-variants.py',import.meta.url).pathname,file]);
  const r=readTripWorkbook(new Uint8Array(readFileSync(file))),bundle={trip:r.trip,stops:r.stops,places:r.places,packing:r.packing,expenses:r.expenses};
  assert.deepEqual(PACKAGE_SECTIONS.map(s=>s[0]),['overview','days','packing','budget','bookings','places','notes']);
  const doc=buildPackagePdf(JsPDF,bundle,{made:new Date('2026-12-01T00:00:00Z'),fonts});
  const pdf=doc.output(),pages=doc.getNumberOfPages();
  assert.ok(pages>=8,`overview, three days, things to bring, budget, bookings, places, notes (${pages})`);
  assert.ok(Math.abs(doc.internal.pageSize.getWidth()-841.89)<1,'A4 landscape');
  assert.ok(pdf.includes('/URI (https://example.org/m1)'),'links in notes stay tappable');
  assert.ok(pdf.includes('/FontName /'),'the Roboto font is embedded (covers ₱)');
  const one=buildPackagePdf(JsPDF,bundle,{day:'2026-12-06',paper:'A3',sections:new Set(['days','budget','packing']),fonts});
  assert.equal(one.getNumberOfPages(),1,'a single day leaves out the trip-wide pages');
  assert.ok(Math.abs(one.internal.pageSize.getWidth()-1190.55)<1,'A3 landscape');
  const none=buildPackagePdf(JsPDF,bundle,{sections:new Set(),fonts});assert.equal(none.getNumberOfPages(),1);
  // Offline: the roads saved on the device are drawn under the pins.
  const pins=bundle.places.filter(p=>p.lat!=null&&p.lat!=='');const c=[+pins[0].lng,+pins[0].lat];
  const roads=[{kind:'road-major',coords:[[c[0]-0.05,c[1]-0.05],[c[0]+0.05,c[1]+0.05]]},{kind:'road-local',coords:[[c[0]-0.05,c[1]+0.05],[c[0]+0.05,c[1]-0.05]]}];
  const plain=buildPackagePdf(JsPDF,bundle,{sections:new Set(['overview']),fonts}).output(),withRoads=buildPackagePdf(JsPDF,bundle,{sections:new Set(['overview']),fonts,roads}).output();
  assert.ok(withRoads.length>plain.length+50,'roads are drawn under the pins');
  // A very busy day still comes out as one page.
  const busy=join(mkdtempSync(join(tmpdir(),'trip-pdf-')),'b.xlsx');execFileSync('python3',[new URL('./trip-workbook-variants.py',import.meta.url).pathname,busy,'busy']);
  const rb=readTripWorkbook(new Uint8Array(readFileSync(busy))),bb={trip:rb.trip,stops:rb.stops,places:rb.places,packing:rb.packing,expenses:rb.expenses};
  const full=[...new Set(bb.stops.map(s=>s.date))].sort((a,b)=>bb.stops.filter(s=>s.date===b).length-bb.stops.filter(s=>s.date===a).length)[0];
  bb.stops.push(...bb.stops.filter(s=>s.date===full).map((s,i)=>({...s,id:s.id+'x'+i,title:s.title+' (again)',notes:(s.notes||'')+'\n'+'Extra line of notes. '.repeat(6)})));
  assert.equal(buildPackagePdf(JsPDF,bb,{day:full,sections:new Set(['days']),fonts}).getNumberOfPages(),1,'a day with many stops fits one page');
});
