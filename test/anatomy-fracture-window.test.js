import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Box3,Ray,Vector3} from 'three';
import {surgicalWindow} from '../js/anatomy-fracture-window.mjs';

const ports=[[.1,-7.7],[5.4,2.2],[-5.2,2.2]];
const names=['skin','fat','fascia','muscle','periosteum'];
const phases=['skin','fat','fascia','muscle','deep','hold','closeDeep','closeSkin'];
const local=(i,u,n=3)=>.08+.84*(i+u)/n;
const vec=(a,i)=>new Vector3().fromBufferAttribute(a,i);
const at=(root,id)=>root.getObjectByName('window-'+id);
const position=(root,id)=>at(root,id).geometry.attributes.position;

// Read the generated buffers, not a second implementation of the pose.
function section(root,id,i,u=0,side=0) {
  const p=position(root,id);
  const [x,y]=ports[i];
  const row=y+4.4*u;
  const points=[];
  for (let k=0;k<p.count;k++) {
    const offset=p.getX(k)-x;
    if (Math.abs(p.getY(k)-row)<1e-5 && Math.abs(offset)<5.25 && offset*side>=0) points.push(vec(p,k));
  }
  assert.ok(points.length>=2,id+' '+row);
  const gap=Math.min(...points.map(p=>Math.abs(p.x-x)));
  const border=points.filter(p=>Math.abs(Math.abs(p.x-x)-gap)<1e-5);
  const heights=border.map(p=>p.z);
  return {gap,depth:Math.max(...heights)-Math.min(...heights),points};
}

test('分层教学窗为独立曲面，边界、材质、角色和导出名称可核查',()=>{
  const {root,update}=surgicalWindow({ports,extent:30});
  const seen=new Set();
  root.traverse(m=>{
    if (!m.isMesh) return;
    assert.ok(m.name && !seen.has(m.name),m.name);
    seen.add(m.name);
    assert.ok(m.userData.partOf && m.userData.role);
    assert.notEqual(m.geometry.type,'BoxGeometry');
  });
  for (const [k,id] of names.entries()) {
    const surface=at(root,id);
    assert.equal(surface.userData.role,id);
    assert.ok(surface.material.isMeshPhysicalMaterial);
    assert.equal(surface.material.roughness,[.55,.70,.45,.50,.45][k]);
    assert.equal(surface.material.metalness,0);
    const box=new Box3().setFromObject(surface,true);
    assert.deepEqual([box.min.x,box.max.x,box.min.y,box.max.y],[-30,30,-30,30]);
  }
  for (let i=0;i<3;i++) {
    const skin=section(root,'skin',i);
    assert.ok(skin.depth>2 && skin.depth<3);
    assert.ok(section(root,'fat',i).depth>skin.depth);
    assert.ok(section(root,'fascia',i).depth<.6);
  }
  update('hold',.3);
  const before=position(root,'muscle').array.slice();
  update('hold',.3,true);
  assert.ok(at(root,'muscle').material.uniforms.moving.value);
  assert.deepEqual(before,position(root,'muscle').array);
  const single=surgicalWindow({ports:[[0,0]],length:18,extent:36});
  single.update('deep',.45);
  assert.equal(new Box3().setFromObject(at(single.root,'skin'),true).max.x,36);
  assert.throws(()=>surgicalWindow({ports,extent:10}));
  assert.throws(()=>update('unknown',.5));
});

test('刀尖逐段打开三处皮缘，未到达的行保持闭合，切缘有厚度和外翻',()=>{
  const {root,update}=surgicalWindow({ports});
  for (let i=0;i<3;i++) {
    const {focus}=update('skin',local(i,.46));
    const tip=at(root,'scalpel').position;
    assert.deepEqual(tip.toArray(),focus);
    assert.ok(Math.abs(tip.y-ports[i][1])<.5);
    assert.ok(section(root,'skin',i,-11/27).gap<.001);
    assert.ok(section(root,'skin',i,11/27).gap>.45);
    assert.ok(section(root,'fat',i).gap<.001);
    if (i<2) assert.ok(section(root,'skin',i+1).gap<.001);
    update('skin',local(i,.97));
    const wall=section(root,'skin',i).points.filter(p=>p.x>ports[i][0]);
    const angle=Math.atan2(wall[6].x-wall[0].x,wall[6].z-wall[0].z)*180/Math.PI;
    assert.ok(angle>30 && angle<60,angle);
  }
});

test('刀尖在各自切口端点停住，皮缘继续外翻时刀片不越过邻近皮肤分区',()=>{
  const {root,update}=surgicalWindow({ports});
  const blade=at(root,'scalpel-blade');
  for (const [i,[,y]] of ports.entries()) {
    update('skin',local(i,.65));
    assert.ok(section(root,'skin',i,-26/27).gap<.001);
    for (const t of [.70,.73,.76,.79,.82]) {
      update('skin',local(i,t));
      root.updateMatrixWorld(true);
      assert.ok(Math.abs(at(root,'scalpel').position.y-(y-4.4))<1e-6);
      const end=new Box3().setFromObject(blade,true).min.y;
      assert.ok(end>y-4.5);
      if (i) assert.ok(end>(ports[0][1]+y)/2);
    }
    assert.ok(section(root,'skin',i,-26/27).gap>.1);
  }
});

