// What was found on a well: the list of findings, one finding in full, an alarm, or one day of a reading that nothing was found
// on. On a wide screen each of them fills the panel beside the charts. On a narrow one the list has a graph in each of its
// entries, and what an entry says stands over and under its charts.
import { about, alarmBody, beforeAfter, BEHIND, brief, FOLLOWS, KEY, mark, marksOf, quotesOf, showsOf, titleOf } from "./alarms";
import { $, el, icon, lines, narrow, square, still } from "./dom";
import { CALCULATED, checked, effectOf, ends, episodes, jobsOf, OUTSIDE, passedAt, shutIns, span, tell, workOf, type Cause, type Episode } from "./episodes";
import { changed, dayOf, FLAGGED, formatDate, LABEL, median, trustAt } from "./model";
import { button, companions, crewEntries, crewsWords, dayTable, doubts, facts, fold, sayings, witnessed, type Picked } from "./reading";
import { groupsOf } from "./readings";
import { explain, info, means } from "./tooltip";
import { alarmGraph, findingGraph, traceKey } from "./traces";
import type { Alarm, Field, Job, Well } from "./types";
import { SAID, STILL } from "./words";

/** The parts of the list: what is wrong with the readings, what the checks for changes raised, and what is known to have happened to the well. */
export type Part = "faults" | "alarms" | "changes";

/** What was found on a well, in the order that the panel lists it. */
export interface Found {
  /** The faults, with the most readings first and the least certain kind after the rest. Last comes what the record holds from before the well started or after it closed for good. */
  faults: Episode[];
  /** What is known to have happened to the well. */
  changes: Episode[];
}

/** A finding that is open, and which of its times. */
export interface Open {
  e: Episode;
  time: number;
}

const outside = (e: Episode) => OUTSIDE.includes(e.cause);
/** Whether a fault is of the least certain kind: many of the flags on the temperature at the bottom alone weren't confirmed when they were reviewed. */
const unsure = (e: Episode) => e.cause === "stuck" && e.channels.join() === "dht";

export function findAll(field: Field, well: Well, events: boolean): Found {
  const all = episodes(field, well, events);
  const flagged = all.filter((e) => e.trust !== "valid");
  const shut = shutIns(field, well);
  return {
    faults: [...flagged.filter((e) => !outside(e)).sort((a, b) => +unsure(a) - +unsure(b)), ...flagged.filter(outside).sort((a, b) => a.from - b.from)],
    changes: [...jobsOf(field, well), ...all.filter((e) => e.trust === "valid"), ...(shut ? [shut] : [])],
  };
}

/** The finding that a reading on some day is part of: a fault where it is flagged, and a change in the well where it isn't. A reading that no rule flagged and that is in doubt all the same shows nothing sure about the well, so it is part of none. */
export function findingOf({ faults, changes }: Found, picked: Picked): Open | null {
  const { field, well, channel, day, events } = picked;
  const t = trustAt(field, well, channel, day, events);
  const e = (FLAGGED.has(t) ? faults : t === "valid" && !doubts(picked).length ? changes : []).find((x) => x.holds(channel, day));
  return e ? { e, time: e.spells.findIndex(([a, b]) => day >= a && day <= b) } : null;
}

/** What is known about one time of a finding on which working gauges stood still. */
function stood(well: Well, { e, time }: Open): (typeof STILL)[number] | undefined {
  const [from, to] = e.spells[time];
  return e.cause === "stuck" ? STILL.find((x) => x.wells.includes(well.name) && from >= dayOf(well.start, x.from) && to <= dayOf(well.start, x.to)) : undefined;
}

/** What a finding comes down to at one of its times: a sensor, the recording system, or the well itself. */
export function verdict(well: Well, open: Open): string {
  const { e } = open;
  switch (e.cause) {
    case "job":
      return "Work done on the well";
    case "pumped":
    case "shut":
      return "Real change in the well";
    case "hold":
      return "Fault in the recording system";
    case "hours":
    case "negative":
    case "split":
    case "jump":
      return "Probably a recording error";
    case "waiting":
      return "Sensors not in use yet";
    case "closing":
      return "Sensors no longer in use";
  }
  return stood(well, open)?.is ?? (unsure(e) ? "Possibly a faulty sensor" : e.trust === "failed" ? "Faulty sensor" : "Probably a faulty sensor");
}

