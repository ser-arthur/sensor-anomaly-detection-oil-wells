// On phones and upright tablets a reading opens in a sheet at the foot of the screen, with the chart still in view above
// it. The sheet rests at half height or full height, and closes when it is pulled down.
import { $ } from "./dom";
import { clamp } from "./model";

/** Whether a reading opens in the sheet. On a wider screen it opens beside the chart. */
export const sheeted = () => matchMedia("(max-width: 1100px)").matches;

type Rest = "half" | "full";

/** A press that moves less than this many pixels is a tap. */
const TAP = 6;
/** The speed, in pixels a millisecond, above which letting go counts as a flick. */
const FLICK = 0.5;

/**
 * Where the sheet comes to rest when it is let go at a height: the way it was flicked, or the nearer of its two places.
 * It closes when it is flicked down from half height, or let go well below it. `speed` is positive upwards.
 */
export function settle(at: number, speed: number, { half, full }: Record<Rest, number>): Rest | "closed" {
  const down = speed < -FLICK || (speed <= FLICK && at < half * 0.65);
  if (down && at <= half) return "closed";
  return speed > FLICK || (speed >= -FLICK && at > (half + full) / 2) ? "full" : "half";
}

const box = () => $("sheet");
/** Room at the top of the sheet for its handle. */
const TOP = 26;
/** Half the screen, or less when the reading is shorter, and all of it below the top bar. */
function heights(): Record<Rest, number> {
  const full = innerHeight - 64;
  const parts = [...$("sheet-in").children] as HTMLElement[];
  const inside = parts.reduce((h, c) => h + c.offsetHeight, TOP);
  const steps = parts[parts.length - 1]?.offsetHeight ?? 0;
  // The readings beside this one are what tells a fault from a real change, so half height stretches a little to show the last of them.
  const table = $("sheet-in").querySelector<HTMLElement>(".beside");
  const shown = table ? table.getBoundingClientRect().bottom - $("sheet-in").getBoundingClientRect().top + $("sheet-in").scrollTop + TOP + steps + 8 : 0;
  const half = Math.round(innerHeight * 0.5);
  return { half: Math.min(full, Math.max(300, shown <= innerHeight * 0.6 ? Math.max(half, shown) : half), Math.max(300, inside)), full };
}

export const sheetHeight = () => (box().classList.contains("on") ? box().offsetHeight : 0);

function rest(at: Rest): void {
  box().dataset.rest = at;
  box().style.height = heights()[at] + "px";
  const handle = $("sheet-handle");
  handle.setAttribute("aria-label", at === "half" ? "Open the reading to full height" : "Lower the reading to half height");
  handle.setAttribute("aria-expanded", String(at === "full"));
}

export function openSheet(): void {
  if (box().classList.contains("on")) {
    if (box().dataset.rest === "half") rest("half");
    return;
  }
  rest("half");
  box().classList.add("on");
  document.body.classList.add("sheeted");
}

export function closeSheet(): void {
  box().classList.remove("on");
  document.body.classList.remove("sheeted");
}

export function bindSheet(close: () => void): void {
  const handle = $("sheet-handle");
  let press: { y: number; from: number; at: number; time: number; speed: number } | null = null;
  let dragged = false;
  handle.addEventListener("pointerdown", (ev) => {
    dragged = false;
    press = { y: ev.clientY, from: box().offsetHeight, at: box().offsetHeight, time: ev.timeStamp, speed: 0 };
    handle.setPointerCapture(ev.pointerId);
  });
  handle.addEventListener("pointermove", (ev) => {
    if (!press) return;
    const by = press.y - ev.clientY;
    if (!dragged && Math.abs(by) < TAP) return;
    dragged = true;
    box().classList.add("dragging");
    const at = clamp(press.from + by, 0, heights().full);
    const passed = ev.timeStamp - press.time;
    if (passed > 0) press.speed = 0.6 * ((at - press.at) / passed) + 0.4 * press.speed;
    press.at = at;
    press.time = ev.timeStamp;
    box().style.height = at + "px";
  });
  const up = (ev: PointerEvent) => {
    if (!press) return;
    box().classList.remove("dragging");
    if (dragged) {
      // A pause before letting go ends the flick.
      const place = settle(press.at, ev.timeStamp - press.time > 80 ? 0 : press.speed, heights());
      if (place === "closed") close();
      else rest(place);
    }
    press = null;
  };
  handle.addEventListener("pointerup", up);
  handle.addEventListener("pointercancel", up);
  handle.addEventListener("click", () => {
    if (!dragged) rest(box().dataset.rest === "half" ? "full" : "half");
    dragged = false;
  });
  addEventListener("resize", () => {
    if (box().classList.contains("on")) rest(box().dataset.rest as Rest);
  });
}
