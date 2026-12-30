import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, test } from 'node:test';

import { provisionUser } from '../src/auth-service.js';
import { openDatabase } from '../src/database.js';
import {
  OpsValidationError,
  getOpsOverview,
  recordLedgerEntry,
  updateComplianceItem,
  updateExperiment,
} from '../src/ops-service.js';
import { createGrowthServer } from '../src/production-server.js';

const config = {
  environment: 'test',
  production: false,
  publicOrigin: null,
  privateOrigin: null,
  sessionSecret: 'test-session-secret-with-more-than-32-characters',
  sessionHours: 8,
  secureCookies: false,
  trustProxy: false,
};

async function dispatch(server, { method = 'GET', url = '/', headers = {}, body = null } = {}) {
  const request = new PassThrough();
  request.method = method;
  request.url = url;
  request.socket = { remoteAddress: '127.0.0.1' };
  request.headers = { host: 'local.test', ...headers };
  if (body !== null) {
    request.headers['content-type'] = 'application/json';
    request.end(JSON.stringify(body));
  } else {
    request.end();
  }
  return new Promise((resolve, reject) => {
    const response = new EventEmitter();
    response.headers = {};
    response.statusCode = 200;
    response.setHeader = (name, value) => { response.headers[name.toLowerCase()] = value; };
    response.writeHead = (status, responseHeaders = {}) => {
      response.statusCode = status;
      for (const [name, value] of Object.entries(responseHeaders)) response.setHeader(name, value);
    };
    response.end = (payload = '') => {
      response.payload = String(payload);
      response.emit('finish');
      resolve(response);
    };
    Promise.resolve(server.listeners('request')[0](request, response)).catch(reject);
  });
}

describe('Zenith Ops module', () => {
  test('seeds active bets, compliance blockers, and enforces WIP limit of 2 active slots', () => {
    const db = openDatabase(':memory:');
    const overview = getOpsOverview(db, 'zenith-techsphere');
    assert.equal(overview.summary.activeCount, 2);
    assert.equal(overview.summary.blockedComplianceCount, 4);
    assert.equal(overview.summary.netProfitMinor, 0);

    assert.throws(
      () => updateExperiment(db, 'zenith-techsphere', 'ops_exp_prune', { slotState: 'active_1' }, 'owner'),
      OpsValidationError,
    );

    const moved = updateExperiment(db, 'zenith-techsphere', 'ops_exp_prune', { slotState: 'backlog', notes: 'Wait until Q1' }, 'owner');
    const prune = moved.experiments.find((item) => item.id === 'ops_exp_prune');
    assert.equal(prune.slotState, 'backlog');
    assert.equal(prune.notes, 'Wait until Q1');
    db.close();
  });

  test('records cash receipts and expenses with exact paise GST splits', () => {
    const db = openDatabase(':memory:');
    recordLedgerEntry(db, 'zenith-techsphere', {
      entryDate: '2026-12-31',
      entity: 'ZENITH',
      experimentCode: 'exp-007',
      entryType: 'receipt',
      gstMode: 'domestic_inclusive_18',
      amountMinor: 199_900,
      feeMinor: 4_000,
      description: 'Anuj Medicals compliance portal setup',
    }, 'owner');

    const overview = recordLedgerEntry(db, 'zenith-techsphere', {
      entryDate: '2026-12-31',
      entity: 'ZENITH',
      experimentCode: 'exp-007',
      entryType: 'expense',
      gstMode: 'none',
      amountMinor: 10_000,
      feeMinor: 0,
      description: 'Printed A4 QR standees',
    }, 'owner');

    assert.equal(overview.summary.grossReceiptsMinor, 199_900);
    assert.equal(overview.summary.exGstReceiptsMinor, 169_407);
    assert.equal(overview.summary.outputGstMinor, 30_493);
    assert.equal(overview.summary.feeMinor, 4_000);
    assert.equal(overview.summary.expenseMinor, 10_000);
    assert.equal(overview.summary.netProfitMinor, 155_407);
    db.close();
  });

  test('protects /ops/ and ops APIs behind session, private host, and CSRF checks', async () => {
    const db = openDatabase(':memory:');
    provisionUser(db, {
      organizationSlug: 'zenith-techsphere',
      username: 'owner',
      password: 'A-strong-test-password!',
      role: 'admin',
    });
    const server = createGrowthServer({ database: db, config });

    const unauthApi = await dispatch(server, { url: '/api/v1/organizations/zenith-techsphere/ops' });
    assert.equal(unauthApi.statusCode, 401);

    const unauthPage = await dispatch(server, { url: '/ops/' });
    assert.equal(unauthPage.statusCode, 303);
    assert.equal(unauthPage.headers.location, '/login?next=%2Fops%2F');

    const login = await dispatch(server, {
      method: 'POST',
      url: '/api/v1/auth/login',
      body: { username: 'owner', password: 'A-strong-test-password!' },
    });
    const cookie = login.headers['set-cookie'].split(';')[0];
    const csrf = JSON.parse(login.payload).csrfToken;

    const opsPage = await dispatch(server, { url: '/ops/', headers: { cookie } });
    assert.equal(opsPage.statusCode, 200);

    const rejected = await dispatch(server, {
      method: 'PATCH',
      url: '/api/v1/organizations/zenith-techsphere/ops/compliance/ops_comp_apple_bank',
      headers: { cookie },
      body: { status: 'done' },
    });
    assert.equal(rejected.statusCode, 403);

    const accepted = await dispatch(server, {
      method: 'PATCH',
      url: '/api/v1/organizations/zenith-techsphere/ops/compliance/ops_comp_apple_bank',
      headers: { cookie, 'x-csrf-token': csrf },
      body: { status: 'done', owner: 'Ayushya' },
    });
    assert.equal(accepted.statusCode, 200);
    const updated = JSON.parse(accepted.payload);
    assert.equal(updated.summary.blockedComplianceCount, 3);
    const bankItem = updated.complianceItems.find((item) => item.id === 'ops_comp_apple_bank');
    assert.equal(bankItem.owner, 'Ayushya');
    db.close();
  });
});
