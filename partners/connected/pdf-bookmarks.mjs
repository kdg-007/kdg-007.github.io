// PDF bookmarks, kept on this device and synced through the KeepIt folder on OneDrive.
//
// - Each bookmark is {id, itemId, page, label, createdAt, updatedAt, deleted}. A removed bookmark stays as
//   a "deleted" record so the removal reaches the other devices too.
// - Every device writes only its own files ("Bookmarks/<device>--<time>.json", never overwritten), each
//   holding that device's whole set. Reading takes the newest file of every device and merges by id:
//   the most recent change wins. Two devices can never overwrite each other's bookmarks.
// - Without a OneDrive folder (or offline) bookmarks stay on this device and sync later.
const SCHEMA = 'keepit-pdf-bookmarks-v1', FOLDER = 'Bookmarks';
const fileName = /^([0-9a-f-]{36})--(\d{15})\.json$/;
const encoder = new TextEncoder();

async function hashText(text) {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return Array.from(new Uint8Array(bytes), v => v.toString(16).padStart(2, '0')).join('');
}
const isoOk = v => typeof v === 'string' && v.length <= 40 && Number.isFinite(Date.parse(v));
export function validBookmark(b) {
  return !!b && typeof b === 'object' && typeof b.id === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(b.id) &&
    typeof b.itemId === 'string' && b.itemId.length > 0 && b.itemId.length <= 200 &&
    Number.isSafeInteger(b.page) && b.page >= 1 && b.page <= 1e6 &&
    typeof b.label === 'string' && b.label.length <= 200 && isoOk(b.createdAt) && isoOk(b.updatedAt) &&
    (b.deleted === undefined || typeof b.deleted === 'boolean');
}
const clean = b => ({id: b.id, itemId: b.itemId, page: b.page, label: b.label, createdAt: b.createdAt, updatedAt: b.updatedAt, ...(b.deleted ? {deleted: true} : {})});
// The most recent change wins; on an exact tie a removal wins, then the larger id (the same answer on every device).
const newer = (a, b) => !a ? b : !b ? a : a.updatedAt !== b.updatedAt ? (a.updatedAt > b.updatedAt ? a : b) : !!a.deleted !== !!b.deleted ? (a.deleted ? a : b) : (JSON.stringify(a) >= JSON.stringify(b) ? a : b);
export function mergeBookmarks(...sets) {
  const out = new Map();
  for (const set of sets) for (const b of set || []) if (validBookmark(b)) out.set(b.id, newer(out.get(b.id), clean(b)));
  return [...out.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export function createPdfBookmarks({storage = globalThis.localStorage, getLibrary = () => null, now = () => new Date(), delay = 1500} = {}) {
  const read = (key, fallback) => { try { const v = JSON.parse(storage.getItem(key)); return v ?? fallback; } catch { return fallback; } };
  const write = (key, value) => { try { storage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
  let device = read('keepit-device-id', null);
  if (typeof device !== 'string' || !/^[0-9a-f-]{36}$/.test(device)) { device = crypto.randomUUID(); write('keepit-device-id', device); }
  const listeners = new Set(); let timer = 0, running = null, status = {state: 'device', message: 'Kept on this device.'};
  const scopeOf = async library => library?.isCloud ? 'od:' + (await hashText(JSON.stringify([library.fs.homeId, library.fs.driveId, library.root.item.id]))).slice(0, 32) : 'device';
  let scope = 'device', all = [];
  const key = () => 'keepit-pdf-bookmarks-v1:' + scope, pushedKey = () => 'keepit-pdf-bookmarks-pushed-v1:' + scope;
  const load = () => { all = mergeBookmarks(read(key(), [])); };
  const save = () => write(key(), all);
  const notify = () => { for (const f of listeners) try { f(); } catch {} };
  const setStatus = (state, message) => { status = {state, message}; notify(); };
  load();

  async function bind() {
    const library = getLibrary(), next = await scopeOf(library);
    if (next !== scope) { scope = next; load(); notify(); }
    return library;
  }
  async function remoteSets(fs, folder) {
    const entries = (await fs.children(folder.id)).filter(i => i.file && fileName.test(i.name));
    const latest = new Map();
    for (const e of entries) { const [, dev, stamp] = fileName.exec(e.name); if (!latest.has(dev) || latest.get(dev).stamp < stamp) latest.set(dev, {stamp, item: e}); }
    const sets = [];
    for (const {item} of latest.values()) {
      try {
        const data = JSON.parse(await (await fs.read(item, {cache: false})).text());
        if (data?.schema === SCHEMA && Array.isArray(data.bookmarks)) sets.push(data.bookmarks.filter(validBookmark));
      } catch {}
    }
    return sets;
  }
  async function syncNow() {
    const library = await bind();
    if (!library?.isCloud || library.readOnly || !library.fs || !library.root?.item?.id) { setStatus('device', 'Kept on this device.'); return; }
    const fs = library.fs, folder = await fs.folder(library.root.item.id, FOLDER);
    if (getLibrary() !== library) return;
    // Read the folder first, then merge into the bookmarks as they are now: a change made while the
    // folder was being read must not be lost.
    const remote = await remoteSets(fs, folder);
    all = mergeBookmarks(all, ...remote);
    save();
    const signature = await hashText(JSON.stringify(all));
    if (read(pushedKey(), '') !== signature) {
      const stamp = String(now().getTime()).padStart(15, '0'), name = `${device}--${stamp}.json`;
      fs.allow?.(folder.id);
      await fs.create(folder.id, name, new Blob([JSON.stringify({schema: SCHEMA, device, savedAt: now().toISOString(), bookmarks: all})], {type: 'application/json'}));
      write(pushedKey(), signature);
    }
    // Changed again while this sync ran: the next sync (already scheduled) will carry it.
    if (await hashText(JSON.stringify(all)) !== read(pushedKey(), '')) { setStatus('saving', 'Saving to your KeepIt folder…'); return; }
    notify(); setStatus('synced', 'Synced with your KeepIt folder.');
  }
  function sync() {
    if (running) return running.then(() => sync());
    running = syncNow().catch(error => { setStatus('pending', 'Saved on this device; will sync when OneDrive is reachable. ' + (error?.message || '')); }).finally(() => { running = null; });
    return running;
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(sync, delay); };
  // A change is 'saving' until it has reached the KeepIt folder, so "synced" never describes an older state.
  function change(b) { b.updatedAt = now().toISOString(); all = mergeBookmarks(all, [b]); save(); if (status.state === 'synced') status = {state: 'saving', message: 'Saving to your KeepIt folder…'}; notify(); later(); return b; }

  return Object.freeze({
    device,
    status: () => status,
    onChange(f) { listeners.add(f); return () => listeners.delete(f); },
    async ready() { await bind(); },
    list(itemId) { return all.filter(b => !b.deleted && b.itemId === itemId).sort((a, b) => a.page - b.page || a.createdAt.localeCompare(b.createdAt)); },
    at(itemId, page) { return this.list(itemId).find(b => b.page === page) || null; },
    add(itemId, page, label = '') {
      const t = now().toISOString();
      return change({id: crypto.randomUUID(), itemId: String(itemId), page: Math.max(1, Math.round(page)), label: String(label).trim().slice(0, 200), createdAt: t, updatedAt: t});
    },
    rename(id, label) { const b = all.find(x => x.id === id && !x.deleted); return b ? change({...b, label: String(label).trim().slice(0, 200)}) : null; },
    remove(id) { const b = all.find(x => x.id === id && !x.deleted); return b ? change({...b, deleted: true}) : null; },
    sync,
    _all: () => all
  });
}
