/* 病历书写台病种包：按「主要诊断＋术式」预先写好整套文书中随病种变化的内容。
   本文件只有规则（模板语法、校验、生成），不含医学内容；病种包内容放在 writer-packs-*.js，
   按 docs/writer-pack-authoring.md 编写。依赖 writer-core.js。

   模板语法：
     {{甲|乙|丙}}   可点选的选项，第一个是默认值（典型所见）；选项可以为空，表示「不写」
     {{#名称:甲|乙}} 有名称的选项：同名选项在入院至出院的各份文书里同步（术后第 N 天病程除外）
     {{?标签}}      必须按本例填写的空，未填时显示【待填写：标签】，不能核对和复制
     {side}         病例主体侧别（左 / 右 / 双）
     {diagnosis}    病例主体主要诊断
     {treatment}    病例主体术式
     {plannedDate} {surgeryDate} {surgeryStart} {surgeryEnd} {admitDate} {dischargeDate}
                    病例主体里的拟手术日期、手术日期、手术开始 / 结束时刻、入院日期、出院日期
     {secondTreatment} {secondPlannedDate} {secondSurgeryDate} {secondSurgeryStart} {secondSurgeryEnd}
                    同一次住院第二次手术的术式、拟手术日期、手术日期、开始 / 结束时刻
   同名的空在入院至出院的各份文书里只需填一次（术后第 N 天病程里的空各天分开填）。
   第二次手术的文书键为 preop2、operation2、postop2，其后的术后病程为 postday2-N；写了这些文书的病种包用 treatment.second 写第二次手术术式。 */
