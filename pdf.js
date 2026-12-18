import {imageFromBlob,canvasBlob,crop,filter,rotate,drawScaled} from './images.js';
import {normalizePaper,paperDimensions} from './vision.js';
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
  images.forEach(({bytes,width,height,format},i)=>{
    const id=3+i*3,landscape=width>height;
    const selected=paper==='scan'?normalizePaper(format):normalizePaper(paper);
    const dimensions=paperDimensions(selected,landscape),mmToPt=72/25.4;
    let pw,ph;
    if(dimensions){pw=dimensions[0]*mmToPt;ph=dimensions[1]*mmToPt}
    else{const max=297*mmToPt,scale=max/Math.max(width,height);pw=width*scale;ph=height*scale}
    // The scan is already projectively corrected to the selected ratio.
    // Fill the complete physical sheet without artificial white margins.
    const fmt=n=>n.toFixed(5);
    const stream='q\n'+fmt(pw)+' 0 0 '+fmt(ph)+' 0 0 cm\n/Im0 Do\nQ\n';
    obj(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+fmt(pw)+' '+fmt(ph)+'] /Resources << /XObject << /Im0 '+(id+1)+' 0 R >> >> /Contents '+(id+2)+' 0 R >>');
    obj(id+1,['<< /Type /XObject /Subtype /Image /Width '+width+' /Height '+height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+bytes.length+' >>\nstream\n',bytes,'\nendstream']);
    obj(id+2,'<< /Length '+ascii(stream).length+' >>\nstream\n'+stream+'endstream');
  });
  const start=length,total=offsets.length;push('xref\n0 '+total+'\n0000000000 65535 f \n');
  for(let i=1;i<total;i++)push(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
  push('trailer\n<< /Size '+total+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
  return new Blob(chunks,{type:'application/pdf'})
}
export async function exportPdf(pages,quality,paper='scan',onProgress=()=>{}){
  const options=QUALITY[quality]||QUALITY.normal,images=[];
  for(let i=0;i<pages.length;i++){
    onProgress(i+1,pages.length);const page=pages[i],format=paper==='scan'?normalizePaper(page.format):normalizePaper(paper);
    let c;
    // Legacy pages and changed formats are rewarped from the original photo.
    // Never crop an already-filtered page or discard its faint details.
    if(page.format!==format||(page.filter==='bw'&&page.filterVersion!==2)){
      const source=await imageFromBlob(page.source,3000),base=await crop(source,page.points,format);
      c=drawScaled(rotate(await filter(base,page.filter),page.turns||0),options.size);
    }else c=await imageFromBlob(page.image,options.size);
    const b=await canvasBlob(c,options.jpeg);images.push({bytes:new Uint8Array(await b.arrayBuffer()),width:c.width,height:c.height,format});
  }
  return buildPdf(images,'scan')
}
export function safeName(name){return (name.trim().replace(/\.pdf$/i,'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').replace(/\.+$/,'').trim()||'Scan')+'.pdf'}
export function downloadBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
