// The alarms for changes in how a well behaves: what each one is and what is known behind it, in plain words, its marks on
// the chart, and what the page says when one is open.
import { el, icon, lines } from "./dom";
import { atDay, C, FONT, note, ring, type Drawn, type Scale } from "./draw";
import { did, span, when, workOf } from "./episodes";
import { formatDate, formatNumber, has, isoOf, median, trustAt, valueAt } from "./model";
import { crewsWords, fold } from "./reading";
import { means, term } from "./tooltip";
import type { Alarm, Behind, Check, Field, Job, JobWork, Watched, Well } from "./types";
import { SM3, WHAT } from "./words";

export const CHECKS: Check[] = ["sudden", "water"];
/** The reading that each check follows. */
export const FOLLOWS: Record<Check, string> = { sudden: "index", water: "water_cut" };
/** The readings that say most about an alarm. The pressure lost on the way up the tubing shows how heavy the fluid is, where a working gauge could measure it. */
export const showsOf = (a: Pick<Alarm, "check" | "heavier">): string[] => (a.check === "sudden" ? ["dhp", "choke", "oil"] : a.heavier == null ? ["water", "oil"] : ["dp_tubing", "water"]);
export const NAME: Record<Check, string> = { sudden: "Sudden changes", water: "Rises in water" };

/** What each kind of circle stands for, with the strongest evidence first. */
export const KEY: Record<Behind, string> = {
  job: "Explained by the crew's work",
  marked: "Also marked by two AI agents",
  nothing: "Raised by the check alone",
};
export const BEHIND = Object.keys(KEY) as Behind[];
/** What the circles on a chart or in the calendar mean. */
export const CIRCLES = "The day an alarm was raised. A full circle is explained by work that the crew did, a half one was also marked by two AI agents, and a hollow one was raised by the check alone.";
/** The circle of an alarm, for a list or a line of text. */
export const mark = ({ behind }: Pick<Alarm, "behind">): HTMLElement => el("span", "ring " + behind);
/** The sign for the alarms of a well in a key: one circle of each kind that it has. */
export const marksOf = ({ alarms }: Pick<Well, "alarms">): HTMLElement =>
  el("span", "marks", ...BEHIND.filter((behind) => alarms.some((a) => a.behind === behind)).map((behind) => mark({ behind })));

export const alarmOn = (w: Well, iso: string): Alarm | undefined => w.alarms.find((a) => isoOf(w.start, a.raised) === iso);
export const produces = (w: Well): boolean => w.role.toLowerCase().includes("producer");

/** The days to show around an alarm: those it was judged on, and what came after. */
export function daysAround(w: Well, a: Alarm): [number, number] {
  const [[since], [, until]] = a.compared;
  const [from, to] = a.check === "water" ? [since - 5, a.raised + 100] : [Math.min(since, a.raised - 60) - 10, Math.max(until, a.raised) + 60];
  return [Math.max(0, from), Math.min(w.days - 1, to)];
}

/** Why a check can't say whether a well changed: on any day, or from the day given. The longest of the texts that fits is used. */
export function unjudged(field: Field, w: Well, check: Check): { from: number; says: string[] } | null {
  if (!w.judged[check].length) return { from: 0, says: [check === "sudden" ? "Not checked: no downhole gauge" : "Not checked: too few days of oil"] };
  if (check !== "sudden" || !has(field, w, "dhp")) return null;
  const last = w.judged.sudden[w.judged.sudden.length - 1][1];
  const other = w.judged.water[w.judged.water.length - 1][1];
  if (other - last <= 365) return null;
  return { from: last + 1, says: [`Not checked after ${month(w, last)}: the gauge had failed`, "Not checked: gauge failed", "Not checked"] };
}

// ---------- words ----------
const month = (w: Watched, day: number) => formatDate(w.start, day, { day: undefined });

export function titleOf(a: Pick<Alarm, "check" | "change">): string {
  if (a.check === "water") return "Rise in water";
  return a.change > 0 ? "Sudden rise in productivity" : "Sudden fall in productivity";
}

