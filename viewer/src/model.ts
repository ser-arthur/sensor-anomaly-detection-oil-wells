// The app's logic with no page in it: dates, trust lookups, runs of flags and the link format.
import type { Field, Series, Snippet, Summary, Trust } from "./types";

export const LABEL: Record<Trust, string> = {
  valid: "Valid",
  allocated: "Allocated",
  suspect: "Suspect",
  from_failed_input: "From a failed input",
  failed: "Failed",
  missing: "Missing",
  not_fitted: "Not fitted",
};

export const MEANS: Record<Trust, string> = {
  valid: "Passes every rule for its kind of reading.",
  allocated: "A volume booked with a field-wide ratio: right for field totals, and only an estimate for the well.",
  suspect: "Probably wrong. The reading stays in the table with its reasons.",
  from_failed_input: "Calculated from a reading that failed, is suspect or is missing.",
  failed: "The instrument gave no reading. The file still holds a number here, usually a zero.",
  missing: "No value recorded.",
  not_fitted: "The well has no such instrument in this role, or every reading of that kind is exactly zero for the whole role.",
};

/** The trust labels a reading with a value can have, from usable to not, in the order they are shown. */
export const ORDER: Trust[] = ["valid", "allocated", "suspect", "from_failed_input", "failed", "not_fitted"];
export const FLAGGED = new Set<Trust>(["suspect", "failed", "from_failed_input"]);
/** Which label wins when several days share one pixel of the health map. */
export const SEVERITY: Record<Trust, number> = {
  not_fitted: 0,
  missing: 1,
  valid: 2,
  allocated: 3,
  suspect: 4,
  from_failed_input: 5,
  failed: 6,
};
export const BY_SEVERITY = Object.fromEntries(Object.entries(SEVERITY).map(([k, v]) => [v, k])) as Record<
  number,
  Trust
>;

export const GROUPS: [string, string[]][] = [
  ["Instruments", ["dhp", "dht", "whp", "wht", "annulus", "choke", "dp_choke"]],
  ["Time and volumes", ["hours", "oil", "gas", "water", "wi"]],
  ["Calculated", ["dp_tubing", "oil_rate", "water_cut", "gor"]],
];

export const SHORT: Record<string, string> = {
  hours: "Hours",
  dhp: "Downhole P",
  dht: "Downhole T",
  whp: "Wellhead P",
  wht: "Wellhead T",
  annulus: "Annulus",
  choke: "Choke",
  dp_choke: "Choke drop",
  dp_tubing: "Tubing drop",
  oil: "Oil",
  gas: "Gas",
  water: "Water",
  wi: "Injected",
  oil_rate: "Oil rate",
  water_cut: "Water cut",
  gor: "GOR",
};

/**
 * The button that opens and closes a group on the health map. The label column on phones has room for the
 * count and a chevron only, so the button's name carries the words there.
 */
export function foldButton(n: number, folded: boolean, onPhone: boolean): { text: string; chevron: string | null; name: string } {
  return {
    text: onPhone ? String(n) : folded ? "Show " + n : "Hide",
    chevron: onPhone ? (folded ? "chev-r" : "chev-d") : null,
    name: (folded ? "Show " : "Hide ") + n + " calculated readings",
  };
}

/** The heights the reading's drawer rests at on phones and upright tablets, lowest first. */
export const STOPS = ["peek", "half", "full"] as const;
export type Stop = (typeof STOPS)[number];

/** The speed, in pixels a millisecond, above which letting go of the drawer counts as a flick. */
const FLICK = 0.5;

/**
 * Where the drawer comes to rest when it is let go at `height`: the next stop along for a flick, and otherwise
 * the nearest. `speed` is positive upwards, and `heights` holds the height of each stop.
 */
export function settle(height: number, speed: number, heights: number[]): Stop {
  const stops = STOPS.map((stop, i) => ({ stop, at: heights[i] }));
  if (speed >= FLICK) return (stops.find((s) => s.at > height) ?? stops[stops.length - 1]).stop;
  if (speed <= -FLICK) return (stops.reverse().find((s) => s.at < height) ?? stops[stops.length - 1]).stop;
  return stops.reduce((a, b) => (Math.abs(b.at - height) < Math.abs(a.at - height) ? b : a)).stop;
}

/** The stop one place up or down, staying at either end. */
export const stepStop = (stop: Stop, by: 1 | -1): Stop => STOPS[clamp(STOPS.indexOf(stop) + by, 0, STOPS.length - 1)];

