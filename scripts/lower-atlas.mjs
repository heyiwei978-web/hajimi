// A checked list of public teaching assets. Never walk or copy an authoring directory.
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {atlasImageUrl,limbImageName,limbThumbName,patellaImageName} from './atlas-assets.mjs';
import {PATELLA_CARDS} from './public-assets.mjs';
import {subtypeFigures} from './subtype-figures.mjs';

const digest = data => createHash('sha256').update(data).digest('hex');
const text = value => typeof value === 'string' && value.trim() && !/[\u0000-\u0008]|file:\/\/|[A-Za-z]:\\|<script/i.test(value);
const references = refs => Array.isArray(refs) && refs.every(s => typeof s==='string' && /^https:\/\/[^<>\s]+$/.test(s));
const checked = (condition,message) => { if (!condition) throw new Error('Fracture atlas: '+message); };

function writeIndex(directory,stem,value,compress) {
  const body=Buffer.from(JSON.stringify(value));
  const bytes=compress?gzipSync(body,{level:9}):body;
  if(compress)checked(body.length<=2_000_000&&gunzipSync(bytes,{maxOutputLength:2_000_000}).equals(body),'catalog transport');
  const name=stem+'-'+digest(body).slice(0,12)+(compress?'.json.gz':'.json');
  writeFileSync(new URL(name,directory),bytes);
  return name;
}

function writeInflater(directory) {
  // Use the reviewed dependency already installed for the viewer. This module
  // is fetched only by browsers without native gzip decompression.
  const source=readFileSync(new URL('../node_modules/three/examples/jsm/libs/fflate.module.js',import.meta.url),'utf8');
  const notices=readFileSync(new URL('../THIRD_PARTY_NOTICES.md',import.meta.url),'utf8');
  const license=notices.split('<!-- fflate-license -->')[1]?.trim();
  checked(source.includes('version 0.8.2')&&license?.includes('Copyright (c) 2023 Arjun Barrett')&&
    /DEALINGS IN THE\s+SOFTWARE\.$/.test(license)&&!license.includes('*/'),'inflater license');
  const bytes='/*\n'+license+'\n*/\n'+source;
  const name='atlas-inflate-'+digest(bytes).slice(0,12)+'.js';
  writeFileSync(new URL(name,directory),bytes);
  return name;
}

export function publishLimbAtlas(directory,limb,{assetBaseUrl=null,compress=false}={}) {
  checked(limb==='lower' || limb==='upper','unknown region');
  const upper=limb==='upper';
  const source=new URL('../content/fracture-atlas/'+limb+'-limb/',import.meta.url);
  const prefix=upper?'arm-':'leg-';
  const allowedId=upper?/^U\d{3}-\d{2,3}$/ : /^(?:L\d{3}-\d{2,3}|X\d{2}|P\d{2})$/;
  const input = JSON.parse(readFileSync(new URL('catalog.json',source),'utf8'));
  const destination = new URL('assets/',directory);
  mkdirSync(destination,{recursive:true});
  const seen = new Set(), keys = new Set(), images = new Set();
  const sections = input.sections;
  checked(sections.length && sections.every(text),'section names');
  // External mode (assetBaseUrl set): still verify the source bytes, but the
  // image itself is served from R2, so nothing is copied into dist/.
  function image(file,name,sha) {
    const buffer = readFileSync(new URL(file,source));
    checked(buffer[0]===255 && buffer[1]===216 && buffer[2]===255 && digest(buffer)===sha,file);
    if (!assetBaseUrl) writeFileSync(new URL(name,destination),buffer);
    return atlasImageUrl(assetBaseUrl,name);
  }
  const cards = input.cards.map(row => {
    const {id,key,group,n,title,view,lane,morph,ind,note,cite,refs,region,width,height,review,artwork,file,sha,thumbSha}=row;
    checked(allowedId.test(id) && !seen.has(id),'duplicate or invalid ID '+id);
    checked(/^[a-z0-9-]+$/.test(key) && !keys.has(key),'key '+id);
    checked([group,title,view,morph,ind,note,cite].every(text) && references(refs),'missing text or references '+id);
    checked(Number.isInteger(n) && Number.isInteger(region) && sections[region] && width>=1000 && height>width,'geometry '+id);
    checked(['nonoperative','evaluate','clarify'].includes(lane) && ['approved','pending'].includes(review),'review lane '+id);
    checked(!images.has(sha) && /^[a-f0-9]{64}$/.test(sha),'duplicate or invalid digest '+id);
    seen.add(id);keys.add(key);images.add(sha);
    let src;
    if (id.startsWith('P')) {
      const number=id.slice(1);
      checked(PATELLA_CARDS.includes(file) && file.startsWith(number+'-') && review==='approved','patella reference '+id);
      const prior=patellaImageName(number,sha);
      checked(digest(readFileSync(new URL('../patella/'+file,source)))===sha,'patella changed '+id);
      src=atlasImageUrl(assetBaseUrl,prior);
    } else {
      checked(file===id+'-'+key+'.jpg','unexpected path '+id);
      src=image('cards/'+file,limbImageName(prefix,id,sha),sha);
    }
    const thumb=image('thumbs/'+id+'.jpg',limbThumbName(prefix,id,thumbSha),thumbSha);
    const card={id,key,group,n,title,view,lane,morph,ind,note,cite,refs,region,width,height,review,artwork,src,thumb};
    if (row.criterion) {
      const {name,rule,source}=row.criterion;
      checked([name,rule,source].every(text),'criterion '+id);
      card.criterion={name,rule,source};
    }
    return card;
  });
  const matrix = input.matrix.map(({n,system,type,detail,ind,pages,keys:examples,refs})=>{
    checked(Number.isInteger(n) && [system,type,detail,ind,pages].every(text),'missing classification context '+system);
    checked(references(refs) && Array.isArray(examples) && examples.every(key=>keys.has(key)),'unknown source or example '+system);
    return {n,system,type,detail,ind,pages,keys:examples,refs};
  });
  const name=writeIndex(destination,limb+'-atlas',{sections,cards,matrix},compress);
  const file=new URL('classification.html',directory);
  const html=readFileSync(file,'utf8');
  const marker='name="'+limb+'-atlas-index" content=""';
  checked(html.split(marker).length===2,'missing catalog reference');
  // Dossiers need only their own examples, not the entire limb atlas.
  const byId=new Map(cards.map(c=>[c.id,c]));
  const tags=['name="'+limb+'-atlas-index" content="/assets/'+name+'"'];
  if(compress&&!html.includes('name="atlas-inflate"')){
    tags.push('name="atlas-inflate" content="/assets/'+writeInflater(destination)+'"');
  }
  for(const [slug,groups] of Object.entries(subtypeFigures)){
    const ids=[...new Set(Object.values(groups).flat())];
    if(!ids.some(id=>byId.has(id)))continue;
    const examples=ids.map(id=>{
      checked(byId.has(id),'unknown figure '+id+' in '+slug);
      return byId.get(id);
    });
    const asset=writeIndex(destination,'subtypes-'+slug,{groups,cards:examples},compress);
    tags.push('name="subtypes-'+slug+'" content="/assets/'+asset+'"');
  }
  writeFileSync(file,html.replace(marker,tags.join('>\n<meta ')));
}
