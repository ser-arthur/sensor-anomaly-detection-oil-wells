// The Wells page. On a wide screen it has the list of a well's readings on the left, their charts in the middle with the whole
// record under them, and what was found on the right. A narrow screen has one list at a time, of the findings or of the readings,
// and each entry of a list opens a page of its own. This file holds what is on screen, and hands each part what it needs to draw.
import { alarmOn, CIRCLES, daysAround, FOLLOWS, mark, marksOf, showsOf, TERMS, titleOf } from "./alarms";
import { Calendar } from "./calendar";
import { Charts, type Shown, type Under } from "./charts";
import { loadAllWells, loadWell } from "./data";
import { Drawer } from "./days";
import { $, el, fades, icon, lines, narrow, paper, rebuilt, square, still, tie } from "./dom";
import { isAmount } from "./draw";
import { effectOf, spell, tell, type Episode } from "./episodes";
import { alarmPanel, dayPanel, findAll, findingOf, findingPanel, FIRST, listPanel, PARTS, rail, readingPanel, wellPanel, type Filled, type Found, type Open, type PanelActions, type Part, type Records } from "./findings";
import { closeLayer, layered } from "./layer";
import { openMenu } from "./menu";
import { alarmHash, clamp, dayOf, exploreHash, FLAGGED, formatDate, has, isoOf, LABEL, labelsOf, MEANS, shownHash, stopped, trustAt, type Route } from "./model";
import { fold, folded, folder, type Pane } from "./panes";
import { pictureOf, savePicture } from "./picture";
import { button, companions, usual, type Picked } from "./reading";
import { feedReadings, firstChange, flows, ICON, listReadings, markReadings, MOST } from "./readings";
import { around, between, centre, GLIDE, isWhole, nextTo, type Days } from "./stretch";
import { explain, hush, info, means, signs, type Sign } from "./tooltip";
import type { Alarm, Field, Trust, Well } from "./types";
import { Whole } from "./whole";
import { MARKS, meaning, SAID } from "./words";

/** The reading each well opens on: the one its sentence is about. */
export const OPENS: Record<string, string> = { "F-12": "dhp", "F-14": "dhp", "F-11": "dhp", "F-15 D": "dht", "F-1 C": "dhp", "F-5": "wi", "F-4": "wi" };

/** The readings on the charts and the days that they show. */
interface View {
  channel: string;
  beside: string[];
  chosen: boolean;
  lo: number;
  hi: number;
}

/** What the page had on it beside what its address says, so that the way back finds it the same. */
export interface Kept {
  /** The well that it was. The address can already name another one, which is still on its way. */
  well: string;
  tab: Tab;
  all: Part[];
  view: View;
  own: View | null;
  /** Whether it was the page of a reading, which can be open on a day that a finding is about. */
  reading: boolean;
  before: string | null;
}

/** The two lists of a narrow screen. */
type Tab = "found" | "readings";

/** What is on screen. */
const S = {
  well: "F-12",
  /** The reading on the large chart, and those on the small ones under it. */
  channel: "dhp",
  beside: [] as string[],
  /** Whether a visitor chose the small ones. They then stay as they are until something is opened from the panel. */
  chosen: false,
  /** What the panel shows: a reading on a day, with the finding or the alarm that it is part of. With no day it lists everything. */
  about: "dhp",
  day: null as number | null,
  open: null as Open | null,
  alarm: null as Alarm | null,
  /** On a narrow screen: the list that is on it, whether the page of a reading is, and the name of what is one step back in the browser's history, where the page on screen was opened from it. */
  tab: "found" as Tab,
  page: false,
  before: null as string | null,
  lo: 0,
  hi: 0,
  /** Whether the crew's reports set labels too. */
  events: false,
  /** The parts of the findings that are listed in full, and whether the table of days is open, with one well in it or all of them. */
  all: new Set<Part>(),
  table: false,
  every: false,
  /** The charts as a visitor had them before an entry of the panel was opened, to go back to. Nothing once they have changed the charts themselves. */
  own: null as View | null,
};

let F: Field;
let W: Well | null = null;
let FOUND: Found = { faults: [], changes: [] };
/** Every well, once the table has asked for them all. */
let every: Well[] | null = null;
let ticket = 0;

let charts: Charts;
let whole: Whole;
let drawer: Drawer;
let calendar: Calendar;

/** The page itself, whose style depends on what a narrow screen has on it. */
const root = () => document.documentElement;
const records = (): Records => ({ field: F, well: W!, events: S.events });
/** The day that every part of the page goes by: the one read from the charts of a narrow screen, or the one that is open. */
const at = (): number | null => charts.at ?? S.day;
const shown = (): Shown => ({ ...records(), channel: S.channel, beside: S.beside, lo: S.lo, hi: S.hi, day: at(), alarm: S.alarm, faults: FOUND.faults, open: S.open?.e ?? null });
/** The same for the charts, which know themselves what is read from them. On a wide screen the small ones step aside while the table is open. */
const charted = (): Shown => ({ ...shown(), day: S.day, beside: S.table && !narrow() ? [] : S.beside });
const picked = (): Picked => ({ ...records(), channel: S.about, day: S.day! });
const view = (): View => {
  const [lo, hi] = going ?? [S.lo, S.hi];
  return { channel: S.channel, beside: S.beside, chosen: S.chosen, lo, hi };
};

