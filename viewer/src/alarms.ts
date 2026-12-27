// The alarms for changes in how a well behaves: what each one is and what is known behind it, in plain words, its marks on
// the chart, and the panel that opens on one.
import { el, icon, link } from "./dom";
import { atDay, C, FONT, note, ring, type Drawn, type Scale } from "./draw";
import { did, when, workOf } from "./episodes";
import { formatDate, formatNumber, has, isoOf, trustAt, valueAt } from "./model";
import { button, copyLink, crewQuote, fold, stepButtons } from "./reading";
import type { Alarm, Check, Field, Job, JobWork, Watched, Well } from "./types";
import { inFull } from "./words";

export const CHECKS: Check[] = ["sudden", "water"];
/** The reading that each check follows. */
export const FOLLOWS: Record<Check, string> = { sudden: "index", water: "water_cut" };
export const NAME: Record<Check, string> = { sudden: "Sudden changes", water: "Rises in water" };

/** The two kinds of circle. */
export const KEY = { full: "Backed by other evidence", hollow: "No other evidence" };
/** Whether anything besides the readings points to a change. */
export const backed = (a: Pick<Alarm, "behind">): boolean => a.behind !== "nothing";

export const alarmsOf = (w: Well, check: Check): Alarm[] => w.alarms.filter((a) => a.check === check);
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

/** What is known behind an alarm, to follow its date in the list. */
export function brief(w: Well, a: Alarm): string {
  if (a.behind === "marked") return "also marked by two AI agents";
  const job = jobOf(w, a);
  if (!job) return "no other evidence";
  if (did(job, "straddle set")) return "after the crew opened new holes and sealed them off again";
  return did(job, "plug set") ? "after the crew sealed off part of the well" : "after the crew opened new holes";
}

/** What stands behind an alarm, beside its circle in the panel. */
export const VERDICT: Record<Alarm["behind"], string> = {
  job: "Backed by the crew's reports",
  marked: "Also marked by two AI agents",
  nothing: KEY.hollow,
};

const FALSE = "This is probably a false alarm";
const OPEN = "This can't be settled from the readings.";
const EARLY =
  FALSE +
  ". Productivity is worked out from the pressure in the reservoir, which can be measured only while the well is closed. That pressure had probably risen since it was last measured, so the values of early 2009 are unreliable.";
const both = (other: string) =>
  `${OPEN} Productivity fell on ${other} in the same week, after both wells had stopped for some hours on 8 and 9 May 2014, so the two alarms may share one cause.`;

/** What there is to say about single alarms, by well and day: whether the change is probably real, and why. */
export const NOTES: Record<string, string> = {
  "F-12 2015-07-20":
    "The water is probably real, and the alarm came late. In November 2014 the crew sealed off the part of the well that gave water and opened a new part, and water then reached that part as well.",
  "F-12 2016-03-04": OPEN,
  "F-14 2009-01-25": EARLY,
  "F-14 2009-04-02": EARLY,
  "F-14 2010-06-22": "The water is probably real. It had come in during 2009, and was rising again after some months at about half of the liquid.",
  "F-14 2012-10-25":
    "The well probably did change, and the cause is unknown. The choke, the valve that controls the flow, was closed to about half. That normally cuts the flow, but the well gave as much as before, from less driving pressure.",
  "F-14 2014-05-15": both("F-11"),
  "F-11 2014-05-14": both("F-14"),
  "F-11 2015-03-18":
    "The well probably did change, and the cause is unknown. Productivity rose from 19 to 33 in two days, while the choke, the valve that controls the flow, stayed about 22% open.",
  "F-11 2015-09-01":
    "The water is probably real and was recorded late. The fluid in the well had been getting heavier for months, which is what water does. The recorded share of water then jumped in a single day in July, while the pressures hardly moved.",
  "F-11 2016-04-26": "The new holes had probably given too much water. The alarm probably came from the well settling after the work.",
  "F-15 D 2014-11-21":
    OPEN + " Oil and water aren't measured well by well. The field's total is shared out between the wells by calculation, and a change in the shares can look like water arriving.",
  "F-15 D 2015-08-22": "Water probably came in through the new holes.",
};
export const noteOf = (w: Well, a: Alarm): string | undefined => NOTES[w.name + " " + isoOf(w.start, a.raised)];

