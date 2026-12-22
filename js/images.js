import {detectDocument,refineCapturedQuad,warpDocument,filterImage} from './vision.js';
const funcs={detect:detectDocument,refine:refineCapturedQuad,warp:warpDocument,filter:filterImage};
let worker=null,seq=0;const pending=new Map();
try{
  worker=new Worker(new URL('./vision-worker.js',import.meta.url),{type:'module'});
  worker.onmessage=({data:{id,result,error}})=>{
    const p=pending.get(id);if(!p)return;pending.delete(id);clearTimeout(p.timer);
    error?p.reject(new Error(error)):p.resolve(result);
  };
  worker.onerror=()=>{
    worker?.terminate();worker=null;
    for(const p of pending.values()){clearTimeout(p.timer);p.fallback()}
    pending.clear();
  };
}catch{}
function runPixels(op,source,...extra){
  // Pixel buffers are disposable copies; transfer ownership rather than
  // cloning several megabytes. Only read the canvas again on worker failure.
  const args=()=>[pixels(source),...extra];
  if(!worker)return Promise.resolve().then(()=>funcs[op](...args()));
  return new Promise((resolve,reject)=>{
    const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(new Error('Beeldverwerking duurde te lang. Probeer opnieuw.'))},30000);
    const fallback=()=>Promise.resolve().then(()=>funcs[op](...args())).then(resolve,reject);
    pending.set(id,{resolve,reject,timer,fallback});
    try{
      const payload=args();worker.postMessage({id,op,args:payload},[payload[0].data.buffer]);
    }catch{clearTimeout(timer);pending.delete(id);fallback()}
  });
}
export const SOURCE_SIDE=4400;
export const MASTER_SIDE=2600;
export function canvas(w,h){const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w));c.height=Math.max(1,Math.round(h));return c}
export function drawScaled(source,maxSide=3000,smoothing='medium'){const sw=source.videoWidth||source.naturalWidth||source.width,sh=source.videoHeight||source.naturalHeight||source.height;if(!sw||!sh)throw new Error('Geen geldig beeld.');const scale=Math.min(1,maxSide/Math.max(sw,sh)),c=canvas(sw*scale,sh*scale),ctx=c.getContext('2d',{willReadFrequently:true});ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality=smoothing;ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(source,0,0,c.width,c.height);c.scanContent=source.scanContent||null;return c}
export function canvasBlob(c,quality=.95){return new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(new Error('Beeld kon niet worden opgeslagen.')),'image/jpeg',quality))}
export async function loadImage(blob){const url=URL.createObjectURL(blob),im=new Image();try{im.src=url;await im.decode();return im}catch{throw new Error('Deze afbeelding kan niet worden geopend. Kies een JPEG-, PNG- of ondersteunde fotobestandsindeling.')}finally{URL.revokeObjectURL(url)}}
export async function imageFromBlob(blob,maxSide=SOURCE_SIDE,content=null){const c=drawScaled(await loadImage(blob),maxSide,'high');c.scanContent=content;return c}
// Retain an original JPEG when its decoded dimensions fit our memory limit.
// Otherwise save the orientation-normalized high-resolution raster later.
export async function decodeSource(blob){
  const decoded=await loadImage(blob),image=drawScaled(decoded,SOURCE_SIDE,'high');
  const keep=blob.type==='image/jpeg'&&image.width===decoded.naturalWidth&&image.height===decoded.naturalHeight;
  return {image,sourceBlob:keep?blob:null};
}
function pixels(c){const im=c.getContext('2d',{willReadFrequently:true}).getImageData(0,0,c.width,c.height);return {data:im.data,width:im.width,height:im.height,content:c.scanContent||null}}
function fromPixels(p){const c=canvas(p.width,p.height);c.getContext('2d').putImageData(new ImageData(p.data,p.width,p.height),0,0);c.scanContent=p.content||null;return c}
export async function detect(source,{precise=false}={}){
  const result=await runPixels('detect',drawScaled(source,320,'low'));
  if(precise&&result.quad){
    try{result.quad=await runPixels('refine',drawScaled(source,1000,'high'),result.quad)}catch{}
  }
  return result
}
export async function crop(source,quad,format='original',maxSide=MASTER_SIDE){return fromPixels(await runPixels('warp',source,quad,maxSide,format))}
// Screen preview only. Full-size perspective correction remains available for saving.
export const PREVIEW_SIDE=1800;
export async function cropPreview(source,quad,format='original'){const scaled=Math.max(source.width,source.height)<=2200?source:drawScaled(source,2200);return fromPixels(await runPixels('warp',scaled,quad,PREVIEW_SIDE,format))}
export async function filter(source,mode){if(mode==='color')return source;return fromPixels(await runPixels('filter',source,mode))}
export function rotate(source,turns=1){turns=((turns%4)+4)%4;if(!turns)return source;const c=canvas(turns%2?source.height:source.width,turns%2?source.width:source.height),ctx=c.getContext('2d');ctx.translate(c.width/2,c.height/2);ctx.rotate(turns*Math.PI/2);ctx.drawImage(source,-source.width/2,-source.height/2);return c}
