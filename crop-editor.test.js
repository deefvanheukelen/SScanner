import test from 'node:test';
import assert from 'node:assert/strict';
import {cropViewport} from '../js/crop-editor.js';
import {fullQuad} from '../js/vision.js';
const q=[{x:.35,y:.12},{x:.65,y:.14},{x:.67,y:.84},{x:.33,y:.86}];
function shown(r,p){return {x:r.x+p.x*r.w,y:r.y+p.y*r.h}}
test('Focus enlarges a portrait document in a landscape camera image without losing corners',()=>{
  const w=390,h=640,fit=cropViewport(w,h,1920,1080,q,false),focus=cropViewport(w,h,1920,1080,q,true);
  assert.ok(focus.scale>fit.scale*2);
  for(const p of q){const v=shown(focus,p);assert.ok(v.x>=focus.pad-1e-8&&v.x<=w-focus.pad+1e-8);assert.ok(v.y>=focus.pad-1e-8&&v.y<=h-focus.pad+1e-8)}
});
test('Zooming out shows the entire unmodified original image',()=>{
  const r=cropViewport(390,640,1920,1080,q,false);
  assert.ok(r.x>=0&&r.y>=0&&r.x+r.w<=390&&r.y+r.h<=640);
  assert.equal(r.w/r.h,1920/1080);
});
test('Fitting the entire page is safe on a short landscape screen',()=>{
  const r=cropViewport(800,230,1080,1920,fullQuad(),true);
  assert.ok(r.x>=0&&r.y>=0&&r.x+r.w<=800&&r.y+r.h<=230);
});
test('Viewport mapping is reversible and does not change original crop coordinates',()=>{
  const original=JSON.stringify(q),r=cropViewport(390,640,1920,1080,q,true);
  for(const p of q){const v=shown(r,p);assert.ok(Math.abs((v.x-r.x)/r.w-p.x)<1e-10);assert.ok(Math.abs((v.y-r.y)/r.h-p.y)<1e-10)}
  assert.equal(JSON.stringify(q),original);
});
