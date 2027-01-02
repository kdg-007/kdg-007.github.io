# Suite user comments — completion ledger

Updated 2026-11-24. “Implemented” describes shipped code and checks; it does not certify the owner's physical devices or Microsoft account.

| User comment | Implementation / evidence | Still required |
| --- | --- | --- |
| OneDrive login loops, disconnects, folder choice | Bounded metadata headers and bodies; one renewal/retry for rejected authenticated writes; transfer URLs never gain bearer headers or ambiguous replays; sign-in-required state preserved; folder navigation rollback/retry; visible connection control and explicit local/connecting/waiting statuses | Owner-account stability over normal use |
| KeepIt slow connect/save | Catalog refreshes now share one in-flight verification; saves require a fresh preflight and readback; interrupted reads release for retry | Full-library timing on the owner's actual repository |
| KeepIt freezes after reopen / saves fail | Device-copy browser works without a cloud connection and falls back when provider requests fail; copy payload and app/library checks precede opening; local recovery and connection safeguards retained | Reproduce any remaining freeze or failure; not closed |
| Work on Mac and resume on iPhone | Immutable repository revisions; stale-tab protection; offline work retained; LiveIt automatic workspace save/open; separate calendar sync. Unread event originals no longer block unrelated saves; affected events remain pending until read recovery. Offline/background polling waits for reconnect or foreground | Actual Mac–iPhone round trip and the reported iPhone calendar issue remain open |
| Multi-day events and Work/Personal calendar | Implemented; range/identity checks; calendar items kept separate from workspace restores | Owner-device verification |
| Crowded top bars / menus stay open / mobile stuck view | ThinkIt ribbon labels use their own button width with concise save/recovery actions and full accessible names; save-as help now distinguishes a local copy from portable JSON. Compacted LiveIt header; removed TravelIt tablet padding; drawer closes on outside click/Escape; menus constrained to viewport; phone/tablet browser checks | Broader device/layout coverage |
| TravelIt map full screen | Native fullscreen plus embedded/mobile expansion fallback; visible Exit; Escape; offline map support; loaded street tiles retained in browser check | Physical iPhone/iPad verification |
| TravelIt map disappears / slow loading | Map runtime loads only when Map is opened, with retry after a failed load. Foreground return checks workspace metadata and retains the existing map/tiles when nothing changed; real cross-tab changes still refresh. Map resize handling exists; Excel preview remains loaded on demand | Remaining map-loss reproduction and startup profiling; not closed |
| TravelIt Excel input, text and Gantt | Imported a synthetic six-day, 48-activity workbook through the browser; whole-trip Gantt retains blank days, overnight labels, flexible activities and source codes; sticky activity titles and phone scrolling checked | Actual owner workbook and physical-device review |
| Packing by activity/environment, budgeting | Combined templates preserve existing entries; costs implementation exists | Full user workflow review; remaining requested improvements |
| Offline map download | Bounded regional download and attribution checks pass; offline expansion works | Region coverage and on-device download/reopen review |
| Delete trips, remove samples, destinations in Explore | Implementations exist | Final behavior audit against user comments |
| Trip sequence and travel documents / KeepIt links | Direct up/down controls reorder flexible activities; imported codes and order survive reopening; timed/fixed activities are protected. Dependencies and canonical KeepIt references pass domain checks | Full outline/mind-map rearranging and actual document-opening workflows |
| ThinkIt collapsible hierarchy | H5 integrated in the connected suite | Remaining real-project observations |
| ThinkIt horizontal/vertical print rulers and fit to page | Millimetre artwork-size readout; physical scale retained across preview zoom; paper/margin/ruler choices survive reopening; consistent title sizing; print-time recalculation; 320-pixel controls and preview checked | Physical printer calibration remains unverified |
| ThinkIt contrast, BMC rich text/images/tables/notes, outline reorder | Implementations exist in prior releases | Complete feature audit; not all closed |

No new decision gate is needed for these engineering fixes. Ask for the owner's input only for a concrete product choice or account/device access that cannot be verified here. Do not turn this ledger into another manual test checklist for the owner.

## KeepIt follow-up · 24 November 2026

- Release #68 refreshes open note readers across successive remote revisions, including foreground return. Chromium and WebKit regression checks passed. The owner reported a first phone-to-Mac edit arriving in about 30 seconds, followed by a later edit remaining stale for over a minute before this fix. Repeated edits on the physical devices remain unconfirmed.
- Release #69 adds Notes, Tags, Source link and Favorite to file capture. Saved-file metadata can open through the card action menu while the preview loads. Fullscreen hides device-copy controls and returns that space to the document. Creation, edit and reopen browser checks passed.
- Explicitly kept originals have no KeepIt per-file, total-byte or file-count cap. Automatic cache is bounded. Device/browser storage capacity still applies.
- New typed notes now open with classification, tags and additional details visible, including after the user previously collapsed the panel. Browser verification is pending for this follow-up.
- OneDrive account stability, full-library performance, repeated physical-device sync, and any remaining freeze reports stay open. Pencil drawing remains queued after these refinements.

## Owner priorities · 24 November 2026

Finish the existing launch, OneDrive connection/reopen, save recovery and cross-device work first. Device acceptance uses the MacBook, iPhone and the owner's 11-inch M4 iPad Air with Apple Pencil Pro, replacing the planned iPad mini.

After the earlier comments are addressed, add editable handwriting and drawings within KeepIt notes, alongside typed content. Cover offline editing, OneDrive save/reopen and viewing drawings on Mac and iPhone. Evaluate pressure, tilt, hover, barrel roll, double-tap, squeeze and haptic feedback on the actual iPad Air. Record what the web app can expose and any native iPadOS dependency before committing to advanced controls.

## KeepIt sketchbook · 25 November 2026 (KI-010, KI-011)

- Owner request (25 Nov): "Can you develop the iconography and make it look nicer? I want a full screen view when I draw."
- The sketchbook now covers the whole screen. The page fills the available width behind floating, translucent controls: close and undo/redo top left, view controls and Insert/Update top right, and a tool dock at the bottom. Phones stack the view controls above the tool dock. Full screen also asks the browser to hide its own UI where allowed (Mac and iPad Safari). iPhone Safari uses the in-app immersive layout. Controls fade while ink is going down.
- New consistent 24-unit outline icon set (inline SVG, no font/CDN): fountain pen, pencil, marker, highlighter, line, eraser, layers, paper, ruler, full screen, undo/redo, eye/eye-off. Tool nibs take the current ink color. 44 px targets, accessible names, keyboard arrow navigation between tools, and selected state shown by lift, dot and color (not color alone). Follows the suite appearance scheme, including Midnight.
- Compact popovers replace the two rows of text buttons. Ink has swatches, the color wheel, hex, a live stroke preview, and thickness/opacity sliders. Each tool remembers its own size and opacity. Layers has a list with per-layer show/hide, rename and raise/lower. Paper has size, guides and custom mm. View has fit width, fit whole page and Export PNG.
- Leaving with unsaved ink offers Insert/Update, Discard or Keep drawing. An unchanged revision closes silently. Escape steps back one level. ⌘Z, ⇧⌘Z and ⌘↩ are scoped to the sketchbook, never while typing in a field. Mac trackpad pinch zooms. The ruler appears in the middle of the visible area. Reopening a drawing whose saved active layer is hidden starts on the top visible layer.
- Unchanged: the stroke model, the kiNt PNG payload (version 1), layers/visibility/order, paper rescaling, ruler double-tap, two-finger navigation, pressure/tilt, the canonical note writer and `editDrawing`. New `keepit-sketchbook.browser.mjs` asserts payload round-trip, revision equality, discard safety, legacy raster PNG and touch-target size at iPad and phone widths.
- Pending: WebKit run in CI, real iPad Air M4 + Pencil Pro check (native full screen inside the installed PWA, palm rejection, orientation) and phone review.
- Follow-up (25 Nov, owner): "I need to be able to specify resolution, current resolution is poor. Also fix the color contrast." Paper now has a Resolution setting: Standard 150, High 220, Print 300 (default for new drawings), Ultra 400, or custom 72–600 dpi, with the pixel size shown. Pixels are capped at 16 MP and 8192 px per side to stay within iPhone/iPad Safari canvas limits, and the panel says when a large paper size is held back. The effective dpi is saved in the page (optional `dpi` field, still version 1). Pages saved without it reopen on their original grid. Changing resolution or paper keeps stroke size on paper. Stroke widths scale with dpi, so 300 dpi ink matches the old physical thickness. Known limit: an older cached build revising a high-dpi page will misplace strokes until it updates.
- Contrast: ink-coloured icon parts (nibs, line ends, highlighter bar, colour dot) are filled with ink and outlined in the icon colour, so they stay visible on any scheme. Disabled controls are stronger. Controls fade less while drawing. The current layer uses text colour plus an accent bar. An automated audit (3:1 icons, 4.5:1 text, 2:1 disabled) passes for the default, Journal, Midnight, Linen, Lavender and Forest schemes.
- Fixed: closing a panel returned focus to the page body, so ⇧⌘Z stopped working. Focus now returns to the panel's button, and shortcuts are captured while the sketchbook is open.
- Layers (25 Nov, owner): "page background opacity, drawing opacity, blending mode, copy, duplicate, merge selected layers … ability to organize which layers go on top." The Layers panel now has:
  - thumbnails, a drag grip to reorder (top of list = on top; arrow keys on the grip also work), plus Move to top, Raise, Lower and Move to bottom;
  - per-layer name (inline, no prompt), opacity and 16 blend modes (canvas composite operations, WebKit-supported);
  - Duplicate, Copy and Paste (the clipboard lasts the app session, so layers can move between drawings and notes; the PNG also goes to the system clipboard where allowed), Merge down and Delete;
  - a Select mode for merging or deleting several layers;
  - a Background row with paper opacity. The inserted PNG keeps the transparency, and the canvas shows a checkerboard.
- Merge composites the chosen layers (bottom to top, with their opacity and blend) into one pixel layer, stored as `raster` (PNG data URL) on the layer. The result is pixel-identical, verified by test. New ink can still be added on a merged layer, and undo restores the separate layers.
- Undo/redo now covers strokes and every layer change (add, delete, duplicate, paste, merge, reorder, visibility, name, opacity, blend, background opacity) in one history. Existing strokes of a reopened drawing stay undoable as before. A resolution change rescales strokes held in history too.
- Payload stays version 1 with optional fields: `layers[].opacity`, `layers[].blend`, `layers[].raster` and `paperOpacity`. Older pages load with defaults. Known limit: an older cached build would ignore these when revising.
- Next requested: split screen in KeepIt, with a PDF/book on one side and the note on the other, and a draggable divider to resize both without leaving the app.

