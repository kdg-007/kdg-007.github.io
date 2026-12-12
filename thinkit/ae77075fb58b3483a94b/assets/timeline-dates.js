/* ThinkIt Timeline: reading dates the way people write them in history notes.
   "18 Jun 1955", "Jul 1956", "1902", "1913–1921*", "17th century", "18th–19th centuries",
   "Early 1900s*", "Early 20th century", "After 1935; by 1948*", "c. 1880", "before 1800".
   Before the common era: "3500 BCE", "10000–8000 BCE", "6th century BCE", "200 BCE–600 CE", "70–80 CE", "AD 79".
   A trailing * marks an uncertain date (explained in the page notes).
   Times are decimal years: 1955.46 is mid-June 1955; years BCE are negative (3500 BCE runs from -3500 to -3499). */

const MONTHS = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const monthIndex = word => MONTHS.indexOf(String(word || '').slice(0, 3).toLowerCase());
const PART = {early: [0, 1 / 3], mid: [1 / 3, 2 / 3], late: [2 / 3, 1]};

/** @returns {{label:string,start:number,end:number,precision:string,approx:boolean,uncertain:boolean,ok:boolean}} */
export function parseWhen(input) {
  const raw = String(input || '').trim();
  const uncertain = /\*\s*$/.test(raw);
  const label = raw.replace(/\*+\s*$/, '').trim();
  const s = label.toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, ' ');
  const out = (start, end, precision, approx = false) => ({label, start, end: Math.max(start, end), precision, approx, uncertain, ok: Number.isFinite(start)});
  let m;
  // After X; by Y  /  between X and Y
  if ((m = s.match(/after\s+(.+?)\s*[;,]\s*(?:by|before)\s+(.+)$/)) || (m = s.match(/between\s+(.+?)\s+and\s+(.+)$/))) {
    const a = parseWhen(m[1]), b = parseWhen(m[2]);
    if (a.ok && b.ok) return out(a.end, b.end, 'range', true);
  }
  if ((m = s.match(/^(?:after|since|from)\s+(.+)$/))) { const a = parseWhen(m[1]); if (a.ok) return out(a.end, a.end, a.precision, true); }
  if ((m = s.match(/^(?:before|by|until)\s+(.+)$/))) { const a = parseWhen(m[1]); if (a.ok) return out(a.start, a.start, a.precision, true); }
  if ((m = s.match(/^(?:c\.?|ca\.?|circa|about|around|approx\.?)\s*(.+)$/))) { const a = parseWhen(m[1]); if (a.ok) return {...a, label, approx: true, uncertain}; }
  if (ERA.test(s)) return eraDate(s, label, uncertain);
  // Two dates of different kinds joined by a dash: "1580s–17th century", "1902–early 1910s"
  { const parts = s.split(/\s+-\s+|(?<=\d|s|y)-(?=\d|early|mid|late)/);
    if (parts.length === 2 && !/^\d+$/.test(parts[1])) { const a = parseWhen(parts[0]), b = parseWhen(parts[1]);
      if (a.ok && b.ok && b.end > a.start) return out(Math.min(a.start, b.start), Math.max(a.end, b.end), 'range', a.approx || b.approx); } }
  // 18th-19th centuries
  if ((m = s.match(/(\d{1,2})(?:st|nd|rd|th)?\s*-\s*(\d{1,2})(?:st|nd|rd|th)\s+centur/))) return out((+m[1] - 1) * 100, +m[2] * 100, 'century');
  // early/mid/late 20th century
  if ((m = s.match(/(?:(early|mid|late)[\s-]+)?(\d{1,2})(?:st|nd|rd|th)\s+centur/))) {
    const base = (+m[2] - 1) * 100, [a, b] = PART[m[1]] || [0, 1];
    return out(base + a * 100, base + b * 100, 'century', !!m[1]);
  }
  // 1830s–1860s / 1633–1640s: spans that start or end with a decade
  if ((m = s.match(/^(\d{3,4})(s?)\s*-\s*(\d{3,4})(s?)$/)) && (m[2] || m[4])) {
    const size = (t, plural) => !plural ? 1 : /00$/.test(t) ? 100 : 10, a = +m[1], b = +m[3] + size(m[3], m[4]);
    if (b > a) return out(a, b, 'range');
  }
  // early 1900s (a century) / mid 1950s (a decade)
  if ((m = s.match(/(?:(early|mid|late)[\s-]+)?(\d{2})00s\b/))) {
    const base = +m[2] * 100, [a, b] = PART[m[1]] || [0, 1];
    return out(base + a * 100, base + b * 100, 'century', !!m[1]);
  }
  if ((m = s.match(/(?:(early|mid|late)[\s-]+)?(\d{3})0s\b/))) {
    const base = +m[2] * 10, [a, b] = PART[m[1]] || [0, 1];
    return out(base + a * 10, base + b * 10, 'decade', !!m[1]);
  }
  // 18 Jun 1955 / June 18, 1955 / 1955-06-18
  if ((m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/))) return out(day(+m[1], +m[2] - 1, +m[3]), day(+m[1], +m[2] - 1, +m[3]), 'day');
  if ((m = s.match(/(\d{1,2})\s+([a-z]{3,})\.?,?\s+(\d{3,4})/)) && monthIndex(m[2]) >= 0) return out(day(+m[3], monthIndex(m[2]), +m[1]), day(+m[3], monthIndex(m[2]), +m[1]), 'day');
  if ((m = s.match(/([a-z]{3,})\.?\s+(\d{1,2}),?\s+(\d{3,4})/)) && monthIndex(m[1]) >= 0) return out(day(+m[3], monthIndex(m[1]), +m[2]), day(+m[3], monthIndex(m[1]), +m[2]), 'day');
  // Jul 1956
  if ((m = s.match(/([a-z]{3,})\.?\s+(\d{3,4})/)) && monthIndex(m[1]) >= 0) { const y = +m[2], i = monthIndex(m[1]); return out(y + i / 12, y + (i + 1) / 12, 'month'); }
  // 1913-1921 / 1913-21
  if ((m = s.match(/(\d{3,4})\s*-\s*(\d{2,4})\b/))) {
    const a = +m[1]; let b = +m[2];
    if (m[2].length < m[1].length) b = +(m[1].slice(0, m[1].length - m[2].length) + m[2]);
    if (b >= a) return out(a, b + 1, 'range');
  }
  if ((m = s.match(/\b(\d{3,4})\b/))) return out(+m[1], +m[1] + 1, 'year');
  return {label, start: NaN, end: NaN, precision: 'unknown', approx: false, uncertain, ok: false};
}
// BCE / BC / CE / AD, on either or both ends of a span; an unmarked start takes the end's era ("30–20 BCE").
const ERA = /(?:^|[\s\d])(?:bce|b\.c\.e?\.?|bc|ce|c\.e\.|ad|a\.d\.)(?=$|[\s\-,;.)])/;
const eraOf = t => /(?:^|[\s\d])(?:bce|b\.c\.e?\.?|bc)(?=$|[\s\-,;.)])/.test(t) ? -1 : ERA.test(t) ? 1 : 0;
function plainPart(t) {
  const bare = t.replace(/(?:^|(?<=[\s\d]))(?:bce|b\.c\.e?\.?|bc|ce|c\.e\.|ad|a\.d\.)(?=$|[\s\-,;.)])/g, ' ').replace(/\s+/g, ' ').trim();
  let m;
  if ((m = bare.match(/^(?:(?:c\.?|ca\.?|circa|about|around)\s*)?(\d{1,5})$/))) return {start: +m[1], end: +m[1] + 1, precision: 'year', approx: /^\D/.test(bare), ok: true};
  const w = parseWhen(bare);return w.ok ? w : null;
}
const flip = (w, sign) => sign < 0 ? {...w, start: 1 - w.end, end: 1 - w.start} : w;
function eraDate(s, label, uncertain) {
  const fail = {label, start: NaN, end: NaN, precision: 'unknown', approx: false, uncertain, ok: false};
  const parts = s.split(/\s*-\s*(?=\S)/);
  if (parts.length === 2 && /\d/.test(parts[0]) && /\d/.test(parts[1])) {
    const sb = eraOf(parts[1]) || 1, sa = eraOf(parts[0]) || sb;
    const a = plainPart(parts[0]), b = plainPart(parts[1]);if (!a || !b) return fail;
    const A = flip(a, sa), B = flip(b, sb);
    return {label, start: Math.min(A.start, B.start), end: Math.max(A.end, B.end), precision: 'range', approx: !!(a.approx || b.approx), uncertain, ok: true};
  }
  const w = plainPart(s);if (!w) return fail;
  return {...flip(w, eraOf(s) || 1), label, uncertain, ok: true, approx: !!w.approx};
}
/** "3500 BCE", "1 CE", "1955": how a decimal year reads, for labels and the editor. */
export function yearLabel(v, withEra = false) {
  const year = Math.floor(v + 1e-9);  // N BCE runs from -N to -N+1; 0 to 1 is folded into 1 CE
  return year < 0 ? `${-year} BCE` : withEra ? `${Math.max(1, year)} CE` : String(Math.max(1, year));
}
function day(y, month, d) { const start = Date.UTC(y, 0, 1), next = Date.UTC(y + 1, 0, 1); return y + (Date.UTC(y, month, d) - start) / (next - start); }

