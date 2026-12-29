import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {loadSources} from '../scripts/anatomy/fractures/sources.mjs';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';
import {projectionSet} from '../js/anatomy-fracture-film.mjs';

const repo=fileURLToPath(new URL('../',import.meta.url));
const dir=new URL('../content/anatomy/fractures/',import.meta.url);
const read=file=>JSON.parse(readFileSync(new URL(file,dir),'utf8'));
const boards=readdirSync(dir).filter(file=>/^fx-.*\.json$/.test(file));
const raw=g=>createHash('sha256').update(g.attributes.position.array).digest('hex');

test('all published fracture scenes use the corrected sources and reversible world-space projections',async t=>{
  const {sources}=await loadSources(repo);
  for (const file of boards) await t.test(file,()=>{
    const board=read(file);
    const {fx,shots}=board;
    const selected=new Map(fx.parts.map(id=>[id,sources.get(id)]));
    const initial=new Map([...selected].map(([id,g])=>[id,raw(g)]));
    const rig=fractureRig(board,selected);
    const film=projectionSet(rig.scene,(fx.projections.tissues || []).map(x=>({
      geometry:selected.get(x.source),driver:rig.nodes.get(x.parent).group,source:x.source
    })));
    const matrices=new Map();
    const retained=new Set();
    // Walk backwards after reaching the end. No cached implant or fragment
    // may leak into the earlier stages, even across a tissue close-up.
    for (const s of [...shots,...shots.slice().reverse()]) {
      const info=rig.pose(s,.57);
      assert.ok(info.labels.length<=5 && typeof info.tools==='string');
      const pose=[];
      rig.scene.traverseVisible(m=>{
        if (!m.isMesh || !m.userData.role) return;
        assert.ok(m.matrixWorld.elements.every(Number.isFinite),m.name);
        if (s===shots.at(-1) && m.userData.role==='implant') retained.add(m.userData.partOf);
        pose.push([m.name,m.matrixWorld.toArray().map(v=>v.toFixed(6))]);
      });
      assert.ok(pose.length>0);
      if (matrices.has(s)) assert.deepEqual(pose,matrices.get(s),s.title);
      else matrices.set(s,pose);
      if (s.projection) {
        if (s.region) assert.ok(fx.projections.regions[s.region].span>0);
        film.sync();
        film.scene.updateMatrixWorld(true);
        let hits=0;
        rig.scene.traverseVisible(m=>{
          if (!m.isMesh || !m.userData.xray) return;
          const copy=film.proxy.get(m);
          assert.ok(copy?.visible && copy.geometry===m.geometry && copy.matrixWorld.equals(m.matrixWorld),m.name);
          hits++;
        });
        assert.ok(hits>0);
      }
    }
    assert.ok(retained.size>0,'missing final implant');
    for (const [id,g] of selected) assert.equal(raw(g),initial.get(id),id);
  });
});

test('PFNA peripheral fragment travels with its parent, separates and then stays reduced',()=>{
  const match=boards.find(f=>f.endsWith('-pfna.json'));
  if (!match) return;
  const b=read(match);
  assert.deepEqual(b.shots.slice(7,18).map(s=>s.stage),['open','guide','reamSmall','reamLarge',
    'nail','neckWire','neckBlade','distalWire','distalDrill','distalLock','cap']);
  const chip=b.fx.cuts.find(s=>s.on && s.carry);
  assert.equal(chip.on,'shaft');
  assert.equal(chip.ids[1],'lesser');
  const motion=b.fx.motions.find(m=>m.id==='lesser');
  assert.deepEqual(motion.keys.at(-1).slice(1),[[0,0,0],[0,0,0]]);
  assert.ok(motion.keys.some(k=>k[1].some(x=>Math.abs(x)>1)));
});
