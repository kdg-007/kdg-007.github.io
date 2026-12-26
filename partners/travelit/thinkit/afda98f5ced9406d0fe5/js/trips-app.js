/** TravelIt trips workspace. Same local records as the classic screens
 * (trip, stop, place, packing, expense); every write goes through the guarded
 * store so a stale tab can never overwrite newer data. KeepIt items are linked
 * by reference only, through the host's travelItKeepItLinks bridge. */
import {openDatabase,allData,guardedSaveRecord,guardedDeleteRecord,guardedDeleteTrip,getWorkspaceMetadata,revisionFor,restore,listMapPacks,putMapPack,setActiveMapPack,listAtlasRegions,putAtlasRegion,getAtlasTiles,deleteAtlasRegion} from './db.js';
import {createBackup} from './backup.js?v=excel-import-1';
import {portableMapExport,portableMapImport} from './offline-map-pack.js';
import {prepareRegionAtlas} from './region-atlas.js';
import {inspectInstalledAtlas} from './atlas-pack-tools.js';
import {downloadRoadRegion} from './road-region-download.js';
import {tripRoadBounds,downloadMainRoads,downloadRoadBox,viewPieces} from './trip-route-roads.js';
import {exportTripWorkbook,itineraryHtml} from './trip-workbook-export.js';
import {normalizeTrip,normalizeStop,normalizePlace,normalizePacking,tripDateAt,validCoords,uid,PLACE_CATEGORIES} from './domain.js';
import {DISCOVERY_STAGES} from './travel-planning.js';
import {normalizeExpense,EXPENSE_CATEGORIES} from './trip-costs.js';
import {readTripWorkbook} from './trip-workbook-import.js';
import {tripPackageHtml} from './trip-package.js';
import {makePackagePdf,PACKAGE_SECTIONS} from './trip-package-pdf.js';
import {ownedTravelItHooks} from './owned-keepit-hooks.js';
import {prepareOfflineShell} from './offline-shell.js';
import {leaderPaths,lightItem} from '/partners/design/spread-layout.js?v=1';
/* Follow the suite's Appearance choice (Light, Dark or Automatic); other schemes read as Light. */
const followAppearance=()=>{let v='light';try{v=localStorage.getItem('app_appearance_v2')||'light'}catch{}
  document.documentElement.style.colorScheme=v==='auto'?'light dark':['dark','midnight','forest'].includes(v)?'dark':'light'};
followAppearance();addEventListener('storage',e=>{if(e.key==='app_appearance_v2'||e.key===null)followAppearance()});addEventListener('app-appearance-refresh',followAppearance);

const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const peso=n=>'₱'+Math.round(Number(n)||0).toLocaleString('en-PH');
const mins=t=>{if(!t)return null;const[h,m]=t.split(':').map(Number);return h*60+m};
const hhmm=m=>`${String(Math.floor(m/60)%24).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
const fmtDur=m=>!m?'':m>=60?`${Math.floor(m/60)} h${m%60?' '+m%60+' min':''}`:`${m} min`;
const dayName=d=>new Date(d+'T12:00').toLocaleDateString('en-PH',{weekday:'short',month:'short',day:'numeric'});
const longDay=d=>new Date(d+'T12:00').toLocaleDateString('en-PH',{weekday:'long',month:'long',day:'numeric'});
const datesBetween=(a,b)=>{const out=[];for(let d=new Date(a+'T12:00Z');d.toISOString().slice(0,10)<=b;d.setUTCDate(d.getUTCDate()+1))out.push(d.toISOString().slice(0,10));return out};
const TYPES=['Transport','Meal','Tour','Free','Prep/Admin','Hotel','Other'];
const TYPE_KIND={Transport:'Travel',Meal:'Meal',Tour:'Activity',Free:'Activity','Prep/Admin':'Other',Hotel:'Hotel',Other:'Other'};
const KIND_TYPE={Travel:'Transport',Meal:'Meal',Activity:'Tour',Hotel:'Hotel',Other:'Other'};
const TYPE_LABEL={Transport:'Drive',Meal:'Meal',Tour:'See & do',Free:'Free time','Prep/Admin':'Admin',Hotel:'Hotel',Other:'Other'};
const TYPE_COLOR={Transport:'var(--t-transport)',Meal:'var(--t-meal)',Tour:'var(--t-tour)',Free:'var(--t-free)','Prep/Admin':'var(--t-admin)',Hotel:'var(--t-hotel)',Other:'#6b7280'};
const PRIORITIES=['Planned','Optional','Weather conditional','Optional / weather','Booking','Must do'];
const DAY_COLORS=['#e2552f','#c08a1e','#0d7a6e','#2c6fb0','#7d5aa6','#5b6f8f','#b4457f'];
const TABS=[['today','Today'],['plan','Plan'],['map','Map'],['bookings','Bookings'],['packing','Packing'],['budget','Budget'],['journal','Journal']];
const typeOf=s=>s.activityType&&TYPES.includes(s.activityType)?s.activityType:KIND_TYPE[s.kind]||'Other';

const state={db:null,records:[],meta:null,ui:JSON.parse(sessionStorage.getItem('travelit-trips-ui')||'{}')};
const keepUi=()=>{try{sessionStorage.setItem('travelit-trips-ui',JSON.stringify(state.ui))}catch{}};
const of=type=>state.records.filter(r=>r.type===type).map(r=>r.data);
const rowOf=(type,id)=>state.records.find(r=>r.key===`${type}:${id}`);
const trips=()=>of('trip').sort((a,b)=>a.startDate.localeCompare(b.startDate));
const tripById=id=>of('trip').find(t=>t.id===id);
const stopsOf=t=>of('stop').filter(s=>s.tripId===t.id).sort((a,b)=>a.date.localeCompare(b.date)||(mins(a.time)??9999)-(mins(b.time)??9999)||a.sortOrder-b.sortOrder);
const placeById=id=>of('place').find(p=>p.id===id);
const hasPin=p=>p&&p.lat!==null&&p.lng!==null&&validCoords(p.lat,p.lng);
const packingOf=t=>of('packing').filter(p=>p.tripId===t.id);
const expensesOf=t=>of('expense').filter(e=>e.tripId===t.id).sort((a,b)=>(a.date||'').localeCompare(b.date||''));
const daysOf=t=>datesBetween(t.startDate,t.endDate);
const navUrl=(s,p)=>p?.navigationUrl||(hasPin(p)?`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`:p?.name?`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name)}`:'');
const wazeUrl=p=>hasPin(p)?`https://waze.com/ul?ll=${p.lat},${p.lng}&navigate=yes`:'';

function toast(message,error=false){const t=$('#toast');t.textContent=message;t.classList.toggle('err',error);t.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(()=>t.classList.remove('on'),error?4200:2000)}
async function load(){const data=await allData(state.db);state.records=data.records;state.meta=await getWorkspaceMetadata(state.db);state.atlases=await listAtlasRegions(state.db).catch(()=>[]);state.outbox=(await outAll()).sort((a,b)=>a.createdAt-b.createdAt)}
// KeepIt (the host page) syncs the workspace to OneDrive; tell it right after each local change.
const notifyHost=name=>{try{if(parent!==window)parent.document.dispatchEvent(new parent.Event(name))}catch{}};

/* ---------- Guarded writes ---------- */
async function put(type,data){
  const key=`${type}:${data.id}`,row=rowOf(type,data.id);
  await guardedSaveRecord(state.db,type,data,{expectedEpoch:state.meta.epoch,expectedWorkspaceRevision:null,expectedRevisionByKey:{[key]:revisionFor(row)},expectedPresenceByKey:{[key]:!!row}});
}
async function remove(type,id){
  const key=`${type}:${id}`,row=rowOf(type,id);if(!row)return;
  await guardedDeleteRecord(state.db,type,id,{expectedEpoch:state.meta.epoch,expectedWorkspaceRevision:null,expectedRevisionByKey:{[key]:revisionFor(row)},expectedPresenceByKey:{[key]:true}});
}
async function commit(work,message){
  try{await work();await load();render();notifyHost('travelit-workspace-change');if(message)toast(message);return true}
  catch(error){await load().catch(()=>{});render();toast(error?.message||'That change could not be saved.',true);return false}
}
const saveTrip=(t,patch)=>put('trip',normalizeTrip({...t,...patch}));
const saveStop=(t,s)=>put('stop',normalizeStop(s,t));

/* ---------- KeepIt bridge (provided by the KeepIt host when TravelIt opens inside it) ---------- */
const bridge=()=>window.travelItKeepItLinks||null;
const refOf=x=>({scope:x.scope,itemId:x.itemId,kind:x.kind,title:String(x.title||'Untitled').slice(0,256)});
/* ---------- Quick add (made for the phone): a note and photos for a stop in a few taps, online or not ---------- */
function defaultStop(t){const mo=moment(t),l=stopsOf(t),today=l.filter(s=>s.date===mo.date&&s.time);
  return today.find(s=>mins(s.time)<=mo.m&&mo.m<endOf(s))||[...today].reverse().find(s=>mins(s.time)<=mo.m)||today[0]||l.find(s=>s.date>=mo.date)||l[0]}
let quickFiles=[];
function openQuick(t,stopId){
  const l=stopsOf(t);if(!l.length)return toast('Add a stop to the plan first.',true);
  const pick=stopId?l.find(s=>s.id===stopId):defaultStop(t),days=daysOf(t);quickFiles=[];
  document.querySelector('.qc')?.remove();
  document.body.insertAdjacentHTML('beforeend',`<div class="qc" role="dialog" aria-label="Add a note or photo"><form class="qc-card" data-form="quick">
   <header class="row between"><b>Note or photo</b><button type="button" class="btn sm" data-act="quick-close">Cancel</button></header>
   <label class="field">Stop<select name="stop">${days.map((d,i)=>`<optgroup label="Day ${i+1} · ${dayName(d)}">${l.filter(s=>s.date===d).map(s=>`<option value="${esc(s.id)}" ${s.id===pick?.id?'selected':''}>${esc((s.time?s.time+' · ':'')+s.title)}</option>`).join('')}</optgroup>`).join('')}</select></label>
   <textarea name="note" class="qc-note" placeholder="Note: what happened, a tip, a price…" aria-label="Note"></textarea>
   <div class="qc-photos" aria-live="polite"></div>
   <div class="row qc-pick"><label class="btn">Take photo<input type="file" accept="image/*" capture="environment" data-qc="camera" hidden></label><label class="btn">Choose photos<input type="file" accept="image/*" multiple data-qc="library" hidden></label></div>
   <button class="btn primary qc-save" data-act="quick-save">Save</button>
   <p class="small muted qc-status">${navigator.onLine===false?'Offline: saved on this phone and uploaded to KeepIt when you are back online.':'Notes save on this device and sync; photos go to KeepIt.'}</p>
  </form></div>`);
  setTimeout(()=>document.querySelector('.qc-note')?.focus(),60);
}
function quickPreview(){const box=document.querySelector('.qc-photos');if(!box)return;box.innerHTML=quickFiles.map((f,i)=>`<span class="qc-ph"><img src="${f.url}" alt=""><button type="button" class="qc-x" data-act="quick-drop" data-i="${i}" aria-label="Remove photo">×</button></span>`).join('')}
async function saveQuick(t){
  const form=document.querySelector('.qc-card');if(!form)return;const id=form.stop.value,text=form.note.value.trim(),s=of('stop').find(x=>x.id===id);
  if(!s)return toast('Choose a stop.',true);if(!text&&!quickFiles.length)return toast('Write a note or add a photo.',true);
  const btn=form.querySelector('.qc-save');btn.disabled=true;btn.textContent='Saving…';
  try{
    if(text){const stamp=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:t.timezone||'Asia/Manila'}).format(new Date());
      await saveStop(t,{...s,notes:(s.notes?s.notes.replace(/\s+$/,'')+'\n':'')+stamp+' '+text})}
    for(const f of quickFiles)await outPut({id:crypto.randomUUID(),tripId:t.id,stopId:id,name:f.file.name,bytes:f.bytes,blob:f.blob,type:f.file.type,createdAt:Date.now()});
    quickFiles.forEach(f=>URL.revokeObjectURL(f.url));const n=quickFiles.length;quickFiles=[];
    await load();notifyHost('travelit-workspace-change');document.querySelector('.qc')?.remove();render();
    toast(`Saved to “${s.title}”${n?` · ${n} photo${n===1?'':'s'} ${navigator.onLine===false||!bridge()?.addFile?'waiting to upload':'uploading'}`:''}`);
    flushOutbox();
  }catch(e){btn.disabled=false;btn.textContent='Save';toast(e.message,true)}
}
function updateFab(){const r=route();let fab=$('#fab');
  if(!fab){document.body.insertAdjacentHTML('beforeend','<button id="fab" class="fab" data-act="quick-add" aria-label="Quick add a note or photo"><span aria-hidden="true">+</span><i class="fab-n" hidden></i></button>');fab=$('#fab')}
  fab.hidden=!r.trip||r.tab==='map'&&!!state.ui.mapFull;const n=(state.outbox||[]).filter(x=>x.tripId===r.trip?.id).length,b=fab.querySelector('.fab-n');
  b.hidden=!n;b.textContent=n;fab.title=n?`${n} photo${n===1?'':'s'} waiting to upload`:'Quick add'}
/** A picked file's bytes, with fallbacks for browsers whose Blob reading differs. */
async function readBytes(f){
  try{return await f.arrayBuffer()}catch{}
  try{return await new Response(f).arrayBuffer()}catch{}
  return new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>no(r.error||Error('unreadable'));r.readAsArrayBuffer(f)});
}
document.addEventListener('change',async e=>{const k=e.target.dataset?.qc;if(!k)return;const input=e.target,files=[...(input.files||[])];
  // Read each photo right away: Safari can let go of a picked file once the picker is reset.
  for(const f of files)if(/^image\//.test(f.type)||/\.(jpe?g|png|heic|heif|webp)$/i.test(f.name)){
    try{const bytes=await readBytes(f),blob=new Blob([bytes],{type:f.type||'image/jpeg'});quickFiles.push({file:{name:f.name||'Photo.jpg',type:blob.type},bytes,blob,url:URL.createObjectURL(blob)})}
    catch(err){console.warn('TravelIt could not read a picked photo:',err?.name,err?.message);toast('That photo could not be read. Try choosing it again.',true)}}
  input.value='';quickPreview()});

/* ---------- Quick add outbox: photos taken on the phone wait here (also offline) until KeepIt can store them ---------- */
const outDb=new Promise(ok=>{try{const r=indexedDB.open('travelit-outbox',1);r.onupgradeneeded=()=>r.result.createObjectStore('items',{keyPath:'id'});r.onsuccess=()=>ok(r.result);r.onerror=()=>ok(null)}catch{ok(null)}});
const outTx=async(mode,fn)=>{const db=await outDb;if(!db)throw Error('This browser cannot keep photos offline.');return new Promise((ok,no)=>{const tx=db.transaction('items',mode),st=tx.objectStore('items');let out;Promise.resolve(fn(st)).then(v=>out=v);tx.oncomplete=()=>ok(out);tx.onerror=tx.onabort=()=>no(tx.error||Error('Could not save on this device.'))})};
const outAll=()=>outTx('readonly',st=>new Promise(ok=>{const r=st.getAll();r.onsuccess=()=>ok(r.result||[])})).then(list=>list.map(x=>({...x,blob:x.blob||new Blob([x.bytes],{type:x.type||'image/jpeg'})}))).catch(()=>[]);
const outPut=async item=>{const {blob,...rest}=item;const bytes=item.bytes||await readBytes(blob);return outTx('readwrite',st=>{st.put({...rest,bytes,type:item.type||blob?.type||'image/jpeg'})})};
const outDel=id=>outTx('readwrite',st=>{st.delete(id)});
const outUrls=new Map();
const pendingFor=id=>(state.outbox||[]).filter(x=>x.stopId===id).map(x=>{if(!outUrls.has(x.id))outUrls.set(x.id,URL.createObjectURL(x.blob));return{...x,url:outUrls.get(x.id)}});
const pendingImg=(x,cls)=>`<img class="${cls} pending" src="${x.url}" alt="${esc(x.name)} (waiting to upload)" title="Saved on this device · uploads to KeepIt when online">`;
let flushing=false;
/** Uploads waiting photos to KeepIt and links each to its stop; anything that fails stays for the next try. */
async function flushOutbox(){
  if(flushing||!state.outbox?.length||navigator.onLine===false||!bridge()?.addFile)return;flushing=true;let done=0;
  try{for(const x of [...state.outbox]){
      try{const ref=refOf(await bridge().addFile(new File([x.blob],x.name,{type:x.blob.type||'image/jpeg',lastModified:x.createdAt}),{title:x.name}));
        const s=of('stop').find(y=>y.id===x.stopId),t=s&&tripById(s.tripId);
        if(s&&t){await saveStop(t,{...s,keepItDocuments:[...(s.keepItDocuments||[]),ref]});await load()}
        await outDel(x.id);state.outbox=state.outbox.filter(y=>y.id!==x.id);if(outUrls.has(x.id)){URL.revokeObjectURL(outUrls.get(x.id));outUrls.delete(x.id)}done++}
      catch(e){x.error=e.message;await outPut(x).catch(()=>{});break}}}
  finally{flushing=false;if(done){notifyHost('travelit-workspace-change');render();toast(`${done} photo${done===1?'':'s'} uploaded to KeepIt`)}updateFab()}
}

const thumbDb=new Promise(ok=>{try{const r=indexedDB.open('travelit-thumbs',1);r.onupgradeneeded=()=>r.result.createObjectStore('thumbs');r.onsuccess=()=>ok(r.result);r.onerror=()=>ok(null)}catch{ok(null)}});
const thumbUrls=new Map();
async function thumbGet(id){const db=await thumbDb;if(!db)return undefined;return new Promise(ok=>{const q=db.transaction('thumbs').objectStore('thumbs').get(id);q.onsuccess=()=>ok(q.result);q.onerror=()=>ok(undefined)})}
async function thumbPut(id,v){const db=await thumbDb;if(!db)return;try{db.transaction('thumbs','readwrite').objectStore('thumbs').put(v,id)}catch{}}
/** Object URL for an attached image, from this device's cache first, then KeepIt. */
async function thumbUrl(ref,size=320){
  const key=size>320?`${ref.itemId}@${size}`:ref.itemId;
  if(thumbUrls.has(key))return thumbUrls.get(key);
  let v=await thumbGet(key);
  if(v===undefined&&bridge()?.thumbnail){
    try{const got=await bridge().thumbnail(ref,size);
      // KeepIt's Blob belongs to the host page; copy it into this page before storing or showing it.
      v=got&&typeof got.arrayBuffer==='function'?new Blob([await got.arrayBuffer()],{type:got.type||'image/jpeg'}):'none'}catch{v=undefined}
    if(v!==undefined)await thumbPut(key,v)}
  const url=v&&typeof v.arrayBuffer==='function'?URL.createObjectURL(v):null;thumbUrls.set(key,url);return url;
}
function hydrateThumbs(root=document){
  for(const el of root.querySelectorAll('[data-thumb]:not([data-done])')){el.dataset.done='1';const ref=JSON.parse(el.dataset.thumb);
    thumbUrl(ref,Number(el.dataset.size)||320).then(url=>{if(!url){el.closest('.cover')?.classList.add('no-image');return}if(el.tagName==='IMG'){el.src=url;el.hidden=false}else{const img=document.createElement('img');img.className=el.className;img.alt=ref.title;img.src=url;el.replaceWith(img)}})}
  hydrateNotes(root);
  for(const el of root.querySelectorAll('.story-input'))if(el.value){el.style.height='auto';el.style.height=el.scrollHeight+'px'}
}
/** Story text of a linked KeepIt note: device cache first, refreshed from KeepIt when online. */
const noteCache=new Map();
async function noteBlocks(ref){
  const key='note:'+ref.itemId;let cached=noteCache.get(key)??await thumbGet(key);
  if(bridge()?.readNote&&navigator.onLine!==false&&!noteCache.has(key)){
    try{const n=await bridge().readNote(ref);cached={blocks:n.blocks,title:n.title};await thumbPut(key,cached)}catch{}}
  noteCache.set(key,cached||null);return cached||null;
}
function hydrateNotes(root=document){
  for(const el of root.querySelectorAll('[data-note]:not([data-done])')){el.dataset.done='1';const ref=JSON.parse(el.dataset.note);
    noteBlocks(ref).then(n=>{if(!n?.blocks?.length){el.innerHTML=el.dataset.empty??'<p class="muted">Open the note in KeepIt to write the story.</p>';return}
      let list=false;el.innerHTML=n.blocks.map(b=>{const open=b.type==='item'&&!list?'<ul>':'',close=b.type!=='item'&&list?'</ul>':'';list=b.type==='item';
        return close+open+(b.type==='heading'?`<h3>${esc(b.text)}</h3>`:b.type==='item'?`<li>${esc(b.text)}</li>`:`<p>${esc(b.text).replace(/\n/g,'<br>')}</p>`)}).join('')+(list?'</ul>':'')})}
}
const thumbHtml=(ref,cls='thumb')=>`<span class="${cls}" data-thumb="${esc(JSON.stringify(ref))}" title="${esc(ref.title)}">${ref.kind==='note'?(/sketch/i.test(ref.title)?'Sketch':'Note'):esc(ref.title.split('.').pop().slice(0,5))}</span>`;
async function openRef(ref){if(!bridge())return toast('Open TravelIt from KeepIt to open linked items.',true);try{await bridge().open(ref)}catch(e){toast(e.message,true)}}