const jobOf = (w: Watched, a: Alarm): Job | undefined => w.jobs.find((j) => j.name === a.job);

/** What to make of an alarm that no work of the crew explains. */
type Judged = "real" | "open" | "false";
export const JUDGED: Record<Judged, string> = {
  real: "Probably a real change",
  open: "Can't be settled from the readings",
  false: "Probably a false alarm",
};
/** The drawing that stands for each of them. */
export const SIGNS: Record<Judged, string> = { real: "real", open: "unsure", false: "false" };

const STOPPED = "The two wells that pump water into the reservoir were closed from 9 to 13 May 2014";

/** What there is to say about single alarms, by well and day. Those that the crew's work explains need no judgement. `untold` marks the ones after which productivity says nothing about whether the change lasted, since its own values couldn't be trusted. */
export const NOTES: Record<string, { is?: Judged; says: string; untold?: boolean }> = {
  "F-12 2015-07-20": {
    is: "real",
    says: "Water had been rising since January 2015, in a new part of the well that the crew opened in November 2014. The alarm came late, because until then the check compared the well with the 96% of water that it gave before that work.",
  },
  "F-12 2016-03-04": {
    is: "open",
    says: "The field as a whole gave more water: it went from 76% to 83% of the field's liquid over the same time. From 22 February to 11 March 2016 the recorded water of F-12 and three other wells rose or fell by the same percentage every day, since each well's volume is its share of the field's total. The volumes can't show which well the extra water came from.",
  },
  "F-14 2009-01-25": {
    is: "false",
    untold: true,
    says: "Productivity is worked out from the pressure in the reservoir, which can be measured only while the well is closed. That pressure had probably risen since it was last measured, in July 2008, so productivity looked higher than it was. Part of the rise comes from the volumes: on 15 January F-14 was given about 620 Sm³ more oil a day and F-12 about 740 less, while the pressures hardly moved.",
  },
  "F-14 2009-04-02": {
    is: "false",
    untold: true,
    says: "By February the pressure in the reservoir had probably risen since it was last measured, which made productivity look too high. No water was pumped in from 10 to 27 March 2009, the pressure fell again, and productivity came back to about where it had been in early January.",
  },
  "F-14 2010-06-22": { is: "real", says: "The water had come in during 2009, and was rising again after some months at about half of the liquid." },
  "F-14 2012-10-25": {
    is: "real",
    says: "The cause is unknown. The choke, the valve that controls the flow, was closed to about half. That normally cuts the flow, but the well gave as much as before, from less driving pressure. On 20 and 21 October, just before the change shows, part of its flow was probably counted for F-12.",
  },
  "F-14 2014-05-15": {
    is: "open",
    says: `${STOPPED}, which may have lowered the pressure there for some days. The well itself may not have changed. Productivity fell on F-11 in the same week.`,
  },
  "F-14 2015-02-24": {
    is: "open",
    says: "About twice as much water as before was pumped into the reservoir in the second week of February 2015, which may have raised the pressure there. The well itself may not have changed.",
  },
  "F-14 2016-01-16": {
    is: "false",
    says: "From 5 to 12 January 2016 the water pumped into the reservoir went up by more than half, which may have raised the pressure there. The well itself had probably not changed.",
  },
  "F-11 2014-05-14": { is: "open", says: `${STOPPED}. Productivity fell on F-14 in the same week, so the two alarms may share that cause.` },
  "F-11 2014-08-30": {
    is: "false",
    says: "The well had been closed for five days, and was opened again with the choke, the valve that controls the flow, only about half as far open as before. With less flow the value depends more on the pressure in the reservoir, and the reading used for that was a year old. The choke was opened further on 3 September, and productivity was back up the next day.",
  },
  "F-11 2015-03-18": {
    is: "real",
    says: "The cause is unknown. Productivity rose within two days, while the choke, the valve that controls the flow, stayed about 22% open. Wellhead pressure rose from 40 to 52 bar at the same time.",
  },
  "F-11 2015-09-01": {
    is: "real",
    says: "The water was probably recorded late. The fluid in the well had been getting heavier for months, and water is heavier than oil. The recorded share of water then jumped in a single day in July, while the pressures hardly moved.",
  },
  "F-11 2016-04-26": { says: "The new holes had probably given too much water. The alarm probably came from the well settling after the work." },
  "F-15 D 2014-11-21": {
    is: "open",
    says: "Oil and water aren't measured well by well. The field's total is shared out between the wells by calculation, and a change in the shares can look like water arriving.",
  },
  "F-15 D 2015-08-22": { says: "Water probably came in through the new holes." },
};
export const noteOf = (w: Well, a: Alarm) => NOTES[w.name + " " + isoOf(w.start, a.raised)];

