variable "project_id" {
  description = "The GCP project ID where the GKE cluster will be provisioned."
  type        = string
  default     = "devorbit-prod"
}

variable "region" {
  description = "The GCP region for the regional GKE cluster (high availability)."
  type        = string
  default     = "us-central1"
}

variable "cluster_name" {
  description = "The name of the production GKE cluster."
  type        = string
  default     = "devorbit-prod-gke"
}

variable "environment" {
  description = "Deployment environment tag."
  type        = string
  default     = "production"
}

variable "network_name" {
  description = "VPC network name for GKE."
  type        = string
  default     = "devorbit-vpc"
}

variable "subnet_name" {
  description = "Subnetwork name for GKE."
  type        = string
  default     = "devorbit-k8s-subnet"
}

variable "subnet_cidr" {
  description = "CIDR range for primary subnetwork."
  type        = string
  default     = "10.10.0.0/20"
}

variable "pods_cidr" {
  description = "Secondary CIDR range for Kubernetes pods."
  type        = string
  default     = "10.48.0.0/14"
}

variable "services_cidr" {
  description = "Secondary CIDR range for Kubernetes services."
  type        = string
  default     = "10.52.0.0/20"
}

variable "web_machine_type" {
  description = "Machine type for the Web Next.js node pool."
  type        = string
  default     = "e2-standard-4"
}

variable "web_min_nodes" {
  description = "Minimum nodes for web node pool per zone."
  type        = number
  default     = 1
}

variable "web_max_nodes" {
  description = "Maximum nodes for web node pool per zone."
  type        = number
  default     = 4
}

variable "worker_machine_type" {
  description = "Compute-optimized machine type for Temporal worker execution engine."
  type        = string
  default     = "c2-standard-4"
}

variable "worker_min_nodes" {
  description = "Minimum nodes for worker node pool per zone."
  type        = number
  default     = 1
}

variable "worker_max_nodes" {
  description = "Maximum nodes for worker node pool per zone."
  type        = number
  default     = 10
}