globalThis.HajimiWriterPacks = (() => {
  'use strict';
  const Core = globalThis.HajimiWriterCore;
  const BUILTIN = Object.freeze({side: '侧别', diagnosis: '主要诊断', treatment: '术式', plannedDate: '拟手术日期',
    surgeryDate: '手术日期', surgeryStart: '手术开始时间', surgeryEnd: '手术结束时间', admitDate: '入院日期', dischargeDate: '出院日期',
    secondTreatment: '第二次手术术式', secondPlannedDate: '第二次手术拟手术日期', secondSurgeryDate: '第二次手术日期',
    secondSurgeryStart: '第二次手术开始时间', secondSurgeryEnd: '第二次手术结束时间'});
  const SIDE = Object.freeze({左侧: '左', 右侧: '右', 双侧: '双'});
  const TOKEN = new RegExp('\\{\\{([\\s\\S]*?)\\}\\}|\\{(' + Object.keys(BUILTIN).join('|') + ')\\}', 'g');
  const registry = [];

  // 把模板拆成文字、选项、空和主体信息四种片段。
  function parse(template) {
    const parts = [];
    let last = 0;
    for (const match of String(template).matchAll(TOKEN)) {
      if (match.index > last) parts.push({t: 'text', v: template.slice(last, match.index)});
      if (match[2]) parts.push({t: 'builtin', name: match[2]});
      else if (match[1].startsWith('?')) parts.push({t: 'blank', label: match[1].slice(1).trim(), value: ''});
      else {
        const named = /^#([^:|]+):([\s\S]*)$/.exec(match[1]);
        const options = (named ? named[2] : match[1]).split('|');
        parts.push({t: 'choice', options, value: options[0], touched: false, ...(named ? {name: named[1].trim()} : {})});
      }
      last = match.index + match[0].length;
    }
    if (last < String(template).length) parts.push({t: 'text', v: String(template).slice(last)});
    return parts;
  }
  // 主体时间按北京时间显示：日期为「X月X日」，时刻为「HH:mm」。
  function timeText(value, part) {
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(value || ''));
    if (!match) return '';
    return part === 'date' ? Number(match[2]) + '月' + Number(match[3]) + '日' : match[4] + ':' + match[5];
  }
  function builtinValue(name, facts) {
    if (name === 'side') return SIDE[facts.side] || '';
    if (name === 'diagnosis') return String(facts.diagnosis || '').trim();
    if (name === 'treatment') return String(facts.treatmentName || '').trim();
    if (name === 'secondTreatment') return String(facts.secondTreatmentName || '').trim();
    const [field, part] = {plannedDate: ['plannedAt', 'date'], surgeryDate: ['surgeryStartAt', 'date'], surgeryStart: ['surgeryStartAt', 'time'],
      surgeryEnd: ['surgeryEndAt', 'time'], admitDate: ['admitAt', 'date'], dischargeDate: ['dischargeAt', 'date'],
      secondPlannedDate: ['secondPlannedAt', 'date'], secondSurgeryDate: ['secondStartAt', 'date'], secondSurgeryStart: ['secondStartAt', 'time'],
      secondSurgeryEnd: ['secondEndAt', 'time']}[name];
    return timeText(facts[field], part);
  }
  // 由片段生成文字：空和缺少的主体信息变成【待填写：…】。
  function render(parts, facts) {
    return parts.map(part => {
      if (part.t === 'text') return part.v;
      if (part.t === 'choice') return part.value;
      if (part.t === 'blank') return part.value.trim() || '【待填写：' + part.label + '】';
      return builtinValue(part.name, facts) || '【待填写：' + BUILTIN[part.name] + '】';
    }).join('');
  }
  const untouched = parts => (parts || []).filter(part => part.t === 'choice' && !part.touched).length;

  // 病种包里的文书键：文书类型，或 postday-1/2/3 表示术后第 N 天病程；
  // 第二次手术的为 preop2、operation2、postop2，其后的术后病程为 postday2-N。
  function docTypeOf(key) {
    const post = /^postday(2?)-([1-9]\d?)$/.exec(key);
    if (post) return {type: 'daily', postDay: Number(post[2]), stage: post[1] ? 2 : 1};
    const second = Core.SECOND.find(type => type + '2' === key);
    if (second) return {type: second, stage: 2};
    const def = Core.docDef(key);
    return def && !def.repeat ? {type: key, stage: 1} : null;
  }

  function problems(pack) {
    const list = [];
    const where = pack?.id ? pack.id + '：' : '';
    if (!pack || typeof pack !== 'object') return ['病种包不是对象'];
    if (!/^pack-[a-z0-9-]{2,60}$/.test(pack.id || '')) list.push(where + 'id 须以 pack- 开头，只用小写字母、数字和连字符');
    if (!String(pack.title || '').trim()) list.push(where + '缺少 title');
    if (!String(pack.diagnosis || '').trim()) list.push(where + '缺少 diagnosis（主要诊断模板）');
    if (!['surgery', 'medical'].includes(pack.treatment?.kind)) list.push(where + 'treatment.kind 只能是 surgery 或 medical');
    if (pack.treatment?.kind === 'surgery' && !String(pack.treatment.name || '').trim()) list.push(where + '手术病种包须写 treatment.name（术式模板）');
    const templates = [pack.diagnosis, pack.treatment?.name || '', pack.treatment?.second || ''];
    const second = Object.keys(pack.docs || {}).some(key => docTypeOf(key)?.stage === 2);
    if (second && !String(pack.treatment?.second || '').trim()) list.push(where + '写了第二次手术文书的病种包须写 treatment.second（第二次手术术式模板）');
    if (!second && pack.treatment?.second) list.push(where + 'treatment.second 只用于写了第二次手术文书的病种包');
    for (const [key, slots] of Object.entries(pack.docs || {})) {
      const doc = docTypeOf(key);
      if (!doc) { list.push(where + '文书 ' + key + ' 不存在'); continue; }
      if (doc.postDay && pack.treatment?.kind !== 'surgery') list.push(where + '非手术病种包不能写 ' + key);
      if (Core.docDef(doc.type).surgery && pack.treatment?.kind !== 'surgery') list.push(where + '非手术病种包不能写手术文书 ' + key);
      for (const [slot, template] of Object.entries(slots || {})) {
        const field = Core.docDef(doc.type).fields.find(item => item.id === slot);
        if (!field || !Core.copyable(field)) list.push(where + key + '.' + slot + ' 不是可填写的栏目');
        if (typeof template !== 'string' || !template.trim()) list.push(where + key + '.' + slot + ' 内容为空');
        else templates.push(template);
      }
    }
    if (!Object.keys(pack.docs || {}).length) list.push(where + '至少写一份文书');
    for (const template of templates) {
      const rest = String(template).replace(TOKEN, '');
      if (/\{\{|\}\}/.test(rest)) list.push(where + '有未配对的 {{ }}：' + String(template).slice(0, 30));
      if (/\{[a-zA-Z]+\}/.test(rest)) list.push(where + '只能引用 ' + Object.keys(BUILTIN).map(name => '{' + name + '}').join('、') + '：' + String(template).slice(0, 30));
      for (const part of parse(template)) {
        if (part.t === 'blank' && !part.label) list.push(where + '{{?标签}} 缺少标签');
        if (part.t === 'choice' && part.options.filter(Boolean).length < 1) list.push(where + '选项不能全为空');
      }
    }
    if (pack.ready) {
      if (!String(pack.source?.author || '').trim()) list.push(where + '可用病种包须写明 source.author');
      if (!String(pack.source?.review || '').trim()) list.push(where + '可用病种包须写明 source.review（审核状态）');
    }
    return list;
  }
  // 关联病种包：extends 指向基础病种包，只写与基础包不同的栏（按栏覆盖），其余沿用基础包。
  // 两者是独立的病种包，生成时各自完整；related 列出彼此，方便切换。
  function resolve(pack) {
    if (!pack?.extends) return pack;
    const base = byId(pack.extends);
    if (!base) return {...pack, docs: pack.docs || {}, missingBase: true};
    const docs = {};
    for (const key of new Set([...Object.keys(base.docs), ...Object.keys(pack.docs || {})])) {
      const merged = {...(base.docs[key] || {}), ...((pack.docs || {})[key] || {})};
      for (const [slot, text] of Object.entries(merged)) if (text === null) delete merged[slot];
      if (Object.keys(merged).length) docs[key] = merged;
    }
    return {...base, ...pack, treatment: pack.treatment || base.treatment, docs, related: [...new Set([base.id, ...(pack.related || [])])]};
  }
  function register(packs) {
    const errors = [];
    for (const raw of packs) {
      const pack = resolve(raw);
      const found = problems(pack);
      if (pack.missingBase) found.push(pack.id + '：extends 的基础病种包 ' + raw.extends + ' 不存在，须先登记基础包');
      if (registry.some(item => item.id === pack.id)) found.push(pack.id + '：id 重复');
      if (found.length) errors.push(...found);
      else {
        registry.push(Object.freeze({...pack}));
        // 基础包反向记下关联的病种包。
        const base = pack.extends ? registry.findIndex(item => item.id === pack.extends) : -1;
        if (base >= 0) registry[base] = Object.freeze({...registry[base], related: [...new Set([...(registry[base].related || []), pack.id])]});
      }
    }
    return errors;
  }
  const all = () => [...registry];
  function byId(id) {
    return registry.find(pack => pack.id === id) || null;
  }
  const relatedOf = pack => (pack?.related || []).map(byId).filter(item => item?.ready);
  const usesSide = pack => [pack.diagnosis, pack.treatment?.name || '', pack.treatment?.second || '', ...Object.values(pack.docs).flatMap(Object.values)].some(text => String(text).includes('{side}'));

  // 按病种包生成整套：设定主体（主要诊断、诊疗方式、术式），装上需要的文书，
  // 把内容填进空白的栏；已有内容的栏保留不动。
  function apply(state, pack) {
    const facts = state.facts;
    facts.treatmentKind = pack.treatment.kind;
    facts.diagnosis = render(parse(pack.diagnosis), facts);
    facts.treatmentName = pack.treatment.kind === 'surgery' ? render(parse(pack.treatment.name), facts) : '';
    if (pack.treatment.second) facts.secondTreatmentName = render(parse(pack.treatment.second), facts);
    state.pack = {id: pack.id, diagnosis: facts.diagnosis, treatmentName: facts.treatmentName, secondTreatmentName: facts.secondTreatmentName};
    let filled = 0;
    let skipped = 0;
    for (const [key, slots] of Object.entries(pack.docs)) {
      const target = docTypeOf(key);
      let docKey;
      if (target.postDay) {
        docKey = Object.keys(state.docs).find(item => state.docs[item].type === 'daily' && state.docs[item].postDay === target.postDay
          && (state.docs[item].stage === 2 ? 2 : 1) === target.stage) || Core.addDoc(state, 'daily', {postDay: target.postDay, stage: target.stage});
      } else docKey = Core.addDoc(state, target.type, {stage: target.stage});
      const doc = state.docs[docKey];
      for (const [slotId, template] of Object.entries(slots)) {
        const slot = Core.slot(doc, slotId);
        if (slot.segments.some(segment => segment.text.trim())) { skipped += 1; continue; }
        const parts = parse(template);
        // 同名的空和有名称的选项沿用本例已经填过、选过的值（术后第 N 天病程除外）。
        if (!target.postDay) {
          for (const part of parts) {
            if (part.t === 'blank') part.value = sharedValue(state, part.label);
            if (part.t === 'choice' && part.name) {
              const chosen = sharedChoice(state, part.name);
              if (chosen && part.options.includes(chosen.value)) Object.assign(part, {value: chosen.value, touched: chosen.touched});
            }
          }
        }
        slot.segments = [];
        Core.addSegment(state, doc, slotId, {module: 'pack:' + pack.id, parts, text: render(parts, facts)});
        filled += 1;
      }
    }
    return {filled, skipped};
  }
  // 主体侧别、诊断、术式改了以后，重新生成病种包段落的文字；主要诊断和术式若仍是病种包生成的，也随侧别更新。
  function refresh(state) {
    const pack = state.pack && byId(state.pack.id);
    if (pack && state.pack.diagnosis === state.facts.diagnosis) {
      state.facts.diagnosis = state.pack.diagnosis = render(parse(pack.diagnosis), state.facts);
    }
    if (pack && pack.treatment.kind === 'surgery' && state.pack.treatmentName === state.facts.treatmentName) {
      state.facts.treatmentName = state.pack.treatmentName = render(parse(pack.treatment.name), state.facts);
    }
    if (pack?.treatment.second && state.pack.secondTreatmentName === state.facts.secondTreatmentName) {
      state.facts.secondTreatmentName = state.pack.secondTreatmentName = render(parse(pack.treatment.second), state.facts);
    }
    for (const doc of Object.values(state.docs)) {
      for (const slot of Object.values(doc.slots)) {
        for (const segment of slot.segments) if (segment.parts) segment.text = render(segment.parts, state.facts);
      }
    }
  }
  // 病种包段落所在的文书是否为「共享」范围：术后第 N 天病程里的空各天分开填，其余文书同名的空只填一次。
  function sharedSegments(state) {
    const list = [];
    for (const doc of Object.values(state.docs)) {
      if (doc.type === 'daily') continue;
      for (const slot of Object.values(doc.slots)) for (const segment of slot.segments) if (segment.parts) list.push(segment);
    }
    return list;
  }
  function sharedValue(state, label) {
    for (const segment of sharedSegments(state)) {
      const part = segment.parts.find(item => item.t === 'blank' && item.label === label && item.value.trim());
      if (part) return part.value;
    }
    return '';
  }
  function sharedChoice(state, name) {
    for (const segment of sharedSegments(state)) {
      const part = segment.parts.find(item => item.t === 'choice' && item.name === name && item.touched);
      if (part) return part;
    }
    return null;
  }
  // 修改片段：选项被点过即视为已看过（不再标为默认）；空和有名称的选项同步到其他文书里同名的位置。返回受影响的段落。
  function setPart(state, segment, index, value) {
    const part = segment.parts?.[index];
    if (!part || part.t === 'text' || part.t === 'builtin') return [];
    if (part.t === 'choice') {
      if (!part.options.includes(value)) return [];
      part.touched = true;
    }
    part.value = String(value);
    segment.text = render(segment.parts, state.facts);
    const changed = [segment];
    const same = item => part.t === 'blank' ? item.t === 'blank' && item.label === part.label
      : part.name && item.t === 'choice' && item.name === part.name && item.options.includes(part.value);
    if ((part.t === 'blank' || part.name) && sharedSegments(state).includes(segment)) {
      for (const other of sharedSegments(state)) {
        let hit = false;
        for (const item of other.parts) {
          if (item === part || !same(item)) continue;
          item.value = part.value;
          if (part.t === 'choice') item.touched = true;
          hit = true;
        }
        if (hit) {
          other.text = render(other.parts, state.facts);
          if (other !== segment) changed.push(other);
        }
      }
    }
    return changed;
  }
  // 「我的默认」：只记病种包选项的取值（都是病种包自带的选项文字），不记空里填写的内容。
  // 有名称的选项按名称记，其余按 文书.栏.位置 记；病种包文字改了、取值不在选项里时自动忽略。
  // 文书用病种包里的键：第二次手术的为 preop2、operation2、postop2、postday2-N，和第一次手术分开记、分开套用。
  const packDocKey = doc => {
    const second = doc.stage === 2 ? '2' : '';
    return doc.type === 'daily' && doc.postDay ? 'postday' + second + '-' + doc.postDay : doc.type + second;
  };
  function packChoices(state, packId) {
    const list = [];
    for (const doc of Object.values(state.docs)) {
      for (const [slotId, slot] of Object.entries(doc.slots)) {
        for (const segment of slot.segments) {
          if (!segment.parts || segment.module !== 'pack:' + packId) continue;
          segment.parts.forEach((part, index) => {
            if (part.t === 'choice') list.push({segment, part, key: part.name ? '#' + part.name : packDocKey(doc) + '.' + slotId + '.' + index});
          });
        }
      }
    }
    return list;
  }
  function myChoices(state) {
    const out = {};
    if (!state.pack) return out;
    for (const {part, key} of packChoices(state, state.pack.id)) if (part.value !== part.options[0]) out[key] = part.value;
    return out;
  }
  // 只改还没点过的选项（仍标黄，提醒核对）；返回套用的项数。
  function applyMyChoices(state, saved) {
    if (!state.pack || !saved || typeof saved !== 'object') return 0;
    const used = new Set();
    const changed = new Set();
    for (const {segment, part, key} of packChoices(state, state.pack.id)) {
      const value = saved[key];
      if (part.touched || typeof value !== 'string' || !part.options.includes(value) || part.value === value) continue;
      part.value = value;
      used.add(key);
      changed.add(segment);
    }
    for (const segment of changed) segment.text = render(segment.parts, state.facts);
    return used.size;
  }
  // 改成自由编辑：保留当前文字，不再按片段生成。
  function detach(segment) {
    delete segment.parts;
  }
  const docUntouched = doc => Object.values(doc.slots).flatMap(slot => slot.segments).reduce((sum, segment) => sum + untouched(segment.parts), 0);

  // 编写病种包用（docs/writer-pack-authoring.md 第六节）：在文书 out 上按顺序替换文字并返回 out。
  // edits 每项为 [文书, 栏, 原文, 新文]，文书写 '*' 时在 out 的全部栏里替换；没有命中的一项记入 missed，登记时一并报错。
  function replaceText(out, edits, missed) {
    for (const [doc, slot, from, to] of edits) {
      const targets = doc === '*' ? Object.entries(out).flatMap(([key, slots]) => Object.keys(slots).map(name => [key, name])) : [[doc, slot]];
      let hit = false;
      for (const [key, name] of targets) {
        if (out[key]?.[name]?.includes(from)) { out[key][name] = out[key][name].split(from).join(to); hit = true; }
      }
      if (!hit) missed.push(doc + '.' + slot + '：' + from.slice(0, 24));
    }
    return out;
  }
  // 关联包只写与基础包不同的栏：在基础包文书 docs 的副本上替换，只返回改动过的栏。
  function variant(docs, edits, missed) {
    const out = replaceText(JSON.parse(JSON.stringify(docs)), edits, missed);
    const diff = {};
    for (const [key, slots] of Object.entries(out)) {
      for (const [name, text] of Object.entries(slots)) if (docs[key][name] !== text) (diff[key] = diff[key] || {})[name] = text;
    }
    return diff;
  }

  return Object.freeze({BUILTIN, parse, render, untouched, problems, register, all, byId, relatedOf, usesSide, apply, refresh, setPart, detach, docUntouched, myChoices, applyMyChoices, replaceText, variant});
})();
