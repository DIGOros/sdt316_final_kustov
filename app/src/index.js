'use strict';

const os = require('os');
const pkg = require('../package.json');
const { createPoolFromEnv, createRepository } = require('./db');
const { createApp } = require('./app');

const port = Number(process.env.PORT || 3000);
const version = process.env.APP_VERSION || pkg.version;
const logLevel = process.env.LOG_LEVEL || 'info';
const hostname = os.hostname();

const pool = createPoolFromEnv(process.env);
const db = createRepository(pool);

let schemaReady = false;
let shuttingDown = false;
let retryTimer = null;

function logEvent(level, message, extra = {}) {
  if (logLevel === 'silent') {
    return;
  }
  const stream = level === 'error' ? process.stderr : process.stdout;
  stream.write(`${JSON.stringify({
    timestamp: new Date().toISOString(),
    level,
    message,
    host: hostname,
    version,
    ...extra,
  })}\n`);
}

async function initSchemaWithRetry() {
  if (shuttingDown) {
    return;
  }

  try {
    await db.initSchema();
    schemaReady = true;
    logEvent('info', 'Database schema initialized');
  } catch (err) {
    logEvent('error', 'Database not ready yet, retrying schema init', {
      error: err.message,
    });
    if (!shuttingDown) {
      retryTimer = setTimeout(initSchemaWithRetry, 2000);
    }
  }
}

const app = createApp({
  db,
  version,
  hostname,
  logLevel,
  isReady: () => schemaReady && !shuttingDown,
});

const server = app.listen(port, () => {
  logEvent('info', 'CodeSprint server listening', { port });
  initSchemaWithRetry();
});

async function shutdown(signal) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;

  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }

  logEvent('info', 'Graceful shutdown initiated', { signal });

  const forceExitTimer = setTimeout(() => {
    logEvent('error', 'Forced exit after shutdown timeout');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  server.close(async () => {
    try {
      await db.close();
      logEvent('info', 'HTTP server and database pool closed');
      process.exit(0);
    } catch (err) {
      logEvent('error', 'Error closing database pool', { error: err.message });
      process.exit(1);
    }
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
