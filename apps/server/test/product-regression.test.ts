import test from 'node:test';
import assert from 'node:assert/strict';
import { ProductionCore, CoreError } from '../src/product/core.js';
import { ContentStore } from '../src/product/content.js';
import { Rooms } from '../src/rooms.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StripeGateway } from '../src/product/stripe.js';

const now = Date.UTC(2026, 0, 3);
test('shared runtime billing mappings and usage are removed with the account', () => {
  const core = new ProductionCore(':memory:');
  const billing = new StripeGateway({ product: 'omotenashi', core, databasePath: core.db, mode: 'test', publicBaseUrl: 'https://example.invalid' });
  try {
    const account = core.signup('delete-billing@example.invalid', 'fictional billing passphrase');
    const subject = `account:${account.accountId}`;
    core.db.prepare('INSERT INTO customers VALUES(?,?,?,?)').run(subject, 'cus_fictional', account.accountId, null);
    core.db.prepare('INSERT INTO checkout_pending VALUES(?,?,?,?,?,?)').run(subject, 'cs_fictional', 'https://checkout.stripe.com/test', Date.now() + 1000, 'venue', 'month');
    core.db.prepare('INSERT INTO test_subscriptions VALUES(?,?,?,?,?)').run(subject, 'sub_fictional', 'active', Date.now() + 1000, Date.now());
    core.reserveUsage(account.accountId, 'pinpoint', 'reviews', 1, 'delete-reservation');
    core.deleteAccount(account.accountId);
    for (const table of ['accounts', 'customers', 'checkout_pending', 'test_subscriptions', 'usage_reservations']) assert.equal(core.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n, 0);
  } finally { billing.close(); core.close(); }
});
test('a persisted Telegram attempt cannot resend after a crash or unknown delivery', () => {
  const directory = mkdtempSync(join(tmpdir(), 'omote-delivery-'));
  const path = join(directory, 'rooms.sqlite');
  let rooms = new Rooms(Date.now, [], 'legacy', path);
  try {
    assert.equal(rooms.markDelivered('operation-1', 'owner-demo', 'floor'), true);
    rooms.close();
    rooms = new Rooms(Date.now, [], 'legacy', path);
    assert.equal(rooms.shouldDeliver('operation-1', 'owner-demo', 'floor'), false);
    assert.equal(rooms.markDelivered('operation-1', 'owner-demo', 'floor'), false);
    rooms.finishDelivery('operation-1', 'owner-demo', 'floor', false);
    assert.equal(rooms.shouldDeliver('operation-1', 'owner-demo', 'floor'), false);
    assert.equal(rooms.markDelivered('explicit-new-operation', 'owner-demo', 'floor'), true);
  } finally { rooms.close(); rmSync(directory, { recursive: true, force: true }); }
});
function paidCore() {
  const core = new ProductionCore(':memory:', { billingProvider: 'stripe' });
  const account = core.signup('regression@example.invalid', 'fictional regression passphrase', now);
  const snapshot = { verified: true as const, provider: 'stripe' as const, product: 'pinpoint', accountId: account.accountId, providerCustomerId: 'cus_test', providerSubscriptionId: 'sub_old', subscriptionCreatedAtMs: now - 1000, eventId: 'evt_first', eventCreatedAtMs: now, stateVersionMs: now, priceId: 'price_pro', planId: 'pro', status: 'active' as const, currentPeriodEndMs: now + 30 * 86400_000 };
  core.applyVerifiedSubscriptionSnapshot(snapshot, now);
  return { core, account, snapshot };
}
test('a refund remains effective across an ordinary update of the same subscription', () => {
  const { core, account, snapshot } = paidCore();
  try {
    core.applyVerifiedSubscriptionSnapshot({ ...snapshot, eventId: 'evt_refund', eventCreatedAtMs: now + 1, stateVersionMs: now + 1, refundedAtMs: now + 1 }, now + 1);
    core.applyVerifiedSubscriptionSnapshot({ ...snapshot, eventId: 'evt_later', eventCreatedAtMs: now + 2, stateVersionMs: now + 2 }, now + 2);
    assert.equal(core.getAccess(account.accountId, 'pinpoint', undefined, now + 3).status, 'refunded');
  } finally { core.close(); }
});
test('delayed old-subscription refund cannot replace a newer active subscription', () => {
  const { core, account, snapshot } = paidCore();
  try {
    core.applyVerifiedSubscriptionSnapshot({ ...snapshot, providerSubscriptionId: 'sub_new', subscriptionCreatedAtMs: now + 10, eventId: 'evt_new', eventCreatedAtMs: now + 10, stateVersionMs: now + 10 }, now + 10);
    core.applyVerifiedSubscriptionSnapshot({ ...snapshot, eventId: 'evt_delayed_refund', eventCreatedAtMs: now + 20, stateVersionMs: now + 20, refundedAtMs: now + 20 }, now + 20);
    assert.equal(core.getAccess(account.accountId, 'pinpoint', undefined, now + 21).planId, 'pro');
    assert.equal(core.exportAccount(account.accountId).subscriptions[0]?.provider_subscription_id, 'sub_new');
  } finally { core.close(); }
});
test('immediate cancellation and unverified billing startup cannot grant paid access', () => {
  const { core, account, snapshot } = paidCore();
  try {
    core.setBillingReady(false);
    assert.equal(core.getAccess(account.accountId, 'pinpoint', undefined, now).planId, 'free');
    core.setBillingReady(true);
    core.applyVerifiedSubscriptionSnapshot({ ...snapshot, eventId: 'evt_cancel', eventCreatedAtMs: now + 1, stateVersionMs: now + 1, status: 'canceled' }, now + 1);
    assert.equal(core.getAccess(account.accountId, 'pinpoint', undefined, now + 2).planId, 'free');
  } finally { core.close(); }
});