/** Whether the change behind an alarm is probably real. One that both agents marked is, and one that nothing points to is probably a false alarm unless its note says otherwise. */
export const judged = (w: Well, a: Alarm): Judged | null => (a.behind === "job" ? null : (noteOf(w, a)?.is ?? (a.behind === "marked" ? "real" : "false")));

/** What an alarm comes down to, in a few words. */
export function verdictOf(w: Well, a: Alarm): string {
  const is = judged(w, a);
  return is ? JUDGED[is] : KEY.job;
}

/** The drawing that stands for what an alarm comes down to: the crew's work, or how likely it is that the well changed. The circle on the chart stands for the evidence, so this isn't one. */
export function signOf(w: Well, a: Alarm): string {
  const is = judged(w, a);
  return is ? SIGNS[is] : "job";
}
export const verdictSign = (w: Well, a: Alarm): SVGSVGElement => icon(signOf(w, a), "sign");

/** What an alarm comes down to, short enough to follow its date in the list. */
const BRIEF: Record<Judged, string> = { real: "probably a real change", open: "can't be settled", false: "probably a false alarm" };

/** What is known behind an alarm, to follow its date in the list. */
export function brief(w: Well, a: Alarm): string {
  const job = jobOf(w, a);
  if (!job) return BRIEF[judged(w, a)!];
  return did(job, "plug set") ? "after a part was sealed off" : "after new holes were opened";
}

/** Why a sudden change that nothing else points to is probably false. */
function doubt(a: Alarm): string {
  if (a.beside === "choke_move") return "The choke, the valve that controls the flow, was moved at about the same time.";
  if (a.beside !== "restart") return "Most sudden alarms that were raised by the check alone are probably false.";
  return "The well had just been opened again, and " + (a.change > 0 ? "productivity is higher for a few days after a well has been closed." : "its flow takes some days to settle.");
}

/** Where the crew left no report of a change, why that says little. */
const NO_REPORT = "No rig was working on the well at the time, so there is no report.";

/** The months in which both agents knew of a change before they read the record. */
export const SEEN = new Set(["F-11 March 2015"]);

/** What stands behind an alarm that no work of the crew explains, or what was looked at where nothing does. */
function evidence(w: Well, a: Alarm): string {
  if (a.behind === "nothing") {
    // Running instruments through a well leaves it as it was.
    const ran = w.jobs.find((j) => !j.opened && j.last >= a.compared[0][0] && j.last <= a.raised);
    return ran
      ? `The crew had run instruments through the well ${when(w, ran, "logged", false)}, which doesn't change it. Neither of the two AI agents who went through the same readings marked a change.`
      : NO_REPORT + " Neither of the two AI agents who went through the same readings marked a change.";
  }
  const agents = "Two AI agents went through the same readings without seeing the alarms, and both marked ";
  if (a.check === "water") return `${agents}the water as rising from ${month(w, a.begins)}.`;
  return agents + "a change here. " + (SEEN.has(w.name + " " + month(w, a.raised)) ? "They had seen this change mentioned before they began, so their marks count for less. " : "") + NO_REPORT;
}

