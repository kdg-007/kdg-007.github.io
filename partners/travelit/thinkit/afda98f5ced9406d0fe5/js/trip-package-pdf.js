/** The trip information package as a PDF that looks like TravelIt: each day drawn as the app's timeline (stops in
 * time order above and below the line, coloured by type, wrapping onto further lines), a map with the pinned
 * places numbered and named, "Things to bring" as a checklist, a budget table, bookings and trip notes.
 * Drawn with jsPDF (vendored) in landscape. `buildPackagePdf` takes the jsPDF class, so it also runs in tests. */
export const PACKAGE_SECTIONS = [
  ['overview', 'Overview and map'],
  ['days', 'Day timelines'],
  ['packing', 'Things to bring'],
  ['budget', 'Budget'],
  ['bookings', 'Bookings'],
  ['places', 'Places and contacts'],
  ['notes', 'Trip notes'],
];
const TYPE_LABEL = {Transport: 'Drive', Meal: 'Meal', Tour: 'See & do', Free: 'Free time', 'Prep/Admin': 'Admin', Hotel: 'Hotel', Other: 'Other'};
const TYPE_COLOR = {Transport: '#5b6f8f', Meal: '#e2552f', Tour: '#0d7a6e', Free: '#c08a1e', 'Prep/Admin': '#7d5aa6', Hotel: '#2c6fb0', Other: '#6b7280'};
const KIND_TYPE = {Travel: 'Transport', Meal: 'Meal', Hotel: 'Hotel', Activity: 'Tour', Other: 'Other'};
const INK = '#17201f', MUTED = '#5d6a69', TEAL = '#0d4f5a', ACCENT = '#0d7a6e', PAPER = '#f6f2ec', CARD = '#fffdf9', RULE = '#e3ded4', CORAL = '#e2552f';
const PAGES = {A4: [841.89, 595.28], A3: [1190.55, 841.89], Letter: [792, 612]};
const URL_RE = /https?:\/\/[^\s|)]+/g;
const mins = t => { if (!t) return null; const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const hhmm = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const dur = m => !m ? '' : m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + m % 60 + ' min' : ''}` : `${m} min`;
const longDay = d => new Date(d + 'T12:00').toLocaleDateString('en-PH', {weekday: 'long', month: 'long', day: 'numeric'});
const shortDay = d => new Date(d + 'T12:00').toLocaleDateString('en-PH', {weekday: 'short', month: 'short', day: 'numeric'});
const peso = n => '₱' + Math.round(Number(n) || 0).toLocaleString('en-PH');
const typeOf = s => TYPE_LABEL[s.activityType] ? s.activityType : KIND_TYPE[s.kind] || 'Other';
const pinned = p => p && p.lat !== null && p.lat !== undefined && p.lat !== '' && p.lng !== null && p.lng !== undefined && p.lng !== '';
const mapLink = p => p?.navigationUrl || (pinned(p) ? `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}` : '');
// Roboto has no arrows, ticks or emoji: swap the ones that turn up in plans.
const txt = v => String(v ?? '').replace(/→|⇒|➜/g, '›').replace(/[✓✔]/g, '·').replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}]/gu, '').replace(/\s+/g, ' ').trim();
// The same bullets the app shows under a stop (links are drawn as chips instead).
const bullets = text => String(text || '').replace(URL_RE, '').split(/\n+|\s+\|\s+|;\s+|\.\s+(?=[A-Z0-9])/).map(x => txt(x).replace(/[.;,:]$/, '')).filter(x => x.length > 1 && !/^(maps?|navigation|link|links|website|source|url)$/i.test(x)).slice(0, 8);
const hosts = (s, p) => [...new Set([p?.sourceUrl, ...String(s.notes || '').match(URL_RE) || []].filter(Boolean))].slice(0, 3).map(u => { try { return {url: u, host: new URL(u).hostname.replace(/^www\./, '')}; } catch { return null; } }).filter(Boolean);
function datesBetween(a, b) { const out = [];for (let d = new Date(a + 'T12:00Z'); d.toISOString().slice(0, 10) <= b; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));return out; }
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

/** Places boxes above and below one time line, as the app's day timeline does: each as close to its moment (a) as it
    can, stacking outward when the day is busy. Returns each box's side, x and distance from the line (y). */
function spreadPack(dims, x0, x1, gap, step) {
  const placed = [[], []], out = [];let prevSide = 1;
  for (const d of dims) { let pick = null;
    for (const side of [0, 1]) { const pref = Math.min(Math.max(x0, d.a - 20 * gap / 8), x1 - d.w);
      for (let k = 0; k <= Math.ceil(d.w * 0.9 / step); k++) for (const dir of k ? [1, -1] : [1]) { const xx = Math.min(Math.max(x0, pref + dir * k * step), x1 - d.w);
        if (d.a < xx - d.w * 0.15 || d.a > xx + d.w) continue;
        let y = 0;const hits = placed[side].filter(r => r.x < xx + d.w + gap && r.x + r.w + gap > xx).sort((p, q) => p.y - q.y);
        for (const r of hits) if (y + d.h + gap > r.y && y < r.y + r.h + gap) y = r.y + r.h + gap;
        const cost = y + Math.abs(xx - pref) * 0.35 + (side === prevSide ? 14 : 0);
        if (!pick || cost < pick.cost) pick = {side, x: xx, y, cost}; } }
    if (!pick) pick = {side: prevSide ? 0 : 1, x: Math.max(x0, Math.min(d.a, x1 - d.w)), y: Math.max(0, ...placed[prevSide ? 0 : 1].map(r => r.y + r.h + gap)), cost: 0};
    prevSide = pick.side;placed[pick.side].push({x: pick.x, y: pick.y, w: d.w, h: d.h});out.push({...d, ...pick}); }
  return {out, ext: [0, 1].map(sd => Math.max(0, ...out.filter(o => o.side === sd).map(o => o.y + o.h)))};
}

/**
 * @param {Function} JsPDF the jsPDF class
 * @param {{trip,stops,places,packing,expenses}} bundle
 * @param {{roads?:{kind:string,coords:number[][]}[], sections?:Set<string>, day?:string, paper?:'A4'|'A3'|'Letter', made?:Date, fonts?:{regular:string,medium:string}, photos?:Map<string,string>, map?:{image:string,width:number,height:number,project:Function}|null}} o
 */
export function buildPackagePdf(JsPDF, {trip, stops, places, packing = [], expenses = []}, o = {}) {
  const sections = o.sections || new Set(PACKAGE_SECTIONS.map(s => s[0])), day = o.day || '', made = o.made || new Date();
  const [W, H] = PAGES[o.paper] || PAGES.A4, k = W / 841.89, M = 28 * k;
  const doc = new JsPDF({orientation: 'landscape', unit: 'pt', format: [W, H], compress: true});
  if (o.fonts) { doc.addFileToVFS('Roboto-Regular.ttf', o.fonts.regular);doc.addFont('Roboto-Regular.ttf', 'Roboto', 'normal');doc.addFileToVFS('Roboto-Medium.ttf', o.fonts.medium);doc.addFont('Roboto-Medium.ttf', 'Roboto', 'bold'); }
  const FONT = o.fonts ? 'Roboto' : 'helvetica';
  let fs = 1;  // stop cards on a busy day are drawn a little smaller so the day fits its page
  const font = (size, bold = false, color = INK) => { doc.setFont(FONT, bold ? 'bold' : 'normal');doc.setFontSize(size * k * fs);doc.setTextColor(...rgb(color)); };
  const fill = c => doc.setFillColor(...rgb(c)), stroke = c => doc.setDrawColor(...rgb(c));
  const place = id => places.find(p => p.id === id), bookings = trip.bookings || [];
  const all = datesBetween(trip.startDate, trip.endDate), days = day ? [day] : all;
  const ordered = [...stops].sort((a, b) => a.date.localeCompare(b.date) || (mins(a.time) ?? 9999) - (mins(b.time) ?? 9999) || (a.sortOrder || 0) - (b.sortOrder || 0));
  const onDay = d => ordered.filter(s => s.date === d), nightOf = d => bookings.filter(b => b.checkIn && b.checkIn <= d && (b.checkOut || b.checkIn) > d);
  const planned = expenses.reduce((t, e) => t + (e.plannedPhp || 0), 0), spent = expenses.reduce((t, e) => t + (e.actualPhp || 0), 0);
  const lines = (text, width, size, bold) => { font(size, bold);return doc.splitTextToSize(txt(text), width); };
  let first = true, page = 0;
  // Every page: paper background, the app's teal band with the trip and the page's subject, page number below.
  const newPage = (label, sub = '') => {
    if (!first) doc.addPage([W, H], 'landscape');first = false;page++;
    fill(PAPER);doc.rect(0, 0, W, H, 'F');fill(TEAL);doc.rect(0, 0, W, 34 * k, 'F');
    font(12, true, '#ffffff');doc.text('TravelIt', M, 22 * k);font(9.5, false, '#d7e6e6');doc.text(txt(trip.title).slice(0, 90), M + 58 * k, 22 * k);
    font(9.5, true, '#ffffff');doc.text(txt(label), W - M, 22 * k, {align: 'right'});
    font(7, false, MUTED);doc.text(`${txt(trip.title)} · made with TravelIt ${made.toLocaleString('en-PH', {dateStyle: 'medium', timeStyle: 'short'})}`, M, H - 12 * k);
    doc.text(String(page), W - M, H - 12 * k, {align: 'right'});
    if (sub) { font(22, true);doc.text(txt(sub), M, 66 * k); }
    return sub ? 84 * k : 50 * k;
  };
  const card = (x, y, w, h) => { fill(CARD);stroke(RULE);doc.setLineWidth(0.6);doc.roundedRect(x, y, w, h, 8 * k, 8 * k, 'FD'); };
  const box = (x, y, done) => { stroke(INK);doc.setLineWidth(0.8);if (done) { fill(INK);doc.roundedRect(x, y, 8 * k, 8 * k, 1.2, 1.2, 'FD'); } else doc.roundedRect(x, y, 8 * k, 8 * k, 1.2, 1.2, 'S'); };

  /* ---------- Overview and map ---------- */
  if (sections.has('overview')) {
    let y = newPage(day ? shortDay(day) : 'Overview');
    const leftW = 250 * k;
    font(24, true);const title = doc.splitTextToSize(txt(trip.title), leftW);doc.text(title, M, y + 22 * k);y += 22 * k + (title.length - 1) * 27 * k + 18 * k;
    font(11, true, ACCENT);doc.text(`${longDay(day || trip.startDate)}${day ? '' : ` – ${longDay(trip.endDate)}`}`, M, y);y += 16 * k;
    if (trip.subtitle) { font(9.5, false, MUTED);const t = doc.splitTextToSize(txt(trip.subtitle), leftW);doc.text(t, M, y);y += t.length * 12 * k; }
    if (trip.departFrom) { font(9.5, false, MUTED);doc.text(doc.splitTextToSize(`Leaving from ${txt(trip.departFrom)}`, leftW)[0], M, y);y += 12 * k; }
    y += 8 * k;
    const facts = [[String(days.length), days.length === 1 ? 'day' : 'days'], [String(days.reduce((t, d) => t + onDay(d).length, 0)), 'stops'], ...(day ? [] : [[peso(planned), `planned · ${peso(spent)} paid`]])];
    const fw = (leftW - 8 * k * (facts.length - 1)) / facts.length;
    facts.forEach(([big, small], i) => { const x = M + i * (fw + 8 * k);card(x, y, fw, 40 * k);font(13, true);doc.text(big, x + 8 * k, y + 18 * k);font(7, false, MUTED);doc.text(small, x + 8 * k, y + 31 * k); });
    y += 56 * k;font(11, true);doc.text(day ? 'The day' : 'Day by day', M, y);y += 12 * k;
    for (const d of days) {
      const l = onDay(d), timed = l.filter(s => s.time), stay = nightOf(d).map(b => b.name).join(', ');
      if (y > H - 60 * k) break;
      font(9, true);doc.text(`Day ${all.indexOf(d) + 1} · ${shortDay(d)}`, M, y + 10 * k);
      font(8, false, MUTED);doc.text(`${timed.length ? `${timed[0].time}–${hhmm(Math.max(...timed.map(s => mins(s.time) + (s.durationMinutes || 0))))} · ` : ''}${l.length} stops`, M + leftW, y + 10 * k, {align: 'right'});
      const hi = l.filter(s => typeOf(s) !== 'Transport').map(s => txt(s.title)).join(' · ');
      const hl = lines(hi, leftW, 8).slice(0, 2);font(8);doc.text(hl, M, y + 21 * k);
      let yy = y + 21 * k + hl.length * 10 * k;if (stay) { font(8, false, ACCENT);doc.text(doc.splitTextToSize(`Tonight: ${txt(stay)}`, leftW)[0], M, yy);yy += 10 * k; }
      stroke(RULE);doc.setLineWidth(0.5);doc.line(M, yy, M + leftW, yy);y = yy + 6 * k;
    }
    // The map: pinned places numbered in the order they are first visited, each named where there is room.
    const mx = M + leftW + 18 * k, my = 46 * k;
    drawMap(mx, my, W - mx - M, H - my - 26 * k);
  }

  function drawMap(x, y, w, h) {
    const seen = new Map();for (const d of days) for (const s of onDay(d)) { const p = place(s.placeId);if (pinned(p) && !seen.has(p.id)) seen.set(p.id, p); }
    for (const b of day ? [] : bookings) { const p = place(b.placeId);if (pinned(p) && !seen.has(p.id)) seen.set(p.id, p); }
    const pins = [...seen.values()];
    card(x, y, w, h);
    if (!pins.length) { font(10, false, MUTED);doc.text('No pinned places yet.', x + w / 2, y + h / 2, {align: 'center'});return; }
    let project;
    if (o.map?.image) { doc.addImage(o.map.image, 'JPEG', x + 1, y + 1, w - 2, h - 2, undefined, 'FAST');project = (lat, lng) => { const [px, py] = o.map.project(lat, lng);return [x + 1 + px * (w - 2) / o.map.width, y + 1 + py * (h - 2) / o.map.height]; }; }
    else {
      const lats = pins.map(p => +p.lat), lngs = pins.map(p => +p.lng), pad = 50 * k;
      const merc = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
      const x0 = Math.min(...lngs) * Math.PI / 180, x1 = Math.max(...lngs) * Math.PI / 180, y0 = merc(Math.min(...lats)), y1 = merc(Math.max(...lats));
      const s = Math.min((w - 2 * pad) / Math.max(1e-6, x1 - x0), (h - 2 * pad) / Math.max(1e-6, y1 - y0));
      const cx = x + w / 2, cy = y + h / 2, mx0 = (x0 + x1) / 2, my0 = (y0 + y1) / 2;
      project = (lat, lng) => [cx + (lng * Math.PI / 180 - mx0) * s, cy - (merc(lat) - my0) * s];
      // Without street tiles, the roads saved on this device for offline use are drawn instead.
      if (o.roads?.length) {
        const ROAD = {'road-major': ['#e8a33d', 2.2], 'road-secondary': ['#f2d27a', 1.7], 'road-local': ['#b9c0bd', 0.8], 'road-path': ['#c9cfcc', 0.5]};
        fill('#f1eee7');doc.rect(x + 1, y + 1, w - 2, h - 2, 'F');
        doc.saveGraphicsState();doc.rect(x + 1, y + 1, w - 2, h - 2, null);doc.clip();doc.discardPath();
        for (const kind of ['road-path', 'road-local', 'road-secondary', 'road-major']) { const [c, lw] = ROAD[kind];stroke(c);doc.setLineWidth(lw * k);doc.setLineCap('round');doc.setLineJoin('round');
          for (const r of o.roads) { if ((ROAD[r.kind] ? r.kind : 'road-local') !== kind) continue;
            const pts = [];for (const [lng, lat] of r.coords) { const q = project(lat, lng), last = pts.at(-1);if (!last || Math.abs(q[0] - last[0]) + Math.abs(q[1] - last[1]) > 0.8) pts.push(q); }
            if (pts.length < 2 || pts.every(q => q[0] < x) || pts.every(q => q[0] > x + w) || pts.every(q => q[1] < y) || pts.every(q => q[1] > y + h)) continue;
            doc.lines(pts.slice(1).map((q, i) => [q[0] - pts[i][0], q[1] - pts[i][1]]), pts[0][0], pts[0][1], [1, 1], 'S'); } }
        doc.restoreGraphicsState();
        font(6, false, MUTED);doc.text('Offline road map · © OpenStreetMap contributors', x + w - 6 * k, y + h - 5 * k, {align: 'right'});
      } else { font(7.5, false, MUTED);doc.text('No street map could load (no signal and no roads saved offline); places are drawn to scale.', x + 10 * k, y + h - 9 * k); }
    }
    const r = 9 * k, at = pins.map(p => project(+p.lat, +p.lng)), pos = at.map(q => [...q]);
    // Pins that would overlap fan out in a ring, with a line back to the real spot (as on the app's map).
    const group = pins.map((_, i) => i), root = i => group[i] === i ? i : (group[i] = root(group[i]));
    for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) if (Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1]) < 2.2 * r) group[root(j)] = root(i);
    const groups = new Map();pins.forEach((_, i) => groups.set(root(i), [...(groups.get(root(i)) || []), i]));
    for (const ids of groups.values()) { if (ids.length < 2) continue;
      const c = ids.reduce((s, i) => [s[0] + at[i][0] / ids.length, s[1] + at[i][1] / ids.length], [0, 0]), rr = Math.max(2.4 * r, (r + 3 * k) / Math.sin(Math.PI / ids.length));
      ids.forEach((i, n) => { const a = -Math.PI / 2 + n * 2 * Math.PI / ids.length;pos[i] = [c[0] + rr * Math.cos(a), c[1] + rr * Math.sin(a)];
        stroke(TEAL);doc.setLineWidth(0.8);doc.line(at[i][0], at[i][1], pos[i][0], pos[i][1]);fill(TEAL);doc.circle(at[i][0], at[i][1], 1.8 * k, 'F'); }); }
    const taken = pos.map(([px, py]) => [px - r - 1, py - r - 1, px + r + 1, py + r + 1]);
    const clash = b => b[0] < x + 4 || b[1] < y + 4 || b[2] > x + w - 4 || b[3] > y + h - 4 || taken.some(t => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]);
    pins.forEach((p, i) => { const [px, py] = pos[i];fill(TEAL);stroke('#ffffff');doc.setLineWidth(1.6 * k);doc.circle(px, py, r, 'FD');font(8, true, '#ffffff');doc.text(String(i + 1), px, py + 2.9 * k, {align: 'center'});
      if (mapLink(p)) doc.link(px - r, py - r, 2 * r, 2 * r, {url: mapLink(p)}); });
    pins.forEach((p, i) => { const [px, py] = pos[i], label = txt(p.name).length > 30 ? txt(p.name).slice(0, 28) + '…' : txt(p.name);font(7.5, true);
      const lw = doc.getTextWidth(label) + 8 * k, lh = 12 * k;
      const spot = [[px + r + 3, py - lh / 2], [px - r - 3 - lw, py - lh / 2], [px - lw / 2, py - r - 3 - lh], [px - lw / 2, py + r + 3]].map(([a, b]) => [a, b, a + lw, b + lh]).find(b => !clash(b));
      if (!spot) return;taken.push(spot);fill('#ffffff');stroke(RULE);doc.setLineWidth(0.4);doc.roundedRect(spot[0], spot[1], lw, lh, 3 * k, 3 * k, 'FD');
      font(7.5, true);doc.text(label, spot[0] + 4 * k, spot[1] + 8.6 * k); });
    if (o.map?.image) { font(6, false, MUTED);doc.text('© OpenStreetMap contributors', x + w - 6 * k, y + h - 5 * k, {align: 'right'}); }
  }

  /* ---------- Day timelines ---------- */
  if (sections.has('days')) for (const d of days) {
    const l = onDay(d).filter(s => s.time), anytime = onDay(d).filter(s => !s.time), stay = nightOf(d);
    const label = `Day ${all.indexOf(d) + 1} of ${all.length} · ${shortDay(d)}`;
    // Each stop as the app draws it: time in its colour, title, place, the note bullets, link chips and photos.
    const build = (maxB, withPhotos, withWeb) => l.map(s => { const u = k * fs;
      const p = place(s.placeId), ty = typeOf(s), all = bullets(s.notes), b = all.length > maxB ? [...all.slice(0, Math.max(0, maxB - 1)), `+${all.length - Math.max(0, maxB - 1)} more in the app`] : all, web = withWeb ? hosts(s, p) : [], photos = !withPhotos ? [] : (s.keepItDocuments || []).filter(x => x.kind !== 'note').map(x => o.photos?.get(x.itemId)).filter(Boolean).slice(0, 2);
      const wText = (b.join(' ').length > 260 ? 230 : 190) * u;
      const time = `${s.time}${s.durationMinutes ? `–${hhmm(mins(s.time) + s.durationMinutes)} · ${dur(s.durationMinutes)}` : ''}${s.done ? ' · done' : ''}`;
      const title = lines(s.title, wText, 10, true), placeL = p ? lines(p.name, wText, 8) : [], notes = b.map(x => lines(x, wText - 9 * u, 8));
      let h = 26 * u + title.length * 12.5 * u + placeL.length * 10 * u + notes.reduce((t, n) => t + n.length * 10 * u, 0) + (notes.length ? 3 * u : 0);
      if (web.length) h += 18 * u;if (photos.length) h += 62 * u;
      return {s, p, ty, time, title, placeL, notes, web, photos, w: wText + 16 * u, h, start: mins(s.time), end: mins(s.time) + (s.durationMinutes || 15)};
    });
    const band = 30 * k, gap = 8 * k, anyH = anytime.length ? lines(`Any time: ${anytime.map(s => txt(s.title)).join(', ')}`, W - 2 * M, 8).length * 10 * k + 4 * k : 0, avail = H - 24 * k - 50 * k - 28 * k - anyH;
    // One true time line for the day: an hour is the same length everywhere, so each bar is as long as its stop.
    const t0 = l.length ? Math.floor(Math.min(...l.map(s => mins(s.time))) / 60) * 60 : 0, t1 = l.length ? Math.max(...l.map(s => mins(s.time) + (s.durationMinutes || 15))) : 60;
    const lx0 = M + 8 * k, lx1 = W - M - 8 * k, kx = (lx1 - lx0) / Math.max(30, t1 - t0), xOf = m => lx0 + (m - t0) * kx;
    const lay = units => spreadPack(units.map(u => ({...u, a: xOf(u.start)})), M, W - M, gap, 18 * k);
    const tall = p => p.ext[0] + p.ext[1] + band + 2 * gap;
    // The day always fits its page. Keep as much of each stop's notes as fits with the cards at a readable size
    // (the rest stays in the app, marked "+N more"); photos and link chips go before notes are cut to one line,
    // and only a very full day is drawn smaller still.
    const tries = [];
    for (const nb of [8, 6, 5, 4, 3]) for (const f of [1, 0.92, 0.85, 0.8, 0.75, 0.7]) tries.push([f, nb, 1, 1]);
    for (const nb of [3, 2]) for (const f of [0.8, 0.75, 0.7, 0.66]) tries.push([f, nb, 0, 1]);
    for (const f of [0.7, 0.66, 0.62]) tries.push([f, 2, 0, 0], [f, 1, 0, 0]);
    for (let f = 0.58; f > 0.2; f -= 0.04) tries.push([f, 1, 0, 0]);
    let units, plan;for (const [f, nb, ph, wb] of tries) { fs = f;units = build(nb, ph, wb);plan = lay(units);if (tall(plan) <= avail) break; }
    const dayScale = fs;fs = 1;
    let y = newPage(label);
    font(18, true);doc.text(longDay(d), M, y + 14 * k);
    font(9, false, MUTED);doc.text([stay.length ? `Tonight: ${stay.map(b => txt(b.name)).join(', ')}` : '', `${onDay(d).length} stop${onDay(d).length === 1 ? '' : 's'}`].filter(Boolean).join('   ·   '), W - M, y + 14 * k, {align: 'right'});y += 28 * k;
    if (anytime.length) { font(8, false, MUTED);const t = doc.splitTextToSize(`Any time: ${anytime.map(s => txt(s.title)).join(', ')}`, W - 2 * M);doc.text(t, M, y);y += t.length * 10 * k + 4 * k; }
    if (!units.length) { font(10, false, MUTED);doc.text('Nothing planned for this day.', M, y + 20 * k);continue; }
    const axisY = y + Math.max(0, (avail - tall(plan)) / 2) + plan.ext[0] + gap + band / 2;
    const out = plan.out.map(u => ({...u, top: u.side ? axisY + band / 2 + gap + u.y : axisY - band / 2 - gap - u.y - u.h}));
    const m0 = Math.min(...out.map(u => u.start));
    stroke('#9aa5a3');doc.setLineWidth(1.2);doc.line(xOf(m0) - 6 * k, axisY, xOf(t1) + 6 * k, axisY);
    const every = [60, 120, 180].find(e => e * kx >= 40 * k) || 240;
    let last = -1e9;for (let m = Math.ceil(m0 / every) * every;m <= t1;m += every) { const tx = xOf(m);if (tx - last < 36 * k) continue;last = tx;font(7, false, MUTED);doc.text(hhmm(m), tx, axisY + band / 2 - 2 * k, {align: 'center'});stroke('#9aa5a3');doc.setLineWidth(0.6);doc.line(tx, axisY - 5 * k, tx, axisY + 5 * k); }
    for (const u of out) { const x0 = xOf(u.start), x1 = Math.max(x0 + 3 * k, xOf(u.end) - 1.5 * k);
      fill(TYPE_COLOR[u.ty]);doc.roundedRect(x0, axisY - 3 * k, x1 - x0, 6 * k, 3 * k, 3 * k, 'F'); }
    // leader lines: straight up or down into the card when its start sits under it, otherwise an elbow along the card's near edge
    for (const u of out) { const x0 = xOf(u.start), from = u.side ? axisY + 3 * k : axisY - 3 * k, edge = u.side ? u.top : u.top + u.h, inside = x0 >= u.x + 6 * k && x0 <= u.x + u.w - 6 * k;
      stroke(TYPE_COLOR[u.ty]);doc.setLineWidth(0.9);
      if (inside) doc.line(x0, from, x0, edge);
      else { const ey = u.side ? edge - 5 * k : edge + 5 * k, bx = u.x + 12 * k;doc.line(x0, from, x0, ey);doc.line(x0, ey, bx, ey);doc.line(bx, ey, bx, edge); }
      fill(TYPE_COLOR[u.ty]);doc.circle(x0, from, 1.6 * k, 'F'); }
    for (const u of out) { fs = dayScale;drawUnit(u);fs = 1; }
  }
  function drawUnit(u) {
    const k0 = k, x = u.x, w = u.w;{ const k = k0 * fs;return drawUnitAt(u, x, w, k); } }
  function drawUnitAt(u, x, w, k) {
    let ty = u.top + 14 * k;
    card(x, u.top, w, u.h);fill(TYPE_COLOR[u.ty]);doc.rect(x, u.top + 6 * k, 2.4 * k, u.h - 12 * k, 'F');
    doc.circle(x + 11 * k, ty - 2.6 * k, 2.4 * k, 'F');font(8, true, TYPE_COLOR[u.ty]);doc.text(u.time, x + 17 * k, ty);
    const tag = TYPE_LABEL[u.ty].toUpperCase();font(6.5, true, TYPE_COLOR[u.ty]);doc.text(tag, x + w - 8 * k, ty, {align: 'right'});
    box(x + w - 8 * k - doc.getTextWidth(tag) - 13 * k, ty - 7.4 * k, u.s.done);
    ty += 13 * k;font(10, true);doc.text(u.title, x + 9 * k, ty);ty += u.title.length * 12.5 * k - 2 * k;
    if (u.placeL.length) { font(8, false, ACCENT);doc.text(u.placeL, x + 9 * k, ty);const url = mapLink(u.p);if (url) doc.link(x + 9 * k, ty - 8 * k, w - 18 * k, u.placeL.length * 10 * k, {url});ty += u.placeL.length * 10 * k; }
    if (u.notes.length) ty += 3 * k;
    for (const n of u.notes) { fill(TYPE_COLOR[u.ty]);doc.circle(x + 12 * k, ty - 2.6 * k, 1.3 * k, 'F');font(8, false, '#2d3837');doc.text(n, x + 18 * k, ty);ty += n.length * 10 * k; }
    if (u.web.length) { let cx = x + 9 * k;ty += 1 * k;
      for (const c of u.web) { font(7.5, true, TEAL);const cw = Math.min(doc.getTextWidth(c.host) + 18 * k, w - 18 * k);if (cx + cw > x + w - 8 * k) break;
        fill('#eef4f3');stroke('#cfe0de');doc.setLineWidth(0.4);doc.roundedRect(cx, ty - 1 * k, cw, 13 * k, 6 * k, 6 * k, 'FD');fill(TEAL);doc.circle(cx + 7 * k, ty + 5.5 * k, 3.2 * k, 'F');
        doc.text(c.host, cx + 13 * k, ty + 8.4 * k, {maxWidth: cw - 16 * k});doc.link(cx, ty - 1 * k, cw, 13 * k, {url: c.url});cx += cw + 4 * k; }
      ty += 17 * k; }
    if (u.photos.length) { const pw = (w - 18 * k - 4 * k) / 2;u.photos.forEach((img, i) => { try { doc.addImage(img, 'JPEG', x + 9 * k + i * (pw + 4 * k), ty, pw, 56 * k, undefined, 'FAST'); } catch {} }); }
  }

  /* ---------- Things to bring ---------- */
  if (sections.has('packing') && packing.length && !day) {
    const top0 = newPage('Things to bring', 'Things to bring');
    const packed = packing.filter(p => p.packed).length;font(9, false, MUTED);doc.text(`${packed} of ${packing.length} packed`, W - M, 66 * k, {align: 'right'});
    const groups = [...new Set(packing.map(p => p.group || p.category || 'Other'))], cols = 3, cw = (W - 2 * M - (cols - 1) * 14 * k) / cols;
    const label = p => p.label + (p.quantity > 1 || p.unit ? ` × ${p.quantity}${p.unit ? ' ' + p.unit : ''}` : '');
    let top = top0;const colY = Array(cols).fill(top);
    for (const g of groups) {
      const items = packing.filter(p => (p.group || p.category || 'Other') === g);
      const rows = items.map(p => ({p, t: lines(label(p), cw - 70 * k, 9), n: p.notes ? lines(p.notes, cw - 40 * k, 7.5) : []}));
      const h = 32 * k + rows.reduce((t, r) => t + r.t.length * 11 * k + r.n.length * 9 * k + 5 * k, 0);
      let c = colY.indexOf(Math.min(...colY));
      if (colY[c] + h > H - 24 * k && colY[c] > top) { top = newPage('Things to bring · continued');colY.fill(top);c = 0; }
      const x = M + c * (cw + 14 * k);let yy = colY[c];card(x, yy, cw, h);font(10.5, true);doc.text(txt(g), x + 12 * k, yy + 19 * k);
      font(8, false, MUTED);doc.text(`${items.filter(p => p.packed).length}/${items.length}`, x + cw - 12 * k, yy + 19 * k, {align: 'right'});yy += 34 * k;
      for (const r of rows) { box(x + 12 * k, yy - 7.5 * k, r.p.packed);font(9, false, r.p.packed ? MUTED : INK);doc.text(r.t, x + 27 * k, yy);
        if (r.p.owner) { font(7.5, false, MUTED);doc.text(txt(r.p.owner), x + cw - 12 * k, yy, {align: 'right'}); }
        yy += r.t.length * 11 * k;if (r.n.length) { font(7.5, false, MUTED);doc.text(r.n, x + 27 * k, yy - 2 * k);yy += r.n.length * 9 * k; } yy += 5 * k; }
      colY[c] += h + 12 * k;
    }
  }

  /* ---------- Budget ---------- */
  if (sections.has('budget') && expenses.length && !day) {
    let y = newPage('Budget', 'Budget');
    const cards = [['Planned', peso(planned), INK], ['Paid', peso(spent), CORAL], ['Left', peso(planned - spent), ACCENT]], cw = 150 * k;
    cards.forEach(([l, v, c], i) => { const x = M + i * (cw + 10 * k);card(x, y, cw, 46 * k);font(8, false, MUTED);doc.text(l, x + 10 * k, y + 15 * k);font(15, true, c);doc.text(v, x + 10 * k, y + 35 * k); });
    // By category: pale bar for planned, coral for paid, as in the app.
    const groups = [...new Set(expenses.map(e => e.group || e.category || 'Other'))].map(g => { const l = expenses.filter(e => (e.group || e.category || 'Other') === g);return {g, p: l.reduce((t, e) => t + (e.plannedPhp || 0), 0), a: l.reduce((t, e) => t + (e.actualPhp || 0), 0)}; }).sort((a, b) => b.p - a.p);
    const bx = M + 3 * (cw + 10 * k) + 10 * k, bw = W - M - bx, max = Math.max(1, ...groups.map(g => Math.max(g.p, g.a)));
    let by = y;font(10, true);doc.text('By category', bx, by + 8 * k);by += 16 * k;
    for (const g of groups.slice(0, 8)) { font(8);doc.text(txt(g.g), bx, by + 7 * k);const barX = bx + 100 * k, barW = bw - 100 * k - 105 * k;
      fill('#e6e0d6');doc.roundedRect(barX, by, Math.max(4 * k, barW * g.p / max), 8 * k, 4 * k, 4 * k, 'F');if (g.a) { fill(CORAL);doc.roundedRect(barX, by, Math.max(4 * k, barW * g.a / max), 8 * k, 4 * k, 4 * k, 'F'); }
      font(8, false, MUTED);doc.text(`${peso(g.a)} / ${peso(g.p)}`, bx + bw, by + 7 * k, {align: 'right'});by += 13 * k; }
    y = Math.max(y + 60 * k, by + 8 * k);
    // Every cost, as a table.
    const cols = [['Item', 0.36], ['Category', 0.14], ['Day', 0.12], ['Planned', 0.12, 'r'], ['Paid', 0.12, 'r'], ['Left', 0.14, 'r']], tw = W - 2 * M;
    const head = () => { fill(TEAL);doc.rect(M, y, tw, 18 * k, 'F');let cx = M;font(8, true, '#ffffff');for (const [c, f, al] of cols) { doc.text(c, al ? cx + f * tw - 8 * k : cx + 8 * k, y + 12 * k, {align: al ? 'right' : 'left'});cx += f * tw; } y += 18 * k; };
    head();
    expenses.forEach((e, i) => {
      const item = lines(e.label, cols[0][1] * tw - 16 * k, 8.5, true), note = e.notes ? lines(e.notes, cols[0][1] * tw - 16 * k, 7) : [], h = 8 * k + item.length * 10.5 * k + note.length * 8.5 * k;
      if (y + h > H - 46 * k) { y = newPage('Budget · continued');head(); }
      fill(i % 2 ? CARD : '#f1ece4');doc.rect(M, y, tw, h, 'F');let cx = M;
      font(8.5, true);doc.text(item, cx + 8 * k, y + 11 * k);if (note.length) { font(7, false, MUTED);doc.text(note, cx + 8 * k, y + 11 * k + item.length * 10.5 * k); } cx += cols[0][1] * tw;
      const has = e.plannedPhp !== null && e.plannedPhp !== undefined, left = has ? e.plannedPhp - (e.actualPhp || 0) : null;
      [txt(e.group || e.category || ''), e.date ? shortDay(e.date) : 'Whole trip', has ? peso(e.plannedPhp) : '—', e.actualPhp ? peso(e.actualPhp) : '—', left === null ? '' : peso(left)].forEach((v, j) => {
        const [, f, al] = cols[j + 1];font(8.5, false, j === 3 && e.actualPhp ? CORAL : INK);doc.text(v, al ? cx + f * tw - 8 * k : cx + 8 * k, y + 11 * k, {align: al ? 'right' : 'left'});cx += f * tw; });
      y += h;
    });
    fill(INK);doc.rect(M, y, tw, 20 * k, 'F');font(9, true, '#ffffff');doc.text('Total', M + 8 * k, y + 13.5 * k);
    let cx = M + (cols[0][1] + cols[1][1] + cols[2][1]) * tw;[planned, spent, planned - spent].forEach((v, j) => { cx += cols[j + 3][1] * tw;doc.text(peso(v), cx - 8 * k, y + 13.5 * k, {align: 'right'}); });
  }

  /* ---------- Bookings ---------- */
  if (sections.has('bookings') && bookings.length && !day) {
    const y0 = newPage('Bookings', 'Bookings');const cw = (W - 2 * M - 14 * k) / 2;let colY = [y0, y0];
    for (const b of [...bookings].sort((a, c) => (a.checkIn || '').localeCompare(c.checkIn || ''))) {
      const p = place(b.placeId), notes = b.notes ? lines(b.notes, cw - 24 * k, 8) : [], h = (p ? 58 : 46) * k + notes.length * 10 * k;
      let col = colY[0] <= colY[1] ? 0 : 1;if (colY[col] + h > H - 24 * k) { const ny = newPage('Bookings · continued');colY = [ny, ny];col = 0; }
      const x = M + col * (cw + 14 * k), yy = colY[col];card(x, yy, cw, h);
      const status = txt(b.status || 'To confirm').toUpperCase(), ok = /confirm|paid|booked/i.test(b.status || '') && !/not/i.test(b.status || '');
      font(7.5, true, ok ? ACCENT : CORAL);const sw = doc.getTextWidth(status) + 12 * k;fill(ok ? '#dff1ea' : '#fbe3d9');doc.roundedRect(x + cw - 12 * k - sw, yy + 9 * k, sw, 13 * k, 6 * k, 6 * k, 'F');doc.text(status, x + cw - 12 * k - sw / 2, yy + 18 * k, {align: 'center'});
      font(11, true);doc.text(doc.splitTextToSize(txt(b.name), cw - sw - 36 * k)[0], x + 12 * k, yy + 19 * k);
      font(8.5, false, MUTED);doc.text(`${b.checkIn ? shortDay(b.checkIn) : ''}${b.checkOut && b.checkOut !== b.checkIn ? ` – ${shortDay(b.checkOut)}` : ''}${b.confirmation ? `   ·   Ref ${txt(b.confirmation)}` : ''}${b.amountPhp ? `   ·   ${peso(b.amountPhp)}` : ''}`, x + 12 * k, yy + 33 * k);
      let ny = yy + 45 * k;if (p) { font(8.5, false, ACCENT);doc.text(doc.splitTextToSize(txt(p.name), cw - 24 * k)[0], x + 12 * k, ny);const url = mapLink(p);if (url) doc.link(x + 12 * k, ny - 8 * k, cw - 24 * k, 10 * k, {url});ny += 12 * k; }
      if (notes.length) { font(8, false, '#2d3837');doc.text(notes, x + 12 * k, ny); }
      colY[col] += h + 10 * k;
    }
  }

  /* ---------- Places and contacts ---------- */
  if (sections.has('places')) {
    const used = new Set(days.flatMap(d => onDay(d).map(s => s.placeId)).concat(day ? [] : bookings.map(b => b.placeId)).filter(Boolean));
    const list = places.filter(p => used.has(p.id)).sort((a, b) => a.name.localeCompare(b.name));
    if (list.length) {
      const y0 = newPage('Places and contacts', 'Places and contacts');const cw = (W - 2 * M - 2 * 12 * k) / 3, colY = [y0, y0, y0];
      for (const p of list) {
        const notes = p.notes ? lines(String(p.notes).replace(URL_RE, '').replace(/\n+/g, ' · '), cw - 24 * k, 7.5) : [], h = 36 * k + notes.length * 9 * k;
        let c = colY.indexOf(Math.min(...colY));if (colY[c] + h > H - 24 * k) { const ny = newPage('Places and contacts · continued');colY.fill(ny);c = 0; }
        const x = M + c * (cw + 12 * k), yy = colY[c];card(x, yy, cw, h);font(9.5, true);doc.text(doc.splitTextToSize(txt(p.name), cw - 70 * k)[0], x + 12 * k, yy + 16 * k);
        const url = mapLink(p);if (url) { font(8, true, ACCENT);doc.text('Open map', x + cw - 12 * k, yy + 16 * k, {align: 'right'});doc.link(x + cw - 60 * k, yy + 6 * k, 50 * k, 14 * k, {url}); }
        font(7.5, false, MUTED);doc.text(pinned(p) ? `${Number(p.lat).toFixed(5)}, ${Number(p.lng).toFixed(5)}` : 'No exact pin', x + 12 * k, yy + 27 * k);
        if (notes.length) { font(7.5, false, '#2d3837');doc.text(notes, x + 12 * k, yy + 38 * k); }
        colY[c] += h + 10 * k;
      }
    }
  }

  /* ---------- Trip notes ---------- */
  if (sections.has('notes') && trip.notes && !day) {
    const top = newPage('Trip notes', 'Trip notes'), cw = (W - 2 * M - 20 * k) / 2;let y = top, col = 0;
    for (const para of String(trip.notes).split(/\n/)) {
      const t0 = para.trim(), head = t0 && t0.length < 40 && !/[.:[\]→]/.test(t0), t = t0 ? lines(t0, cw, head ? 11 : 8.5, head) : [];
      const h = t.length * (head ? 15 : 11) * k + (head ? 8 : 3) * k || 6 * k;
      if (y + h > H - 26 * k) { if (col === 0) { col = 1;y = top; } else { y = newPage('Trip notes · continued');col = 0; } }
      if (t.length) { font(head ? 11 : 8.5, head, head ? ACCENT : INK);doc.text(t, M + col * (cw + 20 * k), y + 8 * k); } y += h;
    }
  }
  if (first) { newPage('Trip package');font(11, false, MUTED);doc.text('Nothing chosen to include.', M, 80 * k); }
  doc.setProperties({title: `${txt(trip.title)}${day ? ' · ' + shortDay(day) : ''} · trip package`, creator: 'TravelIt'});
  return doc;
}

/* ---------- In the app: load jsPDF and fonts once, fetch map tiles and photos, make the file ---------- */
const VENDOR = new URL('../vendor/', import.meta.url).href;
let ready = null;
const b64 = buf => { let s = '';const a = new Uint8Array(buf);for (let i = 0;i < a.length;i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000));return btoa(s); };
function script(src) { return new Promise((ok, fail) => { const s = document.createElement('script');s.src = src;s.onload = ok;s.onerror = () => fail(Error('The PDF maker could not load. Connect once to download it.'));document.head.append(s); }); }
async function load() {
  ready ||= (async () => { if (!window.jspdf?.jsPDF) await script(VENDOR + 'jspdf/jspdf.umd.min.js');
    const [regular, medium] = await Promise.all(['Roboto-Regular.ttf', 'Roboto-Medium.ttf'].map(async f => { const r = await fetch(VENDOR + 'fonts/' + f);if (!r.ok) throw Error('The PDF font could not load.');return b64(await r.arrayBuffer()); }));
    return {JsPDF: window.jspdf.jsPDF, fonts: {regular, medium}}; })().catch(e => { ready = null;throw e; });
  return ready;
}
/** A street map behind the pins from OpenStreetMap tiles (saved offline areas come from the device), or null. */
async function staticMap(points, width, height) {
  if (!points.length || typeof document === 'undefined') return null;
  const lat2y = lat => (1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2, lng2x = lng => (lng + 180) / 360;
  const xs = points.map(p => lng2x(p[1])), ys = points.map(p => lat2y(p[0])), scale = 2;  // tiles drawn at half size: sharper on paper
  let z = 16;for (;z > 3;z--) { const span = 256 * 2 ** z / scale;if ((Math.max(...xs) - Math.min(...xs)) * span <= width * 0.8 && (Math.max(...ys) - Math.min(...ys)) * span <= height * 0.8) break; }
  const span = 256 * 2 ** z / scale, t = 256 / scale, cx = (Math.max(...xs) + Math.min(...xs)) / 2 * span, cy = (Math.max(...ys) + Math.min(...ys)) / 2 * span, left = cx - width / 2, top = cy - height / 2;
  const canvas = document.createElement('canvas');canvas.width = width;canvas.height = height;const ctx = canvas.getContext('2d');ctx.fillStyle = '#e8e4dc';ctx.fillRect(0, 0, width, height);
  const jobs = [];let got = 0;
  for (let tx = Math.floor(left / t);tx <= Math.floor((left + width) / t);tx++) for (let ty = Math.floor(top / t);ty <= Math.floor((top + height) / t);ty++) {
    if (ty < 0 || ty >= 2 ** z) continue;const wx = ((tx % 2 ** z) + 2 ** z) % 2 ** z;
    jobs.push(fetch(`https://tile.openstreetmap.org/${z}/${wx}/${ty}.png`, {mode: 'cors'}).then(r => r.ok ? r.blob() : null).then(b => b && createImageBitmap(b)).then(img => { if (img) { ctx.drawImage(img, tx * t - left, ty * t - top, t, t);got++; } }).catch(() => {}));
  }
  await Promise.race([Promise.all(jobs), new Promise(r => setTimeout(r, 12000))]);
  if (!got) return null;
  return {image: canvas.toDataURL('image/jpeg', 0.85), width, height, project: (lat, lng) => [lng2x(lng) * span - left, lat2y(lat) * span - top]};
}
/** Makes the package PDF. `photo(ref)` may return a cached image (data URL) for a stop's photo. */
export async function makePackagePdf(bundle, options = {}, {photo, roads} = {}) {
  const {JsPDF, fonts} = await load(), sections = options.sections || new Set(PACKAGE_SECTIONS.map(s => s[0]));
  const pins = [];for (const s of bundle.stops) { const p = bundle.places.find(x => x.id === s.placeId);if (pinned(p) && (!options.day || s.date === options.day)) pins.push([+p.lat, +p.lng]); }
  const [W, H] = PAGES[options.paper] || PAGES.A4, k = W / 841.89;
  const map = sections.has('overview') ? await staticMap(pins, Math.round((W - 2 * 28 * k - 268 * k) * 2), Math.round((H - 72 * k) * 2)).catch(() => null) : null;
  const pts = pins.length ? pins : [], box = pts.length && {minLat: Math.min(...pts.map(p => p[0])) - 0.05, maxLat: Math.max(...pts.map(p => p[0])) + 0.05, minLng: Math.min(...pts.map(p => p[1])) - 0.05, maxLng: Math.max(...pts.map(p => p[1])) + 0.05};
  const roadLines = !map && box && roads && sections.has('overview') ? await roads(box).catch(() => []) : [];
  const photos = new Map();
  if (photo && sections.has('days')) for (const s of bundle.stops) for (const d of (s.keepItDocuments || []).filter(x => x.kind !== 'note').slice(0, 2)) { if (photos.has(d.itemId)) continue;const u = await photo(d).catch(() => null);if (u) photos.set(d.itemId, u); }
  return buildPackagePdf(JsPDF, bundle, {...options, sections, fonts, map, photos, roads: roadLines}).output('blob');
}
