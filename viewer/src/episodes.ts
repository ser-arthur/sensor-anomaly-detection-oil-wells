// Groups a well's flagged readings into the faults behind them. One dead gauge can flag thousands of readings
// over several years, and a stopped recording system flags every instrument at once: each is one entry here.
import { dayOf, FLAGGED, formatDate, formatNumber, reasonsAt, shutIn, trustAt, valueAt } from "./model";
import type { Field, Job, Trust, Watched, Well } from "./types";

export type Place = "top" | "bottom" | "volumes";

/** Where on the well each reading belongs, from the wellhead down, then the volumes booked to it. */
export const PLACES: { key: Place; channels: string[] }[] = [
  { key: "top", channels: ["whp", "wht", "annulus", "choke", "dp_choke"] },
  { key: "bottom", channels: ["dhp", "dht"] },
  { key: "volumes", channels: ["hours", "oil", "gas", "water", "wi"] },
];
export const CALCULATED = ["dp_tubing", "oil_rate", "water_cut", "gor"];

const placeOf = (channel: string): Place =>
  channel === "dp_tubing" ? "bottom" : PLACES.find((p) => p.channels.includes(channel))?.key ?? "volumes";

export type Cause =
  | "hold" | "dead" | "waiting" | "out" | "silent" | "stuck" | "cold" | "order" | "hours" | "negative" | "split" | "jump" | "shift" | "closing" | "pumped" | "shut" | "job";

/** The causes that stand for a gauge before the well has started, or after it has closed for good. Nothing broke. */
export const OUTSIDE: Cause[] = ["waiting", "closing"];
/** What a gauge that has been taken off can look like: silent, stuck on its last value, or cold on its last day. */
const TAKEN_OFF: Cause[] = ["dead", "out", "silent", "stuck", "cold", "order"];

const CAUSE: Record<string, Cause> = {
  field_hold: "hold",
  failed_gauge: "dead",
  no_tree: "out",
  no_gauge: "out",
  annulus_opened: "out",
  dropout: "out",
  isolated_burst: "out",
  first_day_back: "out",
  part_day_outage: "out",
  choke_pressure_order: "out",
  flat_value: "stuck",
  held_value: "stuck",
  cold_reading: "cold",
  pressure_order: "order",
  temperature_order: "order",
  choke_range: "order",
  hours_range: "order",
  volume_without_hours: "hours",
  hours_without_volume: "hours",
  volume_beyond_hours: "hours",
  flow_not_booked: "hours",
  negative_volume: "negative",
  wrong_split: "split",
  volume_against_instruments: "jump",
  level_shift: "shift",
  pumped_in: "pumped",
};

/** Which cause a reading counts under when it has several reasons, first to last. */
const FIRST: Cause[] = ["hold", "dead", "out", "silent", "stuck", "cold", "order", "hours", "split", "negative", "jump", "shift", "pumped"];

/** The longest gap, in days, between two spells of one fault. Causes not listed here are one fault however far apart. */
const GAP: Partial<Record<Cause, number>> = { out: 730, stuck: 730, waiting: 60 };

export interface Episode {
  cause: Cause;
  place: Place | "all";
  trust: Trust;
  channels: string[];
  spells: [number, number][];
  from: number;
  to: number;
  days: number;
  readings: number;
  /** The reading and the day to open for each spell, and which of them the list opens. */
  at: Spot[];
  open: Spot;
  /** Whether a reading on some day is part of it. */
  holds: (channel: string, day: number) => boolean;
  /** The crew's work, where that is what changed the well, and the days that show what it did. */
  job?: Job;
  around?: [number, number];
}

export interface Spot {
  channel: string;
  day: number;
}

/** A stretch of days with one cause in one place, and which readings it reached on each day. */
interface Spell {
  cause: Cause;
  place: Place | "all";
  days: Map<number, Set<string>>;
  from: number;
  to: number;
  /** Readings that belong to this fault from the day before it is certain. */
  lead: number;
}

