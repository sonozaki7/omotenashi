import { DatabaseSync } from 'node:sqlite';
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

export interface PersonalDocument { id: string; title: string; text: string; kind: 'text' | 'training'; updatedAt: string; }

/** Product-owned text only. Never stores provider credentials or sends anything externally. */
export class ContentStore {
  private readonly db: DatabaseSync;
  private readonly ownsDatabase: boolean;
  constructor(path: string | DatabaseSync) {
    this.ownsDatabase = typeof path === 'string';
    if (typeof path === 'string' && path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.db = typeof path === 'string' ? new DatabaseSync(path) : path;
    const accountForeignKey = this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='accounts'").get() ? ' REFERENCES accounts(id) ON DELETE CASCADE' : '';
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS personal_documents (
        id TEXT PRIMARY KEY, account_id TEXT NOT NULL${accountForeignKey}, title TEXT NOT NULL,
        body TEXT NOT NULL, kind TEXT NOT NULL, updated_at TEXT NOT NULL
      ); CREATE INDEX IF NOT EXISTS personal_documents_owner ON personal_documents(account_id);`);
    if (typeof path === 'string' && path !== ':memory:') chmodSync(path, 0o600);
  }
  private view(row: Record<string, unknown>): PersonalDocument {
    return { id: String(row.id), title: String(row.title), text: String(row.body), kind: row.kind as 'text' | 'training', updatedAt: String(row.updated_at) };
  }
  list(accountId: string): PersonalDocument[] {
    return this.db.prepare('SELECT id,title,body,kind,updated_at FROM personal_documents WHERE account_id=? ORDER BY updated_at DESC,id').all(accountId).map(row => this.view(row));
  }
  save(accountId: string, input: { title?: unknown; text?: unknown; kind?: unknown }): PersonalDocument {
    if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 160 || typeof input.text !== 'string' || !input.text.trim() || input.text.length > 100_000) throw new Error('Enter a title up to 160 characters and text up to 100,000 characters.');
    if (input.kind !== undefined && input.kind !== 'text' && input.kind !== 'training') throw new Error('Choose text or training content.');
    // Bound storage independently of paid state. Export/delete remain available after downgrade.
    const count = this.db.prepare('SELECT COUNT(*) AS n FROM personal_documents WHERE account_id=?').get(accountId)!;
    if (Number(count.n) >= 100) throw new Error('You have reached 100 saved documents. Export or remove an older document first.');
    const document: PersonalDocument = { id: randomUUID(), title: input.title.trim(), text: input.text, kind: input.kind === 'training' ? 'training' : 'text', updatedAt: new Date().toISOString() };
    this.db.prepare('INSERT INTO personal_documents VALUES(?,?,?,?,?,?)').run(document.id, accountId, document.title, document.text, document.kind, document.updatedAt);
    return document;
  }
  remove(accountId: string, id: string): boolean {
    return Number(this.db.prepare('DELETE FROM personal_documents WHERE account_id=? AND id=?').run(accountId, id).changes) > 0;
  }
  removeAccount(accountId: string): void { this.db.prepare('DELETE FROM personal_documents WHERE account_id=?').run(accountId); }
  close(): void { if (this.ownsDatabase) this.db.close(); }
}