/** What to keep of the page for the way back to it. Nothing before a well is on it. */
export const keepWells = (): Kept | null => W && { well: W.name, tab: S.tab, all: [...S.all], view: view(), own: S.own, reading: kind() === "reading", before: S.before };

// ---------- drawing ----------
function draw(): void {
  charts.draw(charted());
  whole.draw(shown());
  flows($("readings"), shown());
  ranges();
  if (S.table) drawer.draw(shown(), S.every, every);
}

/** The name of the large chart, with what the reading is. */
function title(): void {
  const { label, unit } = F.channels[S.channel];
  const says = () => means(label, meaning(S.channel, unit));
  $("shown").replaceChildren(icon(ICON[S.channel]), el("span", null, label), el("small", null, unit), info("What this reading is", says));
}

/** The words over the charts that say what their marks mean. They name only what this well and these readings can show. */
function key(): void {
  const { alarm } = S;
  const on: Sign[] = [];
  const km = (name: string) => el("span", "km " + name);
  if (alarm && FOLLOWS[alarm.check] === S.channel) {
    on.push(...TERMS[alarm.check].map((t): Sign => [km(t.mark), t.name, t.says]), [mark(alarm), "Alarm", CIRCLES]);
  } else {
    const all = [S.channel, ...S.beside];
    const drawn = new Set(all.flatMap((c) => labelsOf(records(), c)));
    const label = (t: Trust, says: string, name = LABEL[t]) => drawn.has(t) && on.push([km(t), name, says]);
    // The sign for it is a line, a bar, or both, as the charts on screen draw it.
    const looks = [!all.every((c) => isAmount(F, c)) && "level", all.some((c) => isAmount(F, c)) && "amount"].filter(Boolean);
    const valid = [MEANS.valid, looks.length > 1 && "Amounts for a day are bars, and everything else is a line.", drawn.has("allocated") && "Gas that was shared out between the wells, which makes it an estimate, is drawn in the same way."];
    on.push([km("valid " + looks.join(" ")), LABEL.valid, valid.filter(Boolean).join(" ")]);
    label("suspect", MARKS.suspect);
    label("failed", MARKS.failed);
    label("from_failed_input", MEANS.from_failed_input, "Failed input");
    on.push([km("change"), "Well closed", MARKS.change]);
    if (W!.alarms.length) on.push([marksOf(W!), "Alarm", CIRCLES]);
  }
  if (S.events && F.events.some((e) => e.well === W!.name)) on.push([el("i", "crewed"), "Crew's report", "A day on which a drilling report explains the readings around it."]);
  $("key").replaceChildren(...signs(on));
}

/** The buttons that lead to the days before and after those on the charts of a narrow screen. */
const SIDES = [["earlier", -1, "Earlier"], ["later", 1, "Later"]] as const;

/** The dates on screen, and which of the buttons for a stretch of days stands for them. */
function ranges(): void {
  // While the charts are on their way to some days, the calendar is there already.
  const [lo, hi] = going ?? [S.lo, S.hi];
  calendar.follow({ ...shown(), lo, hi });
  // Where a small phone has no room for both dates on one line, the second one starts a new line.
  $("to-date").querySelector("span")!.textContent = spell(W!, S.lo, S.hi).replace(/ (?!to )/g, "\u00a0");
  const length = S.hi - S.lo;
  document.querySelectorAll<HTMLButtonElement>("#range button").forEach((b) => {
    const r = b.dataset.r!;
    // A stretch about as long as the record is all of it, and one button for that is enough.
    b.hidden = r !== "all" && isWhole(+r, W!.days);
    b.setAttribute("aria-pressed", String(r === "all" ? length >= W!.days - 1 : Math.abs(+r - length) < 3));
  });
  $("period").classList.toggle("all", length >= W!.days - 1);
  for (const [id, side, name] of SIDES) {
    const to = nextTo([lo, hi], side, W!.days);
    $<HTMLButtonElement>(id).disabled = to[0] === lo;
    $(id).setAttribute("aria-label", `${name} days, ${spell(W!, ...to)}`);
  }
}

// ---------- the days on screen ----------
let moving = 0;
/** Where the charts are on their way to. */
let going: Days | null = null;

/** Goes to the days that a visitor asks for on the charts themselves: at once, or gliding there over some milliseconds. The view is theirs from then on. */
function visit(days: Days, over = 0): void {
  S.own = null;
  if (over) show(days, over);
  else follow(days);
}

