import test from 'node:test';
import assert from 'node:assert/strict';
import {detectDocument,refineCapturedQuad,warpDocument,filterImage,fullQuad,validQuad,homography,paperDimensions,normalizePaper,PAPER_MM,FILTER_VERSION,requiresRefilter} from '../js/vision.js';
import {buildPdf,safeName} from '../js/pdf.js';
import {PREVIEW_SIDE} from '../js/images.js';
function sample(w=220,h=280){const data=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const left=40-y*.055,right=190-y*.025,top=30+x*.13,bottom=236+x*.09;const paper=x>left&&x<right&&y>top&&y<bottom;const shade=paper?(x>60&&x<150&&y%16<2?45:213+x*.15):50;const i=(y*w+x)*4;data[i]=data[i+1]=data[i+2]=shade;data[i+3]=255}return {data,width:w,height:h}}
test('Recognizes an inclined high-contrast document',()=>{const r=detectDocument(sample());assert.ok(r.quad,'document detected');assert.ok(validQuad(r.quad));assert.ok(r.confidence>.56);assert.ok(r.quad[0].x>.1&&r.quad[0].x<.25);assert.ok(r.quad[0].y>.10&&r.quad[0].y<.22);assert.ok(r.quad[2].x>.75&&r.quad[2].y>.80)});
test('Blank uniform image does not invent page boundaries',()=>{const data=new Uint8ClampedArray(128*128*4).fill(180);assert.equal(detectDocument({data,width:128,height:128}).quad,null)});
test('Perspective mapping hits all four corners',()=>{const q=[{x:10,y:15},{x:120,y:22},{x:110,y:180},{x:3,y:165}],M=homography(q);const map=(u,v)=>{const z=M[6]*u+M[7]*v+1;return{x:(M[0]*u+M[1]*v+M[2])/z,y:(M[3]*u+M[4]*v+M[5])/z}};[[0,0],[1,0],[1,1],[0,1]].forEach(([u,v],i)=>{const p=map(u,v);assert.ok(Math.abs(p.x-q[i].x)<1e-8&&Math.abs(p.y-q[i].y)<1e-8)})});
test('Warp and filters return valid image arrays',()=>{const s=sample(),r=detectDocument(s),c=warpDocument(s,r.quad);assert.ok(c.width>100&&c.height>140);for(const mode of ['auto','color','gray','bw']){const f=filterImage(c,mode);assert.equal(f.data.length,c.width*c.height*4);if(mode==='bw')for(let i=0;i<f.data.length;i+=4)assert.ok(f.data[i]===f.data[i+1]&&f.data[i]===f.data[i+2])}assert.ok(validQuad(fullQuad()));assert.ok(!validQuad([fullQuad()[0],fullQuad()[2],fullQuad()[1],fullQuad()[3]]))});
test('PDF has xref and two pages; filename is sanitized',async()=>{const pdf=buildPdf([{bytes:new Uint8Array([255,216,255,217]),width:10,height:20},{bytes:new Uint8Array([255,216,255,217]),width:20,height:10}]);const data=new Uint8Array(await pdf.arrayBuffer()),txt=new TextDecoder('latin1').decode(data);assert.ok(txt.startsWith('%PDF-1.4'));assert.match(txt,/\/Count 2/);assert.match(txt,/startxref\n\d+/);assert.equal(safeName('a/b.pdf'),'a-b.pdf');assert.equal(safeName(''),'Scan.pdf')});
test('Detects all corners of a rendered perspective photograph',async()=>{
  const {readFile}=await import('node:fs/promises');
  const data=new Uint8ClampedArray(await readFile(new URL('./fixtures/testdocument.rgba',import.meta.url)));
  const found=detectDocument({data,width:246,height:320});
  const expected=[{x:.19,y:.10},{x:.85,y:.169},{x:.81,y:.892},{x:.11,y:.808}];
  assert.ok(found.quad&&found.confidence>.75);
  expected.forEach((p,i)=>assert.ok(Math.hypot(p.x-found.quad[i].x,p.y-found.quad[i].y)<.027));
});

