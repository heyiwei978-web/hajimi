import test from 'node:test';
import assert from 'node:assert/strict';
import {validateBonePairs,validateSection,validateClearance,validateBalance,validateProfile,validateSourceNode,validateRouteGuard} from '../scripts/anatomy/atlas_bone_pack.mjs';
import {validateMeasurement} from '../scripts/anatomy/atlas_inspect_pack.mjs';

const review='pending';
const contour = {beforeMm2:2,transportedMm2:1.8,ratio:.9,points:5,level:4,centre:[0,0,0]};
const slice = {axis:[0,1,0],minimum:contour,maximum:contour,count:3};
test('check both mapped area ratios, axes and sample counts',()=>{
  validateSection(slice);
  for (const patch of [{axis:[0,0,0]},{count:0},{minimum:{...contour,ratio:.89}},
    {maximum:{...contour,points:1}},{minimum:{...contour,ratio:.79,transportedMm2:1.58}}]) {
    assert.throws(()=>validateSection({...slice,...patch}));
  }
});
test('guide motion has a positive bound for every component',()=>{
  const fixed={mode:'protected',delta:0,baseline:.23,distance:.23};
  const one={before:.23,after:.23,lowerBound:.03,faces:111};
  const two={before:.52,after:.32,lowerBound:.32,faces:99};
  const check=(piece,step=.2,control=fixed)=>validateClearance({sourceIntersections:5,parts:[one,piece]},step,control);
  check(two);
  assert.throws(()=>check({...two,lowerBound:.43}));
  assert.throws(()=>check({...two,after:.12}));
  assert.throws(()=>check(two,.25));
  assert.throws(()=>check(two,.2,{...fixed,mode:'near'}));
});
test('stored volume reconciles with the constrained solution and the original volume',()=>{
  const m={rule:{recover:.8},proof:{balance:{initialChangeMm3:-1,solvedChangeMm3:-.2},volumeRatio:.998},
    volumeMm3:[100,100,99.8]};
  validateBalance(m);
  for (const patch of [{rule:{recover:1}},{rule:{}},{volumeMm3:[100,100,99.6]},{volumeMm3:[100,200,99.8]},
    {proof:{volumeRatio:.998}},{rule:{recover:.8,guard_band:true}}]) {
    assert.throws(()=>validateBalance({...m,...patch}));
  }
});

const a='V',b='B',layer='vessel';
const coords=[[0,0,0],[.02,0,0]],first=[[0,.1,0]];
const models=new Map([[a,{layer,zh:'甲'}],[b,{layer:'bone'}]]);
const fixed={a,b,review,fixed:true,hits:0,beforeHits:7,points:coords,beforePoints:first,layer,distance:.02,
  seed:3,blocked:0,inside:1,insideFixed:0,baseline:7,step:.1,closed:[true,true],overlapMm3:.001,
  maxDepth:.08,freeDepth:.08,lockedDepth:0};
const control={...fixed,mode:'separated',baseline:0,delta:.02,overlapMm3:[.001,0]};
const m={id:a,node:'TRY-V',zh:'甲',layer,rule:{subject:a,bone:b,hits:7,review,step:.1,
  url:'https://pubmed.ncbi.nlm.nih.gov/2237308/'},routeShiftMm:.1,movedVertices:8,initialOverlapMm3:.001,
  before:{hits:7,points:first},after:{hits:0,distance:.02,points:coords},euler:[2,2],triangles:[56,56],
  selfIntersections:[0,0],volumeMm3:[10,10,9.9],
  proof:{guards:6,tipVertices:3,principalStretch:[.93,1.01],minimumCosine:.96,volumeRatio:.99,protectedSites:[]}};
const report={checked:1,prior:1,current:0,results:[fixed],controls:[control],sections:{V:{whole:slice,patch:slice}}};
test('every claimed separation must be traceable to an exported model and control pair',()=>{
  const check=(r={},p={})=>validateBonePairs({...report,...r},{variants:[{...m,...p}]},models,validateMeasurement);
  check();
  for (const patch of [{results:[]},{prior:2},{current:1},{checked:2},{controls:[]},{controls:[control,control]},
    {controls:[{...control,overlapMm3:[.001,.00001]}]},{results:[{...fixed,insideFixed:1}]},
    {sections:{}},{results:[{...fixed,shifted:true}]},{results:[{...fixed,closed:[false,true]}]}]) {
    assert.throws(()=>check(patch));
  }
  for (const p of [{triangles:[55,56]},{routeShiftMm:1.51},{proof:{...m.proof,protectedSites:['C']}},
    {rule:{...m.rule,bone:'Z'}},{rule:{...m.rule,review:'approved'}},{selfIntersections:[0,1]}]) {
    assert.throws(()=>check({},p));
  }
});
test('a remaining contact cannot change count or acquire a volume from a defective surface',()=>{
  const r={...fixed,fixed:false,hits:7,points:first,closed:[false,true],overlapMm3:null,distance:0};
  const run=patch=>validateBonePairs({...report,current:1,results:[{...r,...patch}],controls:[],sections:{}},
    {variants:[]},models,validateMeasurement);
  run({});
  for (const p of [{hits:6},{overlapMm3:0},{layer:'bone'},{maxDepth:.1}]) assert.throws(()=>run(p));
});