### KI-012 Pencil capture, pressure and pastel palette (sketchbook)
- Reported on iPad Air M4 + Pencil Pro: some strokes (small lowercase letters) were not captured; line weight/opacity did not follow pressure; default colours too bold.
- Capture: a new pen contact always ends any stale stroke instead of being ignored; the pen is followed on the whole dialog (not only the canvas), a lost pointer capture is re-taken, cancelled/hover-ended strokes keep their points. More > Pen check reports strokes down/lifted/cancelled/replaced, pressure range and skipped contacts.
- Speed: only the area a stroke touched is recomposited (was the whole 8.7 MP page on every move at 300 dpi); straight lines preview without replaying the layer.
- Pressure: smoothed Pencil pressure drives line weight (Pen, Pencil, lightly Marker) and pencil softness; Ink panel has Pencil pressure Off/Light/Normal/Strong. Opacity is now exact for new strokes (older strokes keep their saved look). Points may carry `a` (softness); strokes carry `soft:1`.
- Palette: ink navy, black, graphite, then soft Copic-style pastels. Highlighter default 45%, Pencil 80%.
- Test: partners/connected/keepit-sketchbook-pen.browser.mjs (synthetic pen events). Not verified: real Apple Pencil Pro on device, WebKit.
- KI-012 follow-up (same day): strokes had visible dots with translucent tools and words were still being lost. Strokes are now smoothed curves filled as one shape per frame; translucent strokes are laid on the page once at their opacity (even, no beads). Pointer handlers only record samples (drawing happens per frame from the record, so a slow frame cannot miss the next stroke). Removed the live blur behind the toolbars and the fade while inking (costly on iPad). Pencil pressure now changes line weight only. Pen check also compares Pencil contacts the page received with strokes drawn, slowest frame and handler errors.
- KI-012 follow-up 2: letters still lost right after a lift. Likely cause found: every lift triggered a repaint of the whole 300 dpi page, stalling the page exactly when the next stroke began; lifts now repaint only the stroke's area, and explicit pointer capture was removed. Ink now looks hand-drawn: pen width follows pressure (auto-ranged to the user's hand) and speed with an eased entry; marker and highlighter have a flat chisel tip; pencil has paper grain. Pen check shows the last Pencil events.
- KI-012 follow-up 3: Pencil rebuilt to behave like graphite (Procreate-style reference): fine paper tooth, 8 pressure levels where harder pressure fills more of the grain, tilt gives wide soft shading, light touches stay faint; default Pencil opacity back to 100%. Capture robustness: stale-event guard, touch-event fallback if the browser delivers Pencil as touches, and a live title badge `✎ contacts/touch/drawn` (also in More > Pen check) so lost strokes can be diagnosed from a screenshot. Not verified: real Apple Pencil Pro on device, WebKit.
- KI-012 follow-up 4 (owner report 26 Nov): Pencil taps on panels, buttons and the ruler drew a freehand stroke behind them, closed the panel and dragged the ruler instead of using it as a straightedge. Cause: the stylus touch-event fallback listened on the whole dialog. Fix: only touches that start on the paper canvas can begin a stroke. Regression test added to keepit-sketchbook-pen. Not verified on a physical iPad.
- KI-012 follow-up 5 (CI): the sketchbook layer drag-to-reorder failed in WebKit at phone size since #74 (pasted layer stayed on top). Likely cause: the layer list is rebuilt during the drag (thumbnail finishing after a paste), removing the grip with its pointer capture so the drop never fired. Fix: follow the pointer on the window and look rows up afresh on each move; cancel reverts. Chromium passes; WebKit to be confirmed by CI. Open: Pencil tilt shading could not be verified in CI WebKit (synthetic pen events there lose tilt; wide 4 px vs 3 px untilted); the WebKit tilt assertion is skipped and logged. Confirm on the owner's iPad that tilting the Pencil shades wider.
- KI-002/KI-003 (owner report 25 Nov: Home Screen app stays white forever on iPad). Cause: the service worker answered every page and mutable script network-first with no time limit, and waited for each response to be saved before handing it over, so a stalled connection after the app wakes left the page blank indefinitely (reproduced: old worker blank >30 s with stalled requests). Fix: wait at most 2.5 s for the network, then use the saved copy (the shell is also saved under its path so the newest copy is used); save in the background; if nothing is saved and the network never answers, show a "Couldn't reach your apps — Try again" page after ~27 s. Test: keepit-shell-worker-stall (fails on old worker). Not verified on a physical iPad.
- KI-001 (OneDrive login loops/disconnects, esp. installed iPad/iPhone app). Cause found: bundled MSAL Browser v5.25 encrypts its localStorage sign-in cache with a key kept in a session cookie (`msal.cache.encryption`, no expiry) unless the Microsoft sign-in carries "Keep me signed in". When the browser session ends (an installed app is closed), the key is lost, MSAL creates a new one and silently discards the saved sign-in, so KeepIt shows Connect/Reconnect again. Reproduced with the real bundled MSAL: old build expires=-1 and a different key after the session ends. Fix (auth.js): renew the key cookie with a 400-day expiry on every launch and keep a local backup restored before MSAL starts; backup removed on sign-out. Trade-off: the saved sign-in is protected like MSAL's own "Keep me signed in" mode. Test: keepit-auth-key (real MSAL, fails on old build). Needs one more Microsoft sign-in after deployment, then physical-device confirmation.
- KI-004 (owner 24 Nov: first edit arrives ~30 s, later edits stale). Reproduced with two simulated devices: Mac→iPad edits arrived, then the first iPad→Mac edit never arrived and the Mac's next save failed with "This note changed on another device"; from then on neither device received the other's edits. Causes: (1) a note left open in the editor (Save keeps the editor open) was never refreshed, so the next save there was based on an old version and conflicted; (2) after saving with Save, the reader kept a draft identical to the saved note but still based on the previous version, which counted as unsaved work and blocked every later refresh; (3) the 30 s check skipped a reader still marked pending after its own save. Fix: an open editor with no unsaved changes moves to the newer version (unsaved typing is never replaced; it shows that a newer version exists); a retained draft identical to the saved note is discarded; a pending reader completes its save then refreshes. Test: keepit-sync-roundtrip (5 alternating edits, each must arrive within 45 s; fails on old code at the first iPad→Mac edit). Not verified on physical devices.
- KI-014/KI-030 (owner 26 Nov): Paper guides quick toggle. A Guides button on the sketchbook toolbar cycles Plain → Ruled → Grid → Dots (Dots new); Paper ▸ Spacing (Narrow/Medium/Wide: ruled 6/7.1/8.7 mm, grid and dots 4/5/7 mm); "Include guides in the note" can leave guides out of the inserted page while keeping them on screen. Settings are saved with the drawing. Test: keepit-sketchbook-guides.
- Split screen (owner 26 Nov: handwrite on the right while reading a PDF on the left). The sketchbook gains "PDF beside": a library PDF (or one from the device) opens in a reader pane beside the page, side by side on iPad/Mac and stacked on phones; draggable divider, swap sides, close. Fingers and the Pencil scroll/zoom the reader (pinch, buttons, ⌘-wheel, page jump); only the page takes ink. Capture: drag a rectangle over a PDF page to place that region on the page at printed size as a new layer "‹PDF› · p. N", whose layer row links back to the page. The drawing remembers the PDF, page, zoom and layout; reopening it reopens the PDF there; a new drawing made beside a PDF is captioned in the note "Beside ‹PDF› · p. N". Library PDFs get a "Write beside" button that starts a new handwritten note with the PDF open. Uses the PDF.js build the library preview already ships (no new download). Tests: keepit-sketchbook-split, keepit-write-beside, keepit-single-tab-draft (caption). Not verified on a physical iPad.
- KI-012 (owner 26 Nov: pens far too thick; wants standard mm sizes). The Thickness multiplier (1.00× drew ~1.0–1.2 mm with the pen) is replaced by nib sizes in real millimetres on paper, per tool: Pen and Straight line 0.1–2.0 mm (default 0.4), Pencil leads 0.3/0.5/0.7/0.9/1.4/2.0 (default 0.5), Marker 0.5–8 (2), Highlighter 2–12 (5), Eraser 1–40 (5). The size is the width at normal pressure; pressure, speed and tilt still shape it. Choices are remembered per tool on the device. Existing drawings are unchanged (stroke widths are stored). Test: keepit-sketchbook-nibs (1 mm ≈ 11.8 px at 300 dpi; 0.2 mm ≈ a fifth).
- Split screen follow-ups: a PDF opened from the device can be added to the library from the reader (Add to library), linking it and its captured layers so page links work on every device; the "Beside ‹PDF› · p. N" caption is a link that opens that PDF at that page from a saved note (inside KeepIt; editing mode leaves it as text). Tests: keepit-write-beside.
- KI-012 skipped strokes — likely cause found (owner screenshot 26 Nov): iPadOS's Copy / Look Up / Translate / Writing Tools menu appeared over the sketchbook while writing. That menu belongs to an editable text selection or focus (the note editor's cursor left underneath the sketchbook, or a focused field such as the PDF page number or hex colour); when iPadOS reads a slow Pencil press as a selection gesture it cancels the pointer, losing the stroke. Fix: clear the note's focus and selection when the sketchbook opens; release any focused field when the Pencil touches the paper; cancel stray selections while the sketchbook is open (fields inside it excepted); and claim Pencil touches on the paper (touchstart preventDefault) so iPadOS cannot start a selection gesture. Tests in keepit-sketchbook-pen (fail on the previous build at "note selection cleared"). Owner to confirm on iPad.
- KI-015/KI-030 (owner 26 Nov: insert images; copy from the PDF into the note and edit it; select part of the drawing and move/resize/transform it). New Select tool (lasso) in the sketchbook dock: encloses strokes (whole strokes, by majority of points; kept as vectors so ink stays crisp and line weight scales) and pixels (captured/merged/inserted images) on the current layer, lifts them into a floating selection with move, uniform corner resize and rotate (snaps to 90°), plus Duplicate, Delete and Done; tapping outside, switching tool, opening layers, inserting or closing places it; undo while floating cancels; placing is one undo step. Insert image (More ▸ Insert image…: Photos/Camera/Files on iPad) places the image on its own layer, already selected. PDF captures now arrive selected for placement. Test: keepit-sketchbook-select (move, undo/redo, resize, rotate, delete, duplicate, cancel, insert image, save/reopen). Not verified on a physical iPad.

## 2026-11-27 · Heavy PDFs lock the item window (reported on iPad)

- Symptom: with some large, picture-heavy PDFs the preview lags, then Write beside, Download original, Keep offline, Save changes, the page arrows and the close (X) button all stop responding.
- Cause: page turns ran under the library-wide operation lock, which disables every button including Close, and Close refused to run while that lock was held. When iPadOS runs short of memory it can stop the PDF worker silently, so a page render never settles and the lock never lifts.
- Fix: page turns are reader-local; each page render has a 20 s budget and then shows a message; Close and Escape work unless a change is being saved; closing the reader is bounded to 3 s.
- Test: `partners/connected/keepit-pdf-stuck-page.browser.mjs` (fails on the previous release).
- Still open: render cost of very heavy pages on iPad (lag) — measure on device.

## 2026-11-27 · Large uploads on a weak connection

- Symptom: a 37 MB PDF upload stalled or failed on a poor connection.
- Cause: files over 4 MiB went up in fixed 640 KiB pieces (≈57 requests for 37 MB), each with a 60 s limit; one failed piece stopped the upload until a manual retry.
- Fix: pieces adapt (start 1.25 MiB, double to 10 MiB while they succeed, halve to 320 KiB after a failure); a failed piece is retried up to 6 times with backoff (1–30 s, honouring OneDrive throttling), asking OneDrive where to resume first; uploads wait for the connection when offline; each piece may take up to 3 minutes. The upload status says "Weak connection — retrying …".
- Test: `partners/connected/keepit-upload-resilience.browser.mjs` (503s and a dropped connection mid-upload; bytes verified exactly).

## 2026-11-27 · TravelIt redesign, first working version (KI-023 to KI-027)

- Owner feedback: TravelIt was not functional or appealing; a read-only preview was "pointless" without in-app editing, the street map and KeepIt links; the timeline must show stop details and photos.
- New `trips.html` workspace on the same local records as the classic screens (classic view kept one tap away): My trips (countdown, stats, route), and per trip Today, Plan (list and readable timeline with photo thumbnails), Map (Leaflet street map, numbered pins, per-day routes, set a pin by tapping), Bookings, Packing, Budget (planned vs actual, amounts still to enter, shopping list) and Journal.
- Everything is editable in the app; every write goes through the guarded store.
- Whole-workbook import: Activity, Location Register, Activity Links, Packing List, Cost Estimate, Hotels & Bookings, a shopping sheet and Trip Summary.
- KeepIt links: attach existing notes, drawings, photos and PDFs to stops, bookings and journal days; add a new photo, which is saved into KeepIt. The host bridge gains `thumbnail()` and `addFile()`; KeepIt opens the new workspace by default.
- Offline: "Save for offline" adds the new page and its modules to the app cache; thumbnails are cached on the device.
- Test: `partners/connected/travelit-trips.browser.mjs` (synthetic workbook `tests/fixtures-sample-trip.xlsx`).
- Open: trip records are still stored per device (no OneDrive sync between iPad and iPhone); street tiles need a connection.

## 2026-11-27 · TravelIt trips sync between devices and offline trip maps (KI-026)

- The trips workspace joins KeepIt's app-file sync (KeepIt / TravelIt, versioned, same file format as the classic screens). Each edit signals KeepIt to save straight away, an empty device opens the saved trips by itself, and newer versions from another device load on focus or every 15 s. A Sync badge shows the state (tap it for details).
- Map tab: "Save offline maps for this trip" groups the trip's pinned places into areas of up to a 5 km radius, downloads road and street-name data for each (OpenStreetMap via Overpass, ODbL attribution), stores it on the device and backs it up to KeepIt. When street tiles cannot load, the saved roads draw under the pins.
- Test: `partners/connected/travelit-trips-sync.browser.mjs` (two synthetic devices, synthetic OneDrive and exporter).
- Open: offline maps saved on one device are installed on another from KeepIt's TravelIt files panel or downloaded again there; route roads between distant areas are not covered.

## 2026-11-28 · TravelIt on-trip refinements