// A phone-shaped cast shadow is not a document, even with strong edges.
function shadowScene({paper=true,overlap=false,ambient=80,soft=3,noise=0,warm=false}={}){
  const width=246,height=320,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const inside=x>=25&&x<=221&&y>=22&&y<=297;
    const base=paper?(inside?235:ambient):235;
    const left=overlap?98:73,right=overlap?242:180,top=90,bottom=260;
    const d=Math.min(x-left,right-x,y-top,bottom-y);
    const shadow=Math.max(0,Math.min(1,(d+soft)/(2*soft)));
    const text=paper&&inside&&x>45&&x<197&&y>46&&y<278&&y%17<2;
    const grain=noise*((x*17+y*29+x*y*3)%5-2)/2;
    const gray=Math.round((text?52:base)*(1-.59*shadow)+grain);
    const i=(y*width+x)*4;data[i]=gray+(warm&&!inside?8:0);data[i+1]=gray;data[i+2]=gray-(warm&&!inside?17:0);data[i+3]=255;
  }
  return {data,width,height};
}
function assertPaper(result){
  assert.ok(result.quad,'paper detected');
  const expected=[{x:25/245,y:22/319},{x:221/245,y:22/319},{x:221/245,y:297/319},{x:25/245,y:297/319}];
  expected.forEach((p,i)=>assert.ok(Math.hypot(p.x-result.quad[i].x,p.y-result.quad[i].y)<.04,JSON.stringify(result)));
}
test('Rejects an isolated phone shadow on an otherwise uniform white surface',()=>{
  for(const soft of [1,3,7])assert.equal(detectDocument(shadowScene({paper:false,soft})).quad,null);
});
test('Detects the whole light paper rather than the phone shadow inside it',()=>{
  assertPaper(detectDocument(shadowScene()));
});
test('Retains the outer page even if the shadow reaches past one edge',()=>{
  assertPaper(detectDocument(shadowScene({overlap:true})));
});
test('Detects the real page on a lighter background with an internal shadow',()=>{
  assertPaper(detectDocument(shadowScene({ambient:185})));
});
test('Preserves the perspective-photo corners under a broad neutral phone shadow',async()=>{
  const {readFile}=await import('node:fs/promises');
  const width=246,height=320,data=new Uint8ClampedArray(await readFile(new URL('./fixtures/testdocument.rgba',import.meta.url)));
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const d=Math.min(x-85,183-x,y-105,248-y);
    const shadow=Math.max(0,Math.min(1,(d+4)/8))*.57;
    const i=(y*width+x)*4;
    for(let c=0;c<3;c++)data[i+c]*=1-shadow;
  }
  const found=detectDocument({data,width,height});
  const expected=[{x:.19,y:.10},{x:.85,y:.169},{x:.81,y:.892},{x:.11,y:.808}];
  assert.ok(found.quad&&found.confidence>=.72,JSON.stringify(found));
  expected.forEach((p,i)=>assert.ok(Math.hypot(p.x-found.quad[i].x,p.y-found.quad[i].y)<.04,JSON.stringify(found)));
});

test('Detects light paper on a nearly matching grey table (15 and 7 levels contrast)',()=>{
  for(const ambient of [220,228]){const r=detectDocument(shadowScene({ambient,noise:2}));assertPaper(r);assert.ok(r.confidence>=.72,"eligible for stable automatic capture");}
});
test('Detects white paper against a pale warm tabletop using colour contrast',()=>{
  const r=detectDocument(shadowScene({ambient:232,noise:2,warm:true}));assertPaper(r);assert.ok(r.confidence>=.72);
});
test('Rejects an almost flat surface with faint rectangular shadow and grain',()=>{
  const width=246,height=320,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const dark=x>=55&&x<=185&&y>=60&&y<=265?8:0;
    const k=(y*width+x)*4;data[k]=data[k+1]=data[k+2]=235-dark+((x*19+y*13)%5-2);data[k+3]=255;
  }
  assert.equal(detectDocument({data,width,height}).quad,null);
});

