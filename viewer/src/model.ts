// The app's logic with no page in it: labels, dates, the trust of each reading, real changes in a well and the link format.
import type { Field, FlaggedDays, Series, Stretch, Trust, Well, WellListing } from "./types";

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

// ---------- dates ----------
const DAY = 86_400_000;
const utc = (iso: string) => Date.parse(iso + "T00:00:00Z");

export const dayOf = (start: string, iso: string) => Math.round((utc(iso) - utc(start)) / DAY);
export const dateOf = (start: string, day: number) => new Date(utc(start) + day * DAY);
export const isoOf = (start: string, day: number) => dateOf(start, day).toISOString().slice(0, 10);
/** Whether a text is a date that the calendar has. The browser would read 31 February as a day in March. */
export const isDate = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(utc(text)) && isoOf(text, 0) === text;

/** What writes a date in each of the ways that the app asks for, and a number with each count of decimals. They are kept, since making one takes far longer than using it. */
const daters = new Map<string, Intl.DateTimeFormat>();
const writers: Intl.NumberFormat[] = [];

export function formatDate(start: string, day: number, options: Intl.DateTimeFormatOptions = {}): string {
  const all: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric", timeZone: "UTC", ...options };
  const way = JSON.stringify(all);
  if (!daters.has(way)) daters.set(way, new Intl.DateTimeFormat("en-GB", all));
  return daters.get(way)!.format(dateOf(start, day));
}

export const formatNumber = (value: number, decimals: number) =>
  (writers[decimals] ??= new Intl.NumberFormat("en-GB", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })).format(value);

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

/** Every label that a reading has on some day of its record. */
export const labelsOf = ({ field, well, events }: { field: Field; well: Series; events: boolean }, channel: string): Trust[] => [
  ...new Set(Array.from({ length: well.days }, (_, day) => trustAt(field, well, channel, day, events))),
];

/** How many of a well's readings are failed and suspect on each day, with the crew's reports or without them. What is calculated from other readings is left out, since a fault would count twice. The field file holds the same, without the reports, for the health map. */
export function flaggedDays(field: Field, well: Well, events: boolean): FlaggedDays[] {
  const counted = well.order.filter((c) => !["calculated", "index"].includes(field.channels[c].kind));
  const runs: FlaggedDays[] = [];
  for (let day = 0; day < well.days; day++) {
    const now = counted.map((c) => trustAt(field, well, c, day, events));
    const number = (is: (t: Trust) => boolean) => now.filter(is).length;
    const held = number((t) => t !== "missing" && t !== "not_fitted");
    if (!held) continue;
    const [failed, suspect] = [number((t) => t === "failed"), number((t) => t === "suspect")];
    const first = counted[now.findIndex((t) => t === "failed" || t === "suspect")] ?? null;
    const last = runs[runs.length - 1];
    if (last && last[1] === day - 1 && last.slice(2).join() === [failed, suspect, held, first ?? ""].join()) last[1] = day;
    else runs.push([day, day, failed, suspect, held, first]);
  }
  return runs;
}

const withReports = new WeakMap<Well, WellListing>();

