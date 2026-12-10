export interface SqlPoolSettings {
  host: string | undefined;
  port: number;
  user: string | undefined;
  password: string | undefined;
  database: string | undefined;
  max: number;
  idleTimeoutMillis: number;
  connectionTimeoutMillis: number;
  ssl?: { rejectUnauthorized: boolean };
}

export interface EnvironmentValidationReport {
  ok: boolean;
  mode: 'production' | 'development' | 'test';
  databaseConfigured: boolean;
  geminiConfigured: boolean;
  mapsConfigured: boolean;
  redisConfigured: boolean;
  adminEmailConfigured: boolean;
  errors: string[];
  warnings: string[];
}

function parseBoundedInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (!raw || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.round(parsed)));
}

/**
 * Parses Cloud SQL / PostgreSQL pool settings from environment variables with
 * safe defaults for single-instance development and multi-worker production.
 */
export function parseSqlPoolConfig(
  env: Record<string, string | undefined> = process.env,
): SqlPoolSettings {
  const isProd = env['NODE_ENV'] === 'production';
  const sslEnabled = env['SQL_SSL']?.toLowerCase() === 'true';
  const rejectUnauthorized = env['SQL_SSL_REJECT_UNAUTHORIZED']?.toLowerCase() !== 'false';

  const config: SqlPoolSettings = {
    host: env['SQL_HOST']?.trim() || undefined,
    port: parseBoundedInt(env['SQL_PORT'], 5432, 1, 65535),
    user: env['SQL_USER']?.trim() || undefined,
    password: env['SQL_PASSWORD'] || undefined,
    database: env['SQL_DB_NAME']?.trim() || undefined,
    max: parseBoundedInt(env['SQL_POOL_MAX'], isProd ? 15 : 10, 2, 50),
    idleTimeoutMillis: parseBoundedInt(env['SQL_IDLE_TIMEOUT_MS'], 30_000, 5_000, 300_000),
    connectionTimeoutMillis: parseBoundedInt(
      env['SQL_CONNECT_TIMEOUT_MS'],
      15_000,
      2_000,
      60_000,
    ),
  };

  if (sslEnabled) {
    config.ssl = { rejectUnauthorized };
  }

  return config;
}

/**
 * Validates required and optional server environment variables without ever
 * echoing secret values into logs or HTTP responses.
 */
export function validateServerEnvironment(
  env: Record<string, string | undefined> = process.env,
): EnvironmentValidationReport {
  const rawMode = env['NODE_ENV']?.trim();
  const mode: 'production' | 'development' | 'test' =
    rawMode === 'production' ? 'production' : rawMode === 'test' ? 'test' : 'development';

  const errors: string[] = [];
  const warnings: string[] = [];

  const requiredDbKeys = ['SQL_HOST', 'SQL_USER', 'SQL_PASSWORD', 'SQL_DB_NAME'] as const;
  const missingDbKeys = requiredDbKeys.filter((k) => !env[k]?.trim());
  const databaseConfigured = missingDbKeys.length === 0;

  if (!databaseConfigured) {
    const msg = `Missing PostgreSQL / Cloud SQL env vars: ${missingDbKeys.join(', ')}`;
    if (mode === 'production') {
      errors.push(msg);
    } else {
      warnings.push(msg);
    }
  }

  const geminiConfigured = Boolean(env['GEMINI_API_KEY']?.trim());
  if (!geminiConfigured) {
    warnings.push(
      'GEMINI_API_KEY is not set; ORION AI chat, SPECTRA analysis, and NEXUS embedding features will use deterministic fallback.',
    );
  }

  const mapsKey = env['VITE_GOOGLE_MAPS_API_KEY']?.trim();
  const mapsConfigured = Boolean(mapsKey && mapsKey !== 'MY_GOOGLE_MAPS_API_KEY');
  if (!mapsConfigured) {
    warnings.push(
      'VITE_GOOGLE_MAPS_API_KEY is unset or placeholder; Hyderabad 3D Map will run in local directory fallback mode until configured.',
    );
  }

  const redisUrl = env['REDIS_URL']?.trim();
  const redisConfigured = Boolean(redisUrl);
  if (redisUrl && !/^rediss?:\/\//i.test(redisUrl)) {
    errors.push('REDIS_URL must begin with redis:// or rediss://');
  }
  if (!redisConfigured && mode === 'production') {
    warnings.push(
      'REDIS_URL is not set in production; cache and sliding-window rate limits operate in single-instance memory mode. Configure Redis or Google Cloud Memorystore for multi-instance deployments.',
    );
  }

  const adminEmailConfigured = Boolean(env['ADMIN_EMAIL']?.trim());
  if (!adminEmailConfigured) {
    warnings.push('ADMIN_EMAIL is not set; initial administrator promotion relies on existing DB roles.');
  }

  if (mode === 'production' && !env['APP_URL']?.trim()) {
    warnings.push('APP_URL is not set in production; configure your canonical HTTPS origin.');
  }

  return {
    ok: errors.length === 0,
    mode,
    databaseConfigured,
    geminiConfigured,
    mapsConfigured,
    redisConfigured,
    adminEmailConfigured,
    errors,
    warnings,
  };
}

/**
 * Emits a concise, secret-safe environment summary during server startup.
 */
export function logStartupEnvironmentSummary(
  env: Record<string, string | undefined> = process.env,
): EnvironmentValidationReport {
  const report = validateServerEnvironment(env);
  const storeMode = report.redisConfigured ? 'redis (distributed + local fail-safe)' : 'memory (single-instance)';

  console.log(
    `[CASE ZERO Config] mode=${report.mode} db=${report.databaseConfigured ? 'configured' : 'missing'} gemini=${report.geminiConfigured ? 'configured' : 'fallback'} store=${storeMode}`,
  );

  for (const warning of report.warnings) {
    console.warn(`[CASE ZERO Config Warning] ${warning}`);
  }
  for (const error of report.errors) {
    console.error(`[CASE ZERO Config Error] ${error}`);
  }

  return report;
}
