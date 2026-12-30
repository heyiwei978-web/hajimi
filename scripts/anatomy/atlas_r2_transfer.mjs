// Local client. Files never enter Git, Actions artifacts or Vercel. The
// ephemeral recipient key stays in this process. No provider secrets here.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as pause} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {readLocal,readRelease,checkResponse,checkBytes,release} from './atlas_r2_release.mjs';
import {target,uploadHeaders} from './atlas_r2_origin.mjs';
import {openTicket,recipient} from './atlas_r2_ticket.mjs';
import {repository,branch,workflow} from './atlas_r2_action.mjs';

function cli(program,args,input) {
  return execFileSync(program,args,{encoding:'utf8',input,windowsHide:true,timeout:90000,
    stdio:['pipe','pipe','pipe']}).trim();
}
const repo = 'repos/'+repository;
const api = path => JSON.parse(cli('gh',['api',repo+path]));
const details = id => api('/actions/runs/'+id);

export function validateReport(report,models,operation,id,commit) {
  if (report.release !== release || report.operation !== operation || report.runId !== String(id) ||
      report.commit !== commit || report.uncertain !== 0 || report.rows.length !== models.length ||
      report.rows.some((row,i) => {
        const m = models[i];
        return row.key !== m.key || row.sha256 !== m.sha256 || row.bytes !== m.bytes ||
          row.glbSha256 !== m.glbSha256 || !['verified','missing'].includes(row.state);
      }) || report.missing !== report.rows.filter(r => r.state==='missing').length ||
      report.verified !== models.length-report.missing) throw new Error('Unverified origin report');
  if (operation==='anatomy-verify' && report.missing) throw new Error('Not all objects were read back');
}

async function runJob(operation,models,receiver) {
  const commit = cli('git',['rev-parse','HEAD']);
  if (!/^[a-f0-9]{40}$/.test(commit) || cli('git',['branch','--show-current']) !== branch ||
      api('/git/ref/heads/'+branch).object.sha !== commit ||
      cli('git',['status','--porcelain','--','.github/workflows/atlas-r2-sync.yml','scripts/anatomy','content/anatomy/body'])) {
    throw new Error('Only the checked-out, clean, published atlas sync commit may dispatch');
  }
  const args = ['workflow','run',workflow,'--repo',repository,'--ref',branch,'--json'];
  const options = receiver ? {operation,recipient:receiver.key} : {operation};
  const result = cli('gh',args,JSON.stringify(options));
  const id = result.match(/\/actions\/runs\/(\d+)/)?.[1];
  if (!id) throw new Error('Cannot identify the workflow run. No automatic redispatch.');
  console.log(operation,'https://github.com/'+repository+'/actions/runs/'+id);
  const timeout = Date.now()+960000;
  for (;;) {
    if (Date.now()>timeout) throw new Error('Runner timeout');
    await pause(6000);
    let run;
    try { run = details(id); } catch { continue; }
    if (run.path!=='.github/workflows/'+workflow || run.head_branch!==branch || run.event!=='workflow_dispatch' ||
        run.actor.login!==repository.split('/')[0] || run.head_sha!==commit || run.run_attempt!==1) {
      throw new Error('Workflow run mismatch');
    }
    if (run.status!=='completed') continue;
    if (run.conclusion!=='success') throw new Error('Workflow did not complete successfully');
    break;
  }
  const folder = mkdtempSync(join(tmpdir(),'atlas-r2-'));
  cli('gh',['run','download',id,'--repo',repository,'--name','anatomy-r2-'+id,'--dir',folder]);
  const report = JSON.parse(readFileSync(join(folder,'origin.json'),'utf8'));
  validateReport(report,models,operation,id,commit);
  const ticket = receiver && openTicket(readFileSync(join(folder,'conditional.jwe'),'utf8'),receiver,id,commit);
  console.log('Origin',report.verified,'verified,',report.missing,'absent');
  return {report,ticket};
}

