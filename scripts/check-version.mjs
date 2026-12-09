import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const readJson = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const {version} = readJson('../package.json');
assert.match(version, /^\d+\.\d+\.\d+$/);
const lock = readJson('../package-lock.json');
assert.equal(lock.version, version, 'Lockfile version');
for (const workspace of ['', 'apps/api', 'apps/web']) {
  if (workspace) assert.equal(readJson('../' + workspace + '/package.json').version, version, workspace);
  assert.equal(lock.packages[workspace].version, version, 'Lockfile entry: ' + (workspace || 'root'));
}
console.log('PASS: root, API, web and lockfile versions agree at ' + version);
