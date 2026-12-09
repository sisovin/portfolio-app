import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const vercel = JSON.parse(read('apps/web/vercel.json'));
assert.equal(vercel.framework, 'nextjs');
assert.match(vercel.installCommand, /npm ci/);
assert.match(vercel.buildCommand, /@portfolio\/web/);

const render = read('render.yaml');
for (const expected of [
  'runtime: docker',
  'healthCheckPath: /api/health',
  'mountPath: /var/data',
  'DATABASE_PATH',
  '/var/data/portfolio.sqlite',
  'autoDeployTrigger: off',
  'numInstances: 1'
]) assert.ok(render.includes(expected), 'render.yaml missing ' + expected);

const docker = read('apps/api/Dockerfile');
for (const expected of ['node:22.16.0-bookworm-slim', 'npm ci', 'npm run build -w @portfolio/api', 'gosu node']) {
  if (expected === 'gosu node') continue; // Runtime privilege drop is performed by the entrypoint.
  assert.ok(docker.includes(expected), 'API Dockerfile missing ' + expected);
}
assert.ok(read('apps/api/docker-entrypoint.sh').includes('exec gosu node node apps/api/dist/main.js'));
assert.ok(existsSync(new URL('../DEPLOYMENT.md', import.meta.url)));
console.log('PASS: Vercel, Render, persistent-volume and API container configuration invariants.');