/** The drawing that stands for each kind of finding. */
export const SIGN: Record<Cause, string> = {
  hold: "hold",
  dead: "dead",
  waiting: "absent",
  out: "out",
  silent: "out",
  stuck: "stuck",
  cold: "cold",
  order: "order",
  hours: "hours",
  negative: "minus",
  split: "minus",
  jump: "jump",
  shift: "shift",
  closing: "absent",
  pumped: "sea",
  shut: "shut",
  job: "job",
};
/** The sign of a finding, in the colour of its label. */
const sign = (e: Episode) => icon(SIGN[e.cause], "sign " + (e.trust === "valid" ? "change" : e.trust));

/** The readings that a list or a panel is about, and whether the crew's reports set their labels too. */
export type Records = Pick<Picked, "field" | "well" | "events">;

/** What the panel holds: the row at its top, which stays in place, what was found, and the numbers and reports that show it. */
export interface Filled {
  head: Node[];
  says: Node[];
  proof: Node[];
}

export interface PanelActions {
  /** Folds the panel away to the side, or brings it back. */
  fold: () => void;
  /** Goes back to the list, or on a narrow screen to what was open before, whose name `before` gives. */
  back: () => void;
  before: () => string;
  /** Goes to one part of the list. */
  part: (part: Part) => void;
  open: (e: Episode, time: number) => void;
  alarm: (a: Alarm) => void;
  /** Picks out the days of a finding on the charts while the pointer is on its entry. */
  point: (e: Episode | null) => void;
  /** Lists all of one part of the findings. */
  more: (part: Part) => void;
  /** Opens the table of days with every well in it. */
  wells: () => void;
}

// ---------- the list ----------
/** How many entries of each part are listed at first. */
export const FIRST = 3;

/** The entries to list, and how many that leaves out. One more than the first few is listed too, since the button that hides it would take as much room. */
export function cut<T>(entries: T[], all: boolean): { shown: T[]; left: number } {
  const shown = all || entries.length <= FIRST + 1 ? entries : entries.slice(0, FIRST);
  return { shown, left: entries.length - shown.length };
}

/** One row of the list: its sign, its name, and when it happened. On a narrow screen, where no charts stand beside the list, it has a graph too. */
const row = (press: () => void, sign: Element, name: string, when: string, graph: () => HTMLElement): HTMLButtonElement =>
  button("entry", press, el("span", "at", sign), el("span", null, name, el("small", null, when)), icon("chev"), narrow() && graph());

const alarmRow = ({ field, well }: Records, a: Alarm, can: PanelActions) =>
  row(
    () => can.alarm(a),
    explain(mark(a), () => [el("p", null, KEY[a.behind])]),
    titleOf(a),
    formatDate(well.start, a.raised, { month: "short" }) + ", " + brief(well, a),
    () => alarmGraph(field, well, a),
  );

function findingRow({ field, well, events }: Records, e: Episode, can: PanelActions): HTMLButtonElement {
  const { title, brief } = tell(field, well, e);
  const b = row(() => can.open(e, e.at.indexOf(e.open)), sign(e), title, brief, () => findingGraph(field, well, e, events));
  b.onpointerenter = (ev) => {
    if (ev.pointerType === "mouse") can.point(e);
  };
  b.onpointerleave = () => can.point(null);
  return b;
}

/** What each part of the list is called, and where its entries come from. */
export const PARTS: Record<Part, { name: string; from: string }> = {
  faults: { name: "Faulty readings", from: "Readings that the study's rules flagged as wrong. Those with one cause are one entry." },
  alarms: {
    name: "Possible changes in the well",
    from: "With the faulty readings set aside, two checks compare the well with its own past. One looks for a sudden change in how easily the well flows, and the other for a slow rise in water, which takes the place of oil. Each raises an alarm when the well leaves its usual range.",
  },
  changes: { name: "Known events on the well", from: "What the crew's reports and the daily record say was done to the well." },
};

