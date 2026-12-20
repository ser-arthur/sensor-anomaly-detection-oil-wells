// Canvas drawing: a reading over time, its axis, and the hatched fills of the health map.
import { phone } from "./dom";
import { clamp, dateOf, dayOf, formatNumber, niceStep, trustAt } from "./model";
import type { Field, Series, Trust } from "./types";

/** The theme's colours, read from CSS each time the page is drawn. */
export const C: Record<string, string> = {};

export function readColours(): void {
  const cs = getComputedStyle(document.documentElement);
  for (const k of ["t-valid", "t-allocated", "t-suspect", "t-failed", "t-notfitted", "ctx-on", "ctx-part", "ctx-off",
    "line", "ink", "ink-2", "ink-3", "hair", "hair-2", "bg", "panel", "shade"]) {
    C[k] = cs.getPropertyValue("--" + k).trim();
  }
}

export interface Surface {
  g: CanvasRenderingContext2D;
  w: number;
  h: number;
}

/** Sizes a canvas to its box at the screen's pixel density. */
export function setup(canvas: HTMLCanvasElement, height?: number): Surface {
  const dpr = devicePixelRatio || 1;
  const box = canvas.getBoundingClientRect();
  const h = height ?? box.height;
  canvas.width = Math.round(box.width * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.height = h + "px";
  const g = canvas.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w: box.width, h };
}

function hatch(g: CanvasRenderingContext2D, colour: string, width: number): CanvasPattern | string {
  const dpr = devicePixelRatio || 1;
  const size = 5;
  const tile = document.createElement("canvas");
  tile.width = tile.height = Math.round(size * dpr);
  const x = tile.getContext("2d")!;
  x.scale(dpr, dpr);
  x.fillStyle = C.panel;
  x.fillRect(0, 0, size, size);
  x.strokeStyle = colour;
  x.lineWidth = width;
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

/** The fill of a trust label on the health map. */
export function mapFill(g: CanvasRenderingContext2D, t: Trust): CanvasPattern | string {
  if (t === "from_failed_input") return hatch(g, C["t-failed"], 1.6);
  if (t === "not_fitted") return hatch(g, C["t-notfitted"], 1.1);
  return C["t-" + t];
}

/**
 * Labels for a time axis over [lo, hi], spaced to fit: years for a long stretch, months for a shorter one and
 * days for a few weeks. The first label of a new year carries the year. When every label falls in one year, the
 * first of them does.
 */
export function ticks(start: string, lo: number, hi: number, width: number): [number, string][] {
  const span = hi - lo;
  const out: { d: number; text: string; year: number }[] = [];
  const a = dateOf(start, lo);
  const b = dateOf(start, hi);
  const weeks = span < 45;
  if (span > 500) {
    for (let y = a.getUTCFullYear(); y <= b.getUTCFullYear() + 1; y++) {
      const d = dayOf(start, y + "-01-01");
      if (d > lo && d < hi) out.push({ d, text: String(y), year: y });
    }
  } else {
    const every = span > 240 ? 3 : 1;
    for (let i = 0; i < 40; i++) {
      const first = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + i, 1));
      const d = dayOf(start, first.toISOString().slice(0, 10));
      if (d > hi) break;
      if (first.getUTCMonth() % every !== 0) continue;
      const month = first.toLocaleString("en-GB", { month: "short", timeZone: "UTC" });
      const year = first.getUTCFullYear();
      for (const date of weeks ? [1, 8, 15, 22] : [1]) {
        const day = d + date - 1;
        if (day < lo || day > hi) continue;
        out.push({ d: day, text: (weeks ? date + " " : "") + month, year });
      }
    }
  }
  let last = -1e9;
  const gap = weeks ? 64 : phone() ? 46 : 44;
  const kept = out.filter(({ d }) => {
    const x = ((d - lo) / Math.max(1, hi - lo)) * width;
    if (x - last < gap) return false;
    last = x;
    return true;
  });
  if (span > 500) return kept.map(({ d, text }) => [d, text]);
  const oneYear = kept.every((t) => t.year === kept[0].year);
  return kept.map(({ d, text, year }, i) => {
    const dated = i ? year !== kept[i - 1].year : oneYear || text === "Jan" || text === "1 Jan";
    return [d, dated ? text + " " + year : text];
  });
}

export interface LineOptions {
  height: number;
  pad: { l: number; r: number; t: number; b: number };
  grid?: boolean;
  area?: boolean;
  axis?: boolean;
  lw?: number;
  failW?: number;
  dot?: number;
}

export interface Drawn {
  g: CanvasRenderingContext2D;
  X: (day: number) => number;
  Y: (value: number) => number;
  h: number;
  cw: number;
}

const unusable = (t: Trust) => t === "failed" || t === "missing" || t === "not_fitted";

/**
 * One channel over [lo, hi]. Valid and allocated readings are a line, failed readings a heavy red line,
 * and the other flags points in their colour.
 */
