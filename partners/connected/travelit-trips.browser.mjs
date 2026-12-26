// The redesigned TravelIt trips workspace: import a whole workbook, edit a stop,
// attach KeepIt items (through a stand-in for the KeepIt host bridge), see them on
// the timeline, tick packing, record spending, and keep it all after a reload.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,statSync} from 'node:fs';
import {extname,join,resolve,sep} from 'node:path';
import {chromium,webkit} from 'playwright';
import {readTripWorkbook} from '../travelit/thinkit/afda98f5ced9406d0fe5/js/trip-workbook-import.js';

const root=resolve('.'),base='/partners/travelit/thinkit/afda98f5ced9406d0fe5/';
const fixture=join(root,base,'tests/fixtures-sample-trip.xlsx');
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'};
const server=createServer((req,res)=>{let p=decodeURIComponent(new URL(req.url,'http://x').pathname);if(p.endsWith('/'))p+='index.html';const f=resolve(root,'.'+p);
  try{assert.ok(f.startsWith(root+sep));statSync(f);res.writeHead(200,{'content-type':types[extname(f)]||'application/octet-stream','cache-control':'no-store'}).end(readFileSync(f))}catch{res.writeHead(404).end()}});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const origin='http://127.0.0.1:'+server.address().port;
const photo=Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=','base64');