test('Detects faint page edges even with a smooth lighting gradient across the table',()=>{
  const scene=shadowScene({ambient:228,noise:1});
  for(let y=0;y<scene.height;y++)for(let x=0;x<scene.width;x++){
    const ramp=Math.round(15*x/(scene.width-1)-7);
    const i=(y*scene.width+x)*4;
    for(let c=0;c<3;c++)scene.data[i+c]+=ramp;
  }
  const r=detectDocument(scene);assertPaper(r);assert.ok(r.confidence>=.72);
});
test('Quick perspective preview keeps the same aspect ratio and full export remains high resolution',()=>{
  const width=1800,height=2400,data=new Uint8ClampedArray(width*height*4).fill(220);
  const points=[{x:.08,y:.08},{x:.94,y:.12},{x:.92,y:.91},{x:.10,y:.93}];
  const preview=warpDocument({data,width,height},points,PREVIEW_SIDE);
  const full=warpDocument({data,width,height},points,2600);
  assert.equal(Math.max(preview.width,preview.height),1800);
  assert.ok(Math.max(full.width,full.height)>2000);
  assert.ok(Math.abs(preview.width/preview.height-full.width/full.height)<.002);
  assert.equal(data[0],220);
});

test('Recognizes an almost white-on-white page with just four brightness levels of contrast',()=>{
  const r=detectDocument(shadowScene({ambient:231,noise:1}));assertPaper(r);assert.ok(r.confidence>=.62);
});
test('Rejects an extremely faint negative shadow rather than a paper edge',()=>{
  const width=246,height=320,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const dark=x>=55&&x<=185&&y>=60&&y<=265?4:0;
    const k=(y*width+x)*4;data[k]=data[k+1]=data[k+2]=235-dark+((x*19+y*13)%3-1);data[k+3]=255;
  }
  assert.equal(detectDocument({data,width,height}).quad,null);
});

// A pale invoice with grid lines and a broad phone shadow: the outer page
// matters, not the many rectangular cells. No customer imagery is included.
function invoiceScene({clipped=false}={}){
  const width=180,height=320,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const l=clipped?-12:17,r=clipped?192:163,top=33+.05*x,bottom=286-.04*x;
    const inside=x>=l&&x<=r&&y>=top&&y<=bottom;
    const grid=inside&&x>l+12&&x<r-9&&y>65&&y<250&&((x-(l+12))%24<1||y%17<1);
    const shadow=Math.max(0,1-Math.hypot((x-55)/105,(y-205)/150))*.32;
    const v=Math.round((inside?(grid?92:225):216)*(1-shadow)+(x*.035)+(y*.012));
    const k=(y*width+x)*4;data[k]=v;data[k+1]=v;data[k+2]=v-(inside?0:3);data[k+3]=255;
  }
  return {data,width,height};
}
test('Low contrast invoice with internal grid and broad shadow keeps the outside corners',()=>{
  const r=detectDocument(invoiceScene());
  assert.ok(r.quad,JSON.stringify(r));
  const q=[{x:17/179,y:34/319},{x:163/179,y:41/319},{x:163/179,y:279/319},{x:17/179,y:285/319}];
  q.forEach((v,i)=>assert.ok(Math.hypot(v.x-r.quad[i].x,v.y-r.quad[i].y)<.055,JSON.stringify(r)));
});
test('Rejects an internal table when the actual page extends past both sides',()=>{
  const r=detectDocument(invoiceScene({clipped:true}));
  assert.equal(r.quad,null,JSON.stringify(r));
});

