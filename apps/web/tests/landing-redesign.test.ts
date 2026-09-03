import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { Reveal } from "../src/components/landing/reveal";
import { SmoothScroll } from "../src/components/landing/smooth-scroll";

describe("landing foundation", () => {
  it("Reveal renders children", () => {
    const html = renderToString(React.createElement(Reveal, null, "hello"));
    expect(html).toContain("hello");
  });
  it("SmoothScroll renders children", () => {
    const html = renderToString(React.createElement(SmoothScroll, null, "body"));
    expect(html).toContain("body");
  });
});
