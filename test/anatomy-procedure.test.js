import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {before, test} from 'node:test';
import {Box3, Frustum, Matrix4, OrthographicCamera, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createExposure, exposureState} from '../js/anatomy-exposure.mjs';
import {timeline} from '../js/anatomy-player.mjs';
import {assembly, cameraFrame, sample, travel} from '../js/anatomy-stage.mjs';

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
  assert.deepEqual(shots.map(s => s.seconds), [3.25,3.5,3.25,3.5,3.5,3.5,7,4,4,3.25,4,4,4,4,3.75,4,4,4,3.75,4,3.75,3.25,3.75,3.75]);
  assert.equal(duration, 92.75);
  assert.equal(frame(-1).time, 0);
  assert.deepEqual(frame(150), {index:23, time:92.75, fraction:1});
  assert.equal(shots[22].reference, '02:18');
  assert.equal(starts[22], 85.25);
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
  const passes = shots[16].passes;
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
    assert.ok(['opener', 'small', 'large'].filter(k => travel(passes[k],t) < 1).length <= 1);
    if (sample(hammer.mallet, t) === 0) continue;
    const distance = gap + sample(hammer['mallet.move'], t) - sample(hammer['seater.move'], t);
    assert.ok(distance >= 0);
    if (distance < .002) strikes.push(t);
  }
  assert.equal(strikes.length, 2);
});

test('24 镜运动连续，机位边界重合，任意 0.8 秒窗口内均有运镜', () => {
  for (const [i,shot] of shots.entries()) {
    const frame = t => cameraFrame(shots, i, t);
    const poses = Array.from({length:101}, (_, j) => frame(j/100));
    const rays = poses.map(p => new Vector3().setFromSphericalCoords(1,(90-p[6])*Math.PI/180,p[5]*Math.PI/180));
    let arc = 0;
    for (let j = 1; j < rays.length; ++j) arc += rays[j].angleTo(rays[j-1])*180/Math.PI;
    assert.ok(arc <= 40.001,shot.title);
    for (let j = 0; j+20 < poses.length; j++) {
      assert.ok(poses.slice(j+1,j+21).some(p => p.some((n,k) => Math.abs(n-poses[j][k])>.01)),shot.title);
    }
    if (!i) continue;
    const last = cameraFrame(shots,i-1,1);
    frame(0).forEach((v,k) => assert.ok(Math.abs(v-last[k])<1e-7, shot.title));
    pose(i,1);
    const visible = () => [...rig.nodes.values()].filter(n => n.group.visible && n.group.parent.visible);
    const from = new Map(visible().map(n => [n,n.group.matrixWorld.clone()]));
    pose(i+1,0);
    for (const n of visible()) if (from.has(n)) {
      const prev = from.get(n).elements;
      assert.ok(n.group.matrixWorld.elements.every((v,k) => Math.abs(v-prev[k])<.0001), shot.title+' '+n.spec.id);
    }
  }
});

test('进退场仅用位移，器械无方块占位，工作阶段锯片摆动而握柄保持稳定', () => {
  const seen = new Set();
  for (const [i,shot] of shots.entries()) {
    for (const [id,pass] of Object.entries(shot.passes || {})) {
      const n = node(id);
      if (!n.spec.instrument) continue;
      seen.add(id);
      const [a,b,c,d] = pass;
      assert.ok(a < b && b < c && c < d);
      assert.ok(Math.abs(travel(pass,(a+b)/2)-.125)<1e-6);
      assert.ok(Math.abs(travel(pass,(c+d)/2)-.125)<1e-6);
      assert.equal(travel(pass,0),1);
      assert.equal(travel(pass,1),1);
      pose(i+1,(b+c)/2);
      assert.ok(n.group.visible && n.group.parent.visible);
      assert.ok(n.surfaces.every(s => s.mesh.material.opacity === 1 && s.item.shape !== 'box'));
      assert.ok(n.surfaces.every(s => s.mesh.geometry.attributes.position.array.every(Number.isFinite)));
    }
  }
  assert.deepEqual(seen, new Set(board.nodes.filter(n => n.instrument).map(n => n.id)));
  pose(11,.45);
  const saw = node('saw');
  const blade = saw.surfaces[0].mesh;
  const grip = saw.surfaces[1].mesh;
  const turn = blade.quaternion.clone();
  const steady = grip.quaternion.clone();
  pose(11,.469);
  assert.ok(turn.angleTo(blade.quaternion) > .01);
  assert.ok(steady.angleTo(grip.quaternion) < 1e-6);
  assert.ok(turn.angleTo(steady) < .053);
});

