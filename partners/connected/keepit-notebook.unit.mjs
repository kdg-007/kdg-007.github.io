// KI-077 notebook page format: the ink travels inside the PNG and comes back exactly; damaged or foreign data is
// refused; styles are kept within safe bounds. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const path = JSON.parse(readFileSync('ops/ui/LIVE_STABILITY_MODULES.json')).paths.notebook;
const nb = await import('../../' + path);
// The smallest valid PNG (1×1), as a stand-in for a rendered page.
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

test('a page and its ink survive a PNG round trip', async () => {
  const page = nb.newPage(nb.defaultStyle('cornell'), '2026-12-15');
  page.strokes.push({tool: 'pen', color: '#1b2a38', opacity: 1, points: [10, 20, .5, 12.345, 20.5, .55, 15, 21, .6]});
  const blob = await nb.packNotebookPage(new Blob([PNG], {type: 'image/png'}), page);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.deepEqual([...bytes.slice(-8, -4)], [...new TextEncoder().encode('IEND')], 'still ends with IEND');
  const back = await nb.readNotebookPage(blob);
  assert.deepEqual(back.mm, [148, 210]); assert.equal(back.style.template, 'cornell'); assert.equal(back.date, '2026-12-15');
  assert.deepEqual(back.strokes[0].points, [10, 20, .5, 12.35, 20.5, .55, 15, 21, .6], 'points kept to 0.01 mm');
});
test('damaged or foreign pages are refused', async () => {
  assert.equal(await nb.readNotebookPage(new Blob([PNG])), null, 'a plain PNG is not a notebook page');
  const page = nb.newPage();
  const blob = await nb.packNotebookPage(new Blob([PNG]), page);
  const bytes = new Uint8Array(await blob.arrayBuffer()); bytes[PNG.length - 12 + 12] ^= 1; // flip a byte inside the chunk
  assert.equal(await nb.readNotebookPage(new Blob([bytes])), null, 'checksum failure');
  assert.equal(nb.validPage({...nb.pageRecord(page), strokes: [{tool: 'spray', color: '#000000', opacity: 1, points: [1, 2, 3]}]}), false);
  assert.equal(nb.validPage({...nb.pageRecord(page), mm: [1, 1]}), false);
  assert.equal(nb.validPage({...nb.pageRecord(page), strokes: [{tool: 'fountain', color: '#000000', opacity: 1, points: [1, 2, .3, 2, 3, .9]}]}), true, 'fountain-pen strokes are kept');
  const pencil = {tool: 'pencil', color: '#222222', opacity: .9, stride: 4, grain: .6, points: [1, 2, .5, .8, 2, 3, .6, .7]};
  assert.equal(nb.validPage({...nb.pageRecord({...page, strokes: [pencil, {tool: 'erase', color: '#000000', opacity: 1, points: [1, 1, 3]}, {tool: 'blend', color: '#000000', opacity: 1, strength: .5, points: [1, 1, 4]}]})}), true, 'pencil, eraser and blender strokes are kept');
  assert.deepEqual(nb.pageRecord({...page, strokes: [pencil]}).strokes[0], {...pencil}, 'pencil keeps its opacity per point and its grain');
  assert.equal(nb.validPage({...nb.pageRecord(page), strokes: [{...pencil, points: [1, 2, .5]}]}), false, 'stride 4 needs four numbers a point');
});
test('styles are cleaned and A5 ruled is the starting style', () => {
  assert.deepEqual(nb.newPage().mm, [148, 210]); assert.equal(nb.newPage().style.template, 'ruled');
  const s = nb.cleanStyle({template: 'nope', size: 'A0', spacing: 999, margin: -5, columns: 9, line: 'red', name: '  My page  '});
  assert.equal(s.template, 'ruled'); assert.equal(s.size, 'A5'); assert.equal(s.spacing, 20); assert.equal(s.margin, 0); assert.equal(s.columns, 3); assert.equal(s.line, '#a9bdc8'); assert.equal(s.name, 'My page');
});
test('only a note made of notebook pages is a notebook', () => {
  const fig = alt => ({type: 'figure', attrs: {assetId: crypto.randomUUID(), alt, width: 100, align: 'center'}});
  assert.equal(nb.isNotebook({type: 'doc', content: [fig(nb.PAGE_ALT), fig(nb.PAGE_ALT)]}), true);
  assert.equal(nb.isNotebook({type: 'doc', content: [fig(nb.PAGE_ALT), {type: 'paragraph'}]}), false);
  assert.equal(nb.isNotebook({type: 'doc', content: [fig('KeepIt drawing.png')]}), false);
  assert.equal(nb.isNotebook({type: 'doc', content: []}), false);
});
