import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import { captureAcquisitionLead, getAcquisitionLeadDetail, moveAcquisitionLeadStage } from '../src/acquisition-service.js';
import { recordPublicAnalyticsEvent } from '../src/analytics-service.js';
import { authenticate, AuthorizationError, provisionUser, readSession, refreshCsrf, requireRole, revokeSession, validateCsrf } from '../src/auth-service.js';
import { createDatabaseBackup, restoreDatabaseBackup, verifyDatabaseBackup } from '../src/backup-service.js';
import { changeContentAssetStatus, getCampaignDetail, recordLeadRevenue, updateContentAsset } from '../src/campaign-service.js';
import { loadConfig, validateProductionConfig } from '../src/config.js';
import { openDatabase } from '../src/database.js';
import { createGrowthServer } from '../src/production-server.js';
import { createRateLimiter } from '../src/rate-limiter.js';
import { verifyTurnstile } from '../src/turnstile-service.js';

const config = {
  environment: 'test', production: false, publicOrigin: null, privateOrigin: null,
  sessionSecret: 'test-session-secret-with-more-than-32-characters', sessionHours: 8,
  secureCookies: false, trustProxy: false,
};

function validLead(overrides = {}) {
  return {
    organizationSlug: 'zenith-techsphere', offerSlug: 'whatsapp-crm-workflow',
    formVersion: 'whatsapp-crm-assessment-v2', isTest: false, honeypot: '',
    contact: { fullName: 'Test Buyer', email: 'buyer@example.test', phone: '+919876543210', companyName: 'Buyer Test Co', city: 'Lucknow', roleTitle: 'Founder', preferredChannel: 'phone' },
    qualificationAnswers: { industry: 'Services', teamSize: '6-20', enquiryVolume: '101-500', currentProcesses: ['whatsapp', 'excel-sheets'], problems: ['leads-not-followed-up', 'no-attribution'], requirement: 'We need every enquiry assigned and followed through to an auditable outcome.', buyingReadiness: 'actively-looking', budgetBand: '75000-200000' },
    attribution: { landingPage: 'https://growth.example.test/solutions/whatsapp-crm-workflow/', utmSource: 'linkedin', utmMedium: 'organic_social', utmCampaign: 'workflow_assessment', utmContent: 'leads-disappear-after-whatsapp' },
    consents: { dataProcessing: { granted: true, textVersion: 'data-v2' }, phone: { granted: true, textVersion: 'phone-v2' }, email: { granted: false, textVersion: 'email-v2' }, whatsapp: { granted: false, textVersion: 'wa-v2' } },
    ...overrides,
  };
}

async function dispatch(server, { method = 'GET', url = '/', headers = {}, body = null } = {}) {
  const request = new PassThrough();
  request.method = method; request.url = url; request.socket = { remoteAddress: '127.0.0.1' };
  request.headers = { host: 'local.test', ...headers };
  if (body !== null) {
    request.headers['content-type'] = 'application/json';
    request.end(JSON.stringify(body));
  } else request.end();
  return new Promise((resolve, reject) => {
    const response = new EventEmitter();
    response.headers = {}; response.statusCode = 200;
    response.setHeader = (name, value) => { response.headers[name.toLowerCase()] = value; };
    response.writeHead = (status, responseHeaders = {}) => { response.statusCode = status; for (const [name, value] of Object.entries(responseHeaders)) response.setHeader(name, value); };
    response.end = (payload = '') => { response.payload = String(payload); response.emit('finish'); resolve(response); };
    Promise.resolve(server.listeners('request')[0](request, response)).catch(reject);
  });
}

