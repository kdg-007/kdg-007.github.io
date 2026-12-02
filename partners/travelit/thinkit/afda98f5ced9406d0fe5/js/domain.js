import {normalizeStopDependencies} from './trip-dependencies.js';
import '../../../../liveit/thinkit/connected-w18e-c15396/keepit-reference.js?v=1';
import {importMetadata} from './excel-metadata.js?v=excel-import-1';
import {normalizeKeepItAssociation,logicalAssociationKey} from './keepit-associations.js';
import {normalizeVehicle,normalizeExpense,normalizeLeg} from './trip-costs.js';
import {DISCOVERY_STAGES} from './travel-planning.js';
export const SCHEMA_VERSION = 6;
export const PLACE_CATEGORIES = ['Destination','Restaurant','Hotel','Beach','Attraction','Activity','Note','Other'];
export const STOP_KINDS = ['Activity','Travel','Meal','Hotel','Other'];
export const PACK_CATEGORIES = ['Essentials','Clothing','Personal care','Electronics','Family','Other'];
export const VALID_TYPES = ['place','trip','stop','packing','annotation','vehicle','expense','keepitAssociation'];
export const uid = () => globalThis.crypto?.randomUUID?.() || `id_${Date.now()}_${Math.random().toString(36).slice(2)}`;
export const cleanText = (v, max=280) => String(v ?? '').trim().slice(0,max);
export function validCoords(lat,lng){const valid=v=>(typeof v==='number'&&Number.isFinite(v))||(typeof v==='string'&&/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(v.trim()));return valid(lat)&&valid(lng)&&Number(lat)>=-90&&Number(lat)<=90&&Number(lng)>=-180&&Number(lng)<=180;}
export function normalizePlace(input, now = new Date().toISOString()){
  const name=cleanText(input.name,150), sourceUrl=cleanText(input.sourceUrl,2000);
  if(!name && !sourceUrl) throw Error('Enter a place name or a source link.');
  if(sourceUrl){try{const u=new URL(sourceUrl); if(!['https:','http:'].includes(u.protocol)) throw Error();}catch{throw Error('Source link must start with https:// or http://');}}
  const hasLat=String(input.lat??'').trim()!=='' || String(input.lng??'').trim()!=='';
  if(hasLat && !validCoords(input.lat,input.lng)) throw Error('Enter valid latitude AND longitude, or leave both empty.');
  if(input.stage!==undefined && !DISCOVERY_STAGES.includes(input.stage)) throw Error('Unknown discovery stage.');
  return {...(input.importSource!==undefined?{importSource:importMetadata(input.importSource,'source')}:{}),...(httpUrl(input.navigationUrl,'Navigation link')?{navigationUrl:httpUrl(input.navigationUrl,'Navigation link')}:{}),...(cleanText(input.coordinateStatus,80)?{coordinateStatus:cleanText(input.coordinateStatus,80)}:{}),...(cleanText(input.code,20)?{code:cleanText(input.code,20)}:{}),id:input.id||uid(),name:name||'Unidentified place', category:PLACE_CATEGORIES.includes(input.category)?input.category:'Other', stage:input.stage||'Idea', sourceUrl, lat:hasLat?Number(input.lat):null, lng:hasLat?Number(input.lng):null, notes:cleanText(input.notes,4000), createdAt:input.createdAt||now, updatedAt:now};
}
export const tripDocumentReferences=globalThis.LiveItKeepItReferences;
function normalizeTripDocuments(value){
  const documents=tripDocumentReferences.normalize(value);
  if(value?.some(link=>Object.keys(link).sort().join(',')!=='itemId,kind,scope,title'))throw Error('A trip document must contain only its KeepIt reference and display title.');
  return documents;
}
// Optional trip-workspace extensions. Each is stored only when present.
const httpUrl=(v,label)=>{const t=cleanText(v,2000);if(!t)return '';try{const u=new URL(t);if(!['https:','http:'].includes(u.protocol))throw Error();}catch{throw Error(label+' must start with https:// or http://');}return t;};
const dateOrEmpty=v=>validDate(v)?v:'';
const money=v=>{if(v===''||v===null||v===undefined)return null;const n=Number(v);if(!Number.isFinite(n)||n<0||n>1e9)throw Error('Amounts must be 0 or more.');return Math.round(n*100)/100;};
export function normalizeStopDocuments(value){return value===undefined?undefined:normalizeTripDocuments(value);}
function normalizeBookings(list){if(list===undefined)return undefined;if(!Array.isArray(list)||list.length>200)throw Error('Bookings must be a list.');
 return list.map(b=>{const name=cleanText(b.name,150);if(!name)throw Error('Booking name is required.');
  return {id:cleanText(b.id,80)||uid(),name,placeId:cleanText(b.placeId,80)||null,checkIn:dateOrEmpty(b.checkIn),checkOut:dateOrEmpty(b.checkOut),status:cleanText(b.status,80),confirmation:cleanText(b.confirmation,120),amountPhp:money(b.amountPhp),notes:cleanText(b.notes,1000),...(b.keepItDocuments?.length?{keepItDocuments:normalizeTripDocuments(b.keepItDocuments)}:{})};});}