/** A date as people write it, to the month when `fine` (e.g. "Mar 1872"), else the year ("1872", "44 BCE"). */
export function whenText(t, fine = false) {
  const year = Math.floor(t + 1e-9);
  if (fine && year >= 1) return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Math.min(11, Math.floor((t - year) * 12 + 1e-9))]} ${year}`;
  return yearLabel(t);
}
/** Plain words for how a date was read, for the editor. */
export function describeWhen(w) {
  if (!w.ok) return 'Not a date I can place yet: try "18 Jun 1955", "1913–1921", "17th century" or "Early 1900s".';
  const y = v => yearLabel(v, w.start < 0);
  const kind = {day: 'a day', month: 'a month', year: 'a year', range: 'a span', decade: 'a decade', century: 'a century'}[w.precision] || 'a time';
  const span = w.end - w.start > 1.01 ? `${y(w.start)}–${y(w.end - 1e-6)}` : y(w.start);
  return `Placed at ${span} (${kind}${w.approx ? ', approximate' : ''})${w.uncertain ? ' · marked uncertain *' : ''}`;
}

/** Year ticks for a span, about every 80–140 px. */
export function yearTicks(t0, t1, width) {
  const bce = t0 < 0;
  const span = Math.max(1e-6, t1 - t0), want = Math.max(2, Math.floor(width / 110));
  const steps = [1 / 12, 1 / 4, 1 / 2, 1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000];
  const step = steps.find(st => span / st <= want) || 10000;
  const out = [];
  for (let v = Math.ceil(t0 / step - 1e-9) * step; v <= t1 + 1e-9; v += step) {
    const year = Math.floor(v + 1e-9), month = Math.round((v - year) * 12);
    out.push({t: v, label: step < 1 ? `${MONTHS[month % 12][0].toUpperCase()}${MONTHS[month % 12].slice(1)} ${year}` : yearLabel(v, bce && year >= 0)});
  }
  return out;
}

/**
 * Where each event sits across the page, for one of three time scales:
 *  even: in order, equal spacing ("not to scale");
 *  true: proportional to time;
 *  compressed: proportional, but empty stretches longer than `squeeze` × the typical gap are cut short (marked ⫽).
 */
export function timeScale(events, mode, x0, x1, squeeze = 3) {
  const list = events.filter(e => e.when.ok);
  if (!list.length) return {x: () => (x0 + x1) / 2, ticks: [], breaks: []};
  if (mode === 'even') {
    const order = new Map([...list].sort(byWhen).map((e, i) => [e.id, i]));
    const at = i => x0 + (i + 0.5) / list.length * (x1 - x0);
    return {x: e => at(order.get(e.id) ?? 0), xEnd: e => at(order.get(e.id) ?? 0), ticks: [], breaks: []};
  }
  let t0 = Math.min(...list.map(e => e.when.start)), t1 = Math.max(...list.map(e => e.when.end));
  const pad = Math.max((t1 - t0) * 0.04, 0.5);t0 -= pad;t1 += pad;
  let knots = [[t0, 0], [t1, 1]], breaks = [];
  if (mode === 'compressed') {
    const pts = [...new Set(list.flatMap(e => [e.when.start, e.when.end]).concat([t0, t1]))].sort((a, b) => a - b);
    const gaps = pts.slice(1).map((v, i) => v - pts[i]).filter(g => g > 1e-6).sort((a, b) => a - b);
    const typical = gaps[Math.floor(gaps.length / 2)] || 1, cap = Math.max(typical * squeeze, (t1 - t0) / 40);
    let acc = 0;knots = [[pts[0], 0]];
    for (let i = 1; i < pts.length; i++) {
      const g = pts[i] - pts[i - 1], w = Math.min(g, cap);
      if (g > cap * 1.05) breaks.push(acc + w / 2);
      acc += w;knots.push([pts[i], acc]);
    }
    knots = knots.map(([t, v]) => [t, v / (acc || 1)]);breaks = breaks.map(b => b / (acc || 1));
  }
  const f = t => {
    if (t <= knots[0][0]) return knots[0][1];
    for (let i = 1; i < knots.length; i++) if (t <= knots[i][0]) {const [a, fa] = knots[i - 1], [b, fb] = knots[i];return fa + (fb - fa) * (b > a ? (t - a) / (b - a) : 0);}
    return knots.at(-1)[1];
  };
  const X = t => x0 + f(t) * (x1 - x0);
  const ticks = yearTicks(t0, t1, x1 - x0).map(k => ({...k, x: X(k.t)}))
    .filter((k, i, all) => !i || k.x - all[i - 1].x > 46);
  // The other way: the date at a point on the line (for dragging an event along it with the Pencil).
  const T = x => { const u = Math.max(0, Math.min(1, (x - x0) / ((x1 - x0) || 1)));
    for (let i = 1; i < knots.length; i++) if (u <= knots[i][1]) { const [a, fa] = knots[i - 1], [b, fb] = knots[i];return a + (fb > fa ? (u - fa) / (fb - fa) : 0) * (b - a); }
    return knots.at(-1)[0]; };
  return {x: e => X(e.when.start), xEnd: e => X(e.when.end), t: T, ticks, breaks: breaks.map(b => x0 + b * (x1 - x0))};
}
export const byWhen = (a, b) => (a.when.start - b.when.start) || (a.when.end - b.when.end) || ((a.order ?? 0) - (b.order ?? 0));
