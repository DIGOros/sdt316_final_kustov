import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

function createMockDb({ pingOk = true } = {}) {
  let nextChallengeId = 1;
  let nextSubmissionId = 1;
  const challenges = new Map();
  const submissions = [];

  return {
    async ping() {
      if (!pingOk) {
        throw new Error('DB unavailable');
      }
    },

    async createChallenge(data) {
      const record = { id: nextChallengeId++, ...data };
      challenges.set(record.id, record);
      return record;
    },

    async getChallengeById(id) {
      return challenges.get(id) || null;
    },

    async hasSubmission(challengeId, username) {
      const normalized = username.toLowerCase();
      return submissions.some(
        (sub) => sub.challengeId === challengeId && sub.username.toLowerCase() === normalized,
      );
    },

    async createSubmission(data) {
      const record = { id: nextSubmissionId++, ...data };
      submissions.push(record);
      return record;
    },

    async getLeaderboard(limit = 10) {
      const stats = new Map();
      for (const sub of submissions) {
        const entry = stats.get(sub.username) || {
          username: sub.username,
          totalPoints: 0,
          solvedCount: 0,
          totalAttempts: 0,
        };
        entry.totalPoints += sub.pointsAwarded;
        if (sub.isCorrect) {
          entry.solvedCount += 1;
        }
        entry.totalAttempts += 1;
        stats.set(sub.username, entry);
      }

      return Array.from(stats.values())
        .sort((a, b) => (
          b.totalPoints - a.totalPoints
          || b.solvedCount - a.solvedCount
          || a.username.localeCompare(b.username)
        ))
        .slice(0, limit);
    },
  };
}