/* ---------- Routing ---------- */
function route(){const [, id, tab]=(location.hash.match(/^#trip\/([^/]+)\/?([a-z]*)/)||[]);return id?{trip:tripById(decodeURIComponent(id)),tab:TABS.some(t=>t[0]===tab)?tab:'today'}:{trip:null,tab:'trips'}}
const link=(t,tab)=>`#trip/${encodeURIComponent(t.id)}/${tab}`;
let mapDispose=null;
function render(){
  if(mapDispose){mapDispose();mapDispose=null}
  if(route().tab!=='map'&&state.ui.mapFull){state.ui.mapFull=false;document.body.classList.remove('map-open')}
  const r=route();const view=$('#view'),tabs=$('#tabs');
  if(!r.trip){tabs.hidden=true;$('#crumb').textContent='';view.innerHTML=viewTrips();hydrateThumbs();return}
  tabs.hidden=false;$('#crumb').textContent='· '+r.trip.title;
  tabs.firstElementChild.innerHTML=`<a href="#trips" class="all-trips">‹ All trips</a>`+TABS.map(([id,l])=>`<a href="${link(r.trip,id)}" ${id===r.tab?'aria-current="page"':''}>${l}</a>`).join('')+`<a href="#" data-act="edit-trip" style="margin-left:auto">Trip details</a>`;
  view.innerHTML=({today:viewToday,plan:viewPlan,map:viewMap,bookings:viewBookings,packing:viewPacking,budget:viewBudget,journal:viewJournal})[r.tab](r.trip);
  if(r.tab==='map'){mountMap(r.trip);document.body.classList.toggle('map-open',!!state.ui.mapFull)}
  document.body.classList.toggle('dock-open',r.tab==='plan'&&planMode()==='canvas'&&!!view.querySelector('.dock'));document.documentElement.classList.toggle('snap-days',r.tab==='plan'&&planMode()==='canvas');document.body.classList.toggle('full-plan',r.tab==='plan'&&planMode()==='canvas');
  hydrateThumbs();document.documentElement.style.setProperty('--tabs-h',(tabs.hidden?0:tabs.getBoundingClientRect().height)+'px');
  updateFab();
  if(r.tab==='plan'){mountCanvas();watchDays();if(planMode()==='canvas'&&!state.ui.scrollTo)scrollTo(0,0)}else{canvasObserver?.disconnect();canvasObserver=null}
  for(const n of view.querySelectorAll('.ed-notes')){n.style.height='auto';n.style.height=n.scrollHeight+'px'}
  if(state.ui.scrollTo&&r.tab==='plan'){const n=document.getElementById('stop-'+state.ui.scrollTo);state.ui.scrollTo=null;n?.scrollIntoView({block:'center'})}
}

/* ---------- My trips ---------- */
function moment(t){
  if(state.ui.sim?.trip===t.id)return{date:state.ui.sim.date,m:mins(state.ui.sim.time),sim:true};
  const n=new Date(),date=tripDateAt(n,t.timezone||'Asia/Manila');
  const hm=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:t.timezone||'Asia/Manila'}).format(n);
  return{date,m:mins(hm),sim:false};
}
function countdown(t){const m=moment(t),first=stopsOf(t)[0],start=new Date(`${t.startDate}T${first?.time||'00:00'}:00+08:00`),ms=start-Date.now();
  if(m.date>t.endDate)return'Trip complete';if(m.date>=t.startDate)return'On the road';const h=Math.round(ms/36e5);return h<48?`Leaves in ${h} h`:`Leaves in ${Math.ceil(h/24)} days`}
function viewTrips(){
  const all=trips(),today=tripDateAt(new Date(),'Asia/Manila');
  const next=all.find(t=>t.endDate>=today),upcoming=all.filter(t=>t.endDate>=today&&t!==next),past=all.filter(t=>t.endDate<today).reverse();
  const actions=`<div class="row"><button class="btn teal" data-act="new-trip">New trip</button><button class="btn" data-act="import-xlsx">Import spreadsheet</button><button class="btn" data-act="offline" title="Keep TravelIt opening without signal">Save for offline</button></div>`;
  let hero='';
  if(next){const st=stopsOf(next),pk=packingOf(next),planned=expensesOf(next).reduce((s,e)=>s+(e.plannedPhp||0),0);
    hero=`<a class="stub" href="${link(next,'today')}"><div class="info"><span class="tag" style="align-self:flex-start;background:var(--coral);color:#fff">Next trip</span>
    <div><h2 style="font-size:clamp(26px,4vw,38px)">${esc(next.title)}</h2>${next.subtitle?`<p style="margin:6px 0 0;opacity:.85">${esc(next.subtitle)}</p>`:''}</div>
    <div class="count">${countdown(next)}</div><p style="margin:0;opacity:.9">${dayName(next.startDate)} – ${dayName(next.endDate)}${next.departFrom?' · from '+esc(next.departFrom):''}</p>
    <div class="stats"><div><b>${st.length}</b><span>stops</span></div><div><b>${new Set(st.map(s=>s.placeId).filter(Boolean)).size}</b><span>places</span></div><div><b>${pk.filter(p=>p.packed).length}/${pk.length}</b><span>packed</span></div><div><b>${peso(planned)}</b><span>budget</span></div></div>
    <span class="btn primary" style="align-self:flex-start">Open trip</span></div><div class="route"><ol class="days-mini">${daysOf(next).map((d,i)=>{const l=st.filter(x=>x.date===d),names=[...new Set(l.map(x=>placeById(x.placeId)?.name.split(' — ')[0]).filter(Boolean))];
      return `<li><b>Day ${i+1} · ${dayName(d)}</b><span>${names.length?esc(names.length>1?names[0]+' → '+names.at(-1):names[0]):'No places yet'}</span><small>${l.length} stop${l.length===1?'':'s'}${l[0]?.time?` · from ${esc(l[0].time)}`:''}</small></li>`}).join('')}</ol></div></a>`}
  const card=t=>`<a class="trip-card" href="${link(t,'plan')}"><b style="font-size:18px">${esc(t.title)}</b><span class="muted small">${dayName(t.startDate)} – ${dayName(t.endDate)} · ${stopsOf(t).length} stops</span></a>`;
  return `<div class="row between" style="margin-bottom:16px"><h1>My trips</h1>${actions}</div>
  ${hero||`<div class="empty"><p style="font-size:18px;margin-top:0">No trips yet.</p><p>Create a trip, or import an itinerary spreadsheet (Activity, places, packing, costs and bookings sheets are all read).</p>${actions}</div>`}
  ${upcoming.length?`<div class="section-head"><h2>Also planned</h2></div><div class="cards">${upcoming.map(card).join('')}</div>`:''}
  <div class="section-head"><h2>Ideas</h2></div>${ideasHtml()}
  ${past.length?`<div class="section-head"><h2>Past trips</h2></div><div class="cards">${past.map(card).join('')}</div>`:''}`;
}
function ideasHtml(){
  const used=new Set(of('stop').map(s=>s.placeId)),ideas=of('place').filter(p=>!used.has(p.id));
  return ideas.length?`<div class="cards">${ideas.slice(0,12).map(p=>`<button class="trip-card" style="text-align:left;cursor:pointer" data-act="edit-place" data-id="${esc(p.id)}"><b>${esc(p.name)}</b><span class="muted small">${esc(p.stage||'Idea')}${hasPin(p)?' · pinned':''}</span></button>`).join('')}</div>`
   :`<div class="empty">Places saved for someday land here. <button class="btn sm" data-act="edit-place">Save a place</button></div>`;
}
function drawStubRoute(){const el=$('#stub-route');if(!el)return;const t=tripById(el.dataset.trip);el.innerHTML=routeSvg(t,el.clientWidth||400,el.clientHeight||260)}
function routeSvg(t,w,h){
  const st=stopsOf(t),pins=[...new Map(st.map(s=>placeById(s.placeId)).filter(hasPin).map(p=>[p.id,p])).values()];
  if(pins.length<2)return `<svg viewBox="0 0 ${w} ${h}"><text x="${w/2}" y="${h/2}" fill="#ffffffa0" text-anchor="middle" font-size="14">Pins appear here once places have coordinates</text></svg>`;
  const pad=30,c=Math.cos(pins[0].lat*Math.PI/180),la=pins.map(p=>p.lat),lo=pins.map(p=>p.lng),[a0,a1,o0,o1]=[Math.min(...la),Math.max(...la),Math.min(...lo),Math.max(...lo)];
  const k=Math.min((w-2*pad)/((o1-o0)*c||1),(h-2*pad)/((a1-a0)||1)),cx=(w-(o1-o0)*c*k)/2,cy=(h-(a1-a0)*k)/2,xy=p=>[cx+(p.lng-o0)*c*k,h-cy-(p.lat-a0)*k];
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="100%" role="img" aria-label="Where the trip goes">${pins.map((p,i)=>{const[x,y]=xy(p);return`<circle cx="${x}" cy="${y}" r="11" fill="#fff" stroke="#0a434d" stroke-width="2"/><text x="${x}" y="${y+4}" text-anchor="middle" font-size="11" font-weight="700" fill="#0a434d">${i+1}</text>`}).join('')}</svg>`;
}

/* ---------- Stop rows (shared by Today and Plan) ---------- */
function stopRow(t,s,{now=false}={}){
  const p=placeById(s.placeId),nav=navUrl(s,p),wz=wazeUrl(p),ty=typeOf(s),docs=s.keepItDocuments||[];
  return `<li class="stop${s.done?' done':''}${now?' now':''}"><div class="time">${esc(s.time||'—')}<small>${fmtDur(s.durationMinutes)}</small></div>
  <div class="what" data-act="edit-stop" data-id="${esc(s.id)}" role="button" tabindex="0" aria-label="Edit ${esc(s.title)}"><span class="title">${esc(s.title)}</span>
   <span class="meta"><span class="dot" style="background:${TYPE_COLOR[ty]}"></span>${esc(TYPE_LABEL[ty])}${p?' · '+esc(p.name):''}${s.priority?` <span class="tag ${/option|weather/i.test(s.priority)?'opt':''}">${esc(s.priority)}</span>`:''}</span>
   ${s.notes?`<span class="notes">${esc(s.notes)}</span>`:''}${pendingFor(s.id).length?`<span class="thumbs">${pendingFor(s.id).slice(0,4).map(x=>pendingImg(x,'thumb')).join('')}</span>`:''}${docs.length?`<span class="thumbs">${docs.slice(0,4).map(d=>thumbHtml(d)).join('')}${docs.length>4?`<span class="thumb">+${docs.length-4}</span>`:''}</span>`:''}</div>
  <div class="go row"><button class="btn sm" data-act="quick-add" data-id="${esc(s.id)}" aria-label="Add a note or photo to ${esc(s.title)}">+ Note / photo</button><button class="btn sm" data-act="toggle-done" data-id="${esc(s.id)}" aria-pressed="${!!s.done}">${s.done?'Done ✓':'Done'}</button>${nav?`<a class="btn sm" href="${esc(nav)}" target="_blank" rel="noopener">Maps</a>`:''}${wz?`<a class="btn sm" href="${esc(wz)}" target="_blank" rel="noopener">Waze</a>`:''}</div></li>`;
}

/* ---------- Today ---------- */
function viewToday(t){
  const mo=moment(t),days=daysOf(t);let day=mo.date,mode='during';
  if(mo.date<t.startDate){day=t.startDate;mode='before'}else if(mo.date>t.endDate){day=t.endDate;mode='after'}
  const list=stopsOf(t).filter(s=>s.date===day),dayIdx=days.indexOf(day)+1;
  let cur=null,next=null;
  if(mode==='during'){cur=list.find(s=>s.time&&mins(s.time)<=mo.m&&mo.m<mins(s.time)+(s.durationMinutes||0));next=list.find(s=>s.time&&mins(s.time)>mo.m&&!s.done)}
  else if(mode==='before')next=list[0];
  const ex=expensesOf(t),planned=ex.reduce((s,e)=>s+(e.plannedPhp||0),0),spent=spentOf(t),pk=packingOf(t),left=pk.filter(p=>!p.packed).length;
  const sim=`<div class="row" style="margin-bottom:12px"><span class="small muted">See any moment:</span><select id="sim-day" class="inline-num" style="width:auto" aria-label="Day">${days.map((d,i)=>`<option value="${d}" ${(state.ui.sim?.trip===t.id?state.ui.sim.date:day)===d?'selected':''}>Day ${i+1} · ${dayName(d)}</option>`).join('')}</select><input id="sim-time" class="inline-num" style="width:auto" type="time" value="${esc(state.ui.sim?.trip===t.id?state.ui.sim.time:'10:00')}" aria-label="Time"><button class="btn sm" data-act="sim">Show</button>${mo.sim?`<button class="btn sm teal" data-act="sim-live">Back to live</button>`:''}</div>`;
  let hero;
  if(mode==='before'&&next)hero=`<section class="now-card"><span>${countdown(t)} · Day 1, ${longDay(day)}</span><div><div class="big">${esc(next.time||'')}</div><h2 style="margin-top:8px;font-size:clamp(22px,3vw,30px)">${esc(next.title)}</h2></div>
    <div class="row"><a class="btn primary" href="${link(t,'packing')}">${left?`${left} to pack`:'All packed'}</a><a class="btn" href="${link(t,'plan')}">Full plan</a></div></section>`;
  else if(mode==='after')hero=`<section class="now-card"><span>Trip complete</span><div class="big">${peso(spent)}</div><p style="margin:0">spent of ${peso(planned)} planned</p><div class="row"><a class="btn primary" href="${link(t,'journal')}">Write the journal</a><a class="btn" href="${link(t,'budget')}">Spending</a></div></section>`;
  else{const show=next||cur,p=show&&placeById(show.placeId),nav=show&&navUrl(show,p),wz=wazeUrl(p);
    hero=`<section class="now-card"><span>Day ${dayIdx} · ${longDay(day)}${mo.sim?' · preview':''}</span>${cur?`<span class="small">Now: <b>${esc(cur.title)}</b> until ${hhmm(mins(cur.time)+(cur.durationMinutes||0))}</span>`:''}
    ${show?`<div><span style="opacity:.8">${next?'Up next':'Now'}</span><div class="big">${esc(show.time||'')}</div><h2 style="margin-top:8px;font-size:clamp(22px,3vw,30px)">${esc(show.title)}</h2>${p?`<p style="margin:6px 0 0;opacity:.85">${esc(p.name)}${hasPin(p)?'':' · no exact pin'}</p>`:''}</div>
    <div class="row">${nav?`<a class="btn primary" href="${esc(nav)}" target="_blank" rel="noopener">Directions</a>`:''}${wz?`<a class="btn" href="${esc(wz)}" target="_blank" rel="noopener">Waze</a>`:''}<button class="btn" data-act="toggle-done" data-id="${esc(show.id)}">Mark done</button><button class="btn" data-act="edit-stop" data-id="${esc(show.id)}">Edit</button></div>`:`<h2>Nothing else planned today</h2>`}</section>`}
  const before=mode==='before'?`<section class="card" style="margin-top:14px"><div class="row between"><h3>Before you go</h3><a class="small" href="${link(t,'packing')}">Packing list</a></div>
    <p class="small muted" style="margin:6px 0 0">${pk.length-left} of ${pk.length} packed${(t.bookings||[]).some(b=>!b.confirmation)?' · a booking has no confirmation reference yet':''}${ex.some(e=>e.amountPending)?' · some costs have no amount yet':''}</p></section>`:'';
  const groups=[...new Set([...ex.map(e=>e.group||e.category),'Meals','Snacks','Fuel','Parking','Shopping'])];
  const quick=`<section class="card" style="margin-top:14px"><h3>Quick add</h3><form class="row" data-form="spend" style="margin-top:10px;align-items:flex-end">
   <label class="field">Spent (₱)<input name="amt" type="number" inputmode="decimal" min="0" step="1" required style="width:8em"></label>
   <label class="field">On<select name="group">${groups.map(g=>`<option>${esc(g)}</option>`).join('')}</select></label>
   <label class="field" style="flex:1">Note<input name="note" placeholder="e.g. halo-halo, parking"></label><button class="btn teal">Add spend</button></form>
   <form class="row" data-form="journal-line" data-day="${day}" style="margin-top:12px;align-items:flex-end"><label class="field" style="flex:1">Journal · ${dayName(day)}<input name="line" placeholder="What happened?"></label><button class="btn">Add</button><button type="button" class="btn" data-act="journal-photo" data-day="${day}">Add photo</button></form></section>`;
  const late=mode==='during'&&(cur||next)?lateHtml(t,day,(cur||next).id):'';
  // The trip's own notes (open decisions, contacts, sources): always at hand, edited in Trip details.
  const notes=t.notes?`<details class="card trip-notes" style="margin-top:14px"${mode==='before'?' open':''}><summary><b>Trip notes</b> <span class="small muted">· edit in Trip details</span></summary><div class="small" style="white-space:pre-wrap;margin-top:8px">${esc(t.notes)}</div></details>`:'';
  return `${sim}${hero}${late}${before}${notes}${quick}<div class="section-head"><h2>Day ${dayIdx} · ${list.length} stops</h2><button class="btn sm" data-act="new-stop" data-day="${day}">Add stop</button></div><ul class="stops">${list.map(s=>stopRow(t,s,{now:s===cur})).join('')||'<li class="stop"><span></span><span class="muted">No stops on this day.</span></li>'}</ul>`;
}

/* ---------- Running late: shift the rest of a day ---------- */
function lateHtml(t,day,fromId,plan=false){
  const undo=state.ui.lastShift?.trip===t.id&&state.ui.lastShift.day===day;
  return `<section class="card late" style="margin-top:14px"><div class="row between"><b>${plan?'Shift this day from the first stop not done':'Running late?'}</b>${undo?`<button class="btn sm" data-act="late-undo">Undo shift</button>`:''}</div>
  <div class="row" style="margin-top:8px"><span class="small muted">Move the rest of the day</span>${[15,30,60].map(m=>`<button class="btn sm teal" data-act="late" data-day="${day}" data-from="${esc(fromId)}" data-min="${m}">+${m} min</button>`).join('')}<button class="btn sm" data-act="late" data-day="${day}" data-from="${esc(fromId)}" data-min="-15">−15 min</button></div></section>`;
}
/** Moves every not-done stop of the day, from the given stop onward, by the given minutes. */
async function shiftDay(t,day,fromId,delta){
  const list=stopsOf(t).filter(s=>s.date===day&&s.time),start=list.findIndex(s=>s.id===fromId);
  const moving=list.slice(Math.max(0,start)).filter(s=>!s.done);
  if(!moving.length)return toast('Nothing left to move today.');
  const late=moving.find(s=>mins(s.time)+delta>23*60+55||mins(s.time)+delta<0);
  if(late)return toast(`“${late.title}” would move past midnight. Shift by less, or move it to another day.`,true);
  const before=moving.map(s=>({id:s.id,time:s.time}));
  const ok=await commit(async()=>{for(const s of moving)await saveStop(t,{...s,time:hhmm(mins(s.time)+delta)})},`${moving.length} stop${moving.length===1?'':'s'} moved ${delta>0?'later':'earlier'} by ${Math.abs(delta)} min`);
  if(ok){state.ui.lastShift={trip:t.id,day,before};keepUi();render()}
}
async function undoShift(t){
  const last=state.ui.lastShift;if(!last||last.trip!==t.id)return;
  await commit(async()=>{for(const b of last.before){const s=of('stop').find(x=>x.id===b.id);if(s)await saveStop(t,{...s,time:b.time,...(b.date?{date:b.date}:{}),...(b.durationMinutes!==undefined?{durationMinutes:b.durationMinutes}:{})})}},'Times restored');
  state.ui.lastShift=null;keepUi();render();
}

/* ---------- Plan: each day is a page section that fits the screen; cards edit in place ---------- */
const endOf=s=>mins(s.time)+(s.durationMinutes||0);
/** Day facts for a card: gap before it, or overlap with the previous stop. */
function dayFlow(list){
  const out=new Map();let prev=null;
  for(const s of list.filter(x=>x.time)){
    if(prev){const gap=mins(s.time)-endOf(prev);out.set(s.id,gap<0?{overlap:-gap,with:prev}:gap>=15?{free:gap}:{})}
    if(!prev||endOf(s)>endOf(prev))prev=s;
  }
  return out;
}
const wideScreen=()=>innerWidth>=760;
const planMode=()=>{const v=state.ui.planView||'canvas';return v==='canvas'&&!wideScreen()?'board':v};
function viewPlan(t){
  const mode=planMode(),list=mode==='list',days=daysOf(t),st=stopsOf(t);
  const toggle=`<div class="row" role="group" aria-label="View">${wideScreen()?`<button class="chip" data-act="plan-view" data-v="canvas" aria-pressed="${mode==='canvas'}">Timeline</button>`:''}<button class="chip" data-act="plan-view" data-v="board" aria-pressed="${mode==='board'}">Cards</button><button class="chip" data-act="plan-view" data-v="list" aria-pressed="${list}">List</button></div>`;
  if(mode==='canvas')return `<h1 class="sr-only">Plan</h1><div class="canvas-bar"><nav class="day-jump" aria-label="Days">${days.map((d,i)=>`<a href="#" data-act="jump-day" data-day="${d}">Day ${i+1} · ${dayName(d).split(',')[0]}</a>`).join('')}</nav><div class="cb-info" id="cb-info"></div>${toggle}</div>`+canvasHtml(t)+dockHtml(t);
  const head=`<div class="row between plan-head"><h1>Plan</h1><div class="row">${toggle}</div></div>
  <div class="row small muted">${TYPES.filter(x=>st.some(s=>typeOf(s)===x)).map(x=>`<span class="row" style="gap:5px"><span class="dot" style="background:${TYPE_COLOR[x]}"></span>${TYPE_LABEL[x]}</span>`).join('')}</div>
  <nav class="day-jump" aria-label="Days">${days.map((d,i)=>`<a href="#" data-act="jump-day" data-day="${d}">Day ${i+1} · ${dayName(d).split(',')[0]}</a>`).join('')}</nav>`;
  if(!list)return head+boardHtml(t);
  return head+days.map((d,i)=>{const l=st.filter(s=>s.date===d);
    return `<div class="section-head" id="day-${d}"><h2>Day ${i+1} · ${longDay(d)}</h2>${dayTools(t,d,l)}</div>${state.ui.lateOpen===d?lateHtml(t,d,l.find(s=>!s.done&&s.time)?.id,true):''}
    <ul class="stops">${l.map(s=>stopRow(t,s)).join('')}<li class="add-row"><button class="btn sm" data-act="new-stop" data-day="${d}">Add stop to day ${i+1}</button></li></ul>`}).join('');
}
function dayTools(t,d,l){
  const first=l.find(s=>!s.done&&s.time),undo=state.ui.lastShift?.trip===t.id&&state.ui.lastShift.day===d;
  return `<span class="row"><span class="muted small nowrap">${l.filter(s=>s.time).length?`${l.find(s=>s.time).time}–${hhmm(Math.max(...l.filter(s=>s.time).map(endOf)))}`:''}</span>${undo?`<button class="btn sm" data-act="late-undo">Undo time change</button>`:''}${first?`<button class="btn sm" data-act="late-open" data-day="${d}" data-from="${esc(first.id)}">Shift times</button>`:''}<button class="btn sm" data-act="package" data-day="${d}" title="Save this day as a PDF">PDF</button><button class="btn sm teal" data-act="new-stop" data-day="${d}">Add stop</button></span>`;
}
function boardHtml(t){
  const st=stopsOf(t),timed=st.filter(s=>s.time),days=daysOf(t),mo=moment(t);
  const t0=Math.floor(Math.min(...timed.map(s=>mins(s.time)),8*60)/60)*60,t1=Math.ceil(Math.max(...timed.map(endOf),18*60)/60)*60,pct=m=>((Math.max(t0,Math.min(t1,m))-t0)/(t1-t0)*100).toFixed(3);
  const marks=[];for(let m=t0;m<=t1;m+=120)marks.push(m);
  return days.map((d,i)=>{const l=st.filter(s=>s.date===d),flow=dayFlow(l),done=l.filter(s=>s.done).length;
    const strip=`<div class="strip" aria-hidden="true"><div class="strip-scale">${marks.map(m=>`<span style="left:${pct(m)}%">${hhmm(m)}</span>`).join('')}</div><div class="strip-bar">
      ${l.filter(s=>s.time).map(s=>`<button tabindex="-1" class="seg${s.done?' done':''}${flow.get(s.id)?.overlap?' clash':''}" data-act="jump-stop" data-id="${esc(s.id)}" title="${esc(s.time+' '+s.title)}" style="left:${pct(mins(s.time))}%;width:calc(${(pct(endOf(s)||mins(s.time)+15)-pct(mins(s.time))).toFixed(3)}% - 2px);background:${TYPE_COLOR[typeOf(s)]}"></button>`).join('')}
      ${mo.date===d&&mo.m>=t0&&mo.m<=t1?`<i class="strip-now" style="left:${pct(mo.m)}%"></i>`:''}</div></div>`;
    return `<section class="dayp" id="day-${d}"><header class="dayp-head"><div><span class="kicker">Day ${i+1}${mo.date===d?' · Today':''}</span><h2>${longDay(d)}</h2><span class="small muted">${l.length} stops${done?` · ${done} done`:''}</span></div>${dayTools(t,d,l)}</header>
    ${state.ui.lateOpen===d?lateHtml(t,d,l.find(s=>!s.done&&s.time)?.id,true):''}${strip}
    <div class="cards-flow">${l.map(s=>state.ui.editStop===s.id?editCard(t,s,flow.get(s.id)):stopCard(t,s,flow.get(s.id),mo)).join('')||'<p class="muted">Nothing planned yet.</p>'}</div></section>`}).join('');
}
/* ---------- Timeline: one day per screen; boxes above and below a time line, joined by leader lines ---------- */
const URL_RE=/https?:\/\/[^\s<>"')]+/g;
const noteBullets=text=>String(text||'').replace(URL_RE,'').split(/\n+|;\s+|\.\s+(?=[A-Z0-9])/).map(x=>x.trim().replace(/[.;,:]$/,'')).filter(x=>x.length>1).slice(0,6);
/** Everything attached to a stop, for the spread: photos first, then sketches and notes, then web links. */
function stopMedia(s){
  const docs=s.keepItDocuments||[],p=placeById(s.placeId),web=[...new Set([p?.sourceUrl,...String(s.notes||'').match(URL_RE)||[]].filter(Boolean))].slice(0,4);
  return [...pendingFor(s.id).map(x=>({type:'pending',x})),...docs.filter(d=>d.kind!=='note').map(d=>({type:'img',ref:d})),...docs.filter(d=>d.kind==='note').map(d=>({type:'note',ref:d})),...web.map(u=>({type:'web',url:u}))];
}
function mediaTile(m,big){
  if(m.type==='pending')return `<span class="m-tile m-pending${big?' big':''}">${pendingImg(m.x,'m-img')}<span class="m-wait">Waiting to upload</span></span>`;
  if(m.type==='web'){let u;try{u=new URL(m.url)}catch{return''}const host=u.hostname.replace(/^www\./,'');
    return `<a class="m-tile m-web" href="${esc(m.url)}" target="_blank" rel="noopener" title="${esc(m.url)}"><span class="m-globe" aria-hidden="true">${esc(host[0]?.toUpperCase()||'W')}</span><b>${esc(host)}</b><small>${esc(decodeURIComponent(u.pathname).replace(/^\/$/,'')||'Website')}</small></a>`}
  return `<button class="m-tile m-${m.type}${big?' big':''}" data-act="open-ref" data-ref="${esc(JSON.stringify(m.ref))}" aria-label="Open ${esc(m.ref.title)}">${thumbHtml(m.ref,'m-img')}${m.type==='note'?`<span class="m-cap">${esc(m.ref.title)}</span>`:''}</button>`;
}
function canvasHtml(t){
  const st=stopsOf(t),mo=moment(t);
  return `<div class="spreads" tabindex="0" aria-label="Days, side by side">`+daysOf(t).map((d,i)=>{const l=st.filter(s=>s.date===d),timed=l.filter(s=>s.time),flow=dayFlow(l),done=l.filter(s=>s.done).length;
    let t0=Math.floor(Math.min(...timed.map(s=>mins(s.time)),9*60)/60)*60,t1=Math.ceil(Math.max(...timed.map(s=>endOf(s)||mins(s.time)+15),17*60)/60)*60;if(t1-t0<6*60)t1=Math.min(24*60,t0+6*60);
    return `<section class="spread" id="day-${d}" aria-label="Day ${i+1} · ${longDay(d)}"><h2 class="sr-only">Day ${i+1} · ${longDay(d)}</h2>${l.some(s=>!s.time)?`<p class="small muted anytime">Any time: ${l.filter(s=>!s.time).map(s=>`<a href="#" data-act="edit-stop" data-id="${esc(s.id)}">${esc(s.title)}</a>`).join(', ')}</p>`:''}
    ${state.ui.lateOpen===d?lateHtml(t,d,l.find(s=>!s.done&&s.time)?.id,true):''}
    <div class="dayc-stage" data-t0="${t0}" data-t1="${t1}" data-now="${mo.date===d?mo.m:''}"><svg class="dayc-lines" aria-hidden="true"></svg><div class="dayc-axis"></div>
    ${timed.map(s=>canvasBox(t,s,flow.get(s.id),mo)).join('')||'<p class="muted dayc-empty">Nothing planned yet. Add a stop to start the day.</p>'}</div></section>`}).join('')+'</div>';
}
function canvasBox(t,s,f={},mo){
  const p=placeById(s.placeId),ty=typeOf(s),bul=noteBullets(s.notes),media=stopMedia(s),now=mo.date===s.date&&mins(s.time)<=mo.m&&mo.m<endOf(s);
  // Up to four things show; more become a collection that opens all of them.
  const shown=media.length>4?media.slice(0,3):media,rest=media.length-shown.length;
  return `<div class="unit${s.done?' done':''}${now?' now':''}${f?.overlap?' clash':''}${state.ui.editStop===s.id?' editing':''}${media.length?' has-media m'+Math.min(media.length,4):''}" id="stop-${esc(s.id)}" data-id="${esc(s.id)}" data-start="${mins(s.time)}" data-end="${endOf(s)||mins(s.time)+15}" style="--c:${TYPE_COLOR[ty]}">
   <div class="u-text" data-act="edit-stop" data-id="${esc(s.id)}" role="button" tabindex="0" aria-label="Edit ${esc(s.title)}">
    <span class="u-time"><i class="u-dot"></i>${esc(s.time)}${s.durationMinutes?`–${hhmm(endOf(s))} · ${fmtDur(s.durationMinutes)}`:''}${s.done?' · done':''}${f?.overlap?` · overlaps ${fmtDur(f.overlap)}`:''}</span>
    <b class="u-title">${esc(s.title)}</b>${p?`<span class="u-place">${esc(p.name)}</span>`:''}
    ${bul.length?`<ul class="u-notes">${bul.map(b=>`<li>${esc(b)}</li>`).join('')}</ul>`:''}
   </div>
   ${media.length?`<div class="u-media">${shown.map((m,k)=>mediaTile(m,k===0)).join('')}${rest?`<button class="m-tile m-stack" data-act="gallery" data-id="${esc(s.id)}" aria-label="All ${media.length} items for ${esc(s.title)}">${media.filter(m=>m.type!=='web').slice(3,6).map(m=>m.type==='pending'?pendingImg(m.x,'m-img'):thumbHtml(m.ref,'m-img')).join('')}<span class="m-count">+${rest}</span></button>`:''}</div>`:''}
  </div>`;
}
function galleryHtml(s){
  return `<div class="gallery-view" role="dialog" aria-label="${esc(s.title)}"><header class="row between"><div><span class="kicker">${esc(s.time||'')}</span><h2>${esc(s.title)}</h2></div><button class="btn" data-act="gallery-close">Close</button></header>
   <div class="gv-grid">${stopMedia(s).map(m=>mediaTile(m,false)).join('')}</div></div>`;
}
function dockHtml(t){
  const s=state.ui.editStop&&of('stop').find(x=>x.id===state.ui.editStop&&x.tripId===t.id);if(!s)return'';
  return `<aside class="dock" aria-label="Edit ${esc(s.title)}">${editCard(t,s,dayFlow(stopsOf(t).filter(x=>x.date===s.date)).get(s.id))}</aside>`;
}
/** Places each day's boxes: alternate above/below, in rows that fit the screen, as wide as space allows. */
/** Lays out each day across the whole screen: the time line floats where the day needs it, and each stop's words and pictures settle
    as close to their time as they can without touching anything else. Sizes shrink together only when the day is busy. */
/* Each day reads along a true time line: an hour is the same length everywhere on the day, so a bar's length is its
   duration and gaps between stops show as gaps. Stops sit above and below the line, each as close to its start as its
   neighbours allow, tied to it by a leader line. A day too busy for one line is cut into equal stretches of time, one
   line each, all on the same scale. */
const FIT={gap:16,mark:14,maxPxPerMin:7};
/** Puts one line's boxes on two sides: each box wants its left edge just before its start; boxes on a side never touch.
    Returns null when the boxes cannot fit across `room`. */
function placeLine(items,room){
  const sides=[[],[]],right=[-Infinity,-Infinity],tall=[0,0];
  // each box takes the side where it lands nearest its time, leaning towards the side already as tall as it, so the day stays short
  for(const it of items){const want=Math.max(0,Math.min(room-it.w,it.x-FIT.mark));
    const at=[0,1].map(sd=>Math.max(want,right[sd]+FIT.gap)),cost=[0,1].map(sd=>at[sd]-want+.8*Math.max(0,it.h-tall[sd])),side=cost[0]<cost[1]||(cost[0]===cost[1]&&sides[0].length<=sides[1].length)?0:1;
    it.side=side;it.left=at[side];it.want=want;right[side]=it.left+it.w;tall[side]=Math.max(tall[side],it.h);sides[side].push(it)}
  // Anything pushed past the end slides back, keeping its order and gaps.
  for(const list of sides){let limit=room;for(let k=list.length-1;k>=0;k--){const it=list[k];if(it.left+it.w>limit)it.left=limit-it.w;limit=it.left-FIT.gap}
    if(list.length&&list[0].left<-0.5)return null}
  return {drift:Math.max(0,...items.map(it=>Math.abs(it.left-it.want))),up:Math.max(0,...sides[0].map(it=>it.h)),dn:Math.max(0,...sides[1].map(it=>it.h))};
}
/** Splits the day's stops (in time order) into at most n lines, each a run of consecutive stops, keeping the longest
    line as short in time as possible; every line then shares one scale, so an hour is the same length on each. */
function timeLines(items,t0,t1,n,room){
  const spanOf=(a,b)=>Math.max(...items.slice(a,b).map(it=>it.end))-items[a].start;
  const groups=S=>{const g=[];let a=0;for(let b=1;b<=items.length;b++)if(b===items.length||spanOf(a,b+1)>S){g.push([a,b]);a=b}return g};
  let lo=15,hi=Math.max(15,t1-t0);
  for(let k=0;k<30;k++){const mid=(lo+hi)/2;if(groups(mid).length<=n)hi=mid;else lo=mid}
  const k=Math.min(FIT.maxPxPerMin,room/hi),rows=[];
  for(const [a,b] of groups(hi)){const mine=items.slice(a,b),org=mine[0].start;
    for(const it of mine)it.x=(it.start-org)*k;
    const fit=placeLine(mine,room);if(!fit)return null;rows.push({a:org,k,items:mine,...fit})}
  return rows;
}
function layoutCanvas(root=document){
  for(const stage of root.querySelectorAll('.dayc-stage')){
    const W=stage.clientWidth,units=[...stage.querySelectorAll('.unit')].sort((a,b)=>+a.dataset.start-+b.dataset.start);if(!W)continue;
    const pad=14,band=48,gap=12,lineGap=22,room=W-2*pad-10;
    // The day fills what is left of the screen below the headers.
    stage.style.minHeight='';const H=Math.max(480,Math.floor(innerHeight-(stage.getBoundingClientRect().top+scrollY)-10));stage.style.height=H+'px';
    for(const a of stage.querySelectorAll('.dayc-axis.more'))a.remove();
    if(!units.length)continue;
    const t0=Math.floor(+units[0].dataset.start/60)*60,t1=Math.max(...units.map(u=>+u.dataset.end||+u.dataset.start+15));
    // Largest size and fewest lines that fit; boxes may drift from their time, but not far.
    let best=null;
    for(const [sc,mode] of [[1.15,'col'],[1.05,'col'],[1,'under'],[0.94,'under'],[0.88,'under']]){
      stage.style.setProperty('--s',sc);stage.dataset.media=mode;for(const u of units){u.style.left='0px';u.style.top='0px'}
      const items=()=>units.map(u=>({u,w:u.offsetWidth,h:u.offsetHeight,start:+u.dataset.start,end:+u.dataset.end||+u.dataset.start+15}));
      for(let n=1;n<=Math.min(4,units.length);n++){const rows=timeLines(items(),t0,t1,n,room);if(!rows)continue;
        const need=2*pad+rows.reduce((t,r)=>t+r.up+r.dn+band+2*gap,0)+lineGap*(rows.length-1),drift=Math.max(...rows.map(r=>r.drift)),cand={sc,mode,n,rows,need,drift};
        const ok=drift<=room*.25||n===Math.min(4,units.length);
        if(ok&&(!best||(best.need>H&&need<best.need)||(need<=H&&best.need<=H&&rows.length<best.rows.length)))best=cand;
        if(ok)break}
      if(best&&best.need<=H&&best.rows.length===1)break;
    }
    // (with no fit at all, the smallest size on the most lines, letting boxes run past the edge rather than vanish)
    if(!best){stage.style.setProperty('--s',.88);stage.dataset.media='under';const n=Math.min(4,units.length),its=units.map(u=>({u,w:u.offsetWidth,h:u.offsetHeight,start:+u.dataset.start,end:+u.dataset.end||+u.dataset.start+15}));
      best={sc:.88,mode:'under',n,rows:timeLines(its,t0,t1,n,room*3)||[],need:H}}
    stage.style.setProperty('--s',best.sc);stage.dataset.media=best.mode;
    const rows=best.rows;
    const HH=Math.max(H,best.need);if(HH>H)stage.style.minHeight=HH+'px';
    let y=Math.max(0,(H-best.need)/2)+pad,lines='';const axes=[stage.querySelector('.dayc-axis')];
    rows.forEach((r,li)=>{
      const axisTop=y+r.up+gap,mid=axisTop+band/2,xOf=m=>pad+(m-r.a)*r.k;
      const out=r.items.map(it=>{const x=pad+it.left,top=it.side?axisTop+band+gap:axisTop-gap-it.h;
        it.u.style.left=x+'px';it.u.style.top=top+'px';it.u.dataset.side=it.side?'below':'above';return {u:it.u,w:it.w,h:it.h,side:it.side,x,top,a:xOf(it.start),end:it.end,start:it.start}});
      const ax=axes[li]||(()=>{const a=document.createElement('div');a.className='dayc-axis more';stage.insertBefore(a,stage.querySelector('.unit'));axes[li]=a;return a})();
      ax.style.top=(mid-band/2)+'px';
      const m0=out[0].start,m1=Math.max(...out.map(o=>o.end)),xEnd=Math.min(W-pad,xOf(m1));
      let axis=`<div class="dca-line" style="left:${xOf(m0)-6}px;right:auto;width:${Math.max(12,xEnd-xOf(m0)+12)}px"></div>`,last=-1e9;
      // hour marks, every hour when there is room, else every 2 or 3
      const every=[60,120,180].find(e=>e*r.k>=56)||240;
      for(let m=Math.ceil(m0/every)*every;m<=m1;m+=every){const x=xOf(m);if(x-last<50||x>W-pad)continue;last=x;axis+=`<span class="dca-tick" style="left:${x}px">${hhmm(m)}</span>`}
      out.forEach(o=>{const u=o.u,end=Math.min(xOf(o.end),W-pad);
        axis+=`<button tabindex="-1" class="dca-seg${u.classList.contains('done')?' done':''}${u.classList.contains('clash')?' clash':''}" data-act="light" data-id="${u.dataset.id}" style="left:${o.a}px;width:${Math.max(4,end-o.a-2)}px;background:${u.style.getPropertyValue('--c')}" aria-label="${esc(u.querySelector('.u-title')?.textContent||'Stop')}"></button>`});
      const now=+stage.dataset.now;if(stage.dataset.now&&now>=m0&&now<=m1)axis+=`<i class="dca-now" style="left:${xOf(now)}px"></i>`;
      ax.innerHTML=axis;lines+=leaderPaths({mid,band,out},{textWidth:u=>u.querySelector('.u-text').offsetWidth});
      y=axisTop+band+gap+r.dn+lineGap;
    });
    const svg=stage.querySelector('.dayc-lines');svg.setAttribute('viewBox',`0 0 ${W} ${HH}`);svg.innerHTML=lines;
  }
}
/* Pencil hover (or a tap on the time line) lights one stop: its words, pictures, links and leader line; the rest fade back. */
function lightStop(stage,id){lightItem(stage,id,'.unit,[data-id].dca-seg,.dayc-lines [data-id]')}
document.addEventListener('pointerover',e=>{if(e.pointerType==='touch')return;const u=e.target.closest?.('.dayc-stage .unit,.dayc-stage .dca-seg');const st=e.target.closest?.('.dayc-stage');
  if(st)lightStop(st,u?.dataset.id||null)});
document.addEventListener('pointerleave',e=>{if(e.target.classList?.contains('dayc-stage'))lightStop(e.target,null)},true);
/* Days sit side by side: swipe sideways between them; the chips follow and the day in view is remembered. */
function showDay(day,smooth){const box=$('.spreads'),n=day&&document.getElementById('day-'+day);if(!box||!n)return;box.scrollTo({left:n.offsetLeft-box.offsetLeft,behavior:smooth?'smooth':'auto'});markDay(day)}
function cbInfo(day){const t=route().trip,box=$('#cb-info');if(!t||!box||!day)return;const l=stopsOf(t).filter(s=>s.date===day),done=l.filter(s=>s.done).length,i=daysOf(t).indexOf(day);
  box.innerHTML=`<b>${longDay(day)}</b><span class="muted">${moment(t).date===day?'Today · ':''}${l.length} stop${l.length===1?'':'s'}${done?` · ${done} done`:''}</span>${dayTools(t,day,l)}`;box.dataset.day=day}
function markDay(day){cbInfo(day);for(const a of document.querySelectorAll('.canvas-bar .day-jump a'))a.toggleAttribute('aria-current',a.dataset.day===day);
  const chip=document.querySelector(`.canvas-bar .day-jump a[data-day="${day}"]`);chip?.scrollIntoView({block:'nearest',inline:'nearest'})}
function watchDays(){const box=$('.spreads');if(!box)return;let timer;
  const days=[...box.querySelectorAll('.spread')];const want=state.ui.canvasDay&&days.find(d=>d.id==='day-'+state.ui.canvasDay)?state.ui.canvasDay:(days.find(d=>d.id==='day-'+moment(route().trip).date)?.id.slice(4)||days[0]?.id.slice(4));
  showDay(want,false);
  box.addEventListener('scroll',()=>{clearTimeout(timer);timer=setTimeout(()=>{const i=Math.round(box.scrollLeft/box.clientWidth),d=days[i]?.id.slice(4);if(d&&d!==state.ui.canvasDay){state.ui.canvasDay=d;keepUi()}markDay(d)},120)},{passive:true});
  box.addEventListener('keydown',e=>{if(e.key!=='ArrowRight'&&e.key!=='ArrowLeft')return;const i=Math.round(box.scrollLeft/box.clientWidth)+(e.key==='ArrowRight'?1:-1);const d=days[Math.max(0,Math.min(days.length-1,i))];if(d){e.preventDefault();showDay(d.id.slice(4),true)}});
}
let canvasObserver=null;
function mountCanvas(){canvasObserver?.disconnect();const view=$('#view'),stages=[...view.querySelectorAll('.dayc-stage')];if(!stages.length)return;
  layoutCanvas(view);const seen=new Map(stages.map(st=>[st,st.clientWidth+'x'+innerHeight]));
  canvasObserver=new ResizeObserver(entries=>{for(const e of entries){const st=e.target,key=st.clientWidth+'x'+innerHeight;if(seen.get(st)!==key){seen.set(st,key);/* next frame: laying out inside the observer callback trips its loop guard */requestAnimationFrame(()=>{st.style.minHeight='';layoutCanvas({querySelectorAll:()=>[st]})})}}});
  stages.forEach(st=>canvasObserver.observe(st))}

function stopCard(t,s,f={},mo){
  const p=placeById(s.placeId),docs=s.keepItDocuments||[],pics=docs.filter(d=>d.kind!=='note'),notes=docs.filter(d=>d.kind==='note'),ty=typeOf(s),nav=navUrl(s,p);
  const now=mo.date===s.date&&s.time&&mins(s.time)<=mo.m&&mo.m<endOf(s),past=!now&&(s.date<mo.date||(s.date===mo.date&&s.time&&endOf(s)<=mo.m));
  return `<article class="tcard${s.done?' done':''}${now?' now':''}${past&&!s.done?' past':''}" id="stop-${esc(s.id)}" style="--c:${TYPE_COLOR[ty]}">
   ${f?.overlap?`<p class="flag clash">Overlaps “${esc(f.with.title)}” by ${fmtDur(f.overlap)}</p>`:f?.free?`<p class="flag">${fmtDur(f.free)} free before</p>`:''}
   ${pendingFor(s.id).length?`<div class="tc-media many">${pendingFor(s.id).slice(0,3).map(x=>`<span class="tc-pic">${pendingImg(x,'tc-img')}</span>`).join('')}</div>`:''}
   ${pics.length?`<div class="tc-media${pics.length>1?' many':''}">${pics.slice(0,3).map((d,k)=>`<button class="tc-pic" data-act="open-ref" data-ref="${esc(JSON.stringify(d))}" aria-label="Open ${esc(d.title)}">${thumbHtml(d,'tc-img').replace('data-thumb=',`data-size="${k?320:640}" data-thumb=`)}</button>`).join('')}${pics.length>3?`<span class="more">+${pics.length-3}</span>`:''}</div>`:''}
   <div class="tc-body" data-act="edit-stop" data-id="${esc(s.id)}" role="button" tabindex="0" aria-label="Edit ${esc(s.title)}">
    <span class="tc-time">${esc(s.time||'Any time')}${s.time&&s.durationMinutes?`–${hhmm(endOf(s))} · ${fmtDur(s.durationMinutes)}`:''}</span>
    <b class="tc-title">${esc(s.title)}</b>
    <span class="tc-meta"><span class="dot" style="background:${TYPE_COLOR[ty]}"></span>${esc(TYPE_LABEL[ty])}${p?' · '+esc(p.name):''}${s.priority?` <span class="tag ${/option|weather/i.test(s.priority)?'opt':''}">${esc(s.priority)}</span>`:''}</span>
    ${s.notes?`<p class="tc-notes">${esc(s.notes)}</p>`:''}
    ${notes.map(n=>`<div class="tc-note" role="button" tabindex="0" data-act="open-ref" data-ref="${esc(JSON.stringify(n))}">${thumbHtml(n,'tc-noteimg')}<b>${esc(n.title)}</b><div class="note-text" data-empty="" data-note="${esc(JSON.stringify(n))}"></div></div>`).join('')}</div>
   <footer class="row"><button class="btn sm" data-act="toggle-done" data-id="${esc(s.id)}" aria-pressed="${!!s.done}">${s.done?'Done ✓':'Done'}</button>${nav?`<a class="btn sm" href="${esc(nav)}" target="_blank" rel="noopener">Directions</a>`:''}<span class="grow"></span><button class="btn sm" data-act="edit-stop" data-id="${esc(s.id)}">Edit</button></footer></article>`;
}
function editCard(t,s,f={}){
  const docs=s.keepItDocuments||[],places=of('place').sort((a,b)=>a.name.localeCompare(b.name)),ripple=state.ui.ripple!==false;
  return `<article class="tcard editing" id="stop-${esc(s.id)}" style="--c:${TYPE_COLOR[typeOf(s)]}"><form class="ed" data-stop="${esc(s.id)}" data-form="stop-inline">
   <div class="ed-fields">
    <input class="ed-title" name="title" data-ed="title" value="${esc(s.title)}" aria-label="What" placeholder="What are you doing?" required>
    <div class="ed-row"><label class="field">Day<select data-ed="date">${opt(daysOf(t).map((d,i)=>[d,`Day ${i+1} · ${dayName(d)}`]),s.date)}</select></label>
     <div class="field">Start<span class="stepper"><button class="btn sm" data-act="ed-step" data-f="time" data-d="-15" aria-label="15 minutes earlier">−15</button><input type="time" data-ed="time" value="${esc(s.time)}" aria-label="Start"><button class="btn sm" data-act="ed-step" data-f="time" data-d="15" aria-label="15 minutes later">+15</button></span></div>
     <div class="field">Length<span class="stepper"><button class="btn sm" data-act="ed-step" data-f="len" data-d="-15" aria-label="15 minutes shorter">−15</button><output>${fmtDur(s.durationMinutes)||'0 min'}</output><button class="btn sm" data-act="ed-step" data-f="len" data-d="15" aria-label="15 minutes longer">+15</button></span></div></div>
    <label class="row small ed-ripple"><input type="checkbox" data-ed="ripple" ${ripple?'checked':''}> When this runs longer or later, push the next stops so nothing overlaps</label>
    ${f?.overlap?`<p class="flag clash">Overlaps “${esc(f.with.title)}” by ${fmtDur(f.overlap)}</p>`:''}
    <div class="ed-row"><label class="field">Type<select data-ed="activityType">${opt(TYPES.map(x=>[x,TYPE_LABEL[x]]),typeOf(s))}</select></label><label class="field">Priority<select data-ed="priority">${opt(PRIORITIES,s.priority||'Planned')}</select></label>
     <label class="field grow">Place<select data-ed="placeId"><option value="">No place</option>${opt(places.map(p=>[p.id,p.name+(hasPin(p)?'':' (no pin)')]),s.placeId)}</select></label></div>
    <label class="field">Notes<textarea class="ed-notes" data-ed="notes" placeholder="Tips, what to bring, what happened">${esc(s.notes)}</textarea></label>
   </div>
   <div class="ed-media"><b class="small">Photos, notes and drawings</b><div class="ed-docs">${pendingFor(s.id).map(x=>`<div class="ed-doc">${pendingImg(x,'ed-img')}<span>${esc(x.name)}</span><span class="small muted">Waiting to upload</span></div>`).join('')}${docs.map((d,k)=>`<div class="ed-doc">${thumbHtml(d,'ed-img')}<span>${esc(d.title)}</span><span class="row"><button class="btn sm" data-act="ed-open" data-i="${k}">Open</button><button class="btn sm danger" data-act="ed-remove" data-i="${k}">Remove</button></span></div>`).join('')||'<p class="small muted">Nothing linked yet.</p>'}</div>
    <div class="row"><button class="btn sm teal" data-act="ed-photo">Add photo</button><button class="btn sm" data-act="ed-sketch">Sketch</button><button class="btn sm" data-act="ed-pick">From KeepIt</button></div><div class="ed-picker"></div></div>
   <footer class="row"><label class="row"><input type="checkbox" data-ed="done" ${s.done?'checked':''}> Done</label><span class="grow"></span><button class="btn sm danger" data-act="ed-delete">Delete</button><button class="btn sm" data-act="ed-duplicate">Duplicate</button><button class="btn sm teal" data-act="ed-close">Close</button></footer>
  </form></article>`;
}
/* Inline editing: words save as you type; time, length and day changes push later stops when asked. */
let edTimer=null,edPending=null;
const flushEdit=async()=>{clearTimeout(edTimer);const p=edPending;edPending=null;if(p)await p()};
function queueTextSave(t,id,field,value){
  edPending=async()=>{const s=of('stop').find(x=>x.id===id);if(!s)return;try{await saveStop(t,{...s,[field]:value});await load();notifyHost('travelit-workspace-change');$('#sync')?.setAttribute('title','Saved on this device')}catch(e){toast(e.message,true)}};
  clearTimeout(edTimer);edTimer=setTimeout(flushEdit,700);
}
async function changeStop(t,id,patch,message){
  await flushEdit();const s=of('stop').find(x=>x.id===id);if(!s)return;
  const next={...s,...patch,kind:patch.activityType?TYPE_KIND[patch.activityType]||'Activity':s.kind},moves=[];
  if(state.ui.ripple!==false&&next.time&&(endOf(next)>(s.time&&s.date===next.date?endOf(s):-1)||next.date!==s.date)){
    let cursor=endOf(next);
    for(const x of stopsOf(t).filter(x=>x.date===next.date&&x.id!==id&&x.time&&mins(x.time)>=mins(next.time)).sort((a,b)=>mins(a.time)-mins(b.time))){
      if(mins(x.time)>=cursor)break;
      if(x.done)break;
      if(cursor+(x.durationMinutes||0)>24*60)return toast(`“${x.title}” would be pushed past midnight. Shorten something or move it to another day.`,true);
      moves.push({...x,time:hhmm(cursor)});cursor+=x.durationMinutes||0;
    }
  }
  const before=[s,...moves.map(m=>of('stop').find(x=>x.id===m.id))].map(x=>({id:x.id,time:x.time,date:x.date,durationMinutes:x.durationMinutes}));
  const ok=await commit(async()=>{await saveStop(t,next);for(const m of moves)await saveStop(t,m)},(message||'Saved')+(moves.length?` · ${moves.length} later stop${moves.length===1?'':'s'} pushed`:''));
  if(ok&&(patch.time!==undefined||patch.durationMinutes!==undefined||patch.date!==undefined)){state.ui.lastShift={trip:t.id,day:next.date,before};keepUi();render()}
}
function openStop(t,id,{focus=false}={}){
  state.ui.editStop=id;if(planMode()==='list')state.ui.planView='board';const st=of('stop').find(x=>x.id===id);if(st?.date)state.ui.canvasDay=st.date;keepUi();
  if(route().tab!=='plan'){state.ui.scrollTo=id;location.hash=link(t,'plan');return}
  render();const card=planMode()==='canvas'?$('.dock'):document.getElementById('stop-'+id);if(planMode()!=='canvas')card?.scrollIntoView({block:'nearest',behavior:'smooth'});
  if(focus){const i=card?.querySelector('.ed-title');i?.focus();i?.select()}
}
async function newStopInline(t,day){
  const l=stopsOf(t).filter(s=>s.date===day&&s.time),start=l.length?Math.min(23*60,Math.max(...l.map(endOf))):9*60,id=crypto.randomUUID();
  const ok=await commit(()=>saveStop(t,{id,title:'New stop',date:day,time:hhmm(Math.ceil(start/15)*15),durationMinutes:60,activityType:'Tour',kind:'Activity',placeId:null,notes:''}),'Stop added · type what it is');
  if(ok)openStop(t,id,{focus:true});
}
async function editAction(a,el,t){
  const id=el.closest('form.ed')?.dataset.stop,s=of('stop').find(x=>x.id===id);if(!s)return;
  const docs=[...(s.keepItDocuments||[])],setDocs=(list,msg)=>commit(async()=>{await flushEdit();await saveStop(t,{...of('stop').find(x=>x.id===id),keepItDocuments:list})},msg);
  if(a==='ed-close'){await flushEdit();state.ui.editStop=null;keepUi();render();document.getElementById('stop-'+id)?.scrollIntoView({block:'nearest'})}
  else if(a==='ed-step'){const d=Number(el.dataset.d);
    if(el.dataset.f==='len')changeStop(t,id,{durationMinutes:Math.max(0,Math.min(1440,(s.durationMinutes||0)+d))},`${s.title} · ${fmtDur(Math.max(0,(s.durationMinutes||0)+d))||'0 min'}`);
    else{const m=(mins(s.time)??9*60)+d;if(m<0||m>23*60+45)return toast('That would cross midnight. Move it to another day instead.',true);changeStop(t,id,{time:hhmm(m)},`${s.title} → ${hhmm(m)}`)}}
  else if(a==='ed-delete'){if(!confirm(`Delete “${s.title}”?`))return;await flushEdit();state.ui.editStop=null;commit(()=>remove('stop',id),'Stop deleted')}
  else if(a==='ed-duplicate'){await flushEdit();const fresh=of('stop').find(x=>x.id===id),copy={...fresh,id:crypto.randomUUID(),title:fresh.title+' (copy)',time:fresh.time?hhmm(Math.min(23*60,endOf(fresh))):''};delete copy.createdAt;delete copy.importSource;
    if(await commit(()=>saveStop(t,copy),'Stop duplicated'))openStop(t,copy.id,{focus:true})}
  else if(a==='ed-open')openRef(docs[+el.dataset.i]);
  else if(a==='ed-remove'){docs.splice(+el.dataset.i,1);setDocs(docs,'Removed from this stop (still in KeepIt)')}
  else if(!bridge())toast('Open TravelIt from KeepIt to add photos, notes and drawings.',true);
  else if(a==='ed-photo'){const file=await pickPhoto();if(!file)return;el.disabled=true;el.textContent='Saving to KeepIt…';
    try{if(!bridge().addFile)throw Error('Update KeepIt to add photos from TravelIt.');docs.push(refOf(await bridge().addFile(file,{title:file.name})));await setDocs(docs,'Photo saved in KeepIt and shown on this stop')}catch(e){toast(e.message,true);render()}}
  else if(a==='ed-sketch'){try{if(!bridge().sketch)throw Error('Update KeepIt to sketch from TravelIt.');toast('Draw in KeepIt’s sketchbook, then tap Done.');const ref=await bridge().sketch({title:s.title+' · sketch'});if(ref){docs.push(refOf(ref));await setDocs(docs,'Sketch linked to this stop')}}catch(e){toast(e.message,true)}}
  else if(a==='ed-pick'){const box=el.closest('form').querySelector('.ed-picker');box.innerHTML='<p class="small muted">Loading your KeepIt library…</p>';
    try{const items=await bridge().list(),have=new Set(docs.map(d=>d.itemId));
      box.innerHTML=`<input class="ed-q" placeholder="Search photos, notes, PDFs" aria-label="Search KeepIt"><div class="picker">${items.map(x=>`<label data-q="${esc((x.title+' '+(x.filename||'')).toLowerCase())}"><input type="checkbox" value="${esc(JSON.stringify(refOf(x)))}" ${have.has(x.itemId)?'checked disabled':''}><span>${esc(x.title)}<span class="small muted"> · ${x.kind}</span></span></label>`).join('')}</div><button class="btn sm teal" data-act="ed-add">Link selected</button>`;
      box.querySelector('.ed-q').oninput=e=>{const q=e.target.value.toLowerCase();for(const l of box.querySelectorAll('[data-q]'))l.hidden=!l.dataset.q.includes(q)};
    }catch(e){box.innerHTML=`<p class="notice">${esc(e.message)}</p>`}}
  else if(a==='ed-add'){for(const c of el.closest('.ed-picker').querySelectorAll('input:checked:not([disabled])'))docs.push(JSON.parse(c.value));setDocs(docs,'Linked to this stop')}
}

/* ---------- Offline road maps for a trip ---------- */
const km=(a,b)=>{const R=6371,dLat=(b.lat-a.lat)*Math.PI/180,dLng=(b.lng-a.lng)*Math.PI/180,x=Math.sin(dLat/2)**2+Math.cos(a.lat*Math.PI/180)*Math.cos(b.lat*Math.PI/180)*Math.sin(dLng/2)**2;return 2*R*Math.asin(Math.sqrt(x))};
const inBounds=(p,b,pad=0.004)=>p.lat>=b.minLat-pad&&p.lat<=b.maxLat+pad&&p.lng>=b.minLng-pad&&p.lng<=b.maxLng+pad;
/** Groups the trip's pinned places into areas of at most a 5 km radius (the exporter's limit). */
function tripAreas(t){
  const pins=[...new Map(stopsOf(t).map(s=>placeById(s.placeId)).filter(hasPin).map(p=>[p.id,p])).values()],left=[...pins],areas=[];
  while(left.length){const seed=left.shift(),group=[seed];for(let i=left.length-1;i>=0;i--)if(km(seed,left[i])<=6)group.push(...left.splice(i,1));
    const lat=(Math.min(...group.map(p=>p.lat))+Math.max(...group.map(p=>p.lat)))/2,lng=(Math.min(...group.map(p=>p.lng))+Math.max(...group.map(p=>p.lng)))/2,c={lat,lng};
    areas.push({center:c,radiusKm:Math.min(5,Math.max(2,Math.ceil((Math.max(...group.map(p=>km(c,p)))+1.5)*2)/2)),places:group});}
  return areas.map(a=>({...a,covered:(state.atlases||[]).some(m=>a.places.every(p=>inBounds(p,m.bounds)))}));
}
const mainRoadsName=t=>`${t.title} · main roads`;
function tripPins(t){return [...new Map(stopsOf(t).map(s=>placeById(s.placeId)).filter(hasPin).map(p=>[p.id,p])).values()]}
const needsMainRoads=t=>tripAreas(t).length>1;
const hasMainRoads=t=>(state.atlases||[]).some(m=>m.name===mainRoadsName(t));
function offlineMapsHtml(t){
  const areas=[...tripAreas(t),...(needsMainRoads(t)?[{covered:hasMainRoads(t)}]:[])],done=areas.filter(a=>a.covered).length,mine=(state.atlases||[]).filter(m=>m.name===mainRoadsName(t)||tripAreas(t).some(a=>a.places.some(p=>inBounds(p,m.bounds,0))));
  if(!areas.length)return '';
  return `<section class="card" style="display:grid;gap:8px"><div class="row between"><h3>Offline road maps</h3><span class="tag ${done===areas.length?'':'warn'}">${done}/${areas.length} areas saved</span></div>
  <p class="small muted" style="margin:0">Streets around your stops and the main roads between them, kept on this device for when there is no signal. They back up to KeepIt and install on your other devices.</p>
  ${done<areas.length?`<button class="btn teal" data-act="save-trip-maps" ${navigator.onLine===false?'disabled':''}>Save offline maps for this trip</button>`:''}
  ${mine.length?`<ul class="check">${mine.map(m=>`<li><span style="flex:1">${esc(m.name)}<span class="small muted"> · ${m.featureCount.toLocaleString()} road pieces</span></span><button class="btn sm danger" data-act="remove-atlas" data-id="${esc(m.id)}">Remove</button></li>`).join('')}</ul>`:''}</section>`;
}
async function saveTripMaps(t,button){
  const todo=[...tripAreas(t).filter(a=>!a.covered),...(needsMainRoads(t)&&!hasMainRoads(t)?[{mainRoads:true}]:[])];let saved=0;
  for(const [i,a] of todo.entries()){
    button.textContent=a.mainRoads?'Downloading main roads between areas…':`Downloading area ${i+1} of ${todo.length}…`;
    const name=a.mainRoads?mainRoadsName(t):`${t.title} · ${a.places[0].name.split(' — ')[0]}${a.places.length>1?` +${a.places.length-1}`:''}`;
    let controller,timer;
    try{
      // The public exporter is often briefly busy (HTTP 429/502/504): retry with growing pauses.
      let atlas;
      for(let attempt=1;;attempt++){
        controller=new AbortController();timer=setTimeout(()=>controller.abort(),45000);
        try{atlas=a.mainRoads?await downloadMainRoads({bounds:tripRoadBounds(tripPins(t)),name,signal:controller.signal}):await downloadRoadRegion({latitude:a.center.lat,longitude:a.center.lng,radiusKm:a.radiusKm,name,signal:controller.signal});clearTimeout(timer);break}
        catch(e){clearTimeout(timer);const busy=controller.signal.aborted||/HTTP (429|5\d\d)|busy|incomplete|fetch|network|load failed/i.test(e.message||'');
          if(!busy||attempt>=4)throw e;
          button.textContent=`Map service busy · retrying area ${i+1} of ${todo.length}…`;await new Promise(ok=>setTimeout(ok,attempt*4000))}
      }
      const {manifest,tiles}=await prepareRegionAtlas(atlas),{mapRevision}=await getWorkspaceMetadata(state.db);
      await putAtlasRegion(state.db,manifest,tiles,{expectedMapRevision:mapRevision,rejectExisting:true});saved++;
    }catch(e){clearTimeout(timer);await load();render();notifyHost('travelit-maps-change');
      return toast(`${saved?`Saved ${saved} area(s). `:''}${controller?.signal.aborted?'The map service did not answer.':e.message} Tap the button again later for the rest.`,true)}
    clearTimeout(timer);
    if(i<todo.length-1)await new Promise(ok=>setTimeout(ok,1500)); // be gentle with the public exporter
  }
  await load();render();notifyHost('travelit-maps-change');toast(`Saved ${saved} offline road map${saved===1?'':'s'} for this trip`);
}
/** Draws saved offline roads under the pins; used when street tiles cannot load. */
/** Offline roads for what is on screen: only tiles near the view are read, so large saved areas stay light. */
function atlasLayer(L,map){
  const renderer=L.canvas({padding:.3}),group=L.layerGroup(),style={'road-major':{color:'#e8a33d',weight:5},'road-secondary':{color:'#f2d27a',weight:4},'road-local':{color:'#9aa5a3',weight:2.2},'road-path':{color:'#9aa5a3',weight:1.2,dashArray:'3 4'}},drawn=new Set();let busy=false;
  const refresh=async()=>{if(busy||!group._map)return;busy=true;try{
    const v=map.getBounds().pad(.25),b={minLat:v.getSouth(),maxLat:v.getNorth(),minLng:v.getWest(),maxLng:v.getEast()},hit=x=>x.minLat<=b.maxLat&&x.maxLat>=b.minLat&&x.minLng<=b.maxLng&&x.maxLng>=b.minLng;
    for(const m of (state.atlases||[]).filter(m=>hit(m.bounds))){const want=m.tiles.filter(d=>!drawn.has(m.id+':'+d.tileId)&&(!d.bounds||hit(d.bounds)));if(!want.length)continue;
      const rows=await getAtlasTiles(state.db,m.id,want),byKind={};want.forEach(d=>drawn.add(m.id+':'+d.tileId));
      for(const row of rows)for(const f of row?.features||[])(byKind[f.kind]||=[]).push(...f.groups.map(g=>g.coords.map(([x,y])=>[y,x])));
      for(const [kind,lines] of Object.entries(byKind))L.polyline(lines,{...(style[kind]||style['road-local']),renderer,interactive:false}).addTo(group);}
  }finally{busy=false}};
  group.on('add',()=>{map.on('moveend',refresh);refresh()});group.on('remove',()=>map.off('moveend',refresh));
  group.attribution=state.atlases?.[0]?.attribution||'';group.count=(state.atlases||[]).length;return group;
}

/* ---------- Map tools: full screen, save the visible area offline ---------- */
function toggleMapFull(force){
  state.ui.mapFull=force??!state.ui.mapFull;keepUi();
  const wrap=$('.map-wrap'),btn=$('[data-act=map-full]');if(!wrap)return;
  wrap.classList.toggle('full',state.ui.mapFull);document.body.classList.toggle('map-open',state.ui.mapFull);
  if(btn){btn.textContent=state.ui.mapFull?'Exit full screen':'Full screen';btn.setAttribute('aria-pressed',String(state.ui.mapFull))}
  setTimeout(()=>state.leaflet?.invalidateSize({pan:false}),50);
}
/* Saving a view: pieces download one at a time; progress is kept so an interrupted save continues later. */
const VIEW_JOB='travelit-view-save';
const viewJob=()=>{try{return JSON.parse(localStorage.getItem(VIEW_JOB)||'null')}catch{return null}};
const setViewJob=j=>{try{j?localStorage.setItem(VIEW_JOB,JSON.stringify(j)):localStorage.removeItem(VIEW_JOB)}catch{}};
const pieceCovered=p=>(state.atlases||[]).some(m=>m.bounds.minLat<=p.minLat+0.002&&m.bounds.maxLat>=p.maxLat-0.002&&m.bounds.minLng<=p.minLng+0.002&&m.bounds.maxLng>=p.maxLng-0.002);
let viewSaving=false;
async function saveViewOffline(t,{resume=false}={}){
  if(viewSaving)return;const map=state.leaflet;
  let job=resume?viewJob():null;
  if(!job){if(!map)return;
    const b=map.getBounds(),bounds={minLat:b.getSouth(),maxLat:b.getNorth(),minLng:b.getWest(),maxLng:b.getEast()};
    let pieces;try{pieces=viewPieces(bounds)}catch(e){return toast(e.message,true)}
    const c=map.getCenter(),near=[...of('place')].filter(hasPin).sort((a,b)=>km(a,{lat:c.lat,lng:c.lng})-km(b,{lat:c.lat,lng:c.lng}))[0];
    const label=near&&km(near,{lat:c.lat,lng:c.lng})<8?near.name.split(' — ')[0]:`${c.lat.toFixed(3)}, ${c.lng.toFixed(3)}`;
    job={trip:t.id,name:`${t.title} · near ${label}`,bounds,total:pieces.length,left:pieces.filter(p=>!pieceCovered(p))};
    if(!job.left.length)return toast('This view is already saved for offline use.');
  }
  viewSaving=true;setViewJob(job);
  const show=text=>{const el=$('#view-save');if(el){el.hidden=false;el.querySelector('span').textContent=text}};
  try{
    while(job.left.length){
      const piece=job.left[0],n=job.total-job.left.length+1;show(`Saving offline map · piece ${n} of ${job.total}…`);
      let atlas;
      for(let attempt=1;;attempt++){
        const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60000);
        try{atlas=await downloadRoadBox({bounds:piece,name:`${job.name}${job.total>1?` (${n}/${job.total})`:''}`,signal:controller.signal});clearTimeout(timer);break}
        catch(e){clearTimeout(timer);const busy=controller.signal.aborted||/HTTP (429|5\d\d)|busy|incomplete|fetch|network|load failed/i.test(e.message||'');
          if(/No roads were found/.test(e.message||'')){atlas=null;break}
          if(!busy||attempt>=4)throw e;show(`Map service busy · retrying piece ${n}…`);await new Promise(ok=>setTimeout(ok,attempt*4000))}
      }
      if(atlas){const {manifest,tiles}=await prepareRegionAtlas(atlas),{mapRevision}=await getWorkspaceMetadata(state.db);atlas=null;
        await putAtlasRegion(state.db,manifest,tiles,{expectedMapRevision:mapRevision,rejectExisting:true});
        // Read the piece back so "saved" means it opens offline on this device.
        const rows=await getAtlasTiles(state.db,manifest.id,manifest.tiles);if(rows.some(r=>!r))throw Error('A saved piece could not be read back. Try saving the view again.');}
      job.left.shift();setViewJob(job);state.atlases=await listAtlasRegions(state.db).catch(()=>state.atlases);drawSavedAreas();
      if(job.left.length)await new Promise(ok=>setTimeout(ok,1500));
    }
    setViewJob(null);show(`Saved · ${job.total} piece${job.total===1?'':'s'}, ready without signal`);toast('This view is saved and opens without signal (roads and street names).');
    notifyHost('travelit-maps-change');setTimeout(()=>{const el=$('#view-save');if(el&&!viewSaving)el.hidden=true},6000);
  }catch(e){show(`Saved ${job.total-job.left.length} of ${job.total} pieces. ${e.message}`);toast(e.message,true);if(job.total>job.left.length)notifyHost('travelit-maps-change')}
  finally{viewSaving=false;await load();const btn=$('[data-act=map-save-view]');if(btn)btn.disabled=false;resumeBanner()}
}
function resumeBanner(){const j=viewJob(),el=$('#view-resume');if(!el)return;const t=route().trip;el.hidden=!(j&&!viewSaving&&j.trip===t?.id&&j.left?.length);
  if(!el.hidden)el.querySelector('span').textContent=`Saving “${j.name}” stopped with ${j.left.length} of ${j.total} pieces left.`}
/** Dashed outlines of saved offline areas, so it is clear what opens without signal. */
let savedAreaLayer=null;
function drawSavedAreas(){const L=window.L,map=state.leaflet;if(!L||!map)return;savedAreaLayer?.remove();savedAreaLayer=L.layerGroup();
  for(const m of state.atlases||[])L.rectangle([[m.bounds.minLat,m.bounds.minLng],[m.bounds.maxLat,m.bounds.maxLng]],{color:'#0d4f5a',weight:1.5,dashArray:'6 5',fill:false,interactive:false}).addTo(savedAreaLayer);
  savedAreaLayer.addTo(map)}

/* ---------- Map ---------- */
/** Places for the chosen day in visiting order; pinned ones numbered 1, 2, 3… with no gaps. */
function mapPlaces(t,day){
  const st=stopsOf(t).filter(s=>day==='all'||s.date===day),ids=[...new Set(st.map(s=>s.placeId).filter(Boolean))];
  let n=0;const list=ids.map(placeById).filter(Boolean).map(p=>({p,n:hasPin(p)?++n:null,stops:st.filter(s=>s.placeId===p.id).length}));
  return [...list.filter(x=>x.n),...list.filter(x=>!x.n)];
}
function viewMap(t){
  const day=state.ui.mapDay&&daysOf(t).includes(state.ui.mapDay)?state.ui.mapDay:'all',st=stopsOf(t).filter(s=>day==='all'||s.date===day);
  const list=mapPlaces(t,day),sel=state.ui.mapSel,picking=state.ui.pinFor;
  return `<div class="row between" style="margin-bottom:12px"><h1>Map</h1><div class="row" role="group" aria-label="Day"><button class="chip" data-act="map-day" data-d="all" aria-pressed="${day==='all'}">All days</button>${daysOf(t).map((d,i)=>`<button class="chip" data-act="map-day" data-d="${d}" aria-pressed="${day===d}">Day ${i+1}</button>`).join('')}<button class="btn sm teal" data-act="edit-place">Add place</button></div></div>
  ${picking?`<div class="notice" style="margin-bottom:10px">Tap the map where <b>${esc(placeById(picking)?.name)}</b> is. <button class="btn sm" data-act="cancel-pin">Cancel</button></div>`:''}
  <div class="grid2"><div class="map-wrap${state.ui.mapFull?' full':''}"><div id="map"></div><span class="map-status" id="map-status">Loading street map…</span>
   <div class="map-tools"><button class="map-tool" data-act="map-full" aria-pressed="${!!state.ui.mapFull}">${state.ui.mapFull?'Exit full screen':'Full screen'}</button><button class="map-tool" data-act="map-save-view" ${navigator.onLine===false||viewSaving?'disabled':''}>Save this view offline</button></div>
   <div class="map-note" id="view-save" role="status" ${viewSaving?'':'hidden'}><span></span></div>
   <div class="map-note" id="view-resume" hidden><span></span><button class="btn sm teal" data-act="map-save-resume">Continue</button><button class="btn sm" data-act="map-save-forget">Discard</button></div></div>
  <div style="display:grid;gap:10px">${offlineMapsHtml(t)}${list.map(({p,n,stops})=>`<div class="place${p.id===sel?' sel':''}" data-act="map-select" data-id="${esc(p.id)}"><span class="n${n?'':' link'}">${n||'–'}</span><div><b>${esc(p.name)}</b>
   <div class="small muted">${n?esc(p.coordinateStatus||'Pinned'):'Not on the map yet'} · ${stops} stop${stops===1?'':'s'}</div>${p.notes?`<div class="small" style="margin-top:3px">${esc(p.notes)}</div>`:''}
   <div class="row" style="margin-top:8px"><a class="btn sm" href="${esc(navUrl(null,p))}" target="_blank" rel="noopener">Google Maps</a>${hasPin(p)?`<a class="btn sm" href="${esc(wazeUrl(p))}" target="_blank" rel="noopener">Waze</a>`:''}<button class="btn sm" data-act="pin-place" data-id="${esc(p.id)}">${hasPin(p)?'Move pin':'Set pin on map'}</button><button class="btn sm" data-act="edit-place" data-id="${esc(p.id)}">Edit</button></div></div></div>`).join('')||'<div class="empty">No places on this day yet. Add a place to a stop to see it here.</div>'}</div></div>`;
}
function mountMap(t){
  const L=window.L,el=$('#map'),status=$('#map-status');if(!el)return;
  if(!L){status.textContent='Street map could not start. Reload online.';return}
  const day=state.ui.mapDay&&daysOf(t).includes(state.ui.mapDay)?state.ui.mapDay:'all',st=stopsOf(t).filter(s=>day==='all'||s.date===day);
  const list=mapPlaces(t,day),ids=list.map(x=>x.p.id);
  const map=L.map(el,{zoomControl:true,attributionControl:true});state.leaflet=map;
  const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'}).addTo(map);
  let loaded=0,fallback=null,disposed=false;
  const useOffline=async()=>{if(fallback||disposed)return;fallback='loading';const layer=(state.atlases||[]).length?atlasLayer(L,map):null;if(disposed)return;
    if(layer){fallback=layer;layer.addTo(map);layer.eachLayer(l=>l.bringToBack?.());status.textContent='Offline road map · © OpenStreetMap contributors';}else{fallback=null;status.textContent='No signal. Pins and routes still show; save offline maps while online for roads.'}};
  tiles.on('tileload',()=>{loaded++;if(!fallback)status.textContent='Street map · OpenStreetMap'});tiles.on('load',()=>{if(!loaded)useOffline()});tiles.on('tileerror',()=>{if(!loaded)setTimeout(()=>{if(!loaded)useOffline()},2500)});
  setTimeout(()=>{if(!loaded&&status.isConnected)useOffline()},8000);
  if(navigator.onLine===false)useOffline();
  const pts=[],all=list.filter(x=>x.n).map(x=>x.p);
  state.ui.tripBounds=all.length?{minLat:Math.min(...all.map(p=>p.lat)),maxLat:Math.max(...all.map(p=>p.lat)),minLng:Math.min(...all.map(p=>p.lng)),maxLng:Math.max(...all.map(p=>p.lng))}:null;
  const marks=[];
  list.forEach(({p,n})=>{if(!n)return;pts.push([p.lat,p.lng]);
    const short=p.name.length>28?p.name.slice(0,26).trim()+'…':p.name;
    const m=L.marker([p.lat,p.lng],{icon:L.divIcon({className:'pin-icon',html:`<div class="pin${p.id===state.ui.mapSel?' sel':''}">${n}</div><span class="plab" hidden>${esc(short)}</span>`,iconSize:[28,28],iconAnchor:[14,14]}),title:p.name,keyboard:true}).addTo(map);
    marks.push({m,p,n,at:L.latLng(p.lat,p.lng)});
    const tip=document.createElement('span');tip.textContent=p.name;m.bindTooltip(tip,{direction:'top',offset:[0,-14]});
    m.on('click',()=>{state.ui.mapSel=p.id;keepUi();document.querySelector(`.place[data-id="${CSS.escape(p.id)}"]`)?.scrollIntoView({block:'nearest',behavior:'smooth'});document.querySelectorAll('.place').forEach(x=>x.classList.toggle('sel',x.dataset.id===p.id))})});
  const sel=placeById(state.ui.mapSel);
  if(sel&&hasPin(sel)&&ids.includes(sel.id))map.setView([sel.lat,sel.lng],14);else if(pts.length>1)map.fitBounds(pts,{padding:[36,36],maxZoom:14});else if(pts.length)map.setView(pts[0],13);else map.setView([14.6,121.2],9);
  map.on('click',e=>{const id=state.ui.pinFor;if(!id)return;const p=placeById(id);state.ui.pinFor=null;keepUi();
    commit(()=>put('place',normalizePlace({...p,lat:+e.latlng.lat.toFixed(6),lng:+e.latlng.lng.toFixed(6),coordinateStatus:'Pinned in TravelIt'})),'Pin saved')});
  // Pins that would sit on top of each other fan out around their spot, with a thin line back to the real place;
  // each pin gets its name beside it wherever there is room (right, left, above or below), else just the number.
  const leaders=L.layerGroup().addTo(map);
  const declutter=()=>{if(disposed||!marks.length)return;leaders.clearLayers();const size=map.getSize();
    const at=marks.map(k=>map.latLngToContainerPoint(k.at)),group=marks.map((_,i)=>i),root=i=>group[i]===i?i:(group[i]=root(group[i]));
    for(let i=0;i<at.length;i++)for(let j=i+1;j<at.length;j++)if(at[i].distanceTo(at[j])<30)group[root(j)]=root(i);
    const pos=at.map(q=>q.clone()),groups=new Map();marks.forEach((_,i)=>{const r=root(i);groups.set(r,[...(groups.get(r)||[]),i])});
    for(const ids of groups.values()){if(ids.length<2)continue;ids.sort((a,b)=>marks[a].n-marks[b].n);
      const c=ids.reduce((s,i)=>s.add(at[i]),L.point(0,0)).divideBy(ids.length),r=Math.max(28,19/Math.sin(Math.PI/ids.length));  // neighbours on the ring sit a pin and a gap apart
      ids.forEach((i,k)=>{const a=-Math.PI/2+k*2*Math.PI/ids.length;pos[i]=L.point(c.x+r*Math.cos(a),c.y+r*Math.sin(a));
        const ll=map.containerPointToLatLng(pos[i]);L.polyline([marks[i].at,ll],{color:'#0d5c66',weight:1.5,opacity:.75,interactive:false}).addTo(leaders);
        L.circleMarker(marks[i].at,{radius:3,color:'#fff',weight:1,fillColor:'#0d5c66',fillOpacity:1,interactive:false}).addTo(leaders)})}
    marks.forEach((k,i)=>k.m.setLatLng(root(i)===i&&groups.get(i).length<2?k.at:map.containerPointToLatLng(pos[i])));
    const taken=pos.map(q=>[q.x-15,q.y-15,q.x+15,q.y+15]),clash=b=>b[0]<4||b[1]<4||b[2]>size.x-4||b[3]>size.y-4||taken.some(o=>b[0]<o[2]&&b[2]>o[0]&&b[1]<o[3]&&b[3]>o[1]);
    const order=marks.map((k,i)=>i).sort((a,b)=>(marks[b].p.id===state.ui.mapSel)-(marks[a].p.id===state.ui.mapSel)||marks[a].n-marks[b].n);
    for(const i of order){const lab=marks[i].m.getElement()?.querySelector('.plab');if(!lab)continue;lab.hidden=false;const w=lab.offsetWidth,h=lab.offsetHeight||18,q=pos[i];
      const spot=[[q.x+17,q.y-h/2],[q.x-17-w,q.y-h/2],[q.x-w/2,q.y-17-h],[q.x-w/2,q.y+17]].map(([x,y])=>[x,y,x+w,y+h]).find(b=>!clash(b));
      if(!spot){lab.hidden=true;continue}taken.push(spot);lab.style.left=(spot[0]-q.x+14)+'px';lab.style.top=(spot[1]-q.y+14)+'px'}};
  map.on('zoomend moveend resize',declutter);map.whenReady(()=>requestAnimationFrame(declutter));
  drawSavedAreas();resumeBanner();
  const ro=new ResizeObserver(()=>map.invalidateSize({pan:false}));ro.observe(el);
  mapDispose=()=>{disposed=true;ro.disconnect();map.remove();state.leaflet=null};
}

/* ---------- Bookings ---------- */
function viewBookings(t){
  const b=t.bookings||[];
  return `<div class="row between" style="margin-bottom:14px"><h1>Bookings</h1><button class="btn teal" data-act="edit-booking">Add booking</button></div>
  ${b.map(x=>{const p=placeById(x.placeId),docs=x.keepItDocuments||[];return `<section class="card" style="margin-bottom:12px;display:grid;gap:10px"><div class="row between"><div><h2>${esc(x.name)}</h2><span class="muted small">${x.checkIn?dayName(x.checkIn):''}${x.checkOut?' → '+dayName(x.checkOut):''}${x.checkIn&&x.checkOut?` · ${datesBetween(x.checkIn,x.checkOut).length-1} night(s)`:''}</span></div>${x.status?`<span class="tag">${esc(x.status)}</span>`:''}</div>
   <div class="row small"><span>Reference: <b>${esc(x.confirmation||'not entered')}</b></span>${x.amountPhp!==null&&x.amountPhp!==undefined?`<span>Amount: <b>${peso(x.amountPhp)}</b></span>`:''}</div>${x.notes?`<p class="small muted" style="margin:0">${esc(x.notes)}</p>`:''}
   ${docs.length?`<div class="thumbs">${docs.map(d=>`<button class="btn sm" data-act="open-ref" data-ref="${esc(JSON.stringify(d))}">${esc(d.title)}</button>`).join('')}</div>`:''}
   <div class="row">${p?`<a class="btn sm" href="${esc(navUrl(null,p))}" target="_blank" rel="noopener">Directions</a>`:''}<button class="btn sm" data-act="edit-booking" data-id="${esc(x.id)}">Edit</button></div></section>`}).join('')||'<div class="empty">No bookings yet. Add hotels, ferries or tickets, and attach their confirmation PDFs from KeepIt.</div>'}`;
}

/* ---------- Packing ---------- */
function viewPacking(t){
  const all=packingOf(t),f=state.ui.packOwner||'All',owners=[...new Set(all.map(p=>p.owner).filter(Boolean))],groups=[...new Set(all.map(p=>p.group||p.category))];
  const done=all.filter(p=>p.packed).length;
  const show=p=>f==='All'||(f==='Left'?!p.packed:p.owner===f);
  return `<div class="row between"><h1>Packing</h1><span class="money">${done}/${all.length}</span></div><div class="bar" style="margin:12px 0 14px"><i style="width:${all.length?done/all.length*100:0}%"></i></div>
  <div class="row" role="group" aria-label="Show">${['All',...owners,'Left'].map(o=>`<button class="chip" data-act="pack-owner" data-o="${esc(o)}" aria-pressed="${f===o}">${o==='Left'?'Still to pack':esc(o)}</button>`).join('')}<span class="grow"></span><button class="btn teal" data-act="edit-pack">Add item</button></div>
  <div class="cards" style="margin-top:14px;grid-template-columns:repeat(auto-fill,minmax(320px,1fr))">${groups.map(g=>{const items=all.filter(p=>(p.group||p.category)===g&&show(p));if(!items.length)return'';
   return `<section class="card"><div class="row between"><h3>${esc(g)}</h3><span class="small muted">${items.filter(p=>p.packed).length}/${items.length}</span></div><ul class="check" style="margin-top:6px">${items.map(p=>`<li class="${p.packed?'packed':''}"><input type="checkbox" id="pk-${esc(p.id)}" data-act="pack-toggle" data-id="${esc(p.id)}" ${p.packed?'checked':''}><label for="pk-${esc(p.id)}"><span class="lbl"><b>${p.quantity}${p.unit?' '+esc(p.unit):''}</b> · ${esc(p.label)}</span><span class="small muted">${esc(p.owner||'')}${p.notes?' · '+esc(p.notes):''}</span></label><button class="btn sm" data-act="edit-pack" data-id="${esc(p.id)}" aria-label="Edit ${esc(p.label)}">Edit</button></li>`).join('')}</ul></section>`}).join('')||'<div class="empty">Nothing here.</div>'}</div>`;
}

/* ---------- Budget ---------- */
const shopPaid=t=>(t.shopping||[]).reduce((s,x)=>s+(x.paidPhp||0),0);
const shopLine=t=>{const g=(t.shopping||[])[0]?.group;return g?expensesOf(t).find(e=>(e.group||'').toLowerCase()===g.toLowerCase()):null};
const actualOf=(t,e)=>e.actualPhp??(shopLine(t)===e&&shopPaid(t)?shopPaid(t):null);
const spentOf=t=>expensesOf(t).reduce((s,e)=>s+(actualOf(t,e)||0),0);
function viewBudget(t){
  const ex=expensesOf(t),planned=ex.reduce((s,e)=>s+(e.plannedPhp||0),0),spent=spentOf(t),groups=[...new Set(ex.map(e=>e.group||e.category))];
  const gP=g=>ex.filter(e=>(e.group||e.category)===g).reduce((s,e)=>s+(e.plannedPhp||0),0),gA=g=>ex.filter(e=>(e.group||e.category)===g).reduce((s,e)=>s+(actualOf(t,e)||0),0);
  const max=Math.max(1,...groups.map(g=>Math.max(gP(g),gA(g)))),pend=ex.filter(e=>e.amountPending&&e.plannedPhp===null&&e.actualPhp===null),shop=t.shopping||[];
  const sP=shop.reduce((s,x)=>s+(x.plannedQty||0)*(x.pricePhp||0),0);
  return `<div class="row between" style="margin-bottom:14px"><h1>Budget</h1><button class="btn teal" data-act="edit-expense">Add cost</button></div>
  <div class="grid2"><section class="card"><div class="row between" style="align-items:flex-end"><div><div class="small muted">Spent</div><div class="money">${peso(spent)}</div></div><div style="text-align:right"><div class="small muted">Planned</div><div class="money muted">${peso(planned)}</div></div></div>
   <div class="bar" style="margin:12px 0 6px"><i style="width:${Math.min(100,planned?spent/planned*100:0)}%;background:${spent>planned?'var(--coral)':'var(--teal)'}"></i></div><div class="small muted">${spent>planned?'Over by '+peso(spent-planned):peso(planned-spent)+' left'}</div>
   ${pend.length?`<div class="notice" style="margin-top:12px"><b>No amount yet:</b> ${pend.map(e=>`<button class="btn sm" style="margin:4px 4px 0 0" data-act="edit-expense" data-id="${esc(e.id)}">${esc(e.label)}</button>`).join('')}</div>`:''}</section>
  <section class="card"><h3 style="margin-bottom:12px">By category</h3><div class="cats">${groups.map(g=>`<div class="cat"><span>${esc(g)}</span><div class="bar"><i style="width:${gP(g)/max*100}%;opacity:.3"></i><b style="width:${gA(g)/max*100}%"></b></div><span class="small r">${peso(gA(g))} / ${peso(gP(g))}</span></div>`).join('')}</div><p class="small muted" style="margin:10px 0 0">Pale: planned · coral: spent</p></section></div>
  <div class="section-head"><h2>Costs</h2><span class="small muted">Type an actual amount to record spending</span></div>
  <div class="card scroll"><table class="stack"><thead><tr><th>Item</th><th>Day</th><th class="r">Planned</th><th class="r">Actual</th><th></th></tr></thead><tbody>
  ${ex.map(e=>{const a=actualOf(t,e),derived=e.actualPhp===null&&a!==null;return `<tr><td><b>${esc(e.label)}</b><div class="small muted">${esc(e.group||e.category)}${e.notes?' · '+esc(e.notes):''}</div></td><td class="small nowrap">${e.date?dayName(e.date):'—'}</td><td class="r">${e.plannedPhp!==null?peso(e.plannedPhp):'—'}</td>
   <td class="r"><input class="inline-num" type="number" inputmode="decimal" min="0" data-act="actual" data-id="${esc(e.id)}" value="${e.actualPhp??''}" placeholder="${derived?esc(a):''}" aria-label="Actual for ${esc(e.label)}">${derived?'<div class="small muted">from shopping</div>':''}</td><td><button class="btn sm" data-act="edit-expense" data-id="${esc(e.id)}">Edit</button></td></tr>`}).join('')}</tbody></table></div>
  ${shop.length?`<div class="section-head"><h2>${esc(shop[0].group||'Shopping')} list</h2><span class="small">Planned ${peso(sP)} · paid <b>${peso(shopPaid(t))}</b></span></div>
  <div class="card scroll"><table class="stack"><thead><tr><th>Item</th><th class="r">Price</th><th class="r">Plan</th><th class="r">Bought</th><th class="r">Paid ₱</th></tr></thead><tbody>
  ${shop.filter(x=>state.ui.shopAll||x.plannedQty||x.paidPhp||x.boughtQty).map(x=>`<tr><td><b>${esc(x.name)}</b></td><td class="r small">${x.lowPhp&&x.highPhp&&x.lowPhp!==x.highPhp?`${peso(x.lowPhp)}–${x.highPhp}`:peso(x.pricePhp)}/${esc(x.unit)}</td><td class="r">${x.plannedQty?`${x.plannedQty} ${esc(x.unit)}`:'—'}</td>
   <td class="r"><input class="inline-num" style="width:5.5em" type="number" inputmode="decimal" min="0" step=".1" data-act="shop" data-id="${esc(x.id)}" data-f="boughtQty" value="${x.boughtQty??''}" aria-label="${esc(x.name)} bought"></td><td class="r"><input class="inline-num" type="number" inputmode="decimal" min="0" data-act="shop" data-id="${esc(x.id)}" data-f="paidPhp" value="${x.paidPhp??''}" aria-label="${esc(x.name)} paid"></td></tr>`).join('')}</tbody></table>
  <button class="btn sm" style="margin-top:10px" data-act="shop-all">${state.ui.shopAll?'Show only my list':`Show all ${shop.length} items`}</button></div>`:''}`;
}

/* ---------- Journal: a blog of the trip, one post per day ---------- */
const isPhoto=d=>d.kind!=='note';
function dayMedia(t,d){
  const entry=(t.journal||[]).find(x=>x.date===d)||{},docs=[...(entry.keepItDocuments||[])];
  for(const s of stopsOf(t).filter(s=>s.date===d))for(const x of s.keepItDocuments||[])if(!docs.some(y=>y.itemId===x.itemId))docs.push(x);
  return docs;
}
function viewJournal(t){
  const days=daysOf(t),today=moment(t).date,started=today>=t.startDate,order=started?[...days].reverse():days;
  const all=days.flatMap(d=>dayMedia(t,d)),cover=all.find(isPhoto)||all[0],done=stopsOf(t).filter(s=>s.done).length,spent=spentOf(t);
  const hero=`<section class="blog-hero${cover?'':' no-image'}">${cover?`<div class="cover">${thumbHtml(cover,'cover-img')}</div>`.replace('data-thumb=','data-size="640" data-thumb='):''}
   <div class="blog-hero-text"><h1><span class="kicker">Journal</span>${esc(t.title)}</h1><p>${esc(t.subtitle||'')}${t.subtitle?' · ':''}${dayName(t.startDate)} – ${dayName(t.endDate)}</p>
   <div class="row chips"><span>${days.length} days</span><span>${done} stops done</span><span>${((n)=>n+(n===1?' photo':' photos'))(all.filter(isPhoto).length)}</span><span>${peso(spent)} spent</span></div></div></section>`;
  return hero+order.map(d=>{const i=days.indexOf(d),entry=(t.journal||[]).find(x=>x.date===d)||{},media=dayMedia(t,d),list=stopsOf(t).filter(s=>s.date===d),hi=list.filter(s=>s.done),
    names=[...new Set(list.map(s=>placeById(s.placeId)?.name.split(' — ')[0]).filter(Boolean))],daySpent=expensesOf(t).filter(e=>e.date===d).reduce((n,e)=>n+(actualOf(t,e)||0),0),
    photo=media.find(isPhoto),rest=media.filter(x=>x!==photo);
    return `<article class="post" id="day-${d}"><header><span class="kicker">Day ${i+1}${d===today?' · Today':''}</span><h2>${longDay(d)}</h2>${names.length?`<p class="muted">${esc(names[0])}${names.length>1?' → '+esc(names.at(-1)):''}</p>`:''}</header>
    ${photo?`<figure class="cover"><button class="cover-btn" data-act="open-ref" data-ref="${esc(JSON.stringify(photo))}" aria-label="Open ${esc(photo.title)}">${thumbHtml(photo,'cover-img').replace('data-thumb=','data-size="640" data-thumb=')}</button></figure>`:''}
    <div class="story">${entry.note?`<div class="note-text" data-note="${esc(JSON.stringify(entry.note))}"><p class="muted">Loading the story from KeepIt…</p></div>`
      :`<textarea class="story-input" data-act="journal-text" data-day="${d}" aria-label="Story for day ${i+1}" placeholder="Write about the day: highlights, what the family loved, what to skip next time">${esc(entry.text||'')}</textarea>`}</div>
    ${rest.length?`<div class="gallery">${rest.map(x=>`<button class="tile" data-act="open-ref" data-ref="${esc(JSON.stringify(x))}" aria-label="Open ${esc(x.title)}">${thumbHtml(x,'tile-img')}<span>${esc(x.title)}</span></button>`).join('')}</div>`:''}
    ${hi.length?`<div class="highlights"><b>Highlights</b><ul>${hi.map(s=>`<li><span class="nowrap">${esc(s.time||'')}</span> ${esc(s.title)}</li>`).join('')}</ul></div>`:list.length?`<p class="small muted">${list.length} stops planned · tick them done on Today to collect highlights here.</p>`:''}
    <footer class="row"><span class="small muted">${daySpent?peso(daySpent)+' spent':''}</span><span class="grow"></span>
     ${entry.note?`<button class="btn sm teal" data-act="open-ref" data-ref="${esc(JSON.stringify(entry.note))}">Open in KeepIt</button>`:`<button class="btn sm teal" data-act="journal-note" data-day="${d}">Write in KeepIt</button>`}
     <button class="btn sm" data-act="journal-photo" data-day="${d}">Add photo</button><button class="btn sm" data-act="journal-sketch" data-day="${d}">Sketch</button><button class="btn sm" data-act="journal-attach" data-day="${d}">Attach</button></footer></article>`}).join('');
}
async function journalToNote(t,d){
  if(!bridge()?.createNote)return toast('Open TravelIt from KeepIt to write in KeepIt.',true);
  const fresh=tripById(t.id),j=[...(fresh.journal||[])],entry=j.find(x=>x.date===d)||{date:d,text:''},i=daysOf(fresh).indexOf(d)+1;
  const done=stopsOf(fresh).filter(s=>s.date===d&&s.done),blocks=[...String(entry.text||'').split(/\n{2,}|\n/).map(x=>x.trim()).filter(Boolean).map(text=>({type:'paragraph',text}))];
  if(!blocks.length)blocks.push({type:'paragraph',text:''});
  if(done.length)blocks.push({type:'heading',text:'Highlights'},{type:'list',items:done.map(s=>`${s.time||''} ${s.title}`.trim())});
  try{toast('Creating the KeepIt note…');
    const note=refOf(await bridge().createNote({title:`${fresh.title} · Day ${i} · ${dayName(d)}`,blocks}));
    await commit(()=>saveTrip(tripById(t.id),{journal:[...j.filter(x=>x.date!==d),{...entry,note}]}),'Journal is now a KeepIt note. Write it in KeepIt; the story shows here.');
  }catch(e){toast(e.message,true)}
}

/* ---------- Editor sheet ---------- */
const sheet=$('#sheet'),sheetForm=$('#sheet-form');
let sheetCtx=null;
function openSheet({title,body,footer,onSubmit,onAction}){
  sheetCtx={onSubmit,onAction};
  sheetForm.innerHTML=`<header><h2 id="sheet-title">${esc(title)}</h2><span class="grow"></span><button class="btn sm" value="cancel" formnovalidate>Close</button></header><div class="body">${body}</div><footer>${footer}</footer>`;
  if(!sheet.open)sheet.showModal();hydrateThumbs(sheetForm);
}
sheetForm.addEventListener('submit',async e=>{
  const v=e.submitter?.value;if(v==='cancel'||!sheetCtx)return;e.preventDefault();
  const fd=Object.fromEntries(new FormData(sheetForm));
  const ok=await sheetCtx.onSubmit?.(fd,v);if(ok!==false)sheet.close();
});
sheetForm.addEventListener('click',e=>{const b=e.target.closest('[data-sact]');if(b&&sheetCtx?.onAction){e.preventDefault();sheetCtx.onAction(b.dataset.sact,b)}});
const opt=(list,val)=>list.map(x=>{const[v,l]=Array.isArray(x)?x:[x,x];return`<option value="${esc(v)}" ${String(v)===String(val??'')?'selected':''}>${esc(l)}</option>`}).join('');
const num=v=>v===''||v===undefined||v===null?null:Number(v);

/* Attachments area shared by stop, booking and journal editors. */
function attachmentsHtml(docs){
  return `<div><div class="row between"><b>KeepIt items</b><span class="row"><button class="btn sm" data-sact="att-sketch">Sketch</button><button class="btn sm" data-sact="att-photo">Add photo</button><button class="btn sm" data-sact="att-pick">Attach from KeepIt</button></span></div>
  <div id="att-list" style="margin-top:6px">${docs.map((d,i)=>`<div class="att">${thumbHtml(d)}<span>${esc(d.title)}<span class="small muted"> · ${d.kind==='note'?'note':'file'}</span></span><span class="row"><button class="btn sm" data-sact="att-open" data-i="${i}">Open</button><button class="btn sm danger" data-sact="att-remove" data-i="${i}">Remove</button></span></div>`).join('')||'<p class="small muted" style="margin:6px 0 0">No photos, notes or drawings linked yet.</p>'}</div>
  <div id="att-picker"></div>${bridge()?'':'<p class="notice" style="margin:8px 0 0">Open TravelIt from your KeepIt app to attach or add items.</p>'}</div>`;
}
async function attachmentAction(act,b,docs,rerender){
  if(act==='att-remove'){docs.splice(+b.dataset.i,1);rerender();return true}
  if(act==='att-open'){openRef(docs[+b.dataset.i]);return true}
  if(!bridge()){toast('Open TravelIt from KeepIt to attach items.',true);return true}
  if(act==='att-photo'){const file=await pickPhoto();if(!file)return true;
    try{if(!bridge().addFile)throw Error('Update KeepIt to add photos from TravelIt.');b.disabled=true;b.textContent='Saving to KeepIt…';
      const ref=refOf(await bridge().addFile(file,{title:file.name}));docs.push(ref);rerender();toast('Photo saved in KeepIt and linked')}catch(e){toast(e.message,true);rerender()}return true}
  if(act==='att-sketch'){
    try{if(!bridge().sketch)throw Error('Update KeepIt to sketch from TravelIt.');const title=sheetForm.querySelector('[name=title],[name=name]')?.value||'TravelIt sketch';
      sheet.close();toast('Draw in KeepIt’s sketchbook, then tap Done.');const ref=await bridge().sketch({title:title+' · sketch'});
      if(ref){docs.push(refOf(ref));toast('Sketch saved in KeepIt and linked')}rerender()}catch(e){toast(e.message,true);rerender()}return true}
  if(act==='att-pick'){const box=$('#att-picker');box.innerHTML='<p class="small muted">Loading your KeepIt library…</p>';
    try{const items=await bridge().list(),have=new Set(docs.map(d=>d.itemId));
      box.innerHTML=`<label class="field" style="margin-top:8px">Search<input id="att-q" placeholder="Name of photo, note or PDF"></label><div class="picker" id="att-items" style="margin-top:6px">${items.map(x=>`<label data-q="${esc((x.title+' '+(x.filename||'')).toLowerCase())}"><input type="checkbox" value="${esc(JSON.stringify(refOf(x)))}" ${have.has(x.itemId)?'checked disabled':''}><span>${esc(x.title)}<span class="small muted"> · ${x.kind}</span></span></label>`).join('')}</div><button class="btn sm teal" style="margin-top:8px" data-sact="att-add">Attach selected</button>`;
      $('#att-q').oninput=e=>{const q=e.target.value.toLowerCase();for(const l of $('#att-items').children)l.hidden=!l.dataset.q.includes(q)};
    }catch(e){box.innerHTML=`<p class="notice">${esc(e.message)}</p>`}return true}
  if(act==='att-add'){for(const c of document.querySelectorAll('#att-items input:checked:not([disabled])'))docs.push(JSON.parse(c.value));rerender();return true}
  return false;
}
function pickPhoto(){return new Promise(ok=>{const i=$('#pick-photo');i.value='';i.onchange=()=>ok(i.files[0]||null);i.click()})}

function stopEditor(t,s,{day}={}){
  const isNew=!s?.id;s=s||{title:'',date:day||t.startDate,time:'',durationMinutes:60,activityType:'Tour',priority:'Planned',placeId:null,notes:''};
  const docs=[...(s.keepItDocuments||[])],places=of('place').sort((a,b)=>a.name.localeCompare(b.name));
  const draw=()=>openSheet({title:isNew?'New stop':'Edit stop',
    body:`<label class="field">What<input name="title" required value="${esc(s.title)}" placeholder="e.g. Lunch at the market"></label>
    <div class="three"><label class="field">Day<select name="date">${opt(daysOf(t).map((d,i)=>[d,`Day ${i+1} · ${dayName(d)}`]),s.date)}</select></label><label class="field">Start<input name="time" type="time" value="${esc(s.time)}"></label><label class="field">Minutes<input name="durationMinutes" type="number" min="0" step="5" value="${esc(s.durationMinutes||0)}"></label></div>
    <div class="two"><label class="field">Type<select name="activityType">${opt(TYPES.map(x=>[x,TYPE_LABEL[x]]),typeOf(s))}</select></label><label class="field">Priority<select name="priority">${opt(PRIORITIES,s.priority||'Planned')}</select></label></div>
    <div class="row" style="align-items:flex-end"><label class="field" style="flex:1">Place<select name="placeId"><option value="">No place</option>${opt(places.map(p=>[p.id,p.name+(hasPin(p)?'':' (no pin)')]),s.placeId)}</select></label><button class="btn" data-sact="new-place">New place</button></div>
    <label class="field">Notes<textarea name="notes">${esc(s.notes)}</textarea></label>
    ${isNew?'':`<label class="row"><input type="checkbox" name="done" ${s.done?'checked':''} style="width:22px;height:22px"> Done</label>`}${attachmentsHtml(docs)}`,
    footer:`${isNew?'':'<button class="btn danger" value="delete" formnovalidate>Delete</button><button class="btn" value="duplicate">Duplicate</button>'}<span class="grow"></span><button class="btn teal" value="save">Save</button>`,
    onAction:async(act,b)=>{if(act==='new-place'){Object.assign(s,Object.fromEntries(new FormData(sheetForm)));placeEditor(null,{after:p=>{s.placeId=p.id;stopEditor(t,{...s,keepItDocuments:docs},{});}});return}
      Object.assign(s,Object.fromEntries(new FormData(sheetForm)));await attachmentAction(act,b,docs,draw)},
    onSubmit:async(fd,v)=>{
      if(v==='delete'){if(!confirm(`Delete “${s.title}”?`))return false;return commit(()=>remove('stop',s.id),'Stop deleted')}
      const data={...s,...fd,durationMinutes:Number(fd.durationMinutes||0),kind:TYPE_KIND[fd.activityType]||'Activity',placeId:fd.placeId||null,done:fd.done==='on',keepItDocuments:docs};
      if(v==='duplicate'){delete data.id;delete data.createdAt;delete data.importSource;data.title+=' (copy)';data.keepItDocuments=[...docs]}
      return commit(()=>saveStop(t,data),isNew||v==='duplicate'?'Stop added':'Stop saved')}});
  draw();
}
function placeEditor(p,{after}={}){
  const isNew=!p;p=p||{name:'',lat:null,lng:null,navigationUrl:'',sourceUrl:'',notes:'',stage:'Idea',category:'Destination'};
  openSheet({title:isNew?'New place':'Edit place',
    body:`<label class="field">Name<input name="name" required value="${esc(p.name)}"></label>
    <label class="field">Google Maps or Waze link<input name="navigationUrl" type="url" value="${esc(p.navigationUrl||'')}" placeholder="Paste a link; coordinates in it are used for the pin"></label>
    <div class="two"><label class="field">Latitude<input name="lat" inputmode="decimal" value="${esc(p.lat??'')}"></label><label class="field">Longitude<input name="lng" inputmode="decimal" value="${esc(p.lng??'')}"></label></div>
    <p class="small muted" style="margin:0">No coordinates? Save it, then use “Set pin on map” in the Map tab.</p>
    <div class="two"><label class="field">Kind<select name="category">${opt(PLACE_CATEGORIES.map(x=>[x,x]),p.category||'Other')}</select></label><label class="field">Stage<select name="stage">${opt(DISCOVERY_STAGES.map(x=>[x,x]),p.stage||'Idea')}</select></label></div>
    <label class="field">Source or website<input name="sourceUrl" type="url" value="${esc(p.sourceUrl||'')}"></label><label class="field">Notes<textarea name="notes">${esc(p.notes||'')}</textarea></label>`,
    footer:`${isNew?'':'<button class="btn danger" value="delete" formnovalidate>Delete place</button>'}<span class="grow"></span><button class="btn teal" value="save">Save place</button>`,
    onSubmit:async(fd,v)=>{
      if(v==='delete'){const used=of('stop').filter(s=>s.placeId===p.id),booked=of('trip').filter(t=>(t.bookings||[]).some(b=>b.placeId===p.id));
        if(!confirm(`Delete “${p.name}”?${used.length?` ${used.length} stop${used.length===1?' keeps its':'s keep their'} details but will no longer point to this place.`:''}`))return false;
        return commit(async()=>{for(const s of used)await put('stop',{...s,placeId:null});
          for(const t of booked)await saveTrip(t,{bookings:t.bookings.map(b=>b.placeId===p.id?{...b,placeId:null}:b)});await remove('place',p.id)},'Place deleted')}
      let {lat,lng}=fd;const m=(fd.navigationUrl||'').match(/(?:@|[?&](?:q|ll|query)=)(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/);
      if((!lat||!lng)&&m){lat=m[1];lng=m[2]}
      let saved;const ok=await commit(async()=>{saved=normalizePlace({...p,...fd,lat:lat||'',lng:lng||'',coordinateStatus:lat&&lng&&!(p.lat&&p.lng)?'From link':p.coordinateStatus});await put('place',saved)},'Place saved');
      if(ok&&after){sheet.close();after(saved);return false}return ok}});
}
function packEditor(t,p){
  const isNew=!p;p=p||{label:'',quantity:1,unit:'',group:'',owner:'',notes:'',packed:false};const all=packingOf(t);
  openSheet({title:isNew?'New packing item':'Edit packing item',
    body:`<label class="field">Item<input name="label" required value="${esc(p.label)}"></label>
    <div class="three"><label class="field">Quantity<input name="quantity" type="number" min="1" max="999" value="${esc(p.quantity)}"></label><label class="field">Unit<input name="unit" value="${esc(p.unit||'')}" placeholder="pcs, sets"></label><label class="field">For<input name="owner" list="owners" value="${esc(p.owner||'')}"></label></div>
    <label class="field">List<input name="group" list="groups" value="${esc(p.group||p.category||'')}"></label><label class="field">Notes<input name="notes" value="${esc(p.notes||'')}"></label>
    <datalist id="owners">${[...new Set(all.map(x=>x.owner).filter(Boolean))].map(x=>`<option value="${esc(x)}">`).join('')}</datalist><datalist id="groups">${[...new Set(all.map(x=>x.group||x.category))].map(x=>`<option value="${esc(x)}">`).join('')}</datalist>`,
    footer:`${isNew?'':'<button class="btn danger" value="delete" formnovalidate>Delete</button>'}<span class="grow"></span><button class="btn teal" value="save">Save</button>`,
    onSubmit:async(fd,v)=>v==='delete'?commit(()=>remove('packing',p.id),'Item removed'):commit(()=>put('packing',normalizePacking({...p,...fd,quantity:Number(fd.quantity||1)},t)),'Packing saved')});
}
function expenseEditor(t,e){
  const isNew=!e;e=e||{label:'',group:'',category:'Other',date:moment(t).date>=t.startDate&&moment(t).date<=t.endDate?moment(t).date:t.startDate,plannedPhp:null,actualPhp:null,notes:'',stopId:''};
  const groups=[...new Set(expensesOf(t).map(x=>x.group||x.category))];
  openSheet({title:isNew?'New cost':'Edit cost',
    body:`<label class="field">What<input name="label" required value="${esc(e.label)}"></label>
    <div class="two"><label class="field">Category<input name="group" list="egroups" value="${esc(e.group||e.category)}"></label><label class="field">Day<select name="date"><option value="">Whole trip</option>${opt(daysOf(t).map((d,i)=>[d,`Day ${i+1} · ${dayName(d)}`]),e.date)}</select></label></div>
    <div class="two"><label class="field">Planned (₱)<input name="plannedPhp" type="number" inputmode="decimal" min="0" value="${esc(e.plannedPhp??'')}"></label><label class="field">Actual (₱)<input name="actualPhp" type="number" inputmode="decimal" min="0" value="${esc(e.actualPhp??'')}"></label></div>
    <label class="field">For stop<select name="stopId"><option value="">—</option>${opt(stopsOf(t).map(s=>[s.id,`${dayName(s.date)} ${s.time||''} · ${s.title}`]),e.stopId)}</select></label><label class="field">Notes<input name="notes" value="${esc(e.notes||'')}"></label>
    <datalist id="egroups">${groups.map(g=>`<option value="${esc(g)}">`).join('')}</datalist>`,
    footer:`${isNew?'':'<button class="btn danger" value="delete" formnovalidate>Delete</button>'}<span class="grow"></span><button class="btn teal" value="save">Save</button>`,
    onSubmit:async(fd,v)=>v==='delete'?commit(()=>remove('expense',e.id),'Cost removed'):commit(()=>put('expense',normalizeExpense({...e,...fd,date:fd.date||null,plannedPhp:num(fd.plannedPhp),actualPhp:num(fd.actualPhp),category:EXPENSE_CATEGORIES.includes(fd.group)?fd.group:e.category||'Other',amountPending:num(fd.plannedPhp)===null&&num(fd.actualPhp)===null},t)),'Cost saved')});
}
function bookingEditor(t,b){
  const isNew=!b;b=b||{id:uid(),name:'',placeId:null,checkIn:t.startDate,checkOut:t.endDate,status:'Booked',confirmation:'',amountPhp:null,notes:''};const docs=[...(b.keepItDocuments||[])];
  const draw=()=>openSheet({title:isNew?'New booking':'Edit booking',
    body:`<label class="field">Name<input name="name" required value="${esc(b.name)}"></label><div class="two"><label class="field">From<input name="checkIn" type="date" value="${esc(b.checkIn)}"></label><label class="field">To<input name="checkOut" type="date" value="${esc(b.checkOut)}"></label></div>
    <div class="three"><label class="field">Status<input name="status" value="${esc(b.status)}"></label><label class="field">Reference<input name="confirmation" value="${esc(b.confirmation)}"></label><label class="field">Amount (₱)<input name="amountPhp" type="number" min="0" value="${esc(b.amountPhp??'')}"></label></div>
    <label class="field">Place<select name="placeId"><option value="">—</option>${opt(of('place').map(p=>[p.id,p.name]),b.placeId)}</select></label><label class="field">Notes<textarea name="notes">${esc(b.notes)}</textarea></label>${attachmentsHtml(docs)}`,
    footer:`${isNew?'':'<button class="btn danger" value="delete" formnovalidate>Delete</button>'}<span class="grow"></span><button class="btn teal" value="save">Save</button>`,
    onAction:async(act,el)=>{Object.assign(b,Object.fromEntries(new FormData(sheetForm)));await attachmentAction(act,el,docs,draw)},
    onSubmit:async(fd,v)=>{const list=(t.bookings||[]).filter(x=>x.id!==b.id);if(v!=='delete')list.push({...b,...fd,amountPhp:num(fd.amountPhp),keepItDocuments:docs});
      return commit(()=>saveTrip(t,{bookings:list}),v==='delete'?'Booking removed':'Booking saved')}});
  draw();
}
function tripEditor(t){
  const isNew=!t;t=t||{title:'',startDate:tripDateAt(new Date(),'Asia/Manila'),endDate:tripDateAt(new Date(),'Asia/Manila'),subtitle:'',departFrom:''};
  openSheet({title:isNew?'New trip':'Trip details',
    body:`<label class="field">Trip name<input name="title" required value="${esc(t.title)}"></label><label class="field">Who and what<input name="subtitle" value="${esc(t.subtitle||'')}" placeholder="Family of three; beach and seafood"></label>
    <div class="three"><label class="field">Start<input name="startDate" type="date" required value="${esc(t.startDate)}"></label><label class="field">End<input name="endDate" type="date" required value="${esc(t.endDate)}"></label><label class="field">Leaving from<input name="departFrom" value="${esc(t.departFrom||'')}"></label></div>
    <label class="field">Time zone <small class="muted">(sets “Today” and “now” during the trip)</small><input name="timezone" list="tzlist" value="${esc(t.timezone||'Asia/Manila')}" autocomplete="off"></label>
    <datalist id="tzlist">${(()=>{try{return Intl.supportedValuesOf('timeZone')}catch{return ['Asia/Manila','Asia/Tokyo','Asia/Singapore','Asia/Hong_Kong','Asia/Seoul','Europe/London','America/Los_Angeles']}})().map(z=>`<option value="${esc(z)}">`).join('')}</datalist>
    <label class="field">Trip notes<textarea name="notes" rows="6" placeholder="Open decisions, contacts, reminders">${esc(t.notes||'')}</textarea></label>
    ${isNew?'':`<div><b>Share and export</b><p class="small muted" style="margin:4px 0 8px">The Excel file uses the same layout as the import, so it can be edited and imported again.</p>
    <div class="row"><button class="btn sm teal" data-sact="package">Trip package (PDF)</button><button class="btn sm" data-sact="share-itinerary">Share itinerary</button><button class="btn sm" data-sact="export-xlsx">Excel file</button><button class="btn sm" data-sact="export-keepit">Save Excel to KeepIt</button></div></div>`}`,
    onAction:async(act,b)=>act==='package'?packageSheet(t):shareOrExport(t,act,b),
    footer:`${isNew?'':'<button class="btn danger" value="delete" formnovalidate>Delete trip</button>'}<span class="grow"></span><button class="btn teal" value="save">Save</button>`,
    onSubmit:async(fd,v)=>{
      if(v==='delete'){if(!confirm(`Delete “${t.title}” with all its stops, packing and costs? This cannot be undone.`))return false;
        const row=rowOf('trip',t.id);const ok=await commit(()=>guardedDeleteTrip(state.db,t.id,{expectedEpoch:state.meta.epoch,expectedWorkspaceRevision:state.meta.revision,expectedTripRevision:revisionFor(row)}),'Trip deleted');if(ok)location.hash='#trips';return ok}
      let saved;const ok=await commit(async()=>{saved=normalizeTrip({...t,...fd});await put('trip',saved)},isNew?'Trip created':'Trip saved');
      if(ok&&isNew)location.hash=link(saved,'plan');return ok}});
}

/* ---------- Share and export ---------- */
function tripBundle(t){return {trip:t,stops:stopsOf(t),places:of('place'),packing:packingOf(t),expenses:expensesOf(t)}}
function saveBlob(blob,filename){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000)}
/* ---------- Trip information package (PDF) ---------- */
// Choose what goes in, then the print sheet saves it as a PDF (Share → Save to Files on iPad and iPhone).
function packageSheet(t,{day=''}={}){
  const days=daysOf(t),pick=state.ui.packageSections?new Set(state.ui.packageSections):new Set(PACKAGE_SECTIONS.map(s=>s[0]));
  openSheet({title:day?'Day as PDF':'Trip package (PDF)',
    body:`<p class="small muted" style="margin:0">Everything in the trip as a PDF file: saved in KeepIt, and ready to share or save to Files. Links stay tappable.</p>
    <label class="field">Days<select name="day"><option value="">The whole trip (${days.length} days)</option>${opt(days.map((d,i)=>[d,`Day ${i+1} only · ${dayName(d)}`]),day)}</select></label>
    <fieldset class="field" style="border:0;padding:0;margin:0"><legend class="small muted">Include</legend>${PACKAGE_SECTIONS.map(([k,l])=>`<label class="row" style="gap:8px;margin:4px 0"><input type="checkbox" name="s-${k}" ${pick.has(k)?'checked':''} style="width:20px;height:20px">${esc(l)}</label>`).join('')}
    <p class="small muted" style="margin:4px 0 0">For a single day, the trip-wide pages (things to bring, budget, bookings, notes) are left out.</p></fieldset>
    <label class="field">Paper (landscape, like the iPad)<select name="paper">${opt([['A4','A4'],['A3','A3 (large print)'],['Letter','US Letter']],['A4','A3','Letter'].includes(state.ui.packagePaper)?state.ui.packagePaper:'A4')}</select></label>`,
    footer:`<span class="grow"></span><button class="btn teal" value="make">Make PDF</button>`,
    onSubmit:async fd=>{const sections=new Set(PACKAGE_SECTIONS.map(s=>s[0]).filter(k=>fd['s-'+k]==='on'));if(!sections.size){toast('Choose at least one part.',true);return false}
      state.ui.packageSections=[...sections];state.ui.packagePaper=fd.paper;keepUi();sheet.close();makePackage(t,{day:fd.day,sections,paper:fd.paper});return false}});
}
// A real PDF file (the print sheet does not open inside the Home Screen app): kept in KeepIt, then shared or opened.
async function makePackage(t,options){
  // Photos attached to stops come from this device's cache (or KeepIt), as JPEG for the PDF.
  const photo=async ref=>{const u=await thumbUrl(ref,640);if(!u)return null;const img=await createImageBitmap(await (await fetch(u)).blob());
    const c=document.createElement('canvas'),k=Math.min(1,800/Math.max(img.width,img.height));c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);c.getContext('2d').drawImage(img,0,0,c.width,c.height);return c.toDataURL('image/jpeg',0.8)};
  const name=`${t.title.replace(/[\\/:*?"<>|]+/g,'-').slice(0,80).trim()||'Trip'} · ${options.day?dayName(options.day):'trip package'}.pdf`;
  toast('Making the PDF…');let file,saved=null,why='';
  // Roads saved for offline use, for the map page when street tiles cannot load.
  const roads=async b=>{const hit=x=>x.minLat<=b.maxLat&&x.maxLat>=b.minLat&&x.minLng<=b.maxLng&&x.maxLng>=b.minLng,out=[];
    for(const m of (state.atlases||[]).filter(m=>hit(m.bounds))){const want=m.tiles.filter(d=>!d.bounds||hit(d.bounds));
      for(const row of await getAtlasTiles(state.db,m.id,want))for(const f of row?.features||[])for(const g of f.groups||[]){out.push({kind:f.kind,coords:g.coords});if(out.length>40000)return out}}
    return out};
  try{const blob=await makePackagePdf(tripBundle(t),options,{photo,roads});file=new File([blob],name,{type:'application/pdf'})}
  catch(e){toast(e.message||'The PDF could not be made.',true);return}
  if(bridge()?.addFile){try{saved=await bridge().addFile(file,{title:name})}catch(e){why=e.message||'KeepIt did not take the file.'}}else why='Open TravelIt from KeepIt to keep a copy there.';
  const url=URL.createObjectURL(file),kb=Math.max(1,Math.round(file.size/1024));
  openSheet({title:'PDF ready',
    body:`<p style="margin:0"><b>${esc(name)}</b><br><span class="small muted">${kb>1024?(kb/1024).toFixed(1)+' MB':kb+' KB'}</span></p>
    <p class="small" style="margin:0">${saved?`A copy is saved in your KeepIt library as “${esc(saved.title)}” (search KeepIt for it; it syncs to OneDrive).`:`Not saved in KeepIt: ${esc(why)}`}</p>`,
    footer:`<button class="btn" value="print" formnovalidate>Print instead</button><a class="btn" href="${url}" target="_blank" rel="noopener">Open</a><span class="grow"></span><button class="btn teal" value="share">Share or save to Files</button>`,
    onSubmit:async(fd,v)=>{
      if(v==='print'){sheet.close();const map={overview:'cover',packing:'packing'};printPackage(t,{...options,paper:options.paper==='A3'?'A4':options.paper,sections:new Set([...options.sections].map(x=>map[x]||x))});return false}
      if(v==='share'){if(navigator.canShare?.({files:[file]})){await navigator.share({files:[file],title:name}).catch(e=>{if(e.name!=='AbortError')toast(e.message,true)})}else{saveBlob(file,name);toast('PDF downloaded')}return false}
      return false}});
  sheet.addEventListener('close',()=>setTimeout(()=>URL.revokeObjectURL(url),60000),{once:true});
}
function printPackage(t,options){
  const root=$('#print-package');root.innerHTML=tripPackageHtml(tripBundle(t),options);
  const title=document.title;document.title=`${t.title}${options.day?' · '+dayName(options.day):''} · TravelIt`.replace(/[\\/:*?"<>|]+/g,'-');
  const done=()=>{document.title=title;root.innerHTML='';removeEventListener('afterprint',done)};addEventListener('afterprint',done);
  setTimeout(()=>{try{window.print()}catch{toast('Printing is not available here.',true);done()}},60);
}
async function shareOrExport(t,act,button){
  try{
    if(act==='export-xlsx'){const {blob,filename}=exportTripWorkbook(tripBundle(t));saveBlob(blob,filename);toast('Excel file ready')}
    if(act==='export-keepit'){if(!bridge()?.addFile)throw Error('Open TravelIt from KeepIt to save files there.');button.disabled=true;
      const {blob,filename}=exportTripWorkbook(tripBundle(t));await bridge().addFile(new File([blob],filename,{type:blob.type}),{title:filename});toast('Excel file saved in KeepIt')}
    if(act==='share-itinerary'){const b=tripBundle(t),file=new File([itineraryHtml(b)],`${t.title.replace(/[^\w\- ]+/g,'').trim()||'Trip'} itinerary.html`,{type:'text/html'});
      if(navigator.canShare?.({files:[file]}))await navigator.share({files:[file],title:t.title,text:`${t.title} · itinerary`}).catch(e=>{if(e.name!=='AbortError')throw e});
      else{saveBlob(file,file.name);toast('Itinerary saved. Send the file to family; it opens in any browser.')}}
  }catch(e){toast(e.message,true)}finally{if(button)button.disabled=false}
}

/* ---------- Import ---------- */
async function importWorkbook(file){
  try{
    const r=readTripWorkbook(new Uint8Array(await file.arrayBuffer()));
    if(trips().some(t=>t.title===r.trip.title&&t.startDate===r.trip.startDate)&&!confirm(`“${r.trip.title}” starting ${dayName(r.trip.startDate)} already exists. Import another copy?`))return;
    const c=r.report.counts;
    if(!confirm(`Import “${r.trip.title}”, ${dayName(r.trip.startDate)} – ${dayName(r.trip.endDate)}?\n\n${c.stops} stops · ${c.places} places · ${c.packing} packing items · ${c.expenses} costs · ${c.bookings} bookings${c.shopping?` · ${c.shopping} shopping items`:''}${r.report.warnings.length?'\n\nNotes:\n'+r.report.warnings.slice(0,5).join('\n'):''}`))return;
    // Trip first, then the records that refer to it.
    await put('trip',r.trip);await load();
    for(const p of r.places){await put('place',p)}await load();
    for(const s of r.stops)await put('stop',s);
    for(const p of r.packing)await put('packing',p);
    for(const e of r.expenses)await put('expense',e);
    await load();location.hash=link(r.trip,'plan');render();notifyHost('travelit-workspace-change');toast(`Imported ${c.stops} stops`);
  }catch(e){await load().catch(()=>{});render();toast(e.message||'This workbook could not be imported.',true)}
}

/* ---------- Events ---------- */
let journalTimer;
document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-act]');if(!el||el.closest('#sheet'))return;
  const a=el.dataset.act,id=el.dataset.id,t=route().trip;
  if(['INPUT','TEXTAREA','SELECT'].includes(el.tagName)&&a!=='pack-toggle')return;
  if(el.tagName==='BUTTON'||el.tagName==='A')e.preventDefault();
  if(a==='new-trip')tripEditor();
  else if(a==='edit-trip')tripEditor(t);
  else if(a==='package'&&t)packageSheet(t,{day:el.dataset.day||''});
  else if(a==='import-xlsx'){const i=$('#pick-xlsx');i.value='';i.onchange=()=>i.files[0]&&importWorkbook(i.files[0]);i.click()}
  else if(a==='offline'){el.disabled=true;el.textContent='Saving…';
    try{const r=await prepareOfflineShell({scope:new URL('./',location.href).href});toast(r.ready?'TravelIt will open without signal on this device. Open the Map once online to keep its street map.':r.reason,!r.ready)}catch(err){toast(err.message,true)}finally{el.disabled=false;el.textContent='Save for offline'}}
  else if(a==='save-trip-maps'){el.disabled=true;try{await saveTripMaps(t,el)}finally{if(el.isConnected){el.disabled=false;el.textContent='Save offline maps for this trip'}}}
  else if(a==='remove-atlas'){const m=state.atlases.find(x=>x.id===id);if(!m||!confirm(`Remove the offline map “${m.name}” from this device?`))return;
    const {mapRevision}=await getWorkspaceMetadata(state.db);await commit(()=>deleteAtlasRegion(state.db,m,{expectedMapRevision:mapRevision}),'Offline map removed')}
  else if(a==='late')shiftDay(t,el.dataset.day,el.dataset.from,Number(el.dataset.min));
  else if(a==='late-undo')undoShift(t);
  else if(a==='late-open'){state.ui.lateOpen=state.ui.lateOpen===el.dataset.day?null:el.dataset.day;keepUi();render()}
  else if(a==='map-full')toggleMapFull();
  else if(a==='map-save-view'){el.disabled=true;try{await saveViewOffline(t)}finally{if(el.isConnected)el.disabled=viewSaving}}
  else if(a==='map-save-resume'){$('#view-resume').hidden=true;await saveViewOffline(t,{resume:true})}
  else if(a==='map-save-forget'){setViewJob(null);resumeBanner()}
  else if(a==='new-stop')newStopInline(t,el.dataset.day);
  else if(a==='edit-stop'){if(state.ui.editStop&&state.ui.editStop!==id)await flushEdit();openStop(t,id)}
  else if(a.startsWith('ed-'))editAction(a,el,t);
  else if(a==='jump-day'&&$('.spreads')){showDay(el.dataset.day,true)}
  else if(a==='jump-day'||a==='jump-stop'){const n=document.getElementById(a==='jump-day'?'day-'+el.dataset.day:'stop-'+id);n?.scrollIntoView({block:a==='jump-day'?'start':'center',behavior:'smooth'});if(a==='jump-stop'){n?.classList.add('flash');setTimeout(()=>n?.classList.remove('flash'),1200)}}
  else if(a==='toggle-done'){const s=of('stop').find(x=>x.id===id);commit(()=>saveStop(t,{...s,done:!s.done}),s.done?'Marked not done':'Marked done')}
  else if(a==='plan-view'){state.ui.planView=el.dataset.v;keepUi();render()}
  else if(a==='map-day'){state.ui.mapDay=el.dataset.d;state.ui.mapSel=null;keepUi();render()}
  else if(a==='map-select'&&!e.target.closest('a,button')){state.ui.mapSel=id;keepUi();render()}
  else if(a==='pin-place'){state.ui.pinFor=id;keepUi();render();toast('Tap the map to place the pin')}
  else if(a==='cancel-pin'){state.ui.pinFor=null;keepUi();render()}
  else if(a==='edit-place')placeEditor(id?placeById(id):null);
  else if(a==='edit-booking')bookingEditor(t,(t.bookings||[]).find(b=>b.id===id));
  else if(a==='edit-pack')packEditor(t,packingOf(t).find(p=>p.id===id));
  else if(a==='pack-toggle'){const p=packingOf(t).find(x=>x.id===id);commit(()=>put('packing',normalizePacking({...p,packed:el.checked},t)))}
  else if(a==='pack-owner'){state.ui.packOwner=el.dataset.o;keepUi();render()}
  else if(a==='edit-expense')expenseEditor(t,expensesOf(t).find(x=>x.id===id));
  else if(a==='shop-all'){state.ui.shopAll=!state.ui.shopAll;keepUi();render()}
  else if(a==='open-ref')openRef(JSON.parse(el.dataset.ref));
  else if(a==='quick-add')openQuick(t,el.dataset.id);
  else if(a==='quick-close'){quickFiles.forEach(f=>URL.revokeObjectURL(f.url));quickFiles=[];document.querySelector('.qc')?.remove()}
  else if(a==='quick-drop'){const [f]=quickFiles.splice(+el.dataset.i,1);if(f)URL.revokeObjectURL(f.url);quickPreview()}
  else if(a==='quick-save')saveQuick(t);
  else if(a==='light'){const st=el.closest('.dayc-stage'),on=st.classList.contains('lit')&&st.querySelector('.unit.on')?.dataset.id===id;lightStop(st,on?null:id)}
  else if(a==='gallery'){const s=of('stop').find(x=>x.id===id);if(!s)return;document.querySelector('.gallery-view')?.remove();document.body.insertAdjacentHTML('beforeend',galleryHtml(s));const gv=document.querySelector('.gallery-view');hydrateThumbs(gv);gv.scrollTop=0;gv.querySelector('[data-act=gallery-close]').focus({preventScroll:true})}
  else if(a==='gallery-close')document.querySelector('.gallery-view')?.remove();
  else if(a==='sim'){state.ui.sim={trip:t.id,date:$('#sim-day').value,time:$('#sim-time').value||'10:00'};keepUi();render()}
  else if(a==='sim-live'){state.ui.sim=null;keepUi();render()}
  else if(a==='journal-note')journalToNote(t,el.dataset.day);
  else if(a==='journal-sketch'){
    const d=el.dataset.day;if(!bridge()?.sketch)return toast('Open TravelIt from KeepIt to sketch.',true);
    try{toast('Draw in KeepIt’s sketchbook, then tap Done.');const ref=await bridge().sketch({title:`${t.title} · ${dayName(d)} sketch`});if(!ref)return;
      const fresh=tripById(t.id),j=[...(fresh.journal||[])],entry=j.find(x=>x.date===d)||{date:d,text:''};
      commit(()=>saveTrip(fresh,{journal:[...j.filter(x=>x.date!==d),{...entry,keepItDocuments:[...(entry.keepItDocuments||[]),refOf(ref)]}]}),'Sketch added to the journal')}catch(err){toast(err.message,true)}}
  else if(a==='journal-photo'||a==='journal-attach'){
    const d=el.dataset.day,j=[...(t.journal||[])],entry=j.find(x=>x.date===d)||{date:d,text:''},docs=[...(entry.keepItDocuments||[])];
    if(!bridge())return toast('Open TravelIt from KeepIt to add photos.',true);
    if(a==='journal-photo'){const f=await pickPhoto();if(!f)return;try{toast('Saving photo to KeepIt…');docs.push(refOf(await bridge().addFile(f,{title:f.name})))}catch(err){return toast(err.message,true)}
      commit(()=>saveTrip(t,{journal:[...j.filter(x=>x.date!==d),{...entry,keepItDocuments:docs}]}),'Photo added to the journal')}
    else{const save=()=>commit(()=>saveTrip(t,{journal:[...j.filter(x=>x.date!==d),{...entry,keepItDocuments:docs}]}),'Journal updated');
      openSheet({title:'Attach to '+dayName(d),body:attachmentsHtml(docs),footer:'<span class="grow"></span><button class="btn teal" value="save">Done</button>',onAction:async(act,b)=>{await attachmentAction(act,b,docs,()=>{$('#att-list').outerHTML=new DOMParser().parseFromString(attachmentsHtml(docs),'text/html').querySelector('#att-list').outerHTML;hydrateThumbs(sheetForm)})},onSubmit:save});}
  }
});
$('#sync').addEventListener('click',e=>toast(e.currentTarget.title||'Sync status',e.currentTarget.dataset.state==='warn'));
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.querySelector('.qc')){document.querySelector('[data-act=quick-close]')?.click();return}if(e.key==='Escape'&&document.querySelector('.gallery-view')){document.querySelector('.gallery-view').remove();return}if(e.key==='Escape'&&state.ui.mapFull&&!sheet.open){toggleMapFull(false);return}if(e.key==='Escape'&&state.ui.editStop&&!sheet.open&&e.target.closest?.('form.ed')){$('form.ed [data-act=ed-close]')?.click();return}if((e.key==='Enter'||e.key===' ')&&e.target.matches('.what[data-act],.tc-body[data-act]')){e.preventDefault();e.target.click()}});
document.addEventListener('change',e=>{
  const el=e.target,t=route().trip;if(!t||el.closest('#sheet'))return;
  if(el.dataset.act==='actual'){const x=expensesOf(t).find(v=>v.id===el.dataset.id);commit(()=>put('expense',normalizeExpense({...x,actualPhp:num(el.value),amountPending:x.plannedPhp===null&&num(el.value)===null},t)),'Actual saved')}
  if(el.dataset.act==='shop'){const list=(t.shopping||[]).map(x=>x.id===el.dataset.id?{...x,[el.dataset.f]:num(el.value)}:x);commit(()=>saveTrip(t,{shopping:list}))}
});
document.addEventListener('input',e=>{
  const ed=e.target.dataset?.ed;
  if(ed==='title'||ed==='notes'){const t=route().trip,id=e.target.closest('form.ed')?.dataset.stop;if(ed==='notes'){e.target.style.height='auto';e.target.style.height=e.target.scrollHeight+'px'}
    if(t&&id&&(ed!=='title'||e.target.value.trim()))queueTextSave(t,id,ed,e.target.value);return}
});
document.addEventListener('change',e=>{
  const ed=e.target.dataset?.ed,t=route().trip,id=e.target.closest('form.ed')?.dataset.stop;if(!ed||!t||!id||ed==='title'||ed==='notes')return;
  if(ed==='ripple'){state.ui.ripple=e.target.checked;keepUi();return}
  const v=e.target.type==='checkbox'?e.target.checked:e.target.value;
  if(ed==='time'&&!v)return;
  changeStop(t,id,{[ed]:ed==='placeId'?v||null:v},ed==='done'?(v?'Marked done':'Marked not done'):'Saved');
});
document.addEventListener('input',e=>{
  const el=e.target;if(el.dataset.act!=='journal-text')return;el.style.height='auto';el.style.height=el.scrollHeight+'px';const t=route().trip,d=el.dataset.day;
  clearTimeout(journalTimer);journalTimer=setTimeout(async()=>{const fresh=tripById(t.id),j=[...(fresh.journal||[])],entry=j.find(x=>x.date===d)||{date:d};
    try{await saveTrip(fresh,{journal:[...j.filter(x=>x.date!==d),{...entry,text:el.value}]});await load();notifyHost('travelit-workspace-change');toast('Journal saved')}catch(err){toast(err.message,true)}},900);
});
document.addEventListener('submit',e=>{
  const f=e.target;if(f.closest('#sheet'))return;e.preventDefault();const t=route().trip,fd=Object.fromEntries(new FormData(f));
  if(f.dataset.form==='spend'){const mo=moment(t),date=mo.date>=t.startDate&&mo.date<=t.endDate?mo.date:null,cur=stopsOf(t).find(s=>s.date===mo.date&&s.time&&mins(s.time)<=mo.m&&mo.m<mins(s.time)+(s.durationMinutes||0));
    commit(()=>put('expense',normalizeExpense({label:fd.note||fd.group,group:fd.group,category:EXPENSE_CATEGORIES.includes(fd.group)?fd.group:'Other',date,actualPhp:Number(fd.amt),plannedPhp:null,stopId:cur?.id||''},t)),`${peso(fd.amt)} added`)}
  if(f.dataset.form==='journal-line'&&fd.line){const d=f.dataset.day,j=[...(t.journal||[])],entry=j.find(x=>x.date===d)||{date:d,text:''};
    commit(()=>saveTrip(t,{journal:[...j.filter(x=>x.date!==d),{...entry,text:(entry.text?entry.text+'\n':'')+fd.line}]}),'Added to the journal')}
});
addEventListener('hashchange',()=>{render();scrollTo(0,0)});
const net=()=>{$('#net').hidden=navigator.onLine!==false};addEventListener('online',net);addEventListener('offline',net);
addEventListener('online',()=>setTimeout(flushOutbox,1500));setInterval(flushOutbox,60000);setTimeout(flushOutbox,3000);
// Another TravelIt tab (classic view) may have changed the same records.
document.addEventListener('visibilitychange',async()=>{if(document.visibilityState==='visible'&&!sheet.open&&!document.querySelector('.qc')){await load();render();flushOutbox()}});

