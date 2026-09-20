import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';

export class AuthenticationError extends Error {}
export class AuthorizationError extends Error {}

const NORMALIZED_USERNAME = /^[a-z0-9][a-z0-9._@-]{2,99}$/;

function sha256(value, secret = '') {
  return createHash('sha256').update(`${secret}:${value}`).digest('hex');
}

function normalizeUsername(value) {
  const username = String(value ?? '').trim().toLowerCase();
  if (!NORMALIZED_USERNAME.test(username)) throw new AuthenticationError('invalid credentials');
  return username;
}

function passwordDigest(password, salt) {
  return scryptSync(password, Buffer.from(salt, 'hex'), 64).toString('hex');
}

export function provisionUser(database, input, now = new Date()) {
  const username = normalizeUsername(input.username);
  const password = String(input.password ?? '');
  if (password.length < 12) throw new AuthenticationError('password must contain at least 12 characters');
  if (!['admin', 'member'].includes(input.role)) throw new AuthenticationError('role is invalid');
  const organization = database.prepare('SELECT id FROM organizations WHERE slug = ?').get(input.organizationSlug);
  if (!organization) throw new AuthenticationError('organization not found');
  const salt = randomBytes(16).toString('hex');
  const timestamp = now.toISOString();
  database.prepare(`
    INSERT INTO auth_users (id, organization_id, username, password_salt, password_hash, role, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (organization_id, username) DO UPDATE SET
      password_salt = excluded.password_salt, password_hash = excluded.password_hash,
      role = excluded.role, status = 'active', failed_attempts = 0, locked_until = NULL,
      updated_at = excluded.updated_at
  `).run(randomUUID(), organization.id, username, salt, passwordDigest(password, salt), input.role, timestamp, timestamp);
}

export function ensureBootstrapAdmin(database, config) {
  const existing = database.prepare('SELECT COUNT(*) AS count FROM auth_users').get();
  if (Number(existing.count) > 0) return false;
  if (!config.bootstrapUsername || !config.bootstrapPassword) {
    if (config.production) throw new Error('Set GROWTH_ADMIN_USERNAME and GROWTH_ADMIN_PASSWORD for the first production start');
    return false;
  }
  provisionUser(database, {
    organizationSlug: 'zenith-techsphere', username: config.bootstrapUsername,
    password: config.bootstrapPassword, role: 'admin',
  });
  return true;
}

export function authenticate(database, input, config, now = new Date()) {
  const username = normalizeUsername(input?.username);
  const user = database.prepare(`
    SELECT u.*, o.slug AS organization_slug FROM auth_users u
    JOIN organizations o ON o.id = u.organization_id
    WHERE u.username = ? AND u.status = 'active'
  `).get(username);
  const timestamp = now.toISOString();
  if (!user || (user.locked_until && user.locked_until > timestamp)) throw new AuthenticationError('invalid credentials');
  const supplied = Buffer.from(passwordDigest(String(input?.password ?? ''), user.password_salt), 'hex');
  const stored = Buffer.from(user.password_hash, 'hex');
  if (supplied.length !== stored.length || !timingSafeEqual(supplied, stored)) {
    const attempts = user.failed_attempts + 1;
    const lockedUntil = attempts >= 5 ? new Date(now.getTime() + 15 * 60_000).toISOString() : null;
    database.prepare('UPDATE auth_users SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?')
      .run(attempts, lockedUntil, timestamp, user.id);
    throw new AuthenticationError('invalid credentials');
  }
  database.prepare('UPDATE auth_users SET failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?')
    .run(timestamp, user.id);
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + config.sessionHours * 3_600_000).toISOString();
  const sessionId = randomUUID();
  const csrfToken = sha256(sessionId, config.sessionSecret);
  database.prepare(`
    INSERT INTO auth_sessions (id, user_id, token_hash, csrf_hash, created_at, last_seen_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(sessionId, user.id, sha256(token, config.sessionSecret), sha256(csrfToken, config.sessionSecret), timestamp, timestamp, expiresAt);
  return { token, csrfToken, expiresAt, user: { id: user.id, username, role: user.role, organizationSlug: user.organization_slug } };
}

export function readSession(database, token, config, now = new Date()) {
  if (!token) return null;
  const row = database.prepare(`
    SELECT s.*, u.username, u.role, u.organization_id, o.slug AS organization_slug
    FROM auth_sessions s JOIN auth_users u ON u.id = s.user_id
    JOIN organizations o ON o.id = u.organization_id
    WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND u.status = 'active'
  `).get(sha256(token, config.sessionSecret), now.toISOString());
  if (!row) return null;
  database.prepare('UPDATE auth_sessions SET last_seen_at = ? WHERE id = ?').run(now.toISOString(), row.id);
  return { id: row.id, csrfHash: row.csrf_hash, username: row.username, role: row.role, organizationId: row.organization_id, organizationSlug: row.organization_slug, expiresAt: row.expires_at };
}

export function validateCsrf(session, token, config) {
  if (!session || !token) throw new AuthorizationError('CSRF validation failed');
  const supplied = Buffer.from(sha256(token, config.sessionSecret));
  const stored = Buffer.from(session.csrfHash);
  if (supplied.length !== stored.length || !timingSafeEqual(supplied, stored)) throw new AuthorizationError('CSRF validation failed');
}

export function revokeSession(database, sessionId, now = new Date()) {
  database.prepare('UPDATE auth_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(now.toISOString(), sessionId);
}

export function refreshCsrf(database, sessionId, config) {
  const csrfToken = sha256(sessionId, config.sessionSecret);
  database.prepare('UPDATE auth_sessions SET csrf_hash = ? WHERE id = ? AND revoked_at IS NULL')
    .run(sha256(csrfToken, config.sessionSecret), sessionId);
  return csrfToken;
}

export function requireRole(session, role) {
  if (!session || (role === 'admin' && session.role !== 'admin')) throw new AuthorizationError('insufficient permissions');
}