test('臼杯与股骨柄各二次敲击，同步落座，试模对照不移动假体', () => {
  for (const [num,id,face,hammer,axis] of [[14,'cup','seater','mallet',registration.socket],[18,'stem','stemTool','stemMallet',registration.canal]]) {
    const tracks = shots[num-1].tracks;
    const along = (name,t) => sample(tracks[name+'.move'],t);
    const hits = [];
    for (let i = 450; i <= 735; ++i) {
      const t = i/1000;
      assert.equal(along(id,t),along(face,t));
      const gap = along(hammer,t) - along(face,t);
      assert.ok(gap >= -1e-6);
      if (Math.abs(gap) < 1e-5) hits.push(i);
    }
    assert.deepEqual(hits, [544,700]);
    assert.ok(along(id,.544) > along(id,.7));
    assert.equal(along(id,1),0);
    assert.deepEqual(node(id).spec.shift,axis);
    pose(num,.6);
    const n = node(id);
    const source = n.group.matrixWorld.clone();
    const tint = n.surfaces[0].mesh.material.color.clone();
    rig.pose(shots[num-1],.6,true);
    assert.ok(n.group.matrixWorld.equals(source));
    assert.ok(!n.surfaces[0].mesh.material.color.equals(tint));
    pose(num,.6);
    assert.ok(n.surfaces[0].mesh.material.color.equals(tint));
  }
});

test('进出场边界在电脑和竖屏自动机位外，拖动回看与正放同位', () => {
  const camera = new OrthographicCamera(-1,1,1,-1,1,4800);
  for (const [i,shot] of shots.entries()) {
    for (const [id,pass] of Object.entries(shot.passes || {})) {
      const [a,b,c,d] = pass;
      const times = [];
      if (a !== b) times.push(a+.0001);
      if (c !== d) times.push(d-.0001);
      for (const t of times) {
        pose(i+1,t);
        const g = node(id).group;
        assert.ok(g.visible && g.parent.visible,id);
        const position = g.matrixWorld.clone();
        const [x,y,z,v,u,yaw,pitch] = cameraFrame(shots,i,t);
        const focus = new Vector3(x,y,z);
        camera.position.setFromSphericalCoords(1600,(90-pitch)*Math.PI/180,yaw*Math.PI/180).add(focus);
        camera.lookAt(focus);
        camera.updateMatrixWorld();
        for (const aspect of [390/634,1051/684]) {
          camera.top = Math.max(v,u/aspect)/2;
          camera.bottom = -camera.top;
          camera.right = camera.top*aspect;
          camera.left = -camera.right;
          camera.updateProjectionMatrix();
          const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
          assert.ok(!frustum.intersectsBox(new Box3().setFromObject(g,true)),shot.title+' '+id);
        }
        pose(24,1);
        pose(i+1,t);
        assert.ok(g.matrixWorld.equals(position));
      }
    }
  }
});

test('1 倍速讲解收尾半秒内，默认双机位的画面漂移不超过每秒画宽的 2%', () => {
  // Compare fixed world points at the centre and eight corners of a
  // view-sized box. Exclude intentional movement of the subject itself.
  const camera = new OrthographicCamera(-1,1,1,-1,1,4800);
  for (const [i,shot] of shots.entries()) for (const aspect of [390/634,1051/684]) {
    const focus = new Vector3(...shot.to);
    const probes = [focus];
    let previous;
    // Walk backwards from rest so the probes stay fixed in the final framing.
    for (let k = 0; k <= 50; ++k) {
      const [x,y,z,v,u,yaw,pitch] = cameraFrame(shots,i,1-k/100/shot.seconds);
      const target = new Vector3(x,y,z);
      camera.position.setFromSphericalCoords(1600,(90-pitch)*Math.PI/180,yaw*Math.PI/180).add(target);
      camera.lookAt(target);
      camera.updateMatrixWorld();
      camera.top = Math.max(v,u/aspect)/2;
      camera.bottom = -camera.top;
      camera.right = camera.top*aspect;
      camera.left = -camera.right;
      camera.updateProjectionMatrix();
      if (!k) {
        for (const a of [-1,1]) for (const b of [-1,1]) for (const c of [-1,1]) {
          probes.push(new Vector3(a*camera.right,b*camera.top,c*camera.right).applyQuaternion(camera.quaternion).add(focus));
        }
      }
      const points = probes.map(p => p.clone().project(camera));
      if (previous) points.forEach((p,j) => {
        const rate = 50*Math.hypot(p.x-previous[j].x,(p.y-previous[j].y)/aspect);
        assert.ok(rate <= .02,shot.title+' '+rate);
      });
      previous = points;
    }
  }
});

