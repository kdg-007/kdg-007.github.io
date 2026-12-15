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

test('a sketch made before the Journal converts with its layers, tools and paper', async () => {
  // A 300 dpi sketch on an A5 page (11.81 px per mm).
  const k = 300 / 25.4, px = mm => mm * k;
  const old = {version: 1, mm: [148, 210], size: 'A5', guide: 'Grid', guideSpacing: 'Wide', guidePrint: true, dpi: 300,
    layers: [{id: 0, name: 'Base', visible: true, opacity: 1, blend: 'source-over'}, {id: 3, name: 'Shading', visible: false, opacity: .5, blend: 'multiply', raster: 'data:image/png;base64,AAAA'}],
    strokes: [
      {id: 1, layer: 0, opacity: 1, tool: 'Pen', color: '#112233', soft: 1, points: [{x: px(10), y: px(20), width: px(.4)}, {x: px(30), y: px(20), width: px(.5)}]},
      {id: 2, layer: 3, opacity: .7, tool: 'Pencil', color: '#445566', soft: 1, points: [{x: px(5), y: px(5), width: px(.5)}]},
      {id: 3, layer: 3, tool: 'Highlighter', color: '#ffee00', soft: 1, points: [{x: px(1), y: px(1), width: px(5)}]},
      {id: 4, layer: 0, opacity: 1, tool: 'Eraser', color: '#ffffff', soft: 1, points: [{x: px(12), y: px(20), width: px(2)}]},
      {id: 5, layer: 0, opacity: 1, tool: 'Straight line', color: '#000000', soft: 1, points: []}]};
  const page = nb.fromSketch(old);
  assert.deepEqual(page.mm, [148, 210]);
  assert.equal(page.style.template, 'grid'); assert.equal(page.style.spacing, 7); assert.equal(page.style.landscape, false);
  assert.deepEqual(page.layers.map(l => [l.id, l.name, l.visible, l.opacity, l.blend]), [[0, 'Base', true, 1, 'normal'], [3, 'Shading', false, .5, 'multiply']]);
  assert.deepEqual(page.images.map(i => [i.layer, i.w, i.h]), [[3, 148, 210]], 'a painted layer keeps its pixels as a page-sized picture');
  assert.deepEqual(page.strokes.map(s => s.tool), ['pen', 'pencil', 'highlighter', 'erase'], 'an empty stroke is dropped');
  assert.deepEqual(page.strokes[0].points, [10, 20, .4, 30, 20, .5], 'pixels become millimetres');
  assert.equal(page.strokes[1].stride, 4); assert.deepEqual(page.strokes[1].points, [5, 5, .5, 1]); assert.equal(page.strokes[1].layer, 3);
  assert.equal(page.strokes[2].opacity, .22, 'old default highlighter strength');
  // The converted page is a valid Journal page and survives being saved.
  const back = await nb.readNotebookPage(new Blob([await nb.packNotebookPage(new Blob([PNG], {type: 'image/png'}), page)]));
  assert.ok(back, 'the converted page saves and reads back');
  assert.equal(back.strokes.length, 4); assert.equal(back.layers.length, 2);
});

test('an old drawing on a photo, with no saved resolution, converts at its real size and keeps the photo out of the eraser', () => {
  // No dpi: the sketchbook used min(6, 3072 / longest side) px per mm.
  const k = Math.min(6, 3072 / 210), px = mm => mm * k;
  const old = {version: 1, mm: [148, 210], size: 'A5', guide: 'Plain', basePNG: 'data:image/png;base64,AAAA',
    layers: [{id: 0, name: 'Layer 1', visible: true, opacity: 1, blend: 'source-over'}],
    strokes: [{id: 1, layer: 0, opacity: 1, tool: 'Eraser', color: '#ffffff', soft: 1, points: [{x: px(74), y: px(105), width: px(4)}]},
      {id: 2, layer: 0, tool: 'Highlighter', color: '#ffee00', soft: 1, points: [{x: px(10), y: px(10), width: px(5)}]}]};
  const page = nb.fromSketch(old);
  assert.deepEqual(page.strokes[0].points.slice(0, 2), [74, 105], 'strokes land where they were drawn');
  assert.deepEqual(page.layers.map(l => l.name), ['Photo', 'Layer 1'], 'the photo has its own lowest layer');
  assert.equal(page.images[0].layer, page.layers[0].id);
  assert.ok(page.strokes.every(s => (s.layer || 0) !== page.layers[0].id), 'no stroke is on the photo layer, so erasing cannot cut it');
});

test('a very long old drawing is scaled to fit, so it stays editable after saving', async () => {
  const old = {version: 1, mm: [148, 1200], dpi: 300, layers: [{id: 0, name: 'L', visible: true, opacity: 1, blend: 'source-over'}],
    strokes: [{id: 1, layer: 0, opacity: 1, tool: 'Pen', color: '#000000', soft: 1, points: [{x: 148 * 300 / 25.4, y: 1200 * 300 / 25.4, width: 10}]}]};
  const page = nb.fromSketch(old);
  assert.deepEqual(page.mm, [74, 600]);
  assert.deepEqual(page.strokes[0].points.slice(0, 2), [74, 600], 'strokes scale with the page');
  const back = await nb.readNotebookPage(new Blob([await nb.packNotebookPage(new Blob([PNG], {type: 'image/png'}), page)]));
  assert.ok(back, 'it reads back as a Journal page');
});

test('a pencil laid low (by tilt or by altitude angle) shades wider and lighter', () => {
  const set = {size: .5, pressure: .6, tilt: 1, curve: 1}, at = ev => nb.inkPoint('pencil', set, {pointerType: 'pen', pressure: .9, ...ev});
  const upright = at({}), tilted = at({tiltX: 55, tiltY: 20}), altitude = at({altitudeAngle: 32 * Math.PI / 180, azimuthAngle: .35});
  for (const t of [tilted, altitude]) { assert.ok(t.w > upright.w * 1.5); assert.ok(t.a < upright.a); }
  assert.deepEqual(at({pointerType: 'mouse', tiltX: 55}).w, nb.inkPoint('pencil', set, {pointerType: 'mouse'}).w, 'a mouse never tilts');
});
