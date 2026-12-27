// One reading on one day: its value and its label, why it has that label, the readings that move with it, and what the crew
// wrote at the time.
import { el, icon, link, square } from "./dom";
import { workOf } from "./episodes";
import { against, asFull, changed, dayOf, FLAGGED, flooded, formatDate, formatNumber, has, isoOf, LABEL, MEANS, pumped, reasonsAt, shutIn, stopped, trustAt, valueAt } from "./model";
import { ruleOf } from "./rulebook";
import { explain, means, term } from "./tooltip";
import type { Field, Well } from "./types";
import { BESIDE, BOTH_ZERO, DOING, INPUTS, inFull, meaning, MISSED, PROOF, STOPPED_EARLY, WHY, ZERO } from "./words";

/** The reading that is open. */
export interface Picked {
  field: Field;
  well: Well;
  channel: string;
  day: number;
  events: boolean;
}

/** A value with the decimals of its reading, for a table that has the unit beside the name. Only an exact zero is written as one. */
export function numeral(field: Field, channel: string, v: number | null): string {
  if (v == null) return "No value";
  const least = 1 / 10 ** field.channels[channel].decimals;
  if (v && Math.abs(v) < least / 2) return "< " + least;
  return v === 0 ? "0" : formatNumber(v, field.channels[channel].decimals).replace("-", "−");
}
export const valueText = (field: Field, channel: string, v: number | null) => numeral(field, channel, v) + (v == null ? "" : " " + field.channels[channel].unit);

export function button(className: string | null, press: (b: HTMLButtonElement) => void, ...inside: Parameters<typeof el>[2][]): HTMLButtonElement {
  const b = el("button", className, ...inside);
  b.type = "button";
  b.onclick = () => press(b);
  return b;
}

// ---------- words ----------
/** What a closed well does to a reading that passed. */
function realWhy({ field, well, channel, day, events }: Picked): string {
  if (pumped(field, well, channel, day, events)) return WHY.pumped_in;
  const all = stopped(field, well, day) === "all";
  const { label, kind, unit } = field.channels[channel];
  const flows = ["volume", "time"].includes(kind);
  if (all && !shutIn(field, well, day)) return "The well was closed that day, though the file has a small volume for it." + (flows ? "" : " No rule found a fault in this reading.");
  const closed = all ? "The well was closed that day" : "The well was closed for part of the day";
  if (flows) {
    if (all) return closed + ", so nothing flowed and the reading is right.";
    if (against(field, well, day) === "none") return closed + ", and no volume is recorded for the hours that it ran.";
    if (asFull(field, well, channel, day)) return `${closed}, yet about as much ${label.toLowerCase()} is recorded as on a full one. Each well's volumes are worked out by calculation, so one of them can be off on a day like this.`;
    return closed + (kind === "time" ? "." : ", so less flowed than on a full day.");
  }
  return closed + (["bar", "°C"].includes(unit) ? ", and pressures and temperatures move when the flow stops" : "") + ". No rule found a fault in this reading.";
}

/** What gives a reading away that no rule flagged, where it is known to be wrong. */
const missed = (well: Well, channel: string, day: number): string[] => {
  const date = isoOf(well.start, day);
  return MISSED.filter((m) => m.well === well.name && m.channels.includes(channel) && m.days.some(([from, to]) => date >= from && date <= to)).map((m) => m.says);
};

/** What speaks against a reading that no rule flagged: a fault that the rules miss, in the reading itself or in one that it is calculated from, or hours and volumes that don't fit each other. */
export function doubts({ field, well, channel, day, events }: Picked): string[] {
  if (trustAt(field, well, channel, day, events) !== "valid") return [];
  const says = missed(well, channel, day);
  for (const input of INPUTS[channel] ?? []) {
    if (missed(well, input, day).length) says.push(`This is calculated from the ${field.channels[input].label.toLowerCase()}, which is probably wrong on this day.`);
  }
  const rate = channel === "oil_rate";
  const is = rate || ["volume", "time"].includes(field.channels[channel].kind) ? against(field, well, day) : null;
  if (is === "ran" || is === "full") {
    const both = `The file says that the well ran for ${formatNumber(valueAt(well, "hours", day)!, 1)} hours that day, yet it has about the volume of a full day.`;
    const which = is === "full" ? "One of the two may be wrong." : "The choke stayed as open as on a full day, so the well probably ran all day and the hours are wrong.";
    says.push([both, which, rate && "The oil rate is worked out from the hours, so it is too high."].filter(Boolean).join(" "));
  }
  return says;
}

