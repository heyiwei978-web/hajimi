import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {readRelease,checkResponse,checkBytes,mediaType,sha,release} from '../scripts/anatomy/atlas_r2_release.mjs';
import {target,identity,inspect,signUpload} from '../scripts/anatomy/atlas_r2_origin.mjs';
import {authorizeJob,makeTicket,branch,repository} from '../scripts/anatomy/atlas_r2_action.mjs';
import {openTicket,recipient} from '../scripts/anatomy/atlas_r2_ticket.mjs';
import {validateReport,putMissing,verifyPublic} from '../scripts/anatomy/atlas_r2_transfer.mjs';

const auth = {account:'a'.repeat(32),id:'b'.repeat(32),secret:'c'.repeat(64)};
const env = {GITHUB_ACTOR:repository.split('/')[0],GITHUB_TRIGGERING_ACTOR:repository.split('/')[0],
  GITHUB_REF:'refs/heads/'+branch,GITHUB_SHA:'8'.repeat(40),GITHUB_RUN_ID:'4567',
  GITHUB_RUN_ATTEMPT:'1',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTIONS:'true',
  GITHUB_REPOSITORY:repository,OPERATION:'anatomy-check'};
const who = recipient();
const blobs = new Map();
const models = Array.from({length:5},(_,i) => {
  const g = Buffer.alloc(72);
  g.write('glTF');
  g.writeUInt32LE(2,4);
  g.writeUInt32LE(g.length,8);
  g.writeUInt32LE(i,12);
  const b = gzipSync(g);
  const sha256 = sha(b);
  blobs.set(sha256,b);
  return {sha256,bytes:b.length,glbBytes:g.length,glbSha256:sha(g),key:'anatomy/v1/'+sha256+'.glb.pack.gz'};
});
const rows = models.map((m,i) => ({...m,state:i===0?'verified':'missing'}));
const report = {operation:'anatomy-prepare',release,runId:env.GITHUB_RUN_ID,commit:env.GITHUB_SHA,
  rows,uncertain:0,missing:4,verified:1};
const delay = async () => {};
const ticket = () => makeTicket(auth,models,rows.map(r => r.state),who.key,report.runId,report.commit,Date.now());
const open = text => openTicket(text,who,report.runId,report.commit);
const response = (m,headers={},data=blobs.get(m.sha256)) =>
  new Response(data,{headers:{'Content-Type':mediaType,...headers}});
const listed = () => new Response('<ListBucketResult><Name>hajimi-atlas</Name></ListBucketResult>');

test('fixed reviewed inventory, derived keys and unchanged JPEG trigger',() => {
  const list = readRelease();
  assert.equal(list.length,368);
  assert.equal(list.reduce((n,x) => n+x.bytes,0),134847982);
  assert.equal(sha(JSON.stringify(list.map(x => x.sha256))),release);
  const file = readFileSync(new URL('../.github/workflows/atlas-r2-sync.yml',import.meta.url),'utf8');
  assert.match(file,/branches: \[main\]\s+paths:\s+- 'content\/fracture-atlas\/\*\*'/);
  assert.match(file,/github\.event_name == 'push' \|\| inputs.operation == 'images'/);
  assert.equal((file.match(/run: node scripts\/sync-atlas-to-r2.mjs/g)||[]).length,1);
  assert.doesNotMatch(file,/pull_request_target|contents:\s+write|secrets: inherit/);
});

test('owner, ref, event, operation, run and public key are all bounded',() => {
  assert.equal(authorizeJob(env),'anatomy-check');
  assert.equal(authorizeJob({...env,OPERATION:'anatomy-prepare',REVIEW_RECIPIENT:who.key}),'anatomy-prepare');
  for (const input of [{GITHUB_ACTOR:'unknown'},{GITHUB_TRIGGERING_ACTOR:'different'},
    {GITHUB_REF:'refs/heads/main'},{GITHUB_REPOSITORY:'fork/repo'},{GITHUB_EVENT_NAME:'push'},
    {GITHUB_RUN_ATTEMPT:'2'},{OPERATION:'images'},{OPERATION:'anatomy-prepare',REVIEW_RECIPIENT:'invalid'},
    {REVIEW_RECIPIENT:who.key}]) assert.throws(() => authorizeJob({...env,...input}));
});

test('token verification is only against fixed Cloudflare API hosts and never follows redirects',async () => {
  let n = 0;
  const existing = await identity(auth.account,'mock-input',async (u,o) => {
    assert.equal(new URL(u).hostname,'api.cloudflare.com');
    assert.equal(o.redirect,'error');
    return ++n===1 ? new Response('',{status:403}) :
      Response.json({success:true,result:{id:auth.id,status:'active'}});
  });
  assert.deepEqual(existing,{...auth,secret:sha('mock-input')});
  await assert.rejects(identity('x.example','mock-input',assert.fail));
  await assert.rejects(identity(auth.account,'mock-input',async () => new Response('',{status:403})));
});

test('keys cannot escape the one bucket and approved prefix',() => {
  for (const key of ['../x','atlas/a.jpg','anatomy/v1/a','anatomy/v1/x?copy',models[1].key]) {
    assert.throws(() => target(auth.account,{...models[0],key}));
  }
  assert.throws(() => target('x@not-a-bucket.test',models[0]));
  assert.notEqual(signUpload(auth,models[0],0),signUpload(auth,models[1],0));
});

