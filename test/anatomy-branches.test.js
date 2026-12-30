import test from 'node:test';
import assert from 'node:assert/strict';
import {branchHolds, branchInterfaces, branchRoutes, branchScenes, branchSelection} from '../scripts/anatomy/atlas_branch_pack.mjs';
import {validateMeasurement} from '../scripts/anatomy/atlas_inspect_pack.mjs';

const vessel = {id:'FMA1',side:'both',layer:'vessel',vein:true,objects:[
  {id:'FMA1-FJ1-1',element:'FJ1',side:'right',faces:30},
  {id:'FMA1-FJ1-2',element:'FJ1',side:'right',faces:2,isolated:true},
  {id:'FMA1-FJ2-1',element:'FJ2',side:'left',faces:18}
]};
const base = {id:'FMA2',layer:'vessel',vein:true,side:'right'};
const models = new Map([vessel,base].map(m=>[m.id,m]));
const review = 'pending';
const zero = {hits:12,distance:0,points:[[12,2,5]]};
const gap = {hits:0,distance:3,points:[[12,2,5],[12,2,8]]};

test('a regional selection cannot include unresolved sources or the opposite side',()=>{
  assert.deepEqual(branchSelection(vessel,{side:'right'}),[vessel.objects[0]]);
  assert.deepEqual(branchSelection(vessel,{side:'left',elements:{FMA1:[]}}),[]);
  assert.throws(()=>branchSelection(vessel,{side:'left',elements:{FMA1:['FJ1']}}));
  assert.throws(()=>branchSelection({...vessel,id:'HOLD-FJ1'},{side:'left'}));
  assert.throws(()=>branchSelection(base,{side:'left'}));
  const r={id:'branches-one',zh:'右',note:'参考',review,side:'right',orientation:'back',parts:['FMA1','FMA2']};
  const q={...r,id:'branches-two',zh:'左',side:'left',parts:['FMA1']};
  branchScenes([r,q],models);
  assert.throws(()=>branchScenes([r],models));
  assert.throws(()=>branchScenes([r,{...q,parts:['FMA1','FMA9']}],models));
  assert.throws(()=>branchScenes([r,{...q,elements:{FMA1:[]}}],models));
});

test('a single intersecting piece cannot silently count as a whole vessel',()=>{
  const spec={review,sources:{one:'https://example.org'},rows:[
    {review,group:'组',side:'all',a:'FMA1',b:'FMA2',note:'测量',source:'one'}
  ]};
  const row={...spec.rows[0],...zero,counts:[2,1],status:'partial',common:[],pieces:[
    {owner:'a',id:'FMA1-FJ1-1',faces:30,...zero},{owner:'a',id:'FMA1-FJ2-1',faces:18,...gap},
    {owner:'b',id:'FMA2-1',faces:8,...zero}
  ]};
  const check=x=>branchRoutes({sources:spec.sources,rows:[x]},spec,models,validateMeasurement);
  check(row);
  for (const diff of [{counts:[1,1]},{status:'contact'},{hits:13},{pieces:row.pieces.slice(1)},
    {pieces:row.pieces.map((p,i)=>i?p:{...p,id:'FMA1-FJ1-2',faces:2})},
    {pieces:row.pieces.map((p,i)=>i?p:{...p,distance:1})},{side:'right'}]) {
    assert.throws(()=>check({...row,...diff}));
  }
});

test('a supplemental cut requires matching primary counts, geometry, and a protected cross section',()=>{
  const m={id:'FMA3',layer:'muscle',zh:'肌',en:'muscle'};
  const ids=new Map([...models,[m.id,m]]);
  const section={count:4,lost:0,minimum:{fraction:.9}};
  const other={...m,node:'TRY-FMA3',sections:{FMA1:{longest:section,longitudinal:section}}};
  const cuts=[{subject:m.id,targets:[{id:vessel.id,triangles:12}]}];
  const peer={trial:{models:[]},report:{metrics:{'肌肉-血管神经':{candidate:4,candidateFaces:41}}}};
  const row={review,...gap,a:vessel.id,b:m.id,kind:'muscle',note:'待审核',fixed:true,source:20,display:12,
    baseline:12,originalPoints:zero.points};
  const check=(r,topic=peer)=>branchInterfaces({other:[],nearby:[],pairs:[r],
    metrics:{'肌肉-血管神经':{primary:4,primaryFaces:[41,41],supplemental:[1,0],combined:[5,4]}}},
    cuts,[other],ids,topic,validateMeasurement);
  check(row);
  assert.throws(()=>check(row,{...peer,trial:{models:[m]}}));
  for (const diff of [{fixed:false},{baseline:5},{originalPoints:[]},{points:zero.points}]) {
    assert.throws(()=>check({...row,...diff}));
  }
  section.minimum.fraction=.79;
  assert.throws(()=>check(row));
});

test('a disputed source retains its label and cannot become an active member',()=>{
  const rule={id:'HOLD-FJ9',source:'FMA2',element:'FJ9',other:'FMA1',otherElement:'FJ1',zh:'隔离',counts:1,
    leftControl:'L',rightControl:'R',review};
  const guide={layer:'vessel',vein:true,elements:[]};
  const source={...base,en:'right',representation:'BP7',held:true,elements:['FJ8']};
  const ids=new Map([['FMA2',source],['FMA1',{...vessel,elements:['FJ1','FJ2']}],
    ['L',{...guide,side:'left'}],['R',{...guide,side:'right'}]]);
  const stats={counts:[11,12],p95Mm:.1,largestMm:.2,volumeMm3:[19,20]};
  const isolated={id:rule.id,concept:'FMA2',side:'unconfirmed',sourceSide:'right',layer:'vessel',vein:true,
    en:'right',zh:rule.zh,held:true,representation:source.representation,sources:[{element:'FJ9',held:true}],
    objects:[{side:'left',element:'FJ9',bounds:[[3,0,0],[4,2,1]],id:'HOLD-FJ9-FJ9-1'}]};
  const result={review,spec:rule,total:stats,samples:[
    {...stats,a:isolated.objects[0].id,b:'FMA1-FJ1-1',left:zero,right:zero,review}
  ]};
  const check=m=>branchHolds({results:[{...result,model:m}]},[rule],ids,validateMeasurement);
  check(isolated);
  for (const diff of [{held:false},{side:'left'},{en:'left'},{concept:'FMA1'}]) {
    assert.throws(()=>check({...isolated,...diff}));
  }
  source.elements.push('FJ9');
  assert.throws(()=>check(isolated));
});
