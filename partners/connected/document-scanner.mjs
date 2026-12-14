// KeepIt document scanner screen. Take a photo of a page; KeepIt finds the
// corners, lets you adjust them, straightens and cleans the page, and returns a
// PDF (or a JPEG for a single page) as a File for the normal KeepIt save flow.
// Live mode shows the camera inside the scanner, outlines the page as you aim,
// and takes the picture by itself once the page holds still.
// Nothing leaves the device here; saving goes through KeepIt's upload queue.
import { detectDocument, outputSize, warpPerspective, rotate90, enhance, buildPdf, scanFileName, MODES } from './document-scan-engine.mjs?v=1';

const WORK_MAX = 3000, DETECT_MAX = 1000, PAGE_MAX = 2400, LIVE_DETECT = 640, STEADY = 6, LIVE_EVERY = 110;
const CORNERS = ['Top-left corner', 'Top-right corner', 'Bottom-right corner', 'Bottom-left corner'];

const STYLE = `
dialog.kscan{position:fixed;inset:0;width:100vw;height:100vh;height:100dvh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:#121417;color:#f4f6f8;font:15px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;overflow:hidden}
dialog.kscan[open]{display:flex;flex-direction:column}
dialog.kscan::backdrop{background:#121417}
.kscan button{font:inherit;color:inherit;background:#2a2f36;border:0;border-radius:10px;min-height:44px;min-width:44px;padding:0 14px;cursor:pointer}
.kscan button:disabled{opacity:.4;cursor:default}
.kscan button:focus-visible{outline:3px solid #58d0cc;outline-offset:2px}
.kscan .kscan-primary{background:#0a797a;color:#fff;font-weight:600}
.kscan-bar{display:flex;align-items:center;gap:10px;padding:calc(8px + env(safe-area-inset-top)) calc(12px + env(safe-area-inset-right)) 8px calc(12px + env(safe-area-inset-left))}
.kscan-bar strong{flex:1;text-align:center;font-size:17px}
.kscan-status{margin:0;padding:0 16px 6px;min-height:20px;text-align:center;color:#c9d1d9;font-size:14px}
.kscan-stage{position:relative;flex:1;min-height:0;touch-action:none;user-select:none;-webkit-user-select:none}
.kscan-view,.kscan-quad{position:absolute}
.kscan-quad{pointer-events:none;overflow:visible}
.kscan-quad .shade{fill:rgba(0,0,0,.5);fill-rule:evenodd}
.kscan-quad .edge{fill:rgba(47,185,181,.12);stroke:#3fd3ce;stroke-width:2;stroke-linejoin:round}
.kscan-handle{position:absolute;width:48px;height:48px;margin:-24px 0 0 -24px;padding:0!important;border-radius:50%!important;background:transparent!important;touch-action:none}
.kscan-handle::after{content:"";position:absolute;inset:12px;border-radius:50%;background:#fff;border:3px solid #0a797a;box-shadow:0 1px 4px rgba(0,0,0,.5)}
.kscan-loupe{position:absolute;width:160px;height:160px;border-radius:50%;border:3px solid #fff;box-shadow:0 4px 18px rgba(0,0,0,.6);pointer-events:none;background:#000}
.kscan-review{position:absolute;inset:8px 12px;width:calc(100% - 24px);height:calc(100% - 16px);object-fit:contain;filter:drop-shadow(0 4px 16px rgba(0,0,0,.6))}
.kscan-start{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;text-align:center}
.kscan-start p{max-width:420px;color:#c9d1d9;margin:0 0 6px}
.kscan-start button{min-width:220px;min-height:52px;font-size:17px}
.kscan-foot{padding:8px calc(12px + env(safe-area-inset-right)) calc(10px + env(safe-area-inset-bottom)) calc(12px + env(safe-area-inset-left));display:flex;flex-direction:column;gap:8px}
.kscan-tools{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;align-items:center}
.kscan-modes{display:flex;gap:4px;background:#2a2f36;border-radius:12px;padding:3px}
.kscan-modes button{background:transparent;min-height:38px;white-space:nowrap;padding:0 10px}
.kscan-modes button[aria-pressed=true]{background:#f4f6f8;color:#121417;font-weight:600}
.kscan-pages{display:flex;gap:8px;overflow-x:auto;justify-content:center;padding:2px}
.kscan-pages button{padding:0;background:#fff;border:2px solid transparent;width:52px;height:68px;flex:none;border-radius:6px;overflow:hidden}
.kscan-pages button[aria-current=true]{border-color:#3fd3ce}
.kscan-pages img{width:100%;height:100%;object-fit:cover;display:block}
.kscan select{font:inherit;min-height:44px;border-radius:10px;background:#2a2f36;color:#fff;border:0;padding:0 10px}
.kscan-video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000}
.kscan-quad.live .shade{fill:rgba(0,0,0,.28)}
.kscan-quad .edge{transition:stroke-width .15s}
.kscan-flash{position:absolute;inset:0;background:#fff;pointer-events:none;animation:kscanflash .35s ease-out forwards}
@keyframes kscanflash{from{opacity:.85}to{opacity:0}}
.kscan .kscan-shutter{width:72px;height:72px;min-width:72px;padding:0;border-radius:50%;background:#fff;border:4px solid #121417;box-shadow:0 0 0 3px #fff;margin:0 10px}
.kscan .kscan-shutter:active{transform:scale(.94)}
.kscan [data-act=autotoggle][aria-pressed=true]{background:#f4f6f8;color:#121417;font-weight:600}
.kscan [hidden]{display:none!important}
`;

