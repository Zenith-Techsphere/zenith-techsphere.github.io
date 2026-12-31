import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AcquisitionConflictError, AcquisitionNotFoundError, AcquisitionValidationError,
  captureAcquisitionLead, createManualLead, getAcquisitionLeadDetail, listAcquisitionLeads,
  listCrmOptions, moveAcquisitionLeadStage,
} from './acquisition-service.js';
import { AnalyticsValidationError, recordPublicAnalyticsEvent } from './analytics-service.js';
import {
  AuthenticationError, AuthorizationError, authenticate, ensureBootstrapAdmin,
  readSession, refreshCsrf, requireRole, revokeSession, validateCsrf,
} from './auth-service.js';
import {
  BudgetConflictError, BudgetNotFoundError, BudgetValidationError,
  getBudgetOverview, getReportingMonth, updateMonthlyBudget,
} from './budget-service.js';
import {
  CampaignConflictError, CampaignNotFoundError, CampaignValidationError,
  buildOutreachLeadPayload, buildTrackedLink, changeContentAssetStatus, changeOutreachStatus,
  createOrganicCampaign, createOutreachProspect, getCampaignDetail, linkOutreachProspectLead,
  listCampaigns, recordCampaignEffort, recordDistribution, recordLeadRevenue,
  updateContentAsset, updateDistributionMetrics,
} from './campaign-service.js';
import { loadConfig, validateProductionConfig } from './config.js';
import { openDatabase } from './database.js';
import { seedDemoLeads } from './demo-seed.js';
import { listCampaignOptions } from './campaign-service.js';
import {
  OpsNotFoundError, OpsValidationError,
  createComplianceItem, createExperiment, getOpsOverview,
  recordActivity, recordLedgerEntry, updateComplianceItem, updateExperiment,
  updateOpsSettings,
} from './ops-service.js';
import { createRateLimiter } from './rate-limiter.js';
import { TrialValidationError, verifyOrIssueInstallTrial } from './trial-service.js';
import { verifyTurnstile } from './turnstile-service.js';

const SOURCE_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const PROJECT_DIRECTORY = join(SOURCE_DIRECTORY, '..');
const PUBLIC_DIRECTORY = join(PROJECT_DIRECTORY, 'public');
const MAX_BODY_BYTES = 16 * 1024;

const files = new Map([
  ['/', ['ops.html', true]], ['/budget', ['index.html', true]], ['/budget/', ['index.html', true]],
  ['/app.js', ['app.js', true]], ['/styles.css', ['styles.css', true]], ['/topbar.css', ['topbar.css', true]],
  ['/crm', ['crm.html', true]], ['/crm/', ['crm.html', true]], ['/crm.js', ['crm.js', true]], ['/crm.css', ['crm.css', true]],
  ['/campaigns', ['campaigns.html', true]], ['/campaigns/', ['campaigns.html', true]], ['/campaigns.js', ['campaigns.js', true]], ['/campaigns.css', ['campaigns.css', true]],
  ['/ops', ['ops.html', true]], ['/ops/', ['ops.html', true]], ['/ops.js', ['ops.js', true]], ['/ops.css', ['ops.css', true]],
  ['/favicon.svg', ['favicon.svg', false]], ['/favicon.ico', ['favicon-32x32.png', false]], ['/favicon-32x32.png', ['favicon-32x32.png', false]],
  ['/auth-client.js', ['auth-client.js', false]], ['/login', ['login.html', false]], ['/login/', ['login.html', false]], ['/login.js', ['login.js', false]], ['/login.css', ['login.css', false]],
  ['/solutions/whatsapp-crm-workflow', ['offer.html', false]], ['/solutions/whatsapp-crm-workflow/', ['offer.html', false]],
  ['/growth/offer.js', ['offer.js', false]], ['/growth/offer.css', ['offer.css', false]], ['/growth/growth-config.js', ['growth-config.js', false]], ['/privacy', ['privacy.html', false]], ['/privacy/', ['privacy.html', false]],
]);

function parseCookies(request) {
  return Object.fromEntries((request.headers.cookie ?? '').split(';').map((part) => part.trim()).filter(Boolean).map((part) => {
    const index = part.indexOf('=');
    return [decodeURIComponent(part.slice(0, index)), decodeURIComponent(part.slice(index + 1))];
  }));
}

