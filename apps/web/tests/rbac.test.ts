import { describe, expect, it, spyOn } from "bun:test";
import { db, type OrgRole } from "../src/db";
import {
  ROLE_HIERARCHY,
  hasRequiredRole,
  isValidUuid,
  getUserOrgRole,
  checkPermission,
} from "../src/lib/rbac";

const ALL_ROLES: OrgRole[] = ["owner", "maintainer", "contributor", "viewer"];

describe("RBAC Hierarchy & Pure Evaluation", () => {
  it("defines strictly descending numeric power weights", () => {
    expect(ROLE_HIERARCHY.owner).toBeGreaterThan(ROLE_HIERARCHY.maintainer);
    expect(ROLE_HIERARCHY.maintainer).toBeGreaterThan(ROLE_HIERARCHY.contributor);
    expect(ROLE_HIERARCHY.contributor).toBeGreaterThan(ROLE_HIERARCHY.viewer);
  });

  describe("The 16-Assertion Permission Matrix Test", () => {
    const expectedMatrix: Record<OrgRole, Record<OrgRole, boolean>> = {
      owner: {
        owner: true,
        maintainer: true,
        contributor: true,
        viewer: true,
      },
      maintainer: {
        owner: false,
        maintainer: true,
        contributor: true,
        viewer: true,
      },
      contributor: {
        owner: false,
        maintainer: false,
        contributor: true,
        viewer: true,
      },
      viewer: {
        owner: false,
        maintainer: false,
        contributor: false,
        viewer: true,
      },
    };

    ALL_ROLES.forEach((currentRole) => {
      ALL_ROLES.forEach((requiredRole) => {
        const expected = expectedMatrix[currentRole][requiredRole];
        it(`evaluates ${currentRole} requiring ${requiredRole} -> ${expected}`, () => {
          expect(hasRequiredRole(currentRole, requiredRole)).toBe(expected);
        });
      });
    });
  });

  it("handles unknown or invalid role strings safely by returning false", () => {
    expect(hasRequiredRole("superadmin" as any, "viewer")).toBe(false);
    expect(hasRequiredRole("viewer", "invalid_role" as any)).toBe(false);
  });
});

describe("UUID Validation Guard", () => {
  it("accepts valid RFC-4122 v4 UUIDs", () => {
    expect(isValidUuid("a0000000-0000-0000-0000-000000000001")).toBe(true);
    expect(isValidUuid("123e4567-e89b-12d3-a456-426614174000")).toBe(true);
    expect(isValidUuid("9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d")).toBe(true);
  });

  it("rejects malformed and non-UUID inputs without throwing", () => {
    expect(isValidUuid("")).toBe(false);
    expect(isValidUuid("not-a-uuid")).toBe(false);
    expect(isValidUuid("12345")).toBe(false);
    expect(isValidUuid("a0000000-0000-0000-0000-00000000000Z")).toBe(false);
    expect(isValidUuid(null as any)).toBe(false);
    expect(isValidUuid(undefined as any)).toBe(false);
    expect(isValidUuid({} as any)).toBe(false);
  });
});

describe("Database Permission Evaluation (checkPermission & getUserOrgRole)", () => {
  const validUserId = "11111111-1111-1111-1111-111111111111";
  const validOrgId = "22222222-2222-2222-2222-222222222222";

  it("gracefully returns false when passed invalid UUIDs without querying DB", async () => {
    expect(await checkPermission("invalid-user-id", validOrgId, "viewer")).toBe(false);
    expect(await checkPermission(validUserId, "invalid-org-id", "viewer")).toBe(false);
    expect(await getUserOrgRole("bad-user", "bad-org")).toBeNull();
  });

  it("returns false for all roles when user has no membership record in the organization", async () => {
    const selectSpy = spyOn(db, "select").mockImplementationOnce(
      () =>
        ({
          from: () => ({
            where: () => ({
              limit: async () => [],
            }),
          }),
        }) as any
    );

    try {
      const result = await checkPermission(validUserId, validOrgId, "viewer");
      expect(result).toBe(false);
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("authorizes an owner accessing a maintainer-level action", async () => {
    const selectSpy = spyOn(db, "select").mockImplementationOnce(
      () =>
        ({
          from: () => ({
            where: () => ({
              limit: async () => [{ orgId: validOrgId, role: "owner" }],
            }),
          }),
        }) as any
    );

    try {
      const isAllowed = await checkPermission(validUserId, validOrgId, "maintainer");
      expect(isAllowed).toBe(true);
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("rejects a viewer attempting a contributor-level action", async () => {
    const selectSpy = spyOn(db, "select").mockImplementationOnce(
      () =>
        ({
          from: () => ({
            where: () => ({
              limit: async () => [{ orgId: validOrgId, role: "viewer" }],
            }),
          }),
        }) as any
    );

    try {
      const isAllowed = await checkPermission(validUserId, validOrgId, "contributor");
      expect(isAllowed).toBe(false);
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("fails closed and returns false if the database throws an error", async () => {
    const selectSpy = spyOn(db, "select").mockImplementation(
      () =>
        ({
          from: () => ({
            where: () => ({
              limit: async () => {
                throw new Error("PostgreSQL connection timeout");
              },
            }),
          }),
        }) as any
    );

    try {
      const isAllowed = await checkPermission(validUserId, validOrgId, "viewer");
      expect(isAllowed).toBe(false);

      const role = await getUserOrgRole(validUserId, validOrgId);
      expect(role).toBeNull();
    } finally {
      selectSpy.mockRestore();
    }
  });
});
