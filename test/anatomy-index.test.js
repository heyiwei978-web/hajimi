import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const selection = JSON.parse(readFileSync(new URL('../scripts/anatomy/selection.json', import.meta.url)));

test('IS-A 膝关节预选表区分 FMA、BP 与官方 ELEMENT，不混用 PART-OF 编号', () => {
  const pairs = [
    ['FMA24474','BP8920','FJ3365'], ['FMA24475','BP9042','FJ3259'],
    ['FMA24477','BP8031','FJ3387'], ['FMA24478','BP9202','FJ3282'],
    ['FMA24486','BP8390','FJ3381'], ['FMA24487','BP8378','FJ3275'],
    ['FMA24480','BP8009','FJ3366'], ['FMA24481','BP8251','FJ3260'],
    ['FMA58776','BP5628','FJ1423'], ['FMA58777','BP8856','FJ1423M']
  ];
  const ids = new Map(selection.map(p => [p.id, p]));
  assert.equal(ids.size, selection.length);
  for (const [id, bp, element] of pairs) {
    const p = ids.get(id);
    assert.equal(p.representation, bp);
    assert.equal(p.expectedElement, element);
  }
  const knee = selection.filter(p => p.region === '膝关节');
  assert.equal(new Set(knee.map(p => p.expectedElement)).size, knee.length);
  for (const p of knee) {
    const pair = knee.filter(q => q.key === p.key);
    assert.deepEqual(pair.map(item => item.side).sort(), ['left', 'right']);
    assert.match(p.expectedElement, /^FJ[0-9]+M?$/);
    assert.ok(p.en.includes(p.side));
  }
});