function clientIp(request, config) {
  if (config.trustProxy) return String(request.headers['x-forwarded-for'] ?? '').split(',')[0].trim() || request.socket.remoteAddress || 'unknown';
  return request.socket.remoteAddress || 'unknown';
}

function writeSecurityHeaders(response, config) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'");
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  if (config.production) response.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
}

function sendJson(response, config, statusCode, value, headers = {}) {
  writeSecurityHeaders(response, config);
  response.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  response.end(statusCode === 204 ? undefined : JSON.stringify(value));
}

function sendFile(response, config, filename) {
  const extension = extname(filename);
  const contentTypes = {
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml; charset=utf-8',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.html': 'text/html; charset=utf-8',
  };
  const contentType = contentTypes[extension] ?? 'application/octet-stream';
  writeSecurityHeaders(response, config);
  response.writeHead(200, { 'Content-Type': contentType });
  response.end(readFileSync(join(PUBLIC_DIRECTORY, filename)));
}

async function readJsonBody(request) {
  if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) throw new AcquisitionValidationError('Content-Type must be application/json');
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new AcquisitionValidationError('request body is too large');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new AcquisitionValidationError('request body must be valid JSON'); }
}

function originAllowed(request, expectedOrigin, production) {
  return !production || Boolean(expectedOrigin && request.headers.origin === expectedOrigin);
}

function hostAllowed(request, expectedOrigin, production) {
  if (!production) return true;
  const expected = new URL(expectedOrigin).host;
  const received = String(request.headers['x-forwarded-host'] ?? request.headers.host ?? '').split(',')[0].trim();
  return received === expected;
}

function sessionFor(request, database, config) {
  return readSession(database, parseCookies(request).zg_session, config);
}

function assertPrivateRequest(request, database, config, organizationSlug = null) {
  const session = sessionFor(request, database, config);
  if (!session) throw new AuthenticationError('authentication required');
  if (organizationSlug && session.organizationSlug !== organizationSlug) throw new AuthorizationError('organization access denied');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) validateCsrf(session, request.headers['x-csrf-token'], config);
  return session;
}

function handleError(request, response, config, error) {
  const corsHeaders = request.headers.origin === config.publicOrigin
    ? { 'Access-Control-Allow-Origin': config.publicOrigin, Vary: 'Origin' }
    : {};
  if (error instanceof AuthenticationError) return sendJson(response, config, 401, { error: 'unauthorized', message: error.message }, corsHeaders);
  if (error instanceof AuthorizationError) return sendJson(response, config, 403, { error: 'forbidden', message: error.message }, corsHeaders);
  if (error instanceof BudgetValidationError || error instanceof AcquisitionValidationError || error instanceof CampaignValidationError || error instanceof AnalyticsValidationError || error instanceof OpsValidationError || error instanceof TrialValidationError) return sendJson(response, config, 400, { error: 'validation_error', message: error.message }, corsHeaders);
  if (error instanceof AcquisitionNotFoundError || error instanceof BudgetNotFoundError || error instanceof CampaignNotFoundError || error instanceof OpsNotFoundError) return sendJson(response, config, 404, { error: 'not_found', message: error.message }, corsHeaders);
  if (error instanceof BudgetConflictError || error instanceof AcquisitionConflictError || error instanceof CampaignConflictError) return sendJson(response, config, 409, { error: 'conflict', message: error.message }, corsHeaders);
  console.error(JSON.stringify({ level: 'error', event: 'request_error', message: error.message, stack: error.stack }));
  return sendJson(response, config, 500, { error: 'internal_error', message: 'The platform could not complete the request.' }, corsHeaders);
}