/** What a tap on the drawer's handle does at each stop, and the name that says so. */
export const HANDLE: Record<Stop, { to: Stop; name: string }> = {
  peek: { to: "half", name: "Open the reading" },
  half: { to: "peek", name: "Lower the reading to a summary" },
  full: { to: "half", name: "Lower the reading to half the screen" },
};

export const CHANNEL_ICON: Record<string, string> = {
  hours: "clock",
  dhp: "gauge",
  dht: "thermo",
  whp: "gauge",
  wht: "thermo",
  annulus: "annulus",
  choke: "valve",
  dp_choke: "delta",
  dp_tubing: "delta",
  oil: "barrel",
  gas: "flame",
  water: "drop",
  wi: "injector",
  oil_rate: "sigma",
  water_cut: "sigma",
  gor: "sigma",
};

export const CONTEXT: Record<string, [string, string]> = {
  flowing: ["Flowing all day", "play"],
  flowing_part: ["Flowing for part of the day", "half"],
  injecting: ["Injecting all day", "injector"],
  injecting_part: ["Injecting for part of the day", "half"],
  shut_in: ["Shut in", "power"],
  before_start: ["Before the well first produced", "history"],
  empty_row: ["A row with nothing recorded", "dash"],
  no_row: ["A date the file leaves out", "dash"],
};

// ---------- dates ----------
const DAY = 86_400_000;
const utc = (iso: string) => Date.parse(iso + "T00:00:00Z");

export const dayOf = (start: string, iso: string) => Math.round((utc(iso) - utc(start)) / DAY);
export const dateOf = (start: string, day: number) => new Date(utc(start) + day * DAY);
export const isoOf = (start: string, day: number) => dateOf(start, day).toISOString().slice(0, 10);

export function formatDate(start: string, day: number, options: Intl.DateTimeFormatOptions = {}): string {
  return dateOf(start, day).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
    ...options,
  });
}

export const formatNumber = (value: number, decimals: number) =>
  value.toLocaleString("en-GB", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

export const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

// ---------- trust ----------
const overrides = new WeakMap<Series, Map<string, [number, number]>>();

function override(series: Series, channel: string, day: number): [number, number] | undefined {
  let map = overrides.get(series);
  if (!map) {
    map = new Map(series.events_diff.map(([c, d, t, r]) => [c + ":" + d, [t, r] as [number, number]]));
    overrides.set(series, map);
  }
  return map.get(channel + ":" + day);
}

/** The trust of one reading, with or without the events layer. Days outside the series are missing. */
export function trustAt(field: Field, series: Series, channel: string, day: number, events: boolean): Trust {
  const c = series.channels[channel];
  if (!c || day < 0 || day >= series.days) return "missing";
  const o = events ? override(series, channel, day) : undefined;
  return field.trust[o ? o[0] : +c.t[day]];
}

/** The reason codes of one reading, with or without the events layer. */
export function reasonsAt(field: Field, series: Series, channel: string, day: number, events: boolean): string[] {
  const c = series.channels[channel];
  if (!c || day < 0 || day >= series.days) return [];
  const o = events ? override(series, channel, day) : undefined;
  const set = field.reason_sets[o ? o[1] : c.r[day]];
  return set ? set.split(",") : [];
}

export function valueAt(series: Series, channel: string, day: number): number | null {
  const c = series.channels[channel];
  return c && day >= 0 && day < series.days ? c.v[day] : null;
}

export const flaggedOf = (s: Summary) => (s.suspect ?? 0) + (s.failed ?? 0) + (s.from_failed_input ?? 0);

/** The wells by role, in words: those that only produced, only injected water, or did both. */
export function wellsText(roles: string[]): string {
  const both = roles.filter((r) => r.startsWith("Water") && r.includes("then")).length;
  const injected = roles.filter((r) => r.startsWith("Water")).length - both;
  const produced = roles.length - injected - both;
  const parts = [produced + (produced === 1 ? " produces" : " produce") + " oil"];
  if (injected) parts.push(injected + (injected === 1 ? " pumps" : " pump") + " water in");
  if (both) parts.push(both + " did both");
  return parts.join(", ");
}

/** Readings with a value, counted by trust, over the given channels. */
export function summarise(field: Field, series: Series, channels: string[], events: boolean): Summary {
  const out: Summary = {};
  for (const ch of channels) {
    for (let d = 0; d < series.days; d++) {
      const t = trustAt(field, series, ch, d, events);
      if (t !== "missing") out[t] = (out[t] ?? 0) + 1;
    }
  }
  return out;
}

export interface Run {
  channel: string;
  trust: Trust;
  reasons: string[];
  from: number;
  to: number;
}

/** Each stretch of consecutive days on which one channel is flagged with the same trust and reasons. */
export function runs(field: Field, series: Series, channels: string[], events: boolean): Run[] {
  const out: Run[] = [];
  for (const channel of channels) {
    let current: (Run & { key: string }) | null = null;
    for (let d = 0; d <= series.days; d++) {
      const t = d < series.days ? trustAt(field, series, channel, d, events) : null;
      const reasons = t && FLAGGED.has(t) ? reasonsAt(field, series, channel, d, events) : null;
      const key = t && reasons ? t + "|" + reasons.join(",") : null;
      if (current && current.key === key) {
        current.to = d;
        continue;
      }
      if (current) out.push({ channel, trust: current.trust, reasons: current.reasons, from: current.from, to: current.to });
      current = key && t && reasons ? { key, channel, trust: t, reasons, from: d, to: d } : null;
    }
  }
  return out.sort((a, b) => a.from - b.from || channels.indexOf(a.channel) - channels.indexOf(b.channel));
}

/** The rules a run's reasons come from, in order and without repeats. */
export function rulesOf(field: Field, reasons: string[]): string[] {
  return [...new Set(reasons.map((code) => field.reasons[code]?.rule).filter((r): r is string => !!r))];
}

/** A stretch of one well as a series of its own, so the charts can draw it like a whole well. */
export function snippetSeries(s: Snippet): Series {
  return { start: s.start, days: s.v.length, channels: { [s.channel]: { v: s.v, t: s.t, r: s.r } }, events_diff: [] };
}

/** A round step for an axis that splits `span` into about `parts` pieces. */
export function niceStep(span: number, parts: number): number {
  const raw = span / parts;
  const power = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * power >= raw) return m * power;
  return raw;
}

