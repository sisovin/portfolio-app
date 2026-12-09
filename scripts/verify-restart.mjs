// Run after a successful smoke test and actual backend restart, against disposable DB only.
import assert from 'node:assert/strict';
const base=process.env.SMOKE_BASE;
const marker=process.env.SMOKE_PERSIST_MARKER;
assert.match(base||'',/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/);assert.equal(process.env.SMOKE_ALLOW_WRITE,'yes');
assert.ok(marker,'Missing SMOKE_PERSIST_MARKER.');
const login=await fetch(base+'/api/auth/login/admin',{method:'POST',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify({email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD})});assert.equal(login.status,201);const cookie=login.headers.get('set-cookie')?.split(';')[0];assert.ok(cookie);
for(const [path,predicate] of [['/admin/users',x=>x.email.startsWith('smoke-')],['/admin/messages',x=>x.subject.startsWith('Smoke ')]]){const r=await fetch(base+'/api'+path,{headers:{Cookie:cookie}});assert.equal(r.status,200);assert.ok((await r.json()).some(predicate),path+' missing persisted record');}
const itemRes=await fetch(base+'/api/admin/items',{headers:{Cookie:cookie}});assert.equal(itemRes.status,200);const items=await itemRes.json();const persisted=items.find(i=>i.type==='projects'&&i.title===`Persistence ${marker}`&&i.published===true&&i.workflow==='published');assert.ok(persisted,'Missing persisted published project fixture.');
const detail=await fetch(base+`/api/public/items/projects/${persisted.slug}`);assert.equal(detail.status,200,'Persisted project detail is not public after restart.');
const homeRes=await fetch(base+'/api/public/portfolio');assert.equal(homeRes.status,200);const home=await homeRes.json();assert.equal(home.home.ctaTitle,`Persistence ${marker}`,'Homepage CTA was not persisted across restart.');assert.ok(home.home.featuredIds.includes(persisted.id),'Featured project selection lost after restart.');
if(typeof persisted.image==='string'&&persisted.image.startsWith('/api/public/media/')){const mediaRes=await fetch(base+persisted.image);assert.equal(mediaRes.status,200,'Persisted media reference is unavailable after restart.');}
await fetch(base+'/api/auth/logout',{method:'POST',headers:{Cookie:cookie,Origin:base}});console.log('PASS: live API restart retained smoke account, inbox message, published CMS entry, media, and homepage configuration.');
