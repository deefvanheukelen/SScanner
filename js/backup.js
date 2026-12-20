// Portable, lossless scanner backup. The header only contains metadata; each
// original image remains a binary Blob, without base64 expansion or re-encoding.
const SIGNATURE='SUMPBAK1',MAX_HEADER=32*1024*1024;
const TYPE='application/x-sumpel-scanner-backup';
const MARKER='$sumpelBlob';
export function encodeBackup(documents){
  const blobs=[],descriptors=[],seen=new Map();
  const encoded=JSON.stringify(documents,(_key,value)=>{
    if(!(value instanceof Blob))return value;
    if(!seen.has(value)){seen.set(value,blobs.length);blobs.push(value);descriptors.push({size:value.size,type:value.type})}
    return {[MARKER]:seen.get(value)}
  });
  const encoder=new TextEncoder();
  const header=encoder.encode(JSON.stringify({version:1,documents:JSON.parse(encoded),blobs:descriptors}));
  if(header.length>MAX_HEADER)throw new Error('Reservekopie bevat te veel metadata.');
  const prefix=new Uint8Array(12);prefix.set(encoder.encode(SIGNATURE));new DataView(prefix.buffer).setUint32(8,header.length,true);
  return new Blob([prefix,header,...blobs],{type:TYPE})
}
export async function decodeBackup(file){
  if(!(file instanceof Blob)||file.size<12)throw new Error('Geen geldige Sumpel Scanner-reservekopie.');
  const prefix=new Uint8Array(await file.slice(0,12).arrayBuffer()),decoder=new TextDecoder();
  if(decoder.decode(prefix.slice(0,8))!==SIGNATURE)throw new Error('Geen geldige Sumpel Scanner-reservekopie.');
  const n=new DataView(prefix.buffer).getUint32(8,true);
  if(!n||n>MAX_HEADER||12+n>file.size)throw new Error('De reservekopie is beschadigd.');
  const header=JSON.parse(decoder.decode(await file.slice(12,12+n).arrayBuffer()));
  if(header?.version!==1||!Array.isArray(header.documents)||!Array.isArray(header.blobs))throw new Error('Niet-ondersteunde reservekopie.');
  let offset=12+n;
  const blobs=header.blobs.map(item=>{
    if(!item||!Number.isSafeInteger(item.size)||item.size<0||offset+item.size>file.size||typeof item.type!=='string')throw new Error('De reservekopie is beschadigd.');
    const blob=file.slice(offset,offset+item.size,item.type);offset+=item.size;return blob
  });
  if(offset!==file.size)throw new Error('De reservekopie is beschadigd.');
  return JSON.parse(JSON.stringify(header.documents),(_key,value)=>{
    if(value&&typeof value==='object'&&Object.keys(value).length===1&&Object.hasOwn(value,MARKER)){
      const i=value[MARKER];if(!Number.isInteger(i)||i<0||i>=blobs.length)throw new Error('De reservekopie is beschadigd.');
      return blobs[i]
    }
    return value
  })
}
export function validBackupRecord(doc){
  return !!doc&&typeof doc.id==='string'&&/^[a-zA-Z0-9._-]{1,120}$/.test(doc.id)&&
    Number.isFinite(doc.updatedAt)&&doc.updatedAt>=0&&
    (doc.deleted===true||(typeof doc.name==='string'&&Array.isArray(doc.pages)))
}

// A second local store outside the service worker cache and outside IndexedDB.
// Its version is a format version, never the app's release version.
const DIRECTORY='sumpel-scanner-reserve-v1';
let directoryPromise;
export async function mirrorDirectory(){
  if(!globalThis.navigator?.storage?.getDirectory)return null;
  if(!directoryPromise){
    const opening=(async()=>{const root=await navigator.storage.getDirectory();return root.getDirectoryHandle(DIRECTORY,{create:true})})();
    directoryPromise=opening;opening.catch(()=>{if(directoryPromise===opening)directoryPromise=null})
  }
  return directoryPromise
}
function filename(id){
  if(typeof id!=='string'||!/^[a-zA-Z0-9._-]{1,120}$/.test(id))throw new Error('Ongeldig document-ID.');
  return 'doc-'+id+'.sscan'
}
async function writeFileMirror(doc){
  if(!validBackupRecord(doc))throw new Error('Ongeldig document voor reservekopie.');
  const dir=await mirrorDirectory();if(!dir)return false;
  const file=await dir.getFileHandle(filename(doc.id),{create:true});
  // createWritable normally stages an atomic replacement; never truncate the
  // existing valid file until the new snapshot has been written successfully.
  const writable=await file.createWritable();
  try{await writable.write(encodeBackup([doc]));await writable.close()}catch(error){try{await writable.abort()}catch{}throw error}
  return true
}
async function readFileMirrors(){
  const dir=await mirrorDirectory();if(!dir)return {available:false,records:[],errors:0};
  const records=[];let errors=0;
  for await(const [name,handle] of dir.entries()){
    if(handle.kind!=='file'||!name.startsWith('doc-')||!name.endsWith('.sscan'))continue;
    try{
      const data=await decodeBackup(await handle.getFile());
      if(data.length!==1||!validBackupRecord(data[0])||filename(data[0].id)!==name)throw new Error('Ongeldige herstelkopie');
      records.push(data[0])
    }catch{errors++}
  }
  return {available:true,records,errors}
}
async function readFileMirror(id){
  const dir=await mirrorDirectory();if(!dir)return null;
  try{
    const handle=await dir.getFileHandle(filename(id)),file=await handle.getFile();
    // An opened OPFS File can become invalid if that path is later replaced.
    // Only the fallback document opened for editing needs an independent copy.
    const docs=await decodeBackup(new Blob([await file.arrayBuffer()],{type:TYPE}));
    return docs.length===1&&validBackupRecord(docs[0])&&docs[0].id===id?docs[0]:null
  }catch(error){if(error.name==='NotFoundError')return null;throw error}
}