/** What to make of a sudden change that nothing else points to. */
function doubt(a: Alarm): string {
  if (a.beside === "choke_move") return FALSE + ". The choke, the valve that controls the flow, was moved at about the same time.";
  if (a.beside !== "restart") return FALSE + ", as most sudden alarms with no other evidence are.";
  return FALSE + ". The well had just been opened again, and " + (a.change > 0 ? "productivity is higher for a few days after a well has been closed." : "its flow takes some days to settle.");
}

/** The months in which both agents knew of a change before they read the record. */
export const SEEN = new Set(["F-11 March 2015"]);

/** What stands behind an alarm that no work of the crew explains, or what was looked at where nothing does. */
function evidence(w: Well, a: Alarm): string {
  if (a.behind === "nothing") {
    // Running instruments through a well leaves it as it was.
    const ran = w.jobs.find((j) => !j.opened && j.last >= a.compared[0][0] && j.last <= a.raised);
    return ran
      ? `The crew had run instruments through the well ${when(w, ran, "logged", false)}, which doesn't change it. Neither of the two AI agents who went through the same readings marked a change.`
      : "The crew wrote no report at the time, and neither of the two AI agents who went through the same readings marked a change.";
  }
  const agents = "Two AI agents went through the same readings without seeing the alarms, and both marked ";
  if (a.check === "water") return `The water is probably real. ${agents}the water as rising from ${month(w, a.begins)}.`;
  return agents + "a change here. " + (SEEN.has(w.name + " " + month(w, a.raised)) ? "They had seen this change mentioned before they began, so their marks count for less. " : "") + "The crew wrote no report at the time.";
}

/** What is known behind an alarm, in full. The crew's work comes first where there is any, and otherwise whether the change is probably real. */
export function story(w: Well, a: Alarm): string[] {
  const job = jobOf(w, a);
  const own = noteOf(w, a) ?? (a.behind === "nothing" ? doubt(a) : "");
  const alone = a.check === "water" && !a.gauge ? " The well has no working downhole gauge, so the alarm rests on the recorded volumes alone." : "";
  return (job ? [workOf(w, job), own + alone] : [own + alone, evidence(w, a)]).filter(Boolean);
}

/** How it went on where the crew's work changed a well for longer than the check looks ahead. */
export const LATER: Record<string, string> = {
  "F-15 D 2015-08-19": "Productivity then came down as the well settled, and in October it was still almost three times as high as before the work.",
  "F-1 C 2015-01-05": "Productivity then came down as the well settled, and in the spring it was still more than twice as high as before the work.",
};

/** What the days that followed showed. */
export function after(w: Well, a: Alarm): string {
  const soon =
    a.check === "water"
      ? "After two more weeks of flow, the " + (a.confirmed ? "water was still as high." : "rise no longer stood out.")
      : "After another week of flow, the change " + (a.confirmed ? "was still there." : "no longer stood out.");
  const later = LATER[w.name + " " + isoOf(w.start, a.raised)];
  return later ? soon + " " + later : soon;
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
    if (v == null || field.contexts[w.context[day]] !== "flowing" || trustAt(field, w, channel, day, false) !== "valid") continue;
    if (last.push(v) > SPAN[check]) last.shift();
    if (last.length === SPAN[check]) out.push({ day, level: median(last) });
  }
  return out;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

/** Words beside the mark of what came before an alarm: on its left, or between it and the alarm's own line. The longest that fit are used. */
function beside(g: CanvasRenderingContext2D, s: Scale, says: string[], [from, to]: [number, number], alarm: number, y: number): void {
  g.font = `13px ${FONT}`;
  for (const text of says) {
    const wide = g.measureText(text).width + 8;
    if (from - wide >= s.x0) return note(g, text, from - 8, y, "right");
    if (to + wide <= alarm - 6) return note(g, text, to + 8, y, "left");
  }
}

/** Room above the readings of an open alarm, for the words on its chart. */
export const headOf = (a: Alarm | null): number => (a ? 20 : 0);

