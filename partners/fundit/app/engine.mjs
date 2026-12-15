// FundIt money engine. Pure functions over one workspace object; no screen, storage or network code.
// Money is always an integer number of minor units (centavos for PHP) with its currency.
// A budget allocation is not a journal entry; a reserve is not a payment; a transfer between your own
// accounts is neither income nor expense. Posted journals never change: corrections are reversals.

export const SCHEMA = 'fundit-workspace-v1';
export const ENGINE_VERSION = 1;

const uid = () => (globalThis.crypto?.randomUUID?.() || 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36));
const isInt = n => Number.isSafeInteger(n);
const req = (ok, message) => { if (!ok) throw Error(message); };

// ---------- money ----------
export function minorDigits(currency) {
  try { return new Intl.NumberFormat('en', {style: 'currency', currency}).resolvedOptions().maximumFractionDigits; } catch { return 2; }
}
export function parseMoney(text, currency = 'PHP') {
  const s = String(text ?? '').replace(/[^\d.\-]/g, '');
  if (!/^-?\d*(\.\d*)?$/.test(s) || !/\d/.test(s)) return null;
  const digits = minorDigits(currency), [whole, frac = ''] = s.replace('-', '').split('.');
  if (frac.length > digits) return null;
  const minor = Number(whole || '0') * 10 ** digits + Number((frac + '0'.repeat(digits)).slice(0, digits) || '0');
  return s.startsWith('-') ? -minor : minor;
}
export function formatMoney(minor, currency = 'PHP', {hide = false, sign = false} = {}) {
  if (minor == null) return 'Unknown';
  const digits = minorDigits(currency);
  if (hide) return currency + ' •••••';
  const text = new Intl.NumberFormat(undefined, {style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits}).format(Math.abs(minor) / 10 ** digits);
  return (minor < 0 ? '−' : sign && minor > 0 ? '+' : '') + text;
}
export const sum = list => list.reduce((a, b) => a + (b || 0), 0);

// ---------- dates (local calendar dates as YYYY-MM-DD, computed in UTC to avoid DST drift) ----------
const D = iso => { req(/^\d{4}-\d{2}-\d{2}$/.test(iso || ''), 'Invalid date: ' + iso); const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const iso = date => date.toISOString().slice(0, 10);
export const addDays = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const daysBetween = (a, b) => Math.round((D(b) - D(a)) / 864e5);
const monthLength = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
export function addMonthsClamped(anchor, months, day) {
  const a = D(anchor), y = a.getUTCFullYear(), m = a.getUTCMonth() + months;
  const yy = y + Math.floor(m / 12), mm = ((m % 12) + 12) % 12, want = day === 'last' ? 31 : (day || a.getUTCDate());
  return iso(new Date(Date.UTC(yy, mm, Math.min(want, monthLength(yy, mm)))));
}
export const monthKey = s => s.slice(0, 7);
const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthEnd = s => { const d = D(s); return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))); };
export const monthStart = s => s.slice(0, 7) + '-01';
export function today(timeZone = 'Asia/Manila', now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {timeZone, year: 'numeric', month: '2-digit', day: '2-digit'}).format(now);
}
function adjust(date, rule, holidays = []) {
  if (!rule || rule === 'none') return date;
  const off = d => { const w = D(d).getUTCDay(); return w === 0 || w === 6 || holidays.includes(d); };
  let d = date; const step = rule === 'previous' ? -1 : 1;
  for (let i = 0; i < 10 && off(d); i++) d = addDays(d, step);
  return d;
}

// ---------- recurrence ----------
// schedule: {freq:'once'|'weekly'|'fortnightly'|'monthly'|'quarterly'|'annual'|'days'|'months', interval, anchor, day, adjust}
// freq null/undefined = unknown: never invented, always shown as unresolved.
export const FREQ_LABEL = {dates: 'On set dates', semimonthly: 'Twice a month', once: 'Once', weekly: 'Weekly', fortnightly: 'Every 2 weeks', monthly: 'Monthly', quarterly: 'Quarterly', annual: 'Yearly', days: 'Every few days', months: 'Every few months', budget: 'Monthly budget'};
export function scheduleDates(schedule, from, to, holidays = []) {
  if (!schedule?.freq || !schedule.anchor) return [];
  const out = [], {freq, anchor} = schedule, n = Math.max(1, schedule.interval || 1);
  const push = nominal => { if (nominal >= from && nominal <= to) out.push({nominal, due: adjust(nominal, schedule.adjust, holidays)}); };
  if (freq === 'once') { push(anchor); return out; }
  if (freq === 'dates') { for (const d of [...new Set(schedule.dates || [])].sort()) push(d); return out; } // a list of set dates, e.g. tuition instalments
  if (freq === 'semimonthly') { // twice a month on two fixed days, e.g. the 15th and the last day
    const days = (schedule.days?.length === 2 ? schedule.days : [15, 'last']);
    const all = days.flatMap(day => {
      let first = addMonthsClamped(monthStart(anchor), 0, day); if (first < anchor) first = addMonthsClamped(monthStart(anchor), 1, day);
      return scheduleDates({...schedule, freq: 'monthly', day, anchor: first}, from, to, holidays);
    });
    return all.sort((a, b) => a.nominal.localeCompare(b.nominal)).filter((x, i, l) => !i || x.nominal !== l[i - 1].nominal);
  }
  const stepDays = {weekly: 7, fortnightly: 14, days: n}[freq];
  if (stepDays) {
    const start = anchor >= from ? 0 : Math.ceil(daysBetween(anchor, from) / stepDays);
    for (let k = start; k < start + 2000; k++) { const d = addDays(anchor, k * stepDays); if (d > to) break; push(d); }
    return out;
  }
  const stepMonths = {monthly: 1, budget: 1, quarterly: 3, annual: 12, months: n}[freq];
  req(stepMonths, 'Unknown frequency: ' + freq);
  const a = D(anchor), f = D(from), start = Math.max(0, Math.floor(((f.getUTCFullYear() - a.getUTCFullYear()) * 12 + f.getUTCMonth() - a.getUTCMonth()) / stepMonths) - 1);
  for (let k = start; k < start + 1200; k++) {
    // Always computed from the anchor, so a day-31 schedule returns to the 31st after February.
    const d = addMonthsClamped(anchor, k * stepMonths, schedule.day);
    if (d > to) break; push(d);
  }
  return out;
}

// ---------- workspace ----------
export function createWorkspace({currency = 'PHP', timeZone = 'Asia/Manila', now = new Date().toISOString()} = {}) {
  return {schema: SCHEMA, id: uid(), createdAt: now, revision: 0,
    settings: {currency, timeZone, hide: false, rates: {}, holidays: [], roundTo: 0, budgetsSpread: true, occurrencesHealed: true, flexibleBudgets: true},
    people: [], accounts: [], categories: defaultCategories(), journals: [], incomeSources: [], incomeOccurrences: [],
    obligations: [], occurrences: [], cycles: [], statements: [], imports: [], audit: []};
}
function defaultCategories() {
  return [['Housing', 'expense'], ['Food', 'expense'], ['Utilities', 'expense'], ['Transport', 'expense'], ['Health', 'expense'], ['Education', 'expense'], ['Insurance', 'expense'], ['Family support', 'expense'], ['Debt interest and fees', 'expense'], ['Shopping', 'expense'], ['Leisure', 'expense'], ['Other', 'expense'], ['Salary', 'income'], ['Other income', 'income']]
    .map(([name, kind]) => ({id: 'cat-' + name.toLowerCase().replace(/[^a-z]+/g, '-'), name, kind}));
  // Groups for the default categories come from DEFAULT_GROUP until you change them.
}
// Start over: an empty workspace with the same identity and settings (currency, time zone, rates, holidays).
// Saved as a new version, so the previous data stays in the device's earlier versions and in backups.
export function startOver(ws, {now = new Date().toISOString()} = {}) {
  const fresh = createWorkspace({currency: ws.settings.currency, timeZone: ws.settings.timeZone, now});
  Object.assign(fresh, {id: ws.id, createdAt: ws.createdAt, revision: ws.revision, settings: structuredClone(ws.settings)});
  fresh.audit.push({at: now, action: 'workspace.start-over', id: ws.id, detail: `cleared ${ws.accounts.length} accounts, ${ws.obligations.length} commitments, ${ws.journals.length} entries; previous revision ${ws.revision}`});
  return fresh;
}
export function validateWorkspace(ws) {
  req(ws && ws.schema === SCHEMA, 'This is not a FundIt workspace.');
  for (const k of ['people', 'accounts', 'categories', 'journals', 'incomeSources', 'incomeOccurrences', 'obligations', 'occurrences', 'cycles', 'statements', 'imports', 'audit']) req(Array.isArray(ws[k]), 'FundIt workspace is missing ' + k + '.');
  for (const j of ws.journals) checkBalanced(j);
  // Once: budgets made on the Budgets page used to be set aside all at once before month-end. Spread them over
  // every payday in the month, as budgets made since are.
  // Once: an earlier bug left every other future due date on the old terms after a change. Unpaid, unfunded ones that do
  // not follow the version in force on their date are removed, and come back on the right terms when next needed.
  if (!ws.settings.occurrencesHealed) {
    for (const occ of [...ws.occurrences]) { const o = byId(ws.obligations, occ.obligationId); if (!o || occ.periodStart || o.kind === 'card' || !o.versions?.length) continue;
      const v = versionFor(o, occ.nominal);
      if (occ.versionId !== v.id && !settled(occ) && !occ.settlements?.length && !reservedFor(ws, occ.id)) ws.occurrences.splice(ws.occurrences.indexOf(occ), 1); }
    ws.settings.occurrencesHealed = true;
  }
  // Once: budgets typed as a category's total (bills included) become just the flexible part, the spending that is not
  // a bill. Housing 19,000 with a 21,720 mortgage and dues becomes no flexible amount; Debt payments 49,000 with 34,000
  // of loan bills becomes 15,000. What changed is kept in settings.flexibleConverted so the app can show it.
  if (!ws.settings.flexibleBudgets) {
    const bills = {}, changed = [];
    for (const o of ws.obligations) if (o.status === 'active' && o.kind !== 'card' && currentVersion(o).schedule?.freq !== 'budget') { const m = monthlyEquivalent(currentVersion(o)); if (m) bills[o.categoryId] = (bills[o.categoryId] || 0) + m; }
    for (const o of ws.obligations) {
      const cur = currentVersion(o), b = bills[o.categoryId] || 0;
      if (o.status !== 'active' || cur.schedule?.freq !== 'budget' || !b || cur.amountMinor == null) continue;
      const to = Math.max(0, cur.amountMinor - b);
      changed.push({categoryId: o.categoryId, name: byId(ws.categories, o.categoryId)?.name || o.name, fromMinor: cur.amountMinor, billsMinor: b, toMinor: to});
      for (const v of o.versions) if (v.schedule?.freq === 'budget' && v.amountMinor != null) v.amountMinor = Math.max(0, v.amountMinor - b);
      for (const occ of ws.occurrences) if (occ.obligationId === o.id && occ.status !== 'cancelled') { occ.budgetMinor = occ.amountMinor = Math.max(0, (occ.budgetMinor ?? occ.amountMinor ?? 0) - b); if (!occ.amountMinor && !occ.settlements?.length) occ.status = 'cancelled'; }
      if (!to) o.status = 'retired';
    }
    if (changed.length) { ws.settings.flexibleConverted = changed; audit(ws, 'budgets.flexible', '', changed.map(c => `${c.name} ${c.fromMinor / 100} → ${c.toMinor / 100}`).join('; ')); }
    ws.settings.flexibleBudgets = true;
  }
  if (!ws.settings.budgetsSpread) {
    for (const o of ws.obligations) if (o.versions.some(v => v.schedule?.freq === 'budget')) for (const v of o.versions) if (v.schedule?.freq === 'budget' && (!v.funding || v.funding.mode === 'due')) v.funding = {mode: 'split', parts: MONTH_PAYDAYS};
    ws.settings.budgetsSpread = true;
  }
  return ws;
}
const audit = (ws, action, entityId, detail = '') => { ws.audit.push({at: new Date().toISOString(), action, entityId, detail}); if (ws.audit.length > 2000) ws.audit.splice(0, ws.audit.length - 2000); };
export const byId = (list, id) => list.find(x => x.id === id);
export const account = (ws, id) => { const a = byId(ws.accounts, id); req(a, 'Account not found.'); return a; };
export const isLiability = a => a.type === 'credit' || a.type === 'loan';
// Spendable money: cash, e-wallets and bank accounts other than time deposits.
export const isLiquid = a => ['cash', 'bank', 'wallet'].includes(a.type) && a.subtype !== 'time-deposit' && !a.archived;
export const ACCOUNT_TYPES = ['cash', 'bank', 'wallet', 'credit', 'loan', 'receivable', 'asset', 'custody'];
export const ASSET_KINDS = {property: 'Property', vehicle: 'Vehicle', other: 'Other asset'};
export const BANK_KINDS = {savings: 'Savings', current: 'Current', 'time-deposit': 'Time deposit'};
// The rate used for a currency: your own rate wins, then the latest automatic rate.
export function rateFor(ws, currency) {
  if (currency === ws.settings.currency) return {rate: '1', source: 'same'};
  const own = ws.settings.rates?.[currency]; if (own) return {rate: own, source: 'yours'};
  const auto = ws.settings.autoRates?.[currency]; if (auto?.rate) return {rate: auto.rate, source: 'automatic', date: auto.date};
  return null;
}
// Fold fetched rates in. Each is "how many of the main currency one unit is worth".
export function setAutoRates(ws, rates, {date, source}) {
  ws.settings.autoRates ||= {};
  let changed = false;
  for (const [cur, rate] of Object.entries(rates)) {
    req(/^[A-Z]{3}$/.test(cur) && Number(rate) > 0, 'Bad exchange rate.');
    const prev = ws.settings.autoRates[cur];
    if (prev?.rate !== String(rate) || prev?.date !== date) { ws.settings.autoRates[cur] = {rate: String(rate), date, source, fetchedAt: new Date().toISOString()}; changed = true; }
  }
  return changed;
}

// ---------- accounts and people ----------
export function addPerson(ws, {name, roles = []}) { req(name?.trim(), 'Enter a name.'); const p = {id: uid(), name: name.trim(), roles}; ws.people.push(p); return p; }
// Optional details that only some accounts have: what the account is for, a loan's rate and usual payment,
// and how an asset loses value. All are your own figures; FundIt only projects from them.
function accountExtras(type, {purpose, ratePct, paymentMinor, depreciation}) {
  const x = {purpose: String(purpose || '').trim().slice(0, 60)};
  if (type === 'loan') {
    req(ratePct == null || ratePct === '' || (Number.isFinite(Number(ratePct)) && Number(ratePct) >= 0 && Number(ratePct) < 100), 'Enter the interest rate as a percentage a year, e.g. 12.5.');
    req(paymentMinor == null || (isInt(paymentMinor) && paymentMinor >= 0), 'Enter the usual monthly payment.');
    x.ratePct = ratePct == null || ratePct === '' ? null : Number(ratePct); x.paymentMinor = paymentMinor ?? null;
  } else { x.ratePct = null; x.paymentMinor = null; }
  if (type === 'asset' && depreciation?.lifeYears) {
    const life = Number(depreciation.lifeYears), res = depreciation.residualMinor ?? 0;
    req(Number.isFinite(life) && life > 0 && life <= 100, 'Enter how many years it lasts.'); req(isInt(res) && res >= 0, 'Enter the value at the end of its life.');
    x.depreciation = {lifeYears: life, residualMinor: res};
  } else x.depreciation = null;
  return x;
}
export function addAccount(ws, {name, type = 'bank', subtype = null, linkedLoanId = null, currency = ws.settings.currency, openingMinor = 0, openingDate, ownerId = null, institution = '', masked = '', creditLimitMinor = null, purpose = '', ratePct = null, paymentMinor = null, depreciation = null}) {
  req(name?.trim(), 'Enter an account name.');
  req(ACCOUNT_TYPES.includes(type), 'Unknown account type.');
  req(type !== 'bank' || !subtype || BANK_KINDS[subtype], 'Unknown bank account kind.');
  req(type !== 'asset' || !subtype || ASSET_KINDS[subtype], 'Unknown kind of asset.');
  if (linkedLoanId) req(byId(ws.accounts, linkedLoanId)?.type === 'loan', 'Choose a loan account for the loan against it.');
  req(isInt(openingMinor), 'Enter a valid opening balance.');
  req(!/\d{12,}/.test(masked.replace(/\D/g, '').length > 4 ? masked : ''), 'Only keep the last four digits of an account or card number.');
  const a = {id: uid(), name: name.trim(), type, subtype: type === 'bank' ? subtype || 'savings' : type === 'asset' ? subtype || 'other' : null, linkedLoanId: type === 'asset' ? linkedLoanId : null, currency, openingDate: openingDate || today(ws.settings.timeZone), ownerId, institution, masked: masked.replace(/\D/g, '').slice(-4), creditLimitMinor, archived: false, reconciledAt: null};
  Object.assign(a, accountExtras(type, {purpose, ratePct, paymentMinor, depreciation}));
  ws.accounts.push(a);
  if (openingMinor) postJournal(ws, {date: a.openingDate, type: 'opening', memo: 'Opening balance', currency, source: 'opening:' + a.id,
    postings: isLiability(a) ? [{l: 'equity:opening', d: openingMinor}, {l: 'acct:' + a.id, c: openingMinor}] : [{l: 'acct:' + a.id, d: openingMinor}, {l: 'equity:opening', c: openingMinor}]});
  if (a.type === 'credit') ensureCardObligation(ws, a);
  audit(ws, 'account.create', a.id, a.name);
  return a;
}
export function archiveAccount(ws, id) { account(ws, id).archived = true; audit(ws, 'account.archive', id); }
export function restoreAccount(ws, id) { account(ws, id).archived = false; audit(ws, 'account.restore', id); }

