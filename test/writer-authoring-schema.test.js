import test from 'node:test';
import assert from 'node:assert/strict';
import {authoringSchema} from '../scripts/writer-authoring-schema.mjs';

const Core = globalThis.HajimiWriterCore;
const Modules = globalThis.HajimiWriterModules;
const Packs = globalThis.HajimiWriterPacks;

test('generated authoring reference lists precisely the runtime copyable slots and identifiers', () => {
  const schema = authoringSchema();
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
  assert.ok(!schema.documents.find(doc => doc.type === 'admission').slots.some(slot => slot.id === 'identity'));
  assert.equal(schema.documents.find(doc => doc.type === 'admission').slots.find(slot => slot.id === 'past').packOmit, true);
});
