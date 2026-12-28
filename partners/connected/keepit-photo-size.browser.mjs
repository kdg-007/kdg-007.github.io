// KI-092: a note with many photos must save on an iPhone.
// 1. Photos added to a note are shrunk with the same proportions (unless Settings keeps originals).
// 2. A draft save only checks and stores pictures it has not stored yet; with 40 pictures stored,
//    typing in the note stores none of them again (this used to copy every photo into memory on each change).
// Synthetic pictures only.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {resolve,sep,extname} from 'node:path';

const {chromium,webkit}=createRequire(resolve('package.json'))('playwright');
const root=resolve('.');
const modules=JSON.parse(readFileSync(resolve(root,'ops/ui/LIVE_STABILITY_MODULES.json'),'utf8'));
const photoPath=modules.paths.photoSize, workspacePath=modules.paths.noteWorkspace, editorPath=modules.paths.editor;
assert.ok(photoPath&&workspacePath&&editorPath,'the build lists the photo, workspace and editor modules');
assert.ok(readFileSync(resolve(root,editorPath),'utf8').includes(photoPath.split('/')[1]),'the note editor shrinks photos as they are added');
const server=createServer((req,res)=>{
 const path=resolve(root,'.'+new URL(req.url,'http://127.0.0.1').pathname);
 if(!path.startsWith(root+sep)){res.writeHead(403).end();return;}
 try{
  const mime={'.mjs':'text/javascript','.js':'text/javascript','.json':'application/json','.png':'image/png','.html':'text/html'};
  res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream'}).end(readFileSync(path));
 }catch{res.writeHead(404).end();}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
try{
 const origin='http://127.0.0.1:'+server.address().port;
 for(const [engine,name] of process.env.KEEPIT_BROWSER_ENGINE==='chromium'?[[chromium,'CHROMIUM']]:[[chromium,'CHROMIUM'],[webkit,'WEBKIT']]){
  const browser=await engine.launch({headless:true});
  try{
   const page=await browser.newPage();
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.goto(origin+'/partners/connected/status.json');
   const photos=await page.evaluate(async path=>{
    const {fitPhoto,fittedSize}=await import('/'+path);
    const make=async(w,h,type='image/jpeg')=>{
     const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');
     const img=g.createImageData(w,h);for(let i=0;i<img.data.length;i+=4){img.data[i]=(i*7)%251;img.data[i+1]=(i*13)%241;img.data[i+2]=(i*3)%239;img.data[i+3]=255}
     g.putImageData(img,0,0);g.fillStyle='#c33';g.fillRect(0,0,w/2,h/3);
     const b=await new Promise(r=>c.toBlob(r,type,.95));return new File([b],'IMG_0001.HEIC'.replace('HEIC',type==='image/png'?'png':'jpg'),{type});
    };
    const dims=async blob=>{const u=URL.createObjectURL(blob);const i=new Image();i.src=u;await i.decode();URL.revokeObjectURL(u);return [i.naturalWidth,i.naturalHeight]};
    const wide=await make(4032,3024),tall=await make(3024,4032),small=await make(800,600);
    const fw=await fitPhoto(wide),ft=await fitPhoto(tall),fs=await fitPhoto(small),orig=await fitPhoto(wide,{preference:'original'});
    return {wide:await dims(fw),tall:await dims(ft),wideType:fw.type,shrunk:fw.size<wide.size,name:fw.name,
     smallKept:fs===small,originalKept:orig===wide,odd:fittedSize(5000,1234)};
   },photoPath);
   // Same proportions: 4:3 stays 4:3, portrait stays portrait, nothing stretched.
   assert.deepEqual(photos.wide,[2560,1920],'a 4032 × 3024 photo becomes 2560 × 1920');
   assert.deepEqual(photos.tall,[1920,2560],'a portrait photo stays portrait');
   assert.deepEqual(photos.odd,{width:2560,height:632,scale:0.512},'any shape keeps its proportions');
   assert.equal(photos.wideType,'image/jpeg');assert.ok(photos.shrunk,'the shrunk photo is smaller');
   assert.equal(photos.name,'IMG_0001.jpg');
   assert.ok(photos.smallKept,'a small photo is kept as it is');
   assert.ok(photos.originalKept,'"Keep full-size originals" keeps the original');

   const saves=await page.evaluate(async path=>{
    const {c:NoteWorkspace}=await import('/'+path);
    const {b:hashBlob}=await import('/assets/chunk-ZKN76T53.js');
    // preferArrayBuffer: the iPhone (WebKit) path, where pictures are copied into memory to be stored.
    const workspace=await new NoteWorkspace({name:'keepit-photos-'+crypto.randomUUID(),preferArrayBuffer:true}).open();
    let staged=0;const durable=workspace.durableBinary.bind(workspace);workspace.durableBinary=async b=>(staged++,durable(b));
    const assets=[];
    for(let i=0;i<40;i++){const blob=new Blob([new Uint8Array(200000).fill(i+1)],{type:'image/png'});assets.push({id:crypto.randomUUID(),name:'p'+i+'.png',mime:'image/png',digest:await hashBlob(blob),blob})}
    const doc=text=>({type:'doc',content:[{type:'paragraph',content:[{type:'text',text}]},...assets.map(a=>({type:'figure',attrs:{assetId:a.id,alt:a.name,width:100,align:'center'},content:[]}))]});
    const itemId=crypto.randomUUID(),draft={id:crypto.randomUUID(),target:'synthetic',itemId,noteId:itemId,document:doc('A'),assets,values:{title:'Photos'}};
    let d=await workspace.saveDraft(draft,0);const first=staged;staged=0;
    for(const t of ['AB','ABC','ABCD'])d=await workspace.saveDraft({...draft,document:doc(t)},d.revision);
    const typing=staged;
    // Adding one more picture stores only that one.
    const extra=new Blob([new Uint8Array(1000).fill(99)],{type:'image/png'});
    const more=[...assets,{id:crypto.randomUUID(),name:'extra.png',mime:'image/png',digest:await hashBlob(extra),blob:extra}];
    staged=0;d=await workspace.saveDraft({...draft,assets:more,document:doc('ABCD')},d.revision);const added=staged;
    // Safari's storage can fail mid-save under memory pressure ("Attempt to iterate a cursor that doesn't exist").
    // The save reopens storage and tries again instead of leaving the draft unsaved.
    const put=workspace.db.drafts.put.bind(workspace.db.drafts);let failed=0;
    workspace.db.drafts.put=(...a)=>{if(!failed++)throw Object.assign(new Error("Attempt to iterate a cursor that doesn't exist"),{name:'UnknownError'});return put(...a)};
    d=await workspace.saveDraft({...draft,assets:more,document:doc('ABCDE')},d.revision);
    workspace.db.drafts.put=put;
    const [back]=await workspace.drafts('synthetic');
    const ok=(await Promise.all(back.assets.map(async a=>a.blob instanceof Blob&&await hashBlob(a.blob)===a.digest))).every(Boolean);
    return {failed,first,typing,added,count:back.assets.length,ok,revision:back.revision,text:back.document.content[0].content[0].text};
   },workspacePath);
   assert.equal(saves.first,40,'the first save stores each picture once');
   assert.equal(saves.typing,0,'typing in a note with 40 pictures stores none of them again');
   assert.equal(saves.added,1,'adding a picture stores only that picture');
   assert.deepEqual([saves.count,saves.ok,saves.revision,saves.text,saves.failed],[41,true,6,'ABCDE',2],'the draft reopens with every picture intact');
   assert.deepEqual(errors,[]);
   console.log(`KEEPIT_PHOTO_SIZE_${name}_PASS`);
  }finally{await browser.close();}
 }
}finally{server.close();}
