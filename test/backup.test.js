import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {backupBlobs, verifyBackup, safeRelative, EXCLUDED_PREFIXES, LARGE_BINARY_EXCLUDED_PREFIXES} from '../scripts/backup-blob.mjs';
import {restoreBlobs} from '../scripts/restore-blob.mjs';

// 异地备份（docs/backup.md）。全部使用内存模拟的 Blob，不访问生产数据。
function fakeBlob(entries, pageSize = 2) {
  const store = new Map(Object.entries(entries).map(([k, v]) => [k, Buffer.from(v)]));
  const puts = [];
  return {
    store, puts,
    async list({token, cursor, limit}) {
      assert.equal(token, 'tok');
      const names = [...store.keys()].sort(), start = cursor ? Number(cursor) : 0, end = Math.min(start + Math.min(limit, pageSize), names.length);
      return {blobs: names.slice(start, end).map(pathname => ({pathname, size: store.get(pathname).length, uploadedAt: '2026-11-18T00:00:00Z'})), hasMore: end < names.length, cursor: String(end)};
    },
    async get(pathname, {access, token}) {
      assert.equal(token, 'tok');
      return access === 'private' && store.has(pathname) ? {statusCode: 200, stream: store.get(pathname)} : null;
    },
    async put(pathname, body, options) { puts.push({pathname, body: Buffer.from(body), options}); return {pathname}; }
  };
}
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hajimi-backup-'));
const DATA = {
  'cms/content.json': '{"cases":[]}', 'cms/history/a.json': '{}', 'private-gallery/images/x.webp': 'RIFF....WEBP',
  'personal-materials/index.json': '{"items":[]}', 'personal-materials/quotes.json': '{"quotes":[]}',
  'personal-materials/text/a-p000.json': '{"pages":[]}', 'personal-materials/chunks/a/0000.bin': '%PDF-1.7',
  'personal-books/v1/catalog.json': '{}', 'personal-books/v1/text.gz': 'text', 'personal-books/v1/figures/a.gz': 'binary',
  'security/login-log.json': '{"success":[]}', 'monitoring/rate/abc.json': '{"count":1}', 'security/login-rate/x.json': '{}', 'security/note-rate/y.json': '{}'
};

