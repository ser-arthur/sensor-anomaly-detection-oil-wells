// A well's charts: the chosen reading, and under it the readings to compare it with, on one time axis. One line runs through
// them all, at the pointer and at the picked day, so that what they did on the same day can be read together. On a wide screen
// the values are in a box beside the pointer. On a narrow one a finger would cover it, so they stand beside the names instead.
import { CHECKS, drawAlarm, drawAlone, drawRings, FOLLOWS, headOf, titleOf, unjudged, verdictOf, verdictSign } from "./alarms";
import { $, el, icon, narrow, phone, square, still } from "./dom";
import { aimed, atDay, beyondAxis, C, changeMarks, dayAt, dot, FONT, isAmount, line, note, ring, setup, ticks, type Drawn, type Scale } from "./draw";
import { tell, type Episode } from "./episodes";
import { openMenu, type Menu } from "./menu";
import { changed, clamp, dayOf, FLAGGED, formatDate, stopped, trustAt, valueAt } from "./model";
import { roomFor, type Area } from "./naming";
import { valueText } from "./reading";
import { groupsOf, ICON } from "./readings";
import { between, carried, COAST, leastOf, moved, paced, pinched, zoomed, type Days, type Pace } from "./stretch";
import { explain, means } from "./tooltip";
import type { Alarm, Field, Well } from "./types";
import { DID, meaning } from "./words";

/** What is on screen. */
export interface Shown {
  field: Field;
  well: Well;
  /** The reading on the large chart, and those on the small charts under it. */
  channel: string;
  beside: string[];
  lo: number;
  hi: number;
  /** The picked day, and the alarm that is open. */
  day: number | null;
  alarm: Alarm | null;
  /** Whether the crew's reports set labels too. */
  events: boolean;
  /** The faults of the well, to name on the chart, and the finding that is open. */
  faults: Episode[];
  open: Episode | null;
}

/** What is under a finger or a pointer: a day of a reading, or an alarm's circle. */
export interface Under {
  channel: string;
  day: number;
  alarm: Alarm | null;
}

/** What the charts can ask for. */
export interface ChartActions {
  pick: (channel: string, day: number) => void;
  alarm: (a: Alarm) => void;
  /** Goes to other days: at once, as they are dragged, or gliding there, over some milliseconds. */
  days: (days: Days) => void;
  zoom: (days: Days, over?: number) => void;
  enlarge: (channel: string) => void;
  remove: (channel: string) => void;
  /** Tells which day the values beside the names are of, on a narrow screen. Nothing where no day is read. */
  read: (at: Under | null) => void;
  /** Puts another reading on a small chart. */
  swap: (at: number, channel: string) => void;
}

export interface Box {
  top: number;
  height: number;
}

/** Room for the values of the axes on the left, for a small chart's name above it, and for the dates under the last chart. */
export const AXIS = 46;
const NAME = 40;
const DATES = 30;

/** Where each chart stands in a height. The first one takes about two and a half times the room of each one under it. Where there is little room, the names stand closer to their charts. */
export function stack(height: number, small: number): { boxes: Box[]; foot: number } {
  const foot = height - DATES;
  const name = clamp(Math.round(foot / (3 * small + 3)), 30, NAME);
  const free = foot - small * name;
  const each = small ? clamp(Math.round(free / (small + 2.6)), 36, 130) : 0;
  const main = free - small * each;
  const rest = Array.from({ length: small }, (_, i) => ({ top: main + i * (name + each) + name, height: each }));
  return { boxes: [{ top: 0, height: main }, ...rest], foot };
}

/** How many steps the axis of a chart is cut into, so that its values stand well apart. */
export const cuts = (height: number, most: number): number => clamp(Math.floor((height - 12) / 26), 1, most);

/** The least height at which the charts can be read. */
export const least = (small: number) => 96 + small * 66 + DATES;

/** The height of the charts on a narrow screen, where the page scrolls. On a wide one they fill the room that the window leaves them, and scroll by themselves where that is less than they need. */
const tall = (small: number) => (phone() ? 186 + small * (NAME + 74) : 260 + small * (NAME + 90)) + DATES;

/** How far a pointer is dragged over the charts to choose the days between, in pixels. */
const SPREAD = 16;
/** How long a finger rests on a day before it reads the charts from there on, in milliseconds. */
const REST = 350;
/** How far the charts fade out at an edge where the record goes on, in pixels. */
const FADE = 24;

/** The longest stretch, in days, on which the closed days are wide enough to be seen as bands. */
const BANDS = 800;

/** The most faults that are named on the large chart of a wide screen and of a narrow one. */
const NAMED = { wide: 3, narrow: 1 };

