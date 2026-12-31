import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {fixture} from './sample-fixture.mjs';
import {collector, schedule} from './collector.mjs';
import {localImport, loadSources, poseHash} from './sources.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(process.argv[2] || join(here, '../../..'));
const python = process.argv[3] || 'python';
const T = await localImport(repo, 'node_modules/three/build/three.module.js');

test('compare pose settings independently of captions and camera framing', () => {
  const board = {id: 'probe', fx: {window: {extent: 30}}, shots: [{seconds: 2, stage: 'skin'}]};
  const ref = poseHash(board);
  Object.assign(board.shots[0], {caption: 'a caption', camera: [2, 3, 4]});
  assert.equal(poseHash(board), ref);
  board.shots[0].seconds++;
  assert.notEqual(poseHash(board), ref);
  board.shots[0].seconds--;
  board.fx.window.extent++;
  assert.notEqual(poseHash(board), ref);
});

test('real source hashes, retracted layers, normals, AO and units', async () => {
  const {sources, log} = await loadSources(repo);
  assert.equal(sources.size, 308);
  assert.equal(log.corrected, 94);
  assert.equal(log.sources.body.count, 48);
  assert.equal(log.sources.support.count, 94);
  assert.equal(sources.has('UM41'), false);
  for (const k of ['UM1', 'UM33', 'NRFE', 'ARFA', 'UM62', 'MT1', 'SKTH', 'FMA24474']) {
    assert.ok(sources.get(k).attributes.normal.count > 0);
  }
  const femur = sources.get('UM1');
  assert.ok(femur.attributes.occlusion.normalized);
  assert.ok(femur.boundingBox.min.y < -330 && femur.boundingBox.max.y > 100);
});

test('sampling handles absolute seconds, boundaries and filtered shots', () => {
  const shots = [{seconds: 1.25}, {seconds: .75}, {seconds: 1, second:{at:.25}}];
  const full = schedule(shots, 3, null, [1.42]);
  assert.ok(full.complete);
  assert.equal(full.duration, 3);
  assert.ok(full.frames.some(f => f.t === 1.42));
  assert.ok(full.frames.some(f => f.t === 2.25));
  assert.ok(full.frames.some(f => f.t === 1.25 && f.shot === 2 && f.fraction === 0));
  assert.equal(full.frames.at(-1).fraction, 1);
  assert.ok(full.frames.every((f, i) => !i || f.t > full.frames[i-1].t));
  const subset = schedule(shots, 1, '1,3');
  assert.equal(subset.frames.filter(f => f.shot === 2).length, 0);
  assert.ok(!subset.complete);
  assert.throws(() => schedule(shots, 0));
  assert.throws(() => schedule(shots, 1, '2-4'));
});

test('explicit groups, name collisions, instances, visibility, deformations and deduplication', () => {
  const {board, rig} = fixture(T);
  const capture = collector(T, rig, board, schedule(board.shots, 4));
  const inv = capture.inventory();
  assert.equal(inv.ownerCount, 6);
  assert.equal(Object.keys(inv.active).length, 8);
  assert.equal(Object.keys(inv.skipped).length, 2);
  assert.ok(inv.prototypes < Object.keys(inv.active).length);
  assert.equal(capture.objects['drill/tip#2'].axisIndex, 0);
  assert.equal(capture.objects['sheet#2'].role, 'muscle');
  const frames = [...capture.replay()];
  assert.deepEqual([...capture.replay()], frames);
  assert.equal(frames[0].poses['screw[1]'][12], 7);
  assert.equal(frames[0].poses['screw[0]'][12], -7);
  assert.equal(frames[0].poses['sheet#2'], undefined);
  assert.ok(frames[1].poses.sheet.positions.f32);
  assert.ok(frames[2].poses.sheet.positions.reuse);
  assert.deepEqual(frames.at(-1).poses.sheet.faceRange, [0, 1]);
  assert.equal(frames.at(-1).poses['piece/core'], undefined);
});

test('rejects a non-deterministic second pass', () => {
  const {board, rig} = fixture(T);
  const cap = collector(T, rig, board, schedule(board.shots, 2));
  cap.inventory();
  rig.scene.position.x = 12;
  assert.throws(() => [...cap.replay()], /Pose mismatch/);
});

test('Node CLI pipes synthetic data directly into the Python checker', () => {
  const args = [join(here, 'sample.mjs'), '--repo', repo, '--python', python, '--synthetic', '--hz', '4', '--all-faces'];
  const run = extra => JSON.parse(execFileSync(process.execPath, [...args, ...extra],
    {windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}));
  const whole = run([]);
  assert.equal(whole.contactCheckPassed, true);
  assert.equal(whole.pairSamples, 145);
  assert.deepEqual(whole.events.map(e => e.trianglePairs), [4, 4, 2, 2]);
  assert.deepEqual(whole.missingCoreCategories, []);
  const filtered = run(['--shots', '2']);
  assert.ok(filtered.contactCheckPassed);
  assert.equal(filtered.fields.metadata.complete, false);
  assert.equal(filtered.fields.metadata.skippedRules.length, 1);
  assert.deepEqual(Object.keys(filtered.shotSamples), ['2']);
});
