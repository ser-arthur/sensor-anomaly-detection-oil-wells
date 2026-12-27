// Canvas drawing: a reading over time, its whole record in small, the time axis, and a well's line on the health map.
import { clamp, dateOf, dayOf, formatDate, formatNumber, niceStep, trustAt } from "./model";
import { crosses } from "./naming";
import type { Behind, Field, Series, Trust, WellListing } from "./types";

/** The theme's colours, read from CSS each time the page is drawn. */
export const C: Record<string, string> = {};
const NAMES = ["bg", "hair", "hair-2", "ink", "ink-2", "ink-3", "line", "t-valid", "t-allocated", "t-suspect", "t-failed", "t-change"];

export function readColours(): void {
  const cs = getComputedStyle(document.documentElement);
  for (const k of NAMES) C[k] = cs.getPropertyValue("--" + k).trim();
}

export const FONT = "'IBM Plex Sans', Arial, sans-serif";

export interface Surface {
  g: CanvasRenderingContext2D;
  w: number;
  h: number;
}

/** Sizes a canvas to a box in CSS pixels at the screen's density, and clears it. */
export function setup(canvas: HTMLCanvasElement, w: number, h: number): Surface {
  const dpr = devicePixelRatio || 1;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + "px";
  canvas.style.height = h + "px";
  const g = canvas.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w, h };
}

/** A stretch of days on screen: which days, and where they start and end. */
export interface Scale {
  lo: number;
  hi: number;
  x0: number;
  x1: number;
}

export const atDay = (s: Scale, day: number) => s.x0 + ((day - s.lo) / Math.max(1, s.hi - s.lo + 1)) * (s.x1 - s.x0);
export const dayAt = (s: Scale, x: number) => clamp(Math.floor(s.lo + ((x - s.x0) / (s.x1 - s.x0)) * (s.hi - s.lo + 1)), s.lo, s.hi);

/** How far to the side of a day's mark a pointer can be and still mean that day, and how far from its point in all, in pixels. */
const [ASIDE, NEAR] = [4, 24];
/** How much closer than it is a flagged day counts, since its dot is what a visitor aims at. */
const PULL = 3;

/** What a pointer can be meant for on a chart: the height of a day's point where it has one of its own, and whether the day has a value and a flag. */
export interface Aim {
  point: (day: number) => number | null;
  held: (day: number) => boolean;
  flagged: (day: number) => boolean;
}

/**
 * The day that a pointer is meant for. Where days are narrower than a few pixels, it is the one whose point on the chart is
 * closest to the pointer, so that the foot of a short dip can be read. Away from the points it is the closest flagged day
 * within those few pixels, then the closest one with a value, and else the day under the pointer.
 */
export function aimed(s: Scale, { x, y }: { x: number; y: number }, { point, held, flagged }: Aim): number {
  const day = dayAt(s, clamp(x, s.x0, s.x1 - 1));
  const reach = Math.floor((ASIDE * (s.hi - s.lo)) / (s.x1 - s.x0));
  const days = Array.from({ length: 2 * reach + 1 }, (_, i) => day - reach + i)
    .filter((d) => d >= s.lo && d <= s.hi)
    .sort((a, b) => Math.abs(a - day) - Math.abs(b - day));
  const off = days.map((d) => {
    const at = point(d);
    return at == null ? Infinity : Math.hypot(atDay(s, d + 0.5) - x, at - y) - (flagged(d) ? PULL : 0);
  });
  const least = Math.min(...off);
  if (least <= NEAR) return days[off.indexOf(least)];
  return days.find(flagged) ?? days.find(held) ?? day;
}

/** The number of pixels of the screen, or of a picture, for each pixel of the page. */
const sharpness = (g: CanvasRenderingContext2D): number => g.getTransform().a;
/** The width of a column of a picture: about one pixel of the page, as a whole number of pixels of the screen, since columns that end inside one show seams between them. */
const columnOf = (k: number): number => Math.max(1, Math.round(k)) / k;
/** Moves the edges of a block to the closest pixels of the screen, so that blocks side by side meet without a seam. */
const snap = (at: number, k: number): number => Math.round(at * k) / k;

