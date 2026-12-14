// Automatic exchange rates from Frankfurter (free, no key; central-bank reference rates, updated on working days).
// Only currency codes are sent. The result is "how many of the main currency one unit of each currency is worth".
export const RATE_SOURCE = 'Frankfurter (central bank reference rates)';
const API = 'https://api.frankfurter.dev';

function readRows(json) {
  // v2 answers with rows; v1 with {date, rates:{CUR:n}}. Accept either.
  const rows = Array.isArray(json) ? json : Array.isArray(json?.rates) ? json.rates : Array.isArray(json?.data) ? json.data : null;
  if (rows) return {date: rows.find(r => r.date)?.date || null, rates: Object.fromEntries(rows.map(r => [String(r.quote || r.currency || r.symbol || '').toUpperCase(), Number(r.rate)]).filter(([k, v]) => k && v > 0))};
  if (json?.rates && typeof json.rates === 'object') return {date: json.date || null, rates: Object.fromEntries(Object.entries(json.rates).map(([k, v]) => [k.toUpperCase(), Number(v)]).filter(([, v]) => v > 0))};
  return {date: null, rates: {}};
}
const tidy = n => String(Number(n.toPrecision(8)));

export async function fetchRates(base, currencies, {fetchImpl = globalThis.fetch, timeoutMs = 8000} = {}) {
  const want = [...new Set(currencies.map(c => c.toUpperCase()))].filter(c => c !== base && /^[A-Z]{3}$/.test(c));
  if (!want.length) return {rates: {}, missing: [], date: null};
  const get = async url => {
    const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), timeoutMs);
    try { const r = await fetchImpl(url, {signal: ctrl.signal, headers: {accept: 'application/json'}}); if (!r.ok) throw Error('Rates service answered ' + r.status); return readRows(await r.json()); }
    finally { clearTimeout(t); }
  };
  let got;
  try { got = await get(`${API}/v2/rates?base=${base}&quotes=${want.join(',')}`); if (!Object.keys(got.rates).length) throw Error('empty'); }
  catch { got = await get(`${API}/v1/latest?base=${base}&symbols=${want.join(',')}`); }
  // The service gives units of each currency per one unit of the main currency; FundIt stores the inverse.
  const rates = {};
  for (const c of want) if (got.rates[c] > 0) rates[c] = tidy(1 / got.rates[c]);
  return {rates, missing: want.filter(c => !rates[c]), date: got.date || new Date().toISOString().slice(0, 10)};
}
