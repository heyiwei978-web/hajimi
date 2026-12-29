import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources,hash} from '../scripts/anatomy/fractures/sources.mjs';
import {plateFrame,plateClearance,cortexLead,headTravel} from '../js/anatomy-fracture-plating.mjs';
import {plateSystem,compressionProgress} from '../js/anatomy-fracture-plate.mjs';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';

const file=new URL('../content/anatomy/fractures/fx-forearm-both-bone-plate.json',import.meta.url);
const board=JSON.parse(readFileSync(file,'utf8'));
const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
const {plates}=board.fx;
const systems=plates.map(spec=>{
  const source=sources.get(spec.source),original=hash(source.attributes.position.array);
  const frame=plateFrame(spec);
  const {root,update}=plateSystem(spec,source);
  const get=name=>root.getObjectByName(spec.prefix+'-plate-'+name);
  return {spec,source,original,frame,root,update,get,body:get('body-contoured')};
});
const rig=fractureRig(board,sources);
const shot=(stage,index)=>board.shots.find(s=>s.stage===stage && s.index===index);
const v=(...a)=>new T.Vector3(...a);
const twoSided=new T.MeshBasicMaterial({side:T.DoubleSide});
const near=(a,b,e=1e-5)=>assert.ok(Math.abs(a-b)<e,a+' vs '+b);
const proxy=m=>{
  const copy=new T.Mesh(m.geometry,twoSided);
  copy.matrixWorld.copy(m.matrixWorld);
  return copy;
};
const ray=(m,p,d,limit=Infinity)=>new T.Raycaster(p,d,0,limit).intersectObject(m,false).map(h=>h.distance);
const visible=prefix=>{
  const parts=new Set();
  rig.scene.traverseVisible(m=>{
    if(m.isMesh && m.name.startsWith(prefix+'-plate-')) parts.add(m.userData.partOf.slice(8));
  });
  return parts;
};

test('尺桡两板实例独立，直板四孔，偏心槽贯通全行程并带有倾斜承压面',t=>{
  assert.deepEqual(plates.map(p=>p.source),['FMA23467','FMA23464']);
  const names=new Set();
  for(const {spec,source,frame,root,update,body} of systems) {
    const {holes,x,y,z,scale}=frame;
    assert.equal(holes.length,4);
    assert.deepEqual(holes.map(h=>!!h.shift),[false,true,false,false]);
    assert.ok(holes.every(h=>h.cortical && !h.lag && h.pitch===cortexLead));
    for(const h of holes) near(h.foot[0],holes[0].foot[0]);
    root.traverse(m=>{
      if(!m.isMesh) return;
      assert.ok(m.name.startsWith(m.userData.partOf+'-'));
      assert.ok(m.name.startsWith(spec.prefix+'-plate-') && !names.has(m.name));
      names.add(m.name);
    });
    const g=body.geometry,edges=new Map();
    for(let i=0;i<g.index.count;i+=3) for(let k=0;k<3;k++) {
      const a=g.index.getX(i+k),b=g.index.getX(i+(k+1)%3);
      const key=Math.min(a,b)*g.attributes.position.count+Math.max(a,b);
      const e=edges.get(key)||[0,0];
      e[0]++;
      e[1]+=a<b?1:-1;
      edges.set(key,e);
    }
    assert.ok([...edges.values()].every(([n,d])=>n===2 && d===0));
    assert.equal(g.attributes.position.count-edges.size+g.index.count/3,2-2*holes.length);
    const report=plateClearance(spec,source,g);
    assert.ok(report.min>.10 && report.min<.19 && report.intrusions===0);
    assert.ok(g.userData.maxVertexGap<.4);
    update('locked',1);
    const plate=proxy(body),offset=v(...spec.slide);
    const p=holes[1].at(.4);
    const neutral=ray(plate,p,x)[0],eccentric=ray(plate,p.clone().add(offset),x)[0];
    assert.ok(neutral-eccentric>.25);
    for(let j=0;j<=8;j++) for(let k=0;k<8;k++) {
      const d=x.clone().multiplyScalar(Math.cos(k*Math.PI/4)).addScaledVector(y,Math.sin(k*Math.PI/4));
      const start=holes[1].at(-5).addScaledVector(offset,j/8).addScaledVector(d,1.91*scale);
      assert.equal(ray(plate,start,z).length,0);
    }
    // At the identical offset, a circular hole would block the threaded body.
    assert.ok(ray(plate,holes[0].at(-5).add(offset).addScaledVector(y,-1.91*scale),z).length>=2);
    t.diagnostic(JSON.stringify({side:spec.prefix,neutral,eccentric,gap:report.min}));
  }
});

