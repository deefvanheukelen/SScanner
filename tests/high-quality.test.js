import test from 'node:test';
import assert from 'node:assert/strict';
import {CAMERA_CONSTRAINTS,stillSettings,chooseCapture,CameraScanner} from '../js/camera.js';
import {SOURCE_SIDE,MASTER_SIDE,detect} from '../js/images.js';
import {fullQuad,warpDocument,FILTER_VERSION,GEOMETRY_VERSION,requiresRewarp} from '../js/vision.js';
import {QUALITY,pdfResolution,needsSourceRebuild,exportPdf} from '../js/pdf.js';

test('Camera prefers a high-resolution rear-camera stream without requiring unsupported dimensions',()=>{
  assert.equal(CAMERA_CONSTRAINTS.video.width.ideal,3840);
  assert.equal(CAMERA_CONSTRAINTS.video.height.ideal,2880);
  assert.equal(CAMERA_CONSTRAINTS.video.width.exact,undefined);
  assert.equal(CAMERA_CONSTRAINTS.video.height.min,undefined);
  assert.equal(CAMERA_CONSTRAINTS.video.facingMode.ideal,'environment');
});
test('Still capture requests native resolution up to the source memory budget',()=>{
  assert.deepEqual(stillSettings({imageWidth:{max:4032},imageHeight:{max:3024}}),{imageWidth:4032,imageHeight:3024});
  assert.deepEqual(stillSettings({imageWidth:{max:8000},imageHeight:{max:6000}}),{imageWidth:SOURCE_SIDE,imageHeight:SOURCE_SIDE*3/4});
  assert.equal(stillSettings({}),undefined);
});
test('A higher-resolution still keeps its original JPEG and is redetected rather than inheriting video coordinates',async()=>{
  const frame={width:1920,height:1080},quad=fullQuad(),image={width:3024,height:4032},jpeg=new Blob(['original'],{type:'image/jpeg'});
  const selected=await chooseCapture(frame,quad,async()=>({image,sourceBlob:jpeg}));
  assert.equal(selected.image,image);assert.equal(selected.sourceBlob,jpeg);assert.equal(selected.quad,null);
  const same=await chooseCapture(frame,quad,async()=>({image:frame,sourceBlob:jpeg}));
  assert.equal(same.sourceBlob,jpeg);assert.equal(same.quad,null);
});
test('Missing, failed or smaller native photo falls back to the already captured frame and its corners',async()=>{
  const frame={width:1920,height:1080},quad=fullQuad();
  for(const read of [null,async()=>{throw new Error('device unsupported')},async()=>({image:{width:640,height:480}})]){
    const r=await chooseCapture(frame,quad,read);
    assert.equal(r.image,frame);assert.equal(r.quad,quad);assert.equal(r.sourceBlob,null);
  }
});
test('High always rebuilds from source instead of embedded preview or 2600px master',()=>{
  const page={format:'a4',filter:'auto',filterVersion:FILTER_VERSION,geometryVersion:GEOMETRY_VERSION};
  assert.ok(QUALITY.high.size>MASTER_SIDE);
  assert.equal(needsSourceRebuild(page,'high','a4'),true);
  assert.equal(needsSourceRebuild(page,'normal','a4'),false);
  assert.equal(needsSourceRebuild(page,'normal','a5'),true);
});
test('High A4 reaches approximately 300 dpi when source permits, normal 150 dpi',()=>{
  const width=2920,height=4000,data=new Uint8ClampedArray(width*height*4);
  const input={width,height,data};
  const normal=warpDocument(input,fullQuad(),QUALITY.normal.size,'a4');
  const high=warpDocument(input,fullQuad(),QUALITY.high.size,'a4');
  assert.equal(normal.height,1750);assert.equal(high.height,3508);
  assert.equal(pdfResolution(normal.width,normal.height,'a4').dpi,150);
  assert.equal(pdfResolution(high.width,high.height,'a4').dpi,300);
  assert.ok(high.width*high.height>normal.width*normal.height*3.9);
});
test('Low-resolution old source is not artificially enlarged in high-quality output',()=>{
  const width=1000,height=1410,data=new Uint8ClampedArray(width*height*4);
  const input={width,height,data};
  const normal=warpDocument(input,fullQuad(),QUALITY.normal.size,'a4');
  const high=warpDocument(input,fullQuad(),QUALITY.high.size,'a4');
  assert.equal(high.width,normal.width);assert.equal(high.height,normal.height);
  assert.ok(pdfResolution(high.width,high.height,'a4').dpi<150);
  assert.equal(pdfResolution(3508,2480,'a4').dpi,300);
  assert.equal(pdfResolution(1000,2000,'original').dpi,171);
});