/** Runs of days with the same trust. */
function* spells(trust: (day: number) => Trust, lo: number, hi: number): Generator<[Trust, number, number]> {
  let from = lo;
  let now = trust(lo);
  for (let d = lo + 1; d <= hi + 1; d++) {
    const next = d <= hi ? trust(d) : null;
    if (next === now) continue;
    yield [now, from, d - 1];
    if (next) now = next;
    from = d;
  }
}

const FAILED: Trust[] = ["failed", "from_failed_input"];
const EMPTY: Trust[] = ["missing", "not_fitted"];

/**
 * One reading's whole record in a few dozen pixels: a thin line for the days with a value, and on it a mark for each pixel
 * whose days hold a flagged reading. The mark is as tall as the share of those days that is flagged, but never too short to see.
 */
export function history(g: CanvasRenderingContext2D, w: number, h: number, days: number, trust: (day: number) => Trust): void {
  const [thin, least] = [2, 6];
  // The days without a value keep a faint line, so that every picture runs over the whole record.
  g.fillStyle = C["hair-2"];
  g.fillRect(0, h - 1, w, 1);
  const wide = columnOf(sharpness(g));
  const columns = Math.floor(w / wide + 1e-6);
  for (let i = 0; i < columns; i++) {
    const x = i * wide;
    const count = { held: 0, suspect: 0, failed: 0 };
    for (let d = Math.floor((i * days) / columns); d < Math.floor(((i + 1) * days) / columns); d++) {
      const t = trust(d);
      if (EMPTY.includes(t)) continue;
      count.held++;
      if (t === "suspect") count.suspect++;
      else if (FAILED.includes(t)) count.failed++;
    }
    const { held, suspect, failed } = count;
    if (!held) continue;
    if (!suspect && !failed) {
      g.fillStyle = C["t-valid"];
      g.fillRect(x, h - thin, wide, thin);
      continue;
    }
    const tall = Math.max(least, Math.round((h * (suspect + failed)) / held));
    const red = Math.round((tall * failed) / (suspect + failed));
    g.fillStyle = C["t-failed"];
    if (red) g.fillRect(x, h - red, wide, red);
    g.fillStyle = C["t-suspect"];
    if (tall > red) g.fillRect(x, h - tall, wide, tall - red);
  }
}

/** Labels for the time axis: years, months or days, spaced to fit. Each label carries its year only where it's needed. */
export function ticks(start: string, s: Scale): [number, string][] {
  const span = s.hi - s.lo;
  const out: { d: number; text: string; year: number }[] = [];
  const a = dateOf(start, s.lo);
  const b = dateOf(start, s.hi);
  const weeks = span < 45;
  if (span > 1400) {
    for (let y = a.getUTCFullYear(); y <= b.getUTCFullYear() + 1; y++) {
      const d = dayOf(start, y + "-01-01");
      if (d > s.lo && d < s.hi) out.push({ d, text: String(y), year: y });
    }
  } else {
    const every = span > 640 ? 6 : span > 240 ? 3 : 1;
    for (let i = 0; i < 40; i++) {
      const first = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + i, 1));
      const d = dayOf(start, first.toISOString().slice(0, 10));
      if (d > s.hi) break;
      if (first.getUTCMonth() % every !== 0) continue;
      const month = formatDate(start, d, { day: undefined, month: "short", year: undefined });
      const year = first.getUTCFullYear();
      const length = new Date(Date.UTC(year, first.getUTCMonth() + 1, 0)).getUTCDate();
      for (const date of span < 16 ? Array.from({ length }, (_, k) => k + 1) : weeks ? [1, 8, 15, 22] : [1]) {
        const day = d + date - 1;
        if (day < s.lo || day > s.hi) continue;
        out.push({ d: day, text: (weeks ? date + " " : "") + month, year });
      }
    }
  }
  const gap = span > 1400 ? 44 : weeks ? 64 : 60;
  const kept: [number, string][] = [];
  let last = { x: -Infinity, half: 0, year: 0 };
  for (const { d, text, year } of out) {
    const label = span > 1400 || year === last.year ? text : text + " " + year;
    // A character is about seven pixels wide, and a date at the left edge is written to the right of its place.
    const half = label.length * 3.5;
    const x = Math.max(atDay(s, d), s.x0 + half);
    if (x - last.x < Math.max(gap, last.half + half + 10) || x > s.x1 - 18) continue;
    kept.push([d, label]);
    last = { x, half, year };
  }
  return kept;
}

