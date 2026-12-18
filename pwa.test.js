import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
const read=name=>readFile(new URL(name,root),'utf8');
test('PWA manifest is fullscreen, scoped to the GitHub project and caches the application shell',async()=>{
  const manifest=JSON.parse(await read('manifest.webmanifest'));
  const html=await read('index.html'),sw=await read('sw.js'),app=await read('js/app.js');
  const pkg=JSON.parse(await read('package.json'));
  assert.equal(manifest.display,'fullscreen');
  assert.ok(manifest.display_override.includes('standalone'));
  assert.equal(manifest.id,'./');assert.equal(manifest.start_url,'./index.html');assert.equal(manifest.scope,'./');
  for(const size of [192,512]){
    const icon=manifest.icons.find(icon=>icon.sizes===size+'x'+size);
    assert.ok(icon);
    const png=await readFile(new URL(icon.src,root));
    assert.equal(png.readUInt32BE(16),size);assert.equal(png.readUInt32BE(20),size);
    assert.ok(sw.includes(icon.src));
  }
  assert.ok(sw.includes('sumpel-scan-v'+pkg.version));
  assert.ok(html.includes('href="manifest.webmanifest?v='+pkg.version+'"'));
  assert.ok(html.includes('id="sumpel-runtime"'));
  assert.ok(!/<script[^>]+src=/.test(html));
  assert.ok(app.includes("APP_VERSION='"+pkg.version+"'"));
  assert.ok(html.includes('id="appVersion"'));
  assert.ok(!sw.includes('./js/v015/'));
  assert.ok(!sw.includes('./js/app.js'));
  assert.match(html,/<img id="filterPreview"/);
  for(const id of ['installHome','installButton','installDialog','cropStage','filterStage','filterPreview'])assert.ok(html.includes('id="'+id+'"'));
  for(const id of ['cropZoom','cropPlus','cropMinus'])assert.ok(!html.includes('id="'+id+'"'));
  assert.ok(html.includes('minmax(0,1fr) auto auto auto'));
  assert.ok(app.includes('viewer.replaceImage(result)'));
  assert.ok(app.includes('beforeinstallprompt'));assert.ok(app.includes('appinstalled'));
  const ids=[...html.replace(/<script[\s\S]*?<\/script>/g,'').matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size,ids.length);
  for(const [,id] of app.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(id),'missing DOM id: '+id);
});