test('authenticated preflight reads full existing bodies, distinguishes absence, denials and corruption',async () => {
  const results = await inspect(auth,models,async (u,o) => {
    assert.equal(o.method,'GET');
    assert.equal(o.redirect,'error');
    if (u.search) return listed();
    const i = models.findIndex(m => u.pathname.endsWith(m.key));
    return [response(models[0]),new Response('<Code>NoSuchKey</Code>',{status:404}),
      new Response('other',{status:404}),new Response(null,{status:403}),
      response(models[4],{},Buffer.alloc(models[4].bytes))][i];
  });
  assert.deepEqual(results,['verified','missing','unconfirmed','unconfirmed','unconfirmed']);
  assert.throws(() => makeTicket(auth,models,results,who.key,report.runId,report.commit,Date.now()));
  await assert.rejects(inspect(auth,models,async () => new Response('<Name>wrong</Name>')));
});

test('encrypted handoff cannot expose the token, signing key or a reusable conditional request',() => {
  const text = ticket();
  for (const part of [auth.account,auth.secret,'Credential=','Signature=']) assert.ok(!text.includes(part));
  const item = open(text);
  assert.equal(Object.keys(item.writes).length,4);
  assert.ok(!JSON.stringify(item).includes(auth.secret));
  assert.equal(item.writes[models[0].sha256],undefined);
  assert.throws(() => openTicket(text,who,'wrong',report.commit));
  assert.throws(() => openTicket(text,who,report.runId,'wrong'));
  assert.throws(() => openTicket(text,who,report.runId,report.commit,Date.now()+600000));
  assert.throws(() => openTicket(text,recipient(),report.runId,report.commit));
  const pieces = text.split('.');
  pieces[3] = (pieces[3][0]==='A'?'B':'A')+pieces[3].slice(1);
  assert.throws(() => open(pieces.join('.')));
});

test('create only, race responses and lost acknowledgements are rechecked without replacement',async () => {
  const calls = Array(5).fill(0);
  const result = await putMissing(models,blobs,report,open(ticket()),async (url,config) => {
    const i=models.findIndex(m => url.pathname.endsWith(m.key));
    calls[i]++;
    const headers=config.headers;
    assert.equal(config.redirect,'error');
    assert.equal(config.method,'PUT');
    assert.equal(headers['if-none-match'],'*');
    assert.equal(headers['x-amz-content-sha256'],sha(config.body));
    assert.equal(headers['content-type'],mediaType);
    assert.equal(headers['content-length'],String(config.body.length));
    assert.equal(headers['content-encoding'],undefined);
    if (i===2 && calls[i]===1) throw new Error('network stopped');
    if (i===3 && calls[i]===1) return new Response(null,{status:429});
    return new Response(null,{status:[403,200,412,200,409][i]});
  },delay);
  assert.deepEqual(calls,[0,1,2,2,1]);
  assert.deepEqual(result.map(r => r.state),['kept','created','check-existing','created','check-existing']);
  const unchanged = await putMissing(models,blobs,{rows:rows.map(r => ({...r,state:'verified'}))},
    {...open(ticket()),writes:{}},assert.fail,delay);
  assert.ok(unchanged.every(r => r.state==='kept'));
});

test('entire upload set is prechecked, and initial permission denial stops all subsequent requests',async () => {
  const item = open(ticket());
  const bad = new Map(blobs);
  bad.set(models[4].sha256,Buffer.from('bad'));
  await assert.rejects(putMissing(models,bad,report,item,assert.fail,delay));
  await assert.rejects(putMissing(models,blobs,report,{...item,writes:{}},assert.fail,delay));
  let n=0;
  const result = await putMissing(models,blobs,report,item,async () => {
    n++;return new Response(null,{status:403});
  },delay);
  assert.equal(n,1);
  assert.equal(result[1].state,'refused');
});

test('readback verifies packed size, representation, decoded SHA and every canonical public URL',async () => {
  const m=models[0];
  assert.throws(() => checkBytes({...m,glbSha256:sha('no')},blobs.get(m.sha256)));
  for (const headers of [{'content-type':'text/html'},{'content-length':'10'},{'content-encoding':'gzip'}]) {
    await assert.rejects(checkResponse(response(m,headers),m));
  }
  await assert.rejects(checkResponse(response(m,{},Buffer.alloc(900)),m));
  const rows = await verifyPublic(models,async (url,o) => {
    assert.equal(o.redirect,'error');
    assert.equal(o.headers['accept-encoding'],'identity');
    assert.deepEqual(Object.keys(o.headers),['accept-encoding']);
    const i = models.findIndex(m => url==='https://assets.wdyxzl.icu/'+m.key);
    assert.ok(i>=0);
    if (i===2) return new Response('',{status:404});
    return response(models[i]);
  },delay);
  assert.deepEqual(rows.map(r => r.verified),[true,true,false,true,true]);
  validateReport(report,models,report.operation,report.runId,report.commit);
  assert.throws(() => validateReport({...report,operation:'anatomy-verify'},models,
    'anatomy-verify',report.runId,report.commit));
  assert.throws(() => validateReport({...report,verified:3},models,report.operation,report.runId,report.commit));
});