/** Goes to some days at once, as they are dragged. */
function follow([lo, hi]: Days): void {
  cancelAnimationFrame(moving);
  going = null;
  charts.still([lo, hi]);
  Object.assign(S, { lo, hi });
  draw();
}

/** Moves to some days, quickly enough to keep up and slowly enough to see where it went. */
function show([lo, hi]: Days, over = GLIDE): void {
  cancelAnimationFrame(moving);
  charts.still([lo, hi]);
  const [a, b] = [S.lo, S.hi];
  if (still() || (a === lo && b === hi)) return follow([lo, hi]);
  going = [lo, hi];
  const began = performance.now();
  const step = (now: number) => {
    const part = clamp((now - began) / over, 0, 1);
    if (part >= 1) return follow([lo, hi]);
    const eased = 1 - Math.pow(1 - part, 3);
    S.lo = Math.round(a + (lo - a) * eased);
    S.hi = Math.round(b + (hi - b) * eased);
    draw();
    moving = requestAnimationFrame(step);
  };
  moving = requestAnimationFrame(step);
}

/** The days to show for one time of a finding: some weeks on both sides of it, or of the day it began where it went on for long. The crew's work comes with the days of flow that show what it did. */
function daysOf({ e, time }: Open): Days {
  if (e.around) return e.around;
  const [from, to] = e.spells[time];
  const long = to - from + 1;
  return long > 100 ? around(from, 180, W!.days) : around((from + to) / 2, Math.max(90, Math.round(long * 2.6)), W!.days);
}

// ---------- the panel ----------
/** What is open, in words and numbers. With nothing open a wide screen has the list of everything that was found. */
function entry(): Filled {
  const over = S.day != null && FOUND.faults.some((e) => e.cause === "closing" && S.day! >= e.from);
  if (S.alarm) return alarmPanel(records(), S.alarm, PANEL);
  if (S.open) return findingPanel(picked(), S.open, FOUND, over, PANEL);
  if (narrow()) return readingPanel(records(), S.channel, S.day, FOUND, over, PANEL);
  return S.day == null ? wellPanel(records(), FOUND, S.all, PANEL) : dayPanel(picked(), over, PANEL);
}

/** Where a list stood when something was opened from it, and which entry that was. */
let left: { top: number; entry: number } | null = null;
const entries = (list: HTMLElement) => [...list.querySelectorAll("button")];

/** What was on screen last, to start at its top when something else takes its place. */
let shownIn: unknown = null;

/** Fills the panel of a wide screen. */
function panel(): void {
  const side = $("side");
  if (folded("side")) return side.replaceChildren(folder("side", PANEL.fold), ...rail(W!, FOUND, PANEL));
  const scrolls = () => side.querySelector<HTMLElement>(".side-in")!;
  if (shownIn === W && S.day != null && !left) left = { top: scrolls()?.scrollTop ?? 0, entry: entries(side).indexOf(document.activeElement as HTMLButtonElement) };
  const now = S.alarm ?? S.open?.e ?? (S.day == null ? W : S.about + S.day);
  const top = now === shownIn ? (scrolls()?.scrollTop ?? 0) : 0;
  shownIn = now;
  const { head, says, proof } = entry();
  rebuilt(side, () => side.replaceChildren(el("header", "card-h", ...head, folder("side", PANEL.fold)), el("div", "side-in", ...says, ...proof)));
  scrolls().scrollTop = S.day == null && left ? left.top : top;
  fades(scrolls());
  if (S.day != null || !left) return;
  entries(side)[left.entry]?.focus({ preventScroll: true });
  left = null;
}

/** Folds a pane away, or brings it back. */
function turn(pane: Pane): void {
  const now = !folded(pane);
  fold(pane, now);
  if (pane === "side") panel();
  else listReadings($("readings"), shown(), LIST);
  $(pane).querySelector<HTMLElement>(".fold")?.focus({ preventScroll: true });
}

/** Brings the panel back where something has been opened in it. */
const unfold = (): void => fold("side", false);

// ---------- the pages of a narrow screen ----------
/** What a narrow screen has on it: one of the two lists, or the page of an entry. */
const screen = () => (S.page || S.day != null ? "entry" : S.tab);
/** The same by what it is about: a list, a reading, or something that was found. */
const kind = () => (screen() !== "entry" ? "list" : S.open || S.alarm ? "found" : "reading");

/** The name of what a narrow screen has on it, for the way back to it. */
function named(): string {
  if (kind() === "list") return "Well " + W!.name;
  const title = S.alarm ? titleOf(S.alarm) : S.open ? tell(F, W!, S.open.e).title : F.channels[S.channel].label;
  return `${W!.name}, ${title[0].toLowerCase()}${title.slice(1)}`;
}

/** Adds a step to the browser's history. It returns false where that isn't allowed. */
let step: () => boolean;

