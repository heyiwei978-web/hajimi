import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {test} from 'node:test';
import {sourcePath} from '../scripts/public-assets.mjs';
import {subtypeFigures} from '../scripts/subtype-figures.mjs';
const files=[
 'classification-data.js',
 'classification-detail-v2-lower.js',
 'classification-detail-v2-upper.js',
 'classification-detail-v2-pelvis-foot.js'
];
function catalog(){
 const context={window:{}};
 for(const f of files)runInNewContext(readFileSync(new URL('../'+sourcePath(f),import.meta.url),'utf8'),context,{filename:f});
 return {data:context.window.HAJIMI_CLASSIFICATION_DATA,details:context.window.HAJIMI_CLASSIFICATION_DETAILS};
}
test('subtype figures resolve by full name and retain the source classification version',()=>{
 const {details}=catalog();
 const models=['upper','lower'].map(limb=>JSON.parse(readFileSync(new URL('../content/fracture-atlas/'+limb+'-limb/catalog.json',import.meta.url),'utf8')));
 assert.deepEqual(Object.keys(subtypeFigures).sort(),Object.keys(details).sort());
 for(const [slug,groups] of Object.entries(subtypeFigures)){
  assert.deepEqual(Object.keys(groups).sort(),Array.from(details[slug].types,t=>t[0]).sort(),slug);
  const ids=Object.values(groups).flat();
  assert.ok(models.some(model=>ids.every(id=>model.cards.some(c=>c.id===id))),slug);
  for(const links of Object.values(groups))assert.ok(links.length&&new Set(links).size===links.length);
 }
 assert.deepEqual(subtypeFigures['distal-femur']['33A1'],['L112-10','L112-11']);
 assert.deepEqual(subtypeFigures['distal-femur']['33A2'],['L112-01']);
 assert.deepEqual(subtypeFigures['tibial-shaft']['42C3'],['L117-10']);
 assert.deepEqual(subtypeFigures['femoral-neck']['Garden Ⅲ'],['L108-03']);
 assert.deepEqual(subtypeFigures.acetabulum['联合型·T形'],['L105-14']);
 assert.deepEqual(subtypeFigures.patella['星芒状'],['P06','P07']);
});
test('17 orthopedic disease dossiers each have detailed fracture morphology, differentiators and references',()=>{
 const {data,details}=catalog();
 assert.equal(data.entries.length,17);
 assert.equal(Object.keys(details).length,17);
 const ids=data.entries.map(x=>x.id);
 assert.equal(new Set(ids).size,17);
 let n=0;
 for(const disease of data.entries){
   assert.ok(Array.isArray(disease.evidence), disease.id+' must keep evidence separate from imaging text');
   assert.ok(Array.isArray(disease.figures), disease.id+' must keep source figures as a list');
   assert.equal(typeof disease.imaging,'string',disease.id+' must have an imaging note');
   const d=details[disease.id];
   assert.ok(d, disease.id+' details missing');
   assert.match(d.standard,/.{12}/u,disease.id+' missing classification version');
   assert.match(d.guide,/.{15}/u,disease.id+' missing image reading approach');
   assert.ok(d.compare.length>=2,disease.id+' insufficient adjacent-type comparisons');
   assert.ok(d.types.length>=3,disease.id+' insufficient subtype details');
   for(const [code,morphology,distinction,view] of d.types){
     assert.ok(code.length>=2&&morphology.length>=12&&distinction.length>=10&&view.length>=4, disease.id+' '+code+' has an incomplete morphology/differentiation/DR or CT guide');
     assert.ok(!/<[^>]*>/.test(morphology+distinction+view),'raw markup disallowed');
   }
   for(const [title,url] of d.sources){
     assert.ok(title.length>2&&url.startsWith('https://'),'nontraceable classification reference '+disease.id);
   }
   n+=d.types.length;
 }
 assert.ok(n>=125,'expect substantive details, got '+n);
});
test('AO/OTA 2018 tibial shaft and intertrochanteric classifications avoid deleted or phantom subtypes',()=>{
 const {details}=catalog();
 const codes=id=>details[id].types.map(x=>x[0]);
 assert.equal(codes('tibial-shaft').join(','),['42A1','42A2','42A3','42B2','42B3','42C2','42C3'].join(','));
 assert.equal(codes('intertrochanteric').join(','),['31A1.1','31A1.2','31A1.3','31A2.2','31A2.3','31A3.1','31A3.2','31A3.3'].join(','));
});
test('pelvic and acetabular systems keep major subtypes and genuine CT-specific Sanders groups',()=>{
 const {details}=catalog();
 const has=(id,name)=>details[id].types.some(x=>x[0]===name);
 assert.equal(details.acetabulum.types.length,10,'5 elementary + 5 associated acetabular patterns');
 for(const code of ['Sanders ⅡA','Sanders ⅡB','Sanders ⅡC','Sanders ⅢAB','Sanders ⅢAC','Sanders ⅢBC'])assert.ok(has('calcaneus',code));
 for(const code of ['Hawkins ⅡA（修订）','Hawkins ⅡB（修订）'])assert.ok(has('talus',code));
});

// 2026-11-20（优化方案 P1-3）：详情与治疗资料按页面加载，classification.js 里的「病种 → 详情文件」对照表必须与资料文件一致。
test('lazy-loaded detail files: the id map in classification.js matches each file, and the page lists them as versioned meta, not scripts',()=>{
 const app=readFileSync(new URL('../js/classification.js',import.meta.url),'utf8');
 const map=JSON.parse(/const DETAIL_FILES=(\{[\s\S]*?\n\});/.exec(app)[1].replace(/'/g,'"'));
 const {data}=catalog();
 for(const [file,ids] of Object.entries(map)){
  const context={window:{}};
  runInNewContext(readFileSync(new URL('../'+sourcePath(file),import.meta.url),'utf8'),context,{filename:file});
  assert.deepEqual(JSON.parse(JSON.stringify(Object.keys(context.window.HAJIMI_CLASSIFICATION_DETAILS).sort())),[...ids].sort(),file);
 }
 assert.deepEqual(Object.values(map).flat().sort(),JSON.parse(JSON.stringify(data.entries.map(x=>x.id).sort())),'every disease has exactly one detail file');
 const html=readFileSync(new URL('../classification.html',import.meta.url),'utf8');
 for(const file of [...Object.keys(map),'classification-treatment.js']){
  assert.match(html,new RegExp('<meta name="hajimi-lazy-script" content="/'+file.replace(/\./g,'\\.')+'\\?v='),file+' needs a versioned meta entry');
  assert.doesNotMatch(html,new RegExp('<script[^>]+/'+file.replace(/\./g,'\\.')),file+' must not load on every classification page');
 }
});
