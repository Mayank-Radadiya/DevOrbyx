#!/usr/bin/env bash
# ==============================================================================
# DevOrbit 1.0 — Production GKE Cluster & Node Pool Provisioner (Task 188)
#
# Automates the creation of a hardened, regional Google Kubernetes Engine (GKE)
# cluster equipped with Workload Identity, Shielded GKE nodes, VPC-native IP
# allocation, and dedicated compute-optimized node pools for the Temporal engine.
#
# Usage:
#   bash scripts/provision-gke.sh [--project-id ID] [--region REGION] [--dry-run]
# ==============================================================================

set -euo pipefail

# Configuration with reasonable defaults
PROJECT_ID="${PROJECT_ID:-devorbit-prod}"
REGION="${REGION:-us-central1}"
CLUSTER_NAME="${CLUSTER_NAME:-devorbit-prod-gke}"
NETWORK_NAME="${NETWORK_NAME:-devorbit-vpc}"
SUBNET_NAME="${SUBNET_NAME:-devorbit-k8s-subnet}"
DRY_RUN="${DRY_RUN:-false}"

# Node pool specifications
WEB_POOL_NAME="web-pool"
WEB_MACHINE_TYPE="e2-standard-4"
WEB_MIN_NODES=1
WEB_MAX_NODES=4

WORKER_POOL_NAME="temporal-worker-pool"
WORKER_MACHINE_TYPE="c2-standard-4" # Compute-optimized for code execution sandboxes
WORKER_MIN_NODES=1
WORKER_MAX_NODES=10

# Parse CLI flags
while [[ $# -gt 0 ]]; do
  case "$1" in
    --project-id)
      PROJECT_ID="$2"
      shift 2
      ;;
    --region)
      REGION="$2"
      shift 2
      ;;
    --cluster-name)
      CLUSTER_NAME="$2"
      shift 2
      ;;
    --dry-run)
      DRY_RUN="true"
      shift
      ;;
    -h|--help)
      echo "Usage: $0 [--project-id ID] [--region REGION] [--cluster-name NAME] [--dry-run]"
      exit 0
      ;;
    *)
      echo "Unknown argument: $1"
      exit 1
      ;;
  esac
done

echo "========================================================================"
echo "🚀 DevOrbit GKE Cluster Provisioner (Task 188)"
echo "   Project:       $PROJECT_ID"
echo "   Region:        $REGION"
echo "   Cluster:       $CLUSTER_NAME"
echo "   Dry Run Mode:  $DRY_RUN"
echo "========================================================================"

execute_or_print() {
  if [ "$DRY_RUN" = "true" ]; then
    echo "[DRY-RUN] $*"
  else
    echo ">> Running: $*"
    "$@"
  fi
}

# 1. Verify gcloud CLI availability
if ! command -v gcloud &> /dev/null; then
  echo "❌ Error: 'gcloud' CLI is required but not installed." >&2
  if [ "$DRY_RUN" = "true" ]; then
    echo "ℹ️ Continuing dry-run output..."
  else
    exit 1
  fi
fi

# 2. Check if cluster already exists
CLUSTER_EXISTS="false"
if [ "$DRY_RUN" != "true" ]; then
  if gcloud container clusters describe "$CLUSTER_NAME" --region="$REGION" --project="$PROJECT_ID" &> /dev/null; then
    CLUSTER_EXISTS="true"
    echo "ℹ️ Cluster '$CLUSTER_NAME' already exists in region '$REGION'."
  fi
fi

# 3. Create GKE Cluster if not already created
if [ "$CLUSTER_EXISTS" = "false" ]; then
  echo "📦 Provisioning regional GKE cluster: $CLUSTER_NAME..."
  execute_or_print gcloud container clusters create "$CLUSTER_NAME" \
    --project="$PROJECT_ID" \
    --region="$REGION" \
    --num-nodes=1 \
    --enable-ip-alias \
    --enable-shielded-nodes \
    --workload-pool="${PROJECT_ID}.svc.id.goog" \
    --enable-private-nodes \
    --master-ipv4-cidr="172.16.0.0/28" \
    --release-channel="regular" \
    --addons="HorizontalPodAutoscaling,HttpLoadBalancing,GcePersistentDiskCsiDriver" \
    --network="$NETWORK_NAME" \
    --subnetwork="$SUBNET_NAME" \
    --enable-network-policy \
    --no-enable-basic-auth \
    --no-issue-client-certificate
fi

# 4. Provision Web Node Pool (Next.js tier)
echo "🌐 Configuring Web Node Pool ($WEB_POOL_NAME)..."
execute_or_print gcloud container node-pools create "$WEB_POOL_NAME" \
  --project="$PROJECT_ID" \
  --cluster="$CLUSTER_NAME" \
  --region="$REGION" \
  --machine-type="$WEB_MACHINE_TYPE" \
  --num-nodes="$WEB_MIN_NODES" \
  --enable-autoscaling \
  --min-nodes="$WEB_MIN_NODES" \
  --max-nodes="$WEB_MAX_NODES" \
  --enable-autorepair \
  --enable-autoupgrade \
  --workload-metadata="GKE_METADATA" \
  --node-labels="role=web,tier=frontend,environment=production" \
  --scopes="https://www.googleapis.com/auth/cloud-platform,https://www.googleapis.com/auth/logging.write,https://www.googleapis.com/auth/monitoring" \
  --disk-size="50GB" \
  --disk-type="pd-standard"

# 5. Provision Compute-Optimized Temporal Worker Pool
echo "⚡ Configuring Compute-Optimized Temporal Worker Node Pool ($WORKER_POOL_NAME)..."
execute_or_print gcloud container node-pools create "$WORKER_POOL_NAME" \
  --project="$PROJECT_ID" \
  --cluster="$CLUSTER_NAME" \
  --region="$REGION" \
  --machine-type="$WORKER_MACHINE_TYPE" \
  --num-nodes="$WORKER_MIN_NODES" \
  --enable-autoscaling \
  --min-nodes="$WORKER_MIN_NODES" \
  --max-nodes="$WORKER_MAX_NODES" \
  --enable-autorepair \
  --enable-autoupgrade \
  --workload-metadata="GKE_METADATA" \
  --node-labels="role=temporal-worker,workload=temporal,cloud.google.com/gke-nodepool=temporal-worker-pool" \
  --scopes="https://www.googleapis.com/auth/cloud-platform,https://www.googleapis.com/auth/logging.write,https://www.googleapis.com/auth/monitoring" \
  --disk-size="100GB" \
  --disk-type="pd-ssd"

# 6. Reserve Global Static IP for Ingress HTTP Load Balancer
echo "🌍 Reserving external static IP for Ingress..."
execute_or_print gcloud compute addresses create "devorbit-prod-ip" \
  --global \
  --project="$PROJECT_ID" \
  --description="Reserved static IP for DevOrbit production GKE Ingress" || true

# 7. Fetch Kubernetes credentials
echo "🔑 Updating local kubeconfig..."
execute_or_print gcloud container clusters get-credentials "$CLUSTER_NAME" \
  --region="$REGION" \
  --project="$PROJECT_ID"

echo "✅ GKE cluster and node pools successfully configured!"