/** Leaves what a narrow screen has on it for a page of another kind. The browser's own way back then leads to it again. From one finding to the next, or from one reading to the next, the way back stays as it is. */
function leave(to: "reading" | "found"): void {
  if (!narrow() || kind() === to) return;
  const name = named();
  if (S.table) table(false);
  if (kind() === "list") left = { top: scrollY, entry: entries($(S.tab === "found" ? "side" : "readings")).indexOf(document.activeElement as HTMLButtonElement) };
  S.before = step() ? name : null;
}

/** Fills a narrow screen. The page of an entry has its words over the charts, and its numbers under them. */
function page(): void {
  const on = (root().dataset.screen = screen());
  document.querySelectorAll<HTMLElement>("#lists button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tab === S.tab)));
  if (on === "found") rebuilt($("side"), () => $("side").replaceChildren(...listPanel(records(), FOUND, S.all, PANEL)));
  else if (on === "readings") rebuilt($("readings"), () => feedReadings($("readings"), shown(), { open: openReading, crew: toggleCrew, crewed }));
  else {
    title();
    key();
    const { head, says, proof } = entry();
    for (const [id, nodes] of [["crumb", head], ["about", says], ["proof", proof]] as const) rebuilt($(id), () => $(id).replaceChildren(...nodes));
  }
  const now = on === "entry" ? (S.alarm ?? S.open?.e ?? S.channel) : on;
  if (now === shownIn) return;
  shownIn = now;
  if (on === "entry") return scrollTo(0, 0);
  if (!left) return;
  scrollTo(0, left.top);
  entries($(on === "found" ? "side" : "readings"))[left.entry]?.focus({ preventScroll: true });
  left = null;
}

/** The way back to the day that the page is about, where the charts have left it. */
function off(): HTMLElement | null {
  const { day, lo, hi } = S;
  if (day == null || (day >= lo && day <= hi)) return null;
  return button("under", () => visit(around(day, hi - lo, W!.days), GLIDE), el("span", null, "Back to " + formatDate(W!.start, day, { month: "short" })));
}

/** The line under the name of the large chart: the day that the values beside the names are of, and what was found on it or whether the well was closed. */
function readout(at: Under | null): void {
  const box = $("readout");
  if (!at) return box.replaceChildren(off() ?? (S.hi - S.lo < W!.days - 1 ? "Tap to read a day, swipe to move along" : "Touch a chart to read its values"));
  const { channel, day } = at;
  const alarm = at.alarm ?? W!.alarms.find((a) => a.raised === day && a !== S.alarm);
  const open = alarm ? null : findingOf(FOUND, { ...records(), channel, day });
  const closed = stopped(F, W!, day);
  const label = trustAt(F, W!, channel, day, S.events);
  // A finding can hold days with another label than the one that is open, and what made them so stands on the page of the reading.
  const other = open && open.e === S.open?.e && FLAGGED.has(label) && label !== trustAt(F, W!, S.about, S.day!, S.events);
  const leads = (says: string, press: () => void) => button("under", press, el("span", null, says));
  const found =
    alarm && alarm !== S.alarm
      ? leads(titleOf(alarm), () => openAlarm(alarm))
      : open && open.e !== S.open?.e
        ? leads(tell(F, W!, open.e).title, () => openFinding(open.e, open.time))
        : other
          ? leads(`Why it is ${LABEL[label].toLowerCase()}`, () => openReading(channel, day))
          : closed && el("span", "state", square("change"), closed === "all" ? "Well closed" : "Closed for part of the day");
  box.replaceChildren(el("span", null, formatDate(W!.start, day, { month: "short" })), found || "");
}

/** Reads a day on a narrow screen. The page of a reading is about that day from then on, and the page of a finding or an alarm stays as it is. */
function read(channel: string, day: number): void {
  if (channel !== S.channel && !S.beside.includes(channel)) return openReading(channel, day);
  charts.turn(channel, day);
  if (kind() === "reading") {
    S.day = day;
    S.about = S.channel;
    update();
  }
  if (day < S.lo || day > S.hi) show(around(day, Math.min(S.hi - S.lo, 182), W!.days));
  else draw();
}

/** Opens the page of a reading on a narrow screen. From a list it shows the whole record, and from the page of another reading the days that were on screen there. */
function openReading(channel: string, day = screen() === "entry" ? S.day : null): void {
  const fresh = kind() !== "reading";
  leave("reading");
  Object.assign(S, { channel, about: channel, day, alarm: null, open: null, chosen: false, page: true });
  S.beside = usual(F, W!, channel);
  if (fresh) [S.lo, S.hi] = day == null ? [0, W!.days - 1] : around(day, 182, W!.days);
  charts.forget();
  update();
  draw();
}

/** Puts another reading on a small chart. */
function swap(at: number, channel: string): void {
  S.beside = S.beside.map((c, i) => (i === at ? channel : c));
  key();
  draw();
}

/** Puts the parts of the charts in the order that they have on screen. On a narrow one the choice of days stands over the charts, the meaning of the marks under them, and the buttons and the table under the strip. */
function arrange(): void {
  const [box, head] = [$("charts"), $("charts").querySelector(".card-h")!];
  if (narrow()) {
    $("period").prepend($("range"));
    $("earlier").after($("to-date"));
    $("scroll").after($("key"));
    box.append($("acts"), $("days"));
  } else {
    $("whole-h").after($("range"), $("to-date"));
    head.append($("acts"));
    head.after($("key"));
    $("scroll").after($("days"));
  }
}

// ---------- what is on screen ----------
function address(): string {
  const w = W!;
  if (S.alarm) return alarmHash(w.name, isoOf(w.start, S.alarm.raised), S.events);
  if (S.day != null) return exploreHash(w.name, S.about, isoOf(w.start, S.day), S.events);
  return exploreHash(w.name, (narrow() ? S.page : S.channel !== OPENS[w.name]) && S.channel, false, S.events);
}

/** Writes the address of what is on screen into the browser's bar. */
function written(): void {
  try {
    history.replaceState(history.state, "", address());
  } catch {
    // A page inside a frame may not be allowed to change its address.
  }
}

/** Puts everything but the charts in line with what is on screen. */
function update(): void {
  hush();
  written();
  if (narrow()) return page();
  title();
  key();
  markReadings($("readings"), shown());
  panel();
}

/** Opens the table of days, or puts it away. */
function table(open: boolean, all = false): void {
  Object.assign(S, { table: open, every: open && all });
  $("to-days").setAttribute("aria-pressed", String(open));
  if (!open) {
    drawer.close();
    charts.hold(null);
  }
  draw();
  if (!S.every || every) return;
  loadAllWells(F.wells.map((w) => w.name))
    .then((wells) => {
      every = wells;
      if (S.table && W) draw();
    })
    .catch(() => {});
}

// ---------- what a visitor can do ----------
/** Puts a reading on the large chart. If it was on a small one, the two change places. Small ones that no visitor chose go along with it. */
function enlarge(channel: string, beside: string[]): void {
  if (S.beside.includes(channel)) S.beside = S.beside.map((c) => (c === channel ? S.channel : c));
  else if (!S.chosen) S.beside = beside;
  S.channel = channel;
}

/** Puts the reading that a visitor chose on the large chart. A panel that holds a day of one reading turns to the same day of this one. A finding or an alarm stays open, since it is about more than one reading. */
function choose(channel: string): void {
  if (channel === S.channel) return;
  S.own = null;
  enlarge(channel, usual(F, W!, channel));
  if (S.day != null && !S.open && !S.alarm) {
    S.about = channel;
    S.open = findingOf(FOUND, picked());
  }
  update();
  draw();
}

/** Puts a reading on a small chart, or takes it off. */
function compare(channel: string): void {
  if (S.beside.includes(channel)) S.beside = S.beside.filter((c) => c !== channel);
  else if (S.beside.length < MOST) S.beside = [...S.beside, channel];
  else return;
  S.own = null;
  S.chosen = true;
  if (S.table) table(false);
  update();
  draw();
}

/** Opens a reading on some day in the panel. The charts stay as they are, unless they don't have that reading or that day on them. */
function pick(channel: string, day: number): void {
  const w = W!;
  if (narrow()) return read(channel, clamp(day, 0, w.days - 1));
  S.about = channel;
  S.day = clamp(day, 0, w.days - 1);
  S.alarm = null;
  S.open = findingOf(FOUND, picked());
  if (![S.channel, ...charted().beside].includes(channel)) enlarge(channel, companions(picked()));
  unfold();
  update();
  if (S.day < S.lo || S.day > S.hi) show(around(S.day, Math.min(S.hi - S.lo, 182), w.days));
  else draw();
}

/** The readings to set under the one that is open: those that settle a finding, or those that show what the crew's work did. */
const settling = (): string[] => (S.open?.e.job ? effectOf(F, W!, S.open.e.job).channels.filter((c) => c !== S.channel) : companions(picked()));

/** Opens a finding at one of its times, with the readings that settle it on the charts. */
function openFinding(e: Episode, time: number): void {
  leave("found");
  S.own ??= view();
  const { channel, day } = e.at[time];
  Object.assign(S, { channel, about: channel, day, alarm: null, open: { e, time }, chosen: false });
  S.beside = settling();
  charts.forget();
  charts.point(null);
  unfold();
  update();
  show(daysOf(S.open!));
}

function openAlarm(a: Alarm): void {
  leave("found");
  S.own ??= view();
  const channel = FOLLOWS[a.check];
  Object.assign(S, { channel, about: channel, day: a.raised, alarm: a, open: null, chosen: false });
  S.beside = showsOf(a).filter((c) => has(F, W!, c));
  charts.forget();
  unfold();
  update();
  show(daysAround(W!, a));
}

/** Goes back to the list, and on a wide screen to the charts as they were before the entry was opened. */
function back(): void {
  if (narrow()) {
    if (S.before) return history.back();
    Object.assign(S, { day: null, alarm: null, open: null, own: null, page: false });
    return update();
  }
  const { own } = S;
  const [lo, hi] = own ? [own.lo, own.hi] : [S.lo, S.hi];
  Object.assign(S, { day: null, alarm: null, open: null, own: null }, own && { channel: own.channel, beside: own.beside, chosen: own.chosen });
  update();
  show([lo, hi]);
}

/** Opens the first day whose labels the crew's reports changed, on the reading that is on the large chart where it's one of those. */
function crewed(): void {
  const { day, channels } = firstChange(W!)!;
  pick(channels.includes(S.channel) ? S.channel : channels[0], day);
}

function toggleCrew(): void {
  S.events = !S.events;
  FOUND = findAll(F, W!, S.events);
  if (S.day != null && !S.alarm) S.open = findingOf(FOUND, picked());
  if (!narrow()) rebuilt($("readings"), () => listReadings($("readings"), shown(), LIST));
  update();
  draw();
}

/** Opens what comes before or after the open entry in its part of the list, or the first fault where nothing is open. */
function along(by: 1 | -1): void {
  const { faults, changes } = FOUND;
  if (S.alarm) {
    const next = W!.alarms[W!.alarms.indexOf(S.alarm) + by];
    if (next) openAlarm(next);
    return;
  }
  const row = S.open && changes.includes(S.open.e) ? changes : faults;
  const next = row[S.open ? row.indexOf(S.open.e) + by : 0];
  if (next) openFinding(next, next.at.indexOf(next.open));
}

const PANEL: PanelActions & { reading: (channel: string) => void } = {
  fold: () => turn("side"),
  back,
  before: () => (narrow() ? (S.before ?? "Well " + W!.name) : "All findings"),
  part: (part) => {
    unfold();
    left = null;
    if (S.day != null) back();
    else panel();
    $("side").querySelector(`[data-part="${part}"]`)?.scrollIntoView({ block: "start" });
    $("side").querySelector<HTMLElement>(`[data-part="${part}"] .entry`)?.focus({ preventScroll: true });
  },
  open: openFinding,
  alarm: openAlarm,
  point: (e) => charts.point(e),
  more: (part) => {
    S.all.add(part);
    if (narrow()) page();
    else panel();
    // The button is gone, and the keyboard goes on with the first of the entries that it brought.
    $("side").querySelectorAll<HTMLElement>(`[data-part="${part}"] .entry`)[FIRST]?.focus({ preventScroll: true });
  },
  wells: () => {
    table(true, true);
    if (narrow()) $("days").scrollIntoView({ block: "center" });
  },
  reading: (channel) => openReading(channel),
};

const LIST = { open: choose, compare, crew: toggleCrew, crewed, fold: () => turn("readings") };

// ---------- opening the page ----------
/** The well that a link names, or the one that was open last. */
const wellOf = (route: Route): string => (route.well && SAID[route.well] ? route.well : S.well);

/** Names the wells to choose from. */
function names(name: string): void {
  const box = $("picker");
  if (!box.childNodes.length) {
    box.append(
      ...Object.keys(SAID).map((well) =>
        explain(button(null, () => go(well), well), () => means("Well " + well, SAID[well])),
      ),
    );
  }
  for (const b of box.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.textContent === name));
  $("w-name").textContent = $("which").firstElementChild!.textContent = "Well " + name;
  $("said").replaceChildren(...lines(SAID[name]));
  tie($("said"));
}

