import 'reflect-metadata';
import 'dotenv/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { NestFactory } from '@nestjs/core';
import { Module, Controller, Get, Post, Put, Delete, Param, Body, Req, Res, HttpException, Injectable, OnModuleDestroy } from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';
import { openStore, formatItem } from './store';
import { hashPasswordAsync, verifyPasswordAsync, needsPasswordRehash, newToken, tokenHash, validEmail, validPassword, isType, safeUrl, slugify, canAccess, validLoginPassword, secureCookieFor } from './security';
import { profileSeed } from './seed';
import { transaction,getHome,validateHome,parseImage,mediaList,mediaInUse,imageAllowed,MEDIA_PATH,mediaIsPublic,pruneFeatured } from './cms';
import { normalizeImage } from './image-security';
import { AuthController } from './auth-controller';
const releaseVersion = (require('../package.json') as {version: string}).version;
const isProduction = process.env.NODE_ENV === 'production';
const configuredOrigin = process.env.APP_ORIGIN;
if (isProduction && !configuredOrigin) {
  throw new Error('APP_ORIGIN must be set to the exact HTTPS frontend origin in production.');
}
const origin = configuredOrigin || 'http://localhost:3000';
if (isProduction && new URL(origin).protocol !== 'https:') {
  throw new Error('APP_ORIGIN must use HTTPS in production.');
}
if (isProduction && (!process.env.AUTH_AUDIT_SALT || process.env.AUTH_AUDIT_SALT.length < 32)) {
  throw new Error('AUTH_AUDIT_SALT must be a stable random secret of at least 32 characters in production.');
}
const secure=secureCookieFor(origin,process.env.COOKIE_SECURE);
const cookieName='portfolio_session';
const ttl=7*24*60*60*1000;
const fail=(status:number,message:string):never=>{throw new HttpException(message,status);};
function obj(v:unknown):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v))return fail(400,'Invalid request body');return v as Record<string,unknown>;}
function str(v:unknown,max:number,min=0):string {if(typeof v!=='string'||v.trim().length<min||v.length>max)return fail(400,`Text must contain ${min}–${max} characters.`);return v.trim();}
function num(v:unknown){const n=Number(v);if(!Number.isSafeInteger(n)||n<1)return fail(400,'Invalid ID');return n;}
function email(v:unknown){if(!validEmail(v))return fail(400,'Enter a valid email address.');return v.trim().toLowerCase();}
function password(v:unknown){if(!validPassword(v))return fail(400,'Password must contain 12–128 characters.');return v;}
function loginPassword(v:unknown){if(!validLoginPassword(v))return fail(400,'Invalid password.');return v;}
function cookie(req:Request){return req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1)||'';}
const cookieOptions={httpOnly:true,sameSite:'lax' as const,secure,path:'/'};
function recordAuthEvent(db:any,req:Request,event:string,subjectId?:number,actorId?:number,metadata:Record<string,unknown>={}){
 const crypto=require('node:crypto');
 const salt=process.env.AUTH_AUDIT_SALT||process.env.ADMIN_PASSWORD||'portfolio-auth-audit';
 const ipHash=crypto.createHash('sha256').update(salt+':'+(req.ip||'')).digest('hex');
 db.prepare('INSERT INTO auth_events(actor_user_id,subject_user_id,event,ip_hash,user_agent,metadata,created_at) VALUES(?,?,?,?,?,?,?)')
  .run(actorId??null,subjectId??null,event,ipHash,String(req.headers['user-agent']||'').slice(0,300),JSON.stringify(metadata),Date.now());
}
type User={id:number;name:string;email:string;role:'admin'|'user'};
@Injectable()
export class Service implements OnModuleDestroy {
 db=openStore(process.env.DATABASE_PATH||'./data/portfolio.sqlite',process.env.ADMIN_EMAIL,process.env.ADMIN_PASSWORD);
 onModuleDestroy(){this.db.close();}
 profile(){return JSON.parse(String(this.db.prepare('SELECT data FROM profile WHERE id=1').get()?.data));}
 items(all=false){return this.db.prepare(`SELECT * FROM items ${all?'':'WHERE published=1'} ORDER BY sort_order,id`).all().map(row=>{const i=formatItem(row);const m=String(i.image??'').match(MEDIA_PATH);return {...i,imageAlt:m?String(this.db.prepare('SELECT alt FROM cms_media WHERE id=?').get(m[1])?.alt??''):''};});}
 session(req:Request):User|undefined{const token=cookie(req);if(!/^[a-f0-9]{64}$/.test(token))return undefined;return this.db.prepare("SELECT u.id,u.name,u.email,u.role FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token_hash=? AND s.expires>? AND s.revoked_at IS NULL AND u.account_status='active'").get(tokenHash(token),Date.now()) as unknown as User|undefined;}
 require(req:Request,role?:User['role']):User{const user=this.session(req);if(!user)return fail(401,'Please sign in.');if(role&&!canAccess(user.role,role))return fail(403,'Access denied.');return user;}
 login(req:Request,res:Response,user:User){const old=cookie(req);if(old)this.db.prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash(old));this.db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());const t=newToken();this.db.prepare('INSERT INTO sessions(token_hash,user_id,expires,public_id,created_at,last_seen_at,user_agent,ip_hash,revoked_at) VALUES(?,?,?,?,?,?,?,?,NULL)').run(tokenHash(t),user.id,Date.now()+ttl,require('node:crypto').randomBytes(16).toString('hex'),Date.now(),Date.now(),String(req.headers['user-agent']||'').slice(0,300),require('node:crypto').createHash('sha256').update((process.env.AUTH_AUDIT_SALT||process.env.ADMIN_PASSWORD||'portfolio-auth-audit')+':'+(req.ip||'')).digest('hex'));res.cookie(cookieName,t,{...cookieOptions,maxAge:ttl});return {user:{id:user.id,name:user.name,email:user.email,role:user.role}};}
 saveItem(data:unknown,id?:number,validateOnly=false){const b=obj(data);if(!isType(b.type))return fail(400,'Invalid content type');const title=str(b.title,160,1),slug=str(b.slug||slugify(title),100,1);if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))return fail(400,'Use lowercase letters, digits and hyphens for the slug.');const tags=b.tags;if(!Array.isArray(tags)||tags.length>15)return fail(400,'Maximum 15 tags.');const cleanTags=tags.map(t=>str(t,40,1));const url=str(b.url??'',1000),image=str(b.image??'',1000);if(!safeUrl(url)||(!safeUrl(image)&&!imageAllowed(this.db,image)))return fail(400,'Use HTTP(S) links or an existing library image path.');if(typeof b.published!=='boolean'||!Number.isInteger(b.sortOrder)||Number(b.sortOrder)<0||Number(b.sortOrder)>9999)return fail(400,'Invalid publishing settings.');for(const match of String(b.body??'').matchAll(/\/api\/public\/media\/[a-f0-9]{64}/g))if(!imageAllowed(this.db,match[0]))return fail(400,'Referenced media does not exist.');const values=[b.type,slug,title,str(b.summary??'',500),str(b.body??'',30000),JSON.stringify(cleanTags),str(b.label??'',100),str(b.date??'',100),url,image,+b.published,Number(b.sortOrder)] as const;
 if(this.db.prepare('SELECT id FROM items WHERE type=? AND slug=? AND id!=?').get(b.type,slug,id||0))return fail(409,'This slug already exists.');
 if(validateOnly)return {id:id||0};
 if(id){if(!this.db.prepare('UPDATE items SET type=?,slug=?,title=?,summary=?,body=?,tags=?,label=?,date=?,url=?,image=?,published=?,sort_order=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(...values,id).changes)return fail(404,'Content not found.');return {id};}return {id:Number(this.db.prepare('INSERT INTO items(id,type,slug,title,summary,body,tags,label,date,url,image,published,sort_order) VALUES((SELECT MAX(COALESCE((SELECT MAX(id) FROM items),0),COALESCE((SELECT MAX(item_id) FROM cms_events),0))+1),?,?,?,?,?,?,?,?,?,?,?,?)').run(...values).lastInsertRowid)};}
 revision(id:number){return Number(this.db.prepare('SELECT COALESCE(MAX(id),0) n FROM cms_events WHERE item_id=?').get(id)?.n);}
 draftRow(id:number){return this.db.prepare('SELECT * FROM cms_drafts WHERE item_id=?').get(id);}
 adminItems(){return this.items(true).map(i=>{const d=this.draftRow(Number(i.id));return {...i,...(d?JSON.parse(String(d.payload)):{}),id:i.id,published:i.published,workflow:d?d.state:i.published?'published':'unpublished',revision:this.revision(Number(i.id))};});}
 event(id:number,actor:number,action:string){this.db.prepare('INSERT INTO cms_events(item_id,actor_id,action) VALUES(?,?,?)').run(id,actor,action);}
 stage(raw:unknown,actor:number,id?:number){return transaction(this.db,()=>{const b=obj(raw);const old=id?this.db.prepare('SELECT * FROM items WHERE id=?').get(id):undefined;if(id&&!old)return fail(404,'Content not found.');const d=id?this.draftRow(id):undefined;if(d?.state==='review')return fail(409,'Return the revision to draft before editing.');if(id&&(!Number.isSafeInteger(b.revision)||b.revision!==this.revision(id)))return fail(409,'Revision changed. Reload before editing.');if(old&&b.type!==old.type)return fail(400,'Content type cannot change.');const payload={type:b.type,slug:str(b.slug||slugify(str(b.title,160,1)),100,1),title:str(b.title,160,1),summary:str(b.summary??'',500),body:str(b.body??'',30000),tags:b.tags,label:str(b.label??'',100),date:str(b.date??'',100),url:str(b.url??'',1000),image:str(b.image??'',1000),sortOrder:b.sortOrder,published:false};this.saveItem(payload,id,true);payload.tags=(payload.tags as string[]).map(t=>t.trim());if(!id)id=this.saveItem(payload).id;const revision=Number(d?.revision??0)+1;this.db.prepare("INSERT INTO cms_drafts VALUES(?,?,'draft',?) ON CONFLICT(item_id) DO UPDATE SET payload=excluded.payload,state='draft',revision=excluded.revision").run(id,JSON.stringify(payload),revision);this.event(id,actor,'save_draft');return {id,revision:this.revision(id)};});}
 transition(id:number,raw:unknown,actor:number){return transaction(this.db,()=>{const b=obj(raw),action=b.action;const row=this.db.prepare('SELECT * FROM items WHERE id=?').get(id);if(!row)return fail(404,'Content not found.');const d=this.draftRow(id);if(!Number.isSafeInteger(b.revision)||b.revision!==this.revision(id))return fail(409,'Revision changed. Reload first.');if(action==='submit'&&d?.state==='draft'){this.db.prepare("UPDATE cms_drafts SET state='review',revision=revision+1 WHERE item_id=?").run(id);}else if(action==='return'&&d?.state==='review'){this.db.prepare("UPDATE cms_drafts SET state='draft',revision=revision+1 WHERE item_id=?").run(id);}else if(action==='publish'&&d?.state==='review'){this.saveItem({...JSON.parse(String(d.payload)),published:true},id);this.db.prepare('DELETE FROM cms_drafts WHERE item_id=?').run(id);}else if(action==='unpublish'&&row.published===1){this.db.prepare('UPDATE items SET published=0,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(id);pruneFeatured(this.db,id);}else return fail(409,'Invalid publishing transition. Save a draft, submit for review, then approve publishing.');this.event(id,actor,String(action));return {ok:true};});}

}
@Controller()
export class Api {
 constructor(private readonly s:Service){}
 @Get('health') health(){this.s.db.prepare('SELECT 1').get();return {status:'ok',version:releaseVersion};}
 @Get('public/portfolio') portfolio(){return {profile:this.s.profile(),items:this.s.items(),home:getHome(this.s.db)};}
 @Get('public/items/:type/:slug') detail(@Param('type') type:string,@Param('slug') slug:string){if(!isType(type))return fail(404,'Not found');const row=this.s.db.prepare('SELECT * FROM items WHERE type=? AND slug=? AND published=1').get(type,slug);if(!row)return fail(404,'Not found');return formatItem(row);}
 @Post('public/contact') contact(@Body() raw:unknown){const b=obj(raw);this.s.db.prepare('INSERT INTO messages(name,email,subject,message) VALUES(?,?,?,?)').run(str(b.name,120,2),email(b.email),str(b.subject,200,2),str(b.message,4000,10));return {ok:true};}
  @Post('auth/login/:role') async login(@Param('role') role:string,@Body() raw:unknown,@Req() req:Request,@Res({passthrough:true}) res:Response){
  if(role!=='admin'&&role!=='user')return fail(404,'Not found');
  const b=obj(raw),e=email(b.email),p=loginPassword(b.password),now=Date.now();
  const u=this.s.db.prepare('SELECT id,name,email,role,password,account_status,failed_login_count,locked_until FROM users WHERE email=?').get(e) as unknown as (User&{password:string;account_status:string;failed_login_count:number;locked_until:number|null})|undefined;
  const reject=()=>fail(401,'Invalid credentials or incorrect login portal.');
  if(!u||u.role!==role||u.account_status!=='active'||(u.locked_until!==null&&u.locked_until>now))return reject();
  if(!await verifyPasswordAsync(p,u.password)){
    this.s.db.prepare("UPDATE users SET failed_login_count=failed_login_count+1,locked_until=CASE WHEN failed_login_count+1>=8 THEN ? ELSE locked_until END WHERE id=? AND password=? AND account_status='active' AND (locked_until IS NULL OR locked_until<=?)")
      .run(now+15*60*1000,u.id,u.password,now);
    recordAuthEvent(this.s.db,req,'password.login_failed',u.id);
    return reject();
  }
  const upgrade=needsPasswordRehash(u.password);
  const upgraded=upgrade?await hashPasswordAsync(p):u.password;
  const changed=this.s.db.prepare("UPDATE users SET password=?,failed_login_count=0,locked_until=NULL,last_login_at=? WHERE id=? AND password=? AND account_status='active' AND (locked_until IS NULL OR locked_until<=?)")
    .run(upgraded,new Date(now).toISOString(),u.id,u.password,now);
  if(!changed.changes)return reject();
  if(upgrade)recordAuthEvent(this.s.db,req,'password.hash_upgraded',u.id,u.id,{from:'scrypt_or_old_argon2id',to:'argon2id'});
  recordAuthEvent(this.s.db,req,'password.login',u.id,u.id);
  return this.s.login(req,res,u);
}
 @Get('auth/me') me(@Req() req:Request){return {user:this.s.session(req)||null};}
 @Post('auth/logout') logout(@Req() req:Request,@Res({passthrough:true}) res:Response){const t=cookie(req);if(t)this.s.db.prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash(t));res.clearCookie(cookieName,cookieOptions);return {ok:true};}
 @Get('admin/dashboard') dashboard(@Req() req:Request){this.s.require(req,'admin');const count=(sql:string)=>Number(this.s.db.prepare(sql).get()?.n);return {items:count('SELECT COUNT(*) n FROM items'),published:count('SELECT COUNT(*) n FROM items WHERE published=1'),users:count("SELECT COUNT(*) n FROM users WHERE role='user'"),messages:count("SELECT COUNT(*) n FROM messages WHERE status='new'")};}
 @Get('admin/items') items(@Req() req:Request){this.s.require(req,'admin');return this.s.adminItems();}
 @Post('admin/items') create(@Req() req:Request,@Body() b:unknown){const u=this.s.require(req,'admin');return this.s.stage(b,u.id);}
 @Put('admin/items/:id') update(@Req() req:Request,@Param('id') id:string,@Body() b:unknown){const u=this.s.require(req,'admin');return this.s.stage(b,u.id,num(id));}
 @Delete('admin/items/:id') remove(@Req() req:Request,@Param('id') id:string,@Body() raw:unknown){const u=this.s.require(req,'admin');return transaction(this.s.db,()=>{const n=num(id);const row=this.s.db.prepare('SELECT published FROM items WHERE id=?').get(n);if(!row)return fail(404,'Content not found.');if(row.published)return fail(409,'Unpublish before deleting.');const revision=obj(raw).revision;if(!Number.isSafeInteger(revision)||revision!==this.s.revision(n))return fail(409,'Revision changed. Reload before deleting.');pruneFeatured(this.s.db,n);this.s.db.prepare('DELETE FROM items WHERE id=?').run(n);this.s.event(n,u.id,'delete');return {ok:true};});}
 @Get('admin/profile') profile(@Req() req:Request){this.s.require(req,'admin');return this.s.profile();}
 @Put('admin/profile') editProfile(@Req() req:Request,@Body() raw:unknown){this.s.require(req,'admin');const b=obj(raw),data:Record<string,string>={};for(const k of Object.keys(profileSeed)){data[k]=str(b[k]??'',k==='about'?10000:k==='intro'?1000: k==='headline'?200:1000,['name','brand','headline'].includes(k)?1:0);}for(const k of ['github','linkedin','image'])if(!safeUrl(data[k])&&!(k==='image'&&imageAllowed(this.s.db,data[k])))return fail(400,'Invalid URL.');if(data.email&&!validEmail(data.email))return fail(400,'Invalid contact email.');this.s.db.prepare('UPDATE profile SET data=? WHERE id=1').run(JSON.stringify(data));return data;}
 @Post('admin/items/:id/transition') workflow(@Req() req:Request,@Param('id') id:string,@Body() raw:unknown){const u=this.s.require(req,'admin');return this.s.transition(num(id),raw,u.id);}
 @Get('admin/events') events(@Req() req:Request){this.s.require(req,'admin');return this.s.db.prepare('SELECT * FROM cms_events ORDER BY id DESC LIMIT 100').all();}
 @Get('admin/home') home(@Req() req:Request){this.s.require(req,'admin');return getHome(this.s.db);}
 @Put('admin/home') editHome(@Req() req:Request,@Body() raw:unknown){this.s.require(req,'admin');const data=validateHome(obj(raw),this.s.db);this.s.db.prepare('UPDATE cms_home SET data=? WHERE id=1').run(JSON.stringify(data));return data;}
 @Get('admin/media') media(@Req() req:Request){this.s.require(req,'admin');return mediaList(this.s.db);}
 @Post('admin/media') async upload(@Req() req:Request,@Body() raw:unknown){this.s.require(req,'admin');const m=await parseImage(obj(raw));this.s.require(req,'admin');return transaction(this.s.db,()=>{if(!this.s.db.prepare('SELECT id FROM cms_media WHERE id=?').get(m.id)){const total=Number(this.s.db.prepare('SELECT COALESCE(SUM(size),0) n FROM cms_media').get()?.n);if(total+m.size>100*1024*1024)return fail(413,'Media storage quota reached.');this.s.db.prepare('INSERT INTO cms_media(id,name,mime,size,alt,data,normalized) VALUES(?,?,?,?,?,?,1)').run(m.id,m.name,m.mime,m.size,m.alt,m.data);}return mediaList(this.s.db).find(x=>x.id===m.id);});}
 @Put('admin/media/:id') updateMedia(@Req() req:Request,@Param('id') id:string,@Body() raw:unknown){this.s.require(req,'admin');const b=obj(raw);if(!this.s.db.prepare('UPDATE cms_media SET alt=? WHERE id=?').run(str(b.alt,300),id).changes)return fail(404,'Image not found.');return {ok:true};}
 @Delete('admin/media/:id') deleteMedia(@Req() req:Request,@Param('id') id:string){this.s.require(req,'admin');return transaction(this.s.db,()=>{if(mediaInUse(this.s.db,id))return fail(409,'Image is referenced by portfolio content or a pending draft.');if(!this.s.db.prepare('DELETE FROM cms_media WHERE id=?').run(id).changes)return fail(404,'Image not found.');return {ok:true};});}
 @Get('public/media/:id') async publicMedia(@Param('id') id:string,@Res() res:Response,@Req() req:Request){if(!MEDIA_PATH.test('/api/public/media/'+id))return fail(404,'Not found');const m=this.s.db.prepare('SELECT mime,data,normalized FROM cms_media WHERE id=?').get(id);if(!m||(!mediaIsPublic(this.s.db,id)&&this.s.session(req)?.role!=='admin'))return fail(404,'Not found');let data=Buffer.from(m.data as Uint8Array),mime=String(m.mime);if(!m.normalized){try{const clean=await normalizeImage(data);data=Buffer.from(clean.data);mime=clean.mime;}catch{return fail(404,'Image unavailable. Ask an administrator to replace the legacy file.');}if(!this.s.db.prepare('SELECT id FROM cms_media WHERE id=?').get(id)||(!mediaIsPublic(this.s.db,id)&&this.s.session(req)?.role!=='admin'))return fail(404,'Not found');}res.setHeader('Content-Type',mime);res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");return res.send(data);}

 @Get('admin/messages') messages(@Req() req:Request){this.s.require(req,'admin');return this.s.db.prepare('SELECT * FROM messages ORDER BY id DESC').all();}
 @Put('admin/messages/:id') message(@Req() req:Request,@Param('id') id:string,@Body() raw:unknown){this.s.require(req,'admin');const status=obj(raw).status;if(typeof status!=='string'||!['new','read','archived'].includes(status))return fail(400,'Invalid status.');if(!this.s.db.prepare('UPDATE messages SET status=? WHERE id=?').run(status,num(id)).changes)return fail(404,'Message not found.');return {ok:true};}
 @Get('admin/users') users(@Req() req:Request){this.s.require(req,'admin');return this.s.db.prepare('SELECT id,name,email,role,account_status,created_at FROM users ORDER BY id DESC').all();}
 @Get('me/bookmarks') bookmarks(@Req() req:Request){const u=this.s.require(req,'user');return this.s.db.prepare('SELECT i.* FROM items i JOIN bookmarks b ON i.id=b.item_id WHERE b.user_id=? AND i.published=1 ORDER BY i.id DESC').all(u.id).map(formatItem);}
 @Post('me/bookmarks/:id') bookmark(@Req() req:Request,@Param('id') id:string){const u=this.s.require(req,'user'),i=num(id);if(!this.s.db.prepare("SELECT id FROM items WHERE id=? AND published=1 AND type IN ('projects','blog')").get(i))return fail(404,'Content not found.');this.s.db.prepare('INSERT OR IGNORE INTO bookmarks VALUES(?,?)').run(u.id,i);return {ok:true};}
 @Delete('me/bookmarks/:id') unbookmark(@Req() req:Request,@Param('id') id:string){const u=this.s.require(req,'user');this.s.db.prepare('DELETE FROM bookmarks WHERE user_id=? AND item_id=?').run(u.id,num(id));return {ok:true};}
 @Put('me/profile') updateMe(@Req() req:Request,@Body() raw:unknown){const u=this.s.require(req,'user'),name=str(obj(raw).name,120,2);this.s.db.prepare('UPDATE users SET name=? WHERE id=?').run(name,u.id);return {user:{...u,name}};}
 @Put('me/password') async updatePassword(@Req() req:Request,@Body() raw:unknown,@Res({passthrough:true}) res:Response){
  const u=this.s.require(req),b=obj(raw),current=loginPassword(b.currentPassword),next=password(b.newPassword);
  const old=this.s.db.prepare('SELECT password FROM users WHERE id=?').get(u.id) as {password:string}|undefined;
  if(!old||!await verifyPasswordAsync(current,String(old.password)))return fail(400,'Current password is incorrect.');
  const nextHash=await hashPasswordAsync(next);
  this.s.db.exec('BEGIN IMMEDIATE');
  try{
    this.s.db.prepare('UPDATE users SET password=?,password_changed_at=?,failed_login_count=0,locked_until=NULL WHERE id=?').run(nextHash,new Date().toISOString(),u.id);
    this.s.db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
    this.s.db.prepare('DELETE FROM auth_tokens WHERE user_id=?').run(u.id);
    this.s.db.prepare('DELETE FROM oauth_states WHERE user_id=?').run(u.id);
    recordAuthEvent(this.s.db,req,'password.changed',u.id,u.id);
    this.s.db.exec('COMMIT');
  }catch(e){this.s.db.exec('ROLLBACK');throw e;}
  res.clearCookie(cookieName,cookieOptions);return {ok:true};
}
}
@Module({controllers:[Api,AuthController],providers:[Service,{provide:'PORTFOLIO_SERVICE',useExisting:Service}]}) class AppModule{}
async function bootstrap(){const app=await NestFactory.create<NestExpressApplication>(AppModule,{bodyParser:false});app.setGlobalPrefix('api');app.enableShutdownHooks();
 const buckets=new Map<string,{count:number;until:number}>();
 app.use((req:Request,res:Response,next:NextFunction)=>{res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','no-store');if(!['GET','HEAD','OPTIONS'].includes(req.method)){if(req.headers.origin!==origin)return res.status(403).json({message:'Request origin is not allowed.'});if(req.path.startsWith('/api/auth/')||req.path==='/api/public/contact'||req.path==='/api/me/password'){const now=Date.now();for(const [k,v] of buckets)if(v.until<=now)buckets.delete(k);const key=(req.ip||'local')+':'+(req.path.includes('contact')?'contact':'auth');const v=buckets.get(key)||{count:0,until:now+60000};if(++v.count>12)return res.status(429).json({message:'Too many attempts. Try again in a minute.'});buckets.set(key,v);}}next();});
 app.useBodyParser('json',{limit:'3mb'});
 await app.listen(Number(process.env.PORT||4000),process.env.HOST||'127.0.0.1');}
if(require.main===module)bootstrap().catch(e=>{console.error(e);process.exit(1);});
