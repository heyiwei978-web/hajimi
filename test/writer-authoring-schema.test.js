import test from 'node:test';
import assert from 'node:assert/strict';
import {authoringSchema} from '../scripts/writer-authoring-schema.mjs';

const Core = globalThis.HajimiWriterCore;
const Modules = globalThis.HajimiWriterModules;
const Packs = globalThis.HajimiWriterPacks;

test('generated authoring reference lists precisely the runtime copyable slots and identifiers', () => {
  const schema = authoringSchema();
  assert.deepEqual(schema.documents.map(doc => doc.type), Core.DOCS.map(doc => doc.type));
  for (const doc of schema.documents) {
    const definition = Core.docDef(doc.type);
    assert.deepEqual(doc.slots.map(slot => slot.id), definition.fields.filter(Core.copyable).map(field => field.id));
    for (const slot of doc.slots) {
      const module = {id: 'fixture-module', title: 'Fixture', category: 'other',
        slots: [{doc: doc.type, slot: slot.id}], output: {lines: ['Synthetic fixture']}, ready: false};
      assert.deepEqual(Modules.problems(module), [], doc.type + '.' + slot.id);
      const key = doc.repeat ? 'postday-1' : doc.type;
      const pack = {id: 'pack-fixture', title: 'Fixture', diagnosis: 'Synthetic fixture',
        treatment: {kind: 'surgery', name: 'Synthetic operation'},
        docs: {[key]: {[slot.id]: 'Synthetic fixture'}}, ready: false};
      assert.deepEqual(Packs.problems(pack), [], key + '.' + slot.id);
    }
  }
  assert.deepEqual(schema.pack.builtins, Packs.BUILTIN);
  assert.deepEqual(schema.module.parameterTypes, Modules.PARAM_TYPES);
  assert.deepEqual(schema.module.categories, Modules.CATEGORIES);
});

test('authoring reference follows hospital forms and excludes locked or selected fields', () => {
  const {documents, pack} = authoringSchema();
  const slots = type => documents.find(doc => doc.type === type).slots;
  assert.ok(!documents.some(doc => doc.type === 'admission'));
  assert.ok(slots('first').some(slot => slot.id === 'complaint' && slot.required));
  assert.ok(slots('first').some(slot => slot.id === 'aux' && !slot.required));
  assert.ok(!slots('first').some(slot => ['identity', 'vitals', 'signature'].includes(slot.id)));
  assert.deepEqual(slots('attending').map(slot => slot.id), ['record']);
  assert.deepEqual(slots('postop').map(slot => slot.id), ['surgery', 'care']);
  assert.ok(!slots('discharge').some(slot => slot.id === 'admission'));
  assert.ok(documents.every(doc => doc.slots.every(slot => !Object.hasOwn(slot, 'packOmit'))));
  assert.deepEqual(pack.secondSurgeryDocuments, ['discussion2', 'preop2', 'operation2', 'postop2']);
});
