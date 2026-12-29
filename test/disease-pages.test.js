import test from 'node:test';
import assert from 'node:assert/strict';
import {readDiseases, validateDisease, validateRegistry} from '../scripts/disease-pages.mjs';

test('registry rejects duplicates, missing and unregistered data files or invalid paths', () => {
  const files = ['index.json', 'example.json'];
  validateRegistry(['example'], files);
  assert.throws(() => validateRegistry(['example', 'example'], files), /重复/);
  assert.throws(() => validateRegistry(['example', 'missing'], files), /不一致/);
  assert.throws(() => validateRegistry(['example'], [...files, 'extra.json']), /不一致/);
  assert.throws(() => validateRegistry(['../example'], files), /无效/);
  assert.throws(() => validateRegistry([], ['index.json']), /无效/);
});

test('disease registry, file names and review states agree', () => {
  const entries = readDiseases();
  assert.equal(new Set(entries.map(entry => entry.id)).size, entries.length);
  for (const entry of entries) {
    assert.ok(!('cases' in entry) && !('imaging' in entry));
    assert.equal(entry.bookQuery, entry.name);
  }
});

test('skeleton build rejects extra data, clinical text, approved procedures and dangling demos', () => {
  const item = {
    id: 'example', name: '示例', english: 'Example', category: '关节', site: '髋',
    aliases: ['别名'], bookQuery: '示例',
    cases: [{isExample: true, ageGroup: '', sex: '', complaint: '', examination: '',
      imagingFindings: '', diagnosis: '', treatment: '', followUp: ''}],
    indications: [], contraindications: [], staging: [], classification: [], differentialDiagnosis: [],
    imaging: [], references: [],
    procedures: [{id: 'example', name: '术式占位', status: 'pending', source: ''}],
    demos: [{id: 'preview', procedureId: 'example', status: 'not-connected'}]
  };
  validateDisease(item, 'example');
  for (const change of [
    {id: 'other'}, {name: ''}, {aliases: []}, {category: '未知'}, {site: null}, {bookQuery: '其他'},
    {cases: [{...item.cases[0], extra: ''}]}, {cases: [{...item.cases[0], diagnosis: '正文'}]},
    {indications: ['正文']}, {contraindications: [{}]}, {imaging: [{src: '/example'}]},
    {procedures: [{...item.procedures[0], status: 'approved'}]},
    {demos: []}, {demos: [{...item.demos[0], status: 'connected'}]},
    {demos: [{...item.demos[0], procedureId: 'missing'}]}
  ]) assert.throws(() => validateDisease({...item, ...change}, 'example'), /example/);
  const missing = {...item};
  delete missing.references;
  assert.throws(() => validateDisease(missing, 'example'), /字段/);
});
