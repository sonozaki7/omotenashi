import type { Product, VerifiedSubscriptionSnapshot } from "./types.js";
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { CoreError, ProductionCore, verifyStripeSignature } from './core.js';
import type { BillingGateway } from './http.js';

const API_VERSION = '2026-11-18.endive';
type Fetch = typeof fetch;
interface StripeOptions {
  product: Product; secretKey?: string; webhookSecret?: string; expectedAccountId?: string;
  priceMonthly?: string; priceYearly?: string; portalConfiguration?: string;
  publicBaseUrl: string; databasePath: string | DatabaseSync; core: ProductionCore;
  /** Test checkout never grants a real paid entitlement. Defaults to live. */
  mode?: 'live' | 'test'; fetch?: Fetch;
}
type Json = Record<string, any>;
const safeId = (value: unknown, prefix: string) => typeof value === 'string' && new RegExp('^' + prefix + '[A-Za-z0-9]+$').test(value) ? value : undefined;

/** Hosted Checkout only. Secrets stay behind the API and a redirect never grants paid access. */
export class StripeGateway implements BillingGateway {
  enabled = false;
  readonly mode: 'live' | 'test';
  private readonly db: DatabaseSync;
  private readonly ownsDatabase: boolean;
  private readonly fetch: Fetch;
  private readonly locks = new Map<string, Promise<unknown>>();
  constructor(private readonly options: StripeOptions) {
    this.mode = options.mode ?? 'live';
    this.ownsDatabase = typeof options.databasePath === 'string';
    if (typeof options.databasePath === 'string' && options.databasePath !== ':memory:') mkdirSync(dirname(options.databasePath), { recursive: true, mode: 0o700 });
    this.db = typeof options.databasePath === 'string' ? new DatabaseSync(options.databasePath) : options.databasePath;
    const accountForeignKey = this.db.prepare("SELECT 1 FROM sqlite_master WHERE name='accounts' AND type='table'").get() ? ' REFERENCES accounts(id) ON DELETE CASCADE' : '';
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS customers (subject TEXT PRIMARY KEY, customer TEXT UNIQUE NOT NULL, account_id TEXT NOT NULL${accountForeignKey}, workspace_id TEXT);
      CREATE TABLE IF NOT EXISTS checkout_pending (subject TEXT PRIMARY KEY REFERENCES customers(subject) ON DELETE CASCADE, session TEXT NOT NULL, url TEXT NOT NULL, expires INTEGER NOT NULL, plan TEXT NOT NULL, interval TEXT NOT NULL);`);
    this.db.exec('CREATE TABLE IF NOT EXISTS test_subscriptions (subject TEXT PRIMARY KEY REFERENCES customers(subject) ON DELETE CASCADE, subscription TEXT NOT NULL, status TEXT NOT NULL, period_end INTEGER NOT NULL, updated INTEGER NOT NULL)');
    if (typeof options.databasePath === 'string' && options.databasePath !== ':memory:') chmodSync(options.databasePath, 0o600);
    this.fetch = options.fetch ?? fetch;
    const url = new URL(options.publicBaseUrl);
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('Billing return URL must use HTTPS.');
  }
  private subject(accountId: string, workspaceId?: string): string { return workspaceId ? 'venue:' + workspaceId : 'account:' + accountId; }
  private async api(path: string, method = 'GET', fields?: Record<string, string>, key?: string): Promise<Json> {
    if (!this.options.secretKey) throw new CoreError('BILLING_NOT_ACTIVE', 'Paid upgrades are not active yet.');
    const response = await this.fetch('https://api.stripe.com/v1/' + path, { method, headers: {
      authorization: 'Bearer ' + this.options.secretKey, 'stripe-version': API_VERSION,
      ...(fields ? { 'content-type': 'application/x-www-form-urlencoded' } : {}), ...(key ? { 'idempotency-key': key } : {}),
    }, ...(fields ? { body: new URLSearchParams(fields).toString() } : {}), signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new CoreError('BILLING_PROVIDER_UNAVAILABLE', 'Payment services could not complete this action. Your Free plan is still available.');
    return await response.json() as Json;
  }
  async initialise(): Promise<boolean> {
    const o = this.options;
    if (!o.secretKey || !o.webhookSecret || !o.expectedAccountId || !o.priceMonthly || !o.portalConfiguration) return false;
    const live = this.mode === 'live';
    if (!(live ? /^(rk|sk)_live_/ : /^(rk|sk)_test_/).test(o.secretKey)) return false;
    const account = await this.api('account');
    if (account.id !== o.expectedAccountId || (live && (!account.charges_enabled || !account.details_submitted))) return false;
    for (const [id, amount, interval] of [[o.priceMonthly, o.product === 'pinpoint' ? 399 : 299, 'month'], [o.priceYearly, 3900, 'year']] as const) {
      if (!id) continue;
      const price = await this.api('prices/' + encodeURIComponent(id));
      if (!price.active || price.currency !== 'usd' || price.unit_amount !== amount || price.recurring?.interval !== interval || price.recurring?.interval_count !== 1 || price.livemode !== live || price.metadata?.owner_project !== 'qolso' || price.metadata?.product_project !== o.product) return false;
    }
    const portal = await this.api('billing_portal/configurations/' + encodeURIComponent(o.portalConfiguration));
    if (!portal.active || portal.livemode !== live || !portal.features?.subscription_cancel?.enabled) return false;
    this.enabled = true; return true;
  }
  private async serial<T>(key: string, work: () => Promise<T>): Promise<T> {
    const before = this.locks.get(key) ?? Promise.resolve(); const next = before.catch(() => undefined).then(work);
    this.locks.set(key, next); try { return await next; } finally { if (this.locks.get(key) === next) this.locks.delete(key); }
  }
  async checkout(input: { accountId: string; email: string; workspaceId?: string; plan: string; interval: string; requestId: string }): Promise<string> {
    if (!this.enabled) throw new CoreError('BILLING_NOT_ACTIVE', 'Paid upgrades are not active yet.');
    const subject = this.subject(input.accountId, input.workspaceId);
    return this.serial(subject, async () => {
      let mapping = this.db.prepare('SELECT * FROM customers WHERE subject=?').get(subject);
      if (!mapping) {
        const customer = await this.api('customers', 'POST', { ...(this.mode === 'live' ? { email: input.email } : {}), 'metadata[product]': String(this.options.product), 'metadata[accountId]': input.accountId, 'metadata[workspaceId]': input.workspaceId ?? '' }, 'customer-' + createHash('sha256').update(String(this.options.product) + subject).digest('hex'));
        this.db.prepare('INSERT INTO customers(subject,customer,account_id,workspace_id) VALUES(?,?,?,?)').run(subject, customer.id, input.accountId, input.workspaceId ?? null);
        mapping = this.db.prepare('SELECT * FROM customers WHERE subject=?').get(subject);
      }
      // A late webhook must not cause a second subscription to be sold to the same subject.
      const subscriptions = await this.api('subscriptions?customer=' + encodeURIComponent(String(mapping!.customer)) + '&status=all&limit=100');
      if (subscriptions.data?.some((s: Json) => ['active', 'trialing', 'past_due', 'unpaid', 'incomplete'].includes(s.status))) throw new CoreError('SUBSCRIPTION_EXISTS', 'You already have a subscription or pending payment. Use Manage subscription.');
      const pending = this.db.prepare('SELECT * FROM checkout_pending WHERE subject=? AND expires>?').get(subject, Date.now());
      if (pending && pending.plan === input.plan && pending.interval === input.interval) return String(pending.url);
      const price = input.interval === 'year' ? this.options.priceYearly : this.options.priceMonthly;
      if (!price) throw new CoreError('PLAN_NOT_AVAILABLE', 'This billing interval is not available.');
      const base = this.options.publicBaseUrl.replace(/\/$/, '');
      const metadata = { product: String(this.options.product), accountId: input.accountId, workspaceId: input.workspaceId ?? '' };
      const fields: Record<string, string> = { customer: String(mapping!.customer), mode: 'subscription', 'line_items[0][price]': price, 'line_items[0][quantity]': '1',
        success_url: base + '/account?checkout=returned', cancel_url: base + '/account?checkout=cancelled',
        'subscription_data[billing_mode][type]': 'flexible' };
      for (const [key, value] of Object.entries(metadata)) { fields['metadata[' + key + ']'] = value; fields['subscription_data[metadata][' + key + ']'] = value; }
      const bucket = Math.floor(Date.now() / (15 * 60_000));
      const session = await this.api('checkout/sessions', 'POST', fields, 'checkout-' + createHash('sha256').update(subject + price + bucket).digest('hex'));
      if (typeof session.url !== 'string' || new URL(session.url).hostname !== 'checkout.stripe.com') throw new CoreError('BILLING_PROVIDER_UNAVAILABLE', 'A payment page could not be opened.');
      this.db.prepare('INSERT OR REPLACE INTO checkout_pending VALUES(?,?,?,?,?,?)').run(subject, session.id, session.url, Number(session.expires_at) * 1000, input.plan, input.interval);
      return session.url;
    });
  }
  async portal(input: { accountId: string; workspaceId?: string }): Promise<string> {
    if (!this.enabled) throw new CoreError('BILLING_NOT_ACTIVE', 'Paid upgrades are not active yet.');
    const row = this.db.prepare('SELECT customer FROM customers WHERE subject=? AND account_id=?').get(this.subject(input.accountId, input.workspaceId), input.accountId);
    if (!row) throw new CoreError('NO_SUBSCRIPTION', 'No subscription was found for this account.');
    const session = await this.api('billing_portal/sessions', 'POST', { customer: String(row.customer), configuration: this.options.portalConfiguration!, return_url: this.options.publicBaseUrl.replace(/\/$/, '') + '/account' });
    if (typeof session.url !== 'string' || new URL(session.url).hostname !== 'billing.stripe.com') throw new CoreError('BILLING_PROVIDER_UNAVAILABLE', 'A subscription page could not be opened.');
    return session.url;
  }
  async webhook(raw: Uint8Array, signature: string): Promise<void> {
    if (!this.enabled || !verifyStripeSignature(raw, signature, this.options.webhookSecret ?? '')) throw new CoreError('INVALID_SIGNATURE', 'Payment event signature is not valid.');
    let event: Json; try { event = JSON.parse(new TextDecoder().decode(raw)); } catch { throw new CoreError('INVALID_EVENT', 'Payment event is not valid.'); }
    if (!safeId(event.id, 'evt_') || !Number.isSafeInteger(event.created) || event.livemode !== (this.mode === 'live')) throw new CoreError('INVALID_EVENT', 'Payment event is not valid.');
    const object = event.data?.object; if (!object) throw new CoreError('INVALID_EVENT', 'Payment event is not valid.');
    let subscriptionId: string | undefined;
    if (String(event.type).startsWith('customer.subscription.')) subscriptionId = safeId(object.id, 'sub_');
    else if (event.type === 'checkout.session.completed') subscriptionId = safeId(object.subscription, 'sub_');
    else if (String(event.type).startsWith('invoice.')) subscriptionId = safeId(object.subscription ?? object.parent?.subscription_details?.subscription, 'sub_');
    else if (event.type === 'charge.refunded' && object.refunded === true && safeId(object.invoice, 'in_')) {
      const invoice = await this.api('invoices/' + object.invoice); subscriptionId = safeId(invoice.subscription ?? invoice.parent?.subscription_details?.subscription, 'sub_');
    }
    if (!subscriptionId) return;
    await this.serial('subscription:' + subscriptionId, async () => {
      // Retrieve current provider state instead of granting access from an old event payload.
      const sub = await this.api('subscriptions/' + subscriptionId);
      if (sub.livemode !== (this.mode === 'live')) throw new CoreError('INVALID_EVENT', 'Payment mode could not be confirmed.');
      if (sub.metadata?.product !== this.options.product) return;
      const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer?.id;
      const mapping = this.db.prepare('SELECT * FROM customers WHERE customer=?').get(customerId ?? '');
      // Late signed events for a deleted account must not resurrect it or retry forever.
      if (!mapping) return;
      if (sub.metadata?.accountId !== mapping.account_id || (sub.metadata?.workspaceId ?? '') !== (mapping.workspace_id ?? '')) throw new CoreError('INVALID_EVENT', 'Payment customer mapping could not be confirmed.');
      const items = sub.items?.data; if (!Array.isArray(items) || items.length !== 1 || items[0].quantity !== 1) throw new CoreError('INVALID_EVENT', 'Payment plan could not be confirmed.');
      const priceId = items[0].price?.id;
      if (priceId !== this.options.priceMonthly && (!this.options.priceYearly || priceId !== this.options.priceYearly)) throw new CoreError('INVALID_EVENT', 'Payment price could not be confirmed.');
      const allowed = ['active', 'trialing', 'past_due', 'canceled', 'incomplete', 'unpaid'];
      const status = allowed.includes(sub.status) ? sub.status : 'unpaid';
      const snapshot: VerifiedSubscriptionSnapshot = { verified: true, provider: 'stripe', eventId: event.id, eventCreatedAtMs: event.created * 1000,
        ...(mapping.workspace_id ? { workspaceId: String(mapping.workspace_id) } : { accountId: String(mapping.account_id) }), product: this.options.product,
        providerCustomerId: customerId, providerSubscriptionId: sub.id, priceId, planId: this.options.product === 'pinpoint' ? 'pro' : 'venue',
        status, currentPeriodEndMs: Number(sub.current_period_end ?? items[0].current_period_end ?? 0) * 1000,
        cancelAtPeriodEnd: sub.cancel_at_period_end === true, stateVersionMs: event.created * 1000, subscriptionCreatedAtMs: Number(sub.created ?? event.created) * 1000,
        ...(event.type === 'charge.refunded' && object.refunded === true ? { refundedAtMs: Date.now() } : {}) };
      if (this.mode === 'live') this.options.core.applyVerifiedSubscriptionSnapshot(snapshot);
      else this.db.prepare('INSERT INTO test_subscriptions VALUES(?,?,?,?,?) ON CONFLICT(subject) DO UPDATE SET subscription=excluded.subscription,status=excluded.status,period_end=excluded.period_end,updated=excluded.updated').run(String(mapping.subject), sub.id, status, snapshot.currentPeriodEndMs ?? 0, Date.now());
      this.db.prepare('DELETE FROM checkout_pending WHERE subject=?').run(String(mapping.subject));
    });
  }
  testSubscription(accountId: string, workspaceId?: string): { status: string; currentPeriodEndMs: number } | null {
    if (this.mode !== 'test') return null;
    const row = this.db.prepare('SELECT status,period_end FROM test_subscriptions WHERE subject=?').get(this.subject(accountId, workspaceId));
    return row ? { status: String(row.status), currentPeriodEndMs: Number(row.period_end) } : null;
  }
  close(): void { if (this.ownsDatabase) this.db.close(); }
}
