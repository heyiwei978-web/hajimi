import * as T from 'three';

// All dimensions belong to the registered teaching mesh in scene units.
// The two transverse basis vectors form the footprint, local +Z is inward.
const tau=2*Math.PI;
const point=p=>new T.Vector3(...p);
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const clamp=t=>Math.max(0,Math.min(1,t));
const ease=t=>clamp(t)**2*(3-2*clamp(t));
const circle=(p,r,a)=>[p[0]+r*Math.cos(a),p[1]+r*Math.sin(a)];
export const lead=2.32;
// A lag screw bears against a smooth cup. Only its distal shank is threaded.
export const cupRadius=z=>2.865-.415*clamp((z-.39)/1.93)**1.72;
export const thread=(z,a)=>{
  const phase=z/lead-a/tau;
  const u=phase-Math.floor(phase);
  return clamp(Math.min((u-.09)/.40,(.94-u)/.28));
};
const count=48;
const lip=3.18;

export function plateFrame(spec) {
  const scale=spec.unitScale??1;
  if(!Number.isFinite(scale) || scale<=0) throw new Error('Invalid plate scale');
  const z=point(spec.axis).normalize();
  const x=point(spec.across).projectOnPlane(z).normalize();
  const y=z.clone().cross(x);
  if(x.lengthSq()<.99 || z.lengthSq()<.99) throw new Error('Invalid plate frame');
  const q=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,z));
  const holes=spec.holes.map(({face,end,threadStart,axis})=>{
    const p=point(face);
    const foot=[p.dot(x)/scale,p.dot(y)/scale],start=p.dot(z)/scale;
    // The tip plane is specified in the shared plate frame. Each angled
    // bore has a rigid orthonormal frame and its own true axial length.
    const inward=axis?point(axis).normalize():z;
    const direction=axis?new T.Vector3(inward.dot(x),inward.dot(y),inward.dot(z)):null;
    if(direction && !(direction.z>0)) throw new Error('Plate axis must point inward');
    const tilt=direction?new T.Quaternion().setFromUnitVectors(new T.Vector3(0,0,1),direction):null;
    const length=(end/scale-start)/(direction?.z??1);
    const lag=threadStart!==undefined;
    const smooth=lag?(threadStart/scale-start)/(direction?.z??1):0;
    if(lag && !(smooth>3 && smooth<length-2.5)) throw new Error('Invalid lag thread segment');
    return {foot,start,length,lag,smooth,inward,direction,tilt,lip:tilt?3.96:lip,
      at:t=>p.clone().addScaledVector(inward,t*scale)};
  });
  const eyelets=(spec.eyelets||[]).map(({face,back,radius})=>{
    const p=point(face);
    return {foot:[p.dot(x)/scale,p.dot(y)/scale],start:p.dot(z)/scale,
      back:back/scale,bore:radius/scale,lip:(radius+.7)/scale};
  }).sort((a,b)=>a.foot[1]-b.foot[1]);
  if(eyelets.length) {
    const [a,b]=eyelets;
    if(eyelets.length!==2 || a.foot[0]!==b.foot[0] || a.start!==b.start || a.lip!==b.lip ||
      eyelets.some(e=>!(e.bore>0 && e.back-e.start>.98))) throw new Error('Invalid paired suture ports');
  }
  return {x,y,z,q,holes,eyelets,scale};
}

