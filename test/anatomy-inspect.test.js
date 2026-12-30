import test from 'node:test';
import assert from 'node:assert/strict';
import {validateGapLines, validateVessels, validateContext, validateSides, validateIntervals, validateMeasurement, validateNeighbours, validateResults, validateScenes} from '../scripts/anatomy/atlas_inspect_pack.mjs';

const point = [10,12,17];
const distance = {a:'x',b:'y',review:'pending',hits:0,distance:5,points:[point,[13,16,17]]};
const contact = {...distance,hits:32,distance:0,points:[point]};

test('measurement overlays distinguish an intersection from a three-dimensional distance',()=>{
  validateMeasurement(distance);
  validateMeasurement(contact);
  validateMeasurement({...distance,baseline:0,beforePoints:contact.points});
  validateMeasurement({...contact,baseline:5,beforePoints:distance.points});
  validateMeasurement({...distance,distance:5.000002});
  for (const bad of [
    {points:[[0,0,0],[3,4,NaN]]}, {hits:2}, {hits:-1}, {distance:5.01},
    {distance:-5}, {points:[]}, {points:[point]}, {points:[[1],[2]]},
    {review:'approved'}, {b:'x'}, {beforePoint:[0,0]}, {beforePoints:distance.points,baseline:7}
  ]) assert.throws(()=>validateMeasurement({...distance,...bad}));
  assert.throws(()=>validateMeasurement({...contact,hits:0}));
});

test('candidate cards agree with the actual changes and table of separated pairs',()=>{
  const trial = {review:'pending',models:[{id:'x'}],actions:[{changed:['x']}]};
  const repair = {...distance,subject:'x',beforePoint:point,baseline:32};
  const report = {pairs:[{...distance,baseline:32}],repairs:[repair]};
  const anchors = {nearby:[],targets:[{...distance,baseline:5}]};
  validateResults(trial,report,anchors);
  for (const change of [{review:'approved'},{actions:[]},{models:[{id:'y'}]},{models:[{id:'x'},{id:'x'}]}]) {
    assert.throws(()=>validateResults({...trial,...change},report,anchors),/action mismatch/);
  }
  for (const change of [{subject:'y'},{baseline:31},{distance:1},{a:'y'},{beforePoint:null}]) {
    assert.throws(()=>validateResults(trial,{...report,repairs:[{...repair,...change}]},anchors),/evidence mismatch/);
  }
  assert.throws(()=>validateResults(trial,report,{...anchors,nearby:[{...distance,baseline:3}]}),/previous/);
});

test('reference scenes isolate alternate surfaces and uncertain sides',()=>{
  const ref = {models:[
    {id:'p',mode:'primary',layer:'artery'}, {id:'b',mode:'primary',layer:'bone'},
    {id:'c',mode:'comparison',layer:'artery'}, {id:'u',mode:'uncertain',layer:'nerve'}
  ],network:{groups:{primary:['p','b'],comparison:['c']}}};
  const scene = {id:'one',zh:'第一组',note:'参考',parts:['p','b'],other:['c','b']};
  validateScenes(ref,[scene]);
  for (const change of [{other:['c','p']},{parts:['p','c']},{parts:['u','b']},{parts:['p','p']},
    {parts:[]},{parts:['q']},{id:'../bad'},{note:''},{other:undefined}]) {
    assert.throws(()=>validateScenes(ref,[{...scene,...change}]));
  }
  assert.throws(()=>validateScenes(ref,[scene,scene]),/Invalid scene ID/);
});

test('disconnected, isolated and alternate pieces cannot enter the neighbour overlay',()=>{
  const ref = {models:['x','y','z'].map(id=>({id,layer:'vein',objects:[{id:id+'1',isolated:false}]})),
    edges:[distance],network:{groups:{primary:['x','y','z']},neighbours:[{...distance,cohort:'primary',
      first:'x1',last:'y1',candidates:['z'],shared:[{id:'z',node:'z1',contacts:[
        {node:'x1',hits:3,point}, {node:'y1',hits:7,point:[0,2,1]}]}]}]}};
  validateNeighbours(ref);
  for (const modify of [
    d=>d.network.neighbours.pop(),
    d=>d.network.neighbours[0].shared[0].contacts[1].node='x1',
    d=>d.network.neighbours[0].shared[0].contacts[1].hits=0,
    d=>d.models[2].objects[0].isolated=true,
    d=>d.models[2].layer='artery',
    d=>d.network.groups.primary.pop(),
    d=>d.network.neighbours[0].distance=99
  ]) {
    const edited = structuredClone(ref);
    modify(edited);
    assert.throws(()=>validateNeighbours(edited));
  }
});

