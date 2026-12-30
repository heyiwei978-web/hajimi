import test from 'node:test';
import assert from 'node:assert/strict';
import {validateSpineView,validateSpinePair,validateShift,validatePieces,checkSpinalSections} from '../scripts/anatomy/atlas_spine_pack.mjs';
import {validateMeasurement} from '../scripts/anatomy/atlas_inspect_pack.mjs';

const review='pending', mode='primary';
const model={id:'A',mode,layer:'nerve',repair:{resultSHA256:'1'.repeat(64)},geometry:{
  cleaned:{euler:-6,coincidentVertices:1,vertices:380}
}};
const other={mode,layer:'bone'};
const models=new Map([['A',model],['B',other],['C',{...other,mode:'comparison'}]]);
const rule={subject:'A',targets:['B'],heightsMm:[1.,4.,10.,15.],travelMm:[0.,.8,1.,0.],
  view:'cleaned',note:'display only',review,baseline:'1'.repeat(64),resultSHA256:'2'.repeat(64)};
const raw={points:[[0,0,0]],distance:0,hits:3,overlapMm3:null,overlapParts:null,embedded:null,maxDepthMm:null};
const fixed={...raw,overlapMm3:7.5,overlapParts:1,embedded:4,maxDepthMm:.25};
const moved={...fixed,overlapMm3:0,overlapParts:0,embedded:0,maxDepthMm:0,distance:.12,
  hits:0,points:[[0,0,0],[0,.12,0]]};
const measurements={original:raw,principal:raw,cleaned:fixed,adjusted:moved};
const pair={a:'A',b:'B',measurements,review,target:true,alternative:false};
const check=(value=pair)=>validateSpinePair(value,models,rule,validateMeasurement);

test('spinal scenes retain the primary representation and cannot combine two sacra',()=>{
  const scene={parts:['A','B'],id:'spine-test',zh:'test',note:'pending review',orientation:'back',bone:33,review};
  validateSpineView(scene,models);
  for (const parts of [['A','C'],['A','B','C'],['A','B','B'],['B'],['A','X']]) {
    assert.throws(()=>validateSpineView({...scene,parts},models));
  }
});

test('all neural comparison modes refer to actual measurements',()=>{
  check();
  for (const patch of [{original:fixed},{cleaned:moved},{adjusted:fixed},{adjusted:{...moved,distance:.02}},
    {adjusted:{...moved,overlapMm3:.3}},{principal:null},{principal:{...raw,points:[]}}]) {
    assert.throws(()=>check({...pair,measurements:{...measurements,...patch}}));
  }
  assert.throws(()=>check({...pair,alternative:true}));
  assert.throws(()=>check({...pair,target:false}));
});

test('preserve alternative control contacts and nearby distances',()=>{
  const alt={...pair,b:'C',target:false,alternative:true};
  check({...alt,measurements:{...measurements,adjusted:fixed}});
  assert.throws(()=>check(alt));
  const near={...moved,overlapMm3:null,overlapParts:null,embedded:null,maxDepthMm:null};
  const prior={original:near,principal:near,cleaned:moved,adjusted:moved};
  check({...alt,measurements:prior});
  assert.throws(()=>check({...alt,measurements:{...prior,adjusted:{...moved,distance:.13,points:[[0,0,0],[0,.13,0]]}}}));
});

test('check travel limits, self-intersections and section validation before packing',()=>{
  const geometry={...model.geometry.cleaned,closed:true,components:1,selfIntersections:0,faces:800,
    minFaceMm2:1e-5,vertices:410};
  const proof={maximumMm:1,exportedMaximumMm:1.000001,storageErrorMm:.000001,moved:271,oldVerticesMoved:258,
    lockedTips:3,newVertices:30,normalCosine:.98,volumeRatio:1,areaRatio:1.01,areaRatioRange:[1,1.000001],
    contours:60,sections:55,stretch:[.90,1.09],geometry};
  const pack={view:'adjusted',faces:800,layer:'nerve',node:'A',review};
  validateShift(rule,proof,model,pack);
  for (const patch of [{travelMm:[0.,1.,1.,0.]},{baseline:'3'.repeat(64)},{targets:[]},
    {heightsMm:[1.,1.,3.,5.]},{review:'approved'}]) {
    assert.throws(()=>validateShift({...rule,...patch},proof,model,pack));
  }
  for (const patch of [{newVertices:0},{areaRatioRange:[.99,1.]},{lockedTips:0},{stretch:[.9,1.25]},
    {geometry:{...geometry,selfIntersections:1}},{geometry:{...geometry,coincidentVertices:0}},{sections:100}]) {
    assert.throws(()=>validateShift(rule,{...proof,...patch},model,pack));
  }
});

test('spinal pieces must match the original components in order, including lighting-only sheets',()=>{
  const rows = [2,3].map(component=>({component,owner:'A',review,vertices:component===2?3:7,
    faces:component===2?2:10,areaMm2:.1,selfIntersections:0,maximum:.008,bounds:[[0,0,0],[1,0,1]]}));
  const objects=rows.map(r=>({id:'A-small-'+r.component,...r}));
  const pieces={id:'A',layer:'nerve',review,objects,sheets:['A-small-2']};
  const verify=(patch={},original=rows)=>validatePieces({...pieces,...patch},original,'A');
  verify();
  for (const patch of [{sheets:[]},{sheets:['A-small-3']},{id:'X'},{review:'approved'},
    {objects:objects.slice(1)},{objects:[...objects].reverse()},{objects:[objects[0],objects[0]]}]) {
    assert.throws(()=>verify(patch));
  }
  for (const row of [{review:'approved'},{selfIntersections:-1},{areaMm2:0},{owner:'Z'},
    {maximum:-.01},{bounds:[[2,0,0],[1,0,0]]},{vertices:2},{component:1}]) {
    const source=[{...rows[0],...row},rows[1]];
    assert.throws(()=>verify({objects:[{...objects[0],...row},objects[1]]},source));
  }
});

test('matched neural slice windows must correspond to the adjusted pair and fixed study',()=>{
  const index='d'.repeat(64);
  const audit={rule,comparisons:[pair]};
  const rect=(a,b)=>[[[a,-1],[b,-1],[b,1],[a,1]]];
  const p={bone:'B',span:12,gap:.12,origin:[0,.06,0],
    axes:[[0,1,0],[-1,0,0],[0,0,1]],overlapMm2:1.88,errorMm:[0,0],
    paths:{before:rect(-1,1),after:rect(-1,-.06),bone:rect(.06,2),overlap:rect(.06,1)}};
  const data={subject:'A',review,items:{B:p},index};
  const verify=(patch={},input=audit)=>checkSpinalSections({...data,...patch},input,index);
  assert.deepEqual(verify(),data.items);
  for (const patch of [{review:'approved'},{index:'x'},{subject:'B'},{items:{}},{items:{B:p,C:p}}]) {
    assert.throws(()=>verify(patch));
  }
  for (const patch of [{bone:'C'},{origin:[0,0,0]},{gap:.17},{span:18},{overlapMm2:2}]) {
    assert.throws(()=>verify({items:{B:{...p,...patch}}}));
  }
  assert.throws(()=>verify({}, {rule,comparisons:[{...pair,alternative:true}]}));
});
