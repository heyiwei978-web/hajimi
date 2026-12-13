/* 病历书写台阶段二：本例数值（体征、出入量、检验）的项目字典、时间段归属与插入文字。
   规则见 docs/record-writer-phase2-plan-20261206.md 第四节（入院记录的检验此后改列「实验室检查」，
   见 docs/record-writer-fields-20261213.md）。只做计算，不含病例内容；
   不用检验资料的参考范围判断异常，异常标记只照抄化验单。依赖 writer-core.js。 */
globalThis.HajimiWriterValues = (() => {
  'use strict';
  const Core = globalThis.HajimiWriterCore;
  const {DAY, HOUR, parseTime, formatTime, endOfDay, SECOND_FACT} = Core;

  const VITALS = Object.freeze([
    ['temp', '体温', '℃', 'T'], ['pulse', '脉搏', '次/分', 'P'], ['resp', '呼吸', '次/分', 'R'],
    ['bp', '血压', 'mmHg', 'BP'], ['spo2', '血氧饱和度', '%', 'SpO2'], ['pain', '疼痛评分', 'NRS 分', 'NRS']
  ].map(([id, name, unit, abbr]) => Object.freeze({id: 'vital:' + id, name, unit, abbr, group: '生命体征', kind: 'vital'})));
  const OUTPUTS = Object.freeze([
    ['urine', '尿量'], ['drain', '引流量']
  ].map(([id, name]) => Object.freeze({id: 'output:' + id, name, unit: 'mL', abbr: '', group: '出入量', kind: 'output', period: true})));

  // 项目字典：内置体征与出入量，加检验资料的名称、缩写、别名和单位（不取参考范围）。
  function catalog(labs) {
    const items = [...VITALS, ...OUTPUTS];
    for (const category of labs?.categories || []) {
      for (const lab of category.items || []) {
        items.push(Object.freeze({id: 'lab:' + lab.id, name: lab.name, unit: lab.unit || '', abbr: lab.abbr || '',
          aliases: Object.freeze([...(lab.aliases || [])]), group: category.title, kind: 'lab'}));
      }
    }
    return Object.freeze(items);
  }
  const kindOf = (record, items) => items.find(item => item.id === record.itemId)?.kind || 'lab';

  // 单位与常用单位不同只提示，不换算。常用单位写法不统一（如「PT 秒；INR 无单位」），按包含关系判断。
  function unitDiffers(record, items) {
    const item = items.find(entry => entry.id === record.itemId);
    const unit = String(record.unit || '').trim().toLowerCase().replace(/\s+/g, '');
    if (!item || !item.unit || !unit) return false;
    return !item.unit.toLowerCase().replace(/\s+/g, '').includes(unit);
  }

  // 校验一条数值；返回缺少或有误的内容，空数组表示可以保存。常用单位写明「无单位」的项目可不填单位。
  function problems(record, items = []) {
    const list = [];
    const unitless = /无单位/.test(items.find(item => item.id === record.itemId)?.unit || '');
    if (!String(record.item || '').trim()) list.push('项目');
    if (!String(record.value || '').trim()) list.push('数值');
    if (!String(record.unit || '').trim() && !unitless) list.push('单位');
    if (record.at && parseTime(record.at) === null) list.push('测量时刻格式');
    return list;
  }

  function createValue(state, fields) {
    const record = {
      id: 'v' + (state.valueSeq = (state.valueSeq || 0) + 1),
      itemId: fields.itemId || '', item: String(fields.item || '').trim(), value: String(fields.value || '').trim(),
      unit: String(fields.unit || '').trim(), at: fields.at || '', source: fields.source === 'outside' ? 'outside' : 'local',
      flag: ['↑', '↓'].includes(fields.flag) ? fields.flag : '', period: String(fields.period || '').trim()
    };
    state.values.push(record);
    return record;
  }
  function updateValue(state, id, fields) {
    const record = state.values.find(item => item.id === id);
    if (!record) return null;
    for (const key of ['item', 'value', 'unit', 'at', 'period']) if (key in fields) record[key] = String(fields[key] || '').trim();
    if ('itemId' in fields) record.itemId = fields.itemId || '';
    if ('source' in fields) record.source = fields.source === 'outside' ? 'outside' : 'local';
    if ('flag' in fields) record.flag = ['↑', '↓'].includes(fields.flag) ? fields.flag : '';
    return record;
  }
  function removeValue(state, id) {
    state.values = state.values.filter(item => item.id !== id);
  }

  // 术前与术后的分界：实际手术开始；未填时退回拟手术时间。
  function surgerySplit(facts) {
    const start = parseTime(facts.surgeryStartAt);
    if (start !== null) return {at: start, planned: false};
    const planned = parseTime(facts.plannedAt);
    return planned === null ? {at: null, planned: false} : {at: planned, planned: true};
  }
  const dayStart = ms => endOfDay(ms) + 60000 - DAY;

  // 每个可插入数值的栏目：取哪类数值、时间段与取法。返回 null 表示该栏不插入数值。
  // 第二次手术的文书（stage 为 2）按第二次手术的时间取值，与截止时间的取法一致。
  function target(state, key, fieldId) {
    const doc = state.docs[key] || {type: key};
    const facts = state.facts;
    const second = doc.stage === 2;
    const fact = name => facts[second && SECOND_FACT[name] ? SECOND_FACT[name] : name];
    const prefix = second ? '第二次' : '';
    const admit = parseTime(facts.admitAt);
    const end = parseTime(fact('surgeryEndAt'));
    const discharge = parseTime(facts.dischargeAt);
    const split = Core.isSurgery(state) ? surgerySplit({surgeryStartAt: fact('surgeryStartAt'), plannedAt: fact('plannedAt')}) : {at: null, planned: false};
    const beforeSplit = to => split.at === null ? to : Math.min(to, split.at - 60000);
    const need = (time, label) => time === null ? {awaiting: label} : null;
    // 入院记录：检验进实验室检查，出入量进辅助检查，时间段相同。
    const admitResults = kinds => need(admit, '入院时间') || {kinds, from: admit, to: beforeSplit(admit + 24 * HOUR), pick: 'all', outside: true,
      label: '院外结果及入院后 24 小时内' + (split.at === null ? '' : '、手术开始前') + '的结果'};
    const rules = {
      admission: {
        vitals: () => need(admit, '入院时间') || {kinds: ['vital'], from: admit, to: admit + 24 * HOUR, pick: 'earliest', label: '入院后 24 小时内，每项最早一次'},
        labs: () => admitResults(['lab']),
        aux: () => admitResults(['output'])
      },
      first: {
        features: () => need(admit, '入院时间') || {from: admit, to: beforeSplit(admit + 8 * HOUR), pick: 'latest', outside: true, label: '院外结果及入院后 8 小时内，每项最近一次'}
      },
      attending: {
        condition: () => need(admit, '入院时间') || {from: admit, to: beforeSplit(admit + 48 * HOUR), pick: 'latest',
          label: '入院后 48 小时内' + (split.at === null ? '' : '、手术开始前') + '，每项最近一次'}
      },
      preop: {
        summary: () => need(admit, '入院时间') || need(split.at, prefix + '手术开始或拟手术时间') || {from: admit, to: split.at - 60000, pick: 'latest',
          label: '入院后至' + prefix + '手术开始前，每项最近一次' + (split.planned ? '（按拟手术时间划分）' : '')}
      },
      postop: {
        management: () => need(end, prefix + '手术结束时间') || {from: end, to: endOfDay(end), pick: 'all', label: prefix + '手术结束后至当日 24 点'}
      },
      daily: {
        exam: () => {
          if (doc.postDay) {
            if (end === null) return {awaiting: prefix + '手术结束时间'};
            const from = dayStart(end) + doc.postDay * DAY;
            return {from, to: from + DAY - 60000, pick: 'all', label: (second ? '第二次手术后第 ' : '术后第 ') + doc.postDay + ' 天当日'};
          }
          const at = parseTime(doc.recordAt);
          return at === null ? {awaiting: '本份记录时间'} : {from: dayStart(at), to: at, pick: 'all', label: '本份记录时间当日、记录时间之前'};
        }
      },
      discharge: {
        status: () => need(discharge, '出院时间') || {from: discharge - 24 * HOUR, to: discharge, pick: 'latest', label: '出院前 24 小时内，每项最近一次'}
      }
    };
    const rule = rules[doc.type]?.[fieldId];
    return rule ? rule() : null;
  }

  // 列出某栏可插入的数值：inside 为时间段内按取法选出的，others 为其余有测量时刻的数值（需手动展开）。
  function candidates(state, key, fieldId, items) {
    const slot = target(state, key, fieldId);
    if (!slot) return null;
    if (slot.awaiting) return {slot, inside: [], others: [], untimed: 0};
    const timed = state.values.filter(record => parseTime(record.at) !== null);
    const fits = record => {
      if (slot.kinds && !slot.kinds.includes(kindOf(record, items))) return false;
      const at = parseTime(record.at);
      if (record.source === 'outside') return Boolean(slot.outside) && at <= slot.to;
      return at >= slot.from && at <= slot.to;
    };
    let inside = timed.filter(fits);
    if (slot.pick !== 'all') {
      const best = new Map();
      for (const record of inside) {
        const name = record.itemId || record.item;
        const kept = best.get(name);
        const later = !kept || parseTime(record.at) > parseTime(kept.at);
        if (!kept || (slot.pick === 'latest' ? later : parseTime(record.at) < parseTime(kept.at))) best.set(name, record);
      }
      inside = [...best.values()];
    }
    const order = (a, b) => parseTime(a.at) - parseTime(b.at) || Number(a.id.slice(1)) - Number(b.id.slice(1));
    inside.sort(order);
    const others = timed.filter(record => !inside.includes(record)).sort(order);
    return {slot, inside, others, untimed: state.values.length - timed.length};
  }

  function valueText(record) {
    const period = record.period ? '（' + record.period + '）' : '';
    const flag = record.flag ? '（化验单标' + record.flag + '）' : '';
    return record.item + ' ' + record.value + (record.unit ? ' ' + record.unit : '') + period + flag;
  }
  // 插入文字：按测量时刻分行，每行带日期时刻，院外结果注明「院外」。
  function insertText(records) {
    const rows = new Map();
    for (const record of [...records].sort((a, b) => parseTime(a.at) - parseTime(b.at) || Number(a.id.slice(1)) - Number(b.id.slice(1)))) {
      const head = (record.source === 'outside' ? '院外 ' : '') + formatTime(parseTime(record.at));
      if (!rows.has(head)) rows.set(head, []);
      rows.get(head).push(valueText(record));
    }
    return [...rows].map(([head, list]) => head + ' ' + list.join('，')).join('\n');
  }

  // 时间轴分组：按北京时间日期分日，并标出入院、手术、术后第 N 天、出院。
  function timeline(state) {
    const facts = state.facts;
    const admit = parseTime(facts.admitAt);
    const end = parseTime(facts.surgeryEndAt);
    const discharge = parseTime(facts.dischargeAt);
    const split = Core.isSurgery(state) ? surgerySplit(facts) : {at: null};
    const days = new Map();
    const sorted = state.values.filter(record => parseTime(record.at) !== null)
      .sort((a, b) => parseTime(a.at) - parseTime(b.at));
    for (const record of sorted) {
      const at = parseTime(record.at);
      const start = dayStart(at);
      if (!days.has(start)) {
        const tags = [];
        if (admit !== null && dayStart(admit) === start) tags.push('入院当日');
        if (split.at !== null && start < dayStart(split.at)) tags.push('术前');
        if (end !== null && dayStart(end) === start) tags.push('手术当日');
        if (end !== null && start > dayStart(end)) tags.push('术后第 ' + Math.round((start - dayStart(end)) / DAY) + ' 天');
        if (discharge !== null && dayStart(discharge) === start) tags.push('出院当日');
        days.set(start, {day: formatTime(start).replace(/ .*/, ''), tags, records: []});
      }
      days.get(start).records.push(record);
    }
    return {days: [...days.values()], untimed: state.values.filter(record => parseTime(record.at) === null)};
  }

  return Object.freeze({VITALS, OUTPUTS, catalog, unitDiffers, problems, createValue, updateValue, removeValue,
    surgerySplit, target, candidates, valueText, insertText, timeline});
})();