const ALL = PLACES.flatMap((p) => p.channels);
const inOrder = (channels: Iterable<string>) => [...new Set(channels)].sort((a, b) => ALL.indexOf(a) - ALL.indexOf(b));
const reached = (s: Spell) => inOrder([...s.days.values()].flatMap((c) => [...c]));

function causeOf(channel: string, codes: string[], started: boolean): Cause | null {
  // An annulus gauge is flagged for zeros only where it gives nothing else for months, a fault of its own.
  if (channel === "annulus" && codes.includes("dropout")) return "silent";
  const found = codes.map((c) => CAUSE[c]).filter((c): c is Cause => !!c);
  if (!found.length) return null;
  const first = FIRST.find((c) => found.includes(c))!;
  return first === "out" && !started ? "waiting" : first;
}

/** The first day after a well's last flow, for a well whose wellhead was then lifted off. The crew's reports say which. */
function closes(field: Field, well: Well): number {
  if (!field.events.some((e) => e.well === well.name && e.name === "Tree lifted")) return Infinity;
  const ran = ["flowing", "flowing_part", "injecting", "injecting_part"].map((c) => field.contexts.indexOf(c));
  return well.context.reduce((last, c, day) => (ran.includes(c) ? day : last), -1) + 1;
}

/** The flagged readings of each day by cause and place, and with them the cold readings that are a real change. */
function gather(field: Field, well: Well, events: boolean): Spell[] {
  const measured = ALL.filter((c) => well.channels[c]);
  const before = field.contexts.indexOf("before_start");
  const start = well.context.findIndex((c, i) => c !== before && (well.channels.oil?.v[i] ?? well.channels.wi?.v[i] ?? 0) > 0);
  const closed = closes(field, well);
  const found = new Map<string, Spell>();
  const out: Spell[] = [];
  const passed = (channel: string, day: number) => ["valid", "allocated"].includes(trustAt(field, well, channel, day, events));
  /** The spell still running on a day. A reading that passed ends one. A date that the file leaves out doesn't. */
  const running = (key: string, channel: string, day: number): Spell | undefined => {
    const spell = found.get(key);
    if (!spell) return undefined;
    for (let d = spell.to + 1; d < day; d++) if (passed(channel, d)) return undefined;
    return spell;
  };
  for (let day = 0; day < well.days; day++) {
    const today: [channel: string, cause: Cause][] = [];
    for (const channel of measured) {
      const own = reasonsAt(field, well, channel, day, events);
      // The choke pressure drop shares the fault of the wellhead pressure that it is worked out from.
      const codes = own.includes("drop_from_bad_input") ? reasonsAt(field, well, "whp", day, events) : own;
      if (!FLAGGED.has(trustAt(field, well, channel, day, events)) && !codes.includes("pumped_in")) continue;
      const cause = causeOf(channel, codes, day >= start);
      if (cause) today.push([channel, cause]);
    }
    // On a day the recording system held its values, a reading that had already been still for days is part of that.
    const held = today.some(([, cause]) => cause === "hold");
    // Water below zero is one fault with the oil that it was split from.
    const split = today.some(([, cause]) => cause === "split");
    for (const [channel, first] of today) {
      let cause = held && first === "stuck" ? "hold" : split && first === "negative" ? "split" : first;
      // A gauge that had already failed when the well closed is still the same fault.
      if (day >= closed && TAKEN_OFF.includes(cause) && !running(cause + "/" + placeOf(channel), channel, day)) cause = "closing";
      const place = ["hold", ...OUTSIDE].includes(cause) ? "all" : placeOf(channel);
      const key = cause + "/" + place;
      let spell = running(key, channel, day);
      if (!spell) {
        spell = { cause, place, days: new Map(), from: day, to: day, lead: 0 };
        found.set(key, spell);
        out.push(spell);
      }
      if (!spell.days.has(day)) spell.days.set(day, new Set());
      spell.days.get(day)!.add(channel);
      spell.to = day;
    }
  }
  return out;
}

