import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {assess,collectGitHub,exitStatus,markdown,measureDist,publicCI,scanSource,summarizePackages} from '../scripts/repo-health-report.mjs';

const now = Date.parse('2026-12-30T01:00:00Z');
const ago = days => new Date(now - days * 86400000).toISOString();
const pull = (number,days,ci,isDraft=false) => ({
  number,createdAt:ago(days),title:'fixture | <b>demo</b>',isDraft,ci
});
const source = {files:1,lines:510,large:[{file:'a.js',lines:510}],candidates:[],todos:[]};
const sample = (patch={}) => assess({now,source,dist:{bytes:10444341,top:[]},...patch});

test('strict ages, draft accounting, exact merged heads and failing CI',()=>{
  const github = {
    pulls:[pull(1,14,'FAILURE'),pull(2,30,'ERROR',true),pull(3,30.1,'PENDING'),pull(4,31,'FAILURE',true)],
    branches:['main','one','two'].map((name,i)=>({name,oid:name,committedDate:ago(59.5+i/2)})),
    merged:[{headRefName:'one',headRefOid:'old'},{headRefName:'two',headRefOid:'two'}]
  };
  const r=sample({github});
  assert.deepEqual(r.remote.counts,{open:4,drafts:2,over14:3,over30:2,branches:3,merged:1,stale:1});
  assert.deepEqual(r.remote.branches.map(b=>b.name),['two','one','main']);
  assert.equal(r.remote.branches[1].merged,false);
  assert.equal(r.remote.branches[1].stale,false);
  assert.equal(r.remote.branches[0].stale,true);
  assert.equal(r.remote.branches[0].merged,true);
  assert.deepEqual(r.p0,['PR #4']);
  const page=markdown(r);
  assert.match(page,/#4/);
  assert.match(page,/草稿/);
  assert.doesNotMatch(page,/<b>demo|fixture \|/);
});

test('budget uses bytes, missing data stays unknown, previous snapshot yields signed delta',()=>{
  assert.deepEqual(sample().p0,[]);
  const r=sample({dist:{bytes:10444342,top:[]},previous:{lines:530,bytes:10444000}});
  assert.deepEqual(r.p0,['dist']);
  assert.deepEqual(r.delta,{lines:-20,bytes:342});
  const missing=sample({dist:null});
  assert.equal(missing.remote,null);
  assert.equal(missing.delta.bytes,null);
  assert.match(markdown(missing),/未构建/);
  assert.doesNotMatch(JSON.stringify(missing),/undefined|NaN/);
});

test('candidates and oldest comments report locations only, ignoring CSS identifiers and callers',()=>{
  const text=['function unusedLocal() {}','function usedLocal() {}','usedLocal()','// TODO mock-private-body',
    '.writer-todo-list {}','/* FIXME mock-private-body */',...Array(495).fill('')].join('\n')+'\n';
  const data=scanSource([{file:'a.js',text}],(_,line)=>ago(line));
  assert.equal(data.lines,501);
  assert.deepEqual(data.large,[{file:'a.js',lines:501}]);
  assert.equal(data.candidates.length,1);
  assert.deepEqual(data.todos.map(x=>x.line),[6,4]);
  assert.doesNotMatch(JSON.stringify(data),/mock-private-body|usedLocal/);
});

test('pagination follows cursors and checks only the head commit',async()=>{
  const ask=async(query,{cursor})=>{
    const refs=query.includes('refs('), open=query.includes('OPEN');
    const nodes=refs?[{name:cursor?'next':'main',target:{oid:'a',committedDate:ago(3)}}]:
      open?[{number:7,title:'ready',createdAt:ago(31),isDraft:false,commits:{nodes:[{commit:{statusCheckRollup:{state:'SUCCESS'}}}]}}]:[];
    return {nodes,pageInfo:{hasNextPage:refs&&!cursor,endCursor:'second'}};
  };
  const gh=await collectGitHub(ask);
  assert.equal(gh.branches.length,2);
  assert.equal(gh.pulls[0].ci,'SUCCESS');
  assert.deepEqual(sample({github:gh}).p0,[]);
});

test('an unavailable registry cannot masquerade as a clean audit',()=>{
  assert.deepEqual(summarizePackages({a:{latest:'2.0.0'}},{metadata:{vulnerabilities:{total:1}}}),{outdated:1,vulnerabilities:1});
  assert.deepEqual(summarizePackages({error:{}},null),{outdated:null,vulnerabilities:null});
});

test('offline CLI emits one JSON object and reports GitHub as unavailable',()=>{
  const res=spawnSync(process.execPath,['scripts/repo-health-report.mjs','--json','--offline'],{encoding:'utf8',env:{...process.env,GITHUB_TOKEN:''}});
  const report=JSON.parse(res.stdout);
  assert.equal(report.version,1);
  assert.equal(report.remote,null);
  assert.ok(report.source.lines>0);
  assert.equal(res.status,report.p0.length?1:0);
  assert.match(markdown(report),/跳过/);
});

test('strict exit codes, no stale comparisons, and JSON history round-trip',()=>{
  assert.equal(exitStatus(sample()),0);
  assert.equal(exitStatus(sample(),true),2);
  assert.equal(exitStatus(sample({dist:{bytes:10444342,top:[]}}),true),1);
  const prior=JSON.parse(JSON.stringify(sample()));
  assert.equal(sample({previous:prior}).delta.bytes,0);
  assert.equal(sample({previous:{at:'bad\n# header'}}).previousAt,null);
  assert.equal(sample({dist:{files:0,bytes:0,top:[]}}).dist,null);
});

test('the size inventory is recursive, bounded and sorted, and cannot follow a missing path',()=>{
  const disk=measureDist('test');
  assert.ok(disk.files>10);
  assert.equal(disk.top.length,10);
  assert.ok(disk.top.every((entry,i)=>!i||entry.bytes<=disk.top[i-1].bytes));
  assert.ok(disk.bytes>disk.top.reduce((sum,f)=>sum+f.bytes,0));
  assert.equal(measureDist('package.json'),null);
});

test('unknown CI and incomplete pagination cannot yield a false pass',async()=>{
  const ask=async()=>({nodes:[],pageInfo:{hasNextPage:true,endCursor:'same'}});
  await assert.rejects(collectGitHub(ask),/分页/);
  const github={pulls:[pull(5,40,'UNKNOWN')],branches:[],merged:[]};
  const packages={outdated:0,vulnerabilities:0};
  const data={packages,dist:{bytes:1,files:1,top:[]},github};
  assert.equal(exitStatus(sample(data),true),2);
  github.pulls[0].ci='SUCCESS';
  assert.equal(exitStatus(sample(data),true),0);
  github.pulls[0].ci='ERROR';
  assert.equal(exitStatus(sample(data),true),1);
});

test('read-only public status fallback recognizes failing, pending, empty and partial checks',async()=>{
  const run=async (check_runs,state='success',total=check_runs.length)=>publicCI('demo/demo','a'.repeat(40),async url=>{
    assert.ok(url.startsWith('https://api.github.com/repos/demo/demo/commits/'));
    return url.endsWith('/status')?{state,total_count:state?1:0}:{check_runs,total_count:total};
  });
  assert.equal(await run([{conclusion:'failure'}]),'FAILURE');
  assert.equal(await run([{conclusion:null}]),'PENDING');
  assert.equal(await run([{conclusion:'success'}]),'SUCCESS');
  assert.equal(await run([],'failure'),'FAILURE');
  assert.equal(await run([],null),'UNKNOWN');
  assert.equal(await run([],'success',1),'UNKNOWN');
});