function normalizeShopping(list){if(list===undefined)return undefined;if(!Array.isArray(list)||list.length>500)throw Error('Shopping list must be a list.');
 return list.map(x=>{const name=cleanText(x.name,120);if(!name)throw Error('Shopping item name is required.');
  return {id:cleanText(x.id,80)||uid(),name,group:cleanText(x.group,80),unit:cleanText(x.unit,20)||'kg',lowPhp:money(x.lowPhp),highPhp:money(x.highPhp),pricePhp:money(x.pricePhp),plannedQty:money(x.plannedQty),boughtQty:money(x.boughtQty),paidPhp:money(x.paidPhp),notes:cleanText(x.notes,500)};});}
function normalizeJournal(list){if(list===undefined)return undefined;if(!Array.isArray(list)||list.length>400)throw Error('Journal must be a list of days.');
 return list.filter(d=>validDate(d?.date)).map(d=>({date:d.date,text:cleanText(d.text,20000),...(d.keepItDocuments?.length?{keepItDocuments:normalizeTripDocuments(d.keepItDocuments)}:{}),...(d.note?{note:normalizeTripDocuments([d.note])[0]}:{})}));}
function tripExtras(input){const out={};
 const b=normalizeBookings(input.bookings);if(b?.length)out.bookings=b;
 const s=normalizeShopping(input.shopping);if(s?.length)out.shopping=s;
 const j=normalizeJournal(input.journal);if(j?.length)out.journal=j;
 const sub=cleanText(input.subtitle,200);if(sub)out.subtitle=sub;
 const ds=cleanText(input.departFrom,120);if(ds)out.departFrom=ds;
 return out;}
