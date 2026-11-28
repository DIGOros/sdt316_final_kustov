# CodeSprint Operational Runbook

## 1. How to Deploy

### Initial Cluster & Stack Deployment
1. **Provision the 3-node `kind` cluster with Terraform:**
   ```bash
   terraform -chdir=terraform init
   terraform -chdir=terraform apply -auto-approve
   ```
2. **Create the local Kubernetes Secret (never commit `k8s/secret.yaml`):**
   ```bash
   cp k8s/secret.example.yaml k8s/secret.yaml
   # Edit k8s/secret.yaml and replace PGPASSWORD with a real local password
   ```
3. **Apply Kubernetes manifests in order and wait for rollouts:**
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
4. **Verify health:**
   ```bash
   curl -i http://localhost:8080/readyz
   ```

### Deploy a New Version (Rolling Update)
```bash
kubectl --kubeconfig terraform/kubeconfig -n codesprint set image \
  deployment/codesprint-app \
  codesprint=ghcr.io/digoros/sdt316_final_kustov:v1.1.0

kubectl --kubeconfig terraform/kubeconfig -n codesprint rollout status deployment/codesprint-app --timeout=120s
```

---

## 2. How to Roll Back

1. **Inspect recent rollout revisions:**
   ```bash
   kubectl --kubeconfig terraform/kubeconfig -n codesprint rollout history deployment/codesprint-app
   ```
2. **Revert to the previous working revision (e.g. `v1.1.0` → `v1.0.0`):**
   ```bash
   kubectl --kubeconfig terraform/kubeconfig -n codesprint rollout undo deployment/codesprint-app
   kubectl --kubeconfig terraform/kubeconfig -n codesprint rollout status deployment/codesprint-app --timeout=120s
   ```
3. **Confirm the running version and template count:**
   ```bash
   curl -s http://localhost:8080/api/info
   ```
   *(Because `APP_VERSION` defaults to `package.json`'s version inside the container image rather than a separate `ConfigMap` key, `rollout undo` reverts both the code and `X-App-Version` atomically.)*

---

## 3. First Three Things to Check When It Stops Working

1. **Check Nodes & Pod Scheduling Status**
   ```bash
   kubectl --kubeconfig terraform/kubeconfig get nodes
   kubectl --kubeconfig terraform/kubeconfig -n codesprint get pods -o wide
   kubectl --kubeconfig terraform/kubeconfig -n codesprint describe pod <failing-pod>
   ```
   Look for `CrashLoopBackOff`, `ImagePullBackOff`, `Pending` pods (e.g. a drained or `NotReady` node), or evicted replicas. If a node was left cordoned after maintenance, run `kubectl uncordon <node>`.

2. **Check Application Logs & Liveness vs. Readiness Probes**
   ```bash
   kubectl --kubeconfig terraform/kubeconfig -n codesprint logs -l app=codesprint-app --tail=50
   curl -i http://localhost:8080/healthz
   curl -i http://localhost:8080/readyz
   ```
   - `GET /healthz` returns `200` if the Node.js process is responsive.
   - `GET /readyz` returns `503` when the database connection or schema initialization is failing. Structured single-line JSON logs on `stdout`/`stderr` will show the exact Postgres error or slow query.

3. **Check PostgreSQL Pod, PersistentVolumeClaim, and Service Endpoints**
   ```bash
   kubectl --kubeconfig terraform/kubeconfig -n codesprint get pvc,endpoints
   kubectl --kubeconfig terraform/kubeconfig -n codesprint logs deployment/postgres --tail=50
   ```
   Confirm `postgres-pvc` is `Bound`, the `postgres` pod on `codesprint-worker` is passing `pg_isready`, `codesprint-db-secret` credentials match the initialized database volume, and `service/codesprint-app` lists healthy pod endpoints.
