(() => {
  'use strict';
  const get = id => document.getElementById(id);
  const notice = get('dxNotice');
  const data = window.HAJIMI_DISEASES;
  if (!data || !Array.isArray(data.entries) || !Array.isArray(data.categories)) {
    notice.textContent = '病种目录加载失败，请刷新页面或返回临床。';
    return;
  }
  const {entries, categories} = data;

  function node(tag, text, className) {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  const sizes = document.querySelectorAll('.dx-size button');
  function resize(size) {
    if (!['18', '20', '22'].includes(size)) return;
    get('diseaseMain').dataset.size = size;
    for (const button of sizes) button.setAttribute('aria-pressed', String(button.dataset.size === size));
  }
  try { resize(localStorage.getItem('disease-font-size')); } catch {}
  for (const button of sizes) button.addEventListener('click', () => {
    resize(button.dataset.size);
    try { localStorage.setItem('disease-font-size', button.dataset.size); } catch {}
  });

  const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[\s_-]+/g, '');

  function catalog() {
    const input = get('dxQuery');
    const select = get('dxCategory');
    const groups = get('dxGroups');
    const form = input.form;
    const rows = entries.map(item => ({
      item, terms: [item.name, item.english, item.id, ...item.aliases].map(normalize)
    }));
    get('dxSummary').textContent = categories.length + ' 个分类 · ' + entries.length + ' 个病种 · 内容待医学审核';
    for (const category of categories) select.add(new Option(category, category));

    function render() {
      const words = input.value.normalize('NFKC').trim().split(/\s+/).map(normalize).filter(Boolean);
      // A registered short form such as RA should not also match every "fracture".
      const shortForm = words.length === 1 && /^[a-z]{2,5}$/.test(words[0])
        && rows.some(row => row.terms.includes(words[0]));
      const results = rows.filter(({item, terms}) => {
        if (select.value && item.category !== select.value) return false;
        if (!words.length) return !input.value.trim();
        if (shortForm) return terms.includes(words[0]);
        return words.every(word => terms.some(term => term.includes(word)));
      });
      const fragment = document.createDocumentFragment();
      for (const category of categories) {
        const matches = results.filter(({item}) => item.category === category);
        if (!matches.length) continue;
        const group = document.createElement('section');
        const heading = node('h2', category);
        heading.append(node('span', matches.length + ' 项'));
        const list = document.createElement('ul');
        for (const {item} of matches) {
          const link = document.createElement('a');
          link.href = '/diseases/' + item.id;
          const details = node('span', '', 'dx-caption');
          details.append(node('span', item.category + ' / ' + item.site), node('span', '骨架 · 待填充'));
          link.append(node('strong', item.name), details);
          const li = document.createElement('li');
          li.append(link);
          list.append(li);
        }
        group.append(heading, list);
        fragment.append(group);
      }
      groups.replaceChildren(fragment);
      get('dxEmpty').hidden = results.length !== 0;
      get('dxCount').textContent = input.value.trim() || select.value
        ? '找到 ' + results.length + ' 个病种' : '全部病种';
    }
    input.addEventListener('input', render);
    select.addEventListener('change', render);
    form.addEventListener('submit', event => {
      event.preventDefault();
      render();
      groups.querySelector('a')?.focus();
    });
    form.addEventListener('reset', event => {
      event.preventDefault();
      input.value = '';
      select.value = '';
      render();
      input.focus();
    });
    window.addEventListener('pageshow', render);
    get('dxCatalog').hidden = false;
    render();
  }

  function detail(item) {
    document.title = item.name + ' · ' + document.title;
    get('dxLocation').textContent = item.category + ' / ' + item.site;
    get('dxName').textContent = item.name;
    get('dxEnglish').textContent = item.english;
    get('dxAliases').textContent = '别名与缩写　' + item.aliases.join('、');
    get('dxBooks').href = '/materials/books?' + new URLSearchParams({q: item.bookQuery});
    const fields = document.querySelector('.dx-fields');
    for (const title of ['年龄段', '性别', '主诉', '查体要点', '影像所见描述', '诊断', '治疗', '随访']) {
      const field = document.createElement('div');
      field.append(node('dt', title), node('dd', '—'));
      fields.append(field);
    }
    const procedures = get('procedures');
    for (const procedure of item.procedures) {
      procedures.insertBefore(node('strong', procedure.name, 'dx-operation'), procedures.querySelector('p'));
    }
    if (item.demos.length) {
      const demos = get('demos');
      demos.querySelector('p').hidden = true;
      for (const demo of item.demos) {
        const procedure = item.procedures.find(entry => entry.id === demo.procedureId);
        const row = node('p', procedure.name + ' · 3D 演示未接入');
        row.dataset.demoId = demo.id;
        row.dataset.status = demo.status;
        demos.append(row);
      }
    }
    const sections = Array.from(document.querySelectorAll('#dxSections section'));
    const toc = document.querySelector('.dx-toc');
    const links = sections.map(section => {
      const link = node('a', section.querySelector('h2').textContent);
      link.href = '#' + section.id;
      toc.append(link);
      return link;
    });
    function markAnchor() {
      for (const link of links) {
        if (link.hash === location.hash) {
          link.setAttribute('aria-current', 'location');
          if (toc.scrollWidth > toc.clientWidth) {
            toc.scrollLeft = link.offsetLeft - (toc.clientWidth - link.offsetWidth) / 2;
          }
        } else link.removeAttribute('aria-current');
      }
    }
    get('dxDetail').hidden = false;
    window.addEventListener('hashchange', markAnchor);
    markAnchor();
    const current = sections.find(section => '#' + section.id === location.hash);
    if (current) current.scrollIntoView();
  }

  const path = location.pathname.replace(/\/$/, '');
  notice.hidden = true;
  if (path === '/diseases' || path === '/diseases.html') {
    catalog();
  } else {
    get('dxBack').href = '/diseases';
    get('dxBack').textContent = '‹ 返回病种目录';
    const item = entries.find(entry => path === '/diseases/' + entry.id);
    if (item) detail(item);
    else {
      notice.hidden = false;
      notice.textContent = '未找到这个病种，请返回病种目录重新查找。';
    }
  }
})();
