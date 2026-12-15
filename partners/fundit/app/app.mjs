// FundIt screens. All money logic lives in engine.mjs; this file only shows it and collects input.
import * as F from './engine.mjs?v=13';
import {readXlsx, sheetObjects} from './xlsx-read.mjs?v=1';
import {analyseProfile, importProfile, normaliseHeader} from './profile-import.mjs?v=7';
import {createStore} from './store.mjs?v=4';
import {encryptBackup, decryptBackup} from './backup.mjs?v=1';
import {fetchRates, RATE_SOURCE} from './rates.mjs?v=1';

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const SECTIONS = [['home', 'Home'], ['plan', 'Plan'], ['bills', 'Bills'], ['activity', 'Activity'], ['accounts', 'Accounts'], ['forecast', 'Forecast'], ['debt', 'Cards and loans'], ['reports', 'Reports'], ['settings', 'Settings']];
const TYPE_LABEL = {cash: 'Cash', bank: 'Bank account', wallet: 'E-wallet', credit: 'Credit card', loan: 'Loan', receivable: 'Money owed to me', asset: 'Property, vehicle or other asset', custody: 'Money I hold for someone'};
const typeLabel = a => a.type === 'bank' ? (F.BANK_KINDS[a.subtype] || 'Savings') + ' account' : a.type === 'asset' ? F.ASSET_KINDS[a.subtype] || 'Asset' : TYPE_LABEL[a.type];
// What each account type's balance means, so the form never asks the wrong question.
const ACCOUNT_FORM = {
  cash: {balance: 'Cash on hand today', provider: null, digits: false, example: 'e.g. Wallet cash'},
  bank: {balance: 'Balance today', provider: 'Bank', digits: true, example: 'e.g. Payroll savings'},
  wallet: {balance: 'Balance today', provider: 'Provider (e.g. GCash, Maya)', digits: true, example: 'e.g. GCash'},
  credit: {balance: 'Amount you owe on the card today', provider: 'Issuing bank', digits: true, limit: true, example: 'e.g. Visa card'},
  loan: {balance: 'Amount still owed on the loan', provider: 'Lender', digits: true, example: 'e.g. Car loan'},
  receivable: {balance: 'Amount owed to you today', provider: 'Who owes you', digits: false, example: 'e.g. Loan to a relative'},
  asset: {balance: 'Estimated value today', provider: null, digits: false, example: 'e.g. Condo unit', asset: true},
  custody: {balance: 'Amount you are holding for them', provider: 'Held for', digits: false, example: 'e.g. Family fund I keep'}
};
const JOURNAL_LABEL = {opening: 'Opening balance', income: 'Income', expense: 'Expense', 'card-purchase': 'Card purchase', 'card-payment': 'Card payment', 'loan-payment': 'Loan payment', 'loan-draw': 'Loan received', transfer: 'Transfer', advanced: 'Paid by someone else', reimburse: 'Paid back', refund: 'Refund', reversal: 'Reversal', revaluation: 'Value updated'};
let syncText = 'Saved on this device', route = parseRoute(), schedulePending = false;

const store = createStore({onChange: (ws, {reason}) => {
  publishCalendar(ws);
  if (reason !== 'open') { try { parent.document.dispatchEvent(new parent.Event('fundit-workspace-change')); } catch {} }
  if (reason !== 'schedule') queueMicrotask(refreshSchedule);
  if (reason !== 'rates' && reason !== 'schedule') queueMicrotask(() => updateRates());
  render();
}});
const W = () => store.state;
const cur = () => W().settings.currency;
const today = () => F.today(W()?.settings.timeZone || 'Asia/Manila');
const money = (minor, o = {}) => `<span class="num amt">${esc(F.formatMoney(minor, o.currency || cur(), {sign: o.sign}))}</span>`;
const nameOf = (list, id) => esc(F.byId(list, id)?.name || '—');
const catName = id => esc(F.categoryLabel(W(), id));

