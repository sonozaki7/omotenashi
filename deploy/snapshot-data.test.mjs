import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, mkdir, writeFile, readFile, readdir, cp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
const exec = promisify(execFile);
const helper = fileURLToPath(new URL('./snapshot-data.mjs', import.meta.url));

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'omotenashi-backup-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'source'); await mkdir(source);
  return { root, source, snapshot: join(root, 'snapshot') };
}

test('online snapshot restores committed WAL rows and files without source or stale WAL', async t => {
  const f = await fixture(t);
  const live = new DatabaseSync(join(f.source, 'customers.sqlite'));
  t.after(() => live.close());
  live.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE notes(id TEXT PRIMARY KEY, body TEXT); INSERT INTO notes VALUES('fictional-1','Fictional practice note');");
  await mkdir(join(f.source, 'uploads'));
  await writeFile(join(f.source, 'uploads', 'fictional.txt'), 'Fictional fixture only');
  await exec(process.execPath, [helper, f.source, f.snapshot]);
  assert((await readdir(f.source)).includes('customers.sqlite-wal'));
  assert(!(await readdir(f.snapshot)).some(name => /-(wal|shm|journal)$/.test(name)));
  live.exec("UPDATE notes SET body='Changed after snapshot'");
  const isolated = join(f.root, 'isolated-restore'); await cp(f.snapshot, isolated, { recursive: true });
  const restored = new DatabaseSync(join(isolated, 'customers.sqlite'), { readOnly: true });
  try {
    assert.equal(restored.prepare('SELECT body FROM notes WHERE id=?').get('fictional-1').body, 'Fictional practice note');
    assert.equal(Object.values(restored.prepare('PRAGMA integrity_check').get())[0], 'ok');
  } finally { restored.close(); }
  assert.equal(await readFile(join(isolated, 'uploads', 'fictional.txt'), 'utf8'), 'Fictional fixture only');
  const receipt = JSON.parse(await readFile(join(isolated, '.snapshot-receipt.json'), 'utf8'));
  assert.equal(receipt.sqliteFiles, 1); assert.equal(receipt.ordinaryFiles, 1);
  assert.equal(receipt.offHostVerified, false);
  await assert.rejects(exec(process.execPath, [helper, f.source, f.snapshot])); // no merging/overwrite
});

test('empty pre-durable app volume produces an explicit empty local receipt', async t => {
  const f = await fixture(t);
  await exec(process.execPath, [helper, f.source, f.snapshot]);
  const receipt = JSON.parse(await readFile(join(f.snapshot, '.snapshot-receipt.json'), 'utf8'));
  assert.equal(receipt.sqliteFiles, 0); assert.equal(receipt.ordinaryFiles, 0);
});

test('foreign key corruption fails closed rather than claiming a verified snapshot', async t => {
  const f = await fixture(t);
  const db = new DatabaseSync(join(f.source, 'rooms.sqlite'));
  db.exec('PRAGMA foreign_keys=OFF; CREATE TABLE parent(id INTEGER PRIMARY KEY); CREATE TABLE child(parent_id INTEGER REFERENCES parent(id)); INSERT INTO child VALUES(999);'); db.close();
  await assert.rejects(exec(process.execPath, [helper, f.source, f.snapshot]));
  await assert.rejects(readFile(join(f.snapshot, '.snapshot-receipt.json')));
});

test('refuses symlinks, orphan SQLite sidecars, and nested destinations', async t => {
  const f = await fixture(t);
  await symlink('/etc/passwd', join(f.source, 'unexpected-link'));
  await assert.rejects(exec(process.execPath, [helper, f.source, f.snapshot]));
  await rm(join(f.source, 'unexpected-link'));
  await writeFile(join(f.source, 'lost.sqlite-wal'), 'incomplete WAL');
  await assert.rejects(exec(process.execPath, [helper, f.source, join(f.root, 'other-snapshot')]));
  await assert.rejects(exec(process.execPath, [helper, f.source, join(f.source, 'nested')]));
});