test('intra-file measurements preserve the parent, components, layer and neighbouring endpoint',()=>{
  const model = (id, ids) => ({id,layer:'nerve',mode:'primary',en:'Nerve',
    objects:ids.map(k=>({id:k,isolated:k==='hidden'}))});
  const models = [model('u',['x','y','hidden']),model('v',['z'])];
  const link = {endpoint:'x',node:'z',owner:'v',point,hits:6};
  const row = {...distance,parent:'u',collection:false,adjacent:[link],note:'Review'};
  const pairs = [{a:'u',b:'v',cohort:'primary',hits:6,category:'管-管'}];
  const check = (intervals, list=pairs) => validateIntervals({models,network:{pairs:list,intervals}});
  check([row]);
  assert.throws(()=>check([]));
  assert.throws(()=>check([row],[]));
  for (const x of [{parent:'v'}, {a:'hidden'}, {b:'z'}, {collection:true},
    {adjacent:[link,link]}, {adjacent:[{...link,endpoint:'z'}]}, {adjacent:[{...link,hits:0}]}]) {
    assert.throws(()=>check([{...row,...x}]));
  }
  models[0].en = 'Set of vessels';
  assert.throws(()=>check([row]));
  check([{...row,collection:true,adjacent:[]}]);
});

test('opposite pieces require isolation and a distinct side record',()=>{
  const base = (id,x,y,isolated) => ({id,bounds:[[x,1,0],[y,1,0]],isolated});
  const models = [{id:'m',en:'Left nerve',note:'Review',mode:'primary',layer:'nerve',
    objects:[base('x',-3,-1,true),base('y',4,5,false)]}];
  const x = {parent:'m',node:'x',projection:'opposite',isolated:true,minX:-3,maxX:-1,
    review:'pending',sameFile:[distance],otherFiles:[]};
  const y = {...x,node:'y',projection:'consistent',isolated:false,minX:4,maxX:5,sameFile:[]};
  const check = (sides) => validateSides({models,network:{sides}});
  check([x,y]);
  for (const patch of [{isolated:false},{sameFile:[]},{projection:'crossing'},{minX:0},{review:'done'}]) {
    assert.throws(()=>check([{...x,...patch},y]));
  }
  models[0].objects[0].isolated = false;
  assert.throws(()=>check([{...x,isolated:false},y]));
});

test('remote measurements cannot be removed or reassigned to the closer muscle head',()=>{
  const next = {a:'h',b:'y',review:'pending',hits:0,distance:1,points:[[12,16,17],[13,16,17]]};
  const layers = new Map(['x','h','y'].map(id=>[id,{side:'left',layer:id==='y'?'bone':'muscle'}]));
  const heads = {...next,a:'x',b:'h'};
  const compare = {subject:'x',companion:'h',bone:'y',note:'Pending',group:'Two',url:'https://example.org/',
    review:'pending',measures:[distance,heads,next]};
  const r = [{faces:400,index:1,closed:true}];
  const support = {...distance,raw:distance,rawSupport:[r,r],trialSupport:[r,r]};
  const ctx = {review:'pending',provenance:[support],comparisons:[compare],islands:{limit:32,tested:2,rows:[]}};
  const check = (patch={},keys=[])=>validateContext({...ctx,...patch},
    {targets:[{...distance,source:5},next]},layers,new Set(keys));
  check();
  assert.throws(()=>check({provenance:[]}));
  assert.throws(()=>check({provenance:[{...support,rawSupport:[[{faces:1,index:1}],r]}]}));
  assert.throws(()=>check({comparisons:[{...compare,measures:[next,heads,distance]}]}));
  assert.throws(()=>check({},['h']));
  assert.throws(()=>check({islands:{limit:32,tested:1,rows:[]}}));
  layers.get('h').side = 'right';
  assert.throws(()=>check());
});

