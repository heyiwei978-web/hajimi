(() => {
  'use strict';
  const el = name=>document.getElementById('bs'+name);
  const actions = new Set();
  let catalog, epoch=0, retryAnswer=false, searching, serial=0, autoTimer, historyTimer;
  const localOnly=document.body.hasAttribute('data-local-books');
  const node = (tag,text,className)=>{
    const item = document.createElement(tag);
    if (text) item.textContent=text;
    if (className) item.className=className;
    return item;
  };
  function button(text,onClick,cls='bs-link') {
    const b=node('button',text,cls);
    b.type='button';
    b.addEventListener('click',onClick);
    return b;
  }

  // 私人筛选和历史仅以密文保存在本浏览器。密钥只在管理员会话有效时取得。
  const prefName='hajimi.books.v1';
  const bytes=s=>Uint8Array.from(atob(s),ch=>ch.charCodeAt(0));
  let key, history=[], writeVersion=0, cleared=0;
  function storageError() {
    el('Storage').textContent='此浏览器无法恢复或保存偏好，仍可在当前页面检索。';
    el('Storage').hidden=false;
  }
  function resetVolume(id='') {
    const book=el('Book').value;
    const volumes=catalog.books.filter(b=>b.volume && (!book || book===b.title));
    el('Volume').replaceChildren(new Option('全部卷次',''));
    for (const v of volumes) el('Volume').add(new Option(book ? v.volume : title(v),v.id));
    el('Volume').value=volumes.some(b=>b.id===id) ? id : '';
    el('Volume').disabled=!volumes.length;
  }
  function filters() {
    return {book:el('Book').value,volume:el('Volume').value,chapter:el('Chapter').value.trim()};
  }
  function applyFilters(saved={}) {
    el('Book').value=catalog.books.some(b=>b.title===saved.book) ? saved.book : '';
    resetVolume(saved.volume);
    el('Chapter').value=typeof saved.chapter==='string' ? saved.chapter.slice(0,160) : '';
  }
  async function save() {
    if (!key || !catalog) return;
    const version=++writeVersion;
    try {
      const data=new TextEncoder().encode(JSON.stringify({filters:filters(),history,size:el('Size').value}));
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,data);
      if (version===writeVersion) localStorage.setItem(prefName,btoa(String.fromCharCode(...iv,...new Uint8Array(encrypted))));
    } catch {
      if (version===writeVersion) storageError();
    }
  }
  async function restore(secret,generation) {
    if (!secret) return;
    const revision=cleared;
    try {
      const k=await crypto.subtle.importKey('raw',bytes(secret),'AES-GCM',false,['encrypt','decrypt']);
      if (generation!==epoch) return;
      key=k;
      const encoded=localStorage.getItem(prefName);
      if (!encoded) return;
      const packed=bytes(encoded);
      const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:packed.slice(0,12)},key,packed.slice(12));
      if (generation!==epoch || revision!==cleared) return;
      const saved=JSON.parse(new TextDecoder().decode(plain));
      applyFilters(saved.filters);
      history=saved.history.slice(0,8);
      if (['18','20','22'].includes(saved.size)) {
        el('Size').value=saved.size;
        el('Results').dataset.size=saved.size;
      }
      showHistory();
    } catch {
      if (generation===epoch) storageError();
    }
  }
  function showHistory() {
    el('History').hidden=!history.length;
    el('Recent').replaceChildren();
    for (const entry of history) {
      const b=button(entry.question,()=>{
        if (el('Question').disabled) return;
        applyFilters(entry);
        el('Question').value=entry.question;
        search(false);
      },'bs-chip');
      b.title=entry.question;
      el('Recent').append(b);
    }
  }
  function remember(question) {
    history=[{question,...filters()},...history.filter(h=>h.question!==question)].slice(0,8);
    showHistory();
    save();
  }
  function clearResults() {
    clearFigures();
    clearTimeout(autoTimer);
    clearTimeout(historyTimer);
    serial++;
    searching?.abort();
    el('Import').disabled=false;
    el('Form').setAttribute('aria-busy','false');
    el('Results').hidden=true;
    el('List').replaceChildren();
    el('Jump').replaceChildren();
    el('Answer').replaceChildren();
    el('Retry').hidden=true;
    el('Status').textContent='';
  }

  function lock(message,login=false) {
    epoch++;
    for (const controller of actions) controller.abort();
    catalog=key=null;
    history=[];
    writeVersion++;
    showHistory();
    clearResults();
    el('Desk').hidden=true;
    for (const name of ['Book','Volume','Chapters']) el(name).replaceChildren();
    for (const name of ['Chapter','Question','Files']) el(name).value='';
    el('Progress').textContent='';
    el('Storage').hidden=true;
    el('Manage').open=false;
    el('Recheck').checked=false;
    el('Gate').hidden=false;
    el('GateMessage').textContent=message;
    el('Login').hidden=!login;
    el('Refresh').hidden=!message;
  }

  async function readAnswer(response,onItem,generation) {
    const reader=response.body.getReader();
    const decoder=new TextDecoder();
    let data,buffer='',ended=false;
    try {
      for (;;) {
        const {done,value}=await reader.read();
        if (generation!==epoch) throw new Error();
        buffer+=decoder.decode(value,{stream:!done});
        const lines=buffer.split('\n');
        buffer=lines.pop();
        for (const line of lines) {
          if (!line.trim()) continue;
          const event=JSON.parse(line);
          if (ended || event.type==='error') throw new Error('AI 摘录中断，未完成的回答已撤回，请重试。');
          if (event.type==='sources' && !data) {
            data={rows:event.rows,items:[],missing:[]};
          } else if (event.type==='item' && data) {
            data.items.push(event.item);
            onItem(data);
          } else if (event.type==='done' && data) {
            data.missing=event.missing;
            ended=true;
          } else throw new Error('摘录格式异常，请重试。');
        }
        if (done) break;
      }
      if (!ended || buffer.trim()) throw new Error('AI 摘录中断，请重试。');
      return data;
    } finally {
      reader.releaseLock();
    }
  }

  async function request(action,body,onItem,figure=false) {
    const controller = new AbortController();
    if (action==='book-search') searching=controller;
    const generation = epoch;
    const limits={'book-part':120000,'book-check':75000,'book-catalog':90000,'book-answer':62000};
    const timer = setTimeout(()=>controller.abort(),limits[action] || 25000);
    let status=0;
    actions.add(controller);
    try {
      const binary = body instanceof File;
      const response = await fetch('/api/materials?action='+action,{
        credentials:'same-origin',cache:'no-store',signal:controller.signal,
        method:body ? 'POST' : 'GET',
        headers:body ? {'Content-Type':binary ? 'application/octet-stream' : 'application/json','X-Hajimi-Admin':'1',
          ...(figure ? {'X-Book-Figure':'1'} : {})} : {},
        body:body ? (binary ? body : JSON.stringify(body)) : undefined
      });
      if (generation!==epoch) throw new Error();
      status=response.status;
      if (status===401) lock('请登录管理员账户后访问私人藏书。',true);
      if (onItem && response.ok && response.headers.get('content-type')?.includes('application/x-ndjson')) {
        return await readAnswer(response,onItem,generation);
      }
      const result = await response.json();
      if (generation!==epoch) throw new Error();
      if (!response.ok) throw new Error(result.error || '服务暂不可用，请重试');
      return result;
    } catch (error) {
      const failure=controller.signal.aborted ? new Error('请求超时，请重试') :
        error instanceof TypeError || error instanceof SyntaxError ? new Error('连接失败，请检查网络后重试') : error;
      if (generation===epoch && (status===0 || status===408 || status>=500 ||
          (status<300 && (controller.signal.aborted || error instanceof SyntaxError || error instanceof TypeError)))) {
        failure.retryable=true;
      }
      throw failure;
    } finally {
      if (searching===controller) searching=null;
      clearTimeout(timer);
      actions.delete(controller);
    }
  }

  function busy(value) {
    for (const id of ['Question','Book','Chapter','Reset','Submit','Clear','AI','Retry','Files','Import','Recheck']) el(id).disabled=value;
    el('Volume').disabled=value || el('Volume').options.length<=1;
    el('Form').setAttribute('aria-busy',String(value));
  }
  const title = row=>[row.title,row.volume].filter(Boolean).join(' · ');
  const range = (from,to)=>from===to ? String(from) : from+'–'+to;
  function citation(row) {
    const pages = ({estimate:'估算页',pdf:'PDF 页',marked:'标记页'})[row.pageKind]+' '+range(row.start,row.end);
    const printed = row.printed ? '原书页 '+range(...row.printed)+' · ' : '';
    return [title(row),row.section.join(' › ') || '未标章节',printed+pages];
  }

  function highlight(target,text,marks=[],from=0,to=text.length) {
    let pos=from;
    for (const [start,end,fuzzy] of marks) {
      if (end<=pos || start>=to) continue;
      if (start>pos) target.append(text.slice(pos,start));
      const mark=node('mark',text.slice(Math.max(start,pos),Math.min(end,to)),fuzzy ? 'bs-fuzzy' : '');
      if (fuzzy) mark.title='形近字模糊匹配，保留 OCR 原字';
      target.append(mark);
      pos=end;
    }
    if (pos<to) target.append(text.slice(pos,to));
  }
  // 只为进入视野的插图取图。同一轮检索中复用已验证的图，换结果或退出时撤销所有临时地址。
  const pictures=new Map(), viewer=el('Viewer');
  let observer, pictureController=new AbortController(), viewing, zoom=1;
  function resetViewer() {
    viewing=null;
    el('ViewImage').removeAttribute('src');
    el('ViewImage').alt='';
    el('ViewTitle').textContent='';
    el('ViewCaption').textContent='';
  }
  function clearFigures() {
    observer?.disconnect();
    pictureController.abort();
    pictureController=new AbortController();
    if (viewer.open) viewer.close();
    resetViewer();
    for (const item of pictures.values()) if (item.url) URL.revokeObjectURL(item.url);
    pictures.clear();
  }
  async function loadPicture(path,signal) {
    const res=await fetch(path,{
      credentials:'same-origin',cache:'no-store',redirect:'error',
      signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])
    });
    if (!signal.aborted && res.status===401) lock('会话已失效，请重新登录。',true);
    if (!res.ok || res.headers.get('content-type')?.split(';')[0]!=='image/webp') throw new Error();
    const blob=await res.blob();
    signal.throwIfAborted();
    const url=URL.createObjectURL(blob);
    pictures.get(path).url=url;
    return url;
  }
  function getPicture(item) {
    // 卡片刚进入视野时就可能被点击。相同节点只解码一次，避免重写 src 中断前一次解码。
    item.loading ??= decodePicture(item).then(url=>{
      if (!url) item.loading=null;
      return url;
    });
    return item.loading;
  }
  async function decodePicture(item) {
    const {path,img,state}=item;
    const {signal}=pictureController;
    state.textContent='正在加载…';
    if (!pictures.has(path)) pictures.set(path,{request:loadPicture(path,signal)});
    const record=pictures.get(path);
    try {
      const url=await record.request;
      signal.throwIfAborted();
      img.src=url;
      await img.decode();
      signal.throwIfAborted();
      img.hidden=false;
      state.hidden=true;
      return url;
    } catch {
      if (!signal.aborted) {
        if (pictures.get(path)===record) {
          if (record.url) URL.revokeObjectURL(record.url);
          pictures.delete(path);
        }
        img.hidden=true;
        state.hidden=false;
        state.textContent='加载失败，点击重试';
      }
    }
  }
  function scalePicture(value) {
    const stage=el('ViewStage');
    zoom=Math.max(1,Math.min(4,value));
    stage.dataset.zoom=String(zoom);
    el('ZoomFit').textContent=zoom*100+'%';
    el('ZoomIn').disabled=zoom===4;
    el('ZoomOut').disabled=zoom===1;
    stage.scrollLeft=(stage.scrollWidth-stage.clientWidth)/2;
    stage.scrollTop=(stage.scrollHeight-stage.clientHeight)/2;
  }
  async function viewPicture(items,index) {
    if (index<0 || index>=items.length) return;
    const current=viewing={items,index};
    const item=items[index];
    const img=el('ViewImage');
    img.removeAttribute('src');
    img.alt='';
    img.hidden=true;
    el('ViewTitle').textContent=item.book+' · '+(index+1)+' / '+items.length;
    el('ViewCaption').textContent='正在加载…';
    el('Prev').disabled=index===0;
    el('Next').disabled=index===items.length-1;
    if (!viewer.open) viewer.showModal();
    scalePicture(1);
    // 放大可能复用先前取回的缩略图。重新确认会话，避免在其他页面退出后仍可打开。
    if (pictures.get(item.path)?.url) {
      await verifySession();
      if (current!==viewing || !viewer.open) return;
    }
    const url=await getPicture(item);
    if (current!==viewing || !viewer.open) return;
    if (!url) {
      el('ViewCaption').textContent='加载失败，请关闭后点击插图重试。';
      return;
    }
    img.src=url;
    img.alt=item.caption || item.label;
    img.hidden=false;
    el('ViewCaption').textContent=[item.label,item.caption].filter(Boolean).join('　');
  }
  function stepPicture(n) {
    if (viewing) viewPicture(viewing.items,viewing.index+n);
  }
  el('ViewerClose').addEventListener('click',()=>viewer.close());
  viewer.addEventListener('close',()=>{if (!viewer.open) resetViewer();});
  viewer.addEventListener('click',event=>{if (event.target===viewer) viewer.close();});
  viewer.addEventListener('keydown',event=>{
    if (zoom!==1 || !['ArrowLeft','ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    stepPicture(event.key==='ArrowLeft' ? -1 : 1);
  });
  el('Prev').addEventListener('click',()=>stepPicture(-1));
  el('Next').addEventListener('click',()=>stepPicture(1));
  el('ZoomIn').addEventListener('click',()=>scalePicture(zoom+1));
  el('ZoomOut').addEventListener('click',()=>scalePicture(zoom-1));
  el('ZoomFit').addEventListener('click',()=>scalePicture(1));
  el('ViewImage').addEventListener('click',()=>scalePicture(zoom===1 ? 2 : 1));

  function addFigures(group,row,book) {
    if (!row.figures?.length || localOnly) return;
    const strip=node('div','','bs-figures');
    const track=node('div','','bs-figure-track');
    const items=[];
    const buttons=new Map();
    for (const {page,part,slot,caption,match} of row.figures) {
      const kind=match==='reference' ? '图号匹配' : match==='page' ? '同页插图' : '其他页插图';
      const label=kind+' · PDF 页 '+page;
      const path='/api/materials?'+new URLSearchParams({action:'book-figure',bookId:row.bookId,part,slot,page});
      const img=node('img');
      img.hidden=true;
      img.alt=caption || label;
      const state=node('span','加载插图…','bs-figure-state');
      const index=items.push({book,label,caption,path,img,state})-1;
      const card=button('',()=>viewPicture(items,index),'bs-figure');
      card.setAttribute('aria-label','放大查看 '+label+' '+(caption || '第 '+(index+1)+' 张'));
      card.setAttribute('aria-haspopup','dialog');
      const frame=node('span','','bs-figure-frame');
      frame.append(img,state);
      card.append(frame,node('span',label,'bs-meta'));
      if (caption) card.append(node('span',caption,'bs-figure-caption'));
      buttons.set(card,items[index]);
      track.append(card);
    }
    strip.append(node('span',items.length+' 张插图 · 点击放大'+(items.length>1 ? '，可左右浏览' : ''),'bs-figure-hint'),track);
    group.append(strip);
    for (const [card,item] of buttons) {
      if (!observer) getPicture(item);
      else {
        card.addEventListener('bs-load',()=>getPicture(item),{once:true});
        observer.observe(card);
      }
    }
  }

  function addSource(group,row,index,targets) {
    const [book,path,pages]=citation(row);
    const marks=row.marks || {};
    const fuzzy=Object.values(marks).some(ranges=>ranges.some(m=>m[2]));
    const details=node('details');
    const summary=node('summary');
    const heading=node('strong');
    highlight(heading,path,marks.section);
    const info=node('span',[(row.volume || ''),pages,row.kind==='table' ? '表格' : ''].filter(Boolean).join(' · '),'bs-meta');
    const text=node('div','','bs-copy');
    const preview=node('span','','bs-excerpt');
    const start=Math.max(0,(marks.text?.[0]?.[0] || 0)-28);
    const end=Math.min(row.text.length,start+116);
    if (start>0) preview.append('…');
    highlight(preview,row.text,marks.text,start,end);
    if (end<row.text.length) preview.append('…');
    summary.append(heading,info);
    if (fuzzy) summary.append(node('span','形近字模糊匹配 · 保留原字','bs-warning'));
    if (row.reviewOnly) summary.append(node('span',row.kind==='table' ? '合并单元格或长行，请核对原表' : '长段分块，请核对上下文','bs-warning'));
    summary.append(preview);
    details.append(summary,text);
    details.addEventListener('toggle',()=>{
      if (details.open && !text.hasChildNodes()) highlight(text,row.text,marks.text);
    });
    group.append(details);
    addFigures(group,row,book);
    targets.set(row.id,{details,summary,book,label:'['+index+'] '+[book,path,pages].join(' · ')});
  }
  function showRows(rows) {
    clearFigures();
    if ('IntersectionObserver' in window) observer=new IntersectionObserver(entries=>{
      for (const {target,isIntersecting} of entries) {
        if (!isIntersecting || !target.isConnected) continue;
        observer.unobserve(target);
        target.dispatchEvent(new Event('bs-load'));
      }
    },{rootMargin:'120px 0px'});
    el('List').replaceChildren();
    el('Jump').replaceChildren();
    el('Results').hidden=false;
    el('Sources').hidden=!rows.length;
    el('AI').hidden=localOnly || !rows.some(r=>!r.reviewOnly && !['heading','reference'].includes(r.kind));
    const targets=new Map(), groups=new Map(), chapters=new Set();
    for (const row of rows) {
      if (!groups.has(row.title)) groups.set(row.title,[]);
      groups.get(row.title).push(row);
      for (const part of row.section) if (part && part.length<=160) chapters.add(part);
    }
    if (!el('Chapter').value) el('Chapters').replaceChildren(...[...chapters].map(s=>new Option(s,s)));
    for (const [name,matches] of groups) {
      const group=node('article','','bs-group');
      const heading=node('h3');
      heading.tabIndex=-1;
      highlight(heading,name,matches[0].marks?.title);
      const label=node('header');
      label.append(heading,node('span',matches.length+' 处','bs-meta'));
      group.append(label);
      if (groups.size>1) el('Jump').append(button(name,()=>{
        heading.focus({preventScroll:true});
        group.scrollIntoView({block:'start'});
      },'bs-chip'));
      const ids=[...new Set(matches.map(r=>r.bookId))];
      for (const id of ids) {
        for (const row of matches.filter(r=>r.bookId===id)) addSource(group,row,targets.size+1,targets);
      }
      el('List').append(group);
    }
    return targets;
  }
  function showAnswer(data,targets,partial=false) {
    const area=el('Answer');
    area.replaceChildren();
    el('AnswerTitle').textContent=partial ? '正在逐条核对出处…' : !data.rows.length ? '检索建议' : data.items ? '原文摘录' : '回答';
    if (!data.rows.length) {
      area.append(node('p','所查书籍未提及'),node('p','试试换一种说法、去掉分型，或只查病名。也可以放宽书卷与章节筛选。','ml-hero-lead'));
      const q=el('Question').value.trim();
      const shorter=q.replace(/\b(?:Garden|Sanders|AO|Neer|Pipkin)\s*[-\wⅠ-Ⅹⅰ-ⅹ/]*\s*型?/ig,' ')
        .split(/手术|分型|适应[证症]|禁忌[证症]|指征|时机|诊断|治疗|[，,？?]/)[0].trim();
      if (shorter && shorter!==q) area.append(button('只查“'+shorter+'”',()=>{el('Question').value=shorter;search(false);}));
      if (Object.values(filters()).some(Boolean)) area.append(button('取消筛选并重查',()=>{applyFilters();save();search(false);}));
      return;
    }
    if (data.message) {
      area.append(node('p',data.message));
      return;
    }
    if (!data.items) {
      const hint = localOnly ? '点击下方出处展开原文。本机检索不会调用 AI。' :
        el('AI').hidden ? '请展开出处核对原书，当前结果没有可直接摘录的段落。' :
        '点击出处展开原文。使用 AI 整理会发送问题与可摘录的片段，可能产生费用。';
      area.append(node('p',hint,'ml-hero-lead'));
      return;
    }
    area.append(node('p','不同来源并列展示。AI 选句或归类可能有误，请点击出处核对上下文。','ml-hero-lead'));
    if (data.rows.some(r=>r.reviewOnly)) area.append(node('p','标记为需核对的段落和表格未参与 AI 摘录。','ml-hero-lead'));
    for (const topic of ['适应症','禁忌症','手术方案','其他要点']) {
      const items=data.items.filter(item=>item.topic===topic);
      if (!items.length && !data.missing.includes(topic)) continue;
      area.append(node('h3',topic));
      if (!items.length) area.append(node('p','所查书籍未提及'));
      const books=new Map();
      for (const item of items) {
        const target=targets.get(item.id);
        if (!target) throw new Error('出处已更新，请重新检索。');
        if (!books.has(target.book)) {
          const section=node('section','','bs-quote');
          section.append(node('h4',target.book));
          books.set(target.book,section);
          area.append(section);
        }
        const link=button(target.label,()=>{
          target.details.open=true;
          target.summary.focus({preventScroll:true});
          target.details.scrollIntoView({block:'start'});
        },'bs-cite');
        books.get(target.book).append(node('p',item.text),link);
      }
    }
  }

  async function search(ai,automatic=false,started=performance.now(),revision=cleared) {
    const question=el('Question').value.trim();
    if (!question || !catalog?.books.length || el('Question').disabled) return;
    if (ai && !window.confirm('将向配置的 AI 服务发送问题及可摘录的私人藏书片段，可能按量计费。原文可能含图注，不发送插图文件。确认本次调用？')) return;
    const generation=epoch;
    if (!ai) clearResults();
    const ticket=serial;
    const {book,volume,chapter}=filters();
    const bookIds=book ? catalog.books.filter(b=>b.title===book).map(b=>b.id) : [];
    const params={question,bookId:volume,bookIds,chapter,confirmAI:ai,stream:ai};
    retryAnswer=ai;
    if (ai) busy(true);
    else {
      el('Import').disabled=true;
      el('Form').setAttribute('aria-busy','true');
    }
    el('Retry').hidden=true;
    el('Status').textContent=ai ? '正在从原文选句，请稍候…' : '正在检索…';
    let targets;
    try {
      const data=await request(ai ? 'book-answer' : 'book-search',params,partial=>{
        if (ticket!==serial) return;
        targets ??= showRows(partial.rows);
        showAnswer(partial,targets,true);
        el('Status').textContent='已核对 '+partial.items.length+' 条摘录，仍在整理…';
      });
      if (ticket!==serial || generation!==epoch) return;
      targets ??= showRows(data.rows);
      showAnswer(data,targets);
      const count=new Set(data.rows.map(r=>r.title)).size;
      const label=count ? count+' 种书 · '+data.rows.length+' 处原文' : '未找到相关原文';
      el('Status').textContent=label;
      if (!ai) requestAnimationFrame(()=>{
        if (ticket===serial && generation===epoch && !el('Question').disabled) {
          el('Status').textContent=label+' · '+Math.round(performance.now()-started)+' ms';
        }
      });
      if (!ai && revision===cleared) {
        if (automatic) historyTimer=setTimeout(()=>remember(question),1200);
        else remember(question);
      }
      if (!ai && !automatic && matchMedia('(max-width: 680px)').matches) {
        el('Question').blur();
        el('Results').scrollIntoView({block:'start'});
      }
    } catch (error) {
      if (ticket!==serial || generation!==epoch) return;
      if (ai) {
        el('AnswerTitle').textContent='回答未完成';
        el('Answer').replaceChildren(node('p','未完成的摘录已撤回，请核对下方原文或重试。','ml-hero-lead'));
      }
      el('Status').textContent=error.message;
      el('Retry').hidden=false;
    } finally {
      if (generation===epoch && ticket===serial) busy(false);
    }
  }

  async function connect() {
    const generation=epoch;
    el('Refresh').disabled=true;
    try {
      const data=await request('books');
      if (generation!==epoch) return;
      const {preferences,...payload}=data;
      catalog=payload;
      const n=catalog.books.length;
      const names=[...new Set(catalog.books.map(b=>b.title))];
      el('Book').replaceChildren(new Option('全部书名（'+n+' 份）',''));
      for (const name of names) el('Book').add(new Option(name,name));
      applyFilters();
      await restore(preferences,generation);
      if (generation!==epoch) return;
      el('Gate').hidden=true;
      el('Desk').hidden=false;
      busy(false);
      if (!n) {
        el('Status').textContent='尚无藏书，请先导入私有索引。';
        el('Manage').open=true;
        el('Submit').disabled=true;
      }
    } catch (error) {
      if (generation===epoch) lock(error.message);
    } finally {
      el('Refresh').disabled=false;
    }
  }

  async function transferParts(pending,files,generation,progress,figures) {
    const receipts={},missing=[];
    let checked=0,reused=0,sent=0,failed;
    function active() {
      if (generation!==epoch || failed) throw failed || new Error('会话已变更');
    }
    async function pause(attempt,label) {
      active();
      progress.textContent=label+'，稍后重新核验（第 '+(attempt+1)+' 次）';
      await new Promise(resolve=>setTimeout(resolve,1500*(attempt+1)));
      active();
    }
    // 核验失败不代表分片缺失。每个散列必须恰好对应一份有效回执或明确的缺失结果。
    async function check(hashes) {
      for (let attempt=0;;attempt++) {
        active();
        try {
          const result=await request('book-check',{hashes},null,figures.has(hashes[0]));
          active();
          const {receipts:existing,missing:absent}=result;
          const returned=[...Object.keys(existing),...absent];
          if (returned.length!==hashes.length || !hashes.every(h=>returned.includes(h)) ||
              Object.values(existing).some(value=>!validReceipt(value))) throw new Error('核验结果不完整，请重试');
          Object.assign(receipts,existing);
          reused+=Object.keys(existing).length;
          return absent;
        } catch (error) {
          if (!error.retryable || attempt>=2) throw error;
          await pause(attempt,'核验连接中断');
        }
      }
    }
    function validReceipt(value) {
      return typeof value==='string' && /^[a-zA-Z0-9_-]{43}$/.test(value);
    }
    async function send(hash) {
      const file=files.get(hash+'.gz');
      const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
      const hex=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
      if (hash!==hex) throw new Error('本地分片校验失败，请重新构建');
      for (let attempt=0;;attempt++) {
        active();
        try {
          const result=await request('book-part',file,null,figures.has(hash));
          active();
          if (hash!==result.hash || !validReceipt(result.signature)) throw new Error('上传回执校验失败');
          receipts[hash]=result.signature;
          sent++;
          break;
        } catch (error) {
          if (!error.retryable) throw error;
          // 超时可能仅丢失了响应。先找回回执，仅在服务端明确缺失时重传。
          await pause(attempt,'上传响应中断');
          if (!(await check([hash])).length) break;
          if (attempt>=2) throw error;
        }
      }
      progress.textContent='分片就绪 '+(sent+reused)+' / '+pending.length+'，核验找回 '+reused+'，上传确认 '+sent;
    }
    // 等当前批次收尾再解除按钮锁，任一分片失败后不再派发新任务。
    async function worker() {
      try {
        while (missing.length && !failed) await send(missing.pop());
      } catch (error) {
        failed ||= error;
      }
    }
    // 文字和图片分开核验，断点补传必须沿用同一存储目录和回执用途。
    for (const group of [pending.filter(h=>!figures.has(h)),pending.filter(h=>figures.has(h))]) {
      for (let i=0;i<group.length;i+=8) {
        progress.textContent='核验分片 '+checked+' / '+pending.length+'，已复用 '+reused;
        const batch=group.slice(i,i+8);
        missing.push(...await check(batch));
        checked+=batch.length;
      }
    }
    await Promise.all([worker(),worker()]);
    active();
    if (Object.keys(receipts).length!==pending.length) throw new Error('分片未齐，请重试');
    return {receipts,sent,reused};
  }

  async function upload() {
    const generation=epoch;
    const progress=el('Progress');
    const files=new Map([...el('Files').files].filter(f=>f.webkitRelativePath.split('/').length===2).map(f=>[f.name,f]));
    if (!files.has('catalog.json')) {
      progress.textContent='请选择包含 catalog.json 的 index 文件夹。';
      return;
    }
    busy(true);
    let committing=false;
    try {
      const manifest=JSON.parse(await files.get('catalog.json').text());
      if (generation!==epoch) return;
      if (manifest.schema!==1 || !manifest.books?.length || manifest.books.length>100 ||
          !Array.isArray(manifest.shards) || manifest.shards.length!==128) throw new Error('索引目录格式不正确');
      const figures=new Set(manifest.books.flatMap(b=>b.figures || []));
      const hashes=new Set([...manifest.shards,...manifest.books.flatMap(b=>b.parts),...figures]);
      const present=new Set(catalog.objects);
      const pending=[...hashes].filter(hash=>!present.has(hash) || (el('Recheck').checked && figures.has(hash)));
      if (pending.some(hash=>typeof hash!=='string' || !/^[0-9a-f]{64}$/.test(hash) ||
          !files.has(hash+'.gz') || files.get(hash+'.gz').size>2097152)) {
        throw new Error('索引分片缺失或超过 2 MB，请重新构建');
      }
      const bytes=pending.reduce((n,h)=>n+files.get(h+'.gz').size,0);
      if (!window.confirm('将当前 '+catalog.books.length+' 份书目切换为 '+manifest.books.length+' 份。待核验 '+pending.length+
        ' 个分片，合计 '+(bytes/1e6).toFixed(2)+' MB。新目录含 '+figures.size+' 个插图包。只向私有 Blob 补传缺失分片，重试可能增加流量。请确认容量与计费额度。继续？')) return;
      const {receipts,reused,sent}=await transferParts(pending,files,generation,progress,figures);
      if (generation!==epoch) return;
      committing=true;
      progress.textContent='分片全部就绪，正在切换书目…';
      await request('book-catalog',{catalog:manifest,revision:catalog.revision,receipts});
      if (generation!==epoch) return;
      clearResults();
      el('Files').value='';
      el('Recheck').checked=false;
      await connect();
      if (generation!==epoch) return;
      if (catalog.books.length!==manifest.books.length || catalog.objects.length!==hashes.size ||
          catalog.objects.some(h=>!hashes.has(h)) || catalog.books.some((b,i)=>b.id!==manifest.books[i].id)) {
        progress.textContent='书目已发生变化，请刷新核对。';
        return;
      }
      progress.textContent='导入成功，共 '+catalog.books.length+' 份书卷。核验找回 '+reused+' 个分片，上传确认 '+sent+' 个。';
    } catch (error) {
      if (generation!==epoch) return;
      const message=error instanceof SyntaxError || error instanceof TypeError ?
        '目录格式不正确，请重新选择 index 文件夹。' : error.message;
      progress.textContent=committing ? '请刷新核对书目，避免重复提交。'+message :
        '导入未完成。'+message+' 可选择同一文件夹重新核对并续传。';
    } finally {
      if (generation===epoch) {
        busy(false);
        if (!catalog?.books.length) el('Submit').disabled=true;
      }
    }
  }

  el('Form').addEventListener('submit',event=>{event.preventDefault();search(false);});
  function typing(event) {
    const started=performance.now(), revision=cleared;
    clearResults();
    if (!event.isComposing && el('Question').value.trim().length>=2) autoTimer=setTimeout(()=>search(false,true,started,revision),60);
  }
  el('Question').addEventListener('input',typing);
  el('Question').addEventListener('compositionend',typing);
  function filterChanged(event={}) {
    typing(event);
    if (!event.isComposing) save();
  }
  el('Book').addEventListener('change',()=>{resetVolume();filterChanged();});
  el('Volume').addEventListener('change',filterChanged);
  el('Chapter').addEventListener('input',filterChanged);
  el('Chapter').addEventListener('compositionend',filterChanged);
  el('Reset').addEventListener('click',()=>{applyFilters();filterChanged();});
  function forgetHistory() {
    clearTimeout(historyTimer);
    history=[];
    cleared++;
    writeVersion++;
    showHistory();
  }
  window.addEventListener('storage',event=>{
    if (event.key===null || (event.key===prefName && event.newValue===null)) forgetHistory();
  });
  el('Clear').addEventListener('click',()=>{
    if (!window.confirm('清空此浏览器中的检索历史？书卷筛选和阅读字号将保留。')) return;
    forgetHistory();
    try { localStorage.removeItem(prefName); } catch { storageError(); }
    save();
  });
  el('AI').addEventListener('click',()=>search(true));
  el('Retry').addEventListener('click',()=>search(retryAnswer));
  el('Refresh').addEventListener('click',connect);
  el('Import').addEventListener('click',upload);
  el('Size').addEventListener('change',()=>{el('Results').dataset.size=el('Size').value;save();});
  async function verifySession() {
    const generation=epoch;
    try {
      const res=await fetch('/api/session',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(10000)});
      const session=await res.json();
      if (generation===epoch && (!res.ok || !session.authenticated)) lock('会话已失效，请重新登录。',true);
    } catch {
      if (generation===epoch) lock('无法确认登录状态，请重新连接。');
    }
  }
  document.addEventListener('visibilitychange',()=>{
    if (!document.hidden && catalog) verifySession();
  });
  window.addEventListener('pagehide',()=>lock(''));
  window.addEventListener('pageshow',event=>{if (event.persisted) connect();});
  connect();
})();
