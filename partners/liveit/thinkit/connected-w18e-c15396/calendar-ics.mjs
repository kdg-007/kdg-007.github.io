// Calendar files (.ics, iCalendar) in and out of LiveIt. Reading turns each event into LiveIt's own event shape
// (local date and time on this device); writing turns LiveIt events into a file any calendar app can import
// (Apple Calendar / iCloud, Google Calendar, Outlook). Pure functions: no network, no storage.

const pad = n => String(n).padStart(2, '0');
const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const clock = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Lines of an .ics file, with folded lines joined back together (RFC 5545 §3.1). */
function unfold(text) {
  return String(text).replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n').filter(Boolean);
}
function unescapeText(v) { return v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1'); }
function escapeText(v) { return String(v).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1'); }

/** A wall-clock time in a named time zone, as a real moment. */
function zoned(y, mo, d, h, mi, s, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  try {
    const f = new Intl.DateTimeFormat('en-US', {timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'});
    const offsetAt = t => { const p = Object.fromEntries(f.formatToParts(new Date(t)).map(x => [x.type, x.value]));return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - t; };
    let t = guess - offsetAt(guess);t = guess - offsetAt(t);return new Date(t);
  } catch { return new Date(y, mo - 1, d, h, mi, s); }
}
/** DTSTART / DTEND value → {allDay, date: Date} (dates as local midnight; times as real moments). */
function readWhen(value, params) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (params.VALUE === 'DATE' || h === undefined) return {allDay: true, date: new Date(+y, +mo - 1, +d)};
  if (z) return {allDay: false, date: new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +(s || 0)))};
  if (params.TZID) return {allDay: false, date: zoned(+y, +mo, +d, +h, +mi, +(s || 0), params.TZID.replace(/^"|"$/g, ''))};
  return {allDay: false, date: new Date(+y, +mo - 1, +d, +h, +mi, +(s || 0))};
}
function readDuration(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m) return 0;
  return (m[1] === '-' ? -1 : 1) * ((+m[2] || 0) * 604800 + (+m[3] || 0) * 86400 + (+m[4] || 0) * 3600 + (+m[5] || 0) * 60 + (+m[6] || 0)) * 1000;
}

/**
 * Reads an .ics file. Returns {events, skipped, notes}: events in LiveIt's shape
 * {uid, body, date, time, endDate, endTime, allDay, repeat, location, description, sourceRepeat}.
 */
export function readIcs(text) {
  const lines = unfold(text), events = [], notes = new Set();let cur = null, depth = [], skipped = 0;
  for (const line of lines) {
    const i = line.indexOf(':');if (i < 0) continue;
    const head = line.slice(0, i), value = line.slice(i + 1), [nameRaw, ...ps] = head.split(';'), name = nameRaw.toUpperCase();
    const params = Object.fromEntries(ps.map(p => { const j = p.indexOf('=');return [p.slice(0, j).toUpperCase(), p.slice(j + 1)]; }));
    if (name === 'BEGIN') { depth.push(value.toUpperCase());if (value.toUpperCase() === 'VEVENT' && depth.length === 2) cur = {}; continue; }
    if (name === 'END') { const what = depth.pop();if (what === 'VEVENT' && cur) { const e = finish(cur, notes);if (e) events.push(e);else skipped++;cur = null; } continue; }
    if (!cur || depth.at(-1) !== 'VEVENT') continue;
    if (name === 'SUMMARY') cur.summary = unescapeText(value);
    else if (name === 'DTSTART') cur.start = readWhen(value, params);
    else if (name === 'DTEND') cur.end = readWhen(value, params);
    else if (name === 'DURATION') cur.duration = readDuration(value);
    else if (name === 'UID') cur.uid = value.trim();
    else if (name === 'RRULE') cur.rrule = value.trim();
    else if (name === 'LOCATION') cur.location = unescapeText(value);
    else if (name === 'DESCRIPTION') cur.description = unescapeText(value);
    else if (name === 'STATUS') cur.status = value.trim().toUpperCase();
  }
  return {events, skipped, notes: [...notes]};
}
function finish(e, notes) {
  if (!e.start || e.status === 'CANCELLED') return null;
  const start = e.start.date;let end = e.end?.date || (e.duration ? new Date(start.getTime() + e.duration) : null);
  const allDay = e.start.allDay;
  if (allDay) {
    // All-day ends are exclusive in calendar files; LiveIt keeps the last day itself.
    const last = end && end > start ? new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1) : start;
    end = last < start ? start : last;
  }
  if (!end || end < start) end = start;
  const freq = /FREQ=([A-Z]+)/.exec(e.rrule || '')?.[1] || '';
  let repeat = 'none';
  if (freq === 'YEARLY' && !/INTERVAL=(?!1\b)\d+|COUNT=|UNTIL=/.test(e.rrule)) repeat = 'yearly';
  else if (freq) notes.add('Some events repeat in a way LiveIt does not support yet (only yearly). Their first date was imported; the full series stays in the original calendar.');
  const body = (e.summary || '').trim() || 'Untitled event';
  const sameDay = isoDay(end) === isoDay(start);
  return {uid: e.uid || '', body, date: isoDay(start), time: allDay ? '' : clock(start), endDate: isoDay(end), endTime: allDay ? '' : (sameDay && end.getTime() === start.getTime() ? '' : clock(end)), allDay, repeat, location: e.location || '', description: e.description || '', sourceRepeat: freq && repeat === 'none' ? freq.toLowerCase() : ''};
}

/** Writes LiveIt events as an .ics file (times are written as this device's local time zone). */
export function writeIcs(events, {name = 'LiveIt', now = new Date(), timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone} = {}) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const day = iso => iso.replace(/-/g, ''), plusDay = iso => { const [y, m, d] = iso.split('-').map(Number), t = new Date(y, m - 1, d + 1);return isoDay(t); };
  const fold = l => { const out = [];let s = l;while (s.length > 74) { out.push(s.slice(0, 74));s = ' ' + s.slice(74); }out.push(s);return out.join('\r\n'); };
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//KeepIt Suite//LiveIt//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${escapeText(name)}`, `X-WR-TIMEZONE:${timeZone}`];
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${String(e.id || e.uid || Math.random().toString(36).slice(2))}@liveit.keepit`, `DTSTAMP:${stamp}`, `SUMMARY:${escapeText(e.body || 'Event')}`);
    if (e.allDay || !e.time) lines.push(`DTSTART;VALUE=DATE:${day(e.date)}`, `DTEND;VALUE=DATE:${day(plusDay(e.endDate || e.date))}`);
    else {
      const endDay = e.endDate || e.date, endClock = e.endTime || '';
      lines.push(`DTSTART;TZID=${timeZone}:${day(e.date)}T${e.time.replace(':', '')}00`);
      if (endClock) lines.push(`DTEND;TZID=${timeZone}:${day(endDay)}T${endClock.replace(':', '')}00`);
      else lines.push('DURATION:PT1H');
    }
    if (e.repeat === 'yearly') lines.push('RRULE:FREQ=YEARLY');
    if (e.categories?.length) lines.push(`CATEGORIES:${e.categories.map(escapeText).join(',')}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
