import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {resolve,sep,extname} from 'node:path';

const {chromium,webkit}=createRequire(resolve('package.json'))('playwright');
const root=resolve('.');
const proof=JSON.parse(readFileSync(resolve(root,'partners/connected/owner-release.json')));
const uiPath=Object.keys(proof.files).find(path=>path.startsWith('assets/keepit-note-ui-'));
assert.ok(uiPath,'The owner release must pin the native note editor');
const server=createServer((req,res)=>{
 const path=resolve(root,'.'+new URL(req.url,'http://127.0.0.1').pathname);
 if(!path.startsWith(root+sep)){res.writeHead(403).end();return;}
 try{
  const mime={'.mjs':'text/javascript','.js':'text/javascript','.json':'application/json','.png':'image/png'};
  res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream'}).end(readFileSync(path));
 }catch{res.writeHead(404).end();}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
try{
 const origin='http://127.0.0.1:'+server.address().port;
 for(const engine of process.env.KEEPIT_BROWSER_ENGINE==='chromium'?[chromium]:[chromium,webkit]){
  const browser=await engine.launch({headless:true});
  try{
   const page=await browser.newPage();
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.goto(origin+'/partners/connected/status.json');
   const reopened=await page.evaluate(async path=>{
    const {a:NoteUI}=await import('/'+path);
    const {c:NoteWorkspace}=await import('/assets/chunk-O6257ALA.js');
    const {b:hashBlob}=await import('/assets/chunk-ZKN76T53.js');
    const workspace=await new NoteWorkspace({name:'keepit-single-tab-'+crypto.randomUUID()}).open();
    const target='synthetic-local-library', itemId=crypto.randomUUID();
    const reservation=await workspace.reserveThinkItLink({target,projectId:'project',pageId:'page',topicId:'topic',itemId});
    const image=await (await fetch('/fixtures/synthetic-source.png')).blob();
    const asset={id:crypto.randomUUID(),name:'sample.png',mime:'image/png',digest:await hashBlob(image),blob:image};
    const p=text=>({type:'paragraph',content:[{type:'text',text}]});
    const document={type:'doc',content:[
     p('Original note text'),
     {type:'table',content:[{type:'tableRow',content:[{type:'tableCell',content:[p('Keep this table cell')]}]}]},
     {type:'figure',attrs:{assetId:asset.id,alt:'Keep this image',width:50,align:'center'}}
    ]};
    const values={title:'Synthetic linked note',domain:'Aviation',recordType:'Notes',tags:[],customFields:[],source:'',notes:'',favorite:false};
    const draft=await workspace.saveDraft({id:reservation.draftId,itemId,noteId:itemId,target,document,assets:[asset],values,thinkItAuto:true},0);
    const operation=await workspace.prepare(draft,{retainDraft:true});
    const blob=operation.blob;
    const item={...values,id:itemId,version:1,digest:operation.digest,trashedAt:null};
    await workspace.db.operations.update(operation.id,{state:'saved',item});
    const library={getItem:async id=>id===itemId?item:null,original:async()=>blob};
    const schema={version:1,revision:0,categories:['Aviation'],recordTypes:['Notes'],fields:[]};
    const ui=new NoteUI({workspace,getLibrary:()=>library,getTarget:async()=>target,getSchema:()=>schema,getRecords:()=>[],onChange:()=>{}});
    ui.library=library;ui.target=target;
    const [editorSnapshot]=await workspace.drafts(target);
    // A background receipt can finish after the visible editor has read its
    // draft. It must never bump that draft's revision from a second session.
    await ui.resumeThinkItDrafts();
    await ui.editDraft(editorSnapshot);
    window.qaNote={ui,workspace,target,originalId:draft.id,assetDigest:asset.digest};
    return {error:ui.session.error?.message??null,revision:ui.session.revision,expected:editorSnapshot.revision+1};
   },uiPath);
   assert.equal(reopened.error,null,'Opening a draft after a background receipt must remain writable');
   assert.equal(reopened.revision,reopened.expected);
   const dialog=page.getByRole('dialog',{name:'KeepIt note'});
   await dialog.getByRole('textbox',{name:'Subject'}).fill('Latest visible subject');
   await page.evaluate(async()=>{
    const {ui,workspace,target,originalId}=window.qaNote;
    await ui.session.chain;
    const draft=(await workspace.drafts(target)).find(row=>row.id===originalId);
    await workspace.saveDraft({...draft,values:{...draft.values,title:'Competing saved subject'}},draft.revision);
   });
   await dialog.getByRole('textbox',{name:'Subject'}).fill('Unsaved subject to keep');
   await dialog.locator('.note-status').filter({hasText:'saved draft changed while this editor was open'}).waitFor();
   await dialog.locator('summary[aria-label="More note actions"]').click();
   await dialog.getByRole('button',{name:'Save a copy',exact:true}).click();
   await dialog.getByRole('textbox',{name:'Subject'}).filter({visible:true}).waitFor();
   await page.waitForFunction(()=>window.qaNote.ui.session?.draft.values.title==='Unsaved subject to keep (copy)'&&!window.qaNote.ui.session.pending);
   const evidence=await page.evaluate(async()=>{
    const {workspace,target,originalId,assetDigest}=window.qaNote;
    const drafts=await workspace.drafts(target);
    const copy=drafts.find(row=>row.id!==originalId);
    return {original:drafts.find(row=>row.id===originalId).values.title,copy:copy.values.title,table:JSON.stringify(copy.document).includes('Keep this table cell'),image:copy.assets.some(asset=>asset.digest===assetDigest)};
   });
   assert.deepEqual(evidence,{original:'Competing saved subject',copy:'Unsaved subject to keep (copy)',table:true,image:true});
   // A previously collapsed panel must be discoverable on every new note.
   await page.evaluate(async()=>{
    const {ui}=window.qaNote;
    await ui.session.chain;
    ui.setMetadata(false);
    await ui.newNote();
   });
   await dialog.getByRole('combobox',{name:'Category',exact:true}).waitFor();
   await dialog.getByRole('combobox',{name:'Document type',exact:true}).waitFor();
   await dialog.getByRole('textbox',{name:'Comments',exact:true}).waitFor();
   await dialog.getByRole('combobox',{name:'Category',exact:true}).selectOption('Aviation');
   await dialog.getByRole('textbox',{name:'Comments',exact:true}).fill('Review the apron layout');
   const created=await page.evaluate(async()=>{
    const {ui,workspace,target}=window.qaNote;
    await ui.session.chain;
    const draft=(await workspace.drafts(target)).find(row=>row.id===ui.session.draft.id);
    return {domain:draft.values.domain,notes:draft.values.notes};
   });
   assert.deepEqual(created,{domain:'Aviation',notes:'Review the apron layout'});
   console.log('KEEPIT_NEW_NOTE_VISIBLE_METADATA_AND_DRAFT_PERSISTENCE_'+engine.name().toUpperCase()+'_PASS');
   // KI-079: Draw in a typed note opens the Journal's tools on one page of blank paper.
   await dialog.getByRole('button',{name:'Draw',exact:true}).click();
   const drawing=page.getByRole('dialog',{name:'Note drawing'});
   await drawing.locator('.nb-page').first().waitFor({timeout:20000});
   assert.equal(await drawing.getByRole('button',{name:'Add page',exact:true}).isVisible(),false,'a drawing is one page');
   await drawing.getByRole('button',{name:'Paper style',exact:true}).click();
   assert.equal(await drawing.getByRole('button',{name:'Daily planner',exact:true}).count(),0,'planner pages are for the Journal');
   await drawing.getByRole('button',{name:'Grid',exact:true}).click();
   await drawing.getByRole('button',{name:'Technical pen',exact:true}).click();
   const surface=await drawing.locator('.nb-page').first().boundingBox();
   await page.mouse.move(surface.x+40,surface.y+40);
   await page.mouse.down();
   await page.mouse.move(surface.x+160,surface.y+90,{steps:8});
   await page.mouse.up();
   // Drawn beside a library PDF: the note captions the drawing with the PDF and page.
   await page.evaluate(()=>{
    const content='BT /F1 24 Tf 72 700 Td (Reader) Tj ET',objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
     '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
     '<< /Length '+content.length+' >>\nstream\n'+content+'\nendstream','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
    let out='%PDF-1.4\n';const offsets=[];objects.forEach((o,i)=>{offsets.push(out.length);out+=(i+1)+' 0 obj\n'+o+'\nendobj\n';});
    const xref=out.length;out+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
    const blob=new Blob([out],{type:'application/pdf'});
    globalThis.keepitPdfLibrary={list:async()=>[{id:'r1',name:'Course reader'}],read:async()=>blob};
   });
   await drawing.getByRole('button',{name:'PDF beside the page',exact:true}).click();
   await page.getByRole('button',{name:'Open Course reader'}).click();
   await drawing.getByRole('region',{name:'PDF beside the page'}).locator('canvas').first().waitFor({timeout:20000});
   await drawing.getByRole('button',{name:'Insert drawing'}).click();
   await dialog.locator('.note-editor figure').waitFor();
   assert.equal((await dialog.locator('.note-editor figure figcaption').textContent()).trim(),'Beside Course reader · p. 1');
   assert.equal(await page.evaluate(async()=>{
    const {ui}=window.qaNote;
    const result=await ui.editor.read();
    return result.assets.some(asset=>asset.name==='KeepIt drawing.png'&&asset.blob.size>0);
   }),true);
   // Edit drawing opens the same page again, with its stroke and both layers.
   await dialog.locator('.note-editor figure img').click();
   await page.evaluate(()=>window.qaNote.ui.editor.draw());
   await drawing.locator('.nb-page').first().waitFor({timeout:20000});
   await page.waitForFunction(()=>document.querySelector('.nb-draw')?.textContent.includes('Edit drawing'));
   await drawing.getByRole('button',{name:'Layers',exact:true}).click();
   assert.equal(await drawing.getByRole('button',{name:'Hide Sketch'}).count(),1);
   assert.equal(await drawing.getByRole('button',{name:'Hide Writing'}).count(),1);
   await page.waitForTimeout(300);
   // the stroke drawn earlier is back on a layer canvas (the paper canvas is the first one)
   assert.ok(await page.evaluate(()=>[...document.querySelectorAll('.nb-draw .nb-page canvas')].slice(1).some(c=>{const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let i=3;i<d.length;i+=16)if(d[i])return true;return false;})),'the stroke is back');
   await drawing.getByRole('button',{name:'Cancel',exact:true}).click();
   await drawing.waitFor({state:'detached',timeout:10000});
   assert.deepEqual(errors,[]);
   console.log('KEEPIT_SINGLE_TAB_DRAFT_AND_SAFE_COPY_'+engine.name().toUpperCase()+'_PASS');
  }finally{await browser.close();}
 }
}finally{server.close();}
