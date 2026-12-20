// The reading's drawer. On phones and upright tablets the inspector rests at the foot of the screen at one of three
// heights: a summary, part of the screen, or all of it. style.css sets the heights from data-stop on .ex.
import { $ } from "./dom";
import { HANDLE, STOPS, clamp, settle, stepStop, type Stop } from "./model";

/** A press that moves less than this many pixels is a tap. */
const TAP = 6;

const drawer = matchMedia("(max-width: 960px)");
const frame = () => document.querySelector<HTMLElement>(".ex")!;
const stopNow = () => frame().dataset.stop as Stop;

function rest(stop: Stop): void {
  frame().dataset.stop = stop;
  const handle = $("handle");
  handle.setAttribute("aria-label", HANDLE[stop].name);
  handle.setAttribute("aria-expanded", String(stop !== "peek"));
}

/** The height of each stop on this screen, read from the page with the drawer's movement switched off. */
function heights(): number[] {
  const ex = frame();
  const was = stopNow();
  const all = STOPS.map((stop) => {
    ex.dataset.stop = stop;
    return $("insp").offsetHeight;
  });
  ex.dataset.stop = was;
  return all;
}

export function bindDrawer(): void {
  const insp = $("insp");
  const handle = $("handle");
  const head = $("insp-h");
  // A phone on its side is too short to share with half a drawer.
  rest(innerHeight < 500 ? "peek" : "half");

  let press: { id: number; y: number; from: number; stops: number[]; at: number; time: number; speed: number } | null = null;
  let dragged = false;

  const down = (ev: PointerEvent) => {
    if (!drawer.matches || ev.button !== 0 || (ev.target as Element).closest("#copy-link")) return;
    dragged = false;
    press = { id: ev.pointerId, y: ev.clientY, from: insp.offsetHeight, stops: [], at: insp.offsetHeight, time: ev.timeStamp, speed: 0 };
  };
  const move = (ev: PointerEvent) => {
    if (!press || ev.pointerId !== press.id) return;
    const by = press.y - ev.clientY;
    if (!dragged) {
      if (Math.abs(by) < TAP) return;
      dragged = true;
      (ev.currentTarget as Element).setPointerCapture(ev.pointerId);
      insp.classList.add("dragging");
      press.stops = heights();
    }
    const at = clamp(press.from + by, press.stops[0], press.stops[2]);
    const passed = ev.timeStamp - press.time;
    if (passed > 0) press.speed = 0.6 * ((at - press.at) / passed) + 0.4 * press.speed;
    press.at = at;
    press.time = ev.timeStamp;
    insp.style.height = at + "px";
  };
  const up = (ev: PointerEvent) => {
    if (!press || ev.pointerId !== press.id) return;
    if (dragged) {
      // A pause before letting go ends the flick.
      const speed = ev.timeStamp - press.time > 80 ? 0 : press.speed;
      rest(settle(press.at, speed, press.stops));
      insp.classList.remove("dragging");
      insp.style.height = "";
    }
    press = null;
  };
  for (const grip of [handle, head]) {
    grip.addEventListener("pointerdown", down);
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", up);
  }
  // A drag can end with a click, which must not move the drawer again. A click from the keyboard has no detail.
  const tapped = (ev: MouseEvent) => drawer.matches && !(dragged && ev.detail);
  handle.addEventListener("click", (ev) => {
    if (tapped(ev)) rest(HANDLE[stopNow()].to);
  });
  head.addEventListener("click", (ev) => {
    if (tapped(ev) && stopNow() === "peek" && !(ev.target as Element).closest("#copy-link")) rest("half");
  });
  handle.addEventListener("keydown", (ev) => {
    if (ev.key !== "ArrowUp" && ev.key !== "ArrowDown") return;
    ev.preventDefault();
    ev.stopPropagation();
    rest(stepStop(stopNow(), ev.key === "ArrowUp" ? 1 : -1));
  });
}
