// Machine-readable authoring reference; uses the actual runtime validators and document definitions.
import {fileURLToPath} from 'node:url';
import '../js/writer-core.js';
import '../js/writer-modules.js';
import '../js/writer-packs.js';

const Core = globalThis.HajimiWriterCore;
const Modules = globalThis.HajimiWriterModules;
const Packs = globalThis.HajimiWriterPacks;

export function authoringSchema() {
  const documents = Core.DOCS.map(doc => ({
    type: doc.type,
    title: doc.title,
    surgery: Boolean(doc.surgery),
    repeat: Boolean(doc.repeat),
    slots: doc.fields.filter(Core.copyable).map(field => ({
      id: field.id, name: field.name, kind: field.kind, required: field.required, packOmit: Boolean(field.packOmit)
    }))
  }));
  return {
    documents,
    module: {categories: Modules.CATEGORIES, parameterTypes: Modules.PARAM_TYPES},
    pack: {builtins: Packs.BUILTIN, secondSurgeryDocuments: Core.SECOND.map(type => type + '2'),
      dailyKeyExamples: ['postday-1', 'postday2-1']}
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(JSON.stringify(authoringSchema(), null, 2));