describe('Increment 4 production readiness', () => {
  test('stores password hashes, expires/revokes sessions, validates CSRF, and enforces roles', () => {
    const db = openDatabase(':memory:');
    provisionUser(db, { organizationSlug: 'zenith-techsphere', username: 'owner', password: 'A-strong-test-password!', role: 'admin' });
    const row = db.prepare('SELECT * FROM auth_users WHERE username = ?').get('owner');
    assert.notEqual(row.password_hash, 'A-strong-test-password!');
    const login = authenticate(db, { username: 'owner', password: 'A-strong-test-password!' }, config, new Date('2026-09-20T00:00:00Z'));
    const session = readSession(db, login.token, config, new Date('2026-09-20T00:01:00Z'));
    validateCsrf(session, login.csrfToken, config);
    requireRole(session, 'admin');
    assert.equal(readSession(db, login.token, config, new Date('2026-09-21T00:00:00Z')), null);
    revokeSession(db, session.id, new Date('2026-09-20T00:02:00Z'));
    assert.equal(readSession(db, login.token, config, new Date('2026-09-20T00:03:00Z')), null);
    provisionUser(db, { organizationSlug: 'zenith-techsphere', username: 'member', password: 'Another-test-password!', role: 'member' });
    const member = authenticate(db, { username: 'member', password: 'Another-test-password!' }, config).user;
    assert.throws(() => requireRole(member, 'admin'), AuthorizationError);
    db.close();
  });

  test('denies private APIs and grants authenticated tenant access with CSRF-protected mutations', async () => {
    const db = openDatabase(':memory:');
    provisionUser(db, { organizationSlug: 'zenith-techsphere', username: 'owner', password: 'A-strong-test-password!', role: 'admin' });
    const server = createGrowthServer({ database: db, config });
    const denied = await dispatch(server, { url: '/api/v1/organizations/zenith-techsphere/leads' });
    assert.equal(denied.statusCode, 401);
    const login = await dispatch(server, { method: 'POST', url: '/api/v1/auth/login', body: { username: 'owner', password: 'A-strong-test-password!' } });
    assert.equal(login.statusCode, 200);
    const cookie = login.headers['set-cookie'].split(';')[0];
    const csrf = JSON.parse(login.payload).csrfToken;
    const allowed = await dispatch(server, { url: '/api/v1/organizations/zenith-techsphere/leads', headers: { cookie } });
    assert.equal(allowed.statusCode, 200);
    const rejectedMutation = await dispatch(server, { method: 'PATCH', url: '/api/v1/organizations/zenith-techsphere/budget', headers: { cookie }, body: {} });
    assert.equal(rejectedMutation.statusCode, 403);
    const acceptedCsrf = await dispatch(server, { method: 'PATCH', url: '/api/v1/organizations/zenith-techsphere/budget', headers: { cookie, 'x-csrf-token': csrf }, body: { monthlyBudgetMinor: 0, currency: 'INR', expectedVersion: 1 } });
    assert.equal(acceptedCsrf.statusCode, 200);
    db.close();
  });

  test('separates public and private host surfaces in production', async () => {
    const db = openDatabase(':memory:');
    const production = { ...config, environment: 'production', production: true, publicOrigin: 'https://www.example.test', publicApiOrigin: 'https://automation.example.test', privateOrigin: 'https://growth.example.test', secureCookies: true };
    const server = createGrowthServer({ database: db, config: production });
    const publicLanding = await dispatch(server, { url: '/solutions/whatsapp-crm-workflow/', headers: { host: 'www.example.test' } });
    assert.equal(publicLanding.statusCode, 200);
    const privateOnPublic = await dispatch(server, { url: '/crm/', headers: { host: 'www.example.test' } });
    assert.equal(privateOnPublic.statusCode, 403);
    const loginOnPrivate = await dispatch(server, { url: '/login', headers: { host: 'growth.example.test' } });
    assert.equal(loginOnPrivate.statusCode, 200);
    const landingOnPrivate = await dispatch(server, { url: '/solutions/whatsapp-crm-workflow/', headers: { host: 'growth.example.test' } });
    assert.equal(landingOnPrivate.statusCode, 403);
    const publicApiOnPrivate = await dispatch(server, { method: 'POST', url: '/api/v1/public/analytics', headers: { host: 'growth.example.test', origin: 'https://www.example.test' }, body: { organizationSlug: 'zenith-techsphere', eventType: 'landing_page_view' } });
    assert.equal(publicApiOnPrivate.statusCode, 403);
    const publicValidationError = await dispatch(server, { method: 'POST', url: '/api/v1/public/analytics', headers: { host: 'automation.example.test', origin: 'https://www.example.test' }, body: {} });
    assert.equal(publicValidationError.statusCode, 400);
    assert.equal(publicValidationError.headers['access-control-allow-origin'], 'https://www.example.test');
    db.close();
  });

  test('records privacy-conscious analytics and separate consent without WhatsApp inference', () => {
    const db = openDatabase(':memory:');
    recordPublicAnalyticsEvent(db, { organizationSlug: 'zenith-techsphere', eventType: 'landing_page_view', anonymousSessionId: 'anonymous-test', pagePath: '/solutions/whatsapp-crm-workflow/', attribution: { utmCampaign: 'workflow_assessment', utmContent: 'leads-disappear-after-whatsapp' } });
    const captured = captureAcquisitionLead(db, validLead(), { idempotencyKey: 'increment4-consent' });
    const internal = db.prepare('SELECT id FROM leads WHERE public_reference = ?').get(captured.reference);
    const detail = getAcquisitionLeadDetail(db, 'zenith-techsphere', internal.id);
    assert.deepEqual(detail.consents.map((item) => item.channel), ['data_processing', 'phone']);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM analytics_events WHERE event_type = 'landing_page_view'").get().count, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM analytics_events WHERE event_type = 'form_submitted'").get().count, 1);
    db.close();
  });

  test('edits draft content with history and keeps published content immutable', () => {
    const db = openDatabase(':memory:');
    const campaignId = 'campaign_workflow_assessment_organic';
    updateContentAsset(db, 'zenith-techsphere', campaignId, 'asset_founder_leads_disappear', { title: 'Edited title', hook: 'Edited concrete hook', body: 'Edited body copy', cta: 'Request an assessment', intendedPlatform: 'founder_linkedin' }, 'owner');
    changeContentAssetStatus(db, 'zenith-techsphere', campaignId, 'asset_founder_leads_disappear', { status: 'approved' }, 'owner');
    changeContentAssetStatus(db, 'zenith-techsphere', campaignId, 'asset_founder_leads_disappear', { status: 'published' }, 'owner');
    assert.throws(() => updateContentAsset(db, 'zenith-techsphere', campaignId, 'asset_founder_leads_disappear', { title: 'No', hook: 'No', body: 'No', cta: 'No', intendedPlatform: 'x' }, 'owner'));
    const detail = getCampaignDetail(db, 'zenith-techsphere', campaignId, new Date('2026-09-23T12:00:00Z'));
    assert.equal(detail.schedule.length, 7);
    assert.ok(detail.assets.find((item) => item.id === 'asset_founder_leads_disappear').statusHistory.length >= 4);
    db.close();
  });

  test('records expected and actual value only after a campaign-attributed win', () => {
    const db = openDatabase(':memory:');
    const captured = captureAcquisitionLead(db, validLead(), { idempotencyKey: 'increment4-revenue' });
    const lead = db.prepare('SELECT id FROM leads WHERE public_reference = ?').get(captured.reference);
    assert.throws(() => recordLeadRevenue(db, 'zenith-techsphere', lead.id, { amountMinor: 100000, currency: 'INR', valueType: 'expected' }, 'owner'));
    moveAcquisitionLeadStage(db, 'zenith-techsphere', lead.id, { stageCode: 'won', reason: 'Signed' }, 'owner');
    recordLeadRevenue(db, 'zenith-techsphere', lead.id, { amountMinor: 21000000, currency: 'INR', valueType: 'actual', notes: 'Paid contract' }, 'owner');
    const detail = getAcquisitionLeadDetail(db, 'zenith-techsphere', lead.id);
    assert.equal(detail.revenue[0].amount_minor, 21000000);
    assert.equal(detail.revenue[0].value_type, 'actual');
    db.close();
  });

  test('creates, verifies, and restores a consistent SQLite backup', () => {
    const directory = mkdtempSync(join(tmpdir(), 'zenith-growth-backup-'));
    const source = join(directory, 'source.sqlite');
    const db = openDatabase(source); db.close();
    const backup = createDatabaseBackup(source, join(directory, 'backups'), new Date('2026-09-20T12:00:00Z'));
    assert.equal(verifyDatabaseBackup(backup.backupPath).valid, true);
    const target = join(directory, 'restored.sqlite');
    restoreDatabaseBackup(backup.backupPath, target, { confirm: true });
    const restored = new DatabaseSync(target, { readOnly: true });
    assert.equal(restored.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    restored.close();
  });

  test('fails closed on invalid production config, verifies Turnstile, and rate-limits repeated requests', async () => {
    assert.throws(() => loadConfig({ GROWTH_PLATFORM_ENV: 'production', GROWTH_PUBLIC_ORIGIN: 'http://unsafe.test', GROWTH_PRIVATE_ORIGIN: 'https://ops.test', GROWTH_SESSION_SECRET: '12345678901234567890123456789012' }));
    const incomplete = loadConfig({ GROWTH_PLATFORM_ENV: 'production', GROWTH_PUBLIC_ORIGIN: 'https://www.example.test', GROWTH_PUBLIC_API_ORIGIN: 'https://automation.example.test', GROWTH_PRIVATE_ORIGIN: 'https://growth.example.test', GROWTH_SESSION_SECRET: '12345678901234567890123456789012' });
    assert.ok(validateProductionConfig(incomplete).includes('GROWTH_TURNSTILE_SECRET is required'));
    const challenge = await verifyTurnstile({ token: 'valid-token', secret: 'secret', expectedHostname: 'www.example.test', fetchImpl: async () => new Response(JSON.stringify({ success: true, hostname: 'www.example.test' }), { status: 200 }) });
    assert.equal(challenge.success, true);
    const wrongHost = await verifyTurnstile({ token: 'valid-token', secret: 'secret', expectedHostname: 'www.example.test', fetchImpl: async () => new Response(JSON.stringify({ success: true, hostname: 'evil.example.test' }), { status: 200 }) });
    assert.equal(wrongHost.success, false);
    const limit = createRateLimiter({ limit: 2, windowMs: 1000 });
    assert.equal(limit('ip', 0).allowed, true);
    assert.equal(limit('ip', 1).allowed, true);
    assert.equal(limit('ip', 2).allowed, false);
    assert.equal(limit('ip', 1001).allowed, true);
  });
});