/** What a part of the list is, for the box that opens on its heading. The one with the alarms says what their circles mean. */
function explained(part: Part, { alarms }: Well): Node[] {
  const says = means(PARTS[part].name, PARTS[part].from);
  const kinds = BEHIND.filter((behind) => alarms.some((a) => a.behind === behind));
  if (part !== "alarms" || !kinds.length) return says;
  return [...says, el("p", null, "The circle shows what else points to the change:"), el("ul", "kinds", ...kinds.map((behind) => el("li", null, mark({ behind }), KEY[behind])))];
}

/** Everything that was found on a well. `all` holds the parts that are listed in full. */
export function listPanel(on: Records, { faults, changes }: Found, all: Set<Part>, can: PanelActions): HTMLElement[] {
  const { field, well } = on;
  function section<T>(part: Part, entries: T[], one: (entry: T) => HTMLElement, says = ""): HTMLElement | null {
    if (!entries.length && !says) return null;
    const { shown, left } = cut(entries, all.has(part));
    const head = el("h3", null, PARTS[part].name, info("Where this part of the list comes from", () => explained(part, well)));
    // On a narrow screen the graphs of the first part say what their marks mean.
    const key = narrow() && part === "faults" && traceKey();
    const box = el("section", "found", head, says && el("p", null, ...lines(says)), rows(key, ...shown.map(one), left > 0 && button("more under", () => can.more(part), `Show ${left} more`)));
    box.dataset.part = part;
    return box;
  }
  return [
    section("faults", faults, (e) => findingRow(on, e, can)),
    section("alarms", well.alarms, (a) => alarmRow(on, a, can), about(field, well)),
    section("changes", changes, (e) => findingRow(on, e, can)),
  ].filter((x): x is HTMLElement => !!x);
}

const rows = (...entries: (HTMLElement | false)[]): HTMLElement | false => entries.some(Boolean) && el("div", "rows", ...entries);

/** The list as the panel of a wide screen holds it, with what the well did above it. */
export function wellPanel(on: Records, found: Found, all: Set<Part>, can: PanelActions): Filled {
  return {
    head: [el("h2", null, "Well " + on.well.name)],
    // The page's own foot is out of sight on a wide screen, and the licence of the data has to stand somewhere.
    says: [el("p", "said", ...lines(SAID[on.well.name])), ...listPanel(on, found, all, can), el("p", "credit", ...[...$("credit").childNodes].map((node) => node.cloneNode(true)))],
    proof: [],
  };
}

/** What stands in for the panel while it is folded away: a sign for each part of the list, with the number of its entries. */
export function rail(well: Well, { faults, changes }: Found, can: PanelActions): HTMLElement[] {
  const parts: [Part, number, Element][] = [
    ["faults", faults.length, icon("dead")],
    ["alarms", well.alarms.length, marksOf(well)],
    ["changes", changes.length, icon("job")],
  ];
  return parts
    .filter(([, count]) => count)
    .map(([key, count, drawing]) => {
      const { name } = PARTS[key];
      const b = explain(button("tab", () => can.part(key), drawing, el("span", null, String(count))), () => [el("b", null, name), el("p", null, count + (count === 1 ? " entry" : " entries") + ". Press to open the list.")], "left");
      b.setAttribute("aria-label", `${name}, ${count}`);
      return b;
    });
}

// ---------- one finding ----------
/** Two arrows with the place in a row between them, such as "Fault 2 of 9". */
function steps(name: string, at: number, of: number, go: (to: number) => void): HTMLElement {
  const arrow = (by: 1 | -1) => {
    const label = (by < 0 ? "Previous " : "Next ") + name;
    const b = explain(button(null, () => go(at + by), icon(by < 0 ? "back" : "chev")), () => [el("p", null, label)]);
    b.setAttribute("aria-label", label);
    b.disabled = at + by < 0 || at + by >= of;
    return b;
  };
  return el("div", "steps", arrow(-1), el("span", null, `${name[0].toUpperCase() + name.slice(1)} ${at + 1} of ${of}`), arrow(1));
}

