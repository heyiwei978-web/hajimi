import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources,poseHash} from '../scripts/anatomy/fractures/sources.mjs';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';

const file=new URL('../content/anatomy/fractures/fx-ankle-orif.json',import.meta.url);
test('bimalleolar study stays registered in both operative views and three projections',
  {skip:!existsSync(file)},async t=>{
    const b=JSON.parse(readFileSync(file,'utf8'));
    const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
    const rig=fractureRig(b,new Map(b.fx.parts.map(id=>[id,sources.get(id)])));
    const at=(shot,f)=>rig.pose(b.shots[shot-1],f);
    const get=id=>rig.nodes.get(id).group;
    const obj=id=>rig.scene.getObjectByName(id);
    await t.test('both local windows actually frame the corresponding fracture bed',()=>{
      const query=structuredClone(b);
      query.shots[2].field='inner';
      assert.notEqual(poseHash(query),poseHash(b));
      for (const [j,site,part] of [[4,'outer','fibula'],[6,'inner','tibia'],[4,'outer','fibula']]) {
        const {field}=at(j,.96);
        assert.equal(field.name,'window-mount-'+site);
        assert.equal(obj('window-mount-'+(site==='inner'?'outer':'inner')).visible,false);
        const direction=new T.Vector3(0,0,-1).transformDirection(field.matrixWorld);
        const ray=new T.Raycaster(field.getWorldPosition(new T.Vector3()),direction);
        const fragments=[];
        rig.scene.traverseVisible(m=>{
          if (m.isMesh && m.userData.role==='fragment') fragments.push(m);
        });
        const hit=ray.intersectObjects(fragments,false)[0];
        assert.equal(hit.object.name,part+'-bed');
      }
    });
    await t.test('the mortise cue is registered to moving landmarks, with a rigid hindfoot',()=>{
      const gap=()=>{
        const [a,bp]=b.shots[0].spanGuide.points.map(([id,p])=>
          new T.Vector3(...p).applyMatrix4(get(id).matrixWorld));
        return a.distanceTo(bp);
      };
      at(1,.1);
      const base=gap();
      at(1,.95);
      assert.ok(gap()>base*2);
      for (const j of [1,2,7,8,12,19,22]) {
        at(j,.67);
        for (const k of ['heel','navicular']) assert.ok(get('talus').matrixWorld.equals(get(k).matrixWorld));
      }
      assert.ok(Math.abs(gap()-base)<1e-5);
      assert.deepEqual(b.fx.projections.views.map(v=>v.title),['正位','侧位','踝穴位']);
    });
    await t.test('position markers follow both endpoints and never mutate the supplied surface',()=>{
      at(2,.51);
      for (const spec of b.fx.bones.filter(s=>s.cue)) {
        const m=obj(spec.source);
        const original=sources.get(spec.source).attributes.position;
        assert.notEqual(original.array,m.geometry.attributes.position.array);
        const counts=[0,0];
        for (let i=0;i<original.count;i++) {
          const p=new T.Vector3().fromBufferAttribute(original,i);
          const [top,bottom]=spec.cue.heights;
          const side=p.y>=top?0:p.y<=bottom?1:-1;
          if (side===-1) continue;
          const group=get(side===0?spec.parent:spec.cue.anchor);
          const q=new T.Vector3().fromBufferAttribute(m.geometry.attributes.position,i);
          assert.ok(q.applyMatrix4(m.matrixWorld).distanceTo(p.applyMatrix4(group.matrixWorld))<.0001);
          counts[side]++;
        }
        assert.ok(counts.every(n=>n>0));
        at(6,.7);
        assert.equal(m.visible,false);
        at(2,.51);
      }
    });
    await t.test('medial pins persist during plating, with seven screws and no extra syndesmosis implant',()=>{
      const visible=(i,f)=>{
        at(i,f);
        const parts=new Set();
        rig.scene.traverseVisible(m=>{if(m.isMesh && m.userData.partOf) parts.add(m.userData.partOf)});
        return parts;
      };
      for (const n of [10,11,12,13,14,15]) {
        const parts=visible(n,.72);
        assert.ok(parts.has('wire-1') && parts.has('wire-2'));
        assert.ok(!parts.has('screw-1') && !parts.has('screw-2'));
      }
      for (const i of [18,19,20,21,22]) {
        const parts=visible(i,.78);
        assert.equal([...parts].filter(k=>/^(?:plate-)?screw-/.test(k)).length,7);
        assert.ok(parts.has('plate-body') && !parts.has('wire-1') && !parts.has('wire-2'));
      }
      const before=visible(7,.7);
      assert.ok(!before.has('plate-body') && !before.has('wire-1'));
    });
  });