test('显露四段使用同一秒表，刀尖前方与钝分离前方都保持闭合', () => {
  const {starts} = timeline(shots);
  assert.deepEqual([starts[6],starts[6]+shots[6].second.at,starts[7],starts[8],starts[9]],
    [20.5,24.5,27.5,31.5,35.5]);
  assert.deepEqual(shots.slice(6,9).map(s=>s.exposure), [0,7,11]);
  for (let i = 0; i <= 360; ++i) {
    const state = exposureState(i/24);
    for (const name of ['skin','fat','fascia']) {
      assert.equal(state.lip(state[name],1)[name],0);
      assert.equal(state.lip(state[name]-3,-1)[name],0);
    }
    assert.equal(state.cap(state.capsule),0);
    assert.equal(state.cap(state.capsule-1),0);
    if (state.t < 7.52) assert.equal(state.lip(11,1).compression,0);
    if (state.t >= 10) assert.ok(state.lip(0,1).skin>40);
  }
  assert.equal(exposureState(5.59).lift,1);
  assert.equal(exposureState(5.59).lip(12,-1).fascia,0);
  assert.ok(exposureState(6.5).lip(12,-1).fascia>10);
  assert.ok(exposureState(10).lip(11,1).compression > exposureState(10).lip(11,-1).compression);
  assert.equal(exposureState(11).cap(1),0);
  assert.ok(exposureState(14.2).cap(1)>19);
});

test('显露层有独立的切缘与厚度，器械、真实股骨和血管神经可逆定位', () => {
  const femur = node('diseased').surfaces[0].mesh.geometry;
  const original = femur.attributes.position.array.slice();
  const {root,update} = createExposure(board,sources,femur);
  const mesh = name => root.getObjectByName(name);
  const pos = name => mesh(name).geometry.attributes.position;
  function snapshot(t) {
    update(t);
    root.updateMatrixWorld(true);
    return root.children.filter(n=>n.name).map(n=>[
      n.name,n.visible,n.matrixWorld.toArray(),n.geometry?.attributes.position.array.slice()
    ]);
  }
  const frames = [1.44,3.7,4.8,5.58,6.1,7.89,9.12,10.5,11.31,12.76,14.5].map(t=>[t,snapshot(t)]);
  for (const [t,expected] of frames.reverse()) assert.deepEqual(snapshot(t),expected);
  assert.deepEqual(femur.attributes.position.array,original);
  assert.deepEqual(pos('UM1').count,femur.attributes.position.count);
  for (const id of ['NRFE','ARFA','VEFV']) {
    const source = sources.get(id).attributes.position;
    for(let i=0;i<source.count;i++) {
      const world = new Vector3().fromBufferAttribute(pos(id),i).applyMatrix4(root.matrixWorld);
      assert.ok(world.distanceTo(new Vector3().fromBufferAttribute(source,i))<.0002);
    }
  }
  update(1.52);
  assert.equal(mesh('scalpel').position.y,exposureState(1.52).skin);
  assert.ok(mesh('scalpel').visible);
  update(5.59);
  assert.ok(mesh('forceps').visible);
  assert.ok(mesh('forceps').position.z>74);
  update(9);
  for (const s of [-1,1]) {
    const y = mesh('hook'+s).position.y;
    const anchor = 3+.11*y+s*exposureState(9).lip(y,s).muscle;
    assert.equal(mesh('hook'+s).position.x,anchor);
  }
  update(15,true,true);
  for(const layer of ['skin','fat','fascia','muscle','capsule']) {
    for (const side of ['+','-']) {
      const m = mesh(layer+side);
      assert.ok(m.visible);
      const p = m.geometry.attributes.position;
      assert.ok(p.array.every(Number.isFinite));
      assert.ok(m.geometry.attributes.normal.array.every(Number.isFinite));
      const depth = new Vector3().fromBufferAttribute(p,0).distanceTo(new Vector3().fromBufferAttribute(p,6));
      if (layer==='skin') assert.ok(depth>2 && depth<3);
      if (layer==='capsule') assert.ok(depth>3 && depth<5);
      if (layer==='fat') assert.ok(depth>6);
    }
  }
  const final = pos('capsule+').array.slice();
  update(0);
  update(15);
  assert.deepEqual(pos('capsule+').array,final);
});