async function captureWorkspace({opening=false}={}){
  if(!state.db)throw Error('TravelIt is still opening.');
  if(sheet.open&&!opening)throw Error('Save or close the current TravelIt edit first.');
  const {epoch,revision}=await getWorkspaceMetadata(state.db),{records}=await allData(state.db);
  const snapshot=await createBackup({records,outbox:[]},'2000-01-01T00:00:00.000Z');
  return {title:'TravelIt workspace',identity:epoch||'travelit-initial',token:{epoch,revision},payload:JSON.stringify(snapshot),empty:records.length===0};
}
async function allMaps(){return [...await listMapPacks(state.db),...await listAtlasRegions(state.db)]}
window.keepItAppFiles=Object.freeze({
  capture:captureWorkspace,
  syncStatus(message){const el=$('#sync');if(!el)return;el.textContent=/saved in keepit|up to date|verified/i.test(message)?'Synced':/waiting|pending|saving/i.test(message)?'Sync pending':/opened|updated/i.test(message)?'Updated':'Sync';el.title=message;el.hidden=false;
    el.dataset.state=/synced|saved in keepit|up to date|verified/i.test(message)?'ok':/reconnect|review|trash|another|different/i.test(message)?'warn':'wait'},
  async open(payload,expected){
    const current=await captureWorkspace({opening:true});
    if(!expected||current.token.epoch!==expected.epoch||current.token.revision!==expected.revision)throw Error('The local TravelIt workspace changed. Review it before switching files.');
    if(sheet.open)sheet.close();
    await restore(state.db,JSON.parse(payload),{expectedWorkspaceRevision:expected.revision});await load();render();toast('Trips updated from KeepIt');
    return captureWorkspace();
  },
  async listMaps(){return (await allMaps()).map(({id,name})=>({id,name}))},
  async captureMap(id){const map=(await allMaps()).find(m=>m.id===id);if(!map)throw Error('The map was removed from this device.');
    if(!map.regionAtlas)return JSON.stringify({schema:'travelit-map-file-v1',pack:await portableMapExport(map)});
    const atlas=await inspectInstalledAtlas(map,d=>getAtlasTiles(state.db,map.id,d),{exportPayload:true});
    return JSON.stringify({schema:'travelit-map-file-v1',atlas:atlas.payload})},
  async installMap(payload){const content=JSON.parse(payload);if(content.schema!=='travelit-map-file-v1')throw Error('Invalid TravelIt offline map.');
    const maps=await allMaps(),{mapRevision}=await getWorkspaceMetadata(state.db),prepared=content.atlas&&await prepareRegionAtlas(content.atlas),pack=prepared?.manifest||await portableMapImport(content.pack);
    if(maps.some(m=>m.contentSha256===pack.contentSha256))return;
    if(prepared)await putAtlasRegion(state.db,pack,prepared.tiles,{expectedMapRevision:mapRevision,rejectExisting:true});
    else{pack.id=crypto.randomUUID();pack.importedAt=new Date().toISOString();await putMapPack(state.db,pack,{expectedMapRevision:mapRevision,rejectExisting:true})}
    await load();render()}
});
// KeepIt's notes bar asks TravelIt for its records through these hooks, as with the classic view.
let markReady;const storageReady=new Promise(ok=>markReady=ok);
window.travelItOwnedHooks=ownedTravelItHooks({ready:storageReady,getDB:()=>state.db,refresh:async()=>{await load();render()}});
(async()=>{
  try{state.db=await openDatabase(()=>location.reload());markReady();await load();net();render();document.documentElement.dataset.travelitTrips='ready'}
  catch(e){$('#view').innerHTML=`<div class="empty">TravelIt storage could not open: ${esc(e.message)}. Reload the page.</div>`}
})();

let wasWide=wideScreen();addEventListener('resize',()=>{if(wideScreen()!==wasWide){wasWide=wideScreen();if(route().tab==='plan')render()}});