test('两侧钻孔、测深、撤针及非锁定皮质骨螺钉均沿本孔轴向推进',()=>{
  for(const {spec,source,original,frame,get,update} of systems) {
    const {holes,scale}=frame;
    const bone=new T.Mesh(source,twoSided);
    update('plate',.64);
    assert.ok(get('temp').visible && !get('temp-chuck').visible);
    near(get('body').position.z,0);
    for(const [i,h] of holes.entries()) {
      const n=i+1,screw=get('screw-'+n),driver=get('driver-'+n);
      const step=u=>update('plateHole',i===3?.08+.92*u:u,{index:i});
      const shift=i===1?v(...spec.slide):v();
      const hits=ray(bone,h.at(0),h.inward);
      assert.equal(hits.length,2);
      assert.ok(hits[1]>(h.length+1.5)*scale);
      if(i===3) {
        update('plateHole',.037,{index:i});
        assert.ok(get('temp').visible && !get('wire-4').visible);
      }
      step(.11);
      assert.equal(get('temp').visible,i<3);
      assert.ok(get('wire-'+n).visible);
      step(.18+.25*.61);
      const drill=get('drill-'+n),angle=drill.rotation.z;
      near(drill.getWorldPosition(v()).distanceTo(h.at(h.length+.45).add(shift)),0);
      near(get('wire-'+n).getWorldPosition(v()).distanceTo(h.at(h.length+1.5).add(shift)),0);
      step(.18+.25*.75);
      assert.ok(drill.rotation.z<angle);
      step(.52);
      assert.ok(get('gauge-'+n).visible && !drill.visible);
      near(get('gauge-'+n).getWorldPosition(v()).distanceTo(h.at(-.043).add(shift)),0);
      assert.equal(screw.userData.kind,i===1?'eccentric':'cortical');
      for(let j=0;j<=24;j++) {
        const u=i===1?.075+.825*j/24:.17+.64*j/24;
        const info=step(.61+.30*u);
        assert.doesNotMatch(info.tools,/锁定/);
        near(screw.rotation.z,driver.rotation.z);
        near(screw.position.z,cortexLead*screw.rotation.z/(2*Math.PI));
        near(driver.position.z-screw.position.z,1.49);
      }
      step(.96);
      assert.ok(!driver.visible && get('wire-'+n).visible);
      step(1);
      assert.ok(!get('wire-'+n).visible);
      near(screw.getWorldPosition(v()).distanceTo(h.at(0)),0);
      // The bearing surface is a smooth cone, including the eccentric head.
      const p=screw.children[0].geometry.attributes.position;
      for(let row=4;row<=26;row++) {
        const r=k=>Math.hypot(p.getX(24*row+k),p.getY(24*row+k));
        for(let k=1;k<24;k++) near(r(k),r(0));
      }
    }
    assert.equal(hash(source.attributes.position.array),original);
  }
});