// The account's current starting balance (the opening entry that has not been corrected).
export function openingOf(ws, id) {
  const j = ws.journals.find(x => x.type === 'opening' && x.source === 'opening:' + id && !x.reversedBy);
  if (!j) return {amountMinor: 0, date: account(ws, id).openingDate, journalId: null};
  const a = account(ws, id), v = sum(j.postings.filter(p => p.l === 'acct:' + id).map(p => p.d - p.c));
  return {amountMinor: isLiability(a) ? -v : v, date: j.date, journalId: j.id};
}
// Entries other than the starting balance (and corrections to it).
export function accountHasActivity(ws, id) {
  const opening = new Set(ws.journals.filter(j => j.type === 'opening' && j.source === 'opening:' + id).map(j => j.id));
  return ws.journals.some(j => !opening.has(j.id) && !opening.has(j.reversalOf) && j.postings.some(p => p.l === 'acct:' + id));
}
const LIQUID_TYPES = ['cash', 'bank', 'wallet'];
// What can change once an account has entries: anything that doesn't change what its history means.
export function accountEditLimits(ws, id) {
  const a = account(ws, id), busy = accountHasActivity(ws, id);
  return {busy, types: !busy ? ACCOUNT_TYPES : LIQUID_TYPES.includes(a.type) ? LIQUID_TYPES : [a.type], currency: !busy};
}

// Edit an account after it was created. History is never rewritten: a corrected
// starting balance reverses the old opening entry and records the new one.
export function updateAccount(ws, id, changes) {
  const a = account(ws, id), lim = accountEditLimits(ws, id), before = {...a};
  const next = {...a, ...Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined))};
  req(next.name?.trim(), 'Enter an account name.');
  req(ACCOUNT_TYPES.includes(next.type), 'Unknown account type.');
  req(lim.types.includes(next.type), `This account already has entries, so it can only change between ${lim.types.length > 1 ? 'cash, bank and e-wallet' : 'its current type'}. Start a new account instead and archive this one.`);
  req(next.currency === a.currency || lim.currency, 'This account already has entries in ' + a.currency + ', so its currency can’t change. Start a new account instead.');
  req(/^[A-Z]{3}$/.test(next.currency), 'Use a three-letter currency code such as PHP.');
  req(next.type !== 'bank' || !next.subtype || BANK_KINDS[next.subtype], 'Unknown bank account kind.');
  req(next.type !== 'asset' || !next.subtype || ASSET_KINDS[next.subtype], 'Unknown kind of asset.');
  if (next.type === 'asset' && next.linkedLoanId) req(byId(ws.accounts, next.linkedLoanId)?.type === 'loan', 'Choose a loan account for the loan against it.');
  const masked = String(changes.masked ?? a.masked ?? '');
  req(!/\d{12,}/.test(masked.replace(/\D/g, '').length > 4 ? masked : ''), 'Only keep the last four digits of an account or card number.');
  if (next.creditLimitMinor != null) req(isInt(next.creditLimitMinor) && next.creditLimitMinor >= 0, 'Enter a valid credit limit.');
  const old = openingOf(ws, id), openingMinor = changes.openingMinor ?? old.amountMinor, openingDate = changes.openingDate || old.date;
  if (changes.openingMinor !== undefined) delete a.balanceUnknown;
  req(isInt(openingMinor) && openingMinor >= 0, 'Enter a valid starting balance.'); D(openingDate);
  Object.assign(a, {
    name: next.name.trim(), type: next.type, currency: next.currency,
    subtype: next.type === 'bank' ? next.subtype || 'savings' : next.type === 'asset' ? next.subtype || 'other' : null,
    linkedLoanId: next.type === 'asset' ? next.linkedLoanId || null : null,
    institution: next.institution || '', masked: masked.replace(/\D/g, '').slice(-4), ownerId: next.ownerId ?? null,
    creditLimitMinor: next.type === 'credit' ? next.creditLimitMinor ?? null : null, openingDate,
    ...accountExtras(next.type, next),
  });
  const sideChanged = isLiability(before) !== isLiability(a) || before.currency !== a.currency;
  if (openingMinor !== old.amountMinor || openingDate !== old.date || (sideChanged && old.journalId)) {
    if (old.journalId) reverseJournal(ws, old.journalId, {memo: 'Starting balance corrected'});
    if (openingMinor) postJournal(ws, {date: openingDate, type: 'opening', memo: 'Opening balance', currency: a.currency, source: 'opening:' + a.id,
      postings: isLiability(a) ? [{l: 'equity:opening', d: openingMinor}, {l: 'acct:' + a.id, c: openingMinor}] : [{l: 'acct:' + a.id, d: openingMinor}, {l: 'equity:opening', c: openingMinor}]});
  }
  if (a.type === 'credit') { for (const o of ws.obligations) if (o.kind === 'card' && o.linkedAccountId === a.id && o.status === 'retired') o.status = 'active'; ensureCardObligation(ws, a); }
  else if (before.type === 'credit') for (const o of ws.obligations) if (o.kind === 'card' && o.linkedAccountId === a.id) o.status = 'retired';
  const changed = Object.keys(a).filter(k => JSON.stringify(a[k]) !== JSON.stringify(before[k]));
  audit(ws, 'account.update', a.id, [...changed, ...(openingMinor !== old.amountMinor ? ['starting balance'] : [])].join(', '));
  return a;
}

// ---------- ledger ----------
function checkBalanced(j) {
  req(Array.isArray(j.postings) && j.postings.length >= 2, 'A journal needs at least two lines.');
  const per = {};
  for (const p of j.postings) {
    const d = p.d || 0, c = p.c || 0, cur = p.cur || j.currency;
    req(isInt(d) && isInt(c) && d >= 0 && c >= 0 && !(d && c) && (d || c), 'Each journal line is either a debit or a credit, in whole minor units.');
    per[cur] = (per[cur] || 0) + d - c;
  }
  for (const [cur, v] of Object.entries(per)) req(v === 0, `Journal does not balance in ${cur}.`);
}
export function postJournal(ws, {date, type, memo = '', currency = ws.settings.currency, postings, source = '', key = null, categoryId = null, accountId = null}) {
  D(date);
  if (key) req(!ws.journals.some(j => j.key === key), 'This entry was already recorded.');
  const j = {id: uid(), date, type, memo, currency, postings: postings.map(p => ({l: p.l, d: p.d || 0, c: p.c || 0, ...(p.cur ? {cur: p.cur} : {})})), source, key, categoryId, accountId, createdAt: new Date().toISOString(), reversalOf: null, reversedBy: null};
  checkBalanced(j);
  ws.journals.push(j); audit(ws, 'journal.post', j.id, type);
  return j;
}
export function reverseJournal(ws, id, {date, memo} = {}) {
  const o = byId(ws.journals, id); req(o, 'Entry not found.'); req(!o.reversedBy, 'This entry was already reversed.'); req(!o.reversalOf, 'Reverse the original entry instead.');
  const r = postJournal(ws, {date: date || o.date, type: 'reversal', memo: memo || 'Reversal of ' + (o.memo || o.type), currency: o.currency, postings: o.postings.map(p => ({l: p.l, d: p.c, c: p.d, cur: p.cur})), source: o.source});
  r.reversalOf = o.id; o.reversedBy = r.id;
  // A reversed payment no longer settles its bill.
  for (const occ of ws.occurrences) if (occ.settlements?.some(s => s.journalId === o.id)) {
    // Undo exactly what this entry did to plans: set-aside money it drew down becomes set aside again.
    for (const st of occ.settlements.filter(s => s.journalId === o.id)) {
      const links = st.allocations || (st.allocationId && o.settles ? [{cycleId: o.settles.cycleId, allocationId: st.allocationId, amountMinor: st.amountMinor}] : []);
      for (const l of links) { const c = byId(ws.cycles, l.cycleId), al = c && c.revisions.flatMap(r => r.allocations).filter(x => x.id === l.allocationId);
        for (const x of al || []) x.executedMinor = Math.max(0, (x.executedMinor || 0) - l.amountMinor); }
    }
    occ.settlements = occ.settlements.filter(s => s.journalId !== o.id);
  }
  for (const io of ws.incomeOccurrences) if (io.journalId === o.id) { io.journalId = null; io.receivedMinor = null; }
  audit(ws, 'journal.reverse', o.id);
  return r;
}
export function ledgerBalance(ws, ledger, {asOf = '9999-12-31', currency} = {}) {
  let v = 0;
  for (const j of ws.journals) if (j.date <= asOf) for (const p of j.postings) if (p.l === ledger && (!currency || (p.cur || j.currency) === currency)) v += p.d - p.c;
  return v;
}
// Asset accounts: money you hold. Credit and loan accounts: amount owed (positive).
export function balance(ws, accountId, opts = {}) {
  const a = account(ws, accountId), v = ledgerBalance(ws, 'acct:' + accountId, {...opts, currency: a.currency});
  return (isLiability(a) ? -v : v) || 0;
}

// Everyday entries. Each maps to one balanced journal (see 02_Engine accounting table).
export function recordIncome(ws, {date, accountId, amountMinor, categoryId = 'cat-salary', memo = 'Income', sourceId = null, key}) {
  req(amountMinor > 0, 'Enter an amount above zero.'); const a = account(ws, accountId); req(!isLiability(a), 'Income goes into a cash, bank or wallet account.');
  return postJournal(ws, {date, type: 'income', memo, currency: a.currency, key, categoryId, accountId, source: sourceId ? 'income:' + sourceId : '', postings: [{l: 'acct:' + accountId, d: amountMinor}, {l: 'inc:' + (sourceId || categoryId), c: amountMinor}]});
}
export function recordExpense(ws, {date, accountId, amountMinor, categoryId = 'cat-other', memo = 'Expense', splits = null, key, budget = true}) {
  const a = account(ws, accountId), parts = splits?.length ? splits : [{categoryId, amountMinor}];
  for (const s of parts) req(isInt(s.amountMinor) && s.amountMinor > 0, 'Enter amounts above zero.');
  const total = sum(parts.map(s => s.amountMinor));
  // Expense is recognised on purchase, including card purchases (paying the card later is not another expense).
  const j = postJournal(ws, {date, type: isLiability(a) ? 'card-purchase' : 'expense', memo, currency: a.currency, key, categoryId: parts[0].categoryId, accountId,
    postings: [...parts.map(s => ({l: 'exp:' + s.categoryId, d: s.amountMinor})), {l: 'acct:' + accountId, c: total}]});
  if (budget && a.currency === ws.settings.currency) for (const s of parts) applyToBudget(ws, j, s.categoryId, s.amountMinor);
  return j;
}
// Spending in a budgeted category uses up that month's budget, and the money a pay plan set aside for it.
// A refund gives it back. Each link is kept on the journal so a reversal undoes it exactly.
export function budgetOccurrenceFor(ws, categoryId, date) {
  return ws.occurrences.find(o => o.periodStart && o.status !== 'cancelled' && o.periodStart <= date && o.dueDate >= date && byId(ws.obligations, o.obligationId)?.categoryId === categoryId && byId(ws.obligations, o.obligationId)?.status === 'active');
}
function applyToBudget(ws, j, categoryId, amountMinor) {
  const occ = budgetOccurrenceFor(ws, categoryId, j.date); if (!occ) return;
  const allocs = [];
  if (amountMinor > 0) {
    // Draw down set-aside money first in the plan that covers the spending date, then any other open plan.
    let left = amountMinor;
    const plans = ws.cycles.filter(c => c.status !== 'closed' || activeRevision(c)?.allocations.some(a => a.carried)).sort((a, b) => Number(!(a.start <= j.date && a.end >= j.date)) - Number(!(b.start <= j.date && b.end >= j.date)) || a.start.localeCompare(b.start));
    for (const c of plans) { const r = activeRevision(c); if (!r) continue;
      for (const al of r.allocations) if (left > 0 && al.occurrenceId === occ.id && (c.status !== 'closed' || al.carried)) { const take = Math.min(left, al.amountMinor - (al.executedMinor || 0) - (al.releasedMinor || 0)); if (take > 0) { al.executedMinor = (al.executedMinor || 0) + take; left -= take; allocs.push({cycleId: c.id, allocationId: al.id, amountMinor: take}); } } }
  }
  occ.settlements.push({journalId: j.id, amountMinor, auto: true, allocations: allocs});
}
export function recordTransfer(ws, {date, fromId, toId, amountMinor, toAmountMinor = null, memo = 'Transfer', key, type}) {
  req(fromId !== toId, 'Choose two different accounts.'); req(amountMinor > 0, 'Enter an amount above zero.');
  const from = account(ws, fromId), to = account(ws, toId);
  const kind = type || (to.type === 'credit' ? 'card-payment' : to.type === 'loan' ? 'loan-payment' : from.type === 'loan' ? 'loan-draw' : 'transfer');
  if (from.currency === to.currency) return postJournal(ws, {date, type: kind, memo, currency: from.currency, key, accountId: fromId, postings: [{l: 'acct:' + toId, d: amountMinor}, {l: 'acct:' + fromId, c: amountMinor}]});
  req(toAmountMinor > 0, 'Enter the amount received in ' + to.currency + '.');
  return postJournal(ws, {date, type: kind, memo, currency: from.currency, key, accountId: fromId, postings: [
    {l: 'acct:' + toId, d: toAmountMinor, cur: to.currency}, {l: 'fx:clearing', c: toAmountMinor, cur: to.currency},
    {l: 'fx:clearing', d: amountMinor, cur: from.currency}, {l: 'acct:' + fromId, c: amountMinor, cur: from.currency}]});
}
export function recordLoanPayment(ws, {date, fromId, loanId, principalMinor, interestMinor = 0, memo = 'Loan payment'}) {
  const loan = account(ws, loanId); req(loan.type === 'loan', 'Choose a loan account.'); req(principalMinor >= 0 && interestMinor >= 0 && principalMinor + interestMinor > 0, 'Enter the principal and interest paid.');
  const p = [{l: 'acct:' + fromId, c: principalMinor + interestMinor}];
  if (principalMinor) p.unshift({l: 'acct:' + loanId, d: principalMinor});
  if (interestMinor) p.unshift({l: 'exp:cat-debt-interest-and-fees', d: interestMinor});
  return postJournal(ws, {date, type: 'loan-payment', memo, currency: loan.currency, accountId: fromId, postings: p});
}
// Someone else paid for you: the expense is yours now, the debt to them is settled later.
export function recordAdvanced(ws, {date, personId, amountMinor, categoryId = 'cat-other', memo = 'Paid by someone else'}) {
  req(byId(ws.people, personId), 'Choose who paid.'); req(amountMinor > 0, 'Enter an amount above zero.');
  return postJournal(ws, {date, type: 'advanced', memo, categoryId, postings: [{l: 'exp:' + categoryId, d: amountMinor}, {l: 'pay:' + personId, c: amountMinor}]});
}
export function recordReimbursement(ws, {date, personId, accountId, amountMinor, memo = 'Reimbursement'}) {
  req(amountMinor > 0, 'Enter an amount above zero.');
  return postJournal(ws, {date, type: 'reimburse', memo, accountId, postings: [{l: 'pay:' + personId, d: amountMinor}, {l: 'acct:' + accountId, c: amountMinor}]});
}
export function recordRefund(ws, {date, accountId, amountMinor, categoryId = 'cat-other', memo = 'Refund'}) {
  req(amountMinor > 0, 'Enter an amount above zero.');
  const j = postJournal(ws, {date, type: 'refund', memo, categoryId, accountId, postings: [{l: 'acct:' + accountId, d: amountMinor}, {l: 'exp:' + categoryId, c: amountMinor}]});
  applyToBudget(ws, j, categoryId, -amountMinor);
  return j;
}
// Money others owe you, recorded in 'Money owed to me' accounts.
export function owedToMe(ws) { return sum(ws.accounts.filter(a => a.type === 'receivable' && !a.archived).map(a => balance(ws, a.id))); }
export function owedTo(ws, personId) { return -ledgerBalance(ws, 'pay:' + personId) || 0; }

