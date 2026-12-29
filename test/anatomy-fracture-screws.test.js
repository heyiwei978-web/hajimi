import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {gunzipSync} from 'node:zlib';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {screwSystem} from '../js/anatomy-fracture-screws.mjs';

// Independent fixture from the UM1 mesh. These are model coordinates and
// offsets, not clinical measurements or device specifications.
const display = {
  direction:[.690043477,.664,.288],
  axes:[
    {entry:[-61.757965255,28.075250643,-29.910006773],length:82.084422889,seat:3.0584673},
    {entry:[-65.61436919,39.568748568,-25.776443604],length:76.764386688,seat:2.5517383},
    {entry:[-64.121856917,37.076277694,-36.639703652],length:80.905804781,seat:1.3798938}
  ]
};
const {root,update} = screwSystem(display);
const direction = new T.Vector3(...display.direction).normalize();
const part = (name,i) => root.getObjectByName(name+'-'+(i+1));
const xyz = () => new T.Vector3();
const vertex = (p,i) => xyz().fromBufferAttribute(p,i);
const tau = 2*Math.PI;
const close = (a,b,e = 1e-6) => assert.ok(Math.abs(a-b)<e,a+' vs '+b);
const visible = () => {
  const result = [];
  root.traverseVisible(m => { if (m.isMesh) result.push(m); });
  return result;
};
const count = type => new Set(visible().filter(m => m.userData.partOf.startsWith(type+'-'))
  .map(m => m.userData.partOf)).size;
const snapshot = () => visible().map(m => [m.name,...m.matrixWorld.elements]);

test('三轴各自保留导针，依次装配后只拔除导针，首次导针兼作临时固定',() => {
  update('idle',0);
  assert.equal(visible().length,0);
  for (let i=0; i<3; i++) {
    const frame = update('wire',.55,i);
    assert.equal(count('wire'),i+1);
    assert.equal(count('screw'),0);
    assert.equal(count('chuck'),1);
    if (!i) assert.match(frame.tools,/临时固定/);
    update('wire',1,i);
    assert.equal(count('chuck'),0);
    const d = display.axes[i];
    const wire = part('wire',i);
    const tip = xyz().setFromMatrixPosition(wire.matrixWorld);
    const target = new T.Vector3(...d.entry).addScaledVector(direction,d.length);
    assert.ok(tip.distanceTo(target)<1e-7);
    assert.ok(new T.Vector3(0,0,1).transformDirection(wire.matrixWorld).distanceTo(direction)<1e-8);
  }
  update('confirm',.5);
  assert.equal(count('wire'),3);
  assert.equal(visible().filter(m => m.userData.role==='implant').length,0);
  for (const stage of ['drill','gauge','screw']) {
    for (let i=0; i<3; i++) {
      update(stage,.5,i);
      assert.equal(count('wire'),3);
      assert.equal(count(stage==='screw' ? 'driver' : stage),1);
      assert.equal(count('screw'),stage==='screw' ? i+1 : 0);
      update(stage,1,i);
      assert.equal(count(stage==='screw' ? 'driver' : stage),0);
    }
  }
  update('screw',1,2);
  const locked = visible().filter(m => m.userData.role==='implant').map(m => m.matrixWorld.toArray());
  for (let i=0; i<=3; i++) {
    update('withdraw',i/3);
    assert.equal(count('wire'),3-i);
    assert.deepEqual(visible().filter(m => m.userData.role==='implant').map(m => m.matrixWorld.toArray()),locked);
  }
  update('locked',1);
  assert.equal(visible().length,3);
  assert.ok(visible().every(m => m.userData.xray && m.userData.role==='implant'));
});

test('任意倒播和一镜三轨均保持绝对位姿，标签按世界坐标取点',() => {
  for (const stage of ['wire','drill','gauge','screw','withdraw','locked']) {
    for (let i=0; i<3; i++) {
      const f = (i+.4375)/3;
      const expected = update(stage,f,'all');
      const matrices = snapshot();
      update('withdraw',.932);
      update('idle',.11);
      update('screw',.44,2);
      const frame = update(stage,f,'all');
      assert.deepEqual(frame,expected);
      assert.deepEqual(snapshot(),matrices);
      assert.equal(frame.focus.length,3);
      assert.ok(frame.focus.every(Number.isFinite));
      assert.ok(frame.labels.length<=3);
      for (const [name,p,side,row,object] of frame.labels) {
        assert.ok(name && p.length===3 && p.every(Number.isFinite));
        assert.ok(['left','right'].includes(side) && row>=.24 && row<=.75);
        assert.equal(object,null);
      }
      if (['withdraw','locked'].includes(stage)) continue;
      update(stage,.4375,i);
      const discrete=snapshot();
      assert.equal(discrete.length,matrices.length);
      discrete.forEach(([name,...elements],j) => {
        assert.equal(name,matrices[j][0]);
        elements.forEach((x,k) => close(x,matrices[j][k+1],1e-8));
      });
    }
  }
});

