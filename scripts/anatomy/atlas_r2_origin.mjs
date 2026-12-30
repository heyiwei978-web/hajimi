// Only the owner-dispatched Actions job reads the two existing secrets.
// R2's S3 interface supports atomic If-None-Match: *. A list and a check
// without this precondition would race another writer.
import {createHmac} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import {bucket,sha,mediaType,checkResponse,validHex} from './atlas_r2_release.mjs';

const endpoint = 'https://api.cloudflare.com/client/v4/';
const idPattern = /^[a-f0-9]{32}$/;
const hmac = (key,input) => createHmac('sha256',key).update(input).digest();
const iso = time => new Date(time).toISOString().replace(/[:-]|\.\d{3}/g,'');
const validKey = /^anatomy\/v1\/[a-f0-9]{64}\.glb\.pack\.gz$/;
const cache = 'public, max-age=31536000, immutable, no-transform';

// An existing R2 account token or user token works. No new credential is
// created. Never return a Cloudflare response body to the CLI or to logs.
export async function identity(account,token,request = fetch) {
  if (!idPattern.test(account) || !token || /[\s\x00-\x1f]/.test(token)) throw new Error('R2 configuration unavailable');
  for (const path of ['accounts/'+account+'/tokens/verify','user/tokens/verify']) {
    const r = await request(endpoint+path,{headers:{Authorization:'Bearer '+token},
      redirect:'error',signal:AbortSignal.timeout(20000)});
    if (!r.ok) {
      await r.body?.cancel();
      if ([400,401,403,404].includes(r.status)) continue;
      throw new Error('Cloudflare token check unavailable');
    }
    const data = await r.json();
    if (data.success && data.result?.status === 'active' && idPattern.test(data.result.id)) {
      return {account,id:data.result.id,secret:sha(token)};
    }
  }
  throw new Error('R2 token verification failed');
}

// Standard AWS Signature Version 4 over a fixed path, region and payload.
// The runner alone holds the signing key. Even a replay must supply the
// exact approved bytes, length and condition for the very same object.
export function signS3(identity,method,uri,query,headers) {
  const date = headers['x-amz-date'];
  const day = date.slice(0,8);
  const scope = day+'/auto/s3/aws4_request';
  const names = Object.keys(headers).sort();
  const canonical = names.map(n => n+':'+headers[n]+'\n').join('');
  const message = [method,uri,query,canonical,names.join(';'),headers['x-amz-content-sha256']].join('\n');
  const key = [day,'auto','s3','aws4_request'].reduce(hmac,'AWS4'+identity.secret);
  const signature = hmac(key,['AWS4-HMAC-SHA256',date,scope,sha(message)].join('\n')).toString('hex');
  return 'AWS4-HMAC-SHA256 Credential='+identity.id+'/'+scope+', SignedHeaders='+names.join(';')+', Signature='+signature;
}

export function target(account,m) {
  if (!idPattern.test(account) || !validKey.test(m.key) || !validHex(m.sha256) ||
      m.key !== 'anatomy/v1/'+m.sha256+'.glb.pack.gz' ||
      !Number.isSafeInteger(m.bytes) || m.bytes < 1 || m.bytes > 3800000) throw new Error('Unapproved object');
  return new URL('https://'+account+'.r2.cloudflarestorage.com/'+bucket+'/'+m.key);
}

export function uploadHeaders(m,timestamp) {
  return {'content-type':mediaType,'content-length':String(m.bytes),'cache-control':cache,
    'if-none-match':'*','x-amz-content-sha256':m.sha256,'x-amz-date':iso(timestamp)};
}

export function signUpload(auth,m,time) {
  const {host,pathname} = target(auth.account,m);
  return signS3(auth,'PUT',pathname,'',{host,...uploadHeaders(m,time)});
}

async function get(auth,url,request) {
  for (let attempt=1; attempt<=4; attempt++) {
    const headers = {host:url.host,'x-amz-content-sha256':sha(''),'x-amz-date':iso(Date.now())};
    const authorization = signS3(auth,'GET',url.pathname,url.search.slice(1),headers);
    delete headers.host;
    let response;
    try {
      response = await request(url,{method:'GET',headers:{...headers,authorization,'accept-encoding':'identity'},
        signal:AbortSignal.timeout(30000),redirect:'error'});
    } catch {
      if (attempt===4) throw new Error('Origin connection failed');
    }
    if (response && response.status!==429 && response.status<500) return response;
    await response?.body?.cancel();
    if (attempt<4) await pause(1000*attempt);
  }
  throw new Error('Origin unavailable');
}

export async function inspect(auth,models,request=fetch) {
  const base = target(auth.account,models[0]).origin;
  const probe = new URL(base+'/'+bucket+'?list-type=2&max-keys=1&prefix=anatomy%2Fv1%2F');
  const response = await get(auth,probe,request);
  if (response.status!==200 || !(await response.text()).includes('<Name>'+bucket+'</Name>')) {
    throw new Error('Expected R2 bucket was not confirmed');
  }
  const statuses = Array(models.length);
  const next = models.entries();
  async function worker() {
    for (const [i,m] of next) {
      try {
        const r = await get(auth,target(auth.account,m),request);
        if (r.status===404) {
          const body = await r.text();
          statuses[i] = /<Code>NoSuchKey<\/Code>/.test(body) ? 'missing' : 'unconfirmed';
        } else {
          await checkResponse(r,m);
          statuses[i] = 'verified';
        }
      } catch {
        statuses[i] = 'unconfirmed';
      }
    }
  }
  await Promise.all(Array.from({length:4},worker));
  return statuses;
}
