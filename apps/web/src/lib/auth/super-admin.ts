/**
 * Task 156: canonical super-admin entry point.
 * Single source of truth lives in "@/lib/auth-utils" — this module only
 * re-exports so both import paths (`@/lib/auth/super-admin` and
 * `@/lib/auth-utils`) resolve to the same zero-trust implementation.
 */
export {
  requireSuperAdmin,
  withSuperAdmin,
  checkIsSuperAdmin,
  requireUser,
  withAuth,
  UnauthorizedError,
  ForbiddenError,
  createUnauthorizedResponse,
  createForbiddenResponse,
} from "@/lib/auth-utils";
export type { AuthSessionData, AuthUser, AuthSession } from "@/lib/auth-utils";