test('旋转与实际螺纹同导程，六角驱动头同相位且就位后先退驱动头',() => {
  for (let i=0; i<3; i++) {
    const screw=part('screw',i);
    const bit=part('driver',i);
    const {pitch,length,seat}=screw.userData;
    const p = screw.children[0].geometry.attributes.position;
    const peaks = [];
    for (let j=0; j<p.count; j++) {
      const v = vertex(p,j);
      if (v.x<2.62 || Math.abs(v.y)>1e-6 || v.z < -26 || v.z > -3) continue;
      if (!peaks.length || v.z-peaks.at(-1).at(-1)>1) peaks.push([]);
      peaks.at(-1).push(v.z);
    }
    const centers = peaks.map(row => (row[0]+row.at(-1))/2);
    assert.ok(centers.length>=6);
    for (let j=1; j<centers.length; j++) close(centers[j]-centers[j-1],pitch,.19);
    let last = -seat;
    for (let j=0; j<=160; j++) {
      update('screw',.19+.64*j/160,i);
      assert.ok(screw.position.z>=last-1e-9 && screw.position.z<=length+1e-9);
      close(screw.position.z-length,screw.rotation.z*pitch/tau,1e-8);
      close(bit.rotation.z,screw.rotation.z);
      close(screw.position.z-bit.position.z,length+seat+1.84);
      last=screw.position.z;
    }
    update('screw',.93,i);
    close(screw.position.z,length);
    assert.ok(bit.position.z < -seat-4.75);
  }
});

test('切削屑随钻入出现，退出反转，测深游标落在实际导针尾端',() => {
  for (let i=0; i<3; i++) {
    const drill=part('drill',i);
    update('drill',.2,i);
    assert.equal(count('chips'),0);
    assert.ok(drill.position.z<0);
    update('drill',.45,i);
    assert.ok(drill.position.z>0 && count('chips')===1);
    const before = drill.rotation.z;
    update('drill',.64,i);
    const full = drill.rotation.z;
    assert.ok(full>before && drill.position.z<display.axes[i].length);
    update('drill',.77,i);
    assert.ok(drill.rotation.z<full && count('chips')===0);
    update('gauge',.71,i);
    const wire=part('wire',i).children[0];
    const pointer=root.getObjectByName('gauge-'+(i+1)+'-sliding-index');
    const tail=new T.Vector3(0,0,wire.geometry.boundingBox.min.z).applyMatrix4(wire.matrixWorld);
    assert.ok(tail.distanceTo(xyz().setFromMatrixPosition(pointer.matrixWorld))<1e-5);
  }
});

test('钻杆刻度只改变反射色，不在钻孔路径上添加实体或扩大轴径',() => {
  for (let i=0; i<3; i++) {
    update('drill',.64,i);
    const drill=part('drill',i);
    const flutes=drill.children[0];
    const shader={...T.ShaderLib.physical,uniforms:{}};
    flutes.material.onBeforeCompile(shader);
    assert.match(shader.vertexShader,/mm = position/);
    assert.match(shader.fragmentShader,/float grade = clamp\(floor\(\(mm.z \+ 137\.\)\/6\.5 \+ \.5\), 0\., 10\.\)/);
    assert.match(shader.fragmentShader,/ink\*step\(2\.,length\(mm.xy\)\)/);
    assert.match(shader.fragmentShader,/outgoingLight \+= panel/);
    assert.equal(flutes.material.customProgramCacheKey(),'procedure-studio-etched-drill');
    const near = drill.children.filter(m => envelope(m.geometry).hi>=-145);
    assert.equal(near.length,1);
    assert.equal(near[0],flutes);
    const p=flutes.geometry.attributes.position;
    let outer=0;
    for (let j=0; j<p.count; j++) {
      const {x,y,z}=vertex(p,j);
      if (z>=-155 && z<=-67) outer=Math.max(outer,Math.hypot(x,y));
    }
    close(outer,2.16);
  }
});

