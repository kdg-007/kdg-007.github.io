/** The trip information package: one print-ready document (save it as a PDF from the print sheet) with a cover,
 * the days at a glance, bookings, trip notes, a page per day with every stop and its full notes, the places
 * with their contacts and links, the budget and a packing checklist. Pure: builds HTML from the trip's records.
 * Options: {sections:Set of names, day:'YYYY-MM-DD' for one day only, paper:'A4'|'Letter'|'A5', made:Date}. */
export const PACKAGE_SECTIONS = [
  ['cover', 'Cover and days at a glance'],
  ['bookings', 'Bookings'],
  ['notes', 'Trip notes'],
  ['days', 'Day by day'],
  ['places', 'Places and contacts'],
  ['budget', 'Budget'],
  ['packing', 'Packing checklist'],
];
const TYPE_LABEL = {Transport: 'Drive', Meal: 'Meal', Tour: 'See & do', Free: 'Free time', 'Prep/Admin': 'Admin', Hotel: 'Hotel', Other: 'Other'};
const TYPE_COLOR = {Transport: '#5b6f8f', Meal: '#d9542d', Tour: '#0f7a6c', Free: '#8a6bb8', 'Prep/Admin': '#7a7a7a', Hotel: '#b58a1e', Other: '#6b7280'};
const KIND_TYPE = {Travel: 'Transport', Meal: 'Meal', Hotel: 'Hotel', Activity: 'Tour', Other: 'Other'};
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const mins = t => { if (!t) return null; const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const hhmm = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const dur = m => !m ? '' : m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + m % 60 + ' min' : ''}` : `${m} min`;
const longDay = d => new Date(d + 'T12:00').toLocaleDateString('en-PH', {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'});
const shortDay = d => new Date(d + 'T12:00').toLocaleDateString('en-PH', {weekday: 'short', month: 'short', day: 'numeric'});
const peso = n => '₱' + Math.round(Number(n) || 0).toLocaleString('en-PH');
const typeOf = s => TYPE_LABEL[s.activityType] ? s.activityType : KIND_TYPE[s.kind] || 'Other';
const pinned = p => p && p.lat !== null && p.lat !== undefined && p.lng !== null && p.lng !== undefined && p.lat !== '';
const mapLink = p => p?.navigationUrl || (pinned(p) ? `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}` : p?.name ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name)}` : '');
const URL_RE = /https?:\/\/[^\s|)]+/g;
/** Notes keep every word; links become short tappable labels; " | " and new lines start new lines. */
function notesHtml(text) {
  const lines = String(text || '').split(/\n+|\s+\|\s+/).map(s => s.trim()).filter(Boolean);
  return lines.map(line => {
    let out = '', last = 0;
    for (const m of line.matchAll(URL_RE)) {
      out += esc(line.slice(last, m.index));let host = 'link';try { host = new URL(m[0]).hostname.replace(/^www\./, ''); } catch {}
      out += `<a href="${esc(m[0])}">${esc(host)}</a>`;last = m.index + m[0].length;
    }
    return `<p>${out + esc(line.slice(last))}</p>`;
  }).join('');
}
function datesBetween(a, b) { const out = [];for (let d = new Date(a + 'T12:00Z'); d.toISOString().slice(0, 10) <= b; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));return out; }

