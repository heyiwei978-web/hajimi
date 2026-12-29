import assert from 'node:assert/strict';
import {readFileSync, readdirSync, writeFileSync} from 'node:fs';

const root = new URL('../content/diseases/', import.meta.url);
const slug = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const categories = ['关节', '骨折', '脊柱', '运动医学', '手外科', '足踝', '感染', '代谢性骨病'];
const emptyCase = {
  isExample: true, ageGroup: '', sex: '', complaint: '', examination: '',
  imagingFindings: '', diagnosis: '', treatment: '', followUp: ''
};
const emptyFields = ['indications', 'contraindications', 'imaging', 'staging', 'classification',
  'differentialDiagnosis', 'references'];
const read = url => JSON.parse(readFileSync(url, 'utf8'));
const label = value => typeof value === 'string' && value.trim() === value && value.length > 0
  && value.length <= 120 && !/[<>\r\n]/.test(value);

function checkKeys(item, keys, at) {
  assert.deepEqual(Object.keys(item).sort(), keys.sort(), at + ' 字段缺失或多余');
}

// Skeletons only. Publishing reviewed content will need a separate review and renderer.
// No case fields, source text or imaging references are shipped to the browser.
export function validateDisease(item, id) {
  checkKeys(item, ['id', 'name', 'english', 'category', 'site', 'aliases', 'cases', 'procedures',
    'demos', 'bookQuery', ...emptyFields], id);
  assert.equal(item.id, id, id + ' 与登记不符');
  assert.ok([item.name, item.english, item.site].every(label), id + ' 名称或部位缺失');
  assert.ok(categories.includes(item.category), id + ' 分类未登记');
  assert.equal(item.bookQuery, item.name, id + ' 检索词须为中文病名');
  assert.ok(Array.isArray(item.aliases) && item.aliases.length && item.aliases.every(label)
    && new Set(item.aliases).size === item.aliases.length, id + ' 别名缺失或重复');
  assert.deepEqual(item.cases, [emptyCase], id + ' 仅允许空示例病例');
  for (const key of emptyFields) assert.deepEqual(item[key], [], id + ' ' + key + ' 须留空');
  assert.ok(Array.isArray(item.procedures) && Array.isArray(item.demos), id + ' 术式及演示须为数组');
  const available = new Set();
  for (const procedure of item.procedures) {
    checkKeys(procedure, ['id', 'name', 'source', 'status'], id + ' 术式');
    assert.ok(label(procedure.id) && slug.test(procedure.id) && !available.has(procedure.id)
      && label(procedure.name) && procedure.source === '' && procedure.status === 'pending', id + ' 仅允许待审术式名');
    available.add(procedure.id);
  }
  const seen = new Set();
  for (const demo of item.demos) {
    checkKeys(demo, ['id', 'procedureId', 'status'], id + ' 演示');
    assert.ok(label(demo.id) && slug.test(demo.id) && !seen.has(demo.id)
      && available.delete(demo.procedureId) && demo.status === 'not-connected', id + ' 演示引用或状态无效');
    seen.add(demo.id);
  }
  assert.equal(available.size, 0, id + ' 缺少演示占位');
}

export function validateRegistry(ids, files) {
  assert.ok(Array.isArray(ids) && ids.length && ids.every(id => label(id) && slug.test(id) && id !== 'index'), '病种登记值无效');
  assert.equal(new Set(ids).size, ids.length, '病种 slug 重复');
  assert.deepEqual(files.filter(file => file.endsWith('.json')).sort(),
    ['index.json', ...ids.map(id => id + '.json')].sort(), '病种文件和登记表不一致');
}

export function readDiseases(directory = root) {
  const ids = read(new URL('index.json', directory));
  validateRegistry(ids, readdirSync(directory));
  return ids.map(id => {
    const item = read(new URL(id + '.json', directory));
    validateDisease(item, id);
    const {name, english, category, site, aliases, procedures, demos, bookQuery} = item;
    return {id, name, english, category, site, aliases, procedures, demos, bookQuery};
  });
}

export function writeDiseases(output) {
  const entries = readDiseases();
  const data = {categories: categories.filter(c => entries.some(item => item.category === c)), entries};
  writeFileSync(new URL('diseases-data.js', output), 'window.HAJIMI_DISEASES=' + JSON.stringify(data) + ';\n');
}
