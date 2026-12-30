// PDF bookmarks sync between devices through the KeepIt folder: each device writes only its own files,
// the newest change wins, removals reach other devices, nothing is ever overwritten. Synthetic data only.
import assert from 'node:assert/strict';
import {createPdfBookmarks, mergeBookmarks} from './pdf-bookmarks.mjs';

// A small stand-in for KeepIt's OneDrive folder access: create never overwrites (like conflictBehavior=fail).
function fakeDrive() {
  const folders = new Map([['root', new Map()]]), ids = new Map(); let n = 0;
  const fs = {
    homeId: 'h', driveId: 'd', writes: 0,
    async folder(parent, name) { const kids = folders.get(parent); let it = kids.get(name); if (!it) { it = {id: 'f' + (++n), name, folder: {}}; kids.set(name, it); folders.set(it.id, new Map()); } return it; },
    async children(id) { return [...folders.get(id).values()]; },
    async create(id, name, blob) { const kids = folders.get(id); if (kids.has(name)) throw Error('exists'); const it = {id: 'x' + (++n), name, file: {}}; ids.set(it.id, await blob.text()); kids.set(name, it); fs.writes++; },
    async read(item) { return new Blob([ids.get(item.id)]); },
    allow() {}
  };
  return {library: {isCloud: true, fs, root: {item: {id: 'root'}}}, fs, files: () => [...folders.values()].flatMap(m => [...m.values()]).filter(i => i.file)};
}
function memoryStorage() { const m = new Map(); return {getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v))}; }
let clock = Date.UTC(2026, 11, 30, 2, 0, 0);
const now = () => new Date(clock += 1000);

const drive = fakeDrive();
const ipad = createPdfBookmarks({storage: memoryStorage(), getLibrary: () => drive.library, now, delay: 0});
const iphone = createPdfBookmarks({storage: memoryStorage(), getLibrary: () => drive.library, now, delay: 0});
await ipad.ready(); await iphone.ready();

// Add on the iPad, sync: the iPhone sees it.
const a = ipad.add('pdf-1', 25, 'Villa Savoye'); ipad.add('pdf-1', 3); ipad.add('pdf-2', 7, 'Other book');
await ipad.sync(); await iphone.sync();
assert.deepEqual(iphone.list('pdf-1').map(b => [b.page, b.label]), [[3, ''], [25, 'Villa Savoye']], 'bookmarks reach the other device, in page order');
assert.equal(iphone.list('pdf-2').length, 1);

// Both devices change things at the same time: nothing is lost, the newest change of each bookmark wins.
iphone.rename(a.id, 'Le Corbusier, five points');
const b = ipad.add('pdf-1', 40, 'Mies');
await Promise.all([ipad.sync(), iphone.sync()]); await ipad.sync(); await iphone.sync();
for (const dev of [ipad, iphone]) assert.deepEqual(dev.list('pdf-1').map(x => [x.page, x.label]), [[3, ''], [25, 'Le Corbusier, five points'], [40, 'Mies']]);

// Status: a change made after a sync is not reported as synced until it reaches the folder.
assert.equal(ipad.status().state, 'synced');
const c = ipad.add('pdf-3', 5); assert.equal(ipad.status().state, 'saving', 'a new change is still saving');
await ipad.sync(); assert.equal(ipad.status().state, 'synced'); ipad.remove(c.id); await ipad.sync();
// A removal on one device reaches the other and does not come back.
iphone.remove(b.id); await iphone.sync(); await ipad.sync();
assert.deepEqual(ipad.list('pdf-1').map(x => x.page), [3, 25], 'removed on the iPhone, gone on the iPad');
await ipad.sync(); await iphone.sync();
assert.deepEqual(iphone.list('pdf-1').map(x => x.page), [3, 25], 'and it stays removed');

// Each device writes only its own files and never overwrites: one file per device per change.
const names = drive.files().map(f => f.name);
assert.ok(names.every(n => /^[0-9a-f-]{36}--\d{15}\.json$/.test(n)));
assert.equal(new Set(names.map(n => n.slice(0, 36))).size, 2, 'two devices, two sets of files');
// Syncing without changes writes nothing.
const before = drive.fs.writes; await ipad.sync(); await iphone.sync(); assert.equal(drive.fs.writes, before, 'no changes, no new files');

// A change made while a sync is reading the folder is kept (the sync must not put back an older copy).
{
 const slow = fakeDrive(), children = slow.fs.children.bind(slow.fs); let release;
 const device = createPdfBookmarks({storage: memoryStorage(), getLibrary: () => slow.library, now, delay: 0});
 await device.ready(); const m = device.add('pdf-5', 9); await device.sync();
 slow.fs.children = id => new Promise(ok => { release = () => ok(children(id)); });
 const running = device.sync();
 await new Promise(r => setTimeout(r, 10)); device.rename(m.id, 'Renamed during sync'); release();
 await running; slow.fs.children = children; await device.sync();
 assert.equal(device.list('pdf-5')[0].label, 'Renamed during sync', 'the change made during a sync is kept');
}
// Offline: changes stay on the device and sync later.
const offline = fakeDrive(), failing = {...offline.library, fs: {...offline.fs, folder: async () => { throw Error('Network is offline'); }}};
let lib = failing; const tablet = createPdfBookmarks({storage: memoryStorage(), getLibrary: () => lib, now, delay: 0});
await tablet.ready(); tablet.add('pdf-9', 12, 'Offline note'); await tablet.sync();
assert.equal(tablet.status().state, 'pending'); assert.equal(tablet.list('pdf-9').length, 1, 'kept on the device');
lib = offline.library; await tablet.sync(); assert.equal(tablet.status().state, 'synced'); assert.equal(offline.files().length, 1, 'synced once reachable');

// Bad or foreign files are ignored, never crash the merge.
assert.deepEqual(mergeBookmarks([{id: 'x'}, null, {id: 'abcdefgh', itemId: 'i', page: 0, label: '', createdAt: 'x', updatedAt: 'x'}]), []);
// Without a OneDrive folder bookmarks are kept on this device.
const local = createPdfBookmarks({storage: memoryStorage(), getLibrary: () => ({isCloud: false}), now, delay: 0});
local.add('p', 2); await local.sync(); assert.equal(local.status().state, 'device'); assert.equal(local.list('p').length, 1);
console.log('KEEPIT_PDF_BOOKMARKS_SYNC_PASS');
