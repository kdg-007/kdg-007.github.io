// FundIt financial-profile import (format "fundit-import", version 1).
// Input: {sheets: {SheetName: [ {header: value, ...}, ... ]}} — already read from a workbook.
// Every row is checked first; nothing is added until apply is true. Re-importing the same
// workbook adds nothing: each record keeps its workbook ID (externalId). Unknown values stay
// unknown — no due dates, balances or amounts are invented. Values are only ever used as data.
import * as F from './engine.mjs?v=13';

export const FORMAT = 'fundit-import', VERSION = 1;
export const SHEETS = {
  Manifest: ['field', 'value', 'notes'],
  Categories: ['category', 'main_category', 'group', 'notes'],
  Accounts: ['account_id', 'name', 'type', 'kind', 'purpose', 'currency', 'opening_balance', 'opening_date', 'institution', 'last4', 'credit_limit', 'rate_pct', 'monthly_payment', 'life_years', 'end_value', 'include', 'notes'],
  People: ['person_id', 'name', 'include', 'notes'],
  Income: ['income_id', 'name', 'account_id', 'expected_net', 'frequency', 'day', 'second_day', 'first_date', 'weekend', 'include', 'notes'],
  Bills: ['bill_id', 'name', 'payee', 'category', 'amount_type', 'amount', 'frequency', 'every', 'first_due_date', 'due_day', 'second_due_day', 'due_dates', 'weekend', 'priority', 'pay_in_full',
    'paid_from', 'paid_into', 'for_person', 'send_to', 'funding', 'funding_parts', 'funding_shares', 'ends_on', 'include', 'notes'],
  Budgets: ['budget_id', 'category', 'amount', 'from_month', 'paid_from', 'funding', 'funding_parts', 'include', 'notes'],
};
const CODES = {
  type: ['cash', 'bank', 'wallet', 'credit', 'loan', 'receivable', 'asset', 'custody'],
  frequency: ['monthly', 'semimonthly', 'weekly', 'fortnightly', 'quarterly', 'annual', 'months', 'days', 'dates', 'once', 'unknown', 'irregular'],
  weekend: ['none', 'previous', 'next'], amount_type: ['fixed', 'estimated', 'variable', 'unknown'], priority: ['essential', 'normal', 'optional'],
};
export const DATE_COLUMNS = ['opening_date', 'first_date', 'first_due_date', 'ends_on', 'as_of'];

const blank = v => v == null || String(v).trim() === '';
const str = v => blank(v) ? '' : String(v).trim();
const code = v => str(v).toLowerCase().replace(/[\s_]+/g, '-');
const flag = (v, dflt) => blank(v) ? dflt : /^(1|true|yes|y)$/i.test(str(v));

export function normaliseHeader(h) { return str(h).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''); }

