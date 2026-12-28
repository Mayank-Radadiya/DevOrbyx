/** Keeps deferred plot tooltips readable on both workspace palettes. */
export const analyticsTooltipStyle = {
  background: "var(--bg)",
  color: "var(--text)",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius-panel)",
  fontSize: 12,
  fontVariantNumeric: "tabular-nums",
};

/** Uses readable, equal-width figures for both axis labels. */
export const analyticsAxisTick = {
  fontSize: 12,
  fill: "var(--text-muted)",
  style: { fontVariantNumeric: "tabular-nums" },
};