describe('CodeSprint HTTP API', () => {
  let db;
  let app;

  beforeEach(() => {
    db = createMockDb();
    app = createApp({
      db,
      version: '1.0.0',
      hostname: 'test-pod-1',
      logLevel: 'silent',
      rng: () => 0,
    });
  });

  it('serves the static HTML UI on GET /', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.text).toContain('CodeSprint');
  });

  it('returns liveness status and host headers on GET /healthz', async () => {
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(200);
    expect(res.headers['x-served-by']).toBe('test-pod-1');
    expect(res.headers['x-app-version']).toBe('1.0.0');
    expect(res.body).toEqual({
      status: 'ok',
      version: '1.0.0',
      host: 'test-pod-1',
    });
  });

  it('reports readiness on GET /readyz and returns 503 when not ready or DB fails', async () => {
    const okRes = await request(app).get('/readyz');
    expect(okRes.status).toBe(200);
    expect(okRes.body.status).toBe('ready');

    const initializingApp = createApp({
      db,
      version: '1.0.0',
      hostname: 'test-pod-1',
      logLevel: 'silent',
      isReady: () => false,
    });
    const initRes = await request(initializingApp).get('/readyz');
    expect(initRes.status).toBe(503);
    expect(initRes.body.status).toBe('not_ready');

    const brokenDbApp = createApp({
      db: createMockDb({ pingOk: false }),
      version: '1.0.0',
      hostname: 'test-pod-1',
      logLevel: 'silent',
    });
    const downRes = await request(brokenDbApp).get('/readyz');
    expect(downRes.status).toBe(503);
    expect(downRes.body.db).toBe('disconnected');
  });

  it('lists 5 templates on GET /api/info', async () => {
    const res = await request(app).get('/api/info');
    expect(res.status).toBe(200);
    expect(res.body.templateCount).toBe(5);
    expect(res.body.templates).toHaveLength(5);
  });

  it('creates a challenge without leaking expectedAnswer and rejects unknown types', async () => {
    const res = await request(app)
      .post('/challenges/random')
      .send({ type: 'loop-trace' });

    expect(res.status).toBe(201);
    expect(res.body.id).toBe(1);
    expect(res.body.type).toBe('loop-trace');
    expect(res.body.expectedAnswer).toBeUndefined();
    expect(res.body.expected_answer).toBeUndefined();

    const badRes = await request(app)
      .post('/challenges/random')
      .send({ type: 'unknown-puzzle' });
    expect(badRes.status).toBe(400);
  });

  it('grades submissions, updates leaderboard, and validates inputs', async () => {
    const challengeRes = await request(app)
      .post('/challenges/random')
      .send({ type: 'loop-trace' });
    const challengeId = challengeRes.body.id;

    // With rng: () => 0, loop-trace answer is 9 (10 points)
    const winRes = await request(app)
      .post('/submissions')
      .send({ challengeId, username: 'alice', answer: '9' });
    expect(winRes.status).toBe(201);
    expect(winRes.body).toMatchObject({
      challengeId,
      username: 'alice',
      correct: true,
      pointsAwarded: 10,
      expectedAnswer: '9',
    });

    const loseRes = await request(app)
      .post('/submissions')
      .send({ challengeId, username: 'bob', answer: '999' });
    expect(loseRes.status).toBe(201);
    expect(loseRes.body).toMatchObject({
      challengeId,
      username: 'bob',
      correct: false,
      pointsAwarded: 0,
      expectedAnswer: '9',
    });

    const lbRes = await request(app).get('/leaderboard');
    expect(lbRes.status).toBe(200);
    expect(lbRes.body.leaderboard).toEqual([
      { username: 'alice', totalPoints: 10, solvedCount: 1, totalAttempts: 1 },
      { username: 'bob', totalPoints: 0, solvedCount: 0, totalAttempts: 1 },
    ]);

    const missingRes = await request(app)
      .post('/submissions')
      .send({ challengeId: 999, username: 'alice', answer: '9' });
    expect(missingRes.status).toBe(404);

    const invalidUserRes = await request(app)
      .post('/submissions')
      .send({ challengeId, username: 'bad user!', answer: '9' });
    expect(invalidUserRes.status).toBe(400);

    const missingAnswerRes = await request(app)
      .post('/submissions')
      .send({ challengeId, username: 'alice', answer: '   ' });
    expect(missingAnswerRes.status).toBe(400);
  });

  it('blocks duplicate submissions for the same challenge and player (409 Conflict)', async () => {
    const challengeRes = await request(app)
      .post('/challenges/random')
      .send({ type: 'loop-trace' });
    const challengeId = challengeRes.body.id;

    const firstRes = await request(app)
      .post('/submissions')
      .send({ challengeId, username: 'alice', answer: '9' });
    expect(firstRes.status).toBe(201);
    expect(firstRes.body.pointsAwarded).toBe(10);

    const dupExact = await request(app)
      .post('/submissions')
      .send({ challengeId, username: 'alice', answer: '9' });
    expect(dupExact.status).toBe(409);

    const dupMixedCase = await request(app)
      .post('/submissions')
      .send({ challengeId, username: 'ALICE', answer: '9' });
    expect(dupMixedCase.status).toBe(409);

    const lbRes = await request(app).get('/leaderboard');
    expect(lbRes.body.leaderboard).toEqual([
      { username: 'alice', totalPoints: 10, solvedCount: 1, totalAttempts: 1 },
    ]);
  });

  it('reveals expectedAnswer on a wrong submission and blocks retrying the same challenge', async () => {
    const challengeRes = await request(app)
      .post('/challenges/random')
      .send({ type: 'loop-trace' });
    const challengeId = challengeRes.body.id;

    const wrongRes = await request(app)
      .post('/submissions')
      .send({ challengeId, username: 'charlie', answer: '0' });
    expect(wrongRes.status).toBe(201);
    expect(wrongRes.body).toMatchObject({
      correct: false,
      pointsAwarded: 0,
      expectedAnswer: '9',
    });

    const retryRes = await request(app)
      .post('/submissions')
      .send({ challengeId, username: 'charlie', answer: '9' });
    expect(retryRes.status).toBe(409);

    const lbRes = await request(app).get('/leaderboard');
    expect(lbRes.body.leaderboard).toEqual([
      { username: 'charlie', totalPoints: 0, solvedCount: 0, totalAttempts: 1 },
    ]);
  });
});
