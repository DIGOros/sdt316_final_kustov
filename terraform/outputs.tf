output "cluster_name" {
  description = "Provisioned kind cluster name."
  value       = kind_cluster.codesprint.name
}

output "endpoint" {
  description = "Kubernetes API server endpoint."
  value       = kind_cluster.codesprint.endpoint
}

output "kubeconfig_path" {
  description = "Path to the generated kubeconfig file."
  value       = kind_cluster.codesprint.kubeconfig_path
}

output "app_url" {
  description = "Local URL mapped to the CodeSprint NodePort service."
  value       = "http://localhost:${var.app_host_port}"
}