/** The open alarm, where the large chart holds the reading that it was raised on. */
export const alarmShown = ({ alarm, channel }: Shown): Alarm | null => (alarm && FOLLOWS[alarm.check] === channel ? alarm : null);

/** The charts drawn on a canvas, from the first to the last, with their axes. The picture that a visitor saves is drawn with it too, and has to stand alone. */
export function drawStack(g: CanvasRenderingContext2D, v: Shown, s: Scale, boxes: Box[], { size = 13, alone = false } = {}): Drawn[] {
  const { field, well } = v;
  const alarm = alarmShown(v);
  if (s.hi - s.lo <= BANDS) {
    g.globalAlpha = 0.14;
    for (const { top, height } of boxes) changeMarks(g, s, well.closed, top, height);
    g.globalAlpha = 1;
  }
  g.lineWidth = 1;
  g.strokeStyle = C.hair;
  for (const [day] of ticks(well.start, s)) {
    const x = Math.round(atDay(s, day)) + 0.5;
    for (const { top, height } of boxes) {
      g.beginPath();
      g.moveTo(x, top);
      g.lineTo(x, top + height);
      g.stroke();
    }
  }
  return boxes.map((box, i) => {
    const channel = i ? v.beside[i - 1] : v.channel;
    const open = i ? null : alarm;
    const head = headOf(open);
    const drawn = line(g, field, well, channel, s, v.events, {
      top: box.top + head,
      height: box.height - head,
      labels: "left",
      lines: cuts(box.height - head, i ? 2 : 4),
      size,
      lw: open || i ? 1.25 : 1.5,
      quiet: !!open,
      change: open ? undefined : (d) => changed(field, well, channel, d, v.events),
      // The checks for changes go by days of full flow. The pressure of a closed well would leave no room to see what they saw.
      fit: alarm && i && field.channels[channel].unit === "bar" ? (d) => field.contexts[well.context[d]] === "flowing" : undefined,
      upright: v.day == null ? undefined : atDay(s, v.day + 0.5),
    });
    if (open) (alone ? drawAlone : drawAlarm)(g, field, well, open, s, drawn, box);
    if (!i) {
      drawRings(g, well, channel, s, drawn, alarm);
      unchecked(g, v, s, box);
    }
    if (drawn.empty) note(g, "No values on these days", (s.x0 + s.x1) / 2, box.top + box.height / 2 + 5, "center", "ink-3");
    return drawn;
  });
}

/** Says on the chart that a check follows from which day on it couldn't judge the well. */
function unchecked(g: CanvasRenderingContext2D, { field, well, channel }: Shown, s: Scale, { top, height }: Box): void {
  const check = CHECKS.find((c) => FOLLOWS[c] === channel);
  const none = check && unjudged(field, well, check);
  if (!none || none.from > s.hi) return;
  const x = Math.max(s.x0, atDay(s, none.from)) + 12;
  g.font = `13px ${FONT}`;
  const says = none.says.find((text) => x + g.measureText(text).width < s.x1);
  if (says) note(g, says, x, top + height / 2, "left", "ink-3");
}

/** A thin line from a name to the mark it is of, where they stand apart. `level` gives the height of the mark at a place across. */
function tieTo(g: CanvasRenderingContext2D, name: Area, x: number, level: (x: number) => number): void {
  const y = level(x);
  const [fromX, fromY] = [clamp(x, name.left - 3, name.right + 3), clamp(y, name.top - 1, name.bottom + 1)];
  const apart = Math.hypot(x - fromX, y - fromY);
  // The line ends just short of the mark's dot.
  const part = 1 - 5 / apart;
  if (apart < 10) return;
  g.strokeStyle = C["ink-3"];
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(fromX, fromY);
  g.lineTo(fromX + (x - fromX) * part, fromY + (y - fromY) * part);
  g.stroke();
}

export class Charts {
  private v!: Shown;
  private scale: Scale = { lo: 0, hi: 1, x0: 0, x1: 1 };
  private boxes: Box[] = [];
  private foot = 0;
  private drawn: Drawn[] = [];
  /** What is under the pointer. On a narrow screen it stays when the finger has left. */
  private hover: (Under & { y: number }) | null = null;
  /** The day that a visitor pressed on a narrow screen. A mouse that leaves the charts goes back to it. */
  private pressed: Charts["hover"] = null;
  /** The days being dragged over, as two places on the canvas. */
  private drag: { from: number; to: number } | null = null;
  /** The finding of the list under the pointer, whose days are picked out, and the days that the table holds. */
  private peek: Episode | null = null;
  private held: Days | null = null;
  private named = "";
  private readonly box = $("stage");
  private readonly over = $<HTMLCanvasElement>("over");

  constructor(private readonly can: ChartActions) {
    this.bind();
  }

  private channel(i: number): string {
    return i ? this.v.beside[i - 1] : this.v.channel;
  }

