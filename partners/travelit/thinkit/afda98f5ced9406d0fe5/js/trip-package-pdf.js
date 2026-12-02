/** The trip information package as a real PDF file (no print sheet needed, so it works inside the Home Screen
 * app): the same parts as the printable package, laid out by pdfmake. `tripPackageDoc` is pure and returns the
 * pdfmake document; `makePackagePdf` loads the vendored pdfmake on first use and returns a PDF Blob. */
import {PACKAGE_SECTIONS} from './trip-package.js';

const TYPE_LABEL = {Transport: 'Drive', Meal: 'Meal', Tour: 'See & do', Free: 'Free time', 'Prep/Admin': 'Admin', Hotel: 'Hotel', Other: 'Other'};
const TYPE_COLOR = {Transport: '#5b6f8f', Meal: '#d9542d', Tour: '#0f7a6c', Free: '#8a6bb8', 'Prep/Admin': '#7a7a7a', Hotel: '#b58a1e', Other: '#6b7280'};
const KIND_TYPE = {Travel: 'Transport', Meal: 'Meal', Hotel: 'Hotel', Activity: 'Tour', Other: 'Other'};
const INK = '#17201f', MUTED = '#5d6a69', TEAL = '#0d5c66', RULE = '#e3ded4';
const mins = t => { if (!t) return null; const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const hhmm = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const dur = m => !m ? '' : m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + m % 60 + ' min' : ''}` : `${m} min`;
const longDay = d => new Date(d + 'T12:00').toLocaleDateString('en-PH', {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'});
const shortDay = d => new Date(d + 'T12:00').toLocaleDateString('en-PH', {weekday: 'short', month: 'short', day: 'numeric'});
const peso = n => '₱' + Math.round(Number(n) || 0).toLocaleString('en-PH');
const typeOf = s => TYPE_LABEL[s.activityType] ? s.activityType : KIND_TYPE[s.kind] || 'Other';
const pinned = p => p && p.lat !== null && p.lat !== undefined && p.lat !== '' && p.lng !== null && p.lng !== undefined;
const mapLink = p => p?.navigationUrl || (pinned(p) ? `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}` : p?.name ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name)}` : '');
// The embedded font has no arrows or tick marks: swap the few that turn up in plans.
const txt = v => String(v ?? '').replace(/→|⇒|➜/g, '›').replace(/[✓✔]/g, '·').replace(/[\u{1F000}-\u{1FFFF}]/gu, '');
const URL_RE = /https?:\/\/[^\s|)]+/g;
function datesBetween(a, b) { const out = [];for (let d = new Date(a + 'T12:00Z'); d.toISOString().slice(0, 10) <= b; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));return out; }
/** Notes keep every word; links become short tappable labels; " | " and new lines start new lines. */
function notes(text, style = 'note') {
  return String(text || '').split(/\n+|\s+\|\s+/).map(s => s.trim()).filter(Boolean).map(line => {
    const parts = [];let last = 0;
    for (const m of line.matchAll(URL_RE)) {
      if (m.index > last) parts.push(txt(line.slice(last, m.index)));
      let host = 'link';try { host = new URL(m[0]).hostname.replace(/^www\./, ''); } catch {}
      parts.push({text: host, link: m[0], color: TEAL, decoration: 'underline'});last = m.index + m[0].length;
    }
    if (last < line.length) parts.push(txt(line.slice(last)));
    return {text: parts, style};
  });
}
const link = (label, url) => url ? {text: txt(label), link: url, color: TEAL} : txt(label);
const th = list => list.map(t => ({text: t.toUpperCase(), style: 'th'}));
const box = done => ({canvas: [{type: 'rect', x: 0, y: 1, w: 8, h: 8, r: 1, lineWidth: 0.8, lineColor: INK, color: done ? INK : undefined}], width: 10});
const table = (widths, head, body) => ({table: {headerRows: 1, widths, body: [th(head), ...body], dontBreakRows: true}, layout: {hLineWidth: i => i === 1 ? 1.2 : 0.5, vLineWidth: () => 0, hLineColor: i => i === 1 ? INK : RULE, paddingTop: () => 4, paddingBottom: () => 4, paddingLeft: () => 4, paddingRight: () => 4}, margin: [0, 0, 0, 8]});

