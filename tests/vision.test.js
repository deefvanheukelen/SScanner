import test from 'node:test';
import assert from 'node:assert/strict';
import {detectDocument,warpDocument,filterImage,fullQuad,validQuad,homography} from '../js/vision.js';
import {buildPdf,safeName} from '../js/pdf.js';
function sample(w=220,h=280){const data=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const left=40-y*.055,right=190-y*.025,top=30+x*.13,bottom=236+x*.09;const paper=x>left&&x<right&&y>top&&y<bottom;const shade=paper?(x>60&&x<150&&y%16<2?45:213+x*.15):50;const i=(y*w+x)*4;data[i]=data[i+1]=data[i+2]=shade;data[i+3]=255}return {data,width:w,height:h}}
test('Recognizes an inclined high-contrast document',()=>{const r=detectDocument(sample());assert.ok(r.quad,'document detected');assert.ok(validQuad(r.quad));assert.ok(r.confidence>.56);assert.ok(r.quad[0].x>.1&&r.quad[0].x<.25);assert.ok(r.quad[0].y>.10&&r.quad[0].y<.22);assert.ok(r.quad[2].x>.75&&r.quad[2].y>.80)});
test('Blank uniform image does not invent page boundaries',()=>{const data=new Uint8ClampedArray(128*128*4).fill(180);assert.equal(detectDocument({data,width:128,height:128}).quad,null)});
test('Perspective mapping hits all four corners',()=>{const q=[{x:10,y:15},{x:120,y:22},{x:110,y:180},{x:3,y:165}],M=homography(q);const map=(u,v)=>{const z=M[6]*u+M[7]*v+1;return{x:(M[0]*u+M[1]*v+M[2])/z,y:(M[3]*u+M[4]*v+M[5])/z}};[[0,0],[1,0],[1,1],[0,1]].forEach(([u,v],i)=>{const p=map(u,v);assert.ok(Math.abs(p.x-q[i].x)<1e-8&&Math.abs(p.y-q[i].y)<1e-8)})});
test('Warp and filters return valid image arrays',()=>{const s=sample(),r=detectDocument(s),c=warpDocument(s,r.quad);assert.ok(c.width>100&&c.height>140);for(const mode of ['auto','color','gray','bw']){const f=filterImage(c,mode);assert.equal(f.data.length,c.width*c.height*4);if(mode==='bw')for(let i=0;i<f.data.length;i+=4)assert.ok(f.data[i]===0||f.data[i]===255)}assert.ok(validQuad(fullQuad()));assert.ok(!validQuad([fullQuad()[0],fullQuad()[2],fullQuad()[1],fullQuad()[3]]))});
test('PDF has xref and two pages; filename is sanitized',async()=>{const pdf=buildPdf([{bytes:new Uint8Array([255,216,255,217]),width:10,height:20},{bytes:new Uint8Array([255,216,255,217]),width:20,height:10}]);const data=new Uint8Array(await pdf.arrayBuffer()),txt=new TextDecoder('latin1').decode(data);assert.ok(txt.startsWith('%PDF-1.4'));assert.match(txt,/\/Count 2/);assert.match(txt,/startxref\n\d+/);assert.equal(safeName('a/b.pdf'),'a-b.pdf');assert.equal(safeName(''),'Scan.pdf')});
test('Detects all corners of a rendered perspective photograph',async()=>{
  const {readFile}=await import('node:fs/promises');
  const data=new Uint8ClampedArray(await readFile(new URL('./fixtures/testdocument.rgba',import.meta.url)));
  const found=detectDocument({data,width:246,height:320});
  const expected=[{x:.19,y:.10},{x:.85,y:.169},{x:.81,y:.892},{x:.11,y:.808}];
  assert.ok(found.quad&&found.confidence>.75);
  expected.forEach((p,i)=>assert.ok(Math.hypot(p.x-found.quad[i].x,p.y-found.quad[i].y)<.027));
});
