// KI-096 Reset an app (here ThinkIt) without touching KeepIt: "Reset this device" clears only ThinkIt's data in
// this browser and its saved work opens again from KeepIt; "Erase ThinkIt work" moves its files to KeepIt Trash.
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
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(current.payload)),digest=[...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join('');
  return JSON.parse(localStorage.getItem('keepit-app-file-binding-v1:thinkit')||'null')?.digest===digest;
 },null,{timeout:30000});
 // KeepIt's own data and another app's data, which a ThinkIt reset must never touch.
 await first.page.evaluate(()=>{localStorage.setItem('keepit-recent-journals','[{"itemId":"synthetic"}]');localStorage.setItem('fundit.hide','1');});
 const keepitBefore=await first.page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('keepit')&&!k.startsWith('keepit-app-file-binding-v1:thinkit')).sort());
 assert.ok((await first.page.evaluate(()=>Object.keys(localStorage).filter(k=>/^ThinkIt_/.test(k)).length))>0,'ThinkIt keeps data in this browser');
 let panel=await files(first);
 await panel.getByRole('button',{name:'Reset…',exact:true}).click();
 await panel.getByText('Reset this device',{exact:true}).waitFor();
 first.page.once('dialog',d=>{assert.match(d.message(),/Your work saved in KeepIt stays/);d.accept();});
 await Promise.all([first.page.waitForEvent('load'),panel.getByRole('button',{name:'Reset ThinkIt on this device',exact:true}).click()]);
 await first.page.locator('#connected-cloud-status[data-phase=connected]').waitFor({timeout:30000});
 const after=await first.page.evaluate(()=>({thinkit:Object.keys(localStorage).filter(k=>/^(ThinkIt_|thinkit[._-]|DiagramIt_|diagramit[._-])/.test(k)),binding:localStorage.getItem('keepit-app-file-binding-v1:thinkit'),
  keepit:Object.keys(localStorage).filter(k=>k.startsWith('keepit')&&!k.startsWith('keepit-app-file-binding-v1:thinkit')).sort(),fundit:localStorage.getItem('fundit.hide')}));
 assert.equal(after.binding,null,'ThinkIt sync binding cleared');
 assert.ok(after.keepit.every(k=>!/^ThinkIt/.test(k)));
 for(const k of keepitBefore)assert.ok(after.keepit.includes(k),`KeepIt's ${k} is kept`);
 assert.equal(after.fundit,'1','another app is not touched');
 const fresh=first.page.frameLocator('iframe[title="ThinkIt diagramming and Mind Map workspace"]');
 await fresh.locator('#diStartCreate').waitFor();
 // The saved project opens again from KeepIt.
 panel=await files(first);
 await panel.getByRole('button',{name:'Synthetic reset project',exact:true}).click();
 await fresh.frameLocator('#bmcFrame').getByRole('textbox',{name:'Value Propositions',exact:true}).getByText('Kept safe in KeepIt').waitFor({timeout:30000});
 // Erase: a wrong answer changes nothing; the right one moves the project to KeepIt Trash and resets this device.
 panel=await files(first);
 await panel.getByRole('button',{name:'Reset…',exact:true}).click();
 first.page.once('dialog',d=>d.accept('erase'));
 await panel.getByRole('button',{name:'Erase all ThinkIt work',exact:true}).click();
 await panel.getByRole('status').filter({hasText:'Erase cancelled. Nothing was changed.'}).waitFor();
 first.page.once('dialog',d=>{assert.match(d.message(),/1 saved file move to KeepIt Trash/);d.accept('ERASE THINKIT');});
 await Promise.all([first.page.waitForEvent('load'),panel.getByRole('button',{name:'Erase all ThinkIt work',exact:true}).click()]);
 await first.page.locator('#connected-cloud-status[data-phase=connected]').waitFor({timeout:30000});
 await first.page.frameLocator('iframe[title="ThinkIt diagramming and Mind Map workspace"]').locator('#diStartCreate').waitFor();
 panel=await files(first);
 await panel.getByRole('status').filter({hasText:'This folder is empty'}).waitFor({timeout:30000});
 await panel.getByRole('button',{name:'Show Trash',exact:true}).click();
 await panel.getByRole('button',{name:'Restore Synthetic reset project',exact:true}).waitFor({timeout:30000});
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
