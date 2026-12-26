import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Box3, Vector3} from 'three';
import {appearance, setFinish} from '../js/anatomy-materials.mjs';

function sample(name, layer) {
  const boundingBox = new Box3(new Vector3(-.02, -.04, -.02), new Vector3(.02, .04, .02));
  return appearance({name, geometry: {boundingBox}}, layer);
}

test('左膝和独立右膝的肌腱、肌肉各有明确的教学走向，指示符不画纤维', () => {
  for (const name of ['spl/manifest', 'spl/teaching', 'context/manifest']) {
    const {parts} = JSON.parse(readFileSync(new URL('../content/anatomy/' + name + '.json', import.meta.url)));
    for (const {id, layer, parent, guideType} of parts) {
      if (parent) continue;
      const ink = sample(id, layer);
      if (guideType) assert.equal(ink.atlasKind.value, 0, id);
      else if (['muscle','tendon'].includes(layer) || ['SPL35','UM13'].includes(id)) {
        assert.equal(ink.atlasKind.value, layer === 'muscle' ? 2 : 3, id);
        const {x, y, z} = ink.course.value;
        assert.ok(Math.abs(Math.hypot(x,y,z) - 1) < 1e-6, id);
      }
    }
  }
  assert.ok(sample('SPL13', 'muscle').course.value.x > 0);
  assert.ok(sample('SPL12', 'muscle').course.value.x < 0);
  assert.ok(sample('UM20', 'muscle').course.value.x < 0);
  assert.equal(sample('SPL12', 'muscle').junction.value.w, 0);
});

test('原分割无需材质图，两个教学密度共用可过滤的程序纹理', () => {
  const a = sample('SPL13', 'muscle'), b = sample('EDQT', 'tendon');
  setFinish(a, false, false);
  assert.equal(a.surfaceTile.value, null);
  setFinish(a, true, true);
  setFinish(b, true, false);
  assert.equal(a.surfaceTile.value, b.surfaceTile.value);
  assert.equal(a.surfaceTile.value.generateMipmaps, true);
  assert.equal(a.finish.value, 1);
  assert.equal(b.finish.value, 2);
  setFinish(a, false, false);
  assert.equal(a.finish.value, 0);
});
