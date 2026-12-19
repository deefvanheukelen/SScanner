// Documents are stored independently, with a small thumbnail index for fast
// startup. Keep the existing database/store so older scans migrate atomically.
const DB='sumpel-scan',STORE='draft',INDEX='documents-index',PREFIX='document:',LEGACY='current';
let dbPromise,chain=Promise.resolve();
function open(){
  if(!dbPromise){
    const opening=new Promise((resolve,reject)=>{
      if(!window.indexedDB){reject(new Error('IndexedDB niet beschikbaar'));return}
      const req=indexedDB.open(DB,1);let failed=false;
      const fail=error=>{failed=true;reject(error)};
      req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE)};
      req.onsuccess=()=>{
        if(failed){req.result.close();return}
        req.result.onversionchange=()=>{req.result.close();dbPromise=null};resolve(req.result)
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
export function readDocuments(){
  return queue(()=>transaction('readwrite',(store,finish,fail)=>{
    get(store,INDEX,saved=>{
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
          finish(list)
        }
        function recoverLegacy(){
          if(!keys.includes(LEGACY)){commit();return}
          get(store,LEGACY,draft=>{
            const pages=Array.isArray(draft?.pages)?draft.pages:[],name=typeof draft?.name==='string'?draft.name:'';
            if(pages.length||name.trim()){
              let id='legacy-current',suffix=1;
              // Never overwrite an existing migrated document.
              while(ids.has(id))id='legacy-recovered-'+suffix++;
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
    },fail)
  }))
}
// Persistent storage is browser-managed: granted means lower eviction risk,
// not protection from explicit clearing of site data or device loss.
export async function protectStorage(){
  try{
    if(await navigator.storage?.persisted?.())return true;
    return Boolean(await navigator.storage?.persist?.())
  }catch{return false}
}
export async function readDocument(id){
  await chain.catch(()=>{});
  return transaction('readonly',(store,finish,fail)=>get(store,PREFIX+id,finish,fail))
}
export function saveDocument(doc){
  const snapshot=structuredClone(doc);
  return queue(()=>transaction('readwrite',(store,finish,fail)=>{
    get(store,INDEX,index=>{
      const list=(Array.isArray(index)?index:[]).filter(item=>item.id!==snapshot.id);
      list.push(documentSummary(snapshot));store.put(snapshot,PREFIX+snapshot.id);store.put(list,INDEX);finish(snapshot.id)
    },fail)
  }))
}
export function deleteStoredDocument(id){return deleteStoredDocuments([id])}
export function deleteStoredDocuments(ids){
  const selected=new Set(ids);
  return queue(()=>transaction('readwrite',(store,finish,fail)=>{
    get(store,INDEX,index=>{
      for(const id of selected)store.delete(PREFIX+id);
      store.put((Array.isArray(index)?index:[]).filter(item=>!selected.has(item.id)),INDEX);finish(ids)
    },fail)
  }))
}