- Running late: on Today (during the trip) and per Plan day, shift every not-done stop from the current one by +15/+30/+60/−15 minutes, refused past midnight, with Undo.
- Sketch: stops, bookings and journal days open KeepIt's sketchbook on a new note (bridge `sketch()` / host `newSketch`); the saved note is linked back.
- Timeline: drag a block to move it in time or to another day; drag its right edge to change its length; 5-minute snapping; a drag never opens the editor.
- Offline maps: KeepIt installs map files backed up from another device by itself (after sync, at most every 5 minutes, once per saved version). A "main roads" map (motorway to tertiary) covers the whole trip area between stop areas (`js/trip-route-roads.js`).
- Export: Trip details → Excel file / Save Excel to KeepIt (same layout as the import; round trip verified) and Share itinerary (read-only HTML page via the Share sheet or download) — `js/trip-workbook-export.js`.
- Tests: `partners/connected/travelit-trips.browser.mjs` (drag, resize, sketch, running late, export, share), `partners/connected/travelit-trips-sync.browser.mjs` (automatic map install), `tests/trip-tools.test.mjs`.

## TravelIt quality of life (Nov 2026)
- Map: Full screen button (Escape or Exit full screen leaves it) and "Save this view offline", which saves every street in the visible area (up to about 20 × 20 km, in 10 km pieces) as an offline road map that syncs to the owner's other devices. Street picture tiles still need a connection (OpenStreetMap tile policy forbids bulk download), so offline maps are drawn roads.
- Journal is a blog: a cover from the trip's photos, one post per day with a cover photo, story, gallery, highlights from stops marked done, and spending. New days open in trip order before the trip and newest first once it starts.
- "Write in KeepIt" turns a day into a real KeepIt note (title "Trip · Day n · date", the story text and highlights) and opens it in KeepIt's full editor; the post then shows the note's text, cached on the device for offline reading. KeepIt's NoteUI.newNote accepts a starting document; the TravelIt bridge gains createNote and readNote, and thumbnail() now also previews a note's first drawing or photo.
- The floating keyboard on iPad is an iPadOS setting (pinch it out, or drag it to the bottom edge); writing in KeepIt's full editor avoids the small story box.

## TravelIt plan as day pages; lighter map saving (Nov 2026)
- Plan opens as day pages: each day fits the screen width (no sideways scrolling), with a thin bar showing the whole day (gaps, overlaps, now) and cards in time order that show attached photos and drawings large, notes, and linked KeepIt note text. Scrolling or touching never moves a stop; dragging on the timeline was removed.
- Cards edit in place (no dialog): start and length in 15-minute steps, day, type, priority, place, notes that save as you type, Done, photos, sketches and KeepIt items. Longer or later stops push only the following stops they would overlap (done stops are never moved); Undo restores the times. Add stop creates the stop after the day's last one and opens it for typing. Edit from Today opens the card on the Plan.
- Save this view offline downloads 7 km pieces without footpaths, driveways and parking aisles, shows progress on the map, reads each piece back before reporting it saved, outlines saved areas, and resumes after an interruption. Offline roads load only around the visible area. The earlier jump to KeepIt was most likely the iPad reloading after running out of memory on one large download.

## Clean suite frame (Nov 2026)
- Appearance defaults to a clean Light look (TravelIt's paper white and deep teal) with matching Dark and an Automatic option; Leather Journal and the other schemes stay selectable. The stored preference key moved to app_appearance_v2 so everyone starts on Light once.
- The suite controls in every app are now one small pair in the top-right corner: a cloud with a colored dot for the KeepIt connection (green synced, amber waiting, red needs attention; tap for details) and Apps (switch app, Appearance, OneDrive connection, notes). The separate LiveIt home button and the full-width phone row are gone; app headers reserve the corner at every width.
- TravelIt follows the chosen Light/Dark/Automatic appearance, and its trip-file status is a quiet dot beside the suite controls.

## TravelIt iPad timeline as a blog-like spread (Dec 2026)
- On iPad (and other wide screens) Plan opens as Timeline: each day is a full-screen spread and days sit side by side (swipe sideways, or tap a day chip; arrow keys work). A time line floats where the day needs it; each stop's words (time · length, title, place, notes as bullets) sit free on the page near their time, joined by a leader line, with its photos, sketches, KeepIt notes and website tiles (from the place's source link and links in notes) beside it.
- Smart fit: stops settle as close to their time as possible without touching (both sides of the line, nearest free height first); pictures run in a column when there is room and in a row on busy days; everything scales down together only as much as the day needs, and the arrangement is centred on the screen. Pictures stay at least about 100 px wide; more than four become a stacked collection that opens a gallery of all of them.
- Apple Pencil hover (or a pointer) over a stop, or a tap on its stretch of the time line, brings that stop, its pictures and its leader line forward and fades the rest.
- Tapping a stop edits it in a panel docked on the right; phones use Cards or List.
- The controls take one slim band: in Timeline the trip header folds away, the tabs are compact, and a single bar holds the day chips, the day in view (date, stops, Shift times, Add stop) and the view switch. Pictures are larger (about 170–260 px before fitting); website tiles are slimmer.

## TravelIt quick add on the phone, offline (Dec 2026)
- A round + button (bottom right, every trip tab) and "+ Note / photo" on each Today row open a one-hand sheet: pick the stop (defaults to the current or latest stop), type a note, take or choose photos, Save. Notes are added to the stop with the time (saved on the device and synced with the workspace when online).
- Photos go to a device outbox (IndexedDB travelit-outbox) and show at once on the stop (Today, Cards, Timeline, editor) marked "Waiting to upload"; the + button counts them. When online and connected to KeepIt they upload one by one, link to their stop, and leave the outbox; failures stay for the next try (on reconnect, on return to the app, every minute).

## ThinkIt Timeline pages (Dec 2026)
- New page type ⟶ Timeline in connected ThinkIt, in the TravelIt spread style: events float above and below one time line, nearest free height first, joined by leader lines; hollow markers, dashed when the date is uncertain (*), bars for spans. Pencil hover brings an event and its line forward. The layout engine is shared with the TravelIt timeline (partners/design/spread-layout.js).
- Dates are typed the way notes write them ("17th century", "Early 1900s*", "After 1935; by 1948*", "1913–21", "18 Jun 1955", "c. 1880") and ordered by what they mean. Three scales: Even (one step per event), To scale, and Compressed (long empty stretches cut and marked ⫽, with a Gaps slider).
- Eras split the timeline into pages (chips across the top: All plus one per era); each era page carries Why this era matters, Remember, Date notes (from * events) and Sources. Categories give each event its colour and the legend.
- Paste table takes rows copied from a spreadsheet (date, title, points, category, sources, era); categories are created as needed. Tap an event to edit it in a docked panel.
- Each event can carry free-text Notes (paragraphs) as well as Points; both always show in full. Busy pages shrink a little, then grow taller and scroll rather than hide anything. A Notes column in a pasted table fills them.
- Print A3 prints one landscape A3 sheet per era (or the whole timeline when there are no eras), at a larger size than on screen, with a page footer "01–05 of 30 events".
- TravelIt released as trips-11 for the shared layout engine.

## ThinkIt Timeline: large spreadsheets and dates before the common era (Dec 2026)
- Dates BCE/BC and CE/AD are read and ordered correctly ("10000–8000 BCE", "6th century BCE", "200 BCE–600 CE", "30–20 BCE", "70–80 CE", "AD 79"); the time line labels them (e.g. 4000 BCE … 1 CE … 2000 CE). Mixed spans such as "1580s–17th century", "1633–1640s" and "1830s–1860s" are read whole.
- Import reads a whole Excel (.xlsx) or CSV file: each sheet is recognised by its first row (Date · Title milestones, Era · Period eras, Key · Reference sources), others are skipped, and a summary shows what will come in before Import (or Replace / Add to an existing timeline). The workbook is read locally with TravelIt's bounded reader.
- Pasting rows still works and also takes a list of eras (Era · Period · Scope) and a source key (Key · Reference · URL); event rows naming an era that does not exist yet create it.
- Long eras continue over several pages ("Part 2 of 5", "continued") so every event keeps its notes; how many fit is measured from the events themselves. With eras and more than 24 events, the All page shows the eras (range, scope, number of milestones; tap to open).
- Print A3 continues long eras on further sheets the same way.

## ThinkIt Timeline: Fit spacing and a slimmer frame (Dec 2026)
- "Even" is now "Fit": events stay in date order on two tiers above and below the line, packed as close as their notes allow; the line's spacing is not uniform, and spare room is shared out evenly. Pages hold as many events as fit across (about six of the architecture workbook's on an iPad) and continue as parts. To scale and Compressed are unchanged.
- On Timeline pages ThinkIt's empty ribbon band is hidden, and the page chips became one pager (‹ era menu part ›), leaving the bar room for its controls.
- A swipe always settles on a whole page; the era menu jumps straight to a far page.


