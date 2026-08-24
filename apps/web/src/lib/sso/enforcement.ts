import { APIError } from "better-auth/api";
import { isSsoEnforcedForEmail } from "./connections";

export const SSO_REQUIRED_MESSAGE =
  "Your organization requires single sign-on (SSO). Sign in with your company identity provider instead of GitHub.";

/**
 * Blocks standard logins for users whose email domain has an active
 * SSO connection with `enforceSso` enabled. Thrown errors surface as a 403
 * on the sign-in flow.
 */
export async function assertSsoNotEnforced(email: string): Promise<void> {
  if (await isSsoEnforcedForEmail(email)) {
    throw new APIError("FORBIDDEN", { message: SSO_REQUIRED_MESSAGE });
  }
}
