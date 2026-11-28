# CodeSprint — Micro-Coding Arena (SDT316 DevOps Final Project)

CodeSprint is a lightweight, stateless programming-puzzle arena built from scratch to demonstrate an end-to-end DevOps stack: Git workflow & PR review, multi-stage non-root Docker containerisation, staged GitHub Actions CI/CD with GHCR publishing, Terraform-managed multi-node Kubernetes (`kind`), zero-downtime node-drain failover, rolling updates/rollbacks, and operational runbooks.

- **Repository:** https://github.com/DIGOros/sdt316_final_kustov
- **Product Definition:** [docs/product-definition.md](docs/product-definition.md)
- **Operational Runbook:** [docs/runbook.md](docs/runbook.md)
- **Evidence Write-Up:** [docs/write-up.md](docs/write-up.md)

![CodeSprint Architecture](docs/architecture.svg)

---

## Prerequisites (Clean Machine)

- Docker Engine + Docker Compose v2
- Terraform `>= 1.5.0`
- `kubectl`
- Node.js `>= 20` (for running local ESLint / Vitest tests outside Docker)
- Python 3 (used by `scripts/watch-traffic.sh`)

---

## Option A — Quick Start with Docker Compose (Local App + DB)

1. Copy the environment template (no real secrets are committed):
   ```bash
   cp .env.example .env
   ```
2. Build and start PostgreSQL + CodeSprint in one command:
   ```bash
   docker compose up --build
   ```
3. Open http://localhost:3000 in your browser (or check `curl -i http://localhost:3000/readyz`).
4. Stop and remove containers/volumes when finished:
   ```bash
   docker compose down -v
   ```

---

## Option B — Full Local Track (Terraform + 3-Node Kubernetes)

1. **Provision the 3-node `kind` cluster (`control-plane`, `worker`, `worker2`):**
   ```bash
   terraform -chdir=terraform init
   terraform -chdir=terraform apply -auto-approve
   ```
   Verify idempotency (`No changes`) and 3 `Ready` nodes:
   ```bash
   terraform -chdir=terraform plan -detailed-exitcode
   kubectl --kubeconfig terraform/kubeconfig get nodes --show-labels
   ```

2. **Create the gitignored database secret from the template:**
   ```bash
   cp k8s/secret.example.yaml k8s/secret.yaml
   # Replace REPLACE_ME_BEFORE_APPLY in k8s/secret.yaml with a local password
   ```

3. **Deploy PostgreSQL (with `1Gi` PVC) and CodeSprint (`2` replicas spread across workers):**
   ```bash
   kubectl --kubeconfig terraform/kubeconfig apply \
     -f k8s/namespace.yaml \
     -f k8s/configmap.yaml \
     -f k8s/secret.yaml \
     -f k8s/postgres.yaml \
     -f k8s/app.yaml

   kubectl --kubeconfig terraform/kubeconfig -n codesprint rollout status deployment/postgres --timeout=120s
   kubectl --kubeconfig terraform/kubeconfig -n codesprint rollout status deployment/codesprint-app --timeout=120s
   ```

4. **Access the application & verify load balancing:**
   - Web UI: http://localhost:8080
   - Readiness / Liveness: `curl -i http://localhost:8080/readyz` and `curl -i http://localhost:8080/healthz`
   - Live traffic monitor: `./scripts/watch-traffic.sh http://127.0.0.1:8080/api/info 0.3`

5. **Tear down when finished:**
   ```bash
   terraform -chdir=terraform destroy -auto-approve
   ```

---

## Testing, Linting & Operations

- **Lint and unit/API tests:**
  ```bash
  cd app && npm ci && npm run lint && npm test
  ```
- **Container logs (structured single-line JSON):**
  ```bash
  kubectl --kubeconfig terraform/kubeconfig -n codesprint logs -l app=codesprint-app --tail=20
  ```
- **Failover demo (node drain):**
  ```bash
  # Terminal 1:
  ./scripts/watch-traffic.sh http://127.0.0.1:8080/readyz 0.2
  # Terminal 2:
  kubectl --kubeconfig terraform/kubeconfig drain codesprint-worker2 --ignore-daemonsets --delete-emptydir-data
  # Restore node afterwards:
  kubectl --kubeconfig terraform/kubeconfig uncordon codesprint-worker2
  ```
- **Rolling update (`v1.0.0` → `v1.1.0`) and rollback:**
  ```bash
  kubectl --kubeconfig terraform/kubeconfig -n codesprint set image deployment/codesprint-app \
    codesprint=ghcr.io/digoros/sdt316_final_kustov:v1.1.0
  kubectl --kubeconfig terraform/kubeconfig -n codesprint rollout status deployment/codesprint-app

  kubectl --kubeconfig terraform/kubeconfig -n codesprint rollout undo deployment/codesprint-app
  kubectl --kubeconfig terraform/kubeconfig -n codesprint rollout status deployment/codesprint-app
  ```

---

## Cloud Cost Estimate

If this exact Kubernetes and PostgreSQL architecture were run continuously for one month on AWS (`us-east-1`), it would cost roughly **$140/month**: an Amazon EKS control plane ($73/month), two `t3.small` worker nodes (~$30/month), a managed RDS `db.t4g.micro` PostgreSQL instance (~$15/month), an Application Load Balancer (~$18/month), and 20–30 GB of gp3 EBS storage (~$3/month), plus minimal data transfer. **The first thing I would change to cut that cost** is eliminating the fixed $73/month EKS control-plane fee—either by running lightweight Kubernetes (`k3s`) directly on EC2 instances or deploying the containers on AWS ECS Fargate / EC2 behind an ALB, immediately cutting the monthly bill by more than half while preserving multi-AZ availability.