// The same projected construction accepts another closed outline, winding
// and axis frame. Every hole remains a real cutout in both skins.
const profiles={
  'lateral-t':[
    [-40.4,346.7],[-36,345.8],[-26,345.8],[-16,346],[-12,347.25],
    [-10.34,350.8],[-10.81,357.1],[-11.82,366.1],[-12.57,385],[-13.68,403],
    [-14.32,417.25],[-15.8,421.41],[-19.85,423.96],[-23.89,422.16],
    [-25.69,417.55],[-25.1,405.7],[-23.68,385],[-23.53,372.43],
    [-25.78,364.34],[-30.72,360.1],[-40.07,357.85],[-41.97,354.27],[-42.03,350.11]
  ],
  'fibula-lateral':[
    [-70.21,475.7],[-69.12,473.9],[-67.55,473.5],[-65.44,474.1],[-64.38,476.9],
    [-63.72,484.24],[-63.35,487],[-63.7,493.75],[-63.13,499.98],[-62.93,509.5],
    [-63.33,516.9],[-65.48,519.5],[-67.98,520.25],[-70.13,519.44],[-71.46,516.78],
    [-72.07,510.13],[-71.64,505.31],[-71.18,500.65],[-70.04,493.61],[-69.94,487.13],[-70.41,481.1]
  ],
  // FMA23464, projected on X and (0, -.96, .28). The flared distal
  // rim follows the oblique joint line and narrows into the radial shaft.
  'radius-volar':[
    [-273.4,-750.2],[-271.1,-748.6],[-266.4,-749.1],[-261,-750.15],[-256.28,-750.85],
    [-253.65,-752.23],[-253.09,-755.36],[-254.02,-758.38],[-256.02,-762.23],[-256.91,-769.77],
    [-256.33,-781.83],[-254.84,-796],[-253.36,-809.32],[-254.09,-812.74],[-256.5,-814.07],
    [-259.32,-813.46],[-260.69,-810.52],[-262.39,-796.25],[-263.85,-781.67],[-265.49,-768.25],
    [-268.45,-761],[-272.52,-756.37],[-273.77,-753.35]
  ],
  // FMA23130, lateral view in (Z,-Y), with a posterior suture flange.
  'humerus-lateral':[
    [65.17,-1324.12],[68.37,-1325.6],[74.7,-1326.93],[80.09,-1326.09],
    [85.1,-1323.68],[87.33,-1320.54],[87.79,-1316.96],[87.31,-1312.36],
    [87.28,-1305.52],[86.26,-1299.1],[84.09,-1290.89],[83.46,-1276.85],
    [82.02,-1258.04],[79.61,-1241.16],[78.32,-1237.62],[75.2,-1236.04],
    [71.94,-1237.09],[70.18,-1240.6],[72.17,-1258],[73.62,-1274.75],
    [72.41,-1288.23],[69.27,-1298.2],[66.09,-1305.66],[64.27,-1310.26],
    [63.98,-1315.57],[64.16,-1321.3]
  ],
  // FMA13322, superior view in (X,Z). The narrow S-shaped bridge
  // carries no apertures over the reduced midshaft fragment.
  'clavicle-superior':[
    [-124,71.94],[-117.71,71.4],[-111.56,73.64],[-105.63,76.8],[-99.8,82.17],
    [-94.98,88.06],[-90.03,96.7],[-84.89,105.7],[-79.79,113.98],[-74.83,120.22],
    [-70.56,124.86],[-64.11,129.75],[-57.92,134.56],[-50.08,137.8],[-42.69,139.58],
    [-39.75,138.93],[-38.12,136.39],[-38.77,133.45],[-41.31,131.82],[-47.92,131.1],
    [-54.08,127.84],[-59.89,124.25],[-65.44,119.14],[-69.57,115.48],[-74.21,110.02],
    [-79.11,102.3],[-83.97,93.3],[-89.02,84.22],[-94.2,76.83],[-101.57,71.2],
    [-108.44,66.56],[-116.69,64.6],[-124,64.06],[-126.79,65.21],[-127.94,68],[-126.79,70.79]
  ]
};
function footprint(spec) {
  const shape=spec.outline || profiles[spec.layout];
  const scale=spec.unitScale??1;
  const curve=new T.CatmullRomCurve3(shape.map(([u,v])=>new T.Vector3(u/scale,v/scale,0)),true);
  curve.arcLengthDivisions=1600;
  const outline=curve.getSpacedPoints(Math.ceil(curve.getLength()/.83)).slice(0,-1).map(p=>[p.x,p.y]);
  if(T.ShapeUtils.isClockWise(outline.map(([u,v])=>new T.Vector2(u,v)))) outline.reverse();
  return outline;
}
function contains(poly,[x,y]) {
  let hit=false;
  for(let i=0,j=poly.length-1;i<poly.length;j=i++) {
    const [ax,ay]=poly[i],[bx,by]=poly[j];
    if((ay>y)!==(by>y) && x<(bx-ax)*(y-ay)/(by-ay)+ax) hit=!hit;
  }
  return hit;
}

