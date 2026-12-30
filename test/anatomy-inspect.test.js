import test from 'node:test';
import assert from 'node:assert/strict';
import {validateMeasurement, validateNeighbours, validateResults, validateScenes} from '../scripts/anatomy/atlas_inspect_pack.mjs';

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
