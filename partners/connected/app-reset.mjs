// Reset an app (ThinkIt, TravelIt, FundIt, LiveIt) on this device, never KeepIt itself.
//
// Each app keeps its own data in this browser under its own names. Resetting removes exactly those
// (its local storage entries, its databases, KeepIt's device copies of its files and its sync binding) and
// leaves everything else alone: KeepIt's library, sign-in, bookmarks, Journals, and the other apps.
// Work saved in the KeepIt folder on OneDrive is not touched by a device reset.
export const RESETTABLE = Object.freeze({
  thinkit: {name: 'ThinkIt', keys: [/^ThinkIt_/, /^thinkit[._-]/i, /^DiagramIt_/, /^diagramit[._-]/i], databases: [/^ThinkIt_/, /^DiagramIt/], known: ['ThinkIt_v094', 'ThinkIt_Mind_Offline_Notes_v1']},
  travelit: {name: 'TravelIt', keys: [/^travelit[._-]/i, /^TravelIt/, /^app_appearance_v2$/], databases: [/^travelit[._-]/i], known: ['travelit-foundation', 'travelit-outbox', 'travelit-thumbs', 'travelit-foundation-shell-v0.29.0']},
  fundit: {name: 'FundIt', keys: [/^fundit[._-]/i], databases: [/^fundit[._-]/i], known: ['fundit-v1']},
  liveit: {name: 'LiveIt', keys: [/^liveit[._-]/i, /^LiveIt_/], databases: [/^liveit[._-]/i, /^LiveIt_/], known: ['liveit_w2_local_v1', 'liveit-keepit-intents-qa-v1']}
});

// The browser storage entries that belong to one app (KeepIt's own entries are never among them,
// apart from that app's sync binding and offline-map markers kept by KeepIt for it).
export function appKeys(app, keys) {
  const spec = RESETTABLE[app]; if (!spec) throw Error('KeepIt itself cannot be reset here.');
  const shell = [`keepit-app-file-binding-v1:${app}`, `keepit-app-file-binding-v1:${app}:scope`];
  return keys.filter(k => shell.includes(k) || k.startsWith(`keepit-app-file-binding-v1:${app}:`) ||
    (app === 'travelit' && (k === 'keepit-map-backup-pending' || k.startsWith('keepit-maps-installed:'))) ||
    (!k.startsWith('keepit') && spec.keys.some(p => p.test(k))));
}
export function appDatabases(app, names) {
  const spec = RESETTABLE[app]; if (!spec) throw Error('KeepIt itself cannot be reset here.');
  return [...new Set([...spec.known, ...names.filter(n => !/^keepit/i.test(n) && spec.databases.some(p => p.test(n)))])];
}

const storageKeys = s => { const out = []; try { for (let i = 0; i < s.length; i++) out.push(s.key(i)); } catch {} return out.filter(Boolean); };
function deleteDatabase(idb, name, wait = 4000) {
  return new Promise(resolve => {
    let done = false; const finish = state => { if (!done) { done = true; resolve({name, state}); } };
    try {
      const req = idb.deleteDatabase(name);
      req.onsuccess = () => finish('deleted'); req.onerror = () => finish('failed');
      req.onblocked = () => setTimeout(() => finish('blocked'), wait);
    } catch { finish('failed'); }
    setTimeout(() => finish('timeout'), wait * 2);
  });
}

// Remove one app's data from this browser. The app's page must be closed first (its databases stay open otherwise).
export async function resetAppOnDevice(app, {local = globalThis.localStorage, session = globalThis.sessionStorage, idb = globalThis.indexedDB, deviceCopies = async () => 0} = {}) {
  const removedKeys = [];
  for (const s of [local, session]) { if (!s) continue; for (const k of appKeys(app, storageKeys(s))) { try { s.removeItem(k); removedKeys.push(k); } catch {} } }
  let names = [];
  try { names = (await idb?.databases?.() || []).map(d => d.name).filter(Boolean); } catch {}
  const databases = idb ? await Promise.all(appDatabases(app, names).map(n => deleteDatabase(idb, n))) : [];
  const copies = await deviceCopies(app).catch(() => 0);
  return {removedKeys, databases, copies, incomplete: databases.filter(d => d.state !== 'deleted').map(d => d.name)};
}