/** The findings to read on a reading, the crew's account first: the ones that set its label, or all of them where none did. */
export function findings({ field, well, channel, day, events }: Picked): { code: string; rule: string; text: string }[] {
  const t = trustAt(field, well, channel, day, events);
  const found = reasonsAt(field, well, channel, day, events)
    .filter((code) => field.reasons[code])
    .map((code) => ({ code, ...field.reasons[code] }));
  const set = found.filter((r) => r.trust === t);
  return (set.length ? set : found).sort((a, b) => a.rule[0].localeCompare(b.rule[0]));
}

/** The share by which a reading fell from the day that it is compared with. */
function fall(picked: Picked, channel: string): number {
  const [before, now] = [reference({ ...picked, channel }), picked.day].map((d) => valueAt(picked.well, channel, d));
  return before && now != null ? 1 - now / before : 0;
}

/** The share that the pressure and the temperature at the bottom both have to fall by to show that their gauge stopped during the day. */
const LONG_WAY = 0.2;

/** What a gauge that reads too cold comes down to. Cold alone is a fault of its own, and where the pressure fell as far, the gauge had stopped for part of the day. */
function cold(picked: Picked): string {
  const { field, well, channel, day } = picked;
  if (["dhp", "dht"].every((c) => fall(picked, c) > LONG_WAY)) return STOPPED_EARLY;
  const now = field.contexts[well.context[day]];
  const usual = `more than 5 °C colder than usual for this well${now === "flowing" ? " while it flows" : now === "shut_in" ? " while it is closed" : ""}`;
  return channel === "dht" ? `The gauge reads ${usual}.` : `The temperature at the bottom is ${usual}, so the pressure beside it is in doubt too.`;
}

/** The first day of a gauge that failed for good. */
function firstOf({ field, well, channel, day, events }: Picked, code: string): number {
  let first = day;
  for (let d = day - 1; d >= 0; d--) {
    const codes = reasonsAt(field, well, channel, d, events);
    if (codes.includes(code)) first = d;
    else if (codes.length || trustAt(field, well, channel, d, events) === "valid") break;
  }
  return first;
}

/** After this many days, a pressure read in the closed well says little about the reservoir. */
const OLD = 30;

/** What one finding on a reading says. */
function told(picked: Picked, { code, text }: { code: string; text: string }): string {
  const { field, well, channel, day } = picked;
  const now = field.contexts[well.context[day]];
  switch (code) {
    case "dropout":
      return channel === "whp" && !now.startsWith("flowing") ? BOTH_ZERO : ZERO[channel];
    case "part_day_outage": {
      // A pressure that was rising falls by a smaller share than the temperature, which the table beside this shows.
      const less = now === "shut_in" && fall(picked, "dht") - fall(picked, "dhp") > 0.01;
      return WHY[code] + (less ? " The pressure fell a little less, since it goes on rising at the bottom of a closed well." : "");
    }
    case "cold_reading":
      return cold(picked);
    case "low_drawdown": {
      const drive = driveOn(well, day);
      if (!drive || day - drive.read < OLD) return WHY[code];
      return `The pressure at the bottom of the well was less than 10 bar below the reservoir's, which was last read on ${formatDate(well.start, drive.read)} and had probably risen since. The real difference was larger, so this value is too high. The check for sudden changes can't judge the well by it.`;
    }
    case "failed_gauge": {
      const first = firstOf(picked, code);
      return first === day ? WHY[code] : `The downhole gauge has read zero since ${formatDate(well.start, first)}. It never worked again.`;
    }
  }
  return WHY[code] ?? text;
}

