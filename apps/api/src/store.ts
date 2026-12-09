import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { hashPassword, validPassword, validEmail } from './security';
import { migrateCms } from './cms';
import { migrateAuth } from './auth';
import { profileSeed, demoItems } from './seed';
export function openStore(path:string, adminEmail?:string, adminPassword?:string){
 if(path!==':memory:')mkdirSync(dirname(path),{recursive:true});
 const db=new DatabaseSync(path);
 db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL COLLATE NOCASE, password TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','user')), created_at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS profile(id INTEGER PRIMARY KEY CHECK(id=1),data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS items(id INTEGER PRIMARY KEY,type TEXT NOT NULL CHECK(type IN ('projects','blog','skills','experiences')),slug TEXT NOT NULL,title TEXT NOT NULL,summary TEXT NOT NULL,body TEXT NOT NULL,tags TEXT NOT NULL,label TEXT NOT NULL,date TEXT NOT NULL,url TEXT NOT NULL,image TEXT NOT NULL,published INTEGER NOT NULL CHECK(published IN (0,1)),sort_order INTEGER NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP,updated_at TEXT DEFAULT CURRENT_TIMESTAMP,UNIQUE(type,slug));
 CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL,subject TEXT NOT NULL,message TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','read','archived')),created_at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE IF NOT EXISTS bookmarks(user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,PRIMARY KEY(user_id,item_id));
 CREATE INDEX IF NOT EXISTS items_public_idx ON items(type,published,sort_order); CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires);`);
 migrateCms(db);
 migrateAuth(db);
 if(!db.prepare('SELECT id FROM profile WHERE id=1').get()){
  db.exec('BEGIN');try{db.prepare('INSERT INTO profile(id,data) VALUES(1,?)').run(JSON.stringify(profileSeed));
  const insert=db.prepare('INSERT INTO items(type,slug,title,summary,body,tags,label,date,url,image,published,sort_order) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
  for(const i of demoItems)insert.run(i.type,i.slug,i.title,i.summary,i.body,JSON.stringify(i.tags),i.label,i.date,i.url,i.image,+i.published,i.sortOrder); db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
 }
 if(!db.prepare("SELECT id FROM users WHERE role='admin'").get()){
  if(!validEmail(adminEmail)||!validPassword(adminPassword)||adminPassword==='replace-with-a-unique-long-password') {db.close();throw new Error('Set ADMIN_EMAIL and a unique ADMIN_PASSWORD (12+ characters) in apps/api/.env before first run.');}
  db.prepare('INSERT INTO users(name,email,password,role) VALUES(?,?,?,?)').run('Administrator',adminEmail.toLowerCase(),hashPassword(adminPassword),'admin');
 }
 return db;
}
export function formatItem(row:Record<string,unknown>):Record<string,unknown> & {id:number;image:string;sortOrder:number;published:boolean;tags:string[]}{const {sort_order,published,tags,...other}=row;return {...other,id:Number(other.id),image:String(other.image??''),sortOrder:Number(sort_order),published:!!published,tags:JSON.parse(String(tags))};}
