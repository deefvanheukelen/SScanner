// One local draft, with transactional writes. No account or network storage.
const DB='sumpel-scan',STORE='draft';let dbPromise;
function open(){if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{if(!window.indexedDB){reject(new Error('IndexedDB niet beschikbaar'));return}const req=indexedDB.open(DB,1);req.onupgradeneeded=()=>req.result.createObjectStore(STORE);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(new Error('Opslag geblokkeerd'))});return dbPromise}
export async function readDraft(){const db=await open();return new Promise((res,rej)=>{const req=db.transaction(STORE).objectStore(STORE).get('current');req.onsuccess=()=>res(req.result);req.onerror=()=>rej(req.error)})}
let chain=Promise.resolve();
export function saveDraft(draft){const snapshot=structuredClone(draft);const job=chain.catch(()=>{}).then(async()=>{const db=await open();return new Promise((res,rej)=>{const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).put(snapshot,'current');tx.oncomplete=()=>res();tx.onerror=()=>rej(tx.error);tx.onabort=()=>rej(tx.error)})});chain=job;return job}
