import {imageFromBlob,canvasBlob,crop,filter,rotate,drawScaled,SOURCE_SIDE,MASTER_SIDE} from './images.js';
import {normalizePaper,paperDimensions,requiresRefilter,requiresRewarp} from './vision.js';
import {makeOcrSession} from './ocr.js';
import {selectableWords,reconstructPixels} from './rebuild.js';
import {PDF_FONT_WIDTHS} from './pdf-font.js';
// PDF 1.4: JPEG XObjects, optional positioned text and vector rules, exact
// byte offsets. No server or third-party PDF service.
const enc=new TextEncoder(),ascii=s=>enc.encode(s);
export const QUALITY={high:{size:3508,jpeg:.96},normal:{size:1750,jpeg:.84},small:{size:1150,jpeg:.67}};
const WESTERN='€\u0000‚ƒ„…†‡ˆ‰Š‹Œ\u0000Ž\u0000\u0000‘’“”•–—˜™š›œ\u0000žŸ';
export function pdfTextBytes(text){
  const bytes=[];
  for(const char of text.normalize('NFC')){
    const code=char.codePointAt(0);
    if(code>=32&&code<=126||code>=160&&code<=255)bytes.push(code);
    else{const i=WESTERN.indexOf(char);if(i<0||char==='\0')return null;bytes.push(128+i)}
  }
  return bytes.length?bytes:null
}
const hex=bytes=>bytes.map(b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();
const fmt=n=>Number.isFinite(n)?Number(n.toFixed(5)).toString():'0';
function pdfWord(word,originX,originY,iw,ih,ow,oh){
  const codes=pdfTextBytes(word.text);
  if(!codes)return '';
  const font=word.font==='Helvetica-Bold'?'Helvetica-Bold':'Helvetica',
    widths=PDF_FONT_WIDTHS[font],advance=codes.reduce((n,b)=>n+widths[b],0)/1000;
  if(!advance)return '';
  const sx=iw/ow,sy=ih/oh,h=word.h*sy,w=word.w*sx;
  if(!(w>0&&h>0))return '';
  const ascent=(/[A-ZÀ-Þbdfhkltȷ]/u.test(word.text)||/[^\x00-\x7F]/.test(word.text)) ? .718 : .523,
    descent=/[gjpqyç]/u.test(word.text) ? .207 : 0,
    size=h/(ascent+descent),baseline=originY+ih-(word.y+word.h)*sy+size*descent,
    stretch=w/(advance*size)*100;
  const x=originX+word.x*sx;
  return 'BT /'+(font==='Helvetica-Bold'?'F2':'F1')+' '+fmt(size)+' Tf '+(word.visible?'0':'3')+' Tr '+fmt(stretch)+' Tz 1 0 0 1 '+fmt(x)+' '+fmt(baseline)+' Tm <'+hex(codes)+'> Tj ET\n'
}
export function buildPdf(images,paper='a4'){
  if(!images.length)throw new Error('Geen pagina’s om te exporteren.');
  const chunks=[],offsets=[0];let length=0;
  const push=b=>{if(typeof b==='string')b=ascii(b);chunks.push(b);length+=b.length};
  const obj=(id,body)=>{offsets[id]=length;push(id+' 0 obj\n');if(Array.isArray(body))body.forEach(push);else push(body);push('\nendobj\n')};
  push('%PDF-1.4\n');push(new Uint8Array([37,226,227,207,211,10]));
  const usesText=images.some(image=>image.text?.length),fontId=3+images.length*3;
  obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
  obj(2,'<< /Type /Pages /Count '+images.length+' /Kids ['+images.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>');
  images.forEach(({bytes,width,height,format,text=[],rules=[],ocrWidth=width,ocrHeight=height},i)=>{
    const id=3+i*3,landscape=width>height;
    const selected=paper==='scan'?normalizePaper(format):normalizePaper(paper);
    const dimensions=paperDimensions(selected,landscape),mmToPt=72/25.4;
    let pw,ph;
    if(dimensions){pw=dimensions[0]*mmToPt;ph=dimensions[1]*mmToPt}
    else{const max=297*mmToPt,scale=max/Math.max(width,height);pw=width*scale;ph=height*scale}
    const scale=Math.min(pw/width,ph/height),iw=width*scale,ih=height*scale,ox=(pw-iw)/2,oy=(ph-ih)/2;
    // Keep the original media box precision used by the earlier release.
    const fixed=n=>Math.max(0,n).toFixed(5);
    let stream='q\n1 g\n0 0 '+fixed(pw)+' '+fixed(ph)+' re f\n';
    if(bytes)stream+=fixed(iw)+' 0 0 '+fixed(ih)+' '+fixed(ox)+' '+fixed(oy)+' cm\n/Im0 Do\n';
    stream+='Q\n';
    for(const rule of rules)stream+='q '+fmt(rule.gray)+' g '+fmt(ox+rule.x*iw/ocrWidth)+' '+fmt(oy+ih-(rule.y+rule.h)*ih/ocrHeight)+' '+fmt(rule.w*iw/ocrWidth)+' '+fmt(rule.h*ih/ocrHeight)+' re f Q\n';
    if(text.length){stream+='q 0 g\n';for(const word of text)stream+=pdfWord(word,ox,oy,iw,ih,ocrWidth,ocrHeight);stream+='Q\n'}
    const resources='<<'+(bytes?' /XObject << /Im0 '+(id+1)+' 0 R >>':'')+(text.length?' /Font << /F1 '+fontId+' 0 R /F2 '+(fontId+1)+' 0 R >>':'')+' >>';
    obj(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+fixed(pw)+' '+fixed(ph)+'] /Resources '+resources+' /Contents '+(id+2)+' 0 R >>');
    obj(id+1,bytes?['<< /Type /XObject /Subtype /Image /Width '+width+' /Height '+height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+bytes.length+' >>\nstream\n',bytes,'\nendstream']:'null');
    obj(id+2,'<< /Length '+ascii(stream).length+' >>\nstream\n'+stream+'endstream');
  });
  if(usesText){
    obj(fontId,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    obj(fontId+1,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')
  }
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
export async function exportPdf(pages,quality,paper='scan',onProgress=()=>{},onPage=()=>{},isCurrent=()=>true,extra={}){
  const options=QUALITY[quality]||QUALITY.normal,images=[],type=extra.type||'standard',ocr=type!=='standard';
  let session;
  const onOcr=extra.onOcrProgress||(()=>{});
  try{
    if(ocr){onOcr(null);session=await (extra.createOcrSession||makeOcrSession)(onOcr,extra.signal)}
    for(let i=0;i<pages.length;i++){
      if(!isCurrent())return null;
      onProgress(i+1,pages.length);const page=pages[i],format=paper==='scan'?normalizePaper(page.format):normalizePaper(paper);
      let c;
      const workSize=ocr?Math.max(options.size,2400):options.size;
      if(needsSourceRebuild(page,quality,format)){
        const source=await imageFromBlob(page.source,SOURCE_SIDE);
        if(!isCurrent())return null;
        const base=await crop(source,page.points,format,ocr||quality==='high'||page.recipeVersion===1?workSize:MASTER_SIDE);
        if(!isCurrent())return null;
        c=rotate(await filter(base,page.filter),page.turns||0);
      }else c=await imageFromBlob(page.image,workSize);
      if(!isCurrent())return null;
      let text=[],rules=[],converted=0,rebuilt=false,empty=false,ocrWidth=c.width,ocrHeight=c.height;
      if(session){
        onOcr(null);
        const words=await session.recognize(c);
        if(!isCurrent())return null;
        text=selectableWords(words).filter(w=>pdfTextBytes(w.text));
        if(type==='rebuilt'){
          const ctx=c.getContext('2d',{willReadFrequently:true}),pixels=ctx.getImageData(0,0,c.width,c.height);
          const result=reconstructPixels(pixels,words,t=>!!pdfTextBytes(t));
          ({rules,converted,empty,reconstructed:rebuilt}=result);
          text=result.text.filter(w=>pdfTextBytes(w.text));
          if(rebuilt)ctx.putImageData(pixels,0,0);
        }
      }
      if(Math.max(c.width,c.height)>options.size)c=drawScaled(c,options.size,'high');
      if(!isCurrent())return null;
      const bytes=empty?null:new Uint8Array(await (await canvasBlob(c,options.jpeg)).arrayBuffer());
      images.push({bytes,width:c.width,height:c.height,format,text,rules,ocrWidth,ocrHeight});
      onPage({...pdfResolution(c.width,c.height,format),words:text.length,converted,vectorRules:rules.length,rebuilt});
    }
    return isCurrent()?buildPdf(images,'scan'):null
  }finally{if(session)await session.close()}
}
export function safeName(name){return (name.trim().replace(/\.pdf$/i,'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').replace(/\.+$/,'').trim()||'Scan')+'.pdf'}
export function downloadBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