test('六角凹槽和六角驱动头逐方向吻合，驱动头与孔底保留余量',() => {
  const rays = new T.Raycaster();
  const material = new T.MeshBasicMaterial({side:T.DoubleSide});
  // Evaluate the two coaxial local cross sections after cancelling their
  // shared rotation. The wire occupies the open centre of both parts.
  function radii(mesh,z,angle) {
    rays.set(new T.Vector3(0,0,z),new T.Vector3(Math.cos(angle),Math.sin(angle),0));
    return rays.intersectObject(mesh,false).map(hit => hit.distance);
  }
  for (let i=0; i<3; i++) {
    update('screw',.55,i);
    const screw=part('screw',i);
    const driver=part('driver',i);
    const recess=new T.Mesh(screw.children[0].geometry,material);
    const head=new T.Mesh(driver.children[0].geometry,material);
    const {length,seat}=screw.userData;
    const back=-length-seat;
    const gap=(back-1.62)-(driver.position.z-screw.position.z);
    assert.ok(gap>.2 && gap<.23);
    const r=[];
    for (let j=0; j<36; j++) {
      const phi=tau*(j+.037)/36;
      const wall=radii(recess,back-2.5,phi)[0];
      const shaft=radii(head,-.66,phi);
      const clearance=wall-shaft.at(-1);
      assert.ok(shaft[0]>.8 && clearance>.097 && clearance<.13);
      r.push(wall);
    }
    assert.ok(Math.max(...r)-Math.min(...r)>.26);
    r.forEach((value,j) => close(value,r[j%6],1e-5));
  }
});

// Compute the actual inner and outer radii of each triangulated object.
// Looking at vertices alone would overestimate the inscribed bore.
const measures = new Map();
function envelope(g) {
  if (measures.has(g)) return measures.get(g);
  const p = g.attributes.position;
  let inner = Infinity, outer = 0;
  assert.ok(g.index && p.count===g.attributes.normal.count);
  const point = i => vertex(p,g.index.getX(i));
  const v=xyz(), w=xyz();
  for (let j=0; j<g.index.count; j+=3) {
    const tri = [point(j),point(j+1),point(j+2)];
    const area = v.subVectors(tri[1],tri[0]).cross(w.subVectors(tri[2],tri[0])).lengthSq();
    assert.ok(area>1e-15,'Collapsed metal triangle at '+j);
    let negative = true, positive = true;
    tri.forEach((a,k) => {
      const b = tri[(k+1)%3];
      const side = a.x*b.y-a.y*b.x;
      negative &&= side < -1e-10;
      positive &&= side > 1e-10;
      const x=b.x-a.x, y=b.y-a.y;
      const fraction = -(a.x*x+a.y*y)/((x*x+y*y)||1);
      const t = Math.min(1,Math.max(0,fraction));
      inner = Math.min(inner,Math.hypot(a.x+t*x,a.y+t*y));
      outer = Math.max(outer,Math.hypot(a.x,a.y));
    });
    if (positive || negative) inner = 0;
  }
  g.computeBoundingBox();
  const result={inner,outer,lo:g.boundingBox.min.z,hi:g.boundingBox.max.z};
  measures.set(g,result);
  return result;
}

test('全部金属部件有可追踪的唯一身份，空心件实际内孔全程避开导针',() => {
  const names = new Set();
  const hardware = [];
  root.traverse(m => {
    if (!m.isMesh) return;
    const {role,axisIndex,partOf,xray,contact} = m.userData;
    assert.ok(m.name && !names.has(m.name));
    names.add(m.name);
    assert.ok(partOf.endsWith('-'+(axisIndex+1)) && contact);
    assert.ok(['other','instrument','implant'].includes(role));
    assert.equal(xray,role!=='other');
    if (!xray) return;
    assert.ok(m.material.isMeshPhysicalMaterial);
    assert.equal(m.material.customProgramCacheKey(),
      m.name.endsWith('-flutes') ? 'procedure-studio-etched-drill' : 'procedure-studio');
    const stats=envelope(m.geometry);
    if (partOf.startsWith('wire-')) {
      assert.ok(stats.outer<=.8001);
    } else {
      assert.ok(stats.inner>.81,m.name+' has insufficient bore '+stats.inner);
    }
    if (role==='implant') {
      hardware.push(m);
      close(m.material.roughness,.38);
      close(m.material.metalness,.85);
      close(stats.outer,4.1);
      close(stats.hi,0);
    }
  });
  assert.equal(hardware.length,3);
  assert.equal(new Set(hardware.map(m => m.geometry)).size,3);
  assert.equal(part('drill',0).children[0].geometry,part('drill',2).children[0].geometry);
  assert.equal(part('wire',0).children[0].geometry,part('wire',1).children[0].geometry);
});