/** A value on an axis, with as many decimals as its step needs. An axis that runs past ten thousand counts in thousands, "250k", since the whole numbers would need more room than there is beside a chart. */
export function tickText(value: number, step: number, top = 0): string {
  const unit = top > 10000 ? 1000 : 1;
  const [v, each] = [value / unit, step / unit];
  const decimals = [0, 1, 2, 3].find((n) => Math.abs(each * 10 ** n - Math.round(each * 10 ** n)) < 1e-6) ?? 3;
  return Math.abs(v) < each / 1e6 ? "0" : formatNumber(v, decimals) + (unit > 1 ? "k" : "");
}

/**
 * The top of the axis for a productivity index. It divides by a difference in pressure, so on a few days when the
 * difference is small it runs to many times its usual size and would flatten the rest of the record.
 */
export function indexTop(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const largest = sorted[sorted.length - 1];
  const usual = sorted[Math.floor(0.975 * (sorted.length - 1))];
  return largest > 2 * usual ? 1.25 * usual : largest;
}

const unusable = (t: Trust) => t === "failed" || t === "missing" || t === "not_fitted";

export interface LineOptions {
  top: number;
  height: number;
  /** Where the values of the axis stand: outside the chart on either side, or nowhere. */
  labels?: "left" | "right" | "none";
  size?: number;
  lw?: number;
  lines?: number;
  unit?: boolean;
  /** The bottom, top and step of the value axis, when two charts have to share one. */
  axis?: [number, number, number];
  /** False leaves out the dots on suspect readings, where a chart is about something else. */
  dots?: boolean;
  /** Draws the line in a quieter grey, for a reading that stands beside the one in question. */
  quiet?: boolean;
  /** The days on which the well itself changed, such as a shut-in. The line to them is drawn in the colour of a real change. */
  change?: (day: number) => boolean;
  /** The days whose valid readings set the axis, where the others would make it too coarse. The line runs out of the chart on those. */
  fit?: (day: number) => boolean;
  /** Where the line at the picked day stands. No value is written across it. */
  upright?: number;
}

export interface Drawn {
  Y: (value: number) => number;
  bot: number;
  top: number;
  /** The room the widest value on the axis takes. */
  wide: number;
  /** Whether the reading has no value on any of the days. */
  empty: boolean;
}

/** Volumes and hours are amounts for a day. Everything else is a level. */
export const isAmount = (field: Field, channel: string) => ["volume", "time"].includes(field.channels[channel].kind);

/** Which end of its axis a value lies beyond: the top, the bottom or neither. */
export const beyondAxis = (value: number, { bot, top }: Pick<Drawn, "bot" | "top">): "top" | "bot" | null => (value > top ? "top" : value < bot ? "bot" : null);

/** Draws a dot at a value, or an arrow at the end of the axis that points on to a value beyond it. */
export function dot(g: CanvasRenderingContext2D, x: number, y: number, r: number, beyond: ReturnType<typeof beyondAxis>): void {
  g.beginPath();
  if (beyond) {
    const up = beyond === "top" ? 1 : -1;
    g.moveTo(x - r - 1, y + up * r);
    g.lineTo(x + r + 1, y + up * r);
    g.lineTo(x, y - up * r);
    g.closePath();
  } else g.arc(x, y, r, 0, 7);
  g.fill();
}

