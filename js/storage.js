import {readMirrors,readMirror,writeMirror,validBackupRecord,eraseMirrors} from './backup.js';
// Documents are stored independently, with a small thumbnail index for fast
// startup. Keep the existing database/store so older scans migrate atomically.
const DB='sumpel-scan',STORE='draft',INDEX='documents-index',PREFIX='document:',LEGACY='current',DELETED='deleted-documents';
let dbPromise,chain=Promise.resolve();
const mirrorPreferred=new Set();
let reserve={available:false,complete:false,recovered:0,primary:true,missing:0,cleanupPending:false};
// Only IDs, never scan contents. Detect an unexpectedly empty or partial
// library rather than accepting it as a new installation.
const EXPECTED='sumpel-scanner-document-ids';
const DELETION_MARKERS='sumpel-scanner-deleted-ids-v1';
const knownDeleted=new Map();
function readDeletionMarkers(){
  try{
    const records=JSON.parse(localStorage.getItem(DELETION_MARKERS)||'[]');
    for(const d of Array.isArray(records)?records:[])if(validBackupRecord(d)&&d.deleted===true){
      const record={id:d.id,deleted:true,updatedAt:d.updatedAt};
      knownDeleted.set(d.id,newer(knownDeleted.get(d.id),record))
    }
  }catch{}
  return knownDeleted
}
function rememberDeleted(records){
  readDeletionMarkers();
  for(const d of records){
    const marker={id:d.id,deleted:true,updatedAt:d.updatedAt};
    knownDeleted.set(d.id,newer(knownDeleted.get(d.id),marker))
  }
  try{localStorage.setItem(DELETION_MARKERS,JSON.stringify([...knownDeleted.values()]));return true}catch{return false}
}

function expectedIds(){try{const value=JSON.parse(localStorage.getItem(EXPECTED)||'[]');return Array.isArray(value)?value.filter(id=>typeof id==='string'):[]}catch{return []}}
function markExpected(ids,removed=[]){try{const all=new Set([...expectedIds(),...ids]);for(const id of removed)all.delete(id);localStorage.setItem(EXPECTED,JSON.stringify([...all]))}catch{}}
export function storageReport(){return {...reserve}}