/** Why a reading has its label, with what the crew was doing in the well that day. Their work comes first where it explains the reading. */
export function sayings(picked: Picked): string[] {
  const { field, well, channel, day, events } = picked;
  const real = changed(field, well, channel, day, events);
  const all = findings(picked);
  // Where the recording system had stopped, that is why each of the values repeats.
  const held = all.some((r) => r.code === "field_hold");
  const why = all.filter((r) => !held || r.code !== "held_value").map((r) => told(picked, r));
  const says = [...(why.length ? why : [real ? realWhy(picked) : MEANS[trustAt(field, well, channel, day, events)]]), ...doubts(picked)];
  const job = well.jobs.find((j) => j.opened && day >= j.first && day <= j.last);
  if (!job) return says;
  return real ? [workOf(well, job), ...says] : [...says, workOf(well, job)];
}

// ---------- the readings beside it ----------
/** The readings that move with one when the well changes. */
export const usual = (field: Field, well: Well, channel: string): string[] => BESIDE[channel].filter((c) => has(field, well, c)).slice(0, 2);

/** The two readings to set beside this one: those that a finding on it rests on, then those that move with it when the well changes. One that failed that day says little about the well, and one that has values only on the days around it says less, so they come last. */
export function companions({ field, well, channel, day, events }: Picked): string[] {
  const proof = reasonsAt(field, well, channel, day, events).flatMap((code) => PROOF[code] ?? []);
  const all = [...new Set([...proof, ...BESIDE[channel]])].filter((c) => c !== channel && has(field, well, c));
  const [there, gone] = [true, false].map((held) => all.filter((c) => (valueAt(well, c, day) != null) === held));
  const failed = (c: string) => !proof.includes(c) && trustAt(field, well, c, day, events) === "failed";
  const near = (c: string) => Array.from({ length: 15 }, (_, i) => day - 7 + i).some((d) => valueAt(well, c, d) != null);
  return [...there.filter((c) => !failed(c)), ...there.filter(failed), ...gone.filter(near)].slice(0, 2);
}

/** The other gauges and volumes that show whether the well itself changed, for each reading that a gauge takes. */
const WITNESSES: Record<string, string[]> = { dhp: ["whp", "oil"], dht: ["whp", "oil"], whp: ["dhp", "oil"], wht: ["oil", "dhp"] };
/** The share by which a reading has to move from one day to the next to count as a drop, as steady, and as moving. */
const [DROP, STEADY, MOVING] = [0.05, 0.03, 0.02];

/**
 * What the rest of the well did on the day of a flagged reading, where that settles whether the well changed: it went on as
 * before while the reading dropped, or it moved while the reading stood still.
 */
export function witnessed({ field, well, channel, day, events }: Picked): string {
  const witnesses = WITNESSES[channel];
  const [v, before] = [valueAt(well, channel, day), valueAt(well, channel, day - 1)];
  const flowing = [day - 1, day].every((d) => field.contexts[well.context[d]] === "flowing");
  if (!witnesses || v == null || !before || !flowing || !FLAGGED.has(trustAt(field, well, channel, day, events))) return "";
  const moves = witnesses.map((c) => {
    const [a, b] = [day - 1, day].map((d) => (trustAt(field, well, c, d, events) === "valid" ? valueAt(well, c, d) : null));
    return a && b != null ? Math.abs(b / a - 1) : null;
  });
  if (moves.some((m) => m == null)) return "";
  const names = witnesses.map((c, i) => (i ? field.channels[c].label.toLowerCase() : field.channels[c].label)).join(" and ");
  if (Math.abs(v / before - 1) >= DROP) {
    if (moves.some((m) => m! > STEADY)) return "";
    // Without any pressure at the bottom nothing would push the oil up.
    return channel === "dhp" && !v ? `${names} hardly changed that day, and oil can't flow without pressure at the bottom. The gauge had failed, and the well went on producing.` : `${names} hardly changed, so the well was producing as before.`;
  }
  if (v !== before) return "";
  if (moves.every((m) => m! >= MOVING)) return `${names} both changed that day, so a working gauge would have moved too.`;
  return channel === "dht" ? "In a well that flows steadily, the temperature at the bottom can hold this still in a working gauge too. This is the least certain kind of flag." : "";
}