/** A stretch of days on which a line is out of its chart: the end that it left through, and the day and size of its furthest value. */
export interface Outing {
  end: "top" | "bot";
  day: number;
  value: number;
}

/** The stretches on which a line runs out of its chart. A day with no value doesn't end one. */
export function outings(value: (day: number) => number | null, axis: Pick<Drawn, "bot" | "top">, { lo, hi }: Pick<Scale, "lo" | "hi">): Outing[] {
  const found: Outing[] = [];
  let within = true;
  for (let day = lo; day <= hi; day++) {
    const v = value(day);
    if (v == null) continue;
    const end = beyondAxis(v, axis);
    const now = found[found.length - 1];
    if (end && (within || now.end !== end)) found.push({ end, day, value: v });
    else if (end && (end === "top" ? v > now.value : v < now.value)) Object.assign(now, { day, value: v });
    within = !end;
  }
  return found;
}

/** How far from its arrow a value can stand, on either side of it, from the closest place on. */
const BESIDE = [8, 14, 20].flatMap((far) => [far, -far]);

/** Writes the furthest value beside its arrow at each end of a chart that a line runs out of. It stands where it covers neither the line nor another arrow, and is left out where there is no such place. */
function howFar(g: CanvasRenderingContext2D, out: Outing[], s: Scale, places: ([number, number] | null)[], at: (o: Outing) => [x: number, y: number, text: string], upright = -1): void {
  for (const end of ["top", "bot"] as const) {
    const here = out.filter((o) => o.end === end).sort((a, b) => (end === "top" ? b.value - a.value : a.value - b.value));
    if (!here.length) continue;
    const [x, y, text] = at(here[0]);
    const base = y + (end === "top" ? 6 : 4);
    g.font = `13px ${FONT}`;
    const wide = g.measureText(text).width;
    const free = BESIDE.find((far) => {
      const [left, right] = far > 0 ? [x + far, x + far + wide] : [x + far - wide, x + far];
      const within = (at: number, room: number) => at > left - room && at < right + room;
      return left > s.x0 && right < s.x1 && !within(upright, 3) && !here.some((o) => within(at(o)[0], 5)) && !crosses(places, { left: left - 2, top: base - 11, right: right + 2, bottom: base + 2 });
    });
    if (free) note(g, text, x + free, base, free > 0 ? "left" : "right", "ink-3", false);
  }
}

/** Whether each day of a stretch is wide enough on screen to be a bar of its own. */
const singly = (s: Scale) => (s.x1 - s.x0) / (s.hi - s.lo + 1) >= 3;

/**
 * Amounts as bars from zero, one for each day, in the colour of its label. Where a day is narrower than three pixels, each
 * pixel is the mean of its days, so years of stops and starts read as a level with gaps in it.
 */
function bars(g: CanvasRenderingContext2D, value: (day: number) => number | null, trust: (day: number) => Trust, s: Scale, Y: (value: number) => number): void {
  const zero = Y(0);
  const k = sharpness(g);
  const wide = columnOf(k);
  const bar = (from: number, to: number, v: number) => g.fillRect(from, Math.min(zero, Y(v)), to - from, Math.abs(zero - Y(v)));
  if (singly(s)) {
    for (let d = s.lo; d <= s.hi; d++) {
      const v = value(d);
      const t = trust(d);
      g.fillStyle = C[t === "suspect" ? "t-suspect" : "t-valid"];
      if (v) bar(snap(atDay(s, d), k), snap(atDay(s, d + 1), k) - wide, v);
    }
    return;
  }
  g.fillStyle = C["t-valid"];
  const start = snap(s.x0, k);
  for (let i = 0; start + i * wide < s.x1 - 1e-6; i++) {
    const x = start + i * wide;
    let sum = 0;
    let n = 0;
    for (let d = dayAt(s, x); d <= Math.max(dayAt(s, x), dayAt(s, x + wide) - 1); d++) {
      const v = value(d);
      if (v == null) continue;
      sum += v;
      n++;
    }
    if (n) bar(x, x + wide, sum / n);
  }
}