function open(){
  if(!dbPromise){
    const opening=new Promise((resolve,reject)=>{
      if(!window.indexedDB){reject(new Error('IndexedDB niet beschikbaar'));return}
      const req=indexedDB.open(DB,1);let failed=false;
      const fail=error=>{failed=true;reject(error)};
      req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE)};
      req.onsuccess=()=>{
        if(failed){req.result.close();return}
        req.result.onversionchange=()=>{req.result.close();dbPromise=null};req.result.onclose=()=>{dbPromise=null};resolve(req.result)
      };
      req.onerror=()=>fail(req.error);req.onblocked=()=>fail(new Error('Opslag geblokkeerd'))
    });
    dbPromise=opening;opening.catch(()=>{if(dbPromise===opening)dbPromise=null})
  }
  return dbPromise
}
function queue(job){const next=chain.catch(()=>{}).then(job);chain=next;return next}
async function transaction(mode,work){
  const db=await open();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,mode),store=tx.objectStore(STORE);
    let result,failed;
    const finish=value=>{result=value};
    const fail=error=>{failed=error;try{tx.abort()}catch{reject(error)}};
    tx.oncomplete=()=>failed?reject(failed):resolve(result);
    tx.onerror=tx.onabort=()=>reject(failed||tx.error||new Error('Lokale opslag mislukt'));
    try{work(store,finish,fail)}catch(error){fail(error)}
  })
}
function get(store,key,callback,fail){
  const req=store.get(key);
  req.onsuccess=()=>{try{callback(req.result)}catch(error){fail(error)}};
  req.onerror=()=>fail(req.error)
}
export function documentSummary(doc){
  const pages=Array.isArray(doc.pages)?doc.pages:[],first=pages[0];
  return {id:doc.id,name:doc.name||'',pageCount:pages.length,thumb:first?.thumb||first?.image||null,updatedAt:doc.updatedAt||0}
}
// The index is a cache, not the source of truth. Discover record keys without
// loading every original photo; repair only missing summaries. Also recover a
// legacy draft even if an earlier release created an empty or incomplete index.
function readPrimaryState(){
  return transaction('readwrite',(store,finish,fail)=>{
    get(store,DELETED,deleted=>get(store,INDEX,saved=>{
      const request=store.getAllKeys();
      request.onerror=()=>fail(request.error);
      request.onsuccess=()=>{try{
        const keys=request.result.filter(key=>typeof key==='string');
        const records=keys.filter(key=>key.startsWith(PREFIX));
        const ids=new Set(records.map(key=>key.slice(PREFIX.length)));
        const index=new Map();let changed=!Array.isArray(saved);
        for(const entry of Array.isArray(saved)?saved:[]){
          if(!entry||!ids.has(entry.id)||index.has(entry.id)||!Number.isInteger(entry.pageCount)||typeof entry.name!=='string'){changed=true;continue}
          index.set(entry.id,entry)
        }
        const missing=records.filter(key=>!index.has(key.slice(PREFIX.length)));
        let position=0;
        function commit(){
          const list=[...index.values()];
          if(changed)store.put(list,INDEX);
          finish({documents:list,deleted:Array.isArray(deleted)?deleted.filter(d=>validBackupRecord(d)&&d.deleted===true):[]})
        }
        function recoverLegacy(){
          if(!keys.includes(LEGACY)){commit();return}
          get(store,LEGACY,draft=>{
            const pages=Array.isArray(draft?.pages)?draft.pages:[],name=typeof draft?.name==='string'?draft.name:'';
            if(pages.length||name.trim()){
              let id='legacy-current',suffix=1;
              // Never overwrite an existing migrated document.
              const used=new Set([...ids,...(Array.isArray(deleted)?deleted.map(d=>d.id):[]),...readDeletionMarkers().keys()]);
              while(used.has(id))id='legacy-recovered-'+suffix++;
              const doc={id,name,pages,updatedAt:Date.now()};
              store.put(doc,PREFIX+id);index.set(id,documentSummary(doc))
            }
            store.delete(LEGACY);changed=true;commit()
          },fail)
        }
        function recoverNext(){
          if(position===missing.length){recoverLegacy();return}
          const key=missing[position++],id=key.slice(PREFIX.length);
          get(store,key,doc=>{
            if(doc&&Array.isArray(doc.pages)){
              index.set(id,documentSummary({...doc,id}));changed=true
            }
            recoverNext()
          },fail)
        }
        recoverNext()
      }catch(error){fail(error)}}
    },fail),fail)
  })
}
// Persistent storage is browser-managed: granted means lower eviction risk,
// not protection from explicit clearing of site data or device loss.
export async function protectStorage(){
  try{
    if(await navigator.storage?.persisted?.())return true;
    return Boolean(await navigator.storage?.persist?.())
  }catch{return false}
}
function primaryDocument(id){
  return transaction('readonly',(store,finish,fail)=>get(store,PREFIX+id,finish,fail))
}
function savePrimary(doc){
  return transaction('readwrite',(store,finish,fail)=>{
    get(store,INDEX,index=>get(store,DELETED,deleted=>{
      if(Array.isArray(deleted)&&deleted.some(d=>d.id===doc.id)){fail(Error('Dit document is verwijderd.'));return}
      const list=(Array.isArray(index)?index:[]).filter(item=>item.id!==doc.id);
      list.push(documentSummary(doc));store.put(doc,PREFIX+doc.id);store.put(list,INDEX);
      finish(doc.id)
    },fail),fail)
  })
}
function deletePrimary(records){
  const selected=new Set(records.map(d=>d.id));
  return transaction('readwrite',(store,finish,fail)=>{
    get(store,INDEX,index=>get(store,DELETED,old=>{
      for(const id of selected)store.delete(PREFIX+id);
      store.put((Array.isArray(index)?index:[]).filter(item=>!selected.has(item.id)),INDEX);
      store.put([...(Array.isArray(old)?old:[]).filter(d=>!selected.has(d.id)),...records],DELETED);
      finish([...selected])
    },fail),fail)
  })
}
function newer(a,b){
  if(!a)return b;if(!b)return a;
  if(Boolean(a.deleted)!==Boolean(b.deleted))return b.deleted?b:a;
  if((a.updatedAt||0)!==(b.updatedAt||0))return (a.updatedAt||0)>(b.updatedAt||0)?a:b;
  return b.deleted&&!a.deleted?b:a
}
function sameRevision(a,b){return !!a&&!!b&&(a.updatedAt||0)===(b.updatedAt||0)&&Boolean(a.deleted)===Boolean(b.deleted)}
async function safeMirror(record){
  try{
    const ok=await writeMirror({...record,updatedAt:record.updatedAt||0});
    if(ok)reserve.available=true;
    return ok
  }catch(error){reserve.complete=false;console.warn('Reservekopie niet bijgewerkt',error);return false}
}
// Reconcile the original database and an independent reserve directory before
// showing the library. Recover missing records, use the latest revision, and
// respect deletions in either store instead of resurrecting deleted scans.
export function readDocuments(){
  return queue(async()=>{
    let primary=null,primaryError=null,backups={available:false,records:[],errors:0};
    try{primary=await readPrimaryState()}catch(error){primaryError=error}
    try{backups=await readMirrors()}catch(error){backups.errors++;console.warn('Reservekopieën niet leesbaar',error)}
    reserve={available:backups.available,complete:backups.available&&!backups.errors,recovered:0,primary:!!primary,missing:0,cleanupPending:false};
    mirrorPreferred.clear();
    if(!primary&&!backups.records.length)throw primaryError||new Error('Lokale opslag niet beschikbaar');
    const originals=new Map(),reserves=new Map(backups.records.map(d=>[d.id,d]));
    const deleted=new Map(readDeletionMarkers());
    function collectDeletion(d){
      if(d?.deleted)deleted.set(d.id,newer(deleted.get(d.id),{id:d.id,deleted:true,updatedAt:d.updatedAt}))
    }
    if(primary){
      for(const d of primary.documents)originals.set(d.id,d);
      for(const d of primary.deleted)collectDeletion(d)
    }
    for(const d of backups.records)collectDeletion(d);
    const result=[],deletedIds=[...deleted.keys()];
    if(deleted.size)rememberDeleted([...deleted.values()]);
    for(const [id,marker] of deleted){
      if(!primary||originals.has(id)||!primary.deleted.some(d=>d.id===id&&sameRevision(d,marker)&&Object.keys(d).every(k=>['id','deleted','updatedAt'].includes(k)))){
        try{await deletePrimary([marker])}catch(error){reserve.primary=false;reserve.cleanupPending=true}
      }
      const erased=await eraseMirrors(marker);
      if(!erased.complete)reserve.cleanupPending=true;
    }
    for(const id of new Set([...originals.keys(),...reserves.keys()])){
      if(deleted.has(id))continue;
      const original=originals.get(id),copy=reserves.get(id),latest=newer(original,copy);
      if(!latest)continue;
      if(latest===copy&&!sameRevision(original,copy)){
        reserve.recovered++;
        try{await savePrimary(latest)}
        catch(error){reserve.primary=false;mirrorPreferred.add(id);console.warn('Document gebruikt reserveopslag',error)}
        result.push(documentSummary(latest));
      }else{
        result.push(latest);
        if(backups.available&&!sameRevision(original,copy)){
          try{
            const record=await primaryDocument(id);
            if(!record||!await safeMirror(record))reserve.complete=false
          }catch(error){reserve.complete=false;console.warn('Reservekopie niet gemaakt',error)}
        }
      }
    }
    const found=new Set([...result.map(d=>d.id),...deletedIds]);
    reserve.missing=expectedIds().filter(id=>!found.has(id)).length;
    // A failed reserve read plus an empty primary is not proof of an empty
    // library. Keep the missing IDs to permit further automatic recovery.
    if(!result.length&&!deletedIds.length&&backups.errors&&!reserve.missing)reserve.missing=1;
    markExpected(result.map(d=>d.id),deletedIds);
    return result
  })
}
export async function readDocument(id){
  await chain.catch(()=>{});
  if(readDeletionMarkers().has(id))return null;
  if(mirrorPreferred.has(id)){
    const mirror=await readMirror(id);if(mirror)return mirror.deleted?null:mirror
  }
  let error;
  try{const doc=await primaryDocument(id);if(doc)return doc}catch(e){error=e}
  try{const mirror=await readMirror(id);if(mirror)return mirror.deleted?null:mirror}catch(e){error=error||e}
  if(error)throw error;
  return null
}
export function saveDocument(doc){
  const snapshot=structuredClone(doc);
  return queue(async()=>{
    if(readDeletionMarkers().has(snapshot.id))throw Error('Dit document is verwijderd.');
    let primary=false,error;
    // Keep the normal database even when the device cannot create a reserve.
    try{await savePrimary(snapshot);primary=true;mirrorPreferred.delete(snapshot.id)}catch(e){if(e.message==='Dit document is verwijderd.')throw e;error=e;reserve.primary=false}
    const mirrored=await safeMirror(snapshot);
    if(!mirrored)reserve.complete=false;
    if(!primary&&mirrored)mirrorPreferred.add(snapshot.id);
    if(!primary&&!mirrored)throw error||new Error('Document kon niet lokaal worden bewaard.');
    markExpected([snapshot.id]);
    return snapshot.id
  })
}
export function deleteStoredDocument(id){return deleteStoredDocuments([id])}
export function deleteStoredDocuments(ids){
  const unique=[...new Set(ids)];
  return queue(async()=>{
    const records=[];
    for(const id of unique){
      let updatedAt=Date.now();
      try{const p=await primaryDocument(id);if(p)updatedAt=Math.max(updatedAt,(p.updatedAt||0)+1)}catch{}
      if(mirrorPreferred.has(id))try{const p=await readMirror(id);if(p)updatedAt=Math.max(updatedAt,(p.updatedAt||0)+1)}catch{}
      records.push({id,deleted:true,updatedAt})
    }
    let primary=false,error;
    try{await deletePrimary(records);primary=true}catch(e){error=e;reserve.primary=false}
    const markerSaved=rememberDeleted(records);
    const results=[];
    for(const record of records)results.push(await eraseMirrors(record));
    const complete=primary&&results.every(r=>r.complete);
    reserve.cleanupPending=reserve.cleanupPending||!complete;
    if(!primary&&!markerSaved&&!results.every(r=>r.durable))throw error||new Error('Documenten konden niet worden verwijderd.');
    for(const record of records)mirrorPreferred.delete(record.id);
    markExpected([],unique);
    return {ids,complete}
  })
}