/** The findings that rest on the day before: a value that repeats it. */
const REPEATS = ["held_value", "field_hold"];

/** The day to compare a reading with. One that repeats the day before is set beside that day. Any other is set beside the last day of the two weeks before it with a value that passed, and a flagged one beside a day on which the well was doing the same, where there is one. The hours say themselves what a well was doing, so flagged hours can't choose a day by it. */
export function reference({ field, well, channel, day, events }: Picked): number {
  const label = (d: number) => trustAt(field, well, channel, d, events);
  if (reasonsAt(field, well, channel, day, events).some((code) => REPEATS.includes(code)) && valueAt(well, channel, day - 1) != null) return day - 1;
  const passed = Array.from({ length: Math.min(14, day) }, (_, i) => day - 1 - i).filter((d) => valueAt(well, channel, d) != null && ["valid", "allocated"].includes(label(d)));
  const alike = FLAGGED.has(label(day)) && channel !== "hours" ? passed.find((d) => well.context[d] === well.context[day]) : undefined;
  return alike ?? passed[0] ?? day - 1;
}

/** The reading and those beside it, that day and a day before it: what tells a fault from a real change. `dated` writes the day in its first row, where no heading over it does. */
export function dayTable(picked: Picked, rest: string[], dated: boolean): HTMLElement | null {
  const { field, well, channel, day, events } = picked;
  const days = [reference(picked), day].filter((d) => d >= 0);
  const rows = [channel, ...rest].filter((c) => days.some((d) => valueAt(well, c, d) != null));
  if (!rows.length) return null;
  /** The heading of a day. One further back says why it was chosen. */
  const named = (d: number) => {
    if (d >= day - 1) return d === day ? "That day" : "Day before";
    const alike = FLAGGED.has(trustAt(field, well, channel, day, events)) && well.context[d] === well.context[day];
    const why = `The most recent earlier day ${alike ? "on which the well was doing the same and" : "on which"} no rule flagged this reading. It is here to compare with.`;
    return term(formatDate(well.start, d, { month: "short", year: undefined }), () => means(formatDate(well.start, d), why));
  };
  const head = el("tr", null, el("th", null, dated && formatDate(well.start, day)), ...days.map((d) => el("th", null, named(d))));
  const table = el("table", "beside", head);
  for (const c of rows) {
    const { label, unit } = field.channels[c];
    const row = el("tr", c === channel ? "me" : null, el("th", null, term(label, () => means(label, meaning(c, unit))), el("small", null, unit)));
    for (const d of days) {
      const v = valueAt(well, c, d);
      const t = trustAt(field, well, c, d, events);
      const flagged = v != null && FLAGGED.has(t) && square(t);
      if (flagged) flagged.title = LABEL[t];
      row.append(el("td", null, flagged, el("span", "num", numeral(field, c, v))));
    }
    table.append(row);
  }
  return table;
}

// ---------- the facts ----------
/** What the well was doing that day. */
export function doing({ field, well, day, events }: Pick<Picked, "field" | "well" | "day" | "events">, over: boolean): string {
  if (over) return "Closed for good";
  if (flooded(field, well, day, events)) return "Closed, with seawater pumped in";
  const hours = valueAt(well, "hours", day);
  const now = field.contexts[well.context[day]] ?? "no_row";
  // The file can hold a volume on a day without hours. Where that volume is a trace the well was closed, and otherwise what it did isn't known.
  if (hours === 0 && now.endsWith("_part")) return stopped(field, well, day) ? "Closed, with a small volume recorded" : "No hours on stream recorded";
  const part = hours && hours < 23.5 ? formatNumber(hours, 1) + " hours" : "";
  if (part && now === "before_start") return `${DOING[now]}, though ${part} are recorded`;
  return DOING[now] + (part && ", " + part);
}