test('slice origins, contour area and gap witnesses are tied to the adjusted surface',()=>{
  const box=(a,b)=>[[[a,-1],[b,-1],[b,1],[a,1]]];
  const paths={before:box(-2,.21),bone:box(.01,2),overlap:box(.01,.21),after:box(-2,-.01)};
  const p={bone:b,origin:[.01,0,0],axes:[[1,0,0],[0,1,0],[0,0,1]],span:12,gap:.02,errorMm:[0,0],
    overlapMm2:.4,paths};
  validateProfile(p,m);
  for (const patch of [{origin:[-.01,0,0]},{bone:'other'},{axes:[[1,0,0],[0,1,0],[0,0,-1]]},
    {span:8},{gap:.03},{errorMm:[0,.21]},{paths:{...paths,overlap:box(.2,.8)}},
    {paths:{...paths,after:box(-2,-.011)}},{paths:{...paths,bone:box(.01,9)}}]) {
    assert.throws(()=>validateProfile({...p,...patch},m));
  }
});

test('only the selected non-isolated original component may be exchanged',()=>{
  const k='V-FJ2037-1';
  const part={id:k,element:'FJ2037',isolated:false,volume:true,selfIntersections:0,faces:48};
  const orig={id:'V',asset:'v.glb.gz',stage:'branches',objects:[part]};
  const variant={id:'V',sourceNode:k,originalAsset:orig.asset,components:1,triangles:[48,48],rule:{sourceNode:k},
    proof:{component:{volumeRatio:.99,minimumCosine:.97,principalStretch:[.94,1.07]}}};
  validateSourceNode(orig,variant,true);
  assert.throws(()=>validateSourceNode(orig,variant,false));
  for (const change of [{held:true},{asset:'other'},{objects:[{...part,isolated:true}]},
    {objects:[{...part,faces:47}]},{objects:[{...part,selfIntersections:1}]}]) {
    assert.throws(()=>validateSourceNode({...orig,...change},variant,true));
  }
  for (const change of [{components:2},{rule:{sourceNode:'V-FJ2037-2'}},
    {proof:{component:{...variant.proof.component,volumeRatio:.94}}}]) {
    assert.throws(()=>validateSourceNode(orig,{...variant,...change},true));
  }
});

test('branch distances follow the selected side and preserve point order',()=>{
  const g={owner:'W',side:'right',weight:.51,distance:3};
  const result={owner:'W',side:'right',distance:3,priorPoints:[[0,0,0],[3,0,0]],points:[[0,2,0],[3,2,0]]};
  const m={id:'V',sourceNode:'V1',rule:{routeGuard:g},proof:{component:{routeGuard:result}}};
  const row={a:'W',b:'V',side:'right',review:'pending',pieces:[
    {id:'V1',owner:'b',hits:0,distance:3,points:[[3,0,0],[0,0,0]]}]};
  const active=new Set(['V']);
  validateRouteGuard(m,[row],active);
  assert.throws(()=>validateRouteGuard(m,[row],new Set(['W','V'])));
  for (const invalid of [[],[row,row],[{...row,side:'left'}],[{...row,pieces:[]}],
    [{...row,pieces:[{...row.pieces[0],points:result.priorPoints}]}]]) {
    assert.throws(()=>validateRouteGuard(m,invalid,active));
  }
  for (const diff of [{owner:'other'},{distance:4},{side:'left'},{points:[[0,2,0],[3.2,2,0]]}]) {
    assert.throws(()=>validateRouteGuard({...m,proof:{component:{routeGuard:{...result,...diff}}}},[row],active));
  }
  assert.throws(()=>validateRouteGuard({...m,proof:{}},[row],active));
  assert.throws(()=>validateRouteGuard({...m,rule:{}},[row],active));
});
