import assert from 'node:assert/strict';
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';

const require=createRequire(resolve('package.json'));
const { chromium,webkit }=require('playwright');
const root=resolve('.'),temp=mkdtempSync(join(tmpdir(),'thinkit-tl-'));
const key=join(temp,'key.pem'),cert=join(temp,'cert.pem');
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,
 '-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.webmanifest':'application/manifest+json'};
const server=createServer({key:readFileSync(key),cert:readFileSync(cert)},async(req,res)=>{
 try{
  const url=new URL(req.url,'https://127.0.0.1');
  const path=resolve(root,'.'+url.pathname+(url.pathname.endsWith('/')?'index.html':''));
  assert.ok(path.startsWith(root+sep));
  const bytes=await readFile(path);
  res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream','Cache-Control':'no-store'});
  res.end(bytes);
 }catch{res.writeHead(404).end();}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const origin='https://127.0.0.1:'+server.address().port;

// Dates as FundIt sees them: the calendar day in Manila (the page runs in Asia/Manila), not the test machine's day.
const manilaToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const day=n=>{const t=new Date(manilaToday()+'T00:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10);};
// FundIt on an iPhone-sized screen: bottom tab bar with the + button, quick add (amount, one tap for category and account),
// the More list, the #add link (for a Home Screen shortcut) and the trimmed header.
const sample=new URL('../fundit/tests/profile-sample.xlsx',import.meta.url).pathname;
async function check(browser,name){
 const context=await browser.newContext({viewport:{width:393,height:852},hasTouch:true,isMobile:name!=='WEBKIT'?true:undefined,ignoreHTTPSErrors:true,serviceWorkers:'block',timezoneId:'Asia/Manila'});
 try{
  await context.route('https://api.frankfurter.dev/**',route=>route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'[]'}));
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/partners/connected/?connected-app=fundit',{waitUntil:'domcontentloaded'});
  const app=page.frameLocator('iframe[title="FundIt money workspace"]'),sheet=app.locator('#sheet-form');
  const frame=()=>page.frames().find(f=>/\/partners\/fundit\/app\//.test(f.url()));
  const shot=async n=>{if(process.env.SHOTS)await page.screenshot({path:`/tmp/sk/phone-${n}.png`});};
  await app.getByRole('button',{name:'Start FundIt'}).click();await app.getByRole('heading',{name:'Welcome to FundIt'}).waitFor();
  await frame().evaluate(()=>{location.hash='#settings';});await app.getByRole('button',{name:'Import a FundIt workbook…'}).click();
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),sheet.getByRole('button',{name:'Choose workbook…'}).click()]);await chooser.setFiles(sample);
  await sheet.locator('[data-preview] table').waitFor();await sheet.locator('[data-submit]').click();await app.locator('#toast',{hasText:/Imported/}).waitFor();
  await frame().evaluate(()=>{location.hash='#home';});await app.getByRole('heading',{name:'Today'}).waitFor();
  // Phone layout: no sidebar, a tab bar at the bottom, the eye button without its label
  assert.equal(await app.locator('#nav').isVisible(),false);assert.ok(await app.locator('#tabbar').isVisible());
  assert.equal(await app.locator('#hide .lbl').isVisible(),false);assert.equal(await app.locator('#hide').getAttribute('aria-label'),'Hide amounts');
  const box=await app.getByRole('button',{name:'Quick add'}).boundingBox();assert.ok(box.y>700,'the + button sits at the bottom, in thumb reach');
  await shot('home');
  // Quick add: nothing preselected before first use, so a category must be tapped
  await app.getByRole('button',{name:'Quick add'}).click();await sheet.waitFor();
  assert.equal(await sheet.locator('[name="amount"]').getAttribute('inputmode'),'decimal');
  assert.equal(await sheet.locator('input[name="categoryId"]:checked').count(),0);
  assert.equal(await sheet.locator('input[name="accountId"]:checked').count(),1,'an account is preselected');
  await sheet.locator('[name="amount"]').fill('250');await sheet.locator('[data-submit]').click();
  await sheet.locator('[data-error]',{hasText:'Tap a category.'}).waitFor();
  await sheet.locator('.qa-chip',{hasText:/^Food$/}).click();await sheet.locator('.qa-dates label',{hasText:'Yesterday'}).click();await shot('quick-add');
  await sheet.locator('[data-submit]').click();await app.locator('#toast',{hasText:'Added ₱250.00 · Food'}).waitFor();
  let ws=await frame().evaluate(()=>window.FundItTest.store.state);
  const j=ws.journals.find(x=>x.type==='expense');assert.equal(j.categoryId,'cat-food');assert.equal(j.postings[0].d,25000);
  assert.equal(j.date,await frame().evaluate(()=>{const t=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila'}).format(new Date());const d=new Date(t+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-1);return d.toISOString().slice(0,10);}));
  // Next time, the category and account used last come first and are preselected
  await app.getByRole('button',{name:'Quick add'}).click();
  assert.equal(await sheet.locator('input[name="categoryId"]:checked').getAttribute('value'),'cat-food');
  assert.equal(await sheet.locator('.qa-chip').first().textContent(),'Food');
  // Moving money between two accounts; the full form is one tap away for other kinds
  await sheet.locator('.qa-kinds label',{hasText:'Moved'}).click();assert.equal(await sheet.locator('[data-submit]').textContent(),'Move money');
  await sheet.locator('[data-full]').click();await app.getByRole('heading',{name:'Add an entry'}).waitFor();
  assert.equal(await sheet.locator('[name="kind"]').inputValue(),'transfer');await sheet.getByRole('button',{name:'Close'}).click();
  // More: every other section
  await app.getByRole('button',{name:'More'}).click();await sheet.getByRole('link',{name:'Reports'}).click();
  await app.getByRole('heading',{name:'Reports'}).waitFor();assert.equal(await app.locator('#sheet').evaluate(d=>d.open),false);
  assert.equal(await app.locator('#tabbar button[data-act="more-sections"]').getAttribute('aria-current'),'page');
  // #add opens quick add straight away (a Home Screen shortcut can point here)
  await frame().evaluate(()=>{location.hash='#add';});await app.getByRole('heading',{name:'Quick add'}).waitFor();
  assert.equal(await frame().evaluate(()=>location.hash),'#home');
  assert.deepEqual(errors,[],errors.join('\n'));
 }finally{await context.close();}
 console.log('FUNDIT_PHONE_QUICK_ADD_'+name+'_PASS');
}
try{
 for(const [engine,name] of [[chromium,'CHROMIUM'],...(process.env.KEEPIT_BROWSER_ENGINE==='chromium'||process.env.STABILITY_CHROMIUM_ONLY?[]:[[webkit,'WEBKIT']])]){
  const browser=await engine.launch({headless:true});
  try{await check(browser,name);}finally{await browser.close();}
 }
}finally{server.close();rmSync(temp,{recursive:true,force:true});}