/** Which of a finding's times is the longest, where they differ in length and there are more than two. The list opens a fault at this one, and the page says so. */
export function longestOf({ spells }: Pick<Episode, "spells">): number | null {
  const long = spells.map(([from, to]) => to - from);
  const most = Math.max(...long);
  return spells.length > 2 && long.some((x) => x < most) ? long.indexOf(most) : null;
}

const kept = (nodes: (Node | null | false | undefined)[]): Node[] => nodes.filter((x): x is Node => !!x);

/** The row over everything that opens in place of a list: the way back, and the arrows through the entries of the list. */
const head = (can: PanelActions, arrows?: HTMLElement | false): Node[] => kept([button("back", can.back, icon("back"), el("span", null, can.before())), arrows]);

/** The numbers of the day, what the well was doing, and what the crew wrote at the time. `dated` says which day it is. */
function evidence(picked: Picked, over: boolean, dated: boolean): Node[] {
  return kept([dayTable(picked, companions(picked), dated), facts(picked, over), report(crewsWords(crewEntries(picked)))]);
}

/** What the crew wrote, which can be folded away. */
const report = (words: HTMLElement | null): HTMLElement | null => words && el("div", "more-of", fold("What the crew wrote", words, true));

/** The way to the crew's report from the words over the charts. On a narrow screen the report stands under them, out of sight. */
const toReport = (proof: Node[]): HTMLElement | false => {
  const there = proof.find((node): node is HTMLElement => node instanceof HTMLElement && node.matches(".more-of"));
  return narrow() && !!there && button("pill", () => there.scrollIntoView({ block: "start", behavior: still() ? "auto" : "smooth" }), icon("report"), "Read what the crew wrote");
};

/** What the check for sudden changes made of the crew's work, where it raised no alarm. */
const UNRAISED = {
  none: "Productivity moved by less than twice the well's usual change, so no alarm was raised.",
  never: "The check for sudden changes couldn't judge what it did, because the downhole gauge had failed.",
};

/** What the crew's work did to the well, with the alarms that it raised. */
function work(on: Records, job: Job, can: PanelActions): Pick<Filled, "says" | "proof"> {
  const { field, well } = on;
  const { before, after, channels } = effectOf(field, well, job);
  const middle = (channel: string, days: number[]) => median(days.map((d) => passedAt(field, well, channel, d)).filter((v) => v != null));
  const came = checked(well, job);
  const raised = well.alarms.filter((a) => a.job === job.name);
  return {
    says: [workOf(well, job), came !== "alarm" && UNRAISED[came]].filter((text) => !!text).map((text) => el("p", "why", text)),
    proof: kept([
      beforeAfter(
        well,
        [before, after].map((days) => ({ from: days[0], to: days[days.length - 1], flowing: days.length })),
        channels.map((channel) => ({ channel, values: [before, after].map((days) => middle(channel, days)) })),
      ),
      alarmsOn(on, raised, raised.length > 1 ? "Alarms that followed" : "Alarm that followed", can),
      report(crewsWords(quotesOf(job).map((x) => ({ date: x.date, time: x.time, text: x.excerpt })))),
    ]),
  };
}

export function findingPanel(picked: Picked, open: Open, { faults, changes }: Found, over: boolean, can: PanelActions): Filled {
  const { field, well } = picked;
  const { e, time } = open;
  const { title, when } = tell(field, well, e);
  const row = faults.includes(e) ? faults : changes;
  const at = row.indexOf(e);
  const many = e.spells.length;
  const times = many > 1 && el("div", "time-of", el("b", null, span(well, ...e.spells[time]), time === longestOf(e) && el("small", null, `The longest of the ${many} times`)), steps("time", time, many, (to) => can.open(e, to)));
  const known = stood(well, open)?.says ?? (ends(well, e) || witnessed(picked));
  const { says, proof } = e.job
    ? work(picked, e.job, can)
    : {
        says: [...sayings(picked), known].filter(Boolean).map((text) => el("p", "why", text)),
        proof: kept([...evidence(picked, over, true), alarmsOn(picked, well.alarms.filter((a) => a.raised === picked.day), "Alarm raised on this day", can)]),
      };
  return {
    head: head(can, row.length > 1 && steps(row === faults ? "fault" : "event", at, row.length, (to) => can.open(row[to], row[to].at.indexOf(row[to].open)))),
    says: kept([
      el("h2", null, title),
      el("p", "sub", when),
      times,
      el("p", "verdict", sign(e), verdict(well, open)),
      ...says,
      e.cause === "hold" && button("pill", can.wells, icon("table"), "Compare the wells on that day"),
      toReport(proof),
    ]),
    proof,
  };
}