## Saved work survives updates (Dec 2026)
- New CI check `partners/connected/saved-work-survives.browser.mjs` (Chromium + WebKit): every dated folder in `fixtures/saved-work/` (files saved by that day's ThinkIt — all six page types including Timeline and Business Model Canvas — TravelIt and LiveIt) must open with the current code with nothing lost, also after opening the Timeline/Canvas editors and after a reload from device storage. `contract.json` freezes the browser databases, stores and storage names that hold saved work: a release may add, never rename, remove or downgrade. Add a new dated folder whenever a file format changes; never edit old ones.
- Fixed: a KeepIt open or sync arriving while ThinkIt was still committing a project change could flag a false save conflict and stop further saving until reload (caught by the new check about half the time). KeepIt's open/capture now wait for the change to finish.
- Timeline limits raised (3,000 milestones, 40 points, 20,000-character notes …) and never silently applied: an import or paste that goes past one says so.
- The connected host asks the browser to keep the site's storage persistent (one grant covers KeepIt, ThinkIt, LiveIt and TravelIt).

## TravelIt: spreadsheet import on My trips (Dec 2026)
- Fixed "Enter valid start and end dates." when importing a trip workbook whose Activity sheet has a title banner above the header row: the importer took the banner as the header, found no Date column and passed empty dates on. The header is now the opening row naming the most known columns; dateless day-heading/note rows are skipped (and reported); a sheet with no dates gets a clear message.
- Column names people actually use are read: Details / contingency (notes), Estimated cost (₱) / Confirmed paid (₱), Reservation / service with Date(s) like "05–06 Dec" (check-in/out in the trip's year), Map link / Coordinate source URL, Trip Summary "Date / metric · Plan / value · Status / instruction". Tour costs count as Activities. Synthetic test workbook `tests/trip-workbook-variants.py`. TravelIt released as trips-12.
- Plan timeline: each day now reads like a line of text — stops in time order, alternating above and below the line, packed as close as their words allow, the line's hours placed by the stops rather than a uniform clock. A day with more than fits across wraps onto further lines (page scrolls down) instead of piling up in one tall column. On busy days pictures and links sit under the words as compact chips. New CI check `partners/connected/travelit-busy-day.browser.mjs` (synthetic 14-stop day).

- Budget tripled on import: total lines under the cost list (TOTAL PLANNED, CONFIRMED PAID, REMAINING PROVISION — =SUM formulas with no category) were imported as costs, so the Cagayan trip showed ₱290,691 planned instead of ₱96,897. Such lines are now left out and the import says so. TravelIt released as trips-13.
- Nothing from a trip is fixed once imported: Trip details now edits the time zone (used for Today and "now") and the trip notes; places can be re-classified (kind, stage: Idea/Wishlist/Planned/Visited) and deleted (stops and bookings keep their details and simply stop pointing at it). Import now keeps what it used to drop: place address, contact and hours (in the place's notes), booking amounts and links, and the "Review & Decisions" and "Sources" sheets (in the trip notes, shown on Today). No trip-specific text is built into the app. TravelIt released as trips-14.

## TravelIt: trip information package (Dec 2026)
- Trip details → "Trip package (PDF)", and a "PDF" button on each day of the Plan: one print-ready document saved as a PDF from the print sheet (Share → Save to Files on iPad/iPhone). Parts can be chosen: cover with days at a glance (hours, stops, highlights, where you stay), bookings (dates, status, reference, amount, notes), trip notes, a page per day (every stop with time, end, type, place with coordinates, full notes, tappable links, tick boxes, tonight's stay, planned spend), places and contacts, budget (by category and every cost), packing checklist. One day only, or the whole trip; A4, US Letter or A5. Pure builder `js/trip-package.js`; unit test plus browser check in `travelit-busy-day.browser.mjs`. TravelIt released as trips-15.
- Trip package now makes a real PDF file (pdfmake, vendored under `vendor/pdfmake` with PROVENANCE.json, loaded on first use and kept for offline): inside the Home Screen app the print sheet never opened, so "Make PDF" appeared to do nothing. The file is saved into the KeepIt library (when connected) and a "PDF ready" panel offers Share or save to Files, Open, or Print instead. TravelIt released as trips-16.
- Trip map: pins carry their names where there is room (right, left, above or below, never covering another pin or label), and pins that would overlap fan out in a ring with a thin line back to the real spot; recomputed on every zoom and pan.

## TravelIt trip package drawn like the app (trips-17)
- The PDF is now drawn with jsPDF (vendored, MIT) and Roboto (Apache-2.0) in landscape: an overview page with a street map (OpenStreetMap tiles, or a to-scale drawing offline) and numbered, named pins; each day as the app's timeline (cards above and below the time line, coloured by type, wrapping onto more lines, scaled down so a busy day fits where possible); "Things to bring" as a checklist; a budget page with totals, category bars and an itemised table; bookings, places and trip notes. Paper: A4, A3 or US Letter. pdfmake removed.
- Each day now always fits on one page: cards shrink a little, long notes are shortened ("+N more in the app"), then photos and link chips go, and only then is text drawn smaller. The overview map prints the OpenStreetMap street map as an image; offline it draws the roads saved on the device (clipped to the map), and falls back to pins only when neither exists.

## ThinkIt: sketch with Apple Pencil, it becomes the diagram
- Flowcharts, mind maps and org charts: the Pencil draws, a finger still pans, zooms, selects and moves. A drawn box, rounded box, circle, diamond or slanted box becomes the matching shape at the drawn size, with its label box open for Scribble or typing. A line between shapes connects them (in trees, the second goes under the first, never in a loop); a line out of a shape adds the next one. Scribble over shapes or connectors to remove them; circle shapes to select them; Pencil tap selects, two taps edit the label. Two-finger tap undoes, three-finger tap redoes; hovering the Pencil shows where ink lands. A "Sketch" switch turns it off. Recogniser: thinkit/ae77075fb58b3483a94b/assets/sketch-shapes.js (pure, unit-tested with hand-drawn-like strokes); wiring: sketch-diagram.js through window.ThinkItSketchHost, so every change goes through transact() (saved and undoable).
- Pencil bar (bottom left of the canvas): Shapes, Pen, Highlight, Erase, colours, Hide ink, ? guide, on/off. Pen and highlighter ink is pressure-sensitive and kept with the page (page.sketchInk, validated on open), undoable, hidden or shown per device. In Shapes: a curved line makes a curved connector; a connector from a decision opens its label; a small V at a connector end adds an arrowhead; two Pencil taps on a connector edit its label.
- Outline view: in the WBS column, → indents, ← outdents, ^ between rows inserts a row (name box ready for handwriting), a line across a row deletes it. Swimlanes: drag an activity into another lane to change its responsible person. Timeline: drag an event's dot along the line; a live label shows the new date (to scale: where it lands; evenly spaced: between its new neighbours); two-finger tap undoes the move.
- A short guide opens the first time the Pencil touches ThinkIt and from the ? button; drawing again puts it away.
- Pen and highlighter ink is included in SVG and PNG exports and the print sheet (the sheet grows to hold it); hidden ink stays out.

## ThinkIt Pencil fixes after first iPad use (Dec 2026)
- The Pencil no longer always draws: the editor's handles (connector ends, bend, resize) work with it, and pressing and holding still on a shape picks it up to move; held near a connector's end, that end can be dropped on another shape. Sketched connectors keep the normal right-angled route unless clearly bowed.
- Safari scrolled the Swimlanes, Outline and Timeline panels under a moving Pencil, cancelling drags and marks (simulated tests never scroll). Pencil touches there now don't scroll (fingers still do), and a finger can drag after pressing and holding.
- Swimlanes: one compact row of controls; notes and warnings fold under a Notes button so the lanes get the screen.
- Editable after creation: a shape's kind can be changed in Properties (Shape menu) or by drawing the new shape over it with the Pencil (words, size and connections stay); resize corners, connector end and bend handles work with the Pencil; taps on a shape's small buttons press them while strokes starting there still draw. A browser test covers each edit.
- Drawing is no longer interrupted: sketched shapes and connectors are not selected and no label box opens (tap twice to type); pen taps make dots and never select; a Pencil touch on the canvas never starts Safari's text selection / Copy-Look Up menu. Writing inside a shape stays as handwriting attached to it (moves and resizes with it, prints with it); a scribble removes a shape only when it covers a good part of it, so zigzag letters are safe.
- More room: slimmer top bar and tools row; diagram tabs, Diagram / Outline / Swimlanes and the levels picker share one row (canvas starts about 105 px higher at iPad size).
- Recognition rebuilt: a closed stroke is read by how near it comes to each corner of its box, whether the sides lean while top and bottom stay level (Input / Output) or everything tilts alike (a tilted box), how flat top and bottom run, and whether the bottom waves. New: annotation (cut corner) and document (wavy bottom) in one stroke; second strokes inside a box make a subprocess (side line), database (curve across the top) or document (wave along the bottom). Tested on 3,900 sloppier synthetic strokes (97.6% right; boxes 98%, slanted 97%).

## 2026-12-13 · LiveIt connects to other calendars (KI-060)
- **Outlook (personal Microsoft account):** sign in from LiveIt › Calendar › Calendars…. Events appear in their own colour, refresh when LiveIt opens and every 5 minutes while open, and change only when the owner edits, adds or deletes one (deletes ask first). They are shown, never copied into LiveIt records.
- **Google Calendar:** works once the owner pastes a Google OAuth client ID (setup guide in the dialog; redirect `/auth/google/`). Browser-only Google sign-in lasts about an hour, then needs Reconnect.
- **Work Microsoft 365:** separate sign-in through `/auth/work/`; needs the Azure app to allow organisational accounts and that redirect added. The employer's IT may still require admin approval.
- **iCloud / anything else:** Apple offers no web access, so calendar files (.ics) import into Personal/Work (duplicates skipped) and LiveIt events export as .ics.
- Signing in for a calendar no longer opens the OneDrive dialog on return. No background sync (iPad web apps can't).
- Tests: `partners/liveit/tests/calendar-ics.test.mjs`, `partners/design/liveit-calendars.browser.mjs` (simulated Outlook/Google).

## 2026-12-13 · FundIt, first version (KI-061)
Built from FundIt_Handover v1.0 as a fifth suite app at `/partners/fundit/app/`, reached from the Apps menu.
- **Engine** (`engine.mjs`, pure): integer minor units; balanced, immutable journals with reversals; accounts (cash, bank, e-wallet, credit, loan, held-for-others); income sources with expected vs received; bills with effective-dated versions, idempotent occurrences, unknown amounts/schedules kept unresolved; pay plans (draft → approved → partly paid → paid → closed) with priorities, shortfalls never dropped, monthly budgets, recipient transfer packages with explicit rounding, locked paid lines on revision; card statements with arithmetic check; repayment check that never claims compliance without a minimum; avalanche/snowball estimates; daily forecast; CSV import with duplicate detection; passphrase-locked backups (AES-GCM, PBKDF2).
- **Storage**: IndexedDB on the device (last 30 versions kept), synced as one workspace file in KeepIt / FundIt through the shared app-files sync; conflicting versions are kept for review, never overwritten.
- **LiveIt**: bill names and due dates (never amounts) appear on the LiveIt calendar in Personal; can be turned off in FundIt settings.
- Tests: `partners/fundit/tests/engine.test.mjs` (handover T01–T17, T20–T25 and fixtures), `partners/design/fundit.browser.mjs`, FundIt two-device step in `partners/connected/liveit-calendar.browser.mjs`.
- Not yet: funds/insurance/assets/scenarios (P1), investments/retirement/tax (P2), receipt attachments from KeepIt, loan schedules, app lock (native app), encrypted KeepIt copy (the OneDrive copy is in the owner's own account, unencrypted).

## 2026-12-14 · FundIt accounts, income setup and exchange rates (KI-062)
- Bank accounts have a kind (Savings, Current, Time deposit). Time deposits are not counted as spendable cash.
- New account type "Money owed to me" (collectible), separate from "Money I hold for someone". Lending and collecting are transfers, never income or spending.
- The account form shows only the fields that fit the type, with matching wording (e.g. "Amount you owe on the card today"; credit limit only for cards).
- "Set up income" opens the income form and can create its account inline, instead of jumping to the account form.
- Exchange rates update automatically (Frankfurter, daily when online, codes only sent); "Use my own rate" overrides per currency.
- Status wording: an empty FundIt with nothing in KeepIt now says it will save once something is added. App name kept clear of iPad window controls.

## 2026-12-14 · FundIt budgets, dashboard and assets (KI-063)
- Budgets screen: a monthly budget per spending category, changed from a month onward (earlier months keep theirs). Every expense in a budgeted category counts against it and draws down the money pay plans set aside for it; refunds and reversals give it back. Budget lines in plans say "used as you spend" instead of "Mark paid". Budgets no longer clutter the Bills list.
- Home is a dashboard: net worth, cash on hand, free to spend, spent this month; budget bars (over budget in red with "Over by"), net worth by month end, income vs spending (6 months), cash ahead (60 days, low point). Hover values, "Show as table" for each chart, amounts blur with Hide amounts.
- Property, vehicles and other assets: estimated value, optional linked loan (e.g. condo + mortgage) showing your share; "Update value" is a revaluation that changes net worth but is never income or spending. Assets are not spendable cash.

## 2026-12-14 · FundIt documents and key terms (KI-064)
- Every account (loans, cards, property, vehicles, banks) and every bill or commitment (insurance, contracts) has a "Documents and key terms" panel.
- Documents stay in KeepIt: "Attach from KeepIt" links an existing note or file; "Add a file" saves a new file into KeepIt and links it; "Open" opens it in KeepIt; "Unlink" removes only the link. Uses the same KeepIt link bridge as LiveIt and TravelIt (`liveit-keepit-links.mjs`, consumer `fundit`).
- Key facts (rate, term, insurer, policy number last digits, coverage…) and key dates (maturity, renewal, repricing…) are typed in with suggestions per type. Long digit strings are refused. Key dates show on Home (next 60 days) and on the LiveIt calendar as "Label: Name" (no amounts).

## 2026-12-14 · KeepIt document scanner (KI-065)
- Add > Scan document (and a Scan button beside Camera on iPad). Take a photo, or choose photos; KeepIt finds the page corners, shows them over the photo, and lets you drag each corner with a magnifier (arrow keys nudge). Find edges / Whole photo / Retake.
- Keep scan straightens the page (perspective correction, true page proportions from the camera geometry), whitens paper and removes shadows. Looks: Colour (default), Greyscale, Black & white, Original. Rotate, Crop again, Delete page, Add page; new pages keep the last look.
- Save makes one PDF (or a JPEG for a single page) named "Scan YYYY-MM-DD HH.MM" and hands it to the usual KeepIt save sheet (title, category, tags), then the upload queue. Processing is on the device; no photo leaves it except the saved file into KeepIt.
- Files: `partners/connected/document-scan-engine.mjs` (detection, warp, clean-up, PDF), `document-scanner.mjs` (screen). Tests: `document-scan-engine.test.mjs` (synthetic photos), `document-scanner.browser.mjs`, and a scan-to-library step in `keepit-write-beside.browser.mjs`.
- Not yet: live edge tracking in the camera view with automatic capture (uses the iPad camera app's photo), and searchable text (OCR) in the PDF.

## 2026-12-14 · Scanner live camera with automatic capture (KI-066)
- On iPad, Scan opens a live camera view inside the scanner. The page is outlined as you aim; the outline firms up as the page holds still, and after about a second it is taken automatically, straightened and added. Show the next page (or lift it out of view and put the next one down) to keep going; the same page is not taken twice. Done goes to the review screen.
- Auto button turns automatic capture off; the round shutter takes the picture by hand. With no page in view, the shutter opens the corner editor.
- Camera app and Photos remain for full-resolution photos. If camera access is refused or unavailable, the scanner says so and offers Use Camera app.
- The camera is released while adjusting corners, on Done/Save/Cancel, and while KeepIt is in the background (restarted on return).
- Test: `partners/connected/document-scanner-live.browser.mjs` (simulated camera stream; Chromium and WebKit).

## 2026-12-14 · FundIt: edit accounts after creating them (KI-067)
- Each account has **Edit**: name, kind (savings/current/time deposit; property/vehicle/other), bank or provider, last four digits, credit limit, owner, and the loan linked to a property can change any time.
- **Starting balance** and its date can be corrected. The old opening entry is reversed and the new one recorded; later entries are untouched, and the correction shows in the account's history.
- Type changes are always allowed between cash, bank and e-wallet. Other type changes, and currency changes, are allowed only while the account has no entries besides its starting balance (otherwise its history would change meaning); the form explains this and offers "add a new account and archive this one".
- Archived accounts (already listed under Archived) can now be **Restored**.
- Engine: `updateAccount`, `restoreAccount`, `openingOf`, `accountHasActivity`, `accountEditLimits`. Tests: 5 engine tests; FundIt browser test edits Payroll, checks the card's locked type, archives and restores.

## 2026-12-14 · FundIt: funding rules, kept set-aside money and payment safeguards (KI-068)
From the FundIt developer recommendations v1.1 (accepted items; acceptance tests AT-01–05, 07, 11, 13–15, 19, 26 implemented with synthetic data).
- **Funding rule per bill** (separate from its due date): all from the pay that covers the due date (default, existing behaviour), or spread over the last N paydays before it is due (equal shares, or set percentages; integer amounts, remainder on the last payday). A missed payday catches up in the next plan. Plan lines say "Part 1 of 2 toward ₱8,000 due …".
- **Twice-a-month pay** schedule (e.g. 15th and last day), February and year-end safe. Home lists your incomes with **Stop**, and **Set up another income** is always available.
- **Set-aside money survives closing a plan.** Closing asks, per unpaid line, keep set aside (default for bills still due) or release; extras, rounding and finished months' budgets are released. Carried lines show "kept set aside after closing" with **Release**. Later plans show "Already set aside in earlier plans" and don't fund it twice; monthly budgets are funded once.
- **Payments use set-aside money wherever it is** (this plan, other open plans, carried lines), so one 8,000 payment settles a bill funded 4,000 + 4,000. Paying a bill from Bills (outside a plan) uses its set-aside money too, so nothing stays locked for a paid bill and the next plan counts it once. Set-aside money for a bill that is fully paid or skipped is no longer counted.
- **Caps:** marking paid is limited to what was set aside (and what the bill still needs); more needs "This is an extra payment". A draft line can't be given more than it needs.
- **Must be paid in full** bills are never part-funded: all of it or nothing, with the gap listed.
- **Who it is for vs who receives the money** on each bill ("for" / "send to"); transfers group by who receives the money. Accounts and people on a bill can now be changed.
- **End date review:** an instalment past its end date shows on Home and the bill until you confirm it is finished (unpaid amounts must be paid, skipped or confirmed settled elsewhere).
- Fixed: New pay plan could miss your next payday (read paydays from the wrong copy) and default to 14 days.
- Fixed (from KI-067, before publishing): account "Restore" clashed with "Restore a backup".
- Not done yet: Excel import of the Bills workbook (needs the workbook), custody vs external support choice, gross pay/deductions, per-school-day amounts, sinking funds and scenarios (P1/P2).

## 2026-12-14 · FundIt: import a financial profile from an Excel workbook (KI-069)
- Settings → **Import a FundIt workbook…** reads an .xlsx on the device (nothing uploaded), shows what would be added per sheet with a note for every row, and adds nothing until **Import**. Importing the same workbook again adds nothing (each record keeps its workbook ID); differences are reported, not overwritten.
- Format "fundit-import" v1 (blank template: Settings → Download the blank template; `partners/fundit/app/FundIt-import-template.xlsx`, with a "How to fill" sheet and drop-down lists). Sheets: Manifest (format, version, currency, as_of), Accounts, People, Income, Bills, Budgets; Review is for notes and ignored. Codes, not screen wording; IDs link rows; include = 0 keeps a row in the workbook without importing it.
- Nothing is invented: a bill without a first due date imports as "when due not known"; unknown frequency stays unresolved; an account without a balance starts at zero with a reminder to set it; links to accounts or people that are not imported are dropped with a note. Invalid codes, amounts, dates, duplicate IDs and unknown references are rejected row by row; a wrong format, version or currency stops the import.
- Reader (`xlsx-read.mjs`): values only (formulas never evaluated), size and expansion limits, only the needed workbook parts.
- Also: budgets can be spread over the month's paydays (funding "split"); new categories are created on import.
- Tests: `partners/fundit/tests/profile-import.test.mjs` with the synthetic `profile-sample.xlsx`; FundIt browser test imports it twice through the screen.
- The owner's own workbook was reformatted into this format as private sample input and is not in the repository.

## 2026-12-14 · FundIt: lessons from the earlier personal budget workbook (KI-070)
- **Accounts with a job:** an account can say what it is for (e.g. Bill payments, Daily expenses, Emergency fund). Each pay plan lists **Money to move into your accounts**: lines paid from an account other than the one your pay lands in, grouped by that account, with **Record moved** (a transfer, never spending; counted once per plan). Budgets can name the account they are paid from (import column paid_from).
- **Needs / wants / savings and debt:** each spending category has a kind (built-in categories start with sensible defaults; change in Settings → Categories). Reports show spending by kind with its share of income, and **An average month**: commitments by kind against expected pay, and by the account that pays them.
- **Subcategories:** one level (e.g. Utilities › Electricity). Pickers show "Main › Sub"; Reports add subcategories into their main category with the breakdown underneath.
- **Loan schedules:** a loan can carry its yearly rate and usual monthly payment. The loan page shows an estimated payoff date, interest still to pay and the next 12 payments (reducing balance; marked as an estimate). Paying a loan from a plan or from Bills splits interest (spending) from principal (off the balance) when the rate is known; Add payment suggests this month's interest.
- **Depreciation:** an asset can carry years of life and an end value. FundIt suggests the straight-line value and changes it only when you tap **Use this value** (net worth only, never spending).
- Import format v1 additions: Categories sheet (category, main_category, group), Accounts purpose / rate_pct / monthly_payment / life_years / end_value, Budgets paid_from, categories written "Main › Sub". A built-in category's group is filled in from the workbook only if you never chose one.
- Budget lines in plans now carry their month, e.g. "Food budget (Jan)".
- Tests: 5 engine tests; import tests extended; FundIt browser test covers the loan estimate, depreciation note, category kinds, Reports and money to move.

## 2026-12-15 · FundIt: Start over (KI-071)

- **Start over** in Settings empties FundIt (accounts, people, bills, budgets, pay plans, entries) but keeps currency, time zone and rates. You type START OVER to confirm, and the sheet offers a locked backup first.
- It saves as a new version of the same FundIt, so a connected KeepIt copy is replaced by the empty one on the next sync, instead of the old data coming back. The data from before is kept in Settings → Earlier versions on this device (last 30 saves).
- "Remove FundIt from this device" is unchanged: it deletes the local copy only.
- Tests: engine test for startOver; new browser test partners/design/fundit-start-over.browser.mjs (import → start over → empty → import again adds everything again → earlier version restores the data with its pay plan). Set IMPORT_WORKBOOK=<path> to try your own workbook privately; it prints the results and asserts nothing about them.

## 2026-12-15 · FundIt: graphical dashboard (KI-072)

- Home now leads with graphics: **Your month** (donut of a month's pay: needs, wants, savings and debt, left over; a red note when commitments exceed pay), **Each payday** (stacked bars of what each of the next 6 paydays covers, with the pay as a marker and +/− above each bar), **Where it goes** (bars by main category), **Cash ahead** (area line, lowest point marked), **Budgets this month** (rings). Net worth and Income and spending charts appear once there is history to show, instead of empty charts.
- Colours follow the data-viz palette (blue, orange, aqua; validated light and dark); every chart has hover values and a table view; Hide amounts blurs them.
- Getting started moves below the dashboard once accounts exist.
- Engine: paydayLoads, monthlyOverview().mains. Forecast fix: today's expected pay counts before today's bills (it warned "cash runs out" on payday).
- Revised the same day (owner feedback): one-screen Home on iPad landscape. Four tiles at the top (free to spend, next payday and what is left after its bills, left each month, net worth). Below them: **Where your pay goes** (donut of the six largest categories plus "everything else" and "left over", with what is left in the middle), **Paydays** (green is covered, gold is left, red is short), **Cash, next 60 days**, **Due soon** (14 days), **Budgets** rings (or what is owed on cards and loans). Colours come from FundIt's own green-and-gold family: forest, slate, terracotta, teal, gold, plum. They pass the colour-blind check in light and dark when slices have gaps and labels. Net worth and income-and-spending history moved to Reports. Portrait and phone sizes stack the same cards.

## 2026-12-15 · FundIt on iPhone: tab bar and quick add (KI-073)

- Phone layout (up to 700 px wide): the sidebar becomes a bottom tab bar: Home, Pay plans, a large **+** in thumb reach, Bills, More (all other sections). The header keeps the name, a sync dot and an eye icon for Hide amounts. Forms rise from the bottom with a full-width button.
- **Quick add** replaces the long entry form behind Add expense / Add income / Transfer and the + button. The amount comes first, on the number pad. Then one tap each for category and account (most used first; the last account is preselected; a category is preselected only once you have used one), an optional note, and Today / Yesterday / Other day. Spent, Received and Moved are tabs at the top. The full form (card or loan payment, refund, someone paid for me) is one tap away.
- `#add` opens quick add directly, for a Home Screen shortcut.
- Tests: new partners/design/fundit-phone.browser.mjs (iPhone-sized; Chromium locally, WebKit in CI); the FundIt test now adds its expenses through quick add.

## 2026-12-15 · FundIt: editing made easy, loan ends, cutoff payments, quarterly and set dates, cards (KI-074)

Owner feedback after importing his workbook: loans have an end, card payments were missing, cutoff splits were wrong, bills must be easy to amend, and some bills are quarterly.
- **Edit any bill in one form**: Edit on every row of Bills and at the top of each bill page. Name, amount, how often, due day, end, category and accounts are all in the same place; extras sit under More options. A change to the amount or schedule starts with the next unpaid payment by default (or from a chosen date). Payments made or set aside keep their amounts, and the bill's history stays. Name, category, accounts and people change at once, without a new version.
- **Ends**: a last payment date, or the number of payments left (FundIt works out the date). Shown on the bill page ("5 payments left"), with Set end / Change, and as "until <month>" in the list. Due dates after the end disappear; paid ones stay. Engine: setObligationEnd, paymentsLeft, endAfterPayments, nextOpenDue.
- **Schedules**: Twice a month (two chosen days), Every few months, Quarterly, Yearly, and On set dates (a list of dates, new). Quarterly, yearly and every-few-months bills are set aside a little every payday until due by default (months × paydays a month, e.g. quarterly = 6).
- **Cards**: a card imported without a balance shows "balance not set" and is left out of net worth. The Net worth tile names it, never a made-up zero. Its payment appears in Bills ("From card statements"), and Due soon lists cards still waiting for a statement.
- **Pay from Home**: every Due soon row has a Pay button.
- **Correct an entry**: plain expenses, income and transfers have Edit in Activity (the original is reversed on its own date and the corrected one recorded). Bill payments keep Reverse only, so the bill stays right.
- Import format: Bills second_due_day (twice a month) and due_dates (set dates), frequency dates. A blank opening_balance means "balance not set". Template and synthetic sample regenerated.
- Tests: engine (ends, unknown balance), import (twice a month, quarterly, set dates, blank balance); new partners/design/fundit-edit.browser.mjs; existing FundIt tests updated for More options and the new list rows.

## 2026-12-15 · FundIt: budgets are category totals; budgets spread over paydays; bill changes skipped every other month; sync conflict choice (KI-075)

The owner entered monthly budgets matching his bills (Housing 19,000 = mortgage, Food 16,000 = grocery bills, …). Home then showed −₱99,907 left a month and loaded everything onto the month-end payday.
- **Double counting.** Budgets were added on top of the bills in the same category. Now a budget is the category's total, bills included. Pay plans, payday charts and "left each month" count only what the bills leave (max of budget and bills per category). Engine: budgetBills, refreshBudgetTopUps (occurrence amountMinor = budget − that month's bills; budgetMinor keeps the full budget), monthlyOverview, budgetVsActual billsMinor/extraMinor.
- **One cutoff.** Budgets made on the Budgets page were funded all at once before month-end. Now they are split over every payday in the month by default, and existing ones are converted once on open (settings.budgetsSpread). AT-01 (funded once) still holds when that is chosen explicitly.
- **Budgets page.** New "Bills in it" column. Under each budget: "+₱X for other spending", "just the bills", or in red "bills alone are ₱X more". The explanation says a budget is the total.
- **Bug: changing a bill updated only every other future due date.** reviseObligation removed items from the list it was walking, so alternate months kept the old amount (e.g. SSS 3,800 → 5,000 would apply to every second month). Fixed. Workspaces saved with it are repaired once on open (settings.occurrencesHealed): unpaid, unfunded due dates not on the version in force are regenerated.
- **Export data (JSON)** in Settings (readable, unlocked, with a warning). Restore accepts it too.
- **Sync conflict.** "KeepIt has a newer or conflicting version…" gave no clear way out. Now the files panel offers **Keep this device's version** (saves on top; the other stays in KeepIt's history) or **Use the version from KeepIt** (this device's copy kept as a recovery copy). The choice stays until made.
- Owner workbook (private): the gasoline budget moved to its own "Transport › Fuel" subcategory so it is not mixed with Transport bills.
- Tests: engine (budget totals and top-ups, one-time conversions, every-month revise); sync unit (conflict choice); browser edit test (Budgets page Bills column, JSON export).

### Same day, revised after owner review: Monthly plan (replaces the "budget is the total" approach above)

The owner found "budget = total including bills" strange. Reviewed Quicken Simplifi (Spending Plan: income − bills − planned spending − goals = left; a transaction linked to a bill counts under Bills, never again under the category), Monarch (fixed / non-monthly / flexible, non-monthly turned into a monthly set-aside) and YNAB (non-monthly broken into monthly cost; card purchases are spending, card payments are transfers). Accounting: only loan interest is an expense; principal reduces the liability.
- **Monthly plan** replaces the Budgets page (nav "Monthly plan"): Income − Bills − Non-monthly set-asides − Flexible spending = Left this month, with a stacked bar. Then Income (expected, received), Bills this month by category (Pay, loan/card/savings tags, card payments waiting for a statement), Non-monthly bills (quarterly, yearly, every few months, set dates) as a monthly set-aside with next due date, bills whose schedule is not known, and Flexible spending.
- **Flexible amount** is the only thing typed per category: spending that is not a bill. Bills are never subtracted from it or added to it. A bill payment counts against its bill and never against the flexible amount (flexibleSpending excludes journals that settled a bill). The category's bills are shown beside it, for context only.
- Loan and card payments are shown as cash out that pays down what you owe, not expenses (by the account they pay into, or a debt/loan category until that account exists).
- One-time conversion of budgets typed as totals: flexible = budget − that category's monthly bills; a zero result ends the budget. Recorded in settings.flexibleConverted and shown once on the Monthly plan. New workspaces skip it (flags set at creation).
- If FundIt's records start part-way through a month, the plan says so, since earlier bills that month are not included.
- Home: the "Budgets" card is now "Flexible spending". (Owner workbook adjustments are kept private.)
- Engine: monthPlan, isNonMonthly, flexibleSpending, billPaymentJournals. The top-up subtraction is removed. Tests updated (engine, browser: Monthly plan sections, non-monthly per month, flexible save).

## 2026-12-15 · FundIt: one Plan, by pay period (KI-076)

The owner found two plans for one month (Pay plans by cutoff, Monthly plan by calendar month) confusing, along with the draft → approve → close process and money "kept set aside after closing" that had to be released by hand. A written redesign plan was approved before building; this is its Phase 1.
- **One Plan page** replaces Pay plans and Monthly plan. A month is shown as its pay periods, each running from one payday to the day before the next: the pay that comes in (Mark received), a "Send to {person}" line that groups every bill paid through one person with a single **Mark sent**, bills with **Pay**, Saving up (this period's share of a quarterly or yearly bill), Spending money, and "Left from this pay" or "Short". The month line is exactly its periods added together.
- **Any way of being paid.** Paydays come from the user's own income schedules: twice a month on any two days, monthly, every two weeks, weekly, several incomes. With no regular income (a business, irregular earnings), or when chosen in Settings → How to plan, the period is the calendar month and irregular bills are saved up over the months before they are due. Nothing is specific to one user.
- **No process.** Nothing to draft, approve or close. A bill falls in the period of the last payday on or before its due date (split funding still spreads it). ⋯ on a bill: move to the next pay period (and put it back), change the amount this time, skip this time, edit the bill.
- **Set aside is worked out, not stored**: unpaid shares of bills up to today. Old pay plans stay readable as history only; their reservations no longer hold money.
- Phone: plan rows use a flexible layout so buttons never wrap under the date; long names shorten.
- Engine: hasScheduledIncome, planMode, planSlots, payPeriods, planMonth, setAsideNow, moveToNextPeriod, resetPlanDate, payTogether. New engine tests (plan-periods.test.mjs, made-up data). Browser tests updated for the Plan page, plus fundit-plan.browser.mjs: iPad and iPhone sizes, each everyday task in three taps or fewer.
- Fresh-eyes review fixes, same day:
  - The Plan opens on the month of the pay period that contains today (from the 1st until the month's first payday that is still last month's period), so the current pay is always shown; spending money stays editable there.
  - Pay by pay, quarterly, yearly and every-few-months bills are saved up by default: an equal share from each payday since the previous due date (as by-month planning already did).
  - Bills due before the first known payday are not piled onto it; bills due before the records start (earliest opening balance) are not counted as unpaid or set aside.
  - "Send to" shows what Mark sent will actually record (the unpaid amount), and says when part is already paid.
  - Home's "This pay" and "Left this month" come from the Plan, so both pages show the same figures.
  - Wording follows the planning mode ("next month" when planning by calendar month); a bill moved past its due date says "paid late"; leftover "budgets" wording replaced; buttons say whom or which pay they are for; plan names wrap to two lines on phones.
  - New engine tests for each of these.

## 2026-12-15 · LiveIt: handwritten notebook notes; status-bar blur over the note bar (KI-077)

The owner asked for a handwritten mode for meetings: a traditional notebook (write only on pages), individual A5 pages by default, notebook and planner page styles including his own named styles, and several pages per note, with quick switching between writing and drawing.
- **Write by hand** in the add menu starts a notebook note: one blank page in the last paper style used (A5 ruled at first), a title filled in with the date, and no keyboard. A note whose body is only notebook pages always opens in the notebook; typed notes are unchanged.
- **Writing:** pen (pressure-sensitive), highlighter, eraser (removes whole strokes) and straight line, five ink colours plus any colour, three sizes, undo and redo (also ⌘Z / ⇧⌘Z). Apple Pencil writes; fingers scroll, unless "Finger" drawing is turned on (on by default on phones). A resting palm does not scroll while the Pencil writes.
- **Pages:** add a page (in the current page's style), a page overview to go to, reorder or delete pages, page numbers, and "Whole page" to see a full page at once. Only pages near the screen keep pixels, so long notebooks stay light.
- **Paper:** blank, ruled, ruled with margin, grid, dots, Cornell notes, to-do list, meeting notes (attendees, notes, actions with owner and due), daily planner (hours 07:00–20:00, priorities, to do, notes), weekly planner and monthly calendar. Dated pages print the date chosen; the week starts on the device's locale's first day. Sizes A5, A4, A6, B5, Letter.
- **Named styles:** line spacing, margin line, space at top, columns, date line, colours and paper tint, saved by name on the device and reusable; each page keeps its full style, so notebooks look the same on every device.
- **Storage:** each page is a PNG figure in the note (alt "KeepIt notebook page.png"), so it shows in the reader, exports and older versions of the app. The page's paper and strokes (millimetres, 0.01 mm) travel inside the PNG in a private chunk ("kiNb") with a checksum, so pages stay editable. Saving, drafts, sync and history use the existing note path unchanged.
- **Status bar:** iPadOS 26 and later blur the strip under the status bar unless a solid bar is attached to the top; the note's top bar is now that attached bar. Needs checking on a device (the test browsers do not draw the system blur).
- Tests: notebook unit test (page format, refusal of damaged data, style bounds); notebook browser test at iPad and iPhone sizes (writing, erasing, undo, pages, planner page, named style, reorder, exact round trip); handwritten note end to end in the note editor (menu, no keyboard, autosave on close, reopen, typed notes unchanged).
- Fresh-eyes review fixes, same day:
  - A page is marked saved only once its picture matches its ink; if making the picture fails (iPad low on memory) the last good picture is kept and the page is saved next time. Saves run one after another, and reading the pages also updates the device draft.
  - A page without a readable ink record is kept exactly as saved (view only, its own proportions), never redrawn or replaced; pages are capped at 20,000 strokes.
  - Palm rejection: while a stroke is drawn, no touch anywhere in the notebook scrolls; after a Pencil has been used, fingers never ink, and the Pencil takes over from a palm's stroke. With finger drawing on, two fingers scroll.
  - Escape closes an open panel, not the note. Erase-then-undo restores strokes in their original order. New pages carry today's date. Week ranges across a year end show both years. Pages also save when the app is put away (pagehide).
  - Status-bar rule now pads the note bar below the status bar and leaves full-screen mode alone.
- Apple Pencil Pro, same day (what Safari gives web apps): hover shows a dot the size and colour of the nib where the pencil will land (when Safari reports hover); pressure and tilt shape the pen; a new fountain pen has a broad nib that is wide across and thin along the stroke, its angle following the barrel roll where Safari reports it (Pointer Events "twist", still experimental in WebKit), otherwise the pencil's tilt direction, otherwise 45°. Tapping the tool in use returns to the previous one (one-tap pen ⇄ eraser), standing in for squeeze and double-tap, which, like haptics, Safari does not pass to web apps. Synthetic pointer events with no coalesced samples are drawn instead of dropped.
- Follow-up: "Write by hand" was only in the Drafts & pending notes screen, so the owner could not find it. It is now in the Add menu, right after "Write a note", with a test through the real menu.

## 2026-12-15 · LiveIt notebook: drawing tools and sharpness (KI-078)

The owner found handwritten pages pixelated and asked for the sketchbook's kind of tools in Write by hand, with good fine tuning: pencil, technical pen, marker, highlighter, eraser, fountain pen, blender, ruler and area select.
- **Sharpness:** pages are saved at 300 dpi (400 as an option in Pages) instead of 200. Ink is kept as lines in millimetres and drawn again at the zoom in use: pinch with two fingers or use − / + to zoom (50–600 %); zoomed pages are redrawn from the lines for the visible part, within a memory budget, so writing stays sharp. Pen-like strokes are one filled outline (pressure-shaped edges, round ends), smooth at any magnification with no beading.
- **Tools:** pencil (paper grain fixed to the page, pressure darkens, tilt shades wider and lighter), technical pen (constant width), fountain pen (broad nib: fixed angle or following the Pencil's roll or tilt; thick–thin contrast), marker (no darkening where a stroke crosses itself), highlighter (sits behind the writing), blender (smudges ink softly), eraser (only what it touches, or whole strokes), ruler (move, turn with snapping to 15°, double-tap for 90°; ink started just outside an edge runs straight along it), select (lasso or rectangle; move, resize, turn, recolour, duplicate, copy, cut, paste, delete).
- **Fine tuning:** size and opacity (or strength) in the toolbar; Tune per tool: smoothing, pressure response, pressure curve, taper, tilt shading, grain, nib angle, contrast, eraser and select modes, with a live sample stroke and reset. Settings are kept on the device.
- Ink and paper are separate layers, so erasing and blending never touch the paper. Strokes from the first notebook version still open and draw.
- Tests: page format with the new tools; browser test at iPad and iPhone sizes for each tool (pressure, tilt, nib roll, partial and whole erasing, blending, ruler straightness, select and move, zoom sharpness, settings kept, 300 dpi pages).

## 2026-12-16 · Journal phase 1: layers, landscape and more page sizes (KI-079)

Plan approved by the owner: the sketchbook and Write by hand become one "Journal" on the notebook engine (pages, paper per page, layers, one set of tools, a PDF from the library beside the page). Phase 1:
- **Layers on every page:** a new page has Sketch (below) and Writing (above); add, rename, hide, opacity, the twelve blend modes, reorder, duplicate, merge down (asks first when a blend mode would be lost), copy and paste a layer, delete; every change is one undo step. Drawing, erasing, blending, the whole-stroke eraser and select act on the layer in use only. Each layer is its own canvas on screen (opacity and blend as CSS) and is combined the same way when the page is saved. Drawing on a hidden layer is refused with a message.
- **Pictures on layers:** pages can hold pictures in millimetres on a layer (for PDF captures and old sketchbook layers that were pixels), drawn under that layer's strokes.
- **Paper:** A3 and Legal added to A4, A5, A6, B5, Letter; portrait or landscape per page and in named styles.
- Pages saved before layers open with one layer holding all their strokes.
- Tests: layer order and the layer in use, erasing on one layer leaving another untouched, hide, blend, add, merge with its confirmation, undo, landscape.
- Journal phase 2, same day: **PDF beside the page.** Any PDF from the KeepIt library (or this device, with "+ Library" to add it) opens beside the pages on iPad and above them on a phone, and can be switched at any time ("Switch"); it is tied to no page or Journal. Recent PDFs are listed first, with a search box; the last page read in each PDF is remembered on the device. Page number box, zoom, swap sides, a draggable (and keyboard) divider, close. Pages are drawn sharply for the current zoom and only near the screen. **Capture** a region of the PDF onto the page in use, on the layer in use, at its real size (fitted to the page if larger), rendered at 300 dpi with white made see-through so it sits on the paper like ink; Select now moves, resizes, copies, pastes and deletes pictures as well as strokes. The Journal now scrolls its own pages inside the note (needed for the side-by-side pane).
- Journal phase 3, same day: **one editor everywhere.** The Add menu has a single "Journal" item in place of "Sketchbook page" and "Write by hand"; new Journals are titled "Journal · date". "Write beside" on a library PDF starts a Journal with that PDF beside its pages. "Draw" in a typed note opens the Journal's tools on one page of blank paper (paper limited to blank, ruled, grid and dots; no page list); the drawing goes into the note as before, with the PDF caption when one was beside it, and opens again with its layers. Drawings saved by the earlier sketchbook are converted when opened: pixels to millimetres, Pen/Pencil/Marker/Highlighter/Straight line/Eraser to their Journal tools with the old default strengths, layers with name, visibility, opacity and blend, painted layers kept as page-sized pictures, and the paper guide and spacing. A plain picture opened for drawing becomes the lowest layer's picture. The earlier sketchbook editor is no longer reachable from the app; its own tests still run until it is removed.
- Tests: Add menu shows only Journal; Journal title; Write beside opens a Journal with the PDF and saves; typed-note Draw (one page, no planner papers, grid, PDF caption, Edit drawing reopens); an old sketch with a hidden multiply layer opens with both layers and saves back as a Journal page; conversion unit test.
- Review fixes, same day: old sketches without a saved resolution convert at the resolution the sketchbook used (not half size); a photo that was drawn on gets its own bottom "Photo" layer so old eraser and highlighter strokes don't touch it; very large or long pages are scaled to fit the 20–600 mm page limits so they stay editable after saving; a page with its own size keeps it when only its paper is changed; paper chosen in a drawing no longer changes the Journal's default; deleting a page holding only pictures asks first; the drawing window prepares its page before opening (no dead buttons while a picture loads) and its header wraps on a phone with safe-area padding. Tests now check the reopened drawing's layers and ink, the saved Write-beside page's stroke, a paper change keeping the size, and conversions without resolution, with a photo and with a very long page.

## KI-080 · Journal polish from first use on iPad (Dec 16, 2026)
- Ink drawn as the sweep of its nib (no holes or notches where a stroke doubles back, one even tone per stroke); highlighter has a flat chisel tip, marker a firm rounded tip; widths eased over neighbouring points. Pencil laid in a few even pressure tones with paper grain, without dark beads. The stroke being written is drawn incrementally so long strokes don't lag.
- Guides: ruler, set square and protractor. The pencil never moves a guide; ink started on or just outside an edge runs along it (round along the protractor's arc). Fingers move and turn guides.
- PDF capture: a resting hand can't start or spoil a capture once the pencil is used; a hint shows while capturing; the capture lands in view, selected. Page-number box no longer stretches across the reader.
- Selection: ↻ handle more visible, Turn left/right 90° buttons, pictures now turn too (saved as rot). Selection bar no longer covers the handle.
- Insert a picture (Photos, camera, Files), scaled to at most 2400 px. Toolbar wraps instead of scrolling sideways; Finger renamed "Draw with finger".
- Review fixes: a pencil drag on the PDF in capture mode no longer scrolls it on iPad (stylus touches cancelled while capturing); a set square or protractor stays what it is when the page changes; a hand on a guide while the pencil writes doesn't move it; pencil tone shapes are cached and extended as the stroke is written, and large offscreen buffers are released after exports; a cancelled picture choice leaves nothing behind, and pictures aren't added to a hidden layer.

## KI-081 · Journal lag on iPad (Dec 16, 2026)
- Cause: autosave redrew the whole page at 300 dpi on the main thread 1.5 s after each stroke (about 140 ms on a full page in desktop Chromium, more on iPad), often while the next stroke was being written; zoomed-in scrolling redrew every stroke of the page in one go.
- Autosave now waits for a 2.5 s pause with the pencil up, saves light drafts (150 dpi; every stroke is inside), draws them in slices and gives up if writing resumes. Saving, closing, leaving the app and the library Save path make full-quality pages again.
- Zoomed in: only ink near the visible part is drawn, and scrolling past the drawn part redraws in slices on fresh canvases swapped in when ready. The stroke preview canvas is kept between strokes instead of made per stroke.
- Review fixes: leaving the app also re-saves draft-only pages at full quality, and a draft still being drawn gives way at once; a background redraw is dropped when the zoom changes or the page goes out of range; zoomed drawing keeps a wider margin round each stroke; the stroke preview is redrawn in full if its canvas is resized mid-stroke; a cancelled selection drag leaves no preview behind.

## KI-082 · Journal colour palette (Dec 16, 2026)
- A 25-colour palette (greys, strong colours, soft tints, earth tones, quiet blues and greens) under "All colours", with names for screen readers and an Other colour picker. Quick colours on the toolbar: six for pens, five stronger ones for the see-through highlighter. Pens start in charcoal, the highlighter in gold; tools still on the old starting colours move to the new ones, chosen colours are kept.

## KI-083 · Journal and PDF fixes from iPad use (Dec 16, 2026)
- Pictures (Insert picture, PDF captures, pictures in old sketches) came out blank in the app: they were loaded with fetch() of data: URLs, which the app's security policy (connect-src) blocks. Now decoded directly. The notebook test page carries the same policy so this can't hide again.
- Ruler: with the ruler out, a line started anywhere runs straight in the ruler's direction (on or near an edge it still runs along the edge).
- Pencil: graphite on a paper tooth (fine seamless height map, a little fibre); pressure decides how deep it reaches (light touch speckles the high points, firm fills the valleys, some paper always shows); a denser core and a speckled fringe so edges break up into the grain. The paper is prepared while the Journal opens.
- KeepIt PDF viewer (ui03-reader, now ui03-reader-a9afaf3e8720.js): pinch and pan together keep the spot between the fingers under them; the sharp re-draw lands in the same place and snaps to Fit page / Fit width when close; pages are drawn off-screen and swapped in (no blank flash); double-tap zooms in on a spot and back; trackpad pinch and Ctrl+scroll zoom about the pointer; Safari's own page zoom is kept out. New test keepit-pdf-pinch.
- Review fixes: the ruler's straight edge applies to drawing tools only (not the eraser or blender); in full screen the viewer controls alone handle trackpad pinch; wheel zoom respects line/page scrolling and moves gently; new PDF pages replace the old canvases instead of being copied (no doubled memory); a pinch that ends while a page is drawing waits for it instead of snapping back; the live pencil preview draws only the core (fringe on lift); pencil tile cache smaller and freed.

## KI-084 · Journal pencil froze the app on iPad (Dec 18, 2026)
- Cause: the pencil drew each stroke through three off-screen canvases the size of the stroke on screen, with up to twelve full passes, and the preview redrew the whole stroke every frame: 43–95 ms a frame on desktop when zoomed in, and large canvas memory, enough to freeze Safari on iPad.
- Now: within a stroke the graphite specks are solid (pressure sets how much of the paper tooth they cover), so nothing doubles up where tones meet; the stroke gets its strength from how hard it was pressed, as one layer, so shading still builds up over earlier strokes. While writing only the new part is added (about 1 ms a frame; the preview canvas carries the strength); a finished stroke is drawn once through one canvas of at most about 2.5 million pixels, released when large. Moving a selection redraws at most once a frame. The paper tooth is prepared without a full sort.

## KI-085 · Watercolour painting in the Journal (Dec 20, 2026)
- Request: a watercolour brush and a way to mix and blend colours like real paint.
- Now: a Watercolour brush paints on a paint layer (one is made at the bottom of the page, under the writing, the first time; more can be added from Layers). Paint is kept as pixels at about 200 dpi and saved inside the page as a PNG; ink stays as strokes and never goes on a paint layer (pens, pictures and pasting move to the nearest ink layer).
- Mixing follows pigment, not light: Kubelka–Munk mixing adapted from spectral.js (MIT, © 2023 Ronald van Wijnen), averaged to 12 bands (within 13/255 of the full model). Blue into wet yellow makes green.
- Wet and dry: paper stays wet about four seconds. Paint dropped into a wet wash mixes in, blooms and spreads; on dry paint it glazes on top with a crisp edge. Within one stroke the wash stays even; pigment settles in the paper grain (Granulation in Tune) and gathers at the rim as it settles.
- On a paint layer the Eraser lifts paint and the Blender re-wets and softens it so colours run together. Undo takes off one stroke at a time (only the changed 64-pixel tiles are kept). Paint layers cannot be merged or copied into ink layers; duplicating one copies its paint.
- Speed: under 1 ms per 25 px of brush travel at a 10 mm brush on desktop Chromium.
- Test: partners/connected/keepit-watercolour.browser.mjs (synthetic strokes only).

## KI-086 · Journal looked dated (Dec 20, 2026)
- Request: the interface looked old-fashioned, like Windows 95; it should look modern, with modern icons. Journal first; chosen style: dark studio.
- Now: while a Journal is open its window becomes a dark studio. The chrome is dark so the paper and colours stand out, with a teal accent. Tools sit in rounded groups, and the active tool is a filled teal tile. All emoji and text glyphs are replaced with one set of line icons drawn for KeepIt (24 px grid, 1.75 px stroke). Sliders are slim; colour swatches show a ring when chosen. Panels (Tune, Layers, Pages, Paper, colours, PDF list) and the selection bar are frosted dark cards. The PDF pane header is one row.
- Phones: the toolbar is one row that scrolls sideways, giving the page most of the screen. On iPad in landscape, every tool stays visible without scrolling.
- Accessible names and tooltips are unchanged, so every button still announces its action.

## KI-087 · LiveIt calendar: non-working days at a glance (Dec 20, 2026)
- Request: non-working days should be clear at a glance, with colour coding, in colours that match the app (muted, not saturated).
- Now: each day says what kind of day it is. Days off (weekends by default) get a quiet tint from the app's own ground colour. Regular holidays get a soft blush with a filled dot; special non-working days get a soft sand tint with a ring; the special working day is named but stays a working day. Holiday names show in the day. Today has a filled circle. A legend sits under the grid. The tints mix with each appearance's own surface colour, so they suit every scheme, light or dark. The sidebar month shows the same tints.
- Order inside a day: the date and the kind of day first, then all-day and multi-day items, then timed items in time order with their start time, then tasks due, then "+N more". The day view opens with the kind of day; the counters moved below the schedule. The week view names its weekdays.
- Days off… sets the working days (any of Mon–Sun) and whether Philippine holidays show. Both are saved in this browser.
- Holiday data: 2026 (Proclamation No. 1006) and 2027 (Proclamation No. 1427). Eid'l Fitr and Eid'l Adha are added only once proclaimed.
- Test: partners/design/liveit-days-off.browser.mjs (synthetic events only).
## KI-088 · Journal: toolbar too tall, watercolour mixing ugly, quick tool switching (Dec 21, 2026)
- Reported on iPad: the header, two toolbar rows and the title row took about a quarter of the screen. Watercolour mixing looked blotchy, with dotted texture and rings. Asked for: squeeze the pencil to show tools, two-finger tap to undo, three-finger tap to redo, and calibrated technical-pen widths (0.3, 0.5, 0.8, 1.2 mm).
- Toolbar: the title now sits in the header bar, and the tools fit in one row on an iPad in landscape. Opacity, strength and paint load moved into Tune. Zoom, whole page and finger drawing moved behind the zoom % button. The page count opens Pages.
- Technical pen: four calibrated widths, 0.3, 0.5, 0.8 and 1.2 mm, one tap each, on the toolbar and in the quick tools. Any other saved width snaps to the nearest one.
- Gestures: a two-finger tap undoes and a three-finger tap redoes (with a short "Undo"/"Redo" note). A pinch only zooms once the fingers clearly spread or close, so a tap does not change the zoom. Touching and holding a finger still for half a second opens the quick tools under it: every tool, its colours and the pen widths. Safari does not pass the Apple Pencil Pro's squeeze to web pages (only native apps get it), so the hold stands in for it until the native app.
- Watercolour: each spot is worked out from the paper as it was before the stroke, so overlapping dabs leave no pattern. Granulation is now gentle patches about 2 mm across rather than pixel specks. Paint is kept at about 280 dpi. While the paper is wet, paint keeps flowing between wet neighbours, so colours dropped into each other melt together. The darker rim forms once the whole wet patch dries, so washes that met while wet dry as one. Screen updates are snapped to whole pixels.
- Tests: partners/connected/keepit-journal-shortcuts.browser.mjs (multi-touch through the DevTools protocol; Chromium) and a smoothness check in the watercolour test.

## KI-089 · PDF beside the Journal could not be zoomed by hand (Dec 22, 2026)
- Reported on iPad: in split view the PDF could not be pinch-zoomed. A PDF with mixed page sizes showed its smaller pages too small to read.
- Now: every page fits the pane's width at 100%, whatever its paper size. Pinching with two fingers over the PDF zooms the PDF (from 50% to 600%) around the fingers; the Journal page keeps its own zoom. A finger double-tap zooms in on that spot (250%) or back to the page width. On a Mac, ctrl/⌘ + scroll or a trackpad pinch zooms. − and + still work. A zoomed page scrolls in both directions. Whole pages are kept at most 8 MP; zoomed in further, the part on screen is redrawn at full screen sharpness, so small print stays crisp. The pencil still captures, and fingers scroll.
- Test: partners/connected/keepit-journal-pdf-zoom.browser.mjs (synthetic mixed-size PDF; real multi-touch through the DevTools protocol; Chromium).

## KI-090 · Turn PDF pages beside the Journal (Dec 22, 2026)
- Request: rotate PDF pages whose content is set sideways or upside down.
- Now: the turn button in the PDF bar turns the page you are on, or every page, a quarter turn left or right. Turned pages fit the pane like any other page. Zoom, sharp redraw and Capture all follow the turned page. Turns are remembered for PDFs from the library.
- Test: partners/connected/keepit-journal-pdf-zoom.browser.mjs (turn one, turn all, remembered after reopening).

## KI-091 · TravelIt timeline bars were not to scale (Dec 26, 2026)
- Reported with an imported day of 15 stops: bar lengths did not match their times. A 2-hour stop showed as a short stub, while 30-minute stops ran long, and hour marks were unevenly spaced. Cause: the time line's spacing followed the boxes (each stop's start was placed where its box packed), and times between stops were stretched to fit.
- Now: each day has one continuous time line, running from its first stop to its last, in true time. An hour is the same length everywhere, so each bar's length is its duration and gaps show as gaps. Stops float above and below the line, each as close to its start as the others allow, stacking outward on a busy day. Each stop is tied to its start by a leader line (the same placement as ThinkIt's Timeline, partners/design/spread-layout.js). Sizes shrink together, down to 80%, only as much as the day needs; a very busy day may scroll a little. Hour marks are every hour, or every 2–3 hours when the scale is tight.
- The trip PDF (PDF button) draws each day the same way: one true-time line, with cards stacked above and below and leader lines, and the whole day on one page. Notes are trimmed ("+N more in the app") and cards shrink only as much as a full day needs. There are no more "continued" pages.
- trips-app.js is loaded as ?v=trips-18 so iPads pick up the change.
- Test: partners/connected/travelit-trips.browser.mjs now checks one continuous line per day, one scale for every bar and evenly spaced hour marks (the old layout fails it).

## KI-092 · KeepIt notes with many photos would not save on iPhone (Dec 28, 2026)

- **Report:** A note with 58 photos made an iPhone 17 hot. Save showed nothing, then "Draft not saved: Attempt to get a record from database without an in-progress transaction".
- **Cause:** On every change (each keystroke), the draft save checked every picture and copied each one into memory at once, all of them together on WebKit, before storing the draft. With 58 full-size photos that is hundreds of MB per change, so Safari's storage gave up. The photos were kept at full size, so a 58-photo note was also 200–400 MB to save and upload.
- **Fix:**
  - A draft save now looks up which pictures are already stored on the device by key alone. It checks and stores only new pictures, one at a time, each in its own small step. Typing in a note with many photos no longer touches the photos.
  - Photos are shrunk as they are added, to about 2,500 px on the long side. Proportions are kept: width and height use the same scale, nothing is stretched or cropped, and the photo stays upright. Small photos, GIFs and anything that can't be decoded are kept as they are.
  - Settings, under Photos in notes, can keep full-size originals instead.
  - Adding several photos shows "Adding image 3 of 58…".
- **Test:** `partners/connected/keepit-photo-size.browser.mjs`. The old draft save fails it ("typing in a note with 40 pictures stores none of them again").
- **Follow-up (same day):** with the first fix live, adding 58 photos at once got to 54 and then showed "Draft not saved: Attempt to iterate a cursor that doesn't exist". Safari's storage had failed under memory pressure. Changes:
  - **Storage recovery:** if Safari's storage fails mid-save, the draft save reopens it and tries again (up to twice).
  - **No cursors:** stored pictures are found by direct count, plus a list of what this device already stored.
  - **One save at a time:** changes that arrive while a save is running are saved together as the newest version, instead of one queued save per photo.
  - **Lower memory:** each full-size photo is let go before the next is shrunk. Photos further down a note are only decoded when scrolled near.
  - **Test:** a simulated storage failure during a save now recovers.

## KI-093 · Finding and opening a PDF beside the Journal (Dec 28, 2026)

- **Report:** the PDF list can't be searched efficiently when there may be thousands of PDFs. Choosing a PDF closed the list and nothing seemed to happen.
- **Cause, opening:** a library PDF is fetched from OneDrive before it shows, which can take many seconds for a large manual. Nothing appeared until it was ready, and a failure was only written in the Journal's status line, where the next "Draft saved on this device" replaced it.
- **Cause, finding:** the list was every PDF by name, centred, and search matched only the exact text in order.
- **Opening now:**
  - The PDF pane opens straight away with the PDF's name, its size, and how long it has been getting it.
  - If it can't open, the pane says why and offers Try again or Choose another PDF.
  - The page number box waits until the PDF is ready.
- **Finding now:**
  - Every word typed must appear in the name, tags or type, in any order and any case. Accents and `- _ .` are ignored, so "glass schittich manual" finds "2007-Schitich-Glass-Construction-Manual".
  - Best matches come first: the start of the name, then the start of a word, and recently opened PDFs rank a little higher. Matched words are highlighted.
  - Each row shows size, date, type and tags. A count says "23 of 1,248 PDFs match".
  - Only 50 rows are drawn, with Show more. Enter opens the top match.
  - With nothing typed, the list shows Recent first, then the library sorted A–Z or newest first.
- **Test:** `partners/connected/keepit-journal-pdf-finder.browser.mjs`, using a synthetic library of 3,002 PDFs.

## KI-094 · ThinkIt mind map: topics stayed far from their parent after collapsing (Dec 29, 2026)

- **Report:** with a large mind map (586 topics), collapsing branches left the remaining topics where the fully expanded layout had put them, thousands of pixels from their parents. Auto-arrange also failed on big maps.
- **Cause:**
  - Expanding or collapsing only nudged overlapping topics; it never re-arranged.
  - The arrangement put every level in a fixed column across the workspace, by depth, ignoring each parent's real width. Wide topics collided, and "Apply arrangement" refused to run.
- **Fix:** a new layout (`mind-layout.js`) places every topic relative to its own parent.
  - A child sits one level gap beyond its parent's edge, centred on the parent.
  - Each branch reserves only the height its visible descendants need; collapsed branches take no room.
  - The central topic stays where it is.
  - Pinned topics stay put, and their children are arranged around them.
- **Expanding and collapsing:** this now re-arranges the map, so children appear beside their parent and gaps close. It's undone in one step, and **Organize mind map** has an option to turn it off.
- **Tests:**
  - `thinkit-mind-layout.test.mjs` uses a synthetic map of about 400 topics: no overlaps, children beside their parent, compact after collapsing.
  - `thinkit-mind-collapse.browser.mjs` checks collapse and expand in the app. The old code fails it.

## KI-095 · Bookmarks while reading a PDF, and a Journal beside it (Dec 30, 2026)

- **Request:** bookmark pages while reading a PDF, and bring up a Journal beside it.
- **Bookmarks:**
  - The reader has **🔖 Bookmark page**, which toggles a bookmark on the page being read, and **Bookmarks (n)**, which lists them by page. Tap one to go there; ✎ names it and ✕ removes it.
  - The PDF pane beside a Journal shows the same bookmarks (🔖 and Marks).
- **Sync:** bookmarks are kept on the device at once and synced through the KeepIt folder on OneDrive, in a `Bookmarks` folder beside the app folders.
  - Each device writes only its own files and never overwrites one.
  - Reading merges every device's newest file; the newest change of each bookmark wins, and removals reach the other devices.
  - Offline, or without a OneDrive folder, bookmarks stay on the device and sync later. The library catalog is unchanged.
- **Journal beside…** (it replaces "Write beside") offers Today's Journal, opening it or starting it; Journals this device opened lately; or a new Journal. The PDF opens beside it at the page being read.
- **Tests:**
  - `partners/connected/pdf-bookmarks.test.mjs`: two devices, simultaneous changes, removals, offline, bad files.
  - `keepit-write-beside.browser.mjs`: bookmark, name, go to, Journal beside at the page, the recent Journal offered again, and a second device seeing the bookmark through the fake OneDrive.
- **Follow-up (Dec 30, 2026):** GitHub's test run caught a real bug: a bookmark named or changed while a sync was reading the KeepIt folder could be put back to its older copy. The sync now reads the folder first and only then merges with the bookmarks as they are at that moment. While a change is still on its way, the status reads "Saving…", never "Synced". `pdf-bookmarks.test.mjs` covers both; the old code fails it.

## KI-096 · Reset for ThinkIt, TravelIt, FundIt and LiveIt; choose KeepIt's OneDrive folder (Dec 31, 2026)

- **Request:** a reset for every app except KeepIt, which works from its OneDrive repository. KeepIt should instead let you choose which folder to sync.
- **Where:** each app's **<App> files** panel now has **Reset…**, with two choices.
- **Reset this device:**
  - Clears only that app's data in this browser: its storage entries, its databases, KeepIt's device copies of its files, and its sync binding. The patterns are listed in `app-reset.mjs`.
  - KeepIt's library, sign-in, bookmarks, Journals and the other apps are never touched.
  - If the current work isn't saved in KeepIt, it offers to save first. Resetting anyway needs the app's name typed.
  - Saved work opens again from KeepIt.
- **Erase <App> work:**
  - Moves every saved file of that app in KeepIt to Trash, where it can be restored, then resets this device. TravelIt's offline maps are kept.
  - It needs "ERASE <APP>" typed, and stops without changing anything if another device changed a file.
  - For workspace apps (TravelIt, FundIt, LiveIt), new work then starts a fresh workspace file. A trashed workspace is still never resurrected, and two copies are never guessed between.
  - Other devices keep their own copy until they're reset.
- **KeepIt:** Settings → Storage has **Sync a different OneDrive folder…**, which opens the OneDrive folder browser directly.
- **Tests:**
  - `app-reset.test.mjs` checks which keys and databases each app may clear (never KeepIt's) and how the fresh workspace is found.
  - `app-repository-sync.test.mjs` checks the fresh workspace after an erase.
  - `app-reset.browser.mjs` checks a ThinkIt reset, reopening from KeepIt, the erase confirmations, Trash, and KeepIt's folder switch.
- **Simplified (Jan 1, 2027):** one **Reset apps** button in KeepIt **Settings → Apps on this device**, with one confirmation.
  - ThinkIt, TravelIt, FundIt and LiveIt start as if just installed on this device. KeepIt, its library, sign-in and OneDrive folder stay, and each app loads its saved work from the folder when opened, as on a first install.
  - If an app's first save hasn't finished, it's named first and Reset asks again.
  - The per-app Reset… and Erase choices in the files panels are gone.
  - Note from testing: a ThinkIt canvas edited a moment before a reset can reach KeepIt without its last edit. Give ThinkIt a few seconds after "Synced" (under investigation).
- **Personal data:** removed a personal name from a TravelIt test and a client project name from two release notes. The apps contain no personal data.

## KI-097 · ThinkIt still said "DiagramIt" (Jan 1, 2027)

- **Fix:** 38 user-facing texts in ThinkIt (menus, buttons, messages, help, page titles, export names) now say ThinkIt.
- **Unchanged, so existing work keeps opening:** the file format name `DIAGRAMIT` and old `.diagramit` storage keys are internal and stay. ThinkIt still opens older DiagramIt JSON files.
- **Cache:** scripts are reloaded with `?v=name-1`.


## KI-098 · Tests that failed at random (Jan 2, 2027)

18 failed runs reviewed. Causes and fixes:
- Journal notebook ("execution context destroyed", always at the old-drawing step) and other drawing-heavy checks: Chromium ran short of shared memory in the CI container (Docker's 64 MB default). The container now runs with `--ipc=host --init`, as Playwright advises; the notebook test names a browser crash if one still happens.
- ThinkIt Pencil sketch (label box did not open): the test sent a double tap as two separate browser calls, which on a slow machine could land more than ThinkIt's 450 ms double-tap window apart. Both taps are now sent in one step. The app itself is unchanged.
- Shared navigation (WebKit, a newly opened app window still loading after 20 s): waits for the page to load first, with 45 s for each step.
- TravelIt busy day and FundIt editing: already fixed (KI-091 and the fixed-clock change); the failures were on older branches or from the New Year date.
