// Write beside: open a library PDF, start a Journal with it beside the pages, save.
import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,statSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join,extname,sep} from 'node:path';
import {createRequire} from 'node:module';
import {connectionFixture} from './owner-connection-fixture.mjs';
const {chromium,webkit}=createRequire(resolve('package.json'))('playwright');
const root=resolve('.'),temp=mkdtempSync(join(tmpdir(),'save-connection-'));
const proof=JSON.parse(readFileSync('partners/connected/owner-release.json'));
const modulePath=prefix=>'/'+Object.keys(proof.files).find(p=>p.startsWith('assets/'+prefix+'-'));
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(temp,'key'),'-out',join(temp,'cert'),'-days','1','-subj','/CN=127.0.0.1'],{stdio:'ignore'});
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
let uploads;
const server=createServer({key:readFileSync(join(temp,'key')),cert:readFileSync(join(temp,'cert'))},(req,res)=>{
 if(req.method==='PUT'&&req.url.startsWith('/__upload?')){
  const parts=[];req.on('data',p=>parts.push(p));req.on('end',()=>{
   const q=new URL(req.url,'https://localhost').searchParams,data=Buffer.concat(parts);assert.ok(data.length);
   const result=uploads.acceptUpload(q.get('parent'),q.get('name'),data);res.writeHead(result.status,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'}).end(JSON.stringify(result.value));
  });return;
 }
 const pathname=new URL(req.url,'https://localhost').pathname,file=resolve(root,'.'+pathname+(pathname.endsWith('/')?'index.html':''));
 try{assert.ok(file.startsWith(root+sep));assert.ok(statSync(file).isFile());const bytes=readFileSync(file);res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream','Cache-Control':'no-store'}).end(bytes);}catch{res.writeHead(404).end();}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const origin='https://127.0.0.1:'+server.address().port;
// A minimal PDF: each page has a title and one coloured block (page 2: red).
function makePdf(label='Page'){
 const colours=['0 0 1','1 0 0','0 .6 0'],objects=[];
 const pages=colours.map((rgb,i)=>{
  const content=`${rgb} rg 150 300 300 200 re f BT /F1 36 Tf 72 700 Td (${label} ${i+1}) Tj ET`;
  return {content};
 });
 // 1 catalog, 2 pages, 3 font, then page/content pairs.
 const kids=pages.map((_,i)=>`${4+i*2} 0 R`).join(' ');
 objects.push('<< /Type /Catalog /Pages 2 0 R >>');
 objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
 objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
 pages.forEach((p,i)=>{
  objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5+i*2} 0 R >>`);
  objects.push(`<< /Length ${p.content.length} >>\nstream\n${p.content}\nendstream`);
 });
 let out='%PDF-1.4\n';const offsets=[];
 objects.forEach((o,i)=>{offsets.push(out.length);out+=`${i+1} 0 obj\n${o}\nendobj\n`;});
 const xref=out.length;
 out+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('');
 out+=`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
 return Buffer.from(out,'latin1');
}
// Library PDF → "Write beside" → a new sketchbook page with the PDF open on the
// left; inserting saves a note whose drawing is captioned with the PDF page.
try{
 for(const engine of process.env.KEEPIT_BROWSER_ENGINE==='chromium'||process.env.STABILITY_CHROMIUM_ONLY?[chromium]:[chromium,webkit]){
  const browser=await engine.launch({headless:true});
  try{
   const fixture=connectionFixture(origin,{writable:true});uploads=fixture;fixture.uploadEndpoint=origin+'/__upload';
   const context=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',viewport:{width:1180,height:820}});
   await context.route('**/*',fixture.route);const page=await context.newPage();
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.goto(origin+'/partners/connected/?connected-app=keepit&connect-onedrive=1');await page.locator('#onedrive-signin').click();
   await page.locator('#connected-cloud-status[data-phase=connected]').waitFor({timeout:30000});
   await page.locator('#file-input').setInputFiles({name:'reader.pdf',mimeType:'application/pdf',buffer:makePdf()});
   await page.locator('#capture-title').fill('Course reader');
   await page.locator('#capture-form').getByRole('button',{name:'Save',exact:true}).click();
   await page.locator('#upload-summary').filter({hasText:'Uploads complete'}).waitFor({state:'attached',timeout:30000});
   await page.locator('main').getByText('Course reader').filter({visible:true}).first().click();
   await page.locator('#item-dialog[open]').waitFor();
   const write=page.getByRole('button',{name:'Write beside',exact:true});
   await write.waitFor({timeout:20000});await write.click();
   // KI-079: Write beside starts a Journal with this PDF beside its pages.
   const journal=page.locator('dialog.note-dialog[open]');await journal.locator('.nb-page').first().waitFor({timeout:30000});
   const reader=journal.getByRole('region',{name:'PDF beside the page'});
   await reader.locator('.nb-ref-page canvas').first().waitFor({timeout:20000});
   assert.equal((await reader.locator('.nb-ref-name').textContent()).trim(),'Course reader');
   const surface=await journal.locator('.nb-page').first().boundingBox();
   await page.mouse.move(surface.x+40,surface.y+60);await page.mouse.down();await page.mouse.move(surface.x+200,surface.y+120,{steps:8});await page.mouse.up();
   const pageBox=reader.getByRole('spinbutton',{name:'PDF page'});await pageBox.fill('2');await pageBox.press('Enter');
   await journal.getByRole('button',{name:'Save',exact:true}).click();
   await page.locator('main').getByText('Notes on Course reader').filter({visible:true}).first().waitFor({timeout:40000});
   // A PDF opened from the device can join the library, so it can be chosen again from any Journal.
   if(await page.locator('dialog.note-dialog[open]').count())await page.locator('dialog.note-dialog[open]').getByRole('button',{name:'Close',exact:true}).click().catch(()=>{});
   await page.locator('dialog.note-dialog[open]').waitFor({state:'detached',timeout:20000});
   // Reopened, the saved Journal shows the stroke written beside the PDF.
   await page.evaluate(()=>{window.__blobs=new Map();const make=URL.createObjectURL;URL.createObjectURL=b=>{const u=make(b);window.__blobs.set(u,b);return u;};});
   await page.locator('main').getByText('Notes on Course reader').filter({visible:true}).first().click();
   const reopened=page.locator('dialog.note-dialog[open]');
   const pageImg=reopened.locator('img[alt="KeepIt notebook page.png"]').first();await pageImg.waitFor({state:'attached',timeout:30000});
   const strokes=await pageImg.evaluate(async(img,path)=>{const nb=await import(path);const p=await nb.readNotebookPage(window.__blobs.get(img.src));return p?p.strokes.length:-1;},modulePath('keepit-note-notebook'));
   assert.equal(strokes,1,'the saved Journal page holds the stroke written beside the PDF');
   if(await reopened.getByRole('button',{name:'Close',exact:true}).count())await reopened.getByRole('button',{name:'Close',exact:true}).click();
   await page.locator('dialog.note-dialog[open]').waitFor({state:'detached',timeout:20000});
   await page.locator('#add-files').click();await page.locator('#journal').click();
   const book=page.locator('dialog.note-dialog[open]');await book.locator('.nb-page').first().waitFor({timeout:30000});
   await book.getByRole('button',{name:'PDF beside the page',exact:true}).click();
   const chooser=page.waitForEvent('filechooser');
   await page.getByRole('button',{name:'Open a PDF from this device'}).click();
   await (await chooser).setFiles({name:'Handout.pdf',mimeType:'application/pdf',buffer:makePdf('Handout')});
   const pane=book.getByRole('region',{name:'PDF beside the page'});
   await pane.locator('.nb-ref-page canvas').first().waitFor({timeout:20000});
   await pane.getByRole('button',{name:'Add this PDF to your library'}).click();
   await pane.getByRole('button',{name:'Add this PDF to your library'}).waitFor({state:'hidden',timeout:30000});
   assert.ok((await page.evaluate(()=>globalThis.keepitPdfLibrary.list())).some(item=>item.name==='Handout'),'the device PDF is now in the library');
   page.on('dialog',d=>d.accept());
   await book.getByRole('button',{name:'Close',exact:true}).click();
   await page.locator('dialog.note-dialog[open]').waitFor({state:'detached',timeout:20000});
   // Add > Scan document: a photo of a page becomes a PDF in the library.
   await page.locator('#add-files').click();await page.locator('#scan-document').click();
   const scan=page.getByRole('dialog',{name:'Scan document'});await scan.waitFor();
   await page.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=1600;c.height=1200;const g=c.getContext('2d');
    g.fillStyle='#4a3a2c';g.fillRect(0,0,1600,1200);g.fillStyle='#f1efe8';
    g.beginPath();[[520,180],[1120,150],[1180,1020],[460,1050]].forEach((p,i)=>i?g.lineTo(...p):g.moveTo(...p));g.fill();
    g.fillStyle='#222';for(let k=0;k<12;k++)g.fillRect(600,260+k*55,420,12);
    const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',0.9)),dt=new DataTransfer();
    dt.items.add(new File([blob],'IMG_2001.jpg',{type:'image/jpeg'}));
    const input=document.querySelector('dialog.kscan input[data-input="library"]');input.files=dt.files;input.dispatchEvent(new Event('change'));
   });
   await scan.getByRole('button',{name:'Keep scan'}).click();
   await scan.getByText(/Saved page 1/).waitFor({timeout:20000});
   await scan.getByRole('button',{name:'Save',exact:true}).click();
   await page.locator('#capture-dialog[open]').waitFor();
   assert.match(await page.locator('#capture-title').inputValue(),/^Scan \d{4}-\d\d-\d\d \d\d\.\d\d$/);
   assert.match(await page.locator('#capture-file').textContent(),/\.pdf/);
   await page.locator('#capture-title').fill('Scanned lease page');
   await page.locator('#capture-form').getByRole('button',{name:'Save',exact:true}).click();
   await page.locator('#upload-summary').filter({hasText:'Uploads complete'}).waitFor({state:'attached',timeout:30000});
   await page.locator('main').getByText('Scanned lease page').filter({visible:true}).first().waitFor({timeout:20000});
   assert.deepEqual(errors,[]);
   console.log('KEEPIT_WRITE_BESIDE_'+engine.name().toUpperCase()+'_PASS');
  }finally{await browser.close();}
 }
 console.log('keepit-write-beside passed');
}finally{await new Promise(ok=>server.close(ok));rmSync(temp,{recursive:true,force:true});}