test('an immediately canceled subscription does not block account deletion through its old future period', () => {
  const { core, account, snapshot } = paidCore();
  try {
    core.applyVerifiedSubscriptionSnapshot({ ...snapshot, eventId: 'evt_cancel_delete', status: 'canceled', eventCreatedAtMs: now + 1, stateVersionMs: now + 1 }, now + 1);
    assert.equal(core.getAccess(account.accountId, 'pinpoint', undefined, now + 1).planId, 'free');
    core.deleteAccount(account.accountId, now + 2);
    assert.equal(core.db.prepare('SELECT count(*) AS n FROM accounts').get()!.n, 0);
    assert.equal(core.db.prepare('SELECT count(*) AS n FROM billing_subscriptions').get()!.n, 0);
  } finally { core.close(); }
});
test('allowance keys are bound to amount and period, including after expiry', () => {
  const core = new ProductionCore(':memory:');
  try {
    const { accountId } = core.signup('quota-regression@example.invalid', 'fictional regression passphrase', now);
    core.reserveUsage(accountId, 'pinpoint', 'reviews', 2, 'same-request', undefined, now);
    assert.throws(() => core.reserveUsage(accountId, 'pinpoint', 'reviews', 9, 'same-request', undefined, now), (error: unknown) => error instanceof CoreError && error.code === 'REQUEST_CONFLICT');
    assert.throws(() => core.reserveUsage(accountId, 'pinpoint', 'reviews', 2, 'same-request', undefined, Date.UTC(2026, 1, 1)), (error: unknown) => error instanceof CoreError && error.code === 'REQUEST_CONFLICT');
    assert.throws(() => core.reserveUsage(accountId, 'pinpoint', 'reviews', 2, 'same-request', undefined, now + 16 * 60_000), (error: unknown) => error instanceof CoreError && error.code === 'REQUEST_EXPIRED');
  } finally { core.close(); }
});
test('production personal content cascades in the same account-deletion transaction', () => {
  const core = new ProductionCore(':memory:'); const content = new ContentStore(core.db);
  try {
    const { accountId } = core.signup('delete-regression@example.invalid', 'fictional regression passphrase');
    content.save(accountId, { title: 'Private', text: 'Delete this with my account.' });
    core.deleteAccount(accountId);
    assert.equal(content.list(accountId).length, 0);
  } finally { content.close(); core.close(); }
});
