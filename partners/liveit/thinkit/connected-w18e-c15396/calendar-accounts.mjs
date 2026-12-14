// LiveIt calendar accounts: your Outlook, work (Microsoft 365) and Google calendars shown in LiveIt, kept up to
// date while LiveIt is open, plus calendar files (.ics) in and out for everything else (iCloud included).
// Outside events are shown, never copied into LiveIt's own records; they change only when you edit, add or
// delete one yourself (deleting always asks first).
import {readIcs, writeIcs} from './calendar-ics.mjs?v=1';

const ORIGIN = location.origin, RETURN = ORIGIN + '/partners/connected/?connected-app=liveit';
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const SETTINGS = 'liveit.calendarAccounts.v1', CACHE = 'liveit.calendarCache.v1', GTOKEN = 'liveit.google.token.v1', GSTATE = 'liveit.google.state.v1';
const PERSONAL_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';
const ACCOUNTS = {
  outlook: {label: 'Outlook', long: 'Outlook / Hotmail (personal Microsoft account)', kind: 'microsoft', authority: 'consumers', redirect: '/auth/callback/', workspace: 'personal', color: '#2563eb'},
  work: {label: 'Work', long: 'Work or school (Microsoft 365)', kind: 'microsoft', authority: 'organizations', redirect: '/auth/work/', workspace: 'work', color: '#7c3aed'},
  google: {label: 'Google', long: 'Google / Gmail', kind: 'google', workspace: 'personal', color: '#d1432b'},
};
const GOOGLE_SCOPES = 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly';
const pad = n => String(n).padStart(2, '0');
const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const clockOf = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const dayAdd = (iso, n) => { const [y, m, d] = iso.split('-').map(Number);return isoDay(new Date(y, m - 1, d + n)); };
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

const settings = Object.assign({outlook: {on: false}, work: {on: false}, google: {on: false}, googleClientId: ''}, read(SETTINGS, {}));
for (const a of Object.keys(ACCOUNTS)) settings[a] = Object.assign({on: false, workspace: ACCOUNTS[a].workspace, hidden: []}, settings[a]);
let cache = read(CACHE, {});
const status = {outlook: '', work: '', google: ''};
const saveSettings = () => write(SETTINGS, settings), saveCache = () => write(CACHE, cache);
const changed = () => window.dispatchEvent(new Event('liveit-external-change'));
const testing = ['127.0.0.1', 'localhost'].includes(location.hostname) && window.parent?.__liveitCalendarTest;