/** Joins the spells that are one fault seen twice. */
function joined(spells: Spell[]): Spell[] {
  const out: Spell[] = [];
  for (const s of spells) {
    // Gauges at the top and the bottom that stick on the same days stuck together.
    const twin = s.cause === "stuck" && out.find((o) => o.cause === "stuck" && o.place !== s.place && o.from === s.from && o.to === s.to);
    if (twin) {
      twin.place = "all";
      for (const [day, channels] of s.days) twin.days.set(day, new Set([...(twin.days.get(day) ?? []), ...channels]));
      continue;
    }
    // A gauge that works for part of a day and is dead the next has failed once.
    const last = s.cause === "dead" ? out.findIndex((o) => o.cause === "out" && o.place === s.place && o.from === s.from - 1 && o.to === o.from) : -1;
    if (last >= 0) s.lead = [...out.splice(last, 1)[0].days.values()].reduce((n, c) => n + c.size, 0);
    out.push(s);
  }
  return out;
}

export function episodes(field: Field, well: Well, events: boolean): Episode[] {
  const groups: Spell[][] = [];
  const open = new Map<string, Spell[]>();
  for (const s of joined(gather(field, well, events))) {
    const channels = reached(s);
    // One gauge that sticks by itself now and then is a different fault from several that stick together.
    const key = [s.cause, s.place, s.cause === "stuck" ? (channels.length > 1 ? "several" : channels[0]) : ""].join("/");
    const group = open.get(key);
    if (group && s.from - group[group.length - 1].to <= (GAP[s.cause] ?? Infinity)) group.push(s);
    else {
      const next = [s];
      open.set(key, next);
      groups.push(next);
    }
  }
  const out = groups.map((group): Episode => {
    const { cause, place } = group[0];
    const counts = new Map<string, number>();
    for (const s of group) for (const c of s.days.values()) for (const ch of c) counts.set(ch, (counts.get(ch) ?? 0) + 1);
    const channels = inOrder(counts.keys());
    const failed = group.some((s) => [...s.days].some(([d, c]) => [...c].some((ch) => trustAt(field, well, ch, d, events) === "failed")));
    const most = [...channels].sort((a, b) => counts.get(b)! - counts.get(a)!)[0];
    const wanted = cause === "cold" || cause === "pumped" ? "dht" : "dhp";
    const longest = group.reduce((a, b) => (b.to - b.from > a.to - a.from ? b : a));
    // The reading that most of the fault is on, unless the longest spell doesn't reach it.
    const usual = place === "bottom" && channels.includes(wanted) ? wanted : most;
    const channel = reached(longest).includes(usual) ? usual : reached(longest)[0];
    const open = { channel, day: [...longest.days.keys()].find((d) => longest.days.get(d)!.has(channel)) ?? longest.from };
    const reach = (s: Spell) => s.days.get(s.from)!;
    return {
      cause,
      place,
      trust: cause === "pumped" ? "valid" : failed ? "failed" : "suspect",
      channels,
      spells: group.map((s) => [s.from, s.to]),
      from: group[0].from,
      to: group[group.length - 1].to,
      days: group.reduce((n, s) => n + s.days.size, 0),
      readings: [...counts.values()].reduce((s, n) => s + n, 0) + group.reduce((n, s) => n + s.lead, 0),
      at: group.map((s) => (s === longest ? open : { channel: reach(s).has(channel) ? channel : inOrder(reach(s))[0], day: s.from })),
      open,
      holds: (c, d) => group.some((s) => !!s.days.get(d)?.has(c)),
    };
  });
  return out.sort((a, b) => b.readings - a.readings || a.from - b.from);
}

/** The readings that say most about a closed well, the first ones first. */
const TELLING = ["dhp", "whp", "wi", "oil", "hours"];
const within = (spells: [number, number][]) => (_: string, day: number) => spells.some(([a, b]) => day >= a && day <= b);

