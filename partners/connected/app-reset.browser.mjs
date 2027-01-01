// KI-096 Reset apps: one button in KeepIt Settings starts ThinkIt, TravelIt, FundIt and LiveIt fresh on this device,
// as if just installed, without touching KeepIt or the OneDrive folder; saved work opens again from KeepIt.
// Synthetic Microsoft and OneDrive services only.
import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join,extname,sep} from 'node:path';
import {createRequire} from 'node:module';
import {connectionFixture} from './owner-connection-fixture.mjs';
const require=createRequire(resolve(process.cwd(),'package.json')),{chromium,webkit}=require('playwright');
const root=resolve('.'),temp=mkdtempSync(join(tmpdir(),'owner-connect-'));
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(temp,'key'),'-out',join(temp,'cert'),'-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.webmanifest':'application/manifest+json'};
let uploadFixture;
const server=createServer({key:readFileSync(join(temp,'key')),cert:readFileSync(join(temp,'cert'))},(req,res)=>{
 if(req.method==='PUT'&&req.url.startsWith('/__calendar-upload?')){const parts=[];req.on('data',part=>parts.push(part));req.on('end',()=>{const q=new URL(req.url,'https://127.0.0.1').searchParams,data=Buffer.concat(parts);assert.ok(data.length,'Browser must transmit the actual upload bytes');const result=uploadFixture.acceptUpload(q.get('parent'),q.get('name'),data);res.writeHead(result.status,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'});res.end(JSON.stringify(result.value));});return;}
 const pathname=new URL(req.url,'https://127.0.0.1').pathname,file=resolve(root,'.'+pathname+(pathname.endsWith('/')?'index.html':''));
 try{assert.ok(file.startsWith(root+sep));assert.ok(statSync(file).isFile());res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(readFileSync(file));}catch{res.writeHead(404);res.end();}
});
let browser;
try{
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const origin='https://127.0.0.1:'+server.address().port;
 for(const engine of process.env.REFINEMENTS_CHROMIUM_ONLY?[chromium]:[chromium,webkit]){
 browser=await engine.launch({headless:true});const fixture=connectionFixture(origin,{writable:true});uploadFixture=fixture;fixture.uploadEndpoint=origin+'/__calendar-upload';
 async function device(){
  const context=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',viewport:{width:1200,height:900}});
  await context.route('**/*',fixture.route);const page=await context.newPage();
  await page.goto(origin+'/partners/connected/?connected-app=thinkit&connect-onedrive=1');
  await page.locator('#onedrive-signin').click();
  await page.locator('#connected-cloud-status[data-phase=connected]').waitFor({timeout:30000}).catch(async error=>{console.error('SYNTHETIC_CONNECTION_DIAGNOSTIC',await page.evaluate(()=>({phase:window.keepItConnectionState?.phase,message:document.getElementById('message')?.textContent,cloud:document.getElementById('connected-cloud-status')?.textContent,dialog:document.getElementById('onedrive-dialog')?.textContent})));throw error;});
  const frame=page.frameLocator('iframe[title="ThinkIt diagramming and Mind Map workspace"]');
  await frame.locator('#diStartCreate').waitFor();
  return {context,page,frame,editor:frame.frameLocator('#bmcFrame')};
 }
 async function files(device){
  await device.page.locator('#connected-apps-toggle').click();
  await device.page.getByRole('button',{name:'ThinkIt files',exact:true}).click();
  return device.page.getByRole('dialog',{name:'ThinkIt files in KeepIt'});
 }
 const first=await device();
 await first.frame.locator('#diStartCreate').click();await first.frame.locator('[data-project-mode=bmc]').click();
 await first.frame.locator('#projectStartName').fill('Synthetic reset project');
 await first.frame.getByRole('button',{name:'Create blank project',exact:true}).click();
 await first.editor.getByText('Ready · local project autosave').waitFor();
 await first.editor.getByRole('textbox',{name:'Value Propositions',exact:true}).fill('Kept safe in KeepIt');
 await first.page.waitForFunction(async()=>{
  const current=await document.querySelector('iframe[title="ThinkIt diagramming and Mind Map workspace"]').contentWindow.keepItAppFiles.capture();
  if(!current.payload.includes('Kept safe in KeepIt'))return false;
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(current.payload)),digest=[...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join('');
  const b=JSON.parse(localStorage.getItem('keepit-app-file-binding-v1:thinkit')||'null');return !!b&&b.revision!=='root'&&b.digest===digest;
 },null,{timeout:30000});
 // Let ThinkIt finish its own follow-up saves of the canvas before leaving (see KI-096: a canvas edited
 // a moment before a reset can reach KeepIt without its last edit).
 await first.page.waitForTimeout(3000);
 // KeepIt's own data, which Reset apps must never touch; and another app's data, which it clears too.
 await first.page.evaluate(()=>{localStorage.setItem('keepit-recent-journals','[{"itemId":"synthetic"}]');localStorage.setItem('fundit.hide','1');localStorage.setItem('liveit_visual_prefs_v051','{}');});
 const keepitBefore=await first.page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('keepit')&&!k.startsWith('keepit-app-file-binding-v1:')).sort());
 assert.ok((await first.page.evaluate(()=>Object.keys(localStorage).filter(k=>/^ThinkIt_/.test(k)).length))>0,'ThinkIt keeps data in this browser');
 // In KeepIt: Settings → Apps on this device → Reset apps, one confirmation.
 await first.page.goto(origin+'/partners/connected/?connected-app=keepit');
 await first.page.locator('#connected-cloud-status[data-phase=connected]').waitFor({timeout:30000});
 await first.page.evaluate(()=>document.getElementById('sidebar-settings').click());
 first.page.once('dialog',d=>{assert.match(d.message(),/Reset ThinkIt, TravelIt, FundIt and LiveIt on this device\?/);d.accept();});
 await first.page.getByRole('button',{name:'Reset apps',exact:true}).click();
 await first.page.getByText('Apps reset. Open ThinkIt, TravelIt, FundIt or LiveIt to load your saved work from KeepIt.').waitFor({timeout:20000});
 const after=await first.page.evaluate(async()=>({apps:Object.keys(localStorage).filter(k=>/^(ThinkIt_|thinkit[._-]|DiagramIt_|diagramit[._-]|fundit[._-]|liveit[._-]|travelit[._-])/i.test(k)),
  bindings:Object.keys(localStorage).filter(k=>k.startsWith('keepit-app-file-binding-v1:')),
  keepit:Object.keys(localStorage).filter(k=>k.startsWith('keepit')&&!k.startsWith('keepit-app-file-binding-v1:')).sort(),
  dbs:(await indexedDB.databases()).map(d=>d.name)}));
 assert.deepEqual(after.apps,[],'every app starts fresh');assert.deepEqual(after.bindings,[],'no app sync bindings left');
 assert.ok(!after.dbs.some(n=>/^(ThinkIt_|fundit|liveit|travelit)/i.test(n)),'app databases removed: '+after.dbs.join(', '));
 for(const k of keepitBefore)assert.ok(after.keepit.includes(k),`KeepIt's ${k} is kept`);
 assert.equal(await first.page.locator('#connected-cloud-status').getAttribute('data-phase'),'connected','still connected to the same OneDrive folder');
 // ThinkIt opens as if just installed, and the saved project loads from KeepIt.
 await first.page.goto(origin+'/partners/connected/?connected-app=thinkit');
 await first.page.locator('#connected-cloud-status[data-phase=connected]').waitFor({timeout:30000});
 const fresh=first.page.frameLocator('iframe[title="ThinkIt diagramming and Mind Map workspace"]');
 await fresh.locator('#diStartCreate').waitFor();
 let panel=await files(first);
 assert.equal(await panel.getByRole('button',{name:'Reset…'}).count(),0,'no per-app reset: one Reset apps in KeepIt Settings');
 await panel.getByRole('button',{name:'Synthetic reset project',exact:true}).click();
 await fresh.frameLocator('#bmcFrame').getByRole('textbox',{name:'Value Propositions',exact:true}).getByText('Kept safe in KeepIt').waitFor({timeout:30000});
 await first.context.close();
 // KeepIt itself is never reset; its Settings offer to sync a different OneDrive folder.
 {
  const context=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',viewport:{width:1200,height:900}});
  await context.route('**/*',fixture.route);const page=await context.newPage();
  await page.goto(origin+'/partners/connected/?connected-app=keepit&connect-onedrive=1');await page.locator('#onedrive-signin').click();
  await page.locator('#connected-cloud-status[data-phase=connected]').waitFor({timeout:30000});
  await page.evaluate(()=>document.getElementById('sidebar-settings').click());
  const choose=page.getByRole('button',{name:'Sync a different OneDrive folder…',exact:true});
  await choose.waitFor();await choose.click();
  await page.locator('#onedrive-dialog[open] #onedrive-browser:not([hidden])').waitFor({timeout:20000});
  await page.locator('#onedrive-use').waitFor();
  await context.close();
 }
 console.log('KEEPIT_APP_RESET_'+engine.name().toUpperCase()+'_PASS');
 await browser.close();
 }
}finally{if(browser)await browser.close();await new Promise(ok=>server.close(ok));rmSync(temp,{recursive:true,force:true});}
