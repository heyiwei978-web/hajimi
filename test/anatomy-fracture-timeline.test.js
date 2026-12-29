import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {timeline} from '../js/anatomy-player.mjs';

test('a centisecond slider can seek to the exact end of every fracture scene',()=>{
  const root=new URL('../content/anatomy/fractures/',import.meta.url);
  for (const name of readdirSync(root).filter(n=>n.startsWith('fx-') && n.endsWith('.json'))) {
    const {shots}=JSON.parse(readFileSync(new URL(name,root),'utf8'));
    const {duration,frame}=timeline(shots);
    const last=shots.reduce((sum,s)=>sum+Math.round(100*s.seconds),0)/100;
    assert.equal(duration,last,name);
    assert.equal(frame(last).time,duration);
    assert.equal(frame(last).index,shots.length-1);
    assert.equal(frame(last).fraction,1);
    assert.ok(frame(last-.01).fraction<1);
  }
});

test('the player keeps sub-centisecond edit points, including the opening shot',()=>{
  const {duration,starts,frame}=timeline([{seconds:.1625},{seconds:2}]);
  assert.equal(duration,2.1625);
  assert.equal(starts[1],.1625);
  assert.equal(frame(.1624).index,0);
  assert.equal(frame(.1625).index,1);
});

test('each authored shot respects the surgical phase duration, even for paired incisions',()=>{
  const root=new URL('../content/anatomy/fractures/',import.meta.url);
  const closing=['closeCapsule','closeDeep','closeSkin','final'];
  const check=['locked','confirm','mortise'];
  for (const file of readdirSync(root).filter(n=>n.startsWith('fx-') && n.endsWith('.json'))) {
    const {shots}=JSON.parse(readFileSync(new URL(file,root),'utf8'));
    for (const [i,s] of shots.entries()) {
      if (s.stage==='position') continue;
      const [lo,hi]=s.stage==='break' ? [4,6] : s.window || closing.includes(s.stage) ? [3,4]
        : check.includes(s.stage) || s.timing==='projection' ? [2,3] : [3,5];
      assert.ok(s.seconds>=lo && s.seconds<=hi,file+' #'+(i+1)+' '+s.stage+' '+s.seconds+'s');
    }
  }
});
