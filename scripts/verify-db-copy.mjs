import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {DatabaseSync} from 'node:sqlite';

const [source, copy] = process.argv.slice(2);
if (!source || !copy) throw Error('Usage: node scripts/verify-db-copy.mjs SOURCE.sqlite COPY.sqlite');

const quote = name => '"' + name.replaceAll('"', '""') + '"';
const schemaQuery = 'SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name';
const databases = [];
try {
  for (const path of [source, copy]) {
    const db = new DatabaseSync(path, {readOnly: true});
    databases.push(db);
    db.exec('PRAGMA busy_timeout=5000; BEGIN');
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
  }
  const [original, recovered] = databases;
  const schema = original.prepare(schemaQuery).all();
  assert.ok(isDeepStrictEqual(recovered.prepare(schemaQuery).all(), schema), 'Schemas differ');
  for (const pragma of ['user_version', 'application_id']) {
    assert.equal(recovered.prepare('PRAGMA ' + pragma).get()[pragma], original.prepare('PRAGMA ' + pragma).get()[pragma]);
  }

  let tableCount = 0;
  let rowCount = 0;
  for (const {type, name} of schema) {
    if (type !== 'table') continue;
    const columns = original.prepare('PRAGMA table_info(' + quote(name) + ')').all();
    const order = columns.map(({name}) => quote(name) + ' COLLATE BINARY').join(', ');
    const query = 'SELECT * FROM ' + quote(name) + ' ORDER BY ' + order;
    const statements = databases.map(db => db.prepare(query));
    statements.forEach(statement => statement.setReadBigInts(true));
    const [left, right] = statements.map(statement => statement.iterate());
    let index = 0;
    try {
      while (true) {
        const a = left.next(), b = right.next();
        assert.equal(a.done, b.done, 'Row counts differ in ' + name);
        if (a.done) break;
        index++;
        assert.ok(isDeepStrictEqual(a.value, b.value), 'Row differs in ' + name + ' at position ' + index);
      }
    } finally {
      left.return();
      right.return();
    }
    tableCount++;
    rowCount += index;
  }
  assert.ok(tableCount > 0, 'No tables found');
  console.log(`PASS: SQLite schemas, integrity, foreign keys and ${rowCount} rows across ${tableCount} tables match.`);
} finally {
  databases.forEach(db => db.close());
}
