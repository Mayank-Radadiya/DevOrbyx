terraform {
  required_version = ">= 1.5.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 5.15"
    }
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}

# ==============================================================================
# VPC Network & Subnet with Secondary Ranges for VPC-Native GKE Cluster
# ==============================================================================
resource "google_compute_network" "vpc" {
  name                    = var.network_name
  auto_create_subnetworks = false
}

resource "google_compute_subnetwork" "subnet" {
  name                     = var.subnet_name
  ip_cidr_range            = var.subnet_cidr
  region                   = var.region
  network                  = google_compute_network.vpc.id
  private_ip_google_access = true

  secondary_ip_range {
    range_name    = "pods"
    ip_cidr_range = var.pods_cidr
  }

  secondary_ip_range {
    range_name    = "services"
    ip_cidr_range = var.services_cidr
  }
}

# Cloud NAT for private GKE nodes outbound internet access (Temporal Cloud, GitHub, S3)
resource "google_compute_router" "router" {
  name    = "${var.cluster_name}-router"
  region  = var.region
  network = google_compute_network.vpc.id
}

resource "google_compute_router_nat" "nat" {
  name                               = "${var.cluster_name}-nat"
  router                             = google_compute_router.router.name
  region                             = var.region
  nat_ip_allocate_option             = "AUTO_ONLY"
  source_subnetwork_ip_ranges_to_nat = "ALL_SUBNETWORKS_ALL_IP_RANGES"
}

# Static IP for GKE Ingress HTTP Load Balancer
resource "google_compute_global_address" "ingress_ip" {
  name        = "devorbit-prod-ip"
  description = "Static IP reserved for DevOrbit production GKE Ingress"
}

# ==============================================================================
# Production GKE Cluster Configuration
# ==============================================================================
resource "google_container_cluster" "primary" {
  name     = var.cluster_name
  location = var.region

  # Remove default node pool immediately to use custom managed node pools
  remove_default_node_pool = true
  initial_node_count       = 1

  network    = google_compute_network.vpc.id
  subnetwork = google_compute_subnetwork.subnet.id

  # VPC-Native Cluster with secondary ranges for pod & service routing
  ip_allocation_policy {
    cluster_secondary_range_name  = "pods"
    services_secondary_range_name = "services"
  }

  # Hardened Private Cluster: worker nodes have private IPs only
  private_cluster_config {
    enable_private_nodes    = true
    enable_private_endpoint = false
    master_ipv4_cidr_block  = "172.16.0.0/28"
  }

  # Security & Workload Identity Federation
  workload_identity_config {
    workload_pool = "${var.project_id}.svc.id.goog"
  }

  release_channel {
    channel = "REGULAR"
  }

  addons_config {
    http_load_balancing {
      disabled = false
    }
    horizontal_pod_autoscaling {
      disabled = false
    }
    network_policy_config {
      disabled = false
    }
    gce_persistent_disk_csi_driver_config {
      enabled = true
    }
  }

  network_policy {
    enabled  = true
    provider = "PROVIDER_UNSPECIFIED"
  }

  lifecycle {
    ignore_changes = [initial_node_count]
  }
}

# ==============================================================================
# Node Pool 1: Web Tier Node Pool (Next.js)
# ==============================================================================
resource "google_container_node_pool" "web_nodes" {
  name       = "web-pool"
  location   = var.region
  cluster    = google_container_cluster.primary.name
  node_count = null

  autoscaling {
    min_node_count = var.web_min_nodes
    max_node_count = var.web_max_nodes
  }

  management {
    auto_repair  = true
    auto_upgrade = true
  }

  node_config {
    machine_type = var.web_machine_type
    disk_size_gb = 50
    disk_type    = "pd-standard"

    labels = {
      role        = "web"
      tier        = "frontend"
      environment = var.environment
    }

    oauth_scopes = [
      "https://www.googleapis.com/auth/cloud-platform",
      "https://www.googleapis.com/auth/logging.write",
      "https://www.googleapis.com/auth/monitoring",
    ]

    workload_metadata_config {
      mode = "GKE_METADATA"
    }

    shielded_instance_config {
      enable_secure_boot          = true
      enable_integrity_monitoring = true
    }
  }
}

# ==============================================================================
# Node Pool 2: Compute-Optimized Temporal Worker Pool (Python Sandboxes)
# Tailored to compute requirements of Temporal workflow execution engine
# ==============================================================================
resource "google_container_node_pool" "temporal_worker_nodes" {
  name       = "temporal-worker-pool"
  location   = var.region
  cluster    = google_container_cluster.primary.name
  node_count = null

  autoscaling {
    min_node_count = var.worker_min_nodes
    max_node_count = var.worker_max_nodes
  }

  management {
    auto_repair  = true
    auto_upgrade = true
  }

  node_config {
    # Compute-optimized machine type for heavy sandbox & code evaluation workloads
    machine_type = var.worker_machine_type
    disk_size_gb = 100
    disk_type    = "pd-ssd" # Fast IOPS for local repository checkouts and compilation

    labels = {
      role        = "temporal-worker"
      workload    = "temporal"
      environment = var.environment
      "cloud.google.com/gke-nodepool" = "temporal-worker-pool"
    }

    oauth_scopes = [
      "https://www.googleapis.com/auth/cloud-platform",
      "https://www.googleapis.com/auth/logging.write",
      "https://www.googleapis.com/auth/monitoring",
    ]

    workload_metadata_config {
      mode = "GKE_METADATA"
    }

    shielded_instance_config {
      enable_secure_boot          = true
      enable_integrity_monitoring = true
    }
  }
}
