// Store already-compressed PDFs without recompressing them. ZIP32, UTF-8 filenames.
const table=Uint32Array.from({length:256},(_,i)=>{
  let crc=i;for(let bit=0;bit<8;bit++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1;
  return crc>>>0
});
export async function zipFiles(files){
  if(files.length>65535)throw new Error('Te veel bestanden voor één ZIP.');
  const encoder=new TextEncoder(),locals=[],directory=[];let offset=0,centralSize=0;
  for(const file of files){
    const name=encoder.encode(file.name),bytes=new Uint8Array(await file.blob.arrayBuffer()),size=bytes.length;
    if(name.length>65535||offset+size+30+name.length>0xffffffff)throw new Error('ZIP-bestand is te groot.');
    let crc=0xffffffff;
    for(const byte of bytes)crc=table[(crc^byte)&255]^(crc>>>8);
    crc=(crc^0xffffffff)>>>0;
    const local=new Uint8Array(30+name.length),lh=new DataView(local.buffer);
    lh.setUint32(0,0x04034b50,true);lh.setUint16(4,20,true);lh.setUint16(6,0x800,true);lh.setUint16(12,33,true);
    lh.setUint32(14,crc,true);lh.setUint32(18,size,true);lh.setUint32(22,size,true);lh.setUint16(26,name.length,true);local.set(name,30);
    const central=new Uint8Array(46+name.length),ch=new DataView(central.buffer);
    ch.setUint32(0,0x02014b50,true);ch.setUint16(4,20,true);ch.setUint16(6,20,true);ch.setUint16(8,0x800,true);ch.setUint16(14,33,true);
    ch.setUint32(16,crc,true);ch.setUint32(20,size,true);ch.setUint32(24,size,true);ch.setUint16(28,name.length,true);ch.setUint32(42,offset,true);central.set(name,46);
    locals.push(local,file.blob);directory.push(central);offset+=local.length+size;centralSize+=central.length
  }
  if(offset+centralSize+22>0xffffffff)throw new Error('ZIP-bestand is te groot.');
  const end=new Uint8Array(22),eh=new DataView(end.buffer);
  eh.setUint32(0,0x06054b50,true);eh.setUint16(8,files.length,true);eh.setUint16(10,files.length,true);eh.setUint32(12,centralSize,true);eh.setUint32(16,offset,true);
  return new Blob([...locals,...directory,end],{type:'application/zip'})
}
