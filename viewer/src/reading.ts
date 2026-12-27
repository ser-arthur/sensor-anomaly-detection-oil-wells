// The picked reading: its value and its label, why it has that label, the readings that move with it, and what the crew
// wrote at the time.
import { loadAllWells } from "./data";
import { el, icon, lines, link, square } from "./dom";
import { workOf } from "./episodes";
import { changed, dayOf, FLAGGED, flooded, formatDate, formatNumber, has, isoOf, LABEL, MEANS, pumped, reasonsAt, stopped, trustAt, valueAt } from "./model";
import type { Field, Well } from "./types";
import { BESIDE, DOING, inFull, PROOF, WHAT, WHY } from "./words";

/** The reading that is open. */
export interface Picked {
  field: Field;
  well: Well;
  channel: string;
  day: number;
  events: boolean;
  /** Whether the well had closed for good by that day. */
  over: boolean;
}

/** What the reading's buttons do. */
export interface Actions {
  close: () => void;
  pick: (channel: string, day: number) => void;
  /** The way to the fault before or after this day, if there is one. */
  step: (by: 1 | -1) => (() => void) | undefined;
  save: () => void;
}

const numeral = (field: Field, channel: string, v: number) => (v === 0 ? "0" : formatNumber(v, field.channels[channel].decimals).replace("-", "−"));
export const valueText = (field: Field, channel: string, v: number | null) => (v == null ? "No value" : numeral(field, channel, v) + " " + field.channels[channel].unit);

export function button(className: string | null, press: (b: HTMLButtonElement) => void, ...inside: Parameters<typeof el>[2][]): HTMLButtonElement {
  const b = el("button", className, ...inside);
  b.type = "button";
  b.onclick = () => press(b);
  return b;
}

/** The button that copies the address of what is open. */
export const copyLink = (): HTMLButtonElement =>
  button(
    "under",
    (b) =>
      navigator.clipboard?.writeText(location.href).then(() => {
        b.textContent = "Link copied";
        setTimeout(() => (b.textContent = "Copy a link"), 1600);
      }),
    "Copy a link",
  );

/** The buttons to the fault or alarm before and after the open one. On a phone they stand at the foot of the sheet, under the
 *  thumb. Beside the chart they stand at the top, where they stay put. */
export function stepButtons(what: "fault" | "alarm", step: (by: 1 | -1) => (() => void) | undefined, inSheet: boolean): HTMLElement {
  const steps = el("div", inSheet ? "steps" : "turn");
  for (const [by, says, key] of [[-1, "Previous", "K"], [1, "Next", "J"]] as const) {
    const go = step(by);
    const b = button(null, () => go?.(), by < 0 && icon("back"), says + (inSheet ? " " + what : ""), by > 0 && icon("chev"));
    b.disabled = !go;
    b.setAttribute("aria-label", says + " " + what);
    b.title = says + " " + what + ", key " + key;
    steps.append(b);
  }
  return steps;
}

/** The date of the reading, which opens the browser's own calendar. */
function dateBox({ well, channel, day }: Picked, pick: Actions["pick"]): HTMLElement {
  const input = el("input");
  input.type = "date";
  input.min = well.start;
  input.max = isoOf(well.start, well.days - 1);
  input.value = isoOf(well.start, day);
  input.setAttribute("aria-label", "Go to a date");
  input.onclick = () => {
    try {
      input.showPicker();
    } catch {
      // Some browsers open their calendar only from their own button.
    }
  };
  input.onchange = () => {
    if (input.value && input.validity.valid) pick(channel, dayOf(well.start, input.value));
  };
  return el("label", "when", el("span", null, formatDate(well.start, day, { weekday: "long" }).replace(",", "")), input);
}

/** Why a reading that passed on a day the well was closed is right. */
function realWhy({ field, well, channel, day, events }: Omit<Picked, "over">): string {
  if (pumped(field, well, channel, day, events)) return WHY.pumped_in;
  const all = stopped(field, well, day) === "all";
  const flows = ["volume", "time"].includes(field.channels[channel].kind);
  if (flows) return all ? "The well was closed that day, so nothing flowed and the reading is right." : "The well was closed for part of the day, so less flowed than usual.";
  return (all ? "The well was closed that day." : "The well was closed for part of the day.") + " Pressures and temperatures move when the flow stops, so the reading is right.";
}

