"""Check the rendered THA exposure against the decoded right hip, without WebGL.

Run from repository root with node_modules, numpy and python-fcl installed.
The defaults cover every frame at 24 Hz, the end pose and contact boundaries.
"""
import itertools
import json
from pathlib import Path
import subprocess
import sys

import fcl
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
SAMPLE = r"""
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {contactPositions} from './js/anatomy-transport.mjs';
import {assembly} from './js/anatomy-stage.mjs';
import {createExposure} from './js/anatomy-exposure.mjs';
import {gunzipSync} from 'node:zlib';
import {readFileSync,writeSync} from 'node:fs';

const board = JSON.parse(readFileSync('content/anatomy/procedures/tha.json'));
const read = name=>gunzipSync(readFileSync('content/anatomy/context/'+name+'.gz'));
const bin = read('contact.bin'), start=bin.readUInt32LE()+4;
const {parts} = JSON.parse(bin.subarray(4,start));
const sources = new Map();
for (const file of ['context','leg','routes','skin']) {
  const b=read(file+'.glb');
  const {scene}=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'');
  scene.traverse(({name,geometry:g})=>{
    if (!g) return;
    if (!g.attributes.normal) g.computeVertexNormals();
    const part=parts[name], v=g.attributes.position;
    if (part?.offset!=null) v.array.set(contactPositions(v.array,bin.subarray(start),part));
    sources.set(name,g.scale(1000,1000,1000));
  });
}
const {nodes}=assembly(board,sources);
const field=createExposure(board,sources,nodes.get('diseased').surfaces[0].mesh.geometry);
const hooks = field.root.children.filter(o=>o.name.startsWith('hook'));
// Check the inherited contacts independently in the unaltered atlas frame.
const sourceMeshes = Object.fromEntries(['UM1','NRFE','ARFA','VEFV'].map(k=>['base:'+k,sources.get(k)]));
const bodies = field.root.children.filter(o=>o.isMesh && o.name);
const geo = {...sourceMeshes,...Object.fromEntries(bodies.map(m=>[m.name,m.geometry]))};
for(const g of hooks) for(const [i,m] of g.children.entries()) geo[g.name+'/'+i]=m.geometry.clone().scale(...g.scale.toArray());
if (bodies.length!==14 || hooks.length!==2) throw Error('Missing surfaces');
const write = b=>{for(let i=0;i<b.length;)i+=writeSync(1,b,i,b.length-i)};
const line = x=>write(Buffer.from(JSON.stringify(x)+'\n'));
line(Object.fromEntries(Object.entries(geo).map(([k,g])=>[k,[g.attributes.position.count,
  g.index ? [...g.index.array] : Array.from({length:g.attributes.position.count},(_,i)=>i)]])));
const seen = {};
for (const t of JSON.parse(process.argv[1])) {
  field.update(t);
  const positions={};
  for (const [k,g] of Object.entries(geo)) {
    const p=g.attributes.position;
    if(seen[k]!==p.version) positions[k]=p.array;
    seen[k]=p.version;
  }
  line([t,Object.keys(positions),Object.fromEntries(hooks.filter(g=>g.visible).map(g=>[g.name,[g.position.toArray(),g.quaternion.toArray()]]))]);
  for(const p of Object.values(positions)) write(Buffer.from(p.buffer,p.byteOffset,p.byteLength));
}
"""


def collision_model(vertices, faces):
    assert np.isfinite(vertices).all()
    model = fcl.BVHModel()
    model.beginModel(len(faces), len(vertices))
    model.addSubModel(vertices, faces)
    model.endModel()
    return fcl.CollisionObject(model)


def check(hz):
    times = sorted(set([i / hz for i in range(15 * hz + 1)] +
                       [.52, 2.52, 4.34, 5.08, 5.14, 5.59, 5.63, 6.36, 7.52, 7.77, 7.89, 11.25, 13.25, 14.12]))
    source = subprocess.Popen(['node', '--input-type=module', '-e', SAMPLE, json.dumps(times)],
                              cwd=ROOT, stdout=subprocess.PIPE)
    stream = source.stdout
    shape = json.loads(stream.readline())
    faces = {k: np.array(index).reshape(-1, 3) for k, (_, index) in shape.items()}
    bodies = [k for k in shape if not k.startswith(('hook','base:'))]
    pairs = list(itertools.combinations(bodies, 2))
    models = {}
    collisions = {}
    baseline = {}
    minimum = float('inf')
    request = fcl.CollisionRequest(num_max_contacts=100000, enable_contact=True)
    def contacts(a, b):
        result = fcl.CollisionResult()
        fcl.collide(models[a], models[b], request, result)
        return {(c.b1, c.b2) for c in result.contacts}
    for t in times:
        stamp, changed, hooks = json.loads(stream.readline())
        assert stamp == t
        for k in changed:
            data = stream.read(12 * shape[k][0])
            pos = np.frombuffer(data, '<f4').reshape(-1, 3).astype(float)
            models[k] = collision_model(pos, faces[k])
        for a, b in pairs:
            if not {a, b}.intersection(changed):
                continue
            if t == 0 and 'base:' + a in models and 'base:' + b in models:
                hits = contacts('base:' + a, 'base:' + b)
                if hits:
                    baseline[(a, b)] = hits
            if contacts(a, b) - baseline.get((a, b), set()):
                collisions.setdefault(a + '/' + b, []).append(t)
        for key, (position, rotation) in hooks.items():
            for part in ('/0', '/1'):
                tool = models[key + part]
                tool.setTransform(fcl.Transform(np.roll(np.array(rotation), 1), np.array(position)))
                for protected in ('NRFE', 'ARFA', 'VEFV'):
                    distance = fcl.distance(tool, models[protected], fcl.DistanceRequest(), fcl.DistanceResult())
                    minimum = min(minimum, distance)
    assert source.wait() == 0
    print(json.dumps(dict(hz=hz, samples=len(times), bodies=bodies, pairs=len(pairs),
                          original_triangle_pairs={'/'.join(k):len(v) for k,v in baseline.items()},
                          new_intersections={k: [min(v), max(v)] for k, v in collisions.items()},
                          min_hook_bundle_scene_distance=round(minimum, 3)), indent=2))
    assert not collisions and minimum > 0


if __name__ == '__main__':
    check(int(sys.argv[1]) if len(sys.argv) > 1 else 24)
