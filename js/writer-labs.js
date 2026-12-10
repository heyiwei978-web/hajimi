/* 病历书写台：把从医院系统复制的化验单原文整理成病历里的一句话。
   只在本页内存中处理，不保存、不上传；不把原文或结果写进报错信息或控制台。
   异常只按原文自带的 ↑↓/H/L 标记或参考范围判断，不内置参考区间（各院、各年龄性别不同）。 */
(() => {
  'use strict';
  const U9 = '×10⁹/L';
  // [病历用名, 分组, 默认单位, 别名...]；同一位置匹配到多个别名时取最长的，靠左的优先。
  const ITEMS = [
    ['白细胞', '血常规', U9, '白细胞计数', '白细胞', 'WBC'],
    ['中性粒细胞百分比', '血常规', '%', '中性粒细胞百分比', '中性粒细胞百分数', '中性粒细胞比例', '中性粒细胞比率', '中性粒细胞%', 'NEUT%', 'NEU%', 'NE%', 'GR%'],
    ['中性粒细胞计数', '血常规', U9, '中性粒细胞绝对值', '中性粒细胞计数', '中性粒细胞数', 'NEUT#', 'NEU#', 'NE#', 'GR#'],
    ['淋巴细胞百分比', '血常规', '%', '淋巴细胞百分比', '淋巴细胞百分数', '淋巴细胞比例', 'LYMPH%', 'LYM%', 'LY%'],
    ['红细胞', '血常规', '×10¹²/L', '红细胞计数', '红细胞', 'RBC'],
    ['血红蛋白', '血常规', 'g/L', '血红蛋白', 'HGB', 'Hb'],
    ['红细胞压积', '血常规', '%', '红细胞压积', '红细胞比容', 'HCT'],
    ['血小板', '血常规', U9, '血小板计数', '血小板', 'PLT'],
    ['超敏C反应蛋白', '炎症指标', 'mg/L', '超敏C反应蛋白', '超敏C-反应蛋白', 'hs-CRP', 'hsCRP'],
    ['C反应蛋白', '炎症指标', 'mg/L', 'C反应蛋白', 'C-反应蛋白', 'CRP'],
    ['血沉', '炎症指标', 'mm/h', '红细胞沉降率', '血沉', 'ESR'],
    ['降钙素原', '炎症指标', 'ng/mL', '降钙素原', 'PCT'],
    ['白细胞介素-6', '炎症指标', 'pg/mL', '白细胞介素-6', '白细胞介素6', '白介素-6', '白介素6', 'IL-6', 'IL6'],
    ['凝血酶原活动度', '凝血功能', '%', '凝血酶原时间活动度', '凝血酶原活动度', 'PTA', 'PT%'],
    ['凝血酶原时间', '凝血功能', 's', '凝血酶原时间', 'PT'],
    ['国际标准化比值', '凝血功能', '', '国际标准化比值', 'PT-INR', 'INR'],
    ['活化部分凝血活酶时间', '凝血功能', 's', '活化部分凝血活酶时间', '部分凝血活酶时间', 'APTT'],
    ['凝血酶时间', '凝血功能', 's', '凝血酶时间', 'TT'],
    ['纤维蛋白原', '凝血功能', 'g/L', '纤维蛋白原', 'FIB', 'Fg'],
    ['D-二聚体', '凝血功能', 'mg/L', 'D-二聚体', 'D二聚体', 'D-Dimer', 'D-D', 'DD'],
    ['纤维蛋白降解产物', '凝血功能', 'mg/L', '纤维蛋白(原)降解产物', '纤维蛋白原降解产物', '纤维蛋白降解产物', 'FDP'],
    ['谷丙转氨酶', '肝功能', 'U/L', '丙氨酸氨基转移酶', '丙氨酸转氨酶', '谷丙转氨酶', 'ALT', 'GPT'],
    ['谷草转氨酶', '肝功能', 'U/L', '天门冬氨酸氨基转移酶', '天冬氨酸氨基转移酶', '天冬氨酸转氨酶', '谷草转氨酶', 'AST', 'GOT'],
    ['总胆红素', '肝功能', 'μmol/L', '总胆红素', 'TBIL', 'T-BIL', 'TBil'],
    ['直接胆红素', '肝功能', 'μmol/L', '直接胆红素', 'DBIL', 'D-BIL', 'DBil'],
    ['总蛋白', '肝功能', 'g/L', '总蛋白', 'TP'],
    ['前白蛋白', '肝功能', 'mg/L', '前白蛋白', 'PA', 'PAB'],
    ['白蛋白', '肝功能', 'g/L', '白蛋白', 'ALB'],
    ['γ-谷氨酰转移酶', '肝功能', 'U/L', 'γ-谷氨酰转移酶', 'γ-谷氨酰转肽酶', '谷氨酰转移酶', '谷氨酰转肽酶', 'GGT', 'γ-GT'],
    ['碱性磷酸酶', '肝功能', 'U/L', '碱性磷酸酶', 'ALP'],
    ['尿素', '肾功能', 'mmol/L', '尿素氮', '尿素', 'BUN', 'UREA'],
    ['肌酐', '肾功能', 'μmol/L', '肌酐', 'CREA', 'SCr', 'Cr'],
    ['尿酸', '肾功能', 'μmol/L', '尿酸', 'UA'],
    ['估算肾小球滤过率', '肾功能', 'mL/min/1.73m²', '估算肾小球滤过率', '肾小球滤过率', 'eGFR'],
    ['钾', '电解质', 'mmol/L', '钾离子', '钾', 'K+', 'K'],
    ['钠', '电解质', 'mmol/L', '钠离子', '钠', 'Na+', 'Na'],
    ['氯', '电解质', 'mmol/L', '氯离子', '氯', 'Cl-', 'Cl'],
    ['钙', '电解质', 'mmol/L', '钙离子', '总钙', '钙', 'Ca2+', 'Ca'],
    ['镁', '电解质', 'mmol/L', '镁离子', '镁', 'Mg'],
    ['磷', '电解质', 'mmol/L', '无机磷', '磷', 'PHOS'],
    ['糖化血红蛋白', '血糖', '%', '糖化血红蛋白', 'HbA1c', 'HBA1C'],
    ['血糖', '血糖', 'mmol/L', '葡萄糖', '血糖', 'GLU', 'Glu'],
    ['肌钙蛋白I', '心肌标志物', '', '高敏肌钙蛋白I', '肌钙蛋白I', 'hs-cTnI', 'cTnI', 'TnI'],
    ['N末端B型利钠肽原', '心肌标志物', 'pg/mL', 'N末端B型利钠肽原', 'N端B型利钠肽原', 'NT-proBNP'],
    ['肌酸激酶同工酶', '心肌标志物', 'U/L', '肌酸激酶同工酶', 'CK-MB', 'CKMB'],
    ['肌酸激酶', '心肌标志物', 'U/L', '肌酸激酶', 'CK']
  ].map(([name, group, unit, ...aliases]) => ({name, group, unit, aliases}));
  const GROUPS = ['血常规', '炎症指标', '凝血功能', '肝功能', '肾功能', '电解质', '血糖', '心肌标志物'];
  const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 英文缩写前后不能紧挨字母数字（避免 APTT 里的 PT、CK-MB 里的 CK 之外的误配）。
  const MATCHERS = ITEMS.flatMap(item => item.aliases.map(alias => ({
    item, alias,
    re: /[A-Za-z]/.test(alias) ? new RegExp('(?<![A-Za-z0-9])' + escape(alias) + '(?![A-Za-z0-9])', 'i') : new RegExp(escape(alias))
  })));

  function findItem(line) {
    let best = null;
    for (const matcher of MATCHERS) {
      const match = matcher.re.exec(line);
      if (!match) continue;
      if (!best || match.index < best.index || (match.index === best.index && match[0].length > best.length)) {
        best = {item: matcher.item, index: match.index, length: match[0].length};
      }
    }
    return best;
  }
  function normalizeUnit(raw) {
    if (/FEU/i.test(raw)) return 'mg/L FEU';
    let unit = raw.replace(/\s+/g, '').replace(/^u(?=mol)/i, 'μ').replace(/ml/gi, 'mL').replace(/秒/, 's');
    if (/10(\^|\*|E|e)?9\/L/i.test(unit)) unit = U9;
    else if (/10(\^|\*|E|e)?12\/L/i.test(unit)) unit = '×10¹²/L';
    return unit;
  }
  const UNIT = /(?:×|x|\*)?\s*10\s*(?:\^|\*|E|e)?\s*(?:9|12)\s*\/\s*L|mg\/L\s*FEU|μmol\/L|umol\/L|mmol\/L|mg\/L|g\/L|U\/L|IU\/L|mm\/h|ng\/mL|pg\/mL|μg\/mL|ug\/mL|mL\/min(?:\/1\.73m[²2])?|%|秒|s(?![A-Za-z])/i;

  // 解析一行：项目、结果、单位、↑↓（原文标记或按原文参考范围判断）。
  function parseLine(line) {
    const found = findItem(line);
    if (!found) return null;
    const rest = line.slice(found.index + found.length).replace(/[（(][^）)]*[）)]/g, ' ');
    // 结果是第一个独立的数字：不紧挨字母（跳过 HbA1c、Ca2+ 这类缩写里的数字）。
    const value = /([<>≤≥＜＞])?\s*(?<![A-Za-z\d.])(\d+(?:\.\d+)?)(?![A-Za-z\d])/.exec(rest);
    if (!value) return null;
    const after = rest.slice(value.index + value[0].length);
    const unitMatch = UNIT.exec(after.split(/\d+(?:\.\d+)?\s*(?:-|－|—|~|～|至)/)[0]);
    const unit = unitMatch ? normalizeUnit(unitMatch[0]) : found.item.unit;
    const number = Number(value[2]);
    let flag = '';
    let judged = false;
    const mark = /[↑↓]|(?<![A-Za-z])[HL](?![A-Za-z/])|偏高|偏低/.exec(after.replace(UNIT, ' '));
    if (mark) {
      flag = /[↑H]|高/.test(mark[0]) ? '↑' : '↓';
      judged = true;
    } else {
      const range = /(\d+(?:\.\d+)?)\s*(?:-|－|—|~|～|--|至)\s*(\d+(?:\.\d+)?)/.exec(after);
      const upper = /[<＜≤]\s*(\d+(?:\.\d+)?)/.exec(after);
      if (range && !value[1]) {
        judged = true;
        if (number < Number(range[1])) flag = '↓';
        else if (number > Number(range[2])) flag = '↑';
      } else if (upper && !value[1]) {
        judged = true;
        if (number > Number(upper[1])) flag = '↑';
      } else if (/[<≤＜]/.test(value[1] || '') && (upper || range) && number <= Number(upper ? upper[1] : range[2])) {
        judged = true; // 「<0.05」且上限 0.5：低于检测下限，视为在范围内。
      }
    }
    const shown = (value[1] ? value[1].replace('＜', '<').replace('＞', '>') : '') + value[2];
    return {name: found.item.name, group: found.item.group, value: shown, unit, flag, judged};
  }

  // 整理整段原文：每行最多识别一个项目，同名项目只取第一次出现。
  function parse(text) {
    const items = [];
    const unknown = [];
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      const item = parseLine(line);
      if (!item) { unknown.push(line); continue; }
      if (!items.some(other => other.name === item.name)) items.push(item);
    }
    return {items, unknown};
  }
  const phrase = item => item.name + item.value + item.unit + item.flag;
  // mode：all 全部列出；abnormal 只写异常项。返回病历句子和给医生的提示。
  function sentence(items, mode = 'all') {
    if (!items.length) return {text: '', note: '没有识别到检验项目。'};
    const allJudged = items.every(item => item.judged);
    const chosen = mode === 'abnormal' ? items.filter(item => item.flag) : items;
    const groups = GROUPS.map(group => [group, chosen.filter(item => item.group === group)]).filter(([, list]) => list.length);
    let text = groups.map(([group, list]) => group + '示' + list.map(phrase).join('，')).join('；');
    let note = '';
    if (mode === 'abnormal') {
      if (!allJudged) note = '部分项目原文没有参考范围或↑↓标记，无法判断是否异常，只列出了能判断的异常项，请核对原文。';
      if (!chosen.length) text = allJudged ? '所列检验项目均在参考范围内' : '';
      else if (allJudged) text += '，余所列项目在参考范围内';
    } else if (!allJudged) note = '部分项目原文没有参考范围或↑↓标记，未标注是否异常，请核对原文。';
    return {text: text ? text + '。' : '', note};
  }

  globalThis.HajimiWriterLabs = Object.freeze({ITEMS, GROUPS, parseLine, parse, sentence});
})();