/* ---------- Signing in ---------- */
const msal = {};
async function microsoft(acct) {
  if (msal[acct]) return msal[acct];
  return msal[acct] = (async () => {
    const {b: Auth, c: clientId} = await import('/assets/chunk-ZJ27NWFH.js');
    // KeepIt's own Microsoft sign-in object hands over the MSAL client class; a separate client is made for
    // calendars so the OneDrive connection is left exactly as it is.
    const probe = new Auth({clientId, scope: 'visible_root'});await probe.initialize();
    const PCA = probe.pca.constructor, a = ACCOUNTS[acct];
    const pca = new PCA({auth: {clientId, authority: 'https://login.microsoftonline.com/' + a.authority, redirectUri: ORIGIN + a.redirect, navigateToLoginRequestUrl: false},
      cache: {cacheLocation: 'localStorage'}, system: {allowRedirectInIframe: true, loggerOptions: {piiLoggingEnabled: false, loggerCallback() {}}}});
    await pca.initialize();
    // Sign-in pages open in the whole window (LiveIt runs inside the suite's frame).
    const go = url => { (window.top || window).location.assign(url);return Promise.resolve(false); };
    pca.setNavigationClient({navigateInternal: go, navigateExternal: go});
    return pca;
  })().catch(e => { delete msal[acct];throw e; });
}
function msAccount(pca, acct) {
  const all = pca.getAllAccounts();
  return acct === 'outlook' ? all.find(a => a.tenantId === PERSONAL_TENANT) || null : all.find(a => a.tenantId && a.tenantId !== PERSONAL_TENANT) || null;
}
class NeedsSignIn extends Error {}
async function token(acct) {
  if (testing) return testing.token(acct);
  if (ACCOUNTS[acct].kind === 'google') {
    const t = read(GTOKEN, null);
    if (!t?.access_token || t.expires_at < Date.now() + 60000) throw new NeedsSignIn('Google needs a quick reconnect (Google asks again about once an hour).');
    return t.access_token;
  }
  const pca = await microsoft(acct), account = msAccount(pca, acct);
  if (!account) throw new NeedsSignIn('Not connected yet.');
  try { return (await pca.acquireTokenSilent({scopes: ['Calendars.ReadWrite'], account})).accessToken; }
  catch (e) { throw new NeedsSignIn('Microsoft needs you to confirm calendar access again.'); }
}
async function connect(acct) {
  settings[acct].on = true;saveSettings();
  if (testing) return testing.connect?.(acct);
  try { sessionStorage.setItem('keepit-owner-return-app', 'liveit');sessionStorage.setItem('liveit-calendar-return', acct); } catch {}
  if (ACCOUNTS[acct].kind === 'google') {
    const id = settings.googleClientId.trim();
    if (!/\.apps\.googleusercontent\.com$/.test(id)) { status.google = 'Paste your Google sign-in ID first (see “How to set this up”).';paint();return; }
    const state = crypto.randomUUID(), had = read(GTOKEN, null);write(GSTATE, state);
    const q = new URLSearchParams({client_id: id, redirect_uri: ORIGIN + '/auth/google/', response_type: 'token', scope: GOOGLE_SCOPES, include_granted_scopes: 'true', state, ...(had ? {} : {prompt: 'consent'})});
    (window.top || window).location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + q);
    return;
  }
  const pca = await microsoft(acct), account = msAccount(pca, acct);
  await pca.acquireTokenRedirect({scopes: ['Calendars.ReadWrite'], ...(account ? {account} : {prompt: 'select_account'}), redirectStartPage: RETURN});
}
async function disconnect(acct) {
  settings[acct].on = false;saveSettings();delete cache[acct];saveCache();status[acct] = '';
  if (acct === 'google') { const t = read(GTOKEN, null);localStorage.removeItem(GTOKEN);if (t?.access_token && !testing) fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(t.access_token), {method: 'POST'}).catch(() => {}); }
  changed();paint();
}