  /** The day that a visitor read last from the charts of a narrow screen. The whole page goes by it. */
  get at(): number | null {
    return narrow() ? (this.hover?.day ?? null) : null;
  }

  /** The day with a date under the charts: the one that was read, or the picked one. */
  private get day(): number | null {
    return this.at ?? this.v.day;
  }

  /** What is under the pointer, while its day is on the charts. */
  private get read(): Under | null {
    const { hover, v } = this;
    return hover && hover.day >= v.lo && hover.day <= v.hi ? hover : null;
  }

  draw(v: Shown): void {
    this.v = v;
    const w = this.box.clientWidth;
    // On a narrow screen a list can be in the place of the charts. Until they are drawn again there is nothing to read from them.
    if (!w) return void (this.drawn = []);
    this.box.style.height = narrow() ? tall(v.beside.length) + "px" : "";
    this.box.style.minHeight = narrow() ? "" : least(v.beside.length) + "px";
    const h = this.box.clientHeight;
    const { boxes, foot } = stack(h, v.beside.length);
    Object.assign(this, { boxes, foot });
    this.scale = { lo: v.lo, hi: v.hi, x0: AXIS, x1: w - 1 };
    const { g } = setup($<HTMLCanvasElement>("base"), w, h);
    this.drawn = drawStack(g, v, this.scale, boxes);
    if (narrow()) this.edges(g);
    this.names();
    this.faults(g);
    if (v.events) this.crew(g);
    this.above();
    this.values();
  }

  /** Lets the charts fade out at an edge where the record goes on. */
  private edges(g: CanvasRenderingContext2D): void {
    const { v, foot } = this;
    const { lo, hi, x0, x1 } = this.scale;
    g.globalCompositeOperation = "destination-out";
    for (const [on, edge, to] of [[lo > 0, x0, x0 + FADE], [hi < v.well.days - 1, x1 + 1, x1 + 1 - FADE]] as const) {
      if (!on) continue;
      const fade = g.createLinearGradient(edge, 0, to, 0);
      fade.addColorStop(0, "#000");
      fade.addColorStop(1, "#0000");
      g.fillStyle = fade;
      g.fillRect(Math.min(edge, to), 0, FADE, foot);
    }
    g.globalCompositeOperation = "source-over";
  }

  /** The names of the small charts, each one above its chart. */
  private names(): void {
    const { well, channel, beside } = this.v;
    const box = $("names");
    const all = [narrow(), well.name, channel, ...beside].join();
    if (all !== this.named) {
      this.named = all;
      box.replaceChildren(...beside.map((c, i) => (narrow() ? this.choice(c, i) : this.name(c))));
    }
    [...(box.children as HTMLCollectionOf<HTMLElement>)].forEach((row, i) => (row.style.top = this.boxes[i + 1].top - 27 + "px"));
  }

  /** A name that makes its chart the large one, and the button that takes it away. */
  private name(channel: string): HTMLElement {
    const { label, unit } = this.v.field.channels[channel];
    const name = explain(el("button", "name", icon(ICON[channel]), label, el("small", null, unit)), () => [...means(label, meaning(channel, unit)), el("p", null, "Press to make this the large chart.")]);
    name.type = "button";
    name.onclick = () => this.can.enlarge(channel);
    const off = el("button", "off", icon("close"));
    off.type = "button";
    off.setAttribute("aria-label", "Take " + label.toLowerCase() + " off the charts");
    off.onclick = () => this.can.remove(channel);
    return el("div", null, name, off);
  }

  /** A name that opens the list of readings to put in its place, with room for a value beside it. */
  private choice(channel: string, at: number): HTMLElement {
    const { field, channel: large } = this.v;
    const { label, unit } = field.channels[channel];
    const name = el("button", "name", icon(ICON[channel]), label, el("small", null, unit), icon("chev"));
    name.type = "button";
    name.setAttribute("aria-haspopup", "dialog");
    name.setAttribute("aria-label", `${label}, choose another reading for small chart ${at + 1}`);
    name.onclick = () =>
      openMenu(name, { title: `Compare ${field.channels[large].label.toLowerCase()} with`, now: channel, groups: this.others(channel) }, (other) => {
        this.can.swap(at, other);
        ($("names").children[at] as HTMLElement).querySelector<HTMLElement>("button")!.focus({ preventScroll: true });
      });
    return el("div", null, name, el("b", "value"));
  }

  /** Every reading of the well, for the chart that shows one of them now. Those on the other charts can't be chosen. */
  private others(now: string): Menu["groups"] {
    const { field, well, channel: large, beside } = this.v;
    return groupsOf(field, well).map(({ name, channels }) => ({
      name,
      choices: channels.map((c) => ({ value: c, name: field.channels[c].label, unit: field.channels[c].unit, icon: ICON[c], taken: c !== now && [large, ...beside].includes(c) ? "Already on the charts" : undefined })),
    }));
  }

