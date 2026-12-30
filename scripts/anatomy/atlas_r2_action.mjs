// Non-deployable helper used only by the existing atlas R2 workflow.
import {writeFileSync,appendFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {readRelease,release} from './atlas_r2_release.mjs';
import {identity,inspect,signUpload} from './atlas_r2_origin.mjs';
import {seal,publicKeyFor} from './atlas_r2_ticket.mjs';

export const repository = 'heyiwei978-web/hajimi';
export const branch = 'feat/anatomy-r2-verified-20261230';
export const workflow = 'atlas-r2-sync.yml';

export function authorizeJob(env) {
  const {OPERATION:operation,REVIEW_RECIPIENT:key} = env;
  if (env.GITHUB_ACTIONS !== 'true' || env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
      env.GITHUB_REPOSITORY !== repository || env.GITHUB_ACTOR !== repository.split('/')[0] ||
      env.GITHUB_TRIGGERING_ACTOR !== env.GITHUB_ACTOR ||
      env.GITHUB_REF !== 'refs/heads/'+branch || env.GITHUB_RUN_ATTEMPT !== '1' ||
      !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA) || !/^\d+$/.test(env.GITHUB_RUN_ID) ||
      !['anatomy-check','anatomy-prepare','anatomy-verify'].includes(operation)) {
    throw new Error('Invalid dispatch context');
  }
  if (operation==='anatomy-prepare') publicKeyFor(key);
  else if (key) throw new Error('Recipient is only for missing-object transfers');
  return operation;
}

export function makeTicket(auth,models,statuses,key,runId,commit,time) {
  if (statuses.length !== models.length || !models.every((m,i) =>
    statuses[i]==='verified' || statuses[i]==='missing')) throw new Error('Unverified origin');
  const writes = {};
  for (const [i,m] of models.entries()) {
    if (statuses[i]==='missing') writes[m.sha256] = signUpload(auth,m,time);
  }
  return seal(key,{account:auth.account,runId,commit,time,writes});
}

async function run(env) {
  const operation = authorizeJob(env);
  const models = readRelease();
  const auth = await identity(env.CLOUDFLARE_ACCOUNT_ID,env.CLOUDFLARE_API_TOKEN);
  const statuses = await inspect(auth,models);
  const verified = statuses.filter(s => s==='verified').length;
  const missing = statuses.filter(s => s==='missing').length;
  const uncertain = models.length-verified-missing;
  console.log('Origin objects',models.length,'verified',verified,'missing',missing,'unconfirmed',uncertain);
  const rows = models.map(({key,bytes,sha256,glbSha256},i) =>
    ({key,bytes,sha256,glbSha256,state:statuses[i]}));
  const runId = env.GITHUB_RUN_ID, commit = env.GITHUB_SHA;
  const report = {release,runId,commit,operation,verified,missing,uncertain,rows};
  writeFileSync('origin.json',JSON.stringify(report)+'\n',{flag:'wx'});
  appendFileSync(env.GITHUB_STEP_SUMMARY,
    '### Anatomy R2 review\n\n| Objects | Verified | Missing | Unconfirmed |\n|---:|---:|---:|---:|\n'+
    '| '+models.length+' | '+verified+' | '+missing+' | '+uncertain+' |\n');
  if (uncertain || (operation==='anatomy-verify' && missing)) throw new Error('Verification incomplete');
  if (operation==='anatomy-prepare') {
    const encrypted = makeTicket(auth,models,statuses,env.REVIEW_RECIPIENT,runId,commit,Date.now());
    writeFileSync('conditional.jwe',encrypted,{flag:'wx',mode:0o600});
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.env).catch(() => {
    // Never print provider errors, credentials, signed requests, account URLs or env values.
    console.error('R2 check did not complete. Review the owner, release, token permissions and origin object counts.');
    process.exitCode = 1;
  });
}