/** The days a well was shut in, as one real change with a spell for each time. */
export function shutIns(field: Field, well: Well): Episode | null {
  const spells = well.closed;
  if (!spells.length) return null;
  const valid = (channel: string, day: number) => trustAt(field, well, channel, day, false) === "valid";
  // The list opens the longest spell that a working gauge saw begin and end.
  const seen = (channel: string) =>
    spells
      .filter(([a, b]) => {
        for (let d = a - 1; d <= b + 1; d++) if (!valid(channel, d)) return false;
        return true;
      })
      .sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
  const channel = TELLING.find((c) => seen(c)) ?? "hours";
  const open = { channel, day: (seen(channel) ?? spells[0])[0] };
  return {
    cause: "shut",
    place: "all",
    trust: "valid",
    channels: [],
    spells,
    from: spells[0][0],
    to: spells[spells.length - 1][1],
    days: well.context.filter((_, d) => shutIn(field, well, d)).length,
    readings: 0,
    at: spells.map(([day]) => (day === open.day ? open : { channel: [channel, ...TELLING].find((c) => valid(c, day)) ?? "hours", day })),
    open,
    holds: within(spells),
  };
}

/** The number of days of flow before and after the crew's work that show what it did to the well. */
export const SIDE = 7;

/** What the crew's work did to a well: the last days of flow before it and the first ones after it, and the readings that show the difference. */
export interface Effect {
  before: number[];
  after: number[];
  channels: string[];
}

/** A reading that passed, on one day. */
export const passedAt = (field: Field, w: Watched, channel: string, day: number): number | null =>
  trustAt(field, w, channel, day, false) === "valid" ? valueAt(w, channel, day) : null;

export function effectOf(field: Field, w: Watched, job: Job): Effect {
  const flowed = (from: number, by: 1 | -1) => {
    const days: number[] = [];
    for (let d = from + by; d >= 0 && d < w.days && days.length < SIDE; d += by)
      if (field.contexts[w.context[d]] === "flowing" && passedAt(field, w, "oil", d) != null) days.push(d);
    return days.sort((a, b) => a - b);
  };
  const [before, after] = [flowed(job.first, -1), flowed(job.last, 1)];
  // Productivity needs a working gauge at the bottom. Where there is none, the pressure at the top says most. A plug keeps
  // water out, and the fluid that comes up the tubing is lighter for it.
  const both = [before, after].every((days) => days.some((d) => passedAt(field, w, "index", d) != null));
  return { before, after, channels: ["oil", "water_cut", both ? "index" : "whp", ...(both && did(job, "plug set") ? ["dp_tubing"] : [])] };
}

/** The crew's work that opened or sealed off part of a well, with each job as one entry. It opens on the oil, over the days of flow on both sides of it. */
export function jobsOf(field: Field, well: Well): Episode[] {
  return well.jobs
    .filter((job) => job.opened)
    .map((job) => {
      const { first, last } = job;
      const open = { channel: "oil", day: first };
      const spells: [number, number][] = [[first, last]];
      const { before, after } = effectOf(field, well, job);
      const around: [number, number] = [Math.max(0, before[0] - 20), Math.min(well.days - 1, after[after.length - 1] + 40)];
      return { cause: "job", place: "all", trust: "valid", channels: [], spells, from: first, to: last, days: last - first + 1, readings: 0, at: [open], open, holds: within(spells), job, around };
    });
}

// ---------- words ----------
/** Whether a job included one kind of work. */
export const did = (job: Job, work: string): boolean => job.work.some((x) => x.work === work);

/** The days on which the crew did one kind of work: "on 17 April 2016", "on 3 and 4 December 2014", "from 12 to 14 August 2015". */
export function when(w: Watched, job: Job, work: string, withYear = true): string {
  const days = [...new Set(job.work.filter((x) => x.work === work).map((x) => dayOf(w.start, x.date)))].sort((a, b) => a - b);
  const [first, last] = [days[0], days[days.length - 1]];
  const month = (d: number) => formatDate(w.start, d, { day: undefined });
  const short = (d: number) => formatDate(w.start, d, month(first) === month(last) ? { month: undefined, year: undefined } : { year: undefined });
  const end = formatDate(w.start, last, withYear ? {} : { year: undefined });
  return first === last ? "on " + end : last - first === 1 ? "on " + short(first) + " and " + end : "from " + short(first) + " to " + end;
}

