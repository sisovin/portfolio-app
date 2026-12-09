// Use ONLY against a disposable local database; creates and deletes test content and creates one test user/message.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { Algorithm, Version, hash } from '@node-rs/argon2';
const base=process.env.SMOKE_BASE||'http://localhost:3000';
if(!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base))throw new Error('Smoke test is restricted to a local HTTP server.');
if(process.env.SMOKE_ALLOW_WRITE!=='yes')throw new Error('Set SMOKE_ALLOW_WRITE=yes only for a disposable test database.');
if(!process.env.ADMIN_EMAIL||!process.env.ADMIN_PASSWORD)throw new Error('Supply test admin credentials via environment variables.');
let admin='',user='';
async function req(path,{method='GET',body,session='',expected=200,origin=base}={}){const res=await fetch(base+'/api'+path,{method,headers:{'Content-Type':'application/json',Origin:origin,...(session?{Cookie:session}:{})},...(body?{body:JSON.stringify(body)}:{})});const data=await res.json();assert.equal(res.status,expected,`${method} ${path}: ${JSON.stringify(data)}`);return {data,cookie:res.headers.get('set-cookie')?.split(';')[0]||''};}
const suffix=Date.now();let id;
const persistMarker=process.env.SMOKE_PERSIST_MARKER||`m35-${suffix}`;
const persistSlug=`persist-${suffix}`;
const userEmail=`smoke-${suffix}@example.invalid`;
const userPassword='Unique-Smoke-Test-Password-123';
const db=new DatabaseSync(process.env.DATABASE_PATH);
try{
 const userHash=await hash(userPassword,{algorithm:Algorithm.Argon2id,version:Version.V0x13,memoryCost:19456,timeCost:2,parallelism:1,outputLen:32});
 db.prepare("INSERT INTO users(name,email,password,role,account_status,email_verified_at) VALUES(?,?,?,'user','active',?)")
   .run('Smoke Test',userEmail,userHash,new Date().toISOString());
 await req('/health');await req('/admin/dashboard',{expected:401});
 const a=await req('/auth/login/admin',{method:'POST',body:{email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD},expected:201});admin=a.cookie;assert.ok(admin);assert.equal(a.data.user.role,'admin');
 const adminHash=db.prepare("SELECT password FROM users WHERE email=? COLLATE NOCASE").get(process.env.ADMIN_EMAIL);assert.ok(adminHash.password.startsWith('$argon2id$'));
 const u=await req('/auth/login/user',{method:'POST',body:{email:userEmail,password:userPassword},expected:201});user=u.cookie;assert.ok(user);assert.equal(u.data.user.role,'user');
 const pending=await req('/auth/register',{method:'POST',body:{name:'Pending Smoke',email:`pending-${suffix}@example.invalid`,password:'Unique-Pending-Smoke-Password-123'},expected:201});
 assert.equal(pending.data.verificationRequired,true);assert.equal(pending.data.delivery,'not_configured');assert.equal(pending.cookie,'');
 await req('/auth/login/user',{method:'POST',body:{email:`pending-${suffix}@example.invalid`,password:'Unique-Pending-Smoke-Password-123'},expected:401});
 const recovery=await req('/auth/password/forgot',{method:'POST',body:{email:userEmail},expected:201});assert.match(recovery.data.message,/If an active account matches/);
 await req('/admin/items',{session:user,expected:403});await req('/me/bookmarks',{session:admin,expected:403});
 const item={type:'projects',slug:`smoke-${suffix}`,title:'Smoke project',summary:'Test content',body:'Test body',tags:['Test'],label:'Test',date:'',url:'',image:'',published:false,sortOrder:9999};
 const created=await req('/admin/items',{method:'POST',body:item,session:admin,expected:201});id=created.data.id;
 await req('/public/items/projects/'+item.slug,{expected:404});const transition=async(action,expected=201)=>{const list=(await req('/admin/items',{session:admin})).data;return req('/admin/items/'+id+'/transition',{method:'POST',body:{action,revision:list.find(i=>i.id===id).revision},session:admin,expected})};await transition('publish',409);await transition('submit');await transition('publish');await req('/public/items/projects/'+item.slug);
 const {default:sharp}=await import('sharp');const png=(await sharp({create:{width:8,height:8,channels:3,background:'orange'}}).png().toBuffer()).toString('base64');const m=(await req('/admin/media',{method:'POST',body:{name:'smoke.png',alt:'Smoke test pixel',base64:png},session:admin,expected:201})).data;assert.equal((await fetch(base+m.url)).status,404);const image=await fetch(base+m.url,{headers:{Cookie:admin}});assert.equal(image.headers.get('content-type'),'image/png');assert.equal((await sharp(Buffer.from(await image.arrayBuffer())).metadata()).width,8);const current=(await req('/admin/items',{session:admin})).data.find(i=>i.id===id);await req('/admin/items/'+id,{method:'PUT',body:{...item,revision:current.revision,title:'Revised smoke',image:m.url},session:admin});assert.equal((await req('/public/items/projects/'+item.slug)).data.title,item.title);await req('/admin/media/'+m.id,{method:'DELETE',session:admin,expected:409});await transition('submit');await transition('publish');assert.equal((await req('/public/items/projects/'+item.slug)).data.title,'Revised smoke');assert.equal((await fetch(base+m.url)).status,200);const home=(await req('/admin/home',{session:admin})).data;await req('/admin/home',{method:'PUT',body:{...home,ctaTitle:'Smoke CTA',featuredIds:[id]},session:admin});assert.equal((await req('/public/portfolio')).data.home.ctaTitle,'Smoke CTA');await req('/admin/home',{method:'PUT',body:home,session:admin});await req('/admin/events',{session:admin});
 await req('/me/bookmarks/'+id,{method:'POST',session:user,expected:201});assert.ok((await req('/me/bookmarks',{session:user})).data.some(i=>i.id===id));
 await req('/me/bookmarks/'+id,{method:'DELETE',session:user});assert.ok(!(await req('/me/bookmarks',{session:user})).data.some(i=>i.id===id));
 await req('/public/contact',{method:'POST',body:{name:'Smoke test',email:'smoke@example.invalid',subject:`Smoke ${suffix}`,message:'Temporary smoke test message.'},expected:201});assert.ok((await req('/admin/messages',{session:admin})).data.some(m=>m.subject===`Smoke ${suffix}`));
 await req('/admin/items/'+id,{method:'PUT',body:item,session:admin,origin:'https://untrusted.example',expected:403});
 const persistBase={type:'projects',slug:persistSlug,title:`Persistence ${persistMarker}`,summary:'Restart persistence validation item.',body:'## Restart persistence\n\nDraft, review and publish state survived pre-restart validation.',tags:['M3.5','Persistence'],label:`Category ${persistMarker}`,date:'',url:'',image:'',published:false,sortOrder:9000};
 const persistCreated=await req('/admin/items',{method:'POST',body:persistBase,session:admin,expected:201});
 const persistId=persistCreated.data.id;
 const persistTransition=async(action,expected=201)=>{const list=(await req('/admin/items',{session:admin})).data;return req('/admin/items/'+persistId+'/transition',{method:'POST',body:{action,revision:list.find(i=>i.id===persistId).revision},session:admin,expected})};
 await persistTransition('submit');
 await persistTransition('publish');
 const persistMedia=(await req('/admin/media',{method:'POST',body:{name:`persist-${suffix}.png`,alt:`Persistence marker ${persistMarker}`,base64:png},session:admin,expected:201})).data;
 const persistCurrent=(await req('/admin/items',{session:admin})).data.find(i=>i.id===persistId);
 await req('/admin/items/'+persistId,{method:'PUT',body:{...persistBase,revision:persistCurrent.revision,image:persistMedia.url,body:`## Restart persistence\n\n![Persistence marker](${persistMedia.url})`},session:admin});
 await persistTransition('submit');
 await persistTransition('publish');
 const persistHome=(await req('/admin/home',{session:admin})).data;
 await req('/admin/home',{method:'PUT',body:{...persistHome,ctaTitle:`Persistence ${persistMarker}`,featuredIds:[...new Set([persistId,...persistHome.featuredIds])]},session:admin});
 assert.equal((await req('/public/items/projects/'+persistSlug)).data.title,`Persistence ${persistMarker}`);
 assert.equal((await fetch(base+persistMedia.url)).status,200);
 await req('/auth/logout',{method:'POST',session:user,expected:201});await req('/me/bookmarks',{session:user,expected:401});
 console.log('PASS: health, authentication, roles, draft visibility, revision publishing, media, homepage, bookmarks, inbox, origin checks, logout, and restart-persistence fixture creation.');
}finally{if(id&&admin){const entry=(await req('/admin/items',{session:admin})).data.find(i=>i.id===id);if(entry?.published)await req('/admin/items/'+id+'/transition',{method:'POST',body:{action:'unpublish',revision:entry.revision},session:admin,expected:201});const latest=(await req('/admin/items',{session:admin})).data.find(i=>i.id===id);await req('/admin/items/'+id,{method:'DELETE',session:admin,body:{revision:latest.revision}});}if(admin)await req('/auth/logout',{method:'POST',session:admin,expected:201});db.close();}
