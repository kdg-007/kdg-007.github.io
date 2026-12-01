// Saved work survives updates: today's code must open every earlier saved file intact, keep it after a reload,
// and keep using the same browser databases and stores. Synthetic content only; no network or account.
import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,readdirSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join,extname,sep} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(resolve(process.cwd(),'package.json')),{chromium,webkit}=require('playwright');
const root=resolve('.'),temp=mkdtempSync(join(tmpdir(),'saved-work-')),fixtures=join(root,'fixtures/saved-work');
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(temp,'key'),'-out',join(temp,'cert'),'-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.webmanifest':'application/manifest+json','.wasm':'application/wasm'};
const server=createServer({key:readFileSync(join(temp,'key')),cert:readFileSync(join(temp,'cert'))},(req,res)=>{
 const pathname=decodeURIComponent(new URL(req.url,'https://127.0.0.1').pathname),file=resolve(root,'.'+pathname+(pathname.endsWith('/')?'index.html':''));
 try{assert.ok(file.startsWith(root+sep));assert.ok(statSync(file).isFile());res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(readFileSync(file));}catch{res.writeHead(404);res.end();}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const origin='https://127.0.0.1:'+server.address().port;
const contract=JSON.parse(readFileSync(join(fixtures,'contract.json'),'utf8'));
const days=readdirSync(fixtures).filter(name=>/^\d{4}-\d{2}-\d{2}$/.test(name)).sort();
assert.ok(days.length,'At least one dated folder of saved work');

/** Everything in `saved` must still be in `now` (new fields may be added; nothing may be lost or changed). */
function kept(saved,now,where){
 if(Array.isArray(saved)){assert.ok(Array.isArray(now)&&now.length>=saved.length,`${where}: list shrank`);saved.forEach((v,i)=>kept(v,now[i],`${where}[${i}]`));return;}
 if(saved&&typeof saved==='object'){assert.ok(now&&typeof now==='object',`${where}: missing`);for(const k of Object.keys(saved))kept(saved[k],now[k],`${where}.${k}`);return;}
 assert.deepEqual(now,saved,where);
}
const byId=(list,key='id')=>new Map(list.map(item=>[item[key],item]));

// Names the shipped code must still use for saved work.
const shipped=execFileSync('git',['ls-files','*.js','*.mjs'],{encoding:'utf8'}).split('\n').filter(f=>f&&!/(^|\/)(tests?|fixtures|engineering|ops|delivery|appearance-qa)\/|\.test\.|\.browser\./.test(f)).map(f=>{try{return readFileSync(f,'utf8');}catch{return '';}}).join('\n');
for(const name of contract.names_in_code)assert.ok(shipped.includes(name),`Saved-work storage name no longer used by the apps: ${name}`);

const engines=process.env.STABILITY_CHROMIUM_ONLY?[chromium]:[chromium,webkit];
try{
 for(const engine of engines){
  const browser=await engine.launch({headless:true});
  const fresh=async()=>{const context=await browser.newContext({viewport:{width:1180,height:820},ignoreHTTPSErrors:true,serviceWorkers:'block'});
   await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
   const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));page.on('console',m=>{if(m.type()==='error'&&!/^Failed to load resource/.test(m.text()))errors.push(m.text());});/* a missing icon is not lost work */return {context,page,errors};};
  try{
   // 1. The databases and stores holding saved work are still the ones the apps open.
   {const {context,page}=await fresh();
    for(const app of ['thinkit','liveit','travelit']){await page.goto(origin+'/partners/connected/?connected-app='+app,{waitUntil:'domcontentloaded'});await page.waitForTimeout(5000);}
    await page.goto(origin+'/',{waitUntil:'domcontentloaded'});await page.waitForTimeout(5000);
    const found=await page.evaluate(async names=>{const out={};for(const name of names){out[name]=await new Promise(done=>{let created=false;const req=indexedDB.open(name);
      req.onupgradeneeded=()=>{created=true;};req.onsuccess=()=>{const db=req.result,info={version:db.version,stores:[...db.objectStoreNames],created};db.close();done(info);};req.onerror=()=>done(null);});}return out;},Object.keys(contract.databases));
    for(const [name,want] of Object.entries(contract.databases)){const got=found[name];
     assert.ok(got&&!got.created,`${name}: the apps no longer create this database`);
     assert.ok(got.version>=want.version,`${name}: version went down (${got.version} < ${want.version})`);
     for(const store of want.stores)assert.ok(got.stores.includes(store),`${name}: store ${store} is gone`);}
    await context.close();}

   for(const day of days){
    const read=name=>readFileSync(join(fixtures,day,name),'utf8');
    // 2. ThinkIt: every page type, opened as KeepIt opens a saved project, then again after a reload.
    {const raw=read('thinkit-project.json'),saved=JSON.parse(raw),{context,page,errors}=await fresh();
     await page.goto(origin+'/thinkit/ae77075fb58b3483a94b/index.html');
     await page.locator('#diStartCreate').click();await page.locator('[data-project-mode=flow]').click();
     await page.getByRole('button',{name:'Create blank project',exact:true}).click();
     await page.waitForFunction(()=>window.keepItAppFiles?.capture().then(c=>!!c,()=>false));
     const check=async when=>{const now=JSON.parse((await page.evaluate(()=>window.keepItAppFiles.capture())).payload);
      assert.equal(now.id,saved.id,`ThinkIt ${day} ${when}: project identity`);const pages=byId(now.pages);
      for(const p of saved.pages)kept(p,pages.get(p.id),`ThinkIt ${day} ${when} page ${p.mode}`);};
     await page.evaluate(async raw=>{const now=await window.keepItAppFiles.capture({opening:true});await window.keepItAppFiles.open(raw,now.token);},raw);
     await check('opened');
     // Opening the Timeline and Business Model Canvas editors must not rewrite or trim what was saved.
     const timeline=saved.pages.find(x=>x.mode==='timeline'),canvas=saved.pages.find(x=>x.mode==='bmc');
     const openPage=id=>page.locator(`#pageList .page-item[data-page-id="${id}"]`).evaluate(button=>button.click());
     if(timeline){await openPage(timeline.id);
      await page.frameLocator('#tlFrame').locator('.spread').first().waitFor();await page.waitForTimeout(1500);await check('Timeline editor opened');}
     if(canvas){await openPage(canvas.id);
      await page.frameLocator('#bmcFrame').getByText('Ready · local project autosave').waitFor();await page.waitForTimeout(1500);await check('Canvas editor opened');}
     await page.reload();await page.waitForFunction(()=>window.keepItAppFiles?.capture().then(c=>!!c,()=>false));await check('after reload');
     assert.deepEqual(errors,[],`ThinkIt ${day}: page errors`);await context.close();}

    // 3. TravelIt: trips, activities and their details.
    {const raw=read('travelit-workspace.json'),saved=JSON.parse(raw),{context,page,errors}=await fresh();
     await page.goto(origin+'/partners/travelit/thinkit/afda98f5ced9406d0fe5/index.html?view=trips');
     await page.waitForFunction(()=>window.keepItAppFiles?.capture({opening:true}).then(c=>!!c,()=>false));
     const check=async when=>{const now=JSON.parse((await page.evaluate(()=>window.keepItAppFiles.capture())).payload);const records=byId(now.records);
      for(const r of saved.records)kept(r,records.get(r.id),`TravelIt ${day} ${when} record ${r.type||r.id}`);};
     await page.evaluate(async raw=>{const now=await window.keepItAppFiles.capture({opening:true});await window.keepItAppFiles.open(raw,now.token);},raw);
     await check('opened');await page.reload();await page.waitForFunction(()=>window.keepItAppFiles?.capture().then(c=>!!c,()=>false));await check('after reload');
     assert.deepEqual(errors,[],`TravelIt ${day}: page errors`);await context.close();}

    // 4. LiveIt: tasks, moments, spaces and notes.
    {const raw=read('liveit-workspace.json'),saved=JSON.parse(raw),{context,page,errors}=await fresh();
     await page.goto(origin+'/partners/liveit/thinkit/connected-w18e-c15396/index.html');
     await page.waitForFunction(()=>window.keepItAppFiles?.capture().then(c=>!!c,()=>false));
     const check=async when=>{const now=JSON.parse((await page.evaluate(()=>window.keepItAppFiles.capture())).payload);
      for(const [key,id] of [['records','id'],['spaces','workspace'],['notes','id']]){const got=byId(now[key],id);for(const r of saved[key])kept(r,got.get(r[id]),`LiveIt ${day} ${when} ${key}`);}};
     await page.evaluate(async raw=>{const now=await window.keepItAppFiles.capture();await window.keepItAppFiles.open(raw,now.token);},raw);
     await check('opened');await page.reload();await page.waitForFunction(()=>window.keepItAppFiles?.capture().then(c=>!!c,()=>false));await check('after reload');
     assert.deepEqual(errors,[],`LiveIt ${day}: page errors`);await context.close();}
   }
  }finally{await browser.close();}
  console.log(`SAVED_WORK_SURVIVES_UPDATES_${days.length}_DAYS_${engine.name().toUpperCase()}_PASS`);
 }
}finally{server.close();rmSync(temp,{recursive:true,force:true});}