export function analyseProfile(ws, input, {apply = false} = {}) {
  const sheets = Object.fromEntries(Object.entries(input.sheets || {}).map(([k, v]) => [k.trim().toLowerCase(), v]));
  const get = name => sheets[name.toLowerCase()] || [];
  const out = {rows: [], errors: [], warnings: [], counts: {}, manifest: {}};
  const row = (sheet, id, name, action, notes = []) => { out.rows.push({sheet, id, name, action, notes}); (out.counts[sheet] ||= {create: 0, existing: 0, skip: 0, error: 0})[action]++; };

  // Manifest
  for (const r of get('Manifest')) if (!blank(r.field)) out.manifest[str(r.field).toLowerCase()] = r.value;
  if (!Object.keys(out.manifest).length) out.errors.push('The workbook has no Manifest sheet, so it may not be a FundIt import workbook.');
  else {
    if (str(out.manifest.format).toLowerCase() !== FORMAT) out.errors.push(`Manifest "format" should be ${FORMAT}.`);
    if (Number(out.manifest.version) !== VERSION) out.errors.push(`This FundIt reads import format version ${VERSION}; the workbook says ${str(out.manifest.version) || 'nothing'}.`);
  }
  const currency = (str(out.manifest.currency) || ws.settings.currency).toUpperCase();
  if (currency !== ws.settings.currency) out.errors.push(`The workbook is in ${currency}; this FundIt workspace uses ${ws.settings.currency}.`);
  const asOf = dateOf(out.manifest.as_of) || F.today(ws.settings.timeZone);
  if (out.errors.length) return out;

  const money = (v, label, problems, {required = false} = {}) => {
    if (blank(v)) { if (required) problems.push(label + ' is missing.'); return null; }
    try { const n = typeof v === 'number' ? Math.round(v * 10 ** F.minorDigits(currency)) : F.parseMoney(String(v), currency); if (!Number.isInteger(n) || n < 0) throw 0; return n; }
    catch { problems.push(`${label} "${str(v)}" is not an amount.`); return null; }
  };
  const date = (v, label, problems) => { if (blank(v)) return null; const d = dateOf(v); if (!d) problems.push(`${label} "${str(v)}" is not a date (use YYYY-MM-DD).`); return d; };
  const oneOf = (v, list, label, problems, dflt) => { if (blank(v)) return dflt; const c = code(v); if (!list.includes(c)) { problems.push(`${label} "${str(v)}" should be one of: ${list.join(', ')}.`); return dflt; } return c; };
  const day = (v, label, problems) => { if (blank(v)) return undefined; const s = str(v).toLowerCase(); if (s === 'last') return 'last'; const n = Number(s); if (Number.isInteger(n) && n >= 1 && n <= 31) return n; problems.push(`${label} "${str(v)}" should be 1 to 31 or "last".`); return undefined; };
  const seen = {};
  const idOf = (sheet, r, key) => {
    const id = str(r[key]), problems = [];
    if (!id) problems.push(`${key} is missing.`);
    else if ((seen[sheet] ||= new Set()).has(id)) problems.push(`${id} appears twice in ${sheet}.`);
    else seen[sheet].add(id);
    return {id, problems};
  };
  const find = (list, id) => list.find(x => x.externalId === id);
  const plan = {people: {}, accounts: {}};

  // Categories: main categories first, so subcategories can sit inside them.
  const catRows = get('Categories').filter(r => !Object.values(r).every(blank));
  for (const r of [...catRows.filter(r => blank(r.main_category)), ...catRows.filter(r => !blank(r.main_category))]) {
    const name = str(r.category), problems = [], notes = [];
    if (!name) problems.push('category is missing.');
    const group = blank(r.group) ? undefined : ({needs: 'need', need: 'need', wants: 'want', want: 'want', savings: 'save', save: 'save', 'savings-and-debt': 'save'})[code(r.group)];
    if (!blank(r.group) && !group) problems.push(`group "${str(r.group)}" should be need, want or save.`);
    const mainName = str(r.main_category);
    let main = mainName ? ws.categories.find(c => c.kind === 'expense' && !c.parentId && c.name.toLowerCase() === mainName.toLowerCase()) : null;
    if (mainName && !main && !catRows.some(x => blank(x.main_category) && str(x.category).toLowerCase() === mainName.toLowerCase())) { notes.push(`New main category "${mainName}".`); }
    if (problems.length) { row('Categories', name, name, 'error', problems); continue; }
    const have = ws.categories.find(c => c.kind === 'expense' && c.name.toLowerCase() === name.toLowerCase() && ((c.parentId && byIdCat(ws, c.parentId)?.name.toLowerCase()) || '') === mainName.toLowerCase());
    if (have) {
      // A group you never chose yourself is filled in; one you chose is left alone.
      const set = group && have.group === undefined && F.categoryGroup(ws, have.id) !== group;
      if (set && apply) F.updateCategory(ws, have.id, {group});
      row('Categories', name, mainName ? mainName + ' › ' + name : name, 'existing', set ? [`Group set to ${F.CATEGORY_GROUPS[group]}.`] : group && F.categoryGroup(ws, have.id) !== group ? ['Already in FundIt with a different group you chose; not changed.'] : []);
      continue;
    }
    if (apply) { if (mainName && !main) main = F.addCategory(ws, {name: mainName}); F.addCategory(ws, {name, parentId: main?.id || null, ...(group ? {group} : {})}); }
    row('Categories', name, mainName ? mainName + ' › ' + name : name, 'create', notes);
  }

  // People
  for (const r of get('People')) {
    if (Object.values(r).every(blank)) continue;
    const {id, problems} = idOf('People', r, 'person_id'), name = str(r.name);
    if (!name) problems.push('name is missing.');
    if (problems.length) { row('People', id, name, 'error', problems); continue; }
    if (!flag(r.include, true)) { plan.people[id] = 'excluded'; row('People', id, name, 'skip', ['Not included (include = 0).']); continue; }
    const have = find(ws.people, id);
    if (have) { plan.people[id] = have.id; row('People', id, name, 'existing', have.name !== name ? [`Already in FundIt as "${have.name}"; not changed.`] : []); continue; }
    plan.people[id] = apply ? Object.assign(F.addPerson(ws, {name}), {externalId: id}).id : 'new';
    row('People', id, name, 'create');
  }
  // Accounts
  for (const r of get('Accounts')) {
    if (Object.values(r).every(blank)) continue;
    const {id, problems} = idOf('Accounts', r, 'account_id'), name = str(r.name), notes = [];
    if (!name) problems.push('name is missing.');
    const type = oneOf(r.type, CODES.type, 'type', problems, null); if (blank(r.type)) problems.push('type is missing.');
    const kind = blank(r.kind) ? null : code(r.kind);
    if (type === 'bank' && kind && !F.BANK_KINDS[kind]) problems.push(`kind "${str(r.kind)}" should be one of: ${Object.keys(F.BANK_KINDS).join(', ')}.`);
    if (type === 'asset' && kind && !F.ASSET_KINDS[kind]) problems.push(`kind "${str(r.kind)}" should be one of: ${Object.keys(F.ASSET_KINDS).join(', ')}.`);
    const opening = money(r.opening_balance, 'opening_balance', problems), limit = money(r.credit_limit, 'credit_limit', problems);
    const payment = money(r.monthly_payment, 'monthly_payment', problems), endValue = money(r.end_value, 'end_value', problems);
    const rate = blank(r.rate_pct) ? null : Number(str(r.rate_pct).replace('%', '')); if (rate != null && !(rate >= 0 && rate < 100)) problems.push(`rate_pct "${str(r.rate_pct)}" should be a yearly percentage such as 12.5.`);
    const life = blank(r.life_years) ? null : Number(r.life_years); if (life != null && !(life > 0 && life <= 100)) problems.push(`life_years "${str(r.life_years)}" should be a number of years.`);
    if ((rate != null || payment != null) && type && type !== 'loan') problems.push('rate_pct and monthly_payment are for loan accounts.');
    if ((life != null || endValue != null) && type && type !== 'asset') problems.push('life_years and end_value are for assets (property, vehicles, other).');
    const openingDate = date(r.opening_date, 'opening_date', problems) || asOf;
    const cur = (str(r.currency) || currency).toUpperCase();
    if (problems.length) { row('Accounts', id, name, 'error', problems); continue; }
    if (!flag(r.include, true)) { plan.accounts[id] = 'excluded'; row('Accounts', id, name, 'skip', ['Not included (include = 0).', ...(str(r.notes) ? [str(r.notes)] : [])]); continue; }
    const have = find(ws.accounts, id);
    if (have) { plan.accounts[id] = have.id; row('Accounts', id, name, 'existing', have.name !== name ? [`Already in FundIt as "${have.name}"; not changed.`] : []); continue; }
    if (opening == null) notes.push(F.isLiability({type}) ? 'Amount owed not given: shown as “balance not set” and left out of net worth until you set it with Edit.' : 'Starting balance not given: shown as “balance not set” until you set it with Edit (cash and plans count it as zero meanwhile).');
    if (apply) {
      const a = F.addAccount(ws, {name, type, subtype: kind, currency: cur, openingMinor: opening || 0, openingDate, institution: str(r.institution), masked: str(r.last4), creditLimitMinor: limit,
        purpose: str(r.purpose), ratePct: rate, paymentMinor: payment, depreciation: life ? {lifeYears: life, residualMinor: endValue || 0} : null});
      a.externalId = id; plan.accounts[id] = a.id; if (opening == null) a.balanceUnknown = true;
    } else plan.accounts[id] = 'new:' + type;
    row('Accounts', id, name, 'create', notes);
  }
  const accountRef = (v, label, problems, notes, test) => {
    if (blank(v)) return null;
    const ref = plan.accounts[str(v)] ?? find(ws.accounts, str(v))?.id;
    if (!ref) { problems.push(`${label} "${str(v)}" is not in the Accounts sheet.`); return null; }
    if (ref === 'excluded') { notes.push(`${label} ${str(v)} is not being imported; left empty.`); return null; }
    const type = ref.startsWith?.('new:') ? ref.slice(4) : F.byId(ws.accounts, ref)?.type;
    if (test && !test(type)) { notes.push(`${label} ${str(v)} is not a card, loan or held-for-someone account; left empty.`); return null; }
    return ref.startsWith?.('new:') ? 'new' : ref;
  };
  const personRef = (v, label, problems, notes) => {
    if (blank(v)) return null;
    const ref = plan.people[str(v)] ?? find(ws.people, str(v))?.id;
    if (!ref) { problems.push(`${label} "${str(v)}" is not in the People sheet.`); return null; }
    if (ref === 'excluded') { notes.push(`${label} ${str(v)} is not being imported; left empty.`); return null; }
    return ref;
  };
  // A category is named by itself or as "Main › Sub" (or "Main > Sub").
  const category = (v, notes) => {
    const full = str(v) || 'Other', [mainPart, subPart] = full.split(/\s*[›>]\s*/), name = subPart || mainPart;
    const parent = subPart ? ws.categories.find(c => c.kind === 'expense' && !c.parentId && c.name.toLowerCase() === mainPart.toLowerCase()) : null;
    const found = ws.categories.find(c => c.kind === 'expense' && c.name.toLowerCase() === name.toLowerCase() && (!subPart || c.parentId === parent?.id));
    if (found) return found.id;
    notes.push(`New category "${full}".`);
    if (!apply) return 'new';
    const main = subPart ? (parent || F.addCategory(ws, {name: mainPart})) : null;
    return F.addCategory(ws, {name, parentId: main?.id || null}).id;
  };
  const fundingOf = (r, problems, {budget = false} = {}) => {
    const mode = blank(r.funding) ? (budget ? 'once' : 'due') : code(r.funding);
    if (!(budget ? ['once', 'split'] : ['due', 'split']).includes(mode)) { problems.push(`funding "${str(r.funding)}" should be ${budget ? 'once or split' : 'due or split'}.`); return null; }
    if (mode !== 'split') return {mode: 'due'};
    const parts = blank(r.funding_parts) ? (budget ? F.MONTH_PAYDAYS : 2) : Number(r.funding_parts);
    let shares;
    if (!blank(r.funding_shares)) {
      const pct = str(r.funding_shares).split(/[,;/ ]+/).filter(Boolean).map(Number);
      if (pct.some(x => !Number.isFinite(x))) { problems.push('funding_shares should be percentages such as "50,50".'); return null; }
      shares = pct.map(x => Math.round(x * 100));
    }
    try { return F.checkFunding({mode: 'split', parts, ...(shares ? {shares} : {})}); } catch (e) { problems.push(e.message); return null; }
  };

  // Income
  for (const r of get('Income')) {
    if (Object.values(r).every(blank)) continue;
    const {id, problems} = idOf('Income', r, 'income_id'), name = str(r.name), notes = [];
    if (!name) problems.push('name is missing.');
    const expected = money(r.expected_net, 'expected_net', problems);
    const freq = oneOf(r.frequency, CODES.frequency, 'frequency', problems, 'irregular');
    const d1 = day(r.day, 'day', problems), d2 = day(r.second_day, 'second_day', problems);
    const first = date(r.first_date, 'first_date', problems), adjust = oneOf(r.weekend, CODES.weekend, 'weekend', problems, 'none');
    const include = flag(r.include, true);
    const acct = include ? accountRef(r.account_id, 'account_id', problems, notes) : null;
    if (include && blank(r.account_id)) problems.push('account_id is missing: say which account the pay goes into.');
    if (include && acct === null && !problems.length) problems.push(`account_id ${str(r.account_id)} is not being imported, so this income has nowhere to go.`);
    if (freq === 'semimonthly' && !(d1 && d2)) problems.push('Twice-a-month income needs day and second_day.');
    if (problems.length) { row('Income', id, name, 'error', problems); continue; }
    if (!include) { row('Income', id, name, 'skip', ['Not included (include = 0).', ...(str(r.notes) ? [str(r.notes)] : [])]); continue; }
    const have = find(ws.incomeSources, id);
    if (have) { row('Income', id, name, 'existing'); continue; }
    let schedule = null;
    if (!['irregular', 'unknown'].includes(freq)) {
      // The first payday: the date given, or the next date from the as-of date that matches the day rule.
      let anchor = first;
      if (!anchor && ['monthly', 'semimonthly'].includes(freq) && d1) anchor = [0, 1].map(k => F.addMonthsClamped(F.monthStart(asOf), k, d1)).find(x => x >= asOf);
      if (freq === 'semimonthly' && !first) anchor = asOf;
      if (!anchor) notes.push('No first_date: pay dates unknown, so it is imported as irregular.');
      else schedule = {freq, anchor, adjust, ...(freq === 'monthly' && d1 ? {day: d1} : {}), ...(freq === 'semimonthly' ? {days: [d1, d2]} : {})};
    }
    if (expected == null) notes.push('No expected amount: it is entered when received.');
    if (apply) Object.assign(F.addIncomeSource(ws, {name, accountId: acct, expectedMinor: expected, schedule}), {externalId: id});
    row('Income', id, name, 'create', notes);
  }
  // Bills
  for (const r of get('Bills')) {
    if (Object.values(r).every(blank)) continue;
    const {id, problems} = idOf('Bills', r, 'bill_id'), name = str(r.name), notes = [];
    if (!name) problems.push('name is missing.');
    const amountType = oneOf(r.amount_type, CODES.amount_type, 'amount_type', problems, 'fixed');
    const amount = money(r.amount, 'amount', problems, {required: amountType !== 'unknown'});
    const freq = oneOf(r.frequency, CODES.frequency.filter(f => f !== 'irregular'), 'frequency', problems, 'unknown');
    const every = blank(r.every) ? 1 : Number(r.every); if (!Number.isInteger(every) || every < 1) problems.push('every should be a whole number.');
    const first = date(r.first_due_date, 'first_due_date', problems), dd = day(r.due_day, 'due_day', problems), endsOn = date(r.ends_on, 'ends_on', problems);
    const dd2 = day(r.second_due_day, 'second_due_day', problems);
    const setDates = blank(r.due_dates) ? [] : str(r.due_dates).split(/[,;\s]+/).filter(Boolean).map(x => date(x, 'due_dates', problems)).filter(Boolean).sort();
    if (freq === 'semimonthly' && !(dd && dd2)) problems.push('Twice a month needs due_day and second_due_day (1 to 31 or "last").');
    if (freq === 'dates' && !setDates.length) problems.push('On set dates needs due_dates (YYYY-MM-DD, separated by commas).');
    const adjust = oneOf(r.weekend, CODES.weekend, 'weekend', problems, 'none'), priority = oneOf(r.priority, CODES.priority, 'priority', problems, 'normal');
    let funding = fundingOf(r, problems); const include = flag(r.include, true);
    // Due less often than monthly and no funding given: set a little aside every payday until it is due.
    const months = {quarterly: 3, annual: 12, months: every}[freq];
    if (blank(r.funding) && months > 1 && funding) {
      const ppm = apply ? Math.max(1, Math.round(F.paydays(ws, F.addDays(asOf, 91)).filter(d => d >= asOf).length / 3)) : 2;
      funding = F.checkFunding({mode: 'split', parts: Math.min(26, months * ppm)}); notes.push(`Set aside a little every payday, over ${funding.parts} paydays before each due date.`);
    }
    const paidFrom = accountRef(r.paid_from, 'paid_from', problems, notes), paidInto = accountRef(r.paid_into, 'paid_into', problems, notes, t => ['credit', 'loan', 'custody'].includes(t));
    const forPerson = personRef(r.for_person, 'for_person', problems, notes), sendTo = personRef(r.send_to, 'send_to', problems, notes);
    if (problems.length) { row('Bills', id, name, 'error', problems); continue; }
    if (!include) { row('Bills', id, name, 'skip', ['Not included (include = 0).', ...(str(r.notes) ? [str(r.notes)] : [])]); continue; }
    const have = find(ws.obligations, id);
    if (have) { const v = F.currentVersion(have); row('Bills', id, name, 'existing', v.amountMinor !== amount ? [`Already in FundIt with a different amount; not changed. Use “Change from a date” to update it.`] : []); continue; }
    let schedule = null;
    if (freq === 'unknown') notes.push('How often it is due is not known: it stays listed as unresolved, outside the totals.');
    else if (freq === 'dates') { schedule = {freq, anchor: setDates[0], dates: setDates, adjust}; if (setDates[0] < asOf) notes.push(`First due date ${setDates[0]} is before ${asOf}: it shows as due now unless you mark it paid or skip it.`); }
    else if (freq === 'semimonthly') {
      schedule = {freq, anchor: first || asOf, days: [dd, dd2], adjust};
      notes.push(`Twice a month, on day ${dd} and day ${dd2}.`);
    }
    else if (!first) notes.push('No first_due_date: imported as “when due not known” until you add the date.');
    else {
      schedule = {freq, anchor: first, interval: every, adjust, ...(dd ? {day: dd} : {})};
      if (first < asOf) notes.push(`First due date ${first} is before ${asOf}: it shows as due now unless you mark it paid or skip it.`);
    }
    if (endsOn && schedule && !['dates', 'once'].includes(freq)) notes.push(`Ends on ${endsOn}.`);
    if (amountType === 'unknown') notes.push('Amount not known yet.');
    const categoryId = category(r.category, notes);
    if (apply) {
      const o = F.addObligation(ws, {name, payee: str(r.payee), categoryId, amountType, amountMinor: amountType === 'unknown' ? null : amount, schedule, priority,
        locked: flag(r.pay_in_full, false), endDate: endsOn, fundingAccountId: paidFrom, payToAccountId: paidInto, beneficiaryId: forPerson, recipientId: sendTo, funding, notes: str(r.notes),
        from: schedule?.anchor || asOf});
      o.externalId = id;
    }
    row('Bills', id, name, 'create', notes);
  }
  // Budgets (monthly spending limits by category)
  for (const r of get('Budgets')) {
    if (Object.values(r).every(blank)) continue;
    const {id, problems} = idOf('Budgets', r, 'budget_id'), name = str(r.category), notes = [];
    if (!name) problems.push('category is missing.');
    const amount = money(r.amount, 'amount', problems, {required: true});
    const month = blank(r.from_month) ? F.monthKey(asOf) : (dateOf(r.from_month) || (/^\d{4}-\d\d$/.test(str(r.from_month)) ? str(r.from_month) + '-01' : null))?.slice(0, 7);
    if (!month) problems.push(`from_month "${str(r.from_month)}" should be YYYY-MM.`);
    const funding = fundingOf(r, problems, {budget: true}), budgetNotes = [];
    const paidFrom = flag(r.include, true) ? accountRef(r.paid_from, 'paid_from', problems, budgetNotes) : null;
    if (problems.length) { row('Budgets', id, name, 'error', problems); continue; }
    notes.push(...budgetNotes);
    if (!flag(r.include, true)) { row('Budgets', id, name, 'skip', ['Not included (include = 0).', ...(str(r.notes) ? [str(r.notes)] : [])]); continue; }
    if (find(ws.obligations, id)) { row('Budgets', id, name, 'existing'); continue; }
    const catId = category(name, notes), existing = catId !== 'new' && F.categoryBudget(ws, catId);
    if (existing) { row('Budgets', id, name, 'skip', ['This category already has a budget in FundIt; not changed.']); continue; }
    if (funding.mode === 'split') notes.push(funding.parts >= F.MONTH_PAYDAYS ? 'Set aside in equal parts on each payday of the month.' : `Set aside over the month's last ${funding.parts} paydays.`);
    if (apply) Object.assign(F.setCategoryBudget(ws, {categoryId: catId, amountMinor: amount, month, funding, fundingAccountId: paidFrom}), {externalId: id});
    row('Budgets', id, name, 'create', notes);
  }
  for (const s of Object.keys(sheets)) if (!['manifest', 'categories', 'accounts', 'people', 'income', 'bills', 'budgets', 'review', 'how to fill'].includes(s)) out.warnings.push(`Sheet "${s}" is not part of the import format and was not read.`);
  if (apply) { ws.imports.push({kind: 'profile', at: new Date().toISOString(), asOf, rows: out.rows.filter(x => x.action === 'create').length}); }
  return out;
}
const byIdCat = (ws, id) => ws.categories.find(c => c.id === id);
export const importProfile = (ws, input) => analyseProfile(ws, input, {apply: true});

// Excel stores dates as day numbers since 1899-12-30; text dates must be YYYY-MM-DD.
export function dateOf(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5).toISOString().slice(0, 10);
  const s = String(v).trim(), m = s.match(/^(\d{4})-(\d\d)-(\d\d)/);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 ? m[0] : null;
}
