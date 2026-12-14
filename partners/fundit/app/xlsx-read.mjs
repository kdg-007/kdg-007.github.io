// Minimal, safe .xlsx reader for FundIt imports. Runs on the device; nothing is uploaded.
// Reads cell values only (cached results for formulas — formulas are never evaluated), refuses
// oversized or malformed files, and only looks at the workbook parts it needs.
const LIMITS = {fileBytes: 10 * 2 ** 20, entryBytes: 20 * 2 ** 20, totalBytes: 60 * 2 ** 20, entries: 400, rows: 5000, cols: 60};

function u16(b, o) { return b[o] | (b[o + 1] << 8); }
function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 2 ** 24; }

// Central directory → {name: {method, offset, size, csize}}
function listZip(b) {
  if (b.length > LIMITS.fileBytes) throw Error('This file is too large to be a FundIt import workbook (over 10 MB).');
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (u32(b, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw Error('This is not an Excel workbook (.xlsx).');
  const count = u16(b, eocd + 10), cdOffset = u32(b, eocd + 16);
  if (count > LIMITS.entries) throw Error('This workbook has too many parts to read safely.');
  const out = {}, dec = new TextDecoder();
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (u32(b, p) !== 0x02014b50) throw Error('This workbook is damaged.');
    const method = u16(b, p + 10), csize = u32(b, p + 20), size = u32(b, p + 24), nl = u16(b, p + 28), xl = u16(b, p + 30), cl = u16(b, p + 32), local = u32(b, p + 42);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nl));
    out[name] = {method, csize, size, local};
    p += 46 + nl + xl + cl;
  }
  return out;
}
async function readEntry(b, e, budget) {
  if (e.size > LIMITS.entryBytes) throw Error('A part of this workbook is too large to read safely.');
  const nl = u16(b, e.local + 26), xl = u16(b, e.local + 28), start = e.local + 30 + nl + xl, data = b.subarray(start, start + e.csize);
  let bytes;
  if (e.method === 0) bytes = data;
  else if (e.method === 8) {
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader(), parts = []; let total = 0;
    for (;;) { const {done, value} = await reader.read(); if (done) break; total += value.length; budget.used += value.length;
      if (total > LIMITS.entryBytes || budget.used > LIMITS.totalBytes) { reader.cancel(); throw Error('This workbook expands to too much data to read safely.'); }
      parts.push(value); }
    bytes = new Uint8Array(total); let o = 0; for (const x of parts) { bytes.set(x, o); o += x.length; }
  } else throw Error('This workbook uses a compression FundIt cannot read.');
  return new TextDecoder().decode(bytes);
}
const ENT = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"};
const unescape = s => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()]);
const attr = (tag, name) => { const m = tag.match(new RegExp('\\s' + name + '="([^"]*)"')); return m ? unescape(m[1]) : null; };
const texts = xml => [...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(m => unescape(m[1])).join('');
const colIndex = ref => { const letters = ref.match(/^[A-Z]+/)[0]; let n = 0; for (const ch of letters) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

// Returns {SheetName: [[cell, ...], ...]} with numbers, booleans and strings.
export async function readXlsx(buffer) {
  const b = new Uint8Array(buffer), zip = listZip(b), budget = {used: 0};
  const part = async name => zip[name] ? readEntry(b, zip[name], budget) : null;
  const wbXml = await part('xl/workbook.xml'); if (!wbXml) throw Error('This is not an Excel workbook (.xlsx).');
  const rels = await part('xl/_rels/workbook.xml.rels') || '', relMap = {};
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) relMap[attr(m[0], 'Id')] = attr(m[0], 'Target');
  const shared = [];
  const ss = await part('xl/sharedStrings.xml');
  if (ss) for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(texts(m[1]));
  const out = {};
  for (const m of wbXml.matchAll(/<sheet\b[^>]*>/g)) {
    const name = attr(m[0], 'name'), rid = attr(m[0], 'r:id');
    let target = relMap[rid]; if (!name || !target) continue;
    target = target.replace(/^\//, ''); if (!target.startsWith('xl/')) target = 'xl/' + target;
    const xml = await part(target); if (!xml) continue;
    const rows = [];
    for (const rm of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>|<row\b[^>]*\/>/g)) {
      if (rows.length >= LIMITS.rows) throw Error(`Sheet "${name}" has more than ${LIMITS.rows} rows.`);
      const r = Number(attr(rm[0], 'r')) - 1, cells = [];
      for (const cm of (rm[1] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const tag = '<c ' + cm[1] + '>', ref = attr(tag, 'r'), t = attr(tag, 't'), body = cm[2] || '';
        const ci = ref ? colIndex(ref) : cells.length; if (ci >= LIMITS.cols) continue;
        const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        let val = null;
        if (t === 's') val = shared[Number(v)] ?? null;
        else if (t === 'inlineStr') val = texts(body);
        else if (t === 'str') val = v == null ? null : unescape(v);
        else if (t === 'b') val = v === '1';
        else if (t === 'e') val = null;
        else if (v != null) val = Number(v);
        cells[ci] = val;
      }
      rows[Number.isFinite(r) && r >= 0 ? r : rows.length] = cells;
    }
    out[name] = Array.from(rows, x => x || []);
  }
  return out;
}

// First row is the header; returns row objects keyed by normalised header.
export function sheetObjects(rows, normalise) {
  const [head = [], ...body] = rows, keys = head.map(h => normalise(h));
  return body.map(r => Object.fromEntries(keys.map((k, i) => [k, r?.[i] ?? null]).filter(([k]) => k)));
}
