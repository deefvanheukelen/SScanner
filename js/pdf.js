import {imageFromBlob,canvasBlob,crop,filter,rotate,drawScaled,SOURCE_SIDE,MASTER_SIDE} from './images.js';
import {normalizePaper,paperDimensions,requiresRefilter,requiresRewarp} from './vision.js';
// Minimal standards-compliant PDF 1.4 writer: JPEG XObjects, page tree and
// exact byte offsets. No server, third-party CDN or PDF library required.
const enc=new TextEncoder(),ascii=s=>enc.encode(s);
export const QUALITY={high:{size:3508,jpeg:.96},normal:{size:1750,jpeg:.84},small:{size:1150,jpeg:.67}};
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
    // Uniform scaling also protects old or externally supplied rasters.
    // PDF pages are always the exact selected physical paper size.
    const scale=Math.min(pw/width,ph/height),iw=width*scale,ih=height*scale;
    const fmt=n=>Math.max(0,n).toFixed(5);
    const stream='q\n1 g\n0 0 '+fmt(pw)+' '+fmt(ph)+' re f\n'+fmt(iw)+' 0 0 '+fmt(ih)+' '+fmt((pw-iw)/2)+' '+fmt((ph-ih)/2)+' cm\n/Im0 Do\nQ\n';
    obj(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+fmt(pw)+' '+fmt(ph)+'] /Resources << /XObject << /Im0 '+(id+1)+' 0 R >> >> /Contents '+(id+2)+' 0 R >>');
    obj(id+1,['<< /Type /XObject /Subtype /Image /Width '+width+' /Height '+height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+bytes.length+' >>\nstream\n',bytes,'\nendstream']);
    obj(id+2,'<< /Length '+ascii(stream).length+' >>\nstream\n'+stream+'endstream');
  });
  const start=length,total=offsets.length;push('xref\n0 '+total+'\n0000000000 65535 f \n');
  for(let i=1;i<total;i++)push(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
  push('trailer\n<< /Size '+total+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
  return new Blob(chunks,{type:'application/pdf'})
}
export function pdfResolution(width,height,format){
  const mm=paperDimensions(format,width>height)||[width*297/Math.max(width,height),height*297/Math.max(width,height)];
  return {width,height,dpi:Math.round(Math.min(width*25.4/mm[0],height*25.4/mm[1])),format};
}
export function needsSourceRebuild(page,quality,format){
  return page.recipeVersion===1||quality==='high'||page.format!==format||requiresRefilter(page)||requiresRewarp(page);
}
export async function exportPdf(pages,quality,paper='scan',onProgress=()=>{},onPage=()=>{},isCurrent=()=>true){
  const options=QUALITY[quality]||QUALITY.normal,images=[];
  for(let i=0;i<pages.length;i++){
    if(!isCurrent())return null;
    onProgress(i+1,pages.length);const page=pages[i],format=paper==='scan'?normalizePaper(page.format):normalizePaper(paper);
    let c;
    // Legacy pages and changed formats are rewarped from the original photo.
    // Never crop an already-filtered page or discard its faint details.
    if(needsSourceRebuild(page,quality,format)){
      // High quality must use the original photo, not the already-compressed
      // 2600-pixel intermediate. Rectify directly at the target resolution.
      const source=await imageFromBlob(page.source,SOURCE_SIDE);
      if(!isCurrent())return null;
      const base=await crop(source,page.points,format,quality==='high'||page.recipeVersion===1?options.size:MASTER_SIDE);
      if(!isCurrent())return null;
      c=rotate(await filter(base,page.filter),page.turns||0);
      if(Math.max(c.width,c.height)>options.size)c=drawScaled(c,options.size,'high');
    }else c=await imageFromBlob(page.image,options.size);
    if(!isCurrent())return null;
    const b=await canvasBlob(c,options.jpeg);images.push({bytes:new Uint8Array(await b.arrayBuffer()),width:c.width,height:c.height,format});
    onPage(pdfResolution(c.width,c.height,format));
  }
  return isCurrent()?buildPdf(images,'scan'):null
}
export function safeName(name){return (name.trim().replace(/\.pdf$/i,'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').replace(/\.+$/,'').trim()||'Scan')+'.pdf'}
export function downloadBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
