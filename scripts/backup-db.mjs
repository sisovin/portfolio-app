// Consistent SQLite snapshot. Stop application services before operator backup/restore.
// Never replace an existing destination. Both backup and restore use this same command.
import {DatabaseSync,backup} from 'node:sqlite';
import {existsSync,mkdirSync,statSync,openSync,closeSync,unlinkSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import assert from 'node:assert/strict';
const [sourceArg,destinationArg]=process.argv.slice(2);
if(!sourceArg||!destinationArg)throw Error('Usage: node scripts/backup-db.mjs SOURCE.sqlite NEW_DESTINATION.sqlite');
const source=resolve(sourceArg),destination=resolve(destinationArg);
if(!existsSync(source)||!statSync(source).isFile()||source===destination)throw Error('Source must be an existing database, distinct from destination.');
for(const suffix of ['','-wal','-shm','-journal'])if(existsSync(destination+suffix))throw Error('Destination or sidecar already exists. Choose a new path.');
mkdirSync(dirname(destination),{recursive:true});
const fd=openSync(destination,'wx',0o600);closeSync(fd);
let db,verify;
try{db=new DatabaseSync(source,{readOnly:true});db.exec('PRAGMA busy_timeout=5000');assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');await backup(db,destination);verify=new DatabaseSync(destination,{readOnly:true});assert.equal(verify.prepare('PRAGMA integrity_check').get().integrity_check,'ok');assert.equal(verify.prepare('PRAGMA foreign_key_check').all().length,0);console.log('PASS: consistent SQLite copy; integrity and foreign key checks passed.');}catch(e){if(verify){verify.close();verify=undefined}for(const suffix of ['','-wal','-shm','-journal'])if(existsSync(destination+suffix))unlinkSync(destination+suffix);throw e;}finally{verify?.close();db?.close();}
