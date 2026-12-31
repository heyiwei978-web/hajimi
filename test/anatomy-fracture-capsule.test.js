import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Box3,Raycaster,Triangle,Vector3} from 'three';
import {surgicalWindow} from '../js/anatomy-fracture-window.mjs';

const spec={ports:[[0,0]],length:28,extent:27,joint:{floor:-16.3}};
const phases=['skin','fat','fascia','muscle','capsule','closeCapsule','closeDeep','closeSkin'];
const at=(root,id)=>root.getObjectByName('window-'+id);
const position=(m,i)=>new Vector3().fromBufferAttribute(m.geometry.attributes.position,i);
const near=(a,b,tolerance=.0001)=>assert.ok(Math.abs(a-b)<tolerance,a+' vs '+b);
const needleTime=(i,q)=>.08+.84*(i+q)/3;

function section(m,u) {
  const row=[],a=m.geometry.attributes.position;
  for (let i=0;i<a.count;i++) {
    if (a.getX(i)>0 && Math.abs(a.getY(i)-u*14)<.0001) row.push(position(m,i));
  }
  assert.ok(row.length>10);
  return {gap:Math.min(...row.map(v=>v.x)),highest:row.reduce((h,v)=>v.z>h.z?v:h)};
}

test('独立双层囊壁闭合无破面，保留真实平台透视孔和前四层，不增造底面',()=>{
  const {root,update}=surgicalWindow(spec);
  const shell=at(root,'capsule');
  assert.equal(shell.userData.role,'capsule');
  assert.equal(shell.material.roughness,.45);
  assert.equal(shell.material.metalness,0);
  assert.equal(shell.material.opacity,.91);
  assert.ok(!at(root,'periosteum'));
  const {index,attributes:{position:p}}=shell.geometry;
  const faces=new Triangle(),edges=new Map();
  update('hold',.3);
  for (let j=0;j<index.count;j+=3) {
    const tri=[0,1,2].map(k=>index.getX(j+k));
    faces.set(...tri.map(i=>position(shell,i)));
    assert.ok(faces.getArea()>1e-6);
    for (let i=0;i<3;i++) {
      const a=tri[i],b=tri[(i+1)%3];
      const key=Math.min(a,b)*p.count+Math.max(a,b);
      const count=edges.get(key)||[0,0];
      count[0]++;
      count[1]+=a<b?1:-1;
      edges.set(key,count);
    }
  }
  assert.ok([...edges.values()].every(([count,direction])=>count===2 && !direction));
  assert.equal(p.count-edges.size+index.count/3,4);
  assert.ok(new Box3().setFromObject(shell,true).min.z>spec.joint.floor);
  root.updateMatrixWorld(true);
  const ray=new Raycaster(new Vector3(.62,.16,5),new Vector3(0,0,-1));
  for (const name of ['skin','fat','fascia','muscle','capsule']) {
    const m=at(root,name);
    assert.ok(m.visible && m.material.opacity>=.85);
    assert.equal(ray.intersectObject(m,false).length,0);
  }
  update('muscle',1);
  const hits=ray.intersectObject(shell,false);
  assert.equal(hits.length,2);
  near(hits[1].distance-hits[0].distance,3.2,.01);
});

test('囊壁在刀尖之后释放，内壁随切缘外翻，固定钩仍与肌束相接',()=>{
  const {root,update}=surgicalWindow(spec);
  const shell=at(root,'capsule');
  const before=update('muscle',.8);
  assert.match(before.tools,/髂胫束区/);
  assert.ok(before.labels.some(([text])=>text==='肌束示意'));
  update('capsule',0);
  const held=at(root,'hook-right').position.clone();
  near(section(shell,.18).gap,0);
  const info=update('capsule',.46);
  const tip=at(root,'scalpel');
  assert.ok(tip.visible && tip.position.y<.18*14 && tip.position.y>-.18*14);
  assert.equal(at(root,'scalpel-blade').userData.contact,'capsule');
  assert.ok(info.labels.some(([text])=>text==='切开关节囊'));
  near(section(shell,-.18).gap,0);
  assert.ok(section(shell,.18).gap>1.8);
  const open=update('capsule',.94);
  const middle=section(shell,0);
  assert.ok(middle.gap>2.5 && middle.highest.x>middle.gap+1.7);
  assert.ok(open.labels.some(([name,xyz])=>name==='平台关节面' && xyz[2]===spec.joint.floor));
  assert.deepEqual(at(root,'hook-right').position,held);
});

