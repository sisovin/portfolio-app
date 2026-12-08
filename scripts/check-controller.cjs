// Direct controller security acceptance using a disposable SQLite database.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomBytes,scryptSync}=require('node:crypto');
const ts=require(process.env.TYPESCRIPT_PATH||'typescript');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'portfolio-controller-'));
process.env.DATABASE_PATH=path.join(dir,'test.sqlite');
process.env.ADMIN_EMAIL='admin@example.invalid';
process.env.ADMIN_PASSWORD='  Test admin password  ';
process.env.APP_ORIGIN='http://localhost:3000';
process.env.COOKIE_SECURE='false';
delete process.env.RESEND_API_KEY;delete process.env.EMAIL_FROM;
const modules=new Map();
const decorator=()=>()=>{};
class HttpException extends Error{constructor(message,status){super(message);this.status=status;}}
function load(file){
 file=path.resolve(file);if(!file.endsWith('.ts'))file+='.ts';if(modules.has(file))return modules.get(file);
 const m={exports:{}};
 const src=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,experimentalDecorators:true,emitDecoratorMetadata:true,esModuleInterop:true}}).outputText;
 const req=s=>{
  if(s==='@nestjs/common')return new Proxy({HttpException},{get:(o,k)=>o[k]||decorator});
  if(s==='@nestjs/core'||s==='reflect-metadata'||s==='dotenv/config')return {};
  if(s.endsWith('.json'))return require(path.resolve(path.dirname(file),s));
  if(s.startsWith('.'))return load(path.join(path.dirname(file),s));
  return require(s);
 };
 new Function('require','module','exports',src)(req,m,m.exports);modules.set(file,m.exports);return m.exports;
}
const req=(token='')=>({headers:{cookie:token?'portfolio_session='+token:'','user-agent':'M3.1 test'},ip:'127.0.0.1'});
const response=()=>({token:'',opts:null,cookie(name,value,opts){assert.equal(name,'portfolio_session');this.token=value;this.opts=opts;},clearCookie(){this.token='';}});
const status=(fn,n)=>assert.throws(fn,e=>e.status===n);
const statusAsync=async(fn,n)=>assert.rejects(fn,e=>e.status===n);
const passwordHash=()=>{const salt=randomBytes(16).toString('hex');return salt+':'+scryptSync('Legacy user password 123',salt,64).toString('hex');};
(async()=>{
 let service;
 try{
  const {Service,Api}=load('apps/api/src/main.ts');
  const {AuthController}=load('apps/api/src/auth-controller.ts');
  const {hashPassword,verifyPasswordAsync,isArgon2idHash}=load('apps/api/src/security.ts');
  const {resetAdminPassword}=load('apps/api/src/admin-recovery.ts');
  service=new Service();const api=new Api(service);const auth=new AuthController(service);
  let passed=0;const check=async(name,fn)=>{await fn();passed++;console.log('PASS:',name);};
  let adminToken='',userToken='',legacyToken='',adminEmail=process.env.ADMIN_EMAIL;
  const adminPassword=process.env.ADMIN_PASSWORD;
  await check('bootstrap administrator is Argon2id and authenticates only through the admin portal',async()=>{
   const row=service.db.prepare("SELECT password FROM users WHERE email=? COLLATE NOCASE AND role='admin'").get(adminEmail);
   assert.ok(isArgon2idHash(row.password));
   await statusAsync(()=>api.login('admin',{email:adminEmail,password:adminPassword.trim()},req(),response()),401);
   const res=response();const result=await api.login('admin',{email:adminEmail,password:adminPassword},req(),res);
   adminToken=res.token;assert.equal(result.user.role,'admin');assert.equal(res.opts.httpOnly,true);assert.equal(res.opts.sameSite,'lax');assert.equal(res.opts.secure,false);
   assert.equal(service.db.prepare('SELECT COUNT(*) n FROM auth_events WHERE event=\'password.login\'').get().n,1);
  });
  await check('registration creates a pending user without issuing a session or granting a role',async()=>{
   const email='pending@example.invalid',password='Pending-User-Password-123';
   const result=await auth.register(req(),{name:'Pending User',email,password,role:'admin'});
   assert.equal(result.verificationRequired,true);assert.equal(result.delivery,'not_configured');
   const user=service.db.prepare('SELECT role,account_status,password FROM users WHERE email=?').get(email);
   assert.equal(user.role,'user');assert.equal(user.account_status,'pending_verification');assert.ok(isArgon2idHash(user.password));
   await statusAsync(()=>api.login('user',{email,password},req(),response()),401);
   await statusAsync(()=>api.login('admin',{email,password},req(),response()),401);
  });
  await check('email verification and password recovery consume delivered tokens only once',async()=>{
   const email='verified@example.invalid',password='Verification-Test-Password',newPassword='Reset-Test-Password-123';
   const originalFetch=global.fetch;
   let token;
   process.env.RESEND_API_KEY='fixture-key';
   process.env.EMAIL_FROM='Fixture <hello@example.invalid>';
   global.fetch=async(url,options)=>{
    assert.equal(url,'https://api.resend.com/emails');
    const {to,text}=JSON.parse(options.body);
    assert.deepEqual(to,[email]);
    token=new URL(text.split('\n')[2]).searchParams.get('token');
    return new Response(null,{status:200});
   };
   try{
    const result=await auth.register(req(),{name:'Verified fixture',email,password});
    assert.equal(result.delivery,'sent');
    const verifyToken=token;
    assert.deepEqual(auth.confirmVerification(req(),{token:verifyToken}),{ok:true});
    status(()=>auth.confirmVerification(req(),{token:verifyToken}),400);
    const first=response(),second=response();
    for(const res of [first,second])await api.login('user',{email,password},req(),res);
    await auth.forgotPassword(req(),{email});
    assert.notEqual(token,verifyToken);
    await auth.resetPassword(req(first.token),{token,password:newPassword},response());
    await statusAsync(()=>auth.resetPassword(req(),{token,password:newPassword},response()),400);
    for(const res of [first,second])assert.equal(api.me(req(res.token)).user,null);
    await statusAsync(()=>api.login('user',{email,password},req(),response()),401);
    const fresh=response();
    await api.login('user',{email,password:newPassword},req(),fresh);
    assert.equal(api.me(req(fresh.token)).user.role,'user');
   }finally{
    global.fetch=originalFetch;
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
   }
  });
  const userPassword='  Test user password  ';
  service.db.prepare("INSERT INTO users(name,email,password,role,account_status,email_verified_at) VALUES(?,?,?,'user','active',?)")
   .run('Active User','user@example.invalid',hashPassword(userPassword),new Date().toISOString());
  await check('active user login, role isolation and session rotation',async()=>{
   const first=response();await api.login('user',{email:'user@example.invalid',password:userPassword},req(),first);userToken=first.token;
   status(()=>api.items(req(userToken)),403);status(()=>api.bookmarks(req(adminToken)),403);
   await statusAsync(()=>api.login('admin',{email:'user@example.invalid',password:userPassword},req(),response()),401);
   const second=response();await api.login('user',{email:'user@example.invalid',password:userPassword},req(userToken),second);
   assert.equal(api.me(req(userToken)).user,null);userToken=second.token;assert.equal(api.me(req(userToken)).user.role,'user');
  });
  await check('legacy scrypt password verifies and is upgraded atomically after successful login',async()=>{
   const legacyPassword='Legacy user password 123';
   service.db.prepare("INSERT INTO users(name,email,password,role,account_status,email_verified_at) VALUES(?,?,?,'user','active',?)")
    .run('Legacy User','legacy@example.invalid',passwordHash(),new Date().toISOString());
   const res=response();await api.login('user',{email:'legacy@example.invalid',password:legacyPassword},req(),res);legacyToken=res.token;
   const row=service.db.prepare("SELECT password FROM users WHERE email='legacy@example.invalid'").get();
   assert.ok(isArgon2idHash(row.password));assert.ok(await verifyPasswordAsync(legacyPassword,row.password));
   assert.ok(service.db.prepare("SELECT id FROM auth_events WHERE event='password.hash_upgraded'").get());
  });
  await check('eight failed passwords trigger a 15-minute lock and correct password remains blocked',async()=>{
   const good='Lockout-Test-Password-123';
   service.db.prepare("INSERT INTO users(name,email,password,role,account_status,email_verified_at) VALUES(?,?,?,'user','active',?)")
    .run('Locked User','locked@example.invalid',hashPassword(good),new Date().toISOString());
   for(let i=0;i<8;i++)await statusAsync(()=>api.login('user',{email:'locked@example.invalid',password:'incorrect-password'},req(),response()),401);
   const row=service.db.prepare("SELECT failed_login_count,locked_until FROM users WHERE email='locked@example.invalid'").get();
   assert.equal(row.failed_login_count,8);assert.ok(row.locked_until>Date.now());
   await statusAsync(()=>api.login('user',{email:'locked@example.invalid',password:good},req(),response()),401);
  });
  await check('suspended accounts cannot authenticate even with a correct password',async()=>{
   const good='Suspended-Test-Password-123';
   service.db.prepare("INSERT INTO users(name,email,password,role,account_status,email_verified_at) VALUES(?,?,?,'user','suspended',?)")
    .run('Suspended User','suspended@example.invalid',hashPassword(good),new Date().toISOString());
   await statusAsync(()=>api.login('user',{email:'suspended@example.invalid',password:good},req(),response()),401);
  });
  await check('password change writes Argon2id and revokes every session',async()=>{
   const second=response();await api.login('user',{email:'user@example.invalid',password:userPassword},req(),second);
   const newPassword='  Changed test password  ';
   await api.updatePassword(req(userToken),{currentPassword:userPassword,newPassword},response());
   assert.equal(api.me(req(userToken)).user,null);assert.equal(api.me(req(second.token)).user,null);
   const row=service.db.prepare("SELECT password FROM users WHERE email='user@example.invalid'").get();
   assert.ok(isArgon2idHash(row.password));assert.ok(await verifyPasswordAsync(newPassword,row.password));
   await statusAsync(()=>api.login('user',{email:'user@example.invalid',password:userPassword},req(),response()),401);
   const next=response();await api.login('user',{email:'user@example.invalid',password:newPassword},req(),next);userToken=next.token;
  });
  await check('administrator CLI recovery helper updates Argon2id, clears lockout and revokes sessions',async()=>{
   const recoveryPassword='Recovered-Administrator-Password-123';
   const result=await resetAdminPassword(service.db,adminEmail,recoveryPassword);
   assert.deepEqual(result,{ok:true,accountStatus:'active'});
   assert.equal(api.me(req(adminToken)).user,null);
   const row=service.db.prepare("SELECT password,failed_login_count,locked_until FROM users WHERE email=?").get(adminEmail);
   assert.ok(isArgon2idHash(row.password));assert.equal(await verifyPasswordAsync(recoveryPassword,row.password),true);
   assert.equal(row.failed_login_count,0);assert.equal(row.locked_until,null);
   await statusAsync(()=>api.login('admin',{email:adminEmail,password:adminPassword},req(),response()),401);
   const fresh=response();await api.login('admin',{email:adminEmail,password:recoveryPassword},req(),fresh);adminToken=fresh.token;
  });
  await check('OAuth linking returns to the correct security tab and rechecks the session after provider calls',async()=>{
   const originalFetch=global.fetch;
   const redirect={status:0,url:'',redirect(code,url){this.status=code;this.url=url;}};
   process.env.GOOGLE_CLIENT_ID='fixture-id';
   process.env.GOOGLE_CLIENT_SECRET='fixture-secret';
   const provider='google';
   const start=token=>{
    auth.oauthStart({...req(token),query:{intent:'link'}},redirect,provider);
    assert.equal(redirect.status,302);
    const url=new URL(redirect.url);
    assert.equal(url.searchParams.get('code_challenge_method'),'S256');
    return url.searchParams.get('state');
   };
   const callback=(token,state)=>auth.oauthCallback({...req(token),query:{state,code:'fixture-code'}},redirect,provider);
   try{
    let revoke=false;
    global.fetch=async url=>{
     if(url==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fixture-token'});
     assert.equal(url,'https://openidconnect.googleapis.com/v1/userinfo');
     if(revoke)api.logout(req(other.token),response());
     return Response.json({sub:revoke?'unlinked-user':'admin-fixture',email:'provider@example.invalid',email_verified:true});
    };
    const adminState=start(adminToken);
    await callback(adminToken,adminState);
    assert.equal(redirect.url,'/admin/dashboard?tab=security&linked=google');
    assert.equal(auth.providers(req(adminToken))[0].provider,'google');
    await callback(adminToken,adminState);
    assert.equal(redirect.url,'/user/login?error=oauth_expired');
   const other=response();
   await api.login('user',{email:'user@example.invalid',password:'  Changed test password  '},req(),other);
    revoke=true;
   await callback(other.token,start(other.token));
    assert.equal(redirect.url,'/user/login?error=session_changed');
    assert.equal(service.db.prepare('SELECT COUNT(*) n FROM oauth_accounts').get().n,1);
   }finally{
    global.fetch=originalFetch;
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
   }
  });
  await check('CMS remains protected and publishing behavior is unchanged',async()=>{
   const item={type:'projects',slug:'m31-security-test',title:'M3.1 Security Test',summary:'test',body:'test',tags:['test'],label:'Test',date:'',url:'',image:'',published:false,sortOrder:9999};
   const id=api.create(req(adminToken),item).id;status(()=>api.detail('projects',item.slug),404);
   const revision=()=>api.items(req(adminToken)).find(x=>x.id===id).revision;
   api.workflow(req(adminToken),String(id),{action:'submit',revision:revision()});
   api.workflow(req(adminToken),String(id),{action:'publish',revision:revision()});
   assert.equal(api.detail('projects',item.slug).id,id);
  });
  await check('logout invalidates the session',async()=>{
   api.logout(req(userToken),response());assert.equal(api.me(req(userToken)).user,null);
  });
  console.log(passed+' direct controller checks passed on a disposable database.');
 }finally{
  if(service)service.onModuleDestroy();
  fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
