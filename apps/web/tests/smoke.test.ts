import { describe, expect, it } from "bun:test";
import { cn } from "../src/lib/utils";
import { EASE_OUT, SPRING_PRESS } from "../src/lib/ease";

describe("@devorbyx/web baseline suite", () => {
  it("merges class names correctly with cn()", () => {
    const isHidden = false;
    const isVisible = true;
    const result = cn(
      "text-sm font-medium",
      "text-red-500",
      isHidden && "hidden",
      isVisible && "block",
      null,
      undefined
    );
    expect(result).toContain("text-sm");
    expect(result).toContain("font-medium");
    expect(result).toContain("text-red-500");
    expect(result).toContain("block");
    expect(result).not.toContain("hidden");
  });

  it("exports valid motion tokens", () => {
    expect(EASE_OUT).toHaveLength(4);
    expect(SPRING_PRESS.type).toBe("spring");
    expect(SPRING_PRESS.stiffness).toBeGreaterThan(0);
  });
});