// ---------- reports ----------
export function expensesByCategory(ws, {from = '0000-01-01', to = '9999-12-31', currency = ws.settings.currency} = {}) {
  const out = {};
  for (const j of ws.journals) if (j.date >= from && j.date <= to) for (const p of j.postings) if (p.l.startsWith('exp:') && (p.cur || j.currency) === currency) out[p.l.slice(4)] = (out[p.l.slice(4)] || 0) + p.d - p.c;
  return out;
}
export function incomeTotal(ws, {from = '0000-01-01', to = '9999-12-31', currency = ws.settings.currency} = {}) {
  let v = 0;
  for (const j of ws.journals) if (j.date >= from && j.date <= to) for (const p of j.postings) if (p.l.startsWith('inc:') && (p.cur || j.currency) === currency) v += p.c - p.d;
  return v;
}
export const expenseTotal = (ws, opts) => sum(Object.values(expensesByCategory(ws, opts)));
// Journals that paid a bill (not budget draw-downs). Their spending counts against the bill, not a flexible amount.
export function billPaymentJournals(ws) { const ids = new Set(); for (const o of ws.occurrences) for (const st of o.settlements || []) if (!st.auto && st.journalId) ids.add(st.journalId); return ids; }
// Spending that is not a bill payment, by category: what flexible amounts are compared with.
export function flexibleSpending(ws, {from = '0000-01-01', to = '9999-12-31', currency = ws.settings.currency} = {}) {
  const out = {}, paid = billPaymentJournals(ws);
  for (const j of ws.journals) if (j.date >= from && j.date <= to && !paid.has(j.id) && !(j.reversalOf && paid.has(j.reversalOf))) for (const p of j.postings) if (p.l.startsWith('exp:') && (p.cur || j.currency) === currency) out[p.l.slice(4)] = (out[p.l.slice(4)] || 0) + p.d - p.c;
  return out;
}

// ---------- income sources ----------
export function addIncomeSource(ws, {name, payer = '', accountId, expectedMinor, schedule, categoryId = 'cat-salary'}) {
  req(name?.trim(), 'Name this income.'); account(ws, accountId);
  req(expectedMinor == null || (isInt(expectedMinor) && expectedMinor >= 0), 'Enter the expected amount.');
  const s = {id: uid(), name: name.trim(), payer, accountId, categoryId, versions: [{from: schedule?.anchor || today(ws.settings.timeZone), expectedMinor: expectedMinor ?? null, schedule: schedule || null}], archived: false};
  ws.incomeSources.push(s); audit(ws, 'income.create', s.id, s.name); return s;
}
// Stop expecting an income (e.g. replaced by a new schedule). Received pay stays; future expected pay is removed.
export function stopIncomeSource(ws, id, {from = today(ws.settings.timeZone)} = {}) {
  const src = byId(ws.incomeSources, id); req(src, 'Income not found.');
  src.archived = true; src.stoppedFrom = from;
  ws.incomeOccurrences = ws.incomeOccurrences.filter(o => o.sourceId !== id || o.journalId || o.date < from);
  audit(ws, 'income.stop', id, src.name);
}
export function ensureIncome(ws, until) {
  for (const src of ws.incomeSources) if (!src.archived) src.versions.forEach((v, i) => {
    const end = src.versions[i + 1] ? addDays(src.versions[i + 1].from, -1) : until;
    for (const {nominal, due} of scheduleDates(v.schedule, v.from, end < until ? end : until, ws.settings.holidays)) {
      const key = src.id + ':' + nominal;
      if (!ws.incomeOccurrences.some(o => o.key === key)) ws.incomeOccurrences.push({id: uid(), sourceId: src.id, key, nominal, date: due, expectedMinor: v.expectedMinor, receivedMinor: null, journalId: null});
    }
  });
}
export function receiveIncome(ws, occurrenceId, {amountMinor, date}) {
  const o = byId(ws.incomeOccurrences, occurrenceId); req(o, 'Income not found.'); req(!o.journalId, 'This income was already received.');
  const src = byId(ws.incomeSources, o.sourceId);
  const j = recordIncome(ws, {date: date || o.date, accountId: src.accountId, amountMinor, memo: src.name, sourceId: src.id, categoryId: src.categoryId});
  o.journalId = j.id; o.receivedMinor = amountMinor;
  return {journal: j, varianceMinor: o.expectedMinor == null ? null : amountMinor - o.expectedMinor};
}

// ---------- obligations ----------
export const PRIORITY = {essential: 0, normal: 1, optional: 2};
// How a bill is funded, separate from when it is due:
//   {mode: 'due'}   all of it from the pay plan that covers the due date (default);
//   {mode: 'split', parts: n, shares?: [basis points]}   spread over the last n paydays up to the due date.
export function checkFunding(f) {
  if (!f || f.mode === 'due') return {mode: 'due'};
  req(f.mode === 'split', 'Unknown way of setting money aside.');
  const parts = Number(f.parts); req(Number.isInteger(parts) && parts >= 1 && parts <= 26, 'Split over 1 to 26 paydays.');
  if (f.shares) { req(f.shares.length === parts && f.shares.every(x => Number.isInteger(x) && x >= 0) && sum(f.shares) === 10000, 'Shares must add up to 100%.'); }
  return {mode: 'split', parts, ...(f.shares ? {shares: [...f.shares]} : {})};
}
// recipientId: who receives the money (the transfer goes to them). beneficiaryId: who it is for.
export function addObligation(ws, {name, payee = '', categoryId = 'cat-other', recipientId = null, beneficiaryId = null, fundingAccountId = null, payToAccountId = null, amountType = 'fixed', amountMinor = null, confidence = 'confirmed', schedule = null, priority = 'normal', locked = false, endDate = null, from, kind = 'bill', linkedAccountId = null, notes = '', funding = null}) {
  req(name?.trim(), 'Name this commitment.');
  req(['fixed', 'estimated', 'variable', 'unknown'].includes(amountType), 'Choose how the amount is known.');
  req(amountType === 'unknown' ? amountMinor == null : isInt(amountMinor) && amountMinor > 0, amountType === 'unknown' ? 'Leave the amount empty when it is unknown.' : 'Enter an amount above zero.');
  const o = {id: uid(), name: name.trim(), payee, categoryId, recipientId, beneficiaryId, fundingAccountId, payToAccountId, kind, linkedAccountId, notes, status: 'active', createdAt: new Date().toISOString(),
    versions: [{id: uid(), from: from || schedule?.anchor || today(ws.settings.timeZone), amountType, amountMinor: amountType === 'unknown' ? null : amountMinor, confidence, schedule, priority, locked, endDate, funding: checkFunding(funding)}]};
  ws.obligations.push(o); audit(ws, 'obligation.create', o.id, o.name); return o;
}
// Effective-dated change: applies from `from` onward; earlier occurrences keep their terms.
export function reviseObligation(ws, id, changes) {
  const o = byId(ws.obligations, id); req(o, 'Commitment not found.');
  const last = o.versions.at(-1), from = changes.from || today(ws.settings.timeZone);
  const v = {...last, ...changes, id: uid(), from};
  v.funding = checkFunding(v.funding);
  if (v.amountType === 'unknown') v.amountMinor = null; else req(isInt(v.amountMinor) && v.amountMinor > 0, 'Enter an amount above zero.');
  if (from <= last.from) o.versions[o.versions.length - 1] = {...v, from: last.from}; else o.versions.push(v);
  // Future occurrences not yet funded or paid follow the new terms.
  // (Walk a copy: removing from the list while walking it skipped every other due date, which kept the old amount.)
  for (const occ of [...ws.occurrences]) if (occ.obligationId === id && occ.nominal >= from && !settled(occ) && !occ.settlements?.length && !reservedFor(ws, occ.id)) ws.occurrences.splice(ws.occurrences.indexOf(occ), 1);
  audit(ws, 'obligation.revise', id);
  return v;
}
// Who and where: these describe the commitment itself, so they change at once (past payments keep their own records).
export function updateObligationDetails(ws, id, changes) {
  const o = byId(ws.obligations, id); req(o, 'Commitment not found.');
  const allowed = ['name', 'payee', 'categoryId', 'recipientId', 'beneficiaryId', 'fundingAccountId', 'payToAccountId', 'notes'];
  for (const k of allowed) if (changes[k] !== undefined) o[k] = changes[k] === '' ? null : changes[k];
  req(o.name?.trim(), 'Name this commitment.'); o.name = o.name.trim();
  for (const k of ['recipientId', 'beneficiaryId']) if (o[k]) req(byId(ws.people, o[k]), 'Choose someone from People.');
  for (const k of ['fundingAccountId', 'payToAccountId']) if (o[k]) account(ws, o[k]);
  audit(ws, 'obligation.details', id, Object.keys(changes).filter(k => allowed.includes(k)).join(', '));
  return o;
}
// Loans and instalments stop on a known date. Setting (or clearing) the end applies to the whole commitment: due dates
// after it that are not paid, funded or set aside are removed; nothing already paid changes.
export function setObligationEnd(ws, id, endDate) {
  const o = byId(ws.obligations, id); req(o && o.kind !== 'card', 'Commitment not found.');
  if (endDate) D(endDate);
  for (const v of o.versions) v.endDate = endDate || null;
  if (endDate) for (const occ of [...ws.occurrences]) if (occ.obligationId === id && occ.nominal > endDate && !settled(occ) && !occ.settlements?.length && !reservedFor(ws, occ.id)) ws.occurrences.splice(ws.occurrences.indexOf(occ), 1);
  audit(ws, 'obligation.end', id, endDate || 'no end date');
  return o;
}
// How many due dates are left from a date up to the end date (null when there is no end date or no schedule).
export function paymentsLeft(ws, o, from = today(ws.settings.timeZone)) {
  const v = currentVersion(o); if (!v.endDate || !v.schedule?.freq) return null;
  return v.endDate < from ? 0 : scheduleDates(v.schedule, from, v.endDate).length;
}
// The date of the last of n remaining payments, for "payments left" entry.
export function endAfterPayments(ws, o, n, from = today(ws.settings.timeZone)) {
  const v = currentVersion(o); req(v.schedule?.freq && v.schedule.freq !== 'budget', 'Set how often it is due first.'); req(Number.isInteger(n) && n > 0 && n <= 600, 'Enter how many payments are left (1 to 600).');
  const dates = scheduleDates({...v.schedule, endDate: undefined}, from, addDays(from, 40 * n + 400));
  req(dates.length >= n, 'Could not work out the date of the last payment.');
  return dates[n - 1].nominal;
}
// The next due date that is not yet paid (changes to the terms start there by default).
export function nextOpenDue(ws, id, from = today(ws.settings.timeZone)) {
  return ws.occurrences.filter(x => x.obligationId === id && x.status !== 'cancelled' && !x.periodStart && !settled(x) && !x.settlements?.length && x.nominal >= from).sort((a, b) => a.nominal.localeCompare(b.nominal))[0]?.nominal || null;
}
// Instalments and contracts with an end date: once it has passed, ask before treating the commitment as finished.
export function maturityReviews(ws, onDate = today(ws.settings.timeZone)) {
  return ws.obligations.filter(o => o.status === 'active' && o.kind !== 'card' && currentVersion(o).endDate && currentVersion(o).endDate < onDate).map(o => {
    const open = ws.occurrences.filter(x => x.obligationId === o.id && x.status !== 'cancelled' && x.amountMinor != null && settledAmount(x) < x.amountMinor);
    return {obligationId: o.id, name: o.name, endDate: currentVersion(o).endDate, unpaidMinor: sum(open.map(x => x.amountMinor - settledAmount(x))), unpaidCount: open.length};
  });
}
export function confirmMatured(ws, id, {acceptUnpaid = false} = {}) {
  const r = maturityReviews(ws, '9999-12-31').find(x => x.obligationId === id); req(r, 'This commitment has no end date to confirm.');
  req(!r.unpaidMinor || acceptUnpaid, `${formatMoney(r.unpaidMinor, ws.settings.currency)} is still unpaid on ${r.name}. Pay it, skip it, or confirm it was settled another way.`);
  setObligationStatus(ws, id, 'retired'); audit(ws, 'obligation.matured', id, r.unpaidMinor ? 'unpaid confirmed settled elsewhere' : '');
}
export function setObligationStatus(ws, id, status) { const o = byId(ws.obligations, id); req(['active', 'suspended', 'retired'].includes(status), 'Unknown status.'); o.status = status; audit(ws, 'obligation.' + status, id); }
export const currentVersion = o => o.versions.at(-1);

function ensureCardObligation(ws, card) {
  if (ws.obligations.some(o => o.linkedAccountId === card.id && o.kind === 'card')) return;
  addObligation(ws, {name: card.name + ' payment', kind: 'card', linkedAccountId: card.id, payToAccountId: card.id, amountType: 'unknown', schedule: null, priority: 'essential', categoryId: 'cat-other', notes: 'Due amounts come from statements.'});
}

// Occurrences are generated once per obligation version + nominal date, so running twice changes nothing.
export function ensureOccurrences(ws, until) {
  until = monthEnd(until); // whole months, so a month's budget sees all of that month's bills
  for (const o of ws.obligations) {
    if (o.status !== 'active' || o.kind === 'card') continue;
    o.versions.forEach((v, i) => {
      // A bill funded over several paydays must exist before its first payday arrives.
      const lead = v.funding?.mode === 'split' ? 31 * (v.funding.parts + 1) : 0;
      const next = o.versions[i + 1], end = [lead ? addDays(until, lead) : until, next ? addDays(next.from, -1) : null, v.endDate].filter(Boolean).sort()[0];
      for (const {nominal, due} of scheduleDates(v.schedule, v.from, end, ws.settings.holidays)) {
        const key = o.id + ':' + (v.schedule.freq === 'budget' ? monthKey(nominal) : nominal);
        if (ws.occurrences.some(x => x.key === key)) continue;
        ws.occurrences.push({id: uid(), obligationId: o.id, versionId: v.id, key, nominal, dueDate: v.schedule.freq === 'budget' ? monthEnd(nominal) : due, periodStart: v.schedule.freq === 'budget' ? monthStart(nominal) : null,
          amountMinor: v.amountMinor, ...(v.schedule.freq === 'budget' ? {budgetMinor: v.amountMinor} : {}), currency: ws.settings.currency, estimated: v.amountType !== 'fixed', settlements: [], status: 'open'});
      }
    });
  }
  refreshBudgetTopUps(ws);
}
// A category's flexible amount ("budget") covers spending that is not a bill: groceries you buy yourself, fuel, eating
// out. Bills are planned and paid on their own, so the two add up and nothing is counted twice: a bill payment counts
// against its bill, never against the flexible amount (as in Quicken Simplifi's Spending Plan). billsMinor is kept on
// each month's occurrence only to show the category's bills beside it.
export function budgetBills(ws, categoryId, from, to) {
  return sum(ws.occurrences.filter(x => !x.periodStart && x.status !== 'cancelled' && x.amountMinor != null && x.dueDate >= from && x.dueDate <= to && (() => { const b = byId(ws.obligations, x.obligationId); return b && b.kind !== 'card' && b.categoryId === categoryId; })()).map(x => x.amountMinor));
}
export function refreshBudgetTopUps(ws) {
  for (const occ of ws.occurrences) {
    if (!occ.periodStart || occ.status === 'cancelled') continue;
    const ob = byId(ws.obligations, occ.obligationId); if (!ob) continue;
    if (occ.budgetMinor === undefined) occ.budgetMinor = occ.amountMinor; // workspaces saved before budgets counted bills
    occ.billsMinor = budgetBills(ws, ob.categoryId, occ.periodStart, occ.dueDate);
    occ.amountMinor = occ.budgetMinor ?? 0;
  }
}
export const settledAmount = occ => sum((occ.settlements || []).map(s => s.amountMinor));
const settled = occ => occ.status === 'cancelled' || (occ.amountMinor != null && settledAmount(occ) >= occ.amountMinor);
export function occurrenceState(ws, occ, onDate = today(ws.settings.timeZone)) {
  if (occ.status === 'cancelled') return 'cancelled';
  const paid = settledAmount(occ);
  if (occ.amountMinor != null && paid >= occ.amountMinor) return 'settled';
  if (occ.dueDate < onDate && !occ.periodStart) return paid ? 'overdue, part paid' : 'overdue';
  if (paid) return 'part paid';
  const reserved = reservedFor(ws, occ.id);
  if (!reserved || occ.amountMinor == null) return 'open';
  return reserved >= occ.amountMinor - paid ? 'funded' : 'part funded';
}
export function cancelOccurrence(ws, id) { const occ = byId(ws.occurrences, id); req(occ, 'Not found.'); occ.status = 'cancelled'; audit(ws, 'occurrence.cancel', id); }
export function setOccurrenceAmount(ws, id, amountMinor) { const occ = byId(ws.occurrences, id); req(isInt(amountMinor) && amountMinor > 0, 'Enter the actual amount.'); occ.amountMinor = amountMinor; occ.estimated = false; audit(ws, 'occurrence.amount', id); }

