/** Enables inbound intake and outbound authorization email with an explicit opt-in. */
export function isInboundEmailIntakeEnabled(): boolean {
  return process.env.INBOUND_EMAIL_INTAKE_ENABLED === "true";
}
