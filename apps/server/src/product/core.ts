import { DatabaseSync, backup as sqliteBackup } from "node:sqlite";
import { chmodSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import type {
  AccessView, AccountView, CoreOptions, ExportedAccount, LoginResult, MembershipRole,
  PlanDefinition, PlanId, Product, SignupResult, UsageReservationResult,
  VerifiedSubscriptionSnapshot, WorkspaceKind,
} from "./types.js";

export const DEFAULT_PLANS: PlanDefinition[] = [
  { id: "free", product: "pinpoint", allowances: { reviews: 10 }, billingWindow: "month" },
  { id: "pro", product: "pinpoint", priceMinor: 399, currency: "USD", allowances: { reviews: 1000, voiceSeconds: 30 * 60, aiOperations: 100 }, billingWindow: "month" },
  { id: "free", product: "omotenashi", allowances: {}, billingWindow: "month" },
  { id: "venue", product: "omotenashi", priceMinor: 299, currency: "USD", allowances: { voiceSeconds: 30 * 60 }, maxStaff: 3, billingWindow: "month" },
];

const PASSWORD_MIN = 12;
const PASSWORD_MAX = 1024;
const PASSWORD_N = 16_384;
const PASSWORD_R = 8;
const PASSWORD_P = 1;
const PASSWORD_KEY_BYTES = 64;
const DUMMY_SALT = Buffer.from("g2-production-core-dummy-salt", "utf8");
const DUMMY_HASH = scryptSync("not-a-user-password", DUMMY_SALT, PASSWORD_KEY_BYTES, { N: PASSWORD_N, r: PASSWORD_R, p: PASSWORD_P, maxmem: 64 * 1024 * 1024 });

export class CoreError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}
export class AuthError extends CoreError { constructor() { super("INVALID_CREDENTIALS", "Email or password is not correct."); } }
export class QuotaError extends CoreError { constructor() { super("USAGE_LIMIT_REACHED", "This allowance is not available."); } }

function nowMs(): number { return Date.now(); }
function asMs(value: unknown): number | undefined { return value === null || value === undefined ? undefined : Number(value); }
function normalizedEmail(email: string): string {
  const value = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) || value.length > 320) throw new CoreError("INVALID_EMAIL", "Enter a valid email address.");
  return value;
}
function validatePassword(password: string): void {
  if (typeof password !== "string" || password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
    throw new CoreError("INVALID_PASSWORD", `Password must be ${PASSWORD_MIN}-${PASSWORD_MAX} characters.`);
  }
}
function hashValue(value: string): Buffer { return createHash("sha256").update(value, "utf8").digest(); }
function token(): string { return randomBytes(32).toString("base64url"); }
function secureEqual(a: Buffer, b: Buffer): boolean { return a.length === b.length && timingSafeEqual(a, b); }
function passwordHash(password: string, salt = randomBytes(16)): { salt: Buffer; hash: Buffer } {
  return { salt, hash: scryptSync(password, salt, PASSWORD_KEY_BYTES, { N: PASSWORD_N, r: PASSWORD_R, p: PASSWORD_P, maxmem: 64 * 1024 * 1024 }) };
}
function periodStartMs(timestamp: number): number {
  const d = new Date(timestamp);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
}
function rowAccount(row: any): AccountView { return { id: String(row.id), email: String(row.email), createdAtMs: Number(row.created_at_ms) }; }

export class ProductionCore {
  readonly db: DatabaseSync;
  readonly billingProvider?: "stripe";
  private billingReady = false;
  private readonly plans: PlanDefinition[];
  private readonly loginMaxFailures: number;
  private readonly loginWindowMs: number;
  private readonly loginLockMs: number;
  private readonly sessionTtlMs: number;
  private readonly reservationTtlMs: number;

  constructor(path: string, options: CoreOptions = {}) {
    if (path !== ":memory:") {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      try { chmodSync(dirname(path), 0o700); } catch { /* parent may be managed by the host */ }
    }
    this.db = new DatabaseSync(path);
    this.billingProvider = options.billingProvider;
    this.billingReady = options.billingProvider === "stripe";
    this.plans = options.plans?.map((plan) => ({ ...plan, allowances: { ...plan.allowances } })) ?? DEFAULT_PLANS.map((plan) => ({ ...plan, allowances: { ...plan.allowances } }));
    this.loginMaxFailures = options.login?.maxFailures ?? 5;
    this.loginWindowMs = options.login?.windowMs ?? 15 * 60_000;
    this.loginLockMs = options.login?.lockMs ?? 15 * 60_000;
    this.sessionTtlMs = options.sessionTtlMs ?? 30 * 24 * 60 * 60_000;
    this.reservationTtlMs = options.reservationTtlMs ?? 15 * 60_000;
    this.db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;");
    this.migrate();
    this.migrateBillingState();
    if (path !== ":memory:") { try { chmodSync(path, 0o600); } catch { /* best effort on unusual filesystems */ } }
  }

