import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHmac } from "node:crypto";
import { AuthError, CoreError, ProductionCore, QuotaError, verifyStripeSignature } from "../src/product/core.js";

function tempPath(): { dir: string; db: string } {
  const dir = mkdtempSync(join(tmpdir(), "g2-core-"));
  return { dir, db: join(dir, "core.sqlite") };
}
function withCore(options: ConstructorParameters<typeof ProductionCore>[1] = {}) {
  const paths = tempPath();
  const core = new ProductionCore(paths.db, options);
  return { ...paths, core };
}
function snapshot(accountId: string, overrides: Record<string, unknown> = {}) {
  return {
    verified: true as const, provider: "stripe" as const, eventId: "evt-1", eventCreatedAtMs: 1_000,
    accountId, product: "pinpoint", providerCustomerId: "cus-1", providerSubscriptionId: "sub-1",
    priceId: "price-pro", planId: "pro", status: "active" as const, currentPeriodEndMs: 4_000_000_000_000,
    ...overrides,
  };
}

test("signup survives restart, sessions are opaque, and recovery is one-time", () => {
  const { dir, db, core } = withCore();
  const created = core.signup(" Owner@Example.com ", "correct horse battery staple");
  assert.notEqual(created.sessionToken, created.recoverySecret);
  assert.equal(core.authenticateSession(created.sessionToken)?.email, "owner@example.com");
  core.close();
  const restarted = new ProductionCore(db);
  assert.equal(restarted.authenticateSession(created.sessionToken)?.id, created.accountId);
  assert.equal(restarted.recoverPassword("owner@example.com", created.recoverySecret, "new correct password"), true);
  assert.equal(restarted.authenticateSession(created.sessionToken), null);
  assert.equal(restarted.recoverPassword("owner@example.com", created.recoverySecret, "another password"), false);
  const login = restarted.login("owner@example.com", "new correct password");
  const rotated = restarted.rotateRecoverySecret(created.accountId);
  assert.equal(restarted.recoverPassword("owner@example.com", rotated, "third correct password"), true);
  assert.throws(() => restarted.login("nobody@example.com", "wrong password"), (error: unknown) => error instanceof AuthError && error.message === "Email or password is not correct.");
  assert.throws(() => restarted.login("owner@example.com", "wrong password"), (error: unknown) => error instanceof AuthError && error.message === "Email or password is not correct.");
  assert.equal(restarted.authenticateSession(login.sessionToken), null);
  for (let i = 0; i < 5; i++) assert.throws(() => restarted.login("owner@example.com", "wrong password"), AuthError);
  restarted.close();
  const lockedRestart = new ProductionCore(db);
  assert.throws(() => lockedRestart.login("owner@example.com", "new correct password", Date.now()), AuthError);
  lockedRestart.close();
  const finalCore = new ProductionCore(db);
  assert.equal(finalCore.login("owner@example.com", "third correct password", Date.now() + 16 * 60_000).accountId, created.accountId);
  finalCore.close();
  rmSync(dir, { recursive: true, force: true });
});

test("venue roles and device enrollment are account-scoped", () => {
  const { dir, core } = withCore();
  const owner = core.signup("owner@example.com", "owner password long");
  const staff = core.signup("staff@example.com", "staff password long");
  const venue = core.createVenueWorkspace(owner.accountId, "Demo Venue");
  core.addWorkspaceMember(owner.accountId, venue, staff.accountId);
  assert.equal(core.workspaceRole(staff.accountId, venue), "staff");
  assert.throws(() => core.addWorkspaceMember(staff.accountId, venue, owner.accountId), (e: unknown) => e instanceof CoreError && e.code === "FORBIDDEN");
  const device = core.enrollDevice(staff.accountId, "phone");
  assert.deepEqual(core.authenticateDevice(staff.accountId, device.deviceToken)?.deviceId, device.deviceId);
  core.revokeDevice(staff.accountId, device.deviceId);
  assert.equal(core.authenticateDevice(staff.accountId, device.deviceToken), null);
  core.close(); rmSync(dir, { recursive: true, force: true });
});

test("account deletion refuses to cascade a venue still used by staff", () => {
  const { dir, core } = withCore();
  const owner = core.signup("venue-owner@example.com", "venue owner password");
  const staff = core.signup("venue-staff@example.com", "venue staff password");
  const venue = core.createVenueWorkspace(owner.accountId, "Shared Venue");
  core.addWorkspaceMember(owner.accountId, venue, staff.accountId);
  assert.throws(() => core.deleteAccount(owner.accountId), (e: unknown) => e instanceof CoreError && e.code === "VENUE_OWNER_REQUIRED");
  assert.equal(core.workspaceRole(staff.accountId, venue), "staff");
  assert.equal(core.listWorkspaces(owner.accountId).find((item) => item.id === venue)?.name, "Shared Venue");
  core.removeWorkspaceMember(owner.accountId, venue, staff.accountId);
  core.deleteAccount(owner.accountId);
  assert.equal(core.listWorkspaces(staff.accountId).some((item) => item.id === venue), false);
  core.close(); rmSync(dir, { recursive: true, force: true });
});