/** The findings to read on a reading, the crew's account first: the ones that set its label, or all of them where none did. */
function findings({ field, well, channel, day, events }: Omit<Picked, "over">): { code: string; rule: string; text: string }[] {
  const t = trustAt(field, well, channel, day, events);
  const found = reasonsAt(field, well, channel, day, events)
    .filter((code) => field.reasons[code])
    .map((code) => ({ code, ...field.reasons[code] }));
  const set = found.filter((r) => r.trust === t);
  return (set.length ? set : found).sort((a, b) => a.rule[0].localeCompare(b.rule[0]));
}

/** Why a reading has its label, with what the crew was doing in the well that day. Their work comes first where it explains the reading. */
export function sayings(picked: Omit<Picked, "over">): string[] {
  const { field, well, channel, day, events } = picked;
  const real = changed(field, well, channel, day, events);
  const why = findings(picked).map((r) => WHY[r.code] ?? r.text);
  const says = why.length ? why : [real ? realWhy(picked) : MEANS[trustAt(field, well, channel, day, events)]];
  const job = well.jobs.find((j) => j.opened && day >= j.first && day <= j.last);
  if (!job) return says;
  return real ? [workOf(well, job), ...says] : [...says, workOf(well, job)];
}

/** The two readings to set beside this one: those that a finding on it rests on, then those that move with it when the well changes. */
export function companions({ field, well, channel, day, events }: Omit<Picked, "over">): string[] {
  const proof = reasonsAt(field, well, channel, day, events).flatMap((code) => PROOF[code] ?? []);
  const all = new Set([...proof, ...BESIDE[channel]]);
  return [...all].filter((c) => c !== channel && has(field, well, c) && valueAt(well, c, day) != null).slice(0, 2);
}

/** The reading and its companions, that day and the day before: what tells a fault from a real change. */
function beside(picked: Picked): HTMLElement | null {
  const { field, well, channel, day, events } = picked;
  const rest = companions(picked);
  if (!rest.length || valueAt(well, channel, day) == null) return null;
  const days = [day - 1, day].filter((d) => d >= 0);
  const table = el("table", "beside", el("tr", null, el("td"), ...days.map((d) => el("th", null, formatDate(well.start, d, { month: "short", year: undefined })))));
  for (const c of [channel, ...rest]) {
    const row = el("tr", c === channel ? "me" : null, el("th", null, field.channels[c].label));
    for (const d of days) {
      const v = valueAt(well, c, d);
      const t = trustAt(field, well, c, d, events);
      row.append(el("td", null, v != null && FLAGGED.has(t) && square(t), valueText(field, c, v)));
    }
    table.append(row);
  }
  return table;
}

/** A word on the day before, which the table shows, where it is flagged for a reason of its own. */
function dayBefore({ field, well, channel, day, events }: Picked, codes: string[]): HTMLElement | null {
  const t = trustAt(field, well, channel, day - 1, events);
  if (!FLAGGED.has(t) || valueAt(well, channel, day - 1) == null) return null;
  const before = reasonsAt(field, well, channel, day - 1, events).filter((c) => field.reasons[c]?.trust === t);
  if (!before.length || before.some((c) => codes.includes(c))) return null;
  const { rule } = field.reasons[before[0]];
  return el("p", "aside", formatDate(well.start, day - 1, { year: undefined }) + " is " + LABEL[t].toLowerCase() + " under another rule, ", link("#rules/" + rule, field.rules[rule]), ".");
}

/** What the well was doing, and which rules set the label. */
function facts({ field, well, channel, day, events, over }: Picked, rules: string[]): HTMLElement {
  const list = el("dl", "facts");
  const fact = (key: string, ...value: (Node | string)[]) => list.append(el("dt", null, key), el("dd", null, ...value));
  const sea = pumped(field, well, channel, day, events);
  const hours = valueAt(well, "hours", day);
  const ran = hours && hours < 23.5 ? ", " + formatNumber(hours, 1) + " hours" : "";
  const doing = DOING[field.contexts[well.context[day]] ?? "no_row"] + ran;
  fact("The well", over ? "Closed for good" : sea ? "Closed" : flooded(field, well, day, events) ? "Closed, with seawater pumped in" : doing);
  if (sea) fact("The change", link("#rules/seawater", "Seawater pumped in"));
  else if (rules.length) fact(rules.length > 1 ? "The rules" : "The rule", ...rules.flatMap((r, i) => [i > 0 && ", ", link("#rules/" + r, field.rules[r])]).filter((x) => x !== false));
  return list;
}

/** The day a drilling report covers. Its file is named after the morning that followed. */
const covers = (report: string) => isoOf(report.match(/(\d{4}_\d\d_\d\d)\.xml$/)![1].replaceAll("_", "-"), -1);