// Unknown amounts and unknown schedules stay visible as unresolved; nothing is invented.
export function unresolvedObligations(ws, until) {
  const out = [];
  for (const o of ws.obligations) if (o.status === 'active') {
    const v = currentVersion(o);
    if (o.kind === 'card') continue;
    if (!v.schedule?.freq) out.push({obligationId: o.id, name: o.name, reason: 'When it is due is not known yet', amountMinor: v.amountMinor});
  }
  for (const occ of ws.occurrences) if (occ.amountMinor == null && occ.status !== 'cancelled' && occ.dueDate <= until) out.push({obligationId: occ.obligationId, occurrenceId: occ.id, name: byId(ws.obligations, occ.obligationId)?.name, reason: 'Amount not known yet', dueDate: occ.dueDate});
  return out;
}

// ---------- plans (pay cycles) ----------
const activeRevision = cycle => cycle.revisions.filter(r => r.status !== 'superseded' && r.status !== 'draft').at(-1) || null;
export const latestRevision = cycle => cycle.revisions.at(-1);
// ---------- money set aside (reservations) ----------
// A reservation is the unpaid part of an approved plan line. It lasts until it is paid, released,
// or its bill no longer needs money; closing a plan carries unpaid bill lines forward by default.
export function openReserved(ws, a) {
  const left = a.amountMinor - (a.executedMinor || 0) - (a.releasedMinor || 0);
  if (left <= 0) return 0;
  if (a.occurrenceId) { const occ = byId(ws.occurrences, a.occurrenceId); if (!occ || settled(occ)) return 0; }
  return left;
}
// Every plan line that can still hold money: lines of open plans, and carried lines of closed plans.
export function reservations(ws, {exceptCycle = null} = {}) {
  const out = [];
  for (const c of ws.cycles) if (c.id !== exceptCycle) {
    const r = activeRevision(c); if (!r) continue;
    for (const a of r.allocations) if ((c.status !== 'closed' || a.carried) && openReserved(ws, a) > 0) out.push({cycle: c, allocation: a, amountMinor: openReserved(ws, a)});
  }
  return out;
}
export function reservedFor(ws, occurrenceId, opts = {}) { return sum(reservations(ws, opts).filter(x => x.allocation.occurrenceId === occurrenceId).map(x => x.amountMinor)); }
export function reservedTotal(ws, opts = {}) { return sum(reservations(ws, opts).map(x => x.amountMinor)); }
export function releaseReservation(ws, cycleId, allocationId) {
  const c = byId(ws.cycles, cycleId), a = c && activeRevision(c)?.allocations.find(x => x.id === allocationId); req(a, 'Set-aside line not found.');
  const left = openReserved(ws, a); req(left > 0, 'Nothing is set aside on this line.');
  a.releasedMinor = (a.releasedMinor || 0) + left; a.carried = false;
  audit(ws, 'plan.release', c.id, a.name + ' ' + left); return left;
}
// Paying a bill uses the money set aside for it, wherever it was set aside: the given line first,
// then open plans, then lines carried from closed plans. Returns the links so a reversal can undo them.
function drawReservations(ws, occurrenceId, amountMinor, first = null) {
  let left = amountMinor; const links = [];
  const list = reservations(ws).filter(x => x.allocation.occurrenceId === occurrenceId)
    .sort((x, y) => Number(y.allocation === first) - Number(x.allocation === first) || Number(x.cycle.status === 'closed') - Number(y.cycle.status === 'closed') || x.cycle.start.localeCompare(y.cycle.start));
  for (const {cycle, allocation} of list) {
    const take = Math.min(left, openReserved(ws, allocation)); if (take <= 0) continue;
    allocation.executedMinor = (allocation.executedMinor || 0) + take; allocation.locked = true; left -= take;
    links.push({cycleId: cycle.id, allocationId: allocation.id, amountMinor: take});
    const rev = activeRevision(cycle); rev.status = rev.allocations.every(x => (x.executedMinor || 0) + (x.releasedMinor || 0) >= x.amountMinor) ? 'paid' : 'partly paid';
  }
  return links;
}

// Paydays known from your income schedules, used to spread a bill over several paydays.
export function paydays(ws, until) {
  ensureIncome(ws, until);
  return [...new Set(ws.incomeOccurrences.map(o => o.date))].filter(d => d <= until).sort();
}
// How much of a bill should be set aside on each payday. Integer amounts; any remainder goes to the last payday.
export function fundingSlots(ws, occ) {
  const ob = byId(ws.obligations, occ.obligationId), v = ob && (byId(ob.versions, occ.versionId) || currentVersion(ob)), f = v?.funding;
  if (occ.amountMinor == null) return [];
  if (!f || f.mode !== 'split') return [{date: null, amountMinor: occ.amountMinor}];
  // A monthly budget is spread over that month's paydays; a bill over the last paydays up to its due date.
  const days = paydays(ws, occ.dueDate).filter(d => !occ.periodStart || d >= occ.periodStart).slice(-f.parts);
  if (!days.length) return [{date: null, amountMinor: occ.amountMinor}];
  const shares = f.shares?.length === days.length ? f.shares : days.map(() => Math.floor(10000 / days.length));
  const amounts = shares.map(bp => Math.floor(occ.amountMinor * bp / 10000));
  amounts[amounts.length - 1] += occ.amountMinor - sum(amounts);
  return days.map((date, i) => ({date, amountMinor: amounts[i], part: i + 1, of: days.length}));
}
// What should be set aside for a bill by the end of this plan (cumulative, so a missed payday catches up).
function targetBy(ws, occ, c) {
  if (occ.periodStart) {
    if (!(occ.periodStart <= c.end && occ.dueDate >= c.start)) return 0;
    const slots = fundingSlots(ws, occ);
    return slots[0]?.date ? sum(slots.filter(x => x.date <= c.end).map(x => x.amountMinor)) : occ.amountMinor;
  }
  if (occ.dueDate <= c.end) return occ.amountMinor;
  return sum(fundingSlots(ws, occ).filter(x => x.date && x.date <= c.end).map(x => x.amountMinor));
}
export function liquidCash(ws, {asOf, currency = ws.settings.currency} = {}) {
  let v = 0, incomplete = [];
  for (const a of ws.accounts) if (isLiquid(a)) {
    const b = balance(ws, a.id, {asOf});
    if (a.currency === currency) v += b;
    else { const r = currency === ws.settings.currency ? rateFor(ws, a.currency) : null; if (r) v += Math.round(b * Number(r.rate) * 10 ** (minorDigits(currency) - minorDigits(a.currency))); else incomplete.push(a.currency); }
  }
  return {amountMinor: v, incomplete: [...new Set(incomplete)]};
}

export function createCycle(ws, {start, end, payday = start, label = ''}) {
  D(start); D(end); req(start <= end, 'The plan must end on or after it starts.');
  const c = {id: uid(), label, start, end, payday, status: 'open', revisions: [], createdAt: new Date().toISOString()};
  ws.cycles.push(c); audit(ws, 'cycle.create', c.id); return c;
}

