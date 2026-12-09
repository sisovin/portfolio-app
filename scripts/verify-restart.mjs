// Run after restarting the API against the restored disposable CMS acceptance database.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';

const base=process.env.SMOKE_BASE;
const origin=process.env.SMOKE_ORIGIN||base;
assert.match(base||'',/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/);
assert.equal(process.env.SMOKE_ALLOW_WRITE,'yes');
const db=new DatabaseSync(process.env.DATABASE_PATH,{readOnly:true});
let cookie='';
try{
 const login=await fetch(base+'/api/auth/login/admin',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify({email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD})});
 assert.equal(login.status,201);cookie=login.headers.get('set-cookie')?.split(';')[0]||'';assert.ok(cookie);
 const admin=async(path)=>{const r=await fetch(base+'/api'+path,{headers:{Cookie:cookie}});assert.equal(r.status,200,path);return r.json();};
 const userRows=await admin('/admin/users');assert.ok(userRows.some(x=>x.email.startsWith('cms-smoke-user-')),'smoke user did not survive database restore');
 const messages=await admin('/admin/messages');assert.ok(messages.some(x=>x.subject.startsWith('CMS Smoke ')),'CMS smoke inbox message did not survive database restore');
 const projects=await admin('/admin/items');
 const project=projects.find(x=>x.type==='projects'&&x.slug.startsWith('cms-smoke-')&&x.published);
 const article=projects.find(x=>x.type==='blog'&&x.slug.startsWith('cms-blog-smoke-')&&x.published);
 assert.ok(project,'published CMS project did not survive restart');
 assert.ok(article,'published CMS blog article did not survive restart');
 assert.match(project.image,/^\/api\/public\/media\/[a-f0-9]{64}$/);
 const mediaId=project.image.split('/').at(-1);
 const stored=db.prepare('SELECT id,name,mime,size,alt,data,normalized FROM cms_media WHERE id=?').get(mediaId);
 assert.ok(stored,'referenced media BLOB missing from restored database');
 assert.equal(stored.id,mediaId);assert.equal(stored.mime,'image/png');assert.equal(stored.normalized,1);
 const bytes=Buffer.from(stored.data);
 assert.equal(bytes.length,stored.size);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),mediaId,'media content hash mismatch');
 assert.equal(stored.alt,'Updated CMS image alternative text');
 const media=await fetch(base+project.image);assert.equal(media.status,200);assert.equal(media.headers.get('content-type'),'image/png');
 const imageBytes=Buffer.from(await media.arrayBuffer());assert.deepEqual(imageBytes,bytes,'public media bytes differ from the persisted SQLite BLOB');
 const publicProject=await fetch(base+'/api/public/items/projects/'+project.slug);assert.equal(publicProject.status,200);
 assert.equal((await publicProject.json()).title,'CMS acceptance project revised');
 const publicBlog=await fetch(base+'/api/public/items/blog/'+article.slug);assert.equal(publicBlog.status,200);
 assert.equal((await publicBlog.json()).title,'CMS acceptance article');
 const browserProject=projects.find(x=>x.type==='projects'&&x.slug.startsWith('browser-')&&x.published);
  assert.ok(browserProject,'published browser acceptance project did not survive database restore');
  const portfolio=await fetch(base+'/api/public/portfolio');assert.equal(portfolio.status,200);
  const data=await portfolio.json();
  // The live browser suite deliberately updates the homepage after the CMS smoke fixture.
  // Verify the final UI-authored state rather than the earlier smoke-test seed values.
  assert.equal(data.home.ctaTitle,'Browser CTA');
  assert.ok(data.home.featuredIds.includes(project.id),'CMS smoke featured project was lost after browser testing');
  assert.ok(data.home.featuredIds.includes(browserProject.id),'browser-created featured project was lost after browser testing');
 const events=await admin('/admin/events');
 assert.ok(events.some(x=>x.item_id===project.id&&x.action==='publish'),'publishing event did not survive database restore');
 const library=await admin('/admin/media');
 assert.ok(library.some(x=>x.id===mediaId&&x.alt==='Updated CMS image alternative text'));
 await fetch(base+'/api/auth/logout',{method:'POST',headers:{Cookie:cookie,Origin:base}});
 console.log('PASS: restored database retains CMS project and article, publishing events, homepage settings, media metadata and exact image BLOB bytes; public project, blog and image endpoints work after API restart.');
}finally{db.close();}
