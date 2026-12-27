// Canvas drawing: record strips, a reading over time, the time axis, and a well's line on the health map.
import { clamp, dateOf, dayOf, formatNumber, niceStep, trustAt } from "./model";
import type { Field, Series, Trust, WellListing } from "./types";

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

/** Thin red stripes, for a value worked out from a faulty reading. */
function stripes(g: CanvasRenderingContext2D, colour: string): CanvasPattern | string {
  const dpr = devicePixelRatio || 1;
  const size = 4;
  const tile = document.createElement("canvas");
  tile.width = tile.height = Math.round(size * dpr);
  const x = tile.getContext("2d")!;
  x.scale(dpr, dpr);
  x.strokeStyle = colour;
  x.lineWidth = 1.2;
  x.beginPath();
  for (let o = -size; o <= size * 2; o += size) {
    x.moveTo(o, size);
    x.lineTo(o + size, 0);
  }
  x.stroke();
  const p = g.createPattern(tile, "repeat");
  if (!p) return colour;
  p.setTransform(new DOMMatrix().scale(1 / dpr));
  return p;
}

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

/**
 * One reading's record as a strip: a thin line where it passed, and a tall mark where it is suspect or failed. Height
 * carries the difference as well as colour, and a mark is never narrower than two pixels. `change` picks out the days on
 * which a reading that passed shows a real change in the well.
 */