export function createGrowthServer({ database, config }) {
  const publicLeadLimit = createRateLimiter({ limit: 10, windowMs: 60 * 60_000 });
  const analyticsLimit = createRateLimiter({ limit: 120, windowMs: 60 * 60_000 });
  const trialLimit = createRateLimiter({ limit: 60, windowMs: 60 * 60_000 });
  const loginLimit = createRateLimiter({ limit: 10, windowMs: 15 * 60_000 });

  const server = createServer(async (request, response) => {
    const requestId = randomUUID();
    const started = Date.now();
    response.setHeader('X-Request-Id', requestId);
    response.on('finish', () => console.log(JSON.stringify({ level: 'info', event: 'http_request', requestId, method: request.method, path: new URL(request.url, 'http://local').pathname, status: response.statusCode, durationMs: Date.now() - started })));
    try {
      const url = new URL(request.url, `http://${request.headers.host ?? 'localhost'}`);
      if (request.method === 'GET' && url.pathname === '/health') {
        database.prepare('SELECT 1').get();
        return sendJson(response, config, 200, { status: 'ok', database: 'ok', environment: config.environment });
      }

      if (request.method === 'POST' && url.pathname === '/api/v1/auth/login') {
        if (!hostAllowed(request, config.privateOrigin, config.production)) throw new AuthorizationError('private surface host is required');
        if (!originAllowed(request, config.privateOrigin, config.production)) throw new AuthorizationError('origin is not allowed');
        const limit = loginLimit(clientIp(request, config));
        if (!limit.allowed) return sendJson(response, config, 429, { error: 'rate_limited', message: 'Too many login attempts.' }, { 'Retry-After': String(limit.retryAfterSeconds) });
        const result = authenticate(database, await readJsonBody(request), config);
        response.setHeader('Set-Cookie', `zg_session=${encodeURIComponent(result.token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(config.sessionHours * 3600)}${config.secureCookies ? '; Secure' : ''}`);
        return sendJson(response, config, 200, { user: result.user, csrfToken: result.csrfToken, expiresAt: result.expiresAt });
      }
      if (request.method === 'GET' && url.pathname === '/api/v1/auth/session') {
        if (!hostAllowed(request, config.privateOrigin, config.production)) throw new AuthorizationError('private surface host is required');
        const session = assertPrivateRequest(request, database, config);
        return sendJson(response, config, 200, { user: { username: session.username, role: session.role, organizationSlug: session.organizationSlug }, expiresAt: session.expiresAt, csrfToken: refreshCsrf(database, session.id, config) });
      }
      if (request.method === 'POST' && url.pathname === '/api/v1/auth/logout') {
        if (!hostAllowed(request, config.privateOrigin, config.production)) throw new AuthorizationError('private surface host is required');
        const session = assertPrivateRequest(request, database, config);
        revokeSession(database, session.id);
        response.setHeader('Set-Cookie', `zg_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${config.secureCookies ? '; Secure' : ''}`);
        return sendJson(response, config, 200, { loggedOut: true });
      }

      if (url.pathname.startsWith('/api/v1/public/') && request.method === 'OPTIONS') {
        if (!hostAllowed(request, config.publicApiOrigin, config.production)) throw new AuthorizationError('public API host is required');
        if (!originAllowed(request, config.publicOrigin, config.production)) throw new AuthorizationError('origin is not allowed');
        return sendJson(response, config, 204, null, { 'Access-Control-Allow-Origin': request.headers.origin ?? '', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Idempotency-Key', Vary: 'Origin' });
      }
      if (request.method === 'POST' && url.pathname === '/api/v1/public/analytics') {
        if (!hostAllowed(request, config.publicApiOrigin, config.production)) throw new AuthorizationError('public API host is required');
        if (!originAllowed(request, config.publicOrigin, config.production)) throw new AuthorizationError('origin is not allowed');
        const limit = analyticsLimit(clientIp(request, config));
        if (!limit.allowed) return sendJson(response, config, 429, { error: 'rate_limited', message: 'Too many analytics events.' }, { 'Retry-After': String(limit.retryAfterSeconds) });
        const result = recordPublicAnalyticsEvent(database, await readJsonBody(request));
        return sendJson(response, config, 202, result, config.publicOrigin ? { 'Access-Control-Allow-Origin': config.publicOrigin, Vary: 'Origin' } : {});
      }
      if (request.method === 'POST' && url.pathname === '/api/v1/public/trials/verify') {
        if (!hostAllowed(request, config.publicApiOrigin, config.production)) throw new AuthorizationError('public API host is required');
        if (request.headers.origin && !originAllowed(request, config.publicOrigin, config.production)) throw new AuthorizationError('origin is not allowed');
        const limit = trialLimit(clientIp(request, config));
        if (!limit.allowed) return sendJson(response, config, 429, { error: 'rate_limited', message: 'Too many verification checks. Please try later.' }, { 'Retry-After': String(limit.retryAfterSeconds) });
        const result = verifyOrIssueInstallTrial(database, await readJsonBody(request), {
          privateKeyPem: config.trialSigningPrivateKeyPem ?? null,
        });
        return sendJson(response, config, 200, result, config.publicOrigin ? { 'Access-Control-Allow-Origin': config.publicOrigin, Vary: 'Origin' } : {});
      }
      if (request.method === 'POST' && url.pathname === '/api/v1/public/leads') {
        if (!hostAllowed(request, config.publicApiOrigin, config.production)) throw new AuthorizationError('public API host is required');
        if (!originAllowed(request, config.publicOrigin, config.production)) throw new AuthorizationError('origin is not allowed');
        const limit = publicLeadLimit(clientIp(request, config));
        if (!limit.allowed) return sendJson(response, config, 429, { error: 'rate_limited', message: 'Too many submissions. Please try later.' }, { 'Retry-After': String(limit.retryAfterSeconds) });
        const body = await readJsonBody(request);
        const challenge = await verifyTurnstile({
          token: body.turnstileToken,
          secret: config.turnstileSecret,
          remoteIp: clientIp(request, config),
          expectedHostname: config.publicOrigin ? new URL(config.publicOrigin).hostname : null,
        });
        if (!challenge.success) throw new AcquisitionValidationError('Human verification failed. Please refresh and try again.');
        delete body.turnstileToken;
        const result = captureAcquisitionLead(database, body, { idempotencyKey: request.headers['idempotency-key'] });
        return sendJson(response, config, result.duplicate ? 200 : 201, result, config.publicOrigin ? { 'Access-Control-Allow-Origin': config.publicOrigin, Vary: 'Origin' } : {});
      }

      const organizationRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)(?:\/|$)/);
      let session = null;
      if (organizationRoute) session = assertPrivateRequest(request, database, config, organizationRoute[1]);
      if (organizationRoute && !hostAllowed(request, config.privateOrigin, config.production)) throw new AuthorizationError('private surface host is required');

      const budgetRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/budget$/);
      if (budgetRoute && request.method === 'GET') return sendJson(response, config, 200, getBudgetOverview(database, budgetRoute[1], url.searchParams.get('month') ?? getReportingMonth(database, budgetRoute[1])));
      if (budgetRoute && request.method === 'PATCH') {
        requireRole(session, 'admin');
        const body = await readJsonBody(request);
        updateMonthlyBudget(database, budgetRoute[1], body, session.username);
        return sendJson(response, config, 200, getBudgetOverview(database, budgetRoute[1], url.searchParams.get('month') ?? getReportingMonth(database, budgetRoute[1])));
      }

      const campaignsRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/campaigns$/);
      if (campaignsRoute && request.method === 'GET') {
        return sendJson(response, config, 200, {
          campaigns: listCampaigns(database, campaignsRoute[1]),
          options: listCampaignOptions(database, campaignsRoute[1]),
        });
      }
      if (campaignsRoute && request.method === 'POST') return sendJson(response, config, 201, createOrganicCampaign(database, campaignsRoute[1], await readJsonBody(request)));
      const detailRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/campaigns\/([^/]+)$/);
      if (detailRoute && request.method === 'GET') return sendJson(response, config, 200, getCampaignDetail(database, detailRoute[1], decodeURIComponent(detailRoute[2])));
      const linkRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/campaigns\/([^/]+)\/links$/);
      if (linkRoute && request.method === 'POST') return sendJson(response, config, 200, buildTrackedLink(database, linkRoute[1], decodeURIComponent(linkRoute[2]), await readJsonBody(request)));
      const assetRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/campaigns\/([^/]+)\/assets\/([^/]+)$/);
      if (assetRoute && request.method === 'PATCH') return sendJson(response, config, 200, updateContentAsset(database, assetRoute[1], decodeURIComponent(assetRoute[2]), decodeURIComponent(assetRoute[3]), await readJsonBody(request), session.username));
      const assetStatusRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/campaigns\/([^/]+)\/assets\/([^/]+)\/status$/);
      if (assetStatusRoute && request.method === 'PATCH') return sendJson(response, config, 200, changeContentAssetStatus(database, assetStatusRoute[1], decodeURIComponent(assetStatusRoute[2]), decodeURIComponent(assetStatusRoute[3]), await readJsonBody(request), session.username));
      const distributionsRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/campaigns\/([^/]+)\/distributions$/);
      if (distributionsRoute && request.method === 'POST') return sendJson(response, config, 201, recordDistribution(database, distributionsRoute[1], decodeURIComponent(distributionsRoute[2]), await readJsonBody(request), session.username));
      const distributionRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/campaigns\/([^/]+)\/distributions\/([^/]+)$/);
      if (distributionRoute && request.method === 'PATCH') return sendJson(response, config, 200, updateDistributionMetrics(database, distributionRoute[1], decodeURIComponent(distributionRoute[2]), decodeURIComponent(distributionRoute[3]), await readJsonBody(request)));
      const effortRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/campaigns\/([^/]+)\/effort$/);
      if (effortRoute && request.method === 'POST') return sendJson(response, config, 201, recordCampaignEffort(database, effortRoute[1], decodeURIComponent(effortRoute[2]), await readJsonBody(request)));
      const outreachRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/campaigns\/([^/]+)\/outreach$/);
      if (outreachRoute && request.method === 'POST') { const body = await readJsonBody(request); body.actor = session.username; return sendJson(response, config, 201, createOutreachProspect(database, outreachRoute[1], decodeURIComponent(outreachRoute[2]), body)); }
      const outreachStatusRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/campaigns\/([^/]+)\/outreach\/([^/]+)$/);
      if (outreachStatusRoute && request.method === 'PATCH') return sendJson(response, config, 200, changeOutreachStatus(database, outreachStatusRoute[1], decodeURIComponent(outreachStatusRoute[2]), decodeURIComponent(outreachStatusRoute[3]), await readJsonBody(request), session.username));
      const outreachLeadRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/campaigns\/([^/]+)\/outreach\/([^/]+)\/lead$/);
      if (outreachLeadRoute && request.method === 'POST') {
        const [, slug, rawCampaignId, rawProspectId] = outreachLeadRoute;
        const campaignId = decodeURIComponent(rawCampaignId);
        const prospectId = decodeURIComponent(rawProspectId);
        const payload = buildOutreachLeadPayload(database, slug, campaignId, prospectId);
        if (payload.alreadyLinked) return sendJson(response, config, 200, payload);
        const lead = createManualLead(database, slug, payload.input, session.username);
        linkOutreachProspectLead(database, slug, campaignId, prospectId, lead.id);
        return sendJson(response, config, 201, { alreadyLinked: false, leadId: lead.id, lead });
      }

      const optionsRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/crm-options$/);
      if (optionsRoute && request.method === 'GET') return sendJson(response, config, 200, listCrmOptions(database, optionsRoute[1]));
      const revenueRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/leads\/([^/]+)\/revenue$/);
      if (revenueRoute && request.method === 'POST') return sendJson(response, config, 201, recordLeadRevenue(database, revenueRoute[1], decodeURIComponent(revenueRoute[2]), await readJsonBody(request), session.username));
      const stageRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/leads\/([^/]+)\/stage$/);
      if (stageRoute && request.method === 'PATCH') return sendJson(response, config, 200, moveAcquisitionLeadStage(database, stageRoute[1], decodeURIComponent(stageRoute[2]), await readJsonBody(request), session.username));
      const leadRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/leads\/([^/]+)$/);
      if (leadRoute && request.method === 'GET') return sendJson(response, config, 200, getAcquisitionLeadDetail(database, leadRoute[1], decodeURIComponent(leadRoute[2])));
      const leadsRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/leads$/);
      if (leadsRoute && request.method === 'GET') return sendJson(response, config, 200, { leads: listAcquisitionLeads(database, leadsRoute[1], { limit: Number(url.searchParams.get('limit') ?? 50), stage: url.searchParams.get('stage'), qualification: url.searchParams.get('qualification'), source: url.searchParams.get('source'), offer: url.searchParams.get('offer') }) });
      if (leadsRoute && request.method === 'POST') return sendJson(response, config, 201, createManualLead(database, leadsRoute[1], await readJsonBody(request), session.username));

      const opsRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/ops$/);
      if (opsRoute && request.method === 'GET') return sendJson(response, config, 200, getOpsOverview(database, opsRoute[1]));
      const opsExperimentsRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/ops\/experiments$/);
      if (opsExperimentsRoute && request.method === 'POST') return sendJson(response, config, 201, createExperiment(database, opsExperimentsRoute[1], await readJsonBody(request), session.username));
      const opsExperimentRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/ops\/experiments\/([^/]+)$/);
      if (opsExperimentRoute && request.method === 'PATCH') return sendJson(response, config, 200, updateExperiment(database, opsExperimentRoute[1], decodeURIComponent(opsExperimentRoute[2]), await readJsonBody(request), session.username));
      const opsLedgerRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/ops\/ledger$/);
      if (opsLedgerRoute && request.method === 'POST') return sendJson(response, config, 201, recordLedgerEntry(database, opsLedgerRoute[1], await readJsonBody(request), session.username));
      const opsCompliancesRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/ops\/compliance$/);
      if (opsCompliancesRoute && request.method === 'POST') return sendJson(response, config, 201, createComplianceItem(database, opsCompliancesRoute[1], await readJsonBody(request), session.username));
      const opsComplianceRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/ops\/compliance\/([^/]+)$/);
      if (opsComplianceRoute && request.method === 'PATCH') return sendJson(response, config, 200, updateComplianceItem(database, opsComplianceRoute[1], decodeURIComponent(opsComplianceRoute[2]), await readJsonBody(request), session.username));
      const opsSettingsRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/ops\/settings$/);
      if (opsSettingsRoute && request.method === 'PATCH') return sendJson(response, config, 200, updateOpsSettings(database, opsSettingsRoute[1], await readJsonBody(request), session.username));
      const opsActivitiesRoute = url.pathname.match(/^\/api\/v1\/organizations\/([a-z0-9-]+)\/ops\/activities$/);
      if (opsActivitiesRoute && request.method === 'POST') return sendJson(response, config, 201, recordActivity(database, opsActivitiesRoute[1], await readJsonBody(request), session.username));

      if (request.method === 'GET' && files.has(url.pathname)) {
        const [filename, privateFile] = files.get(url.pathname);
        const privateSurfaceFile = ['login.html', 'login.js', 'login.css', 'auth-client.js'].includes(filename);
        const sharedAsset = ['favicon.svg', 'favicon-32x32.png'].includes(filename);
        if (privateFile && !hostAllowed(request, config.privateOrigin, config.production)) throw new AuthorizationError('private surface host is required');
        if (privateSurfaceFile && !hostAllowed(request, config.privateOrigin, config.production)) throw new AuthorizationError('private surface host is required');
        if (sharedAsset && !hostAllowed(request, config.privateOrigin, config.production) && !hostAllowed(request, config.publicOrigin, config.production)) throw new AuthorizationError('platform host is required');
        if (!privateFile && !privateSurfaceFile && !sharedAsset
          && !hostAllowed(request, config.publicOrigin, config.production)) throw new AuthorizationError('public surface host is required');
        if (privateFile && !sessionFor(request, database, config)) {
          response.writeHead(303, { Location: `/login?next=${encodeURIComponent(url.pathname)}` });
          return response.end();
        }
        return sendFile(response, config, filename);
      }
      return sendJson(response, config, 404, { error: 'not_found', message: 'The requested platform resource does not exist.' });
    } catch (error) { return handleError(request, response, config, error); }
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const config = loadConfig();
  const errors = validateProductionConfig(config);
  if (errors.length) throw new Error(`Production configuration invalid: ${errors.join('; ')}`);
  const database = openDatabase(config.databasePath);
  ensureBootstrapAdmin(database, config);
  if (process.env.GROWTH_PLATFORM_DEMO_DATA === '1') seedDemoLeads(database);
  const server = createGrowthServer({ database, config });
  server.listen(config.port, config.host, () => console.log(JSON.stringify({ level: 'info', event: 'server_started', host: config.host, port: config.port, environment: config.environment, paidMediaAuthorized: false })));
  const shutdown = () => server.close(() => { database.close(); process.exit(0); });
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
