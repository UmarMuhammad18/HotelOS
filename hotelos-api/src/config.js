'use strict';
const fs = require('node:fs');
const path = require('node:path');

const { version } = require('../package.json');
const API_ROOT = path.join(__dirname, '..');

class ConfigError extends Error {}

const bool = (value, fallback) => {
  if (value === undefined || value === '') return fallback;
  return /^(1|true|yes|on)$/i.test(value.trim());
};
const int = (value, fallback, name) => {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new ConfigError(`${name} must be a whole number.`);
  return n;
};
const httpUrl = (value, name) => {
  if (!value) return null;
  let url;
  try { url = new URL(value); } catch { throw new ConfigError(`${name} is not a valid URL.`); }
  if (!/^https?:$/.test(url.protocol)) throw new ConfigError(`${name} must start with http:// or https://.`);
  return value.replace(/\/+$/, '');
};
const trustProxy = (value) => {
  if (!value || /^(false|0|no|off)$/i.test(value)) return false;
  if (/^\d+$/.test(value)) return Number(value);
  // "true" would trust any X-Forwarded-For header, which lets callers dodge rate limits.
  if (/^(true|yes|on)$/i.test(value)) return 1;
  return value.split(',').map((s) => s.trim());
};

/** Builds the settings object from environment variables. Throws ConfigError with a sentence to act on. */
function loadConfig(env = process.env) {
  const isTest = env.NODE_ENV === 'test';
  const isProduction = env.NODE_ENV === 'production';
  let jwtSecret = env.JWT_SECRET ?? '';
  if (jwtSecret.length < 32) {
    if (!isTest) {
      throw new ConfigError('JWT_SECRET must be set to at least 32 characters. Create one with: openssl rand -base64 48');
    }
    jwtSecret = 'test-only-secret-test-only-secret-test-only';
  }
  const publicWebUrl = httpUrl(env.PUBLIC_WEB_URL, 'PUBLIC_WEB_URL');
  const stripeSecretKey = env.STRIPE_SECRET_KEY || null;
  const stripeWebhookSecret = env.STRIPE_WEBHOOK_SECRET || null;
  if (stripeSecretKey && !(stripeWebhookSecret && publicWebUrl)) {
    throw new ConfigError('Card payments need STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and PUBLIC_WEB_URL together. Set all three, or remove STRIPE_SECRET_KEY.');
  }
  const databaseFile = env.DATABASE_FILE || path.join(API_ROOT, 'data', 'hotelos.db');
  const webDist = path.resolve(API_ROOT, env.WEB_DIST || '../hotelos-web/dist');
  return {
    version, isTest, isProduction, jwtSecret, publicWebUrl, stripeSecretKey, stripeWebhookSecret,
    port: int(env.PORT, 8080, 'PORT'),
    host: env.HOST || '0.0.0.0',
    databaseFile: databaseFile === ':memory:' ? databaseFile : path.resolve(API_ROOT, databaseFile),
    webDist,
    corsOrigins: (env.CORS_ORIGINS || '').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean),
    trustProxy: trustProxy(env.TRUST_PROXY),
    sessionHours: int(env.SESSION_HOURS, 24, 'SESSION_HOURS') || 24,
    demoMode: bool(env.DEMO_MODE, false),
    simulation: bool(env.SIMULATION, !isTest),
    pushEnabled: bool(env.PUSH_ENABLED, !isTest),
    advisorUrl: httpUrl(env.PYTHON_ADVISOR_URL, 'PYTHON_ADVISOR_URL'),
    advisorToken: env.PYTHON_ADVISOR_TOKEN || '',
    advisorTimeoutMs: int(env.PYTHON_ADVISOR_TIMEOUT_MS, 2500, 'PYTHON_ADVISOR_TIMEOUT_MS'),
    leadsWebhookUrl: httpUrl(env.LEADS_WEBHOOK_URL, 'LEADS_WEBHOOK_URL'),
    rateLimits: true,
    demoHistoryDays: 182,
  };
}

/** Reads hotelos-api/.env when it exists. Variables already set in the environment win. */
function loadEnvFile() {
  const file = path.join(API_ROOT, '.env');
  if (fs.existsSync(file)) process.loadEnvFile(file);
}

module.exports = { loadConfig, loadEnvFile, ConfigError };
