import {APP_FOLDERS,createAppRepository,hashText,newFileKey,travelWorkspaceKey,findTravelWorkspace,projectFileKey,liveWorkspaceKey,findLiveWorkspace,fundWorkspaceKey,findFundWorkspace,freshWorkspaceKey} from './app-repository-store.mjs?v=reset-1';
import {RESETTABLE,resetAppOnDevice} from './app-reset.mjs?v=1';
import {mountTravelCalendar} from './travel-calendar.mjs?v=2';
import {createSyncBindings} from './app-sync-bindings.mjs?v=1';

const FRAMES={
 thinkit:'/thinkit/ae77075fb58b3483a94b/index.html',
 liveit:'/partners/liveit/thinkit/connected-w18e-c15396/index.html',
 travelit:'/partners/travelit/thinkit/afda98f5ced9406d0fe5/index.html',
 fundit:'/partners/fundit/app/index.html'
};
const request=req=>new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
let cache;
async function cacheRecords(mode,work){
 if(!cache){
  const open=indexedDB.open('keepit-app-file-copies-v1',1);
  open.onupgradeneeded=()=>open.result.createObjectStore('files',{keyPath:'cacheKey'}).createIndex('scopeKey','scopeKey');
  cache=request(open).catch(error=>{cache=null;throw error;});
 }
 const db=await cache, tx=db.transaction('files',mode);
 const done=new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('Local copy transaction failed.'));});
 try{const value=await work(tx.objectStore('files'));await done;return value;}
 catch(error){await done.catch(()=>{});throw error;}
}
function make(tag,label,into){const element=document.createElement(tag);element.textContent=label;into.append(element);return element;}

