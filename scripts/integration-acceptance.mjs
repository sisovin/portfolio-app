// M3.7 cross-module integration acceptance. Run only against the disposable DB created by accept-local.ps1.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {dirname,resolve} from 'node:path';

const base=process.env.SMOKE_BASE;
const origin=process.env.SMOKE_ORIGIN||base;
const dbPath=process.env.DATABASE_PATH;
assert.match(base||'',/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,'Integration suite is localhost-only.');
assert.equal(process.env.SMOKE_ALLOW_WRITE,'yes','Explicit disposable-database write guard is required.');
assert.ok(dbPath,'DATABASE_PATH is required.');
assert.ok(process.env.ADMIN_EMAIL&&process.env.ADMIN_PASSWORD,'Disposable admin credentials are required.');

const db=new DatabaseSync(dbPath,{readOnly:true});
const checks=[];
const request=async(path,{method='GET',body,session='',expected=200}={})=>{
 const response=await fetch(base+'/api'+path,{method,headers:{Origin:origin,'Content-Type':'application/json',...(session?{Cookie:session}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const data=await response.json().catch(()=>({}));
 assert.equal(response.status,expected,`${method} ${path}: ${JSON.stringify(data)}`);
 return {data,response};
};
const adminGet=async path=>(await request(path,{session:adminCookie})).data;
let adminCookie='',userCookie='';
try{
 assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok','SQLite quick_check');
 assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0,'SQLite foreign_key_check');
 const tableCount=db.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'").get().n;
 assert.ok(tableCount>0,'Database schema is empty');
 checks.push('SQLite integrity, foreign keys and schema');

 const health=(await request('/health')).data;
 assert.equal(health.status,'ok');
 const adminLogin=await request('/auth/login/admin',{method:'POST',body:{email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD},expected:201});
 adminCookie=adminLogin.response.headers.get('set-cookie')?.split(';')[0]||'';
 assert.ok(adminCookie,'Administrator session cookie missing');
 assert.equal(adminLogin.data.user?.role,'admin');
 const cookieHeader=adminLogin.response.headers.get('set-cookie')?.toLowerCase()||'';
 assert.ok(cookieHeader.includes('httponly'),'Administrator cookie must be HttpOnly');
 assert.ok(cookieHeader.includes('samesite=lax'),'Administrator cookie must use SameSite=Lax');
 const meAdmin=(await request('/auth/me',{session:adminCookie})).data;
 assert.equal(meAdmin.user?.role,'admin');
 checks.push('administrator authentication, session cookie and /auth/me');

 const projects=await adminGet('/admin/items');
 const project=projects.find(x=>x.type==='projects'&&x.slug.startsWith('cms-smoke-')&&x.published);
 const article=projects.find(x=>x.type==='blog'&&x.slug.startsWith('cms-blog-smoke-')&&x.published);
 assert.ok(project,'Published CMS integration project fixture missing');
 assert.ok(article,'Published blog integration fixture missing');
 assert.match(project.image,/^\/api\/public\/media\/[a-f0-9]{64}$/);
 const mediaId=project.image.split('/').at(-1);
 const mediaRow=db.prepare('SELECT id,mime,size,alt,data,normalized FROM cms_media WHERE id=?').get(mediaId);
 assert.ok(mediaRow,'Project-to-media foreign reference cannot be resolved');
 const imageBytes=Buffer.from(mediaRow.data);
 assert.equal(mediaRow.id,mediaId);
 assert.equal(mediaRow.mime,'image/png');
 assert.equal(mediaRow.normalized,1);
 assert.equal(imageBytes.length,mediaRow.size);
 assert.equal(createHash('sha256').update(imageBytes).digest('hex'),mediaId);
 const mediaResponse=await fetch(base+project.image);
 assert.equal(mediaResponse.status,200);
 assert.deepEqual(Buffer.from(await mediaResponse.arrayBuffer()),imageBytes);
 const publicProject=(await request('/public/items/projects/'+project.slug)).data;
 const publicArticle=(await request('/public/items/blog/'+article.slug)).data;
 assert.equal(publicProject.id,project.id);
 assert.equal(publicArticle.id,article.id);
 assert.equal(publicProject.image,project.image);
 checks.push('project, published blog, media metadata, content hash and public retrieval consistency');

 const homepage=(await request('/public/portfolio')).data.home;
 assert.equal(homepage.ctaTitle,'CMS persistence CTA');
 assert.ok(homepage.featuredIds.includes(project.id),'Homepage featured project must reference a published project');
 const homeAdmin=await adminGet('/admin/home');
 assert.deepEqual(homeAdmin.featuredIds,homepage.featuredIds);
 const events=await adminGet('/admin/events');
 assert.ok(events.some(x=>x.item_id===project.id&&x.action==='publish'),'Project publishing audit event missing');
 const mediaLibrary=await adminGet('/admin/media');
 assert.ok(mediaLibrary.some(x=>x.id===mediaId&&x.alt===mediaRow.alt));
 checks.push('homepage-to-project reference and publishing audit/media-library consistency');

 const users=await adminGet('/admin/users');
 const smokeUser=users.find(x=>/^cms-smoke-user-.*@example\.invalid$/.test(x.email));
 assert.ok(smokeUser,'CMS smoke user fixture missing from administrator user management');
 const userLogin=await request('/auth/login/user',{method:'POST',body:{email:smokeUser.email,password:'Unique-CMS-Smoke-Password-123'},expected:201});
 userCookie=userLogin.response.headers.get('set-cookie')?.split(';')[0]||'';
 assert.ok(userCookie,'User session cookie missing');
 assert.equal(userLogin.data.user?.role,'user');
 assert.equal((await request('/auth/me',{session:userCookie})).data.user?.role,'user');
 await request('/admin/items',{session:userCookie,expected:403});
 await request('/admin/users',{session:userCookie,expected:403});
 await request('/me/bookmarks',{session:adminCookie,expected:403});
 await request('/me/bookmarks/'+project.id,{method:'POST',session:userCookie,expected:201});
 assert.ok((await request('/me/bookmarks',{session:userCookie})).data.some(x=>x.id===project.id));
 await request('/me/bookmarks/'+project.id,{method:'DELETE',session:userCookie,expected:200});
 assert.ok(!(await request('/me/bookmarks',{session:userCookie})).data.some(x=>x.id===project.id));
 checks.push('user/admin portal separation, authorization boundaries and bookmark-to-project lifecycle');

 const messages=await adminGet('/admin/messages');
 assert.ok(messages.some(x=>x.subject.startsWith('CMS Smoke ')),'Contact form message missing from admin inbox');
 const adminLogout=await request('/auth/logout',{method:'POST',session:adminCookie,expected:201});
 const userLogout=await request('/auth/logout',{method:'POST',session:userCookie,expected:201});
 assert.equal((await request('/auth/me')).data.user,null);
 await request('/admin/items',{session:adminCookie,expected:401});
 await request('/me/bookmarks',{session:userCookie,expected:401});
 checks.push('contact-to-admin-inbox flow and logout/session revocation');

 const report={milestone:'M3.7',version:'0.3.7',status:'passed',checks,passed:checks.length,database:{integrity:'ok',foreignKeyViolations:0,tableCount},fixtures:{projectSlug:project.slug,blogSlug:article.slug,mediaId},completedAt:new Date().toISOString()};
 const evidence=process.env.ACCEPTANCE_EVIDENCE;
 if(evidence){const target=resolve(evidence,'integration-acceptance.json');mkdirSync(dirname(target),{recursive:true});writeFileSync(target,JSON.stringify(report,null,2)+'\n');}
 console.log(JSON.stringify(report,null,2));
 console.log(`PASS: M3.7 cross-module integration acceptance (${checks.length} groups).`);
}finally{
 db.close();
}