  /** The day whose values stand beside the names on a narrow screen: the one that was read, or else the one that the page is about. Nothing while that day is off the charts. An alarm is about weeks, so its page has no values until a day is read. */
  private get dated(): Under | null {
    const { day, lo, hi, channel, alarm } = this.v;
    if (this.hover) return this.read;
    return day == null || alarm || day < lo || day > hi ? null : { channel, day, alarm };
  }

  /** The values of one day, beside the name of every chart of a narrow screen. */
  private values(): void {
    if (!narrow()) return;
    const { field, well, events } = this.v;
    const at = this.dated;
    [$("value"), ...$("names").querySelectorAll<HTMLElement>(".value")].forEach((box, i) => {
      const c = this.channel(i);
      const value = at && valueAt(well, c, at.day);
      const t = at && trustAt(field, well, c, at.day, events);
      box.replaceChildren(...(at ? [value != null && FLAGGED.has(t!) ? square(t!) : "", valueText(field, c, value)] : []));
    });
    $("charts").classList.toggle("read", !!at);
    this.can.read(at);
  }

  /** Writes the names of a few faults on the large chart, where there is room beside their marks. The open one comes first, then those with the most days on screen. */
  private faults(g: CanvasRenderingContext2D): void {
    const { field, well, faults, channel, open } = this.v;
    const { scale, drawn } = this;
    const { lo, hi, x0, x1 } = scale;
    if (alarmShown(this.v)) return;
    const { top, height } = this.boxes[0];
    const chart: Area = { left: x0, top, right: x1, bottom: top + height };
    const level = (day: number) => drawn[0].Y(valueAt(well, channel, day) ?? 0);
    /** The highest and the lowest point of the reading between two places on the chart. */
    const line = (from: number, to: number): [number, number] | null => {
      const [a, b] = [from, to].map((x) => dayAt(scale, x));
      const heights = Array.from({ length: b - a + 1 }, (_, i) => a + i).filter((d) => valueAt(well, channel, d) != null).map(level);
      return heights.length ? [Math.min(...heights), Math.max(...heights)] : null;
    };
    const seen = (e: Episode) =>
      e.spells
        .filter(([from, to]) => to >= lo && from <= hi)
        .map(([from, to]): Days => [Math.max(from, lo), Math.min(to, hi)])
        .sort((a, b) => b[1] - b[0] - (a[1] - a[0]));
    const days = (e: Episode) => (e === open ? Infinity : seen(e).reduce((sum, [from, to]) => sum + to - from + 1, 0));
    // The line at the picked day would run through a name, so a name stands to its right.
    const upright = this.day == null ? -1 : atDay(scale, this.day + 0.5);
    const taken: Area[] = [{ ...chart, left: upright - 3, right: upright + 3 }];
    g.font = `13px ${FONT}`;
    // A pressure can't be too cold, though the gauge that read it was.
    const named = faults.filter((f) => f.channels.includes(channel) && seen(f).length && (f.cause !== "cold" || f.open.channel === channel));
    let count = 0;
    for (const e of named.sort((a, b) => days(b) - days(a))) {
      if (count === NAMED[narrow() ? "narrow" : "wide"]) break;
      const { title } = tell(field, well, e);
      const wide = g.measureText(title).width;
      for (const [from, to] of seen(e).slice(0, 5)) {
        const day = Array.from({ length: to - from + 1 }, (_, i) => from + i).find((d) => FLAGGED.has(trustAt(field, well, channel, d, this.v.events)));
        const [left, right] = [atDay(scale, from), atDay(scale, to + 1)];
        const at = day != null && roomFor({ from: upright > left && upright < right ? upright : left, to: right, y: level(day) }, wide, chart, line, taken);
        if (!at) continue;
        // The edge that keeps words clear of a grid line would show on the band of a closed day.
        const banded = hi - lo <= BANDS && well.closed.some(([a, b]) => atDay(scale, a) < at.right && atDay(scale, b + 1) > at.left);
        note(g, title, at.left, at.bottom - 4, "left", e === open ? "ink" : "ink-2", !banded);
        tieTo(g, at, clamp((at.left + at.right) / 2, atDay(scale, from + 0.5), atDay(scale, to + 0.5)), (x) => level(dayAt(scale, x)));
        taken.push(at);
        count++;
        break;
      }
    }
  }

