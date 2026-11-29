import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHmac } from 'node:crypto';
import { ProductionCore } from '../src/product/core.js';
import { ContentStore } from '../src/product/content.js';
import { ProductHttp } from '../src/product/http.js';
import { StripeGateway } from '../src/product/stripe.js';

const password = 'fictional test passphrase 123';
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'omote-product-'));
  const core = new ProductionCore(join(dir, 'core.sqlite'), { billingProvider: 'stripe' });
  const content = new ContentStore(join(dir, 'content.sqlite'));
  const http = new ProductHttp({ product: 'omotenashi', core, content, version: 'test' });
  return { dir, core, content, http, close() { core.close(); content.close(); rmSync(dir, { recursive: true, force: true }); } };
}
async function request(http: ProductHttp, path: string, method = 'GET', body?: unknown, token?: string) {
  const result = await http.handle(new Request('https://example.invalid/api/product' + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), '127.0.0.1');
  assert.ok(result); return { status: result.status, body: await result.json() as Record<string, any> };
}
test('Free signup, own content, recovery and delete are isolated and paid state is not client-controlled', async () => {
  const f = fixture();
  try {
    const a = await request(f.http, '/auth/signup', 'POST', { email: 'a@example.invalid', password, plan: 'venue' });
    const b = await request(f.http, '/auth/signup', 'POST', { email: 'b@example.invalid', password });
    assert.equal(a.status, 201); assert.equal(b.status, 201);
    const token = a.body.sessionToken;
    assert.equal((await request(f.http, '/me', 'GET', undefined, token)).body.access.planId, 'free');
    const saved = await request(f.http, '/content', 'POST', { title: '<script>not HTML</script>', text: 'My own actual service notes. 田中', kind: 'training' }, token);
    assert.equal(saved.status, 201);
    assert.equal((await request(f.http, '/content', 'GET', undefined, b.body.sessionToken)).body.documents.length, 0);
    assert.equal((await request(f.http, '/content/' + saved.body.document.id, 'DELETE', undefined, b.body.sessionToken)).status, 404);
    assert.equal((await request(f.http, '/checkout', 'POST', { plan: 'venue', interval: 'month' }, token)).status, 503);
    const exported = await request(f.http, '/export', 'GET', undefined, token);
    assert.equal(exported.body.documents[0].text, 'My own actual service notes. 田中');
    assert.equal(JSON.stringify(exported.body).includes('password_hash'), false);
    const recovered = await request(f.http, '/auth/recover', 'POST', { email: 'a@example.invalid', recoverySecret: a.body.recoverySecret, newPassword: password + ' changed' });
    assert.equal(recovered.status, 200); assert.ok(recovered.body.recoverySecret);
    assert.equal((await request(f.http, '/me', 'GET', undefined, token)).status, 401);
    assert.equal((await request(f.http, '/account', 'DELETE', { password: 'incorrect' }, recovered.body.sessionToken)).status, 401);
    assert.equal((await request(f.http, '/account', 'DELETE', { password: password + ' changed' }, recovered.body.sessionToken)).status, 200);
    assert.equal(f.content.list(a.body.accountId).length, 0);
  } finally { f.close(); }
});
test('account sessions and personal content survive fresh service objects', async () => {
  const f = fixture();
  try {
    const a = f.core.signup('restart@example.invalid', password);
    f.content.save(a.accountId, { title: 'Real notes', text: 'Not a fictional restaurant.' });
    f.core.close(); f.content.close();
    const core = new ProductionCore(join(f.dir, 'core.sqlite')); const content = new ContentStore(join(f.dir, 'content.sqlite'));
    try { assert.equal(core.authenticateSession(a.sessionToken)?.id, a.accountId); assert.equal(content.list(a.accountId)[0]?.text, 'Not a fictional restaurant.'); }
    finally { core.close(); content.close(); }
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});
test('signup bodies are bounded and authentication cannot be omitted', async () => {
  const f = fixture();
  try {
    assert.equal((await request(f.http, '/me')).status, 401);
    assert.equal((await request(f.http, '/auth/signup', 'POST', { email: 'x@example.invalid', password: 'x'.repeat(300_000) })).status, 413);
    for (let n = 0; n < 13; n++) await request(f.http, '/auth/login', 'POST', { email: 'missing@example.invalid', password });
    assert.equal((await request(f.http, '/auth/login', 'POST', { email: 'missing@example.invalid', password })).status, 429);
  } finally { f.close(); }
});
for (const mode of ['live', 'test'] as const) test(`Stripe ${mode} binds checkout, rejects cross-mode events, and never grants real access from test payments`, async () => {
  const f = fixture(); const a = f.core.signup('billing@example.invalid', password); let checkoutCount = 0;
  const webhookSecret = 'whsec_fictional_test_only';
  let active = false;
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input); let result: Record<string, unknown>;
    if (url.endsWith('/account')) result = { id: 'acct_test', charges_enabled: true, details_submitted: true };
    else if (url.endsWith('/prices/price_month')) result = { id: 'price_month', active: true, currency: 'usd', unit_amount: 399, livemode: mode === 'live', metadata: { owner_project: 'qolso', product_project: 'pinpoint' }, recurring: { interval: 'month', interval_count: 1 } };
    else if (url.includes('billing_portal/configurations/')) result = { active: true, livemode: mode === 'live', features: { subscription_cancel: { enabled: true } } };
    else if (url.endsWith('/customers')) result = { id: 'cus_test' };
    else if (url.includes('/subscriptions?')) result = { data: [] };
    else if (url.endsWith('/checkout/sessions')) {
      checkoutCount++; const fields = new URLSearchParams(String(init?.body));
      assert.equal(fields.get('line_items[0][price]'), 'price_month'); assert.equal(fields.get('customer'), 'cus_test');
      result = { id: 'cs_test', url: 'https://checkout.stripe.com/c/pay/test', expires_at: Math.floor(Date.now() / 1000) + 3600 };
    } else if (url.endsWith('/subscriptions/sub_test')) result = { id: 'sub_test', livemode: mode === 'live', customer: 'cus_test', status: active ? 'active' : 'incomplete', metadata: { product: 'pinpoint', accountId: a.accountId, workspaceId: '' }, items: { data: [{ quantity: 1, price: { id: 'price_month' }, current_period_end: Math.floor(Date.now() / 1000) + 86400 }] } };
    else throw new Error('Unexpected mocked Stripe route: ' + url);
    return new Response(JSON.stringify(result), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const stripe = new StripeGateway({ core: f.core, product: 'pinpoint', databasePath: join(f.dir, 'billing.sqlite'), secretKey: mode === 'live' ? 'sk_live_fictional' : 'sk_test_fictional', webhookSecret, expectedAccountId: 'acct_test', priceMonthly: 'price_month', portalConfiguration: 'bpc_test', publicBaseUrl: 'https://pinpoint-api.example.invalid', mode, fetch: fakeFetch });
  try {
    assert.equal(await stripe.initialise(), true);
    const input = { accountId: a.accountId, email: 'billing@example.invalid', plan: 'pro', interval: 'month', requestId: 'request1' };
    const first = await stripe.checkout(input); assert.equal(await stripe.checkout(input), first); assert.equal(checkoutCount, 1);
    assert.equal(f.core.getAccess(a.accountId, 'pinpoint').planId, 'free');
    const event = { id: 'evt_test1', created: Math.floor(Date.now() / 1000), livemode: mode === 'live', type: 'customer.subscription.updated', data: { object: { id: 'sub_test', status: 'active' } } };
    const raw = Buffer.from(JSON.stringify(event)); const stamp = Math.floor(Date.now() / 1000); const signature = 't=' + stamp + ',v1=' + createHmac('sha256', webhookSecret).update(stamp + '.').update(raw).digest('hex');
    await assert.rejects(stripe.webhook(raw, 't=1,v1=bad'));
    await stripe.webhook(raw, signature); assert.equal(f.core.getAccess(a.accountId, 'pinpoint').planId, 'free', 'payload claims active but retrieved state is incomplete');
    active = true; event.id = 'evt_test2'; const next = Buffer.from(JSON.stringify(event)); const sig2 = 't=' + stamp + ',v1=' + createHmac('sha256', webhookSecret).update(stamp + '.').update(next).digest('hex');
    await stripe.webhook(next, sig2); assert.equal(f.core.getAccess(a.accountId, 'pinpoint').planId, mode === 'live' ? 'pro' : 'free');
    await stripe.webhook(next, sig2); assert.equal(f.core.getAccess(a.accountId, 'pinpoint').planId, mode === 'live' ? 'pro' : 'free');
    assert.equal(stripe.testSubscription(a.accountId)?.status ?? null, mode === 'test' ? 'active' : null);
    const opposite = Buffer.from(JSON.stringify({ ...event, id: 'evt_wrongmode', livemode: mode !== 'live' }));
    const oppositeSig = 't=' + stamp + ',v1=' + createHmac('sha256', webhookSecret).update(stamp + '.').update(opposite).digest('hex');
    await assert.rejects(stripe.webhook(opposite, oppositeSig));
    if (mode === 'test') {
      const http = new ProductHttp({ product: 'pinpoint', core: f.core, content: f.content, billing: stripe, version: 'test' });
      assert.equal((await request(http, '/config')).body.billingMode, 'test');
      assert.equal((await request(http, '/checkout', 'POST', { plan: 'pro', interval: 'month' }, a.sessionToken)).body.code, 'TEST_CONFIRMATION_REQUIRED');
      assert.equal((await request(http, '/checkout', 'POST', { plan: 'pro', interval: 'month', acknowledgeTest: true }, a.sessionToken)).status, 200);
    }
  } finally { stripe.close(); f.close(); }
});
