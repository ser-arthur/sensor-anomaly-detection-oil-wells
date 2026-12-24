// Small helpers for building the page: elements, icons and numbers in words.
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

type Child = Node | string | null | undefined | false;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const child of children) if (child) node.append(child);
  return node;
}

/** A short text with each of its sentences on a line of its own. */
export const lines = (text: string): (Node | string)[] => text.split(/(?<=[.?]) (?=[A-Z])/).flatMap((sentence, i) => (i ? [" ", el("br"), sentence] : [sentence]));

const SVG = "http://www.w3.org/2000/svg";

export function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "i");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(SVG, "use");
  use.setAttribute("href", "#i-" + name);
  svg.append(use);
  return svg;
}

export function link(href: string, text: string, className = "under"): HTMLAnchorElement {
  const a = el("a", className, text);
  a.href = href;
  return a;
}

export const phone = () => innerWidth <= 760;
/** True while the page is drawn for a printer. */
export const paper = () => document.body.classList.contains("paper");
export const count = (n: number) => n.toLocaleString("en-GB");

/** A small square in the colour of a trust label, or of a real change in the well. */
export const square = (label: string): HTMLSpanElement => el("span", "sq " + label);
