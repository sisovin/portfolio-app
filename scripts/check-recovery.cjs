// Real SQLite WAL backup/restore test; no framework runtime. Uses disposable files only.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const ts=require(process.env.TYPESCRIPT_PATH||'typescript');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'portfolio-recovery-'));
const modules=new Map();function load(file){file=path.resolve(file);if(!file.endsWith('.ts'))file+='.ts';if(modules.has(file))return modules.get(file);const m={exports:{}};modules.set(file,m.exports);const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;new Function('require','module','exports',code)(n=>n==='@nestjs/common'?{HttpException:class extends Error{}}:n.startsWith('.')?load(path.join(path.dirname(file),n)):require(n),m,m.exports);return m.exports;}
const source=path.join(tmp,'source.sqlite'),snapshot=path.join(tmp,'backup.sqlite'),restored=path.join(tmp,'restored.sqlite');const {openStore}=load('apps/api/src/store.ts');const {migrateCms,transaction}=load('apps/api/src/cms.ts');let db,copy;
const rows=(d,table)=>d.prepare('SELECT * FROM '+table+' ORDER BY rowid').all();const tables=['users','sessions','profile','items','messages','bookmarks','cms_drafts','cms_events','cms_home','cms_media','auth_tokens','oauth_accounts','oauth_states','auth_events'];
const all=d=>Object.fromEntries(tables.map(t=>[t,rows(d,t)]));const run=(a,b)=>spawnSync(process.execPath,['scripts/backup-db.mjs',a,b],{encoding:'utf8'});
(async()=>{try{
 db=openStore(source,'recovery@example.invalid','Unique-Backup-Test-Password');db.exec('PRAGMA wal_autocheckpoint=0');
 db.prepare("INSERT INTO users(name,email,password,role) VALUES('Member','member@example.invalid','test-hash','user')").run();
 db.prepare("INSERT INTO sessions(token_hash,user_id,expires,public_id,created_at,last_seen_at) VALUES('test-token-hash',2,9999999999999,'test-session',1,1)").run();
 db.exec(`
  INSERT INTO auth_tokens(id,user_id,purpose,token_hash,expires,created_at) VALUES('fixture',2,'password_reset','fixture-token',9999999999999,1);
  INSERT INTO oauth_accounts(user_id,provider,provider_user_id,email,created_at) VALUES(2,'github','fixture-account','member@example.invalid',1);
  INSERT INTO oauth_states(state_hash,provider,intent,code_verifier,user_id,session_token_hash,expires,created_at)
  VALUES('fixture-state','github','link','fixture-verifier',2,'test-token-hash',9999999999999,1);
  INSERT INTO auth_events(subject_user_id,event,created_at) VALUES(2,'session.created',1);
  INSERT INTO bookmarks VALUES(2,1);
  INSERT INTO messages(name,email,subject,message) VALUES('Visitor','visitor@example.invalid','Backup','Committed before backup');
  INSERT INTO cms_events(item_id,actor_id,action) VALUES(1,1,'submit');
 `);
 db.prepare("INSERT INTO cms_drafts VALUES(1,?,'review',2)").run(JSON.stringify({title:'Pending revision'}));
 // Recreate the previous M2 media schema (no normalized column), retaining a real legacy image.
 db.exec('ALTER TABLE cms_media DROP COLUMN normalized');const sharp=require('sharp');const img=await sharp({create:{width:4,height:4,channels:3,background:'blue'}}).png().toBuffer();const id=require('node:crypto').createHash('sha256').update(img).digest('hex');db.prepare('INSERT INTO cms_media(id,name,mime,size,alt,data) VALUES(?,?,?,?,?,?)').run(id,'old.png','image/png',img.length,'Legacy',img);
 const legacy=all(db);migrateCms(db);migrateCms(db);for(const t of tables.filter(t=>t!=='cms_media'))assert.deepEqual(rows(db,t),legacy[t]);const old=rows(db,'cms_media')[0];assert.equal(old.normalized,0);const {normalized,...original}=old;assert.deepEqual(original,{...legacy.cms_media[0]});console.log('PASS: M2-shaped media migration is additive and idempotent and preserves records across all 14 tables.');
 const before=all(db);assert.throws(()=>transaction(db,()=>{db.prepare("UPDATE items SET title='Should roll back' WHERE id=1").run();db.prepare("INSERT INTO cms_events(item_id,actor_id,action) VALUES(1,1,'test')").run();throw Error('Injected failure')}),/Injected failure/);assert.deepEqual(all(db),before);console.log('PASS: injected transactional failure rolls back item and event together.');
 assert.ok(fs.statSync(source+'-wal').size>0);const result=run(source,snapshot);assert.equal(result.status,0,result.stderr);console.log('PASS: actual backup CLI captured committed WAL state while source connection remained open.');
 const comparison=spawnSync(process.execPath,['scripts/verify-db-copy.mjs',source,snapshot],{encoding:'utf8'});assert.equal(comparison.status,0,comparison.stderr);
 db.prepare("UPDATE items SET title='After snapshot' WHERE id=1").run();db.prepare('DELETE FROM cms_media WHERE id=?').run(id);assert.notDeepEqual(all(db),before);db.close();db=undefined;
 assert.notEqual(run(snapshot,source).status,0);assert.notEqual(run(snapshot,snapshot).status,0);const restore=run(snapshot,restored);assert.equal(restore.status,0,restore.stderr);copy=openStore(restored);assert.deepEqual(all(copy),before);assert.equal(copy.prepare('PRAGMA integrity_check').get().integrity_check,'ok');assert.equal(copy.prepare('PRAGMA foreign_key_check').all().length,0);console.log('PASS: restore to new path recovers every row, including auth state, media, revisions, bookmarks and messages.');
 fs.writeFileSync(path.join(tmp,'corrupt.sqlite'),'not a SQLite database');const bad=run(path.join(tmp,'corrupt.sqlite'),path.join(tmp,'bad-copy.sqlite'));assert.notEqual(bad.status,0);assert.ok(!fs.existsSync(path.join(tmp,'bad-copy.sqlite')));console.log('PASS: corrupt source refused, incomplete destination removed.');
 console.log('5/5 real SQLite recovery checks passed. No production data accessed.');
}finally{copy?.close();db?.close();fs.rmSync(tmp,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1});
