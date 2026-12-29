"use client";

import { useEffect, useState } from "react";
import { installPreviewRuntime, type PreviewRuntimeConfig } from "@/lib/ui-preview/preview-browser-runtime";

/** Exposes readiness after hydration, seeded reads and fixture-specific work settle. */
export function PreviewReady({ config }: { config: PreviewRuntimeConfig }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const dispose = installPreviewRuntime(config);
    let frame = 0;
    let quietFrames = 0;
    const observe = () => {
      const fixture = document.getElementById("preview-fixture");
      const settled = fixture && !fixture.querySelector('[data-preview-pending="true"]') &&
        document.documentElement.dataset.previewReads === "0";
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
