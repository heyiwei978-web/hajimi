import test from 'node:test';
import assert from 'node:assert/strict';
import {validateNeckContacts, validateNeckSeries} from '../scripts/anatomy/atlas_neck_pack.mjs';
import {validateMeasurement} from '../scripts/anatomy/atlas_inspect_pack.mjs';

const review = 'pending', side = 'right';
const t = 'BP3-FMA1', a = 'BP3-FMA2', b = 'BP3-FMA3';
const index = new Map([[t,{layer:'tendon',side}],[a,{layer:'muscle',side}],[b,{layer:'bone',side:'midline'}]]);
const hit = {hits:1,distance:0,points:[[1,2,3]]};
const gap = {hits:0,distance:4,points:[[1,2,3],[1,2,7]]};
const spec = {subject:t,side,release:'3.0',neighbors:[a,b],controls:[[a,b]],review};
const rows = [a,b].map(id=>({a:t,b:id,review,anterior:hit,posterior:gap,whole:hit,principal:hit}));
const group = {...spec,windowFaces:{anterior:4,posterior:8},principalFaces:50,totalFaces:51,
  rows,comparisons:[{a,b,review,...gap}]};

test('the tendon reference cannot cross sides or releases',()=>{
  validateNeckSeries(group,spec,index,validateMeasurement);
  for (const change of [{side:'left'},{release:'4.0'},{review:'approved'},{neighbors:[a,a]}]) {
    assert.throws(()=>validateNeckSeries({...group,...change},{...spec,...change},index,validateMeasurement));
  }
  assert.throws(()=>validateNeckSeries({...group,totalFaces:49},spec,index,validateMeasurement));
  assert.throws(()=>validateNeckSeries({...group,comparisons:[]},spec,index,validateMeasurement));
});

test('a tendon subset cannot gain hits or close an absent contact',()=>{
  for (const change of [{posterior:hit},{whole:gap},{anterior:{...gap,distance:2}},
    {principal:{...hit,review:'approved'}},{a:b}]) {
    const other = [{...rows[0],...change},rows[1]];
    assert.throws(()=>validateNeckSeries({...group,rows:other},spec,index,validateMeasurement));
  }
});

test('every supplemental contact must be covered exactly once',()=>{
  const none = {tested:0,contacts:0};
  const metrics = {'肌肉-肌肉':none,'肌肉-骨骼':{tested:1,contacts:1},'肌肉-血管神经':none,'管-管':none};
  const item = {a,b,...hit,category:'肌肉-骨骼',review};
  const whole = {metrics,pairs:[item]};
  const check = (principal,set=new Set([a]))=>validateNeckContacts({whole,principal},index,set,validateMeasurement);
  check(whole);
  assert.throws(()=>check(whole,new Set()));
  for (const pairs of [[],[item,item],[{...item,hits:9}],[{...item,b:'FMA3'}],[{...item,b:t}]]) {
    assert.throws(()=>check({metrics,pairs}));
  }
});