// ---------- helpers ----------
function toast(text) { const t = $('#toast'); t.textContent = text; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600); }
function parseRoute() { const [section = 'home', id = ''] = location.hash.slice(1).split('/'); return {section: SECTIONS.some(s => s[0] === section) ? section : 'home', id}; }
const go = hash => { location.hash = hash; };
const opts = (list, selected, {blank} = {}) => (blank ? `<option value="">${esc(blank)}</option>` : '') + list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(selected ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('');
const accountOpts = (filter = () => true, selected, blank) => opts(W().accounts.filter(a => !a.archived && filter(a)).map(a => [a.id, `${a.name} · ${typeLabel(a)}`]), selected, {blank});
const catOpts = (kind, selected) => { const all = W().categories.filter(c => c.kind === kind && !c.archived);
  return opts(all.filter(c => !c.parentId).flatMap(m => [[m.id, m.name], ...all.filter(c => c.parentId === m.id).map(c => [c.id, m.name + ' › ' + c.name])]), selected); };
const field = (label, inner, cls = '') => `<label class="field ${cls}"><span>${esc(label)}</span>${inner}</label>`;
const moneyInput = (name, value = '', extra = '') => `<input class="money" name="${name}" inputmode="decimal" autocomplete="off" value="${value === '' || value == null ? '' : esc((value / 10 ** F.minorDigits(cur())).toFixed(F.minorDigits(cur())))}" ${extra}>`;
const dateInput = (name, value = today(), extra = '') => `<input type="date" name="${name}" value="${esc(value)}" ${extra}>`;
function readMoney(form, name, {required = true, positive = true} = {}) {
  const raw = form.elements[name]?.value?.trim() || '';
  if (!raw) { if (required) throw Error('Enter an amount.'); return null; }
  const v = F.parseMoney(raw, cur()); if (v == null || (positive && v <= 0)) throw Error('Enter a valid amount above zero.');
  return v;
}
const val = (form, name) => form.elements[name]?.value?.trim() || '';
const chip = (text, kind = '') => `<span class="chip ${kind}">${esc(text)}</span>`;
const stateChip = s => chip(s, s.startsWith('overdue') ? 'bad' : s === 'settled' ? '' : s === 'funded' ? '' : s === 'open' ? 'quiet' : 'warn');
const dateLabel = d => d ? new Date(d + 'T00:00:00').toLocaleDateString(undefined, {day: 'numeric', month: 'short', year: d.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric'}) : '';
async function act(work, done) { try { const r = await store.change(work); if (done) toast(typeof done === 'function' ? done(r) : done); return r; } catch (e) { toast(e.message); throw e; } }

// Sheets: one dialog for every form. onSubmit throws to keep the sheet open with the message shown.
function sheet({title, body, submit = 'Save', onSubmit, wide = false, extraButtons = ''}) {
  const d = $('#sheet'), f = $('#sheet-form');
  d.style.width = wide ? 'min(900px,96vw)' : '';
  f.innerHTML = `<div class="sheet-head"><h2 id="sheet-title">${esc(title)}</h2><button class="btn sm" value="cancel" formnovalidate>Close</button></div><div class="notice bad" data-error hidden role="alert"></div>${body}<div class="row">${submit ? `<button class="btn primary" value="ok" data-submit>${esc(submit)}</button>` : ''}${extraButtons}</div>`;
  f.onsubmit = async ev => {
    if (ev.submitter?.value === 'cancel') return;
    ev.preventDefault();
    const err = f.querySelector('[data-error]'); err.hidden = true;
    try { if (await onSubmit?.(f, ev.submitter) !== false) d.close(); } catch (e) { err.textContent = e.message; err.hidden = false; }
  };
  d.showModal(); return f;
}

// ---------- shell connection: KeepIt files and LiveIt calendar ----------
window.keepItAppFiles = Object.freeze({
  async capture() {
    await ready;
    if ($('#sheet').open) throw Error('Finish the open FundIt form before syncing.');
    const ws = W();
    if (!ws) return {title: 'FundIt workspace', identity: 'none', token: '0', payload: '{}', empty: true};
    return {title: 'FundIt workspace', identity: ws.id, token: String(ws.revision), payload: JSON.stringify(ws), empty: !ws.accounts.length && !ws.obligations.length && !ws.journals.length};
  },
  async open(payload, expected) {
    const next = F.validateWorkspace(JSON.parse(payload));
    const now = W();
    if (String(now?.revision ?? 0) !== String(expected ?? 0) && !(now == null && expected === '0')) throw Error('FundIt changed on this device. Review it before opening another version.');
    await store.replace(next, 'open');
    return {payload: JSON.stringify(next), identity: next.id};
  },
  syncStatus(message) { syncText = /no saved fundit workspace found/i.test(message) ? 'Ready: saves to KeepIt once you add something' : message; paintSync(); }
});
function paintSync() { const s = $('#sync'); if (!s) return; s.textContent = syncText; s.dataset.state = /saved in keepit|up to date|verified/i.test(syncText) ? 'ok' : /review|conflict|reconnect|trash/i.test(syncText) ? 'warn' : ''; }
// Bill names, dates and states only (never amounts) so LiveIt's calendar can show them.
function publishCalendar(ws) {
  try {
    if (!ws || ws.settings.calendar === false) { localStorage.removeItem('fundit.calendar.v1'); return; }
    const from = F.addDays(today(), -62), to = F.addDays(today(), 400);
    localStorage.setItem('fundit.calendar.v1', JSON.stringify({updatedAt: new Date().toISOString(), items: F.calendarItems(structuredClone(ws), {from, to})}));
  } catch {}
}
async function refreshSchedule() {
  const ws = W(); if (!ws || schedulePending) return;
  const until = F.addDays(today(), 400), probe = structuredClone(ws), before = probe.occurrences.length + probe.incomeOccurrences.length;
  F.ensureOccurrences(probe, until); F.ensureIncome(probe, until);
  if (probe.occurrences.length + probe.incomeOccurrences.length === before) return;
  schedulePending = true;
  try { await store.change(d => { F.ensureOccurrences(d, until); F.ensureIncome(d, until); }, 'schedule'); } finally { schedulePending = false; }
}

// ---------- render ----------
function render() {
  document.documentElement.dataset.hide = String(localStorage.getItem('fundit.hide') === 'true');
  const hidden = document.documentElement.dataset.hide === 'true'; $('#hide').setAttribute('aria-pressed', String(hidden)); $('#hide').setAttribute('aria-label', hidden ? 'Show amounts' : 'Hide amounts');
  $('#hide').innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>${hidden ? '<path d="M4 4l16 16"/>' : ''}</svg><span class="lbl">${hidden ? 'Show amounts' : 'Hide amounts'}</span>`;
  paintSync();
  const ws = W(), view = $('#view');
  if (!ws) { $('#nav').innerHTML = ''; $('#tabbar').innerHTML = ''; view.innerHTML = setupView(); return; }
  const ov = F.overview(structuredClone(ws), {on: today()});
  const tab = (id, label, icon) => `<a href="#${id}" ${route.section === id ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg><span>${label}</span></a>`;
  $('#tabbar').innerHTML = tab('home', 'Home', '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>') + tab('plan', 'Plan', '<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>')
    + `<button type="button" class="tab-add" data-act="quick-add" aria-label="Quick add"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>`
    + tab('bills', `Bills${ov.overdue.length ? ` <b class="dot">${ov.overdue.length}</b>` : ''}`, '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>')
    + `<button type="button" data-act="more-sections" ${['home', 'plan', 'bills'].includes(route.section) ? '' : 'aria-current="page"'}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg><span>More</span></button>`;
  $('#nav').innerHTML = SECTIONS.map(([id, label]) => `<a href="#${id}" ${route.section === id ? 'aria-current="page"' : ''}>${esc(label)}${id === 'bills' && ov.overdue.length ? `<span class="count">${ov.overdue.length}</span>` : ''}</a>`).join('');
  try { view.innerHTML = ({home: homeView, plan: planView, budgets: planView, bills: billsView, activity: activityView, accounts: accountsView, forecast: forecastView, debt: debtView, reports: reportsView, settings: settingsView})[route.section](ov); }
  catch (e) { console.error(e); view.innerHTML = `<div class="notice bad">This screen could not be shown: ${esc(e.message)}. Your data is unchanged.</div>`; }
}
function setupView() {
  return `<div class="card empty"><h1>FundIt</h1><p>Plan your money before you spend it: what comes in, what must be paid, and what is left. Everything stays on this device and in your KeepIt folder.</p>
  <div class="row" style="justify-content:center"><label class="field">Currency<select id="setup-currency">${opts([['PHP', 'Philippine peso (PHP)'], ['USD', 'US dollar (USD)'], ['EUR', 'Euro (EUR)'], ['SGD', 'Singapore dollar (SGD)'], ['JPY', 'Japanese yen (JPY)'], ['AUD', 'Australian dollar (AUD)'], ['GBP', 'British pound (GBP)']], 'PHP')}</select></label></div>
  <p class="row" style="justify-content:center"><button class="btn primary" data-act="start">Start FundIt</button><button class="btn" data-act="restore">Restore a backup</button></p>
  <p class="small muted">Using FundIt on another device? Connect KeepIt and your workspace opens here by itself.</p></div>`;
}

function homeView(ov) {
  const ws = W();
  const steps = [['Add your accounts', 'Cash, bank, e-wallets, credit cards and loans, with today’s balances.', 'add-account', 'Add account', ov.hasAccounts], ['Add your income', 'Salary or other money coming in, and when it arrives.', 'add-income', 'Set up income', ws.incomeSources.length > 0], ['Add bills and commitments', 'Rent, utilities, tuition, support, insurance, loans — anything you pay regularly or once.', 'add-bill', 'Add a bill', ws.obligations.some(o => o.kind !== 'card')], ['Look at your plan', 'Each payday: what it pays, who to send money to, and what is left.', 'new-plan', 'Open the plan', !!ws.settings.planSeen || ws.cycles.length > 0]];
  const firstOpen = steps.findIndex(x => !x[4]);
  const guide = firstOpen < 0 ? '' : `<section class="card stack" aria-label="Getting started"><h2>Getting started</h2>${steps.map(([t, s, a, label, done], i) => `<div class="item"><span class="chip ${done ? '' : 'quiet'}">${done ? 'Done' : i + 1}</span><div class="main"><div class="title">${t}</div><div class="sub">${s}</div></div>${done ? '' : `<button class="btn sm${i === firstOpen ? ' primary' : ''}" data-act="${a}">${label}</button>`}</div>`).join('')}</section>`;
  if (!ov.hasAccounts) return `<h1>Welcome to FundIt</h1><p class="muted">Four steps get you to your plan. Balances appear once you add an account.</p>${guide}`;
  const next = ov.nextIncome;
  return `<div class="row between"><h1>Today</h1><div class="row home-actions"><button class="btn primary" data-act="add-entry" data-kind="expense">Add expense</button><button class="btn" data-act="add-entry" data-kind="income">Add income</button><button class="btn" data-act="add-entry" data-kind="transfer">Transfer</button></div></div>
  ${dashboard(ov)}
  ${guide ? '<div style="height:14px"></div>' + guide : ''}
  ${ov.overdue.length ? `<div class="notice bad" style="margin-top:14px"><strong>${ov.overdue.length} overdue:</strong> ${ov.overdue.map(o => esc(o.name)).join(', ')}.</div>` : ''}
  <div class="grid" style="margin-top:14px;grid-template-columns:repeat(auto-fit,minmax(320px,1fr))">
    <section class="card"><div class="section-title" style="margin-top:0"><h2>Bills in the next 30 days</h2><a class="btn sm" href="#bills">All bills</a></div>
      ${ov.upcoming.length ? `<div class="list">${ov.upcoming.slice(0, 12).map(o => `<div class="item"><div class="main"><div class="title">${esc(o.name)}</div><div class="sub">${dateLabel(o.dueDate)} · ${stateChip(o.state)}${o.estimated ? ' ' + chip('estimate', 'warn') : ''}</div></div><div class="num">${o.leftMinor == null ? chip('amount unknown', 'warn') : money(o.leftMinor)}</div><button class="btn sm" data-act="${o.amountMinor == null ? 'set-amount' : 'pay-bill'}" data-id="${o.id}">${o.amountMinor == null ? 'Set amount' : 'Pay'}</button></div>`).join('')}</div>` : '<p class="muted">Nothing due in the next 30 days.</p>'}
    </section>
    <section class="card stack"><h2>Next income</h2>
      ${next ? `<div class="item"><div class="main"><div class="title">${esc(next.name)}</div><div class="sub">${dateLabel(next.date)}</div></div><div class="num">${next.expectedMinor == null ? 'Amount varies' : money(next.expectedMinor)}</div><button class="btn sm" data-act="receive" data-id="${next.id}">Mark received</button></div>` : `<p class="muted">No income scheduled.</p><button class="btn sm" data-act="add-income">Set up income</button>`}
      ${ws.incomeSources.some(x => !x.archived) ? `<details><summary class="small">Your income (${ws.incomeSources.filter(x => !x.archived).length})</summary>${ws.incomeSources.filter(x => !x.archived).map(x => `<div class="item"><div class="main"><div class="title">${esc(x.name)}</div><div class="sub">${esc(F.FREQ_LABEL[x.versions.at(-1).schedule?.freq] || 'Irregular')}${x.versions.at(-1).expectedMinor != null ? ' · ' + money(x.versions.at(-1).expectedMinor) : ''}</div></div><button class="btn sm" data-act="stop-income" data-id="${x.id}">Stop</button></div>`).join('')}</details>` : ''}
      <div class="row">${next ? '<button class="btn sm" data-act="add-income">Set up another income</button>' : ''}<button class="btn primary" data-act="new-plan">Open the plan</button></div>
      ${(() => { const k = F.keyDates(W(), {from: today(), to: F.addDays(today(), 60)}); return k.length ? `<div><h3>Key dates in the next 60 days</h3>${k.map(d => `<a class="item" href="#${d.entityType === 'account' ? 'accounts' : 'bills'}/${d.entityId}" style="text-decoration:none;color:inherit"><div class="main"><div class="title">${esc(d.label)}</div><div class="sub">${esc(d.name)}</div></div>${esc(dateLabel(d.date))}</a>`).join('')}</div>` : ''; })()}
      ${(ov.maturity || []).map(maturityNotice).join('')}
      ${ov.unresolved.length ? `<div class="notice"><strong>Needs your input:</strong><ul style="margin:6px 0 0;padding-left:20px">${ov.unresolved.map(u => `<li>${esc(u.name)} — ${esc(u.reason)}</li>`).join('')}</ul></div>` : ''}
      ${ov.stale.length ? `<p class="small muted">Not checked against a statement in the last month: ${ov.stale.map(a => esc(a.name)).join(', ')}. <a href="#accounts">Check balances</a></p>` : ''}
      ${F.owedToMe(ws) ? `<div class="item"><div class="main">Owed to you</div>${money(F.owedToMe(ws))}</div>` : ''}
      ${ov.owed.length ? `<div><h3>Owed on cards and loans</h3>${ov.owed.map(o => `<div class="item"><div class="main">${esc(o.account.name)}</div>${money(o.owedMinor)}</div>`).join('')}</div>` : ''}
    </section>
  </div>`;
}

const isBudgetLine = a => !!(a.occurrenceId && F.byId(W().occurrences, a.occurrenceId)?.periodStart);

// The forecast's warning, with dates written the way people read them.
const cashWarning = f => { if (!f.firstNegative) return ''; const next = f.events.find(e => e.kind === 'income'); return next && f.firstNegative < next.date ? `Cash runs out on ${dateLabel(f.firstNegative)}, before the next income on ${dateLabel(next.date)}.` : `Cash goes below zero on ${dateLabel(f.firstNegative)}.`; };

// ---------- dashboard (Home) ----------
// Charts follow the suite's data-viz rules: one hue per job, legends for two series, hover values, a table view.
const monthName = (m, long = false) => new Date(m + '-01T00:00:00').toLocaleDateString(undefined, {month: long ? 'long' : 'short', year: long ? 'numeric' : undefined});
const plain = (minor, o) => F.formatMoney(minor, cur(), o);
function dashboard(ov) {
  const ws = W(), clone = structuredClone(ws), m = F.monthKey(today()), nw = F.netWorth(clone), bva = F.budgetVsActual(clone, m);
  const fc = F.forecast(clone, {from: today(), days: 60}), mo = F.monthlyOverview(clone), loads = F.paydayLoads(clone, {from: today(), count: 6});
  const nextPay = loads[0], soon = ov.upcoming.filter(o => o.dueDate <= F.addDays(today(), 14));
  // This pay and this month come from the Plan itself, so Home and Plan always show the same figures.
  const planM = F.planMonth(clone, F.planMonthOf(clone, today())), cur = planM.periods.find(p => p.current) || planM.periods[0];
  const tile = (label, value, sub, cls = '') => `<div class="g-tile ${cls}"><div class="label">${label}</div><div class="value amt">${value}</div><div class="sub">${sub}</div></div>`;
  const card = (cls, title, body, link = '') => `<section class="card g-card ${cls}"><div class="g-head"><h2>${title}</h2>${link}</div>${body}</section>`;
  const side = bva.budgetMinor ? card('g-side', 'Spending money', budgetRings(bva), '<a class="btn sm" href="#plan">Plan</a>')
    : ov.owed.length ? card('g-side', 'Owed', owedBars(ov.owed), '<a class="btn sm" href="#debt">Details</a>')
    : card('g-side', 'Spending money', '<p class="muted small">Set an amount for spending that isn\'t a bill (fuel, groceries you buy yourself, eating out) to see how much is left as you spend.</p><a class="btn sm" href="#plan">Plan</a>');
  return `<div class="glance">
    <div class="card g-tiles">
      ${tile('Free to spend', whole(ov.freeMinor), `Cash ${whole(ov.cashMinor)} · set aside ${whole(ov.reservedMinor)}`, ov.freeMinor < 0 ? 'neg' : 'hero')}
      ${tile(cur && !cur.byMonth ? 'This pay' : 'This month', cur ? (cur.byMonth ? esc(monthName(cur.start.slice(0, 7), true)) : esc(dateLabel(cur.payday).replace(/,? \d{4}$/, ''))) : '—', cur ? `${whole(cur.incomeMinor)} in · ${cur.leftMinor < 0 ? `<b class="bad">${whole(-cur.leftMinor)} short</b>` : `<b class="good">${whole(cur.leftMinor)} left</b>`} <a href="#plan">Plan</a>` : 'No income set up')}
      ${tile('Left this month', whole(planM.totals.leftMinor), `of ${whole(planM.totals.incomeMinor)} pay in ${esc(monthName(planM.month, true))}`, planM.totals.leftMinor < 0 ? 'neg' : '')}
      ${tile('Net worth', whole(nw.netMinor), `Own ${whole(nw.ownMinor)}${nw.assetsMinor ? ` (property and vehicles ${whole(nw.assetsMinor)})` : ''} · owe ${whole(nw.oweMinor)}${nw.incomplete.length ? ` · <b class="bad">not counted: ${esc(nw.incomplete.join(', '))}</b>` : ''}`)}
    </div>
    ${card('g-pie', 'Where your pay goes', payDonut(mo), '<a class="btn sm" href="#reports">Reports</a>')}
    ${card('g-pay', 'Paydays', loads.length ? paydayChart(loads) : '<p class="muted small">Add your income to see what each payday covers.</p>', '<a class="btn sm" href="#plan">Plan</a>')}
    ${card('g-cash', 'Cash, next 60 days', lineChart(fc.series.filter((_, i) => i % 2 === 0 || i === fc.series.length - 1).map(p => ({label: dateLabel(p.date).replace(/,? \d{4}$/, ''), value: p.cashMinor, tip: `${dateLabel(p.date)}: ${plain(p.cashMinor)}${p.events.length ? ' · ' + p.events.map(e => e.name).join(', ') : ''}`})), {name: 'Projected cash, next 60 days', zero: true, markLow: true, area: true, w: 360, h: 150})
      + `<p class="small ${fc.warning ? 'bad' : 'muted'} g-note">${fc.warning ? '⚠ ' + esc(cashWarning(fc)) : `Lowest ${whole(fc.low?.cashMinor ?? 0)} on ${esc(dateLabel(fc.low?.date).replace(/,? \d{4}$/, ''))}`}</p>`, '<a class="btn sm" href="#forecast">Forecast</a>')}
    ${card('g-due', 'Due soon', dueSoon(ov, soon), '<a class="btn sm" href="#bills">Bills</a>')}
    ${side}
  </div>`;
}
// Due in the next 14 days, each with Pay; cards whose payment waits for a statement are listed so they are not forgotten.
function dueSoon(ov, soon) {
  const ws = W(), waiting = ws.obligations.filter(o => o.kind === 'card' && o.status === 'active' && !ws.occurrences.some(x => x.obligationId === o.id && x.dueDate >= F.addDays(today(), -31) && F.occurrenceState(ws, x) !== 'settled'));
  const rows = soon.slice(0, 8).map(o => `<div class="g-due-row ${o.state === 'overdue' ? 'late' : ''}"><a class="d" href="#bills/${o.obligationId}">${esc(dateLabel(o.dueDate).replace(/,? \d{4}$/, ''))}</a><a class="n" href="#bills/${o.obligationId}">${esc(o.name)}</a><span class="a amt">${o.leftMinor == null ? '?' : esc(short(o.leftMinor))}</span>${o.leftMinor ? `<button class="btn sm pay" data-act="pay-bill" data-id="${o.id}" aria-label="Pay ${esc(o.name)}">Pay</button>` : '<span></span>'}</div>`);
  const cards = waiting.map(o => `<div class="g-due-row card-wait"><span class="d">Card</span><a class="n" href="#debt">${esc(o.name)}</a><span class="a small muted">no statement</span><a class="btn sm" href="#debt">Add</a></div>`);
  if (!rows.length && !cards.length) return '<p class="muted small">Nothing due in the next two weeks.</p>';
  return `<div class="g-due-list">${rows.join('')}${soon.length > 8 ? `<a class="small muted" href="#bills">+${soon.length - 8} more</a>` : ''}${cards.join('')}</div>`;
}
const whole = minor => `${minor < 0 ? '−' : ''}${esc(F.formatMoney(Math.abs(Math.round(minor / 100)) * 100, cur()).replace(/\.00$/, ''))}`;
function tableView(caption, head, rows) {
  return rows.length ? `<details class="tableview"><summary class="small">Show as table</summary><table><caption class="sr">${esc(caption)}</caption><thead><tr>${head.map((h, i) => `<th${i ? ' class="num"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td${i ? ' class="num amt"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></details>` : '';
}
// Budget bars: the track is the budget, the fill is what was spent; over budget turns red and says so in words.
function budgetBars(bva, limit = 99) {
  const rows = bva.rows.filter(r => r.budgetMinor != null).slice(0, limit), extra = bva.rows.filter(r => r.budgetMinor == null);
  if (!rows.length) return `<p class="muted">Set spending money for food, transport and other everyday spending on the <a href="#plan">Plan</a>. Spending you record then counts against them automatically.</p>${extra.length ? `<p class="small muted">Spent so far without a budget: ${money(bva.unbudgetedMinor)}.</p>` : ''}`;
  return `<div class="bbars">${rows.map(r => { const pct = r.budgetMinor ? Math.min(100, r.spentMinor / r.budgetMinor * 100) : 100, over = r.state === 'over';
    return `<div class="bbar" data-tip="${esc(`${r.name}: ${plain(r.spentMinor)} of ${plain(r.budgetMinor)}${over ? ' · over by ' + plain(-r.leftMinor) : ' · ' + plain(r.leftMinor) + ' left'}`)}"><div class="row between small"><strong>${esc(r.name)}</strong><span class="num amt">${esc(plain(r.spentMinor))} <span class="muted">of ${esc(plain(r.budgetMinor))}</span></span></div>
      <div class="btrack" role="img" aria-label="${esc(`${r.name}: ${Math.round(r.spentMinor / (r.budgetMinor || 1) * 100)}% of budget used`)}"><div class="bfill ${over ? 'over' : r.state === 'near' ? 'near' : ''}" style="width:${pct.toFixed(1)}%"></div></div>
      <div class="small ${over ? 'overtext' : 'muted'}">${over ? `▲ Over by <span class="num amt">${esc(plain(-r.leftMinor))}</span>` : `<span class="num amt">${esc(plain(r.leftMinor))}</span> left`}</div></div>`; }).join('')}</div>
    ${extra.length ? `<p class="small muted" style="margin:8px 0 0">Also spent without a budget: <span class="num amt">${esc(plain(bva.unbudgetedMinor))}</span></p>` : ''}`;
}
// A single-series line with a hover point per value (crosshair + tooltip via data-tip).
function lineChart(points, {name, zero = false, markLow = false, area = false, w: W_ = 440, h: H_ = 190} = {}) {
  if (points.length < 2) return ''; const gid = ++gradSeq;
  const w = W_, h = H_, l = 6, r = 6, t = 14, b = 24, vals = points.map(p => p.value), max = Math.max(...vals, zero ? 0 : -Infinity), min = Math.min(...vals, zero ? 0 : Infinity);
  const pad = (max - min) * 0.08 || Math.abs(max) * 0.1 || 1, hi = max + pad, lo = min - pad;
  const X = i => l + i / (points.length - 1) * (w - l - r), Y = v => t + (hi - v) / (hi - lo) * (h - t - b);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(p.value).toFixed(1)}`).join('');
  const lowI = markLow ? vals.indexOf(Math.min(...vals)) : -1, step = (w - l - r) / (points.length - 1);
  return `<svg class="chart amt" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(name)}">
    ${lo < 0 && hi > 0 ? `<line x1="${l}" x2="${w - r}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--line)" stroke-width="1"/><text x="${w - r}" y="${Y(0) - 4}" text-anchor="end" font-size="11" fill="var(--muted)">0</text>` : ''}
    ${area ? `<defs><linearGradient id="g${gid}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--s1)" stop-opacity=".32"/><stop offset="1" stop-color="var(--s1)" stop-opacity="0"/></linearGradient></defs><path d="${d}L${X(points.length - 1).toFixed(1)} ${h - b}L${X(0).toFixed(1)} ${h - b}Z" fill="url(#g${gid})"/>` : ''}
    <path d="${d}" fill="none" stroke="var(--s1)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    ${lowI >= 0 ? `<circle cx="${X(lowI)}" cy="${Y(vals[lowI])}" r="5" fill="${vals[lowI] < 0 ? 'var(--bad)' : 'var(--s1)'}" stroke="var(--paper)" stroke-width="2"/>` : `<circle cx="${X(points.length - 1)}" cy="${Y(vals.at(-1))}" r="4.5" fill="var(--s1)" stroke="var(--paper)" stroke-width="2"/>`}
    <text x="${l}" y="${h - 6}" font-size="12" fill="var(--muted)">${esc(points[0].label)}</text><text x="${w - r}" y="${h - 6}" font-size="11" fill="var(--muted)" text-anchor="end">${esc(points.at(-1).label)}</text>
    ${points.map((p, i) => `<rect class="hit" x="${(X(i) - step / 2).toFixed(1)}" y="${t}" width="${step.toFixed(1)}" height="${h - t - b}" fill="transparent" data-tip="${esc(p.tip)}" data-x="${X(i).toFixed(1)}"/>`).join('')}
    <line class="cross" x1="0" x2="0" y1="${t}" y2="${h - b}" stroke="var(--muted)" stroke-dasharray="3 3" visibility="hidden"/>
  </svg>`;
}
// Income (blue) next to spending (orange) per month, one shared axis from zero, with a legend.
function groupedBars(flows) {
  const w = 520, h = 180, l = 8, r = 8, t = 10, b = 26, max = Math.max(1, ...flows.flatMap(f => [f.incomeMinor, f.spendingMinor]));
  const slot = (w - l - r) / flows.length, bw = Math.min(22, slot / 2 - 4), Y = v => t + (1 - v / max) * (h - t - b), base = h - b;
  const bar = (x, v, cls) => v > 0 ? `<path d="M${x} ${base}V${(Y(v) + 4).toFixed(1)}q0 -4 4 -4h${(bw - 8).toFixed(1)}q4 0 4 4V${base}z" fill="var(${cls})"/>` : '';
  return `<div class="legend small"><span><i style="background:var(--s1)"></i>Income</span><span><i style="background:var(--s2)"></i>Spending</span></div>
  <svg class="chart amt" viewBox="0 0 ${w} ${h}" role="img" aria-label="Income and spending, last ${flows.length} months">
    <line x1="${l}" x2="${w - r}" y1="${base}" y2="${base}" stroke="var(--line)"/>
    ${flows.map((f, i) => { const cx = l + slot * i + slot / 2; return `<g>${bar(cx - bw - 1, f.incomeMinor, '--s1')}${bar(cx + 1, f.spendingMinor, '--s2')}<text x="${cx}" y="${h - 8}" font-size="11" text-anchor="middle" fill="var(--muted)">${esc(monthName(f.month))}</text>
      <rect class="hit" x="${l + slot * i}" y="${t}" width="${slot}" height="${h - t - b}" fill="transparent" data-tip="${esc(`${monthName(f.month, true)} · income ${plain(f.incomeMinor)} · spending ${plain(f.spendingMinor)}`)}"/></g>`; }).join('')}
  </svg>`;
}

// ---------- dashboard graphics ----------
// Category colours come from FundIt's own earthy palette (validated for colour-blind separation, light and dark, with gaps between slices).
const CATS = ['--c1', '--c2', '--c3', '--c4', '--c5', '--c6'];
const short = minor => { try { return new Intl.NumberFormat(undefined, {style: 'currency', currency: cur(), notation: 'compact', maximumFractionDigits: Math.abs(minor) >= 1e8 ? 1 : 0}).format(minor / 100); } catch { return plain(minor); } };
const pct = (a, b) => b > 0 ? Math.round(a / b * 100) : 0;
let gradSeq = 0;
function donut(segments, {total, center, sub, name, centerCls = ''}) {
  const r = 80, c = 2 * Math.PI * r, shown = segments.filter(x => x.value > 0), gap = shown.length > 1 ? 2.5 : 0; let at = 0;
  const arcs = shown.map(x => { const len = x.value / total * c, a = `<circle cx="110" cy="110" r="${r}" fill="none" stroke="var(${x.color})" stroke-width="34" stroke-dasharray="${Math.max(0, len - gap).toFixed(2)} ${(c - Math.max(0, len - gap)).toFixed(2)}" stroke-dashoffset="${(-at).toFixed(2)}" transform="rotate(-90 110 110)" data-tip="${esc(`${x.label}: ${plain(x.value)} a month · ${pct(x.value, total)}%`)}" class="slice"/>`; at += len; return a; }).join('');
  return `<svg class="chart amt donut" viewBox="0 0 220 220" role="img" aria-label="${esc(name)}"><circle cx="110" cy="110" r="${r}" fill="none" stroke="var(--track)" stroke-width="34"/>${arcs}
    <text x="110" y="108" text-anchor="middle" font-size="28" font-weight="750" fill="${centerCls === 'neg' ? 'var(--bad)' : 'var(--green-strong)'}" letter-spacing="-.5">${esc(center)}</text><text x="110" y="130" text-anchor="middle" font-size="12.5" fill="var(--muted)">${esc(sub)}</text></svg>`;
}
// Where your pay goes: the six largest categories of bills and budgets, the rest together, and what is left.
function payDonut(mo) {
  const ws = W(), rows = Object.entries(mo.mains).filter(([, v]) => v > 0).map(([id, v]) => ({label: F.byId(ws.categories, id)?.name || 'No category', value: v})).sort((a, b) => b.value - a.value);
  if (!rows.length && !mo.incomeMinor) return '<p class="muted small">Add bills, spending money and income to see where your pay goes.</p>';
  const top = rows.slice(0, 6).map((x, i) => ({...x, color: CATS[i]})), rest = rows.slice(6).reduce((a, x) => a + x.value, 0), left = mo.incomeMinor - mo.totalMinor;
  if (rest) top.push({label: 'Everything else', value: rest, color: '--c0'});
  if (left > 0) top.push({label: 'Left over', value: left, color: '--track-strong'});
  const total = Math.max(mo.incomeMinor, mo.totalMinor);
  return `<div class="g-donut">${donut(top, {total, center: short(left), sub: left < 0 ? 'short each month' : 'left each month', name: 'Where a month of pay goes', centerCls: left < 0 ? 'neg' : ''})}
    <ul class="dlegend">${top.map(x => `<li data-tip="${esc(`${x.label}: ${plain(x.value)} a month`)}"><i style="background:var(${x.color})"></i><span class="name">${esc(x.label)}</span><span class="pct">${pct(x.value, total)}%</span></li>`).join('')}</ul></div>
    ${left < 0 ? `<p class="small bad g-note">Bills and spending money are ${esc(short(-left))} more than your pay each month.</p>` : ''}`;
}
// Paydays: green is what the payday has to cover, gold what is left; red past the pay line is a shortfall.
function paydayChart(loads) {
  const w = 360, h = 190, l = 2, r = 2, t = 22, b = 22, max = Math.max(1, ...loads.flatMap(x => [x.payMinor, x.totalMinor])) * 1.02;
  const slot = (w - l - r) / loads.length, bw = Math.min(36, slot * .62), base = h - b, H = v => v / max * (base - t);
  const bars = loads.map((x, i) => {
    const cx = l + slot * i + slot / 2, x0 = cx - bw / 2, covered = Math.min(x.totalMinor, x.payMinor), short_ = Math.max(0, x.totalMinor - x.payMinor), left = Math.max(0, x.payMinor - x.totalMinor);
    const yC = base - H(covered), yTop = base - H(covered + left + short_), rnd = (y0, y1, fill, top) => { const hh = y0 - y1; if (hh <= 0) return ''; return top && hh > 5 ? `<path d="M${x0} ${y0}V${y1 + 5}q0 -5 5 -5h${bw - 10}q5 0 5 5V${y0}z" fill="var(${fill})"/>` : `<rect x="${x0}" y="${y1}" width="${bw}" height="${hh}" fill="var(${fill})"/>`; };
    return `<g>${rnd(base, yC, '--c1', !left && !short_)}${left ? rnd(yC - 2, yTop, '--c5', true) : ''}${short_ ? rnd(yC - 2, yTop, '--bad', true) : ''}
      <text x="${cx}" y="${yTop - 6}" text-anchor="middle" font-size="12" font-weight="750" fill="${short_ ? 'var(--bad)' : 'var(--gold-ink)'}">${short_ ? '−' + esc(short(short_)) : '+' + esc(short(left))}</text>
      <text x="${cx}" y="${h - 5}" text-anchor="middle" font-size="11.5" fill="var(--muted)">${esc(dateLabel(x.date).replace(/,? \d{4}$/, ''))}</text>
      <rect class="hit" x="${l + slot * i}" y="0" width="${slot}" height="${base}" fill="transparent" data-tip="${esc(`${dateLabel(x.date)} · pay ${plain(x.payMinor)} · to cover ${plain(x.totalMinor)} · ${short_ ? 'short ' + plain(short_) : plain(left) + ' left'}`)}"/></g>`; }).join('');
  return `<div class="legend small"><span><i style="background:var(--c1)"></i>Bills and spending money</span><span><i style="background:var(--c5)"></i>Left</span>${loads.some(x => x.totalMinor > x.payMinor) ? '<span><i style="background:var(--bad)"></i>Short</span>' : ''}</div>
  <svg class="chart amt" viewBox="0 0 ${w} ${h}" role="img" aria-label="What each coming payday covers"><line x1="${l}" x2="${w - r}" y1="${base}" y2="${base}" stroke="var(--line)"/>${bars}</svg>`;
}
function budgetRings(bva) {
  const rows = bva.rows.filter(r => r.budgetMinor).slice(0, 3);
  return `<div class="rings">${rows.map(r => { const used = Math.min(1, r.spentMinor / r.budgetMinor), c = 2 * Math.PI * 34, over = r.state === 'over', near = r.state === 'near';
    return `<figure class="ring" data-tip="${esc(`${r.name}: ${plain(r.spentMinor)} of ${plain(r.budgetMinor)}`)}"><svg viewBox="0 0 90 90" class="amt" role="img" aria-label="${esc(`${r.name}: ${pct(r.spentMinor, r.budgetMinor)}% used`)}"><circle cx="45" cy="45" r="34" fill="none" stroke="var(--track)" stroke-width="10"/>
      ${used > 0 ? `<circle cx="45" cy="45" r="34" fill="none" stroke="var(${over ? '--bad' : near ? '--c5' : '--c1'})" stroke-width="10" stroke-linecap="round" stroke-dasharray="${(used * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 45 45)"/>` : ''}
      <text x="45" y="50" text-anchor="middle" font-size="16" font-weight="750" fill="var(--ink)">${pct(r.spentMinor, r.budgetMinor)}%</text></svg><figcaption>${esc(r.name)}<span class="small muted">${over ? esc(short(-r.leftMinor)) + ' over' : esc(short(r.leftMinor)) + ' left'}</span></figcaption></figure>`; }).join('')}</div>`;
}
function owedBars(owed) {
  const max = Math.max(1, ...owed.map(o => o.owedMinor));
  return `<div class="hbars">${owed.slice(0, 5).map(o => `<div class="hbar" data-tip="${esc(`${o.account.name}: ${plain(o.owedMinor)}`)}"><span class="name">${esc(o.account.name)}</span><span class="track"><span class="fill" style="width:${(o.owedMinor / max * 100).toFixed(1)}%"></span></span><span class="amt num small">${esc(short(o.owedMinor))}</span></div>`).join('')}</div>`;
}

// ---------- budgets ----------
// ---------- pay plans ----------
// The plan: a month in pay periods (or by calendar month), each with its pay, what it covers and what is left.
// Nothing to approve or close: bills are paid with Pay, money sent to a person with Mark sent, pay with Mark received.
function planView() {
  const ws = W();
  if (route.id) { const c = F.byId(ws.cycles, route.id); if (c) return planDetail(c); }
  const clone = structuredClone(ws), nowM = F.planMonthOf(clone, today()), m = sessionStorage.getItem('fundit.month') || nowM, pl = F.planMonth(clone, m), t = pl.totals, word = pl.mode === 'month' ? 'month' : 'pay';
  const shift = n => F.monthKey(F.addMonthsClamped(m + '-01', n, 1)), short2 = d => esc(dateLabel(d).replace(/,? \d{4}$/, ''));
  const tag = k => k === 'debt' ? chip('loan', 'quiet') : k === 'card' ? chip('card', 'quiet') : k === 'saving' ? chip('savings', 'quiet') : '';
  const base = Math.max(t.incomeMinor, t.coversMinor, 1), seg = (v, c, l) => v > 0 ? `<span style="width:${(v / base * 100).toFixed(2)}%;background:var(${c})" data-tip="${esc(`${l}: ${plain(v)}`)}"></span>` : '';
  const head = `<div class="row between"><h1>Plan</h1><div class="row"><button class="btn sm" data-act="month" data-id="${shift(-1)}" aria-label="Previous month">‹</button><strong style="min-width:9em;text-align:center">${esc(monthName(m, true))}</strong><button class="btn sm" data-act="month" data-id="${shift(1)}" aria-label="Next month">›</button>${m !== nowM ? `<button class="btn sm" data-act="month" data-id="${nowM}">Today</button>` : ''}</div></div>`;
  const sum = `<section class="card mp-sum" style="margin-top:12px"><div class="mp-eq"><div><div class="label">Pay</div><div class="v amt">${money(t.incomeMinor)}</div></div><span class="op">−</span><div><div class="label">Covers</div><div class="v amt">${money(t.coversMinor)}</div></div><span class="op">=</span><div class="res ${t.leftMinor < 0 ? 'neg' : ''}"><div class="label">${t.leftMinor < 0 ? 'Short this month' : 'Left this month'}</div><div class="v amt">${money(Math.abs(t.leftMinor))}</div></div></div>
    <div class="mp-bar" role="img" aria-label="What the month's pay covers">${seg(t.billsMinor, '--c1', 'Bills')}${seg(t.savingMinor, '--c2', 'Saving up')}${seg(t.spendingMinor, '--c5', 'Spending money')}${t.leftMinor > 0 ? `<span class="left" style="width:${(t.leftMinor / base * 100).toFixed(2)}%"></span>` : ''}</div>
    <div class="legend small"><span><i style="background:var(--c1)"></i>Bills <b class="amt">${esc(short(t.billsMinor))}</b></span><span><i style="background:var(--c2)"></i>Saving up <b class="amt">${esc(short(t.savingMinor))}</b></span><span><i style="background:var(--c5)"></i>Spending money <b class="amt">${esc(short(t.spendingMinor))}</b></span><span><i style="background:var(--track-strong)"></i>Left <b class="amt">${esc(short(Math.max(0, t.leftMinor)))}</b></span></div>
    ${pl.mode === 'month' ? `<p class="small muted" style="margin:8px 0 0">${ws.settings.planBy === 'month' ? 'Planned by calendar month (Settings).' : 'Planned by calendar month, because no regular payday is set up. Add your income schedule to plan pay by pay.'}</p>` : ''}</section>`;
  const billRow = l => `<div class="mp-row ${l.paid ? 'done' : ''}"><span class="d">${short2(l.dueDate)}</span><span class="n">${esc(l.name)}${l.moved ? ` <span class="small ${l.late ? 'bad' : 'muted'}">moved here${l.late ? ', paid late' : ''}</span>` : ''}${l.savedBeforeMinor ? ` <span class="small muted">· ${esc(short(l.savedBeforeMinor))} saved earlier</span>` : ''}</span>${tag(l.kind)}<span class="a num amt">${money(l.amountMinor)}</span>
    ${l.paid ? chip('paid', 'good') : `<span class="row" style="gap:4px;flex-wrap:nowrap"><button class="btn sm" data-act="pay-bill" data-id="${l.occurrenceId}" aria-label="Pay ${esc(l.name)}">Pay</button><button class="btn sm ghost" data-act="line-menu" data-id="${l.occurrenceId}" aria-label="More for ${esc(l.name)}">⋯</button></span>`}</div>`;
  const period = p => {
    const bills = p.lines.filter(l => l.type === 'bill' && !l.recipientId), saving = p.lines.filter(l => l.type === 'saving'), spending = p.lines.filter(l => l.type === 'spending');
    const title = p.byMonth ? esc(monthName(p.start.slice(0, 7), true)) : `Payday ${short2(p.payday)}`;
    return `<section class="card pp ${p.current ? 'now' : ''}"><div class="pp-head"><div><h2>${title}</h2>${p.byMonth ? '' : `<div class="small muted">${short2(p.start)} – ${short2(p.end)}</div>`}</div>${p.current ? chip('now', '') : ''}</div>
      <div class="pp-sec">Pay</div>${p.income.length ? p.income.map(x => `<div class="mp-row"><span class="d">${short2(x.date)}</span><span class="n">${esc(x.name)}</span><span></span><span class="a num amt">${money(x.receivedMinor ?? x.expectedMinor ?? 0)}</span>${x.receivedMinor != null ? chip('received', 'good') : `<button class="btn sm" data-act="receive" data-id="${x.id}" aria-label="Mark received: ${esc(x.name)}, ${short2(x.date)}">Mark received</button>`}</div>`).join('') : '<p class="small muted">No pay expected in this period.</p>'}
      ${p.earlier.length ? `<div class="pp-sec bad">Still unpaid from earlier</div>${p.earlier.map(e => `<div class="mp-row"><span class="d">${short2(e.dueDate)}</span><span class="n">${esc(e.name)}</span><span></span><span class="a num amt">${money(e.leftMinor)}</span><span class="row" style="gap:4px;flex-wrap:nowrap"><button class="btn sm" data-act="pay-bill" data-id="${e.occurrenceId}" aria-label="Pay ${esc(e.name)}">Pay</button><button class="btn sm ghost" data-act="line-menu" data-id="${e.occurrenceId}" aria-label="More for ${esc(e.name)}">⋯</button></span></div>`).join('')}<p class="small muted" style="margin:2px 0 6px">Already counted in an earlier period.</p>` : ''}
      ${p.people.map(g => `<div class="pp-sec">Send to ${esc(g.name)}</div><div class="mp-row pp-person"><span class="n"><strong>${g.lines.length} item${g.lines.length === 1 ? '' : 's'}</strong>${!g.sent && g.unpaidMinor !== g.totalMinor ? ` <span class="small muted">${g.unpaidMinor < g.totalMinor ? 'part already paid' : 'includes the rest of split bills'}</span>` : ''}</span><span class="a num amt"><strong>${money(g.sent ? g.totalMinor : g.unpaidMinor)}</strong></span>${g.sent ? chip('sent', 'good') : `<button class="btn sm primary" data-act="send-person" data-id="${esc(p.payday + '|' + g.personId)}" aria-label="Mark sent to ${esc(g.name)}">Mark sent</button>`}</div>
        <details class="pp-items"><summary class="small muted">What's in it</summary>${g.lines.map(billRow).join('')}</details>`).join('')}
      ${bills.length ? `<div class="pp-sec">Bills</div>${bills.map(billRow).join('')}` : ''}
      ${saving.length ? `<div class="pp-sec">Saving up</div>${saving.map(l => `<div class="mp-row"><span class="d">${short2(l.dueDate)}</span><span class="n">${esc(l.name)} <span class="small muted">for ${esc(short(l.billMinor))} due ${short2(l.dueDate)}</span></span><span></span><span class="a num amt">${money(l.amountMinor)}</span><span></span></div>`).join('')}` : ''}
      ${spending.length ? `<div class="pp-sec">Spending money</div>${spending.map(l => `<div class="mp-row"><span class="d"></span><span class="n">${esc(l.name)} <span class="small muted">· ${esc(short(l.spentMinor))} spent so far this month</span></span><span></span><span class="a num amt">${money(l.amountMinor)}</span><span></span></div>`).join('')}` : ''}
      <div class="pp-foot ${p.leftMinor < 0 ? 'neg' : ''}"><span>${p.leftMinor < 0 ? 'Short' : word === 'pay' ? 'Left from this pay' : 'Left this month'}</span><strong class="amt">${money(Math.abs(p.leftMinor))}</strong></div>
      ${p.leftMinor < 0 ? `<p class="small muted" style="margin:6px 0 0">Tap ⋯ on a bill to move it to the next ${word === 'pay' ? 'pay' : 'month'}, change this time's amount, or skip it.</p>` : ''}</section>`;
  };
  const extra = `${pl.cardsWaiting.length ? `<section class="card" style="margin-top:12px"><h2>Card payments</h2><p class="small muted">The amount comes from each statement.</p>${pl.cardsWaiting.map(c => `<div class="mp-row"><span class="d">—</span><span class="n">${esc(c.name)}</span><span></span><span class="a small muted wait-note">no statement yet</span><a class="btn sm" href="#debt">Add statement</a></div>`).join('')}</section>` : ''}
    ${pl.unscheduled.length ? `<section class="card" style="margin-top:12px"><h2>When due not known</h2><p class="small muted">Not in the plan until its schedule is set.</p>${pl.unscheduled.map(u => `<div class="mp-row"><span class="d">—</span><a class="n" href="#bills/${u.obligationId}">${esc(u.name)}</a><span></span><span class="a num amt">${u.amountMinor == null ? '' : money(u.amountMinor)}</span><button class="btn sm" data-act="edit-bill" data-id="${u.obligationId}">Set schedule</button></div>`).join('')}</section>` : ''}`;
  const history = ws.cycles.length ? `<p class="small muted" style="margin-top:14px">Earlier pay plans: ${[...ws.cycles].sort((a, b) => b.start.localeCompare(a.start)).map(c => `<a href="#plan/${c.id}">${esc(dateLabel(c.start))}</a>`).join(' · ')} (history only)</p>` : '';
  const conv = ws.settings.flexibleConverted && !ws.settings.flexibleNoticeSeen ? `<div class="notice" style="margin-top:12px"><strong>Spending money now covers only what isn't a bill.</strong> Bills are planned on their own, so amounts typed as totals were reduced by the bills already in each category:
    <ul class="small" style="margin:6px 0">${ws.settings.flexibleConverted.map(c => `<li>${esc(c.name)}: ${money(c.fromMinor)} → ${c.toMinor ? money(c.toMinor) : 'none'} <span class="muted">(bills ${money(c.billsMinor)} a month)</span></li>`).join('')}</ul><button class="btn sm" data-act="flex-notice-ok">Got it</button></div>` : '';
  return `${head}${conv}${sum}<div class="pp-grid">${pl.periods.map(period).join('')}</div>${extra}${spendingEditor(ws, clone, m)}${history}`;
}
// Spending money: one monthly amount per category, for what is not a bill (fuel, groceries you buy yourself, eating out).
function spendingEditor(ws, clone, m) {
  const isPast = m < F.planMonthOf(clone, today()), plan = F.monthPlan(clone, m), flex = new Map(plan.flexible.map(f => [f.categoryId, f]));
  const cats = ws.categories.filter(c => c.kind === 'expense' && !c.archived).sort((a, b) => (flex.get(b.id)?.plannedMinor || 0) - (flex.get(a.id)?.plannedMinor || 0) || F.categoryLabel(ws, a.id).localeCompare(F.categoryLabel(ws, b.id)));
  const spentAll = F.flexibleSpending(clone, {from: m + '-01', to: F.monthEnd(m + '-01')});
  const row = c => { const f = flex.get(c.id), spent = spentAll[c.id] || 0, amt = f?.plannedMinor, over = amt != null && spent > amt;
    return `<div class="mp-flex ${amt ? 'has' : ''}"><div class="n"><strong>${esc(F.categoryLabel(ws, c.id))}</strong></div>
      <div class="in">${isPast ? (amt ? money(amt) : '—') : moneyInput('budget-' + c.id, amt ?? '', `data-budget="${c.id}" aria-label="Spending money for ${esc(c.name)}" placeholder="none"`)}</div>
      <div class="sp num"><span class="amt">${money(spent)}</span><span class="small muted">spent</span></div>
      <div class="pr">${amt ? `<div class="btrack" aria-hidden="true"><div class="bfill ${over ? 'over' : spent >= amt * 0.9 ? 'near' : ''}" style="width:${Math.min(100, spent / amt * 100).toFixed(1)}%"></div></div><span class="small ${over ? 'overtext' : 'muted'}">${over ? esc(short(spent - amt)) + ' over' : esc(short(amt - spent)) + ' left'}</span>` : spent ? chip('no amount set', 'quiet') : ''}</div></div>`; };
  const shown = cats.filter(c => flex.has(c.id) || spentAll[c.id]), rest = cats.filter(c => !flex.has(c.id) && !spentAll[c.id]);
  return `<section class="card" style="margin-top:12px"><div class="section-title" style="margin-top:0"><h2>Spending money</h2></div>
    <p class="small muted" style="margin:-4px 0 8px">A monthly amount for spending that isn't a bill: fuel, groceries you buy yourself, eating out. It is shared across the month's pay periods; what you record with + counts against it. Bill payments never do.${isPast ? '' : ' A change applies from this month on.'}</p>
    ${shown.map(row).join('') || '<p class="small muted">None set.</p>'}
    ${!isPast && rest.length ? `<details class="mp-more"><summary>Add spending money for another category (${rest.length})</summary>${rest.map(row).join('')}</details>` : ''}
    ${isPast ? '' : `<div class="row" style="margin-top:12px"><button class="btn primary" data-act="save-budgets" data-id="${m}">Save spending money</button><span class="small muted">Leave empty for none.</span></div>`}</section>`;
}
function planDetail(c) {
  const ws = W(), r = F.latestRevision(c);
  if (!r) return `<a href="#plan">← Plan</a><div class="card"><p>This plan has not been generated.</p><button class="btn primary" data-act="regen" data-id="${c.id}">Generate</button></div>`;
  const draft = r.status === 'draft', closed = c.status === 'closed', paying = !draft && !closed;
  const groups = [['Overdue', a => a.overdue], ['Essential', a => !a.overdue && a.priority === 'essential' && a.kind === 'bill'], ['Regular', a => !a.overdue && a.priority === 'normal' && a.kind === 'bill'], ['Optional', a => !a.overdue && a.priority === 'optional' && a.kind === 'bill'], ['Extras', a => a.kind === 'extra'], ['Rounding', a => a.kind === 'rounding']];
  const row = a => { const left = a.amountMinor - (a.executedMinor || 0);
    return `<tr><td><div class="title">${esc(a.name)}</div><div class="small muted">${a.dueDate ? 'Due ' + dateLabel(a.dueDate) : ''}${a.estimated ? ' · estimate' : ''}${a.beneficiaryId ? ' · for ' + nameOf(ws.people, a.beneficiaryId) : ''}${a.recipientId ? ' · send to ' + nameOf(ws.people, a.recipientId) : ''}${a.indivisible ? ' · pay in full' : ''}${a.carried ? ' · kept set aside after closing' : ''}${a.releasedMinor ? ' · released ' + money(a.releasedMinor) : ''}</div>${a.note ? `<div class="small muted">${esc(a.note.replace(/due (\d{4}-\d\d-\d\d)/, (m, d) => 'due ' + dateLabel(d)))}</div>` : ''}${a.earlierMinor ? `<div class="small muted">Plus ${money(a.earlierMinor)} set aside in an earlier plan</div>` : ''}</td>
    <td class="num">${money(a.requiredMinor ?? a.amountMinor)}</td>
    <td class="num">${draft && !a.executedMinor && a.kind !== 'rounding' ? moneyInput('alloc-' + a.id, a.amountMinor, `data-alloc="${a.id}" aria-label="Planned for ${esc(a.name)}"`) : money(a.amountMinor)}</td>
    ${draft ? '' : `<td class="num">${a.executedMinor ? money(a.executedMinor) : '—'}</td><td>${isBudgetLine(a) ? chip(F.openReserved(ws, a) > 0 ? 'used as you spend' : 'used up', 'quiet') : paying && F.openReserved(ws, a) > 0 ? `<button class="btn sm" data-act="exec" data-cycle="${c.id}" data-id="${a.id}">Mark paid</button>` : closed && a.carried && F.openReserved(ws, a) > 0 ? `<button class="btn sm" data-act="release" data-cycle="${c.id}" data-id="${a.id}">Release</button>` : a.executedMinor ? chip('paid') : ''}</td>`}</tr>`; };
  const gaps = r.unfunded.length || r.unresolved.length || r.inputs.incompleteCurrencies.length;
  return `<a href="#plan">← Plan</a>
  <div class="row between" style="margin-top:8px"><h1>${esc(c.label || 'Pay plan')} · ${dateLabel(c.start)} – ${dateLabel(c.end)}</h1>${chip(closed ? 'closed' : r.status, draft ? 'warn' : '')}</div>
  <div class="steps" style="margin:10px 0"><span ${draft ? 'aria-current="step"' : ''}>1 Draft</span><span ${r.status === 'approved' ? 'aria-current="step"' : ''}>2 Approved</span><span ${/paid/.test(r.status) && !closed ? 'aria-current="step"' : ''}>3 Paying</span><span ${closed ? 'aria-current="step"' : ''}>4 Closed</span><span class="muted" style="background:none">Version ${r.no}</span></div>
  <div class="grid">
    <div class="card stat"><div class="label">Money available</div><div class="value">${money(r.resourcesMinor)}</div><div class="small muted">Cash ${money(r.inputs.cashMinor)}${r.inputs.expectedIncomeMinor ? ` + expected pay ${money(r.inputs.expectedIncomeMinor)}` : ''}${r.inputs.reservedElsewhereMinor ? ` − set aside in other plans ${money(r.inputs.reservedElsewhereMinor)}` : ''}</div></div>
    <div class="card stat"><div class="label">Planned</div><div class="value">${money(r.allocatedMinor)}</div><div class="small muted">Needed ${money(r.requiredMinor)}</div></div>
    <div class="card stat ${r.shortfallMinor ? 'neg' : 'free'}"><div class="label">${r.shortfallMinor ? 'Short by' : 'Left over'}</div><div class="value">${money(r.shortfallMinor || r.leftoverMinor)}</div><div class="small muted">${r.shortfallMinor ? 'Nothing was dropped: the gaps are listed below' : 'Not set aside for anything'}</div></div>
  </div>
  ${r.unfunded.length ? `<div class="notice bad" style="margin-top:14px"><strong>Not fully covered:</strong><ul style="margin:6px 0 0;padding-left:20px">${r.unfunded.map(u => `<li>${esc(u.name)}: ${money(u.missingMinor)} short — ${esc(u.reason)}</li>`).join('')}</ul></div>` : ''}
  ${r.unresolved.length ? `<div class="notice" style="margin-top:10px"><strong>Unresolved (not in the totals):</strong><ul style="margin:6px 0 0;padding-left:20px">${r.unresolved.map(u => `<li>${esc(u.name)} — ${esc(u.reason)}</li>`).join('')}</ul></div>` : ''}
  ${r.carried?.length && !closed ? `<div class="notice" style="margin-top:10px"><strong>Already set aside in earlier plans</strong> (not counted again):<ul style="margin:6px 0 0;padding-left:20px">${r.carried.map(x => `<li>${esc(x.name)}, due ${dateLabel(x.dueDate)}: ${money(x.amountMinor)}</li>`).join('')}</ul></div>` : ''}
  ${r.inputs.incompleteCurrencies.length ? `<div class="notice" style="margin-top:10px">Accounts in ${esc(r.inputs.incompleteCurrencies.join(', '))} are not counted: add an exchange rate in Settings.</div>` : ''}
  <section class="card" style="margin-top:14px;overflow-x:auto"><table><thead><tr><th>Item</th><th class="num">Needed</th><th class="num">Planned</th>${draft ? '' : '<th class="num">Paid</th><th></th>'}</tr></thead><tbody>
  ${groups.map(([label, test]) => { const list = r.allocations.filter(test); return list.length ? `<tr class="plan-group"><td colspan="${draft ? 3 : 5}">${label}</td></tr>` + list.map(row).join('') : ''; }).join('')}
  ${r.allocations.length ? '' : `<tr><td colspan="5" class="muted">Nothing is due in this period.</td></tr>`}
  </tbody></table></section>
  ${moveSection(c, r)}
  ${r.packages.length ? `<section class="card" style="margin-top:14px"><h2>Transfers to make</h2><p class="small muted">Lines going to the same person or account, sent as one transfer.</p>${r.packages.map(p => `<div class="item"><div class="main"><div class="title">${p.recipientId ? nameOf(ws.people, p.recipientId) : nameOf(ws.accounts, p.accountId)}</div><div class="sub">${p.lines.length} line${p.lines.length > 1 ? 's' : ''} ${money(p.linesMinor)}${p.roundingMinor ? ` + rounding ${money(p.roundingMinor)}` : ''}</div></div><div class="num"><strong>${money(p.totalMinor)}</strong></div>${draft ? `<button class="btn sm" data-act="round" data-cycle="${c.id}" data-key="${esc(p.key)}">Round up</button>` : ''}</div>`).join('')}</section>` : ''}
  <div class="row" style="margin-top:16px">
    ${draft ? `<button class="btn" data-act="extra" data-id="${c.id}">Add an extra item</button><button class="btn" data-act="regen" data-id="${c.id}">Recalculate</button>${gaps ? `<label class="check"><input type="checkbox" id="ack"> I have seen the gaps above</label>` : ''}<button class="btn primary" data-act="approve" data-id="${c.id}">Approve plan</button>` : ''}
    ${paying ? `<button class="btn" data-act="revise" data-id="${c.id}">Revise plan</button><button class="btn" data-act="close-plan" data-id="${c.id}">Close plan</button>` : ''}
  </div>
  <p class="small muted">Approving a plan sets money aside; it never pays anything. Mark each line paid when you have actually paid it.</p>
  ${c.revisions.length > 1 ? `<details style="margin-top:10px"><summary>Earlier versions (${c.revisions.length - 1})</summary>${c.revisions.slice(0, -1).map(x => `<div class="item"><div class="main">Version ${x.no} · ${esc(x.status)}</div><div class="num">${money(x.allocatedMinor)}</div></div>`).join('')}</details>` : ''}`;
}
function moveSection(c, r) {
  const ws = W(), moves = F.accountMoves(ws, c.id); if (!moves.length) return '';
  const from = F.byId(ws.accounts, moves[0].fromAccountId), paying = r.status !== 'draft' && c.status !== 'closed';
  return `<section class="card" style="margin-top:14px"><h2>Money to move into your accounts</h2><p class="small muted">From ${esc(from?.name || 'your pay account')}, where your pay lands, to the accounts these lines are paid from.</p>
    ${moves.map(m => { const to = F.byId(ws.accounts, m.toAccountId); return `<div class="item"><div class="main"><div class="title">${esc(to.name)}${to.purpose ? ` <span class="small muted">· ${esc(to.purpose)}</span>` : ''}</div><div class="sub">${m.lines.map(l => esc(l.name)).join(', ')}${m.movedMinor ? ` · moved ${money(m.movedMinor)}` : ''}</div></div><div class="num"><strong>${money(m.leftMinor)}</strong></div>${paying && m.leftMinor ? `<button class="btn sm" data-act="move" data-cycle="${c.id}" data-id="${m.toAccountId}" data-amount="${m.leftMinor}">Record moved</button>` : m.leftMinor ? '' : chip('moved')}</div>`; }).join('')}</section>`;
}
function newPlanSheet() {
  const ws = structuredClone(W()), start = today();
  F.ensureIncome(ws, F.addDays(start, 60)); // on a copy, so opening the sheet changes nothing; read paydays from that copy
  const nextIncome = ws.incomeOccurrences.filter(o => o.date > start).sort((a, b) => a.date.localeCompare(b.date))[0];
  const end = nextIncome ? F.addDays(nextIncome.date, -1) : F.addDays(start, 14);
  const incomes = ws.incomeOccurrences.filter(o => !o.journalId && o.date <= end && o.date >= F.addDays(start, -10)).sort((a, b) => a.date.localeCompare(b.date));
  sheet({title: 'New pay plan', submit: 'Make the plan', body: `
    <p class="muted">Covers from today until the day before your next income. Change the dates if your pay period is different.</p>
    <div class="form">${field('Starts', dateInput('start', start))}${field('Ends', dateInput('end', end))}${field('Name (optional)', '<input name="label" placeholder="e.g. 15th pay">', 'wide')}</div>
    ${incomes.length ? `<h3>Income in this period</h3><p class="small muted">Tick what you have received and enter the actual amount. FundIt counts money once: received pay is already in your balance.</p>${incomes.map(o => { const s = F.byId(ws.incomeSources, o.sourceId); return `<div class="item"><label class="check main"><input type="checkbox" name="got-${o.id}"> ${esc(s?.name)} · ${dateLabel(o.date)}</label>${moneyInput('amt-' + o.id, o.expectedMinor ?? '')}</div>`; }).join('')}
      <label class="check"><input type="checkbox" name="forecast"> Also count expected pay not received yet</label>` : '<p class="small muted">No income is scheduled in this period; the plan uses the cash you have now.</p>'}`,
    async onSubmit(f) {
      const s = val(f, 'start'), e = val(f, 'end');
      const received = incomes.filter(o => f.elements['got-' + o.id].checked).map(o => ({key: o.key, amountMinor: readMoney(f, 'amt-' + o.id)}));
      const id = await act(d => {
        F.ensureIncome(d, e);
        for (const x of received) { const io = d.incomeOccurrences.find(y => y.key === x.key); F.receiveIncome(d, io.id, {amountMinor: x.amountMinor, date: io.date <= today() ? io.date : today()}); }
        const c = F.createCycle(d, {start: s, end: e, label: val(f, 'label')});
        F.generatePlan(d, c.id, {mode: f.elements.forecast?.checked ? 'forecast' : 'actual', asOf: today()});
        return c.id;
      });
      go('plan/' + id);
    }});
}

// ---------- bills ----------
const FREQS = [['monthly', 'Monthly'], ['semimonthly', 'Twice a month'], ['months', 'Every few months (e.g. every 2)'], ['quarterly', 'Quarterly (every 3 months)'], ['annual', 'Yearly'], ['dates', 'On set dates'], ['weekly', 'Weekly'], ['fortnightly', 'Every 2 weeks'], ['days', 'Every few days'], ['once', 'Once only'], ['', 'Not known yet']];
function billsView() {
  const ws = W();
  if (route.id) { const o = F.byId(ws.obligations, route.id); if (o) return billDetail(o); }
  const filter = sessionStorage.getItem('fundit.bills') || 'active', q = (sessionStorage.getItem('fundit.billq') || '').toLowerCase();
  const list = ws.obligations.filter(o => o.status === filter && F.currentVersion(o).schedule?.freq !== 'budget' && (!q || (o.name + ' ' + o.payee).toLowerCase().includes(q)));
  const nextOf = o => ws.occurrences.filter(x => x.obligationId === o.id && x.status !== 'cancelled' && (x.amountMinor == null || F.settledAmount(x) < x.amountMinor)).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  return `<div class="row between"><h1>Bills and commitments</h1><button class="btn primary" data-act="add-bill">Add a bill</button></div>
  <p class="small muted">Spending money for food, transport and other everyday spending is set on the <a href="#plan">Plan</a>.</p>
  <div class="row" style="margin:12px 0"><div class="tabs-inline">${[['active', 'Active'], ['suspended', 'Paused'], ['retired', 'Ended']].map(([k, l]) => `<button data-act="bill-filter" data-id="${k}" aria-pressed="${filter === k}">${l}</button>`).join('')}</div><input type="search" id="bill-search" placeholder="Search bills" value="${esc(q)}" aria-label="Search bills"></div>
  ${list.length ? `<div class="card list">${list.map(o => { const v = F.currentVersion(o), n = nextOf(o), st = n ? F.occurrenceState(ws, n) : null;
    return `<div class="item"><a class="main" href="#bills/${o.id}" style="text-decoration:none;color:inherit"><div class="title">${esc(o.name)}</div><div class="sub">${o.kind === 'card' ? 'From card statements' : esc(F.FREQ_LABEL[v.schedule?.freq] || 'When due not known')}${v.endDate ? ' · until ' + esc(monthName(v.endDate.slice(0, 7), true)) : ''}${v.priority !== 'normal' ? ' · ' + esc(v.priority) : ''}${n ? ' · next ' + dateLabel(n.dueDate) : ''}</div></a>${st ? stateChip(st) : ''}<div class="num">${v.amountMinor == null ? chip('unknown', 'warn') : money(v.amountMinor)}</div>${o.kind === 'card' ? '' : `<button class="btn sm" data-act="edit-bill" data-id="${o.id}" aria-label="Edit ${esc(o.name)}">Edit</button>`}</div>`; }).join('')}</div>`
    : `<div class="card empty"><h2>${filter === 'active' ? 'No bills yet' : 'Nothing here'}</h2>${filter === 'active' ? '<p>Add everything you pay: rent, utilities, tuition, support, insurance, subscriptions. Unknown amounts and dates are fine; they stay visible until you fill them in.</p><button class="btn primary" data-act="add-bill">Add a bill</button>' : ''}</div>`}`;
}
function billDetail(o) {
  const ws = W(), v = F.currentVersion(o), t = today();
  const occ = ws.occurrences.filter(x => x.obligationId === o.id).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const shown = [...occ.filter(x => x.dueDate < t).slice(-6), ...occ.filter(x => x.dueDate >= t).slice(0, 6)];
  return `<a href="#bills">← Bills</a><div class="row between" style="margin-top:8px"><h1>${esc(o.name)} ${chip(o.status === 'active' ? 'active' : o.status === 'suspended' ? 'paused' : 'ended', o.status === 'active' ? '' : 'quiet')}</h1>${o.kind === 'card' ? '<a class="btn primary" href="#debt">Add a statement</a>' : `<button class="btn primary" data-act="edit-bill" data-id="${o.id}">Edit</button>`}</div>
  <div class="card" style="margin-top:12px"><div class="grid">
    <div><div class="small muted">Amount</div><div>${v.amountMinor == null ? 'Not known yet' : money(v.amountMinor)} ${v.amountType !== 'fixed' ? chip(v.amountType, 'warn') : ''}</div></div>
    <div><div class="small muted">How often</div><div>${o.kind === 'card' ? 'From statements' : esc(F.FREQ_LABEL[v.schedule?.freq] || 'Not known yet')}${v.schedule?.anchor ? ' from ' + dateLabel(v.schedule.anchor) : ''}</div></div>
    <div><div class="small muted">Priority</div><div>${esc(v.priority)}${v.locked ? ' · pay in full' : ''}</div></div>
    <div><div class="small muted">Paid from / to</div><div>${o.fundingAccountId ? nameOf(ws.accounts, o.fundingAccountId) : 'Any account'}${o.payToAccountId ? ' → ' + nameOf(ws.accounts, o.payToAccountId) : ''}${o.recipientId ? ' · send to ' + nameOf(ws.people, o.recipientId) : ''}${o.beneficiaryId ? ' · for ' + nameOf(ws.people, o.beneficiaryId) : ''}</div></div>
    <div><div class="small muted">Money set aside</div><div>${v.funding?.mode === 'split' ? `A little every payday, over ${v.funding.parts} paydays before it is due` : 'All from the pay before it is due'}</div></div>
    ${o.kind === 'card' || !v.schedule?.freq || ['once', 'dates', 'budget'].includes(v.schedule.freq) ? '' : `<div><div class="small muted">Ends</div><div>${v.endDate ? `${dateLabel(v.endDate)} · ${F.paymentsLeft(ws, o)} payment${F.paymentsLeft(ws, o) === 1 ? '' : 's'} left` : 'No end date'} <button class="btn sm" data-act="end-bill" data-id="${o.id}">${v.endDate ? 'Change' : 'Set end'}</button></div></div>`}
  </div>${o.payee || o.notes ? `<p class="small muted">${esc([o.payee, o.notes].filter(Boolean).join(' · '))}</p>` : ''}</div>
  ${maturityNotice(F.maturityReviews(ws, t).find(r => r.obligationId === o.id))}
  <div class="section-title"><h2>Due dates</h2></div>
  <div class="card list">${shown.length ? shown.map(x => { const st = F.occurrenceState(ws, x), left = x.amountMinor == null ? null : x.amountMinor - F.settledAmount(x);
    return `<div class="item"><div class="main"><div class="title">${dateLabel(x.dueDate)}${x.periodStart ? ' (spending money)' : ''}</div><div class="sub">${stateChip(st)}${F.settledAmount(x) ? ' paid ' + money(F.settledAmount(x)) : ''}</div></div><div class="num">${x.amountMinor == null ? chip('unknown', 'warn') : money(x.amountMinor)}</div>
    ${st === 'cancelled' || st === 'settled' ? '' : `<button class="btn sm" data-act="set-amount" data-id="${x.id}">${x.amountMinor == null ? 'Set amount' : 'Actual amount'}</button>${left ? `<button class="btn sm" data-act="pay-bill" data-id="${x.id}">Pay</button>` : ''}<button class="btn sm danger" data-act="skip" data-id="${x.id}">Skip</button>`}</div>`; }).join('') : `<p class="muted">${v.schedule?.freq ? 'No due dates in range yet.' : 'Set how often this is due to see its dates. Until then it stays listed as unresolved.'}</p>`}</div>
  ${docsPanel('obligation', o)}
  <div class="row" style="margin-top:16px">
  ${o.status === 'active' ? `<button class="btn" data-act="bill-status" data-id="${o.id}" data-status="suspended">Pause</button><button class="btn danger" data-act="bill-status" data-id="${o.id}" data-status="retired">End this commitment</button>` : `<button class="btn" data-act="bill-status" data-id="${o.id}" data-status="active">Make active again</button>`}</div>`;
}
function maturityNotice(r) {
  if (!r) return '';
  return `<div class="notice" style="margin-top:12px"><strong>${esc(r.name)} ended on ${dateLabel(r.endDate)}.</strong> ${r.unpaidMinor ? `${money(r.unpaidMinor)} is still shown as unpaid (${r.unpaidCount} due date${r.unpaidCount > 1 ? 's' : ''}). Pay or skip it, or confirm it was settled another way.` : 'Check the final payment went through, then mark it finished.'}
    <div class="row" style="margin-top:8px"><button class="btn sm primary" data-act="matured" data-id="${r.obligationId}" data-unpaid="${r.unpaidMinor}">${r.unpaidMinor ? 'It was settled — mark finished' : 'Mark finished'}</button><a class="btn sm" href="#bills/${r.obligationId}">Review</a></div></div>`;
}
// One form to add or edit a bill. The essentials come first; the rest is under "More options".
const DAY_OPTS = [...Array.from({length: 31}, (_, k) => [String(k + 1), String(k + 1)]), ['last', 'Last day']];
const payPerMonth = () => { const ws = structuredClone(W()), from = today(), d = F.paydays(ws, F.addDays(from, 91)).filter(x => x >= from).length; return Math.max(1, Math.round(d / 3)); };
// Bills due less often than monthly are set aside a little every payday until they are due (e.g. quarterly: 6 paydays).
const autoParts = (freq, interval) => { const m = {quarterly: 3, annual: 12, months: Number(interval) || 1}[freq]; return m && m > 1 ? Math.min(26, m * payPerMonth()) : null; };
function billForm(o) {
  const ws = W(), v = o ? F.currentVersion(o) : {amountType: 'fixed', priority: 'normal', schedule: {freq: 'monthly', anchor: today()}};
  const sc = v.schedule || {}, next = o ? F.nextOpenDue(ws, o.id) : null, days = sc.days || [15, 'last'];
  const left = o ? F.paymentsLeft(ws, o) : null;
  return `<div class="form">
    ${field('Name', `<input name="name" required value="${esc(o?.name || '')}" placeholder="e.g. Rent">`, 'wide')}
    ${field('Amount', moneyInput('amount', v.amountMinor ?? ''))}
    ${field('Amount is', `<select name="amountType">${opts([['fixed', 'Fixed'], ['estimated', 'An estimate'], ['variable', 'Changes each time'], ['unknown', 'Not known yet']], v.amountType)}</select>`)}
    ${field('How often', `<select name="freq">${opts(FREQS, sc.freq || '')}</select>`)}
    <label class="field" data-show="months days"><span>Every how many ${sc.freq === 'days' ? 'days' : 'months'}</span><input name="interval" type="number" min="1" value="${esc(sc.interval || (sc.freq === 'months' ? 2 : 1))}"></label>
    <label class="field" data-show="monthly months quarterly annual weekly fortnightly days once"><span>${o ? 'Next due date' : 'First due date'}</span>${dateInput('anchor', next || sc.anchor || today())}</label>
    <label class="field" data-show="monthly months quarterly annual"><span>Due day each time</span><select name="day">${opts([['', 'Same day as that date'], ['last', 'Last day of the month']], sc.day === 'last' ? 'last' : '')}</select></label>
    <div class="field" data-show="semimonthly"><span>Due on these two days each month</span><div class="row"><select name="day1" aria-label="First due day">${opts(DAY_OPTS, String(days[0]))}</select><select name="day2" aria-label="Second due day">${opts(DAY_OPTS, String(days[1]))}</select></div></div>
    <div class="field wide" data-show="dates"><span>Due dates</span><div class="date-list">${(sc.freq === 'dates' ? sc.dates : ['']).map(d => `<input type="date" name="dates" value="${esc(d || '')}">`).join('')}<button type="button" class="btn sm" data-add-date>Add a date</button></div></div>
    <div class="field wide" data-show="monthly months quarterly annual weekly fortnightly days semimonthly"><span>Ends (loans, instalments, contracts)</span>
      <div class="row ends"><input type="date" name="endDate" value="${esc(v.endDate || '')}" aria-label="Last payment date"><span class="small muted">or</span><input name="paymentsLeft" type="number" min="1" max="600" placeholder="payments left" value="${left ?? ''}" aria-label="Payments left"><span class="small muted" data-end-note></span></div></div>
    ${field('Category', `<select name="categoryId">${catOpts('expense', o?.categoryId || 'cat-other')}</select>`)}
    <details class="wide more-opts"><summary>More options</summary><div class="form" style="padding:10px 0 0">
      ${field('Paid to (optional)', `<input name="payee" value="${esc(o?.payee || '')}" placeholder="Landlord, school, provider…">`)}
      ${field('Priority', `<select name="priority">${opts([['essential', 'Essential: fund first'], ['normal', 'Regular'], ['optional', 'Optional: can be reduced']], v.priority)}</select>`)}
      ${field('Set money aside', `<select name="fundMode">${opts([['due', 'All from the pay before it is due'], ['split', 'A little every payday until it is due']], v.funding?.mode || 'due')}</select>`)}
      ${field('Over how many paydays', `<input name="fundParts" type="number" min="1" max="26" value="${esc(v.funding?.parts || 2)}">`)}
      ${field('If it falls on a weekend', `<select name="adjust">${opts([['none', 'Keep the date'], ['previous', 'Pay the working day before'], ['next', 'Pay the next working day']], sc.adjust || 'none')}</select>`)}
      ${field('Usually paid from', `<select name="fundingAccountId">${accountOpts(a => true, o?.fundingAccountId || null, 'Any account')}</select>`)}
      ${field('Paid into one of your accounts (optional)', `<select name="payToAccountId">${accountOpts(a => ['credit', 'loan', 'custody'].includes(a.type), o?.payToAccountId || null, 'No — it is spending')}</select>`)}
      ${field('Who it is for (optional)', `<select name="beneficiaryId">${opts(ws.people.map(p => [p.id, p.name]), o?.beneficiaryId || null, {blank: 'Me / the household'})}</select>`)}
      ${field('Send the money to (optional)', `<select name="recipientId">${opts(ws.people.map(p => [p.id, p.name]), o?.recipientId || null, {blank: 'Pay it directly'})}</select>`)}
      <label class="check wide"><input type="checkbox" name="locked" ${v.locked ? 'checked' : ''}> Must be paid in full (never reduced in a plan)</label>
      ${field('Notes', `<input name="notes" value="${esc(o?.notes || '')}">`, 'wide')}
    </div></details>
    ${o ? `<div class="field wide"><span>Changes to the amount or schedule start</span><div class="row"><label class="check"><input type="radio" name="when" value="next" checked> ${next ? 'with the ' + esc(dateLabel(next)) + ' payment' : 'now'}</label><label class="check"><input type="radio" name="when" value="date"> from a date</label>${dateInput('from', next || today(), 'hidden aria-label="Changes start on"')}</div><span class="small muted">Payments already made or set aside keep their amounts. Name, category, accounts and people change everywhere at once.</span></div>` : ''}
  </div>`;
}
const readBillDetails = f => ({fundingAccountId: val(f, 'fundingAccountId') || null, payToAccountId: val(f, 'payToAccountId') || null, beneficiaryId: val(f, 'beneficiaryId') || null, recipientId: val(f, 'recipientId') || null});
function readSchedule(f) {
  const freq = val(f, 'freq'), adjust = val(f, 'adjust') || 'none';
  if (!freq) return null;
  if (freq === 'dates') { const dates = [...f.querySelectorAll('input[name="dates"]')].map(x => x.value).filter(Boolean).sort(); if (!dates.length) throw Error('Add at least one due date.'); return {freq, anchor: dates[0], dates, adjust}; }
  if (freq === 'semimonthly') { const d = ['day1', 'day2'].map(n => val(f, n) === 'last' ? 'last' : Number(val(f, n))); if (String(d[0]) === String(d[1])) throw Error('Choose two different days.'); return {freq, anchor: val(f, 'anchor') || today(), days: d, adjust}; }
  return {freq, anchor: val(f, 'anchor'), interval: Number(val(f, 'interval')) || 1, day: val(f, 'day') || undefined, adjust};
}
function readBill(f) {
  const amountType = val(f, 'amountType'), schedule = readSchedule(f);
  return {funding: val(f, 'fundMode') === 'split' ? {mode: 'split', parts: Number(val(f, 'fundParts')) || 2} : {mode: 'due'}, amountType, amountMinor: amountType === 'unknown' ? null : readMoney(f, 'amount'),
    priority: val(f, 'priority'), locked: f.elements.locked.checked, schedule, endDate: schedule && schedule.freq !== 'dates' && schedule.freq !== 'once' ? val(f, 'endDate') || null : null};
}
function wireBillForm(f) {
  const freqEl = f.elements.freq, mode = f.elements.fundMode, parts = f.elements.fundParts;
  let fundTouched = false; mode.addEventListener('change', () => { fundTouched = true; }); parts.addEventListener('input', () => { fundTouched = true; });
  const sync = () => {
    const fq = freqEl.value;
    for (const el of f.querySelectorAll('[data-show]')) el.hidden = !el.dataset.show.split(' ').includes(fq);
    const lab = f.querySelector('[data-show="months days"] span'); if (lab) lab.textContent = fq === 'days' ? 'Every how many days' : 'Every how many months';
    parts.closest('.field').hidden = mode.value !== 'split';
  };
  const autoFund = () => { if (fundTouched) return; const n = autoParts(freqEl.value, f.elements.interval.value); mode.value = n ? 'split' : 'due'; if (n) parts.value = n; sync(); };
  freqEl.addEventListener('change', () => { autoFund(); sync(); }); f.elements.interval.addEventListener('input', autoFund); mode.addEventListener('change', sync);
  f.querySelector('[data-add-date]').onclick = ev => { const i = document.createElement('input'); i.type = 'date'; i.name = 'dates'; ev.target.before(i); i.focus(); };
  // Ends: a last payment date, or the number of payments left (works out the date).
  const note = f.querySelector('[data-end-note]'), endEl = f.elements.endDate, leftEl = f.elements.paymentsLeft;
  const fromLeft = () => { const n = Number(leftEl.value); if (!n) { note.textContent = ''; return; }
    try { const sch = readSchedule(f); const d = F.scheduleDates({...sch}, today(), F.addDays(today(), 40 * n + 400)); if (d.length >= n) { endEl.value = d[n - 1].nominal; note.textContent = 'last payment ' + dateLabel(endEl.value); } } catch { note.textContent = ''; } };
  const fromEnd = () => { if (!endEl.value) { leftEl.value = ''; note.textContent = ''; return; } try { const sch = readSchedule(f); const n = F.scheduleDates(sch, today(), endEl.value).length; leftEl.value = n || ''; note.textContent = n ? `${n} payment${n === 1 ? '' : 's'} left` : 'already ended'; } catch {} };
  leftEl.addEventListener('input', fromLeft); endEl.addEventListener('change', fromEnd); if (endEl.value) fromEnd();
  for (const r of f.querySelectorAll('input[name="when"]')) r.addEventListener('change', () => { f.elements.from.hidden = f.querySelector('input[name="when"]:checked').value !== 'date'; });
  sync();
}
function billEditSheet(id) {
  const o = F.byId(W().obligations, id);
  const f = sheet({title: 'Edit ' + o.name, wide: true, body: billForm(o), submit: 'Save changes', async onSubmit(f) {
    const b2 = readBill(f), terms = JSON.stringify({...b2, endDate: null});
    const when = f.querySelector('input[name="when"]:checked')?.value, from = when === 'date' ? val(f, 'from') : F.nextOpenDue(W(), id) || today();
    await act(d => {
      F.updateObligationDetails(d, id, {...readBillDetails(f), name: val(f, 'name'), payee: val(f, 'payee'), categoryId: val(f, 'categoryId'), notes: val(f, 'notes')});
      if (terms !== f.dataset.terms) F.reviseObligation(d, id, {...b2, endDate: F.currentVersion(F.byId(d.obligations, id)).endDate, from});
      if ((b2.endDate || null) !== (F.currentVersion(F.byId(d.obligations, id)).endDate || null)) F.setObligationEnd(d, id, b2.endDate);
    }, 'Saved.');
  }});
  wireBillForm(f);
  try { f.dataset.terms = JSON.stringify({...readBill(f), endDate: null}); } catch { f.dataset.terms = ''; }
}

// ---------- activity ----------
function activityView() {
  const ws = W(), q = (sessionStorage.getItem('fundit.q') || '').toLowerCase();
  const acctName = j => { const ids = j.postings.filter(p => p.l.startsWith('acct:')).map(p => F.byId(ws.accounts, p.l.slice(5))?.name).filter(Boolean); return ids.join(' → '); };
  const amountOf = j => { const p = j.postings.filter(x => x.l.startsWith('acct:') && !(x.cur && x.cur !== j.currency)); const a = p[0]; if (!a) return F.sum(j.postings.map(x => x.d)); const acc = F.byId(ws.accounts, a.l.slice(5)); return ['transfer', 'card-payment', 'loan-payment', 'loan-draw'].includes(j.type) ? Math.max(a.d, a.c) : (F.isLiability(acc) ? a.c - a.d : a.d - a.c) * (F.isLiability(acc) ? -1 : 1); };
  const list = [...ws.journals].filter(j => j.type !== 'opening' && (!q || (j.memo + ' ' + acctName(j) + ' ' + (JOURNAL_LABEL[j.type] || '')).toLowerCase().includes(q))).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).slice(0, 300);
  return `<div class="row between"><h1>Activity</h1><div class="row"><button class="btn primary" data-act="add-entry" data-kind="expense">Add entry</button><button class="btn" data-act="import">Import a CSV</button></div></div>
  <input type="search" id="act-search" placeholder="Search entries" value="${esc(q)}" aria-label="Search entries" style="margin:12px 0;width:min(420px,100%)">
  ${list.length ? `<div class="card list">${list.map(j => { const amt = amountOf(j), neutral = ['transfer', 'card-payment', 'loan-payment', 'loan-draw', 'reimburse'].includes(j.type);
    return `<div class="item"><div class="main"><div class="title">${esc(j.memo || JOURNAL_LABEL[j.type])}</div><div class="sub">${dateLabel(j.date)} · ${esc(JOURNAL_LABEL[j.type] || j.type)}${acctName(j) ? ' · ' + esc(acctName(j)) : ''}${j.categoryId && !neutral ? ' · ' + catName(j.categoryId) : ''}</div></div>${j.reversedBy ? chip('reversed', 'quiet') : ''}<div class="num">${neutral ? money(amt) : money(amt, {sign: true})}</div>${editableEntry(ws, j) ? `<button class="btn sm" data-act="edit-entry" data-id="${j.id}" aria-label="Edit ${esc(j.memo)}">Edit</button>` : ''}${j.reversedBy || j.reversalOf ? '' : `<button class="btn sm" data-act="reverse" data-id="${j.id}" aria-label="Reverse ${esc(j.memo)}">Reverse</button>`}</div>`; }).join('')}</div>`
    : `<div class="card empty"><h2>No entries ${q ? 'match' : 'yet'}</h2><p>Add expenses as they happen, or import a CSV from your bank.</p></div>`}`;
}
// Quick add: the phone-first way to record spending. Amount first (number pad), then one tap each for category and account.
// Categories and accounts you use most come first; the last account used is preselected. Other entry types use the full form.
function usage(ws, days = 120) {
  const since = F.addDays(today(), -days), cats = {}, accts = {}, used = {};
  for (const j of ws.journals) if (j.date >= since && !j.reversedBy && !j.reversalOf && j.type !== "opening") {
    if (j.categoryId) { cats[j.categoryId] = (cats[j.categoryId] || 0) + 1; used[j.categoryId] = true; }
    if (j.accountId) accts[j.accountId] = (accts[j.accountId] || 0) + 1;
  }
  for (const o of ws.obligations) if (o.status === 'active' && o.categoryId) cats[o.categoryId] = (cats[o.categoryId] || 0) + .5;
  return {cats, accts, used};
}
// A plain expense, income or transfer can be corrected: the original is reversed on its own date and the corrected one recorded.
function editableEntry(ws, j) {
  if (!['expense', 'card-purchase', 'income', 'transfer'].includes(j.type) || j.reversedBy || j.reversalOf) return false;
  if (j.postings.filter(p => p.l.startsWith('exp:')).length > 1 || j.postings.some(p => p.cur && p.cur !== j.currency)) return false;
  if (ws.occurrences.some(o => o.settlements?.some(st => st.journalId === j.id && !st.auto)) || ws.incomeOccurrences.some(o => o.journalId === j.id)) return false;
  return true;
}
function entryParts(j) {
  const exp = j.postings.find(p => p.l.startsWith('exp:')), inc = j.postings.find(p => p.l.startsWith('inc:')), accts = j.postings.filter(p => p.l.startsWith('acct:'));
  const kind = j.type === 'income' ? 'income' : j.type === 'transfer' ? 'transfer' : 'expense', amountMinor = exp ? exp.d - exp.c : inc ? inc.c - inc.d : accts.find(p => p.d)?.d;
  return {kind, amountMinor, categoryId: exp ? exp.l.slice(4) : inc ? inc.l.slice(4) : null, accountId: j.accountId || accts.find(p => kind === 'income' ? p.d : p.c)?.l.slice(5), toId: kind === 'transfer' ? accts.find(p => p.d)?.l.slice(5) : null};
}
function quickAddSheet(kind = 'expense', edit = null) {
  const ws = W(), was = edit ? entryParts(edit) : null; if (was) kind = was.kind;
  if (!ws.accounts.some(a => !a.archived)) { toast('Add an account first.'); return accountSheet(); }
  const u = usage(ws), byUse = (list, counts) => [...list].sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0));
  const remembered = (() => { try { return localStorage.getItem('fundit.lastAccount'); } catch { return null; } })();
  const accts = k => byUse(ws.accounts.filter(a => !a.archived && (k === 'expense' ? a.type !== 'loan' && a.type !== 'asset' : k === 'income' ? !F.isLiability(a) && a.type !== 'asset' : a.type !== 'asset')), u.accts);
  const pickAcct = list => (list.find(a => a.id === remembered) || list[0])?.id;
  const cats = k => byUse(ws.categories.filter(c => c.kind === k && !c.archived), u.cats);
  const chips = (name, items, selected, more = 0) => `<div class="qa-chips" role="radiogroup">${items.map((x, i) => `<label class="qa-chip${more && i >= more ? ' extra' : ''}"><input type="radio" name="${name}" value="${x.id}" ${x.id === selected ? 'checked' : ''}><span>${esc(x.name)}</span></label>`).join('')}${more && items.length > more ? `<button type="button" class="qa-chip more" data-more>More…</button>` : ''}</div>`;
  const yesterday = F.addDays(today(), -1);
  const f = sheet({title: edit ? 'Edit entry' : 'Quick add', submit: 'Add', body: `
    ${edit ? '' : ''}<div class="qa-kinds" role="radiogroup" aria-label="Kind of entry"${edit ? ' hidden' : ''}>${[['expense', 'Spent'], ['income', 'Received'], ['transfer', 'Moved']].map(([k, l]) => `<label><input type="radio" name="kind" value="${k}" ${k === kind ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <label class="qa-amount"><span class="cur" aria-hidden="true">${esc(F.formatMoney(0, cur()).replace(/[\d.,\s]/g, ''))}</span><input name="amount" inputmode="decimal" autocomplete="off" placeholder="0" aria-label="Amount" required value="${was?.amountMinor ? (was.amountMinor / 10 ** F.minorDigits(cur())).toFixed(F.minorDigits(cur())) : ''}"></label>
    <div data-for="expense"><div class="qa-label">Category</div>${chips('categoryId', cats('expense'), was?.kind === 'expense' ? was.categoryId : cats('expense').find(c => u.used[c.id])?.id, was ? 99 : 8)}</div>
    <div data-for="income"><div class="qa-label">Category</div>${chips('incomeCategoryId', cats('income'), was?.kind === 'income' ? was.categoryId : cats('income').find(c => u.used[c.id])?.id || cats('income')[0]?.id)}</div>
    <div data-for="expense"><div class="qa-label">Paid from</div>${chips('accountId', accts('expense'), was?.kind === 'expense' ? was.accountId : pickAcct(accts('expense')))}</div>
    <div data-for="income"><div class="qa-label">Into</div>${chips('incomeAccountId', accts('income'), was?.kind === 'income' ? was.accountId : pickAcct(accts('income')))}</div>
    <div data-for="transfer"><div class="qa-label">From</div>${chips('fromId', accts('transfer'), was?.kind === 'transfer' ? was.accountId : pickAcct(accts('transfer')))}<div class="qa-label">To</div>${chips('toId', accts('transfer'), was?.kind === 'transfer' ? was.toId : accts('transfer').find(a => a.id !== pickAcct(accts('transfer')))?.id)}</div>
    <input name="memo" class="qa-memo" placeholder="Note (optional)" autocomplete="off" value="${esc(edit?.memo || '')}">
    <div class="qa-dates" role="radiogroup" aria-label="Date"><label><input type="radio" name="when" value="${today()}" ${!edit || edit.date === today() ? 'checked' : ''}><span>Today</span></label><label><input type="radio" name="when" value="${yesterday}" ${edit?.date === yesterday ? 'checked' : ''}><span>Yesterday</span></label><label class="qa-other"><input type="radio" name="when" value="other" ${edit && edit.date !== today() && edit.date !== yesterday ? 'checked' : ''}><span>Other day</span></label>${dateInput('date', edit?.date || today(), edit && edit.date !== today() && edit.date !== yesterday ? 'aria-label="Date"' : 'hidden aria-label="Date"')}</div>
    ${edit ? '<p class="small muted">Saving replaces the entry: the original is reversed on its own date and the corrected one is recorded.</p>' : '<button type="button" class="linklike small" data-full>Card payment, loan, refund, someone paid for me…</button>'}`,
    async onSubmit(f) {
      const k = f.elements.kind.value, date = f.elements.when.value === 'other' ? val(f, 'date') : f.elements.when.value, amountMinor = readMoney(f, 'amount'), memo = val(f, 'memo');
      const pick = n => f.querySelector(`input[name="${n}"]:checked`)?.value;
      let label = '';
      await act(d => {
        if (edit) F.reverseJournal(d, edit.id, {date: edit.date, memo: 'Corrected: ' + (edit.memo || edit.type)});
        if (k === 'expense') { const c = pick('categoryId'), a = pick('accountId'); if (!c) throw Error('Tap a category.'); if (!a) throw Error('Choose the account you paid from.'); F.recordExpense(d, {date, accountId: a, amountMinor, categoryId: c, memo: memo || F.byId(d.categories, c)?.name || 'Expense'}); label = F.byId(d.categories, c)?.name; try { localStorage.setItem('fundit.lastAccount', a); } catch {} }
        else if (k === 'income') { const a = pick('incomeAccountId'); F.recordIncome(d, {date, accountId: a, amountMinor, categoryId: pick('incomeCategoryId'), memo: memo || 'Income'}); label = 'income'; }
        else { const from = pick('fromId'), to = pick('toId'); if (!from || !to || from === to) throw Error('Choose two different accounts.'); F.recordTransfer(d, {date, fromId: from, toId: to, amountMinor, memo: memo || 'Transfer'}); label = 'moved'; }
      });
      toast(`${edit ? 'Saved' : 'Added'} ${plain(amountMinor)}${label ? ' · ' + label : ''}`);
    }});
  const sync = () => { const k = f.elements.kind.value; for (const el of f.querySelectorAll('[data-for]')) el.hidden = el.dataset.for !== k; f.querySelector('[data-submit]').textContent = edit ? 'Save changes' : {expense: 'Add expense', income: 'Add income', transfer: 'Move money'}[k]; };
  for (const r of f.querySelectorAll('input[name="kind"]')) r.addEventListener('change', sync); sync();
  for (const r of f.querySelectorAll('input[name="when"]')) r.addEventListener('change', () => { f.elements.date.hidden = f.elements.when.value !== 'other'; if (!f.elements.date.hidden) f.elements.date.focus(); });
  f.addEventListener('change', () => { f.querySelector('[data-error]').hidden = true; });
  for (const m of f.querySelectorAll('[data-more]')) m.onclick = () => { m.closest('.qa-chips').classList.add('open'); m.remove(); };
  if (!edit) f.querySelector('[data-full]').onclick = () => { $('#sheet').close(); entrySheet(f.elements.kind.value === 'transfer' ? 'transfer' : f.elements.kind.value); };
  if (!edit) setTimeout(() => f.elements.amount.focus(), 50);
}
function entrySheet(kind = 'expense') {
  const ws = W();
  if (!ws.accounts.some(a => !a.archived)) { toast('Add an account first.'); return accountSheet(); }
  const kinds = [['expense', 'Expense'], ['income', 'Income'], ['transfer', 'Move money between my accounts (incl. lending and collecting)'], ['payment', 'Pay a card or loan'], ['advanced', 'Someone paid for me'], ['reimburse', 'I paid someone back'], ['refund', 'Refund']];
  const f = sheet({title: 'Add an entry', submit: 'Add', body: `
    ${field('What happened', `<select name="kind">${opts(kinds, kind)}</select>`)}
    <div class="form">
      ${field('Date', dateInput('date'))}
      ${field('Amount', moneyInput('amount', '', 'required'))}
      ${field('Description', '<input name="memo" placeholder="e.g. Groceries">', 'wide')}
      <div data-for="expense refund" class="wide form" style="padding:0">${field('Account', `<select name="accountId">${accountOpts(a => a.type !== 'loan')}</select>`)}${field('Category', `<select name="categoryId">${catOpts('expense', 'cat-food')}</select>`)}</div>
      <div data-for="income" class="wide form" style="padding:0">${field('Into account', `<select name="incomeAccountId">${accountOpts(a => !F.isLiability(a))}</select>`)}${field('Category', `<select name="incomeCategoryId">${catOpts('income', 'cat-other-income')}</select>`)}</div>
      <div data-for="transfer payment" class="wide form" style="padding:0">${field('From', `<select name="fromId">${accountOpts(a => true)}</select>`)}${field('To', `<select name="toId">${accountOpts(a => true)}</select>`)}</div>
      <div data-for="payment" class="wide form" style="padding:0">${field('Of which interest (loans)', moneyInput('interest'))}</div>
      <div data-for="advanced reimburse" class="wide form" style="padding:0">${field('Person', `<select name="personId">${opts(ws.people.map(p => [p.id, p.name]), null, {blank: ws.people.length ? '' : 'Add people in Accounts first'})}</select>`)}</div>
      <div data-for="reimburse" class="wide form" style="padding:0">${field('Paid from', `<select name="reimburseAccountId">${accountOpts(a => !F.isLiability(a))}</select>`)}</div>
      <div data-for="advanced" class="wide form" style="padding:0">${field('Category', `<select name="advancedCategoryId">${catOpts('expense', 'cat-food')}</select>`)}</div>
    </div>
    <details data-for="expense"><summary>Split across categories</summary><p class="small muted">Leave empty for one category. Split amounts must add up to the amount above.</p>${[1, 2, 3].map(i => `<div class="row"><select name="split-cat-${i}">${catOpts('expense', '')}</select>${moneyInput('split-amt-' + i)}</div>`).join('')}</details>`,
    async onSubmit(f) {
      const k = val(f, 'kind'), date = val(f, 'date'), amountMinor = readMoney(f, 'amount'), memo = val(f, 'memo');
      await act(d => {
        if (k === 'expense') {
          const splits = [1, 2, 3].map(i => ({categoryId: val(f, 'split-cat-' + i), amountMinor: F.parseMoney(val(f, 'split-amt-' + i), cur())})).filter(s => s.amountMinor);
          if (splits.length && F.sum(splits.map(s => s.amountMinor)) !== amountMinor) throw Error('The split amounts must add up to the total.');
          F.recordExpense(d, {date, accountId: val(f, 'accountId'), amountMinor, categoryId: val(f, 'categoryId'), memo: memo || 'Expense', splits: splits.length ? splits : null});
        } else if (k === 'income') F.recordIncome(d, {date, accountId: val(f, 'incomeAccountId'), amountMinor, categoryId: val(f, 'incomeCategoryId'), memo: memo || 'Income'});
        else if (k === 'transfer') F.recordTransfer(d, {date, fromId: val(f, 'fromId'), toId: val(f, 'toId'), amountMinor, memo: memo || 'Transfer'});
        else if (k === 'payment') {
          const to = F.account(d, val(f, 'toId'));
          if (to.type === 'loan') { const interest = readMoney(f, 'interest', {required: false}) || 0; if (interest > amountMinor) throw Error('Interest cannot exceed the payment.'); F.recordLoanPayment(d, {date, fromId: val(f, 'fromId'), loanId: to.id, principalMinor: amountMinor - interest, interestMinor: interest, memo: memo || 'Loan payment'}); }
          else if (to.type === 'credit') F.recordTransfer(d, {date, fromId: val(f, 'fromId'), toId: to.id, amountMinor, memo: memo || 'Card payment'});
          else throw Error('Choose a card or loan account under To.');
        } else if (k === 'advanced') F.recordAdvanced(d, {date, personId: val(f, 'personId'), amountMinor, categoryId: val(f, 'advancedCategoryId'), memo: memo || 'Paid by someone else'});
        else if (k === 'reimburse') F.recordReimbursement(d, {date, personId: val(f, 'personId'), accountId: val(f, 'reimburseAccountId'), amountMinor, memo: memo || 'Paid back'});
        else if (k === 'refund') F.recordRefund(d, {date, accountId: val(f, 'accountId'), amountMinor, categoryId: val(f, 'categoryId'), memo: memo || 'Refund'});
      }, 'Added.');
    }});
  const sync = () => { const k = f.elements.kind.value; for (const el of f.querySelectorAll('[data-for]')) el.hidden = !el.dataset.for.split(' ').includes(k); };
  f.elements.kind.addEventListener('change', sync); sync();
  // Paying a loan with a known rate: suggest this month's interest (you can change it to match the statement).
  const suggest = () => { if (f.elements.kind.value !== 'payment' || f.elements.interest.dataset.touched) return; const to = F.byId(W().accounts, f.elements.toId.value), i = to && F.loanInterestFor(W(), to.id);
    if (i != null) { const amt = F.parseMoney(val(f, 'amount') || '0', to.currency) || 0; f.elements.interest.value = ((amt ? Math.min(amt, i) : i) / 10 ** F.minorDigits(to.currency)).toFixed(F.minorDigits(to.currency)); } };
  for (const n of ['toId', 'amount', 'kind']) f.elements[n].addEventListener('change', suggest);
  f.elements.interest.addEventListener('input', () => { f.elements.interest.dataset.touched = '1'; });
}
// Import a FundIt workbook (.xlsx): read here, preview, then add.
function profileImportSheet() {
  let input = null, preview = null;
  const f = sheet({title: 'Import a FundIt workbook', submit: 'Import', wide: true, body: `
    <p class="muted">Choose an Excel workbook in the FundIt import format. Nothing is added until you press Import.</p>
    <div class="row"><button class="btn" type="button" data-pick>Choose workbook…</button><a class="btn" href="./FundIt-import-template.xlsx" download>Blank template</a></div><div data-preview aria-live="polite"></div>`,
    async onSubmit() {
      if (!input) throw Error('Choose a workbook first.');
      if (preview.errors.length) throw Error('This workbook can’t be imported: ' + preview.errors[0]);
      if (!preview.rows.some(r => r.action === 'create')) throw Error('Nothing new to import.');
      const r = await act(d => importProfile(d, input));
      const n = r.rows.filter(x => x.action === 'create').length, bad = r.rows.filter(x => x.action === 'error').length;
      toast(`Imported ${n} item${n === 1 ? '' : 's'}${bad ? `; ${bad} row${bad === 1 ? '' : 's'} with problems left out` : ''}.`);
    }});
  const show = html => { f.querySelector('[data-preview]').innerHTML = html; };
  f.querySelector('[data-pick]').onclick = () => pickFile('.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', async file => {
    show('<p class="muted">Reading…</p>');
    try {
      const book = await readXlsx(await file.arrayBuffer());
      input = {sheets: Object.fromEntries(Object.entries(book).map(([k, rows]) => [k, sheetObjects(rows, normaliseHeader)]))};
      preview = analyseProfile(structuredClone(W()), input);
    } catch (e) { input = null; show(`<div class="notice bad">${esc(e.message || String(e))}</div>`); return; }
    const label = {create: 'Add', existing: 'Already in FundIt', skip: 'Not imported', error: 'Problem'};
    const order = ['Categories', 'Accounts', 'People', 'Income', 'Bills', 'Budgets'];
    show(`<p class="small muted">${esc(file.name)}${preview.manifest.as_of ? ' · as of ' + esc(String(preview.manifest.as_of).slice(0, 10)) : ''}</p>
      ${preview.errors.length ? `<div class="notice bad"><strong>Can’t import:</strong><ul style="margin:6px 0 0;padding-left:20px">${preview.errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>` : ''}
      ${preview.warnings.map(w => `<div class="notice">${esc(w)}</div>`).join('')}
      ${preview.errors.length ? '' : `<table><thead><tr><th>Sheet</th><th class="num">Add</th><th class="num">Already in FundIt</th><th class="num">Not imported</th><th class="num">Problems</th></tr></thead><tbody>
        ${order.filter(sname => preview.counts[sname]).map(sname => { const c = preview.counts[sname]; return `<tr><td>${sname}</td><td class="num">${c.create}</td><td class="num">${c.existing}</td><td class="num">${c.skip}</td><td class="num">${c.error ? `<strong class="overtext">${c.error}</strong>` : 0}</td></tr>`; }).join('')}</tbody></table>
      ${order.filter(sname => preview.rows.some(r => r.sheet === sname)).map(sname => `<details ${preview.rows.some(r => r.sheet === sname && (r.action === 'error')) ? 'open' : ''}><summary>${sname}</summary><div class="list">${preview.rows.filter(r => r.sheet === sname).map(r => `<div class="item"><div class="main"><div class="title">${esc(r.name || r.id)} <span class="small muted">${esc(r.id)}</span></div>${r.notes.length ? `<div class="sub">${r.notes.map(esc).join(' ')}</div>` : ''}</div>${chip(label[r.action], r.action === 'error' ? 'bad' : r.action === 'create' ? '' : 'quiet')}</div>`).join('')}</div></details>`).join('')}`}`);
  });
}
function importSheet() {
  let preview = null, accountId = null, hash = '';
  const f = sheet({title: 'Import a CSV', submit: 'Import selected rows', wide: true, body: `
    <p class="muted">Columns needed: date, description and amount (negative for money out). Nothing is added until you confirm.</p>
    <div class="form">${field('Account', `<select name="accountId">${accountOpts(a => a.type !== 'loan')}</select>`)}${field('Date column', '<input name="cDate" type="number" min="1" value="1">')}${field('Description column', '<input name="cDesc" type="number" min="1" value="2">')}${field('Amount column', '<input name="cAmt" type="number" min="1" value="3">')}
    <label class="check"><input type="checkbox" name="header" checked> First row is a header</label><button class="btn" type="button" data-pick>Choose CSV file…</button></div><div data-preview></div>`,
    async onSubmit() {
      if (!preview) throw Error('Choose a CSV file first.');
      const n = await act(d => F.commitCsv(d, preview, {accountId, sourceHash: hash}));
      toast(n ? `Imported ${n} entr${n === 1 ? 'y' : 'ies'}.` : 'Nothing new to import.');
    }});
  f.querySelector('[data-pick]').onclick = () => pickFile('.csv,text/csv', async file => {
    const text = await file.text(); hash = String(text.length) + ':' + file.name; accountId = val(f, 'accountId');
    preview = F.previewCsv(W(), text, {accountId, hasHeader: f.elements.header.checked, map: {date: Number(val(f, 'cDate')) - 1, description: Number(val(f, 'cDesc')) - 1, amount: Number(val(f, 'cAmt')) - 1}});
    const box = f.querySelector('[data-preview]');
    box.innerHTML = `<p><strong>${preview.filter(r => r.include).length}</strong> new · ${preview.filter(r => r.duplicate).length} duplicates · ${preview.filter(r => r.problem).length} not readable</p><div style="max-height:40dvh;overflow:auto"><table><thead><tr><th></th><th>Date</th><th>Description</th><th class="num">Amount</th><th>Note</th></tr></thead><tbody>${preview.map((r, i) => `<tr><td><input type="checkbox" data-row="${i}" ${r.include ? 'checked' : ''} ${r.problem || r.duplicate === 'Already imported' ? 'disabled' : ''} aria-label="Import row ${r.row}"></td><td>${esc(r.date || '')}</td><td>${esc(r.description)}</td><td class="num">${r.amountMinor == null ? '' : money(r.amountMinor, {sign: true})}</td><td>${esc(r.problem || r.duplicate)}</td></tr>`).join('')}</tbody></table></div>`;
    box.querySelectorAll('[data-row]').forEach(cb => cb.onchange = () => { preview[cb.dataset.row].include = cb.checked; });
  });
}

// ---------- documents and key terms ----------
// Files stay in KeepIt (the suite hands FundIt window.fundItKeepItLinks); FundIt stores only links and typed key terms.
const keepIt = () => { const l = window.fundItKeepItLinks; if (!l) throw Error('Open FundIt from the suite with KeepIt connected to attach documents.'); return l; };
const SUGGEST = {
  loan: {facts: ['Interest rate (% a year)', 'Term', 'Monthly amortization', 'Lender contact', 'Collateral'], dates: ['Maturity date', 'Rate repricing date', 'Next payment date']},
  credit: {facts: ['Interest rate (% a month)', 'Statement day', 'Due day', 'Customer service'], dates: ['Card expiry', 'Annual fee date']},
  asset: {facts: ['Purchase price', 'Purchase date', 'Title or plate (last digits)', 'Insurer'], dates: ['Insurance renewal', 'Registration renewal', 'Real property tax due']},
  bank: {facts: ['Interest rate (% a year)', 'Branch', 'Maintaining balance'], dates: ['Time deposit maturity']},
  insurance: {facts: ['Insurer', 'Policy number (last 4)', 'Coverage', 'Beneficiary', 'Agent'], dates: ['Renewal date', 'Policy end', 'Grace period ends']},
  bill: {facts: ['Contract with', 'Account number (last 4)', 'Notice period'], dates: ['Contract end', 'Renewal date', 'Price change']}
};
const suggestFor = (type, x) => type === 'account' ? SUGGEST[x.type] || SUGGEST.bill : x.categoryId === 'cat-insurance' ? SUGGEST.insurance : SUGGEST.bill;
function docsPanel(type, x) {
  const docs = x.documents || [], facts = x.terms?.facts || [], dates = x.terms?.dates || [], t = today();
  return `<section class="card" style="margin-top:16px"><div class="section-title" style="margin-top:0"><h2>Documents and key terms</h2><div class="row">
      <button class="btn sm" data-act="doc-attach" data-type="${type}" data-id="${x.id}">Attach from KeepIt</button><button class="btn sm" data-act="doc-add" data-type="${type}" data-id="${x.id}">Add a file</button><button class="btn sm" data-act="terms-edit" data-type="${type}" data-id="${x.id}">Edit key terms</button></div></div>
    ${docs.length ? `<div class="list">${docs.map(d => `<div class="item"><div class="main"><div class="title">${esc(d.ref.title)}</div><div class="sub">${d.label ? esc(d.label) + ' · ' : ''}${d.ref.kind === 'note' ? 'KeepIt note' : 'File in KeepIt'} · linked ${esc(dateLabel(d.addedAt.slice(0, 10)))}</div></div><button class="btn sm" data-act="doc-open" data-type="${type}" data-id="${x.id}" data-doc="${d.id}">Open</button><button class="btn sm danger" data-act="doc-unlink" data-type="${type}" data-id="${x.id}" data-doc="${d.id}" aria-label="Remove the link to ${esc(d.ref.title)}">Unlink</button></div>`).join('')}</div>`
      : `<p class="muted small">Link the contract, policy, loan terms, statements or photos. They stay in KeepIt; FundIt keeps only a link, so nothing is copied.</p>`}
    ${facts.length || dates.length ? `<div class="grid" style="margin-top:10px">${facts.map(f => `<div><div class="small muted">${esc(f.label)}</div><div>${esc(f.value)}</div></div>`).join('')}${dates.map(d => { const n = F.daysBetween(t, d.date); return `<div><div class="small muted">${esc(d.label)}</div><div>${esc(dateLabel(d.date))} ${n >= 0 && n <= 60 ? chip(n === 0 ? 'today' : `in ${n} days`, 'warn') : n < 0 ? chip('passed', 'quiet') : ''}</div></div>`; }).join('')}</div>`
      : `<p class="muted small">Key terms such as the interest rate, insurer or policy number, and dates such as maturity or renewal, can be typed in so you can see them without opening the file. Key dates also appear on the LiveIt calendar.</p>`}
  </section>`;
}
const recordOf = (type, id) => F.byId(type === 'account' ? W().accounts : W().obligations, id);
function termsSheet(type, id) {
  const x = recordOf(type, id), sg = suggestFor(type, x), facts = [...(x.terms?.facts || [])], dates = [...(x.terms?.dates || [])];
  // Suggested rows first, plus one spare row for anything else.
  const used = new Set([...facts.map(f => f.label), ...dates.map(d => d.label)]);
  for (const l of sg.facts) if (!used.has(l)) facts.push({label: l, value: ''});
  for (const l of sg.dates) if (!used.has(l)) dates.push({label: l, date: ''});
  facts.push({label: '', value: ''}); dates.push({label: '', date: ''});
  sheet({title: 'Key terms: ' + x.name, wide: true, body: `<datalist id="fact-labels">${sg.facts.map(l => `<option value="${esc(l)}">`).join('')}</datalist><datalist id="date-labels">${sg.dates.map(l => `<option value="${esc(l)}">`).join('')}</datalist>
    <h3>Key facts</h3><p class="small muted">Leave a value empty to leave it out. Keep only the last few digits of account or policy numbers.</p>
    ${facts.map((f, i) => `<div class="row"><input name="fl-${i}" list="fact-labels" value="${esc(f.label)}" aria-label="Fact ${i + 1} name" style="flex:1"><input name="fv-${i}" value="${esc(f.value)}" aria-label="Fact ${i + 1} value" style="flex:1.4"></div>`).join('')}
    <h3>Key dates</h3>${dates.map((d, i) => `<div class="row"><input name="dl-${i}" list="date-labels" value="${esc(d.label)}" aria-label="Date ${i + 1} name" style="flex:1"><input type="date" name="dd-${i}" value="${esc(d.date)}" aria-label="Date ${i + 1}"></div>`).join('')}`,
    onSubmit: async f => { await act(d => F.setKeyTerms(d, {entityType: type, entityId: id, facts: facts.map((_, i) => ({label: val(f, 'fl-' + i), value: val(f, 'fv-' + i)})), dates: dates.map((_, i) => ({label: val(f, 'dl-' + i), date: val(f, 'dd-' + i)}))}), 'Key terms saved.'); }});
}
async function attachSheet(type, id) {
  const items = await keepIt().list(), x = recordOf(type, id), linked = new Set((x.documents || []).map(d => d.ref.itemId));
  const f = sheet({title: 'Attach from KeepIt to ' + x.name, submit: '', wide: true, body: `<input type="search" name="q" placeholder="Search your KeepIt library" aria-label="Search KeepIt"><div data-list class="list" style="max-height:50dvh;overflow:auto"></div>`});
  const paint = () => { const q = val(f, 'q').toLowerCase(), list = items.filter(i => !q || (i.title + ' ' + i.filename).toLowerCase().includes(q)).slice(0, 150);
    f.querySelector('[data-list]').innerHTML = list.length ? list.map((i, n) => `<div class="item"><div class="main"><div class="title">${esc(i.title)}</div><div class="sub">${i.kind === 'note' ? 'Note' : esc(i.filename || 'File')}</div></div>${linked.has(i.itemId) ? chip('linked') : `<button class="btn sm" type="button" data-pick="${items.indexOf(i)}">Link</button>`}</div>`).join('') : '<p class="muted">Nothing matches.</p>'; };
  f.elements.q.addEventListener('input', paint); paint();
  f.querySelector('[data-list]').addEventListener('click', async ev => { const b = ev.target.closest('[data-pick]'); if (!b) return; b.disabled = true;
    try { await act(d => F.linkDocument(d, {entityType: type, entityId: id, ref: items[Number(b.dataset.pick)]}), 'Linked.'); $('#sheet').close(); } catch { b.disabled = false; } });
}

// ---------- accounts and people ----------
function accountsView() {
  const ws = W();
  if (route.id) { const a = F.byId(ws.accounts, route.id); if (a) return accountDetail(a); }
  const groups = [['Cash, bank and e-wallets', a => F.isLiquid(a)], ['Time deposits (not counted as spendable)', a => a.type === 'bank' && a.subtype === 'time-deposit' && !a.archived], ['Money owed to me', a => a.type === 'receivable' && !a.archived], ['Property, vehicles and other assets (estimated value)', a => a.type === 'asset' && !a.archived], ['Credit cards and loans (amount I owe)', a => F.isLiability(a) && !a.archived], ['Money I hold for someone', a => a.type === 'custody' && !a.archived], ['Archived', a => a.archived]];
  return `<div class="row between"><h1>Accounts</h1><button class="btn primary" data-act="add-account">Add an account</button></div>
  ${groups.map(([label, test]) => { const list = ws.accounts.filter(test); return list.length ? `<div class="section-title"><h2>${label}</h2></div><div class="card list">${list.map(a => `<a class="item" href="#accounts/${a.id}" style="text-decoration:none;color:inherit"><div class="main"><div class="title">${esc(a.name)}${a.masked ? ` ··${esc(a.masked)}` : ''}</div><div class="sub">${a.purpose ? esc(a.purpose) + ' · ' : ''}${esc(typeLabel(a))}${a.currency !== cur() ? ' · ' + esc(a.currency) : ''} · ${a.type === 'asset' ? assetLine(a) : a.reconciledAt ? 'checked ' + dateLabel(a.reconciledAt) : 'not checked against a statement'}</div></div><div class="num">${a.balanceUnknown ? chip('balance not set', 'warn') : money(F.balance(ws, a.id), {currency: a.currency})}</div></a>`).join('')}</div>` : ''; }).join('') || `<div class="card empty"><h2>No accounts yet</h2><p>Add each place you keep or owe money, with today’s balance.</p><button class="btn primary" data-act="add-account">Add an account</button></div>`}
  <div class="section-title"><h2>People</h2><button class="btn sm" data-act="add-person">Add a person</button></div>
  <div class="card list">${ws.people.length ? ws.people.map(p => { const owe = F.owedTo(ws, p.id); return `<div class="item"><div class="main">${esc(p.name)}</div><div class="sub">${owe ? `You owe ${money(owe)}` : ''}</div></div>`; }).join('') : '<p class="muted">Add people you support, share costs with, or who pay for things for you.</p>'}</div>`;
}
function depreciationNotice(a) {
  const s = F.depreciationSuggestion(W(), a.id); if (!s) return a.depreciation ? `<p class="small muted">Depreciates over ${esc(a.depreciation.lifeYears)} years to ${money(a.depreciation.residualMinor, {currency: a.currency})}; the value shown is up to date.</p>` : '';
  return `<div class="notice" style="margin:8px 0">By its ${esc(a.depreciation.lifeYears)}-year depreciation, ${esc(a.name)} is worth about <strong>${money(s.suggestedMinor, {currency: a.currency})}</strong> now (shown: ${money(s.currentMinor, {currency: a.currency})}). <button class="btn sm" data-act="dep-accept" data-id="${a.id}">Use this value</button></div>`;
}
function loanPanel(a) {
  const s = F.loanSchedule(W(), a.id), cur = {currency: a.currency};
  if (!s.ready) return `<p class="small muted">${esc(s.message)}</p>`;
  if (s.paidOff) return '<p class="small muted">Paid off.</p>';
  if (s.never) return `<div class="notice bad" style="margin:8px 0">${esc(s.message)}</div>`;
  return `<section class="card" style="margin:12px 0"><h2>Payoff estimate</h2>
    <div class="grid"><div class="stat"><div class="label">Paid off by</div><div class="value">${dateLabel(s.payoffDate)}</div><div class="small muted">${s.months} more payment${s.months === 1 ? '' : 's'}</div></div>
    <div class="stat"><div class="label">Interest still to pay</div><div class="value">${money(s.totalInterestMinor, cur)}</div></div>
    <div class="stat"><div class="label">Next payment</div><div class="value">${money(s.rows[0].paymentMinor, cur)}</div><div class="small muted">${money(s.rows[0].interestMinor, cur)} interest · ${money(s.rows[0].principalMinor, cur)} off the balance</div></div></div>
    <details><summary>Next 12 payments</summary><table><thead><tr><th>Date</th><th class="num">Interest</th><th class="num">Off the balance</th><th class="num">Left owing</th></tr></thead><tbody>${s.rows.slice(0, 12).map(r => `<tr><td>${dateLabel(r.date)}</td><td class="num">${money(r.interestMinor, cur)}</td><td class="num">${money(r.principalMinor, cur)}</td><td class="num">${money(r.balanceMinor, cur)}</td></tr>`).join('')}</tbody></table></details>
    <p class="small muted">An estimate from ${esc(a.ratePct)}% a year and ${money(a.paymentMinor, cur)} a month on the reducing balance. Your lender’s statement is the final word; some loans charge add-on or flat interest.</p></section>`;
}
function assetLine(a) {
  const e = F.assetEquity(W(), a.id), loan = a.linkedLoanId && F.byId(W().accounts, a.linkedLoanId);
  const last = W().journals.filter(j => j.accountId === a.id && (j.type === 'revaluation' || j.type === 'opening')).map(j => j.date).sort().at(-1);
  return `${loan ? `owe ${money(e.loanMinor, {currency: a.currency})} on ${esc(loan.name)} · your share ${money(e.equityMinor, {currency: a.currency})} · ` : ''}value as of ${esc(dateLabel(last || a.openingDate))}`;
}
function accountDetail(a) {
  const ws = W(), ledger = 'acct:' + a.id;
  let run = 0;
  const rows = ws.journals.filter(j => j.postings.some(p => p.l === ledger)).sort((x, y) => x.date.localeCompare(y.date) || x.createdAt.localeCompare(y.createdAt)).map(j => {
    const v = F.sum(j.postings.filter(p => p.l === ledger).map(p => p.d - p.c)) * (F.isLiability(a) ? -1 : 1); run += v; return {j, v, run};
  }).reverse().slice(0, 200);
  return `<a href="#accounts">← Accounts</a><div class="row between" style="margin-top:8px"><h1>${esc(a.name)}</h1><div class="num" style="font-size:24px;font-weight:700">${money(F.balance(ws, a.id), {currency: a.currency})}</div></div>
  <p class="muted">${esc(typeLabel(a))}${F.isLiability(a) ? ' · amount owed' : a.type === 'receivable' ? ' · owed to you' : ''} · as of today${a.creditLimitMinor ? ' · limit ' + money(a.creditLimitMinor, {currency: a.currency}) : ''}</p>
  ${a.purpose ? `<p class="small"><strong>For:</strong> ${esc(a.purpose)}</p>` : ''}
  ${a.type === 'asset' ? `<p>${assetLine(a)}</p>${depreciationNotice(a)}` : ''}
  ${a.type === 'loan' ? loanPanel(a) : ''}
  <div class="row">${a.type === 'asset' ? `<button class="btn" data-act="revalue" data-id="${a.id}">Update value</button>` : `<button class="btn" data-act="reconcile" data-id="${a.id}">Check against a statement</button>`}<button class="btn" data-act="edit-account" data-id="${a.id}">Edit</button>${a.archived ? `<button class="btn" data-act="restore-account" data-id="${a.id}">Restore</button>` : `<button class="btn danger" data-act="archive" data-id="${a.id}">Archive</button>`}</div>
  ${a.archived ? '<div class="notice" style="margin-top:10px">Archived: hidden from totals, plans and pickers. Its history is kept. Restore it to use it again.</div>' : ''}
  ${docsPanel('account', a)}
  <div class="section-title"><h2>Entries</h2></div>
  <div class="card list">${rows.map(({j, v, run}) => `<div class="item"><div class="main"><div class="title">${esc(j.memo || JOURNAL_LABEL[j.type])}</div><div class="sub">${dateLabel(j.date)} · ${esc(JOURNAL_LABEL[j.type] || j.type)}${j.reversedBy ? ' · reversed' : ''}</div></div><div class="num">${money(v, {sign: true, currency: a.currency})}</div><div class="num muted small" style="width:9em;text-align:right">${money(run, {currency: a.currency})}</div></div>`).join('') || '<p class="muted">No entries yet.</p>'}</div>`;
}
const accountFields = (prefix = '', type = 'bank') => `<div class="form" data-account-fields>
    ${field('Type', `<select name="${prefix}type">${opts(Object.entries(TYPE_LABEL).map(([k, l]) => [k, k === 'bank' ? 'Bank account' : l]), type)}</select>`)}
    ${field('Kind of bank account', `<select name="${prefix}subtype">${opts(Object.entries(F.BANK_KINDS), 'savings')}</select>`, 'acct-bank')}
    ${field('Kind of asset', `<select name="${prefix}assetkind">${opts(Object.entries(F.ASSET_KINDS), 'property')}</select>`, 'acct-asset')}
    ${field('Loan against it (optional)', `<select name="${prefix}linkedLoanId">${opts(W().accounts.filter(a => a.type === 'loan' && !a.archived).map(a => [a.id, a.name]), '', {blank: W().accounts.some(a => a.type === 'loan') ? 'None' : 'None (add the loan as a Loan account first)'})}</select>`, 'acct-loanlink')}
    ${field('Name', `<input name="${prefix}name" placeholder="e.g. Payroll savings">`, 'wide')}
    ${field('Balance today', moneyInput(prefix + 'opening', ''), 'acct-balance')}
    ${field('As of', dateInput(prefix + 'openingDate'))}
    ${field('Bank', `<input name="${prefix}institution">`, 'acct-provider')}
    ${field('Last 4 digits (optional)', `<input name="${prefix}masked" inputmode="numeric" maxlength="4">`, 'acct-digits')}
    ${field('Credit limit (optional)', moneyInput(prefix + 'limit'), 'acct-limit')}
    ${field('What it is for (optional)', `<input name="${prefix}purpose" maxlength="60" placeholder="e.g. Bill payments, Daily expenses, Emergency fund">`, 'wide')}
    ${field('Interest rate, % a year (optional)', `<input name="${prefix}rate" inputmode="decimal" placeholder="e.g. 12.5">`, 'acct-loanterms')}
    ${field('Usual monthly payment (optional)', moneyInput(prefix + 'payment'), 'acct-loanpay')}
    ${field('Lasts how many years (for depreciation, optional)', `<input name="${prefix}life" inputmode="decimal" placeholder="e.g. 8">`, 'acct-dep')}
    ${field('Value at the end (optional)', moneyInput(prefix + 'endvalue'), 'acct-depend')}
    ${field('Currency', `<input name="${prefix}currency" value="${esc(cur())}" maxlength="3" style="text-transform:uppercase">`)}
  </div>`;
// Show only the fields that make sense for the chosen account type, with the right wording.
function wireAccountFields(f, prefix = '', {edit = false} = {}) {
  const sync = () => {
    const t = f.elements[prefix + 'type'].value, spec = ACCOUNT_FORM[t];
    const show = (cls, on) => { const el = f.querySelector('.' + cls); if (el) el.hidden = !on; };
    show('acct-bank', t === 'bank'); show('acct-asset', t === 'asset'); show('acct-loanlink', t === 'asset');
    show('acct-loanterms', t === 'loan'); show('acct-loanpay', t === 'loan'); show('acct-dep', t === 'asset'); show('acct-depend', t === 'asset'); show('acct-provider', !!spec.provider); show('acct-digits', spec.digits); show('acct-limit', !!spec.limit);
    f.querySelector('.acct-balance > span').textContent = edit ? 'Starting balance' : spec.balance;
    if (spec.provider) f.querySelector('.acct-provider > span').textContent = spec.provider + ' (optional)';
    f.elements[prefix + 'name'].placeholder = spec.example;
  };
  f.elements[prefix + 'type'].addEventListener('change', sync); sync();
}
function readAccount(f, prefix = '') {
  const currency = val(f, prefix + 'currency').toUpperCase() || cur(), type = val(f, prefix + 'type');
  if (!/^[A-Z]{3}$/.test(currency)) throw Error('Use a three-letter currency code such as PHP.');
  if (!val(f, prefix + 'name')) throw Error('Give the account a name.');
  const opening = F.parseMoney(val(f, prefix + 'opening') || '0', currency); if (opening == null || opening < 0) throw Error('Enter the amount as a positive number.');
  const spec = ACCOUNT_FORM[type];
  return {name: val(f, prefix + 'name'), type, subtype: type === 'bank' ? val(f, prefix + 'subtype') : type === 'asset' ? val(f, prefix + 'assetkind') : null, linkedLoanId: type === 'asset' ? val(f, prefix + 'linkedLoanId') || null : null, currency, openingMinor: opening, openingDate: val(f, prefix + 'openingDate'),
    institution: spec.provider ? val(f, prefix + 'institution') : '', masked: spec.digits ? val(f, prefix + 'masked') : '', creditLimitMinor: spec.limit ? readMoney(f, prefix + 'limit', {required: false}) : null,
    purpose: val(f, prefix + 'purpose'),
    ratePct: type === 'loan' && val(f, prefix + 'rate') ? Number(val(f, prefix + 'rate').replace('%', '')) : null, paymentMinor: type === 'loan' ? readMoney(f, prefix + 'payment', {required: false}) : null,
    depreciation: type === 'asset' && val(f, prefix + 'life') ? {lifeYears: Number(val(f, prefix + 'life')), residualMinor: readMoney(f, prefix + 'endvalue', {required: false}) || 0} : null};
}
// Edit an account. Fields that would change what its history means are locked once it has entries.
function editAccountSheet(a) {
  const ws = W(), lim = F.accountEditLimits(ws, a.id), open = F.openingOf(ws, a.id), dg = F.minorDigits(a.currency);
  const amount = v => v == null ? '' : (v / 10 ** dg).toFixed(dg);
  const f = sheet({title: 'Edit ' + a.name, submit: 'Save changes', body: `${accountFields('', a.type)}
    <p class="small muted">Starting balance is what the account held on the “As of” date, before anything you recorded in FundIt. Correcting it keeps every later entry and is noted in the history.</p>
    ${lim.busy ? `<p class="small muted">This account has entries, so ${lim.types.length > 1 ? 'it can change only between cash, bank and e-wallet' : 'its type stays the same'}, and its currency stays ${esc(a.currency)}. To change those, add a new account and archive this one.</p>` : ''}
    <p class="small muted">Never enter full card numbers, CVVs or passwords.</p>`,
    async onSubmit(f) { const input = readAccount(f); if (a.balanceUnknown && !val(f, 'opening')) delete input.openingMinor; await act(d => F.updateAccount(d, a.id, input), 'Account updated.'); }});
  const el = f.elements, set = (n, v) => { if (el[n] && v != null) el[n].value = v; };
  set('name', a.name); set('subtype', a.type === 'bank' ? a.subtype : null); set('assetkind', a.type === 'asset' ? a.subtype : null);
  set('linkedLoanId', a.linkedLoanId || ''); set('opening', a.balanceUnknown ? '' : amount(open.amountMinor)); if (a.balanceUnknown) el.opening.placeholder = 'Not known yet'; set('openingDate', open.date); set('institution', a.institution); set('masked', a.masked);
  set('limit', amount(a.creditLimitMinor)); set('currency', a.currency); set('purpose', a.purpose || '');
  set('rate', a.ratePct ?? ''); set('payment', amount(a.paymentMinor)); set('life', a.depreciation?.lifeYears ?? ''); set('endvalue', amount(a.depreciation?.residualMinor));
  for (const o of el.type.options) o.disabled = !lim.types.includes(o.value);
  if (!lim.currency) { el.currency.readOnly = true; el.currency.setAttribute('aria-readonly', 'true'); }
  // An asset can't be its own loan.
  for (const o of el.linkedLoanId.options) if (o.value === a.id) o.remove();
  wireAccountFields(f, '', {edit: true});
}
function accountSheet() {
  const f = sheet({title: 'Add an account', submit: 'Add account', body: `${accountFields()}<p class="small muted">Never enter full card numbers, CVVs or passwords. FundIt does not need them.</p>`,
    async onSubmit(f) { const input = readAccount(f); await act(d => F.addAccount(d, input), 'Account added.'); }});
  wireAccountFields(f);
}

// ---------- forecast ----------
function forecastView() {
  const days = Number(sessionStorage.getItem('fundit.days') || 90), f = F.forecast(structuredClone(W()), {from: today(), days});
  const w = 760, h = 220, pad = 34, vals = f.series.map(p => p.cashMinor), max = Math.max(0, ...vals), min = Math.min(0, ...vals), span = max - min || 1;
  const X = i => pad + i / (f.series.length - 1) * (w - pad - 10), Y = v => 10 + (max - v) / span * (h - 40);
  const path = f.series.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(p.cashMinor).toFixed(1)}`).join('');
  const lowIdx = f.series.findIndex(p => p.date === f.low?.date);
  return `<div class="row between"><h1>Forecast</h1><div class="tabs-inline">${[30, 90, 365].map(n => `<button data-act="days" data-id="${n}" aria-pressed="${n === days}">${n} days</button>`).join('')}</div></div>
  ${f.warning ? `<div class="notice bad" style="margin-top:12px">⚠ ${esc(cashWarning(f))}</div>` : ''}
  <div class="grid" style="margin-top:12px"><div class="card stat"><div class="label">Cash today</div><div class="value">${money(f.startMinor)}</div></div><div class="card stat"><div class="label">Lowest point</div><div class="value">${money(f.low?.cashMinor ?? 0)}</div><div class="small muted">${dateLabel(f.low?.date)}</div></div><div class="card stat free"><div class="label">Free now</div><div class="value">${money(f.freeNowMinor)}</div><div class="small muted">After money set aside in plans</div></div></div>
  <section class="card" style="margin-top:14px"><svg class="chart amt" viewBox="0 0 ${w} ${h}" role="img" aria-label="Projected cash over the next ${days} days"><line x1="${pad}" x2="${w - 10}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--line)" stroke-width="1.5"/><text x="4" y="${Y(0) + 4}" font-size="11" fill="var(--muted)">0</text><path d="${path}" fill="none" stroke="var(--green)" stroke-width="2.5"/>${lowIdx >= 0 ? `<circle cx="${X(lowIdx)}" cy="${Y(f.low.cashMinor)}" r="5" fill="${f.low.cashMinor < 0 ? 'var(--bad)' : 'var(--gold)'}"/>` : ''}<text x="${pad}" y="${h - 6}" font-size="11" fill="var(--muted)">${esc(dateLabel(f.from))}</text><text x="${w - 10}" y="${h - 6}" font-size="11" fill="var(--muted)" text-anchor="end">${esc(dateLabel(f.to))}</text></svg>
  <p class="small muted">Starts from today’s balances and applies each expected income and unpaid bill once. Money set aside in plans is not spent until you mark it paid.</p></section>
  ${f.unknowns.length ? `<div class="notice" style="margin-top:12px">Not in the line because the amount is unknown: ${f.unknowns.map(u => esc(u.name)).join(', ')}.</div>` : ''}
  <div class="section-title"><h2>What is coming</h2></div>
  <div class="card list">${f.events.slice(0, 80).map(e => `<div class="item"><div class="main"><div class="title">${esc(e.name)}</div><div class="sub">${dateLabel(e.date)}${e.overdue ? ' · overdue' : ''} · ${chip(e.status, e.status === 'confirmed' ? '' : e.status === 'unknown' ? 'warn' : 'quiet')}</div></div><div class="num">${e.amountMinor == null ? '—' : money(e.amountMinor, {sign: true})}</div></div>`).join('') || '<p class="muted">Nothing scheduled.</p>'}</div>`;
}

// ---------- cards and loans ----------
function debtView() {
  const ws = W(), cards = ws.accounts.filter(a => a.type === 'credit' && !a.archived), loans = ws.accounts.filter(a => a.type === 'loan' && !a.archived);
  return `<h1>Cards and loans</h1>
  ${cards.length ? cards.map(a => { const s = F.cardSummary(ws, a.id); return `<section class="card" style="margin-top:14px"><div class="row between"><h2>${esc(a.name)}</h2><button class="btn sm" data-act="statement" data-id="${a.id}">Add a statement</button></div>
    <div class="grid" style="margin-top:10px"><div><div class="small muted">Current balance</div>${money(s.currentMinor, {currency: a.currency})}</div><div><div class="small muted">Statement balance</div>${s.statementMinor == null ? 'No statement yet' : money(s.statementMinor, {currency: a.currency})}</div><div><div class="small muted">Minimum due</div>${s.minimumMinor == null ? 'Unknown' : money(s.minimumMinor, {currency: a.currency})}${s.overdueMinor ? ' + overdue ' + money(s.overdueMinor, {currency: a.currency}) : ''}</div><div><div class="small muted">Due</div>${s.statement?.dueDate ? dateLabel(s.statement.dueDate) : '—'}</div>${s.availableMinor != null ? `<div><div class="small muted">Available credit</div>${money(s.availableMinor, {currency: a.currency})}</div>` : ''}<div><div class="small muted">Paid since statement</div>${money(s.paidSinceStatementMinor, {currency: a.currency})}</div></div>
    <div class="row" style="margin-top:10px"><input class="money" id="repay-${a.id}" inputmode="decimal" placeholder="Amount" aria-label="Repayment to check for ${esc(a.name)}"><button class="btn sm" data-act="repay-check" data-id="${a.id}">Check a repayment</button><span class="small" id="repay-msg-${a.id}"></span></div></section>`; }).join('') : '<p class="muted">No credit cards. Add one in Accounts.</p>'}
  ${loans.length ? `<div class="section-title"><h2>Loans</h2></div><div class="card list">${loans.map(a => `<div class="item"><div class="main"><div class="title">${esc(a.name)}</div><div class="sub">Record payments as “Pay a card or loan”, with the interest part.</div></div>${money(F.balance(ws, a.id), {currency: a.currency})}</div>`).join('')}</div>` : ''}
  ${cards.length + loans.length ? `<div class="section-title"><h2>Compare paying extra</h2></div><section class="card"><p class="small muted">Estimates only, using the rates and minimums you enter. Lenders’ actual rules may differ.</p>
    <table><thead><tr><th>Debt</th><th class="num">Owed</th><th class="num">Annual rate %</th><th class="num">Monthly minimum</th></tr></thead><tbody>${[...cards, ...loans].map(a => `<tr><td>${esc(a.name)}</td><td class="num">${money(F.balance(ws, a.id), {currency: a.currency})}</td><td class="num"><input name="rate-${a.id}" data-rate="${a.id}" inputmode="decimal" style="width:6em;text-align:right" placeholder="e.g. 36"></td><td class="num"><input class="money" data-min="${a.id}" inputmode="decimal"></td></tr>`).join('')}</tbody></table>
    <div class="row" style="margin-top:10px"><label class="field">Extra each month<input class="money" id="extra" inputmode="decimal"></label><button class="btn" data-act="compare">Compare</button></div><div id="compare-out"></div></section>` : ''}`;
}
function statementSheet(accountId) {
  const a = F.account(W(), accountId);
  const f = sheet({title: 'Statement for ' + a.name, submit: 'Save statement', body: `<div class="form">
    ${field('Statement date', dateInput('statementDate'))}${field('Payment due', dateInput('dueDate', F.addDays(today(), 20)))}
    ${field('Previous balance', moneyInput('openingMinor', '', 'data-calc'))}${field('Purchases', moneyInput('purchasesMinor', '', 'data-calc'))}
    ${field('Installments billed', moneyInput('installmentsMinor', '', 'data-calc'))}${field('Interest', moneyInput('interestMinor', '', 'data-calc'))}
    ${field('Fees', moneyInput('feesMinor', '', 'data-calc'))}${field('Payments', moneyInput('paymentsMinor', '', 'data-calc'))}
    ${field('Credits', moneyInput('creditsMinor', '', 'data-calc'))}${field('Total due on statement', moneyInput('closingMinor', '', 'data-calc'))}
    ${field('Minimum due', moneyInput('minimumMinor'))}${field('Overdue amount', moneyInput('overdueMinor'))}
    ${field('Plan to pay', `<select name="payPlan">${opts([['total', 'The full amount'], ['minimum', 'The minimum (and anything overdue)']], 'total')}</select>`)}
    <p class="wide" data-check></p><label class="check wide" data-confirm hidden><input type="checkbox" name="confirm"> The statement’s own total is right; keep the difference noted</label></div>`,
    async onSubmit(f) {
      const g = k => F.parseMoney(val(f, k) || '0', a.currency), opt = k => val(f, k) ? F.parseMoney(val(f, k), a.currency) : null;
      await act(d => F.addStatement(d, {accountId, statementDate: val(f, 'statementDate'), dueDate: val(f, 'dueDate'), openingMinor: g('openingMinor'), purchasesMinor: g('purchasesMinor'), installmentsMinor: g('installmentsMinor'), interestMinor: g('interestMinor'), feesMinor: g('feesMinor'), paymentsMinor: g('paymentsMinor'), creditsMinor: g('creditsMinor'), closingMinor: opt('closingMinor'), minimumMinor: opt('minimumMinor'), overdueMinor: opt('overdueMinor') || 0, payPlan: val(f, 'payPlan')}, {confirmDifference: f.elements.confirm.checked}), 'Statement saved. Its payment is now a bill.');
    }});
  const check = () => {
    const g = k => F.parseMoney(f.elements[k].value || '0', a.currency) ?? 0;
    const s = {openingMinor: g('openingMinor'), purchasesMinor: g('purchasesMinor'), installmentsMinor: g('installmentsMinor'), interestMinor: g('interestMinor'), feesMinor: g('feesMinor'), paymentsMinor: g('paymentsMinor'), creditsMinor: g('creditsMinor'), closingMinor: f.elements.closingMinor.value ? g('closingMinor') : null};
    const r = F.checkStatement(s), out = f.querySelector('[data-check]');
    out.innerHTML = s.closingMinor == null ? `Works out to ${money(r.computedMinor, {currency: a.currency})}.` : r.ok ? chip('Figures add up') : `<span class="chip bad">Differs by ${esc(F.formatMoney(r.differenceMinor, a.currency))}</span> The figures work out to ${money(r.computedMinor, {currency: a.currency})}.`;
    f.querySelector('[data-confirm]').hidden = s.closingMinor == null || r.ok;
  };
  f.querySelectorAll('[data-calc]').forEach(el => el.addEventListener('input', check)); check();
}

// ---------- reports ----------
const GROUP_ORDER = [['need', 'Needs'], ['want', 'Wants'], ['save', 'Savings and debt'], ['none', 'Not grouped']];
function groupSection(g, base, title, basis) {
  const total = F.sum(Object.values(g)); if (!total) return '';
  return `<section class="card" style="margin-top:14px"><h2>${title}</h2><table><tbody>${GROUP_ORDER.filter(([k]) => g[k]).map(([k, l]) => `<tr><td>${l}</td><td class="num">${money(g[k])}</td><td class="num muted">${base ? Math.round(g[k] / base * 100) + '% ' + basis : Math.round(g[k] / total * 100) + '%'}</td></tr>`).join('')}</tbody></table>
    ${g.none ? '<p class="small muted">Set each category as a need, a want, or savings and debt in Settings → Categories.</p>' : ''}</section>`;
}
// What an average month commits you to, from your bills and budgets: by kind and by the account that pays.
function monthSection() {
  const ws = W(), m = F.monthlyOverview(ws); if (!m.totalMinor) return '';
  const accts = Object.entries(m.accounts).sort((a, b) => b[1] - a[1]);
  return `<section class="card" style="margin-top:14px"><h2>An average month</h2><p class="small muted">From your active bills and budgets${m.incomeMinor ? ` against expected pay of ${money(m.incomeMinor)} a month` : ''}. Bills with no schedule or amount are not counted${m.unknown.length ? ` (${m.unknown.map(esc).join(', ')})` : ''}.</p>
    ${groupSection(m.groups, m.incomeMinor, 'Committed by kind', 'of expected pay').replace('<section class="card" style="margin-top:14px">', '<div>').replace(/<\/section>$/, '</div>')}
    <h3>Paid from</h3><table><tbody>${accts.map(([id, v]) => { const a = id && F.byId(ws.accounts, id); return `<tr><td>${a ? esc(a.name) + (a.purpose ? ` <span class="small muted">· ${esc(a.purpose)}</span>` : '') : 'Any account'}</td><td class="num">${money(v)}</td><td class="num muted">${Math.round(v / m.totalMinor * 100)}%</td></tr>`; }).join('')}</tbody></table>
    ${m.incomeMinor ? `<p class="small">${m.incomeMinor - m.totalMinor >= 0 ? `Left after commitments: <strong>${money(m.incomeMinor - m.totalMinor)}</strong> a month.` : `Commitments exceed expected pay by <strong>${money(m.totalMinor - m.incomeMinor)}</strong> a month.`}</p>` : ''}</section>`;
}
function reportsView() {
  const ws = W(), t = today(), period = sessionStorage.getItem('fundit.period') || 'month';
  const ranges = {month: [F.monthStart(t), F.monthEnd(t)], last: [F.monthStart(F.addDays(F.monthStart(t), -1)), F.addDays(F.monthStart(t), -1)], year: [t.slice(0, 4) + '-01-01', t.slice(0, 4) + '-12-31']};
  const [from, to] = ranges[period];
  const byCat = Object.entries(F.expensesByCategory(ws, {from, to})).filter(([, v]) => v).sort((a, b) => b[1] - a[1]);
  const exp = F.sum(byCat.map(x => x[1])), inc = F.incomeTotal(ws, {from, to});
  const mains = Object.entries(F.spendingByMainCategory(ws, {from, to})).filter(([, x]) => x.totalMinor).sort((a, b) => b[1].totalMinor - a[1].totalMinor), topMain = mains[0]?.[1].totalMinor || 1;
  const cycles = ws.cycles.filter(c => c.start <= to && c.end >= from && F.latestRevision(c));
  return `<div class="row between"><h1>Reports</h1><div class="tabs-inline">${[['month', 'This month'], ['last', 'Last month'], ['year', 'This year']].map(([k, l]) => `<button data-act="period" data-id="${k}" aria-pressed="${k === period}">${l}</button>`).join('')}</div></div>
  <p class="muted">${dateLabel(from)} – ${dateLabel(to)}. Transfers between your accounts and card repayments are not counted as spending.</p>
  <div class="grid"><div class="card stat"><div class="label">Income</div><div class="value">${money(inc)}</div></div><div class="card stat"><div class="label">Spending</div><div class="value">${money(exp)}</div></div><div class="card stat ${inc - exp < 0 ? 'neg' : 'free'}"><div class="label">Difference</div><div class="value">${money(inc - exp, {sign: true})}</div></div></div>
  ${trendSection()}
  ${groupSection(F.spendingByGroup(ws, {from, to}), inc, 'Spending by kind', 'of income in this period')}
  <section class="card bars" style="margin-top:14px"><h2>Spending by category</h2>${mains.length ? mains.map(([id, x]) => `<div class="bar-row"><span>${catName(id)}</span><div class="track"><div class="fill" style="width:${Math.max(2, x.totalMinor / topMain * 100)}%"></div></div><span class="num" style="text-align:right">${money(x.totalMinor)}</span></div>${Object.keys(x.parts).length ? `<div class="small muted" style="margin:-4px 0 8px 12px">${Object.entries(x.parts).sort((a, b) => b[1] - a[1]).map(([pid, v]) => `${esc(F.byId(ws.categories, pid)?.name)} ${money(v)}`).join(' · ')}${x.totalMinor - F.sum(Object.values(x.parts)) ? ` · not split ${money(x.totalMinor - F.sum(Object.values(x.parts)))}` : ''}</div>` : ''}`).join('') : '<p class="muted">No spending recorded in this period.</p>'}</section>
  ${monthSection()}
  ${cycles.length ? `<section class="card" style="margin-top:14px"><h2>Plans against what was paid</h2><table><thead><tr><th>Plan</th><th class="num">Planned</th><th class="num">Paid</th><th class="num">Short</th></tr></thead><tbody>${cycles.map(c => { const r = F.latestRevision(c); return `<tr><td>${esc(c.label || 'Pay plan')} · ${dateLabel(c.start)}</td><td class="num">${money(r.allocatedMinor)}</td><td class="num">${money(F.sum(r.allocations.map(a => a.executedMinor || 0)))}</td><td class="num">${money(r.shortfallMinor)}</td></tr>`; }).join('')}</tbody></table></section>` : ''}
  <div class="row" style="margin-top:14px"><button class="btn" data-act="export-csv" data-from="${from}" data-to="${to}">Export entries as CSV</button></div>`;
}

// History charts: net worth by month end and income against spending (they need a few months of entries to say anything).
function trendSection() {
  const clone = structuredClone(W()), series = F.netWorthSeries(clone, {months: 12}), flows = F.monthlyFlows(clone, {months: 6});
  const hasFlows = flows.some(f => f.incomeMinor || f.spendingMinor), hasTrend = series.filter(p => p.netMinor != null).length > 1;
  if (!hasFlows && !hasTrend) return '';
  return `<div class="dash">${hasTrend ? `<section class="card"><h2>Net worth</h2>${lineChart(series.map(p => ({label: monthName(p.month), value: p.netMinor, tip: `${monthName(p.month, true)}: ${plain(p.netMinor)}`})), {name: 'Net worth by month end', area: true})}${tableView('Net worth by month', ['Month', 'Net worth'], series.map(p => [monthName(p.month, true), plain(p.netMinor)]))}</section>` : ''}
    ${hasFlows ? `<section class="card"><h2>Income and spending</h2>${groupedBars(flows)}${tableView('Income and spending by month', ['Month', 'Income', 'Spending'], flows.map(f => [monthName(f.month, true), plain(f.incomeMinor), plain(f.spendingMinor)]))}</section>` : ''}</div>`;
}

// ---------- settings ----------
function categoryTable() {
  const ws = W(), mains = ws.categories.filter(c => c.kind === 'expense' && !c.parentId && !c.archived);
  const groupOpts = (c, inherited) => opts([['', inherited ? `Same as main (${F.CATEGORY_GROUPS[inherited] || 'not set'})` : 'Not set'], ...Object.entries(F.CATEGORY_GROUPS)], c.group === undefined || c.group === null ? (c.parentId ? '' : F.categoryGroup(ws, c.id) || '') : c.group);
  const rowFor = c => `<tr><td>${c.parentId ? '<span class="muted" aria-hidden="true">› </span>' : ''}${esc(c.name)}</td>
    <td><select data-cat-group="${c.id}" aria-label="Kind of spending for ${esc(c.name)}">${groupOpts(c, c.parentId && F.categoryGroup(ws, c.parentId))}</select></td>
    <td><select data-cat-parent="${c.id}" aria-label="Main category for ${esc(c.name)}" ${ws.categories.some(x => x.parentId === c.id) ? 'disabled' : ''}>${opts(mains.filter(m => m.id !== c.id).map(m => [m.id, 'Inside ' + m.name]), c.parentId || '', {blank: 'Main category'})}</select></td></tr>`;
  return `<div style="overflow-x:auto"><table><thead><tr><th>Spending category</th><th>Kind</th><th>Where</th></tr></thead><tbody>${mains.map(m => rowFor(m) + ws.categories.filter(c => c.parentId === m.id && !c.archived).map(rowFor).join('')).join('')}</tbody></table></div>
    <div class="row"><span class="small muted">Income:</span> ${ws.categories.filter(c => c.kind === 'income' && !c.archived).map(c => chip(c.name)).join(' ')}</div>`;
}
function settingsView() {
  const ws = W(), s = ws.settings;
  return `<h1>Settings</h1>
  <section class="card stack" style="margin-top:14px"><h2>Money</h2>
    <div class="form">${field('Main currency', `<input value="${esc(s.currency)}" disabled>`)}${field('Time zone', `<input id="tz" value="${esc(s.timeZone)}">`)}</div>
    <h3>Exchange rates</h3>${ratesPanel()}
    <h3>Categories</h3><p class="small muted">A subcategory sits inside a main category and is added up into it in Reports. Each spending category is a need, a want, or savings and debt; a subcategory follows its main category unless you choose.</p>
    ${categoryTable()}
    <div class="row"><input id="cat-name" placeholder="New category" aria-label="New category name"><select id="cat-kind" aria-label="Category type">${opts([['expense', 'Spending'], ['income', 'Income']], 'expense')}</select><select id="cat-parent" aria-label="Inside">${opts(ws.categories.filter(c => c.kind === 'expense' && !c.parentId && !c.archived).map(c => [c.id, 'Inside ' + c.name]), '', {blank: 'Main category'})}</select><button class="btn sm" data-act="cat-add">Add</button></div>
    <label class="check"><input type="checkbox" id="calendar" ${s.calendar === false ? '' : 'checked'}> Show bill due dates on the LiveIt calendar (names and dates only, never amounts)</label>
    <div><button class="btn" data-act="save-settings">Save settings</button></div></section>
  <section class="card stack" style="margin-top:14px"><h2>Import from a workbook</h2>
    <p class="small muted">Set up accounts, people, income, bills and budgets from an Excel workbook in the FundIt import format. The file is read on this device; you see everything before anything is added, and importing it again adds nothing twice.</p>
    <div class="row"><button class="btn" data-act="import-profile">Import a FundIt workbook…</button><a class="btn" href="./FundIt-import-template.xlsx" download>Download the blank template</a></div>
  </section>
  <section class="card stack" style="margin-top:14px"><h2>Backup and recovery</h2>
    <p class="small muted">FundIt saves on this device and, when KeepIt is connected, in your KeepIt folder on OneDrive with earlier versions kept. A backup file is an extra copy you control, locked with a passphrase.</p>
    <div class="row"><button class="btn" data-act="backup">Download a locked backup</button><button class="btn" data-act="export-json">Export data (JSON)</button><button class="btn" data-act="restore">Restore a backup</button><button class="btn" data-act="history">Earlier versions on this device</button></div></section>
  <section class="card stack" style="margin-top:14px"><h2>How to plan</h2><p class="small muted">Pay by pay suits a salary on set days (twice a month, monthly, every two weeks, weekly). By calendar month suits irregular income, such as running a business. ${F.hasScheduledIncome(ws) ? '' : 'No regular payday is set up, so FundIt plans by calendar month for now.'}</p>
    <div class="row"><button class="btn ${F.planMode(ws) === 'payday' ? 'primary' : ''}" data-act="plan-by" data-id="payday" ${F.hasScheduledIncome(ws) ? '' : 'disabled'}>Pay by pay</button><button class="btn ${F.planMode(ws) === 'month' ? 'primary' : ''}" data-act="plan-by" data-id="month">By calendar month</button></div></section>
  <section class="card stack" style="margin-top:14px"><h2>Start over</h2><p class="small muted">Empties FundIt — accounts, income, bills, budgets, plans, people and all entries — on this device and in your KeepIt copy. Your settings stay. The current data stays in Earlier versions on this device and in any backup you download.</p><div><button class="btn danger" data-act="start-over">Start over…</button></div></section>
  <section class="card stack" style="margin-top:14px"><h2>Remove from this device</h2><p class="small muted">Deletes FundIt’s copy on this device only. Your KeepIt copy and backups stay.</p><div><button class="btn danger" data-act="wipe">Remove FundIt from this device</button></div></section>`;
}

// ---------- exchange rates ----------
const foreignInUse = ws => [...new Set(ws.accounts.filter(a => !a.archived && a.currency !== ws.settings.currency).map(a => a.currency))];
function ratesPanel() {
  const ws = W(), base = ws.settings.currency, used = foreignInUse(ws), extra = Object.keys(ws.settings.rates || {}).filter(c => !used.includes(c));
  const line = c => { const r = F.rateFor(ws, c);
    return `<div class="item"><div class="main"><div class="title">1 ${esc(c)} = ${r ? esc(r.rate) + ' ' + esc(base) : 'no rate yet'}</div><div class="sub">${!r ? 'Will update when online' : r.source === 'yours' ? 'Your own rate' : 'Automatic, ' + esc(dateLabel(r.date))}</div></div>${r?.source === 'yours' ? `<button class="btn sm" data-act="rate-del" data-id="${esc(c)}">Use automatic</button>` : `<button class="btn sm" data-act="rate-own" data-id="${esc(c)}">Use my own rate</button>`}</div>`; };
  return `<p class="small muted">Updated automatically each day when you are online, from ${esc(RATE_SOURCE)}. Only currency codes are sent. Without any rate, totals say they are incomplete instead of counting the money as zero.</p>
    ${used.length + extra.length ? `<div class="list">${[...used, ...extra].map(line).join('')}</div><div><button class="btn sm" data-act="rates-now">Update now</button></div>` : `<p class="small muted">All your accounts are in ${esc(base)}. Rates appear here when you add an account in another currency.</p>`}`;
}
let ratesBusy = false;
async function updateRates({force = false, tell = false} = {}) {
  const ws = W(); if (!ws || ratesBusy) return;
  const need = foreignInUse(ws).filter(c => !ws.settings.rates?.[c]);
  if (!need.length) { if (tell) toast('No automatic rates needed.'); return; }
  const fresh = c => { const a = ws.settings.autoRates?.[c]; return a?.fetchedAt && Date.now() - Date.parse(a.fetchedAt) < 12 * 3600e3; };
  if (!force && need.every(fresh)) return;
  if (!navigator.onLine) { if (tell) toast('Offline: the last rates are kept until you are online.'); return; }
  ratesBusy = true;
  try {
    const got = await fetchRates(ws.settings.currency, need);
    if (Object.keys(got.rates).length) await store.change(d => { F.setAutoRates(d, got.rates, {date: got.date, source: RATE_SOURCE}); }, 'rates');
    if (tell) toast(got.missing.length ? `Updated. No rate available for ${got.missing.join(', ')}; set your own.` : 'Rates updated.');
  } catch { if (tell) toast('Could not reach the rates service. The last rates are kept.'); }
  finally { ratesBusy = false; }
}

// ---------- files ----------
function pickFile(accept, then) { const p = $('#pick-file'); p.accept = accept; p.value = ''; p.onchange = () => p.files[0] && then(p.files[0]); p.click(); }
function download(name, text, type = 'application/json') { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type})); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
const csvCell = v => /[",\n]/.test(String(v)) ? '"' + String(v).replaceAll('"', '""') + '"' : String(v);

// ---------- actions ----------
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, id = b.dataset.id, ws = W();
  try {
    switch (a) {
      case 'start': await store.start({currency: $('#setup-currency').value}); break;
      case 'add-account': accountSheet(); break;
      case 'add-person': sheet({title: 'Add a person', body: field('Name', '<input name="name" required>'), onSubmit: async f => { await act(d => F.addPerson(d, {name: val(f, 'name')}), 'Added.'); }}); break;
      case 'add-entry': quickAddSheet(b.dataset.kind === 'transfer' ? 'transfer' : b.dataset.kind); break;
      case 'quick-add': quickAddSheet(); break;
      case 'flex-notice-ok': await act(d => { d.settings.flexibleNoticeSeen = true; }); break;
      case 'edit-entry': quickAddSheet(null, F.byId(ws.journals, id)); break;
      case 'more-sections': sheet({title: 'FundIt', submit: '', body: `<nav class="more-list">${SECTIONS.map(([id, label]) => `<a href="#${id}" onclick="this.closest('dialog').close()">${esc(label)}</a>`).join('')}</nav>`}); break;
      case 'import': importSheet(); break;
      case 'import-profile': profileImportSheet(); break;
      case 'stop-income': if (confirm('Stop expecting this income? Pay already received stays in your records; future expected pay is removed.')) await act(d => F.stopIncomeSource(d, id), 'Income stopped.'); break;
      case 'add-income': {
        const into = ws.accounts.filter(x => !x.archived && F.isLiquid(x));
        const f = sheet({title: 'Set up income', body: `<div class="form">${field('Name', '<input name="name" required placeholder="e.g. Salary">', 'wide')}
          ${field('Paid into', `<select name="accountId">${opts([...into.map(x => [x.id, `${x.name} · ${typeLabel(x)}`]), ['__new', '+ A new account']], into[0]?.id || '__new')}</select>`, 'wide')}</div>
          <fieldset data-new-account style="border:1px solid var(--line);border-radius:14px;padding:12px"><legend class="small muted">New account for this income</legend>${accountFields('n-', 'bank')}</fieldset>
          <div class="form">${field('Usual amount (after deductions)', moneyInput('amount'))}${field('How often', `<select name="freq">${opts([['monthly', 'Monthly'], ['semimonthly', 'Twice a month'], ['fortnightly', 'Every 2 weeks'], ['weekly', 'Weekly'], ['annual', 'Yearly'], ['once', 'Once only'], ['', 'Irregular']], 'monthly')}</select>`)}${field('Next pay date', dateInput('anchor'))}
          ${field('Paid on (twice a month)', `<span class="row"><select name="day1" aria-label="First payday">${opts(Array.from({length: 28}, (_, i) => [String(i + 1), String(i + 1)]), '15')}</select><span>and</span><select name="day2" aria-label="Second payday">${opts([...Array.from({length: 28}, (_, i) => [String(i + 1), String(i + 1)]), ['last', 'Last day']], 'last')}</select></span>`)}${field('If paid on a weekend', `<select name="adjust">${opts([['none', 'Keep the date'], ['previous', 'Paid the working day before'], ['next', 'Paid the next working day']], 'previous')}</select>`)}</div><p class="small muted">Paid twice a month? Choose “Twice a month” and the two days, e.g. the 15th and the last day.</p>`,
          onSubmit: async f => {
            const freq = val(f, 'freq'), isNew = val(f, 'accountId') === '__new', acct = isNew ? readAccount(f, 'n-') : null;
            if (acct && !F.isLiquid({...acct, archived: false})) throw Error('Income goes into cash, a savings or current account, or an e-wallet.');
            await act(d => { const accountId = isNew ? F.addAccount(d, acct).id : val(f, 'accountId'); return F.addIncomeSource(d, {name: val(f, 'name'), accountId, expectedMinor: readMoney(f, 'amount', {required: false}), schedule: freq ? {freq, anchor: val(f, 'anchor'), adjust: val(f, 'adjust'), ...(freq === 'semimonthly' ? {days: [val(f, 'day1'), val(f, 'day2')].map(x => x === 'last' ? 'last' : Number(x))} : {})} : null}); }, isNew ? 'Account and income added.' : 'Income added.');
          }});
        wireAccountFields(f, 'n-');
        const t = f.elements['n-type']; t.innerHTML = opts([['bank', 'Bank account'], ['wallet', 'E-wallet'], ['cash', 'Cash']], 'bank'); t.dispatchEvent(new Event('change'));
        const toggle = () => { f.querySelector('[data-new-account]').hidden = f.elements.accountId.value !== '__new'; }; f.elements.accountId.addEventListener('change', toggle); toggle();
        const twice = () => { f.elements.day1.closest('label, .field, div').hidden = f.elements.freq.value !== 'semimonthly'; }; f.elements.freq.addEventListener('change', twice); twice();
        break;
      }
      case 'add-bill': { const f = sheet({title: 'Add a bill or commitment', wide: true, body: billForm(null), submit: 'Add bill', onSubmit: async f => {
        const b2 = readBill(f); await act(d => F.addObligation(d, {name: val(f, 'name'), payee: val(f, 'payee'), categoryId: val(f, 'categoryId'), notes: val(f, 'notes'), ...readBillDetails(f), ...b2}), 'Bill added.'); }}); wireBillForm(f); break; }
      case 'edit-bill': billEditSheet(id); break;
      case 'end-bill': { const o = F.byId(ws.obligations, id); sheet({title: 'When does ' + o.name + ' end?', submit: 'Save', body: `<div class="form">${field('Last payment', `<input type="date" name="endDate" value="${esc(F.currentVersion(o).endDate || '')}">`)}${field('or payments left', '<input name="n" type="number" min="1" max="600">')}</div><p class="small muted">Due dates after the last payment disappear; payments already made stay. Leave both empty to remove the end date.</p>`,
        onSubmit: async f => { const n = Number(val(f, 'n')); await act(d => F.setObligationEnd(d, id, n ? F.endAfterPayments(d, F.byId(d.obligations, id), n) : val(f, 'endDate') || null), 'Saved.'); }}); break; }
      case 'bill-status': if (b.dataset.status === 'retired' && !confirm('End this commitment? Its history stays; no new due dates are created.')) break; await act(d => F.setObligationStatus(d, id, b.dataset.status), 'Saved.'); break;
      case 'bill-filter': sessionStorage.setItem('fundit.bills', id); render(); break;
      case 'skip': if (confirm('Skip this due date? It will no longer be planned or shown as due.')) await act(d => F.cancelOccurrence(d, id), 'Skipped.'); break;
      case 'set-amount': { const o = F.byId(ws.occurrences, id); sheet({title: 'Amount for ' + F.byId(ws.obligations, o.obligationId).name, body: field('Amount for ' + dateLabel(o.dueDate), moneyInput('amount', o.amountMinor ?? '')), onSubmit: async f => { await act(d => F.setOccurrenceAmount(d, id, readMoney(f, 'amount')), 'Saved.'); }}); break; }
      case 'pay-bill': { const o = F.byId(ws.occurrences, id), ob = F.byId(ws.obligations, o.obligationId);
        sheet({title: 'Pay ' + ob.name, body: `<div class="form">${field('Paid from', `<select name="accountId">${accountOpts(x => x.type !== 'loan' && x.id !== ob.payToAccountId, ob.fundingAccountId)}</select>`)}${field('Amount', moneyInput('amount', o.amountMinor - F.settledAmount(o)))}${field('Date paid', dateInput('date'))}</div><p class="small muted">Only record it once you have actually paid.</p><label class="check"><input type="checkbox" name="extra"> Paying more than the bill (extra payment)</label>`,
          onSubmit: async f => { await act(d => F.payOccurrence(d, id, {date: val(f, 'date'), accountId: val(f, 'accountId'), amountMinor: readMoney(f, 'amount'), allowExtra: f.elements.extra.checked}), 'Payment recorded.'); }}); break; }
      case 'line-menu': { const o = F.byId(ws.occurrences, id), ob = F.byId(ws.obligations, o.obligationId), left = o.amountMinor == null ? null : o.amountMinor - F.settledAmount(o);
        const f = sheet({title: ob.name, submit: '', body: `<p class="small muted">Due ${esc(dateLabel(o.dueDate))}${left != null ? ' · ' + money(left) + ' to pay' : ''}</p><div class="stack menu-list">
          <button type="button" class="btn" data-m="next">Move to the next ${F.planMode(ws) === 'month' ? 'month' : 'pay period'}</button>
          ${o.planDate ? '<button type="button" class="btn" data-m="reset">Put it back where it belongs</button>' : ''}
          <button type="button" class="btn" data-m="amount">Change the amount this time</button>
          <button type="button" class="btn" data-m="skip">Skip this time</button>
          <button type="button" class="btn" data-m="edit">Edit the bill (every time)</button></div>`});
        f.querySelector('[data-m="next"]').onclick = async () => { $('#sheet').close(); await act(d => F.moveToNextPeriod(d, id), F.planMode(ws) === 'month' ? 'Moved to next month.' : 'Moved to the next pay period.'); };
        f.querySelector('[data-m="reset"]')?.addEventListener('click', async () => { $('#sheet').close(); await act(d => F.resetPlanDate(d, id), 'Put back.'); });
        f.querySelector('[data-m="edit"]').onclick = () => { $('#sheet').close(); billEditSheet(ob.id); };
        f.querySelector('[data-m="skip"]').onclick = async () => { if (!confirm(`Skip ${ob.name} due ${dateLabel(o.dueDate)}? Nothing is paid and it leaves the plan.`)) return; $('#sheet').close(); await act(d => F.cancelOccurrence(d, id), 'Skipped this time.'); };
        f.querySelector('[data-m="amount"]').onclick = () => { $('#sheet').close(); sheet({title: ob.name + ': this time only', submit: 'Save', body: `<div class="form">${field('Amount this time', moneyInput('amount', o.amountMinor ?? ''))}</div><p class="small muted">Only the ${esc(dateLabel(o.dueDate))} payment changes. To change it every time, edit the bill.</p>`,
          onSubmit: async g => { await act(d => F.setOccurrenceAmount(d, id, readMoney(g, 'amount')), 'Amount changed for this time.'); }}); };
        break; }
      case 'send-person': { const [payday, personId] = id.split('|'), clone = structuredClone(ws), month = payday.slice(0, 7);
        const per = F.planMonth(clone, month).periods.find(x => x.payday === payday), g = per?.people.find(x => x.personId === personId); if (!g) break;
        const open = g.lines.filter(l => !l.paid), person = F.byId(ws.people, personId);
        sheet({title: 'Send to ' + (person?.name || 'them'), submit: 'Mark sent', body: `<div class="form">${field('Sent from', `<select name="accountId">${accountOpts(x => x.type !== 'loan' && x.type !== 'asset', F.mainIncomeAccount(ws))}</select>`)}${field('Date sent', dateInput('date'))}</div>
          <div class="pp-items">${open.map(l => `<div class="mp-row"><span class="d">${esc(dateLabel(l.dueDate).replace(/,? \d{4}$/, ''))}</span><span class="n">${esc(l.name)}</span><span></span><span class="a num">${money(l.billMinor - l.paidMinor)}</span><span></span></div>`).join('')}</div>
          <p><strong>Total ${money(F.sum(open.map(l => l.billMinor - l.paidMinor)))}</strong></p><p class="small muted">Each item is recorded as paid in its own category. Only mark it once the money has gone.</p>`,
          onSubmit: async f => { await act(d => F.payTogether(d, open.map(l => l.occurrenceId), {date: val(f, 'date'), accountId: val(f, 'accountId')}), 'Marked as sent.'); }});
        break; }
      case 'plan-by': await act(d => { d.settings.planBy = id === 'month' ? 'month' : 'payday'; }, id === 'month' ? 'Planning by calendar month.' : 'Planning pay by pay.'); break;
      case 'receive': { const o = F.byId(ws.incomeOccurrences, id), s = F.byId(ws.incomeSources, o.sourceId);
        sheet({title: 'Received ' + s.name, body: `<div class="form">${field('Amount received', moneyInput('amount', o.expectedMinor ?? ''))}${field('Date', dateInput('date', o.date <= today() ? o.date : today()))}</div>`, onSubmit: async f => {
          const r = await act(d => F.receiveIncome(d, id, {amountMinor: readMoney(f, 'amount'), date: val(f, 'date')}));
          toast(r.varianceMinor ? `Recorded. ${F.formatMoney(Math.abs(r.varianceMinor), cur())} ${r.varianceMinor < 0 ? 'less' : 'more'} than expected; the plan uses what you received.` : 'Income recorded.'); }}); break; }
      case 'new-plan': if (!ws.settings.planSeen) await act(d => { d.settings.planSeen = true; }); location.hash = '#plan'; break;
      case 'regen': await saveAllocInputs(id); await act(d => F.generatePlan(d, id, {mode: F.latestRevision(F.byId(d.cycles, id))?.mode || 'actual', asOf: today(), extras: F.latestRevision(F.byId(d.cycles, id))?.allocations.filter(x => x.kind === 'extra').map(x => ({name: x.name, amountMinor: x.requiredMinor, categoryId: x.categoryId})) || []}), 'Recalculated.'); break;
      case 'revise': await act(d => F.generatePlan(d, id, {asOf: today(), extras: F.latestRevision(F.byId(d.cycles, id)).allocations.filter(x => x.kind === 'extra' && !x.executedMinor).map(x => ({name: x.name, amountMinor: x.requiredMinor - (x.executedMinor || 0), categoryId: x.categoryId}))}), 'New draft made from today’s balances. Paid lines are kept as they are.'); break;
      case 'extra': sheet({title: 'Add an extra item', body: `<div class="form">${field('What for', '<input name="name" required placeholder="e.g. Birthday gift">', 'wide')}${field('Amount', moneyInput('amount'))}${field('Category', `<select name="categoryId">${catOpts('expense', 'cat-other')}</select>`)}${field('Priority', `<select name="priority">${opts([['normal', 'Regular'], ['optional', 'Optional'], ['essential', 'Essential']], 'normal')}</select>`)}</div>`,
        onSubmit: async f => { const extra = {name: val(f, 'name'), amountMinor: readMoney(f, 'amount'), categoryId: val(f, 'categoryId'), priority: val(f, 'priority')}; await saveAllocInputs(id);
          await act(d => { const prev = F.latestRevision(F.byId(d.cycles, id)); return F.generatePlan(d, id, {mode: prev.mode, asOf: today(), extras: [...prev.allocations.filter(x => x.kind === 'extra').map(x => ({name: x.name, amountMinor: x.requiredMinor, categoryId: x.categoryId, priority: x.priority})), extra]}); }, 'Added to the plan.'); }}); break;
      case 'round': { const c = F.byId(ws.cycles, b.dataset.cycle), p = F.latestRevision(c).packages.find(x => x.key === b.dataset.key);
        const step = 10 ** F.minorDigits(cur()) * 1000, suggest = Math.ceil(p.linesMinor / step) * step;
        sheet({title: 'Round up this transfer', body: `<p>Lines add up to ${money(p.linesMinor)}. The extra becomes its own line in the plan, so nothing is hidden.</p>${field('Send this amount', moneyInput('amount', suggest))}`, onSubmit: async f => { await act(d => F.roundPackage(d, c.id, p.key, readMoney(f, 'amount')), 'Rounded.'); }}); break; }
      case 'approve': await saveAllocInputs(id); await act(d => F.approvePlan(d, id, {acknowledge: !!$('#ack')?.checked}), 'Plan approved. Money is set aside; mark lines paid as you pay them.'); break;
      case 'exec': { const c = F.byId(ws.cycles, b.dataset.cycle), al = F.latestRevision(c).allocations.find(x => x.id === id), occ = al.occurrenceId && F.byId(ws.occurrences, al.occurrenceId);
        const setAside = occ ? Math.min(occ.amountMinor - F.settledAmount(occ), F.reservedFor(ws, occ.id)) : F.openReserved(ws, al);
        sheet({title: 'Mark paid: ' + al.name, body: `<div class="form">${field('Paid from', `<select name="accountId">${accountOpts(x => x.type !== 'loan' && x.id !== al.payToAccountId, al.sourceAccountId)}</select>`)}${field('Amount paid', moneyInput('amount', setAside))}${field('Date', dateInput('date'))}</div>
          <p class="small muted">${money(setAside)} is set aside for this${al.earlierMinor ? ', including money from an earlier plan' : ''}.</p><label class="check"><input type="checkbox" name="extra"> This is an extra payment above what was set aside</label>`,
          onSubmit: async f => { await act(d => F.executeAllocation(d, c.id, id, {date: val(f, 'date'), accountId: val(f, 'accountId'), amountMinor: readMoney(f, 'amount'), allowExtra: f.elements.extra.checked}), 'Recorded as paid.'); }}); break; }
      case 'release': if (confirm('Release this money? It becomes free to spend; the bill stays due.')) await act(d => F.releaseReservation(d, b.dataset.cycle, id), 'Released.'); break;
      case 'matured': if (b.dataset.unpaid !== '0' && !confirm('Mark it finished even though FundIt shows money unpaid? Only do this if it was settled another way.')) break; await act(d => F.confirmMatured(d, id, {acceptUnpaid: b.dataset.unpaid !== '0'}), 'Marked finished.'); break;
      case 'close-plan': { const r = F.latestRevision(F.byId(ws.cycles, id)), lines = r.allocations.filter(x => F.openReserved(ws, x) > 0);
        if (!lines.length) { if (confirm('Close this plan?')) await act(d => F.closeCycle(d, id, {on: today()}), 'Plan closed.'); break; }
        const keepable = x => { const o = x.occurrenceId && F.byId(ws.occurrences, x.occurrenceId); return o && !(o.periodStart && o.dueDate < today()); };
        sheet({title: 'Close this plan', submit: 'Close plan', body: `<p class="muted">Money set aside but not yet paid. Keep it set aside for the bills that are still due, or release it to spend. Unpaid bills stay due either way.</p>
          ${lines.map(x => `<div class="item"><label class="check main"><input type="checkbox" name="keep-${x.id}" ${keepable(x) ? 'checked' : 'disabled'}> ${esc(x.name)}${x.dueDate ? ' · due ' + dateLabel(x.dueDate) : ''}</label><div class="num">${money(F.openReserved(ws, x))}</div></div>`).join('')}
          <p class="small muted">Ticked: kept set aside for later plans. Not ticked: released.</p>`,
          onSubmit: async f => { const release = lines.filter(x => !f.elements['keep-' + x.id].checked).map(x => x.id); const out = await act(d => F.closeCycle(d, id, {release, on: today()}));
            toast(`Plan closed. ${out.carriedMinor ? money(out.carriedMinor) + ' kept set aside' : ''}${out.carriedMinor && out.releasedMinor ? ', ' : ''}${out.releasedMinor ? money(out.releasedMinor) + ' released' : ''}.`); }}); break; }
      case 'reverse': if (confirm('Reverse this entry? A matching opposite entry is added; the original stays in the history.')) await act(d => F.reverseJournal(d, id, {date: today()}), 'Reversed.'); break;
      case 'reconcile': { const acc = F.account(ws, id); sheet({title: 'Check ' + acc.name, body: `<p class="muted">Enter the balance shown by your bank, card or e-wallet.</p><div class="form">${field('Balance on statement or app', moneyInput('amount', '', 'required'))}${field('As of', dateInput('date'))}</div>`,
        onSubmit: async f => { const r = await act(d => F.markReconciled(d, id, {statementMinor: F.parseMoney(val(f, 'amount'), acc.currency), date: val(f, 'date')})); if (!r.ok) throw Error(`FundIt shows ${F.formatMoney(F.balance(W(), id, {asOf: val(f, 'date')}), acc.currency)}, which differs by ${F.formatMoney(r.differenceMinor, acc.currency)}. Add the missing entries, then check again.`); toast('Balances match.'); }}); break; }
      case 'terms-edit': termsSheet(b.dataset.type, id); break;
      case 'doc-attach': await attachSheet(b.dataset.type, id); break;
      case 'doc-add': { const type = b.dataset.type; pickFile('*/*', async file => {
        try { const ref = await keepIt().addFile(file, {title: file.name.replace(/\.[a-z0-9]+$/i, '')}); await act(d => F.linkDocument(d, {entityType: type, entityId: id, ref}), 'Saved in KeepIt and linked.'); } catch (e) { toast(e.message); } }); break; }
      case 'doc-open': { const d = (recordOf(b.dataset.type, id).documents || []).find(x => x.id === b.dataset.doc); await keepIt().open(d.ref); break; }
      case 'doc-unlink': if (confirm('Remove this link? The document stays in KeepIt.')) await act(d => F.unlinkDocument(d, {entityType: b.dataset.type, entityId: id, documentId: b.dataset.doc}), 'Link removed.'); break;
      case 'revalue': { const acc = F.account(ws, id); sheet({title: 'Update value: ' + acc.name, body: `<p class="muted">Your best estimate of what it would sell for now, e.g. from recent sales nearby or a dealer’s price guide. This changes your net worth only; it is never counted as income or spending.</p><div class="form">${field('Estimated value', moneyInput('amount', F.balance(ws, id)))}${field('As of', dateInput('date'))}${field('Note (optional)', '<input name="memo" placeholder="e.g. Appraisal">', 'wide')}</div>`,
        onSubmit: async f => { const v = F.parseMoney(val(f, 'amount'), acc.currency); if (v == null || v < 0) throw Error('Enter the estimated value.'); await act(d => F.revalueAsset(d, {accountId: id, valueMinor: v, date: val(f, 'date'), memo: val(f, 'memo')}), 'Value updated.'); }}); break; }
      case 'edit-account': editAccountSheet(F.account(ws, id)); break;
      case 'restore-account': await act(d => F.restoreAccount(d, id), 'Restored.'); break;
      case 'archive': if (confirm('Archive this account? Its history stays.')) { await act(d => F.archiveAccount(d, id), 'Archived.'); go('accounts'); } break;
      case 'statement': statementSheet(id); break;
      case 'repay-check': { const amt = F.parseMoney($('#repay-' + id).value, cur()); $('#repay-msg-' + id).textContent = amt == null ? 'Enter an amount.' : F.repaymentCheck(ws, id, amt).message; break; }
      case 'compare': {
        const debts = [...document.querySelectorAll('[data-rate]')].map(el => ({name: F.byId(ws.accounts, el.dataset.rate).name, balanceMinor: F.balance(ws, el.dataset.rate), ratePct: Number(el.value), minimumMinor: F.parseMoney(document.querySelector(`[data-min="${el.dataset.rate}"]`).value, cur()) || 0})).filter(d => d.balanceMinor > 0);
        if (debts.some(d => !(d.ratePct >= 0) || !d.minimumMinor)) { toast('Enter a rate and a minimum for each debt.'); break; }
        const r = F.compareDebtStrategies(debts, F.parseMoney($('#extra').value || '0', cur()) || 0), line = (l, x) => `<div class="item"><div class="main"><div class="title">${l}</div><div class="sub">${x.finished ? `Paid off in ${x.months} months` : 'Not paid off in 50 years at these payments'}</div></div>${money(x.interestMinor)} interest</div>`;
        $('#compare-out').innerHTML = `<div class="list" style="margin-top:10px">${line('Highest rate first (avalanche)', r.avalanche)}${line('Smallest balance first (snowball)', r.snowball)}</div><p class="small muted">Estimate. Minimums and arrears are always paid first in both.</p>`; break; }
      case 'days': sessionStorage.setItem('fundit.days', id); render(); break;
      case 'month': sessionStorage.setItem('fundit.month', id); render(); break;
      case 'save-budgets': {
        const bva = F.budgetVsActual(structuredClone(ws), id), cur0 = Object.fromEntries(bva.rows.map(r => [r.categoryId, r.budgetMinor]));
        const changes = [...document.querySelectorAll('[data-budget]')].map(el => ({categoryId: el.dataset.budget, v: el.value.trim() ? F.parseMoney(el.value, cur()) : 0}));
        if (changes.some(c => c.v == null || c.v < 0)) { toast('Check the budget amounts.'); break; }
        const diff = changes.filter(c => (cur0[c.categoryId] ?? 0) !== c.v);
        if (!diff.length) { toast('No changes.'); break; }
        await act(d => { F.ensureOccurrences(d, F.addDays(today(), 400)); for (const c of diff) F.setCategoryBudget(d, {categoryId: c.categoryId, amountMinor: c.v, month: id}); F.ensureOccurrences(d, F.addDays(today(), 400)); }, `Spending money saved from ${monthName(id, true)}.`); break; }
      case 'period': sessionStorage.setItem('fundit.period', id); render(); break;
      case 'export-csv': { const rows = [['Date', 'Type', 'Description', 'Account', 'Category', 'Amount', 'Currency']];
        for (const j of ws.journals.filter(j => j.date >= b.dataset.from && j.date <= b.dataset.to).sort((x, y) => x.date.localeCompare(y.date))) for (const p of j.postings) if (p.l.startsWith('acct:')) rows.push([j.date, JOURNAL_LABEL[j.type] || j.type, j.memo, F.byId(ws.accounts, p.l.slice(5))?.name || '', j.categoryId ? F.byId(ws.categories, j.categoryId)?.name || '' : '', ((p.d - p.c) / 10 ** F.minorDigits(p.cur || j.currency)).toFixed(F.minorDigits(p.cur || j.currency)), p.cur || j.currency]);
        download(`FundIt_entries_${b.dataset.from}_${b.dataset.to}.csv`, rows.map(r => r.map(csvCell).join(',')).join('\n'), 'text/csv'); break; }
      case 'rates-now': await updateRates({force: true, tell: true}); break;
      case 'rate-own': { const c = id; sheet({title: 'Your own rate for ' + c, body: `<p class="muted">How many ${esc(cur())} one ${esc(c)} is worth. Your rate is used instead of the automatic one until you remove it.</p>${field('1 ' + c + ' =', `<input name="rate" inputmode="decimal" value="${esc(F.rateFor(ws, c)?.rate || '')}">`)}`, onSubmit: async f => { const r = val(f, 'rate'); if (!(Number(r) > 0)) throw Error('Enter a rate above zero.'); await act(d => { d.settings.rates[c] = r; }, 'Your rate is now used for ' + c + '.'); }}); break; }
      case 'rate-add': { const code = $('#rate-code').value.trim().toUpperCase(), rate = $('#rate-val').value.trim(); if (!/^[A-Z]{3}$/.test(code) || !(Number(rate) > 0)) { toast('Enter a currency code and a rate above zero.'); break; } await act(d => { d.settings.rates[code] = rate; }, 'Rate added.'); break; }
      case 'rate-del': await act(d => { delete d.settings.rates[id]; }, 'Back to the automatic rate.'); updateRates({}); break;
      case 'cat-add': { const name = $('#cat-name').value.trim(); if (!name) break; const kind = $('#cat-kind').value; await act(d => F.addCategory(d, {name, kind, parentId: kind === 'expense' ? $('#cat-parent').value || null : null}), 'Category added.'); break; }
      case 'dep-accept': { const acc = F.account(ws, id), sug = F.depreciationSuggestion(ws, id); if (!sug) break; if (confirm(`Change ${acc.name}'s value to ${F.formatMoney(sug.suggestedMinor, acc.currency)}? This lowers your net worth only; it is not spending.`)) await act(d => F.revalueAsset(d, {accountId: id, valueMinor: sug.suggestedMinor, date: today(), memo: 'Depreciation'}), 'Value updated.'); break; }
      case 'move': { const c = F.byId(ws.cycles, b.dataset.cycle), to = F.account(ws, id), from = F.mainIncomeAccount(ws);
        sheet({title: 'Move money to ' + to.name, body: `<div class="form">${field('From', `<select name="fromId">${accountOpts(x => F.isLiquid(x) && x.id !== id, from)}</select>`)}${field('Amount moved', moneyInput('amount', Number(b.dataset.amount)))}${field('Date', dateInput('date'))}</div><p class="small muted">Record it once you have actually moved the money. Moving money between your own accounts is not spending.</p>`,
          onSubmit: async f => { await act(d => F.recordAccountMove(d, c.id, {toAccountId: id, fromAccountId: val(f, 'fromId'), amountMinor: readMoney(f, 'amount'), date: val(f, 'date')}), 'Recorded.'); }}); break; }
      case 'save-settings': { const tz = $('#tz').value.trim(); try { new Intl.DateTimeFormat('en', {timeZone: tz}); } catch { toast('Unknown time zone.'); break; } await act(d => { d.settings.timeZone = tz; d.settings.calendar = $('#calendar').checked; }, 'Settings saved.'); break; }
      case 'backup': sheet({title: 'Download a locked backup', submit: 'Download', body: `<p class="muted">Choose a passphrase. Without it the backup cannot be opened, by you or anyone else.</p><div class="form">${field('Passphrase', '<input type="password" name="p1" autocomplete="new-password" minlength="8">')}${field('Again', '<input type="password" name="p2" autocomplete="new-password">')}</div>`,
        onSubmit: async f => { if (val(f, 'p1') !== val(f, 'p2')) throw Error('The passphrases do not match.'); download(`FundIt_backup_${today()}.fundit`, await encryptBackup(JSON.stringify(W()), val(f, 'p1'))); toast('Backup downloaded.'); }}); break;
      case 'export-json': sheet({title: 'Export data (JSON)', submit: 'Download', body: `<p>A plain, readable copy of everything in FundIt: accounts, bills, budgets, entries and plans. Useful to check figures or to share for troubleshooting.</p><p class="small overtext">It is not locked: anyone with the file can read all your figures and names. Keep it private, and use the locked backup for safekeeping.</p>`,
        onSubmit: async () => { download(`FundIt_data_${today()}.json`, JSON.stringify(W(), null, 2)); toast('Data exported.'); }}); break;
      case 'restore': pickFile('.fundit,.json,application/json', async file => { const text = await file.text();
        let plainWs = null; try { const j = JSON.parse(text); if (j?.schema && !j.cipher && !j.ct) plainWs = j; } catch {}
        if (plainWs) { sheet({title: 'Restore ' + file.name, submit: 'Restore', body: '<p class="muted">This exported data replaces FundIt on this device. Your current workspace is kept in “Earlier versions on this device”.</p>',
          onSubmit: async () => { const next = F.validateWorkspace(plainWs); if (W()) next.revision = W().revision + 1; await store.replace(next, 'restore'); toast('Data restored.'); go('home'); }}); return; }
        sheet({title: 'Restore ' + file.name, submit: 'Restore', body: `<p class="muted">The backup replaces FundIt on this device. Your current workspace is kept in “Earlier versions on this device”.</p>${field('Passphrase', '<input type="password" name="p" autocomplete="current-password">')}`,
          onSubmit: async f => { const next = F.validateWorkspace(JSON.parse(await decryptBackup(text, val(f, 'p')))); if (W()) next.revision = W().revision + 1; await store.replace(next, 'restore'); toast('Backup restored.'); go('home'); }}); }); break;
      case 'history': { const list = await store.history(); sheet({title: 'Earlier versions on this device', submit: '', body: `<p class="small muted">The last 30 saves on this device. Restoring one makes it the newest version; nothing is deleted.</p><div class="list">${list.map((h, i) => `<div class="item"><div class="main">${esc(new Date(h.at).toLocaleString())}<div class="sub">${esc(h.reason)} · version ${h.revision}</div></div><button class="btn sm" data-act="restore-history" data-id="${i}">Restore</button></div>`).join('')}</div>`}); restoreHistory.list = list; break; }
      case 'restore-history': { const h = restoreHistory.list?.[Number(id)]; if (!h || !confirm('Restore this version? The current one stays in the list.')) break; const next = F.validateWorkspace(JSON.parse(h.text)); next.revision = W().revision + 1; await store.replace(next, 'restore'); $('#sheet').close(); toast('Version restored.'); break; }
      case 'start-over': { const d0 = W();
        sheet({title: 'Start over', submit: 'Start over', body: `<p>This removes <strong>${d0.accounts.length} account${d0.accounts.length === 1 ? '' : 's'}, ${d0.obligations.length} bill${d0.obligations.length === 1 ? '' : 's'} and spending amount${d0.obligations.length === 1 ? '' : 's'} and ${d0.journals.length} entr${d0.journals.length === 1 ? 'y' : 'ies'}</strong>, here and in your KeepIt copy. Currency, time zone and rates stay.</p>
          <p class="small muted">To get it back later: Settings → Earlier versions on this device, or a backup. A backup is the safe copy — earlier versions keep only the last 30 saves.</p>
          <div class="row"><button class="btn" type="button" data-act="backup">Download a locked backup first</button></div>
          <div class="form">${field('Type START OVER to confirm', '<input name="confirm" autocomplete="off" autocapitalize="characters">')}</div>`,
          async onSubmit(f) {
            if (val(f, 'confirm').trim().toUpperCase() !== 'START OVER') throw Error('Type START OVER to confirm.');
            const next = F.startOver(W()); next.revision = W().revision + 1; next.updatedAt = new Date().toISOString();
            await store.replace(next, 'start over'); location.hash = '#home'; toast('Started over. The previous data is in Earlier versions.');
          }}); break; }
      case 'wipe': if (prompt('Type REMOVE to delete FundIt from this device. Your KeepIt copy and backups stay.') === 'REMOVE') { await store.clear(); toast('Removed from this device.'); } break;
    }
  } catch (e) { if (e?.message) toast(e.message); }
});
const restoreHistory = {};
// Planned amounts typed into a draft are kept before the plan is recalculated or approved.
async function saveAllocInputs(cycleId) {
  const inputs = [...document.querySelectorAll('[data-alloc]')]; if (!inputs.length) return;
  const changes = inputs.map(el => ({id: el.dataset.alloc, v: F.parseMoney(el.value || '0', cur())}));
  if (changes.some(c => c.v == null || c.v < 0)) throw Error('Check the planned amounts.');
  const rev = F.latestRevision(F.byId(W().cycles, cycleId));
  const diff = changes.filter(c => F.byId(rev.allocations, c.id)?.amountMinor !== c.v);
  if (diff.length) await store.change(d => { for (const c of diff) F.setAllocationAmount(d, cycleId, c.id, c.v); });
}
document.addEventListener('change', ev => { if (ev.target.matches('[data-alloc]')) saveAllocInputs(route.id).catch(e => toast(e.message)); });
document.addEventListener('change', async ev => {
  const g = ev.target.closest('[data-cat-group]'), p = ev.target.closest('[data-cat-parent]');
  if (g) { const c = F.byId(W().categories, g.dataset.catGroup); await act(d => F.updateCategory(d, c.id, {group: g.value || (c.parentId ? null : '')}), 'Saved.').catch(e => toast(e.message)); }
  if (p) await act(d => F.updateCategory(d, p.dataset.catParent, {parentId: p.value || null}), 'Saved.').catch(e => toast(e.message));
});
document.addEventListener('input', ev => {
  if (ev.target.id === 'act-search' || ev.target.id === 'bill-search') {
    sessionStorage.setItem(ev.target.id === 'act-search' ? 'fundit.q' : 'fundit.billq', ev.target.value);
    clearTimeout(document.searchT); document.searchT = setTimeout(() => { const pos = ev.target.selectionStart; render(); const el = $('#' + ev.target.id); el?.focus(); el?.setSelectionRange(pos, pos); }, 250);
  }
});
$('#hide').addEventListener('click', () => { localStorage.setItem('fundit.hide', String(localStorage.getItem('fundit.hide') !== 'true')); render(); });
window.addEventListener('hashchange', () => {
  if (location.hash === '#add') { history.replaceState(null, '', '#home'); route = parseRoute(); render(); quickAddSheet(); return; }
  if ($('#sheet').open && $('#sheet-form .more-list')) $('#sheet').close();
  route = parseRoute(); render(); window.scrollTo(0, 0);
});
window.addEventListener('online', () => { syncText = 'Saved on this device'; paintSync(); });

window.addEventListener('online', () => updateRates());
const ready = store.load().then(() => { render(); refreshSchedule(); updateRates(); window.dispatchEvent(new Event('fundit-ready')); }).catch(e => {
  $('#view').innerHTML = `<div class="notice bad">FundIt could not open its data on this device: ${esc(e.message)}. Nothing was changed or deleted.</div>`; throw e;
});
// Hover and tap values for chart marks (data-tip), with a crosshair on line charts.
const tip = Object.assign(document.createElement('div'), {className: 'tip', role: 'tooltip'}); document.body.append(tip);
function showTip(ev) {
  const el = ev.target.closest?.('[data-tip]'); document.querySelectorAll('svg .cross').forEach(c => c.setAttribute('visibility', 'hidden'));
  if (!el || document.documentElement.dataset.hide === 'true') { tip.hidden = true; return; }
  tip.textContent = el.dataset.tip; tip.hidden = false;
  const x = Math.min(innerWidth - tip.offsetWidth - 8, Math.max(8, ev.clientX + 12)), y = Math.max(8, ev.clientY - tip.offsetHeight - 12);
  tip.style.transform = `translate(${x}px,${y}px)`;
  const cross = el.closest('svg')?.querySelector('.cross'); if (cross && el.dataset.x) { cross.setAttribute('x1', el.dataset.x); cross.setAttribute('x2', el.dataset.x); cross.setAttribute('visibility', 'visible'); }
}
document.addEventListener('pointermove', showTip); document.addEventListener('pointerdown', showTip);
document.addEventListener('scroll', () => { tip.hidden = true; }, true);
window.FundItTest = {store, F};