/** Goes to another well, with the reading that a visitor chose. The well that is open goes back to how it opens, and one that is still on its way stays away. */
function go(well: string): void {
  const channel = (S.own ?? S).channel;
  if (!W || well !== S.well) return void (location.hash = exploreHash(well, !narrow() && !!W && channel !== OPENS[S.well] && channel, false, S.events));
  ticket++;
  waiting(false);
  document.querySelector(".failed-load")?.remove();
  names(well);
  Object.assign(S, { channel: OPENS[well], chosen: false, day: null, alarm: null, open: null, own: null, page: false, before: null });
  S.beside = usual(F, W, S.channel);
  left = null;
  charts.forget();
  update();
  show([0, W.days - 1]);
}

/** Dims the charts of the last well while the next one is on its way. */
const waiting = (on: boolean) => void $("desk").classList.toggle("loading", on);

/** What the page can show before the first well's record is here. */
export function introduce(route: Route): void {
  if (W) return;
  names(wellOf(route));
  if (narrow()) root().dataset.screen = route.channel || route.date ? "entry" : S.tab;
}

/** Opens the well that the address names, at what it says of it. `kept` is what the page had on it when a visitor left it, where this is the way back to it. */
export async function openWells(field: Field, route: Route, kept: Kept | null = null): Promise<void> {
  F = field;
  const name = wellOf(route);
  const mine = ++ticket;
  // Until its file is here, the well has its name marked and the charts of the last one are dimmed.
  if (W) names(name);
  waiting(true);
  const w = await loadWell(name).catch((error: unknown) => {
    if (mine === ticket && W) {
      // The last well is still here, and can be used as before.
      waiting(false);
      names(S.well);
      written();
    }
    throw error;
  });
  if (mine !== ticket) return;
  waiting(false);
  const last = S.own ?? view();
  cancelAnimationFrame(moving);
  going = null;
  closeLayer();
  charts.forget();
  const from = W;
  W = w;
  S.well = name;
  S.events = !!route.events;
  FOUND = findAll(F, w, S.events);
  const fresh = from?.name !== name;
  Object.assign(S, { own: null, before: null });
  if (fresh) {
    S.all.clear();
    // The reading, the ones beside it and the dates that a visitor chose stay for the next well, where it has them.
    S.channel = from && last.channel !== OPENS[from.name] && has(F, w, last.channel) ? last.channel : OPENS[name];
    const beside = last.beside.filter((c) => c !== S.channel && has(F, w, c));
    S.chosen = last.chosen && (beside.length > 0 || !last.beside.length);
    S.beside = S.chosen ? beside : usual(F, w, S.channel);
    [S.lo, S.hi] = from && last.hi - last.lo < from.days - 1 ? sameDays(from, w, last) : [0, w.days - 1];
  }
  const channel = route.channel && has(F, w, route.channel) ? route.channel : null;
  Object.assign(S, { day: null, alarm: null, open: null, page: !!channel });
  if (fresh || !narrow()) left = null;
  const alarm = route.alarm && route.date ? alarmOn(w, route.date) : undefined;
  if (alarm) {
    S.channel = S.about = FOLLOWS[alarm.check];
    Object.assign(S, { day: alarm.raised, alarm, chosen: false });
    S.beside = showsOf(alarm).filter((c) => has(F, w, c));
    [S.lo, S.hi] = daysAround(w, alarm);
  } else if (channel && route.date) {
    S.channel = S.about = channel;
    S.day = clamp(dayOf(w.start, route.date), 0, w.days - 1);
    S.open = findingOf(FOUND, picked());
    if (!S.chosen || S.beside.includes(channel)) {
      S.chosen = false;
      S.beside = settling();
    }
    [S.lo, S.hi] = S.open ? daysOf(S.open) : around(S.day, 90, w.days);
    if (S.day < S.lo || S.day > S.hi) [S.lo, S.hi] = around(S.day, 180, w.days);
  } else if (channel && channel !== S.channel) {
    S.channel = channel;
    S.chosen = false;
    S.beside = usual(F, w, channel);
  }
  if (route.days) [S.lo, S.hi] = between(dayOf(w.start, route.days[0]), dayOf(w.start, route.days[1]), w.days, 1);
  if (route.beside) {
    S.beside = route.beside.filter((c) => c !== S.channel && has(F, w, c)).slice(0, MOST);
    S.chosen = true;
  }
  if (kept?.well === name) {
    Object.assign(S, kept.view, { tab: kept.tab, all: new Set(kept.all), own: kept.own, before: kept.before });
    if (kept.reading) S.open = null;
  }
  names(name);
  if (!narrow()) listReadings($("readings"), shown(), LIST);
  update();
  draw();
}