test('关节液仅沿已打开的囊壁短距离下移，三滴均贴近对应侧',()=>{
  const {root,update}=surgicalWindow(spec);
  const shell=at(root,'capsule');
  const drops=[0,1,2].map(i=>at(root,'capsule-fluid-'+i));
  update('capsule',.30);
  assert.ok(drops.every(m=>!m.visible));
  for (const [i,d] of drops.entries()) {
    assert.equal(d.userData.role,'fluid');
    assert.equal(d.material.roughness,.35);
    assert.ok(d.material.opacity>=.6 && d.material.opacity<=.8);
    const sign=i===1?1:-1;
    const y=[],z=[];
    for (const t of [[.50,.62],[.61,.74],[.68,.82]][i]) {
      update('capsule',t);
      root.updateMatrixWorld(true);
      assert.ok(d.visible && sign*d.position.x>0);
      const ray=new Raycaster(new Vector3(0,d.position.y,d.position.z),new Vector3(sign,0,0));
      const hit=ray.intersectObject(shell,false)[0];
      assert.ok(hit && hit.point.distanceTo(d.position)<.23);
      y.push(d.position.y);
      z.push(d.position.z);
    }
    assert.ok(y[1]<y[0] && z[1]<z[0]);
  }
  update('closeCapsule',0);
  assert.ok(drops.every(m=>!m.visible));
});

test('三针逐段合拢囊壁，撤钩后再合筋膜和皮肤',()=>{
  const {root,update}=surgicalWindow(spec);
  const capsule=at(root,'capsule');
  const knots=[0,1,2].map(i=>at(root,'stitch-0-capsule-'+i));
  const levels=[.22,0,-.22];
  for (const [i,u] of levels.entries()) {
    const info=update('closeCapsule',needleTime(i,.34));
    assert.ok(info.labels.some(([l])=>l==='关节囊缝合'));
    assert.equal(at(root,'holder-needle').userData.contact,'capsule');
    assert.ok(at(root,'hook-left').visible && at(root,'hook-right').visible);
    assert.ok(section(capsule,u).gap>1.5);
    assert.equal(knots.filter(m=>m.visible).length,i+1);
    update('closeCapsule',needleTime(i,.81));
    near(section(capsule,u).gap,0);
    if (i<2) assert.ok(section(capsule,levels[i+1]).gap>1.5);
    assert.equal(knots[i].userData.contact,'capsule');
    assert.ok(!at(root,'stitch-0-fascia').visible && !at(root,'stitch-0-0').visible);
  }
  update('closeDeep',.6);
  assert.ok(!at(root,'hook-left').visible && at(root,'stitch-0-fascia').visible);
  assert.ok(knots.every(m=>m.visible) && !at(root,'stitch-0-0').visible);
  update('closeSkin',1);
  assert.ok(knots.every(m=>m.visible) && at(root,'stitch-0-0').visible && at(root,'stitch-0-1').visible);
});

test('倒拖复现囊壁、器械和针线，未配置关节时保留原骨膜窗',()=>{
  const {root,update}=surgicalWindow(spec);
  const frame=(stage,t)=>{
    const info=update(stage,t),visible=[];
    root.updateMatrixWorld(true);
    root.traverseVisible(m=>{
      if (!m.isMesh) return;
      visible.push([m.name,...m.matrixWorld.elements,position(m,0).toArray()]);
    });
    const a=at(root,'capsule').geometry.attributes;
    return {info,visible,xyz:a.position.array.slice(),normal:a.normal.array.slice(),color:a.color.array.slice()};
  };
  for (const [i,stage] of phases.entries()) {
    const now=frame(stage,.57);
    update('closeSkin',1);
    update('capsule',.15,true);
    assert.deepEqual(frame(stage,.57),now);
    if (i) assert.deepEqual(frame(phases[i-1],1),frame(stage,0));
  }
  const old=surgicalWindow({joint:{}});
  assert.ok(at(old.root,'periosteum') && !at(old.root,'capsule'));
  assert.throws(()=>old.update('capsule',.2));
  assert.throws(()=>surgicalWindow({...spec,joint:{floor:-11}}));
});
