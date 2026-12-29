import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources} from '../scripts/anatomy/fractures/sources.mjs';
import {reductionClamp} from '../js/anatomy-fracture-clamp.mjs';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';

const story=id=>JSON.parse(readFileSync(new URL('../content/anatomy/fractures/fx-'+id+'.json',import.meta.url),'utf8'));
const board=story('clavicle-plate');
const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
const {scene,nodes,pose}=fractureRig(board,sources);
const {clamps}=board.fx;
const step=(stage,t)=>pose(board.shots.find(s=>s.stage===stage),t);
const get=name=>scene.getObjectByName(name);
const vec=(...a)=>new T.Vector3(...a);
const world=m=>vec().setFromMatrixPosition(m.matrixWorld);
const near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<e,a+' vs '+b);
const tips=spec=>['L','R'].map(key=>world(get(spec.id+'-tip-'+key)));
const jaws=spec=>{const [a,b]=tips(spec);return a.distanceTo(b);};
const snapshot=()=>clamps.flatMap(({id})=>{
  const parts=[];
  get(id).traverseVisible(m=>{if (m.isMesh) parts.push([m.name,...m.matrixWorld.elements]);});
  return parts;
});

test('双钳先张开进入，再在各自活动骨段上夹持，四个钳尖沿轴贴合实面',()=>{
  assert.deepEqual(new Set(clamps.map(c=>c.anchor)),new Set(['lateral','medial']));
  for (const spec of clamps) {
    const {id,anchor,interval:[start,arrive,grip]}=spec;
    const tool=get(id);
    const bone=nodes.get(anchor).group;
    assert.equal(tool.parent,bone);
    tool.traverse(m=>{
      if (!m.isMesh) return;
      assert.equal(m.userData.partOf,id);
      assert.equal(m.userData.role,'instrument');
      assert.ok(m.userData.xray);
    });
    step('grip',start);
    assert.equal(tool.visible,false);
    step('grip',start+.01);
    assert.ok(tool.position.distanceTo(vec(...spec.center))>80);
    step('grip',arrive);
    near(tool.position.distanceTo(vec(...spec.center)),0);
    assert.ok(jaws(spec)>2*spec.halfWidth+5);
    const info=step('grip',grip);
    const label=info.labels.find(item=>item[0]===spec.name && item[4]===anchor);
    assert.equal(label?.[2],spec.labelSide ?? 'left');
    near(jaws(spec),2*spec.halfWidth);
    const surface=get(anchor+'-cortex');
    const cortex=new T.Mesh(surface.geometry,new T.MeshBasicMaterial({side:T.DoubleSide}));
    for (const stage of ['grip','traction','align','wedge','hold','plate']) {
      for (const t of stage==='grip' ? [grip,1] : [0,.31,.57,.84,1]) {
        step(stage,t);
        assert.ok(tool.visible);
        cortex.matrixWorld.copy(surface.matrixWorld);
        const points=tips(spec);
        for (const [i,p] of points.entries()) {
          const axis=points[1-i].clone().sub(p).normalize();
          const hit=new T.Raycaster(p,axis,0,.1).intersectObject(cortex,false)[0];
          assert.ok(hit,stage+' '+id+' misses its fragment');
          near(hit.distance,.022,1e-5);
        }
      }
    }
  }
});

test('牵引及楔块复位期间钳尖保持与骨块的相对位置，跨镜不漂移',()=>{
  const attached=new Map();
  const held=['traction','align','wedge','hold','plate'];
  for (const stage of held) for (let i=0;i<=24;i++) {
    step(stage,i/24);
    for (const spec of clamps) {
      const inverse=nodes.get(spec.anchor).group.matrixWorld.clone().invert();
      const pair=tips(spec);
      if (!attached.has(spec)) attached.set(spec,{start:pair,travel:0});
      const record=attached.get(spec);
      record.travel=Math.max(record.travel,pair[0].distanceTo(record.start[0]));
      for (const [j,p] of pair.entries()) {
        const target=vec(...spec.center).addScaledVector(vec(...spec.across).normalize(),(2*j-1)*spec.halfWidth);
        near(p.clone().applyMatrix4(inverse).distanceTo(target),0);
      }
    }
  }
  for (const {travel} of attached.values()) assert.ok(travel>4);
  for (const [i,stage] of held.entries()) {
    step(stage,1);
    const before=snapshot();
    step(held[i+1] || 'release',0);
    assert.deepEqual(snapshot(),before);
  }
});

test('两钳保持到上方钢板临时固定，依次松开退出且不移动钢板与定位针',()=>{
  const holding=step('plate',1);
  const body=get('plate-body-contoured'),pin=get('plate-temp-tri-point');
  assert.match(holding.tools,/克氏针/);
  assert.ok(pin.parent.visible);
  const platePose=body.matrixWorld.clone(),tip=pin.matrixWorld.clone();
  for (const spec of clamps) {
    const {interval:[,,,release,open,end]}=spec;
    step('release',release);
    near(jaws(spec),2*spec.halfWidth);
    step('release',open);
    assert.ok(jaws(spec)>2*spec.halfWidth+5);
    near(get(spec.id).position.distanceTo(vec(...spec.center)),0);
    step('release',(open+end)/2);
    assert.ok(get(spec.id).position.distanceTo(vec(...spec.center))>10);
    step('release',end);
    assert.equal(get(spec.id).visible,false);
    assert.deepEqual(body.matrixWorld.elements,platePose.elements);
    assert.deepEqual(pin.matrixWorld.elements,tip.elements);
    assert.ok(pin.parent.visible);
  }
  step('plateHole',0);
  assert.deepEqual(snapshot(),[]);
});

test('倒拖可重现夹持姿态，旧单镜复位钳不跨镜留置',()=>{
  step('grip',.46);
  const before=snapshot();
  step('release',.72);
  step('final',1);
  step('grip',.46);
  assert.deepEqual(snapshot(),before);
  for (const id of ['ankle-orif','femoral-shaft-imn']) {
    const [spec]=story(id).fx.clamps;
    const parent=new T.Group(),update=reductionClamp(parent,spec);
    const info={labels:[]};
    update({stage:spec.stage},(spec.interval[2]+spec.interval[3])*.5,info);
    assert.ok(parent.children[0].visible);
    assert.equal(info.labels[0][0],spec.name);
    update({stage:'hold'},.5,info);
    assert.equal(parent.children[0].visible,false);
  }
});
