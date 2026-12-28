/** Reads a positive integer at invocation time and caps work to a safe maximum. */
export function readCronLimit(raw: string | undefined, fallback: number, maximum: number): number {
  const value = Number(raw?.trim());
  return Number.isSafeInteger(value) && value > 0 ? Math.min(value, maximum) : fallback;
}
