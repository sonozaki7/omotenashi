import type { Product } from "./types.js";
import { randomUUID } from 'node:crypto';
import { ProductionCore, CoreError, DEFAULT_PLANS } from './core.js';
import { ContentStore } from './content.js';

export interface BillingGateway {
  readonly enabled: boolean;
  readonly mode?: 'live' | 'test';
  testSubscription?(accountId: string, workspaceId?: string): { status: string; currentPeriodEndMs: number } | null;
  checkout(input: { accountId: string; email: string; workspaceId?: string; plan: string; interval: string; requestId: string }): Promise<string>;
  portal(input: { accountId: string; workspaceId?: string }): Promise<string>;
  webhook(raw: Uint8Array, signature: string): Promise<void>;
}
export interface ProductHttpOptions {
  product: Product;
  core: ProductionCore;
  content: ContentStore;
  billing?: BillingGateway;
  version: string;
  now?: () => number;
}
const prefix = '/api/product';
const MAX_BODY = 256 * 1024;

export class ProductHttp {
  private readonly attempts = new Map<string, { at: number; count: number }>();
  constructor(readonly options: ProductHttpOptions) {}
  private allow(key: string, max: number, windowMs: number): boolean {
    const now = this.options.now?.() ?? Date.now();
    let slot = this.attempts.get(key);
    if (!slot || now - slot.at >= windowMs) { slot = { at: now, count: 0 }; this.attempts.set(key, slot); }
    if (this.attempts.size > 10_000) for (const [id, item] of this.attempts) if (now - item.at >= windowMs) this.attempts.delete(id);
    if (this.attempts.size > 15_000 && slot.count === 0) return false;
    return ++slot.count <= max;
  }
  private json(status: number, value: unknown, extra?: Record<string, string>): Response {
    return new Response(JSON.stringify(value), { status, headers: {
      'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
      'x-content-type-options': 'nosniff', 'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization,content-type,idempotency-key',
      'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS', ...extra,
    } });
  }
  private async body(req: Request): Promise<Record<string, unknown>> {
    if (!req.headers.get('content-type')?.startsWith('application/json')) throw new CoreError('INVALID_REQUEST', 'Use a JSON request.');
    const raw = await this.raw(req);
    let body: unknown;
    try { body = JSON.parse(new TextDecoder().decode(raw)); } catch { throw new CoreError('INVALID_REQUEST', 'Enter a valid request.'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new CoreError('INVALID_REQUEST', 'Enter a valid request.');
    return body as Record<string, unknown>;
  }
  private async raw(req: Request): Promise<Uint8Array> {
    const reader = req.body?.getReader(); if (!reader) return new Uint8Array();
    const parts: Uint8Array[] = []; let size = 0;
    try {
      for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > MAX_BODY) { await reader.cancel(); throw new CoreError('TOO_LARGE', 'Request is too large.'); } parts.push(value); }
    } finally { reader.releaseLock(); }
    const raw = new Uint8Array(size); let offset = 0; for (const part of parts) { raw.set(part, offset); offset += part.length; } return raw;
  }
  async handle(req: Request, clientIp = 'unknown'): Promise<Response | null> {
    const url = new URL(req.url); if (!url.pathname.startsWith(prefix + '/')) return null;
    const route = url.pathname.slice(prefix.length); const { core, content, product, billing } = this.options;
    const requestId = randomUUID();
    if (req.method === 'OPTIONS') return this.json(200, {});
    if (!this.allow('ip:' + clientIp, 240, 60_000)) return this.json(429, { error: 'Please wait a minute and try again.', requestId }, { 'retry-after': '60' });
    try {
      if (route === '/config' && req.method === 'GET') return this.json(200, { product, version: this.options.version, billingEnabled: billing?.enabled === true, billingMode: billing?.enabled ? billing.mode ?? 'live' : 'disabled',
        plans: DEFAULT_PLANS.filter(plan => plan.product === product).map(plan => ({ id: plan.id, priceMinor: plan.priceMinor, currency: plan.currency, allowances: plan.allowances, maxStaff: plan.maxStaff })),
        supportUrl: 'https://github.com/sonozaki7/' + product + '/issues', privacyUrl: 'https://github.com/sonozaki7/' + product + '/blob/main/docs/CUSTOMER-PRIVACY.md' });
      if (route === '/billing/webhook' && req.method === 'POST') {
        if (!billing?.enabled) return this.json(503, { error: 'Billing is not active.' });
        await billing.webhook(await this.raw(req), req.headers.get('stripe-signature') ?? ''); return this.json(200, { received: true });
      }
      if (route.startsWith('/auth/') && req.method === 'POST') {
        if (!this.allow('auth:global', 30, 60_000) || !this.allow('auth:' + clientIp, 12, 10 * 60_000)) return this.json(429, { error: 'Too many sign-in attempts. Try again later.' }, { 'retry-after': '600' });
        const body = await this.body(req);
        if (typeof body.email !== 'string' || typeof (route === '/auth/recover' ? body.newPassword : body.password) !== 'string') return this.json(400, { error: 'Enter an email and password.' });
        const password = String(route === '/auth/recover' ? body.newPassword : body.password);
        if (password.length > 256 || body.email.length > 320) return this.json(400, { error: 'Check your email and password length.' });
        if (route === '/auth/signup') return this.json(201, core.signup(body.email, password));
        if (route === '/auth/login') return this.json(200, core.login(body.email, password));
        if (route === '/auth/recover') {
          if (typeof body.recoverySecret !== 'string' || body.recoverySecret.length > 200 || !core.recoverPassword(body.email, body.recoverySecret, password)) return this.json(401, { error: 'Recovery details are not correct.' });
          const login = core.login(body.email, password);
          return this.json(200, { ...login, recoverySecret: core.rotateRecoverySecret(login.accountId) });
        }
        return this.json(404, { error: 'Not found.' });
      }
      const token = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(req.headers.get('authorization') ?? '')?.[1] ?? '';
      const account = token && core.authenticateSession(token);
      if (!account) return this.json(401, { error: 'Sign in to continue.', code: 'SIGN_IN_REQUIRED' });
      if (!this.allow('account:' + account.id, 180, 60_000)) return this.json(429, { error: 'Please wait a minute and try again.' }, { 'retry-after': '60' });
      const workspaceId = url.searchParams.get('workspace') ?? undefined;
      if (workspaceId && !core.workspaceRole(account.id, workspaceId)) return this.json(403, { error: 'You do not have access to this workspace.' });
      if (route === '/me' && req.method === 'GET') {
        const data = core.exportAccount(account.id);
        return this.json(200, { account, workspaces: data.workspaces, devices: data.devices, access: core.getAccess(account.id, product, workspaceId), testSubscription: billing?.testSubscription?.(account.id, workspaceId) ?? null, usage: Object.fromEntries(['reviews', 'voiceSeconds', 'aiOperations'].map(meter => [meter, core.usage(account.id, product, meter, workspaceId)])) });
      }
      if (route === '/logout' && req.method === 'POST') { core.revokeSession(token); return this.json(200, { ok: true }); }
      if (route === '/content' && req.method === 'GET') return this.json(200, { documents: content.list(account.id) });
      if (route === '/content' && req.method === 'POST') {
        const body = await this.body(req);
        try { return this.json(201, { document: content.save(account.id, body) }); } catch (error) { return this.json(400, { error: (error as Error).message }); }
      }
      const documentId = /^\/content\/([0-9a-f-]{36})$/.exec(route)?.[1];
      if (documentId && req.method === 'DELETE') return this.json(content.remove(account.id, documentId) ? 200 : 404, { ok: true });
      if (route === '/export' && req.method === 'GET') return this.json(200, { ...core.exportAccount(account.id), documents: content.list(account.id), externalRecords: 'Sent Gmail, Telegram, T3 messages and Notion comments remain at those providers.' }, { 'content-disposition': 'attachment; filename="' + product + '-export.json"' });
      if (route === '/account' && req.method === 'DELETE') {
        const body = await this.body(req); if (typeof body.password !== 'string' || body.password.length > 256) return this.json(400, { error: 'Enter your password to confirm deletion.' });
        const check = core.login(account.email, body.password); core.revokeSession(check.sessionToken);
        if (core.exportAccount(account.id).subscriptions.some(s => ['active', 'trialing', 'past_due'].includes(String(s.status)))) return this.json(409, { error: 'Cancel the subscription and wait for its paid period to end before deleting the account. Export remains available.' });
        core.deleteAccount(account.id); content.removeAccount(account.id); return this.json(200, { ok: true, message: 'Your account, saved personal content and local billing mappings were deleted. Previously sent records and Stripe records may remain at external providers.' });
      }
      if (route === '/workspaces' && req.method === 'POST') {
        const body = await this.body(req); if (typeof body.name !== 'string' || body.name.length > 100) return this.json(400, { error: 'Enter a venue name up to 100 characters.' });
        return this.json(201, { workspaceId: core.createVenueWorkspace(account.id, body.name) });
      }
      if ((route === '/checkout' || route === '/billing/portal') && req.method === 'POST') {
        if (!billing?.enabled) return this.json(503, { error: 'Paid upgrades are not active yet. Your Free plan remains available.', code: 'BILLING_NOT_ACTIVE' });
        if (!this.allow('billing:' + account.id, 6, 60_000)) return this.json(429, { error: 'Please wait before opening another payment page.' });
        if (workspaceId && core.workspaceRole(account.id, workspaceId) !== 'owner') return this.json(403, { error: 'Only the venue owner can manage billing.' });
        if (route === '/billing/portal') return this.json(200, { url: await billing.portal({ accountId: account.id, workspaceId }) });
        const body = await this.body(req); const plan = String(body.plan ?? ''), interval = String(body.interval ?? 'month');
        if (billing.mode === 'test' && body.acknowledgeTest !== true) return this.json(400, { error: 'This is a test checkout. Confirm that it will not charge money or activate the real paid plan.', code: 'TEST_CONFIRMATION_REQUIRED' });
        if (plan !== (product === 'pinpoint' ? 'pro' : 'venue') || !['month', 'year'].includes(interval) || (product === 'omotenashi' && interval !== 'month')) return this.json(400, { error: 'Choose an available plan.' });
        if (plan === 'venue' && (!workspaceId || !core.listWorkspaces(account.id).some(workspace => workspace.id === workspaceId && workspace.kind === 'venue'))) return this.json(400, { error: 'Create and select your venue first.' });
        if (core.getAccess(account.id, product, workspaceId).planId !== 'free') return this.json(409, { error: 'Use Manage subscription to change your existing plan.' });
        return this.json(200, { url: await billing.checkout({ accountId: account.id, email: account.email, workspaceId, plan, interval, requestId }) });
      }
      return this.json(404, { error: 'Not found.' });
    } catch (error) {
      if (error instanceof CoreError) {
        const code = error.code; return this.json(code === 'INVALID_CREDENTIALS' ? 401 : code === 'FORBIDDEN' ? 403 : code === 'TOO_LARGE' ? 413 : 400, { error: error.message, code, requestId });
      }
      // Provider/SQLite errors may include confidential details. Log only a diagnostic identifier.
      console.error('[product] request failed', requestId);
      return this.json(503, { error: 'This action could not be completed. Please try again later.', requestId });
    }
  }
}