/** What the crew did, in one sentence. */
export function workOf(w: Watched, job: Job): string {
  const opened = did(job, "perforated");
  if (did(job, "plug set")) return `The crew set a plug ${when(w, job, "plug set")}, which sealed off part of the well${opened ? ", and opened new holes in another part" : ""}.`;
  const sealed = did(job, "straddle set") ? `, and sealed them off again ${when(w, job, "straddle set", false)}` : "";
  return `The crew opened new holes in the wall of the well, into the reservoir, ${when(w, job, "perforated")}${sealed}.`;
}

/** What a job changed in the well. */
function changedBy(job: Job): string {
  const opened = did(job, "perforated");
  if (did(job, "plug set")) return opened ? "One part sealed off, another opened" : "Part of the well sealed off";
  return did(job, "straddle set") ? "New holes opened, then sealed again" : "New holes opened";
}

/** What the checks made of the crew's work: an alarm, none, or nothing where the check for sudden changes couldn't judge the well any more. */
export function checked(w: Well, job: Job): "alarm" | "none" | "never" {
  if (w.alarms.some((a) => a.job === job.name)) return "alarm";
  return w.judged.sudden.some(([, to]) => to > job.last) ? "none" : "never";
}
const CHECKED = { alarm: "", none: ", no alarm was raised", never: ", couldn't be checked" };

const NAMES: Record<string, string> = {
  dhp: "downhole pressure",
  dht: "downhole temperature",
  whp: "wellhead pressure",
  wht: "wellhead temperature",
  annulus: "annulus pressure",
  choke: "choke opening",
  dp_choke: "choke pressure drop",
  hours: "hours on stream",
  oil: "oil",
  gas: "gas",
  water: "water",
  wi: "injected water",
};
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

export function listed(words: string[]): string {
  if (words.length < 2) return words.join("");
  return words.slice(0, -1).join(", ") + " and " + words[words.length - 1];
}

const day = (w: Well, d: number, o: Intl.DateTimeFormatOptions = {}) => formatDate(w.start, d, o);

/** A stretch of days in words: "12 May 2008", "22 to 24 August 2014" or "28 February to 3 March 2015". */
export function span(w: Well, from: number, to: number): string {
  if (from === to) return day(w, from);
  const [a, b] = [day(w, from), day(w, to)];
  const [da, ma, ya] = a.split(" ");
  const [, mb, yb] = b.split(" ");
  const join = to - from === 1 ? " and " : " to ";
  if (ya !== yb) return a + join + b;
  return (ma === mb ? da : da + " " + ma) + join + b;
}

/** The first and the last date of a stretch in few letters: "Feb 2008 to Sept 2016", or "24 Sept to 31 Oct 2010" for one of a few weeks. */
export function spell(w: Well, from: number, to: number): string {
  const o: Intl.DateTimeFormatOptions = to - from < 62 ? { month: "short" } : { day: undefined, month: "short" };
  const [a, b] = [day(w, from, o), day(w, to, o)];
  return (a.slice(-4) === b.slice(-4) ? a.slice(0, -5) : a) + " to " + b;
}

/** From when each end of a well that closed for good has its readings flagged, where the two differ. Its gauges come off one by one. */
export function ends(w: Well, e: Episode): string {
  const first = (place: Place) => {
    const { channels } = PLACES.find((p) => p.key === place)!;
    for (let d = e.from; d <= e.to; d++) if (channels.some((c) => e.holds(c, d))) return d;
    return null;
  };
  const [top, bottom] = e.cause === "closing" ? [first("top"), first("bottom")] : [null, null];
  if (top == null || bottom == null || top === bottom) return "";
  return `The readings at the top of the well are flagged from ${day(w, top, { year: undefined })}, and those at the bottom from ${day(w, bottom, { year: undefined })}.`;
}

/** The months a fault covers: "October 2010 to September 2016", or "August 2014". */
export function months(w: Well, from: number, to: number): string {
  const o: Intl.DateTimeFormatOptions = { day: undefined, month: "long", year: "numeric" };
  const [a, b] = [day(w, from, o), day(w, to, o)];
  if (a === b) return a;
  return a.slice(-4) === b.slice(-4) ? a.slice(0, -5) + " to " + b : a + " to " + b;
}

