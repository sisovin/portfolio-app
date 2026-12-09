// Disposable local CMS integration smoke test. Leaves one published project, one published article,
// its referenced image, and homepage configuration in the test database for verify-restart.mjs.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {Algorithm,Version,hash} from '@node-rs/argon2';
import sharp from 'sharp';

const base=process.env.SMOKE_BASE||'http://localhost:3000';
const trustedOrigin=process.env.SMOKE_ORIGIN||base;
if(!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base))throw Error('Smoke test is restricted to a local HTTP server.');
if(process.env.SMOKE_ALLOW_WRITE!=='yes')throw Error('Set SMOKE_ALLOW_WRITE=yes only for a disposable test database.');
if(!process.env.ADMIN_EMAIL||!process.env.ADMIN_PASSWORD||!process.env.DATABASE_PATH)throw Error('Supply disposable database and test admin credentials.');
const suffix=Date.now(),projectSlug='cms-smoke-'+suffix,blogSlug='cms-blog-smoke-'+suffix,unpublishSlug='cms-blog-unpublish-'+suffix;
const userEmail='cms-smoke-user-'+suffix+'@example.invalid',userPassword='Unique-CMS-Smoke-Password-123';
const db=new DatabaseSync(process.env.DATABASE_PATH);
let admin='',user='',projectId,media;
async function req(path,{method='GET',body,session='',expected=200,origin:requestOrigin=trustedOrigin}={}){
 const res=await fetch(base+'/api'+path,{method,headers:{'Content-Type':'application/json',Origin:requestOrigin,...(session?{Cookie:session}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
 const data=await res.json().catch(()=>({message:'Expected JSON response'}));
 assert.equal(res.status,expected,`${method} ${path}: ${JSON.stringify(data)}`);
 return {data,cookie:res.headers.get('set-cookie')?.split(';')[0]||'',headers:res.headers};
}
const adminItems=async()=> (await req('/admin/items',{session:admin})).data;
const revision=async id=>{const row=(await adminItems()).find(x=>x.id===id);assert.ok(row,'CMS record missing');return row.revision;};
const transition=async(id,action,expected=201)=>req('/admin/items/'+id+'/transition',{method:'POST',body:{action,revision:await revision(id)},session:admin,expected});
async function upload(name,alt,color){
 const bytes=await sharp({create:{width:12,height:9,channels:3,background:color}}).png().toBuffer();
 return (await req('/admin/media',{method:'POST',body:{name,alt,base64:bytes.toString('base64')},session:admin,expected:201})).data;
}
try{
 const userHash=await hash(userPassword,{algorithm:Algorithm.Argon2id,version:Version.V0x13,memoryCost:19456,timeCost:2,parallelism:1,outputLen:32});
 db.prepare("INSERT INTO users(name,email,password,role,account_status,email_verified_at) VALUES(?,?,?,'user','active',?)").run('CMS Smoke User',userEmail,userHash,new Date().toISOString());

 await req('/health');
 await req('/admin/dashboard',{expected:401});
 const a=await req('/auth/login/admin',{method:'POST',body:{email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD},expected:201});
 admin=a.cookie;assert.ok(admin);assert.equal(a.data.user.role,'admin');
 assert.ok(db.prepare("SELECT password FROM users WHERE email=? COLLATE NOCASE").get(process.env.ADMIN_EMAIL).password.startsWith('$argon2id$'));
 const u=await req('/auth/login/user',{method:'POST',body:{email:userEmail,password:userPassword},expected:201});
 user=u.cookie;assert.ok(user);assert.equal(u.data.user.role,'user');
 await req('/admin/items',{session:user,expected:403});
 await req('/me/bookmarks',{session:admin,expected:403});
 const pendingEmail='cms-pending-'+suffix+'@example.invalid';
 const pending=await req('/auth/register',{method:'POST',body:{name:'Pending CMS User',email:pendingEmail,password:'Unique-Pending-CMS-Password-123'},expected:201});
 assert.equal(pending.data.verificationRequired,true);assert.equal(pending.data.delivery,'not_configured');assert.equal(pending.cookie,'');
 await req('/auth/login/user',{method:'POST',body:{email:pendingEmail,password:'Unique-Pending-CMS-Password-123'},expected:401});
 const recovery=await req('/auth/password/forgot',{method:'POST',body:{email:userEmail},expected:201});
 assert.match(recovery.data.message,/If an active account matches/);

 // Media library: real PNG bytes, alt-text update, private access, and orphan deletion.
 media=await upload('cms-smoke.png','Initial test alt text','#f97316');
 assert.match(media.id,/^[a-f0-9]{64}$/);assert.equal(media.mime,'image/png');
 assert.equal((await fetch(base+media.url)).status,404);
 const privateImage=await fetch(base+media.url,{headers:{Cookie:admin}});
 assert.equal(privateImage.status,200);assert.equal(privateImage.headers.get('content-type'),'image/png');
 assert.equal((await sharp(Buffer.from(await privateImage.arrayBuffer())).metadata()).width,12);
 await req('/admin/media/'+media.id,{method:'PUT',body:{alt:'Updated CMS image alternative text'},session:admin});
 assert.equal((await req('/admin/media',{session:admin})).data.find(x=>x.id===media.id).alt,'Updated CMS image alternative text');

 // Project CRUD, Markdown rich-text persistence, review workflow, and publication.
 const project={type:'projects',slug:projectSlug,title:'CMS acceptance project',summary:'CMS integration test',body:'## Rich text\n**Bold content**\n![CMS image]('+media.url+')',tags:['cms','acceptance'],label:'M3.5 CMS Acceptance',date:'',url:'',image:media.url,published:false,sortOrder:9998};
 const created=await req('/admin/items',{method:'POST',body:project,session:admin,expected:201});projectId=created.data.id;
 const hiddenProject=await req('/public/items/projects/'+projectSlug,{expected:404});assert.equal(hiddenProject.data.message,'Not found');
 assert.equal((await fetch(base+media.url)).status,404);
 await transition(projectId,'publish',409); // review approval cannot be skipped
 await transition(projectId,'submit');
 const inReview=(await adminItems()).find(x=>x.id===projectId);assert.equal(inReview.workflow,'review');
 await transition(projectId,'return');
 assert.equal((await adminItems()).find(x=>x.id===projectId).workflow,'draft');
 await transition(projectId,'submit');
 await transition(projectId,'publish');
 let published=(await req('/public/items/projects/'+projectSlug)).data;
 assert.equal(published.title,project.title);assert.equal(published.image,media.url);
 assert.equal((await fetch(base+media.url)).status,200);
 assert.match(published.body,/\*\*Bold content\*\*/);

 // Editing a published item creates a private revision; the live version is unchanged until approval.
 const revised={...published,title:'CMS acceptance project revised',summary:'Revised content stays private until approved',body:'## Revised\n**Edited rich text**\n![CMS image]('+media.url+')',revision:await revision(projectId)};
 await req('/admin/items/'+projectId,{method:'PUT',body:revised,session:admin});
 assert.equal((await req('/public/items/projects/'+projectSlug)).data.title,project.title);
 assert.equal((await adminItems()).find(x=>x.id===projectId).workflow,'draft');
 await transition(projectId,'submit');
 assert.equal((await req('/public/items/projects/'+projectSlug)).data.title,project.title);
 await transition(projectId,'publish');
 published=(await req('/public/items/projects/'+projectSlug)).data;
 assert.equal(published.title,revised.title);assert.match(published.body,/Edited rich text/);
 await req('/admin/media/'+media.id,{method:'DELETE',session:admin,expected:409});

 // Blog lifecycle: create, publish, unpublish, then delete.
 const blog={type:'blog',slug:blogSlug,title:'CMS acceptance article',summary:'Blog workflow test',body:'## Article\nA published article.',tags:['cms'],label:'Engineering',date:'',url:'',image:'',published:false,sortOrder:9997};
 const article=(await req('/admin/items',{method:'POST',body:blog,session:admin,expected:201})).data;
 await transition(article.id,'submit');await transition(article.id,'publish');
 assert.equal((await req('/public/items/blog/'+blogSlug)).data.title,blog.title);
 const unpublishBlog={...blog,slug:unpublishSlug,title:'Unpublish and delete article',sortOrder:9995};
 const removableArticle=(await req('/admin/items',{method:'POST',body:unpublishBlog,session:admin,expected:201})).data;
 await transition(removableArticle.id,'submit');await transition(removableArticle.id,'publish');
 await transition(removableArticle.id,'unpublish');
 await req('/public/items/blog/'+unpublishSlug,{expected:404});
 await req('/admin/items/'+removableArticle.id,{method:'DELETE',body:{revision:await revision(removableArticle.id)},session:admin});
 assert.ok(!(await adminItems()).some(x=>x.id===removableArticle.id));

 // Draft deletion and revision protection.
 const disposable={...project,slug:projectSlug+'-delete',title:'Disposable draft',image:'',body:'Delete test',sortOrder:9996};
 const doomed=(await req('/admin/items',{method:'POST',body:disposable,session:admin,expected:201})).data;
 await req('/admin/items/'+doomed.id,{method:'DELETE',body:{revision:await revision(doomed.id)-1},session:admin,expected:409});
 await req('/admin/items/'+doomed.id,{method:'DELETE',body:{revision:await revision(doomed.id)},session:admin});
 assert.ok(!(await adminItems()).some(x=>x.id===doomed.id));

 // Dynamic homepage config, featured project integrity, and validation.
 const home=(await req('/admin/home',{session:admin})).data;
 const configured={...home,ctaTitle:'CMS persistence CTA',ctaText:'Saved by the M3.5 acceptance suite.',featuredIds:[projectId],projectLimit:1,sections:home.sections.map(s=>({...s,enabled:s.id==='stats'?false:s.enabled}))};
 await req('/admin/home',{method:'PUT',body:configured,session:admin});
 const publicPortfolio=(await req('/public/portfolio')).data;
 assert.equal(publicPortfolio.home.ctaTitle,configured.ctaTitle);
 assert.deepEqual(publicPortfolio.home.featuredIds,[projectId]);
 await req('/admin/home',{method:'PUT',body:{...configured,sections:configured.sections.map(s=>s.id==='hero'?{...s,enabled:false}:s)},session:admin,expected:400});

 // Upload validation and media orphan CRUD.
 const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>').toString('base64');
 await req('/admin/media',{method:'POST',body:{name:'not-an-image.svg',alt:'bad',base64:svg},session:admin,expected:400});
 const orphan=await upload('cms-orphan.png','Orphan image','#16a34a');
 assert.notEqual(orphan.id,media.id);
 await req('/admin/media/'+orphan.id,{method:'PUT',body:{alt:'Orphan updated'},session:admin});
 assert.equal((await req('/admin/media',{session:admin})).data.find(x=>x.id===orphan.id).alt,'Orphan updated');
 await req('/admin/media/'+orphan.id,{method:'DELETE',session:admin});
 assert.equal((await fetch(base+orphan.url)).status,404);

 // User bookmarks, inbox, origin protection and logout.
 await req('/me/bookmarks/'+projectId,{method:'POST',session:user,expected:201});
 assert.ok((await req('/me/bookmarks',{session:user})).data.some(x=>x.id===projectId));
 await req('/me/bookmarks/'+projectId,{method:'DELETE',session:user});
 assert.ok(!(await req('/me/bookmarks',{session:user})).data.some(x=>x.id===projectId));
 await req('/public/contact',{method:'POST',body:{name:'CMS Smoke',email:'cms-smoke@example.invalid',subject:'CMS Smoke '+suffix,message:'Temporary integration acceptance message.'},expected:201});
 assert.ok((await req('/admin/messages',{session:admin})).data.some(x=>x.subject==='CMS Smoke '+suffix));
 await req('/admin/items',{method:'POST',body:project,session:admin,origin:'https://untrusted.example',expected:403});
 await req('/auth/logout',{method:'POST',session:user,expected:201});
 await req('/auth/logout',{method:'POST',session:admin,expected:201});
 assert.equal((await req('/auth/me')).data.user,null);
 console.log('PASS: M3.5 CMS integration — rich-text create/edit/save, project CRUD, blog lifecycle, media upload/preview/retrieval/alt/delete security, publishing integrity, homepage configuration, roles, inbox and persistence fixtures.');
 console.log(JSON.stringify({projectSlug,blogSlug,mediaId:media.id,projectId,homeCta:configured.ctaTitle}));
}finally{db.close();}
