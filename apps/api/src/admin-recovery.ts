import type { DatabaseSync } from 'node:sqlite';
import { hashPasswordAsync, validEmail, validPassword } from './security';

export async function resetAdminPassword(db: DatabaseSync, email: string, password: string) {
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!validEmail(normalizedEmail)) throw new Error('A valid administrator email address is required.');
  if (!validPassword(password)) throw new Error('Password must contain 12–128 characters.');
  const admin = db.prepare("SELECT id,account_status FROM users WHERE email=? COLLATE NOCASE AND role='admin'")
    .get(normalizedEmail) as { id: number; account_status: string } | undefined;
  if (!admin) throw new Error('No administrator account matches that email address. No account was changed.');

  const passwordHash = await hashPasswordAsync(password);
  db.exec('BEGIN IMMEDIATE');
  try {
    const changed = db.prepare('UPDATE users SET password=?,password_changed_at=?,failed_login_count=0,locked_until=NULL WHERE id=? AND role=\'admin\'')
      .run(passwordHash, new Date().toISOString(), admin.id);
    if (!changed.changes) throw new Error('Administrator account changed during recovery. No session was issued.');
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(admin.id);
    db.prepare('DELETE FROM auth_tokens WHERE user_id=?').run(admin.id);
    db.prepare('DELETE FROM oauth_states WHERE user_id=?').run(admin.id);
    db.prepare('INSERT INTO auth_events(actor_user_id,subject_user_id,event,ip_hash,user_agent,metadata,created_at) VALUES(NULL,?, ?,NULL,?,?,?)')
      .run(admin.id, 'admin.password_reset.local_cli', 'local-cli', JSON.stringify({ source: 'local-cli', hash: 'argon2id' }), Date.now());
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return { ok: true, accountStatus: admin.account_status };
}
