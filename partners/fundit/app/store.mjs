// FundIt storage on this device (IndexedDB). The device copy is what you work on, online or offline.
// KeepIt (OneDrive) gets the same workspace through the suite's app-files sync, with versions kept.
// Every change is written as a whole new revision; the last 30 revisions stay on the device for recovery.
import {createWorkspace, validateWorkspace} from './engine.mjs?v=11';

const DB = 'fundit-v1', STORES = ['state', 'history'];
const request = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
let dbp;
function db() {
  if (!dbp) {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => { for (const s of STORES) if (!open.result.objectStoreNames.contains(s)) open.result.createObjectStore(s); };
    dbp = request(open).catch(e => { dbp = null; throw e; });
  }
  return dbp;
}
async function tx(mode, work) {
  const d = await db(), t = d.transaction(STORES, mode), done = new Promise((ok, no) => { t.oncomplete = ok; t.onabort = t.onerror = () => no(t.error || Error('Could not save on this device.')); });
  const value = await work(Object.fromEntries(STORES.map(s => [s, t.objectStore(s)])));
  await done; return value;
}

export function createStore({onChange = () => {}} = {}) {
  let state = null, queue = Promise.resolve();
  const store = {
    get state() { return state; },
    async load() {
      const saved = await tx('readonly', s => request(s.state.get('workspace')));
      state = saved ? validateWorkspace(JSON.parse(saved)) : null;
      return state;
    },
    async start(options) { state = createWorkspace(options); await write(state, 'start'); onChange(state, {reason: 'start'}); return state; },
    // Apply a change to a copy; only a valid, fully written copy replaces the current workspace.
    change(work, reason = 'edit') {
      const run = queue.then(async () => {
        const draft = structuredClone(state), result = work(draft);
        validateWorkspace(draft); draft.revision = (state.revision || 0) + 1; draft.updatedAt = new Date().toISOString();
        await write(draft, reason); state = draft; onChange(state, {reason}); return result;
      });
      queue = run.catch(() => {});
      return run;
    },
    async replace(next, reason = 'open') {
      validateWorkspace(next);
      await queue; await write(next, reason); state = next; onChange(state, {reason}); return state;
    },
    history: () => tx('readonly', s => request(s.history.getAll())).then(rows => rows.sort((a, b) => b.at.localeCompare(a.at))),
    async clear() { await tx('readwrite', async s => { await request(s.state.clear()); await request(s.history.clear()); }); state = null; onChange(null, {reason: 'clear'}); }
  };
  async function write(ws, reason) {
    const text = JSON.stringify(ws);
    await tx('readwrite', async s => {
      await request(s.state.put(text, 'workspace'));
      const at = new Date().toISOString();
      await request(s.history.put({at, revision: ws.revision, reason, text}, at + ':' + ws.revision));
      const keys = await request(s.history.getAllKeys());
      for (const k of keys.sort().slice(0, Math.max(0, keys.length - 30))) await request(s.history.delete(k));
    });
  }
  return store;
}