/** What the weight of the fluid in the well says about a rise in water. It can't tell where the downhole gauge had failed. */
function weight(w: Well, a: Alarm): string {
  if (a.heavier == null) return "The downhole gauge had failed by then, so the alarm rests on the recorded volumes alone.";
  const heavier = `The fluid in the well became heavier by ${formatNumber(a.heavier, 0)} bar over the same time, worked out from the pressures and the flow. Water is heavier than oil, `;
  return heavier + (judged(w, a) === "open" ? "so this points to water, but the weight drifts by a few bar for other reasons too." : "so this points to real water.");
}

/** What is known behind an alarm, in full. The crew's work comes first where there is any, and otherwise what there is to say for or against a change. */
export function story(w: Well, a: Alarm): string[] {
  const job = jobOf(w, a);
  const own = noteOf(w, a)?.says ?? (a.behind === "nothing" ? doubt(a) : "");
  const water = a.check === "water" && !own.includes("heavier") ? weight(w, a) : "";
  return (job ? [workOf(w, job), own, water] : [own, water, evidence(w, a)]).filter(Boolean);
}

/** How it went on where the crew's work changed a well for a season or more. */
export const LATER: Record<string, string> = {
  "F-15 D 2015-08-19": "Productivity came down again as the well settled. In October it was still almost three times as high as before the work.",
  "F-1 C 2015-01-05": "Productivity came down again as the well settled. In the spring it was still more than twice as high as before the work.",
};

/** The number of days of flow after a sudden change that show whether it lasted. */
export const AFTER = 30;

/** What productivity was over the days of flow after a sudden change, and whether that is closer to where it had gone than to where it came from. */
export function lasting(field: Field, w: Well, a: Alarm): { days: number; level: number; lasted: boolean } | null {
  const values: number[] = [];
  for (let day = a.raised + 1; day < w.days && values.length < AFTER; day++) {
    const v = valueAt(w, "index", day);
    if (v != null && field.contexts[w.context[day]] === "flowing") values.push(v);
  }
  if (!values.length) return null;
  const level = median(values);
  // The check works in logarithms, and the usual level stands in the middle of the usual range.
  const far = (from: number) => Math.abs(Math.log(level / from));
  return { days: values.length, level, lasted: far(a.level) < far(Math.sqrt(a.low * a.high)) };
}

/** What the days that followed showed. */
export function after(field: Field, w: Well, a: Alarm): string {
  if (a.check === "water") return "After two more weeks of flow, the " + (a.confirmed ? "water was still as high." : "rise no longer stood out.");
  const later = LATER[w.name + " " + isoOf(w.start, a.raised)];
  const next = noteOf(w, a)?.untold ? null : lasting(field, w, a);
  if (later || !next) return later ?? "";
  const { days, level, lasted } = next;
  return `The change ${lasted ? "lasted" : "didn't last"}. Over the ${days < AFTER ? `${days} days of flow that were left` : `next ${days} days of flow`}, productivity ${lasted ? "was" : "went back to"} about ${formatNumber(level, level < 10 ? 1 : 0)}.`;
}

/** What happened before an alarm, to mark on its chart, in words that get shorter for a narrow one. */
export function eventOf(w: Watched, a: Alarm): { from: number; to: number; says: string[] } | null {
  const job = jobOf(w, a);
  if (job && did(job, "straddle set")) return { from: job.first, to: job.last, says: ["New holes opened and sealed", "New holes"] };
  if (job) {
    const [work, name] = did(job, "plug set") ? ["plug set", "Plug set"] : ["perforated", "New holes"];
    return { from: job.first, to: job.last, says: [name + ", " + when(w, job, work, false).replace(/^(on|from) /, ""), name] };
  }
  if (a.behind !== "marked" || a.check !== "water") return null;
  const name = "Water starts to rise";
  return { from: a.begins, to: a.begins, says: [name + ", " + formatDate(w.start, a.begins, { year: undefined }), name, "Rise starts"] };
}

// ---------- marks on the chart ----------
/** The number of days that each check takes the median of. */
export const SPAN: Record<Check, number> = { sudden: 7, water: 14 };
/** The number of days before a sudden change that it is compared with. */
export const SPAN_BEFORE = 14;