  private migrate(): void {
    this.db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at_ms INTEGER NOT NULL);");
    const current = Number(this.db.prepare("SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations").get()!.version);
    if (current >= 1) return;
    this.db.exec("BEGIN IMMEDIATE");
    try { this.db.exec(`
      CREATE TABLE accounts (
        id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, email_key TEXT NOT NULL UNIQUE,
        password_salt BLOB NOT NULL, password_hash BLOB NOT NULL, recovery_secret_hash BLOB,
        created_at_ms INTEGER NOT NULL
      );
      CREATE TABLE workspaces (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('personal','venue')),
        created_by_account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, created_at_ms INTEGER NOT NULL
      );
      CREATE TABLE workspace_members (
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK(role IN ('owner','staff')), created_at_ms INTEGER NOT NULL,
        PRIMARY KEY(workspace_id, account_id)
      );
      CREATE TABLE sessions (
        token_hash BLOB PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        created_at_ms INTEGER NOT NULL, expires_at_ms INTEGER NOT NULL, revoked_at_ms INTEGER
      );
      CREATE INDEX sessions_account_idx ON sessions(account_id, expires_at_ms);
      CREATE TABLE login_attempts (
        email_hash BLOB PRIMARY KEY, window_started_at_ms INTEGER NOT NULL,
        failures INTEGER NOT NULL, locked_until_ms INTEGER NOT NULL
      );
      CREATE TABLE devices (
        id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        token_hash BLOB NOT NULL UNIQUE, label TEXT NOT NULL, created_at_ms INTEGER NOT NULL, revoked_at_ms INTEGER
      );
      CREATE INDEX devices_account_idx ON devices(account_id, revoked_at_ms);
      CREATE TABLE billing_events (
        provider TEXT NOT NULL, event_id TEXT NOT NULL, event_created_at_ms INTEGER NOT NULL,
        received_at_ms INTEGER NOT NULL, PRIMARY KEY(provider, event_id)
      );
      CREATE TABLE billing_subscriptions (
        subject_type TEXT NOT NULL CHECK(subject_type IN ('account','workspace')), subject_id TEXT NOT NULL,
        product TEXT NOT NULL, provider TEXT NOT NULL, provider_customer_id TEXT NOT NULL,
        provider_subscription_id TEXT NOT NULL, price_id TEXT NOT NULL, plan_id TEXT NOT NULL,
        status TEXT NOT NULL, current_period_end_ms INTEGER, cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
        refunded_at_ms INTEGER, state_version_ms INTEGER NOT NULL, last_event_id TEXT NOT NULL,
        last_event_created_at_ms INTEGER NOT NULL, updated_at_ms INTEGER NOT NULL,
        PRIMARY KEY(subject_type, subject_id, product), UNIQUE(provider, provider_subscription_id)
      );
      CREATE TABLE usage_reservations (
        id TEXT PRIMARY KEY, subject_type TEXT NOT NULL CHECK(subject_type IN ('account','workspace')), subject_id TEXT NOT NULL,
        product TEXT NOT NULL, meter TEXT NOT NULL, logical_request_id TEXT NOT NULL,
        period_start_ms INTEGER NOT NULL, amount INTEGER NOT NULL CHECK(amount > 0), status TEXT NOT NULL CHECK(status IN ('reserved','committed','released')),
        created_at_ms INTEGER NOT NULL, expires_at_ms INTEGER NOT NULL, committed_at_ms INTEGER,
        UNIQUE(subject_type, subject_id, product, meter, logical_request_id)
      );
      CREATE INDEX usage_window_idx ON usage_reservations(subject_type, subject_id, product, meter, period_start_ms, status);
      INSERT INTO schema_migrations(version, applied_at_ms) VALUES (1, strftime('%s','now') * 1000);
      PRAGMA user_version = 1;
    `); this.db.exec("COMMIT"); }
    catch (error) { try { this.db.exec("ROLLBACK"); } catch { /* preserve original error */ } throw error; }
  }

  private migrateBillingState(): void {
    this.tx(() => {
      const columns = new Set(this.db.prepare("PRAGMA table_info(billing_subscriptions)").all().map(row => String(row.name)));
      if (!columns.has("subscription_created_at_ms")) this.db.exec("ALTER TABLE billing_subscriptions ADD COLUMN subscription_created_at_ms INTEGER");
      if (!columns.has("past_due_since_ms")) this.db.exec("ALTER TABLE billing_subscriptions ADD COLUMN past_due_since_ms INTEGER");
      this.db.prepare("INSERT OR IGNORE INTO schema_migrations(version,applied_at_ms) VALUES(2,?)").run(Date.now());
      this.db.exec("PRAGMA user_version=2");
    });
  }
  /** Only the verified server-side gateway may enable paid reads after startup. */
  setBillingReady(ready: boolean): void { this.billingReady = ready && this.billingProvider === "stripe"; }

  close(): void { this.db.close(); }

  private tx<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try { const result = work(); this.db.exec("COMMIT"); return result; }
    catch (error) { try { this.db.exec("ROLLBACK"); } catch { /* preserve original error */ } throw error; }
  }

  private findPlan(product: Product, planId: PlanId): PlanDefinition | undefined {
    return this.plans.find((plan) => plan.product === product && plan.id === planId);
  }
  private freePlan(product: Product): PlanDefinition {
    return this.plans.find((plan) => plan.product === product && plan.id === "free") ?? { id: "free", product, allowances: {}, billingWindow: "month" };
  }
  private issueSession(accountId: string, atMs: number): string {
    const raw = token();
    this.db.prepare("INSERT INTO sessions(token_hash, account_id, created_at_ms, expires_at_ms) VALUES(:hash,:account,:created,:expires)").run({ hash: hashValue(raw), account: accountId, created: atMs, expires: atMs + this.sessionTtlMs });
    return raw;
  }
  private accountById(id: string): any {
    return this.db.prepare("SELECT id,email,created_at_ms FROM accounts WHERE id=:id").get({ id });
  }
  private requireAccount(id: string): any {
    const row = this.accountById(id); if (!row) throw new CoreError("ACCOUNT_NOT_FOUND", "Account was not found."); return row;
  }

  signup(email: string, password: string, atMs = nowMs()): SignupResult {
    const emailKey = normalizedEmail(email); validatePassword(password);
    return this.tx(() => {
      if (this.db.prepare("SELECT 1 FROM accounts WHERE email_key=:email").get({ email: emailKey })) throw new CoreError("SIGNUP_UNAVAILABLE", "Unable to create the account.");
      const accountId = randomUUID();
      const workspaceId = randomUUID();
      const recoverySecret = token();
      const pass = passwordHash(password);
      this.db.prepare("INSERT INTO accounts(id,email,email_key,password_salt,password_hash,recovery_secret_hash,created_at_ms) VALUES(:id,:email,:key,:salt,:password,:recovery,:created)").run({ id: accountId, email: emailKey, key: emailKey, salt: pass.salt, password: pass.hash, recovery: hashValue(recoverySecret), created: atMs });
      this.db.prepare("INSERT INTO workspaces(id,name,kind,created_by_account_id,created_at_ms) VALUES(:id,:name,'personal',:account,:created)").run({ id: workspaceId, name: "Personal", account: accountId, created: atMs });
      this.db.prepare("INSERT INTO workspace_members(workspace_id,account_id,role,created_at_ms) VALUES(:workspace,:account,'owner',:created)").run({ workspace: workspaceId, account: accountId, created: atMs });
      return { accountId, workspaceId, sessionToken: this.issueSession(accountId, atMs), recoverySecret };
    });
  }

  login(email: string, password: string, atMs = nowMs()): LoginResult {
    let emailKey: string;
    try { emailKey = normalizedEmail(email); } catch { throw new AuthError(); }
    const result = this.tx(() => {
      const emailHash = hashValue(emailKey);
      const attempt = this.db.prepare("SELECT * FROM login_attempts WHERE email_hash=:hash").get({ hash: emailHash });
      const account = this.db.prepare("SELECT id,password_salt,password_hash FROM accounts WHERE email_key=:email").get({ email: emailKey });
      const salt = account?.password_salt ? Buffer.from(account.password_salt as Uint8Array) : DUMMY_SALT;
      const expected = account?.password_hash ? Buffer.from(account.password_hash as Uint8Array) : DUMMY_HASH;
      // Bound the input before the expensive KDF. The HTTP layer should also bound the body,
      // but this library must remain safe when called directly.
      const candidate = typeof password === "string" && password.length <= PASSWORD_MAX ? password : "\u0000invalid-password";
      const supplied = scryptSync(candidate, salt, PASSWORD_KEY_BYTES, { N: PASSWORD_N, r: PASSWORD_R, p: PASSWORD_P, maxmem: 64 * 1024 * 1024 });
      const locked = attempt && Number(attempt.locked_until_ms) > atMs;
      const correct = !locked && secureEqual(supplied, expected);
      if (!account || !correct) {
        if (locked) return null;
        let failures = attempt && atMs - Number(attempt.window_started_at_ms) <= this.loginWindowMs ? Number(attempt.failures) + 1 : 1;
        const windowStarted = attempt && atMs - Number(attempt.window_started_at_ms) <= this.loginWindowMs ? Number(attempt.window_started_at_ms) : atMs;
        const lockedUntil = failures >= this.loginMaxFailures ? atMs + this.loginLockMs : 0;
        this.db.prepare("INSERT INTO login_attempts(email_hash,window_started_at_ms,failures,locked_until_ms) VALUES(:hash,:window,:failures,:locked) ON CONFLICT(email_hash) DO UPDATE SET window_started_at_ms=excluded.window_started_at_ms, failures=excluded.failures, locked_until_ms=excluded.locked_until_ms").run({ hash: emailHash, window: windowStarted, failures, locked: lockedUntil });
        return null;
      }
      this.db.prepare("DELETE FROM login_attempts WHERE email_hash=:hash").run({ hash: emailHash });
      return { accountId: String(account.id), sessionToken: this.issueSession(String(account.id), atMs) };
    });
    if (!result) throw new AuthError();
    return result;
  }

  authenticateSession(sessionToken: string, atMs = nowMs()): AccountView | null {
    if (typeof sessionToken !== "string" || sessionToken.length < 20) return null;
    const row = this.db.prepare("SELECT a.id,a.email,a.created_at_ms FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token_hash=:hash AND s.revoked_at_ms IS NULL AND s.expires_at_ms>:now").get({ hash: hashValue(sessionToken), now: atMs });
    return row ? rowAccount(row) : null;
  }
  revokeSession(sessionToken: string, atMs = nowMs()): void { this.db.prepare("UPDATE sessions SET revoked_at_ms=:at WHERE token_hash=:hash AND revoked_at_ms IS NULL").run({ at: atMs, hash: hashValue(sessionToken) }); }
  revokeAllSessions(accountId: string, atMs = nowMs()): void { this.requireAccount(accountId); this.db.prepare("UPDATE sessions SET revoked_at_ms=:at WHERE account_id=:account AND revoked_at_ms IS NULL").run({ at: atMs, account: accountId }); }

  rotateRecoverySecret(accountId: string): string {
    this.requireAccount(accountId);
    const secret = token();
    this.db.prepare("UPDATE accounts SET recovery_secret_hash=:hash WHERE id=:id").run({ hash: hashValue(secret), id: accountId });
    return secret;
  }

  recoverPassword(email: string, recoverySecret: string, newPassword: string, atMs = nowMs()): boolean {
    const emailKey = normalizedEmail(email);
    try { validatePassword(newPassword); } catch { return false; }
    return this.tx(() => {
      const account = this.db.prepare("SELECT id,recovery_secret_hash FROM accounts WHERE email_key=:email").get({ email: emailKey });
      if (!account?.recovery_secret_hash || typeof recoverySecret !== "string") return false;
      const valid = secureEqual(hashValue(recoverySecret), Buffer.from(account.recovery_secret_hash as Uint8Array));
      if (!valid) return false;
      const pass = passwordHash(newPassword);
      // Replace the consumed secret without returning it. The user may rotate it after signing in.
      this.db.prepare("UPDATE accounts SET password_salt=:salt,password_hash=:password,recovery_secret_hash=:recovery WHERE id=:id").run({ salt: pass.salt, password: pass.hash, recovery: hashValue(token()), id: String(account.id) });
      this.db.prepare("UPDATE sessions SET revoked_at_ms=:at WHERE account_id=:account AND revoked_at_ms IS NULL").run({ at: atMs, account: String(account.id) });
      this.db.prepare("DELETE FROM login_attempts WHERE email_hash=?").run(hashValue(emailKey));
      return true;
    });
  }

  createVenueWorkspace(accountId: string, name: string, atMs = nowMs()): string {
    this.requireAccount(accountId); const cleanName = name.trim(); if (!cleanName || cleanName.length > 160) throw new CoreError("INVALID_WORKSPACE", "Enter a workspace name.");
    const workspaceId = randomUUID();
    this.tx(() => {
      this.db.prepare("INSERT INTO workspaces(id,name,kind,created_by_account_id,created_at_ms) VALUES(:id,:name,'venue',:account,:created)").run({ id: workspaceId, name: cleanName, account: accountId, created: atMs });
      this.db.prepare("INSERT INTO workspace_members(workspace_id,account_id,role,created_at_ms) VALUES(:workspace,:account,'owner',:created)").run({ workspace: workspaceId, account: accountId, created: atMs });
    });
    return workspaceId;
  }
  addWorkspaceMember(actorAccountId: string, workspaceId: string, memberAccountId: string, role: MembershipRole = "staff", atMs = nowMs()): void {
    if (role !== "staff" && role !== "owner") throw new CoreError("INVALID_ROLE", "Unsupported workspace role.");
    this.requireRole(actorAccountId, workspaceId, "owner"); this.requireAccount(memberAccountId);
    this.db.prepare("INSERT INTO workspace_members(workspace_id,account_id,role,created_at_ms) VALUES(:workspace,:account,:role,:created) ON CONFLICT(workspace_id,account_id) DO UPDATE SET role=excluded.role").run({ workspace: workspaceId, account: memberAccountId, role, created: atMs });
  }
  removeWorkspaceMember(actorAccountId: string, workspaceId: string, memberAccountId: string): void {
    this.requireRole(actorAccountId, workspaceId, "owner");
    const member = this.db.prepare("SELECT role FROM workspace_members WHERE workspace_id=:workspace AND account_id=:account").get({ workspace: workspaceId, account: memberAccountId });
    if (!member) return;
    if (String(member.role) === "owner") throw new CoreError("OWNER_REQUIRED", "A workspace needs an owner.");
    this.db.prepare("DELETE FROM workspace_members WHERE workspace_id=:workspace AND account_id=:account").run({ workspace: workspaceId, account: memberAccountId });
  }
  workspaceRole(accountId: string, workspaceId: string): MembershipRole | null {
    const row = this.db.prepare("SELECT role FROM workspace_members WHERE workspace_id=:workspace AND account_id=:account").get({ workspace: workspaceId, account: accountId });
    return row ? String(row.role) as MembershipRole : null;
  }
  listWorkspaces(accountId: string): Array<{ id: string; name: string; kind: WorkspaceKind; role: MembershipRole; createdAtMs: number }> {
    this.requireAccount(accountId);
    return (this.db.prepare("SELECT w.id,w.name,w.kind,m.role,w.created_at_ms FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id WHERE m.account_id=:account ORDER BY w.created_at_ms").all({ account: accountId }) as any[])
      .map((row) => ({ id: String(row.id), name: String(row.name), kind: String(row.kind) as WorkspaceKind, role: String(row.role) as MembershipRole, createdAtMs: Number(row.created_at_ms) }));
  }
  private requireRole(accountId: string, workspaceId: string, role?: MembershipRole): void {
    const current = this.workspaceRole(accountId, workspaceId);
    if (!current || (role && current !== role)) throw new CoreError("FORBIDDEN", "You do not have access to this workspace.");
  }

  enrollDevice(accountId: string, label: string, atMs = nowMs()): { deviceId: string; deviceToken: string } {
    this.requireAccount(accountId); const cleanLabel = label.trim(); if (!cleanLabel || cleanLabel.length > 120) throw new CoreError("INVALID_DEVICE", "Enter a device label.");
    const deviceId = randomUUID(); const deviceToken = token();
    this.db.prepare("INSERT INTO devices(id,account_id,token_hash,label,created_at_ms) VALUES(:id,:account,:hash,:label,:created)").run({ id: deviceId, account: accountId, hash: hashValue(deviceToken), label: cleanLabel, created: atMs });
    return { deviceId, deviceToken };
  }
  authenticateDevice(accountId: string, deviceToken: string): { deviceId: string; label: string } | null {
    const row = this.db.prepare("SELECT id,label FROM devices WHERE account_id=:account AND token_hash=:hash AND revoked_at_ms IS NULL").get({ account: accountId, hash: hashValue(deviceToken) });
    return row ? { deviceId: String(row.id), label: String(row.label) } : null;
  }
  revokeDevice(accountId: string, deviceId: string, atMs = nowMs()): void { this.requireAccount(accountId); this.db.prepare("UPDATE devices SET revoked_at_ms=:at WHERE id=:id AND account_id=:account").run({ at: atMs, id: deviceId, account: accountId }); }

  applyVerifiedSubscriptionSnapshot(snapshot: VerifiedSubscriptionSnapshot, receivedAtMs = nowMs()): { applied: boolean; duplicate: boolean } {
    if (this.billingProvider !== "stripe" || snapshot.verified !== true || snapshot.provider !== "stripe") throw new CoreError("BILLING_UNAVAILABLE", "Billing state is not available.");
    if (!snapshot.eventId || !snapshot.providerSubscriptionId || !snapshot.providerCustomerId || (!snapshot.accountId && !snapshot.workspaceId) || (snapshot.accountId && snapshot.workspaceId)) throw new CoreError("INVALID_BILLING_STATE", "Billing state is incomplete.");
    const subjectType = snapshot.workspaceId ? "workspace" : "account";
    const subjectId = String(snapshot.workspaceId ?? snapshot.accountId);
    const workspace = subjectType === "workspace" ? this.db.prepare("SELECT id FROM workspaces WHERE id=:id").get({ id: subjectId }) : this.db.prepare("SELECT id FROM accounts WHERE id=:id").get({ id: subjectId });
    if (!workspace) throw new CoreError("INVALID_BILLING_STATE", "Billing owner was not found.");
    const plan = this.findPlan(snapshot.product, snapshot.planId);
    if (!plan || (plan.priceId && plan.priceId !== snapshot.priceId)) throw new CoreError("INVALID_BILLING_STATE", "Billing price is not configured.");
    return this.tx(() => {
      const inserted = this.db.prepare("INSERT OR IGNORE INTO billing_events(provider,event_id,event_created_at_ms,received_at_ms) VALUES(:provider,:event,:created,:received)").run({ provider: snapshot.provider, event: snapshot.eventId, created: snapshot.eventCreatedAtMs, received: receivedAtMs });
      if (Number(inserted.changes) === 0) return { applied: false, duplicate: true };
      const existing = this.db.prepare("SELECT * FROM billing_subscriptions WHERE subject_type=:type AND subject_id=:id AND product=:product").get({ type: subjectType, id: subjectId, product: snapshot.product });
      const sameSubscription = existing?.provider_subscription_id === snapshot.providerSubscriptionId;
      const subscriptionCreated = snapshot.subscriptionCreatedAtMs ?? snapshot.eventCreatedAtMs;
      if (existing && !sameSubscription && subscriptionCreated <= Number(existing.subscription_created_at_ms ?? existing.last_event_created_at_ms)) return { applied: false, duplicate: false };
      const incomingVersion = snapshot.stateVersionMs ?? snapshot.eventCreatedAtMs;
      const refundedAt = snapshot.refundedAtMs ?? (sameSubscription ? existing?.refunded_at_ms : null);
      const pastDueSince = snapshot.status === "past_due" ? (sameSubscription && existing?.status === "past_due" ? existing?.past_due_since_ms ?? receivedAtMs : receivedAtMs) : null;
      if (existing && (incomingVersion < Number(existing.state_version_ms) || (incomingVersion === Number(existing.state_version_ms) && (snapshot.eventCreatedAtMs < Number(existing.last_event_created_at_ms) || (snapshot.eventCreatedAtMs === Number(existing.last_event_created_at_ms) && snapshot.eventId <= String(existing.last_event_id)))))) return { applied: false, duplicate: false };
      this.db.prepare(`INSERT INTO billing_subscriptions(subject_type,subject_id,product,provider,provider_customer_id,provider_subscription_id,price_id,plan_id,status,current_period_end_ms,cancel_at_period_end,refunded_at_ms,state_version_ms,last_event_id,last_event_created_at_ms,updated_at_ms)
        VALUES(:type,:id,:product,'stripe',:customer,:subscription,:price,:plan,:status,:period,:cancel,:refunded,:version,:event,:eventCreated,:updated)
        ON CONFLICT(subject_type,subject_id,product) DO UPDATE SET provider_customer_id=excluded.provider_customer_id,provider_subscription_id=excluded.provider_subscription_id,price_id=excluded.price_id,plan_id=excluded.plan_id,status=excluded.status,current_period_end_ms=excluded.current_period_end_ms,cancel_at_period_end=excluded.cancel_at_period_end,refunded_at_ms=excluded.refunded_at_ms,state_version_ms=excluded.state_version_ms,last_event_id=excluded.last_event_id,last_event_created_at_ms=excluded.last_event_created_at_ms,updated_at_ms=excluded.updated_at_ms`).run({ type: subjectType, id: subjectId, product: snapshot.product, customer: snapshot.providerCustomerId, subscription: snapshot.providerSubscriptionId, price: snapshot.priceId, plan: snapshot.planId, status: snapshot.status, period: snapshot.currentPeriodEndMs ?? null, cancel: snapshot.cancelAtPeriodEnd ? 1 : 0, refunded: refundedAt ?? null, version: incomingVersion, event: snapshot.eventId, eventCreated: snapshot.eventCreatedAtMs, updated: receivedAtMs });
      this.db.prepare("UPDATE billing_subscriptions SET subscription_created_at_ms=?,past_due_since_ms=? WHERE subject_type=? AND subject_id=? AND product=?").run(subscriptionCreated, pastDueSince, subjectType, subjectId, snapshot.product);
      return { applied: true, duplicate: false };
    });
  }

  getAccess(accountId: string, product: Product, workspaceId?: string, atMs = nowMs()): AccessView {
    let subjectType: "account" | "workspace" = "account"; let subjectId = accountId;
    if (workspaceId) { this.requireRole(accountId, workspaceId); subjectType = "workspace"; subjectId = workspaceId; }
    const free = this.freePlan(product);
    const base: AccessView = { product, subjectId, planId: free.id, status: "free", cancelAtPeriodEnd: false, allowances: { ...free.allowances }, maxStaff: free.maxStaff };
    if (this.billingProvider !== "stripe" || !this.billingReady) return base;
    const row = this.db.prepare("SELECT * FROM billing_subscriptions WHERE subject_type=:type AND subject_id=:id AND product=:product").get({ type: subjectType, id: subjectId, product });
    if (!row) return base;
    const refunded = row.refunded_at_ms !== null;
    const periodEnd = asMs(row.current_period_end_ms);
    const status = String(row.status) as AccessView["status"];
    const inGrace = status === "past_due" && Number(row.past_due_since_ms ?? 0) + 3 * 24 * 60 * 60_000 > atMs;
    const usableStatus = status === "active" || status === "trialing" || inGrace;
    const withinPeriod = periodEnd !== undefined && Number.isFinite(periodEnd) && periodEnd > atMs;
    const plan = this.findPlan(product, String(row.plan_id));
    if (refunded || !usableStatus || !withinPeriod || !plan) return { ...base, status: refunded ? "refunded" : "free", currentPeriodEndMs: periodEnd };
    return { product, subjectId, planId: plan.id, priceId: String(row.price_id), status, currentPeriodEndMs: periodEnd, cancelAtPeriodEnd: Boolean(row.cancel_at_period_end), allowances: { ...plan.allowances }, maxStaff: plan.maxStaff };
  }

  reserveUsage(accountId: string, product: Product, meter: string, amount: number, logicalRequestId: string, workspaceId?: string, atMs = nowMs()): UsageReservationResult {
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 10_000_000 || !logicalRequestId || logicalRequestId.length > 200) throw new CoreError("INVALID_USAGE_REQUEST", "Usage request is invalid.");
    let subjectType: "account" | "workspace" = "account"; let subjectId = accountId;
    if (workspaceId) { this.requireRole(accountId, workspaceId); subjectType = "workspace"; subjectId = workspaceId; }
    const period = periodStartMs(atMs);
    return this.tx(() => {
      // Re-read the server-derived plan while holding the writer lock. A refund or
      // cancellation committed by another process cannot race this reservation.
      const access = this.getAccess(accountId, product, workspaceId, atMs); const allowance = access.allowances[meter] ?? 0;
      if (!Number.isSafeInteger(allowance) || allowance <= 0) throw new QuotaError();
      const existing = this.db.prepare("SELECT * FROM usage_reservations WHERE subject_type=:type AND subject_id=:subject AND product=:product AND meter=:meter AND logical_request_id=:request").get({ type: subjectType, subject: subjectId, product, meter, request: logicalRequestId });
      if (existing && (Number(existing.amount) !== amount || Number(existing.period_start_ms) !== period)) throw new CoreError("REQUEST_CONFLICT", "This operation key belongs to a different request or allowance period.");
      if (existing && String(existing.status) === "reserved" && Number(existing.expires_at_ms) <= atMs) throw new CoreError("REQUEST_EXPIRED", "This operation expired. Start a new action only after checking the previous result.");
      if (existing && (String(existing.status) === "committed" || String(existing.status) === "released" || (String(existing.status) === "reserved" && Number(existing.expires_at_ms) > atMs))) return this.reservationResult(existing, allowance, atMs, true);
      const usedRow = this.db.prepare("SELECT COALESCE(SUM(amount),0) AS used FROM usage_reservations WHERE subject_type=:type AND subject_id=:subject AND product=:product AND meter=:meter AND period_start_ms=:period AND (status='committed' OR (status='reserved' AND expires_at_ms>:now))").get({ type: subjectType, subject: subjectId, product, meter, period, now: atMs });
      const used = Number(usedRow?.used ?? 0);
      if (used + amount > allowance) throw new QuotaError();
      const id = existing ? String(existing.id) : randomUUID();
      if (existing) this.db.prepare("UPDATE usage_reservations SET period_start_ms=:period,amount=:amount,status='reserved',created_at_ms=:created,expires_at_ms=:expires,committed_at_ms=NULL WHERE id=:id").run({ period, amount, created: atMs, expires: atMs + this.reservationTtlMs, id });
      else this.db.prepare("INSERT INTO usage_reservations(id,subject_type,subject_id,product,meter,logical_request_id,period_start_ms,amount,status,created_at_ms,expires_at_ms) VALUES(:id,:type,:subject,:product,:meter,:request,:period,:amount,'reserved',:created,:expires)").run({ id, type: subjectType, subject: subjectId, product, meter, request: logicalRequestId, period, amount, created: atMs, expires: atMs + this.reservationTtlMs });
      const row = this.db.prepare("SELECT * FROM usage_reservations WHERE id=:id").get({ id });
      return this.reservationResult(row, allowance, atMs, false);
    });
  }
  private reservationResult(row: any, allowance: number, atMs: number, retry: boolean): UsageReservationResult {
    const usedRow = this.db.prepare("SELECT COALESCE(SUM(amount),0) AS used FROM usage_reservations WHERE subject_type=:type AND subject_id=:subject AND product=:product AND meter=:meter AND period_start_ms=:period AND (status='committed' OR (status='reserved' AND expires_at_ms>:now))").get({ type: row.subject_type, subject: row.subject_id, product: row.product, meter: row.meter, period: row.period_start_ms, now: atMs });
    const used = Number(usedRow?.used ?? 0);
    return { reservationId: String(row.id), logicalRequestId: String(row.logical_request_id), subjectId: String(row.subject_id), meter: String(row.meter), amount: Number(row.amount), status: String(row.status) as UsageReservationResult["status"], periodStartMs: Number(row.period_start_ms), allowance, used, remaining: Math.max(0, allowance - used), retry };
  }
  commitUsageReservation(accountId: string, reservationId: string, atMs = nowMs()): boolean {
    const row = this.db.prepare("SELECT * FROM usage_reservations WHERE id=:id").get({ id: reservationId }); if (!row || String(row.status) !== "reserved") return false;
    if (String(row.subject_type) === "workspace") this.requireRole(accountId, String(row.subject_id)); else if (String(row.subject_id) !== accountId) throw new CoreError("FORBIDDEN", "You do not have access to this reservation.");
    if (Number(row.expires_at_ms) <= atMs) return false;
    const result = this.db.prepare("UPDATE usage_reservations SET status='committed',committed_at_ms=:at WHERE id=:id AND status='reserved' AND expires_at_ms>:now").run({ at: atMs, id: reservationId, now: atMs }); return Number(result.changes) === 1;
  }
  releaseUsageReservation(accountId: string, reservationId: string, atMs = nowMs()): boolean {
    const row = this.db.prepare("SELECT * FROM usage_reservations WHERE id=:id").get({ id: reservationId }); if (!row) return false;
    if (String(row.subject_type) === "workspace") this.requireRole(accountId, String(row.subject_id)); else if (String(row.subject_id) !== accountId) throw new CoreError("FORBIDDEN", "You do not have access to this reservation.");
    const result = this.db.prepare("UPDATE usage_reservations SET status='released',committed_at_ms=:at WHERE id=:id AND status='reserved'").run({ at: atMs, id: reservationId }); return Number(result.changes) === 1;
  }
  usage(accountId: string, product: Product, meter: string, workspaceId?: string, atMs = nowMs()): { used: number; allowance: number; remaining: number; periodStartMs: number } {
    let subjectType: "account" | "workspace" = "account"; let subjectId = accountId; if (workspaceId) { this.requireRole(accountId, workspaceId); subjectType = "workspace"; subjectId = workspaceId; }
    const access = this.getAccess(accountId, product, workspaceId, atMs); const allowance = access.allowances[meter] ?? 0; const period = periodStartMs(atMs);
    const row = this.db.prepare("SELECT COALESCE(SUM(amount),0) AS used FROM usage_reservations WHERE subject_type=:type AND subject_id=:subject AND product=:product AND meter=:meter AND period_start_ms=:period AND (status='committed' OR (status='reserved' AND expires_at_ms>:now))").get({ type: subjectType, subject: subjectId, product, meter, period, now: atMs });
    const used = Number(row?.used ?? 0); return { used, allowance, remaining: Math.max(0, allowance - used), periodStartMs: period };
  }

  async backup(destinationPath: string): Promise<void> {
    mkdirSync(dirname(destinationPath), { recursive: true, mode: 0o700 });
    await sqliteBackup(this.db, destinationPath);
    try { chmodSync(destinationPath, 0o600); } catch { /* best effort */ }
  }

  exportAccount(accountId: string): ExportedAccount {
    const account = this.requireAccount(accountId); const workspaces = this.db.prepare("SELECT w.id,w.name,w.kind,w.created_at_ms,m.role FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id WHERE m.account_id=:account ORDER BY w.created_at_ms").all({ account: accountId });
    const devices = this.db.prepare("SELECT id,label,created_at_ms,revoked_at_ms FROM devices WHERE account_id=:account ORDER BY created_at_ms").all({ account: accountId }).map((row: any) => ({ id: String(row.id), label: String(row.label), createdAtMs: Number(row.created_at_ms), ...(row.revoked_at_ms === null ? {} : { revokedAtMs: Number(row.revoked_at_ms) }) }));
    // Staff can export their own account data but must not receive a venue owner's
    // provider/customer identifiers, price, subscription state, or pooled usage ledger.
    const subscriptions = this.db.prepare("SELECT subject_type,subject_id,product,provider_customer_id,provider_subscription_id,price_id,plan_id,status,current_period_end_ms,cancel_at_period_end,refunded_at_ms,updated_at_ms FROM billing_subscriptions WHERE (subject_type='account' AND subject_id=:account) OR (subject_type='workspace' AND subject_id IN (SELECT workspace_id FROM workspace_members WHERE account_id=:account AND role='owner'))").all({ account: accountId }) as Array<Record<string, unknown>>;
    const usage = this.db.prepare("SELECT subject_type,subject_id,product,meter,period_start_ms,amount,status,created_at_ms,committed_at_ms FROM usage_reservations WHERE (subject_type='account' AND subject_id=:account) OR (subject_type='workspace' AND subject_id IN (SELECT workspace_id FROM workspace_members WHERE account_id=:account AND role='owner')) ORDER BY created_at_ms").all({ account: accountId }) as Array<Record<string, unknown>>;
    return { account: rowAccount(account), workspaces: workspaces.map((row: any) => ({ id: String(row.id), name: String(row.name), kind: String(row.kind) as WorkspaceKind, role: String(row.role) as MembershipRole, createdAtMs: Number(row.created_at_ms) })), devices, subscriptions, usage };
  }
  deleteAccount(accountId: string, atMs = nowMs()): void {
    const account = this.requireAccount(accountId);
    this.tx(() => {
      const activePaid = this.db.prepare("SELECT 1 FROM billing_subscriptions WHERE refunded_at_ms IS NULL AND status IN ('active','trialing','past_due') AND (current_period_end_ms IS NULL OR current_period_end_ms>:now) AND ((subject_type='account' AND subject_id=:account) OR (subject_type='workspace' AND subject_id IN (SELECT workspace_id FROM workspace_members WHERE account_id=:account AND role='owner')))").get({ account: accountId, now: atMs });
      if (activePaid) throw new CoreError("ACTIVE_SUBSCRIPTION", "Cancel the active subscription before deleting this account.");
      // SQLite cascade would otherwise remove a venue even when other staff still use it.
      const sharedOwnedVenue = this.db.prepare("SELECT w.id FROM workspaces w WHERE w.created_by_account_id=:account AND w.kind='venue' AND EXISTS (SELECT 1 FROM workspace_members m WHERE m.workspace_id=w.id AND m.account_id<>:account)").get({ account: accountId });
      if (sharedOwnedVenue) throw new CoreError("VENUE_OWNER_REQUIRED", "Account deletion is blocked while other staff use this venue. Shared-venue offboarding requires operator support in this beta.");
      // These polymorphic subject tables cannot use an ordinary account FK.
      for (const table of ["usage_reservations", "billing_subscriptions"]) {
        this.db.prepare(`DELETE FROM ${table} WHERE (subject_type='account' AND subject_id=:account) OR (subject_type='workspace' AND subject_id IN (SELECT id FROM workspaces WHERE created_by_account_id=:account))`).run({ account: accountId });
      }
      this.db.prepare("DELETE FROM login_attempts WHERE email_hash=?").run(hashValue(normalizedEmail(String(account.email))));
      this.db.prepare("DELETE FROM accounts WHERE id=:id").run({ id: accountId });
    });
  }
}

export function verifyStripeSignature(rawBody: string | Uint8Array, signatureHeader: string, secret: string, now: number = Math.floor(Date.now() / 1000), toleranceSeconds = 300): boolean {
  if (!secret || !signatureHeader) return false;
  let timestamp = 0; const signatures: string[] = [];
  for (const part of signatureHeader.split(",")) { const [key, value] = part.split("=", 2); if (key === "t") timestamp = Number(value); if (key === "v1" && value) signatures.push(value); }
  if (!Number.isSafeInteger(timestamp) || Math.abs(now - timestamp) > toleranceSeconds || signatures.length === 0) return false;
  const payload = `${timestamp}.${typeof rawBody === "string" ? rawBody : Buffer.from(rawBody).toString("utf8")}`;
  const expected = createHmac("sha256", secret).update(payload, "utf8").digest();
  return signatures.some((value) => { try { return secureEqual(expected, Buffer.from(value, "hex")); } catch { return false; } });
}
