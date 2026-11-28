variable "cluster_name" {
  type        = string
  description = "Name of the local kind Kubernetes cluster."
  default     = "codesprint"
}

variable "node_image" {
  type        = string
  description = "Optional kind node container image override (null uses provider default)."
  default     = null
}

variable "app_host_port" {
  type        = number
  description = "Host TCP port forwarded to the Kubernetes NodePort service."
  default     = 8080
}

variable "app_node_port" {
  type        = number
  description = "Kubernetes NodePort exposed on the control-plane node."
  default     = 30080
}

variable "kubeconfig_path" {
  type        = string
  description = "Output path for the generated kubeconfig file."
  default     = "./kubeconfig"
}
