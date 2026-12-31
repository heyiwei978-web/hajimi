import {createHash} from 'node:crypto';
import {writeStudy} from './anatomy-data.mjs';
import {readFileSync, readdirSync, writeFileSync} from 'node:fs';

const read = url => readFileSync(url,'utf8');
const data = new URL('../content/anatomy/fractures/',import.meta.url);
const code = new URL('../js/',import.meta.url);
const safe = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&#39;');

export function validateBoard(board,record) {
  const list = board.shots;
  if (!record || board.id!==record.id || !/^fx-[a-z0-9-]+$/.test(board.id) ||
      board.review!=='pending' || record.review!=='pending' || !board.fx ||
      !board.title || !board.short || !board.disease || !board.pending?.length ||
      record.dataset!==board.fx.dataset || board.disease!==record.disease || board.side!==record.side ||
      (record.dependency!=='结构齐全' && !board.fx.skeletal) ||
      !Array.isArray(list) || list.length<14 || list.length>(record.queue===12 ? 24 : 22) ||
      list.some(s=>!s.title || !s.stage || !s.caption || !s.action || !s.framing || !Array.isArray(s.labels) ||
        s.labels.length>5 || !Number.isFinite(s.seconds) || s.seconds<=0 ||
        ![s.camera,s.to].every(v=>v?.length===7 && v.every(Number.isFinite) && v[3]>0 && v[4]>0)) ||
      board.evidence?.some(ref=>!/^https:\/\//.test(ref.url))) {
    throw new Error('Invalid fracture storyboard '+board.id);
  }
  const duration = list.reduce((n,s)=>n+s.seconds,0);
  if (duration<45 || duration>75 || record.shotCount!==list.length ||
      Math.abs(duration-record.duration)>.001) throw new Error('Stale timing for '+board.id);
  if (record.reviewCount!==record.reviewItems?.length ||
      record.reviewCount!==board.pending.length ||
      record.reviewItems.some((item,i)=>item.detail!==board.pending[i] || !item.shots?.length ||
        item.shots.some(n=>!Number.isInteger(n) || n<1 || n>list.length))) {
    throw new Error('Review notes out of sync for '+board.id);
  }
  if (list.some(s=>Math.abs(s.to[5]-s.camera[5])>(s===list[0] ? 90 : 45)) ||
      !board.fx.projections?.views || board.fx.projections.views.length<2 ||
      !list.some(s=>s.projection) || !board.fx.cuts?.length ||
      board.fx.cuts.some(cut=>!board.fx.parts.includes(cut.source))) {
    throw new Error('Invalid camera or fracture sources for '+board.id);
  }
}

// The two libraries remain separate source trees. The frame player and
// its Three.js instance are reused. Only the fracture player imports this
// additional entry point when it opens a registered fracture storyboard.
function emitStage(directory,emit) {
  const files = readdirSync(directory);
  const published = new Map();
  for (const file of files) {
    const hit = /^anatomy-([a-z]+)-[0-9a-f]{16}\.js$/.exec(file);
    if (!hit) continue;
    const name = hit[1]==='three' ? 'three' : hit[1]==='gltf' ? 'three/addons/loaders/GLTFLoader.js' :
      './anatomy-'+hit[1]+'.mjs';
    if (published.has(name)) throw new Error('Ambiguous anatomy module '+name);
    published.set(name,'/assets/'+file);
  }
  const loading = new Set();
  function compile(id) {
    if (published.has(id)) return published.get(id);
    if (!/^\.\/anatomy-fracture-[a-z-]+\.mjs$/.test(id) || loading.has(id)) {
      throw new Error('Unexpected or cyclic fracture import '+id);
    }
    loading.add(id);
    const source = read(new URL(id,code)).replace(/\bfrom '([^']+)'/g,(_,dep)=>"from '"+compile(dep)+"'");
    const url = emit(id.slice(2,-4)+'.js',source);
    published.set(id,url);
    loading.delete(id);
    return url;
  }
  return compile('./anatomy-fracture-stage.mjs');
}

function catalogue(items) {
  const rows = items.map(record=>{
    const time = Math.floor(record.duration/60)+':'+String(Math.floor(record.duration%60)).padStart(2,'0');
    const status = record.status.startsWith('半成品') ? record.status : '待医学审核';
    return '<li><a href="/anatomy?procedure='+record.id+'"><span>'+String(record.queue).padStart(2,'0')+'</span>'+
      '<strong>'+safe(record.zh)+'</strong><small>'+record.shotCount+' 镜 · '+time+'</small><small>'+
      safe(status)+'</small></a></li>';
  });
  return '<details class="fx-library"><summary>骨折手术演示 <span>'+items.length+
    ' 项 · 教学预览</span></summary><ol>'+rows.join('')+'</ol></details>';
}

export function publishFractures(directory, {externalModels = false} = {}) {
  const {items} = JSON.parse(read(new URL('registry.json',data)));
  const files = readdirSync(data).filter(f=>/^fx-.*\.json$/.test(f));
  if (!files.length) return;
  const library = items.filter(item=>files.includes(item.id+'.json'));
  if (library.length!==files.length) throw new Error('Unregistered fracture board');
  const folder = new URL('assets/',directory);
  function emit(name,bytes) {
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0,16);
    const file = name.replace('.', '-'+hash+'.');
    writeFileSync(new URL(file,folder),bytes,{flag:'wx'});
    return '/assets/'+file;
  }
  const page = new URL('anatomy/index.html',directory);
  const html = read(page);
  const match = /<template id="anatomyData">([^<]+)<\/template>/.exec(html);
  const target = '<div class="ana-layout">';
  if (!match || !html.includes(target)) throw new Error('Anatomy template missing');
  const index = JSON.parse(match[1]);
  if (index.player) index.fractureStage = emitStage(folder,emit);
  const css = emit('anatomy-fracture-library.css',read(new URL('library.css',data)));
  for (const item of library) {
    if (Object.hasOwn(index.procedures,item.id)) throw new Error('Duplicate procedure '+item.id);
    const board = JSON.parse(read(new URL(item.id+'.json',data)));
    validateBoard(board,item);
    const url = writeStudy(folder, 'procedure-' + item.id, JSON.stringify(board), externalModels);
    index.procedures[item.id] = {title:board.short,url};
  }
  const output = html.replace(match[0],()=>'<template id="anatomyData">'+JSON.stringify(index).replaceAll('<','\\u003c')+'</template>')
    .replace('</head>','<link rel="stylesheet" href="'+css+'">\n</head>')
    .replace(target,()=>catalogue(library)+'\n  '+target);
  writeFileSync(page,output);
}
