import { describe, expect, it } from "bun:test";
import { NextRequest } from "next/server";
import { auth } from "../src/lib/auth";
import { authClient, signIn, signOut, useSession } from "../src/lib/auth-client";
import { middleware } from "../src/middleware";

describe("Better Auth Core & Client Integration", () => {
  it("initializes Better Auth server instance with handlers and options", () => {
    expect(auth).toBeDefined();
    expect(auth.handler).toBeDefined();
    expect(auth.api).toBeDefined();
    expect(auth.options).toBeDefined();
    expect(auth.options.user?.fields?.name).toBe("githubUsername");
    expect(auth.options.user?.fields?.image).toBe("avatarUrl");
    expect(auth.options.user?.fields?.emailVerified).toBe("emailVerified");
  });

  it("initializes Better Auth client with React hooks and authentication methods", () => {
    expect(authClient).toBeDefined();
    expect(signIn).toBeDefined();
    expect(signOut).toBeDefined();
    expect(useSession).toBeDefined();
  });
});

describe("Auth Middleware Route Protection", () => {
  it("redirects unauthenticated requests from /dashboard to /sign-in with callbackUrl", async () => {
    const request = new NextRequest("http://localhost:3000/dashboard");
    const response = await middleware(request);

    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toBeDefined();
    expect(location).toContain("/sign-in");
    expect(location).toContain("callbackUrl=%2Fdashboard");
  });

  it("redirects unauthenticated requests from /dashboard/repos/devorbit to /sign-in with callbackUrl", async () => {
    const request = new NextRequest("http://localhost:3000/dashboard/repos/devorbit?view=graph");
    const response = await middleware(request);

    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toContain("/sign-in");
    expect(location).toContain("callbackUrl=%2Fdashboard%2Frepos%2Fdevorbit%3Fview%3Dgraph");
  });

  it("allows authenticated requests with session cookie to access /dashboard", async () => {
    const request = new NextRequest("http://localhost:3000/dashboard", {
      headers: {
        cookie: "better-auth.session_token=valid-test-session-token",
      },
    });
    const response = await middleware(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("redirects authenticated users from /sign-in to /dashboard", async () => {
    const request = new NextRequest("http://localhost:3000/sign-in", {
      headers: {
        cookie: "better-auth.session_token=valid-test-session-token",
      },
    });
    const response = await middleware(request);

    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toBe("http://localhost:3000/dashboard");
  });

  it("allows unauthenticated users to access /sign-in without redirection", async () => {
    const request = new NextRequest("http://localhost:3000/sign-in");
    const response = await middleware(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("allows public root route / to pass through", async () => {
    const request = new NextRequest("http://localhost:3000/");
    const response = await middleware(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });
});
