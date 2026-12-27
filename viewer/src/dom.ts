// Small helpers for building the page: elements, icons and numbers in words.
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

type Child = Node | string | null | undefined | false;

/** A well's name in a text, such as "F-15 D". */
const WELL = /(\bF-\d+(?: [CD]\b)?)/;

/** The end of a number before what it counts, such as "10 bar" or "11 September", and a month before its year. */
const PAIR = /\d (?=[A-Z][a-z]|bar\b|°C|Sm³|hours?\b|days?\b)|\b[A-Z][a-z]{2,8} (?=(?:19|20)\d\d\b)/g;

/** A text whose dates and measured values never break over two lines. */
export const paired = (says: string): string => says.replace(PAIR, (first) => first.trimEnd() + "\u00a0");

/** A text in which the name of a well, a date or a value never breaks over two lines. */
function text(says: string): (Node | string)[] {
  says = paired(says);
  if (!says.includes("F-")) return [says];
  return says.split(WELL).map((part, i) => {
    if (i % 2 === 0) return part;
    const name = document.createElement("span");
    name.className = "one-line";
    name.textContent = part;
    return name;
  });
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const child of children) if (child) node.append(...(typeof child === "string" ? text(child) : [child]));
  if (tag === "p") tie(node);
  return node;
}

/** The longest last word, with the mark that ends it, that is kept beside the word before it. */
const SHORT = 13;

/** Where the space before the last word of a line of text is, when the line is made of several pieces. Nothing where the line has only a few words, or its last word is long enough to stand alone or already tied to another. */
export function lastGap(pieces: string[]): { piece: number; at: number } | null {
  const line = pieces.join("").trimEnd();
  let at = line.lastIndexOf(" ");
  const last = line.slice(at + 1);
  if (at < 0 || last.length > SHORT || last.includes("\u00a0") || line.split(" ").length < 5) return null;
  for (const [piece, says] of pieces.entries()) {
    if (at < says.length) return { piece, at };
    at -= says.length;
  }
  return null;
}

/** Keeps the last two words of a paragraph together, and those of each line in it that ends with a break, so that no word stands alone on a last line. */
export function tie(paragraph: HTMLElement): void {
  const all = document.createTreeWalker(paragraph, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let line: Text[] = [];
  const end = () => {
    const gap = lastGap(line.map((piece) => piece.data));
    if (gap) line[gap.piece].replaceData(gap.at, 1, "\u00a0");
    line = [];
  };
  while (all.nextNode()) {
    if (all.currentNode instanceof Text) line.push(all.currentNode);
    else if (all.currentNode instanceof HTMLBRElement) end();
  }
  end();
}

/** A short text with each of its sentences on a line of its own. */
export const lines = (text: string): (Node | string)[] => text.split(/(?<=[.?]) (?=[A-Z])/).flatMap((sentence, i) => (i ? [" ", el("br"), sentence] : [sentence]));

const SVG = "http://www.w3.org/2000/svg";

export function icon(name: string, className = ""): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", className ? "i " + className : "i");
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
/** Whether the page is laid out for a narrow screen, where one part of a well's page is open at a time. The style sheet turns at the same width. */
export const narrow = () => matchMedia("(max-width: 1100px)").matches;
/** Whether a visitor has asked their system for little movement. */
export const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** True while the page is drawn for a printer. */
export const paper = () => document.body.classList.contains("paper");
/** How wide to draw in a box, in pixels. The page is still laid out for the screen while its drawings are made for paper, where 600 fill a sheet of A4. */
export const roomIn = (box: HTMLElement): number => (paper() ? 600 : box.clientWidth);
export const count = (n: number) => n.toLocaleString("en-GB");

/** A small square in the colour of a trust label, or of a real change in the well. */
export const square = (label: string): HTMLSpanElement => el("span", "sq " + label);

/** Rebuilds a part of the page and gives the keyboard back to the control that had it, or to the first one that can take it. */
export function rebuilt(box: HTMLElement, build: () => void): void {
  const on = box.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
  const named = (control: Element) => control.getAttribute("aria-label") ?? control.textContent;
  const name = on && named(on);
  build();
  if (!on) return;
  const all = [...box.querySelectorAll<HTMLButtonElement | HTMLSelectElement>("button, select, summary, a")].filter((control) => !control.disabled);
  (all.find((control) => named(control) === name) ?? all[0])?.focus({ preventScroll: true });
}

/** Marks a list that scrolls while it goes on above or below what is in sight, so that it fades out at that edge. */
export function fades(list: HTMLElement): void {
  const look = () => {
    const below = list.scrollHeight - list.clientHeight - list.scrollTop;
    list.classList.toggle("more-above", list.scrollTop > 2);
    list.classList.toggle("more-below", below > 2);
  };
  list.addEventListener("scroll", look, { passive: true });
  // A part of the list that opens or closes changes its length.
  list.addEventListener("toggle", look, true);
  new ResizeObserver(look).observe(list);
}