/** A piece of a drilling report, with the day and the time it was written for. */
export const crewQuote = ({ date, time, text }: { date: string; time: string; text: string }): HTMLElement =>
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

function crewsWords(picked: Picked): HTMLElement | null {
  const said = crewEntries(picked);
  if (!said.length) return null;
  const short = inFull(said.map((e) => e.text).join(" "));
  return el("div", null, ...said.map(crewQuote), short && el("p", "in-full", short));
}

/** A value for a list, with the square of its label where it is flagged. */
function valueCells(field: Field, well: Well, channel: string, day: number, events: boolean): Node[] {
  const v = valueAt(well, channel, day);
  const t = trustAt(field, well, channel, day, events);
  return [el("span", null, valueText(field, channel, v)), v != null && FLAGGED.has(t) ? square(t) : el("span")];
}

/** Every reading on the well that day, each of which can be opened. */
function sameDay({ field, well, channel, day, events }: Picked, pick: Actions["pick"]): HTMLElement {
  const row = (c: string) => button(c === channel ? "me" : null, () => pick(c, day), el("span", null, field.channels[c].label), ...valueCells(field, well, c, day, events));
  return el("div", "same", ...well.order.filter((c) => has(field, well, c)).map(row));
}

/** The same reading on the other wells that day. */
async function otherWells(box: HTMLElement, { field, well, channel, day, events }: Picked): Promise<void> {
  const all = await loadAllWells(field.wells.map((w) => w.name));
  if (!box.isConnected) return;
  const iso = isoOf(well.start, day);
  const rows = all
    .filter((w) => w.name !== well.name)
    .map((w) => {
      const d = dayOf(w.start, iso);
      const none = valueAt(w, channel, d) == null;
      return el("div", none ? "none" : null, el("span", null, w.name), ...(d < 0 ? [el("span", null, "Not started"), el("span")] : valueCells(field, w, channel, d, events)));
    });
  box.replaceChildren(...rows);
}

export function fold(name: string, inside: HTMLElement, open: boolean): HTMLDetailsElement {
  const d = el("details", null, el("summary", null, name, icon("chev")), inside);
  d.open = open;
  return d;
}

/** Whether the other wells are open. They stay open from one reading to the next. */
let othersOpen = false;

/** The reading as a panel beside the chart, or in the sheet over the foot of a small screen. */
export function readingOf(picked: Picked, can: Actions, inSheet: boolean): Node[] {
  const { field, well, channel, day, events } = picked;
  const meta = field.channels[channel];
  const v = valueAt(well, channel, day);
  const t = trustAt(field, well, channel, day, events);
  const real = changed(field, well, channel, day, events);
  const codes = reasonsAt(field, well, channel, day, events);

  const value = el("div", "val", v == null ? "No value" : numeral(field, channel, v), v != null && el("small", null, meta.unit));
  const verdict = el("div", "verdict", v != null && square(real ? "change" : t), real ? "Valid, a real change" : LABEL[t]);
  const table = beside(picked);
  const body = el(
    "div",
    "reading",
    // In the sheet the chart above already says what the reading is.
    !inSheet && el("h2", null, meta.label),
    !inSheet && el("p", "what", WHAT[channel]),
    dateBox(picked, can.pick),
    el("div", "now", value, verdict),
    ...sayings(picked).map((text) => el("p", "why", ...lines(text))),
    table,
    table && dayBefore(picked, codes),
    facts(picked, [...new Set(findings(picked).map((r) => r.rule))]),
  );

  const words = crewsWords(picked);
  const others = el("div", "same");
  const outside = fold("The other wells that day", others, othersOpen);
  outside.addEventListener("toggle", () => {
    othersOpen = outside.open;
    if (outside.open) otherWells(others, picked);
  });
  body.append(el("div", "more-of", words && fold("What the crew wrote", words, true), fold("Every reading on " + well.name + " that day", sameDay(picked, can.pick), false), outside));

  body.append(el("p", "acts", copyLink(), button("under", can.save, "Save the chart")));

  const steps = stepButtons("fault", can.step, inSheet);
  if (!inSheet) return [el("div", "side-h", button("back", can.close, icon("back"), "Back to the list"), steps), body];
  const shut = button("tool", can.close, icon("close"));
  shut.setAttribute("aria-label", "Close the reading");
  return [el("div", "side-h", el("h2", null, meta.label, el("small", null, well.name)), shut), body, steps];
}