/** The step of an axis over some span: a round one that gives about as many grid lines as asked for, and at least two, since one value alone gives no scale. */
export function stepFor([bot, top]: [number, number], span: number, lines: number): number {
  const count = (step: number) => Math.floor(top / step + 1e-9) - Math.ceil(bot / step - 1e-9) + 1;
  let step = niceStep(span, lines);
  for (let more = 1; count(step) < 2 && more < 8; more++) step = niceStep(span, lines + more);
  return step;
}

/** Days in a row that were calculated from a failed input are a red line once there are this many of them. Fewer are dots. */
const RUN = 3;

/** A reading over time. The line is what passed, a heavy red line is what failed, and dots are what is suspect. A thin red line was calculated from a failed input. */
export function line(
  g: CanvasRenderingContext2D,
  field: Field,
  series: Series,
  channel: string,
  s: Scale,
  events: boolean,
  o: LineOptions,
): Drawn {
  const v = series.channels[channel].v;
  const at = (d: number) => trustAt(field, series, channel, d, events);
  const X = (d: number) => atDay(s, d + 0.5);
  let mn = Infinity;
  let mx = -Infinity;
  let zero = false;
  const fits = (d: number) => !!o.fit?.(d) && v[d] != null && at(d) === "valid";
  const fitted = Array.from({ length: s.hi - s.lo + 1 }, (_, i) => s.lo + i).some(fits);
  /** Widens the axis to the readings of some days. */
  const reach = (from: number, to: number) => {
    for (let d = from; d <= to; d++) {
      const value = v[d];
      if (value == null || (fitted && !fits(d))) continue;
      const t = at(d);
      if (t === "failed") {
        zero = true;
        continue;
      }
      if (t === "not_fitted") continue;
      mn = Math.min(mn, value);
      mx = Math.max(mx, value);
    }
  };
  reach(s.lo, s.hi);
  const amount = isAmount(field, channel);
  const empty = !zero && !isFinite(mn);
  // Zeros alone say nothing of the scale, so days that hold nothing else have the one of the well's whole record.
  const zeros = !empty && (!isFinite(mn) || (mn === 0 && mx === 0));
  const [first, last] = zeros ? [0, v.length - 1] : [s.lo, s.hi];
  if (zeros) reach(first, last);
  const runs = amount ? [] : [...spells(at, s.lo, s.hi)].filter(([t, a, b]) => t === "from_failed_input" && b - a + 1 >= RUN);
  const inRun = new Set(runs.flatMap(([, a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i)));
  if (!isFinite(mn)) [mn, mx] = [0, 1];
  const largest = mx;
  if (field.channels[channel].kind === "index" && mx > mn) mx = indexTop(v.slice(first, last + 1).filter((x) => x != null));
  // An index is read as a share of what it was, so its axis starts at zero.
  if (zero || amount || field.channels[channel].kind === "index" || mn < (mx - mn) * 0.6) mn = Math.min(0, mn);
  if (mx === mn) mx = mn + 1;
  // The axis ends where the readings do, and the grid lines fall on round values inside it.
  const room = (mx - mn) * 0.05;
  const bot = o.axis?.[0] ?? (mn === 0 ? 0 : mn - room);
  const top = o.axis?.[1] ?? mx + room;
  const step = o.axis?.[2] ?? stepFor([bot, top], mx - mn, o.lines ?? 4);
  const pad = 6;
  const free = (y: number) => o.top + pad + (1 - (y - bot) / (top - bot)) * (o.height - pad * 2);
  const Y = (y: number) => free(clamp(y, bot, top));

  let wide = 0;
  if (o.labels !== "none" && !empty) {
    g.font = `${o.size ?? 13}px ${FONT}`;
    g.textBaseline = "middle";
    // Adding zero turns the minus zero that rounding can leave into a plain one.
    for (let y = Math.ceil(bot / step - 1e-9) * step + 0; y <= top + 1e-9; y += step) {
      const yy = Math.round(Y(y)) + 0.5;
      g.strokeStyle = C.hair;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(s.x0, yy);
      g.lineTo(s.x1, yy);
      g.stroke();
      const last = y + step > top + 1e-9;
      const text = tickText(y, step, top) + (o.unit && last ? " " + field.channels[channel].unit : "");
      g.fillStyle = C["ink-3"];
      g.textAlign = o.labels === "right" ? "left" : "right";
      g.fillText(text, o.labels === "right" ? s.x1 + 8 : s.x0 - 12, yy);
      wide = Math.max(wide, g.measureText(text).width);
    }
  }

  if (amount) bars(g, (d) => (unusable(at(d)) ? null : v[d]), at, s, Y);
  const crowd = (s.hi - s.lo + 1) / (s.x1 - s.x0);
  g.strokeStyle = o.quiet ? C["ink-3"] : C.line;
  g.lineWidth = Math.max(0.9, (o.lw ?? 1.5) - Math.max(0, crowd - 1.5) * 0.2);
  g.lineJoin = "round";
  g.lineCap = "round";
  const beyond = fitted || largest > mx;
  if (beyond) {
    // Values that the axis doesn't reach take the line out of the chart.
    g.save();
    g.beginPath();
    g.rect(s.x0, o.top, s.x1 - s.x0, o.height);
    g.clip();
  }
  const high = beyond ? free : Y;
  g.beginPath();
  let on = false;
  let from = 0;
  const closeDot = (d: number) => {
    // A reading that stands alone would have no length as a line.
    if (from === d) g.lineTo(X(d) + 0.6, high(v[d]!));
  };
  for (let d = s.lo; d <= s.hi && !amount; d++) {
    const value = v[d];
    if (value == null || unusable(at(d)) || inRun.has(d)) {
      if (on) closeDot(d - 1);
      on = false;
      continue;
    }
    if (on) g.lineTo(X(d), high(value));
    else {
      g.moveTo(X(d), high(value));
      from = d;
    }
    on = true;
  }
  if (on) closeDot(s.hi);
  g.stroke();
  g.strokeStyle = C["t-failed"];
  g.beginPath();
  for (const [, a, b] of runs) for (let d = a; d <= b; d++) if (v[d] != null) g[d === a ? "moveTo" : "lineTo"](X(d), Y(v[d]!));
  g.stroke();

  if (o.change && amount) {
    // Nothing flows from a closed well, so its zeros are drawn as readings of their own.
    g.fillStyle = C["t-change"];
    for (let d = s.lo; d <= s.hi; d++) if (o.change(d) && v[d] === 0) g.fillRect(atDay(s, d), Y(0) - 2, Math.max(1, atDay(s, d + 1) - atDay(s, d)), 2);
  }
  if (o.change && !amount) {
    g.strokeStyle = C["t-change"];
    g.beginPath();
    for (let d = s.lo; d <= s.hi; d++) {
      if (!o.change(d) || v[d] == null || unusable(at(d))) continue;
      const before = d > s.lo && v[d - 1] != null && ["valid", "allocated"].includes(at(d - 1)) ? d - 1 : null;
      if (before == null) g.moveTo(X(d) - 0.6, high(v[d]!));
      else g.moveTo(X(before), high(v[before]!));
      g.lineTo(X(d), high(v[d]!));
    }
    g.stroke();
  }
  if (beyond) g.restore();

  for (let d = s.lo; d <= s.hi && o.dots !== false; d++) {
    const t = at(d);
    const value = v[d];
    if (value == null || t === "valid" || t === "allocated" || unusable(t) || inRun.has(d)) continue;
    // A bar carries its own colour, unless it is too short to see.
    if (amount && singly(s) && Math.abs(Y(0) - Y(value)) > 2) continue;
    g.fillStyle = t === "from_failed_input" ? C["t-failed"] : C["t-" + t];
    dot(g, X(d), Y(value), 2.4, beyondAxis(value, { bot, top }));
  }
  if (beyond && o.labels !== "none") {
    const out = outings((d) => (at(d) === "valid" ? v[d] : null), { bot, top }, s);
    g.fillStyle = C["ink-3"];
    for (const { end, day, value } of out) dot(g, X(day), Y(value), 2.4, end);
    const places = Array.from({ length: s.hi - s.lo + 1 }, (_, i): [number, number] | null => {
      const [d, value] = [s.lo + i, v[s.lo + i]];
      return value == null || unusable(at(d)) || inRun.has(d) ? null : [X(d), free(value)];
    });
    howFar(g, out, s, places, ({ day, value }) => [X(day), Y(value), tickText(value, step, top)], o.upright);
  }

  g.strokeStyle = C["t-failed"];
  g.lineWidth = 3;
  g.lineCap = "butt";
  const failed: [number, number][] = [];
  for (const [t, a, b] of spells(at, s.lo, s.hi)) {
    if (t !== "failed") continue;
    const last = failed[failed.length - 1];
    // Dates the file leaves out would cut the line into beads, so a gap too narrow to see is closed.
    if (last && atDay(s, a) - atDay(s, last[1] + 1) < 3 && v.slice(last[1] + 1, a).every((x) => x == null)) last[1] = b;
    else failed.push([a, b]);
  }
  for (const [a, b] of failed) {
    // From the middle of the first day to the end of the last. One day alone is kept long enough to see.
    g.beginPath();
    g.moveTo(a === b ? Math.min(X(a) - 1, atDay(s, a)) : X(a), Y(v[a] ?? 0));
    for (let d = a; d <= b; d++) if (v[d] != null) g.lineTo(X(d), Y(v[d]!));
    g.lineTo(Math.max(X(b) + 1, atDay(s, b + 1)), Y(v[b] ?? 0));
    g.stroke();
  }
  return { Y, bot, top, wide, empty };
}

// ---------- alarms ----------
/** A circle for an alarm: filled where the crew's work explains it, half filled where both AI agents marked the change too, and hollow where nothing else points to it. */
export function ring(g: CanvasRenderingContext2D, x: number, y: number, behind: Behind, r = 4.5): void {
  const circle = (radius: number, colour: string, from = 0) => {
    g.fillStyle = colour;
    g.beginPath();
    g.arc(x, y, radius, from, from ? from + Math.PI : 7);
    g.fill();
  };
  circle(r + 2, C.bg);
  circle(r, C.ink);
  if (behind === "nothing") circle(r - 1.5, C.bg);
  // The right half is hollow.
  if (behind === "marked") circle(r - 1.5, C.bg, -Math.PI / 2);
}

/** Sets places along a line apart, so that no two are closer than `least`. They keep their order, and move as little as they can. */
export function apart(places: number[], least: number): number[] {
  // Places that would run into each other move as one group, evenly spaced around the middle of where they were.
  const groups: { sum: number; size: number }[] = [];
  for (const [i, place] of places.entries()) {
    let group = { sum: place - i * least, size: 1 };
    for (let last = groups.at(-1); last && last.sum / last.size > group.sum / group.size; last = groups.at(-1)) {
      groups.pop();
      group = { sum: last.sum + group.sum, size: last.size + group.size };
    }
    groups.push(group);
  }
  return groups.flatMap(({ sum, size }) => Array<number>(size).fill(sum / size)).map((place, i) => place + i * least);
}

/** Words on a chart. An edge in the colour of the page keeps them clear of the lines behind them, unless `clear` is false: on a coloured band the edge would show. */
export function note(g: CanvasRenderingContext2D, text: string, x: number, y: number, align: CanvasTextAlign, colour = "ink-2", clear = true): void {
  g.font = `13px ${FONT}`;
  g.textAlign = align;
  g.textBaseline = "alphabetic";
  if (clear) {
    g.lineJoin = "round";
    g.lineWidth = 5;
    g.strokeStyle = C.bg;
    g.strokeText(text, x, y);
  }
  g.fillStyle = C[colour];
  g.fillText(text, x, y);
}

// ---------- real changes and the health map ----------
/** The least width of a mark, so that one day still shows in a picture of eight years. */
const LEAST = 2;

/** Blue marks for stretches of days on which the well itself changed, `tall` pixels high and hung from `top`. */
export function changeMarks(g: CanvasRenderingContext2D, s: Scale, stretches: [number, number][], top: number, tall: number): void {
  g.fillStyle = C["t-change"];
  const k = sharpness(g);
  for (const [from, to] of stretches) {
    if (to < s.lo || from > s.hi) continue;
    const [a, b] = [Math.max(s.x0, atDay(s, from)), Math.min(s.x1, atDay(s, to + 1))];
    const more = Math.max(0, LEAST - (b - a)) / 2;
    const [left, right] = [a - more, b + more].map((at) => snap(at, k));
    g.fillRect(left, top, right - left, tall);
  }
}

/** The file leaves out some dates. A gap of up to this many days isn't shown in a picture of eight years. */
const OUT = 21;
/** The number of readings, flagged on one day, that fills a line. A stopped recording system holds six or seven. */
const FULL = 7;
/** The thickness of a well's line. */
const THIN = 3;

/**
 * One well's line on the health map: thin for every day with a reading, and on it a mark as tall as the number of readings
 * that are flagged that day. A dead gauge is a long low band, and a stopped recording system is a spike. The days the well
 * was closed hang under the line. `offset` is the day of the picture that the well's record starts on.
 */
export function wellRow(g: CanvasRenderingContext2D, s: Scale, offset: number, { flagged, closed }: WellListing, base: number, tall: number): void {
  g.fillStyle = C["t-valid"];
  const held: [number, number][] = [];
  for (const [from, to] of flagged) {
    const last = held[held.length - 1];
    if (last && from - last[1] <= OUT) last[1] = to;
    else held.push([from, to]);
  }
  for (const [from, to] of held) {
    const x = atDay(s, from + offset);
    g.fillRect(x, base - THIN, Math.max(1, atDay(s, to + 1 + offset) - x), THIN);
  }
  changeMarks(g, s, closed.map(([from, to]) => [from + offset, to + offset]), base + 2, 5);

  const unit = tall / FULL;
  const k = sharpness(g);
  for (const kind of ["suspect", "failed"] as const) {
    let last: { x: number; w: number; h: number; y: number; i: number } | null = null;
    const put = () => {
      if (!last) return;
      const [left, right, foot, head] = [last.x, last.x + last.w, last.y, last.y - last.h].map((at) => snap(at, k));
      g.fillRect(left, head, right - left, foot - head);
    };
    g.fillStyle = C["t-" + kind];
    flagged.forEach(([from, to, failed, suspect], i) => {
      const n = kind === "failed" ? failed : suspect;
      if (!n) return;
      const x = atDay(s, from + offset);
      const w = atDay(s, to + 1 + offset) - x;
      // Suspect readings stand on top of the failed ones.
      const under = kind === "suspect" ? Math.min(FULL, failed) : 0;
      const next = { x: w < LEAST ? x + (w - LEAST) / 2 : x, w: Math.max(LEAST, w), h: Math.max(THIN + 1, Math.min(FULL - under, n) * unit), y: base - under * unit, i };
      // Neighbours of one height are one mark: those that touch on screen, and those with nothing between them but dates the file leaves out.
      const near = last && (next.x - (last.x + last.w) < LEAST * 0.75 || (last.i === i - 1 && from - flagged[last.i][1] <= OUT));
      if (last && near && last.h === next.h && last.y === next.y) {
        last.w = next.x + next.w - last.x;
        last.i = i;
      } else {
        put();
        last = next;
      }
    });
    put();
  }
}
