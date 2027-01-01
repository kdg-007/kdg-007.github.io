// Reproducible, content-addressed owner modules. Original bundles stay intact.
// Uses the repository's release esbuild version (0.28.2), supplied by QA.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {transformSync,version}=require(process.env.KEEPIT_ESBUILD||'esbuild');
if(version!=='0.28.2')throw Error('Use the reviewed esbuild 0.28.2 runtime.');
// Keep the publisher's calendar asset proof aligned with the connected UI.
const calendarProofPath='partners/connected/liveit-calendar-release.json';
const calendarProof=JSON.parse(readFileSync(calendarProofPath));
for(const path of Object.keys(calendarProof.files))calendarProof.files[path]=createHash('sha256').update(readFileSync(path)).digest('hex');
writeFileSync(calendarProofPath,JSON.stringify(calendarProof,null,2)+'\n');
const proofPath='partners/connected/owner-release.json',proof=JSON.parse(readFileSync(proofPath));
const source=name=>readFileSync('ops/ui/live-modules/'+name+'.js','utf8');
function emit(prefix,text){
 const bytes=transformSync(text,{minify:true,format:'esm',target:'es2022'}).code;
 const path='assets/'+prefix+'-'+createHash('sha256').update(bytes).digest('hex').slice(0,12)+'.js';
 writeFileSync(path,bytes);return path;
}
// The original SHA-pinned bundle remains untouched. New content-addressed modules
// update BOTH the transfer URL validator and its provider consumer. The owner
// service worker caches hashed assets, so changing an old chunk in place would
// leave previously installed iPhones running the rejected-host policy.
function emitPatchedChunk(prefix,base,...pairs){
 let bytes=readFileSync(base,'utf8');
 for(let i=0;i<pairs.length;i+=2){
  if(bytes.split(pairs[i]).length!==2)throw Error('Unexpected pinned transfer host module: '+base);
  bytes=bytes.replace(pairs[i],pairs[i+1]);
 }
 const path='assets/'+prefix+'-'+createHash('sha256').update(bytes).digest('hex').slice(0,12)+'.js';
 writeFileSync(path,bytes);
 return path;
}
const paths={};
paths.auth=emit('keepit-auth-live',source('auth'));
paths.transfer=emitPatchedChunk('keepit-transfer-hosts','assets/chunk-VUEURUCM.js',
 'var i=["1drv.com","storage.live.com","files.onedrive.live.com","usercontent.microsoft"],c=["my.microsoftpersonalcontent.com","api.onedrive.com"]',
 'var i=["1drv.com","storage.live.com","files.onedrive.live.com","usercontent.microsoft","livefilestore.com","my.microsoftpersonalcontent.com"],c=["api.onedrive.com"]');
paths.provider=emitPatchedChunk('keepit-graph-provider','assets/chunk-7XPOT35Y.js',
 'from"./chunk-VUEURUCM.js"','from"./'+paths.transfer.split('/')[1]+'"');
const connectionSource=source('onedrive-connection');
for(const file of ['./chunk-VUEURUCM.js','./chunk-7XPOT35Y.js','./AUTH_MODULE.js']){
 if(connectionSource.split(file).length!==2)throw Error('Unrecognized owner connection import: '+file);
}
paths.connection=emit('keepit-onedrive-connect',connectionSource
 .replace('./AUTH_MODULE.js','./'+paths.auth.split('/')[1])
 .replace('./chunk-VUEURUCM.js','./'+paths.transfer.split('/')[1])
 .replace('./chunk-7XPOT35Y.js','./'+paths.provider.split('/')[1]));
