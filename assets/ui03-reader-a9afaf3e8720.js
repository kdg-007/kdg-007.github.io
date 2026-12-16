import {mountViewerControls,visiblePages,spreadLayout,spreadRasterScale,SPREAD_GAP} from '/assets/viewer-controls-VMQYLPAJ.js';
/* MyLibrary UI-03: focused PDF reader. Presentation/controller module; no storage or backup writes.
   Imports the SAME compiled PdfReader class as library-app.js and adds reader-only behaviors.
   Re-renders PDF pages when zoom changes; never merely stretches the old canvas.
   /assets/chunk-V6NBNB24.js is substituted by scripts/build.mjs. */
const $ = id => document.getElementById(id);
const surface = $('preview');
const pdfBar = $('pdf-controls');
const pageInput = $('pdf-page-input');
const pageTotal = $('pdf-page-total');
const zoomLabel = $('pdf-zoom-label');
const zoomFit = $('pdf-fit');
const zoomIn = $('pdf-zoom-in');
const zoomOut = $('pdf-zoom-out');
const feedback = $('pdf-reader-feedback');
let reader = null;
let updating = false;
let lastError = '';
let fullControls=null;
const spreadButton=document.createElement('button');spreadButton.type='button';spreadButton.textContent='Two pages';spreadButton.setAttribute('aria-label','Show two PDF pages side by side');pdfBar?.append(spreadButton);
spreadButton.onclick=()=>setSpread(reader?.pageStep===2?1:2);
async function setSpread(count){if(!readerAvailable())return;await action(async()=>{reader.pageStep=count;reader.page=visiblePages(reader.page,reader.doc.numPages,count)[0];reader.zoom='fit-page';await reader.render();surface.scrollTo(0,0);});}
const bound = (v, min, max) => Math.min(max, Math.max(min, v));
const zoomSteps = [.025, .05, .075, .1, .15, .2, .25, .4, .5, .6, .75, 1, 1.25, 1.5, 2, 2.5, 3, 4];
const readerAvailable = () => !!reader?.doc && $('item-dialog')?.open;
function update() {
  const ok = readerAvailable();
  const n = ok ? reader.doc.numPages : 0;
  spreadButton.disabled=!ok||updating;spreadButton.textContent=reader?.pageStep===2?'Single page':'Two pages';spreadButton.setAttribute('aria-pressed',String(reader?.pageStep===2));
  if (pageInput && document.activeElement !== pageInput) pageInput.value = ok ? String(reader.page) : '';
  if (pageInput) { pageInput.max = String(n); pageInput.disabled = !ok || updating; }
  if (pageTotal) pageTotal.textContent = `${reader?.pageEnd>reader?.page?'– '+reader.pageEnd+' ':''}of ${n || '—'}`;
  const val = reader?.zoom;
  if (zoomLabel) zoomLabel.textContent = val === 'fit' || !ok ? 'Fit width' : val === 'fit-page' ? 'Fit page' : `${Math.round(Number(val) * 100)}%`;
  for (const el of [zoomFit, zoomIn, zoomOut]) if (el) el.disabled = !ok || updating;
  if (zoomFit) zoomFit.setAttribute('aria-pressed', String(val === 'fit'));
  fullControls?.sync();
  if (feedback && !lastError) feedback.textContent = ok ? 'Pinch or use + / − to zoom. Drag to pan when enlarged.' : '';
}
function distance(touches) { const a = touches[0], b = touches[1]; return Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY); }
async function moveToPage(value) {
  if (!readerAvailable()) return;
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < 1 || n > reader.doc.numPages) {
    lastError = `Enter a page from 1 to ${reader.doc.numPages}.`;
    feedback.textContent = lastError;
    update(); return;
  }
  lastError = '';
  await action(async () => { reader.page = visiblePages(n,reader.doc.numPages,reader.pageStep)[0]; await reader.render(); surface.scrollTo({ top: 0, left: 0 }); });
}
function fitScale() {
  if (!readerAvailable()) return 1;
  return Number(reader.lastPageFitScale || 1);
}
function presentScale() { return reader?.zoom === 'fit' ? fitScale() : reader?.zoom==='fit-page'?Number(reader.lastPageFitAllScale||1):Number(reader?.zoom || 1); }
async function setZoom(value, focalClient = null) {
  if (!readerAvailable()) return;
  const zoom = ['fit','fit-page'].includes(value) ? value : bound(Number(value), .025, 4);
  if (!['fit','fit-page'].includes(zoom) && !Number.isFinite(zoom)) return;
  const rect = surface.getBoundingClientRect();
  const anchorX = focalClient ? bound(focalClient.x - rect.left, 0, surface.clientWidth) : surface.clientWidth / 2;
  const anchorY = focalClient ? bound(focalClient.y - rect.top, 0, surface.clientHeight) : surface.clientHeight / 2;
  const oldX = surface.scrollWidth > 0 ? (surface.scrollLeft + anchorX) / surface.scrollWidth : .5;
  const oldY = surface.scrollHeight > 0 ? (surface.scrollTop + anchorY) / surface.scrollHeight : .5;
  lastError = '';
  await action(async () => {
    reader.zoom = zoom;
    await reader.render();
    surface.scrollLeft = bound(oldX * surface.scrollWidth - anchorX, 0, Math.max(0, surface.scrollWidth - surface.clientWidth));
    surface.scrollTop = bound(oldY * surface.scrollHeight - anchorY, 0, Math.max(0, surface.scrollHeight - surface.clientHeight));
  });
}
async function action(fn) {
  if (!readerAvailable() || updating) return;
  updating = true; update();
  try { await fn(); }
  catch (err) { lastError = err?.message || 'PDF navigation did not complete.'; if (feedback) feedback.textContent = lastError; }
  finally { updating = false; update(); }
}
zoomFit?.addEventListener('click', () => setZoom('fit'));
zoomIn?.addEventListener('click', () => {
  const scale = presentScale();
  const next = zoomSteps.find(s => s >= scale * 1.2 - .001) || 4;
  setZoom(next);
});
zoomOut?.addEventListener('click', () => {
  const scale = presentScale();
  const next = [...zoomSteps].reverse().find(s => s < scale - .001) || .025;
  setZoom(next);
});
pageInput?.addEventListener('change', () => moveToPage(pageInput.value));
pageInput?.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); moveToPage(pageInput.value); pageInput.blur(); } });

