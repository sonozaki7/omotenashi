// Isolated real HTTP/customer UI check. No production data, billing or connectors.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { ProductionCore } from '../../server/src/product/core.js';
import { ContentStore } from '../../server/src/product/content.js';
import { ProductHttp } from '../../server/src/product/http.js';
import { createApp } from '../../server/src/app.js';
import { Rooms } from '../../server/src/rooms.js';
import { Telegram } from '../../server/src/connectors/telegram.js';
import { ClaudeHandover } from '../../server/src/connectors/claude.js';
import { CloudSource } from '../src/source.js';

const dir = mkdtempSync(join(tmpdir(), 'omote-customer-browser-'));
const core = new ProductionCore(join(dir, 'customers.sqlite'), { billingProvider: 'stripe' });
const content = new ContentStore(core.db);
let httpNow = Date.now();
const http = new ProductHttp({ product: 'omotenashi', core, content, version: 'isolated-check', now: () => httpNow });
const product = { core, content, http } as Parameters<typeof createApp>[0]['product'];
const rooms = new Rooms(Date.now, [], 'legacy', join(dir, 'rooms.sqlite'));
const api = createApp({ rooms, product, teamRoom: 'CHECK', telegram: new Telegram(undefined, new Map()), claude: new ClaudeHandover(undefined), whisper: { transcribe: async () => 'Review the menu before service.' }, version: 'isolated-check' });
let ownerActions = 0;
api.on('request', req => { if (req.url?.startsWith('/api/action')) ownerActions++; });
await new Promise<void>(done => api.listen(0, '127.0.0.1', done));
const address = api.address();
assert.ok(address && typeof address !== 'string');
const apiBase = `http://127.0.0.1:${address.port}`;
const site = await preview({ root: resolve('.'), build: { outDir: 'dist-even' }, logLevel: 'error', preview: { host: '127.0.0.1', port: 0 } });
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ executablePath: existsSync(chrome) ? chrome : undefined });
const errors: string[] = [];
try {
  // Use the actual client and server together, not a mock that repeats its header names.
  const a = core.signup('venue-a@example.invalid', 'isolated venue password');
  const b = core.signup('venue-b@example.invalid', 'isolated venue password');
  const venueA = core.createVenueWorkspace(a.accountId, 'Venue A');
  const venueB = core.createVenueWorkspace(b.accountId, 'Venue B');
  await assert.rejects(CloudSource.connect(apiBase, 'test-device', 'floor', undefined, { token: 'invalid-session-token-1234567890', workspaceId: venueA }));
  await assert.rejects(CloudSource.connect(apiBase, 'test-device', 'floor', undefined, { token: a.sessionToken, workspaceId: venueA }), 'Free must not fall through to an anonymous floor');
  for (const [account, workspace, name] of [[a, venueA, 'Venue A'], [b, venueB, 'Venue B']] as const) {
    core.applyVerifiedSubscriptionSnapshot({ verified: true, provider: 'stripe', eventId: `fictional-${workspace}`, eventCreatedAtMs: Date.now(), workspaceId: workspace, product: 'omotenashi', providerCustomerId: `fictional-${workspace}`, providerSubscriptionId: `fictional-${workspace}`, priceId: 'fictional-venue-price', planId: 'venue', status: 'active', currentPeriodEndMs: Date.now() + 86400000 });
    const setup = await fetch(`${apiBase}/api/venue/setup`, { method: 'POST', headers: { authorization: `Bearer ${account.sessionToken}`, 'x-product-workspace': workspace, 'x-idempotency-key': `setup-${workspace}`, 'content-type': 'application/json' }, body: JSON.stringify({ name, tables: [], menu: [] }) });
    assert.equal(setup.status, 200);
    const source = await CloudSource.connect(apiBase, 'test-device', 'floor', undefined, { token: account.sessionToken, workspaceId: workspace });
    assert.equal(source.floor().venue.name, name);
    assert.equal(source.floor().tables.length, 0, 'A real venue must not receive sample guest data');
    source.stop();
  }
  await assert.rejects(CloudSource.connect(apiBase, 'test-device', 'floor', undefined, { token: a.sessionToken, workspaceId: venueB }), 'another venue must remain private');
  for (const width of [320, 375, 390, 768, 1024, 1440]) {
    // These are separate usability runs, not a sign-in load test. Advance the injected limiter clock.
    httpNow += 10 * 60000 + 1;
    const context = await browser.newContext({ viewport: { width, height: 1000 } });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    let releaseOwner: (() => void) | undefined;
    if (width === 390) {
      const hold = new Promise<void>(done => { releaseOwner = done; });
      await page.route(`${apiBase}/api/floor?*`, async route => { await hold; await route.continue(); });
    }
    await page.goto(`${site.resolvedUrls!.local[0]}?account=1&room=CHECK&api=${encodeURIComponent(apiBase)}`);
    if (!releaseOwner) await page.waitForFunction(() => document.querySelector('#link')?.textContent?.startsWith('Cloud'));
    const panel = page.locator('#customer-panel');
    await panel.locator('.cp-tabs').getByRole('button', { name: 'Create account', exact: true }).click();
    await panel.getByLabel('Email', { exact: true }).fill(`browser-${width}@example.invalid`);
    const password = 'isolated customer passphrase';
    await panel.getByLabel('Password (12+ characters)', { exact: true }).fill(password);
    await panel.locator('form').getByRole('button', { name: 'Create account', exact: true }).click();
    await panel.getByText('Recovery secret:', { exact: false }).waitFor();
    const secret = (await panel.getByText('Recovery secret:', { exact: false }).textContent())!.slice('Recovery secret: '.length);
    if (releaseOwner) {
      const response = page.waitForResponse(response => response.url().startsWith(`${apiBase}/api/floor?`));
      releaseOwner(); await (await response).finished();
      await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => done())));
    }
    await page.waitForFunction(() => document.querySelector('#link')?.textContent === 'Practice');
    if (width === 320) {
      for (const provider of ['codex', 'claude']) {
        const path = resolve(`../../tools/curriculum-connector/evidence/${provider}-curriculum.json`);
        const curriculum = JSON.parse(readFileSync(path, 'utf8'));
        await panel.locator('input[type=file][accept=".json,application/json"]').setInputFiles(path);
        await panel.getByText(`Imported ${curriculum.lessons.length} lessons from ${provider === 'codex' ? 'Codex' : 'Claude Code'}. Review the draft, then save.`, { exact: true }).waitFor();
        assert.ok((await panel.locator('textarea').inputValue()).includes(curriculum.lessons[0].excerpt));
        await panel.getByRole('button', { name: 'Save to my Free account', exact: true }).click();
        await panel.getByText('Saved. Free accounts can keep personal content without payment.', { exact: true }).waitFor();
      }
      // UI/audio adapter fixture only; actual Whisper proof is recorded separately against the public service.
      await panel.locator('input[type=file][accept=".wav,audio/wav"]').setInputFiles({ name: 'voice.wav', mimeType: 'audio/wav', buffer: Buffer.alloc(4000) });
      await panel.getByText('Voice memo added to your draft. Review, then save or export for Codex / Claude.', { exact: true }).waitFor();
      assert.match(await panel.locator('textarea').inputValue(), /Review the menu before service/);
    }
    if (width === 320) {
      await panel.locator('textarea').fill('');
      await panel.locator('textarea').pressSequentially('A calm first shift');
      assert.equal(await panel.locator('textarea').inputValue(), 'A calm first shift', 'Typing spaces in a training draft never triggers ring controls or microphone capture');
    }
    const before = ownerActions;
    await page.locator('#say-input').fill('note table 4 seat 2 keep this private');
    await page.locator('#say-input').press('Enter');
    assert.equal(await page.locator('#say-input').inputValue(), '');
    await panel.getByPlaceholder('Title, for example: Spring menu briefing').fill('My menu · お品書き');
    await panel.locator('textarea').fill('My own source material. Allergy details must always be checked with the kitchen. '.repeat(12));
    await panel.getByRole('button', { name: 'Save to my Free account', exact: true }).click();
    await panel.locator('.cp-document strong').getByText('My menu · お品書き', { exact: true }).waitFor();
    assert.equal(ownerActions, before, 'Free signup must detach the owner demo connection');
    await page.reload();
    await panel.locator('.cp-document strong').getByText('My menu · お品書き', { exact: true }).waitFor();
    await panel.locator('.cp-document').filter({ hasText: 'My menu · お品書き' }).getByRole('button', { name: 'Read', exact: true }).click();
    const reader = panel.getByRole('dialog');
    await reader.waitFor();
    await reader.getByRole('button', { name: 'Next', exact: true }).click();
    assert.match(await reader.locator('.cp-count').textContent() ?? '', /2/);
    await page.keyboard.press('Escape');
    await reader.waitFor({ state: 'detached' });
    const exportDownload = page.waitForEvent('download');
    await panel.getByRole('button', { name: 'Export my content', exact: true }).click();
    assert.match((await exportDownload).suggestedFilename(), /export\.json$/);
    const failures = await panel.evaluate(root => {
      const bad: string[] = [];
      if (document.documentElement.scrollWidth > innerWidth) bad.push('page overflow');
      for (const card of root.querySelectorAll('.cp-card')) {
        const parent = card.getBoundingClientRect();
        for (const child of card.querySelectorAll('input,textarea,select,button,p,strong')) {
          const box = child.getBoundingClientRect();
          if (box.width && (box.left < parent.left - 1 || box.right > parent.right + 1)) bad.push(`${child.tagName}: ${child.textContent?.slice(0, 60) ?? ''} (${Math.round(box.width)}px in ${Math.round(parent.width)}px)`);
        }
      }
      return bad;
    });
    assert.deepEqual(failures, [], `${width}px customer component containment`);
    await panel.locator('textarea').fill('Confidential unsaved draft belonging only to account A');
    await panel.getByRole('button', { name: 'Sign out', exact: true }).click();
    await panel.locator('.cp-tabs').getByRole('button', { name: 'Recover access', exact: true }).click();
    await panel.getByLabel('Email', { exact: true }).fill(`browser-${width}@example.invalid`);
    await panel.getByLabel('New password (12+ characters)', { exact: true }).fill(password + ' changed');
    await panel.getByLabel('Recovery secret', { exact: true }).fill(secret);
    await panel.locator('form').getByRole('button', { name: 'Recover access', exact: true }).click();
    await panel.getByRole('button', { name: 'Sign out', exact: true }).waitFor();
    page.once('dialog', dialog => dialog.accept(password + ' changed'));
    await panel.getByRole('button', { name: 'Delete account', exact: true }).click();
    await panel.getByText('Account deleted.', { exact: true }).waitFor();
    if (width === 320) {
      await panel.locator('.cp-tabs').getByRole('button', { name: 'Create account', exact: true }).click();
      await panel.getByLabel('Email', { exact: true }).fill('different-browser-user@example.invalid');
      await panel.getByLabel('Password (12+ characters)', { exact: true }).fill(password);
      await panel.locator('form').getByRole('button', { name: 'Create account', exact: true }).click();
      await panel.getByRole('button', { name: 'Sign out', exact: true }).waitFor();
      assert.equal(await panel.locator('textarea').inputValue(), '', 'new account must not restore account A draft');
    }
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log('Customer real HTTP/UI: 6 widths; signup, save, reload, reader, export, recovery and deletion passed.');
} finally {
  await browser.close();
  await new Promise<void>(done => site.httpServer!.close(() => done()));
  await new Promise<void>(done => api.close(() => done()));
  rooms.close(); content.close(); core.close();
  rmSync(dir, { recursive: true, force: true });
}