test('Live detection retains corners without painting them on the camera',()=>{
  const overlay={hidden:false,getContext(){throw Error('Live overlay must not be drawn')}};
  const scanner=new CameraScanner({video:{},overlay});
  scanner.quad=fullQuad();scanner.paint();
  assert.equal(overlay.hidden,true);assert.deepEqual(scanner.quad,fullQuad());
});
test('Older forced-format pages are rebuilt from their original photos, even at normal quality',()=>{
  const page={format:'a4',filter:'color'};
  assert.equal(requiresRewarp(page),true);
  assert.equal(needsSourceRebuild(page,'normal','a4'),true);
  assert.equal(needsSourceRebuild({...page,geometryVersion:GEOMETRY_VERSION},'normal','a4'),false);
  assert.equal(requiresRewarp({...page,format:'original'}),false);
});

test('Recipe-only saved pages generate every PDF quality from the source rather than the thumbnail',async()=>{
  const source=new Blob(['original'],{type:'image/jpeg'}),thumb=new Blob(['thumb'],{type:'image/jpeg'});
  const page={source,image:thumb,thumb,recipeVersion:1,points:fullQuad(),filter:'color',filterVersion:FILTER_VERSION,geometryVersion:GEOMETRY_VERSION,format:'a4',turns:0};
  for(const quality of Object.keys(QUALITY))assert.equal(needsSourceRebuild(page,quality,'a4'),true);
  const original=globalThis.URL.createObjectURL,oldDoc=globalThis.document,oldImage=globalThis.Image,oldImageData=globalThis.ImageData;
  const decoded=[];
  URL.createObjectURL=blob=>{decoded.push(blob);return original(blob)};
  globalThis.Image=class{naturalWidth=2920;naturalHeight=4000;async decode(){}};
  globalThis.ImageData=class{constructor(data,width,height){Object.assign(this,{data,width,height})}};
  globalThis.document={createElement(){return {width:0,height:0,getContext(){return {
    fillRect(){},drawImage(){},putImageData(){},
    getImageData(x,y,w,h){return {data:new Uint8ClampedArray(w*h*4).fill(220),width:w,height:h}}
  }},toBlob(fn,type){fn(new Blob([new Uint8Array([255,216,255,217])],{type}))}}}};
  try{
    for(const [quality,options] of Object.entries(QUALITY)){
      const resolution=[];
      const pdf=await exportPdf([page],quality,'scan',()=>{},r=>resolution.push(r));
      assert.equal(decoded.at(-1),source,'full source decoded');
      assert.equal(Math.max(resolution[0].width,resolution[0].height),options.size);
      assert.match(await pdf.text(),new RegExp('/Height '+options.size+'\\b'));
    }
  }finally{
    URL.createObjectURL=original;
    for(const [key,value] of [['document',oldDoc],['Image',oldImage],['ImageData',oldImageData]])if(value===undefined)delete globalThis[key];else globalThis[key]=value;
  }
});

test('The still image alone gets a high-resolution border refinement while live detection stays at 320px',async()=>{
  const doc=globalThis.document,reads=[];
  globalThis.document={createElement(){return {width:0,height:0,getContext(){return {
    fillRect(){},drawImage(){},getImageData(x,y,w,h){
      reads.push(Math.max(w,h));const data=new Uint8ClampedArray(w*h*4);
      for(let j=0;j<h;j++)for(let i=0;i<w;i++){
        const paper=i>w*.12&&i<w*.9&&j>h*.09&&j<h*.91,k=(j*w+i)*4;
        data[k]=data[k+1]=data[k+2]=paper?235:60;data[k+3]=255;
      }
      return {data,width:w,height:h}
    }
  }}}}};
  try{
    const source={width:3000,height:4000};
    assert.ok((await detect(source)).quad);assert.deepEqual(reads,[320]);
    reads.length=0;
    assert.ok((await detect(source,{precise:true})).quad);assert.deepEqual(reads,[320,1000]);
  }finally{if(doc===undefined)delete globalThis.document;else globalThis.document=doc}
});