window.addEventListener('mylibrary:pdf-layout-changed', () => {
  if (!readerAvailable() || updating) return;
  // Refit only fit-to-width; preserve explicit user zoom levels and source page.
  if (['fit','fit-page'].includes(reader.zoom)) action(() => reader.render());
});

// UI-05 gesture contract: no toolbar in immersive mode. The document is
// swipe-navigable when fitted; at high zoom, touch movement pans the drawing.
// At an enlarged page's horizontal edge, a deliberate outward swipe can turn
// pages, but ordinary movement inside a drawing must never turn the page.
let pinch = null;
let swipe = null;
let blockSwipeUntilRelease = false;
const isImmersive = () => $('item-dialog')?.classList.contains('pdf-fullscreen');
const oneFinger = event => event.touches.length === 1 ? event.touches[0] : null;
function pinchCenter(touches) {
  return { x: (touches[0].clientX + touches[1].clientX) / 2,
           y: (touches[0].clientY + touches[1].clientY) / 2 };
}
// Pinch and pan together, like Photos: the point of the page between the fingers stays under them while they move
// apart or together and while they travel; on release the page is drawn sharp at the new size in the same place.
const pinchTarget = () => surface?.querySelector('.pdf-spread') || surface?.querySelector('canvas');
function clearPinchVisual() {
  const el = pinchTarget();
  if (el) { el.style.transform = ''; el.style.transformOrigin = ''; el.style.willChange = ''; }
}
function startPinch(center, distance) {
  const el = pinchTarget(); if (!el) return null;
  clearPinchVisual();
  const rect = el.getBoundingClientRect();
  return {el, rect, distance, zoom: presentScale(), start: center, center, ratio: 1,
    px: center.x - rect.left, py: center.y - rect.top};
}
function showPinch(p) {
  const r = p.ratio, tx = p.center.x - p.rect.left - p.px * r, ty = p.center.y - p.rect.top - p.py * r;
  p.el.style.transformOrigin = '0 0'; p.el.style.willChange = 'transform';
  p.el.style.transform = `translate(${tx}px, ${ty}px) scale(${r})`;
}
// Finish: zoom to the new size (snapping to Fit page / Fit width when close), keep the same point under the fingers.
async function endPinch(p) {
  let zoom = bound(p.zoom * p.ratio, .025, 4);
  const fitPage = Number(reader?.lastPageFitAllScale || 0), fitWidth = fitScale();
  if (fitPage && zoom <= fitPage * 1.04) zoom = 'fit-page';
  else if (Math.abs(zoom / fitWidth - 1) < .04) zoom = 'fit';
  const fx = p.px / Math.max(1, p.rect.width), fy = p.py / Math.max(1, p.rect.height);
  if (zoom === reader?.zoom || (typeof zoom === 'number' && Math.abs(zoom / p.zoom - 1) < .02)) { clearPinchVisual(); return; }
  // a page still being drawn finishes first (up to a few seconds), so the pinch isn't thrown away
  for (let i = 0; i < 60 && updating; i++) await new Promise(r => setTimeout(r, 50));
  if (!readerAvailable() || updating) { clearPinchVisual(); return; }
  lastError = '';
  await action(async () => {
    reader.zoom = zoom;
    try { await reader.render(); } finally { clearPinchVisual(); }
    const el = pinchTarget(); if (!el) return;
    const now = el.getBoundingClientRect();
    surface.scrollLeft += now.left + fx * now.width - p.center.x;
    surface.scrollTop += now.top + fy * now.height - p.center.y;
  });
}
let lastTap = null;
surface?.addEventListener('gesturestart', event => event.preventDefault()); // Safari's own page zoom stays out of the way
surface?.addEventListener('touchstart', event => {
  if (!readerAvailable()) return;
  if (event.touches.length === 2) {
    blockSwipeUntilRelease = true;
    swipe = null;
    pinch = startPinch(pinchCenter(event.touches), distance(event.touches));
    return;
  }
  if (event.touches.length !== 1 || pinch || blockSwipeUntilRelease) return;
  const finger = oneFinger(event);
  swipe = {
    x: finger.clientX, y: finger.clientY, started: Date.now(),
    left: surface.scrollLeft, top: surface.scrollTop,
    maxLeft: Math.max(0, surface.scrollWidth - surface.clientWidth),
    canPanX: surface.scrollWidth > surface.clientWidth + 12,
    cancel: false,
  };
}, { passive: true });
surface?.addEventListener('touchmove', event => {
  if (!readerAvailable()) return;
  if (event.touches.length === 2 && pinch) {
    event.preventDefault();
    pinch.ratio = bound(distance(event.touches) / Math.max(1, pinch.distance), .025 / pinch.zoom, 4 / pinch.zoom);
    pinch.center = pinchCenter(event.touches);
    showPinch(pinch);
  } else if (swipe && event.touches.length === 1) {
    event.preventDefault();
    const finger = event.touches[0];
    surface.scrollLeft = swipe.left - (finger.clientX - swipe.x);
    surface.scrollTop = swipe.top - (finger.clientY - swipe.y);
  } else if (swipe) swipe.cancel = true;
}, { passive: false });
surface?.addEventListener('touchend', event => {
  if (pinch) {
    if (event.touches.length < 2) { const prior = pinch; pinch = null; endPinch(prior); }
    if (!event.touches.length) blockSwipeUntilRelease = false;
    return;
  }
  if (!event.touches.length && blockSwipeUntilRelease) { blockSwipeUntilRelease = false; swipe = null; return; }
  if (!swipe || !readerAvailable() || updating || event.touches.length) return;
  const previous = swipe; swipe = null;
  if (previous.cancel || event.changedTouches.length !== 1) return;
  const touch = event.changedTouches[0];
  const dx = touch.clientX - previous.x;
  const dy = touch.clientY - previous.y;
  const elapsed = Date.now() - previous.started;
  // Double-tap: zoom in on that spot, or back to the whole width.
  if (Math.hypot(dx, dy) < 12 && elapsed < 300) {
    const now = Date.now(), at = {x: touch.clientX, y: touch.clientY};
    if (lastTap && now - lastTap.time < 320 && Math.hypot(at.x - lastTap.x, at.y - lastTap.y) < 30) {
      lastTap = null;
      const fit = fitScale();
      setZoom(presentScale() <= fit * 1.05 ? Math.min(4, fit * 2.5) : 'fit', at);
      return;
    }
    lastTap = {time: now, ...at};
    return;
  }
  // Prevent vertical scrolling or slow drags being misinterpreted as page turns.
  if (elapsed > 1000 || Math.abs(dx) < (previous.canPanX ? 125 : 65) ||
      Math.abs(dx) < Math.abs(dy) * 1.5) return;
  if (previous.canPanX) {
    // At high zoom, navigation only works from the starting horizontal edge.
    // Interior swipes always pan; a small scroll offset tolerance avoids jitter.
    if (dx > 0 && previous.left > 3) return;
    if (dx < 0 && previous.left < previous.maxLeft - 3) return;
  }
  moveToPage(reader.page + (dx < 0 ? 1 : -1)*(reader.pageStep||1));
}, { passive: true });
surface?.addEventListener('touchcancel', () => {
  swipe = null; pinch = null; blockSwipeUntilRelease = false; clearPinchVisual();
}, { passive: true });
// Trackpad pinch (Mac, or an iPad with a trackpad) and Ctrl+scroll: the same, about the pointer.
let wheelPinch = null, wheelTimer = 0;
surface?.addEventListener('wheel', event => {
  if (!event.ctrlKey || !readerAvailable() || isImmersive()) return; // full screen: the viewer controls handle it
  event.preventDefault();
  const at = {x: event.clientX, y: event.clientY};
  if (!wheelPinch) wheelPinch = startPinch(at, 1);
  if (!wheelPinch) return;
  const dy = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 800 : 1); // lines or pages to pixels
  wheelPinch.ratio = bound(wheelPinch.ratio * Math.exp(-dy * .003), .025 / wheelPinch.zoom, 4 / wheelPinch.zoom);
  wheelPinch.center = {x: wheelPinch.start.x, y: wheelPinch.start.y};
  showPinch(wheelPinch);
  clearTimeout(wheelTimer);
  wheelTimer = setTimeout(() => { const p = wheelPinch; wheelPinch = null; endPinch(p); }, 180);
}, { passive: false });

