// Small helpers for building the page: elements, icons, trust chips and trust bars.
import { LABEL, ORDER } from "./model";
import type { Summary, Trust } from "./types";

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string | null,
  text?: string | null,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

const SVG = "http://www.w3.org/2000/svg";

export function icon(name: string, className?: string): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "i" + (className ? " " + className : ""));
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(SVG, "use");
  use.setAttribute("href", "#i-" + name);
  svg.append(use);
  return svg;
}

export const phone = () => innerWidth <= 760;

/** The CSS colour of a trust label. */
export function trustColour(t: Trust): string {
  if (t === "not_fitted" || t === "missing") return "var(--t-notfitted)";
  if (t === "from_failed_input") return "var(--t-failed)";
  return "var(--t-" + t + ")";
}

/** The CSS background of a trust label in a bar: hatched for the two labels drawn hatched on the map. */
export function trustFill(t: Trust): string {
  if (t === "from_failed_input") return "repeating-linear-gradient(135deg, var(--t-failed) 0 2px, transparent 2px 4px)";
  if (t === "not_fitted") return "repeating-linear-gradient(135deg, var(--t-notfitted) 0 1.5px, transparent 1.5px 4px)";
  return trustColour(t);
}

export function chip(t: Trust, className?: string): HTMLSpanElement {
  const s = el("span", "tchip" + (t === "from_failed_input" ? " ffi" : "") + (className ? " " + className : ""));
  s.style.setProperty("--c", trustColour(t));
  s.append(icon("t-" + t), el("span", null, LABEL[t]));
  return s;
}

/** Fills `box` with one segment per trust label, sized by its count. Returns the total. */
export function trustBar(box: HTMLElement, summary: Summary): number {
  box.textContent = "";
  const total = ORDER.reduce((s, t) => s + (summary[t] ?? 0), 0);
  for (const t of ORDER) {
    const n = summary[t] ?? 0;
    if (!n) continue;
    const segment = el("span");
    segment.style.flex = String(n / total);
    segment.style.background = trustFill(t);
    segment.title = LABEL[t] + ": " + n.toLocaleString("en-GB");
    box.append(segment);
  }
  box.setAttribute("role", "img");
  box.setAttribute(
    "aria-label",
    ORDER.filter((t) => summary[t])
      .map((t) => LABEL[t] + " " + (summary[t] ?? 0).toLocaleString("en-GB"))
      .join(", "),
  );
  return total;
}

export const count = (n: number) => n.toLocaleString("en-GB");

export function percent(n: number, total: number): string {
  const p = (100 * n) / total;
  if (p > 99 && p < 100) return p.toFixed(1) + "%";
  return p >= 1 || p === 0 ? Math.round(p) + "%" : p.toFixed(1) + "%";
}