test('钝分离器彼此分开，筋膜提拉早于切开，留置拉钩带动肌缘',()=>{
  const {root,update}=surgicalWindow({ports});
  for (let i=1;i<40;i++) {
    update('fat',i/40);
    root.updateMatrixWorld(true);
    const left=new Box3().setFromObject(at(root,'spatula-left-shank'),true);
    const right=new Box3().setFromObject(at(root,'spatula-right-shank'),true);
    assert.ok(left.max.x<right.min.x,'spreader '+i);
  }
  for (let i=0;i<ports.length;i++) {
    update('fascia',local(i,.25));
    const sheet=section(root,'fascia',i,5/27);
    assert.ok(sheet.gap<.001);
    assert.ok(Math.max(...sheet.points.map(p=>p.z))>-5.2);
    assert.ok(at(root,'forceps').visible);
    update('fascia',local(i,.80));
    assert.ok(section(root,'fascia',i).gap>1.2);
    update('muscle',local(i,.10));
    const closed=section(root,'muscle',i,-4/27,-1).gap;
    const initial=at(root,'hook-left').position.x;
    update('muscle',local(i,.60));
    assert.ok(closed<.001);
    const pulled=section(root,'muscle',i,-4/27,-1).gap;
    assert.ok(pulled>1.3);
    assert.ok(Math.abs(Math.abs(at(root,'hook-left').position.x-initial)-pulled)<.05);
  }
  update('hold',.8);
  const membrane=position(root,'periosteum').array.slice();
  update('deep',.05);
  assert.deepEqual(position(root,'periosteum').array,membrane);
});

// Regression samples from the initial dry run. Test both sets of triangle
// edges. Intentional tool-tip contact with its own target is checked above.
function crosses(first,second) {
  const bounds=m=>new Box3().setFromObject(m,true);
  const overlap=bounds(first).intersect(bounds(second));
  if (overlap.isEmpty()) return false;
  function triangles(m) {
    const g=m.geometry, p=g.attributes.position;
    const pts=Array.from({length:p.count},(_,i)=>vec(p,i).applyMatrix4(m.matrixWorld));
    const vertex=i=>pts[g.index ? g.index.getX(i) : i];
    const faces=[];
    const end=g.index?.count ?? p.count;
    for (let i=0;i<end;i+=3) {
      const tri=[vertex(i),vertex(i+1),vertex(i+2)];
      const box=new Box3().setFromPoints(tri);
      if (overlap.intersectsBox(box)) faces.push({tri,box});
    }
    return faces;
  }
  const left=triangles(first),right=triangles(second);
  const ray=new Ray(),hit=new Vector3();
  function pierces(a,b) {
    for (let j=0;j<3;j++) {
      ray.origin.copy(a[j]);
      ray.direction.subVectors(a[(j+1)%3],a[j]);
      const length=ray.direction.lengthSq();
      if (!length) continue;
      ray.direction.normalize();
      if (ray.intersectTriangle(...b,false,hit) && hit.distanceToSquared(a[j])<=length) return true;
    }
    return false;
  }
  return left.some(a=>right.some(b=>a.box.intersectsBox(b.box) && (pierces(a.tri,b.tri) || pierces(b.tri,a.tri))));
}

test('器械通过切口收窄处时，非目标组织与相邻器械保持分离',()=>{
  const {root,update}=surgicalWindow({ports});
  const cases=[
    ['fat',.1,'spatula-left-shank','skin'],
    ['fat',.3,'spatula-right-shank','skin'],
    ['fascia',.158,'scalpel-blade','fat'],
    ['fascia',.45,'scalpel-blade','fat'],
    ['fascia',.725,'scalpel-blade','fat'],
    ['fascia',.22,'scalpel-handle','forceps-jaw-1'],
    ['fascia',.50,'scalpel-grooves','forceps-jaw-0'],
    ['closeDeep',.325,'holder-needle','fat'],
    ['closeDeep',.525,'holder-arm-0','fat']
  ];
  for (const [stage,t,a,b] of cases) {
    update(stage,t);
    root.updateMatrixWorld(true);
    const left=at(root,a), right=at(root,b);
    assert.ok(left.parent.visible && right.parent.visible);
    assert.ok(!crosses(left,right),stage+' '+t+' '+a+' '+b);
  }
});