const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
const toBlob = (canvas, type, q) => new Promise((ok, no) => canvas.toBlob(b => b ? ok(b) : no(Error('Could not encode the page image.')), type, q));
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function toCanvas(img) { const c = canvasOf(img.width, img.height); c.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0); return c; }
function pixels(canvas) { const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height); return { data: d.data, width: d.width, height: d.height }; }

async function decodePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url;
    await img.decode().catch(() => { throw Error('This photo could not be opened. Try taking it again.'); });
    const s = Math.min(1, WORK_MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const c = canvasOf(Math.round(img.naturalWidth * s), Math.round(img.naturalHeight * s));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); // browsers apply the photo's rotation tag
    return c;
  } finally { URL.revokeObjectURL(url); }
}

function detectOn(work) {
  const s = Math.min(1, DETECT_MAX / Math.max(work.width, work.height)), small = canvasOf(Math.round(work.width * s), Math.round(work.height * s));
  small.getContext('2d').drawImage(work, 0, 0, small.width, small.height);
  const r = detectDocument(pixels(small));
  return { found: r.found, quad: r.quad.map(p => [p[0] / s, p[1] / s]) };
}

function convex(q) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[(i + 3) % 4], b = q[i], c = q[(i + 1) % 4], z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(z) < 1e-6 || (sign && Math.sign(z) !== sign)) return false;
    sign = Math.sign(z);
  }
  return true;
}