/** The line that a check goes by: on each full day of flow, the median of that day and the ones before it. */
export function levels(field: Field, w: Watched, check: Check): { day: number; level: number }[] {
  const channel = FOLLOWS[check];
  const last: number[] = [];
  const out: { day: number; level: number }[] = [];
  for (let day = 0; day < w.days; day++) {
    const v = valueAt(w, channel, day);
    // The check for sudden changes takes in every day that has the index, and judges by the driving pressure of a whole week.
    if (v == null || field.contexts[w.context[day]] !== "flowing" || (check === "water" && trustAt(field, w, channel, day, false) !== "valid")) continue;
    if (last.push(v) > SPAN[check]) last.shift();
    if (last.length === SPAN[check]) out.push({ day, level: median(last) });
  }
  return out;
}

/** Words beside the mark of what came before an alarm: on its left, or between it and the alarm's own line. The longest that fit are used. */
function beside(g: CanvasRenderingContext2D, s: Scale, says: string[], [from, to]: [number, number], alarm: number, y: number): void {
  g.font = `13px ${FONT}`;
  for (const text of says) {
    const wide = g.measureText(text).width + 8;
    if (from - wide >= s.x0) return note(g, text, from - 8, y, "right", "ink-2", false);
    if (to + wide <= alarm - 6) return note(g, text, to + 8, y, "left", "ink-2", false);
  }
}

/** Room above the readings of an open alarm, for the words on its chart. */
export const headOf = (a: Alarm | null): number => (a ? 20 : 0);

/** The words on an alarm's chart: what happened before it, and the name of the range, where there is no key to say what it is. */
interface Lettering {
  event?: boolean;
  range?: boolean;
}

/** What an open alarm was raised on: the range that is usual for the well, the line that left it, and what happened before. */
export function drawAlarm(g: CanvasRenderingContext2D, field: Field, w: Watched, a: Alarm, s: Scale, { Y }: Drawn, box: { top: number; height: number }, { event = true, range = false }: Lettering = {}): void {
  const [[since], [, until]] = a.compared;
  const x = (day: number) => Math.min(s.x1, Math.max(s.x0, atDay(s, day)));
  const [left, high, low] = [x(since), Y(a.high), Y(a.low)];
  g.fillStyle = C.ink;
  g.globalAlpha = 0.1;
  g.fillRect(left, high, x(until + 1) - left, low - high);
  g.globalAlpha = 1;
  const e = eventOf(w, a);
  // The words on the range keep clear of the alarm's own line and of what happened before it.
  let room = x(a.raised);
  if (e && e.to >= s.lo && e.from <= s.hi) {
    const [from, to] = [x(e.from), a.behind === "marked" ? x(e.from) + 1.5 : Math.max(x(e.from) + 2, x(e.to + 1))];
    room = Math.min(room, from);
    g.fillStyle = C["ink-3"];
    g.globalAlpha = 0.35;
    g.fillRect(from, box.top, to - from, box.height);
    g.globalAlpha = 1;
    // The words stand where the readings before the alarm leave room: at the top before a rise, and at the foot before a fall.
    if (event) beside(g, s, e.says, [from, to], x(a.raised + 0.5), a.change > 0 ? box.top + 14 : box.top + box.height - 16);
  }
  if (range) {
    const says = "Usual range";
    g.font = `13px ${FONT}`;
    const words = Math.max(s.x0, Math.min(left + 5, room - g.measureText(says).width - 6));
    // They stand over the range, or under it where they would reach the climb that raised the alarm.
    const under = words < left && a.change > 0 && low + 22 < box.top + box.height;
    note(g, says, words, under ? low + 17 : high - 7, "left", "ink-3");
  }
  g.strokeStyle = C.ink;
  g.lineWidth = 2.25;
  g.lineJoin = "round";
  g.beginPath();
  let before = -1e9;
  for (const { day, level } of levels(field, w, a.check)) {
    if (day < s.lo || day > s.hi) continue;
    const [px, py] = [atDay(s, day + 0.5), Y(level)];
    // The line breaks where the well didn't flow for some days.
    if (day - before > 4) g.moveTo(px, py);
    else g.lineTo(px, py);
    before = day;
  }
  g.stroke();
}