  /** The days on which the crew's reports say something, as small diamonds at the top of the large chart. */
  private crew(g: CanvasRenderingContext2D): void {
    g.fillStyle = C["ink-2"];
    for (const { day } of this.crewDays()) {
      if (day < this.v.lo || day > this.v.hi) continue;
      const [x, y] = [atDay(this.scale, day + 0.5), 6];
      g.beginPath();
      g.moveTo(x, y - 5);
      g.lineTo(x + 5, y);
      g.lineTo(x, y + 5);
      g.lineTo(x - 5, y);
      g.fill();
    }
  }

  private crewDays() {
    const { field, well } = this.v;
    return field.events.filter((e) => e.well === well.name).map((e) => ({ ...e, day: dayOf(well.start, e.date) }));
  }

  /** The day that is picked or read as it is written among the dates, and the room it takes. */
  private picked(g: CanvasRenderingContext2D): { text: string; day: number; at: number; from: number; to: number } | null {
    const { lo, hi, well } = this.v;
    const { day } = this;
    if (day == null || day < lo || day > hi) return null;
    const text = formatDate(well.start, day, { month: "short" });
    g.font = `500 13px ${FONT}`;
    const half = g.measureText(text).width / 2 + 9;
    const at = clamp(atDay(this.scale, day + 0.5), this.scale.x0 + half, this.scale.x1 - half);
    return { text, day, at, from: at - half, to: at + half };
  }

  /** The dates under the charts, clear of the one that is written over them. */
  private dates(g: CanvasRenderingContext2D, date: { from: number; to: number } | null): void {
    g.font = `13px ${FONT}`;
    g.textAlign = "center";
    g.textBaseline = "alphabetic";
    g.fillStyle = C["ink-3"];
    for (const [day, text] of ticks(this.v.well.start, this.scale)) {
      const half = g.measureText(text).width / 2;
      const at = clamp(atDay(this.scale, day), half, this.scale.x1 - half);
      if (!date || at + half < date.from - 8 || at - half > date.to + 8) g.fillText(text, at, this.foot + 20);
    }
  }

  /** The dates, the picked day and the pointer, on a canvas of their own so that the charts under them aren't drawn again. */
  private above(): void {
    if (!this.drawn.length) return;
    const { v, scale } = this;
    const { well } = v;
    const [w, h] = [this.box.clientWidth, this.foot + DATES];
    const { g } = setup(this.over, w, h);
    this.over.setAttribute("aria-label", `${well.name}, ${[v.channel, ...v.beside].map((c) => v.field.channels[c].label.toLowerCase()).join(", ")}, ${formatDate(well.start, v.lo)} to ${formatDate(well.start, v.hi)}`);
    const shade = (spells: Days[], strength: number) => {
      g.fillStyle = C.ink;
      g.globalAlpha = strength;
      for (const [a, b] of spells) {
        const from = Math.max(scale.x0, atDay(scale, a));
        const to = Math.min(scale.x1, atDay(scale, b + 1));
        if (to > scale.x0 && from < scale.x1) g.fillRect(Math.min(from, to - 3), 0, Math.max(3, to - from), this.foot);
      }
      g.globalAlpha = 1;
    };
    if (this.held) shade([this.held], 0.12);
    if (this.peek) shade(this.peek.spells, 0.2);
    const date = this.picked(g);
    this.dates(g, date);
    if (date) {
      this.upright(g, date.day, C["ink-2"], []);
      g.fillStyle = C.ink;
      g.beginPath();
      g.roundRect(date.from, this.foot + 5, date.to - date.from, 22, 6);
      g.fill();
      g.fillStyle = C.bg;
      g.textAlign = "center";
      g.textBaseline = "alphabetic";
      g.font = `500 13px ${FONT}`;
      g.fillText(date.text, date.at, this.foot + 20);
      this.dots(g, date.day);
    }
    if (this.drag) {
      const [a, b] = [Math.min(this.drag.from, this.drag.to), Math.max(this.drag.from, this.drag.to)];
      g.globalAlpha = 0.1;
      g.fillStyle = C.ink;
      g.fillRect(a, 0, b - a, this.foot);
      g.globalAlpha = 1;
    } else if (this.read) {
      const { alarm, day: at } = this.read;
      // A narrow screen has one line, at the day that is read.
      if (!narrow()) this.upright(g, at, C["ink-3"], [2, 3]);
      if (alarm) ring(g, atDay(scale, alarm.raised + 0.5), this.drawn[0].Y(alarm.level), alarm.behind, 5.5);
      else if (!narrow()) this.dots(g, at);
    }
  }

  /** A line at one day, through every chart. It leaves out the names between them. */
  private upright(g: CanvasRenderingContext2D, day: number, colour: string, dash: number[]): void {
    const x = Math.round(atDay(this.scale, day + 0.5)) + 0.5;
    const parts = this.boxes.map(({ top, height }): Days => [top, top + height]);
    parts[parts.length - 1][1] = this.foot + (dash.length ? 0 : 6);
    g.strokeStyle = colour;
    g.lineWidth = 1;
    g.setLineDash(dash);
    g.beginPath();
    for (const [from, to] of parts) {
      g.moveTo(x, from);
      g.lineTo(x, to);
    }
    g.stroke();
    g.setLineDash([]);
  }

