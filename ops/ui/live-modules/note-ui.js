import { c as et, d as J, e as Y } from "./chunk-N6CLEFXZ.js";
import { a as at, b as rt } from "./chunk-6LFLTNM6.js";
import { c as it, d as st } from "./chunk-AK6V5RSI.js";
import { e as ot } from "./chunk-T64KGICL.js";
import { B as R, E as z, F as j, P as x } from "./chunk-3XLEL25X.js";
import { a as tt, b as $, d as q } from "./chunk-ZJV7P25W.js";
import { i as W, l as Z, m as Q, q as X, r as O } from "./chunk-G42SHEZJ.js";
import { b as G } from "./chunk-ZKN76T53.js";
import { mountOfflineControls } from "/partners/connected/offline-originals-ui.mjs";
function nt({ container: u, note: t, item: i }) {
  it();
  let e = document.createElement("div");
  e.className = "note-continuous", e.tabIndex = 0, e.setAttribute("role", "document"), e.setAttribute("aria-label", i.title);
  let s = document.createElement("article");
  s.className = "note-article keepit-document";
  let a = document.createElement("h1");
  a.className = "keepit-note-title", a.textContent = i.title;
  let d = at(t.document, t.assets, document, { lazyImages: true });
  return s.append(a, ...d.element.childNodes), e.append(s), u.append(e), { viewport: e, refresh() {
  }, destroy() {
    d.destroy(), e.remove();
  } };
}
var M = class {
  constructor({ workspace: t, draft: i, onState: e = () => {
  } }) {
    this.workspace = t, this.draft = structuredClone(i), this.revision = i.revision || 0, this.chain = Promise.resolve(), this.pending = 0, this.error = null, this.onState = e;
  }
  update(t) {
    return Object.assign(this.draft, structuredClone(t)), this.persist();
  }
  persist() {
    // KI-092: changes that arrive while a save is running (adding 58 photos, fast typing) are saved
    // together as the newest version, instead of one queued save per change.
    this.latest = structuredClone(this.draft);
    return this.pending++, this.notify(), this.chain = this.chain.then(async () => {
      let t = this.latest;
      this.latest = null;
      try {
        if (!t) return;
        let i = await this.workspace.saveDraft(t, this.revision);
        this.revision = i.revision, this.draft.revision = i.revision, this.error = null;
      } catch (i) {
        this.error = i, this.latest ??= t;
      } finally {
        this.pending--, this.notify();
      }
    }), this.chain;
  }
  async flush() {
    if (await this.persist(), this.error) throw this.error;
    return structuredClone(this.draft);
  }
  notify() {
    try {
      this.onState(this);
    } catch {
    }
  }
};
function pendingNoteStatus(job = {}, library) {
  if (job.pendingSourceUnavailable) return 'Pending edit needs recovery on this device';
  const target = library?.isCloud ? 'OneDrive' : 'the library';
  if (job.state === 'saving') return 'Saved on this device · Saving to ' + target + '…';
  if (!job.state || job.state === 'queued' || Number.isFinite(job.retryAt)) return 'Saved on this device · Waiting to sync to ' + target;
  return 'Saved on this device · Sync needs attention' + (job.error ? ' · ' + job.error : '');
}
function storedNoteStatus(library, verified = false) {
  if (library.isCloud && (library.readOnly || globalThis.navigator?.onLine === false || !verified)) return 'Last verified copy on this device';
  if (library.isCloud) return 'Verified synced to OneDrive';
  if (library.isFolder) return verified ? 'Saved in your folder · Verified' : 'Saved in your folder';
  return verified ? 'Saved on this device · Verified in KeepIt' : 'Saved on this device';
}
function _(u) {
  return u && (Number.isFinite(u.retryAt) || u.state === "queued" || u.state === "saving") ? "pending" : "attention";
}
var H = class {
  constructor({ session: t, workspace: i, library: e, target: s, isCurrent: a = () => true, canWrite: d = () => true, validate: n = () => {
  }, onState: c = () => {
  }, persistRebase: f = true, idleMs: h = 1200, schedule: v = setTimeout, cancel: l = clearTimeout }) {
    Object.assign(this, { session: t, workspace: i, library: e, target: s, isCurrent: a, canWrite: d, validate: n, onState: c, persistRebase: f, idleMs: h, schedule: (p, k) => v(p, k), cancel: (p) => l(p) }), this.disposed = false, this.running = null, this.timer = null, this.rebasing = false;
  }
  state(t) {
    return this.disposed || this.onState(t), t;
  }
  later(t = this.idleMs) {
    this.disposed || (this.cancel(this.timer), this.timer = this.schedule(() => {
      this.timer = null, this.flush();
    }, t));
  }
  localState(t) {
    if (!(this.disposed || this.rebasing)) {
      if (t.error) {
        this.state("Save needs attention \xB7 draft not saved: " + t.error.message);
        return;
      }
      this.state(t.pending ? "Saving on this device\u2026" : pendingNoteStatus(undefined,this.library)), t.pending || this.later();
    }
  }
  async flush() {
    if (!this.disposed) return this.running ? this.running : (this.cancel(this.timer), this.timer = null, this.running = this.step().catch((t) => (this.state((this.session.error?'Save needs attention · ':'Saved on this device · Sync needs attention · ')+t.message), ['NETWORK_UNKNOWN','AUTH_TIMEOUT','THROTTLED'].includes(t.code)&&this.later(5000), {state:'attention',error:t})).finally(() => {
      this.running = null;
    }), this.running);
  }
  async step(t = false) {
    if (await this.session.chain, this.session.error) throw this.session.error;
    if (!this.isCurrent() || !this.canWrite()) return this.state("Saved on this device \xB7 Reconnect the original KeepIt library"), this.later(15e3), { state: "pending" };
    let i = this.session.draft, e = (await this.workspace.jobs(this.target)).filter((l) => l.itemId === i.itemId), s = e.find((l) => l.state !== "saved");
    if (s) {
      if (await this.workspace.drain(this.target, this.library, { isCurrent: () => this.isCurrent() && this.canWrite() }), !this.isCurrent()) throw Error("Original library changed; local draft retained.");
      if (s = await this.workspace.db.operations.get(s.id), s && s.state !== "saved") {
        let l = _(s);
        return this.state(pendingNoteStatus(s,this.library)), l === "pending" && this.later(Math.max(1500, (s.retryAt || Date.now() + 1500) - Date.now())), { state: l, operationId: s.id };
      }
      e = (await this.workspace.jobs(this.target)).filter((l) => l.itemId === i.itemId);
    }
    let a = e.filter((l) => l.state === "saved" && l.draftId === i.id && l.item?.version > (i.baseItem?.version || 0)).sort((l, p) => p.item.version - l.item.version)[0];
    if (a) {
      let l = this.library.getItem ? await this.library.getItem(i.itemId) : await this.library.db.items.get(i.itemId);
      if (!l || l.trashedAt || l.version !== a.item.version || l.digest !== a.digest) throw Error("The note changed after this save. Both the native draft and pending source were retained for review.");
      let p = await this.library.original(l.id), k = await O(p), S = this.library.getItem ? await this.library.getItem(l.id) : await this.library.db.items.get(l.id);
      if (!S || S.version !== l.version || S.digest !== l.digest || await G(p) !== a.digest || !this.isCurrent()) throw Error("Native readback could not be verified. Local draft retained.");
      this.verifiedDigest = a.digest;
      let base = { baseItem: l, baseDocument: k.document, baseBlob: p };
      if (!this.persistRebase) Object.assign(this.session.draft, base);
      else {
        this.rebasing = true;
        try {
          if (await this.session.update(base), this.session.error) throw this.session.error;
        } finally {
          this.rebasing = false;
        }
      }
    }
    if (!this.isCurrent()) throw Error("Original library changed; local draft retained.");
    if (await this.session.chain, this.session.error) throw this.session.error;
    let d = structuredClone(this.session.draft);
    if (d.baseItem && JSON.stringify(W(d.document)) === JSON.stringify(W(d.baseDocument)) && JSON.stringify(x(d.values)) === JSON.stringify(x(d.baseItem))) return this.state(storedNoteStatus(this.library,this.verifiedDigest === d.baseItem.digest)), { state: "verified", itemId: d.itemId };
    if (t) return this.state(pendingNoteStatus(undefined,this.library)), this.later(), { state: "pending" };
    this.validate(d);
    let c;
    try {
      c = await this.workspace.prepare(d, { retainDraft: true });
    } catch (l) {
      if (/draft changed while preparing|already has a pending save/.test(l.message)) return this.later(), { state: "pending" };
      throw l;
    }
    this.state(pendingNoteStatus(undefined,this.library)), await this.workspace.drain(this.target, this.library, { isCurrent: () => this.isCurrent() && this.canWrite() });
    let h = await this.workspace.db.operations.get(c.id);
    if (h?.state === "saved") return this.step(true);
    let v = _(h);
    return this.state(pendingNoteStatus(h,this.library)), v === "pending" && this.later(Math.max(1500, (h?.retryAt || Date.now() + 1500) - Date.now())), { state: v, operationId: c.id };
  }
  dispose() {
    this.disposed = true, this.cancel(this.timer), this.timer = null;
  }
};
var ht = "keepit-note-display-v1", B = class {
  constructor(t) {
    try {
      this.storage = t ?? globalThis.localStorage;
    } catch {
    }
    let i;
    try {
      i = JSON.parse(this.storage?.getItem(ht) || "{}");
    } catch {
    }
    this.toolsHidden = i?.toolsHidden === true, this.detailsOpen = i?.detailsOpen === true;
  }
  set(t) {
    for (let i of ["toolsHidden", "detailsOpen"]) typeof t[i] == "boolean" && (this[i] = t[i]);
    try {
      this.storage?.setItem(ht, JSON.stringify({ toolsHidden: this.toolsHidden, detailsOpen: this.detailsOpen }));
    } catch {
    }
    return this;
  }
};
function dt(u, t) {
  if (u.defaultPrevented || u.isComposing || u.keyCode === 229) return null;
  let i = String(u.key || "").toLowerCase(), e = u.metaKey || u.ctrlKey;
  return i === "f1" ? "help" : !e || u.altKey ? null : !u.shiftKey && (i === "/" || u.code === "Slash") ? "help" : u.shiftKey && (u.code === "Comma" || i === "<" || i === ",") ? ["edit", "preview"].includes(t) ? "details" : null : t === "preview" && !u.shiftKey && i === "e" ? "edit" : t !== "edit" ? null : !u.shiftKey && i === "s" ? "save" : u.shiftKey && (u.code === "Backslash" || i === "|" || i === "\\") ? "tools" : i === "k" ? u.shiftKey ? "image" : "link" : u.shiftKey && i === "enter" ? "table" : null;
}
function lt(u = "") {
  let t = /Mac|iPhone|iPad/i.test(u) ? "\u2318" : "Ctrl";
  return [[`${t} S`, "Save note"], [`${t} Shift \\`, "Show / hide tools"], [`${t} Shift ,`, "Show / hide details"], [`${t} /`, "Keyboard shortcuts"], [`${t} Shift K`, "Insert image"], [`${t} Shift Return`, "Insert table"], [`${t} K`, "Insert link"], [`${t} B / I / U`, "Bold / italic / underline"], [`${t} Z / Shift Z`, "Undo / redo"], [`${t} Alt 1 / 2 / 3`, "Heading 1 / 2 / 3"], [`${t} Alt 0`, "Normal paragraph"], [`${t} Shift 7 / 8`, "Numbered / bullet list"], ["Return / Shift Return", "Enter formula; move down / up"], ["Tab / Shift Tab", "Next / previous table cell"], [`${t} E`, "Edit a saved note"], ["Escape", "Close a menu, help, or note"]];
}
function ct(u, t) {
  return { height: Number.isFinite(u?.height) && u.height > 0 ? u.height : t, top: Number.isFinite(u?.offsetTop) ? Math.max(0, u.offsetTop) : 0 };
}
var r = (u, t, i) => {
  let e = document.createElement(u);
  return t !== void 0 && (e.textContent = t), i && (e.className = i), e;
}, m = (u, t, i = "secondary") => {
  let e = r("button", u, i);
  return e.type = "button", e.onclick = () => {
    let s = e.closest("dialog"), a = e.closest(".note-command-menu");
    return a && (a.open = false), Promise.resolve().then(t).catch((d) => {
      let n = s?.querySelector(".note-status");
      n && (n.textContent = draftStatus(d.message), n.classList.add("error"));
    });
  }, e;
}, U = (u, t) => {
  let i = URL.createObjectURL(u), e = r("a");
  e.href = i, e.download = t, e.click(), setTimeout(() => URL.revokeObjectURL(i), 6e4);
}, ut = class {
  constructor({ workspace: t, getLibrary: i, getTarget: e, getSchema: s, getRecords: a, attachmentHooks: d, onChange: n, canWrite: c = () => true }) {
    Object.assign(this, { workspace: t, getLibrary: i, getTarget: e, getSchema: s, getRecords: a, attachmentHooks: d, onChange: n, canWrite: c }), this.display = new B(), this.dialog = r("dialog", void 0, "note-dialog"), this.dialog.setAttribute("aria-label", "KeepIt note"), this.dialog.addEventListener("cancel", (h) => {
      h.preventDefault(), !this.preparing && (this.fullscreen ? this.toggleFullscreen(false) : this.close().catch((v) => this.error(v)));
    }), this.dialog.addEventListener("keydown", (h) => this.handleKey(h), true), document.body.append(this.dialog), this.saveChain = Promise.resolve(), this.autosavePending = 0, this.mode = null, document.addEventListener("visibilitychange", () => {
      document.visibilityState === "hidden" && this.mode === "edit" && Promise.resolve(this.flush?.()).then(() => this.nativeAutosave?.flush());
    });
  }
  error(t) {
    this.status.textContent = draftStatus(t.message || String(t)), this.status.classList.add("error");
  }
  targetCheck() {
    if (this.getLibrary() !== this.library) throw new Error("The selected library changed. Your draft remains attached to its original library.");
  }
  cleanup() {
    this.nativeAutosave?.dispose(), this.nativeAutosave = null, this.loadSerial = (this.loadSerial || 0) + 1, this.editToken = null, this.session = null, this.editor?.destroy(), this.editor = null, this.viewer?.destroy(), this.viewer = null, this.fieldEditor?.dispose(), this.fieldEditor = null, this.viewportCleanup?.(), this.viewportCleanup = null, this.mode = null, this.historical = false, this.help = null, this.metadataPanel = null, this.setMetadata = null, this.setTools = null, this.saveButton = null, this.editButton = null, this.dialog.classList.remove("note-fullscreen"), this.fullscreen = false;
  }
  shell(t) {
    this.cleanup(), this.dialog.dataset.mode = "menu", this.dialog.replaceChildren(), this.head = r("header", void 0, "note-head"), this.heading = r("h2", t), this.status = r("p", "", "note-status"), this.status.setAttribute("role", "status");
    let i = r("div", void 0, "note-heading");
    i.append(this.heading, this.status), this.actions = r("div", void 0, "note-actions"), this.overflow = r("details", void 0, "note-command-menu");
    let e = r("summary", "\u22EF");
    e.title = "More note actions", e.setAttribute("aria-label", "More note actions"), this.overflowPanel = r("div", void 0, "note-command-panel"), this.overflow.append(e, this.overflowPanel), this.exit = m("Close", () => this.close(), "note-exit"), this.head.append(i, this.actions, this.overflow, this.exit), this.body = r("section", void 0, "note-body"), this.dialog.append(this.head, this.body), this.dialog.open || this.dialog.showModal(), this.watchViewport();
  }
  handleKey(t) {
    if (t.isComposing || t.keyCode === 229) return;
    let i = this.help && !this.help.hidden;
    if (i && t.key === "Tab") {
      t.preventDefault(), t.stopPropagation(), this.help.querySelector("button").focus();
      return;
    }
    if (t.key === "Escape") {
      if (i) {
        t.preventDefault(), t.stopPropagation(), this.showHelp(false);
        return;
      }
      if (this.overflow?.open || this.editor?.closePanels()) {
        t.preventDefault(), t.stopPropagation(), this.overflow.open = false, this.editor?.focus();
        return;
      }
    }
    let e = dt(t, this.mode);
    if (e && (t.preventDefault(), t.stopPropagation(), !(this.preparing || this.mode === "edit" && !this.editor && e !== "help"))) {
      if (e === "help") {
        this.showHelp(!i);
        return;
      }
      i || (e === "save" ? this.saveButton?.click() : e === "edit" ? this.editButton?.click() : e === "tools" ? this.setTools?.(!this.display.toolsHidden) : e === "details" ? this.setMetadata?.(this.metadataPanel.hidden) : e === "image" ? this.editor?.insertImage() : e === "table" ? this.editor?.insertTable() : e === "link" && this.editor?.insertLink(), e === "tools" && this.editor?.focus(), e === "details" && !this.metadataPanel.hidden && this.metadataPanel.querySelector("select,input,a,button")?.focus());
    }
  }
  showHelp(t) {
    if (!this.help) {
      this.help = r("section", void 0, "note-help-panel"), this.help.setAttribute("role", "dialog"), this.help.setAttribute("aria-label", "Note keyboard shortcuts");
      let i = r("div", void 0, "note-help-head");
      i.append(r("h3", "Keyboard shortcuts"), m("Close", () => this.showHelp(false))), this.help.append(i);
      let e = r("dl");
      for (let [s, a] of lt(navigator.platform)) e.append(r("dt", s), r("dd", a));
      this.help.append(e), this.dialog.append(this.help);
    }
    this.help.hidden = !t, t ? (this.helpReturnFocus = document.activeElement, this.help.querySelector("button").focus()) : this.helpReturnFocus?.isConnected && this.helpReturnFocus.focus();
  }
  headerControls({ tools: t = false, details: i = false } = {}) {
    t && (this.toolsButton = m("Tools", () => {
      this.setTools?.(!this.display.toolsHidden), this.editor?.focus();
    }), this.toolsButton.title = "Show / hide tools (\u2318 Shift \\)", this.toolsButton.setAttribute("aria-keyshortcuts", "Meta+Shift+Backslash Control+Shift+Backslash"), this.actions.append(this.toolsButton)), i && (this.detailsButton = m("Details", () => this.setMetadata?.(this.metadataPanel.hidden)), this.detailsButton.title = "Details and tags (\u2318 Shift ,)", this.detailsButton.setAttribute("aria-keyshortcuts", "Meta+Shift+Comma Control+Shift+Comma"), this.actions.append(this.detailsButton));
    let e = m("?", () => this.showHelp(!this.help || this.help.hidden), "secondary note-help-trigger");
    e.title = "Keyboard shortcuts (\u2318 /)", e.setAttribute("aria-label", "Keyboard shortcuts"), this.actions.append(e);
  }
  async menu() {
    if (this.library = this.getLibrary(), !this.library) throw new Error("Choose your library first.");
    this.target = await this.getTarget(), this.shell("Add to KeepIt"), this.mode = "menu", this.dialog.dataset.mode = this.mode, this.body.append(m("Write a note", () => {
      this.newNote().catch((e) => this.error(e));
    }, "primary"), m("Journal", () => {
      this.newNote({ handwritten: true }).catch((e) => this.error(e));
    }, "primary"));
    let t = await this.workspace.drafts(this.target), i = (await this.workspace.jobs(this.target)).filter((e) => e.state !== "saved");
    if (t.length) {
      this.body.append(r("h3", "Recoverable drafts"));
      for (let e of t.sort((s, a) => a.updatedAt.localeCompare(s.updatedAt))) this.body.append(m(e.values.title || "Untitled draft", () => {
        this.editDraft(e).catch((s) => this.error(s));
      }));
    }
    if (i.length) {
      this.body.append(r("h3", "Pending note saves"));
      for (let e of i) {
        let s = r("section", void 0, "note-pending-row");
        s.append(r("p", e.values.title + ' · ' + pendingNoteStatus(e,this.library)), m("Preview pending version", () => {
          this.open(e.itemId).catch((a) => this.error(a));
        })), ["failed", "review"].includes(e.state) && (s.append(m("Discard pending save", async () => {
          confirm("Discard this pending version? Its changes will be lost. The last committed note stays intact.") && (await this.workspace.discardOperation(e.id), await this.menu());
        }), m("Retry safely", async () => {
          await this.workspace.retry(e.id), this.pump(), await this.menu();
        }), m("Save a copy", async () => {
          let a = await this.workspace.saveCopy(e.id);
          await this.editDraft(a);
        }), m("Download pending source", () => U(e.blob, "Pending-note.keepitnote"))), e.expectedVersion > 0 && s.append(m("Compare saved version", () => {
          this.openSaved(e.itemId);
        }))), this.body.append(s);
      }
    }
  }
  async newNote({ itemId: t = crypto.randomUUID(), title: i = "", expectedTarget: e, draftId: s = crypto.randomUUID(), document: startDocument = null, handwritten = false } = {}) {
    // Another app (TravelIt) may start the note with text; only a plain document object is accepted.
    if (startDocument !== null && (typeof startDocument !== "object" || startDocument.type !== "doc" || !Array.isArray(startDocument.content) || JSON.stringify(startDocument).length > 2e6)) throw new Error("Invalid starting note content.");
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(t) || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s) || typeof i != "string" || i.length > 1e3) throw new Error("Invalid ThinkIt note identity or title.");
    let a = this.getLibrary();
    if (!a) throw new Error("Choose a library first.");
    let d = await this.getTarget();
    if (this.getLibrary() !== a || e !== void 0 && d !== e) throw new Error("The selected library changed before creating the note.");
    this.library = a, this.target = d;
    // A handwritten note starts as a notebook with one blank page in the last paper style used.
    const book = handwritten && !startDocument ? await (await import("./NOTEBOOK_MODULE.js")).blankNotebook() : null;
    if (book && !i) i = "Journal · " + new Date().toLocaleDateString(void 0, { day: "numeric", month: "short", year: "numeric" });
    let n = { id: s, target: d, itemId: t, noteId: t, document: book ? book.document : startDocument ? structuredClone(startDocument) : Q(), assets: book ? book.assets : [], values: { title: i, domain: "", recordType: j(this.getSchema()).find((c) => c.toLowerCase() === "notes"), customFields: [], tags: [], notes: "", source: "", favorite: false }, baseItem: null, revision: 0, rootHandle: a.isFolder && !a.isCloud ? a.root : null };
    if (await this.editDraft(n, { showDetails: !book }), this.session?.error || !this.session || this.session.revision < 1) throw this.session?.error || new Error("The new note draft was not verified on this device.");
    return { itemId: t, target: d, state: "draft-saved-locally", repositoryVersion: 0 };
  }
  async migrateThinkIt({ html: t, title: i, target: e, binding: s, library: a }) {
    if (this.mode === "edit") throw Error("Finish or close the current native note before migrating another topic.");
    let { migrateThinkItNote: d } = await import("./chunk-ERVCOKQR.js"), n = { title: i, domain: "", recordType: j(this.getSchema()).find((c) => c.toLowerCase() === "notes"), customFields: [], tags: [], notes: "", source: "", favorite: false };
    return R(x(n), this.getSchema(), {}), d({ workspace: this.workspace, library: a, target: e, binding: s, html: t, values: n, isCurrent: () => this.getLibrary() === a && this.canWrite() });
  }
  async downloadThinkItMigrations() {
    let t = this.getLibrary(), i = await this.getTarget();
    if (!t || t !== this.getLibrary()) throw Error("Choose the original library before exporting migration recovery.");
    let e = (await this.workspace.db.thinkitLinks.where("target").equals(i).toArray()).filter((s) => s.migration);
    if (t !== this.getLibrary() || i !== await this.getTarget()) throw Error("Library changed before exporting migration recovery.");
    U(new Blob([JSON.stringify({ format: "thinkit-migration-recovery-1", createdAt: (/* @__PURE__ */ new Date()).toISOString(), completeProjectBackup: false, rows: e }, null, 2)], { type: "application/json" }), "ThinkIt-migration-recovery.json");
  }
  async exportThinkItProject(t, i) {
    let e = this.getLibrary(), s = await this.getTarget();
    if (!e || e !== this.getLibrary()) throw Error("Choose the original KeepIt library before exporting.");
    this.mode === "edit" && (await this.flush(), await this.nativeAutosave?.flush());
    let { exportThinkItProject: a } = await import("./chunk-GQL3VFES.js"), d = await a({ project: t, workspace: this.workspace, library: e, target: s, lightweight: i, isCurrent: () => e === this.getLibrary() });
    return U(d.blob, d.name), d;
  }
  async restoreThinkItProject(t) {
    if (this.mode === "edit") throw Error("Close the current native note before restoring a project.");
    let i = this.getLibrary(), e = await this.getTarget();
    if (!i || !this.canWrite() || i !== this.getLibrary()) throw Error("Choose an empty writable KeepIt library before restoring.");
    let { restoreThinkItProject: s } = await import("./chunk-GQL3VFES.js"), a = await s({ blob: t, workspace: this.workspace, library: i, target: e, isCurrent: () => i === this.getLibrary() && this.canWrite() });
    return await this.onChange(), a;
  }
  async openLinked({ itemId: t, title: i = "", expectedTarget: e, topicBinding: s, consumerBinding: a, editing: d = false } = {}) {
    if (typeof i != "string" || i.length > 1e3 || t !== void 0 && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(t)) throw new Error("Invalid linked note identity or title.");
    let n = this.getLibrary();
    if (!n) throw new Error("Choose a KeepIt library before opening a ThinkIt note.");
    let c = await this.getTarget(), h = async () => {
      if (this.getLibrary() !== n || c !== await this.getTarget() || this.getLibrary() !== n || e !== void 0 && c !== e) throw new Error("The selected library changed. Its original draft was retained.");
    };
    if (await h(), s && a) throw Error("Choose one native note owner.");
    let v = s ? await this.workspace.reserveThinkItLink({ ...s, target: c, itemId: t }) : a ? await this.workspace.reserveConsumerLink({ owner: a, target: c, itemId: t }) : null;
    await h(), v && (t = v.itemId);
    let l = async (p) => {
      if (await h(), v) {
        if (p.itemId !== v.itemId || p.target !== c) throw new Error("The native editor returned a different topic identity.");
        a ? await this.workspace.materializeConsumerLink(v.id, t) : await this.workspace.materializeThinkItLink(v.id, t);
      }
      return d && (this.mode === "preview" && !this.pending && await this.beginEdit(), this.mode === "edit" && this.attachThinkItAutosave()), p;
    };
    if (this.mode === "edit") {
      if (this.library === n && this.target === c && t && this.session?.draft?.itemId === t) {
        if (await this.flush(), await h(), this.session.error) throw this.session.error;
        return l({ itemId: t, target: c, state: "draft-saved-locally", repositoryVersion: this.session.draft.baseItem?.version || 0 });
      }
      throw new Error("Finish or close the current KeepIt note before opening another ThinkIt topic.");
    }
    if (this.library = n, this.target = c, t) {
      let p = (await this.workspace.drafts(c)).find((b) => b.itemId === t);
      if (await h(), p) {
        if (await this.editDraft(p), await h(), this.session?.error || !this.session || this.session.revision < 1) throw this.session?.error || new Error("The note draft could not be verified.");
        return l({ itemId: t, target: c, state: "draft-saved-locally", repositoryVersion: p.baseItem?.version || 0 });
      }
      let k = (await this.workspace.jobs(c)).find((b) => b.itemId === t && b.state !== "saved");
      if (await h(), k) {
        if (await this.open(t, { expectedLibrary: n, expectedTarget: c }), await h(), this.mode !== "preview" || this.item?.id !== t || this.pending?.id !== k.id) throw new Error("The queued KeepIt note could not be opened or verified.");
        return l({ itemId: t, target: c, state: "pending-library-save", repositoryVersion: k.expectedVersion || 0 });
      }
      let S = n.getItem ? await n.getItem(t) : await n.db.items.get(t);
      if (await h(), !S && v?.state === "reserved") return l(await this.newNote({ itemId: t, title: i, expectedTarget: c, draftId: v.draftId }));
      if (!S) throw new Error("This linked KeepIt note is missing. Restore it or reconnect its original library; an empty replacement was not created.");
      if (S.trashedAt) throw new Error("This linked KeepIt note is in Trash. Restore it in KeepIt before editing; no replacement was created.");
      if (!Z(S)) throw new Error("A different KeepIt record has this identity.");
      if (await this.openSaved(t, { expectedLibrary: n, expectedTarget: c }), await h(), this.mode !== "preview" || this.item?.id !== t || !this.note) throw new Error("The saved KeepIt note could not be read and validated.");
      return l({ itemId: t, target: c, state: "existing-note", repositoryVersion: S.version || 0 });
    }
    return l(await this.newNote({ title: i, expectedTarget: c }));
  }
  async open(t, { expectedLibrary: i, expectedTarget: e } = {}) {
    if (this.library = this.getLibrary(), this.target = await this.getTarget(), this.library !== this.getLibrary() || i && this.library !== i || e !== void 0 && this.target !== e) throw new Error("The selected library changed before opening the note.");
    let s = (await this.workspace.jobs(this.target)).find((a) => a.itemId === t && a.state !== "saved");
    if (s) {
      if (!(s.blob instanceof Blob) && !(s.blobData instanceof ArrayBuffer)) {
        const saved = await this.library.getItem?.(t);
        if (saved && !saved.trashedAt && Z(saved)) {
          await this.openSaved(t, { expectedLibrary: this.library, expectedTarget: this.target });
          if (this.mode === "preview") this.status.textContent = "Last saved version · Pending edit needs recovery on this device.";
        } else {
          this.shell(s.values.title);
          this.error(new Error("This pending note is missing its local source bytes. Its recovery record is still on this device."));
          this.body.append(m("Pending saves", () => this.menu()));
        }
        return;
      }
      const source = s.blob instanceof Blob ? s.blob : new Blob([s.blobData], { type: s.mime });
      try {
        let a = await O(source);
        this.showPreview(a, { ...s.values, id: t, version: s.expectedVersion, trashedAt: null }, source, { ...s, blob: source });
      } catch (a) {
        this.shell(s.values.title), this.error(a), this.body.append(m("Download pending source for recovery", () => U(source, "Pending-note.keepitnote")), m("Pending saves", () => this.menu()));
      }
      return;
    }
    await this.openSaved(t, { expectedLibrary: i, expectedTarget: e });
  }
  async refreshSavedPreview(library) {
    // A view still showing this device's own save (pending) moves to the saved
    // copy once that save completes; otherwise it never followed later edits.
    if (this.mode === 'preview' && this.pending && !this.historical && this.dialog.open && this.library === library && this.getLibrary() === library) {
      await this.pump();
      if (this.pending) return;
    }
    if (this.mode !== 'preview' || this.pending || this.historical || !this.dialog.open || this.library !== library || this.getLibrary() !== library) return;
    const item = this.item, serial = this.loadSerial;
    const current = () => this.loadSerial === serial && this.mode === 'preview' && !this.pending &&
      this.dialog.open && this.item === item && this.getLibrary() === library;
    const latest = await library.getItem(item.id);
    if (!current()) return;
    if (!latest || latest.trashedAt) {
      this.status.textContent = 'This note was moved or removed on another device. The open copy is still available.';
      return;
    }
    if (latest.version === item.version && latest.digest === item.digest) return;
    const drafts = await this.workspace.drafts(this.target);
    if (!current()) return;
    // A draft kept after this device's own save, identical to the saved note on
    // screen, is not unsaved work. Left in place it blocked every later refresh.
    for (const draft of drafts.filter(row => row.itemId === item.id && row.baseItem)) {
      if (JSON.stringify(W(draft.document)) === JSON.stringify(W(this.note.document)) &&
        JSON.stringify(x(draft.values)) === JSON.stringify(x(item))) {
        try { await this.workspace.discard(draft.id, draft.revision); } catch { return; }
        if (!current()) return;
      }
    }
    if ((await this.workspace.drafts(this.target)).some(draft => draft.itemId === item.id && (!draft.baseItem ||
      JSON.stringify(W(draft.document)) !== JSON.stringify(W(draft.baseDocument)) ||
      JSON.stringify(x(draft.values)) !== JSON.stringify(x(draft.baseItem))))) {
      this.status.textContent = 'A newer version is available in OneDrive. Your working draft is retained on this device.';
      return;
    }
    const jobs = await this.workspace.jobs(this.target);
    if (!current() || jobs.some(job => job.itemId === item.id && job.state !== 'saved')) return;
    await this.openSaved(item.id, {expectedLibrary:library, expectedTarget:this.target, isCurrent:current});
  }
  // A note left open in the editor must follow edits saved on another device.
  // Without this, the editor kept writing on its old version: the next save on
  // this device conflicted, and from then on neither device received the other's
  // edits (KI-004). Unsaved typing is never replaced.
  async refreshOpenEditor(library) {
    const session = this.session, token = this.editToken, base = session?.draft?.baseItem;
    if (this.mode !== 'edit' || this.preparing || !this.dialog.open || !session || session.error || this.autosavePending || !base?.id ||
      this.library !== library || this.getLibrary() !== library) return;
    const same = () => this.mode === 'edit' && this.session === session && this.editToken === token &&
      this.dialog.open && this.getLibrary() === library;
    const current = () => same() && !this.preparing;
    const latest = await library.getItem(base.id);
    if (!current()) return;
    if (!latest || latest.trashedAt) {
      this.status.textContent = 'This note was moved or removed on another device. Your open copy is kept here.';
      return;
    }
    if (latest.version <= base.version) return;
    if (this.editor) await session.update(await this.editor.read());
    await this.flush?.();
    await session.chain;
    if (!current() || session.error || this.autosavePending) return;
    const draft = session.draft;
    const unsaved = JSON.stringify(W(draft.document)) !== JSON.stringify(W(draft.baseDocument)) ||
      JSON.stringify(x(draft.values)) !== JSON.stringify(x(draft.baseItem));
    const jobs = await this.workspace.jobs(this.target);
    if (!current() || jobs.some(job => job.itemId === base.id && job.state !== 'saved')) return;
    if (unsaved) {
      this.status.textContent = 'A newer version was saved on another device. Your changes here are kept on this device.';
      return;
    }
    // Nothing typed since the last save: continue editing the newer version.
    this.preparing = true;
    const focused = this.dialog.contains(document.activeElement);
    try {
      const stored = (await this.workspace.drafts(this.target)).find(row => row.id === draft.id);
      if (!same()) return;
      if (stored) await this.workspace.discard(stored.id, stored.revision);
    } catch {
      return;   // the draft changed meanwhile: the user is typing, keep their editor
    } finally {
      this.preparing = false;
    }
    if (!current()) return;
    await this.openSaved(base.id, { expectedLibrary: library, expectedTarget: this.target, isCurrent: () => this.getLibrary() === library && this.dialog.open });
    if (this.mode === 'preview' && this.item?.id === base.id && this.dialog.open && this.getLibrary() === library) {
      await this.beginEdit();
      if (this.mode === 'edit') {
        this.status.textContent = 'Updated with changes from another device';
        if (focused) this.editor?.focus();
      }
    }
  }
  async openSaved(t, { expectedLibrary: i, expectedTarget: e, isCurrent = () => true } = {}) {
    if (this.library = this.getLibrary(), this.target = await this.getTarget(), this.library !== this.getLibrary() || i && this.library !== i || e !== void 0 && this.target !== e) throw new Error("The selected library changed before reading the note.");
    if (!isCurrent()) return;
    let s = this.library, a = s.getItem ? await s.getItem(t) : await s.db.items.get(t);
    if (!isCurrent()) return;
    if (!a) throw new Error("This note is no longer in the library.");
    this.shell(a.title), this.status.textContent = "Opening note\u2026";
    const checkingCloud = s.isCloud && !s.readOnly && globalThis.navigator?.onLine !== false;
    let d = this.loadSerial, n;
    try {
      if (n = await s.original(t), d !== this.loadSerial || !this.dialog.open || s !== this.getLibrary()) return;
      this.status.textContent = "Preparing photos and text\u2026";
      let c = await O(n);
      if (d !== this.loadSerial || !this.dialog.open || s !== this.getLibrary()) return;
      let verifiedCloud = false;
      if (checkingCloud && globalThis.navigator?.onLine !== false) {
        const digest = await G(n);
        const current = await s.getItem(t);
        if (d !== this.loadSerial || !this.dialog.open || s !== this.getLibrary()) return;
        if (!current || current.trashedAt || current.version !== a.version || current.digest !== digest || a.digest !== digest) {
          throw Error('This note changed during verification. Reopen its current version.');
        }
        verifiedCloud = true;
      }
      this.showPreview(c, a, n, null, verifiedCloud);
    } catch (c) {
      if (d !== this.loadSerial || !this.dialog.open) return;
      this.error(c), n && this.body.append(m("Download original for recovery", () => U(n, a.originalName)));
    }
  }
  showPreview(t, i, e, s = null, verifiedCloud = false) {
    this.shell(i.title), this.mode = "preview", this.dialog.dataset.mode = this.mode, this.note = t, this.item = i, this.blob = e, this.pending = s?.id ? s : null, this.historical = !!s?.historical, this.status.textContent = s?.historical ? 'Previous revision · Read only' : s ? pendingNoteStatus(s,this.library) : storedNoteStatus(this.library,verifiedCloud);
    let a = m("Edit", () => {
      this.beginEdit().catch((h) => this.error(h));
    }, "primary");
    this.editButton = a, a.title = "Edit note (\u2318 E)", a.disabled = !!s?.historical || !!i.trashedAt || !!s && !s.draftId, this.actions.append(a), this.headerControls({ details: true });
    if(!s&&!i.trashedAt){
      const library=this.library,serial=this.loadSerial;
      mountOfflineControls({container:this.overflowPanel,library,itemId:i.id,
        isCurrent:()=>this.dialog.open&&this.mode==='preview'&&this.item?.id===i.id&&this.loadSerial===serial&&this.getLibrary()===library});
    }
    let d = m("\u2922", () => this.toggleFullscreen(!this.fullscreen));
    d.title = "Full screen", d.setAttribute("aria-label", "Full screen"), this.actions.append(d), this.overflowPanel.append(m("Export", () => {
      this.exportMenu().catch((h) => this.error(h));
    }), m("History", () => {
      this.history().catch((h) => this.error(h));
    }));
    let n = r("details", void 0, "note-details");
    n.append(r("summary", "Details & tags"));
    let c = r("div", void 0, "note-tags");
    for (let h of i.tags) c.append(r("span", h, "tag"));
    if (n.append(r("p", i.domain || "Unsorted"), c), i.recordType && n.append(r("p", i.recordType)), i.notes && n.append(r("p", i.notes)), i.source) {
      let h = r("a", "Source");
      h.href = i.source, h.rel = "noopener noreferrer", h.target = "_blank", n.append(h);
    }
    for (let h of i.customFields || []) if (["photos", "files"].includes(h.type)) {
      n.append(r("p", h.label));
      for (let v of h.value) n.append(m(v.name, () => this.attachmentHooks.open(v)));
    } else n.append(r("p", h.label + ": " + (Array.isArray(h.value) ? h.value.join(", ") : String(h.value))));
    this.body.append(n), n.classList.add("note-preview-metadata"), this.metadataPanel = n, this.setMetadata = (h) => {
      n.hidden = !h, n.open = h, this.detailsButton.setAttribute("aria-expanded", String(h));
    }, this.setMetadata(false), this.readerSurface = r("div", void 0, "note-reader"), this.body.append(this.readerSurface), this.viewer = nt({ container: this.readerSurface, note: t, item: i, active: () => this.mode === "preview" && this.dialog.open && (!this.help || this.help.hidden), immersive: () => this.fullscreen, onExit: () => this.toggleFullscreen(false) }), this.overflowPanel.append(m("Details & tags", () => this.setMetadata(this.metadataPanel.hidden)), m("Full screen", () => this.toggleFullscreen(!this.fullscreen))), s ? this.overflowPanel.append(s.historical ? m("Current saved version", () => this.openSaved(i.id)) : m("Pending saves", () => this.menu())) : (this.overflowPanel.append(m(i.trashedAt ? "Restore" : "Move to Trash", () => {
      this.trash().catch((h) => this.error(h));
    })), i.trashedAt && this.overflowPanel.append(m("Delete permanently", () => {
      this.remove().catch((h) => this.error(h));
    })));
  }
  watchViewport() {
    this.viewportCleanup?.();
    let t = () => {
      let i = ct(window.visualViewport, window.innerHeight);
      this.dialog.style.setProperty("--note-vh", i.height + "px"), this.dialog.style.setProperty("--note-vtop", i.top + "px"), this.viewer?.refresh();
    };
    t(), window.visualViewport?.addEventListener("resize", t), window.visualViewport?.addEventListener("scroll", t), window.addEventListener("resize", t), this.viewportCleanup = () => {
      window.visualViewport?.removeEventListener("resize", t), window.visualViewport?.removeEventListener("scroll", t), window.removeEventListener("resize", t);
    };
  }
  toggleFullscreen(t) {
    this.fullscreen = t, this.dialog.classList.toggle("note-fullscreen", t), this.exit.textContent = t ? "Exit full screen" : "Close", this.exit.onclick = () => t ? this.toggleFullscreen(false) : void this.close(), this.exit.setAttribute("aria-label", this.exit.textContent), this.watchViewport(), this.exit.focus();
  }
  async beginEdit() {
    this.targetCheck();
    let t = (await this.workspace.drafts(this.target)).find((i) => i.itemId === this.item.id);
    if (t) {
      await this.editDraft(t);
      return;
    }
    if(this.pending&&!this.pending.historical)throw Error('This older pending save has no retained working draft. Its source is safe; use Save a copy from Pending saves to continue.');
    await this.editDraft({ id: crypto.randomUUID(), target: this.target, itemId: this.item.id, noteId: this.note.noteId, baseItem: this.item, baseDocument: this.note.document, baseBlob: this.blob, document: this.note.document, assets: this.note.assets, values: this.item, revision: 0, rootHandle: this.library.isFolder && !this.library.isCloud ? this.library.root : null });
  }
  async editDraft(t, { showDetails = false } = {}) {
    const byHand = Array.isArray(t.document?.content) && t.document.content.length > 0 && t.document.content.every((o) => o?.type === "figure" && o.attrs?.alt === "KeepIt notebook page.png");
    this.shell(byHand ? (t.baseItem ? "Edit journal" : "Journal") : t.baseItem ? "Edit note" : "Write a note"), this.mode = "edit", this.dialog.dataset.mode = this.mode;
    // Journals this device opened lately, offered by "Journal beside…" in the PDF reader.
    if (byHand && t.itemId) try {
      const title = String(t.values?.title || t.baseItem?.title || "Journal").slice(0, 200), list = JSON.parse(localStorage.getItem("keepit-recent-journals") || "[]");
      localStorage.setItem("keepit-recent-journals", JSON.stringify([{ itemId: t.itemId, title, at: new Date().toISOString() }, ...(Array.isArray(list) ? list : []).filter((x) => x?.itemId !== t.itemId)].slice(0, 12)));
    } catch {}
    let i = /* @__PURE__ */ Symbol();
    this.editToken = i;
    let e = new M({ workspace: this.workspace, draft: t, onState: (o) => {
      if (this.editToken === i) {
        if (this.autosavePending = o.pending, this.autosaveError = o.error, this.nativeAutosave) {
          this.nativeAutosave.localState(o);
          return;
        }
        if (o.error) this.error(new Error("Draft not saved: " + o.error.message));
        else if (!this.preparing) {
          this.status.textContent = o.pending ? 'Saving draft on this device…' : 'Draft saved on this device';
          this.status.classList.remove('error');
        }
      }
    } });
    this.session = e, this.draft = e.draft, this.autosaveError = null, this.autosavePending = 0;
    let s = r("form", void 0, "note-form"), a = r("input");
    s.addEventListener("submit", (o) => o.preventDefault()), a.value = t.values.title, a.maxLength = 1e3, a.required = true, a.placeholder = "Subject", a.setAttribute("aria-label", "Subject"), a.className = "note-subject";
    let d = r("div", void 0, "note-classification"), n = r("select"), c = r("select");
    n.setAttribute("aria-label", "Category"), c.setAttribute("aria-label", "Document type"), J(n, this.getSchema().categories, t.values.domain), J(c, j(this.getSchema()), t.values.recordType || "", "Document type\u2026"), d.append(n, c);
    let h = r("div", void 0, "note-tags"), v = r("input"), l = r("datalist");
    l.id = "note-tag-suggestions", v.setAttribute("list", l.id), v.placeholder = "Add tag", v.setAttribute("aria-label", "Add tag");
    let p = [...t.values.tags];
    for (let o of [...new Set(this.getRecords().flatMap((y) => y.tags))].sort()) {
      let y = r("option");
      y.value = o, l.append(y);
    }
    let k = () => {
      h.replaceChildren();
      for (let o of p) {
        let y = m(o + " \xD7", () => {
          p.splice(p.indexOf(o), 1), k(), A();
        }, "tag");
        y.setAttribute("aria-label", `Remove tag ${o}`), h.append(y);
      }
      h.append(v, l);
    };
    k();
    let S = () => {
      for (let o of v.value.split(",").map((y) => y.trim()).filter(Boolean)) p.includes(o) || p.push(o);
      v.value = "", k();
    };
    v.onkeydown = (o) => {
      (o.key === "Enter" || o.key === ",") && (o.preventDefault(), S(), A());
    }, v.onchange = () => {
      S(), A();
    };
    let b = r("details", void 0, "note-details");
    b.append(r("summary", "Additional details"));
    let P = r("input");
    P.type = "checkbox", P.checked = t.values.favorite;
    let K = r("label");
    K.append(P, document.createTextNode(" Favorite"));
    let E = r("input");
    E.type = "url", E.value = t.values.source || "", E.placeholder = "Source link", E.setAttribute("aria-label", "Source link");
    let D = r("textarea");
    D.value = t.values.notes || "", D.placeholder = "Comments (separate from note body)", D.setAttribute("aria-label", "Comments");
    let f = r("div");
    f.id = "native-note-custom-fields", b.append(K, E, D, f);
    let w = { ...this.attachmentHooks, upload: async (...o) => {
      let y = await this.attachmentHooks.upload(...o);
      return setTimeout(() => {
        this.flush?.();
      }, 0), y;
    } };
    this.fieldEditor = Y(f, this.getSchema(), n.value, t.values.customFields || [], w), (showDetails || this.getSchema().fields.some((o) => !o.archived && o.required && (!o.category || o.category === n.value))) && (b.open = true), n.onchange = () => {
      let o = this.fieldEditor.read();
      this.fieldEditor.dispose(), this.fieldEditor = Y(f, this.getSchema(), n.value, o, w), A();
    };
    let g = r("div", void 0, "note-toolbar");
    g.id = "note-tools-" + crypto.randomUUID(), g.setAttribute("role", "toolbar"), g.setAttribute("aria-label", "Note formatting");
    let C = r("div", void 0, "note-editor"), I = r("div", void 0, "note-canvas"), T = r("aside", void 0, "note-metadata");
    T.id = "note-metadata-" + crypto.randomUUID(), T.setAttribute("aria-label", "Note details and tags"), T.append(r("h3", "Details & tags"), r("label", "Category and document type"), d, r("label", "Tags"), h, b), I.append(a, C), s.append(g, I, T), this.body.append(s), this.metadataPanel = T, this.setMetadata = (o) => {
      this.display.set({ detailsOpen: o }), T.hidden = !o, s.classList.toggle("note-details-open", o), this.detailsButton.setAttribute("aria-expanded", String(o)), !o && T.contains(document.activeElement) && this.editor?.focus();
    }, this.setTools = (o) => {
      let y = g.contains(document.activeElement);
      this.display.set({ toolsHidden: o }), g.hidden = o, this.toolsButton.setAttribute("aria-expanded", String(!o)), this.toolsButton.setAttribute("aria-pressed", String(!o)), this.toolsButton.title = (o ? "Show" : "Hide") + " tools (\u2318 Shift \\)", o && (this.editor?.closePanels(), y && this.editor?.focus());
    };
    let N = () => ({ ...this.draft.values, title: a.value, domain: n.value, recordType: c.value, tags: [.../* @__PURE__ */ new Set([...p, ...v.value.split(",").map((o) => o.trim()).filter(Boolean)])], source: E.value, notes: D.value, favorite: P.checked, customFields: this.fieldEditor.read() }), A = () => this.mode !== "edit" || this.session !== e ? e.chain : e.update({ values: N() });
    this.flush = A, s.addEventListener("input", () => {
      A();
    }), s.addEventListener("change", () => {
      A();
    });
    // A note made only of notebook pages opens in the notebook (pages only, written by hand).
    const handwritten = byHand;
    // A Journal opened from "Write beside" starts with that PDF beside its pages.
    const besidePdf = handwritten ? globalThis.keepitPdfLibrary?.next : null;
    let { mountNoteEditor: pt } = handwritten ? { mountNoteEditor: (await import("./NOTEBOOK_MODULE.js")).mountNotebook } : await import("./chunk-5ZHMQH23.js");
    if (this.editToken !== i) return;
    if (handwritten) s.classList.add("note-notebook"), g.setAttribute("aria-label", "Notebook tools");
    this.editor = pt({ element: C, toolbar: g, document: t.document, assets: t.assets, onChange: (o, y) => {
      this.session === e && e.update({ document: o, assets: y, values: N() });
    }, onError: (o) => this.error(o), ...(besidePdf?.itemId ? { pdf: besidePdf } : {}) });
    let F = m("Save", () => {
      if (!this.preparing) {
        if (this.nativeAutosave) return this.withEditingLock(async () => {
          // the Journal autosaves light drafts while writing; Save keeps its pages at full quality
          if (this.editor && byHand) await e.update(await this.editor.read());
          await this.flush(); await e.flush();
          queueMicrotask(() => this.nativeAutosave?.flush());
        });
        if (S(), !s.checkValidity()) {
          this.setMetadata(true), b.open = true, s.reportValidity();
          return;
        }
        return this.withEditingLock(async () => {
          e.update({ ...await this.editor.read(), values: N(), connectedAuto: true });
          let o = await e.flush();
          if (this.getLibrary() !== this.library || !this.canWrite() || navigator.onLine === false) {
            this.attachConnectedAutosave();
            this.status.textContent = 'Saved on this device · Waiting for the original KeepIt library';
            return;
          }
          let y = x(o.values);
          try {
            z(y, this.getRecords()), R(y, this.getSchema(), o.baseItem || {});
          } catch (V) {
            throw this.setMetadata(true), b.open = true, V;
          }
          o = await e.flush();
          const L = await this.workspace.prepare(o, {retainDraft:true});
          L.retainedRevision = o.revision;
          this.showPreview(await O(L.blob), { ...L.values, id: L.itemId, version: L.expectedVersion, trashedAt: null }, L.blob, L), await this.onChange(), this.pump().catch((V) => this.error(V));
        });
      }
    }, "primary");
    const drawingImage = target => target?.closest?.('img[alt="KeepIt drawing.png"]');
    C.addEventListener('selectstart',event=>{if(drawingImage(event.target))event.preventDefault();});
    C.addEventListener('contextmenu',event=>{if(drawingImage(event.target))event.preventDefault();});
    C.addEventListener('pointerdown',event=>{
      const image=drawingImage(event.target);
      if(image && event.pointerType==="pen"){
        event.preventDefault();event.stopPropagation();
        this.editor.draw(image).catch(error=>this.error(error));
      }
    },true);
    this.saveButton = F, F.title = "Save note (\u2318 S)", F.setAttribute("aria-keyshortcuts", "Meta+S Control+S"), this.actions.append(F), handwritten || g.prepend(m("Draw", () => this.editor.draw())), this.headerControls({ tools: true, details: true }), this.toolsButton.setAttribute("aria-controls", g.id), this.detailsButton.setAttribute("aria-controls", T.id), this.setMetadata(showDetails || !handwritten && this.display.detailsOpen), this.setTools(this.display.toolsHidden), this.overflowPanel.append(m("Download current draft", async () => {
      let o = await this.editor.read();
      U(await X({ noteId: e.draft.noteId || e.draft.itemId, ...o, exportMetadata: { values: x(N()), recovery: true } }), "KeepIt-current-draft.keepitnote");
    })), this.overflowPanel.append(m("Save a copy", () => this.withEditingLock(async () => {
      let o = { ...e.draft, ...await this.editor.read(), values: N() }, y = crypto.randomUUID(), L = await this.workspace.saveDraft({ id: crypto.randomUUID(), itemId: y, noteId: y, target: o.target, document: o.document, assets: o.assets, values: { ...o.values, title: (o.values.title || "Untitled") + " (copy)" }, baseItem: null, rootHandle: o.rootHandle || null }, 0);
      await this.editDraft(L);
    })), m("Discard draft", () => this.withEditingLock(async () => {
      if (confirm("Discard this working draft? Your last saved note stays unchanged.")) {
        if (await A(), e.error) throw e.error;
        await this.workspace.discard(e.draft.id, e.revision), this.cleanup(), this.dialog.close(), await this.onChange();
      }
    }))), s.addEventListener("submit", () => F.click()), await A(), handwritten || a.focus();
    if(t.connectedAuto){if(t.thinkItAuto)this.attachThinkItAutosave();else this.attachConnectedAutosave();}
  }
  attachThinkItAutosave() {
    if (this.nativeAutosave || !this.session) return;
    let t = this.session, i = this.library, e = this.target, s = this.editToken;
    this.nativeAutosave = new H({ session: t, workspace: this.workspace, library: i, target: e, isCurrent: () => this.getLibrary() === i, canWrite: () => this.canWrite() && !i.readOnly && navigator.onLine !== false, validate: (a) => this.validateThinkItAutosave(a), onState: (a) => {
      this.editToken === s && (this.status.textContent = draftStatus(a), this.status.classList.toggle("error", a.startsWith("Save needs attention")));
    } }), t.update({ thinkItAuto: true }), this.nativeAutosave.localState(t);
  }
  attachConnectedAutosave(){
    if(this.nativeAutosave||!this.session)return;
    this.attachThinkItAutosave();
    // This is an ordinary KeepIt note, without a ThinkIt topic association.
    this.session.update({connectedAuto:true,thinkItAuto:false});
  }
  async reconnectThinkItLibrary(next){
    if(this.getLibrary()!==next||next.readOnly||!this.library)return false;
    const target=this.target,session=this.session;
    if(target!==await this.getTarget()){
      if(this.mode==='edit')this.status.textContent='Saved on this device · Reconnect the original KeepIt library';
      return false;
    }
    if(session)await session.chain;
    if(session!==this.session||next!==this.getLibrary()||target!==this.target)return false;
    const automatic=!!this.nativeAutosave;
    this.nativeAutosave?.dispose();this.nativeAutosave=null;this.library=next;
    if(this.mode==='edit'&&(automatic||session?.draft.connectedAuto)){
      if(session.draft.connectedAuto&&!session.draft.thinkItAuto)this.attachConnectedAutosave();else this.attachThinkItAutosave();
      queueMicrotask(()=>this.nativeAutosave?.flush());
    }
    return true;
  }
  validateThinkItAutosave(t) {
    if (!String(t.values.title || "").trim()) throw Error("Add a Subject. Your body remains saved locally.");
    let i = x(t.values);
    z(i, this.getRecords()), R(i, this.getSchema(), t.baseItem || {});
  }
  async resumeThinkItDrafts() {
    if (this.mode === "edit" || !this.getLibrary() || !this.canWrite()) return;
    let t = this.getLibrary(), i = await this.getTarget();
    if (t !== this.getLibrary() || t.readOnly) return;
    let e = new Set((await this.workspace.db.thinkitLinks.where("target").equals(i).toArray()).filter((s) => s.state === "materialized").map((s) => s.itemId));
    for (let s of await this.workspace.drafts(i)) {
      if (!(s.connectedAuto || s.thinkItAuto && e.has(s.itemId)) || this.mode === "edit" || t !== this.getLibrary()) continue;
      let a = new M({ workspace: this.workspace, draft: s }), d = new H({ session: a, workspace: this.workspace, library: t, target: i, persistRebase: false, isCurrent: () => t === this.getLibrary() && this.mode !== "edit", canWrite: () => this.canWrite() && !t.readOnly, validate: (n) => this.validateThinkItAutosave(n) });
      try {
        await d.flush();
      } finally {
        d.dispose();
      }
    }
  }
  async withEditingLock(t) {
    if (this.preparing) return;
    this.preparing = true;
    let i = this.editToken, e = this.editor, s = [...this.dialog.querySelectorAll("button,input,textarea,select")].map((a) => [a, a.disabled]);
    e?.setEditable(false);
    for (let [a] of s) a.disabled = true;
    this.status.textContent = "Saving draft on this device\u2026";
    try {
      return await t();
    } finally {
      if (this.preparing = false, this.editToken === i) {
        e?.setEditable(true);
        for (let [a, d] of s) a.disabled = d;
        this.session && !this.session.error && !this.nativeAutosave && (this.status.textContent = "Draft saved on this device");
      }
    }
  }
  async close() {
    if (!this.preparing) {
      if (this.mode === "edit") return this.withEditingLock(async () => {
        let t = this.session;
        if (this.editor && t.update(await this.editor.read()), await this.flush(), t.error) throw t.error;
        if(this.nativeAutosave){await t.update({connectedAuto:true});if(t.error)throw t.error;}
        this.cleanup(), this.dialog.close(), await this.onChange();
      });
      this.cleanup(), this.dialog.close(), await this.onChange();
    }
  }
  async pump() {
    let t = this.library, i = this.target;
    const pending = this.pending, serial = this.loadSerial;
    const current = () => this.loadSerial === serial && this.pending === pending && this.getLibrary() === t;
    if (await this.workspace.drain(i, t, { isCurrent: () => this.getLibrary() === t && this.canWrite() }), await this.onChange(), this.mode === "preview" && pending && current()) {
      let e = await this.workspace.db.operations.get(pending.id);
      if (!current()) return;
      if(e?.state==='saved'){
        const draft=e.draftId&&(await this.workspace.drafts(i)).find(row=>row.id===e.draftId);
        if(draft&&draft.revision===pending.retainedRevision)await this.workspace.discard(draft.id,draft.revision);
        if (current()) await this.openSaved(e.itemId);
      }else if(e)this.status.textContent=pendingNoteStatus(e,t);
    }
  }
  async history() {
    let t = await this.library.noteHistory(this.item.id), i = r("section", void 0, "note-history");
    i.append(r("h3", "Previous content revisions")), t.length || i.append(r("p", "No earlier retained body revisions."));
    for (let e of t) i.append(m(`Version ${e.item.version} \xB7 ${new Date(e.item.updatedAt).toLocaleString()}`, async () => {
      let s = await O(e.blob);
      this.showPreview(s, { ...e.item, version: this.item.version }, e.blob, { historical: true, state: "review", error: "Previous revision \u2014 use Save a copy to recover it as a separate entry." });
      let a = m("Save a copy", async () => {
        let d = crypto.randomUUID(), n = await this.workspace.saveDraft({ id: crypto.randomUUID(), itemId: d, noteId: d, target: this.target, document: s.document, assets: s.assets, values: { ...e.item, title: e.item.title + " (recovered)" }, baseItem: null, rootHandle: this.library.isFolder && !this.library.isCloud ? this.library.root : null }, 0);
        await this.editDraft(n);
      });
      this.actions.append(a);
    }));
    this.body.prepend(i);
  }
  async exportMenu() {
    let t = this.note, i = this.item;
    this.body.querySelector(".note-export-menu")?.remove();
    let e = r("section", void 0, "note-export-menu"), s = r("h3", "Export layout"), a = r("p", "", "note-layout-status");
    a.setAttribute("role", "status");
    let d = await this.library.info(), n = q(d.printTemplates || []), c = [...tt, ...n], h = d.revision, v = r("select");
    v.setAttribute("aria-label", "Layout template");
    for (let f of c) v.add(new Option(f.name, f.id));
    let l = r("div", void 0, "note-layout-controls"), p = {}, k = (f, w, g) => {
      let C = r("label", f), I = r("select");
      I.setAttribute("aria-label", f);
      for (let [T, N] of g) I.add(new Option(N, T));
      p[w] = I, C.append(I), l.append(C);
    };
    k("Paper", "paper", [["A4", "A4"], ["A5", "A5"], ["Letter", "US Letter"], ["Square", "210 mm square"], ["Custom", "Custom size"]]), k("Orientation", "orientation", [["portrait", "Portrait"], ["landscape", "Landscape"]]), k("Style", "design", [["report", "Technical report"], ["journal", "Photo journal"], ["album", "Photo album"]]), k("Photos per row", "photoColumns", [[1, "One"], [2, "Two"], [3, "Three"]]);
    for (let f of ["top", "right", "bottom", "left"]) {
      let w = r("label", f[0].toUpperCase() + f.slice(1) + " margin (mm)"), g = r("input");
      g.type = "number", g.min = "0", g.max = "80", g.step = "0.5", g.setAttribute("aria-label", w.textContent), p[f] = g, w.append(g), l.append(w);
    }
    for (let f of ["width", "height"]) {
      let w = r("label", "Paper " + f + " (mm)"), g = r("input");
      g.type = "number", g.min = "50", g.max = "1000", g.step = "0.5", g.setAttribute("aria-label", w.textContent), p[f] = g, w.append(g), l.append(w);
    }
    let S = () => {
      for (let f of ["width", "height"]) p[f].disabled = p.paper.value !== "Custom";
    };
    p.paper.onchange = S;
    let b = r("input");
    b.placeholder = "Template name", b.maxLength = 100, b.setAttribute("aria-label", "Template name");
    let P = (f) => {
      for (let g of ["paper", "orientation", "design", "photoColumns"]) p[g].value = String(f[g]);
      for (let g of ["top", "right", "bottom", "left"]) p[g].value = f.margins[g];
      b.value = f.name;
      let w = $(f);
      p.width.value = w.width, p.height.value = w.height, S();
    };
    P(c[0]), v.onchange = () => P(c.find((f) => f.id === v.value));
    let K = () => $({ id: "custom-" + crypto.randomUUID(), name: b.value, paper: p.paper.value, orientation: p.orientation.value, design: p.design.value, photoColumns: Number(p.photoColumns.value), width: Number(p.width.value), height: Number(p.height.value), margins: Object.fromEntries(["top", "right", "bottom", "left"].map((f) => [f, Number(p[f].value)])) }), E = m("Save as reusable template", async () => {
      try {
        this.targetCheck();
        let f = K(), w = q([...n, f]);
        await this.library.savePrintTemplates(w, h), n.push(f), h = (await this.library.info()).revision, c.push(f), v.add(new Option(f.name, f.id)), v.value = f.id, a.textContent = "Template saved to this library.";
      } catch (f) {
        a.textContent = f.message;
      }
    });
    E.disabled = !!this.library.readOnly;
    let D = m("Preview / Print PDF", async () => {
      let f = K(), w = await rt(t, i, { layout: f }), g = URL.createObjectURL(w);
      e.querySelector(".note-layout-preview")?.remove();
      let C = r("iframe", void 0, "note-layout-preview");
      C.title = "Export layout preview", C.setAttribute("sandbox", "allow-same-origin allow-modals"), C.src = g, e.append(C);
      let I = m("Print / Save PDF", async () => {
        await st(C.contentDocument), C.contentWindow.focus(), C.contentWindow.print();
      });
      I.disabled = true, C.onload = () => {
        I.disabled = false, a.textContent = "Export preview ready. Print settings in your browser may override paper settings.";
      }, e.querySelector("[data-print-now]")?.remove(), I.dataset.printNow = "", e.append(I), setTimeout(() => URL.revokeObjectURL(g), 6e4);
    });
    e.append(s, v, l, b, E, a, D);
    for (let [f, w] of [["Word document", "word"], ["Markdown + images", "markdown"], ["Plain text", "text"], ["HTML with images", "html"], ["Editable KeepIt note", "native"]]) e.append(m(f, async () => {
      let g = await ot(t, i, w, { layout: K() });
      et(new File([g.blob], g.name, { type: g.blob.type }), i.title);
    }));
    e.append(m("Close export", () => e.remove())), this.body.append(e);
  }
  async trash() {
    if (!this.canWrite()) throw new Error("Wait for the current library operation.");
    this.targetCheck(), await this.library.trash(this.item.id, this.item.version, !this.item.trashedAt), await this.close();
  }
  async remove() {
    if (!this.canWrite()) throw new Error("Wait for the current library operation.");
    confirm("Permanently delete this note and its retained originals? Keep an independent backup first.") && (this.targetCheck(), await this.library.remove(this.item.id, this.item.version), await this.close());
  }
};
const draftStatus = (text) => text.replace("This draft changed in another tab.", "The saved draft changed while this editor was open.");
export {
  ut as a
};
