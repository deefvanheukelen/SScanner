import {detectDocument,warpDocument,filterImage} from './vision.js';
const funcs={detect:detectDocument,warp:warpDocument,filter:filterImage};
let worker=null,seq=0;const pending=new Map();
try{worker=new Worker(new URL('./vision-worker.js',import.meta.url),{type:'module'});worker.onmessage=({data:{id,result,error}})=>{const p=pending.get(id);if(!p)return;pending.delete(id);clearTimeout(p.timer);error?p.reject(new Error(error)):p.resolve(result)};worker.onerror=()=>{worker?.terminate();worker=null;for(const p of pending.values()){clearTimeout(p.timer);try{p.resolve(funcs[p.op](...p.args))}catch(e){p.reject(e)}}pending.clear()}}catch{}
function run(op,...args){if(!worker)return Promise.resolve().then(()=>funcs[op](...args));return new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(new Error('Beeldverwerking duurde te lang. Probeer opnieuw.'))},30000);pending.set(id,{resolve,reject,op,args,timer});try{worker.postMessage({id,op,args})}catch(e){clearTimeout(timer);pending.delete(id);Promise.resolve().then(()=>funcs[op](...args)).then(resolve,reject)}})}
export function canvas(w,h){const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w));c.height=Math.max(1,Math.round(h));return c}
export function drawScaled(source,maxSide=3000){const sw=source.videoWidth||source.naturalWidth||source.width,sh=source.videoHeight||source.naturalHeight||source.height;if(!sw||!sh)throw new Error('Geen geldig beeld.');const scale=Math.min(1,maxSide/Math.max(sw,sh)),c=canvas(sw*scale,sh*scale),ctx=c.getContext('2d',{willReadFrequently:true});ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(source,0,0,c.width,c.height);return c}
export function canvasBlob(c,quality=.95){return new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(new Error('Beeld kon niet worden opgeslagen.')),'image/jpeg',quality))}
export async function loadImage(blob){const url=URL.createObjectURL(blob),im=new Image();try{im.src=url;await im.decode();return im}catch{throw new Error('Deze afbeelding kan niet worden geopend. Kies een JPEG-, PNG- of ondersteunde fotobestandsindeling.')}finally{URL.revokeObjectURL(url)}}
export async function imageFromBlob(blob,maxSide=3000){return drawScaled(await loadImage(blob),maxSide)}
function pixels(c){return c.getContext('2d',{willReadFrequently:true}).getImageData(0,0,c.width,c.height)}
function fromPixels(p){const c=canvas(p.width,p.height);c.getContext('2d').putImageData(new ImageData(p.data,p.width,p.height),0,0);return c}
export async function detect(source){return run('detect',pixels(drawScaled(source,320)))}
export async function crop(source,quad){return fromPixels(await run('warp',pixels(source),quad,2600))}
export async function filter(source,mode){if(mode==='color')return drawScaled(source,3000);return fromPixels(await run('filter',pixels(source),mode))}
export function rotate(source,turns=1){turns=((turns%4)+4)%4;if(!turns)return source;const c=canvas(turns%2?source.height:source.width,turns%2?source.width:source.height),ctx=c.getContext('2d');ctx.translate(c.width/2,c.height/2);ctx.rotate(turns*Math.PI/2);ctx.drawImage(source,-source.width/2,-source.height/2);return c}
