import { describe, expect, it } from "bun:test";
import { getLocalRedirectPath } from "../src/lib/utils/url";

describe("getLocalRedirectPath", () => {
  it.each([
    ["HTTPS URL", "https://example.invalid/"],
    ["HTTP URL", "http://example.invalid/"],
    ["network-path reference", "//example.invalid"],
    ["backslash after the leading slash", "/\\example.invalid"],
    ["script scheme", "javascript:void(0)"],
    ["data scheme", "data:text/plain,example"],
    ["encoded leading slashes", "%2F%2Fexample.invalid"],
    ["encoded slash after the leading slash", "/%2fexample.invalid"],
    ["encoded backslash after the leading slash", "/%5Cexample.invalid"],
    ["repeatedly encoded path delimiter", "/%252Fexample.invalid"],
    ["leading whitespace", " /dashboard"],
    ["trailing whitespace", "/dashboard "],
    ["embedded tab", "/dash\tboard"],
    ["embedded control character", "/dash\u0000board"],
    ["encoded control character in the path", "/dash%00board"],
    ["normalized path with two leading slashes", "/dashboard/..//settings"],
    ["path without a leading slash", "dashboard"],
    ["empty value", ""],
    ["missing value", null],
  ])("rejects a destination with %s", (_description, path) => {
    expect(getLocalRedirectPath(path)).toBeNull();
  });

  it.each([
    "/",
    "/dashboard/acme?tab=repos",
    "/dashboard/acme?tab=repos#recent",
    "/dashboard?q=two%20words",
    "/dashboard?repo=https://example.invalid/acme/project",
    "/dashboard/acme%20team",
    "/api/github/callback?installation_id=123&state=example",
  ])("preserves the local path %s", (path) => {
    expect(getLocalRedirectPath(path)).toBe(path);
  });
});