/* ---------- Reading and writing events ---------- */
async function api(acct, url, init = {}) {
  const t = await token(acct), ms = ACCOUNTS[acct].kind === 'microsoft';
  const res = await fetch(url, {...init, headers: {Authorization: 'Bearer ' + t, ...(ms ? {Prefer: `outlook.timezone="${TZ}"`} : {}), ...(init.body ? {'Content-Type': 'application/json'} : {}), ...init.headers}});
  if (res.status === 401) throw new NeedsSignIn('Your sign-in expired. Connect again.');
  if (!res.ok) { let msg = '';try { msg = (await res.json()).error?.message || ''; } catch {}throw new Error(msg || `The calendar service answered ${res.status}.`); }
  return res.status === 204 ? null : res.json();
}
const windowRange = () => { const now = new Date(), from = new Date(now.getFullYear(), now.getMonth() - 2, 1), to = new Date(now.getFullYear(), now.getMonth() + 7, 1);return {from, to}; };
// Local "YYYY-MM-DDTHH:MM" pieces from a provider's time.
const parts = s => ({day: s.slice(0, 10), time: s.slice(11, 16)});
const localParts = s => { const d = new Date(s);return {day: isoDay(d), time: clockOf(d)}; };
async function fetchMicrosoft(acct) {
  const g = 'https://graph.microsoft.com/v1.0';
  const cals = (await api(acct, `${g}/me/calendars?$select=id,name,hexColor,canEdit,isDefaultCalendar&$top=100`)).value || [];
  const {from, to} = windowRange(), events = [];
  for (const c of cals) {
    if (settings[acct].hidden.includes(c.id)) continue;
    let url = `${g}/me/calendars/${encodeURIComponent(c.id)}/calendarView?startDateTime=${from.toISOString()}&endDateTime=${to.toISOString()}&$select=id,subject,start,end,isAllDay,webLink,location,isCancelled&$top=500`;
    for (let page = 0; url && page < 10; page++) {
      const r = await api(acct, url);
      for (const e of r.value || []) {
        if (e.isCancelled) continue;
        const s = parts(e.start.dateTime), en = parts(e.end.dateTime);
        events.push({acct, cal: c.id, id: e.id, title: e.subject || '(No title)', allDay: !!e.isAllDay, startDay: s.day, time: e.isAllDay ? '' : s.time, endDay: e.isAllDay ? dayAdd(en.day, -1) : (en.time === '00:00' && en.day > s.day ? dayAdd(en.day, -1) : en.day), endTime: e.isAllDay ? '' : en.time, location: e.location?.displayName || '', link: e.webLink || '', canEdit: c.canEdit !== false});
      }
      url = r['@odata.nextLink'];
    }
  }
  return {calendars: cals.map(c => ({id: c.id, name: c.name, color: c.hexColor || '', canEdit: c.canEdit !== false, main: !!c.isDefaultCalendar})), events};
}
async function fetchGoogle() {
  const g = 'https://www.googleapis.com/calendar/v3';
  const cals = (await api('google', `${g}/users/me/calendarList?minAccessRole=reader`)).items || [];
  const {from, to} = windowRange(), events = [];
  for (const c of cals) {
    if (settings.google.hidden.includes(c.id)) continue;
    let token2 = '';
    for (let page = 0; page < 10; page++) {
      const r = await api('google', `${g}/calendars/${encodeURIComponent(c.id)}/events?singleEvents=true&orderBy=startTime&maxResults=2500&timeMin=${from.toISOString()}&timeMax=${to.toISOString()}&timeZone=${encodeURIComponent(TZ)}${token2 ? '&pageToken=' + token2 : ''}`);
      for (const e of r.items || []) {
        if (e.status === 'cancelled' || !e.start) continue;
        const all = !!e.start.date, s = all ? {day: e.start.date, time: ''} : localParts(e.start.dateTime), en = all ? {day: dayAdd(e.end.date, -1), time: ''} : localParts(e.end.dateTime);
        events.push({acct: 'google', cal: c.id, id: e.id, title: e.summary || '(No title)', allDay: all, startDay: s.day, time: s.time, endDay: !all && en.time === '00:00' && en.day > s.day ? dayAdd(en.day, -1) : en.day, endTime: en.time, location: e.location || '', link: e.htmlLink || '', canEdit: ['owner', 'writer'].includes(c.accessRole)});
      }
      if (!(token2 = r.nextPageToken)) break;
    }
  }
  return {calendars: cals.map(c => ({id: c.id, name: c.summaryOverride || c.summary, color: c.backgroundColor || '', canEdit: ['owner', 'writer'].includes(c.accessRole), main: !!c.primary})), events};
}
let refreshing = null;
async function refresh(only) {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    for (const acct of Object.keys(ACCOUNTS)) {
      if (!settings[acct].on || (only && only !== acct)) continue;
      try {
        const got = ACCOUNTS[acct].kind === 'google' ? await fetchGoogle() : await fetchMicrosoft(acct);
        cache[acct] = {...got, at: Date.now()};status[acct] = '';
      } catch (e) {
        status[acct] = e instanceof NeedsSignIn ? e.message : 'Could not update: ' + e.message;
        if (e instanceof NeedsSignIn) cache[acct] = {...(cache[acct] || {}), needsSignIn: true};
      }
    }
    saveCache();changed();paint();
  })().finally(() => { refreshing = null; });
  return refreshing;
}
const when = (day, time) => time ? `${day}T${time}:00` : `${day}T00:00:00`;
function body(acct, f) {
  const ms = ACCOUNTS[acct].kind === 'microsoft', endDay = f.endDay || f.day;
  if (ms) return f.allDay
    ? {subject: f.title, isAllDay: true, start: {dateTime: when(f.day), timeZone: TZ}, end: {dateTime: when(dayAdd(endDay, 1)), timeZone: TZ}}
    : {subject: f.title, isAllDay: false, start: {dateTime: when(f.day, f.time), timeZone: TZ}, end: {dateTime: when(endDay, f.endTime || f.time), timeZone: TZ}};
  return f.allDay
    ? {summary: f.title, start: {date: f.day}, end: {date: dayAdd(endDay, 1)}}
    : {summary: f.title, start: {dateTime: when(f.day, f.time), timeZone: TZ}, end: {dateTime: when(endDay, f.endTime || f.time), timeZone: TZ}};
}
async function save(acct, cal, id, f) {
  const ms = ACCOUNTS[acct].kind === 'microsoft', b = JSON.stringify(body(acct, f));
  if (ms) await api(acct, id ? `https://graph.microsoft.com/v1.0/me/events/${encodeURIComponent(id)}` : `https://graph.microsoft.com/v1.0/me/calendars/${encodeURIComponent(cal)}/events`, {method: id ? 'PATCH' : 'POST', body: b});
  else await api(acct, `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal)}/events${id ? '/' + encodeURIComponent(id) : ''}`, {method: id ? 'PATCH' : 'POST', body: b});
  await refresh(acct);
}
async function remove(acct, cal, id) {
  if (ACCOUNTS[acct].kind === 'microsoft') await api(acct, `https://graph.microsoft.com/v1.0/me/events/${encodeURIComponent(id)}`, {method: 'DELETE'});
  else await api(acct, `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal)}/events/${encodeURIComponent(id)}`, {method: 'DELETE'});
  await refresh(acct);
}