test('Every selected ISO paper format rectifies to its exact aspect ratio within pixel rounding',()=>{
  const input={width:420,height:680,data:new Uint8ClampedArray(420*680*4).fill(210)};
  const quad=[{x:.09,y:.04},{x:.87,y:.10},{x:.96,y:.96},{x:.04,y:.93}];
  for(const [format,mm] of Object.entries(PAPER_MM)){
    const out=warpDocument(input,quad,1280,format);
    assert.ok(Math.abs(out.width-out.height*mm[0]/mm[1])<=1,format);
  }
  const landscape={width:680,height:420,data:new Uint8ClampedArray(680*420*4).fill(210)};
  const out=warpDocument(landscape,fullQuad(),1280,'a4');
  assert.ok(Math.abs(out.height-out.width*210/297)<=1);
  const original=warpDocument(input,fullQuad(),1280,'original');
  assert.equal(original.width,419);assert.equal(original.height,679);
  assert.equal(normalizePaper(undefined),'a4');assert.equal(paperDimensions('original'),null);
});
test('PDF media boxes have exact ISO dimensions and uniformly fit content inside the page',async()=>{
  for(const [format,[w,h]] of Object.entries(PAPER_MM)){
    const images=[{bytes:new Uint8Array([255,216,255,217]),width:210,height:297,format},{bytes:new Uint8Array([255,216,255,217]),width:297,height:210,format}];
    const txt=await buildPdf(images,'scan').text();
    const boxes=[...txt.matchAll(/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map(m=>m.slice(1).map(Number));
    assert.equal(boxes.length,2);
    assert.ok(Math.abs(boxes[0][0]*25.4/72-w)<.00001);
    assert.ok(Math.abs(boxes[0][1]*25.4/72-h)<.00001);
    assert.ok(Math.abs(boxes[1][0]*25.4/72-h)<.00001);
    assert.ok(Math.abs(boxes[1][1]*25.4/72-w)<.00001);
    const matrices=[...txt.matchAll(/([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm/g)].map(m=>m.slice(1).map(Number));
    assert.equal(matrices.length,2);
    for(const [i,[iw,ih,x,y]] of matrices.entries()){
      assert.ok(Math.abs(iw/ih-images[i].width/images[i].height)<1e-6);
      assert.ok(Math.abs(iw+2*x-boxes[i][0])<.00003);
      assert.ok(Math.abs(ih+2*y-boxes[i][1])<.00003);
      assert.ok(x<.00001||y<.00001,'at least one dimension fills the page');
    }
  }
  const original=await buildPdf([{bytes:new Uint8Array([255,216,255,217]),width:300,height:100,format:'original'}],'scan').text();
  const [,w,h]=original.match(/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/);
  assert.ok(Math.abs(Number(w)/Number(h)-3)<1e-6);
});
test('Black-and-white filter retains faint gray print, thin lines and text on gray headings in bright and shadowed areas',()=>{
  const width=480,height=680,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const paper=x<240?235:145,bar=y>=195&&y<220,textInBar=y>=205&&y<209,thin=y===100||y===300;
    const value=bar?Math.round(paper*(textInBar?.42:.68)):thin?paper-16:y===400?Math.round(paper*.35):paper;
    const i=(y*width+x)*4;data[i]=data[i+1]=data[i+2]=value;data[i+3]=255;
  }
  const out=filterImage({data,width,height},'bw').data,auto=filterImage({data,width,height},'auto').data;
  for(const x of [70,350]){
    const get=y=>out[(y*width+x)*4];
    assert.ok(get(50)>=250,'paper remains white');
    assert.ok(get(100)<=232&&get(100)>=175,'fine light line still visible without turning black');
    assert.ok(get(99)>=250&&get(101)>=250,'one-pixel line does not grow thicker');
    assert.ok(get(200)>=100&&get(200)<=185,'gray table cell must stay gray, not black or white');
    assert.ok(get(200)-get(206)>=45,'dark text is clearly distinct on gray background');
    assert.ok(get(400)<85,'dark print has strong contrast');
    assert.ok(get(100)>get(200)&&get(200)>get(206),'retains rather than binarizes tones');
    assert.ok(auto[(200*width+x)*4]<220&&auto[(200*width+x)*4]-auto[(206*width+x)*4]>40,'Auto also preserves the gray header');
  }
});
test('Auto gently whitens warm low-contrast paper while keeping faint print and colored markings',()=>{
  const width=300,height=440,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4,shade=x<150?1:.7;
    const rgb=y===100?[197,189,176]:y>=240&&y<250?[60,102,175]:[226,219,206];
    for(let k=0;k<3;k++)data[i+k]=rgb[k]*shade;data[i+3]=255;
  }
  const img={data,width,height},out=filterImage(img,'auto').data;
  for(const x of [40,250]){
    const p=y=>Array.from(out.slice((y*width+x)*4,(y*width+x)*4+3));
    const paper=p(50),ink=p(100),stamp=p(245);
    assert.ok(Math.min(...paper)>=247,JSON.stringify(paper));
    assert.ok(Math.min(...paper)-Math.min(...ink)>=20,'faint print visually distinct');
    assert.ok(stamp[2]-stamp[0]>=70,'colored stamp still blue');
  }
  assert.deepEqual(filterImage(img,'color').data,data,'unfiltered scan does not change');
});
test('Only older Auto and Zwart-wit pages need to be rebuilt with the new filter',()=>{
  for(const filter of ['auto','bw']){
    assert.ok(requiresRefilter({filter,filterVersion:2}));
    assert.ok(!requiresRefilter({filter,filterVersion:FILTER_VERSION}));
  }
  assert.ok(requiresRefilter({filter:'auto',filterVersion:3}));
  assert.ok(!requiresRefilter({filter:'bw',filterVersion:3}));
  assert.ok(requiresRefilter({filter:'auto',filterVersion:4}));
  assert.ok(!requiresRefilter({filter:'bw',filterVersion:4}));
  for(const filter of ['color','gray'])assert.ok(!requiresRefilter({filter}));
});

test('Free detection and default perspective correction accept long receipts, landscape sheets and squares without forcing A4',()=>{
  const width=320,height=320;
  for(const [x0,y0,x1,y1] of [[85,25,210,292],[22,104,298,210],[62,62,254,254],[92,19,183,300]]){
    const data=new Uint8ClampedArray(width*height*4);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const paper=x>=x0&&x<=x1&&y>=y0&&y<=y1,ink=paper&&x>=x0+15&&x<=x1-15&&y>y0+12&&y<y1-12&&y%17===0;
      const i=(y*width+x)*4,v=paper?(ink?85:239):70;data[i]=data[i+1]=data[i+2]=v;data[i+3]=255;
    }
    const input={data,width,height},r=detectDocument(input);
    assert.ok(r.quad&&r.confidence>=.72);
    const expected=[[x0,y0],[x1,y0],[x1,y1],[x0,y1]];
    expected.forEach(([x,y],i)=>assert.ok(Math.hypot(r.quad[i].x-x/319,r.quad[i].y-y/319)<.025));
    const rect=warpDocument(input,r.quad,2600),ratio=(x1-x0)/(y1-y0);
    assert.ok(Math.abs(rect.width/rect.height-ratio)<.035,'free ratio');
    const a4=warpDocument(input,r.quad,2600,'a4');
    assert.ok(Math.abs(a4.width/a4.height-(a4.width>a4.height?297/210:210/297))<.025,'A4 only after explicit choice');
  }
});

function stripedInput(width,height){
  const data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const k=(y*width+x)*4;
    data.set([x%11===0?45:180,y%17===0?60:165,110,255],k);
  }
  return {data,width,height};
}
function contentBounds(out){
  const c=out.content;
  return c?{x:Math.round(c.x*out.width),y:Math.round(c.y*out.height),w:Math.round(c.w*out.width),h:Math.round(c.h*out.height)}:{x:0,y:0,w:out.width,h:out.height};
}
function extractContent(out){
  const {x,y,w,h}=contentBounds(out),data=new Uint8ClampedArray(w*h*4);
  for(let j=0;j<h;j++)data.set(out.data.subarray(((y+j)*out.width+x)*4,((y+j)*out.width+x+w)*4),j*w*4);
  return data;
}
function assertWhiteMargins(out){
  const {x,y,w,h}=contentBounds(out);
  for(let j=0;j<out.height;j++)for(let i=0;i<out.width;i++){
    if(i>=x&&i<x+w&&j>=y&&j<y+h)continue;
    const k=(j*out.width+i)*4;
    assert.equal(out.data[k],255);assert.equal(out.data[k+1],255);assert.equal(out.data[k+2],255);assert.equal(out.data[k+3],255);
  }
}
test('A-series fits narrow, wide and square crops without losing available source pixels or distorting them',()=>{
  for(const [width,height] of [[121,401],[401,121],[205,205],[301,201],[201,301]]){
    const input=stripedInput(width,height),original=warpDocument(input,fullQuad(),1000,'original');
    for(const [format,mm] of Object.entries(PAPER_MM)){
      const out=warpDocument(input,fullQuad(),1000,format),c=contentBounds(out);
      const landscape=width>height,ratio=landscape?mm[1]/mm[0]:mm[0]/mm[1];
      assert.ok(Math.abs(out.width-ratio*out.height)<1.5);
      assert.equal(c.w,original.width);assert.equal(c.h,original.height);
      assert.ok(Math.abs(out.width-c.w-2*c.x)<=1&&Math.abs(out.height-c.h-2*c.y)<=1);
      assert.deepEqual(extractContent(out),original.data,'native content pixels unchanged '+format);
      assertWhiteMargins(out);
    }
  }
});
test('When a resolution cap is necessary, the scan shrinks uniformly and added white space does not affect filtering',()=>{
  for(const [w,h] of [[700,700],[350,700],[700,350]]){
    const source=stripedInput(w,h),padded=warpDocument(source,fullQuad(),320,'a4'),c=contentBounds(padded);
    assert.equal(Math.max(padded.width,padded.height),320);
    assert.ok(Math.abs(c.w-c.h*(w-1)/(h-1))<=1.5);
    assertWhiteMargins(padded);
    const raw={data:extractContent(padded),width:c.w,height:c.h};
    for(const mode of ['auto','gray','bw','color']){
      const result=filterImage(padded,mode);
      assertWhiteMargins(result);
      assert.deepEqual(extractContent(result),filterImage(raw,mode).data);
    }
  }
});
test('PDF writer never stretches a wide or square picture onto an ISO sheet',async()=>{
  for(const [width,height] of [[1000,300],[300,1000],[600,600]]){
    const txt=await buildPdf([{bytes:new Uint8Array([255,216,255,217]),width,height,format:'a4'}],'scan').text();
    const [pw,ph]=txt.match(/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/).slice(1).map(Number);
    const [iw,ih,x,y]=txt.match(/([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm/).slice(1).map(Number);
    assert.ok(Math.abs(iw/ih-width/height)<1e-6);
    assert.ok(Math.abs(2*x+iw-pw)<.00003&&Math.abs(2*y+ih-ph)<.00003);
    assert.ok(x>0||y>0);assert.match(txt,/1 g\n0 0 [\d.]+ [\d.]+ re f/);
  }
});

// Synthetic reproduction of the notebook scene, without storing the user photo.
function notebookScene({wood=[178,154,124],paper=[177,179,174],tilt=.055,laptopTilt=-.065,shadow=.30,grid=11}={}){
  const width=204,height=320,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const left=21-.045*y,right=194,top=33+tilt*x,bottom=264;
    const inside=x>=left&&x<=right&&y>=top&&y<=bottom;
    const cover=x<left&&y>=top&&y<=bottom-3;
    const bind=inside&&x<left+6&&y%7<3;
    const laptop=y<21+laptopTilt*x;
    const under=y>bottom&&y<bottom+7&&x>=left-2&&x<=right+2;
    const ink=inside&&x>left+12&&(x%grid===0||y%grid===0);
    const line=inside&&((y===126&&x>73&&x<162)||(x===73&&y>126&&y<210)||(y===210&&x>73&&x<162)||(x===162&&y>126&&y<210));
    const shade=1-shadow*Math.max(0,Math.min(1,(y-55)/265)),grain=((x*29+y*17+x*y*3)%11-5);
    const color=laptop?[55,45,38]:under?[36,27,19]:cover?[180,131,45]:bind?[60,62,60]:line?[46,47,95]:inside?paper:wood;
    for(let k=0;k<3;k++)data[(y*width+x)*4+k]=color[k]*shade+(inside?grain*.15:grain*1.1)-(ink?8:0);
    data[(y*width+x)*4+3]=255;
  }
  return {data,width,height};
}

test('Notebook on warm wood: chooses the tilted paper top rather than the nearby laptop edge, including in shadows',()=>{
  for(const wood of [[178,154,124],[181,160,135],[195,169,135]])
  for(const shadow of [0,.45]){
    const input=notebookScene({wood,shadow}),r=detectDocument(input);
    assert.ok(r.quad&&r.confidence>=.62);
    const expectedTop=x=>(33+.055*x*203)/319;
    for(const p of r.quad.slice(0,2))assert.ok(Math.abs(p.y-expectedTop(p.x))<.021,JSON.stringify(r.quad));
    assert.ok(Math.abs(r.quad[2].y-264/319)<.025);
    assert.ok(Math.abs(r.quad[3].y-264/319)<.025);
  }
});


// A second, higher-resolution edge pass must correct a coarse crop whose
// bottom line slopes out onto warm wood (also when the page is shadowed).
test('Captured notebook refinement removes the desk strip without cutting off the page',()=>{
  const width=750,height=1000;
  const left=y=>64+.015*y,right=y=>width-48+.01*y,top=x=>85+.035*x,bottom=x=>height-120-.012*x;
  const corner=(vertical,horizontal)=>{let x=0,y=0;for(let i=0;i<8;i++){x=vertical(y);y=horizontal(x)}return {x:x/(width-1),y:y/(height-1)}};
  const expected=[corner(left,top),corner(right,top),corner(right,bottom),corner(left,bottom)];
  const coarse=expected.map((p,i)=>({x:p.x+[-.005,.003,.014,-.006][i],y:p.y+[-.011,-.005,.021,.009][i]}));
  for(const table of [[174,142,112],[225,216,195],[207,207,207]]){
    const data=new Uint8ClampedArray(width*height*4);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const inside=x>=left(y)&&x<=right(y)&&y>=top(x)&&y<=bottom(x);
      const bind=inside&&x<=left(y)+17&&y%25<10;
      const grid=inside&&(x%21===0||y%21===0);
      const ink=inside&&((Math.abs(x-370)<2&&y>250&&y<730)||(Math.abs(y-310)<2&&x>135&&x<610));
      const rgb=bind?[72,70,69]:ink?[90,100,150]:grid?[206,202,192]:inside?[225,220,211]:table;
      const shade=y>height*.95-x*.8?1:.75,k=(y*width+x)*4;
      for(let c=0;c<3;c++)data[k+c]=rgb[c]*shade+(((x*3+y*29)%7)-3)*.4;data[k+3]=255;
    }
    const result=refineCapturedQuad({data,width,height},coarse);
    for(let i=0;i<4;i++){
      const dx=(result[i].x-expected[i].x)*(width-1),dy=(result[i].y-expected[i].y)*(height-1);
      assert.ok(Math.hypot(dx,dy)<4,JSON.stringify({result,table,i,dx,dy}));
      // In particular, the lower two corners must not extend onto the desk.
      if(i>=2)assert.ok(dy<=1,'bottom edge inside actual paper');
    }
  }
});
test('Captured refinement keeps the proposed crop if there is no supported paper boundary',()=>{
  const q=[{x:.08,y:.08},{x:.94,y:.1},{x:.95,y:.92},{x:.08,y:.91}];
  const width=600,height=800,data=new Uint8ClampedArray(width*height*4).fill(210);
  assert.deepEqual(refineCapturedQuad({data,width,height},q),q);
});

