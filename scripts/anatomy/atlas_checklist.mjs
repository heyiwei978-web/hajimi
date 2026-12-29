// Local reviewer. Data only, no edits, no third-party requests and no state stored.
const el = id => document.getElementById(id);
const size = 24;
function element(name, text, cls) {
  const node = document.createElement(name);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function jump(title, path, primary) {
  if (!/^\/anatomy\?[A-Za-z0-9&=~_-]+$/.test(path)) throw new Error('Invalid atlas link');
  const link = element('a',title,primary?'action':'');
  link.href = path;
  link.target = '_blank';
  link.rel = 'noopener';
  return link;
}
function entry([group,version,area,title,id,related,value,detail,url,origin]) {
  const article = element('article');
  const source = element('div'), topic = element('div'), finding = element('div');
  source.append(element('strong',area),element('small',version));
  topic.append(element('h3',title),element('small',group),
    element('small',[id,related].filter(Boolean).join(' / '),'codes'));
  finding.append(element('strong',value,'metric'),element('p',detail),element('small',origin,'codes'));
  const actions = element('div','','actions');
  if (url) {
    const contact = url.includes('&contact=');
    actions.append(jump(contact?'看交会 ↗':'看结构 ↗',url,true));
    if (!contact && related && url.includes('structure=')) {
      const mirror = related.startsWith('L-');
      const target = mirror?'leftleg':related.startsWith('FMA') || related.startsWith('BP3-')?'whole':'leg';
      if (!related.startsWith('FJ')) {
        actions.append(jump(mirror?'看镜像 ↗':'看关联项 ↗','/anatomy?atlas='+target+'&structure='+related,false));
      }
    }
  } else {
    actions.append(element('small','仅记录'));
  }
  article.append(source,topic,finding,actions);
  return article;
}
async function start() {
  const response = await fetch('/review-list.json');
  if (!response.ok) throw new Error('Local index unavailable');
  const {rows,groups} = await response.json();
  const quick = new Map();
  let page = 0, selected = rows;
  const filters = [el('group'),el('version'),el('area')];
  for (const [i,field] of filters.entries()) {
    const values = [...new Set(rows.map(row => row[i]))];
    if (i === 2) values.sort((a,b) => a.localeCompare(b,'zh-CN'));
    for (const name of values) field.add(new Option(name + (i===0?' · '+groups[name]:''),name));
    field.addEventListener('change',filter);
  }
  function render() {
    const pages = Math.ceil(selected.length/size);
    const fragment = document.createDocumentFragment();
    for (const row of selected.slice(page*size,(page+1)*size)) fragment.append(entry(row));
    if (!pages) fragment.append(element('p','没有匹配记录。可更换关键词或清空筛选。','empty'));
    el('rows').replaceChildren(fragment);
    el('total').textContent = selected.length.toLocaleString('zh-CN') + ' / ' + rows.length.toLocaleString('zh-CN') + ' 条';
    el('number').textContent = '第 ' + (pages?page+1:0) + ' / ' + pages + ' 页';
    el('prev').disabled = page === 0;
    el('next').disabled = page+1 >= pages;
    for (const [group,button] of quick) button.setAttribute('aria-pressed',String(filters[0].value===group));
  }
  function filter() {
    page = 0;
    const terms = el('query').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    selected = rows.filter(row => filters.every((field,i) => !field.value || row[i]===field.value) &&
      terms.every(word => row.slice(0,8).join(' ').toLowerCase().includes(word)));
    render();
  }
  function reset(group) {
    for (const field of filters) field.value = '';
    el('query').value = '';
    el('group').value = group;
    filter();
  }
  for (const group of ['既有位移超 10 mm','管道缺段','缺端点','专项距离超 2 mm','管道异类交会','单侧名与分组']) {
    if (!groups[group]) continue;
    const button = element('button',group+' · '+groups[group]);
    button.type = 'button';
    button.onclick = () => reset(el('group').value === group ? '' : group);
    quick.set(group,button);
    el('quick').append(button);
  }
  // Blurring a search field can scroll a link or button out from under the
  // pointer before mouseup. Leave keyboard focus and native select menus alone.
  document.addEventListener('mousedown', event => {
    if (event.button === 0 && document.activeElement === el('query') && event.target.closest('a,button')) {
      event.preventDefault();
    }
  });
  el('query').oninput = filter;
  el('reset').onclick = () => reset('');
  for (const [key,step] of [['prev',-1],['next',1]]) el(key).onclick = () => {
    page += step;
    render();
    el('result').focus({preventScroll:true});
    el('result').scrollIntoView({block:'start'});
  };
  render();
}
start().catch(() => { el('total').textContent = '清单读取失败，请核对本机审核包。'; });
