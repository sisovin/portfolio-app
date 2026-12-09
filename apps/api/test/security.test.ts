import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import {
  ARGON2_POLICY, hashPassword, hashPasswordAsync, verifyPassword, verifyPasswordAsync,
  needsPasswordRehash, isArgon2idHash, newToken, tokenHash, validEmail, validPassword,
  safeUrl, slugify, canAccess, isType, validLoginPassword, secureCookieFor
} from '../src/security.ts';
import { Algorithm, parseOptions, Version, hash as argon2Hash } from '@node-rs/argon2';

function legacyScrypt(password: string) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}

test('new password hashes use Argon2id with the approved PHC parameters', async () => {
  const password = 'strong-demo-password';
  const a = await hashPasswordAsync(password);
  const b = hashPassword(password);
  assert.match(a, /^\$argon2id\$v=19\$/);
  assert.notEqual(a, b);
  assert.ok(isArgon2idHash(a));
  assert.ok(await verifyPasswordAsync(password, a));
  assert.ok(verifyPassword(password, b));
  assert.equal(await verifyPasswordAsync('wrong', a), false);
  assert.equal(verifyPassword('wrong', b), false);
  assert.equal(needsPasswordRehash(a), false);
  assert.equal(needsPasswordRehash(b), false);
  const parsed = parseOptions(a);
  assert.equal(parsed.algorithm, Algorithm.Argon2id);
  assert.equal(parsed.version, Version.V0x13);
  assert.equal(parsed.memoryCost, ARGON2_POLICY.memoryCost);
  assert.equal(parsed.timeCost, ARGON2_POLICY.timeCost);
  assert.equal(parsed.parallelism, ARGON2_POLICY.parallelism);
  assert.equal(parsed.outputLen, ARGON2_POLICY.outputLen);
  assert.ok(parsed.saltLen >= 16);
});

test('legacy scrypt hashes verify and are marked for automatic Argon2id migration', async () => {
  const password = 'legacy-password-for-migration';
  const stored = legacyScrypt(password);
  assert.ok(verifyPassword(password, stored));
  assert.ok(await verifyPasswordAsync(password, stored));
  assert.equal(verifyPassword('wrong', stored), false);
  assert.equal(await verifyPasswordAsync('wrong', stored), false);
  assert.equal(needsPasswordRehash(stored), true);
  const upgraded = await hashPasswordAsync(password);
  assert.ok(isArgon2idHash(upgraded));
  assert.ok(await verifyPasswordAsync(password, upgraded));
  assert.equal(needsPasswordRehash(upgraded), false);
});

test('rehash policy preserves stronger Argon2id parameters and upgrades weaker ones', async () => {
  const stronger = await argon2Hash('strong-policy-password', {
    algorithm: Algorithm.Argon2id, version: Version.V0x13,
    memoryCost: 32768, timeCost: 3, parallelism: 1, outputLen: 32
  });
  const weaker = await argon2Hash('weak-policy-password', {
    algorithm: Algorithm.Argon2id, version: Version.V0x13,
    memoryCost: 8192, timeCost: 1, parallelism: 1, outputLen: 16
  });
  assert.equal(needsPasswordRehash(stronger), false);
  assert.equal(needsPasswordRehash(weaker), true);
});

test('malformed hashes and unsupported Argon2 variants fail closed', async () => {
  for (const stored of ['', 'invalid', 'salt:bad', '$argon2i$not-a-valid-hash', '$argon2d$not-a-valid-hash']) {
    assert.equal(verifyPassword('password', stored), false);
    assert.equal(await verifyPasswordAsync('password', stored), false);
    assert.equal(needsPasswordRehash(stored), true);
  }
});

test('sessions use unpredictable 256-bit tokens and store hashes', () => {
  const a = newToken(), b = newToken();
  assert.match(a, /^[a-f0-9]{64}$/);
  assert.notEqual(a, b);
  assert.notEqual(a, tokenHash(a));
  assert.equal(tokenHash(a), tokenHash(a));
});

test('validation rejects malformed email, weak passwords, unsafe links and invalid types', () => {
  assert.ok(validEmail('a@example.com'));
  assert.ok(!validEmail('bad'));
  assert.ok(!validPassword('weak'));
  assert.ok(validPassword('123456789012'));
  assert.ok(safeUrl('https://example.com'));
  assert.ok(!safeUrl('javascript:alert(1)'));
  assert.ok(!safeUrl('data:text/html,test'));
  assert.ok(isType('projects'));
  assert.ok(!isType('users'));
  assert.equal(slugify(' Hello, World! '), 'hello-world');
});

test('role separation', () => {
  assert.ok(canAccess('admin', 'admin'));
  assert.ok(!canAccess('user', 'admin'));
  assert.ok(!canAccess('admin', 'user'));
});

test('passwords are opaque, including boundary whitespace', async () => {
  const password = '  long password  ';
  assert.ok(validLoginPassword(password));
  assert.ok(validPassword(password));
  const hash = await hashPasswordAsync(password);
  assert.ok(await verifyPasswordAsync(password, hash));
  assert.equal(await verifyPasswordAsync(password.trim(), hash), false);
  assert.equal(validLoginPassword(''), false);
  assert.equal(validLoginPassword(123), false);
});

test('cookie policy permits local HTTP but requires HTTPS for non-loopback', () => {
  assert.equal(secureCookieFor('http://localhost:3000', 'false'), false);
  assert.equal(secureCookieFor('http://127.0.0.1:3000'), false);
  assert.equal(secureCookieFor('https://portfolio.example', 'false'), true);
  assert.throws(() => secureCookieFor('http://portfolio.example', 'false'), /requires HTTPS/);
  assert.throws(() => secureCookieFor('http://localhost:3000/'), /exact/);
  assert.throws(() => secureCookieFor('http://localhost:3000', 'true'), /requires an HTTPS/);
});
