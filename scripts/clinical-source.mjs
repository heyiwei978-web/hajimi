// Flat clinical source: one JSON file per department/disease group, the only source
// of the record text since the legacy generation chain was retired (2026-11-18).
// `loadClinicalJsonSource` reads them into the shape the compiler, ledger checks and
// audits use (the shape `loadClinicalSource` still returns for old commits).
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {DEPARTMENTS} from '../config/site-modules.mjs';
// app.js 中的切分标记按「忽略空白」查找：既适用于当前（已排版）的 app.js，也适用于身份账本审核从历史提交读取的压缩写法。
export const APP_MARKERS=Object.freeze({types:/const types\s*=/,templates:/const templates\s*=\s*makeTemplates\(\);/,patient:/function patient\(\)\s*\{/,render:/\nfunction render\(/});
export function markerIndex(text,pattern,from=0){const match=pattern.exec(text.slice(from));return match?from+match.index:-1;}

const root=new URL('../',import.meta.url);
export const CLINICAL_SOURCE_DIR='content/clinical-library/source/';
const sha256=value=>createHash('sha256').update(value).digest('hex');
// Runtime code that renders fixed and patient-dependent records. It is code, not
// record data, and is executed exactly as the browser runtime would.
const RENDER_SCRIPTS=['search-core.js','app.js'];

function slugFor(department){
  const entry=DEPARTMENTS.find(item=>item.name===department);
  if(!entry)throw new Error('Clinical source: unmapped department '+department);
  return entry.slug;
}
export function groupFileName(record){
  const group=String(record.group||'未分组').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'-').trim()||'未分组';
  return slugFor(record.department)+'/'+group+'.json';
}
function expand(runs){return runs.flatMap(([value,count])=>Array(count).fill(value));}

// Render records with the runtime renderer only (no legacy patch scripts).
function renderRecords(records,readSource){
  const context={window:{},document:{getElementById(){return null;},querySelector(){return null;},querySelectorAll(){return [];},addEventListener(){},createElement(){return {};}},
    location:{pathname:'/bl',href:'https://build.invalid/bl',search:''},history:{pushState(){},replaceState(){}},
    sessionStorage:{getItem(){return null;}},localStorage:{getItem(){return null;}},navigator:{},innerWidth:1440,setTimeout(){return 0;},clearTimeout(){},
    URL,addEventListener(){},dispatchEvent(){},console:{log(){},warn(){},error(){}}};
  context.window=context;
  vm.createContext(context);
  context.__records=records;
  const app=readSource('app.js'),start=markerIndex(app,APP_MARKERS.types);
  const stop=markerIndex(app,APP_MARKERS.patient);
  if(start<0||stop<start)throw new Error('Clinical source: app.js render markers missing');
  // Same slice the published runtime uses: helpers and generators, with
  // `templates` bound to the flat records.
  const tail=app.slice(stop);
  const end=markerIndex(tail,APP_MARKERS.render);
  vm.runInContext(readSource('search-core.js'),context,{filename:'search-core.js',timeout:10000});
  vm.runInContext('const traumaGroups=[];const groups=[];'+app.slice(start,markerIndex(app,APP_MARKERS.templates))+
    'const templates=__records;\n'+(end>0?tail.slice(0,end):tail)+'\nthis.__render=function(t){return String(generate(t));};',context,{filename:'app.js',timeout:10000});
  return records.map(record=>context.__render(record));
}

export function hasClinicalJsonSource(directory=new URL(CLINICAL_SOURCE_DIR,root)){
  return fs.existsSync(new URL('index.json',directory));
}

export function loadClinicalJsonSource({audit=false,directory=new URL(CLINICAL_SOURCE_DIR,root),readSource=file=>fs.readFileSync(new URL(file,root),'utf8'),
  read=name=>fs.readFileSync(new URL(name,directory),'utf8')}={}){
  const index=JSON.parse(read('index.json'));
  if(index.schemaVersion!==1)throw new Error('Clinical source: unsupported schema');
  const pools=new Map(index.files.map(name=>[name,JSON.parse(read(name))]));
  const cursor=new Map();
  const records=expand(index.sequence).map(name=>{
    const pool=pools.get(name);if(!pool)throw new Error('Clinical source: missing file '+name);
    const at=cursor.get(name)||0;cursor.set(name,at+1);
    if(at>=pool.length)throw new Error('Clinical source: sequence exceeds '+name);
    return pool[at];
  });
  for(const [name,pool]of pools)if((cursor.get(name)||0)!==pool.length)throw new Error('Clinical source: '+name+' has records outside the sequence');
  for(const record of records)if(groupFileName(record)!==[...pools.entries()].find(([,pool])=>pool.includes(record))[0])throw new Error('Clinical source: record filed under the wrong disease: '+record.name);
  const source={records:JSON.parse(JSON.stringify(records)),groups:index.groups,traumaGroups:index.traumaGroups,seeds:index.seeds};
  if(!audit)return source;
  const rendered=renderRecords(JSON.parse(JSON.stringify(records)),readSource);
  const legacy=new Map(JSON.parse(read('legacy-rendered.json')).map(entry=>[entry.index,entry]));
  source.renderedBodies=records.map((record,i)=>{
    const entry=legacy.get(i);
    return entry&&entry.recordHash===sha256(JSON.stringify(record))?entry.rendered:rendered[i];
  });
  source.origins=expand(index.origins);
  source.qualityAudit=index.qualityAudit;
  const names=['index.json','legacy-rendered.json',...index.files];
  source.sourceFiles=[...RENDER_SCRIPTS.map(path=>({path,sha256:sha256(readSource(path))})),
    ...names.map(name=>({path:CLINICAL_SOURCE_DIR+name,sha256:sha256(read(name))}))];
  return source;
}

