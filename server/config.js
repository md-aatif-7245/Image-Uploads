import dotenv from 'dotenv';

dotenv.config();

const asNumber = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const asBoolean = (value, fallback = false) => {
  if (value === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
};

export const config = {
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/image_uploads',
  mongoTimeoutMs: asNumber(process.env.MONGO_TIMEOUT_MS, 10000),
  useMemoryDb: asBoolean(process.env.USE_MEMORY_DB),
  memoryDbVersion: process.env.MONGOMS_VERSION || '7.0.14',
  dnsServers: (process.env.DNS_SERVERS || '')
    .split(',')
    .map((server) => server.trim())
    .filter(Boolean),
  password: process.env.DOWNLOAD_PASSWORD || '',
  corsOrigin: process.env.CORS_ORIGIN || '*',
  host: process.env.HOST || '0.0.0.0',
  port: asNumber(process.env.PORT, 4000),
  maxFileBytes: asNumber(process.env.MAX_FILE_MB, 500) * 1024 * 1024,
  maxFiles: asNumber(process.env.MAX_FILES, 50),
  sessionTtlMs: asNumber(process.env.SESSION_TTL_MINUTES, 120) * 60 * 1000,
};