export function tripPackageDoc({trip, stops, places, packing = [], expenses = []}, {sections = new Set(PACKAGE_SECTIONS.map(s => s[0])), day = '', paper = 'A4', made = new Date()} = {}) {
  const has = s => sections.has(s), place = id => places.find(p => p.id === id), bookings = trip.bookings || [];
  const all = datesBetween(trip.startDate, trip.endDate), days = day ? [day] : all;
  const ordered = [...stops].sort((a, b) => a.date.localeCompare(b.date) || (mins(a.time) ?? 9999) - (mins(b.time) ?? 9999) || (a.sortOrder || 0) - (b.sortOrder || 0));
  const onDay = d => ordered.filter(s => s.date === d), nightOf = d => bookings.filter(b => b.checkIn && b.checkIn <= d && (b.checkOut || b.checkIn) > d);
  const planned = expenses.reduce((t, e) => t + (e.plannedPhp || 0), 0), spent = expenses.reduce((t, e) => t + (e.actualPhp || 0), 0);
  const content = [];let first = true;
  const page = items => { content.push(...(first ? items : [{text: '', pageBreak: 'before'}, ...items]));first = false; };

  if (has('cover')) {
    const fact = (big, small) => ({stack: [{text: txt(big), fontSize: 15, bold: true}, {text: small, fontSize: 8, color: MUTED}], margin: [0, 0, 0, 0]});
    page([
      {text: 'TRIP INFORMATION PACKAGE', style: 'kicker'},
      {text: txt(trip.title), style: 'h1'},
      {text: `${longDay(day || trip.startDate)}${day ? '' : ` – ${longDay(trip.endDate)}`}`, bold: true, fontSize: 12, margin: [0, 0, 0, 3]},
      trip.subtitle ? {text: txt(trip.subtitle), margin: [0, 0, 0, 2]} : '',
      trip.departFrom ? {text: `Leaving from ${txt(trip.departFrom)}`, color: MUTED} : '',
      {columns: [fact(days.length, days.length === 1 ? 'day' : 'days'), fact(days.reduce((t, d) => t + onDay(d).length, 0), 'stops'),
        ...(day ? [] : [fact(bookings.length, 'bookings'), fact(peso(planned), `planned · ${peso(spent)} paid`)])], columnGap: 10, margin: [0, 12, 0, 14]},
      {text: day ? 'The day' : 'Days at a glance', style: 'h2'},
      table([46, 58, 30, '*', 110], ['Day', 'Hours', 'Stops', 'Highlights', 'Staying at'], days.map(d => {
        const l = onDay(d), timed = l.filter(s => s.time), highlights = l.filter(s => typeOf(s) !== 'Transport').slice(0, 4).map(s => txt(s.title)).join(' · ');
        return [{stack: [{text: `Day ${all.indexOf(d) + 1}`, bold: true}, {text: shortDay(d), color: MUTED, fontSize: 8}]},
          timed.length ? `${timed[0].time}–${hhmm(Math.max(...timed.map(s => mins(s.time) + (s.durationMinutes || 0))))}` : '—', String(l.length),
          highlights + (l.length > 4 ? ' …' : ''), txt(nightOf(d).map(b => b.name).join(', ')) || '—'];
      })),
    ]);
  }
  if (has('bookings') && bookings.length && !day) {
    page([{text: 'Bookings', style: 'h2'}, table(['*', 92, 62, 70, 60], ['Booking', 'Dates', 'Status', 'Reference', 'Amount'],
      [...bookings].sort((a, b) => (a.checkIn || '').localeCompare(b.checkIn || '')).map(b => { const p = place(b.placeId);
        return [{stack: [{text: txt(b.name), bold: true}, p ? {text: [link(p.name, mapLink(p))], fontSize: 8.5} : '', ...notes(b.notes)]},
          `${b.checkIn ? shortDay(b.checkIn) : ''}${b.checkOut && b.checkOut !== b.checkIn ? ` – ${shortDay(b.checkOut)}` : ''}`, {text: txt(b.status), bold: true, fontSize: 8.5},
          txt(b.confirmation) || '—', {text: b.amountPhp ? peso(b.amountPhp) : '', alignment: 'right'}]; }))]);
  }
  if (has('notes') && trip.notes && !day) page([{text: 'Trip notes', style: 'h2'}, ...notes(trip.notes, 'body')]);

  if (has('days')) for (const d of days) {
    const l = onDay(d), stay = nightOf(d), dayPlanned = expenses.filter(e => e.date === d).reduce((t, e) => t + (e.plannedPhp || 0), 0);
    page([
      {columns: [{stack: [{text: `DAY ${all.indexOf(d) + 1} OF ${all.length}`, style: 'kicker'}, {text: longDay(d), style: 'h2', margin: [0, 0, 0, 0]}]},
        {stack: [stay.length ? {text: [{text: 'Tonight: '}, {text: txt(stay.map(b => b.name).join(', ')), bold: true}]} : '', dayPlanned ? {text: `Planned spend ${peso(dayPlanned)}`} : ''], alignment: 'right', fontSize: 9, width: 200}]},
      {canvas: [{type: 'line', x1: 0, y1: 4, x2: 515, y2: 4, lineWidth: 1.5, lineColor: INK}], margin: [0, 0, 0, 6]},
      ...(l.length ? l.map(s => { const p = place(s.placeId), ty = typeOf(s);
        return {unbreakable: true, margin: [0, 0, 0, 6], table: {widths: [3, 44, '*'], body: [[{text: '', fillColor: TYPE_COLOR[ty]},
          {stack: [{text: s.time || 'Any time', bold: true}, s.time && s.durationMinutes ? {text: hhmm(mins(s.time) + s.durationMinutes), color: MUTED} : '']},
          {stack: [{columns: [{text: [{text: txt(s.title), bold: true, fontSize: 10.5}, {text: `  ${TYPE_LABEL[ty]}${s.durationMinutes ? ' · ' + dur(s.durationMinutes) : ''}`, color: TYPE_COLOR[ty], bold: true, fontSize: 8}]}, box(s.done)]},
            p ? {text: [link(p.name, mapLink(p)), pinned(p) ? {text: `  ${Number(p.lat).toFixed(5)}, ${Number(p.lng).toFixed(5)}`, color: MUTED} : ''], fontSize: 8.5, margin: [0, 1, 0, 1]} : '',
            ...notes(s.notes)]}]]}, layout: {hLineWidth: (i, n) => i === n.table.body.length ? 0.5 : 0, vLineWidth: () => 0, hLineColor: () => RULE, paddingLeft: i => i === 0 ? 0 : 6, paddingRight: () => 2, paddingTop: () => 3, paddingBottom: () => 5}};
      }) : [{text: 'Nothing planned.', color: MUTED}]),
    ]);
  }
  if (has('places')) {
    const used = new Set(days.flatMap(d => onDay(d).map(s => s.placeId)).concat(day ? [] : bookings.map(b => b.placeId)).filter(Boolean));
    const list = places.filter(p => used.has(p.id)).sort((a, b) => a.name.localeCompare(b.name));
    if (list.length) page([{text: 'Places and contacts', style: 'h2'}, table([130, '*', 80], ['Place', 'Details', 'Map'], list.map(p => [
      {stack: [{text: txt(p.name), bold: true}, p.code ? {text: txt(p.code), color: MUTED, fontSize: 8} : '']},
      {stack: [...notes(p.notes), pinned(p) ? '' : {text: 'No exact pin', color: MUTED, fontSize: 8.5}]},
      {stack: [mapLink(p) ? {text: 'Open map', link: mapLink(p), color: TEAL} : '', pinned(p) ? {text: `${Number(p.lat).toFixed(5)}, ${Number(p.lng).toFixed(5)}`, color: MUTED, fontSize: 8} : '']}]))]);
  }
  if (has('budget') && expenses.length && !day) {
    const groups = [...new Set(expenses.map(e => e.group || e.category || 'Other'))], sum = (l, k) => l.reduce((t, e) => t + (e[k] || 0), 0);
    page([{text: 'Budget', style: 'h2'}, table(['*', 90, 90], ['Category', 'Planned', 'Paid'], [
      ...groups.map(g => { const l = expenses.filter(e => (e.group || e.category || 'Other') === g);return [txt(g), {text: peso(sum(l, 'plannedPhp')), alignment: 'right'}, {text: peso(sum(l, 'actualPhp')), alignment: 'right'}]; }),
      [{text: 'Total', bold: true}, {text: peso(planned), bold: true, alignment: 'right'}, {text: peso(spent), bold: true, alignment: 'right'}]]),
    {text: 'Every cost', style: 'h3'}, table(['*', 70, 70, 70], ['Item', 'Day', 'Planned', 'Paid'], expenses.map(e => [
      {stack: [txt(e.label), e.notes ? {text: txt(e.notes), color: MUTED, fontSize: 8} : '']}, e.date ? shortDay(e.date) : 'Whole trip',
      {text: e.plannedPhp !== null && e.plannedPhp !== undefined ? peso(e.plannedPhp) : '', alignment: 'right'}, {text: e.actualPhp ? peso(e.actualPhp) : '', alignment: 'right'}]))]);
  }
  if (has('packing') && packing.length && !day) {
    const groups = [...new Set(packing.map(p => p.group || p.category || 'Other'))];
    const blocks = groups.map(g => ({unbreakable: true, margin: [0, 0, 0, 8], stack: [{text: txt(g), style: 'h3'}, ...packing.filter(p => (p.group || p.category || 'Other') === g).map(p => ({columns: [box(p.packed),
      {text: [txt(p.label), p.quantity > 1 || p.unit ? {text: ` × ${p.quantity}${p.unit ? ' ' + txt(p.unit) : ''}`, color: MUTED} : '', p.owner ? {text: ` · ${txt(p.owner)}`, color: MUTED} : '', p.notes ? {text: `\n${txt(p.notes)}`, color: MUTED, fontSize: 8} : '']}], columnGap: 6, margin: [0, 1, 0, 1]}))]}));
    const half = Math.ceil(blocks.length / 2);
    page([{text: 'Packing checklist', style: 'h2'}, {columns: [{stack: blocks.slice(0, half)}, {stack: blocks.slice(half)}], columnGap: 22}]);
  }
  const stamp = made.toLocaleString('en-PH', {dateStyle: 'medium', timeStyle: 'short'});
  return {
    pageSize: {A4: 'A4', Letter: 'LETTER', A5: 'A5'}[paper] || 'A4', pageMargins: [40, 40, 40, 44],
    info: {title: `${trip.title}${day ? ' · ' + shortDay(day) : ''} · trip package`, creator: 'TravelIt'},
    defaultStyle: {font: 'Roboto', fontSize: 9.5, lineHeight: 1.2, color: INK},
    styles: {h1: {fontSize: 24, bold: true, margin: [0, 2, 0, 6]}, h2: {fontSize: 14, bold: true, margin: [0, 0, 0, 6]}, h3: {fontSize: 10.5, bold: true, margin: [0, 8, 0, 4]},
      kicker: {fontSize: 7.5, bold: true, color: TEAL, characterSpacing: 1}, th: {fontSize: 7.5, bold: true, color: MUTED}, note: {fontSize: 8.5, color: '#2d3837'}, body: {margin: [0, 0, 0, 3]}},
    footer: (current, total) => ({columns: [{text: `${txt(trip.title)} · made with TravelIt ${stamp}`, color: MUTED, fontSize: 7}, {text: `${current} / ${total}`, alignment: 'right', color: MUTED, fontSize: 7}], margin: [40, 12, 40, 0]}),
    content,
  };
}

const VENDOR = new URL('../vendor/pdfmake/', import.meta.url).href;
let loading = null;
function script(src) { return new Promise((ok, fail) => { const s = document.createElement('script');s.src = src;s.onload = ok;s.onerror = () => fail(Error('The PDF maker could not load. Connect once to download it.'));document.head.append(s); }); }
/** Loads pdfmake (vendored, about 2 MB, fetched once and then kept for offline use) and returns the PDF as a Blob. */
export async function makePackagePdf(bundle, options) {
  loading ||= (async () => { await script(VENDOR + 'pdfmake.min.js');await script(VENDOR + 'vfs_fonts.js');return window.pdfMake; })().catch(e => { loading = null;throw e; });
  const pdfMake = await loading, doc = tripPackageDoc(bundle, options);
  return new Promise((ok, fail) => { try { pdfMake.createPdf(doc).getBlob(ok); } catch (e) { fail(e); } });
}
