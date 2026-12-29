import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources} from '../scripts/anatomy/fractures/sources.mjs';
import {ankleSystem} from '../js/anatomy-fracture-ankle.mjs';
import {surgicalWindow} from '../js/anatomy-fracture-window.mjs';

const board=new URL('../content/anatomy/fractures/fx-ankle-orif.json',import.meta.url);
const {fx:{ankle:spec,windows,cuts}}=JSON.parse(readFileSync(board,'utf8'));
const {root,update}=ankleSystem(spec);
const xyz=(...a)=>new T.Vector3(...a);
const direction=xyz(...spec.direction).normalize();
const visible=group=>{
  const list=[];
  group.traverseVisible(m=>{if (m.isMesh) list.push(m);});
  return list;
};
const parts=()=>[...new Set(visible(root).map(m=>m.userData.partOf))].sort();
// The rotating collet ends at ten complete turns. Compare its world
// orientation modulo the floating-point remainder of sin(20π).
const snapshot=()=>visible(root).map(m=>[m.name,...m.matrixWorld.elements.map(v=>v.toFixed(10))]);
const sources=loadSources(fileURLToPath(new URL('../',import.meta.url))).then(s=>s.sources);

test('内外踝切口分别保持各层曲面，依次分离、牵开、深缝及两针皮肤缝合',()=>{
  const fields=[windows.outer,windows.inner].map(surgicalWindow);
  for (const [i,field] of fields.entries()) {
    const prefix=i ? 'inner-' : 'outer-';
    const pose=(stage,t)=>{
      field.update(stage,t);
      const active=new Set(visible(field.root).map(m=>m.userData.partOf));
      for (const name of active) assert.ok(name.startsWith(prefix));
      const ids=[...active].map(name=>name.slice(prefix.length+'window-'.length));
      for (const layer of ['skin','fat','fascia','muscle','periosteum']) assert.ok(ids.includes(layer));
      return ids;
    };
    assert.ok(pose('skin',.5).includes('scalpel'));
    assert.ok(pose('expose',.16).includes('spatula-left'));
    assert.ok(pose('expose',.50).includes('forceps'));
    assert.ok(pose('expose',.9).includes('hook-right'));
    assert.ok(pose('sew',.05).includes('hook-left'));
    assert.ok(pose('sew',.28).includes('stitch-0-fascia'));
    assert.ok(pose('sew',.65).includes('stitch-0-0'));
    assert.ok(pose('sew',.88).includes('stitch-0-1'));
    const end=pose('sew',1);
    assert.equal(end.filter(s=>s.startsWith('stitch')).length,3);
    assert.equal(end.length,8);
    assert.ok(!pose('skin',0).some(s=>s.startsWith('stitch')));
    assert.equal(visible(fields[1-i].root).length,5);
  }
});

test('两针临时固定跨越外踝操作，内踝每枚各自完成钻测、驱动、退针',()=>{
  update('idle',0);
  assert.deepEqual(parts(),[]);
  update('mediaPin',.5);
  assert.deepEqual(parts(),['wire-1']);
  update('mediaPin',1);
  const pinned=snapshot();
  assert.deepEqual(parts(),['wire-1','wire-2']);
  for (const t of [0,.1,.4,1]) {
    update('hold',t);
    assert.deepEqual(snapshot(),pinned);
  }
  for (let i=0;i<2;i++) {
    for (const [t,name] of [[.16,'drill'],[.38,'gauge'],[.69,'driver'],[.91,'chuck']]) {
      update('mediaScrew',t,i);
      assert.ok(parts().includes(name+'-'+(i+1)));
      assert.ok(parts().includes(i ? 'screw-1' : 'wire-2'));
      assert.ok(parts().includes('wire-'+(i+1)));
    }
    update('mediaScrew',1,i);
    assert.deepEqual(parts(),['screw-1',i ? 'screw-2' : 'wire-2']);
  }
  const fixed=snapshot();
  update('locked',.68);
  assert.deepEqual(snapshot(),fixed);
  assert.throws(()=>update('mediaScrew',.5,2));
  assert.throws(()=>ankleSystem({...spec,axes:spec.axes.slice(1)}));
});

