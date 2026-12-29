import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {before, test} from 'node:test';
import {Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {timeline} from '../js/anatomy-player.mjs';
import {assembly, sample} from '../js/anatomy-stage.mjs';

const read = file => readFileSync(new URL('../content/anatomy/' + file, import.meta.url));
const board = JSON.parse(read('procedures/tha.json'));
const {shots, registration} = board;
const v = a => new Vector3(...a);
const center = v(registration.center);
const sources = new Map();
let rig;
before(async () => {
  for (const file of ['context', 'leg', 'skin', 'routes']) {
    const glb = gunzipSync(read('context/' + file + '.glb.gz'));
    const {scene} = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length), '');
    scene.traverse(mesh => {
      if (!mesh.isMesh) return;
      const g = mesh.geometry;
      if (!g.attributes.normal) g.computeVertexNormals();
      sources.set(mesh.name, g.scale(1000,1000,1000));
    });
  }
  const original = sources.get('UM1').attributes.position.array.slice();
  rig = assembly(board, sources);
  assert.deepEqual(sources.get('UM1').attributes.position.array, original);
});

function pose(number, fraction) {
  rig.pose(shots[number - 1], fraction);
  rig.scene.updateMatrixWorld(true);
}
const node = name => rig.nodes.get(name);
const at = (name, p) => p.clone().applyMatrix4(node(name).group.matrixWorld);

test('THA 按分镜时长而非参考视频的时间点定位，任意拖动都能到达末帧', () => {
  const {duration, starts, frame} = timeline(shots);
  assert.equal(board.review, 'pending');
  assert.equal(board.pending.length, 5);
  assert.deepEqual(shots.map(s => s.seconds), [5,6,6,6,6,6,6,6,6,6,7,6,6,7,6,6,7,7,6,7,6,6,6,5]);
  assert.equal(duration, 147);
  assert.equal(frame(-1).time, 0);
  assert.deepEqual(frame(150), {index:23, time:147, fraction:1});
  assert.equal(shots[22].reference, '02:18');
  assert.equal(starts[22], 136);
  assert.deepEqual(shots[4].labels.map(mark => mark[0]), ['股神经','股动脉','股静脉']);
  assert.ok(shots[4].labels.every(([,p], i, rows) => i === 0 || p[0] > rows[i-1][1][0]));
  const ids = new Set(board.nodes.map(n => n.id));
  assert.equal(ids.size, board.nodes.length);
  shots.forEach((shot, index) => {
    assert.equal(frame(starts[index]).index, index);
    assert.equal(frame(starts[index] + shot.seconds - .01).index, index);
    assert.ok(shot.caption && shot.title && shot.action && shot.preset in board.presets);
    assert.equal(shot.camera.length, 7);
    for (const [,point, , ,target] of shot.labels) {
      assert.equal(point.length, 3);
      assert.ok(!target || ids.has(target));
    }
    for (const [key, curve] of Object.entries({...board.presets[shot.preset], ...shot.tracks})) {
      const [name, prop] = key.split('.');
      assert.ok(ids.has(name), key);
      assert.ok(!prop || ['spin','turn','roll','move','lift','light','open'].includes(prop), key);
      if (Array.isArray(curve)) {
        assert.equal(curve.length%2, 0);
        for (let i = 0; i < curve.length; i += 2) {
          assert.ok(curve[i] >= 0 && curve[i] <= 1 && (!i || curve[i] > curve[i-2]), key);
          assert.ok(Number.isFinite(sample(curve, curve[i])));
        }
      }
    }
    pose(index + 1, .5);
    assert.ok([...rig.nodes.values()].some(n => n.surfaces.length && n.group.visible && n.group.parent.visible));
  });
});

