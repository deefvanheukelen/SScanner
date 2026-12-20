import test from 'node:test';
import assert from 'node:assert/strict';
import {parseOcrWords} from '../js/ocr.js';
import {isTextHeavy,reconstructPixels} from '../js/rebuild.js';
import {buildPdf,pdfTextBytes} from '../js/pdf.js';
import {readFile} from 'node:fs/promises';

test('Local OCR TSV preserves confidence, reading order, positions, and rejects broken boxes',()=>{
  const header='level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext';
  const lines=[header,'5\t1\t1\t1\t1\t1\t10\t20\t50\t12\t94.5\tControle','5\t1\t1\t1\t1\t2\t70\t20\t30\t12\t98\t17,35','5\t1\t1\t1\t1\t3\t-1\t20\t30\t12\t99\tonjuist','5\t1\t1\t1\t1\t4\t95\t20\t30\t12\t99\tbuiten'];
  const words=parseOcrWords(lines.join('\n'),100,100);
  assert.deepEqual(words.map(w=>[w.text,w.x,w.y,w.w,w.h,w.confidence]),[['Controle',10,20,50,12,94.5],['17,35',70,20,30,12,98]]);
  assert.deepEqual(pdfTextBytes('één € –'),[233,233,110,32,128,32,150]);
  assert.equal(pdfTextBytes('漢字'),null);
});
function fixture(){
  const width=400,height=500,data=new Uint8ClampedArray(width*height*4);
  function paint(x,y,w,h,color){for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)data.set([...color,255],(j*width+i)*4)}
  for(let y=0;y<height;y++){const shade=Math.round(32*Math.exp(-(((y-235)/13)**2))),v=244-shade;paint(0,y,width,1,[v,v,v])}
  const labels=['Controle','Rapport','Ventilatie','Installatie','Technisch','Onderhoud','17,35','AB123','Onzeker'];
  const words=labels.map((text,i)=>{
    const x=25+(i%3)*120,y=45+Math.floor(i/3)*85,w=78,h=18;
    for(let j=0;j<7;j++)paint(x+3+j*10,y,3,h,[24,24,24]);
    return {text,x,y,w,h,line:'line'+Math.floor(i/3),confidence:i===8?68:98}
  });
  paint(40,350,305,2,[30,30,30]);paint(80,400,65,6,[25,70,160]);
  return {width,height,data,words}
}
test('Reconstruction promotes only safe words and long lines while preserving numbers, uncertain text and colored ink',()=>{
  const {width,height,data,words}=fixture(),before=data.slice();
  assert.ok(isTextHeavy(words));
  const result=reconstructPixels({width,height,data},words,t=>!!pdfTextBytes(t));
  assert.equal(result.reconstructed,true);assert.ok(result.converted>=5);assert.ok(result.rules.length>=1);
  assert.equal(result.text.find(w=>w.text==='17,35').visible,false);
  assert.equal(result.text.find(w=>w.text==='AB123').visible,false);
  assert.equal(result.text.find(w=>w.text==='Onzeker').visible,false);
  const number=words[6],i=((number.y+5)*width+number.x+3)*4;
  assert.equal(data[i],before[i],'dark measurement stroke unchanged');
  const colored=(402*width+90)*4;assert.deepEqual(data.slice(colored,colored+4),before.slice(colored,colored+4));
  const beforeShade=(235*width+200)*4;assert.ok(data[beforeShade]>before[beforeShade]+20,'neutral fold lightens');
  assert.equal(result.text.filter(w=>w.visible).length,result.converted)
});
test('Photo or sparse text fails the reconstruction classification without changing the raster',()=>{
  const {width,height,data,words}=fixture(),before=data.slice();
  const result=reconstructPixels({width,height,data},words.slice(0,2));
  assert.equal(result.reconstructed,false);assert.equal(result.converted,0);assert.deepEqual(data,before);
});
test('PDF text layer remains invisible in searchable mode and can be real visible text in rebuilt mode',async()=>{
  const page={bytes:new Uint8Array([255,216,255,217]),width:400,height:500,format:'a4',
    text:[{text:'Controle',x:10,y:15,w:65,h:18,visible:true,font:'Helvetica'},{text:'17,35',x:120,y:25,w:36,h:13,visible:false}],
    rules:[{x:15,y:90,w:120,h:2,gray:0.14}]};
  const rebuilt=Buffer.from(await buildPdf([page],'scan').arrayBuffer()).toString('latin1');
  assert.match(rebuilt,/\/BaseFont \/Helvetica/);assert.match(rebuilt,/0 Tr.*436F6E74726F6C65/);assert.match(rebuilt,/3 Tr.*31372C3335/);
  assert.match(rebuilt,/q 0\.14 g .* re f Q/);assert.match(rebuilt,/\/MediaBox \[0 0 595\.27559 841\.88976\]/);
  const searchable=Buffer.from(await buildPdf([{...page,text:page.text.map(w=>({...w,visible:false})),rules:[]}],'scan').arrayBuffer()).toString('latin1');
  assert.equal((searchable.match(/3 Tr/g)||[]).length,2);assert.ok(!searchable.includes('0 Tr'));
  const emptyRaster=Buffer.from(await buildPdf([{...page,bytes:null}],'scan').arrayBuffer()).toString('latin1');
  assert.ok(!emptyRaster.includes('/Subtype /Image'));assert.ok(emptyRaster.includes('436F6E74726F6C65'));
});
test('OCR assets are local, portable WebAssembly and versioned separately from documents',async()=>{
  const root=new URL('../',import.meta.url),read=n=>readFile(new URL(n,root));
  assert.deepEqual([...((await read('ocr/tesseract-core-lstm.wasm')).subarray(0,4))],[0,97,115,109]);
  const model=await read('ocr/eng.traineddata.gz');assert.deepEqual([...model.subarray(0,2)],[31,139]);
  const app=(await read('js/ocr.js')).toString(),sw=(await read('sw.js')).toString();
  for(const name of ['tesseract.min.js','worker.min.js','tesseract-core-lstm.js','tesseract-core-lstm.wasm','eng.traineddata.gz']){
    assert.ok((await read('ocr/'+name)).length>0);assert.ok(sw.includes('./ocr/'+name))
  }
  assert.ok(app.includes('document.baseURI'));assert.ok(app.includes('workerBlobURL:false'));
  assert.ok(!app.includes('https://'));assert.ok(sw.includes('sumpel-scanner-ocr-engine-v1'))
});
