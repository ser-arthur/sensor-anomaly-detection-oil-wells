// The small graphs in the two lists of a narrow screen: a finding or an alarm on its reading over the days around it, and the
// whole record of a reading. They have no axis of their own, since each one opens the full charts.
import { daysAround, drawAlarm, FOLLOWS } from "./alarms";
import { el } from "./dom";
import { atDay, line, ring, setup, type Scale } from "./draw";
import type { Episode } from "./episodes";
import { changed, LABEL, MEANS } from "./model";
import { around, type Days } from "./stretch";
import { means, term } from "./tooltip";
import type { Alarm, Field, Well } from "./types";
import { MARKS } from "./words";

type Draw = (g: CanvasRenderingContext2D, width: number, height: number) => void;

const drawings = new WeakMap<Element, Draw>();
let sizes: ResizeObserver | null = null;

/** A graph that is drawn when it gets a width on the page, and again whenever that changes. */
function graph(draw: Draw): HTMLElement {
  sizes ??= new ResizeObserver((entries) => {
    for (const { target, contentRect } of entries) {
      const { width, height } = contentRect;
      if (!target.isConnected) sizes!.unobserve(target);
      else if (width) drawings.get(target)?.(setup(target.firstChild as HTMLCanvasElement, width, height).g, width, height);
    }
  });
  const box = el("span", "graph", el("canvas"));
  box.setAttribute("aria-hidden", "true");
  drawings.set(box, draw);
  sizes.observe(box);
  return box;
}

/** The days on the graph of a finding: its own with as many on both sides, or some months around its start where it went on for long. The crew's work comes with the days of flow that show what it did. */
export function daysFor(e: Episode, days: number): Days {
  if (e.around) return e.around;
  const [from, to] = e.spells[e.at.indexOf(e.open)];
  const long = to - from + 1;
  return long > 100 ? around(from, 180, days) : around((from + to) / 2, Math.max(40, Math.round(long * 3)), days);
}

/** A reading over some days, with what was flagged on it and the days on which the well itself changed. */
function trace(field: Field, well: Well, channel: string, [lo, hi]: Days, events: boolean, lw: number): HTMLElement {
  return graph((g, width, height) => {
    line(g, field, well, channel, { lo, hi, x0: 0, x1: width }, events, { top: 0, height, labels: "none", lw, change: (day) => changed(field, well, channel, day, events) });
  });
}

/** What the marks on these graphs mean. Each name opens the rest of it. */
export const traceKey = (): HTMLElement =>
  el(
    "ul",
    "key card-h",
    ...(["valid", "suspect", "failed", "change"] as const).map((t) => {
      const name = t === "change" ? "Well closed" : LABEL[t];
      return el("li", null, el("span", "km " + t), term(name, () => means(name, t === "valid" ? MEANS.valid : MARKS[t])));
    }),
  );

export const findingGraph = (field: Field, well: Well, e: Episode, events: boolean): HTMLElement => trace(field, well, e.open.channel, daysFor(e, well.days), events, 1.25);

export const recordGraph = (field: Field, well: Well, channel: string, events: boolean): HTMLElement => trace(field, well, channel, [0, well.days - 1], events, 1);

/** The reading that a check follows around one of its alarms, with the line that left the usual range. */
export function alarmGraph(field: Field, well: Well, a: Alarm): HTMLElement {
  const [lo, hi] = daysAround(well, a);
  return graph((g, width, height) => {
    const s: Scale = { lo, hi, x0: 0, x1: width };
    const box = { top: 0, height };
    const drawn = line(g, field, well, FOLLOWS[a.check], s, false, { ...box, labels: "none", lw: 1, quiet: true });
    drawAlarm(g, field, well, a, s, drawn, box, { event: false });
    ring(g, atDay(s, a.raised + 0.5), drawn.Y(a.level), a.behind);
  });
}