// Cache Storage is a secondary local option on browsers where OPFS cannot
// write files (including mobile browsers without createWritable). This cache
// is independent of every release and is never used for network requests.
const RESERVE_CACHE='sumpel-scanner-reserve-v1';
const CACHE_PATH='/.__sumpel_scanner_reserve_v1__/';
function cacheKey(id){return new URL(CACHE_PATH+filename(id),location.origin).href}
async function reserveCache(){
  return globalThis.caches&&location.origin?caches.open(RESERVE_CACHE):null
}
function latestRecord(a,b){
  if(!a)return b;if(!b)return a;
  if(Boolean(a.deleted)!==Boolean(b.deleted))return b.deleted?b:a;
  return b.updatedAt>a.updatedAt?b:a
}
async function decodeCacheResponse(response,id){
  const list=await decodeBackup(await response.blob());
  if(list.length!==1||!validBackupRecord(list[0])||list[0].id!==id)throw Error('Ongeldige herstelkopie');
  return list[0]
}
export async function writeMirror(doc){
  if(!validBackupRecord(doc))throw Error('Ongeldig document voor reservekopie.');
  let fileSaved=false,fileError;
  try{fileSaved=await writeFileMirror(doc)}catch(error){fileError=error}
  // Keep the fallback updated if it ever held this document, even after OPFS
  // becomes writable again. In particular, propagate deliberate deletions.
  try{
    const cache=await reserveCache();
    if(cache){
      const key=cacheKey(doc.id);
      if(!fileSaved||await cache.match(key)){
        await cache.put(key,new Response(encodeBackup([doc]),{headers:{'Content-Type':TYPE}}));
        return true
      }
    }
  }catch(error){if(!fileSaved)throw error;console.warn('Extra herstelkopie kon niet worden bijgewerkt',error)}
  if(fileSaved)return true;
  if(fileError)throw fileError;
  return false
}
// A deletion must purge the payload from BOTH possible stores, not just
// whichever store is writable today. Leave only a tiny ID/timestamp marker
// in place of each existing copy, or remove that copy if replacement fails.
export async function eraseMirrors(record){
  const marker={id:record.id,deleted:true,updatedAt:record.updatedAt};
  let complete=true,durable=false,dir;
  try{
    dir=await mirrorDirectory();
    if(dir){
      const name=filename(marker.id);
      let exists=true;
      try{await dir.getFileHandle(name)}catch(error){if(error.name==='NotFoundError')exists=false;else throw error}
      if(exists){
        try{
          let previous;
          try{previous=await readFileMirror(marker.id)}catch{}
          if(previous?.deleted&&previous.updatedAt>=marker.updatedAt&&Object.keys(previous).every(k=>['id','deleted','updatedAt'].includes(k)))durable=true;
          else if(await writeFileMirror(marker))durable=true;
          else throw Error('Lokale kopie niet overschreven');
        }catch(error){
          try{await dir.removeEntry(name)}catch(e){if(e.name!=='NotFoundError')throw e}
        }
      }
    }
  }catch(error){complete=false}
  try{
    const cache=await reserveCache();
    if(cache){
      const key=cacheKey(marker.id),previous=await cache.match(key);
      if(previous){
        let old;
        try{old=await decodeCacheResponse(previous,marker.id)}catch{}
        if(old?.deleted&&old.updatedAt>=marker.updatedAt&&Object.keys(old).every(k=>['id','deleted','updatedAt'].includes(k)))durable=true;
        else try{
          await cache.put(key,new Response(encodeBackup([marker]),{headers:{'Content-Type':TYPE}}));durable=true
        }catch(error){
          await cache.delete(key);
          if(await cache.match(key))throw error
        }
      }
    }
  }catch(error){complete=false}
  return {complete,durable}
}
export async function readMirrors(){
  const records=new Map();let available=false,errors=0;
  try{
    const files=await readFileMirrors();available=files.available;errors+=files.errors;
    for(const doc of files.records)records.set(doc.id,doc)
  }catch{errors++}
  try{
    const cache=await reserveCache();
    if(cache){
      available=true;
      for(const key of await cache.keys()){
        const path=new URL(key.url).pathname;
        if(!path.startsWith(CACHE_PATH+'doc-')||!path.endsWith('.sscan'))continue;
        const id=path.slice(CACHE_PATH.length+4,-6);
        try{
          const response=await cache.match(key);
          if(!response)throw Error('Herstelkopie ontbreekt');
          const doc=await decodeCacheResponse(response,id);
          records.set(id,latestRecord(records.get(id),doc))
        }catch{errors++}
      }
    }
  }catch{errors++}
  return {available,records:[...records.values()],errors}
}
export async function readMirror(id){
  let record=null,error;
  try{record=await readFileMirror(id)}catch(e){error=e}
  try{
    const cache=await reserveCache(),response=cache?await cache.match(cacheKey(id)):null;
    if(response)record=latestRecord(record,await decodeCacheResponse(response,id))
  }catch(e){error=error||e}
  if(!record&&error)throw error;
  return record
}