/* ---------- What LiveIt's calendar shows ---------- */
const calName = (acct, id) => cache[acct]?.calendars?.find(c => c.id === id)?.name || '';
function listForDay(iso, scope) {
  const out = [];
  for (const acct of Object.keys(ACCOUNTS)) {
    const s = settings[acct], c = cache[acct];
    if (!s.on || !c?.events || !(s.workspace === scope || s.workspace === 'both')) continue;
    for (const e of c.events) {
      if (e.startDay > iso || e.endDay < iso || s.hidden.includes(e.cal)) continue;
      out.push({id: `ext:${acct}:${e.cal}:${e.id}`, body: e.title, type: 'event', date: iso, time: e.allDay ? '' : e.startDay === iso ? e.time : '', endDate: e.endDay, endTime: e.allDay ? '' : e.endTime, allDay: e.allDay, repeat: 'none', categories: [], workspace: scope,
        source: 'external', accountLabel: ACCOUNTS[acct].label, calendarName: calName(acct, e.cal), color: ACCOUNTS[acct].color});
    }
  }
  // FundIt bill due dates (names, dates and states only; FundIt never shares amounts). Shown in Personal.
  if (scope === 'personal') for (const b of fundItBills()) if (b.date === iso)
    out.push({id: 'fundit:' + b.id, body: b.title + (b.state.startsWith('overdue') ? ' (overdue)' : b.state === 'settled' ? ' (paid)' : ''), type: 'event', date: iso, time: '', endDate: iso, endTime: '', allDay: true, repeat: 'none', categories: [], workspace: scope,
      source: 'external', accountLabel: 'FundIt', calendarName: 'Bills and key dates', color: '#a8691e'});
  return out.sort((a, b) => (a.allDay ? '' : a.time || '99').localeCompare(b.allDay ? '' : b.time || '99'));
}
function fundItBills() { try { return JSON.parse(localStorage.getItem('fundit.calendar.v1') || 'null')?.items || []; } catch { return []; } }
window.addEventListener('storage', ev => { if (ev.key === 'fundit.calendar.v1') changed(); });
const find = key => { const [, acct, ...rest] = key.split(':'), id = rest.pop(), cal = rest.join(':');return {acct, cal, e: cache[acct]?.events?.find(x => x.id === id && x.cal === cal)}; };

