// Boxes that open over the page from a button: a list of choices, or the calendar. On a wide screen one stands beside its
// button. On a phone it is a sheet that rises from the foot of the screen, and a finger can pull it down again. While one is
// open the browser keeps the rest of the page out of reach, and closes it on Escape or on a phone's way back.
import { el, icon, phone } from "./dom";
import { clamp } from "./model";
import { hush, type Size } from "./tooltip";

/** Where a box stands on a wide screen: over its button or under it, with their left or their right edges in line. */
export interface Stand {
  over: boolean;
  edge: "left" | "right";
}

/** The space between the box and its button, and between the box and the edge of the screen. */
const GAP = 8;
const EDGE = 12;

/** The place of a box beside its button. It takes the other side of the button where only that one has the room, and is always whole on the screen. */
export function stand(button: Size & { left: number; top: number }, box: Size, screen: Size, { over, edge }: Stand): { left: number; top: number } {
  const [above, below] = [button.top - GAP - EDGE, screen.height - EDGE - GAP - button.top - button.height];
  const [first, second] = over ? [above, below] : [below, above];
  const up = over === (box.height <= first || first >= second);
  const left = edge === "left" ? button.left : button.left + button.width - box.width;
  const top = up ? button.top - GAP - box.height : button.top + button.height + GAP;
  return { left: clamp(left, EDGE, Math.max(EDGE, screen.width - EDGE - box.width)), top: clamp(top, EDGE, Math.max(EDGE, screen.height - EDGE - box.height)) };
}

/** How far a finger moves, in pixels, before a sheet goes along with it. */
const SLACK = 6;

/** Whether a sheet closes when the finger lets go of it: it was pulled down by a third of its height, or was on a quick way down. The speed is in pixels for each millisecond. */
export const falls = (down: number, height: number, speed: number): boolean => down > SLACK && (down > height / 3 || speed > 0.5);

/** Where and when a press began. */
export interface Press {
  x: number;
  y: number;
  at: number;
}

/** Whether a press is the second one of a quick double one, as its place and the milliseconds between them tell. */
export const twice = (first: Press, { x, y, at }: Press): boolean => at - first.at < 400 && Math.hypot(x - first.x, y - first.y) < 32;

const NONE: Press = { x: 0, y: 0, at: -Infinity };
/** The last press, and the last one that opened or closed a box. */
let [pressed, turned] = [NONE, NONE];
let listening = false;

/** Keeps the second press of a quick double one from doing anything, where the first one opened or closed a box. It would land on whatever has come under the finger. */
function listen(): void {
  if (listening) return;
  listening = true;
  let idle = false;
  const stop = (ev: MouseEvent) => {
    if (ev.type === "pointerdown") {
      const press = { x: ev.clientX, y: ev.clientY, at: ev.timeStamp };
      idle = twice(turned, press);
      if (!idle) pressed = press;
    }
    // A click from the keyboard has no press before it.
    if (!idle || (ev.type === "click" && !ev.detail)) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
  };
  for (const type of ["pointerdown", "mousedown", "pointerup", "click"] as const) addEventListener(type, stop, true);
}

/** The box that is open. */
let open: Layer | null = null;

/** Closes the box that is open. */
export const closeLayer = (): void => open?.close();
/** Whether a box is open, which has the keyboard to itself. */
export const layered = (): boolean => open != null;

export class Layer {
  /** The button that it was opened from. */
  private button: HTMLElement | null = null;
  /** How wide the window was when it opened. */
  private width = 0;

  constructor(
    readonly box: HTMLDialogElement,
    private readonly at: Stand,
  ) {
    listen();
    box.classList.add("layer");
    this.pull();
    // What lies around the box belongs to it for the browser. A press closes it only where it both begins and ends there, and not where a text was marked with a drag that ends outside.
    let began = false;
    const beside = (ev: MouseEvent) => {
      const { left, top, right, bottom } = box.getBoundingClientRect();
      return ev.target === box && (ev.clientX < left || ev.clientX > right || ev.clientY < top || ev.clientY > bottom);
    };
    box.addEventListener("pointerdown", (ev) => (began = beside(ev)));
    box.addEventListener("click", (ev) => began && beside(ev) && this.close());
    box.addEventListener("close", () => this.closed());
    // The keys of the page behind it do nothing while it is open.
    box.addEventListener("keydown", (ev) => ev.stopPropagation());
    // Its button can still move along with the page.
    addEventListener("scroll", (ev) => open === this && !box.contains(ev.target as Node) && this.settle(), { capture: true, passive: true });
    addEventListener("resize", () => {
      if (open !== this) return;
      if (innerWidth === this.width) this.settle();
      else this.close();
    });
  }

