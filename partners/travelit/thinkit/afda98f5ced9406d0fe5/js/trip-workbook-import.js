/** Reads a whole TravelIt workbook (Activity plus the optional Location Register,
 * Activity Links, Packing List, Cost Estimate, Hotels & Bookings, shopping and
 * Trip Summary sheets) into normalized TravelIt records. Pure: no storage. */
import {readExcelWorkbook} from './excel-reader.js';
import {excelDate} from './excel-import-plan.js';
import {normalizeTrip,normalizePlace,normalizeStop,normalizePacking,validCoords} from './domain.js';
import {normalizeExpense,EXPENSE_CATEGORIES} from './trip-costs.js';

const clean=v=>v===null||v===undefined?'':String(v).trim();
// Workbooks are written by people: a title banner may sit above the header row, and columns go by
// several names ("Details / contingency" for Notes, "Estimated cost (₱)" for Planned PHP …).
const key=h=>clean(h).toLowerCase().replace(/\s+/g,' ');
const ALIASES={
  activity:{'details / contingency':'Notes','details':'Notes','description':'Notes','remarks':'Notes','start time':'Start','time':'Start','activity type':'Type','title':'Activity'},
  summary:{'date / metric':'Metric','item':'Metric','plan / value':'Value','status / instruction':'Notes'},
  places:{'map link':'Navigation URL','navigation link':'Navigation URL','coordinate source url':'Source URL','source':'Source URL','navigation note':'Pin note','lat':'Latitude','lng':'Longitude','lon':'Longitude','name':'Place'},
  costs:{'estimated cost (₱)':'Planned PHP','estimated cost':'Planned PHP','planned':'Planned PHP','planned (₱)':'Planned PHP','budget':'Planned PHP','budget (₱)':'Planned PHP','confirmed paid (₱)':'Actual PHP','paid (₱)':'Actual PHP','paid':'Actual PHP','actual':'Actual PHP','actual (₱)':'Actual PHP','item / basis':'Item'},
  bookings:{'reservation / service':'Property','name':'Property','hotel':'Property','details to confirm':'Notes','date(s)':'Dates','dates':'Dates','budget (₱)':'Budget'},
};
const KNOWN=new Set(['code','activity','date','start','finish','end','duration','type','place id','notes','priority','metric','value','place','latitude','longitude','category','item','unit','quantity','owner','status','property','check-in','check-out','confirmation','planned php','actual php','activity code','navigation url','source url','coordinate status','pin note','item id',...Object.values(ALIASES).flatMap(Object.keys)]);
/** The header is whichever of the opening rows names the most known columns, so a title banner above it is skipped. */
function table(sheet,aliases={}){
  if(!sheet?.rows?.length)return [];
  // Score the opening rows by how many cells are known column names; banners and data rows score low.
  const known=r=>Object.values(r.cells).filter(c=>typeof c.value==='string'&&KNOWN.has(key(c.value))).length;
  const scores=sheet.rows.slice(0,8).map(known),best=Math.max(...scores);
  const at=best>=2?scores.indexOf(best):0;
  const head=sheet.rows[at],rows=sheet.rows.slice(at+1);
  const cols=Object.entries(head.cells).map(([c,cell])=>[c,clean(cell.value)]).filter(([,h])=>h).map(([c,h])=>[c,aliases[key(h)]||h]);
  return rows.map(r=>{const o={};for(const [c,h] of cols){const cell=r.cells[c];o[h]=cell?cell.value:null;o[h+'#format']=cell?.format||'';o[h+'#formula']=cell?.formula||'';}return o;})
    .filter(o=>cols.some(([,h])=>clean(o[h])!==''));
}
const sheetLike=(wb,...names)=>wb.sheets.find(s=>names.some(n=>s.name.trim().toLowerCase()===n.toLowerCase()));
const toDate=(v,wb)=>{if(typeof v==='number')return excelDate(v,wb.date1904);const t=clean(v);return /^\d{4}-\d{2}-\d{2}/.test(t)?t.slice(0,10):'';};
const toTime=v=>{if(typeof v==='number'){const m=Math.round((v%1)*1440);return `${String(Math.floor(m/60)%24).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;}const t=clean(v).match(/^(\d{1,2}):(\d{2})/);return t?`${t[1].padStart(2,'0')}:${t[2]}`:'';};
const toMinutes=v=>{if(typeof v==='number')return Math.round(v*1440);const t=clean(v).match(/^(\d+):(\d{2})/);return t?Number(t[1])*60+Number(t[2]):0;};
const num=v=>{if(v===null||v===undefined||clean(v)==='')return null;const n=Number(v);return Number.isFinite(n)?n:null;};
const KIND={Meal:'Meal',Transport:'Travel',Travel:'Travel',Hotel:'Hotel','Prep/Admin':'Other',Tour:'Activity',Free:'Activity'};
const COST={Tour:'Activities',Tours:'Activities',Hotel:'Accommodation',Lodging:'Accommodation',Fuel:'Other transport',Tolls:'Other transport',Meals:'Food',Food:'Food',Accommodation:'Accommodation',Activities:'Activities',Parking:'Parking',Transport:'Other transport',Seafood:'Shopping',Pasalubong:'Shopping',Shopping:'Shopping'};
const navFrom=text=>(clean(text).match(/https?:\/\/\S+/)||[''])[0].replace(/[).,;]+$/,'');
const stripNav=text=>clean(text).replace(/Navigation:\s*https?:\/\/\S+/g,'').replace(/\s*[;|]\s*$/,'').trim();

const MONTHS=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
/** "05–06 Dec", "6 Dec", "Dec 9–10" (in the trip's year) → [check-in, check-out] as YYYY-MM-DD, or blanks. */
function dayRange(text,year){
  const t=clean(text).toLowerCase().replace(/[–—]/g,'-');let m,d1,d2,mon;
  if((m=t.match(/^(\d{1,2})\s*-\s*(\d{1,2})\s+([a-z]{3})/)))[d1,d2,mon]=[m[1],m[2],m[3]];
  else if((m=t.match(/^([a-z]{3})[a-z]*\.?\s+(\d{1,2})\s*-\s*(\d{1,2})/)))[mon,d1,d2]=[m[1],m[2],m[3]];
  else if((m=t.match(/^(\d{1,2})\s+([a-z]{3})/)))[d1,d2,mon]=[m[1],m[1],m[2]];
  else return ['',''];
  const month=MONTHS.indexOf(mon.slice(0,3));if(month<0||!year)return ['',''];
  const iso=d=>`${year}-${String(month+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;return [iso(d1),iso(d2)];
}
export function readTripWorkbook(bytes,{now=new Date().toISOString(),uid=()=>crypto.randomUUID()}={}){
  const wb=readExcelWorkbook(bytes);
  const actSheet=sheetLike(wb,'Activity','Activities','Itinerary'),rowsIn=table(actSheet,ALIASES.activity);
  // Day headings ("1.00 DAY 1") and note lines carry no date: they are skipped, and said so.
  const acts=rowsIn.filter(a=>toDate(a.Date,wb)),headings=rowsIn.length-acts.length;
  const first=actSheet?.rows?.[0]?.cells||{},banner=Object.keys(first).length<=2&&!KNOWN.has(key(first.A?.value))?clean(first.A?.value):'';
  if(!rowsIn.length)throw Error('The workbook needs an Activity sheet with Code, Activity, Date and Start columns.');
  const summary=Object.fromEntries(table(sheetLike(wb,'Trip Summary'),ALIASES.summary).map(r=>[clean(r.Metric),r]));
  const dates=acts.map(a=>toDate(a.Date,wb)).filter(Boolean).sort();
  if(!dates.length)throw Error('No dates found in the Activity sheet. It needs a Date column (for example 2026-12-05) under a header row naming Code, Activity, Date and Start.');
  const title=clean(summary.Trip?.Value)||banner.split('|')[0].trim()||'Imported trip';
  const trip=normalizeTrip({title,startDate:dates[0],endDate:dates.at(-1),timezone:'Asia/Manila',subtitle:clean(summary.Trip?.Notes),departFrom:clean(summary.Departure?.Notes),notes:''},now);
  const report={warnings:[],counts:{}};
  if(headings)report.warnings.push(`${headings} heading or note row${headings===1?'':'s'} without a date in the Activity sheet ${headings===1?'was':'were'} skipped.`);
  // Places: full register first, then the legacy pins sheet for anything missing.
  const placeById=new Map();
  for(const r of [...table(sheetLike(wb,'Location Register'),ALIASES.places),...table(sheetLike(wb,'Places & Maps','Places'),ALIASES.places)]){
    const code=clean(r['Place ID']);if(!code||placeById.has(code))continue;
    const lat=num(r.Latitude),lng=num(r.Longitude),ok=lat!==null&&lng!==null&&validCoords(lat,lng);
    const nav=navFrom(r['Navigation URL']),src=navFrom(r['Source URL']);
    placeById.set(code,normalizePlace({id:uid(),code,name:clean(r.Place),category:'Destination',stage:'Planned',lat:ok?lat:'',lng:ok?lng:'',sourceUrl:src,navigationUrl:nav,coordinateStatus:clean(r['Coordinate status'])||(ok?'Pinned':'Link only'),notes:[clean(r['Pin note']),...[['Address',r.Address],['Contact',r.Contact],['Hours',r['Hours / access']||r.Hours]].filter(([,v])=>clean(v)).map(([k,v])=>`${k}: ${clean(v)}`)].filter(Boolean).join('\n')},now));
  }
  const links=new Map(table(sheetLike(wb,'Activity Links')).map(r=>[clean(r.Code),r]));
  const codeToStop=new Map();
  const stops=acts.map((a,i)=>{
    const code=clean(a.Code),link=links.get(code)||{},placeCode=clean(link['Place ID'])||clean(a['Place ID']);
    const place=placeById.get(placeCode);if(placeCode&&!place)report.warnings.push(`Stop ${code}: place ${placeCode} is not in the place list.`);
    const nav=navFrom(link['Navigation URL'])||navFrom(a.Notes);
    if(place&&nav&&!place.navigationUrl)place.navigationUrl=nav;
    const s=normalizeStop({id:uid(),code,title:clean(a.Activity),date:toDate(a.Date,wb),time:toTime(a.Start),durationMinutes:toMinutes(a.Duration),kind:KIND[clean(a.Type)]||'Activity',activityType:clean(a.Type),priority:clean(link.Priority),placeId:place?.id||null,sortOrder:(i+1)*1000,notes:stripNav(a.Notes)},trip,now);
    codeToStop.set(code,s);return s;
  });
  const packing=table(sheetLike(wb,'Packing List','Packing')).map(r=>{
    const q=Math.max(1,Math.min(999,Math.round(num(r.Quantity)??1)));
    return normalizePacking({id:uid(),label:clean(r.Item),group:clean(r.Category),unit:clean(r.Unit),quantity:q,owner:clean(r.Owner),packed:/^packed$/i.test(clean(r.Status)),notes:clean(r.Notes)},trip,now);
  });
  // Summary lines under the list (TOTAL PLANNED, CONFIRMED PAID, REMAINING … usually =SUM formulas, no category)
  // are totals of the costs above, not costs: counting them would double or triple the budget.
  const isTotal=r=>!clean(r.Category)&&(/^(sub[- ]?)?totals?\b|grand total|^confirmed paid|^paid to date|^remaining|^balance|^provision|^variance|^difference/i.test(clean(r.Item))||/(SUM|SUBTOTAL)\s*\(|^[A-Z]{1,3}\d+\s*[-+]/i.test(clean(r['Planned PHP#formula'])));
  const costRows=table(sheetLike(wb,'Cost Estimate','Budget'),ALIASES.costs),totals=costRows.filter(isTotal).length;
  if(totals)report.warnings.push(`${totals} total line${totals===1?'':'s'} in the cost sheet ${totals===1?'was':'were'} left out (the app adds up the costs itself).`);
  const expenses=costRows.filter(r=>!isTotal(r)).map(r=>{
    const group=clean(r.Category),date=toDate(r.Date,wb),stop=codeToStop.get(clean(r['Activity Code']));
    const planned=num(r['Planned PHP']),actual=num(r['Actual PHP']);
    return normalizeExpense({id:uid(),label:clean(r.Item),category:COST[group]||(EXPENSE_CATEGORIES.includes(group)?group:'Other'),group,date:date>=trip.startDate&&date<=trip.endDate?date:null,plannedPhp:planned,actualPhp:actual,amountPending:planned===null&&actual===null,stopId:stop?.id||'',notes:clean(r.Notes)},trip,now);
  });
  const year=Number(trip.startDate.slice(0,4));
  const bookings=table(sheetLike(wb,'Hotels & Bookings','Bookings'),ALIASES.bookings).map(r=>{const span=dayRange(r.Dates,year);return {id:uid(),name:clean(r.Property),placeId:placeById.get(clean(r['Place ID']))?.id||null,checkIn:toDate(r['Check-in'],wb)||span[0],checkOut:toDate(r['Check-out'],wb)||span[1],status:clean(r.Status),confirmation:clean(r.Confirmation),amountPhp:num(r.Budget??r['Amount PHP']??r.Amount)||null,notes:[clean(r.Notes),clean(r.Location),clean(r.Contact),clean(r['Source / booking link'])].filter(Boolean).join(' · ')};});
  const shopSheet=wb.sheets.find(s=>/shopping/i.test(s.name));
  const shopping=table(shopSheet).map(r=>[r,Object.keys(r).filter(k=>!/#(format|formula)$/.test(k))]).filter(([r,keys])=>clean(r['Item ID'])&&clean(r[keys[1]])).map(([r,keys])=>{
    return {id:uid(),name:clean(r[keys[1]]),group:shopSheet.name.replace(/\s*shopping/i,'').trim(),unit:'kg',lowPhp:num(r['Low PHP/kg']),highPhp:num(r['High PHP/kg']),pricePhp:num(r['Budget PHP/kg']),plannedQty:num(r['Planned kg']),boughtQty:num(r['Actual kg']),paidPhp:num(r['Actual PHP'])};});
  // Sheets that are about the trip as a whole (open decisions, sources) become the trip's own notes, editable in Trip details.
  const noteSheet=(names,line)=>{const rows=table(sheetLike(wb,...names));return rows.length?rows.map(line).filter(Boolean).join('\n'):''};
  const decisions=noteSheet(['Review & Decisions','Decisions','Open items','Issues'],r=>{const v=k=>clean(r[k]);return [v('Priority')&&`[${v('Priority')}]`,v('Scope'),v('Issue / finding')||v('Issue'),v('Required decision or verification')&&`→ ${v('Required decision or verification')}`,v('Status')&&`(${v('Status')})`].filter(Boolean).join(' ')});
  const sources=noteSheet(['Sources & Import Guide','Sources'],r=>{const v=k=>clean(r[k]);return [v('Topic'),v('Source / instruction')||v('Source'),v('URL / evidence')||v('URL')].filter(Boolean).join(' — ')});
  const notes=[decisions&&`Open decisions\n${decisions}`,sources&&`Sources\n${sources}`].filter(Boolean).join('\n\n');
  const finalTrip=normalizeTrip({...trip,bookings,shopping,notes},now);
  report.counts={stops:stops.length,places:placeById.size,packing:packing.length,expenses:expenses.length,bookings:bookings.length,shopping:shopping.length};
  return {trip:finalTrip,places:[...placeById.values()],stops,packing,expenses,report};
}