/* ---------- Screens ---------- */
let dlg, detail;
const css = `.ca-dialog{border:0;border-radius:16px;padding:0;width:min(640px,94vw);max-height:90vh;box-shadow:0 24px 60px rgba(0,0,0,.25);color:var(--ink,#17201f);background:var(--surface,#fff)}
.ca-dialog::backdrop{background:rgba(12,20,24,.35)}.ca-body{padding:18px 20px 22px;overflow:auto;max-height:90vh;font:14px/1.45 system-ui,-apple-system,sans-serif}
.ca-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}.ca-head h2{margin:0;font-size:19px}.ca-x{border:0;background:none;font-size:24px;cursor:pointer;color:inherit}
.ca-card{border:1px solid var(--border,#e3ded4);border-radius:12px;padding:12px 14px;margin-top:12px}.ca-card h3{margin:0 0 2px;font-size:15px;display:flex;align-items:center;gap:8px}
.ca-dot{width:10px;height:10px;border-radius:50%;display:inline-block}.ca-status{color:var(--muted,#5d6a69);font-size:13px;margin:2px 0 8px}.ca-status.warn{color:#b45309}
.ca-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:6px}.ca-row label{display:flex;align-items:center;gap:6px;font-size:13px}
.ca-btn{border:1px solid var(--border,#d6d3cc);background:var(--surface,#fff);border-radius:9px;padding:7px 12px;font:600 13px system-ui;cursor:pointer;color:inherit}.ca-btn.primary{background:#0d7a6e;border-color:#0d7a6e;color:#fff}.ca-btn.danger{color:#b42318}
.ca-cals{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:6px}.ca-input{flex:1;min-width:220px;padding:7px 9px;border:1px solid var(--border,#d6d3cc);border-radius:8px;font:13px system-ui}
.ca-dialog details{margin-top:8px;font-size:13px}.ca-dialog details summary{cursor:pointer;color:#0d7a6e;font-weight:600}.ca-dialog ol{margin:6px 0 0;padding-left:20px}.ca-dialog code{background:rgba(0,0,0,.05);padding:1px 4px;border-radius:4px;word-break:break-all}
.ca-form{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}.ca-form .wide{grid-column:1/-1}.ca-form label{display:flex;flex-direction:column;gap:3px;font-size:12px;font-weight:600}.ca-form input,.ca-form select{padding:7px 8px;border:1px solid var(--border,#d6d3cc);border-radius:8px;font:13px system-ui}
.calendar-mark.external{color:var(--mark)}.feed-card.external .feed-symbol{background:var(--mark);color:#fff}`;
const guideGoogle = `<details><summary>How to set this up (about 15 minutes, once)</summary><ol>
<li>Open <code>console.cloud.google.com</code> and sign in with your Google account. Create a project (e.g. “LiveIt”).</li>
<li>APIs &amp; Services → Library → search “Google Calendar API” → Enable.</li>
<li>APIs &amp; Services → OAuth consent screen: choose External, app name “LiveIt”, your email. Under Test users, add your Gmail address.</li>
<li>APIs &amp; Services → Credentials → Create credentials → OAuth client ID → Web application.</li>
<li>Authorised JavaScript origins: <code>${esc(ORIGIN)}</code>. Authorised redirect URIs: <code>${esc(ORIGIN)}/auth/google/</code></li>
<li>Copy the Client ID (ends in <code>.apps.googleusercontent.com</code>) and paste it here, then Connect.</li></ol>
<p>While the project stays in Google’s testing mode, Google asks you to reconnect about once an hour of use; it is one tap and usually no password.</p></details>`;
const guideWork = `<details><summary>If Microsoft says the app isn’t set up for work accounts</summary><ol>
<li>Sign in to <code>portal.azure.com</code> with the account you used for the KeepIt app registration.</li>
<li>Microsoft Entra ID → App registrations → open the KeepIt app (Application ID <code>c2afef6b-096d-4b89-80e0-09738f32132a</code>).</li>
<li>Authentication → Supported account types → choose “Accounts in any organizational directory and personal Microsoft accounts” → Save.</li>
<li>Still in Authentication, under Single-page application, Add URI: <code>${esc(ORIGIN)}/auth/work/</code> → Save.</li>
<li>Back here, Connect again with your work account.</li></ol>
<p>If it then says “Need admin approval”, your company blocks outside apps from work calendars; only your IT team can allow it.</p></details>`;
function cardHtml(acct) {
  const a = ACCOUNTS[acct], s = settings[acct], c = cache[acct], st = status[acct] || (s.on ? (c?.at ? `Updated ${new Date(c.at).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'})} · ${c.events?.length || 0} events` : 'Connecting…') : 'Not connected');
  const cals = (c?.calendars || []).map(k => `<label><input type="checkbox" data-ca-cal="${esc(acct)}" value="${esc(k.id)}" ${s.hidden.includes(k.id) ? '' : 'checked'}> ${esc(k.name)}${k.canEdit ? '' : ' <span class="ca-status">(view only)</span>'}</label>`).join('');
  return `<section class="ca-card" data-ca-acct="${acct}"><h3><span class="ca-dot" style="background:${a.color}"></span>${esc(a.long)}</h3>
    <p class="ca-status ${status[acct] ? 'warn' : ''}" role="status">${esc(st)}</p>
    ${acct === 'google' ? `<div class="ca-row"><input class="ca-input" data-ca-google-id placeholder="Google sign-in ID (….apps.googleusercontent.com)" value="${esc(settings.googleClientId)}" aria-label="Google sign-in ID"></div>` : ''}
    <div class="ca-row">${s.on ? `<button class="ca-btn" data-ca="refresh" data-acct="${acct}">Update now</button>${c?.needsSignIn ? `<button class="ca-btn primary" data-ca="connect" data-acct="${acct}">Reconnect</button>` : ''}<button class="ca-btn danger" data-ca="disconnect" data-acct="${acct}">Disconnect</button>` : `<button class="ca-btn primary" data-ca="connect" data-acct="${acct}">Connect</button>`}
      <label>Show in <select data-ca-ws="${acct}"><option value="personal" ${s.workspace === 'personal' ? 'selected' : ''}>Personal</option><option value="work" ${s.workspace === 'work' ? 'selected' : ''}>Work</option><option value="both" ${s.workspace === 'both' ? 'selected' : ''}>Both</option></select></label></div>
    ${cals ? `<div class="ca-cals" aria-label="Calendars to show">${cals}</div>` : ''}
    ${acct === 'google' ? guideGoogle : acct === 'work' ? guideWork : ''}</section>`;
}
function writable() { const out = [];for (const acct of Object.keys(ACCOUNTS)) if (settings[acct].on) for (const c of cache[acct]?.calendars || []) if (c.canEdit && !settings[acct].hidden.includes(c.id)) out.push({acct, cal: c.id, name: `${ACCOUNTS[acct].label} · ${c.name}`});return out; }
function formHtml(f = {}, targets = null) {
  const today = isoDay(new Date());
  return `<div class="ca-form">${targets ? `<label class="wide">Calendar<select data-f="target">${targets.map(t => `<option value="${esc(t.acct + '|' + t.cal)}">${esc(t.name)}</option>`).join('')}</select></label>` : ''}
    <label class="wide">Title<input data-f="title" value="${esc(f.title || '')}" placeholder="What is it?"></label>
    <label>Date<input type="date" data-f="day" value="${esc(f.day || today)}"></label><label>Ends<input type="date" data-f="endDay" value="${esc(f.endDay || f.day || today)}"></label>
    <label>Starts<input type="time" data-f="time" value="${esc(f.time || '09:00')}"></label><label>Ends at<input type="time" data-f="endTime" value="${esc(f.endTime || '10:00')}"></label>
    <label class="wide" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" data-f="allDay" ${f.allDay ? 'checked' : ''}> All day</label></div>`;
}
const formValue = root => { const v = k => root.querySelector(`[data-f="${k}"]`);return {target: v('target')?.value, title: v('title').value.trim() || 'Event', day: v('day').value, endDay: v('endDay').value || v('day').value, time: v('time').value, endTime: v('endTime').value, allDay: v('allDay').checked}; };
function paint() {
  if (!dlg?.open) return;
  const targets = writable();
  // Keep anything typed in the Add event form when a background update redraws the screen.
  const typed = {};dlg.querySelectorAll('.ca-body > section [data-f]').forEach(el => { typed[el.dataset.f] = el.value; });
  const focus = document.activeElement?.dataset?.f;
  dlg.querySelector('.ca-body').innerHTML = `<div class="ca-head"><h2>Calendars</h2><button class="ca-x" data-ca="close" aria-label="Close">×</button></div>
    <p class="ca-status">Your other calendars appear in LiveIt in their own colour and update while LiveIt is open (when you open it and every few minutes). LiveIt never changes them unless you edit, add or delete an event yourself.</p>
    ${Object.keys(ACCOUNTS).map(cardHtml).join('')}
    <section class="ca-card"><h3>Add an event to one of these calendars</h3>${targets.length ? formHtml({}, targets) + '<div class="ca-row"><button class="ca-btn primary" data-ca="create">Add event</button></div>' : '<p class="ca-status">Connect a calendar above first.</p>'}</section>
    <section class="ca-card"><h3>iCloud and other calendars: calendar files</h3>
      <p class="ca-status">Apple doesn’t let web apps reach iCloud calendars live. Export a calendar file (.ics) from Apple Calendar or any calendar app and import it here as LiveIt events, or send LiveIt events to any calendar app.</p>
      <div class="ca-row"><label>Import into <select data-ca-import-ws><option value="personal">Personal</option><option value="work">Work</option></select></label><label class="ca-btn">Choose calendar file…<input type="file" accept=".ics,text/calendar" data-ca-import hidden></label></div>
      <div class="ca-row"><button class="ca-btn" data-ca="export" data-ws="personal">Export Personal events (.ics)</button><button class="ca-btn" data-ca="export" data-ws="work">Export Work events (.ics)</button></div></section>`;
  for (const [k, v] of Object.entries(typed)) { const el = dlg.querySelector(`.ca-body > section [data-f="${k}"]`);if (el && [...(el.options || [{value: v}])].some(o => o.value === v)) el.value = v; }
  if (focus) dlg.querySelector(`.ca-body > section [data-f="${focus}"]`)?.focus();
}
function openAccounts() {
  if (!dlg) {
    const st = document.createElement('style');st.textContent = css;document.head.append(st);
    dlg = document.createElement('dialog');dlg.className = 'ca-dialog';dlg.id = 'calendarAccounts';dlg.setAttribute('aria-label', 'Calendars');dlg.innerHTML = '<div class="ca-body"></div>';document.body.append(dlg);
    dlg.addEventListener('click', onClick);dlg.addEventListener('change', onChange);
  }
  dlg.showModal();paint();refresh();
}
async function onClick(ev) {
  const b = ev.target.closest('[data-ca]');if (!b) return;
  const what = b.dataset.ca, acct = b.dataset.acct;
  try {
    if (what === 'close') return dlg.close();
    if (what === 'connect') return await connect(acct);
    if (what === 'disconnect') { if (confirm(`Stop showing your ${ACCOUNTS[acct].long} calendars in LiveIt? Nothing is deleted from them.`)) await disconnect(acct);return; }
    if (what === 'refresh') { status[acct] = 'Updating…';paint();return await refresh(acct); }
    if (what === 'create') { const f = formValue(dlg), [a, ...c] = f.target.split('|');b.disabled = true;await save(a, c.join('|'), null, f);notice(`Added to ${ACCOUNTS[a].label}.`);return; }
    if (what === 'export') {
      const events = (window.LiveItCalendarEvents?.(b.dataset.ws) || []), text = writeIcs(events, {name: `LiveIt ${b.dataset.ws === 'work' ? 'Work' : 'Personal'}`});
      const a = document.createElement('a');a.href = URL.createObjectURL(new Blob([text], {type: 'text/calendar'}));a.download = `LiveIt ${b.dataset.ws} events.ics`;a.click();setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      notice(`${events.length} events exported. Open the file to add them to your calendar app.`);return;
    }
  } catch (e) { notice(e.message);b.disabled = false;paint(); }
}
async function onChange(ev) {
  const t = ev.target;
  if (t.matches('[data-ca-google-id]')) { settings.googleClientId = t.value.trim();saveSettings();return; }
  if (t.matches('[data-ca-ws]')) { settings[t.dataset.caWs].workspace = t.value;saveSettings();changed();return; }
  if (t.matches('[data-ca-cal]')) { const s = settings[t.dataset.caCal];s.hidden = t.checked ? s.hidden.filter(x => x !== t.value) : [...new Set([...s.hidden, t.value])];saveSettings();changed();refresh(t.dataset.caCal);return; }
  if (t.matches('[data-ca-import]') && t.files[0]) {
    try {
      const {events, skipped, notes} = readIcs(await t.files[0].text()), ws = dlg.querySelector('[data-ca-import-ws]').value;
      if (!events.length) { notice('No events found in that file.');return; }
      const n = await window.LiveItCalendarImport(events, ws);
      notice(`Imported ${n} event${n === 1 ? '' : 's'} into ${ws === 'work' ? 'Work' : 'Personal'}.${skipped ? ` ${skipped} cancelled skipped.` : ''}${notes.length ? ' ' + notes.join(' ') : ''}`);
    } catch (e) { notice('Could not import: ' + e.message); } finally { t.value = ''; }
  }
}
function notice(text) { window.LiveItNotify ? window.LiveItNotify(text) : alert(text);const s = dlg?.querySelector('.ca-body > .ca-status');if (s && dlg.open) s.textContent = text; }

