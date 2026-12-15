// KI-077 end to end in the real note editor: "Write by hand" starts a notebook note (pages only, no keyboard),
// writing reaches the device draft, closing keeps every stroke, and reopening the draft opens the notebook again.
// A typed note still opens the text editor. Synthetic data only.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {resolve, sep, extname} from 'node:path';

const {chromium, webkit} = createRequire(resolve('package.json'))('playwright');
const root = resolve('.');
const proof = JSON.parse(readFileSync(resolve(root, 'partners/connected/owner-release.json')));
const uiPath = Object.keys(proof.files).find(path => path.startsWith('assets/keepit-note-ui-'));
assert.ok(uiPath, 'The owner release must pin the native note editor');
const server = createServer((req, res) => {
  const path = resolve(root, '.' + new URL(req.url, 'http://127.0.0.1').pathname);
  if (!path.startsWith(root + sep)) { res.writeHead(403).end(); return; }
  try { res.writeHead(200, {'Content-Type': {'.mjs': 'text/javascript', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css'}[extname(path)] || 'application/octet-stream'}).end(readFileSync(path)); }
  catch { res.writeHead(404).end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
try {
  const origin = 'http://127.0.0.1:' + server.address().port;
  for (const [engine, name] of [[chromium, 'CHROMIUM'], ...(process.env.KEEPIT_BROWSER_ENGINE === 'chromium' ? [] : [[webkit, 'WEBKIT']])]) {
    const browser = await engine.launch({headless: true});
    try {
      const page = await browser.newPage({viewport: {width: 1180, height: 820}});
      const errors = []; page.on('pageerror', error => errors.push(error.message));
      await page.goto(origin + '/partners/connected/status.json');
      await page.evaluate(async path => {
        for (const href of ['/assets/library-app-QOGXVSI3.css']) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.append(l); }
        const {a: NoteUI} = await import('/' + path);
        const {c: NoteWorkspace} = await import('/assets/chunk-O6257ALA.js');
        const workspace = await new NoteWorkspace({name: 'keepit-handwritten-' + crypto.randomUUID()}).open();
        const target = 'synthetic-local-library', library = {getItem: async () => null, original: async () => null};
        const schema = {version: 1, revision: 0, categories: ['Work'], recordTypes: ['Notes'], fields: []};
        const ui = new NoteUI({workspace, getLibrary: () => library, getTarget: async () => target, getSchema: () => schema, getRecords: () => [], onChange: () => {}});
        window.qa = {ui, workspace, target};
        await ui.menu();
      }, uiPath);
      // The add menu offers both kinds of note
      await page.getByRole('button', {name: 'Write a note'}).waitFor();
      await page.getByRole('button', {name: 'Write by hand'}).click();
      await page.locator('.nb-page').first().waitFor();
      assert.equal(await page.getByRole('toolbar', {name: 'Notebook tools'}).count(), 1);
      assert.match(await page.getByLabel('Subject').inputValue(), /^Handwritten notes · /, 'a title is filled in, so no typing is needed');
      assert.notEqual(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Subject', 'the keyboard does not pop up');
      assert.equal(await page.getByRole('button', {name: 'Draw', exact: true}).count(), 0, 'pages only: no text tools');
      // Write on the page with the mouse (Pencil and finger use the same path)
      const box = await page.locator('.nb-page').first().boundingBox();
      for (const y of [.2, .3]) {
        await page.mouse.move(box.x + box.width * .2, box.y + box.height * y); await page.mouse.down();
        await page.mouse.move(box.x + box.width * .7, box.y + box.height * (y + .01), {steps: 8}); await page.mouse.up();
      }
      if (process.env.SHOTS) await page.screenshot({path: '/tmp/sk/handwritten-note-ipad.png'});
      await page.getByRole('button', {name: 'Add page', exact: true}).click();
      await page.locator('.nb-page').nth(1).waitFor();
      // Close: the draft keeps both pages and every stroke
      await page.getByRole('button', {name: 'Close'}).click();
      await page.waitForFunction(() => !document.querySelector('.nb-page'));
      const saved = await page.evaluate(async () => {
        const [draft] = await window.qa.workspace.drafts(window.qa.target);
        const nb = await import(document.querySelector('script[data-nb]')?.src || '/' + Object.values((await (await fetch('/ops/ui/LIVE_STABILITY_MODULES.json')).json()).paths).find(p => p.includes('notebook')));
        const pages = await Promise.all(draft.assets.map(a => nb.readNotebookPage(a.blob)));
        window.qa.draft = draft;
        return {figures: draft.document.content.length, notebook: nb.isNotebook(draft.document), strokes: pages.map(p => p?.strokes.length), title: draft.values.title};
      });
      assert.equal(saved.figures, 2); assert.ok(saved.notebook); assert.deepEqual(saved.strokes, [2, 0]); assert.match(saved.title, /^Handwritten notes/);
      // Reopening the draft opens the notebook with the writing
      await page.evaluate(() => window.qa.ui.editDraft(window.qa.draft));
      await page.locator('.nb-page').nth(1).waitFor();
      assert.match(await page.locator('.nb-no').first().textContent(), /Page 1 of 2/);
      await page.getByRole('button', {name: 'Close'}).click();
      // A typed note still opens the text editor
      await page.waitForFunction(() => !document.querySelector('.nb-page'));
      await page.evaluate(() => { window.qa.ui.newNote().catch(e => { window.qa.err = e.message; }); });
      await page.getByRole('button', {name: 'Draw', exact: true}).waitFor();
      assert.equal(await page.locator('.nb-page').count(), 0);
      assert.deepEqual(errors, [], errors.join('\n'));
      console.log('KEEPIT_HANDWRITTEN_NOTE_' + name + '_PASS');
    } finally { await browser.close(); }
  }
} finally { server.close(); }