test('vessel controls retain both versions, near gaps and original site offsets', () => {
  const artery = {layer:'vessel',vein:false};
  const indexed = new Map([['x',artery],['z',artery],['y',{layer:'vessel',vein:true}],['w',{layer:'bone'}]]);
  const trial = {models:[{id:'x',layer:'vessel'}]};
  const repairs = [{...distance,subject:'x',baseline:32}];
  const rules = [{subject:'x',protect:'z'}];
  const fix = {...distance,mode:'separated',layer:'vein',same:false,
    beforePoints:[point],beforeHits:32,baseline:0,delta:5};
  const guard = {...distance,mode:'protected',layer:'artery',same:true,b:'z',
    distance:1,points:[point,[11,12,17]],baseline:1,beforePoints:[point,[11,12,17]],
    beforeHits:0,delta:0,oldSitesMm:[.15,0],enclosure:'screened'};
  const stay = {...contact,b:'w',layer:'bone',same:false,mode:'contact',
    beforeHits:24,beforePoints:[point],baseline:0,delta:0};
  const check = rows=>validateVessels(rows,indexed,trial,{repairs},rules);
  check([fix,guard,stay]);
  for (const edit of [{same:false},{layer:'vein'},{beforePoints:null},{delta:1},
    {oldSitesMm:[0,-1]},{mode:'near'},{enclosure:undefined},{mode:'contact'}]) {
    assert.throws(()=>check([fix,{...guard,...edit}]));
  }
  assert.throws(()=>check([fix,stay]));
  assert.throws(()=>check([guard]));
  assert.throws(()=>check([fix,guard,guard]));
  assert.throws(()=>check([{...fix,beforeHits:4},guard]));
  assert.throws(()=>check([fix,guard,{...stay,hits:0}]));
});

test('partial contact must match both the global residue and the measured local patch',()=>{
  const indexed = new Map([['x',{layer:'vessel',vein:true}],['y',{layer:'muscle'}]]);
  const action = {kind:'Partial',subject:'x',overlapComponents:[3,2],overlapMm3:[7,3],point};
  const trial = {models:[{id:'x',layer:'vessel'}],actions:[action]};
  const rule = {kind:'partial',subject:'x',neighbor:'y',expected:42,selected:10,window:[[0,0,0],[20,20,20]]};
  const report = {repairs:[],pairs:[{a:'y',b:'x',baseline:42,hits:32}]};
  const row = {...contact,mode:'reduced',layer:'muscle',same:false,beforeHits:42,baseline:0,delta:0,
    beforePoints:[point],overlapComponents:[3,2],overlapMm3:[7,3],window:rule.window,
    local:{hits:0,distance:5,points:distance.points}};
  const check = rows=>validateVessels(rows,indexed,trial,report,[rule]);
  check([row]);
  for (const edit of [{hits:0},{local:contact},{overlapMm3:[7,8]},{overlapComponents:[3,1]},
    {beforeHits:20},{mode:'contact'},{local:{...row.local,points:[[20,19,18],[23,23,18]]}}]) {
    assert.throws(()=>check([{...row,...edit}]));
  }
  assert.throws(()=>check([]));
});

test('long-distance lines match the original archive, recorded surfaces and interior intervals',()=>{
  const indexed = new Map(['x','y','bone','skin','BP3-other'].map(k=>[k,{layer:k,elements:[k]}]));
  const anchors = {targets:[{...distance,source:5,baseline:5}]};
  const context = {provenance:[{a:'x',b:'y',raw:distance}]};
  const variant = {indexed,target:'4.0',anchors,trial:{manifest:'m'},context,source:'a',candidates:'b'};
  const item = {review:'pending',id:'bone',cuts:[1,2,3],intervals:[[1,2],[3,5]],solid:true,coplanarCandidates:0};
  const m = {hits:0,distance:5,points:distance.points,others:[item]};
  const inputs = Object.fromEntries(['x','y'].map(k=>[k,[{element:k,sha256:'a'.repeat(64),triangles:3,degenerate:0,duplicate:1}]]));
  const entry = {a:'x',b:'y',review:'pending',obj:m,raw:m,display:m,trial:m};
  const data = {edition:'4.0',archive:'ac7d9ab0b3d75b4c75445f0f39e3782f309bbb321d2191f449773107ae504793',
    manifest:'m',review:'pending',inputs,anchors:'a',candidates:'b',excludedLayers:['skin'],rows:[entry]};
  const check = v=>validateGapLines(v,variant);
  check(data);
  for (const diff of [{archive:'x'},{manifest:'v'},{inputs:{}},{rows:[]},{edition:'3.0'},{anchors:'x'}]) {
    assert.throws(()=>check({...data,...diff}));
  }
  const change = other=>({...data,rows:[{...entry,trial:{...m,others:other}}]});
  check(change([{...item,solid:false,intervals:[]}]));
  check(change([{...item,cuts:[],intervals:[[0,5]]}]));
  assert.throws(()=>check(change([item,item])));
  for (const diff of [{id:'y'},{id:'skin'},{id:'gone'},{id:'BP3-other'},{review:'approved'},
    {cuts:[1,3,2]},{cuts:[1,2,5]},{intervals:[[1,3]]},{solid:false},{intervals:[[3,5],[1,2]]},
    {intervals:[[0,1],[0,1]]},{coplanarCandidates:1}]) {
    assert.throws(()=>check(change([{...item,...diff}])));
  }
  assert.throws(()=>check({...data,rows:[{...entry,trial:{...m,points:[...m.points].reverse()}}]}));
});
