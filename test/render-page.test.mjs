import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createPageRenderer } from '../render-page.mjs';

const template = '首页 {{PASSWORD}} / {{ADMINPASSWORD}}';
const user = 'fixture-用户';
const admin = 'fixture-admin';
const userHash = crypto.createHash('sha256').update(user).digest('hex');
const adminHash = crypto.createHash('sha256').update(admin).digest('hex');

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'libretv-page-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const index = join(dir, 'index.html');
  const player = join(dir, 'player.html');
  await writeFile(index, template);
  await writeFile(player, template.replace('首页', '播放'));
  return { index, player };
}

test('each server injects only configured hashes and preserves empty placeholders', async t => {
  const { index } = await fixture(t);
  for (const password of ['', user]) {
    for (const adminpassword of ['', admin]) {
      const render = createPageRenderer({ password, adminpassword });
      const expectedUser = password ? userHash : '{{PASSWORD}}';
      const expectedAdmin = adminpassword ? adminHash : '{{ADMINPASSWORD}}';
      assert.equal(await render(index), `首页 ${expectedUser} / ${expectedAdmin}`);
    }
  }
});

test('concurrent requests keep index and player separate', async t => {
  const { index, player } = await fixture(t);
  const render = createPageRenderer({ password: user, adminpassword: admin });
  const results = await Promise.all([index, player, player, index].map(render));
  const expected = ['首页', '播放', '播放', '首页'].map(page => `${page} ${userHash} / ${adminHash}`);
  assert.deepEqual(results, expected);
});

test('same-size edits with preserved timestamps, missing files and recovery', async t => {
  const { index } = await fixture(t);
  const render = createPageRenderer({ password: user, adminpassword: '' });
  const stamp = new Date('2024-01-01T00:00:00Z');
  await utimes(index, stamp, stamp);
  assert.equal(await render(index), `首页 ${userHash} / {{ADMINPASSWORD}}`);
  await writeFile(index, template.replace('首页', '新版'));
  await utimes(index, stamp, stamp);
  assert.equal(await render(index), `新版 ${userHash} / {{ADMINPASSWORD}}`);
  await rm(index);
  await assert.rejects(render(index), { code: 'ENOENT' });
  await writeFile(index, 'restored');
  assert.equal(await render(index), 'restored');
});

test('hashes are computed once at startup, never during page reads', async t => {
  const { index, player } = await fixture(t);
  const hash = t.mock.method(crypto, 'createHash');
  const render = createPageRenderer({ password: user, adminpassword: admin });
  assert.equal(hash.mock.callCount(), 2);
  await render(index);
  await render(index);
  assert.equal(hash.mock.callCount(), 2);
  await render(player);
  await render(index);
  assert.equal(hash.mock.callCount(), 2);
  await writeFile(index, 'new {{PASSWORD}} / {{ADMINPASSWORD}}');
  assert.equal(await render(index), `new ${userHash} / ${adminHash}`);
  assert.equal(hash.mock.callCount(), 2);
});
