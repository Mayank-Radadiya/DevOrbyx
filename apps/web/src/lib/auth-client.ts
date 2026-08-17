import { createAuthClient } from "better-auth/react";

/**
 * Better Auth React Client Setup
 *
 * Provides client-side hooks and methods for authentication (signIn, signOut, useSession).
 */
export const authClient = createAuthClient({
  baseURL: process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
});

export const { signIn, signOut, useSession, getSession } = authClient;