function openDetail(key) {
  if (key.startsWith('fundit:')) { window.open('/partners/connected/?connected-app=fundit#bills', '_blank', 'noopener'); return; }
  const {acct, cal, e} = find(key);if (!e) return;
  if (!detail) { detail = document.createElement('dialog');detail.className = 'ca-dialog';detail.id = 'externalEvent';detail.innerHTML = '<div class="ca-body"></div>';document.body.append(detail);
    detail.addEventListener('click', async ev => {
      const b = ev.target.closest('[data-ca]');if (!b) return;const {acct: a, cal: c, e: x} = find(detail.dataset.key);
      try {
        if (b.dataset.ca === 'close') return detail.close();
        if (b.dataset.ca === 'edit') { detail.querySelector('.ca-edit').hidden = false;b.hidden = true;return; }
        if (b.dataset.ca === 'save') { b.disabled = true;await save(a, c, x.id, formValue(detail));detail.close();notice('Saved in ' + ACCOUNTS[a].label + '.');return; }
        if (b.dataset.ca === 'delete') { if (!confirm(`Delete “${x.title}” from your ${ACCOUNTS[a].label} calendar? This removes it there too.`)) return;b.disabled = true;await remove(a, c, x.id);detail.close();notice('Deleted from ' + ACCOUNTS[a].label + '.'); }
      } catch (err) { notice(err.message);b.disabled = false; }
    }); }
  detail.dataset.key = key;
  const span = e.allDay ? (e.endDay !== e.startDay ? `${e.startDay} – ${e.endDay} · All day` : `${e.startDay} · All day`) : `${e.startDay} ${e.time}${e.endTime ? ' – ' + (e.endDay !== e.startDay ? e.endDay + ' ' : '') + e.endTime : ''}`;
  detail.querySelector('.ca-body').innerHTML = `<div class="ca-head"><h2>${esc(e.title)}</h2><button class="ca-x" data-ca="close" aria-label="Close">×</button></div>
    <p class="ca-status"><span class="ca-dot" style="background:${ACCOUNTS[acct].color}"></span> ${esc(ACCOUNTS[acct].label)} · ${esc(calName(acct, cal))}</p><p>${esc(span)}${e.location ? '<br>' + esc(e.location) : ''}</p>
    <div class="ca-row">${e.link ? `<a class="ca-btn" href="${esc(e.link)}" target="_blank" rel="noopener">Open in ${esc(ACCOUNTS[acct].label)}</a>` : ''}${e.canEdit ? '<button class="ca-btn" data-ca="edit">Edit</button><button class="ca-btn danger" data-ca="delete">Delete…</button>' : '<span class="ca-status">View only</span>'}</div>
    <div class="ca-edit" hidden>${formHtml({title: e.title, day: e.startDay, endDay: e.endDay, time: e.time, endTime: e.endTime, allDay: e.allDay})}<div class="ca-row"><button class="ca-btn primary" data-ca="save">Save in ${esc(ACCOUNTS[acct].label)}</button></div></div>`;
  detail.showModal();
}

/* ---------- Keeping up to date ---------- */
window.LiveItCalendarAccounts = Object.freeze({listForDay, openAccounts, openDetail, refresh, accounts: () => Object.keys(ACCOUNTS).filter(a => settings[a].on)});
let timer = null;
const tick = () => { clearInterval(timer);if (document.visibilityState === 'visible') { refresh();timer = setInterval(refresh, 5 * 60 * 1000); } };
document.addEventListener('visibilitychange', tick);
// Back from a sign-in page: open the Calendars screen so the person sees the result.
let returned = '';try { returned = sessionStorage.getItem('liveit-calendar-return') || '';sessionStorage.removeItem('liveit-calendar-return'); } catch {}
const g = read('liveit.google.result.v1', null);if (g) { localStorage.removeItem('liveit.google.result.v1');if (g.error) status.google = g.error === 'access_denied' ? 'Google sign-in was cancelled.' : 'Google sign-in did not finish: ' + g.error; }
changed();tick();
if (returned) setTimeout(() => openAccounts(), 600);