test('撤钩后依次关闭深筋膜、脂肪和皮缘，每针和线结逐步成形',()=>{
  const {root,update}=surgicalWindow({ports});
  const stitches=()=>root.children.filter(m=>m.visible && m.userData.role==='suture');
  update('closeDeep',.31);
  assert.ok(!at(root,'hook-left').visible && !at(root,'hook-right').visible);
  for (let i=0;i<3;i++) assert.ok(section(root,'muscle',i).gap<.001);
  update('closeDeep',.77);
  assert.equal(stitches().length,3);
  for (let i=0;i<3;i++) assert.ok(section(root,'fat',i).gap>1);
  update('closeSkin',0);
  for (let i=0;i<3;i++) {
    assert.ok(section(root,'fat',i).gap<.001);
    assert.ok(section(root,'fascia',i).gap<.001);
    assert.ok(section(root,'skin',i).gap>1);
  }
  for (let i=0;i<6;i++) {
    update('closeSkin',local(i,.24,6));
    assert.equal(stitches().length,i+4);
    const thread=stitches().filter(m=>m.userData.contact==='skin').at(-1);
    const a=thread.geometry.attributes.position;
    const tip=vec(a,a.count-1);
    update('closeSkin',local(i,.82,6));
    assert.ok(tip.distanceTo(vec(a,a.count-1))>.25);
    assert.ok(new Box3().setFromObject(thread,true).getSize(new Vector3()).y>.42);
  }
  update('closeSkin',1);
  assert.equal(stitches().length,9);
  for (let i=0;i<3;i++) assert.ok(section(root,'skin',i).gap<.001);
});

test('针离开后深层线尾贴回线结，脂肪两唇经过每个线结时不交叉',()=>{
  const {root,update}=surgicalWindow({ports});
  const fat=at(root,'fat');
  const stitches=ports.map((_,i)=>at(root,'stitch-'+i+'-fascia'));
  for (const [i,s] of stitches.entries()) {
    const point=cursor=>{
      update('closeDeep',.20+.65*local(i,cursor));
      const a=s.geometry.attributes.position;
      return vec(a,a.count-1);
    };
    const raised=point(.92);
    const anchor=vec(s.geometry.attributes.position,0);
    const middle=point(1.01),settled=point(1.1);
    assert.ok(raised.z>middle.z && middle.z>settled.z);
    assert.ok(raised.z-settled.z>.1);
    assert.deepEqual(vec(s.geometry.attributes.position,0),anchor);
  }
  // Include both reported 24 Hz poses of shot 20 and adjacent samples
  // from the beginning through the end of fat closure.
  for (const f of [.79,.84,.89,2.875/3.15,(2+22/24)/3.15,.94,.96,.98,1]) {
    update('closeDeep',f);
    root.updateMatrixWorld(true);
    for (const s of stitches) assert.ok(s.visible && !crosses(fat,s),s.name+' '+f);
  }
  for (const [i,s] of stitches.entries()) {
    const low=Math.min(...section(root,'fat',i).points.map(p=>p.z));
    const high=new Box3().setFromObject(s,true).max.z;
    assert.ok(low-high>0 && low-high<.06,s.name+' '+(low-high));
  }
});

test('皮肤拼接边界共用切向方向，只有缝合后保留针间色线',()=>{
  const {root,update}=surgicalWindow({ports});
  const {position:p,normal,relief}=at(root,'skin').geometry.attributes;
  const line=[];
  for (let i=0;i<p.count;i++) {
    if (Math.abs(p.getY(i)+7.7)<.001 && Math.abs(p.getX(i)-.1)<.001 && p.getZ(i)>-.15) line.push(i);
  }
  assert.equal(line.length,2);
  for (const i of line) assert.equal(relief.getZ(i),0);
  update('hold',.5);
  let samples=0;
  for (let i=0;i<p.count;i++) {
    if (Math.abs(p.getY(i)+2.75)>.001 || p.getZ(i)<-.1) continue;
    const expected=new Vector3(.0022*p.getX(i),.00148*p.getY(i),1).normalize();
    assert.ok(vec(normal,i).distanceTo(expected)<.00001);
    samples++;
  }
  assert.ok(samples>30);
  update('closeSkin',1);
  for (const i of line) assert.ok(relief.getZ(i)>.9);
  update('skin',0);
  for (const i of line) assert.equal(relief.getZ(i),0);
});

test('逐段倒拖和跨镜边界复现可见网格、器械矩阵与引线锚点',()=>{
  const {root,update}=surgicalWindow({ports});
  function frame(stage,f) {
    const info=update(stage,f);
    assert.equal(info.focus.length,3);
    assert.ok(info.focus.every(Number.isFinite));
    assert.ok(info.labels.length<=5 && info.labels.every(([,p])=>p.length===3 && p.every(Number.isFinite)));
    const pose=[];
    root.updateMatrixWorld(true);
    root.traverseVisible(m=>{
      if (!m.isMesh) return;
      const a=m.geometry.attributes.position;
      assert.ok(a.array.every(Number.isFinite) && m.geometry.attributes.normal.array.every(Number.isFinite));
      pose.push([m.name,...m.matrixWorld.elements,...[0,1,7,.25*a.count|0,a.count-1].map(i=>vec(a,i).toArray())]);
    });
    return {info,pose};
  }
  for (const [k,stage] of phases.entries()) {
    const now=frame(stage,.487);
    update('closeSkin',1);
    update('skin',0);
    assert.deepEqual(frame(stage,.487),now,stage);
    if (k>0) {
      assert.deepEqual(frame(phases[k-1],1),frame(stage,0));
      const last=update(phases[k-1],.99999).focus;
      const next=update(stage,.00001).focus;
      assert.ok(new Vector3(...last).distanceTo(new Vector3(...next))<.01);
    }
  }
});