/** Two or more stretches in one line, with a month or a year they share written once: "13 and 26 December 2011". */
export function spans(w: Well, spells: [number, number][]): string {
  const words = spells.map(([a, b]) => span(w, a, b));
  const single = spells.every(([a, b]) => a === b);
  const end = (text: string, parts: number) => text.split(" ").slice(-parts).join(" ");
  for (const parts of single ? [2, 1] : [1]) {
    if (words.every((x) => end(x, parts) === end(words[0], parts))) {
      const short = words.map((x, i) => (i < words.length - 1 ? x.split(" ").slice(0, -parts).join(" ") : x));
      return short.join(single ? " and " : ", and ");
    }
  }
  return words.join(single ? " and " : ", and ");
}

const dayCount = (n: number) => n + (n === 1 ? " day" : " days");

export interface Told {
  title: string;
  /** When it happened, in full, and in few enough letters for a list. */
  when: string;
  brief: string;
}

/** The most letters that the dates of an entry in the list take. Two stretches with longer dates are given by their months. */
const WIDEST = 36;

/** One fault, or one real change, in words. */
export function tell(field: Field, w: Well, e: Episode): Told {
  const names = e.channels.map((c) => NAMES[c]);
  const toEnd = e.to >= w.days - 2;
  const spread = e.spells.length > 2;
  const when =
    e.cause === "shut"
      ? e.spells.length > 1
        ? `${e.spells.length} times between ${months(w, e.from, e.to).replace(" to ", " and ")}, ${e.days} full days in all`
        : dayCount(e.days).replace(" ", " full ") + " in " + months(w, e.from, e.to)
      : e.job
        ? spans(w, e.spells)
        : spread
          ? dayCount(e.days) + " between " + months(w, e.from, e.to).replace(" to ", " and ")
          : e.cause === "dead" && toEnd
            ? "From " + day(w, e.from) + " to the end"
            : spans(w, e.spells);
  const one = e.channels.length === 1;
  /** The gauges behind a fault at the top. The choke pressure drop is only worked out from one of them. */
  const gauges = e.channels.filter((c) => c !== "dp_choke");
  const v = valueAt(w, e.open.channel, e.open.day);
  /** Whether a gauge at the top was near zero, and not at it, on one of the days. */
  const near = () => e.spells.some(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i).some((d) => reasonsAt(field, w, "whp", d, false).includes("choke_pressure_order")));
  const title = (): string => {
    switch (e.cause) {
      case "dead":
        return "Downhole gauge failed";
      case "hold":
        return "Recording system stopped";
      case "waiting":
        return "Before the well started";
      case "closing":
        return "After the well closed for good";
      case "out":
        return e.place === "bottom" ? "Downhole gauge dropped out" : (gauges.length === 1 ? capital(NAMES[gauges[0]]) : "Wellhead gauges") + " read zero" + (near() ? " or close to it" : "");
      case "silent":
        return "Annulus pressure read zero";
      case "stuck":
        if (!one) return (e.place === "all" ? "Gauges" : e.place === "bottom" ? "Downhole gauge" : "Wellhead gauges") + " stuck on one value";
        return capital(names[0]) + " stuck" + (!spread && v != null ? " at " + formatNumber(v, 1) + " " + field.channels[e.open.channel].unit : "");
      case "cold":
        return "Downhole gauge read too " + (e.channels.includes("dhp") ? "low" : "cold");
      case "order":
        return "Readings that can't both be right";
      case "hours":
        return "Hours and volumes that don't match";
      case "negative":
        return "Negative " + names[0] + " volume";
      case "split":
        return "Oil and water split wrongly";
      case "jump":
        return capital(names[0]) + " volume jumped with no other change";
      case "shift":
        return "Downhole gauge came back too high or too low";
      case "pumped":
        return "Cold seawater pumped in";
      case "shut":
        return "Well closed";
      case "job":
        return changedBy(e.job!);
    }
  };
  const brief = e.job ? when + CHECKED[checked(w, e.job)] : e.spells.length === 2 && when.length > WIDEST ? months(w, e.from, e.to).replace(" to ", " and ") : when;
  return { title: title(), when, brief };
}
