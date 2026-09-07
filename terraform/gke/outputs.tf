output "cluster_name" {
  description = "The name of the GKE cluster."
  value       = google_container_cluster.primary.name
}

output "cluster_endpoint" {
  description = "The IP address of the GKE cluster Kubernetes master."
  value       = google_container_cluster.primary.endpoint
  sensitive   = true
}

output "cluster_ca_certificate" {
  description = "The public certificate authority used by clients to authenticate to the cluster endpoint."
  value       = google_container_cluster.primary.master_auth[0].cluster_ca_certificate
  sensitive   = true
}

output "ingress_static_ip" {
  description = "The reserved global static external IP for the GKE Ingress."
  value       = google_compute_global_address.ingress_ip.address
}

output "web_node_pool_name" {
  description = "Name of the web application node pool."
  value       = google_container_node_pool.web_nodes.name
}

output "temporal_worker_node_pool_name" {
  description = "Name of the compute-optimized Temporal worker node pool."
  value       = google_container_node_pool.temporal_worker_nodes.name
}