  /** A dot on each chart at one day, in the colour of its label. Where the axis doesn't reach the value, an arrow at its end points to it. */
  private dots(g: CanvasRenderingContext2D, day: number): void {
    const { field, well, events } = this.v;
    const alarm = alarmShown(this.v);
    this.drawn.forEach(({ Y, bot, top }, i) => {
      const c = this.channel(i);
      const value = valueAt(well, c, day);
      // An alarm has a circle of its own, at the level that raised it.
      if (value == null || (alarm && !i && day === alarm.raised)) return;
      const t = trustAt(field, well, c, day, events);
      g.fillStyle = t === "failed" || t === "from_failed_input" ? C["t-failed"] : t === "suspect" ? C["t-suspect"] : changed(field, well, c, day, events) ? C["t-change"] : C.ink;
      dot(g, atDay(this.scale, day + 0.5), Y(value), i ? 3.5 : 4.5, beyondAxis(value, { bot, top }));
      g.lineWidth = 2;
      g.strokeStyle = C.bg;
      g.stroke();
    });
  }

  /** The values of every chart on the day under the pointer, in a box beside it. */
  private tip(): void {
    const box = $("tip");
    const { hover, v } = this;
    if (!hover || this.drag || narrow()) {
      box.hidden = true;
      return;
    }
    const { field, well, events } = v;
    const { day, alarm } = hover;
    const date = el("small", null, formatDate(well.start, day));
    if (alarm) box.replaceChildren(date, titleOf(alarm), el("b", null, verdictSign(well, alarm), verdictOf(well, alarm)));
    else {
      const rows = this.drawn.flatMap((_, i) => {
        const c = this.channel(i);
        const value = valueAt(well, c, day);
        const t = trustAt(field, well, c, day, events);
        const flagged = value != null && FLAGGED.has(t);
        return [el("span", null, field.channels[c].label), flagged ? square(t) : el("i"), el("b", null, valueText(field, c, value))];
      });
      const closed = stopped(field, well, day);
      const fault = v.faults.find((e) => e.holds(hover.channel, day)) ?? v.faults.find((e) => this.drawn.some((_, i) => e.holds(this.channel(i), day)));
      const state = (label: string, says: string) => el("small", "state", square(label), says);
      box.replaceChildren(date, el("div", "values", ...rows));
      if (fault) box.append(state(fault.trust, tell(field, well, fault).title));
      if (closed) box.append(state("change", closed === "all" ? "Well closed" : "Well closed for part of the day"));
      const crew = events ? this.crewDays().find((e) => Math.abs(e.day - day) * (this.scale.x1 - this.scale.x0) < 6 * (v.hi - v.lo)) : undefined;
      if (crew) box.append(el("small", "state", el("i", "crewed"), DID[crew.name] + (crew.day === day ? "" : " on " + formatDate(well.start, crew.day))));
    }
    box.hidden = false;
    const x = atDay(this.scale, day + 0.5);
    box.style.left = (x + 16 + box.offsetWidth > this.box.clientWidth ? x - 16 - box.offsetWidth : x + 16) + "px";
    box.style.top = clamp(hover.y - box.offsetHeight - 14, 0, this.foot - box.offsetHeight) + "px";
  }

  /** Picks out the days of a finding, while the pointer is on its entry in the list. */
  point(at: Episode | null): void {
    this.peek = at;
    this.above();
  }

  /** Marks the days that the table holds. */
  hold(days: Days | null): void {
    this.held = days;
    this.above();
  }

  // ---------- pointer ----------
  /** What is under the pointer: the chart, the day, and an alarm's circle if there is one. */
  private under(ev: PointerEvent): Under & { x: number; y: number } {
    const frame = this.over.getBoundingClientRect();
    const [x, y] = [ev.clientX - frame.left, ev.clientY - frame.top];
    const { scale, v } = this;
    const below = this.boxes.findIndex((b) => y <= b.top + b.height);
    const chart = below < 0 ? this.boxes.length - 1 : below;
    const channel = this.channel(chart);
    const reach = ev.pointerType === "mouse" ? 9 : 22;
    const near = v.well.alarms
      .filter((a) => !chart && FOLLOWS[a.check] === channel && a.raised >= v.lo && a.raised <= v.hi && Math.abs(this.drawn[0].Y(a.level) - y) <= reach)
      .map((a) => ({ a, off: Math.abs(atDay(scale, a.raised + 0.5) - x) }))
      .filter(({ off }) => off <= reach)
      .sort((a, b) => a.off - b.off)[0];
    if (near) return { x, y, channel, day: near.a.raised, alarm: near.a };
    const value = (d: number) => valueAt(v.well, channel, d);
    // Where days are narrower than a pixel, a bar is the mean of several, so none of them has a point of its own.
    const amount = isAmount(v.field, channel);
    const day = aimed(scale, { x, y }, {
      point: (d) => (amount || value(d) == null ? null : this.drawn[chart].Y(value(d)!)),
      held: (d) => value(d) != null,
      flagged: (d) => value(d) != null && FLAGGED.has(trustAt(v.field, v.well, channel, d, v.events)),
    });
    return { x, y, channel, day, alarm: null };
  }

