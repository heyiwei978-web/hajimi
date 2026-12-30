import test from 'node:test';
import assert from 'node:assert/strict';
import {validateShared,validateLinks} from '../scripts/anatomy/atlas_inspect_pack.mjs';

const review = 'pending';
const main = ['A','B'];
const ref = {models:[{id:'X',layer:'vein'},{id:'Y',layer:'nerve'},{id:'Z',layer:'bone'}],
  network:{groups:{primary:['X','Z'],comparison:['Y']}}};
const pair = {review,a:'A',b:'B',vertices:19,faces:2,same:1,opposite:1,ambiguous:0,areaMm2:.05,point:[2,1,5]};
const common = pairs=>[{name:'extended',labels:main,pairs},{name:'primary',labels:['X'],pairs:[]},
  {name:'comparison',labels:['Y'],pairs:[]}];
test('shared positions count unique triangle locations and report their winding',()=>{
  const point = {review,a:'A',b:'B',vertices:1,faces:0};
  for (const r of [pair,point]) validateShared(common([r]),main,ref);
  for (const change of [{same:2},{opposite:-1},{vertices:2},{areaMm2:0},{point:[NaN,4,1]},{faces:0},
    {a:'X'},{review:'approved'}]) assert.throws(()=>validateShared(common([{...pair,...change}]),main,ref));
  assert.throws(()=>validateShared(common([pair,pair]),main,ref));
  assert.throws(()=>validateShared(common([pair]),[...main,'C'],ref));
});

const entry = {id:'BP43-FJ1',element:'FJ1',status:'reference',zh:'甲',en:'A',older:'FMA1',fma:'FMA2',review,sha256:'a'.repeat(64)};
const appearance = {models:[{...entry,region:'leg',layer:'artery',mode:'primary',objects:[{faces:4}]}]};
const linked = {...entry,sameIndexed:true,sameStored:true,oldSha256:'b'.repeat(64),conceptChanged:true,
  sourceTriangles:4,vertices:5,held:true,basePart:'FMA1'};
test('concept changes require same indexed and stored meshes, with full coverage',()=>{
  const action = (r,source=entry)=>validateLinks([r],{review,models:[source]},appearance);
  action(linked);
  for (const change of [{sameIndexed:false},{sameStored:false},{sourceTriangles:5},{held:undefined},
    {basePart:'FMA2'},{conceptChanged:false},{status:'unsided'},{review:'approved'}]) {
    assert.throws(()=>action({...linked,...change}));
  }
  assert.throws(()=>action({...linked,status:'side-conflict'},{...entry,status:'side-conflict'}));
});
