import crypto from 'node:crypto';

export class TrialValidationError extends Error {}

const ALLOWED_APPS = new Set(['axiom-research']);
const ALLOWED_DISTRIBUTIONS = new Set(['direct', 'windows-store', 'app-store']);
const DIGEST_PATTERN = /^[a-f0-9]{64}$/;
const TRIAL_DURATION_MS = 30 * 24 * 60 * 60 * 1_000;

let fallbackDevelopmentPair = null;

function resolveSigningKey(privateKeyPem) {
  if (privateKeyPem) {
    return crypto.createPrivateKey({ key: privateKeyPem, format: 'pem' });
  }
  if (!fallbackDevelopmentPair) {
    fallbackDevelopmentPair = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  }
  return fallbackDevelopmentPair.privateKey;
}

export function getTrialSigningPublicKeySpki(privateKeyPem) {
  const privateKey = resolveSigningKey(privateKeyPem);
  const publicKey = crypto.createPublicKey(privateKey);
  return publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
}

function canonicalPayload(fields) {
  return JSON.stringify({
    appId: fields.appId,
    distribution: fields.distribution,
    expiresAt: fields.expiresAt,
    installDigest: fields.installDigest,
    issuedAt: fields.issuedAt,
    serverNow: fields.serverNow,
  });
}

function requireCleanString(value, field, maxLength) {
  if (typeof value !== 'string') throw new TrialValidationError(`${field} must be a string`);
  const cleaned = value.trim();
  if (!cleaned || cleaned.length > maxLength) {
    throw new TrialValidationError(`${field} is invalid`);
  }
  return cleaned;
}

export function verifyOrIssueInstallTrial(
  database,
  rawInput,
  { privateKeyPem = null, now = new Date() } = {},
) {
  const appId = requireCleanString(rawInput?.appId, 'appId', 64);
  if (!ALLOWED_APPS.has(appId)) throw new TrialValidationError('appId is not supported');

  const installDigest = requireCleanString(rawInput?.installDigest, 'installDigest', 64).toLowerCase();
  if (!DIGEST_PATTERN.test(installDigest)) {
    throw new TrialValidationError('installDigest must be a 64-character lowercase SHA-256 hex digest');
  }

  const distribution = rawInput?.distribution === undefined
    ? 'direct'
    : requireCleanString(rawInput.distribution, 'distribution', 32);
  if (!ALLOWED_DISTRIBUTIONS.has(distribution)) {
    throw new TrialValidationError('distribution is invalid');
  }

  const appVersion = rawInput?.appVersion === undefined || rawInput?.appVersion === null
    ? null
    : requireCleanString(String(rawInput.appVersion), 'appVersion', 40);

  const serverNow = now.toISOString();
  const initialExpiry = new Date(now.getTime() + TRIAL_DURATION_MS).toISOString();

  database.exec('BEGIN IMMEDIATE;');
  let row;
  try {
    database.prepare(`
      INSERT INTO app_install_trials (
        app_id, install_digest, distribution, issued_at, expires_at,
        last_seen_at, last_version, check_count
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1)
      ON CONFLICT (app_id, install_digest) DO UPDATE SET
        last_seen_at = excluded.last_seen_at,
        last_version = COALESCE(excluded.last_version, app_install_trials.last_version),
        check_count = app_install_trials.check_count + 1
    `).run(appId, installDigest, distribution, serverNow, initialExpiry, serverNow, appVersion);

    row = database.prepare(`
      SELECT app_id, install_digest, distribution, issued_at, expires_at
      FROM app_install_trials
      WHERE app_id = ? AND install_digest = ?
    `).get(appId, installDigest);
    database.exec('COMMIT;');
  } catch (error) {
    database.exec('ROLLBACK;');
    throw error;
  }

  const payload = canonicalPayload({
    appId: row.app_id,
    distribution: row.distribution,
    expiresAt: row.expires_at,
    installDigest: row.install_digest,
    issuedAt: row.issued_at,
    serverNow,
  });

  const privateKey = resolveSigningKey(privateKeyPem);
  const signature = crypto
    .sign('sha256', Buffer.from(payload, 'utf8'), { key: privateKey, dsaEncoding: 'ieee-p1363' })
    .toString('base64');

  return {
    appId: row.app_id,
    distribution: row.distribution,
    issuedAt: row.issued_at,
    expiresAt: row.expires_at,
    serverNow,
    payload,
    signature,
  };
}