// Graph-paper notebook, with a steep diagonal shadow and a narrow soft
// crease ridge. Measure untouched paper separately from faint rules and pen.
function foldedGraphPaper({ridge=true}={}){
  const width=600,height=840,data=new Uint8ClampedArray(width*height*4);
  function info(x,y){
    const distance=(y-(height*.95-x*.94))/Math.SQRT2;
    const shade=.77+.23*Math.max(0,Math.min(1,(distance+2)/4))-(ridge?.12*Math.exp(-(((distance+5)/3)**2)):0);
    const grid=x%19===0||y%19===0,ink=(Math.abs(x-210)<=1&&y>190&&y<650)||(Math.abs(y-310)<=1&&x>80&&x<490);
    const rgb=ink?[82,91,140]:grid?[208,202,192]:[225,219,209];
    return {rgb:rgb.map(c=>c*shade),ink,grid,distance}
  }
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)data.set([...info(x,y).rgb,255],(y*width+x)*4);
  return {data,width,height,info}
}
test('Auto flattens a diagonal fold shadow while retaining paper grid and colored pen',()=>{
  for(const ridge of [false,true]){
    const input=foldedGraphPaper({ridge}),{width:w,height:h}=input,result=filterImage(input,'auto').data;
    const fold=[],bright=[],dark=[],grid=[],pen=[];
    for(let y=40;y<h-40;y++)for(let x=40;x<w-40;x++){
      const {distance:d,ink,grid:rule}=input.info(x,y),k=(y*w+x)*4;
      const v=(result[k]+result[k+1]+result[k+2])/3;
      if(ink){pen.push(v);assert.ok(result[k+2]-result[k]>45,'blue pen retains color');}
      else if(rule)grid.push(v);
      else if(Math.abs(d)<20)fold.push(v);
      else if(d>25)bright.push(v);
      else if(d< -25)dark.push(v);
    }
    const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
    const p50=a=>a.sort((x,y)=>x-y)[a.length>>1];
    assert.ok(mean(fold)>=(ridge?241:248),'paper immediately around fold is visibly lighter');
    assert.ok(p50(fold)>=250,'most paper along fold is nearly white');
    assert.ok(Math.abs(mean(bright)-mean(dark))<2,'equal-looking paper on both sides');
    assert.ok(mean(bright)>250&&mean(dark)>250);
    assert.ok(mean(grid)>190&&mean(grid)<237,'fine grid is still light gray and readable');
    assert.ok(mean(pen)<125,'blue pen retains contrast');
    assert.deepEqual(filterImage(input,'color').data,input.data,'source remains unmodified');
  }
});

