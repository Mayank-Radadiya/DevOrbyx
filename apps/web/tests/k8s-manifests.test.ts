import { describe, it, expect } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import yaml from "yaml";

describe("Kubernetes Infrastructure Manifests (Task 188)", () => {
  const k8sDir = path.resolve(import.meta.dir, "../../../k8s");

  const loadYaml = (relativePath: string): any => {
    const fullPath = path.join(k8sDir, relativePath);
    expect(fs.existsSync(fullPath)).toBe(true);
    const content = fs.readFileSync(fullPath, "utf8");
    return yaml.parse(content);
  };

  describe("Web Tier Deployment (k8s/web-deployment.yaml)", () => {
    const webDeploy = loadYaml("web-deployment.yaml");

    it("has valid metadata and replicas", () => {
      expect(webDeploy.apiVersion).toBe("apps/v1");
      expect(webDeploy.kind).toBe("Deployment");
      expect(webDeploy.metadata.name).toBe("devorbit-web");
      expect(webDeploy.metadata.namespace).toBe("devorbit-production");
      expect(webDeploy.spec.replicas).toBe(3);
    });

    it("enforces zero-downtime rolling update strategy", () => {
      expect(webDeploy.spec.strategy.type).toBe("RollingUpdate");
      expect(webDeploy.spec.strategy.rollingUpdate.maxSurge).toBe("25%");
      expect(webDeploy.spec.strategy.rollingUpdate.maxUnavailable).toBe(0);
    });

    it("specifies CPU and memory requests and limits for bin-packing", () => {
      const container = webDeploy.spec.template.spec.containers.find(
        (c: any) => c.name === "devorbit-web"
      );
      expect(container).toBeDefined();
      expect(container.resources.requests.cpu).toBe("250m");
      expect(container.resources.requests.memory).toBe("512Mi");
      expect(container.resources.limits.cpu).toBe("1000m");
      expect(container.resources.limits.memory).toBe("1Gi");
    });

    it("configures liveness and readiness probes against /api/health", () => {
      const container = webDeploy.spec.template.spec.containers.find(
        (c: any) => c.name === "devorbit-web"
      );
      expect(container.livenessProbe.httpGet.path).toBe("/api/health");
      expect(container.livenessProbe.httpGet.port).toBe("http");
      expect(container.readinessProbe.httpGet.path).toBe("/api/health");
      expect(container.readinessProbe.httpGet.port).toBe("http");
    });

    it("integrates Vault init-container pattern for secure runtime secret injection", () => {
      const initContainers = webDeploy.spec.template.spec.initContainers;
      expect(Array.isArray(initContainers)).toBe(true);
      const vaultInit = initContainers.find((ic: any) => ic.name === "vault-secrets-init");
      expect(vaultInit).toBeDefined();
      expect(vaultInit.image).toContain("vault");
      expect(vaultInit.volumeMounts.some((vm: any) => vm.mountPath === "/vault/secrets")).toBe(
        true
      );
    });

    it("runs as non-root user", () => {
      const securityContext = webDeploy.spec.template.spec.securityContext;
      expect(securityContext.runAsNonRoot).toBe(true);
      expect(securityContext.runAsUser).toBe(1001);
    });
  });

  describe("Temporal Worker Deployment (k8s/worker-deployment.yaml)", () => {
    const workerDeploy = loadYaml("worker-deployment.yaml");

    it("has valid metadata and replicas", () => {
      expect(workerDeploy.apiVersion).toBe("apps/v1");
      expect(workerDeploy.kind).toBe("Deployment");
      expect(workerDeploy.metadata.name).toBe("devorbit-worker");
      expect(workerDeploy.metadata.namespace).toBe("devorbit-production");
      expect(workerDeploy.spec.replicas).toBe(3);
    });

    it("CRITICAL: enforces 15m terminationGracePeriodSeconds (900s) for execution draining", () => {
      expect(workerDeploy.spec.template.spec.terminationGracePeriodSeconds).toBe(900);
    });

    it("configures compute-optimized node affinity and selector for Temporal workloads", () => {
      expect(workerDeploy.spec.template.spec.nodeSelector.role).toBe("temporal-worker");
      const nodeAffinity = workerDeploy.spec.template.spec.affinity.nodeAffinity;
      expect(nodeAffinity).toBeDefined();
      const terms = nodeAffinity.preferredDuringSchedulingIgnoredDuringExecution;
      expect(terms[0].preference.matchExpressions[0].values).toContain("temporal-worker-pool");
    });

    it("specifies CPU and memory limits tailored to sandbox execution", () => {
      const container = workerDeploy.spec.template.spec.containers.find(
        (c: any) => c.name === "devorbit-worker"
      );
      expect(container).toBeDefined();
      expect(container.resources.requests.cpu).toBe("500m");
      expect(container.resources.requests.memory).toBe("1Gi");
      expect(container.resources.limits.cpu).toBe("2000m");
      expect(container.resources.limits.memory).toBe("4Gi");
    });

    it("integrates Vault init-container pattern for worker credentials", () => {
      const initContainers = workerDeploy.spec.template.spec.initContainers;
      expect(Array.isArray(initContainers)).toBe(true);
      const vaultInit = initContainers.find((ic: any) => ic.name === "vault-secrets-init");
      expect(vaultInit).toBeDefined();
    });

    it("defines HTTP liveness and readiness probes on the worker health port", () => {
      const container = workerDeploy.spec.template.spec.containers.find(
        (c: { name: string }) => c.name === "devorbit-worker"
      );
      const healthPort = container.ports.find((port: { name: string }) => port.name === "health");
      expect(healthPort?.containerPort).toBe(8080);
      expect(container.livenessProbe.httpGet).toEqual({ path: "/health/live", port: "health" });
      expect(container.livenessProbe).not.toHaveProperty("exec");
      expect(container.readinessProbe.httpGet).toEqual({ path: "/health/ready", port: "health" });
      expect(container.readinessProbe).not.toHaveProperty("exec");
    });
  });

  describe("Horizontal Pod Autoscalers (HPA)", () => {
    const workerHpa = loadYaml("hpa-worker.yaml");
    const webHpa = loadYaml("hpa-web.yaml");

    it("scales worker deployment up to 30 pods with 70% CPU threshold", () => {
      expect(workerHpa.apiVersion).toBe("autoscaling/v2");
      expect(workerHpa.kind).toBe("HorizontalPodAutoscaler");
      expect(workerHpa.spec.scaleTargetRef.name).toBe("devorbit-worker");
      expect(workerHpa.spec.minReplicas).toBe(3);
      expect(workerHpa.spec.maxReplicas).toBe(30);

      const cpuMetric = workerHpa.spec.metrics.find(
        (m: any) => m.type === "Resource" && m.resource.name === "cpu"
      );
      expect(cpuMetric).toBeDefined();
      expect(cpuMetric.resource.target.averageUtilization).toBe(70);
    });

    it("scales worker deployment on Temporal queue depth metric", () => {
      const externalMetric = workerHpa.spec.metrics.find((m: any) => m.type === "External");
      expect(externalMetric).toBeDefined();
      expect(externalMetric.external.metric.name).toBe("temporal_queue_depth");
    });

    it("enforces scale-down stabilization window of 300s for worker pod preservation", () => {
      expect(workerHpa.spec.behavior.scaleDown.stabilizationWindowSeconds).toBe(300);
    });

    it("scales web deployment on CPU and memory utilization", () => {
      expect(webHpa.spec.scaleTargetRef.name).toBe("devorbit-web");
      expect(webHpa.spec.minReplicas).toBe(3);
      expect(webHpa.spec.maxReplicas).toBe(20);

      const cpu = webHpa.spec.metrics.find(
        (m: any) => m.type === "Resource" && m.resource.name === "cpu"
      );
      expect(cpu.resource.target.averageUtilization).toBe(75);

      const mem = webHpa.spec.metrics.find(
        (m: any) => m.type === "Resource" && m.resource.name === "memory"
      );
      expect(mem.resource.target.averageUtilization).toBe(80);
    });
  });

  describe("Ingress and Services", () => {
    const ingress = loadYaml("ingress.yaml");
    const webService = loadYaml("web-service.yaml");
    const workerService = loadYaml("worker-service.yaml");

    it("routes external traffic via GKE Ingress to devorbit-web port 80", () => {
      expect(ingress.kind).toBe("Ingress");
      expect(ingress.metadata.annotations["kubernetes.io/ingress.class"]).toBe("gce");
      expect(ingress.spec.rules[0].http.paths[0].backend.service.name).toBe("devorbit-web");
      expect(ingress.spec.rules[0].http.paths[0].backend.service.port.number).toBe(80);
    });

    it("configures web service with GKE Container-Native Load Balancing (NEG)", () => {
      expect(webService.kind).toBe("Service");
      expect(webService.metadata.annotations["cloud.google.com/neg"]).toBe('{"ingress": true}');
      expect(webService.spec.ports[0].port).toBe(80);
      expect(webService.spec.ports[0].targetPort).toBe(3000);
    });

    it("configures worker headless service for metrics scraping", () => {
      expect(workerService.kind).toBe("Service");
      expect(workerService.spec.clusterIP).toBe("None");
      expect(workerService.spec.ports[0].port).toBe(9090);
    });
  });

  describe("Directory Parity (/k8s/deployments and /k8s/services)", () => {
    it("mirrors deployment manifests in /k8s/deployments/", () => {
      const webDep = loadYaml("deployments/web-deployment.yaml");
      const workerDep = loadYaml("deployments/worker-deployment.yaml");
      expect(webDep.metadata.name).toBe("devorbit-web");
      expect(workerDep.metadata.name).toBe("devorbit-worker");
      expect(workerDep.spec.template.spec.terminationGracePeriodSeconds).toBe(900);
    });

    it("mirrors service manifests in /k8s/services/", () => {
      const webSvc = loadYaml("services/web-service.yaml");
      const workerSvc = loadYaml("services/worker-service.yaml");
      expect(webSvc.metadata.name).toBe("devorbit-web");
      expect(workerSvc.metadata.name).toBe("devorbit-worker");
    });
  });
});
