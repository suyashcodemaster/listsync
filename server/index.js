import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import cookieParser from 'cookie-parser';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env'), quiet: true });

// Dynamic imports guarantee .env is loaded before any module reads process.env
const { validateAuthConfig, attachUser } = await import('./auth.js');
const { router } = await import('./routes.js');

validateAuthConfig();

const app = express();

app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());
app.use(attachUser);
app.use('/api', router);

// Catch unknown /api routes with JSON 404
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API route not found' });
});

// Serve built React frontend in production (or whenever client/dist exists)
const distDir = path.resolve(__dirname, '../client/dist');
const indexHtmlPath = path.join(distDir, 'index.html');

if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
}

// Express 5-safe SPA fallback (avoids bare '*' path-to-regexp error)
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return next();
  }
  if (req.path === '/api' || req.path.startsWith('/api/')) {
    return next();
  }
  if (!fs.existsSync(indexHtmlPath)) {
    return next();
  }
  res.sendFile(indexHtmlPath);
});

// Uniform JSON error handler
app.use((err, _req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'Invalid JSON request body' });
  }

  const rawStatus = err?.status ?? err?.statusCode;
  const status =
    Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;

  if (status >= 500) {
    console.error('[server error]', err);
    const message =
      status === 503 && typeof err?.message === 'string' && err.message
        ? err.message
        : 'Internal server error';
    return res.status(status).json({ error: message });
  }

  return res.status(status).json({ error: err.message || 'Request failed' });
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => {
  console.log(`ListSync server listening on http://localhost:${port}`);
});
