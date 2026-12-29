// 输入仅来自本地私有目录。目录与原始 OCR 不改写，也不执行 Markdown / HTML。
const MAX = 1450;
const TARGET = 950;

export function cleanText(value) {
  return String(value || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\${1,2}([^$\n]{1,180})\${1,2}/g, (raw, body) => {
      if (!/\d/.test(body)) return raw;
      const plain = body.replace(/\\(?:text|mathrm|operatorname)\s*\{([^{}]+)\}/g, '$1')
        .replace(/\^\s*\{?\\circ\}?/g, '°').replace(/\\(?:leqslant|leq|le)\b/g, '≤')
        .replace(/\\(?:geqslant|geq|ge)\b/g, '≥').replace(/\\times\b/g, '×').replace(/\\pm\b/g, '±')
        .replace(/\\sim\b/g, '～').replace(/\\[,;:! ]/g, '').replace(/\\%/g, '%').trim();
      return /[\\{}^_]/.test(plain) ? raw : plain;
    }).replace(/\\([()[\].*~_-])/g, '$1').trim();
}

function cell(value) {
  return cleanText(value.replace(/<br\s*\/?>/gi,' / ').replace(/<\/?(?:p|div|span|strong|b|i|em|sup|sub|img|font|a)\b[^>]*>/gi,'')
    .replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&nbsp;/g,' ')
    .replace(/&quot;/g,'"').replace(/&amp;/g,'&')).replace(/\s+/g,' ');
}

function tableRows(raw) {
  const rows = [];
  for (const [,row] of raw.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const fields = Array.from(row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi), m => cell(m[1]));
    if (fields.some(Boolean)) rows.push(fields.join(' | '));
  }
  if (rows.length) return rows;
  return raw.split(/\r?\n/).map(t => t.trim()).filter(t => t && !/^[\s|:-]+$/.test(t)).map(cell);
}

function* pieces(value, limit) {
  let rest = value;
  while (rest.length > limit) {
    const cut = rest.slice(0,limit).search(/[。！？；\n.][^。！？；\n.]*$/);
    let n = cut >= limit * 0.55 ? cut + 1 : limit;
    if (/[\uD800-\uDBFF]/.test(rest[n-1])) n--;
    yield rest.slice(0,n).trim();
    rest = rest.slice(n).trim();
  }
  if (rest) yield rest;
}

