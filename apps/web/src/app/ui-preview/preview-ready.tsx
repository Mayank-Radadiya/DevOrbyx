"use client";

import { useLayoutEffect, useState } from "react";
import { installPreviewRuntime, type PreviewRuntimeConfig } from "@/lib/ui-preview/preview-browser-runtime";

/** Exposes readiness after hydration, seeded reads and fixture-specific work settle. */
export function PreviewReady({ config }: { config: PreviewRuntimeConfig }) {
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    // Install before the fixture's passive effects issue their first reads.
    const dispose = installPreviewRuntime(config);
    let frame = 0;
    let quietFrames = 0;
    const observe = () => {
      const fixture = document.getElementById("preview-fixture");
      const plots = fixture?.querySelector("[data-preview-chart-count]");
      // Only root plot surfaces count. Recharts also uses SVGs for legend icons.
      const plotsReady = !plots ||
        plots.querySelectorAll(".recharts-wrapper > svg.recharts-surface").length >=
          Number(plots.getAttribute("data-preview-chart-count"));
      const settled = fixture && !fixture.querySelector('[data-preview-pending="true"]') &&
        plotsReady && document.documentElement.dataset.previewReads === "0";
      quietFrames = settled ? quietFrames + 1 : 0;
      if (quietFrames >= 2) setReady(true);
      else frame = requestAnimationFrame(observe);
    };
    frame = requestAnimationFrame(observe);
    return () => {
      cancelAnimationFrame(frame);
      dispose();
    };
  }, [config]);

  return <span hidden data-preview-ready={ready ? "true" : undefined} />;
}