/** The dates that were on screen for one well, on the record of another. All of its record where it has too few of them. */
function sameDays(from: Well, to: Well, on: View): Days {
  const [lo, hi] = [on.lo, on.hi].map((day) => dayOf(to.start, isoOf(from.start, day)));
  return lo >= 0 && hi < to.days ? [lo, hi] : [0, to.days - 1];
}

/** Lays a well out for paper: what is open, with the charts as the picture that a visitor can save, or everything that was found on the well. */
function sheet(): void {
  const open = S.day != null || (narrow() && S.page);
  const { says, proof } = open ? entry() : { says: [], proof: listPanel(records(), FOUND, new Set(Object.keys(PARTS) as Part[]), PANEL) };
  $("printed").replaceChildren(el("p", "said", ...lines(SAID[W!.name])), ...says, pictureOf(shown()), ...proof);
}

/** Draws the page again, in new colours or at a new size. */
export function redrawWells(): void {
  if (!W) return;
  if (paper()) return sheet();
  $("printed").replaceChildren();
  hush();
  arrange();
  if (narrow()) page();
  else {
    delete root().dataset.screen;
    title();
    key();
    listReadings($("readings"), shown(), LIST);
    panel();
  }
  draw();
}

export function leaveWells(): void {
  hush();
  closeLayer();
}

