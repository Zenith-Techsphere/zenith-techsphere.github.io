import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { PassThrough } from 'node:stream';
import { EventEmitter } from 'node:events';
import { describe, test } from 'node:test';

import { openDatabase } from '../src/database.js';
import { createGrowthServer } from '../src/production-server.js';
import { getTrialSigningPublicKeySpki, verifyOrIssueInstallTrial } from '../src/trial-service.js';

function dispatch(server, { method = 'POST', url = '/api/v1/public/trials/verify', headers = {}, body = null } = {}) {
  const request = new PassThrough();
  request.method = method;
  request.url = url;
  request.socket = { remoteAddress: '127.0.0.1' };
  request.headers = { host: 'api.local', ...headers };
  if (body !== null) {
    request.headers['content-type'] = 'application/json';
    request.end(JSON.stringify(body));
  } else {
    request.end();
  }
  return new Promise((resolve, reject) => {
    const response = new EventEmitter();
    const chunks = [];
    const responseHeaders = {};
    response.statusCode = 200;
    response.setHeader = (k, v) => { responseHeaders[k.toLowerCase()] = v; };
    response.writeHead = (s, h = {}) => { response.statusCode = s; Object.assign(responseHeaders, h); };
    response.write = (c) => chunks.push(Buffer.from(c));
    response.end = (c) => {
      if (c) chunks.push(Buffer.from(c));
      resolve({ statusCode: response.statusCode, headers: responseHeaders, payload: Buffer.concat(chunks).toString('utf8') });
    };
    server.emit('request', request, response);
    request.on('error', reject);
  });
}

describe('Axiom installation trial verification service', () => {
  test('issues signed P-256 trial lease, preserves original expiry across repeat checks, and rejects bad digests', async () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', {
      namedCurve: 'prime256v1',
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'der' },
    });
    const database = openDatabase(':memory:');
    const digest = 'a'.repeat(64);
    const t0 = new Date('2026-12-31T10:00:00.000Z');
    const tLater = new Date('2027-01-15T10:00:00.000Z');

    const first = verifyOrIssueInstallTrial(
      database,
      { appId: 'axiom-research', installDigest: digest, distribution: 'windows-store', appVersion: '0.4.1' },
      { privateKeyPem: privateKey, now: t0 },
    );
    assert.equal(first.issuedAt, t0.toISOString());
    assert.equal(first.serverNow, t0.toISOString());
    assert.equal(
      getTrialSigningPublicKeySpki(privateKey),
      Buffer.from(publicKey).toString('base64'),
    );

    const publicKeyObj = crypto.createPublicKey({ key: publicKey, format: 'der', type: 'spki' });
    const sigOk = crypto.verify(
      'sha256',
      Buffer.from(first.payload, 'utf8'),
      { key: publicKeyObj, dsaEncoding: 'ieee-p1363' },
      Buffer.from(first.signature, 'base64'),
    );
    assert.equal(sigOk, true);

    const second = verifyOrIssueInstallTrial(
      database,
      { appId: 'axiom-research', installDigest: digest, distribution: 'direct', appVersion: '0.4.2' },
      { privateKeyPem: privateKey, now: tLater },
    );
    assert.equal(second.issuedAt, first.issuedAt);
    assert.equal(second.expiresAt, first.expiresAt);
    assert.equal(second.serverNow, tLater.toISOString());

    const server = createGrowthServer({
      database,
      config: {
        environment: 'test',
        production: false,
        publicOrigin: null,
        publicApiOrigin: null,
        privateOrigin: null,
        trialSigningPrivateKeyPem: privateKey,
        sessionSecret: 'test-session-secret-with-more-than-32-characters',
        sessionHours: 8,
        secureCookies: false,
        trustProxy: false,
      },
    });
    const httpOk = await dispatch(server, {
      body: { appId: 'axiom-research', installDigest: digest, distribution: 'windows-store' },
    });
    assert.equal(httpOk.statusCode, 200);
    assert.equal(JSON.parse(httpOk.payload).expiresAt, first.expiresAt);

    const httpBad = await dispatch(server, {
      body: { appId: 'axiom-research', installDigest: 'not-a-sha256', distribution: 'windows-store' },
    });
    assert.equal(httpBad.statusCode, 400);
    database.close();
  });
});