export function scanDocument({ doc = document, start = 'camera' } = {}) {
  if (!doc.getElementById('kscan-style')) { const st = doc.createElement('style'); st.id = 'kscan-style'; st.textContent = STYLE; doc.head.append(st); }
  const dlg = doc.createElement('dialog');
  dlg.className = 'kscan';
  dlg.setAttribute('aria-label', 'Scan document');
  dlg.innerHTML = `
<header class="kscan-bar"><button type="button" data-act="cancel">Cancel</button><strong>Scan document</strong><button type="button" class="kscan-primary" data-act="save" disabled>Save</button></header>
<p class="kscan-status" role="status" aria-live="polite"></p>
<div class="kscan-stage">
 <video class="kscan-video" muted playsinline autoplay hidden aria-label="Camera view"></video>
 <canvas class="kscan-view" hidden aria-label="Photo of the page"></canvas>
 <svg class="kscan-quad" hidden aria-hidden="true"><path class="shade"/><polygon class="edge"/></svg>
 ${CORNERS.map((n, i) => `<button type="button" class="kscan-handle" data-corner="${i}" aria-label="${n}. Use arrow keys to move." hidden></button>`).join('')}
 <canvas class="kscan-loupe" width="320" height="320" hidden></canvas>
 <img class="kscan-review" alt="" hidden>
 <div class="kscan-start"><p>Place the page on a contrasting surface and fit all four corners in view.</p><button type="button" class="kscan-primary" data-act="live">Scan with camera</button><button type="button" data-act="camera">Use Camera app</button><button type="button" data-act="library">Choose photos</button></div>
</div>
<footer class="kscan-foot">
 <div class="kscan-tools" data-tools="live" hidden><button type="button" data-act="library">Photos</button><button type="button" data-act="camera">Camera app</button><button type="button" class="kscan-shutter" data-act="shutter" aria-label="Take picture"></button><button type="button" data-act="autotoggle" aria-pressed="true" aria-label="Automatic capture">Auto</button><button type="button" class="kscan-primary" data-act="done">Done</button></div>
 <div class="kscan-tools" data-tools="adjust" hidden><button type="button" data-act="retake">Retake</button><button type="button" data-act="whole">Whole photo</button><button type="button" data-act="auto">Find edges</button><button type="button" class="kscan-primary" data-act="keep">Keep scan</button></div>
 <div class="kscan-tools" data-tools="review" hidden>
  <div class="kscan-modes" role="group" aria-label="Page look">${Object.entries(MODES).map(([k, v]) => `<button type="button" data-mode="${k}" aria-pressed="false">${v}</button>`).join('')}</div>
  <button type="button" data-act="rotate" aria-label="Rotate page">Rotate</button><button type="button" data-act="crop">Crop</button><button type="button" data-act="delete">Delete page</button><button type="button" data-act="add">Add page</button>
  <select aria-label="Save as"><option value="pdf">PDF</option><option value="jpeg">Image (JPEG)</option></select>
 </div>
 <div class="kscan-pages" role="group" aria-label="Scanned pages" hidden></div>
</footer>
<input type="file" accept="image/*" capture="environment" hidden data-input="camera">
<input type="file" accept="image/*" multiple hidden data-input="library">`;
  doc.body.append(dlg);
  const $ = s => dlg.querySelector(s), act = n => $(`[data-act="${n}"]`);
  let video = $('.kscan-video'); const det = canvasOf(1, 1);
  const stage = $('.kscan-stage'), view = $('.kscan-view'), svg = $('.kscan-quad'), loupe = $('.kscan-loupe'), review = $('.kscan-review');
  const handles = [...dlg.querySelectorAll('.kscan-handle')], statusEl = $('.kscan-status'), format = $('select'), strip = $('.kscan-pages');
  const cameraInput = $('[data-input="camera"]'), libraryInput = $('[data-input="library"]');

  const pages = []; let current = -1, mode = 'start', busy = false, lastMode = 'color';
  let replaceNext = -1; // page a retaken photo replaces
  let edit = null; // {work canvas, quad, found, page index to replace or -1, file}
  let cache = null; // {page, warped} straightened pixels of one page
  let fit = { s: 1, x: 0, y: 0 };
  let live = null, liveFailed = false, autoCapture = true, resumeLive = false; // live camera state

  let finish;
  const done = new Promise(r => { finish = r; });
  const status = t => { if (statusEl.textContent !== t) statusEl.textContent = t; };

  function setMode(m) {
    if (m !== 'live') stopLive();
    mode = m;
    $('.kscan-start').hidden = m !== 'start';
    $('[data-tools="live"]').hidden = m !== 'live';
    $('[data-tools="adjust"]').hidden = m !== 'adjust';
    $('[data-tools="review"]').hidden = m !== 'review';
    for (const el of [view, ...handles]) el.toggleAttribute('hidden', m !== 'adjust'); // SVG has no .hidden property
    svg.toggleAttribute('hidden', m !== 'adjust' && m !== 'live');
    svg.classList.toggle('live', m === 'live');
    video.toggleAttribute('hidden', m !== 'live');
    review.hidden = m !== 'review';
    strip.hidden = !pages.length || m === 'adjust' || m === 'live';
    act('save').disabled = !pages.length || (m !== 'review' && m !== 'live') || busy;
    act('done').textContent = pages.length ? `Done (${pages.length})` : 'Done';
    act('autotoggle').setAttribute('aria-pressed', String(autoCapture));
    act('retake').textContent = 'Retake';
    if (m === 'adjust') layout();
    if (m === 'review') showPage();
  }

  function layout() {
    if (!edit) return;
    const r = stage.getBoundingClientRect(), pad = 28, W = edit.work.width, H = edit.work.height;
    const s = Math.min((r.width - pad * 2) / W, (r.height - pad * 2) / H), dw = W * s, dh = H * s;
    fit = { s, x: (r.width - dw) / 2, y: (r.height - dh) / 2 };
    const dpr = Math.min(2, devicePixelRatio || 1);
    view.width = Math.round(dw * dpr); view.height = Math.round(dh * dpr);
    Object.assign(view.style, { left: fit.x + 'px', top: fit.y + 'px', width: dw + 'px', height: dh + 'px' });
    view.getContext('2d').drawImage(edit.work, 0, 0, view.width, view.height);
    Object.assign(svg.style, { left: 0, top: 0, width: r.width + 'px', height: r.height + 'px' });
    svg.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
    drawQuad();
  }
  const toScreen = p => [fit.x + p[0] * fit.s, fit.y + p[1] * fit.s];
  function drawQuad() {
    const pts = edit.quad.map(toScreen), r = stage.getBoundingClientRect();
    const poly = pts.map(p => p.join(',')).join(' ');
    svg.querySelector('polygon').setAttribute('points', poly);
    svg.querySelector('path').setAttribute('d', `M${fit.x},${fit.y}h${edit.work.width * fit.s}v${edit.work.height * fit.s}h${-edit.work.width * fit.s}z M${pts.map(p => p.join(',')).join(' L')}z`);
    handles.forEach((h, i) => { h.style.left = pts[i][0] + 'px'; h.style.top = pts[i][1] + 'px'; });
    void r;
  }
  function moveCorner(i, p) {
    edit.quad[i] = [Math.max(0, Math.min(edit.work.width, p[0])), Math.max(0, Math.min(edit.work.height, p[1]))];
    drawQuad();
  }
  function showLoupe(i) {
    const [sx, sy] = toScreen(edit.quad[i]), size = 160, zoom = 3, ctx = loupe.getContext('2d'), k = loupe.width / size;
    const src = size / zoom / fit.s, [px, py] = edit.quad[i];
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, loupe.width, loupe.height);
    ctx.drawImage(edit.work, px - src / 2, py - src / 2, src, src, 0, 0, loupe.width, loupe.height);
    ctx.strokeStyle = '#3fd3ce'; ctx.lineWidth = 2 * k; ctx.beginPath();
    ctx.moveTo(loupe.width / 2, loupe.height / 2 - 18 * k); ctx.lineTo(loupe.width / 2, loupe.height / 2 + 18 * k);
    ctx.moveTo(loupe.width / 2 - 18 * k, loupe.height / 2); ctx.lineTo(loupe.width / 2 + 18 * k, loupe.height / 2); ctx.stroke();
    const above = sy - size - 50 > 0;
    Object.assign(loupe.style, { left: Math.max(4, Math.min(stage.clientWidth - size - 4, sx - size / 2)) + 'px', top: (above ? sy - size - 50 : sy + 50) + 'px' });
    loupe.hidden = false;
  }

  handles.forEach((h, i) => {
    let drag = null;
    h.addEventListener('pointerdown', e => {
      e.preventDefault(); h.setPointerCapture(e.pointerId);
      const r = stage.getBoundingClientRect(), [sx, sy] = toScreen(edit.quad[i]);
      drag = { dx: sx - (e.clientX - r.left), dy: sy - (e.clientY - r.top) };
      showLoupe(i);
    });
    h.addEventListener('pointermove', e => {
      if (!drag) return;
      const r = stage.getBoundingClientRect();
      moveCorner(i, [(e.clientX - r.left + drag.dx - fit.x) / fit.s, (e.clientY - r.top + drag.dy - fit.y) / fit.s]);
      showLoupe(i);
    });
    const end = () => { drag = null; loupe.hidden = true; };
    h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
    h.addEventListener('keydown', e => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d) return;
      e.preventDefault();
      const step = (e.shiftKey ? 10 : 1) / fit.s;
      moveCorner(i, [edit.quad[i][0] + d[0] * step, edit.quad[i][1] + d[1] * step]);
    });
  });

  async function warped(page) {
    if (cache?.page === page) return cache.warped;
    const c = await decodePhoto(page.straight);
    cache = { page, warped: pixels(c) };
    return cache.warped;
  }
  async function render(page) {
    const img = enhance(rotate90(await warped(page), page.rotation), page.mode), c = toCanvas(img);
    const blob = await toBlob(c, 'image/jpeg', page.mode === 'bw' ? 0.8 : 0.86);
    if (page.url) URL.revokeObjectURL(page.url);
    Object.assign(page, { blob, url: URL.createObjectURL(blob), width: img.width, height: img.height });
  }

  async function run(label, task) {
    if (busy) return;
    busy = true; act('save').disabled = true; status(label);
    dlg.querySelectorAll('.kscan-foot button,.kscan-start button').forEach(b => { b.dataset.wasDisabled = b.disabled; b.disabled = true; });
    try { await frame(); await task(); }
    catch (e) { status(String(e?.message || e)); }
    finally {
      busy = false;
      dlg.querySelectorAll('.kscan-foot button,.kscan-start button').forEach(b => { b.disabled = b.dataset.wasDisabled === 'true'; });
      setMode(mode);
    }
  }

  // ---- Live camera -------------------------------------------------------
  const far = (a, b) => Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1])));
  function stopLive() {
    if (!live) return;
    clearTimeout(live.timer);
    live.stream.getTracks().forEach(t => t.stop());
    video.srcObject = null; live = null;
  }
  async function startLive() {
    if (!navigator.mediaDevices?.getUserMedia) throw Error('This browser can’t show the camera here. Use Camera app instead.');
    stopLive();
    status('Starting the camera…');
    // Two tries: Safari sometimes gives a new camera stream that never sends a frame.
    for (let attempt = 1; attempt <= 2; attempt++) {
      let stream, err;
      // Ask for the sharpest rear camera; if Safari rejects the request itself,
      // ask more simply rather than giving up.
      for (const want of [{ facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } }, { facingMode: 'environment' }, true]) {
        try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: want }); break; }
        catch (e) { err = e; dlg.dataset.camera = `try ${attempt}: ${e?.name}: ${e?.message}`; if (e?.name === 'NotAllowedError') break; }
      }
      if (!stream) throw Error(err?.name === 'NotAllowedError' ? 'Camera access is off for KeepIt. Allow it in Settings, or use Camera app.' : 'The camera couldn’t start. Use Camera app instead.');
      if (!dlg.isConnected) { stream.getTracks().forEach(t => t.stop()); return; }
      // A fresh video element each time: Safari can refuse to play a new stream in
      // an element whose previous camera stream was stopped.
      const fresh = video.cloneNode(false); video.replaceWith(fresh); video = fresh;
      video.muted = true; video.playsInline = true; video.toggleAttribute('hidden', false);
      video.srcObject = stream;
      live = { stream, prev: null, shown: null, steady: 0, lost: 0, armed: true, captured: null, timer: 0 };
      const ready = new Promise(r => { video.addEventListener('loadedmetadata', r, { once: true }); video.addEventListener('resize', r, { once: true }); });
      video.play().catch(() => {});
      await Promise.race([ready, new Promise(r => setTimeout(r, 4000))]);
      for (let i = 0; i < 20 && !video.videoWidth; i++) await new Promise(r => setTimeout(r, 50));
      dlg.dataset.camera = `try ${attempt}: ready ${video.readyState}, size ${video.videoWidth}x${video.videoHeight}, track ${stream.getVideoTracks()[0]?.readyState}`;
      if (video.videoWidth) break;
      stopLive();
      if (attempt === 2) throw Error('The camera couldn’t start. Use Camera app instead.');
    }
    if (!live) return;
    setMode('live');
    drawLive(null);
    status('Point the camera at a page.');
    tick();
  }
  async function openLive() {
    try { await startLive(); }
    catch (e) { liveFailed = true; setMode(pages.length ? 'review' : 'start'); status(String(e?.message || e)); }
  }
  function liveFit() {
    const r = stage.getBoundingClientRect(), vw = video.videoWidth, vh = video.videoHeight, s = Math.min(r.width / vw, r.height / vh);
    return { r, s, x: (r.width - vw * s) / 2, y: (r.height - vh * s) / 2, vw, vh };
  }
  function drawLive(q, strength = 0) {
    if (!video.videoWidth) return;
    const f = liveFit();
    Object.assign(svg.style, { left: 0, top: 0, width: f.r.width + 'px', height: f.r.height + 'px' });
    svg.setAttribute('viewBox', `0 0 ${f.r.width} ${f.r.height}`);
    const poly = svg.querySelector('polygon'), shade = svg.querySelector('path');
    if (!q) { poly.setAttribute('points', ''); shade.setAttribute('d', ''); return; }
    const pts = q.map(p => [f.x + p[0] * f.s, f.y + p[1] * f.s]);
    poly.setAttribute('points', pts.map(p => p.join(',')).join(' '));
    poly.style.fillOpacity = String(0.4 + 1.6 * strength);
    poly.style.strokeWidth = String(2 + 3 * strength);
    shade.setAttribute('d', `M${f.x},${f.y}h${f.vw * f.s}v${f.vh * f.s}h${-f.vw * f.s}z M${pts.map(p => p.join(',')).join(' L')}z`);
  }
  function tick() {
    const L = live;
    if (!L || mode !== 'live') return;
    if (!busy && video.videoWidth && !document.hidden) {
      const vw = video.videoWidth, vh = video.videoHeight, k = Math.min(1, LIVE_DETECT / Math.max(vw, vh));
      det.width = Math.round(vw * k); det.height = Math.round(vh * k);
      det.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0, det.width, det.height);
      const r = detectDocument(pixels(det)), diag = Math.hypot(vw, vh);
      if (r.found) {
        const q = r.quad.map(p => [p[0] / k, p[1] / k]);
        L.steady = L.prev && far(q, L.prev) / diag < 0.018 ? L.steady + 1 : 0;
        L.prev = q; L.lost = 0;
        L.shown = L.shown ? L.shown.map((p, i) => [p[0] + (q[i][0] - p[0]) * 0.6, p[1] + (q[i][1] - p[1]) * 0.6]) : q;
        if (!L.armed && L.captured && far(q, L.captured) / diag > 0.08) L.armed = true; // moved: a different page
        drawLive(L.shown, L.armed || !autoCapture ? Math.min(1, L.steady / STEADY) : 0);
        if (autoCapture && L.armed && L.steady >= STEADY) { capture(); return; }
        status(!autoCapture ? 'Page found. Tap the shutter.' : !L.armed ? 'Got it. Show the next page, or tap Done.' : 'Hold steady…');
      } else if (++L.lost >= 2) {
        L.prev = L.shown = null; L.steady = 0; L.armed = true;
        drawLive(null);
        status(pages.length ? 'Point the camera at the next page, or tap Done.' : 'Point the camera at a page.');
      }
    }
    L.timer = setTimeout(tick, LIVE_EVERY);
  }
  async function capture() {
    const L = live;
    if (!L || busy) return;
    clearTimeout(L.timer);
    const vw = video.videoWidth, vh = video.videoHeight, k = Math.min(1, WORK_MAX / Math.max(vw, vh));
    const work = canvasOf(Math.round(vw * k), Math.round(vh * k));
    work.getContext('2d').drawImage(video, 0, 0, work.width, work.height);
    const fl = doc.createElement('div'); fl.className = 'kscan-flash'; stage.append(fl); setTimeout(() => fl.remove(), 400);
    const liveQuad = L.prev && !L.lost ? L.prev.map(p => [p[0] * k, p[1] * k]) : null;
    L.armed = false; L.captured = L.prev; L.steady = 0;
    await run('Straightening the page…', async () => {
      const file = new File([await toBlob(work, 'image/jpeg', 0.92)], 'camera.jpg', { type: 'image/jpeg' });
      if (!liveQuad) return beginAdjust(file); // no page seen: place the corners by hand
      // Re-find the edges on the full-size frame; keep the live outline if they disagree.
      const d = detectOn(work), quad = d.found && far(d.quad, liveQuad) < Math.hypot(work.width, work.height) * 0.04 ? d.quad : liveQuad;
      await straighten({ work, file, replace: -1, quad });
      status(`Page ${pages.length} saved. Show the next page, or tap Done.`);
    });
    if (live === L && mode === 'live') L.timer = setTimeout(tick, 600);
  }

  async function beginAdjust(file, replace = -1, quad = null) {
    const work = await decodePhoto(file), d = quad ? { found: true, quad } : detectOn(work);
    edit = { work, file, replace, quad: d.quad.map(p => [...p]), found: d.found };
    setMode('adjust');
    status(d.found ? 'Drag the corners to adjust, then Keep scan.' : 'Couldn’t find the page edges. Drag the corners to the page’s corners.');
  }

  async function straighten(e) {
    // Pull the corners in very slightly so no sliver of table shows at the edges.
    const cx = e.quad.reduce((t, p) => t + p[0], 0) / 4, cy = e.quad.reduce((t, p) => t + p[1], 0) / 4;
    const inner = e.quad.map(p => [p[0] + (cx - p[0]) * 0.006, p[1] + (cy - p[1]) * 0.006]);
    const size = outputSize(inner, PAGE_MAX, e.work.width, e.work.height);
    const flat = warpPerspective(pixels(e.work), inner, size.width, size.height);
    const straight = await toBlob(toCanvas(flat), 'image/jpeg', 0.92);
    const old = e.replace >= 0 ? pages[e.replace] : null;
    const page = { photo: e.file, quad: e.quad, straight, rotation: old?.rotation || 0, mode: old?.mode || lastMode };
    cache = { page, warped: flat };
    await render(page);
    if (old) { if (old.url) URL.revokeObjectURL(old.url); pages[e.replace] = page; current = e.replace; }
    else { pages.push(page); current = pages.length - 1; }
    edit = null;
  }

  function showPage() {
    const p = pages[current];
    strip.replaceChildren(...pages.map((pg, i) => {
      const b = doc.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', 'Page ' + (i + 1)); b.setAttribute('aria-current', String(i === current));
      const im = doc.createElement('img'); im.alt = ''; im.src = pg.url; b.append(im);
      b.onclick = () => { if (!busy) { current = i; setMode('review'); } };
      return b;
    }));
    strip.hidden = !pages.length;
    if (!p) return;
    review.src = p.url; review.alt = `Page ${current + 1} of ${pages.length}, straightened`;
    dlg.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === p.mode)));
    format.querySelector('[value=jpeg]').disabled = pages.length > 1;
    if (pages.length > 1) format.value = 'pdf';
    act('save').textContent = pages.length > 1 ? `Save ${pages.length} pages` : 'Save';
  }

  async function addPhotos(files) {
    files = [...files].filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name));
    if (!files.length) return;
    const target = replaceNext; replaceNext = -1;
    if (files.length === 1) return run('Finding the page…', () => beginAdjust(files[0], target));
    return run('Scanning ' + files.length + ' photos…', async () => {
      for (const [n, f] of files.entries()) {
        status(`Scanning photo ${n + 1} of ${files.length}…`); await frame();
        const work = await decodePhoto(f), d = detectOn(work);
        await straighten({ work, file: f, replace: -1, quad: d.quad });
      }
      setMode('review'); status('Check each page. Use Crop to adjust the edges.');
    });
  }

  cameraInput.onchange = libraryInput.onchange = e => { const f = [...e.target.files]; e.target.value = ''; addPhotos(f); };
  const pick = input => { input.click(); };

  dlg.addEventListener('click', e => {
    const m = e.target.closest('[data-mode]');
    if (m && mode === 'review' && !busy) {
      const p = pages[current]; p.mode = lastMode = m.dataset.mode;
      return run('Applying ' + MODES[p.mode] + '…', async () => { await render(p); status(''); });
    }
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (!a || busy) return;
    if (a === 'live') return openLive();
    if (a === 'add' && !liveFailed && navigator.mediaDevices?.getUserMedia) return openLive();
    if (a === 'shutter') return capture();
    if (a === 'autotoggle') { autoCapture = !autoCapture; act('autotoggle').setAttribute('aria-pressed', String(autoCapture)); if (live) live.steady = 0; return status(autoCapture ? 'Automatic capture on.' : 'Automatic capture off. Tap the shutter.'); }
    if (a === 'done') return setMode(pages.length ? 'review' : 'start');
    if (a === 'camera' || a === 'add') { replaceNext = -1; if (mode === 'live') setMode(pages.length ? 'review' : 'start'); return pick(cameraInput); }
    if (a === 'library') { replaceNext = -1; if (mode === 'live') setMode(pages.length ? 'review' : 'start'); return pick(libraryInput); }
    if (a === 'retake') {
      replaceNext = edit?.replace ?? -1;
      edit = null; setMode(pages.length ? 'review' : 'start');
      if (replaceNext < 0 && !liveFailed && navigator.mediaDevices?.getUserMedia) return openLive();
      return pick(cameraInput);
    }
    if (a === 'whole') { const { width: W, height: H } = edit.work; edit.quad = [[0, 0], [W, 0], [W, H], [0, H]]; drawQuad(); return status('Using the whole photo.'); }
    if (a === 'auto') return run('Finding the page…', async () => { const d = detectOn(edit.work); edit.quad = d.quad; drawQuad(); status(d.found ? 'Edges found.' : 'Couldn’t find the page edges. Drag the corners.'); });
    if (a === 'keep') {
      if (!convex(edit.quad)) return status('The corners cross over. Drag each one to its own corner of the page.');
      return run('Straightening the page…', async () => { await straighten(edit); mode = 'review'; status('Saved page ' + (current + 1) + '. Add another page or Save.'); });
    }
    if (a === 'rotate') { const p = pages[current]; p.rotation = (p.rotation + 1) % 4; return run('Rotating…', async () => { await render(p); status(''); }); }
    if (a === 'crop') { const p = pages[current]; return run('Opening the photo…', () => beginAdjust(p.photo, current, p.quad)); }
    if (a === 'delete') {
      const [p] = pages.splice(current, 1); if (p?.url) URL.revokeObjectURL(p.url);
      if (cache?.page === p) cache = null;
      current = Math.min(current, pages.length - 1);
      setMode(pages.length ? 'review' : 'start'); status(pages.length ? 'Page deleted.' : ''); return;
    }
    if (a === 'save') return mode === 'live' ? (setMode('review'), act('save').click()) : run('Preparing your scan…', async () => {
      const when = new Date();
      let file;
      if (format.value === 'jpeg' && pages.length === 1) file = new File([pages[0].blob], scanFileName(when, 'jpg'), { type: 'image/jpeg', lastModified: when.getTime() });
      else {
        const parts = [];
        for (const p of pages) parts.push({ bytes: new Uint8Array(await p.blob.arrayBuffer()), width: p.width, height: p.height });
        const name = scanFileName(when, 'pdf');
        file = new File([buildPdf(parts, { title: name.replace(/\.pdf$/, '') })], name, { type: 'application/pdf', lastModified: when.getTime() });
      }
      close(file);
    });
    if (a === 'cancel') return cancel();
  });
  function cancel() {
    if (busy) return;
    if (pages.length && !confirm(`Discard ${pages.length === 1 ? 'this scanned page' : 'these ' + pages.length + ' scanned pages'}?`)) return;
    close(null);
  }
  dlg.addEventListener('cancel', e => { e.preventDefault(); if ((mode === 'adjust' || mode === 'live') && pages.length) { edit = null; setMode('review'); status(''); } else cancel(); });
  const onResize = () => { if (mode === 'adjust') layout(); if (mode === 'live') drawLive(live?.shown); };
  addEventListener('resize', onResize);
  // The camera is released while KeepIt is in the background and restarted on return.
  const onVisible = () => {
    if (document.hidden && live) { resumeLive = true; clearTimeout(live.timer); live.stream.getTracks().forEach(t => t.stop()); video.srcObject = null; live = null; }
    else if (!document.hidden && resumeLive && mode === 'live') { resumeLive = false; openLive(); }
  };
  document.addEventListener('visibilitychange', onVisible);
  function close(result) {
    stopLive();
    removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', onVisible);
    for (const p of pages) if (p.url) URL.revokeObjectURL(p.url);
    cache = null; edit = null;
    dlg.close(); dlg.remove();
    finish(result);
  }

  dlg.showModal();
  setMode('start');
  status('');
  if (start === 'live') openLive();
  else if (start === 'camera') pick(cameraInput); // inside the tap that opened the scanner
  else if (start === 'library') pick(libraryInput);
  done.dialog = dlg;
  return done;
}
