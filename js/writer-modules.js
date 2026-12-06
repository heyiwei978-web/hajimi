/* 病历书写台配件库（改版 M2）：配件说明书的格式、校验、兼容性和文字生成。
   本文件只有规则，不含医学内容；配件内容放在 writer-modules-*.js，按 docs/writer-module-authoring.md 编写。
   依赖 writer-core.js。 */
globalThis.HajimiWriterModules = (() => {
  'use strict';
  const Core = globalThis.HajimiWriterCore;
  const CATEGORIES = Object.freeze({exam: '专科检查', plan: '诊疗计划', course: '病程', comorbidity: '合并症', other: '其他'});
  const PARAM_TYPES = Object.freeze(['text', 'choice', 'multi', 'number']);
  const TREATMENTS = Object.freeze(['any', 'surgery', 'medical']);
  const SIDE_LABEL = Object.freeze({left: '左', right: '右'});
  const PLACEHOLDER = /【待填写[^】]*】/;
  // 输出里可直接引用的主体信息。
  const BUILTIN = Object.freeze({side: '侧别', diagnosis: '主要诊断', treatment: '术式'});
  const registry = [];

  // 校验一份配件说明书，返回问题列表；空数组表示格式正确。
  function problems(module) {
    const list = [];
    const where = module && module.id ? module.id + '：' : '';
    if (!module || typeof module !== 'object') return ['配件不是对象'];
    if (!/^[a-z][a-z0-9-]{2,60}$/.test(module.id || '')) list.push(where + 'id 只能用小写字母、数字和连字符');
    if (!String(module.title || '').trim()) list.push(where + '缺少 title');
    if (!CATEGORIES[module.category]) list.push(where + 'category 不在 ' + Object.keys(CATEGORIES).join('/') + ' 中');
    if (!TREATMENTS.includes(module.treatment || 'any')) list.push(where + 'treatment 只能是 any/surgery/medical');
    if (!Array.isArray(module.slots) || !module.slots.length) list.push(where + '至少要有一个可装槽位');
    for (const slot of module.slots || []) {
      const doc = Core.docDef(slot.doc);
      const field = doc?.fields.find(item => item.id === slot.slot);
      if (!doc || !field || !Core.copyable(field)) list.push(where + '槽位 ' + slot.doc + '.' + slot.slot + ' 不存在或不可填写');
      else if (doc.surgery && module.treatment === 'medical') list.push(where + '非手术配件不能装进手术文书 ' + slot.doc);
    }
    const ids = new Set();
    for (const param of module.params || []) {
      if (!/^[a-zA-Z][a-zA-Z0-9]{0,30}$/.test(param.id || '')) list.push(where + '参数 id 格式不对：' + param.id);
      if (ids.has(param.id)) list.push(where + '参数 id 重复：' + param.id);
      ids.add(param.id);
      if (!String(param.label || '').trim()) list.push(where + '参数 ' + param.id + ' 缺少 label');
      if (!PARAM_TYPES.includes(param.type)) list.push(where + '参数 ' + param.id + ' 的 type 只能是 ' + PARAM_TYPES.join('/'));
      if (['choice', 'multi'].includes(param.type) && !(Array.isArray(param.choices) && param.choices.length)) list.push(where + '参数 ' + param.id + ' 缺少 choices');
    }
    const lines = module.output?.lines;
    if (!Array.isArray(lines) || !lines.length) list.push(where + 'output.lines 至少一行');
    for (const line of lines || []) {
      for (const [, name] of String(line).matchAll(/\{([^}]+)\}/g)) {
        if (!(name in BUILTIN) && !ids.has(name)) list.push(where + '输出引用了未定义的参数 {' + name + '}');
      }
    }
    if (module.side && !String(module.output?.prefix || '').includes('{side}')) list.push(where + '分侧配件的 output.prefix 须包含 {side}');
    if (module.ready) {
      if (!String(module.source?.author || '').trim()) list.push(where + '可用配件须写明 source.author');
      if (!String(module.source?.review || '').trim()) list.push(where + '可用配件须写明 source.review（审核状态）');
    }
    return list;
  }

  // 登记配件；格式不对的配件不登记，返回问题列表。
  function register(modules) {
    const errors = [];
    for (const module of modules) {
      const found = problems(module);
      if (registry.some(item => item.id === module.id)) found.push(module.id + '：id 重复');
      if (found.length) errors.push(...found);
      else registry.push(Object.freeze({treatment: 'any', params: [], ...module}));
    }
    return errors;
  }
  const all = () => [...registry];
  const byId = id => registry.find(module => module.id === id) || null;

  // 某个槽可装的配件：可装槽位包含此槽，且与主体的诊疗方式兼容。不兼容的给出原因。
  function forSlot(state, docType, slotId) {
    const fits = registry.filter(module => module.slots.some(slot => slot.doc === docType && slot.slot === slotId));
    return fits.map(module => {
      let reason = '';
      if (!module.ready) reason = '内容待补，暂不可用';
      else if (module.treatment === 'surgery' && !Core.isSurgery(state)) reason = '只适用于手术主体';
      else if (module.treatment === 'medical' && Core.isSurgery(state)) reason = '只适用于非手术主体';
      else if (module.side && !sidesOf(state).length) reason = '请先在病例主体里填写左侧、右侧或双侧';
      return {module, usable: !reason, reason};
    });
  }
  // 主体侧别对应的检查侧：双侧时左右分别填写。
  function sidesOf(state) {
    return {左侧: ['left'], 右侧: ['right'], 双侧: ['left', 'right']}[state.facts.side] || [];
  }

  const paramValue = (param, value) => {
    if (param.type === 'multi') return (Array.isArray(value) ? value : []).filter(Boolean).join('、');
    const text = String(value ?? '').trim();
    return text && param.type === 'number' && param.unit ? text + param.unit : text;
  };
  // 一行里的配件参数全部留空则整行省略；部分留空则用【待填写：…】占位，须医生补完才能复制。
  function renderLines(module, values, builtins) {
    const params = new Map(module.params.map(param => [param.id, param]));
    const value = name => name in BUILTIN ? builtins[name] || '' : paramValue(params.get(name), values[name]);
    const label = name => name in BUILTIN ? BUILTIN[name] : params.get(name).label;
    const out = [];
    for (const line of module.output.lines) {
      // 只看配件参数：主体信息（侧别、诊断、术式）没填时不省略整行，而是留【待填写】。
      const names = [...String(line).matchAll(/\{([^}]+)\}/g)].map(match => match[1]).filter(name => !(name in BUILTIN));
      if (names.length && !names.some(value)) continue;
      out.push(String(line).replace(/\{([^}]+)\}/g, (all, name) => value(name) || '【待填写：' + label(name) + '】'));
    }
    return out;
  }
  // 生成配件文字。values：不分侧时为 {参数: 值}；分侧时为 {left: {...}, right: {...}}。facts：病例主体。
  function render(module, values, sides = [], facts = {}) {
    const output = module.output;
    const joiner = output.joiner ?? '；';
    const finish = text => text + (output.end ?? '');
    const builtins = side => ({side: side ? SIDE_LABEL[side] : '', diagnosis: String(facts.diagnosis || '').trim(), treatment: String(facts.treatmentName || '').trim()});
    if (!module.side) {
      const lines = renderLines(module, values || {}, builtins(''));
      if (!lines.length) return '';
      const body = output.numbered ? lines.map((line, index) => (index + 1) + '. ' + line).join('\n') : lines.join(joiner);
      return (output.prefix ? output.prefix + '：' : '') + finish(body);
    }
    return sides.map(side => {
      const lines = renderLines(module, values?.[side] || {}, builtins(side));
      return lines.length ? output.prefix.replace('{side}', SIDE_LABEL[side]) + '：' + finish(lines.join(joiner)) : '';
    }).filter(Boolean).join('\n');
  }
  const hasPlaceholder = text => PLACEHOLDER.test(String(text));

  return Object.freeze({CATEGORIES, PARAM_TYPES, problems, register, all, byId, forSlot, sidesOf, render, hasPlaceholder});
})();
