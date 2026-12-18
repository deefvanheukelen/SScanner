import {detect,drawScaled,decodeSource,SOURCE_SIDE} from './images.js';
// Ask for a higher-resolution 4:3 video fallback, never require it.
// Live edge detection still only receives a 320-pixel image.
export const CAMERA_CONSTRAINTS={audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:3840},height:{ideal:2880},aspectRatio:{ideal:4/3},frameRate:{ideal:24}}};
export function stillSettings(capabilities,maxSide=SOURCE_SIDE){
  const w=Number(capabilities?.imageWidth?.max),h=Number(capabilities?.imageHeight?.max);
  if(!Number.isFinite(w)||!Number.isFinite(h)||w<1||h<1)return undefined;
  const scale=Math.min(1,maxSide/Math.max(w,h));
  return {imageWidth:Math.round(w*scale),imageHeight:Math.round(h*scale)};
}
function captureTimeout(promise,ms){
  let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Foto-opname duurde te lang')),ms)})]).finally(()=>clearTimeout(timer));
}
// A still photograph can have different framing or orientation than video.
// Only reuse live corners if we actually use the video frame.
export async function chooseCapture(frame,quad,readStill){
  if(readStill)try{
    const still=await readStill();
    if(still?.image&&still.image.width*still.image.height>=frame.width*frame.height){
      return {image:still.image,quad:null,sourceBlob:still.sourceBlob||null};
    }
  }catch{}
  return {image:frame,quad,sourceBlob:null};
}
// Owns the media stream and the low-resolution live detection loop.
export class CameraScanner {
  constructor({video,overlay,status,onCapture,onTorch,onCaptureStart}){
    Object.assign(this,{video,overlay,status,onCapture,onTorch,onCaptureStart});this.stream=null;this.active=false;this.auto=false;this.token=0;this.quad=null;this.quadAt=0;this.stableSince=0;this.torch=false;this.capturing=false
  }
  async start(){
    this.stop();const token=++this.token;this.active=true;this.status('Camera wordt geopend…');
    if(!isSecureContext||!navigator.mediaDevices?.getUserMedia)throw new Error('Gebruik een HTTPS-verbinding en open de app in Chrome of Safari.');
    const constraints=CAMERA_CONSTRAINTS;
    let stream;
    try{stream=await navigator.mediaDevices.getUserMedia(constraints)}catch(e){if(e.name==='OverconstrainedError')stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});else throw e}
    if(token!==this.token||!this.active){stream.getTracks().forEach(t=>t.stop());return false}
    this.stream=stream;this.video.srcObject=stream;await this.video.play();
    if(token!==this.token||!this.active)return false;
    const track=stream.getVideoTracks()[0];this.onTorch(Boolean(track?.getCapabilities?.().torch));
    this.status('Zoek de randen van je document…');this.loop(token);return true
  }
  stop(){this.active=false;this.capturing=false;this.token++;clearTimeout(this.timer);this.stream?.getTracks().forEach(t=>t.stop());this.stream=null;this.video.srcObject=null;this.quad=null;this.quadAt=0;this.stableSince=0;this.torch=false;this.onTorch(false);this.paint()}
  setAuto(auto){this.auto=auto;this.stableSince=0}
  async toggleTorch(){const track=this.stream?.getVideoTracks()[0];if(!track)return false;const next=!this.torch;await track.applyConstraints({advanced:[{torch:next}]});this.torch=next;return next}
  async loop(token){
    if(!this.active||token!==this.token||this.capturing)return;
    try{
      if(this.video.readyState>=2&&this.video.videoWidth){
        const result=await detect(this.video);
        if(!this.active||token!==this.token||this.capturing)return;
        const quad=result.quad,now=performance.now();
        if(quad&&result.confidence>=.62){
          const stable=this.quad&&quad.every((p,i)=>Math.hypot(p.x-this.quad[i].x,p.y-this.quad[i].y)<.022);
          const reliable=result.confidence>=.72;
          const sharp=result.sharpness>18;
          if(!stable||!reliable||!sharp||!this.stableSince)this.stableSince=now;
          this.quad=quad;this.quadAt=now;this.paint();
          this.status(this.auto?(!reliable?'Randen onzeker · maak handmatig een foto':sharp?(now-this.stableSince>550?'Blijf stilhouden…':'Houd je smartphone stil'):'Beeld lijkt onscherp'):(reliable?'Randen herkend · neem een foto':'Controleer de randen · neem een foto'));
          if(this.auto&&reliable&&stable&&sharp&&now-this.stableSince>1500){this.capture();return}
        }else{this.quad=null;this.quadAt=0;this.stableSince=0;this.paint();this.status('Zoek een duidelijke achtergrond en alle hoeken')}
      }
    }catch{if(this.active&&token===this.token&&!this.capturing){this.status('Randdetectie niet beschikbaar · maak handmatig een foto');this.quad=null;this.paint()}}
    if(this.active&&token===this.token&&!this.capturing)this.timer=setTimeout(()=>this.loop(token),120)
  }
  paint(){
    const c=this.overlay,r=c.getBoundingClientRect(),dpr=Math.min(globalThis.devicePixelRatio||1,2),w=Math.max(1,Math.round(r.width*dpr)),h=Math.max(1,Math.round(r.height*dpr));
    if(c.width!==w)c.width=w;if(c.height!==h)c.height=h;const ctx=c.getContext('2d');ctx.clearRect(0,0,w,h);
    const vw=this.video.videoWidth,vh=this.video.videoHeight;if(!this.quad||!vw||!vh)return;
    const scale=Math.min(w/vw,h/vh),dw=vw*scale,dh=vh*scale,ox=(w-dw)/2,oy=(h-dh)/2;
    ctx.beginPath();this.quad.forEach((p,i)=>{const x=ox+p.x*dw,y=oy+p.y*dh;i?ctx.lineTo(x,y):ctx.moveTo(x,y)});ctx.closePath();ctx.fillStyle='rgba(40,221,145,.13)';ctx.fill();ctx.strokeStyle='#42e29b';ctx.lineWidth=3*dpr;ctx.stroke();
    this.quad.forEach(p=>{ctx.beginPath();ctx.arc(ox+p.x*dw,oy+p.y*dh,4*dpr,0,Math.PI*2);ctx.fillStyle='#42e29b';ctx.fill()})
  }
  async capture(){
    if(!this.active||this.capturing||!this.video.videoWidth||!this.video.videoHeight)return;
    const token=this.token;this.capturing=true;clearTimeout(this.timer);
    this.onCaptureStart?.();this.status('Foto wordt genomen…');
    try{
      const frame=drawScaled(this.video,SOURCE_SIDE,'high');
      const quad=this.quad&&performance.now()-this.quadAt<850?this.quad.map(p=>({...p})):null;
      const track=this.stream?.getVideoTracks()[0];
      const readStill=typeof globalThis.ImageCapture==='function'&&track?async()=>{
        return captureTimeout((async()=>{
          const camera=new globalThis.ImageCapture(track);
          let settings;
          try{settings=stillSettings(await camera.getPhotoCapabilities())}catch{}
          if(token!==this.token||!this.active)throw new Error('Opname afgebroken');
          let blob;try{blob=await (settings?camera.takePhoto(settings):camera.takePhoto())}catch{
            if(token!==this.token||!this.active)throw new Error('Opname afgebroken');
            blob=await camera.takePhoto();
          }
          if(token!==this.token||!this.active)throw new Error('Opname afgebroken');
          return decodeSource(blob);
        })(),2600);
      }:null;
      const result=await chooseCapture(frame,quad,readStill);
      if(!this.active||token!==this.token)return;
      this.stop();this.onCapture(result.image,result.quad,result.sourceBlob);
    }catch(error){
      if(this.active&&token===this.token){
        this.capturing=false;this.status('Foto niet gelukt. Probeer opnieuw.');this.onCaptureStart?.(false);this.loop(token);
      }
    }
  }
}
export function cameraErrorMessage(error){switch(error?.name){case'NotAllowedError':case'PermissionDeniedError':return'Geen cameratoegang. Sta de camera toe in de browserinstellingen of kies een foto.';case'NotFoundError':return'Geen camera gevonden. Kies een foto of probeer een ander toestel.';case'NotReadableError':return'De camera is mogelijk in gebruik. Sluit andere camera-apps en probeer opnieuw.';default:return error?.message||'De camera kon niet worden geopend.'}}
