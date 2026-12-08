// Run after restarting the API on a restored copy of the disposable smoke database.
import assert from 'node:assert/strict';
const base=process.env.SMOKE_BASE;
assert.match(base||'',/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/);assert.equal(process.env.SMOKE_ALLOW_WRITE,'yes');
const login=await fetch(base+'/api/auth/login/admin',{method:'POST',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify({email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD})});assert.equal(login.status,201);const cookie=login.headers.get('set-cookie')?.split(';')[0];assert.ok(cookie);
for(const [path,predicate] of [['/admin/users',x=>x.email.startsWith('smoke-')],['/admin/messages',x=>x.subject.startsWith('Smoke ')]]){const r=await fetch(base+'/api'+path,{headers:{Cookie:cookie}});assert.equal(r.status,200);assert.ok((await r.json()).some(predicate),path+' missing persisted record');}
await fetch(base+'/api/auth/logout',{method:'POST',headers:{Cookie:cookie,Origin:base}});console.log('PASS: the live API on the restored database retained the smoke account and inbox message.');