// A shallow fold can have uniformly bright coarse tiles while its
// asymmetrically shaded strip remains pronounced. Use varying depth and
// orientation rather than a global step. The printed-band control has
// the same color and shape but two sharp edges, not a gradual light fade.
function shallowFold({angle=.93,printed=false}={}){
  const width=700,height=900,data=new Uint8ClampedArray(width*height*4);
  function info(x,y){
    const d=(y-(height*1.03-x*angle+.012*(x-width*.5)**2/width))/Math.hypot(1,angle);
    const length=36+12*x/width;
    const shade=printed?(d<0&&d>-18?26:0):d<0?26*Math.max(0,1+d/length):26*Math.exp(-d*d/2);
    const grid=x%24===0||y%24===0,ink=(Math.abs(x-265)<=1&&y>190&&y<740)||(Math.abs(y-385)<=1&&x>60&&x<620);
    const rgb=ink?[82,91,140]:grid?[208,202,192]:[225,219,209];
    return {shade,grid,ink,rgb:rgb.map(c=>c*(1-shade/219))}
  }
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)data.set([...info(x,y).rgb,255],(y*width+x)*4);
  return {data,width,height,info}
}
function shallowStats(input,result){
  const {width:w,height:h}=input,fold=[],grid=[],pen=[],bg=[],foldGrid=[];
  for(let y=30;y<h-30;y++)for(let x=30;x<w-30;x++){
    const {shade,grid:rule,ink}=input.info(x,y),k=(y*w+x)*4,v=(result[k]+result[k+1]+result[k+2])/3;
    if(ink){pen.push(v);assert.ok(result[k+2]-result[k]>40,'blue ink preserved')}
    else if(rule){grid.push(v);if(shade>=10)foldGrid.push(v)}
    else if(shade>=10)fold.push(v);
    else bg.push(v)
  }
  const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
  return {fold:mean(fold),grid:mean(grid),pen:mean(pen),bg:mean(bg),foldGrid:mean(foldGrid),lightFraction:fold.filter(v=>v>=240).length/fold.length}
}
test('Auto corrects a locally shaded narrow diagonal crease even when coarse tiles are almost uniform',()=>{
  for(const angle of [.4,.93,1.8]){
    const input=shallowFold({angle}),out=filterImage(input,'auto'),s=shallowStats(input,out.data);
    assert.ok(s.fold>248&&s.lightFraction>.90,JSON.stringify(s));
    assert.ok(s.bg-s.fold<7,JSON.stringify(s));
    assert.ok(s.grid>190&&s.grid<239&&s.fold-s.foldGrid>15,'grid lines remain visible inside corrected fold');
    assert.ok(s.pen<125);
  }
});
test('A diagonal printed gray band with sharp edges on both sides is not mistaken for a crease',()=>{
  const input=shallowFold({printed:true}),s=shallowStats(input,filterImage(input,'auto').data);
  assert.ok(s.fold<225&&s.bg-s.fold>25,JSON.stringify(s));
  assert.ok(s.pen<125&&s.grid<239);
});