/** Makes the page answer to a visitor. `forward` adds a step to the browser's history. */
export function bindWells(forward: () => boolean): void {
  step = forward;
  const days = (to: Days) => visit(to);
  const zoom = (to: Days, over = GLIDE) => visit(to, over);
  charts = new Charts({ pick, alarm: openAlarm, days, zoom, enlarge: choose, remove: compare, read: readout, swap });
  whole = new Whole({ days, zoom, alarm: openAlarm });
  calendar = new Calendar((day) => pick(S.channel, day), zoom);
  drawer = new Drawer({
    pick,
    visit: (well, channel, iso) => (location.hash = exploreHash(well, channel, iso, S.events)),
    turn: (all) => table(true, all),
    hold: (to, moved) => {
      charts.hold(to);
      if (!moved) return;
      // The charts follow the table to days that they don't show.
      if (to[0] < S.lo || to[1] > S.hi) visit(around((to[0] + to[1]) / 2, S.hi - S.lo, W!.days));
      else drawer.draw(shown(), S.every, every);
    },
    close: () => {
      table(false);
      $("to-days").focus({ preventScroll: true });
    },
  });
  arrange();
  bindButtons();
  bindKeys();
  // The name of the well takes the place of the site's once the row of wells has left the screen.
  new IntersectionObserver((seen) => root().classList.toggle("past-wells", !seen[seen.length - 1].isIntersecting), { rootMargin: `-${$("which").parentElement!.offsetHeight}px 0px 0px` }).observe($("picker"));
  // On a wide screen the charts are as tall as the window leaves them.
  let size = "";
  new ResizeObserver(([{ contentRect }]) => {
    const now = [contentRect.width, contentRect.height].map(Math.round).join();
    if (!W || narrow() || now === size || !contentRect.height) return;
    size = now;
    draw();
  }).observe($("stage"));
}

