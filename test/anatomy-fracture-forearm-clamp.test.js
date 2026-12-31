import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources} from '../scripts/anatomy/fractures/sources.mjs';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';

const file=new URL('../content/anatomy/fractures/fx-forearm-both-bone-plate.json',import.meta.url);
const board=JSON.parse(readFileSync(file,'utf8'));
const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
const {scene,nodes,pose}=fractureRig(board,sources);
const {clamps}=board.fx;
const step=(stage,t)=>pose(board.shots.find(s=>s.stage===stage),t);
const get=name=>scene.getObjectByName(name);
const vec=(...a)=>new T.Vector3(...a);
const near=(x,y,tol=1e-6)=>assert.ok(Math.abs(x-y)<tol,x+' vs '+y);
const tips=id=>['L','R'].map(side=>vec().setFromMatrixPosition(get(id+'-tip-'+side).matrixWorld));
const gap=id=>{const [a,b]=tips(id);return a.distanceTo(b);};
const snapshot=()=>clamps.flatMap(({id})=>{
  const meshes=[];
  get(id).traverseVisible(m=>{if (m.isMesh) meshes.push([m.name,...m.matrixWorld.elements]);});
  return meshes;
});

test('尺桡两钳分别从远段外侧进入并闭合，夹持不提前、不串镜',()=>{
  assert.deepEqual(clamps.map(c=>c.anchor),['uDist','rDist']);
  for (const spec of clamps) {
    const {id,anchor,stages:[stage],interval:[start,arrive,grip]}=spec;
    const group=get(id);
    assert.equal(group.parent,nodes.get(anchor).group);
    group.traverse(m=>{
      if (!m.isMesh) return;
      assert.equal(m.userData.partOf,id);
      assert.equal(m.userData.role,'instrument');
      assert.ok(m.userData.xray);
    });
    step(stage,start);
    assert.equal(group.visible,false);
    step(stage,start+.01);
    const center=vec(...spec.center);
    assert.ok(group.position.distanceTo(center)>80);
    step(stage,arrive);
    near(group.position.distanceTo(center),0);
    const open=gap(id);
    assert.ok(open>2*spec.halfWidth+5);
    step(stage,(arrive+grip)/2);
    assert.ok(gap(id)<open && gap(id)>2*spec.halfWidth);
    const info=step(stage,grip);
    near(gap(id),2*spec.halfWidth);
    assert.ok(info.labels.some(l=>l[0]===spec.name && l[4]===anchor));
    assert.equal(get(clamps.find(c=>c!==spec).id).visible,false);
  }
});

test('夹紧开始至临时针到位，四钳尖随各自真实皮质移动，跨镜无漂移',()=>{
  for (const {id,anchor,stages,interval:[,,grip,release]} of clamps) {
    const cortex=get(anchor+'-cortex');
    const surface=new T.Mesh(cortex.geometry,new T.MeshBasicMaterial({side:T.DoubleSide}));
    let first,previous,travel=0;
    for (const [i,stage] of stages.entries()) {
      const from=i===0?grip:0,to=i===2?release:1;
      for (let k=0;k<=24;k++) {
        step(stage,from+(to-from)*k/24);
        if (k===0 && previous) assert.deepEqual(snapshot(),previous);
        assert.ok(get(id).visible);
        surface.matrixWorld.copy(cortex.matrixWorld);
        const p=tips(id);
        first??=p[0];
        travel=Math.max(travel,first.distanceTo(p[0]));
        for (const [j,point] of p.entries()) {
          const direction=p[1-j].clone().sub(point).normalize();
          const ray=new T.Raycaster(point,direction,0,.1);
          const hit=ray.intersectObject(surface,false)[0];
          assert.ok(hit,stage+' '+id+' misses its fragment');
          near(hit.distance,.022,1e-5);
        }
      }
      previous=snapshot();
    }
    assert.ok(travel>4);
  }
});

test('临时针固定后才在同镜中松钳、退钳，针和钢板持续保持位姿',()=>{
  for (const spec of clamps) {
    const {id,anchor,stages:[,,stage],interval:[,,,release,depart,end]}=spec;
    const prefix=anchor[0]+'-plate-';
    const pin=get(prefix+'temp-tri-point'),body=get(prefix+'body-contoured');
    const info=step(stage,.64);
    assert.ok(release>=.64 && pin.parent.visible);
    assert.match(info.tools,/克氏针/);
    assert.equal(info.labels.some(l=>l[0]===spec.name),false);
    const fixed=[pin,body].map(m=>m.matrixWorld.clone());
    step(stage,release);
    near(gap(id),2*spec.halfWidth);
    const opening=step(stage,depart);
    assert.match(opening.tools,/松开/);
    assert.ok(opening.labels.some(l=>l[0]===spec.name));
    assert.ok(gap(id)>2*spec.halfWidth+5);
    const center=vec(...spec.center);
    near(get(id).position.distanceTo(center),0);
    step(stage,(depart+end)/2);
    assert.ok(get(id).position.distanceTo(center)>10);
    const done=step(stage,end);
    assert.equal(get(id).visible,false);
    assert.match(done.tools,/保持临时固定/);
    assert.ok(done.labels.some(l=>l[0]==='临时克氏针'));
    for (const [i,m] of [pin,body].entries()) {
      assert.ok(m.parent.visible);
      assert.deepEqual(m.matrixWorld.elements,fixed[i].elements);
    }
  }
});

test('倒拖可独立重建各钳的夹持与退场，逐孔固定及收尾不残留复位钳',()=>{
  for (const {stages:[grip,align,plate]} of clamps) {
    for (const [stage,t] of [[grip,.47],[align,.31],[plate,.72],[plate,.92]]) {
      const info=step(stage,t);
      const before=snapshot();
      assert.ok(before.length>0);
      step('final',.41);
      assert.deepEqual(snapshot(),[]);
      assert.deepEqual(step(stage,t),info);
      assert.deepEqual(snapshot(),before);
    }
  }
  for (const shot of board.shots.filter(s=>s.stage.endsWith('Hole'))) {
    pose(shot,.5);
    assert.deepEqual(snapshot(),[]);
  }
});
