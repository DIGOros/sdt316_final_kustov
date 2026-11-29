'use strict';

const os = require('os');
const path = require('path');
const express = require('express');
const {
  TEMPLATES,
  listTemplateTypes,
  generateChallenge,
  generateRandomChallenge,
  normalizeAnswer,
} = require('./generator');

const USERNAME_PATTERN = /^[a-zA-Z0-9_-]{1,32}$/;

function createApp({
  db,
  version = '1.0.0',
  hostname = os.hostname(),
  logLevel = 'info',
  isReady = () => true,
  rng = Math.random,
}) {
  if (!db) {
    throw new Error('db repository is required');
  }

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  app.use((req, res, next) => {
    const startNs = process.hrtime.bigint();
    res.setHeader('X-Served-By', hostname);
    res.setHeader('X-App-Version', version);

    res.on('finish', () => {
      if (logLevel === 'silent') {
        return;
      }
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      const entry = {
        timestamp: new Date().toISOString(),
        level: res.statusCode >= 500 ? 'error' : 'info',
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        durationMs: Number(durationMs.toFixed(2)),
        host: hostname,
        version,
      };
      process.stdout.write(`${JSON.stringify(entry)}\n`);
    });

    next();
  });

  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.get('/healthz', (req, res) => {
    res.status(200).json({
      status: 'ok',
      version,
      host: hostname,
    });
  });

  app.get('/readyz', async (req, res) => {
    if (!isReady()) {
      return res.status(503).json({
        status: 'not_ready',
        db: 'initializing',
        version,
        host: hostname,
      });
    }

    try {
      await db.ping();
      return res.status(200).json({
        status: 'ready',
        db: 'connected',
        version,
        host: hostname,
      });
    } catch {
      return res.status(503).json({
        status: 'not_ready',
        db: 'disconnected',
        version,
        host: hostname,
      });
    }
  });

  app.get('/api/info', (req, res) => {
    const templates = listTemplateTypes().map((type) => ({
      type,
      title: TEMPLATES[type].title,
      points: TEMPLATES[type].points,
    }));

    res.status(200).json({
      name: 'CodeSprint',
      version,
      host: hostname,
      templateCount: templates.length,
      templates,
    });
  });

  app.post('/challenges/random', async (req, res, next) => {
    try {
      const requestedType = req.body && typeof req.body.type === 'string'
        ? req.body.type.trim()
        : '';

      if (requestedType && !TEMPLATES[requestedType]) {
        return res.status(400).json({
          error: `Unknown challenge type "${requestedType}". Valid types: ${listTemplateTypes().join(', ')}`,
        });
      }

      const generated = requestedType
        ? generateChallenge(requestedType, rng)
        : generateRandomChallenge(rng);

      const saved = await db.createChallenge(generated);

      return res.status(201).json({
        id: saved.id,
        type: saved.type,
        title: saved.title,
        prompt: saved.prompt,
        codeSnippet: saved.codeSnippet,
        points: saved.points,
      });
    } catch (err) {
      return next(err);
    }
  });

  app.post('/submissions', async (req, res, next) => {
    try {
      const body = req.body || {};
      const challengeId = Number(body.challengeId);
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      const rawAnswer = body.answer;
      const submittedAnswer = rawAnswer === undefined || rawAnswer === null
        ? ''
        : String(rawAnswer).trim();

      if (!Number.isInteger(challengeId) || challengeId <= 0) {
        return res.status(400).json({ error: 'challengeId must be a positive integer' });
      }

      if (!USERNAME_PATTERN.test(username)) {
        return res.status(400).json({
          error: 'username must be 1-32 characters using letters, numbers, underscores, or hyphens',
        });
      }

      if (!submittedAnswer || submittedAnswer.length > 128) {
        return res.status(400).json({ error: 'answer is required (1-128 characters)' });
      }

      const challenge = await db.getChallengeById(challengeId);
      if (!challenge) {
        return res.status(404).json({ error: `Challenge ${challengeId} not found` });
      }

      if (typeof db.hasSubmission === 'function' && await db.hasSubmission(challengeId, username)) {
        return res.status(409).json({
          error: `Challenge ${challengeId} has already been attempted by ${username}`,
        });
      }

      const isCorrect = normalizeAnswer(submittedAnswer) === normalizeAnswer(challenge.expectedAnswer);
      const pointsAwarded = isCorrect ? challenge.points : 0;

      const submission = await db.createSubmission({
        challengeId,
        username,
        submittedAnswer,
        isCorrect,
        pointsAwarded,
      });

      return res.status(201).json({
        submissionId: submission.id,
        challengeId: submission.challengeId,
        username: submission.username,
        correct: submission.isCorrect,
        pointsAwarded: submission.pointsAwarded,
        expectedAnswer: challenge.expectedAnswer,
      });
    } catch (err) {
      return next(err);
    }
  });

  app.get('/leaderboard', async (req, res, next) => {
    try {
      const parsedLimit = Number.parseInt(req.query.limit, 10);
      const limit = Number.isInteger(parsedLimit)
        ? Math.min(Math.max(parsedLimit, 1), 50)
        : 10;

      const leaderboard = await db.getLeaderboard(limit);
      return res.status(200).json({
        leaderboard,
        version,
        host: hostname,
      });
    } catch (err) {
      return next(err);
    }
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON request body' });
    }

    if (logLevel !== 'silent') {
      process.stderr.write(`${JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'error',
        message: err && err.message ? err.message : 'Unexpected server error',
        host: hostname,
        version,
      })}\n`);
    }

    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

module.exports = {
  createApp,
};