export async function putMissing(models,blobs,report,ticket,request=fetch,delay=pause) {
  const missing = models.filter((m,i) => report.rows[i].state==='missing');
  if (!Number.isSafeInteger(ticket.time) || ticket.time > Date.now()+60000 ||
      Object.keys(ticket.writes).length!==missing.length) throw new Error('Different write set');
  // Check the whole grant and all bytes before the first write.
  for (const m of missing) {
    target(ticket.account,m);
    const signature = ticket.writes[m.sha256];
    if (!/^AWS4-HMAC-SHA256 Credential=[0-9a-f]{32}\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=cache-control;content-length;content-type;host;if-none-match;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/.test(signature)) {
      throw new Error('Scope mismatch');
    }
    checkBytes(m,blobs.get(m.sha256));
  }
  const results = models.map((m,i) => ({key:m.key,sha256:m.sha256,bytes:m.bytes,glbSha256:m.glbSha256,
    state:report.rows[i].state==='verified'?'kept':'pending',attempts:0}));
  const queue = models.entries();
  let blocked = false,done = 0;
  async function worker(probe = false) {
    for (const [i,m] of queue) {
      const row = results[i];
      if (row.state==='kept') continue;
      const headers = {...uploadHeaders(m,ticket.time),authorization:ticket.writes[m.sha256]};
      for (let attempt=1;attempt<=4;attempt++) {
        if (blocked || Date.now()-ticket.time>480000) {blocked=true;return;}
        row.attempts=attempt;
        try {
          const r = await request(target(ticket.account,m),{method:'PUT',headers,body:blobs.get(m.sha256),
            signal:AbortSignal.timeout(45000),redirect:'error'});
          row.status = r.status;
          await r.body?.cancel();
          if (r.status===200) {row.state='created';break;}
          if (r.status===412 || r.status===409) {row.state='check-existing';break;}
          if (r.status!==429 && r.status<500) {blocked=true;row.state='refused';return;}
        } catch { row.status=0; }
        if (attempt<4) await delay(1200*attempt);
      }
      if (row.state==='pending') {row.state='uncertain';blocked=true;return;}
      done++;
      if (done%40===0) console.log('Processed',done,'of',missing.length);
      if (probe) return;
      await delay(100);
    }
  }
  // Start with one real request. Fail closed on bad signatures, permissions
  // or endpoint errors before scheduling the rest. Never send a fallback PUT.
  if (missing.length) {
    await worker(true);
    if (!blocked) await Promise.all(Array.from({length:4},() => worker()));
  }
  return results;
}

export async function verifyPublic(models,request=fetch,delay=pause) {
  const results = Array(models.length);
  const queue = models.entries();
  async function worker() {
    for (const [i,m] of queue) {
      const url = 'https://assets.wdyxzl.icu/'+m.key;
      const row = {key:m.key,sha256:m.sha256,glbSha256:m.glbSha256,bytes:m.bytes,url,verified:false};
      results[i] = row;
      for (let attempt=1;attempt<=3;attempt++) {
        row.time=new Date().toISOString();
        row.attempts=attempt;
        row.status=0;
        try {
          const r = await request(url,{redirect:'error',signal:AbortSignal.timeout(35000),
            headers:{'accept-encoding':'identity'}});
          row.status = r.status;
          await checkResponse(r,m);
          row.verified=true;
          break;
        } catch {
          if (row.status===404 || row.status===200) break;
          if (attempt<3) await delay(1200*attempt);
        }
      }
    }
  }
  await Promise.all(Array.from({length:4},worker));
  return results;
}

async function main([action,folder,saveDir]) {
  const models = readRelease();
  if (action==='local') {
    console.log('Verified locally',readLocal(folder,models).size);
    return;
  }
  if (!['check','upload-368','verify','public'].includes(action) || !folder || !saveDir) throw new Error('Unsupported operation');
  const blobs = readLocal(folder,models);
  const save = (label,data) => writeFileSync(join(saveDir,label+'-'+Date.now()+'.json'),
    JSON.stringify(data,null,2)+'\n',{flag:'wx'});
  if (action==='check') {
    const {report} = await runJob('anatomy-check',models);
    save('origin-before',report);
    return;
  }
  if (action==='upload-368') {
    const receiver = recipient();
    const {report,ticket} = await runJob('anatomy-prepare',models,receiver);
    save('origin-before',report);
    const rows = await putMissing(models,blobs,report,ticket);
    save('conditional-transfer',{release,runId:report.runId,rows});
    const count = state => rows.filter(r => r.state===state).length;
    console.log('New',count('created'),'unchanged',count('kept'),'conditional conflicts',count('check-existing'));
    if (rows.some(r => !['created','kept','check-existing'].includes(r.state))) throw new Error('Incomplete transfer');
  }
  if (action!=='public') {
    const {report} = await runJob('anatomy-verify',models);
    save('origin-after',report);
  }
  const rows = await verifyPublic(models);
  const verified = rows.filter(row => row.verified).length;
  save('public-readback',{release,verified,rows});
  console.log('Public verified',verified,'of',rows.length);
  if (verified!==models.length) throw new Error('Public delivery incomplete');
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(() => {
    console.error('Transfer not verified. Check the last completed receipt or owner workflow. No overwrite fallback.');
    process.exitCode=1;
  });
}
