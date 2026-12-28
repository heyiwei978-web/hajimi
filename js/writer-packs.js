/* 病历书写台病种包：按「主要诊断＋术式」预先写好整套文书中随病种变化的内容。
   本文件只有规则（模板语法、校验、生成），不含医学内容；病种包内容放在 writer-packs-*.js，
   按 docs/writer-pack-authoring.md 编写。依赖 writer-core.js。

   模板语法：
     {{甲|乙|丙}}   可点选的选项，第一个是默认值（典型所见）；选项可以为空，表示「不写」
     {{#名称:甲|乙}} 有名称的选项：同名选项在入院至出院的各份文书里同步（术后第 N 天病程除外）
     {{?标签}}      必须按本例填写的空，未填时显示【待填写：标签】，不能核对和复制
     {side}         病例主体侧别（左 / 右 / 双）
     {otherSide}    另一侧（左侧病例为右，右侧病例为左；双侧病例无对侧，显示【待填写】）
     {diagnosis}    病例主体主要诊断
     {treatment}    病例主体术式
     {secondTreatment} 同一次住院第二次手术的术式
   同名的空在入院至出院的各份文书里只需填一次（术后第 N 天病程里的空各天分开填）。
   第二次手术的文书键为 preop2、operation2、postop2，其后的术后病程为 postday2-N；写了这些文书的病种包用 treatment.second 写第二次手术术式。 */
