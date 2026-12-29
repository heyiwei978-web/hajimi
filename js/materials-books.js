(() => {
  'use strict';
  const el = name=>document.getElementById('bs'+name);
  const actions = new Set();
  let catalog, epoch=0, retryAnswer=false;
  const node = (tag,text,className)=>{
    const item = document.createElement(tag);
    if (text) item.textContent=text;
    if (className) item.className=className;
    return item;
  };

  function clearResults() {
    el('Results').hidden=true;
    el('List').replaceChildren();
    el('Answer').replaceChildren();
    el('Retry').hidden=true;
    el('Status').textContent='';
  }

  function lock(message,login=false) {
    epoch++;
    for (const controller of actions) controller.abort();
    catalog=null;
    clearResults();
    el('Desk').hidden=true;
    el('Book').replaceChildren();
    el('Question').value='';
    el('Files').value='';
    el('Progress').textContent='';
    el('Manage').open=false;
    el('Gate').hidden=false;
    el('GateMessage').textContent=message;
    el('Login').hidden=!login;
    el('Refresh').hidden=!message;
  }

  async function request(action,body) {
    const controller = new AbortController();
    const generation = epoch;
    const timer = setTimeout(()=>controller.abort(),action==='book-answer' ? 62000 : 25000);
    actions.add(controller);
    try {
      const binary = body instanceof File;
      const response = await fetch('/api/materials?action='+action,{
        credentials:'same-origin',cache:'no-store',signal:controller.signal,
        method:body ? 'POST' : 'GET',
        headers:body ? {'Content-Type':binary ? 'application/octet-stream' : 'application/json','X-Hajimi-Admin':'1'} : {},
        body:body ? (binary ? body : JSON.stringify(body)) : undefined
      });
      if (response.status===401) lock('请登录管理员账户后访问私人藏书。',true);
      const result = await response.json();
      if (generation!==epoch) throw new Error();
      if (!response.ok) throw new Error(result.error || '服务暂不可用，请重试');
      return result;
    } catch (error) {
      if (controller.signal.aborted) throw new Error('请求超时，请重试');
      if (error instanceof TypeError || error instanceof SyntaxError) throw new Error('连接失败，请检查网络后重试');
      throw error;
    } finally {
      clearTimeout(timer);
      actions.delete(controller);
    }
  }

  function busy(value) {
    for (const id of ['Question','Book','Submit','AI','Retry','Files','Import']) el(id).disabled=value;
    el('Form').setAttribute('aria-busy',String(value));
  }

  const title = row=>[row.title,row.volume].filter(Boolean).join(' · ');
  const range = (from,to)=>from===to ? String(from) : from+'–'+to;
  function citation(row) {
    const pages = ({estimate:'估算页',pdf:'PDF 页',marked:'标记页'})[row.pageKind]+' '+range(row.start,row.end);
    const printed = row.printed ? '原书页 '+range(...row.printed)+' · ' : '';
    return [title(row),row.section.join(' › ') || '未标章节',printed+pages];
  }

  function showRows(rows) {
    el('List').replaceChildren();
    el('Results').hidden=false;
    el('Sources').hidden=!rows.length;
    el('AI').hidden=!rows.some(r=>!r.reviewOnly && !['heading','reference'].includes(r.kind));
    const targets = new Map();
    for (const [i,row] of rows.entries()) {
      const [book,path,pages] = citation(row);
      const details = node('details');
      const summary = node('summary');
      const label = [pages,row.kind==='table' ? '表格' : '',row.expanded.length ? '含形近字匹配' : ''].filter(Boolean);
      if (row.reviewOnly) label.push(row.kind==='table' ? '合并单元格或长行，请核对原表' : '长段分块，请核对上下文');
      summary.append(node('strong','['+(i+1)+'] '+book),node('span',path),node('span',label.join(' · '),'bs-meta'));
      details.append(summary,node('div',row.text,'bs-copy'));
      el('List').append(details);
      targets.set(row.id,{details,summary,label:'['+(i+1)+'] '+[book,path,pages].join(' · ')});
    }
    return targets;
  }

  function showAnswer(data,targets) {
    const area = el('Answer');
    area.replaceChildren();
    if (data.message) {
      area.append(node('p',data.message));
      return;
    }
    if (!data.items) {
      const hint = el('AI').hidden ? '请展开下方出处并核对原书。本次结果没有可直接摘录的段落。' :
        '展开下方出处查阅原文。使用 AI 会向已配置的服务发送问题和命中片段，可能产生费用。';
      area.append(node('p',hint,'ml-hero-lead'));
      return;
    }
    area.append(node('p','AI 选句与归类可能有误。不同来源分别列出，点击出处核对上下文。','ml-hero-lead'));
    if (data.rows.some(r=>r.reviewOnly)) area.append(node('p','标记为需核对的段落和表格未参与 AI 摘录。','ml-hero-lead'));
    for (const topic of ['适应症','禁忌症','手术方案','其他要点']) {
      const items = data.items.filter(item=>item.topic===topic);
      if (!items.length && !data.missing.includes(topic)) continue;
      area.append(node('h3',topic));
      if (!items.length) area.append(node('p','所查书籍未提及'));
      for (const item of items) {
        const target = targets.get(item.id);
        const link = node('button',target.label,'bs-cite');
        link.type='button';
        link.addEventListener('click',()=>{
          target.details.open=true;
          target.summary.focus({preventScroll:true});
          target.details.scrollIntoView({block:'start'});
        });
        area.append(node('p',item.text),link);
      }
    }
  }

  async function search(ai) {
    const question = el('Question').value.trim();
    if (!question || !catalog?.books.length) return;
    if (ai && !window.confirm('将向配置的 AI 服务发送问题及本次命中的私人藏书片段，可能按量计费。确认本次调用？')) return;
    const generation = epoch;
    if (!ai) clearResults();
    retryAnswer=ai;
    busy(true);
    el('Retry').hidden=true;
    el('Status').textContent=ai ? '正在从原文选句，请稍候…' : '正在查找相关原文…';
    try {
      const data = await request(ai ? 'book-answer' : 'book-search',{question,bookId:el('Book').value,confirmAI:ai});
      const count = new Set(data.rows.map(r=>r.bookId)).size;
      el('Status').textContent=count ? '共 '+count+' 份书卷，'+data.rows.length+' 处原文' : '本次检索未找到相关段落';
      showAnswer(data,showRows(data.rows));
    } catch (error) {
      if (generation!==epoch) return;
      el('Status').textContent=error.message;
      el('Retry').hidden=false;
    } finally {
      if (generation===epoch) busy(false);
    }
  }

  async function connect() {
    const generation = epoch;
    el('Refresh').disabled=true;
    try {
      catalog=await request('books');
      const n = catalog.books.length;
      el('Book').replaceChildren(new Option('全部书卷（'+n+' 份）',''));
      for (const row of catalog.books) el('Book').add(new Option(title(row),row.id));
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

  async function upload() {
    const generation = epoch;
    const progress = el('Progress');
    const files = new Map([...el('Files').files].filter(f=>f.webkitRelativePath.split('/').length===2).map(f=>[f.name,f]));
    if (!files.has('catalog.json')) {
      progress.textContent='请选择包含 catalog.json 的 index 文件夹。';
      return;
    }
    busy(true);
    progress.textContent='';
    try {
      const manifest = JSON.parse(await files.get('catalog.json').text());
      const hashes = new Set([...manifest.shards,...manifest.books.flatMap(b=>b.parts)]);
      const pending = [...hashes].filter(hash=>!catalog.objects.includes(hash));
      if (pending.some(hash=>!/^[0-9a-f]{64}$/.test(hash) || !files.has(hash+'.gz') || files.get(hash+'.gz').size>2097152)) {
        throw new Error('索引分片缺失或超过 2 MB，请重新构建');
      }
      const bytes = pending.reduce((n,h)=>n+files.get(h+'.gz').size,0);
      if (!window.confirm('将当前 '+catalog.books.length+' 份书目切换为 '+manifest.books.length+' 份，上传 '+pending.length+
        ' 个分片（约 '+(bytes/1e6).toFixed(2)+' MB）至私有 Blob。请确认容量与计费额度。继续？')) return;
      let done=0, stopped=false;
      const receipts = {};
      async function worker() {
        try {
          while (pending.length && !stopped) {
            const hash = pending.pop();
            const result = await request('book-part',files.get(hash+'.gz'));
            if (hash!==result.hash) throw new Error('索引校验失败，请重新构建');
            receipts[hash]=result.signature;
            progress.textContent='已上传 '+(++done)+' 个分片';
          }
        } catch (error) {
          stopped=true;
          throw error;
        }
      }
      const status = await Promise.allSettled(Array.from({length:4},worker));
      if (stopped) throw status.find(item=>item.status==='rejected').reason;
      await request('book-catalog',{catalog:manifest,revision:catalog.revision,receipts});
      clearResults();
      el('Files').value='';
      await connect();
      if (generation===epoch) progress.textContent='导入成功，共 '+catalog.books.length+' 份书卷。';
    } catch (error) {
      if (generation===epoch) progress.textContent=error instanceof SyntaxError || error instanceof TypeError ?
        '目录格式不正确，请重新选择 index 文件夹。' : error.message;
    } finally {
      if (generation===epoch) busy(false);
    }
  }

  el('Form').addEventListener('submit',event=>{event.preventDefault();search(false);});
  el('Question').addEventListener('input',clearResults);
  el('Book').addEventListener('change',clearResults);
  el('AI').addEventListener('click',()=>search(true));
  el('Retry').addEventListener('click',()=>search(retryAnswer));
  el('Refresh').addEventListener('click',connect);
  el('Import').addEventListener('click',upload);
  el('Size').addEventListener('change',()=>{el('Results').dataset.size=el('Size').value;});
  document.addEventListener('visibilitychange',async ()=>{
    if (document.hidden || !catalog) return;
    const generation=epoch;
    try {
      const res=await fetch('/api/session',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(10000)});
      const session=await res.json();
      if (generation===epoch && !session.authenticated) lock('会话已失效，请重新登录。',true);
    } catch {
      if (generation===epoch) lock('无法确认登录状态，请重新连接。');
    }
  });
  window.addEventListener('pagehide',()=>lock(''));
  window.addEventListener('pageshow',event=>{if (event.persisted) connect();});
  connect();
})();
