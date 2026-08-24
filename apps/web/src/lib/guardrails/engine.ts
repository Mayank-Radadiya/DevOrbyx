/**
 * Guardrail Engine facade (Task 60/94/125).
 * Evaluates rules, logs violations, and triggers owner/maintainer notifications.
 */

export {
  logGuardrailViolation,
  logGuardrailViolations,
  redactSensitivePatterns,
  normalizeSeverity,
  type LogGuardrailViolationInput,
} from "@/lib/security/guardrail-logger";

export { notifyGuardrailViolation, type NotifyGuardrailViolationInput } from "@/lib/notifications";
