import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {loadSources} from '../scripts/anatomy/fractures/sources.mjs';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';
import {shotFrame} from '../js/anatomy-fracture-stage.mjs';

const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));

// Probe the real focal point, including the exact frame on each side of
// an exchange. A test using an empty info object would miss these jumps.
function checkCase(id,probes) {
  const board=JSON.parse(readFileSync(new URL('../content/anatomy/fractures/'+id+'.json',import.meta.url)));
  const {shots}=board,rig=fractureRig(board,sources);
  for(const [n,stage,maxStep,maxDelta,times] of probes) {
    const shot=shots[n-1],steps=Math.ceil(shot.seconds*120);
    const frame=t=>shotFrame(shots,n-1,t,rig.pose(shot,t,true));
    assert.equal(shot.stage,stage);
    const prior=shots[n-2],local=Boolean(shot.window)!==Boolean(prior.window);
    assert.deepEqual(frame(0),local ? shot.camera : prior.to);
    if (local) {
      const outgoing=shotFrame(shots,n-2,1,rig.pose(prior,1,true));
      assert.deepEqual(outgoing.map(x=>+x.toFixed(5)),prior.to);
    }
    let previous=frame(0),v0;
    const samples=[];
    for(let i=1;i<=steps;i++) {
      const f=frame(i/steps);
      const v=f.slice(0,3).map((x,k)=>x-previous[k]);
      const step=Math.hypot(...v)*100/f[3];
      assert.ok(step<maxStep,'camera step '+stage+' at '+i+' = '+step);
      if(v0) {
        const d=Math.hypot(...v.map((x,k)=>x-v0[k]))*100/f[3];
        assert.ok(d<maxDelta,'camera second difference '+stage+' at '+i+' = '+d);
      }
      previous=f;
      v0=v;
      if(i%53===0) samples.push([i/steps,f]);
    }
    assert.deepEqual(previous.map(v=>+v.toFixed(5)),shot.to);
    for(const t of times) {
      const a=frame(t-1e-7),b=frame(t+1e-7);
      assert.ok(Math.hypot(...a.map((x,j)=>x-b[j]))<.002);
    }
    for(const [t,coords] of samples.reverse()) assert.deepEqual(frame(t),coords);
  }
}

test('the three hip channels release the camera on drill and suture exchange',()=>{
  checkCase('fx-femoral-neck-cannulated-screw',[
    [13,'drill',.18,.04,[1/3,2/3]],
    [20,'closeDeep',.45,.21,[.434,.616]],
    [21,'closeSkin',.82,.29,[.36,.64]]
  ]);
});

test('the femoral locking view does not snap to the next drill or retracted aiming frame',()=>{
  checkCase('fx-femoral-shaft-imn',[
    [13,'proximalWire',.68,.04,[.10,.54]],
    [14,'proximalLock',.15,.015,[.89]],
    [15,'distalWire',4,.16,[.38]]
  ]);
});

function checkEndpoints(id,parts) {
  const board=JSON.parse(readFileSync(new URL('../content/anatomy/fractures/'+id+'.json',import.meta.url)));
  const rig=fractureRig(board,sources);
  for(const [i,f] of [[0,0],[-1,1],[-1,.939],[0,.015],[-1,.999],[0,0]]) {
    rig.pose(board.shots.at(i),f,true);
    for(const name of parts) {
      const m=rig.scene.getObjectByName(name);
      assert.equal(m.visible,true);
      assert.equal(m.material.opacity,m.userData.baseAlpha);
    }
  }
}

test('shaft nailing keeps the adjacent knee in the paused reference and final frames',()=>{
  checkEndpoints('fx-femoral-shaft-imn',['UM2','UM3','UM4']);
});

test('plateau fixation retains the femur, patella and meniscus at both ends',()=>{
  checkEndpoints('fx-tibial-plateau-plate',['UM1','UM4','UM8']);
});

test('plateau meniscus remains stable between elevation, graft, temporary wire and reduction',()=>{
  const board=JSON.parse(readFileSync(new URL('../content/anatomy/fractures/fx-tibial-plateau-plate.json',import.meta.url)));
  const rig=fractureRig(board,sources);
  for(const boundary of [8,9,10,9,8]) {
    for(const [n,t] of [[boundary,.98],[boundary,1],[boundary+1,0],[boundary+1,.035]]) {
      rig.pose(board.shots[n-1],t,true);
      const m=rig.scene.getObjectByName('UM8');
      assert.equal(m.visible,true);
      assert.equal(m.material.opacity,m.userData.baseAlpha);
    }
  }
});

test('patellar attachments remain visible through localization and fade once before access',()=>{
  const board=JSON.parse(readFileSync(new URL('../content/anatomy/fractures/fx-patella-tension-band.json',import.meta.url)));
  const rig=fractureRig(board,sources);
  for(const [i,f] of [[0,0],[0,.95],[0,1],[1,0],[1,.05],[1,.8],[1,1],[0,1]]) {
    rig.pose(board.shots[i],f,true);
    for(const name of ['UM13','UM14']) {
      const m=rig.scene.getObjectByName(name);
      const shown=i!==1 || f!==1;
      assert.equal(m.visible,shown);
      assert.equal(m.material.opacity,shown?m.userData.baseAlpha:0);
    }
  }
});

test('shoulder plate drilling, depth reading and seating share a continuous camera path',()=>{
  checkCase('fx-proximal-humerus-plate',[11,12,13,14,16,17,18].map(n=>
    [n,'plateHole',1.35,.06,n===18?[.08,.08+.43*.92,.08+.61*.92,.65]:[.43,.61]]));
});