export function normalizeTrip(input,now=new Date().toISOString()){
  const title=cleanText(input.title,150);
  if(!title) throw Error('Trip name is required.');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate||'') || !/^\d{4}-\d{2}-\d{2}$/.test(input.endDate||'') || !validDate(input.startDate) || !validDate(input.endDate)) throw Error('Enter valid start and end dates.');
  if(input.endDate<input.startDate) throw Error('End date cannot precede start date.');
  const timezone=cleanText(input.timezone||'Asia/Manila',100);
  try{ new Intl.DateTimeFormat('en-US',{timeZone:timezone});}catch{throw Error('Unknown time zone.');}
  const documents=normalizeTripDocuments(input.keepItDocuments);
  const reserve=Number(input.fuelReservePct??10);if(!Number.isFinite(reserve)||reserve<0||reserve>50)throw Error('Fuel reserve must be 0–50%.');return {...(input.importReceipt!==undefined?{importReceipt:importMetadata(input.importReceipt,'trip')}:{}),...(documents.length?{keepItDocuments:documents}:{}),...tripExtras(input),id:input.id||uid(),title,startDate:input.startDate,endDate:input.endDate,timezone,vehicleId:input.vehicleId||null,fuelReservePct:reserve,notes:cleanText(input.notes,20000),createdAt:input.createdAt||now,updatedAt:now};
}
export function validDate(v){ const d=new Date(v+'T12:00:00Z');return /^\d{4}-\d{2}-\d{2}$/.test(v||'') && !Number.isNaN(d.getTime()) && d.toISOString().slice(0,10)===v;}
export function normalizeStop(input,trip,now=new Date().toISOString()){
  const title=cleanText(input.title,150),date=input.date;
  if(!title) throw Error('Activity title is required.');
  if(!validDate(date) || date<trip.startDate || date>trip.endDate) throw Error('Activity date must be within trip dates.');
  const time=String(input.time||'').trim();
  if(time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw Error('Start time must be HH:MM.');
  const duration=Number(input.durationMinutes||0);
  if(!Number.isInteger(duration)||duration<0||duration>10080) throw Error('Duration must be 0–10080 minutes.');
  const sortOrder=input.sortOrder===undefined||input.sortOrder===null?1000000:Number(input.sortOrder);
  if(!Number.isInteger(sortOrder)||sortOrder<0||sortOrder>100000000) throw Error('Invalid itinerary order.');
  return {...(input.importSource!==undefined?{importSource:importMetadata(input.importSource,'source')}:{}),...(input.dependencies!==undefined?{dependencies:normalizeStopDependencies(input.dependencies)}:{}),...(input.keepItDocuments?.length?{keepItDocuments:normalizeTripDocuments(input.keepItDocuments)}:{}),...(cleanText(input.priority,40)&&input.priority!=='Planned'?{priority:cleanText(input.priority,40)}:{}),...(input.done===true?{done:true}:{}),...(cleanText(input.activityType,40)?{activityType:cleanText(input.activityType,40)}:{}),...(cleanText(input.code,20)?{code:cleanText(input.code,20)}:{}),id:input.id||uid(),tripId:trip.id,placeId:input.placeId||null,title,date,time,durationMinutes:duration,kind:STOP_KINDS.includes(input.kind)?input.kind:'Activity',fixed:!!input.fixed,sortOrder,notes:cleanText(input.notes,2000),...normalizeLeg(input),createdAt:input.createdAt||now,updatedAt:now};
}
export function normalizePacking(input,trip,now=new Date().toISOString()){
  const label=cleanText(input.label,150),qty=Number(input.quantity??1);
  if(!label) throw Error('Packing item name is required.');
  if(!Number.isInteger(qty)||qty<1||qty>999) throw Error('Quantity must be 1–999.');
  return {...(cleanText(input.group,80)?{group:cleanText(input.group,80)}:{}),...(cleanText(input.unit,20)?{unit:cleanText(input.unit,20)}:{}),...(cleanText(input.notes,500)?{notes:cleanText(input.notes,500)}:{}),id:input.id||uid(),tripId:trip.id,label,category:PACK_CATEGORIES.includes(input.category)?input.category:'Other',quantity:qty,packed:!!input.packed,owner:cleanText(input.owner,80),createdAt:input.createdAt||now,updatedAt:now};
}
export function wazeUrl(place){if(place?.lat===null||place?.lng===null||!validCoords(place?.lat,place?.lng)) return null;return `https://waze.com/ul?ll=${encodeURIComponent(place.lat+','+place.lng)}&navigate=yes`;}
export function tripDateAt(date,timezone='Asia/Manila'){
  const parts=new Intl.DateTimeFormat('en-US',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:timezone}).formatToParts(date);
  const x=Object.fromEntries(parts.map(p=>[p.type,p.value]));return `${x.year}-${x.month}-${x.day}`;
}
export function conflicts(stops){
  const timed=stops.filter(s=>s.time && s.durationMinutes>0).map(s=>({...s,start:Number(s.time.slice(0,2))*60+Number(s.time.slice(3)),end:Number(s.time.slice(0,2))*60+Number(s.time.slice(3))+s.durationMinutes})).sort((a,b)=>a.date.localeCompare(b.date)||a.start-b.start);
  const result=[];
  for(let i=0;i<timed.length;i++)for(let j=i+1;j<timed.length&&timed[i].date===timed[j].date;j++){if(timed[j].start<timed[i].end) result.push({a:timed[i].id,b:timed[j].id,kind:'time-overlap'});}
  return result;
}
export function validateBackup(data){
  if(!data || data.format!=='travelit-local-backup' || ![1,2,3,4,5,SCHEMA_VERSION].includes(data.schemaVersion) || !Array.isArray(data.records) || !Array.isArray(data.outbox)) throw Error('Not a supported TravelIt backup.');
  if(data.records.length>150000||data.outbox.length>300000) throw Error('Backup exceeds safety limits.');
  const ids=new Set(),associationKeys=new Set();
  const tripMap=new Map(data.records.filter(r=>r?.type==='trip'&&r.data).map(r=>[r.id,r.data]));
  const vehicleMap=new Map(data.records.filter(r=>r?.type==='vehicle'&&r.data).map(r=>[r.id,r.data]));
  for(const r of data.records){
    if(!r||!VALID_TYPES.includes(r.type)||typeof r.id!=='string'||!r.id||r.key!==`${r.type}:${r.id}`||!r.data||r.data.id!==r.id||typeof r.data.updatedAt!=='string')throw Error('Backup contains an invalid record.');
    if(data.schemaVersion<3&&['vehicle','expense'].includes(r.type))throw Error('Legacy backup cannot contain new financial records.');
    if(data.schemaVersion<5&&r.type==='keepitAssociation')throw Error('Older backup cannot contain KeepIt associations.');
    if(data.schemaVersion<4&&r.type==='place'&&r.data.stage!==undefined)throw Error('Older backup cannot contain discovery stage.');
    if(data.schemaVersion<6&&(r.data.importReceipt!==undefined||r.data.importSource!==undefined))throw Error('Excel metadata requires backup schema 6.');
    const key=r.type+':'+r.id;if(ids.has(key))throw Error('Duplicate record found.');ids.add(key);
    try{
      if(r.type==='keepitAssociation'){const assoc=normalizeKeepItAssociation(r.data);const logical=logicalAssociationKey(assoc);if(associationKeys.has(logical))throw Error('Duplicate logical note association');associationKeys.add(logical);}
      if(r.type==='place')normalizePlace(r.data);
      if(r.type==='trip'){normalizeTrip(r.data);if(r.data.vehicleId&&!vehicleMap.has(r.data.vehicleId))throw Error('Vehicle reference missing');}
      if(r.type==='vehicle')normalizeVehicle(r.data);
      if(r.type==='expense'){const t=tripMap.get(r.data.tripId);if(!t)throw Error('Trip reference missing');normalizeExpense(r.data,t);}
      if(r.type==='stop'){const t=tripMap.get(r.data.tripId);if(!t)throw Error('Trip reference missing');normalizeStop(r.data,t);}
      if(r.type==='packing'){const t=tripMap.get(r.data.tripId);if(!t)throw Error('Trip reference missing');normalizePacking(r.data,t);}
      if(r.type==='annotation'){if(data.schemaVersion===1)throw Error('Legacy backup cannot contain annotations.');const a=r.data;if(!['pin','line','area'].includes(a.kind)||!Array.isArray(a.points)||!a.label||a.points.length>(200)||a.points.length<(a.kind==='pin'?1:a.kind==='line'?2:3)||(a.kind==='pin'&&a.points.length!==1)||a.points.some(p=>!validCoords(p.lat,p.lng)))throw Error('Invalid map annotation');if(a.tripId&&!tripMap.has(a.tripId))throw Error('Annotation trip reference missing');}
    }catch{throw Error(`Backup record is invalid: ${r.type}`);}
  }
  const cmds=new Set();for(const o of data.outbox){
    if(!o||typeof o.commandId!=='string'||!o.commandId||cmds.has(o.commandId)||!VALID_TYPES.includes(o.entityType)||typeof o.entityId!=='string'||!['upsert','delete'].includes(o.verb)||o.state!=='LOCAL_ONLY_ADAPTER_NOT_CONNECTED')throw Error('Backup contains invalid command history.');
    cmds.add(o.commandId);
  }
  return true;
}
