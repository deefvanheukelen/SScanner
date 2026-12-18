import {detectDocument,warpDocument,filterImage} from './vision.js';
const funcs={detect:detectDocument,warp:warpDocument,filter:filterImage};
self.onmessage=({data:{id,op,args}})=>{try{const result=funcs[op](...args);self.postMessage({id,result},result.data?[result.data.buffer]:[])}catch(error){self.postMessage({id,error:error.message})}};
