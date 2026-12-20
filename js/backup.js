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
export async function writeMirror(doc){
  if(!validBackupRecord(doc))throw new Error('Ongeldig document voor reservekopie.');
  const dir=await mirrorDirectory();if(!dir)return false;
  const file=await dir.getFileHandle(filename(doc.id),{create:true});
  // createWritable normally stages an atomic replacement; never truncate the
  // existing valid file until the new snapshot has been written successfully.
  const writable=await file.createWritable();
  try{await writable.write(encodeBackup([doc]));await writable.close()}catch(error){try{await writable.abort()}catch{}throw error}
  return true
}
export async function readMirrors(){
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
export async function readMirror(id){
  const dir=await mirrorDirectory();if(!dir)return null;
  try{
    const handle=await dir.getFileHandle(filename(id)),file=await handle.getFile();
    // An opened OPFS File can become invalid if that path is later replaced.
    // Only the fallback document opened for editing needs an independent copy.
    const docs=await decodeBackup(new Blob([await file.arrayBuffer()],{type:TYPE}));
    return docs.length===1&&validBackupRecord(docs[0])&&docs[0].id===id?docs[0]:null
  }catch(error){if(error.name==='NotFoundError')return null;throw error}
}