/** What an open alarm was raised on: the range that is usual for the well, the line that left it, and what happened before. */
export function drawAlarm(g: CanvasRenderingContext2D, field: Field, w: Watched, a: Alarm, s: Scale, { Y }: Drawn, box: { top: number; height: number }): void {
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
    beside(g, s, e.says, [from, to], x(a.raised + 0.5), a.change > 0 ? box.top + 14 : box.top + box.height - 16);
  }
  const says = "Usual range";
  g.font = `13px ${FONT}`;
  const words = Math.max(s.x0, Math.min(left + 5, room - g.measureText(says).width - 6));
  // They stand over the range, or under it where they would reach the climb that raised the alarm.
  const under = words < left && a.change > 0 && low + 22 < box.top + box.height;
  note(g, says, words, under ? low + 17 : high - 7, "left", "ink-3");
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
  drawAlarm(g, field, w, a, s, drawn, box);
  note(g, "Alarm, " + formatDate(w.start, a.raised, { year: undefined }), x + 9, a.change > 0 ? box.top + 14 : box.top + box.height - 16, "left", "ink");
}

/** The circles of the alarms that were raised on a reading, each at the level that raised it. */
export function drawRings(g: CanvasRenderingContext2D, w: Watched, channel: string, s: Scale, { Y }: Drawn, open: Alarm | null): void {
  for (const a of w.alarms) if (FOLLOWS[a.check] === channel && a.raised >= s.lo && a.raised <= s.hi) ring(g, atDay(s, a.raised + 0.5), Y(a.level), backed(a), a === open ? 5.5 : 4.5);
}

// ---------- the open alarm ----------
/** What the alarm's buttons do. */
export interface AlarmActions {
  close: () => void;
  /** The way to the alarm before or after this one, if there is one. */
  step: (by: 1 | -1) => (() => void) | undefined;
  save: () => void;
}

/** What each reading in an alarm's table is called, and its unit. */
const ROWS: Record<string, [name: string, unit: string]> = {
  index: ["Productivity", ""],
  liquid_rate: ["Daily flow", " Sm³"],
  drawdown: ["Driving pressure", " bar"],
  choke: ["Choke valve", "% open"],
};

export const mark = (a: Pick<Alarm, "behind">): HTMLElement => el("span", "ring" + (backed(a) ? " full" : ""));

/** A stretch of days for a narrow column: "1 to 14 Jul", or "15 Jul to 19 Aug". */
export function stretch(w: Watched, [from, to]: [number, number]): string {
  const [a, b] = [from, to].map((day) => formatDate(w.start, day, { month: "short", year: undefined }));
  const [day, name] = a.split(" ");
  return (b.endsWith(" " + name) ? day : a) + " to " + b;
}

/** The medians on the two sides of a sudden change, with the days that they come from. */
function comparison(w: Well, a: Alarm): HTMLElement {
  const heads = [SPAN_BEFORE, SPAN.sudden].map((days, side) => el("th", null, days + " days of flow", el("br"), stretch(w, a.measured[side])));
  const table = el("table", "beside", el("tr", null, el("td"), ...heads));
  for (const [c, [name, unit]] of Object.entries(ROWS)) {
    const sides = [a.before[c], a.after[c]];
    // A small number needs its decimals to show how far it moved.
    const least = Math.min(...sides.map((v) => v ?? Infinity));
    const decimals = c !== "index" || least >= 100 ? 0 : least >= 10 ? 1 : 2;
    table.append(el("tr", c === "index" ? "me" : null, el("th", null, name), ...sides.map((v) => el("td", null, v == null ? "No value" : formatNumber(v, decimals) + unit))));
  }
  return table;
}

