import * as T from 'three';

// All dimensions are in the storyboard's coordinate frame. The instruments
// illustrate their functions. They are not manufacturer specifications.
const tau = 2 * Math.PI;
function grid(rows, columns, point) {
  const positions = [];
  const indices = [];
  for (let i = 0; i < rows; i++) {
    const start = i * columns;
    for (let j = 0; j < columns; j++) {
      positions.push(...point(i, tau * j / columns));
      if (!i) continue;
      const a = start + j;
      const b = start + (j+1)%columns;
      indices.push(a-columns, a, b, a-columns, b, b-columns);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

// Merge repeated grip grooves / cutting lips into a single draw per finish.
function array(count, make) {
  const vertices = [];
  const indices = [];
  for (let i = 0; i < count; ++i) {
    const g = make(i);
    const offset = vertices.length / 3;
    for (const j of g.index.array) indices.push(offset+j);
    vertices.push(...g.attributes.position.array);
  }
  const result = new T.BufferGeometry();
  result.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  result.setIndex(indices);
  result.computeVertexNormals();
  return result;
}

function plate(points, thickness, bevel, slots = []) {
  const path = new T.Shape(points.map(p => new T.Vector2(...p)));
  for (const x of slots) {
    const slot = new T.Path();
    slot.absellipse(x, 21, .89, x === 0 ? 12 : 8, 0, tau, true, .013*x);
    path.holes.push(slot);
  }
  return new T.ExtrudeGeometry(path, {
    depth: thickness - 2*bevel, bevelSize: bevel, bevelThickness: bevel,
    bevelSegments: 2, curveSegments: 4
  }).translate(0, 0, bevel - thickness/2);
}

const rounded = x => Math.sign(x)*Math.pow(Math.abs(x), .46);
export function ribbon(path, side, width, depth) {
  const curve = new T.CatmullRomCurve3(path.map(p => new T.Vector3(...p)));
  const samples = curve.getPoints(40);
  const cross = new T.Vector3(...side);
  return grid(samples.length, 16, (i, angle) => {
    const t = i / (samples.length-1);
    const tangent = curve.getTangent(t);
    const n = tangent.cross(cross).normalize();
    const w = cross.clone().projectOnPlane(n);
    const taper = Math.min(1, Math.sqrt(t*7), Math.sqrt((1-t)*25));
    return samples[i].clone().addScaledVector(w, width*taper*rounded(Math.cos(angle)))
      .addScaledVector(n, depth*taper*rounded(Math.sin(angle))).toArray();
  });
}

export function instrument(spec) {
  const {shape, radius, sign, profile} = spec;
  if (shape === 'serrated') {
    // The local XZ plane is the measured plane of section. Only the
    // toothed fan oscillates about its attachment to the gearbox.
    const outline = [[-4,48],[-6,44],[-6,37],[-17,10],[-19,4]];
    for (let i = 0; i < 26; i++) {
      const x = (i-13)*1.45;
      const z = x*x*.008;
      outline.push([x, z+1.5], [x+.63,z]);
    }
    outline.push([19,4],[17,10],[6,37],[6,44],[4,48]);
    return plate(outline,.52,.085,[-4.9,0,4.9]).rotateX(Math.PI/2);
  }
  if (shape === 'lancet') {
    return plate([[0,0],[2.2,6],[2.25,11],[.94,15],[1.1,22],[-1.1,22],[-1.1,4]],.46,.1).rotateY(Math.PI/2);
  }
  if (shape === 'knurl') {
    return array(spec.count, i => new T.TorusGeometry(radius,.26,6,32)
      .rotateX(Math.PI/2).translate(0,spec.start+i*spec.step,0));
  }
  if (shape === 'retractor') {
    const points = [[0,0],[3.6,.8],[4.9,5],[5.6,15],[9,21],[25,29],[36,31],[52,32]];
    return ribbon(points.map(([x,z]) => [sign*x,0,z]), [0,1,0], 6.5, .98);
  }
  if (shape === 'loop') {
    const path = new T.Shape();
    path.absellipse(64,0,24,8,0,tau,false,0);
    const hole = new T.Path();
    hole.absellipse(66,0,14.6,4.3,0,tau,true,0);
    path.holes.push(hole);
    return new T.ExtrudeGeometry(path, {depth:2.6, bevelSize:.7, bevelThickness:.55, bevelSegments:3})
      .translate(0,0,-1.3).rotateY(sign > 0 ? 0 : Math.PI).translate(0,0,32);
  }
  if (shape === 'spatula') return ribbon(spec.path, [0,1,0], 4, 1.35);
  if (shape === 'wedge') {
    return grid(profile.length, 32, (i, a) => {
      const [r,y] = profile[i];
      const u = Math.min(1,Math.max(0,(y+78)/65));
      const f = x => Math.sign(x)*Math.pow(Math.abs(x), 1-.32*u);
      return [r*f(Math.cos(a)), y, r*(1-.29*u)*f(Math.sin(a))];
    });
  }
  if (shape === 'spider') {
    // Keep the contact ring continuous. Four radial webs leave the
    // polyethylene liner visible behind the pusher.
    return array(4, i => {
      const arc = .48;
      const web = profile.map(([r,y]) => new T.Vector2(r,y));
      return new T.LatheGeometry(web, 9, i*tau/4, arc);
    });
  }
  if (shape === 'rasp') {
    // Rolled elliptical lips on staggered parallels around the dome.
    return array(38, i => {
      const ring = i < 16 ? 0 : i < 29 ? 1 : 2;
      const angle = [.21,.54,.88][ring];
      return new T.TorusGeometry(1.61,.41,6,14).scale(1,.66,1)
        .translate(0,0,radius).rotateX(angle).rotateY(i*tau/[16,13,9][ring]+ring*.43);
    });
  }
  throw new Error('Unknown storyboard shape ' + shape);
}
