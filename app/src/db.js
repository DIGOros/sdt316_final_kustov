'use strict';

const { Pool } = require('pg');

function createPoolFromEnv(env = process.env) {
  if (env.DATABASE_URL) {
    return new Pool({
      connectionString: env.DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 3000,
    });
  }

  return new Pool({
    host: env.PGHOST || 'localhost',
    port: Number(env.PGPORT || 5432),
    database: env.PGDATABASE || 'codesprint',
    user: env.PGUSER || 'codesprint_user',
    password: env.PGPASSWORD || '',
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 3000,
  });
}

function createRepository(pool) {
  return {
    async initSchema() {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS challenges (
          id SERIAL PRIMARY KEY,
          type VARCHAR(64) NOT NULL,
          title VARCHAR(128) NOT NULL,
          prompt TEXT NOT NULL,
          code_snippet TEXT NOT NULL,
          expected_answer VARCHAR(128) NOT NULL,
          points INTEGER NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS submissions (
          id SERIAL PRIMARY KEY,
          challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
          username VARCHAR(32) NOT NULL,
          submitted_answer VARCHAR(128) NOT NULL,
          is_correct BOOLEAN NOT NULL,
          points_awarded INTEGER NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_submissions_username
          ON submissions(username);

        CREATE INDEX IF NOT EXISTS idx_submissions_challenge_user
          ON submissions(challenge_id, LOWER(username));
      `);
    },

    async ping() {
      await pool.query('SELECT 1');
    },

    async createChallenge({ type, title, prompt, codeSnippet, expectedAnswer, points }) {
      const result = await pool.query(
        `
          INSERT INTO challenges (type, title, prompt, code_snippet, expected_answer, points)
          VALUES ($1, $2, $3, $4, $5, $6)
          RETURNING id, type, title, prompt, code_snippet, expected_answer, points, created_at
        `,
        [type, title, prompt, codeSnippet, expectedAnswer, points],
      );

      const row = result.rows[0];
      return {
        id: row.id,
        type: row.type,
        title: row.title,
        prompt: row.prompt,
        codeSnippet: row.code_snippet,
        expectedAnswer: row.expected_answer,
        points: row.points,
        createdAt: row.created_at,
      };
    },

    async getChallengeById(id) {
      const result = await pool.query(
        `
          SELECT id, type, title, prompt, code_snippet, expected_answer, points, created_at
          FROM challenges
          WHERE id = $1
        `,
        [id],
      );

      if (result.rows.length === 0) {
        return null;
      }

      const row = result.rows[0];
      return {
        id: row.id,
        type: row.type,
        title: row.title,
        prompt: row.prompt,
        codeSnippet: row.code_snippet,
        expectedAnswer: row.expected_answer,
        points: row.points,
        createdAt: row.created_at,
      };
    },

    async hasSubmission(challengeId, username) {
      const result = await pool.query(
        `
          SELECT 1
          FROM submissions
          WHERE challenge_id = $1 AND LOWER(username) = LOWER($2)
          LIMIT 1
        `,
        [challengeId, username],
      );
      return result.rows.length > 0;
    },

    async createSubmission({ challengeId, username, submittedAnswer, isCorrect, pointsAwarded }) {
      const result = await pool.query(
        `
          INSERT INTO submissions (challenge_id, username, submitted_answer, is_correct, points_awarded)
          VALUES ($1, $2, $3, $4, $5)
          RETURNING id, challenge_id, username, submitted_answer, is_correct, points_awarded, created_at
        `,
        [challengeId, username, submittedAnswer, isCorrect, pointsAwarded],
      );

      const row = result.rows[0];
      return {
        id: row.id,
        challengeId: row.challenge_id,
        username: row.username,
        submittedAnswer: row.submitted_answer,
        isCorrect: row.is_correct,
        pointsAwarded: row.points_awarded,
        createdAt: row.created_at,
      };
    },

    async getLeaderboard(limit = 10) {
      const result = await pool.query(
        `
          SELECT
            username,
            COALESCE(SUM(points_awarded), 0)::int AS total_points,
            COALESCE(SUM(CASE WHEN is_correct THEN 1 ELSE 0 END), 0)::int AS solved_count,
            COUNT(*)::int AS total_attempts
          FROM submissions
          GROUP BY username
          ORDER BY total_points DESC, solved_count DESC, username ASC
          LIMIT $1
        `,
        [limit],
      );

      return result.rows.map((row) => ({
        username: row.username,
        totalPoints: row.total_points,
        solvedCount: row.solved_count,
        totalAttempts: row.total_attempts,
      }));
    },

    async close() {
      await pool.end();
    },
  };
}

module.exports = {
  createPoolFromEnv,
  createRepository,
};
