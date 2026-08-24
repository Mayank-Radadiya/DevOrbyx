import { describe, expect, it } from "bun:test";
import {
  extractApiOrgId,
  extractDashboardSlug,
  ipMatchesCidr,
  isIpInAllowlist,
  isValidCidr,
} from "../src/lib/network-utils";

describe("Task 119: CIDR evaluation", () => {
  const allowlist = ["192.168.1.0/24", "10.0.0.5/32"];

  it("allows IPs inside listed blocks (spec matrix)", () => {
    expect(isIpInAllowlist("192.168.1.50", allowlist)).toBe(true);
    expect(isIpInAllowlist("10.0.0.5", allowlist)).toBe(true);
    expect(isIpInAllowlist("192.168.2.50", allowlist)).toBe(false);
  });

  it("respects prefix length boundaries", () => {
    expect(ipMatchesCidr("192.168.1.0", "192.168.1.0/24")).toBe(true);
    expect(ipMatchesCidr("192.168.1.255", "192.168.1.0/24")).toBe(true);
    expect(ipMatchesCidr("192.168.0.255", "192.168.1.0/24")).toBe(false);
    expect(ipMatchesCidr("10.0.0.6", "10.0.0.5/32")).toBe(false);
  });

  it("supports IPv6", () => {
    expect(ipMatchesCidr("2001:db8::1", "2001:db8::/64")).toBe(true);
    expect(ipMatchesCidr("2001:db8:0:0:ffff::1", "2001:db8::/64")).toBe(true);
    expect(ipMatchesCidr("2001:db8:1::1", "2001:db8::/64")).toBe(false);
  });

  it("matches IPv4-mapped IPv6 clients against IPv4 rules", () => {
    expect(ipMatchesCidr("::ffff:192.168.1.50", "192.168.1.0/24")).toBe(true);
    expect(ipMatchesCidr("::ffff:192.168.2.50", "192.168.1.0/24")).toBe(false);
  });

  it("rejects malformed input safely", () => {
    expect(isValidCidr("192.168.1.0/24")).toBe(true);
    expect(isValidCidr("2001:db8::/64")).toBe(true);
    expect(isValidCidr("not-a-cidr")).toBe(false);
    expect(isValidCidr("192.168.1.0/33")).toBe(false);
    expect(ipMatchesCidr("garbage", "192.168.1.0/24")).toBe(false);
    expect(isIpInAllowlist("192.168.1.50", [])).toBe(false);
  });
});

describe("Task 119: tenant path extraction", () => {
  it("pulls slug from dashboard paths", () => {
    expect(extractDashboardSlug("/dashboard/acme/settings/security")).toBe("acme");
    expect(extractDashboardSlug("/dashboard/acme")).toBe("acme");
    expect(extractDashboardSlug("/dashboard")).toBeNull();
    expect(extractDashboardSlug("/dashboard/")).toBeNull();
    expect(extractDashboardSlug("/pricing")).toBeNull();
  });

  it("pulls orgId from api paths", () => {
    expect(extractApiOrgId("/api/orgs/123e4567-e89b-12d3-a456-426614174000/webhooks")).toBe(
      "123e4567-e89b-12d3-a456-426614174000"
    );
    expect(extractApiOrgId("/api/user/settings")).toBeNull();
    expect(extractApiOrgId("/api/repos/r1/files")).toBeNull();
  });
});