export function mountAppRepository({getLibrary}){
 const app=new URL(location.href).searchParams.get('connected-app'),folder=APP_FOLDERS[app];
 if(!Object.hasOwn(FRAMES,app)||!folder)return;
 const saveSession=crypto.randomUUID();
 const settingsKey=`keepit-app-file-binding-v1:${app}`;
 const contentLabel=app==='travelit'?'Trips':app==='thinkit'?'Project':'Workspace';
 let tabStorage;try{tabStorage=window.sessionStorage;}catch{}
 const bindings=createSyncBindings({storage:localStorage,session:tabStorage,key:settingsKey});
 const loadBinding=(identity,scope)=>bindings.load(identity,scope);
 const saveBinding=value=>bindings.save(value);
 const scopeKey=`${settingsKey}:scope`;
 const appFrame=()=>{
  const accepted=new Set([FRAMES[app],...(app==='thinkit'?['/thinkit/36f8901ec722db162bcf/index.html']:[]),...(app==='travelit'?['/partners/travelit/thinkit/afda98f5ced9406d0fe5/trips.html']:[])]);
  const frame=[...document.querySelectorAll('iframe')].find(node=>accepted.has(new URL(node.src,location.href).pathname));
  try{if(frame?.contentWindow.location.origin===location.origin&&accepted.has(frame.contentWindow.location.pathname))return frame;}catch{}
  return null;
 };
 const adapter=()=>appFrame()?.contentWindow?.keepItAppFiles;
 const syncTravelCalendar=app==='liveit'?mountTravelCalendar({frame:appFrame,getLibrary}):null;
 const connected=async()=>{
  const library=getLibrary();
  if(!library?.isCloud||library.readOnly)throw Error('Connect your KeepIt folder to browse or sync files on OneDrive.');
  const scope=await hashText(JSON.stringify([library.fs.homeId,library.fs.driveId,library.root.item.id]));
  const isCurrent=()=>getLibrary()===library;
  if(!isCurrent())throw Error('The selected KeepIt folder changed.');
  localStorage.setItem(scopeKey,scope);
  return {scope,repo:createAppRepository({app,library,isCurrent}),isCurrent};
 };
 const remember=async(scope,envelope)=>cacheRecords('readwrite',async store=>{
  const scopeKey=`${app}:${scope}`,prefix=`${scopeKey}:${envelope.key}:`;
  await request(store.put({cacheKey:prefix+envelope.revision,scopeKey,scope,app,...envelope}));
  if(envelope.parent!=='root')await request(store.delete(prefix+envelope.parent));
 });
 const hasDeviceRevision=(scope,key,revision)=>cacheRecords('readonly',store=>request(store.getKey(`${app}:${scope}:${key}:${revision}`)));
 const localFiles=scope=>cacheRecords('readonly',store=>request(store.index('scopeKey').getAll(`${app}:${scope}`)));
 const panel=document.createElement('dialog');panel.className='settings-dialog';panel.setAttribute('aria-label',`${folder} files in KeepIt`);
 panel.style.cssText='width:min(480px,92vw);max-height:82dvh;overflow:auto;padding:18px';
 make('h2',`${folder} files`,panel);
 make('p',`KeepIt / ${folder}`,panel);
 const status=make('p','Choose a file to open, or save your current work here.',panel);status.setAttribute('role','status');
 const controls=make('div','',panel);controls.style.cssText='display:flex;flex-wrap:wrap;gap:8px';
 const action=(label,run,into=controls)=>{
  const button=make('button',label,into);button.type='button';button.className='secondary';
  button.addEventListener('click',()=>void run());return button;
 };
 const list=make('div','',panel);list.style.cssText='display:grid;gap:8px;margin-top:14px';
 document.body.append(panel);
 let task=null,showTrash=false,resyncRequested=false;
 let mapsPending=app==='travelit'&&localStorage.getItem('keepit-map-backup-pending')==='true';
 new MutationObserver(()=>{if(/saved|sync|trash|restore|pending|version|connect/i.test(status.textContent))adapter()?.syncStatus?.(status.textContent);}).observe(status,{childList:true,characterData:true,subtree:true});
 function run(work,{quiet=false,retry=false}={}){
  if(task){if(quiet){if(retry)resyncRequested=true;return task;}return task.then(()=>run(work));}
  for(const button of panel.querySelectorAll('button'))if(button.textContent!=='Close')button.disabled=true;
  task=Promise.resolve().then(work).catch(error=>{
   status.textContent=error.message||'App file operation failed.';
   adapter()?.syncStatus?.(status.textContent);
   if(!quiet)console.warn('KeepIt app files:',error.message);
  }).finally(()=>{
   task=null;for(const button of panel.querySelectorAll('button'))button.disabled=false;
   if(resyncRequested){resyncRequested=false;queueMicrotask(()=>auto(true));}
  });
  return task;
 }
 async function snapshot(){const client=adapter();if(!client)throw Error(`${folder} is still opening.`);return client.capture();}
 async function openDeviceCopy(copy,scope,isCurrent=()=>true){
  if(copy?.scope!==scope||copy.app!==app||typeof copy.payload!=='string')throw Error('This device copy does not belong to the selected app and library.');
  const expected=copy.localOnly?copy.revision:copy.digest;
  if(await hashText(copy.payload)!==expected)throw Error('This device copy could not be verified. Your open work is retained.');
  if(!isCurrent())throw Error('The selected KeepIt folder changed.');
  return openCopy(copy,scope,isCurrent);
 }
 async function browseDeviceCopies(reason=''){
  list.replaceChildren();
  const scope=loadBinding()?.scope||localStorage.getItem(scopeKey);
  if(!scope){status.textContent='No KeepIt copies have been saved on this device yet. Your current work remains in the app.';return;}
  const copies=await localFiles(scope);
  const heads=copies.filter(copy=>!copies.some(next=>next.key===copy.key&&next.parent===copy.revision));
  for(const row of heads)action(`${row.title} · device copy`,()=>run(()=>openDeviceCopy(row,scope)),list);
  status.textContent=heads.length
   ?(reason?reason+' ':'')+'Showing copies saved on this device. Newer OneDrive changes are not included.'
   :(reason?reason+' ':'')+'No saved KeepIt copies are available on this device. Your current work remains in the app.';
 }
 async function browse(){
  list.replaceChildren();status.textContent=showTrash?'Loading Trash…':'Loading saved files…';
  if(!navigator.onLine){await browseDeviceCopies('Offline.');return;}
  let cloud,files;
  try{
   cloud=await connected();
   files=(await cloud.repo.list({includeTrashed:true})).filter(file=>file.trashed===showTrash);
  }catch{
   await browseDeviceCopies('KeepIt could not be reached.');return;
  }
  for(const file of files){
   const row=make('div','',list);row.style.cssText='display:flex;gap:8px;align-items:center;flex-wrap:wrap';
   if(file.trashed){action('Restore '+file.title,()=>run(()=>changeFileState(file,false)),row);continue;}
   action(file.kind==='map'?'Install '+file.title+' on this device':file.title,()=>run(async()=>{
   const heads=await cloud.repo.heads(file.key);
   if(!heads.length)throw Error('This file has no complete revision yet.');
   if(heads.length===1){const version=await cloud.repo.open(file.key,heads[0].id);await openCopy(version,cloud.scope,cloud.isCurrent);return;}
   list.replaceChildren();status.textContent='Conflicting versions were preserved. Choose a version to open.';
   for(const head of heads)action(`Open version ${head.modified||head.id.slice(0,8)}`,()=>run(async()=>{
    await openCopy(await cloud.repo.open(file.key,head.id),cloud.scope,cloud.isCurrent);
   }),list);
  }),row);
   if(file.revision)action('Move '+file.title+' to Trash',()=>run(()=>changeFileState(file,true)),row);
  }
  for(const row of (await localFiles(cloud.scope)).filter(row=>row.localOnly))action(row.title,()=>run(()=>openDeviceCopy(row,cloud.scope,cloud.isCurrent)),list);
  status.textContent=showTrash?(files.length?'Restore a file from Trash.':'Trash is empty.'):(files.length?'Choose a file in KeepIt.':'This folder is empty. New work saves here when KeepIt is connected.');
 }
 async function changeFileState(file,remove){
  if(remove&&!window.confirm('Move “'+file.title+'” to Trash in KeepIt? You can restore the saved file later.'))return;
  const cloud=await connected();
  const latest=loadBinding();
  // A background save in this same mount may have advanced the listed row.
  // Only adopt our own acknowledged revision; remote and other-tab changes
  // still require an explicit refresh and the repository's head check.
  const own=remove&&latest?.scope===cloud.scope&&latest.key===file.key&&latest.localSaveSession===saveSession&&latest.localSaveRevision===latest.revision;
  const expected=own?latest.revision:file.revision;
  const result=remove?await cloud.repo.trash(file.key,expected):await cloud.repo.restore(file.key,expected);
  if(result.conflict)throw Error('Another device changed this file. Refresh its versions before continuing.');
  if(!cloud.isCurrent())throw Error('The selected KeepIt folder changed.');
  const binding=loadBinding();
  if(binding?.scope===cloud.scope&&binding.key===file.key)saveBinding({...binding,revision:result.envelope.revision,trashed:remove,digest:remove?binding.digest:result.envelope.digest});
  await browse();status.textContent=remove?'Moved to KeepIt Trash. The copy open on this device is retained.':'Restored in KeepIt.';
 }
 async function openCopy(version,scope,isCurrent=()=>true,{background=false}={}){
  const client=adapter();if(!client)throw Error(`${folder} is still opening.`);
  if(version.kind==='trash'){
   const binding=loadBinding();
   if(binding?.key===version.key)saveBinding({...binding,trashed:true,revision:version.revision});
   status.textContent='This saved file is in Trash. Restore it in '+folder+' files to resume sync.';return false;
  }
  if(version.kind==='map'){
   if(!isCurrent())throw Error('The selected KeepIt folder changed.');
   await remember(scope,version);await client.installMap(version.payload);
   status.textContent=`Installed “${version.title}” for offline use on this device.`;return;
  }
  const current=await client.capture({opening:true}), binding=current?loadBinding(current.identity,scope):loadBinding();
  const currentDigest=current&&await hashText(current.payload);
  if(current&&!current.empty&&!(binding?.scope===scope&&binding.key===version.key&&binding.digest===currentDigest)){
   if(background)return false;
   if(!window.confirm(`Open “${version.title}” in ${folder}? Your current work will be kept as a local recovery copy.`))return;
   const key=newFileKey(current.title), revision=await hashText(current.payload);
   await remember(scope,{key,title:`${current.title} (local recovery)`,payload:current.payload,revision,parent:'root',localOnly:true});
  }
  if(!isCurrent())throw Error('The selected KeepIt folder changed.');
  await remember(scope,version);
  if(!isCurrent())throw Error('The selected KeepIt folder changed.');
  const applied=await client.open(version.payload,current?.token);
  saveBinding(version.localOnly?null:{scope,key:version.key,revision:version.revision,digest:await hashText(applied.payload),identity:applied.identity});
  status.textContent=`Opened “${version.title}” in ${folder}.`;
  if(!background)panel.close();
  return true;
 }
 // A conflict stays pending until resolved, so opening the files panel shows the choice instead of the file list.
 let pendingConflict=null;
 async function showConflict({cloud,binding,current,digest}){
  const client=adapter(),heads=await cloud.repo.heads(binding.key);
  status.textContent='Another device saved a different version to KeepIt. Your edits here are safe. Choose which version to keep.';
  if(heads.length!==1){status.textContent='KeepIt holds several versions. Choose one below to open; your edits here are kept as a recovery copy.';pendingConflict=null;await browse();return;}
  list.replaceChildren();
  const keep=action("Keep this device's version",()=>run(async()=>{
   const again=await cloud.repo.save({key:binding.key,parent:heads[0].id,title:current.title,payload:current.payload});
   if(again.conflict)throw Error('KeepIt changed again while saving. Try once more.');
   if(!cloud.isCurrent())throw Error('The selected KeepIt folder changed.');
   saveBinding({...binding,revision:again.envelope.revision,digest});await remember(cloud.scope,again.envelope);
   pendingConflict=null;list.replaceChildren();status.textContent="Kept this device's version in KeepIt. The other version stays in KeepIt's history.";
   client?.syncStatus?.(contentLabel+' saved in KeepIt.');
  }),list);keep.className='primary';
  action('Use the version from KeepIt',()=>run(async()=>{const other=await cloud.repo.open(binding.key,heads[0].id);if(await openCopy(other,cloud.scope,cloud.isCurrent)===true)pendingConflict=null;}),list);
 }
 let lastRead=0;
 async function sync({newFile=false,quiet=false}={}){
  const client=adapter();if(!client){if(quiet)return;throw Error(`${folder} is still opening.`);}
  const current=await client.capture();if(!current){if(quiet)return;throw Error('Open a saved workspace or project first.');}
  const cloud=await connected();
  let binding=loadBinding(current.identity,cloud.scope);
  if(!newFile&&binding?.trashed&&binding.identity===current.identity){status.textContent='This saved file is in Trash. Restore it or save a new copy to resume sync.';return;}
  if(!newFile&&app==='thinkit'&&(!binding||binding.identity!==current.identity)){
   if(current.empty)return;
   const key=await projectFileKey(cloud.scope,current.identity,current.title);
   const heads=await cloud.repo.heads(key);
   if(heads.length){
    const found=await cloud.repo.openSingle(key);
    if(found.state==='ready'&&found.version.digest===await hashText(current.payload)){
     await remember(cloud.scope,found.version);
     if(!cloud.isCurrent())throw Error('The selected KeepIt folder changed.');
     binding={scope:cloud.scope,key,revision:found.version.revision,digest:found.version.digest,identity:current.identity};saveBinding(binding);
    }else{status.textContent='This project has another saved version in KeepIt. Open ThinkIt files to review it.';return;}
   }else{binding={scope:cloud.scope,key,revision:'root',digest:'',identity:current.identity};saveBinding(binding);}
  }
  if(!newFile&&!binding&&['travelit','liveit','fundit'].includes(app)){
   if(quiet&&Date.now()-lastRead<15000)return;
   lastRead=Date.now();
   const found=app==='liveit'?await findLiveWorkspace(cloud.repo,cloud.scope):app==='fundit'?await findFundWorkspace(cloud.repo,cloud.scope):await findTravelWorkspace(cloud.repo);
   if(found.state==='ready'){
    const digest=await hashText(current.payload);
    if(current.empty){if(await openCopy(found.version,cloud.scope,cloud.isCurrent,{background:true}))adapter()?.syncStatus?.(contentLabel+' opened from KeepIt.');return;}
    if(digest===found.version.digest){
     await remember(cloud.scope,found.version);
     if(!cloud.isCurrent())throw Error('The selected KeepIt folder changed.');
     saveBinding({scope:cloud.scope,key:found.version.key,revision:found.version.revision,digest,identity:current.identity});
     adapter()?.syncStatus?.(contentLabel+' saved in KeepIt.');return;
    }
    const message=contentLabel+' saved on this device · Open '+folder+' files to review the KeepIt workspace.';
    status.textContent=message;adapter()?.syncStatus?.(message);
    if(!quiet)throw Error('This device has its own work. Open the KeepIt workspace explicitly to keep a local recovery copy.');
    return;
   }
   if(found.state==='deleted'&&!(typeof erasedHere==='function'&&erasedHere(cloud.scope)&&!current.empty)){status.textContent='The '+folder+' workspace is in Trash. Restore it in '+folder+' files.';adapter()?.syncStatus?.(status.textContent);return;}
   if(found.state==='review'){
    adapter()?.syncStatus?.('Open '+folder+' files to choose a KeepIt workspace.');
    if(!quiet)throw Error('Choose which '+folder+' workspace to open from KeepIt.');
    return;
   }
   if(current.empty){adapter()?.syncStatus?.('No saved '+folder+' workspace found in KeepIt.');return;}
   let key=app==='liveit'?liveWorkspaceKey(cloud.scope):app==='fundit'?fundWorkspaceKey(cloud.scope):travelWorkspaceKey(cloud.scope);
   // The usual workspace was erased (it is in Trash): new work starts in a fresh workspace file.
   if(found.state==='deleted'||(await cloud.repo.heads(key)).length){key=freshWorkspaceKey(app);try{localStorage.removeItem(erasedKey(cloud.scope));}catch{}}
   if(!cloud.isCurrent())return;
   binding={scope:cloud.scope,key,revision:'root',digest:'',identity:current.identity};
   saveBinding(binding);
  }
  if(!newFile&&binding.identity!==current.identity){if(quiet)return;throw Error('Save this work as a new KeepIt file.');}
  const digest=await hashText(current.payload);
  const clean=!newFile&&digest===binding.digest;
  if(clean&&quiet&&Date.now()-lastRead<(app==='thinkit'?60000:15000))return;
  if(!newFile&&cloud.scope!==binding.scope)throw Error('This file is linked to a different KeepIt folder.');
  if(clean){
   lastRead=Date.now();
   const heads=await cloud.repo.heads(binding.key);
   if(heads.length===1&&heads[0].id!==binding.revision){
    const newer=await cloud.repo.open(binding.key,heads[0].id);
    if(await openCopy(newer,cloud.scope,cloud.isCurrent,{background:true}))status.textContent=contentLabel+' updated from KeepIt.';
   }else if(heads.length!==1){status.textContent='Review the file versions in KeepIt before continuing.';client.syncStatus?.(status.textContent);}
   else{
    if(!quiet){
     if(!await hasDeviceRevision(cloud.scope,binding.key,binding.revision)){
      const original=await cloud.repo.open(binding.key,binding.revision);
      await remember(cloud.scope,original);
     }
     if(!cloud.isCurrent())throw Error('The selected KeepIt folder changed.');
     status.textContent=`Up to date with KeepIt / ${folder}.`;
    }
    client.syncStatus?.(contentLabel+' saved in KeepIt.');
   }
   return;
  }
  if(newFile&&!(binding?.scope===cloud.scope&&binding.identity===current.identity&&binding.revision==='root')){
   binding={scope:cloud.scope,key:newFileKey(current.title),revision:'root',digest:'',identity:current.identity};
   saveBinding(binding);
  }
  client.syncStatus?.(contentLabel+' saved on this device · Syncing with KeepIt…');
  const result=await cloud.repo.save({key:binding.key,parent:binding.revision,title:current.title,payload:current.payload});
  if(result.conflict){
   if(result.envelope)await remember(cloud.scope,result.envelope);
   // Another device saved first. Nothing is merged silently: offer the two plain choices. Either way nothing is lost:
   // keeping this device's version leaves the other in KeepIt's history; using KeepIt's keeps this one as a recovery copy.
   pendingConflict={cloud,binding,current,digest};
   client.syncStatus?.('Another device saved a different '+folder+' version. Open '+folder+' files to choose which to keep.');
   await showConflict(pendingConflict);
   return;
  }
  if(!cloud.isCurrent())throw Error('The selected KeepIt folder changed.');
  saveBinding({...binding,revision:result.envelope.revision,digest,localSaveSession:saveSession,localSaveRevision:result.envelope.revision});
  await remember(cloud.scope,result.envelope);
  // A save acknowledgement covers exactly the captured payload. Edits that
  // arrive during an upload must get another pass before we report all saved.
  let latest;try{latest=await client.capture();}catch{}
  if(!latest||latest.identity!==current.identity||await hashText(latest.payload)!==digest){
   status.textContent='Latest changes saved on this device · KeepIt sync pending.';
   client.syncStatus?.(status.textContent);
   if(latest)resyncRequested=true;
   return;
  }
  pendingConflict=null;status.textContent=`Saved and verified in KeepIt / ${folder}.`;
  client.syncStatus?.(contentLabel+' saved in KeepIt.');
 }
 action('Save current work as new file',()=>run(async()=>{await sync({newFile:true});const result=status.textContent;await browse();status.textContent=result;}));
 action('Sync edits now',()=>run(()=>sync()));
 if(app==='travelit')action('Save an offline map',()=>run(async()=>{
  const client=adapter(),maps=await client?.listMaps();
  if(!maps?.length)throw Error('Install an offline map in TravelIt first.');
  list.replaceChildren();status.textContent='Choose an installed map to save in KeepIt.';
  for(const map of maps)action(map.name,()=>run(async()=>{
   const cloud=await connected(),payload=await client.captureMap(map.id),title=map.name;
   const result=await cloud.repo.save({key:newFileKey(title),parent:'root',title,payload,kind:'map'});
   if(result.conflict)throw Error('The map file changed. Try again.');
   await remember(cloud.scope,result.envelope);await browse();status.textContent=`Saved and verified “${title}” in KeepIt / TravelIt.`;
  }),list);
 }));
 const trashToggle=action('Show Trash',()=>run(async()=>{showTrash=!showTrash;trashToggle.textContent=showTrash?'Show active files':'Show Trash';await browse();}));
 async function backupMaps(){
  const client=adapter(),maps=await client?.listMaps?.();if(!maps)return;
  const cloud=await connected();
  for(const map of maps){
   const payload=await client.captureMap(map.id),key=await projectFileKey(cloud.scope,'map:'+map.id,map.name),heads=await cloud.repo.heads(key);
   let parent='root';
   if(heads.length){
    if(heads.length!==1)throw Error('Review the saved versions of '+map.name+' in TravelIt files.');
    const previous=await cloud.repo.open(key,heads[0].id);
    if(previous.kind==='trash')continue;
    if(previous.digest===await hashText(payload))continue;
    parent=previous.revision;
   }
   const result=await cloud.repo.save({key,parent,title:map.name,payload,kind:'map'});
   if(result.conflict)throw Error('The saved map changed. Review its versions in TravelIt files.');
   await remember(cloud.scope,result.envelope);markMapSeen(cloud.scope,key+'@'+result.envelope.revision);
  }
  mapsPending=false;localStorage.removeItem('keepit-map-backup-pending');
  if(maps.length)status.textContent='Offline maps saved and verified in KeepIt / TravelIt.';
 }
 // Offline maps backed up from another device install here by themselves, once per saved version.
 const seenMapsKey=scope=>'keepit-maps-installed:'+scope;
 const seenMaps=scope=>{try{return new Set(JSON.parse(localStorage.getItem(seenMapsKey(scope))||'[]'))}catch{return new Set()}};
 function markMapSeen(scope,id){const seen=seenMaps(scope);seen.add(id);try{localStorage.setItem(seenMapsKey(scope),JSON.stringify([...seen].slice(-500)))}catch{}}
 let lastMapRestore=0;
 async function restoreMaps(){
  const client=adapter();if(!client?.installMap)return;
  const cloud=await connected(),seen=seenMaps(cloud.scope),files=(await cloud.repo.list()).filter(file=>file.kind==='map'&&!file.trashed&&file.revision);
  let installed=0;
  for(const file of files){
   const id=file.key+'@'+file.revision;if(seen.has(id))continue;
   const heads=await cloud.repo.heads(file.key);if(heads.length!==1)continue;
   const version=await cloud.repo.open(file.key,heads[0].id);if(version.kind!=='map'||!cloud.isCurrent())continue;
   await client.installMap(version.payload);markMapSeen(cloud.scope,id);installed++;
  }
  if(installed)status.textContent=`Installed ${installed} offline map${installed===1?'':'s'} saved from another device.`;
 }
 if(app==='travelit')document.addEventListener('travelit-maps-change',()=>{mapsPending=true;localStorage.setItem('keepit-map-backup-pending','true');const work=()=>run(backupMaps);if(task)void task.then(work);else void work();});
 // Reset: this app only, never KeepIt. "Reset this device" clears what the app keeps in this browser; saved work
 // in KeepIt stays and opens again. "Erase this app's work" also moves its saved files to KeepIt Trash.
 const erasedKey=scope=>`keepit-app-erased-v1:${app}:${scope}`;
 function erasedHere(scope){try{return !!localStorage.getItem(erasedKey(scope));}catch{return false;}}
 const deleteDeviceCopies=()=>cacheRecords('readwrite',async store=>{let n=0;for(const row of await request(store.getAll()))if(row.app===app){await request(store.delete(row.cacheKey));n++;}return n;});
 async function unsavedWork(){
  const client=adapter();if(!client)return {unknown:false,unsaved:false};
  const current=await client.capture().catch(()=>null);
  if(!current||current.empty)return {unknown:false,unsaved:false};
  let scope=null;try{scope=localStorage.getItem(scopeKey);}catch{}
  const binding=loadBinding(current.identity,scope||undefined),digest=await hashText(current.payload);
  return {unknown:!scope,unsaved:!(binding&&binding.digest===digest&&!binding.trashed),title:current.title};
 }
 async function wipeDevice(){
  status.textContent=`Resetting ${folder} on this device…`;
  const frame=appFrame();if(frame){frame.src='about:blank';await new Promise(r=>setTimeout(r,500));}
  const result=await resetAppOnDevice(app,{deviceCopies:deleteDeviceCopies});
  if(result.incomplete.length)console.warn('KeepIt reset: still open',result.incomplete);
  return result;
 }
 async function resetDevice(){
  let state=await unsavedWork();
  if(state.unsaved&&getLibrary()?.isCloud&&navigator.onLine){
   if(!window.confirm(`“${state.title||folder}” has changes on this device that are not saved in KeepIt yet. Save them to KeepIt first?`))return;
   await sync();state=await unsavedWork();
  }
  if(state.unsaved){
   const typed=window.prompt(`Your current ${folder} work is not saved in KeepIt and will be lost on this device. Type ${folder.toUpperCase()} to reset anyway.`);
   if((typed||'').trim().toUpperCase()!==folder.toUpperCase()){status.textContent='Reset cancelled. Nothing was changed.';return;}
  }else if(!window.confirm(`Reset ${folder} on this device? Its settings and copies kept in this browser are cleared. Your work saved in KeepIt stays and opens again.`))return;
  await wipeDevice();location.reload();
 }
 async function eraseWork(){
  const cloud=await connected();
  const files=(await cloud.repo.list()).filter(file=>file.revision&&file.kind!=='map');
  const typed=window.prompt(`Erase all ${folder} work? ${files.length} saved file${files.length===1?'':'s'} move to KeepIt Trash (you can restore them there), and ${folder} is reset on this device. Other devices keep their own copy until they are reset. Type ERASE ${folder.toUpperCase()} to continue.`);
  if((typed||'').trim().toUpperCase()!==`ERASE ${folder.toUpperCase()}`){status.textContent='Erase cancelled. Nothing was changed.';return;}
  const kept=[];
  for(const file of files){
   status.textContent=`Moving ${file.title} to KeepIt Trash…`;
   const result=await cloud.repo.trash(file.key,file.revision);
   if(result.conflict)kept.push(file.title);
  }
  if(kept.length){status.textContent=`Not erased: ${kept.join(', ')} changed on another device. Refresh and try again. Nothing on this device was reset.`;return;}
  try{localStorage.setItem(erasedKey(cloud.scope),new Date().toISOString());}catch{}
  await wipeDevice();location.reload();
 }
 function showReset(){
  list.replaceChildren();
  status.textContent=`Reset ${folder} only. KeepIt, its library and the other apps are not touched.`;
  const box=(title,text,label,work,danger)=>{const card=make('div','',list);card.style.cssText='border:1px solid var(--line,#d8d4c8);border-radius:10px;padding:10px 12px;display:grid;gap:6px';
   make('strong',title,card);make('p',text,card).style.margin='0';const b=action(label,()=>run(work),card);if(danger)b.style.color='#b3261e';return b;};
  box('Reset this device',`Clears ${folder}'s settings, drafts and copies kept in this browser, then reopens ${folder}. Work saved in KeepIt stays and opens again. You are asked first if anything is not saved yet.`,`Reset ${folder} on this device`,resetDevice);
  box(`Erase ${folder} work`,`Moves every saved ${folder} file in KeepIt to Trash (restore them from Trash if needed) and resets this device.${app==='travelit'?' Offline maps are kept.':''} New work starts fresh.`,`Erase all ${folder} work`,eraseWork,true);
 }
 action('Reset…',()=>run(async()=>showReset()));
 action('Device copies',()=>run(()=>browseDeviceCopies()));
 action('Refresh files',()=>run(browse));
 action('Close',()=>panel.close());
 const openPanel=()=>{panel.showModal();void run(()=>pendingConflict?showConflict(pendingConflict):browse());};
 function install(){
  const menu=document.getElementById('connected-apps-list');
  if(!menu||menu.querySelector('[data-keepit-app-files]'))return;
  const button=action(`${folder} files`,()=>{
   menu.hidden=true;document.getElementById('connected-apps-toggle')?.setAttribute('aria-expanded','false');openPanel();
  },menu);
  button.dataset.keepitAppFiles='true';
 }
 const observer=new MutationObserver(()=>{install();if(document.querySelector('[data-keepit-app-files]'))observer.disconnect();});
 observer.observe(document.body,{childList:true,subtree:true});install();
 function auto(force=false){
  if(document.hidden)return;
  if(!navigator.onLine){adapter()?.syncStatus?.('Saved on this device · Waiting for a connection to sync.');return;}
  if(syncTravelCalendar)void syncTravelCalendar(force);
  if(getLibrary()?.isCloud){const pending=run(()=>sync({quiet:true}),{quiet:true,retry:true});if(mapsPending)void pending.then(()=>run(backupMaps,{quiet:true}));
   if(app==='travelit'&&(force||Date.now()-lastMapRestore>300000)){lastMapRestore=Date.now();void pending.then(()=>run(restoreMaps,{quiet:true}));}}
  else {
   const phase=window.keepItConnectionState?.phase;
   const next={connecting:'Connecting to KeepIt…',connected:'Opening your KeepIt library…',waiting:'Waiting for OneDrive. Sync will retry.',signin:'Reconnect KeepIt to resume sync.','choose-folder':'Choose your KeepIt folder to sync.',error:'Reconnect KeepIt to resume sync.'}[phase]||'Connect KeepIt to sync across devices.';
   adapter()?.syncStatus?.('Saved on this device · '+next);
  }
 }
 const resume=()=>{lastRead=0;auto(true);};
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)resume();});
 window.addEventListener('focus',resume);
 window.addEventListener('online',resume);
 window.addEventListener('offline',()=>auto());
 window.addEventListener('keepit-library-ready',resume);
 window.addEventListener('connected-workspace-ready',resume);
 window.addEventListener('keepit-connection-state',event=>{if(['connected','signin','choose-folder','error'].includes(event.detail?.phase))resume();});
 window.addEventListener('storage',event=>{if(event.key==='keepit-app-file-binding-v1:travelit')resume();});
 let savedStatus=null,savedObserver=null;
 let liveDocument=null;
 function observeSaves(){
  if(app==='liveit'){
   const frame=appFrame(),doc=frame?.contentDocument;
   if(doc&&doc!==liveDocument){liveDocument=doc;frame.contentWindow.addEventListener('liveit-workspace-change',resume);}
   return;
  }
  if(app!=='thinkit')return;
  const node=appFrame()?.contentDocument?.getElementById('saveStatus');
  if(!node||node===savedStatus)return;savedObserver?.disconnect();savedStatus=node;
  savedObserver=new MutationObserver(()=>{if(node.dataset.state==='saved')resume();else adapter()?.syncStatus?.('Saving on this device · KeepIt sync pending.');});
  savedObserver.observe(node,{attributes:true,attributeFilter:['data-state']});
 }
 window.addEventListener('connected-workspace-ready',observeSaves);
 const watchFrame=new MutationObserver(observeSaves);watchFrame.observe(document.body,{childList:true,subtree:true});
 if(app==='travelit')document.addEventListener('travelit-workspace-change',()=>{if(task)void task.then(resume);else resume();});
 if(app==='fundit')document.addEventListener('fundit-workspace-change',()=>{if(task)void task.then(resume);else resume();});
 observeSaves();auto();
 setInterval(auto,15000);
}
