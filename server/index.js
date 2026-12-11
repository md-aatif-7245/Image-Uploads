import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { connectDB, stopDB } from './db.js';
import authRouter from './routes/auth.js';
import imagesRouter from './routes/images.js';

const app = express();
app.disable('x-powered-by');

const allowedOrigins = config.corsOrigin
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);
const allowAnyOrigin = allowedOrigins.length === 0 || allowedOrigins.includes('*');

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (allowAnyOrigin) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  } else if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET,HEAD,POST,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-access-token');
    res.setHeader('Access-Control-Max-Age', '86400');
    return res.sendStatus(204);
  }

  return next();
});

app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (req, res) => {
  res.json({ ok: true, uptime: process.uptime() });
});
app.use('/api/auth', authRouter);
app.use('/api/images', imagesRouter);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');

if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get(/^(?!\/api).*/, (req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.use((req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

app.use((err, req, res, next) => {
  if (Array.isArray(req.files)) {
    for (const file of req.files) {
      if (file && file.path) {
        fs.promises.unlink(file.path).catch(() => {});
      }
    }
  }

  if (err && err.name === 'MulterError') {
    const messages = {
      LIMIT_FILE_SIZE: `Each image must be smaller than ${Math.round(
        config.maxFileBytes / 1024 / 1024
      )} MB.`,
      LIMIT_FILE_COUNT: `You can upload at most ${config.maxFiles} images at once.`,
      LIMIT_UNEXPECTED_FILE: 'Too many files sent, or the file field name is wrong.',
    };
    return res.status(400).json({ error: messages[err.code] || err.message });
  }

  if (err && err.status) {
    return res.status(err.status).json({ error: err.message });
  }

  console.error('[server error]', err);
  return res.status(500).json({ error: 'Internal server error.' });
});

async function start() {
  if (!config.password) {
    console.warn(
      '[warn] DOWNLOAD_PASSWORD is not set. The gallery cannot be unlocked until it is configured.'
    );
  }

  await connectDB();
  app.listen(config.port, config.host, () => {
    console.log(`[server] listening on http://localhost:${config.port}`);
    if (config.host === '0.0.0.0' || config.host === '::') {
      const addresses = Object.values(os.networkInterfaces())
        .flat()
        .filter((net) => net && net.family === 'IPv4' && !net.internal)
        .map((net) => net.address);
      for (const address of addresses) {
        console.log(`[server] reachable on your network at http://${address}:${config.port}`);
      }
    }
  });
}

start().catch((error) => {
  console.error('Failed to start server:', error.message || error);
  process.exit(1);
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] ${signal} received, shutting down...`);
  try {
    await stopDB();
  } catch (error) {
    console.error('[server] error during shutdown:', error);
  } finally {
    process.exit(0);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