test('倒拖复原工作端和碎屑，螺纹旋转量与轴向进给、真实比例同步',()=>{
  for (let i=0;i<2;i++) {
    const sample=()=>{
      const info=update('mediaScrew',.14,i);
      assert.ok(info.focus.every(Number.isFinite));
      assert.ok(parts().includes('chips-'+(i+1)));
      return [snapshot(),info];
    };
    const initial=sample();
    const screw=root.getObjectByName('screw-'+(i+1));
    update('mediaScrew',.61,i);
    const p=xyz().setFromMatrixPosition(screw.matrixWorld);
    const angle=screw.rotation.z;
    update('mediaScrew',.73,i);
    const travel=xyz().setFromMatrixPosition(screw.matrixWorld).sub(p).dot(direction);
    const turns=(screw.rotation.z-angle)/(2*Math.PI);
    assert.ok(turns>1 && Math.abs(travel-turns*spec.scale*screw.userData.pitch)<1e-6);
    update('locked',1);
    assert.deepEqual(sample(),initial);
  }
});

test('两根导针及最大器械外径沿全轴避开 UM34 距骨和 UM3 腓骨',async()=>{
  const geometry=await sources;
  const radii=[0,0];
  root.traverse(m=>{
    if (!m.isMesh || !m.userData.xray) return;
    const i=m.userData.axisIndex;
    const pos=m.geometry.attributes.position;
    for (let j=0;j<pos.count;j++) {
      radii[i]=Math.max(radii[i],Math.hypot(pos.getX(j),pos.getY(j))*spec.scale);
    }
  });
  // Orthogonal projection tests an infinite swept cylinder. Include triangle
  // interiors so that a wire passing between vertices cannot escape detection.
  for (const [i,axis] of spec.axes.entries()) {
    const anchor=xyz(...axis.entry);
    assert.ok(radii[i]>5);
    for (const id of ['UM34','UM3']) {
      const {index,attributes:{position}}=geometry.get(id);
      const points=Array.from({length:position.count},(_,j)=>
        xyz().fromBufferAttribute(position,j).sub(anchor).projectOnPlane(direction));
      const vertex=j=>points[index ? index.getX(j) : j];
      const tri=new T.Triangle(),zero=xyz(),nearest=xyz();
      let min=Infinity;
      for (let j=0;j<(index?.count ?? points.length);j+=3) {
        tri.set(vertex(j),vertex(j+1),vertex(j+2));
        tri.closestPointToPoint(zero,nearest);
        min=Math.min(min,nearest.length());
      }
      assert.ok(min>radii[i],id+' axis clearance '+(min-radii[i]));
    }
  }
});

test('校正后的 UM2 实网格复核双通道跨断面，针尖留在骨内，钉头和测尺贴合入口',async()=>{
  const tibia=new T.Mesh((await sources).get('UM2'),new T.MeshBasicMaterial({side:T.DoubleSide}));
  const ray=new T.Raycaster();
  for (const [i,axis] of spec.axes.entries()) {
    const entry=xyz(...axis.entry);
    const hit=v=>{
      ray.set(v.clone().addScaledVector(direction,-20),direction);
      return ray.intersectObject(tibia,false).map(h=>h.distance-20);
    };
    const [start,end]=hit(entry);
    assert.ok(Math.abs(start)<1e-5 && end>axis.length);
    const cut=cuts.find(c=>c.source==='UM2');
    const normal=xyz(...cut.normal);
    const split=xyz(...cut.at).sub(entry).dot(normal)/direction.dot(normal);
    assert.ok(split>0 && split<axis.length-29*spec.scale);
    update('hold',.5);
    const tip=xyz().setFromMatrixPosition(root.getObjectByName('wire-'+(i+1)).matrixWorld);
    assert.ok(tip.distanceTo(entry.clone().addScaledVector(direction,axis.length))<1e-6);
    for (const [t,name,part] of [[.40,'gauge','stem'],[.85,'screw','cannulated']]) {
      update('mediaScrew',t,i);
      const mesh=root.getObjectByName(name+'-'+(i+1)+'-'+part);
      const pos=mesh.geometry.attributes.position;
      let gap=Infinity;
      for (let j=0;j<pos.count;j++) {
        const v=xyz().fromBufferAttribute(pos,j);
        if (Math.hypot(v.x,v.y)<=2.651 || v.z+mesh.parent.position.z < -2) continue;
        gap=Math.min(gap,hit(v.clone().applyMatrix4(mesh.matrixWorld))[0]);
        // A convex cortical ridge can meet the interior of the scale lip
        // even when both adjacent vertices have clearance.
        if (name==='gauge' && v.z===0) {
          const next=xyz().fromBufferAttribute(pos,j%36===35 ? j-35 : j+1);
          for (const u of [.25,.5,.75]) {
            gap=Math.min(gap,hit(v.clone().lerp(next,u).applyMatrix4(mesh.matrixWorld))[0]);
          }
        }
      }
      assert.ok(gap>0 && gap<.04,name+' clearance '+gap);
    }
  }
});