const controlsHost=document.createElement('div');controlsHost.className='viewer-controls-host';$('item-dialog').append(controlsHost);
fullControls=mountViewerControls({container:controlsHost,viewport:surface,active:()=>readerAvailable()&&isImmersive(),immersive:isImmersive,getState:()=>({ready:readerAvailable(),page:reader?.page||1,total:reader?.doc?.numPages||0,zoom:presentScale(),supportsSpread:true,pageStep:reader?.pageStep||1,pageEnd:reader?.pageEnd||reader?.page||1}),onAction:async(action,value,point)=>{if(action==='page')await moveToPage(value);else if(action==='zoom')await setZoom(value,point);else if(action==='fitPage')await setZoom('fit-page');else if(action==='fitWidth')await setZoom('fit');else if(action==='spread')await setSpread(value);},onExit:()=>$('pdf-fullscreen').click()});
new MutationObserver(()=>{fullControls.sync();fullControls.reveal();}).observe($('item-dialog'),{attributes:true,attributeFilter:['class','open']});

// The compiled library app loads its PDF engine lazily. Attach to that one class,
// rather than opening an independent PDF document and consuming memory twice.
(async () => {
  try {
    const { PdfReader } = await import('/assets/chunk-V6NBNB24.js');
    const oldLoad = PdfReader.prototype.load;
    const oldClose = PdfReader.prototype.close;
    PdfReader.prototype.load = async function(...args) {
      const result = await oldLoad.apply(this, args);
      reader = this;
      surface.classList.add('pdf-readable');
      lastError = '';
      this.lastPageFitScale ||= 1;
      update();
      return result;
    };
    PdfReader.prototype.close = async function(...args) {
      if (reader === this) { reader = null; surface.classList.remove('pdf-readable'); lastError = ''; update(); }
      const result=await oldClose.apply(this,args);if(this.spreadHost){this.viewport.append(this.canvas);for(const canvas of this.spreadHost.querySelectorAll('canvas')){canvas.width=0;canvas.height=0;}this.spreadHost.remove();this.spreadHost=null;}this.pageStep=1;this.pageEnd=1;return result;
    };
    // A safe rerender: separate canvas pixel resolution from CSS display size,
    // retain full document dimensions when large sheets hit the raster-memory cap.
    PdfReader.prototype.step=async function(delta){if(this.doc){this.page=visiblePages(this.page+delta*(this.pageStep||1),this.doc.numPages,this.pageStep)[0];await this.render();}};
    PdfReader.prototype.render = async function() {
      if (!this.doc) throw new Error('No PDF is open.');
      const serial=++this.serial,doc=this.doc,pages=[];
      if(this.renderTask){this.renderTask.cancel();try{await this.renderTask.promise;}catch{}this.renderTask=null;}
      const numbers=visiblePages(this.page,doc.numPages,this.pageStep);this.page=numbers[0];this.pageEnd=numbers.at(-1);
      try{
        for(const number of numbers){pages.push(await doc.getPage(number));if(serial!==this.serial)return;}
        const bases=pages.map(page=>page.getViewport({scale:1})),spacing=getComputedStyle(this.viewport);
        const width=Math.max(1,this.viewport.clientWidth-(parseFloat(spacing.paddingLeft)||0)-(parseFloat(spacing.paddingRight)||0)),height=Math.max(1,this.viewport.clientHeight-(parseFloat(spacing.paddingTop)||0)-(parseFloat(spacing.paddingBottom)||0));
        const layout=spreadLayout(bases,width,height,this.zoom,SPREAD_GAP);this.lastPageFitScale=layout.fitWidth;this.lastPageFitAllScale=layout.fitPage;
        const rasterScale=spreadRasterScale(bases,layout.scale,window.devicePixelRatio||1);
        if(!this.spreadHost){this.spreadHost=document.createElement('div');this.spreadHost.className='pdf-spread';this.canvas.before(this.spreadHost);this.spreadHost.append(this.canvas);}
        const host=this.spreadHost;
        // Pages are drawn off-screen and swapped in together, so a zoom or page turn never shows a blank page.
        const drawn=[];
        try{
          for(let index=0;index<pages.length;index++){
            if(serial!==this.serial)return;
            const page=pages[index],viewport=page.getViewport({scale:rasterScale}),off=document.createElement('canvas');
            off.width=Math.max(1,Math.ceil(viewport.width));off.height=Math.max(1,Math.ceil(viewport.height));drawn.push(off);
            this.renderTask=page.render({canvasContext:off.getContext('2d'),viewport});await this.renderTask.promise;
          }
          if(serial!==this.serial)return;
          // the new pages take the old ones' places (no copying, so no second full-size canvas in memory)
          host.style.width=layout.width+'px';host.style.height=layout.height+'px';
          for(let index=0;index<pages.length;index++){
            const off=drawn[index],box=layout.boxes[index],old=host.children[index];
            off.className=old?.className||'';off.style.width=box.width+'px';off.style.height=box.height+'px';off.style.left=box.left+'px';off.setAttribute('aria-label',`PDF page ${numbers[index]} of ${doc.numPages}`);
            if(old){old.replaceWith(off);if(old===this.canvas)this.canvas=off;old.width=0;old.height=0;}else host.append(off);
            drawn[index]=null;
          }
          while(host.children.length>pages.length){const extra=host.lastElementChild;extra.width=0;extra.height=0;extra.remove();}
        }finally{for(const off of drawn)if(off){off.width=0;off.height=0;}}
        if(serial===this.serial){this.renderTask=null;const limited=rasterScale+.001<layout.scale*Math.min(window.devicePixelRatio||1,2);this.onStatus(limited?'Display detail capped to protect device memory. Download original for finer inspection.':'PDF page ready',this.page,doc.numPages);update();}
      }catch(error){if(serial===this.serial&&error?.name!=='RenderingCancelledException')throw error;}
      finally{for(const page of pages)page.cleanup();}
    };
    update();
  } catch (err) {
    if (feedback) feedback.textContent = 'Advanced PDF controls unavailable. Basic preview and Download original remain available.';
    console.warn('UI-03 PDF controls unavailable:', err);
  }
})();