export function lineChart(
  canvas: HTMLCanvasElement,
  field: Field,
  series: Series,
  channel: string,
  lo: number,
  hi: number,
  events: boolean,
  o: LineOptions,
): Drawn {
  const { g, w: cw, h } = setup(canvas, o.height);
  const pad = o.pad;
  const v = series.channels[channel].v;
  const unit = field.channels[channel].unit;
  const at = (d: number) => trustAt(field, series, channel, d, events);
  const X = (d: number) => pad.l + ((d - lo) / Math.max(1, hi - lo)) * (cw - pad.l - pad.r);
  let mn = Infinity;
  let mx = -Infinity;
  let zero = false;
  for (let d = lo; d <= hi; d++) {
    const t = at(d);
    const value = v[d];
    if (value == null) continue;
    if (t === "failed") {
      zero = true;
      continue;
    }
    if (t === "not_fitted") continue;
    mn = Math.min(mn, value);
    mx = Math.max(mx, value);
  }
  if (!isFinite(mn)) [mn, mx] = [0, 1];
  if (zero || mn < (mx - mn) * 0.6) mn = Math.min(0, mn);
  if (mx === mn) mx = mn + 1;
  const step = niceStep(mx - mn, o.grid ? 4 : 3);
  const bot = Math.floor(mn / step) * step;
  const top = Math.ceil((mx + (mx - mn) * 0.04) / step) * step;
  const Y = (y: number) => pad.t + (1 - (clamp(y, bot, top) - bot) / (top - bot)) * (h - pad.t - pad.b);

  g.font = "11px 'IBM Plex Mono'";
  g.textBaseline = "middle";
  if (o.grid) {
    for (let y = bot; y <= top + 1e-9; y += step) {
      const yy = Math.round(Y(y)) + 0.5;
      g.strokeStyle = C.hair;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(pad.l, yy);
      g.lineTo(cw - pad.r, yy);
      g.stroke();
      g.fillStyle = C["ink-3"];
      g.textAlign = "right";
      g.fillText(formatNumber(y, step < 1 ? 1 : 0), pad.l - 8, yy);
    }
    g.textAlign = "left";
    g.fillText(unit, pad.l, Math.max(6, pad.t - 12));
  }
  if (o.area) {
    const shade = g.createLinearGradient(0, pad.t, 0, h - pad.b);
    shade.addColorStop(0, C.shade);
    shade.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = shade;
    g.beginPath();
    let on = false;
    for (let d = lo; d <= hi + 1; d++) {
      const value = v[d];
      const ok = d <= hi && value != null && !unusable(at(d));
      if (ok) {
        if (!on) g.moveTo(X(d), Y(bot));
        g.lineTo(X(d), Y(value));
        on = true;
      } else if (on) {
        g.lineTo(X(d - 1), Y(bot));
        g.closePath();
        on = false;
      }
    }
    g.fill();
  }
  g.strokeStyle = C.line;
  g.lineWidth = o.lw ?? 1.4;
  g.lineJoin = "round";
  g.beginPath();
  let on = false;
  for (let d = lo; d <= hi; d++) {
    const value = v[d];
    if (value == null || unusable(at(d))) {
      on = false;
      continue;
    }
    if (on) g.lineTo(X(d), Y(value));
    else g.moveTo(X(d), Y(value));
    on = true;
  }
  g.stroke();
  g.strokeStyle = C["t-failed"];
  g.lineWidth = o.failW ?? 3;
  g.lineCap = "round";
  let from: number | null = null;
  for (let d = lo; d <= hi + 1; d++) {
    const failed = d <= hi && at(d) === "failed";
    if (failed && from == null) from = d;
    if (!failed && from != null) {
      g.beginPath();
      g.moveTo(X(from), Y(v[from] ?? 0));
      g.lineTo(X(d - 1) + 0.01, Y(v[d - 1] ?? 0));
      g.stroke();
      from = null;
    }
  }
  for (let d = lo; d <= hi; d++) {
    const t = at(d);
    const value = v[d];
    if (value == null || t === "valid" || t === "allocated" || unusable(t)) continue;
    g.fillStyle = t === "from_failed_input" ? C["t-failed"] : C["t-" + t];
    g.beginPath();
    g.arc(X(d), Y(value), o.dot ?? 3, 0, 7);
    g.fill();
  }
  if (o.axis !== false) {
    g.fillStyle = C["ink-3"];
    g.textAlign = "center";
    g.font = "11px 'IBM Plex Mono'";
    for (const [d, s] of ticks(series.start, lo, hi, cw - pad.l - pad.r)) g.fillText(s, X(d), h - pad.b + 16);
  }
  return { g, X, Y, h, cw };
}

/** A dashed line at one day, with a label beside it at the top. */
export function mark(r: Drawn, day: number, text: string): void {
  const g = r.g;
  const x = Math.round(r.X(day)) + 0.5;
  g.strokeStyle = C["ink-2"];
  g.setLineDash([2, 3]);
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(x, 14);
  g.lineTo(x, r.h - 24);
  g.stroke();
  g.setLineDash([]);
  g.font = "500 12px 'IBM Plex Sans'";
  g.fillStyle = C.ink;
  g.textBaseline = "alphabetic";
  const right = x + 8 + g.measureText(text).width < r.cw - 8;
  g.textAlign = right ? "left" : "right";
  g.fillText(text, right ? x + 8 : x - 8, 12);
}