// Build a draft plan for a cycle (02_Engine allocation steps 1–7). Nothing is paid by planning.
export function generatePlan(ws, cycleId, {mode = 'actual', extras = [], asOf} = {}) {
  const c = byId(ws.cycles, cycleId); req(c, 'Plan not found.'); req(c.status !== 'closed', 'This plan is closed.');
  ensureOccurrences(ws, c.end); ensureIncome(ws, c.end);
  const prev = latestRevision(c), locked = prev ? prev.allocations.filter(a => a.executedMinor > 0 || a.locked) : [];
  const day = asOf || today(ws.settings.timeZone);
  // Step 2: resources. Received income is already inside account balances; only forecast mode adds expected pay.
  const cash = liquidCash(ws, {asOf: day});
  const expected = mode === 'forecast' ? ws.incomeOccurrences.filter(o => !o.journalId && o.date >= c.start && o.date <= c.end && o.expectedMinor != null) : [];
  const otherReserved = reservedTotal(ws, {exceptCycle: c.id});
  const lockedOpen = sum(locked.map(a => a.amountMinor - (a.executedMinor || 0)));
  const resources = cash.amountMinor + sum(expected.map(o => o.expectedMinor)) - otherReserved;
  // Step 3–4: what is due (including overdue) or due to be funded from this pay, and what still needs money.
  const lines = [], carried = [];
  for (const occ of ws.occurrences) {
    if (occ.status === 'cancelled' || occ.amountMinor == null) continue;
    const ob = byId(ws.obligations, occ.obligationId); if (!ob || ob.status === 'retired') continue;
    const target = targetBy(ws, occ, c);
    if (!target) continue;
    const earlier = reservedFor(ws, occ.id, {exceptCycle: c.id});
    const already = sum(locked.filter(a => a.occurrenceId === occ.id).map(a => a.amountMinor));
    const remaining = Math.max(0, target - settledAmount(occ) - earlier - already + sum(locked.filter(a => a.occurrenceId === occ.id).map(a => a.executedMinor || 0)));
    if (earlier) carried.push({occurrenceId: occ.id, name: ob.name, dueDate: occ.dueDate, amountMinor: earlier});
    if (!remaining) continue;
    const v = byId(ob.versions, occ.versionId) || currentVersion(ob);
    const slot = occ.dueDate > c.end ? fundingSlots(ws, occ).filter(x => x.date && x.date <= c.end).at(-1) : null;
    lines.push({occ, ob, remaining, priority: PRIORITY[v.priority] ?? 1, locked: !!v.locked, overdue: !occ.periodStart && occ.dueDate < c.start, earlier,
      note: slot ? `Part ${slot.part} of ${slot.of} toward ${formatMoney(occ.amountMinor, occ.currency)} due ${occ.dueDate}` : ''});
  }
  for (const x of extras) { req(x.name && isInt(x.amountMinor) && x.amountMinor > 0, 'Each extra needs a name and an amount.'); lines.push({extra: x, remaining: x.amountMinor, priority: PRIORITY[x.priority || 'normal'], locked: false, overdue: false}); }
  // Step 5: overdue first, then essentials and locked items, then by due date; stable tie-break by id.
  lines.sort((a, b) => (b.overdue - a.overdue) || ((a.locked ? -1 : a.priority) - (b.locked ? -1 : b.priority)) || ((a.occ?.dueDate || c.end).localeCompare(b.occ?.dueDate || c.end)) || ((a.occ?.id || a.extra.name).localeCompare(b.occ?.id || b.extra.name)));
  let free = resources - lockedOpen;
  const allocations = locked.map(a => ({...a}));
  const unfunded = [];
  for (const line of lines) {
    // Must-pay-in-full items are never part-funded: all of it, or none of it and a visible gap.
    const give = line.locked && free < line.remaining ? 0 : Math.max(0, Math.min(line.remaining, free));
    const ob = line.ob, occ = line.occ;
    allocations.push({id: uid(), occurrenceId: occ?.id || null, obligationId: ob?.id || null, name: ob ? ob.name + (occ.periodStart ? ' (' + MONTH_ABBR[Number(occ.periodStart.slice(5, 7)) - 1] + ')' : '') : line.extra.name, categoryId: ob?.categoryId || line.extra.categoryId || 'cat-other',
      dueDate: occ?.dueDate || null, requiredMinor: line.remaining, amountMinor: give, sourceAccountId: ob?.fundingAccountId || null, recipientId: ob?.recipientId || null, beneficiaryId: ob?.beneficiaryId || null, payToAccountId: ob?.payToAccountId || null,
      priority: Object.keys(PRIORITY)[line.priority], estimated: !!occ?.estimated, overdue: line.overdue, executedMinor: 0, locked: false, indivisible: !!line.locked, kind: occ ? 'bill' : 'extra', note: line.note || '', earlierMinor: line.earlier || 0});
    free -= give;
    if (give < line.remaining) unfunded.push({name: allocations.at(-1).name, occurrenceId: occ?.id || null, missingMinor: line.remaining - give,
      reason: line.locked ? 'Must be paid in full; not enough money, so nothing was set aside for it' : line.priority === 2 ? 'Optional item reduced' : 'Not enough money in this cycle'});
  }
  const required = sum(lines.map(l => l.remaining)) + lockedOpen;
  const rev = {no: (prev?.no || 0) + 1, status: 'draft', createdAt: new Date().toISOString(), engineVersion: ENGINE_VERSION, mode, asOf: day,
    inputs: {cashMinor: cash.amountMinor, incompleteCurrencies: cash.incomplete, expectedIncomeMinor: sum(expected.map(o => o.expectedMinor)), reservedElsewhereMinor: otherReserved},
    allocations, resourcesMinor: resources, requiredMinor: required, allocatedMinor: sum(allocations.map(a => a.amountMinor)), shortfallMinor: Math.max(0, required - Math.max(resources, 0)),
    leftoverMinor: Math.max(0, free), unfunded, unresolved: unresolvedObligations(ws, c.end), carried, packages: [], acknowledged: false};
  rev.packages = buildPackages(ws, rev);
  if (prev && prev.status === 'draft') c.revisions[c.revisions.length - 1] = rev; else c.revisions.push(rev);
  audit(ws, 'plan.generate', c.id, 'revision ' + rev.no);
  return rev;
}
// Step 6: group what goes to the same person or account into one transfer, with explicit rounding.
function buildPackages(ws, rev, rounding = {}) {
  const groups = {};
  for (const a of rev.allocations) if ((a.recipientId || a.payToAccountId) && a.kind !== 'rounding' && a.amountMinor > 0) { const k = a.recipientId ? 'p:' + a.recipientId : 'a:' + a.payToAccountId; (groups[k] ||= []).push(a); }
  return Object.entries(groups).filter(([, list]) => list.length > 1 || list[0].recipientId).map(([k, list]) => {
    const total = sum(list.map(a => a.amountMinor)), prior = (rev.packages || []).find(p => p.key === k);
    return {key: k, recipientId: k.startsWith('p:') ? k.slice(2) : null, accountId: k.startsWith('a:') ? k.slice(2) : null, lines: list.map(a => ({allocationId: a.id, amountMinor: a.amountMinor})), linesMinor: total,
      roundingMinor: prior?.roundingMinor || 0, totalMinor: total + (prior?.roundingMinor || 0)};
  });
}
// Round a package to a friendlier transfer amount; the difference becomes its own visible allocation.
export function roundPackage(ws, cycleId, key, transferMinor) {
  const c = byId(ws.cycles, cycleId), rev = latestRevision(c); req(rev.status === 'draft', 'Revise the plan to change it.');
  const p = rev.packages.find(x => x.key === key); req(p, 'Transfer not found.');
  const diff = transferMinor - p.linesMinor; req(isInt(transferMinor) && diff >= 0, 'Round up only; rounding down would leave a bill short.');
  rev.allocations = rev.allocations.filter(a => !(a.kind === 'rounding' && a.packageKey === key));
  if (diff) rev.allocations.push({id: uid(), occurrenceId: null, name: 'Rounding for ' + (p.recipientId ? byId(ws.people, p.recipientId)?.name : byId(ws.accounts, p.accountId)?.name), categoryId: 'cat-other', amountMinor: diff, requiredMinor: diff, kind: 'rounding', packageKey: key, recipientId: p.recipientId, executedMinor: 0, priority: 'optional'});
  p.roundingMinor = diff; p.totalMinor = transferMinor;
  rev.allocatedMinor = sum(rev.allocations.map(a => a.amountMinor)); rev.leftoverMinor = Math.max(0, rev.resourcesMinor - rev.allocatedMinor);
  return p;
}
export function setAllocationAmount(ws, cycleId, allocationId, amountMinor) {
  const rev = latestRevision(byId(ws.cycles, cycleId)); req(rev.status === 'draft', 'Revise the plan to change it.');
  const a = byId(rev.allocations, allocationId); req(a && !a.executedMinor, 'Paid lines cannot change.'); req(isInt(amountMinor) && amountMinor >= 0, 'Enter an amount.');
  req(a.kind !== 'bill' || amountMinor <= a.requiredMinor, `${a.name} needs ${formatMoney(a.requiredMinor, ws.settings.currency)} in this plan; it can't be given more. Add an extra item for anything beyond that.`);
  a.amountMinor = amountMinor;
  rev.allocatedMinor = sum(rev.allocations.map(x => x.amountMinor)); rev.leftoverMinor = Math.max(0, rev.resourcesMinor - rev.allocatedMinor);
  rev.unfunded = rev.allocations.filter(x => x.amountMinor < (x.requiredMinor || 0)).map(x => ({name: x.name, occurrenceId: x.occurrenceId, missingMinor: x.requiredMinor - x.amountMinor, reason: x.indivisible && x.amountMinor ? 'Must be paid in full: part set aside as savings toward it, not enough to pay' : 'Reduced in this plan'}));
  rev.shortfallMinor = Math.max(0, rev.requiredMinor - Math.max(rev.resourcesMinor, 0));
  rev.packages = buildPackages(ws, rev);
}
export function approvePlan(ws, cycleId, {acknowledge = false} = {}) {
  const c = byId(ws.cycles, cycleId), rev = latestRevision(c); req(rev?.status === 'draft', 'Generate a draft first.');
  const gaps = rev.unfunded.length || rev.unresolved.length || rev.inputs.incompleteCurrencies.length;
  req(!gaps || acknowledge, 'Confirm that you have seen the shortfalls and unresolved items before approving.');
  req(rev.allocatedMinor <= Math.max(0, rev.resourcesMinor) + sum(rev.allocations.map(a => a.executedMinor || 0)), 'This plan sets aside more money than you have.');
  for (const r of c.revisions) if (r !== rev && r.status !== 'superseded') r.status = 'superseded';
  rev.status = rev.allocations.some(a => a.executedMinor) ? 'partly paid' : 'approved'; rev.approvedAt = new Date().toISOString(); rev.acknowledged = !!gaps;
  audit(ws, 'plan.approve', c.id, 'revision ' + rev.no);
  return rev;
}
// Step 8: record what was actually paid. Executed amounts are locked in every later revision.
// The amount is capped at what was set aside for the bill (this line plus earlier plans) and what the bill still needs;
// paying more needs allowExtra.
export function executeAllocation(ws, cycleId, allocationId, {date, accountId, amountMinor, allowExtra = false} = {}) {
  const c = byId(ws.cycles, cycleId), rev = activeRevision(c); req(rev, 'Approve the plan first.');
  const a = byId(rev.allocations, allocationId); req(a, 'Line not found.');
  const occ = a.occurrenceId && byId(ws.occurrences, a.occurrenceId);
  req(!occ?.periodStart, 'Budgets are used up by your spending in that category; record the purchases as expenses.');
  const lineLeft = Math.max(0, a.amountMinor - (a.executedMinor || 0) - (a.releasedMinor || 0));
  const setAside = occ ? Math.min(occ.amountMinor - settledAmount(occ), reservedFor(ws, occ.id)) : lineLeft;
  const pay = amountMinor ?? setAside; req(isInt(pay) && pay > 0, 'Enter the amount paid.');
  req(pay <= setAside || allowExtra, `Only ${formatMoney(setAside, ws.settings.currency)} is set aside for ${a.name}${occ && pay > occ.amountMinor - settledAmount(occ) ? ', and the bill needs ' + formatMoney(occ.amountMinor - settledAmount(occ), ws.settings.currency) : ''}. Confirm it as an extra payment to pay more.`);
  const from = accountId || a.sourceAccountId; req(from, 'Choose the account it was paid from.');
  const src = account(ws, from);
  req(isLiability(src) || balance(ws, from, {}) >= pay, 'Not enough money in ' + src.name + '. Choose another account or pay less.');
  const when = date || today(ws.settings.timeZone);
  const j = a.payToAccountId ? payInto(ws, {date: when, fromId: from, toId: a.payToAccountId, amountMinor: pay, memo: a.name})
    : recordExpense(ws, {date: when, accountId: from, amountMinor: pay, categoryId: a.categoryId, memo: a.name, budget: !a.occurrenceId});
  j.settles = {cycleId, allocationId};
  if (occ) {
    const links = drawReservations(ws, occ.id, pay, a);
    occ.settlements.push({journalId: j.id, amountMinor: pay, allocationId, allocations: links});
  } else {
    a.executedMinor = (a.executedMinor || 0) + pay; a.locked = true;
    rev.status = rev.allocations.every(x => (x.executedMinor || 0) + (x.releasedMinor || 0) >= x.amountMinor) ? 'paid' : 'partly paid';
  }
  audit(ws, 'plan.execute', c.id, a.name + (pay > setAside ? ' (extra payment)' : ''));
  return j;
}
// Pay a bill outside any plan. It settles the bill once and uses up any money set aside for it,
// so the next plan neither counts it twice nor keeps money locked for a paid bill.
export function payOccurrence(ws, occurrenceId, {date, accountId, amountMinor, allowExtra = false}) {
  const occ = byId(ws.occurrences, occurrenceId), ob = byId(ws.obligations, occ.obligationId);
  req(isInt(amountMinor) && amountMinor > 0, 'Enter the amount paid.');
  if (occ.amountMinor != null) req(amountMinor <= occ.amountMinor - settledAmount(occ) || allowExtra, `This bill needs ${formatMoney(occ.amountMinor - settledAmount(occ), ws.settings.currency)}. Confirm it as an extra payment to pay more.`);
  const src = account(ws, accountId); req(isLiability(src) || balance(ws, accountId) >= amountMinor, 'Not enough money in ' + src.name + '.');
  const j = ob.payToAccountId ? payInto(ws, {date, fromId: accountId, toId: ob.payToAccountId, amountMinor, memo: ob.name}) : recordExpense(ws, {date, accountId, amountMinor, categoryId: ob.categoryId, memo: ob.name, budget: false});
  const links = drawReservations(ws, occ.id, amountMinor);
  occ.settlements.push({journalId: j.id, amountMinor, allocations: links});
  audit(ws, 'occurrence.pay', occ.id, ob.name);
  return j;
}
// Money to move into your own accounts for this plan: lines paid from an account other than the one your
// pay lands in, grouped by that account, less what you already moved for this plan.
export function mainIncomeAccount(ws) {
  const counts = {}; for (const s of ws.incomeSources) if (!s.archived) counts[s.accountId] = (counts[s.accountId] || 0) + 1;
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}
export function accountMoves(ws, cycleId, {fromAccountId = mainIncomeAccount(ws)} = {}) {
  const c = byId(ws.cycles, cycleId), rev = c && (activeRevision(c) || latestRevision(c)); if (!rev || !fromAccountId) return [];
  const out = {};
  for (const a of rev.allocations) {
    const to = a.sourceAccountId; if (!to || to === fromAccountId || !a.amountMinor) continue;
    const acct = byId(ws.accounts, to); if (!acct || acct.archived || isLiability(acct)) continue;
    (out[to] ||= {toAccountId: to, plannedMinor: 0, lines: []}).plannedMinor += a.amountMinor; out[to].lines.push({name: a.name, amountMinor: a.amountMinor});
  }
  return Object.values(out).map(m => {
    const moved = sum((c.moves || []).filter(x => x.toAccountId === m.toAccountId && !byId(ws.journals, x.journalId)?.reversedBy).map(x => x.amountMinor));
    return {...m, fromAccountId, movedMinor: moved, leftMinor: Math.max(0, m.plannedMinor - moved)};
  });
}
export function recordAccountMove(ws, cycleId, {toAccountId, fromAccountId, amountMinor, date}) {
  const c = byId(ws.cycles, cycleId); req(c, 'Plan not found.');
  const from = fromAccountId || mainIncomeAccount(ws); req(from, 'Choose the account the money comes from.');
  req(isInt(amountMinor) && amountMinor > 0, 'Enter the amount moved.');
  const j = recordTransfer(ws, {date: date || today(ws.settings.timeZone), fromId: from, toId: toAccountId, amountMinor, memo: 'For ' + (c.label || 'pay plan ' + c.start)});
  (c.moves ||= []).push({toAccountId, fromAccountId: from, amountMinor, journalId: j.id});
  audit(ws, 'plan.move', c.id, account(ws, toAccountId).name);
  return j;
}

// Closing a plan keeps money set aside for bills that are still unpaid (carried to later plans),
// unless you choose to release it. Extras, rounding and budgets for months that have ended are released.
export function closeCycle(ws, cycleId, {release = [], on = today(ws.settings.timeZone)} = {}) {
  const c = byId(ws.cycles, cycleId); req(c, 'Plan not found.'); req(c.status !== 'closed', 'This plan is already closed.');
  const rev = activeRevision(c); let carriedMinor = 0, releasedMinor = 0; const carriedLines = [];
  for (const a of rev?.allocations || []) {
    const left = openReserved(ws, a); if (!left) continue;
    const occ = a.occurrenceId && byId(ws.occurrences, a.occurrenceId);
    const keep = occ && !release.includes(a.id) && !(occ.periodStart && occ.dueDate < on);
    if (keep) { a.carried = true; carriedMinor += left; carriedLines.push({allocationId: a.id, name: a.name, amountMinor: left}); }
    else { a.releasedMinor = (a.releasedMinor || 0) + left; releasedMinor += left; }
  }
  c.status = 'closed'; c.closedAt = new Date().toISOString();
  audit(ws, 'plan.close', c.id, `carried ${carriedMinor}, released ${releasedMinor}`);
  return {carriedMinor, releasedMinor, carried: carriedLines};
}

// ---------- statements and debt ----------
export function statementClosing(s) { return s.openingMinor + s.purchasesMinor + (s.installmentsMinor || 0) + (s.interestMinor || 0) + (s.feesMinor || 0) - s.paymentsMinor - (s.creditsMinor || 0); }
export function checkStatement(s) {
  const computed = statementClosing(s);
  return {computedMinor: computed, differenceMinor: s.closingMinor == null ? null : s.closingMinor - computed, ok: s.closingMinor != null && s.closingMinor === computed};
}
export function addStatement(ws, input, {confirmDifference = false} = {}) {
  const a = account(ws, input.accountId); req(a.type === 'credit', 'Statements are for credit accounts.');
  for (const k of ['openingMinor', 'purchasesMinor', 'paymentsMinor']) req(isInt(input[k]), 'Enter the statement figures.');
  const check = checkStatement(input);
  req(check.ok || confirmDifference, `The statement figures differ by ${formatMoney(check.differenceMinor ?? 0, a.currency)}. Check them, or confirm to keep the statement's own total.`);
  const s = {id: uid(), ...input, minimumMinor: input.minimumMinor ?? null, overdueMinor: input.overdueMinor ?? 0, verification: check.ok ? 'matches' : 'difference confirmed', computedMinor: check.computedMinor};
  ws.statements.push(s);
  const ob = ws.obligations.find(o => o.linkedAccountId === a.id && o.kind === 'card');
  if (ob && input.dueDate) {
    const pay = input.payPlan === 'minimum' && s.minimumMinor != null ? s.minimumMinor + (s.overdueMinor || 0) : s.closingMinor;
    const key = ob.id + ':' + input.dueDate;
    if (!ws.occurrences.some(o => o.key === key)) ws.occurrences.push({id: uid(), obligationId: ob.id, versionId: ob.versions[0].id, key, nominal: input.dueDate, dueDate: input.dueDate, periodStart: null, amountMinor: pay, currency: a.currency, estimated: false, settlements: [], status: 'open', statementId: s.id});
  }
  audit(ws, 'statement.add', s.id);
  return s;
}
export function cardSummary(ws, accountId) {
  const a = account(ws, accountId), latest = ws.statements.filter(s => s.accountId === accountId).sort((x, y) => x.statementDate.localeCompare(y.statementDate)).at(-1) || null;
  const current = balance(ws, accountId);
  const paidSince = latest ? sum(ws.journals.filter(j => j.date > latest.statementDate && !j.reversedBy && j.type !== 'reversal').flatMap(j => j.postings.filter(p => p.l === 'acct:' + accountId).map(p => p.d))) : 0;
  return {account: a, currentMinor: current, statement: latest, statementMinor: latest?.closingMinor ?? null, minimumMinor: latest?.minimumMinor ?? null, overdueMinor: latest?.overdueMinor ?? 0, paidSinceStatementMinor: paidSince,
    availableMinor: a.creditLimitMinor == null ? null : a.creditLimitMinor - current};
}
// Repayment advice is a comparison, never a promise: without a current minimum we do not call any plan compliant.
export function repaymentCheck(ws, accountId, proposedMinor) {
  const s = cardSummary(ws, accountId);
  if (!s.statement || s.minimumMinor == null) return {compliant: null, message: 'Enter the latest statement with its minimum due before checking a repayment.'};
  const need = s.minimumMinor + (s.overdueMinor || 0);
  return proposedMinor >= need ? {compliant: true, message: 'Covers the minimum due' + (s.overdueMinor ? ' and the overdue amount' : '') + ' on the latest statement.'} : {compliant: false, message: `Short of the minimum due by ${formatMoney(need - proposedMinor, s.account.currency)}.`};
}
export function compareDebtStrategies(debts, extraMinor, months = 600) {
  // debts: [{name, balanceMinor, ratePct (annual), minimumMinor}]. Estimates only; uses the rates you enter.
  const run = order => {
    let list = debts.map(d => ({...d})), interest = 0, m = 0;
    while (list.some(d => d.balanceMinor > 0) && m < months) {
      m++; let pool = extraMinor;
      for (const d of list) if (d.balanceMinor > 0) { const i = Math.round(d.balanceMinor * d.ratePct / 1200); d.balanceMinor += i; interest += i; }
      for (const d of list) if (d.balanceMinor > 0) { const p = Math.min(d.minimumMinor, d.balanceMinor); d.balanceMinor -= p; }
      for (const d of [...list].sort(order)) if (d.balanceMinor > 0 && pool > 0) { const p = Math.min(pool, d.balanceMinor); d.balanceMinor -= p; pool -= p; }
    }
    return {months: m, interestMinor: interest, finished: !list.some(d => d.balanceMinor > 0)};
  };
  return {avalanche: run((a, b) => b.ratePct - a.ratePct), snowball: run((a, b) => a.balanceMinor - b.balanceMinor), estimated: true};
}

// ---------- forecast ----------
export function forecast(ws, {from = today(ws.settings.timeZone), days = 90} = {}) {
  const to = addDays(from, days);
  ensureOccurrences(ws, to); ensureIncome(ws, to);
  const start = liquidCash(ws, {asOf: from}), reserved = reservedTotal(ws);
  const events = [];
  for (const o of ws.incomeOccurrences) if (!o.journalId && o.date >= from && o.date <= to) events.push({date: o.date, amountMinor: o.expectedMinor, name: byId(ws.incomeSources, o.sourceId)?.name || 'Income', kind: 'income', status: o.expectedMinor == null ? 'unknown' : 'expected'});
  for (const occ of ws.occurrences) {
    if (occ.status === 'cancelled' || occ.dueDate > to || occ.dueDate < from && occ.periodStart) continue;
    const left = occ.amountMinor == null ? null : occ.amountMinor - settledAmount(occ);
    if (left === 0 || left < 0) continue;
    const ob = byId(ws.obligations, occ.obligationId); if (!ob || ob.status === 'retired') continue;
    events.push({date: occ.dueDate < from ? from : occ.dueDate, amountMinor: left == null ? null : -left, name: ob.name, kind: 'bill', status: left == null ? 'unknown' : occ.estimated ? 'estimated' : 'confirmed', overdue: occ.dueDate < from});
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === 'income' ? -1 : 1));
  const series = []; let cash = start.amountMinor, i = 0, low = null, firstNegative = null;
  const unknowns = events.filter(e => e.amountMinor == null);
  for (let k = 0; k <= days; k++) {
    const date = addDays(from, k);
    const today_ = [];
    while (i < events.length && events[i].date <= date) { if (events[i].amountMinor != null) cash += events[i].amountMinor; today_.push(events[i]); i++; }
    series.push({date, cashMinor: cash, events: today_});
    if (low == null || cash < low.cashMinor) low = {date, cashMinor: cash};
    if (cash < 0 && !firstNegative) firstNegative = date;
  }
  const nextIncome = events.find(e => e.kind === 'income');
  return {from, to, startMinor: start.amountMinor, freeNowMinor: start.amountMinor - reserved, reservedMinor: reserved, incomplete: start.incomplete, series, events, low, firstNegative,
    warning: firstNegative ? (nextIncome && firstNegative < nextIncome.date ? `Cash runs out on ${firstNegative}, before the next income on ${nextIncome.date}.` : `Cash goes below zero on ${firstNegative}.`) : null, unknowns};
}

