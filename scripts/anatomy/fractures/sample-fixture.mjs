// Deliberately intersecting synthetic triangles, never used by the atlas.
export function fixture(T) {
  const scene = new T.Scene();
  const material = new T.MeshBasicMaterial();
  const flat = [-1,-1,0, 1,-1,0, 0,1,0];
  const tip = [0,-.5,-1, 0,-.5,1, 0,.5,0];
  function surface(data, indexed = false) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(data, 3));
    if (indexed) g.setIndex(Array.from({length: data.length / 3}, (_, i) => i));
    return g;
  }
  function member(parent, name, role, g) {
    const mesh = new T.Mesh(g, material);
    mesh.name = name;
    if (role) mesh.userData.role = role;
    parent.add(mesh);
    return mesh;
  }
  const piece = new T.Group();
  piece.userData.partOf = 'piece';
  scene.add(piece);
  member(piece, 'shell', 'fragment', surface(flat));
  const core = member(piece, 'core', 'fragment', surface(flat));
  const tool = new T.Group();
  tool.userData.partOf = 'drill';
  tool.userData.axisIndex = 0;
  scene.add(tool);
  member(tool, 'tip', 'instrument', surface(tip, true));
  member(tool, 'tip', 'instrument', surface(tip, true));
  const layer = member(scene, 'sheet', 'skin', surface([...flat, ...flat.map(x => x + 5)], true));
  layer.position.y = 15;
  const other = member(scene, 'sheet', 'muscle', surface(flat));
  other.position.y = 12;
  const screws = new T.InstancedMesh(surface(tip), material, 2);
  screws.name = 'screw';
  screws.userData.role = 'implant';
  screws.setMatrixAt(0, new T.Matrix4().makeTranslation(-7, 0, 0));
  screws.setMatrixAt(1, new T.Matrix4().makeTranslation(7, 0, 0));
  scene.add(screws);
  member(scene, 'annotation', null, surface(flat));
  scene.add(new T.LineSegments(surface(tip), new T.LineBasicMaterial()));
  const board = {shots: [{seconds: 1}, {seconds: 1}]};
  const rig = {scene, pose(shot, fraction) {
    const t = board.shots.indexOf(shot) + fraction;
    tool.position.x = 3 * Math.max(0, t - .5);
    core.visible = t < .5;
    const p = layer.geometry.getAttribute('position');
    p.setZ(0, Math.min(.2, t));
    p.needsUpdate = true;
    layer.geometry.setDrawRange(0, t < 1 ? 6 : 3);
    other.visible = t >= .25;
  }};
  return {board, rig, rules: [
    {a: 'piece', b: 'drill', start: 0, end: 1, required: true, maxPairs: 4,
      kind: 'expected', reason: 'Known crossed mesh pair in the synthetic fixture'}
  ]};
}
