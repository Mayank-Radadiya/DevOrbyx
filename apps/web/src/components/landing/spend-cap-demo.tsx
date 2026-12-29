"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { SpendCapMeter } from "@/components/redesign/spend-cap-meter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

const settled = 420;
const cap = 500;

/** Shows how a simulated charge stops at the cap and leaves the rest unspent. */
export function SpendCapDemo() {
  const [atCap, setAtCap] = useState(false);
  const fill = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const meterFill = fill.current;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!atCap || !meterFill?.animate || reducedMotion.matches) return;

    const styles = getComputedStyle(meterFill);
    const animation = meterFill.animate(
      [{ transform: `scaleX(${settled / cap})` }, { transform: "scaleX(1)" }],
      {
        duration: Number.parseFloat(styles.getPropertyValue("--dur-slow")),
        easing: styles.getPropertyValue("--ease-out-cubic").trim(),
      }
    );
    const cancel = () => animation.cancel();

    reducedMotion.addEventListener("change", cancel);
    return () => {
      reducedMotion.removeEventListener("change", cancel);
      cancel();
    };
  }, [atCap]);

  return (
    <Card className="min-w-0 space-y-4 bg-panel p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-section font-medium tracking-tight">Enforce a monthly spend cap</h3>
        <Badge variant="secondary">Simulated charge</Badge>
      </div>
      <p className="text-ui text-text-muted">
        This workspace has spent $420.00 of its $500.00 monthly cap. Try a $90.00 charge.
      </p>
      <SpendCapMeter
        spent={atCap ? cap : settled}
        cap={cap}
        label="December spend"
        fillRef={fill}
      />
      <div className="space-y-2">
        <Button variant="outline" onClick={() => setAtCap(!atCap)} className="min-h-(--target)">
          {atCap ? "Reset example" : "Apply charge"}
        </Button>
        <p role="status" className="min-h-5 text-caption font-medium text-danger tabular-nums">
          {atCap ? "Cap reached · $10.00 refused" : ""}
        </p>
      </div>
    </Card>
  );
}
