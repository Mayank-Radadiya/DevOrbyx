/** Uses UTC calendar days for the default ledger export range. */
export function defaultAuditExportRange(now = new Date()) {
  const from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  return { from: from.toISOString().slice(0, 10), to: now.toISOString().slice(0, 10) };
}