/** The same on a chart that stands alone, where the alarm's day needs a line and a date of its own. */
export function drawAlone(g: CanvasRenderingContext2D, field: Field, w: Watched, a: Alarm, s: Scale, drawn: Drawn, box: { top: number; height: number }): void {
  const x = Math.round(atDay(s, a.raised + 0.5));
  g.fillStyle = C["ink-2"];
  g.fillRect(x, box.top, 1, box.height);
  drawAlarm(g, field, w, a, s, drawn, box, { range: true });
  note(g, "Alarm, " + formatDate(w.start, a.raised, { year: undefined }), x + 9, a.change > 0 ? box.top + 14 : box.top + box.height - 16, "left", "ink");
}

/** The circles of the alarms that were raised on a reading, each at the level that raised it. */
export function drawRings(g: CanvasRenderingContext2D, w: Watched, channel: string, s: Scale, { Y }: Drawn, open: Alarm | null): void {
  for (const a of w.alarms) if (FOLLOWS[a.check] === channel && a.raised >= s.lo && a.raised <= s.hi) ring(g, atDay(s, a.raised + 0.5), Y(a.level), a.behind, a === open ? 5.5 : 4.5);
}

// ---------- the open alarm ----------
/** What each reading in a table of medians is called, its unit where it needs one, and what it means. */
export const ROWS: Record<string, { name: string; unit?: string; says: string }> = {
  index: { name: "Productivity", says: "The daily flow for each bar of driving pressure. It goes up when a well gives more from the same pressure, or the same from less. Opening the choke hardly changes it." },
  liquid_rate: { name: "Daily flow", unit: "Sm³", says: "The oil and water that the well gives in a day." },
  drawdown: {
    name: "Driving pressure",
    unit: "bar",
    says: "How far the pressure in the reservoir is above the pressure at the bottom of the well. The reservoir's is the highest reading of the past year with the well closed, so it can be out of date.",
  },
  choke: { name: "Choke opening", unit: "%", says: WHAT.choke },
  dp_tubing: { name: "Tubing pressure drop", unit: "bar", says: WHAT.dp_tubing },
  oil: { name: "Oil", unit: "Sm³", says: "The oil that the well gives in a day." },
  water_cut: { name: "Water cut", unit: "%", says: WHAT.water_cut },
  whp: { name: "Wellhead pressure", unit: "bar", says: WHAT.whp },
};

/** One side of a change: its first and last day, and on how many days between them the well flowed all day. */
export interface Side {
  from: number;
  to: number;
  flowing: number;
}

/** Medians before and after a change, one row for each reading. The days that they come from open on the two headings. */
export function beforeAfter(w: Well, sides: Side[], rows: { channel: string; values: (number | null | undefined)[] }[]): HTMLElement {
  const heads = sides.map(({ from, to, flowing }, i) =>
    el("th", null, term(["Before", "After"][i], () => means(span(w, from, to), `Each value is the median, or middle value, of ${flowing} days. Only days on which the well flowed all day count.`))),
  );
  const table = el("table", "beside", el("tr", null, el("th"), ...heads));
  for (const { channel, values } of rows) {
    const { name, unit, says } = ROWS[channel];
    // A small number needs its decimals to show how far it moved.
    const least = Math.min(...values.map((v) => v ?? Infinity));
    const decimals = channel !== "index" || least >= 100 ? 0 : least >= 10 ? 1 : 2;
    const row = el("tr", channel === "index" ? "me" : null, el("th", null, term(name, () => means(name, unit === "Sm³" ? says + " " + SM3 : says)), unit && el("small", null, unit)));
    row.append(...values.map((v) => el("td", null, v == null ? "No value" : formatNumber(v, decimals))));
    table.append(row);
  }
  return table;
}

