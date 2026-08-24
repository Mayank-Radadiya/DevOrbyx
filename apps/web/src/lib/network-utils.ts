import ipaddr, { type IPv4, type IPv6 } from "ipaddr.js";

type IpAddr = IPv4 | IPv6;

/**
 * Validates CIDR notation for both address families, e.g. "192.168.1.0/24"
 * or "2001:db8::/64".
 */
export function isValidCidr(cidr: string): boolean {
  try {
    ipaddr.parseCIDR(cidr);
    return true;
  } catch {
    return false;
  }
}

/**
 * Bridges cross-family comparisons: an IPv4-mapped IPv6 address
 * ("::ffff:192.168.1.50") is normalized to plain IPv4 so it can be matched
 * against IPv4 rules (and vice versa). Genuine IPv6 addresses pass through.
 */
function normalizeToV4IfMapped(addr: IpAddr): IpAddr {
  if (addr.kind() === "ipv6") {
    try {
      return (addr as IPv6).toIPv4Address();
    } catch {
      return addr;
    }
  }
  return addr;
}

export function ipMatchesCidr(ip: string, cidr: string): boolean {
  try {
    const parsed = normalizeToV4IfMapped(ipaddr.parse(ip.trim()));
    const [rangeRaw, bits] = ipaddr.parseCIDR(cidr.trim());
    const range = normalizeToV4IfMapped(rangeRaw);
    if (parsed.kind() !== range.kind()) return false;
    return parsed.match([range as never, bits]);
  } catch {
    return false;
  }
}

export function isIpInAllowlist(ip: string, cidrs: string[]): boolean {
  return cidrs.some((cidr) => ipMatchesCidr(ip, cidr));
}

/** Returns the org slug for /dashboard/{slug}/* paths, else null. */
export function extractDashboardSlug(pathname: string): string | null {
  const match = pathname.match(/^\/dashboard\/([^/]+)(?:\/|$)/);
  return match ? decodeURIComponent(match[1]) : null;
}

/** Returns the orgId for /api/orgs/{orgId}/* paths, else null. */
export function extractApiOrgId(pathname: string): string | null {
  const match = pathname.match(/^\/api\/orgs\/([^/]+)(?:\/|$)/);
  return match ? match[1] : null;
}