/** Says on a button for a moment what a press did. */
function say(b: HTMLElement, did: string): void {
  const words = b.querySelector("span")!;
  words.dataset.name ??= words.textContent!;
  words.textContent = did;
  setTimeout(() => (words.textContent = words.dataset.name!), 1800);
}

/** A link to all that is on screen: the reading that it opens on, the others on the charts, and the days. */
function linkHere(): string {
  const first = S.day == null ? S.channel : S.about;
  const beside = [S.channel, ...S.beside].filter((c) => c !== first);
  const [lo, hi] = going ?? [S.lo, S.hi];
  return new URL(shownHash(address(), [isoOf(W!.start, lo), isoOf(W!.start, hi)], beside), location.href).href;
}

function bindButtons(): void {
  document.querySelectorAll<HTMLButtonElement>("#range button").forEach((b) => {
    b.onclick = () => {
      if (!W) return;
      const r = b.dataset.r!;
      visit(r === "all" ? [0, W.days - 1] : around(centre([S.lo, S.hi], W.days, at(), FOUND.faults[0]?.open.day), +r, W.days), GLIDE);
    };
  });
  for (const [id, side] of SIDES) {
    $(id).onclick = () => W && visit(nextTo(going ?? [S.lo, S.hi], side, W.days), GLIDE);
    explain($(id), () => [el("p", null, $(id).getAttribute("aria-label")!)]);
  }
  $("to-days").onclick = () => W && table(!S.table);
  $("to-save").onclick = () => {
    if (!W) return;
    if (going) follow(going);
    savePicture(shown());
    say($("to-save"), "Chart saved");
  };
  for (const [id, says] of [
    ["to-days", "The numbers behind the charts, day by day"],
    ["to-save", "Save the charts as a picture"],
    ["to-date", "Go to a day, or choose the days to show"],
    ["to-copy", "Copy a link to what is on screen: the well, its readings and the days"],
  ]) explain($(id), () => [el("p", null, says)]);
  $("to-copy").onclick = async () => {
    if (!W) return;
    let did = "Link copied";
    try {
      await navigator.clipboard.writeText(linkHere());
    } catch {
      did = "Copying isn't allowed here";
    }
    say($("to-copy"), did);
  };
  $("which").onclick = () => {
    const wells = Object.entries(SAID).map(([name, says]) => ({ value: name, name, says: says.slice(0, says.indexOf(". ") + 1) }));
    openMenu($("which"), { title: "Choose a well", now: S.well, groups: [{ choices: wells }] }, (name) => {
      go(name);
      scrollTo(0, 0);
    });
  };
  document.querySelectorAll<HTMLButtonElement>("#lists button").forEach((b) => {
    b.onclick = () => {
      S.tab = b.dataset.tab as typeof S.tab;
      if (W) update();
    };
  });
}

function bindKeys(): void {
  addEventListener("keydown", (ev) => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey || !W || layered()) return;
    if (root().dataset.page !== "explore") return;
    const k = ev.key.toLowerCase();
    if (k === "j" || k === "k") along(k === "j" ? 1 : -1);
    else if (k === "e") toggleCrew();
    else if (k === "escape") {
      if (S.table) table(false);
      else if (S.day != null || (narrow() && S.page)) back();
    } else if ((k === "arrowright" || k === "arrowleft") && S.day != null && !S.alarm) {
      ev.preventDefault();
      charts.still([S.lo, S.hi]);
      pick(S.about, at()! + (k === "arrowright" ? 1 : -1) * (ev.shiftKey ? 30 : 1));
    }
  });
}