/** What the well was doing, and which rules set the label. */
export function facts(picked: Picked, over: boolean): HTMLElement {
  const { field, well, channel, day, events } = picked;
  const rules = [...new Set(findings(picked).map((r) => r.rule))];
  const list = el("dl", "facts");
  const add = (name: Node | string, ...says: (Node | string)[]) => list.append(el("dt", null, name), el("dd", null, ...says));
  /** A name that opens what it means. */
  const named = (name: string, says: string) => term(name, () => means(name, says));
  add("The well", doing(picked, over));
  const drive = channel === "index" && driveOn(well, day);
  if (drive) {
    add(named("Reservoir", "The pressure in the reservoir, taken as the highest pressure read at the bottom of the closed well in the past year."), `${valueText(field, "dhp", drive.reservoir)}, read on ${formatDate(well.start, drive.read)}`);
    add(named("Driving pressure", "How far the pressure in the reservoir is above the pressure at the bottom of the well."), valueText(field, "dhp", drive.pressure));
  }
  const sea = pumped(field, well, channel, day, events);
  const rule = (id: string) => {
    const { name, says } = ruleOf(field, id);
    return explain(link("#rules/" + id, name), () => means(name, says));
  };
  const links = (sea ? ["seawater"] : rules).map(rule);
  if (links.length) add(rules.includes("sudden") ? "The check" : links.length > 1 ? "The rules" : "The rule", ...links.flatMap((a, i) => (i ? [", ", a] : [a])));
  return list;
}

/** What the productivity of a day rests on: the pressure in the reservoir, the day it was read, and how far the bottom of the well was below it. */
export function driveOn(well: Well, day: number): { reservoir: number; read: number; pressure: number } | null {
  const from = well.reservoir.find(([first, last]) => day >= first && day <= last);
  const [dhp, index] = ["dhp", "index"].map((c) => valueAt(well, c, day));
  return from && dhp != null && index != null ? { reservoir: from[2], read: from[3], pressure: from[2] - dhp } : null;
}

// ---------- the crew's words ----------
/** The day a drilling report covers. Its file is named after the morning that followed. */
const covers = (report: string) => isoOf(report.match(/(\d{4}_\d\d_\d\d)\.xml$/)![1].replaceAll("_", "-"), -1);

/** A piece of a drilling report, with the day and the time it was written for. */
const crewQuote = ({ date, time, text }: { date: string; time: string; text: string }): HTMLElement =>
  el("div", "quote", "“" + text + "”", el("small", null, "Drilling report, " + formatDate(date, 0) + " at " + time));

/** What the crew wrote about this day or the days close to it, the closest first. */
export function crewEntries({ field, well, day }: Pick<Picked, "field" | "well" | "day">): { date: string; time: string; text: string }[] {
  const from = (iso: string) => Math.abs(dayOf(well.start, iso) - day);
  return [
    ...field.events.filter((e) => e.well === well.name && from(e.date) <= 3),
    ...field.records.filter((r) => r.well === well.name && from(r.date) <= 1),
    ...well.jobs.filter((job) => job.opened).flatMap((job) => job.work.filter((x) => from(x.date) <= 3)),
  ]
    .map((e) => ({ off: from(e.date), date: covers(e.report), time: e.time, text: e.excerpt }))
    .filter((e, i, all) => all.findIndex((o) => o.date === e.date && o.text === e.text) === i)
    .sort((a, b) => a.off - b.off)
    .slice(0, 3);
}

/** Pieces of the crew's reports, with their short names and trade words explained. */
export function crewsWords(said: { date: string; time: string; text: string }[]): HTMLElement | null {
  if (!said.length) return null;
  const short = inFull(said.map((e) => e.text).join(" "));
  return el("div", null, ...said.map(crewQuote), short && el("p", "in-full", short));
}

export function fold(name: string, inside: HTMLElement, open: boolean): HTMLDetailsElement {
  const d = el("details", null, el("summary", null, name, icon("chev")), inside);
  d.open = open;
  return d;
}
