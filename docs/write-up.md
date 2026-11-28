# CodeSprint — DevOps Final Project Write-Up & Evidence

- **Student:** Mykhailo Kustov (`DIGOros`)
- **Course:** SDT316 — Final Project
- **Repository:** https://github.com/DIGOros/sdt316_final_kustov
- **Deployment Track:** **Local Track** — 3-node `kind` cluster (`control-plane` + 2 labeled workers) provisioned via Terraform (`tehcyx/kind`).

---

## Step 1 — Product Definition & Architecture
See [docs/product-definition.md](product-definition.md) and [docs/architecture.svg](architecture.svg).

- **Why Local Track:** Zero cloud spend, 100% reproducible on any Docker workstation, and exercises the same infrastructure reasoning as AWS: multi-node pod scheduling, anti-affinity, readiness/liveness gating, rolling updates/rollbacks, and live node-drain failover.
- **Application Scope:** Deliberately small Express + PostgreSQL (`pg`) service (`CodeSprint`) built from scratch for this course, exposing `POST /challenges/random`, `POST /submissions`, `GET /leaderboard`, `GET /api/info`, `GET /healthz`, `GET /readyz`, and a zero-build static UI on `GET /`.

---

## Step 2 — Source Control & Collaboration
- **Repository:** https://github.com/DIGOros/sdt316_final_kustov
- **Commit Discipline:** Small, atomic commits on `main` and feature branches with clear messages explaining *why* (`chore`, `docs`, `feat`, `test`, `fix`, `ci`, `refactor`).
- **Branch & Reviewed Pull Request (`v1.1.0`):**
  - **PR #1:** https://github.com/DIGOros/sdt316_final_kustov/pull/1 (`feat/v1.1.0-binary-search-puzzle` → `main`)
  - **Review Comment:** https://github.com/DIGOros/sdt316_final_kustov/pull/1#issuecomment-7244312798 (diagnosed the off-by-one step-counting bug surfaced by the red CI run and JUnit report before fixing and merging).
- **Secrets Hygiene:** `.env`, `k8s/secret.yaml`, `terraform/kubeconfig`, and Terraform state files are gitignored; only `.env.example` and `k8s/secret.example.yaml` placeholders are committed. Full history scan confirmed zero secrets or private keys in Git.

---

## Step 3 — Containerisation
- **Multi-Stage `Dockerfile` (`app/Dockerfile`):**
  - Stage 1 (`deps`): `node:22-alpine` installs only production dependencies (`npm ci --omit=dev && npm cache clean --force`).
  - Stage 2 (`runtime`): `node:22-alpine` copies `node_modules`, `package.json`, `src/`, and `public/`, drops root privileges via `USER node`, and configures `HEALTHCHECK` against `/healthz`.
- **Size Optimization:** Standard `node:22` full Debian images are ~1.1 GB; switching to `node:22-alpine`, excluding tests/lint/docs/git in `app/.dockerignore`, and using a multi-stage `npm ci --omit=dev` build brought the final image down to **171 MB**:
  ```text
  IMAGE              ID             DISK USAGE
  codesprint:1.0.0   493e1cae7cc5   171MB
  ```
- **Non-Root Verification:**
  ```text
  $ docker run --rm --entrypoint id codesprint:1.0.0
  uid=1000(node) gid=1000(node) groups=1000(node),1000(node)
  ```
- **Local Compose Verification:** `docker compose up -d --build` booted `postgres:16-alpine` (healthy) and `app`, passing `/readyz` (`200`), `POST /challenges/random` (`201`), `POST /submissions` (`201`), and `GET /leaderboard` (`200`), followed by `docker compose down -v`.

---

## Step 4 — CI/CD Pipeline (Mandatory Gate)
Workflow: [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) stages `lint` → `test` (`needs: lint`, uploads `junit-test-report` with `if: always()`) → `build-and-push` (`needs: test`, Buildx GHA cache, pushes to GHCR on `main` and `v*` tags).

- **Initial Green Runs (`v1.0.0`):**
  - `main`: https://github.com/DIGOros/sdt316_final_kustov/actions/runs/46179127893 (`success`)
  - `v1.0.0` tag: https://github.com/DIGOros/sdt316_final_kustov/actions/runs/46179215734 (`success`)