// ---------- CSV import ----------
export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim()));
}
const normalDate = s => { s = s.trim(); if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s; const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null; };
export function fingerprint(accountId, date, amountMinor, description) { return ['csv', accountId, date, amountMinor, String(description).toLowerCase().replace(/\s+/g, ' ').trim()].join('|'); }
export function previewCsv(ws, text, {accountId, map = {date: 0, description: 1, amount: 2}, hasHeader = true}) {
  const a = account(ws, accountId), rows = parseCsv(text).slice(hasHeader ? 1 : 0), seen = new Set(), known = new Set(ws.journals.map(j => j.key).filter(Boolean));
  return rows.map((r, n) => {
    const date = normalDate(r[map.date] || ''), amountMinor = parseMoney(r[map.amount], a.currency), description = (r[map.description] || '').trim();
    const problem = !date ? 'Date not recognised' : amountMinor == null || amountMinor === 0 ? 'Amount not recognised' : '';
    const key = problem ? null : fingerprint(accountId, date, amountMinor, description);
    let duplicate = '';
    if (key && known.has(key)) duplicate = 'Already imported';
    else if (key && seen.has(key)) duplicate = 'Repeated in this file';
    if (key) seen.add(key);
    return {row: n + 1, date, description, amountMinor, problem, duplicate, key, include: !problem && !duplicate, categoryId: amountMinor > 0 ? 'cat-other-income' : 'cat-other'};
  });
}
export function commitCsv(ws, preview, {accountId, sourceHash = ''}) {
  let added = 0;
  for (const r of preview) if (r.include && !r.problem && !ws.journals.some(j => j.key === r.key)) {
    if (r.amountMinor > 0) recordIncome(ws, {date: r.date, accountId, amountMinor: r.amountMinor, categoryId: r.categoryId, memo: r.description || 'Imported income', key: r.key});
    else recordExpense(ws, {date: r.date, accountId, amountMinor: -r.amountMinor, categoryId: r.categoryId, memo: r.description || 'Imported expense', key: r.key});
    added++;
  }
  ws.imports.push({id: uid(), at: new Date().toISOString(), accountId, sourceHash, rows: preview.length, added});
  return added;
}

// ---------- funds (earmarks backed by cash) ----------
export function fundBacking(ws, {eligibleMinor, reservedMinor, newTargetMinor}) {
  const free = Math.max(0, eligibleMinor - reservedMinor);
  return {backedMinor: Math.min(free, newTargetMinor), gapMinor: Math.max(0, newTargetMinor - free)};
}

// ---------- budgets (monthly, one per spending category) ----------
export function categoryBudget(ws, categoryId) { return ws.obligations.find(o => o.status === 'active' && o.categoryId === categoryId && currentVersion(o).schedule?.freq === 'budget') || null; }
// Set or change a category's monthly budget from a month onward; earlier months keep their budget.
export const MONTH_PAYDAYS = 26; // "every payday in the month" for a budget spread over the month
// Spending categories can sit inside one main category (one level), and belong to a group:
// needs, wants, or savings and debt. A subcategory takes its main category's group unless set.
export const CATEGORY_GROUPS = {need: 'Needs', want: 'Wants', save: 'Savings and debt'};
const DEFAULT_GROUP = {'cat-housing': 'need', 'cat-food': 'need', 'cat-utilities': 'need', 'cat-transport': 'need', 'cat-health': 'need', 'cat-education': 'need',
  'cat-insurance': 'save', 'cat-family-support': 'need', 'cat-debt-interest-and-fees': 'save', 'cat-shopping': 'want', 'cat-leisure': 'want'};
export function categoryGroup(ws, id) {
  const c = byId(ws.categories, id); if (!c || c.kind !== 'expense') return null;
  if (c.group !== undefined && c.group !== null) return c.group || null;
  if (c.parentId) return categoryGroup(ws, c.parentId);
  return c.group === null ? null : DEFAULT_GROUP[c.id] || null;
}
export const mainCategory = (ws, id) => { const c = byId(ws.categories, id); return c?.parentId && byId(ws.categories, c.parentId) ? c.parentId : id; };
export function categoryLabel(ws, id) { const c = byId(ws.categories, id); if (!c) return 'Other'; const p = c.parentId && byId(ws.categories, c.parentId); return p ? p.name + ' › ' + c.name : c.name; }
function checkCategory(ws, c, {group, parentId}) {
  if (group !== undefined) req(group === null || group === '' || CATEGORY_GROUPS[group], 'Choose needs, wants, or savings and debt.');
  if (parentId) {
    const p = byId(ws.categories, parentId); req(p && p.kind === c.kind, 'Choose a main category of the same kind.');
    req(p.id !== c.id && !p.parentId, 'A subcategory can only sit inside a main category.');
    req(!ws.categories.some(x => x.parentId === c.id), `${c.name} has its own subcategories, so it stays a main category.`);
  }
}
export function addCategory(ws, {name, kind = 'expense', group, parentId = null}) {
  req(name?.trim(), 'Name the category.'); req(['expense', 'income'].includes(kind), 'Unknown kind of category.');
  const found = ws.categories.find(c => c.kind === kind && c.name.toLowerCase() === name.trim().toLowerCase() && (c.parentId || null) === (parentId || null));
  if (found) return found;
  let id = 'cat-' + name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (byId(ws.categories, id)) id += '-' + uid().slice(0, 4);
  const c = {id, name: name.trim(), kind};
  checkCategory(ws, c, {group, parentId});
  if (parentId) c.parentId = parentId;
  if (group !== undefined && kind === 'expense') c.group = group || '';
  ws.categories.push(c); audit(ws, 'category.create', id, c.name); return c;
}
export function updateCategory(ws, id, {name, group, parentId}) {
  const c = byId(ws.categories, id); req(c, 'Category not found.');
  checkCategory(ws, c, {group, parentId});
  if (name !== undefined) { req(String(name).trim(), 'Name the category.'); c.name = String(name).trim(); }
  // null: follow the main category (or the default); '': deliberately not grouped.
  if (group !== undefined && c.kind === 'expense') { if (group === null) delete c.group; else c.group = group; }
  if (parentId !== undefined) { if (parentId) c.parentId = parentId; else delete c.parentId; }
  audit(ws, 'category.update', id, c.name); return c;
}
// Spending in a period by group (needs, wants, savings and debt) and by main category.
export function spendingByGroup(ws, opts = {}) {
  const out = {need: 0, want: 0, save: 0, none: 0};
  for (const [id, v] of Object.entries(expensesByCategory(ws, opts))) out[categoryGroup(ws, id) || 'none'] += v;
  return out;
}
export function spendingByMainCategory(ws, opts = {}) {
  const out = {};
  for (const [id, v] of Object.entries(expensesByCategory(ws, opts))) { const m = mainCategory(ws, id); (out[m] ||= {totalMinor: 0, parts: {}}).totalMinor += v; if (m !== id) out[m].parts[id] = (out[m].parts[id] || 0) + v; }
  return out;
}
// What a commitment costs in an average month (bills, budgets), for the monthly overview.
const PER_MONTH = {monthly: 1, budget: 1, semimonthly: 2, weekly: 52 / 12, fortnightly: 26 / 12, quarterly: 1 / 3, annual: 1 / 12};
export function monthlyEquivalent(v) {
  const f = v.schedule?.freq; if (v.amountMinor == null || !f || f === 'once') return null;
  if (f === 'dates') { const d = [...(v.schedule.dates || [])].sort(); if (!d.length) return null; const span = Math.max(12, Math.round(daysBetween(d[0], d.at(-1)) / 30.4375) + 1); return Math.round(v.amountMinor * d.length / span); }
  const k = PER_MONTH[f] ?? (f === 'months' ? 1 / (v.schedule.interval || 1) : f === 'days' ? 30.4375 / (v.schedule.interval || 1) : null);
  return k == null ? null : Math.round(v.amountMinor * k);
}
// The month at a glance: expected income, commitments by group and by the account that pays them.
export function monthlyOverview(ws) {
  const inc = sum(ws.incomeSources.filter(x => !x.archived).map(x => { const v = x.versions.at(-1); return v.expectedMinor == null ? 0 : Math.round(v.expectedMinor * (PER_MONTH[v.schedule?.freq] ?? 0)); }));
  const groups = {need: 0, want: 0, save: 0, none: 0}, accounts = {}, mains = {}, unknown = [];
  for (const o of ws.obligations) if (o.status === 'active' && o.kind !== 'card') {
    const v = currentVersion(o), m = monthlyEquivalent(v);
    if (m == null) { if (v.schedule?.freq !== 'once') unknown.push(o.name); continue; }
    groups[categoryGroup(ws, o.categoryId) || 'none'] += m;
    const acct = o.fundingAccountId || ''; accounts[acct] = (accounts[acct] || 0) + m;
    const main = o.categoryId ? mainCategory(ws, o.categoryId) : ''; mains[main] = (mains[main] || 0) + m;
  }
  return {incomeMinor: inc, groups, accounts, mains, totalMinor: sum(Object.values(groups)), unknown};
}
// ---------- the plan, by pay period ----------
// A month is planned in pay periods, each running from one payday to the day before the next. Paydays come from the
// user's own income schedules (twice a month on any days, monthly, every two weeks, weekly, several incomes), so the
// app follows how each person is paid. With no scheduled income (irregular earnings, a business), or when the user
// chooses it in Settings, the period is simply the calendar month. Every bill, saving-up share and spending-money
// share falls in exactly one period, and a month is the sum of its periods: one set of totals, never two.
const IRREGULAR = new Set(['unknown', 'irregular', 'once', '']);
export function hasScheduledIncome(ws) { return ws.incomeSources.some(s => !s.archived && s.versions?.length && !IRREGULAR.has(s.versions.at(-1).schedule?.freq || '')); }
export function planMode(ws) { return ws.settings.planBy === 'month' || !hasScheduledIncome(ws) ? 'month' : 'payday'; }
// When a share of a bill falls due for planning: the payday (or month) it is assigned to.
// Default: a bill is paid from the last payday on or before its due date; "split" funding spreads it over earlier
// paydays (or months); a share moved by the user (occ.planDate) stays where it was put.
export function planSlots(ws, occ) {
  if (occ.amountMinor == null || occ.status === 'cancelled') return [];
  if (occ.planDate) return [{date: occ.planDate, amountMinor: occ.amountMinor}];
  const ob = byId(ws.obligations, occ.obligationId), v = ob && (byId(ob.versions, occ.versionId) || currentVersion(ob));
  if (planMode(ws) === 'month') {
    // By month: irregular bills are saved up over the months before they are due; everything else is due in its month.
    const months = occ.periodStart ? 1 : v && isNonMonthly(v) ? Math.max(1, Math.min(24, {quarterly: 3, annual: 12, months: v.schedule.interval || 1}[v.schedule.freq] || 1)) : 1;
    const due = monthStart(occ.periodStart || occ.dueDate), parts = Array.from({length: months}, (_, i) => addMonthsClamped(due, i - months + 1, 1));
    const each = Math.floor(occ.amountMinor / months);
    return parts.map((date, i) => ({date, amountMinor: i === months - 1 ? occ.amountMinor - each * (months - 1) : each}));
  }
  const all = paydays(ws, addDays(occ.dueDate, 400));
  const lastBefore = d => { let pick = null; for (const p of all) if (p <= d) pick = p; return pick; };
  if (occ.periodStart) { const own = fundingSlots(ws, occ); return own.map(sl => ({date: sl.date || lastBefore(occ.dueDate) || all.find(p => p >= occ.periodStart) || occ.periodStart, amountMinor: sl.amountMinor})); }
  const home = lastBefore(occ.dueDate);
  if (!home) return []; // due before the first known payday: not in any period (shown as unpaid from earlier when it is in the records)
  const slots = fundingSlots(ws, occ);
  if (slots.length === 1 && !slots[0].date && v && isNonMonthly(v) && v.schedule.freq !== 'dates') {
    // A quarterly, yearly or every-few-months bill is saved up by default: an equal share from each payday since the last due date.
    const months = {quarterly: 3, annual: 12}[v.schedule.freq] || v.schedule.interval || 1;
    const since = addDays(occ.dueDate, -Math.round(months * 30.44)), days = all.filter(p => p > since && p <= home);
    if (days.length > 1) { const each = Math.floor(occ.amountMinor / days.length); return days.map((date, i) => ({date, amountMinor: i === days.length - 1 ? occ.amountMinor - each * (days.length - 1) : each})); }
  }
  return slots.map(sl => ({date: sl.date || home, amountMinor: sl.amountMinor}));
}
// Where the records start: the earliest opening balance. Bills due before it are not treated as unpaid.
export function recordsStart(ws) { const d = ws.accounts.map(a => a.openingDate).filter(Boolean).sort()[0]; return d || (ws.createdAt || '').slice(0, 10) || '0000-01-01'; }
// The month whose pay periods include a day: a period belongs to the month its payday is in, so from the 1st to the
// day before the month's first payday it is still last month's period.
export function planMonthOf(ws, on = today(ws.settings.timeZone)) {
  const m = monthKey(on); if (payPeriods(ws, m).some(p => p.start <= on && on <= p.end)) return m;
  return monthKey(addMonthsClamped(m + '-01', -1, 1));
}
// The pay periods that start in a month.
export function payPeriods(ws, month) {
  const from = month + '-01', to = monthEnd(from);
  if (planMode(ws) === 'month') return [{start: from, end: to, payday: from, byMonth: true}];
  const days = paydays(ws, addDays(to, 62)), mine = days.filter(d => d >= from && d <= to);
  if (!mine.length) return [{start: from, end: to, payday: from, byMonth: true}];
  return mine.map(d => { const next = days.find(x => x > d); return {start: d, end: next ? addDays(next, -1) : to, payday: d, byMonth: false}; });
}
// The whole plan for a month: its periods, each with its pay, what it covers and what is left.
export function planMonth(ws, month, {on = today(ws.settings.timeZone)} = {}) {
  const periods = payPeriods(ws, month), last = periods.at(-1).end;
  ensureIncome(ws, addDays(last, 1)); ensureOccurrences(ws, addDays(last, 400));
  const spentAll = flexibleSpending(ws, {from: month + '-01', to: monthEnd(month + '-01')});
  const kindOf = ob => { const to2 = ob.payToAccountId && byId(ws.accounts, ob.payToAccountId); return ob.kind === 'card' ? 'card' : to2 ? (isLiability(to2) ? 'debt' : 'saving') : /\b(debt|loan)/i.test(categoryLabel(ws, ob.categoryId)) ? 'debt' : 'spend'; };
  const live = ws.occurrences.filter(o => o.status !== 'cancelled' && byId(ws.obligations, o.obligationId)?.status !== 'retired');
  const slotsOf = new Map(live.map(o => [o.id, planSlots(ws, o)]));
  const out = periods.map(p => {
    const income = ws.incomeOccurrences.filter(o => o.date >= p.start && o.date <= p.end && !byId(ws.incomeSources, o.sourceId)?.archived)
      .map(o => ({id: o.id, date: o.date, name: byId(ws.incomeSources, o.sourceId)?.name || 'Income', expectedMinor: o.expectedMinor, receivedMinor: o.journalId ? o.receivedMinor ?? o.expectedMinor : null}));
    const lines = [];
    for (const occ of live) for (const sl of slotsOf.get(occ.id)) {
      if (sl.date < p.start || sl.date > p.end) continue;
      const ob = byId(ws.obligations, occ.obligationId), spending = !!occ.periodStart, dueHere = !spending && occ.dueDate <= p.end;
      const before = sum(slotsOf.get(occ.id).filter(x => x.date < p.start).map(x => x.amountMinor));
      lines.push({occurrenceId: occ.id, obligationId: ob.id, name: spending ? (byId(ws.categories, ob.categoryId)?.name || ob.name) : ob.name, categoryId: ob.categoryId,
        type: spending ? 'spending' : dueHere ? 'bill' : 'saving', kind: kindOf(ob), dueDate: occ.dueDate, amountMinor: sl.amountMinor, billMinor: occ.amountMinor, savedBeforeMinor: before,
        paidMinor: settledAmount(occ), paid: settled(occ), spentMinor: spending ? spentAll[ob.categoryId] || 0 : null, recipientId: ob.recipientId || null, moved: !!occ.planDate, late: !spending && !!occ.planDate && occ.dueDate < sl.date, state: spending ? null : occurrenceState(ws, occ, on)});
    }
    lines.sort((a, b) => ({bill: 0, saving: 1, spending: 2})[a.type] - ({bill: 0, saving: 1, spending: 2})[b.type] || a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name));
    // Bills due in earlier periods and still unpaid are shown in the current period, without counting them again.
    const current = p.start <= on && on <= p.end;
    const start = recordsStart(ws), earlier = current ? live.filter(o => !o.periodStart && !settled(o) && o.amountMinor != null && o.dueDate >= start && slotsOf.get(o.id).every(x => x.date < p.start) && o.dueDate < p.start)
      .map(o => ({occurrenceId: o.id, obligationId: o.obligationId, name: byId(ws.obligations, o.obligationId)?.name, dueDate: o.dueDate, leftMinor: o.amountMinor - settledAmount(o), recipientId: byId(ws.obligations, o.obligationId)?.recipientId || null})) : [];
    const people = {}; for (const l of lines) if (l.type === 'bill' && l.recipientId) (people[l.recipientId] ||= []).push(l);
    const incomeMinor = sum(income.map(x => x.receivedMinor ?? x.expectedMinor ?? 0)), coversMinor = sum(lines.map(l => l.amountMinor));
    return {...p, current, income, incomeMinor, receivedMinor: sum(income.map(x => x.receivedMinor ?? 0)), lines, earlier, coversMinor, leftMinor: incomeMinor - coversMinor,
      billsMinor: sum(lines.filter(l => l.type === 'bill').map(l => l.amountMinor)), savingMinor: sum(lines.filter(l => l.type === 'saving').map(l => l.amountMinor)), spendingMinor: sum(lines.filter(l => l.type === 'spending').map(l => l.amountMinor)),
      people: Object.entries(people).map(([personId, list]) => ({personId, name: byId(ws.people, personId)?.name || 'Someone', lines: list, totalMinor: sum(list.map(l => l.amountMinor)), unpaidMinor: sum(list.filter(l => !l.paid).map(l => l.billMinor - l.paidMinor)), sent: list.every(l => l.paid)}))};
  });
  const tot = k => sum(out.map(p => p[k]));
  const unscheduled = ws.obligations.filter(ob => ob.status === 'active' && ob.kind !== 'card' && !currentVersion(ob).schedule?.freq).map(ob => ({obligationId: ob.id, name: ob.name, amountMinor: currentVersion(ob).amountMinor}));
  const cardsWaiting = ws.obligations.filter(ob => ob.status === 'active' && ob.kind === 'card' && !live.some(o => o.obligationId === ob.id && !settled(o) && o.dueDate <= addDays(last, 31))).map(ob => ({obligationId: ob.id, name: ob.name}));
  return {month, mode: planMode(ws), periods: out, unscheduled, cardsWaiting,
    totals: {incomeMinor: tot('incomeMinor'), receivedMinor: tot('receivedMinor'), coversMinor: tot('coversMinor'), billsMinor: tot('billsMinor'), savingMinor: tot('savingMinor'), spendingMinor: tot('spendingMinor'), leftMinor: tot('leftMinor')}};
}
// Money that the plan has already claimed from pay that has come in: for each unpaid bill, its shares up to today
// less what is paid; for spending money, its shares up to today less what is spent. Worked out, never stored.
export function setAsideNow(ws, {on = today(ws.settings.timeZone)} = {}) {
  let total = 0; const start = recordsStart(ws);
  for (const occ of ws.occurrences) {
    if (occ.status === 'cancelled' || occ.amountMinor == null || byId(ws.obligations, occ.obligationId)?.status === 'retired') continue;
    if (!occ.periodStart && occ.dueDate < start) continue; // before the records start: not counted as unpaid
    if (occ.periodStart && monthEnd(occ.periodStart) < on) continue; // last month's spending money is over
    const due = sum(planSlots(ws, occ).filter(x => x.date <= on).map(x => x.amountMinor));
    total += Math.max(0, due - settledAmount(occ));
  }
  return total;
}
// Push one bill (or its share) to the next pay period, or back to where the plan puts it by default (to = null).
export function moveToNextPeriod(ws, occurrenceId, {on = today(ws.settings.timeZone)} = {}) {
  const occ = byId(ws.occurrences, occurrenceId); req(occ && occ.status !== 'cancelled', 'Not found.'); req(!settled(occ), 'This is already paid.');
  const at = planSlots(ws, occ).map(x => x.date).sort().at(-1) || on;
  let next;
  if (planMode(ws) === 'month') next = addMonthsClamped(monthStart(at), 1, 1);
  else { const days = paydays(ws, addDays(at, 100)); next = days.find(d => d > at); req(next, 'No later payday is known yet.'); }
  occ.planDate = next; audit(ws, 'plan.move', occurrenceId, next); return next;
}
export function resetPlanDate(ws, occurrenceId) { const occ = byId(ws.occurrences, occurrenceId); req(occ, 'Not found.'); delete occ.planDate; audit(ws, 'plan.move', occurrenceId, 'default'); }
// Send someone the money for several bills at once (one transfer): each bill is paid in full from one account.
export function payTogether(ws, occurrenceIds, {date, accountId}) {
  req(occurrenceIds.length, 'Nothing to send.'); let total = 0;
  for (const id of occurrenceIds) { const occ = byId(ws.occurrences, id); if (!occ || settled(occ) || occ.amountMinor == null) continue; const left = occ.amountMinor - settledAmount(occ); payOccurrence(ws, id, {date, accountId, amountMinor: left}); total += left; }
  return total;
}