function markdownPages(data) {
  const pages = [];
  let current, position = 0, table = [];
  function push(block) {
    if (!current) {
      current = {number:1, estimate:true, blocks:[]};
      pages.push(current);
    }
    const split = current.estimate && block.type==='text';
    for (const content of split ? pieces(block.content,1200) : [block.content]) {
      if (current.estimate && (position>=1200 || (position>=600 && position+content.length>1500))) {
        current = {number:current.number+1,estimate:true,blocks:[]};
        pages.push(current);
        position = 0;
      }
      current.blocks.push({...block,content});
      position += content.length;
    }
  }
  function flush() {
    if (table.length) push({type:'table', content:table.join('\n')});
    table = [];
  }
  const lines = data.replace(/^\uFEFF/,'').split(/\r?\n/);
  const marker = /^(?:<!--\s*|#{1,6}\s*|\[|[-=]+\s*)?(?:page\s*[:：#-]?\s*|第\s*|页码\s*[:：]\s*)(\d+)\s*(?:页)?\s*(?:-->|\]|[-=]+)?$/i;
  let html = false;
  for (let i=0; i<lines.length; i++) {
    const line = lines[i].trim();
    if (html || /^<table\b/i.test(line)) {
      table.push(line);
      html = !/<\/table>/i.test(line);
      if (!html) flush();
      continue;
    }
    if (line.includes('|') && (table.length || /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i+1] || ''))) {
      table.push(line);
      continue;
    }
    flush();
    if (!line) continue;
    const mark = line.match(marker);
    if (mark) {
      current = {number:Number(mark[1]), estimate:false, blocks:[]};
      pages.push(current);
      continue;
    }
    const head = line.match(/^(#{1,6})\s+(.+)$/);
    push(head ? {type:'paragraph_title', level:head[1].length,content:head[2]} : {type:'text',content:line});
  }
  flush();
  return pages;
}

function minerPages(data) {
  const doc = JSON.parse(data);
  if (!doc.is_full_document || !Array.isArray(doc.pages) ||
      doc.pages.some((p,i) => p.page_idx !== i || !Array.isArray(p.blocks)) ||
      (doc.metadata?.document?.page_count && doc.metadata.document.page_count !== doc.pages.length)) {
    throw new Error('结构化结果不完整或 PDF 页序异常');
  }
  const labels = doc.pages.map(p => {
    const values = p.blocks.filter(b => b.type === 'page_number').map(b => cleanText(b.content))
      .filter(v => /^\d{1,5}$/.test(v));
    return values.length === 1 ? Number(values[0]) : 0;
  });
  return doc.pages.map(({blocks},i) => {
    // 仅采用有相邻页佐证的原书页码，不让双页扫描、重号及前言影响 PDF 定位。
    const printed = labels[i] && [-2,-1,1,2].some(k => labels[i+k] && labels[i+k] === labels[i]+k);
    return {number:i+1, blocks, printed:printed ? labels[i] : null};
  });
}

function depth(text, base) {
  if (/^第\s*[\d一二三四五六七八九十百零]+\s*(章|篇|部分)/.test(text)) return 1;
  if (/^[一二三四五六七八九十]+、/.test(text)) return 2;
  if (/^[（(][一二三四五六七八九十]+[）)]/.test(text)) return 3;
  if (/^\d{1,2}[.、]\s*[^\d]/.test(text)) return 4;
  return Math.min(6,Math.max(1,base || 2));
}

export function passages(data, format) {
  const pdf = format === 'mineru';
  const pages = pdf ? minerPages(data) : markdownPages(data);
  const chunks = [], issues = [], path = [];
  let buffer = [], length = 0, start, end, kind, pendingTitle;
  function flush() {
    const text = buffer.join('\n').trim();
    if (text) {
      const printed = start.printed && end.printed && start.printed-end.printed === start.number-end.number;
      chunks.push({section:path.filter(Boolean), start:start.number, end:end.number,
        pageKind:pdf ? 'pdf' : start.estimate ? 'estimate' : 'marked',
        ...(printed ? {printed:[start.printed,end.printed]} : {}), kind, text});
    }
    buffer = [];
    length = 0;
  }
  function add(text,page,type) {
    for (const part of pieces(text,MAX)) {
      if (kind !== type || length+part.length+1 > MAX || length >= TARGET ||
          (start && (page.number-start.number > 2 || page.number < end.number || page.estimate !== start.estimate))) flush();
      if (!buffer.length) start = page;
      end = page;
      kind = type;
      buffer.push(part);
      length += part.length+1;
    }
  }
  for (const pg of pages) {
    let readable = false;
    const warn = reason => issues.push({page:pg.number,reason});
    for (const block of pg.blocks) {
      if (['page_number','header','footer'].includes(block.type)) continue;
      const content = cleanText(block.content);
      if (content.includes('\uFFFD')) warn('存在替换字符');
      if (block.type === 'doc_title' || block.type === 'paragraph_title') {
        if (!content) continue;
        if (content.length <= 160) {
          if (pendingTitle) add(pendingTitle.text,pendingTitle.pg,'heading');
          flush();
          const level = pdf ? depth(content,block.level) : block.level;
          path.length = level-1;
          path.push(content);
          pendingTitle = {text:content,pg};
          readable = true;
          continue;
        }
        warn('超长标题按正文处理');
      }
      const caps = (block.captions || []).map(c => cleanText(c.content)).filter(Boolean).join('\n');
      const notes = (block.footnotes || []).map(c => cleanText(c.content)).filter(Boolean).join('\n');
      if (block.type === 'table') {
        flush();
        const rows = tableRows(block.content || '');
        if (!rows.length) warn('表格无文字');
        const header = [caps,rows.shift()].filter(Boolean).join('\n');
        if (header.length > 600) warn('表头过长，续段保留前 600 字');
        let group = header;
        const repeat = header.slice(0,600);
        for (const row of rows) {
          for (const part of pieces(row,MAX-repeat.length-1)) {
            if (group.length+part.length+1>MAX) {
              add(group,pg,'table');
              flush();
              group = repeat;
            }
            group += '\n'+part;
          }
        }
        if (group) {
          add(group,pg,'table');
          flush();
          readable = true;
          pendingTitle = null;
        }
        if (notes) add(notes,pg,'footnote');
        continue;
      }
      const figure = ['image','chart'].includes(block.type);
      const text = [caps,figure && /^(images\/|data:image)/i.test(content) ? '' : content,notes].filter(Boolean).join('\n');
      if (!text) continue;
      readable = true;
      pendingTitle = null;
      add(text,pg,block.type === 'ref_text' || block.type === 'index' ? 'reference' : 'text');
    }
    if (!readable) warn('无可检索正文或图注');
  }
  if (pendingTitle) add(pendingTitle.text,pendingTitle.pg,'heading');
  flush();
  if (!chunks.length) throw new Error('无可索引文字');
  return {chunks,issues,pages:pages.length};
}
