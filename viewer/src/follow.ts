// A line and a small label that follow the pointer over a drawing.
import { el } from "./dom";
import { clamp } from "./model";

export interface Spot {
  /** Where the line stands, and between which heights. */
  x: number;
  top: number;
  bottom: number;
  says: Node[];
  /** What a click opens. */
  href?: string;
}

/** Shows what `at` finds under the pointer. The box holds the canvas and must be its positioned parent. */
export function follow(box: HTMLElement, canvas: HTMLCanvasElement, at: (x: number, y: number) => Spot | null): void {
  const cross = el("div", "cross");
  const tip = el("div", "tip");
  cross.hidden = tip.hidden = true;
  box.append(cross, tip);
  let open: string | undefined;
  const hide = () => {
    cross.hidden = tip.hidden = true;
  };
  const show = (ev: PointerEvent) => {
    const frame = canvas.getBoundingClientRect();
    const spot = at(ev.clientX - frame.left, ev.clientY - frame.top);
    open = spot?.href;
    canvas.style.cursor = open ? "pointer" : "";
    if (!spot) return hide();
    cross.style.cssText = `left:${canvas.offsetLeft + Math.round(spot.x)}px;top:${canvas.offsetTop + spot.top}px;height:${spot.bottom - spot.top}px`;
    tip.replaceChildren(...spot.says);
    cross.hidden = tip.hidden = false;
    const x = canvas.offsetLeft + spot.x;
    const left = x + 16 + tip.offsetWidth > box.clientWidth ? x - 16 - tip.offsetWidth : x + 16;
    tip.style.left = Math.max(0, left) + "px";
    tip.style.top = clamp(ev.clientY - frame.top + canvas.offsetTop - tip.offsetHeight - 12, -20, box.clientHeight) + "px";
  };
  canvas.addEventListener("pointermove", show);
  canvas.addEventListener("pointerdown", show);
  canvas.addEventListener("pointerleave", hide);
  canvas.addEventListener("pointercancel", hide);
  canvas.addEventListener("click", () => {
    if (open) location.hash = open;
  });
}
