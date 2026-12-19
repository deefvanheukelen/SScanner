// Documents are stored independently, with a small thumbnail index for fast
// startup. Keep the existing database/store so older scans migrate atomically.
const DB='sumpel-scan',STORE='draft',INDEX='documents-index',PREFIX='document:',LEGACY='current';
let dbPromise,chain=Promise.resolve();
function open(){if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{if(!window.indexedDB){reject(new Error('IndexedDB niet beschikbaar'));return}const req=indexedDB.open(DB,1);req.onupgradeneeded=()=>req.result.createObjectStore(STORE);req.onsuccess=()=>{req.result.onversionchange=()=>{req.result.close();dbPromise=null};resolve(req.result)};req.onerror=()=>reject(req.error);req.onblocked=()=>reject(new Error('Opslag geblokkeerd'))});return dbPromise}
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
export function readDocuments(){
  return queue(()=>transaction('readwrite',(store,finish,fail)=>{
    get(store,INDEX,index=>{
      if(Array.isArray(index)){finish(index);return}
      // Upgrade the single pre-0.1.17 draft once. All writes and the old
      // record's removal commit together; a failed migration leaves it intact.
      get(store,LEGACY,draft=>{
        const pages=Array.isArray(draft?.pages)?draft.pages:[],name=typeof draft?.name==='string'?draft.name:'';
        const index=[];
        if(pages.length||name.trim()){
          const doc={id:'legacy-current',name,pages,updatedAt:Date.now()};
          store.put(doc,PREFIX+doc.id);index.push(documentSummary(doc))
        }
        store.put(index,INDEX);
        if(draft)store.delete(LEGACY);
        finish(index)
      },fail)
    },fail)
  }))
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