export function strip(g: CanvasRenderingContext2D, s: Scale, trust: (day: number) => Trust, mid: number, tall: number, thin = 3, change: (day: number) => boolean = () => false): void {
  const marks: [Trust, number, number][] = [];
  const day = (s.x1 - s.x0) / (s.hi - s.lo + 1);
  const runs: [Trust, number, number][] = [];
  for (const run of spells(trust, s.lo, s.hi)) {
    // Dates the file leaves out would cut the strip into slivers, so a gap too narrow to see is closed.
    if (run[0] === "missing" && (run[2] - run[1] + 1) * day < 3) continue;
    const last = runs[runs.length - 1];
    if (last && last[0] === run[0]) last[2] = run[2];
    else runs.push([...run]);
  }
  const held = (t: Trust) => t !== "missing" && t !== "not_fitted";
  const first = runs.findIndex(([t]) => held(t));
  const last = runs.length - 1 - [...runs].reverse().findIndex(([t]) => held(t));
  runs.forEach(([t, from, to], i) => {
    const x = atDay(s, from);
    const w = atDay(s, to + 1) - x;
    if (t === "missing" && i > first && i < last && first >= 0) {
      // Days without a value, between days that have one.
      g.fillStyle = C["hair-2"];
      g.fillRect(x, Math.round(mid) - 0.5, w, 1);
    }
    if (!held(t)) return;
    if (t === "valid") {
      g.fillStyle = C["t-valid"];
      g.fillRect(x, mid - thin / 2, w + 0.3, thin);
    } else if (t === "allocated") {
      // An estimate: the same line, broken into dashes.
      g.fillStyle = C["t-allocated"];
      const step = 6;
      for (let px = Math.ceil(x / step) * step; px < x + w; px += step) g.fillRect(px, mid - thin / 2, Math.min(3.5, x + w - px), thin);
    } else marks.push([t, x, w]);
  });
  const mark = (x: number, w: number) => g.fillRect(w < 2 ? x + w / 2 - 1 : x, mid - tall / 2, Math.max(2, w), tall);
  g.fillStyle = C["t-change"];
  for (let d = s.lo; d <= s.hi; d++) {
    if (!change(d)) continue;
    const from = d;
    while (d < s.hi && change(d + 1)) d++;
    mark(atDay(s, from), atDay(s, d + 1) - atDay(s, from));
  }
  const order: Trust[] = ["suspect", "from_failed_input", "failed"];
  for (const kind of order) {
    const alike = marks.filter(([t]) => t === kind);
    if (!alike.length) continue;
    g.fillStyle = kind === "from_failed_input" ? stripes(g, C["t-failed"]) : C["t-" + kind];
    for (const [, x, w] of alike) mark(x, w);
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
      const month = first.toLocaleString("en-GB", { month: "short", timeZone: "UTC" });
      const year = first.getUTCFullYear();
      for (const date of weeks ? [1, 8, 15, 22] : [1]) {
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

/** A value on an axis, with as many decimals as its step needs. */
export function tickText(value: number, step: number): string {
  const decimals = [0, 1, 2, 3].find((n) => Math.abs(step * 10 ** n - Math.round(step * 10 ** n)) < 1e-6) ?? 3;
  return Math.abs(value) < step / 1e6 ? "0" : formatNumber(value, decimals);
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
}

export interface Drawn {
  Y: (value: number) => number;
  bot: number;
  top: number;
  /** The room the widest value on the axis takes. */
  wide: number;
}

/** Volumes and hours are amounts for a day. Everything else is a level. */
const isAmount = (field: Field, channel: string) => ["volume", "time"].includes(field.channels[channel].kind);

/** Whether each day of a stretch is wide enough on screen to be a bar of its own. */
const singly = (s: Scale) => (s.x1 - s.x0) / (s.hi - s.lo + 1) >= 3;

/**
 * Amounts as bars from zero, one for each day, in the colour of its label. Where a day is narrower than three pixels, each
 * pixel is the mean of its days, so years of stops and starts read as a level with gaps in it.
 */
function bars(g: CanvasRenderingContext2D, value: (day: number) => number | null, trust: (day: number) => Trust, s: Scale, Y: (value: number) => number): void {
  const zero = Y(0);
  const bar = (x: number, w: number, v: number) => g.fillRect(x, Math.min(zero, Y(v)), w, Math.abs(zero - Y(v)));
  if (singly(s)) {
    const wide = (s.x1 - s.x0) / (s.hi - s.lo + 1);
    for (let d = s.lo; d <= s.hi; d++) {
      const v = value(d);
      const t = trust(d);
      g.fillStyle = C[t === "suspect" ? "t-suspect" : "t-valid"];
      if (v) bar(atDay(s, d) + 0.5, wide - 1, v);
    }
    return;
  }
  g.fillStyle = C["t-valid"];
  for (let x = s.x0; x < s.x1; x++) {
    let sum = 0;
    let n = 0;
    for (let d = dayAt(s, x); d <= Math.max(dayAt(s, x), dayAt(s, x + 1) - 1); d++) {
      const v = value(d);
      if (v == null) continue;
      sum += v;
      n++;
    }
    if (n) bar(x, 1, sum / n);
  }
}

/** A reading over time. The line is what passed; a heavy red line is what failed; dots are what is suspect. */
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
  for (let d = s.lo; d <= s.hi; d++) {
    const value = v[d];
    if (value == null) continue;
    const t = at(d);
    if (t === "failed") {
      zero = true;
      continue;
    }
    if (t === "not_fitted") continue;
    mn = Math.min(mn, value);
    mx = Math.max(mx, value);
  }
  const amount = isAmount(field, channel);
  if (!isFinite(mn)) [mn, mx] = [0, 1];
  const largest = mx;
  if (field.channels[channel].kind === "index" && mx > mn) mx = indexTop(v.slice(s.lo, s.hi + 1).filter((x) => x != null));
  // An index is read as a share of what it was, so its axis starts at zero.
  if (zero || amount || field.channels[channel].kind === "index" || mn < (mx - mn) * 0.6) mn = Math.min(0, mn);
  if (mx === mn) mx = mn + 1;
  // The axis ends where the readings do, and the grid lines fall on round values inside it.
  const room = (mx - mn) * 0.05;
  const step = o.axis?.[2] ?? niceStep(mx - mn, o.lines ?? 4);
  const bot = o.axis?.[0] ?? (mn === 0 ? 0 : mn - room);
  const top = o.axis?.[1] ?? mx + room;
  const pad = 6;
  const free = (y: number) => o.top + pad + (1 - (y - bot) / (top - bot)) * (o.height - pad * 2);
  const Y = (y: number) => free(clamp(y, bot, top));

  let wide = 0;
  if (o.labels !== "none") {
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
      const text = tickText(y, step) + (o.unit && last ? " " + field.channels[channel].unit : "");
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
  const tall = largest > mx;
  if (tall) {
    // Values above the axis take the line out of the top of the chart.
    g.save();
    g.beginPath();
    g.rect(s.x0, o.top, s.x1 - s.x0, o.height);
    g.clip();
  }
  const high = tall ? free : Y;
  g.beginPath();
  let on = false;
  let from = 0;
  const closeDot = (d: number) => {
    // A reading that stands alone would have no length as a line.
    if (from === d) g.lineTo(X(d) + 0.6, high(v[d]!));
  };
  for (let d = s.lo; d <= s.hi && !amount; d++) {
    const value = v[d];
    if (value == null || unusable(at(d))) {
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
  if (tall) g.restore();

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
      if (before == null) g.moveTo(X(d) - 0.6, Y(v[d]!));
      else g.moveTo(X(before), Y(v[before]!));
      g.lineTo(X(d), Y(v[d]!));
    }
    g.stroke();
  }

  for (let d = s.lo; d <= s.hi && o.dots !== false; d++) {
    const t = at(d);
    const value = v[d];
    if (value == null || t === "valid" || t === "allocated" || unusable(t)) continue;
    // A bar carries its own colour, unless it is too short to see.
    if (amount && singly(s) && Math.abs(Y(0) - Y(value)) > 2) continue;
    g.fillStyle = t === "from_failed_input" ? C["t-failed"] : C["t-" + t];
    g.beginPath();
    g.arc(X(d), Y(value), 2.4, 0, 7);
    g.fill();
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
  return { Y, bot, top, wide };
}

// ---------- alarms ----------
/** A circle for an alarm: filled where something besides the readings backs it, and hollow where nothing does. */
export function ring(g: CanvasRenderingContext2D, x: number, y: number, full: boolean, r = 4.5): void {
  const circle = (radius: number, colour: string) => {
    g.fillStyle = colour;
    g.beginPath();
    g.arc(x, y, radius, 0, 7);
    g.fill();
  };
  circle(r + 2, C.bg);
  circle(r, C.ink);
  if (!full) circle(r - 1.5, C.bg);
}

/** Words on a chart, kept clear of the lines behind them. */
export function note(g: CanvasRenderingContext2D, text: string, x: number, y: number, align: CanvasTextAlign, colour = "ink-2"): void {
  g.font = `13px ${FONT}`;
  g.textAlign = align;
  g.textBaseline = "alphabetic";
  g.lineJoin = "round";
  g.lineWidth = 5;
  g.strokeStyle = C.bg;
  g.strokeText(text, x, y);
  g.fillStyle = C[colour];
  g.fillText(text, x, y);
}

// ---------- real changes and the health map ----------
/** The least width of a mark, so that one day still shows in a picture of eight years. */
const LEAST = 2;

/** Blue marks for stretches of days on which the well itself changed, `tall` pixels high and hung from `top`. */
export function changeMarks(g: CanvasRenderingContext2D, s: Scale, stretches: [number, number][], top: number, tall: number): void {
  g.fillStyle = C["t-change"];
  for (const [from, to] of stretches) {
    if (to < s.lo || from > s.hi) continue;
    const x = Math.max(s.x0, atDay(s, from));
    const w = Math.min(s.x1, atDay(s, to + 1)) - x;
    g.fillRect(w < LEAST ? x + (w - LEAST) / 2 : x, top, Math.max(LEAST, w), tall);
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
  for (const kind of ["suspect", "failed"] as const) {
    let last: { x: number; w: number; h: number; y: number; i: number } | null = null;
    const put = () => last && g.fillRect(last.x, last.y - last.h, last.w, last.h);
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
