/** Reads link, anchor and overflow evidence in the same browser evaluation. */
export function inspectPreviewDocument() {
  const root = document.documentElement;
  const scrollWidth = Math.max(root.scrollWidth, document.body.scrollWidth);
  const viewportWidth = window.innerWidth;

  function selector(element: Element): string {
    if (element.id) return `#${CSS.escape(element.id)}`;
    const tag = element.localName;
    if (!element.parentElement) return tag;
    const siblings = Array.from(element.parentElement.children).filter((child) => child.localName === tag);
    return `${selector(element.parentElement)} > ${tag}:nth-of-type(${siblings.indexOf(element) + 1})`;
  }

  const offenders = [];
  if (scrollWidth > viewportWidth) {
    const clippingContainers = new Set<Element>();
    for (const element of document.querySelectorAll("*")) {
      const { left, right, top, width, height } = element.getBoundingClientRect();
      let ancestor = element.parentElement;
      while (ancestor && !clippingContainers.has(ancestor)) ancestor = ancestor.parentElement;
      if (!ancestor && width > 0 && (left < -1 || right > viewportWidth + 1)) {
        offenders.push({ selector: selector(element), rect: { left, right, top, width, height } });
        if (offenders.length === 30) break;
      }
      if (element !== root && element !== document.body && getComputedStyle(element).overflowX !== "visible") {
        clippingContainers.add(element);
      }
    }
    if (!offenders.length) {
      const { left, right, top, width, height } = root.getBoundingClientRect();
      offenders.push({ selector: "html", rect: { left, right, top, width, height } });
    }
  }

  return {
    viewportWidth, scrollWidth, offenders,
    hrefs: Array.from(new Set(Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href]"), (anchor) => anchor.href))),
    anchors: Array.from(document.querySelectorAll("[id], a[name]"), (element) => element.id || element.getAttribute("name")),
  };
}
