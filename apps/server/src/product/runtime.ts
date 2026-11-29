import type { Product } from "./types.js";
import { join } from 'node:path';
import { ProductionCore } from './core.js';
import { ContentStore } from './content.js';
import { ProductHttp } from './http.js';
import { StripeGateway } from './stripe.js';
import type { IncomingMessage, ServerResponse } from 'node:http';

export function createProductRuntime(dataDir: string, product: Product, version: string) {
  const source = process.env;
  const mode = source.PRODUCT_BILLING_MODE === 'test' ? 'test' : 'live';
  const core = new ProductionCore(join(dataDir, 'customers.sqlite'), { ...(source.STRIPE_SECRET_KEY && mode === 'live' ? { billingProvider: 'stripe' as const } : {}) });
  core.setBillingReady(false);
  const content = new ContentStore(core.db);
  const billing = new StripeGateway({ product, core, databasePath: core.db,
    mode, secretKey: source.STRIPE_SECRET_KEY, webhookSecret: source.STRIPE_WEBHOOK_SECRET, expectedAccountId: source.STRIPE_ACCOUNT_ID,
    priceMonthly: source.STRIPE_PRICE_MONTHLY, priceYearly: source.STRIPE_PRICE_YEARLY, portalConfiguration: source.STRIPE_PORTAL_CONFIGURATION,
    publicBaseUrl: source.PRODUCT_PUBLIC_BASE_URL ?? 'https://' + product + '-api.qolso.com' });
  const http = new ProductHttp({ product, core, content, billing, version });
  const ready = billing.initialise().then(enabled => { core.setBillingReady(enabled && mode === 'live'); console.info('[product] billing=' + (enabled ? mode : 'not-active')); return enabled; }).catch(() => { console.warn('[product] billing could not be verified; upgrades remain disabled'); return false; });
  return { core, content, billing, http, ready, close() { billing.close(); content.close(); core.close(); } };
}
export type ProductRuntime = ReturnType<typeof createProductRuntime>;

/** Route only our namespace; never consume bodies meant for existing integration handlers. */
export async function handleProductNode(runtime: ProductRuntime, req: IncomingMessage, res: ServerResponse, clientIp: string): Promise<boolean> {
  if (req.method === 'GET' && (req.url ?? '').split('?')[0] === '/account') {
    const returned = new URL(req.url!, 'http://localhost').searchParams.get('checkout');
    const target = new URL('https://' + runtime.http.options.product + '.qolso.com/app/');
    target.searchParams.set('account', '1');
    if (returned === 'returned' || returned === 'cancelled') target.searchParams.set('checkout', returned);
    res.writeHead(302, { location: target.href, 'cache-control': 'no-store' }); res.end(); return true;
  }
  if (!(req.url ?? '').split('?')[0]?.startsWith('/api/product/')) return false;
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) if (value) headers.set(key, Array.isArray(value) ? value.join(',') : value);
  let body: Buffer | undefined;
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    const parts: Buffer[] = []; let length = 0;
    for await (const part of req) { const chunk = Buffer.from(part); length += chunk.length; if (length > 256 * 1024) { res.writeHead(413, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify({ error: 'Request is too large.' })); return true; } parts.push(chunk); }
    body = Buffer.concat(parts);
  }
  const request = new Request('http://localhost' + req.url, { method: req.method, headers, ...(body ? { body: new Uint8Array(body) } : {}) });
  const response = await runtime.http.handle(request, clientIp);
  if (!response) return false;
  res.writeHead(response.status, Object.fromEntries(response.headers.entries())); res.end(Buffer.from(await response.arrayBuffer())); return true;
}
