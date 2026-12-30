// One-use recipient in the local Node process. Only narrowly bound, signed
// PUT requests are delivered (never an API token or signing key). Compact
// JWE, RSA-OAEP-256 + A256GCM, RFC 7516. Do not log plaintexts or raw errors.
import {constants,createCipheriv,createDecipheriv,createPublicKey,generateKeyPairSync,
  privateDecrypt,publicEncrypt,randomBytes} from 'node:crypto';
import {release,sha} from './atlas_r2_release.mjs';

const options = {padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'};
const b64 = bytes => Buffer.from(bytes).toString('base64url');
const header = b64(JSON.stringify({alg:'RSA-OAEP-256',enc:'A256GCM'}));

export function recipient() {
  const {publicKey,privateKey} = generateKeyPairSync('rsa',{modulusLength:3072});
  return {key:b64(publicKey.export({format:'der',type:'spki'})),privateKey};
}

export function publicKeyFor(key) {
  if (typeof key !== 'string' || !/^[a-zA-Z0-9_-]{530,590}$/.test(key)) throw new Error('Expected ephemeral public key');
  const publicKey = createPublicKey({key:Buffer.from(key,'base64url'),format:'der',type:'spki'});
  if (publicKey.asymmetricKeyType !== 'rsa' || publicKey.asymmetricKeyDetails.modulusLength !== 3072 ||
      publicKey.asymmetricKeyDetails.publicExponent !== 65537n ||
      key !== b64(publicKey.export({format:'der',type:'spki'}))) throw new Error('Invalid recipient key');
  return publicKey;
}

export function seal(key,record) {
  const secret = randomBytes(32);
  const wrapped = publicEncrypt({...options,key:publicKeyFor(key)},secret);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm',secret,nonce);
  cipher.setAAD(Buffer.from(header));
  const src = Buffer.from(JSON.stringify({...record,release,recipient:sha(key)}));
  const payload = Buffer.concat([cipher.update(src),cipher.final()]);
  secret.fill(0);
  src.fill(0);
  return [header,...[wrapped,nonce,payload,cipher.getAuthTag()].map(b64)].join('.');
}

export function openTicket(text,receiver,runId,commit,now=Date.now()) {
  if (typeof text !== 'string' || text.length > 400000 || !/^[A-Za-z0-9_.-]+$/.test(text)) throw new Error('Invalid response');
  const pieces = text.split('.');
  if (pieces.length !== 5 || pieces.shift() !== header) throw new Error('Invalid header');
  const [wrapped,nonce,data,tag] = pieces.map(s => Buffer.from(s,'base64url'));
  if (nonce.length !== 12 || tag.length !== 16 || wrapped.length !== 384) throw new Error('Invalid response size');
  const secret = privateDecrypt({...options,key:receiver.privateKey},wrapped);
  const cipher = createDecipheriv('aes-256-gcm',secret,nonce);
  cipher.setAAD(Buffer.from(header));
  cipher.setAuthTag(tag);
  const src = Buffer.concat([cipher.update(data),cipher.final()]);
  const record = JSON.parse(src);
  src.fill(0);
  secret.fill(0);
  if (record.recipient !== sha(receiver.key) || record.release !== release ||
      record.runId !== String(runId) || record.commit !== commit || !Number.isSafeInteger(record.time) ||
      record.time > now+60000 || record.time < now-480000) throw new Error('Mismatched or expired approval');
  return record;
}