test('三轨并行距离可容纳运转与退出时的最大外径，邻线导针与已落位螺钉无交叠',t => {
  const bases=display.axes.map(a => new T.Vector3(...a.entry));
  const separation=bases.map(a => bases.map(b => a.clone().sub(b).projectOnPlane(direction).length()));
  let checks=0, closest=Infinity, activeTriangles=0, activeMeshes=0;
  for (const stage of ['wire','drill','gauge','screw','withdraw']) {
    for (let frame=0; frame<=300; frame++) {
      update(stage,frame/300,'all');
      const frameMeshes=visible();
      activeMeshes=Math.max(activeMeshes,frameMeshes.length);
      const triangles=frameMeshes.reduce((sum,m) =>
        sum+(m.geometry.index?.count || m.geometry.attributes.position.count)/3,0);
      activeTriangles=Math.max(activeTriangles,triangles);
      const metal=frameMeshes.filter(m => m.userData.xray).map(m => {
        const stats=envelope(m.geometry);
        const z=xyz().setFromMatrixPosition(m.matrixWorld).dot(direction);
        return {m,axis:m.userData.axisIndex,z0:z+stats.lo,z1:z+stats.hi,r:stats.outer};
      });
      for (let i=0; i<metal.length; i++) {
        const a=metal[i];
        for (let j=i+1; j<metal.length; j++) {
          const b=metal[j];
          if (a.axis===b.axis || a.z1<b.z0 || b.z1<a.z0) continue;
          const margin=separation[a.axis][b.axis]-a.r-b.r;
          assert.ok(margin>0,a.m.name+' / '+b.m.name+' clearance '+margin);
          closest=Math.min(closest,margin);
          checks++;
        }
      }
    }
  }
  assert.ok(checks>10000);
  t.diagnostic(JSON.stringify({checks,closest,activeTriangles,activeMeshes}));
});

test('UM1 实网格逐轴射线复算，钉尖保留在头内，钉尾和测深尺吻合外侧面',async () => {
  const bytes=gunzipSync(readFileSync(new URL('../content/anatomy/context/context.glb.gz',import.meta.url)));
  const {scene}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
  const g=scene.getObjectByName('UM1').geometry.scale(1000,1000,1000);
  const femur=new T.Mesh(g,new T.MeshBasicMaterial({side:T.DoubleSide}));
  const ray=new T.Raycaster();
  for (let i=0; i<3; i++) {
    const {entry,length}=display.axes[i];
    const start=new T.Vector3(...entry);
    const axis=part('axis',i).quaternion;
    function hits(x,y) {
      const origin=new T.Vector3(x,y,-20).applyQuaternion(axis).add(start);
      ray.set(origin,direction);
      return ray.intersectObject(femur,false).map(h => h.distance-20);
    }
    const t=hits(0,0);
    assert.equal(t.length,2);
    close(t[0],0,1e-5);
    close(t[1]-length,6.5,1e-5);
    const depth=new Map();
    for (const [phase,meshName] of [['gauge','stem'],['screw','cannulated']]) {
      update(phase,phase==='screw' ? 1 : .56,i);
      const mesh=root.getObjectByName(phase+'-'+(i+1)+'-'+meshName);
      const p=mesh.geometry.attributes.position;
      let minimum=Infinity;
      for (let j=0; j<p.count; j++) {
        const v=vertex(p,j);
        if (Math.hypot(v.x,v.y)<=2.65+.001 || v.z+mesh.parent.position.z < -6) continue;
        const key=v.x.toFixed(4)+','+v.y.toFixed(4);
        if (!depth.has(key)) depth.set(key,hits(v.x,v.y)[0]);
        const clearance=depth.get(key)-mesh.parent.position.z-v.z;
        minimum=Math.min(clearance,minimum);
      }
      assert.ok(minimum>=-1e-5 && minimum<.04,mesh.name+' seat gap '+minimum);
    }
  }
});