  /** How wide a day is where some days are on the charts, in pixels. */
  private wide([from, to]: Days): number {
    return (this.scale.x1 - this.scale.x0) / (to - from + 1);
  }

  /** Forgets the pointer, where the charts go to other days under it. The day that was read on a narrow screen stays for as long as it is on them. */
  still([lo, hi]: Days): void {
    const stays = (at: Charts["hover"]) => (narrow() && at && at.day >= lo && at.day <= hi ? at : null);
    [this.hover, this.pressed] = [stays(this.hover), stays(this.pressed)];
    $("tip").hidden = true;
  }

  /** Forgets the pointer and the day that was read. */
  forget(): void {
    this.hover = this.pressed = null;
    $("tip").hidden = true;
  }

  /** Reads a day that was picked somewhere else, such as in the table. */
  turn(channel: string, day: number): void {
    if (this.hover?.channel !== channel || this.hover.day !== day) this.hover = { channel, day, alarm: null, y: 0 };
    this.pressed = this.hover;
  }

  /** Shows what is under the pointer, or that nothing is. */
  private follow(at: Charts["hover"]): void {
    this.hover = at;
    this.over.style.cursor = at?.alarm ? "pointer" : "";
    this.above();
    this.tip();
    this.values();
  }

  private bind(): void {
    const canvas = this.over;
    /** Where a press began, and whether that was on a day. The days that were on screen, and what was read last. Whether it drags the charts along where it goes sideways, as a finger would a map. Otherwise it reads them, or chooses the days that a mouse goes over. */
    let press: { x: number; y: number; inside: boolean; days: Days; drags: boolean; was: Charts["hover"] } | null = null;
    let sliding = false;
    let pace: Pace = { x: 0, at: 0, speed: 0 };
    /** Until when the charts go on after a finger has let go of them. */
    let coasts = 0;
    let resting = 0;
    /** Whether a finger or a pointer has gone sideways since then. One that goes up or down scrolls the page. */
    const sideways = (at: { x: number; y: number }) => !!press && Math.abs(at.x - press.x) > Math.max(6, Math.abs(at.y - press.y));
    /** The fingers on the charts, and the days that two of them took hold of, with the shortest stretch that they can lead to. */
    const fingers = new Map<number, number>();
    let pinch: { days: Days; least: number } | null = null;
    const across = (ev: MouseEvent) => ev.clientX - canvas.getBoundingClientRect().left;
    canvas.addEventListener("pointermove", (ev) => {
      if (!this.drawn.length) return;
      const { scale, v } = this;
      if (fingers.has(ev.pointerId)) fingers.set(ev.pointerId, across(ev));
      if (pinch) {
        const [one, other] = [...fingers.values()].map((x) => (x - scale.x0) / (scale.x1 - scale.x0));
        return this.can.days(pinched(pinch.days, [one, other], v.well.days, pinch.least));
      }
      const at = this.under(ev);
      const mouse = ev.pointerType === "mouse";
      if (press && !sliding && sideways(at) && (press.drags || narrow())) {
        sliding = true;
        clearTimeout(resting);
        press.days = [v.lo, v.hi];
      }
      if (press?.drags) {
        if (!sliding) return;
        pace = paced(pace, at.x, ev.timeStamp);
        return this.can.days(moved(press.days, (press.x - at.x) / this.wide(press.days), v.well.days));
      }
      if (narrow()) {
        if (mouse ? at.x >= scale.x0 && at.y <= this.foot : sliding) this.follow(at);
        return;
      }
      if (press && (this.drag || sideways(at))) {
        this.drag = { from: clamp(press.x, scale.x0, scale.x1), to: clamp(at.x, scale.x0, scale.x1) };
        this.follow(null);
      } else this.follow(mouse && at.x >= scale.x0 && at.y <= this.foot ? at : null);
    });
    canvas.addEventListener("pointerleave", (ev) => {
      if (!this.drawn.length || this.drag || (narrow() && ev.pointerType !== "mouse")) return;
      this.follow(narrow() ? this.pressed : null);
    });
    canvas.addEventListener("pointerdown", (ev) => {
      if (!this.drawn.length || ev.button) return;
      const { x, y } = this.under(ev);
      sliding = false;
      canvas.setPointerCapture(ev.pointerId);
      if (ev.pointerType === "touch") fingers.set(ev.pointerId, x);
      clearTimeout(resting);
      if (ev.timeStamp < coasts) this.can.days([this.v.lo, this.v.hi]);
      if (fingers.size === 2) {
        const [one, other] = [...fingers.values()].map((at) => dayAt(this.scale, clamp(at, this.scale.x0, this.scale.x1 - 1)));
        pinch = { days: [one, other], least: leastOf([this.v.lo, this.v.hi]) };
        press = null;
        return;
      }
      const { lo, hi, well } = this.v;
      const inside = x >= this.scale.x0 && y <= this.foot;
      // With all of the record on the charts of a narrow screen there is nothing to drag them to.
      const drags = ev.pointerType !== "mouse" && (!narrow() || hi - lo < well.days - 1);
      if (!inside && !drags) return;
      press = { x, y, inside, days: [lo, hi], drags, was: this.hover };
      pace = { x, at: ev.timeStamp, speed: 0 };
      if (!inside || !drags || !narrow()) return;
      resting = window.setTimeout(() => {
        press!.drags = false;
        sliding = true;
        this.follow(this.under(ev));
      }, REST);
    });
    // The page stays where it is under a finger that reads, and a finger that rests opens no menu of the browser.
    canvas.addEventListener("touchmove", (ev) => press && sliding && !press.drags && ev.cancelable && ev.preventDefault(), { passive: false });
    canvas.addEventListener("contextmenu", (ev) => fingers.size && ev.preventDefault());
    const lift = (ev: PointerEvent) => {
      clearTimeout(resting);
      fingers.delete(ev.pointerId);
      if (fingers.size < 2) pinch = null;
    };
    canvas.addEventListener("pointercancel", (ev) => {
      lift(ev);
      // The finger was scrolling the page, so nothing was read.
      const was = press && narrow() ? press.was : this.hover;
      press = null;
      this.drag = null;
      if (this.drawn.length) this.follow(was);
    });
    canvas.addEventListener("pointerup", (ev) => {
      lift(ev);
      const began = press;
      press = null;
      if (!began) return;
      if (began.drags && sliding) {
        const now: Days = [this.v.lo, this.v.hi];
        coasts = ev.timeStamp + COAST;
        return this.can.zoom(still() ? now : carried(now, pace, ev.timeStamp, this.wide(now), this.v.well.days), COAST);
      }
      if (!began.inside) return;
      if (narrow()) {
        // The day that was read stays, with the values beside the names.
        const at = this.under(ev);
        this.follow(at);
        return this.can.pick(at.channel, at.day);
      }
      if (this.drag) {
        const { from, to } = this.drag;
        this.drag = null;
        const [a, b] = [Math.min(from, to), Math.max(from, to)].map((x) => dayAt(this.scale, x));
        // A press that slipped by a few pixels is still a press on a day.
        const { lo, hi, well } = this.v;
        if (Math.abs(to - from) >= SPREAD) return this.can.zoom(between(a, b, well.days, leastOf([lo, hi])));
        this.above();
      }
      const at = this.under(ev);
      if (at.alarm) this.can.alarm(at.alarm);
      else this.can.pick(at.channel, at.day);
    });
    // A browser gives a finger's tap to the closest thing that takes a click, which would be the name above a chart.
    canvas.addEventListener("click", () => {});
    /** What small turns of the wheel add up to until they come to a whole day, and the kind of turn that they are. */
    let [turned, kind] = [0, ""];
    canvas.addEventListener(
      "wheel",
      (ev) => {
        if (!this.drawn.length) return;
        const { scale, v } = this;
        const now: Days = [v.lo, v.hi];
        // A pinch on a trackpad arrives as a wheel with the control key down.
        const zooms = ev.ctrlKey || ev.metaKey;
        if (!zooms && Math.abs(ev.deltaX) <= Math.abs(ev.deltaY)) return;
        ev.preventDefault();
        const turn = zooms ? "zoom" : "move";
        if (kind !== turn) [turned, kind] = [0, turn];
        turned += zooms ? clamp(ev.deltaY, -60, 60) : ev.deltaX;
        const to = zooms
          ? zoomed(now, dayAt(scale, across(ev)), Math.exp(turned * 0.008), v.well.days)
          : moved(now, (turned * (v.hi - v.lo + 1)) / (scale.x1 - scale.x0), v.well.days);
        if (to[0] === now[0] && to[1] === now[1]) return;
        turned = 0;
        this.can.days(to);
      },
      { passive: false },
    );
  }
}
