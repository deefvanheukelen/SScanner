// Bundle only the local, dependency-free ES modules into the HTML app shell.
// No network or npm packages required. Source remains editable under js/.
import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('./',import.meta.url);
const read=name=>readFile(new URL(name,root),'utf8');
const escapeScript=s=>s.replace(/<\/script/gi,'<\\/script');
const order=['vision','images','backup','storage','ocr','rebuild','pdf-font','pdf','camera','crop-editor','page-order','zip','layout'];
const sources=Object.fromEntries(await Promise.all([...order,'vision-worker','app'].map(async name=>[name,await read('js/'+name+'.js')])));
const binding=name=>'__'+name.replaceAll('-','_');
const importPattern=/^import\s+\{([^}]+)\}\s+from\s+'\.\/([\w-]+)\.js';\s*$/gm;
const exportPattern=/^export\s+(?=(?:async\s+)?(?:function|class|const|let|var)\s+([\w$]+))/gm;
const standaloneVision=sources.vision.replace(exportPattern,'');
const workerCode="'use strict';\n"+standaloneVision+"\n"+sources['vision-worker'].replace(importPattern,'');
const workerString=JSON.stringify(workerCode).replace(/</g,'\\u003c');
function compileModule(name){
  const exports=[];
  let code=sources[name].replace(importPattern,(_,names,dep)=>'const {'+names+'}='+binding(dep)+';');
  code=code.replace(exportPattern,(_,key)=>{exports.push(key);return ''});
  if(name==='images'){
    const original="new Worker(new URL('./vision-worker.js',import.meta.url),{type:'module'})";
    if(!code.includes(original))throw Error('Worker source not found');
    code=code.replace(original,"new Worker(URL.createObjectURL(new Blob([__workerSource],{type:'text/javascript'})))");
  }
  if(/^\s*(import |export )/m.test(code)||code.includes('import.meta'))throw Error('Unresolved module syntax: '+name);
  return 'const '+binding(name)+'=(()=>{\n'+code+'\nreturn {'+exports.join(',')+'};\n})();\n';
}
const app=sources.app.replace(importPattern,(_,names,dep)=>'const {'+names+'}='+binding(dep)+';');
if(/^\s*(import |export )/m.test(app))throw Error('Unresolved app module');
const bootstrap=`(()=>{
  const warning=document.getElementById('startupWarning');
  window.sumpelStartupFailure=()=>{if(document.documentElement.dataset.appReady!=='true'){warning.hidden=false;document.getElementById('appVersion').textContent='App niet gestart';}};
  document.getElementById('startupRetry').onclick=()=>location.reload();
  window.addEventListener('error',window.sumpelStartupFailure);
  window.addEventListener('unhandledrejection',window.sumpelStartupFailure);
  setTimeout(window.sumpelStartupFailure,6000);
})();`;
const bundle="'use strict';\ntry{\nconst __workerSource="+workerString+";\n"+order.map(compileModule).join('\n')+"\n(()=>{\n"+app+"\n})();\n}catch(error){console.error(error);window.sumpelStartupFailure?.()}";
let html=await read('index.html');
const replace=(name,body)=>{
  const re=new RegExp('<!-- SUMPel-'+name+'-START -->[\\s\\S]*?<!-- SUMPel-'+name+'-END -->');
  if(!re.test(html))throw Error('Unable to find '+name+' markers');
  html=html.replace(re,()=>'<'+ '!-- SUMPel-'+name+'-START -->\n'+body+'\n  <!-- SUMPel-'+name+'-END -->');
};
replace('CSS','<style id="sumpel-style">\n'+await read('css/styles.css')+'\n</style>');
replace('APP','<script id="sumpel-bootstrap">\n'+escapeScript(bootstrap)+'\n</script>\n<script id="sumpel-runtime">\n'+escapeScript(bundle)+'\n</script>');
await writeFile(new URL('index.html',root),html);
console.log('Self-contained index.html generated ('+Buffer.byteLength(html)+' bytes)');