/** The medians on the two sides of a sudden change, where it was largest. */
const comparison = (w: Well, a: Alarm): HTMLElement =>
  beforeAfter(
    w,
    a.measured.map(([from, to], i) => ({ from, to, flowing: i ? SPAN.sudden : SPAN_BEFORE })),
    ["index", "liquid_rate", "drawdown", "choke"].map((channel) => ({ channel, values: [a.before[channel], a.after[channel]] })),
  );

/** What the marks on an alarm's chart mean, in the order of the key over it. */
export const TERMS: Record<Check, { mark: string; name: string; says: string }[]> = {
  sudden: [
    { mark: "daily", name: "Each day", says: "The value of a single day." },
    { mark: "median", name: `Median of ${SPAN.sudden} days`, says: `The median, or middle value, of the last ${SPAN.sudden} days of flow. The alarm was raised when it left the usual range.` },
    {
      mark: "range",
      name: "Usual range",
      says: `The middle value of the ${SPAN_BEFORE} days of flow before, with twice the well's usual change above and below it. Nine in ten of its changes in the past year were smaller than the usual change.`,
    },
  ],
  water: [
    { mark: "daily", name: "Each day", says: "The value of a single day." },
    { mark: "median", name: `Median of ${SPAN.water} days`, says: `The median, or middle value, of the last ${SPAN.water} days of flow. The alarm was raised when it rose above the usual range.` },
    {
      mark: "range",
      name: "Usual range",
      says: "Up to the highest level of two to six months earlier, with twice the well's usual rise on top. Nine in ten of its rises in the past year were smaller than the usual rise.",
    },
  ],
};

/** The crew's words for a job: the first and the last entry for each kind of work. */
export function quotesOf({ work }: Job): JobWork[] {
  const ends = work.map((x) => work.filter((o) => o.work === x.work)).flatMap((same) => [same[0], same[same.length - 1]]);
  return work.filter((x) => ends.includes(x));
}

/** When an alarm was raised, and how large the change was. A sudden one can go on growing after its alarm. */
export function raisedOn(w: Well, a: Alarm): string {
  const share = (v: number | null) => formatNumber(v!, 0) + "%";
  const size =
    a.check === "sudden"
      ? `The ${a.change > 0 ? "rise" : "fall"} reached ${Math.abs(a.change)}%.`
      : `Water was ${share(a.after.water_cut)} of the liquid over the last ${SPAN.water} days of flow. Its highest level two to six months before was ${share(a.before.water_cut)}.`;
  return `Alarm on ${formatDate(w.start, a.raised)}. ${size}`;
}

/** What the page says on an open alarm under its name, and the numbers and reports behind it. */
export function alarmBody(field: Field, w: Well, a: Alarm): { says: Node[]; proof: Node[] } {
  const job = jobOf(w, a);
  const words = job && crewsWords(quotesOf(job).map((x) => ({ date: x.date, time: x.time, text: x.excerpt })));
  return {
    says: [
      el("p", "sub", ...lines(raisedOn(w, a))),
      el("p", "verdict", verdictSign(w, a), verdictOf(w, a)),
      ...[...story(w, a), after(field, w, a)].filter(Boolean).map((says) => el("p", "why", says)),
    ],
    proof: [a.check === "sudden" && comparison(w, a), words && el("div", "more-of", fold("What the crew wrote", words, true))].filter((x): x is HTMLElement => !!x),
  };
}

/** What an alarm is, or why a well has none, above the list. */
export function about(field: Field, w: Well): string {
  if (!produces(w)) return `The checks for changes cover the wells that produce oil. ${w.name} only pumped water into the reservoir.`;
  if (!w.alarms.length) return `Neither check for changes could judge this well. One needs a downhole gauge, which ${w.name} never had, and the other needs more days of oil than it produced.`;
  const failed = unjudged(field, w, "sudden");
  return "An alarm doesn't prove that the well changed." + (failed ? ` Sudden changes couldn't be checked after ${month(w, failed.from - 1)}, when the downhole gauge failed.` : "");
}