test('完整下载（跨分页）、跳过限流计数器与大 PDF 分片、生成可校验的清单', async () => {
  const dir = temp();
  try {
    const manifest = await backupBlobs({sdk: fakeBlob(DATA), token: 'tok', outDir: dir, now: () => new Date('2026-11-18T03:17:00Z')});
    assert.deepEqual(manifest.files.map(f => f.pathname), [
      'cms/content.json', 'cms/history/a.json',
      'personal-books/v1/catalog.json', 'personal-books/v1/text.gz',
      'personal-materials/index.json', 'personal-materials/quotes.json', 'personal-materials/text/a-p000.json',
      'private-gallery/images/x.webp', 'security/login-log.json'
    ]);
    assert.equal(manifest.createdAt, '2026-11-18T03:17:00.000Z');
    assert.equal(fs.readFileSync(path.join(dir, 'files/cms/content.json'), 'utf8'), '{"cases":[]}');
    assert.ok([...EXCLUDED_PREFIXES, ...LARGE_BINARY_EXCLUDED_PREFIXES].every(prefix => !manifest.files.some(f => f.pathname.startsWith(prefix))));
    assert.deepEqual(verifyBackup(dir).problems, []);
    assert.deepEqual(verifyBackup(dir, {forUpload: true}).problems, []);
    assert.ok(!JSON.stringify(manifest).includes('tok'), 'token is never written');
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});

test('校验能发现被改动、缺失和多出来的文件', async () => {
  const dir = temp();
  try {
    await backupBlobs({sdk: fakeBlob(DATA), token: 'tok', outDir: dir});
    fs.writeFileSync(path.join(dir, 'files/cms/content.json'), 'tampered');
    fs.rmSync(path.join(dir, 'files/security/login-log.json'));
    fs.writeFileSync(path.join(dir, 'files/extra.json'), '{}');
    assert.deepEqual(verifyBackup(dir).problems.sort(), ['changed: cms/content.json', 'missing: security/login-log.json', 'unexpected: extra.json']);
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});

test('不安全的路径不会写到备份目录之外', async () => {
  for (const bad of ['../etc/passwd', '/abs', 'a//b', 'a/./b', 'a\\b', '']) assert.equal(safeRelative(bad), null, bad);
  assert.equal(safeRelative('cms/history/1.json'), 'cms/history/1.json');
  const dir = temp();
  try {
    const manifest = await backupBlobs({sdk: fakeBlob({'../escape.json': 'x', 'ok.json': '{}'}), token: 'tok', outDir: dir});
    assert.deepEqual(manifest.files.map(f => f.pathname), ['ok.json']);
    assert.equal(manifest.skipped.length, 1);
    assert.deepEqual(verifyBackup(dir).problems, [], '保留旧备份的本地校验和恢复能力');
    assert.ok(verifyBackup(dir, {forUpload: true}).problems.includes('skipped paths'));
    assert.ok(!fs.existsSync(path.join(dir, '..', 'escape.json')));
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});

test('空清单、只有排除项或总字节为零的备份不得上传', async () => {
  for (const entries of [{}, {'personal-materials/chunks/a/0000.bin': 'example'}, {'empty.json': ''}]) {
    const dir = temp();
    try {
      await backupBlobs({sdk: fakeBlob(entries), token: 'tok', outDir: dir});
      assert.ok(verifyBackup(dir, {forUpload: true}).problems.includes('empty backup'));
    } finally { fs.rmSync(dir, {recursive: true, force: true}); }
  }
});

test('分页缺失游标或下载长度不符时终止，不能把残缺数据当成功', async () => {
  const dir = temp();
  try {
    const sdk = fakeBlob({'example.json': 'ok'});
    sdk.list = async () => ({blobs: [], hasMore: true});
    await assert.rejects(backupBlobs({sdk, token: 'tok', outDir: dir}), /cursor/);
    sdk.list = async () => ({blobs: [{pathname: 'example.json', size: 50}], hasMore: false});
    await assert.rejects(backupBlobs({sdk, token: 'tok', outDir: dir}), /size/);
    assert.equal(fs.existsSync(path.join(dir, 'manifest.json')), false);
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});

test('重复路径和错误的总字节数都不能通过上传检查', async () => {
  const dir = temp();
  try {
    const manifest = await backupBlobs({sdk: fakeBlob({'a.json': '{}'}), token: 'tok', outDir: dir});
    manifest.files.push(manifest.files[0]);
    manifest.count++;
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
    assert.deepEqual(verifyBackup(dir, {forUpload: true}).problems, ['duplicate paths', 'total size mismatch']);
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});

test('缺少令牌或下载失败时报错，不会生成残缺的"成功"备份', async () => {
  const dir = temp();
  try {
    await assert.rejects(backupBlobs({sdk: fakeBlob(DATA), token: '', outDir: dir}), /BLOB_READ_WRITE_TOKEN/);
    const sdk = fakeBlob({'a.json': '{}'});
    sdk.get = async () => null;
    await assert.rejects(backupBlobs({sdk, token: 'tok', outDir: dir}), /Could not download/);
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});

test('恢复默认只校验不写入；写回必须确认备份时间', async () => {
  const dir = temp();
  try {
    await backupBlobs({sdk: fakeBlob(DATA), token: 'tok', outDir: dir, now: () => new Date('2026-11-18T03:17:00Z')});
    const target = fakeBlob({});
    assert.equal((await restoreBlobs({sdk: target, token: 'tok', dir})).written, 0);
    await assert.rejects(restoreBlobs({sdk: target, token: 'tok', dir, apply: true, confirm: 'wrong'}), /--confirm/);
    assert.equal(target.puts.length, 0);
    const {written} = await restoreBlobs({sdk: target, token: 'tok', dir, apply: true, confirm: '2026-11-18T03:17:00.000Z'});
    assert.equal(written, 9);
    assert.deepEqual(target.puts.map(p => [p.pathname, p.options.access, p.options.contentType]).sort(), [
      ['cms/content.json', 'private', 'application/json; charset=utf-8'], ['cms/history/a.json', 'private', 'application/json; charset=utf-8'],
      ['personal-books/v1/catalog.json', 'private', 'application/json; charset=utf-8'], ['personal-books/v1/text.gz', 'private', 'application/octet-stream'],
      ['personal-materials/index.json', 'private', 'application/json; charset=utf-8'], ['personal-materials/quotes.json', 'private', 'application/json; charset=utf-8'],
      ['personal-materials/text/a-p000.json', 'private', 'application/json; charset=utf-8'],
      ['private-gallery/images/x.webp', 'private', 'image/webp'], ['security/login-log.json', 'private', 'application/json; charset=utf-8']]);
    fs.writeFileSync(path.join(dir, 'files/cms/content.json'), 'tampered');
    await assert.rejects(restoreBlobs({sdk: target, token: 'tok', dir}), /verification/);
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});

test('备份工作流：只读权限、加密后再上传、令牌不出现在命令行', () => {
  const yml = fs.readFileSync(new URL('../.github/workflows/blob-backup.yml', import.meta.url), 'utf8');
  assert.match(yml, /permissions:\n  contents: read/);
  assert.match(yml, /openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:BACKUP_PASSPHRASE/);
  assert.match(yml, /retention-days: 90/);
  assert.match(yml, /rm -rf "\$RUNNER_TEMP\/backup"/, 'plaintext copy is removed before upload');
  assert.doesNotMatch(yml, /echo[^\n]*\$\{?(BLOB_READ_WRITE_TOKEN|BACKUP_PASSPHRASE)/);
  assert.doesNotMatch(yml, /path:[^\n]*backup\/?$/m, 'only the encrypted output is uploaded');
  assert.match(yml, /schedule:\s+- cron: '17 19 \* \* 6'/);
  assert.match(yml, /workflow_dispatch:/);
  assert.match(yml, /set -euo pipefail[\s\S]*tar -C/);
  assert.match(yml, /if: always\(\)[\s\S]*rm -rf "\$RUNNER_TEMP\/backup"[\s\S]*uses: actions\/upload-artifact/);
  assert.match(yml, /if: failure\(\)[\s\S]*GITHUB_STEP_SUMMARY/);
});

// 只执行无网络的配置检查，显式构造环境，不继承本机变量。
test('备份预检逐项提示缺失或过短的配置，输出不包含值', {skip: process.platform === 'win32'}, () => {
  const yml = fs.readFileSync(new URL('../.github/workflows/blob-backup.yml', import.meta.url), 'utf8');
  const script = yml.match(/- name: Check secrets\n[\s\S]*?run: \|\n((?:          .*\n)+)/)[1];
  const token = 'test-only-value', pass = 'x'.repeat(20);
  for (const [value, phrase, tokenError, phraseError] of [
    ['', '', true, true], ['  ', pass, true, false], [token, ' '.repeat(20), false, true],
    [token, pass.slice(1), false, true], [token, pass + '\n', false, true], [token, pass, false, false]
  ]) {
    const result = spawnSync('bash', ['-c', script], {encoding: 'utf8', env: {
      BLOB_READ_WRITE_TOKEN: value, BACKUP_PASSPHRASE: phrase, GITHUB_STEP_SUMMARY: '/dev/null'
    }});
    const output = result.stdout + result.stderr;
    assert.equal(result.status, tokenError || phraseError ? 1 : 0);
    assert.equal(output.includes('BLOB_READ_WRITE_TOKEN'), tokenError);
    assert.equal(output.includes('BACKUP_PASSPHRASE'), phraseError);
    assert.doesNotMatch(output, /test-only-value|x{19}/);
  }
});

test('失败摘要同时提示原始错误和临时明文移除失败', {skip: process.platform === 'win32'}, () => {
  const yml = fs.readFileSync(new URL('../.github/workflows/blob-backup.yml', import.meta.url), 'utf8');
  const script = yml.match(/- name: Report backup failure\n[\s\S]*?run: \|\n((?:          .*\n)+)/)[1];
  const dir = temp();
  try {
    for (const [step, hint] of [['download', '下载或完整性'], ['pack', '打包、加密'], ['erase', '']]) {
      const summary = path.join(dir, step);
      const code = script.replace(/\$\{\{ steps\.(\w+)\.outcome \}\}/g, (_, id) => id === step ? 'failure' : 'skipped');
      const result = spawnSync('bash', ['-e', '-c', code], {encoding: 'utf8', env: {
        ERASE_RESULT: 'failure', GITHUB_STEP_SUMMARY: summary
      }});
      assert.equal(result.status, 0);
      assert.match(result.stdout, /::error::/);
      const report = fs.readFileSync(summary, 'utf8');
      assert.ok(report.includes(hint));
      assert.match(report, /临时明文移除失败/);
    }
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});