export function tripPackageHtml({trip, stops, places, packing = [], expenses = []}, {sections = new Set(PACKAGE_SECTIONS.map(s => s[0])), day = '', paper = 'A4', made = new Date()} = {}) {
  const has = s => sections.has(s), place = id => places.find(p => p.id === id), bookings = trip.bookings || [];
  const days = day ? [day] : datesBetween(trip.startDate, trip.endDate), all = datesBetween(trip.startDate, trip.endDate);
  const ordered = [...stops].sort((a, b) => a.date.localeCompare(b.date) || (mins(a.time) ?? 9999) - (mins(b.time) ?? 9999) || (a.sortOrder || 0) - (b.sortOrder || 0));
  const onDay = d => ordered.filter(s => s.date === d), nightOf = d => bookings.filter(b => b.checkIn && b.checkIn <= d && (b.checkOut || b.checkIn) > d);
  const planned = expenses.reduce((t, e) => t + (e.plannedPhp || 0), 0), spent = expenses.reduce((t, e) => t + (e.actualPhp || 0), 0);
  const parts = [];

  if (has('cover')) {
    const glance = days.map(d => { const l = onDay(d), timed = l.filter(s => s.time), stay = nightOf(d).map(b => b.name).join(', ');
      return `<tr><td><b>Day ${all.indexOf(d) + 1}</b><br><span class="muted">${esc(shortDay(d))}</span></td><td>${timed.length ? `${esc(timed[0].time)}–${esc(hhmm(Math.max(...timed.map(s => mins(s.time) + (s.durationMinutes || 0)))))}` : '—'}</td>
       <td>${l.length}</td><td>${esc(l.filter(s => typeOf(s) !== 'Transport').slice(0, 4).map(s => s.title).join(' · '))}${l.length > 4 ? ' …' : ''}</td><td>${esc(stay || '—')}</td></tr>`; }).join('');
    parts.push(`<section class="cover"><div class="kicker">Trip information package</div><h1>${esc(trip.title)}</h1>
     <p class="lead">${esc(longDay(day || trip.startDate))}${day ? '' : ` – ${esc(longDay(trip.endDate))}`}</p>
     ${trip.subtitle ? `<p>${esc(trip.subtitle)}</p>` : ''}${trip.departFrom ? `<p class="muted">Leaving from ${esc(trip.departFrom)}</p>` : ''}
     <div class="facts"><div><b>${days.length}</b><span>day${days.length === 1 ? '' : 's'}</span></div><div><b>${days.reduce((t, d) => t + onDay(d).length, 0)}</b><span>stops</span></div>
      ${day ? '' : `<div><b>${bookings.length}</b><span>bookings</span></div><div><b>${esc(peso(planned))}</b><span>planned · ${esc(peso(spent))} paid</span></div>`}</div>
     <h2>${day ? 'The day' : 'Days at a glance'}</h2><table class="glance"><thead><tr><th>Day</th><th>Hours</th><th>Stops</th><th>Highlights</th><th>Staying at</th></tr></thead><tbody>${glance}</tbody></table></section>`);
  }
  if (has('bookings') && bookings.length && !day) {
    parts.push(`<section class="block"><h2>Bookings</h2><table><thead><tr><th>Booking</th><th>Dates</th><th>Status</th><th>Reference</th><th class="r">Amount</th></tr></thead><tbody>
     ${[...bookings].sort((a, b) => (a.checkIn || '').localeCompare(b.checkIn || '')).map(b => { const p = place(b.placeId), u = mapLink(p);
       return `<tr><td><b>${esc(b.name)}</b>${p ? `<br><span class="muted">${u ? `<a href="${esc(u)}">${esc(p.name)}</a>` : esc(p.name)}</span>` : ''}${b.notes ? `<div class="note">${notesHtml(b.notes)}</div>` : ''}</td>
        <td>${b.checkIn ? esc(shortDay(b.checkIn)) : ''}${b.checkOut && b.checkOut !== b.checkIn ? ` – ${esc(shortDay(b.checkOut))}` : ''}</td><td><span class="status">${esc(b.status || '')}</span></td>
        <td>${esc(b.confirmation || '—')}</td><td class="r">${b.amountPhp ? esc(peso(b.amountPhp)) : ''}</td></tr>`; }).join('')}</tbody></table></section>`);
  }
  if (has('notes') && trip.notes && !day) parts.push(`<section class="block"><h2>Trip notes</h2><div class="tripnotes">${notesHtml(trip.notes)}</div></section>`);

  if (has('days')) for (const d of days) {
    const l = onDay(d), stay = nightOf(d), spend = expenses.filter(e => e.date === d), dayPlanned = spend.reduce((t, e) => t + (e.plannedPhp || 0), 0);
    parts.push(`<section class="day"><header class="dayhead"><div><div class="kicker">Day ${all.indexOf(d) + 1} of ${all.length}</div><h2>${esc(longDay(d))}</h2></div>
      <div class="dayside">${stay.length ? `Tonight: <b>${esc(stay.map(b => b.name).join(', '))}</b>` : ''}${dayPlanned ? `<br>Planned spend ${esc(peso(dayPlanned))}` : ''}</div></header>
     ${l.length ? `<ol class="stops">${l.map(s => { const p = place(s.placeId), u = mapLink(p), ty = typeOf(s);
       return `<li style="--c:${TYPE_COLOR[ty]}"><div class="when">${esc(s.time || 'Any time')}${s.time && s.durationMinutes ? `<br><span>${esc(hhmm(mins(s.time) + s.durationMinutes))}</span>` : ''}</div>
        <div class="what"><div class="row"><b>${esc(s.title)}</b><span class="tag">${esc(TYPE_LABEL[ty])}${s.durationMinutes ? ` · ${esc(dur(s.durationMinutes))}` : ''}</span><span class="box${s.done ? ' done' : ''}" aria-hidden="true"></span></div>
         ${p ? `<div class="where">${u ? `<a href="${esc(u)}">${esc(p.name)}</a>` : esc(p.name)}${pinned(p) ? ` <span class="muted">· ${Number(p.lat).toFixed(5)}, ${Number(p.lng).toFixed(5)}</span>` : ''}</div>` : ''}
         ${s.notes ? `<div class="note">${notesHtml(s.notes)}</div>` : ''}</div></li>`; }).join('')}</ol>` : '<p class="muted">Nothing planned.</p>'}</section>`);
  }
  if (has('places')) {
    const used = new Set(days.flatMap(d => onDay(d).map(s => s.placeId)).concat(day ? [] : bookings.map(b => b.placeId)).filter(Boolean));
    const list = places.filter(p => used.has(p.id)).sort((a, b) => a.name.localeCompare(b.name));
    if (list.length) parts.push(`<section class="block"><h2>Places and contacts</h2><table class="places"><thead><tr><th>Place</th><th>Details</th><th>Map</th></tr></thead><tbody>
     ${list.map(p => { const u = mapLink(p);return `<tr><td><b>${esc(p.name)}</b>${p.code ? `<br><span class="muted">${esc(p.code)}</span>` : ''}</td><td>${p.notes ? notesHtml(p.notes) : ''}${pinned(p) ? '' : '<p class="muted">No exact pin</p>'}</td>
       <td>${u ? `<a href="${esc(u)}">Open map</a>` : ''}${pinned(p) ? `<br><span class="muted">${Number(p.lat).toFixed(5)}, ${Number(p.lng).toFixed(5)}</span>` : ''}</td></tr>`; }).join('')}</tbody></table></section>`);
  }
  if (has('budget') && expenses.length && !day) {
    const groups = [...new Set(expenses.map(e => e.group || e.category || 'Other'))];
    parts.push(`<section class="block"><h2>Budget</h2><table><thead><tr><th>Category</th><th class="r">Planned</th><th class="r">Paid</th></tr></thead><tbody>
     ${groups.map(g => { const l = expenses.filter(e => (e.group || e.category || 'Other') === g);return `<tr><td>${esc(g)}</td><td class="r">${esc(peso(l.reduce((t, e) => t + (e.plannedPhp || 0), 0)))}</td><td class="r">${esc(peso(l.reduce((t, e) => t + (e.actualPhp || 0), 0)))}</td></tr>`; }).join('')}
     <tr class="total"><td>Total</td><td class="r">${esc(peso(planned))}</td><td class="r">${esc(peso(spent))}</td></tr></tbody></table>
     <h3>Every cost</h3><table class="costs"><thead><tr><th>Item</th><th>Day</th><th class="r">Planned</th><th class="r">Paid</th></tr></thead><tbody>
     ${expenses.map(e => `<tr><td>${esc(e.label)}${e.notes ? `<br><span class="muted">${esc(e.notes)}</span>` : ''}</td><td>${e.date ? esc(shortDay(e.date)) : 'Whole trip'}</td><td class="r">${e.plannedPhp !== null && e.plannedPhp !== undefined ? esc(peso(e.plannedPhp)) : ''}</td><td class="r">${e.actualPhp ? esc(peso(e.actualPhp)) : ''}</td></tr>`).join('')}</tbody></table></section>`);
  }
  if (has('packing') && packing.length && !day) {
    const groups = [...new Set(packing.map(p => p.group || p.category || 'Other'))];
    parts.push(`<section class="block"><h2>Packing checklist</h2><div class="pack">${groups.map(g => `<div><h3>${esc(g)}</h3><ul>${packing.filter(p => (p.group || p.category || 'Other') === g).map(p =>
      `<li><span class="box${p.packed ? ' done' : ''}"></span><span>${esc(p.label)}${p.quantity > 1 || p.unit ? ` <span class="muted">× ${esc(p.quantity)}${p.unit ? ' ' + esc(p.unit) : ''}</span>` : ''}${p.owner ? ` <span class="muted">· ${esc(p.owner)}</span>` : ''}${p.notes ? `<br><span class="muted">${esc(p.notes)}</span>` : ''}</span></li>`).join('')}</ul></div>`).join('')}</div></section>`);
  }

  const size = {A4: 'A4', Letter: 'letter', A5: 'A5'}[paper] || 'A4';
  return `<div class="tp" data-paper="${esc(size)}"><style>
@page{size:${size} portrait;margin:14mm 13mm 16mm}
.tp{font:10.5pt/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#17201f;background:#fff}
.tp h1{font-size:28pt;line-height:1.05;margin:4px 0 8px;letter-spacing:-.01em}.tp h2{font-size:15pt;margin:0 0 8px}.tp h3{font-size:11pt;margin:12px 0 6px}
.tp p{margin:0 0 3px}.tp a{color:#0d5c66;text-decoration:none;border-bottom:1px solid #0d5c6655}.tp .muted{color:#5d6a69}
.tp .kicker{font-size:8.5pt;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#0d5c66}
.tp section{break-inside:auto}.tp .block,.tp .day{break-before:page}.tp .cover{break-after:auto}
.tp .lead{font-size:13pt;font-weight:600}.tp .facts{display:flex;gap:10px;margin:14px 0 18px}.tp .facts div{flex:1;border:1px solid #d9d4ca;border-radius:10px;padding:8px 10px}
.tp .facts b{display:block;font-size:15pt}.tp .facts span{font-size:8.5pt;color:#5d6a69}
.tp table{width:100%;border-collapse:collapse;margin:0 0 6px}.tp th{text-align:left;font-size:8.5pt;text-transform:uppercase;letter-spacing:.06em;color:#5d6a69;border-bottom:1.5px solid #17201f;padding:4px 6px}
.tp td{vertical-align:top;border-bottom:1px solid #e3ded4;padding:6px}.tp tr{break-inside:avoid}.tp .r{text-align:right;white-space:nowrap}.tp .total td{font-weight:700;border-top:1.5px solid #17201f}
.tp .status{font-size:8.5pt;font-weight:700;letter-spacing:.04em}.tp .note{margin-top:3px;font-size:9.5pt;color:#2d3837}.tp .note p{margin:0 0 1px}
.tp .dayhead{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;border-bottom:2px solid #17201f;padding-bottom:6px;margin-bottom:8px}.tp .dayside{text-align:right;font-size:9.5pt}
.tp .stops{list-style:none;margin:0;padding:0}.tp .stops li{display:grid;grid-template-columns:52px 1fr;gap:10px;padding:7px 0;border-bottom:1px solid #e3ded4;break-inside:avoid}
.tp .when{font-weight:700;font-variant-numeric:tabular-nums;border-left:3px solid var(--c);padding-left:7px}.tp .when span{font-weight:400;color:#5d6a69}
.tp .what .row{display:flex;gap:8px;align-items:baseline}.tp .what .row b{font-size:11pt}.tp .tag{font-size:8.5pt;color:var(--c);font-weight:700;white-space:nowrap}
.tp .box{display:inline-block;width:10px;height:10px;border:1.3px solid #17201f;border-radius:2px;margin-left:auto;flex:none}.tp .box.done{background:#17201f}
.tp .where{font-size:9.5pt;margin-top:1px}.tp .tripnotes p{margin:0 0 4px}
.tp .pack{columns:2;column-gap:22px}.tp .pack>div{break-inside:avoid}.tp .pack ul{list-style:none;padding:0;margin:0 0 6px}.tp .pack li{display:flex;gap:7px;align-items:baseline;padding:2px 0}.tp .pack .box{margin:0}
.tp footer{margin-top:14px;font-size:8pt;color:#5d6a69}
</style>${parts.join('')}<footer>Made with TravelIt on ${esc(made.toLocaleString('en-PH', {dateStyle: 'medium', timeStyle: 'short'}))}. Times and bookings may change; check the app for the latest.</footer></div>`;
}