- **Deliberate Red Run & Uploaded Artifact (PR #1):**
  - **Red Run:** https://github.com/DIGOros/sdt316_final_kustov/actions/runs/46179399329 (`failure`)
  - `lint` passed (`success`), `test` failed as designed on the `binary-search-steps` off-by-one bug (`Expected: "3", Received: "2"`), `build-and-push` was cleanly skipped (`skipped`), and `junit-test-report` (`1051` bytes, artifact ID `15277145866`) was still uploaded via `if: always()`.
- **Green Fix & Release Runs (`v1.1.0`):**
  - **Green PR Run:** https://github.com/DIGOros/sdt316_final_kustov/actions/runs/46179766107 (`success`, 15/15 tests passed)
  - **Green `main` Merge Run:** https://github.com/DIGOros/sdt316_final_kustov/actions/runs/46179854044 (`success`)
  - **Green `v1.1.0` Tag Run:** https://github.com/DIGOros/sdt316_final_kustov/actions/runs/46179923629 (`success`, pushed `ghcr.io/digoros/sdt316_final_kustov:v1.1.0`)

---

## Step 5 — Infrastructure as Code (Terraform)
Defined in `terraform/` (`versions.tf`, `variables.tf`, `main.tf`, `outputs.tf`, `.terraform.lock.hcl`) using `tehcyx/kind v0.13.0` to provision 1 control-plane (`localhost:8080 -> 30080`) and 2 labeled worker nodes (`workload=stateful`, `workload=stateless`), with variables for cluster/port configuration and zero credentials committed.

- **Idempotency Proof (`terraform -chdir=terraform plan -detailed-exitcode`):**
  ```text
  kind_cluster.codesprint: Refreshing state... [id=codesprint-]

  No changes. Your infrastructure matches the configuration.

  Terraform has compared your real infrastructure against your configuration and
  found no differences, so no changes are needed.
  ```
- **Teardown Proof (`terraform -chdir=terraform destroy -auto-approve`):**
  ```text
  Plan: 0 to add, 0 to change, 1 to destroy.

  Changes to Outputs:
    - app_url         = "http://localhost:8080" -> null
    - cluster_name    = "codesprint" -> null
    - endpoint        = "https://127.0.0.1:38579" -> null
    - kubeconfig_path = "././kubeconfig" -> null
  kind_cluster.codesprint: Destroying... [id=codesprint-]
  kind_cluster.codesprint: Destruction complete after 2s

  Destroy complete! Resources: 1 destroyed.
  ```
  Verified afterwards with `docker ps --filter name=codesprint` showing zero remaining containers.

---

## Step 6 — High Availability & Failover Demonstration

### Node-Drain Failover Timing
Before draining `codesprint-worker2`, the 2 `codesprint-app` replicas were spread across both worker nodes:
```text
NAME                             READY   STATUS    NODE
codesprint-app-7fbb566fb-csnrh   1/1     Running   codesprint-worker2
codesprint-app-7fbb566fb-vzn2g   1/1     Running   codesprint-worker
postgres-757b995d95-6wqt7        1/1     Running   codesprint-worker
```

While running `./scripts/watch-traffic.sh http://127.0.0.1:8080/readyz 0.2 0`, we drained `codesprint-worker2`:
```text
$ kubectl --kubeconfig terraform/kubeconfig drain codesprint-worker2 --ignore-daemonsets --delete-emptydir-data --timeout=90s
node/codesprint-worker2 cordoned
evicting pod codesprint/codesprint-app-7fbb566fb-csnrh
pod/codesprint-app-7fbb566fb-csnrh evicted
node/codesprint-worker2 drained
deployment "codesprint-app" successfully rolled out
```

Measured traffic result across the entire drain and rescheduling event:
```text
--- Traffic Summary ---
Total: 53 | OK: 53 | Errors: 0 | Longest outage gap: 0.00s
Pods: {'codesprint-app-7fbb566fb-csnrh': 9, 'codesprint-app-7fbb566fb-vzn2g': 37, 'codesprint-app-7fbb566fb-mj725': 7}
Versions: {'1.0.0': 53}
```
- **Downtime gap:** **0.00 seconds** (53/53 `200 OK` responses). Because the surviving replica (`vzn2g`) stayed ready on `codesprint-worker` while `csnrh` executed its `preStop: sleep 3` + graceful `SIGTERM` shutdown, `kube-proxy` shifted traffic seamlessly and Kubernetes rescheduled replacement pod `mj725` onto `codesprint-worker`.

### Remaining Single Points of Failure (SPOFs)
1. **Single PostgreSQL Pod & Node-Pinned RWO PVC:** `postgres` runs with `replicas: 1` bound to a `ReadWriteOnce` `local-path` PVC on `codesprint-worker`. If `codesprint-worker` fails or is drained, database writes and `/readyz` fail until the node recovers (fixing this requires replicated/managed PostgreSQL such as CloudNativePG or AWS Multi-AZ RDS).
2. **Single `kind` Control-Plane Node & Host Port Mapping:** `localhost:8080` forwards only to `codesprint-control-plane`; losing the control plane breaks cluster API management and ingress routing.
3. **Single Physical Host & Docker Daemon:** All three `kind` nodes run as Docker containers on one workstation, sharing one host OS, disk, and power/network path.

---

## Step 7 — Kubernetes Deployment, Rolling Update & Rollback
Manifests in `k8s/` (`namespace.yaml`, `configmap.yaml`, `secret.example.yaml`, `postgres.yaml`, `app.yaml`):
- **2 Replicas + Anti-Affinity/Spread:** Ensures uninterrupted service across worker failure and rolling updates without over-provisioning local RAM.
- **Externalized Config & Secrets:** Non-sensitive config (`PORT`, `LOG_LEVEL`, `PGHOST`, `PGPORT`, `PGDATABASE`) lives in `ConfigMap/codesprint-config`; DB credentials (`PGUSER`, `PGPASSWORD`) live in `Secret/codesprint-db-secret` (`k8s/secret.yaml` gitignored).
- **Probes & Resource Sizing:**
  - `/healthz` (`livenessProbe`, initial 10s, period 10s) restarts wedged processes; `/readyz` (`readinessProbe`, initial 3s, period 5s, runs `SELECT 1`) gates traffic until Postgres is reachable.
  - App requests (`100m` CPU / `128Mi` RAM) and limits (`500m` CPU / `256Mi` RAM) leave ample headroom on a laptop while capping runaway memory leaks; Postgres requests `100m`/`128Mi` and limits `500m`/`512Mi`.
- **State Persistence:** Challenge and submission state lives in PostgreSQL backed by `PersistentVolumeClaim/postgres-pvc` (`1Gi`, `ReadWriteOnce`), keeping app pods 100% stateless.

### Live Rolling Update (`v1.0.0` → `v1.1.0`) & Rollback (`v1.1.0` → `v1.0.0`)
Executed with `maxUnavailable: 0, maxSurge: 1` while running `./scripts/watch-traffic.sh http://127.0.0.1:8080/api/info 0.25 0`:
```text
-- Pre-update v1.0.0 sample --
21:24:03.371 | 200 | codesprint-app-7fbb566fb-mj725 | v1.0.0 | templates=4
-- During/After v1.1.0 sample --
21:24:16.249 | 200 | codesprint-app-95fc54885-sv22s | v1.1.0 | templates=5
-- Post-rollback v1.0.0 sample --
21:24:35.946 | 200 | codesprint-app-7fbb566fb-z7df5 | v1.0.0 | templates=4

--- Traffic Summary ---
Total: 136 | OK: 136 | Errors: 0 | Longest outage gap: 0.00s
Pods: {'codesprint-app-7fbb566fb-mj725': 27, 'codesprint-app-7fbb566fb-vzn2g': 38, 'codesprint-app-95fc54885-sv22s': 38, 'codesprint-app-95fc54885-2j5rm': 15, 'codesprint-app-7fbb566fb-z7df5': 15, 'codesprint-app-7fbb566fb-nql44': 3}
Versions: {'1.0.0': 83, '1.1.0': 53}
```

---

## Step 8 — Operations & Cloud Cost Estimate
- **Structured Logs (`kubectl -n codesprint logs -l app=codesprint-app`):**
  ```json
  {"timestamp":"2026-11-28T19:24:36.706Z","level":"info","method":"GET","path":"/api/info","status":200,"durationMs":1.64,"host":"codesprint-app-7fbb566fb-nql44","version":"1.0.0"}
  ```
- **Runbook & Clean-Machine Guide:** See [docs/runbook.md](runbook.md) and [README.md](../README.md).
- **Cloud Cost Estimate:** Running this exact Kubernetes + PostgreSQL stack continuously for one month in AWS (`us-east-1`) would cost roughly **$140/month** ($73 EKS control plane + ~$30 for two `t3.small` worker nodes + ~$15 RDS `db.t4g.micro` + ~$18 Application Load Balancer + ~$3 gp3 EBS storage). **The first thing I would change to cut that cost** is removing the fixed $73/month EKS control-plane fee by running `k3s` on EC2 or deploying directly to AWS ECS Fargate/EC2 behind an ALB, reducing the monthly bill by over 50%.