// Bound the triangles by the small projected region occupied by the plate.
// A cell contains every intersecting triangle, not just its sampled vertices.
function projection(source,frame,outline) {
  const {index,attributes:{position}}=source;
  const lo=[0,1].map(k=>Math.min(...outline.map(p=>p[k]))-2);
  const hi=[0,1].map(k=>Math.max(...outline.map(p=>p[k]))+2);
  const cells=new Map();
  const cell=(x,y)=>x*100000+y;
  const bin=x=>Math.floor(x/3);
  const points=Array.from({length:position.count},(_,i)=>{
    const p=new T.Vector3().fromBufferAttribute(position,i);
    return [p.dot(frame.x)/frame.scale,p.dot(frame.y)/frame.scale,p.dot(frame.z)/frame.scale];
  });
  for(let i=0;i<(index?.count || position.count);i+=3) {
    const [a,b,c]=[0,1,2].map(k=>points[index?index.getX(i+k):i+k]);
    const x0=Math.min(a[0],b[0],c[0]),x1=Math.max(a[0],b[0],c[0]);
    const y0=Math.min(a[1],b[1],c[1]),y1=Math.max(a[1],b[1],c[1]);
    if(x0>hi[0] || x1<lo[0] || y0>hi[1] || y1<lo[1]) continue;
    const d=cross(a,b,c);
    if(Math.abs(d)<1e-10) continue;
    const tri=d<0?[a,c,b]:[a,b,c];
    const face={tri,d:Math.abs(d),x0,x1,y0,y1};
    for(let x=bin(x0);x<=bin(x1);x++) for(let y=bin(y0);y<=bin(y1);y++) {
      const key=cell(x,y);
      if(!cells.has(key)) cells.set(key,[]);
      cells.get(key).push(face);
    }
  }
  function zAt(face,p,inside=false) {
    const {tri:[a,b,c],d}=face;
    const u=cross(b,c,p)/d,v=cross(c,a,p)/d;
    if(inside && (u< -1e-7 || v< -1e-7 || u+v>1+1e-7)) return Infinity;
    return a[2]*u+b[2]*v+c[2]*(1-u-v);
  }
  function height(p) {
    const items=cells.get(cell(bin(p[0]),bin(p[1])))||[];
    let z=Infinity;
    for(const face of items) z=Math.min(z,zAt(face,p,true));
    if(!Number.isFinite(z)) throw new Error('Outside registered plate surface '+p);
    return z;
  }
  function opposite(p) {
    // Along a superior plate axis the first distinct hit after entry is
    // the inferior wall. A shared triangle edge may report the same hit twice.
    const items=cells.get(cell(bin(p[0]),bin(p[1])))||[];
    const entry=height(p);
    let exit=Infinity;
    for(const face of items) {
      const z=zAt(face,p,true);
      if(z>entry+1e-6) exit=Math.min(exit,z);
    }
    if(!Number.isFinite(exit)) throw new Error('Missing opposing plate surface');
    return exit;
  }
  function overlap(vertices) {
    // On the intersection of two projected triangles, the height difference
    // is affine. Its maximum occurs at a clipped polygon vertex.
    const x0=Math.min(...vertices.map(p=>p[0])),x1=Math.max(...vertices.map(p=>p[0]));
    const y0=Math.min(...vertices.map(p=>p[1])),y1=Math.max(...vertices.map(p=>p[1]));
    let error=-Infinity;
    for(let x=bin(x0);x<=bin(x1);x++) for(let y=bin(y0);y<=bin(y1);y++) {
      for(const face of cells.get(cell(x,y))||[]) {
        if(x0>face.x1 || x1<face.x0 || y0>face.y1 || y1<face.y0) continue;
        let poly=vertices;
        for(let j=0;j<3 && poly.length;j++) {
          const a=face.tri[j], b=face.tri[(j+1)%3];
          const out=[];
          for(let k=0;k<poly.length;k++) {
            const p=poly[k],q=poly[(k+1)%poly.length];
            const u=cross(a,b,p),v=cross(a,b,q);
            if(u>=0) out.push(p);
            if((u>=0)!==(v>=0)) {
              const f=u/(u-v);
              out.push(p.map((s,n)=>s+f*(q[n]-s)));
            }
          }
          poly=out;
        }
        for(const p of poly) error=Math.max(error,p[2]-zAt(face,p));
      }
    }
    return error;
  }
  return {height,opposite,overlap,lo,hi};
}

