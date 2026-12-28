import { describe, expect, it } from "bun:test";
import fs from "fs";
import path from "path";
import yaml from "yaml";

describe("Task 100: OpenAPI 3.0 Specification Validation (/apps/web/public/openapi.yaml)", () => {
  const specPath = path.resolve(__dirname, "../public/openapi.yaml");

  it("ensures public/openapi.yaml exists and is readable", () => {
    expect(fs.existsSync(specPath)).toBe(true);
    const stat = fs.statSync(specPath);
    expect(stat.size).toBeGreaterThan(500);
  });

  it("The Spec Validation Test: parses openapi.yaml without structural YAML errors", () => {
    const rawContent = fs.readFileSync(specPath, "utf-8");
    const parsed = yaml.parse(rawContent);

    expect(parsed).toBeDefined();
    expect(typeof parsed).toBe("object");
  });

  it("validates OpenAPI 3.0 specification metadata", () => {
    const rawContent = fs.readFileSync(specPath, "utf-8");
    const doc = yaml.parse(rawContent);

    // 1. OpenAPI Version
    expect(doc.openapi).toMatch(/^3\.0\.\d+$/);

    // 2. Info Block
    expect(doc.info).toBeDefined();
    expect(doc.info.title).toContain("DevOrbyx");
    expect(doc.info.version).toBeDefined();
    expect(doc.info.description).toContain("Personal Access Token");
    expect(doc.info.description).toContain("do_pat_");
    expect(doc.info.description).toContain("Authorization: Bearer");
  });

  it("validates Global Security Schemes and Bearer PAT configuration", () => {
    const rawContent = fs.readFileSync(specPath, "utf-8");
    const doc = yaml.parse(rawContent);

    // Global security requirement
    expect(doc.security).toBeDefined();
    expect(Array.isArray(doc.security)).toBe(true);
    const hasBearerAuth = doc.security.some((s: Record<string, unknown>) => "BearerAuth" in s);
    expect(hasBearerAuth).toBe(true);

    // Component Security Schemes
    const securitySchemes = doc.components?.securitySchemes;
    expect(securitySchemes).toBeDefined();
    expect(securitySchemes.BearerAuth).toBeDefined();
    expect(securitySchemes.BearerAuth.type).toBe("http");
    expect(securitySchemes.BearerAuth.scheme).toBe("bearer");
    expect(securitySchemes.BearerAuth.description).toContain("do_pat_");
  });

  it("validates Core Endpoint 1: GET /api/orgs/{orgId}/repos", () => {
    const rawContent = fs.readFileSync(specPath, "utf-8");
    const doc = yaml.parse(rawContent);

    const reposEndpoint = doc.paths["/api/orgs/{orgId}/repos"];
    expect(reposEndpoint).toBeDefined();
    expect(reposEndpoint.get).toBeDefined();

    const getOp = reposEndpoint.get;
    expect(getOp.tags).toContain("Repositories");
    expect(getOp.summary).toBeDefined();
    expect(getOp.description).toContain("viewer");

    // Path parameter: orgId
    const orgIdParam = getOp.parameters.find(
      (p: { name: string; in: string }) => p.name === "orgId" && p.in === "path"
    );
    expect(orgIdParam).toBeDefined();
    expect(orgIdParam.required).toBe(true);
    expect(orgIdParam.schema.type).toBe("string");
    expect(orgIdParam.schema.format).toBe("uuid");

    // Responses
    expect(getOp.responses["200"]).toBeDefined();
    expect(getOp.responses["401"]).toBeDefined();
    expect(getOp.responses["403"]).toBeDefined();
    expect(getOp.responses["500"]).toBeDefined();

    const jsonSchema200 = getOp.responses["200"].content["application/json"].schema;
    expect(jsonSchema200.type).toBe("array");
    expect(jsonSchema200.items.$ref).toBe("#/components/schemas/Repository");
  });

  it("validates Core Endpoint 2: GET /api/orgs/{orgId}/audit-logs", () => {
    const rawContent = fs.readFileSync(specPath, "utf-8");
    const doc = yaml.parse(rawContent);

    const auditEndpoint = doc.paths["/api/orgs/{orgId}/audit-logs"];
    expect(auditEndpoint).toBeDefined();
    expect(auditEndpoint.get).toBeDefined();

    const getOp = auditEndpoint.get;
    expect(getOp.tags).toContain("Audit Logs");
    expect(getOp.summary).toBeDefined();
    expect(getOp.description).toContain("maintainer");

    // Path parameter: orgId
    const orgIdParam = getOp.parameters.find(
      (p: { name: string; in: string }) => p.name === "orgId" && p.in === "path"
    );
    expect(orgIdParam).toBeDefined();
    expect(orgIdParam.required).toBe(true);

    // Query parameters: limit, offset, page, action, targetType
    const paramNames = getOp.parameters.map((p: { name: string }) => p.name);
    expect(paramNames).toContain("limit");
    expect(paramNames).toContain("offset");
    expect(paramNames).toContain("page");
    expect(paramNames).toContain("action");
    expect(paramNames).toContain("targetType");

    // Responses
    expect(getOp.responses["200"]).toBeDefined();
    expect(getOp.responses["400"]).toBeDefined();
    expect(getOp.responses["401"]).toBeDefined();
    expect(getOp.responses["403"]).toBeDefined();

    const jsonSchema200 = getOp.responses["200"].content["application/json"].schema;
    expect(jsonSchema200.$ref).toBe("#/components/schemas/AuditLogsResponse");
  });

  it("validates Core Endpoint 3: GET /api/orgs/{orgId}/ai-actions", () => {
    const rawContent = fs.readFileSync(specPath, "utf-8");
    const doc = yaml.parse(rawContent);

    const aiEndpoint = doc.paths["/api/orgs/{orgId}/ai-actions"];
    expect(aiEndpoint).toBeDefined();
    expect(aiEndpoint.get).toBeDefined();

    const getOp = aiEndpoint.get;
    expect(getOp.tags).toContain("AI Actions");
    expect(getOp.summary).toBeDefined();
    expect(getOp.description).toContain("viewer");

    // Path parameter: orgId
    const orgIdParam = getOp.parameters.find(
      (p: { name: string; in: string }) => p.name === "orgId" && p.in === "path"
    );
    expect(orgIdParam).toBeDefined();
    expect(orgIdParam.required).toBe(true);

    // Query parameters: limit, offset, repoId, actionType
    const paramNames = getOp.parameters.map((p: { name: string }) => p.name);
    expect(paramNames).toContain("limit");
    expect(paramNames).toContain("offset");
    expect(paramNames).toContain("repoId");
    expect(paramNames).toContain("actionType");

    // Responses
    expect(getOp.responses["200"]).toBeDefined();
    expect(getOp.responses["400"]).toBeDefined();
    expect(getOp.responses["401"]).toBeDefined();
    expect(getOp.responses["403"]).toBeDefined();

    const jsonSchema200 = getOp.responses["200"].content["application/json"].schema;
    expect(jsonSchema200.$ref).toBe("#/components/schemas/AiActionsResponse");
  });

  it("validates Personal Access Tokens endpoints (/api/user/tokens)", () => {
    const rawContent = fs.readFileSync(specPath, "utf-8");
    const doc = yaml.parse(rawContent);

    // GET /api/user/tokens
    expect(doc.paths["/api/user/tokens"]?.get).toBeDefined();
    expect(doc.paths["/api/user/tokens"].get.tags).toContain("Personal Access Tokens");

    // POST /api/user/tokens
    expect(doc.paths["/api/user/tokens"]?.post).toBeDefined();
    expect(doc.paths["/api/user/tokens"].post.requestBody).toBeDefined();
    expect(doc.paths["/api/user/tokens"].post.responses["201"]).toBeDefined();

    // DELETE /api/user/tokens/{tokenId}
    expect(doc.paths["/api/user/tokens/{tokenId}"]?.delete).toBeDefined();
  });

  it("The Reference Integrity Test: verifies all $ref pointers resolve to existing components", () => {
    const rawContent = fs.readFileSync(specPath, "utf-8");
    const doc = yaml.parse(rawContent);

    const refRegex = /"\$ref":\s*"([^"]+)"/g;
    const jsonStr = JSON.stringify(doc);
    let match;

    const allRefs: string[] = [];
    while ((match = refRegex.exec(jsonStr)) !== null) {
      allRefs.push(match[1]);
    }

    expect(allRefs.length).toBeGreaterThan(0);

    for (const ref of allRefs) {
      expect(ref.startsWith("#/components/")).toBe(true);
      const parts = ref.replace("#/", "").split("/");
      let current: any = doc;
      for (const part of parts) {
        current = current?.[part];
      }
      expect(current).toBeDefined();
    }
  });
});