// The monthly plan, laid out the way Quicken Simplifi and Monarch do it, on cash-flow lines:
//   Income − Bills − Non-monthly set-asides − Flexible spending = Left this month.
// Bills are due this month and paid as such. Non-monthly bills (quarterly, yearly, every few months, set dates) count as
// their monthly set-aside, so a quarterly premium does not land on one month. Flexible amounts cover spending that is
// not a bill. Actuals follow the same lines: a bill payment counts against its bill, other spending against its
// category's flexible amount (or as "other spending"). Loan and card payments move money to a liability: they are cash
// out in the plan but not expenses (only loan interest is, recorded as such when the payment is split).
export const NON_MONTHLY = new Set(['quarterly', 'annual', 'dates']);
export const isNonMonthly = v => NON_MONTHLY.has(v.schedule?.freq) || (v.schedule?.freq === 'months' && (v.schedule.interval || 1) > 1);
export function monthPlan(ws, month) {
  const from = month + '-01', to = monthEnd(from);
  ensureIncome(ws, to); ensureOccurrences(ws, to);
  const inc = ws.incomeOccurrences.filter(o => o.date >= from && o.date <= to && !byId(ws.incomeSources, o.sourceId)?.archived);
  const income = {expectedMinor: sum(inc.map(o => o.expectedMinor ?? 0)), receivedMinor: sum(inc.filter(o => o.journalId).map(o => o.receivedMinor ?? o.expectedMinor ?? 0)),
    items: inc.map(o => ({id: o.id, date: o.date, name: byId(ws.incomeSources, o.sourceId)?.name || 'Income', expectedMinor: o.expectedMinor, received: !!o.journalId}))};
  // Debt payments: paid into a loan or card account, or (until that account is set up) filed under a debt category.
  const kindOf = ob => { const to2 = ob.payToAccountId && byId(ws.accounts, ob.payToAccountId); return ob.kind === 'card' ? 'card' : to2 ? (isLiability(to2) ? 'debt' : 'saving') : /\b(debt|loan)/i.test(categoryLabel(ws, ob.categoryId)) ? 'debt' : 'spend'; };
  const bills = [], nonMonthly = [];
  for (const occ of ws.occurrences) {
    if (occ.periodStart || occ.status === 'cancelled' || occ.dueDate < from || occ.dueDate > to) continue;
    const ob = byId(ws.obligations, occ.obligationId); if (!ob || ob.status === 'retired') continue;
    const v = versionFor(ob, occ.nominal); if (ob.kind !== 'card' && isNonMonthly(v)) continue;
    bills.push({occurrenceId: occ.id, obligationId: ob.id, name: ob.name, categoryId: ob.categoryId, dueDate: occ.dueDate, plannedMinor: occ.amountMinor, paidMinor: settledAmount(occ), state: occurrenceState(ws, occ), kind: kindOf(ob)});
  }
  for (const ob of ws.obligations) {
    if (ob.status !== 'active' || ob.kind === 'card') continue;
    const v = currentVersion(ob); if (!isNonMonthly(v) || v.amountMinor == null) continue;
    const done = new Set(ws.occurrences.filter(x => x.obligationId === ob.id && (settled(x) || x.status === 'cancelled')).map(x => x.nominal));
    const next = scheduleDates(v.schedule, v.from > from ? v.from : from, v.endDate || addDays(from, 800), ws.settings.holidays).find(d => !done.has(d.nominal));
    const dueHere = ws.occurrences.filter(x => x.obligationId === ob.id && x.status !== 'cancelled' && x.dueDate >= from && x.dueDate <= to);
    nonMonthly.push({obligationId: ob.id, name: ob.name, categoryId: ob.categoryId, monthlyMinor: monthlyEquivalent(v) ?? 0, amountMinor: v.amountMinor, nextDue: next?.due || null,
      dueThisMonth: dueHere.map(x => ({occurrenceId: x.id, dueDate: x.dueDate, plannedMinor: x.amountMinor, paidMinor: settledAmount(x)})), kind: kindOf(ob)});
  }
  // Listed so nothing is forgotten, without amounts in the totals: bills whose schedule is not known yet, and cards
  // whose payment this month waits for a statement.
  const unscheduled = ws.obligations.filter(ob => ob.status === 'active' && ob.kind !== 'card' && !currentVersion(ob).schedule?.freq).map(ob => ({obligationId: ob.id, name: ob.name, amountMinor: currentVersion(ob).amountMinor}));
  const cardsWaiting = ws.obligations.filter(ob => ob.status === 'active' && ob.kind === 'card' && !bills.some(b => b.obligationId === ob.id)).map(ob => ({obligationId: ob.id, name: ob.name, accountId: ob.linkedAccountId}));
  // FundIt's records may start part-way through the month: bills due before that are not in it.
  const starts = ws.obligations.filter(ob => ob.kind !== 'card' && ob.versions?.length && ob.versions[0].schedule?.freq && ob.versions[0].schedule.freq !== 'budget').map(ob => ob.versions[0].from).sort()[0] || null;
  const recordsStart = starts && starts > from && starts <= to ? starts : null;
  const spent = flexibleSpending(ws, {from, to}), flexible = [];
  for (const occ of ws.occurrences) {
    if (!occ.periodStart || occ.periodStart !== from || occ.status === 'cancelled') continue;
    const ob = byId(ws.obligations, occ.obligationId); if (!ob || ob.status === 'retired') continue;
    const amount = occ.budgetMinor ?? occ.amountMinor ?? 0; if (!amount) continue;
    flexible.push({obligationId: ob.id, categoryId: ob.categoryId, name: byId(ws.categories, ob.categoryId)?.name || ob.name, plannedMinor: amount, spentMinor: spent[ob.categoryId] || 0});
  }
  const flexCats = new Set(flexible.map(f => f.categoryId));
  const other = Object.entries(spent).filter(([c, v]) => v && !flexCats.has(c)).map(([categoryId, spentMinor]) => ({categoryId, name: byId(ws.categories, categoryId)?.name || 'Other', spentMinor})).sort((a, b) => b.spentMinor - a.spentMinor);
  const billsPlanned = sum(bills.map(b => b.plannedMinor ?? 0)), nonMonthlyPlanned = sum(nonMonthly.map(n => n.monthlyMinor)), flexiblePlanned = sum(flexible.map(f => f.plannedMinor));
  return {month, income, bills, nonMonthly, flexible, other, unscheduled, cardsWaiting, recordsStart,
    totals: {incomeMinor: income.expectedMinor, billsMinor: billsPlanned, nonMonthlyMinor: nonMonthlyPlanned, flexibleMinor: flexiblePlanned, leftMinor: income.expectedMinor - billsPlanned - nonMonthlyPlanned - flexiblePlanned,
      debtMinor: sum(bills.filter(b => b.kind === 'debt' || b.kind === 'card').map(b => b.plannedMinor ?? 0)) + sum(nonMonthly.filter(n => n.kind === 'debt').map(n => n.monthlyMinor)),
      savingMinor: sum(bills.filter(b => b.kind === 'saving').map(b => b.plannedMinor ?? 0)) + sum(nonMonthly.filter(n => n.kind === 'saving').map(n => n.monthlyMinor)),
      billsPaidMinor: sum(bills.map(b => b.paidMinor)), flexibleSpentMinor: sum(flexible.map(f => f.spentMinor)), otherSpentMinor: sum(other.map(o => o.spentMinor)), unknown: bills.filter(b => b.plannedMinor == null).map(b => b.name)}};
}
// What each coming payday has to cover (bills and budgets set aside from it, by group) next to the pay expected that day.
// A bill not split over paydays is covered by the last payday on or before its due date.
export function paydayLoads(ws, {from = today(ws.settings.timeZone), count = 6} = {}) {
  const horizon = addDays(from, 40 * (count + 1));
  ensureIncome(ws, horizon); ensureOccurrences(ws, horizon);
  const days = [...new Set(ws.incomeOccurrences.filter(o => o.date >= from && o.date <= horizon).map(o => o.date))].sort().slice(0, count + 1);
  if (days.length < 2) return [];
  const shown = days.slice(0, -1), end = days.at(-1), out = shown.map(date => ({date, payMinor: 0, need: 0, want: 0, save: 0, none: 0}));
  for (const o of ws.incomeOccurrences) { const r = out.find(x => x.date === o.date); if (r) r.payMinor += o.journalId ? (o.receivedMinor ?? o.expectedMinor ?? 0) : (o.expectedMinor ?? 0); }
  const owner = d => { let k = -1; for (let i = 0; i < shown.length; i++) if (shown[i] <= d) k = i; return k; };
  for (const occ of ws.occurrences) {
    if (occ.status === 'cancelled' || occ.amountMinor == null || occ.dueDate < from || occ.dueDate >= end) continue;
    const ob = byId(ws.obligations, occ.obligationId); if (!ob || ob.kind === 'card' || ob.status === 'retired') continue;
    const g = categoryGroup(ws, ob.categoryId) || 'none';
    for (const sl of fundingSlots(ws, occ)) { const k = owner(sl.date ?? occ.dueDate); if (k >= 0 && (!sl.date || shown.includes(sl.date))) out[k][g] += sl.amountMinor; }
  }
  return out.map(r => ({...r, totalMinor: r.need + r.want + r.save + r.none}));
}
export function setCategoryBudget(ws, {categoryId, amountMinor, month, funding, fundingAccountId}) {
  const cat = byId(ws.categories, categoryId); req(cat && cat.kind === 'expense', 'Choose a spending category.');
  const from = month + '-01', existing = categoryBudget(ws, categoryId);
  if (!amountMinor) {
    // No budget from this month on: earlier months keep theirs; this month's is cancelled unless spending already used it.
    if (existing) { reviseObligation(ws, existing.id, {from, endDate: addDays(from, -1)});
      for (const o of ws.occurrences) if (o.obligationId === existing.id && o.periodStart >= from) o.status = 'cancelled'; }
    return null;
  }
  req(isInt(amountMinor) && amountMinor > 0, 'Enter a budget above zero.');
  funding = funding || (existing ? undefined : {mode: 'split', parts: MONTH_PAYDAYS}); // a little from every payday in the month
  if (!existing) return addObligation(ws, {name: cat.name + ' budget', categoryId, amountMinor, schedule: {freq: 'budget', anchor: from}, from, priority: 'normal', kind: 'bill', funding, fundingAccountId: fundingAccountId || null});
  if (fundingAccountId !== undefined) existing.fundingAccountId = fundingAccountId || null;
  reviseObligation(ws, existing.id, {amountMinor, amountType: 'fixed', from, schedule: {...currentVersion(existing).schedule}, ...(funding ? {funding} : {})});
  // An unfunded occurrence for this month follows the new amount right away.
  for (const occ of ws.occurrences) if (occ.obligationId === existing.id && occ.periodStart >= from && occ.status !== 'cancelled') occ.budgetMinor = amountMinor;
  refreshBudgetTopUps(ws);
  return existing;
}
export function versionFor(o, date) { return [...o.versions].reverse().find(v => v.from <= date) || o.versions[0]; }
// Budget against actual for one month: every spending category with a budget or with spending.
export function budgetVsActual(ws, month) {
  const from = month + '-01', to = monthEnd(from), spent = flexibleSpending(ws, {from, to}), rows = [];
  for (const c of ws.categories.filter(c => c.kind === 'expense')) {
    const ob = ws.obligations.find(o => o.categoryId === c.id && o.versions.some(v => v.schedule?.freq === 'budget') && o.status !== 'suspended' && versionFor(o, to).schedule?.freq === 'budget' && versionFor(o, to).from <= to && (!versionFor(o, to).endDate || versionFor(o, to).endDate >= from));
    const occB = ob && ws.occurrences.find(x => x.obligationId === ob.id && x.periodStart === from && x.status !== 'cancelled');
    const budget = ob ? (occB ? occB.budgetMinor ?? occB.amountMinor : versionFor(ob, to).amountMinor) : null;
    const billsMinor = budgetBills(ws, c.id, from, to);
    const s = spent[c.id] || 0;
    if (budget == null && !s) continue;
    rows.push({categoryId: c.id, name: c.name, budgetMinor: budget, billsMinor, extraMinor: budget == null ? null : Math.max(0, budget - billsMinor), spentMinor: s, leftMinor: budget == null ? null : budget - s, state: budget == null ? 'no budget' : s > budget ? 'over' : s >= budget * 0.9 ? 'near' : 'within'});
  }
  rows.sort((a, b) => (b.budgetMinor ?? -1) - (a.budgetMinor ?? -1) || b.spentMinor - a.spentMinor);
  const budgeted = rows.filter(r => r.budgetMinor != null);
  return {month, rows, budgetMinor: sum(budgeted.map(r => r.budgetMinor)), spentInBudgetsMinor: sum(budgeted.map(r => r.spentMinor)), unbudgetedMinor: sum(rows.filter(r => r.budgetMinor == null).map(r => r.spentMinor)), totalSpentMinor: sum(rows.map(r => r.spentMinor))};
}
// Bills due in a month: what was due against what was paid.
export function billsVsPaid(ws, month) {
  const from = month + '-01', to = monthEnd(from);
  const list = ws.occurrences.filter(o => !o.periodStart && o.status !== 'cancelled' && o.dueDate >= from && o.dueDate <= to && o.amountMinor != null);
  return {dueMinor: sum(list.map(o => o.amountMinor)), paidMinor: sum(list.map(o => Math.min(o.amountMinor, settledAmount(o)))), count: list.length, paidCount: list.filter(o => settledAmount(o) >= o.amountMinor).length};
}

