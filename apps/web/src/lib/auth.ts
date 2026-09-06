import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db, users, sessions, accounts, verifications } from "@/db";
import { assertSsoNotEnforced } from "@/lib/sso/enforcement";

/**
 * Better Auth Core Configuration
 *
 * Configures the Drizzle ORM PostgreSQL adapter with schema mapping to our
 * existing users table and handles GitHub OAuth profile synchronization.
 */
export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: users,
      session: sessions,
      account: accounts,
      verification: verifications,
    },
  }),
  advanced: {
    database: {
      generateId: () => crypto.randomUUID(),
    },
  },
  user: {
    fields: {
      name: "githubUsername",
      image: "avatarUrl",
      emailVerified: "emailVerified",
    },
    additionalFields: {
      githubId: {
        type: "string",
        required: true,
      },
      isSuperAdmin: {
        type: "boolean",
        required: false,
        defaultValue: false,
      },
      tosAcceptedAt: {
        type: "date",
        required: false,
      },
      privacyAcceptedAt: {
        type: "date",
        required: false,
      },
      legalDocumentVersion: {
        type: "string",
        required: false,
      },
    },
  },
  socialProviders: {
    github: {
      clientId: process.env.GITHUB_CLIENT_ID || "",
      clientSecret: process.env.GITHUB_CLIENT_SECRET || "",
      mapProfileToUser: async (profile) => {
        // GitHub users can hide public emails; fallback to verified/noreply format
        const email =
          profile.email || `${profile.id}+${profile.login || "user"}@users.noreply.github.com`;

        // Domain enforcement: block GitHub logins for orgs that require SSO
        await assertSsoNotEnforced(email);

        return {
          email,
          name: profile.login || profile.name || `user-${profile.id}`,
          image: profile.avatar_url || undefined,
          githubUsername: profile.login || profile.name || `user-${profile.id}`,
          avatarUrl: profile.avatar_url || undefined,
          githubId: String(profile.id),
          emailVerified: true,
        };
      },
    },
  },
  secret: process.env.BETTER_AUTH_SECRET || process.env.AUTH_SECRET,
  baseURL:
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.BETTER_AUTH_URL ||
    (process.env.NODE_ENV === "production" ? "https://app.devorbit.io" : "http://localhost:3000"),
});

export type Auth = typeof auth;

export * from "./auth-utils";
export * from "./pat";