test('斜孔入座时钉头、导针和远段同移，板及已固定近端保持原位',t=>{
  for(const {spec,frame} of systems) {
    const {prefix}=spec;
    const {x,y,z,scale,holes}=frame;
    const h=holes[1],slide=v(...spec.slide);
    const action=shot(prefix+'Hole',1);
    const group=rig.nodes.get(prefix+'Dist').group;
    const get=name=>rig.scene.getObjectByName(prefix+'-plate-'+name);
    const plate=get('body-contoured'),screw=get('screw-2'),wire=get('wire-2');
    let minSeat=Infinity,minSurface=Infinity;
    for(let j=0;j<=10;j++) {
      const u=.70+.18*j/10;
      const info=rig.pose(action,u);
      assert.match(info.tools,/偏心孔/);
      const progress=compressionProgress(1,u);
      const axis=h.at(0).addScaledVector(slide,1-progress);
      near(axis.distanceTo(h.at(0).applyMatrix4(group.matrixWorld)),0);
      near(get('channel-2').getWorldPosition(v()).distanceTo(axis),0);
      near(get('screw-1').getWorldPosition(v()).distanceTo(holes[0].at(0)),0);
      near(screw.position.z,-headTravel*(1-progress));
      near(wire.getWorldPosition(v()).distanceTo(axis.clone().addScaledVector(z,(h.length+1.5)*scale)),0);
      const distal=group.getObjectByName(prefix+'Dist-cortex');
      const moving=distal.geometry.clone().applyMatrix4(distal.matrixWorld);
      const clearance=plateClearance(spec,moving,plate.geometry);
      minSurface=Math.min(minSurface,clearance.min);
      assert.equal(clearance.intrusions,0);
      const male=proxy(screw.children[0]),female=proxy(plate);
      let closest=Infinity;
      for(const depth of [.10,.48,1.05,2.17]) for(let k=0;k<8;k++) {
        const d=x.clone().multiplyScalar(Math.cos(k*Math.PI/4)).addScaledVector(y,Math.sin(k*Math.PI/4));
        const p=axis.clone().addScaledVector(z,depth*scale);
        const gap=ray(female,p,d,4.8)[0]-ray(male,p,d,4.8).at(-1);
        assert.ok(gap>0);
        closest=Math.min(closest,gap);
      }
      assert.ok(closest<.2);
      minSeat=Math.min(minSeat,closest);
    }
    assert.ok(minSurface>.10);
    t.diagnostic(JSON.stringify({prefix,minSeat,minSurface}));
  }
});

test('换侧时尺骨板保持两钉一针，桡骨转动时板与已固定骨段共同旋转',()=>{
  const held=new Set(['body','screw-1','screw-2','temp']);
  const complete=new Set(['body','screw-1','screw-2','screw-3','screw-4']);
  for(const stage of ['rAccess','rGrip','rAlign','rPlate','rHole']) {
    for(const s of board.shots.filter(s=>s.stage===stage)) {
      rig.pose(s,.62);
      assert.deepEqual(visible('u'),held);
    }
  }
  rig.pose(shot('uHole',2),.4);
  assert.deepEqual(visible('r'),complete);
  const final=shot('final');
  function pose(t) {
    rig.pose(final,t);
    for(const {spec,frame} of systems) {
      assert.deepEqual(visible(spec.prefix),complete);
      for(const [i,h] of frame.holes.entries()) {
        const bone=rig.nodes.get(spec.prefix+(i===1||i===2?'Dist':'Prox')).group;
        const center=h.at(0).applyMatrix4(bone.matrixWorld);
        const screw=rig.scene.getObjectByName(spec.prefix+'-plate-screw-'+(i+1));
        near(screw.getWorldPosition(v()).distanceTo(center),0);
      }
    }
    return plates.map(p=>rig.scene.getObjectByName(p.prefix+'-plate-screw-2').getWorldPosition(v()));
  }
  const start=pose(0),turn=pose(.41),back=pose(1);
  near(turn[0].distanceTo(start[0]),0);
  assert.ok(turn[1].distanceTo(start[1])>2);
  near(back[1].distanceTo(start[1]),0);
  rig.pose(shot('rAlign'),.45);
  assert.deepEqual(visible('u'),held);
  assert.deepEqual(visible('r'),new Set());
  near(pose(.41)[1].distanceTo(turn[1]),0);
});
