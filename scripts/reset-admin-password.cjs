#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const apiDir = path.resolve(__dirname, '../apps/api');
require('dotenv').config({ path: path.join(apiDir, '.env') });
const { migrateAuth } = require('../apps/api/dist/auth.js');
const { resetAdminPassword } = require('../apps/api/dist/admin-recovery.js');

function readSecret(prompt) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
    return Promise.reject(new Error('Run this recovery command in an interactive terminal so the password can be entered without echo.'));
  }
  return new Promise((resolve, reject) => {
    let value = '';
    process.stdout.write(prompt);
    const cleanup = () => {
      process.stdin.removeListener('data', onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write('\n');
    };
    const onData = chunk => {
      for (const character of chunk.toString('utf8')) {
        if (character === '\u0003') {
          cleanup();
          reject(new Error('Password recovery cancelled.'));
          return;
        }
        if (character === '\r' || character === '\n') {
          cleanup();
          resolve(value);
          return;
        }
        if (character === '\u007f' || character === '\b') {
          value = Array.from(value).slice(0, -1).join('');
          continue;
        }
        if (character >= ' ') value += character;
      }
    };
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('data', onData);
  });
}

(async () => {
  const email = process.argv[2];
  if (!email) throw new Error('Usage: npm run admin:reset -- administrator@example.com');
  const configuredPath = process.env.DATABASE_PATH || './data/portfolio.sqlite';
  const databasePath = path.isAbsolute(configuredPath) ? configuredPath : path.resolve(apiDir, configuredPath);
  if (!fs.existsSync(databasePath) || !fs.statSync(databasePath).isFile()) {
    throw new Error('Existing database file was not found. Refusing to create a new or empty database.');
  }
  const password = await readSecret('New administrator password (input hidden): ');
  const confirmation = await readSecret('Confirm new administrator password (input hidden): ');
  if (password !== confirmation) throw new Error('Passwords do not match. No account was changed.');
  const db = new DatabaseSync(databasePath);
  db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
  try {
    migrateAuth(db);
    const result = await resetAdminPassword(db, email, password);
    console.log('Administrator password reset completed.');
    console.log('Account: ' + email.trim().toLowerCase());
    console.log('Account status preserved: ' + result.accountStatus);
    console.log('Password hash: Argon2id');
    console.log('Existing sessions and outstanding recovery tokens were revoked.');
    if (result.accountStatus !== 'active') {
      console.warn('The account remains ' + result.accountStatus + '. Password reset does not override account suspension or disablement.');
    }
  } finally {
    db.close();
  }
})().catch(error => {
  console.error('Administrator password recovery failed: ' + (error && error.message ? error.message : 'Unexpected error.'));
  process.exitCode = 1;
});
