import test from 'node:test';
import assert from 'node:assert/strict';
import { openStore } from '../src/store.ts';
import { resetAdminPassword } from '../src/admin-recovery.ts';
import { isArgon2idHash, verifyPasswordAsync } from '../src/security.ts';

test('administrator recovery writes Argon2id, resets lockout and revokes sessions without changing account state', async () => {
  const email = 'admin@example.invalid';
  const oldPassword = 'Old-Administrator-Password-123';
  const newPassword = 'New-Administrator-Password-456';
  const db = openStore(':memory:', email, oldPassword);
  try {
    const admin = db.prepare("SELECT id,password FROM users WHERE email=? AND role='admin'").get(email) as {id:number;password:string};
    db.prepare("UPDATE users SET account_status='suspended',failed_login_count=8,locked_until=? WHERE id=?").run(Date.now()+60000,admin.id);
    db.prepare('INSERT INTO sessions(token_hash,user_id,expires) VALUES(?,?,?)').run('session-hash',admin.id,Date.now()+60000);
    db.prepare("INSERT INTO auth_tokens(id,user_id,purpose,token_hash,expires,created_at) VALUES('reset-token',?,'password_reset','token-hash',?,?)").run(admin.id,Date.now()+60000,Date.now());

    const result = await resetAdminPassword(db,email,newPassword);
    assert.deepEqual(result,{ok:true,accountStatus:'suspended'});
    const updated = db.prepare('SELECT password,password_changed_at,failed_login_count,locked_until,account_status FROM users WHERE id=?').get(admin.id) as any;
    assert.ok(isArgon2idHash(updated.password));
    assert.equal(await verifyPasswordAsync(newPassword,updated.password),true);
    assert.equal(await verifyPasswordAsync(oldPassword,updated.password),false);
    assert.ok(updated.password_changed_at);
    assert.equal(updated.failed_login_count,0);
    assert.equal(updated.locked_until,null);
    assert.equal(updated.account_status,'suspended');
    assert.equal((db.prepare('SELECT COUNT(*) n FROM sessions WHERE user_id=?').get(admin.id) as {n:number}).n,0);
    assert.equal((db.prepare('SELECT COUNT(*) n FROM auth_tokens WHERE user_id=?').get(admin.id) as {n:number}).n,0);
    const event=db.prepare("SELECT event,metadata FROM auth_events WHERE subject_user_id=? ORDER BY id DESC LIMIT 1").get(admin.id) as any;
    assert.equal(event.event,'admin.password_reset.local_cli');
    assert.equal(JSON.parse(event.metadata).hash,'argon2id');
  } finally { db.close(); }
});

test('administrator recovery refuses unknown identities and weak passwords without mutating the database', async () => {
  const db = openStore(':memory:','admin@example.invalid','Existing-Administrator-Password');
  try {
    const before=db.prepare('SELECT password FROM users WHERE role=\'admin\'').get() as {password:string};
    await assert.rejects(resetAdminPassword(db,'missing@example.invalid','Another-Strong-Password-456'),/No administrator account/);
    await assert.rejects(resetAdminPassword(db,'admin@example.invalid','weak'),/12–128/);
    const after=db.prepare('SELECT password FROM users WHERE role=\'admin\'').get() as {password:string};
    assert.equal(after.password,before.password);
    assert.equal((db.prepare('SELECT COUNT(*) n FROM auth_events').get() as {n:number}).n,0);
  } finally { db.close(); }
});