// Incremental Delaunay triangulation. A fine boundary ring and a protected
// band around each contour make its edges explicit. Verify all contours
// before stitching, so changing a layout cannot silently cap a locking hole.
function triangulate(points,outline,rings) {
  const n=points.length;
  const box=points.reduce((b,p)=>[Math.min(b[0],p[0]),Math.min(b[1],p[1]),
    Math.max(b[2],p[0]),Math.max(b[3],p[1])],[Infinity,Infinity,-Infinity,-Infinity]);
  const size=Math.max(box[2]-box[0],box[3]-box[1])*20;
  const x=(box[0]+box[2])*.5,y=(box[1]+box[3])*.5;
  const pts=points.concat([[x-size,y-size],[x+size,y-size],[x,y+size]]);
  function triangle(i,j,k) {
    const a=pts[i],b=pts[j],c=pts[k];
    const d=cross(a,b,c)*2;
    if(Math.abs(d)<1e-11) return;
    const ax=b[0]-a[0],ay=b[1]-a[1],bx=c[0]-a[0],by=c[1]-a[1];
    const q=ax*ax+ay*ay,r=bx*bx+by*by;
    const u=(q*by-r*ay)/d,v=(r*ax-q*bx)/d;
    return {ids:d>0?[i,j,k]:[j,i,k],cx:a[0]+u,cy:a[1]+v,r2:u*u+v*v};
  }
  const base=pts.length;
  const edge=(a,b)=>Math.min(a,b)*base+Math.max(a,b);
  let active=[triangle(n,n+1,n+2)];
  const complete=[];
  const order=points.map((_,i)=>i).sort((a,b)=>pts[a][0]-pts[b][0]);
  for(const k of order) {
    const [x,y]=pts[k],remaining=[],border=new Map();
    for(const t of active) {
      const dx=x-t.cx,dy=y-t.cy;
      if(dx>0 && dx*dx>t.r2+1e-9) {complete.push(t.ids); continue;}
      if(dx*dx+dy*dy>t.r2+1e-9) {remaining.push(t);continue;}
      for(let j=0;j<3;j++) {
        const a=t.ids[j],b=t.ids[(j+1)%3],key=edge(a,b);
        if(!border.delete(key)) border.set(key,[a,b]);
      }
    }
    for(const [a,b] of border.values()) {
      const t=triangle(a,b,k);
      if(t) remaining.push(t);
    }
    active=remaining;
  }
  complete.push(...active.map(t=>t.ids));
  const boundary=new Map(),voids=rings.map(r=>r.map(i=>pts[i]));
  const faces=[];
  for(const ids of complete) {
    if(ids.some(i=>i>=n)) continue;
    const middle=[0,1].map(v=>ids.reduce((s,i)=>s+pts[i][v]/3,0));
    if(!contains(outline,middle) || voids.some(r=>contains(r,middle))) continue;
    faces.push(ids);
    ids.forEach((i,j)=>{
      const key=edge(i,ids[(j+1)%3]);
      boundary.set(key,(boundary.get(key)||0)+1);
    });
  }
  for(const loop of [outline.map((_,i)=>i),...rings]) {
    loop.forEach((i,j)=>{
      const key=edge(i,loop[(j+1)%loop.length]);
      if(boundary.get(key)!==1) throw new Error('Missing plate contour '+key);
      boundary.delete(key);
    });
  }
  if([...boundary.values()].some(v=>v!==2)) throw new Error('Unsealed plate footprint');
  return faces;
}