paths.notebook=emit('keepit-note-notebook',source('note-notebook'));
paths.drawing=emit('keepit-note-drawing',source('note-drawing').replaceAll('./NOTEBOOK_MODULE.js','./'+paths.notebook.split('/')[1]));
// Photos are shrunk (same proportions) as they are added, unless Settings says to keep originals.
paths.photoSize=emit('keepit-photo-size',source('photo-size'));
paths.editor=emitPatchedChunk('keepit-note-editor','assets/chunk-5ZHMQH23.js',
 'for(let[R,D]of b.entries()){let q=await Na(D);',
 'for(let[R,D]of b.entries()){b.length>1&&(f.lastChild.textContent="Adding image "+(R+1)+" of "+b.length+"\\u2026");let q=await Na(await(await import("./'+paths.photoSize.split('/')[1]+'")).fitPhoto(D),D.name||"Image");',
 // Photos further down a long note are decoded only when scrolled near (a 58-photo note on iPhone).
 '"img",{src:t(n.attrs.assetId),alt:n.attrs.alt,contenteditable:"false"',
 '"img",{src:t(n.attrs.assetId),alt:n.attrs.alt,loading:"lazy",decoding:"async",contenteditable:"false"',
 'insertImage:()=>$.click(),insertTable:ue',
 'insertImage:()=>$.click(),draw:async(image)=>{const {editDrawing}=await import("./'+paths.drawing.split('/')[1]+'");return editDrawing({editor:d,assets:l,selection:image?(()=>{const pos=d.view.posAtDOM(image.closest("figure"),0)-1;return {pos,node:d.state.doc.nodeAt(pos)}})():_n(d.state).figure,insertPosition:()=>ip(d.state),makeAsset:Na,canEdit:()=>!c&&d.isEditable});},insertTable:ue');
const noteUiSource=source('note-ui');
if(noteUiSource.split('./NOTEBOOK_MODULE.js').length!==3)throw Error('Expected two notebook imports in note-ui.');
paths.ui=emit('keepit-note-ui',noteUiSource.replace('./chunk-5ZHMQH23.js','./'+paths.editor.split('/')[1]).replaceAll('./NOTEBOOK_MODULE.js','./'+paths.notebook.split('/')[1]));
paths.link=emit('keepit-note-link',readFileSync('assets/keepit-note-link-256bd3efc430.js','utf8').replace('./keepit-note-ui-db4948167388.js','./'+paths.ui.split('/')[1]));
const SAVE_DRAFT_OLD=readFileSync('ops/ui/patches/save-draft.old.js','utf8').trim();
const SAVE_DRAFT_NEW=readFileSync('ops/ui/patches/save-draft.new.js','utf8').trim();
// A pending note can contain an ArrayBuffer instead of a Blob, or retain
// recovery metadata after its source bytes became unreadable.
paths.noteWorkspace=emitPatchedChunk('keepit-note-workspace','assets/chunk-O6257ALA.js',
 'bytes:e.blob.size,createdAt:e.createdAt',
 'bytes:e.blob?.size??e.blobData?.byteLength??0,pendingSourceUnavailable:e.blob==null&&e.blobData==null,createdAt:e.createdAt',
 // KI-092: a draft save used to re-check and copy EVERY picture of the note into memory at once
 // (on each change), which ran an iPhone out of memory with many photos. Now only pictures this
 // device has not stored yet are checked and stored, one at a time; stored ones are found by key alone.
 SAVE_DRAFT_OLD,SAVE_DRAFT_NEW,
 'async gcAssets(){','async gcAssets(){this.knownAssets?.clear();');
paths.entry=emit('library-app',source('library-app')
 .replaceAll('./keepit-note-link-256bd3efc430.js','./'+paths.link.split('/')[1])
 .replaceAll('./keepit-onedrive-connect-7eae6a4687c3.js','./'+paths.connection.split('/')[1])
 .replace('./chunk-O6257ALA.js','./'+paths.noteWorkspace.split('/')[1]));