/** A well as the field file lists it. With the crew's reports in use, its flagged days follow them. */
export function listingOf(field: Field, well: Well, events: boolean): WellListing {
  const listed = field.wells.find((w) => w.name === well.name)!;
  if (!events || !well.events_diff.length) return listed;
  const known = withReports.get(well) ?? { ...listed, flagged: flaggedDays(field, well, true) };
  withReports.set(well, known);
  return known;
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
/** The share of a full day's flow from which the volumes of a short day say that it was a full one. */
const FULL = 0.9;
/** The share of a full day's choke opening below which a well did stop for part of the day. */
const OPEN = 0.95;
/** How many days on each side of a short day show what a full one gave. */
const NEAR = 5;
/** The volumes that go through a well, and the ones that show how much flowed on a short day. The share of water often goes up around a stop, so water says little. */
const FLOWS = ["oil", "water", "wi"];
const MAIN = ["oil", "wi"];

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

/** The hours that a well ran on a day with a long stop, where they passed the rules. */
function shortDay(f: Field, w: Stretch, day: number): number | null {
  const hours = valueAt(w, "hours", day);
  const part = ["flowing_part", "injecting_part"].includes(f.contexts[w.context[day]]);
  return part && hours != null && hours <= 24 - STOP && trustAt(f, w, "hours", day, false) === "valid" ? hours : null;
}

/** The full days of flow within a few days of a short one. */
const fullDays = (f: Field, w: Stretch, day: number): number[] =>
  Array.from({ length: 2 * NEAR + 1 }, (_, i) => day - NEAR + i).filter((d) => ["flowing", "injecting"].includes(f.contexts[w.context[d]]));

/** Whether about as much of one volume was recorded on a day with a long stop as on the full days around it. */
export function asFull(f: Field, w: Stretch, channel: string, day: number): boolean {
  const [v, around] = [valueAt(w, channel, day), fullDays(f, w, day).map((d) => valueAt(w, channel, d) ?? 0)];
  return shortDay(f, w, day) != null && !!v && f.channels[channel].kind === "volume" && around.length > 1 && v >= FULL * median(around);
}

/**
 * What the rest of a day with a long stop says of its hours. `ran`: as much flowed as on the full days around it, through a
 * choke as far open, so the well ran all day. `full`: as much flowed, and no choke can tell which of the two is wrong.
 * `none`: nothing flowed in the hours that it ran. Nothing where the rest of the day fits the hours.
 */
export function against(f: Field, w: Stretch, day: number): "ran" | "full" | "none" | null {
  if (shortDay(f, w, day) == null || FLOWS.some((c) => FLAGGED.has(trustAt(f, w, c, day, false)))) return null;
  const flow = (channels: string[], d: number) => channels.reduce((sum, c) => sum + (valueAt(w, c, d) ?? 0), 0);
  if (!flow(FLOWS, day)) return "none";
  const around = fullDays(f, w, day);
  if (around.length < 2 || flow(MAIN, day) < FULL * median(around.map((d) => flow(MAIN, d)))) return null;
  const choke = valueAt(w, "choke", day);
  const open = around.map((d) => valueAt(w, "choke", d)).filter((v) => v != null);
  if (choke == null || !open.length) return "full";
  return choke >= OPEN * median(open) ? "ran" : null;
}

/** Whether a well was shut in for all of a day, for a good part of it, or neither. Hours that the volumes speak against don't count as a stop. */
export function stopped(f: Field, w: Stretch, day: number): "all" | "part" | null {
  const hours = shortDay(f, w, day);
  // The file can hold a small volume, which a rule flags, on a day that the well was closed.
  if (shutIn(f, w, day) || hours === 0) return "all";
  const as = against(f, w, day);
  return hours != null && as !== "ran" && as !== "full" ? "part" : null;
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
  /** What a visitor had on the charts when they copied the link: the first and the last day, and the readings under the large chart. */
  days?: [from: string, to: string];
  beside?: string[];
}

/** Where the name of a reading stands in a link, this word stands for the alarms. */
const ALARM = "alarm";
/** This word ends the link where the crew's reports set labels too. */
const EVENTS = "events";

/** The parts of a link's address. One that can't be read leads to the first page. */
function partsOf(hash: string): string[] {
  try {
    return decodeURIComponent(hash.replace(/^#/, "")).split("/").filter(Boolean);
  } catch {
    return [];
  }
}

/** Reads what a copied link says of the charts. */
function shownIn(query = ""): Pick<Route, "days" | "beside"> {
  const says = new URLSearchParams(query);
  const [from, to] = ["from", "to"].map((name) => says.get(name) ?? "");
  const beside = says.get("with");
  return { ...(isDate(from) && isDate(to) && { days: [from, to] }), ...(beside != null && { beside: beside.split(",").filter(Boolean) }) };
}

/** Reads a link such as #explore/F-15 D/dht/2016-07-10, #explore/F-15 D/alarm/2015-08-19 or #evidence/crew. */
export function parseHash(link: string): Route {
  const [hash, query] = link.split("?");
  const parts = partsOf(hash);
  const view = (["overview", "explore", "evidence", "rules"] as View[]).find((v) => v === parts[0]) ?? "overview";
  if (view === "explore") {
    const events = parts.length > 2 && parts[parts.length - 1] === EVENTS;
    const [, well, channel, day] = events ? parts.slice(0, -1) : parts;
    const date = day && isDate(day) ? day : undefined;
    const on = channel === ALARM ? { view, well, date, alarm: true, events } : { view, well, channel, date, events };
    return { ...on, ...shownIn(query) };
  }
  return parts[1] ? { view, section: parts[1] } : { view };
}

/** The link to a well, to one of its readings, or to a day of that reading. */
export const exploreHash = (well: string, channel?: string | false, date?: string | false, events = false): string =>
  ["#explore", well, channel, date, events && EVENTS].filter(Boolean).join("/");

export const alarmHash = (well: string, date: string, events = false) => exploreHash(well, ALARM, date, events);

/** A link to a well with the days and the readings that are on its charts, such as #explore/F-12/dhp?from=2010-10-01&to=2010-10-31&with=whp,oil. */
export const shownHash = (hash: string, [from, to]: [string, string], beside: string[]): string => `${hash}?from=${from}&to=${to}&with=${beside.join()}`;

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