/** What the words on an alarm's chart and in its table mean. */
export const TERMS: Record<Check, [term: string, means: string][]> = {
  sudden: [
    ["Bold line", `The median of the last ${SPAN.sudden} days of flow. The alarm was raised when it left the usual range.`],
    ["Usual range", `Where the well was in the ${SPAN_BEFORE} days of flow before, give or take twice the change that is normal for it.`],
    ["Productivity", "The daily flow for each bar of driving pressure. It goes up when a well gives more, and also when it gives the same from less pressure."],
    ["Daily flow", "The oil and water that the well gives in a day."],
    ["Driving pressure", "How far the pressure in the reservoir is above the pressure at the bottom of the well."],
    ["Choke valve", "The valve that controls the flow."],
    ["Days in the table", "The ones between which the change was largest. Each value is the median of its days."],
  ],
  water: [
    ["Bold line", `The median of the last ${SPAN.water} days of flow. The alarm was raised when it rose above the usual range.`],
    ["Usual range", "Up to the highest level of two to six months earlier, plus twice the rise that is normal for this well."],
  ],
};

/** The crew's words for a job: the first and the last entry for each kind of work. */
export function quotesOf({ work }: Job): JobWork[] {
  const ends = work.map((x) => work.filter((o) => o.work === x.work)).flatMap((same) => [same[0], same[same.length - 1]]);
  return work.filter((x) => ends.includes(x));
}

/** How large the change is, in the size of a reading's value. */
function size(a: Alarm): HTMLElement {
  if (a.check === "sudden") return el("div", "val", (a.change > 0 ? "+" : "−") + Math.abs(a.change) + "%");
  const [from, to] = [a.before.water_cut!, a.after.water_cut!].map((v) => formatNumber(v, 0) + "%");
  return el("div", "val", to, el("small", null, "up from " + from));
}

export function alarmPanel(w: Well, a: Alarm, can: AlarmActions, inSheet: boolean): Node[] {
  const job = jobOf(w, a);
  const body = el(
    "div",
    "reading",
    !inSheet && el("h2", null, titleOf(a)),
    el("p", "raised", "Alarm on " + formatDate(w.start, a.raised)),
    el("div", "now tall", size(a), el("div", "verdict", mark(a), VERDICT[a.behind])),
    ...story(w, a).map((says) => el("p", "why", says)),
    el("p", "why", after(w, a)),
    a.check === "sudden" && comparison(w, a),
  );
  const words = job ? quotesOf(job).map((x) => ({ date: x.date, time: x.time, text: x.excerpt })) : [];
  const short = inFull(words.map((x) => x.text).join(" "));
  const terms = el("dl", "terms", ...TERMS[a.check].flatMap(([term, means]) => [el("dt", null, term), el("dd", null, means)]));
  body.append(
    el(
      "div",
      "more-of",
      job && fold("What the crew wrote", el("div", null, ...words.map(crewQuote), short && el("p", "in-full", short)), true),
      fold("What the terms mean", terms, false),
    ),
    el("p", "acts", link("#rules/" + a.check, "About this check"), copyLink(), button("under", can.save, "Save the chart")),
  );
  const steps = stepButtons("alarm", can.step, inSheet);
  if (!inSheet) return [el("div", "side-h", button("back", can.close, icon("back"), "Back to the list"), steps), body];
  const shut = button("tool", can.close, icon("close"));
  shut.setAttribute("aria-label", "Close the alarm");
  return [el("div", "side-h", el("h2", null, titleOf(a), el("small", null, w.name)), shut), body, steps];
}

/** An alarm in the list, with its circle, its day and what is known behind it. */
export function alarmEntry(w: Well, a: Alarm, open: () => void): HTMLButtonElement {
  return button(null, open, mark(a), el("b", null, titleOf(a)), el("small", null, formatDate(w.start, a.raised) + ", " + brief(w, a)));
}

/** What an alarm is, or why a well has none, above the list. */
export function about(field: Field, w: Well): string {
  if (!produces(w)) return `The checks for changes cover the wells that produce oil. ${w.name} only pumped water into the reservoir.`;
  if (!w.alarms.length) return `Neither check for changes could judge this well. One needs a downhole gauge, which ${w.name} never had, and the other needs more days of oil than it produced.`;
  const failed = unjudged(field, w, "sudden");
  return (
    "An alarm is a prompt to look at the well. It doesn't prove that the well changed." +
    (failed ? ` Sudden changes couldn't be checked after ${month(w, failed.from - 1)}, when the downhole gauge failed.` : "")
  );
}
