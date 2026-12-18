import {imageFromBlob,canvasBlob} from './images.js?v=0.1.4';
// Minimal standards-compliant PDF 1.4 writer: JPEG XObjects, page tree and
// exact byte offsets. No server, third-party CDN or PDF library required.
const enc=new TextEncoder(),ascii=s=>enc.encode(s);
export const QUALITY={high:{size:2600,jpeg:.94},normal:{size:1750,jpeg:.84},small:{size:1150,jpeg:.67}};
export function buildPdf(images,paper='a4'){
  if(!images.length)throw new Error('Geen pagina’s om te exporteren.');
  const chunks=[],offsets=[0];let length=0;
  const push=b=>{if(typeof b==='string')b=ascii(b);chunks.push(b);length+=b.length};
  const obj=(id,body)=>{offsets[id]=length;push(id+' 0 obj\n');if(Array.isArray(body))body.forEach(push);else push(body);push('\nendobj\n')};
  push('%PDF-1.4\n');push(new Uint8Array([37,226,227,207,211,10]));
  obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
  obj(2,'<< /Type /Pages /Count '+images.length+' /Kids ['+images.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>');
  images.forEach(({bytes,width,height},i)=>{
    const id=3+i*3,landscape=width>height;
    let pw=landscape?841.89:595.28,ph=landscape?595.28:841.89;
    if(paper==='original'){const scale=Math.min(pw/width,ph/height);pw=width*scale;ph=height*scale}
    const margin=paper==='a4'?12:0,scale=Math.min((pw-margin*2)/width,(ph-margin*2)/height),iw=width*scale,ih=height*scale;
    const fmt=n=>n.toFixed(3);
    const stream='q\n'+fmt(iw)+' 0 0 '+fmt(ih)+' '+fmt((pw-iw)/2)+' '+fmt((ph-ih)/2)+' cm\n/Im0 Do\nQ\n';
    obj(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+fmt(pw)+' '+fmt(ph)+'] /Resources << /XObject << /Im0 '+(id+1)+' 0 R >> >> /Contents '+(id+2)+' 0 R >>');
    obj(id+1,['<< /Type /XObject /Subtype /Image /Width '+width+' /Height '+height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+bytes.length+' >>\nstream\n',bytes,'\nendstream']);
    obj(id+2,'<< /Length '+ascii(stream).length+' >>\nstream\n'+stream+'endstream');
  });
  const start=length,total=offsets.length;push('xref\n0 '+total+'\n0000000000 65535 f \n');
  for(let i=1;i<total;i++)push(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
  push('trailer\n<< /Size '+total+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
  return new Blob(chunks,{type:'application/pdf'})
}
export async function exportPdf(pages,quality,paper,onProgress=()=>{}){
  const options=QUALITY[quality]||QUALITY.normal,images=[];
  for(let i=0;i<pages.length;i++){onProgress(i+1,pages.length);const c=await imageFromBlob(pages[i].image,options.size),b=await canvasBlob(c,options.jpeg);images.push({bytes:new Uint8Array(await b.arrayBuffer()),width:c.width,height:c.height})}
  return buildPdf(images,paper)
}
export function safeName(name){return (name.trim().replace(/\.pdf$/i,'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').replace(/\.+$/,'').trim()||'Scan')+'.pdf'}
export function downloadBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