export function roleText(name: string, role: string): string {
  if (!role.startsWith("Water")) return "Producer";
  return name === "F-5" ? "Injector, then producer" : "Water injector";
}

// ---------- links ----------
export type View = "overview" | "explore" | "evidence" | "rules";

export interface Route {
  view: View;
  well?: string;
  channel?: string;
  date?: string;
  section?: string;
  events?: boolean;
}

/** Reads a link such as #explore/F-15 D/dht/2016-07-10 or #evidence/crew. */
export function parseHash(hash: string): Route {
  const parts = decodeURIComponent(hash.replace(/^#/, "")).split("/").filter(Boolean);
  const view = (["overview", "explore", "evidence", "rules"] as View[]).find((v) => v === parts[0]) ?? "overview";
  if (view === "explore") {
    const [, well, channel, date, flag] = parts;
    return { view, well, channel, date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined, events: flag === "events" };
  }
  return parts[1] ? { view, section: parts[1] } : { view };
}

export function exploreHash(well: string, channel: string, date: string, events = false): string {
  return "#explore/" + well + "/" + channel + "/" + date + (events ? "/events" : "");
}

/** A piece of text, or a rule code found in it. */
export type Part = string | { code: string };

/** Splits text at each rule code, R1 to R13 and E1 to E4, so the codes can be shown as links to their rules. */
export function ruleParts(text: string): Part[] {
  const parts: Part[] = [];
  let last = 0;
  for (const m of text.matchAll(/\b(R(?:1[0-3]|[1-9])|E[1-4])\b/g)) {
    const at = m.index ?? 0;
    if (at > last) parts.push(text.slice(last, at));
    parts.push({ code: m[1] });
    last = at + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export type Theme = "dark" | "light";

/** Where a visitor's choice of theme is kept. Every site on one github.io address shares the same storage,
 *  so the name carries the project's prefix. The script in index.html reads it before the first paint. */
export const THEME_KEY = "vws-theme";

/** The theme switch, as offered from the theme on screen: the theme it leads to, its label and its tooltip. */
export function themeSwitch(current: Theme): { next: Theme; label: string; tip: string } {
  const next: Theme = current === "light" ? "dark" : "light";
  return { next, label: `Switch to the ${next} theme`, tip: next === "light" ? "Light theme" : "Dark theme" };
}