globalThis.HajimiWriterPacks = (() => {
  'use strict';
  const Core = globalThis.HajimiWriterCore;
  const BUILTIN = Object.freeze({side: '侧别', otherSide: '对侧', diagnosis: '主要诊断', treatment: '术式', secondTreatment: '第二次手术术式'});
  const SIDE = Object.freeze({左侧: '左', 右侧: '右', 双侧: '双'});
  const OTHER_SIDE = Object.freeze({左侧: '右', 右侧: '左'});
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
  function builtinValue(name, facts) {
    if (name === 'side') return SIDE[facts.side] || '';
    if (name === 'otherSide') return OTHER_SIDE[facts.side] || '';
    if (name === 'diagnosis') return String(facts.diagnosis || '').trim();
    if (name === 'treatment') return String(facts.treatmentName || '').trim();
    return String(facts.secondTreatmentName || '').trim();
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
  const usesSide = pack => [pack.diagnosis, pack.treatment?.name || '', pack.treatment?.second || '', ...Object.values(pack.docs).flatMap(Object.values)]
    .some(text => /\{(?:side|otherSide)\}/.test(String(text)));

  // 按病种包生成整套：设定主体（主要诊断、诊疗方式、术式），装上需要的文书，
  // 把内容填进空白的栏；已有内容的栏保留不动。texts 为本病种包「我的默认」里自己写的栏（见下文），有的栏代替病种包原文。
  function apply(state, pack, texts = null) {
    const facts = state.facts;
    const own = key => ownTemplate(texts, key, facts.side);
    const templates = {diagnosis: own('case.diagnosis') ?? pack.diagnosis,
      treatment: pack.treatment.kind === 'surgery' ? own('case.treatment') ?? pack.treatment.name : '',
      second: pack.treatment.second ? own('case.second') ?? pack.treatment.second : ''};
    facts.treatmentKind = pack.treatment.kind;
    facts.diagnosis = render(parse(templates.diagnosis), facts);
    facts.treatmentName = templates.treatment ? render(parse(templates.treatment), facts) : '';
    if (templates.second) facts.secondTreatmentName = render(parse(templates.second), facts);
    state.pack = {id: pack.id, templates, diagnosis: facts.diagnosis, treatmentName: facts.treatmentName, secondTreatmentName: facts.secondTreatmentName};
    // 每份文书每栏用的模板：病种包原文，自己保存过的栏用自己写的。
    const plan = new Map();
    const put = (key, slotId, template, mine) => {
      if (!plan.has(key)) plan.set(key, new Map());
      plan.get(key).set(slotId, {template, mine});
    };
    for (const [key, slots] of Object.entries(pack.docs)) for (const [slotId, template] of Object.entries(slots)) put(key, slotId, template, false);
    for (const name of Object.keys(texts || {})) {
      const match = OWN_KEY.exec(name);
      const target = match && docTypeOf(match[1]);
      if (!target || (pack.treatment.kind !== 'surgery' && (target.postDay || Core.docDef(target.type).surgery))) continue;
      const template = own(match[1] + '.' + match[2]);
      if (template !== null) put(match[1], match[2], template, true);
    }
    let filled = 0;
    let skipped = 0;
    let mine = ['diagnosis', 'treatment', 'second'].filter(name => templates[name] && own('case.' + name) !== null).length;
    for (const [key, slots] of plan) {
      const target = docTypeOf(key);
      let docKey;
      if (target.postDay) {
        docKey = Object.keys(state.docs).find(item => state.docs[item].type === 'daily' && state.docs[item].postDay === target.postDay
          && (state.docs[item].stage === 2 ? 2 : 1) === target.stage) || Core.addDoc(state, 'daily', {postDay: target.postDay, stage: target.stage});
      } else docKey = Core.addDoc(state, target.type, {stage: target.stage});
      for (const [slotId, {template, mine: isMine}] of slots) {
        if (!fillSlot(state, state.docs[docKey], slotId, template, isMine)) { skipped += 1; continue; }
        filled += 1;
        if (isMine) mine += 1;
      }
    }
    for (const key of Object.keys(state.docs)) mine += fillDaily(state, key, texts);
    return {filled, skipped, mine};
  }
  // 把模板填进一栏（栏里已有内容时不动，返回 false）。同名的空和有名称的选项沿用本例已经填过、选过的值（术后第 N 天病程除外）。
  function fillSlot(state, doc, slotId, template, mine) {
    const slot = Core.slot(doc, slotId);
    if (slot.segments.some(segment => segment.text.trim())) return false;
    const parts = parse(template);
    if (!doc.postDay) {
      for (const part of parts) {
        if (part.t === 'blank') part.value = sharedValue(state, part.label);
        if (part.t === 'choice' && part.name) {
          const chosen = sharedChoice(state, part.name);
          if (chosen && part.options.includes(chosen.value)) Object.assign(part, {value: chosen.value, touched: chosen.touched});
        }
      }
    }
    slot.segments = [];
    const segment = Core.addSegment(state, doc, slotId, {module: 'pack:' + state.pack.id, parts, text: render(parts, state.facts)});
    if (mine) segment.own = true;
    return true;
  }
  // 不在病种包里的日常病程（每份手动添加）：用我的默认里保存的 daily.栏 填进空白栏；返回填了几栏。
  function fillDaily(state, docKey, texts) {
    const doc = state.docs[docKey];
    if (!state.pack || doc?.type !== 'daily' || doc.postDay) return 0;
    const slots = new Set(Object.keys(texts || {}).map(name => /^daily\.([A-Za-z0-9]+)(?:@双)?$/.exec(name)?.[1]).filter(Boolean));
    let used = 0;
    for (const slotId of slots) {
      const template = ownTemplate(texts, 'daily.' + slotId, state.facts.side);
      if (template !== null && fillSlot(state, doc, slotId, template, true)) used += 1;
    }
    return used;
  }
  // 主体侧别、诊断、术式改了以后，重新生成病种包段落的文字；主要诊断和术式若仍是病种包生成的，也随侧别更新。
  function refresh(state) {
    const templates = state.pack?.templates;
    if (templates && state.pack.diagnosis === state.facts.diagnosis) {
      state.facts.diagnosis = state.pack.diagnosis = render(parse(templates.diagnosis), state.facts);
    }
    if (templates?.treatment && state.pack.treatmentName === state.facts.treatmentName) {
      state.facts.treatmentName = state.pack.treatmentName = render(parse(templates.treatment), state.facts);
    }
    if (templates?.second && state.pack.secondTreatmentName === state.facts.secondTreatmentName) {
      state.facts.secondTreatmentName = state.pack.secondTreatmentName = render(parse(templates.second), state.facts);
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
  // 「我的默认」按病种包保存在本浏览器，生成时套用，分两种：
  // 选项：仍按病种包原文生成的栏只记选项的取值（都是病种包自带的选项文字），病种包以后修订文字时照样更新；
  //   有名称的选项按名称记，其余按 文书.栏.位置 记；病种包文字改了、取值不在选项里时自动忽略。
  // 自己写的栏：改成自由编辑、自己写或来自上次保存的栏记整栏模板，生成时代替病种包原文（见 apply）。
  // 空里按本例填写的内容都不记。文书用病种包里的键：第二次手术的为 preop2、operation2、postop2、postday2-N，和第一次手术分开记、分开套用；
  // 手动添加的日常病程为 daily；主体的主要诊断、术式、第二次手术术式为 case.diagnosis、case.treatment、case.second。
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

  // 自己写的栏的键：文书.栏，双侧病例另存一份（键后加 @双）。左右侧共用一份：保存时把本例侧别写成 {side}、另一侧写成 {otherSide}，
  // 换到另一侧的病例时跟着换；双侧写法不同（双膝、双下肢），单独保存，只用于双侧病例。双侧病例没有单独保存时用左右侧那份。
  const OWN_KEY = /^([a-z]+2?|postday2?-[1-9]\d?)\.([A-Za-z0-9]+)(?:@双)?$/;
  const slotKey = (doc, slotId) => packDocKey(doc) + '.' + slotId;
  const ownKey = (key, side) => side === '双侧' ? key + '@双' : key;
  function ownTemplate(texts, key, side) {
    if (!texts || typeof texts !== 'object') return null;
    if (side === '双侧' && typeof texts[key + '@双'] === 'string') return texts[key + '@双'];
    return typeof texts[key] === 'string' ? texts[key] : null;
  }
  // 「左 / 右」不表示侧别的词（药名、心电图、化验），保存时保持原样。
  const FIXED_SIDE_WORDS = Object.freeze(['左右', '左氧氟沙星', '左布比卡因', '左甲状腺素', '左乙拉西坦', '左卡尼汀', '左西孟旦', '左旋', '右旋',
    '左心', '右心', '左室', '右室', '左房', '右房', '左束支', '右束支', '左前分支', '左后分支', '左主干', '左冠', '右冠', '左偏', '右偏', '左移', '右移']);
  // 自己写的文字转成模板：花括号换成全角，【待填写：…】恢复为必须填写的空；左 / 右侧病例把侧别和另一侧换成 {side} {otherSide}。
  function toTemplate(text, side) {
    const mine = {左侧: '左', 右侧: '右'}[side];
    const other = OTHER_SIDE[side];
    const pieces = String(text).replace(/\{/g, '｛').replace(/\}/g, '｝').split(/(【待填写：[^】]{1,40}】)/);
    return pieces.map((piece, index) => {
      if (index % 2) return '{{?' + piece.slice(5, -1) + '}}';
      if (!mine) return piece;
      let out = '';
      for (let at = 0; at < piece.length;) {
        const fixed = FIXED_SIDE_WORDS.find(word => piece.startsWith(word, at));
        if (fixed) { out += fixed; at += fixed.length; continue; }
        out += piece[at] === mine ? '{side}' : piece[at] === other ? '{otherSide}' : piece[at];
        at += 1;
      }
      return out;
    }).join('');
  }
  // 病种包段落按当前取值写回模板：当前选项排在第一个（成为默认），空仍是空，主体信息仍是 {…}。
  function partsTemplate(parts) {
    return parts.map(part => {
      if (part.t === 'text') return part.v;
      if (part.t === 'builtin') return '{' + part.name + '}';
      if (part.t === 'blank') return '{{?' + part.label + '}}';
      const options = [part.value, ...part.options.filter(option => option !== part.value)];
      return '{{' + (part.name ? '#' + part.name + ':' : '') + options.join('|') + '}}';
    }).join('');
  }
  function packTemplate(state, doc, slotId) {
    const pack = byId(state.pack.id);
    return pack?.docs[packDocKey(doc)]?.[slotId] ?? '';
  }
  // 保存一栏。own 为本病种包的 {choices, texts}，就地修改。
  // 返回 {kind, count}：kind 为 choices（只记选项，count 为本栏改过的选项数）、text（记整栏）或 pack（与病种包原文相同或为空，清除保存的文字）。
  function saveSlot(state, doc, slotId, own) {
    const key = slotKey(doc, slotId);
    const side = state.facts.side;
    const segments = Core.slot(doc, slotId).segments.filter(segment => segment.parts || segment.text.trim());
    for (const name of Object.keys(own.choices)) if (name.startsWith(key + '.')) delete own.choices[name];
    if (segments.length && segments.every(segment => segment.parts && !segment.own && segment.module === 'pack:' + state.pack.id)) {
      delete own.texts[ownKey(key, side)];
      let count = 0;
      for (const {segment, part, key: name} of packChoices(state, state.pack.id)) {
        if (!segments.includes(segment)) continue;
        if (part.value === part.options[0]) { delete own.choices[name]; continue; }
        own.choices[name] = part.value;
        count += 1;
      }
      return {kind: 'choices', count};
    }
    const template = segments.map(segment => segment.parts ? partsTemplate(segment.parts) : toTemplate(segment.text, side)).join('\n');
    if (!template.trim() || template === packTemplate(state, doc, slotId)) {
      delete own.texts[ownKey(key, side)];
      return {kind: 'pack', count: 0};
    }
    own.texts[ownKey(key, side)] = template;
    return {kind: 'text', count: 1};
  }
  // 保存主体的主要诊断、术式或第二次手术术式（name 为 diagnosis、treatment、second）。仍是病种包生成的保存所用模板，改过的按文字转成模板。
  const CASE_FACT = Object.freeze({diagnosis: 'diagnosis', treatment: 'treatmentName', second: 'secondTreatmentName'});
  function saveCase(state, name, own) {
    const pack = byId(state.pack.id);
    const fact = CASE_FACT[name];
    const value = String(state.facts[fact] || '').trim();
    const original = {diagnosis: pack.diagnosis, treatment: pack.treatment.name || '', second: pack.treatment.second || ''}[name];
    const template = value === state.pack[fact] ? state.pack.templates[name] : toTemplate(value, state.facts.side);
    const key = ownKey('case.' + name, state.facts.side);
    if (!value || template === original) {
      delete own.texts[key];
      return {kind: 'pack', count: 0};
    }
    own.texts[key] = template;
    return {kind: 'text', count: 1};
  }
  // 全部保存：主体的主要诊断和术式，以及各份文书的每一栏；手动添加的日常病程每份内容不同，只能逐栏保存。返回保存为整栏的栏数。
  function saveAll(state, own) {
    let text = 0;
    const pack = byId(state.pack.id);
    const names = ['diagnosis', ...(pack.treatment.kind === 'surgery' ? ['treatment'] : []), ...(pack.treatment.second ? ['second'] : [])];
    for (const name of names) if (saveCase(state, name, own).kind === 'text') text += 1;
    for (const doc of Object.values(state.docs)) {
      if (doc.type === 'daily' && !doc.postDay) continue;
      for (const slotId of Object.keys(doc.slots)) if (saveSlot(state, doc, slotId, own).kind === 'text') text += 1;
    }
    return text;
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

  return Object.freeze({BUILTIN, parse, render, untouched, problems, register, all, byId, relatedOf, usesSide, apply, fillDaily, refresh, setPart, detach, docUntouched,
    applyMyChoices, toTemplate, partsTemplate, slotKey, saveSlot, saveCase, saveAll, OWN_KEY, replaceText, variant});
})();