export function alarmPanel({ field, well }: Records, a: Alarm, can: PanelActions): Filled {
  const { alarms } = well;
  const { says, proof } = alarmBody(field, well, a);
  return {
    head: head(can, alarms.length > 1 && steps("alarm", alarms.indexOf(a), alarms.length, (to) => can.alarm(alarms[to]))),
    says: kept([el("h2", null, titleOf(a)), ...says, toReport(proof)]),
    proof,
  };
}

/** The label of a reading on some day, and why it has it. A valid one that is in doubt says so at once. */
function labelled(picked: Picked): Node[] {
  const { field, well, channel, day, events } = picked;
  const t = trustAt(field, well, channel, day, events);
  const [sign, says] = doubts(picked).length
    ? [icon("unsure", "sign"), "Labelled valid, but in doubt"]
    : changed(field, well, channel, day, events)
      ? [square("change"), "Real change in the well"]
      : [square(t), LABEL[t]];
  return [el("p", "verdict", sign, says), ...sayings(picked).map((text) => el("p", "why", text))];
}

/** The alarms that were raised on a day, and those whose change was under way on it, for a reading that they were raised on or that shows them. */
export const alarmsAround = (well: Well, channel: string, day: number): Alarm[] =>
  well.alarms.filter((a) => day === a.raised || ([FOLLOWS[a.check], ...showsOf(a)].includes(channel) && day > a.compared[0][1] && day <= a.last));

/** Some alarms as a part of a page, under a heading that says how they belong to it. */
const alarmsOn = (on: Records, alarms: Alarm[], heading: string, can: PanelActions): HTMLElement | false =>
  alarms.length > 0 && el("section", "found", el("h3", null, heading), rows(...alarms.map((a) => alarmRow(on, a, can))));

/** One day of a reading that belongs to no finding. */
export function dayPanel(picked: Picked, over: boolean, can: PanelActions): Filled {
  const { field, well, channel, day } = picked;
  return {
    head: head(can),
    says: [el("h2", null, field.channels[channel].label), el("p", "sub", formatDate(well.start, day)), ...labelled(picked)],
    proof: kept([...evidence(picked, over, false), alarmsOn(picked, alarmsAround(well, channel, day), "Possible change around this day", can)]),
  };
}

/** The page of a reading on a narrow screen. Its charts come first. Under them stand the day that was read from them, and what was found on the reading. */
export function readingPanel(on: Records, channel: string, day: number | null, { faults }: Found, over: boolean, can: PanelActions & { reading: (channel: string) => void }): Filled {
  const { field, well } = on;
  const all = groupsOf(field, well).flatMap(({ channels }) => channels);
  const picked = day != null && { ...on, channel, day };
  const found = rows(
    ...faults.filter((e) => e.channels.includes(channel)).map((e) => findingRow(on, e, can)),
    ...well.alarms.filter((a) => FOLLOWS[a.check] === channel).map((a) => alarmRow(on, a, can)),
  );
  return {
    head: head(can, steps("reading", all.indexOf(channel), all.length, (to) => can.reading(all[to]))),
    says: [],
    proof: kept([
      picked && el("section", "day", el("h2", null, formatDate(well.start, picked.day)), ...labelled(picked), ...evidence(picked, over, false)),
      el("section", "found", el("h3", null, "Found on this reading"), found || el("p", null, CALCULATED.includes(channel) ? "It is calculated from other readings, and a fault is listed with the reading that it was found on." : "Nothing. No rule flagged it on any day.")),
    ]),
  };
}