export function plateGeometry(spec,source,frame=plateFrame(spec)) {
  const outline=footprint(spec);
  const {height,opposite,overlap,lo,hi}=projection(source,frame,outline);
  const {holes,eyelets}=frame;
  const ports=holes.concat(eyelets);
  const uv=outline.slice();
  const rings=ports.map(({foot,lip})=>Array.from({length:count},(_,i)=>{
    uv.push(circle(foot,lip,i*tau/count));
    return uv.length-1;
  }));
  for(let row=0;lo[1]+row*.76<hi[1];row++) {
    for(let u=lo[0]+(row%2)*.44;u<hi[0];u+=.88) {
      const p=[u,lo[1]+row*.76];
      if(!contains(outline,p)) continue;
      if(ports.some(({foot:h,lip})=>Math.hypot(p[0]-h[0],p[1]-h[1])<lip+.54)) continue;
      if(outline.some(q=>(p[0]-q[0])**2+(p[1]-q[1])**2<.72**2)) continue;
      uv.push(p);
    }
  }
  const triangles=triangulate(uv,outline,rings);
  const vertices=[],faces=[];
  const put=(p,z)=>{vertices.push(p[0],p[1],z);return vertices.length/3-1;};
  const bridge=(a,b,reverse=false)=>{
    for(let i=0;i<a.length;i++) {
      const j=(i+1)%a.length;
      if(reverse) faces.push(a[i],b[i],a[j],a[j],b[i],b[j]);
      else faces.push(a[i],a[j],b[i],a[j],b[j],b[i]);
    }
  };
  const heights=uv.map(height);
  const relief=new Float64Array(uv.length);
  for(const tri of triangles) {
    const gap=overlap(tri.map(i=>[...uv[i],heights[i]]));
    for(const i of tri) relief[i]=Math.max(relief[i],gap);
  }
  const clearance={'fibula-lateral':.146,'radius-volar':.146,'humerus-lateral':.19,
    'clavicle-superior':.18}[spec.layout]??.063;
  const bottom=heights.map((z,i)=>{
    let back=z-relief[i]-clearance;
    // Each eyelet has a shallow transverse tunnel exiting the posterior
    // edge. Its back wall never advances into bone on the curved flange.
    for(const e of eyelets) {
      const distance=Math.max(uv[i][0]-e.foot[0],Math.abs(uv[i][1]-e.foot[1]));
      back-=Math.max(0,back-e.back)*(1-ease((distance-e.lip)/1.41));
    }
    return back;
  });
  const exterior=bottom.map((z,i)=>{
    let face=z-(spec.thickness || 2.93);
    for(const h of holes) {
      const dx=uv[i][0]-h.foot[0],dy=uv[i][1]-h.foot[1],d=Math.hypot(dx,dy);
      if(d<h.lip+2.42) {
        const n=h.direction;
        const plane=n?h.start-(dx*n.x+dy*n.y)/n.z:h.start;
        face=plane+(face-plane)*ease((d-h.lip)/2.42);
      }
    }
    if(eyelets.length) {
      const [a,b]=eyelets;
      const d=Math.hypot(uv[i][0]-a.foot[0],Math.max(a.foot[1]-uv[i][1],uv[i][1]-b.foot[1],0));
      face=a.start+(face-a.start)*ease((d-a.lip)/1.27);
    }
    return face;
  });
  const outer=uv.map((p,i)=>put(p,exterior[i]));
  const inner=uv.map((p,i)=>put(p,bottom[i]));
  for(const [i,j,k] of triangles) {
    faces.push(outer[k],outer[j],outer[i],inner[i],inner[j],inner[k]);
  }
  const rim=outline.map((p,i)=>{
    const a=outline[(i+outline.length-1)%outline.length],b=outline[(i+1)%outline.length];
    const x=b[1]-a[1],y=a[0]-b[0],norm=Math.hypot(x,y);
    return [x/norm,y/norm];
  });
  let last=outer.slice(0,outline.length);
  for (const [dr,dz,back] of [[.22,.11,0],[.36,.37,0],[.36,-.78,1],[.22,-.42,1]]) {
    const row=outline.map(([u,v],i)=>{
      const p=[u+rim[i][0]*dr,v+rim[i][1]*dr];
      const z=(back?bottom[i]:exterior[i])+dz;
      return put(p,Math.min(z,height(p)-.18));
    });
    bridge(last,row);
    last=row;
  }
  bridge(last,inner.slice(0,outline.length));
  const details=[];
  rings.forEach((loop,k)=>{
    const {foot,start,lag,direction,tilt,bore,back}=ports[k];
    let prior=loop.map(i=>outer[i]);
    function ring(z,r) {
      const row=loop.map((_,i)=>{
        const a=tau*i/count;
        const radius=typeof r==='function'?r(a):r;
        if(tilt) {
          const p=new T.Vector3(radius*Math.cos(a),radius*Math.sin(a),z).applyQuaternion(tilt);
          return put([foot[0]+p.x,foot[1]+p.y],start+p.z);
        }
        const p=circle(foot,radius,a);
        return put(p,typeof z==='function'?z(p,i):z+start);
      });
      bridge(prior,row,true);
      prior=row;
    }
    if(bore) {
      ring(.09,bore+.43);
      ring(.28,bore+.09);
      ring(.49,bore);
      ring(back-start-.49,bore);
      ring(back-start-.28,bore+.09);
      ring(back-start-.09,bore+.43);
      bridge(prior,loop.map(i=>inner[i]),true);
      return;
    }
    const levels=loop.map(i=>{
      const dz=bottom[i]-start;
      if(!direction) return dz;
      return dz*direction.z+(uv[i][0]-foot[0])*direction.x+(uv[i][1]-foot[1])*direction.y;
    });
    if(Math.min(...levels)<2.725) throw new Error('Shallow locking seat '+k);
    if(tilt) ring(0,lip);
    ring(.12,3.015);
    ring(.34,2.885);
    // The female pitch and the leading edge of the screw use the same
    // phase convention. The complete helical thread is cut into the bore.
    const divisions=lag?8:22;
    for(let i=0;i<=divisions;i++) {
      const z=.39+1.84*i/divisions;
      ring(z,lag?cupRadius(z):a=>2.515+.37*thread(z,a));
    }
    ring(2.32,lag?cupRadius(2.32):2.49);
    ring(2.52,2.235);
    ring(tilt?2.585:(p,i)=>Math.max(start+2.585,Math.min(height(p)-.44,bottom[loop[i]]-.33)),2.205);
    ring(tilt?2.645:(p,i)=>Math.max(start+2.645,Math.min(height(p)-.215,bottom[loop[i]]-.155)),2.49);
    bridge(prior,loop.map(i=>inner[i]),true);
    let entry=height(foot);
    if(direction) {
      let lo=0,hi=holes[k].length;
      for(let j=0;j<32;j++) {
        const d=(lo+hi)*.5;
        const hit=height([foot[0]+direction.x*d,foot[1]+direction.y*d]);
        if(start+direction.z*d<hit) lo=d;
        else hi=d;
      }
      entry=start+hi;
    }
    const detail={entry,seat:start,innerMin:Math.min(...levels),innerMax:Math.max(...levels)};
    if(spec.layout==='clavicle-superior') detail.opposite=opposite(foot);
    details.push(detail);
  });
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  geometry.userData={innerOffset:outer.length,footprintSize:uv.length,
    minGap:clearance*frame.scale,maxVertexGap:(clearance+Math.max(...relief))*frame.scale,details};
  if(eyelets.length) {
    // Keep the two deliberate suture tunnels separate from the seating
    // relief when reporting fit, but include them in the full maximum.
    geometry.userData.maxSeatGap=geometry.userData.maxVertexGap;
    geometry.userData.maxVertexGap=Math.max(...bottom.map((z,i)=>heights[i]-z))*frame.scale;
  }
  return geometry;
}

// CPU audit of the entire closed part, including the turned lips, return
// wall and bevels. It deliberately reprojects the final float32 geometry.
export function plateClearance(spec,source,geometry) {
  const {overlap}=projection(source,plateFrame(spec),footprint(spec));
  const {index,attributes:{position}}=geometry;
  const p=Array.from({length:position.count},(_,k)=>[position.getX(k),position.getY(k),position.getZ(k)]);
  let min=Infinity,face=-1,intrusions=0;
  for(let i=0;i<index.count;i+=3) {
    const gap=-overlap([p[index.getX(i)],p[index.getX(i+1)],p[index.getX(i+2)]]);
    if(gap<0) intrusions++;
    if(gap<min) {min=gap; face=i/3;}
  }
  return {min:min*(spec.unitScale??1),face,intrusions};
}
