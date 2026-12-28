async saveDraft(t,e){
// KI-092: store only pictures this device does not hold yet, one at a time, with no cursors (Safari's
// storage can lose a cursor under memory pressure). If Safari's storage fails mid-save, reopen it and try once more.
let s={...structuredClone(t),revision:e+1,updatedAt:new Date().toISOString()},{baseBlob:d,...o}=s,r={...o,...d?{baseBlobKey:"base:"+s.baseItem.digest}:{},assets:(s.assets||[]).map(({blob:c,...l})=>l)};
for(let c of s.assets||[])if(!/^[a-f0-9]{64}$/.test(c.digest||""))throw new Error("A draft image is invalid.");
Object.assign(r,await R(r));
let k=[...new Set([...(s.assets||[]).map(c=>c.digest),...d?[r.baseBlobKey]:[]])],
known=this.knownAssets||(this.knownAssets=new Set),
stored=async c=>{if(known.has(c))return!0;let n=await this.db.assets.where("digest").equals(c).count();n&&known.add(c);return n>0},
put=async(c,b,label,digest)=>{if(await stored(c))return;await w(b,digest,{label});let x=await this.durableBinary(b);await this.db.transaction("rw",this.db.assets,async()=>{await this.db.assets.where("digest").equals(c).count()||await this.db.assets.add({digest:c,...x})});known.add(c)},
once=async()=>{
 for(let n=0;;n++){
  d&&await put(r.baseBlobKey,d,"draft base revision",s.baseItem?.digest);
  for(let c of s.assets||[])await put(c.digest,c.blob,"draft image",c.digest);
  let z=!1;
  await this.db.transaction("rw",this.db.drafts,this.db.assets,async()=>{
   for(let c of k)if(!await this.db.assets.where("digest").equals(c).count()){z=!0;return}
   let cur=await this.db.drafts.get(t.id);
   if(cur&&cur.revision===e+1&&cur.updatedAt===r.updatedAt)return;
   if((cur?.revision||0)!==e)throw new Error("This draft changed in another tab. Your current editor remains open; save a copy to keep both.");
   await this.db.drafts.put(r)});
  if(!z)return s;
  known.clear();
  if(n>=2)throw new Error("A picture could not be stored on this device. Your note is still open; try Save again.")}};
for(let n=0;;n++){
 try{return await once()}catch(x){
  let m=String(x?.name||"")+" "+String(x?.inner?.name||"")+" "+String(x?.message||"");
  if(n>=2||!/UnknownError|InvalidStateError|DatabaseClosed|TransactionInactive|AbortError|cursor|transaction/i.test(m)||/another tab|could not be stored|checksum|invalid/i.test(m))throw x;
  known.clear();
  try{this.db.close({disableAutoOpen:!1})}catch{}
  await new Promise(c=>setTimeout(c,300*(n+1)));
  await this.db.open()}}}