test("staff export does not disclose venue billing or pooled usage", () => {
  const { dir, core } = withCore({ billingProvider: "stripe" });
  const owner = core.signup("export-owner@example.com", "export owner password");
  const staff = core.signup("export-staff@example.com", "export staff password");
  const venue = core.createVenueWorkspace(owner.accountId, "Private Venue");
  core.addWorkspaceMember(owner.accountId, venue, staff.accountId);
  core.applyVerifiedSubscriptionSnapshot({ ...snapshot(owner.accountId, { workspaceId: venue, accountId: undefined, product: "omotenashi", planId: "venue", priceId: "venue-price", eventId: "venue-evt", providerSubscriptionId: "venue-sub" }) } as never);
  const staffExport = core.exportAccount(staff.accountId);
  assert.equal(staffExport.subscriptions.some((item) => item.subject_id === venue), false);
  assert.equal(staffExport.usage.some((item) => item.subject_id === venue), false);
  core.close(); rmSync(dir, { recursive: true, force: true });
});

test("paid access is fail-closed, verified, deduplicated and order-safe", () => {
  const { dir, core } = withCore({ billingProvider: "stripe", plans: [
    { id: "free", product: "pinpoint", allowances: { reviews: 10 }, billingWindow: "month" },
    { id: "pro", product: "pinpoint", priceId: "price-pro", allowances: { reviews: 50 }, billingWindow: "month" },
  ] });
  const created = core.signup("billing@example.com", "billing password long");
  assert.equal(core.getAccess(created.accountId, "pinpoint").planId, "free");
  assert.throws(() => core.applyVerifiedSubscriptionSnapshot({ ...snapshot(created.accountId), verified: false } as never), (e: unknown) => e instanceof CoreError && e.code === "BILLING_UNAVAILABLE");
  assert.deepEqual(core.applyVerifiedSubscriptionSnapshot(snapshot(created.accountId)), { applied: true, duplicate: false });
  assert.equal(core.getAccess(created.accountId, "pinpoint").planId, "pro");
  assert.deepEqual(core.applyVerifiedSubscriptionSnapshot(snapshot(created.accountId)), { applied: false, duplicate: true });
  assert.deepEqual(core.applyVerifiedSubscriptionSnapshot(snapshot(created.accountId, { eventId: "evt-old", eventCreatedAtMs: 900, stateVersionMs: 900, status: "canceled" })), { applied: false, duplicate: false });
  assert.equal(core.getAccess(created.accountId, "pinpoint").status, "active");
  assert.deepEqual(core.applyVerifiedSubscriptionSnapshot(snapshot(created.accountId, { eventId: "evt-refund", eventCreatedAtMs: 2_000, stateVersionMs: 2_000, refundedAtMs: 2_000 })), { applied: true, duplicate: false });
  assert.equal(core.getAccess(created.accountId, "pinpoint").planId, "free");
  core.close(); rmSync(dir, { recursive: true, force: true });
});

test("usage reservations are atomic, retry-safe and durable across restart", () => {
  const { dir, db, core } = withCore();
  const created = core.signup("quota@example.com", "quota password long");
  const first = core.reserveUsage(created.accountId, "pinpoint", "reviews", 6, "request-1");
  assert.equal(core.reserveUsage(created.accountId, "pinpoint", "reviews", 6, "request-1").retry, true);
  assert.equal(core.commitUsageReservation(created.accountId, first.reservationId), true);
  assert.throws(() => core.reserveUsage(created.accountId, "pinpoint", "reviews", 5, "request-2"), (e: unknown) => e instanceof QuotaError);
  core.close();
  const restarted = new ProductionCore(db);
  assert.deepEqual(restarted.usage(created.accountId, "pinpoint", "reviews").used, 6);
  assert.throws(() => restarted.reserveUsage(created.accountId, "pinpoint", "reviews", 2, "request-1"), (e: unknown) => e instanceof CoreError && e.code === "REQUEST_CONFLICT");
  assert.equal(restarted.reserveUsage(created.accountId, "pinpoint", "reviews", 6, "request-1").retry, true);
  const released = restarted.reserveUsage(created.accountId, "pinpoint", "reviews", 2, "request-3");
  assert.equal(restarted.releaseUsageReservation(created.accountId, released.reservationId), true);
  assert.equal(restarted.usage(created.accountId, "pinpoint", "reviews").used, 6);
  restarted.close(); rmSync(dir, { recursive: true, force: true });
});

test("export, backup/delete lifecycle and Stripe raw-body signature helper", async () => {
  const { dir, core } = withCore();
  const created = core.signup("export@example.com", "export password long");
  const exported = core.exportAccount(created.accountId);
  assert.equal(exported.account.email, "export@example.com");
  assert.equal(JSON.stringify(exported).includes(created.recoverySecret), false);
  const backupPath = join(dir, "backup.sqlite");
  await core.backup(backupPath);
  assert.ok(readFileSync(backupPath).length > 0);
  core.deleteAccount(created.accountId);
  assert.equal(core.authenticateSession(created.sessionToken), null);
  core.close(); rmSync(dir, { recursive: true, force: true });

  const body = JSON.stringify({ id: "evt" }); const timestamp = 1_700_000_000; const secret = "whsec-test";
  const digest = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  assert.equal(verifyStripeSignature(body, `t=${timestamp},v1=${digest}`, secret, timestamp), true);
  assert.equal(verifyStripeSignature(body, `t=${timestamp - 301},v1=${digest}`, secret, timestamp), false);
});
