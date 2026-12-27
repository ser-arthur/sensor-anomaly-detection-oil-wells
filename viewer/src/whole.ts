// The whole record of a well under its charts, as the line that stands for it on the health map, with a window on the days
// that the charts show. The window can be dragged along the record, and each of its ends can be pulled.
import { AXIS, type Shown } from "./charts";
import { $, el } from "./dom";
import { apart, atDay, C, dayAt, FONT, ring, setup, ticks, wellRow, type Scale } from "./draw";
import { clamp, listingOf } from "./model";
import { around, moved, pulled, type Days } from "./stretch";
import { info, means } from "./tooltip";
import type { Alarm } from "./types";

export interface WholeActions {
  /** Goes to other days: at once, as the window is dragged, or gliding there. */
  days: (days: Days) => void;
  zoom: (days: Days) => void;
  /** Opens an alarm whose circle was pressed. */
  alarm: (a: Alarm) => void;
}

/** The height of the strip, the line of the well in it, and how tall its marks stand. */
const HIGH = 58;
const BASE = 46;
const TALL = 26;
/** Where the circles of the alarms stand, their size, how far apart they are at least, and how close to one a press has to be. */
const RINGS = 9;
const RING = 3.5;
const GAP = 2 * RING + 2;
const NEAR = 9;

type Part = "from" | "to" | "all";

/** What the strip shows and what can be done with it. */
const ABOUT = () => [
  ...means("Whole record", "Every day of the well's record. The bars count the readings flagged as faulty each day, the blue marks under them are days the well was closed all day, and each circle is an alarm."),
  el("p", null, "Drag the window along the record, or pull one of its ends, to choose the days on the charts."),
];

export class Whole {
  private v!: Shown;
  private scale: Scale = { lo: 0, hi: 1, x0: 0, x1: 1 };
  private readonly strip = el("div", "strip");
  private readonly canvas = el("canvas");
  /** The window: the two places where its ends can be pulled, and the bars that show them. */
  private readonly frame = el("div", "frame", el("i", "from"), el("i", "to"), el("b"), el("b"));
  /** Each alarm with the place of its circle, from the first to the last. */
  private rings: [Alarm, number][] = [];
  /** The alarm under the pointer. */
  private over: Alarm | null = null;

  constructor(private readonly can: WholeActions) {
    this.strip.append(this.canvas, this.frame);
    $("whole").append(this.strip);
    $("whole-h").append("Whole record", info("What the whole record shows", ABOUT));
    this.bind();
  }

  draw(v: Shown): void {
    this.v = v;
    const { well, field, events } = v;
    const w = this.strip.clientWidth;
    const { g } = setup(this.canvas, w, HIGH + 22);
    const s: Scale = (this.scale = { lo: 0, hi: well.days - 1, x0: AXIS, x1: w - 1 });
    const listed = listingOf(field, well, events);
    g.font = `12px ${FONT}`;
    g.textBaseline = "alphabetic";
    g.fillStyle = C["ink-3"];
    g.textAlign = "center";
    g.lineWidth = 1;
    for (const [day, text] of ticks(well.start, s)) {
      const x = Math.round(atDay(s, day)) + 0.5;
      g.strokeStyle = C.hair;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, HIGH);
      g.stroke();
      g.fillText(text, x, HIGH + 16);
    }
    wellRow(g, s, 0, listed, BASE, TALL);
    if (v.day != null) {
      g.fillStyle = C.ink;
      g.fillRect(Math.round(atDay(s, v.day + 0.5)), 0, 1, HIGH);
    }
    const alarms = [...well.alarms].sort((a, b) => a.raised - b.raised);
    const places = apart(alarms.map((a) => atDay(s, a.raised + 0.5)), GAP);
    this.rings = alarms.map((a, i) => [a, places[i]]);
    for (const [a, x] of this.rings) ring(g, x, RINGS, a.behind, a === this.over || a === v.alarm ? RING + 1 : RING);
    const [from, to] = [atDay(s, v.lo), atDay(s, v.hi + 1)];
    this.frame.style.left = from + "px";
    this.frame.style.width = Math.max(6, to - from) + "px";
  }

  /** Where on the strip a pointer is, and the alarm whose circle it is on. */
  private under(ev: PointerEvent): { x: number; alarm: Alarm | null } {
    const { left, top } = this.strip.getBoundingClientRect();
    const [x, y] = [ev.clientX - left, ev.clientY - top];
    const [nearest] = this.rings.map(([alarm, at]) => ({ alarm, off: Math.abs(at - x) })).sort((a, b) => a.off - b.off);
    return { x, alarm: nearest && y < RINGS + NEAR && nearest.off <= NEAR ? nearest.alarm : null };
  }

  /** Shows that the circle under the pointer can be pressed. */
  private point(alarm: Alarm | null): void {
    if (alarm === this.over) return;
    this.over = alarm;
    this.strip.classList.toggle("on-alarm", !!alarm);
    this.draw(this.v);
  }

  /** Opens the alarm whose circle was pressed, or moves the window to the day under the press. */
  private press(ev: PointerEvent): void {
    const { scale, v } = this;
    const { x, alarm } = this.under(ev);
    if (alarm) return this.can.alarm(alarm);
    this.can.zoom(around(dayAt(scale, clamp(x, scale.x0, scale.x1 - 1)), v.hi - v.lo, v.well.days));
  }

  private bind(): void {
    let drag: { x: number; days: Days; part: Part; moved: boolean } | null = null;
    this.strip.addEventListener("pointerdown", (ev) => {
      if (!this.v || ev.button) return;
      const at = ev.target as HTMLElement;
      const part: Part = at.classList.contains("from") ? "from" : at.classList.contains("to") ? "to" : "all";
      drag = { x: ev.clientX, days: [this.v.lo, this.v.hi], part, moved: false };
      this.strip.setPointerCapture(ev.pointerId);
    });
    this.strip.addEventListener("pointerleave", () => this.point(null));
    this.strip.addEventListener("pointermove", (ev) => {
      if (!drag) return ev.pointerType === "mouse" && this.v ? this.point(this.under(ev).alarm) : undefined;
      const by = ev.clientX - drag.x;
      if (!drag.moved && Math.abs(by) < 4) return;
      drag.moved = true;
      this.point(null);
      const { scale, v } = this;
      const days = (by * (scale.hi + 1)) / (scale.x1 - scale.x0);
      if (drag.part === "all") this.can.days(moved(drag.days, days, v.well.days));
      else this.can.days(pulled(drag.days, drag.part, Math.round(drag.days[drag.part === "from" ? 0 : 1] + days), v.well.days));
    });
    this.strip.addEventListener("pointerup", (ev) => {
      const began = drag;
      drag = null;
      if (began && !began.moved) this.press(ev);
    });
    this.strip.addEventListener("pointercancel", () => (drag = null));
  }
}
