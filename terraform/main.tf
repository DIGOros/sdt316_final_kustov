resource "kind_cluster" "codesprint" {
  name            = var.cluster_name
  node_image      = var.node_image
  wait_for_ready  = true
  kubeconfig_path = startswith(var.kubeconfig_path, "/") ? var.kubeconfig_path : "${path.module}/${var.kubeconfig_path}"

  kind_config {
    kind        = "Cluster"
    api_version = "kind.x-k8s.io/v1alpha4"

    node {
      role = "control-plane"

      extra_port_mappings {
        container_port = var.app_node_port
        host_port      = var.app_host_port
        protocol       = "TCP"
      }
    }

    node {
      role = "worker"

      kubeadm_config_patches = [
        <<-EOT
          kind: JoinConfiguration
          nodeRegistration:
            kubeletExtraArgs:
              node-labels: "workload=stateful"
        EOT
      ]
    }

    node {
      role = "worker"

      kubeadm_config_patches = [
        <<-EOT
          kind: JoinConfiguration
          nodeRegistration:
            kubeletExtraArgs:
              node-labels: "workload=stateless"
        EOT
      ]
    }
  }
}
