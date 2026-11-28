# CodeSprint — Product Definition

## 1. Product Overview & Users
**CodeSprint** is a stateless micro-coding arena ("Chess.com for coding") built from scratch specifically for this DevOps course. The application itself is intentionally kept minimal so the engineering effort focuses on containerisation, CI/CD, Infrastructure as Code, high availability, Kubernetes, and operations.

- **Target Users:** Computer science students and junior developers practicing core programming fundamentals (loops, arrays, sorting mechanics, off-by-one bug hunting), alongside experienced developers competing for top spots on the public leaderboard.
- **Core Loop:** Users request a randomly generated, parameterized coding challenge, submit their answer under a lightweight `username` handle (full authentication is deferred past v1; secret management is demonstrated via PostgreSQL credentials in Kubernetes Secrets), and earn points on the global leaderboard.

## 2. Core Entities
1. **Challenges** — Procedurally generated coding tasks persisted with their `expected_answer` and point value so any stateless application replica can grade any submission.
2. **Submissions** — Player answers linked to a challenge and `username`, recording correctness, awarded points, and submission timestamp.
3. **Leaderboard** — Aggregated player rankings computed via SQL over stored submissions (`totalPoints`, `solvedCount`, `totalAttempts`).
4. **Players** — Identified by a lightweight `username` handle supplied with each submission.

## 3. Business Impact of a 1-Hour Outage
If CodeSprint becomes unavailable for an hour during peak practice hours:
- **Broken User Sessions & Streaks:** Active learners lose timed practice momentum and daily streaks mid-session.
- **Frozen Competition:** Leaderboard updates halt and challenge generation/grading fails, breaking the core competitive feedback loop.
- **Direct Churn:** Because micro-coding drills are an impulse, high-frequency habit, frustrated users immediately switch to established alternatives (e.g., LeetCode or Codewars), directly reducing retention and paid conversion.

## 4. Implemented Operations
- **`POST /challenges/random`** — Generates a parameterized challenge from built-in pure-JS templates, persists it to PostgreSQL, and returns `{ id, type, title, prompt, codeSnippet, points }` (never exposing `expected_answer`).
- **`POST /submissions`** — Grades `{ challengeId, username, answer }` against PostgreSQL, records the submission, and returns `{ submissionId, challengeId, username, correct, pointsAwarded }`.
- **`GET /leaderboard`** — Returns top players ranked by total points and solved count.
- **Supporting Endpoints:** `GET /` (minimal zero-build static UI), `GET /api/info` (version/template metadata), `GET /healthz` (liveness probe), and `GET /readyz` (PostgreSQL readiness probe).

## 5. Deployment Target Choice — Local Track
CodeSprint targets the **Local Track**: a **3-node `kind` cluster** (1 control-plane + 2 worker nodes) provisioned declaratively via Terraform (`tehcyx/kind`).
- **Why Local Track:** It incurs zero cloud cost, is 100% reproducible on any Docker-equipped workstation, and tests the exact same operational reasoning as AWS—multi-node pod scheduling, anti-affinity, readiness/liveness gating, rolling updates/rollbacks, and live node-drain failover—while allowing honest analysis of remaining single points of failure (single host machine, single control plane, and node-pinned PostgreSQL storage).
