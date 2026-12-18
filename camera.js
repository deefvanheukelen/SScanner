import {detect,drawScaled} from './images.js';
// Owns the media stream and the low-resolution live detection loop.
export class CameraScanner {
  constructor({video,overlay,status,onCapture,onTorch}){
    Object.assign(this,{video,overlay,status,onCapture,onTorch});this.stream=null;this.active=false;this.auto=false;this.token=0;this.quad=null;this.quadAt=0;this.stableSince=0;this.torch=false
  }
  async start(){
    this.stop();const token=++this.token;this.active=true;this.status('Camera wordt geopend…');
    if(!isSecureContext||!navigator.mediaDevices?.getUserMedia)throw new Error('Gebruik een HTTPS-verbinding en open de app in Chrome of Safari.');
    const constraints={audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}}};
    let stream;
    try{stream=await navigator.mediaDevices.getUserMedia(constraints)}catch(e){if(e.name==='OverconstrainedError')stream=await navigator.mediaDevices.getUserMedia({video:true,audio:false});else throw e}
    if(token!==this.token||!this.active){stream.getTracks().forEach(t=>t.stop());return false}
    this.stream=stream;this.video.srcObject=stream;await this.video.play();
    if(token!==this.token||!this.active)return false;
    const track=stream.getVideoTracks()[0];this.onTorch(Boolean(track?.getCapabilities?.().torch));
    this.status('Zoek de randen van je document…');this.loop(token);return true
  }
  stop(){this.active=false;this.token++;clearTimeout(this.timer);this.stream?.getTracks().forEach(t=>t.stop());this.stream=null;this.video.srcObject=null;this.quad=null;this.quadAt=0;this.stableSince=0;this.torch=false;this.onTorch(false);this.paint()}
  setAuto(auto){this.auto=auto;this.stableSince=0}
  async toggleTorch(){const track=this.stream?.getVideoTracks()[0];if(!track)return false;const next=!this.torch;await track.applyConstraints({advanced:[{torch:next}]});this.torch=next;return next}
  async loop(token){
    if(!this.active||token!==this.token)return;
    try{
      if(this.video.readyState>=2&&this.video.videoWidth){
        const result=await detect(this.video);
        if(!this.active||token!==this.token)return;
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
    }catch{if(this.active&&token===this.token){this.status('Randdetectie niet beschikbaar · maak handmatig een foto');this.quad=null;this.paint()}}
    if(this.active&&token===this.token)this.timer=setTimeout(()=>this.loop(token),120)
  }
  paint(){
    const c=this.overlay,r=c.getBoundingClientRect(),dpr=Math.min(globalThis.devicePixelRatio||1,2),w=Math.max(1,Math.round(r.width*dpr)),h=Math.max(1,Math.round(r.height*dpr));
    if(c.width!==w)c.width=w;if(c.height!==h)c.height=h;const ctx=c.getContext('2d');ctx.clearRect(0,0,w,h);
    const vw=this.video.videoWidth,vh=this.video.videoHeight;if(!this.quad||!vw||!vh)return;
    const scale=Math.min(w/vw,h/vh),dw=vw*scale,dh=vh*scale,ox=(w-dw)/2,oy=(h-dh)/2;
    ctx.beginPath();this.quad.forEach((p,i)=>{const x=ox+p.x*dw,y=oy+p.y*dh;i?ctx.lineTo(x,y):ctx.moveTo(x,y)});ctx.closePath();ctx.fillStyle='rgba(40,221,145,.13)';ctx.fill();ctx.strokeStyle='#42e29b';ctx.lineWidth=3*dpr;ctx.stroke();
    this.quad.forEach(p=>{ctx.beginPath();ctx.arc(ox+p.x*dw,oy+p.y*dh,4*dpr,0,Math.PI*2);ctx.fillStyle='#42e29b';ctx.fill()})
  }
  capture(){if(!this.active||!this.video.videoWidth)return;const image=drawScaled(this.video,3000),quad=this.quad&&performance.now()-this.quadAt<850?this.quad.map(p=>({...p})):null;this.stop();this.onCapture(image,quad)}
}
export function cameraErrorMessage(error){switch(error?.name){case'NotAllowedError':case'PermissionDeniedError':return'Geen cameratoegang. Sta de camera toe in de browserinstellingen of kies een foto.';case'NotFoundError':return'Geen camera gevonden. Kies een foto of probeer een ander toestel.';case'NotReadableError':return'De camera is mogelijk in gebruik. Sluit andere camera-apps en probeer opnieuw.';default:return error?.message||'De camera kon niet worden geopend.'}}
