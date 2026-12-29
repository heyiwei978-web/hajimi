import {normalize,terms} from './_book-terms.js';

// 索引对全角、罗马数字和常见术语做了归一化。用 UTF-16 边界映回原文，
// 让浏览器直接 slice 原字符串，兼容 Ⅲ → iii、汉字间空格和代理对。
function spans(source,lookup,expanded) {
  const starts=[],ends=[];
  let folded='',offset=0;
  for (const ch of source) {
    const part=ch.normalize('NFKC').toLowerCase();
    folded+=part;
    for (let i=0;i<part.length;i++) {
      starts.push(offset);
      ends.push(offset+ch.length);
    }
    offset+=ch.length;
  }
  const labels=new Uint8Array(source.length);
  function mark(token,from,to) {
    const query=lookup.get(token);
    if (!query) return;
    const fuzzy=token!==query;
    if (fuzzy) expanded.add(query);
    for (let i=starts[from];i<ends[to-1];i++) labels[i]=Math.max(labels[i],fuzzy ? 2 : 1);
  }
  for (const match of folded.matchAll(/\p{Script=Han}(?:[ \t]*\p{Script=Han})*|[a-z]+[0-9]*|[0-9]+(?:\.[0-9]+)?/gu)) {
    const raw=match[0];
    if (/^[a-z0-9]/.test(raw)) {
      // 和倒排索引一样按完整英文词匹配，GardenIII 可拆，Gardeners 不命中。
      let at=0;
      for (const token of terms(raw)) {
        const start=raw.indexOf(token,at);
        if (start<0) continue;
        at=start+token.length;
        mark(token,match.index+start,match.index+at);
      }
      continue;
    }
    const letters=Array.from(normalize(raw));
    const indices=[];
    for (const c of raw.matchAll(/\p{Script=Han}/gu)) {
      indices.push(match.index+c.index);
      // normalize 将“手术指征”展开为“手术适应证”，适、应共用“指”的位置。
      if (c.index>=2 && raw.startsWith('手术指',c.index-2) && /[征证]/.test(raw[c.index+1])) indices.push(match.index+c.index);
    }
    for (let i=1;i<letters.length;i++) {
      const end=indices[i];
      const token=letters[i-1]+letters[i];
      const alias=token==='应证' && lookup.has('指征');
      if (alias && letters[i-2]!=='适') continue;
      const start=alias ? i-2 : i-1;
      mark(token,indices[start],end+(folded.codePointAt(end)>0xffff ? 2 : 1));
    }
  }
  const ranges=[];
  for (let i=0;i<labels.length;) {
    const start=i++,label=labels[start];
    while (i<labels.length && labels[i]===label) i++;
    if (label) ranges.push([start,i,label===2]);
  }
  return ranges;
}

export function markResults(rows,words) {
  const lookup=new Map(words.map(w=>[w.term,w.term]));
  for (const {term,keys,aliases} of words) {
    for (const key of aliases) lookup.set(key,key);
    for (const key of keys) if (!lookup.has(key)) lookup.set(key,term);
  }
  return rows.map(row=>{
    const expanded=new Set();
    const marks={
      title:spans(row.title,lookup,expanded),
      section:spans(row.section.join(' › '),lookup,expanded),
      text:spans(row.text,lookup,expanded)
    };
    return {...row,marks,expanded:[...expanded]};
  });
}
