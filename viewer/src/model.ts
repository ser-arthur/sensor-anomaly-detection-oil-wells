// The app's logic with no page in it: labels, dates, the trust of each reading, real changes in a well and the link format.
import type { Field, Series, Stretch, Trust, Well } from "./types";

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
  valid: "No rule found a fault.",
  allocated: "A volume shared out between the wells. The total is right, but this well's share is only an estimate.",
  suspect: "Probably wrong.",
  from_failed_input: "Calculated from a reading that failed, is suspect or is missing.",
  failed: "The gauge gave no reading. The file still holds a number here, usually a zero.",
  missing: "No value recorded.",
  not_fitted: "The well had no such reading at the time, or the file holds only zeros for it.",
};

/** The labels that count a reading as flagged. */
export const FLAGGED = new Set<Trust>(["suspect", "failed", "from_failed_input"]);
/** Which label wins when one strip stands for several readings. */
export const SEVERITY: Record<Trust, number> = {
  not_fitted: 0,
  missing: 1,
  valid: 2,
  allocated: 3,
  suspect: 4,
  from_failed_input: 5,
  failed: 6,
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

// ---------- real changes ----------
/** Whether a well that had started was closed all day, with nothing flowing or injected. */
export const shutIn = (f: Field, w: Stretch, day: number): boolean => f.contexts[w.context[day]] === "shut_in";

/** A stop of this many hours or more in one day is long enough to show in the day's average pressure and temperature. */
export const STOP = 6;

/** Whether a well was shut in for all of a day, for a good part of it, or neither. */
export function stopped(f: Field, w: Stretch, day: number): "all" | "part" | null {
  if (shutIn(f, w, day)) return "all";
  if (!["flowing_part", "injecting_part"].includes(f.contexts[w.context[day]])) return null;
  const hours = valueAt(w, "hours", day);
  return hours != null && hours <= 24 - STOP ? "part" : null;
}

/** Whether a reading's day is one on which the crew pumped seawater into the well, which the downhole gauge shows. */
export const flooded = (f: Field, w: Well, day: number, events: boolean): boolean =>
  ["dhp", "dht"].some((c) => reasonsAt(f, w, c, day, events).includes("pumped_in"));

/** Whether a reading that passed shows the seawater: the bottom cools as the pressure at the top and at the bottom rises. */
export const pumped = (f: Field, w: Well, channel: string, day: number, events: boolean): boolean =>
  ["dhp", "dht", "whp"].includes(channel) && trustAt(f, w, channel, day, events) === "valid" && flooded(f, w, day, events);

/** Whether a reading that passed was taken while the well was closed or being pumped into. */
export const changed = (f: Field, w: Well, channel: string, day: number, events: boolean): boolean =>
  trustAt(f, w, channel, day, events) === "valid" && (pumped(f, w, channel, day, events) || !!stopped(f, w, day));

/** Whether a well has a reading at all. The file holds a column of zeros for some instruments a well never had. */
export const has = (f: Field, w: Well, channel: string): boolean =>
  !!w.channels[channel] && [...w.channels[channel].t].some((t) => !["missing", "not_fitted"].includes(f.trust[+t]));

// ---------- axes ----------
/** A round step for an axis that splits `span` into about `parts` pieces. */
export function niceStep(span: number, parts: number): number {
  const raw = span / parts;
  const power = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * power >= raw) return m * power;
  return raw;
}

// ---------- links ----------
/** The code, the rules and the full write-up. */
export const REPO = "https://github.com/ser-arthur/sensor-anomaly-detection-oil-wells";

export type View = "overview" | "explore" | "evidence" | "rules";

export interface Route {
  view: View;
  well?: string;
  channel?: string;
  date?: string;
  /** Whether the date is the one an alarm was raised on. */
  alarm?: boolean;
  section?: string;
  events?: boolean;
}

/** The parts of a link's address. One that can't be read leads to the first page. */
function partsOf(hash: string): string[] {
  try {
    return decodeURIComponent(hash.replace(/^#/, "")).split("/").filter(Boolean);
  } catch {
    return [];
  }
}

/** Where the name of a reading stands in a link, this word stands for the alarms. */
const ALARM = "alarm";

/** Reads a link such as #explore/F-15 D/dht/2016-07-10, #explore/F-15 D/alarm/2015-08-19 or #evidence/crew. */
export function parseHash(hash: string): Route {
  const parts = partsOf(hash);
  const view = (["overview", "explore", "evidence", "rules"] as View[]).find((v) => v === parts[0]) ?? "overview";
  if (view === "explore") {
    const [, well, channel, day, flag] = parts;
    const date = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : undefined;
    return channel === ALARM ? { view, well, date, alarm: true } : { view, well, channel, date, events: flag === "events" };
  }
  return parts[1] ? { view, section: parts[1] } : { view };
}

export function exploreHash(well: string, channel: string, date: string, events = false): string {
  return "#explore/" + well + "/" + channel + "/" + date + (events ? "/events" : "");
}

export const alarmHash = (well: string, date: string) => exploreHash(well, ALARM, date);

// ---------- theme ----------
export type Theme = "dark" | "light";

/** Where a visitor's choice of theme is kept. Every site on one github.io address shares the same storage,
 *  so the name carries the project's prefix. The script in index.html reads it before the first paint. */
export const THEME_KEY = "vws-theme";

/** The theme switch, as offered from the theme on screen: the theme it leads to, its label and its tooltip. */
export function themeSwitch(current: Theme): { next: Theme; label: string; tip: string } {
  const next: Theme = current === "light" ? "dark" : "light";
  return { next, label: `Switch to the ${next} theme`, tip: next === "light" ? "Light theme" : "Dark theme" };
}
