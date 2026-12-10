(() => {
  const basicPresets = {
    'hip-fracture': {label: '髋部骨折', region: '髋部'},
    'knee-replacement': {
      label: '膝关节置换', region: '膝关节',
      motions: ['屈曲', '伸直']
    },
    'tibial-plateau': {label: '胫骨平台骨折', region: '膝部'},
    'ankle-fracture': {label: '踝关节骨折', region: '踝部'},
    'distal-radius': {label: '桡骨远端骨折', region: '腕部'},
    knee: {
      label: '膝关节查体', region: '膝关节',
      motions: ['屈曲', '伸直'],
      tests: ['Lachman 试验', '前抽屉试验', '后抽屉试验', 'McMurray 试验']
    },
    general: {label: '其他部位', region: '患肢'}
  };
  const scenarios = globalThis.HajimiOrthoExamScenarios || [];
  const presets = {...basicPresets, ...Object.fromEntries(scenarios.map(item => [item.id, item]))};
  const sides = {left: '左侧', right: '右侧'};
  const exampleIds = {
    'hip-fracture': 'scenario-hip-fracture-detail',
    'knee-replacement': 'scenario-postop-tka',
    'tibial-plateau': 'scenario-plateau-detail',
    'ankle-fracture': 'scenario-ankle-fracture-detail',
    'distal-radius': 'scenario-distal-radius-detail',
    knee: 'scenario-knee-oa'
  };
  const fields = [
    ['inspection', '视诊'], ['palpation', '触诊'],
    ['sensation', '感觉'], ['motor', '肌力'],
    ['pulse', '远端动脉搏动'], ['crt', '毛细血管再充盈时间'],
    ['skin', '皮肤颜色及皮温'], ['note', '补充查体']
  ];
  const quickFindings = {
    inspection: ['局部肿胀', '瘀斑', '畸形', '皮肤破损'],
    palpation: ['局部压痛']
  };
  const choicesByField = {
    sensation: ['正常', '减退', '消失', '异常感觉'],
    motor: ['M5', 'M4', 'M3', 'M2', 'M1', 'M0'],
    pulse: ['可触及', '减弱', '未触及']
  };
  const text = value => typeof value === 'string' ? value.trim().replace(/[。；\s]+$/u, '') : '';
  const itemChoices = {
    finding: ['未见异常', '异常'],
    test: ['阴性', '阳性'],
    sensation: choicesByField.sensation,
    motor: choicesByField.motor,
    movement: ['可完成', '受限', '不能完成'],
    pulse: choicesByField.pulse,
    present: ['无', '有']
  };
  const deferred = ['暂缓检查', '无法评估'];
  const specialResults = {'阳性': '＋', '阴性': '－'};

  function exampleExam(presetId, selection) {
    const preset = presets[Object.hasOwn(exampleIds, presetId) ? exampleIds[presetId] : presetId];
    if (!preset?.example) return '';
    const side = Object.hasOwn(sides, selection) ? sides[selection] : '患侧';
    return side + preset.region + '查体：' + preset.example;
  }

  function formatExam(presetId, selection, exams) {
    if (!Object.hasOwn(presets, presetId)) return '';
    const selectedSides = selection === 'both' ? ['left', 'right'] : [selection];
    const preset = presets[presetId];
    return selectedSides.filter(side => Object.hasOwn(sides, side)).flatMap(side => {
      const exam = exams[side] || {};
      const findings = [];
      for (const [key, label] of fields.slice(0, 2)) {
        const finding = text(exam[key]);
        if (finding) findings.push(label + '：' + finding);
      }
      for (const direction of preset.motions || []) {
        const motion = [text(exam[direction + '主动']), text(exam[direction + '被动'])];
        const values = motion.map((value, index) => value && (index ? '被动' : '主动') + value).filter(Boolean);
        const pain = text(exam[direction + '疼痛']);
        if (pain) values.push(pain);
        if (values.length) findings.push('活动度' + direction + '：' + values.join('、'));
      }
      const tests = (preset.tests || []).filter(name => Object.hasOwn(specialResults, exam[name]))
        .map(name => name + '（' + specialResults[exam[name]] + '）');
      if (tests.length) findings.push('特殊试验：' + tests.join('、'));
      for (const [index, item] of (preset.items || []).entries()) {
        const result = text(exam['item-' + index]);
        const allowed = [...(itemChoices[item.kind] || []), ...deferred];
        const detail = text(exam['item-detail-' + index]);
        const values = [allowed.includes(result) ? result : '', detail].filter(Boolean);
        if (values.length) findings.push(item.name + '：' + values.join('，'));
      }
      for (const [key, label] of (preset.items ? fields.slice(-1) : fields.slice(2))) {
        const finding = text(exam[key]);
        if (finding) findings.push(label + '：' + finding);
      }
      return findings.length ? [sides[side] + preset.region + '查体：' + findings.join('；') + '。'] : [];
    }).join('\n');
  }

  function element(tag, label = '') {
    const node = document.createElement(tag);
    if (label) node.textContent = label;
    return node;
  }
  function addField(parent, label, control) {
    const wrapper = element('label', label);
    wrapper.append(control);
    parent.append(wrapper);
    return control;
  }
  function select(choices) {
    const control = element('select');
    for (const [value, label] of choices) control.add(new Option(label, value));
    return control;
  }
  function button(label) {
    const control = element('button', label);
    control.type = 'button';
    return control;
  }

  function matchesScenario(scenario, query) {
    const searchable = [scenario.label, scenario.region, scenario.group, scenario.aliases, ...(scenario.items || []).map(item => item.name)]
      .join(' ').normalize('NFKC').toLowerCase();
    return query.normalize('NFKC').toLowerCase().trim().split(/\s+/u).every(term => searchable.includes(term));
  }

  function open({apply} = {}) {
    if (document.getElementById('orthoExamDialog')) return;
    const dialog = element('dialog');
    dialog.id = 'orthoExamDialog';
    dialog.className = 'ortho-exam-dialog';
    dialog.setAttribute('aria-labelledby', 'orthoExamHeading');
    const header = element('header');
    const heading = element('h2', '骨科专科查体');
    heading.id = 'orthoExamHeading';
    const close = button('关闭');
    close.addEventListener('click', () => dialog.close());
    header.append(heading, close);

    const form = element('div');
    const instructions = element('p', scenarios.length
      ? '选择病种即可查看对应查体正文。'
      : '只填已核实的查体结果。请输入虚构教学资料。');
    const search = element('input');
    search.type = 'search';
    search.placeholder = '例如 ACL、踝骨折、足下垂';
    if (scenarios.length) addField(form, '搜索病种或查体项目', search);
    const preset = addField(form, '查体模板', select([]));
    const preview = element('section');
    preview.className = 'ortho-exam-reference';
    preview.hidden = true;
    const example = element('textarea');
    example.rows = 7;
    const copyExample = button('复制查体范例');
    const insertExample = button('填入专科检查');
    const previewStatus = element('p');
    previewStatus.setAttribute('role', 'status');
    const previewActions = element('footer');
    previewActions.append(copyExample);
    if (apply) previewActions.append(insertExample);
    addField(preview, '病种查体正文（范例）', example);
    preview.append(element('p', '可直接编辑。用于病历前，请核对侧别并按实际查体修改。'), previewActions, previewStatus);
    const guidance = element('details');
    guidance.className = 'ortho-exam-reference';
    guidance.hidden = true;
    const side = addField(form, '检查侧别', select([
      ['', '请选择'], ...Object.entries(sides), ['both', '双侧（分别填写）']
    ]));
    const entries = element('div');
    const recording = element('details');
    recording.className = 'ortho-exam-reference';
    recording.append(element('summary', '逐项录入实际查体'), entries);
    const output = element('textarea');
    const jump = button('查看生成正文');
    jump.addEventListener('click', () => output.focus());
    if (scenarios.length) entries.before(jump);
    output.readOnly = true;
    output.rows = 5;
    output.placeholder = '选择模板和侧别，填写实际结果后生成正文';
    const actions = element('footer');
    const copy = button('复制正文');
    const insert = button('填入本章');
    const status = element('p');
    status.setAttribute('role', 'status');
    actions.append(copy);
    if (apply) actions.append(insert);
    addField(recording, '生成正文', output);
    recording.append(actions, status);
    dialog.append(header, instructions, form, preview, guidance, recording);
    let activePreset = '';
    let activeSide = '';
    let originalExample = '';

    function updateExampleActions() {
      copyExample.disabled = insertExample.disabled = !example.value.trim();
      previewStatus.textContent = '';
    }

    function renderExample() {
      originalExample = exampleExam(activePreset, side.value);
      example.value = originalExample;
      preview.hidden = !originalExample;
      updateExampleActions();
    }

    function confirmExampleReplacement() {
      return example.value === originalExample || window.confirm('重新载入将替换你已修改的查体范例。继续？');
    }

    function refreshTemplates() {
      const query = search.value.trim();
      const matches = Object.entries(presets).filter(([id, item]) => {
        if (id === 'tibial-plateau' && Object.hasOwn(presets, exampleIds[id])) return false;
        return id === activePreset || matchesScenario(item, query);
      });
      preset.replaceChildren(new Option(matches.length ? '请选择' : '未找到匹配情境', ''));
      const groups = new Map();
      for (const [id, item] of matches) {
        const groupName = item.group || '常用模板';
        if (!groups.has(groupName)) {
          const group = element('optgroup');
          group.label = groupName;
          groups.set(groupName, group);
          preset.append(group);
        }
        groups.get(groupName).append(new Option(item.label, id));
      }
      preset.value = activePreset;
    }

    function update() {
      const exams = {left: {}, right: {}};
      for (const control of entries.querySelectorAll('[data-exam-field]')) {
        if (control.type === 'checkbox' && !control.checked) continue;
        const exam = exams[control.dataset.examSide];
        const key = control.dataset.examField;
        exam[key] = [exam[key], control.value].filter(Boolean).join('、');
      }
      const result = formatExam(activePreset, side.value, exams);
      const incomplete = side.value === 'both' && ['left', 'right'].some(item => !formatExam(activePreset, item, exams));
      output.value = result;
      copy.disabled = insert.disabled = !result || incomplete;
      status.textContent = incomplete ? '双侧记录请分别填写左右侧结果，或选择已录入的一侧。' : '';
    }
    function updateSides() {
      for (const panel of entries.children) {
        panel.hidden = side.value !== 'both' && panel.dataset.examSide !== side.value;
      }
      update();
    }
    function buildFields() {
      entries.replaceChildren();
      renderExample();
      recording.open = !originalExample;
      guidance.replaceChildren();
      guidance.open = false;
      guidance.hidden = true;
      if (!activePreset) return updateSides();
      const selected = presets[activePreset];
      if (selected.guidance) {
        guidance.hidden = false;
        guidance.append(element('summary', '查体要点与来源'),
          element('p', selected.guidance));
        const refs = element('ul');
        selected.sources.forEach(source => {
          const item = element('li', source.label);
          if (source.url) {
            const link = element('a', '查阅来源');
            link.href = source.url;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            item.append(' ', link);
          }
          refs.append(item);
        });
        guidance.append(refs);
      }
      for (const [id, label] of Object.entries(sides)) {
        const panel = element('fieldset');
        panel.dataset.examSide = id;
        panel.append(element('legend', label + selected.region));
        const add = (key, name, control = element('input'), parent = panel) => {
          if (control.tagName === 'INPUT') control.maxLength = 200;
          control.dataset.examSide = id;
          control.dataset.examField = key;
          if (parent !== panel) control.setAttribute('aria-label', name);
          return addField(parent, name, control);
        };
        for (const [key, name] of fields.slice(0, 2)) {
          add(key, name + '补充');
          const quick = element('div');
          quick.className = 'ortho-exam-quick';
          quick.setAttribute('role', 'group');
          quick.setAttribute('aria-label', label + name + '常用所见');
          for (const item of quickFindings[key]) {
            const option = element('input');
            option.type = 'checkbox';
            option.value = item;
            option.dataset.examSide = id;
            option.dataset.examField = key;
            const tag = element('label', item);
            tag.prepend(option);
            quick.append(tag);
          }
          panel.append(quick);
        }
        for (const direction of selected.motions || []) {
          add(direction + '主动', direction + '（主动 ROM）');
          add(direction + '被动', direction + '（被动 ROM）');
          add(direction + '疼痛', direction + '疼痛', select([['', '未记录'], ['疼痛', '疼痛'], ['无痛', '无痛']]));
        }
        for (const name of selected.tests || []) {
          add(name, name, select([['', '未检查'], ['阳性', '阳性'], ['阴性', '阴性']]));
        }
        for (const [index, item] of (selected.items || []).entries()) {
          const row = element('div');
          row.className = 'ortho-exam-item';
          const options = [...(itemChoices[item.kind] || []), ...deferred].map(value => [value, value]);
          const result = add('item-' + index, item.name, select([['', '未记录'], ...options]), row);
          const detail = add('item-detail-' + index, item.name + (item.kind ? '补充' : ''), element('input'), row);
          if (item.help) {
            const explain = element('small', item.help);
            explain.id = 'ortho-exam-help-' + id + '-' + index;
            result.setAttribute('aria-describedby', explain.id);
            detail.setAttribute('aria-describedby', explain.id);
            row.append(explain);
          }
          panel.append(row);
        }
        for (const [key, name] of (selected.items ? fields.slice(-1) : fields.slice(2))) {
          const choices = choicesByField[key];
          add(key, name, choices ? select([['', '未记录'], ...choices.map(item => [item, item])]) : undefined);
        }
        entries.append(panel);
      }
      updateSides();
    }
    search.addEventListener('input', refreshTemplates);
    preset.addEventListener('change', () => {
      const hasEntries = Array.from(entries.querySelectorAll('[data-exam-field]'))
        .some(control => control.type === 'checkbox' ? control.checked : text(control.value));
      if ((hasEntries && !window.confirm('切换模板会清空左右侧已录入的结果。继续切换？')) || !confirmExampleReplacement()) {
        preset.value = activePreset;
        return;
      }
      activePreset = preset.value;
      buildFields();
    });
    side.addEventListener('change', () => {
      if (!confirmExampleReplacement()) {
        side.value = activeSide;
        return;
      }
      activeSide = side.value;
      renderExample();
      updateSides();
    });
    example.addEventListener('input', updateExampleActions);
    entries.addEventListener('input', update);
    entries.addEventListener('change', update);
    function connectActions(field, copyButton, insertButton, feedback) {
      copyButton.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(field.value.trim());
          feedback.textContent = '已复制正文。';
        } catch {
          field.focus();
          field.select();
          feedback.textContent = '已选中正文，请使用系统复制。';
        }
      });
      insertButton.addEventListener('click', () => { if (field.value.trim() && apply?.(field.value.trim())) dialog.close(); });
    }
    connectActions(output, copy, insert, status);
    connectActions(example, copyExample, insertExample, previewStatus);
    dialog.addEventListener('close', () => dialog.remove(), {once: true});
    refreshTemplates();
    buildFields();
    document.body.append(dialog);
    dialog.showModal();
    preset.focus();
  }

  globalThis.HajimiOrthoExam = Object.freeze({exampleExam, formatExam, matchesScenario, open});
  document.getElementById('openOrthoExam')?.addEventListener('click', () => open());
})();