// ---------- loan schedules ----------
// Projects a loan from today's balance with the rate and monthly payment you entered (reducing balance).
// An estimate: lenders may charge differently (add-on or flat rates, fees).
export function loanInterestFor(ws, loanId, {asOf} = {}) {
  const a = account(ws, loanId); if (a.type !== 'loan' || a.ratePct == null) return null;
  return Math.round(balance(ws, loanId, {asOf}) * a.ratePct / 1200);
}
export function loanSchedule(ws, loanId, {from, months = 600} = {}) {
  const a = account(ws, loanId); req(a.type === 'loan', 'Choose a loan account.');
  if (!from) { const t = today(ws.settings.timeZone); from = a.openingDate > t ? a.openingDate : t; } // a loan entered ahead of its start
  if (a.ratePct == null || !a.paymentMinor) return {ready: false, message: 'Add the interest rate and the usual monthly payment (Edit) to see when it is paid off.'};
  const bill = ws.obligations.find(o => o.payToAccountId === a.id && o.status === 'active' && currentVersion(o).schedule?.anchor);
  const next = bill && scheduleDates(currentVersion(bill).schedule, from, addDays(from, 400), ws.settings.holidays)[0]?.due;
  const first = next || addMonthsClamped(from, 1);
  let bal = balance(ws, loanId, {asOf: from}), interestTotal = 0; const rows = [];
  if (bal <= 0) return {ready: true, rows, payoffDate: null, totalInterestMinor: 0, paidOff: true, estimate: true};
  for (let n = 1; n <= months && bal > 0; n++) {
    const interest = Math.round(bal * a.ratePct / 1200), pay = Math.min(a.paymentMinor, bal + interest);
    if (pay <= interest) return {ready: true, rows, never: true, message: `A payment of ${formatMoney(a.paymentMinor, a.currency)} does not cover the monthly interest (${formatMoney(interest, a.currency)}), so the balance never falls.`, estimate: true};
    bal -= pay - interest; interestTotal += interest;
    rows.push({n, date: addMonthsClamped(first, n - 1), paymentMinor: pay, interestMinor: interest, principalMinor: pay - interest, balanceMinor: bal});
  }
  return {ready: true, rows, payoffDate: rows.at(-1)?.date || null, totalInterestMinor: interestTotal, months: rows.length, estimate: true};
}
// Paying a loan from a plan or from Bills: when the loan has a rate, the interest part is shown as an expense
// and only the rest reduces the balance.
function payInto(ws, {date, fromId, toId, amountMinor, memo}) {
  const to = account(ws, toId);
  if (to.type === 'loan' && to.ratePct != null) {
    const interest = Math.min(amountMinor, loanInterestFor(ws, toId, {asOf: date}) || 0);
    return recordLoanPayment(ws, {date, fromId, loanId: toId, principalMinor: amountMinor - interest, interestMinor: interest, memo});
  }
  return recordTransfer(ws, {date, fromId, toId, amountMinor, memo});
}

// ---------- depreciation ----------
// Straight-line from the value when you added the asset to its value at the end of its life.
// FundIt only suggests the figure; the value changes when you accept it.
export function depreciatedValue(ws, assetId, on = today(ws.settings.timeZone)) {
  const a = account(ws, assetId); if (a.type !== 'asset' || !a.depreciation) return null;
  const start = openingOf(ws, assetId), life = a.depreciation.lifeYears * 12;
  const d0 = D(start.date), d1 = D(on), months = Math.max(0, (d1.getUTCFullYear() - d0.getUTCFullYear()) * 12 + d1.getUTCMonth() - d0.getUTCMonth() - (d1.getUTCDate() < d0.getUTCDate() ? 1 : 0));
  const res = Math.min(a.depreciation.residualMinor, start.amountMinor);
  return Math.max(res, Math.round(start.amountMinor - (start.amountMinor - res) * Math.min(1, months / life)));
}
export function depreciationSuggestion(ws, assetId, on = today(ws.settings.timeZone)) {
  const v = depreciatedValue(ws, assetId, on); if (v == null) return null;
  const now = balance(ws, assetId, {asOf: on});
  return v < now - 10 ** minorDigits(account(ws, assetId).currency) ? {suggestedMinor: v, currentMinor: now} : null;
}

// ---------- property, vehicles and other assets ----------
// An asset's value is your own estimate. Changing it is a revaluation: it moves net worth but is never income or spending.
// Buying with cash is a transfer into the asset; a mortgage or car loan is a separate loan account linked to it.
export function revalueAsset(ws, {accountId, valueMinor, date, memo}) {
  const a = account(ws, accountId); req(a.type === 'asset', 'Only property, vehicles and other assets are revalued.');
  req(isInt(valueMinor) && valueMinor >= 0, 'Enter the estimated value.');
  const diff = valueMinor - balance(ws, accountId, {asOf: date});
  if (!diff) return null;
  return postJournal(ws, {date, type: 'revaluation', memo: memo || (diff > 0 ? 'Value went up' : 'Value went down'), currency: a.currency, accountId,
    postings: diff > 0 ? [{l: 'acct:' + accountId, d: diff}, {l: 'equity:revaluation', c: diff}] : [{l: 'equity:revaluation', d: -diff}, {l: 'acct:' + accountId, c: -diff}]});
}
export function assetEquity(ws, accountId, {asOf} = {}) {
  const a = account(ws, accountId), value = balance(ws, accountId, {asOf}), loan = a.linkedLoanId && byId(ws.accounts, a.linkedLoanId) ? balance(ws, a.linkedLoanId, {asOf}) : 0;
  return {valueMinor: value, loanMinor: loan, equityMinor: value - loan};
}

// ---------- documents and key terms ----------
// Documents stay in KeepIt; FundIt keeps only a link ({scope, itemId, kind, title}) on the account or commitment.
// Key facts (rate, insurer, policy…) and key dates (maturity, renewal…) are typed in, so they work without opening a file.
const holder = (ws, entityType, entityId) => { const list = entityType === 'account' ? ws.accounts : entityType === 'obligation' ? ws.obligations : null; req(list, 'Unknown record.'); const x = byId(list, entityId); req(x, 'Record not found.'); return x; };
export function linkDocument(ws, {entityType, entityId, ref, label = ''}) {
  const x = holder(ws, entityType, entityId);
  req(ref && typeof ref.itemId === 'string' && typeof ref.scope === 'string', 'Choose a KeepIt document.');
  x.documents ||= [];
  if (x.documents.some(d => d.ref.itemId === ref.itemId && d.ref.scope === ref.scope)) return null;
  const d = {id: uid(), ref: {scope: ref.scope, itemId: ref.itemId, kind: ref.kind === 'note' ? 'note' : 'file', title: String(ref.title || 'Document').slice(0, 256)}, label: String(label).slice(0, 80), addedAt: new Date().toISOString()};
  x.documents.push(d); audit(ws, 'document.link', entityId, d.ref.title); return d;
}
export function unlinkDocument(ws, {entityType, entityId, documentId}) {
  const x = holder(ws, entityType, entityId); x.documents = (x.documents || []).filter(d => d.id !== documentId); audit(ws, 'document.unlink', entityId);
}
export function setKeyTerms(ws, {entityType, entityId, facts = [], dates = []}) {
  const x = holder(ws, entityType, entityId);
  const cleanFacts = facts.map(f => ({label: String(f.label || '').trim().slice(0, 60), value: String(f.value || '').trim().slice(0, 200)})).filter(f => f.label && f.value);
  for (const f of cleanFacts) req(!/\d{12,}/.test(f.value.replace(/[\s-]/g, '')), `Keep only the last few digits in “${f.label}”. FundIt does not need full account or card numbers.`);
  const cleanDates = dates.map(d => ({label: String(d.label || '').trim().slice(0, 60), date: d.date})).filter(d => d.label && d.date);
  for (const d of cleanDates) D(d.date);
  x.terms = {facts: cleanFacts, dates: cleanDates}; audit(ws, 'terms.set', entityId);
  return x.terms;
}
// Every key date between two days, with what it belongs to.
export function keyDates(ws, {from, to}) {
  const out = [];
  for (const [type, list] of [['account', ws.accounts], ['obligation', ws.obligations]]) for (const x of list) {
    if (x.archived || x.status === 'retired') continue;
    for (const d of x.terms?.dates || []) if (d.date >= from && d.date <= to) out.push({entityType: type, entityId: x.id, name: x.name, label: d.label, date: d.date});
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// ---------- dashboard figures ----------
// What you own (cash, bank, e-wallets, time deposits, money owed to you) minus what you owe (cards, loans,
// money others paid for you). Money you hold for someone else is not yours and is left out.
export function netWorth(ws, {asOf = today(ws.settings.timeZone)} = {}) {
  const base = ws.settings.currency, conv = (a, v) => { if (a.currency === base) return v; const r = rateFor(ws, a.currency); return r ? Math.round(v * Number(r.rate) * 10 ** (minorDigits(base) - minorDigits(a.currency))) : null; };
  let own = 0, owe = 0, assets = 0; const incomplete = new Set();
  for (const a of ws.accounts) { if (a.type === 'custody' || (a.openingDate > asOf)) continue;
    if (a.balanceUnknown) { incomplete.add(a.name); continue; }
    const v = conv(a, balance(ws, a.id, {asOf})); if (v == null) { incomplete.add(a.currency); continue; }
    if (isLiability(a)) owe += v; else { own += v; if (a.type === 'asset') assets += v; } }
  for (const p of ws.people) owe += Math.max(0, -ledgerBalance(ws, 'pay:' + p.id, {asOf}));
  return {ownMinor: own, assetsMinor: assets, oweMinor: owe, netMinor: own - owe, incomplete: [...incomplete]};
}
const monthsBack = (month, n) => Array.from({length: n}, (_, i) => monthKey(addMonthsClamped(month + '-01', i - n + 1, 1)));
export function netWorthSeries(ws, {months = 12, on = today(ws.settings.timeZone)} = {}) {
  const first = ws.accounts.map(a => a.openingDate).sort()[0];
  return monthsBack(monthKey(on), months).map(m => { const end = m === monthKey(on) ? on : monthEnd(m + '-01'); return {month: m, date: end, ...(first && first <= end ? netWorth(ws, {asOf: end}) : {netMinor: null})}; }).filter(p => p.netMinor != null);
}
export function monthlyFlows(ws, {months = 6, on = today(ws.settings.timeZone)} = {}) {
  return monthsBack(monthKey(on), months).map(m => { const from = m + '-01', to = monthEnd(from); return {month: m, incomeMinor: incomeTotal(ws, {from, to}), spendingMinor: expenseTotal(ws, {from, to})}; });
}

// ---------- home summary ----------
export function overview(ws, {on = today(ws.settings.timeZone), horizon = 30} = {}) {
  const until = addDays(on, horizon);
  ensureOccurrences(ws, until); ensureIncome(ws, until);
  const cash = liquidCash(ws, {asOf: on}), reserved = setAsideNow(ws, {on});
  const upcoming = ws.occurrences.filter(o => o.status !== 'cancelled' && !o.periodStart && o.dueDate <= until && (o.amountMinor == null || settledAmount(o) < o.amountMinor))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map(o => ({...o, name: byId(ws.obligations, o.obligationId)?.name, state: occurrenceState(ws, o, on), leftMinor: o.amountMinor == null ? null : o.amountMinor - settledAmount(o)}))
    .filter(o => byId(ws.obligations, o.obligationId)?.status !== 'retired');
  const nextIncome = ws.incomeOccurrences.filter(o => !o.journalId && o.date >= on).sort((a, b) => a.date.localeCompare(b.date))[0] || null;
  const stale = ws.accounts.filter(a => !a.archived && (!a.reconciledAt || daysBetween(a.reconciledAt, on) > 31));
  const owed = ws.accounts.filter(a => isLiability(a) && !a.archived).map(a => ({account: a, owedMinor: balance(ws, a.id)}));
  return {on, cashMinor: cash.amountMinor, incomplete: cash.incomplete, reservedMinor: reserved, freeMinor: cash.amountMinor - reserved, upcoming, overdue: upcoming.filter(o => o.state.startsWith('overdue')),
    nextIncome: nextIncome && {...nextIncome, name: byId(ws.incomeSources, nextIncome.sourceId)?.name}, stale, owed, hasAccounts: ws.accounts.some(a => !a.archived), unresolved: unresolvedObligations(ws, until), maturity: maturityReviews(ws, on)};
}
export function markReconciled(ws, accountId, {statementMinor, date}) {
  const a = account(ws, accountId), b = balance(ws, accountId, {asOf: date});
  if (statementMinor !== b) return {ok: false, differenceMinor: statementMinor - b};
  a.reconciledAt = date; audit(ws, 'account.reconcile', accountId); return {ok: true, differenceMinor: 0};
}
// Bills for LiveIt's calendar: names, dates and states only, never balances.
export function calendarItems(ws, {from, to}) {
  ensureOccurrences(ws, to);
  return [...ws.occurrences.filter(o => !o.periodStart && o.status !== 'cancelled' && o.dueDate >= from && o.dueDate <= to).map(o => ({id: o.id, date: o.dueDate, title: byId(ws.obligations, o.obligationId)?.name || 'Bill', state: occurrenceState(ws, o)})),
    ...keyDates(ws, {from, to}).map(k => ({id: 'date:' + k.entityId + ':' + k.date + ':' + k.label, date: k.date, title: `${k.label}: ${k.name}`, state: 'reminder'}))];
}
