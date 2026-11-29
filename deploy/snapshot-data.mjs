#!/usr/bin/env node
// Local safety copy only. Online backup includes committed SQLite WAL content.
import { DatabaseSync, backup } from 'node:sqlite';
import { chmod, copyFile, lstat, mkdir, open, readdir, writeFile } from 'node:fs/promises';
import { resolve, join, dirname, relative } from 'node:path';

const [sourceArg, destinationArg] = process.argv.slice(2);
if (!sourceArg || !destinationArg) throw new Error('Usage: snapshot-data.mjs SOURCE NEW_DESTINATION');
const source = resolve(sourceArg), destination = resolve(destinationArg);
if (source === destination || destination.startsWith(`${source}/`)) throw new Error('Destination must be outside the source');
await mkdir(destination, { mode: 0o700 }); // Never merge with an older snapshot.
const files = [];
async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await walk(path);
    else if (entry.isFile()) files.push(path);
    else throw new Error('Unsupported source entry (symlinks/devices are not followed)');
  }
}
await walk(source);
const databases = new Set();
for (const path of files) {
  const file = await open(path, 'r');
  try {
    const header = Buffer.alloc(16);
    await file.read(header, 0, 16, 0);
    if (header.toString() === 'SQLite format 3\0') databases.add(path);
    else if (/\.(sqlite|sqlite3|db)$/i.test(path)) throw new Error('Database file has no valid SQLite header; snapshot refused');
  } finally { await file.close(); }
}
let sqliteFiles = 0, ordinaryFiles = 0;
for (const path of files) {
  // Standalone SQLite snapshots must never carry stale sidecar files.
  const base = path.replace(/-(wal|shm|journal)$/, '');
  if (base !== path) {
    if (!databases.has(base)) throw new Error('SQLite sidecar without a recognized database; snapshot refused');
    continue;
  }
  const output = join(destination, relative(source, path));
  await mkdir(dirname(output), { recursive: true, mode: 0o700 });
  if (databases.has(path)) {
    const db = new DatabaseSync(path, { readOnly: true });
    try { await backup(db, output); } finally { db.close(); }
    const restored = new DatabaseSync(output);
    try {
      // Normalize the NEW standalone snapshot, never the live source. Opening a
      // WAL-mode copy read-only can create sidecars, so leave it in DELETE mode.
      restored.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE;');
      const rows = restored.prepare('PRAGMA integrity_check').all();
      if (rows.length !== 1 || Object.values(rows[0])[0] !== 'ok') throw new Error('SQLite integrity check failed');
      if (restored.prepare('PRAGMA foreign_key_check').all().length) throw new Error('SQLite foreign key check failed');
    } finally { restored.close(); }
    sqliteFiles++;
  } else {
    await copyFile(path, output);
    ordinaryFiles++;
  }
  await chmod(output, (await lstat(path)).mode & 0o777);
}
await writeFile(join(destination, '.snapshot-receipt.json'), JSON.stringify({
  createdAt: new Date().toISOString(), scope: 'LOCAL_PREDEPLOY_ONLY', sqliteFiles, ordinaryFiles,
  consistency: 'per-database online SQLite backup; ordinary files copied; no cross-database transaction guarantee',
  sqliteIntegrity: 'ok', foreignKeys: 'ok', offHostVerified: false,
}, null, 2) + '\n', { mode: 0o600 });
console.log(`LOCAL snapshot verified: ${sqliteFiles} SQLite databases, ${ordinaryFiles} ordinary files; not an off-host backup`);
