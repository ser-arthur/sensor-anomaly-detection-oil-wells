// Explanations in a small box beside the thing they explain. One opens when the pointer rests on the thing or the keyboard
// reaches it, or at a press where explaining is all that the thing does. The pointer can move onto the box, and Escape closes it.
import { el, icon } from "./dom";
import { clamp } from "./model";

/** Which side of the thing the box stands on. */
export type Side = "right" | "left" | "below";

export interface Size {
  width: number;
  height: number;
}

/** The space between the box and the thing, and between the box and the edge of the screen. */
const GAP = 8;
const EDGE = 12;
/** How long the pointer rests before a box opens, and how long a box stays when the pointer has left, in milliseconds. */
const REST = 350;
const LINGER = 140;

/** Where a box of some size goes: on the side asked for, or on another where there is no room, and always whole on the screen. */
export function place(thing: Size & { left: number; top: number }, box: Size, screen: Size, side: Side): { left: number; top: number } {
  const fit = (at: number, length: number, room: number) => clamp(at, EDGE, Math.max(EDGE, room - EDGE - length));
  const beside = { right: thing.left + thing.width + GAP, left: thing.left - GAP - box.width };
  if (side !== "below" && beside[side] >= EDGE && beside[side] + box.width <= screen.width - EDGE) {
    return { left: beside[side], top: fit(thing.top + (thing.height - box.height) / 2, box.height, screen.height) };
  }
  const below = thing.top + thing.height + GAP;
  const top = below + box.height <= screen.height - EDGE ? below : thing.top - GAP - box.height;
  return { left: fit(thing.left - 12, box.width, screen.width), top: fit(top, box.height, screen.height) };
}

let box: HTMLElement | null = null;
/** What the open box explains. */
let on: HTMLElement | null = null;
/** Whether a press opened it, so that it stays when the pointer leaves. */
let held = false;
let wait = 0;
/** When the last one closed. The next opens at once if the pointer goes straight to it, so a list can be run down. */
let closed = -Infinity;

/** Closes the box that is open. */
export function hush(): void {
  clearTimeout(wait);
  if (!on || !box) return;
  on.removeAttribute("aria-describedby");
  on = null;
  held = false;
  box.togglePopover?.(false);
  box.hidden = true;
  closed = performance.now();
}

function build(): HTMLElement {
  const made = el("div", "hint");
  made.id = "hint";
  made.setAttribute("role", "tooltip");
  // A calendar that is open lies in the browser's own layer over the page, and this has to stand over it too.
  made.setAttribute("popover", "manual");
  made.addEventListener("pointerenter", () => clearTimeout(wait));
  made.addEventListener("pointerleave", (ev) => {
    if (ev.pointerType === "mouse" && !held) wait = setTimeout(hush, LINGER);
  });
  // The box has nothing to press, so a click on it is meant for what it covers.
  made.addEventListener("click", (ev) => {
    if (held || !getSelection()?.isCollapsed) return;
    hush();
    document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("button, a, summary")?.click();
  });
  addEventListener("pointerdown", (ev) => {
    const at = ev.target as Node;
    if (on && !made.contains(at) && !on.contains(at)) hush();
  });
  // A key press that closes the box does nothing else.
  addEventListener(
    "keydown",
    (ev) => {
      if (ev.key !== "Escape" || !on) return;
      ev.stopPropagation();
      ev.preventDefault();
      hush();
    },
    true,
  );
  addEventListener("scroll", hush, { capture: true, passive: true });
  addEventListener("resize", hush);
  return made;
}

function open(node: HTMLElement, says: () => Node[], side: Side): void {
  box ??= build();
  if (on !== node) hush();
  clearTimeout(wait);
  const inside = says();
  if (!node.isConnected || !inside.length) return;
  on = node;
  // While a calendar is open, the browser lets a pointer reach nothing outside of it.
  const around = node.closest("dialog") ?? document.body;
  if (box.parentElement !== around) around.append(box);
  box.replaceChildren(...inside);
  box.hidden = false;
  box.togglePopover?.(true);
  const { left, top } = place(node.getBoundingClientRect(), { width: box.offsetWidth, height: box.offsetHeight }, { width: innerWidth, height: innerHeight }, side);
  box.style.left = left + "px";
  box.style.top = top + "px";
  node.setAttribute("aria-describedby", box.id);
}

/** Gives a thing an explanation. What it says is asked for each time, so it can follow what is on screen. Nothing opens where it says nothing. */
export function explain<T extends HTMLElement>(node: T, says: () => Node[], side: Side = "below"): T {
  node.addEventListener("pointerenter", (ev) => {
    if (ev.pointerType !== "mouse" || (on === node && held)) return;
    clearTimeout(wait);
    wait = setTimeout(() => open(node, says, side), on || performance.now() - closed < REST ? 0 : REST);
  });
  node.addEventListener("pointerleave", (ev) => {
    if (ev.pointerType !== "mouse") return;
    clearTimeout(wait);
    if (on === node && !held) wait = setTimeout(hush, LINGER);
  });
  node.addEventListener("focus", () => {
    if (node.matches(":focus-visible")) open(node, says, side);
  });
  node.addEventListener("blur", hush);
  // A press that does something else puts the explanation away. On a button that can't do anything now, the explanation is why.
  node.addEventListener("click", () => {
    if (!held && node.getAttribute("aria-disabled") !== "true") hush();
  });
  return node;
}

/** A name and what it means, for the inside of a box. */
export const means = (name: string, text: string): Node[] => [el("b", null, name), el("p", null, text)];

/** A button that does nothing but explain, for a finger as well as for a pointer. */
function explainer(b: HTMLButtonElement, says: () => Node[]): HTMLButtonElement {
  b.type = "button";
  b.addEventListener("click", () => {
    if (on === b && held) return hush();
    open(b, says, "below");
    held = true;
  });
  return explain(b, says);
}

/** The "i" that explains what stands beside it. */
export function info(label: string, says: () => Node[]): HTMLButtonElement {
  const b = explainer(el("button", "info", icon("info")), says);
  b.setAttribute("aria-label", label);
  return b;
}

/** A sign that is drawn on a chart or in the calendar, its name, and what it means. */
export type Sign = [sign: HTMLElement, name: string, says: string];

/** Some signs as the items of a list. The last one holds the "i" that explains them all, so that it never has a line to itself. */
export function signs(all: Sign[]): HTMLElement[] {
  const items = all.map(([sign, name, says]) => explain(el("li", null, sign, name), () => means(name, says)));
  items[items.length - 1].append(info("What the marks mean", () => [el("dl", null, ...all.flatMap(([, name, says]) => [el("dt", null, name), el("dd", null, says)]))]));
  return items;
}

/** A word with a dotted line under it, which explains itself. */
export const term = (word: string, says: () => Node[]): HTMLButtonElement => explainer(el("button", "term", word), says);