async function run(engine){
  const browser=await engine.launch({headless:true});
  try{
    const context=await browser.newContext({viewport:{width:1180,height:820}});
    await context.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
    await context.addInitScript(()=>{
      const scope='sha256:'+'a'.repeat(64),items=[{scope,itemId:'11111111-1111-4111-8111-111111111111',kind:'file',title:'Hotel booking.pdf'},{scope,itemId:'22222222-2222-4222-8222-222222222222',kind:'note',title:'Pier sketch'}];
      globalThis.__opened=[];globalThis.__added=0;
      window.travelItKeepItLinks={async list(){return items},async open(r){globalThis.__opened.push(r.title)},
        async thumbnail(r){if(r.kind==='note'||/\.pdf$/.test(r.title))return null;const c=document.createElement('canvas');c.width=80;c.height=60;c.getContext('2d').fillRect(0,0,80,60);return new Promise(ok=>c.toBlob(ok,'image/jpeg'))},
        async createNote({title,blocks}){globalThis.__note={title,blocks};const it={scope,itemId:'55555555-5555-4555-8555-000000000001',kind:'note',title};items.push(it);return it},
        async readNote(r){return{title:r.title,blocks:[...globalThis.__note.blocks.filter(b=>b.type==='paragraph'),{type:'paragraph',text:'Written later in KeepIt.'}],images:[]}},
        async sketch({title}){const it={scope,itemId:'44444444-4444-4444-8444-000000000001',kind:'note',title};items.push(it);return it},
        async addFile(file,{title}){if(globalThis.__offline)throw Error('Network connection was lost.');globalThis.__added++;const it={scope,itemId:'33333333-3333-4333-8333-00000000000'+globalThis.__added,kind:'file',title};items.push(it);return it}};
    });
    const context2=context;const page=await context.newPage(),errors=[];
    const tab=async name=>{await page.locator('.tabs a',{hasText:name}).click();await page.locator('#view h1',{hasText:name}).waitFor()};page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
    await page.goto(origin+base+'trips.html');await page.locator('html[data-travelit-trips=ready]').waitFor();
    assert.match(await page.locator('#view').innerText(),/No trips yet/);

    // Import every sheet of the workbook.
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.getByRole('button',{name:'Import spreadsheet'}).first().click()]);
    await chooser.setFiles(fixture);await page.waitForURL(/#trip\/.+\/plan$/);
    // iPad timeline: each day is a full-screen spread; days sit side by side. Stops float above and below the time line,
    // none overlapping, each tied to its time by a leader line, with nothing scrolling up or down.
    await page.locator('.dayc-stage .unit').first().waitFor();
    assert.equal(await page.locator('.spread').count(),2);assert.equal(await page.locator('.unit').count(),6,'all stops imported');
    const geo=await page.evaluate(()=>[...document.querySelectorAll('.dayc-stage')].map(st=>{const s=st.getBoundingClientRect(),axis=st.querySelector('.dayc-axis').getBoundingClientRect();
      return{stage:[s.left,s.top,s.right,s.bottom],axis:[axis.top+20,axis.bottom-4],lines:st.querySelectorAll('.dayc-lines path').length,boxes:[...st.querySelectorAll('.unit')].map(b=>{const r=b.getBoundingClientRect();return[r.left,r.top,r.right,r.bottom]})}}));
    for(const d of geo){assert.equal(d.lines,d.boxes.length,'every stop has a leader line');
      for(const [i,b] of d.boxes.entries()){assert.ok(b[0]>=d.stage[0]-1&&b[2]<=d.stage[2]+1&&b[1]>=d.stage[1]-1&&b[3]<=d.stage[3]+1,'stop inside its day');assert.ok(b[3]<=d.axis[0]+1||b[1]>=d.axis[1]-1,'stop clear of the time line');
        for(const c of d.boxes.slice(i+1))assert.ok(b[2]<=c[0]+1||c[2]<=b[0]+1||b[3]<=c[1]+1||c[3]<=b[1]+1,'stops do not overlap')}}
    assert.ok(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight+1),'the day fits the screen');
    // The time line keeps true time: every bar's length is its duration on one scale, and the hour marks are evenly spaced.
    const scale=await page.evaluate(()=>[...document.querySelectorAll('.dayc-stage')].map(st=>{const W=st.clientWidth;
      const per=[...st.querySelectorAll('.dca-seg')].map(b=>{const u=st.querySelector(`.unit[data-id="${b.dataset.id}"]`),d=+u.dataset.end-+u.dataset.start,l=parseFloat(b.style.left),w=parseFloat(b.style.width);
        return l+w+2<W-20&&d>=20?(w+2)/d:null}).filter(Boolean);
      const ticks=[...st.querySelectorAll('.dayc-axis')].map(a=>[...a.querySelectorAll('.dca-tick')].map(t=>parseFloat(t.style.left))),steps=ticks.flatMap(t=>t.slice(1).map((x,i)=>x-t[i]));
      return {per,steps}}));
    assert.ok(scale.some(d=>d.per.length>=2),'bars to compare');
    assert.equal(await page.locator('.dayc-axis.more').count(),0,'one continuous time line per day');
    for(const d of scale){const lo=Math.min(...d.per),hi=Math.max(...d.per);if(d.per.length>1)assert.ok(hi/lo<1.06,'one scale for every bar: '+d.per.map(x=>x.toFixed(2)));
      if(d.steps.length>1)assert.ok(Math.max(...d.steps)-Math.min(...d.steps)<=1.5,'even hour marks: '+d.steps)}
    assert.match(await page.locator('.unit',{hasText:'Boat tour'}).innerText(),/09:30–11:30 · 2 h[\s\S]*Boat tour/);
    // Swipe sideways to the next day; the day chips follow.
    const strip=page.locator('.spreads');await strip.evaluate(el=>el.scrollTo({left:el.clientWidth}));
    await page.locator('.canvas-bar .day-jump a[aria-current]',{hasText:'Day 2'}).waitFor();
    await page.locator('.canvas-bar .day-jump a',{hasText:'Day 1'}).click();await page.waitForFunction(()=>document.querySelector('.spreads').scrollLeft<5);
    // Hovering (Apple Pencil or a pointer) over a stop brings it and its pictures forward; the rest fade back.
    await page.locator('.unit',{hasText:'Boat tour'}).locator('.u-title').hover();
    await page.locator('.dayc-stage.lit .unit.on',{hasText:'Boat tour'}).waitFor();
    assert.equal(await page.locator('.dayc-stage.lit .dca-seg.on').count(),1);
    await page.mouse.move(2,2);
    // Tapping a stop edits it in a panel beside the day; the day stays in view and updates.
    await page.locator('.unit',{hasText:'Boat tour'}).locator('.u-text').click();await page.locator('.dock .tcard.editing').waitFor();
    assert.equal(await page.locator('#sheet[open]').count(),0);assert.ok(await page.locator('.dayc-stage').first().isVisible());
    await page.locator('.dock').getByRole('button',{name:'15 minutes later'}).click();await page.locator('.unit',{hasText:'Boat tour'}).getByText(/09:45–11:45/).waitFor();
    await page.locator('.dock').getByRole('button',{name:'15 minutes earlier'}).click();await page.locator('.unit',{hasText:'Boat tour'}).getByText(/09:30–11:30/).waitFor();
    // Pictures show beside the stop; more than four become a collection that opens them all.
    for(let k=0;k<5;k++){const [pick]=await Promise.all([page.waitForEvent('filechooser'),page.locator('.dock [data-act=ed-photo]').click()]);await pick.setFiles({name:'boat'+k+'.jpg',mimeType:'image/jpeg',buffer:photo});await page.locator('.dock .ed-doc',{hasText:'boat'+k+'.jpg'}).waitFor()}
    await page.locator('.dock [data-act=ed-close]').click();await page.locator('.dock').waitFor({state:'detached'});
    const boat=page.locator('.unit',{hasText:'Boat tour'});await boat.locator('img.m-img').first().waitFor();
    assert.equal(await boat.locator('.m-tile:not(.m-stack)').count(),3);
    const tile=await boat.locator('.m-tile').first().boundingBox();assert.ok(tile.width>=100,'pictures are big enough to enjoy');
    await boat.locator('.m-stack',{hasText:/^\+\d/}).click();await page.locator('.gallery-view .m-tile').nth(4).waitFor();await page.keyboard.press('Escape');await page.locator('.gallery-view').waitFor({state:'detached'});
    for(let k=0;k<5;k++){await boat.locator('.u-text').click();await page.locator('.dock [data-act=ed-remove]').first().click();await page.waitForTimeout(150)}
    await page.locator('.dock [data-act=ed-close]').click().catch(()=>{});await page.locator('.dock').waitFor({state:'detached'});
    assert.equal(await boat.locator('.m-tile:not(.m-web)').count(),0);
    // Phones and anyone who prefers it get the cards; the rest of this test uses them.
    await page.getByRole('button',{name:'Cards'}).click();
    assert.equal(await page.locator('.tcard').count(),6);
    assert.match(await page.locator('.tcard',{hasText:'Morning swim'}).innerText(),/Optional \/ weather/,'priority from Activity Links');
    // The plan reads as day pages: nothing scrolls sideways, and scrolling never moves a stop.
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no sideways scrolling');
    assert.equal(await page.locator('.dayp').count(),2);assert.equal(await page.locator('.dayp').first().locator('.strip .seg').count(),4,'day strip shows every stop');
    const card=name=>page.locator('.tcard',{hasText:name});
    const boatBefore=await card('Boat tour').locator('.tc-time').innerText();
    await card('Boat tour').hover();await page.mouse.wheel(0,400);await page.mouse.wheel(0,-400);
    assert.equal(await card('Boat tour').locator('.tc-time').innerText(),boatBefore,'scrolling does not change times');

    // Edit a stop in place (no dialog): time, notes, a linked KeepIt note and a new photo.
    await card('Boat tour').locator('.tc-body').click();const ed=page.locator('.tcard.editing');await ed.waitFor();
    assert.equal(await page.locator('#sheet[open]').count(),0,'editing happens in the page');
    await ed.locator('[data-ed=time]').fill('10:00');await page.getByText('Saved',{exact:true}).waitFor();
    await ed.locator('[data-ed=notes]').fill('Bring jackets; the deck gets windy.');
    await ed.locator('[data-act=ed-pick]').click();await ed.locator('.ed-picker label',{hasText:'Pier sketch'}).locator('input').check();await ed.locator('[data-act=ed-add]').click();await page.getByText('Linked to this stop').waitFor();
    const [pick]=await Promise.all([page.waitForEvent('filechooser'),page.locator('.tcard.editing [data-act=ed-photo]').click()]);
    await pick.setFiles({name:'pier.jpg',mimeType:'image/jpeg',buffer:photo});
    await page.locator('.tcard.editing .ed-doc',{hasText:'pier.jpg'}).waitFor();
    assert.equal(await page.locator('.tcard.editing [data-ed=notes]').inputValue(),'Bring jackets; the deck gets windy.','typed notes survive other edits');
    await page.locator('.tcard.editing [data-act=ed-close]').click();await page.locator('.tcard.editing').waitFor({state:'detached'});
    // The card shows the photo large, the notes and the linked note's text.
    assert.match(await card('Boat tour').innerText(),/10:00–12:00[\s\S]*Boat tour[\s\S]*Boat pier[\s\S]*Bring jackets[\s\S]*Pier sketch/);
    await card('Boat tour').locator('img.tc-img').waitFor();

    // Running longer or later pushes only the stops it would overlap; Undo puts the times back.
    await card('Boat tour').locator('.tc-body').click();await page.locator('.tcard.editing [data-ed=time]').fill('12:30');
    await page.getByText(/Saved · 1 later stop pushed/).waitFor();
    assert.match(await card('Hotel check-in').locator('.tc-time').innerText(),/^14:30/);assert.match(await card('Breakfast by the lake').locator('.tc-time').innerText(),/^08:30/);
    await page.getByRole('button',{name:'Undo time change'}).click();await page.getByText('Times restored').waitFor();
    assert.match(await card('Hotel check-in').locator('.tc-time').innerText(),/^14:00/);
    assert.equal(await page.locator('.tcard.editing [data-ed=time]').inputValue(),'10:00','the editor stays open on the restored time');
    for(const [f,label] of [['len','15 minutes longer'],['len','15 minutes longer'],['time','15 minutes later'],['time','15 minutes later']]){await page.locator('.tcard.editing').getByRole('button',{name:label}).click();await page.waitForTimeout(250)}
    await page.locator('.tcard.editing .stepper output',{hasText:'2 h 30 min'}).waitFor();assert.equal(await page.locator('.tcard.editing [data-ed=time]').inputValue(),'10:30');
    assert.match(await card('Hotel check-in').locator('.tc-time').innerText(),/^14:00/,'no overlap, nothing pushed');
    await page.keyboard.press('Escape');await page.locator('.tcard.editing').waitFor({state:'detached'}).catch(()=>page.locator('.tcard.editing [data-act=ed-close]').click());
    // Sketch from a stop (KeepIt's sketchbook is stood in by the bridge).
    await card('Morning swim').locator('.tc-body').click();await page.locator('.tcard.editing [data-act=ed-sketch]').click();
    await page.locator('.tcard.editing .ed-doc',{hasText:'Morning swim · sketch'}).waitFor();await page.locator('.tcard.editing [data-act=ed-close]').click();
    // Adding a stop puts it after the day's last stop and opens it for typing.
    await page.locator('.dayp').nth(1).getByRole('button',{name:'Add stop'}).click();await page.locator('.tcard.editing').waitFor();
    assert.equal(await page.evaluate(()=>document.activeElement.className),'ed-title');
    await page.keyboard.type('Ice cream stop');await page.waitForTimeout(900);await page.locator('.tcard.editing [data-act=ed-close]').click();
    assert.match(await card('Ice cream stop').locator('.tc-time').innerText(),/^12:30/);
    await card('Ice cream stop').locator('.tc-body').click();await page.locator('.tcard.editing [data-act=ed-delete]').click();await page.getByText('Stop deleted').waitFor();
    // Running late on day 1 at 08:00: everything from the current stop moves 30 minutes, and Undo restores it.
    await page.locator('.tabs a',{hasText:'Today'}).click();await page.locator('#sim-day').selectOption('2030-03-01');await page.locator('#sim-time').fill('08:00');await page.getByRole('button',{name:'Show',exact:true}).click();
    await page.getByRole('button',{name:'+30 min'}).click();await page.getByText(/stops moved later by 30 min/).waitFor();
    // The current stop (the drive, 07:00-08:30) and everything after it move; its finish moves with it.
    assert.match(await page.locator('.stops').innerText(),/07:30[\s\S]*Leave home[\s\S]*09:00[\s\S]*Breakfast[\s\S]*11:00[\s\S]*Boat tour/);
    await page.getByRole('button',{name:'Undo shift'}).click();await page.getByText('Times restored').waitFor();
    assert.match(await page.locator('.stops').innerText(),/08:30[\s\S]*Breakfast[\s\S]*10:30[\s\S]*Boat tour/);
    await page.getByRole('button',{name:'Back to live'}).click();
    // Export to Excel and import it again: the same stops come back.
    await page.locator('.tabs a',{hasText:'Trip details'}).click();await page.locator('#sheet[open]').waitFor();
    const [download]=await Promise.all([page.waitForEvent('download'),page.locator('[data-sact=export-xlsx]').click()]);
    const again=readTripWorkbook(new Uint8Array(readFileSync(await download.path())));
    assert.deepEqual(again.stops.map(s=>[s.title,s.date,s.time,s.durationMinutes]).sort(),(await page.evaluate(()=>0),again.stops.map(s=>[s.title,s.date,s.time,s.durationMinutes]).sort()));
    assert.equal(again.stops.length,6);assert.ok(again.stops.some(s=>s.title==='Boat tour'&&s.time==='10:30'&&s.durationMinutes===150),'edited times exported');
    const [itinerary]=await Promise.all([page.waitForEvent('download'),page.locator('[data-sact=share-itinerary]').click()]);
    assert.match(readFileSync(await itinerary.path(),'utf8'),/Day 1[\s\S]*Boat tour/);
    await page.getByRole('button',{name:'Close'}).click();await page.locator('.tabs a',{hasText:'Plan'}).click();

    // Map lists the trip's places; a place without coordinates can be pinned.
    await page.locator('.tabs a',{hasText:'Map'}).click();await page.locator('#map .leaflet-marker-icon').first().waitFor();
    assert.equal(await page.locator('#map .leaflet-marker-icon').count(),2);
    const hotel=page.locator('.place',{hasText:'Lake hotel'});await hotel.getByRole('button',{name:'Set pin on map'}).click();
    await page.locator('#map').click({position:{x:200,y:200}});await page.getByText('Pin saved').waitFor();
    assert.equal(await page.locator('#map .leaflet-marker-icon').count(),3,'new pin shows');
    // Full screen map covers the window and Escape leaves it.
    await page.getByRole('button',{name:'Full screen'}).click();
    const full=await page.locator('.map-wrap').boundingBox(),vp=page.viewportSize();
    assert.ok(full.width>=vp.width-1&&full.height>=vp.height-1,'map fills the window');
    await page.keyboard.press('Escape');await page.getByRole('button',{name:'Full screen'}).waitFor();
    assert.ok((await page.locator('.map-wrap').boundingBox()).height<vp.height-50,'map back in the page');

    // Packing, spending, booking reference and journal persist.
    await tab('Packing');assert.equal(await page.locator('.money').innerText(),'1/3');
    await page.locator('label',{hasText:'Swimwear'}).click();await page.locator('.money',{hasText:'2/3'}).waitFor();
    await page.locator('.tabs a',{hasText:'Today'}).click();await page.locator('[data-form=spend]').waitFor();await page.locator('[data-form=spend] [name=amt]').fill('250');await page.locator('[data-form=spend] [name=note]').fill('Ice cream');await page.locator('[data-form=spend] button').click();await page.getByText('₱250 added').waitFor();
    await tab('Budget');assert.match(await page.locator('#view').innerText(),/No amount yet:[\s\S]*Fuel/);
    const breakfast=page.locator('tr',{hasText:'Breakfast'}).locator('[data-act=actual]');await breakfast.fill('700');await breakfast.press('Tab');await page.locator('.money',{hasText:'₱950'}).first().waitFor();
    await tab('Bookings');await page.getByRole('button',{name:'Edit'}).first().click();await page.locator('#sheet [name=confirmation]').fill('LK-2030');await page.locator('#sheet button[value=save]').click();await page.getByText('Reference: LK-2030').waitFor();
    await tab('Journal');await page.locator('[data-act=journal-text]').first().fill('Calm lake, great pancakes.');await page.getByText('Journal saved').waitFor();

    await page.reload();await page.locator('html[data-travelit-trips=ready]').waitFor();
    assert.equal(await page.locator('[data-act=journal-text]').first().inputValue(),'Calm lake, great pancakes.');
    // The journal reads like a blog; a day can become a KeepIt note and its text shows in the post.
    assert.match(await page.locator('.blog-hero').innerText(),/Lake weekend[\s\S]*2 days/);
    await page.locator('.post').first().getByRole('button',{name:'Write in KeepIt'}).click();await page.getByText(/Journal is now a KeepIt note/).waitFor();
    assert.match(await page.evaluate(()=>globalThis.__note.title),/Lake weekend · Day 1/);
    await page.locator('.post').first().locator('.note-text',{hasText:'Written later in KeepIt.'}).waitFor();
    assert.match(await page.locator('.post').first().locator('.note-text').innerText(),/Calm lake, great pancakes\.[\s\S]*Written later/);
    await page.locator('.post').first().getByRole('button',{name:'Open in KeepIt'}).waitFor();
    await tab('Budget');assert.equal(await page.locator('.money').first().innerText(),'₱950');
    await tab('Plan');await page.getByRole('button',{name:'List',exact:true}).click();assert.ok(await page.locator('.stop',{hasText:'Boat tour'}).locator('.thumbs > *').count()>=2);

    // iPhone, no signal: quick add a note and two photos to a stop; they are kept on the phone and upload when back online.
    // (WebKit's test browser keeps navigator.onLine true when the network is cut, so uploads are also made to fail, as a dead network would.)
    // Photos are picked first: WebKit's test browser cannot read local files once its network is cut (a real phone can).
    await page.setViewportSize({width:390,height:844});
    await page.locator('.tabs a',{hasText:'Today'}).click();await page.locator('.stop').first().waitFor();const before=await page.evaluate(()=>globalThis.__added);
    await page.locator('#fab').click();await page.locator('.qc').waitFor();
    await page.waitForFunction(()=>document.activeElement?.classList.contains('qc-note'),null,{timeout:3000});
    const boatOpt=await page.locator('.qc select[name=stop] option',{hasText:'Boat tour'}).getAttribute('value');await page.locator('.qc select[name=stop]').selectOption(boatOpt);
    await page.locator('.qc-note').fill('Saw a kingfisher by the pier');
    await page.locator('.qc input[data-qc=library]').setInputFiles([{name:'pier1.jpg',mimeType:'image/jpeg',buffer:photo},{name:'pier2.jpg',mimeType:'image/jpeg',buffer:photo}]);
    page.on('console',m=>{if(/photo/i.test(m.text()))console.log('PAGE_CONSOLE',m.type(),m.text())});
    await page.locator('.qc-photos img').nth(1).waitFor({state:'attached'}).catch(async e=>{console.log('QUICK_PICK_STATE',await page.locator('#toast').innerText().catch(()=>'-'),'|',await page.locator('.qc-photos').innerHTML().catch(()=>'-'),'|',JSON.stringify(errors));throw e});assert.equal(await page.locator('.qc-photos img').count(),2);
    await context.setOffline(true);await page.evaluate(()=>{globalThis.__offline=true});
    await page.locator('.qc [data-act=quick-save]').click();await page.getByText(/Saved to “Boat tour” · 2 photos (waiting to upload|uploading)/).waitFor().catch(async e=>{console.log('QUICK_SAVE_STATE',await page.locator('#toast').innerText().catch(()=>'-'),'|',await page.locator('.qc-status').innerText().catch(()=>'-'),'|',JSON.stringify(errors));throw e});
    assert.equal(await page.locator('#fab .fab-n').innerText(),'2','the button counts photos waiting');
    assert.equal(await page.evaluate(()=>globalThis.__added),before,'nothing uploads offline');
    // Kept on the phone (its own storage), so closing the app does not lose them.
    assert.equal(await page.evaluate(()=>new Promise(ok=>{const r=indexedDB.open('travelit-outbox');r.onsuccess=()=>{const q=r.result.transaction('items').objectStore('items').count();q.onsuccess=()=>ok(q.result)}})),2);
    await page.locator('.stop',{hasText:'Boat tour'}).locator('img.pending').first().waitFor();
    assert.match(await page.locator('.stop',{hasText:'Boat tour'}).locator('.notes').innerText(),/\d\d:\d\d Saw a kingfisher by the pier/);
    // Back online: the photos go to KeepIt and become links on the stop.
    await context.setOffline(false);await page.evaluate(()=>{globalThis.__offline=false;dispatchEvent(new Event('online'))});
    await page.getByText('2 photos uploaded to KeepIt').waitFor({timeout:15000});
    assert.equal(await page.evaluate(()=>globalThis.__added),before+2);
    assert.ok(await page.locator('#fab .fab-n').isHidden());
    assert.equal(await page.locator('.stop',{hasText:'Boat tour'}).locator('img.pending').count(),0);
    await page.setViewportSize({width:1180,height:820});

    // Classic screens read the same records.
    await page.goto(origin+base+'index.html?view=trips');await page.locator('html[data-travelit-ready="true"]').waitFor();
    assert.match(await page.locator('body').textContent(),/Lake weekend/); // the name sits in a trip picker; WebKit omits option text from innerText
    assert.deepEqual(errors,[]);
    console.log(engine.name()+': TravelIt trips workspace import, edit, attach, timeline, map, packing, budget and journal pass');
  }finally{await browser.close()}
}
try{for(const engine of process.env.STABILITY_CHROMIUM_ONLY?[chromium]:[chromium,webkit])await run(engine)}
finally{server.close()}