const superseded=[proof.entry.replace(/^\//,''),'assets/library-app-bd256253b2c7.js',...Object.keys(proof.files).filter(p=>/^assets\/(?:keepit-note-ui-|keepit-note-drawing-|keepit-note-notebook-|keepit-note-editor-|keepit-note-link-|keepit-note-workspace-|keepit-auth-live-|keepit-onedrive-connect-|keepit-transfer-hosts-|keepit-graph-provider-)/.test(p))];
for(const path of superseded)delete proof.files[path];
let html=readFileSync('partners/connected/index.html','utf8');
// Microsoft's consumer OneDrive signed-download endpoints can differ from the Graph
// metadata hostname. Keep CSP narrow, allowing documented Microsoft file hosts;
// do not add wildcard Internet access or weaken script/object directives.
const fileHosts='https://my.microsoftpersonalcontent.com https://api.onedrive.com';
const allowedHosts='https://my.microsoftpersonalcontent.com https://*.my.microsoftpersonalcontent.com https://*.livefilestore.com https://api.onedrive.com';
if(!html.includes(allowedHosts)){
 if(!html.includes(fileHosts))throw Error('Expected OneDrive CSP anchor not found');
 html=html.replace(fileHosts,allowedHosts);
}
html=html.replaceAll(proof.entry,'/'+paths.entry).replaceAll('//assets/','/assets/');
writeFileSync('partners/connected/index.html',html);
proof.entry='/'+paths.entry;
for(const path of Object.values(paths))proof.files[path]=createHash('sha256').update(readFileSync(path)).digest('hex');
for(const path of ['partners/fundit/app/index.html','partners/fundit/app/app.mjs','partners/fundit/app/engine.mjs','partners/fundit/app/store.mjs','partners/fundit/app/backup.mjs','partners/fundit/app/rates.mjs','partners/fundit/app/xlsx-read.mjs','partners/fundit/app/profile-import.mjs','partners/fundit/app/FundIt-import-template.xlsx','partners/fundit/app/fundit.css','partners/connected/document-scanner.mjs','partners/connected/document-scan-engine.mjs','partners/connected/app-repository-sync.mjs','partners/connected/app-reset.mjs','partners/connected/pdf-bookmarks.mjs','partners/connected/app-repository-store.mjs','partners/connected/connected-nav.js','partners/connected/connected-nav.css','partners/design/spread-layout.js','thinkit/ae77075fb58b3483a94b/timeline.html','thinkit/ae77075fb58b3483a94b/assets/timeline.js','thinkit/ae77075fb58b3483a94b/assets/timeline.css','thinkit/ae77075fb58b3483a94b/assets/timeline-dates.js','thinkit/ae77075fb58b3483a94b/assets/timeline-host.js','thinkit/ae77075fb58b3483a94b/assets/timeline-host.css','thinkit/ae77075fb58b3483a94b/assets/sketch-shapes.js','thinkit/ae77075fb58b3483a94b/assets/sketch-diagram.js','thinkit/ae77075fb58b3483a94b/assets/mind-layout.js','partners/liveit/thinkit/connected-w18e-c15396/calendar-accounts.mjs','partners/liveit/thinkit/connected-w18e-c15396/calendar-ics.mjs','auth/google/index.html','auth/google/finish.js','auth/work/index.html','auth/work/finish.js','partners/connected/offline-originals-ui.mjs','partners/design/app-appearance.js','partners/design/app-appearance.css'])proof.files[path]=createHash('sha256').update(readFileSync(path)).digest('hex');
for(const path of Object.keys(proof.files))proof.files[path]=createHash('sha256').update(readFileSync(path)).digest('hex');
// Pin the full transitive compiled dependency graph, including older shared
// editor entry points still used by portable-note tools.
let grew=true;
while(grew){grew=false;for(const path of Object.keys(proof.files).filter(p=>p.startsWith('assets/')&&p.endsWith('.js'))){
 for(const match of readFileSync(path,'utf8').matchAll(/["'](\.\/[^"']+\.js)["']/g)){
  const dep='assets/'+match[1].slice(2);if(!proof.files[dep]){proof.files[dep]=createHash('sha256').update(readFileSync(dep)).digest('hex');grew=true;}
 }
}}
writeFileSync(proofPath,JSON.stringify(proof,null,2)+'\n');
writeFileSync('ops/ui/LIVE_STABILITY_MODULES.json',JSON.stringify({schema:'keepit.live-stability-modules.v1',baseline:'a87af0c10621aa233ca0ea8c30f52421f17e98bc',esbuild:version,paths},null,2)+'\n');
console.log(JSON.stringify(paths));