test('两半截骨面与 UM1 的真实交线共面，髓腔入口在截骨面上', () => {
  const {normal, loops} = rig.cuts.neck;
  assert.equal(loops.length, 1);
  assert.equal(loops[0].length, 98);
  const onPlane = p => Math.abs(p.clone().sub(v(registration.neck)).dot(normal)) < .0002;
  assert.ok(loops[0].every(onPlane));
  assert.ok(onPlane(v(registration.entry)));
  const face = node('face').surfaces[0].mesh.geometry.attributes.position;
  assert.deepEqual(face.array, node('head').surfaces[1].mesh.geometry.attributes.position.array);
  for (let i = 0; i < face.count; ++i) assert.ok(onPlane(new Vector3().fromBufferAttribute(face, i)));
  for (const side of [0,1]) {
    const points = rig.cuts.neck.sides[side].attributes.position;
    for (let i = 0; i < points.count; i++) {
      const distance = new Vector3().fromBufferAttribute(points, i).sub(v(registration.neck)).dot(normal);
      assert.ok(side ? distance >= -.0002 : distance <= .0002);
    }
  }
});

test('打入轴、杯衬与头的间隙以及复位后全程同心，倒播定位无需前一帧', () => {
  const socket = v(registration.socket);
  const canal = v(registration.canal);
  const entry = v(registration.entry);
  const onAxis = (point, direction) => point.clone().cross(direction).length() < .0001;
  const cup = node('cup').spec.items[0];
  const liner = node('liner').spec.items[0];
  const ball = node('ball').surfaces[0].mesh.geometry.attributes.position;
  assert.ok(cup.radius > cup.inside && cup.inside > liner.radius && liner.radius > liner.inside);
  for (let i = 0; i < ball.count; ++i) {
    assert.ok(new Vector3().fromBufferAttribute(ball, i).distanceTo(center) < liner.inside);
  }
  for (let i = 0; i <= 40; i++) {
    const t = i/40;
    for (const [name, step] of [['cup',14],['liner',15]]) {
      pose(step, t);
      const delta = at(name, center).sub(center);
      assert.ok(onAxis(delta, socket) && delta.dot(socket) >= -.0001);
      if (i === 40) assert.ok(delta.length() < .0001);
    }
    pose(18, t);
    const delta = at('stem', entry).sub(at('shaft', entry));
    assert.ok(onAxis(delta, canal.clone().transformDirection(node('shaft').group.matrixWorld)));
    pose(20, t);
    if (t >= .61) assert.ok(onAxis(at('ball', center).sub(center), socket));
    pose(21, t);
    for (const name of ['cup', 'liner', 'ball']) assert.ok(at(name, center).distanceTo(center) < .0001);
  }
  pose(1, 0);
  assert.equal(node('limb').group.visible, false);
  pose(24, 1);
  assert.ok(at('ball', center).distanceTo(center) < .0001);
  assert.equal(node('head').group.visible, false);
});

test('换械时同一通道内只有一件器械，敲击至接触面即停止', () => {
  const tracks = shots[16].tracks;
  const hammer = shots[13].tracks;
  const axis = v(registration.socket);
  const limit = (name, choose) => {
    let value;
    for (const {mesh} of node(name).surfaces) {
      const points = mesh.geometry.attributes.position;
      for (let i = 0; i < points.count; i++) {
        const along = new Vector3().fromBufferAttribute(points, i).sub(center).dot(axis);
        value = value === undefined ? along : choose(value, along);
      }
    }
    return value;
  };
  const gap = limit('mallet', Math.min) - limit('seater', Math.max);
  const strikes = [];
  for (let i = 0; i <= 1000; i++) {
    const t = i / 1000;
    assert.ok(['opener', 'small', 'large'].filter(k => sample(tracks[k], t) > 0).length <= 1);
    if (sample(hammer.mallet, t) === 0) continue;
    const distance = gap + sample(hammer['mallet.move'], t) - sample(hammer['seater.move'], t);
    assert.ok(distance >= 0);
    if (distance < .002) strikes.push(t);
  }
  assert.equal(strikes.length, 2);
});