  open(button: HTMLElement): void {
    closeLayer();
    open = this;
    turned = pressed;
    this.button = button;
    this.width = innerWidth;
    button.setAttribute("aria-expanded", "true");
    this.box.showModal();
    this.settle();
  }

  close(): void {
    if (!this.box.open) return;
    this.box.close();
    this.closed();
  }

  /** Puts the box beside its button, again when it has another height. A sheet has its place from the style sheet. */
  settle(): void {
    const { box, button } = this;
    if (!button || phone()) return void box.removeAttribute("style");
    const { left, top } = stand(button.getBoundingClientRect(), { width: box.offsetWidth, height: box.offsetHeight }, { width: innerWidth, height: innerHeight }, this.at);
    box.style.left = left + "px";
    box.style.top = top + "px";
  }

  /** What is left to do once the box is closed, by the page or by the browser. */
  private closed(): void {
    const { button } = this;
    if (!button || this.box.open) return;
    this.button = null;
    if (open === this) open = null;
    turned = pressed;
    button.setAttribute("aria-expanded", "false");
    // Safari gives a button that is pressed no focus, so the browser has none to give back.
    if (document.activeElement === document.body) button.focus({ preventScroll: true });
    // The button explains itself when the keyboard reaches it, which it has just been pressed for.
    hush();
  }

  /** The head of a box. On a sheet it has a button that closes it. */
  head(...inside: Node[]): HTMLElement {
    const shut = el("button", "tool", icon("close"));
    shut.type = "button";
    shut.setAttribute("aria-label", "Close");
    shut.onclick = () => this.close();
    return el("header", "layer-h", ...inside, shut);
  }

  /** Lets a finger pull a sheet down, by any part of it that has nothing above to scroll back to. */
  private pull(): void {
    const { box } = this;
    /** Where the finger began, where it was last and when, and how fast it went. Nothing while it does something else. */
    let finger: { x: number; y: number; at: number; when: number; speed: number } | null = null;
    const pulled = () => box.classList.contains("pulled");
    box.addEventListener(
      "touchstart",
      (ev) => {
        if (pulled()) return;
        const [{ clientX: x, clientY: y }] = ev.touches;
        let free = phone() && ev.touches.length === 1;
        for (let part = ev.target as Element | null; part && box.contains(part); part = part.parentElement) free &&= part.scrollTop <= 0;
        finger = free ? { x, y, at: y, when: ev.timeStamp, speed: 0 } : null;
      },
      { passive: true },
    );
    box.addEventListener(
      "touchmove",
      (ev) => {
        if (!finger) return;
        const [{ clientX, clientY }] = ev.touches;
        const [down, across] = [clientY - finger.y, Math.abs(clientX - finger.x)];
        if (!pulled() && down <= across) {
          // One that goes up scrolls, and one that goes sideways is for what the sheet holds.
          if (Math.max(across, -down) > SLACK) finger = null;
          return;
        }
        ev.preventDefault();
        if (!pulled() && down < SLACK) return;
        box.classList.add("pulled");
        finger.speed = (clientY - finger.at) / Math.max(1, ev.timeStamp - finger.when);
        [finger.at, finger.when] = [clientY, ev.timeStamp];
        box.style.translate = `0 ${Math.max(0, down)}px`;
      },
      { passive: false },
    );
    const end = () => {
      if (!finger || !pulled()) return;
      const { y, at, speed } = finger;
      finger = null;
      // Where it goes from here is a movement of its own, which starts at the place that it was pulled to.
      box.classList.remove("pulled");
      box.style.translate = "";
      if (falls(at - y, box.offsetHeight, speed)) this.close();
    };
    box.addEventListener("touchend", end);
    box.addEventListener("touchcancel", end);
  }
}
