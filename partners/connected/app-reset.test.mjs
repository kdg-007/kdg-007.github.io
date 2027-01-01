// Resetting an app clears only that app's data in this browser: never KeepIt's library, sign-in,
// bookmarks or Journals, and never another app's data. Synthetic keys only.
import assert from 'node:assert/strict';
import {appKeys,appDatabases,resetAppOnDevice,resetAllApps,appsStillUploading,RESETTABLE} from './app-reset.mjs';
import {freshWorkspaceKey,findFundWorkspace,findLiveWorkspace} from './app-repository-store.mjs';

const keys=['ThinkIt_v094','ThinkIt_v094_shadow_abc','thinkit.pencil.v1','thinkit-print-page-settings-v1','diagramit_v093_ui','DiagramIt_storage_probe',
 'travelit-trips-ui','app_appearance_v2','TravelIt_x','fundit.hide','fundit.calendar.v1','liveit_visual_prefs_v051','liveit.calendar.days.v1','LiveIt_W17D_Encrypted_Backup',
 'keepit-app-file-binding-v1:thinkit','keepit-app-file-binding-v1:thinkit:scope','keepit-app-file-binding-v1:travelit','keepit-maps-installed:abc','keepit-map-backup-pending',
 'keepit-device-id','keepit-pdf-bookmarks-v1:od:1','keepit-recent-journals','keepit-onedrive-1','keepit-msal-cache-key-1','keepit-photo-size','keepit-app-erased-v1:fundit:s','msal.token.keys','unrelated'];
const only=(app,expected)=>assert.deepEqual(appKeys(app,keys).sort(),expected.sort(),app);
only('thinkit',['ThinkIt_v094','ThinkIt_v094_shadow_abc','thinkit.pencil.v1','thinkit-print-page-settings-v1','diagramit_v093_ui','DiagramIt_storage_probe','keepit-app-file-binding-v1:thinkit','keepit-app-file-binding-v1:thinkit:scope']);
only('travelit',['travelit-trips-ui','app_appearance_v2','TravelIt_x','keepit-app-file-binding-v1:travelit','keepit-maps-installed:abc','keepit-map-backup-pending']);
only('fundit',['fundit.hide','fundit.calendar.v1','keepit-app-erased-v1:fundit:s']);
only('liveit',['liveit_visual_prefs_v051','liveit.calendar.days.v1','LiveIt_W17D_Encrypted_Backup']);
for(const app of Object.keys(RESETTABLE))for(const k of appKeys(app,keys))assert.ok(!/^keepit-(device|pdf|recent|onedrive|msal|photo)/.test(k)&&k!=='msal.token.keys',`${app} never clears KeepIt's ${k}`);
assert.throws(()=>appKeys('keepit',keys),/KeepIt itself/);
assert.deepEqual(appDatabases('fundit',['fundit-v1','keepit-app-file-copies-v1','KeepIt','ThinkIt_v094']),['fundit-v1']);
assert.ok(!appDatabases('thinkit',['keepit-thinkit-x','ThinkIt_v094']).includes('keepit-thinkit-x'));

// The reset itself, with stand-in storage and databases.
const store=init=>{const m=new Map(init);return {get length(){return m.size},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,removeItem:k=>m.delete(k),setItem:(k,v)=>m.set(k,v),_m:m};};
const local=store(keys.map(k=>[k,'1'])),session=store([['fundit.month','2026-12'],['keepit-x','1']]);
const deleted=[];const idb={databases:async()=>[{name:'fundit-v1'},{name:'keepit-app-file-copies-v1'},{name:'ThinkIt_v094'}],
 deleteDatabase(name){deleted.push(name);const req={};setTimeout(()=>req.onsuccess?.(),0);return req;}};
const r=await resetAppOnDevice('fundit',{local,session,idb,deviceCopies:async()=>2});
assert.deepEqual(deleted,['fundit-v1']);assert.equal(r.copies,2);assert.deepEqual(r.incomplete,[]);
assert.ok(!local._m.has('fundit.hide')&&!session._m.has('fundit.month'));
assert.ok(local._m.has('keepit-device-id')&&local._m.has('ThinkIt_v094')&&session._m.has('keepit-x'),'everything else stays');

// After an erase, the trashed workspace is never resurrected; exactly one live replacement is used.
assert.match(freshWorkspaceKey('fundit'),/^[0-9a-f-]{36}--fundit-workspace$/);
assert.throws(()=>freshWorkspaceKey('thinkit'));
const scope='a'.repeat(64),fundKey='aaaaaaaa-aaaa-5aaa-8aaa-aaaaaaaaaaaa--fundit-workspace';
const repo=(rows,trashed=true)=>({heads:async k=>k===fundKey?[{id:'h'}]:[],openSingle:async k=>k===fundKey&&trashed?{state:'deleted'}:{state:'ready',version:{key:k}},list:async()=>rows});
assert.equal((await findFundWorkspace(repo([]),scope)).state,'deleted','no replacement yet: still in Trash, not resurrected');
assert.equal((await findFundWorkspace(repo([{key:'b'.repeat(8)+'-bbbb-4bbb-8bbb-bbbbbbbbbbbb--fundit-workspace'}]),scope)).version.key.endsWith('--fundit-workspace'),true,'the fresh workspace is found');
assert.equal((await findFundWorkspace(repo([{key:'x--fundit-workspace'},{key:'y--fundit-workspace'}]),scope)).state,'review','two copies are never guessed between');
assert.equal((await findLiveWorkspace({heads:async()=>[{id:'h'}],openSingle:async()=>({state:'ready',version:{}}),list:async()=>[]},scope)).state,'ready','a live workspace is unchanged');
// Reset apps: every app at once, KeepIt untouched; apps with changes still on their way to OneDrive are named first.
{
 const l=store([['ThinkIt_v094','1'],['fundit.hide','1'],['liveit_x','1'],['travelit-ui','1'],['keepit-device-id','d'],['keepit-pdf-bookmarks-v1:x','[]'],
  ['keepit-app-file-binding-v1:thinkit',JSON.stringify({key:'k',revision:'root',digest:''})],['keepit-app-file-binding-v1:fundit',JSON.stringify({key:'k',revision:'abc'})]]);
 assert.deepEqual(appsStillUploading(l),['ThinkIt'],'ThinkIt has not finished its first save, FundIt is saved');
 const gone=[];const db={databases:async()=>[],deleteDatabase(n){gone.push(n);const r={};setTimeout(()=>r.onsuccess?.(),0);return r;},open(){const r={};setTimeout(()=>r.onerror?.(),0);return r;}};
 const all=await resetAllApps({local:l,session:store([]),idb:db});
 assert.deepEqual([...l._m.keys()].sort(),['keepit-device-id','keepit-pdf-bookmarks-v1:x'],'only KeepIt is left');
 assert.ok(['ThinkIt_v094','fundit-v1','liveit_w2_local_v1','travelit-foundation'].every(n=>gone.includes(n)));assert.deepEqual(all.incomplete,[]);
}
console.log('KEEPIT_APP_RESET_PASS');
