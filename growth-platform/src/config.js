import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const PROJECT_DIRECTORY = join(SOURCE_DIRECTORY, '..');

function booleanValue(value, fallback = false) {
  if (value === undefined) return fallback;
  return value === '1' || value === 'true';
}

function origin(value, name, required) {
  if (!value && !required) return null;
  if (!value) throw new Error(`${name} is required in production`);
  const parsed = new URL(value);
  if (parsed.protocol !== 'https:' || parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new Error(`${name} must be an HTTPS origin without a path`);
  }
  return parsed.origin;
}

export function loadConfig(env = process.env) {
  const environment = env.GROWTH_PLATFORM_ENV ?? 'development';
  if (!['development', 'test', 'production'].includes(environment)) {
    throw new Error('GROWTH_PLATFORM_ENV must be development, test, or production');
  }
  const production = environment === 'production';
  const sessionSecret = env.GROWTH_SESSION_SECRET ?? (production ? '' : 'development-only-session-secret-change-me');
  if (sessionSecret.length < 32) throw new Error('GROWTH_SESSION_SECRET must contain at least 32 characters');
  const publicOrigin = origin(env.GROWTH_PUBLIC_ORIGIN, 'GROWTH_PUBLIC_ORIGIN', production);
  const publicApiOrigin = origin(env.GROWTH_PUBLIC_API_ORIGIN, 'GROWTH_PUBLIC_API_ORIGIN', production);
  const privateOrigin = origin(env.GROWTH_PRIVATE_ORIGIN, 'GROWTH_PRIVATE_ORIGIN', production);
  return {
    environment,
    production,
    host: env.GROWTH_PLATFORM_HOST ?? (production ? '0.0.0.0' : '127.0.0.1'),
    port: Number(env.GROWTH_PLATFORM_PORT ?? 4100),
    databasePath: env.GROWTH_PLATFORM_DB_PATH ?? join(PROJECT_DIRECTORY, 'data', 'growth-platform.sqlite'),
    publicOrigin,
    publicApiOrigin,
    privateOrigin,
    turnstileSecret: env.GROWTH_TURNSTILE_SECRET ?? null,
    trialSigningPrivateKeyPem: env.GROWTH_TRIAL_SIGNING_PRIVATE_KEY
      ? env.GROWTH_TRIAL_SIGNING_PRIVATE_KEY.replace(/\\n/g, '\n')
      : null,
    sessionSecret,
    sessionHours: Number(env.GROWTH_SESSION_HOURS ?? 8),
    secureCookies: booleanValue(env.GROWTH_COOKIE_SECURE, production),
    trustProxy: booleanValue(env.GROWTH_TRUST_PROXY, production),
    bootstrapUsername: env.GROWTH_ADMIN_USERNAME ?? null,
    bootstrapPassword: env.GROWTH_ADMIN_PASSWORD ?? null,
  };
}

export function validateProductionConfig(config) {
  const errors = [];
  if (!config.production) return errors;
  if (!config.publicOrigin) errors.push('GROWTH_PUBLIC_ORIGIN is required');
  if (!config.publicApiOrigin) errors.push('GROWTH_PUBLIC_API_ORIGIN is required');
  if (!config.privateOrigin) errors.push('GROWTH_PRIVATE_ORIGIN is required');
  if (new Set([config.publicOrigin, config.publicApiOrigin, config.privateOrigin].filter(Boolean)).size !== 3) errors.push('public, public API, and private origins must be different');
  if (!config.turnstileSecret) errors.push('GROWTH_TURNSTILE_SECRET is required');
  if (!config.secureCookies) errors.push('GROWTH_COOKIE_SECURE must be true');
  if (!Number.isFinite(config.port) || config.port < 1 || config.port > 65535) errors.push('GROWTH_PLATFORM_PORT is invalid');
  if (!Number.isFinite(config.sessionHours) || config.sessionHours <= 0 || config.sessionHours > 24) errors.push('GROWTH_SESSION_HOURS must be between 1 and 24');
  return errors;
}
